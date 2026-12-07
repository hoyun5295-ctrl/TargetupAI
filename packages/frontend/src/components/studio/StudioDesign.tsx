/**
 * StudioDesign — ★ §26-7 F 「의뢰서로 만들기」 · 「다른 규격으로」 · 시리즈 칸(설계서 team-hanjullo docs/design.md §26-7)
 *   생산 = 같은 POST /image-studio/generate 의뢰서 길(templateId 없이 design) · 장면 · 서체 줄 = 서버 숨은 프롬프트(이 화면 0)
 *   쓰임 표 = 서버 DESIGN_USES(템플릿 목록 답의 uses · 이 화면에 쓰임 표 사본 0) · 문구 · 상품 칸 = StudioMake 와 같은 칸
 *   시리즈 = 칸이 표지 하나를 쥐고 다음 장마다 그 표지를 보낸다(카드에 [다음 장 만들기] 0 · 설계 리뷰 2R)
 */
import { useEffect, useState } from 'react';
import { BookOpen, Check, LayoutTemplate, X } from 'lucide-react';
import ModalBase, { ModalButton } from '../dm/modals/ModalBase';
import TemplatePicker, { type StudioTemplatePublic } from './TemplatePicker';
import { Section, StudioProductSection, StudioTextSection, FIELD, LABEL, NOTE, type StudioMakeState } from './StudioMake';
import { creditCost } from '../../constants/credit';
import { EMPTY_STUDIO_TEXTS, type StudioTexts } from '../../lib/studio-texts';
import { StudioQuoteLine, studioQuoteOver, type StudioQuoteTrial } from './StudioUsePicker';

/** 템플릿 목록 답의 쓰임 한 줄(서버 designUsesPublic) */
export interface DesignUsePublic { key: string; label: string; ratio: string; note: string; presetKey: string }
export const designUseOfPreset = (uses: readonly DesignUsePublic[], presetKey: string): DesignUsePublic | null => uses.find((u) => u.presetKey === presetKey) ?? null;

export type DesignTextPosition = 'top' | 'center' | 'bottom';
export interface DesignBriefDraft { use: string; purpose: string; mood: string; sceneIdea: string; start: StudioTemplatePublic | null }
export const EMPTY_DESIGN_BRIEF: DesignBriefDraft = { use: '', purpose: '', mood: '', sceneIdea: '', start: null };
/** 서버 readDesignBrief 상한과 같은 값(넘침 판정 권한 = 서버) */
const MAX = { purpose: 100, mood: 100, sceneIdea: 300 } as const;
export const SERIES_LAST_SLIDE = 10;

/** 쓰임 칩 — 비율 모양 · 이름 · 채널 메모(의뢰서 = 하나 · 다른 규격 = 여럿) */
export function DesignUseChips({ uses, picked, onToggle, disabled = false }: { uses: readonly DesignUsePublic[]; picked: readonly string[]; onToggle: (key: string) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
      {uses.map((u) => {
        const on = picked.includes(u.key);
        const [w, h] = u.ratio.split(':');
        return (
          <button key={u.key} type="button" onClick={() => onToggle(u.key)} disabled={disabled} aria-pressed={on}
            className={`text-left rounded-xl border p-2.5 flex items-center gap-2.5 transition-colors disabled:opacity-40 ${on ? 'border-violet-400 bg-violet-50 ring-2 ring-violet-200' : 'border-slate-200 bg-white hover:border-violet-300'}`}>
            <span className="shrink-0 w-9 h-10 flex items-center justify-center">
              <span className={`block w-8 rounded border-2 ${on ? 'border-violet-500 bg-violet-100' : 'border-slate-300 bg-slate-50'}`} style={{ aspectRatio: `${w} / ${h}`, maxHeight: 38 }} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-bold text-slate-900">{u.label} <span className="font-semibold text-violet-800 tabular-nums">{u.ratio}</span></span>
              <span className="block text-[11.5px] text-slate-500 leading-snug break-keep">{u.note}</span>
            </span>
            {on && <Check className="w-4 h-4 text-violet-700 shrink-0" />}
          </button>
        );
      })}
    </div>
  );
}

