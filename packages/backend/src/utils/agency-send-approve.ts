/**
 * agency-send-approve.ts — 대행발송 승인 효과 CT (★ 2026-08-25 신설 · 링크 승인 축)
 *
 * 설계 = docs/2026-08-22-agency-send-design.md §16.
 * 승인이라는 효과(판정 → 전이 → 이력 → 워커 즉시 기동)를 만드는 곳은 **이 함수 하나**다.
 * 입구가 둘이어도(로그인 화면 · 담당자 링크) 판정과 쓰기는 같은 줄을 지난다
 * (0819 교훈: 게이트는 효과를 만드는 함수 안에 — 입구마다 두면 반드시 샌다).
 *
 * ★Codex 적대 1R 정정 — 승인은 **한 트랜잭션**이다:
 *   SELECT ... FOR UPDATE → 판정(상태·revision·링크면 담당자 권한과 문안 버전 재검증) → UPDATE →
 *   이력 INSERT → COMMIT. 이력이 못 적히면 승인도 없던 일이 된다 — 링크 승인은 approved_by가
 *   없어서(계정이 아니라 폰 소지가 근거) **이력이 유일한 행위자 귀속 근거**이기 때문이다
 *   (Harold 2026-08-25 "승인한 핸드폰번호로 감사로그를 기록해놔야 나중에 딴소리 못하지").
 *
 * ⛔ 승인의 기준은 행 수정 번호(revision) CAS다(★2026-08-23 Codex 2R high). 링크 경로도
 *   화면과 똑같이 "담당자가 본 revision"을 받아 CAS를 지난다.
 * ⛔ 화면 경로는 회사 범위(company_id)를 잠금 SELECT와 UPDATE 양쪽에 건다.
 *
 * ★2026-10-16 승인 = 발송 결정이라 **발신 인증(전송자격인증 3.5)** 을 이 함수가 건다(설계서 docs/2026-10-16-agency-send-mobile-control-design.md §2 축 0).
 *   입구가 둘(로그인 화면 · 담당자 링크)이어도 게이트는 여기 하나다. 순서가 곧 안전이다:
 *   ① 사전 읽기 → ② 링크면 토큰 번호 · 문안 버전 확인 → ③ **승인 가능 판정**(안 되면 인증번호 문자를 보내지 않는다)
 *   → ④ `checkSenderAuthGate`(BEGIN **앞** · 인증번호 문자는 외부 호출이라 잠금을 쥔 채 부르지 않는다) → ⑤ BEGIN · 잠금 · 재판정.
 *   인증 키는 발송과 같은 판정(수신자 회신번호가 하나라도 있으면 계정 축 `*`).
 * ★2026-11-05 Harold 「대행은 그냥 URL 이 나가서 승인하게 · 로그인 인증번호는 사용자 ID 하나당 하나」 = 1016 의 「링크 = 계정 MFA 번호와
 *   같은 담당자 번호에만」을 되돌렸다. 링크 승인 권한 = 요청서의 담당자 번호(토큰 번호가 지금도 담당자 목록에 있음)뿐 · 계정 로그인
 *   인증번호와 묶지 않는다 · 링크 승인은 계정이 아니라 폰 소지가 근거라 approved_by = NULL · 행위자 = 이력의 phone(1016 전 그대로).
 *   ④ 게이트는 로그인 화면 승인(approvedBy = 그 계정)에만 걸린다.
 */
import { pool, query } from '../config/database';
import { checkApproval } from './agency-send-state';
import { triggerAgencySendDispatch } from './agency-send-worker';
import { agencyManagerPhones } from './agency-send-link';
import { loadRequestRowCallbacks } from './agency-send-intake';
import { checkSenderAuthGate, isSenderAuthEnforced, SENDER_AUTH_NOTICE, type SenderAuthGate } from './sender-auth';
import { findAgencyBlanks, agencyBlankAckError } from './agency-send-blanks';   // ★ 2026-11-25 빈 자리 승인 확인(설계서 §5-1)
import { agencyOverlapGate, agencyOverlapEventOf, agencyOverlapHoldTx, settleAgencyOverlapCancel, type AgencyOverlapActor } from './agency-send-overlap';   // ★ 2026-12-16 C191 같은 날 겹치는 접수(설계서 docs/2026-12-16-agency-overlap-confirm-design.md §5-2)

