/**
 * C187 대행발송 예약 거절 사유를 담당자에게(뿌리 R125 · 설계서 docs/2026-12-14-c187-agency-dispatch-reject-reason-design.md §5)
 *
 * 접수 = 1214 폴라초이스코리아(4bc94563) · 잔액 부족으로 예약이 여덟 번 거절됐는데 담당자는 만료 때
 * 「발송 직전 검사에 필요한 시간이 지났습니다」만 받았다. 대상은 소스에서 뽑는다(손 목록 0).
 */
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

// 비용 추정(K6 마지막) 만 DB · 무료 잔량을 가짜로 — 나머지 K 는 순수 함수 · 소스 글자
const queryMock = vi.hoisted(() => vi.fn());
const readFreeMock = vi.hoisted(() => vi.fn());
vi.mock('../../config/database', () => ({ query: (...a: any[]) => queryMock(...a), pool: {}, default: {} }));
vi.mock('../free-messaging', async (orig) => ({ ...(await orig<typeof import('../free-messaging')>()), readFreeMessagingStatus: (...a: any[]) => readFreeMock(...a) }));

import {
  agencyDispatchRejectOf, AGENCY_BALANCE_SHORT_REASON, agencyBalanceShortLine,
  buildApprovedExpiredNotify, buildDispatchRejectedNotify, buildPassedNotify, buildReapprovalNotify,
} from '../agency-send-notify';
import { prepaidChargeAmount, estimatePrepaidSendCost } from '../prepaid';

const SRC = path.resolve(__dirname, '..', '..');
const FE = path.resolve(__dirname, '../../../../frontend/src');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

/** 백엔드 운영 소스 전부(시험 제외) */
function backendSources(): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = [];
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { if (ent.name !== '__tests__' && ent.name !== 'node_modules') walk(p); continue; }
      if (!/\.ts$/.test(ent.name) || /\.test\.ts$/.test(ent.name) || /\.d\.ts$/.test(ent.name)) continue;
      out.push({ file: path.relative(SRC, p).replace(/\\/g, '/'), text: fs.readFileSync(p, 'utf8') });
    }
  };
  walk(SRC);
  return out;
}
/** 여는 괄호 위치에서 짝 닫는 괄호까지(문자열 · 주석 안 괄호는 이 소스에서 짝이 맞다) */
function callArgs(s: string, open: number): string {
  let depth = 0;
  for (let i = open; i < s.length; i += 1) {
    if (s[i] === '(') depth += 1;
    else if (s[i] === ')') { depth -= 1; if (depth === 0) return s.slice(open + 1, i); }
  }
  throw new Error('괄호 짝 없음');
}
/** 이름( 부름 전부(정의 줄 제외) */
function callsOf(text: string, name: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`(?<!function )\\b${name}\\(`, 'g');
  for (const m of text.matchAll(re)) out.push(callArgs(text, (m.index as number) + name.length));
  return out;
}

const FOLLOW = '바로 충전해 주세요. 보낼 시각이 가까우면 충전해도 다시 예약을 시도할 시간이 없어 발송되지 않을 수 있습니다.';
const SHORT_EXTRA = { insufficientBalance: true, balance: 2084583.65, requiredAmount: 2309800.9 };   // 1214 실측 값

