/**
 * Journey Trigger Watcher — D187 (2026-05-20)
 *
 * 목적
 *   활성 여정의 trigger_event 영역을 5분 cron으로 polling하여 매칭 고객을 journey_executions에 enqueue합니다.
 *
 * 트리거 매트릭스 (D187 Harold 확정)
 *   - customer.created (onboarding): customers.created_at 최근 N시간 안 신규 가입 고객
 *   - cdp.purchase (repeat): cdp_events.event_name='purchase' 직전 5분 안 발생
 *   - customer.dormant (dormant): customers.recent_purchase_date < NOW() - dormant_days
 *   - cdp.cart_abandon (cart): cdp_events.event_name='cart_add' 직전 abandon_hours 시점, 이후 checkout_start 없음
 *   - customer.birthday_approaching (birthday): customers.birth_month_day = (NOW + days_before) MM-DD
 *   - cdp.reservation_created (reservation): cdp_events.event_name='reservation_created' 직전 5분
 *   - custom: audience(customer_conditions) + 안전필터 매칭 중 미진입분만 진입 (execution 안티조인 dedup, 상시 세그먼트)
 *
 * 재진입 cooldown 정합
 *   - allow_reentry=false → 이미 execution 1건 이상이면 skip
 *   - allow_reentry=true, cooldown_days=0 → 항상 허용 (매 trigger 발생 시 신규 execution)
 *   - allow_reentry=true, cooldown_days>0 → 마지막 entered_at + cooldown_days < NOW() 시 허용
 *
 * 영구 원칙 정합
 *   - no_target_auto_relax: 매칭 0건 시 enqueue 없음, 침묵 유지
 *   - 회사 격리: 모든 SQL company_id 필수
 *   - ai_operator_model_isolation: AI 호출 없음 (Sonnet 4.6 흐름 영향 0)
 */

import { query, pool } from '../config/database';
import { pausedSetSql } from './journey-pause-reason';   // ★ 2026-11-02 여정 멈춤 CT(설계서 3-0 CT-J2)
// 추출 조건 = journey-target-extractor 공유 컨트롤타워 (발송·미리보기 동일 기준 단일 진입점)
// ★ 2026-09-27 한줄로 V2 S5-04 — 여정 작성자 분류코드 범위
import { getJourneyOwnerScopeSql } from './store-scope';
import { journeyOwnerConsent } from './mall-consent';
import { selectJourneyTargetCustomerIds, selectAfterJourneyCandidates, selectCdpEventRowsForCursor, selectPurchaseLedgerRowsForCursor, selectLastPriorPurchase, triggerEntryUsedSql, JOURNEY_COUNT_CAP, entryPropsFor, journeyEntryInputs } from './journey-target-extractor';
import { planCdpCursorBatch, buildEntryPropsArray, resolveCdpCursorEventName, usesPurchaseLedger, applyPurchaseBasis, type CdpCursorBatch, type CdpEventRow, type CdpCursorAxis, type CdpCursorPosition } from './journey-cdp-cursor';
import { isFirstImportRunning } from './mall-import';
import { clampInt, resolvePointsExpiringConfig } from './journey-points-trigger';
// ★ 2026-08-01 §11-4 — 싱크 구매는 원장(purchases)이 문이다. 어느 회사에서 그 문을 열지·창 길이 판정.
import { isLedgerRunWindowHour, PURCHASE_TRIGGER_MAX_AGE_HOURS } from './journey-purchase-ledger';
import { crossDoorEntryOwnedSql } from './two-door-purchase';   // ★ 2026-11-04 C99 CT-D5 같은 날 다른 문 진입 소유
// ★ 2026-08-01 여정 재설계 §3-0-2 — 신규/기존을 가릴 근거가 없는 회사는 발송하지 않는다(fail-closed).
import { resolveNewCustomerJudgement } from './journey-identity-signals';
import { getCompanyIdentityCapability } from './company-data-profile';
import { firstRunAtFor, isNightExemptStep } from './send-time-util';
import { sendTimingForTrigger, reentryFloorDays, entersOncePerCustomer, getTriggerContract } from './journey-trigger-capability';
import { reentryHoldSql, reentryWaitDays, openExecutionSql, recentlyEndedSql } from './journey-safety-filter';   // ★ 2026-11-10 C123 · 1111 C126 재진입 조각(뽑기 안티조인과 같은 판정 · 미완료 · 끝난 뒤 기준)
import { getJourneyHoldoutPct, syncGradeStateWithClient, observeGradeStateForJourney } from './journey-entry-ledger';
// ★ 2026-09-30 여정 V2 3차 — 상품 재구매(상품 자격 · 문 확인) · 진입 교체(새 주기면 옛 실행을 닫고 새로 넣는다).
import { PRODUCT_TRIGGER_EVENT, normalizeProductFilters, qualifyProductBatch } from './journey-product';
import { usesEntryReplacement, CLOSE_ACTIVE_FOR_REPLACEMENT_SQL, CLOSE_PAUSED_FOR_REPLACEMENT_SQL } from './journey-entry-replace';
// ★ 2026-09-30 여정 V2 5차 — 새 판 · 계보: 진입이 닫힌 옛 판은 받지 않고, 재진입 판정은 계보 단위(DDL 전 = 옛 동작).
import { entryOpenClause, lineageJourneyIds, endDrainedVersions, lockLineageEntry, stateCursorColumnReady, withJourneySessionLock } from './journey-lineage';
import { KST_TODAY_DATE_SQL, KST_CLOCK_DATE_SQL } from './stats-aggregation';
import type { JourneyDateScan } from './journey-target-extractor';
import { JourneyInputError, backfillPerDayOf, entryCapExceeded, ENTERED_TODAY_KST_SQL, dailyRoomInLock } from './journey-step-limits';
import { readAfterConfig, startGenOf } from './journey-after-config';
import { interleaveByCompany } from './concurrency';
import { sendSystemAlert } from './system-alert';
import { runJourneyExecutorSoon } from './journey-executor';   // ★ 2026-12-05 C178 즉시 진입 뒤 실행기 한 회차

// ════════════════════════════════════════════════════════════════════
// 타입
// ════════════════════════════════════════════════════════════════════

interface ActiveJourney {
  id: string;
  company_id: string;
  /** ★ 0930 V2 5차 — 같은 계보 여정 id(자기 포함 · 계보 없으면 [자기]). 회차마다 한 번 읽는다. */
  lineageIds?: string[];
  template_code: string;
  trigger_event: string;
  trigger_filters: Record<string, any>;
  allow_reentry: boolean;
  reentry_cooldown_days: number | null;
  stats_total_entered: number;
  threshold_recipients_per_step: number | null;
  last_event_cursor: Date | null;
}

interface FirstStepRow {
  id: string;
  delay_hours: number;
  delay_mode: string;
  target_hour_kst: number | null;
  step_type: string | null;
  channel: string | null;
  alimtalk_next_type: string | null;
}

// 진입 INSERT — enqueueCandidates / processCdpCursorJourney 공용(중복 정의 방지).
// ★ 2026-07-11 홀드아웃: $5=holdout_pct(0~30) — 확률 당첨 시 status='holdout'(발송 tick의 active 조회에서 자동 제외 = 미발송 대조군).
const INSERT_EXECUTION_SQL =
  `INSERT INTO journey_executions (
     id, journey_id, customer_id, current_step_order, status,
     entered_at, next_run_at, created_at, entry_event_properties
   ) VALUES (
     gen_random_uuid(), $1::uuid, $2::uuid, 0,
     CASE
       WHEN EXISTS (SELECT 1 FROM journey_executions he
                     WHERE he.journey_id = $1::uuid AND he.customer_id = $2::uuid AND he.status = 'holdout')
         THEN 'holdout'
       WHEN $5::int > 0 AND random() * 100 < $5::int THEN 'holdout'
       ELSE 'active'
     END,
     NOW(), $3, NOW(), $4::jsonb
   )`;

/**
 * 여정 자동 정지 — 이 워커의 정지 3경로(대량 차단 2 + 판정 불가 1) 공용 (2026-08-01).
 *
 * ⛔ 회사 격리: WHERE에 company_id를 강제한다 (Codex 2R 지적, 전량 수용).
 *   옛 세 UPDATE는 journey id와 status만 봤다. 호출부가 DB에서 읽은 id를 넘기더라도
 *   **쓰기 자체가 회사 일치를 강제하지 않으면** id가 어긋나는 순간 남의 회사 여정을 정지시킨다.
 *   같은 부류가 셋이라 개별로 고치지 않고 여기 하나로 모았다.
 */
async function pauseJourneyForCompany(journeyId: string, companyId: string, reason: string, expect: StartExpect): Promise<boolean> {
  // ★ V.3 §18(Codex 적대 A 2R) — 감시가 읽은 시작 설정 그대로일 때만 멈춘다(그사이 붙이기 · 떼기 · 옮기기가 커밋되면 옛 판단으로 멈추지 않는다).
  const params: any[] = [journeyId, companyId];
  const setSql = pausedSetSql(params, reason);   // $3 = 사유(조각이 먼저 넣는다 · 세대 비교 매개변수는 그 뒤)
  const r = await query(
    `UPDATE journeys SET ${setSql}, updated_at = NOW()
      WHERE id = $1::uuid AND company_id = $2::uuid AND status = 'active'${startSameSql(params, expect)}`,
    params,
  );
  return (r?.rowCount || 0) > 0;
}

/** ★ V.3 §18 — after 후보를 뽑을 때의 설정(쓰기가 같은 값인지 다시 본다). */
interface AfterExpect { root: string; outcome: string; cursor: string }
/**
 * ★ V.3 §18(Codex 적대 A 1R · 2R · 3R) — 감시가 한 회차에서 읽은 시작 설정. 넣기 · 커서 전진 · 멈춤이 쓰기 직전에 같은지 본다(옛 판단으로 쓰지 않는다).
 *   gen = 시작 설정 세대(붙이기 · 떼기마다 +1) — 이름 · 커서 같은 값 비교로는 붙였다 떼는 왕복을 못 가른다.
 */
interface StartExpect { triggerEvent: string; gen: number; after?: AfterExpect }
/** 감시가 이 회차 처음 읽은 행 기준 시작 설정. */
const startExpectOf = (j: ActiveJourney, after?: AfterExpect, filters?: any): StartExpect =>
  ({ triggerEvent: j.trigger_event, gen: startGenOf(filters ?? j.trigger_filters), ...(after ? { after } : {}) });

/** 시작 설정이 그대로인가 — journeys 행 조건 조각(별칭 없이 · params 에 값을 덧붙인다). */
function startSameSql(params: any[], expect: StartExpect, alias = ''): string {
  const a = alias ? `${alias}.` : '';
  params.push(expect.triggerEvent, expect.gen);
  let sql = ` AND ${a}trigger_event = $${params.length - 1} AND COALESCE((${a}trigger_filters->>'start_gen')::int, 0) = $${params.length}::int`;
  if (expect.after) {
    params.push(expect.after.root, expect.after.outcome, expect.after.cursor);
    const n = params.length;
    sql += ` AND ${a}trigger_filters->>'after_root' = $${n - 2} AND ${a}trigger_filters->>'after_outcome' = $${n - 1} AND ${a}last_event_cursor = $${n}::timestamptz`;
  }
  return sql;
}

/** 계보 잠금 안에서 — 지금도 켜져 있고 시작 설정이 그대로인가(붙이기 · 떼기도 같은 계보 잠금을 잡아 이 확인과 쓰기 사이에 바뀌지 않는다). */
async function startStillSame(run: { query: (text: string, params?: any[]) => Promise<any> }, j: ActiveJourney, expect: StartExpect): Promise<boolean> {
  const params: any[] = [j.id, j.company_id];
  const r = await run.query(`SELECT 1 FROM journeys WHERE id = $1::uuid AND company_id = $2::uuid AND status = 'active'${startSameSql(params, expect)}`, params);
  return r.rows.length > 0;
}

// ════════════════════════════════════════════════════════════════════
// Worker — 5분 cron
// ════════════════════════════════════════════════════════════════════

let workerRunning = false;

/**
 * ★ 2026-09-28 한줄로 V2 R266 — 날짜가 지나야 바뀌는 상태형 트리거(휴면 · 생일 임박 · 포인트 소멸 임박)는 1시간에 1번만 추출한다.
 *   옛: 5분마다 회사 고객 전체를 진입 안티조인으로 훑었다(하루에 288번 · 결과는 대부분 같다).
 *   이벤트형(구매·장바구니·예약 등)·가입·등급 변경·상시 세그먼트는 그대로 5분. 여정을 새로 켜면 첫 틱에 바로 돈다(기록 없음).
 *   추출이 실패하면 기록하지 않는다 — 다음 틱에 다시 시도한다.
 */
