/**
 * journey-resume.ts — 멈춘 여정을 다시 켤 때의 보정 3가지(★ 2026-10-20 여정 V.3 묶음 3 · 설계서 §6-1 ~ §6-3)
 *
 * 지도에 [일시정지] [다시 켜기]를 올리기 전에 막아야 하는 구멍(브레인스토밍 회의론자 1차 · 최종 검증):
 *   1. 밀린 문자 몰림 — 다시 켜기는 실행 시각을 손대지 않았다(실행기가 next_run_at <= NOW 를 다음 5분에 한꺼번에 보냈다).
 *      → 멈춘 기간을 **일 단위로 올림**해서 민다(보낼 시각 · 밤 보정이 그대로 맞는다). 멈추기 직전 이미 때가 된 실행(next_run_at <= paused_at)은
 *        밀지 않는다(바로 받는다 · 순서 보존). 날짜 기준 · 한 번 보내기 실행은 칸 하나짜리 단발이라 밀지 않는다(날짜가 뜻이다).
 *   2. 멈춘 동안 생긴 사건 몰림 — 커서는 NULL 일 때만 잡혀 멈춘 동안의 구매 · 사건이 다시 켠 직후 한꺼번에 들어왔다.
 *      → 쓰고 있던 커서(NULL 아님)만 다시 켠 시각으로 다시 잡는다(커서 id 는 비움 · 첫 켜기와 같은 모양 · 과거분 소급 금지와 같은 방향).
 *        NULL 커서는 그대로(원장 문 미개방 · 빈 창 = 다음 회차부터).
 *   3. 굳은 고객 — 잔액 부족 · 통신사 실패 자동 멈춤이 그 발송을 맞은 실행을 paused 로 굳히고 되살리는 길이 없었다(journey-pause-handler autoPauseExecution).
 *      → 그 자동 멈춤 기록(사유 · 멈출 때 상태 active)이 있는 실행만 active 로. 그날 정지(manager_manual) · 번호 오류(phone_invalid)는 되살리지 않는다.
 *
 * 다시 켜는 트랜잭션(journey-builder activateJourney) 안에서 활성화 UPDATE 바로 뒤에 부른다. 첫 켜기(초안)에는 부르지 않는다.
 */
import { isHumanPause } from './journey-pause-reason';   // ★ 2026-11-02 사람 멈춤 판정 CT(설계서 3-5 ② · CT-J2)
import { UserFacingError } from './http-error';

/** 되살리는 자동 멈춤 사유(journey-pause-handler autoPauseExecution 의 pauseReason 중 시스템 일시 장애만). */
export const RESUME_REVIVE_REASONS = ['balance_insufficient', 'carrier_temp_fail', 'auto_retry_exhausted'] as const;

/**
 * ★ Codex 적대 A3 — 옛: 과거 자동 멈춤 기록이 하나라도 있으면 되살려, 그 뒤 담당자가 「이 발송 정지」로 다시 멈춘 실행까지 깨웠다
 *   (그날 정지는 대표 실행에만 기록을 남겨 실행별 최신 기록으로도 못 가른다). 기록 테이블 시각 칸에 기대지 않는 보수 판정:
 *   자동 멈춤 기록이 있고, 그 실행의 다음 칸에 사람이 건 그날 정지(manager_manual · 여정 전체 정지 링크 제외) 기록이 **하나도 없을 때만** 되살린다.
 *   (같은 칸에 사람 정지가 한 번이라도 있었으면 멈춘 채 둔다 = 덜 보내는 방향.)
 */
/** 되살릴 멈춘 실행 조건(되살리기 · 다시 켜기 미리보기가 같은 글자 · p = 사유 목록 자리) */
export const resumeRevivableCond = (p: string): string => `EXISTS (
         SELECT 1 FROM journey_step_pause_logs l
          WHERE l.execution_id = e.id AND l.execution_status_at_pause = 'active'
            AND l.pause_reason = ANY(${p}::text[])
       )
       AND NOT EXISTS (
         SELECT 1 FROM journey_step_pause_logs m
          WHERE m.journey_id = e.journey_id AND m.pause_reason = 'manager_manual'
            AND COALESCE(m.pause_trigger_source, '') <> 'manager_link_journey'
            AND m.step_id = (SELECT s.id FROM journey_steps s
                              WHERE s.journey_id = e.journey_id AND s.step_order > e.current_step_order
                              ORDER BY s.step_order ASC LIMIT 1)
       )`;

