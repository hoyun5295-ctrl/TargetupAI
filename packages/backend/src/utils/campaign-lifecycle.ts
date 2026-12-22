// utils/campaign-lifecycle.ts
// ★ 메시징 컨트롤타워 — 캠페인 생명주기 관리 (취소 + 결과 동기화)
// 모든 라우트(campaigns.ts, manage-scheduled.ts, admin.ts 등)는
// 이 모듈의 함수를 통해 캠페인 상태를 변경한다.
// sms-queue.ts + prepaid.ts를 import하여 사용.

import { query } from '../config/database';
import { isInSendChangeLock, SEND_CHANGE_LOCK_MINUTES } from './campaign-validation';
import {
  getCompanySmsTablesWithLogs, getCampaignQueueTables, getCampaignSmsTablesWide, mergeLineTables,
  smsCountAll, smsExecAll, smsCampaignCountsSafe,
  type CampaignAggCounts,
} from './sms-queue';
// ★ 2026-07-30 브랜드 SMSQ 합류 — 환불 유형 축(BRAND vs message_type)은 CT 판정 하나만 쓴다
import { resolveRefundAxes } from './billing-types';
import { prepaidRefund, REFUND_KEYS } from './prepaid';
import { SUCCESS_CODES, PENDING_CODES } from './sms-result-map';
import { getSourceRef, updateTrainingMetrics } from './training-logger';
// ★ 2026-08-11 자기 개선 루프 Phase 0 — 문자 클릭을 문안 학습 원장에 환류(CT가 합계를 소유).
import { getCampaignClickTotal } from './short-url';
// ★ 2026-08-04: sweep 대상 캠페인 상태 CT — mysql-refund-sweeper와 같은 집합을 본다
import { SWEEPABLE_CAMPAIGN_STATUS_SQL } from './campaign-sweep-scope';
import { DIRECT_PIPELINE_SEND_TYPES_SQL } from './send-type-axis';
import { isLoadingSendPhase, isLoadStopped, LOAD_CANCEL_FLAG } from './load-cancel';
// ★ 2026-09-26 한줄로 V2 F35(Codex 4차 1R A) — 취소 결말·정산 공용 CT(재시도 워커와 같은 판정)
import { countCampaignStartedRows, settleCancelOutcome, campaignRefDates, CANCEL_SETTLE_MODE } from './cancel-settle';
import { countPicked, countStoppable, deleteStoppable, splitBitoTables } from './queue-stoppable';
import { recordStopCandidates } from './campaign-stop';
import { withCancelObligationLock } from './keyed-lock';

// ===== 예약 캠페인 자동 정리 (D145 P0) =====

/**
 * scheduled_at 지난 status='scheduled' 캠페인을 MySQL count 기반 'completed'/'failed'로 정리.
 * 사용자/공용/슈퍼관리자 모든 발송 관련 라우트에서 동일 호출 → 정합성 보장.
 *
 * D145 P0+ (2026-05-07): idempotent 환불 패턴.
 *  - 호출측은 누적 failCount 그대로 prepaidRefund에 전달 (delta 계산 폐기)
 *  - 함수가 alreadyRefunded와 비교해 차이만 환불 (idempotency 함수 측 보장)
 *  - 같은 count 반복 = 자동 차단 / fail 증가 = 자동 보정 / 차감 한도 안전망 = 무한환불 0%
 */
export interface CleanupScheduledFilter {
  companyId?: string;      // null이면 전체 회사 (슈퍼관리자)
  userId?: string;          // company_user 본인 캠페인만
  filterUserId?: string;    // company_admin이 보는 특정 사용자
}

