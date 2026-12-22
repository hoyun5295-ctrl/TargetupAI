/**
 * agency-send-change.ts — 대행발송 접수 조작 CT(문안 수정 · 맞춤법 적용 · 시각 변경) (★2026-10-18 · 설계서 docs/2026-10-16-agency-send-mobile-control-design.md §2 축 1 · 3 · 4)
 *
 * 로그인 화면(`routes/agency-send.ts` 옛 본문 710~885 · 원본 복사로 이동)과 담당자 링크(`routes/agency-approve.ts`)가 **같은 함수**를 지난다.
 * 응답 계약 · 판정 순서는 옛 라우트 그대로: 상태 → 이미 시작된 시도 → 수정 번호 → (문안 검사) → 회신번호 등록 → 맞춤법 컬럼 탐지 → 시도 키 잠금 판정 → CAS UPDATE.
 *   ⛔ 시도 키 잠금 판정과 UPDATE 사이에 다른 대기를 두지 않는다(대행 ⓔ 두 벌 발송 차단 · 옛 주석 그대로).
 * ★ 축 3 맞춤법 적용 = 저장된 제안을 **id 로** 적용(SPELL_STALE · blocked · 겹침 · slice == before · 역순 치환 · 남은 시간 MIN_LEAD 미달 거절).
 * ★ 축 4 `approval_requested_at` = 상태를 바꾸는 바로 그 UPDATE 가 찍는다(문안 수정 = NULL · 시각 변경으로 승인 대기 = NOW()) · 컬럼 탐지로 없으면 쉰다.
 * ⛔ 어긋나면 409 STATE_CHANGED + **지금 행**(화면이 그 값으로 바뀐다 · 최종 검증 2).
 */
import { createHash } from 'crypto';
import pool, { query } from '../config/database';
import { AGENCY_SEND_LOCK_REASON, isAgencySendLocked, isEditable, isSameKstDay, validateRequestedAt, MIN_LEAD_MINUTES, resumeTwinBlockingSql, type AgencySendStatus } from './agency-send-state';
import { buildSlotPlan, extractAgencyVars } from './agency-send-vars';
import { hasAgencySpellColumn, readAgencySpell, AGENCY_SPELL_AFTER_FIX_SQL } from './agency-send-spell';
import { ATTEMPT_LOCK_PREFIX, attemptBlocksChange, attemptIdleSql, triggerAgencySendDispatch } from './agency-send-worker';
import { SEND_CHANGE_LOCK_MINUTES, sendChangeLockFreeSql } from './campaign-validation';
import {
  findUnregisteredRequestCallbacks, hasApprovalRequestedColumn, loadSendWindow, logEventTx, logCharCleanedTx, unregisteredCallbackError, MAX_CONTENT,
} from './agency-send-intake';
import { prepareAgencyCopy, agencyCharNotice } from './agency-send-chars';   // ★ 2026-11-06 C109 D1 대행 글 준비 CT
import { agencyOptOutNotice, loadAgencyOpt080, agencyAdTextApplies } from './agency-send-optout';   // ★ 2026-11-13 C130 수신거부 줄 겹침 안내
import type { SpellIssue } from './spell-check';
import { agencySmsBytesOver, agencySmsBytesOverText } from './agency-send-preview';   // ★ 2026-11-17 C142 SMS 길이(뿌리 R68 길이 축)
import { diagHoldOf } from './agency-spam-diag';
import { spamOverrideOf } from './agency-send-actions';   // ★ 2026-11-24 그대로 보내기 판정(순수 · 화면 actions 와 같은 함수)
import { closeAgencyFix } from './spam-fix/fix-run';   // ★ 2026-12-22 C202 문안 수정 = 옛 문안의 고치기 일감 닫기(설계서 §7-2)
import { agencySenderAuthGate } from './agency-send-approve';   // ★ 2026-11-24 그대로 보내기 = 승인과 같은 발신 인증 관문
import { agencyManagerPhones } from './agency-send-link';   // ★ 2026-11-27 C167-C 링크 주체 = 번호가 지금도 담당자
import { findAgencyBlanks, agencyBlankAckError } from './agency-send-blanks';   // ★ 2026-11-27 C167-C 승인과 같은 빈 자리 확인
import { agencyOverlapGate, agencyOverlapEventOf, agencyOverlapHoldTx, settleAgencyOverlapCancel, type AgencyOverlapActor } from './agency-send-overlap';   // ★ 2026-12-16 C191 승인과 같은 겹침 관문
import { SENDER_AUTH_NOTICE, type SenderAuthGate } from './sender-auth';

export type AgencyChangeResult =
  | { ok: true; row: any; backTo?: AgencySendStatus; timeShifted?: boolean; notice?: string[]; optOutNotice?: string[] }
  | { ok: false; status: number; error: string; code?: string; current?: any };

const fail = (status: number, error: string, code?: string, current?: any): AgencyChangeResult => ({ ok: false, status, error, ...(code ? { code } : {}), ...(current ? { current } : {}) });

/** 옛 `rejectAlreadyDispatched` 판정 그대로(캠페인 = 새 접수 안내 · 진행 중 시도 = 처리 중 안내) */
function alreadyDispatched(campaignId: any): AgencyChangeResult | null {
  if (!campaignId) return null;
  if (campaignId === 'in_flight') return fail(409, '예약을 처리하는 중입니다. 잠시 후 화면을 새로 고치고 다시 시도해 주세요.', 'ATTEMPT_IN_PROGRESS');
  return fail(400, '이미 발송 준비가 시작된 접수입니다. 발송 결과를 확인하신 뒤 새로 접수해 주세요.', 'ALREADY_DISPATCHED');
}

async function currentRow(requestId: string, companyId: string): Promise<any> {
  const r = await query(`SELECT * FROM agency_send_requests WHERE id = $1::uuid AND company_id = $2::uuid`, [requestId, companyId]);
  return r.rows[0] || null;
}

