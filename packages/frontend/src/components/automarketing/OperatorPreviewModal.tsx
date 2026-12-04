// 자동 마케팅 한 줄 창 (★ 2026-10-05 승인 창 · ★ 2026-10-24 한 창 · 두 상태 · 설계서 docs/2026-10-24-automarketing-oneline-design.md §2)
//   상태 A 「여쭤볼 것」 = 한 줄에서 정하지 못한 것만(서버 질문표 · 닫힌 목록) · 답하기 전 0크레딧 · [이대로 첫 문안 보기 · 5].
//   상태 B 「승인」 = 결과 문장(언제) → 누구에게 → 문안 → 얼마나 · 멈추는 법. 0크레딧 칸(주기 · 시각 · 번호 · 기준 숫자 · 직접 쓴 문안)은
//     바꾸면 바로 다시 센다(문안 0). 대상 칸 · 혜택이 바뀌어 문안이 묵으면 시작 잠금 + [이 대상으로 다시 만들기 · 5].
//   돈 = 바닥 한 곳(시작 200 · 잔액 a → b · 회차 발송 크레딧) — 뒤에 뜨던 크레딧 확인 창 없음. 금액 = 서버 값(화면 상수 0).
//   창 = JourneyModalShell · 배경 · Esc 닫힘 0(disableDismiss) · 닫기 = X 만 · 휴대폰 = 아래 시트. 모델명 0 · native dialog 0.
import { useSendPolicy, hh, type SendPolicy } from '../../utils/send-policy';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Loader2, Sparkles, X, Users, Info, AlertTriangle, PenLine, Check, CalendarClock, Phone } from 'lucide-react';
import JourneyModalShell from '../journey/JourneyModalShell';
import { MK_BTN_PAY, MK_BTN_OUTLINE, MK_BTN_GHOST, MK_BTN_SOFT_AI, MK_BTN_PRIMARY } from '../../utils/make-ui';
import { calculateSmsBytes } from '../../utils/formatDate';
import ZoneSegmented from '../zone/ZoneSegmented';
import ZoneQuestion, { type ZoneQuestionModel } from '../zone/ZoneQuestion';
import { useCreditBalance } from '../../hooks/useCreditBalance';
import { ProposalJson, won, type OperatorFinalCopyView } from './types';
import GradeOrderUnlockButton from '../journey/GradeOrderUnlockButton';   // ★ 2026-11-17 C142 등급 순서 잠금 풀기
import { CopyReviewBox, postCopyReview } from '../check/CopyReview';   // ★ 2026-12-04 C177 기능3 문안 검수
import type { AiLineChannel } from '../../utils/ai-line';

export interface AudienceConditionView {
  term: string; field: string; label: string; operator: string; value: any;
  fillCount?: number; samples?: string[]; source: 'ai' | 'user';
}
export interface AudienceFieldOptionView {
  field: string; label: string; kind: 'standard' | 'custom'; dataType: 'string' | 'number' | 'date';
  fillCount: number; samples: string[]; disabled?: boolean;
}
/** ★ 2026-11-20 P3 — 칸 고르기는 칸만 보낸다(operator · value 없음 = 서버가 그 말의 기준으로 채움 · 규칙 = 서버 audience-condition 한 곳) */
export interface ConditionInput { term: string; field: string; operator?: string; value?: any }