export async function cleanupScheduledCampaigns(filter: CleanupScheduledFilter = {}): Promise<{ cleaned: number }> {
  let cleaned = 0;

  // ★ 2026-09-27 한줄로 V2 m118 — 테이블 해석(getCampaignSmsTablesWide)에 필요한 칸을 함께 읽는다(작성자 · 적재 기록 · 기준 시각).
  let sql = `SELECT id, company_id, created_by, scheduled_at, sent_at, created_at, send_config, send_channel, message_type FROM campaigns
             WHERE status = 'scheduled' AND scheduled_at < NOW()`;
  const params: any[] = [];

  if (filter.companyId) {
    params.push(filter.companyId);
    sql += ` AND company_id = $${params.length}`;
  }
  if (filter.userId) {
    params.push(filter.userId);
    sql += ` AND created_by = $${params.length}`;
  }
  if (filter.filterUserId) {
    params.push(filter.filterUserId);
    sql += ` AND created_by = $${params.length}`;
  }

  const targets = await query(sql, params);

  for (const camp of targets.rows) {
    try {
      // ★ 2026-09-27 한줄로 V2 m118 — 캠페인이 실제로 적재한 테이블(sentTables) ∪ 회사 전 라인으로 센다(「없다」를 판정하는 자리).
      //   회사 라인만 보면 적재 뒤 라인이 바뀐 캠페인이 0건 → 10분 뒤 failed · sent_count 0 → 후불 청구에서 빠졌다.
      //   (Codex LINE 1R) 기준일은 예약 시각이다 — 대량 워커는 예약도 적재 시각을 sent_at에 적어, sent_at 기준이면
      //   먼 예약의 발송 월 이력을 놓친다. 기존 범위(회사 라인 당월·전월)도 그대로 합친다(범위가 좁아지지 않게).
      const tablesWithLogs = mergeLineTables(
        await getCompanySmsTablesWithLogs(camp.company_id),
        await getCampaignSmsTablesWide(camp.company_id, { ...camp, sent_at: null }),
      );
      // ★ 2026-06-11 정합성 100% 산식 — 이력=결과/라이브=대기 분리 (이동 중 이중 카운트 차단)
      const counts = (await smsCampaignCountsSafe(tablesWithLogs, [camp.id])).get(camp.id);
      const sentCount = counts?.total || 0;
      const successCount = counts?.success || 0;
      const failCount = counts?.fail || 0;
      const newStatus = sentCount === 0 ? 'failed' : 'completed';

      // ★ 2026-06-10: 0건 failed 확정 유예 — 발송시각 +10분까지는 보류하고 다음 사이클 재판정.
      //   큐 적재/송출 직후 경합이나 라인 캐시 시점 차로 0건이 잡혀 정상 발송이 failed로 굳던 오판 차단.
      //   (시세이도·에이치피오 6/4~6/6 — 발송은 사용자 라인, 판정은 회사 라인 0건 조회가 결합된 사례)
      if (sentCount === 0 && new Date(camp.scheduled_at).getTime() > Date.now() - 10 * 60 * 1000) {
        continue;
      }

      // ★ D145 P0+ (2026-05-07): idempotent 환불 패턴 — 호출측은 누적 failCount 그대로 보냄
      //   prepaidRefund 함수가 alreadyRefunded와 비교해 차이만 환불 (idempotency 함수 측 보장)
      //   delta 계산 폐기 — 호출/함수 의미 일치 + 누락 사고 자동 보정
      // ★ 2026-09-27 한줄로 V2 m096 — 예약 상태일 때만 바꾼다(후보를 고른 뒤 MySQL을 세는 사이 취소되면 completed로 되돌렸다 →
      //   스위퍼 미적재 환불 뒤 회수). 못 바꿨으면 이 캠페인은 다른 경로(취소 정산)가 가졌다 — 환불도 하지 않고 다음으로.
      const moved = await query(
        // ★ 2026-11-01 B-1101-4 · R37 — 적재 수는 읽기로 내리지 않는다(적재 경로가 적은 값 · 읽기가 일부를 못 보면 미적재 환불이 된다).
        `UPDATE campaigns SET status = $1, sent_count = GREATEST(COALESCE(sent_count, 0), $2::int), success_count = $3, fail_count = $4,
         sent_at = COALESCE(sent_at, scheduled_at, NOW()), updated_at = NOW() WHERE id = $5 AND status = 'scheduled'`,
        [newStatus, sentCount, successCount, failCount, camp.id]
      );
      if ((moved.rowCount ?? 0) === 0) continue;

      // ★ 2026-07-30 적대검증 수용 — 브랜드 F행이 집계에 합류해 환불 축(BRAND vs message_type)을 가른다.
      //   both는 F/비F 실패를 각자 원장으로(섞으면 성공한 문자 원장이 환불되고 BRAND 원장이 남는다).
      if (failCount > 0 && camp.message_type) {
        for (const axis of resolveRefundAxes(camp.send_channel, camp.message_type)) {
          const axisFail = axis.scope === 'all'
            ? failCount
            : Number((await smsCampaignCountsSafe(tablesWithLogs, [camp.id], 'app_etc1', axis.scope)).get(camp.id)?.fail || 0);
          if (axisFail > 0) {
            await prepaidRefund(camp.company_id, axisFail, axis.type, camp.id, '발송 실패 환불', 'campaign', { refundKey: REFUND_KEYS.FAIL });
          }
        }
      }

      cleaned++;
    } catch (err: any) {
      console.error(`[cleanup-scheduled] campaign ${camp.id} 처리 에러:`, err.message);
    }
  }

  return { cleaned };
}

// ===== 실행 행 종결 =====

/**
 * ★ CT: 시작만 하고 못 나간 실행 행을 **실패로 종결**한다 (2026-08-17 신설)
 *
 * 발송 라우트는 `campaign_runs` 행(= 실행 선점 표시)을 먼저 만들고 그 뒤에 실패할 수 있는 일을 한다.
 * 그 실패 경로가 행을 그대로 두면 `status='sending'`이 남고, 발송 라우트 앞머리의 중복 발송 방지 검사
 * (`status IN ('sending','scheduled')`)가 그 행을 보고 **그 캠페인의 이후 발송을 영구히 막는다.**
 * 자동 청소도 없다 — `syncCampaignResults`는 실적(성공·실패·대기)이 하나라도 있어야 상태를 옮기는데
 * 적재가 0건이라 조건에 안 걸리고, 7일이 지나면 조회 창에서도 빠진다.
 * 실측 사고 형태: **잔액이 부족해 한 번 막힌 캠페인은 충전한 뒤에도 발송할 수 없다.**
 *
 * 왜 DELETE가 아니라 상태 전이인가 — 시도한 이력은 남아야 한다(같은 이유로 취소도 `cancelled`로 남긴다).
 * `'failed'`는 신설 값이 아니라 이 테이블이 이미 쓰는 값이고, 중복 검사·결과 동기화 대상 어디에도
 * 걸리지 않으며 청구는 `'completed'`만 센다.
 *
 * ⛔ 호출부에서 UPDATE를 직접 쓰지 마라 — 실패 경로가 하나 늘 때마다 같은 SQL이 복제되고,
 *   그중 하나를 빠뜨리는 순간 그 경로가 다시 캠페인을 잠근다.
 */
export async function failCampaignRun(runId: string, reason: string): Promise<void> {
  if (!runId) return;
  try {
    await query(
      `UPDATE campaign_runs
          SET status = 'failed',
              completed_at = COALESCE(completed_at, NOW())
        WHERE id = $1
          AND status IN ('sending', 'scheduled')`,
      [runId]
    );
  } catch (err: any) {
    // 종결 실패가 원래의 거절 응답을 덮으면 사용자는 다른 이유를 보게 된다 — 삼키되 흔적은 남긴다.
    console.error(`[campaign-run] 실행 행 종결 실패 run=${runId} (${reason}):`, err?.message || err);
  }
}

// ===== 캠페인 취소 =====

export interface CancelCampaignResult {
  success: boolean;
  error?: string;
  tooLate?: boolean;
  /**
   * ★2026-08-28 큐에 막을 것이 하나도 없었다 = **이미 전량 나갔다**(대기 0 · 픽업 0).
   * `success`는 true다(할 일이 없었을 뿐 실패가 아니다). 호출부는 이 값으로
   * "취소했다"와 "이미 나가서 취소할 것이 없었다"를 갈라 사용자에게 사실대로 말해야 한다.
   */
  alreadySent?: boolean;
  /**
   * ★2026-09-26 한줄로 V2 F10·F31·F32 — 이 캠페인은 **앞선 취소가 이미 적재를 멈췄다**(적재 중단 표식).
   * 큐가 비어 있는 이유가 "나가서"가 아니라 "우리가 멈춰서"다 → `alreadySent`가 아니다.
   * 대조 워커는 같은 캠페인을 매 주기 다시 중화하므로 이 값으로 반복 기록을 건너뛴다.
   */
  stoppedEarlier?: boolean;
  /**
   * ★2026-09-26 한줄로 V2 F35(Codex 4차 2R) — 적재 중이라 **결말은 적재를 멈춘 워커가 정한다**(취소 접수 · 적재 중단 표식 · 대기 삭제까지 끝남).
   * 아직 들어오는 청크가 있을 수 있어 이 시점의 사실로 "취소 확정"을 하면 늦게 적재·픽업된 발송이 청구에서 빠진다.
   */
  deferred?: boolean;
  /** ★ 2026-12-22 C201 — 지우기까지는 끝났고 환불이 남았다(재시도 일꾼이 같은 정산을 이어 간다) */
  refundPending?: boolean;
  /** 실제로 지운 행 수(앞에서 센 수가 아니다) */
  cancelledCount: number;
  refundedAmount: number;
}