/** 0행 응답 — 지금 행이 보낼 시각 15분 전 잠금 안이면 잠금 사유(판정한 뒤 저장 전에 경계를 넘은 경우 · ★ 1019 Codex L1) · 아니면 상태 바뀜 */
async function staleFail(requestId: string, companyId: string): Promise<AgencyChangeResult> {
  const cur = await currentRow(requestId, companyId);
  if (cur && isAgencySendLocked(cur.requested_at)) return fail(409, AGENCY_SEND_LOCK_REASON, 'SEND_CHANGE_LOCKED', cur);
  return fail(409, '그 사이 상태가 바뀌었습니다. 화면을 새로 고치고 다시 시도해 주세요.', 'STATE_CHANGED', cur);
}

/**
 * (순수) 저장된 맞춤법 제안을 id 로 적용 — 다른 버전 · 없는 id · 잠긴 제안 · 겹침 · 원문 불일치 = 거절(사람이 다시 본다).
 * 역순(뒤에서 앞으로) 치환이라 앞 위치가 밀리지 않는다.
 */
export function applyAgencySpellFixes(content: string, issues: SpellIssue[] | null, ids: string[]):
  { ok: true; content: string } | { ok: false; code: 'SPELL_STALE' | 'SPELL_BLOCKED' | 'SPELL_OVERLAP' | 'SPELL_EMPTY'; error: string } {
  const want = Array.from(new Set((ids || []).map(String))).filter(Boolean);
  if (want.length === 0) return { ok: false, code: 'SPELL_EMPTY', error: '고칠 곳을 골라 주세요.' };
  if (!issues) return { ok: false, code: 'SPELL_STALE', error: '문안이 바뀌어 맞춤법 결과가 달라졌어요. 화면을 새로 고쳐 주세요.' };
  const picked: SpellIssue[] = [];
  for (const id of want) {
    const it = issues.find((x) => x.id === id);
    if (!it) return { ok: false, code: 'SPELL_STALE', error: '문안이 바뀌어 맞춤법 결과가 달라졌어요. 화면을 새로 고쳐 주세요.' };
    if (it.blocked) return { ok: false, code: 'SPELL_BLOCKED', error: '고치면 SMS 글자 수(90바이트)를 넘는 곳이 있어 그곳은 고칠 수 없어요.' };
    if (content.slice(it.start, it.end) !== it.before) return { ok: false, code: 'SPELL_STALE', error: '문안이 바뀌어 맞춤법 결과가 달라졌어요. 화면을 새로 고쳐 주세요.' };
    picked.push(it);
  }
  picked.sort((a, b) => a.start - b.start);
  for (let i = 1; i < picked.length; i += 1) {
    if (picked[i].start < picked[i - 1].end) return { ok: false, code: 'SPELL_OVERLAP', error: '겹치는 곳이 있어 한 번에 고칠 수 없어요. 하나씩 골라 주세요.' };
  }
  let out = content;
  for (const it of [...picked].reverse()) out = out.slice(0, it.start) + it.after + out.slice(it.end);
  return { ok: true, content: out };
}

/**
 * 문안 수정 · 맞춤법 적용(축 1 · 3) — 성공하면 status = received(처음부터 다시 검사 · 승인 흔적 지움 · 문안 버전 + 1 → 옛 링크 닫힘).
 * `ownerUserId` = 일반 사용자 = 본인 접수만 · 관리자 · 링크 = null(링크는 토큰이 접수를 정한다).
 */