describe('K1 사유 CT — agencyDispatchRejectOf 값 표', () => {
  it('실제 잔액 부족(필요 > 잔액) = 직원 원문 · 금액 · 끝 줄', () => {
    expect(AGENCY_BALANCE_SHORT_REASON).toBe('잔액이 부족하여 예약하지 못하였습니다. 충전 후 이용 부탁드립니다.');
    expect(agencyDispatchRejectOf('INSUFFICIENT_BALANCE', SHORT_EXTRA))
      .toEqual({ reason: AGENCY_BALANCE_SHORT_REASON, followUp: FOLLOW, need: 2309800.9, have: 2084583.65 });
  });

  it('같은 코드라도 잔액 부족 꼴이 아니면 null(단가 미설정 · 회사 없음 · 차감 오류 · 시연 · 값 없음)', () => {
    const notShort: unknown[] = [
      undefined, null, {}, 'x',
      { insufficientBalance: true, balance: undefined, requiredAmount: 0 },   // 단가 미설정(prepaid.ts amount 0 · balance 없음)
      { insufficientBalance: true },                                          // 회사 없음 · 차감 중 오류 · 시연
      { insufficientBalance: true, balance: 100, requiredAmount: 100 },       // 같음 = 부족 아님
      { insufficientBalance: true, balance: 100, requiredAmount: 50 },
      { insufficientBalance: true, balance: '10', requiredAmount: '20' },
      { insufficientBalance: true, balance: Number.NaN, requiredAmount: 5 },
      { insufficientBalance: true, balance: 1, requiredAmount: Number.POSITIVE_INFINITY },
    ];
    for (const extra of notShort) expect(agencyDispatchRejectOf('INSUFFICIENT_BALANCE', extra), JSON.stringify(extra)).toBeNull();
  });

  it('문안 · 시각 코드 = 대행 문장 · 끝 줄 없음', () => {
    const blank = '문안에 채우지 않은 자리가 있어 예약하지 못했습니다. 로그인하여 문안을 고쳐 주세요.';
    expect(agencyDispatchRejectOf('LINK_PLACEHOLDER_UNEDITED')).toEqual({ reason: blank, followUp: '' });
    expect(agencyDispatchRejectOf('BENEFIT_PLACEHOLDER_UNEDITED')).toEqual({ reason: blank, followUp: '' });
    expect(agencyDispatchRejectOf('UNKNOWN_VARIABLE'))
      .toEqual({ reason: '문안에 명단에 없는 항목이 있어 예약하지 못했습니다. 로그인하여 문안을 고쳐 주세요.', followUp: '' });
    expect(agencyDispatchRejectOf('NIGHT_AD_RESTRICTED'))
      .toEqual({ reason: '광고 문자를 보낼 수 없는 시각이라 예약하지 못했습니다. 로그인하여 보낼 시각을 다시 정해 주세요.', followUp: '' });
  });

  it('사람이 풀 수 없거나 다시 하면 풀리는 코드 = null', () => {
    for (const code of ['SPAM_BLOCKED', 'COMMIT_FAILED', 'DISPATCH_ERROR', 'ATTEMPT_BUSY', 'SPLIT_INVALID', 'SPLIT_SPAN_TOO_LONG', 'DEMO_BLOCKED', '']) {
      expect(agencyDispatchRejectOf(code, SHORT_EXTRA), code).toBeNull();
    }
  });

  it('담당자 문장에 줄표 · 코드값 · 원문 금액 문장이 없다', () => {
    const all = ['INSUFFICIENT_BALANCE', 'LINK_PLACEHOLDER_UNEDITED', 'UNKNOWN_VARIABLE', 'NIGHT_AD_RESTRICTED']
      .map((c) => agencyDispatchRejectOf(c, SHORT_EXTRA)!)
      .flatMap((r) => [r.reason, r.followUp]);
    for (const t of all) {
      expect(t).not.toMatch(/[—–]/);
      expect(t).not.toMatch(/[A-Z_]{3,}/);
      expect(t).not.toMatch(/필요:|슈퍼관리자/);
    }
  });
});

