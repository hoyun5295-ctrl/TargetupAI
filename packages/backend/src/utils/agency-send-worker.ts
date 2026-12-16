/**
 * agency-send-worker.ts — 대행발송 워커 (★ 2026-08-22 신설)
 *
 * 설계 = docs/2026-08-22-agency-send-design.md §4-4. 상태·시각 판정은 `agency-send-state.ts`가 소유한다.
 *
 * 다섯 단계를 5분마다 돈다:
 *   A 1차 검사   received          → 스팸 검사(최대 3회, 걸리면 다듬어 재검사) → 담당자 테스트 발송 → 승인 대기
 *   B 당일 재검사 approved(2h 전)   → 통과: 캠페인 + 큐 적재 / 차단: 안내 후 다듬기 → 재승인 대기
 *   C 만료       승인 대기(2h 경과) → 발송하지 않고 안내
 *   D 대조       queued            ↔ campaigns.status (이중 진실 안전망)
 *   E 복구       lock 30분 초과     → 잡기 전 상태로 되돌린다
 *   F 취소 마무리 cancelling        → 큐 삭제를 끝까지 밀고 cancelled로 확정
 *
 * ⛔ 큐 적재는 B에서 **한 번뿐**이다(불변 3). 승인은 상태만 바꾼다. 그래서 승인 뒤 취소에 지울 큐가 없다.
 * ⛔ 승인 없는 발송 0(불변 1) · 당일 검사 없는 발송 0(불변 2).
 *
 * ★ 2026-08-23 적재를 **직접발송 배관에 얹었다**(설계서 §12-1 정정). 전에는 이 파일이 캠페인 행을 만들고
 *   큐에 직접 넣었는데, 그 자리에서 배관의 계약이 통째로 빠져 있었다:
 *   선불 차감 0 · 후불 청구 축 0 · 수신거부 제외 0 · 부분 적재 롤백 0 · 재시도 멱등 0.
 *   지금은 `campaign_send_staging`에 넣고 `createDirectSendCampaign`을 부른다. 차감·정제·적재·
 *   미적재분 환불·`sentTables` 기록·적재 중 취소 감지는 전부 그쪽 CT가 소유한다.
 */
import pool, { query, lockPool, type TxRun } from '../config/database';
import { findAgencyBlanks, agencyBlankApprovalLine } from './agency-send-blanks';   // ★ 2026-11-25 승인 요청 문자의 빈 자리 줄
// ★2026-09-12 수신자 회신번호 컬럼 존재 탐지 — 판정은 접수 코어와 같은 한 벌을 쓴다(인라인 재정의 금지)
import { findUnregisteredRequestCallbacks, hasAgencyColumn, hasApprovalRequestedColumn } from './agency-send-intake';
import { autoSpamTestWithRegenerate, spamVerdictOf, isSpamHold, spamRejectionOf, spamRejectionPlaces, isCharsRejection, spamSendRejectionReason, spamGatewayRejectionOf, readSpamTestOutcome, mergeAlternativeVerdicts, type SpamVerdict } from './spam-test-queue';
import { cleanSmsTextAll } from './message-sanitizer';   // ★ 2026-11-06 C109 다듬은 문안(AI) 글자 정리
import { refineForSpam } from './agency-send-refine';
import {
  diagHoldOf, diagHoldJson, diagFixOf, recoverAgencyHold, startAgencyDiag, stepAgencyDiag, releaseAgencyDiag, agencyBlockSummary, agencyFixLines, SPAM_HINT_EVENT, type DiagHold, type DiagFix,
  spamOverrideMarker,   // ★ 2026-11-24 그대로 보내기 표식(진단 CT 가 소유)
  rewriteChoiceMarker,   // ★ 2026-11-27 C167-C 고친 글로 승인을 물을 때의 표식(R113)
} from './agency-spam-diag';   // ★ 2026-11-24 막힌 부분 짚어 보기 · ★ 2026-11-26 C164 닿는 글 찾기(설계서 docs/2026-11-25-spam-diag-rewrite-design.md §8 · §9-2)
import { spamOverrideOf, spamOverrideMarkerOf, agencyActions } from './agency-send-actions';   // ★ 2026-11-27 C167-C 알림의 「무엇이 막혔는지 · 고를 수 있는지」 = 화면 · 링크와 같은 판정
import { closeDiagnosis } from './spam-diag';
import {
  buildApprovedExpiredNotify, buildApprovalTimeoutNotify, buildExpiredNotify, buildFinalBlockedNotify, buildPassedNotify,
  buildQueueFailedNotify, buildReapprovalNotify, buildTestErrorNotify, buildTestFailedNotify, buildTooTightNotify, formatWhen, shortLabel,
  buildLinkActionNotify, buildUnsupportedCharsNotify, buildSendRejectedNotify, buildAdGateExcludedNotify, buildAdGateAllExcludedNotify, buildSmsBytesNotify,
  agencyRewriteOf,
  agencyDispatchRejectOf, agencyBalanceShortLine, buildDispatchRejectedNotify,   // ★ 2026-12-14 C187 거절 사유 · 잔액 줄
} from './agency-send-notify';
import { agencyOverlapNoticeLine } from './agency-send-overlap';   // ★ 2026-12-16 C191 승인 요청 문자 겹침 줄
import { estimatePrepaidSendCost, prepaidChargeAmount } from './prepaid';   // ★ C187 D4 비용 추정 · 차감 금액 식(차감과 한 벌)
import { agencyManagerPhones, buildShortAgencyApproveUrl, linkCancelTailOf } from './agency-send-link';
import {
  isApprovalCurrent, isApprovalExpired, isApprovalTimedOut, APPROVAL_WAIT_HOURS, isFinalTestDue, isLockStale, isQueueDue, isSameKstDay,
  isAttemptStuck, ATTEMPT_STUCK_AFTER_DUE_MINUTES,
  lockRecoveryStatus, LOCK_STALE_MINUTES, MAX_TEST_ROUNDS, QUEUE_MARGIN_MINUTES, SPAM_CHECK_ERROR_BACKOFF_MINUTES, SPAM_CHECK_ERROR_LIMIT,
  DELIVERED_BY_TIME_SQL,
  type AgencySendStatus,
} from './agency-send-state';
import { buildSlotPlan, toSlotValues } from './agency-send-vars';
import { buildRenderedSample as buildSample } from './agency-send-preview';
import { agencySmsBytesOver } from './agency-send-preview';   // ★ C142 SMS 길이(뿌리 R68 길이 축)
import { campaignMayHaveSent, classifyAttemptCampaign, inspectAttemptCampaign, neutralizeCampaign } from './agency-send-campaign';
import { insertTestSmsQueue } from './sms-queue';
import { sendPlatformNotice } from './sms-notice';   // ★ 2026-12-04 C176 한줄로 문자 CT(발신 = 대표번호 · 본문 · 제목 정리 · 인증 라인)
import { countStagingFiltered, createDirectSendCampaign } from './direct-send-core';
import { resolveAdGateMode, gateStaging, sendSpanOf, AdHold } from './ad-send-gate';   // ★ 2026-11-06 C110 광고 관문 · ★ C113 두 길
import { adGateNotice, totalExcluded } from './ad-send-gate-core';
import { DirectSendError } from './direct-send-spec';
import { SPAM_BLOCKED_CODE } from './spam-block';
import { getOpt080Number } from './messageUtils';
import { sendSystemAlert, alertPassFailures } from './system-alert';
// ★2026-09-13(3) 단계 격리의 마이그레이션 전 판정(판정 한 벌) · tick 단계 겹침 가드(B-0825-7)
import { isMissingSchemaError } from './db-errors';
import { createStageGuard } from './stage-guard';
// ★2026-09-25 맞춤법 검사(테스트 문자 뒤·승인 안내 앞 · 흐름을 막지 않는다 · docs/2026-09-25-agency-spell-check-design.md §3-4)
import { readAgencySpellCount, runAgencySpellAfterTest } from './agency-send-spell';
import { agencyCharPassedLines } from './agency-send-chars';   // ★ 2026-11-06 C109 승인 요청 문자 정리 줄
import { agencyOptOutSmsLine, agencyAdTextApplies } from './agency-send-optout';   // ★ 2026-11-13 C130 수신거부 줄 겹침 한 줄
import { withMmsImageNames } from './mms-image-util';

const LOG = '[agency-send][worker]';
const TICK_MS = 5 * 60 * 1000;

/** 한 번에 처리할 건수. 검사 1건이 몇 분 걸려 넉넉히 잡을 이유가 없다 */
const BATCH = 5;
/** ★ 2026-09-27 한줄로 V2 m020 — 배관이 방금 거절한 건은 이만큼 다시 쓰지 않는다(매 주기 명단 전체 staging 재기록 방지) */
const DISPATCH_RETRY_BACKOFF_MINUTES = 10;

/**
 * ★ 2026-09-27 한줄로 V2 m025 — 1차 검사 행 처리 직전 선점 시각 갱신(소유권 조건). 묶음으로 선점한 뒤 순서대로 처리해
 * 뒤 행의 선점 시각이 낡으면 30분 회수가 그 행을 되돌려 다른 tick이 다시 검사한다(테스트 중복). 잃었으면 false.
 */
async function touchTestingLock(requestId: string, token: string): Promise<boolean> {
  const r = await query(
    `UPDATE agency_send_requests SET lock_at = NOW()
      WHERE id = $1::uuid AND lock_token = $2::uuid AND status = 'testing'
      RETURNING id`,
    [requestId, token],
  );
  return r.rows.length > 0;
}

// ────────────── 공통 ──────────────

/** 사건 한 줄(실패하면 던진다) — 사건이 판정 근거인 자리(보류 사건 = heldSpamBatch 의 근거 · ★ C150 Codex 구현 1R #2)가 쓴다 */
async function insertAgencyEvent(requestId: string, kind: string, payload: Record<string, any> = {}): Promise<void> {
  await query(`INSERT INTO agency_send_events (request_id, kind, payload) VALUES ($1::uuid, $2, $3::jsonb)`,
    [requestId, kind, JSON.stringify(payload)]);
}
async function logEvent(requestId: string, kind: string, payload: Record<string, any> = {}): Promise<void> {
  try {
    await insertAgencyEvent(requestId, kind, payload);
  } catch (err: any) {
    console.warn(`${LOG} 이력 기록 실패:`, err?.message);
  }
}

/**
 * 워커가 잡은 건을 놓을 때 함께 지우는 값. 소유권을 반납한다는 뜻이다.
 * ⛔ 토큰만 지우고 `lock_at`을 남기면 만료 판정이 옛 시각을 보고 오작동한다. 둘은 같이 움직인다.
 */
const RELEASE = { lock_at: null, lock_token: null } as const;

/**
 * 시도 키 advisory lock 이름의 접두어(★2026-09-13(2)). 시도(`dispatchToPipeline`)와 lock 복구(`setStatus` `onlyIfAttemptIdle`)가
 * **같은 이름**을 써야 서로 막는다. 글자가 갈리면 서로 다른 잠금이 되어 아무것도 막지 못한다 → 상수 하나로 둔다.
 */
export const ATTEMPT_LOCK_PREFIX = 'agency-dispatch:';

/**
 * "시도 키 잠금이 비어 있을 때만" UPDATE 조건 조각(★2026-09-13(2)·(3)). 행의 **현재** `dispatch_key`로 트랜잭션 잠금을 시도하므로,
 * 살아 있는 시도가 세션 잠금을 쥔 동안에는 거짓이 되어 행이 바뀌지 않는다. 문장이 끝나면 잠금은 풀린다.
 * 쓰는 곳 = lock 복구(`setStatus` `onlyIfAttemptIdle`) · 문안 수정·시각 변경 라우트(대행 ⓔ). 그 자리 파라미터에는 `ATTEMPT_LOCK_PREFIX`를 넣는다.
 * ⛔ 조건 문장을 각자 적지 마라(글자가 갈리면 서로 다른 잠금이 되어 아무것도 막지 못한다).
 */
export function attemptIdleSql(prefixParam: number): string {
  return ` AND (dispatch_key IS NULL OR pg_try_advisory_xact_lock(hashtext($${prefixParam}::text || dispatch_key::text)))`;
}

/**
 * 상태를 바꾼다. **토큰을 주면 그 토큰을 쥐고 있을 때만 바뀐다.**
 *
 * 이 행은 네 주체가 만진다: 워커·담당자·lock 복구·승인 직후 트리거. 조건 없이 쓰면 남이 바꿔 놓은 상태를
 * 덮어 **취소한 건을 다시 예약하거나 같은 발송을 두 벌로 만드는** 경로가 생긴다.
 *
 * ★ 2026-08-23 (Codex 2R critical) 토큰을 `lock_at` 타임스탬프에서 `lock_token uuid`로 바꿨다.
 *   PostgreSQL `timestamptz`는 마이크로초를 담는데 드라이버는 밀리초 `Date`로 파싱한다. 그 값을 조건으로
 *   되보내면 `.123456`과 `.123000`이 되어 **정상 소유자의 UPDATE도 0행**이 되고 그 건이 영구 고착된다.
 *   uuid는 왕복에서 변형되지 않는다. `lock_at`은 만료 판정에만 쓴다.
 *
 * ⛔ 모든 쓰기가 `revision`을 올린다 — 담당자 경로의 낙관적 잠금이 이 값 하나를 본다.
 *
 * @returns 실제로 바뀌었는가. false면 이 핸들러는 소유권을 잃은 것이고, 더 손대면 안 된다.
 */
async function setStatus(
  requestId: string, status: AgencySendStatus, extra: Record<string, any>, token: string,
  // ★2026-09-13(2) lock 복구 전용. 켜면 **시도 키 잠금이 비어 있을 때만** 바꾼다(아래 `runLockRecovery` 주석)
  // ★ 2026-11-24 spamOverridable = 통신사 막힘 갈래만 넘긴다(결과 칸에 「그대로 보낼 수 있음」 표식 · 설계서 docs/2026-11-24-agency-spam-override-design.md §3)
  // ★ 2026-11-26 C164 dropDiagFix = 결과 칸을 안 쓰는 두 반려(SMS 길이 · 접수 거절)만 넘긴다(끝난 갈래에 찾은 글이 남지 않게 · 같은 칸 대입은 아래 한 줄뿐)
  // ★ 2026-11-27 C167-C(R113) — 승인 대기 · 재승인으로 바꾸는 부름은 이 키를 반드시 넘긴다(값 = 고친 글로 승인을 물을 때의 표식 · null = 지움 = 기본 동작)
  opts: { onlyIfAttemptIdle?: boolean; spamOverridable?: { version: number; submitted: string; checkedAt: string; submittedTested: boolean } | null; dropDiagFix?: boolean } = {},
): Promise<boolean> {
  // ⛔ 토큰은 **필수**다(★2026-08-23 Codex 3R high). 선택으로 두면 "토큰 없이 부르는 자리"가 생기고,
  //   그 자리가 워커가 잡아 둔 행을 덮는다(만료 단계가 정확히 그랬다). 토큰 없는 전이는 각자
  //   관찰한 값으로 CAS 하고, 그 결과를 확인한 뒤에만 다음 일을 한다.
  if (!token) {
    console.error(`${LOG} 토큰 없이 상태를 바꾸려 했다 request=${requestId} → ${status}`);
    return false;
  }
  // ★2026-09-13(2) 복구 전용 옵션은 살아 있는 시도의 두 신호를 **바꾸기 직전 한 자리에서** 본다:
  //   같은 프로세스의 진행 중 접수(이 줄) · 시도 키 잠금(아래 UPDATE 조건).
  //   ⛔ 이 줄과 UPDATE 실행 사이(풀 연결 대기 · 최대 5초)에 시작된 시도는 이 줄에서 보이지 않는다(워크플로 6R). 그 시도가 잠금을
  //   잡았으면 UPDATE 조건이 막고, 잡기 전이면 되돌림이 먼저 커밋되어 시도 쪽 소유권 확인이 멈춘다(두 벌 발송 없음 ·
  //   예약이 다음 tick으로 밀릴 수 있음). 잠금을 잡은 뒤 그 잠금 연결까지 끊기는 겹침만 남는다.
  //   ⛔ 이 줄과 UPDATE 사이에 다른 대기를 끼우지 마라(창이 그만큼 넓어진다).
  if (opts.onlyIfAttemptIdle && isRequestInFlight(requestId)) return false;
  // ★2026-09-13(3) 복구 표시: 복구의 "진행 중 확인 → UPDATE"를 표시로 감싼다. 시도는 표시가 켜져 있으면 진행 중 표시를 켜기 전에
  //   끝나기를 기다린다(dispatchToPipeline). 그래서 확인과 UPDATE 사이에 같은 프로세스의 시도가 시작해 복구가 그 시도를 되돌리는 틈이 없다.
  //   ⛔ 표시는 동기로 켜고 finally에서 반드시 끈다(쿼리가 던져도).
  let endRecovery: (() => void) | null = null;
  if (opts.onlyIfAttemptIdle) {
    if (recoveringRequests.has(requestId)) return false;
    endRecovery = beginRecovery(requestId);
  }
  try {
    const sets = ['status = $2', 'revision = revision + 1', 'updated_at = NOW()'];
    const params: any[] = [requestId, status];
    let i = 3;
    for (const [col, val] of Object.entries(extra)) {
      // ★ 2026-11-24 결과 칸을 넘겨도 그 값에서 「그대로 보낼 수 있음」 표식은 뺀다(표식은 막힘 갈래만 · SQL NULL 은 NULL 그대로)
      sets.push(col === 'last_test_result' ? `${col} = ($${i}::jsonb) - 'spamOverridable'` : `${col} = $${i}`);
      params.push(val);
      i += 1;
    }
    // ★ 2026-11-24 상태가 바뀌면 표식은 기본으로 지운다(적재 직전 거절 · 장애 · 길이 등 다른 test_failed 에 옛 표식이 남지 않게 · 같은 UPDATE · lock_token 조건).
    //   막힘 갈래가 넘기면 지금 결과 칸에 표식을 얹는다(나머지 키 그대로).
    if (opts.spamOverridable) {
      sets.push(`last_test_result = jsonb_set(COALESCE(last_test_result, '{}'::jsonb), '{spamOverridable}', $${i}::jsonb)`);
      params.push(JSON.stringify(opts.spamOverridable));
      i += 1;
    } else if (!('last_test_result' in extra)) {
      sets.push(opts.dropDiagFix ? `last_test_result = last_test_result - 'spamOverridable' - 'diagFix'` : `last_test_result = last_test_result - 'spamOverridable'`);
    }
    params.push(token);
    // 잠금 조건은 **같은 UPDATE 한 문장 안에** 둔다. 행의 현재 시도 키로 트랜잭션 잠금을 시도하므로, 살아 있는 시도가
    //   세션 잠금을 쥔 동안에는 바뀌지 않고, 잠금이 풀린 뒤(시도 종료·프로세스 사망)에만 바뀐다. 조회와 변경을 나누면 그 사이가 틈이 된다.
    let idleSql = '';
    if (opts.onlyIfAttemptIdle) {
      params.push(ATTEMPT_LOCK_PREFIX);
      idleSql = attemptIdleSql(i + 1);
    }
    const r = await query(
      `UPDATE agency_send_requests SET ${sets.join(', ')} WHERE id = $1::uuid AND lock_token = $${i}::uuid${idleSql}`,
      params,
    );
    const changed = (r.rowCount || 0) > 0;
    if (!changed) {
      console.warn(opts.onlyIfAttemptIdle
        ?`${LOG} 진행 중인 시도가 있거나 소유권이 바뀌어 복구를 건너뛴다 request=${requestId} → ${status}`
        : `${LOG} 소유권을 잃어 상태 변경을 건너뛴다 request=${requestId} → ${status}`);
    }
    return changed;
  } finally {
    endRecovery?.();
  }
}

/**
 * 담당자 안내·테스트 문자 적재를 기다리는 상한(★2026-09-13(3) · 불변 26 수용 위험 제거).
 * 이 대기는 예약 시도가 진행 중 표시·시도 키 잠금·동시 슬롯을 쥔 채 돈다. MySQL이 멈추면 끝나지 않아 그 접수가 복구·수정 없이 갇혔다.
 * 넘기면 기다리지 않고 부르는 쪽이 기록만 남긴다. 늦게 적재돼 문자가 도착할 수는 있다(다시 보내지 않으므로 두 번 가지 않는다).
 */
const NOTIFY_TIMEOUT_MS = 60_000;

async function withNotifyTimeout<T>(work: Promise<T>): Promise<T | 'timeout'> {
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), NOTIFY_TIMEOUT_MS);
    timer.unref?.();
  });
  try {
    return await Promise.race([work, timedOut]);
  } finally {
    if (timer) clearTimeout(timer);
    work.catch(() => {});
  }
}

/**
 * 담당자에게 문자를 보낸다. 안내와 테스트 문자 모두 이 함수를 지난다.
 * 인증 라인으로 보내는 이유 = 담당자 1명에게 가는 건이라 대량 라인을 점유하지 않는다(옛 워커와 같은 규칙).
 * ★2026-08-26(3) export — 슈퍼관리자 운영 취소(routes/admin.ts)의 담당자 안내도 같은 함수를 쓴다.
 * ★2026-12-04 C176 — 발신 = 한줄로 대표번호(한줄로 문자 CT). 옛: 접수 발신번호(callback 매개) = 고객 번호로 한줄로 안내가 나갔다 → 매개를 지움.
 *   실제 테스트 발송(sendManagerTest)은 고객 문안 · 고객 번호 · 계정 청구 그대로(다른 길).
 */
export async function notifyManager(opts: {
  companyId: string;
  requestId: string;
  phones: string[];
  text: string;
  title: string;
  msgType?: 'S' | 'L' | 'M';
  mmsImages?: string[];
  /**
   * 담당자별로 문장이 다를 때(★2026-08-25 링크 승인 · 번호마다 자기 승인 주소가 실린다).
   * 없으면 전 번호가 같은 text를 받는다. 있으면 phones보다 우선한다.
   */
  perPhoneTexts?: Array<{ phone: string; text: string }>;
  /**
   * ★ 2026-12-14 C187 — 문자 큐 적재가 1건 이상 끝나면 그 건수로 한 번 부른다(상한 안에 끝나면 바로 · 상한을 넘긴 적재가 늦게 끝나도 그때).
   *   적재 0 · 실패 = 부르지 않는다. 「알렸는가」 기록은 이 실제 결과만 따른다(바깥에서 추정 0 · 구현 2R #1 · 3R #1).
   */
  onQueued?: (inserted: number) => Promise<void>;
}): Promise<void> {
  const entries = opts.perPhoneTexts && opts.perPhoneTexts.length > 0
    ? opts.perPhoneTexts
    : opts.phones.map((phone) => ({ phone, text: opts.text }));
  if (entries.length === 0) return;
  try {
    // ★2026-09-13(3) 적재 대기에 상한을 둔다(withNotifyTimeout 주석). 넘기면 기록만 남기고 돌아간다
    const work = (async () => {
      return sendPlatformNotice(
        entries.map(({ phone, text }) => ({
          to: phone, text, type: opts.msgType || 'L', title: opts.title, companyId: opts.companyId, images: opts.mmsImages,
        })),
        { ctx: { companyId: opts.companyId, source: 'agency-send' } as any },
      );
    })();
    const inserted = await withNotifyTimeout(work);
    if (inserted === 'timeout') {
      console.error(`${LOG} 담당자 안내 대기 시간 초과 request=${opts.requestId}`);
      await logEvent(opts.requestId, 'notify_failed', { error: 'timeout', expected: entries.length });
      const late = opts.onQueued;   // ★ C187 상한 뒤 늦게 끝난 적재도 그 결과로(늦게 실패 · 0 = 안 부름)
      if (late) void work.then((n) => (n > 0 ? late(n) : undefined)).catch(() => undefined);
      return;
    }
    // ★2026-08-30 Codex 지적 수용 — 큐 CT는 배치 INSERT 오류를 삼키고 적재 건수만 돌려준다.
    //   건수를 안 보면 전원 미적재도 조용히 성공으로 끝난다(승인 통보가 발각 경로인 축에서는 치명).
    //   부족분은 기존 실패 규약 그대로 이력에 남긴다(notify_failed · 본 흐름은 계속).
    if (inserted < entries.length) {
      console.error(`${LOG} 담당자 안내 일부 미적재 request=${opts.requestId}: ${inserted}/${entries.length}`);
      await logEvent(opts.requestId, 'notify_failed', { inserted, expected: entries.length });
    }
    if (inserted > 0 && opts.onQueued) await opts.onQueued(inserted).catch(() => undefined);
  } catch (err: any) {
    // 안내를 못 보내도 본 흐름(상태 전이)은 멈추지 않는다. 화면에는 상태가 남는다
    console.error(`${LOG} 담당자 안내 실패 request=${opts.requestId}:`, err?.message);
    await logEvent(opts.requestId, 'notify_failed', { error: String(err?.message || '') });
  }
}

/**
 * 이 접수의 담당자 번호들. **여러 명일 수 있다**(★Harold 2026-08-23 "담당자번호(여러개일 수 있다)").
 * ★2026-08-25 판정 한 벌 통합(Codex 적대 1R) — 발송처(여기)와 링크 승인 권한(공개 라우트·승인 CT)이
 * 같은 목록을 봐야, 접수에서 뺀 번호가 발송에서도 권한에서도 같이 빠진다. 구현 = agency-send-link CT.
 */
const managerPhonesOf = agencyManagerPhones;

/**
 * 승인 링크를 만들기 직전의 **신선한** 행(★2026-08-25). tick 시작 때 읽은 row는 이 tick 안의
 * 다듬기로 문안 버전이 올라 있을 수 있다 — 낡은 버전으로 서명하면 링크가 도착 즉시 죽는다.
 */
/**
 * ★ 2026-11-27 C167-C(R113) — 알림의 「무엇이 막혔는지 · 그대로 승인 길」 = 지금 행으로 spamOverrideOf(화면 · 링크와 같은 판정 · 읽기 한 번).
 *   읽기가 실패하면 null(알림은 그 줄 없이 나간다 · 알림을 막지 않는다).
 */
async function rewriteNoticeOf(requestId: string): Promise<ReturnType<typeof agencyRewriteOf>> {
  try {
    const r = await query(`SELECT * FROM agency_send_requests WHERE id = $1::uuid`, [requestId]);
    return r.rows[0] ? agencyRewriteOf(spamOverrideOf(r.rows[0]), agencyActions('link', r.rows[0]).reschedule.ok) : null;
  } catch {
    return null;
  }
}

/**
 * ★ 2026-11-27 C167-C(R113 · 서수란 접수 재오픈 4) — 끝내 막힘 안내 = 담당자마다 그 버전으로 서명한 주소(로그인 없이 그대로 승인 · 시각 바꾸기 · 취소).
 *   주소는 고를 수 있거나(ok) 시각만 바꾸면 고를 수 있을 때(retime)만 · 행이 그 사이 바뀌었으면(버전 · 상태) 주소 없이(옛 안내 그대로).
 *   첫 검사 · 당일 재검사의 끝내 막힘 두 자리가 이 함수 하나를 부른다.
 */