export async function editAgencyContentTx(input: {
  requestId: string;
  companyId: string;
  ownerUserId: string | null;
  revision: unknown;
  /** ★ 2026-11-20 C148 T2(구현 Codex 1R) — text 의 spellIssueIds = 로그인 화면 [고치기]로 넣은 제안 id(서버가 다시 적용해 같을 때만 「맞춤법만 고침」) */
  change: { kind: 'text'; content: string; subject?: string | null; spellIssueIds?: string[] } | { kind: 'spell'; issueIds: string[] };
  via: 'screen' | 'link';
  actor?: Record<string, unknown>;
  now?: Date;
}): Promise<AgencyChangeResult> {
  let body = '';
  let subject: string | null = null;
  if (input.change.kind === 'text') {
    body = String(input.change.content || '').trim();
    if (!body) return fail(400, '문안을 입력해 주세요.');
    if (body.length > MAX_CONTENT) return fail(400, `문안은 ${MAX_CONTENT}자까지 넣을 수 있습니다.`);
    if (input.change.subject != null) {
      const vars = extractAgencyVars(String(input.change.subject || ''));
      if (vars.length > 0) return fail(400, `제목에는 항목을 넣을 수 없습니다: ${vars.map((v) => `%${v}%`).join(' ')}. 제목은 모든 수신자에게 같은 문장으로 나갑니다.`, 'SUBJECT_VARS');
      subject = String(input.change.subject);
    }
  }
  const r = await query(
    `SELECT * FROM agency_send_requests
      WHERE id = $1::uuid AND company_id = $2::uuid AND ($3::uuid IS NULL OR created_by = $3::uuid)`,
    [input.requestId, input.companyId, input.ownerUserId],
  );
  if (r.rows.length === 0) return fail(404, '접수를 찾을 수 없습니다.');
  const row = r.rows[0];
  if (!isEditable(row.status)) return fail(400, '지금은 문안을 고칠 수 있는 상태가 아닙니다.', undefined, row);
  // ★ 2026-10-19 보낼 시각 15분 전 잠금(문안 수정 · 맞춤법 고치기 공통 · 아래 UPDATE 는 같은 수정 번호일 때만 = 읽은 보낼 시각 그대로)
  if (isAgencySendLocked(row.requested_at, input.now ?? new Date())) return fail(409, AGENCY_SEND_LOCK_REASON, 'SEND_CHANGE_LOCKED', row);
  const dispatched = alreadyDispatched(row.campaign_id);
  if (dispatched) return dispatched;
  const observedRevision = Number(input.revision);
  if (input.revision === undefined || input.revision === null || !Number.isFinite(observedRevision)) return fail(400, '화면을 새로 고친 뒤 다시 시도해 주세요.', 'REVISION_REQUIRED');
  if (input.change.kind === 'spell') {
    if (observedRevision !== Number(row.revision)) return fail(409, '그 사이 상태가 바뀌었습니다. 화면을 새로 고치고 다시 시도해 주세요.', 'STATE_CHANGED', row);
    // 고치면 처음부터 다시 검사 · 승인을 지난다 — 그 시간이 남지 않으면 고치지 않는다(축 3 · 접수 최소 리드타임과 같은 값)
    const now = input.now ?? new Date();
    if ((new Date(row.requested_at).getTime() - now.getTime()) / 60000 < MIN_LEAD_MINUTES) {
      return fail(400, `보낼 시각까지 ${MIN_LEAD_MINUTES}분이 남지 않아 고치면 다시 검사 · 승인할 시간이 없어요. 시각을 먼저 바꿔 주세요.`, 'TOO_LATE');
    }
    const applied = applyAgencySpellFixes(String(row.current_content || ''), readAgencySpell(row), input.change.issueIds);
    if (!applied.ok) return fail(409, applied.error, applied.code, row);
    body = applied.content;
    if (body.length > MAX_CONTENT) return fail(400, `문안은 ${MAX_CONTENT}자까지 넣을 수 있습니다.`);
  }
  // ★ 2026-11-20 C148 T2(구현 Codex 1R) — 맞춤법만 고친 판인가(판정 = 서버 한 곳). 링크 [고치기] = 늘 그렇다.
  //   로그인 화면은 [고치기]가 고치기 칸에 넣은 뒤 글 그대로 저장(text) → 넣은 제안 id 를 함께 받아, 저장된 제안을 그 id 대로 적용한 글 = 저장할 글 ·
  //   제목 그대로일 때만 「맞춤법만 고침」(손으로 고친 글자가 섞이면 아니다 = 다시 검사).
  let spellOnly = input.change.kind === 'spell';
  if (input.change.kind === 'text' && Array.isArray(input.change.spellIssueIds) && input.change.spellIssueIds.length > 0
    && (input.change.subject == null || input.change.subject === row.subject)) {
    const replayed = applyAgencySpellFixes(String(row.current_content || ''), readAgencySpell(row), input.change.spellIssueIds);
    spellOnly = replayed.ok && replayed.content.trim() === body;
  }
  // ★ 2026-11-06 C109 D1(뿌리 R68) — 고친 글도 접수와 같은 글 준비(뺌 · 바꿈 = 적용 + 알림 · 막음 = 반려) · 저장 글 = 정리된 글
  const copy = prepareAgencyCopy({ content: body, subject }, 'save');
  if (!copy.ok) return fail(copy.status, copy.error, copy.code);
  body = copy.content.trim();
  if (subject !== null) subject = copy.subject;

  const plan = buildSlotPlan(body);
  if (!plan.ok) return fail(400, plan.error || '문안의 항목이 너무 많습니다.', 'TOO_MANY_VARS');
  // 명단은 접수 때 확정됐다. 그때 연결하지 않은 항목을 새로 넣으면 그 자리가 빈칸으로 나간다.
  const known = Object.keys(row.var_mapping || {});
  const unknown = plan.order.filter((v) => !known.includes(v));
  if (unknown.length > 0) {
    return fail(400, `명단에 연결하지 않은 항목이 있습니다: ${unknown.map((v) => `%${v}%`).join(' ')}. 그 부분을 빼거나 새로 접수해 주세요.`, 'UNKNOWN_VARS');
  }
  // ★ 2026-11-17 C142(B-1117-3 · 남지현 접수 · 뿌리 R68 길이 축) — SMS 접수는 고친 글(글 그대로 · 맞춤법 여러 곳 함께)도 명단 전원의
  //   실제 문장으로 90바이트 안이어야 저장한다. 옛: 접수 입구만 재서 91바이트 SMS 가 검사 · 승인 · 예약 뒤 통신사에서 전량 실패했다.
  //   판정은 트랜잭션 앞(명단을 읽는다 · 판정과 UPDATE 사이 다른 대기 0 규칙은 아래 시도 키 잠금 판정에 그대로) · 명단 · 유형은 고치기로 안 바뀐다.
  const overBytes = await agencySmsBytesOver(row, body);
  if (overBytes !== null) return fail(400, agencySmsBytesOverText(overBytes), 'SMS_BYTES_OVER');
  // ★2026-09-13(3) 회신번호 등록을 고칠 때 다시 본다(판정은 발송 직전과 같은 CT 한 벌)
  const { missing } = await findUnregisteredRequestCallbacks({ id: input.requestId, company_id: row.company_id, created_by: row.created_by, callback_number: row.callback_number });
  if (missing.length > 0) return fail(400, unregisteredCallbackError(missing), 'CALLBACK_UNREGISTERED');

  // ⛔ 컬럼 탐지는 차단 판정 **앞**에서 한다 — 판정과 UPDATE 사이에 다른 대기를 끼우지 않는다(옛 라우트 ⛔ 대행 ⓔ)
  // ★ 2026-11-20 C148 T2(서수란 접수) — 맞춤법 고치기로 바뀐 판 = 「맞춤법은 이미 사람이 골랐다」를 새 판 번호로 남긴다(워커 훅이 AI 를 다시 부르지 않는다 ·
  //   옛: NULL → 스팸 검사 뒤 AI 가 처음부터 다시 검사 → 새 제안 → 또 한 바퀴). 글자 직접 수정 = 새 낱말이 들어올 수 있어 그대로 NULL(다시 검사).
  //   SET 안의 content_version 은 옛 값이다 → + 1 = 이 UPDATE 가 만드는 새 판.
  const clearSpell = (await hasAgencySpellColumn())
    ? (spellOnly ? `spell_check = ${AGENCY_SPELL_AFTER_FIX_SQL}, ` : 'spell_check = NULL, ')
    : '';
  const clearAsk = (await hasApprovalRequestedColumn()) ? 'approval_requested_at = NULL, ' : '';
  // ★ 2026-10-19 Codex L3 — 한 트랜잭션: 행 잠금(FOR UPDATE) → 차단 판정 → UPDATE(보낼 시각 잠금 = 행 잠금을 쥔 뒤 판정 · 시각 변경과 같은 순서).
  //   잠금을 기다린 UPDATE 는 기다리기 전 조건을 다시 보지 않는다(READ COMMITTED) · 판정과 UPDATE 사이 다른 대기 0(대행 ⓔ)은 그대로.
  const client = await pool.connect();
  const q = (text: string, params?: any[]) => client.query(text, params);
  let saved: any = null;
  let committed = false;
  let stale = false;
  try {
    await client.query('BEGIN');
    // ★ 2026-11-24 진단 대기 = 결과 칸을 지우기 전에 잠근 행에서 읽는다(설계서 §6-2-2 · 커밋 뒤 따로 닫으면 그 사이 종료에 참조를 잃는다)
    const lockedRow = await q(`SELECT last_test_result, content_version FROM agency_send_requests WHERE id = $1::uuid AND company_id = $2::uuid FOR UPDATE`, [input.requestId, input.companyId]);
    const openDiag = lockedRow.rows[0] ? diagHoldOf(lockedRow.rows[0]) : null;
    const blocked = alreadyDispatched(await attemptBlocksChange(input.companyId, input.requestId, row.dispatch_key, q));
    if (blocked) return blocked;
    const updated = await q(
    `UPDATE agency_send_requests
        SET ${clearSpell}${clearAsk}original_content = $1, current_content = $1, content_version = content_version + 1,
            status = 'received', test_round = 0, last_test_result = NULL, last_test_at = NULL,
            approved_at = NULL, approved_by = NULL, approval_version = NULL, final_test_at = NULL,
            dispatch_key = NULL, campaign_id = NULL,
            subject = COALESCE($2, subject), expired_at = NULL,
            lock_at = NULL, lock_token = NULL, revision = revision + 1, updated_at = NOW()
      WHERE id = $3::uuid AND company_id = $4::uuid AND revision = $5
        AND campaign_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.staging_id = agency_send_requests.dispatch_key AND c.company_id = agency_send_requests.company_id)${attemptIdleSql(6)}${sendChangeLockFreeSql('agency_send_requests.requested_at', 7)}
      RETURNING *`,
    [body, subject, input.requestId, input.companyId, observedRevision, ATTEMPT_LOCK_PREFIX, SEND_CHANGE_LOCK_MINUTES],
    );
    if (updated.rows.length === 0) stale = true;
    else {
      saved = updated.rows[0];
      // ★ 2026-11-06 C109 D1(구조체크 S10 · Codex 설계 2R #3) — 고친 글 = 줄이 없어도 content_cleaned 를 남긴다(옛 접수 이력이 고친 글에 붙지 않게) · 같은 트랜잭션(실패 = 수정째 롤백) · 명단 이력은 그대로
      await logCharCleanedTx(client, input.requestId, { content: copy.lines, recipients: { count: 0, examples: [] } }, { forceContent: true, contentOnly: true });
      // ★ 2026-11-22 C158(Codex 구현 1R #2) — 문안 수정 사건 = 검사 장애 대기를 푸는 근거(agency-send-worker unrecoveredSpamErrorSql) → 수정과 같은 트랜잭션.
      //   옛: 커밋 뒤 · 실패를 삼키는 기록이라, 사건만 못 남으면 수정은 됐는데 앞 장애의 대기가 남았다. 이제 사건이 못 남으면 수정째 되돌린다.
      await logEventTx(client, input.requestId, 'content_edited', {
        version: saved?.content_version, via: input.via,
        ...(input.change.kind === 'spell' ? { spellFixed: input.change.issueIds.length } : {}),
        ...(input.actor || {}),
      });
      // ★ 2026-11-24 옛 문안의 고치기 일감을 같은 트랜잭션에서 닫는다(그 뒤 새 시험 문자 0 · 잠금 순서 = 접수 행 → 일감 행)
      if (openDiag) await closeAgencyFix(input.requestId, openDiag.version, q);
    }
    await client.query('COMMIT'); committed = true;
  } finally {
    // 커밋 못 한 갈래(차단 · 오류) = 여기서 한 번 되돌린다(열린 트랜잭션을 풀에 돌려주지 않는다)
    if (!committed) await client.query('ROLLBACK').catch(() => { /* 원 오류 우선 */ });
    client.release();
  }
  // 0행 응답의 지금 행은 연결을 돌려준 뒤 읽는다(시각 변경과 같은 규칙)
  if (stale) return staleFail(input.requestId, input.companyId);
  // ★ 2026-11-13 C130 — 고친 글에도 「무료」 없는 수신거부 줄이 남았으면 알린다(연결을 돌려준 뒤 080 을 읽는다 · 설계서 §2 A4)
  const optOut = agencyAdTextApplies({ isAd: row.is_ad, adText: row.ad_text })   // ★ C132 이메일 접수 = 표기 없음 = 안내 0
    ? agencyOptOutNotice({ content: body, isAd: true, messageType: saved?.message_type ?? row.message_type, opt080: await loadAgencyOpt080(row.created_by, row.company_id), how: 'edit' })
    : [];
  //   optOutNotice = 같은 판정을 따로 한 칸(화면이 저장한 문안과 안내 상자를 같은 응답으로 함께 바꾼다 · Codex 구현 1R)
  return { ok: true, row: saved, notice: [...agencyCharNotice({ content: copy.lines, recipients: { count: 0, examples: [] } }, '저장했습니다'), ...optOut], optOutNotice: optOut };
}

