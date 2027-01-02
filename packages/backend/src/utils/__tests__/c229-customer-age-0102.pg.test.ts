// replaces: none
/**
 * C229 · B-0102-1 해가 바뀌면 낡는 나이 — 실 PostgreSQL(설계서 docs/2027-01-02-c229-customer-age-design.md §5)
 *
 *   DB 시계를 바꿔 본다 = now() 를 가리는 스키마(clk)를 search_path 맨 앞에 둔 연결 하나에서 운영이 짠 SQL 을 그대로 돌린다.
 *   ① 해가 바뀌는 순간(KST 자정) 대상 필터 · 인앱 · 여정 대상 · 통계가 같은 고객을 고른다 — 매일 작업이 돌기 전에도
 *   ② 매일 작업 뒤 틀린 나이 0 · 두 번째는 고칠 것 0 · 나이만 있는 고객은 그대로
 *   ③ 다른 연결이 잡은 고객은 기다리지 않고 남았다고 답한다 → 놓이면 다음에 고친다
 * 고객 번호 = 010-0000-xxxx(도달 불가 대역).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import type { PoolClient } from 'pg';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { buildCustomerFilter } from '../customer-filter';
import { applyCustomerConditions } from '../journey-target-extractor';
import { buildSegmentCustomerWhere } from '../inapp-segment-matcher';
import { customerAgeBandSql, customerAgeOf, customerAgeSql } from '../customer-age';
import { refreshCustomerAges } from '../cdp-profile-recompute-worker';

const CO = randomUUID();
const C = { sync: randomUUID(), fresh: randomUUID(), dateOnly: randomUUID(), yearOnly: randomUUID(), ageOnly: randomUUID(), unknown: randomUUID() };
const NAME = Object.fromEntries(Object.entries(C).map(([k, v]) => [v, k]));
let db: PoolClient;
const run = (text: string, params?: any[]) => db.query(text, params);
const at = (iso: string) => db.query(`SELECT set_config('t.now', $1, false)`, [iso]);
const names = (rows: any[]) => rows.map((r) => NAME[r.id]).sort();

beforeAll(async () => {
  await insertMinimalRow(pool, 'companies', { id: CO, company_name: 'C229 나이 시험' });
  const rows: Array<[string, Record<string, unknown>]> = [
    [C.sync, { birth_date: '1997-06-01', birth_year: 1997, age: 29 }],        // 2026 에 싱크된 그대로
    [C.fresh, { birth_date: '1997-06-01', birth_year: 1997, age: 30 }],       // 2027 에 다시 들어온 고객
    [C.dateOnly, { birth_date: '1997-12-31' }],                               // 자사몰 · 화면 추가 = 생년월일만
    [C.yearOnly, { birth_year: 1997, age: 29 }],                              // 태어난 해만 아는 고객
    [C.ageOnly, { age: 29 }],                                                 // 나이만 아는 고객
    [C.unknown, {}],
  ];
  let n = 0;
  for (const [id, v] of rows) await insertMinimalRow(pool, 'customers', { id, company_id: CO, phone: `0100000${4200 + (n += 1)}`, is_active: true, sms_opt_in: true, ...v });
  db = await pool.connect();
  await db.query(`CREATE SCHEMA IF NOT EXISTS clk`);
  await db.query(`CREATE OR REPLACE FUNCTION clk.now() RETURNS timestamptz LANGUAGE sql STABLE AS $f$ SELECT current_setting('t.now')::timestamptz $f$`);
  await db.query(`SET search_path = clk, pg_catalog, public`);
});
afterAll(async () => { await db?.query(`RESET search_path`).catch(() => {}); db?.release(); });

/** 30대 · 운영이 쓰는 네 길 */
async function thirties() {
  const pick = async (where: string, params: any[]) => names((await run(`SELECT c.id FROM customers c WHERE c.company_id = $1 AND ${where}`, [CO, ...params])).rows);
  const f = (format: 'structured' | 'mixed') => buildCustomerFilter(
    { age: { operator: 'between', value: [30, 39] } }, { tableAlias: 'c', startParamIndex: 2, storeCodeMode: 'skip', inputFormat: format });
  const s = f('structured'); const m = f('mixed');
  const p: any[] = [CO];
  const j = applyCustomerConditions([{ field: 'age', op: '>=', value: 30 }, { field: 'age', op: '<=', value: '39' }], 'AND', p)!;
  const i = buildSegmentCustomerWhere(CO, { customer: { age_min: 30, age_max: 39 } } as any, 1);
  return {
    structured: await pick(`TRUE${s.sql}`, s.params),
    mixed: await pick(`TRUE${m.sql}`, m.params),
    journey: await pick(j, p.slice(1)),
    inapp: names((await run(`SELECT c.id FROM customers c WHERE ${i.where}`, i.params)).rows),
    stats: names((await run(`SELECT c.id FROM customers c WHERE c.company_id = $1 AND ${customerAgeBandSql('c')} = '30대'`, [CO])).rows),
  };
}
const all = (v: string[]) => ({ structured: v, mixed: v, journey: v, inapp: v, stats: v });

