/**
 * ShortsCfPage.tsx — 이미지 스튜디오 옆 「숏츠 CF」(★ 2026-12-07 §26-8 F · 설계서 = team-hanjullo docs/design.md §26-8)
 *   의뢰 → [대본 · 컷 짜기](0크레딧 · /api/video-cf/plan) → 고친 칸 다시 판정(/check) → [시안 만들기](/draft) → 진행 글(일 줄 상태)
 *   → 시안 재생 + 검사 결과 → [귀로 확인했어요] → [마무리](/final) → [내려받기] · [SNS 로 게시](/api/sns/media/from-cf → SNS 초안)
 *   판정 · 칸 길이 · 업종 · 음절 수 = 서버 하나(quote.form · flags · syllables) · 화면은 그리기만.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronRight, Clapperboard, Download, Ear, Film, ImagePlus, Loader2, Plus, RotateCcw, Send, Sparkles, Wand2, X } from 'lucide-react';
import ZoneFrame from '../components/zone/ZoneFrame';
import ZoneSegmented from '../components/zone/ZoneSegmented';
import CreditConfirmModal from '../components/credit/CreditConfirmModal';
import MallProductPickerModal from '../components/dm/MallProductPickerModal';
import { useToast } from '../components/ToastProvider';
import { useAuthStore } from '../stores/authStore';
import { studioFetch, studioPost, newStudioAttempt } from '../lib/studio-api';
import { useDialogKeys } from '../lib/dialog-keys';
// ★ C182 꼴 · 재생 파일 · 내려받기 · SNS 옮기기 = 영상 스튜디오와 같은 한 곳
import {
  CF_GATE_LABEL as GATE_LABEL, CF_LIVE as LIVE, CF_MINOR_CLINIC, CF_MODEL_GONE, cfCastPhotos, cfMinorClinic, cfModelCardOf, cfModelImg, cfNameJosa, cfToSnsDraft, downloadCf, useCfListen,
  type CfBrief as Brief, type CfCut as Cut, type CfFlag as Flag, type CfJob as Job, type CfPlan as Plan, type CfQuote as Quote,
} from '../lib/video-cf';
import { CfModelGrid, cfTogglePick } from '../components/make/hub/CfModelGrid';
import { CfCastBoard, CfLogoSlot, CfTidyNote, cfPairLine, useCfCast, useCfPhotos, useCfSolo } from '../components/make/hub/CfCastBoard';
import { CfMarks } from '../components/make/hub/CfProductParts';

const EMPTY_BRIEF: Brief = { brand: '', industry: '', product: { name: '', use: '' }, event: { what: '', benefit: '', period: '' }, message: '', tone: '', place: '' };
const SHOT_LABEL: Record<string, string> = { close: '가까이', chest: '가슴 위', waist: '허리 위', full: '전신' };   // ★ C182 full
const POV_LABEL: Record<string, string> = { selfie: '셀카', static: '고정' };
const SPOTS: Array<[string, string]> = [['left', '왼손'], ['right', '오른손'], ['counter', '선반 위'], ['worn', '입음'], ['none', '없음']];   // ★ C182 worn
const STEPS = ['의뢰', '대본 · 컷', '시안', '마무리'];
const INPUT = 'w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400';

/** 판정 칸 이름 → 사람말(서버 field = brief.* · script.N · cuts.N · 그 밖) */
function fieldLabel(field: string): string {
  const [head, n] = field.split('.');
  if (head === 'script') return n ? `대사 ${n}줄` : '대사';
  if (head === 'cuts') return n ? `컷 ${n}` : '컷';
  if (head === 'outfit') return '의상';
  if (head === 'outfits') return n ? `입을 옷 ${n}번` : '입을 옷';   // ★ C210
  if (head === 'photos') return '제품 사진';
  if (head === 'place') return '장소';
  if (head === 'concept') return '한 줄 콘셉트';
  if (head === 'plan') return '대본 · 컷';   // ★ C195 PLAN_MODEL(모델을 바꾼 뒤 옛 대본)
  return '의뢰';
}
const sec = (n: number) => `${Number(n).toFixed(1)}초`;

function Field({ label, value, onChange, max, required, hint, placeholder }: { label: string; value: string; onChange: (v: string) => void; max?: number; required?: boolean; hint?: string; placeholder?: string }) {
  return (
    <label className="block">
      <span className="flex items-baseline gap-1.5 mb-1 text-[12.5px] font-semibold text-slate-700">
        {label}{required && <span className="text-rose-500">*</span>}
        {max ? <span className="ml-auto text-[11px] font-normal text-slate-400 tabular-nums">{Array.from(value).length}/{max}</span> : null}
      </span>
      <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={max} placeholder={placeholder} className={INPUT} />
      {hint && <span className="block mt-1 text-[11.5px] text-slate-500 break-keep">{hint}</span>}
    </label>
  );
}