async function notifyTestFailed(row: any, version: number, label: string, sum: { carriers: string[]; resultLine: string }): Promise<void> {
  const rewrite = await rewriteNoticeOf(row.id);
  const linkRow = await freshLinkFields(row.id);
  const linkable = !!rewrite && (rewrite.choosable || rewrite.retime)
    && !!linkRow && linkRow.status === 'test_failed' && Number(linkRow.content_version) === Number(version);
  const base = { label, carriers: sum.carriers, resultLine: sum.resultLine, rewrite };
  await notifyManager({
    companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(linkable ? linkRow : row),
    title: '[대행발송] 문안 확인 요청',
    text: buildTestFailedNotify(base),
    ...(linkable ? {
      perPhoneTexts: await buildApproveTexts(managerPhonesOf(linkRow), (approveUrl) => buildTestFailedNotify({ ...base, approveUrl }),
        row.company_id, row.id, linkRow, row.created_by ?? null),
    } : {}),
  });
}

async function freshLinkFields(requestId: string): Promise<any | null> {
  const r = await query(
    `SELECT content_version, requested_at, manager_phones, manager_phone, status FROM agency_send_requests WHERE id = $1::uuid`,
    [requestId],
  );
  return r.rows[0] || null;
}

/**
 * 담당자별 승인 문장 목록 — 번호마다 자기 번호로 서명한 **단축** 승인 주소를 싣는다(★2026-08-26(4) Harold).
 * 단축은 번호당 DB INSERT 1회(담당자 최대 10명)라 순차로 충분하다. 단축이 실패한 번호는 원본 주소를 받는다.
 *
 * ★2026-11-05 Harold 「양식의 담당자(테스트 받을) 번호로 다 나가야」 = 요청서 담당자 번호 **전부**에 승인 주소를 싣는다
 *   (1016 의 「계정 MFA 번호와 같은 번호에만」을 되돌림 · 계정 로그인 인증번호와 묶지 않는다).
 */
async function buildApproveTexts(
  phones: string[],
  compose: (approveUrl?: string) => string,
  companyId: string,
  requestId: string,
  linkRow: any,
  _createdBy: string | null,
): Promise<Array<{ phone: string; text: string }>> {
  const out: Array<{ phone: string; text: string }> = [];
  for (const phone of phones) {
    const approveUrl = await buildShortAgencyApproveUrl(
      companyId, requestId, phone, Number(linkRow.content_version), new Date(linkRow.requested_at),
    );
    out.push({ phone, text: compose(approveUrl) });
  }
  return out;
}

/**
 * 담당자에게 **문안 실물**을 보낸다(테스트발송).
 *
 * ⛔ 안내 문자와 라인이 다르다. 이건 화면의 "테스트발송"과 같은 것이라 같은 CT로 넣어야
 *   사용량이 **그 계정으로** 잡힌다(집계는 `app_etc1='test'` + `bill_id`로 계정을 가른다).
 *   인증 라인으로 보내면 그 두 값이 없어 어느 계정에도 안 잡힌다(★Harold 2026-08-23 지적).
 * ⛔ `bill_id`는 접수한 사용자 id다 — 고객사 관리자 통합 발행이든 계정별 발행이든 이 값으로 갈린다.
 */
async function sendManagerTest(opts: {
  companyId: string;
  requestId: string;
  createdBy: string | null;
  phones: string[];
  callback: string;
  text: string;
  subject: string;
  messageType: string;
  mmsImages?: string[];
}): Promise<void> {
  for (const phone of opts.phones) {
    try {
      // ★2026-09-13(3) 대기 상한(담당자 안내와 같은 이유 · withNotifyTimeout 주석)
      const sent = await withNotifyTimeout(insertTestSmsQueue(
        phone, opts.callback, opts.text, opts.messageType, 'test', opts.subject,
        { companyId: opts.companyId, billId: opts.createdBy || '', mmsImages: opts.mmsImages },
      ));
      if (sent === 'timeout') {
        console.error(`${LOG} 담당자 테스트 문자 대기 시간 초과 request=${opts.requestId}`);
        await logEvent(opts.requestId, 'notify_failed', { error: 'timeout', kind: 'manager-test' });
      }
    } catch (err: any) {
      // 한 번호가 실패해도 나머지에게는 보낸다
      console.error(`${LOG} 담당자 테스트 문자 실패 request=${opts.requestId} phone=${phone}:`, err?.message);
      await logEvent(opts.requestId, 'notify_failed', { error: String(err?.message || ''), kind: 'manager-test' });
    }
  }
}

// ★2026-08-28 buildSample은 utils/agency-send-preview.ts로 이동(원문 복사) — 상세 미리보기가 같은
//   조립을 상위 N행에 쓰기 위해서다. 검사한 문장 = 담당자가 본 문장 = 미리보기 = 나가는 문장(불변 4).

/**
 * 스팸 검사 한 판. 걸리면 다듬어 다시 본다.
 * ⛔ 다듬은 문안은 `refineForSpam`의 검사를 통과한 것만 쓴다 — 날짜·번호·링크가 바뀐 문안은 버린다.
 *
 * ⚠ **[별도 과제 · 이번 축 아님] 통과 판정이 `!== 'blocked'`라 느슨하다.** 상류 계약은
 *   `pass | blocked | failed | timeout`이고 적재 실패는 `failed`, 대기 만료는 `timeout`,
 *   응답이 비면 `undefined`다. 즉 **검사가 못 돈 것도 통과로 읽는다.**
 *   이것은 당일 재검사 폐지와 무관하게 **이전부터 있던 것**이고 워커 B에도 똑같이 있다
 *   (오늘도 T-2h 재검사가 타임아웃이면 통과로 읽고 발송한다). 고치려면 실패를 판정이 아니라
 *   의존 장애로 다루는 재시도·백오프 설계가 함께 필요해 별도 과제로 뺐다(설계서 §14-6).
 */
/**
 * ★ 2026-11-22 C158 — 검사 회차를 장애로 끝내는 자리마다 먼저 부르는 한 곳: 그 회차가 본 검사 가운데 문안 사유 접수 거절이 있으면 그 사유(없으면 null).
 *   자리 = 방금 돌린 검사의 장애 · 보류로 남겼다가 장애로 굳은 검사(Codex 구현 1R #1 — 한 자리에만 달면 다른 길로 「검사를 마치지 못했다」가 나간다).
 */
async function sendRejectionOfTests(testIds: ReadonlyArray<unknown>): Promise<string | null> {
  for (const id of testIds) {
    const why = id ? await spamGatewayRejectionOf(String(id)) : null;
    if (why) return why;
  }
  return null;
}

/**
 * ★ 2026-11-24 진단(설계서 §7) — opts.diag = 워커 A 첫 검사만(이 버전 첫 막힘에 확인 판 · 진단 대기) ·
 *   opts.resume = 진단 대기를 마친 뒤 이어 보기(T 의 글 · 회차 · T 를 같은 검사 이어 보기로 다시 읽음).
 *   ★ 2026-11-26 C164 — 찾은 글(row.last_test_result.diagFix · 같은 문안 버전)이 있으면 그 글부터 3사 일반 검사(재개 우선순위 = 검사 중이던 후보 > 찾은 글 > 지금 글).
 */
interface SpamRoundOpts { diag?: boolean; resume?: { content: string; rounds: number; preferTestId: string; passed?: boolean } }
async function runSpamRound(row: any, startRound: number, opts: SpamRoundOpts = {}): Promise<{
  /** ★ 2026-10-24 판정 3분할(뿌리 대장 R7) — error = 검사 장애(통과도 반려도 아니다 · 다듬은 문장은 검사받지 못해 버린다) */
  verdict: SpamVerdict;
  passed: boolean;
  finalContent: string;   // 치환 전 원문 기준(원장에 저장할 값)
  rounds: number;
  detail: any;
  /** ★ 2026-11-01 B1-4 — 확인 중 · 검사 중으로 멈춘 다듬은 문장(원문과 다를 때만 · 다음 주기에 이 글부터 같은 검사를 이어 본다) */
  heldContent?: string | null;
  /** ★ 2026-11-06 C109 — 검사 입구 글자 반려 문장(verdict = rejected 일 때) */
  rejection?: string | null;
  /** ★ 2026-11-17 C142 — SMS 접수의 가장 긴 실제 문장이 90바이트를 넘음(verdict = rejected · 검사 · 다듬기 0 · 사람 판단) */
  smsBytesOver?: number;
  /** ★ 2026-11-24 이 버전 첫 막힘에 확인 판을 걸었다 = 다듬지 않고 진단 대기(부르는 쪽 = 접수를 받기 전 상태로 · last_test_result.diagHold) */
  diagHold?: DiagHold;
  /**
   * ★ 2026-11-24 막힘(blocked) 때만 — 이번 차례 첫 회차의 글과 그 글을 본 검사 행의 시각(큐가 이어 본 검사면 그 검사 · AutoSpamTestResult.testCreatedAt).
   *   「그대로 보내기」 당일 근거(Codex 구현 1R ~ 8R 같은 뿌리의 구조 답 = 짐작 0 · 따로 읽기 0).
   */
  firstTest?: { content: string; createdAt: string | null } | null;
}> {
  const original = String(row.current_content || '');
  let content = original;
  let rounds = startRound;
  let detail: any = null;
  // ★ 2026-11-01 B1-4(Codex 구현 1R #7) — 지난 주기에 검사 중이던 다듬은 문장이 있으면(같은 문안 버전) 원문을 다시 다듬지 않고 그 글부터 이어 본다
  //   (같은 글 = 같은 검사 · 새 검사 · 새 다듬기 0) · 그 글을 검사한 회차를 다시 쓴다(회차 상한은 주기를 넘어 그대로)
  const held = row.last_test_result?.heldCandidate;
  if (held && Number(held.version) === Number(row.content_version || 0) && typeof held.content === 'string' && held.content.trim() && held.content !== original) {
    content = held.content;
    rounds = Math.max(startRound, Math.min(MAX_TEST_ROUNDS - 1, (Number(held.rounds) || 1) - 1));
  }
  // ★ 2026-11-24 진단 대기를 마친 뒤 = T 의 글 · 회차부터(첫 회차는 T 를 같은 검사 이어 보기로 다시 읽는다 · 새 검사 0)
  let resumePrefer: string | undefined;
  if (opts.resume) {
    // ★ 배포 2 Codex 1R — 대기 사이 T 가 통과(늦은 보고)면 다시 검사하지 않고 T 가 근거인 통과(자정을 넘겨 같은 검사 이어 보기가 안 되는 날에도 T 그대로)
    if (opts.resume.passed) {
      return { verdict: 'pass', passed: true, finalContent: opts.resume.content, rounds: Math.max(startRound, Number(opts.resume.rounds) || 1), detail: { round: opts.resume.rounds, testIds: [opts.resume.preferTestId], resumedFrom: 'diag' } };
    }
    content = opts.resume.content;
    rounds = Math.max(startRound, Math.min(MAX_TEST_ROUNDS - 1, (Number(opts.resume.rounds) || 1) - 1));
    resumePrefer = opts.resume.preferTestId;
  } else if (content === original) {
    // ★ 1126 C164 §9-2 — 찾은 글 = 이 버전 첫 3사 일반 검사의 시작 글(T 다음 회차 · 찾은 판의 도착은 T 의 통과가 아니라 반드시 검사한다 · 장애로 돌아온 주기도 이어받는다)
    const fix = diagFixOf(row);
    if (fix && fix.content !== original) {
      content = fix.content;
      rounds = Math.max(startRound, Math.min(MAX_TEST_ROUNDS - 1, fix.rounds));
    }
  }

  let firstTest: { content: string; createdAt: string | null } | null | undefined;   // ★ 2026-11-24 첫 회차의 글 · 검사 행 시각(막힘 반환에 싣는다)
  // ★ 2026-10-24 검사 단계(표본 · 실검사 · 다듬기)가 던진 예외도 검사 장애다(Codex 1024 1R) — 호출부의 catch 로 새면
  //   spam_check_error 를 남기지 않아 대기 · 3회 상한을 우회하고 매 주기 실검사를 다시 일으켰다. 발송 배관 예외는 이 함수 밖이라 섞이지 않는다.
  try {
    // ★ 2026-11-17 C142(B-1117-3) — SMS 길이는 검사 앞에서 본다(첫 · 최종 검사 공통 · 배포 전에 저장된 글 포함) · 넘으면 검사 · 다듬기 0
    //   옛: 재지 않아 91바이트 SMS 가 검사를 통과해 승인 · 예약 뒤 통신사에서 전량 실패했다. 측정 장애는 아래 catch = 검사 장애(다시 시도).
    const overOriginal = await agencySmsBytesOver(row, original);
    if (overOriginal !== null) return { verdict: 'rejected', passed: false, finalContent: original, rounds: startRound, detail: null, smsBytesOver: overOriginal };
    if (content !== original && (await agencySmsBytesOver(row, content)) !== null) {
      // 지난 주기에 검사 중이던 다듬은 글이 넘으면 버리고 원문부터(그 글은 나갈 수 없다)
      content = original;
      rounds = startRound;
    }
    // ★ 2026-11-21 C150(R89 넓힘 · Codex 설계 1R #2) — 보류로 남긴 검사가 장애로 굳었으면 새 검사 없이 그 묶음으로 장애(부르는 쪽 = 옛 장애 갈래 · 셈 · 15분 대기 · 3번째 사람).
    //   옛: 같은 키 장애 검사는 이어 보지 않아(enqueueSpamTest reusable) 새 검사를 걸고, 보류는 장애 횟수에 안 세어 단말 장애 때 같은 글 재검사가 끝없이 돌았다.
    const held = await heldSpamBatch(String(row.id), Number(row.content_version || 0));
    if (held && held.verdict === 'error') {
      // ★ 2026-11-22 C158(Codex 구현 1R #1) — 보류로 남긴 검사가 접수 거절로 끝난 경우도 같은 판정(줄 대기가 길어 보류됐다가 9407 로 닫힌 검사)
      const heldRejection = await sendRejectionOfTests(held.testIds);
      if (heldRejection) return { verdict: 'rejected', passed: false, finalContent: original, rounds: startRound, detail: { batchId: held.batchId }, rejection: heldRejection };
      return { verdict: 'error', passed: false, finalContent: original, rounds: startRound, detail: { batchId: held.batchId } };
    }
    while (rounds < MAX_TEST_ROUNDS) {
      rounds += 1;
      const sample = await buildSample({ ...row, current_content: content });
      // ★ 2026-11-13 C132 — 표기 = 행의 정책(이메일 접수 = 표본 · 검사 글에 (광고) · 080 없음 = 나가는 글 그대로)
      const adText = agencyAdTextApplies({ isAd: row.is_ad, adText: row.ad_text });
      const rejectNumber = adText ? await getOpt080Number(row.created_by || null, row.company_id) : '';

      // 재생성은 우리가 직접 돌린다(다듬기 규칙이 캠페인 문안과 다르다) → maxRetries 0
      const result = await autoSpamTestWithRegenerate({
        companyId: row.company_id,
        userId: row.created_by || row.company_id,
        callbackNumber: row.callback_number,
        messageType: (row.message_type === 'MMS' ? 'MMS' : row.message_type === 'LMS' ? 'LMS' : 'SMS'),
        subject: sample.subject,
        variants: [{ variantId: 'agency', messageText: sample.text, subject: sample.subject }],
        isAd: adText,
        rejectNumber,
        maxRetries: 0,
        rendered: true,   // ★ 2026-11-06 C109(Codex 설계 4R) — 표본 = 렌더가 끝난 글(buildRenderedSample) · 큐가 다시 치환하지 않는다
        // ★ 2026-11-11 C125(Codex 구현 1R) — 이 문안 버전에서 늦은 보고로 회복한 검사가 있으면 그 검사를 먼저 이어 본다(같은 키일 때만 · 새 검사 0)
        preferTestId: resumePrefer ?? (await recoveredSpamTestIdFor(String(row.id), Number(row.content_version || 0)).catch(() => null)) ?? undefined,
      });
      // ★ 배포 2 Codex 1R — 첫 회차가 실제로 T 를 이어 봤을 때만 이미 남긴 T 의 막힘을 다시 남기지 않는다(자정을 넘겨 새 검사면 남긴다)
      const resumedT = resumePrefer !== undefined && Object.values(result.testIds ?? {})[0] === resumePrefer;
      resumePrefer = undefined;   // 이어 보기는 첫 회차만
      if (firstTest === undefined) { const vid = Object.keys(result.testIds ?? {})[0]; firstTest = vid ? { content, createdAt: result.testCreatedAt?.[vid] ?? null } : null; }
      // ★ C150 — testIds = 이번 회차가 실제로 본 검사(이어 보기면 그 검사 · 그 검사의 batch_id 는 처음 회차 묶음이라 batchId 로는 못 찾는다) · 보류 사건이 싣는다
      detail = { batchId: result.batchId, round: rounds, variants: result.variants, testIds: Object.values(result.testIds ?? {}) };
      // ★ 배포 2 Codex 3R — T 를 이어 본 통과도 진단 대기 뒤 통과(그 검사의 통과 시각 ≠ 이 시각 · 자정 경계) → 당일 검사로 세지 않는다
      if (resumedT) detail.resumedFrom = 'diag';

      const v = result.variants[0];
      // ★ 2026-10-24 공용 판정(B-0823-1 가) — 옛: 「차단이 아니면 통과」라 큐 등록 실패 · 시간 초과 · 결과 없음도 통과로 승인 요청 · 발송됐다
      const verdict = spamVerdictOf(v, result.totalTestCount);
      // ★ 2026-11-22 C159(D2) — 방금 돌린 검사의 접수 거절은 자동 검사 공용 입구(runOneTest)가 반려 + 사유로 돌려준다(아래 rejected 갈래).
      //   C158 이 여기 달았던 자체 사유 읽기는 지웠다. 보류로 남겼다가 닫힌 검사만 이 함수 첫머리에서 따로 읽는다(sendRejectionOfTests).
      if (verdict === 'error') return { verdict, passed: false, finalContent: original, rounds, detail };
      // ★ 2026-11-06 C109 D4 — 보낼 수 없는 글자 반려 = 장애 아님 · 다듬기 · 다시 검사 0(같은 글은 같은 반려) · 사람이 고친다
      if (verdict === 'rejected') return { verdict, passed: false, finalContent: original, rounds, detail, rejection: spamRejectionOf(v) };
      // ★ 2026-11-01 B1-4 — 확인 중 · 검사 중 = 원문 그대로 잡기 전 상태로(장애 횟수에 안 셈) · 다듬은 문장이면 그 글을 남겨 다음 주기에 이어 본다
      if (isSpamHold(verdict)) return { verdict, passed: false, finalContent: original, rounds, detail, heldContent: content !== original ? content : null };
      // ★ 2026-11-27 C167-C — 통과에도 첫 회차 글 · 시각을 싣는다(고친 글로 통과 = 바꾸기 전 글 그대로 승인 길의 당일 근거)
      if (verdict === 'pass') return { verdict, passed: true, finalContent: content, rounds, detail, firstTest: firstTest ?? null };
      void (verdict satisfies 'blocked');

      if (!resumedT) await logEvent(row.id, 'spam_blocked', { round: rounds, carriers: v.carrierResults });
      // ★ 2026-11-24 이 버전 첫 막힘(T) = 확인 판 → 다듬지 않고 진단 대기(워커 A · 문안 버전당 한 번 · 발송까지 2시간 이상 · fail-open)
      if (opts.diag && !opts.resume) {
        const tId = result.testIds?.[v.variantId] ?? Object.values(result.testIds ?? {})[0];
        const hold = tId ? await startAgencyDiag(row, String(tId), content, rounds) : null;
        if (hold) return { verdict: 'pending', passed: false, finalContent: original, rounds, detail, diagHold: hold };
      }
      if (rounds >= MAX_TEST_ROUNDS) break;

      const refined = await refineForSpam({ companyId: row.company_id, brandUserId: row.created_by ?? null, original: content, round: rounds });   // ★ 1216 C190 접수 계정
      if (!refined.ok || !refined.content) {
        await logEvent(row.id, 'refine_failed', { round: rounds, reason: refined.reason });
        // ★ 2026-10-24 다듬기 AI 장애는 내용 반려가 아니다(B-0823-1 나) — 검사 장애와 같은 갈래(원문 그대로 · 다시 시도)
        if (String(refined.reason || '').startsWith('model-error')) return { verdict: 'error', passed: false, finalContent: original, rounds, detail };
        break; // 다듬지 못하면 더 돌려도 같은 문안이다
      }
      // ★2026-08-31 **실제로 바뀌었을 때만** '다듬었다'로 남긴다.
      //   `checkRefined`는 빈 값·길이·앵커 손실·없던 혜택만 거르고 "원문과 똑같은 결과"는 통과시킨다.
      //   짧은 문안은 다듬을 곳이 없어 모델이 원문을 그대로 돌려주는데, 전에는 그 회차도 `refined`로 찍혔다.
      //   그런데 담당자 통보는 문안이 **달라졌을 때만** 나간다(워커 B 통과 분기). 기록은 "다듬었다"인데
      //   문자는 안 나가 "다듬었다면서 왜 안내가 없나"가 된다(0831 Harold 지적).
      // ⛔ 비교는 통보 분기와 **같은 기준**(글자 그대로)이어야 한다. 여기서 공백을 정규화하면 그 순간
      //   기록과 통보가 다시 갈린다.
      // ★ 2026-11-06 C109 D1 — 다듬은 문안(AI 글) = 만든 즉시 글자 정리(P2 · 알림 0) · 바뀜 판정도 정리된 글로
      const refinedText = cleanSmsTextAll(refined.content);
      // ★ C142 — 다듬은 글(AI)이 SMS 길이를 넘으면 쓰지 않는다(다듬기 실패와 같은 갈래 · 앞 글로 끝)
      if ((await agencySmsBytesOver(row, refinedText)) !== null) {
        await logEvent(row.id, 'refine_failed', { round: rounds, reason: 'sms_bytes' });
        break;
      }
      const refineChanged = refinedText !== content;
      content = refinedText;
      await logEvent(row.id, refineChanged ? 'refined' : 'refine_nochange', { round: rounds });
    }
  } catch (err: any) {
    console.error(`${LOG} 스팸 검사 단계 예외 request=${row.id}:`, err?.message || err);
    return { verdict: 'error', passed: false, finalContent: original, rounds, detail };
  }

  return { verdict: 'blocked', passed: false, finalContent: content, rounds, detail, firstTest: firstTest ?? null };
}

/**
 * ★ 2026-10-24 검사 장애 마감(B-0823-1 가 · 나 · 뿌리 대장 R7) — 장애는 통과도 반려도 아니다.
 *   사건(spam_check_error · 문안 버전)을 남기고, 같은 버전에서 SPAM_CHECK_ERROR_LIMIT 번째면 사람 판단(test_failed + 검사를 마치지 못했다는 안내),
 *   아니면 잡기 전 상태로 돌려놓는다(다시 집기는 고르기 SQL 이 SPAM_CHECK_ERROR_BACKOFF_MINUTES 뒤에만 · 실패 건이 앞자리를 차지하지 않게).
 */
async function settleSpamCheckError(row: any, token: string, backTo: 'received' | 'approved', phase: 'first' | 'final', detail: any): Promise<void> {
  const version = Number(row.content_version || 0);
  const batchId = detail?.batchId ? String(detail.batchId) : '';
  const requestId = String(row.id);
  // ★ 2026-11-21 C150(Codex 구현 2R · 1R #2 와 같은 뿌리 = 판정 근거인 사건을 삼키는 기록기) — 장애 사건 = 15분 대기 · 3번 셈의 근거 → 삼키지 않는다.
  //   못 남기면 상태를 되돌리지 않는다(검사 중 · 토큰 그대로 → 잠금 복구가 LOCK_STALE_MINUTES 뒤 되돌린다 = 그 자체가 대기).
  //   옛: logEvent 가 실패를 삼켜 사건 없이 접수 상태로 돌아가, 대기 · 셈 없이 다음 주기에 다시 검사했다.
  try {
    await insertAgencyEvent(row.id, 'spam_check_error', { phase, version, batchId: batchId || null });
  } catch (e: any) {
    console.warn(`${LOG} 검사 장애 사건 저장 실패 request=${row.id} — 상태 그대로(잠금 복구가 되돌린다):`, e?.message || e);
    return;
  }

  // ★ 2026-11-11 C125(Codex 구현 1R · 2R · 3R) — 「회복 확인 → 회복 안 된 장애 셈 → 상태 전환」을 늦은 보고 쪽의 회복 넣기와 **같은 묶음 잠금** 아래에서 한다.
  //   따로 하면: 셈이 3을 본 직후 늦은 보고가 회복을 넣고 깨워도 접수는 아직 testing 이라 안 집히고, 이쪽은 그대로 사람 판단(test_failed · 발송 직전이면 예약 취소 안내)으로 넘긴다.
  //   잠금 아래에서는 늦은 보고가 이 구역 앞(여기서 회복을 본다) 아니면 뒤(상태가 이미 되돌려져 있어 그쪽 깨우기가 집는다) 둘 중 하나다.
  //   잠금 구역은 트랜잭션이 아니다(세션 잠금은 잠금 전용 풀의 연결이 쥐고 · 일은 작업 풀에서 문장마다 자동 커밋) — 회복 사건은 넣는 즉시 확정이라,
  //   상태를 바꾼 뒤에 「넣었던 회복 사건이 사라지는」 일이 없다(3R).
  //   경계: 사람 판단으로 넘긴 뒤에 닿은 늦은 보고는 접수를 되살리지 않는다(담당자 안내가 이미 나갔다 · 진행 기록에 회복 줄만 남는다).
  type Settled = { kind: 'failed' | 'recovered' | 'backoff' | 'lost'; n: number };
  let statusTried = false; // 상태 전환을 시도했는가(전환 자체가 던지면 옛 그대로 위로 올린다 · 다시 마감하지 않는다)
  // 상태 전환의 결말 — 전환이 끝난 **그 식에서** 적는다. 그 뒤에 무엇이 실패해도(잠금 풀기 · 뒤에 덧붙는 호출) 결말은 이것이고 기록 · 통보 · 다시 집기는 그대로 간다
  //   (Codex 구현 4R · 5R · 6R = 「전환 뒤의 실패가 다시 집기를 빼먹는다」를 시험으로 막던 것을 구조로 없앤다).
  let outcome: Settled | undefined;
  const decide = async (run: TxRun, underLock: boolean): Promise<Settled> => {
    // 상태를 바꾸기 전에 읽을 것을 다 읽는다(이 구간에서 던지면 상태는 그대로다) · 상태를 바꾼 뒤에는 읽지 않는다
    if (underLock && batchId) await recoverSpamErrorsOfBatchIn(run, batchId);
    const recovered = batchId ? await spamErrorRecovered(requestId, batchId, run) : false;
    const n = await countUnrecoveredSpamErrors(requestId, version, run);
    statusTried = true;
    if (n >= SPAM_CHECK_ERROR_LIMIT) {
      return (outcome = { kind: (await setStatus(row.id, 'test_failed', { ...RELEASE }, token)) ? 'failed' : 'lost', n });
    }
    // 상태 변경 결과를 본 뒤에만 기록한다(소유권을 잃었으면 가져간 쪽이 자기 기록을 남긴다 · ⓕ)
    return (outcome = { kind: (await setStatus(row.id, backTo, { ...RELEASE }, token).catch(() => false)) ? (recovered ? 'recovered' : 'backoff') : 'lost', n });
  };
  const settled: Settled = await withSpamRecoverLock(batchId, () => decide(query, true)).catch(async (err: any) => {
    if (outcome) {
      console.warn(`${LOG} 검사 장애 마감 — 상태 전환 뒤 실패(결말 ${outcome.kind} 그대로 진행) request=${row.id}:`, err?.message || err);
      return outcome;
    }
    if (statusTried) throw err;
    // 잠금 구역이 상태를 바꾸기 전에 실패했다 → 회복 넣기 없이 옛 순서로 마감한다(읽기를 못 하면 셈 0 · 회복 아님 = 되돌림 · 옛 동작)
    console.warn(`${LOG} 검사 장애 마감 잠금 구역 실패 — 회복 확인 없이 마감 request=${row.id}:`, err?.message || err);
    return decide(async (text, params) => {
      try { return await query(text, params); } catch { return { rows: [], rowCount: 0 } as any; }
    }, false);
  });

  if (settled.kind === 'failed') {
    await logEvent(row.id, 'test_failed', { reason: 'spam_check_error', count: settled.n, phase });
    await notifyManager({
      companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
      title: phase === 'final' ? '[대행발송] 예약 취소 안내' : '[대행발송] 검사 확인 필요',
      text: buildTestErrorNotify({ label: shortLabel(row.file_name || row.original_content) }),
    });
    return;
  }
  // 깨우기는 잠금 구역이 끝난(회복 사건이 커밋된) 뒤에 — 집기 SQL 은 다른 연결에서 그 사건을 읽는다
  if (settled.kind === 'recovered') {
    console.log(`${LOG} 늦은 보고로 검사 통과 — 대기 없이 다시 집는다 request=${row.id} phase=${phase}`);
    kickSpamRetest([requestId]);
  } else if (settled.kind === 'backoff') {
    console.warn(`${LOG} 스팸 검사 장애(${settled.n}/${SPAM_CHECK_ERROR_LIMIT}) request=${row.id} phase=${phase} — ${SPAM_CHECK_ERROR_BACKOFF_MINUTES}분 뒤 다시 검사`);
  }
}

