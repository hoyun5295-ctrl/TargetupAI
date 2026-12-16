/**
 * ResumeTimingChoice — 다시 켤 때 예정 시각이 지난 고객을 언제 보낼지 두 단추(★ 2026-12-16 C189 · 설계서 §5-3 · §5-4)
 *
 * 다시 켜기 창 · 켜기 전 점검 줄이 같이 쓴다('now' · 'scheduled' 글자는 이 부품에만 · 문장 = journey-credit-copy).
 *   selected 를 주면 고르기 단추(눌림 표시 · 켜기 전 점검) · 안 주면 누르는 순간 켜는 단추(다시 켜기 창).
 * 두 단추만 그린다(감싸는 줄 · 닫기는 부르는 쪽).
 */
import { Clock, Loader2, Send } from 'lucide-react';
import { RESUME_NOW_LABEL, resumeScheduledLabel } from '../../utils/journey-credit-copy';

export type ResumePick = 'now' | 'scheduled';

interface Props {
  firstSendAt: string | null;
  onPick: (t: ResumePick) => void;
  disabled?: boolean;
  /** 고르기 단추일 때 고른 값(없음 = 아직 안 고름) */
  selected?: ResumePick | null;
  /** 누른 단추에 도는 표시 */
  busy?: ResumePick | null;
}

export default function ResumeTimingChoice({ firstSendAt, onPick, disabled, selected, busy }: Props) {
  const toggle = selected !== undefined;
  const cls = (on: boolean, primary: boolean) =>
    'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-center text-[13px] font-semibold leading-snug break-keep disabled:opacity-50 '
    + (toggle
      ? (on ? 'border border-slate-900 bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50')
      : (primary ? 'bg-slate-900 text-white hover:bg-slate-800' : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'));
  return (
    <>
      <button type="button" onClick={() => onPick('now')} disabled={disabled} aria-pressed={toggle ? selected === 'now' : undefined} className={cls(selected === 'now', false)}>
        {busy === 'now' ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden /> : <Send className="h-4 w-4 shrink-0" aria-hidden />}
        {RESUME_NOW_LABEL}
      </button>
      <button type="button" onClick={() => onPick('scheduled')} disabled={disabled} aria-pressed={toggle ? selected === 'scheduled' : undefined} className={cls(selected === 'scheduled', true)}>
        {busy === 'scheduled' ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden /> : <Clock className="h-4 w-4 shrink-0" aria-hidden />}
        {resumeScheduledLabel(firstSendAt)}
      </button>
    </>
  );
}
