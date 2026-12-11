// replaces: none
/**
 * ★ 2026-12-10 C183 잠긴 첨부 — 후보 · 기억 규칙 · 소유 계약(설계서 docs/2026-12-10-agency-mail-locked-excel-design.md §7 시험 3 · 4 · 7 · 10).
 * 계약 = 소스에서 기계로 뽑는다(반려 자리 · 직원 메일 · 봉인 저장 · 링크 화면 노출).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { monthTokens, learnSecret, buildPasswordCandidates, RULE_SLOT, lockedFileLabel, mailTextPasswords } from '../agency-send-unlock';

/** 서울 날짜 → 그 날 정오(UTC 03:00) */
const kst = (y: number, m: number, d = 10) => new Date(Date.UTC(y, m - 1, d, 3));

describe('monthTokens · learnSecret', () => {
  it('10월 앞 = 여섯 자리 + 다섯 자리 · 10월부터 = 여섯 자리', () => {
    expect(monthTokens({ y: 2026, m: 4 })).toEqual(['202604', '20264']);
    expect(monthTokens({ y: 2026, m: 11 })).toEqual(['202611']);
  });

  it('기준 월 · 전 월 연월 = 규칙 · 숫자에 붙은 연월 · 연월 없음 = 그대로 값', () => {
    expect(learnSecret('!@Nars202611', kst(2026, 11))).toEqual({ secret: `!@Nars${RULE_SLOT}`, isRule: true });
    expect(learnSecret('!@Nars202610', kst(2026, 11))).toEqual({ secret: `!@Nars${RULE_SLOT}`, isRule: true });
    expect(learnSecret('!@Sh20254', kst(2025, 4))).toEqual({ secret: `!@Sh${RULE_SLOT}`, isRule: true });
    expect(learnSecret('!@Cpb202601', kst(2026, 1, 3))).toEqual({ secret: `!@Cpb${RULE_SLOT}`, isRule: true });
    expect(learnSecret('!@Cpb202512', kst(2026, 1, 3))).toEqual({ secret: `!@Cpb${RULE_SLOT}`, isRule: true });
    expect(learnSecret('91202611', kst(2026, 11))).toEqual({ secret: '91202611', isRule: false });
    expect(learnSecret('Xy-1234', kst(2026, 11))).toEqual({ secret: 'Xy-1234', isRule: false });
  });
});

describe('buildPasswordCandidates(회사 미정 = 기억 조회 0)', () => {
  const base = kst(2026, 12);
  it('직원 값 먼저 · 본문 라벨 꼴 · 같은 값 한 번 · 255자 넘으면 뺀다', async () => {
    const body = '안녕하세요\n암호: a1\n비밀번호 : b2\nPW=c3\npassword d4\n패스워드：e5\n비번 a1\nmypw: no\n' + `암호 ${'x'.repeat(256)}`;
    const c = await buildPasswordCandidates({ baseAt: base, companyId: null, bodyText: body, staff: ['s1', 'a1'] });
    expect(c.map((x) => [x.value, x.source])).toEqual([['s1', 'staff'], ['a1', 'staff'], ['b2', 'body'], ['c3', 'body'], ['d4', 'body'], ['e5', 'body']]);
  });

  it('본문 · 기억 합쳐 40 상한 · 직원 값은 상한 밖', async () => {
    const body = Array.from({ length: 50 }, (_, i) => `암호: v${i}`).join('\n');
    const c = await buildPasswordCandidates({ baseAt: base, companyId: null, bodyText: body, staff: ['s1', 's2'] });
    expect(c.filter((x) => x.source === 'body')).toHaveLength(40);
    expect(c.slice(0, 2).map((x) => x.value)).toEqual(['s1', 's2']);
  });
});