/**
 * ★ 2026-11-06 C109 D1(구조체크 S7) — 승인 요청 문자의 정리 줄 = 종류마다 가장 최근 이력 한 줄(접수 · 문안 수정이 같은 트랜잭션에서 남긴다).
 *   ⛔ 던지지 않는다(안내 줄 = 부가 · 조회 실패 = 줄 없음 · 승인 요청 자체는 나간다).
 */
export async function readAgencyCharLines(requestId: string): Promise<string[]> {
  try {
    const r = await query(
      `SELECT DISTINCT ON (kind) kind, payload FROM agency_send_events
        WHERE request_id = $1::uuid AND kind IN ('content_cleaned', 'recipients_cleaned')
        ORDER BY kind, created_at DESC`,
      [requestId],
    );
    const by = new Map<string, any>(r.rows.map((x: any) => [String(x.kind), x.payload]));
    return agencyCharPassedLines(by.get('content_cleaned'), by.get('recipients_cleaned'));
  } catch (err: any) {
    console.warn(`${LOG} 정리 줄 조회 건너뜀 request=${requestId}:`, err?.message);
    return [];
  }
}

/**
 * ★ 2026-11-06 C109 D4 E1 · E2 — 검사 입구 글자 반려 마감(장애 아님 · 뿌리 R7 넓힘).
 *   장애 셈(spam_check_error) 0 · 다시 검사 0 · 사람 판단(test_failed + 반려 위치 안내). 문안 · 명단을 고치면 접수 수정 배관이 다시 검사를 연다.
 */
/**
 * ★ 2026-11-17 C142(B-1117-3 · 뿌리 R68 길이 축) — SMS 접수의 가장 긴 실제 문장이 90바이트를 넘음 = 검사 입구 반려와 같은 사람 판단 갈래
 *   (test_failed · 장애 셈 0 · 다시 검사 0 · 문안을 고치면 접수 수정 배관이 다시 검사를 연다) · 이력 · 담당자 문자 한 통(길이 안내).
 */
async function settleSmsBytesOver(row: any, token: string, phase: 'first' | 'final', bytes: number): Promise<void> {
  if (!await setStatus(row.id, 'test_failed', { ...RELEASE }, token, { dropDiagFix: true })) return;
  await logEvent(row.id, 'test_failed', { reason: 'sms_bytes', bytes, phase, version: Number(row.content_version || 0) });
  await notifyManager({
    companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
    title: phase === 'final' ? '[대행발송] 예약 취소 안내' : '[대행발송] 문안 확인 필요',
    text: buildSmsBytesNotify({ label: shortLabel(row.file_name || row.original_content), bytes, stopped: phase === 'final' }),
  });
}

async function settleSpamRejected(row: any, token: string, phase: 'first' | 'final', rejection: string | null | undefined): Promise<void> {
  const message = String(rejection || '').trim() || null;
  // ★ 2026-11-22 C158 — 반려 둘을 가른다: 글자 반려(C109 · 위치를 알린다) · 접수 거절(차단된 URL 등 · 사유를 알린다). 둘 다 다시 검사 0 · 장애 셈 0
  const chars = isCharsRejection(message);
  // ★ C159 — 접수 거절 = 정본 문장에서 사유만 뽑아 쓴다(문자의 「사유:」 줄 · 진행 기록 · 대행 글은 합니다체라 문장을 그대로 싣지 않는다)
  const reason = chars ? null : (spamSendRejectionReason(message) || message);
  const label = shortLabel(row.file_name || row.original_content);
  if (!await setStatus(row.id, 'test_failed', { ...RELEASE }, token, { dropDiagFix: true })) return;
  await logEvent(row.id, chars ? 'spam_rejected_chars' : 'spam_rejected', { phase, version: Number(row.content_version || 0), message: chars ? message : reason });
  await logEvent(row.id, 'test_failed', { reason: chars ? 'unsupported_chars' : 'send_rejected', phase });
  await notifyManager({
    companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
    title: phase === 'final' ? '[대행발송] 예약 취소 안내' : '[대행발송] 문안 확인 필요',
    text: chars
      ? buildUnsupportedCharsNotify({ label, places: spamRejectionPlaces(message) })
      : buildSendRejectedNotify({ label, reason: reason || '' }),
  });
}

/**
 * ★ 2026-11-01 B1-4 — 확인 중 · 검사 중 = 통과도 반려도 장애도 아니다. 사건만 남기고 잡기 전 상태로 돌린다(장애 횟수 · 대기 0).
 *   다음 주기에 같은 문안을 다시 집으면 같은 검사를 이어 본다(spamCheckFor · 새 검사 0) · 확인 중은 확인 문자가 17분 안에 닫는다.
 */
async function settleSpamHold(row: any, token: string, backTo: 'received' | 'approved', phase: 'first' | 'final', verdict: SpamVerdict, detail: any, heldContent: string | null, rounds: number): Promise<void> {
  // ★ C150 — testIds = 그 회차가 본 검사(보류 감시 · 다음 회차 첫머리가 이 검사의 지금 결과를 읽는다 = heldSpamBatch)
  //   ★ Codex 구현 1R #2 — 보류 사건 = 보류 장애 셈의 근거 → 삼키지 않는다. 못 남기면 보류로 돌리지 않고 검사 장애 갈래(셈 · 15분 대기)
  //   (사건 없이 보류로 돌아가면 그 검사가 장애로 굳어도 heldSpamBatch 가 못 찾아 새 검사를 걸고 셈에서 빠진다)
  const recorded = await insertAgencyEvent(row.id, SPAM_HOLD_EVENT, {
    phase, verdict, version: Number(row.content_version || 0), batchId: detail?.batchId ?? null, held: !!heldContent,
    testIds: Array.isArray(detail?.testIds) ? detail.testIds.map(String) : [],
  }).then(() => true, (e: any) => {
    console.warn(`${LOG} 보류 사건 저장 실패 request=${row.id}(검사 장애로 센다):`, e?.message || e);
    return false;
  });
  if (!recorded) { await settleSpamCheckError(row, token, backTo, phase, detail).catch(() => undefined); return; }
  // 검사 중인 다듬은 문장 = 결과 칸(last_test_result)의 heldCandidate(발송 문안 · 버전은 그대로 · 담당자가 고치면 결과 칸째 지워진다) · 원문이 검사 중이면 지난 후보를 지운다
  //   ★ Codex 구현 2R #2 — 후보 · 회차 저장과 상태 되돌림 = 한 문장(setStatus · 소유권 토큰 조건) · 저장이 던지면 정상 보류가 아니라 검사 장애(횟수 상한) 갈래
  const back = await setStatus(row.id, backTo, { ...RELEASE, last_test_result: heldResultJson(row, heldContent, rounds) }, token)
    .catch(async (e: any) => {
      console.warn(`${LOG} 검사 중 후보 · 상태 저장 실패 request=${row.id}(검사 장애로 센다):`, e?.message || e);
      await settleSpamCheckError(row, token, backTo, phase, detail).catch(() => undefined);
      return false;
    });
  if (back) console.log(`${LOG} 스팸 검사 ${verdict === 'pending' ? '진행 중' : '확인 중'} request=${row.id} phase=${phase} — 다음 주기에 이어 본다`);
}

/**
 * ★ 2026-11-24 진단 대기 보류(설계서 §7 절차 1 · 기존 보류와 같은 꼴) — 다듬지 않고 접수를 받기 전 상태로 · 결과 칸에 diagHold · 장애 셈 0.
 *   ★ 배포 2 Codex 1R — 저장이 던지면 진단은 부가 동작이라 일반 검사 장애로 세지 않는다: 방금 등록한 판을 닫고(진단 닫기 · 실패해도 판은 관문 15분 상한에 닫힌다)
 *   접수는 검사 중 · 토큰 그대로 둔다 → 잠금 복구가 되돌리고, 다음 주기는 진단 대기 없이 T 의 글부터 지금처럼(이 버전 진단 사건이 있어 판 0).
 */
async function settleDiagHold(row: any, token: string, hold: DiagHold): Promise<void> {
  const back = await setStatus(row.id, 'received', { ...RELEASE, last_test_result: diagHoldJson(row, hold) }, token)
    .catch(async (e: any) => {
      console.warn(`${LOG} 진단 대기 저장 실패 request=${row.id}(판을 닫고 잠금 복구에 맡김 · 장애 셈 0):`, e?.message || e);
      await closeDiagnosis(hold.parentTestId).catch(() => undefined);
      return false;
    });
  if (back) console.log(`${LOG} 스팸 검사 진단 대기 request=${row.id} parent=${hold.parentTestId} — 다음 주기에 판 결과를 본다`);
}

/** (순수) 회차 결과의 마지막 검사 id · 막힌 통신사(담당자 문자 요약 재료) */
export function lastSpamTestId(detail: any): string | null {
  const ids = Array.isArray(detail?.testIds) ? detail.testIds : [];
  return ids.length > 0 ? String(ids[ids.length - 1]) : null;
}
export function blockedCarriersOf(detail: any): string[] {
  const cr = Array.isArray(detail?.variants?.[0]?.carrierResults) ? detail.variants[0].carrierResults : [];
  return [...new Set(cr.filter((c: any) => c?.result === 'blocked').map((c: any) => String(c.carrier)))] as string[];
}

/** (순수) 결과 칸에 검사 중 후보를 얹거나(다듬은 글 · 그 글을 검사한 회차 · 그 행 문안 버전) 지운 값 · 남는 것이 없으면 null(옛 값 그대로 = 비어 있음) */
export function heldResultJson(row: { last_test_result?: any; content_version?: any }, heldContent: string | null, rounds: number): string | null {
  const prev: Record<string, any> = row.last_test_result && typeof row.last_test_result === 'object' && !Array.isArray(row.last_test_result) ? { ...row.last_test_result } : {};
  delete prev.heldCandidate;
  const next = heldContent ? { ...prev, heldCandidate: { content: heldContent, rounds, version: Number(row.content_version || 0) } } : prev;
  return Object.keys(next).length > 0 ? JSON.stringify(next) : null;
}

/**
 * ★ 2026-11-11 C125 — 회복되지 않은 검사 장애 사건인가(SQL 조각 · se = 장애 사건 별칭).
 *   검사가 닫힌 뒤(10분 안) 닿은 늦은 보고가 그 검사를 통과로 바꾸면 같은 묶음(batchId)의 회복 사건(spam_check_recovered)이 붙는다.
 *   묶음 없는 장애(큐 등록 실패 등 · batchId NULL)는 견줄 값이 없어 회복되지 않는다. 장애 사건을 읽는 자리(집기 대기 · 3번 셈)는 전부 이 조각을 거친다.
 */
export function unrecoveredSpamErrorSql(se: string): string {
  // ★ 2026-11-22 C158 — 그 장애 뒤에 사람이 다시 진행(시각 변경) · 문안 수정을 했으면 세지 않는다 = 셈 · 집기 대기를 새로 시작.
  //   그 두 사건은 변경과 같은 트랜잭션에서 남는다(agency-send-change · Codex 구현 1R #2 — 사건이 못 남으면 변경째 되돌린다 = 변경은 됐는데 셈이 남는 일 0).
  //   옛(1122 실측): 세 번째 장애로 멈춘 뒤 「다시 진행하시면 검사를 다시 시작합니다」 문자대로 눌러도 셈이 남아 다음 장애 하나에 다시 멈추고,
  //   직전 장애의 15분 대기도 남아 19분 뒤에야 검사했다(11:29:56 다시 진행 → 11:49:10 검사). 사건 차례 = id(같은 시각에 찍혀도 갈린다).
  return `NOT EXISTS (SELECT 1 FROM agency_send_events sr WHERE sr.request_id = ${se}.request_id AND sr.kind = 'spam_check_recovered'
                 AND sr.payload->>'batchId' = ${se}.payload->>'batchId')
          AND NOT EXISTS (SELECT 1 FROM agency_send_events hr WHERE hr.request_id = ${se}.request_id
                 AND hr.kind IN ('rescheduled', 'content_edited') AND hr.id > ${se}.id)`;
}

/** 고르기 SQL 조각 — 방금(대기 시간 안) 검사 장애가 난 건은 다시 집지 않는다(LIMIT 앞 · B-0823-1 착수 주의) · 회복된 장애는 대기에서 뺀다(C125) */
export function spamErrorBackoffSql(param: number): string {
  return `NOT EXISTS (SELECT 1 FROM agency_send_events se WHERE se.request_id = agency_send_requests.id AND se.kind = 'spam_check_error'
                 AND se.created_at > NOW() - ($${param}::int * INTERVAL '1 minute')
                 AND ${unrecoveredSpamErrorSql('se')})`;
}

/** 같은 문안 버전의 검사 장애 횟수 — 회복된 장애(늦은 보고로 통과) · 사람이 다시 진행한 앞의 장애는 세지 않는다(C125 · C158 · 3번째 = 사람 판단) */
export async function countUnrecoveredSpamErrors(requestId: string, version: number, run: TxRun = query): Promise<number> {
  const r = await run(
    `SELECT COUNT(*)::int AS n FROM agency_send_events se
      WHERE se.request_id = $1::uuid AND se.kind = 'spam_check_error' AND COALESCE(se.payload->>'version', '') = $2
        AND ${unrecoveredSpamErrorSql('se')}`,
    [requestId, String(version)],
  );
  return Number(r.rows[0]?.n) || 0;
}

/** 회복 넣기(늦은 보고 쪽)와 장애 마감(워커 쪽)이 함께 쥐는 묶음 잠금의 이름 칸(둘째 칸 = 묶음 id) */
export const SPAM_RECOVER_LOCK_NS = 'agency-spam-recover';

/**
 * 그 묶음의 검사가 지금 전부 통과면, 그 묶음으로 장애가 남은 접수마다 회복 사건을 하나 남긴다. 회복된 접수 id 를 돌려준다.
 *   판정은 검사 결과를 읽는 한 곳(readSpamTestOutcome)이 한다 — 여기서 결과 값을 따로 해석하지 않는다.
 *   ⛔ 묶음 잠금 구역(withSpamRecoverLock) 안에서만 부른다 — 같은 검사의 늦은 보고 둘이 동시에 닿아도 회복 사건은 하나고,
 *      장애 마감의 「셈 → 상태 전환」 사이에 끼어들지 못한다.
 */
async function recoverSpamErrorsOfBatchIn(run: TxRun, batchId: string): Promise<string[]> {
  const tests = await run(`SELECT id FROM spam_filter_tests WHERE batch_id = $1::uuid`, [batchId]);
  if (tests.rows.length === 0) return [];
  for (const t of tests.rows) {
    if ((await readSpamTestOutcome(String(t.id), run)).outcome !== 'pass') return [];
  }
  const r = await run(
    `INSERT INTO agency_send_events (request_id, kind, payload)
     SELECT DISTINCT se.request_id, 'spam_check_recovered', jsonb_build_object('batchId', $1::text, 'version', se.payload->'version')
       FROM agency_send_events se
      WHERE se.kind = 'spam_check_error' AND se.payload->>'batchId' = $1::text
        AND ${unrecoveredSpamErrorSql('se')}
     RETURNING request_id`,
    [batchId],
  );
  return r.rows.map((x: any) => String(x.request_id));
}

/**
 * 묶음 잠금 구역 — 회복 넣기(늦은 보고 쪽)와 장애 마감(워커 쪽)이 이 구역 하나를 같이 쓴다.
 *   PG 세션 잠금 · 잠금 전용 풀(lockPool · R41 — 잠금 연결은 기다리기만 하고 일은 작업 풀에서 한다 · 한 번 보내기 잠금 withOneShotLock 과 같은 꼴).
 *   일은 문장마다 자동 커밋이다(트랜잭션이 아니다) → 구역 안에서 넣은 회복 사건은 그 문장이 끝나는 즉시 확정이고, 끝에 실패할 COMMIT 이 없다(Codex 3R).
 *   잠금은 끝에서 풀고, 풀지 못한 연결은 풀로 돌려보내지 않고 버린다(세션이 끝나야 잠금이 풀린다). 묶음이 없으면 잠금 없이 돈다.
 */
async function withSpamRecoverLock<T>(batchId: string, work: () => Promise<T>): Promise<T> {
  if (!batchId) return work();
  const client = await lockPool.connect();
  let locked = false;
  let unlockFailed = false;
  try {
    await client.query(`SELECT pg_advisory_lock(hashtext('${SPAM_RECOVER_LOCK_NS}'), hashtext($1::text))`, [batchId]);
    locked = true;
    return await work();
  } finally {
    if (locked) {
      await client.query(`SELECT pg_advisory_unlock(hashtext('${SPAM_RECOVER_LOCK_NS}'), hashtext($1::text))`, [batchId]).catch(() => { unlockFailed = true; });
    }
    client.release(unlockFailed ? new Error('agency-spam-recover 잠금 풀기 실패 · 연결 버림') : undefined);
  }
}

/** 묶음 잠금을 쥐고 회복 넣기(늦은 보고 쪽이 쓴다) */
async function recoverSpamErrorsOfBatch(batchId: string): Promise<string[]> {
  return withSpamRecoverLock(batchId, () => recoverSpamErrorsOfBatchIn(query, batchId));
}

/** 그 접수의 그 묶음 장애에 회복 사건이 붙어 있는가(누가 넣었는지는 묻지 않는다) */
export async function spamErrorRecovered(requestId: string, batchId: string, run: TxRun = query): Promise<boolean> {
  const r = await run(
    `SELECT 1 FROM agency_send_events WHERE request_id = $1::uuid AND kind = 'spam_check_recovered' AND payload->>'batchId' = $2 LIMIT 1`,
    [requestId, batchId],
  );
  return r.rows.length > 0;
}

/**
 * 이 접수 · 이 문안 버전에서 늦은 보고로 회복한 검사 id(가장 최근 회복 · 없으면 null).
 *   다시 집힌 접수가 이 검사를 먼저 이어 보게 등록 함수에 넘긴다(preferTestId) — 키가 같은지 · 장애가 아닌지는 등록 함수의 한 문장이 다시 본다.
 */
export async function recoveredSpamTestIdFor(requestId: string, version: number): Promise<string | null> {
  const r = await query(
    `SELECT t.id FROM agency_send_events sr
       JOIN spam_filter_tests t ON t.batch_id::text = sr.payload->>'batchId'
      WHERE sr.request_id = $1::uuid AND sr.kind = 'spam_check_recovered' AND COALESCE(sr.payload->>'version', '') = $2
      ORDER BY sr.created_at DESC, sr.id DESC, t.created_at DESC LIMIT 1`,
    [requestId, String(version)],
  );
  return r.rows[0]?.id ? String(r.rows[0].id) : null;
}

/** 회복된 접수를 바로 다시 집는다 — 접수 직후 진입(triggerAgencySendFirstTest)과 같은 길 · 선점은 CAS 라 정기 tick 과 겹쳐도 한쪽만 잡는다 */
function kickSpamRetest(requestIds: string[]): void {
  for (const id of requestIds) {
    void (async () => {
      await runFirstTest(id);
      await runFinalTest(id);
    })().catch((err: any) => {
      console.error(`${LOG} 회복 뒤 검사 시도 실패(정기 tick이 다시 맡는다) request=${id}:`, err?.message || err);
    });
  }
}

/**
 * ★ 2026-11-11 C125 — 늦은 보고가 닫힌 검사의 결과 행을 고친 직후 부른다(routes/spam-filter.ts).
 *   그 검사(묶음)가 이제 전부 통과면 그 묶음으로 「검사 장애」가 남아 15분 대기 중인 대행발송 건의 대기를 풀고 바로 다시 집는다.
 *   다시 집힌 건은 같은 검사를 이어 본다(reuseSameDay) — 새 검사 문자 · 차감 0.
 *   운영 실측(1111): 09:51:41 KT 미수신으로 장애 1/3 → 09:51:48 늦은 보고로 통과 → 10:09:38 에야 다시 집혔다(17분 50초 헛대기).
 */
export async function recoverAgencySpamErrors(testId: string, kick: (requestIds: string[]) => void = kickSpamRetest): Promise<string[]> {
  const t = await query(`SELECT batch_id FROM spam_filter_tests WHERE id = $1::uuid`, [testId]);
  const batchId = t.rows[0]?.batch_id ? String(t.rows[0].batch_id) : '';
  if (!batchId) return [];
  const recovered = await recoverSpamErrorsOfBatch(batchId);
  if (recovered.length > 0) {
    console.log(`${LOG} 늦은 보고로 검사 통과 — 대기 해제 request=${recovered.join(',')} batch=${batchId}`);
    kick(recovered);
  }
  return recovered;
}

/** ★ C150 — 보류 사건 종류 한 곳(쓰는 쪽 settleSpamHold · 읽는 쪽 heldSpamBatch · 보류 감시) */
export const SPAM_HOLD_EVENT = 'spam_check_hold';

/**
 * ★ 2026-11-21 C150(R89 넓힘 · 설계서 docs/2026-11-21-c150-spam-carrier-delay-retest-design.md P3) — 보류로 남긴 검사의 지금 결과.
 *   그 접수의 마지막 사건이 이 문안 버전의 보류일 때만 돌려준다(그 뒤에 무슨 일이든 있었으면 null = 옛 주기가 맡는다).
 *   검사 = 사건 payload testIds(이어 본 검사 포함) · 없는 옛 사건 = payload batchId 의 검사. 결과 = 판정 읽기 한 곳(readSpamTestOutcome) → 대안 합치기.
 *   batchId = 그 검사의 batch_id — 장애 마감 · C125 회복(recoverAgencySpamErrors = 검사 → batch_id)이 같은 키를 본다.
 */
export async function heldSpamBatch(requestId: string, version: number, run: TxRun = query): Promise<{ batchId: string; verdict: SpamVerdict; testIds: string[] } | null> {
  const ev = await run(
    `SELECT kind, payload FROM agency_send_events WHERE request_id = $1::uuid ORDER BY created_at DESC, id DESC LIMIT 1`,
    [requestId],
  );
  const e = ev.rows[0];
  if (!e || e.kind !== SPAM_HOLD_EVENT || Number(e.payload?.version) !== Number(version)) return null;
  const ids: string[] = Array.isArray(e.payload?.testIds) ? e.payload.testIds.map(String).filter(Boolean) : [];
  const legacyBatch = e.payload?.batchId ? String(e.payload.batchId) : '';
  if (ids.length === 0 && !legacyBatch) return null;
  const tests = ids.length > 0
    ? await run(`SELECT id, batch_id FROM spam_filter_tests WHERE id = ANY($1::uuid[]) ORDER BY created_at`, [ids])
    : await run(`SELECT id, batch_id FROM spam_filter_tests WHERE batch_id = $1::uuid ORDER BY created_at`, [legacyBatch]);
  if (tests.rows.length === 0) return null;
  const outs = await Promise.all(tests.rows.map((t: any) => readSpamTestOutcome(String(t.id), run)));
  const batchId = tests.rows[0].batch_id ? String(tests.rows[0].batch_id) : legacyBatch;
  // ★ C158 — testIds = 이 판정이 읽은 검사(장애로 굳었을 때 접수 거절 사유를 그 검사에서 읽는다)
  return { batchId, verdict: mergeAlternativeVerdicts(outs.map((o) => o.outcome)), testIds: tests.rows.map((t: any) => String(t.id)) };
}

/** ★ C150 보류 감시 주기 — 확인 문자 주기(30초)와 같다 */
export const SPAM_HOLD_WAKE_MS = 30_000;
let _holdWakeRunning = false;

/**
 * ★ C150(R89 넓힘) — 보류(확인 중 · 검사 중)로 돌려 둔 접수의 검사가 굳으면(통과 · 차단 · 장애) 다음 5분 주기를 기다리지 않고 바로 다시 집는다.
 *   옛: 보류를 깨우는 자리가 없어 다음 주기 · 앞 접수 처리 시간만큼 더 기다렸다(1119 차단 뒤 재검사 13분 42초).
 *   다시 집힌 접수 = 통과 · 차단은 같은 검사 이어 보기(새 검사 0) · 장애는 runSpamRound 첫머리가 장애 마감으로 보낸다.
 *   집기는 CAS(runFirstTest · runFinalTest 고르기 SQL) — 정기 주기 · 회복 깨우기와 겹쳐도 한쪽만. 깨운 접수 id 를 돌려준다.
 */
