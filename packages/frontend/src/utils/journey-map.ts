/**
 * journey-map.ts — 생애 지도 응답 타입 · 색 사전 · 문구 사전 (★ 2026-09-29 여정 V2 1차)
 *
 * 설계서 = docs/2026-09-29-journey-v2-master-design.md §3.
 *
 * ⛔ 의미(선 상태 · 칸 출구 · 잠금 · 레인)는 서버(journey-lifecycle-map CT)가 정한다. 여기는 **그리는 값**만 둔다.
 *    화면이 칸 배열을 보고 선 · 갈래를 다시 추론하는 코드를 만들지 않는다(그림이 실행기와 다른 말을 하던 뿌리).
 * ⛔ 색은 이 사전 한 곳에서만 꺼낸다. 호박색(amber)은 "손봐야 함" 전용 — 대기 칸 · 흐름 중간값에 쓰지 않는다
 *    (같은 색이 두 뜻이면 고칠 곳 신호가 묻힌다 · 디자이너 최종 검증).
 * ⛔ 사용자 문구에 영문 식별자 · 내부어 · 모델명 · 줄표를 쓰지 않는다.
 */
import type { ResumeAnswerView, ResumeChoiceView } from './journey-credit-copy';

export type JourneyLane = 'signup' | 'first_purchase' | 'repurchase' | 'product' | 'winback' | 'moment' | 'standing';
export type LineState = 'connected' | 'leak' | 'no_receiver' | 'receiver_draft' | 'receiver_off' | 'receiver_locked' | 'reentry_off' | 'sender_off' | 'dormant_mismatch';
export type LineTier = 'solid' | 'warn' | 'empty';

export interface MapStep {
  stepId: string;
  order: number;
  kind: 'message' | 'wait' | 'condition' | 'unknown' | string;
  channel: string | null;
  isAd: boolean;
  timingLabel: string;
  intervalLabel: string;
  preview: string;
  waitingHere: number;
  /** 최근 W일 들어온 고객 중 이 칸을 받은 사람. */
  reached: number;
  exitsAfter: number | null;
  /** 이미 사서 이 칸 다음 차례 직전에 마칠 예정 · null = 판정 안 함. */
  pendingHere: number | null;
  /** 이 칸 시점이 숫자 창보다 뒤(도달 0 을 "아직 없음"으로 읽지 않게). */
  outOfWindow: boolean;
}

/** 칸 편집 정책(서버 stepEditPolicy 결과 그대로 · 화면이 판정하지 않는다). */
export interface StepEditPolicy { copy: boolean; timing: boolean; structure: boolean; ops: boolean; reason: string }

export interface MapJourney {
  id: string;
  name: string;
  status: 'active' | 'paused' | 'draft' | 'ended' | string;
  lane: JourneyLane | null;
  band: 'flow' | 'moment' | 'standing' | 'info';
  triggerEvent: string;
  triggerLabel: string;
  startKind: string;
  goalExitEnabled: boolean;
  goalKind: string;
  goalLabel: string;
  notices: string[];
  allowReentry: boolean;
  autoReentry: boolean;
  thresholdRecipients: number | null;
  targetSummary: string;
  broadAudience: boolean;
  /** 상태 숫자(activeNow · inProgress) = 지금 · 누적 숫자(entered · goalMet · completed) = 최근 windowDays 일 들어온 고객. */
  counts: { activeNow: number; inProgress: number; entered: number; goalMet: number; completed: number };
  windowDays: number;
  pendingGoalExit: number | null;
  exitsBeforeFirst: number | null;
  /** 바닥 한 줄(언제 끝나는가 · 서버 문구). */
  endNote: string;
  /** 같은 상품을 다시 사면 처음부터(진입 교체). */
  entryReplace: boolean;
  steps: MapStep[];
  graph: { edges: Array<{ from: number; to: number; kind: string }>; exitSlots: number[]; issues: string[] };
  edit: StepEditPolicy;
  capability: { available: boolean; reason: string; unlock?: 'grade_order' } | null;
  updatedAt: string | null;
  /** ★ 0930 V2 5차 — 계보 · 새 판 */
  lineageId: string | null;
  canNewVersion: boolean;
  olderVersions: Array<{ id: string; name: string; status: string; activeNow: number }>;
  /** ★ V.3 §5-1 — 이번에 켜면 내는 처음 켜기 크레딧(서버 판정 · 화면이 상태로 매기지 않는다). */
  activationCost: number;
  /** ★ V.3 §6-6 — 멈춘 이유 사람 말(멈춤일 때만 · 원문 노출 0). */
  pause: PauseReasonView | null;
  /** ★ 2026-12-01 C170 A — 날짜축 · 단발 일정(서버 글자 · 화면 날짜 산수 0) · 그 밖 여정 = null */
  schedule?: JourneyScheduleView | null;
  /** ★ V.3 §10-3 — 상태 한 줄(서버 판정 · 화면은 문장과 행동만 그린다). */
  health: JourneyHealth;
  /** ★ V.3 — 이 계보의 지난 30일 실제 운영 크레딧(원장) · 못 세면 null. */
  operationCredits30d: number | null;
  /** ★ V.3 §18 — 다른 여정 뒤에 붙은 여정이면 앞 여정(없어졌으면 journeyId null) · 넘기는 고객. 붙지 않았으면 null. */
  attachedAfter: { journeyId: string | null; name: string; outcome: AfterOutcome; outcomeLabel: string } | null;
}