/**
 * 같은 문안 · 같은 명단으로 아직 진행 중인 **다른** 접수(최종 검증 6 · 메일 워커 3층 대조와 같은 차단 집합 · 자기 자신 제외).
 * 만료 건을 새 시각으로 다시 진행할 때 이미 다시 접수된 같은 발송이 있으면 두 벌로 나가지 않게 막는다.
 */
export async function findBlockingTwinRequest(
  companyId: string, requestId: string, originalContent: string,
  q: (text: string, params?: any[]) => Promise<any> = query,
): Promise<{ id: string; requestedAt: string | null } | null> {
  // ★ Codex D 1R — 명단 비교까지 SQL 안에서 한 뒤 LIMIT(옛: 같은 문안 다섯 건을 먼저 자르고 비교해 여섯 번째 쌍둥이를 놓쳤다)
  const r = await q(
    `SELECT r.id, r.requested_at FROM agency_send_requests r
      WHERE r.company_id = $1::uuid AND r.id <> $2::uuid AND r.original_content = $3 AND ${resumeTwinBlockingSql('r')}
        AND COALESCE((SELECT array_agg(x.phone ORDER BY x.phone) FROM agency_send_recipients x WHERE x.request_id = r.id), '{}')
          = COALESCE((SELECT array_agg(y.phone ORDER BY y.phone) FROM agency_send_recipients y WHERE y.request_id = $2::uuid), '{}')
      ORDER BY r.requested_at
      LIMIT 1`,
    [companyId, requestId, originalContent],
  );
  const c = r.rows[0];
  return c ? { id: String(c.id), requestedAt: c.requested_at ? new Date(c.requested_at).toISOString() : null } : null;
}