export const RESUME_REVIVE_SQL =
  `UPDATE journey_executions e SET status = 'active'
     WHERE e.journey_id = $1::uuid AND e.status = 'paused'
       AND ${resumeRevivableCond('$2')}
   RETURNING e.id`;

// ★ 2026-11-02 설계서 3-12 · §4 ⑧ — 옛 「멈춘 기간 일 단위 밀기」(RESUME_SHIFT_SQL)를 지웠다: 멈춤과 무관한 앞날 일정까지 하루씩 밀었다(D8).
//   멈춘 동안 때가 된 실행 = 그대로 두면 실행기 발송 창 관문(send-time-util sendWindowStateFor · 칸 채널)이 다음 발송 창에 보낸다(문자 = 밤이면 8시 · 알림톡 = 바로) · 앞날 실행 = 그대로.

/**
 * ★ 2026-10-31 날짜 기준 여정 = 지난 날(KST)의 진행 중 실행을 끝낸다(설계서 docs/2026-10-31-journey-step-gate-notice-design.md §2-3).
 *   날짜 기준 여정은 이제 보낼 시각 2시간 앞서 실행을 만든다 → 그 사이 멈췄다가 날이 지나 다시 켜면 지난 날 행사 문자가 늦게 나가던 것을 막는다(날짜가 뜻).
 *   같은 날 다시 켜면 그대로(정한 시각 또는 지금 나간다). 한 번 보내기는 손대지 않는다(지금 그대로).
 */
/** 지난 날(KST) 실행 조건(지난 날 끝냄 · 미리보기가 같은 글자 · p = 실행 표 별칭 앞붙이) */
export const resumeStaleAnchorCond = (p: string): string =>
  `${p}next_run_at IS NOT NULL
      AND (${p}next_run_at AT TIME ZONE 'Asia/Seoul')::date < (NOW() AT TIME ZONE 'Asia/Seoul')::date`;

export const RESUME_STALE_ANCHOR_SQL =
  `UPDATE journey_executions SET status = 'ended', completed_at = NOW()
    WHERE journey_id = $1::uuid AND status = 'active'
      AND ${resumeStaleAnchorCond('')}
   RETURNING id`;

/** 쓰고 있던 커서만 다시 켠 시각으로($2 = 활성화 UPDATE 가 찍은 approved_at). */
export const RESUME_CURSOR_SQL =
  `UPDATE journeys SET
      last_event_cursor = CASE WHEN last_event_cursor IS NOT NULL THEN $2::timestamptz ELSE NULL END,
      last_event_cursor_id = NULL,
      last_purchase_cursor = CASE WHEN last_purchase_cursor IS NOT NULL THEN $2::timestamptz ELSE NULL END,
      last_purchase_cursor_id = NULL
    WHERE id = $1::uuid`;

export interface ResumePrev {
  status: string;
  /** 멈춘 시각 원문(::text · µs 절사 없이) · 없으면 null */
  pausedRaw: string | null;
  startKind: string | null;
  /** ★ 2026-11-02 멈춘 이유 원문(사람 멈춤 = 커서를 다시 켠 시각으로 · 시스템 멈춤 = 그대로 = 그동안 도착한 사건 72시간 안을 받는다 · 3-5 ②) */
  pauseReason?: string | null;
}

export function isSingleShotStartKind(startKind: string | null | undefined): boolean {
  return startKind === 'date_anchor' || startKind === 'one_shot';
}

// ───────────── ★ 2026-12-16 C189 다시 켤 때 「지금 보내기 / 정한 시각에 보내기」(설계서 docs/2026-12-16-journey-resume-timing-design.md §5) ─────────────

