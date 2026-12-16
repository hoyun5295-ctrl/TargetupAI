// replaces: none
/**
 * ★ 2026-12-16 C191 대행발송 같은 날 겹치는 접수(뿌리 R132 · 설계서 docs/2026-12-16-agency-overlap-confirm-design.md §7 T1 · T2 · T3 · T6 · T7).
 *   접수 = 금강제화 순천점 두 건(같은 3,091명 · 같은 13:00)이 앞 건 취소를 잊어 둘 다 나갔다.
 *   T1 대행 접수를 승인으로 바꾸는 쓰기 = 승인 CT 두 곳뿐 · 두 곳 모두 관문(발신 인증 앞) → 잠금 → 정리 → 승인 UPDATE 순서 · 정리 뒤 실패 = 남기기 + COMMIT
 *   T2 겹침 비율 = 작은 쪽 기준 절반 · T3 판정 다섯 갈래 · T6 승인 요청 문자 네 곳 · T7 입구 · 화면이 확인값을 나른다
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { isAgencyOverlap, decideAgencyOverlap, AGENCY_OVERLAP_MIN_RATIO, type AgencyOverlapView } from '../agency-send-overlap';
import { buildPassedNotify, buildReapprovalNotify } from '../agency-send-notify';

const SRC = join(__dirname, '..', '..');
const FE = join(SRC, '..', '..', 'frontend', 'src');
const src = (p: string) => readFileSync(join(SRC, p), 'utf8');
const fe = (p: string) => readFileSync(join(FE, p), 'utf8');

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === '__tests__' || n === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out); else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

/** 함수 몸(이름부터 다음 최상위 export 앞까지) */
function bodyOf(text: string, name: string): string {
  const at = text.indexOf(`export async function ${name}(`);
  expect(at, name).toBeGreaterThanOrEqual(0);
  const next = text.indexOf('\nexport ', at + 10);
  return text.slice(at, next < 0 ? undefined : next);
}