export async function wakeResolvedSpamHolds(kick: (requestIds: string[]) => void = kickSpamRetest): Promise<string[]> {
  if (_holdWakeRunning) return [];
  _holdWakeRunning = true;
  try {
    const r = await query(
      `SELECT r.id, r.content_version FROM agency_send_requests r
         JOIN LATERAL (SELECT e.kind FROM agency_send_events e WHERE e.request_id = r.id ORDER BY e.created_at DESC, e.id DESC LIMIT 1) last ON last.kind = $1
        WHERE r.status IN ('received', 'approved') AND r.updated_at > NOW() - INTERVAL '60 minutes'`,
      [SPAM_HOLD_EVENT],
    );
    const woke: string[] = [];
    for (const row of r.rows) {
      try {
        const held = await heldSpamBatch(String(row.id), Number(row.content_version || 0));
        if (held && !isSpamHold(held.verdict)) woke.push(String(row.id));
      } catch (err: any) {
        console.warn(`${LOG} 보류 감시 건너뜀(다음 주기) request=${row.id}:`, err?.message || err);
      }
    }
    if (woke.length > 0) {
      console.log(`${LOG} 보류한 검사가 굳어 바로 다시 집는다 request=${woke.join(',')}`);
      kick(woke);
    }
    return woke;
  } finally {
    _holdWakeRunning = false;
  }
}

/**
 * 검사 결과를 원장에 반영한다. 문안이 다듬어졌으면 버전을 올려 옛 승인을 무효로 만든다.
 *
 * ⛔ 소유권 토큰을 조건에 넣는다(★2026-08-23 Codex 2R high). 검사는 몇 분 걸리는 외부 호출이라, 그 사이
 *   lock 복구가 되돌리고 담당자가 문안을 고쳤을 수 있다. 조건 없이 쓰면 **담당자가 고친 문안을 옛 문안으로
 *   되덮는다.** 0행이면 이 핸들러는 남의 건을 들고 있는 것이라 아무것도 더 하지 않는다.
 *
 * @returns 갱신된 문안 버전. 소유권을 잃었으면 null.
 */
async function saveTestResult(
  row: any, content: string, rounds: number, detail: any, token: string,
): Promise<number | null> {
  const changed = content !== String(row.current_content || '');
  const r = await query(
    `UPDATE agency_send_requests
        SET current_content = $1,
            content_version = content_version + $2,
            test_round = $3, last_test_result = $4::jsonb, last_test_at = NOW(),
            revision = revision + 1, updated_at = NOW()
      WHERE id = $5::uuid AND lock_token = $6::uuid
      RETURNING content_version`,
    [content, changed ? 1 : 0, rounds, JSON.stringify(detail || {}), row.id, token],
  );
  if (r.rows.length === 0) {
    console.warn(`${LOG} 소유권을 잃어 검사 결과를 버린다 request=${row.id}`);
    return null;
  }
  return Number(r.rows[0].content_version);
}

/**
 * ★ 2026-11-24 이 문안 버전에 담당자의 「그대로 보내기」(사건 spam_override · 고른 트랜잭션에서 새 버전으로 남김)가 있는가.
 *   판정 한 곳 = 2시간 전 검사 갈래 · 승인 요청 문자 · 상세 응답(spamOverridden)이 같이 쓴다(통과한 것처럼 쓰지 않는다 · Codex 구현 1R #4).
 */
export async function isSpamOverriddenVersion(requestId: string, version: number): Promise<boolean> {
  const r = await query(
    `SELECT 1 FROM agency_send_events WHERE request_id = $1::uuid AND kind = 'spam_override' AND payload->>'version' = $2 LIMIT 1`,
    [requestId, String(version)],
  );
  return r.rows.length > 0;
}

/**
 * ★ 2026-11-24 「그대로 보내기」를 고른 버전의 2시간 전 검사가 통신사 막힘 = 당일 검사 결과를 받아들인다.
 *   소유권 토큰 조건 final_test_at · 사건 spam_override_final 을 한 트랜잭션으로(갱신 0행 · 사건 실패 = 롤백 · 적재하지 않는다 · 설계 3R #2).
 */
async function acceptOverriddenFinalBlock(requestId: string, token: string, version: number, rounds: number): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const u = await client.query(
      `UPDATE agency_send_requests SET final_test_at = NOW(), revision = revision + 1, updated_at = NOW()
        WHERE id = $1::uuid AND lock_token = $2::uuid`,
      [requestId, token],
    );
    if ((u.rowCount || 0) === 0) { await client.query('ROLLBACK'); return false; }
    await client.query(
      `INSERT INTO agency_send_events (request_id, kind, payload) VALUES ($1::uuid, 'spam_override_final', $2::jsonb)`,
      [requestId, JSON.stringify({ version, rounds })],
    );
    await client.query('COMMIT');
    return true;
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.warn(`${LOG} 그대로 보내기 당일 검사 받아들이기 실패 request=${requestId}(적재하지 않는다 · 잠금 복구가 되돌린다):`, e?.message || e);
    return false;
  } finally {
    client.release();
  }
}

/**
 * ★ 2026-12-14 C187 D4(설계서 docs/2026-12-14-c187-agency-dispatch-reject-reason-design.md §3) — 승인 · 재승인 요청 문자의 잔액 줄.
 *   선불 · 단가 있음 · 요청 건수 기준 금액(차감과 같은 식 prepaidChargeAmount) > 지금 잔액일 때만 진행 기록 한 줄 + 문자 한 줄.
 *   그 밖 · 조회 실패 = ''(승인 요청을 막지 않는다 · 실제 거절은 예약 때 D2 가 알린다).
 */
async function balanceShortLineOf(row: any): Promise<string> {
  try {
    const c = await estimatePrepaidSendCost(String(row.company_id), String(row.message_type || 'SMS'), Number(row.recipient_count || 0));
    if (!c.prepaid || c.unset || c.freeUnknown) return '';   // 무료 잔량을 못 읽음 = 비용을 모름(구현 1R #2 · 나눠 보내기는 0 으로 셈 그대로)
    const amount = prepaidChargeAmount(c.unitPrice, c.chargeCount);
    if (!(amount > c.balance)) return '';
    await logEvent(row.id, 'balance_short', { estimate: amount, balance: c.balance });
    return agencyBalanceShortLine(amount, c.balance);
  } catch (err: any) {
    console.warn(`${LOG} 잔액 줄 판정 실패 request=${row.id}(줄 없이 안내):`, err?.message || err);
    return '';
  }
}

/**
 * ★ C187 D2 — 이 승인(approved_at) 뒤 이 사유를 담당자에게 알린 적이 없는가(= 처음 알릴 거절).
 *   알린 기록 = dispatch_reject_notified 사건 하나 · 문자 큐 적재가 1건 이상 된 뒤에만 남긴다(예약 거절 갈래).
 *   시도 기록(dispatch_retry)에서 추정하지 않는다 — 설계 1R #2(사유 없는 같은 코드) · 구현 1R #1(판정 실패) · 2R #1(적재 실패)
 *   셋 다 「알리지 못한 시도가 알린 것으로 읽혀 뒤 안내를 막음」 같은 뿌리였다.
 *   재승인 = approved_at 이 새로 찍혀 다시 한 번. 판정 실패 = 이번엔 알리지 않는다(기록도 0 · 다음 시도가 다시 판정).
 */
export async function isFirstDispatchReject(row: any, reason: string): Promise<boolean> {
  try {
    const r = await query(
      `SELECT 1 FROM agency_send_events
        WHERE request_id = $1::uuid AND kind = 'dispatch_reject_notified' AND payload->>'reason' = $2
          AND created_at >= COALESCE($3::timestamptz, '-infinity'::timestamptz)
        LIMIT 1`,
      [row.id, reason, row.approved_at ?? null],
    );
    return r.rows.length === 0;
  } catch (err: any) {
    console.warn(`${LOG} 첫 거절 판정 실패 request=${row.id}(안내 생략):`, err?.message || err);
    return false;
  }
}

/** ★ C187 D1 — 승인 뒤 예약 시도 · 재검사가 남기는 결과 사건(워커가 실제로 남기는 종류 · 계약 시험이 소스와 대조) */
const DISPATCH_OUTCOME_KINDS = ['dispatch_retry', 'dispatch_error', 'dispatch_deadline_passed', 'dispatch_stuck_recovered', 'final_test_error', 'spam_check_error', 'lock_recovered'];

/**
 * ★ C187 D1 — 이 승인 뒤 마지막 시도 결과. 예약 거절(dispatch_retry)로 끝났으면 { reason: 그 사유 · 없으면 null } · 그 밖 · 시도 없음 = null.
 *   승인된 건의 만료 문자가 이것으로 사유를 고른다(옛: 늘 「발송 직전 검사에 필요한 시간이 지났습니다」).
 */
export async function lastDispatchAttemptOf(row: any): Promise<{ reason: string | null } | null> {
  const r = await query(
    `SELECT kind, payload FROM agency_send_events
      WHERE request_id = $1::uuid AND kind = ANY($2::text[])
        AND created_at >= COALESCE($3::timestamptz, '-infinity'::timestamptz)
      ORDER BY created_at DESC LIMIT 1`,
    [row.id, DISPATCH_OUTCOME_KINDS, row.approved_at ?? null],
  );
  const last = r.rows[0];
  if (!last || last.kind !== 'dispatch_retry') return null;
  const reason = typeof last.payload?.reason === 'string' && last.payload.reason ? last.payload.reason : null;
  return { reason };
}

// ────────────── A. 1차 검사 ──────────────

async function runFirstTest(onlyRequestId?: string): Promise<void> {
  // ★0826(6) `onlyRequestId` = 접수 직후 즉시 진입(triggerAgencySendFirstTest). 리드타임 하한을 40분으로
  //   내린 뒤로는 **워커 주기 5분을 기다리는 것 자체가 승인 시간을 깎는다.** 선점은 그대로 CAS라
  //   정기 tick과 겹쳐도 한쪽만 잡는다(FOR UPDATE SKIP LOCKED + lock_token).
  const params: any[] = [SPAM_CHECK_ERROR_BACKOFF_MINUTES];
  let idFilter = '';
  if (onlyRequestId) {
    params.push(onlyRequestId);
    idFilter = ` AND id = $${params.length}::uuid`;
  }
  const picked = await query(
    `UPDATE agency_send_requests
        SET status = 'testing', lock_at = NOW(), lock_token = gen_random_uuid(),
            revision = revision + 1, updated_at = NOW()
      WHERE id IN (
        SELECT id FROM agency_send_requests
         WHERE status = 'received'${idFilter}
           AND ${spamErrorBackoffSql(1)}
         ORDER BY created_at
         LIMIT ${BATCH}
         FOR UPDATE SKIP LOCKED
      )
      RETURNING *`,
    params,
  );

  for (const row of picked.rows) {
    // 선점할 때 발급한 토큰이 이 핸들러의 소유권이다. 이 값이 바뀌면 남이 이 건을 가져간 것이다.
    const token: string = row.lock_token;
    try {
      // ★ 2026-09-27 m025 — 이 행을 시작하는 지금 선점 시각을 새로 찍는다(잃었으면 건너뛴다)
      if (!(await touchTestingLock(row.id, token))) continue;
      // ★ 2026-11-24 진단 대기 이어 보기(설계서 §7 절차 2 · 3) — 대기 = 다시 보류 · 그 밖 = 진단 닫고 이어 보기
      // ★ 2026-11-26 C164 — 대기가 없으면 판에서 되찾는다(첫 판 등록 뒤 대기 저장 전에 죽은 경우) · 찾음 = 진단을 닫는 같은 저장에 찾은 글(diagFix) → 그 글로 3사 일반 검사
      let resume: SpamRoundOpts['resume'];
      // 찾은 글을 거친 접수인가(이 문안 버전) — 통과하면 승인 문자에 바꾼 곳 줄을 싣는다(뒤 주기에 다듬은 후보가 통과해도 줄 = 고객이 낸 글 ↔ 실제 승인 대상)
      let viaFix = diagFixOf(row) !== null;
      const hold = diagHoldOf(row) ?? await recoverAgencyHold(row).catch(() => null);
      if (hold) {
        const step = await stepAgencyDiag(row, hold);
        if (step.kind === 'wait') { await settleDiagHold(row, token, hold); continue; }
        const fix: DiagFix | null = step.kind === 'found' ? { version: hold.version, content: step.content, plateTestId: step.plateTestId, rounds: hold.rounds } : null;
        const released = await releaseAgencyDiag(row, token, hold, diagHoldJson(row, null, fix)).catch((e: any) => {
          console.warn(`${LOG} 진단 닫기 실패 request=${row.id}(잠금 복구가 되돌린다):`, e?.message || e);
          return false;
        });
        if (!released) continue;
        if (step.kind === 'found') await logEvent(row.id, SPAM_HINT_EVENT, { version: hold.version, parentTestId: hold.parentTestId, branch: 'found', plateTestId: step.plateTestId });
        else if (step.kind === '4c' && step.sentence) await logEvent(row.id, SPAM_HINT_EVENT, { version: hold.version, parentTestId: hold.parentTestId, branch: step.kind, sentence: step.sentence });
        // 같은 row 를 고친다(복사본 0) — 이 주기의 검사 · 보류 저장이 찾은 글을 그대로 본다(첫 보류 저장 뒤 결과 칸 = diagFix + heldCandidate · diagHold 없음)
        row.last_test_result = { ...(row.last_test_result && typeof row.last_test_result === 'object' ? row.last_test_result : {}), diagHold: undefined, ...(fix ? { diagFix: fix } : {}) };
        if (fix) viaFix = true;
        // 찾은 판의 도착은 T 의 통과가 아니다 → 찾음은 이어 보기(resume)가 아니라 찾은 글의 새 3사 검사
        else resume = { content: hold.content, rounds: hold.rounds, preferTestId: hold.parentTestId, passed: step.kind === 'pass' };
      }
      const { verdict, passed, finalContent, rounds, detail, heldContent, rejection, smsBytesOver, diagHold, firstTest } = await runSpamRound(row, 0, { diag: true, resume });
      if (diagHold) { await settleDiagHold(row, token, diagHold); continue; }
      // ★ 2026-10-24 검사 장애 = 반려가 아니다(B-0823-1 가) — 접수 상태로 돌리고 대기 뒤 다시(같은 버전 3번째 = 사람 판단)
      if (verdict === 'error') { await settleSpamCheckError(row, token, 'received', 'first', detail); continue; }
      // ★ 2026-11-06 C109 — 보낼 수 없는 글자 반려 = 사람 판단(다시 검사 0)
      if (smsBytesOver != null) { await settleSmsBytesOver(row, token, 'first', smsBytesOver); continue; }   // ★ C142 SMS 길이
      if (verdict === 'rejected') { await settleSpamRejected(row, token, 'first', rejection); continue; }
      if (isSpamHold(verdict)) { await settleSpamHold(row, token, 'received', 'first', verdict, detail, heldContent ?? null, rounds); continue; }
      // ⛔ 검사 결과부터 소유권을 확인하며 쓴다. 여기서 잃었으면 알림도 보내지 않는다 —
      //   담당자가 이미 문안을 고쳤는데 옛 문안으로 "승인해 주세요"를 보내면 그 문자가 거짓이 된다.
      const savedVersion = await saveTestResult(row, finalContent, rounds, detail, token);
      if (savedVersion === null) continue;
      const label = shortLabel(row.file_name || row.original_content);
      const whenText = formatWhen(new Date(row.requested_at));

      if (!passed) {
        // ★ 2026-11-24 통신사 막힘 = 「그대로 보낼 수 있음」 표식(보낼 글 = 담당자가 마지막으로 넣은 글 original_content · 버전 · 막힌 시각)
        //   submittedTested = 보낼 글 자체를 이 주기에 새로 검사했는가(아니면 당일 검사 끝으로 세지 않는다 · Codex 구현 1R #2)
        const submitted = String(row.original_content || '');
        const marker = spamOverrideMarker(savedVersion, submitted, firstTest);
        if (!await setStatus(row.id, 'test_failed', { ...RELEASE }, token, { spamOverridable: marker })) continue;
        await logEvent(row.id, 'test_failed', { rounds });
        // ★ 2026-11-24 M2 — 막힌 통신사 · 확정된 확인 판 결과(없으면 의심 부분) 한 줄 · 「세 차례」 낱말 0
        const sum = await agencyBlockSummary(row, lastSpamTestId(detail), blockedCarriersOf(detail));
        await notifyTestFailed(row, savedVersion, label, sum);
        continue;
      }

      // ⛔ 상태를 먼저 확정하고 그다음에 알린다(★2026-08-23 Codex 2R high).
      //   알림을 먼저 보내면, 소유권을 잃어 상태가 안 바뀐 건에도 테스트 문자와 승인 요청이 나간다.
      //
      // ★ 2026-08-23(2) 이 검사가 **발송일에 통과한 검사**면 그것이 곧 당일 검사다(Harold 지시).
      //   같은 문안을 같은 날 두 번 검사하지 않는다: 테스트폰 발송 비용이 한 번 더 나가고,
      //   통신사 결과가 흔들려 담당자가 이미 승인한 문안이 차단으로 뒤집힐 수 있다.
      //   ⛔ 이 자리는 **통과 분기 안**이다. 위 `!passed` 분기에서는 절대 찍히지 않는다 —
      //     찍히면 차단된 문안이 검사 없이 예약된다.
      //   기준은 접수일이 아니라 **통과한 시각**이다. 배치가 밀려 자정을 넘겨 통과했다면
      //   그것은 넘어간 그 날의 검사다(그 날 나가는 건이면 유효하고, 아니면 워커 B가 2시간 전에 다시 본다).
      //   비교와 저장에 **같은 한 시각**을 쓴다 — 따로 찍으면 자정 경계에서 둘이 갈린다.
      const passedAt = new Date();
      // ★ 배포 2 Codex 2R — 진단 대기 뒤 T 근거 통과(resumedFrom = diag)는 그 검사의 통과 시각이 이 시각이 아니다(자정 앞 통과 · 자정 뒤 재개) →
      //   당일 검사로 치지 않는다(final_test_at 0 · 발송일에 워커 B 가 당일 검사를 한다 · 보수 쪽)
      const sameDaySend = detail?.resumedFrom !== 'diag' && isSameKstDay(passedAt, new Date(row.requested_at));
      // ★2026-10-18 축 4 — 승인 요청 시각 = 상태를 바꾸는 바로 그 UPDATE(24시간 승인 대기의 시작 · 컬럼 전 = 쉼)
      const askStamp = (await hasApprovalRequestedColumn()) ? { approval_requested_at: passedAt } : {};
      // ★ 2026-11-27 C167-C(R113) — 고친 글로 통과 = 처음 접수한 문안(original_content)이 막힌 것 → 그 글로 승인할 길(표식) · 같은 글이면 null(지움)
      if (!await setStatus(
        row.id, 'awaiting_approval',
        sameDaySend ? { ...RELEASE, ...askStamp, final_test_at: passedAt } : { ...RELEASE, ...askStamp },
        token,
        { spamOverridable: rewriteChoiceMarker(savedVersion, String(row.original_content || ''), finalContent, firstTest) },
      )) continue;
      await logEvent(row.id, 'awaiting_approval', { rounds, sameDaySend });

      // ★ 2026-09-27 한줄로 V2 R355 — 승인 기한 판정을 테스트 문자·맞춤법 검사 **앞**으로 옮겼다. 옛: 기한이 이미 지난 건에도
      //   담당자 테스트 문자를 먼저 보내고(비용) 나서야 「시각 확인 요청」을 보냈다.
      // ★2026-08-26(6) 승인 링크를 보내기 전에 **지금 승인이 통하는지** 먼저 본다.
      //   검사가 오래 걸려 남은 시간이 적재 여유에 못 미치면 링크를 보내지 않는다 —
      //   누를 수는 있는데 서버가 거절하는 상태(0823 §12-2의 그 함정)를 만들지 않기 위해서다.
      // 판정은 만료 워커·승인 라우트가 쓰는 그 함수 하나다(갈리면 그 사이가 함정이 된다 · §12-2·§12-3)
      if (isApprovalExpired('awaiting_approval', new Date(row.requested_at), passedAt, sameDaySend ? passedAt : null)) {
        await logEvent(row.id, 'approval_window_missed', { rounds, requestedAt: row.requested_at });
        await notifyManager({
          companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
          title: '[대행발송] 시각 확인 요청',
          text: buildTooTightNotify({ label, whenText }),
        });
        continue;
      }

      // 통과한 문안을 담당자에게 **실물 그대로** 보낸다(MMS면 이미지까지).
      //   승인은 이 문자를 본 뒤에 하는 것이라, 여기서 실제와 다른 것을 보내면 승인의 의미가 없다.
      const sample = await buildSample({ ...row, current_content: finalContent });
      const images = Array.isArray(row.mms_image_paths) ? row.mms_image_paths : [];
      await sendManagerTest({
        companyId: row.company_id, requestId: row.id, createdBy: row.created_by,
        phones: managerPhonesOf(row), callback: row.callback_number,
        text: sample.text, subject: sample.subject || '[대행발송] 테스트',
        messageType: row.message_type, mmsImages: images,
      });
      // ★2026-09-25 맞춤법 검사 — 테스트 문자(실물 그대로) 뒤·승인 안내 앞. 최종 문안(다듬기 뒤)을 본다.
      //   ⛔ 자동 교정 0 · 흐름을 막지 않는다(실패·20초 초과·컬럼 없음 = 0곳으로 그대로 진행 · 설계 불변 1·4).
      await runAgencySpellAfterTest({
        requestId: row.id, companyId: row.company_id, userId: row.created_by,
        content: finalContent, messageType: row.message_type, version: savedVersion, logEvent,
      });
      // ★2026-08-25 링크 승인: 담당자마다 자기 번호에 묶인 승인 주소를 받는다(agency-send-link CT).
      //   주소는 통지 직전의 신선한 문안 버전으로 서명한다(이 tick의 다듬기로 버전이 올라 있을 수 있다)
      // ★2026-08-26(4) 주소는 단축으로 싣고(실패 시 원본 폴백), 요청 건수를 함께 안내한다(Harold)
      // ★2026-08-26(6) 시각이 자동 조정된 건은 문안이 갈린다(원본 시각을 함께 알린다)
      // ★ 2026-11-26 C164 §9-2 — 서명 버전 = 테스트 문자 · 바꾼 곳 줄이 보여 준 글의 버전(savedVersion) · 보내는 곳 · 시각만 신선한 값.
      //   그 사이 문안이 바뀌었으면 이 링크는 승인 라우트의 버전 대조가 거절하고, 고친 글은 자기 주기에서 새 승인 문자를 받는다(옛 글 문자 + 새 버전 링크 0)
      const linkRow = { ...((await freshLinkFields(row.id)) || row), content_version: savedVersion };
      // ★2026-09-25 맞춤법 건수는 **안내 직전 최신 저장값**에서 센다 — 그 사이 문안이 바뀌면 0(옛 건수를 새 버전 안내에 싣지 않는다)
      const spellCount = await readAgencySpellCount(row.id);
      const count = Number(row.recipient_count || 0);
      const originalWhenText = row.requested_at_original
        ? formatWhen(new Date(row.requested_at_original))
        : undefined;
      const charLines = await readAgencyCharLines(row.id);
      // ★ 2026-11-13 C130 — 판정 글 = 이 자리 테스트 문자를 만든 finalContent(설계서 §4① A7)
      const optOutLine = agencyOptOutSmsLine({ content: finalContent, isAd: agencyAdTextApplies({ isAd: row.is_ad, adText: row.ad_text }) });
      // ★ 2026-11-25 채우지 않은 자리 한 줄(판정 글 = 테스트 문자를 만든 그 글 · 설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md §5-4)
      const blankLine = agencyBlankApprovalLine(findAgencyBlanks(finalContent));
      // ★ 1126 C164 — 찾은 글을 거친 접수 = 바꾼 곳 줄(고객이 낸 글 ↔ 통과해 저장한 글 · 승인 = 이 바꿈에 대한 동의) · 진행 기록
      const fixLines = viaFix ? agencyFixLines(String(row.original_content || ''), finalContent) : [];
      if (fixLines.length > 0) await logEvent(row.id, 'spam_fixed', { version: savedVersion, rounds });
      // ★ 2026-11-27 C167-C — 무엇이 막혔는지 · 처음 문안 그대로 승인할 수 있는지 = 지금 행으로 같은 판정(spamOverrideOf · 화면 · 링크와 한 벌)
      const rewrite = await rewriteNoticeOf(row.id);
      const balanceLine = await balanceShortLineOf(row);   // ★ 2026-12-14 C187 D4 요청 건수 기준 비용 > 잔액 = 한 줄
      const overlapLine = await agencyOverlapNoticeLine(row);   // ★ 2026-12-16 C191 같은 날 겹치는 접수 한 줄
      await notifyManager({
        companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(linkRow),
        title: '[대행발송] 승인 요청',
        text: buildPassedNotify({ label, whenText, count, originalWhenText, spellCount, charLines, optOutLine, blankLine, fixLines, rewrite, balanceLine, overlapLine }),
        perPhoneTexts: await buildApproveTexts(managerPhonesOf(linkRow), (approveUrl) =>
          buildPassedNotify({ label, whenText, count, originalWhenText, approveUrl, spellCount, charLines, optOutLine, blankLine, fixLines, rewrite, balanceLine, overlapLine }),
          row.company_id, row.id, linkRow, row.created_by ?? null),
      });
      console.log(`${LOG} 1차 검사 통과 request=${row.id} rounds=${rounds}`);
    } catch (err: any) {
      console.error(`${LOG} 1차 검사 실패 request=${row.id}:`, err);
      // ★2026-09-13(3) ⓕ 되돌리기가 실제로 된 때만 "다시 시도합니다"를 남긴다(소유권을 잃었으면 가져간 쪽이 자기 기록을 남긴다)
      const reverted = await setStatus(row.id, 'received', { ...RELEASE }, token).catch(() => false);
      if (reverted) await logEvent(row.id, 'first_test_error', { error: String(err?.message || '') });
    }
  }
}

// ────────────── B. 당일 재검사 + 큐 적재 ──────────────

async function runFinalTest(onlyRequestId?: string): Promise<void> {
  // ⛔ 하한을 SQL에 넣는다(★2026-08-23 Codex high). 만료 대상(남은 시간 <= 여유)까지 후보에 담고
  //   LIMIT을 먼저 적용하면, 그런 행 다섯 개가 방금 재승인된 건을 가려 그 tick을 통째로 건너뛴다.
  const params: any[] = [QUEUE_MARGIN_MINUTES, DISPATCH_RETRY_BACKOFF_MINUTES, SPAM_CHECK_ERROR_BACKOFF_MINUTES];
  let idFilter = '';
  if (onlyRequestId) {
    params.push(onlyRequestId);
    idFilter = ` AND id = $${params.length}::uuid`;
  }
  // ★ 2026-09-27 한줄로 V2 m020 — 배관이 방금(DISPATCH_RETRY_BACKOFF_MINUTES 안) 거절해 되돌린 건은 그 사이 다시 집지 않는다.
  //   옛: 잔액 부족 등으로 거절되면 만료까지 매 주기 명단 전체를 staging에 다시 쓰고 지웠다. 만료 판정은 이 필터와 무관하게 돈다.
  const candidates = await query(
    `SELECT * FROM agency_send_requests
      WHERE status = 'approved'
        AND requested_at > NOW() + ($1::int * INTERVAL '1 minute')
        AND requested_at <= NOW() + INTERVAL '2 hours'${idFilter}
        AND NOT EXISTS (SELECT 1 FROM agency_send_events e WHERE e.request_id = agency_send_requests.id AND e.kind = 'dispatch_retry' AND e.created_at > NOW() - ($2::int * INTERVAL '1 minute'))
        AND ${spamErrorBackoffSql(3)}
      ORDER BY requested_at
      LIMIT ${BATCH}`,
    params,
  );

  const now = new Date();
  for (const row of candidates.rows) {
    // ★2026-09-13(3) 행 격리: 한 행의 선점 UPDATE 등이 던져도 같은 tick의 다음 행과 뒤 단계는 돈다.
    //   ⛔ catch에서 상태를 되돌리지 않는다(선점이 커밋됐으면 lock 복구가 맡는다 · 되돌리면 실패 건이 매 tick 독점한다).
    try {
      await finalTestRow(row, now);
    } catch (err: any) {
      console.error(`${LOG} 당일 재검사 행 처리 실패 request=${row.id}:`, err?.message || err);
    }
  }
}

