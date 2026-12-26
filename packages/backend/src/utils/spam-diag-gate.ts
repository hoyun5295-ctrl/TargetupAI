/**
 * spam-diag-gate.ts — 스팸 문안 고치기의 회사 스위치 · 발신번호 권한 CT (★2026-11-24 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §6-2-1 ·
 *   ★2026-12-22 C202 — 확인 판의 발송 관문은 없앴다. 시험 글의 관문 = utils/spam-fix/fix-run gateOpen 이 이 두 함수를 한 통마다 부른다)
 *
 * 고객 발신번호로 나가는 시험 문자라, 보낼 때마다 잠근 일감 행 아래에서 이 둘을 다시 본다.
 */
import { query } from '../config/database';
import { getRegisteredCallbackSet } from './callback-filter';
import { normalizePhone } from './normalize-phone';

/** ★ 배포 3 Codex 2R · 3R — 발송 관문의 회사 행(FOR SHARE) 읽기 한 문장의 총 시간 상한(statement_timeout) */
export const DIAG_COMPANY_READ_LIMIT = '2s';
/**
 * 회사 스위치(★ 2026-11-24 Harold 「슈퍼관리자에서 회사 단위로 켜고 끄기」 · companies.spam_diag_enabled · 기본 꺼짐) — 켜고 끄기에 재시작 0.
 *   칸이 아직 없으면(DDL 전) 꺼짐 — to_jsonb 로 읽어 문장이 깨지지 않는다. 회사가 없어도 꺼짐.
 *   run 없음(전역 연결) = 조회가 던지면 false(= 꺼짐 · 보내지 않는다).
 *   run 있음(잠금을 쥔 트랜잭션 연결) = 던진다 — 부르는 쪽이 저장점으로 되돌린 뒤 거부로 닫는다(diagCallbackAllowed 와 같은 꼴).
 *   ★ 배포 3 Codex 1R — run 있음 = 회사 행 FOR SHARE(발송 관문 커밋까지 쥔다): 끄기 저장(UPDATE)이 먼저 커밋됐으면 꺼짐을 읽고,
 *     관문이 먼저 읽었으면 끄기 저장이 관문 커밋까지 기다린다 → 「끔 저장 성공」 뒤에 새로 관문을 지나는 적재 0. 등록 자격(run 없음)은 잠그지 않는다(관문이 막는다).
 */
export async function diagEnabledFor(companyId: string, run?: (sql: string, params?: any[]) => Promise<{ rows: any[] }>): Promise<boolean> {
  const sql = `SELECT (to_jsonb(c) ->> 'spam_diag_enabled') = 'true' AS on FROM companies c WHERE c.id = $1::uuid${run ? ' FOR SHARE' : ''}`;
  const read = async (r: (sql: string, params?: any[]) => Promise<{ rows: any[] }>) => (await r(sql, [companyId])).rows[0]?.on === true;
  if (run) {
    // ★ 배포 3 Codex 2R · 3R — 회사 행 읽기 한 문장의 총 시간 상한(잠금 대기가 여러 번 이어져도 합계 2초 · 그 회사의 잔액 차감 · 설정 저장이 길어져도
    //   공용 검사 대기열이 멈추지 않게). 이 문장에만 걸고 직전 값으로 되돌린다(트랜잭션 로컬 · set_config). 넘으면 던진다 →
    //   부르는 쪽이 저장점으로 되돌리고(여기서 바꾼 값도 함께 되돌아간다) 거부로 닫는다(적재 0).
    const prev = String((await run(`SELECT current_setting('statement_timeout') AS v`)).rows[0]?.v ?? '0');
    await run(`SELECT set_config('statement_timeout', $1, true)`, [DIAG_COMPANY_READ_LIMIT]);
    const on = await read(run);
    await run(`SELECT set_config('statement_timeout', $1, true)`, [prev]);
    return on;
  }
  try {
    return await read(query);
  } catch (err: any) {
    console.warn('[spam-diag] 회사 스위치 조회 실패 — 시험 글을 보내지 않는다:', err?.message || err);
    return false;
  }
}

/**
 * 무료 체험 검사 창의 고치기를 모든 체험 회사에 여는가(★2026-12-26 Harold 「체험은 꺼 둡니다」 · 서버 환경 SPAM_FIX_TRIAL=true 일 때만 · 기본 꺼짐).
 *   꺼져 있어도 회사 스위치를 켠 체험 회사 하나는 열린다(열기 전 시험).
 */
export const fixTrialOpen = (): boolean => process.env.SPAM_FIX_TRIAL === 'true';
/** 그 자리(card = AI 오퍼레이터 · check = 체험 검사 창)에서 이 회사가 고치기를 쓸 수 있는가 — 시작 · 한 통마다의 관문 · 화면 표시가 모두 이것을 본다 */
export const fixOpenFor = async (owner: 'card' | 'check', companyId: string, run?: (sql: string, params?: any[]) => Promise<{ rows: any[] }>): Promise<boolean> =>
  (owner === 'check' && fixTrialOpen()) || diagEnabledFor(companyId, run);

/**
 * 지금 발신번호 권한(엄격) — 일감의 회사 · 시작한 계정(user_id) · 발신번호. 배정 칸 확인 실패를 회사 전체 목록으로 내리지 않는다(strict).
 *   run 없음(전역 연결) = 조회가 던지면 false(= 거부 · 보내지 않는다).
 *   run 있음(잠금을 쥔 트랜잭션 연결 · ★Codex 구현 2R) = 던진다 — 그 트랜잭션은 실패 상태라 부르는 쪽이 저장점으로 되돌린 뒤 거부로 닫는다.
 */
export async function diagCallbackAllowed(
  companyId: string, userId: string, callback: string,
  run?: (sql: string, params?: any[]) => Promise<{ rows: any[] }>,
): Promise<boolean> {
  const check = async () => (await getRegisteredCallbackSet(companyId, userId, { strict: true, run })).has(normalizePhone(String(callback || '')));
  if (run) return check();
  try {
    return await check();
  } catch (err: any) {
    console.warn('[spam-diag] 발신번호 권한 조회 실패 — 시험 글을 보내지 않는다:', err?.message || err);
    return false;
  }
}