export const STATE_TRIGGER_EVENTS = new Set(['customer.dormant', 'customer.birthday_approaching', 'customer.points_expiring']);
export const STATE_TRIGGER_INTERVAL_MS = 60 * 60 * 1000;
const _stateTriggerRanAt = new Map<string, number>();

/** ★ 2026-11-02 엔진 재설계 E2-2 — 진입 감시 한 회차 예산(5분 주기 안) · 넘으면 다음 회차가 그 자리부터 이어서 */
export const WATCHER_TICK_BUDGET_MS = 4 * 60 * 1000;
/** ★ E1-3 — 사건 · 원장 문의 여정 몫(묶음 1000 을 이 시간 안에서 이어 읽는다 · 넘으면 다음 회차) */
export const JOURNEY_DOOR_SLICE_MS = 20 * 1000;
/** 예산으로 멈춘 회차가 남긴 다음 여정 id(프로세스 메모리 · 재시작 = 처음부터 · 빠짐 아님) */
let _watcherResumeAt: string | null = null;
/** 시험 전용. */
export function resetWatcherResume(): void { _watcherResumeAt = null; }

/** ★ E2-2 — 이어서: 직전 회차가 멈춘 여정부터 한 바퀴(그 여정이 목록에 없으면 처음부터). */
export function rotateFrom<T extends { id: string }>(list: readonly T[], startId: string | null): T[] {
  const i = startId ? list.findIndex((x) => x.id === startId) : -1;
  return i <= 0 ? [...list] : [...list.slice(i), ...list.slice(0, i)];
}

export async function runJourneyTriggerWatcher(): Promise<{ matched: number; enqueued: number; skipped: number }> {
  if (workerRunning) {
    return { matched: 0, enqueued: 0, skipped: 0 };
  }
  workerRunning = true;

  const summary = { matched: 0, enqueued: 0, skipped: 0 };

  try {
    // ★ 2026-06-30 여정 일반화 — event/standing만 5분 cron 진입. date_anchor=anchor-scheduler, one_shot=활성 시 dispatch가 처리(여기 제외).
    //   start_kind default 'event'라 기존 8 트리거(event)+custom(standing) 경로는 byte 불변.
    const activeRes = await query(
      `SELECT id, company_id, template_code, trigger_event, trigger_filters,
              allow_reentry, reentry_cooldown_days, stats_total_entered,
              threshold_recipients_per_step, last_event_cursor
       FROM journeys
       WHERE status = 'active'
         AND COALESCE(start_kind, 'event') IN ('event', 'standing')${await entryOpenClause()}
       ORDER BY created_at ASC`
    );

    // 활성 목록에서 빠진(정지·종료) 여정의 기록은 지운다 — 다시 켜면 첫 틱에 바로 돈다(Codex medium)
    const activeIds = new Set((activeRes.rows as ActiveJourney[]).map((x) => x.id));
    for (const id of Array.from(_stateTriggerRanAt.keys())) if (!activeIds.has(id)) _stateTriggerRanAt.delete(id);

    // ★ 2026-11-02 엔진 재설계 E2-2 — 회사 돌아가며 섞고(한 회사 여정이 앞자리를 다 차지하지 않게) · 직전 회차가 멈춘 자리부터 · 4분 예산.
    const startedAt = Date.now();
    const ordered = rotateFrom(interleaveByCompany(activeRes.rows as ActiveJourney[], (x) => String(x.company_id)), _watcherResumeAt);
    _watcherResumeAt = null;
    for (const j of ordered) {
      if (Date.now() - startedAt >= WATCHER_TICK_BUDGET_MS) {
        _watcherResumeAt = j.id;
        console.warn(`[JourneyTrigger] 회차 예산(${WATCHER_TICK_BUDGET_MS / 60000}분) 초과 — 다음 회차가 journey=${j.id} 부터 이어서`);
        // ★ E9 ② — 한 회차에 다 못 돈 여정이 있다 = 운영 경보(원인 하나 · 회사 없음 · 1시간)
        void sendSystemAlert({
          companyId: null, dedupKey: 'journey-watcher-budget', cooldownMs: 60 * 60 * 1000,
          message: `여정 진입 감시가 한 회차(${WATCHER_TICK_BUDGET_MS / 60000}분) 안에 켜진 여정을 다 돌지 못했습니다. 남은 여정은 다음 회차에 이어서 봅니다(켜진 여정 ${ordered.length}개).`,
        }).catch(() => undefined);
        break;
      }
      const isStateTrigger = STATE_TRIGGER_EVENTS.has(j.trigger_event);
      if (isStateTrigger && Date.now() - (_stateTriggerRanAt.get(j.id) || 0) < STATE_TRIGGER_INTERVAL_MS) continue;
      try {
        const result = await runJourneyTriggerRound(j);
        // 대량 진입으로 자동 정지된 회차는 기록하지 않는다 — 고쳐서 다시 켜면 그 날 대상을 바로 다시 찾는다
        // ★ 2026-11-02 설계서 3-7 · D4 — 회차 상한에 닿은(잘린) 회차도 기록하지 않는다 = 1시간 쉬지 않고 다음 회차(5분)에 이어서
        if (isStateTrigger && !result.paused && !result.truncated) _stateTriggerRanAt.set(j.id, Date.now());
        summary.matched += result.matched;
        summary.enqueued += result.enqueued;
        summary.skipped += result.skipped;
      } catch (err: any) {
        console.error(`[JourneyTrigger] 여정=${j.id} 처리 실패:`, err?.message || err);
      }
    }

    if (summary.matched > 0 || summary.enqueued > 0) {
      console.log(`[JourneyTrigger] 처리 완료 — matched=${summary.matched} enqueued=${summary.enqueued} skipped=${summary.skipped}`);
    }
    // ★ 2026-09-30 V2 5차 — 진입이 닫히고 진행 중 고객이 다 끝난 옛 판은 끝남으로(실패해도 진입과 무관).
    try {
      const ended = await endDrainedVersions();
      if (ended > 0) console.log(`[JourneyTrigger] 옛 판 마무리 끝 ${ended}개 → ended`);
    } catch (err: any) {
      console.warn('[JourneyTrigger] 옛 판 마무리 확인 실패(다음 회차 재시도):', err?.message || err);
    }
  } finally {
    workerRunning = false;
  }

  return summary;
}

export function startJourneyTriggerWatcher(): void {
  const intervalMs = 5 * 60 * 1000;
  setInterval(() => {
    runJourneyTriggerWatcher().catch((err) => console.error('[JourneyTrigger] 예외:', err));
  }, intervalMs);
  setTimeout(() => {
    runJourneyTriggerWatcher().catch((err) => console.error('[JourneyTrigger] 초기 실행 예외:', err));
  }, 90 * 1000);
  console.log('[JourneyTrigger] 스케줄러 시작 (5분 주기)');
}

// ════════════════════════════════════════════════════════════════════
// 여정별 trigger 처리
// ════════════════════════════════════════════════════════════════════

/**
 * ★ 2026-11-04 C99 CT-D5 — 날짜 단위 진입 소유를 거는 여정인가 = 구매 계열(주문 완료 · 첫 구매 · 휴면 복귀).
 *   상품 재구매는 빼다 — 상품 키가 문마다 달라 저장한 문 하나만 진입한다(걸면 몰에서 산 고객의 매장 줄이 빠지는데 몰 문은 못 들어와 진입 0 · 구조체크 SC-3).
 */
function ownsPurchaseDay(j: ActiveJourney): boolean {
  return usesPurchaseLedger(j.trigger_event) && j.trigger_event !== PRODUCT_TRIGGER_EVENT;
}

/** 이전 구매 이력으로 진입을 가르는 여정인가(첫 구매 보호 대상) */
function judgesPriorPurchase(j: ActiveJourney): boolean {
  const f = j.trigger_filters || {};
  return j.trigger_event === 'purchase.first' || j.trigger_event === 'customer.dormant_return'
    || (j.trigger_event === 'cdp.purchase' && (f.exclude_first_purchase === true || f.exclude_dormant_return === true));
}

/**
 * ★ 2026-11-11 C129(D11) — 날짜형 시작 = 대상이 하루만 열리는 시작(생일 임박 · 연 단위 포인트 소멸).
 *   그날 훑지 못하면(멈춤 · 서버 정지) 그 해 진입 0 이던 것 → 훑은 날(journeys.last_state_cursor_on)을 남기고 못 훑은 날의 대상을 날짜가 지나기 전까지 따라잡는다.
 *   휴면 · 미사용 일수 방식 포인트 소멸 = 조건이 이어지는 시작(다음에 훑으면 그대로 잡힌다) → 해당 없음.
 */
export function isDateEdgeTrigger(triggerEvent: string, filters: any): boolean {
  if (triggerEvent === 'customer.birthday_approaching') return true;
  return triggerEvent === 'customer.points_expiring' && resolvePointsExpiringConfig(filters || {}).mode === 'annual_date';
}

/**
 * 훑은 날 기록(C129 D11) — 조건이 맞으면 같은 값이어도 다시 써서 1행을 돌려준다 = **끝난 회차의 유일한 증거**(앞 회차가 올려 둔 기록은 이번 회차를 대신하지 않는다).
 *   조건 = 켜짐 · 시작 설정 그대로(세대) · 여정 조건이 이 회차가 처음 읽은 값 그대로(jsonb 구조 비교 · 세대를 올리지 않는 편집도 잡는다) · KST 오늘이 아직 기준일
 *   (지금 시각 = clock_timestamp · 넣기 트랜잭션이 잠금을 기다리다 자정을 넘겨도 어제로 보지 않는다).
 *   0행 = 그사이 무언가 바뀌었다 → 기록하지 않는다 = 다음 회차가 창을 다시 계산한다(추출의 창 안 제외가 이미 넣은 고객을 뺀다).
 */
async function markStateScan(run: { query: (text: string, params?: any[]) => Promise<any> }, j: ActiveJourney, expect: StartExpect, on: string): Promise<boolean> {
  const params: any[] = [j.id, j.company_id, on, JSON.stringify(j.trigger_filters || {})];
  const r = await run.query(
    `UPDATE journeys SET last_state_cursor_on = $3::text::date
      WHERE id = $1::uuid AND company_id = $2::uuid AND status = 'active'
        AND ${KST_CLOCK_DATE_SQL}::text = $3::text
        AND COALESCE(trigger_filters, '{}'::jsonb) = $4::jsonb${startSameSql(params, expect)}
      RETURNING id`,
    params,
  );
  return (r?.rows?.length || 0) === 1;
}

type TriggerRunResult = { matched: number; enqueued: number; skipped: number; paused?: boolean; truncated?: boolean };
/** 날짜형 시작의 회차 상태(C129 D11) — dateEdge = 이 회차가 날짜형 회차 잠금 안에서 돈다 · scan = 읽은 기준일 · done = 기록 문장이 1행을 돌려줬다(끝난 회차의 유일한 증거) */
interface DateScanCtx { dateEdge: boolean; scan?: JourneyDateScan; done: boolean }

/** 날짜형 회차 잠금의 이름(여정마다 하나 · journey-lineage withJourneySessionLock) */
export const DATE_SCAN_LOCK_SPACE = 'journey-date-scan';

/**
 * 날짜형 시작의 회차를 연다(C129 D11 · Codex 구현 2R) — 한 문장으로 ① 기준일(KST 오늘) ② 못 훑은 날 수(옛 기록과의 간격) 를 읽고
 *   ③ **그날을 미완료로 먼저 내려 둔다**(기록이 오늘 이상이면 어제로 · 그보다 옛날 · 없음은 그대로).
 *   끝났을 때만 기록 문장(markStateScan)이 오늘로 올린다 → 회차가 잘리든 · 상한 초과로 멈추든 · 예외로 끊기든 · 프로세스가 죽든 그날은 미완료로 남고,
 *   다음 날 회차가 간격으로 그날의 창을 다시 본다(끝난 뒤에 되돌리는 쓰기가 없으므로 그 쓰기가 실패할 일도 없다).
 *   아침에 끝난 날의 저녁 회차 = 옛 기록이 오늘 → 간격 0 → 못 훑은 날 0(오늘 창만) · 내려 둔 값 = 어제.
 */
