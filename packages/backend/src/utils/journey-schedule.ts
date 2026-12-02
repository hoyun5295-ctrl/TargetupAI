/**
 * journey-schedule.ts — 날짜축 · 단발 여정의 일정 판정 · 표시 · 고치기 판정 CT(★ 2026-12-01 C170 A · 설계서 docs/2026-12-01-c170-groupware-four-tickets-design.md §3-A1 ~ §3-A3)
 *
 * 소유:
 *   - anchorCycleVerdict = 회차 판정 한 곳(run · roll · done · wait) · 실행기 회차 처리 · 생성 · 켜기 · 미리보기 · 고치기 판정이 같이 부른다
 *   - anchorStepsOn = 그날 보낼 칸 한 곳(겹치는 회차 전부) · 실행기 후보 · 적재 잠금 안 재확인 · 오늘 표식 조회가 같이 부른다
 *   - nextStepSends = 칸마다 실행기가 보낼 다음 때 · 그 회차 번호 한 곳(겹치는 회차 전부) · 화면 칸 시각 · 다음 발송 · 고치기 판정이 같이 부른다
 *   - journeyScheduleView = 화면이 그리는 일정 글자(화면은 날짜 산수 0)
 *   - scheduleChangeVerdict = 기준일 · 칸 D-N · 시각을 고칠 때 판정(바뀐 칸 · 잡힌 실행 · 이번 회차 재발송)
 *   - loadScheduleFacts / loadCycleMarkers = 판정 재료(실행 · 넣음 표식)
 * 보낼 때 · 넘김 · 끝남 계산은 실행기 함수(send-time-util) 그대로 부른다 = 화면 · 판정 · 실행기가 같은 시각을 본다.
 */
import { query } from '../config/database';
import { computeAnchorStepRunAt, computeNextAnchor, sendableAt, isNightExemptStep, anchorSendHourIssue } from './send-time-util';
import { JourneyInputError } from './journey-step-limits';
import { oneShotColumnsReady } from './journey-lineage';

/** ★ 2026-10-31 앞보기 창(시간) — 사전검사 스캔 후보 창 · 날짜 기준 여정이 실행 행을 앞서 만드는 시간이 같은 값(journey-pretest-notifier 가 다시 내보냄 · C170 이 옮김 = 순환 import 0) */
export const PRETEST_LEAD_HOURS = 2;

export const DEFAULT_ANCHOR_HOUR_KST = 10;

export const ANCHOR_ALL_PAST_MESSAGE = '정한 날짜가 모두 지나 보낼 문자가 없어요. 기준 날짜를 다시 골라 주세요.';