/** 다시 켤 때 때가 지난 실행을 언제 보낼지 — now = 지금(11-02 결정 ⑧ · 값 없음) · scheduled = 처음 정한 시:분 그대로 · ask = 고를 것이 있으면 켜지 않고 되돌린다 */
export type ResumeTiming = 'now' | 'scheduled' | 'ask';

/** ask 로 켰는데 그 시각에 때가 지난 실행이 있음(켜지 않았다 · 관문 RESUME_TIMING_REQUIRED) */
export const RESUME_TIMING_REQUIRED_MESSAGE = '멈춘 동안 예정 시각이 지난 고객이 있어요. 보낼 때를 골라 주세요.';

/** 몸의 resumeTiming 읽기 한 곳(라우트 둘) — 없음 = now(Team 다리 · 옛 화면 = 지금 동작) · 그 밖 = 400 */
export function parseResumeTiming(raw: unknown): ResumeTiming {
  if (raw === undefined || raw === null) return 'now';
  if (raw === 'now' || raw === 'scheduled' || raw === 'ask') return raw;
  throw new UserFacingError(400, 'RESUME_TIMING_INVALID', '보낼 때를 다시 골라 주세요.');
}

/** 실행이 다음에 처리할 칸(실행기 = current_step_order + 1 · journey-executor.ts:558 · 분기 = 목적지 − 1 저장 · UNIQUE (journey_id, step_order) = 한 줄) */
const NEXT_STEP = `s.journey_id = e.journey_id AND s.step_order = e.current_step_order + 1`;
/** 사건 기다리기 칸(실행기 processWaitBatch 판정 그대로 = wait 칸 · 사건 이름이 빈칸 아님) */
const EVENT_WAIT_STEP = `s.step_type = 'wait' AND NULLIF(btrim(s.wait_event_name), '') IS NOT NULL`;

/**
 * 때가 지난 실행(미리보기 · 정한 시각 지키기가 같은 글자) — 다음 칸이 메시지 · 시간 기다리기 · 조건이고 예정 시각 < clock.
 *   끝 칸 · 사건 기다리기 칸은 뺀다(정한 시계가 없다 · 설계서 §5-2) · 다음 칸이 없는 실행은 실행기가 끝낸다(EXISTS).
 */
export const resumeOverdueCond = (clock: string): string =>
  `EXISTS (SELECT 1 FROM journey_steps s WHERE ${NEXT_STEP} AND s.step_type <> 'end' AND NOT (${EVENT_WAIT_STEP}))
       AND e.next_run_at IS NOT NULL AND e.next_run_at < ${clock}::timestamptz`;

// ───────────── ★ C189 구현 1R #4 정한 시각(계획) 보관 ─────────────
/**
 * next_run_at = 계획(진입 · 칸 넘김 · 분기가 정한 시각 · 개인화 시각 포함)이자 다음 시도(재시도 · 사전검사 보류 · 발송 창 · 한도 미룸이 덮는다).
 *   미루는 문장은 덮기 전 처음 한 번만 계획을 실행 error_log 에 남긴다(reason planned_run · 시각 칸 run_at) · 계획을 새로 정하는 문장은 그 항목을 지운다
 *   (적재 시도 기록 load_attempt 와 같은 꼴 · 칸이 바뀌면 지운다). 시각 칸이 at 이 아니라 그날 오류 판정(journey-selfcheck ERRORED_ON_DAY_SQL · at 만 센다)에 들지 않는다.
 *   처리 오류 기록 상한(EXECUTION_ERROR_LOG_KEEP)이 앞 항목을 잘라 내면 보관이 없다 = next_run_at(옛 동작).
 */
export const PLANNED_RUN_REASON = 'planned_run';
const errorLogArray = (a: string): string => `(CASE WHEN jsonb_typeof(${a}.error_log) = 'array' THEN ${a}.error_log ELSE '[]'::jsonb END)`;
/** 미루는 문장의 error_log 식(별칭 a · 같은 UPDATE 안 옛 next_run_at = 계획 · 이미 있으면 그대로) */
export const keepPlannedRunSql = (a: string): string =>
  `(CASE WHEN ${a}.next_run_at IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(${errorLogArray(a)}) pl WHERE pl->>'reason' = '${PLANNED_RUN_REASON}')
      THEN COALESCE(${a}.error_log, '[]'::jsonb)
      ELSE COALESCE(${a}.error_log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('reason', '${PLANNED_RUN_REASON}', 'run_at', ${a}.next_run_at)) END)`;
