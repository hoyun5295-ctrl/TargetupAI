/**
 * EventPageStudioPage — 행사 페이지 스튜디오(★ 2026-12-21 C199 · 설계서 docs/2026-12-21-c199-event-page-studio-design.md)
 *
 * 세 단계 = ① 고르기(한 줄 · 템플릿) ② 고치기(블록 순서 · 보이기 · 글 · 상품 · 그림) ③ 받기(점검 · 몰 · 압축).
 * 저장 순서 · 되돌리기 · 다른 창 · 밖에서 끝나는 작업 · 내보낼 판 = lib/edit-session.ts · 문서 고치는 규칙 · 요청 = lib/event-page.ts(이 파일에 쓰지 않는다 · 계약 시험이 막음).
 * 그리기 · 판정 · 잠금 · 점검 = 서버 CT(utils/event-page/*) 하나 · 화면은 받은 미리보기 HTML 을 sandbox iframe 에 그대로 띄운다
 * (받는 HTML 과 미리보기가 자산 주소만 다르다 · 화면이 같은 판정을 다시 계산하지 않는다).
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, Eye, EyeOff, Loader2, Undo2, Upload } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import ZoneFrame from '../components/zone/ZoneFrame';
import CreditConfirmModal from '../components/credit/CreditConfirmModal';
import MallProductPickerModal, { type PickedMallProduct } from '../components/dm/MallProductPickerModal';
import { useToast } from '../components/ToastProvider';
import { oneTurn } from '../utils/product-signal-text';
import { useResultOf } from '../hooks/useResultOf';
import { studioFetch } from '../lib/studio-api';
import { useDialogKeys } from '../lib/dialog-keys';
import { openEditSession, type EditSession } from '../lib/edit-session';
import {
  ADDRESS_BAD, EP_LINES_MAX, EP_LIST_STEP, SLOTS, allOf, blockOf, blocksOf, confirmPeriod, confirmTexts, epApi, epIo, fitProducts, linesOf, mallKeyOf, mallLink, mallUrlOf,
  needsPrefix, putProducts, readAddress, roomFor, setMall, setPeriod,
  type AddressKind, type Block, type BlockDef, type Catalog, type Doc, type Facts, type Link, type PageItem, type Payload, type Pending, type Slot, type Tpl,
} from '../lib/event-page';
import '../styles/event-page.css';

type EpSession = EditSession<Doc, Payload>;
type Change = EpSession['change'];
type ChangeBlock = (uid: string, fn: (b: Block) => void, text?: boolean) => boolean;

const shown = (doc: Doc) => SLOTS.filter((s) => s !== 'pin' || doc.frame === 'split');
const usesDiscount = (doc: Doc) => JSON.stringify(blocksOf(doc).filter((b) => b.on).map((b) => b.d)).includes('{discount}');
/** 받침에 맞는 「으로 · 로」(ㄹ 받침 = 로) */
const ro = (w: string) => { const c = w.charCodeAt(w.length - 1) - 0xac00; const j = c >= 0 && c <= 11171 ? c % 28 : 0; return w + (j && j !== 8 ? '으로' : '로'); };
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' }) : '');

/**
 * 미리보기 문서(받는 HTML 조각 그대로 · 스크립트 0). iframe sandbox = allow-same-origin 만(스크립트 · 폼 · 위 창 이동 = 막힘).
 * 비운 sandbox 는 출처가 없어져 서버의 그림 응답(Cross-Origin-Resource-Policy)에 막힌다(1221 화면 실측).
 */