/**
 * ★ 2026-11-21 C150(Codex 구현 1R #1) — 발송 직전 단계 선점(적재 · 당일 재검사 두 갈래 공용).
 *   $2 = 후보를 읽을 때의 revision — 읽은 뒤 바뀐 행(보류 감시 · 회복 깨우기가 그 사이 장애 마감으로 승인 상태에 돌려놓음 · 담당자 수정)을
 *   옛 값으로 다시 잡지 않는다. 옛: 상태만 견줘, 고르기 SQL 의 장애 대기 조각을 지난 뒤 바뀐 행을 다시 잡아 15분 대기 없이 새 검사를 걸 수 있었다.
 */
export const FINAL_STAGE_CLAIM_SQL = `UPDATE agency_send_requests
          SET status = 'final_testing', lock_at = NOW(), lock_token = gen_random_uuid(),
              revision = revision + 1, updated_at = NOW()
        WHERE id = $1::uuid AND status = 'approved' AND revision = $2::int RETURNING *`;

/** 당일 재검사 한 행(★2026-09-13(3) 행 격리를 위해 runFinalTest 루프 본문을 그대로 옮겼다 · continue → return) */
async function finalTestRow(row: any, now: Date): Promise<void> {
  const requestedAt = new Date(row.requested_at);
  const finalTestedAt = row.final_test_at ? new Date(row.final_test_at) : null;

  // ① 당일 검사를 이미 통과한 문안이다. 다시 검사하지 않고 예약만 만든다.
  //   두 갈래가 여기로 온다: 재승인 건 · **접수한 그날 나가는 건**(★2026-08-23(2) 워커 A가 통과 때 찍는다).
  //   ⛔ 여기서 또 검사하면 승인받은 문안이 통신사 결과에 따라 다시 뒤집히고, 남은 시간도 사라진다.
  if (isQueueDue('approved', requestedAt, now, finalTestedAt)) {
    const locked = await query(FINAL_STAGE_CLAIM_SQL, [row.id, Number(row.revision)]);
    if (locked.rows.length === 0) return;
    const ready = locked.rows[0];
    try {
      await dispatchToPipeline(ready, String(ready.current_content || ''), ready.lock_token);
    } catch (err: any) {
      console.error(`${LOG} 당일 검사 통과 건 예약 실패 request=${ready.id}:`, err);
      // ★2026-09-13(3) 살아 있는 캠페인이 이미 있으면 approved로 되돌리지 않는다(revertAfterDispatchError 주석)
      const reverted = await revertAfterDispatchError(ready.id, ready.company_id, ready.lock_token).catch(() => null);
      if (reverted?.to === 'queued') {
        await logEvent(ready.id, 'dispatch_recovered', { campaignId: reverted.campaignId, code: 'DISPATCH_EXCEPTION' });
      } else if (reverted) {
        await logEvent(ready.id, 'dispatch_error', { error: String(err?.message || '') });
      }
    }
    return;
  }

  if (!isFinalTestDue('approved', requestedAt, now, finalTestedAt)) return;

  const locked = await query(FINAL_STAGE_CLAIM_SQL, [row.id, Number(row.revision)]);
  if (locked.rows.length === 0) return; // 다른 tick이 먼저 잡았다 · 후보를 읽은 뒤 바뀌었다(다음 주기가 새로 읽는다)
  const target = locked.rows[0];
  const token: string = target.lock_token;
  const label = shortLabel(target.file_name || target.original_content);

  try {
    // ★ 2026-11-24 이 문안 버전에 담당자의 「그대로 보내기」가 있으면 다듬기 없이 한 차례만 본다(설계서 docs/2026-11-24-agency-spam-override-design.md §3 2시간 전 재검사)
    const overridden = await isSpamOverriddenVersion(target.id, Number(target.content_version));
    const { verdict, passed, finalContent, rounds, detail, heldContent, rejection, smsBytesOver, firstTest } = await runSpamRound(target, overridden ? MAX_TEST_ROUNDS - 1 : 0);
    // ★ 2026-10-24 검사 장애 = 반려가 아니다(B-0823-1 가) — 승인 상태로 돌리고 대기 뒤 다시(시각이 지나면 만료 단계가 맡는다 · 같은 버전 3번째 = 사람 판단)
    if (verdict === 'error') { await settleSpamCheckError(target, token, 'approved', 'final', detail); return; }
    // ★ 2026-11-06 C109 — 보낼 수 없는 글자 반려 = 예약하지 않는다 · 사람 판단(다시 검사 0)
    if (smsBytesOver != null) { await settleSmsBytesOver(target, token, 'final', smsBytesOver); return; }   // ★ C142 SMS 길이
    if (verdict === 'rejected') { await settleSpamRejected(target, token, 'final', rejection); return; }
    if (isSpamHold(verdict)) { await settleSpamHold(target, token, 'approved', 'final', verdict, detail, heldContent ?? null, rounds); return; }
    const version = await saveTestResult(target, finalContent, rounds, detail, token);
    if (version === null) return; // 소유권을 잃었다. 알림도 보내지 않는다
    // 통과한 문안에는 "오늘 검사를 지났다"는 표시를 남긴다. 재승인 뒤 재검사를 건너뛰는 근거이자,
    // 문안·시각이 바뀌면 라우트가 이 값을 지워 다시 검사하게 만드는 스위치다.
    if (passed) {
      await query(
        `UPDATE agency_send_requests
            SET final_test_at = NOW(), revision = revision + 1, updated_at = NOW()
          WHERE id = $1::uuid AND lock_token = $2::uuid`,
        [target.id, token],
      );
    }

    if (passed && finalContent === String(target.current_content || '')) {
      // 문안이 그대로 통과 = 담당자가 승인한 그 문안이다. 바로 예약으로 간다
      await dispatchToPipeline(target, finalContent, token);
      return;
    }

    if (passed) {
      // 다듬어서 통과했다 = 담당자가 못 본 문장이다. 재승인을 받는다(불변 7)
      // ★ 2026-11-27 C167-C(R113) — 승인했던 글(target.current_content = 재검사를 시작한 글)이 막혀 고친 글로 통과 → 그 글로 승인할 길(표식)
      if (!await setStatus(target.id, 'reapproval', {
        ...RELEASE,
        approved_at: null,
        approved_by: null,
        approval_version: null,
        reapproval_count: Number(target.reapproval_count || 0) + 1,
        ...((await hasApprovalRequestedColumn()) ? { approval_requested_at: new Date() } : {}),   // ★2026-10-18 축 4
      }, token, { spamOverridable: rewriteChoiceMarker(version, String(target.current_content || ''), finalContent, firstTest) })) return;
      await logEvent(target.id, 'reapproval', { rounds, version });

      await notifyManager({
        companyId: target.company_id, requestId: target.id, phones: managerPhonesOf(target),
        title: '[대행발송] 예약 취소 안내',
        text: buildFinalBlockedNotify({ label }),
      });
      if (await reapprovalWindowMissed(target, label)) return;   // ★ 1019 보낼 시각 15분 전 = 승인 못 하는 재승인 문자 0
      const sample = await buildSample({ ...target, current_content: finalContent });
      const images = Array.isArray(target.mms_image_paths) ? target.mms_image_paths : [];
      await sendManagerTest({
        companyId: target.company_id, requestId: target.id, createdBy: target.created_by,
        phones: managerPhonesOf(target), callback: target.callback_number,
        text: sample.text, subject: sample.subject || '[대행발송] 수정 문안',
        messageType: target.message_type, mmsImages: images,
      });
      // ★2026-08-25 링크 승인: 재승인은 다듬어진 새 문안 버전으로 서명한 새 주소가 나간다(옛 링크는 버전 불일치로 죽는다)
      // ★2026-08-26(4) 단축 주소 + 요청 건수 동반
      const reappRow = (await freshLinkFields(target.id)) || target;
      const reappCount = Number(target.recipient_count || 0);
      // ★ 2026-11-13 C130 — 판정 글 = 1020 테스트 문자를 만든 finalContent(설계서 §4① A8 · Codex 설계 1R #4)
      const reappOptOut = agencyOptOutSmsLine({ content: finalContent, isAd: agencyAdTextApplies({ isAd: target.is_ad, adText: target.ad_text }) });
      const reappRewrite = await rewriteNoticeOf(target.id);   // ★ 2026-11-27 C167-C 무엇이 막혔는지 · 그대로 승인 길(화면 · 링크와 같은 판정)
      const reappBalance = await balanceShortLineOf(target);   // ★ 2026-12-14 C187 D4
      const reappOverlap = await agencyOverlapNoticeLine(target);   // ★ 2026-12-16 C191
      await notifyManager({
        companyId: target.company_id, requestId: target.id, phones: managerPhonesOf(reappRow),
        title: '[대행발송] 재승인 요청',
        text: buildReapprovalNotify({ label, whenText: formatWhen(new Date(target.requested_at)), count: reappCount, optOutLine: reappOptOut, rewrite: reappRewrite, balanceLine: reappBalance, overlapLine: reappOverlap }),
        perPhoneTexts: await buildApproveTexts(managerPhonesOf(reappRow), (approveUrl) =>
          buildReapprovalNotify({ label, whenText: formatWhen(new Date(reappRow.requested_at)), count: reappCount, approveUrl, optOutLine: reappOptOut, rewrite: reappRewrite, balanceLine: reappBalance, overlapLine: reappOverlap }),
          target.company_id, target.id, reappRow, target.created_by ?? null),
      });
      return;
    }

    // ★ 2026-11-24 담당자가 「그대로 보내기」를 고른 버전 = 통신사 막힘이어도 진행한다.
    //   「당일 검사 끝」(final_test_at · 당일 검사 결과를 받아들임)과 사건을 한 트랜잭션으로 남긴 뒤 적재한다(갱신 0행 · 사건 실패 = 적재 0 · 설계 3R #2).
    //   적재가 일시 실패해 approved 로 돌아가도 다음 주기는 isQueueDue 갈래로 적재만 다시 한다(재검사 반복 0 · 설계 1R #4).
    if (overridden) {
      const accepted = await acceptOverriddenFinalBlock(target.id, token, Number(target.content_version), rounds);
      // 못 남겼으면 적재하지 않고 승인 상태로 돌린다(다음 주기가 다시 본다 · 소유권을 잃었으면 이 줄도 0행 ·
      //   예외는 삼키지 않고 바깥 catch 의 revertAfterDispatchError 로 = 되돌리기 한 곳 · 불변식 agency-worker-residuals)
      if (!accepted) { await setStatus(target.id, 'approved', { ...RELEASE }, token); return; }
      await dispatchToPipeline(target, String(target.current_content || ''), token);
      return;
    }

    // 세 번 다 걸렸다. 나가지 않는다
    // ★ 2026-11-24 표식 = 보낼 글은 재검사를 시작한 글(담당자가 승인했던 글) · 버전 = 결과 저장 뒤 버전
    const finalSubmitted = String(target.current_content || '');
    const finalMarker = spamOverrideMarker(version, finalSubmitted, firstTest);
    if (!await setStatus(target.id, 'test_failed', { ...RELEASE }, token, { spamOverridable: finalMarker })) return;
    await logEvent(target.id, 'final_test_failed', { rounds });
    await notifyManager({
      companyId: target.company_id, requestId: target.id, phones: managerPhonesOf(target),
      title: '[대행발송] 예약 취소 안내',
      text: buildFinalBlockedNotify({ label }),
    });
    const sumB = await agencyBlockSummary(target, lastSpamTestId(detail), blockedCarriersOf(detail));   // ★ 2026-11-24 M2
    await notifyTestFailed(target, version, label, sumB);   // ★ 2026-11-27 C167-C 담당자 주소(그대로 승인 · 시각 바꾸기)
  } catch (err: any) {
    console.error(`${LOG} 당일 재검사 실패 request=${target.id}:`, err);
    // 되돌려 둔다. 다음 tick이 다시 잡거나, 시각이 지나면 만료 단계가 맡는다
    // ★2026-09-13(3) 예약 도중 예외였고 살아 있는 캠페인이 이미 있으면 approved로 되돌리지 않는다(revertAfterDispatchError 주석)
    const reverted = await revertAfterDispatchError(target.id, target.company_id, token).catch(() => null);
    if (reverted?.to === 'queued') {
      await logEvent(target.id, 'dispatch_recovered', { campaignId: reverted.campaignId, code: 'DISPATCH_EXCEPTION' });
    } else if (reverted) {
      await logEvent(target.id, 'final_test_error', { error: String(err?.message || '') });
    }
  }
}

/**
 * 예약을 만든다. **이 축에서 발송을 만드는 유일한 자리다.**
 *
 * 직접 큐에 넣지 않고 직접발송 배관에 넘긴다: `campaign_send_staging` 적재 → `createDirectSendCampaign`.
 * 그 뒤의 수신거부 제외·중복 제거·선불 차감·큐 적재·미적재분 환불·적재 중 취소 감지는 그쪽이 소유한다.
 *
 * ⛔ `send_type`을 지정하지 않는다 — 배관 기본값 `'direct'`로 적재되어 결과 동기화·실패 환불·후불 청구가
 *   **기존 경로 그대로** 돈다. 새 값을 만들면 그 축들을 건드려야 하고, 건드릴 이유가 없다.
 * ⛔ `campaign_id`가 이미 있으면 다시 만들지 않는다. 재시도가 캠페인과 큐를 한 벌 더 만들던 자리다(§12-1).
 */
async function dispatchToPipeline(row: any, content: string, token: string): Promise<void> {
  const label = shortLabel(row.file_name || row.original_content, 40);
  const notifyFailed = async (kind: string, payload: Record<string, any>) => {
    await logEvent(row.id, kind, payload);
    await notifyManager({
      companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
      title: '[대행발송] 확인 요청',
      text: buildQueueFailedNotify({ label }),
    });
  };

  // **이번 시도의 식별자.** 캠페인이 이 값을 `staging_id`로 들고 있어, 크래시 뒤 재시도가 같은 시도를
  //   두 번 만들지 않는다. 접수 id를 그대로 쓰면 실패한 시도와 새 시도를 가를 수 없어, 한 번 실패한 건이
  //   재예약해도 옛 캠페인에 영원히 막힌다. 문안·시각을 고치면 라우트가 이 값을 지운다.
  // ⛔ lease를 조건에 넣는다 — 이 사이 lock 복구가 되돌렸으면 여기서 멈춘다.
  const keyed = await query(
    `UPDATE agency_send_requests
        SET dispatch_key = COALESCE(dispatch_key, gen_random_uuid()),
            revision = revision + 1, updated_at = NOW()
      WHERE id = $1::uuid AND lock_token = $2::uuid
      RETURNING dispatch_key`,
    [row.id, token],
  );
  if (keyed.rows.length === 0) {
    console.warn(`${LOG} 소유권을 잃어 예약을 중단한다 request=${row.id}`);
    return;
  }
  const stagingId = keyed.rows[0].dispatch_key;

  // ★2026-09-13(3) lock 복구가 이 접수의 상태를 바꾸는 중이면 **끝날 때까지 기다린다**(복구 표시 · 연결과 슬롯을 쥐지 않는다).
  //   복구는 "진행 중 확인 → UPDATE"를 표시로 감싼다. 시도가 그 사이에 진행 중 표시를 켜면 복구가 못 보고 되돌리는 틈이 생긴다.
  //   ⛔ 기다림이 끝난 뒤 진행 중 표시를 켜기까지 다른 대기를 두지 않는다(아래 ATTEMPT_BUSY 분기는 돌아가기만 한다).
  //   기다리는 사이 복구가 되돌렸다면 슬롯을 받은 뒤 소유권 확인이 멈춘다.
  while (recoveringRequests.has(String(row.id))) {
    await recoveringRequests.get(String(row.id));
  }

  // ⛔ 같은 시도 키의 "조회 → 적재 → 캠페인 생성"을 한 줄로 세운다(★2026-09-13 Codex 적대 high).
  //   위 소유권 확인은 그 순간만 본다. 그 뒤 적재가 lock 만료(LOCK_STALE_MINUTES)를 넘기면 복구가 건을 되돌리고,
  //   다음 tick이 같은 시도 키로 들어와 **앞 실행이 만든 캠페인이 읽고 있는 staging을 지우고 다시 쓸 수 있었다**.
  //   세션 advisory lock은 연결이 끊기면(프로세스 사망 포함) 저절로 풀린다. 못 잡으면 이번 tick은 넘긴다.
  //   ⛔ 잠금 연결을 동시에 쥐는 수를 제한한다(★2026-09-13 Codex 2R high). 잠금 연결을 쥔 채 본문이 **같은 풀**에서
  //   연결을 더 받으므로, 승인 직후 예약이 한꺼번에 몰리면 잠금 연결이 풀(API와 공유)을 다 쥐고 서로 기다린다.
  //   상한을 넘으면 연결을 쥐지 않은 채 슬롯을 기다린다(아래 `acquireDispatchSlot`).
  //   ⛔ 같은 프로세스 안에서 같은 시도 키가 이미 돌고 있으면 DB 잠금까지 가지 않는다(★2026-09-13 적대검토 2R).
  //   잠금 연결이 끊기면 DB 잠금은 풀리지만 앞 실행은 계속 돈다. 이 집합이 그 창을 막는다(운영은 단일 fork 프로세스).
  if (inFlightAttempts.has(stagingId)) {
    console.warn(`${LOG} 같은 시도가 이 프로세스에서 진행 중이라 이번 tick은 넘긴다 request=${row.id}`);
    if (await setStatus(row.id, 'approved', { ...RELEASE }, token)) {
      await logEvent(row.id, 'dispatch_retry', { code: 'ATTEMPT_BUSY' });
    }
    return;
  }
  inFlightAttempts.add(stagingId);
  markRequestInFlight(String(row.id));
  let slotHeld = false;
  try {
    // ★2026-09-13 Codex 3R high: 상한에 걸려도 **넘기지 않고 기다린다**. 넘기면 다음 tick까지 5분이 비어,
    //   재승인 직후 트리거처럼 적재 마감이 임박한 건이 그 사이 마감을 지나 발송되지 않는다.
    //   기다리는 동안 DB 연결은 쥐지 않는다(슬롯은 프로세스 안 대기열이다).
    // ⛔ 대기 시간 상한은 두지 않는다(★2026-09-13 등재분 ⑦). 기다리는 동안 연결을 쥐지 않고, 소유권은 바로 아래에서,
    //   예약 시각은 캠페인을 만드는 자리(`dispatchAttempt`)에서 다시 보므로 오래 기다려도 늦게 나가는 길이 없다.
    await acquireDispatchSlot();
    slotHeld = true;
    // ⛔ 슬롯은 시도와 잠금 연결이 **끝난 뒤에만** 돌려준다(아래 finally · ★2026-09-13(3) Codex 적대 1R high).
    //   멈춘 시도의 슬롯을 시간으로 먼저 돌려주면 잠금 연결은 그대로 남은 채 새 시도가 연결을 더 쥐어 공유 풀(API와 같다)이 고갈된다.
    //   멈춘 시도는 lock 복구가 인수하고 재시작 경보를 보낸다(alertStuckAttempt). 재시작 전까지 그 슬롯은 비지 않는다.
    // 기다리는 사이 lock 복구가 건을 되돌렸을 수 있다. 소유권을 다시 확인하고 잃었으면 멈춘다.
    const stillOwned = await query(
      `SELECT 1 FROM agency_send_requests WHERE id = $1::uuid AND lock_token = $2::uuid`,
      [row.id, token],
    );
    if (stillOwned.rows.length === 0) {
      console.warn(`${LOG} 슬롯을 기다리는 사이 소유권을 잃어 예약을 중단한다 request=${row.id}`);
      return;
    }
    const lockKey = `${ATTEMPT_LOCK_PREFIX}${stagingId}`;
    const lockClient = await pool.connect();
    let held = false;
    let unlockFailed = false;
    // ⛔ 풀에서 꺼낸 연결에는 오류 수신자가 없다(적대검토 2R). 쥐고 있는 동안 연결이 끊기면 'error'가 수신자 없이 발생해
    //   프로세스 전체가 내려간다. 받아서 기록하고, 그 연결은 풀로 돌려보내지 않는다.
    const onLockClientError = (e: Error) => {
      unlockFailed = true;
      console.error(`${LOG} 시도 키 잠금 연결 오류(연결 폐기) request=${row.id}:`, e?.message);
    };
    lockClient.on('error', onLockClientError);
    try {
      const got = await lockClient.query(`SELECT pg_try_advisory_lock(hashtext($1::text)) AS ok`, [lockKey]);
      held = got.rows[0]?.ok === true;
      if (!held) {
        console.warn(`${LOG} 같은 시도가 아직 진행 중이라 이번 tick은 넘긴다 request=${row.id}`);
        if (await setStatus(row.id, 'approved', { ...RELEASE }, token)) {
          await logEvent(row.id, 'dispatch_retry', { code: 'ATTEMPT_BUSY' });
        }
        return;
      }
      // ★ C113 D10 · 구현 1R #5 — 관문 길 예약 소유 = 시도 본문의 모든 출구(던짐 포함)를 이 finally 가 끝정리 · 소유를 잃은 출구 · 넘긴 뒤 = 해제 0
      const adHold = new AdHold(row.company_id);
      try {
        await dispatchAttempt(row, content, token, stagingId, label, notifyFailed, adHold);
      } finally {
        if (adHold.holding) await adHold.settle();
      }
    } finally {
      if (held) {
        await lockClient.query(`SELECT pg_advisory_unlock(hashtext($1::text))`, [lockKey]).catch(() => { unlockFailed = true; });
      }
      lockClient.removeListener('error', onLockClientError);
      // 풀기에 실패한 연결은 풀로 돌려보내지 않는다. 잠금을 쥔 채 재사용되면 그 시도 키가 계속 막힌다
      lockClient.release(unlockFailed ? true : undefined);
    }
  } finally {
    if (slotHeld) releaseDispatchSlot();
    inFlightAttempts.delete(stagingId);
    unmarkRequestInFlight(String(row.id));
  }
}

/** 이 프로세스에서 지금 돌고 있는 시도 키(dispatch_key) */
const inFlightAttempts = new Set<string>();

/**
 * 이 프로세스에서 지금 시도가 돌고 있는 **접수 id**와 그 수(★2026-09-13(2) · Codex 5R medium).
 * lock 복구가 살아 있는 시도를 알아보는 신호다(`setStatus` `onlyIfAttemptIdle`). 시도 키(`dispatch_key`)는 시도 중에 새로 찍히므로,
 * 복구가 먼저 읽어 둔 키로는 판단할 수 없다 → 바뀌지 않는 접수 id로 센다.
 * 한 접수에 시도가 겹칠 수 있어(잠금 연결이 끊긴 옛 실행 등) 집합이 아니라 수로 센다.
 * ⛔ 수용 위험: 시도 안의 await가 끝나지 않고 멈추면 프로세스 재시작 전까지 그 접수는 복구되지 않는다
 *   (final_testing에 머묾 · 만료 안내 없음 · 풀에 쿼리 제한 시간이 없다 = FEATURE-AGENCY-SEND 불변 26).
 */
const inFlightRequests = new Map<string, number>();

function markRequestInFlight(requestId: string): void {
  inFlightRequests.set(requestId, (inFlightRequests.get(requestId) || 0) + 1);
}

function unmarkRequestInFlight(requestId: string): void {
  const n = (inFlightRequests.get(requestId) || 0) - 1;
  if (n > 0) inFlightRequests.set(requestId, n);
  else inFlightRequests.delete(requestId);
}

export function isRequestInFlight(requestId: string): boolean {
  return (inFlightRequests.get(requestId) || 0) > 0;
}

/**
 * lock 복구가 이 접수의 상태를 바꾸는 중(진행 중 확인 → UPDATE 끝)인 표시(★2026-09-13(3)).
 * 시도는 진행 중 표시를 켜기 전에 이 표시가 풀리기를 기다린다(dispatchToPipeline). 값 = 풀릴 때 끝나는 약속.
 */
const recoveringRequests = new Map<string, Promise<void>>();

function beginRecovery(requestId: string): () => void {
  let done!: () => void;
  recoveringRequests.set(requestId, new Promise<void>((resolve) => { done = resolve; }));
  return () => {
    recoveringRequests.delete(requestId);
    done();
  };
}

/**
 * 예약 도중 예외 뒤 되돌리기(★2026-09-13(3) · 두 벌 발송 적대검토의 범위 밖 발견).
 * 캠페인을 만든 뒤 상태 기록이 예외로 끝나면 종전에는 approved로 되돌렸다. 적재 여유 10분 안이면 같은 tick의 만료가
 * 그 건을 expired로 바꾸고 대조가 **살아 있는 예약을 회수**해 제시간 발송이 사라졌다.
 * → 이 시도 키로 살아 있는 캠페인이 있으면 예약 완료로 맞추고, 없을 때만 approved로 되돌린다.
 * @returns 바꾼 상태. 소유권을 잃었으면 null(가져간 쪽이 자기 기록을 남긴다)
 */
async function revertAfterDispatchError(
  requestId: string, companyId: string, token: string,
): Promise<{ to: 'queued' | 'approved'; campaignId?: string } | null> {
  const k = await query(
    `SELECT dispatch_key FROM agency_send_requests WHERE id = $1::uuid AND lock_token = $2::uuid`,
    [requestId, token],
  );
  if (k.rows.length === 0) return null;
  const found = await inspectAttemptCampaign(companyId, k.rows[0].dispatch_key);
  if (found.id && found.kind === 'live') {
    const ok = await setStatus(requestId, 'queued', { ...RELEASE, campaign_id: found.id, queued_at: new Date() }, token);
    return ok ? { to: 'queued', campaignId: found.id } : null;
  }
  const ok = await setStatus(requestId, 'approved', { ...RELEASE }, token);
  return ok ? { to: 'approved' } : null;
}

