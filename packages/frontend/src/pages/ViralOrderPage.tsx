/**
 * ViralOrderPage.tsx — 이미지 스튜디오 옆 「바이럴 작업지시서」(★ 2026-12-07 §26-9 F · 설계서 = team-hanjullo docs/design.md §26-9)
 *   의뢰(고객이 직접) → [지시서 짜기](0크레딧 · /api/viral/plan) → 고친 칸 다시 판정(/check · AI 0) → [PDF 내려받기](/pdf)
 *   고객이 자기 업체에 보낸다(업체 발송 · 회신 = Team 누리 일만).
 *   칸 꼴 · 작업 종류 · 대가 표기 기본 문구 · 판정 = 서버 하나(form · flags) · 화면은 그리기만.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, ClipboardList, Download, ImagePlus, Loader2, ShieldCheck, Wand2, X } from 'lucide-react';
import ZoneFrame from '../components/zone/ZoneFrame';
import ZoneSegmented from '../components/zone/ZoneSegmented';
import { IMAGE_STUDIO_TABS } from '../components/zone/zone-tabs';
import { useToast } from '../components/ToastProvider';
import { useAuthStore } from '../stores/authStore';
import { studioFetch, studioPost, studioPostBlob } from '../lib/studio-api';
import { useDialogKeys } from '../lib/dialog-keys';

type WorkType = { label: string; disclosure: string; spot: string };
type Form = {
  industries: Record<string, string>;
  workTypes: Record<string, WorkType>;
  briefLimits: Record<string, number>;
  orderLimits: Record<string, number>;
  refusedWorks: string[];
  photoMax: number;
};
type Brief = {
  brand: string; industry: string;
  subject: { kind: 'product' | 'event'; name: string; intro: string; link: string };
  event: { benefit: string; period: string };
  goal: string; audience: string;
  works: Array<{ type: string; count: number }>;
  must: string[]; avoid: string[];
  keywords: Array<{ word: string; from: 'marketer'; confirmed: true }>;
  schedule: { recruitBy: string; postFrom: string; postTo: string; reportBy: string };
  disclosure: string;
};
type Order = { overview: string; guides: Array<{ type: string; text: string }>; notes: string; ask: string };
type Why = { overview: string; guides: Array<{ type: string; why: string }>; notes: string; ask: string };
type Flag = { field: string; code: string; text: string };
type Photo = { mime: string; base64: string; preview: string };

const EMPTY_BRIEF: Brief = {
  brand: '', industry: '', subject: { kind: 'product', name: '', intro: '', link: '' }, event: { benefit: '', period: '' },
  goal: '', audience: '', works: [], must: [], avoid: [], keywords: [],
  schedule: { recruitBy: '', postFrom: '', postTo: '', reportBy: '' }, disclosure: '',
};
const STEPS = ['의뢰', '지시서', 'PDF'];
const INPUT = 'w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400';
const AREA = 'w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-white text-[13.5px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400';
const SCHEDULE: Array<[keyof Brief['schedule'], string]> = [['recruitBy', '모집 마감'], ['postFrom', '게시 시작'], ['postTo', '게시 끝'], ['reportBy', '결과 보고일']];
const PHOTO_MIMES = ['image/png', 'image/jpeg', 'image/webp'];
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const today = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

const BRIEF_LABEL: Record<string, string> = {
  brand: '브랜드', 'subject.name': '대상 이름', 'subject.intro': '한 줄 소개', 'subject.link': '링크', 'event.benefit': '혜택', 'event.period': '기간',
  goal: '목적', audience: '대상 고객', works: '작업', must: '꼭 넣을 말', avoid: '금지 표현', keywords: '키워드', disclosure: '대가 표기',
  'schedule.recruitBy': '모집 마감', 'schedule.postFrom': '게시 시작', 'schedule.postTo': '게시 끝', 'schedule.reportBy': '결과 보고일',
};
/** 판정 칸 이름(서버 field) → 사람말 */
function fieldLabel(field: string, order: Order | null, form: Form | null): string {
  const parts = field.split('.');
  if (parts[0] === 'order') {
    if (parts[1] === 'guides') {
      const g = order?.guides[Number(parts[2])];
      return `${(g && form?.workTypes[g.type]?.label) || '작업별'} 가이드`;
    }
    return ({ overview: '의뢰 개요', notes: '꼭 넣을 말 정리', ask: '업체 확인 요청' } as Record<string, string>)[parts[1]] || '지시서';
  }
  const rest = parts.slice(1).filter((p) => !/^\d+$/.test(p)).join('.');
  return BRIEF_LABEL[rest] || '의뢰';
}