describe('K1 문자 — 첫 거절 · 만료 · 잔액 줄', () => {
  it('첫 거절 문자 = 사유 · 건 · 보낼 시각 · 끝 줄', () => {
    expect(buildDispatchRejectedNotify({ label: '폴라초이스 12월', whenText: '12월 14일 14:00', reason: AGENCY_BALANCE_SHORT_REASON, followUp: FOLLOW }))
      .toBe([`[대행발송] ${AGENCY_BALANCE_SHORT_REASON}`, '건: 폴라초이스 12월', '보낼 시각: 12월 14일 14:00', FOLLOW].join('\n'));
  });

  it('승인된 건 만료 문자 = 마지막 시도 결과대로 세 갈래', () => {
    const head = ['[대행발송] 요청한 시각에 발송하지 못했습니다.', '건: 폴라초이스 12월'];
    expect(buildApprovedExpiredNotify({ label: '폴라초이스 12월', attempt: { reason: AGENCY_BALANCE_SHORT_REASON } }))
      .toBe([...head, AGENCY_BALANCE_SHORT_REASON].join('\n'));
    expect(buildApprovedExpiredNotify({ label: '폴라초이스 12월', attempt: { reason: null } }))
      .toBe([...head, '예약을 넣지 못했습니다. 로그인하여 보낼 시각을 다시 정해 주세요.'].join('\n'));
    expect(buildApprovedExpiredNotify({ label: '폴라초이스 12월', attempt: null }))
      .toBe([...head, '발송 직전 검사에 필요한 시간이 지났습니다. 로그인하여 시각을 다시 정해 주세요.'].join('\n'));
  });

  it('잔액 줄 = 차감과 같은 금액 표기 · 「보낼 시각 전까지」 약속 0', () => {
    expect(agencyBalanceShortLine(2309800.9, 2084583.65))
      .toBe('요청 건수 기준 비용은 2,309,800.9원인데 지금 잔액은 2,084,583.65원입니다. 충전하지 않으면 예약하지 못해 발송되지 않으니 미리 충전해 주세요.');
  });

  it('승인 · 재승인 요청 문자의 잔액 줄 = 건수 줄 뒤 · 승인 줄 앞(세 꼴) · 없으면 문장 그대로', () => {
    const bl = agencyBalanceShortLine(2309800.9, 2084583.65);
    const base = { label: '가을 행사', whenText: '12월 14일 14:00', count: 89354, approveUrl: 'https://example.invalid/a' };
    const cases = [
      { text: buildPassedNotify({ ...base, balanceLine: bl }), approve: '아래 주소에서 바로 승인해 주세요' },
      { text: buildPassedNotify({ ...base, originalWhenText: '12월 14일 13:00', balanceLine: bl }), approve: '이 시각이 괜찮으시면 아래 주소에서 승인해 주세요' },
      { text: buildReapprovalNotify({ ...base, balanceLine: bl }), approve: '아래 주소에서 다시 승인해 주세요' },
    ];
    for (const { text, approve } of cases) {
      const lines = text.split('\n');
      const iCount = lines.findIndex((l) => l.startsWith('요청 건수:'));
      const iBal = lines.indexOf(bl);
      const iApprove = lines.findIndex((l) => l.includes(approve));
      expect(iCount, text).toBeGreaterThanOrEqual(0);
      expect(iBal, text).toBeGreaterThan(iCount);
      expect(iApprove, text).toBeGreaterThan(iBal);
    }
    expect(buildPassedNotify(base)).toBe(buildPassedNotify({ ...base, balanceLine: '' }));
    expect(buildReapprovalNotify(base)).toBe(buildReapprovalNotify({ ...base, balanceLine: '' }));
  });
});

const W = read('utils/agency-send-worker.ts');