/**
 * 대행 접수의 발신 인증(3.5) 관문 — 잠금을 쥐기 전에 부른다(인증번호 문자 = 외부 호출) · 스위치가 꺼져 있으면 DB 를 건드리지 않고 통과한다.
 *   승인(발송 결정)과 「그대로 보내기」(막힌 글을 보내기로 정함 · 설계서 docs/2026-11-24-agency-spam-override-design.md §3)가 같은 관문을 지난다.
 */
export async function agencySenderAuthGate(row: any, userId: string, req: { ip?: string; headers?: any } | undefined): Promise<SenderAuthGate> {
  const useIndividualCallback = isSenderAuthEnforced()
    ? (await loadRequestRowCallbacks(String(row.id))).length > 0
    : false;
  return checkSenderAuthGate({
    req: req || {},
    userId,
    companyId: String(row.company_id),
    callback: row.callback_number,
    useIndividualCallback,
    recipientCount: Number(row.recipient_count || 0),
  });
}

export type ApproveVia = 'screen' | 'link';

export type ApproveOutcome =
  | { ok: true; row: any }
  | {
      ok: false; status: number; error: string; code?: string;
      /** 403 SENDER_AUTH_REQUIRED 일 때만 — 라우트가 `senderAuthRejection` 몸통으로 바꿔 준다 */
      senderAuth?: Extract<SenderAuthGate, { ok: false }>;
    };

/** 승인 판정 실패를 응답으로(사전 판정 · 잠금 아래 재판정이 같은 규칙) */
function approvalRejection(check: { code?: string; error?: string }, status: string): ApproveOutcome {
  // ★Codex 적대 2R: FOR UPDATE 직렬화 뒤에는 "동시 승인의 패자"가 여기로 온다(이미 approved라
  //   상태 판정에서 걸린다). 그 경우는 종전 계약대로 409 CONFLICT로 답한다 — 중복 클릭·응답
  //   유실 재시도가 400(승인 불가 상태)과 409(이미 처리됨)를 다르게 읽는다.
  if (check.code === 'NOT_APPROVABLE' && ['approved', 'final_testing', 'queued'].includes(String(status))) {
    return { ok: false, status: 409, error: '이미 처리된 접수입니다. 화면을 새로 고쳐 주세요.', code: 'CONFLICT' };
  }
  return { ok: false, status: 400, error: check.error || '지금은 승인할 수 없습니다.', code: check.code };
}

function approvalCheckOf(row: any, revision: number) {
  // ⛔ `final_test_at`을 함께 넘긴다(★2026-08-23(2)) — 당일 접수 건은 접수 검사가 곧 당일 검사라
  //   재검사가 없다. 그런 건에 2시간을 요구하면 하지도 않을 검사를 이유로 승인을 막는다.
  return checkApproval(
    {
      status: row.status,
      revision: Number(row.revision),
      requestedAt: new Date(row.requested_at),
      finalTestedAt: row.final_test_at ? new Date(row.final_test_at) : null,
      // ★2026-10-18 축 4 — 승인 요청 뒤 24시간(컬럼 전 = undefined = 규칙 쉼)
      approvalRequestedAt: row.approval_requested_at ? new Date(row.approval_requested_at) : null,
    },
    revision,
    new Date(),
  );
}

const LINK_INVALID: ApproveOutcome = { ok: false, status: 404, error: '유효하지 않거나 만료된 주소입니다.' };

