/**
 * VideoStudioPage.tsx — ★ 1208 C182 영상 스튜디오(설계서 docs/2026-12-08-c182-video-studio-design.md §4 · 목업 docs/mockups/video-studio-start)
 *   첫 화면(★ C214 설계 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §8) = 「사람이 나오나」 로 묶은 두 묶음
 *     모델이 말하는 CF(예시 보고 · 모델 보고) | 상품만 나오는 CF(상품 사진으로) → 내 영상 띠(최근 다섯) → 「그 밖에」(직접 쓰기 /image-studio/shorts-cf · 음원 스튜디오)
 *   ★ C214 상품 CF(goods) = 사진 한 장 + 목소리 · 음악 → 대본 확인 → 초안(로고 나란히 · 음악 바꾸기) → 완성 · 같은 창 · 같은 걸음
 *   ★ C210 모델 2명 이상(4명까지) = 예시 없이 여러 명 만들기(업종 · 모델마다 상품 칸 하나 · 옷은 AI) · 1명 = 예시 창
 *   ★ C224 예시 = 한줄 브랜드 영상 · 예시에 나온 모델이 골라진 채 만들기 · 여럿이 나오는 예시(shows cast) = 그 모델들이 골라진 채 여러 명 만들기 · 상품 CF 예시 여섯 = 만들기 판 왼쪽
 *   예시 창 = 목록 → 보기(소리) → 만들기(빈칸만) → 대본 확인(무료 · /plan · /check) → 진행(/jobs/:id) → 결과(귀 확인 → /final)
 *   판정 · 칸 꼴 · 예시(레시피) · 브랜드 미리 채움 = 서버 /api/video-cf/quote 하나 · 화면은 그리기만.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, ChevronLeft, Clapperboard, Download, ImagePlus, Loader2, Play, Send, ShoppingBag, Sparkles, VolumeX } from 'lucide-react';
import ZoneFrame from '../components/zone/ZoneFrame';
import ZoneSegmented from '../components/zone/ZoneSegmented';
import CreditConfirmModal from '../components/credit/CreditConfirmModal';
import HubModal from '../components/make/hub/HubModal';
import { HubProductCfCard, HubVideoExampleCard, HubVideoStrip, MutedLoop, bgUrl, type MinePhase } from '../components/make/hub/HubCards';
import { MinePagerModal, fmtDate } from '../components/make/HomeParts';
import MallProductPickerModal, { type PickedMallProduct } from '../components/dm/MallProductPickerModal';
import { useToast } from '../components/ToastProvider';
import { useAuthStore } from '../stores/authStore';
import { studioFetch, studioPost, newStudioAttempt } from '../lib/studio-api';
import {
  CF_GATE_LABEL, CF_KIDS_PROMO, CF_LIVE, CF_MINOR_CLINIC, CF_MODEL_GONE, cfCastPhotos, cfDraftWait, cfElapsed, cfLineWord, cfMinorClinic, cfModelCardOf, cfNameJosa, cfModelImg, cfToSnsDraft, downloadCf, isCfLive, useCfListen,
  type CfBrief, type CfFlag, type CfJob, type CfMusic, type CfPlan, type CfQuote, type CfRecipe, type CfShow,
} from '../lib/video-cf';
import { CfModelGrid, HubModelCard, cfTogglePick } from '../components/make/hub/CfModelGrid';
import { CfCastBoard, CfLineup, CfLogoSlot, CfTidyNote, cfPairLine, useCfCast, useCfPhotos, useCfSolo } from '../components/make/hub/CfCastBoard';
import { CfLookPick, CfMarks, CfMusicPick, CfProductBoard, CfShowBoard, CfSoundSwap, CfVoicePick, type CfLook, type MusicValue } from '../components/make/hub/CfProductParts';
import '../styles/make-hub.css';

// ★ 1219 C195 models = 모델 창(띠 + 얼굴 격자) · model = 모델 상세(두 칸 그림 · 이 모델로 만들기)
type Step = 'models' | 'model' | 'list' | 'view' | 'make' | 'script' | 'job';
// ★ C210 place = 여러 명 만들기만 · use · what · tone = 직접 쓰기로 만든 초안을 다시 만들 때만 보임(적은 말을 몰래 빼지 않게)
type Form = { brand: string; product: string; say: string; benefit: string; period: string; place: string; use: string; what: string; tone: string };
type MoreKey = 'use' | 'what' | 'tone';
type MineFilter = 'all' | 'final' | 'draft';

const EMPTY_FORM: Form = { brand: '', product: '', say: '', benefit: '', period: '', place: '', use: '', what: '', tone: '' };
const MORE: Array<[MoreKey, string, string]> = [['use', '제품 쓰임', 'productUse'], ['what', '행사', 'what'], ['tone', '말투', 'tone']];
/** 서버 /jobs = 최근 20개(listVideoJobs 기본값) · 이만큼 오면 「최근 N편」으로 적는다(전체 수를 지어내지 않음) */
const LIST_CAP = 20;
const DRAFT_STEPS: Array<[string, string]> = [['대본 · 화면 지시 쓰기', '몇 초'], ['말하는 영상 만들기', '가장 오래 걸려요'], ['소리 · 글자 확인', '몇 초']];
/** ★ C214 상품 CF 초안(소리를 먼저 만들고 화면을 맡김) */
const GOODS_STEPS: Array<[string, string]> = [['나레이션 · 음악 만들기', '몇 분'], ['상품 장면 만들기', '가장 오래 걸려요'], ['화면 · 로고 확인하고 소리 얹기', '몇 분']];
const FINAL_STEPS: Array<[string, string]> = [['1080p 완성본 만들기', ''], ['확인 뒤 저장', '']];
/** 진행 칸 = 일 줄 상태 그대로(초안: 지시 쓰기 · 엔진 · 검사 / 완성: 만들기 · 저장) */
function progressAt(j: CfJob): number {
  if (j.stage === 'final') return j.state === 'checking' || j.state === 'finishing' ? 1 : 0;
  return j.state === 'submitted' ? 1 : j.state === 'checking' || j.state === 'finishing' ? 2 : 0;
}
/** 예시 대사 k 가 켜지는 구간 = 그 줄을 말하는 컷 시작 ~ 다음 말하는 컷 시작(마지막 줄 = 그 컷 끝) · 줄 수 = 그 예시의 줄 수(★ C197) */
function lineSpans(r: CfRecipe | CfShow): Array<[number, number]> {
  if ('kind' in r) return r.lines.map((l, i) => [l.at, r.lines[i + 1]?.at ?? 15]);   // ★ C224 보기만 하는 예시 = 줄마다 시작 시각
  const sp = r.cuts.filter((c) => c.speaks).sort((a, b) => a.t0 - b.t0);
  return r.sample.lines.map((_, k) => {
    const i = sp.findIndex((c) => c.speaks === k + 1);
    return i < 0 ? [-1, -1] : [sp[i].t0, sp[i + 1] ? sp[i + 1].t0 : sp[i].t1];
  });
}
const clock = (t: number) => `0:${String(Math.max(0, Math.floor(t))).padStart(2, '0')}`;
const titleOf = (j: CfJob) => j.title || j.brief?.product.name || j.brief?.brand || '숏츠 CF';
const isGoods = (j: CfJob) => j.format === 'product';
const stateOf = (j: CfJob) => (j.state === 'saved' ? (j.stage === 'final' ? '완성' : '초안') : j.state === 'failed' ? '못 만듦' : '만드는 중');
const tileOf = (j: CfJob) => (j.state === 'saved' ? j.stage : j.state === 'failed' ? 'failed' : 'live');
/** 같은 영상의 두 값 중 반영할 값 = 일 상태는 한 방향(queued → submitting → submitted → checking → finishing → 끝 · 서버 move 가 앞으로만)이라
 *  늦게 온 앞 단계 값으로 되돌리지 않는다(목록 · 상세 · 열기 응답 순서와 무관 · 같은 단계면 나중 값 · Codex 코드 7R · 10R) */
const stageRank = (j: CfJob) => (isCfLive(j) ? CF_LIVE.indexOf(j.state) : CF_LIVE.length);
const laterOf = (known: CfJob | undefined, next: CfJob): CfJob => (known && stageRank(known) > stageRank(next) ? known : next);
/** 그 줄 아래에 보이는 깃발 = 대사 줄 · ★ C210 사람마다 입을 옷 줄(입는 상품이 바뀐 것은 줄에서 못 품) */
const onLine = (f: CfFlag) => (f.field.startsWith('script.') && f.code !== 'SCRIPT_CUT') || (f.field.startsWith('outfits.') && f.code !== 'CAST_OUTFIT_CHANGED');
/** 대본 줄 칸에서 고칠 수 있는 깃발(줄 글 · 대본 전체 · 입을 옷) — 그 밖(컷 · 말하는 컷 번호 · 의상 · 장소 · 사진)은 다시 쓰기만 */
const lineFixable = (f: CfFlag) => f.field === 'script' || onLine(f);

function Fld({ id, label, opt, value, max, placeholder, hint, onChange }: {
  id: string; label: string; opt?: boolean; value: string; max?: number; placeholder?: string; hint?: string; onChange: (v: string) => void;
}) {
  return (
    <div className="mh-vfl">
      <label htmlFor={id}>{label}{opt && <em>있으면</em>}{max ? <small>{Array.from(value).length}/{max}</small> : null}</label>
      <input id={id} value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {hint && <span className="mh-hint">{hint}</span>}
    </div>
  );
}

