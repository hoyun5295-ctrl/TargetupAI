import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Camera, Check, ChevronLeft, ImagePlus, Loader2, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import ModalBase from '../modals/ModalBase';
import MallProductPickerModal, { type PickedMallProduct } from '../MallProductPickerModal';
import { uploadOne } from '../panels/FormControls';
import { tplApi, TPL_DOORS, errText, errCode, type TplCard, type TplWizardField, type TplChannel, type TplLiveEvent } from '../tpl-api';
import { creditText } from '../../../constants/credit';
import { COMPANY_PHONE } from '../../../constants/company';
import TemplateFrame from './TemplateFrame';
import PresetListUpload from '../panels/editors/PresetListUpload';

/** 만든 뒤 편집 화면에 한 줄로 알릴 것(포스터 대신 사진 · 비운 문구 · 남은 명단 · 관리자 칸) */
export type BuiltNotice = { posterFallback: boolean; copyFlags: number; presetPending: boolean; /** ★ 2026-12-24 C207 이 계정이 못 넣는 꼬리 칸을 누가 어디서 넣는지 한 문장(없으면 '') */ adminNote: string };

type Step = 'preview' | 'material' | 'human' | 'frame' | 'winners' | 'subject';
type Product = { name: string; price: string; sale_price: string; image: string; url: string };
type Prize = { name: string; count: string; probability: string };
type FrameField = { id: string; label: string; admin: boolean; need: boolean };
type FrameRead = { frame: Record<string, string>; missing: string[]; fields: FrameField[]; is_admin: boolean; legal_source?: 'companies' | 'account' };
type CardPick = { id: string; hash: string; title: string };

const PRODUCTS_MIN = 6;
const PRODUCTS_MAX = 10;
const PRIZES_MAX = 7;
const WIN_MODES = [
  { value: 'random', title: '확률로 바로 결과', desc: '참여하면 정한 확률로 바로 당첨 또는 꽝이 나와요' },
  { value: 'preset_only', title: '정해 둔 고객만 당첨', desc: '올린 명단의 고객만 당첨 · 그 밖은 모두 꽝' },
  { value: 'mixed', title: '정해 둔 고객 + 확률', desc: '명단 고객은 꼭 당첨 · 나머지는 확률로' },
];
const DRAW_MODES = [
  { value: 'random', title: '마감 뒤 자동 추첨', desc: '추첨 시각에 응모한 고객 중에서 무작위로 뽑아요' },
  { value: 'preset', title: '엑셀로 정한 당첨자', desc: '만든 뒤 올린 명단의 고객이 당첨자가 돼요' },
];
const ENTRY = [
  { value: 'token_only', title: '문자 · 메일로 받은 사람만', desc: '추천 · 받은 링크로 들어온 고객만 참여해요' },
  { value: 'anyone', title: '링크를 가진 누구나', desc: '수량이 있는 경품은 문자 · 메일로 받은 사람만 받을 수 있어요' },
];

const EVENT_KIND: Record<string, string> = { roulette: '즉석 놀이', lucky_draw: '응모', limited_quantity: '선착순', instant_coupon: '즉석 쿠폰' };
const SUBJECT_MAX = 80;   // 메일 편집기 제목 칸 상한과 같은 수(서버 buildTemplateEmail EMAIL_SUBJECT_LEN)