describe('K2 거절을 남기는 사건 = 사유 CT 를 지난다(워커 소스에서 뽑음)', () => {
  it('dispatch_retry 를 남기는 자리 전수: ATTEMPT_BUSY 둘 밖은 사유 칸(rejPayload)', () => {
    const sites = [...W.matchAll(/(?:logEvent|insertAgencyEvent)\([^,()]+,\s*'dispatch_retry',\s*([^\n]*)/g)].map((m) => m[1]);
    const busy = sites.filter((s) => s.includes("code: 'ATTEMPT_BUSY'"));
    const rest = sites.filter((s) => !s.includes("code: 'ATTEMPT_BUSY'"));
    expect(busy).toHaveLength(2);
    expect(rest.length).toBeGreaterThanOrEqual(1);
    for (const s of rest) expect(s).toContain('...rejPayload');
    // 사건 종류를 쓰는 다른 꼴(kind: 'dispatch_retry' 등)이 없다 — 리터럴은 사건 기록 · 읽기 SQL · 시도 결과 목록뿐
    const all = [...W.matchAll(/'dispatch_retry'/g)].length;
    const reads = [...W.matchAll(/kind (?:=|!==) 'dispatch_retry'/g)].length;   // SQL 조건 · 읽은 줄 비교
    const listed = [...W.matchAll(/DISPATCH_OUTCOME_KINDS = \[[^\]]*'dispatch_retry'/g)].length;
    expect(all).toBe(sites.length + reads + listed);
  });

  it('dispatch_rejected 사건도 같은 사유 칸 · 사유 칸 = 사유 CT 결과', () => {
    const at = W.indexOf("notifyFailed('dispatch_rejected'");
    expect(at).toBeGreaterThan(0);
    expect(callArgs(W, at + 'notifyFailed'.length)).toContain('...rejPayload');
    expect(W).toMatch(/const rej = agencyDispatchRejectOf\(code, err instanceof DirectSendError \? err\.extra : undefined\);/);
    expect(W).toMatch(/const rejPayload = rej \? \{ reason: rej\.reason, need: rej\.need, have: rej\.have \} : \{\};/);
  });
});

describe('K3 첫 거절 한 통', () => {
  const catchSeg = W.slice(W.indexOf("const code = err instanceof DirectSendError ? err.code : 'DISPATCH_ERROR';"), W.indexOf('async function reapprovalWindowMissed('));
  it('첫 판정은 사건 기록 앞 · 안내는 approved 되돌리기가 된 블록 안 · 워커에 한 곳', () => {
    const iFirst = catchSeg.indexOf('const first = rej ? await isFirstDispatchReject(row, rej.reason) : false;');
    const iBlock = catchSeg.indexOf("if (await setStatus(row.id, 'approved', { ...RELEASE }, token)) {");
    const iLog = catchSeg.indexOf("await logEvent(row.id, 'dispatch_retry', { code, message: String(err?.message || ''), ...rejPayload });");
    const iNotify = catchSeg.indexOf('await notifyManager({', iBlock);
    const iTold = catchSeg.indexOf("onQueued: async () => { await logEvent(row.id, 'dispatch_reject_notified', { reason }); },");
    expect(iFirst).toBeGreaterThan(0);
    expect(iBlock).toBeGreaterThan(iFirst);
    expect(iLog).toBeGreaterThan(iBlock);
    expect(iNotify).toBeGreaterThan(iLog);
    expect(iTold).toBeGreaterThan(iNotify);   // 알린 기록 = 안내 함수가 실제 적재 결과로 부르는 콜백 안
    const block = catchSeg.slice(iBlock, catchSeg.indexOf('\n    }\n', iBlock));
    expect(block).toContain('if (first && rej)');
    expect(block).toContain('buildDispatchRejectedNotify(');
    expect(block).not.toMatch(/\n\s+(?:await )?logEvent\(row\.id, 'dispatch_reject_notified'/);   // 콜백 밖 기록 0
    expect([...W.matchAll(/buildDispatchRejectedNotify\(/g)]).toHaveLength(1);
    // 알린 기록을 남기는 자리 = 이 한 곳 · 읽는 자리 = 첫 판정 SQL 한 곳
    expect([...W.matchAll(/'dispatch_reject_notified'/g)]).toHaveLength(2);
  });
  it('첫 판정 열쇠 = 이 승인 뒤 그 사유를 알린 기록(dispatch_reject_notified) · 시도 기록 · 코드 열쇠 0', () => {
    const fn = W.slice(W.indexOf('async function isFirstDispatchReject('), W.indexOf('const DISPATCH_OUTCOME_KINDS'));
    expect(fn).toContain("kind = 'dispatch_reject_notified' AND payload->>'reason' = $2");
    expect(fn).not.toContain('dispatch_retry');
    expect(fn).not.toContain("payload->>'code'");
    expect(fn).toContain('row.approved_at');
  });
  it('담당자 안내 = 실제 적재 1건 이상일 때만 onQueued(상한 안 = 바로 · 상한 뒤 = 늦게 끝난 결과로) · 반환 값 없음(다른 부르는 곳 그대로)', () => {
    const fn = W.slice(W.indexOf('export async function notifyManager('), W.indexOf('const managerPhonesOf'));
    expect(fn).toContain('}): Promise<void> {');
    expect(fn).toContain('if (inserted > 0 && opts.onQueued) await opts.onQueued(inserted)');
    expect(fn).toContain('void work.then((n) => (n > 0 ? late(n) : undefined))');
    expect([...fn.matchAll(/onQueued\(|late\(n\)/g)]).toHaveLength(2);   // 부르는 자리 = 이 둘
  });
});

describe('K4 승인된 건 만료 문자 = 마지막 시도 결과를 읽는다', () => {
  it('buildApprovedExpiredNotify 부름 전부(운영 소스)가 attempt 를 넘기고 · 그 값은 lastDispatchAttemptOf', () => {
    const calls = backendSources().flatMap(({ text }) => callsOf(text, 'buildApprovedExpiredNotify'));
    expect(calls.length).toBeGreaterThanOrEqual(1);
    for (const c of calls) expect(c).toMatch(/\battempt\b/);
    expect(W).toContain('const attempt = wasApproved ? await lastDispatchAttemptOf(row).catch(() => null) : null;');
  });
  it('시도 결과 목록 = 승인 뒤 예약 시도 · 재검사가 남기는 결과 사건(워커 소스에 실제로 남는 종류)', () => {
    const m = W.match(/const DISPATCH_OUTCOME_KINDS = \[([^\]]*)\]/);
    expect(m).not.toBeNull();
    const kinds = [...(m as RegExpMatchArray)[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
    expect(kinds.sort()).toEqual(['dispatch_deadline_passed', 'dispatch_error', 'dispatch_retry', 'dispatch_stuck_recovered', 'final_test_error', 'lock_recovered', 'spam_check_error']);
    for (const k of kinds) expect(W, k).toMatch(new RegExp(`(?:logEvent|insertAgencyEvent)\\([^,()]+,\\s*'${k}'`));
    const fn = W.slice(W.indexOf('async function lastDispatchAttemptOf('), W.indexOf('// ────────────── A.'));
    expect(fn).toContain('kind = ANY($2::text[])');
    expect(fn).toContain('ORDER BY created_at DESC LIMIT 1');
    expect(fn).toContain('row.approved_at');
    expect(fn).toContain("last.kind !== 'dispatch_retry'");
  });
});

describe('K5 승인 · 재승인 요청 문자 = 잔액 줄', () => {
  it('buildPassedNotify · buildReapprovalNotify 부름 전부(운영 소스)가 balanceLine 을 넘긴다', () => {
    const calls = backendSources().flatMap(({ text }) => [...callsOf(text, 'buildPassedNotify'), ...callsOf(text, 'buildReapprovalNotify')]);
    expect(calls).toHaveLength(8);
    for (const c of calls) expect(c).toMatch(/\bbalanceLine\b/);
  });
  it('잔액 줄 판정 = 비용 추정 CT · 차감 금액 식 · 사건 balance_short', () => {
    const fn = W.slice(W.indexOf('async function balanceShortLineOf('), W.indexOf('async function isFirstDispatchReject('));
    expect(fn).toContain('estimatePrepaidSendCost(');
    expect(fn).toContain('if (!c.prepaid || c.unset || c.freeUnknown) return');   // 무료 잔량을 못 읽으면 비용을 모름 = 줄 0
    expect(fn).toContain('prepaidChargeAmount(c.unitPrice, c.chargeCount)');
    expect(fn).toContain("logEvent(row.id, 'balance_short'");
    expect(fn).toContain('agencyBalanceShortLine(');
  });
});

describe('K6 비용 · 금액 식 = prepaid.ts 한 곳', () => {
  const P = read('utils/prepaid.ts');
  const S = read('utils/campaign-split.ts');
  it('비용 추정 정의 = prepaid.ts:estimatePrepaidSendCost 하나 · 나눠 보내기는 그것을 부르고 지금 식 그대로', () => {
    const defs = backendSources().filter(({ text }) => /SELECT billing_type, balance, unit_price_basis, cost_per_sms/.test(text) && /function estimate\w*Cost\(/.test(text));
    expect(defs.map((d) => d.file)).toEqual(['utils/prepaid.ts']);
    expect(S).not.toContain('cost_per_sms');
    expect(S).toContain('estimatePrepaidSendCost(');
    expect(S).toContain('Math.round(c.unitPrice * c.chargeCount)');
    expect(P).toMatch(/export async function estimatePrepaidSendCost\(/);
  });
  it('차감 금액 식 = prepaidChargeAmount 하나 · prepaidDeduct 가 부른다', () => {
    expect([...P.matchAll(/Math\.round\(unitPrice \* chargeCount \* 100\) \/ 100/g)]).toHaveLength(1);
    const deduct = P.slice(P.indexOf('export async function prepaidDeduct('), P.indexOf('export async function prepaidRefund('));
    expect(deduct).toContain('const totalAmount = prepaidChargeAmount(unitPrice, chargeCount);');
  });
  it('값 표 — 차감과 같은 소수 둘째 자리(원 단위 반올림이면 부족으로 잘못 읽는 잔액)', () => {
    expect(prepaidChargeAmount(25.85, 89354)).toBe(2309800.9);   // 1214 실측 필요액
    expect(prepaidChargeAmount(0.1, 3)).toBe(0.3);
    expect(prepaidChargeAmount(9.9, 0)).toBe(0);
    const balance = 2309800.95;
    expect(prepaidChargeAmount(25.85, 89354) > balance).toBe(false);   // 차감은 된다
    expect(Math.round(25.85 * 89354) > balance).toBe(true);            // 원 단위였다면 부족이라고 썼다
  });
  it('비용 추정 — 무료 잔량을 읽으면 빼고 · 못 읽으면 0 으로 셈 + freeUnknown(나눠 보내기 셈 그대로 · 대행 잔액 줄 0)', async () => {
    queryMock.mockResolvedValue({ rows: [{ billing_type: 'prepaid', balance: 1000, unit_price_basis: 'vat_included', cost_per_lms: 25.85 }] });
    readFreeMock.mockResolvedValueOnce({ lines: [{ type: 'LMS', remaining: 30 }] });
    expect(await estimatePrepaidSendCost('c', 'LMS', 100))
      .toEqual({ prepaid: true, balance: 1000, unitPrice: 25.85, chargeCount: 70, unset: false, freeUnknown: false });
    readFreeMock.mockRejectedValueOnce(new Error('무료 잔량 조회 실패'));
    expect(await estimatePrepaidSendCost('c', 'LMS', 100))
      .toEqual({ prepaid: true, balance: 1000, unitPrice: 25.85, chargeCount: 100, unset: false, freeUnknown: true });
  });
});

describe('K7 진행 기록 화면', () => {
  const L = fs.readFileSync(path.join(FE, 'components/agency/AgencyEventLog.tsx'), 'utf8');
  const labelKeys = new Set([...L.slice(L.indexOf('const EVENT_LABEL'), L.indexOf('};', L.indexOf('const EVENT_LABEL'))).matchAll(/^\s+([a-z_]+): '/gm)].map((m) => m[1]));
  it('거절 두 종류 = 서버 사유 · 금액을 그리고 원문 message 는 그리지 않는다', () => {
    const at = L.indexOf("(e.kind === 'dispatch_retry' || e.kind === 'dispatch_rejected')");
    expect(at).toBeGreaterThan(0);
    const branch = L.slice(at, L.indexOf('\n  }\n', at));
    expect(branch).toContain('e.payload.reason');
    expect(branch).toContain('e.payload.need');
    expect(branch).toContain('e.payload.have');
    expect(branch).not.toMatch(/payload\??\.message/);
  });
  it('balance_short 문장 · 금액', () => {
    expect(labelKeys.has('balance_short')).toBe(true);
    expect(L).toMatch(/e\.kind === 'balance_short'[^\n]*e\.payload\.estimate[^\n]*e\.payload\.balance/);
  });
  it('워커가 남기는 사건 종류 전부 = 문장표에 있다(미등재 = 「진행 상황을 기록했습니다」로 뭉개짐)', () => {
    const kinds = new Set([
      ...[...W.matchAll(/(?:logEvent|insertAgencyEvent)\([^,()]+,\s*'([a-z_]+)'/g)].map((m) => m[1]),
      ...[...W.matchAll(/notifyFailed\('([a-z_]+)'/g)].map((m) => m[1]),
    ]);
    expect(kinds.size).toBeGreaterThan(20);
    const missing = [...kinds].filter((k) => !labelKeys.has(k));
    expect(missing).toEqual([]);
  });
});

describe('K3 담당자 안내 행동 — 알린 기록은 실제 적재 결과만 따른다(가짜 큐 · 가짜 시계)', () => {
  const base = { companyId: '00000000-0000-0000-0000-000000000001', requestId: '00000000-0000-0000-0000-000000000002', phones: ['01000001111'], text: 't', title: 't' };
  const load = async (bulk: () => Promise<number>) => {
    vi.resetModules();
    vi.doMock('../sms-queue', () => ({ getAuthSmsTable: async () => 'T', bulkInsertSmsQueue: bulk, insertTestSmsQueue: async () => {}, toKoreaTimeStr: () => '' }));
    vi.doMock('../../config/database', () => ({
      query: async () => ({ rows: [], rowCount: 0 }), mysqlQuery: async () => [],
      pool: { connect: async () => { throw new Error('x'); } }, default: { connect: async () => { throw new Error('x'); } },
    }));
    return import('../agency-send-worker');
  };
  it('상한 안 적재 = 바로 한 번 · 상한 뒤 늦게 적재 = 그때 한 번 · 늦게 실패 · 적재 0 = 안 부름', async () => {
    vi.useFakeTimers();
    try {
      let w = await load(async () => 1);
      const quick: number[] = [];
      await w.notifyManager({ ...base, onQueued: async (n) => { quick.push(n); } });
      expect(quick).toEqual([1]);

      let settle!: (v: number | Error) => void;
      const deferred = () => new Promise<number>((res, rej) => { settle = (v) => (v instanceof Error ? rej(v) : res(v)); });
      w = await load(deferred);
      const late: number[] = [];
      const p = w.notifyManager({ ...base, onQueued: async (n) => { late.push(n); } });
      await vi.advanceTimersByTimeAsync(60_000);
      await p;                       // 상한에서 돌아온다
      expect(late).toEqual([]);      // 아직 적재 결과 없음 = 기록 0
      settle(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(late).toEqual([1]);     // 늦게 끝난 적재 = 그때 한 번

      w = await load(deferred);
      const failed: number[] = [];
      const q = w.notifyManager({ ...base, onQueued: async (n) => { failed.push(n); } });
      await vi.advanceTimersByTimeAsync(60_000);
      await q;
      settle(new Error('늦은 적재 실패'));
      await vi.advanceTimersByTimeAsync(0);
      expect(failed).toEqual([]);

      w = await load(async () => 0);
      const none: number[] = [];
      await w.notifyManager({ ...base, onQueued: async (n) => { none.push(n); } });
      expect(none).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  }, 120_000);
});