/** 의뢰서 칸 — 쓰임 · 목적 · 분위기 · 장면 생각 · 출발 템플릿 · 상품 · 문구(+ 위치) · 만들기 버튼은 부르는 쪽(스튜디오 = 아래 고정 바) */
export function DesignBriefFields({ make, uses, brief, setBrief, disabled = false }: {
  make: StudioMakeState; uses: readonly DesignUsePublic[]; brief: DesignBriefDraft; setBrief: (b: DesignBriefDraft) => void; disabled?: boolean;
}) {
  const [startOpen, setStartOpen] = useState(false);
  const busy = disabled || !!make.busyMsg;
  const set = (patch: Partial<DesignBriefDraft>) => setBrief({ ...brief, ...patch });
  return (
    <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
      <p className="px-4 py-3 text-[12px] text-slate-600 break-keep">쓸 곳과 목적을 적으면 장면을 새로 짜서 그려요. 그림 속 글자는 아래 문구 칸에 넣은 글 그대로예요.</p>
      <Section title="쓰임">
        {uses.length
          ? <DesignUseChips uses={uses} picked={brief.use ? [brief.use] : []} onToggle={(k) => set({ use: k })} disabled={busy} />
          : <p className={NOTE}>쓰임 목록을 불러오고 있어요.</p>}
      </Section>
      <Section title="의뢰서">
        <div className="space-y-2.5">
          <div>
            <label className={LABEL}>목적</label>
            <input value={brief.purpose} onChange={(e) => set({ purpose: e.target.value })} disabled={busy} maxLength={MAX.purpose} placeholder="겨울 보습 크림 신상품을 알려요" className={FIELD} />
          </div>
          <div>
            <label className={LABEL}>분위기 (선택)</label>
            <input value={brief.mood} onChange={(e) => set({ mood: e.target.value })} disabled={busy} maxLength={MAX.mood} placeholder="따뜻하고 포근한 크림색 톤" className={FIELD} />
          </div>
          <div>
            <label className={LABEL}>장면 생각 (선택)</label>
            <textarea value={brief.sceneIdea} onChange={(e) => set({ sceneIdea: e.target.value })} disabled={busy} maxLength={MAX.sceneIdea} rows={2} placeholder="눈 내린 창가에 놓인 크림 병, 김이 오르는 찻잔" className={`${FIELD} h-auto py-2 resize-none`} />
            <p className={`${NOTE} mt-1`}>혜택과 숫자는 장면에 넣지 않아요. 문구 칸에 넣어 주세요.</p>
          </div>
          <div>
            <label className={LABEL}>출발 템플릿 (선택)</label>
            {brief.start ? (
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-2">
                {brief.start.exampleUrl
                  ? <img src={brief.start.exampleUrl} alt={`${brief.start.name} 예시`} className="w-12 h-16 rounded-lg object-cover shrink-0" />
                  : <span className="w-12 h-16 rounded-lg shrink-0" style={{ background: brief.start.accent }} />}
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold text-slate-900 truncate">{brief.start.name}</div>
                  <div className="text-[12px] text-slate-500 break-keep">이 템플릿의 장면을 바탕으로 고쳐 그려요.</div>
                </div>
                <button type="button" onClick={() => setStartOpen(true)} disabled={busy} className="h-9 px-3 rounded-lg border border-slate-200 text-[12.5px] text-slate-700 hover:bg-slate-50 disabled:opacity-40">바꾸기</button>
                <button type="button" onClick={() => set({ start: null })} disabled={busy} aria-label="출발 템플릿 빼기" className="h-9 w-9 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-300 flex items-center justify-center disabled:opacity-40"><X className="w-4 h-4" /></button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setStartOpen(true)} disabled={busy} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border border-violet-300 bg-violet-50 text-violet-800 hover:bg-violet-100 text-[13px] font-semibold disabled:opacity-40">
                  <LayoutTemplate className="w-3.5 h-3.5" /> 갤러리에서 고르기
                </button>
                <span className={NOTE}>고르지 않으면 처음부터 그려요.</span>
              </div>
            )}
          </div>
        </div>
      </Section>
      <StudioProductSection make={make} busy={busy} />
      <StudioTextSection texts={make.texts} setTexts={make.setTexts} position={{ value: make.textPosition, set: make.setTextPosition }} track="design" busy={busy} />
      <ModalBase open={startOpen} onClose={() => setStartOpen(false)} title="출발 템플릿 고르기" subtitle="고른 템플릿의 장면을 바탕으로 의뢰서에 맞게 고쳐 그려요. 할인 포스터는 템플릿에서 바로 만들어 주세요." size="xl">
        <TemplatePicker allowedKinds={['product', 'event']} gridClassName="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3" onPick={(t) => { set({ start: t }); setStartOpen(false); }} />
      </ModalBase>
    </div>
  );
}