const isHttp = (v: string) => /^https?:\/\/\S+$/i.test(v.trim());
const num = (v: string) => { const n = Number(String(v).replace(/[^0-9.]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
const productMissing = (p: Product) => [!p.name.trim() && '이름', !num(p.price) && '가격', !p.image && '사진', !isHttp(p.url) && '구매 주소'].filter(Boolean) as string[];
const newToken = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
const INPUT = 'w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-[13.5px] text-slate-900 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100';
const BTN_GHOST = 'h-10 px-4 rounded-xl text-[13px] font-semibold text-slate-700 border border-slate-300 hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1.5';
const BTN_MAIN = 'h-11 px-5 rounded-xl text-[14px] font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:hover:bg-indigo-600 inline-flex items-center gap-2';

/** 파일 고르기 단추(숨은 입력 하나) */
function FilePick({ accept, onFile, children, disabled, className }: { accept: string; onFile: (f: File) => void; children: ReactNode; disabled?: boolean; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => ref.current?.click()} className={className || BTN_GHOST}>{children}</button>
      <input ref={ref} type="file" accept={accept} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    </>
  );
}

/**
 * ★ 1206 §26-4 0-1 템플릿 마법사 — 단계 = 재료(주소 · 상품 · 경품) → 내용(사람 칸) → (빠졌을 때만) 회사 정보 → [만들기 · ○크레딧] → (지정 명단이면) 명단 올리기.
 * 칸 표 = 서버 등록부 · 판정 = 서버 templateMaterialsOf 하나(재료 단계 = stage material) · 다시 입력 0(회사 정보 · 로고 = 저장값).
 */
export default function DmTemplateWizard({ tpl, initialAge, onClose, onBuilt, channel = 'dm', liveEvents = [] }: {
  tpl: TplCard; initialAge: 'base' | 'senior'; onClose: () => void; onBuilt: (id: string, notice: BuiltNotice) => void;
  /** ★ §26-5 메일 판 = 같은 단계 + C 이벤트 DM 고르기 + 만든 뒤 제목 고르기 · 문 = 메일 문(/email/…) */
  channel?: TplChannel; liveEvents?: TplLiveEvent[];
}) {
  const mail = channel === 'email';
  const doors = TPL_DOORS[channel];
  const mailEvent = mail && tpl.branch === 'C';
  const instant = tpl.blocks.some((b) => b.type === 'roulette');
  const draw = tpl.blocks.some((b) => b.type === 'lucky_draw');
  const [step, setStep] = useState<Step>('preview');
  const [age, setAge] = useState<'base' | 'senior'>(initialAge);
  const [vals, setVals] = useState<Record<string, string>>(instant ? { win_mode: 'random', entry: 'token_only' } : draw ? { draw_mode: 'random' } : {});
  // 구매 주소 출처 = 사람이 적은 값이면 수동(상품을 바꿔도 그대로) · 비우면 다시 자동(읽은 상품 주소를 따름)
  const ctaManual = useRef(false);
  const set = (id: string, v: string) => { if (id === 'cta_url') ctaManual.current = v.trim() !== ''; setVals((cur) => ({ ...cur, [id]: v })); };
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState<string | null>(null);
  // A 상품 하나
  const [url, setUrl] = useState('');
  const [usePhoto, setUsePhoto] = useState(false);
  const [cards, setCards] = useState<CardPick[] | null>(null);
  const [card, setCard] = useState<CardPick | null>(null);
  const [photo, setPhoto] = useState('');
  // 주소 길의 보충 사진 = 그 주소 + 그때 고른 상품(카드 id · hash · 카드 없으면 빈 값)에만 붙는다(상품이 바뀌면 보내지 않음 · 주소 칸 글을 바꾸면 비움 = 돌아와도 다시 붙지 않음) · 사진 길의 사진(photo)과 따로
  const [urlPhoto, setUrlPhoto] = useState<{ key: string; photo: string } | null>(null);
  const urlPhotoKey = (u: string, c: CardPick | null) => JSON.stringify([u.trim(), c?.id ?? '', c?.hash ?? '']);
  const [manualName, setManualName] = useState('');
  const [needPhoto, setNeedPhoto] = useState(false);
  const [readFail, setReadFail] = useState<string | null>(null);
  const [product, setProduct] = useState<{ name: string; photo_url: string } | null>(null);
  // B 상품 모음
  const [products, setProducts] = useState<Product[]>([]);
  const [mallOpen, setMallOpen] = useState(false);
  // C 경품
  const [prizes, setPrizes] = useState<Prize[]>([{ name: '', count: '', probability: '' }]);
  // 회사 정보
  const [frame, setFrame] = useState<FrameRead | null>(null);
  const [framePatch, setFramePatch] = useState<Record<string, string>>({});
  // 만들기 · 명단
  const token = useRef(newToken());
  const [built, setBuilt] = useState<{ id: string; sectionId: string; notice: BuiltNotice } | null>(null);
  const [winnerResult, setWinnerResult] = useState<{ inserted: number; bad: number } | null>(null);
  // 메일 = C 알릴 이벤트 DM · 만든 뒤 제목(후보 셋 중 하나 + 고치기) · 미리 보기 글
  const [eventId, setEventId] = useState('');
  const [mailOut, setMailOut] = useState<{ subject: string; subjects: string[]; preheader: string } | null>(null);
  const [subject, setSubject] = useState('');

  // 회사 정보 단계 유무 = 창을 연 때 한 번 정한다(저장 뒤 빠짐이 0 이 돼도 단계 줄이 흔들리지 않게) · 못 읽으면 단계 없음(발행 관문이 다시 본다)
  const [frameNeeded, setFrameNeeded] = useState(false);
  useEffect(() => {
    tplApi.get(doors.frame)
      .then((r) => { setFrame(r.data as FrameRead); setFrameNeeded(Array.isArray(r.data?.missing) && r.data.missing.length > 0); })
      .catch(() => setFrame(null));
  }, [doors.frame]);

  const preset = (instant && vals.win_mode !== 'random') || (draw && vals.draw_mode === 'preset');
  const needProb = instant && vals.win_mode !== 'preset_only';
  const fieldOf = (id: string) => frame?.fields.find((f) => f.id === id);
  const frameMissing = frame?.missing || [];
  const adminMissing = frame && !frame.is_admin ? frameMissing.filter((id) => fieldOf(id)?.admin) : [];
  const frameAsk = frameMissing.filter((id) => !adminMissing.includes(id));
  // ★ 2026-12-24 C207 정산에 등록된 사업자 = 고객센터에서만 바뀐다 · 그 밖 = 회사 관리자(옛: 관리 화면 링크 = 넣는 칸이 없는 막다른 길)
  const adminNote = adminMissing.length ? `보내기 전에 채워 주세요: ${adminMissing.map((x) => fieldOf(x)?.label || x).join(' · ')}(${frame?.legal_source === 'account' ? `정산에 등록된 사업자 정보라 고객센터 ${COMPANY_PHONE}에서 채워 드려요` : '관리자 계정의 AI 메모리 → 브랜드 학습 → 기본정보'})` : '';
  const humanFields = tpl.wizard.filter((w) => w.step === 'human' && w.id !== 'win_mode' && !(w.id === 'entry' && preset));
  const hasHuman = humanFields.length > 0;
  // 만들기 전 단계 줄(사람 칸 없는 판 = 내용 단계 없음 · 메일 C) · 만든 뒤 = 명단(DM 지정) · 제목(메일)
  const flow = useMemo<Step[]>(() => ['material', ...(hasHuman ? ['human' as Step] : []), ...(frameNeeded ? ['frame' as Step] : [])], [hasHuman, frameNeeded]);
  const steps = useMemo(() => [
    { id: 'material' as Step, label: '재료' },
    ...(hasHuman ? [{ id: 'human' as Step, label: '내용' }] : []),
    ...(frameNeeded ? [{ id: 'frame' as Step, label: '회사 정보' }] : []),
    ...(preset ? [{ id: 'winners' as Step, label: '당첨자 명단' }] : []),
    ...(mail ? [{ id: 'subject' as Step, label: '제목' }] : []),
  ], [hasHuman, frameNeeded, preset, mail]);
  const pickedEvent = liveEvents.find((e) => e.id === eventId) || null;

  // ── 재료 판정 = 서버 견적(stage material · 차감 0) ──
  const aInput = (o: { card?: CardPick | null; photo?: string; name?: string; byPhoto?: boolean } = {}) => {
    const c = o.card !== undefined ? o.card : card;
    if (o.byPhoto ?? usePhoto) return { photo_url: o.photo !== undefined ? o.photo : photo, product_name: (o.name ?? manualName).trim() };
    const ph = o.photo !== undefined ? o.photo : urlPhoto && urlPhoto.key === urlPhotoKey(url, c) ? urlPhoto.photo : '';
    return { product_url: url.trim(), ...(c ? { card_id: c.id, card_hash: c.hash } : {}), ...(ph ? { photo_url: ph } : {}) };
  };
  const materialInput = (): Record<string, unknown> => {
    if (mailEvent) return { event_dm_id: eventId };
    if (tpl.branch === 'A') return aInput();
    if (tpl.branch === 'B') return { products: products.map((p) => ({ name: p.name.trim(), price: p.price, sale_price: p.sale_price || undefined, image: p.image, url: p.url.trim() })) };
    return { prizes: prizes.map((p) => ({ name: p.name.trim(), count: Number(p.count), probability: Number(p.probability) })), win_mode: vals.win_mode };
  };
  const quoteMaterial = (input: Record<string, unknown>) => tplApi.post(doors.quote, { key: tpl.key, stage: 'material', input });
  const uploadTo = (f: File) => uploadOne(f, mail ? '/email/upload-image' : '/dm/upload-image');

  // 상품 읽기 차례 = 상품 출처(주소 · 주소 길 ↔ 사진 길)가 바뀔 때마다 올림 · 앞 읽기 응답 · 그 사이 올린 사진 결과 · 캡처 읽기는 버린다
  const readSeq = useRef(0);
  const dropRead = () => { readSeq.current++; setBusy((b) => (b === 'read' ? '' : b)); };
  const readA = async (input: Record<string, unknown>) => {
    const seq = ++readSeq.current;
    setBusy('read'); setErr(null);
    try {
      const r = await quoteMaterial(input);
      if (seq !== readSeq.current) return;
      setProduct(r.data?.product || null); setNeedPhoto(false); setReadFail(null); setCards((cur) => (input.card_id ? cur : null));
      // 자동 구매 주소 = 이번 상품 주소(사진 · 캡처로 읽은 상품 = 주소 없음 → 비움) · 수동 값은 그대로
      if (!ctaManual.current) setVals((cur) => ({ ...cur, cta_url: String(input.product_url || '') }));
    } catch (e: any) {
      if (seq !== readSeq.current) return;
      const code = errCode(e);
      setProduct(null);
      if (code === 'CARD_REQUIRED') { setCards(Array.isArray(e?.response?.data?.cards) ? e.response.data.cards : []); setCard(null); }
      else if (code === 'PHOTO_REQUIRED') setNeedPhoto(true);
      else if (code === 'PAGE_CHANGED') { setCards(null); setCard(null); setUrlPhoto(null); setErr(errText(e, '상품 페이지가 바뀌었어요. 주소를 다시 읽어 주세요.')); }
      else if (input.product_url && code !== 'TEMPLATE_MATERIAL' && e?.response?.status && e.response.status < 500) setReadFail(errText(e, '상품 주소를 읽지 못했어요. 캡처나 상품 사진으로 올려 주세요.'));
      else setErr(errText(e, '상품을 확인하지 못했어요. 잠시 후 다시 눌러 주세요.'));
    } finally { if (seq === readSeq.current) setBusy(''); }
  };
  const upload = async (f: File, then: (u: string) => void) => {
    const seq = readSeq.current;
    setBusy('upload'); setErr(null);
    // 끝 = 올리기 표시만 내린다(then 이 이어 건 상품 읽기의 'read' 는 그 읽기가 내린다)
    try { const u = await uploadTo(f); if (seq === readSeq.current) then(u); } catch (e: any) { setErr(errText(e, '사진을 올리지 못했어요. 다시 올려 주세요.')); } finally { setBusy((b) => (b === 'upload' ? '' : b)); }
  };
  const capture = async (f: File) => {
    const seq = readSeq.current;
    setBusy('capture'); setErr(null);
    try {
      const shot = await uploadTo(f);
      if (seq !== readSeq.current) { setBusy(''); return; }   // 올리는 동안 주소를 바꿈 = 유료 캡처 읽기 0
      const r = await tplApi.post(doors.capture, { image_url: shot });
      if (seq !== readSeq.current) { setBusy(''); return; }
      setUsePhoto(true); setReadFail(null); setPhoto(String(r.data?.photo_url || '')); setManualName(String(r.data?.product_name || ''));
      setBusy('');
      await readA(aInput({ byPhoto: true, photo: String(r.data?.photo_url || ''), name: String(r.data?.product_name || '') }));
    } catch (e: any) { setErr(errText(e, '캡처를 읽지 못했어요. 상품 사진과 이름으로 올려 주세요.')); setBusy(''); }
  };

  const prizeSum = prizes.reduce((a, p) => a + (Number(p.probability) || 0), 0);
  const per1000 = Math.round(prizes.reduce((a, p) => a + Math.min(((Number(p.probability) || 0) / 100) * 1000, Number(p.count) || 0), 0));
  const materialReady = mailEvent
    ? !!pickedEvent
    : tpl.branch === 'A'
    ? !!product
    : tpl.branch === 'B'
      ? products.length >= PRODUCTS_MIN && products.length <= PRODUCTS_MAX && products.every((p) => productMissing(p).length === 0)
      : prizes.length > 0 && prizes.every((p) => p.name.trim() && Number(p.count) >= 1 && (!needProb || (Number(p.probability) > 0 && Number(p.probability) <= 100))) && (!needProb || prizeSum <= 100);
  const humanMissing = humanFields.filter((w) => w.required && !String(vals[w.id] || '').trim()).map((w) => w.label);

  const lastBeforeBuild: Step = flow[flow.length - 1];
  const nextOf = (s: Step): Step => flow[flow.indexOf(s) + 1] || lastBeforeBuild;
  const toHuman = async () => {
    if (tpl.branch === 'A') { setStep(nextOf('material')); return; }
    setBusy('check'); setErr(null);
    try { await quoteMaterial(materialInput()); setStep(nextOf('material')); } catch (e: any) { setErr(errText(e, '재료를 확인하지 못했어요. 잠시 후 다시 눌러 주세요.')); } finally { setBusy(''); }
  };

  // ── 만들기(견적대로 · 같은 시도 토큰 = 한 번 차감) ──
  const build = async () => {
    setBusy('build'); setErr(null);
    try {
      if (step === 'frame') {
        const patch = Object.fromEntries(Object.entries(framePatch).filter(([k, v]) => v.trim() && frameAsk.includes(k)));
        if (Object.keys(patch).length) {
          const fr = await tplApi.put(doors.frame, patch);
          setFrame((cur) => (cur ? { ...cur, frame: fr.data?.frame || cur.frame, missing: fr.data?.missing || cur.missing } : cur));
        }
      }
      const r = await tplApi.post(doors.build, { key: tpl.key, input: { ...vals, ...materialInput() }, age, expected_cost: tpl.quote.total, attempt_token: token.current });
      if (mail) {
        const c = r.data?.campaign || {};
        const out = {
          subject: String(c.subject || ''),
          subjects: Array.isArray(r.data?.subjects) ? r.data.subjects.map(String).filter(Boolean) : [],
          preheader: String(r.data?.preheader || ''),
        };
        setMailOut(out); setSubject(out.subject);
        setBuilt({
          id: String(c.id || ''), sectionId: '',
          notice: { posterFallback: false, copyFlags: Array.isArray(r.data?.copy_flags) ? r.data.copy_flags.length : 0, presetPending: false, adminNote },
        });
        setStep('subject');
        return;
      }
      const id = String(r.data?.dm?.id || '');
      const notice: BuiltNotice = {
        posterFallback: r.data?.poster_fallback === true,
        copyFlags: Array.isArray(r.data?.copy_flags) ? r.data.copy_flags.length : 0,
        presetPending: !!r.data?.preset_section_id,
        adminNote,
      };
      if (r.data?.preset_section_id) { setBuilt({ id, sectionId: String(r.data.preset_section_id), notice }); setStep('winners'); return; }
      onBuilt(id, notice);
    } catch (e: any) {
      if (errCode(e) === 'QUOTE_CHANGED') setErr('비용이 바뀌었어요. 창을 닫고 템플릿을 다시 골라 주세요.');
      else setErr(errText(e, mail ? '메일을 만들지 못했어요. 잠시 후 다시 눌러 주세요.' : 'DM 을 만들지 못했어요. 잠시 후 다시 눌러 주세요.'));
    } finally { setBusy(''); }
  };
  // 메일 = 고른 · 고친 제목 저장(지금 캠페인 PATCH subject) → 편집 화면 · 바뀐 것 없으면 저장 0
  const finishMail = async () => {
    if (!built || !mailOut) return;
    const s = subject.trim();
    if (s && s !== mailOut.subject) {
      setBusy('subject'); setErr(null);
      try { await tplApi.patch(`/api/email/campaigns/${built.id}`, { subject: s }); } catch (e: any) { setErr(errText(e, '제목을 저장하지 못했어요. 다시 눌러 주세요.')); setBusy(''); return; }
      setBusy('');
    }
    onBuilt(built.id, built.notice);
  };

  // 차감이 걸린 요청 중 = 닫기 0(만들기 · 제목 저장 · 캡처 읽기 · 닫은 뒤 유료 요청 0)
  const closeLocked = busy === 'build' || busy === 'subject' || busy === 'capture';
  const cost = `${tpl.quote.total}크레딧`;
  const stepIdx = steps.findIndex((s) => s.id === step);

  // ── 그리기 ──
  const choiceCards = (opts: typeof WIN_MODES, value: string, onPick: (v: string) => void, name: string) => (
    <div role="radiogroup" aria-label={name} className="grid gap-2 sm:grid-cols-3">
      {opts.map((o) => {
        const on = value === o.value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onPick(o.value)}
            className={`text-left rounded-xl border px-3 py-2.5 transition ${on ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
            <div className="flex items-center gap-1.5 text-[13px] font-bold text-slate-900">{on && <Check className="w-3.5 h-3.5 text-indigo-600" />}{o.title}</div>
            <div className="text-[11.5px] text-slate-500 mt-0.5 leading-snug">{o.desc}</div>
          </button>
        );
      })}
    </div>
  );
  const label = (text: string, required?: boolean, hint?: string) => (
    <div className="flex items-baseline gap-1.5 mb-1.5">
      <span className="text-[13px] font-bold text-slate-800">{text}</span>
      {required && <span className="text-[11px] font-semibold text-rose-500">꼭</span>}
      {hint && <span className="text-[11.5px] text-slate-400">{hint}</span>}
    </div>
  );
  const humanInput = (w: TplWizardField) => {
    const v = vals[w.id] || '';
    if (w.kind === 'choice' && w.id === 'entry') return choiceCards(ENTRY, v || 'token_only', (x) => set(w.id, x), w.label);
    if (w.kind === 'choice' && w.id === 'draw_mode') return choiceCards(DRAW_MODES, v || 'random', (x) => set(w.id, x), w.label);
    if (w.kind === 'long') return <textarea value={v} onChange={(e) => set(w.id, e.target.value)} rows={3} className={`${INPUT} h-auto py-2`} />;
    if (w.kind === 'date') return <input type="datetime-local" value={v} onChange={(e) => set(w.id, e.target.value)} className={INPUT} />;
    return <input value={v} onChange={(e) => set(w.id, e.target.value)} inputMode={w.kind === 'price' ? 'numeric' : w.kind === 'url' ? 'url' : undefined}
      placeholder={w.kind === 'url' ? 'https://' : w.kind === 'price' ? '숫자만' : ''} className={INPUT} />;
  };

  const materialA = (
    <div className="space-y-4">
      {!usePhoto && (
        <div>
          {label('상품 주소', true, '상품 페이지 주소를 넣으면 글 · 사진을 읽어요')}
          <div className="flex gap-2">
            <input value={url} onChange={(e) => { dropRead(); if (e.target.value.trim() !== url.trim()) setUrlPhoto(null); setUrl(e.target.value); setProduct(null); setCards(null); setCard(null); setReadFail(null); setNeedPhoto(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && isHttp(url) && !busy) void readA(aInput({ card: null })); }}
              placeholder="https://" inputMode="url" className={INPUT} />
            <button type="button" disabled={!isHttp(url) || !!busy} onClick={() => void readA(aInput({ card: null }))} className={`${BTN_GHOST} shrink-0`}>
              {busy === 'read' ? <Loader2 className="w-4 h-4 animate-spin" /> : null}상품 읽기
            </button>
          </div>
        </div>
      )}
      {cards && !product && (
        <div>
          {label('읽은 상품이 여럿이에요', true, '만들 상품 하나를 골라 주세요')}
          <div className="grid gap-1.5 max-h-52 overflow-y-auto pr-1">
            {cards.map((c) => (
              <button key={c.id} type="button" disabled={!!busy} onClick={() => { setCard(c); void readA(aInput({ card: c })); }}
                className={`text-left h-10 px-3 rounded-lg border text-[13px] truncate ${card?.id === c.id ? 'border-indigo-500 bg-indigo-50 font-semibold' : 'border-slate-200 hover:border-slate-300'}`}>{c.title || '이름 없는 상품'}</button>
            ))}
          </div>
        </div>
      )}
      {needPhoto && !usePhoto && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-center gap-3">
          <div className="flex-1 text-[12.5px] text-amber-900">이 상품에는 사진이 없어요. 상품 사진을 올려 주세요.</div>
          <FilePick accept="image/*" disabled={!!busy} onFile={(f) => void upload(f, (u) => { setUrlPhoto({ key: urlPhotoKey(url, card), photo: u }); void readA(aInput({ photo: u })); })}><ImagePlus className="w-4 h-4" />사진 올리기</FilePick>
        </div>
      )}
      {readFail && !usePhoto && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
          <div className="text-[12.5px] text-slate-700">{readFail}</div>
          <div className="flex flex-wrap gap-2 mt-2.5">
            <FilePick accept="image/*" disabled={!!busy} onFile={(f) => void capture(f)}>
              {busy === 'capture' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}캡처로 읽기 · {creditText('event-image-extract')}
            </FilePick>
            <button type="button" className={BTN_GHOST} onClick={() => { dropRead(); setUsePhoto(true); setReadFail(null); setProduct(null); }}><ImagePlus className="w-4 h-4" />사진과 이름으로</button>
          </div>
        </div>
      )}
      {usePhoto && (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-20 h-20 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
              {photo ? <img src={photo} alt="상품 사진" className="w-full h-full object-cover" /> : <ImagePlus className="w-6 h-6 text-slate-300" />}
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <FilePick accept="image/*" disabled={!!busy} onFile={(f) => void upload(f, (u) => { setPhoto(u); setProduct(null); })}>{busy === 'upload' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}{photo ? '사진 바꾸기' : '상품 사진 올리기'}</FilePick>
              <input value={manualName} onChange={(e) => { setManualName(e.target.value); setProduct(null); }} placeholder="상품 이름" className={INPUT} />
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={!photo || !manualName.trim() || !!busy} onClick={() => void readA(aInput({ byPhoto: true }))} className={BTN_GHOST}>{busy === 'read' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}이 사진으로</button>
            <button type="button" className="h-10 px-3 text-[12.5px] font-semibold text-slate-500 hover:text-slate-800" onClick={() => { dropRead(); setUsePhoto(false); setProduct(null); }}>상품 주소로 돌아가기</button>
          </div>
        </div>
      )}
      {product && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 flex items-center gap-3">
          {product.photo_url && <img src={product.photo_url} alt="" className="w-14 h-14 rounded-lg object-cover bg-white shrink-0" />}
          <div className="min-w-0">
            <div className="text-[11.5px] font-semibold text-emerald-700">이 상품으로 만들어요</div>
            <div className="text-[14px] font-bold text-slate-900 truncate">{product.name || '상품'}</div>
          </div>
        </div>
      )}
    </div>
  );

  const setProduct_ = (i: number, patch: Partial<Product>) => setProducts((cur) => cur.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const fromMall = (list: PickedMallProduct[]) => {
    setMallOpen(false);
    setProducts((cur) => [...cur, ...list.map((m) => ({
      name: m.name || '', price: m.price ? String(m.price) : '', sale_price: m.salePrice && m.salePrice < m.price ? String(m.salePrice) : '',
      image: m.imageUrl || '', url: m.productUrl || '',
    }))].slice(0, PRODUCTS_MAX));
  };
  const materialB = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setMallOpen(true)} disabled={products.length >= PRODUCTS_MAX} className={BTN_GHOST}><ShoppingBag className="w-4 h-4" />연동몰에서 불러오기</button>
        <button type="button" onClick={() => setProducts((cur) => [...cur, { name: '', price: '', sale_price: '', image: '', url: '' }])} disabled={products.length >= PRODUCTS_MAX} className={BTN_GHOST}><Plus className="w-4 h-4" />직접 추가</button>
        <span className={`ml-auto text-[12.5px] font-semibold tabular-nums ${products.length >= PRODUCTS_MIN && products.length <= PRODUCTS_MAX ? 'text-emerald-600' : 'text-slate-500'}`}>{products.length}개 · {PRODUCTS_MIN} ~ {PRODUCTS_MAX}개</span>
      </div>
      {products.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-[13px] text-slate-500">상품을 {PRODUCTS_MIN}개 이상 넣어 주세요. 연동몰이 있으면 검색해서 바로 넣을 수 있어요.</div>}
      <div className="space-y-2 max-h-[46vh] overflow-y-auto pr-1">
        {products.map((p, i) => {
          const miss = productMissing(p);
          const bad = (k: string) => (miss.includes(k) ? 'border-rose-300 bg-rose-50/40' : '');
          return (
            <div key={i} className={`rounded-xl border p-2.5 flex gap-2.5 ${miss.length ? 'border-rose-200' : 'border-slate-200'}`}>
              <FilePick accept="image/*" disabled={!!busy} onFile={(f) => void upload(f, (u) => setProduct_(i, { image: u }))}
                className={`w-16 h-16 rounded-lg border overflow-hidden shrink-0 flex items-center justify-center ${p.image ? 'border-slate-200' : 'border-dashed border-rose-300 bg-rose-50/40'}`}>
                {p.image ? <img src={p.image} alt="" className="w-full h-full object-cover" /> : <ImagePlus className="w-5 h-5 text-rose-300" />}
              </FilePick>
              <div className="flex-1 min-w-0 grid grid-cols-2 gap-1.5">
                <input aria-label="상품 이름" value={p.name} onChange={(e) => setProduct_(i, { name: e.target.value })} placeholder="상품 이름" className={`${INPUT} h-9 col-span-2 ${bad('이름')}`} />
                <input aria-label="정가" value={p.price} onChange={(e) => setProduct_(i, { price: e.target.value })} placeholder="정가" inputMode="numeric" className={`${INPUT} h-9 ${bad('가격')}`} />
                <input aria-label="판매가" value={p.sale_price} onChange={(e) => setProduct_(i, { sale_price: e.target.value })} placeholder="판매가(있으면)" inputMode="numeric" className={`${INPUT} h-9`} />
                <input aria-label="구매 주소" value={p.url} onChange={(e) => setProduct_(i, { url: e.target.value })} placeholder="구매 주소 https://" inputMode="url" className={`${INPUT} h-9 col-span-2 ${bad('구매 주소')}`} />
              </div>
              <button type="button" aria-label="이 상품 빼기" disabled={!!busy} onClick={() => setProducts((cur) => cur.filter((_, j) => j !== i))} className="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center shrink-0"><Trash2 className="w-4 h-4" /></button>
            </div>
          );
        })}
      </div>
      <MallProductPickerModal open={mallOpen} onClose={() => setMallOpen(false)} onPick={fromMall} max={PRODUCTS_MAX - products.length} />
    </div>
  );

  const setPrize = (i: number, patch: Partial<Prize>) => setPrizes((cur) => cur.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const materialC = (
    <div className="space-y-4">
      {instant && (
        <div>
          {label('당첨 방식', true)}
          {choiceCards(WIN_MODES, vals.win_mode || 'random', (x) => set('win_mode', x), '당첨 방식')}
        </div>
      )}
      <div>
        {label('경품', true, `${PRIZES_MAX}개까지${needProb ? ' · 확률 합 100% 이하(나머지 = 꽝)' : ''}`)}
        <div className="space-y-1.5">
          {prizes.map((p, i) => (
            <div key={i} className="flex flex-wrap sm:flex-nowrap gap-1.5 items-center">
              <input aria-label="경품 이름" value={p.name} onChange={(e) => setPrize(i, { name: e.target.value })} placeholder={`${i + 1}등 경품 이름`} className={`${INPUT} h-9 min-w-0 basis-full sm:basis-auto sm:flex-1`} />
              <input aria-label="수량" value={p.count} onChange={(e) => setPrize(i, { count: e.target.value.replace(/[^0-9]/g, '') })} placeholder="수량" inputMode="numeric" className={`${INPUT} h-9 w-20`} />
              {needProb && (
                <div className="relative w-24">
                  <input aria-label="확률" value={p.probability} onChange={(e) => setPrize(i, { probability: e.target.value.replace(/[^0-9.]/g, '') })} placeholder="확률" inputMode="decimal" className={`${INPUT} h-9 pr-7`} />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-slate-400">%</span>
                </div>
              )}
              <button type="button" aria-label="이 경품 빼기" disabled={prizes.length <= 1} onClick={() => setPrizes((cur) => cur.filter((_, j) => j !== i))} className="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 flex items-center justify-center shrink-0"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
        </div>
        <button type="button" disabled={prizes.length >= PRIZES_MAX} onClick={() => setPrizes((cur) => [...cur, { name: '', count: '', probability: '' }])} className="mt-2 h-8 px-3 rounded-lg text-[12.5px] font-semibold text-indigo-600 hover:bg-indigo-50 disabled:opacity-40 inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" />경품 더하기</button>
        {needProb && (
          <div className={`mt-2 text-[12.5px] ${prizeSum > 100 ? 'text-rose-600 font-semibold' : 'text-slate-600'}`}>
            {prizeSum > 100 ? `확률 합이 ${Math.round(prizeSum * 100) / 100}% 예요. 100% 이하로 맞춰 주세요.` : `꽝 ${Math.round((100 - prizeSum) * 100) / 100}% · 1,000명이 참여하면 약 ${per1000.toLocaleString()}명 당첨`}
          </div>
        )}
        <div className="mt-1 text-[11.5px] text-slate-400">한 사람은 한 번만 참여해요.</div>
      </div>
    </div>
  );

  const frameStep = frame && (
    <div className="space-y-3">
      <div className="rounded-xl bg-indigo-50/60 border border-indigo-100 px-3 py-2.5 text-[12.5px] text-indigo-900">회사 정보는 한 번만 넣으면 다음부터 모든 {mail ? 'DM · 메일' : 'DM'} 머리 · 꼬리에 자동으로 들어가요.</div>
      {frameAsk.map((id) => {
        const f = fieldOf(id);
        if (!f) return null;
        if (id === 'logo_url') {
          return (
            <div key={id}>
              {label(f.label, f.need, '브랜드 이름이 있으면 비워도 돼요')}
              <div className="flex items-center gap-3">
                <div className="w-24 h-12 rounded-lg border border-slate-200 bg-white flex items-center justify-center overflow-hidden">{framePatch.logo_url ? <img src={framePatch.logo_url} alt="로고" className="max-w-full max-h-full object-contain" /> : <ImagePlus className="w-5 h-5 text-slate-300" />}</div>
                <FilePick accept="image/*" disabled={!!busy} onFile={(file) => void upload(file, (u) => setFramePatch((cur) => ({ ...cur, logo_url: u })))}>로고 올리기</FilePick>
              </div>
            </div>
          );
        }
        return (
          <div key={id}>
            {label(f.label, f.need)}
            <input value={framePatch[id] || ''} onChange={(e) => setFramePatch((cur) => ({ ...cur, [id]: e.target.value }))} className={INPUT} />
          </div>
        );
      })}
      {adminMissing.length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-[12.5px] text-amber-900">
          {adminNote}. 한 번 넣으면 모든 {mail ? 'DM · 메일' : 'DM'}에 들어가고, 지금은 그대로 만들어도 돼요.
        </div>
      )}
    </div>
  );

  const materialMailC = (
    <div className="space-y-3">
      {liveEvents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 py-8 px-4 text-center">
          <div className="text-[13.5px] font-bold text-slate-800">알릴 이벤트 DM 이 아직 없어요</div>
          <div className="text-[12.5px] text-slate-500 mt-1 leading-relaxed">이벤트 DM 을 먼저 만들고 발행하면 여기서 골라 메일로 알릴 수 있어요.</div>
          <a href="/dm-builder" className={`${BTN_GHOST} mt-3`}>이벤트 DM 먼저 만들기</a>
        </div>
      ) : (
        <>
          {label('알릴 이벤트 DM', true, '발행한 이벤트 DM 만 보여요')}
          <div role="radiogroup" aria-label="알릴 이벤트 DM" className="grid gap-2 max-h-[46vh] overflow-y-auto pr-1">
            {liveEvents.map((ev) => {
              const on = ev.id === eventId;
              return (
                <button key={ev.id} type="button" role="radio" aria-checked={on} onClick={() => setEventId(ev.id)}
                  className={`text-left rounded-xl border p-2.5 flex items-center gap-3 transition ${on ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <img src={ev.still} alt="" className="w-20 h-[46px] rounded-lg object-cover bg-slate-100 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-bold text-slate-900 truncate">{ev.title || '제목 없는 이벤트 DM'}</div>
                    <div className="text-[11.5px] text-slate-500 truncate">{[...new Set(ev.kinds.map((k) => EVENT_KIND[k] || k))].join(' · ')}{ev.period ? ` · ${ev.period}` : ''}</div>
                  </div>
                  {on && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                </button>
              );
            })}
          </div>
        </>
      )}
      {pickedEvent?.token_only && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 text-[12.5px] text-slate-600 leading-relaxed">
          문자 · 메일로 받은 분만 참여하는 이벤트예요. 고객 명단으로 보내면 받는 분마다 개인 링크가 붙어요. 직접 넣은 주소는 개인 링크가 없어 참여할 수 없어요.
        </div>
      )}
    </div>
  );

  const subjectStep = mailOut && (
    <div className="space-y-4">
      <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-[13px] text-emerald-900 font-semibold">메일 초안을 만들었어요. 받은편지함에 보일 제목을 정해 주세요.</div>
      {mailOut.subjects.length > 0 && (
        <div>
          {label('제목 후보', false, '하나를 고르고 아래에서 고쳐 써도 돼요')}
          <div role="radiogroup" aria-label="제목 후보" className="grid gap-1.5">
            {mailOut.subjects.map((s) => {
              const on = s === subject.trim();
              return (
                <button key={s} type="button" role="radio" aria-checked={on} onClick={() => setSubject(s)}
                  className={`text-left rounded-lg border px-3 py-2 text-[13px] flex items-start gap-2 ${on ? 'border-indigo-500 bg-indigo-50 font-semibold text-slate-900' : 'border-slate-200 text-slate-700 hover:border-slate-300'}`}>
                  <span className={`mt-0.5 w-3.5 h-3.5 rounded-full border-2 shrink-0 ${on ? 'border-indigo-600 bg-indigo-600' : 'border-slate-300'}`} />
                  <span className="min-w-0 break-keep">{s}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div>
        {label('제목', true, `${subject.length} / ${SUBJECT_MAX}자`)}
        <input value={subject} maxLength={SUBJECT_MAX} onChange={(e) => setSubject(e.target.value)} className={INPUT} aria-label="메일 제목" />
        <div className="mt-1 text-[11.5px] text-slate-400">(광고) 표기는 보낼 때 자동으로 붙어요.</div>
      </div>
      <div>
        {label('미리 보기 글', false, '받은편지함에서 제목 옆에 보여요')}
        <div className={`rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[13px] ${mailOut.preheader ? 'text-slate-700' : 'text-slate-400'}`}>{mailOut.preheader || '비어 있어요'}</div>
        <div className="mt-1 text-[11.5px] text-slate-400">편집 화면의 「받은편지함에 보이는 글」에서 고칠 수 있어요.</div>
      </div>
    </div>
  );

  const winnersStep = (
    <div className="space-y-3">
      <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-[13px] text-emerald-900 font-semibold">DM 초안을 만들었어요. 이제 당첨자 명단을 올려 주세요.</div>
      {built && <PresetListUpload dmId={built.id} sectionId={built.sectionId} kind={draw ? 'draw' : 'instant'} prizes={prizes.map((p, i) => ({ rank: i + 1, name: p.name }))} onDone={setWinnerResult} />}
    </div>
  );

  const footer = (() => {
    if (step === 'subject') {
      return (
        <div className="flex items-center gap-3 w-full">
          <span className="text-[12px] text-slate-500">보내기 전에 완성 저장 {creditText('email-campaign-complete')}</span>
          <button type="button" className={`${BTN_MAIN} ml-auto`} disabled={!subject.trim() || !!busy} onClick={() => void finishMail()}>
            {busy === 'subject' ? <Loader2 className="w-4 h-4 animate-spin" /> : null}편집 화면으로
          </button>
        </div>
      );
    }
    if (step === 'preview') {
      return (
        <div className="flex items-center gap-3 w-full">
          <span className="text-[12.5px] text-slate-500">만들기 {cost} · 견적 그대로 차감돼요</span>
          <button type="button" className={`${BTN_MAIN} ml-auto`} onClick={() => setStep('material')}>이 템플릿으로</button>
        </div>
      );
    }
    if (step === 'winners') {
      return (
        <div className="flex items-center gap-3 w-full">
          {!winnerResult && <span className="text-[12px] text-slate-500">나중에 편집 화면의 이 블록에서 올려도 돼요 · 올리기 전에는 보낼 수 없어요</span>}
          <button type="button" className={`${BTN_MAIN} ml-auto`} disabled={!!busy}
            onClick={() => built && onBuilt(built.id, { ...built.notice, presetPending: !winnerResult || winnerResult.inserted === 0 })}>편집 화면으로</button>
        </div>
      );
    }
    const at = flow.indexOf(step);
    const back: Step | null = at === 0 ? 'preview' : at > 0 ? flow[at - 1] : null;
    const isLast = step === lastBeforeBuild;
    const canNext = step === 'material' ? materialReady : step === 'human' ? humanMissing.length === 0 : true;
    return (
      <div className="flex items-center gap-3 w-full">
        {back && <button type="button" className={BTN_GHOST} disabled={!!busy} onClick={() => { setErr(null); setStep(back); }}><ChevronLeft className="w-4 h-4" />이전</button>}
        {step === 'human' && humanMissing.length > 0 && <span className="text-[12px] text-rose-600 truncate">{humanMissing.join(' · ')} 칸을 채워 주세요</span>}
        {isLast ? (
          <button type="button" className={`${BTN_MAIN} ml-auto`} disabled={!canNext || !!busy || (step === 'frame' && !frame)} onClick={() => void build()}>
            {busy === 'build' ? <Loader2 className="w-4 h-4 animate-spin" /> : null}{step === 'frame' ? '저장하고 만들기' : '만들기'} · {cost}
          </button>
        ) : (
          <button type="button" className={`${BTN_MAIN} ml-auto`} disabled={!canNext || !!busy}
            onClick={() => { setErr(null); if (step === 'material') void toHuman(); else setStep(nextOf(step)); }}>
            {busy === 'check' ? <Loader2 className="w-4 h-4 animate-spin" /> : null}다음
          </button>
        )}
      </div>
    );
  })();

  return (
    <ModalBase open onClose={closeLocked ? () => {} : step === 'subject' && built ? () => onBuilt(built.id, built.notice) : onClose}
      title={tpl.name} subtitle={tpl.summary} size="xl" footer={footer} closeOnEsc={!closeLocked}>
      <div className="flex flex-col md:flex-row gap-5">
        <div className="md:w-[300px] shrink-0">
          <div className="mx-auto w-[260px] md:w-[300px] rounded-[34px] border-[9px] border-slate-900 bg-slate-900 shadow-xl overflow-hidden">
            <div className="rounded-[25px] overflow-hidden"><TemplateFrame tplKey={tpl.key} age={age} ratio={2.05} scroll channel={channel} /></div>
          </div>
          <div className="mt-3 flex justify-center">
            <div role="radiogroup" aria-label="글자 크기" className="inline-flex p-[3px] rounded-xl bg-white border border-slate-200">
              {(['base', 'senior'] as const).map((a) => (
                <button key={a} type="button" role="radio" aria-checked={age === a} onClick={() => setAge(a)}
                  className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold ${age === a ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{a === 'base' ? '기본 글자' : '50대 이상 · 크게'}</button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex-1 min-w-0">
          {step === 'preview' ? (
            <div className="space-y-4">
              <div className="text-[14px] text-slate-700 leading-relaxed">{tpl.summary}</div>
              <ul className="space-y-2 text-[13px] text-slate-600">
                <li className="flex gap-2"><Check className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />{tpl.branch === 'A' ? '상품 주소 하나면 글 · 사진을 읽어 채워요' : tpl.branch === 'B' ? `상품 ${PRODUCTS_MIN} ~ ${PRODUCTS_MAX}개를 연동몰에서 바로 넣을 수 있어요` : mail ? '발행한 이벤트 DM 을 골라 놀이 그림 · 기간 · [지금 참여하기]로 알려요' : '경품과 당첨 방식만 정하면 놀이가 바로 돌아가요'}</li>
                {mail && <li className="flex gap-2"><Check className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />제목 후보 셋과 미리 보기 글을 함께 써요 · 만든 뒤 제목을 골라요</li>}
                <li className="flex gap-2"><Check className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />혜택 · 가격 · 기간은 넣은 값만 써요(지어낸 숫자 0)</li>
                <li className="flex gap-2"><Check className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />로고 · 회사 정보는 저장값으로 머리 · 꼬리를 채워요</li>
                {tpl.poster && <li className="flex gap-2"><Check className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />첫 화면 포스터를 상품 사진으로 만들어요 · 못 만들면 사진 첫 화면 · 그 몫은 차감 0</li>}
              </ul>
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 text-[12.5px] text-slate-600">
                문구 {tpl.quote.copy}크레딧{tpl.quote.poster ? ` + 포스터 ${tpl.quote.poster}크레딧` : ''} = <b className="text-slate-900">{cost}</b>
                {mail && <div className="mt-1 text-[12px] text-slate-500">보내기 전에 완성 저장 {creditText('email-campaign-complete')} · 보내기는 무료예요</div>}
              </div>
            </div>
          ) : (
            <div>
              <ol className="flex items-center gap-1.5 mb-4 flex-wrap" aria-label="단계">
                {steps.map((s, i) => (
                  <li key={s.id} className="flex items-center gap-1.5">
                    <span className={`h-7 px-2.5 rounded-full text-[12px] font-bold inline-flex items-center gap-1 ${i === stepIdx ? 'bg-slate-900 text-white' : i < stepIdx ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      {i < stepIdx ? <Check className="w-3.5 h-3.5" /> : <span className="tabular-nums">{i + 1}</span>}{s.label}
                    </span>
                    {i < steps.length - 1 && <span className="w-4 h-px bg-slate-300" />}
                  </li>
                ))}
              </ol>
              {step === 'material' && (mailEvent ? materialMailC : tpl.branch === 'A' ? materialA : tpl.branch === 'B' ? materialB : materialC)}
              {step === 'human' && (
                <div className="space-y-4">
                  {humanFields.map((w) => <div key={w.id}>{label(w.label, w.required)}{humanInput(w)}</div>)}
                  {preset && instant && <div className="text-[12px] text-slate-500">정해 둔 고객이 있는 방식은 문자 · 메일로 받은 사람만 참여해요.</div>}
                </div>
              )}
              {step === 'frame' && (frameStep || <div className="py-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-300" /></div>)}
              {step === 'winners' && winnersStep}
              {step === 'subject' && subjectStep}
              {busy === 'build' && (
                <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-3 flex items-center gap-2.5 text-[13px] text-indigo-900">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />문구{mail ? ' · 제목' : tpl.poster ? ' · 첫 화면 포스터' : ''}를 만들고 있어요. 1분쯤 걸릴 수 있어요.
                </div>
              )}
              {err && (
                <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 flex items-start gap-2 text-[12.5px] text-rose-800">
                  <span className="flex-1">{err}</span>
                  <button type="button" aria-label="닫기" onClick={() => setErr(null)} className="text-rose-400 hover:text-rose-700"><X className="w-4 h-4" /></button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </ModalBase>
  );
}