/** 계획을 새로 정하는 문장의 error_log 식 — 고른 이유의 항목을 뺀 배열(별칭 a · 순서 유지) */
export const dropErrorLogReasonsSql = (a: string, reasons: readonly string[]): string =>
  `(SELECT COALESCE(jsonb_agg(el.v ORDER BY el.n), '[]'::jsonb)
      FROM jsonb_array_elements(${errorLogArray(a)}) WITH ORDINALITY AS el(v, n)
     WHERE COALESCE(el.v->>'reason', '') NOT IN (${reasons.map((r) => `'${r}'`).join(', ')}))`;
/** 실행 e 의 계획 시각 = 보관한 계획(맨 앞 = 처음 덮인 계획) · 없으면 next_run_at */
const PLANNED_AT = `COALESCE((SELECT (pl.v->>'run_at')::timestamptz FROM jsonb_array_elements(${errorLogArray('e')}) WITH ORDINALITY AS pl(v, n) WHERE pl.v->>'reason' = '${PLANNED_RUN_REASON}' ORDER BY pl.n LIMIT 1), e.next_run_at)`;

/**
 * 날짜만 옮긴 시각 — 계획 시각(PLANNED_AT) + N일(N = clock 이상이 되는 가장 작은 정수 · KST 는 일광 절약이 없어 24시간 = 같은 시:분)
 *   · 다음 칸이 다음 평일(next_business_day)이면 토 · 일(KST) → 월요일 같은 시각(calculateNextRunAt 과 같은 평일 약속).
 */
export const resumeKeepClockExpr = (clock: string): string => {
  const moved = `(${PLANNED_AT} + make_interval(days => CEIL(EXTRACT(EPOCH FROM (${clock}::timestamptz - ${PLANNED_AT})) / 86400)::int))`;
  return `(${moved} + CASE WHEN (SELECT s.delay_mode FROM journey_steps s WHERE ${NEXT_STEP}) = 'next_business_day'
      THEN make_interval(days => CASE EXTRACT(ISODOW FROM (${moved} AT TIME ZONE 'Asia/Seoul'))::int WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END)
      ELSE make_interval() END)`;
};

/** 정한 시각 지키기($1 = 여정 · $2 = 켜는 문장의 시각 activated_clock) · 되살리기 뒤 · 앞날 실행은 손대지 않는다(11-02 D8 재발 0) */
export const RESUME_KEEP_CLOCK_SQL =
  `UPDATE journey_executions e SET next_run_at = ${resumeKeepClockExpr('$2')}, error_log = ${dropErrorLogReasonsSql('e', [PLANNED_RUN_REASON])}
     WHERE e.journey_id = $1::uuid AND e.status = 'active' AND ${resumeOverdueCond('$2')}
   RETURNING e.next_run_at AS at, (SELECT s.step_type FROM journey_steps s WHERE ${NEXT_STEP}) AS next_type`;

/** 미리보기 · 'ask' 판정이 같이 쓰는 셈 */
export interface ResumeStats {
  /** 때가 지난 실행 수(날짜 기준이면 지난 날 실행 빼고) */
  overdue: number;
  /** 날짜 기준 여정의 지난 날 실행 수(끝낸다) */
  staleEnd: number;
  /** 다음 칸이 사건 기다리기 · 예정 시각이 지난 실행 수(두 선택 모두 같다) */
  eventWait: number;
  /** 정한 시각으로 보낼 때의 첫 문자 시각(정확히 알 때만 · ISO) */
  firstSendAt: string | null;
}

/** 고르기 답(미리보기 GET · 켜기 409 가 같은 꼴) — choice = 고를 것이 있는 여정인가(단발 = false) */
export type ResumeChoice = { choice: boolean } & ResumeStats;