/**
 * 문안 수정·시각 변경이 이 접수를 바꾸면 안 되는가(★2026-09-13(3) 대행 ⓔ). **막아야 하면 true.**
 * 두 라우트는 `dispatch_key`를 비워 새 시도로 만든다. 옛 시도 키의 캠페인이 있거나(원장 `campaign_id` 캐시가 비어 있어도)
 * 그 시도가 아직 돌고 있는데 비우면, 대조가 옛 캠페인을 못 찾아 새 시도와 **두 벌 발송**이 된다.
 * ⛔ 캠페인은 나갔든 멈췄든 막는다(멈춘 캠페인도 일부는 나갔을 수 있다 · `rejectAlreadyDispatched`와 같은 선).
 * ⛔ 진행 중 시도는 캠페인 조회 **뒤에** 동기로 본다(조회를 기다리는 사이 생긴 시도까지). 부르는 쪽은 이 판정과 UPDATE 사이에
 *   다른 대기를 두지 않고, UPDATE 조건에 `attemptIdleSql`을 함께 건다(다른 연결이 쥔 시도 키 잠금).
 */
export async function attemptBlocksChange(
  companyId: string, requestId: string, dispatchKey: string | null,
  /** ★2026-10-18 트랜잭션 안에서 부를 때 그 연결(없으면 풀) */
  q: (text: string, params?: any[]) => Promise<any> = query,
): Promise<'campaign' | 'in_flight' | null> {
  // ★2026-09-13(3) 막는 이유를 돌려준다(두 벌 발송 적대검토 1R): 캠페인이 있으면 새로 접수 안내, 진행 중이면 처리 중 안내.
  //   진행 중 시도는 실패 안내를 보내는 몇 초 동안에도 켜져 있어 "새로 접수하라"는 문구가 사실과 달랐다.
  const found = await inspectAttemptCampaign(companyId, dispatchKey, q);
  if (found.id) return 'campaign';
  return isRequestInFlight(String(requestId)) ? 'in_flight' : null;
}

/**
 * 시도 키 잠금 연결을 동시에 쥘 수 있는 수. 잠금 1개 + 본문이 쓰는 연결 1개 = 예약 하나당 최대 2개라
 * 3이면 풀(`DB_POOL_MAX` 기본 20) 중 최대 6개로 끝난다. 대행발송 예약은 tick 안에서 순서대로 돌고
 * 동시 실행은 승인 직후 트리거가 겹칠 때뿐이라 이 상한에 걸리는 일은 드물다.
 */
const MAX_DISPATCH_LOCK_HOLDERS = 3;
let dispatchLockHolders = 0;
/** 슬롯을 기다리는 예약들(도착 순서). 반납하는 쪽이 카운터를 내리지 않고 다음 대기자에게 슬롯을 그대로 넘긴다 */
const dispatchSlotWaiters: Array<() => void> = [];

async function acquireDispatchSlot(): Promise<void> {
  if (dispatchLockHolders < MAX_DISPATCH_LOCK_HOLDERS) {
    dispatchLockHolders++;
    return;
  }
  await new Promise<void>((resolve) => dispatchSlotWaiters.push(resolve));
}

function releaseDispatchSlot(): void {
  const next = dispatchSlotWaiters.shift();
  if (next) next();
  else dispatchLockHolders--;
}

/** 시도 키 잠금을 쥔 채로만 부른다(`dispatchToPipeline`). 본문은 종전 `dispatchToPipeline` 뒷부분 그대로다 */
async function dispatchAttempt(
  row: any, content: string, token: string, stagingId: string, label: string,
  notifyFailed: (kind: string, payload: Record<string, any>) => Promise<void>,
  adHold: AdHold,
): Promise<void> {
  // ⛔ 멱등 — 앞선 시도가 예약을 만들어 두고 원장에 적기 전에 죽었을 수 있다.
  //   그때 그냥 다시 만들면 같은 발송이 두 벌 나간다. **캠페인을 만들기 전에** 이번 시도 키로 먼저 찾는다.
  //   근거는 시도 키 하나다(원장의 `campaign_id`는 나중에 적히므로 근거가 못 된다).
  const prior = await inspectAttemptCampaign(row.company_id, stagingId);
  if (prior.id) {
    // 차감 도중 멈춰 중화된 캠페인은 더 나가지 않는다. 다시 만들지도 않는다.
    // ⛔ 일부는 이미 나갔을 수 있으므로 `campaign_id`를 붙인 채로 닫는다 — 라우트가 그 접수의 재예약을 막는다.
    if (prior.kind === 'stopped') {
      // ★2026-09-13(3) ⓕ 상태 변경이 실패해도 알린다: 캠페인이 더 나가지 않는다는 것은 조회로 확정된 사실이고,
      //   이 건을 가져간 쪽(lock 복구)은 문자를 보내지 않는다.
      const closed = await setStatus(row.id, 'expired', { ...RELEASE, campaign_id: prior.id, expired_at: new Date() }, token);
      await notifyFailed('dispatch_incomplete', { campaignId: prior.id, ...(closed ? {} : { statusChanged: false }) });
      return;
    }
    // 살아 있다 = 이미 예약된 것이다. 상태를 맞추기만 한다(실패해도 대조가 수렴시킨다 · 그때는 대조가 자기 기록을 남긴다).
    if (await setStatus(row.id, 'queued', { ...RELEASE, campaign_id: prior.id, queued_at: new Date() }, token)) {
      await logEvent(row.id, 'queued_already', { campaignId: prior.id });
    }
    return;
  }
  // ⛔ 승인은 문안 버전에 묶인다(불변 7). 게이트를 라우트에만 두면 워커가 문안을 다듬은 뒤
  //   상태 전이가 실패한 경로로 **담당자가 못 본 문장**이 여기까지 올 수 있다. 효과가 만들어지는 자리에서 다시 본다.
  if (!isApprovalCurrent(row.approval_version, row.content_version)) {
    // ⛔ 소유권을 반납한다(★2026-08-23 Codex 4R). 토큰을 남기면 `reapproval`은 lock 복구 대상이 아니라
    //   만료도 취소도 그 토큰 때문에 영원히 걸리지 않는다.
    // ⛔ 상태가 실제로 바뀐 뒤에만 알린다 — 아니면 바뀌지도 않은 건에 재승인 요청 문자가 나간다.
    // ★ 2026-11-27 C167-C(R113) — 글은 그대로 = 이 버전의 고르는 표식이 있으면 그대로 둔다(옛 버전 표식 = 지움)
    const keptMarker = spamOverrideMarkerOf(row);
    if (!await setStatus(row.id, 'reapproval', {
      ...RELEASE, approved_at: null, approved_by: null, approval_version: null,
      ...((await hasApprovalRequestedColumn()) ? { approval_requested_at: new Date() } : {}),   // ★2026-10-18 축 4
    }, token, {
      spamOverridable: keptMarker && keptMarker.version === Number(row.content_version)
        ? { version: keptMarker.version, submitted: keptMarker.submitted, checkedAt: keptMarker.checkedAt.toISOString(), submittedTested: keptMarker.submittedTested }
        : null,
    })) return;
    await logEvent(row.id, 'dispatch_unapproved_version', {
      approvalVersion: row.approval_version, contentVersion: row.content_version,
    });
    if (await reapprovalWindowMissed(row, label)) return;   // ★ 1019 보낼 시각 15분 전 = 승인 못 하는 재승인 문자 0
    // ★2026-08-25 이 재승인 분기도 담당자별 링크를 싣는다(Codex 적대 1R medium — 여기만 로그인 안내가 나갔다).
    //   그리고 링크를 주기 전에 **문안 실물부터** 보낸다(Codex 적대 2R high — 정상 재승인 경로와 같은 순서.
    //   실물 없이 승인 링크만 가면, 치환·광고 부착·이미지가 붙은 실제 문장을 못 본 채 승인하게 된다).
    const unappRow = (await freshLinkFields(row.id)) || row;
    try {
      const sample = await buildSample(row);
      await sendManagerTest({
        companyId: row.company_id, requestId: row.id, createdBy: row.created_by,
        phones: managerPhonesOf(unappRow), callback: row.callback_number,
        text: sample.text, subject: sample.subject || '[대행발송] 수정 문안',
        messageType: row.message_type,
        mmsImages: Array.isArray(row.mms_image_paths) ? row.mms_image_paths : [],
      });
    } catch (err: any) {
      console.error(`${LOG} 재승인 실물 문자 실패 request=${row.id}:`, err?.message);
      await logEvent(row.id, 'notify_failed', { error: String(err?.message || ''), kind: 'manager-test' });
    }
    const unappCount = Number(row.recipient_count || 0);
    // ★ 2026-11-13 C130 — 판정 글 = 이 갈래 테스트 문자를 만든 row.current_content(buildSample(row) · 설계서 §4① A8)
    const unappOptOut = agencyOptOutSmsLine({ content: row.current_content, isAd: agencyAdTextApplies({ isAd: row.is_ad, adText: row.ad_text }) });
    const unappRewrite = await rewriteNoticeOf(row.id);   // ★ 2026-11-27 C167-C 이 버전 표식이 남아 있으면 그대로 승인 길도 알린다
    const unappBalance = await balanceShortLineOf(row);   // ★ 2026-12-14 C187 D4
    const unappOverlap = await agencyOverlapNoticeLine(row);   // ★ 2026-12-16 C191
    await notifyManager({
      companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(unappRow),
      title: '[대행발송] 재승인 요청',
      text: buildReapprovalNotify({ label, whenText: formatWhen(new Date(row.requested_at)), count: unappCount, optOutLine: unappOptOut, rewrite: unappRewrite, balanceLine: unappBalance, overlapLine: unappOverlap }),
      perPhoneTexts: await buildApproveTexts(managerPhonesOf(unappRow), (approveUrl) =>
        buildReapprovalNotify({ label, whenText: formatWhen(new Date(unappRow.requested_at)), count: unappCount, approveUrl, optOutLine: unappOptOut, rewrite: unappRewrite, balanceLine: unappBalance, overlapLine: unappOverlap }),
        row.company_id, row.id, unappRow, row.created_by ?? null),
    });
    return;
  }
  if (!row.created_by) {
    if (!await setStatus(row.id, 'expired', { ...RELEASE, expired_at: new Date() }, token)) return;
    await notifyFailed('dispatch_no_owner', {});
    return;
  }

  const plan = buildSlotPlan(content);
  if (!plan.ok) {
    if (!await setStatus(row.id, 'test_failed', { ...RELEASE }, token)) return;
    await notifyFailed('dispatch_var_overflow', { vars: plan.order.length });
    return;
  }
  // ★ 2026-11-17 C142(B-1117-3 · R47 효과 자리) — 발송 직전 마지막 문: SMS 의 가장 긴 실제 문장이 90바이트를 넘으면 예약하지 않는다
  //   (당일 검사 통과 건 · 배포 전에 저장된 글 · 놓친 길) · 항목 수 초과와 같은 자리 · 같은 갈래(test_failed · 소유권 토큰).
  const overBytes = await agencySmsBytesOver(row, content);
  if (overBytes !== null) {
    if (!await setStatus(row.id, 'test_failed', { ...RELEASE }, token)) return;
    await logEvent(row.id, 'test_failed', { reason: 'sms_bytes', bytes: overBytes, phase: 'dispatch', version: Number(row.content_version || 0) });
    await notifyManager({
      companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
      title: '[대행발송] 예약 취소 안내',
      text: buildSmsBytesNotify({ label, bytes: overBytes, stopped: true }),
    });
    return;
  }

  // ★2026-09-12 적재를 **DB 안에서** 옮긴다(2026-09-11 접수 `cmtwlz0sf00kkjnlusipmsof8`).
  //   종전에는 수신자 전량을 앱 배열 다섯 벌로 올린 뒤 UNNEST로 되넣어, 명단 크기가 곧 프로세스 메모리였다.
  //   그것이 접수 상한(3만)의 실제 이유였다. 두 테이블이 같은 DB에 있으므로 한 문장으로 옮기면
  //   앱 메모리 사용이 0이 되고 건수가 상수로 남지 않는다.
  //   ⛔ 슬롯 치환은 `toSlotValues`와 같은 규칙이다 — 키가 없거나 값이 null이면 빈 문자열(COALESCE).
  //      `plan.order`가 네 개 미만이면 그 자리 파라미터가 null이고, `vars->>null`은 null이라 같은 결과다.
  //   ⛔ 전화번호를 다시 정규화하지 않는다 — 접수 코어가 `normalizeAgencyPhone`으로 정규화해 저장한 값이고,
  //      옛 코드의 `normalizePhone`은 이미 숫자만 남은 값에 다시 걸던 것이라 결과가 같다.
  const hasRecipientCallback = await hasAgencyColumn(pool, 'callback', 'agency_send_recipients');

  await query(`DELETE FROM campaign_send_staging WHERE staging_id = $1::uuid`, [stagingId]);
  const staged = await query(
    `INSERT INTO campaign_send_staging (staging_id, company_id, phone, name, extra1, extra2, extra3${hasRecipientCallback ? ', callback' : ''})
     SELECT $1::uuid, $2::uuid, r.phone,
            COALESCE(r.vars->>($4::text), ''), COALESCE(r.vars->>($5::text), ''),
            COALESCE(r.vars->>($6::text), ''), COALESCE(r.vars->>($7::text), '')
            ${hasRecipientCallback ? ', r.callback' : ''}
       FROM agency_send_recipients r
      WHERE r.request_id = $3::uuid
      ORDER BY r.row_no`,
    [
      stagingId, row.company_id, row.id,
      plan.order[0] ?? null, plan.order[1] ?? null, plan.order[2] ?? null, plan.order[3] ?? null,
    ],
  );
  const stagedCount = staged.rowCount || 0;
  // 문안 문제가 아니라 보낼 대상이 없는 것이다. "문안 확인 필요"로 적으면 담당자가 엉뚱한 곳을 본다.
  if (stagedCount === 0) {
    if (!await setStatus(row.id, 'expired', { ...RELEASE, expired_at: new Date() }, token)) return;
    await notifyFailed('dispatch_no_recipient', {});
    return;
  }

  // 고객별 회신번호가 하나라도 실렸는가 = 발송 배관에 수신자별 번호로 보내라고 알리는 축.
  //   ⛔ 없으면 종전처럼 접수 대표 번호 하나로 나간다(고정 번호 방식 · 옛 접수 행 모두 이 길이다).
  //   ★2026-09-13(3) 조회·판정은 CT 한 벌(`findUnregisteredRequestCallbacks`)이다. 시각·문안 변경 라우트가 같은 함수로 미리 막는다.
  const { rowCallbacks, missing } = await findUnregisteredRequestCallbacks(row);
  const individualCallback = rowCallbacks.length > 0;

  // ⛔ 등록 검증을 **발송 직전에 한 번 더** 한다(★2026-09-12). 접수 때 전수 확인하지만, 그 뒤 발신번호가
  //   지워지면 미등록 번호로 나간다(발신번호 사전등록제 위반). 배관은 이 검증을 하지 않는다 —
  //   `direct-send-core`가 "회신번호 등록 검증은 호출부가 선행한다"고 계약에 적어 두었고, 여기가 그 호출부다.
  //   ⛔ 미등록을 대표 번호로 조용히 바꾸지 않는다 — 고객이 정하지 않은 번호로 나가는 것이 더 나쁘다.
  // ★2026-09-13 접수 대표 번호도 함께 본다(적대검토 medium). 고정 번호 방식은 그 번호 하나로 나가는데
  //   종전에는 고객별 번호가 있을 때만 확인해, 접수 뒤 지워진 고정 번호가 그대로 나갔다.
  //   판정 함수는 접수 때와 같은 한 벌(`getRegisteredCallbackSet` · 같은 회사·같은 접수자)이라 등록된 번호가 새로 막히지 않는다.
  if (missing.length > 0) {
    await query(`DELETE FROM campaign_send_staging WHERE staging_id = $1::uuid`, [stagingId]);
    if (!await setStatus(row.id, 'expired', { ...RELEASE, expired_at: new Date() }, token)) return;
    // notifyFailed가 이벤트 기록까지 한다(따로 logEvent를 부르면 같은 줄이 두 번 남는다)
    await notifyFailed('dispatch_callback_unregistered', { missing: missing.slice(0, 20), total: missing.length });
    return;
  }

  // ★ 2026-11-06 C110 광고 관문(설계서 §4 agency) — 광고 접수만 · 건수 확정 · 차감 앞 · 묶음 = stagingId · 나가는 날 = 고객이 정한 시각
  // ★ 2026-11-07 C113 D23 두 길 — 옛 길 = HEAD 흐름 · 안내 그대로(관문 0) · 관문 길(요금제 씀 + 새 기능 · 이 시도 묶음 앞 배정)만
  let adGateMarked = false;   // ★ 1106 — 원장을 쓴 판정일 때만 잇는다
  // ★ C113 D10 — 예약 소유 = adHold(접수 소유 표식을 쥔 동안 · 소유를 잃은 출구 = pass · 새 시도가 같은 묶음을 씀 · 끝정리 = 부르는 자리 finally)
  let adGateExcluded = 0;
  let adGateLine = '';
  const agencyGateMode = row.is_ad ? await resolveAdGateMode(row.company_id, { batchId: stagingId, priorArmsPossible: true }) : { mode: 'legacy' as const };
  if (agencyGateMode.mode === 'gate') {
    const adGate = await gateStaging(agencyGateMode.policy, {
      branch: 'agency', stagingId, unsubUserId: row.created_by, mode: 'commit', span: sendSpanOf(row.requested_at),
    });
    adGateMarked = adGate.marked;
    adHold.take(adGate.marked, stagingId);
    adGateExcluded = totalExcluded(adGate.counts);
    adGateLine = adGateNotice(adGate.counts);
    if (adGateLine) console.log(`${LOG} 광고 관문 ${adGateLine} request=${row.id}`);
  }

  // 정제 후 실제 발송 수(수신거부·중복 제외). 차감·청구가 이 수를 쓴다.
  const { sendCount } = await countStagingFiltered(stagingId, row.company_id, row.created_by, true, true, !!row.is_ad);
  if (sendCount === 0 && adGateExcluded > 0) {
    // ★ C113 D12 — 관문 길에서 관문이 모두 뺀 경우 = 그 사유로 안내(옛 「예약을 넣지 못해」 안내는 사실과 다르다)
    await query(`DELETE FROM campaign_send_staging WHERE staging_id = $1::uuid`, [stagingId]);
    if (adHold.holding) await adHold.settle();
    if (!await setStatus(row.id, 'expired', { ...RELEASE, expired_at: new Date() }, token)) return;
    await logEvent(row.id, 'dispatch_zero_after_gate', { staged: stagedCount, adGateExcluded });
    await notifyManager({
      companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
      title: '[대행발송] 확인 요청',
      text: buildAdGateAllExcludedNotify({ label }),
    });
    return;
  }
  if (sendCount === 0) {
    await query(`DELETE FROM campaign_send_staging WHERE staging_id = $1::uuid`, [stagingId]);
    if (adHold.holding) await adHold.settle();
    if (!await setStatus(row.id, 'expired', { ...RELEASE, expired_at: new Date() }, token)) return;
    await notifyFailed('dispatch_zero_after_filter', { staged: stagedCount });
    return;
  }

  // ★2026-09-13 적대검토 등재분 ⑦ · Codex 1R high 2건: **캠페인을 만드는 자리에서** 예약 시각이 이미 지났는지 DB 시각으로 본다.
  //   슬롯 대기·긴 적재·오래된 후보 목록 어느 길로 늦어졌든, 지난 시각으로 캠페인을 만들면 배관이 막지 않아
  //   (`createDirectSendCampaign`에 과거 시각 검사 없음) 고객이 정한 시각보다 늦게 나간다.
  //   ⛔ 기존 시도 캠페인 확인(이 함수 맨 앞)보다 뒤에 둔다. 앞에 두면 이미 살아 있는 예약을 못 찾고 회수한다.
  //   ⛔ 기준은 "시각이 지났는가"다. 적재 여유(10분)로 자르면 지금 제시간에 나가던 건까지 만료된다.
  //   되돌린 건은 만료 워커가 만료하고 담당자에게 미발송 안내를 보낸다(만료·안내의 주인은 한 곳).
  // ⛔ 소유권도 함께 본다(워크플로 2R). 이 시도가 30분 넘게 걸리면 lock 복구가 건을 되돌리고, 만료 뒤 담당자가
  //   재예약하면 라우트가 dispatch_key를 비운다. 그 뒤 옛 실행이 옛 시도 키로 캠페인을 만들면 대조가 그 캠페인을
  //   못 찾아 새 시도와 **두 벌 발송**이 된다. 소유권을 잃었으면 만들지 않는다(같은 시도 키 캠페인이 없음은
  //   이 함수 맨 앞에서 advisory lock을 쥔 채 확인했으므로 staging을 지워도 읽는 캠페인이 없다).
  const due = await query(
    `SELECT requested_at <= NOW() AS passed FROM agency_send_requests WHERE id = $1::uuid AND lock_token = $2::uuid`,
    [row.id, token],
  );
  if (due.rows.length === 0) {
    console.warn(`${LOG} 캠페인을 만들기 직전 소유권을 잃어 중단한다 request=${row.id}`);
    adHold.pass();   // ★ C113 D10 — 소유를 잃은 것이 확인된 출구 = 해제 0(새 시도가 같은 묶음을 씀)
    await query(`DELETE FROM campaign_send_staging WHERE staging_id = $1::uuid`, [stagingId]);
    return;
  }
  if (due.rows[0].passed === true) {
    console.warn(`${LOG} 예약 시각이 지나 캠페인을 만들지 않는다 request=${row.id}`);
    await query(`DELETE FROM campaign_send_staging WHERE staging_id = $1::uuid`, [stagingId]);
    if (adHold.holding) await adHold.settle();   // ★ C113 D10 — 소유한 채 버리는 출구
    if (await setStatus(row.id, 'approved', { ...RELEASE }, token)) {
      await logEvent(row.id, 'dispatch_deadline_passed', {});
    }
    return;
  }

  const images = Array.isArray(row.mms_image_paths) ? row.mms_image_paths : [];
  adHold.pass();   // ★ C113 D10 — 넘김(공용 입구가 활성화 문장 직전까지 쥐고 그 전 실패면 스스로 해제)
  try {
    const { campaignId } = await createDirectSendCampaign(
      {
        stagingId,
        campaignName: `대행발송 ${label}`,
        msgType: row.message_type,
        total: sendCount,
        message: plan.slotContent,
        subject: row.subject || null,
        callback: row.callback_number,
        // ★2026-09-12 고객별 회신번호가 실린 접수는 수신자별 번호로 나간다.
        //   배관은 staging 행의 `callback`을 읽어 큐에 싣고(direct-send-processor `resolveCustomerCallback`),
        //   값이 빈 행은 위 대표 번호로 떨어진다. 고정 번호 접수는 false라 종전과 같다.
        useIndividualCallback: individualCallback,
        sendChannel: 'sms',
        adEnabled: !!row.is_ad,
        // ★ 2026-11-13 C132 — 표기만 행의 정책(이메일 접수 = 문안 그대로) · 광고 여부의 다른 쓰임(야간 · 080 명단 · 관문 · 피로도)은 adEnabled 그대로
        adTextApplies: agencyAdTextApplies({ isAd: row.is_ad, adText: row.ad_text }),
        adGateBatchId: adGateMarked ? stagingId : null,   // ★ 2026-11-06 C110 광고 관문 원장 잇기(차감 앞)
        scheduled: true,
        scheduledAt: new Date(row.requested_at).toISOString(),
        // ★2026-10-03 원장의 원본 파일명을 묶어 넘긴다 — 결과·예약대기·캘린더 창이 캠페인 칸을 읽는다(임은지 접수 · 발송 배관은 경로만 읽어 무변경)
        mmsImagePaths: images.length > 0 ? withMmsImageNames(images, row.mms_image_names) : null,
        dedupEnabled: true,
        unsubFilterEnabled: true,
      },
      {
        companyId: row.company_id, userId: row.created_by,
        // ★2026-09-13(3) 활성화 직전 이 시도가 아직 접수를 소유하는가를 같은 UPDATE 안에서 본다(Codex 적대 1R·2R high).
        //   접수 행을 FOR SHARE로 잠그므로 멈춘 시도 인수(접수 행 FOR UPDATE 트랜잭션)와 직렬화된다. 인수가 먼저면 비워진 토큰을 보고
        //   활성화가 실패하고 배관이 preparing 캠페인을 중화·환불 의무로 남긴다(한 통도 안 나간다). 실측 = 0913 임시 PG 5가지 순서.
        activationGuard: {
          sql: 'EXISTS (SELECT 1 FROM agency_send_requests a WHERE a.id = $2::uuid AND a.lock_token = $3::uuid FOR SHARE)',
          params: [row.id, token],
        },
      },
    );

    // 상태를 적는다. **이 쓰기가 실패해도 발송이 미아가 되지 않는다** — 캠페인이 시도 키를 들고 있고
    //   대조(워커 D)가 그것을 보고 수렴시킨다. 그래서 여기서 고아 판정·중화를 하지 않는다.
    //   ★2026-09-13(3) ⓕ 상태가 실제로 바뀐 때만 "예약을 마쳤습니다"를 남긴다(소유권을 잃었으면 대조가 reconciled_queued를 남긴다).
    if (await setStatus(row.id, 'queued', { ...RELEASE, campaign_id: campaignId, queued_at: new Date() }, token)) {
      await logEvent(row.id, 'queued', { campaignId, count: sendCount, staged: stagedCount, individualCallback });
      console.log(`${LOG} 예약 생성 완료 request=${row.id} campaign=${campaignId} ${sendCount}건`);
      // ★ C113 D12 — 관문 길에서 관문이 일부를 뺐으면 담당자에게 뺀 수를 알린다(옛 길 = 안내 0 · 관문 뺀 수 0 = 안내 0)
      if (adGateExcluded > 0) {
        await notifyManager({
          companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
          title: '[대행발송] 발송 안내',
          text: buildAdGateExcludedNotify({ label, total: stagedCount, line: adGateLine }),
        });
      }
    }
  } catch (err: any) {
    // 배관이 거절했다(잔액 부족·야간 광고 제한·미완성 링크 등). 캠페인 정리는 그쪽이 소유한다.
    // ⛔ 여기서 staging을 지우지 않는다 — 거절 이유가 "결과 미확정"일 때 캠페인이 실제로는 살아 있을 수 있고,
    //   그 순간 적재 워커가 읽는 행을 지우면 **일부만 나가는 발송**이 된다. 다음 시도가 같은 자리에 다시 쓴다.
    const code = err instanceof DirectSendError ? err.code : 'DISPATCH_ERROR';
    console.error(`${LOG} 예약 생성 거절 request=${row.id} code=${code}:`, err?.message || err);
    // ★ 2026-12-14 C187(R125) 사람이 풀 수 있는 사유 = 사건 · 화면 · 문자에 같은 문장(사유 CT 하나 · 배관 원문은 담당자 글에 싣지 않는다)
    const rej = agencyDispatchRejectOf(code, err instanceof DirectSendError ? err.extra : undefined);
    const rejPayload = rej ? { reason: rej.reason, need: rej.need, have: rej.have } : {};

    // ⛔ **결과를 확인하기 전에는 닫지 않는다**(★2026-08-23 Codex 2R critical).
    //   배관은 "활성화 결과 미확정"으로도 던진다. 그때 캠페인이 실제로 살아 있을 수 있는데 여기서 닫고
    //   담당자가 재예약하면 시도 키가 바뀌어 옛 캠페인을 못 찾는다 = 두 벌 발송.
    //   그래서 이번 시도 키로 캠페인을 먼저 찾아 실제 상태로 확정한다.
    const made = await inspectAttemptCampaign(row.company_id, stagingId);
    if (made.id && made.kind === 'live') {
      if (await setStatus(row.id, 'queued', { ...RELEASE, campaign_id: made.id, queued_at: new Date() }, token)) {
        await logEvent(row.id, 'dispatch_recovered', { campaignId: made.id, code });
      }
      return;
    }
    if (made.id) {
      // ★2026-09-13(3) ⓕ 상태 변경이 실패해도 알린다(캠페인이 더 나가지 않음이 조회로 확정됐고, 가져간 쪽은 문자를 보내지 않는다)
      const closed = await setStatus(row.id, 'expired', { ...RELEASE, campaign_id: made.id, expired_at: new Date() }, token);
      await notifyFailed('dispatch_rejected', {
        code, campaignId: made.id, message: String(err?.message || ''), ...rejPayload, ...(closed ? {} : { statusChanged: false }),
      });
      return;
    }
    // ★2026-10-03 전송자격인증 5.2 — 금칙어 차단은 **다시 해도 같은 결과**다(같은 문안 · 같은 규칙).
    //   아래 재시도 갈래로 보내면 매 tick 같은 차단을 반복하다 만료된다. 문안 문제이므로 「문안 확인」 상태로 닫고 담당자에게 알린다.
    //   배관은 캠페인 INSERT 전에 던지므로 위 조회에서 캠페인이 없음이 확정된 뒤다 — 이 시도의 staging을 지운다(아래 재시도 갈래와 같은 문장).
    if (code === SPAM_BLOCKED_CODE) {
      await query(
        `DELETE FROM campaign_send_staging s
          WHERE s.staging_id = $1::uuid
            AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.staging_id = $1::uuid)`,
        [stagingId],
      ).catch((delErr: any) => console.error(`${LOG} 차단된 시도의 staging 정리 실패 request=${row.id}:`, delErr?.message || delErr));
      if (!await setStatus(row.id, 'test_failed', { ...RELEASE }, token)) return;
      await notifyFailed('dispatch_spam_blocked', { code, message: String(err?.message || '') });
      return;
    }
    // 캠페인이 없다 = 이번 시도는 아무것도 만들지 못했다. 시도 키를 그대로 두고 되돌려 다음 tick이 다시 한다.
    //   반복 실패마다 문자를 쏘지 않는다 — ★ 2026-12-14 C187 D2 사람이 풀 수 있는 사유(잔액 부족 등)만 이 승인 뒤 처음 한 번 알린다
    //   (옛: 안내 0 · 만료 때 「검사 시간」 문장 하나 · 1214 폴라초이스 1시간 50분 모름). 첫 판정은 이번 사건을 남기기 전에 본다.
    // ★2026-09-13(3) 이 시도의 staging을 지운다(대행 등재분 ①). 종전에는 남겨 두어 끝내 만료되면 staging이 영영 남았다.
    //   위 "지우지 않는다"는 캠페인 확인 **전** 이야기다. 지금은 시도 키 잠금을 쥔 채 이 키의 캠페인이 없음을 확인했다
    //   (배관이 던졌으니 만들다 만 캠페인도 커밋돼 있으면 위 조회에 보인다). 같은 문장에서 캠페인 부재를 한 번 더 건다.
    //   다음 시도는 어차피 같은 자리를 지우고 다시 쓴다. 실패해도 되돌리기는 계속한다(대조가 종결 건의 남은 staging을 치운다).
    await query(
      `DELETE FROM campaign_send_staging s
        WHERE s.staging_id = $1::uuid
          AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.staging_id = $1::uuid)`,
      [stagingId],
    ).catch((delErr: any) => console.error(`${LOG} 거절된 시도의 staging 정리 실패 request=${row.id}:`, delErr?.message || delErr));
    const first = rej ? await isFirstDispatchReject(row, rej.reason) : false;
    if (await setStatus(row.id, 'approved', { ...RELEASE }, token)) {
      await logEvent(row.id, 'dispatch_retry', { code, message: String(err?.message || ''), ...rejPayload });
      if (first && rej) {
        const reason = rej.reason;
        await notifyManager({
          companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
          title: '[대행발송] 확인 요청',
          text: buildDispatchRejectedNotify({ label, whenText: formatWhen(new Date(row.requested_at)), reason, followUp: rej.followUp }),
          // 알린 기록 = 실제 적재가 끝난 때만(상한 뒤 늦게 끝나도 그때 · 적재 0 · 실패 = 기록 0 → 다음 시도가 다시 알린다 · 구현 2R · 3R)
          onQueued: async () => { await logEvent(row.id, 'dispatch_reject_notified', { reason }); },
        });
      }
    }
  }
}

