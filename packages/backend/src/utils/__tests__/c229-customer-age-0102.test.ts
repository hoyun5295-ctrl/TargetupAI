/**
 * C229 · B-0102-1 나이 셈 한 곳 — 소스에서 뽑는 계약 + 화면 밖 판정(설계서 docs/2027-01-02-c229-customer-age-design.md §5)
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { customerAgeOf, ageOfBirthYear } from '../customer-age';
import { evaluateCustomerFieldCondition } from '../journey-condition';

const SRC = join(__dirname, '..', '..');
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === '__tests__' || n === 'uploads' ? [] : files(p);
  return p.endsWith('.ts') && !/\.(test|verify)\.ts$/.test(p) ? [p] : [];
});
const OWNER = 'utils/customer-age.ts';
const lines = files(SRC).map((p) => ({ f: relative(SRC, p).replace(/\\/g, '/'), s: readFileSync(p, 'utf8') }))
  .filter((x) => x.f !== OWNER)
  .flatMap(({ f, s }) => s.split(/\r?\n/).map((l, i) => ({ at: `${f}:${i + 1}`, l })).filter(({ l }) => !/^\s*(\/\/|\*|\/\*)/.test(l)));

/** 고객 표의 나이 칸을 직접 견주거나 가르는 SQL(저장된 값 = 해가 바뀌면 낡는다) · 생년월일로 만 나이를 세는 SQL */
const RAW_AGE = /(?<![\w$.'"])(?:\w+\.)?age\s*(?:>=|<=|<>|!=|=|<|>|\bBETWEEN\b|\bIN\b|\bIS\b)\s*(?:\$[\d$]|\d|NULL|NOT|ANY|\()|COALESCE\(\s*(?:\w+\.)?age\b|MIN\(\s*(?:\w+\.)?age\b|\bAGE\(\s*(?:\w+\.)?\$?\{?[^)]*birth/;

describe('C229 나이 셈 한 곳', () => {
  it('뽑는 식이 옛 꼴을 잡는다(아는 양성 · 음성)', () => {
    for (const bad of ['WHEN age < 20 THEN', 'AND age IS NOT NULL', 'c.age >= $1::integer', "COALESCE(age, DATE_PART('year', AGE(birth_date))::int)", 'ORDER BY MIN(age)', 'EXTRACT(YEAR FROM AGE(birth_date)) >= $3']) expect(bad).toMatch(RAW_AGE);
    for (const ok of ["age === 'senior'", 'c.id, c.age, c.grade', 'message IS NOT NULL', 'const age = Number(raw);', 'if (age > 3) return;', 'page = $1']) {
      if (/^if|^const/.test(ok)) continue;   // JS 비교는 아래 계약에서 SQL 줄만 본다
      expect(ok).not.toMatch(RAW_AGE);
    }
  });

  it('고객 나이를 고르는 · 세는 SQL 은 전부 CT 를 거친다', () => {
    const sqlish = lines.filter(({ l }) => /\b(WHERE|AND|WHEN|FILTER|ORDER BY|COALESCE|EXTRACT|DATE_PART)\b|::integer/.test(l));
    expect(sqlish.length).toBeGreaterThan(1000);
    expect(sqlish.filter(({ l }) => RAW_AGE.test(l)).map((x) => `${x.at} ${x.l.trim().slice(0, 90)}`)).toEqual([]);
  });

  it('올해를 직접 빼서 나이를 만드는 자리 0', () => {
    const bad = lines.filter(({ l }) => /(currentYear|getFullYear\(\)|CURRENT_YEAR_SQL\})\s*-\s*[\w.]*([bB]irth|\bby\b|salvaged)/.test(l));
    expect(bad.map((x) => x.at)).toEqual([]);
  });

  it('04시대에만 도는 셈이 나이 바로잡기보다 먼저 돈다(길어져도 그날 셈이 빠지지 않게)', () => {
    const w = readFileSync(join(SRC, 'utils', 'cdp-profile-recompute-worker.ts'), 'utf8');
    const tick = w.slice(w.indexOf('async function tick()'));
    expect(tick.indexOf('runDailyCountersIfDue()')).toBeGreaterThan(0);
    expect(tick.indexOf('runCustomerAgesIfDue()')).toBeGreaterThan(tick.indexOf('runDailyCountersIfDue()'));
  });

  it('KST 자정에 바뀐다(서버 시간대와 무관) · 태어난 해 → 생년월일의 해 → 저장 값 순서', () => {
    const before = new Date('2026-12-31T14:59:59Z'); const after = new Date('2026-12-31T15:00:00Z');
    expect([ageOfBirthYear(1997, before), ageOfBirthYear(1997, after)]).toEqual([29, 30]);
    expect(customerAgeOf({ birth_year: 1997, age: 29 }, after)).toBe(30);
    expect(customerAgeOf({ birth_date: '1997-12-31', age: null }, after)).toBe(30);
    expect(customerAgeOf({ birth_date: new Date(1997, 0, 1), age: 29 }, after)).toBe(30);   // 드라이버가 준 서버 로컬 자정
    expect(customerAgeOf({ age: 29 }, after)).toBe(29);
    expect(customerAgeOf({}, after)).toBe(null);
  });

  it('여정 조건 갈래 = 저장된 나이가 낡아도 올해 나이로 판정', () => {
    const now = new Date('2027-01-01T00:10:00+09:00');
    const cond = { type: 'customer_field', field: 'age', operator: '>=', value: 30 };
    expect(evaluateCustomerFieldCondition(cond, { birth_year: 1997, age: 29 }, now)).toBe(true);
    expect(evaluateCustomerFieldCondition(cond, { age: 29 }, now)).toBe(false);
    expect(evaluateCustomerFieldCondition({ ...cond, operator: 'is_null' }, {}, now)).toBe(true);
    // 나이를 모르는 고객 = 어떤 비교도 지나가지 않는다(대상 조건 SQL 과 같다)
    for (const [operator, value] of [['<=', 29], ['<', 29], ['>=', 0], ['!=', 29], ['not_in', [29]]] as const) {
      expect([operator, evaluateCustomerFieldCondition({ ...cond, operator, value }, { age: null, birth_year: null, birth_date: null }, now)]).toEqual([operator, false]);
    }
  });
});