const OPEN_STATE_SCAN_SQL =
  `WITH cur AS (SELECT last_state_cursor_on AS was FROM journeys WHERE id = $1::uuid AND company_id = $2::uuid FOR UPDATE)
   UPDATE journeys j
      SET last_state_cursor_on = CASE WHEN cur.was >= ${KST_TODAY_DATE_SQL} THEN ${KST_TODAY_DATE_SQL} - 1 ELSE cur.was END
     FROM cur
    WHERE j.id = $1::uuid AND j.company_id = $2::uuid
   RETURNING ${KST_TODAY_DATE_SQL}::text AS scan_on, (${KST_TODAY_DATE_SQL} - cur.was) AS gap`;

/**
 * ★ 2026-11-11 C129(D11) — 날짜형 시작의 한 회차(열기 → 뽑기 → 넣기 → 기록)를 감싼다.
 *   ① **한 여정의 회차는 프로세스 사이에서도 하나씩**(세션 잠금 · Codex 구현 3R): 열고 닫는 사이에 다른 프로세스의 회차가 끼면 서로의 미완료 · 완료를 덮는다
 *      (값을 비교해 가려내려던 장치는 같은 값으로 연 두 회차를 못 가른다) → 다른 프로세스가 돌고 있으면 이 회차는 열지도 않고 넘긴다(다음 5분 회차가 다시).
 *   ② 끝난 회차 = 기록 문장이 1행을 돌려준 회차뿐(ctx.done) — 그 밖의 결말은 1시간 쉼에 넣지 않는다(truncated). 본문의 나가는 길마다 따로 챙기지 않는다
 *      (Codex 설계 4R · 5R · 구현 1R 같은 부류). 그날을 미완료로 두는 것은 회차를 열 때 이미 했다(OPEN_STATE_SCAN_SQL) → 예외로 나가도 따로 할 일이 없다.
 *   날짜형 시작이 아니거나 칸이 없으면 잠금 · 열기 없이 본문 결과 그대로(종전).
 */
async function runJourneyTriggerRound(j: ActiveJourney): Promise<TriggerRunResult> {
  const ctx: DateScanCtx = { dateEdge: isDateEdgeTrigger(j.trigger_event, j.trigger_filters) && await stateCursorColumnReady(), done: false };
  if (!ctx.dateEdge) return processJourneyTrigger(j, ctx);
  const got = await withJourneySessionLock(DATE_SCAN_LOCK_SPACE, j.id, false, () => processJourneyTrigger(j, ctx));
  if (!got.locked) return { matched: 0, enqueued: 0, skipped: 0, truncated: true };
  return ctx.scan && !ctx.done ? { ...got.value, truncated: true } : got.value;
}

async function processJourneyTrigger(j: ActiveJourney, ctx: DateScanCtx): Promise<TriggerRunResult> {
  j.lineageIds = await lineageJourneyIds(j.id);
  // ★ Phase 3: 구매·예약·배송(custom_order_shipped) · ★ C178 카페24 주문 · CS 다섯은 이벤트 커서 경로(누락 0 + 정확히 1회 + properties 동봉). 그 외는 공유 컨트롤타워 추출.
  const cursorEvent = resolveCdpCursorEventName(j.trigger_event);
  // ★ 2026-09-30 V2 3차 — 상품 재구매: 상품이 없으면 영영 0건이다 — 조용히 0건으로 두지 않고 사유를 남겨 멈춘다(판정 불가 = 멈춤).
  // ★ 2026-11-04 C99 T7 — 상품 키는 문마다 다르다(자사몰 상품 id ↔ 매장 상품 코드) → 저장한 문 하나만 돌린다(다른 문 커서는 건너뜀).
  //   옛 「저장한 문 ≠ 지금 문 = 멈춤」은 지웠다(두 문 회사에서 몰 주문이 한 달 없으면 매장 상품 여정이 멈췄다 · 문 판정 자체를 없앰).
  let productDoor: 'mall' | 'ledger' | null = null;
  if (j.trigger_event === PRODUCT_TRIGGER_EVENT) {
    try {
      productDoor = normalizeProductFilters(j.trigger_filters).door;
    } catch (e: any) {
      const why = e instanceof JourneyInputError ? e.message : '상품 설정을 읽지 못했어요.';
      await pauseJourneyForCompany(j.id, j.company_id, `상품 재구매 설정 오류: ${why}`, startExpectOf(j));
      return { matched: 0, enqueued: 0, skipped: 0, paused: true };
    }
  }
  // ★ 2026-10-28 자사몰 대비 K11 첫 구매 보호(검증 수정 14) — 그 회사의 어느 몰이든 첫 가져오기가 도는 동안 이전 구매로 판정하는 여정
  //   (첫 구매 · 휴면 복귀 · 주문 완료의 첫 구매 빼기 · 휴면 복귀 빼기)은 커서를 세운다(보류 = 기다림 · 상한 48시간 < 3일 창).
  //   옛 구매가 다 들어오기 전에 「이전 구매 없음」으로 읽으면 단골에게 첫 구매 문자가 나간다.
  if (cursorEvent && judgesPriorPurchase(j) && await isFirstImportRunning(j.company_id)) return { matched: 0, enqueued: 0, skipped: 0 };
  if (cursorEvent) {
    if (productDoor === 'ledger') return drainCursorDoor(() => processPurchaseLedgerJourney(j));   // ★ C99 T7 매장 상품 = 원장 문만
    const fromEvents = await drainCursorDoor(() => processCdpCursorJourney(j, cursorEvent));
    // ★ 2026-08-01 §11-4: 구매는 문이 둘이다(자사몰 cdp_events / 싱크 purchases 원장).
    //   원장을 이벤트로 복사하지 않고 그대로 읽는다 — 진실이 하나여야 중복 진입이 구조로 막힌다.
    //   앞 문에서 대량 차단으로 정지했으면 뒤 문은 돌리지 않는다(정지한 여정에 진입을 더 넣지 않는다).
    // ★ 2026-11-04 C99 T2 — 두 문을 늘 다 돈다(옛 「자사몰 문이 살아 있으면 원장 문을 닫는다」 삭제) · 같은 날 다른 문 진입은 CT-D5 가 거른다.
    if (!usesPurchaseLedger(j.trigger_event) || productDoor === 'mall' || fromEvents.paused) return fromEvents;
    const fromLedger = await drainCursorDoor(() => processPurchaseLedgerJourney(j));
    return {
      matched: fromEvents.matched + fromLedger.matched,
      enqueued: fromEvents.enqueued + fromLedger.enqueued,
      skipped: fromEvents.skipped + fromLedger.skipped,
    };
  }
  // ★ 2026-08-01 Codex 1R 수용 — 판정 불가는 발송하지 않는다(fail-closed).
  //   신규 고객 여정인데 이 회사 데이터로 기존/신규를 가릴 근거가 하나도 없으면, "진입 원장에 없다"는
  //   이유만으로 기존 고객이 후보가 된다. 활성화 뒤 싱크에이전트가 기존 고객 DB를 처음 적재하는
  //   순간 그 회사 전원이 그렇게 된다 — 10년 단골에게 환영 문자가 나간다.
  //   생성·활성화 화면 게이트는 **이미 활성인 여정**을 막지 못하므로 런타임에서도 막는다.
  //   조용히 0건으로 두지 않고 사유를 남겨 정지한다 — 화면에서 원인을 볼 수 있어야 한다.
  //   ★ 2026-08-01 Codex 3R — 회사 능력은 **게이트에만** 쓴다. 추출에 넘기지 않는다.
  //     추출의 술어는 고객 데이터로만 평가되므로(journey-identity-signals) 능력을 알 필요가 없고,
  //     넘기면 능력을 읽은 시점과 고객 행을 읽는 시점이 갈려 경합이 생긴다.
  if (j.trigger_event === 'customer.created') {
    const judgement = resolveNewCustomerJudgement(await getCompanyIdentityCapability(j.company_id));
    if (!judgement.canJudge) {
      await pauseJourneyForCompany(j.id, j.company_id, `신규 고객 판정 불가: ${judgement.reason}`, startExpectOf(j));
      console.log(`[JourneyTrigger] 신규 판정 근거 없음 → 정지 journey=${j.id} company=${j.company_id}`);
      return { matched: 0, enqueued: 0, skipped: 0 };
    }
  }

  // 추출 = journey-target-extractor 공유 컨트롤타워. journeyId + 재진입 정보 전달.
  //   휴면·생일·포인트는 진입 안티조인으로 회차마다 다음 분이 들어와 501번째+ 누락이 없다.
  // ★ 2026-11-05 C104 G5 — 추출 입력 = 진입 입력 CT(세는 자리들과 같은 값 · 잠금 뒤 계보 다시 읽기는 그대로)
  const entry = await journeyEntryInputs(j.company_id, j.id);
  const reentry = entry.reentry;
  // ★ Fix #2 (2026-06-05): 대량 차단기를 LIMIT 500이 무력화하던 문제 정정.
  //   상한 설정 시 cap+1까지 추출 → 진짜 급증(후보 > 상한)만 정지. 미설정이면 한 회차 최대 JOURNEY_COUNT_CAP(10만) · 남은 분은 다음 회차(위 진입 안티조인 · 버리지 않는다 · 뿌리 R40).
  //   ★ 2026-11-01 정정 — 옛 주석 「500 스로틀로 회차 분산」은 상수 값(100000)과 달랐다(값을 읽고 쓴다).
  const cap = j.threshold_recipients_per_step;
  let extractLimit = cap != null ? Number(cap) + 1 : JOURNEY_COUNT_CAP;
  // ★ 2026-10-20 여정 V.3 §8-1 — 하루 몫(backfill_per_day · 상한과 다른 값): 기존 고객을 KST 하루 몫만큼 나눠 받는다.
  //   오늘 이미 들어온 수를 빼고 남은 몫만 · 한 회차는 상한까지 · 하루 몫이 있으면 「상한 초과 = 여정 전체 멈춤」 대신 다음 회차 · 다음 날로 넘긴다.
  const backfill = backfillPerDayOf(j);
  if (backfill != null) {
    const room = backfill - (await countEnteredTodayKst(j.id));
    if (room <= 0) return { matched: 0, enqueued: 0, skipped: 0 };
    extractLimit = Math.min(room, cap != null ? Number(cap) : room);
  }
  // ★ §11-5 #7(Codex 2R) — 관측 적재를 추출보다 먼저: 새 고객의 현재 등급을 state로 기록(진입 없음).
  //   이 행이 없으면 그 고객의 이후 변동을 영영 못 잡는다. 42703(미마이그레이션)만 삼킨다.
  if (j.trigger_event === 'customer.grade_changed') {
    try {
      await observeGradeStateForJourney(j.id, j.company_id);
    } catch (err: any) {
      if (err?.code !== '42703') throw err;
      console.warn(`[JourneyTrigger] 등급 state 관측 — 컬럼 미마이그레이션(§11-D-3 DDL 필요) journey=${j.id}`);
    }
  }
  // ★ 2026-10-20 V.3 §18 — 앞 여정을 마치면: 후보마다 앞 실행 id 를 진입 표식으로 싣는다(한 번 마침 = 한 번 진입 · 상한 · 넣기는 아래 공용).
  //   ★ Codex 적대 A 1R — 설정(앞 여정 · 결과 · 기준 시각)은 추출 직전에 다시 읽고, 넣기가 계보 잠금 안에서 같은 값인지 다시 확인한다
  //     (그사이 떼기 · 옮기기 · 결과 바꾸기가 커밋되면 옛 설정의 후보는 넣지 않는다 · 같은 표식은 잠금 안에서 한 번만).
  // ★ 2026-11-11 C129(D11) — 날짜형 시작: 회차를 연다 = 기준일 · 못 훑은 날 수를 읽고 그날을 미완료로 내려 둔다(한 문장 · 간격 · 추출 · 기록이 같은 날).
  //   여정 설정은 다시 읽지 않는다 — 추출 · 상한 · 시작 설정 확인은 이 회차가 처음 읽은 행(j) 한 벌 그대로(조건만 다시 읽으면 새 세대 + 옛 상한이 섞인다).
  let scan: JourneyDateScan | undefined;
  if (ctx.dateEdge) {
    const sr = await query(OPEN_STATE_SCAN_SQL, [j.id, j.company_id]);
    if (sr.rows[0]) {
      scan = { on: String(sr.rows[0].scan_on), catchUpDays: sr.rows[0].gap == null ? 0 : Math.max(0, Number(sr.rows[0].gap) - 1) };
      ctx.scan = scan;   // 여기부터 이 회차가 끝났는지는 감싸는 함수(runJourneyTriggerRound)가 본다
    }
  }
  let afterProps: Record<string, Record<string, any>> | undefined;
  let expect: StartExpect = startExpectOf(j);
  let ids: string[];
  if (j.trigger_event === 'journey.after') {
    const cur = await query(
      `SELECT trigger_filters, last_event_cursor::text AS cursor FROM journeys WHERE id = $1::uuid AND company_id = $2::uuid AND trigger_event = 'journey.after' AND status = 'active'`,
      [j.id, j.company_id],
    );
    const tf = cur.rows[0]?.trigger_filters || null;
    const cursor: string | null = cur.rows[0]?.cursor ?? null;
    const cfg = tf ? readAfterConfig(tf) : null;
    if (!cfg || !cursor) return { matched: 0, enqueued: 0, skipped: 0 };
    expect = startExpectOf(j, { root: cfg.root, outcome: cfg.outcome, cursor }, tf);
    const rows = await selectAfterJourneyCandidates(j.company_id, tf, extractLimit, j.id, reentry, entry.scopeSql, entry.consent, cursor);
    ids = rows.map((x) => x.customerId);
    afterProps = Object.fromEntries(rows.map((x) => [x.customerId, { __entry: { src: 'after', key: x.afterExecId } }]));
  } else {
    ids = await selectJourneyTargetCustomerIds(j.company_id, j.trigger_event, j.trigger_filters || {}, extractLimit, j.id, reentry, entry.scopeSql, entry.consent, scan);
  }
  if (ids.length === 0) {
    // ★ C129(D11) 후보 0 = 창을 다 봤다 → 기록 문장(0행이면 = 그사이 조건 · 날이 바뀜 = 끝나지 않은 회차 → 감싸는 함수가 닫는다)
    if (scan) ctx.done = await markStateScan({ query }, j, expect, scan.on);
    return { matched: 0, enqueued: 0, skipped: 0 };
  }
  if (entryCapExceeded(cap, backfill, ids.length)) {
    const paused = await pauseJourneyForCompany(
      j.id,
      j.company_id,
      `대량 진입 감지 (신규 후보 ${Number(cap)}건 초과). 자동 정지, 담당자 확인 필요`,
      expect,
    );
    if (!paused) return { matched: ids.length, enqueued: 0, skipped: ids.length };   // 그사이 시작 설정이 바뀜 = 옛 후보 · 다음 회차가 새 설정으로
    console.warn(`[JourneyTrigger] 대량 차단 — journey=${j.id} 신규 후보 > 상한 ${cap} → 정지`);
    return { matched: ids.length, enqueued: 0, skipped: ids.length, paused: true };
  }
  // ★ 2026-11-02 설계서 3-8 · D5 — 진입 정보 = entryPropsFor 한 곳(재진입과 같은 함수 · 장바구니 = 담은 상품 · 포인트 소멸 = 진입 때 포인트) · 앞 여정을 마치면 = 앞 실행 표식
  // ★ 2026-11-02 설계서 3-7 · D4 — 회차 상한에 닿았다 = 남은 분이 있을 수 있다(상태 트리거도 다음 회차에 바로 이어서)
  const cut = ids.length >= extractLimit;
  // ★ 2026-11-11 C129(D11) — 날짜형 시작: 기록하는 회차 = 창을 다 본 회차(잘리지 않음) 또는 하루 몫 여정의 회차(그날 몫 = 종전 뜻).
  //   회차 상한으로 잘린 회차는 기록 문장을 돌리지 않는다 → 끝나지 않은 회차(그날은 회차를 열 때 이미 미완료 · 다음 5분 회차가 이어서).
  const r = await enqueueCandidates(j, ids, afterProps ?? await entryPropsFor(j, ids, entry.scopeSql), expect, scan ? { on: scan.on, advance: !cut || backfill != null } : undefined);
  if (r.scanDone) ctx.done = true;
  return { matched: r.matched, enqueued: r.enqueued, skipped: r.skipped, truncated: cut };
}