function Field({ label, value, onChange, max, required, hint, placeholder, type = 'text', min }: {
  label: string; value: string; onChange: (v: string) => void; max?: number; required?: boolean; hint?: string; placeholder?: string; type?: string; min?: string;
}) {
  return (
    <label className="block">
      <span className="flex items-baseline gap-1.5 mb-1 text-[12.5px] font-semibold text-slate-700">
        {label}{required && <span className="text-rose-500">*</span>}
        {max ? <span className="ml-auto text-[11px] font-normal text-slate-400 tabular-nums">{Array.from(value).length}/{max}</span> : null}
      </span>
      <input type={type} min={min} value={value} onChange={(e) => onChange(e.target.value)} maxLength={max} placeholder={placeholder} className={INPUT} />
      {hint && <span className="block mt-1 text-[11.5px] text-slate-500 break-keep">{hint}</span>}
    </label>
  );
}

function Area({ label, value, onChange, max, required, why, rows = 3 }: { label: string; value: string; onChange: (v: string) => void; max?: number; required?: boolean; why?: string; rows?: number }) {
  return (
    <label className="block">
      <span className="flex items-baseline gap-1.5 mb-1 text-[12.5px] font-semibold text-slate-700">
        {label}{required && <span className="text-rose-500">*</span>}
        {max ? <span className="ml-auto text-[11px] font-normal text-slate-400 tabular-nums">{Array.from(value).length}/{max}</span> : null}
      </span>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={max} rows={rows} className={AREA} />
      {why && <span className="block mt-1 text-[11.5px] text-indigo-700 break-keep">이렇게 쓴 까닭 · {why}</span>}
    </label>
  );
}

/** 낱말 칸(Enter · 쉼표로 더함 · 칩 X 로 뺌) */
function Chips({ label, items, onChange, max, cap, placeholder }: { label: string; items: string[]; onChange: (v: string[]) => void; max: number; cap: number; placeholder: string }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const w = draft.trim().replace(/,$/, '');
    if (!w || items.includes(w) || items.length >= max) { setDraft(''); return; }
    onChange([...items, w.slice(0, cap)]);
    setDraft('');
  };
  return (
    <div>
      <p className="mb-1 flex items-baseline gap-1.5 text-[12.5px] font-semibold text-slate-700">{label}<span className="ml-auto text-[11px] font-normal text-slate-400 tabular-nums">{items.length}/{max}</span></p>
      <div className="min-h-10 flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 focus-within:ring-2 focus-within:ring-indigo-200 focus-within:border-indigo-400">
        {items.map((w) => (
          <span key={w} className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-md bg-slate-100 text-[12.5px] text-slate-800">
            {w}
            <button type="button" onClick={() => onChange(items.filter((x) => x !== w))} className="w-5 h-5 inline-flex items-center justify-center rounded text-slate-500 hover:bg-slate-200" aria-label={`${w} 빼기`}><X className="w-3.5 h-3.5" /></button>
          </span>
        ))}
        {items.length < max && (
          <input value={draft} maxLength={cap} onChange={(e) => setDraft(e.target.value)} placeholder={items.length ? '' : placeholder} aria-label={label}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }} onBlur={add}
            className="flex-1 min-w-[120px] h-7 text-[13px] bg-transparent outline-none placeholder:text-slate-400" />
        )}
      </div>
    </div>
  );
}