const srcDoc = (html: string) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0}</style></head><body>${html}</body></html>`;

/** 폭 w 로 그린 HTML 을 상자 폭에 맞춰 줄여 보여 준다(iframe 이 스스로 넘김) */
function Frame({ html, w, box, label, still }: { html: string; w: number; box: { w: number; h: number }; label: string; still?: boolean }) {
  const s = Math.min(1, box.w / w);
  return (
    <div className="frame" style={{ width: w * s, height: box.h }}>
      <iframe title={label} sandbox="allow-same-origin" srcDoc={srcDoc(html)} scrolling={still ? 'no' : undefined} tabIndex={still ? -1 : undefined}
        style={{ width: w, height: box.h / s, transform: `scale(${s})`, pointerEvents: still ? 'none' : undefined }} />
    </div>
  );
}

function useBox<T extends HTMLElement>(): [React.RefObject<T>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, box];
}

function Thumb({ html, h, label }: { html: string; h: number; label: string }) {
  const [ref, box] = useBox<HTMLDivElement>();
  const s = box.w ? box.w / 1280 : 0;
  return (
    <div className="thumb" ref={ref} style={{ height: h }}>
      {s > 0 && <iframe title={label} sandbox="allow-same-origin" srcDoc={srcDoc(html)} scrolling="no" tabIndex={-1} aria-hidden="true"
        style={{ width: 1280, height: h / s, transform: `scale(${s})` }} />}
    </div>
  );
}

function TplCard({ t, h, onOpen, busy }: { t: Tpl; h: number; onOpen: () => void; busy: boolean }) {
  return (
    <button type="button" className="tcard" onClick={onOpen} disabled={busy} aria-label={`${t.kind} 템플릿 열기`}>
      <Thumb html={t.thumb} h={h} label={`${t.kind} 템플릿 미리보기`} />
      <h3>{t.kind}<span className="note" style={{ display: 'inline', marginLeft: 8 }}>{t.biz === 'beauty' ? '화장품' : '의류'}</span></h3>
      <span className="note">가상으로 생성된 예시입니다</span>
    </button>
  );
}

// ── 페이지 ────────────────────────────────────────────────────────────────
export default function EventPageStudioPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const [cat, setCat] = useState<Catalog | null>(null);
  const [catErr, setCatErr] = useState('');
  const [pages, setPages] = useState<PageItem[]>([]);
  const [morePages, setMorePages] = useState(false);
  const [biz, setBiz] = useState<'all' | 'beauty' | 'fashion'>('all');
  const [line, setLine] = useState('');
  const [reading, setReading] = useState(false);
  /** 추천 = 칸에 적힌 글에 대한 것(글이 바뀌면 사라짐 = 앞 글로 페이지가 만들어지지 않게) */
  const [read, keepRead] = useResultOf<{ facts: Facts; recs: Tpl[] }>(line.trim());
  const [opening, setOpening] = useState(false);
  /** 지금 열린 페이지(저장 · 되돌리기 · 잠금 = 이 안에서 · 바뀔 때마다 redraw) */
  const [s, setS] = useState<EpSession | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [facts, setFacts] = useState<Facts | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  // 휴대폰 폭에서 열면 휴대폰 미리보기부터(PC 판을 375 폭에 줄이면 글이 안 읽힌다)
  const [dev, setDev] = useState<'pc' | 'mo'>(() => (window.innerWidth < 768 ? 'mo' : 'pc'));
  const [adding, setAdding] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [pickFor, setPickFor] = useState<string | null>(null);
  const [dms, setDms] = useState<{ id: string; title: string }[] | null>(null);
  const [cfs, setCfs] = useState<{ id: string; title: string }[] | null>(null);

  const loadCatalog = useCallback(async () => {
    setCatErr('');
    const r = await epApi.catalog();
    if (r.ok) setCat(r.data); else setCatErr(r.data.error || '템플릿을 불러오지 못했어요.');
  }, []);
  /** 처음부터 n개를 통째로 · 마지막에 부른 것의 답만 쓴다 */
  const listTurn = useRef(oneTurn()).current;
  useLayoutEffect(() => () => listTurn.end(), [listTurn]);
  const loadPages = useCallback(async (n: number) => {
    const mine = listTurn.take();
    const r = await epApi.list(n);
    if (!mine()) return;
    if (!r.ok) { if (n > EP_LIST_STEP) toast.error(r.data.error || '페이지를 불러오지 못했어요.'); return; }
    setPages(r.data.pages || []);
    setMorePages(!!r.data.more);
  }, [toast, listTurn]);
  useEffect(() => { void loadCatalog(); void loadPages(EP_LIST_STEP); }, [loadCatalog, loadPages]);
  /** 펼쳐 둔 만큼 다시 */
  const reloadPages = () => void loadPages(Math.max(pages.length, EP_LIST_STEP));

  const def = (t: string) => cat?.blocks[t];

  // ── 고치기 = 열린 페이지의 묶음(CT)에만 ──
  const begin = (p: Payload, f: Facts | null) => {
    s?.close();
    setS(openEditSession<Doc, Payload>(p, { ...epIo, draw: redraw, say: (kind, text) => toast[kind](text) }));
    setFacts(f); setSel(null); setAdding(false);
  };
  const changeBlock: ChangeBlock = (uid, fn, text) => !!s && !!blockOf(s.doc, uid) && s.change((d) => fn(blockOf(d, uid)!), text);
  const itemsMax = cat?.limits.items ?? 0;
  /** 상품 넣기 하나(몰에서 고르기 · 직접 넣기) · 말하는 개수 = 실제로 들어간 개수 · 답 = 넣었는가 */
  const addProducts = (uid: string, items: any[]): boolean => {
    const fit = fitProducts(s ? blockOf(s.doc, uid) : undefined, items, itemsMax);
    if (!fit.length) { toast.info(`상품은 한 블록에 ${itemsMax}개까지예요. 넣은 상품을 뺀 뒤 다시 넣어 주세요.`); return false; }
    if (!changeBlock(uid, (b) => putProducts(b, fit))) return false;
    toast.success(`상품 ${fit.length}개를 넣었어요${fit.length < items.length ? `. 한 블록에 ${itemsMax}개까지라 ${items.length - fit.length}개는 넣지 않았어요` : ''}`);
    return true;
  };
  // ── ① 고르기 ──
  const readLine = async (text: string) => {
    const v = text.trim();
    if (reading) return;                            // 읽기 하나씩(서버도 회사마다 하나만 받는다) = 칸의 글과 추천이 갈리지 않게
    if (!v) { toast.info('행사를 한 줄로 적어 주세요'); return; }
    setLine(v);
    setReading(true);
    const r = await epApi.readLine(v, biz === 'all' ? null : biz);
    setReading(false);
    if (!r.ok) { toast.error(r.data.error || '한 줄을 읽지 못했어요. 아래 템플릿을 바로 골라도 돼요.'); return; }
    keepRead([v], { facts: r.data.facts, recs: r.data.recs });
  };
  const openTpl = async (tplId: string, lineText?: string) => {
    setOpening(true);
    const r = await epApi.create(tplId, lineText);
    setOpening(false);
    if (!r.ok) { toast.error(r.data.error || '페이지를 열지 못했어요.'); return; }
    begin(r.data, r.data.facts || null);
    reloadPages();
  };
  const openPage = async (id: string) => {
    setOpening(true);
    const r = await epApi.open(id);
    setOpening(false);
    if (!r.ok) { toast.error(r.data.error || '페이지를 열지 못했어요.'); return; }
    begin(r.data, null);
  };
  // Team 다솜 링크(?tpl= · &line=) = 연 사람 계정으로 그 자리에서 한 번 만든다 · 주소에서 바로 지워 새로고침해도 다시 만들지 않는다
  const fromLink = useRef(false);
  useEffect(() => {
    if (fromLink.current) return;
    const q = new URLSearchParams(window.location.search);
    const tpl = q.get('tpl');
    if (!tpl) return;
    fromLink.current = true;
    navigate('/event-page-studio', { replace: true });
    void openTpl(tpl, (q.get('line') || '').trim().slice(0, 300) || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 나가기 = 남은 저장을 끝낸 뒤(못 하면 그대로 머묾 · 고친 것이 사라지지 않게)
  const back = async () => {
    if (!s || !(await s.leave())) return;
    setS(null); setExportOpen(false); reloadPages();
  };
  const openExport = async () => { if (s && !s.busy() && await s.saveAll()) setExportOpen(true); };
  /** 받기 창 닫기(받는 중 = 안 닫힘) */
  const closeExport = () => { if (!s || s.busy()) return false; setExportOpen(false); return true; };

  // ── 고르기 화면 ──
  const startView = cat && (
    <div className="evp">
      <div className="start">
        <div>
          <h1>어떤 행사 페이지를 만들까요?</h1>
          <p className="lead">한 줄로 적거나 아래 템플릿을 누르면 완성본이 바로 열려요.</p>
        </div>
        <form className="one" onSubmit={(e) => { e.preventDefault(); void readLine(line); }}>
          <input value={line} onChange={(e) => setLine(e.target.value)} readOnly={reading} maxLength={300} autoComplete="off" aria-label="행사 한 줄"
            placeholder="예: 겨울 빅세일, 12월 31일까지" />
          <button className="btn pri" type="submit" disabled={reading}>{reading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}찾기</button>
        </form>
        <div className="quick"><b>이렇게 적어 보세요</b>
          {['겨울 빅세일, 최대 50%, 12월 31일까지', '세럼 신상 출시, 출시 기념 20%', '회원 감사 주간, 회원 10%', '이번 주 인기 순위 최대 40%'].map((q) => (
            <button key={q} type="button" className="chip" disabled={reading} onClick={() => void readLine(q)}>{q.split(',')[0]}</button>
          ))}
        </div>
        {read && (
          <div className="recs" aria-live="polite">
            <h2>이 한 줄에 맞는 세 개</h2>
            <p className="note">
              {[read.facts.name && `행사 이름 「${read.facts.name}」`, (read.facts.from || read.facts.to) && `기간 ${[read.facts.from, read.facts.to].filter(Boolean).map(fmt).join(' ~ ')}`].filter(Boolean).join(' · ') || '읽은 값이 없어요'}
              {' · '}할인율은 열린 뒤 직접 정해요.
            </p>
            <div className="recRow">{read.recs.map((t) => <TplCard key={t.id} t={t} h={220} busy={opening} onOpen={() => void openTpl(t.id, line.trim())} />)}</div>
          </div>
        )}
      </div>
      {pages.length > 0 && (
        <section style={{ marginBottom: 26 }}>
          <h2 style={{ fontSize: 18 }}>내 행사 페이지</h2>
          <div className="mine">{pages.map((p) => (
            <button key={p.id} type="button" onClick={() => void openPage(p.id)} disabled={opening}>
              <b>{p.title}</b><span>{fmt(p.updated_at)} 고침{p.exported_at ? ' · 받음' : ''}</span>
            </button>
          ))}</div>
          {morePages && <button type="button" className="btn sm" style={{ marginTop: 10 }} onClick={() => void loadPages(pages.length + EP_LIST_STEP)}>더 보기</button>}
        </section>
      )}
      <div className="galHead"><h2>템플릿</h2>
        <div className="seg">{([['all', '전체'], ['beauty', '화장품'], ['fashion', '의류']] as const).map(([v, l]) => (
          <button key={v} type="button" aria-pressed={biz === v} onClick={() => setBiz(v)}>{l}</button>
        ))}</div>
      </div>
      <div className="grid">{cat.templates.filter((t) => biz === 'all' || t.biz === biz).map((t) => (
        <TplCard key={t.id} t={t} h={300} busy={opening} onOpen={() => void openTpl(t.id)} />
      ))}</div>
    </div>
  );

  return (
    <ZoneFrame moduleId="event-page" sub={s ? s.page.title : null} onBack={s ? () => void back() : undefined}
      blocks={catErr ? [{ text: catErr, actionLabel: '다시 불러오기', onAction: () => void loadCatalog(), tone: 'rose' as const }] : []}>
      {!cat && !catErr && <div className="evp" style={{ padding: 40, display: 'grid', placeItems: 'center' }}><Loader2 className="w-6 h-6 animate-spin" /></div>}
      {!s && startView}
      {s && cat && (
        <Builder cat={cat} s={s} page={s.page} doc={s.doc} facts={facts} sel={sel} setSel={setSel} dev={dev} setDev={setDev}
          adding={adding} setAdding={setAdding} undo={() => { if (s.undo()) toast.info('되돌렸어요'); }} back={() => void back()}
          change={s.change} changeBlock={changeBlock} def={def} openExport={() => void openExport()}
          itemsMax={itemsMax} addProducts={addProducts} pickMall={(uid) => { if (!s.busy()) setPickFor(uid); }} dms={dms} loadDms={async () => {
            if (dms) return;
            const r = await studioFetch('/api/dm');
            const list = Array.isArray(r.data) ? r.data : Array.isArray(r.data?.dms) ? r.data.dms : [];
            setDms(list.filter((x: any) => x.status === 'published' && x.short_code).map((x: any) => ({ id: x.id, title: x.title || '이름 없는 DM' })));
          }} cfs={cfs} loadCfs={async () => {
            if (cfs) return;
            const r = await studioFetch('/api/video-cf/jobs');
            const list = Array.isArray(r.data?.jobs) ? r.data.jobs : [];
            setCfs(list.filter((j: any) => j.state === 'saved' && j.stage === 'final').map((j: any) => ({ id: j.id, title: j.brief?.product?.name || j.brief?.brand || `${fmt(j.createdAt)} 영상` })));
          }} />
      )}
      {s && exportOpen && (
        <ExportSheet s={s} changeBlock={changeBlock} close={closeExport} goBlock={(uid) => { if (closeExport()) setSel(uid); }} />
      )}
      <MallProductPickerModal open={pickFor !== null} onClose={() => setPickFor(null)} confirmLabel="상품 넣기"
        max={Math.min(12, roomFor(s && pickFor ? blockOf(s.doc, pickFor) : undefined, itemsMax))}
        onPick={(ps: PickedMallProduct[]) => {
          const uid = pickFor;
          setPickFor(null);
          if (uid) addProducts(uid, ps.map((p) => ({ src: 'mall', provider: p.provider, code: p.code, name: p.name, price: p.price, sale: p.salePrice || p.price, img: p.imageUrl, url: p.productUrl || '' })));
        }} />
    </ZoneFrame>
  );
}

// ── ② 고치기 ──────────────────────────────────────────────────────────────
interface BuilderProps {
  cat: Catalog; s: EpSession; page: Payload; doc: Doc; facts: Facts | null;
  sel: string | null; setSel: (u: string | null) => void; dev: 'pc' | 'mo'; setDev: (d: 'pc' | 'mo') => void;
  adding: boolean; setAdding: (v: boolean) => void; undo: () => void; back: () => void;
  change: Change; changeBlock: ChangeBlock; itemsMax: number; addProducts: (uid: string, items: any[]) => boolean;
  def: (t: string) => BlockDef | undefined; openExport: () => void; pickMall: (uid: string) => void;
  dms: { id: string; title: string }[] | null; loadDms: () => Promise<void>; cfs: { id: string; title: string }[] | null; loadCfs: () => Promise<void>;
}

function Builder(p: BuilderProps) {
  const { cat, page, doc } = p;
  const toast = useToast();
  const [pvRef, box] = useBox<HTMLDivElement>();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<Slot | null>(null);
  const tpl = cat.templates.find((t) => t.id === doc.tpl);
  const pendingBy = useMemo(() => new Map(page.pending.map((x) => [x.uid, x])), [page.pending]);
  const frameCols = cat.frames.find((f) => f.id === doc.frame)?.cols || 5;

  const move = (uid: string, to: Slot, idx: number) => {
    const x = allOf(doc).find((y) => y.b.uid === uid);
    const d = x && p.def(x.b.t);
    if (!x || !d) return;
    if (!d.slots.includes(to)) { toast.info(`「${d.name}」 블록은 그 자리에 둘 수 없어요`); return; }
    p.change((nd) => {
      const from = nd.slots[x.slot];
      const fi = from.findIndex((b) => b.uid === uid);
      const [b] = from.splice(fi, 1);
      let i = x.slot === to && idx > fi ? idx - 1 : idx;
      const arr = nd.slots[to];
      const notesAt = arr.findIndex((y) => y.t === 'notes');
      if (b.t === 'notes') i = arr.length; else if (notesAt >= 0 && i > notesAt) i = notesAt;
      arr.splice(Math.max(0, Math.min(i, arr.length)), 0, b);
    });
  };
  const onDrop = (e: DragEvent, slot: Slot) => {
    e.preventDefault();
    setOver(null);
    if (!drag) return;
    const rows = [...(e.currentTarget as HTMLElement).querySelectorAll(':scope > .blk')] as HTMLElement[];
    let idx = rows.findIndex((r) => e.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2);
    if (idx < 0) idx = rows.length;
    const u = drag;
    setDrag(null);
    move(u, slot, idx);
  };
  const addBlock = (t: string) => {
    const d = p.def(t)!;
    p.setAdding(false);
    void p.s.during('블록을 더하는', () => epApi.newBlock(t, doc.frame), (r) => {
      if (!r.ok) { toast.error(r.data.error || '블록을 더하지 못했어요.'); return; }
      const nb = r.data.block as Block;
      const slot: Slot = d.slots.includes('body') ? 'body' : d.slots.includes('pin') && doc.frame === 'split' ? 'pin' : d.slots[0];
      if (!p.change((nd) => { const arr = nd.slots[slot]; const ni = arr.findIndex((y) => y.t === 'notes'); if (ni >= 0) arr.splice(ni, 0, nb); else arr.push(nb); })) return;
      p.setSel(nb.uid);
      toast.success(`${d.name} 블록을 더했어요`);
    });
  };
  const addable = Object.keys(cat.blocks).filter((t) => t !== 'hero' && (t !== 'photo' || doc.frame === 'split')
    && (t === 'products' || !blocksOf(doc).some((b) => b.t === t)));

  const wantsDiscount = usesDiscount(doc) || doc.discount !== null;
  const readPeriod = !doc.periodOk;

  return (
    <div className="evp">
      <div className="bar">
        <button type="button" className="btn sm" onClick={p.back}><ChevronLeft className="w-4 h-4" />템플릿</button>
        <h1>{tpl?.kind || '행사 페이지'}</h1>
        <span className="saved" aria-live="polite">{p.s.state === 'saving' ? '저장하는 중' : p.s.state === 'dirty' ? '고치는 중' : p.s.state === 'failed' ? '저장하지 못했어요' : '저장됨'}</span>
        <button type="button" className="btn" onClick={p.undo} disabled={!p.s.canUndo}><Undo2 className="w-4 h-4" />되돌리기</button>
        <button type="button" className="btn pri" onClick={p.openExport}>받기{page.checks.length ? ` · 남은 ${page.checks.length}` : ''}</button>
      </div>
      <div className="edit">
        <aside className="left" aria-label="고치기">
          <section className="card" id="evp-first">
            <h2>먼저 확인해 주세요</h2>
            <div className="field">행사 기간
              <div className="dates">
                <input type="date" aria-label="시작" value={doc.period.from || ''} onChange={(e) => p.change((d) => setPeriod(d, 'from', e.target.value), true)} />
                <span>~</span>
                <input type="date" aria-label="끝" value={doc.period.to || ''} onChange={(e) => p.change((d) => setPeriod(d, 'to', e.target.value), true)} />
              </div>
              <span className="note" style={{ fontWeight: 500 }}>끝나는 날 {doc.period.toTime}까지 · 유의사항에 자동으로 들어가요</span>
              {readPeriod && (
                <div className="confirm">한 줄에서 읽은 기간이에요. 맞나요?
                  <button type="button" className="btn sm pri" onClick={() => p.change(confirmPeriod)}>맞아요</button>
                </div>
              )}
            </div>
            {wantsDiscount && (
              <div className="field">최대 할인
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input type="number" min={1} max={90} inputMode="numeric" style={{ width: 110 }} aria-label="최대 할인 %"
                    value={doc.discount && doc.discount > 0 ? doc.discount : ''} placeholder="%"
                    onChange={(e) => { const n = Math.floor(Number(e.target.value)); p.change((d) => { d.discount = e.target.value === '' ? null : n >= 1 && n <= 90 ? n : d.discount; }, true); }} />
                  <span className="note">%</span>
                  <button type="button" className="chip" aria-pressed={doc.discount === 0} onClick={() => p.change((d) => { d.discount = 0; })}>할인 없음</button>
                </div>
                {!!p.facts?.percents.length && (
                  <div className="chips"><span className="note" style={{ alignSelf: 'center' }}>한 줄에 적은 값</span>
                    {p.facts.percents.map((n) => <button key={n} type="button" className="chip" aria-pressed={doc.discount === n} onClick={() => p.change((d) => { d.discount = n; })}>{n}%</button>)}
                  </div>
                )}
                <span className="note" style={{ fontWeight: 500 }}>할인율은 AI 가 정하지 않아요. 직접 정한 값만 페이지에 나가요.</span>
              </div>
            )}
          </section>
          <section className="card">
            <h2>순서와 보이기</h2>
            <p className="note" style={{ marginTop: -8 }}>끌어서 순서를 바꾸고, 눈 단추로 숨겨요. 이름을 누르면 꼴과 글을 바꿀 수 있어요.</p>
            <div className="list">
              {shown(doc).map((s) => (
                <div key={s}>
                  {s === 'pin' && <p className="pinCap">왼쪽에 고정되는 칸</p>}
                  <div className={`drop${over === s ? ' over' : ''}`} onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(s); } }}
                    onDragLeave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver(null); }} onDrop={(e) => onDrop(e, s)}>
                    {doc.slots[s].map((b) => (
                      <BlockRow key={b.uid} {...p} b={b} slot={s} lock={page.locks[b.uid]} pend={pendingBy.get(b.uid)} frameCols={frameCols}
                        onDragStart={() => setDrag(b.uid)} onDragEnd={() => { setDrag(null); setOver(null); }} move={move} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <button type="button" className="add" onClick={() => p.setAdding(!p.adding)} aria-expanded={p.adding}>+ 블록 더하기</button>
            {p.adding && <div className="menu">{addable.map((t) => <button key={t} type="button" onClick={() => addBlock(t)}>{cat.blocks[t].name}</button>)}</div>}
          </section>
        </aside>
        <div>
          <div className="tools">
            <div className="tg"><span>모양</span>
              <div className="seg">{cat.frames.map((f) => (
                <button key={f.id} type="button" aria-pressed={doc.frame === f.id} onClick={() => { if (doc.frame !== f.id && p.change((d) => { d.frame = f.id; })) toast.info(`모양을 ${ro(f.name)} 바꿨어요`); }}>{f.name}</button>
              ))}</div>
            </div>
            <div className="tg"><span>색</span>
              <div className="dots">{(tpl?.moods || []).map((id) => {
                const m = cat.moods.find((x) => x.id === id);
                return m && <button key={id} type="button" className="dot" aria-pressed={doc.mood === id} aria-label={m.name} title={m.name}
                  style={{ background: `linear-gradient(135deg,${m.field} 50%,${m.acc} 50%)` }} onClick={() => p.change((d) => { d.mood = id; })} />;
              })}</div>
            </div>
          </div>
          <div className="pvHead">
            <p className="fakeNote">{page.pending.some((x) => x.product || x.video || x.brand) ? '가상으로 생성된 예시가 남아 있어요 · 우리 것으로 바꾸면 받을 수 있어요' : '받을 HTML 그대로예요'}</p>
            <div className="seg">{([['pc', 'PC'], ['mo', '휴대폰']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={p.dev === v} onClick={() => p.setDev(v)}>{l}</button>)}</div>
          </div>
          <div className={`pv${p.dev === 'mo' ? ' phone' : ''}`} ref={pvRef}>
            {box.w > 0 && <Frame html={page.preview} w={p.dev === 'mo' ? 375 : 1280} label="행사 페이지 미리보기"
              box={p.dev === 'mo' ? { w: Math.min(375, box.w - 32), h: box.h - 32 } : box} />}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── 블록 한 줄 · 고치기 칸 ──────────────────────────────────────────────────
type RowProps = BuilderProps & {
  b: Block; slot: Slot; lock?: { mustOn?: string; noMove?: boolean; videoBlocked?: boolean }; pend?: Pending; frameCols: number;
  onDragStart: () => void; onDragEnd: () => void; move: (uid: string, to: Slot, idx: number) => void;
};

function subOf(b: Block) {
  const d = b.d || {};
  return String(d.title || d.kicker || d.big || d.text || d.t || d.cap || d.btn || '').replace(/\{(discount|period|to)\}/g, '…');
}

function BlockRow(p: RowProps) {
  const { b, doc } = p;
  const d = p.def(b.t);
  if (!d) return null;
  const sel = p.sel === b.uid;
  const must = !!p.lock?.mustOn && b.on;
  const fixed = !!p.lock?.noMove;
  const tag = p.pend ? (p.pend.product || p.pend.video || p.pend.brand ? '예시' : '확인') : '';
  const i = doc.slots[p.slot].findIndex((x) => x.uid === b.uid);
  return (
    <div className={`blk${b.on ? '' : ' offb'}`} draggable={!fixed} aria-selected={sel}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.uid); p.onDragStart(); }} onDragEnd={p.onDragEnd}>
      <div className="bh">
        <span className="grip" aria-hidden="true" />
        <button type="button" className="nm" aria-expanded={sel} onClick={() => p.setSel(sel ? null : b.uid)}>
          {d.name}{tag && <em>{tag}</em>}<small>{d.looks[b.look] || ''}{subOf(b) ? ` · ${subOf(b)}` : ''}</small>
        </button>
        {must ? <span className="must" title={p.lock?.mustOn}>필수</span> : (
          <button type="button" className="eye" aria-pressed={b.on} aria-label={`${d.name} ${b.on ? '숨기기' : '보이기'}`}
            disabled={!b.on && !!p.lock?.videoBlocked} title={!b.on && p.lock?.videoBlocked ? '영상은 한 페이지에 하나예요' : undefined}
            onClick={() => p.changeBlock(b.uid, (x) => { x.on = !x.on; })}>{b.on ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}</button>
        )}
      </div>
      {sel && (
        <div className="opts">
          {p.lock?.mustOn && <p className="why">{p.lock.mustOn}</p>}
          {p.pend && <PendingBox pend={p.pend} changeBlock={p.changeBlock} />}
          {Object.keys(d.looks).length > 1 && (<><b>꼴</b>
            <div className="seg">{Object.entries(d.looks).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={b.look === k} disabled={k === 'video' && !!p.lock?.videoBlocked}
                onClick={() => p.changeBlock(b.uid, (x) => { x.look = k; })}>{l}</button>
            ))}</div></>)}
          {Object.entries(d.opts).map(([k, o]) => o.kind === 'bool' ? (
            <label key={k} className="check"><input type="checkbox" checked={b.opt[k] === true} onChange={(e) => p.changeBlock(b.uid, (x) => { x.opt[k] = e.target.checked; })} />{o.label}</label>
          ) : (
            <div key={k} style={{ display: 'grid', gap: 6 }}><b style={{ fontSize: 12, color: 'var(--mute)' }}>{o.label}</b>
              <div className="seg">{o.values.filter((v) => k !== 'cols' || v <= p.frameCols).map((v) => (
                <button key={v} type="button" aria-pressed={Number(b.opt[k]) === v} onClick={() => p.changeBlock(b.uid, (x) => { x.opt[k] = v; })}>{k === 'count' ? `${v}위까지` : `${v}개`}</button>
              ))}</div></div>
          ))}
          <BlockFields {...p} />
          {!fixed && b.t !== 'notes' && (
            <div className="mvrow">
              <button type="button" className="btn sm" disabled={i <= 0} onClick={() => p.move(b.uid, p.slot, i - 1)}><ArrowUp className="w-4 h-4" />위로</button>
              <button type="button" className="btn sm" disabled={i >= doc.slots[p.slot].length - 1} onClick={() => p.move(b.uid, p.slot, i + 2)}><ArrowDown className="w-4 h-4" />아래로</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PendingBox({ pend, changeBlock }: { pend: Pending; changeBlock: ChangeBlock }) {
  const hard = pend.product || pend.video || pend.brand;
  return (
    <div className="pend">
      <b>{hard ? '예시가 남아 있어요' : '템플릿 글이에요. 우리 행사에 맞나요?'}</b>
      {/* 「이대로 쓸게요」 = 이 블록의 확인 전 글 전부를 확정하므로 전부 보여 준다(받기 창도 같은 상자) */}
      {pend.cells.length > 0 && <ul>{pend.cells.map((c) => <li key={c.path}>{c.value}</li>)}</ul>}
      {pend.product && <span>예시 상품을 우리 상품으로 바꾸거나 블록을 숨겨 주세요.</span>}
      {pend.video && <span>예시 영상을 내 영상으로 바꾸거나 블록을 숨겨 주세요.</span>}
      {pend.brand && <span>가상 브랜드 이름을 우리 이름으로 바꿔 주세요.</span>}
      {!hard && <button type="button" className="btn sm pri" style={{ justifySelf: 'start' }}
        onClick={() => changeBlock(pend.uid, (b) => confirmTexts(b, pend.cells.map((c) => c.value)))}>이대로 쓸게요</button>}
    </div>
  );
}

function Txt({ label, value, onChange, area, max = 60 }: { label: string; value: string; onChange: (v: string) => void; area?: boolean; max?: number }) {
  return (
    <label className="field">{label}
      {area ? <textarea value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />
        : <input value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}

function Lines({ label, value, onChange, max = 6 }: { label: string; value: string[]; onChange: (v: string[]) => void; max?: number }) {
  return (
    <label className="field">{label}<span className="note" style={{ fontWeight: 500 }}>한 줄에 하나 · {max}줄까지 · 모두 {EP_LINES_MAX.toLocaleString()}자까지</span>
      {/* 줄이 다 찼을 때 줄바꿈 = 막음(붙여 넣어 넘친 줄은 linesOf 가 마지막 줄에 잇는다) */}
      <textarea value={value.join('\n')} maxLength={EP_LINES_MAX} onChange={(e) => onChange(linesOf(e.target.value, max))}
        onKeyDown={(e) => { const t = e.currentTarget; if (e.key === 'Enter' && value.length >= max && t.selectionStart === t.selectionEnd) e.preventDefault(); }} />
    </label>
  );
}

/** 주소 칸 하나(단추 · 상품 · 몰 주소 · 그림 주소 앞부분이 모두 이 칸) = 규칙은 CT readAddress · 틀리면 문서는 비고 칸에는 적은 글과 알림이 남는다 */
function UrlField({ s, label, url, kind = 'link', placeholder = 'https://', onChange }: {
  s: EpSession; label: string; url: string; kind?: AddressKind; placeholder?: string; onChange: (url: string) => boolean;
}) {
  const id = useId();
  const [v, setV] = useState(url);
  const [bad, setBad] = useState(false);
  const sent = useRef(url);
  const show = (text: string, wrong: boolean) => { setV(text); setBad(wrong); s.flag(id, wrong); };
  // 문서의 주소가 이 칸 밖에서 바뀜(되돌리기 · 다른 창) = 칸을 문서에 맞춘다
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (url !== sent.current) { sent.current = url; show(url, false); } }, [url]);
  useEffect(() => () => s.flag(id, false), [s, id]);
  return (
    <label className="field">{label}
      <input inputMode="url" placeholder={placeholder} value={v} aria-invalid={bad} onChange={(e) => { setV(e.target.value); setBad(false); }}
        onBlur={() => {
          const r = readAddress(v, kind);
          show(r.bad ? v : r.url, r.bad);
          if (r.url === url) return;
          sent.current = r.url;
          if (!onChange(r.url)) { sent.current = url; show(url, false); }   // 안 받아들여짐 = 문서 값 그대로 보인다
        }} />
      {bad && <span className="note" role="alert" style={{ color: 'var(--accInk)' }}>{ADDRESS_BAD[kind]}</span>}
    </label>
  );
}

/** 사진 올리기 = 밖에서 끝나는 작업(CT during · 그 사이 구조가 그대로일 때만 넣는다) */
function ImagePick({ s, label, img, onChange, onBusy }: { s: EpSession; label: string; img: any; onChange: (img: any) => void; onBusy?: (b: boolean) => void }) {
  const toast = useToast();
  const [busy, setBusyState] = useState(false);
  const setBusy = (b: boolean) => { setBusyState(b); onBusy?.(b); };
  const up = async (f: File) => {
    setBusy(true);
    await s.during('사진을 올리는', () => epApi.uploadImage(f), (r) => { if (r.url) onChange({ src: 'own', url: r.url }); else toast.error(r.error); });
    setBusy(false);
  };
  return (
    <div className="field">{label}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="note">{img?.src === 'own' ? '내 사진' : img?.src === 'mall' ? '몰 상품 사진' : img?.src === 'example' ? '예시 사진' : '사진 없음'}</span>
        <label className="btn sm" style={{ cursor: 'pointer' }}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}사진 올리기
          <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void up(f); }} />
        </label>
      </div>
    </div>
  );
}

/** 목록 칸 — 고치기 = 그 자리 칸만 최신 문서에 덧씀(글 = 잠금 중에도 됨 · 사진 = text false · 빼기 · 더하기 = 구조) */
function Items({ items, update, make, render, max = 4, addLabel = '하나 더' }: {
  items: any[]; update: (fn: (cur: any[]) => any[], text?: boolean) => boolean; make: () => any; render: (x: any, patch: (v: Record<string, any>, text?: boolean) => boolean) => ReactNode; max?: number; addLabel?: string;
}) {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {items.map((x, i) => (
        <div className="item" key={`${items.length}:${i}`}>
          {render(x, (v, text = true) => update((cur) => cur.map((y, j) => (j === i ? { ...y, ...v } : y)), text))}
          <button type="button" className="link" style={{ justifySelf: 'start' }} onClick={() => update((cur) => cur.filter((_, j) => j !== i))}>빼기</button>
        </div>
      ))}
      {items.length < max && <button type="button" className="btn sm" style={{ justifySelf: 'start' }} onClick={() => update((cur) => [...cur, make()])}>+ {addLabel}</button>}
    </div>
  );
}

function BlockFields(p: RowProps) {
  const { b, doc } = p;
  const d = b.d;
  const set = (k: string, text = true) => (v: any) => p.changeBlock(b.uid, (x) => { x.d[k] = v; }, text);
  const upd = (k: string) => (fn: (cur: any[]) => any[], text = false) => p.changeBlock(b.uid, (x) => { x.d[k] = fn(Array.isArray(x.d[k]) ? x.d[k] : []); }, text);
  const setLink = (l: Link, text = true) => p.changeBlock(b.uid, (x) => { x.d.link = l; }, text);
  const full = roomFor(b, p.itemsMax) === 0;
  const others = blocksOf(doc).filter((x) => x.uid !== b.uid && x.on && x.t !== 'notice');
  const linkSel = (
    <label className="field">단추를 누르면
      <select value={d.link?.kind === 'block' ? `b:${d.link.uid}` : d.link?.kind === 'mall' ? 'mall' : ''}
        onChange={(e) => { const v = e.target.value; setLink(v === 'mall' ? mallLink('') : v.startsWith('b:') ? { kind: 'block', uid: v.slice(2) } : null, false); }}>
        <option value="">고르세요</option>
        {others.map((x) => <option key={x.uid} value={`b:${x.uid}`}>이 페이지의 {ro(`「${p.def(x.t)?.name}」`)} 내려가기</option>)}
        <option value="mall">몰 주소로 가기</option>
      </select>
    </label>
  );
  switch (b.t) {
    case 'notice': return <Txt label="공지" value={d.text} onChange={set('text')} max={300} />;
    case 'hero': return (<>
      <Txt label="작은 제목" value={d.kicker} onChange={set('kicker')} />
      {b.look !== 'video' && <Txt label="큰 글" value={d.big} onChange={set('big')} />}
      {b.look !== 'video' && <Txt label="설명" value={d.sub} onChange={set('sub')} max={300} />}
      {b.look === 'video' && <Lines label="영상 옆 글" value={d.lines || []} onChange={set('lines')} max={4} />}
      {(b.look === 'overlay' || b.look === 'split') && <ImagePick label="사진" img={d.img} s={p.s} onChange={set('img', false)} />}
      {b.look === 'video' && <VideoPick {...p} />}
      <Txt label="단추 글" value={d.btn} onChange={set('btn')} />
      {d.btn && linkSel}
      {d.btn && d.link?.kind === 'mall' && <UrlField s={p.s} label="몰 주소" url={d.link.url} onChange={(u) => setLink(mallLink(u))} />}
    </>);
    case 'countdown': return <Txt label="제목" value={d.title} onChange={set('title')} />;
    case 'coupon': return (<>
      <Txt label="제목" value={d.title} onChange={set('title')} />
      <Items items={d.items || []} update={upd('items')} make={() => ({ amt: '', cond: '' })} addLabel="쿠폰 하나 더"
        render={(x, sv) => (<><Txt label="금액 · 할인" value={x.amt} onChange={(v) => sv({ amt: v })} /><Txt label="조건" value={x.cond} onChange={(v) => sv({ cond: v })} max={300} /></>)} />
      <UrlField s={p.s} label="몰 쿠폰 주소" url={mallUrlOf(d.link)} onChange={(u) => setLink(mallLink(u))} />
    </>);
    case 'products': case 'rank': return (<>
      <Txt label="제목" value={d.title} onChange={set('title')} />
      {b.t === 'products' && <Txt label="배지 글(할인율 대신)" value={d.badge || ''} onChange={set('badge')} max={12} />}
      <div style={{ display: 'grid', gap: 6 }}>
        {(d.items || []).map((x: any, i: number) => (
          <div className="prod item" key={`${d.items.length}:${i}`}>
            <div className="row"><span>{x.src === 'example' ? '예시 상품' : x.name}</span>
              <button type="button" className="link" onClick={() => p.changeBlock(b.uid, (y) => { y.d.items = y.d.items.filter((_: any, j: number) => j !== i); })}>빼기</button></div>
            {x.src !== 'example' && <UrlField s={p.s} label="상품 주소" url={x.url || ''} onChange={(u) => p.changeBlock(b.uid, (y) => { y.d.items[i].url = u; }, true)} />}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn sm pri" disabled={full} onClick={() => p.pickMall(b.uid)}>몰에서 상품 고르기</button>
        <OwnProduct s={p.s} full={full} onAdd={(x) => p.addProducts(b.uid, [x])} />
      </div>
      {full && <span className="note">상품은 한 블록에 {p.itemsMax}개까지예요. 넣은 상품을 빼면 더 넣을 수 있어요.</span>}
    </>);
    case 'editorial': return (<>
      <Txt label="제목" value={d.title} onChange={set('title')} />
      <Items items={d.items || []} update={upd('items')} make={() => ({ img: null, t: '', s: '' })} addLabel="장 하나 더"
        render={(x, sv) => (<><ImagePick label="사진" img={x.img} s={p.s} onChange={(img) => sv({ img }, false)} /><Txt label="주제" value={x.t} onChange={(v) => sv({ t: v })} /><Txt label="글" value={x.s} onChange={(v) => sv({ s: v })} area max={300} /></>)} />
    </>);
    case 'benefit': return (<>
      <Txt label="제목" value={d.title} onChange={set('title')} />
      <Items items={d.items || []} update={upd('items')} make={() => ({ img: null, big: '', t: '', s: '' })} addLabel="혜택 하나 더"
        render={(x, sv) => (<>
          {b.look === 'three' ? <Txt label="큰 글" value={x.big} onChange={(v) => sv({ big: v })} /> : <ImagePick label="사진" img={x.img} s={p.s} onChange={(img) => sv({ img }, false)} />}
          <Txt label="혜택" value={x.t} onChange={(v) => sv({ t: v })} /><Txt label="설명" value={x.s} onChange={(v) => sv({ s: v })} max={300} /></>)} />
    </>);
    case 'video': return (<><VideoPick {...p} /><Lines label="영상 아래 글" value={d.lines || []} onChange={set('lines')} max={4} /></>);
    case 'photo': return (<><ImagePick label="사진" img={d.img} s={p.s} onChange={set('img', false)} /><Txt label="설명" value={d.cap} onChange={set('cap')} max={300} /></>);
    case 'other': return (<>
      <Txt label="제목" value={d.title} onChange={set('title')} />
      <Items items={d.items || []} update={upd('items')} make={() => ({ t: '', s: '', link: null })} addLabel="행사 하나 더"
        render={(x, sv) => (<><Txt label="행사 이름" value={x.t} onChange={(v) => sv({ t: v })} /><Txt label="한 줄 설명" value={x.s} onChange={(v) => sv({ s: v })} max={300} />
          <UrlField s={p.s} label="행사 주소" url={mallUrlOf(x.link)} onChange={(u) => sv({ link: mallLink(u) })} /></>)} />
    </>);
    case 'join': return (<>
      <Txt label="제목" value={d.t} onChange={set('t')} /><Txt label="설명" value={d.s} onChange={set('s')} max={300} /><Txt label="단추 글" value={d.btn} onChange={set('btn')} />
      <label className="field">이어질 모바일DM 이벤트
        <select value={d.link?.kind === 'dm' ? d.link.dmId : ''} onFocus={() => void p.loadDms()} onChange={(e) => p.changeBlock(b.uid, (x) => { x.d.link = e.target.value ? { kind: 'dm', dmId: e.target.value } : null; })}>
          <option value="">{p.dms === null ? '눌러서 발행한 DM 불러오기' : p.dms.length ? '고르세요' : '발행한 DM 이 없어요'}</option>
          {(p.dms || []).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </select>
      </label>
    </>);
    case 'consent': return (<><Txt label="문구" value={d.text} onChange={set('text')} max={300} /><Txt label="단추 글" value={d.btn} onChange={set('btn')} />
      <UrlField s={p.s} label="몰 알림 신청 주소" url={mallUrlOf(d.link)} onChange={(u) => setLink(mallLink(u))} /></>);
    case 'cta': return (<><Txt label="단추 글" value={d.btn} onChange={set('btn')} />
      <UrlField s={p.s} label="몰 주소" url={mallUrlOf(d.link)} onChange={(u) => setLink(mallLink(u))} /></>);
    case 'notes': return <Lines label="유의사항" value={d.items || []} onChange={set('items')} max={12} />;
    default: return null;
  }
}

/** 상품 직접 넣기(몰 연동이 없거나 몰에 없는 상품 · 설계 §2-2) — 다 채워 「넣기」를 눌러야 문서에 들어간다 */
function OwnProduct({ s, full, onAdd }: { s: EpSession; full: boolean; onAdd: (p: Record<string, unknown>) => boolean }) {
  const empty = { name: '', price: '', sale: '', url: '', img: null as string | null };
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(empty);
  const [bad, setBad] = useState('');
  const [upl, setUpl] = useState(false);
  if (!open) return <button type="button" className="btn sm" disabled={full} onClick={() => setOpen(true)}>직접 넣기</button>;
  const num = (s: string) => (/^\d{1,9}$/.test(s.replace(/,/g, '')) ? Number(s.replace(/,/g, '')) : null);
  const add = () => {
    const name = v.name.trim();
    const price = num(v.price);
    const sale = v.sale.trim() === '' ? price : num(v.sale);
    const at = readAddress(v.url, 'link');
    if (!name) { setBad('상품 이름을 넣어 주세요'); return; }
    if (price === null) { setBad('정가를 숫자로 넣어 주세요'); return; }
    if (sale === null || sale > price) { setBad('판매가는 정가보다 클 수 없어요'); return; }
    if (at.bad) { setBad(ADDRESS_BAD.link); return; }
    if (!onAdd({ src: 'own', name, price, sale, url: at.url, img: v.img })) return;   // 못 넣었으면 적은 값을 그대로 둔다
    setV(empty); setBad(''); setOpen(false);
  };
  return (
    <div className="item" style={{ flexBasis: '100%' }}>
      <Txt label="상품 이름" value={v.name} onChange={(x) => setV({ ...v, name: x })} max={80} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label className="field" style={{ flex: '1 1 120px' }}>정가(원)<input inputMode="numeric" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} /></label>
        <label className="field" style={{ flex: '1 1 120px' }}>판매가(원)<input inputMode="numeric" value={v.sale} placeholder="정가와 같으면 비워 두세요" onChange={(e) => setV({ ...v, sale: e.target.value })} /></label>
      </div>
      <label className="field">상품 주소<input inputMode="url" placeholder="https://" value={v.url} onChange={(e) => setV({ ...v, url: e.target.value })} /></label>
      <ImagePick label="사진" img={v.img ? { src: 'own', url: v.img } : null} s={s} onBusy={setUpl} onChange={(img) => setV((c) => ({ ...c, img: img?.url || null }))} />
      {bad && <span className="note" role="alert" style={{ color: 'var(--accInk)' }}>{bad}</span>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn sm pri" onClick={add} disabled={upl}>{upl ? '사진 올리는 중' : '넣기'}</button>
        <button type="button" className="btn sm" disabled={upl} onClick={() => { setOpen(false); setBad(''); }}>닫기</button>
      </div>
    </div>
  );
}

function VideoPick(p: RowProps) {
  const v = p.b.d.video;
  return (
    <label className="field">영상
      <select value={v?.src === 'cf' ? v.jobId : ''} onFocus={() => void p.loadCfs()}
        onChange={(e) => p.changeBlock(p.b.uid, (x) => { x.d.video = e.target.value ? { src: 'cf', jobId: e.target.value } : v?.src === 'example' ? v : null; })}>
        <option value="">{v?.src === 'example' ? '예시 영상(받기 전에 바꿔 주세요)' : p.cfs === null ? '눌러서 내 영상 불러오기' : p.cfs.length ? '고르세요' : '완성한 영상이 없어요'}</option>
        {(p.cfs || []).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
      </select>
    </label>
  );
}

// ── ③ 받기 창 ──────────────────────────────────────────────────────────────
function ExportSheet({ s, changeBlock, close, goBlock }: { s: EpSession; changeBlock: ChangeBlock; close: () => void; goBlock: (uid: string) => void }) {
  const toast = useToast();
  const { page, doc } = s;
  const box = useRef<HTMLDivElement>(null);
  /** 크레딧 확인 창(답을 기다리는 동안도 내보내기 하나) */
  const [ask, setAsk] = useState<{ answer: (ok: boolean) => void } | null>(null);
  const [live, setLive] = useState('');
  const liveUrl = live.trim();
  // 받았다는 안내 · 코드 · 확인 답 = 그때 문서에 대한 것(문서를 고치거나 칸이 틀리면 · 확인할 주소가 바뀌면 사라짐)
  const now = s.hasBad ? null : doc;
  const [done, keepDone] = useResultOf<string>(now);
  const [code, keepCode] = useResultOf<{ html: string; facts: Record<string, number> }>(now);
  const [seen, keepSeen] = useResultOf<string>(now, liveUrl);
  const mallKey = mallKeyOf(doc.out.mall);
  const blocked = page.checks.length > 0;
  useDialogKeys(box, true, close);

  const pickMallKey = (key: string) => { if (key !== mallKey) s.change((d) => setMall(d, key)); };
  // 압축 · 코드 · 확인 = 모두 CT issue(다 저장한 판 · 서버가 방금 답한 점검과 받음 상태)로만
  const receive = () => s.issue('파일을 받는', async (p, sent) => {
    if (p.checks.length) { toast.info('위 줄을 다 고치면 받을 수 있어요.'); return; }
    if (!p.exported && !(await new Promise<boolean>((answer) => setAsk({ answer })))) return;
    const r = await epApi.zip(p, sent);
    if (!r.blob) { toast.error(r.error); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(r.blob);
    a.download = `event-page-${p.id.slice(0, 8)}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    keepDone([s.doc], `압축 파일을 받았어요(HTML 1 · 그림 ${p.assets.images}장${p.assets.videos ? ` · 영상 ${p.assets.videos}편` : ''})${r.charged ? ` · ${r.charged}크레딧` : p.exported ? ' · 다시 받기라 크레딧 0' : ''}`);
  });
  const showCode = () => s.issue('코드를 불러오는', async (p, sent) => {
    const r = await epApi.code(p, sent);
    if (!r.ok) { toast.error(r.data.error || '코드를 불러오지 못했어요.'); return; }
    keepCode([s.doc], { html: r.data.html, facts: r.data.facts });
  });
  const verify = () => s.issue('올린 페이지를 확인하는', async (p, sent) => {
    const r = await epApi.verifyLive(p, liveUrl, sent);
    const miss = (r.data.results || []).filter((x: any) => !(x.inPage && x.reachable));
    keepSeen([s.doc, liveUrl], !r.ok ? r.data.error || '확인하지 못했어요.'
      : miss.length ? `${r.data.total}개 중 ${r.data.seen}개가 보여요. 안 보이는 파일: ${miss.map((x: any) => x.zip).join(', ')}` : `${r.data.total}개 모두 보여요.`);
  });
  const copy = async (html: string) => {
    try { await navigator.clipboard.writeText(html); toast.success('코드를 복사했어요'); }
    catch { toast.error('복사가 막혀 있어요. 아래 코드를 누르면 전부 골라져요. 그대로 복사해 주세요.'); }
  };
  const reply = (ok: boolean) => { ask?.answer(ok); setAsk(null); };

  return (
    <div className="evp-modal" ref={box} role="dialog" aria-modal="true" aria-labelledby="evpExTitle" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sheet evp">
        {/* 내보내는 동안 이 창의 칸 · 단추 전부 멈춤(문서가 바뀌지 않는 동안 칸만 바뀌어 보이지 않게) */}
        <fieldset disabled={s.frozen} style={{ display: 'contents' }}>
        <button type="button" className="btn sm x" onClick={close}>닫기</button>
        <div><h2 id="evpExTitle">몰에 올릴 파일 받기</h2>
          <p className="note" style={{ marginTop: 6 }}>압축 하나에 HTML 과 그림이 함께 들어 있어요. 개발팀은 압축을 올리고 코드를 붙여 넣으면 끝입니다.</p></div>
        <div className="field">어느 몰에 올리나요
          <div className="seg">
            {page.malls.map((m) => <button key={m.provider} type="button" aria-pressed={mallKey === m.provider} onClick={() => pickMallKey(m.provider)}>{m.label} · 연결됨</button>)}
            <button type="button" aria-pressed={mallKey === 'other'} onClick={() => pickMallKey('other')}>그 밖의 몰</button>
          </div>
        </div>
        {/* 몰 주소 = 링크를 허용할 호스트(그 밖의 몰 = 꼭 · 연동 몰 = 자체 도메인을 쓸 때만) · 연동 몰로 바꿔도 남은 값이 보이게 늘 띄운다 */}
        {mallKey && <UrlField key={`url:${mallKey}`} s={s} label={mallKey === 'other' ? '몰 주소' : '몰 주소 · 자체 도메인을 쓰면 넣어 주세요'} placeholder="https://내몰주소"
          url={doc.out.mallUrl || ''} onChange={(u) => s.change((d) => { d.out.mallUrl = u || null; })} />}
        {needsPrefix(doc.out.mall) && <UrlField key={`prefix:${mallKey}`} s={s} kind="prefix" label="그림 올릴 주소 앞부분 · 처음 한 번만 여쭤요" placeholder="https://내몰주소/이미지폴더"
          url={doc.out.prefix || ''} onChange={(u) => s.change((d) => { d.out.prefix = u || null; })} />}
        {blocked ? (
          <div className="checks">{page.checks.map((c, i) => (
            <div className="ck" key={`${c.key}-${c.uid || ''}-${i}`}><i>!</i><div><b>{c.msg}</b>
              {c.key === 'example' && c.pending && <PendingBox pend={c.pending} changeBlock={changeBlock} />}
              {c.uid && (
                <div className="fixer">
                  <button type="button" className="btn sm" onClick={() => goBlock(c.uid!)}>고치기</button>
                  {!page.locks[c.uid]?.mustOn && <button type="button" className="btn sm" onClick={() => changeBlock(c.uid!, (b) => { b.on = false; })}>숨기기</button>}
                </div>
              )}
              {(c.key === 'period' || c.key === 'discount') && <div className="fixer"><button type="button" className="btn sm" onClick={() => { close(); requestAnimationFrame(() => document.getElementById('evp-first')?.scrollIntoView({ block: 'start', behavior: 'smooth' })); }}>{c.key === 'period' ? '기간 정하러 가기' : '할인 정하러 가기'}</button></div>}
              {c.key === 'facts' && <div className="fixer"><button type="button" className="btn sm pri" onClick={() => s.change(confirmPeriod)}>기간 맞아요</button></div>}
            </div></div>
          ))}</div>
        ) : (
          <div className="ok"><i>✓</i><div>점검을 모두 마쳤어요<span>그림 {page.assets.images}장{page.assets.videos ? ` · 영상 ${page.assets.videos}편` : ''} · 기간은 유의사항에 들어갔어요</span></div></div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {/* 늘 눌린다 = 막을지는 누른 뒤 서버가 새로 답한 점검이 정한다(칸을 고치고 바로 눌러도 누른 것이 사라지지 않게) */}
          <button type="button" className="btn pri big" onClick={() => void receive()}>
            {s.frozen && <Loader2 className="w-4 h-4 animate-spin" />}압축 받기
          </button>
        </div>
        {blocked && <p className="note" style={{ marginTop: -8 }}>위 줄을 다 고치면 받을 수 있어요.</p>}
        {done && <div className="result" role="status">{done}</div>}
        {page.exported && (
          <details><summary>더 보기</summary><div>
            <div className="swrow"><div><b style={{ fontSize: 15 }}>생성 그림 표시</b><p className="note">AI 로 만든 그림이 있으면 페이지 맨 아래에 회색 한 줄이 붙어요.</p></div>
              <button type="button" className="sw" role="switch" aria-checked={doc.aiMark} aria-label="생성 그림 표시" onClick={() => s.change((d) => { d.aiMark = !d.aiMark; })} /></div>
            <div><b style={{ fontSize: 15 }}>올렸는지 확인</b><p className="note" style={{ margin: '4px 0 10px' }}>몰에 올린 페이지 주소를 넣으면 그림이 다 보이는지 셉니다.</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input inputMode="url" placeholder="https://" value={live} onChange={(e) => setLive(e.target.value)}
                  style={{ flex: '1 1 240px', border: '1px solid var(--line)', borderRadius: 12, minHeight: 46, padding: '0 12px', fontSize: 16 }} />
                <button type="button" className="btn" onClick={() => void verify()} disabled={!liveUrl}>확인</button>
              </div>
              {seen && <div className="result" style={{ marginTop: 10 }} role="status">{seen}</div>}
            </div>
            <div><b style={{ fontSize: 15 }}>개발팀용 · 받는 HTML</b>
              {!code ? <div style={{ marginTop: 8 }}><button type="button" className="btn sm" onClick={() => void showCode()}>코드 보기</button></div> : (
                <div style={{ display: 'grid', gap: 10, marginTop: 8 }}>
                  <div className="facts">{[['스크립트', code.facts.scripts], ['밖에서 불러오는 것', code.facts.ourHost], ['tu-evp 표식', code.facts.marks], ['그림', code.facts.images]].map(([l, v]) => (
                    <div className="fact" key={String(l)}><b>{v}</b><span>{l}</span></div>
                  ))}</div>
                  <button type="button" className="btn sm" style={{ justifySelf: 'start' }} onClick={() => void copy(code.html)}>코드 복사</button>
                  <textarea className="code" readOnly value={code.html} aria-label="받는 HTML 전부" onFocus={(e) => e.currentTarget.select()} />
                </div>
              )}
            </div>
          </div></details>
        )}
        </fieldset>
      </div>
      <CreditConfirmModal open={!!ask} source="event-page-export" costOverride={page.price}
        description={page.newPeriod ? '행사 기간이 바뀌어 새 행사로 다시 차감돼요.' : '같은 행사 기간에는 한 번만 차감돼요. 고친 뒤 다시 받기는 크레딧이 들지 않아요.'}
        onConfirm={() => reply(true)} onCancel={() => reply(false)} />
    </div>
  );
}