/**
 * 캠페인 예약 취소 — MySQL 큐 삭제 + PG 상태 변경 + 선불 환불
 * campaigns.ts와 manage-scheduled.ts 모두 이 함수를 호출한다.
 *
 * @param campaignId - 캠페인 ID
 * @param companyId - 회사 ID
 * @param options.reason - 취소 사유 (optional)
 * @param options.cancelledBy - 취소자 ID (optional)
 * @param options.cancelledByType - 취소자 유형 (optional: 'super_admin' | 'company_admin' | 'company_user')
 * @param options.skipTimeCheck - 15분 이내 체크 스킵 여부 (관리자용)
 */
export async function cancelCampaign(
  campaignId: string,
  companyId: string,
  options: {
    reason?: string;
    cancelledBy?: string;
    cancelledByType?: string;
    skipTimeCheck?: boolean;
    /**
     * **상태 문(scheduled · draft)만 연다** — 적재가 끝난(completed) 캠페인도 멈출 수 있게 한다(대행 취소 · 남은 건 멈추기).
     * 적재가 끝난 것은 "우리 배관이 끝났나"이지 "고객에게 갔나"가 아니다(0828 대행 예약을 취소할 방법이 없던 접수).
     * ★ 2026-12-22 C201 D1-2 — 결말 · 환불은 다른 취소와 같은 한 길(settleCancelOutcome)이 정한다:
     *   나간 행이 있으면 상태를 지켜 청구에 남기고 멈춘 몫만 환불 · 아무것도 안 나갔으면 취소 확정 + 전액.
     */
    queueOnly?: boolean;
    /** ★ 2026-12-22 C201 D1-6 남은 건 멈추기 — 지우기 전에 멈출 행을 명단에 적고(못 적으면 지우지 않음) 집힌 행에 9999 를 찍지 않는다(이미 나가는 행의 결과를 덮지 않게) */
    recordStopped?: boolean;
  } = {}
): Promise<CancelCampaignResult> {
  const { reason, cancelledBy, cancelledByType, skipTimeCheck = false, queueOnly = false, recordStopped = false } = options;

  // 1. 캠페인 확인
  const campaign = await query(
    `SELECT * FROM campaigns WHERE id = $1 AND company_id = $2`,
    [campaignId, companyId]
  );

  if (campaign.rows.length === 0) {
    return { success: false, error: '캠페인을 찾을 수 없습니다', cancelledCount: 0, refundedAmount: 0 };
  }

  const camp = campaign.rows[0];

  // ★ D95: draft 상태도 취소 허용 (회신번호 확인 모달 취소 시 orphan draft 정리)
  // ★ 2026-08-28 `queueOnly`는 이 게이트를 지난다 — 적재가 끝난(`completed`) 예약도 **큐에 남아 있으면
  //   막을 수 있어야 한다.** 상태는 "우리 배관이 끝났나"를 말할 뿐 "고객에게 갔나"가 아니다.
  //   ⛔ 단 이미 취소된 건은 그대로 막는다(중복 취소는 환불을 두 번 만든다).
  if (camp.status === 'cancelled') {
    return { success: false, error: '이미 취소된 캠페인입니다', cancelledCount: 0, refundedAmount: 0 };
  }
  if (!queueOnly && camp.status !== 'scheduled' && camp.status !== 'draft') {
    return { success: false, error: '취소 가능한 상태가 아닙니다', cancelledCount: 0, refundedAmount: 0 };
  }

  // ★ 2026-09-26 한줄로 V2 F35 — 예약 시각이 지났는가(아래 발송 시작 판정에 쓴다).
  const scheduledPassed = !!camp.scheduled_at && new Date(camp.scheduled_at).getTime() <= Date.now();

  // 2. 15분 이내 체크 (skipTimeCheck가 false이고, 미래 예약인 경우만)
  //   ★ 2026-10-19 판정 = 예약 시각 CT(campaign-validation `isInSendChangeLock` · 0분 초과 15분 미만 · 대행발송과 같은 함수 · 값 그대로)
  if (!skipTimeCheck && isInSendChangeLock(camp.scheduled_at)) {
    return { success: false, error: `발송 ${SEND_CHANGE_LOCK_MINUTES}분 전에는 취소할 수 없습니다`, tooLate: true, cancelledCount: 0, refundedAmount: 0 };
  }

  // ★ 2026-09-26 한줄로 V2 F35 — 예약 시각이 지났는데 아직 적재 중이면 적재되는 대로 나가고 있다 → 사용자 취소를 받지 않는다.
  //   아래 적재 중단 표식보다 **먼저** 거절한다(거절한 취소가 표식을 남기면 워커가 적재를 멈춰 버린다).
  if (!skipTimeCheck && !queueOnly && scheduledPassed && isLoadingSendPhase(camp.send_phase)) {
    return { success: false, error: '예약 시각이 지나 발송이 시작됐습니다. 이미 시작된 발송은 취소할 수 없습니다.', tooLate: true, cancelledCount: 0, refundedAmount: 0 };
  }

  const loading = isLoadingSendPhase(camp.send_phase);
  let loadStopped = false;
  // 앞선 취소가 이미 표식을 남겼다(그 뒤 워커가 멈추고 정산했을 수 있다) — 큐가 비어도 "이미 발송"이 아니다.
  const stoppedEarlier = queueOnly && !loading && isLoadStopped(null, camp.send_config?.[LOAD_CANCEL_FLAG]);

  /**
   * 취소 의무 = 「지운 뒤 남은 행으로 정산하라」 한 가지(CANCEL_SETTLE_MODE · ★ 2026-12-22 C201 D1-2). 큐를 건드리기 **전에** 남긴다 —
   *   지운 뒤 끊겨도 재시도 일꾼이 같은 정산(settleCancelOutcome)으로 이어받는다. 금액 · 건수는 적지 않는다(지우기 전에 센 수는 사실이 아니다).
   * 적재 중이면 적재 중단 표식을 **같은 UPDATE** 로 싣는다 — 워커가 표식을 보면 반드시 의무도 본다(Codex 4차 3R).
   * once = 표식이 이미 있으면 다시 쓰지 않고 updated_at 도 안 건드린다 — 대조 일꾼이 5분마다 부르는데, 그때마다 갱신되면
   *   끊긴 적재 복구(processing + 10분 무활동)가 영영 돌지 않는다(Codex 1R high).
   */
  const writeObligation = async (once: boolean): Promise<boolean> => {
    const patch = {
      refundPendingCancel: { mode: CANCEL_SETTLE_MODE, at: new Date().toISOString() },
      ...(loading ? { [LOAD_CANCEL_FLAG]: true } : {}),
      ...(recordStopped ? { stopped: { at: new Date().toISOString() } } : {}),
    };
    try {
      // 재시도 일꾼의 캠페인별 처리와 한 줄로 선다(취소 의무 잠금 CT · Codex 4차 5R)
      await withCancelObligationLock(campaignId, () => query(
        `UPDATE campaigns
            SET send_config = COALESCE(send_config, '{}'::jsonb) || $2::jsonb${once ? '' : ', updated_at = NOW()'}
          WHERE id = $1${once ? ` AND COALESCE((send_config->>'${LOAD_CANCEL_FLAG}')::boolean, false) = false` : ''}`,
        [campaignId, JSON.stringify(patch)],
      ));
      if (loading) loadStopped = true;
      return true;
    } catch (obligationErr: any) {
      console.error(`[취소] campaign ${campaignId} 취소 의무 기록 실패 — 취소 중단:`, obligationErr?.message || obligationErr);
      return false;
    }
  };
  // 큐를 아직 건드리지 않았으므로 여기서 멈추면 아무것도 바뀌지 않는다(재시도 가능)
  const notStarted = (): CancelCampaignResult => ({
    success: false, error: '취소 처리를 시작하지 못했습니다. 잠시 후 다시 시도해주세요.', cancelledCount: 0, refundedAmount: 0,
  });

  // ★ 2026-09-26 한줄로 V2 F10·F31·F32 — queueOnly는 상태를 안 바꾸므로 적재 워커가 취소를 모른다.
  //   적재가 끝나지 않았으면 **큐를 보기 전에** 표식을 남긴다 → 워커가 다음 확인 지점에서 적재를 멈추고 결말을 정한다.
  if (queueOnly && loading && !(await writeObligation(true))) return notStarted();

  // 3. MySQL 대기 중인 메시지 건수 확인
  // ★ 2026-06-11: 적재는 사용자 라인(direct-send-worker가 userId 전달)인데 취소는 회사 라인만 보던
  //   불일치로 DELETE 0건 → 예약 시각 실발송 사고(에이치피오 87,014건).
  //   발송 당시 기록(send_config.sentTables) 1순위 + 회사+사용자 전 라인 합집합에서 삭제.
  const cancelTables = await getCampaignQueueTables(companyId, camp.created_by || undefined, camp.send_config);
  // 이력 테이블을 셀 기준월(생성·예약) — 발송 시작 판정·취소 정산이 쓴다(CT).
  const refDates = campaignRefDates(camp);
  // ★ 2026-12-22 C201 D1-1 — 「멈출 수 있는 행」 판정은 queue-stoppable CT 하나(비토 라인은 넘어간 행도 상태가 100 이다).
  //   이 수는 문을 여닫는 데만 쓴다. 돈 · 적재 수 · 화면에 보이는 수는 전부 지운 뒤의 사실로 정한다.
  const stoppable = await countStoppable(cancelTables, campaignId);

  // ★ 2026-09-26 한줄로 V2 F35 — 예약 시각이 지나 발송이 시작된 캠페인은 사용자 취소를 받지 않는다(큐를 건드리기 전).
  //   15분 게이트는 "0 < 남은 분 < 15"만 막아, 시각이 지난 뒤(정리 워커가 상태를 바꾸기 전)엔 취소가 통과했다. 그 취소는 상태를
  //   'cancelled'로 바꿔 이미 나간 발송이 청구(status='completed')에서 빠지고, 픽업돼 멈춘 행·확정된 실패가 스위퍼(취소 제외)에서 빠졌다.
  //   시작 판정 = 이미 떠난 행(라이브 + 이력 — Codex 4차 1R: 분할 발송의 앞 회차는 이미 이력으로 넘어가 라이브만 보면 0이었다 ·
  //   ★ C201 비토는 보낼 시각이 된 행) · 적재 중은 위에서 먼저 거절했다.
  //   세고 지우는 사이의 픽업은 아래 결말 판정(CT)이 받는다.
  //   대행(queueOnly)은 접수 쪽이 시각을 막으므로 제외 · 슈퍼관리자(skipTimeCheck)는 비상 정지 수단 — 나간 행이 있으면
  //   아래 결말 판정이 취소 대신 발송 캠페인으로 넘겨 청구·정산을 지킨다.
  if (!skipTimeCheck && !queueOnly && scheduledPassed) {
    if ((await countCampaignStartedRows(companyId, camp.created_by || '', campaignId, cancelTables, refDates)) > 0) {
      return { success: false, error: '예약 시각이 지나 발송이 시작됐습니다. 이미 시작된 발송은 취소할 수 없습니다.', tooLate: true, cancelledCount: 0, refundedAmount: 0 };
    }
  }

  // 집힌 행(QTmsg)에 취소 표시 — 비토 표에는 찍지 않는다(넘어간 행의 결과를 덮으면 청구 · 통계가 틀린다 · C201) · 남은 건 멈추기에서도 안 찍는다.
  // ★ 2026-07-30 — 사전 카운트로 거르지 않고 항상 실행한다(세고 지우는 사이 집힌 행까지 막는다 · 0건이면 no-op).
  const markPicked = async (): Promise<number> => {
    if (!recordStopped) {
      const { qtmsg } = await splitBitoTables(cancelTables);
      await smsExecAll(qtmsg,
        `UPDATE SMSQ_SEND SET status_code = 9999 WHERE app_etc1 = ? AND status_code NOT IN (${SUCCESS_CODES.join(',')}) AND status_code != 100`,
        [campaignId]
      );
    }
    const picked = await countPicked(cancelTables, campaignId);
    if (picked > 0) console.warn(`[취소] campaign ${campaignId}: 에이전트가 이미 집은 행 ${picked}건`);
    return picked;
  };

  // 대행 · 대조 일꾼(5분마다)이 다시 부른 취소 — 멈출 것이 없으면 의무도 돈도 쓰지 않는다(앞선 의무가 남아 있으면 재시도 일꾼 몫).
  //   `alreadySent` = 멈춘 것도 집힌 것도 없다 = **막을 것이 없었다**(이미 전량 나갔다). 실패가 아니라 결과다 —
  //   호출부가 "취소했다"와 "이미 나갔다"를 갈라 말할 수 있게 한다.
  if (queueOnly && !loadStopped && stoppable === 0) {
    const picked = await markPicked();
    return { success: true, alreadySent: !stoppedEarlier && picked === 0, stoppedEarlier, cancelledCount: 0, refundedAmount: 0 };
  }

  // ★ C201 D1-6 — 멈출 행을 명단에 먼저 적는다. 못 적으면 아무것도 지우지 않는다.
  if (recordStopped) {
    try {
      await recordStopCandidates(cancelTables, campaignId);
    } catch (listErr: any) {
      if (listErr?.code === '42P01') throw listErr;   // 명단 표가 아직 없음 = 라우트가 503 으로 답한다(아무것도 안 지움)
      console.error(`[취소] campaign ${campaignId} 멈춘 명단 저장 실패 — 멈추지 않음:`, listErr?.message || listErr);
      return { success: false, error: '멈출 명단을 저장하지 못해 멈추지 않았습니다. 잠시 후 다시 시도해 주세요.', cancelledCount: 0, refundedAmount: 0 };
    }
  }
  if (!loadStopped && !(await writeObligation(false))) return notStarted();

  // 멈춘 수 = 실제로 지워진 행 수. 세고 지우는 사이 나간(시각이 된) 행은 지워지지 않는다.
  const deleted = await deleteStoppable(cancelTables, campaignId);
  const picked = await markPicked();

  // 5-1. ★ 2026-06-11 취소 검증 — 지운 뒤에도 멈출 수 있는 행이 남으면 'cancelled' 표시를 거부한다.
  //   잘못된 테이블 DELETE 0건인데 화면만 취소로 표시되어 예약 시각에 실발송되던 사고 차단. 환불 · 상태 변경 전이다(재시도 가능).
  const remaining = await countStoppable(cancelTables, campaignId);
  if (remaining > 0) {
    console.log(`[취소] campaign ${campaignId}: 삭제 후에도 대기 ${remaining}건 잔존 — 취소 미완료 처리 (status 유지)`);
    return {
      success: false,
      error: `취소가 완료되지 않았습니다 (발송 대기 ${remaining}건 잔존). 다시 시도해주세요.`,
      cancelledCount: 0,
      refundedAmount: 0,
    };
  }

  // 7-0. ★ 2026-09-26 (Codex 4차 2R high) — 적재 중이고 예약 시각이 지났거나(적재되는 대로 나간다) 슈퍼관리자 취소(시각 게이트 없음)면
  //   결말은 **적재를 멈춘 워커**가 정한다(워커 취소 분기가 같은 결말 CT를 부른다 · 재시도 워커는 적재 중엔 기다린다).
  //   지금 정하면 진행 중인 청크가 뒤에 적재·픽업돼 취소로 확정된 캠페인에서 나간다(청구 누락 · 과환불).
  //   사용자 취소(15분 게이트 · 시각 전)는 새 청크가 발송 가능해지기 전에 워커가 지우므로 여기서 바로 정한다(종전 응답 그대로).
  //   대행(queueOnly)도 같다 — 아직 들어올 조각이 있다.
  if (loadStopped && (queueOnly || scheduledPassed || skipTimeCheck)) {
    console.log(`[취소] campaign ${campaignId} 적재 중 — 적재 중단 표식·대기 삭제 완료 · 결말은 워커가 정한다`);
    return { success: true, deferred: true, alreadySent: false, stoppedEarlier, cancelledCount: deleted, refundedAmount: 0 };
  }

  // 7. ★ 2026-09-26 한줄로 V2 F35(Codex 4차 1R A) — 결말은 **대기 삭제·잔존 0 검증 뒤의 사실**로 공용 CT가 가른다.
  //   옛 코드는 삭제 전에 센 대기 수로 환불하고 무조건 'cancelled'로 바꿔, 세고 지우는 사이 Agent가 집어 간 행(나간 발송)까지
  //   환불하고 청구·정산에서 뺐다. 지금은 새로 집힐 대기가 없다 —
  //   대기를 떠난 행이 있으면 취소로 표시하지 않고 발송 캠페인으로 넘긴다(청구 유지 · 멈춘 몫은 CT 가 바로 환불).
  //   아무것도 나가지 않았으면 CT가 상태를 취소로 확정(실행 행 포함)하고 캠페인 전체 기준(차감 − 남는 행)으로 환불한다.
  //   ★ 2026-06-11 원칙 유지: counts는 덮어쓰지 않는다(취소는 status로 표현 · 실측 보존).
  const settled = await settleCancelOutcome({
    camp, liveTables: cancelTables, refDates,
    cancel: { cancelledBy, cancelledByType, reason },
  });
  if (queueOnly) {
    if (!settled.ok) console.warn(`[취소] campaign ${campaignId} 취소 정산 미완료 — 워커 재시도가 이어받는다`);
    return {
      success: true,
      alreadySent: !stoppedEarlier && deleted === 0 && picked === 0,
      stoppedEarlier,
      cancelledCount: deleted,
      refundedAmount: settled.refunded,
      refundPending: !settled.ok,
    };
  }
  if (settled.outcome === 'sent') {
    return { success: false, error: '발송이 이미 시작돼 전체 취소는 되지 않았습니다. 아직 나가지 않은 몫은 막았고, 그 금액은 자동으로 환불됩니다.', tooLate: true, cancelledCount: 0, refundedAmount: 0 };
  }
  if (!settled.ok) {
    // 의무 해제는 여기서 하지 않는다 — 워커가 같은 CT로 다시 정산하고 끝나면 해제한다.
    console.warn(`[취소] campaign ${campaignId} 취소 정산 미완료 — 워커 재시도가 이어받는다`);
  }

  return { success: true, cancelledCount: deleted, refundedAmount: settled.refunded, refundPending: !settled.ok };
}