/**
 * 시각 변경(축 1 · 4) — 검사를 통과한 건 = 승인 대기(승인 요청 시각 = 지금 · 24시간 다시 시작) · 검사에서 막힌 건 = 처음부터.
 * 만료 건을 다시 진행할 때는 같은 문안 · 명단의 진행 중 접수가 없어야 한다(두 벌 발송 차단).
 */
export async function rescheduleAgencyRequestTx(input: {
  requestId: string;
  companyId: string;
  ownerUserId: string | null;
  revision: unknown;
  requestedAt: unknown;
  via: 'screen' | 'link';
  actor?: Record<string, unknown>;
}): Promise<AgencyChangeResult> {
  const r = await query(
    `SELECT * FROM agency_send_requests
      WHERE id = $1::uuid AND company_id = $2::uuid AND ($3::uuid IS NULL OR created_by = $3::uuid)`,
    [input.requestId, input.companyId, input.ownerUserId],
  );
  if (r.rows.length === 0) return fail(404, '접수를 찾을 수 없습니다.');
  const row = r.rows[0];
  if (!isEditable(row.status)) return fail(400, '지금은 시각을 고칠 수 있는 상태가 아닙니다.', undefined, row);
  // ★ 2026-10-19 보낼 시각 15분 전 잠금(지금 보낼 시각 기준 · 지난 시각은 잠그지 않는다 = 만료 건을 새 시각으로 살리는 길)
  if (isAgencySendLocked(row.requested_at)) return fail(409, AGENCY_SEND_LOCK_REASON, 'SEND_CHANGE_LOCKED', row);
  const dispatched = alreadyDispatched(row.campaign_id);
  if (dispatched) return dispatched;
  const observedRevision = Number(input.revision);
  if (input.revision === undefined || input.revision === null || !Number.isFinite(observedRevision)) return fail(400, '화면을 새로 고친 뒤 다시 시도해 주세요.', 'REVISION_REQUIRED');

  const when = validateRequestedAt(input.requestedAt, new Date(), await loadSendWindow(input.companyId, !!row.is_ad));
  if (!when.valid) return fail(400, when.error || '보낼 시각을 다시 골라 주세요.');

  // 문안은 그대로다. 검사를 이미 통과한 건이면 승인 대기로 돌려보내고, 아니면 검사부터 다시 한다(옛 라우트 그대로).
  const backTo: AgencySendStatus = row.status === 'test_failed' ? 'received' : 'awaiting_approval';
  // `final_test_at` = 새 시각이 그 검사와 같은 날이면 남긴다(★2026-08-23(2) 같은 날 두 번 검사하지 않는다) · received 로 가면 지운다
  const priorFinalTest = row.final_test_at ? new Date(row.final_test_at) : null;
  const keepFinalTest = backTo === 'awaiting_approval' && !!priorFinalTest && !!when.at && isSameKstDay(priorFinalTest, when.at);

  const { missing } = await findUnregisteredRequestCallbacks({ id: input.requestId, company_id: row.company_id, created_by: row.created_by, callback_number: row.callback_number });
  if (missing.length > 0) return fail(400, unregisteredCallbackError(missing), 'CALLBACK_UNREGISTERED');
  // ⛔ 컬럼 탐지는 차단 판정 앞(판정과 UPDATE 사이에 다른 대기 0)
  const askCol = await hasApprovalRequestedColumn();
  const askSet = askCol ? (backTo === 'awaiting_approval' ? 'approval_requested_at = NOW(), ' : 'approval_requested_at = NULL, ') : '';
  // ★ Codex D 1R — 만료 건 다시 진행은 (회사 · 문안) 잠금 아래 한 트랜잭션에서 쌍둥이 확인 → 갱신(동시에 두 쌍둥이를 되살리면 둘 다 통과하던 틈)
  const resuming = row.status === 'expired';
  // ★ 2026-10-19 Codex L3 — 늘 한 트랜잭션(옛 = 만료 재진행만): (재진행이면 쌍둥이 잠금 →) 행 잠금 → 차단 판정 → UPDATE.
  //   보낼 시각 잠금은 행 잠금을 쥔 뒤의 UPDATE 가 판정한다. 잠금 순서 = 쌍둥이 → 행(시도 키 잠금은 기다리지 않는 시도형).
  const client = await pool.connect();
  const q = (text: string, params?: any[]) => client.query(text, params);
  let saved: any;
  let committed = false;
  let stale = false;
  try {
    await client.query('BEGIN');
    if (resuming) {
      const key = createHash('sha256').update(`${input.companyId}|${String(row.original_content || '')}`).digest('hex');
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`agency-twin:${key}`]);
      const twin = await findBlockingTwinRequest(input.companyId, input.requestId, String(row.original_content || ''), q);
      if (twin) return fail(409, '같은 문안 · 같은 명단으로 진행 중인 다른 접수가 있어 다시 진행하지 않았어요. 그 접수를 확인해 주세요.', 'DUPLICATE_IN_PROGRESS', row);
    }
    await q(`SELECT 1 FROM agency_send_requests WHERE id = $1::uuid AND company_id = $2::uuid FOR UPDATE`, [input.requestId, input.companyId]);
    const blocked = alreadyDispatched(await attemptBlocksChange(input.companyId, input.requestId, row.dispatch_key, q));
    if (blocked) return blocked;
    const updated = await q(
      `UPDATE agency_send_requests
        SET ${askSet}requested_at = $1, status = $2, expired_at = NULL,
            approved_at = NULL, approved_by = NULL, approval_version = NULL,
            final_test_at = $6,
            dispatch_key = NULL, campaign_id = NULL, lock_at = NULL, lock_token = NULL,
            revision = revision + 1, updated_at = NOW()
      WHERE id = $3::uuid AND company_id = $4::uuid AND revision = $5
        AND campaign_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.staging_id = agency_send_requests.dispatch_key AND c.company_id = agency_send_requests.company_id)${attemptIdleSql(7)}${sendChangeLockFreeSql('agency_send_requests.requested_at', 8)}
      RETURNING *`,
      [when.at, backTo, input.requestId, input.companyId, observedRevision, keepFinalTest ? priorFinalTest : null, ATTEMPT_LOCK_PREFIX, SEND_CHANGE_LOCK_MINUTES],
    );
    if (updated.rows.length === 0) {
      stale = true;
    } else {
      // ★ 2026-11-22 C158(Codex 구현 1R #2) — 다시 진행 사건 = 검사 장애 셈 · 15분 대기를 새로 시작하는 근거(agency-send-worker unrecoveredSpamErrorSql)
      //   → 시각 변경과 같은 트랜잭션. 옛: 커밋 뒤 · 실패를 삼키는 기록이라, 사건만 못 남으면 다시 진행은 됐는데 셈 · 대기가 남았다(1122 실측의 그 대기).
      await logEventTx(client, input.requestId, 'rescheduled', {
        requestedAt: when.at?.toISOString(), status: backTo, keepFinalTest, via: input.via,
        ...(when.shifted ? { timeShifted: true, originalAt: when.originalAt?.toISOString() } : {}),
        ...(input.actor || {}),
      });
      await client.query('COMMIT'); committed = true;
      saved = updated.rows[0];
    }
  } finally {
    // 커밋 못 한 갈래(쌍둥이 · 차단 · 0행 · 오류) = 여기서 한 번 되돌린다(열린 트랜잭션을 풀에 돌려주지 않는다)
    if (!committed) await client.query('ROLLBACK').catch(() => { /* 원 오류 우선 */ });
    client?.release();
  }
  // 0행 응답의 지금 행은 연결을 돌려준 **뒤에** 읽는다(★ Codex D 2R · 쥔 채 풀에서 또 꺼내면 동시 재진행이 풀을 말린다)
  if (stale) return staleFail(input.requestId, input.companyId);
  return { ok: true, row: saved, backTo, ...(when.shifted ? { timeShifted: true } : {}) };
}