/** 다른 규격 · 문구를 바꾼 같은 디자인의 기준 그림(결과 카드 · 라이브러리 바탕) */
/** textsUnknown = 라이브러리 소재처럼 그 그림의 문구를 모름(저장 소재는 문구를 들고 있지 않다) → 문구를 넣거나 「문구 없이」를 골라야 만든다 */
export interface DesignBase { tempId: string; preview: string | null; texts: StudioTexts; textPosition: DesignTextPosition; cutoutTempIds: string[]; textsUnknown?: boolean }
export interface DesignVariantPick { uses: string[]; texts: StudioTexts; textPosition: DesignTextPosition }

/** [다른 규격으로] — 쓰임 여럿 · 문구 고치기 · 고른 수 × 생성 단가 */
export function DesignVariantModal({ base, uses, trial, onClose, onConfirm }: {
  base: DesignBase | null; uses: readonly DesignUsePublic[]; trial?: StudioQuoteTrial; onClose: () => void; onConfirm: (pick: DesignVariantPick) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [texts, setTexts] = useState<StudioTexts>(EMPTY_STUDIO_TEXTS);
  const [position, setPosition] = useState<DesignTextPosition>('top');
  const [noText, setNoText] = useState(false);
  useEffect(() => {
    if (!base) return;
    setPicked([]); setTexts({ ...base.texts }); setPosition(base.textPosition); setNoText(false);
  }, [base]);
  // 문구를 모르는 기준 그림 + 문구 칸 모두 빔 = 글자 없는 그림이 된다 → 「문구 없이 그릴게요」를 고른 뒤에만 만든다
  const textsEmpty = !texts.label.trim() && !texts.title.trim() && !texts.subtitle.trim();
  const needTextChoice = !!base?.textsUnknown && textsEmpty && !noText;
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  return (
    <ModalBase open={!!base} onClose={onClose} title="다른 규격으로" subtitle="이 그림의 디자인 그대로 고른 쓰임 크기로 새로 그려요. 문구를 바꾸면 바꾼 문구로 그려요." size="lg"
      footer={(
        <div className="flex items-center gap-3 w-full flex-wrap">
          <span className="flex-1 min-w-[10rem] text-[13px] text-slate-600">
            <StudioQuoteLine n={picked.length} trial={trial} empty="쓰임을 하나 이상 골라 주세요" />
          </span>
          <ModalButton onClick={onClose}>취소</ModalButton>
          <ModalButton variant="primary" disabled={picked.length === 0 || studioQuoteOver(picked.length, trial) || needTextChoice} onClick={() => onConfirm({ uses: uses.filter((u) => picked.includes(u.key)).map((u) => u.key), texts, textPosition: position })}>
            {picked.length > 0 ? `${picked.length}장 만들기` : '만들기'}
          </ModalButton>
        </div>
      )}>
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="sm:w-40 shrink-0">
          <div className="rounded-xl border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center min-h-[8rem]">
            {base?.preview
              ? <img src={base.preview} alt="기준 그림" draggable={false} onContextMenu={(e) => e.preventDefault()} className="w-full object-contain max-h-56" />
              : <span className="px-3 text-center text-[12px] text-slate-500">기준 그림</span>}
          </div>
          <p className={`${NOTE} mt-1.5`}>이 그림이 기준이에요.</p>
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <DesignUseChips uses={uses} picked={picked} onToggle={toggle} />
          <div className="rounded-xl border border-slate-200">
            <StudioTextSection texts={texts} setTexts={setTexts} position={{ value: position, set: setPosition }} track="design" busy={false} />
          </div>
          {base?.textsUnknown && textsEmpty && (
            <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 break-keep cursor-pointer">
              <input type="checkbox" checked={noText} onChange={(e) => setNoText(e.target.checked)} className="mt-0.5 accent-violet-600" />
              <span>라이브러리 그림은 원래 문구를 알 수 없어요. 문구 칸을 채우거나, 글자 없이 그리려면 여기를 골라 주세요.</span>
            </label>
          )}
        </div>
      </div>
    </ModalBase>
  );
}

/** 시리즈 칸 — 표지 하나를 쥐고 [다음 장 만들기]마다 그 표지를 기준으로 보낸다(장 문구만 바꾼다) */
export function DesignSeriesPanel({ cover, label, slide, texts, setTexts, busy, trial, onNext, onClose }: {
  cover: string | null; label: string; slide: number; texts: StudioTexts; setTexts: (t: StudioTexts) => void;
  busy: boolean; trial?: StudioQuoteTrial; onNext: () => void; onClose: () => void;
}) {
  const done = slide > SERIES_LAST_SLIDE;
  const trialOut = studioQuoteOver(1, trial);
  return (
    <section className="rounded-2xl border border-violet-200 bg-white p-4 flex flex-col sm:flex-row gap-4" aria-label="카드뉴스 시리즈">
      <div className="sm:w-32 shrink-0">
        <div className="relative rounded-xl border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center min-h-[6rem]">
          {cover
            ? <img src={cover} alt="시리즈 표지" draggable={false} onContextMenu={(e) => e.preventDefault()} className="w-full object-contain max-h-48" />
            : <span className="px-3 text-center text-[12px] text-slate-500">표지</span>}
          <span className="absolute top-1.5 left-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-black/70 text-white">표지 1장</span>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="text-[14px] font-bold text-slate-900 flex items-center gap-1.5"><BookOpen className="w-4 h-4 text-violet-700" /> 시리즈 · {label}</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label="시리즈 닫기" className="ml-auto h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center disabled:opacity-40"><X className="w-4 h-4" /></button>
        </div>
        <p className={`${NOTE} mt-1`}>표지 디자인을 기준으로 다음 장을 한 장씩 그려요. 장마다 문구만 바꿔 주세요. 최대 {SERIES_LAST_SLIDE}장까지예요.</p>
        {done ? (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[12.5px] text-slate-600 break-keep">{SERIES_LAST_SLIDE}장까지 만들었어요. 다른 표지로 새 시리즈를 시작할 수 있어요.</p>
        ) : (
          <>
            <div className="-mx-4">
              <StudioTextSection texts={texts} setTexts={setTexts} track="design" busy={busy} />
            </div>
            <button type="button" onClick={onNext} disabled={busy || trialOut} className="h-10 px-4 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-[13px] font-bold disabled:opacity-40">
              다음 장 만들기 · {slide}장째 · {trial === 'checking' ? '무료체험 확인 중' : trial ? `무료체험 ${trial.remaining}회 남음` : `${creditCost('image-studio-generate')}크레딧`}
            </button>
            {trialOut && trial !== 'checking' && <p className="mt-1.5 text-[12px] text-rose-700 break-keep">무료체험을 모두 썼어요. 요금제에 가입하면 계속 만들 수 있어요.</p>}
          </>
        )}
      </div>
    </section>
  );
}