type SqlRun = (text: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
const defaultRun: SqlRun = (t, p) => query(t, p);

export interface AnchorSchedule {
  /** 'YYYY-MM-DD'(`anchor_date::text`) · 없으면 null */
  anchorDay: string | null;
  recurrence: string;
  recurrenceDay: number | null;
  hourKst: number | null;
}

export interface ScheduleStep {
  id: string;
  stepOrder: number;
  offsetDays: number | null;
  hourKst: number | null;
  channel?: string | null;
  alimtalkNextType?: string | null;
  stepType?: string | null;
}

/** 한 여정의 판정 재료(실행 · 넣음 표식 사실만) */
export interface ScheduleFacts {
  /** 이 여정 status = 'active' 실행 수(칸 무관 · 회차 판정 wait / done) */
  activeCount: number;
  /** 칸 순번 − 1(current_step_order) → 잡힌 실행(active · paused) 수 · 가장 이른 next_run_at */
  pendingByOrder: Record<number, { count: number; earliest: string | null }>;
  /** 오늘(KST) 넣음 표식이 있는 칸 id */
  markedTodayStepIds: string[];
  /** 단발 = 넣음 표식(one_shot_dispatched_at) 있음 · 칸 없으면 false */
  oneShotDispatched?: boolean;
  /** 단발 = 비교군 아닌 실행 있음 · 비교군 실행 있음 */
  oneShotHasNonHoldout?: boolean;
  oneShotHasHoldout?: boolean;
  /** C170-DDL-2 칸 준비(겹친 다음 회차를 그날 칸으로 보나 · anchorStepsOn overlap) · 없으면 준비로 본다(미리보기 = 표식 없음) */
  cycleColumnsReady?: boolean;
}

export const EMPTY_FACTS: ScheduleFacts = { activeCount: 0, pendingByOrder: {}, markedTodayStepIds: [] };

export function kstDateStr(d: Date): string {
  return new Date(d.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** ★ 2026-10-31 칸 발송 판정 — 발송 예정일이 오늘(KST)이고 보낼 시각 2시간 전(스캔 앞보기 창)이 됐는가. 앞서 만든 실행은 next_run_at = runAt. */
export function anchorDispatchDue(runAt: Date, now: Date): boolean {
  if (kstDateStr(runAt) !== kstDateStr(now)) return false;
  return now.getTime() >= runAt.getTime() - PRETEST_LEAD_HOURS * 60 * 60 * 1000;
}

/** 칸 하나의 보낼 때(실행기와 같은 식 · 칸 시각 ?? 여정 시각 ?? 10시) */
export function anchorStepRunAt(schedule: AnchorSchedule, step: Pick<ScheduleStep, 'offsetDays' | 'hourKst'>): Date | null {
  if (!schedule.anchorDay) return null;
  const offset = step.offsetDays != null ? Number(step.offsetDays) : 0;
  const hour = step.hourKst != null ? Number(step.hourKst) : schedule.hourKst != null ? Number(schedule.hourKst) : DEFAULT_ANCHOR_HOUR_KST;
  return computeAnchorStepRunAt(schedule.anchorDay, offset, hour);
}

/**
 * 회차 마지막 발송일(KST 'YYYY-MM-DD') = 칸마다 보낼 때(적재 후보와 같은 야간 보정 뒤) KST 날짜 중 가장 늦은 날.
 *   ★ 7R(뿌리 R116 다른 시간 축) — 옛 isAnchorCycleComplete(최소 D-N)는 보정 전 날짜라 밤 시각 D-0(다음 날 아침으로 밀림)의 회차를 그 아침 전에 끝냈다.
 */
function lastSendDayOf(schedule: AnchorSchedule, steps: Pick<ScheduleStep, 'offsetDays' | 'hourKst'>[]): string | null {
  let last: string | null = null;
  for (const st of steps) {
    const at = anchorStepRunAt(schedule, st);
    if (!at) continue;
    const d = kstDateStr(at);
    if (last === null || d > last) last = d;
  }
  return last;
}

/**
 * 그날 보낼 칸 한 곳(설계서 §3-A1 · 8R) — 저장 기준일 회차 + 반복이면 다음 회차들(그 회차 가장 이른 발송일 ≤ 그날인 동안 · 400 상한)의
 *   칸 중 보낼 때(야간 보정 뒤 · anchorStepRunAt)가 그날(KST 'YYYY-MM-DD')인 것.
 *   같은 칸이 두 회차에서 같은 날일 수 없다(기준일이 다르면 발송일이 다름) = 표식 (여정 · 칸 · 발송일) 그대로 한 번.
 *   뿌리(6R · 7R · 8R) = 후보를 저장 기준일 한 회차로만 뽑아 넘김 시점이 그날 칸을 정했다 → 적재를 넘김 시점에서 뗀다.
 *   overlap = 다음 회차(겹침)까지 보나 = 표식에 회차 번호를 적을 수 있을 때만(C170-DDL-2 칸 준비 · 10R) ·
 *     거짓 = 저장 기준일 한 회차(옛 동작).
 *   ahead = 그 칸 회차가 저장 기준일 회차에서 몇 회차 뒤인가(0 = 저장 회차 · 표식 회차 번호 = 저장 번호 + ahead · 구현 1R #1).
 */
export function anchorStepsOn<S extends Pick<ScheduleStep, 'offsetDays' | 'hourKst'>>(
  schedule: AnchorSchedule, steps: S[], day: string, overlap: boolean,
): { step: S; runAt: Date; anchorDay: string; ahead: number }[] {
  const out: { step: S; runAt: Date; anchorDay: string; ahead: number }[] = [];
  const recurrence = String(schedule.recurrence || 'none');
  let anchor = schedule.anchorDay;
  for (let i = 0; anchor && i < 400; i++) {
    const cycle: AnchorSchedule = { ...schedule, anchorDay: anchor };
    let earliest: string | null = null;
    for (const st of steps) {
      const at = anchorStepRunAt(cycle, st);
      if (!at) continue;
      const d = kstDateStr(at);
      if (earliest === null || d < earliest) earliest = d;
      if (d === day) out.push({ step: st, runAt: at, anchorDay: anchor, ahead: i });
    }
    // 이 회차가 그날보다 늦게 시작하면 뒤 회차는 더 늦다 · 반복 없음 = 한 회차
    if (!overlap || earliest === null || earliest > day || recurrence === 'none') break;
    anchor = computeNextAnchor(recurrence, schedule.recurrenceDay != null ? Number(schedule.recurrenceDay) : null, anchor);
  }
  return out;
}

export type CycleVerdict =
  | { kind: 'run' }
  | { kind: 'roll'; nextAnchor: string }
  | { kind: 'done' }
  | { kind: 'wait' };

/**
 * 회차 판정 한 곳(설계서 §3-A1 · 2R #3 · #4 · 7R) — 저장 기준일의 회차가 끝났나(마지막 발송일 = 야간 보정 뒤 · 오늘보다 앞).
 *   안 끝남 = run · 끝남 + 반복 = roll(다음 기준일) · 끝남 + 반복 없음 + active 실행 0 = done · active 실행 남음 = wait.
 *   반복 규칙이 다음 날을 못 내면(모르는 규칙) = run(옛 실행기도 아무것도 안 썼다).
 */
export function anchorCycleVerdict(schedule: AnchorSchedule, steps: Pick<ScheduleStep, 'offsetDays' | 'hourKst'>[], activeCount: number, now: Date): CycleVerdict {
  if (!schedule.anchorDay || steps.length === 0) return { kind: 'run' };
  const last = lastSendDayOf(schedule, steps);
  if (!last || kstDateStr(now) <= last) return { kind: 'run' };
  const recurrence = String(schedule.recurrence || 'none');
  if (recurrence !== 'none') {
    const next = computeNextAnchor(recurrence, schedule.recurrenceDay != null ? Number(schedule.recurrenceDay) : null, schedule.anchorDay);
    return next ? { kind: 'roll', nextAnchor: next } : { kind: 'run' };
  }
  return activeCount > 0 ? { kind: 'wait' } : { kind: 'done' };
}

/**
 * 실행기가 닿을 회차(넘김을 같은 함수로 되풀이 · 오래 멈춘 반복 여정도 실행기가 닿을 날) = 기준일 + 저장 기준일에서 넘긴 회차 수.
 *   회차 수 = 실행기 넘김이 회차 번호(journeys.anchor_cycle_seq)에 더하는 값 · 사람이 기준일을 고쳐도 번호는 그대로(구현 1R #1).
 */
export function effectiveCycle(schedule: AnchorSchedule, steps: Pick<ScheduleStep, 'offsetDays' | 'hourKst'>[], activeCount: number, now: Date): { anchorDay: string | null; rolls: number } {
  let day = schedule.anchorDay;
  let rolls = 0;
  for (let i = 0; i < 400 && day; i++) {
    const v = anchorCycleVerdict({ ...schedule, anchorDay: day }, steps, activeCount, now);
    if (v.kind !== 'roll') break;
    day = v.nextAnchor;
    rolls++;
  }
  return { anchorDay: day, rolls };
}

/** 화면에 보일 기준일 = effectiveCycle 의 기준일. */
export function effectiveAnchor(schedule: AnchorSchedule, steps: Pick<ScheduleStep, 'offsetDays' | 'hourKst'>[], activeCount: number, now: Date): string | null {
  return effectiveCycle(schedule, steps, activeCount, now).anchorDay;
}

/** 칸 하나가 실행기에서 다음에 나갈 때 — cycle = 저장 회차 번호에 더할 수(넘김 수 + 앞선 회차 수) = 적재 표식 번호 − 저장 번호 */
export interface NextStepSend { runAt: Date; anchorDay: string; cycle: number }

/**
 * 칸마다 실행기가 보낼 다음 때 한 곳(구현 2R · 뿌리 = 화면 · 고치기 판정이 칸 발송을 실행기가 닿을 회차 하나의 시각으로만 셌다 ·
 *   실행기는 겹치는 다음 회차 칸도 그날 보내고(anchorStepsOn) 표식에 그 회차 번호를 적는다).
 *   실행기가 닿을 회차(effectiveCycle = 넘김 되풀이)부터 칸마다 보낼 날(야간 보정 뒤) ≥ 오늘인 첫 회차 = 그 칸의 다음 발송
 *   (같은 칸은 회차가 뒤일수록 늦다 = 처음 닿은 회차가 가장 이른 때 · 앞 회차들의 가장 이른 날 ≤ 그날 = anchorStepsOn 이 그날 고르는 회차와 같다).
 *   overlap 거짓(C170-DDL-2 칸 전 · 적재가 다음 회차를 안 봄) · 반복 없음 = 닿을 회차 하나 · 그 회차에서도 지났으면 = 그 지난 때(지난 칸).
 */
export function nextStepSends<S extends Pick<ScheduleStep, 'id' | 'offsetDays' | 'hourKst'>>(
  schedule: AnchorSchedule, steps: S[], activeCount: number, now: Date, overlap: boolean,
): Map<string, NextStepSend> {
  const out = new Map<string, NextStepSend>();
  const ec = effectiveCycle(schedule, steps, activeCount, now);
  if (!ec.anchorDay) return out;
  const today = kstDateStr(now);
  const recurrence = String(schedule.recurrence || 'none');
  const rDay = schedule.recurrenceDay != null ? Number(schedule.recurrenceDay) : null;
  for (const st of steps) {
    let anchor: string | null = ec.anchorDay;
    let hit: NextStepSend | null = null;
    for (let k = 0; anchor && k < 400; k++) {
      const at = anchorStepRunAt({ ...schedule, anchorDay: anchor }, st);
      if (!at) break;
      if (k === 0 || kstDateStr(at) >= today) hit = { runAt: at, anchorDay: anchor, cycle: ec.rolls + k };
      if (kstDateStr(at) >= today || !overlap || recurrence === 'none') break;
      anchor = computeNextAnchor(recurrence, rDay, anchor);
    }
    if (hit) out.set(st.id, hit);
  }
  return out;
}

/**
 * 칸 하나가 닿을 회차(ec)에서 k 회차 뒤에 나갈 때(구현 3R) — k < 0 = 닿을 회차보다 앞(실행기가 이미 넘긴 회차 = 다시 안 나감) = null ·
 *   반복 없음 = k 0 만 · 회차 넘김 = 실행기와 같은 computeNextAnchor.
 */
function cycleSendAt(schedule: AnchorSchedule, ecAnchor: string | null, step: Pick<ScheduleStep, 'offsetDays' | 'hourKst'>, k: number): Date | null {
  if (!ecAnchor || k < 0 || k > 400) return null;
  const recurrence = String(schedule.recurrence || 'none');
  if (k > 0 && recurrence === 'none') return null;
  const rDay = schedule.recurrenceDay != null ? Number(schedule.recurrenceDay) : null;
  let anchor: string | null = ecAnchor;
  for (let i = 0; i < k && anchor; i++) anchor = computeNextAnchor(recurrence, rDay, anchor);
  return anchor ? anchorStepRunAt({ ...schedule, anchorDay: anchor }, step) : null;
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

/** 「12/1(화) 10시」 · 분이 있으면 「10시 30분」 · 올해(KST)가 아니면 앞에 「2027년 」 */
export function scheduleLabel(at: Date, now: Date): string {
  const k = new Date(at.getTime() + 9 * 60 * 60 * 1000);
  const y = k.getUTCFullYear();
  const nowY = new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCFullYear();
  const min = k.getUTCMinutes();
  const time = `${k.getUTCHours()}시${min ? ` ${min}분` : ''}`;
  return `${y !== nowY ? `${y}년 ` : ''}${k.getUTCMonth() + 1}/${k.getUTCDate()}(${WEEK[k.getUTCDay()]}) ${time}`;
}

/** 「12/4(금)」(날짜 글자 'YYYY-MM-DD') */
export function dayLabel(day: string, now: Date): string {
  const [y, m, d] = day.split('-').map(Number);
  const nowY = new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCFullYear();
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${y !== nowY ? `${y}년 ` : ''}${m}/${d}(${WEEK[w]})`;
}

export type StepStateCode = 'queued' | 'today_on' | 'today_wait' | 'checking' | 'done_today' | 'past' | 'future';

export interface StepScheduleView {
  stepId: string;
  stepOrder: number;
  offsetDays: number;
  runAt: string;
  sendDate: string;
  label: string;
  timingText: string;
  state: StepStateCode;
  stateText: string;
}

export interface JourneyScheduleView {
  kind: 'date_anchor' | 'one_shot';
  /** 날짜축: 실제 기준일 · 글자 */
  anchorDate?: string | null;
  anchorLabel?: string | null;
  steps?: StepScheduleView[];
  /** 단발: 예약 시각 · 글자 */
  scheduledAt?: string | null;
  scheduledLabel?: string | null;
  /** 다음 발송(켜짐 = 잡힌 · 정한 때 · 초안 = 켜면 보낼 때 · 멈춤 = 없음) */
  nextAt: string | null;
  nextText: string | null;
  /** 단발 상태 글자 · 날짜축 다 지남 */
  stateText: string | null;
  /** 다 지남(done) = 그 문구 · 아니면 null */
  blocked: string | null;
}

export interface ScheduleViewInput {
  startKind: string;
  status: string;
  schedule: AnchorSchedule;
  oneShotScheduledAt?: string | Date | null;
  steps: ScheduleStep[];
  facts: ScheduleFacts;
  now: Date;
}

/**
 * 화면이 그리는 일정(설계서 §3-A1) — 상태는 잡힌 실행 · 넣음 표식 · 실행 상태 사실로만(「보냄」 단정 0).
 *   켜짐 + 오늘 + 적재 창 안 + 표식 · 잡힌 실행 0 = 「확인하고 있어요」(실행기는 대상 0 을 DB 에 안 남긴다 = 0 인지 아직인지 모른다).
 */
export function journeyScheduleView(input: ScheduleViewInput): JourneyScheduleView | null {
  const { startKind, status, schedule, steps, facts, now } = input;
  const active = status === 'active';
  const draft = status === 'draft';   // 초안 = 켜면 보낼 첫 때를 다음 발송으로(구현 1R #4 · 시트 A 5)
  if (startKind === 'one_shot') return oneShotView(input);
  if (startKind !== 'date_anchor') return null;

  const msgSteps = steps.filter((s) => (s.stepType ?? 'message') === 'message');
  const verdict = anchorCycleVerdict(schedule, msgSteps, facts.activeCount, now);
  const anchor = effectiveAnchor(schedule, msgSteps, facts.activeCount, now);
  const today = kstDateStr(now);
  const marked = new Set(facts.markedTodayStepIds);
  // 칸 시각 = 실행기가 보낼 다음 때(겹친 다음 회차 칸이 오늘 · 미래에 먼저 나가도 그 때 · 8R · 구현 2R #2)
  const nexts = nextStepSends(schedule, msgSteps, facts.activeCount, now, facts.cycleColumnsReady !== false);
  const views: StepScheduleView[] = [];
  const confirmed: Date[] = [];
  let checking: StepScheduleView | null = null;

  for (const s of msgSteps) {
    const nx = nexts.get(s.id);
    if (!nx) continue;
    const runAt = nx.runAt;
    const sendDate = kstDateStr(runAt);
    const label = scheduleLabel(runAt, now);
    const offset = s.offsetDays != null ? Number(s.offsetDays) : 0;
    const pending = facts.pendingByOrder[s.stepOrder - 1];
    let state: StepStateCode;
    let stateText: string;
    if (pending && pending.count > 0 && pending.earliest) {
      const at = new Date(pending.earliest);
      state = 'queued';
      stateText = `${scheduleLabel(at, now)} 발송 대기`;
      if (active) confirmed.push(at);
    } else if (sendDate === today) {
      if (marked.has(s.id)) {
        state = 'done_today';
        stateText = '오늘 처리했어요';
      } else if (!active) {
        const at = now.getTime() >= runAt.getTime() ? sendableAt(now, isNightExemptStep({ step_type: s.stepType, channel: s.channel, alimtalk_next_type: s.alimtalkNextType })) : runAt;
        state = 'today_on';
        stateText = `오늘 켜면 ${scheduleLabel(at, now)}에 보내요`;
        if (draft) confirmed.push(at);
      } else if (!anchorDispatchDue(runAt, now)) {
        state = 'today_wait';
        stateText = `${label}에 보내요`;
        confirmed.push(runAt);
      } else {
        state = 'checking';
        stateText = '보낼 고객을 확인하고 있어요(없으면 보내지 않아요)';
      }
    } else if (sendDate < today) {
      state = 'past';
      stateText = active ? '지났어요' : '지난 날짜라 보내지 않아요';
    } else {
      state = 'future';
      stateText = `${label}에 보내요`;
      if (active || draft) confirmed.push(runAt);
    }
    const v: StepScheduleView = {
      stepId: s.id, stepOrder: s.stepOrder, offsetDays: offset, runAt: runAt.toISOString(), sendDate, label,
      timingText: `${nx.anchorDay === anchor ? '기준일' : `다음 회차 기준일 ${dayLabel(nx.anchorDay, now)}`} ${offset === 0 ? '당일' : `${offset}일 전`} · ${label}`, state, stateText,
    };
    if (state === 'checking' && !checking) checking = v;
    views.push(v);
  }

  confirmed.sort((a, b) => a.getTime() - b.getTime());
  const next = confirmed[0] ?? null;
  const blocked = verdict.kind === 'done' ? ANCHOR_ALL_PAST_MESSAGE : null;
  return {
    kind: 'date_anchor',
    anchorDate: anchor,
    anchorLabel: anchor ? dayLabel(anchor, now) : null,
    steps: views,
    nextAt: next ? next.toISOString() : null,
    nextText: next ? scheduleLabel(next, now) : checking ? `오늘 ${checking.label.replace(/^.*\) /, '')} 보낼 고객 확인 중` : null,
    stateText: blocked,
    blocked,
  };
}

function oneShotView(input: ScheduleViewInput): JourneyScheduleView {
  const { status, facts, now } = input;
  const raw = input.oneShotScheduledAt;
  const at = raw ? new Date(raw) : null;
  const atOk = at && !Number.isNaN(at.getTime()) ? at : null;
  const scheduledLabel = atOk ? scheduleLabel(atOk, now) : null;
  let pendingAt: Date | null = null;
  for (const p of Object.values(facts.pendingByOrder)) {
    if (p.count > 0 && p.earliest) {
      const d = new Date(p.earliest);
      if (!pendingAt || d < pendingAt) pendingAt = d;
    }
  }
  let stateText: string;
  let nextAt: Date | null = null;
  if (pendingAt) {
    stateText = `${scheduleLabel(pendingAt, now)} 보낼 예정`;
    nextAt = status === 'active' ? pendingAt : null;
  } else if (facts.oneShotDispatched) {
    stateText = facts.oneShotHasNonHoldout
      ? '발송 처리를 마쳤어요 · 결과는 발송 결과에서 봐요'
      : facts.oneShotHasHoldout
        ? '모든 대상이 비교군이라 보내지 않았어요'
        : '보낼 고객이 없어 보내지 않았어요';
  } else if (status === 'active') {
    stateText = atOk && atOk.getTime() > now.getTime() ? `${scheduledLabel} 보낼 예정` : '곧 보낼 예정';
    nextAt = atOk && atOk.getTime() > now.getTime() ? atOk : null;
  } else {
    stateText = atOk && atOk.getTime() > now.getTime() ? `${scheduledLabel}에 보내요` : '켜면 바로 보내요';
  }
  return {
    kind: 'one_shot',
    scheduledAt: atOk ? atOk.toISOString() : null,
    scheduledLabel,
    nextAt: nextAt ? nextAt.toISOString() : null,
    nextText: nextAt ? scheduleLabel(nextAt, now) : null,
    stateText,
    blocked: null,
  };
}

export type ScheduleChangeResult =
  | { ok: true; changedStepIds: string[] }
  | { ok: false; status: 400 | 409; code: 'ANCHOR_ALL_PAST' | 'ANCHOR_QUEUE_PENDING' | 'ANCHOR_RESEND_CONFIRM'; error: string; items?: ResendItem[] };

/** 다시 나감 확인 한 줄 — key = 「칸 id@새 발송일」(확인은 이 열쇠에만 묶인다 · 구현 1R #2) */
export interface ResendItem { stepId: string; stepOrder: number; text: string; key: string }

/** 요청의 confirmResend = 서버가 409 로 준 열쇠 목록만(그 밖 꼴 · 참 거짓 = 확인 0) */
export function resendConfirmKeys(x: unknown): string[] {
  return Array.isArray(x) ? x.filter((k): k is string => typeof k === 'string').slice(0, 200) : [];
}

/** 넣음 표식 하나(발송일 · 회차 번호 · 번호 칸 전 표식 = null) */
export interface CycleMarker { date: string; cycle: number | null }

/**
 * 일정 고치기 판정 한 곳(설계서 §3-A2) — 옵션 저장 · 칸 저장이 잠금 안에서 부른다.
 *   옛 · 새 일정 = 저장 값 그대로(실행기가 닿을 회차 · 겹치는 회차는 nextStepSends · cycleSendAt 이 본다).
 *   다시 나감(구현 3R · 회차 하나로 고르지 않는다) = 그 칸 표식이 있는 회차마다 옛 · 새 일정의 그 회차 발송 때를 대조해
 *     이번 고침으로 바뀌었고 새 때가 오늘 이후이며 그 칸이 이미 나간 날(어느 회차든 · 실행기 중복 막기 열쇠 = 칸 · 발송일 · 구현 4R)이 아니면 = 그 회차에 한 번 더 나감.
 *     회차 = 표식 번호(cycle null = 0) − 저장 번호(cycleBase) − 그 일정의 넘김 수 = 닿을 회차에서 몇 회차 뒤(앞이면 실행기가 다시 안 보냄)
 *     · cycleBase null(C170-DDL-2 칸 전 · 겹침 안 봄) = 그 칸 표식 전부를 닿을 회차 것으로(안전 쪽 · 옛 동작).
 *   바뀐 칸 = 다음 때(때 · 회차 번호)가 다르거나 표식 회차의 발송 때가 다른 칸 · 0 이면 새 판정 0.
 *   confirmed = 사람이 확인한 열쇠(ResendItem.key) · 확인 안 한 줄만 409 로 돌려준다.
 */
export function scheduleChangeVerdict(args: {
  oldSchedule: AnchorSchedule;
  newSchedule: AnchorSchedule;
  oldSteps: ScheduleStep[];
  newSteps: ScheduleStep[];
  facts: ScheduleFacts;
  cycleMarkers: Record<string, CycleMarker[]>;
  cycleBase: number | null;
  confirmed: string[];
  now: Date;
}): ScheduleChangeResult {
  const { oldSchedule, newSchedule, oldSteps, newSteps, facts, cycleMarkers, cycleBase, confirmed, now } = args;
  const isMsg = (s: ScheduleStep) => (s.stepType ?? 'message') === 'message';
  const msgNew = newSteps.filter(isMsg);
  const overlap = facts.cycleColumnsReady !== false;
  const msgOld = oldSteps.filter(isMsg);
  const oldNext = nextStepSends(oldSchedule, msgOld, facts.activeCount, now, overlap);
  const newNext = nextStepSends(newSchedule, msgNew, facts.activeCount, now, overlap);
  const oldEc = effectiveCycle(oldSchedule, msgOld, facts.activeCount, now);
  const newEc = effectiveCycle(newSchedule, msgNew, facts.activeCount, now);
  const oldById = new Map(msgOld.map((x) => [x.id, x]));
  const today = kstDateStr(now);
  const time = (d: Date | null | undefined) => d?.getTime() ?? null;
  const changed: ScheduleStep[] = [];
  const items: ResendItem[] = [];
  for (const s of msgNew) {
    const o = oldById.get(s.id);
    const a = oldNext.get(s.id);
    const b = newNext.get(s.id);
    let moved = time(a?.runAt) !== time(b?.runAt) || (a?.cycle ?? null) !== (b?.cycle ?? null);
    // 표식 회차별 발송일(번호 칸 전 = 한 묶음 = 닿을 회차)
    const byCycle = new Map<number | null, string[]>();
    // 실행기 중복 막기 = (칸 · 발송일) · 회차 무관 → 그 칸이 이미 나간 날 전부(그날 새로 적재돼도 실행기가 건너뜀 · 구현 4R)
    const sentAny = new Set((cycleMarkers[s.id] ?? []).map((m) => m.date));
    for (const m of cycleMarkers[s.id] ?? []) {
      const c = cycleBase != null ? (m.cycle ?? 0) : null;
      byCycle.set(c, [...(byCycle.get(c) ?? []), m.date]);
    }
    for (const [c, sent] of byCycle) {
      const nk = c == null ? 0 : c - cycleBase! - newEc.rolls;
      const ok = c == null ? 0 : c - cycleBase! - oldEc.rolls;
      const nAt = cycleSendAt(newSchedule, newEc.anchorDay, s, nk);
      const oAt = o ? cycleSendAt(oldSchedule, oldEc.anchorDay, o, ok) : null;
      if (time(nAt) === time(oAt)) continue;
      moved = true;
      if (!nAt) continue;
      const newDate = kstDateStr(nAt);
      if (newDate < today || sentAny.has(newDate)) continue;
      const last = [...sent].sort().at(-1)!;
      const off = s.offsetDays != null ? Number(s.offsetDays) : 0;
      items.push({
        stepId: s.id, stepOrder: s.stepOrder,
        text: `D-${off} · ${dayLabel(last, now)}에 보냈어요 → ${scheduleLabel(nAt, now)}에 다시 보내요`,
        key: `${s.id}@${newDate}`,
      });
    }
    if (moved) changed.push(s);
  }
  if (changed.length === 0) return { ok: true, changedStepIds: [] };

  if (anchorCycleVerdict(newSchedule, msgNew, facts.activeCount, now).kind === 'done') {
    return { ok: false, status: 400, code: 'ANCHOR_ALL_PAST', error: ANCHOR_ALL_PAST_MESSAGE };
  }
  for (const c of changed) {
    const p = facts.pendingByOrder[c.stepOrder - 1];
    if (p && p.count > 0) {
      const when = p.earliest ? scheduleLabel(new Date(p.earliest), now) : '곧';
      return {
        ok: false, status: 409, code: 'ANCHOR_QUEUE_PENDING',
        error: `${when} 보낼 문자가 이미 준비돼 있어 지금은 이 칸 일정을 바꿀 수 없어요. 그 발송이 끝난 뒤 바꿔 주세요.`,
      };
    }
  }
  const unconfirmed = items.filter((x) => !confirmed.includes(x.key));
  if (unconfirmed.length > 0) {
    return {
      ok: false, status: 409, code: 'ANCHOR_RESEND_CONFIRM',
      error: '이번 회차에 이미 보낸 칸이 있어요. 바꾸면 그 칸 대상에게 한 번 더 보내요.', items: unconfirmed,
    };
  }
  return { ok: true, changedStepIds: changed.map((c) => c.id) };
}

// ── 판정 재료 ─────────────────────────────────────────────────────────────

let cycleColReady = false;
let cycleColAbsentUntil = 0;
const RECHECK_MS = 6 * 60 * 60 * 1000;

/**
 * C170-DDL-2 칸 둘(여정 journeys.anchor_cycle_seq · 표식 journey_anchor_dispatch.anchor_cycle) 준비 판정 · 없음 = 6시간 기억(oneShotColumnsReady 와 같은 꼴).
 *   둘 다 있어야 참(같은 DDL 한 줄) · 거짓 = 적재 · 넘김은 칸 없이(옛 문장) · 이번 회차 표식 = 전부(확인이 더 뜰 뿐).
 */
export async function anchorCycleColumnReady(run: SqlRun = defaultRun): Promise<boolean> {
  if (cycleColReady) return true;
  if (Date.now() < cycleColAbsentUntil) return false;
  const r = await run(
    `SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE (table_name = 'journeys' AND column_name = 'anchor_cycle_seq')
         OR (table_name = 'journey_anchor_dispatch' AND column_name = 'anchor_cycle')`,
  );
  const ok = Number(r.rows[0]?.n || 0) === 2;
  if (ok) cycleColReady = true;
  else cycleColAbsentUntil = Date.now() + RECHECK_MS;
  return ok;
}

/** 시험 전용. */
export function resetAnchorCycleColumnCache(value?: boolean): void {
  cycleColReady = value === true;
  cycleColAbsentUntil = value === false ? Date.now() + RECHECK_MS : 0;
}

export interface FactsJourney {
  id: string;
  startKind: string;
  schedule: AnchorSchedule;
  steps: ScheduleStep[];
  /** 단발 넣음 표식(one_shot_dispatched_at) · 칸 준비 판정 뒤 넘김 */
  oneShotDispatched?: boolean;
}

/**
 * 판정 재료 한 번에(설계서 §3-A1) — 날짜축 · 단발 여정만 · 잡힌 실행(active · paused)은 칸별 수 · 가장 이른 시각 ·
 *   오늘 넣음 표식은 오늘 발송일인 칸만 묻는다(표식 PK 앞부분) · 단발 비교군 여부는 표식 있는 여정만.
 */
export async function loadScheduleFacts(run: SqlRun, journeys: FactsJourney[], now: Date): Promise<Map<string, ScheduleFacts>> {
  const out = new Map<string, ScheduleFacts>();
  const target = journeys.filter((j) => j.startKind === 'date_anchor' || j.startKind === 'one_shot');
  for (const j of target) out.set(j.id, { activeCount: 0, pendingByOrder: {}, markedTodayStepIds: [], oneShotDispatched: j.oneShotDispatched === true });
  if (target.length === 0) return out;
  const ids = target.map((j) => j.id);
  const ex = await run(
    `SELECT journey_id::text AS journey_id, current_step_order, status, COUNT(*)::int AS n, MIN(next_run_at) AS earliest
       FROM journey_executions
      WHERE journey_id = ANY($1::uuid[]) AND status IN ('active', 'paused')
      GROUP BY 1, 2, 3`,
    [ids],
  );
  for (const r of ex.rows) {
    const f = out.get(String(r.journey_id));
    if (!f) continue;
    const n = Number(r.n) || 0;
    if (r.status === 'active') f.activeCount += n;
    const k = Number(r.current_step_order);
    const cur = f.pendingByOrder[k] ?? { count: 0, earliest: null };
    const e = r.earliest ? new Date(r.earliest).toISOString() : null;
    cur.count += n;
    if (e && (!cur.earliest || e < cur.earliest)) cur.earliest = e;
    f.pendingByOrder[k] = cur;
  }
  // 오늘 발송일인 날짜축 칸만 표식을 묻는다(그날 칸 = 실행기와 같은 함수 · 같은 칸 준비 값)
  const today = kstDateStr(now);
  const pairs: { j: string; s: string }[] = [];
  const overlap = target.some((j) => j.startKind === 'date_anchor') ? await anchorCycleColumnReady(run) : true;
  for (const f of out.values()) f.cycleColumnsReady = overlap;
  for (const j of target) {
    if (j.startKind !== 'date_anchor') continue;
    const f = out.get(j.id)!;
    const msg = j.steps.filter((s) => (s.stepType ?? 'message') === 'message');
    const eff = { ...j.schedule, anchorDay: effectiveAnchor(j.schedule, msg, f.activeCount, now) };
    for (const x of anchorStepsOn(eff, msg, today, overlap)) pairs.push({ j: j.id, s: x.step.id });
  }
  if (pairs.length > 0) {
    const m = await run(
      `SELECT p.j::text AS journey_id, p.s::text AS step_id
         FROM unnest($1::uuid[], $2::uuid[]) AS p(j, s)
        WHERE EXISTS (SELECT 1 FROM journey_anchor_dispatch d WHERE d.journey_id = p.j AND d.step_id = p.s AND d.send_date = $3::date)`,
      [pairs.map((p) => p.j), pairs.map((p) => p.s), today],
    );
    for (const r of m.rows) out.get(String(r.journey_id))?.markedTodayStepIds.push(String(r.step_id));
  }
  const shot = target.filter((j) => j.startKind === 'one_shot' && j.oneShotDispatched).map((j) => j.id);
  if (shot.length > 0) {
    const h = await run(
      `SELECT j.id::text AS journey_id,
              EXISTS (SELECT 1 FROM journey_executions e WHERE e.journey_id = j.id AND e.status <> 'holdout') AS non_holdout,
              EXISTS (SELECT 1 FROM journey_executions e WHERE e.journey_id = j.id AND e.status = 'holdout') AS holdout
         FROM unnest($1::uuid[]) AS j(id)`,
      [shot],
    );
    for (const r of h.rows) {
      const f = out.get(String(r.journey_id));
      if (f) { f.oneShotHasNonHoldout = r.non_holdout === true; f.oneShotHasHoldout = r.holdout === true; }
    }
  }
  return out;
}

/**
 * 칸 넣음 표식(설계서 §3-A2 · 구현 1R #1 · 2R #1) — 칸 → (발송일 · 회차 번호) 목록. 어느 회차가 「이번」인지는 판정(scheduleChangeVerdict)이 칸마다 정한다
 *   (새 일정의 다음 때가 속할 회차 = 실행기가 표식에 적을 번호 · 옛 일정 회차 하나로 거르면 새 일정이 실제로 쓰는 회차 표식을 놓쳤다).
 *   번호 = 적재 때 저장 번호 + anchorStepsOn 의 ahead · 실행기 넘김만 올린다 = 사람이 기준일을 몇 번 고쳐도 그대로.
 *   withCycle 거짓(칸 없음 · DDL-2 전) = 번호 없이(cycle null · 판정은 cycleBase null 로 전부 이번 회차 · 안전 쪽).
 */
export async function loadCycleMarkers(
  run: SqlRun, journeyId: string, stepIds: string[], withCycle: boolean,
): Promise<Record<string, CycleMarker[]>> {
  const out: Record<string, CycleMarker[]> = {};
  if (stepIds.length === 0) return out;
  const r = await run(
    `SELECT DISTINCT step_id::text AS step_id, send_date::text AS send_date${withCycle ? ', anchor_cycle' : ''}
       FROM journey_anchor_dispatch
      WHERE journey_id = $1::uuid AND step_id = ANY($2::uuid[])`,
    [journeyId, stepIds],
  );
  for (const row of r.rows) {
    (out[String(row.step_id)] ??= []).push({ date: String(row.send_date), cycle: withCycle && row.anchor_cycle != null ? Number(row.anchor_cycle) : null });
  }
  return out;
}

// ── 일정 입력 · 고치기(잠금 안 · 설계서 §3-A2) ──────────────────────────────

/** 앵커 반복 규칙 화이트리스트 — 설계 잠금(4종) · 미지원 값은 'none'(생성 · 옵션 저장 같은 함수 · journey-builder 에서 옮김) */
export const ANCHOR_RECURRENCES = ['none', 'monthly_day', 'monthly_last', 'yearly'];
export function normalizeAnchorRecurrence(x: unknown): string {
  return ANCHOR_RECURRENCES.includes(String(x)) ? String(x) : 'none';
}

/** 'YYYY-MM-DD' 이고 달력에 있는 날 */
export function isAnchorDay(x: unknown): x is string {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d = new Date(`${x}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x;
}

/** 일정 고치기 거절(400 다 지남 · 409 잡힌 실행 · 다시 나감 확인) — journeyError 가 status · code · items 그대로 돌려준다 */
export class JourneyScheduleError extends Error {
  constructor(
    readonly status: 400 | 409,
    readonly code: string,
    message: string,
    readonly items?: ResendItem[],
  ) {
    super(message);
    this.name = 'JourneyScheduleError';
  }
}

/** 옵션 저장의 일정 키(날짜축 넷 · 단발 하나) */
export const SCHEDULE_OPTION_KEYS = ['anchorDate', 'anchorHourKst', 'anchorRecurrence', 'anchorRecurrenceDay', 'oneShotScheduledAt'] as const;

interface LockedSchedule {
  startKind: string;
  schedule: AnchorSchedule;
  steps: ScheduleStep[];
}

/** 부르는 쪽이 이미 잠근 여정 행 · 칸 읽기(일정 판정 재료) */
async function readScheduleRows(run: SqlRun, journeyId: string): Promise<LockedSchedule | null> {
  const j = (await run(
    `SELECT start_kind, anchor_date::text AS anchor_day, anchor_recurrence, anchor_recurrence_day, anchor_hour_kst
       FROM journeys WHERE id = $1::uuid`, [journeyId],
  )).rows[0];
  if (!j) return null;
  const st = await run(
    `SELECT id::text AS id, step_order, step_type, anchor_offset_days, target_hour_kst, channel, alimtalk_next_type
       FROM journey_steps WHERE journey_id = $1::uuid ORDER BY step_order`, [journeyId],
  );
  return {
    startKind: String(j.start_kind || ''),
    schedule: {
      anchorDay: j.anchor_day ?? null,
      recurrence: String(j.anchor_recurrence || 'none'),
      recurrenceDay: j.anchor_recurrence_day != null ? Number(j.anchor_recurrence_day) : null,
      hourKst: j.anchor_hour_kst != null ? Number(j.anchor_hour_kst) : null,
    },
    steps: st.rows.map((r: any) => ({
      id: String(r.id), stepOrder: Number(r.step_order),
      offsetDays: r.anchor_offset_days != null ? Number(r.anchor_offset_days) : null,
      hourKst: r.target_hour_kst != null ? Number(r.target_hour_kst) : null,
      channel: r.channel ?? null, alimtalkNextType: r.alimtalk_next_type ?? null, stepType: r.step_type ?? 'message',
    })),
  };
}

/**
 * 일정 고치기 판정(잠금 안) — 옛 · 새 일정 모두 실행기가 닿을 회차 · 겹치는 회차(nextStepSends = 넘김 되풀이)로 비교한다
 *   (회차 넘김 전 30분 틈에 고쳐도 판정이 실행기 값과 같다 · 저장은 사람이 준 값만 · 넘김은 실행기가 같은 함수로).
 *   이번 회차 표식 = 칸마다 새 일정의 다음 때가 속할 회차 번호(잠금 안 저장 번호 + 그 칸 cycle) 표식 · 칸 없음 = 전부(구현 2R #1).
 */
async function assertScheduleChange(
  run: SqlRun, journeyId: string, cur: LockedSchedule, next: { schedule: AnchorSchedule; steps: ScheduleStep[] }, confirmed: string[], now: Date,
): Promise<void> {
  if (cur.startKind !== 'date_anchor') return;
  const isMsg = (s: ScheduleStep) => (s.stepType ?? 'message') === 'message';
  const oldSteps = cur.steps.filter(isMsg);
  const newSteps = next.steps.filter(isMsg);
  const facts = (await loadScheduleFacts(run, [{ id: journeyId, startKind: 'date_anchor', schedule: cur.schedule, steps: cur.steps }], now)).get(journeyId) ?? EMPTY_FACTS;
  const ready = facts.cycleColumnsReady === true;
  const cycleBase = ready
    ? Number((await run(`SELECT anchor_cycle_seq FROM journeys WHERE id = $1::uuid`, [journeyId])).rows[0]?.anchor_cycle_seq ?? 0)
    : null;
  const cycleMarkers = await loadCycleMarkers(run, journeyId, newSteps.map((s) => s.id), ready);
  const v = scheduleChangeVerdict({ oldSchedule: cur.schedule, newSchedule: next.schedule, oldSteps, newSteps, facts, cycleMarkers, cycleBase, confirmed, now });
  if (!v.ok) throw new JourneyScheduleError(v.status, v.code, v.error, v.items);
}

/**
 * 옵션 저장의 일정 키(잠금 안 · 계보 + 행 잠금 뒤) — 값 검증(생성과 같은 함수) + 고치기 판정 → 쓸 칸 [칸, 값].
 *   단발 예약 = 초안만(상태 판정 = journeyOptionEditVerdict) · 지금 뒤 시각 · 비우면 켜자마자.
 *   날짜축 = 기준일(달력 날만 · 비우기 0) · 시각(발송 창 안) · 반복(화이트리스트) · 반복 날(1 ~ 31).
 */
export async function scheduleOptionEditInLock(
  run: SqlRun, journeyId: string, body: Record<string, any>, now: Date = new Date(),
): Promise<Array<[string, unknown]>> {
  const touched = SCHEDULE_OPTION_KEYS.filter((k) => k in (body || {}));
  if (touched.length === 0) return [];
  const cur = await readScheduleRows(run, journeyId);
  if (!cur) return [];
  const sets: Array<[string, unknown]> = [];
  if ('oneShotScheduledAt' in body) {
    if (cur.startKind !== 'one_shot') throw new JourneyInputError('한 번 보내기 여정만 보내는 때를 정할 수 있어요.');
    const v = body.oneShotScheduledAt;
    if (v === null || v === '') sets.push(['one_shot_scheduled_at', null]);
    else {
      const at = new Date(String(v));
      if (Number.isNaN(at.getTime())) throw new JourneyInputError('보내는 때를 다시 골라 주세요.');
      if (at.getTime() <= now.getTime()) throw new JourneyInputError('보내는 때는 지금보다 뒤로 골라 주세요. 바로 보내려면 비워 두세요.');
      sets.push(['one_shot_scheduled_at', at.toISOString()]);
    }
  }
  if (touched.every((k) => k === 'oneShotScheduledAt')) return sets;
  if (cur.startKind !== 'date_anchor') throw new JourneyInputError('날짜 기준 여정만 기준 날짜를 정할 수 있어요.');
  const next: AnchorSchedule = { ...cur.schedule };
  if ('anchorDate' in body) {
    if (!isAnchorDay(body.anchorDate)) throw new JourneyInputError('기준 날짜를 다시 골라 주세요.');
    next.anchorDay = body.anchorDate;
    sets.push(['anchor_date', body.anchorDate]);
  }
  if ('anchorHourKst' in body) {
    const issue = anchorSendHourIssue(body.anchorHourKst);
    if (issue) throw new JourneyInputError(issue);
    const h = body.anchorHourKst === null || body.anchorHourKst === '' ? null : Number(body.anchorHourKst);
    next.hourKst = h;
    sets.push(['anchor_hour_kst', h]);
  }
  if ('anchorRecurrence' in body) {
    next.recurrence = normalizeAnchorRecurrence(body.anchorRecurrence);
    sets.push(['anchor_recurrence', next.recurrence]);
  }
  if ('anchorRecurrenceDay' in body) {
    const raw = body.anchorRecurrenceDay;
    const d = raw === null || raw === '' ? null : Math.floor(Number(raw));
    if (d !== null && !Number.isFinite(d)) throw new JourneyInputError('반복할 날을 다시 골라 주세요.');
    next.recurrenceDay = d === null ? null : Math.max(1, Math.min(31, d));
    sets.push(['anchor_recurrence_day', next.recurrenceDay]);
  }
  await assertScheduleChange(run, journeyId, cur, { schedule: next, steps: cur.steps }, resendConfirmKeys(body.confirmResend), now);
  return sets;
}

/**
 * 칸 저장의 칸 시점(잠금 안 · 여정 행 잠금 뒤 · applyStepPatchInLock) — 날짜축 칸의 며칠 전 · 시각을 바꾸는 요청만 고치기 판정.
 *   며칠 전 = 0 ~ 365 정수 · 시각 검증은 부르는 쪽(anchorSendHourIssue · 기존 자리).
 */
export async function stepScheduleEditInLock(
  run: SqlRun, journeyId: string, stepId: string,
  patch: { anchorOffsetDays?: number | null; targetHourKst?: number | null; confirmResend?: unknown }, now: Date = new Date(),
): Promise<void> {
  if (patch.anchorOffsetDays != null && !(Number.isInteger(Number(patch.anchorOffsetDays)) && Number(patch.anchorOffsetDays) >= 0 && Number(patch.anchorOffsetDays) <= 365)) {
    throw new JourneyInputError('며칠 전에 보낼지는 0 ~ 365 사이 숫자로 적어 주세요.');
  }
  if (patch.anchorOffsetDays == null && patch.targetHourKst == null) return;
  const cur = await readScheduleRows(run, journeyId);
  if (!cur || cur.startKind !== 'date_anchor') return;
  const steps = cur.steps.map((s) => (s.id !== stepId ? s : {
    ...s,
    offsetDays: patch.anchorOffsetDays != null ? Number(patch.anchorOffsetDays) : s.offsetDays,
    hourKst: patch.targetHourKst != null ? Math.max(0, Math.min(23, Number(patch.targetHourKst))) : s.hourKst,
  }));
  await assertScheduleChange(run, journeyId, cur, { schedule: cur.schedule, steps }, resendConfirmKeys(patch.confirmResend), now);
}

// ── 실어 보내기(지도 · 상세 · 만들기 전 미리보기 · 설계서 §3-A1 2) ────────────────

/** journey_steps 행(원본 칸 이름) → 판정 칸 */
export function scheduleStepsOf(rows: any[]): ScheduleStep[] {
  return rows.map((r) => ({
    id: String(r.id), stepOrder: Number(r.step_order),
    offsetDays: r.anchor_offset_days != null ? Number(r.anchor_offset_days) : null,
    hourKst: r.target_hour_kst != null ? Number(r.target_hour_kst) : null,
    channel: r.channel ?? null, alimtalkNextType: r.alimtalk_next_type ?? null, stepType: r.step_type ?? 'message',
  }));
}

/** 일정 칸을 읽은 여정 행(기준일 = anchor_date::text 별칭 anchor_day · R16) */
export interface ScheduleJourneyRow {
  id: string;
  start_kind: string | null;
  status: string | null;
  anchor_day: string | null;
  anchor_recurrence: string | null;
  anchor_recurrence_day: number | null;
  anchor_hour_kst: number | null;
  one_shot_scheduled_at: string | Date | null;
}

/**
 * 지도 · 상세가 같은 함수로 싣는 일정 — 날짜축 · 단발이 없으면 조회 0 · 단발 넣음 표식은 칸 준비(oneShotColumnsReady)일 때만.
 *   반환 = 여정 id → 표시(그 밖 여정 = null).
 */
export async function loadScheduleViews(
  run: SqlRun, journeys: Array<{ row: ScheduleJourneyRow; steps: any[] }>, now: Date = new Date(),
): Promise<Map<string, JourneyScheduleView | null>> {
  const out = new Map<string, JourneyScheduleView | null>();
  const target = journeys.filter((x) => x.row.start_kind === 'date_anchor' || x.row.start_kind === 'one_shot');
  if (target.length === 0) return out;
  const shots = target.filter((x) => x.row.start_kind === 'one_shot').map((x) => String(x.row.id));
  const dispatched = new Set<string>();
  if (shots.length > 0 && (await oneShotColumnsReady())) {
    const r = await run(`SELECT id::text AS id FROM journeys WHERE id = ANY($1::uuid[]) AND one_shot_dispatched_at IS NOT NULL`, [shots]);
    for (const row of r.rows) dispatched.add(String(row.id));
  }
  const inputs = target.map((x) => ({
    id: String(x.row.id),
    startKind: String(x.row.start_kind),
    status: String(x.row.status || ''),
    schedule: {
      anchorDay: x.row.anchor_day ?? null,
      recurrence: String(x.row.anchor_recurrence || 'none'),
      recurrenceDay: x.row.anchor_recurrence_day != null ? Number(x.row.anchor_recurrence_day) : null,
      hourKst: x.row.anchor_hour_kst != null ? Number(x.row.anchor_hour_kst) : null,
    },
    oneShotScheduledAt: x.row.one_shot_scheduled_at ?? null,
    steps: scheduleStepsOf(x.steps),
  }));
  const facts = await loadScheduleFacts(run, inputs.map((i) => ({ ...i, oneShotDispatched: dispatched.has(i.id) })), now);
  for (const i of inputs) {
    out.set(i.id, journeyScheduleView({ ...i, facts: facts.get(i.id) ?? EMPTY_FACTS, now }));
  }
  return out;
}

/**
 * 만들기 전 미리보기(저장 0 · 실행 0 = 켜기 전 규칙) — 빌더가 칸별 발송일 · 다 지남 잠금을 서버 글자 그대로 그린다.
 *   입력 = 화면 값 그대로(기준일 꼴 아님 = 기준일 없음 · 반복 = 화이트리스트 · 시각 0 ~ 23).
 */
export function scheduleViewPreview(body: Record<string, any>, now: Date = new Date()): JourneyScheduleView | null {
  const startKind = String(body?.startKind || 'date_anchor');
  const hour = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(23, Math.floor(Number(v)))));
  const rawSteps: any[] = Array.isArray(body?.steps) ? body.steps.slice(0, 20) : [];
  const steps: ScheduleStep[] = rawSteps.map((s, i) => ({
    id: String(s?.id ?? `p${i + 1}`), stepOrder: i + 1,
    offsetDays: s?.offsetDays === null || s?.offsetDays === undefined || s?.offsetDays === '' || !Number.isFinite(Number(s.offsetDays))
      ? null : Math.max(0, Math.min(365, Math.floor(Number(s.offsetDays)))),
    hourKst: hour(s?.targetHourKst),
    channel: s?.channel ?? null, alimtalkNextType: s?.alimtalkNextType ?? null, stepType: s?.stepType ?? 'message',
  }));
  const rd = body?.anchorRecurrenceDay;
  return journeyScheduleView({
    startKind,
    status: 'draft',
    schedule: {
      anchorDay: isAnchorDay(body?.anchorDate) ? body.anchorDate : null,
      recurrence: normalizeAnchorRecurrence(body?.anchorRecurrence),
      recurrenceDay: rd === null || rd === undefined || rd === '' || !Number.isFinite(Number(rd)) ? null : Math.max(1, Math.min(31, Math.floor(Number(rd)))),
      hourKst: hour(body?.anchorHourKst),
    },
    oneShotScheduledAt: body?.oneShotScheduledAt ?? null,
    steps,
    facts: EMPTY_FACTS,
    now,
  });
}