export default function ShortsCfPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const user = useAuthStore((s) => s.user);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteErr, setQuoteErr] = useState('');
  // brief = 의뢰 칸만(모델 · 출연은 people · 사진 · 짝에서 보낼 때 만든다 = reqBrief)
  const [brief, setBrief] = useState<Brief>(EMPTY_BRIEF);
  // ★ C197 고른 모델(번호 순서 · 빈 = 기본 모델 한 명) · 2명 이상 = 출연
  const [people, setPeople] = useState<string[]>([]);
  const [mall, setMall] = useState<{ slot: string | null; max: number } | null>(null);   // ★ C210 넣을 칸 · 그 칸에 더 넣을 수 있는 수
  const [plan, setPlan] = useState<Plan | null>(null);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [syllables, setSyllables] = useState<number[]>([]);
  const [planning, setPlanning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  // ★ C214 회사에 만드는 중인 영상이 있음(이 목록에 없는 상품 CF 까지)
  const [live, setLive] = useState(false);
  const [confirm, setConfirm] = useState<'draft' | 'final' | null>(null);
  const [sending, setSending] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLInputElement>(null);
  // 같은 누름 = 같은 열쇠(응답 유실 뒤 다시 눌러도 일 하나) · 고치면 새 열쇠 · 마무리 열쇠 = 시안마다
  const draftKey = useRef(newStudioAttempt());
  const finalKeys = useRef<Record<string, string>>({});
  const skipCheck = useRef(false);
  const checkSeq = useRef(0);
  // ★ 1209 처리 중 덮개 = 키 주인(초점 = 덮개 · Tab 은 덮개 안 · ESC 무동작 · 끝나면 연 자리로 · lib/dialog-keys)
  const busyRef = useRef<HTMLDivElement>(null);
  useDialogKeys(busyRef, planning, () => {});

  // ★ C197 출연 = 사람 2명 이상 또는 사진 2장 이상(서버 readCfBrief 와 같은 규칙) · 사진 · 짝 · 부르는 말 = CfCastBoard 한 곳
  const castForm = quote?.form.cast;
  const models = useMemo(() => quote?.form.models ?? [], [quote]);
  // ★ R9 한 명 × 상품 둘 = 출연 판(모델을 고르지 않았으면 기본 모델 한 명이 출연 사람)
  const defId = models.find((m) => m.isDefault)?.id ?? null;
  const castPeople = useMemo(() => (people.length ? people : defId ? [defId] : []), [people, defId]);
  const photoMax = castForm ? (castPeople.length >= 2 ? castForm.limits.products : castForm.limits.soloProducts) : 1;
  const photos = useCfPhotos(photoMax, toast);
  const cast = useCfCast(castForm, models, castPeople, photos.photos);
  const product = cast.on ? null : photos.photos[0] ?? null;
  const soloPhoto = useCfSolo(product, castPeople[0]);   // ★ 1227 한 명 = 올린 사진을 바로 확인
  // ★ Codex 구현 1R #2 · 2R #1(같은 부류 · 구조) — 사진 목록이 확정되지 않은 동안(올리기 · 되살리기) 보내는 일(대본 짜기 · 시안 맡기기) 전부 잠금 · 판정 자리 = 이 값 하나
  const photosPending = photos.busy;
  const solo = people.length === 1 ? cfModelCardOf(models, people[0]) : null;
  // 막는 까닭(서버가 진실 · 화면은 보내기 전에 알림) = 목록에 없는 모델 · 한 사람 × 상한 넘는 사진 · 짝 읽는 중 · 쓸 수 없는 사진
  const pickWhy = models.length && people.some((id) => !models.some((m) => m.id === id)) ? `${CF_MODEL_GONE} 다시 골라 주세요`
    : !cast.on ? soloPhoto.why
    : castPeople.length < 2 && photos.photos.length > photoMax ? `한 사람은 상품 ${photoMax}개까지예요 · 모델을 더 고르거나 사진을 빼 주세요`
    : cast.reading ? '사진을 보고 짝을 채우는 중이에요'
    : cast.blocks[0] ?? (cast.cast ? '' : '출연을 다시 확인해 주세요');
  // 보내는 의뢰 = 의뢰 칸 + (출연 | 고른 한 명) · 글로 묶어 같은 값이면 같은 객체(판정 효과가 그릴 때마다 돌지 않게)
  const { model: _model, cast: _cast, ...briefBase } = brief;
  const reqKey = JSON.stringify({
    ...briefBase,
    ...(cast.on ? (cast.cast ? { cast: cast.cast } : {}) : solo && !solo.isDefault ? { model: solo.id } : {}),
  });
  const reqBrief = useMemo(() => JSON.parse(reqKey) as Brief, [reqKey]);

  const loadQuote = useCallback(async () => {
    setQuoteErr('');
    const r = await studioFetch('/api/video-cf/quote');
    if (r.ok) setQuote(r.data as Quote);
    else setQuoteErr(r.data?.error || '숏츠 CF 정보를 불러오지 못했어요.');
  }, []);
  const loadJobs = useCallback(async () => {
    // ★ C214 direct = 이 화면에서 열 수 없는 상품 CF 를 뺀 목록
    const r = await studioFetch('/api/video-cf/jobs?direct=1');
    if (r.ok && Array.isArray(r.data.jobs)) { setJobs(r.data.jobs); setLive(r.data.live === true); }
  }, []);
  useEffect(() => { void loadQuote(); void loadJobs(); }, [loadQuote, loadJobs]);

  const openJob = useCallback(async (id: string) => {
    const r = await studioFetch(`/api/video-cf/jobs/${id}`);
    if (!r.ok) { toast.error(r.data?.error || '영상을 불러오지 못했어요.'); return; }
    setConfirm(null);
    setHeard(false);   // 다시 연 영상 = 다시 듣고 확인
    setJob(r.data.job as Job);
  }, [toast]);
  // ★ C214 만드는 중이면 끝날 때까지 15초마다 다시 읽음(다른 화면에서 맡긴 영상도 끝나면 잠금이 풀림)
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => void loadJobs(), 15000);
    return () => clearInterval(t);
  }, [live, loadJobs]);

  // 고친 칸 다시 판정(AI 0 · 마지막 요청만 반영) · 출연 값이 아직 없으면(짝 읽는 중 · 막힘) 판정을 미룬다(잠금 = pickWhy)
  const hasProduct = !!product;
  const castPending = cast.on && !cast.cast;
  useEffect(() => {
    if (!plan) return;
    draftKey.current = newStudioAttempt();
    if (skipCheck.current) { skipCheck.current = false; return; }
    if (castPending) { checkSeq.current++; setChecking(false); return; }
    const seq = ++checkSeq.current;
    setChecking(true);
    const t = setTimeout(async () => {
      const r = await studioPost('/api/video-cf/check', { brief: reqBrief, plan, hasProduct, ...cfCastPhotos(reqBrief, photos.photos.map((p) => p.tempId)) });
      if (seq !== checkSeq.current) return;
      if (r.ok) { setFlags(r.data.flags || []); setSyllables(r.data.syllables || []); }
      else setFlags([{ field: '', code: r.data?.code || 'CHECK_FAILED', message: r.data?.error || '다시 판정하지 못했어요.', lock: true }]);
      setChecking(false);
    }, 500);
    return () => clearTimeout(t);
  }, [plan, reqBrief, hasProduct, castPending, photos.key]);

  // 진행 = 일 줄 상태를 직접 읽는다(5초)
  useEffect(() => {
    if (!job || !LIVE.includes(job.state)) return;
    const id = job.id;
    const t = setTimeout(async () => {
      const r = await studioFetch(`/api/video-cf/jobs/${id}`);
      setJob((cur) => (cur?.id !== id ? cur : r.ok ? (r.data.job as Job) : { ...cur }));
      if (r.ok && !LIVE.includes(r.data.job.state)) void loadJobs();
    }, 5000);
    return () => clearTimeout(t);
  }, [job, loadJobs]);

  // 재생 파일 = 인증 붙여 받아 화면 안 주소로(lib/video-cf 한 곳)
  const { url: shown, heardSha, setHeard } = useCfListen(job);
  const heard = !!heardSha;

  const setB = (patch: Partial<Brief>) => setBrief((b) => ({ ...b, ...patch }));
  const setCut = (i: number, patch: Partial<Cut>) => setPlan((p) => (p ? { ...p, cuts: p.cuts.map((c, k) => (k === i ? { ...c, ...patch } : c)) } : p));
  const setLine = (i: number, line: string) => setPlan((p) => (p ? { ...p, script: p.script.map((s, k) => (k === i ? { ...s, line } : s)) } : p));

  const removeProduct = () => { if (product) photos.remove(product.tempId); };
  const pickMall = async (picked: Parameters<typeof photos.mall>[0]) => {
    const slot = mall?.slot;
    setMall(null);
    const name = await photos.mall(picked, { slot });
    if (name && !brief.product.name.trim()) setB({ product: { ...brief.product, name: Array.from(name).slice(0, limits.productName ?? 30).join('') } });
  };

  const makePlan = async () => {
    if (photosPending) return;
    if (pickWhy) { toast.info(pickWhy); return; }
    setPlanning(true);
    const r = await studioPost('/api/video-cf/plan', { brief: reqBrief, hasProduct, ...cfCastPhotos(reqBrief, photos.photos.map((p) => p.tempId)) });
    setPlanning(false);
    if (!r.ok) { toast.error(r.data?.error || '대본을 짜지 못했어요.'); return; }
    skipCheck.current = true;
    checkSeq.current++;
    setChecking(false);
    setPlan(r.data.plan as Plan);
    setFlags(r.data.flags || []);
    setSyllables(r.data.syllables || []);
  };

  const submitDraft = async () => {
    setConfirm(null);
    if (!plan || photosPending) return;
    if (pickWhy && !soloPhoto.reading) { toast.info(pickWhy); return; }   // 한 명 사진 = 읽는 중이어도 맡길 수 있음(접수 문이 같은 판정 · 되살린 시안을 바로 확인하는 길)
    setSending(true);
    // 한 명 = 지금 요청 그대로(사진 하나 · productTempId) · 출연 = 사진 순서 = 상품 순서(productTempIds)
    const r = await studioPost('/api/video-cf/draft', cast.on
      ? { brief: reqBrief, plan, productTempIds: photos.photos.map((p) => p.tempId), attemptKey: draftKey.current }
      : { brief: reqBrief, plan, productTempId: product?.tempId, ...(product?.given ? { logoTempId: product.given.tempId } : {}), attemptKey: draftKey.current });
    setSending(false);
    if (!r.ok) { toast.error(r.data?.error || '시안을 맡기지 못했어요.'); return; }
    draftKey.current = newStudioAttempt();
    await openJob(String(r.data.jobId));
    void loadJobs();
  };

  const submitFinal = async () => {
    setConfirm(null);
    if (!job || !heardSha) return;
    const draftId = job.id;
    const attemptKey = (finalKeys.current[draftId] ||= newStudioAttempt());
    setSending(true);
    const r = await studioPost('/api/video-cf/final', { draftJobId: draftId, heard: true, draftSha: heardSha, attemptKey });
    setSending(false);
    if (!r.ok) { toast.error(r.data?.error || '마무리를 맡기지 못했어요.'); if (r.data?.code === 'VIDEO_DRAFT_CHANGED') await openJob(draftId); return; }
    delete finalKeys.current[draftId];
    await openJob(String(r.data.jobId));
    void loadJobs();
  };

  /** [고치기] · [다시 만들기] = 그 영상의 의뢰 · 대본 · 컷 · 모델 · 사진 · 짝을 편집 칸으로(★ C197 R10 사진 되살리기 · 보관 기간이 지났으면 false) */
  const loadIntoEditor = async (j: Job): Promise<boolean> => {
    const b = j.brief as (Brief & { photoCount?: number }) | null;
    if (b) {
      const { cast: c, model, photoCount: _n, ...rest } = b;
      setBrief(rest);
      setPeople(c ? c.people.map((p) => p.model) : model ? [model] : []);
    }
    if (j.plan) setPlan(j.plan);
    editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    cast.load(b?.cast);
    return photos.restore(j.id, b?.cast);
  };

  const download = () => { if (shown && job) downloadCf(shown, job.id); };

  const postSns = async () => {
    if (!job?.sha256) return;
    setSending(true);
    const r = await cfToSnsDraft(job, user?.company?.id, user?.id);
    setSending(false);
    if (!r.ok) { toast.error(r.message); return; }
    navigate('/sns');
  };

  const seek = (t: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, t - 0.5);
    void v.play().catch(() => undefined);
  };

  const ready = !!quote?.ready;
  const limits = quote?.form.briefLimits ?? {};
  const planLimits = quote?.form.planLimits ?? {};
  const briefFilled = !!(brief.brand.trim() && brief.industry && brief.product.name.trim() && brief.message.trim());
  const locked = flags.some((f) => f.lock) || !!pickWhy;
  const liveJob = live || (job && LIVE.includes(job.state)) || jobs.some((j) => LIVE.includes(j.state));
  const stepAt = job ? (job.stage === 'final' ? 3 : 2) : plan ? 1 : 0;
  const totalSyl = syllables.reduce((n, s) => n + s, 0);

  return (
    <ZoneFrame
      moduleId="video-studio"
      backTo="/video-studio"
      backLabel="영상 스튜디오로"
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
        facts: quote ? [{ label: '시안', value: `${quote.prices.draft} 크레딧` }, { label: '마무리', value: `${quote.prices.final} 크레딧` }] : [],
      }}
      blocks={[
        ...(quoteErr ? [{ text: quoteErr, actionLabel: '다시 불러오기', onAction: () => void loadQuote(), tone: 'rose' as const }] : []),
        ...(quote && !quote.ready ? [{ text: '숏츠 CF 는 준비 중이에요. 열리면 이 화면에서 바로 만들 수 있어요.' }] : []),
      ]}
      commitBar={
        <>
          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-600 break-keep">
            {pickWhy && <span className="text-rose-700 font-semibold">{pickWhy}</span>}
            {!plan
              ? !pickWhy && <span>대본 · 컷 짜기는 크레딧이 들지 않아요. 별표 칸만 채우면 돼요.</span>
              : <>
                  <span className="tabular-nums">대사 {totalSyl}음절</span>
                  {checking ? <span className="text-slate-400">다시 판정하는 중</span>
                    : pickWhy ? null
                    : locked ? <span className="text-rose-700 font-semibold">고칠 칸 {flags.filter((f) => f.lock).length}개</span>
                    : <span className="text-emerald-700 font-semibold">시안을 만들 수 있어요</span>}
                  {liveJob && <span className="text-slate-400">만드는 영상이 끝나면 다음 영상을 맡길 수 있어요</span>}
                  <span className="text-slate-400">저장된 영상에만 차감</span>
                </>}
          </div>
          {!plan ? (
            <button type="button" onClick={() => void makePlan()} disabled={!ready || planning || !briefFilled || !!pickWhy || photosPending} className="shrink-0 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold disabled:opacity-40">
              <Wand2 className="w-4 h-4" /> 대본 · 컷 짜기
            </button>
          ) : (
            <button type="button" onClick={() => setConfirm('draft')} disabled={!ready || locked || checking || sending || !!liveJob || photosPending} className="shrink-0 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-bold disabled:opacity-40">
              <Sparkles className="w-4 h-4" /> 시안 만들기 · {quote?.prices.draft ?? 0}크레딧
            </button>
          )}
        </>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
        <div className="space-y-4 min-w-0">
          {/* ③ 영상 — 진행 · 결과 · 다음 단추 */}
          {job && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 md:p-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${job.stage === 'final' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}`}>{job.stage === 'final' ? '마무리 1080p' : '시안 480p'}</span>
                <h2 className="text-[14px] font-bold text-slate-900">{job.step}</h2>
                <button type="button" onClick={() => setJob(null)} className="ml-auto text-slate-400 hover:text-slate-700" aria-label="영상 닫기"><X className="w-4 h-4" /></button>
              </div>

              {LIVE.includes(job.state) && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-6 text-center">
                  <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mx-auto mb-2" />
                  <p className="text-[14px] font-bold text-slate-900 break-keep">만드는 중이에요 · 몇 분 걸려요</p>
                  <p className="text-[12.5px] text-slate-600 mt-1 break-keep">화면을 떠나도 계속돼요. 다 만들면 오른쪽 목록에서 다시 열 수 있어요.</p>
                </div>
              )}

              {job.state === 'failed' && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 space-y-2">
                  <p className="text-[13px] font-bold text-rose-900 break-keep">{job.error?.message || '영상을 만들지 못했어요. 크레딧은 빠지지 않았어요.'}</p>
                  {job.checks?.gates.filter((g) => !g.ok).map((g) => (
                    <p key={g.gate} className="text-[12px] text-rose-800 break-keep"><b>{GATE_LABEL[g.gate] || g.gate}</b> · {g.notes.join(' · ') || '기준에 맞지 않아요'}</p>
                  ))}
                </div>
              )}

              {(job.hasFile || job.rejectedFile) && (
                <div className="flex flex-col sm:flex-row gap-4">
                  <div className="w-full sm:w-[220px] shrink-0 aspect-[9/16] rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center">
                    {shown
                      ? <video ref={videoRef} src={shown} controls playsInline className="w-full h-full object-contain" />
                      : <Loader2 className="w-6 h-6 animate-spin text-white/70" />}
                  </div>
                  <div className="min-w-0 flex-1 space-y-3">
                    {job.rejectedFile && (
                      <div>
                        <p className="text-[12.5px] font-semibold text-slate-700 mb-1.5">걸린 자리로 옮겨 보기</p>
                        <div className="flex flex-wrap gap-1.5">
                          {job.checks?.gates.filter((g) => !g.ok).flatMap((g) => g.at.map((t) => (
                            <button key={`${g.gate}-${t}`} type="button" onClick={() => seek(t)} className="h-8 px-3 rounded-lg border border-rose-200 bg-white text-[12px] font-semibold text-rose-800 hover:bg-rose-50">{GATE_LABEL[g.gate] || g.gate} {sec(t)}</button>
                          )))}
                        </div>
                        <p className="mt-1.5 text-[11.5px] text-slate-500 break-keep">검사에서 떨어진 시안은 이 화면에서만 볼 수 있어요.</p>
                      </div>
                    )}
                    {job.hasFile && job.checks && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {job.checks.gates.map((g) => (
                            <span key={g.gate} className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[12px] font-semibold ${g.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
                              {g.ok ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}{GATE_LABEL[g.gate] || g.gate}
                            </span>
                          ))}
                        </div>
                        {job.checks.lastCutSec != null && <p className="text-[12.5px] text-slate-700">마지막 컷 <b className="tabular-nums">{sec(job.checks.lastCutSec)}</b></p>}
                      </div>
                    )}
                    {job.hasFile && job.stage === 'draft' && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 space-y-2">
                        <p className="text-[12.5px] text-amber-900 break-keep"><Ear className="inline w-4 h-4 mr-1 -mt-0.5" />브랜드 이름은 귀로 확인해 주세요{job.checks?.ear.length ? `: ${job.checks.ear.join(' · ')}` : ''}{job.cast ? ' · 누가 무슨 말을 하는지 · 짝이 맞는지도 확인해 주세요' : ''}</p>
                        <button type="button" onClick={() => setHeard(!heard)} disabled={!shown} aria-pressed={heard} className={`inline-flex items-center gap-1.5 h-9 disabled:opacity-50 px-3.5 rounded-lg text-[12.5px] font-bold border ${heard ? 'bg-amber-500 border-amber-500 text-white' : 'bg-white border-amber-300 text-amber-900'}`}>
                          <Check className="w-4 h-4" /> 귀로 확인했어요
                        </button>
                        {job.draftExpiresAt && <p className="text-[11.5px] text-amber-800">마무리 기한 {new Date(job.draftExpiresAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>}
                      </div>
                    )}
                    {job.stage === 'draft' && <div className="mh mh-video"><CfMarks job={job} /></div>}
                    <div className="flex flex-wrap gap-2">
                      {job.hasFile && job.stage === 'draft' && (
                        <button type="button" onClick={() => setConfirm('final')} disabled={!heard || sending || !ready || !!liveJob} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-bold disabled:opacity-40">
                          <Film className="w-4 h-4" /> 마무리 · {quote?.prices.final ?? 0}크레딧
                        </button>
                      )}
                      {job.hasFile && job.stage === 'final' && (
                        <>
                          <button type="button" onClick={download} disabled={!shown} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-bold disabled:opacity-40"><Download className="w-4 h-4" /> 내려받기</button>
                          <button type="button" onClick={() => void postSns()} disabled={sending || !job.sha256} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-bold disabled:opacity-40"><Send className="w-4 h-4" /> SNS 로 게시</button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {!LIVE.includes(job.state) && job.plan && (
                <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-100">
                  <button type="button" onClick={() => void loadIntoEditor(job).then((ok) => { if (ok) setConfirm('draft'); })} disabled={sending || !ready || !!liveJob || photos.busy} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"><RotateCcw className="w-4 h-4" /> 다시 만들기</button>
                  <button type="button" onClick={() => void loadIntoEditor(job)} disabled={photos.busy} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"><Wand2 className="w-4 h-4" /> 고치기</button>
                </div>
              )}
            </section>
          )}

          {/* ① 의뢰 */}
          <section ref={editorRef} className="rounded-2xl border border-slate-200 bg-white p-4 md:p-5 space-y-4 scroll-mt-4">
            <div className="flex items-center gap-2">
              <Clapperboard className="w-4 h-4 text-indigo-600" />
              <h2 className="text-[14px] font-bold text-slate-900">CF 의뢰</h2>
              <span className="text-[11.5px] text-slate-400">15초 세로 영상 · {cast.on ? '함께 나온 사람들이 나눠 말해요' : '대사 세 줄'}</span>
            </div>
            <div>
              <p className="mb-1.5 text-[12.5px] font-semibold text-slate-700">업종<span className="text-rose-500">*</span></p>
              <ZoneSegmented ariaLabel="업종" value={brief.industry ?? ''} onChange={(id) => setB({ industry: id })}
                items={Object.entries(quote?.form.industries ?? {}).map(([id, label]) => ({ id, label }))} />
            </div>
            {/* ★ C195 진행자 모델(기본 = Ms.한줄 · 기본 = 의뢰 칸 없음) · 대본이 있는데 바꾸면 서버 잠금 깃발(PLAN_MODEL · CAST_CHANGED)이 다시 짜기로 닫는다
                ★ C197 얼굴 누름 = 넣기 · 빼기 · 주황 번호 = 마지막 컷에 서는 순서(R5) · 2명 이상 = 함께 나오는 영상 */}
            {models.length > 0 && (() => {
              const rec = quote?.recipes.find((r) => r.id === brief.recipeId) ?? null;
              const max = castForm?.limits.people.max ?? 1;
              const def = models.find((m) => m.isDefault) ?? null;
              const note = people.length >= 2 ? `${people.length}명이 함께 나와요 · 번호 순서대로 서요`
                : solo ? `${solo.name} · ${solo.tag}`
                : people.length ? `${CF_MODEL_GONE} 다시 골라 주세요`
                : `고르지 않으면 ${cfNameJosa(def?.name ?? '기본 모델', '가')} 진행해요${max > 1 ? ` · 여러 명을 고르면 ${max}명까지 함께 나와요` : ''}`;
              return (
                <div className="mh mh-video">
                  <p className="mb-1.5 text-[12.5px] font-semibold text-slate-700">진행자 모델 <span className="font-normal text-slate-400">{note}</span></p>
                  <CfModelGrid compact models={models} picks={people} max={max}
                    onToggle={(id) => setPeople((p) => cfTogglePick(p, id, max))}
                    blocked={(m) => (cfMinorClinic(m, brief.industry, rec) ? CF_MINOR_CLINIC : null)} />
                </div>
              );
            })()}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="브랜드" required value={brief.brand} max={limits.brand} onChange={(v) => setB({ brand: v })} />
              <Field label="제품 이름" required value={brief.product.name} max={limits.productName} onChange={(v) => setB({ product: { ...brief.product, name: v } })} />
              <div className="sm:col-span-2"><Field label="꼭 할 말" required value={brief.message} max={limits.message} placeholder="이 영상으로 전하고 싶은 한 가지" onChange={(v) => setB({ message: v })} /></div>
              <div className="sm:col-span-2"><Field label="제품 쓰임" value={brief.product.use} max={limits.productUse} onChange={(v) => setB({ product: { ...brief.product, use: v } })} /></div>
              <Field label="행사" value={brief.event.what} max={limits.what} onChange={(v) => setB({ event: { ...brief.event, what: v } })} />
              <Field label="혜택" value={brief.event.benefit} max={limits.benefit} hint="비워 두면 대사에 행사 말을 넣지 않아요" onChange={(v) => setB({ event: { ...brief.event, benefit: v } })} />
              <Field label="기간" value={brief.event.period} max={limits.period} onChange={(v) => setB({ event: { ...brief.event, period: v } })} />
              <Field label="말투" value={brief.tone} max={limits.tone} placeholder="예: 밝고 담백하게" onChange={(v) => setB({ tone: v })} />
              <div className="sm:col-span-2"><Field label="장소" value={brief.place} max={limits.place} onChange={(v) => setB({ place: v })} /></div>
            </div>
            {cast.on && castForm ? (
              <div className="mh mh-video">
                <CfCastBoard form={castForm} models={models} people={castPeople} photos={photos} cast={cast} maxPhotos={photoMax} disabled={planning}
                  onPeople={() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} onMall={(slot, max) => setMall({ slot, max })} />
              </div>
            ) : (
              <div>
                <p className="mb-1.5 text-[12.5px] font-semibold text-slate-700">제품 사진 <span className="font-normal text-slate-400">고르면 영상 속 제품이 사진과 같아져요</span></p>
                {/* 바꾸기 = 그 자리 바꿔 끼움(상한 2 여도 덧붙지 않음) · ★ R9 상품 하나 더 = 덧붙임 → 사진 둘 = 출연 판(둘째를 빼면 이 칸으로 돌아옴) */}
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void photos.upload(f, { swapId: product?.tempId }); }} />
                <input ref={moreRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void photos.upload(f); }} />
                {product ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-3 rounded-xl border border-slate-200 p-2 pr-3">
                      {product.preview ? <img src={product.preview} alt="제품 사진" className="w-14 h-14 rounded-lg object-cover bg-slate-100" /> : <span className="w-14 h-14 rounded-lg bg-slate-100 inline-flex items-center justify-center text-slate-400"><ImagePlus className="w-5 h-5" /></span>}
                      <button type="button" onClick={() => fileRef.current?.click()} disabled={photos.busy} className="text-[12.5px] font-semibold text-indigo-700 hover:underline disabled:opacity-50">바꾸기</button>
                      <button type="button" onClick={removeProduct} className="text-[12.5px] font-semibold text-slate-500 hover:underline">빼기</button>
                    </div>
                    {/* ★ Codex R9 1R #1 — 한 사람 예시 시안을 고치는 중(예시 표시가 있고 그 예시가 한 사람)이면 안 보임(서버 = 한 사람 예시 × 출연 거절 · readCfBrief) */}
                    {castForm && castForm.limits.soloProducts >= 2 && castPeople.length === 1 && !quote?.recipes.some((r) => r.id === brief.recipeId && !r.cast) && (
                      <button type="button" onClick={() => moreRef.current?.click()} disabled={photos.busy} title="입는 상품 하나와 드는 상품 하나까지 함께 나와요"
                        className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                        {photos.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} 상품 하나 더
                      </button>
                    )}
                    {/* ★ C214 상품만 남긴 사진 되돌리기 · 로고가 작게 찍혔을 때 로고 사진 */}
                    <div className="mh mh-video w-full space-y-2"><CfTidyNote photo={product} photos={photos} disabled={planning} /><CfLogoSlot photo={product} photos={photos} disabled={planning} /></div>
                  </div>
                ) : (
                  <button type="button" onClick={() => fileRef.current?.click()} disabled={photos.busy} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                    {photos.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />} 사진 올리기
                  </button>
                )}
              </div>
            )}
          </section>

          {/* ② 대본 · 컷 */}
          {plan && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 md:p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[14px] font-bold text-slate-900">대본 · 컷</h2>
                <button type="button" onClick={() => void makePlan()} disabled={!ready || planning || !briefFilled || photosPending} className="ml-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"><Wand2 className="w-3.5 h-3.5" /> 다시 짜기 · 0크레딧</button>
              </div>

              {flags.length > 0 && (
                <ul className="space-y-1.5">
                  {flags.map((f, i) => (
                    <li key={`${f.code}-${f.field}-${i}`} className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] break-keep ${f.lock ? 'bg-rose-50 text-rose-900' : 'bg-amber-50 text-amber-900'}`}>
                      <b className="shrink-0">{f.field ? fieldLabel(f.field) : '판정'}</b>
                      <span className="min-w-0 flex-1">{f.message}</span>
                      {f.notNumber && (
                        <button type="button" onClick={() => setPlan((p) => (p ? { ...p, notNumbers: [...p.notNumbers, f.notNumber!] } : p))} className="shrink-0 h-7 px-2.5 rounded-md border border-current/30 bg-white text-[11.5px] font-bold">숫자가 아니에요</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <Field label="한 줄 콘셉트" value={plan.concept} max={planLimits.concept} onChange={(v) => setPlan({ ...plan, concept: v })} />

              <div className="space-y-2">
                <p className="text-[12.5px] font-semibold text-slate-700">대사 <span className="font-normal text-slate-400">숫자 · 영문 · 기호는 읽는 소리대로 한글로</span></p>
                {plan.script.map((s, i) => (
                  <div key={i} className="flex items-center gap-2">
                    {/* ★ C197 출연 대본 = 그 줄을 말하는 사람(by · 번호 = 출연 번호) */}
                    <span className="shrink-0 w-16 text-[12px] font-semibold text-slate-500 break-keep">{i + 1}줄{s.by && castForm ? ` · ${castForm.calls[cast.calls[s.by - 1]]?.ko ?? `${s.by}번`}` : ''}</span>
                    <input value={s.line} maxLength={planLimits.line} onChange={(e) => setLine(i, e.target.value)} className={INPUT} />
                    <span className="shrink-0 w-14 text-right text-[12px] text-slate-500 tabular-nums">{syllables[i] ?? 0}음절</span>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <p className="text-[12.5px] font-semibold text-slate-700">컷</p>
                {plan.cuts.map((c, i) => (
                  <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-600">
                      <b className="text-slate-900">컷 {i + 1}</b>
                      <span className="tabular-nums">{c.t0} ~ {c.t1}초</span>
                      <span>{SHOT_LABEL[c.shot] || c.shot} · {POV_LABEL[c.pov] || c.pov}</span>
                      {/* ★ C197 컷에 나오는 사람 얼굴(출연 번호) */}
                      {c.who?.length ? (
                        <span className="inline-flex items-center gap-1" aria-label={`나오는 사람 ${c.who.join(', ')}번`}>
                          {c.who.map((n) => { const m = cfModelCardOf(models, castPeople[n - 1]); return m ? <img key={n} src={cfModelImg(m, 'card')} alt="" className="w-6 h-6 rounded-full object-cover object-top ring-2 ring-white" /> : <span key={n} className="w-6 h-6 rounded-full bg-slate-200 text-[10px] font-bold inline-flex items-center justify-center">{n}</span>; })}
                        </span>
                      ) : null}
                      <span className="ml-auto text-slate-400">{c.speaks ? `대사 ${c.speaks}줄` : '말 없음'}</span>
                    </div>
                    <input value={c.action} maxLength={planLimits.action} onChange={(e) => setCut(i, { action: e.target.value })} placeholder="동작" aria-label={`컷 ${i + 1} 동작`} className={INPUT} />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input value={c.left} maxLength={planLimits.hand} onChange={(e) => setCut(i, { left: e.target.value })} placeholder="왼손" aria-label={`컷 ${i + 1} 왼손`} className={INPUT} />
                      <input value={c.right} maxLength={planLimits.hand} onChange={(e) => setCut(i, { right: e.target.value })} placeholder="오른손" aria-label={`컷 ${i + 1} 오른손`} className={INPUT} />
                      {/* 출연 컷 = 제품 자리는 출연 짝대로(서버 값 · 고치지 않음) */}
                      {c.who?.length
                        ? <span className={`${INPUT} inline-flex items-center text-slate-500`} aria-label={`컷 ${i + 1} 제품 자리`}>제품 · {castForm?.spotLabel ?? '출연 짝대로'}</span>
                        : (
                          <select value={c.product} onChange={(e) => setCut(i, { product: e.target.value })} aria-label={`컷 ${i + 1} 제품 자리`} className={INPUT}>
                            {SPOTS.map(([id, label]) => <option key={id} value={id}>제품 · {label}</option>)}
                          </select>
                        )}
                    </div>
                  </div>
                ))}
              </div>

              {/* ★ C210 출연 대본 = 사람마다 입을 옷(AI 가 정함 · 고치면 그대로 입고 나옴) · 옷 칸이 없는 옛 출연 대본 = 고정 의상(고쳐도 영상에 안 들어감 = 읽기만) */}
              {plan.outfits && (
                <div className="space-y-2">
                  <p className="text-[12.5px] font-semibold text-slate-700">입을 옷 <span className="font-normal text-slate-400">상품 말고 함께 입을 옷 · AI가 분위기에 맞춰 골랐어요</span></p>
                  {plan.outfits.map((o, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <span className="shrink-0 w-16 text-[12px] font-semibold text-slate-500 break-keep">{castForm?.calls[cast.calls[i]]?.ko ?? `${i + 1}번`}</span>
                      <input value={o.text} maxLength={planLimits.outfit} aria-label={`${castForm?.calls[cast.calls[i]]?.ko ?? `${i + 1}번`} 입을 옷`} onChange={(e) => setPlan({ ...plan, outfits: plan.outfits!.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)) })} className={INPUT} />
                    </div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {plan.outfits ? null : plan.castKey
                  ? <div className="min-w-0"><p className="mb-1 text-[12.5px] font-semibold text-slate-700">의상</p><p className="min-h-10 px-3 py-2.5 rounded-lg bg-slate-50 text-[13px] leading-5 text-slate-600 break-keep">{plan.outfit} · 다시 짜기를 누르면 사람마다 옷을 정해요</p></div>
                  : <Field label="의상" value={plan.outfit} max={planLimits.outfit} onChange={(v) => setPlan({ ...plan, outfit: v })} />}
                <Field label="장소" value={plan.place} max={planLimits.place} onChange={(v) => setPlan({ ...plan, place: v })} />
              </div>
            </section>
          )}
        </div>

        {/* 최근 영상 */}
        <aside className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2 lg:sticky lg:top-4">
          <h2 className="text-[13.5px] font-bold text-slate-900">최근 영상</h2>
          {jobs.length === 0 && <p className="text-[12.5px] text-slate-500 break-keep">아직 만든 영상이 없어요. 의뢰를 채우고 대본부터 짜 보세요.</p>}
          {jobs.map((j) => (
            <button key={j.id} type="button" onClick={() => void openJob(j.id)} className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${job?.id === j.id ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200 hover:bg-slate-50'}`}>
              <span className="flex items-center gap-2">
                <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded ${j.stage === 'final' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{j.stage === 'final' ? '마무리' : '시안'}</span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-slate-800">{j.brief?.product.name || j.brief?.brand || '숏츠 CF'}</span>
              </span>
              <span className={`block mt-1 text-[11.5px] ${j.state === 'failed' ? 'text-rose-700' : j.state === 'saved' ? 'text-emerald-700' : 'text-slate-500'}`}>{j.step} · {new Date(j.createdAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
            </button>
          ))}
        </aside>
      </div>

      <CreditConfirmModal
        open={confirm !== null && (confirm !== 'final' || heard)}
        source={confirm === 'final' ? 'video-cf-final' : 'video-cf-draft'}
        costOverride={confirm === 'final' ? quote?.prices.final : quote?.prices.draft}
        description={confirm === 'final'
          ? (job?.finalNote ?? '시안과 같은 대본 · 컷으로 1080p 영상을 만들어요. 몇 분 걸리고, 저장된 영상에만 차감돼요.')
          : `15초 세로 영상 시안(480p)을 만들어요. 몇 분 걸리고, 검사를 통과해 저장된 시안에만 차감돼요.${cast.cast && castForm && cast.cast.products.length ? ` 짝 · ${cfPairLine(castForm, cast.cast, cast.answers)}` : ''}`}
        onConfirm={() => void (confirm === 'final' ? submitFinal() : submitDraft())}
        onCancel={() => setConfirm(null)}
      />

      <MallProductPickerModal open={mall !== null} onClose={() => setMall(null)} max={mall?.max ?? 1} confirmLabel="상품 넣기" onPick={(p) => void pickMall(p)} />

      {planning && (
        <div ref={busyRef} tabIndex={-1} className="fixed inset-0 z-[2500] flex items-center justify-center bg-slate-900/60 px-4 outline-none" role="status" aria-live="polite">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl px-6 py-6 text-center">
            <Loader2 className="w-9 h-9 animate-spin text-indigo-600 mx-auto mb-3" />
            <p className="text-[15px] font-bold text-slate-900 break-keep">대본과 컷을 짜고 있어요</p>
            <p className="text-[13px] text-slate-600 mt-1.5">창을 닫지 마세요</p>
          </div>
        </div>
      )}
    </ZoneFrame>
  );
}