/** 첫 문자 시각을 말할 수 있는가 — 메시지 행 최솟값이 기다리기 · 조건 행보다 이르거나 같을 때만(뒤 칸 지연에 달린 행이 더 이르면 날짜 없음) */
export function firstSendAtOf(msgMin: string | null, otherMin: string | null): string | null {
  if (!msgMin) return null;
  if (otherMin && Date.parse(otherMin) < Date.parse(msgMin)) return null;
  return msgMin;
}

const iso = (v: unknown): string | null => (v == null ? null : new Date(v as any).toISOString());
const earlier = (a: string | null, b: string | null): string | null => (!a ? b : !b ? a : Date.parse(a) <= Date.parse(b) ? a : b);

/**
 * 셈 한 곳(읽기만) — 후보 = 그 여정들의 진행 중 실행 + 되살릴 멈춘 실행(되살리기와 같은 조건 글자) · 기준 시각만 인자.
 *   미리보기 = DB 지금 · 켜기 'ask' = 켜는 문장의 시각(activated_clock).
 */
export async function resumeStats(
  run: { query: (text: string, params?: any[]) => Promise<any> },
  journeyIds: string[],
  clock: string,
): Promise<ResumeStats> {
  const r = await run.query(
    `SELECT count(*) FILTER (WHERE x.overdue AND NOT x.stale)::int AS overdue,
            count(*) FILTER (WHERE x.stale)::int AS stale_end,
            count(*) FILTER (WHERE x.event_wait)::int AS event_wait,
            min(x.keep) FILTER (WHERE x.overdue AND NOT x.stale AND x.next_type = 'message') AS msg_min,
            min(x.keep) FILTER (WHERE x.overdue AND NOT x.stale AND x.next_type <> 'message') AS other_min
       FROM (
         SELECT (${resumeOverdueCond('$2')}) AS overdue,
                (COALESCE((SELECT j.start_kind FROM journeys j WHERE j.id = e.journey_id), '') = 'date_anchor' AND ${resumeStaleAnchorCond('e.')}) AS stale,
                (EXISTS (SELECT 1 FROM journey_steps s WHERE ${NEXT_STEP} AND ${EVENT_WAIT_STEP}) AND e.next_run_at < $2::timestamptz) AS event_wait,
                ${resumeKeepClockExpr('$2')} AS keep,
                (SELECT s.step_type FROM journey_steps s WHERE ${NEXT_STEP}) AS next_type
           FROM journey_executions e
          WHERE e.journey_id = ANY($1::uuid[])
            AND (e.status = 'active' OR (e.status = 'paused' AND ${resumeRevivableCond('$3')}))
       ) x`,
    [journeyIds, clock, [...RESUME_REVIVE_REASONS]],
  );
  const row = r?.rows?.[0] || {};
  return {
    overdue: Number(row.overdue || 0),
    staleEnd: Number(row.stale_end || 0),
    eventWait: Number(row.event_wait || 0),
    firstSendAt: firstSendAtOf(iso(row.msg_min), iso(row.other_min)),
  };
}

/** 켜기 한 판의 결과(원값 · 날짜는 라우트 답에서 한 번 · 설계서 §5-2 「첫 발송 시각 = 마지막 답에서 한 번만」) */
export interface ResumeOutcome { timing: 'now' | 'scheduled'; kept: number; msgMin: string | null; otherMin: string | null }

/** 본판 + 옛 판 결과 합치기(옮긴 수 합 · 원값 둘 각각 최솟값 · 실제 쓴 값 = 본판) */
export function mergeResumeOutcomes(list: Array<ResumeOutcome | null | undefined>): ResumeOutcome {
  const xs = list.filter((x): x is ResumeOutcome => !!x);
  return {
    timing: xs[0]?.timing ?? 'now',
    kept: xs.reduce((s, x) => s + x.kept, 0),
    msgMin: xs.reduce<string | null>((m, x) => earlier(m, x.msgMin), null),
    otherMin: xs.reduce<string | null>((m, x) => earlier(m, x.otherMin), null),
  };
}