// ════════════════════════════════════════════════════════════════════
// ★ Phase 3: cdp 이벤트 커서 처리 (구매·예약) — 커서 이후~지금 이벤트 전수, 진입+커서 전진을 한 트랜잭션.
// ════════════════════════════════════════════════════════════════════

interface CursorRunResult {
  matched: number;
  enqueued: number;
  skipped: number;
  /** 대량 차단으로 여정을 정지시켰는가 — 뒤따르는 문을 돌리지 않기 위한 신호. */
  paused?: boolean;
  /** ★ 2026-11-02 E1-3 — 묶음이 잘렸는가(남은 분이 있다) · 커서가 앞으로 갔는가(이어 읽어도 같은 묶음을 다시 잡지 않는다) */
  truncated?: boolean;
  advanced?: boolean;
}

/**
 * ★ 2026-11-02 엔진 재설계 E1-3 — 사건 · 원장 문 = 묶음(1000)을 여정 몫(20초) 안에서 이어 읽는다(한 묶음 = 한 트랜잭션 그대로).
 *   멈춤(대량 차단) · 커서 안 움직임 · 잘리지 않음 · 몫 넘음 = 끝(남은 분 = 다음 회차 · 버림 0).
 */
async function drainCursorDoor(door: () => Promise<CursorRunResult>): Promise<CursorRunResult> {
  const startedAt = Date.now();
  const sum: CursorRunResult = { matched: 0, enqueued: 0, skipped: 0 };
  for (;;) {
    const r = await door();
    sum.matched += r.matched;
    sum.enqueued += r.enqueued;
    sum.skipped += r.skipped;
    if (r.paused) return { ...sum, paused: true };
    if (!r.truncated || !r.advanced || Date.now() - startedAt >= JOURNEY_DOOR_SLICE_MS) return sum;
  }
}

/** 커서 한 회차에 읽는 최대 행 수. 남은 것은 다음 회차가 이어 읽는다(누락 0). */
const CDP_EVENT_CHUNK = 1000;

/**
 * 커서 창 끝 — DB 시계에서 받아 1분 물린다(§11-B 안전 지연).
 *   적재는 트랜잭션 안에서 시각을 찍는데 PostgreSQL의 NOW()는 **트랜잭션 시작 시각**이다.
 *   적재 트랜잭션이 먼저 시작되고 우리 SELECT가 먼저 실행되면 그 행은 안 보이는데,
 *   창을 지금 시각까지 소모하면 나중에 커밋된 그 행은 이미 커서 뒤라 영영 안 잡힌다.
 *   ⚠ 지연은 적재 트랜잭션이 그 안에 끝난다는 가정 위의 완화지 증명이 아니다.
 *   커서보다 뒤로 물러나지 않게 max를 씌운다(활성화 직후 커서가 지금이면 창이 음수가 된다).
 */
async function resolveCursorWindow(cursorAt: Date | string | null): Promise<{ cursorStart: Date | string; windowEnd: Date }> {
  const wr = await query(`SELECT NOW() - INTERVAL '1 minute' AS w`);
  const lagged: Date = wr.rows[0].w;
  const cursorStart = cursorAt || lagged;   // 커서 없으면 빈 창(다음 회차부터)
  const windowEnd = new Date(Math.max(new Date(lagged).getTime(), new Date(cursorStart).getTime()));
  return { cursorStart, windowEnd };
}

/**
 * §11-5 #2·#5 — 구매 전이 자격 필터. 첫 구매 = 이전 구매 0건 / 휴면 복귀 = 직전 구매가 휴면 기준일 이상 과거.
 *   batch.ids만 좁힌다 — 커서는 자격과 무관하게 전진해야 같은 구매를 다음 회차가 다시 재평가하지 않는다.
 *   이력 판정은 selectLastPriorPurchase(양 문 합산)가 소유. 진입 시각은 배치 행의 발생 시각(첫 등장)이다.
 */
async function qualifyPurchaseTransition(j: ActiveJourney, batch: CdpCursorBatch, fetched: CdpEventRow[]): Promise<void> {
  // ★ 0930 Codex 1R — 자격 · 진입 변수는 플래너가 실제로 소비한 행(앞 CDP_EVENT_CHUNK 건)만 본다. 절단 판별용으로 한 건 더 읽은 행은
  //   다음 회차 몫이다(그 행으로 먼저 진입시키면 다음 회차에 같은 사건으로 또 들어간다). 두 호출부 모두 같은 CHUNK 로 계획한다.
  const rows = fetched.length > CDP_EVENT_CHUNK ? fetched.slice(0, CDP_EVENT_CHUNK) : fetched;
  // ★ 2026-09-30 V2 3차 — 상품 재구매 = 고른 상품이 든 구매만(같은 자리 · 커서는 자격과 무관하게 전진).
  if (j.trigger_event === PRODUCT_TRIGGER_EVENT) {
    qualifyProductBatch(batch, rows, normalizeProductFilters(j.trigger_filters).product_keys);
    return;
  }
  // ★ 2026-09-30 V2 3차 — 겹침 해소(담당자가 고른 것만): 주문 완료 여정에서 첫 구매 고객 빼기 = 이전 구매가 있는 고객만.
  //   키가 없는 기존 행은 그대로(아래 return). 첫 구매 여정과 같은 판정(양 문 합산 이전 구매)을 쓴다.
  const excludeFirst = j.trigger_event === 'cdp.purchase' && (j.trigger_filters || {}).exclude_first_purchase === true;
  // ★ 2026-10-20 여정 V.3 §8-2 — 「돌아온 고객은 환영만」: 주문 완료 여정에서 휴면에서 돌아온 이번 구매를 뺀다(휴면 복귀 여정이 환영을 맡는다 ·
  //   다음 구매부터는 직전 구매가 가까워 자연히 주문 완료가 받는다 = 이어짐). 기준 = 그 회사에 켜진 휴면 복귀 여정의 기준일(여럿이면 가장 짧은 값 ·
  //   휴면 복귀 판정과 같은 클램프) · 켜진 휴면 복귀가 없으면 겹침도 없어 빼지 않는다.
  const excludeDormant = j.trigger_event === 'cdp.purchase' && (j.trigger_filters || {}).exclude_dormant_return === true;
  const excludeDormantDays = excludeDormant ? await loadDormantReturnDays(j.company_id) : null;
  if (j.trigger_event !== 'purchase.first' && j.trigger_event !== 'customer.dormant_return' && !excludeFirst && excludeDormantDays == null) return;
  if (batch.ids.length === 0) return;
  // 도착 역순 배치(늦게 온 옛 구매가 앞에)에서 첫 등장 행이 최신 구매일 수 있다(Codex 지적) —
  // 자격 판정 기준은 그 고객 배치 행들 중 **가장 이른 발생 시각**으로 잡는다.
  // ★ 2026-12-05 C178 §5-11 — 기준 행 = 진입 행(사건 id · 속성 · 날짜를 그 행으로) · 그 행의 카페24 first_order F = 이전 구매 있음(옛 회원)
  const { enteredAt, firstOrderF } = applyPurchaseBasis(batch, rows);
  const hasPrior = (id: string, prior: Map<string, unknown>) => prior.has(id) || firstOrderF.has(id);
  const prior = await selectLastPriorPurchase(
    j.company_id,
    batch.ids.map((id) => ({ customerId: id, enteredAt: enteredAt.get(id) ?? new Date() })),
  );
  if (j.trigger_event === 'purchase.first') {
    // 이전 구매가 하나라도 있으면 첫 구매가 아니다 — 3년 단골에게 "첫 구매 감사"가 나가는 경로 차단.
    batch.ids = batch.ids.filter((id) => !hasPrior(id, prior));
    return;
  }
  if (excludeFirst) {
    batch.ids = batch.ids.filter((id) => hasPrior(id, prior));
    if (excludeDormantDays == null) return;
  }
  if (excludeDormantDays != null) {
    batch.ids = batch.ids.filter((id) => {
      const last = prior.get(id);
      if (!last) return true;   // 이전 구매 없음 = 첫 구매(복귀 아님) · 첫 구매 빼기는 위 갈래가 정한다
      const at = new Date(enteredAt.get(id) ?? Date.now()).getTime();
      if (at - new Date(last).getTime() >= excludeDormantDays * 24 * 3600 * 1000) return false;
      return true;
    });
    return;
  }
  // 휴면 복귀 — 직전 구매가 휴면 기준일 이상 과거여야 "돌아온 것"이다. 이전 구매가 없으면 첫 구매지 복귀가 아니다.
  const days = clampInt((j.trigger_filters || {}).dormant_days, 30, 1, 100000);
  const ms = days * 24 * 3600 * 1000;
  batch.ids = batch.ids.filter((id) => {
    const last = prior.get(id);
    if (!last) return false;
    const at = new Date(enteredAt.get(id) ?? Date.now()).getTime();
    return at - new Date(last).getTime() >= ms;
  });
}