/** ★ 2026-12-01 C170 A — 칸 하나의 발송일(서버 journey-schedule.ts StepScheduleView 그대로 · 글자만 그린다). */
export interface StepScheduleView {
  stepId: string;
  stepOrder: number;
  offsetDays: number;
  runAt: string;
  sendDate: string;
  label: string;
  timingText: string;
  state: 'queued' | 'today_on' | 'today_wait' | 'checking' | 'done_today' | 'past' | 'future';
  stateText: string;
}
/** ★ 2026-12-01 C170 A — 여정 일정(서버 journeyScheduleView 그대로). blocked = 다 지남 문구(만들기 · 켜기 잠금). */
export interface JourneyScheduleView {
  kind: 'date_anchor' | 'one_shot';
  anchorDate?: string | null;
  anchorLabel?: string | null;
  steps?: StepScheduleView[];
  scheduledAt?: string | null;
  scheduledLabel?: string | null;
  nextAt: string | null;
  nextText: string | null;
  stateText: string | null;
  blocked: string | null;
}

/** ★ V.3 §18 — 붙인 여정이 받는 고객(앞 여정의 끝난 결과). */
export type AfterOutcome = 'goal_met' | 'completed' | 'any';

export type PauseFixAction = 'plan_upgrade' | 'charge' | 'edit_callback' | 'edit_anchor' | 'edit_step' | 'edit_options' | 'resume' | 'contact';
export interface PauseReasonView { kind: string; text: string; fix: { action: PauseFixAction; label: string; stepOrder?: number } | null }   // ★ C103 R56 stepOrder = 고칠 칸(서버 pauseReasonView)
export interface JourneyHealth { tone: 'blocked' | 'fix' | 'quiet' | 'good' | 'paused' | 'draft' | 'ended'; text: string; fix: AttachFix | null }
export interface MapOverlap { a: string; b: string; concurrentActive: number; text: string; fix: AttachFix | null }
export interface MapSummary { activeJourneys: number; inProgressCustomers: number; fixCount: number; operationCredits30d: number | null }

export interface MapLine {
  id: string;
  /** ★ V.3 §18 — contract = 목표 → 다음 시작 사건(계약) · attach = 담당자가 붙인 선(앞 여정을 마치면). */
  kind: 'contract' | 'attach';
  fromJourneyId: string;
  toJourneyId: string | null;
  fromTrigger: string;
  toTrigger: string;
  toLabel: string;
  state: LineState;
  tier: LineTier;
  reason: string;
  goalMet: number;
  handedOver: number | null;
  handedOver7d: number | null;
  /** 받는 여정의 같은 창 전체 진입(분모) · 받는 여정 없음 = null. */
  receiverEntered: number | null;
  windowDays: number;
  fix: AttachFix | null;
}

export interface LifecycleMapData {
  generatedAt: string;
  judgedAt: string | null;
  lanes: Array<{ key: JourneyLane; label: string; band: 'flow' | 'moment' | 'standing' }>;
  journeys: MapJourney[];
  lines: MapLine[];
  ghosts: Array<{ lane: JourneyLane; triggerEvent: string; label: string; available: boolean; reason: string; unlock?: 'grade_order'; createMode: CreateMode }>;   // ★ C142 unlock
  overlaps: MapOverlap[];
  lockedTriggers: Array<{ triggerEvent: string; label: string; reason: string; unlock?: 'grade_order' }>;   // ★ C142 unlock
  /** 크레딧 단가(서버 단가표) · 운영 = 보낸 날 하루 1번(계보당). */
  costs: { generate: number; activate: number; operation: number };
  /** ★ V.3 §10-2 — 머리 요약 한 줄(서버 셈). */
  summary: MapSummary;
}