/** 라우트 답(화면 알림이 읽는 값) — 첫 문자 시각은 여기서 한 번 */
export function resumeAnswer(o: ResumeOutcome, olderFailed: number): { timing: 'now' | 'scheduled'; kept: number; firstSendAt: string | null; olderFailed: number } {
  return { timing: o.timing, kept: o.kept, firstSendAt: firstSendAtOf(o.msgMin, o.otherMin), olderFailed };
}

export interface ResumeOptions {
  /** 사람이 고른 값(parseResumeTiming) */
  timing: ResumeTiming;
  /** 켜는 문장의 시각(activated_clock · 잠금을 잡은 뒤 · 글자 그대로 µs) */
  activatedClock: string;
  /** ask 일 때 함께 세는 계보 옛 판(pausedClosedSiblings = 함께 켜지는 판) */
  siblingIds?: string[];
}

/**
 * 다시 켜기 보정 — 옛 상태가 멈춤일 때만. 실행 결과 수를 돌려준다(로그용).
 * ★ C189 다섯째 인자(없음 = 지금 호출 그대로 = now):
 *   ask · 단발 아님 = 그 시각에 다시 세어 고를 것이 있으면 아무것도 바꾸지 않고 needsChoice(부르는 쪽이 트랜잭션을 되돌린다) · 없으면 now.
 *   scheduled · 단발 아님 = 되살리기 → 정한 시각 지키기 → 커서. 단발(날짜 기준 · 한 번 보내기) = 선택 없음(날짜가 뜻 · now).
 */
export async function applyResumeAdjustments(
  run: { query: (text: string, params?: any[]) => Promise<any> },
  journeyId: string,
  prev: ResumePrev,
  approvedAt: unknown,
  opts?: ResumeOptions,
): Promise<{ revived: number; staleEnded: number; cursorReset: boolean; outcome?: ResumeOutcome; needsChoice?: ResumeStats }> {
  const untouched: ResumeOutcome = { timing: 'now', kept: 0, msgMin: null, otherMin: null };
  if (prev.status !== 'paused') return { revived: 0, staleEnded: 0, cursorReset: false, ...(opts ? { outcome: untouched } : {}) };
  const single = isSingleShotStartKind(prev.startKind);
  if (opts?.timing === 'ask' && !single) {
    const stats = await resumeStats(run, [journeyId, ...(opts.siblingIds || [])], opts.activatedClock);
    if (stats.overdue > 0) return { revived: 0, staleEnded: 0, cursorReset: false, needsChoice: stats };
  }
  const timing: ResumeOutcome['timing'] = opts?.timing === 'scheduled' && !single ? 'scheduled' : 'now';
  const revived = await run.query(RESUME_REVIVE_SQL, [journeyId, [...RESUME_REVIVE_REASONS]]);
  let staleEnded = 0;
  if (prev.startKind === 'date_anchor') {
    const st = await run.query(RESUME_STALE_ANCHOR_SQL, [journeyId]);
    staleEnded = st?.rows?.length || 0;
  }
  const outcome: ResumeOutcome = { ...untouched, timing };
  if (timing === 'scheduled') {
    const k = await run.query(RESUME_KEEP_CLOCK_SQL, [journeyId, opts!.activatedClock]);
    for (const x of k?.rows || []) {
      outcome.kept++;
      if (x.next_type === 'message') outcome.msgMin = earlier(outcome.msgMin, iso(x.at));
      else outcome.otherMin = earlier(outcome.otherMin, iso(x.at));
    }
  }
  // 사건 커서 = 사람 멈춤만 다시 켠 시각으로(멈춘 동안 생긴 일은 받지 않는다) · 시스템 멈춤 = 그대로(★ 2026-11-02 3-5 ② · 판정 = journey-pause-reason isHumanPause)
  const human = isHumanPause(prev.pauseReason ?? null);
  if (human) await run.query(RESUME_CURSOR_SQL, [journeyId, approvedAt]);
  return { revived: revived?.rows?.length || 0, staleEnded, cursorReset: human, ...(opts ? { outcome } : {}) };
}