export async function approveAgencyRequestTx(opts: {
  requestId: string;
  /** 승인자가 화면·링크에서 **보고 있던** 행 수정 번호. CAS의 기준 */
  revision: number;
  /** 화면 경로의 회사 범위. 링크 경로는 토큰이 접수를 지목한다 */
  companyId?: string | null;
  /** 로그인 승인 = 사용자 id. 링크 승인 = null(폰 소지가 근거 · 행위자는 이력의 phone) */
  approvedBy: string | null;
  via: ApproveVia;
  /** ★2026-10-16 발신 인증 세션 판정 재료(IP 대역 · 브라우저) — 라우트가 넘긴다 */
  req?: { ip?: string; headers?: any };
  /**
   * 링크 경로의 권한 재료. 잠금 아래에서 다시 검증한다:
   *   phone이 **지금도** 담당자 목록에 있어야 하고, contentVersion이 **지금 문안 버전**이어야 한다
   *   (라우트가 먼저 걸러도, 그 읽기와 이 쓰기 사이의 변경은 여기서만 막을 수 있다).
   */
  link?: { phone: string; contentVersion: number; ip?: string; ua?: string };
  /**
   * ★ 2026-11-25 「채우지 않은 자리 그대로 승인」 확인(설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md §5).
   *   지금 문안에 빈 자리가 있으면 이 값이 참일 때만 승인한다(승인하는 사람이 접수한 사람과 다를 수 있다 · 지금 확인 창 단추가 곧 확인 = 단계 0).
   */
  blankAck?: boolean;
  /** ★ 2026-12-16 C191 로그인 경로의 소유자 술어(ownerParam(auth) · null = 회사 전체를 보는 계정 · 안 넘기면 그 접수를 낸 계정 범위) */
  ownerUserId?: string | null;
  userType?: string;
  /** ★ 2026-12-16 C191 겹침 확인값({ choice, items: [{ id, revision }] } · 화면이 그린 목록) */
  overlapAck?: unknown;
}): Promise<ApproveOutcome> {
  if (opts.via === 'link' && !opts.link) {
    return { ok: false, status: 400, error: '승인 정보가 올바르지 않습니다.' };
  }

  const scope = opts.companyId ? ' AND company_id = $2::uuid' : '';
  const params: any[] = opts.companyId ? [opts.requestId, opts.companyId] : [opts.requestId];

  // ① 사전 읽기(잠금 없음) — 인증번호 문자를 보낼지 정하는 재료. 최종 판정은 아래 잠금 구간이 다시 한다.
  const pre = await query(`SELECT * FROM agency_send_requests WHERE id = $1::uuid${scope}`, params);
  if (pre.rows.length === 0) return { ok: false, status: 404, error: '접수를 찾을 수 없습니다.' };
  const preRow = pre.rows[0];

  // ② 링크 = 토큰 번호가 지금도 담당자이고 · 문안 버전이 지금 것이어야 한다(★1105 계정 MFA 번호 대조 없음)
  const approverUserId: string | null = opts.link ? null : opts.approvedBy;
  if (opts.link) {
    if (!agencyManagerPhones(preRow).includes(opts.link.phone)
      || Number(preRow.content_version) !== Number(opts.link.contentVersion)) return LINK_INVALID;
  }

  // ③ 승인할 수 없는 건에는 인증번호를 보내지 않는다(문자 비용 · 의미 없는 인증)
  const preCheck = approvalCheckOf(preRow, opts.revision);
  if (!preCheck.ok) return approvalRejection(preCheck, String(preRow.status));
  // ★ 2026-11-25 빈 자리 확인 = 발신 인증 문자 전(승인 못 할 건에 인증번호 0) · revision 을 이미 대조한 그 행으로
  const preBlanks = findAgencyBlanks(preRow.current_content);
  if (preBlanks.length > 0 && opts.blankAck !== true) {
    return { ok: false, status: 409, error: agencyBlankAckError(preBlanks), code: 'BLANK_ACK_REQUIRED' };
  }
  // ★ 2026-12-16 C191 관문 1 = 같은 날 겹치는 접수(발신 인증 문자 앞 · 고르지 않은 승인에 인증번호 0 · 상태 변경 0)
  const overlapActor: AgencyOverlapActor = opts.link
    ? { via: 'link', phone: opts.link.phone }
    : { via: 'screen', userId: opts.approvedBy, ownerUserId: opts.ownerUserId, userType: opts.userType };
  const overlap = await agencyOverlapGate(preRow, overlapActor, opts.overlapAck);
  if (!overlap.ok) return { ok: false, status: overlap.status, error: overlap.error, code: overlap.code };

  // ④ 발신 인증(3.5) — 잠금을 쥐기 전에. 스위치가 꺼져 있으면 게이트는 DB 를 건드리지 않고 통과한다.
  if (approverUserId) {
    const gate = await agencySenderAuthGate(preRow, approverUserId, opts.req);
    if (!gate.ok) return { ok: false, status: 403, error: SENDER_AUTH_NOTICE, code: 'SENDER_AUTH_REQUIRED', senderAuth: gate };
  }

  const client = await pool.connect();
  // 앞 접수 정리를 불렀는가 = 다른 행에 손댔을 수 있다 → 이 뒤 어떤 실패도 ROLLBACK 이 아니라 남기기 + COMMIT(설계서 §5-2 3 · 4)
  let settled = false;
  let cancelled: string[] = [];
  try {
    await client.query('BEGIN');

    const r = await client.query(`SELECT * FROM agency_send_requests WHERE id = $1::uuid${scope} FOR UPDATE`, params);
    if (r.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: '접수를 찾을 수 없습니다.' };
    }
    const row = r.rows[0];

    // 링크 권한 재검증(잠금 아래) — 담당자에서 빠진 번호·다듬어진 문안의 옛 링크는 여기서 끝난다
    if (opts.link) {
      if (!agencyManagerPhones(row).includes(opts.link.phone)
        || Number(row.content_version) !== Number(opts.link.contentVersion)) {
        await client.query('ROLLBACK');
        return LINK_INVALID;
      }
    }

    const check = approvalCheckOf(row, opts.revision);
    if (!check.ok) {
      await client.query('ROLLBACK');
      return approvalRejection(check, String(row.status));
    }
    // ★ 2026-11-25 잠금 아래 다시(그 사이 문안이 바뀌었으면 revision 이 이미 막지만 판정 글은 잠근 행으로 한 번 더)
    const lockedBlanks = findAgencyBlanks(row.current_content);
    if (lockedBlanks.length > 0 && opts.blankAck !== true) {
      await client.query('ROLLBACK');
      return { ok: false, status: 409, error: agencyBlankAckError(lockedBlanks), code: 'BLANK_ACK_REQUIRED' };
    }
    // ★ 2026-12-16 C191 앞 접수 정리 = 이 건 잠금 · 재판정 뒤(그 사이 이 건을 바꾸는 요청은 이 잠금에서 기다렸다가 바뀐 revision 으로 409)
    if (overlap.choice === 'cancel_others' && overlapActor.via === 'screen') {
      settled = true;
      const s = await settleAgencyOverlapCancel(client, row, overlapActor, opts.overlapAck, overlap.toCancel);
      if (!s.ok) {
        await client.query('COMMIT'); settled = false;
        return { ok: false, status: s.status, error: s.error, code: s.code };
      }
      cancelled = s.cancelled;
    }

    const updated = await client.query(
      `UPDATE agency_send_requests
          SET status = 'approved', approved_at = NOW(), approved_by = $1::uuid,
              approval_version = content_version, revision = revision + 1, updated_at = NOW()
        WHERE id = $2::uuid${opts.companyId ? ' AND company_id = $4::uuid' : ''}
          AND status IN ('awaiting_approval','reapproval') AND revision = $3
        RETURNING *`,
      opts.companyId
        ? [approverUserId, opts.requestId, opts.revision, opts.companyId]
        : [approverUserId, opts.requestId, opts.revision],
    );
    if (updated.rows.length === 0) {
      if (settled) { await agencyOverlapHoldTx(client, opts.requestId); await client.query('COMMIT'); settled = false; }
      else await client.query('ROLLBACK');
      return { ok: false, status: 409, error: '이미 처리된 접수입니다. 화면을 새로 고쳐 주세요.', code: 'CONFLICT' };
    }

    // 이력은 승인과 한 몸이다 — 실패하면 트랜잭션째 되돌아가 승인 자체가 없던 일이 된다
    await client.query(
      `INSERT INTO agency_send_events (request_id, kind, payload) VALUES ($1::uuid, 'approved', $2::jsonb)`,
      [opts.requestId, JSON.stringify({
        revision: opts.revision,
        via: opts.via,
        ...(approverUserId ? { by: approverUserId } : {}),
        ...(opts.link?.phone ? { phone: opts.link.phone } : {}),
        ...(opts.link?.ip ? { ip: opts.link.ip } : {}),
        ...(opts.link?.ua ? { ua: String(opts.link.ua).slice(0, 200) } : {}),
        ...agencyOverlapEventOf(overlap, cancelled),
      })],
    );

    await client.query('COMMIT'); settled = false;
    // 재승인은 남은 시간이 짧다. 다음 tick을 기다리면 그 사이에 만료 기준을 지나 승인이 헛돈다.
    // 워커 기동은 커밋 **뒤**다(커밋 전이면 워커가 옛 상태를 읽는다).
    triggerAgencySendDispatch(opts.requestId);
    return { ok: true, row: updated.rows[0] };
  } catch (err) {
    if (settled) {
      // 정리 뒤 예외(사건 INSERT 등) = 앞 접수는 이미 취소됐을 수 있다 → 이 건을 바뀐 채로 남긴다(못 하면 ROLLBACK · DB 장애)
      try { await agencyOverlapHoldTx(client, opts.requestId); await client.query('COMMIT'); }
      catch { await client.query('ROLLBACK').catch(() => {}); }
    } else await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