/**
 * ★ 2026-10-19 재승인으로 바꾼 직후 — 지금 승인이 통하지 않으면(보낼 시각 15분 전 잠금 · 승인 · 만료 판정과 같은 함수 isApprovalExpired)
 *   실물 · 승인 링크를 보내지 않고 「시각 확인 요청」만 보낸다(첫 검사 통과 경로 · 승인 대기와 같은 순서 · 같은 문장). 접수는 만료 단계가 닫는다.
 *   승인된 건(approved)의 적재 여유 10분은 그대로다(사람 조작 잠금이지 배관 잠금이 아니다).
 */
async function reapprovalWindowMissed(row: any, label: string): Promise<boolean> {
  // 판정 직전 지금 행(★ Codex L2) — 앞 안내 문자를 기다리는 사이 로그인 화면 승인 · 취소 · 시각 변경으로 진행됐으면
  //   재승인 실물 · 링크도 시각 확인 요청도 보내지 않는다(true = 호출부가 여기서 멈춘다 · 진행한 쪽이 자기 안내를 낸다).
  const cur = (await query(
    `SELECT status, requested_at, final_test_at FROM agency_send_requests WHERE id = $1::uuid`,
    [row.id],
  )).rows[0];
  if (!cur || cur.status !== 'reapproval') return true;
  if (!isApprovalExpired('reapproval', new Date(cur.requested_at), new Date(), cur.final_test_at ? new Date(cur.final_test_at) : null)) return false;
  await logEvent(row.id, 'approval_window_missed', { status: 'reapproval', requestedAt: cur.requested_at });
  await notifyManager({
    companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
    title: '[대행발송] 시각 확인 요청',
    text: buildTooTightNotify({ label, whenText: formatWhen(new Date(cur.requested_at)) }),
  });
  return true;
}

// ────────────── C. 만료 ──────────────

async function runExpire(): Promise<void> {
  // ★ 2026-08-23 `approved` 합류(§12-3). 승인은 받았는데 재검사·예약을 넣을 시간이 지난 건이
  //   전에는 어느 워커의 대상도 아니어서 발송도 만료도 안내도 없이 그대로 남았다.
  //
  // ⚠ [별도 과제 · 이번 축 아님] 후보를 "2시간 안" 전부로 담고 `LIMIT`을 먼저 건다. 당일 검사를 통과해
  //   아직 만료가 아닌 건이 스무 자리를 채우면 만료된 건이 밀린다(설계서 §14-6). 지금 볼륨에서는 도달하지 않는다.
  const lead = await query(
    `SELECT * FROM agency_send_requests
      WHERE status IN ('awaiting_approval','reapproval','approved')
        AND requested_at < NOW() + INTERVAL '2 hours'
      ORDER BY requested_at
      LIMIT 20`,
  );
  // ★2026-10-18 축 4 — 승인 요청 뒤 24시간이 지난 승인 대기는 **따로** 집는다(Codex D 1R · 한 줄에 섞으면 보낼 시각이 가까운
  //   리드타임 후보 20건이 자리를 채워 24시간 만료가 밀린다) · 컬럼 전 = 이 조회 없음(옛 동작 그대로)
  const timeout = (await hasApprovalRequestedColumn())
    ? await query(
      `SELECT * FROM agency_send_requests
        WHERE status IN ('awaiting_approval','reapproval')
          AND approval_requested_at <= NOW() - INTERVAL '${APPROVAL_WAIT_HOURS} hours'
        ORDER BY approval_requested_at
        LIMIT 20`,
    )
    : { rows: [] as any[] };
  const seenIds = new Set<string>();
  const rows = { rows: [...lead.rows, ...timeout.rows].filter((r: any) => (seenIds.has(String(r.id)) ? false : (seenIds.add(String(r.id)), true))) };

  const now = new Date();
  for (const row of rows.rows) {
    // ★2026-09-13(3) 행 격리: 한 행의 UPDATE·안내가 던져도 다음 행을 만료시킨다. ⛔ catch에서 상태를 되돌리지 않는다(워커 소유가 아니다).
    try {
      // ⛔ `final_test_at`을 함께 넘긴다(★2026-08-23(2)). 당일 검사가 끝난 건은 남은 일이 적재뿐이라
      //   승인 마감이 2시간이 아니다. 승인 라우트와 **같은 인자**를 쓰지 않으면 승인은 되는데
      //   다음 tick이 만료시키는 구간이 다시 생긴다(§12-2와 같은 형태).
      const askedAt = row.approval_requested_at ? new Date(row.approval_requested_at) : null;
      if (!isApprovalExpired(
        row.status, new Date(row.requested_at), now, row.final_test_at ? new Date(row.final_test_at) : null, askedAt,
      )) continue;
      const wasApproved = row.status === 'approved';
      // 24시간이 닫은 건(보낼 시각까지는 아직 시간이 남았다) = 같은 시각으로 다시 진행할 수 있다 · 문장과 이력 사유가 다르다
      const timedOut = isApprovalTimedOut(row.status, now, askedAt)
        && !isApprovalExpired(row.status, new Date(row.requested_at), now, row.final_test_at ? new Date(row.final_test_at) : null, null);

      // ⛔ 관찰한 상태·수정 번호로 잡고, **워커가 잡고 있지 않은 행만** 만료시킨다(★2026-08-23 Codex 3R high).
      //   조건 없이 덮으면, 방금 예약을 만들기 시작한 건을 만료로 바꿔 놓고 그 핸들러는 계속 캠페인을 만든다
      //   (담당자는 "발송하지 못했습니다"를 받고 실제로는 발송된다).
      const claimed = await query(
        `UPDATE agency_send_requests
            SET status = 'expired', expired_at = NOW(), revision = revision + 1, updated_at = NOW()
          WHERE id = $1::uuid AND status = $2 AND revision = $3 AND lock_token IS NULL
          RETURNING id`,
        [row.id, row.status, row.revision],
      );
      if (claimed.rows.length === 0) continue;

      await logEvent(row.id, 'expired', { from: row.status, ...(timedOut ? { reason: 'approval_timeout' } : {}) });
      const label = shortLabel(row.file_name || row.original_content);
      if (timedOut) {
        // ★2026-10-18 축 4 — 링크 받는 번호에만 다시 진행 주소(같은 승인 계정 판정 · 나머지는 로그인 안내)
        const whenText = formatWhen(new Date(row.requested_at));
        const linkRow = (await freshLinkFields(row.id)) || row;
        await notifyManager({
          companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(linkRow),
          title: '[대행발송] 미발송 안내',
          text: buildApprovalTimeoutNotify({ label, whenText }),
          perPhoneTexts: await buildApproveTexts(managerPhonesOf(linkRow), (approveUrl) =>
            buildApprovalTimeoutNotify({ label, whenText, approveUrl }),
            row.company_id, row.id, linkRow, row.created_by ?? null),
        });
      } else {
        // ★ 2026-12-14 C187 D1 — 승인된 건은 이 승인 뒤 마지막 시도 결과대로(예약 거절 = 그 사유 · 그 밖 = 옛 문장).
        //   이미 만료로 잡은 뒤라 읽기 실패로 안내를 놓치지 않는다(실패 = 옛 문장).
        const attempt = wasApproved ? await lastDispatchAttemptOf(row).catch(() => null) : null;
        await notifyManager({
          companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
          title: '[대행발송] 미발송 안내',
          // 승인한 담당자에게 "승인이 없어서"라고 보내면 사실과 다르다. 사유대로 나눈다.
          text: wasApproved ? buildApprovedExpiredNotify({ label, attempt }) : buildExpiredNotify({ label }),
        });
      }
      console.log(`${LOG} 발송하지 않고 만료 request=${row.id} from=${row.status}`);
    } catch (err: any) {
      console.error(`${LOG} 만료 처리 실패 request=${row.id}:`, err?.message || err);
    }
  }
}

// ────────────── D. 대조(이중 진실 안전망) ──────────────

/**
 * **캠페인 쪽 진실에 원장을 맞춘다.** 이 축의 수렴은 전부 여기 한 곳에서 일어난다.
 *
 * 근거는 `campaigns.staging_id = agency_send_requests.dispatch_key` 하나다. 원장의 `campaign_id`는
 * 화면 표시용 캐시일 뿐이라 비어 있어도 판정이 흔들리지 않는다. 그래서 예약을 만드는 자리는
 * "만들고 상태를 적는다"까지만 하고, 적기에 실패하든 크래시하든 **여기가 매 tick 다시 본다.**
 *
 * ⛔ 종결 상태(`cancelled`·`expired`·`test_failed`)도 대상이다. 늦게 태어난 캠페인은
 *   요청이 이미 끝났든 말든 나가기 때문이다. 중화가 실패해도 다음 tick이 다시 시도한다
 *   (그래서 별도 재시도 장치가 필요 없다).
 */
/**
 * 캠페인 없이 종결된 시도의 staging 행을 지운다(★2026-09-13(3) · 대행 등재분 ①).
 * ⛔ 조건 셋을 **한 문장 안에** 둔다: 이 시도 키의 캠페인이 없다 · 시도 키 잠금이 비어 있다(살아 있는 시도가 쓰는 중이 아니다).
 *   종결 상태(취소·만료·문안 확인)에서는 같은 시도 키로 새 시도가 시작되지 않는다(새 시각·문안은 새 키다).
 *   멈춘 시도를 인수해 만료된 건도 그 시도가 잠금을 쥐고 있으면 지우지 않는다.
 */
async function purgeOrphanStaging(dispatchKey: string, companyId: string): Promise<void> {
  const r = await query(
    `DELETE FROM campaign_send_staging s
      WHERE s.staging_id = $1::uuid AND s.company_id = $2::uuid
        AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.staging_id = $1::uuid)
        AND pg_try_advisory_xact_lock(hashtext($3::text || $1::uuid::text))`,
    [dispatchKey, companyId, ATTEMPT_LOCK_PREFIX],
  );
  if ((r.rowCount || 0) > 0) console.log(`${LOG} 캠페인 없이 끝난 시도의 staging ${r.rowCount}행 정리`);
}

async function runReconcile(): Promise<void> {
  const rows = await query(
    `SELECT id, company_id, status, revision, campaign_id, dispatch_key,
            manager_phone, manager_phones, callback_number, file_name, original_content
       FROM agency_send_requests
      WHERE dispatch_key IS NOT NULL
        -- ★2026-08-28 sent(발송 종결)를 대조 대상에서 뺀다.
        --   아래 2번이 "live인데 원장이 queued가 아니다"를 예약 완료로 맞추는데 sent도 그 조건에 걸려
        --   매 tick 종결 상태를 queued로 되돌렸다(실측: 세 건의 updated_at이 같은 tick으로 갱신되고
        --   status는 queued 그대로). 적재 완료 캠페인은 inspectAttemptCampaign이 live로 보므로
        --   여기서 빼지 않으면 sent가 영영 남지 못한다.
        --   ⛔ cancelled는 빼지 마라 - 1번(예약 회수)이 그 상태를 대상으로 삼는다.
        --   ⛔ 이 안은 템플릿 리터럴이다. 주석에도 백틱을 쓰지 마라(문자열이 끊긴다).
        AND status NOT IN ('cancelling', 'sent')
        AND updated_at > NOW() - INTERVAL '30 days'
      ORDER BY updated_at DESC
      LIMIT 200`,
  );

  for (const row of rows.rows) {
    try {
      const found = await inspectAttemptCampaign(row.company_id, row.dispatch_key);
      const mustNotSend = row.status === 'cancelled' || row.status === 'expired' || row.status === 'test_failed';
      if (!found.id) {
        // ★2026-09-13(3) 캠페인 없이 끝난 시도의 staging을 치운다(대행 등재분 ① · 프로세스가 시도 도중 죽은 경우 등).
        if (mustNotSend) await purgeOrphanStaging(row.dispatch_key, row.company_id);
        continue;
      }

      // ① 나가면 안 되는데 살아 있다 = 되돌린다. 실패해도 다음 tick이 다시 한다.
      if (mustNotSend && found.kind === 'live') {
        const { ok, error, alreadySent, stoppedEarlier } = await neutralizeCampaign(
          row.id, row.company_id, found.id, `대행발송 ${row.status} 건의 예약 회수`,
        );
        // ★2026-09-13(3) 막은 예약도 매 tick 다시 본다(queueOnly 중화는 캠페인 상태를 바꾸지 않아, 늦게 적재된 조각까지 여기서 막는다).
        //   ⛔ 막을 것이 없던 반복 회차는 기록하지 않는다(종전에는 5분마다 같은 줄이 쌓였다). 처음 본 회차·실제로 막은 회차·실패는 남긴다.
        // ★2026-09-26 앞선 취소가 이미 적재를 멈춘 캠페인(stoppedEarlier)도 "막을 것이 없던 반복 회차"다.
        if (!ok || !(alreadySent || stoppedEarlier) || !row.campaign_id) {
          await logEvent(row.id, ok ? 'reconciled_neutralize' : 'reconciled_neutralize_failed', { campaignId: found.id, ok, error, alreadySent });
        }
        // 캐시는 중화 결과와 무관하게 **비어 있을 때만** 채운다(캠페인이 있다는 사실이 수정·재예약 차단 근거다).
        //   ⛔ 이미 채워진 행의 updated_at을 밀지 않는다. 밀면 30일 창에서 영영 빠지지 않고 LIMIT 200 앞자리를 차지한다.
        await query(
          `UPDATE agency_send_requests SET campaign_id = $2::uuid, updated_at = NOW()
            WHERE id = $1::uuid AND campaign_id IS NULL`,
          [row.id, found.id],
        );
        continue;
      }

      // ② 살아 있는데 원장이 아직 따라오지 못했다 = 예약 완료로 맞춘다.
      if (found.kind === 'live' && row.status !== 'queued') {
        const fixed = await query(
          `UPDATE agency_send_requests
              SET status = 'queued', campaign_id = $2::uuid, queued_at = COALESCE(queued_at, NOW()),
                  lock_at = NULL, lock_token = NULL, revision = revision + 1, updated_at = NOW()
            WHERE id = $1::uuid AND revision = $3 AND status NOT IN ('cancelled','cancelling','sent')
            RETURNING id`,
          [row.id, found.id, row.revision],
        );
        if (fixed.rows.length > 0) {
          await logEvent(row.id, 'reconciled_queued', { campaignId: found.id, from: row.status });
        }
        continue;
      }

      // ③ 캐시만 비어 있으면 채운다(화면이 발송결과로 넘어갈 수 있게).
      if (!row.campaign_id) {
        await query(
          `UPDATE agency_send_requests SET campaign_id = $2::uuid, updated_at = NOW()
            WHERE id = $1::uuid AND campaign_id IS NULL`,
          [row.id, found.id],
        );
      }

      // ④ 예약된 건이 취소·중단됐다 = 원장에 반영하고 한 번만 알린다.
      if (row.status === 'queued' && found.kind === 'stopped') {
        const camp = await query(`SELECT status FROM campaigns WHERE id = $1::uuid`, [found.id]);
        if (camp.rows[0]?.status === 'cancelled') {
          const done = await query(
            `UPDATE agency_send_requests
                SET status = 'cancelled', cancelled_at = NOW(), cancel_reason = $2,
                    revision = revision + 1, updated_at = NOW()
              WHERE id = $1::uuid AND status = 'queued' AND revision = $3
              RETURNING id`,
            [row.id, '예약이 취소되었습니다', row.revision],
          );
          if (done.rows.length > 0) await logEvent(row.id, 'reconciled_cancelled', { campaignId: found.id });
          continue;
        }
        // 적재가 예외로 끝났다. 일부는 이미 나갔을 수 있어 상태는 내리지 않고 한 번만 알린다.
        const told = await query(
          `SELECT 1 FROM agency_send_events WHERE request_id = $1::uuid AND kind = 'queue_failed' LIMIT 1`,
          [row.id],
        );
        if (told.rows.length === 0) {
          await logEvent(row.id, 'queue_failed', { campaignId: found.id });
          await notifyManager({
            companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
            title: '[대행발송] 확인 요청',
            text: buildQueueFailedNotify({ label: shortLabel(row.file_name || row.original_content) }),
          });
        }
      }
    } catch (err: any) {
      console.error(`${LOG} 대조 실패 request=${row.id}:`, err?.message || err);
    }
  }
}

// ────────────── F. 취소 마무리 ──────────────

/**
 * `cancelling`으로 남은 건을 끝까지 민다.
 *
 * 취소는 원장(PG)과 큐(MySQL) 두 곳을 건드리는 다단계 작업이라 한 트랜잭션으로 묶을 수 없다.
 * 라우트가 큐를 지우는 도중 죽으면 `cancelling`이 남는데, 그대로 두면 **큐는 살아 있고 화면만 취소 중**이다.
 *
 * ⛔ **갓 잡힌 건은 건드리지 않는다**(★2026-08-23 Codex 6R critical). 라우트가 지금 그 건을 처리하는 중일 수 있고,
 *   라우트는 시간 게이트(발송 15분 전)를 지키는데 여기는 그것을 넘긴다. 둘이 겹치면
 *   **사용자는 "취소하지 못했습니다"를 받았는데 예약은 취소되는** 어긋남이 생긴다.
 *   그래서 잡은 지 `CANCEL_HANDOVER_MINUTES`가 지난 건만 인수한다.
 * ⛔ 기준 시각(`lock_at`)은 잡을 때 한 번 찍고 **회전용 `updated_at`과 섞지 않는다.** 섞으면 매 tick
 *   기준이 앞으로 밀려 영영 인수되지 않는다.
 */
const CANCEL_HANDOVER_MINUTES = 2;

/**
 * ★2026-10-18 축 2(Codex D 1R · 2R) — 링크 취소가 「처리 중」으로 끝난 건의 결과 문자. 화면 취소는 화면이 보여 주므로 보내지 않는다(옛 동작).
 *   근거 = 이번 취소를 잡은 UPDATE 가 적은 cancel_reason(`linkCancelReason` · 표지 + 누른 번호 끝자리) · 실패해도 확정은 그대로(통보는 부가).
 */
async function notifyLinkCancelOutcome(requestId: string, cancelReason: unknown, alreadySent: boolean): Promise<void> {
  const tail = linkCancelTailOf(cancelReason);
  if (!tail) return;
  try {
    const r = await query(`SELECT * FROM agency_send_requests WHERE id = $1::uuid`, [requestId]);
    const row = r.rows[0];
    if (!row) return;
    await notifyManager({
      companyId: String(row.company_id), requestId, phones: agencyManagerPhones(row),
      title: alreadySent ? '[대행발송] 취소 실패 안내' : '[대행발송] 취소 안내',
      text: buildLinkActionNotify({
        label: String(row.file_name || row.current_content || ''), action: 'cancel', tail, alreadySent,
      }),
    });
  } catch (err: any) {
    console.warn(`${LOG} 링크 취소 결과 통보 실패(확정은 그대로) request=${requestId}:`, err?.message || err);
  }
}

async function runCancelSweep(): Promise<void> {
  const rows = await query(
    `SELECT id, company_id, revision, campaign_id, dispatch_key, lock_at, updated_at, cancel_reason
       FROM agency_send_requests
      WHERE status = 'cancelling'
        AND COALESCE(lock_at, updated_at) < NOW() - ($1::int * INTERVAL '1 minute')
      ORDER BY COALESCE(lock_at, updated_at)
      LIMIT 20`,
    [CANCEL_HANDOVER_MINUTES],
  );

  const now = Date.now();
  for (const row of rows.rows) {
    // ⛔ 한 건이 던져도 다음 건은 처리한다. 격리하지 않으면 실패한 한 건이 매 tick 배치를 멈춰
    //   뒤에 온 취소의 살아 있는 큐가 그대로 나간다.
    try {
      // 기준 시각을 아직 안 찍었으면 지금 한 번 고정한다(이후 회전에 흔들리지 않는다).
      if (!row.lock_at) {
        await query(`UPDATE agency_send_requests SET lock_at = NOW() WHERE id = $1::uuid AND lock_at IS NULL`, [row.id]);
      }

      // 근거는 시도 키 하나다.
      const found = await inspectAttemptCampaign(row.company_id, row.dispatch_key);

      if (found.id) {
        const { ok, error, alreadySent } = await neutralizeCampaign(row.id, row.company_id, found.id, '담당자 취소(마무리)');
        // ⛔ **막을 것이 없었다 = 이미 나갔다.** `cancelled`로 확정하면 고객은 받았는데 화면은 취소가 된다.
        //   예약(`queued`)으로 되돌리고 사실을 이벤트로 남긴다 — 캠페인이 있다는 것이 예약까지 갔던 증거다.
        //   ★2026-09-13(3) **한 통이라도 나갔을 수 있는 캠페인일 때만**이다(`campaignMayHaveSent` · 취소 CT와 같은 판정).
        //   활성화 전(preparing)은 한 통도 안 나갔다 → 아래 취소 확정으로 간다. 일부 적재 뒤 종결된 failed는 여기로 온다.
        if (ok && alreadySent && campaignMayHaveSent(found)) {
          const back = await query(
            `UPDATE agency_send_requests
                SET status = 'queued', cancel_reason = NULL, lock_at = NULL,
                    revision = revision + 1, updated_at = NOW()
              WHERE id = $1::uuid AND status = 'cancelling'
              RETURNING id`,
            [row.id],
          );
          if (back.rows.length > 0) {
            await logEvent(row.id, 'cancel_already_sent', { campaignId: found.id });
            await notifyLinkCancelOutcome(row.id, row.cancel_reason, true);
          }
          console.warn(`${LOG} 이미 발송되어 취소하지 못함 request=${row.id}`);
          continue;
        }
        if (!ok) {
          await logEvent(row.id, 'cancel_sweep_retry', { campaignId: found.id, error });
          // 실패해도 `updated_at`을 밀어 **배치를 회전시킨다**. 안 밀면 영구 실패 스무 건이 앞자리를 차지해
          // 그 뒤에 취소를 누른 건의 살아 있는 큐가 한 번도 처리되지 않는다.
          await query(`UPDATE agency_send_requests SET updated_at = NOW() WHERE id = $1::uuid`, [row.id]);
          const tries = await query(
            `SELECT COUNT(*)::int AS c FROM agency_send_events WHERE request_id = $1::uuid AND kind = 'cancel_sweep_retry'`,
            [row.id],
          );
          if ((tries.rows[0]?.c || 0) >= 6) {
            try {
              await sendSystemAlert({
                companyId: row.company_id,
                dedupKey: `agency-cancel-stuck:${row.id}`,
                title: '대행발송 취소가 여러 번 시도해도 끝나지 않았습니다.',
                details: [`오류: ${error || '미상'}`],
                action: '발송 큐가 살아 있을 수 있습니다. 대행발송 접수 화면에서 확인해 주세요.',
              });
            } catch { /* 경보 실패가 배치를 멈추게 두지 않는다 */ }
          }
          continue;
        }
        if (!row.campaign_id) {
          await query(
            `UPDATE agency_send_requests SET campaign_id = $2::uuid, updated_at = NOW()
              WHERE id = $1::uuid AND campaign_id IS NULL`,
            [row.id, found.id],
          );
        }
      } else if (row.dispatch_key) {
        // ⛔ **"지금 캠페인이 없다"는 "앞으로도 없다"가 아니다.** 예약을 만들던 핸들러가 소유권을 잃은 뒤에도
        //   생성을 끝낼 수 있다. 그 창이 닫히기 전에 확정하지 않는다.
        //   ★ 확정한 뒤에 캠페인이 태어나도 **대조(워커 D)가 종결 상태까지 계속 보고 회수한다** — 여기서만 막지 않는다.
        const startedAt = new Date(row.lock_at || row.updated_at).getTime();
        if (now - startedAt < LOCK_STALE_MINUTES * 60000) {
          await query(`UPDATE agency_send_requests SET updated_at = NOW() WHERE id = $1::uuid`, [row.id]);
          continue;
        }
      }

      const done = await query(
        `UPDATE agency_send_requests
            SET status = 'cancelled', cancelled_at = NOW(), lock_at = NULL,
                revision = revision + 1, updated_at = NOW()
          WHERE id = $1::uuid AND status = 'cancelling'
          RETURNING id`,
        [row.id],
      );
      if (done.rows.length === 0) continue;
      await logEvent(row.id, 'cancel_swept', { campaignId: found.id });
      await notifyLinkCancelOutcome(row.id, row.cancel_reason, false);
      console.warn(`${LOG} 남은 취소를 마무리 request=${row.id}`);
    } catch (err: any) {
      console.error(`${LOG} 취소 마무리 실패 request=${row.id}:`, err?.message || err);
      await query(`UPDATE agency_send_requests SET updated_at = NOW() WHERE id = $1::uuid`, [row.id]).catch(() => {});
    }
  }
}