/** ★ V.3 §8-1 — 하루 몫 · 상한 판정 = journey-step-limits 한 곳(★ 2026-10-25 #12 · 재진입 · 시뮬레이션이 같은 함수). */
export { backfillPerDayOf };

/** ★ V.3 §8-1 — 오늘(KST) 이 여정에 들어온 실행 수(대조군 포함 · 진입이 곧 몫을 쓴다). */
async function countEnteredTodayKst(journeyId: string): Promise<number> {
  const r = await query(ENTERED_TODAY_KST_SQL, [journeyId]);
  return Number(r.rows[0]?.n || 0);
}

/** ★ V.3 §8-2 — 회사에 켜진 휴면 복귀 여정의 기준일(가장 짧은 값 · 없으면 null). 휴면 복귀 자격 판정과 같은 클램프(기본 30 · 1~100000). */
async function loadDormantReturnDays(companyId: string): Promise<number | null> {
  const r = await query(
    // ★ Codex 적대 A6 — 진입이 닫혔거나 마지막 날이 지난 판(진행 중 고객 마무리분)은 빼지 않는 기준이다(그 판은 새 고객을 안 받아 양쪽 다 놓친다).
    `SELECT trigger_filters->>'dormant_days' AS days FROM journeys
      WHERE company_id = $1::uuid AND trigger_event = 'customer.dormant_return' AND status = 'active' AND archived_at IS NULL${await entryOpenClause()}`,
    [companyId],
  );
  if (r.rows.length === 0) return null;
  return Math.min(...r.rows.map((x: any) => clampInt(x.days, 30, 1, 100000)));
}

/** 커서 쓰기 — 문장 하나 + 넣을 배치에서 값을 뽑는 함수(「주문마다」는 잠금 안에서 배치를 다시 정하므로 값이 그 결과를 따른다) */
interface CursorWrite { sql: string; paramsOf: (b: CdpCursorBatch) => any[] }
/**
 * ★ 2026-12-05 C178 「주문마다」(설계서 §5-6-2) — 잠금 안에서 배치를 다시 정할 재료. 같은 고객의 열린 실행(들어온 지 이 분 안)이 있으면 그 고객 사건은 보류.
 *   10분 = 즉시 알림 하나짜리 여정의 실행이 실행기 한 회차에 끝나는 시간 · 그보다 오래 열린 실행(발송 재시도)은 보류하지 않는다(커서가 오래 서지 않게).
 */
interface PerEventPlan { rows: CdpEventRow[]; windowEnd: Date; axis: CdpCursorAxis; currentCursor: CdpCursorPosition }
export const PER_EVENT_HOLD_MINUTES = 10;
const PER_EVENT_HELD_SQL =
  `SELECT DISTINCT e.customer_id::text AS id FROM journey_executions e
    WHERE e.journey_id = ANY($1::uuid[]) AND e.customer_id = ANY($2::uuid[]) AND ${openExecutionSql('e')}
      AND e.entered_at > NOW() - INTERVAL '${PER_EVENT_HOLD_MINUTES} minutes'`;

/**
 * 커서 배치 공통 뒷부분 — 대량 차단 → 첫 step → (진입 전부 + 커서 전진)을 한 트랜잭션.
 *
 * 구매는 문이 둘(자사몰 이벤트 / 싱크 원장)인데 커서 규약이 같다. 두 벌로 두면 한쪽만 고쳐지므로
 * 원천에 따라 달라지는 것(커서 컬럼·조회 SQL)만 호출부에 남기고 나머지는 여기 하나로 모은다.
 * ★ C178 — cursor = null 이면 커서를 건드리지 않는다(즉시 진입 · enterJourneyEventsNow) · perEvent = 잠금 안에서 보류를 읽고 배치를 다시 정한다.
 */