/** 예시 목록 카드 = 멈춘 첫 그림 · 올리거나 초점이 오면 소리 없이 재생 · 누르면 소리와 함께 보기 */
function ExampleCard({ url, labels, ind, i, onOpen }: { url: string; labels: { brand: string; kind: string; item: string }; ind: string; i: number; onOpen: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const play = () => { const v = ref.current; if (v) { v.muted = true; void v.play().catch(() => undefined); } };
  const stop = () => ref.current?.pause();
  return (
    <button type="button" className="mh-vc ex" style={{ animationDelay: `${i * 45}ms` }}
      onClick={onOpen} onMouseEnter={play} onMouseLeave={stop} onFocus={play} onBlur={stop}>
      <div className="mh-im">
        <video ref={ref} src={`${url}#t=1.5`} muted loop playsInline preload="metadata" />
        <span className="mh-ind">{ind} 예시</span>
        <div className="mh-pl" aria-hidden="true"><span><Play className="w-5 h-5" fill="currentColor" /></span></div>
      </div>
      {/* ★1209 큰 글씨 = 무슨 CF 인가 · 브랜드는 가상이라고 작게(실제 입점 브랜드로 보이지 않게 · Harold) */}
      <div className="mh-in"><b>{labels.kind}</b><span>가상 브랜드 {labels.brand} · {labels.item}</span></div>
    </button>
  );
}

export default function VideoStudioPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const user = useAuthStore((s) => s.user);
  const reduced = useMemo(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, []);

  const [quote, setQuote] = useState<CfQuote | null>(null);
  const [quoteErr, setQuoteErr] = useState('');
  // 영상마다 값 하나(byId) = 목록 줄 · 연 영상 · 잠금 · 내 영상 카드가 모두 이 값을 id 로 읽어 그린다 · 들어오는 값은 merge 한 곳(laterOf) · Codex 코드 8R · 9R
  const [byId, setById] = useState<Record<string, CfJob>>({});
  const [listIds, setListIds] = useState<string[]>([]);
  const [jobsPhase, setJobsPhase] = useState<MinePhase>('loading');
  const [hasJobs, setHasJobs] = useState(false);

  const [exOpen, setExOpen] = useState(false);
  const [mineOpen, setMineOpen] = useState(false);
  const [step, setStep] = useState<Step>('list');
  const [ind, setInd] = useState('');
  const [recipeId, setRecipeId] = useState('');
  const [showId, setShowId] = useState('');   // ★ C224 보는 중인 「여럿이 나오는 예시」(없음 = 레시피 예시)
  const [lineOn, setLineOn] = useState(-1);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  // ★ C210 여러 명 = 넣을 칸(slot) · 그 칸에 더 넣을 수 있는 수 / 한 사람 예시 = 한 장(칸 없음)
  const [mall, setMall] = useState<{ slot?: string | null; max: number } | null>(null);
  // ★ C210 여러 명 만들기의 업종 · 직접 쓰기 초안에서 온 칸
  const [castInd, setCastInd] = useState('');
  const [more, setMore] = useState<MoreKey[]>([]);
  const [brief, setBrief] = useState<CfBrief | null>(null);
  const [plan, setPlan] = useState<CfPlan | null>(null);
  const [flags, setFlags] = useState<CfFlag[]>([]);
  const [planning, setPlanning] = useState(false);
  const [checking, setChecking] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // 유료 확인 창 = 연 순간의 대상을 들고 간다(완성 = 귀로 확인한 그 초안 id · 뒤에서 화면 영상이 바뀌어도 그 초안만 · Codex 코드 2R)
  const [confirm, setConfirm] = useState<{ kind: 'draft' } | { kind: 'final'; draftId: string; sha: string; note: string | null } | null>(null);
  // 목록이 방금 접수를 아직 못 봄(접수 응답 뒤 · 성공 · 실패 모두) = 그 뒤 시작한 목록 읽기가 성공할 때까지 15초 갱신(잠금과 무관)
  const [recheck, setRecheck] = useState(false);
  const [sending, setSending] = useState(false);
  const [mf, setMf] = useState<MineFilter>('all');
  const [mq, setMq] = useState('');
  const [ms, setMs] = useState('new');
  // ★ C195 고른 모델(빈 = 기본) · 상세로 본 모델 · 모델 창 띠 · 고른 뒤 돌아갈 곳(입구 = 예시 목록 · 만들기 = 만들기 그대로)
  // ★ C210 picks = 번호 순서(4명까지) · 2명 이상 = 여러 명 만들기(예시 없음 · C197 R11 을 바꿈) · 한 명 = picks[0]
  const [picks, setPicks] = useState<string[]>([]);
  const [peekId, setPeekId] = useState('');
  const [band, setBand] = useState('');
  const [pickBack, setPickBack] = useState<'list' | 'make'>('list');
  // ★ C214 상품만 나오는 CF 를 만드는 중(모델 · 예시 없음) · 목소리(undefined = 아직 안 고름 = 첫 목소리) · 음악(song = 노래)
  const [goods, setGoods] = useState(false);
  const [voicePick, setVoicePick] = useState<string | null | undefined>(undefined);
  const [music, setMusic] = useState<{ value: CfMusic; song: boolean }>({ value: 'auto', song: false });
  const [look, setLook] = useState<CfLook>('move');   // ★ C224 연출(처음 값 = 재료가 움직이는 CF)
  const [swapping, setSwapping] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  // 초안 열쇠 = 대본 하나에 하나(바꾸는 자리 = 대본 판정 효과 한 곳 · 같은 대본은 몇 번 눌러도 같은 일 · Codex 코드 6R) · 완성 열쇠 = 초안마다
  const draftKey = useRef(newStudioAttempt());
  const finalKeys = useRef<Record<string, string>>({});
  const skipCheck = useRef(false);
  const checkSeq = useRef(0);
  const planSeq = useRef(0);
  const stepNow = useRef(step);   // 대본 답이 왔을 때의 화면(부른 화면을 떠났으면 그 답은 버림 · Codex C210 구현 1R #4)
  stepNow.current = step;
  const jobSeq = useRef(0);
  const listSeq = useRef(0);
  const jobs = useMemo(() => listIds.flatMap((id) => byId[id] ?? []), [listIds, byId]);
  const job = openId ? byId[openId] ?? null : null;
  // ★ C214 재생 파일 · 귀 확인(확인한 파일의 지문 = heardSha) = 공용 훅 하나
  const { url: video, heardSha, setHeard } = useCfListen(job);
  const heard = !!heardSha;

  // ★ C210 한 사람 예시만(여러 명 = 예시 없이 만듦)
  const recipes = useMemo(() => (quote?.recipes ?? []).filter((r) => !r.cast), [quote]);
  const recipe = recipes.find((r) => r.id === recipeId) ?? null;
  const models = useMemo(() => quote?.form.models ?? [], [quote]);
  /** 만들 모델(한 명) = 고른 모델 · ★ C224 안 골랐으면 그 예시에 나온 모델(빈 = 기본 모델) */
  const sampleModel = !goods && recipe?.sample.model && models.some((m) => m.id === recipe.sample.model) ? recipe.sample.model : '';
  const modelId = picks.length === 1 ? picks[0] : picks.length ? '' : sampleModel;

  // ★ C210 여러 명(2명 이상) = 출연 · 상품 사진(한 명 예시도 이 목록 하나) · 짝 · 부르는 말 = CfCastBoard
  const castForm = quote?.form.cast;
  const many = !!castForm && picks.length >= 2;
  const photoMax = many ? castForm.limits.products : 1;
  const photos = useCfPhotos(photoMax, toast);
  const cast = useCfCast(castForm, models, many ? picks : [], many ? photos.photos : []);
  const photo = many ? null : photos.photos[0] ?? null;

  // ★ 1227 한 명 = 올린 사진을 바로 확인(대본을 다 쓴 뒤에 막히지 않게)
  const solo = useCfSolo(photo, modelId || undefined);

  const loadQuote = useCallback(async () => {
    setQuoteErr('');
    const r = await studioFetch('/api/video-cf/quote');
    if (r.ok) setQuote(r.data as CfQuote);
    else setQuoteErr(r.data?.error || '영상 스튜디오 정보를 불러오지 못했어요.');
  }, []);
  /** 서버에서 받은 영상 값(목록 · 상세 모두) = 이 한 곳으로 byId 에 반영(응답 순서와 무관 · 끝난 값은 되돌리지 않음) */
  const merge = useCallback((list: CfJob[]) => setById((m) => {
    const n = { ...m };
    for (const j of list) n[j.id] = laterOf(m[j.id], j);
    return n;
  }), []);
  // 목록 = 마지막으로 시작한 읽기의 응답만 반영(늦게 온 앞 응답이 새 목록 · 상태를 덮지 않게 · Codex 코드 3R)
  const loadJobs = useCallback(async () => {
    const n = ++listSeq.current;
    setJobsPhase('loading');
    const r = await studioFetch('/api/video-cf/jobs');
    if (n !== listSeq.current) return;
    if (r.ok && Array.isArray(r.data.jobs)) {
      const list = r.data.jobs as CfJob[];
      merge(list); setListIds(list.map((j) => j.id));
      setHasJobs(true); setJobsPhase('ok'); setRecheck(false);
    } else setJobsPhase('failed');
  }, [merge]);
  useEffect(() => { void loadQuote(); void loadJobs(); }, [loadQuote, loadJobs]);

  // 목록에 만드는 중인 영상이 있거나 접수 결과를 모르면 15초마다 다시 읽는다(창을 닫아도 내 영상 카드가 따라옴 · 읽기 실패 뒤에도 이어서)
  // 효과는 「읽어야 하나」 참 · 거짓에만 묶는다(5초 상세 반영으로 목록 배열이 바뀌어도 15초 타이머가 다시 시작되지 않게 · Codex 코드 7R)
  const needList = recheck || jobs.some(isCfLive);
  useEffect(() => {
    if (jobsPhase === 'loading' || !needList) return;
    const t = window.setTimeout(() => void loadJobs(), 15000);
    return () => window.clearTimeout(t);
  }, [needList, jobsPhase, loadJobs]);
  /** 유료 접수 응답 뒤(성공 · 실패) = 새 읽기를 시작(앞 읽기는 버려짐) · 그 뒤 읽기의 성공까지 갱신 */
  const recheckJobs = () => { setRecheck(true); void loadJobs(); };

  // 연 영상의 진행 = 만드는 중인 동안 일 줄 상태를 직접 읽는다(한 번 읽고 5초 뒤 다음 · 읽기 실패해도 이어서 · 끝난 값이 어디서 오든 byId 가 끝이면 멈춤)
  // 읽기 · 다음 예약은 이 효과 한 번의 것(정리되면 그 응답은 반영 · 예약 모두 건너뜀 → 영상을 바꿔 열어도 읽기 줄은 늘 하나 · Codex 코드 10R)
  const jobLive = isCfLive(job);
  useEffect(() => {
    if (!openId || !jobLive) return;
    let alive = true;
    let t = 0;
    const poll = async () => {
      const r = await studioFetch(`/api/video-cf/jobs/${openId}`);
      if (!alive) return;
      if (r.ok) { merge([r.data.job as CfJob]); if (!isCfLive(r.data.job)) { void loadJobs(); return; } }
      t = window.setTimeout(poll, 5000);
    };
    t = window.setTimeout(poll, 5000);
    return () => { alive = false; window.clearTimeout(t); };
  }, [openId, jobLive, merge, loadJobs]);

  // 고친 줄 다시 판정(AI 0 · 마지막 요청만 반영)
  const hasProduct = !!photo;
  useEffect(() => {
    if (!plan || !brief) { setChecking(false); return; }
    draftKey.current = newStudioAttempt();
    if (skipCheck.current) { skipCheck.current = false; return; }
    const seq = ++checkSeq.current;
    setChecking(true);
    const t = window.setTimeout(async () => {
      const r = await studioPost('/api/video-cf/check', { brief, plan, hasProduct, ...cfCastPhotos(brief, photos.photos.map((p) => p.tempId)) });
      if (seq !== checkSeq.current) return;
      setFlags(r.ok ? r.data.flags || [] : [{ field: '', code: r.data?.code || 'CHECK_FAILED', message: r.data?.error || '다시 확인하지 못했어요.', lock: true }]);
      setChecking(false);
    }, 500);
    return () => window.clearTimeout(t);
  }, [plan, brief, hasProduct, photos.key]);

  const goodsForm = quote?.product;
  const ready = goods ? !!goodsForm?.ready : !!quote?.ready;
  const voice = voicePick === undefined ? goodsForm?.voices[0]?.id ?? null : voicePick;
  const prices = quote?.prices ?? { draft: 0, final: 0 };
  const limits = quote?.form.briefLimits ?? {};
  const planLimits = quote?.form.planLimits ?? {};
  const indName = (r: { industry: string }) => quote?.form.industries[r.industry] ?? r.industry;
  // ★ C224 보기만 하는 예시(상품 CF 여섯 · 여럿이 나오는 하나 = 그 모델이 지금 목록에 다 있고 출연 판이 열린 때만)
  const goodsShows = useMemo(() => (quote?.shows ?? []).filter((s) => s.kind === 'product'), [quote]);
  const castShows = useMemo(() => (castForm ? (quote?.shows ?? []).filter((s) => s.kind === 'cast' && !!s.people?.length && s.people.every((p) => models.some((m) => m.id === p.model))) : []), [quote, castForm, models]);
  const show = castShows.find((s) => s.id === showId) ?? null;
  const samples = [...recipes.map((r) => ({ id: r.id, industry: r.industry, labels: r.labels, url: r.sample.url })), ...castShows];
  const jobRecipe = job ? recipes.find((r) => r.id === job.brief?.recipeId) ?? null : null;
  const bands = quote?.form.modelBands ?? {};
  const chosen = many || goods ? null : cfModelCardOf(models, modelId);
  const peek = models.find((m) => m.id === peekId) ?? null;
  /** 사람이 고른 한 명(예시가 채운 모델 아님 · 기본 모델 = null) = 예시 목록의 「○○로 만들어요」 · 어울리는 업종 먼저 */
  const picked = picks.length === 1 && !goods ? models.find((m) => m.id === picks[0] && !m.isDefault) ?? null : null;
  /** 예시에 나온 모델과 만들 모델이 다르면 그 사실을 한 줄로 */
  const shownBy = recipe ? cfModelCardOf(models, sampleModel || undefined) : null;
  const sampleNote = chosen && shownBy && chosen.id !== shownBy.id ? `예시 영상은 ${cfNameJosa(shownBy.name, '예요')} · 만들 영상은 ${cfNameJosa(chosen.name, '로')} 나와요` : '';
  const pickedCards = picks.map((id) => models.find((m) => m.id === id) ?? null);
  /** 만들 영상의 업종(여러 명 = 고른 업종 · 한 사람 = 예시의 업종) */
  const makeInd = many ? castInd : recipe?.industry ?? '';
  const minorClinic = (many ? pickedCards : [chosen]).some((m) => cfMinorClinic(m, makeInd, null));
  /** 만들 수 없는 모델 까닭(다시 만들기로 연 모델이 지금 목록에 없음 · 미성년 × 피부과) = 만들기 잠금 · 서버가 진실 */
  const modelWhy = (many ? pickedCards.some((m) => !m) : modelId && !chosen) ? CF_MODEL_GONE : minorClinic ? CF_MINOR_CLINIC : '';
  const gridMax = castForm?.limits.people.max ?? 1;
  /** 출연을 아직 보낼 수 없는 까닭(짝 읽는 중 · 쓸 수 없는 사진 · 한 칸에 같은 종류 둘 · 어른 없는 혜택) · 진실 = 서버 */
  const castWhy = !many ? solo.why
    : cast.reading ? '사진을 보고 입을지 들지 정하는 중이에요'
    : cast.blocks[0] ?? (pickedCards.every((m) => m?.minor) && (form.benefit.trim() || form.period.trim()) ? CF_KIDS_PROMO : cast.cast ? '' : '출연을 다시 확인해 주세요');
  const callKo = (by?: number) => (by && castForm ? castForm.calls[cast.calls[by - 1]]?.ko ?? `${by}번` : '');
  // 유료 단추 잠금 = 만드는 중 일만(화면 편의) · 중복 접수의 진실 = 서버(같은 시도 키 = 같은 일 · 회사당 살아 있는 일 하나 VIDEO_BUSY)
  const liveJob = isCfLive(job) || jobs.some(isCfLive);
  const capped = jobs.length >= LIST_CAP;
  const finals = jobs.filter((j) => j.stage === 'final').length;
  const drafts = jobs.length - finals;

  // ── 이동 ──
  /** 화면을 옮기거나 창을 여닫음 = 기다리던 대본 · 영상 열기를 버림(늦은 답이 새로 연 화면을 덮지 않게 · 옮기는 길은 모두 여기를 지남) */
  const drop = () => { planSeq.current++; jobSeq.current++; };
  const go = (to: typeof step) => { drop(); setStep(to); };
  /** 예시 목록 = 한 사람(여러 명 고름은 비움 · 적은 글 · 사진은 남음) */
  const goList = () => { setGoods(false); setPicks((p) => (p.length >= 2 ? [] : p)); go('list'); };
  const openEx = () => { setInd(''); goList(); setExOpen(true); };
  /** 모델 창(입구 가운데 카드 = 고른 뒤 예시 목록 또는 여러 명 만들기 · 만들기의 「바꾸기」 = 고른 뒤 만들기로 · 한 사람 예시에서 여러 명으로 = 업종은 그 예시 것) */
  const openModels = (back: 'list' | 'make') => { setGoods(false); if (back === 'list') setRecipeId(''); else if (!many && recipe) { setCastInd(recipe.industry); if (!picks.length && modelId) setPicks([modelId]); } setPickBack(back); setBand(''); go('models'); setExOpen(true); };
  const peekModel = (id: string) => { setPeekId(id); go('model'); };
  /** 모델 창 끝 = 2명 이상이면 여러 명 만들기 · 한 명이면 온 곳으로(예시 만들기 · 예시 목록) */
  const doneModels = (list: string[] = picks.length || !chosen ? picks : [chosen.id]) => {
    if (!picks.length && list.length === 1) setPicks(list);   // ★ C224 「○○로 계속」 = 적힌 그 모델로 정함(예시에 나온 모델로 바뀌지 않게)
    if (castForm && list.length >= 2) {
      setForm((f) => ({ ...f, brand: f.brand || quote?.brand || '' }));
      setPlan(null); setBrief(null); setFlags([]);
      go('make');
      return;
    }
    if (recipe) { trimPhotos(list[0]); go('make'); return; }
    setInd(''); goList();
  };
  /** 여러 명 칸의 사진 → 한 사람 예시의 한 장(그 모델의 상품 먼저 · 다시 넣지 않게) */
  const trimPhotos = (model = '') => { if (photos.photos.length > 1) photos.keepOne(model); };
  const toggleModel = (id: string) => setPicks((p) => cfTogglePick(p, id, gridMax));
  const closeEx = () => { drop(); setExOpen(false); };   // 확인 창이 떠 있으면 ESC 는 확인 창만 받는다(확인 창 = 몸 끝 dialog · 맨 위 판정 · 1209)
  const openView = (id: string) => { const s = castShows.some((x) => x.id === id); setShowId(s ? id : ''); setRecipeId(s ? '' : id); setLineOn(-1); go('view'); };
  /** ★ C224 여럿이 나오는 예시처럼 = 그 모델들과 업종이 골라진 채 여러 명 만들기(사람은 그 판에서 바꿈) */
  const openMakeCast = (s: CfShow) => {
    const people = s.people ?? [];
    const ids = people.map((p) => p.model);
    setCastInd(s.industry); setPicks(ids); cast.load({ people, products: [] }); doneModels(ids);
  };
  const openMake = () => {
    setPlan(null); setBrief(null); setFlags([]);
    setForm((f) => ({ ...f, brand: f.brand || quote?.brand || '' }));
    trimPhotos(modelId);
    go('make');
  };
  /** ★ C214 상품 CF 만들기(입구 · 음원 스튜디오의 「영상에 쓰기」 = 그 음악을 고른 채로) */
  const openGoods = (track?: { value: CfMusic; song: boolean }) => {
    setGoods(true); setPicks([]); setRecipeId('');
    setPlan(null); setBrief(null); setFlags([]);
    setForm((f) => ({ ...f, brand: f.brand || quote?.brand || '' }));
    if (track) setMusic(track);
    trimPhotos();
    go('make'); setExOpen(true);
  };
  const handed = (location.state as { music?: { audioJobId: string; take: number; song: boolean } } | null)?.music;
  useEffect(() => {
    if (!handed || !goodsForm) return;
    openGoods({ value: { audioJobId: handed.audioJobId, take: handed.take }, song: handed.song });
    navigate(location.pathname, { replace: true, state: null });   // 새로 고침 · 뒤로 가기에 다시 열리지 않게
  }, [handed, goodsForm]);
  const openJob = useCallback(async (id: string) => {
    const seq = ++jobSeq.current;   // 마지막으로 연 영상만 반영(늦게 온 앞 응답이 확인 중인 시안을 덮지 않게)
    const r = await studioFetch(`/api/video-cf/jobs/${id}`);
    if (seq !== jobSeq.current) return false;
    if (!r.ok) { toast.error(r.data?.error || '영상을 불러오지 못했어요.'); return false; }
    const j = r.data.job as CfJob;
    setConfirm(null);   // 화면 영상이 바뀜 = 앞 영상의 확인 창을 닫음
    merge([j]); setOpenId(j.id); setHeard(false);   // 다시 연 영상 = 다시 듣고 확인
    setStep('job');
    return true;
  }, [toast, merge]);
  const openFromMine = async (id: string) => {
    setMineOpen(false);
    if (await openJob(id)) setExOpen(true);
  };
  /** ★ C210 이 화면에서 다시 만들 수 있는 일 = 예시가 있는 일 · 여러 명 초안(예시 없음) */
  const canAgain = (j: CfJob) => (isGoods(j) ? !!goodsForm && j.stage === 'draft' : j.brief?.cast ? !!castForm && j.stage === 'draft' && j.brief.cast.people.length >= 2 : recipes.some((r) => r.id === j.brief?.recipeId));
  /** 다른 초안 · 다시 만들기 = 그 영상의 예시(여러 명 = 업종) · 칸 · 모델 · 사진 · 짝 그대로 만들기 판으로(새 대본 · 새 테이크 · R10 사진 되살리기) */
  const again = async (j: CfJob) => {
    const b = j.brief;
    if (!b || !canAgain(j)) return;
    const c = b.cast;
    const g = isGoods(j);
    const whole = !!c || g;   // 예시 없는 의뢰(여러 명 · 상품 CF) = 장소 · 쓰임 · 행사 · 말투 칸도 되살림
    setGoods(g);
    if (g && b.sound) { setVoicePick(b.sound.voice); setMusic({ value: b.sound.music, song: !!b.sound.now?.song }); }
    if (g) setLook(b.look === 'move' ? 'move' : 'calm');
    setRecipeId(whole ? '' : b.recipeId ?? '');
    // ★ C195 같은 모델로 다시(★ C224 모델 칸 없음 = 기본 모델 · 예시에 나온 모델로 바뀌지 않게 이름으로 고름)
    const base = models.find((m) => m.isDefault)?.id;
    setPicks(c ? c.people.map((p) => p.model) : g ? [] : b.model ? [b.model] : base ? [base] : []);
    setForm({ brand: b.brand, product: b.product.name, say: b.message, benefit: b.event.benefit, period: b.event.period, place: whole ? b.place : '', use: b.product.use, what: b.event.what, tone: b.tone });
    setMore(whole ? ([['use', b.product.use], ['what', b.event.what], ['tone', b.tone]] as Array<[MoreKey, string]>).flatMap(([k, v]) => (v ? [k] : [])) : []);
    if (c) setCastInd(b.industry ?? '');
    setPlan(null); setBrief(null); setFlags([]);
    go('make');
    cast.load(c);
    await photos.restore(j.id, c);
  };

  // ── 상품 사진(자사몰 고르기 = /ingest-product · 올리기 = /upload-product · 둘 다 tempId · 목록 = useCfPhotos) ──
  const removePhoto = () => { if (photo) photos.remove(photo.tempId); };
  const pickMall = async (picked: PickedMallProduct[]) => {
    const slot = mall?.slot;
    setMall(null);
    const name = await photos.mall(picked, { slot });
    // 한 사람 예시 = 고른 상품 이름으로 바꿔 씀(지금 그대로) · 여러 명 = 비어 있을 때만
    if (name) setForm((f) => (many && f.product.trim() ? f : { ...f, product: Array.from(name).slice(0, limits.productName ?? 30).join('') }));
  };

  // ── 대본(무료) · 초안 · 완성 ──
  /** ★ C214 따로 준 로고 사진(상품 하나인 영상만) */
  const givenLogo = photo?.given ? { logoTempId: photo.given.tempId } : {};
  const makePlan = async () => {
    if (photos.busy) return;   // ★ Codex 구현 2R #1 같은 뿌리 = 사진이 확정된 뒤에만 보냄
    if (castWhy) { toast.info(castWhy); return; }
    // ★ C210 여러 명 = 출연 + 고른 업종 · 장소(예시 · 모델 칸 없음) · 한 사람 예시 = 지금 의뢰 그대로
    let b: CfBrief;
    if (goods) {
      const extra = (k: MoreKey) => (more.includes(k) ? form[k].trim() : '');
      b = {
        format: 'product', brand: form.brand.trim(), product: { name: form.product.trim(), use: extra('use') },
        event: { what: extra('what'), benefit: form.benefit.trim(), period: form.period.trim() }, message: form.say.trim(), tone: extra('tone'), place: form.place.trim(), sound: { voice, music: music.value },
        ...(goodsForm?.move && look === 'move' ? { look } : {}),   // ★ C224 없음 = 차분한 CF
      };
    } else if (many) {
      if (!cast.cast) return;
      const extra = (k: MoreKey) => (more.includes(k) ? form[k].trim() : '');
      b = {
        brand: form.brand.trim(), industry: castInd, product: { name: form.product.trim(), use: extra('use') },
        event: { what: extra('what'), benefit: form.benefit.trim(), period: form.period.trim() }, message: form.say.trim(), tone: extra('tone'), place: form.place.trim(), cast: cast.cast,
      };
    } else {
      if (!recipe) return;
      b = {
        brand: form.brand.trim(), industry: recipe.industry, product: { name: form.product.trim(), use: '' },
        event: { what: '', benefit: form.benefit.trim(), period: form.period.trim() }, message: form.say.trim(), tone: '', place: '', recipeId: recipe.id,
        ...(chosen && !chosen.isDefault ? { model: chosen.id } : {}),   // ★ C195 기본 모델 = 칸 없음
      };
    }
    const seq = ++planSeq.current;
    setPlanning(true);
    const r = await studioPost('/api/video-cf/plan', { brief: b, hasProduct, ...cfCastPhotos(b, photos.photos.map((p) => p.tempId)), ...(b.format === 'product' ? givenLogo : {}) });
    setPlanning(false);
    if (seq !== planSeq.current || stepNow.current !== step) return;
    if (!r.ok) { toast.error(r.data?.error || '대본을 쓰지 못했어요. 다시 눌러 주세요.'); return; }
    skipCheck.current = true;
    checkSeq.current++;
    setChecking(false);
    setBrief(b);
    setPlan(r.data.plan as CfPlan);
    setFlags(r.data.flags || []);
    go('script');
  };
  const setLine = (i: number, line: string) => setPlan((p) => (p ? { ...p, script: p.script.map((s, k) => (k === i ? { ...s, line } : s)) } : p));

  const setOutfit = (i: number, text: string) => setPlan((p) => (p?.outfits ? { ...p, outfits: p.outfits.map((o, k) => (k === i ? { ...o, text } : o)) } : p));

  // 접수 뒤 화면 = 맡기는 동안 다른 영상을 열지 않았을 때만 맡긴 일로 옮긴다(view = 그 순간의 화면 순번)
  const submitDraft = async () => {
    setConfirm(null);
    if (!plan || !brief || photos.busy) return;
    const view = ++jobSeq.current;
    setSending(true);
    // 한 명 = 지금 요청 그대로(productTempId) · 출연 = 사진 순서 = 상품 순서(productTempIds)
    const r = await studioPost('/api/video-cf/draft', brief.cast
      ? { brief, plan, productTempIds: photos.photos.map((p) => p.tempId), attemptKey: draftKey.current }
      : { brief, plan, productTempId: photo?.tempId, ...givenLogo, attemptKey: draftKey.current });
    setSending(false);
    recheckJobs();   // 성공 · 실패 모두(실패라도 서버가 받았을 수 있음) = 목록이 이 접수를 볼 때까지 다시 읽기
    if (!r.ok) { toast.error(r.data?.error || '초안을 맡기지 못했어요.'); return; }
    if (view === jobSeq.current) await openJob(String(r.data.jobId));
  };
  /** 완성 = 확인 창이 들고 온 초안 id 와 확인한 파일의 지문만(★ C214 그 사이 음악이 바뀐 초안 = 서버가 거절 → 새 파일을 다시 들음) */
  const submitFinal = async (draftId: string, draftSha: string) => {
    setConfirm(null);
    const view = ++jobSeq.current;
    const attemptKey = (finalKeys.current[draftId] ||= newStudioAttempt());
    setSending(true);
    const r = await studioPost('/api/video-cf/final', { draftJobId: draftId, heard: true, draftSha, attemptKey });
    setSending(false);
    recheckJobs();
    if (!r.ok) {
      toast.error(r.data?.error || '완성을 맡기지 못했어요.');
      if (r.data?.code === 'VIDEO_DRAFT_CHANGED' && view === jobSeq.current) await openJob(draftId);
      return;
    }
    delete finalKeys.current[draftId];
    if (view === jobSeq.current) await openJob(String(r.data.jobId));
  };
  /** ★ C214 초안의 음악 바꾸기(크레딧 0 · 파일이 바뀌면 귀 확인은 저절로 풀림) */
  const swapSound = async (j: CfJob, m: Exclude<MusicValue, 'auto'>) => {
    setSwapping(true);
    const r = await studioPost(`/api/video-cf/jobs/${j.id}/sound`, { music: m });
    setSwapping(false);
    if (!r.ok) { toast.error(r.data?.error || '음악을 바꾸지 못했어요.'); return; }
    merge([r.data.job as CfJob]);
    void loadJobs();   // 바꾸기 전에 시작한 목록 응답은 버려짐(옛 값으로 되돌리지 않게)
    toast.success('음악을 바꿨어요 · 다시 들어 보세요');
  };
  const postSns = async () => {
    if (!job) return;
    setSending(true);
    const r = await cfToSnsDraft(job, user?.company?.id, user?.id);
    setSending(false);
    if (!r.ok) { toast.error(r.message); return; }
    navigate('/sns');
  };

  /** ★ C224 상품 CF 네 장면의 글 = 연출마다(움직이는 연출 글이 없는 옛 서버 = 지금 글) */
  const cutsOf = (v?: string) => (goodsForm?.cuts ?? []).map((c, i) => (v === 'move' && goodsForm?.move?.[i] ? { ...c, ko: goodsForm.move[i] } : c));
  /** 줄을 부르는 말(여러 명 = 나눠 말할 · 상품 CF = 나레이션 · 한 사람 = 모델이 말할) */
  const linesKo = (b: CfBrief | null) => (b?.format === 'product' ? (b.sound?.voice ? '나레이션' : '자막으로 보일') : b?.cast ? '나눠 말할' : '모델이 말할');
  // ── 창 머리 ──
  const head = (() => {
    if (step === 'models') return { t: '진행자 모델', d: gridMax > 1 ? `얼굴을 누르면 넣고 다시 누르면 빼요 · ${gridMax}명까지 함께 나오고 번호 순서대로 서요` : '얼굴을 보고 고르면 그 모델이 우리 상품을 소개해요' };
    if (step === 'model' && peek) return { t: `${peek.name} · ${peek.tag}`, d: gridMax > 1 ? '한 명이면 예시를 골라 만들고 · 여러 명이면 모델마다 상품을 넣어요' : '이 모델로 고르면 예시를 골라 빈칸만 채워요' };
    if (step === 'view' && (recipe ?? show)) return { t: `${indName((recipe ?? show)!)} 예시 CF · ${(recipe ?? show)!.labels.kind}`, d: '소리를 켜고 끝까지 들어 보세요' };
    if (step === 'make' && goods) return { t: '상품만 나오는 CF', d: '사진 한 장과 할 말만 넣으면 장면 · 나레이션 · 음악 · 자막까지 만들어요' };
    if (step === 'make' && many) return { t: `${picks.length}명이 함께 나오는 CF`, d: '모델마다 상품 사진을 넣고 빈칸만 채우면 돼요' };
    if (step === 'make' && recipe) return { t: `${indName(recipe)} CF 만들기`, d: '이 예시처럼 · 빈칸만 채우면 돼요' };
    if (step === 'script') return { t: '대본 확인', d: `${linesKo(brief)} ${cfLineWord(plan?.script.length ?? 3)} 줄이에요 · 여기까지는 크레딧이 들지 않아요` };
    if (step === 'job' && job) {
      if (isCfLive(job)) return job.stage === 'final' ? { t: '완성하는 중', d: '이 창을 닫아도 계속 만들어요' } : { t: '초안 만드는 중', d: `${cfElapsed(job.createdAt)} · ${cfDraftWait(quote?.draftMinutes)} 걸려요 · 다른 일을 하셔도 돼요` };
      if (job.state === 'failed') return { t: '영상을 만들지 못했어요', d: '크레딧은 빠지지 않았어요' };
      return job.stage === 'final' ? { t: '완성했어요', d: '내려받거나 SNS 에 바로 올려요' } : { t: '초안이 나왔어요', d: '소리를 켜고 들어 보세요' };
    }
    return { t: '업종별 예시 CF', d: '소리를 켜고 보세요 · 고르면 우리 브랜드 · 상품으로 바꿔 만들어요' };
  })();
  const back = (label: string, go: () => void) => <button type="button" className="mh-bk" onClick={go}><ChevronLeft className="w-4 h-4" strokeWidth={2.2} />{label}</button>;
  const toolbar = step === 'models'
    ? (
      <>
        <ZoneSegmented ariaLabel="나이대 거르기" value={band} onChange={setBand}
          items={[{ id: '', label: '전체', count: models.length }, ...Object.entries(bands)
            .filter(([k]) => models.some((m) => m.band === k))
            .map(([k, label]) => ({ id: k, label, count: models.filter((m) => m.band === k).length }))]} />
        {/* ★ C197 얼굴 누름 = 넣기 · 빼기 · 이 단추 = 다음(한 명 = 예시 · ★ C210 2명 이상 = 모델마다 상품 넣기) */}
        <button type="button" className="mh-mpick" style={{ marginLeft: 'auto' }} onClick={() => doneModels()}>
          {many ? `${picks.length}명으로 상품 넣기` : chosen ? `${cfNameJosa(chosen.name, '로')} 계속` : '계속'}<ArrowRight className="w-4 h-4" />
        </button>
      </>
    )
    : step === 'model' ? back('모델 목록', () => go('models'))
    : step === 'list'
    ? (
      <>
        <ZoneSegmented ariaLabel="업종 거르기" value={ind} onChange={setInd}
          items={[{ id: '', label: '전체', count: samples.length }, ...Object.entries(quote?.form.industries ?? {})
            .filter(([k]) => samples.some((r) => r.industry === k))
            .map(([k, label]) => ({ id: k, label, count: samples.filter((r) => r.industry === k).length }))]} />
        {picked
          ? <button type="button" className="mh-mpick" style={{ marginLeft: 'auto' }} onClick={() => openModels('list')}><img src={cfModelImg(picked, 'card')} alt="" />{cfNameJosa(picked.name, '로')} 만들어요 · 바꾸기</button>
          : <span className="mh-tbn">15초 · 세로 · 말하는 모델 · 소리 포함</span>}
      </>
    )
    : step === 'view' ? back('예시 목록', goList)
    : step === 'make' && goods ? <span className="mh-tbn" style={{ marginLeft: 0 }}>15초 · 세로 · 사람 없이 상품만 · 소리 포함</span>
    : step === 'make' && many ? back('모델 고르기', () => openModels('make'))
    : step === 'make' ? back('예시 다시 보기', () => recipe && openView(recipe.id))
    : step === 'script' ? back('칸 고치기', () => { setPlan(null); setBrief(null); setFlags([]); go('make'); })
    : job && isCfLive(job) ? <span className="mh-tbn" style={{ marginLeft: 0 }}>이 창을 닫아도 계속 만들어요 · 끝나면 내 영상에 들어가요</span>
    : job && isGoods(job) ? back('새로 만들기', () => openGoods())
    : back('예시 목록', goList);

  // ── 창 몸 ──
  /** 서는 순서 줄에 보일 그 칸의 상품 그림 */
  const thumbsOf = (slot: string | null) => photos.photos.filter((p) => cast.slotOf(p) === slot).map((p) => p.preview);
  // 고른 모델에 어울리는 업종 예시를 앞으로(안정 정렬 · 기본 모델 = 지금 순서)
  const fitsFirst = picked ? (r: { industry: string }) => (picked.fits.includes(r.industry) ? 0 : 1) : () => 0;
  const shown = samples.filter((r) => !ind || r.industry === ind).map((r, i) => [r, i] as const)
    .sort((a, b) => fitsFirst(a[0]) - fitsFirst(b[0]) || a[1] - b[1]).map(([r]) => r);
  const body = (() => {
    if (step === 'models') {
      const list = models.filter((m) => !band || m.band === band);
      return (
        <div className="mh-gwrap">
          <CfModelGrid models={list} picks={picks} max={gridMax} onToggle={toggleModel} onView={peekModel}
            blocked={pickBack === 'make' ? (m) => (cfMinorClinic(m, makeInd, null) ? CF_MINOR_CLINIC : null) : undefined} />
          {list.length === 0 && <div className="mh-gempty">{quote ? '이 나이대 모델은 아직 없어요' : '모델을 불러오는 중이에요'}</div>}
        </div>
      );
    }
    if (step === 'model' && peek) {
      const fits = peek.fits.map((k) => quote?.form.industries[k] ?? k);
      const block = pickBack === 'make' && cfMinorClinic(peek, makeInd, null);
      const has = picks.includes(peek.id);
      const others = picks.some((id) => id !== peek.id);   // 이미 다른 모델을 고름 = 함께 넣기 · 빼기
      const full = others && picks.length >= gridMax && !has;
      return (
        <div className="mh-mview">
          <div className="mh-mbig"><img src={cfModelImg(peek, 'view')} alt={`${peek.name} 전신과 얼굴`} /></div>
          <div className="mh-vside">
            <div><h3>{peek.name}</h3><p className="mh-sub">{peek.tag} · {bands[peek.band] ?? ''}</p></div>
            <p className="mh-aiwr" style={{ display: 'block' }}>{peek.note}</p>
            <div className="mh-blk"><h4>잘 어울리는 업종</h4><div className="mh-mfits">{fits.map((f) => <span key={f}>{f}</span>)}</div></div>
            <div className="mh-cta">
              {/* 혼자 = 이 모델로 만들기(지금 그대로) + 여러 명 함께 고르기 · 이미 다른 모델이 있음 = 넣기 · 빼기 뒤 모델 목록으로 */}
              {gridMax > 1 && others
                ? <button type="button" className="mh-vbtn" disabled={!has && (!!block || full)} onClick={() => { toggleModel(peek.id); go('models'); }}>{has ? '빼기' : '함께 넣기'}<ArrowRight className="w-4 h-4" /></button>
                : <button type="button" className="mh-vbtn" disabled={!!block} onClick={() => { setPicks([peek.id]); doneModels([peek.id]); }}>{cfNameJosa(peek.name, '로')} 만들기<ArrowRight className="w-4 h-4" /></button>}
              {gridMax > 1 && !others
                ? <button type="button" className="mh-vbtn2" disabled={!!block} onClick={() => { setPicks([peek.id]); go('models'); }}>여러 명 함께 고르기</button>
                : <button type="button" className="mh-vbtn2" onClick={() => go('models')}>다른 모델 보기</button>}
              <p className="mh-why">{block ? CF_MINOR_CLINIC : full ? `${gridMax}명까지 함께 나올 수 있어요` : '얼굴 · 목소리는 이 모델 그대로 · 옷과 장소는 분위기에 맞춰 AI가 골라요'}</p>
            </div>
          </div>
        </div>
      );
    }
    const ex = recipe ?? show;
    if (step === 'view' && ex) {
      const spans = lineSpans(ex);
      const says = recipe ? recipe.sample.lines : show!.lines.map((l) => l.text);
      const word = cfLineWord(says.length);
      return (
        <div className="mh-vview">
          <div className="mh-vpv">
            <video src={recipe ? recipe.sample.url : show!.url} controls playsInline preload="auto" autoPlay
              onTimeUpdate={(e) => { const t = e.currentTarget.currentTime; setLineOn(spans.findIndex(([a, b]) => t >= a && t < b)); }} />
          </div>
          <div className="mh-vside">
            <div>
              <h3>{ex.labels.kind}</h3><p className="mh-sub">가상 브랜드 {ex.labels.brand}로 만든 예시 · {show ? `${show.people!.length}명이 ${word} 줄을 나눠 말해요` : `말하는 모델이 ${word} 줄로 소개해요`} · 15초 · 세로</p>
              <p className="mh-note2" style={{ marginTop: 6 }}>예시에는 음악을 얹었어요. 내 영상에는 초안이 나온 뒤 0크레딧으로 넣을 수 있어요.</p>
              {sampleNote && <p className="mh-note2" style={{ marginTop: 6 }}>{sampleNote}</p>}
            </div>
            <div className="mh-blk">
              <h4>이 예시가 말하는 {word} 줄</h4>
              <ul className="mh-vlines">{says.map((l, i) => <li key={i} className={lineOn === i ? 'on' : ''}><i>{clock(spans[i][0])}</i><span>{l}</span></li>)}</ul>
            </div>
            <div className="mh-blk">
              <h4>내가 채울 칸</h4>
              <div className="mh-vneed">
                <span>{show ? '모델마다 상품 사진(있으면)' : recipe!.needsPhoto ? '상품 사진' : '상품 사진(있으면)'}</span><span>상품 이름</span><span>꼭 할 말 한 줄</span><span>혜택 · 기간(있으면)</span>
                <span className="ai">{show ? '대본 · 컷 · 누가 말할지는 AI가 정해요' : '대본 · 컷 · 장소는 AI가 써요'}</span>
              </div>
            </div>
            <div className="mh-cta">
              <button type="button" className="mh-vbtn" onClick={() => (show ? openMakeCast(show) : openMake())}>이 예시처럼 만들기<ArrowRight className="w-4 h-4" /></button>
              <p className="mh-why">초안 {prices.draft} 크레딧부터 · 들어보고 마음에 들 때만 완성해요</p>
            </div>
          </div>
        </div>
      );
    }
    if (step === 'make' && (many || goods || recipe)) {
      // 보기 글 = 그 예시 · 여러 명 = 고른 업종의 예시 글(없으면 빈 칸)
      const L = (recipe && !many ? recipe : recipes.find((r) => r.industry === castInd))?.labels;
      const needsPhoto = goods || (!many && !!recipe?.needsPhoto);
      const missing = [many && !castInd && '업종', !form.brand.trim() && '브랜드 이름', !form.product.trim() && '상품 이름', !form.say.trim() && '꼭 할 말', needsPhoto && !photos.photos.length && '상품 사진'].filter(Boolean) as string[];
      const can = ready && !planning && !photos.busy && missing.length === 0 && !modelWhy && !castWhy;
      return (
        <div className={`mh-vview${many ? ' lu' : ''}`}>
          {goods ? (photo || !goodsShows.length ? <CfProductBoard preview={photo?.preview ?? ''} cuts={cutsOf(look)} /> : <CfShowBoard shows={goodsShows} still={reduced} />) : many && castForm ? (
            <CfLineup form={castForm} models={models} people={picks.map((model, i) => ({ model, call: cast.calls[i], thumbs: thumbsOf(model) }))} shared={thumbsOf(null)} note="왼쪽부터 번호 순서대로 서고 넣은 상품을 입거나 들어요" />
          ) : recipe && (
            <div className="mh-vpv">
              <MutedLoop src={recipe.sample.url} still={reduced} />
              <span className="mh-mute"><VolumeX className="w-3.5 h-3.5" />예시 · 소리 끔</span>
            </div>
          )}
          <div className="mh-vside">
            <div className="mh-vform">
              {/* ★ C210 여러 명 = 업종 + 출연 판(모델마다 상품 칸 하나) · 한 사람 예시 = 지금 그대로(모델 줄 + 사진 한 장) */}
              {many && castForm ? (
                <>
                  <div className="mh-vind">
                    <b>업종</b>
                    <ZoneSegmented ariaLabel="업종" value={castInd} onChange={setCastInd} items={Object.entries(quote?.form.industries ?? {}).map(([id, label]) => ({ id, label }))} />
                    {modelWhy && <p className="mh-flag">{modelWhy}</p>}
                  </div>
                  <CfCastBoard form={castForm} models={models} people={picks} photos={photos} cast={cast} maxPhotos={photoMax} disabled={planning}
                    onPeople={() => openModels('make')} onMall={(slot, max) => setMall({ slot, max })} />
                </>
              ) : (
                <>
                  {!goods && (chosen || modelWhy) && (
                    <div className="mh-mrow">
                      {chosen && <img src={cfModelImg(chosen, 'card')} alt="" />}
                      <div className="mh-mtx"><b>진행자 · {chosen?.name ?? '고른 모델'}</b><span>{modelWhy || sampleNote || chosen?.tag}</span></div>
                      <button type="button" disabled={planning} onClick={() => openModels('make')}>바꾸기</button>
                    </div>
                  )}
                  <div className={`mh-vphoto${needsPhoto && !photo ? ' need' : ''}`}>
                    <span className="mh-th" style={photo?.preview ? { backgroundImage: bgUrl(photo.preview) } : undefined}>
                      {!photo?.preview && (photos.busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />)}
                    </span>
                    <div className="mh-ptx">
                      <b>{photo ? '상품 사진 1장' : needsPhoto ? '상품 사진 · 꼭 필요해요' : '상품 사진 · 있으면'}</b>
                      {solo.block ? <p className="mh-flag">{solo.block}</p> : solo.reading ? <span>사진을 확인하는 중이에요</span> : <span>{goods ? '쇼핑몰 화면을 캡처해 올려도 상품만 남겨요' : needsPhoto ? '입는 상품은 사진 그대로 모델이 입고 나와요' : '고르면 영상 속 제품이 사진과 같아져요 · 없으면 제품 없이 만들어요'}</span>}
                      {photo && <CfTidyNote photo={photo} photos={photos} disabled={planning} />}
                    </div>
                    <div className="mh-pbt">
                      {/* 대본 쓰는 동안 사진 고정(대본 · 초안이 같은 사진을 쓰게) */}
                      <button type="button" onClick={() => setMall({ max: 1 })} disabled={photos.busy || planning}><ShoppingBag className="w-4 h-4" />자사몰에서 고르기</button>
                      <button type="button" onClick={() => fileRef.current?.click()} disabled={photos.busy || planning}><ImagePlus className="w-4 h-4" />{photo ? '바꾸기' : '사진 올리기'}</button>
                      {photo && <button type="button" onClick={removePhoto} disabled={planning}>빼기</button>}
                    </div>
                  </div>
                  {photo && <CfLogoSlot photo={photo} photos={photos} disabled={planning} />}
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void photos.upload(f); }} />
                </>
              )}
              <div className="mh-vtwo">
                <Fld id="vs-brand" label="브랜드 이름" value={form.brand} max={limits.brand} hint={goods ? '성우가 읽고 마지막 화면에 나오는 이름이에요' : '모델이 소리 내어 읽는 이름이에요'} onChange={(v) => setForm((f) => ({ ...f, brand: v }))} />
                <Fld id="vs-prod" label="상품 이름" value={form.product} max={limits.productName} placeholder={L && `예) ${L.product}`} onChange={(v) => setForm((f) => ({ ...f, product: v }))} />
              </div>
              <Fld id="vs-say" label="꼭 할 말 한 줄" value={form.say} max={limits.message} placeholder={L && `예) ${L.say}`} onChange={(v) => setForm((f) => ({ ...f, say: v }))} />
              <div className="mh-vtwo">
                <Fld id="vs-ben" label="혜택" opt value={form.benefit} max={limits.benefit} placeholder={`예) ${L?.benefit || '20% 할인'}`} onChange={(v) => setForm((f) => ({ ...f, benefit: v }))} />
                <Fld id="vs-per" label="기간" opt value={form.period} max={limits.period} placeholder={`예) ${L?.period || '이번 주까지'}`} onChange={(v) => setForm((f) => ({ ...f, period: v }))} />
              </div>
              {(many || goods) && <Fld id="vs-place" label="장소" opt value={form.place} max={limits.place} placeholder={goods ? '예) 햇살이 드는 흰 벽 앞' : '예) 눈 내린 아침 집 앞'} hint="비워 두면 AI가 골라요" onChange={(v) => setForm((f) => ({ ...f, place: v }))} />}
              {(many || goods) && MORE.filter(([k]) => more.includes(k)).map(([k, label, lim]) => <Fld key={k} id={`vs-${k}`} label={label} opt value={form[k]} max={limits[lim]} onChange={(v) => setForm((f) => ({ ...f, [k]: v }))} />)}
              {goods && (
                <>
                  {goodsForm?.move && <CfLookPick value={look} onChange={setLook} disabled={planning} />}
                  <CfVoicePick voices={goodsForm?.voices ?? []} value={voice} onChange={setVoicePick} disabled={planning} />
                  <CfMusicPick value={music.value} onChange={(m, song) => { if (m !== 'first') setMusic({ value: m, song }); }} disabled={planning}
                    fixed={[{ id: 'auto', ko: '어울리는 음악', hint: '상품과 말에 맞춰 AI가 만들어요 · 따로 드는 크레딧 없음' }, { id: 'none', ko: '음악 없이', hint: voice ? '나레이션만 나와요' : '소리가 없는 영상이 돼요' }]} />
                  {music.song && voice && <p className="mh-note2">노래와 나레이션이 함께 나와요. 노래만 들리게 하려면 나레이션 없이를 골라 주세요.</p>}
                </>
              )}
              <div className="mh-aiwr"><Sparkles className="w-4 h-4" /><span>{goods ? '나레이션 네 줄과 장면은 상품 사진을 보고 AI가 써요. 마지막 장면에는 저장된 회사 로고나 브랜드 이름이 그대로 들어가요.' : many ? '대본 · 컷과 누가 어떤 줄을 말할지, 상품 말고 함께 입을 옷까지 업종 · 상품 · 장소 · 계절에 맞춰 AI가 정해요. 옷은 대본 확인에서 고칠 수 있어요.' : '대본 세 줄 · 컷 · 장소 · 옷차림은 이 예시를 따라 AI가 써요.'} 혜택 · 기간은 적은 그대로만 말하고, 없는 혜택은 만들지 않아요.</span></div>
            </div>
            <div className="mh-cta">
              <button type="button" className="mh-vbtn" disabled={!can} onClick={() => void makePlan()}>
                {planning ? <><Loader2 className="w-4 h-4 animate-spin" />대본 쓰는 중</> : <>초안 만들기<ArrowRight className="w-4 h-4" /></>}
              </button>
              <p className="mh-why">
                {!ready ? (goods ? '상품만 나오는 CF 는 준비 중이에요' : '영상 만들기는 준비 중이에요 · 예시는 지금 볼 수 있어요')
                  : modelWhy ? `${modelWhy} ${many ? '모델이나 업종을' : '모델을'} 바꿔 주세요`
                  : castWhy ? castWhy
                  : missing.length ? `${missing.join(' · ')}을(를) 채우면 눌러져요`
                  : `먼저 대본${many || goods ? '' : ' 세 줄'}을 무료로 보여 드려요 · 확인 뒤 초안 ${prices.draft} 크레딧`}
              </p>
            </div>
          </div>
        </div>
      );
    }
    if (step === 'script' && plan && brief) {
      const locks = flags.filter((f) => f.lock);
      const cutLock = locks.some((f) => !lineFixable(f));
      const general = flags.filter((f) => !onLine(f));
      return (
        <div className={`mh-vview${brief.cast ? ' lu' : ''}`}>
          {brief.format === 'product' ? <CfProductBoard preview={photo?.preview ?? ''} cuts={cutsOf(brief.look)} lines={plan.script.map((s) => s.line)} /> : brief.cast && castForm ? (
            <CfLineup form={castForm} models={models} people={brief.cast.people.map((p) => ({ ...p, thumbs: thumbsOf(p.model) }))} shared={thumbsOf(null)} />
          ) : (
            <div className="mh-vpv">
              {recipe && <MutedLoop src={recipe.sample.url} still={reduced} />}
              <span className="mh-mute"><VolumeX className="w-3.5 h-3.5" />예시 · 소리 끔</span>
            </div>
          )}
          <div className="mh-vside">
            <div><h3>{brief.product.name} · 15초 대본</h3><p className="mh-sub">{brief.format === 'product' ? (brief.sound?.voice ? '성우가 읽고 자막으로도 보여요' : music.song ? '노래만 나와서 이 줄은 화면에 보이지 않아요' : '소리 내어 읽지 않고 자막으로만 보여요') : brief.cast ? `이 ${cfLineWord(plan.script.length)} 줄을 함께 나온 사람들이 나눠 말해요` : `이 세 줄을 ${cfNameJosa(cfModelCardOf(models, brief.model)?.name ?? '모델', '가')} 소리 내어 말해요`} · 고칠 줄은 바로 고쳐도 돼요</p></div>
            {brief.format === 'product' && plan.concept && <p className="mh-note2">이런 장면이에요 · {plan.concept}</p>}
            {general.length > 0 && (
              <div className="mh-vprog">
                {general.map((f, i) => <p key={`${f.code}-${i}`} className={`mh-flag${f.lock ? '' : ' warn'}`}>{f.message}</p>)}
              </div>
            )}
            <div className="mh-blk">
              <h4>{linesKo(brief)} {cfLineWord(plan.script.length)} 줄</h4>
              <ul className="mh-vlines">
                {plan.script.map((s, i) => {
                  const mine = flags.filter((f) => f.field === `script.${i + 1}` && f.code !== 'SCRIPT_CUT');
                  return (
                    <li key={i} className={mine.some((f) => f.lock) ? 'lock' : ''}>
                      <i>{brief.format === 'product' ? clock(plan.cuts[i]?.t0 ?? 0) : brief.cast ? callKo(s.by) || i + 1 : i + 1}</i>
                      <div className="mh-lin">
                        {cutLock ? <span>{s.line}</span> : <input value={s.line} maxLength={planLimits.line} onChange={(e) => setLine(i, e.target.value)} aria-label={`대사 ${i + 1}줄`} />}
                        {mine.map((f, k) => (
                          <p key={`${f.code}-${k}`} className={`mh-flag${f.lock ? '' : ' warn'}`}>
                            {f.message}
                            {f.notNumber && !cutLock && <button type="button" onClick={() => setPlan((p) => (p ? { ...p, notNumbers: [...p.notNumbers, f.notNumber!] } : p))}>숫자가 아니에요</button>}
                          </p>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
            {/* ★ C210 상품 말고 함께 입을 옷 = AI 가 정한 것을 사람마다 한 줄로(고치면 그대로 입고 나옴 · 0.5초 뒤 다시 판정) */}
            {brief.cast && plan.outfits && (
              <div className="mh-blk">
                <h4>{brief.cast.products.some((p) => p.kind === 'wear' && p.owner) ? '상품과 함께 입을 옷' : '입을 옷'} · AI가 분위기에 맞춰 골랐어요</h4>
                <ul className="mh-vlines">
                  {plan.outfits.map((o, i) => {
                    const mine = flags.filter((f) => f.field === `outfits.${i + 1}` && onLine(f));
                    return (
                      <li key={i} className={mine.some((f) => f.lock) ? 'lock' : ''}>
                        <i>{callKo(i + 1)}</i>
                        <div className="mh-lin">
                          {cutLock ? <span>{o.text}</span> : <input value={o.text} maxLength={planLimits.outfit} onChange={(e) => setOutfit(i, e.target.value)} aria-label={`${callKo(i + 1)} 입을 옷`} />}
                          {mine.map((f, k) => <p key={`${f.code}-${k}`} className={`mh-flag${f.lock ? '' : ' warn'}`}>{f.message}</p>)}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {cutLock && <p className="mh-note2">{locks.some((f) => f.field === 'photos') ? '칸 고치기에서 사진을 다시 넣은 뒤 대본을 다시 써 주세요.' : '대본을 다시 써야 해요. 다시 쓰기를 눌러 주세요.'}</p>}
            <div className="mh-cta">
              {!cutLock && (
                <button type="button" className="mh-vbtn" disabled={locks.length > 0 || checking || sending || planning || !ready || liveJob} onClick={() => setConfirm({ kind: 'draft' })}>
                  <Sparkles className="w-4 h-4" />이대로 초안 만들기 · {prices.draft} 크레딧
                </button>
              )}
              <button type="button" className="mh-vbtn2" disabled={planning || sending} onClick={() => void makePlan()}>
                {planning ? <><Loader2 className="w-4 h-4 animate-spin" />다시 쓰는 중</> : '다시 쓰기(무료)'}
              </button>
              <p className="mh-why">
                {checking ? '고친 줄을 다시 확인하는 중이에요'
                  : locks.length ? `고칠 곳 ${locks.length}개 · 고치면 바로 다시 확인해요`
                  : liveJob ? '만드는 영상이 끝나면 다음 초안을 맡길 수 있어요'
                  : `초안은 ${cfDraftWait(quote?.draftMinutes)} 걸려요 · 검사를 통과해 저장된 초안에만 차감돼요`}
              </p>
            </div>
          </div>
        </div>
      );
    }
    if (step === 'job' && job) {
      const live = isCfLive(job);
      const g = isGoods(job);
      const rows = job.stage === 'final' ? FINAL_STEPS : g ? GOODS_STEPS : DRAFT_STEPS;
      const at = progressAt(job);
      const lines = job.plan?.script.map((s) => s.line) ?? [];
      const jobCast = job.brief?.cast && castForm ? job.brief.cast : null;
      return (
        <div className={`mh-vview${live && !video && jobCast ? ' lu' : ''}`}>
          {live && !video && g && job.stage === 'draft' ? <CfProductBoard making cuts={cutsOf(job.brief?.look)} lines={job.plan?.script.map((s) => s.line)} />
            : live && !video && jobCast && castForm ? <CfLineup form={castForm} models={models} people={jobCast.people} /> : <div className="mh-vpv">
            {video ? <video key={video} src={video} controls playsInline autoPlay={!live} />
              : live && jobRecipe ? <MutedLoop src={jobRecipe.sample.url} still={reduced} className="blur" />
              : live || job.hasFile || job.rejectedFile ? <Loader2 className="w-7 h-7 animate-spin" />
              : <Clapperboard className="w-8 h-8" />}
          </div>}
          <div className="mh-vside">
            <div>
              <h3>{titleOf(job)} · {job.stage === 'final' ? '15초 CF' : '15초 초안'}</h3>
              <p className="mh-sub">
                {job.stage === 'final' ? '1080p · 세로 · 소리 포함' : '480p 들어보기용 초안이에요'}
                {/* ★ C195 모델 칩 = 초안만(완성 일은 brief 가 없음 · 완성 모델 = 그 초안과 같음) */}
                {job.stage === 'draft' && job.brief?.cast ? ` · ${job.brief.cast.people.length}명 출연`
                  : g ? ' · 상품만 나오는 CF'
                  : job.stage === 'draft' && job.brief && cfModelCardOf(models, job.brief.model) ? ` · 진행자 ${cfModelCardOf(models, job.brief.model)!.name}` : ''}
                {job.stage === 'draft' && job.state === 'saved' && job.draftExpiresAt ? ` · ${new Date(job.draftExpiresAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}까지 완성할 수 있어요` : ''}
              </p>
            </div>
            {live && (
              <>
                <div className="mh-vprog">
                  {rows.map(([t, s], i) => (
                    <div key={t} className={`mh-vst${i < at ? ' done' : i === at ? ' run' : ''}`}>
                      <i>{i < at && <Check className="w-3 h-3" strokeWidth={3} />}</i>{t}{s && <small>{s}</small>}
                    </div>
                  ))}
                </div>
                <p className="mh-note2">{job.step}</p>
              </>
            )}
            {job.state === 'failed' && (
              <>
                <div className="mh-fail">
                  <b>{job.error?.message || '영상을 만들지 못했어요. 크레딧은 빠지지 않았어요.'}</b>
                  {job.checks?.gates.filter((g) => !g.ok).map((g) => <span key={g.gate} className="block">{CF_GATE_LABEL[g.gate] || g.gate} · {g.notes.join(' · ') || '기준에 맞지 않아요'}</span>)}
                </div>
                <div className="mh-cta">
                  {!g && <button type="button" className="mh-vbtn" onClick={goList}>다른 예시 보기</button>}
                  {canAgain(job) && job.error?.code !== 'CF_ENGINE_BLOCKED' && <button type="button" className={g ? 'mh-vbtn' : 'mh-vbtn2'} disabled={photos.busy} onClick={() => void again(job)}>칸 고쳐 다시 만들기</button>}
                </div>
              </>
            )}
            {job.state === 'saved' && lines.length > 0 && (() => {
              // ★ C197 출연 영상 = 줄마다 말한 사람(그 일의 출연 · 부르는 말) · 완성 일은 brief 가 없어 번호만
              const c = job.brief?.cast;
              const who = (i: number) => { const by = job.plan?.script[i]?.by; return c && by && castForm ? castForm.calls[c.people[by - 1]?.call ?? '']?.ko ?? '' : ''; };
              return <div className="mh-blk"><h4>{g ? '나레이션' : c ? '나눠 말한' : '모델이 말한'} {cfLineWord(lines.length)} 줄</h4><ul className="mh-vlines">{lines.map((l, i) => <li key={i}><i>{who(i) || i + 1}</i><span>{l}</span></li>)}</ul></div>;
            })()}
            {/* ★ C214 로고 = 올린 사진과 영상 속을 나란히(떨어진 초안도 어디가 다른지 보임) · 음악 바꾸기 */}
            {!live && job.stage === 'draft' && <CfMarks job={job} />}
            {job.state === 'saved' && job.stage === 'draft' && <CfSoundSwap job={job} busy={swapping} disabled={sending || liveJob} onSwap={(m) => void swapSound(job, m)} />}
            {job.state === 'saved' && job.stage === 'draft' && (
              <>
                {job.checks?.ear.length ? <p className="mh-note2">귀로 확인할 이름 · {job.checks.ear.join(' · ')}</p> : null}
                <label className="mh-chk"><input type="checkbox" checked={heard} disabled={!video || swapping} onChange={(e) => setHeard(e.target.checked)} />{g && !job.sound?.voice ? '화면과 소리를 끝까지 확인했어요' : job.cast ? '브랜드 이름 · 누가 무슨 말을 하는지 · 짝까지 확인했어요' : '브랜드 이름까지 또렷하게 들렸어요'}{job.marks?.some((m) => m.shots.length) ? ' · 로고도 사진과 같아요' : ''}</label>
                <div className="mh-cta">
                  <button type="button" className="mh-vbtn" disabled={!heard || sending || swapping || !quote?.ready || liveJob} onClick={() => setConfirm({ kind: 'final', draftId: job.id, sha: heardSha, note: job.finalNote })}>완성하기 · {prices.final} 크레딧</button>
                  {canAgain(job) && <button type="button" className="mh-vbtn2" disabled={!(g ? goodsForm?.ready : quote?.ready) || photos.busy || swapping} onClick={() => void again(job)}>다른 초안 다시 만들기 · {prices.draft} 크레딧</button>}
                  <p className="mh-why">완성은 되돌릴 수 없어서 귀로 한 번 확인해요{liveJob ? ' · 만드는 영상이 끝나면 완성할 수 있어요' : ''}</p>
                </div>
              </>
            )}
            {job.state === 'saved' && job.stage === 'final' && (
              <div className="mh-cta">
                <button type="button" className="mh-vbtn" disabled={!video} onClick={() => video && downloadCf(video, job.id)}><Download className="w-4 h-4" />내려받기</button>
                <button type="button" className="mh-vbtn2" disabled={sending || !job.sha256} onClick={() => void postSns()}><Send className="w-4 h-4" />SNS 에 게시</button>
              </div>
            )}
          </div>
        </div>
      );
    }
    return (
      <div className="mh-gwrap">
        <div className="mh-grid6">
          {shown.map((r, i) => <ExampleCard key={r.id} url={r.url} labels={r.labels} ind={indName(r)} i={i} onOpen={() => openView(r.id)} />)}
          {shown.length === 0 && <div className="mh-gempty">{quote ? '이 업종 예시는 아직 없어요' : '예시를 불러오는 중이에요'}</div>}
        </div>
      </div>
    );
  })();

  // ── 내 영상 창 ──
  const mineRows = useMemo(() => {
    const q = mq.trim();
    const list = jobs.filter((j) => (mf === 'all' || j.stage === mf) && (!q || titleOf(j).includes(q) || (j.brief?.brand ?? '').includes(q)));
    return ms === 'old' ? [...list].reverse() : list;
  }, [jobs, mf, mq, ms]);

  return (
    <ZoneFrame
      moduleId="video-studio"
      blocks={[
        ...(quoteErr ? [{ text: quoteErr, actionLabel: '다시 불러오기', onAction: () => void loadQuote(), tone: 'rose' as const }] : []),
        ...(quote?.ready && goodsForm && !goodsForm.ready ? [{ text: '상품만 나오는 CF 는 준비 중이에요. 모델이 말하는 CF 는 지금 만들 수 있어요.' }] : []),
        ...(quote && !quote.ready ? [{ text: '영상 만들기는 준비 중이에요. 예시는 지금 볼 수 있고, 열리면 이 화면에서 바로 만들 수 있어요.' }] : []),
      ]}
    >
      {/* ★ C214 메뉴 = 고객이 처음 정하는 것 하나(사람이 나오나)로 묶음 · 내 영상은 화면 폭 전체 */}
      <div className={`mh mh-video mh-entry${goodsForm ? '' : ' solo'}`}>
        <section className="mh-egrp" aria-label="모델이 말하는 CF">
          <h2>모델이 말하는 CF<span>사람이 나와 우리 상품을 소개해요</span></h2>
          <div className={`mh-ecards${models.length ? ' two' : ''}`}>
            <HubVideoExampleCard
              samples={samples.map((r) => ({ id: r.id, ind: indName(r), kind: r.labels.kind, url: r.url }))}
              industries={new Set(samples.map((r) => r.industry)).size}
              onOpen={openEx} />
            {models.length > 0 && <HubModelCard models={models} max={gridMax} onOpen={() => openModels('list')} />}
          </div>
        </section>
        {goodsForm && (
          <section className="mh-egrp" aria-label="상품만 나오는 CF">
            <h2>상품만 나오는 CF<span>사람 없이 나레이션과 음악으로</span></h2>
            <div className="mh-ecards"><HubProductCfCard shows={goodsShows} onOpen={() => openGoods()} /></div>
          </section>
        )}
      </div>
      <div className="mh mh-video">
        <HubVideoStrip phase={jobsPhase} hasData={hasJobs} total={jobs.length} capped={capped} finals={finals} drafts={drafts}
          items={jobs.slice(0, 5).map((j) => ({ id: j.id, title: titleOf(j), stage: j.stage, state: j.state, date: fmtDate(j.createdAt), goods: isGoods(j) }))}
          onOpen={(id) => void openFromMine(id)} onAll={() => { drop(); setMf('all'); setMq(''); setMineOpen(true); }} onReload={() => void loadJobs()} />
      </div>
      <div className="mh mh-video mh-more">
        <span>그 밖에</span>
        <button type="button" onClick={() => navigate('/image-studio/shorts-cf')}>대본 · 컷부터 직접 쓰기</button>
        <button type="button" onClick={() => navigate('/audio-studio')}>음원 스튜디오에서 음악 만들기</button>
      </div>

      <HubModal open={exOpen} onClose={closeEx} tone="video" title={head.t} desc={head.d} toolbar={toolbar}>
        {/* key = 화면이 바뀌면 새로 그림(앞 화면에서 내려 둔 스크롤이 남아 다음 화면이 중간부터 열리지 않게) */}
        <Fragment key={step}>{body}</Fragment>
      </HubModal>

      <MinePagerModal<MineFilter, CfJob>
        open={mineOpen} onClose={() => setMineOpen(false)} tone="video" title="내 영상"
        desc={capped ? `최근 ${LIST_CAP}편까지 보여요 · 누르면 열어서 듣고 완성 · 내려받기 · SNS 게시를 해요` : '누르면 열어서 듣고 완성 · 내려받기 · SNS 게시를 해요'}
        filters={[{ key: 'all', label: '전체', count: jobs.length }, { key: 'final', label: '완성', count: finals }, { key: 'draft', label: '초안', count: drafts }]}
        filter={mf} onFilter={setMf} query={mq} onQuery={setMq} queryPlaceholder="상품 · 브랜드 찾기"
        sort={ms} onSort={setMs} sortOptions={[{ value: 'new', label: '최근 만든 순' }, { value: 'old', label: '오래된 순' }]}
        rows={mineRows} rowKey={(j) => j.id} emptyText={jobs.length ? '조건에 맞는 영상이 없어요' : '아직 만든 영상이 없어요'}
        renderRow={(j) => (
          <button type="button" className={`mh-vc mine ${tileOf(j)}`} onClick={() => void openFromMine(j.id)}>
            <div className="mh-im"><Clapperboard className="w-7 h-7" /><span>{stateOf(j)}</span></div>
            <div className="mh-in"><b>{titleOf(j)}</b><span>{fmtDate(j.createdAt)} · {isGoods(j) ? '상품만 · ' : ''}{j.stage === 'final' ? '1080p' : '480p'}</span></div>
          </button>
        )} />

      <MallProductPickerModal open={mall !== null} onClose={() => setMall(null)} max={mall?.max ?? 1}
        confirmLabel={many ? '상품 넣기' : undefined} onPick={(p) => void pickMall(p)} />

      <CreditConfirmModal
        open={confirm !== null && (confirm.kind !== 'final' || confirm.sha === heardSha)}
        source={confirm?.kind === 'final' ? 'video-cf-final' : 'video-cf-draft'}
        costOverride={confirm?.kind === 'final' ? prices.final : prices.draft}
        description={confirm?.kind === 'final'
          ? (confirm.note ?? '초안과 같은 대본 · 컷으로 1080p 영상을 만들어요. 몇 분 걸리고, 저장된 영상에만 차감돼요.')
          : `15초 세로 ${brief?.format === 'product' ? '상품 CF' : '영상'} 초안(480p)을 만들어요. ${cfDraftWait(quote?.draftMinutes)} 걸리고, 검사를 통과해 저장된 초안에만 차감돼요.${brief?.cast && castForm && brief.cast.products.length ? ` 짝 · ${cfPairLine(castForm, brief.cast, cast.answers)}` : ''}`}
        onConfirm={() => void (confirm?.kind === 'final' ? submitFinal(confirm.draftId, confirm.sha) : submitDraft())}
        onCancel={() => setConfirm(null)}
      />
    </ZoneFrame>
  );
}