// ────────────── E. lock 복구 ──────────────

/**
 * ★2026-08-28 예약 시각이 지난 접수를 **발송 완료**로 넘긴다.
 *
 * 그전에는 적재(`queued`)가 마지막 상태라, 발송이 끝난 뒤에도 화면이 「예약 완료」로 남고
 * **취소 버튼이 계속 보였다**(서수란 접수 `cmtcgacmr03o8jnothzxrtrf6`). 누르면 되돌릴 것이 없어
 * 「취소 중」에 갇혔다.
 *
 * ⛔ 판정 기준은 상태 CT가 소유한다(`DELIVERED_BY_TIME_SQL`) — 이메일 중복 판정과 **같은 축**이다.
 *   여기서 따로 시각 규칙을 쓰면 한쪽은 끝난 건, 다른 쪽은 살아 있는 건으로 갈린다.
 * ⛔ 이 전이는 "큐가 비었다"가 아니라 "예약 시각이 지났다"를 뜻한다. 화면 표시와 취소 버튼을 위한 것이고,
 *   실제로 나갔는지의 최종 판정은 취소 시 `cancelCampaign`이 큐를 보고 한다(`alreadySent`).
 */
async function runMarkDelivered(): Promise<void> {
  const r = await query(
    `UPDATE agency_send_requests
        SET status = 'sent', updated_at = NOW()
      WHERE ${DELIVERED_BY_TIME_SQL}
      RETURNING id`,
  );
  if (r.rows.length > 0) console.log(`${LOG} 발송 완료로 넘김 ${r.rows.length}건`);
}

/**
 * 멈춘 시도 인수(★2026-09-13(3) · Codex 적대 1R·2R high: 한 문장 정리로는 커밋 전 캠페인 INSERT·활성화와 겹쳤다 → 트랜잭션으로 고침).
 * 한 트랜잭션 안에서 ①인수 조건(토큰·final_testing·예약 30분·선점 30분)으로 **접수 행을 먼저 잠그고**(FOR UPDATE)
 * ②잠근 뒤의 새 스냅숏으로 이 시도 키 캠페인을 잠가 읽고 ③살아 있으면 예약 완료로, 아니면(없음·preparing이면 staging을 지우고)
 * 미발송(캠페인 있음)·되돌림(없음)으로 바꾼다.
 * ⛔ 배관 활성화는 같은 접수 행을 FOR SHARE로 잠그며 토큰을 다시 본다(dispatchAttempt의 `activationGuard`).
 *   인수가 먼저면 활성화는 커밋까지 기다렸다가 비워진 토큰을 보고 0행 → 배관이 preparing 캠페인을 중화·환불 의무로 남긴다(한 통도 안 나간다).
 *   활성화가 먼저면 인수는 접수 행 잠금을 기다렸다가 활성화된 캠페인을 보고 예약 완료로 맞춘다.
 *   캠페인 INSERT가 아직 커밋 전이어도 활성화가 같은 접수 행 잠금을 지나므로 겹치지 않는다(0913 임시 PG에서 네 가지 순서 실측).
 * ⛔ 시도 키 advisory lock 조건을 걸지 않는다(멈춘 시도가 쥐고 있어 영영 거짓이다).
 * @returns 바꾼 상태와 캠페인 id. 인수 조건이 맞지 않으면 null
 */
async function takeOverStuckAttempt(
  row: { id: string; company_id: string; lock_token: string },
): Promise<{ to: AgencySendStatus; campaignId: string | null } | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query(
      `SELECT dispatch_key FROM agency_send_requests
        WHERE id = $1::uuid AND lock_token = $2::uuid AND status = 'final_testing'
          AND requested_at <= NOW() - ($3::int * INTERVAL '1 minute')
          AND lock_at < NOW() - ($4::int * INTERVAL '1 minute')
        FOR UPDATE`,
      [row.id, row.lock_token, ATTEMPT_STUCK_AFTER_DUE_MINUTES, LOCK_STALE_MINUTES],
    );
    if (locked.rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }
    const dispatchKey: string | null = locked.rows[0].dispatch_key;
    const camp = dispatchKey
      ? await client.query(
          `SELECT id, status, send_phase, sent_count FROM campaigns
            WHERE staging_id = $1::uuid AND company_id = $2::uuid
            ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
          [dispatchKey, row.company_id],
        )
      : { rows: [] as any[] };
    const found = classifyAttemptCampaign(camp.rows[0]);
    let to: AgencySendStatus;
    if (found.kind === 'live') {
      to = 'queued';
      await client.query(
        `UPDATE agency_send_requests
            SET status = 'queued', campaign_id = $2::uuid, queued_at = NOW(), lock_at = NULL, lock_token = NULL,
                revision = revision + 1, updated_at = NOW()
          WHERE id = $1::uuid`,
        [row.id, found.id],
      );
    } else {
      if (dispatchKey && (!found.id || found.phase === 'preparing')) {
        await client.query(`DELETE FROM campaign_send_staging WHERE staging_id = $1::uuid`, [dispatchKey]);
      }
      to = found.id ? 'expired' : (lockRecoveryStatus('final_testing') ?? 'approved');
      await client.query(
        `UPDATE agency_send_requests
            SET status = $2, campaign_id = COALESCE($3::uuid, campaign_id),
                expired_at = CASE WHEN $2 = 'expired' THEN NOW() ELSE expired_at END,
                lock_at = NULL, lock_token = NULL, revision = revision + 1, updated_at = NOW()
          WHERE id = $1::uuid`,
        [row.id, to, found.id],
      );
    }
    await client.query('COMMIT');
    return { to, campaignId: found.id };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * 멈춘 예약 시도를 인수했을 때 운영자에게 알린다(붙잡힌 연결·약속은 재시작 전까지 남는다).
 * ★ 2026-11-02 설계 §17-4 A3 — 접수마다 한 항목(옛: 공용 키 6시간 = 재시작 뒤 6시간 안에 또 멈춘 시도는 알리지 않았다) ·
 *   인수 뒤에 넣는다(인수와 넣기 사이에 프로세스가 죽으면 그 재기동이 붙잡힌 연결을 이미 푼다) · 보내기는 기다리지 않는다.
 */
export function alertStuckAttempt(requestId: string): void {
  void alertPassFailures({
    pass: 'agency-dispatch-stuck',
    title: '대행발송 예약 시도가 끝나지 않아 멈춘 것으로 처리했습니다.',
    action: '붙잡힌 연결이 남아 있을 수 있습니다. 서버 로그를 확인하고 백엔드를 재시작해 주세요.',
    failures: [{ companyId: null, key: requestId, error: `예약 시각이 ${ATTEMPT_STUCK_AFTER_DUE_MINUTES}분 넘게 지난 시도` }],
  }).catch(() => undefined);   // 경보 실패가 복구를 멈추게 두지 않는다
}

async function runLockRecovery(): Promise<void> {
  const rows = await query(
    `SELECT id, company_id, status, lock_at, lock_token, campaign_id, dispatch_key, requested_at FROM agency_send_requests
      WHERE status IN ('testing','final_testing')
        -- ★ 2026-10-25 원장 #5 — 늦음 판정을 SQL 에(LIMIT 앞) · 오래 잡힌 순(옛: 순서 없는 LIMIT 50 · 진행 중 행 50개가 자리를 차지하면 멈춘 건 복구 0)
        --   JS 판정(isLockStale)과 같은 식 · 같은 상수
        AND (lock_at IS NULL OR lock_at < NOW() - ($1 || ' minutes')::interval)
      ORDER BY lock_at ASC NULLS FIRST, id
      LIMIT 50`,
    [String(LOCK_STALE_MINUTES)],
  );
  const now = new Date();
  for (const row of rows.rows) {
    // ★2026-09-13(3) 행 격리: 한 행의 조회·UPDATE가 던져도(풀 대기 초과 등) 다음 행과 같은 tick의 뒤 단계는 돈다.
    try {
      if (!isLockStale(row.status, row.lock_at ? new Date(row.lock_at) : null, now)) continue;

      // ⛔ ★2026-09-13(2) 아래 상태 변경 두 곳은 **시도 키 잠금이 비어 있을 때만** 바꾼다(`onlyIfAttemptIdle` · Codex 3R medium ·
      //   워크플로 3R medium 2건 · 소유권 경합이 두 번째라 구조로 고쳤다). lock_at은 선점 때 한 번 찍힐 뿐이라, 30분을 넘긴
      //   **살아 있는** 시도도 여기 걸린다. 그 시도는 시도 키 advisory lock을 쥔 채 "소유권 확인 → 캠페인 생성"을 한다(불변 26).
      //   복구가 그 잠금을 보지 않으면 ①두 줄 사이에 끼어들어 토큰을 비우고, 만료·재예약이 이어지면 대조가 못 찾는 캠페인이
      //   생긴다(두 벌 발송) ②정상 시도가 생성 직전 소유권 판정에 걸려 제시간에 나가지 못한다 ③과금 중(preparing) 캠페인을
      //   멈춘 것으로 보고 만료시켜 대조가 살아난 캠페인을 회수한다. 프로세스가 죽으면 세션 잠금이 풀리므로 멈춘 건 복구는 종전대로 돈다.
      // ⛔ 같은 프로세스에서 이 접수의 시도가 아직 돌고 있으면 **캠페인 조회 전에** 건너뛴다(★2026-09-13(2) Codex 4R·5R medium · 워크플로 4R·5R).
      //   잠금 연결만 끊기면 세션 잠금은 풀리지만 본문은 계속 돈다(`onLockClientError`는 표시만 한다) → 잠금 조건만으로는 살아 있는 시도를 못 알아본다.
      //   ⛔ 판단은 **접수 id**로 한다. 조회 때 읽은 `dispatch_key`로 보면, 키가 비어 있던 건이 복구가 앞 행을 처리하는 사이 시도를 시작했을 때 놓친다.
      //   이 줄은 헛일(캠페인 조회)을 줄이는 자리이고, 막는 자리는 상태를 바꾸기 직전(`setStatus` `onlyIfAttemptIdle`)이다.
      //   이미 소유권을 쥔 워커는 선점 없이 곧바로 시도를 시작할 수 있어, 복구가 캠페인을 조회하는 사이에도 시도가 새로 생긴다(워크플로 5R).
      const inFlight = isRequestInFlight(String(row.id));
      // ★2026-09-13(3) 멈춘 시도 인수(불변 26 수용 위험 제거): 진행 중이어도 예약 시각이 30분 넘게 지난 final_testing은
      //   제시간 발송이 이미 불가능하고 시도가 멈춘 것이다. 종전에는 영영 건너뛰어 복구도 만료 안내도 없었다.
      //   인수는 접수 행을 잠그는 트랜잭션 하나이고(takeOverStuckAttempt), 배관 활성화가 같은 접수 행 잠금으로 토큰을 다시 봐
      //   멈춘 시도가 깨어나도 지난 시각으로 나가지 않는다.
      const stuck = inFlight && row.status === 'final_testing' && isAttemptStuck(new Date(row.requested_at), now);
      if (inFlight && !stuck) continue;
      if (stuck) {
        const taken = await takeOverStuckAttempt(row);
        if (!taken) continue;
        await logEvent(row.id, 'dispatch_stuck_recovered', { from: row.status, to: taken.to, campaignId: taken.campaignId });
        alertStuckAttempt(String(row.id));
        console.warn(`${LOG} 멈춘 시도 인수 request=${row.id} ${row.status} → ${taken.to}`);
        continue;
      }

      // ⛔ 예약을 이미 만든 건은 잡기 전 상태로 되돌리지 않는다 — 되돌리면 다음 tick이 한 벌 더 만든다.
      //   원장의 `campaign_id`가 비어 있어도 캠페인은 있을 수 있다(적은 직후 죽는 창). 시도 키로 한 번 더 본다.
      // 근거는 시도 키 하나다. 원장의 `campaign_id`가 비어 있어도 캠페인은 있을 수 있다.
      const found = await inspectAttemptCampaign(row.company_id, row.dispatch_key);
      if (found.id) {
        // 살아 있으면 예약 완료로, 더 나가지 않으면 미발송으로 맞춘다(실패해도 대조가 다시 본다).
        const to = found.kind === 'live' ? 'queued' : 'expired';
        const extra = found.kind === 'live'
          ? { ...RELEASE, campaign_id: found.id, queued_at: new Date() }
          : { ...RELEASE, campaign_id: found.id, expired_at: new Date() };
        if (!await setStatus(row.id, to, extra, row.lock_token, { onlyIfAttemptIdle: true })) continue;
        await logEvent(row.id, 'lock_recovered', { from: row.status, to, campaignId: found.id });
        console.warn(`${LOG} 멈춘 건 복구 request=${row.id} ${row.status} → ${to}(예약 있음)`);
        continue;
      }

      const back = lockRecoveryStatus(row.status);
      if (!back) continue;
      // ⛔ 관찰한 소유권 토큰을 조건에 넣는다 — 그 사이 원래 핸들러가 끝냈으면 되돌리지 않는다.
      if (!await setStatus(row.id, back, { ...RELEASE }, row.lock_token, { onlyIfAttemptIdle: true })) continue;
      await logEvent(row.id, 'lock_recovered', { from: row.status, to: back });
      console.warn(`${LOG} 멈춘 건 복구 request=${row.id} ${row.status} → ${back}`);
    } catch (err: any) {
      console.error(`${LOG} lock 복구 실패 request=${row.id}:`, err?.message || err);
    }
  }
}

// ────────────── 진입 ──────────────

/** 단계가 이만큼 넘게 한 번도 끝나지 않으면 알린다(lock 만료와 같은 30분) */
const STAGE_STALL_ALERT_MINUTES = LOCK_STALE_MINUTES;

/**
 * ★2026-09-13(3) tick 단계 겹침 가드(B-0825-7). **같은 단계끼리만** 막는다.
 * tick 전체를 막으면 긴 1차 검사 동안 취소 마무리·만료·대조·당일 재검사가 멈추고, 적재 여유 10분 안에 되돌아온 건이 만료된다.
 * 서로 다른 단계의 겹침은 종전과 같다(대상 상태가 다르거나 CAS다). 건너뛴 단계는 앞 실행이 끝난 직후 한 번 더 돈다.
 * ⛔ 즉시 진입점(trigger*)은 이 가드를 보지 않는다(승인·접수 직후 진입이 막히면 적재 마감을 놓친다 · 중복은 선점 CAS·시도 키 잠금이 막는다).
 * ⛔ 오래 걸린다고 가드를 풀지 않는다(알리기만 한다).
 */
const tickStages = createStageGuard((name, ms) => {
  console.warn(`${LOG} 앞 tick의 ${name} 단계가 ${Math.round(ms / 1000)}초째 돌고 있어 끝난 뒤 이어서 돈다`);
  if (ms > STAGE_STALL_ALERT_MINUTES * 60000) {
    sendSystemAlert({
      companyId: null,
      dedupKey: `agency-worker-stage-stall:${name}`,
      title: '대행발송 워커 단계가 30분 넘게 끝나지 않았습니다.',
      details: [`단계: ${name}`, `경과: ${Math.round(ms / 60000)}분`],
      action: '이 단계는 끝날 때까지 다시 돌지 않습니다. 서버 로그를 확인하고 필요하면 백엔드를 재시작해 주세요.',
    }).catch(() => {});
  }
});

export async function runAgencySendWorker(): Promise<void> {
  // ★2026-09-13(3) 단계 격리: 한 단계가 던져도 같은 tick의 뒤 단계(특히 안전망인 대조)는 돈다. 순서는 종전 그대로다.
  const stages: Array<[string, () => Promise<void>]> = [
    ['cancelSweep', () => runCancelSweep()],
    ['markDelivered', () => runMarkDelivered()],
    ['lockRecovery', () => runLockRecovery()],
    ['firstTest', () => runFirstTest()],
    ['finalTest', () => runFinalTest()],
    ['expire', () => runExpire()],
    ['reconcile', () => runReconcile()],
  ];
  for (const [name, run] of stages) {
    try {
      await tickStages.run(name, run);
    } catch (err: any) {
      // 테이블·컬럼이 아직 없으면(마이그레이션 전) 조용히 tick을 끝낸다.
      // ⛔ 컬럼도 함께 본다 — 테이블만 보면 신규 컬럼(`dispatch_key`) 배포 직후 tick이 5분마다 에러를 쌓는다.
      if (isMissingSchemaError(err)) {
        console.warn(`${LOG} 원장이 아직 준비되지 않았다(마이그레이션 대기):`, String(err?.message || ''));
        return;
      }
      console.error(`${LOG} ${name} 단계 실패(다음 단계는 계속):`, err);
    }
  }
}

/**
 * 승인 직후 예약을 만드는 즉시 진입점(★ 2026-08-23 신설).
 *
 * 재승인은 남은 시간이 짧다. 다음 tick(최대 5분)을 기다리면 그 사이에 만료 기준을 지나
 * "승인했는데 나가지 않은 건"이 생긴다. 1차 검사는 여기서 돌리지 않는다(몇 분씩 걸린다).
 * fire and forget — 실패해도 정기 tick이 다시 맡는다.
 */
export function triggerAgencySendDispatch(requestId: string): void {
  // ⛔ 전역 배치가 아니라 **그 건만** 집는다. 배치로 돌리면 앞자리 다섯 건에 가려 방금 승인한 건이 밀린다.
  runFinalTest(requestId).catch((err: any) => {
    console.error(`${LOG} 승인 직후 예약 시도 실패(정기 tick이 다시 맡는다) request=${requestId}:`, err?.message || err);
  });
}

/**
 * 접수 직후 1차 검사를 바로 시작하는 즉시 진입점(★2026-08-26(6) 신설).
 *
 * 리드타임 하한이 40분으로 내려오면서 **워커 주기 5분이 곧 승인 시간 5분**이 됐다. 접수한 그 순간
 * 검사를 시작하면 그 5분이 담당자에게 돌아간다. 승인 직후 예약(`triggerAgencySendDispatch`)과 같은 형태다.
 * fire and forget — 실패해도 정기 tick의 A단계가 다시 맡는다(선점이 CAS라 중복 실행도 한쪽만 잡는다).
 */
export function triggerAgencySendFirstTest(requestId: string): void {
  runFirstTest(requestId).catch((err: any) => {
    console.error(`${LOG} 접수 직후 검사 시도 실패(정기 tick이 다시 맡는다) request=${requestId}:`, err?.message || err);
  });
}

export function startAgencySendWorker(): void {
  setInterval(() => { void runAgencySendWorker(); }, TICK_MS);
  // ★ 2026-11-21 C150(R89 넓힘) — 보류 감시(검사가 굳은 보류 접수를 30초 안에 다시 집는다 · 표 · 칸이 없으면 다음 주기)
  setInterval(() => {
    void wakeResolvedSpamHolds().catch((err: any) => {
      if (!isMissingSchemaError(err)) console.warn(`${LOG} 보류 감시 실패(다음 주기):`, err?.message || err);
    });
  }, SPAM_HOLD_WAKE_MS);
  console.log(`${LOG} 시작 (${TICK_MS / 60000}분 주기 · 보류 감시 ${SPAM_HOLD_WAKE_MS / 1000}초)`);
}

/**
 * ★2026-10-18 축 4 — 시각 변경으로 승인 대기에 돌아온 건의 **승인 요청 안내만** 다시 보낸다(워커 A · B 의 승인 요청 + 촉박 분기 그대로 ·
 * 테스트 문자 · 「예약취소」 원문 제외 · 최종 검증 4). 새 링크 = 새 보낼 시각 기준 만료 · 24시간은 시각 변경 UPDATE 가 다시 시작했다.
 * ⛔ 던지지 않는다(조작은 이미 커밋됐다 · 안내 실패는 이력에만) · 상태가 승인 대기가 아니면 보내지 않는다(그 사이 바뀌었다).
 */
export async function sendAgencyApprovalRequest(requestId: string, opts: { withTest?: boolean; version?: number } = {}): Promise<void> {
  try {
    const r = await query(`SELECT * FROM agency_send_requests WHERE id = $1::uuid`, [requestId]);
    const row = r.rows[0];
    if (!row || row.status !== 'awaiting_approval') return;
    // ★ 2026-11-24 부른 쪽이 커밋한 버전이 아니면 보내지 않는다(그 사이 바뀐 쪽이 자기 안내를 낸다 · Codex 구현 1R #3)
    if (opts.version !== undefined && Number(row.content_version) !== opts.version) return;
    // ★ 2026-11-24 그대로 보내기를 고른 버전 = 통과한 것처럼 쓰지 않는다(Codex 구현 1R #4 · 시각 변경 뒤 다시 보내는 승인 요청도 같은 판정)
    const overridden = await isSpamOverriddenVersion(String(row.id), Number(row.content_version));
    // ★ 2026-11-27 C167-C — 시각을 바꿔 승인 대기로 돌아온 고친 글도 무엇이 막혔는지 · 그대로 승인 길을 함께(이 행으로 같은 판정)
    const rewrite = agencyRewriteOf(spamOverrideOf(row), agencyActions('link', row).reschedule.ok);
    const label = shortLabel(row.file_name || row.original_content);
    const whenText = formatWhen(new Date(row.requested_at));
    if (isApprovalExpired('awaiting_approval', new Date(row.requested_at), new Date(),
      row.final_test_at ? new Date(row.final_test_at) : null, row.approval_requested_at ? new Date(row.approval_requested_at) : null)) {
      await notifyManager({
        companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(row),
        title: '[대행발송] 시각 확인 요청',
        text: buildTooTightNotify({ label, whenText, overridden }),
      });
      return;
    }
    // ★ 2026-11-24 「그대로 보내기」 = 승인 전에 실물 테스트 문자(통과 갈래와 같은 모양 · 담당자는 이 문자를 보고 승인한다)
    if (opts.withTest) {
      const sample = await buildSample({ ...row, current_content: row.current_content });
      const images = Array.isArray(row.mms_image_paths) ? row.mms_image_paths : [];
      await sendManagerTest({
        companyId: row.company_id, requestId: row.id, createdBy: row.created_by,
        phones: managerPhonesOf(row), callback: row.callback_number,
        text: sample.text, subject: sample.subject || '[대행발송] 테스트',
        messageType: row.message_type, mmsImages: images,
      });
    }
    // ★ 2026-11-24 링크 = 이 문자가 말하는 버전 · 시각 · 상태 그대로일 때만(테스트 문자를 기다리는 사이 바뀌었으면 옛 문자에 새 링크를 싣지 않는다 · Codex 구현 1R #3)
    const linkRow = await freshLinkFields(row.id);
    if (!linkRow || linkRow.status !== 'awaiting_approval' || Number(linkRow.content_version) !== Number(row.content_version)
      || new Date(linkRow.requested_at).getTime() !== new Date(row.requested_at).getTime()) {
      await logEvent(row.id, 'approval_request_skipped', { reason: 'changed', version: Number(row.content_version) });
      return;
    }
    const spellCount = await readAgencySpellCount(row.id);
    const count = Number(row.recipient_count || 0);
    const charLines = await readAgencyCharLines(row.id);
    // ★ 2026-11-13 C130 — 판정 글 = 지금 승인 대상 글(행의 current_content · 이 갈래는 테스트 문자를 다시 보내지 않는다 · 설계서 §4① A7)
    const optOutLine = agencyOptOutSmsLine({ content: row.current_content, isAd: agencyAdTextApplies({ isAd: row.is_ad, adText: row.ad_text }) });
    // ★ 2026-11-25 채우지 않은 자리 한 줄(판정 글 = 지금 승인 대상 글 · 설계서 §5-4)
    const blankLine = agencyBlankApprovalLine(findAgencyBlanks(row.current_content));
    const balanceLine = await balanceShortLineOf(row);   // ★ 2026-12-14 C187 D4
    const overlapLine = await agencyOverlapNoticeLine(row);   // ★ 2026-12-16 C191 같은 날 겹치는 접수 한 줄
    await notifyManager({
      companyId: row.company_id, requestId: row.id, phones: managerPhonesOf(linkRow),
      title: '[대행발송] 승인 요청',
      text: buildPassedNotify({ label, whenText, count, spellCount, charLines, optOutLine, overridden, blankLine, rewrite, balanceLine, overlapLine }),
      perPhoneTexts: await buildApproveTexts(managerPhonesOf(linkRow), (approveUrl) =>
        buildPassedNotify({ label, whenText, count, approveUrl, spellCount, charLines, optOutLine, overridden, blankLine, rewrite, balanceLine, overlapLine }),
        row.company_id, row.id, linkRow, row.created_by ?? null),
    });
  } catch (err: any) {
    console.error(`${LOG} 승인 요청 다시 보내기 실패 request=${requestId}:`, err?.message || err);
    await logEvent(requestId, 'notify_failed', { error: String(err?.message || ''), kind: 'approval-request' }).catch(() => {});
  }
}