export default function ViralOrderPage() {
  const toast = useToast();
  const user = useAuthStore((s) => s.user);
  const [form, setForm] = useState<Form | null>(null);
  const [formErr, setFormErr] = useState('');
  const [brief, setBrief] = useState<Brief>(EMPTY_BRIEF);
  const [order, setOrder] = useState<Order | null>(null);
  const [why, setWhy] = useState<Why | null>(null);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [planning, setPlanning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [making, setMaking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const skipCheck = useRef(false);
  const checkSeq = useRef(0);
  // ★ 1209 처리 중 덮개 = 키 주인(초점 = 덮개 · Tab 은 덮개 안 · ESC 무동작 · 끝나면 연 자리로 · lib/dialog-keys)
  const busyRef = useRef<HTMLDivElement>(null);
  useDialogKeys(busyRef, planning || making, () => {});

  const loadForm = useCallback(async () => {
    setFormErr('');
    const r = await studioFetch('/api/viral/form');
    if (r.ok) setForm(r.data.form as Form);
    else setFormErr(r.data?.error || '작업지시서 정보를 불러오지 못했어요.');
  }, []);
  useEffect(() => { void loadForm(); }, [loadForm]);
  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  // 고친 칸 다시 판정(AI 0 · 마지막 요청만 반영)
  useEffect(() => {
    if (!order) return;
    if (skipCheck.current) { skipCheck.current = false; return; }
    const seq = ++checkSeq.current;
    setChecking(true);
    const t = setTimeout(async () => {
      const r = await studioPost('/api/viral/check', { brief, order });
      if (seq !== checkSeq.current) return;
      setFlags(r.ok ? (r.data.flags || []) : [{ field: '', code: r.data?.code || 'CHECK_FAILED', text: r.data?.error || '다시 판정하지 못했어요.' }]);
      setChecking(false);
    }, 500);
    return () => clearTimeout(t);
  }, [order, brief]);

  const setB = (patch: Partial<Brief>) => setBrief((b) => ({ ...b, ...patch }));
  const toggleWork = (type: string) => setBrief((b) => {
    const on = b.works.some((w) => w.type === type);
    const works = on ? b.works.filter((w) => w.type !== type) : [...b.works, { type, count: 10 }];
    // 대가 표기 = 비어 있으면 첫 작업 종류의 기본 문구를 넣어 둠(고객이 고칠 수 있음 · 지우면 PDF 잠김)
    const disclosure = b.disclosure || (!on && form?.workTypes[type]?.disclosure) || '';
    return { ...b, works, disclosure };
  });
  const setCount = (type: string, count: number) => setBrief((b) => ({ ...b, works: b.works.map((w) => (w.type === type ? { ...w, count } : w)) }));
  const setGuide = (type: string, text: string) => setOrder((o) => (o ? { ...o, guides: o.guides.map((g) => (g.type === type ? { ...g, text } : g)) } : o));

  const addPhotos = async (files: FileList) => {
    const max = form?.photoMax ?? 5;
    const next: Photo[] = [];
    for (const f of Array.from(files)) {
      if (photos.length + next.length >= max) { toast.error(`참고 사진은 ${max}장까지예요.`); break; }
      if (!PHOTO_MIMES.includes(f.type)) { toast.error('참고 사진은 PNG, JPG, WEBP 만 올릴 수 있어요.'); continue; }
      if (f.size > PHOTO_MAX_BYTES) { toast.error('사진 한 장은 5MB 까지예요.'); continue; }
      const base64 = await new Promise<string>((resolve) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result || '').split(',')[1] || '');
        fr.onerror = () => resolve('');
        fr.readAsDataURL(f);
      });
      if (base64) next.push({ mime: f.type, base64, preview: URL.createObjectURL(f) });
    }
    setPhotos((p) => [...p, ...next]);
  };
  const removePhoto = (i: number) => setPhotos((p) => { URL.revokeObjectURL(p[i].preview); return p.filter((_, k) => k !== i); });

  const makePlan = async () => {
    setPlanning(true);
    const r = await studioPost('/api/viral/plan', { brief });
    setPlanning(false);
    if (!r.ok) { toast.error(r.data?.error || '지시서를 짜지 못했어요. 다시 눌러 주세요.'); return; }
    skipCheck.current = true;
    checkSeq.current++;
    setChecking(false);
    setOrder(r.data.order as Order);
    setWhy(r.data.why as Why);
    setFlags(r.data.flags || []);
  };

  const download = async () => {
    if (!order) return;
    setMaking(true);
    const r = await studioPostBlob('/api/viral/pdf', { brief, order, photos: photos.map(({ mime, base64 }) => ({ mime, base64 })), marketerName: user?.name || '' });
    setMaking(false);
    if (!r.blob) {
      if (Array.isArray(r.data?.flags)) setFlags(r.data.flags);
      toast.error(r.data?.error || 'PDF 를 만들지 못했어요. 다시 눌러 주세요.');
      return;
    }
    const url = URL.createObjectURL(r.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `바이럴_작업지시서_${brief.brand || '한줄로'}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast.success('작업지시서 PDF 를 내려받았어요. 업체에 그대로 보내면 돼요.');
  };

  const L = form?.briefLimits ?? {};
  const OL = form?.orderLimits ?? {};
  const workTypes = Object.entries(form?.workTypes ?? {});
  const briefFilled = !!(brief.brand.trim() && brief.industry && brief.subject.name.trim() && brief.subject.intro.trim() && brief.goal.trim() && brief.audience.trim() && brief.works.length);
  const stepAt = order ? 1 : 0;
  const whyOf = (type: string) => why?.guides.find((g) => g.type === type)?.why || '';

  return (
    <ZoneFrame
      moduleId="image-studio"
      tabs={IMAGE_STUDIO_TABS}
      activeTab="viral"
      command={{
        lead: (
          <span className="inline-flex flex-wrap items-center gap-1.5 text-[12.5px]">
            {STEPS.map((label, i) => (
              <span key={label} className={`inline-flex items-center gap-1 ${stepAt === i ? 'text-slate-900 font-semibold' : 'text-slate-400'}`}>
                <span className={`w-5 h-5 rounded-full text-[11px] font-bold inline-flex items-center justify-center ${stepAt === i ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{i + 1}</span>
                {label}
                {i < STEPS.length - 1 && <ChevronRight className="w-3.5 h-3.5 text-slate-300" />}
              </span>
            ))}
          </span>
        ),
        facts: [{ label: '지시서 짜기', value: '0 크레딧' }, { label: 'PDF', value: '0 크레딧' }],
      }}
      blocks={formErr ? [{ text: formErr, actionLabel: '다시 불러오기', onAction: () => void loadForm(), tone: 'rose' as const }] : []}
      commitBar={
        <>
          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-600 break-keep">
            {!order
              ? <span>별표 칸과 작업 종류를 채우면 업체가 되묻지 않는 지시서를 짜 드려요. 크레딧은 들지 않아요.</span>
              : checking ? <span className="text-slate-400">다시 판정하는 중</span>
              : flags.length ? <span className="text-rose-700 font-semibold">고칠 칸 {flags.length}개 · 고치면 PDF 를 만들 수 있어요</span>
              : <span className="text-emerald-700 font-semibold">PDF 를 만들 수 있어요</span>}
          </div>
          {!order ? (
            <button type="button" onClick={() => void makePlan()} disabled={!form || planning || !briefFilled} className="shrink-0 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold disabled:opacity-40">
              <Wand2 className="w-4 h-4" /> 지시서 짜기
            </button>
          ) : (
            <button type="button" onClick={() => void download()} disabled={checking || making || flags.length > 0} className="shrink-0 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold disabled:opacity-40">
              {making ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} PDF 내려받기
            </button>
          )}
        </>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
        <div className="space-y-4 min-w-0">
          {/* ① 의뢰 */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 md:p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-indigo-600" />
              <h2 className="text-[14px] font-bold text-slate-900">바이럴 의뢰</h2>
              <span className="text-[11.5px] text-slate-400">외주 업체에 줄 작업지시서</span>
            </div>
            <div>
              <p className="mb-1.5 text-[12.5px] font-semibold text-slate-700">업종<span className="text-rose-500">*</span></p>
              <ZoneSegmented ariaLabel="업종" value={brief.industry} onChange={(id) => setB({ industry: id })}
                items={Object.entries(form?.industries ?? {}).map(([id, label]) => ({ id, label }))} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="브랜드" required value={brief.brand} max={L.brand} onChange={(v) => setB({ brand: v })} />
              <div>
                <p className="mb-1 text-[12.5px] font-semibold text-slate-700">알릴 것<span className="text-rose-500">*</span></p>
                <ZoneSegmented ariaLabel="알릴 것" value={brief.subject.kind} onChange={(kind) => setB({ subject: { ...brief.subject, kind } })}
                  items={[{ id: 'product' as const, label: '제품' }, { id: 'event' as const, label: '행사' }]} />
              </div>
              <Field label={brief.subject.kind === 'event' ? '행사 이름' : '제품 이름'} required value={brief.subject.name} max={L.subjectName} onChange={(v) => setB({ subject: { ...brief.subject, name: v } })} />
              <Field label="링크" value={brief.subject.link} max={L.subjectLink} placeholder="https://" hint="https 주소만 넣을 수 있어요" onChange={(v) => setB({ subject: { ...brief.subject, link: v } })} />
              <div className="sm:col-span-2"><Field label="한 줄 소개" required value={brief.subject.intro} max={L.subjectIntro} placeholder="업체가 알아야 할 제품이나 행사의 사실" onChange={(v) => setB({ subject: { ...brief.subject, intro: v } })} /></div>
              <Field label="혜택" value={brief.event.benefit} max={L.benefit} hint="비워 두면 지시서에 혜택을 넣지 않아요" onChange={(v) => setB({ event: { ...brief.event, benefit: v } })} />
              <Field label="기간" value={brief.event.period} max={L.period} onChange={(v) => setB({ event: { ...brief.event, period: v } })} />
              <Field label="목적" required value={brief.goal} max={L.goal} placeholder="이 바이럴로 얻을 것" onChange={(v) => setB({ goal: v })} />
              <Field label="대상 고객" required value={brief.audience} max={L.audience} onChange={(v) => setB({ audience: v })} />
            </div>

            <div>
              <p className="mb-1.5 text-[12.5px] font-semibold text-slate-700">작업 종류 · 수량<span className="text-rose-500">*</span> <span className="font-normal text-slate-400">여러 개를 고를 수 있어요</span></p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {workTypes.map(([type, w]) => {
                  const sel = brief.works.find((x) => x.type === type);
                  return (
                    <div key={type} className={`rounded-xl border p-3 transition-colors ${sel ? 'border-indigo-400 bg-indigo-50/60' : 'border-slate-200 bg-white'}`}>
                      <button type="button" onClick={() => toggleWork(type)} aria-pressed={!!sel} className="w-full flex items-center gap-2 text-left">
                        <span className={`w-5 h-5 shrink-0 rounded-md border inline-flex items-center justify-center ${sel ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 bg-white'}`}>{sel && <Check className="w-3.5 h-3.5" />}</span>
                        <span className="text-[13px] font-semibold text-slate-900">{w.label}</span>
                      </button>
                      <p className="mt-1 pl-7 text-[11.5px] text-slate-500 break-keep">대가 표기 자리 · {w.spot}</p>
                      {sel && (
                        <label className="mt-2 pl-7 flex items-center gap-2 text-[12.5px] text-slate-700">
                          수량
                          <input type="number" min={L.countMin ?? 1} max={L.countMax ?? 200} value={sel.count} onChange={(e) => setCount(type, Math.trunc(Number(e.target.value)) || 0)} className="w-20 h-8 px-2 rounded-md border border-slate-200 text-right tabular-nums" aria-label={`${w.label} 수량`} />
                          건
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Chips label="꼭 넣을 말" items={brief.must} onChange={(must) => setB({ must })} max={L.phrasesMax ?? 5} cap={L.phrase ?? 40} placeholder="입력하고 Enter" />
              <Chips label="금지 표현" items={brief.avoid} onChange={(avoid) => setB({ avoid })} max={L.phrasesMax ?? 5} cap={L.phrase ?? 40} placeholder="입력하고 Enter" />
              <div className="sm:col-span-2">
                <Chips label="키워드" items={brief.keywords.map((k) => k.word)} onChange={(ws) => setB({ keywords: ws.map((word) => ({ word, from: 'marketer', confirmed: true })) })} max={L.keywordsMax ?? 10} cap={L.keyword ?? 20} placeholder="업체가 글에 넣을 검색 낱말" />
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-[12.5px] font-semibold text-slate-700">일정<span className="text-rose-500">*</span></p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {SCHEDULE.map(([k, label]) => (
                  <Field key={k} type="date" min={today()} label={label} value={brief.schedule[k]} onChange={(v) => setB({ schedule: { ...brief.schedule, [k]: v } })} />
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
              <Field label="대가 표기 문구" required value={brief.disclosure} max={L.disclosure} onChange={(v) => setB({ disclosure: v })}
                hint="대가 표기는 법에 따른 의무예요. 문구를 지우지 말아 주세요. 제공, 협찬, 광고, 대가, 원고료, 지원 가운데 한 낱말이 있어야 해요." />
            </div>
          </section>

          {/* ② 지시서 */}
          {order && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 md:p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[14px] font-bold text-slate-900">작업지시서</h2>
                <span className="text-[11.5px] text-slate-400">혜택 · 일정 · 수량 · 대가 표기는 의뢰 값 그대로 들어가요</span>
                <button type="button" onClick={() => void makePlan()} disabled={planning || !briefFilled} className="ml-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"><Wand2 className="w-3.5 h-3.5" /> 다시 짜기 · 0크레딧</button>
              </div>
              <Area label="의뢰 개요" required value={order.overview} max={OL.overview} rows={4} why={why?.overview} onChange={(v) => setOrder({ ...order, overview: v })} />
              {order.guides.map((g) => (
                <Area key={g.type} label={`${form?.workTypes[g.type]?.label || g.type} 가이드`} required value={g.text} max={OL.guide} rows={4} why={whyOf(g.type)} onChange={(v) => setGuide(g.type, v)} />
              ))}
              <Area label="꼭 넣을 말 정리" value={order.notes} max={OL.notes} why={why?.notes} onChange={(v) => setOrder({ ...order, notes: v })} />
              <Area label="업체 확인 요청" required value={order.ask} max={OL.ask} rows={2} why={why?.ask} onChange={(v) => setOrder({ ...order, ask: v })} />

              <div>
                <p className="mb-1.5 text-[12.5px] font-semibold text-slate-700">참고 사진 <span className="font-normal text-slate-400">{form?.photoMax ?? 5}장까지 · 지시서 끝에 들어가요</span></p>
                <input ref={fileRef} type="file" multiple accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files; if (f?.length) void addPhotos(f); e.target.value = ''; }} />
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {photos.map((p, i) => (
                    <div key={p.preview} className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                      <img src={p.preview} alt={`참고 사진 ${i + 1}`} className="w-full h-full object-cover" />
                      <button type="button" onClick={() => removePhoto(i)} className="absolute top-1 right-1 w-6 h-6 rounded-full bg-white/90 text-slate-700 inline-flex items-center justify-center shadow" aria-label={`참고 사진 ${i + 1} 빼기`}><X className="w-3.5 h-3.5" /></button>
                    </div>
                  ))}
                  {photos.length < (form?.photoMax ?? 5) && (
                    <button type="button" onClick={() => fileRef.current?.click()} className="aspect-square rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-600 inline-flex flex-col items-center justify-center gap-1 text-[12px] font-semibold">
                      <ImagePlus className="w-5 h-5" /> 사진 더하기
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>

        {/* 판정 · 안내 */}
        <aside className="space-y-3 lg:sticky lg:top-4">
          {order && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
              <h2 className="text-[13.5px] font-bold text-slate-900">고칠 칸</h2>
              {checking && <p className="text-[12.5px] text-slate-400 inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> 다시 판정하는 중</p>}
              {!checking && flags.length === 0 && <p className="text-[12.5px] text-emerald-700 font-semibold inline-flex items-center gap-1.5"><Check className="w-4 h-4" /> 고칠 칸이 없어요</p>}
              {flags.length > 0 && (
                <ul className="space-y-1.5">
                  {flags.map((f, i) => (
                    <li key={`${f.field}-${f.code}-${i}`} className="rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] text-rose-900 break-keep">
                      <b className="block text-[12px]">{f.field ? fieldLabel(f.field, order, form) : '판정'}</b>{f.text}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
            <h2 className="text-[13.5px] font-bold text-slate-900 inline-flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-indigo-600" /> 받지 않는 작업</h2>
            <ul className="space-y-1">
              {(form?.refusedWorks ?? []).map((w) => <li key={w} className="text-[12.5px] text-slate-600 break-keep">{w}</li>)}
            </ul>
            <p className="text-[11.5px] text-slate-500 break-keep">의뢰나 지시서에 이런 말이 있으면 PDF 를 만들지 않아요. 대가를 밝힌 체험단처럼 바꿔 주세요.</p>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-1.5">
            <h2 className="text-[13.5px] font-bold text-slate-900">PDF 에 들어가는 것</h2>
            <p className="text-[12.5px] text-slate-600 break-keep">지시서 번호, 의뢰 개요, 작업 표, 작업별 가이드, 꼭 넣을 말, 키워드, 대가 표기와 넣는 자리, 일정, 결과 보고 양식, 업체 확인 요청, 하지 않는 작업, 참고 사진.</p>
          </section>
        </aside>
      </div>

      {(planning || making) && (
        <div ref={busyRef} tabIndex={-1} className="fixed inset-0 z-[2500] flex items-center justify-center bg-slate-900/60 px-4 outline-none" role="status" aria-live="polite">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl px-6 py-6 text-center">
            <Loader2 className="w-9 h-9 animate-spin text-indigo-600 mx-auto mb-3" />
            <p className="text-[15px] font-bold text-slate-900 break-keep">{planning ? '작업지시서를 짜고 있어요' : 'PDF 를 만들고 있어요'}</p>
            <p className="text-[13px] text-slate-600 mt-1.5">창을 닫지 마세요</p>
          </div>
        </div>
      )}
    </ZoneFrame>
  );
}