/**
 * ★ 2026-11-24 통신사 스팸 막힘 「그대로 보내기」(설계서 docs/2026-11-24-agency-spam-override-design.md §3).
 * ★ 2026-11-27 C167-C(R113 · 설계서 docs/2026-11-27-c167-agency-spam-choice-design.md §5-3) — 「{처음 접수한 문안} 그대로 승인」 = 글 교체 + 승인 **한 트랜잭션**.
 *   상태 = test_failed · awaiting_approval · reapproval(판정 = spamOverrideOf 한 곳) · 주체 = 로그인 사용자 | 담당자 링크(번호 · 토큰 버전).
 *   잠금 앞(외부 호출 · 상태 변경 0): 사전 읽기 → 수정 번호 → 판정 → 예약 시작 → SMS 길이(표식 글) → 빈 자리(표식 글 · 확인 값 없으면 409) → 로그인 = 발신 인증(403) · 링크 = 번호 · 버전.
 *   한 트랜잭션: 행 잠금 → 수정 번호 · (링크) 번호 · 버전 다시 → 판정 다시 → 시도 키 → 글 = 표식 글 · 버전 +1 · approved · approval_version = 새 버전 ·
 *   「당일 검사 끝」 · 표식 · 맞춤법 지움 · 승인 요청 시각 = test_failed 면 지금(그 밖 = 그대로 · 24시간 마감 유지) → 사건 spam_override + approved → 커밋 → 적재 워커 깨움.
 *   실패는 전부 상태 변경 0(C161 의 「승인 대기로 돌리고 테스트 문자 · 승인 요청」 두 단계는 없앴다 · Codex 설계 1R #2).
 */