const SRC = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.ts$/.test(name)) out.push(p);
  }
  return out;
}
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe('본문 후보(mailTextPasswords) · 보류 화면 이름(lockedFileLabel)(Codex 코드 1R #3 ~ 6R)', () => {
  it('본문 후보 = 라벨 자리마다(앞 라벨이 뒤 라벨을 삼키지 않음) · 구분자 뒤 값은 글자 꼴 무관 · 붙은 값은 숫자 · 기호로 시작할 때만', () => {
    const cases: Array<[string, string[]]> = [
      ['암호: !@Nars202612', ['!@Nars202612']],
      ['이번 달 (암호: !@Nars202612)', ['!@Nars202612)', '!@Nars202612']],
      ['첨부 암호 (PW: Blue-Orchid)', ['(PW:', 'Blue-Orchid)', 'Blue-Orchid']],
      ['첨부 암호\n암호: Blue-Orchid', ['암호:', 'Blue-Orchid']],
      ['비밀번호 1234 입니다', ['1234']],
      ['요청서_암호9328.xlsx', ['9328']],
      ['암호화 파일 보냅니다', []],
      ['newpw1 그대로', []],
    ];
    for (const [text, values] of cases) expect(mailTextPasswords(text), text).toEqual(values);
  });
  it('보류 화면 첨부 이름 = 「첨부 N.확장자」(고객이 쓴 이름 0 · 엑셀 첨부 차례 · Codex 코드 5R #3)', () => {
    expect(lockedFileLabel('request_pw1234.xlsx', 2)).toBe('첨부 2.xlsx');
    expect(lockedFileLabel('202612암호1234.xlsx', 1)).toBe('첨부 1.xlsx');
    expect(lockedFileLabel('첨부 1.xlsx', 2)).toBe('첨부 2.xlsx');
    expect(lockedFileLabel(undefined, 3)).toBe('첨부 3');
  });
});