// ===== 결과 동기화 =====

export interface SyncResultsOutput {
  syncCount: number;
}

/**
 * MySQL 발송 결과를 PostgreSQL로 동기화
 * campaign_runs(AI 발송) + direct campaigns(직접 발송) 모두 처리
 *
 * @param companyId - 회사 ID (해당 회사의 최근 7일 캠페인만 동기화)
 */
export async function syncCampaignResults(companyId: string): Promise<SyncResultsOutput> {
  let syncCount = 0;
  console.log(`[sync-results] 시작 — companyId: ${companyId}`);

  // === 1. AI 캠페인 (campaign_runs) ===
  // ★ 2026-07-30: send_channel·message_type 동반 조회 — 환불 축(BRAND vs message_type) 판정에 필요.
  const runsResult = await query(
    `SELECT cr.id, cr.campaign_id, c.company_id, c.created_by, c.send_channel, c.message_type
     FROM campaign_runs cr
     JOIN campaigns c ON c.id = cr.campaign_id
     WHERE c.company_id = $1
       AND cr.status IN ('sending', 'scheduled', 'completed')
       AND (c.scheduled_at IS NULL OR c.scheduled_at <= NOW())
       AND COALESCE(c.scheduled_at, c.sent_at, cr.created_at) >= NOW() - INTERVAL '7 days'
       -- ★ 2026-09-28 한줄로 V2 R175 — 끝났는지는 적재 수(sent_count)와 결과 합으로 본다. 대상 수(target_count)로 보면
       --   수신거부·중복·미등록 회신번호로 빠진 수신자 몫이 영영 채워지지 않아 7일 동안 5분마다 다시 동기화했다.
       --   적재 수가 없는 옛 세대(NULL·0)만 대상 수로 본다.
       AND (cr.target_count IS NULL
            OR cr.success_count IS NULL
            OR COALESCE(NULLIF(cr.sent_count, 0), cr.target_count) > COALESCE(cr.success_count, 0) + COALESCE(cr.fail_count, 0))`,
    [companyId]
  );
  console.log(`[sync-results] AI캠페인 ${runsResult.rows.length}건 대상`);

  // ★ 최적화 — 전체 runs를 1개 UNION ALL GROUP BY로 일괄 집계 (N쿼리 → 1쿼리)
  // 회사/유저 조합별로 테이블 해석 후 배치 집계
  const runsByUser = new Map<string, any[]>();
  for (const run of runsResult.rows) {
    const key = `${run.company_id}::${run.created_by || ''}`;
    if (!runsByUser.has(key)) runsByUser.set(key, []);
    runsByUser.get(key)!.push(run);
  }

  // ★ 2026-06-11 정합성 100% 산식 — 이력=결과/라이브=대기 분리 (이동 중 이중 카운트 차단)
  const smsAggMap = new Map<string, CampaignAggCounts>();
  // ★ 2026-07-30: 'both' 캠페인만 브랜드/문자 분리 집계 추가 — 환불 축이 두 원장으로 갈리기 때문.
  //   전체 카운트(smsAggMap)는 표시·상태용으로 기존 그대로(브랜드 행 자동 포함).
  const brandAggMap = new Map<string, CampaignAggCounts>();
  const nonBrandAggMap = new Map<string, CampaignAggCounts>();
  for (const [key, runs] of runsByUser) {
    const [cid, uid] = key.split('::');
    const runTables = await getCompanySmsTablesWithLogs(cid, uid || undefined);
    const ids = runs.map(r => r.campaign_id);
    const partial = await smsCampaignCountsSafe(runTables, ids);
    for (const [g, v] of partial) smsAggMap.set(g, v);
    const bothIds = runs.filter((r: any) => String(r.send_channel || '') === 'both').map((r: any) => r.campaign_id);
    if (bothIds.length > 0) {
      for (const [g, v] of await smsCampaignCountsSafe(runTables, bothIds, 'app_etc1', 'brand')) brandAggMap.set(g, v);
      for (const [g, v] of await smsCampaignCountsSafe(runTables, bothIds, 'app_etc1', 'nonBrand')) nonBrandAggMap.set(g, v);
    }
  }

  for (const run of runsResult.rows) {
    try {
      const smsAgg = smsAggMap.get(run.campaign_id);

      const successCount = (smsAgg?.success || 0);
      const failCount = (smsAgg?.fail || 0);
      const pendingCount = (smsAgg?.pending || 0);
      console.log(`[sync-results] AI run ${run.id} — success:${successCount}, fail:${failCount}, pending:${pendingCount}`);

      // ★ 2026-07-06 120분 타임아웃(pending→fail 변환) 제거 — 통신사 리포트는 최대 48h 지연이 정상(단말 꺼짐 재시도).
      //   대기를 실패로 기록하면 그 즉시 sync 후보(target > success+fail)에서 빠져 늦은 성공을 못 읽고,
      //   6h markFinalized가 굳힌 뒤 재대조 필터(성공+실패<적재)에도 안 잡혀 영구 오표시(베네통·아이디룩 7/2·7/3 실측).
      //   마감은 기존 3겹이 담당: 48h expired-pending-sweeper(유실=MySQL 4000 실패 확정) +
      //   6h 확정 게이트(성공+실패≥target만 굳힘) + 72h 탈출구(영구 미달 실측 굳힘).
      //   환불도 실패 확정분만 — sweeper 정당 환불 산식(refund-calc.ts, 실패+미적재)과 동일 기준.
      if (successCount > 0 || failCount > 0 || pendingCount > 0) {
        // ★ D144 후속: pending 무관 — 발송 활동(MySQL 큐 INSERT) 있으면 'completed'.
        //   pending은 통신사 처리 대기일 뿐 발송 자체는 끝남. 화면 카운트는 MySQL 직접 갱신.
        const newStatus = (successCount + failCount + pendingCount) > 0 ? 'completed' : 'failed';

        // ★ D145 P0+ (2026-05-07): idempotent 환불 패턴 — 호출측은 누적 failCount 그대로 보냄
        //   prepaidRefund가 alreadyRefunded와 비교해 차이만 환불 (idempotency 함수 측 보장)
        //   delta 계산 폐기 — 호출/함수 의미 일치 + 누락 사고 자동 보정 (트렉스타 5/7 16,024원 사고)

        // campaign_runs 업데이트
        await query(
          `UPDATE campaign_runs SET
            success_count = $1,
            fail_count = $2,
            status = $3::text,
            sent_at = CASE WHEN $3::text = 'completed' AND sent_at IS NULL
              THEN COALESCE(scheduled_at, NOW())
              ELSE sent_at END
           WHERE id = $4`,
          [successCount, failCount, newStatus, run.id]
        );

        // campaigns 테이블도 업데이트
        const runInfo = await query(`SELECT campaign_id FROM campaign_runs WHERE id = $1`, [run.id]);
        if (runInfo.rows.length > 0) {
          // ★ 2026-06-11: sent_count = 적재 실측(worker/적재 경로 기록)이 진실 — success+fail 덮어쓰기 제거.
          //   결과 도착 전 "전송"이 작아 보이고 대기가 0으로 굳던 출처 혼선(건5) fix. NULL/0(과거 세대)만 보완.
          await query(
            `UPDATE campaigns SET
              sent_count = COALESCE(NULLIF(sent_count, 0), $1::int + $2::int),
              success_count = $1,
              fail_count = $2,
              status = $3::text,
              sent_at = CASE WHEN $3::text = 'completed' AND sent_at IS NULL
                THEN COALESCE(scheduled_at, NOW())
                ELSE sent_at END
             WHERE id = $4 AND status <> 'cancelled'`,
            // ★ 2026-09-27 한줄로 V2 m074 — 취소는 덮지 않는다(집계와 갱신 사이에 취소된 캠페인을 completed로 되살렸다)
            [successCount, failCount, newStatus, runInfo.rows[0].campaign_id]
          );

          // ★ D145 P0+: idempotent 패턴 — 누적 fail 그대로 (함수가 차이만 환불)
          // ★ 2026-07-30: 환불 유형은 축 판정 CT(resolveRefundAxes)로 — 브랜드 전용은 BRAND 원장,
          //   'both'는 문자/브랜드 분리 집계의 fail을 각자 원장으로 되돌린다(차감과 같은 축).
          if (failCount > 0) {
            const axes = resolveRefundAxes(run.send_channel, run.message_type);
            for (const axis of axes) {
              const axisFail = axis.scope === 'all' ? failCount
                : axis.scope === 'brand' ? Number(brandAggMap.get(run.campaign_id)?.fail || 0)
                : Number(nonBrandAggMap.get(run.campaign_id)?.fail || 0);
              if (axisFail > 0) {
                await prepaidRefund(run.company_id, axisFail, axis.type, run.campaign_id, '발송 실패 환불', 'campaign', { refundKey: REFUND_KEYS.FAIL });
              }
            }
          }

          // ★ D114 P8-3: auto_campaign_runs 연동 — 실제 전송 결과 반영
          try {
            await query(
              `UPDATE auto_campaign_runs SET
                success_count = $1, fail_count = $2
               WHERE campaign_id = $3`,
              [successCount, failCount, runInfo.rows[0].campaign_id]
            );
          } catch (acrErr) {
            // auto_campaign_runs에 해당 campaign_id가 없을 수 있음 (일반 캠페인)
          }
        }

        // AI 학습 성과 데이터 업데이트
        // ★ 2026-08-11 Phase 0 — 클릭 동반. source_ref 축은 적재와 같은 run.id다(campaigns.ts:1088).
        //   클릭 합계는 그 run이 속한 campaign_id 기준이라 runInfo에서 얻는다. 링크가 없으면 null(0 아님).
        const aiCampaignId = runInfo.rows[0]?.campaign_id as string | undefined;
        const aiClicks = aiCampaignId
          ? await getCampaignClickTotal(String(aiCampaignId)).catch(() => null)
          : null;
        updateTrainingMetrics({
          sourceRef: getSourceRef(run.id),
          sentCount: successCount + failCount,
          successCount,
          failCount,
          clickCount: aiClicks,
        });

        syncCount++;
      }
    } catch (runErr: any) {
      console.error(`[sync-results] AI run ${run.id} 처리 에러:`, runErr.message);
    }
  }

  // === 2. 직접발송 배관 캠페인 ===
  // ★ 2026-07-30: send_channel·message_type 동반 조회 — 환불 축 판정에 필요.
  // ★ 2026-08-18: `= 'direct'` → CT 집합(`DIRECT_PIPELINE_SEND_TYPES`). AI 오퍼레이터 승인 발송이
  //   같은 `POST /direct-send` 배관을 타면서 `send_type='operator'`로 적재되기 시작했다.
  //   그 값을 여기 안 넣으면 오퍼레이터 발송은 위 1번(campaign_runs 순회)에도 안 걸리고 여기도 안 걸려
  //   **결과 동기화와 실패 환불이 통째로 멎는다**. 반대로 'ai'를 넣으면 1번과 겹쳐 이중 환불이 된다 —
  //   집합의 근거는 CT 주석이 소유한다.
  const directCampaigns = await query(
    `SELECT id, company_id, scheduled_at, created_at, sent_at, created_by, send_channel, message_type FROM campaigns
     WHERE company_id = $1 AND send_type IN (${DIRECT_PIPELINE_SEND_TYPES_SQL})
       -- ★ 2026-08-04 대상 상태는 CT(campaign-sweep-scope)가 소유 — 환불 sweeper와 같은 집합.
       --   'failed' 합류로 예외 종결 캠페인의 결과 카운트·환불도 여기서 수렴한다.
       AND (status IN (${SWEEPABLE_CAMPAIGN_STATUS_SQL}) OR (status = 'scheduled' AND scheduled_at <= NOW()))
       -- ★ 2026-09-28 한줄로 V2 R175 — 위 AI 실행과 같은 기준(적재 수 · 없으면 대상 수)
       AND (target_count IS NULL
            OR success_count IS NULL
            OR COALESCE(NULLIF(sent_count, 0), target_count) > COALESCE(success_count, 0) + COALESCE(fail_count, 0))
       AND COALESCE(scheduled_at, sent_at, created_at) >= NOW() - INTERVAL '7 days'`,
    [companyId]
  );

  // ★ 최적화 — 직접발송도 배치 집계 (회사/유저 조합별 테이블 → UNION ALL GROUP BY)
  const directByUser = new Map<string, any[]>();
  for (const c of directCampaigns.rows) {
    const key = `${c.company_id}::${c.created_by || ''}`;
    if (!directByUser.has(key)) directByUser.set(key, []);
    directByUser.get(key)!.push(c);
  }
  // ★ 2026-06-11 정합성 100% 산식 — 이력=결과/라이브=대기 분리 (이동 중 이중 카운트 차단)
  // ★ 2026-07-30: 'both' 캠페인만 브랜드/문자 분리 집계 추가(환불 축 분리) — AI 블록과 동일 구조.
  const directSmsAggMap = new Map<string, CampaignAggCounts>();
  const directBrandAggMap = new Map<string, CampaignAggCounts>();
  const directNonBrandAggMap = new Map<string, CampaignAggCounts>();
  for (const [key, camps] of directByUser) {
    const [cid, uid] = key.split('::');
    const directTables = await getCompanySmsTablesWithLogs(cid, uid || undefined);
    const ids = camps.map(c => c.id);
    const partial = await smsCampaignCountsSafe(directTables, ids);
    for (const [g, v] of partial) directSmsAggMap.set(g, v);
    const bothIds = camps.filter((c: any) => String(c.send_channel || '') === 'both').map((c: any) => c.id);
    if (bothIds.length > 0) {
      for (const [g, v] of await smsCampaignCountsSafe(directTables, bothIds, 'app_etc1', 'brand')) directBrandAggMap.set(g, v);
      for (const [g, v] of await smsCampaignCountsSafe(directTables, bothIds, 'app_etc1', 'nonBrand')) directNonBrandAggMap.set(g, v);
    }
  }

  for (const campaign of directCampaigns.rows) {
    try {
      const smsDirectAgg = directSmsAggMap.get(campaign.id);

      const successCount = (smsDirectAgg?.success || 0);
      const failCount = (smsDirectAgg?.fail || 0);
      const pendingCount = (smsDirectAgg?.pending || 0);
      console.log(`[sync-results] direct campaign ${campaign.id} — success:${successCount}, fail:${failCount}, pending:${pendingCount}`);

      // ★ 2026-07-06 120분 타임아웃(pending→fail 변환) 제거 — AI 캠페인 블록과 동일 근거.
      //   대기를 실패로 기록하면 sync 후보 이탈 → 6h 굳힘 → 재대조 필터(성공+실패<적재) 사각 = 영구 오표시.
      //   마감 3겹(48h expired-pending-sweeper / 6h 확정 게이트 / 72h 탈출구)이 담당. 환불은 실패 확정분만.
      if (successCount > 0 || failCount > 0 || pendingCount > 0) {
        // ★ D144 후속: pending 무관 — 발송 활동(MySQL 큐 INSERT) 있으면 'completed'.
        //   pending은 통신사 처리 대기일 뿐 발송 자체는 끝남. 화면 카운트는 MySQL 직접 갱신.
        const newStatus = (successCount + failCount + pendingCount) > 0 ? 'completed' : 'failed';

        // ★ D145 P0+ (2026-05-07): idempotent 환불 패턴 — 호출측은 누적 failCount 그대로 보냄
        //   prepaidRefund가 alreadyRefunded와 비교해 차이만 환불 (idempotency 함수 측 보장)
        //   delta 계산 폐기 — 호출/함수 의미 일치 + 누락 사고 자동 보정 (트렉스타 5/7 16,024원 사고)
        // ★ 2026-06-11: sent_count = 적재 실측(direct-send-worker 기록)이 진실 — success+fail 덮어쓰기 제거.
        //   폴라초이스 "전송 15,470 / 대기 0" 표시의 직접 원인(결과 도착분 합으로 덮음) fix. NULL/0만 보완.
        await query(
          `UPDATE campaigns SET
            sent_count = COALESCE(NULLIF(sent_count, 0), $1::int + $2::int),
            success_count = $1,
            fail_count = $2,
            status = $3::text,
            sent_at = CASE WHEN $3::text = 'completed' AND sent_at IS NULL
              THEN COALESCE(scheduled_at, NOW())
              ELSE sent_at END
           WHERE id = $4 AND status <> 'cancelled'`,
          // ★ 2026-09-27 한줄로 V2 m074 — 취소는 덮지 않는다(AI 동기화와 같은 조건)
          [successCount, failCount, newStatus, campaign.id]
        );

        // ★ D145 P0+: idempotent 패턴 — 누적 fail 그대로 (함수가 차이만 환불)
        // ★ 2026-07-30: 환불 유형은 축 판정 CT — 브랜드 전용=BRAND / both=문자·브랜드 분리 원장.
        if (failCount > 0) {
          const axes = resolveRefundAxes(campaign.send_channel, campaign.message_type);
          for (const axis of axes) {
            const axisFail = axis.scope === 'all' ? failCount
              : axis.scope === 'brand' ? Number(directBrandAggMap.get(campaign.id)?.fail || 0)
              : Number(directNonBrandAggMap.get(campaign.id)?.fail || 0);
            if (axisFail > 0) {
              await prepaidRefund(campaign.company_id, axisFail, axis.type, campaign.id, '발송 실패 환불', 'campaign', { refundKey: REFUND_KEYS.FAIL });
            }
          }
        }

        // AI 학습 성과 데이터 업데이트 (직접발송)
        // ★ 2026-08-11 Phase 0 — 클릭 동반. 직접발송은 run이 없어 적재 때 campaign.id를 그 자리에 넣었으므로
        //   source_ref 축도 campaign.id다(campaigns.ts:2460). 클릭 합계도 같은 id 기준이라 축이 하나다.
        const directClicks = await getCampaignClickTotal(String(campaign.id)).catch(() => null);
        updateTrainingMetrics({
          sourceRef: getSourceRef(campaign.id),
          sentCount: successCount + failCount,
          successCount,
          failCount,
          clickCount: directClicks,
        });

        syncCount++;
      }
    } catch (campErr: any) {
      console.error(`[sync-results] direct campaign ${campaign.id} 처리 에러:`, campErr.message);
    }
  }

  return { syncCount };
}