describe('T1 승인으로 바꾸는 쓰기 = 승인 CT 두 곳 · 관문 순서', () => {
  it('UPDATE agency_send_requests … status = \'approved\' 를 쓰는 파일 = agency-send-approve · agency-send-change 둘뿐', () => {
    const writers: string[] = [];
    for (const f of walk(SRC)) {
      const t = readFileSync(f, 'utf8');
      const re = /UPDATE agency_send_requests[\s\S]*?`/g;
      // SET 칸만 본다(WHERE status = 'approved' = 승인된 건을 다음 상태로 = 승인 쓰기 아님)
      for (const m of t.matchAll(re)) if (/status = 'approved'/.test(m[0].split(/\bWHERE\b/)[0])) writers.push(f.replace(SRC, '').replace(/\\/g, '/'));
    }
    expect([...new Set(writers)].sort()).toEqual(['/utils/agency-send-approve.ts', '/utils/agency-send-change.ts']);
  });

  for (const [file, fn] of [['utils/agency-send-approve.ts', 'approveAgencyRequestTx'], ['utils/agency-send-change.ts', 'overrideSpamBlockTx']] as const) {
    it(`${fn} = 관문(발신 인증 앞) → BEGIN → FOR UPDATE → 정리 → 승인 UPDATE`, () => {
      const b = bodyOf(src(file), fn);
      const pos = (s: string) => { const i = b.indexOf(s); expect(i, `${fn}: ${s}`).toBeGreaterThanOrEqual(0); return i; };
      const gate = pos('agencyOverlapGate(');
      expect(gate).toBeLessThan(pos('agencySenderAuthGate('));
      expect(pos('agencySenderAuthGate(')).toBeLessThan(pos("'BEGIN'"));
      expect(pos("'BEGIN'")).toBeLessThan(pos('FOR UPDATE'));
      expect(pos('FOR UPDATE')).toBeLessThan(pos('settleAgencyOverlapCancel('));
      expect(pos('settleAgencyOverlapCancel(')).toBeLessThan(b.search(/status = 'approved'/));
      // 정리 뒤 실패 갈래 = 남기기(agencyOverlapHoldTx) · 승인 사건 = 고른 것
      expect(b.match(/agencyOverlapHoldTx\(/g)?.length || 0).toBeGreaterThanOrEqual(2);
      expect(b).toContain('agencyOverlapEventOf(overlap, cancelled)');
    });
  }

  it('남기기 = 저장 지점으로 되돌린 뒤 revision +1(상태 · 문안 그대로)', () => {
    const t = src('utils/agency-send-overlap.ts');
    const hold = t.slice(t.indexOf('export async function agencyOverlapHoldTx'), t.indexOf('export async function settleAgencyOverlapCancel'));
    expect(hold).toContain('ROLLBACK TO SAVEPOINT');
    expect(hold).toMatch(/SET revision = revision \+ 1, updated_at = NOW\(\) WHERE id = \$1::uuid/);
    const settle = t.slice(t.indexOf('export async function settleAgencyOverlapCancel'));
    expect(settle.indexOf('SAVEPOINT')).toBeLessThan(settle.indexOf('cancelAgencyRequestTx('));
  });
});

describe('T2 겹침 비율 = 작은 쪽 기준 절반', () => {
  it('경계', () => {
    expect(AGENCY_OVERLAP_MIN_RATIO).toBe(0.5);
    expect(isAgencyOverlap(3091, 3091, 3091)).toBe(true);   // 금강제화 순천점
    expect(isAgencyOverlap(5, 10, 1000)).toBe(true);        // 작은 명단이 큰 명단 안에
    expect(isAgencyOverlap(4, 10, 1000)).toBe(false);
    expect(isAgencyOverlap(160, 1868, 3007)).toBe(false);   // 아이디룩 다른 매장
    expect(isAgencyOverlap(0, 0, 10)).toBe(false);
  });
});

const item = (id: string, revision: number, extra: Partial<AgencyOverlapView['items'][number]> = {}) => ({
  id, revision, label: 'a', status: 'awaiting_approval', gone: false, earlier: true, createdAt: '', requestedAt: '',
  recipientCount: 10, overlap: 10, target: true, cancel: { ok: true, reason: null }, ...extra,
});
const view = (o: Partial<AgencyOverlapView> = {}): AgencyOverlapView => ({
  items: [item('x', 3)], targets: ['x'], cancelable: true, cancelReason: null, waiting: false, maxOverlap: 10, ...o,
});

describe('T3 판정 다섯 갈래', () => {
  it('겹침 없음 = 통과', () => {
    expect(decideAgencyOverlap(view({ items: [] }), undefined)).toMatchObject({ ok: true, choice: 'none' });
  });
  it('취소 처리 중 = 확인값이 맞아도 PENDING(확인값보다 먼저)', () => {
    expect(decideAgencyOverlap(view({ waiting: true }), { choice: 'both', items: [{ id: 'x', revision: 3 }] })).toMatchObject({ ok: false, code: 'OVERLAP_CANCEL_PENDING' });
  });
  it('확인값 없음 · 목록 다름 · revision 다름 = ACK_REQUIRED', () => {
    expect(decideAgencyOverlap(view(), undefined)).toMatchObject({ ok: false, code: 'OVERLAP_ACK_REQUIRED' });
    expect(decideAgencyOverlap(view(), { choice: 'both', items: [] })).toMatchObject({ code: 'OVERLAP_ACK_REQUIRED' });
    expect(decideAgencyOverlap(view(), { choice: 'both', items: [{ id: 'x', revision: 2 }] })).toMatchObject({ code: 'OVERLAP_ACK_REQUIRED' });
    expect(decideAgencyOverlap(view(), { choice: 'other', items: [{ id: 'x', revision: 3 }] })).toMatchObject({ code: 'OVERLAP_ACK_REQUIRED' });
  });
  it('둘 다 = 통과 · 취소 0', () => {
    expect(decideAgencyOverlap(view(), { choice: 'both', items: [{ id: 'x', revision: 3 }] })).toMatchObject({ ok: true, choice: 'both', toCancel: [] });
  });
  it('앞 접수 취소 = 취소 못 하면 UNAVAILABLE(사유) · 되면 본 revision 으로 대상만', () => {
    expect(decideAgencyOverlap(view({ cancelable: false, cancelReason: '사유' }), { choice: 'cancel_others', items: [{ id: 'x', revision: 3 }] }))
      .toMatchObject({ ok: false, code: 'OVERLAP_CANCEL_UNAVAILABLE', error: '사유' });
    const v = view({ items: [item('x', 3), item('y', 7, { earlier: false, target: false })] });
    expect(decideAgencyOverlap(v, { choice: 'cancel_others', items: [{ id: 'x', revision: 3 }, { id: 'y', revision: 7 }] }))
      .toMatchObject({ ok: true, choice: 'cancel_others', toCancel: [{ id: 'x', revision: 3 }] });
  });
});

describe('T6 승인 요청 문자 네 곳 = 겹침 줄', () => {
  it('일꾼의 승인 요청 문자 빌드 = 전부 overlapLine 을 싣는다', () => {
    const w = src('utils/agency-send-worker.ts');
    const calls = [...w.matchAll(/build(Passed|Reapproval)Notify\(\{[^}]*\}\)/g)].map((m) => m[0]);
    expect(calls.length).toBe(8);
    for (const c of calls) expect(c, c).toMatch(/overlapLine/);
    expect(w.match(/agencyOverlapNoticeLine\(/g)?.length).toBe(4);
  });
  it('문장에 줄이 들어간다(통과 · 재승인)', () => {
    const line = '같은 날 13:00에 보낼 다른 접수와 받는 분 3,091명이 겹칩니다. 승인할 때 둘 다 보낼지 고르게 됩니다.';
    expect(buildPassedNotify({ label: 'a', count: 1, overlapLine: line } as any)).toContain(line);
    expect(buildPassedNotify({ label: 'a', count: 1, originalWhenText: 'x', whenText: 'y', overlapLine: line } as any)).toContain(line);
    expect(buildReapprovalNotify({ label: 'a', count: 1, overlapLine: line } as any)).toContain(line);
  });
});

describe('T7 입구 · 화면이 확인값을 나른다', () => {
  it('로그인 · 링크 승인 입구 넷 = overlapAck', () => {
    const s = src('routes/agency-send.ts');
    const l = src('routes/agency-approve.ts');
    expect(s.match(/overlapAck: req\.body\?\.overlapAck/g)?.length).toBe(2);
    expect(l.match(/overlapAck: req\.body\?\.overlapAck/g)?.length).toBe(2);
    expect(s).toContain('ownerUserId: ownerParam(auth), userType: req.user?.userType, overlapAck');
    // 링크 화면 재료 = 전화번호로 이름을 가린다(호출 전부)
    expect(l.match(/loadLinkExtras\([\w.]+\)/g) || []).toEqual([]);
    expect(l).toContain("findAgencyOverlaps(row, { via: 'link', phone })");
    // 로그인 상세 = 관리자는 회사 전체(ownerParam) · 직원 내역 = 줄마다 건수
    // 단건 응답 전부(상세 · 승인 · 문안 · 그대로 보내기 · 시각 · 취소) = 같은 함수가 겹침을 싣는다(Codex 구현 4R)
    const one = s.slice(s.indexOf('async function toPublicWithKinds('), s.indexOf('// GET /api/agency-send — 접수 목록'));
    expect(one).toContain("findAgencyOverlaps(row, { via: 'screen', userId: auth.userId, ownerUserId: ownerParam(auth), userType: req.user?.userType }).catch(() => null)");
    expect(one).toMatch(/return \{ \.\.\.toPublic\([\s\S]*\), overlaps \};/);
    expect(s.match(/toPublicWithKinds\([^)]*\)/g)?.filter((c) => !c.endsWith(', req, auth)') && !c.startsWith('toPublicWithKinds(row: any'))).toEqual([]);
    expect(s.match(/toPublicWithKinds\([a-zA-Z0-9.]+, req, auth\)/g)?.length).toBe(7);
    expect(src('routes/admin.ts')).toContain('r.overlap_count = overlapCounts.get(String(r.id)) || 0');
    expect(fe('components/admin/AgencySendLedgerPanel.tsx')).toContain('같은 날 겹침 {r.overlap_count}건');
  });
  it('화면 = 두 승인 함수가 확인값을 보내고 · 두 화면이 같은 문장 함수를 쓴다', () => {
    const api = fe('components/agency/agency-send-api.ts');
    expect(api).toMatch(/approveAgencyRequest\(id: string, revision: number, blankAck = false, overlapAck\?: unknown\)/);
    expect(api).toMatch(/overrideAgencySpamBlock\(id: string, revision: number, blankAck = false, overlapAck\?: unknown\)/);
    const d = fe('components/agency/AgencySendDetail.tsx');
    expect(d).toContain('approveAgencyRequest(req.id, req.revision, blankAck, overlapAck)');
    expect(d).toContain('overrideAgencySpamBlock(req.id, req.revision, blankAck, overlapAck)');
    expect(d).toContain('agencyOverlapText(');
    const p = fe('pages/AgencyApprovePage.tsx');
    expect(p.match(/overlapAck: agencyOverlapAck\(ov, 'both'\)/g)?.length).toBe(2);
    expect(p).toContain('agencyOverlapText(');
  });
  it('확인 창 = 승인마다 하나 · 창을 잇지 않는다 · 링크 두 창 = 같은 한 벌 · 취소 확인 한 벌(Codex 구현 1R #1 · #2 · #4 · #5)', () => {
    const d = fe('components/agency/AgencySendDetail.tsx');
    const ask = d.slice(d.indexOf('const askApprove = ('), d.indexOf('const doCancel = async'));
    // 승인 확인 창을 여는 자리 = askApprove 하나(빈 자리 · 처음 문안 그대로 승인도 base 로 들어온다)
    expect(d.match(/askApprove\(/g)?.length).toBe(2);   // 승인 단추 · askSubmitted
    expect(d).not.toMatch(/withOverlap/);
    // 확인 창 콜백 안에서 같은 확인 창을 다시 열지 않는다(콜백 뒤 스스로 닫힌다)
    for (const cb of ask.match(/on(?:Confirm|Alt): \(\) => \{[^}]*\}/g) || []) expect(cb).not.toMatch(/setConfirm\(\{/);
    // 취소 처리 중 = 다시 읽는다 · 「이 건 취소」 = 따로 둔 취소 확인 창
    expect(ask).toMatch(/if \(ov\.waiting\) \{ toast\.info\(text\.footer\); void refresh\(\); return; \}/);
    expect(ask).toContain('setCancelAsk(true)');
    expect(ask).not.toContain('doCancel(');
    expect(d).toContain('<ConfirmModal state={cancelConfirm} onClose={closeCancelAsk} />');
    expect(d.match(/setCancelAsk\(true\)/g)?.length).toBe(2);   // 바닥 「취소하기」 · 겹침 창 「이 건 취소」
    const p = fe('pages/AgencyApprovePage.tsx');
    expect(p.match(/\{overlapSheetBody\}/g)?.length).toBe(2);
    expect(p.match(/confirmLabel=\{ot \? '둘 다 보내기'/g)?.length).toBe(2);
    expect(p.match(/title=\{ot \? ot\.confirmTitle/g)?.length).toBe(2);
  });
  it('늦게 온 다시 읽기 답 = 버린다 · 취소 확인 = 지금 접수 것만 · 긴 확인 창 = 단추 줄이 늘 보인다(Codex 구현 2R #1 · #2)', () => {
    const d = fe('components/agency/AgencySendDetail.tsx');
    const refresh = d.slice(d.indexOf('const refresh = async () => {'), d.indexOf('const doApprove'));
    expect(refresh).toMatch(/const id = requestId;[\s\S]*await fetchAgencyRequest\(id\);\s*if \(shownId\.current !== id\) return;[^\n]*\n\s*setReq\(request\);/);
    expect(d).toContain('shownId.current = requestId;');
    const load = d.slice(d.indexOf('if (!requestId) { setReq(null); setEvents([]); return; }'), d.indexOf('}, [requestId]);'));
    expect(load).toContain('setCancelAsk(false);');
    // 동작 답에도 서버가 겹침을 싣는다 = apply 는 다시 읽지 않는다(다시 읽기가 친 시각을 덮던 것 · Codex 구현 4R)
    expect(d).toMatch(/const apply = \(r: AgencySendRequest\) => \{[^\n]*onChanged\(r\); \};/);
    const m = fe('components/ConfirmModal.tsx');
    expect(m.match(/max-w-md w-full overflow-hidden max-h-\[calc\(100dvh-2rem\)\] flex flex-col/g)?.length).toBe(2);   // 밝은 · 어두운 창
    expect(m).toContain('<div className="px-5 py-4 min-h-0 overflow-y-auto">');
    expect(m.match(/"shrink-0 flex items-center/g)?.length).toBe(4);   // 머리 · 단추 줄 × 밝은 · 어두운
  });
});