export type AgencyOverrideActor =
  | { via: 'screen'; userId: string; ownerUserId: string | null }
  | { via: 'link'; phone: string; contentVersion: number; ip?: string; ua?: string };

export async function overrideSpamBlockTx(input: {
  requestId: string;
  /** 로그인 = 회사 범위 · 링크 = null(토큰이 접수를 지목) */
  companyId: string | null;
  actor: AgencyOverrideActor;
  revision: unknown;
  /** 표식 글에 채우지 않은 자리가 있을 때 「그대로 두고 승인」 확인 */
  blankAck?: boolean;
  req?: { ip?: string; headers?: any };
  now?: Date;
  /** ★ 2026-12-16 C191 겹침 확인값 · 로그인 사용자 종류(앞 접수 취소의 취소자 종류) */
  overlapAck?: unknown;
  userType?: string;
}): Promise<AgencyChangeResult | { ok: false; status: 403; error: string; code: 'SENDER_AUTH_REQUIRED'; senderAuth: Extract<SenderAuthGate, { ok: false }> }> {
  const actor = input.actor;
  const scope = input.companyId ? ' AND company_id = $2::uuid' : '';
  const owner = actor.via === 'screen' && input.companyId ? ' AND ($3::uuid IS NULL OR created_by = $3::uuid)' : '';
  const params: any[] = input.companyId ? (actor.via === 'screen' ? [input.requestId, input.companyId, actor.ownerUserId] : [input.requestId, input.companyId]) : [input.requestId];
  const r = await query(`SELECT * FROM agency_send_requests WHERE id = $1::uuid${scope}${owner}`, params);
  if (r.rows.length === 0) return fail(404, '접수를 찾을 수 없습니다.');
  const row = r.rows[0];
  const linkOk = (x: any) => actor.via !== 'link'
    || (agencyManagerPhones(x).includes(actor.phone) && Number(x.content_version) === Number(actor.contentVersion));
  if (!linkOk(row)) return fail(404, '유효하지 않거나 만료된 주소입니다.');
  const observedRevision = Number(input.revision);
  if (input.revision === undefined || input.revision === null || !Number.isFinite(observedRevision)) return fail(400, '화면을 새로 고친 뒤 다시 시도해 주세요.', 'REVISION_REQUIRED');
  // 이미 어긋난 화면 = 인증번호 앞에서 409(인증을 마치고 409 를 보는 길 0 · Codex 구현 2R #1)
  if (Number(row.revision) !== observedRevision) return fail(409, '그 사이 상태가 바뀌었습니다. 화면을 새로 고치고 다시 시도해 주세요.', 'STATE_CHANGED', row);
  const pre = spamOverrideOf(row, input.now ?? new Date());
  if (!pre.ok || !pre.text) return fail(400, pre.reason || '지금은 그대로 보낼 수 없어요.', 'SPAM_OVERRIDE_UNAVAILABLE', row);
  const dispatched = alreadyDispatched(row.campaign_id);
  if (dispatched) return dispatched;
  // ★ C142 SMS 길이(뿌리 R68 · 문안을 쓰는 모든 자리) — 보낼 글을 명단 전원으로 다시 잰다(문안 수정과 같은 판정 · 넘으면 쓰기 0)
  const overBytes = await agencySmsBytesOver(row, pre.text);
  if (overBytes !== null) return fail(400, agencySmsBytesOverText(overBytes), 'SMS_BYTES_OVER');
  // ★ 2026-11-27 C167-C — 승인과 같은 빈 자리 확인(표식 글 기준 · 인증번호 앞 · 상태 변경 0)
  const preBlanks = findAgencyBlanks(pre.text);
  if (preBlanks.length > 0 && input.blankAck !== true) return fail(409, agencyBlankAckError(preBlanks), 'BLANK_ACK_REQUIRED');
  // ★ 2026-12-16 C191 관문 1 = 승인과 같은 겹침 관문(발신 인증 문자 앞 · 상태 변경 0)
  const overlapActor: AgencyOverlapActor = actor.via === 'screen'
    ? { via: 'screen', userId: actor.userId, ownerUserId: actor.ownerUserId, userType: input.userType }
    : { via: 'link', phone: actor.phone };
  const overlap = await agencyOverlapGate(row, overlapActor, input.overlapAck, input.now ?? new Date());
  if (!overlap.ok) return fail(overlap.status, overlap.error, overlap.code);
  // 발신 인증(3.5) — 로그인만(링크 = 담당자 휴대폰 소지가 근거 · 링크 승인과 같다) · 판정을 지난 건에만 인증번호 · 잠금 앞(외부 호출)
  if (actor.via === 'screen') {
    const gate = await agencySenderAuthGate(row, actor.userId, input.req);
    if (!gate.ok) return { ok: false, status: 403, error: SENDER_AUTH_NOTICE, code: 'SENDER_AUTH_REQUIRED', senderAuth: gate };
  }
  // ⛔ 컬럼 탐지는 차단 판정 앞(판정과 UPDATE 사이 다른 대기 0 · 문안 수정과 같은 규칙)
  const clearSpell = (await hasAgencySpellColumn()) ? 'spell_check = NULL, ' : '';
  const askCol = await hasApprovalRequestedColumn();
  const client = await pool.connect();
  const q = (text: string, p?: any[]) => client.query(text, p);
  let saved: any = null;
  let committed = false;
  let stale = false;
  // 앞 접수 정리를 불렀는가 = 이 뒤 실패는 ROLLBACK 이 아니라 남기기 + COMMIT(승인 CT 와 같은 규칙 · 설계서 §5-2)
  let settled = false;
  let cancelled: string[] = [];
  try {
    await client.query('BEGIN');
    const lockedRow = (await q(`SELECT * FROM agency_send_requests WHERE id = $1::uuid${scope} FOR UPDATE`, input.companyId ? [input.requestId, input.companyId] : [input.requestId])).rows[0];
    if (!lockedRow || !linkOk(lockedRow)) {
      await client.query('ROLLBACK'); committed = true;
      return fail(404, lockedRow ? '유효하지 않거나 만료된 주소입니다.' : '접수를 찾을 수 없습니다.');
    }
    if (Number(lockedRow.revision) !== observedRevision) {
      await client.query('ROLLBACK'); committed = true;
      return fail(409, '그 사이 상태가 바뀌었습니다. 화면을 새로 고치고 다시 시도해 주세요.', 'STATE_CHANGED', lockedRow);
    }
    const offer = spamOverrideOf(lockedRow, input.now ?? new Date());
    if (!offer.ok || !offer.text || offer.text !== pre.text) {
      await client.query('ROLLBACK'); committed = true;
      return fail(400, offer.reason || '지금은 그대로 보낼 수 없어요.', 'SPAM_OVERRIDE_UNAVAILABLE', lockedRow);
    }
    const blocked = alreadyDispatched(await attemptBlocksChange(lockedRow.company_id, input.requestId, lockedRow.dispatch_key, q));
    if (blocked) { await client.query('ROLLBACK'); committed = true; return blocked; }
    // ★ 2026-12-16 C191 앞 접수 정리 = 이 건 잠금 · 재판정 뒤 · UPDATE 앞(승인 CT 와 같은 자리)
    if (overlap.choice === 'cancel_others' && overlapActor.via === 'screen') {
      settled = true;
      const s = await settleAgencyOverlapCancel(client, lockedRow, overlapActor, input.overlapAck, overlap.toCancel);
      if (!s.ok) { await client.query('COMMIT'); committed = true; settled = false; return fail(s.status, s.error, s.code); }
      cancelled = s.cancelled;
    }
    // 승인 요청 시각 = test_failed 면 지금(이 단추가 곧 승인 요청 · 승인) · 승인 대기 · 재승인 = 그대로(24시간 마감 유지 · 판정과 같은 값 · C167 설계 1R #1)
    const askSet = askCol && String(lockedRow.status) === 'test_failed' ? 'approval_requested_at = NOW(), ' : '';
    const approver = actor.via === 'screen' ? actor.userId : null;
    const updated = await q(
      `UPDATE agency_send_requests
          SET ${clearSpell}${askSet}current_content = $1, content_version = content_version + 1, status = 'approved',
              last_test_result = last_test_result - 'spamOverridable', final_test_at = $2::timestamptz,
              approved_at = NOW(), approved_by = $8::uuid, approval_version = content_version + 1,
              dispatch_key = NULL, campaign_id = NULL, expired_at = NULL,
              lock_at = NULL, lock_token = NULL, revision = revision + 1, updated_at = NOW()
        WHERE id = $3::uuid AND company_id = $4::uuid AND revision = $5 AND status IN ('test_failed','awaiting_approval','reapproval')
          AND campaign_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.staging_id = agency_send_requests.dispatch_key AND c.company_id = agency_send_requests.company_id)${attemptIdleSql(6)}${sendChangeLockFreeSql('agency_send_requests.requested_at', 7)}
        RETURNING *`,
      [offer.text, offer.finalTestedAt ? offer.finalTestedAt.toISOString() : null, input.requestId, lockedRow.company_id, observedRevision, ATTEMPT_LOCK_PREFIX, SEND_CHANGE_LOCK_MINUTES, approver],
    );
    if (updated.rows.length === 0) stale = true;
    else {
      saved = updated.rows[0];
      const who = actor.via === 'screen'
        ? { by: actor.userId }
        : { phone: actor.phone, ...(actor.ip ? { ip: actor.ip } : {}), ...(actor.ua ? { ua: String(actor.ua).slice(0, 200) } : {}) };
      // 고른 기록 · 승인 기록 = 상태 변경과 같은 트랜잭션(사건이 못 남으면 선택 · 승인째 되돌린다 · 2시간 전 재검사가 spam_override 의 버전으로 「고른 버전」을 안다)
      await logEventTx(client, input.requestId, 'spam_override', {
        version: Number(saved.content_version), fromVersion: Number(lockedRow.content_version), fromStatus: String(lockedRow.status),
        via: actor.via, ...who, sameDay: !!offer.finalTestedAt,
      });
      await logEventTx(client, input.requestId, 'approved', { revision: observedRevision, via: actor.via, ...who, submitted: true, ...agencyOverlapEventOf(overlap, cancelled) });
    }
    if (stale && settled) await agencyOverlapHoldTx(client, input.requestId);
    await client.query(stale && !settled ? 'ROLLBACK' : 'COMMIT'); committed = true;
  } finally {
    if (!committed && settled) {
      // 정리 뒤 예외 = 앞 접수는 이미 취소됐을 수 있다 → 이 건을 바뀐 채로 남긴다(못 하면 ROLLBACK · DB 장애)
      try { await agencyOverlapHoldTx(client, input.requestId); await client.query('COMMIT'); committed = true; }
      catch { /* 아래 ROLLBACK */ }
    }
    if (!committed) await client.query('ROLLBACK').catch(() => { /* 원 오류 우선 */ });
    client.release();
  }
  if (stale) return staleFail(input.requestId, input.companyId || String(row.company_id));
  // 적재 워커 깨움 = 커밋 뒤(승인 CT 와 같은 차례 · 커밋 전이면 워커가 옛 상태를 읽는다)
  triggerAgencySendDispatch(input.requestId);
  return { ok: true, row: saved };
}