/** ★ V.3 §18 — 선 문구 한 곳(계약 선 = 「구매하면 → ○○ 여정」 · 붙인 선 = 「마치면 → 여정 이름」). */
export const lineTargetText = (ln: Pick<MapLine, 'kind' | 'toLabel'>): string => (ln.kind === 'attach' ? ln.toLabel : `${ln.toLabel} 여정`);
export const lineLeadText = (ln: Pick<MapLine, 'kind'>): string => (ln.kind === 'attach' ? '마치면' : '구매하면');
export const lineFinishLabel = (ln: Pick<MapLine, 'kind'>): string => (ln.kind === 'attach' ? '마친 고객' : '구매 확인');
/**
 * ★ V.3 §18(Codex 적대 B 1R) — 붙이기 · 떼기 주소의 실패 문장. DB 준비 전(503 DB_MIGRATION_PENDING)은 서버 원문(테이블 · 제약 이름)을 보이지 않고 고객 말로.
 *   그 밖(409 막음 등)은 서버가 지은 고객 문장 그대로.
 */
export function journeyApiErrorText(d: { code?: string; error?: string } | null | undefined, fallback: string): string {
  if (d?.code === 'DB_MIGRATION_PENDING') return '준비 중이라 아직 할 수 없어요. 잠시 뒤 다시 시도해 주세요.';
  return d?.error || fallback;
}

/** 「언제」 한 마디 — 시작 사건 이름 + 「때」 · 붙인 여정(「「앞 여정」 마친 뒤」)은 그대로. */
export const triggerWhen = (label: string, triggerEvent: string | null | undefined): string => (triggerEvent === 'journey.after' ? label : `${label} 때`);

/** 선 색 · 모양(시각 3종 · 선 모양이 2차 단서 = 색만으로 가르지 않는다). SVG 속성값. */
// ★ 2026-10-09 고객 관계 지도 — 밝은 판 기준으로 다시 맞춤. 옛 "비어 있음" = 흰색 35%라 흰 판에서 선이 보이지 않았다(칩만 떠 보인 원인).
//   이어짐 = 짙은 회색 실선(보라 일색 = "AI 티" · 1006 Harold) · 최근 7일 이어받음이 있으면 보라 흐름 점이 지난다(journey-map.css).
export const LINE_STYLE: Record<LineTier, { stroke: string; dash?: string; label: string }> = {
  solid: { stroke: '#334155', label: '이어짐' },
  warn: { stroke: '#f59e0b', dash: '6 4', label: '손봐야 함' },
  empty: { stroke: '#94a3b8', dash: '3 5', label: '비어 있음' },
};
/** 구매 확인 출구(눈금 · 레일 · ◆) 색 = 목표(emerald). */
export const EXIT_STROKE = '#10b981';

/** 선 위 짧은 이름(사유 전문은 서버 reason · 누르면 보인다). */
export const LINE_SHORT: Record<LineState, string> = {
  connected: '이어짐',
  leak: '자동 종료 꺼짐',
  no_receiver: '받는 여정 없음',
  receiver_draft: '받는 여정 초안',
  receiver_off: '받는 여정 멈춤',
  receiver_locked: '연동이 필요해요',
  reentry_off: '다시 받기 막힘',
  sender_off: '보내는 여정 꺼짐',
  dormant_mismatch: '휴면 기준일 다름',
};

/** 칸 종류 → 모양 · 색(Tailwind 완성 리터럴 · 조립 금지). */
export const CHIP_STYLE: Record<string, { box: string; label: string }> = {
  message: { box: 'bg-violet-50 border border-violet-300 text-violet-900', label: '문자' },
  wait: { box: 'bg-slate-100 border border-dashed border-slate-500/50 text-slate-700', label: '대기' },
  condition: { box: 'bg-cyan-50 border border-cyan-300 text-cyan-900', label: '조건' },
  end: { box: 'bg-white border border-slate-300 text-slate-600', label: '끝' },
  unknown: { box: 'bg-rose-50 border border-rose-300 text-rose-900', label: '알 수 없는 칸' },
};

export const STATUS_META: Record<string, { label: string; dot: string; rank: number }> = {
  active: { label: '켜짐', dot: 'bg-emerald-400', rank: 0 },
  // ★ V.3 §10-2 — 멈춤 점은 회색(호박 = 손볼 곳 전용 · 1009 설계서 :37).
  paused: { label: '멈춤', dot: 'bg-slate-400', rank: 1 },
  draft: { label: '초안', dot: 'bg-white ring-1 ring-slate-400', rank: 2 },
  ended: { label: '끝남', dot: 'bg-slate-300', rank: 3 },
};