describe('소유 계약(소스에서 뽑음)', () => {
  it('직원 알림 = 메일 틱 밖 자기 주기(자기 advisory lock) · 메일 틱은 알림을 보내지 않는다(Codex 코드 1R #2)', () => {
    const w = read('utils/agency-send-mail-worker.ts');
    const tick = w.slice(w.indexOf('export async function runAgencyMailTick('), w.indexOf('export async function runHoldNoticeTick('));
    expect(tick).not.toContain('sendHoldNotices(');
    const notice = w.slice(w.indexOf('export async function runHoldNoticeTick('), w.indexOf('export function startAgencySendMailWorker('));
    expect(notice).toContain("pg_try_advisory_lock(hashtext('agency-hold-notice-worker'))");
    expect(notice).toContain('await sendHoldNotices();');
    const start = w.slice(w.indexOf('export function startAgencySendMailWorker('));
    expect(start).toContain('setInterval(() => { void runAgencyMailTick(); }, TICK_MS);');
    expect(start).toContain('setInterval(() => { void runHoldNoticeTick(); }, TICK_MS);');
  });

  it('보류 화면 = 고객 글 0(제목 NULL · 첨부 = lockedFileLabel) · 접수 단위 이름 = 고객 이름 그대로(가림 0 · Codex 코드 1R #3 ~ 6R)', () => {
    const u = read('utils/agency-send-unlock.ts');
    const hold = u.slice(u.indexOf('export async function holdLockedMail('), u.indexOf('export async function closeHold('));
    expect(hold).toContain('name: cleanText(f.name, 200)');
    expect(hold).not.toMatch(/o\.subject/);
    expect(u).not.toMatch(/BODY_PASSWORD_RE|SHOWN_SECRET_RE|shownText|hideSecretLines|lockedFileName|maskSecrets|h\.subject|메일 제목/);
    const w = read('utils/agency-send-mail-worker.ts');
    expect(count(w, 'lockedFileLabel(a.filename, i + 1)')).toBe(2);
    expect(w).not.toMatch(/a\.filename = /);   // 첨부 이름을 바꾸는 곳 0(보류 목록에만 lockedFileLabel)
    const close = u.slice(u.indexOf('export async function closeHold('));
    expect(close).toContain('o.notice.text ? cleanText(o.notice.text, Infinity)');   // 고객 대신 받는 반려 안내 = 자르지 않음(Codex 코드 8R)
    expect(read('../../frontend/src/pages/AgencyUnlockPage.tsx')).not.toMatch(/subject/);
  });

  it('링크 화면 = 토큰마다 새로 띄움(같은 탭 다른 링크 · Codex 코드 1R #1)', () => {
    const page = readFileSync(join(SRC, '..', '..', 'frontend', 'src', 'pages', 'AgencyUnlockPage.tsx'), 'utf8');
    expect(page).toContain('return <UnlockView key={token} token={token} />;');
    expect(count(page, 'useApproveToken()')).toBe(1);
    const view = page.slice(page.indexOf('function UnlockView('));
    expect(view).not.toContain('useApproveToken()');
  });

  it('메일 워커 반려 = rejectMail 한 함수(고객 반려 회신 · 원장 반려 쓰기는 그 안과 자동 발신 갈래뿐)', () => {
    const w = read('utils/agency-send-mail-worker.ts');
    expect(count(w, "finalizeIntake(claimed.id, 'rejected'")).toBe(2);
    expect(count(w, 'sendRejectReply(')).toBe(2);
    const body = w.slice(w.indexOf('const rejectMail = async'), w.indexOf("if (isAuto) {"));
    expect(count(body, "finalizeIntake(claimed.id, 'rejected'")).toBe(1);
    expect(count(body, 'sendRejectReply(')).toBe(1);
    expect(body).toContain('closeHold(claimed.id');
  });

  it('직원 메일을 보내는 곳 = agency-send-unlock.ts 하나 · 암호 봉인 저장 = 같은 파일 하나', () => {
    const files = walk(SRC).map((p) => ({ p: p.slice(SRC.length + 1).replace(/\\/g, '/'), s: readFileSync(p, 'utf8') }));
    const users = (needle: string) => files.filter((f) => f.s.includes(needle)).map((f) => f.p).sort();
    expect(users('sendAgencyStaffMail(')).toEqual(['utils/agency-mailer.ts', 'utils/agency-send-unlock.ts']);
    expect(users('sealSecretAlways(')).toEqual(['utils/agency-send-unlock.ts', 'utils/secret-box.ts']);
  });

  it('링크 알림 void = voidLinkNotices 한 함수(다시 보류 · 닫힘 · 이어감 · 보낼 · 경보 · 경보 낸 줄 모두 · Codex 코드 2R #3)', () => {
    const u = read('utils/agency-send-unlock.ts');
    expect(count(u, "SET status = 'void'")).toBe(1);
    expect(count(u, 'await voidLinkNotices(client, ')).toBe(3);
    expect(u).toContain("status IN ('pending', 'alerting', 'gave_up') AND kind IN ('unlock', 'manual')");
  });

  it('워커 후보 글 = 본문만(제목 · 첨부 이름은 후보로 쓰지 않는다 · Codex 코드 3R #1 #4)', () => {
    const w = read('utils/agency-send-mail-worker.ts');
    expect(w).toContain('bodyText: mail.text, staff: holdHistory?.staff ?? [] });');
  });

  it('보류 표를 쓰는 곳 = CT 한 파일(읽기 = 관리자 목록 CT · 워커 보류 이력 가드)', () => {
    const files = walk(SRC).map((p) => ({ p: p.slice(SRC.length + 1).replace(/\\/g, '/'), s: readFileSync(p, 'utf8') }));
    const writers = files.filter((f) => /(INSERT INTO|UPDATE)\s+agency_send_(mail_holds|hold_notices|file_passwords)\b/.test(f.s)).map((f) => f.p);
    expect(writers).toEqual(['utils/agency-send-unlock.ts']);
  });

  it('링크 화면 = native dialog 0 · 모델명 0 · 화면 글자 줄표 0', () => {
    const page = readFileSync(join(SRC, '..', '..', 'frontend', 'src', 'pages', 'AgencyUnlockPage.tsx'), 'utf8');
    expect(page).not.toMatch(/\b(alert|confirm|prompt)\(/);
    expect(page).not.toMatch(/Opus|Sonnet|Haiku|GPT|Claude|Anthropic|claude-/);
    const code = page.split('\n').filter((l) => !/^\s*(\*|\/\*\*|\/\/)/.test(l)).join('\n');
    expect(code).not.toContain('—');
  });
});