describe('C229 나이 = 올해(KST) − 태어난 해', () => {
  it('① 2026-12-31 23:59(KST) = 1997년생은 29 · 1분 뒤 새해 = 30 · 네 길과 통계가 같은 고객 · 매일 작업 전에도', async () => {
    await at('2026-12-31T23:59:00+09:00');
    expect(await thirties()).toEqual(all([]));
    await at('2027-01-01T00:00:00+09:00');
    expect(await thirties()).toEqual(all(['dateOnly', 'fresh', 'sync', 'yearOnly']));
    await at('2028-01-01T00:00:00+09:00');
    expect(await thirties()).toEqual(all(['dateOnly', 'fresh', 'sync', 'yearOnly']));
    await at('2037-01-01T00:00:00+09:00');   // 40 이 되는 해
    expect(await thirties()).toEqual(all([]));
  });

  it('② 매일 작업 = 틀린 고객만 고치고 남은 수 0 · 다시 돌리면 0 · 나이만 아는 고객과 모르는 고객은 그대로 · 이듬해도', async () => {
    const ages = async () => Object.fromEntries((await run(`SELECT id, age FROM customers WHERE company_id = $1`, [CO])).rows.map((r) => [NAME[r.id], r.age]));
    await at('2027-01-01T00:05:00+09:00');
    const r = await refreshCustomerAges(run as any, 2);   // 묶음이 여러 번 도는 것까지(2명씩)
    expect(r.left).toBe(0);
    expect(r.fixed).toBeGreaterThanOrEqual(3);
    expect(await ages()).toEqual({ sync: 30, fresh: 30, dateOnly: 30, yearOnly: 30, ageOnly: 29, unknown: null });
    expect(await refreshCustomerAges(run as any)).toEqual({ fixed: 0, left: 0 });
    await at('2028-01-01T00:05:00+09:00');
    expect((await refreshCustomerAges(run as any)).left).toBe(0);
    expect(await ages()).toEqual({ sync: 31, fresh: 31, dateOnly: 31, yearOnly: 31, ageOnly: 29, unknown: null });
  });

  it('③ 다른 연결이 잡은 고객 = 기다리지 않고 남았다고 답한다 → 놓이면 고친다', async () => {
    await at('2029-01-01T00:05:00+09:00');
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query(`SELECT 1 FROM customers WHERE id = $1 FOR UPDATE`, [C.sync]);
      expect((await refreshCustomerAges(run as any)).left).toBe(1);
      await holder.query('ROLLBACK');
    } finally { holder.release(); }
    expect(await refreshCustomerAges(run as any)).toEqual({ fixed: 1, left: 0 });
  });

  it('⑤ 연령대 이름 = 경계 그대로(19 · 20 · 29 · 30 · 59 · 60 · 모름) · 목록 필터의 소수 경계값', async () => {
    await at('2030-06-01T00:00:00+09:00');
    const { rows } = await run(`SELECT age, ${customerAgeBandSql('c')} AS band FROM (SELECT NULL::int AS birth_year, NULL::date AS birth_date, a AS age FROM unnest(ARRAY[-1, 19, 20, 29, 30, 39, 40, 50, 59, 60, 99, NULL]::int[]) a) c`);
    expect(rows.map((r) => r.band)).toEqual(['10대 이하', '10대 이하', '20대', '20대', '30대', '30대', '40대', '50대', '50대', '60대 이상', '60대 이상', '미상']);
    const lo = await run(`SELECT COUNT(*)::int AS n FROM customers_unified WHERE company_id = $1 AND ${customerAgeSql()} >= $2::numeric AND ${customerAgeSql()} <= $3::numeric`, [CO, '32.5', '33.5']);
    expect(lo.rows[0].n).toBe(4);   // 1997년생 넷 = 33
  });

  it('④ 화면 밖 판정(여정 조건 갈래)도 같은 셈 = SQL 과 JS 가 한 값', async () => {
    const now = new Date('2030-01-01T00:00:00+09:00');
    await at(now.toISOString());
    const { rows } = await run(`SELECT *, ${customerAgeSql()} AS want FROM customers WHERE company_id = $1`, [CO]);
    expect(rows).toHaveLength(6);
    for (const r of rows) expect([NAME[r.id], customerAgeOf(r, now)]).toEqual([NAME[r.id], r.want]);
  });
});