/** 레인 안 정렬 — 켜짐 → 멈춤 → 초안 → 끝남(디자이너 최종 검증 · 방대해져도 읽히게). */
export function sortForLane(list: MapJourney[]): MapJourney[] {
  return [...list].sort((a, b) => (STATUS_META[a.status]?.rank ?? 9) - (STATUS_META[b.status]?.rank ?? 9));
}

/** 숫자 0 은 "아직 없음"으로(0 은 안전의 증거가 아니다 · 켠 날부터 센다). null = 측정 전. */
export function countText(n: number | null | undefined, zero = '아직 없음'): string {
  if (n === null || n === undefined) return '측정 전';
  return n === 0 ? zero : n.toLocaleString('ko-KR');
}

// ★ 2026-09-30 여정 V2 2차 — 문장으로 만들기 · 이어붙이기 점검 · 모두 켜기(서버 응답 그대로)

// ★ V.3 §10-3 — 재진입이 그 자리 수정이 되어 「일시정지하고 다시 받기」는 없어졌다 · 겹침 해소 2종(첫 구매 빼기 · 돌아온 고객은 환영만)이 더해졌다.
export type AttachFixAction = 'goal_exit_on' | 'allow_reentry_on' | 'activate' | 'create' | 'exclude_first_purchase' | 'exclude_dormant_return';
/** ★ 2026-09-30 V2 3차 — 만드는 길(서버가 정함): 1클릭 프리셋 / 상품 고르기 창. */
export type CreateMode = 'preset' | 'product';
export interface AttachFix { action: AttachFixAction; label: string; journeyId?: string; triggerEvent?: string; activeCount?: number; createMode?: CreateMode }
export interface AttachCheckRow {
  id: string;
  journeyId: string;
  kind: 'outgoing' | 'incoming' | 'overlap' | 'duplicate' | 'suggest_sender';
  tier: LineTier;
  text: string;
  reason: string;
  fix: AttachFix | null;
  /** ★ 2026-11-17 C142 — 앞 여정의 시작 사건이 잠겼고 화면에서 풀 수 있으면(등급 순서) */
  unlock?: 'grade_order';
}

export interface InterviewPlan { key: string; triggerEvent: string; title: string; objective: string; sentence?: string }
export interface InterviewOption { value: string; label: string; desc?: string; disabled?: boolean; reason?: string }
export interface InterviewQuestion {
  id: string;
  planKey: string;
  kind: 'choice' | 'text' | 'date';
  label: string;
  help?: string;
  options?: InterviewOption[];
  recommended?: string;
  recommendedByTrigger?: Record<string, string>;
  hideForTriggers?: string[];
  required: boolean;
  placeholder?: string;
  maxLength?: number;
}
export interface InterviewPrepared {
  plans: InterviewPlan[];
  questions: InterviewQuestion[];
  callback: { defaultPhone: string | null; options: Array<{ phone: string; description: string | null }> };
  costPerJourney: number;
  /** ★ 2026-10-23 한 줄 반복 발송 점검(날짜 말 · 혜택) — 질문 위에 보인다 · 막지 않는다. */
  notes?: string[];
}

export type BatchResultCode = 'NOT_FOUND' | 'DB_MIGRATION_PENDING' | 'PRETEST_REQUIRED' | 'INSUFFICIENT_CREDIT' | 'ACTIVATE_FAILED' | 'CALLBACK_CONFIRM_REQUIRED' | 'NOT_ALLOWED' | 'RESUME_TIMING_REQUIRED';
export interface BatchActivationItem {
  journeyId: string;
  name: string;
  /** ★ V.3 §5-1 — charged = 이번에 낸 처음 켜기 크레딧(계보당 1번 · 새 판 초안 · 다시 켜기 = 0). */
  result: { ok: true; firstActivation: boolean; charged: number; dispatchPending?: boolean } | { ok: false; code: BatchResultCode; message: string; callbackUnregisteredCount?: number; /** ★ C189 RESUME_TIMING_REQUIRED = 켜지 않음 · 고를 셈 */ resumeChoice?: ResumeChoiceView };
  /** ★ C189 — 켠 여정의 다시 켜기 보정 결과(본판 + 옛 판 · 서버 resumeAnswer) */
  resume?: ResumeAnswerView;
}