/** 서버 미리보기 · 승인 창 응답(automarketing-preview.ts PreviewOutcome · ApprovalPreview) */
export interface OperatorPreviewData {
  kind: 'proposal' | 'baseline' | 'zero' | 'needs_choice' | 'blocked' | 'questions';
  previewId?: string | null;
  /** 서버 보관본 판 번호 — 편집 · 시작 · 승인 때 그대로 돌려보낸다 */
  revision?: number;
  proposal: ProposalJson | null;
  reason: string | null;
  ready: boolean;
  /** ★ 1024 문안 안마다 나가는 글(서버 · 혜택 · (광고) · 080) — AI 원문 대신 이것을 보여 준다 */
  finalCopies?: Array<OperatorFinalCopyView | null> | null;
  /** ★ 1024 여쭤볼 것(상태 A) */
  questions: ZoneQuestionModel[];
  /** ★ 1024 옮기고 알린 것(시각 · 읽은 혜택 · 문안에서 뺀 날짜 말) */
  notes: string[];
  blockCode: string | null;
  /** ★ 2026-11-17 C142 — 막힘을 화면에서 풀 수 있는 할 일(등급 순서) · 막힌 축(정한 뒤 이 축으로 다시 센다) */
  blockUnlock?: 'grade_order' | null;
  blockAxis?: string | null;
  /** ★ C142 — 담당자가 직접 고른 반복(매일 · 매주 + 같은 대상) 경고 줄 */
  repeatNotice?: string | null;
  copyStale: boolean;
  sendVia: { callback: string | null; adminPhone: string | null };
  costs: { start: number; copy: number; send: number };
  audience: {
    mode: 'axis' | 'filters' | 'none';
    label: string | null;
    description: string | null;
    conditions: AudienceConditionView[];
    unresolved: Array<{ term: string; operator?: string; value?: any }>;
    options: AudienceFieldOptionView[];
    /** ★ 2026-11-20 P3 말 → 그 말의 기준과 맞지 않아 잠긴 칸 · 사유(서버 판정 그대로) */
    pickLocks?: Record<string, Array<{ field: string; reason: string }>>;
    mapped: boolean;
    suggestKey: string | null;
  };
  count: number | null;
  forecast: Array<{ date: string; count: number }> | null;
  window: { startAt: string; until: string; rounds: string[]; schedule: string; scheduleTime: string };
  copy: { mode: 'ai' | 'fixed'; subject: string; body: string; benefit: string | null; variables: string[] };
  /** ★ 2026-11-02 승인 기간 회차 = 예산만(회사 자동 상한은 걸지 않는다 · 서버 operatorCapPolicy) */
  limits: { budgetMonthly: number | null; budgetDaily: number | null; unitCost: number; unitCostByType?: Record<'SMS' | 'LMS' | 'MMS', number>; channel: string };
  appliedSegment: { key: string; label: string } | null;
  segment: { key: string | null; params: Record<string, number> | null };
  /** 다음 승인 창 전용 */
  lastWindow?: { since: string; sentRounds: number; people: number; emptyDays: number; held: number } | null;
  needsContract?: boolean;
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const SCHEDULE_ONCE: Record<string, string> = { weekly: '매주 1회', monthly: '매월 1회', yearly: '매년 1회' };
// ★ 2026-11-20 R1 — 서버 기준 문구 표(customer-filter FILTER_OPERATOR_TEXT)와 같은 키 · 같은 글(계약 시험이 대조)
const OP_TEXT: Record<string, string> = { gte: '이상', lte: '이하', eq: '', contains: '포함', days_within: '일 안', days_passed: '일 이상 지남', date_gte: '이후', date_lte: '이전', in: '중 하나', between: '사이', birth_month: '월' };
const SUGGEST_LABEL: Record<string, string> = { went_quiet: '발길이 끊긴 고객', grade_up: '등급이 오른 고객' };
/** 발송 가능 시각 = 서버 발송 창(30분 간격 · 끝 시각 전까지 · 서버가 다시 검증한다 · ★ 2026-10-25 원장 #40 옛: 08:00~20:30 숫자) */
function timeChoices(p: SendPolicy | null): string[] {
  if (!p) return [];
  return Array.from({ length: Math.max(0, (p.endHour - p.startHour) * 2) }, (_, i) => `${hh(p.startHour + Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`);
}

function kstParts(iso: string) {
  const d = new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000);
  return { m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: WEEK[d.getUTCDay()], dow: d.getUTCDay() };
}
function dayLabel(iso: string) { const p = kstParts(iso); return `${p.m}월 ${p.d}일(${p.w})`; }
function timeLabel(hhmm: string) {
  const [h, m] = String(hhmm || '09:00').split(':').map((v) => parseInt(v, 10) || 0);
  const ampm = h < 12 ? '오전' : '오후';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}시${m ? ` ${m}분` : ''}`;
}
function fmt(v: any) { return typeof v === 'number' ? v.toLocaleString('ko-KR') : Array.isArray(v) ? v.join(' · ') : String(v ?? ''); }
function phoneLabel(d: string | null) {
  const v = String(d || '').replace(/\D/g, '');
  if (v.length === 11) return `${v.slice(0, 3)}-${v.slice(3, 7)}-${v.slice(7)}`;
  if (v.length === 10) return v.startsWith('02') ? `${v.slice(0, 2)}-${v.slice(2, 6)}-${v.slice(6)}` : `${v.slice(0, 3)}-${v.slice(3, 6)}-${v.slice(6)}`;
  if (v.length === 9 && v.startsWith('02')) return `${v.slice(0, 2)}-${v.slice(2, 5)}-${v.slice(5)}`;
  return v;
}
/** 「매주 월요일 오전 9시」 — 결과 문장의 언제 */
function whenLabel(w: OperatorPreviewData['window']) {
  const p = kstParts(w.startAt);
  if (w.schedule === 'daily') return `매일 ${timeLabel(w.scheduleTime)}`;
  if (w.schedule === 'weekly') return `매주 ${p.w}요일 ${timeLabel(w.scheduleTime)}`;
  if (w.schedule === 'monthly') return `매월 ${p.d}일 ${timeLabel(w.scheduleTime)}`;
  return `매년 ${p.m}월 ${p.d}일 ${timeLabel(w.scheduleTime)}`;
}

export default function OperatorPreviewModal({
  open, mode, loading, busy, busyText, objective, data, starting, startUnknown,
  onClose, onEdit, onStart, onCheckStart, onAnswers, onRegenerate, onConditions, onAxis, onCopyMode, onFixedCopy, onBenefit,
  onSchedule, onSendVia, onBlockAction, onCharge,
}: {
  open: boolean;
  /** new = 처음 시작(200) · renewal = 실행 중의 다음 승인 · 조건 확인(0) */
  mode: 'new' | 'renewal';
  loading: boolean;
  /** 서버가 다시 계산하는 중 */
  busy: boolean;
  busyText?: string;
  objective: string;
  data: OperatorPreviewData | null;
  starting: boolean;
  /** 시작 응답을 못 받았다 — 새로 시작하지 않고 [시작됐는지 확인하기]만 */
  startUnknown?: boolean;
  onClose: () => void;
  onEdit: () => void;
  /** 지금 보고 있는 문안 안 번호(첫 회차가 이 안을 보낸다) */
  onStart: (variantIndex: number | null) => void;
  onCheckStart: () => void;
  onAnswers: (answers: Record<string, string>) => void;
  onRegenerate: () => void;
  onConditions: (conditions: ConditionInput[]) => void;
  onAxis: (segmentKey: string) => void;
  onCopyMode: (mode: 'ai' | 'fixed') => void;
  onFixedCopy: (subject: string, body: string) => void;
  onBenefit: (benefit: string) => void;
  onSchedule: (patch: { schedule?: string; schedule_day_of_week?: number; schedule_day_of_month?: number; schedule_time?: string }) => void;
  onSendVia: (patch: { callback_number?: string; admin_phone?: string }) => void;
  onBlockAction: (code: string) => void;
  onCharge: () => void;
}) {
  const sendPolicy = useSendPolicy();
  const TIME_CHOICES = timeChoices(sendPolicy);
  const messages = data?.proposal?.messages || [];
  const recommendedIdx = useMemo(() => {
    const rec = data?.proposal?.recommendation;
    const i = rec ? messages.findIndex((m) => m.variantId === rec) : -1;
    return i >= 0 ? i : 0;
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tab, setTab] = useState('0');
  const [pickFor, setPickFor] = useState<string | null>(null);     // 칸을 고르는 말(term)
  const [pickField, setPickField] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({}); // 칸 조건 기준 숫자 초안
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [benefitDraft, setBenefitDraft] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [none, setNone] = useState<Record<string, boolean>>({});
  const [whenOpen, setWhenOpen] = useState(false);
  const [whenDraft, setWhenDraft] = useState<{ schedule: string; dow: number; dom: number; time: string }>({ schedule: 'monthly', dow: 1, dom: 1, time: '09:00' });
  const [viaOpen, setViaOpen] = useState(false);
  const [viaDraft, setViaDraft] = useState<{ callback: string; admin: string }>({ callback: '', admin: '' });
  const balance = useCreditBalance(open && mode === 'new', data?.revision);
  useEffect(() => { setTab(String(recommendedIdx)); }, [recommendedIdx]);
  useEffect(() => {
    setSubject(data?.copy.subject || '');
    setBody(data?.copy.body || '');
    setValues({});
    setBenefitDraft(null);
    setPickFor(data?.kind === 'needs_choice' ? (data.audience.unresolved[0]?.term ?? null) : null);
    setPickField(null);
    setWhenOpen(false);
    setViaOpen(false);
    // 상태 A 글 칸 = 서버가 채워 둔 사람 글(한 줄의 조각)에서 시작
    setAnswers(Object.fromEntries((data?.questions || []).filter((q) => q.kind !== 'choice' && q.recommended).map((q) => [q.id, String(q.recommended)])));
    setNone({});
  }, [data]);
  if (!open) return null;

  const d = data;
  const startCost = d?.costs.start ?? 0;
  const copyCost = d?.costs.copy ?? 0;
  const daily = d?.window.schedule === 'daily';
  const channel = (d?.proposal?.channel?.recommended || d?.limits.channel || 'LMS').toUpperCase();
  const longType = channel === 'LMS' || channel === 'MMS';
  const sel = messages[Number(tab)] || messages[0];
  const selFinal = data?.finalCopies?.[Number(tab)] || null;
  // ★ 2026-12-04 C177(R122) 고른 안의 본문 = 화면에 그리는 안과 같은 고르기(나가는 글 · 없으면 AI 원문) · 검수도 이 글 · 이 종류로
  const selBody = selFinal ? selFinal.body : (sel?.body || sel?.message || '');
  const selChannel = selFinal ? selFinal.msgType : channel;
  const reviewable = (c: string) => ['SMS', 'LMS', 'MMS'].includes(c);
  const conds = d?.audience.conditions || [];
  const rounds = daily ? 7 : 1;
  const expectedPeople = d?.forecast ? d.forecast.reduce((s, x) => s + x.count, 0) : (d?.count ?? 0) * rounds;
  // ★ 2026-11-18 C143(Codex 구현 1R #1) — 고른 안이 나가는 유형(LMS 로 올린 SMS 안 포함)의 단가로 센다 · 서버 값이 없으면 채널 단가
  const expectedCost = Math.round(expectedPeople * ((selFinal && d?.limits.unitCostByType?.[selFinal.msgType]) || d?.limits.unitCost || 0));
  const asking = d?.kind === 'questions' && d.questions.length > 0;
  const title = mode === 'renewal'
    ? (d?.needsContract ? '조건 확인' : daily ? '다음 주 승인' : '다음 회차 승인')
    : asking ? '여쭤볼 것이 있어요' : (daily ? '첫 주 승인' : '다음 회차 승인');

  // 칸 조건 바꾸기 — 지금 조건(기준 초안 반영) + 바꾼 것
  const currentConditions = (): ConditionInput[] => conds.map((c) => ({
    term: c.term, field: c.field, operator: c.operator,
    // 입력 글자 그대로 — 숫자 해석 · 검증은 서버가 한다
    value: values[c.term] != null && values[c.term] !== '' ? values[c.term] : c.value,
  }));
  const applyPick = () => {
    if (!d || !pickFor || !pickField) return;
    const opt = d.audience.options.find((o) => o.field === pickField);
    if (!opt) return;
    // ★ 2026-11-20 P3 — 칸만 보낸다(기준 · 값 = 서버가 그 말의 기준으로 채움 · 옛 화면 규칙 「숫자 gte · 글자 eq」 삭제 = 날짜 칸 400 막다른 길의 한 벌)
    onConditions([...currentConditions().filter((c) => c.term !== pickFor), { term: pickFor, field: opt.field }]);
  };
  const thresholdDirty = Object.keys(values).length > 0;
  const fixedDirty = d?.copy.mode === 'fixed' && (subject !== (d?.copy.subject || '') || body !== (d?.copy.body || ''));
  const canStart = !!d && d.ready && !busy && !starting && !thresholdDirty && !fixedDirty && benefitDraft == null && !whenOpen && !viaOpen;
  const needsCopy = !!d && d.copy.mode === 'ai' && d.kind === 'proposal' && !d.ready && (d.copyStale || !d.proposal);

  // 상태 A — 모든 질문에 답했는가(글 칸 = 글이 있거나 「없이」 · 고르기 = 고름)
  const answeredOf = (q: ZoneQuestionModel) => (q.kind === 'choice' ? !!answers[q.id] : !!none[q.id] || !!String(answers[q.id] || '').trim());
  const unanswered = (d?.questions || []).filter((q) => !answeredOf(q)).length;
  const submitAnswers = () => {
    if (!d) return;
    const out: Record<string, string> = {};
    for (const q of d.questions) out[q.id] = none[q.id] ? '' : String(answers[q.id] || '').trim();
    onAnswers(out);
  };

  // 결과 문장에 읽은 것 한 줄(상태 A 위)
  const readLine = d ? [whenLabel(d.window), d.copy.benefit ? `혜택 ${d.copy.benefit}` : null].filter(Boolean).join(' · ') : '';
  const insufficient = !!balance && balance.enabled && balance.total < startCost;
  const openWhen = () => {
    if (!d) return;
    const p = kstParts(d.window.startAt);
    setWhenDraft({ schedule: d.window.schedule === 'yearly' ? 'monthly' : d.window.schedule, dow: p.dow, dom: p.d, time: d.window.scheduleTime || '09:00' });
    setWhenOpen(true);
  };
  const applyWhen = () => {
    setWhenOpen(false);
    onSchedule({
      schedule: whenDraft.schedule,
      schedule_time: whenDraft.time,
      ...(whenDraft.schedule === 'weekly' ? { schedule_day_of_week: whenDraft.dow } : {}),
      ...(whenDraft.schedule === 'monthly' ? { schedule_day_of_month: whenDraft.dom } : {}),
    });
  };
  const applyVia = () => {
    setViaOpen(false);
    const patch: { callback_number?: string; admin_phone?: string } = {};
    if (viaDraft.callback.replace(/\D/g, '') !== String(d?.sendVia.callback || '')) patch.callback_number = viaDraft.callback;
    if (viaDraft.admin.replace(/\D/g, '') !== String(d?.sendVia.adminPhone || '')) patch.admin_phone = viaDraft.admin;
    if (Object.keys(patch).length > 0) onSendVia(patch);
  };

  return (
    <JourneyModalShell open={open} onClose={onClose} labelledBy="am-preview-title" panelClassName="w-full max-w-2xl" zIndexClassName="z-[1200]" disableDismiss>
      <div className="flex items-start gap-3 px-5 pt-5 pb-4 border-b border-slate-200 shrink-0">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-700 text-white flex items-center justify-center shrink-0">
          <Sparkles className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div id="am-preview-title" className="text-[15px] font-bold text-slate-900">{title}</div>
          <p className="text-[12.5px] text-slate-500 mt-0.5 line-clamp-2 break-words">{objective}</p>
        </div>
        <button type="button" onClick={onClose} disabled={starting} aria-label="닫기" className="h-10 w-10 md:h-8 md:w-8 rounded-lg hover:bg-slate-100 shrink-0 disabled:opacity-40 flex items-center justify-center">
          <X className="w-4 h-4 text-slate-500" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 relative">
        {busy && d && (
          <div className="absolute inset-0 z-10 bg-white/80 flex items-center justify-center" aria-live="polite">
            <div className="flex items-center gap-2 text-[13px] text-slate-700"><Loader2 className="w-4 h-4 animate-spin text-indigo-600" />{busyText || '다시 세는 중이에요'}</div>
          </div>
        )}
        {loading || !d ? (
          <div className="py-12 flex flex-col items-center text-center gap-3" aria-live="polite">
            <Loader2 className="w-7 h-7 text-indigo-600 animate-spin" />
            <div className="text-[14px] font-semibold text-slate-800">{mode === 'renewal' ? '지난 기간과 다음 회차를 확인하고 있어요' : '한 줄을 읽고 대상 고객을 세고 있어요'}</div>
            {mode === 'new' && (
              <>
                <div className="text-[12.5px] text-slate-500">아직 자동 마케팅은 시작되지 않았어요. 보고 나서 시작할지 정하시면 됩니다.</div>
                <div className="text-[12px] text-slate-500 max-w-sm">모자란 것이 있으면 먼저 여쭤봐요. 문안을 만들 때만 제안 받기 크레딧이 차감돼요.</div>
              </>
            )}
          </div>
        ) : asking ? (
          // ── 상태 A 「여쭤볼 것」 ──
          <div className="space-y-4">
            <div className="rounded-xl bg-indigo-50 border border-indigo-100 px-4 py-3">
              <p className="text-[12px] text-indigo-800">한 줄에서 읽은 것</p>
              <p className="text-[14px] font-semibold text-indigo-950 mt-0.5">{readLine}</p>
            </div>
            {d.notes.map((n) => <Note key={n}>{n}</Note>)}
            <div className="space-y-4">
              {d.questions.map((q) => (
                <div key={q.id} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <ZoneQuestion
                    q={q}
                    value={answers[q.id] || ''}
                    onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))}
                    renderUnlock={(u) => (u === 'grade_order' ? <GradeOrderUnlockButton onClick={() => onBlockAction('GRADE_ORDER')} /> : null)}
                    none={q.noneLabel ? { on: !!none[q.id], toggle: (on) => setNone((x) => ({ ...x, [q.id]: on })) } : undefined}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          // ── 상태 B 「승인」 ──
          <div className="space-y-5">
            {d.kind !== 'blocked' && (
              <div className="rounded-xl bg-indigo-50 border border-indigo-100 px-4 py-3">
                {daily ? (
                  <p className="text-[15px] leading-relaxed text-indigo-950">지금 승인하시면 <b>{dayLabel(d.window.startAt)}부터 {dayLabel(d.window.until)}까지 7일 동안</b> 매일 <b>{timeLabel(d.window.scheduleTime)}</b>에 이렇게 나갑니다.</p>
                ) : (
                  <>
                    <p className="text-[15px] leading-relaxed text-indigo-950">지금 승인하시면 <b>{dayLabel(d.window.startAt)} {timeLabel(d.window.scheduleTime)}</b>에 이렇게 나갑니다.</p>
                    <p className="text-[12px] text-indigo-800 mt-1">{SCHEDULE_ONCE[d.window.schedule] || '1회'}라 이 승인은 다음 회차 1회분이고, 그다음 회차 전에 다시 여쭤요.</p>
                  </>
                )}
                {mode === 'new' && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-indigo-900">
                    <CalendarClock className="w-4 h-4" />
                    <span>{whenLabel(d.window)}</span>
                    <button type="button" className={MK_BTN_SOFT_AI} onClick={openWhen} disabled={busy}>바꾸기</button>
                  </div>
                )}
                {whenOpen && (
                  <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-white border border-indigo-100 p-3">
                    <label className="text-[12px] text-slate-600 flex flex-col gap-1">주기
                      <select value={whenDraft.schedule} onChange={(e) => setWhenDraft((w) => ({ ...w, schedule: e.target.value }))} className="h-10 md:h-9 px-2 rounded-lg border border-slate-300 text-[13px]">
                        <option value="daily">매일</option><option value="weekly">매주</option><option value="monthly">매월</option>
                      </select>
                    </label>
                    {whenDraft.schedule === 'weekly' && (
                      <label className="text-[12px] text-slate-600 flex flex-col gap-1">요일
                        <select value={whenDraft.dow} onChange={(e) => setWhenDraft((w) => ({ ...w, dow: Number(e.target.value) }))} className="h-10 md:h-9 px-2 rounded-lg border border-slate-300 text-[13px]">
                          {WEEK.map((w, i) => <option key={w} value={i}>{w}요일</option>)}
                        </select>
                      </label>
                    )}
                    {whenDraft.schedule === 'monthly' && (
                      <label className="text-[12px] text-slate-600 flex flex-col gap-1">날짜
                        <select value={whenDraft.dom} onChange={(e) => setWhenDraft((w) => ({ ...w, dom: Number(e.target.value) }))} className="h-10 md:h-9 px-2 rounded-lg border border-slate-300 text-[13px]">
                          {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 31 ? '말일' : `${n}일`}</option>)}
                        </select>
                      </label>
                    )}
                    <label className="text-[12px] text-slate-600 flex flex-col gap-1">시각
                      <select value={whenDraft.time} onChange={(e) => setWhenDraft((w) => ({ ...w, time: e.target.value }))} className="h-10 md:h-9 px-2 rounded-lg border border-slate-300 text-[13px]">
                        {TIME_CHOICES.map((t) => <option key={t} value={t}>{timeLabel(t)}</option>)}
                      </select>
                    </label>
                    <div className="flex gap-2 ml-auto">
                      <button type="button" className={MK_BTN_GHOST} onClick={() => setWhenOpen(false)}>취소</button>
                      <button type="button" className={MK_BTN_OUTLINE} onClick={applyWhen}>적용하고 다시 세기</button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {d.notes.map((n) => <Note key={n}>{n}</Note>)}

            {mode === 'renewal' && d.lastWindow && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-slate-600">
                <span className="font-semibold text-slate-800">지난 기간({dayLabel(d.lastWindow.since)}부터)</span>
                <span>보낸 날 {d.lastWindow.sentRounds}일 · {d.lastWindow.people.toLocaleString()}명</span>
                <span>대상 없는 날 {d.lastWindow.emptyDays}일</span>
                <span>멈춘 회차 {d.lastWindow.held}</span>
              </div>
            )}

            {d.appliedSegment && d.kind !== 'blocked' && (
              <div className="rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-[12.5px] text-indigo-900 leading-relaxed">
                한 줄의 받는 분을 <b className="font-semibold">'{d.appliedSegment.label}'</b> 기준으로 옮겼어요. 매 회차 같은 기준으로 나가요.
              </div>
            )}

            {/* 누구에게 */}
            <section>
              <h3 className="text-[13px] font-bold text-slate-900">누구에게</h3>
              {d.kind === 'blocked' ? (
                <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-4">
                  <div className="flex items-center gap-2 text-[14px] font-bold text-amber-900"><AlertTriangle className="w-4 h-4" />이대로는 시작할 수 없어요</div>
                  <p className="text-[13px] text-amber-900 mt-2 break-words leading-relaxed">{d.reason}</p>
                  <p className="text-[12.5px] text-amber-800 mt-2">대상을 임의로 넓혀서 보내지 않아요.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {d.audience.suggestKey && (
                      <button type="button" className={MK_BTN_OUTLINE} onClick={() => onAxis(d.audience.suggestKey!)}>
                        「{SUGGEST_LABEL[d.audience.suggestKey] || '새로 해당된 고객'}」으로 바꾸기
                      </button>
                    )}
                    {d.blockUnlock === 'grade_order' && <GradeOrderUnlockButton onClick={() => onBlockAction('GRADE_ORDER')} className="h-10 md:h-9 px-3 text-[13px]" />}
                    {d.blockCode === 'OPT080_MISSING' && <button type="button" className={MK_BTN_OUTLINE} onClick={() => onBlockAction('OPT080_MISSING')}>080 번호 등록하기</button>}
                    {d.blockCode === 'CALLBACK_MISSING' && <button type="button" className={MK_BTN_OUTLINE} onClick={() => onBlockAction('CALLBACK_MISSING')}>발신번호 등록 화면 열기</button>}
                  </div>
                  {mode === 'new' && <p className="text-[12px] text-amber-800 mt-3">크레딧은 차감되지 않았어요.</p>}
                </div>
              ) : (
                <div className="mt-2 rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {d.repeatNotice && (
                    <div className="px-4 py-2.5 flex items-start gap-2 bg-amber-50 text-[12.5px] text-amber-900 leading-relaxed">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{d.repeatNotice}</span>
                    </div>
                  )}
                  {d.audience.mode === 'axis' && (
                    <div className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="text-[12px] text-slate-500 w-20 shrink-0">조건</span>
                      <span className="text-[13.5px] font-semibold text-slate-900">{d.audience.label}</span>
                      <span className="text-[12px] text-slate-500 basis-full sm:basis-auto">{d.audience.description}</span>
                    </div>
                  )}
                  {conds.map((c) => {
                    const numeric = ['gte', 'lte', 'eq', 'days_within', 'days_passed'].includes(c.operator) && typeof c.value === 'number';   // ★ 2026-11-20 일수 기준도 고쳐 다시 세기
                    return (
                      <div key={c.term} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                        <span className="text-[12px] text-slate-500 w-20 shrink-0">조건에 쓰는 칸</span>
                        <span className="text-[13.5px]"><span className="text-slate-500">「{c.term}」 →</span> <b>{c.label}</b></span>
                        {numeric ? (
                          <span className="inline-flex items-center gap-1 text-[13px]">
                            <input
                              value={values[c.term] ?? fmt(c.value)}
                              onChange={(e) => setValues((v) => ({ ...v, [c.term]: e.target.value }))}
                              inputMode="numeric"
                              className="w-24 h-10 md:h-8 px-2 rounded-lg border border-slate-300 text-right tabular-nums"
                              aria-label={`${c.label} 기준`}
                            />
                            {OP_TEXT[c.operator]}
                          </span>
                        ) : (
                          <span className="text-[13px] text-slate-700">{fmt(c.value)} {OP_TEXT[c.operator] || ''}</span>
                        )}
                        <span className="text-[12px] text-slate-500">값 있는 고객 {(c.fillCount ?? 0).toLocaleString()}명{c.samples && c.samples.length > 0 ? ` · 예: ${c.samples.join(' · ')}` : ''}</span>
                        <button type="button" className={`${MK_BTN_SOFT_AI} sm:ml-auto`} onClick={() => { setPickFor(c.term); setPickField(c.field); }}>다른 칸 고르기</button>
                      </div>
                    );
                  })}
                  {thresholdDirty && (
                    <div className="px-4 py-2.5 flex justify-end">
                      <button type="button" className={MK_BTN_OUTLINE} onClick={() => { onConditions(currentConditions()); }}>기준 적용하고 다시 세기</button>
                    </div>
                  )}
                  {d.kind === 'needs_choice' && d.audience.unresolved.map((u) => (
                    <div key={u.term} className="px-4 py-3 bg-amber-50/60">
                      <div className="text-[13px] font-semibold text-amber-900">「{u.term}」을(를) 어느 칸으로 판단할까요?</div>
                      <p className="text-[12px] text-amber-800 mt-0.5">맞는 칸이 없으면 이 목표로는 시작하지 않아요(대상을 넓혀서 보내지 않아요).</p>
                      {pickFor !== u.term && <button type="button" className={`${MK_BTN_OUTLINE} mt-2`} onClick={() => { setPickFor(u.term); setPickField(null); }}>칸 고르기</button>}
                    </div>
                  ))}
                  {pickFor && d.audience.options.length > 0 && (
                    <div className="px-3 py-3 bg-slate-50">
                      <p className="px-1 pb-2 text-[12px] text-slate-500">「{pickFor}」을(를) 어느 칸으로 판단할까요? 값이 있는 칸만 고를 수 있어요.</p>
                      <div className="space-y-1.5 max-h-64 overflow-y-auto">
                        {d.audience.options.map((o) => {
                          const on = pickField === o.field;
                          // ★ 2026-11-20 P3 — 그 말의 기준과 맞지 않는 칸 = 잠금 + 서버 사유(옛: 고르면 400 「…숫자 기준으로 다시 골라 주세요」 막다른 길)
                          const lock = (d.audience.pickLocks?.[pickFor] || []).find((l) => l.field === o.field)?.reason || null;
                          const off = !!o.disabled || !!lock;
                          return (
                            <button
                              key={o.field}
                              type="button"
                              disabled={off}
                              onClick={() => setPickField(o.field)}
                              className={`w-full text-left flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2.5 ${off ? 'border border-dashed border-slate-300 text-slate-400 cursor-not-allowed' : on ? 'border-2 border-violet-500 bg-white' : 'border border-slate-200 bg-white hover:border-slate-300'}`}
                            >
                              <span className={`w-4 h-4 rounded-full shrink-0 ${on ? 'border-[5px] border-violet-600' : 'border border-slate-300'}`} />
                              <span className="text-[13.5px] font-semibold">{o.label}</span>
                              <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{o.kind === 'custom' ? '회사 전용 칸' : '표준 칸'} · {o.dataType === 'number' ? '숫자' : o.dataType === 'date' ? '날짜' : '글자'}</span>
                              <span className="text-[12px] text-slate-500 sm:ml-auto">{o.disabled ? '값 있는 고객 0명 · 고를 수 없어요' : lock ? lock : `값 있는 고객 ${o.fillCount.toLocaleString()}명${o.samples.length ? ` · 예: ${o.samples.join(' · ')}` : ''}`}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex justify-end gap-2 mt-2">
                        <button type="button" className={MK_BTN_GHOST} onClick={() => { setPickFor(null); setPickField(null); }}>취소</button>
                        <button type="button" className={MK_BTN_OUTLINE} disabled={!pickField} onClick={applyPick}>이 칸으로 정하기</button>
                      </div>
                    </div>
                  )}
                  {(d.kind === 'proposal' || d.kind === 'zero') && (
                    <div className="px-4 py-3">
                      {d.forecast ? (
                        <>
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-[12px] text-slate-500">날짜별 대상</span>
                            <span className="text-[12px] text-slate-600">7일 합계 <b className="text-slate-900">{expectedPeople.toLocaleString()}명</b> · 대상 없는 날 {d.forecast.filter((x) => x.count === 0).length}일</span>
                          </div>
                          <div className="mt-2 grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                            {d.forecast.map((x) => {
                              const p = kstParts(`${x.date}T00:00:00+09:00`);
                              return x.count > 0 ? (
                                <div key={x.date} className="rounded-lg border border-slate-200 px-2 py-2 text-center"><div className="text-[11px] text-slate-500">{p.m}/{p.d} {p.w}</div><div className="text-[16px] font-bold tabular-nums">{x.count}<span className="text-[11px] font-semibold text-slate-500">명</span></div></div>
                              ) : (
                                <div key={x.date} className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 py-2 text-center"><div className="text-[11px] text-slate-500">{p.m}/{p.d} {p.w}</div><div className="text-[13px] font-semibold text-slate-500 leading-[24px]">없음</div></div>
                              );
                            })}
                          </div>
                          <p className="mt-2 text-[12px] text-slate-500">대상 고객이 없는 날은 보내지 않고, 크레딧도 차감되지 않아요.</p>
                        </>
                      ) : (
                        <div className="flex items-center gap-2 text-[13px] text-slate-700">
                          <Users className="w-4 h-4 text-slate-500" />
                          지금 기준 <b className="tabular-nums">{(d.count ?? 0).toLocaleString()}명</b>
                          <span className="text-[12px] text-slate-500">· 회차마다 그때 다시 세요</span>
                        </div>
                      )}
                    </div>
                  )}
                  {d.kind === 'zero' && <div className="px-4 py-3 bg-amber-50 text-[13px] text-amber-900">{d.reason}</div>}
                  {d.kind === 'baseline' && (
                    <div className="px-4 py-3 flex gap-3">
                      <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      <div className="text-[13px] text-slate-700 leading-relaxed">지난번과 달라진 고객을 찾아 보내는 조건이에요. 첫 회차는 비교 기준을 잡고, 다음 회차부터 대상이 잡혀요.</div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 보내는 번호 · 알림 받는 번호(추천으로 정한 값 · 0크레딧) */}
            {mode === 'new' && d.kind !== 'blocked' && (
              <section>
                <h3 className="text-[13px] font-bold text-slate-900">보내는 번호 · 알림 받는 번호</h3>
                <div className="mt-2 rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
                  <span className="inline-flex items-center gap-1.5"><Phone className="w-4 h-4 text-slate-500" />보내는 번호 <b>{d.sendVia.callback ? phoneLabel(d.sendVia.callback) : '기본 발신번호'}</b></span>
                  <span>회차 알림 <b>{d.sendVia.adminPhone ? phoneLabel(d.sendVia.adminPhone) : '없음'}</b></span>
                  {!viaOpen && <button type="button" className={`${MK_BTN_SOFT_AI} sm:ml-auto`} onClick={() => { setViaDraft({ callback: d.sendVia.callback || '', admin: d.sendVia.adminPhone || '' }); setViaOpen(true); }} disabled={busy}>바꾸기</button>}
                </div>
                {viaOpen && (
                  <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 grid sm:grid-cols-2 gap-2">
                    <label className="text-[12px] text-slate-600 flex flex-col gap-1">보내는 번호(등록한 발신번호)
                      <input value={viaDraft.callback} onChange={(e) => setViaDraft((v) => ({ ...v, callback: e.target.value }))} inputMode="tel" className="h-10 md:h-9 px-3 rounded-lg border border-slate-300 text-[13px]" placeholder="비우면 기본 발신번호" />
                    </label>
                    <label className="text-[12px] text-slate-600 flex flex-col gap-1">회차 알림 받을 휴대폰
                      <input value={viaDraft.admin} onChange={(e) => setViaDraft((v) => ({ ...v, admin: e.target.value }))} inputMode="tel" className="h-10 md:h-9 px-3 rounded-lg border border-slate-300 text-[13px]" placeholder="휴대폰 번호" />
                    </label>
                    <div className="sm:col-span-2 flex justify-end gap-2">
                      <button type="button" className={MK_BTN_GHOST} onClick={() => setViaOpen(false)}>취소</button>
                      <button type="button" className={MK_BTN_OUTLINE} onClick={applyVia}>적용</button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* 문안 */}
            {d.kind !== 'blocked' && (
              <section>
                <h3 className="text-[13px] font-bold text-slate-900">문안은 어떻게 쓰시겠어요?</h3>
                <div className="mt-2 grid sm:grid-cols-2 gap-2">
                  <CopyCard on={d.copy.mode === 'ai'} title="AI가 회차마다 새로 써요" onClick={() => d.copy.mode !== 'ai' && onCopyMode('ai')}
                    desc={d.copy.mode === 'ai' || mode === 'renewal'
                      ? '매일 · 매주 · 매달 계절과 그날 특성에 맞게 문안이 달라져요. 적어 주신 혜택만 그대로 실어요.'
                      : `고르면 문안 3안을 만들어 보여 드려요 · ${copyCost}크레딧`} />
                  <CopyCard on={d.copy.mode === 'fixed'} title="직접 쓴 문안 그대로" onClick={() => d.copy.mode !== 'fixed' && onCopyMode('fixed')}
                    desc="우리 브랜드 문안을 넣어 두면 대상만 자동으로 뽑아 매 회차 그 문안으로 보내요." />
                </div>

                {d.copy.mode === 'ai' ? (
                  <>
                    <div className="mt-3 rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                      <span className="text-[12px] text-slate-500 w-20 shrink-0">핵심 혜택</span>
                      {benefitDraft == null ? (
                        <>
                          <span className="text-[13.5px] font-semibold">{d.copy.benefit || '혜택 없음'}</span>
                          <span className="text-[12px] text-slate-500">회차마다 문안에 그대로 들어가요</span>
                          <button type="button" className={`${MK_BTN_SOFT_AI} sm:ml-auto`} onClick={() => setBenefitDraft(d.copy.benefit || '')}>{d.copy.benefit ? '고치기' : '넣기'}</button>
                        </>
                      ) : (
                        <>
                          <input value={benefitDraft} onChange={(e) => setBenefitDraft(e.target.value)} className="flex-1 min-w-[180px] h-10 md:h-9 px-3 rounded-lg border border-slate-300 text-[13.5px]" placeholder="예: 생일 고객 30% 할인 쿠폰" aria-label="핵심 혜택" />
                          <button type="button" className={MK_BTN_GHOST} onClick={() => setBenefitDraft(null)}>취소</button>
                          <button type="button" className={mode === 'new' ? MK_BTN_PAY : MK_BTN_OUTLINE} onClick={() => { onBenefit(benefitDraft); setBenefitDraft(null); }}>
                            {mode === 'new' ? `고치고 다시 만들기 · ${copyCost}크레딧` : '적용'}
                          </button>
                        </>
                      )}
                    </div>
                    {d.copyStale && (
                      <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center gap-2">
                        <p className="text-[13px] text-amber-900 flex-1 min-w-[200px]">받는 분이나 혜택이 바뀌어 아래 문안은 지난 조건으로 만든 거예요. 이대로는 시작할 수 없어요.</p>
                        <button type="button" className={MK_BTN_PAY} onClick={onRegenerate} disabled={busy}>이 대상으로 다시 만들기 · {copyCost}크레딧</button>
                      </div>
                    )}
                    {messages.length > 0 ? (
                      <div className={`mt-3 ${d.copyStale ? 'opacity-50' : ''}`}>
                        <ZoneSegmented
                          ariaLabel="문안 안 고르기"
                          items={messages.map((m, i) => ({ id: String(i), label: `${String.fromCharCode(65 + i)}${m.variantName ? ` · ${m.variantName}` : ''}`, count: i === recommendedIdx ? '추천' : null }))}
                          value={tab}
                          onChange={setTab}
                        />
                        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 max-h-72 overflow-y-auto">
                          {/* ★ 1024 받는 사람이 보는 그대로(서버 나가는 글 · 혜택 · (광고) · 080) — 없으면(옛 서버) AI 원문 */}
                          {(selFinal ? selFinal.sentSubject : longType ? sel?.subject : '') && <div className="text-[13.5px] font-bold text-slate-900 mb-2 break-words">{selFinal ? selFinal.sentSubject : sel?.subject}</div>}
                          <div className="text-[13.5px] text-slate-800 whitespace-pre-wrap break-words leading-relaxed">{selFinal ? selFinal.sent : selBody}</div>
                        </div>
                        {!d.copyStale && reviewable(selChannel) && (
                          <CopyReviewBox className="mt-2" text={selBody} channel={selChannel as AiLineChannel} isAd seed={d.proposal?.compliance} />
                        )}
                        <p className="text-[12px] text-slate-500 mt-2">
                          {mode === 'new' ? `위는 ${dayLabel(d.window.startAt)} 첫 회차 문안이에요. 지금 고른 안으로 첫 회차를 보내고, 다음 회차부터는 그날에 맞게 새로 만들어 스팸 검사를 통과한 안만 보내요.` : '문안은 회차마다 그날에 맞게 새로 만들고, 스팸 검사를 통과한 안만 나가요.'}
                        </p>
                      </div>
                    ) : needsCopy ? (
                      <div className="mt-3 rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center gap-2">
                        <p className="text-[13px] text-slate-700 flex-1 min-w-[200px]">문안을 아직 만들지 않았어요.</p>
                        <button type="button" className={MK_BTN_PAY} onClick={onRegenerate} disabled={busy}>첫 문안 만들기 · {copyCost}크레딧</button>
                      </div>
                    ) : (
                      <p className="mt-3 text-[12.5px] text-slate-500">{d.kind === 'proposal' && d.reason ? d.reason : mode === 'renewal' ? '문안은 회차마다 그날에 맞게 새로 만들어요. 스팸 검사를 통과한 안만 나가요.' : '칸이 정해지면 문안을 만들어 보여 드려요.'}</p>
                    )}
                  </>
                ) : (
                  <div className="mt-3 grid md:grid-cols-[1fr_240px] gap-3">
                    <div className="space-y-2">
                      {longType && <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={40} className="w-full h-10 px-3 rounded-lg border border-slate-300 text-[13.5px] font-semibold" placeholder="제목(LMS)" aria-label="문안 제목" />}
                      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={6} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[13.5px] leading-relaxed" placeholder="보낼 문안을 넣어 주세요. 예: %이름%님, 생일을 축하드려요." aria-label="문안 본문" />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12px] text-slate-500 mr-1">넣을 수 있는 칸</span>
                        {d.copy.variables.slice(0, 12).map((v) => (
                          <button key={v} type="button" onClick={() => setBody((b) => `${b}%${v}%`)} className="h-10 md:h-7 px-2.5 rounded-lg border border-slate-200 bg-white text-[12px] font-semibold hover:border-indigo-300">%{v}%</button>
                        ))}
                        <span className="text-[12px] text-slate-500 ml-auto tabular-nums">{calculateSmsBytes(body).toLocaleString()}바이트 · {channel}</span>
                      </div>
                      {/* ★ C177(구현 1R #1) 직접 쓰는 글 = 종류를 서버가 정한다(창 보관본 문맥 · 90바이트 넘으면 장문 승격 = 나가는 문안 확정 함수)
                          · 열쇠에 창 판 번호(구현 2R #1 · 종류 · 혜택을 고치면 같은 글도 지금 문맥으로 다시 검수) */}
                      {reviewable(channel) && d.previewId && (
                        <CopyReviewBox text={body} channel={null} isAd
                          request={{ key: `${d.previewId}:${d.revision ?? 0}`, run: (b) => postCopyReview('/api/ai/operator/continuous/preview/review', { preview_id: d.previewId, body: b, window: mode }) }} />
                      )}
                      {d.reason && d.kind === 'proposal' && !fixedDirty && <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[12.5px] text-amber-900">{d.reason}</div>}
                      {fixedDirty && (
                        <div className="flex justify-end">
                          <button type="button" className={MK_BTN_OUTLINE} onClick={() => onFixedCopy(subject, body)}><Check className="w-4 h-4" />이 문안으로 확인</button>
                        </div>
                      )}
                      <p className="text-[12px] text-slate-500">스팸 검사는 첫 회차 준비 때 한 번 하고, 같은 문안이면 다시 하지 않아요. 고치면 다시 검사해요.</p>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] text-slate-500 mb-2 flex items-center gap-1"><PenLine className="w-3 h-3" />받는 사람이 보는 모양</div>
                      <div className="rounded-xl bg-white border border-slate-200 px-3 py-2.5 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words">
                        {longType && subject && <b>{subject}{'\n'}</b>}{body || ' '}
                      </div>
                      <p className="mt-2 text-[11.5px] text-slate-500">(광고) 표기와 무료거부 번호는 보낼 때 자동으로 붙어요.</p>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* 얼마나 · 멈추는 법 */}
            {d.kind !== 'blocked' && (
              <section>
                <h3 className="text-[13px] font-bold text-slate-900">얼마나 · 멈추는 법</h3>
                <div className="mt-2 grid grid-cols-2 md:grid-cols-4 gap-2">
                  <Cell label="채널" value={channel} />
                  <Cell label={daily ? '7일 예상 발송비' : '회차 예상 발송비'} value={won(expectedCost)} />
                  <Cell label="월 예산" value={d.limits.budgetMonthly != null ? won(d.limits.budgetMonthly) : '정하지 않음'} />
                  <Cell label="하루 한도" value={d.limits.budgetDaily != null ? won(d.limits.budgetDaily) : '정하지 않음'} />
                </div>
                <ul className="mt-2 space-y-1 text-[12.5px] text-slate-600">
                  <li>· 승인하신 기간의 회차는 대상이 많아도 그대로 보내요. 예산을 넘는 날만 그 회차를 멈추고 다시 여쭤요.{d.limits.budgetMonthly == null && d.limits.budgetDaily == null ? ' 예산은 정하지 않았어요(시작한 뒤 실행 중 [수정]에서 정할 수 있어요).' : ''}</li>
                  <li>· 매 회차 발송 전에 담당자 문자로 그날 문안과 대상 수를 알려 드려요. 예약된 회차는 「승인할 제안」의 회차 카드에서 [자동 발송 정지]로 그 회차만 멈출 수 있어요.</li>
                  <li>· 승인 기간이 끝나기 하루 전에 지난 회차 요약과 함께 다음 승인을 여쭤요. 승인하지 않으면 그 뒤로는 회차마다 승인 대기로 남아요.</li>
                  {mode === 'new' && <li>· 사진 · 리마인드는 시작한 뒤 실행 중 [수정]에서 붙일 수 있어요.</li>}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>

      <div className="border-t border-slate-200 px-5 py-4 shrink-0">
        {d && asking ? (
          <>
            <p className="text-[12px] text-slate-500 mb-3">{unanswered > 0 ? '답하시기 전에는 크레딧이 차감되지 않아요.' : d.copy.mode === 'fixed' ? '직접 쓴 문안이라 크레딧이 차감되지 않아요.' : `답하신 대로 첫 문안을 만들어요 · ${copyCost}크레딧`}</p>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2">
              <button type="button" className={`${MK_BTN_GHOST} !h-10`} onClick={onClose}>닫기</button>
              <button type="button" className={`${d.copy.mode === 'fixed' ? MK_BTN_PRIMARY : MK_BTN_PAY} sm:ml-auto`} onClick={submitAnswers} disabled={unanswered > 0 || busy}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {unanswered > 0 ? `위 ${unanswered}개에 답해 주세요` : d.copy.mode === 'fixed' ? '이대로 대상 보기 · 0크레딧' : `이대로 첫 문안 보기 · ${copyCost}크레딧`}
              </button>
            </div>
          </>
        ) : (
          <>
            {d && d.ready && (
              <div className="text-[12px] text-slate-600 mb-3 space-y-0.5">
                {mode === 'new' ? (
                  <>
                    <p>시작하면 <b className="text-slate-900">{startCost.toLocaleString()}크레딧</b>{balance && balance.enabled ? ` · 잔액 ${balance.total.toLocaleString()} → ${(balance.total - startCost).toLocaleString()}` : ''}</p>
                    <p className="text-slate-500">회차마다 보내기 직전 {d.costs.send.toLocaleString()}크레딧 · 못 보낸 회차는 돌려 드려요 · 모자란 회차는 멈추고 문자로 알려 드려요</p>
                  </>
                ) : (
                  <p>승인에는 크레딧이 차감되지 않아요. 보낸 회차만 발송 크레딧이 차감돼요.</p>
                )}
              </div>
            )}
            {d && d.kind !== 'blocked' && (thresholdDirty || fixedDirty || benefitDraft != null || whenOpen || viaOpen) && (
              <p className="text-[12px] text-amber-800 mb-3">고친 내용을 먼저 적용해 주세요.</p>
            )}
            {startUnknown && <p className="text-[12px] text-amber-800 mb-3">시작 요청의 결과를 받지 못했어요. 새로 시작하지 말고 시작됐는지 먼저 확인해 주세요.</p>}
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2">
              <button type="button" className={`${MK_BTN_GHOST} !h-10`} onClick={onClose} disabled={starting}>닫기</button>
              <div className="sm:ml-auto flex flex-col-reverse sm:flex-row gap-2">
                {mode === 'renewal' && <button type="button" className={`${MK_BTN_OUTLINE} !h-10`} onClick={onEdit} disabled={loading || !d || starting}>세부 설정에서 고치기</button>}
                {d && d.kind !== 'blocked' && (startUnknown ? (
                  <button type="button" className={MK_BTN_PRIMARY} onClick={onCheckStart} disabled={starting}>
                    {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}시작됐는지 확인하기
                  </button>
                ) : mode === 'new' && insufficient && d.ready ? (
                  <button type="button" className={MK_BTN_PAY} onClick={onCharge}>크레딧 충전하기</button>
                ) : (
                  <button type="button" className={mode === 'new' ? MK_BTN_PAY : MK_BTN_PRIMARY} onClick={() => onStart(messages.length > 0 ? Number(tab) : null)} disabled={!canStart}>
                    {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    {mode === 'new' ? (daily ? '이번 주 승인하고 시작' : '승인하고 시작') : (daily ? '다음 주 승인' : '다음 회차 승인')}
                    {mode === 'new' && <span className="font-normal opacity-80 text-[12.5px]">· {startCost.toLocaleString()}크레딧</span>}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </JourneyModalShell>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12.5px] text-slate-700 flex items-start gap-2">
      <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" /><span>{children}</span>
    </div>
  );
}

function CopyCard({ on, title, desc, onClick }: { on: boolean; title: string; desc: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`text-left rounded-xl px-4 py-3 ${on ? 'border-2 border-violet-500 bg-violet-50/60' : 'border border-slate-200 bg-white hover:border-slate-300'}`}>
      <div className="flex items-center gap-2"><span className={`w-4 h-4 rounded-full shrink-0 ${on ? 'border-[5px] border-violet-600' : 'border border-slate-300'}`} /><span className="text-[13.5px] font-bold text-slate-900">{title}</span></div>
      <p className="mt-1 ml-6 text-[12px] text-slate-600 leading-relaxed">{desc}</p>
    </button>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 min-w-0">
      <div className="text-[11.5px] text-slate-500">{label}</div>
      <div className="text-[15px] font-bold text-slate-900 mt-0.5 truncate tabular-nums">{value}</div>
    </div>
  );
}