async function finishCursorBatch(
  j: ActiveJourney,
  batch: CdpCursorBatch,
  cursor: CursorWrite | null,
  sourceLabel: string,
  perEvent?: PerEventPlan,
): Promise<CursorRunResult> {
  const ids = batch.ids;
  // ★ 2026-11-04 C99 CT-D5 — 구매 계열 진입의 문(사건 문 = 자사몰 · 원장 문 = 매장) · 날짜 단위 소유(넣기 전 잠금 안에서 다시 본다 · 표식에 문 · 날짜)
  const ownDoor: 'mall' | 'ledger' | null = ownsPurchaseDay(j) ? (sourceLabel === 'ledger' ? 'ledger' : 'mall') : null;
  // ★ V.3 §18(Codex 적대 A 3R) — 이 회차가 읽은 시작 설정(세대 포함). 커서 전진도 같은 조건을 붙여, 그사이 붙이기 · 떼기가 있었으면 0행(커서 보존).
  const expect = startExpectOf(j);
  const moveCursor = async (run: { query: (text: string, params?: any[]) => Promise<any> }, b: CdpCursorBatch): Promise<boolean> => {
    if (!cursor) return false;
    const params = cursor.paramsOf(b);
    const moved = await run.query(cursor.sql + startSameSql(params, expect), params);
    return (moved.rowCount || 0) > 0;
  };

  // 대량 차단기 — 후보 과다 시 정지+사유(커서 전진 안 함 → 재활성화 시 재평가).
  const cap = j.threshold_recipients_per_step;
  if (entryCapExceeded(cap, backfillPerDayOf(j), ids.length)) {
    const paused = await pauseJourneyForCompany(
      j.id,
      j.company_id,
      `대량 진입 감지 (${ids.length}건 > 상한 ${cap}건). 자동 정지, 담당자 확인 필요`,
      expect,
    );
    if (!paused) return { matched: ids.length, enqueued: 0, skipped: ids.length };
    console.warn(`[JourneyTrigger] 대량 차단(${sourceLabel}) — journey=${j.id} 후보=${ids.length} 상한=${cap} → 정지`);
    return { matched: ids.length, enqueued: 0, skipped: ids.length, paused: true };
  }

  const firstStepRes = await query(
    `SELECT id, delay_hours, delay_mode, target_hour_kst, step_type, channel, alimtalk_next_type FROM journey_steps WHERE journey_id = $1::uuid AND step_order = 1`,
    [j.id]
  );
  // step 없거나 후보 0이어도 커서는 전진(이 창/chunk 처리 완료 표시 — 누락 방지).
  if (firstStepRes.rows.length === 0 || ids.length === 0) {
    const advanced = await moveCursor({ query }, batch);
    return { matched: ids.length, enqueued: 0, skipped: ids.length, truncated: batch.truncated, advanced };
  }

  // ★ 정확히 1회: 진입 전부 + 커서 전진을 한 트랜잭션 (크래시 시 통째 롤백 → 다음 회차 동일 창 재처리, 중복 0).
  const holdoutPct = await getJourneyHoldoutPct(j.id);  // ★ 2026-07-11 홀드아웃 — 여정당 1회 조회
  // ★ 2026-09-30 V2 3차 — 진입 교체(새 여정 · 직접 켠 여정만): 새 주기가 오면 옛 실행을 목표 달성으로 닫고 새로 넣는다(같은 트랜잭션).
  // ★ 0930 Codex 1R — 교체는 재진입이 허용된 여정에서만(재진입 불가 여정은 옛 판정 그대로 · 닫지 않는다).
  const replaceEntry = usesEntryReplacement(j.trigger_filters) && j.allow_reentry === true;
  let enqueued = 0;
  let skipped = 0;
  let advanced = false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // ★ 0930 Codex 2R · 3R — 재진입 워커 · 새 판 활성화와 한 줄로. 잠금 뒤 다시 읽은 진입 상태 · 계보로 판정한다
    //   (진입이 그사이 닫혔으면 넣지 않고 커서도 그대로 — 새 판이 그 커서를 이어받았다).
    const fresh = await lockLineageEntry(client, j.id);
    if (!fresh.open || !(await startStillSame(client, j, expect))) {
      await client.query('ROLLBACK');
      return { matched: ids.length, enqueued: 0, skipped: ids.length };
    }
    j.lineageIds = fresh.lineageIds;
    // ★ 2026-11-11 C129(D9 · R12) — 첫 발송 시각에 쓰는 첫 칸은 넣는 트랜잭션 안(계보 잠금 뒤 · 넣기 직전)에서 다시 읽는다.
    //   옛: 트랜잭션 앞에서 읽은 값 = 뽑기 · 상한 판정에 걸린 시간만큼 옛 대기 시간으로 첫 문자 시각을 정했다(자동 재진입 워커는 C126 에서 같은 자리로 옮겼다).
    //   칸 편집은 계보 잠금을 쥐지 않는다 → 여기서 읽은 값과 편집 커밋이 엇갈려도 「넣은 뒤 편집」과 같은 순서다. 칸이 없어졌으면 넣지 않는다(커서 그대로).
    const liveFirstRes = await client.query(
      `SELECT id, delay_hours, delay_mode, target_hour_kst, step_type, channel, alimtalk_next_type FROM journey_steps WHERE journey_id = $1::uuid AND step_order = 1`,
      [j.id],
    );
    if (liveFirstRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return { matched: ids.length, enqueued: 0, skipped: ids.length };
    }
    const liveFirst = liveFirstRes.rows[0] as FirstStepRow;
    // ★ 2026-11-02 Codex 구현 1R — 첫 칸 시각의 진입 시각 = 이 트랜잭션의 NOW()(넣는 entered_at 과 같은 값 · 자정 경계에서 하루 묶음 날짜가 갈리지 않게)
    const txNow: Date = (await client.query('SELECT NOW() AS now')).rows[0].now;
    // ★ 2026-12-05 C178 「주문마다」 — 계보 잠금 뒤 보류 고객(열린 실행 · 들어온 지 10분 안)을 읽고 넣을 사건 · 커서를 다시 정한다(설계서 §5-6-2)
    if (perEvent) {
      const customers = Array.from(new Set(perEvent.rows.map((r) => r.customerId)));
      const heldRes = await client.query(PER_EVENT_HELD_SQL, [j.lineageIds || [j.id], customers]);
      const held = new Set<string>(heldRes.rows.map((x: any) => String(x.id)));
      batch = planCdpCursorBatch(perEvent.rows, CDP_EVENT_CHUNK, perEvent.windowEnd, perEvent.axis, { perEvent: true, held, currentCursor: perEvent.currentCursor });
    }
    for (const customerId of batch.ids) {
      // ★ 2026-10-27 자사몰 대비 K1-2 ② — 잠금 안에서 그 고객의 대표 사건이 이 계보에 이미 진입에 쓰였으면 건너뛴다(교체 닫기 · 쿨다운보다 먼저 ·
      //   승격으로 커서를 다시 지나는 같은 사건이 교체 모드에서 옛 실행을 닫고 다시 들어가는 순서를 막는다).
      const entryKey = batch.eventIdByCustomer?.[customerId];
      if (entryKey) {
        const used = await client.query(`SELECT ${triggerEntryUsedSql('$1', '$2::uuid', '$3')} AS used`, [j.lineageIds || [j.id], customerId, String(entryKey)]);
        if (used.rows[0]?.used) { skipped++; continue; }
      }
      // ★ 2026-11-04 C99 CT-D5 — 커서 행 SQL 과 이 잠금 사이에 같은 날 다른 문 진입이 커밋될 수 있다 → 잠금 안에서 한 번 더(그날 먼저 진입한 문이 갖는다)
      const entryDay = ownDoor ? (batch.dayByCustomer?.[customerId] ?? null) : null;
      if (ownDoor && entryDay) {
        const owned = await client.query(`SELECT ${crossDoorEntryOwnedSql('$1', '$2::uuid', '$3::text', '$4::text')} AS owned`, [j.lineageIds || [j.id], customerId, ownDoor, entryDay]);
        if (owned.rows[0]?.owned) { skipped++; continue; }
      }
      // ★ 0930 V2 5차 · Codex 1R — 진입 교체: 시간 쿨다운이 지났을 때만 계보 전체의 진행 중 실행을 닫고 새 주기로 넣는다
      //   (옛 판에서 돌던 주기도 교체 · 닫기와 넣기가 늘 함께 · 닫기만 하고 못 넣는 경우 0). 교체가 아니면 옛 판정 그대로.
      if (replaceEntry) {
        if (!(await cooldownElapsed(j, customerId, client))) { skipped++; continue; }
        // ★ 2026-11-11 C126(D1) — 닫는 대상 = 미완료 전부: 진행 중 = 목표 달성(옛 그대로) · 멈춘 실행 = ended(되살아나 새 주기와 둘이 되지 않게 · 뒤 여정으로 넘어가지 않게)
        for (const lid of j.lineageIds || [j.id]) {
          await client.query(CLOSE_ACTIVE_FOR_REPLACEMENT_SQL, [lid, customerId]);
          await client.query(CLOSE_PAUSED_FOR_REPLACEMENT_SQL, [lid, customerId]);
        }
      } else {
        const allowed = await checkCooldown(j, customerId, client);
        if (!allowed) { skipped++; continue; }
      }
      // ★ 2026-11-02 첫 칸 시각 = 갈래(트리거 계약 · 하루 묶음 = 다음날 칸 시각 · 설계서 3-2 ②)
      const nextRunAt = firstRunAtFor(sendTimingForTrigger(j.trigger_event), liveFirst.delay_mode, Number(liveFirst.delay_hours || 0), liveFirst.target_hour_kst, txNow, { nightExempt: isNightExemptStep(liveFirst) });
      const evProps = batch.propertiesByCustomer[customerId];
      // ★ 2026-09-29 여정 V2 1차 — 진입 표식(__entry): 트리거 사건으로 들어왔다는 것 + 그 사건 id.
      //   생애 지도 "이어받음" 숫자가 ①재진입 워커가 넣은 행(표식 없음)과 ②같은 구매로 두 여정에 동시에 들어온 경우(같은 key)를
      //   가려내는 유일한 근거다(설계서 §3 · 회의론자 최종 검증 1). 발송 · 변수 치환에는 쓰이지 않는다(키 이름이 변수와 겹치지 않음).
      // ★ 2026-11-04 C99 CT-D5 — 구매 계열 = 표식에 문 · 날짜(KST)도 싣는다(같은 날 다른 문 후보를 거르는 근거)
      const entryProps = { ...(evProps || {}), __entry: { src: 'trigger', key: batch.eventIdByCustomer?.[customerId] ?? null, ...(ownDoor && entryDay ? { door: ownDoor, day: entryDay } : {}) } };
      await client.query(INSERT_EXECUTION_SQL, [j.id, customerId, nextRunAt, JSON.stringify(entryProps), holdoutPct]);
      enqueued++;
    }
    // 첫 보류가 배치 첫 행 = 커서 그대로(쓰지 않는다 · 이어 읽기가 같은 행을 다시 잡아 돌지 않게 advanced = false)
    if (!perEvent || batch.newCursor !== perEvent.currentCursor) advanced = await moveCursor(client, batch);
    if (enqueued > 0) {
      await client.query(
        `UPDATE journeys SET stats_total_entered = stats_total_entered + $2, updated_at = NOW() WHERE id = $1::uuid`,
        [j.id, enqueued]
      );
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  return { matched: batch.ids.length, enqueued, skipped, truncated: batch.truncated, advanced };
}

/**
 * 구매 원장(purchases) 문 — 싱크에이전트(ERP·POS)로 들어온 구매 (2026-08-01 §11-4).
 *
 * 이벤트 문과 같은 규약으로 돈다. 다른 것은 셋뿐이다 — 커서 컬럼, 조회 대상, 그리고
 * **발생 시각 창**(이관 전량이 오늘 도착해도 옛 구매는 트리거가 아니다 — 도착 축으로는 못 막는다).
 *
 * ⛔ 커서 컬럼(`last_purchase_cursor`)이 아직 없으면 이 문을 열지 않는다.
 *   컬럼 없이 열면 커서를 못 적어 매 회차 같은 구간을 다시 잡는다(중복 발송·중복 과금).
 *   42703만 폴백한다 — 그 밖 오류를 삼키면 결함이 조용히 0건으로 남는다.
 */
async function processPurchaseLedgerJourney(j: ActiveJourney): Promise<CursorRunResult> {
  const IDLE: CursorRunResult = { matched: 0, enqueued: 0, skipped: 0 };

  // ★ 시각은 **DB 시계 하나로** 판단한다(Codex 지적 수용).
  //   창 끝(자정)과 구매 나이는 DB가 재는데 실행 시간대만 앱 시계로 재면 축이 둘이 된다 —
  //   시계가 어긋나면 발송 시간대가 밀리고, 뒤로 가면 같은 구간을 다시 연다.
  //   창 끝 = **오늘 KST 00:00**. 이게 "하루 모아 다음 날 오전"의 실제 구현이다.
  //   창 끝을 지금 시각으로 두면 실행 시간대 안에 도착한 것이 그날 바로 나가고, 그러면
  //   **고객사가 언제 동기화하느냐에 따라 당일이 되기도 다음 날이 되기도 한다** — 없애려던 주기 의존이 그대로다.
  //   덤: 창 끝이 9시간 이상 과거라 §11-B의 미커밋 적재 경합(안전 지연 1분)이 아예 성립하지 않는다.
  const clk = await query(
    `SELECT (date_trunc('day', NOW() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul') AS cutoff,
            EXTRACT(HOUR FROM (NOW() AT TIME ZONE 'Asia/Seoul'))::int AS kst_hour`,
  );
  const cutoff: Date = clk.rows[0].cutoff;
  if (!isLedgerRunWindowHour(Number(clk.rows[0].kst_hour))) return IDLE;
  // ★ 2026-11-04 C99 T2 — 「자사몰 문이 현역이면 원장 문을 닫는다」 관문을 지웠다(두 문 회사의 매장 구매가 진입에서 빠졌다 · 뿌리 R54).
  //   같은 구매가 두 문으로 와도 같은 날 다른 문 진입이 있으면 후보가 아니다(CT-D5 · 아래 커서 행 SQL · 넣기 반복문 두 겹).

  let cursorAt: Date | null = null;
  // SQL 비교용 원문 — Date는 밀리초 절사라 마지막 밀리초 묶음이 다시 잡힌다(이벤트 문과 같은 이유, 2026-08-02).
  let cursorRaw: string | null = null;
  let cursorRowId: string | null = null;
  try {
    const c = await query(
      `SELECT last_purchase_cursor, last_purchase_cursor::text AS last_purchase_cursor_raw, last_purchase_cursor_id
         FROM journeys WHERE id = $1::uuid`,
      [j.id],
    );
    cursorAt = c.rows[0]?.last_purchase_cursor ?? null;
    cursorRaw = c.rows[0]?.last_purchase_cursor_raw ?? null;
    cursorRowId = c.rows[0]?.last_purchase_cursor_id ?? null;
  } catch (err: any) {
    if (err?.code !== '42703') throw err;
    // 조용히 0을 돌려주면 DDL을 안 했다는 사실이 아무 데도 안 남는다(Codex 지적) — 한 줄 남긴다.
    console.warn(`[JourneyTrigger] 구매 원장 커서 컬럼 미마이그레이션 — 원장 문 미개방 journey=${j.id}`);
    return IDLE;
  }

  // ⛔ 커서가 없으면 열지 않는다. 기준 없이 열면 창 안의 **활성화 이전 구매까지 소급 발송**된다.
  //   커서는 활성화(journey-builder)가 심고, DDL 전에 켜진 여정은 DDL의 재기준 UPDATE가 심는다.
  if (!cursorAt) {
    console.warn(`[JourneyTrigger] 구매 원장 커서 미설정 — 소급 방지로 건너뜀 journey=${j.id}`);
    return IDLE;
  }

  // 활성화가 오늘이면 커서가 자정보다 뒤라 창이 비고(음수 방지), 그 하루치는 내일 아침 몫이 된다.
  const windowEnd = new Date(Math.max(new Date(cutoff).getTime(), new Date(cursorAt).getTime()));
  const rows = await selectPurchaseLedgerRowsForCursor(
    j.company_id,
    j.trigger_filters || {},
    { at: cursorRaw ?? cursorAt, rowId: cursorRowId },
    windowEnd,
    PURCHASE_TRIGGER_MAX_AGE_HOURS,
    CDP_EVENT_CHUNK + 1,
    await getJourneyOwnerScopeSql(j.company_id, j.id), await journeyOwnerConsent(j.company_id, j.id),
    ownsPurchaseDay(j) ? (j.lineageIds || [j.id]) : undefined,   // ★ C99 CT-D5 같은 날 자사몰 진입 = 후보 아님
  );
  const batch = planCdpCursorBatch(rows, CDP_EVENT_CHUNK, windowEnd, 'created_at');
  // 절단은 "오늘 아침에 다 못 냈다"는 뜻이다. 밀린 분이 발생 시각 창(3일)을 넘기면 그대로 못 나가므로
  // 조용히 두지 않는다 — 상한 필수화(§9-C6)를 판단할 유일한 관측점이다.
  if (batch.truncated) {
    console.warn(`[JourneyTrigger] 구매 원장 절단 — journey=${j.id} 이번 회차 ${CDP_EVENT_CHUNK}건 처리, 남은 분은 다음 회차`);
  }
  await qualifyPurchaseTransition(j, batch, rows);
  return finishCursorBatch(
    j,
    batch,
    // 후진 금지 가드 — 이벤트 문 커서 쓰기와 같은 이유(밀리초 절사 windowEnd가 커서를 뒤로 물리는 것 차단).
    {
      sql: `UPDATE journeys SET last_purchase_cursor = $2::timestamptz, last_purchase_cursor_id = $3::uuid
      WHERE id = $1::uuid
        AND (last_purchase_cursor IS NULL OR
             ($2::timestamptz, COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid))
             >= (last_purchase_cursor, COALESCE(last_purchase_cursor_id, '00000000-0000-0000-0000-000000000000'::uuid)))`,
      paramsOf: (b) => [j.id, b.newCursor.at, b.newCursor.eventId],
    },
    'ledger',
  );
}

async function processCdpCursorJourney(j: ActiveJourney, eventName: string): Promise<CursorRunResult> {
  // ★ 2026-08-01 §11-3 — 커서 축을 "발생"에서 "도착"으로 옮긴다.
  //   옛 축은 배치로 늦게 도착한 데이터(매장 구매)를 영영 놓쳤다.
  //   단, 저장돼 있는 옛 커서 값은 **발생 시각**이라 그대로 도착 축으로 읽으면 처리분을 다시 잡는다.
  //   그래서 축 전환은 `last_event_cursor_id` 컬럼이 생긴 뒤에만 켠다(DDL이 커서 재기준을 함께 한다).
  //   컬럼 확인은 트랜잭션 밖에서 — 트랜잭션 안에서 실패하면 그 트랜잭션이 통째로 깨진다.
  //   ⛔ 시각과 id를 **같은 조회에서** 함께 읽는다. 시각을 바깥 SELECT에서, id를 여기서 따로 읽으면
  //     그 사이 DDL이 커밋될 때 옛 축 시각과 새 축 id가 한 쌍이 된다(누락·재처리).
  //   ⛔ 42703(컬럼 없음)만 폴백한다. 연결 끊김·타임아웃까지 삼키면 DDL 이후에도 옛 축으로 돌아가
  //     도착 시각이 담긴 커서를 발생 시각으로 해석한다(Codex 지적).
  let cursorAt: Date | string | null;
  // ★ 2026-08-02: SQL 비교에 쓰는 커서는 `::text` 원문으로 읽는다 — 드라이버 Date 파싱은 밀리초라
  //   저장된 마이크로초가 절사되고, 그러면 마지막 밀리초 묶음이 매 회차 다시 잡힌다(중복 발송).
  //   Date 값(cursorAt)은 창 계산(Math.max)에만 쓴다.
  let cursorRaw: string | null = null;
  let cursorEventId: string | null = null;
  let arrivalAxis = false;
  try {
    const c = await query(
      `SELECT last_event_cursor, last_event_cursor::text AS last_event_cursor_raw, last_event_cursor_id
         FROM journeys WHERE id = $1::uuid`,
      [j.id],
    );
    cursorAt = c.rows[0]?.last_event_cursor ?? null;
    cursorRaw = c.rows[0]?.last_event_cursor_raw ?? null;
    cursorEventId = c.rows[0]?.last_event_cursor_id ?? null;
    arrivalAxis = true;
  } catch (err: any) {
    if (err?.code !== '42703') throw err;
    cursorAt = j.last_event_cursor;   // 컬럼 미마이그레이션 → 옛 축(occurred_at) 그대로
  }
  const axis = arrivalAxis ? 'created_at' : 'occurred_at';

  const { cursorStart, windowEnd } = await resolveCursorWindow(cursorAt);

  // ★ Fix #11 (2026-06-05): 한 윈도우 이벤트가 상한을 넘어도 LIMIT로 영구 누락하던 문제 정정.
  //   축 순으로 chunk+1 조회 후, 실제로 본 마지막 행까지만 커서를 전진(나머지 다음 회차).
  const rows = await selectCdpEventRowsForCursor(
    j.company_id,
    eventName,
    j.trigger_filters || {},
    // 커서 원문이 있으면 그것으로 비교한다 — Date는 밀리초 절사라 마지막 밀리초 묶음이 다시 잡힌다.
    { at: cursorRaw ?? cursorStart, eventId: cursorEventId, axis },
    windowEnd,
    // ★ 2026-08-10: 원장 문과 같은 상수 — 소급 적재(고도몰 백필·주기 수집)가 "방금 사건"으로 진입하는 것을 막는다.
    PURCHASE_TRIGGER_MAX_AGE_HOURS,
    CDP_EVENT_CHUNK + 1,
    await getJourneyOwnerScopeSql(j.company_id, j.id), await journeyOwnerConsent(j.company_id, j.id),
    j.lineageIds || [j.id],   // ★ 1027 K1-2 ① 이미 그 사건으로 진입한 행은 사건 행 단계에서 뺀다
    ownsPurchaseDay(j) && eventName === 'purchase',   // ★ C99 CT-D5 같은 날 매장 진입 = 후보 아님
  );
  const batch = planCdpCursorBatch(rows, CDP_EVENT_CHUNK, windowEnd, axis);
  await qualifyPurchaseTransition(j, batch, rows);
  // 커서 쓰기 — 컬럼이 있으면 (시각, 이벤트 id) 둘 다. 없으면 시각만.
  // ★ 2026-08-02 후진 금지 가드: 빈 창의 windowEnd(밀리초 절사 Date)가 저장된 마이크로초 커서보다
  //   이르면 커서가 뒤로 물러나 처리분을 다시 잡는다. (시각, id) 행 비교로 전진일 때만 쓴다.
  const cursorSql = arrivalAxis
    ? `UPDATE journeys SET last_event_cursor = $2::timestamptz, last_event_cursor_id = $3::uuid
        WHERE id = $1::uuid
          AND (last_event_cursor IS NULL OR
               ($2::timestamptz, COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid))
               >= (last_event_cursor, COALESCE(last_event_cursor_id, '00000000-0000-0000-0000-000000000000'::uuid)))`
    : `UPDATE journeys SET last_event_cursor = $2::timestamptz
        WHERE id = $1::uuid
          AND (last_event_cursor IS NULL OR $2::timestamptz >= last_event_cursor)`;
  const paramsOf = (b: CdpCursorBatch) => (arrivalAxis ? [j.id, b.newCursor.at, b.newCursor.eventId] : [j.id, b.newCursor.at]);
  // ★ 2026-12-05 C178 「주문마다」 트리거만 — 잠금 안에서 보류를 읽고 다시 정한다(그 밖 = 지금 그대로)
  const perEvent: PerEventPlan | undefined = getTriggerContract(j.trigger_event)?.perEvent
    ? { rows, windowEnd, axis, currentCursor: { at: cursorRaw ?? cursorStart, eventId: cursorEventId } }
    : undefined;

  return finishCursorBatch(j, batch, { sql: cursorSql, paramsOf }, 'cdp', perEvent);
}

/** 켜진 여정 행(정기 회차와 같은 칸 · 같은 조건) — 회사 · 시작 사건 하나 */
async function activeJourneysFor(companyId: string, triggerEvent: string): Promise<ActiveJourney[]> {
  const r = await query(
    `SELECT id, company_id, template_code, trigger_event, trigger_filters,
            allow_reentry, reentry_cooldown_days, stats_total_entered,
            threshold_recipients_per_step, last_event_cursor
       FROM journeys
      WHERE company_id = $1::uuid AND trigger_event = $2 AND status = 'active'
        AND COALESCE(start_kind, 'event') IN ('event', 'standing')${await entryOpenClause()}
      ORDER BY created_at ASC`,
    [companyId, triggerEvent],
  );
  return r.rows as ActiveJourney[];
}

/**
 * ★ 2026-12-05 C178 즉시 진입(설계서 §5-6-1) — 방금 쓴 사건 id 로 그 회사의 켜진 그 트리거 여정에 바로 넣는다. **커서는 건드리지 않는다.**
 *   사건 고르기 · 넣기 = 정기 회차와 같은 함수(3일 창 · 범위 · 동의 · 이미 그 사건으로 들어온 행 빼기 · 계보 잠금 · 재진입 · 진입 표식 = 사건 id).
 *   정기 회차가 같은 사건을 나중에 읽으면 진입 표식으로 빠진다 · 동시에 돌면 계보 잠금이 한 줄로 세운다 → 한 사건 한 진입.
 *   사건 이름 = 시작 사건인 트리거만(구매 계열 = 문 · 날짜 소유 · 첫 구매 판정이 있어 정기 회차만 넣는다).
 *   실패 = 던지지 않고 남기기만(정기 회차가 그대로 줍는다 · 커서를 안 건드렸으므로). 반환 = 넣은 수.
 */
export async function enterJourneyEventsNow(companyId: string, triggerEvent: string, eventIds: string[]): Promise<number> {
  const eventName = resolveCdpCursorEventName(triggerEvent);
  if (!eventName || eventName !== triggerEvent || eventIds.length === 0) return 0;
  let enqueued = 0;
  for (const j of await activeJourneysFor(companyId, triggerEvent)) {
    try {
      j.lineageIds = await lineageJourneyIds(j.id);
      const rows = await selectCdpEventRowsForCursor(
        companyId, eventName, j.trigger_filters || {},
        { at: '-infinity', eventId: null, axis: 'created_at' }, 'infinity',
        PURCHASE_TRIGGER_MAX_AGE_HOURS, CDP_EVENT_CHUNK + 1,
        await getJourneyOwnerScopeSql(companyId, j.id), await journeyOwnerConsent(companyId, j.id),
        j.lineageIds, false, eventIds,
      );
      if (rows.length === 0) continue;
      const windowEnd = new Date();
      const batch = planCdpCursorBatch(rows, CDP_EVENT_CHUNK, windowEnd, 'created_at');
      const perEvent: PerEventPlan | undefined = getTriggerContract(triggerEvent)?.perEvent
        ? { rows, windowEnd, axis: 'created_at', currentCursor: batch.newCursor }
        : undefined;
      const r = await finishCursorBatch(j, batch, null, 'now', perEvent);
      enqueued += r.enqueued;
    } catch (err: any) {
      console.warn(`[JourneyTrigger] 즉시 진입 실패(정기 회차가 이어 받음) journey=${j.id}:`, err?.message || err);
    }
  }
  return enqueued;
}

/**
 * ★ 2026-12-05 C178 — 웹훅 처리가 방금 쓴 신호들을 바로 넣고(사건 이름마다 enterJourneyEventsNow) 넣은 게 있으면 실행기 한 회차.
 *   어댑터가 응답을 기다리지 않고 부른다 · 던지지 않는다(정기 회차가 그대로 줍는다).
 */
export async function enterSignalsNow(companyId: string, recorded: ReadonlyArray<{ eventName: string; eventId: string }>): Promise<void> {
  try {
    const byName = new Map<string, string[]>();
    for (const r of recorded) byName.set(r.eventName, [...(byName.get(r.eventName) ?? []), r.eventId]);
    let enqueued = 0;
    for (const [name, ids] of byName) enqueued += await enterJourneyEventsNow(companyId, name, ids);
    if (enqueued > 0) runJourneyExecutorSoon();
  } catch (err: any) {
    console.warn(`[JourneyTrigger] 즉시 진입 실패(정기 회차가 이어 받음) company=${companyId}:`, err?.message || err);
  }
}

/** ★ 2026-12-05 C178 — 새 가입 직후 그 회사 신규 가입 여정 감시 한 회차 + 넣었으면 실행기 한 회차(던지지 않음) */
export async function enterSignupNow(companyId: string): Promise<void> {
  try {
    if ((await runCompanyTriggerNow(companyId, 'customer.created')) > 0) runJourneyExecutorSoon();
  } catch (err: any) {
    console.warn(`[JourneyTrigger] 가입 즉시 감시 실패(정기 회차가 이어 받음) company=${companyId}:`, err?.message || err);
  }
}

/**
 * ★ 2026-12-05 C178 — 그 회사의 켜진 그 시작(상태형 · 신규 가입 등) 여정 감시 한 회차를 지금 돌린다(설계서 §5-6-1 가입).
 *   정기 회차 함수 그대로(넣기 = 계보 잠금 · 재진입 판정) · 실패 = 남기기만(정기 회차가 이어 받음). 반환 = 넣은 수.
 */
export async function runCompanyTriggerNow(companyId: string, triggerEvent: string): Promise<number> {
  let enqueued = 0;
  for (const j of await activeJourneysFor(companyId, triggerEvent)) {
    try {
      enqueued += (await runJourneyTriggerRound(j)).enqueued;
    } catch (err: any) {
      console.warn(`[JourneyTrigger] 즉시 감시 실패(정기 회차가 이어 받음) journey=${j.id}:`, err?.message || err);
    }
  }
  return enqueued;
}

// ════════════════════════════════════════════════════════════════════
// enqueue 처리 (cooldown 검증 + journey_executions INSERT)
// ════════════════════════════════════════════════════════════════════

async function enqueueCandidates(
  j: ActiveJourney, customerIds: string[], propsByCustomer: Record<string, Record<string, any>> | undefined, expect: StartExpect,
  scanMark?: { on: string; advance: boolean },   // ★ C129(D11) 날짜형 시작만 — 기준일 확인 + (advance 면) 넣기와 같은 트랜잭션에서 훑은 날 기록
): Promise<{ matched: number; enqueued: number; skipped: number; scanDone?: boolean }> {
  const matched = customerIds.length;
  if (matched === 0) return { matched: 0, enqueued: 0, skipped: 0 };

  // 첫 step 조회 (step_order=1)
  const firstStepRes = await query(
    `SELECT id, delay_hours, delay_mode, target_hour_kst, step_type, channel, alimtalk_next_type FROM journey_steps WHERE journey_id = $1::uuid AND step_order = 1`,
    [j.id]
  );
  if (firstStepRes.rows.length === 0) {
    return { matched, enqueued: 0, skipped: matched };
  }
  const isSignup = j.trigger_event === 'customer.created';

  // ★ Fix #6 (2026-06-05): 한 명씩 루프 폐기 → 조건 맞는 전원을 한 방 일괄 INSERT(원래 의도 = 전체 진입).
  //   중복·cooldown은 추출 단계 안티조인(원장·재진입·execution)이 이미 제외. 아래 NOT EXISTS는 추가 안전망 —
  //   재진입 가능 = active만 / 재진입 불가 = 어떤 execution이라도 있으면 제외(checkCooldown과 동일 기준).
  // ★ 2026-11-10 C123(뿌리 R87) — 뽑기 안티조인과 같은 조각(진행 중 또는 끝난 지 계약 최솟값 안 = 다시 넣지 않는다 · 저장된 대기일과 무관한 실행 시점 관문)
  // ★ 2026-11-11 C126 — (D4) 대기일 = max(계약 최솟값, 저장 대기일) · 끝난 뒤 기준 = 뽑기와 같은 값 · (D3) 한 번만 들어오는 시작(고른 고객에게)은
  //   재진입 허용이어도 조각 없이 「실행이 하나라도 있으면 넣지 않는다」(뽑기와 같은 집합 · 옛: 진행 중만 빼 대조군 실행이 두 줄 생겼다)
  const reentryGuard = j.allow_reentry && !entersOncePerCustomer(j.trigger_event)
    ? `AND ${reentryHoldSql('je', reentryWaitDays(reentryFloorDays(j.trigger_event), j.reentry_cooldown_days))}` : ``;
  // ★ 2026-06-22: 진입 properties(장바구니 cart_add 등)를 id 순서에 정렬해 entry_event_properties로 동봉.
  //   props 미전달(타 트리거) 시 전부 null → entry_event_properties NULL(기존 동작 불변).
  let entryProps = buildEntryPropsArray(customerIds, propsByCustomer);
  const holdoutPct = await getJourneyHoldoutPct(j.id);  // ★ 2026-07-11 홀드아웃 — 여정당 1회 조회
  let enqueued = 0;
  let scanDone = false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // ★ 0930 Codex 2R · 3R — 재진입 워커 · 새 판 활성화와 한 줄로. 진입이 그사이 닫혔으면 넣지 않는다.
    const fresh = await lockLineageEntry(client, j.id);
    // ★ V.3 §18(Codex 적대 A 2R) — 모든 넣기 = 잠금 안에서 지금도 켜져 있고 시작 설정(시작 사건 · after 면 앞 여정 · 결과 · 기준 시각)이 그대로일 때만.
    if (!fresh.open || !(await startStillSame(client, j, expect))) {
      await client.query('ROLLBACK');
      return { matched, enqueued: 0, skipped: matched };
    }
    j.lineageIds = fresh.lineageIds;
    // ★ 2026-11-11 C129(D9 · R12) — 첫 발송 시각에 쓰는 첫 칸은 넣는 트랜잭션 안(계보 잠금 뒤 · 넣기 직전)에서 다시 읽는다.
    //   옛: 트랜잭션 앞에서 읽은 값 = 뽑기 · 상한 판정에 걸린 시간만큼 옛 대기 시간으로 첫 문자 시각을 정했다(자동 재진입 워커는 C126 에서 같은 자리로 옮겼다).
    //   칸 편집은 계보 잠금을 쥐지 않는다 → 여기서 읽은 값과 편집 커밋이 엇갈려도 「넣은 뒤 편집」과 같은 순서다. 칸이 없어졌으면 넣지 않는다(커서 그대로).
    const liveFirstRes = await client.query(
      `SELECT id, delay_hours, delay_mode, target_hour_kst, step_type, channel, alimtalk_next_type FROM journey_steps WHERE journey_id = $1::uuid AND step_order = 1`,
      [j.id],
    );
    if (liveFirstRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return { matched, enqueued: 0, skipped: matched };
    }
    const liveFirst = liveFirstRes.rows[0] as FirstStepRow;
    // ★ 2026-11-11 C129(D11) — 날짜형 시작: 넣기 앞에 KST 오늘이 아직 이 회차의 기준일인가(자정을 넘긴 옛 창의 후보는 넣지 않는다 · 다음 회차가 새 날짜로 다시 뽑는다)
    //   지금 시각(clock_timestamp)으로 본다 — NOW() 는 BEGIN 때 굳어 계보 잠금을 기다리다 자정을 넘겨도 어제다(Codex 구현 1R).
    if (scanMark) {
      const same = await client.query(`SELECT (${KST_CLOCK_DATE_SQL}::text = $1::text) AS same`, [scanMark.on]);
      if (!same.rows[0]?.same) {
        await client.query('ROLLBACK');
        return { matched, enqueued: 0, skipped: matched, scanDone: false };
      }
    }
    // ★ 2026-11-02 첫 칸 시각 = 갈래(트리거 계약 · 설계서 3-2 ②) · 진입 시각 = 이 트랜잭션의 NOW()(넣는 entered_at 과 같은 값 · Codex 구현 1R)
    const txNow: Date = (await client.query('SELECT NOW() AS now')).rows[0].now;
    const nextRunAt = firstRunAtFor(sendTimingForTrigger(j.trigger_event), liveFirst.delay_mode, Number(liveFirst.delay_hours || 0), liveFirst.target_hour_kst, txNow, { nightExempt: isNightExemptStep(liveFirst) });
    // ★ 2026-10-25 Codex 1R — 하루 몫은 잠금 안에서 다시 센다(재진입 워커와 같은 계보 잠금 · 추출 앞의 셈은 미리 줄이기일 뿐) · 넘는 분은 다음 회차
    const room = await dailyRoomInLock(client, j);
    if (room != null && room <= 0) {
      await client.query('ROLLBACK');
      return { matched, enqueued: 0, skipped: matched };
    }
    if (room != null && customerIds.length > room) {
      customerIds = customerIds.slice(0, room);
      entryProps = entryProps.slice(0, room);
    }
    // ★ 0930 V2 5차 — 계보가 있으면 같은 계보의 다른 판 실행도 본다(옛 판 진행 중 고객 이중 진입 0). 없으면 옛 문장 그대로.
    //   계보는 잠금 뒤 다시 읽은 목록(Codex 3R).
    const lineage = (j.lineageIds || [j.id]).length > 1 ? j.lineageIds! : null;
    const journeyMatch = lineage ? `je.journey_id = ANY($6::uuid[])` : `je.journey_id = $1::uuid`;
    const insParams: any[] = lineage ? [j.id, customerIds, nextRunAt, entryProps, holdoutPct, lineage] : [j.id, customerIds, nextRunAt, entryProps, holdoutPct];
    // ★ V.3 §18(Codex 적대 A 1R) — 앞 여정을 마치면: 같은 앞 실행 표식이 계보에 아직 없을 때만(잠금 안 · 넣기 문장이 직접 본다 · 두 프로세스가 같은 후보를 뽑아도 한 번).
    let afterGuard = '';
    if (expect.after) {
      insParams.push(lineage || [j.id]);
      const n = insParams.length;
      afterGuard = `
          AND NOT EXISTS (SELECT 1 FROM journey_executions jm
                           WHERE jm.journey_id = ANY($${n}::uuid[])
                             AND jm.entry_event_properties->'__entry'->>'src' = 'after'
                             AND jm.entry_event_properties->'__entry'->>'key' = t.props->'__entry'->>'key')`;
    }
    const insRes = await client.query(
      `INSERT INTO journey_executions (id, journey_id, customer_id, current_step_order, status, entered_at, next_run_at, created_at, entry_event_properties)
       SELECT gen_random_uuid(), $1::uuid, t.cid, 0,
              CASE
                WHEN EXISTS (SELECT 1 FROM journey_executions he
                              WHERE he.journey_id = $1::uuid AND he.customer_id = t.cid AND he.status = 'holdout')
                  THEN 'holdout'
                WHEN $5::int > 0 AND random() * 100 < $5::int THEN 'holdout'
                ELSE 'active'
              END,
              NOW(), $3, NOW(), t.props
         FROM unnest($2::uuid[], $4::jsonb[]) AS t(cid, props)
        WHERE NOT EXISTS (
          SELECT 1 FROM journey_executions je
           WHERE ${journeyMatch} AND je.customer_id = t.cid ${reentryGuard}
        )${afterGuard}
       RETURNING customer_id`,
      insParams
    );
    enqueued = insRes.rows.length;

    // ★ §11-5 #7 — 등급 변동: 진입한 고객의 state를 현재 등급으로 갱신(같은 트랜잭션).
    //   갱신을 빼먹으면 같은 변동이 매 회차 재발화한다.
    if (j.trigger_event === 'customer.grade_changed' && enqueued > 0) {
      await syncGradeStateWithClient(client, j.id, j.company_id, insRes.rows.map((r: any) => r.customer_id));
    }
    // 신규가입: 실제 진입한 고객만 진입 원장 'entered' 일괄 기록(같은 트랜잭션 — 원자성). 식별자=회사+매장코드+전화번호.
    if (isSignup && enqueued > 0) {
      const enteredIds = insRes.rows.map((r: any) => r.customer_id);
      await client.query(
        `INSERT INTO journey_entry_ledger (journey_id, company_id, store_code, phone, kind)
         SELECT $1::uuid, c.company_id, c.store_code, c.phone, 'entered'
           FROM customers c
          WHERE c.id = ANY($2::uuid[]) AND c.company_id = $3::uuid AND c.phone IS NOT NULL AND c.phone <> ''
         ON CONFLICT (journey_id, company_id, COALESCE(store_code, '__NONE__'), phone) DO NOTHING`,
        [j.id, enteredIds, j.company_id]
      );
    }

    if (enqueued > 0) {
      await client.query(
        `UPDATE journeys SET stats_total_entered = stats_total_entered + $2, updated_at = NOW() WHERE id = $1::uuid`,
        [j.id, enqueued]
      );
    }
    // ★ 2026-11-11 C129(D11) — 훑은 날 기록 = 넣기와 같은 트랜잭션 · 같은 연결(같이 커밋되거나 같이 안 된다)
    if (scanMark?.advance) scanDone = await markStateScan(client, j, expect, scanMark.on);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  return { matched, enqueued, skipped: matched - enqueued, scanDone };
}

export async function checkCooldown(j: ActiveJourney, customerId: string, runner?: { query: (text: string, params?: any[]) => Promise<any> }): Promise<boolean> {
  const run = runner ? (t: string, p: any[]) => runner.query(t, p) : (t: string, p: any[]) => query(t, p);
  // ★ 0930 V2 5차 — 같은 계보(새 판 · 옛 판)는 한 여정으로 본다. 계보가 없으면 옛 문장 그대로(자기 여정만).
  const lineage = (j.lineageIds || [j.id]).length > 1 ? j.lineageIds! : null;
  if (!j.allow_reentry) {
    // 재진입 불가 — 어떤 execution이라도 존재 시 차단
    const r = lineage
      ? await run(`SELECT 1 FROM journey_executions WHERE journey_id = ANY($1::uuid[]) AND customer_id = $2::uuid LIMIT 1`, [lineage, customerId])
      : await run(`SELECT 1 FROM journey_executions WHERE journey_id = $1::uuid AND customer_id = $2::uuid LIMIT 1`, [j.id, customerId]);
    return r.rows.length === 0;
  }

  // 재진입 가능 — 계보의 다른 판에서 아직 진행 중이면 그 판에서 마무리한다(이중 진입 0).
  if (lineage) {
    const others = lineage.filter((x) => x !== j.id);
    // ★ 2026-11-11 C126(D1) — 다른 판에 멈춘 실행이 있어도 그 판에서 마무리한다(미완료 = 진행 중 + 멈춤 · 조각 한 곳)
    const busy = await run(
      `SELECT 1 FROM journey_executions e WHERE e.journey_id = ANY($1::uuid[]) AND e.customer_id = $2::uuid AND ${openExecutionSql('e')} LIMIT 1`,
      [others, customerId],
    );
    if (busy.rows.length > 0) return false;
  }
  return cooldownElapsed(j, customerId, runner);
}

/**
 * 재진입 쿨다운(시간)만 본다 — 쿨다운 0 = 늘 참. (★ 0930 Codex 1R 분리)
 * ★ 2026-11-11 C126(D4 · R90) — 계보의 **어느 실행이든** 끝난 지(끝난 시각이 없으면 들어온 지) 저장 대기일 안이면 아직이다.
 *   옛: 가장 늦게 들어온 실행 하나의 **들어온 시각**만 봤다 → 화면 「마친 뒤 N일」과 달랐고, 대조군 실행이 더 늦게 들어왔으면 어제 끝난 실행을 놓쳤다.
 *   시간 판정만(미완료 판정과 따로) — 진행 중 실행은 들어온 시각으로 읽혀 진입 교체의 「쿨다운 확인 → 닫기 → 새 실행」 순서가 옛과 같다.
 */
export async function cooldownElapsed(j: ActiveJourney, customerId: string, runner?: { query: (text: string, params?: any[]) => Promise<any> }): Promise<boolean> {
  const run = runner ? (t: string, p: any[]) => runner.query(t, p) : (t: string, p: any[]) => query(t, p);
  const lineage = (j.lineageIds || [j.id]).length > 1 ? j.lineageIds! : null;
  const cooldownDays = reentryWaitDays(0, j.reentry_cooldown_days);
  if (cooldownDays <= 0) {
    return true;
  }
  const recent = await run(
    `SELECT 1 FROM journey_executions e
      WHERE ${lineage ? 'e.journey_id = ANY($1::uuid[])' : 'e.journey_id = $1::uuid'} AND e.customer_id = $2::uuid
        AND ${recentlyEndedSql('e', cooldownDays)} LIMIT 1`,
    [lineage || j.id, customerId]);
  return recent.rows.length === 0;
}
