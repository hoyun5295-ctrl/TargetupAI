/**
 * ★ 2026-12-03 맞춤 제안 주소(설계서 docs/2026-12-03-pitch-template-design.md §3-4) — 슈퍼관리자 · AI 영업 허용 계정
 *   업종 틀 → 업체 이름 → 제품 상세 스샷 N장(읽은 제품명 · 잘린 사진 확인 · 고치기 · 다시 자르기) → 이미지 만들기 → 미리보기 → 주소 만들기(한 번 보임)
 *   발급 목록 = 업체 · 틀 · 만든 사람 · 남은 시간 · 열람 수 · 닫기 · 다시 열기.
 *   라우트는 super_admin · 실제 권한은 서버(routes/admin-pitch.ts router.use 한 곳).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Link2, Loader2, Crop, Trash2, ChevronLeft, ChevronRight, RefreshCw, Eye, Copy, Sparkles, Lock, Unlock, ImagePlus, X, LayoutTemplate, List, Clapperboard } from 'lucide-react';
import ZoneFrame from '../components/zone/ZoneFrame';
import type { ZoneCustomModule } from '../components/zone/zone-color';
import ConfirmModal, { type ConfirmState } from '../components/ConfirmModal';
import { useToast } from '../components/ToastProvider';
import { outreachFetch } from '../components/admin/sales-outreach-shared';
import { goUpTo } from '../lib/scroll-restoration';
import { MK_MODAL, MK_MODAL_BACKDROP } from '../utils/make-ui';
import PublicVisitsSection from '../components/admin/PublicVisitsSection';

const ZONE: ZoneCustomModule = {
  id: 'pitch', label: '맞춤 제안 주소', description: '업종 틀에 업체 제품 스샷만 넣어 제안 페이지 주소를 만듭니다', icon: Link2, gradient: 'from-orange-500 to-rose-500',
};
const API = '/api/admin/pitch';

interface Slot { id: string; role: 'poster' | 'dm_hero' | 'dm_card' | 'mail_hero' | 'mail_block'; kind: 'poster' | 'card'; product: number; w: number; h: number; title: string | null }
/** cfChoices = ★ C196 영상 쪽 예시 CF 후보(서버 utils/pitch-cf.ts · 첫 줄 = 기본) */
interface Template { key: string; label: string; productCount: number; slots: Slot[]; cfChoices?: Array<{ id: string; label: string }> }
interface Box { x: number; y: number; w: number; h: number }
interface Product { id: string; rev: number; name: string; box: Box | null; cut: { file: string; kind: 'cutout' | 'photo' } | null; readError: string | null }
interface Draft { id: string; template: string; company: string; products: Product[]; cf?: string }
interface DraftView { draft: Draft; slots: Record<string, string | null> }
interface PageRow { page: string; template: string; templateLabel: string; company: string; issuedBy: string | null; issuedAt: string; state: 'open' | 'closed' | 'expired'; expiresAt: string | null; opens: number }
type SlotRun = 'wait' | 'run' | 'fail';

const ROLE_LABEL: Record<Slot['role'], string> = { poster: '포스터', dm_hero: 'DM 대표', dm_card: 'DM 상품', mail_hero: '이메일 대표', mail_block: '이메일 상품' };
const STATE_LABEL: Record<PageRow['state'], { text: string; cls: string }> = {
  open: { text: '열림', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  closed: { text: '닫힘', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  expired: { text: '만료', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
};
const BTN = 'inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl text-sm font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed break-keep';
const BTN_MAIN = `${BTN} bg-slate-900 text-white hover:bg-slate-800`;
const BTN_SUB = `${BTN} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
const ICON_BTN = 'w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30';

/** 응답 판정 한 곳 — 본문을 끝까지 읽지 못하면(끊긴 본문 · JSON 아님) 성공 코드여도 실패 · 실패 = 서버 안내 문장 */
async function readJson<T>(res: Response): Promise<T> {
  let body: any;
  try { body = await res.json(); } catch { throw new Error(res.ok ? '응답을 끝까지 받지 못했습니다. 화면에 보이는 지금 상태를 확인해 주세요.' : '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.'); }
  if (!res.ok) throw new Error(body?.error || '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  return body as T;
}
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  return readJson<T>(await outreachFetch(`${API}${path}`, init));
}
const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

function remainText(iso: string | null): string {
  if (!iso) return '';
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return '곧 닫힘';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}시간 ${m}분 남음` : `${m}분 남음`;
}
const fmt = (iso: string) => { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** 인증이 필요한 초안 그림 → 화면용 주소 */
function DraftImage({ draftId, name, className }: { draftId: string; name: string | null | undefined; className: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    setSrc(null);
    if (!name) return undefined;
    let url: string | null = null;
    let dead = false;
    outreachFetch(`${API}/drafts/${draftId}/files/${name}`)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (!dead && b) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => {});
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [draftId, name]);
  if (!src) return <div className={`${className} bg-slate-100 ${name ? 'animate-pulse' : ''}`} />;
  return <img src={src} alt="" className={className} draggable={false} />;
}

/** ★ C196 예시 CF 후보 영상(인증 길 → blob 주소 · 늘 소리 없이 돈다 · 소리는 미리보기 영상 쪽 단추로만 = 후보 소리와 미리보기 소리가 겹치지 않게 · Codex 1R #1) */
function CfVideo({ tkey, id }: { tkey: string; id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    setSrc(null);
    let url: string | null = null;
    let dead = false;
    outreachFetch(`${API}/templates/${tkey}/cf/${id}`)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (!dead && b) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => {});
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [tkey, id]);
  if (!src) return <div className="w-full aspect-[9/16] rounded-xl bg-slate-100 animate-pulse" />;
  return <video src={src} className="w-full aspect-[9/16] rounded-xl bg-black object-cover" muted loop playsInline autoPlay />;
}

/** 다시 자르기 창 — 스샷 위에 끌어서 제품 사진 자리를 고른다(비율 좌표) */
function CropModal({ draftId, product, onClose, onSave }: { draftId: string; product: Product; onClose: () => void; onSave: (box: Box) => Promise<void> }) {
  const [box, setBox] = useState<Box>(product.box || { x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  const [saving, setSaving] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const at = (e: ReactPointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const down = (e: ReactPointerEvent) => { (e.target as Element).setPointerCapture?.(e.pointerId); start.current = at(e); setBox({ ...start.current, w: 0, h: 0 }); };
  const move = (e: ReactPointerEvent) => {
    if (!start.current) return;
    const p = at(e);
    const s = start.current;
    setBox({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
  };
  const up = () => { start.current = null; };
  const small = box.w < 0.05 || box.h < 0.05;
  return (
    <div className={MK_MODAL_BACKDROP} onClick={onClose}>
      <div className={`${MK_MODAL} w-full max-w-[560px] max-h-[92vh] flex flex-col break-keep`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">제품 사진 자리 다시 자르기</h3>
            <p className="text-xs text-slate-500 mt-0.5">스샷 위에서 제품 사진만 끌어서 고르세요. 배지 · 가격 글자는 빼 주세요.</p>
          </div>
          <button className={ICON_BTN} onClick={onClose} aria-label="닫기"><X className="w-4 h-4" /></button>
        </div>
        <div className="px-5 overflow-auto">
          <div ref={area} className="relative select-none touch-none cursor-crosshair rounded-xl overflow-hidden border border-slate-200" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <DraftImage draftId={draftId} name={`shot-${product.id}.png`} className="block w-full h-auto min-h-[240px]" />
            <div className="absolute border-2 border-orange-500 bg-orange-500/10 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)] pointer-events-none"
              style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />
          </div>
        </div>
        <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button className={BTN_SUB} onClick={onClose}>취소</button>
          <button className={BTN_MAIN} disabled={small || saving} onClick={async () => { setSaving(true); try { await onSave(box); } finally { setSaving(false); } }}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crop className="w-4 h-4" />} 이 자리로 자르기
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * ★1203 열람 상세이력 창 — JBN 방문 기록과 같은 표(PublicVisitsSection) · 문은 서버(/pages/:page/visits · 감시 기록 권한)가 막는다.
 * 닫기 = X · ESC 만(배경 클릭으로 닫지 않는다 · 자매 = JBN 상세 창).
 */
function VisitsModal({ row, onClose }: { row: PageRow; onClose: () => void }) {
  const url = useCallback((days: number) => `${API}/pages/${row.page}/visits?days=${days}`, [row.page]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className={MK_MODAL_BACKDROP}>
      <div role="dialog" aria-modal="true" aria-labelledby="pitch-visits-title"
        className={`${MK_MODAL} w-full max-w-[1100px] max-h-[90vh] flex flex-col overflow-hidden break-keep`}>
        <div className="px-5 py-4 flex items-start justify-between gap-3 border-b border-slate-100">
          <div className="min-w-0">
            <h3 id="pitch-visits-title" className="text-base font-bold text-slate-900">{row.company} 열람 상세이력</h3>
            <p className="text-xs text-slate-500 mt-0.5">{row.templateLabel} · {fmt(row.issuedAt)} 만든 주소</p>
          </div>
          <button className={ICON_BTN} onClick={onClose} aria-label="닫기"><X className="w-4 h-4" /></button>
        </div>
        <div className="overflow-auto p-4 bg-slate-50">
          <PublicVisitsSection url={url} titleId="pitch-visits-table" title="열람 기록" className=""
            migrationNote="열람 기록 칸이 아직 없습니다(배포 원장의 열람 기록 DDL 뒤에 쌓이기 시작합니다)." />
        </div>
      </div>
    </div>
  );
}

export default function PitchPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState<'new' | 'list'>('new');
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [ready, setReady] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pick, setPick] = useState<string>('');
  const [company, setCompany] = useState('');
  const [view, setView] = useState<DraftView | null>(null);
  const [work, setWork] = useState<string | null>(null);
  const [runs, setRuns] = useState<Record<string, SlotRun>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [crop, setCrop] = useState<Product | null>(null);
  const [preview, setPreview] = useState<{ html: string; version: string | null; missing: string[] } | null>(null);
  const [issued, setIssued] = useState<{ url: string; company: string } | null>(null);
  const [pages, setPages] = useState<PageRow[] | null>(null);
  const [visitsAllowed, setVisitsAllowed] = useState(false);
  const [visits, setVisits] = useState<PageRow | null>(null);
  const closeVisits = useCallback(() => setVisits(null), []);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const t = useMemo(() => templates?.find((x) => x.key === (view?.draft.template || pick)) || null, [templates, view, pick]);
  const draft = view?.draft || null;
  const need = t ? t.productCount - (draft?.products.length || 0) : 0;
  const productsReady = !!draft && !!t && draft.products.length === t.productCount && draft.products.every((p) => p.name && p.cut);
  const missingSlots = t && view ? t.slots.filter((s) => !view.slots[s.id]) : [];

  useEffect(() => {
    api<{ ready: boolean; templates: Template[] }>('/templates')
      .then((r) => { setTemplates(r.templates); setReady(r.ready); })
      .catch((e) => setLoadError(e.message));
  }, []);
  // 목록 = 보낸 차례가 지금 보이는 목록보다 뒤인 응답만 반영(늦게 온 옛 목록이 새 목록을 덮지 않고 · 뒤 요청이 실패해도 앞 성공은 반영)
  const pagesSent = useRef(0);
  const pagesShown = useRef(0);
  const loadPages = useCallback(async () => {
    const my = ++pagesSent.current;
    try {
      const r = await api<{ pages: PageRow[]; visitsAllowed?: boolean }>('/pages');
      if (my > pagesShown.current) { pagesShown.current = my; setPages(r.pages); setVisitsAllowed(r.visitsAllowed === true); }
    } catch (e: any) { if (my === pagesSent.current) toast.error(e.message); }
  }, [toast]);
  useEffect(() => { if (tab === 'list') loadPages(); }, [tab, loadPages]);
  // 이름칸 = 서버 초안 그대로 · 저장 안 한 고침이 덮일 일이 없다(초안을 바꾸는 요청은 모두 아래 guard 한 줄로 하나씩만 · 그동안 이름칸 잠금)
  useEffect(() => { setNames(Object.fromEntries((draft?.products || []).map((p) => [p.id, p.name]))); }, [draft]);

  /**
   * 화면의 초안 바꾸기 · 스샷 올리기 · 칸 만들기 · 발급 · 닫기 = 이 잠금 하나로 하나씩만.
   * 잠금 = ref(동기 · 쥐고 있으면 들어오지 않음 · Enter 두 번 · 버튼이 잠기기 전 클릭도 막힘) · work = 진행 표시(단추 · 입력칸 잠금 표시).
   */
  const lock = useRef(false);
  const guard = async (label: string, fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setWork(label);
    try { await fn(); } catch (e: any) {
      toast.error(e?.message || '처리하지 못했습니다.');
      // 실패 뒤 화면 = 서버 초안 다시 읽기(서버는 끝냈는데 응답만 끊긴 경우에도 화면이 서버와 같게 · 같은 스샷 다시 올리기 · 칸 다시 만들기를 막는다)
      if (draft) await api<DraftView>(`/drafts/${draft.id}`).then(setView).catch(() => {});
    } finally { lock.current = false; setWork(null); }
  };

  const startDraft = () => guard('초안을 만드는 중', async () => {
    setView(await post<DraftView>('/drafts', { template: pick, company }));
    setRuns({});
  });

  const upload = (files: FileList | null) => {
    if (!files || !draft) return;
    const list = Array.from(files).slice(0, need);
    const more = files.length > need;
    if (fileInput.current) fileInput.current.value = ''; // 같은 파일을 다시 고를 수 있게(목록은 위에서 배열로 옮겼다)
    return guard('스샷 올리는 중', async () => {
      if (more) toast.info(`이 틀은 ${t?.productCount}장이라 앞의 ${need}장만 올립니다.`);
      // 한 장 실패 = 남은 장을 멈추고 guard 의 실패 분기(안내 · 서버 초안 다시 읽기)로
      for (let i = 0; i < list.length; i++) {
        setWork(`스샷 ${i + 1}/${list.length} 읽는 중 · 제품명과 사진 자리를 찾고 있어요`);
        const fd = new FormData();
        fd.append('file', list[i]);
        const res = await fetch(`${API}/drafts/${draft.id}/shots`, { method: 'POST', body: fd, headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
        // 판독 실패 사유 = 제품 카드가 서버 초안 그대로 그린다(응답이 끊겨 guard 가 다시 읽은 초안도 같다)
        const body = await readJson<DraftView>(res);
        setView({ draft: body.draft, slots: body.slots });
      }
    });
  };

  const rename = (p: Product) => {
    const v = (names[p.id] || '').trim();
    if (!draft || v === p.name) return;
    guard('제품명 고치는 중', async () => { setView(await post<DraftView>(`/drafts/${draft.id}/products/${p.id}/name`, { name: v })); });
  };
  const moveProduct = (i: number, dir: -1 | 1) => {
    if (!draft) return;
    const ids = draft.products.map((p) => p.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    guard('순서 바꾸는 중', async () => { setView(await post<DraftView>(`/drafts/${draft.id}/order`, { ids })); });
  };
  const removeProduct = (p: Product) => setConfirm({
    title: '이 제품을 뺄까요?',
    description: '빼면 그 자리에 스샷을 새로 올릴 수 있습니다. 이 제품을 쓰던 칸은 다시 만들어야 합니다.',
    confirmLabel: '빼기',
    onConfirm: () => guard('제품 빼는 중', async () => { setView(await api<DraftView>(`/drafts/${draft!.id}/products/${p.id}`, { method: 'DELETE' })); }),
  });
  const saveCrop = (box: Box) => guard('자르는 중', async () => {
    if (!draft || !crop) return;
    setView(await post<DraftView>(`/drafts/${draft.id}/products/${crop.id}/crop`, { box }));
    setCrop(null);
  });

  const makeSlots = (ids: string[]) => {
    if (!draft || !ids.length) return;
    return guard('이미지 만드는 중', async () => {
      setRuns((r) => ({ ...r, ...Object.fromEntries(ids.map((id) => [id, 'wait' as SlotRun])) }));
      // 칸 하나 실패 = 그 칸만 표시하고 나머지 칸은 계속 · 끝에 첫 실패를 guard 의 실패 분기(안내 한 번 · 서버 초안 다시 읽기)로
      let firstError: unknown = null;
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        setWork(`이미지 만드는 중 ${i + 1}/${ids.length}`);
        setRuns((r) => ({ ...r, [id]: 'run' }));
        try {
          const body = await post<DraftView & { file: string }>(`/drafts/${draft.id}/slots/${id}`);
          setView({ draft: body.draft, slots: body.slots });
          setRuns((r) => { const n = { ...r }; delete n[id]; return n; });
        } catch (e) {
          firstError ??= e;
          setRuns((r) => ({ ...r, [id]: 'fail' }));
        }
      }
      if (firstError) throw firstError;
      toast.success('이미지를 모두 만들었습니다. 미리보기로 확인해 주세요.');
    });
  };

  const openPreview = () => guard('미리보기 준비 중', async () => { setPreview(await api(`/drafts/${draft!.id}/preview`)); });
  const publish = () => guard('주소 만드는 중', async () => {
    const r = await post<{ url: string }>(`/drafts/${draft!.id}/publish`, { version: preview?.version });
    setPreview(null);
    setIssued({ url: r.url, company: draft!.company });
  });
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast.success('주소를 복사했습니다.'); } catch { toast.error('복사하지 못했습니다. 주소를 길게 눌러 복사해 주세요.'); }
  };
  const setOpen = (row: PageRow, open: boolean) => guard(open ? '다시 여는 중' : '닫는 중', async () => {
    // 성공 안내 = 서버가 바뀐 상태를 확인했을 때만(아니면 409 → 오류 안내) · 어느 쪽이든 목록을 다시 읽어 지금 상태를 보인다
    try {
      await post(`/pages/${row.page}/${open ? 'reopen' : 'close'}`);
      toast.success(open ? '다시 열었습니다. 지금부터 48시간 열립니다.' : '닫았습니다. 주소를 열면 없는 페이지로 보입니다.');
    } finally { await loadPages(); }
  });
  const resetDraft = () => { setView(null); setPick(''); setCompany(''); setRuns({}); };

  const busy = !!work;

  // ── 새로 만들기 ─────────────────────────────────────────────
  const stepTemplate = (
    <section className="bg-white rounded-2xl border border-slate-200 p-5 md:p-6">
      <div className="flex items-center gap-2 mb-1"><span className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-bold inline-flex items-center justify-center">1</span><h2 className="text-base font-bold text-slate-900">업종 틀과 업체 이름</h2></div>
      <p className="text-sm text-slate-500 mb-4 break-keep">틀마다 쪽 구성과 글은 정해져 있고, 업체 이름과 제품 이미지, 고른 예시 영상만 바뀝니다.</p>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {(templates || []).map((x) => (
          <button key={x.key} onClick={() => setPick(x.key)}
            className={`text-left rounded-2xl border p-4 transition-all ${pick === x.key ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-500/20' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}>
            <LayoutTemplate className={`w-5 h-5 ${pick === x.key ? 'text-orange-600' : 'text-slate-400'}`} />
            <div className="mt-3 text-base font-bold text-slate-900">{x.label}</div>
            <div className="mt-0.5 text-xs text-slate-500">제품 스샷 {x.productCount}장</div>
          </button>
        ))}
        {!templates && !loadError && Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-[104px] rounded-2xl bg-slate-100 animate-pulse" />)}
      </div>
      <div className="mt-4 flex flex-col sm:flex-row gap-2">
        <input value={company} onChange={(e) => setCompany(e.target.value)} maxLength={20} placeholder="업체 이름(예: 시세이도) · 20자 안"
          onKeyDown={(e) => { if (e.key === 'Enter' && pick && company.trim()) startDraft(); }}
          className="flex-1 h-11 px-4 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-400" />
        <button className={`${BTN_MAIN} h-11`} disabled={!pick || !company.trim() || busy || !ready} onClick={startDraft}>
          <Sparkles className="w-4 h-4" /> 시작하기
        </button>
      </div>
      {!ready && <p className="mt-3 text-sm text-rose-600">이미지 만들기 준비가 되지 않았습니다(내부 회사 설정). 관리자에게 알려 주세요.</p>}
    </section>
  );

  // ★ C196 영상 쪽 예시 CF 고르기 = 후보가 둘 이상인 틀만(하나면 칸 0 · 지금 화면 그대로) · 고른 값 = 서버 초안(없음 = 첫 줄 기본)
  const cfChoices = t?.cfChoices ?? [];
  const cfPicked = draft?.cf || cfChoices[0]?.id;
  const pickCf = (id: string) => {
    if (!draft || id === cfPicked) return;
    guard('예시 영상 바꾸는 중', async () => { setView(await post<DraftView>(`/drafts/${draft.id}/cf`, { cf: id })); });
  };
  const stepCf = draft && t && cfChoices.length > 1 && (
    <section className="bg-white rounded-2xl border border-slate-200 p-5 md:p-6">
      <div className="flex items-center gap-2 mb-1"><Clapperboard className="w-5 h-5 text-slate-400" /><h2 className="text-base font-bold text-slate-900">영상 쪽 예시 CF</h2></div>
      <p className="text-sm text-slate-500 mb-4 break-keep">제안 페이지의 영상 쪽에 넣을 예시를 고릅니다. 소리는 미리보기의 영상 쪽에서 들을 수 있어요.</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {cfChoices.map((c) => {
          const on = c.id === cfPicked;
          return (
            <div key={c.id} className={`rounded-2xl border p-2 flex flex-col gap-2 transition-all ${on ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-500/20' : 'border-slate-200'}`}>
              <CfVideo tkey={t.key} id={c.id} />
              <button type="button" onClick={() => pickCf(c.id)} disabled={busy || on}
                className={`h-9 px-3 rounded-xl text-sm font-semibold break-keep transition-colors disabled:cursor-default ${on ? 'bg-orange-500 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40'}`}>
                {on ? '고른 영상' : '이 영상으로'}
              </button>
              <div className="px-1 pb-1 text-xs text-slate-600 break-keep">{c.label}</div>
            </div>
          );
        })}
      </div>
    </section>
  );

  const stepProducts = draft && t && (
    <section className="bg-white rounded-2xl border border-slate-200 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2"><span className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-bold inline-flex items-center justify-center">2</span><h2 className="text-base font-bold text-slate-900">{draft.company} · {t.label} 틀 · 제품 스샷 {t.productCount}장</h2></div>
          <p className="text-sm text-slate-500 mt-1 break-keep">제품 상세 화면을 캡처해 올리면 제품명과 사진 자리를 읽어 자릅니다. 순서가 칸 순서입니다.</p>
        </div>
        <button className={BTN_SUB} onClick={resetDraft} disabled={busy}>다른 업체로 새로</button>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {draft.products.map((p, i) => (
          <div key={p.id} className="rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
            <div className="relative aspect-square bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%,transparent_75%,#f1f5f9_75%),linear-gradient(45deg,#f1f5f9_25%,transparent_25%,transparent_75%,#f1f5f9_75%)] [background-size:16px_16px] [background-position:0_0,8px_8px]">
              {p.cut ? <DraftImage draftId={draft.id} name={p.cut.file} className="absolute inset-0 w-full h-full object-contain p-2" />
                : <div className="absolute inset-0 flex items-center justify-center text-xs text-rose-600 px-3 text-center break-keep">사진 자리를 직접 잘라 주세요</div>}
              <span className="absolute top-2 left-2 text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/90 border border-slate-200 text-slate-700">제품 {i + 1}</span>
              {p.cut && <span className="absolute top-2 right-2 text-[11px] px-2 py-0.5 rounded-full bg-white/90 border border-slate-200 text-slate-500">{p.cut.kind === 'cutout' ? '누끼' : '사진 카드'}</span>}
            </div>
            <div className="p-2.5 flex flex-col gap-2 flex-1">
              <input value={names[p.id] ?? ''} disabled={busy} onChange={(e) => setNames((n) => ({ ...n, [p.id]: e.target.value }))} onBlur={() => rename(p)}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                placeholder="제품명" maxLength={80}
                className={`w-full h-9 px-2.5 rounded-lg border text-sm ${p.name ? 'border-slate-200' : 'border-rose-300 bg-rose-50/40'} focus:outline-none focus:ring-2 focus:ring-orange-500/30 disabled:opacity-60`} />
              {p.readError && <p className="text-[11px] leading-snug text-rose-600 break-keep">{p.readError}</p>}
              <div className="flex items-center justify-between mt-auto">
                <div className="flex">
                  <button className={ICON_BTN} disabled={busy || i === 0} onClick={() => moveProduct(i, -1)} aria-label="앞으로"><ChevronLeft className="w-4 h-4" /></button>
                  <button className={ICON_BTN} disabled={busy || i === draft.products.length - 1} onClick={() => moveProduct(i, 1)} aria-label="뒤로"><ChevronRight className="w-4 h-4" /></button>
                </div>
                <div className="flex">
                  <button className={ICON_BTN} disabled={busy} onClick={() => setCrop(p)} aria-label="다시 자르기" title="다시 자르기"><Crop className="w-4 h-4" /></button>
                  <button className={ICON_BTN} disabled={busy} onClick={() => removeProduct(p)} aria-label="빼기" title="빼기"><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            </div>
          </div>
        ))}
        {need > 0 && (
          <button onClick={() => fileInput.current?.click()} disabled={busy}
            className="rounded-2xl border-2 border-dashed border-slate-300 hover:border-orange-400 hover:bg-orange-50/40 min-h-[220px] flex flex-col items-center justify-center gap-2 text-slate-500 hover:text-orange-700 transition-colors disabled:opacity-40">
            <ImagePlus className="w-6 h-6" />
            <span className="text-sm font-semibold">스샷 올리기</span>
            <span className="text-xs">{need}장 더 필요 · 여러 장 한 번에</span>
          </button>
        )}
      </div>
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
    </section>
  );

  const stepSlots = draft && t && (
    <section className={`bg-white rounded-2xl border border-slate-200 p-5 md:p-6 ${productsReady ? '' : 'opacity-60'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2"><span className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-bold inline-flex items-center justify-center">3</span><h2 className="text-base font-bold text-slate-900">칸 이미지 {t.slots.length - missingSlots.length}/{t.slots.length}</h2></div>
          <p className="text-sm text-slate-500 mt-1 break-keep">{productsReady ? '포스터는 이미지 스튜디오로, DM · 이메일 칸은 누끼 합성으로 만듭니다. 칸마다 다시 만들 수 있습니다.' : `제품 ${t.productCount}개의 제품명과 사진이 모두 채워지면 열립니다.`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={BTN_SUB} disabled={!productsReady || busy || !!missingSlots.length} onClick={openPreview}><Eye className="w-4 h-4" /> 미리보기</button>
          <button className={BTN_MAIN} disabled={!productsReady || busy || !missingSlots.length} onClick={() => makeSlots(missingSlots.map((s) => s.id))}>
            <Sparkles className="w-4 h-4" /> {missingSlots.length === t.slots.length ? '이미지 만들기' : `남은 ${missingSlots.length}칸 만들기`}
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {t.slots.map((s) => {
          const file = view?.slots[s.id];
          const run = runs[s.id];
          return (
            <div key={s.id} className="rounded-2xl border border-slate-200 overflow-hidden">
              <div className="relative bg-slate-50" style={{ aspectRatio: `${s.w} / ${s.h}` }}>
                {file ? <DraftImage draftId={draft.id} name={file} className="absolute inset-0 w-full h-full object-cover" />
                  : <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400 px-2 text-center break-keep">{run === 'fail' ? '만들지 못했습니다' : '아직 없음'}</div>}
                {(run === 'run' || run === 'wait') && (
                  <div className="absolute inset-0 bg-white/70 flex items-center justify-center">
                    {run === 'run' ? <Loader2 className="w-5 h-5 animate-spin text-orange-600" /> : <span className="text-xs text-slate-500">대기</span>}
                  </div>
                )}
              </div>
              <div className="px-2.5 py-2 flex items-center justify-between gap-1">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-800 truncate">{ROLE_LABEL[s.role]}{s.title ? ` · ${s.title}` : ''}</div>
                  <div className="text-[11px] text-slate-500">제품 {s.product + 1}</div>
                </div>
                <button className={ICON_BTN} disabled={!productsReady || busy} onClick={() => makeSlots([s.id])} aria-label="다시 만들기" title="다시 만들기"><RefreshCw className="w-4 h-4" /></button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );

  // ── 발급 목록 ─────────────────────────────────────────────
  const pageList = (
    <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="px-5 py-4 flex items-center justify-between gap-3 border-b border-slate-100">
        <div>
          <h2 className="text-base font-bold text-slate-900">만든 주소</h2>
          <p className="text-xs text-slate-500 mt-0.5 break-keep">주소는 만들 때 한 번만 보입니다. 열린 주소는 48시간 뒤 스스로 닫히고, 다시 열면 그때부터 48시간입니다.</p>
        </div>
        <button className={ICON_BTN} onClick={loadPages} aria-label="새로 고침"><RefreshCw className="w-4 h-4" /></button>
      </div>
      {!pages ? <div className="p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>
        : !pages.length ? (
          <div className="p-12 text-center">
            <Link2 className="w-8 h-8 mx-auto text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-700">아직 만든 주소가 없습니다</p>
            <button className={`${BTN_SUB} mt-4`} onClick={() => setTab('new')}>새로 만들기</button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs">
                <tr>{['업체', '틀', '만든 사람', '만든 시각', '상태', '열람', ''].map((h) => <th key={h} className="text-left font-semibold px-4 py-2.5">{h}</th>)}</tr>
              </thead>
              <tbody>
                {pages.map((r) => (
                  <tr key={r.page} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-semibold text-slate-900">{r.company}</td>
                    <td className="px-4 py-3 text-slate-600">{r.templateLabel}</td>
                    <td className="px-4 py-3 text-slate-600">{r.issuedBy || '-'}</td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{fmt(r.issuedAt)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-semibold ${STATE_LABEL[r.state].cls}`}>{STATE_LABEL[r.state].text}</span>
                      {r.state === 'open' && <span className="ml-2 text-xs text-slate-500">{remainText(r.expiresAt)}</span>}
                    </td>
                    <td className="px-4 py-3 text-slate-900 font-semibold tabular-nums">{r.opens}회</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {visitsAllowed && <button className={`${BTN_SUB} h-8 px-3 text-xs mr-2`} onClick={() => setVisits(r)}><Eye className="w-3.5 h-3.5" /> 상세이력</button>}
                      {r.state === 'open'
                        ? <button className={`${BTN_SUB} h-8 px-3 text-xs`} disabled={busy} onClick={() => setOpen(r, false)}><Lock className="w-3.5 h-3.5" /> 닫기</button>
                        : <button className={`${BTN_SUB} h-8 px-3 text-xs`} disabled={busy} onClick={() => setOpen(r, true)}><Unlock className="w-3.5 h-3.5" /> 다시 열기</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );

  return (
    <ZoneFrame
      moduleId={ZONE}
      backTo="/admin"
      backLabel="관리자 화면으로"
      onBack={() => goUpTo(navigate, '/admin')}
      width="desk"
      tabs={[{ id: 'new', label: '새로 만들기', icon: LayoutTemplate }, { id: 'list', label: '만든 주소', icon: List }]}
      activeTab={tab}
      onSelectTab={(id) => setTab(id as 'new' | 'list')}
      blocks={loadError ? [{ text: loadError, tone: 'rose' }] : []}
    >
      {tab === 'new' ? (
        <div className="flex flex-col gap-4">
          {!draft && stepTemplate}
          {stepCf}
          {stepProducts}
          {stepSlots}
        </div>
      ) : pageList}

      {work && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[1100] max-w-[calc(100vw-2rem)] px-4 py-3 rounded-2xl bg-slate-900 text-white text-sm shadow-2xl inline-flex items-center gap-2 break-keep">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" /> {work}
        </div>
      )}

      {visits && <VisitsModal row={visits} onClose={closeVisits} />}

      {crop && draft && <CropModal draftId={draft.id} product={crop} onClose={() => setCrop(null)} onSave={saveCrop} />}

      {preview && (
        <div className={MK_MODAL_BACKDROP} onClick={() => setPreview(null)}>
          <div className={`${MK_MODAL} w-full max-w-[1320px] h-[90vh] flex flex-col overflow-hidden`} onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">미리보기 · {draft?.company}</h3>
                <p className="text-xs text-slate-500 break-keep">{preview.version ? '이 모습 그대로 주소가 만들어집니다. 칸 이미지에 배지 · 가격 글자가 남았으면 다시 잘라 주세요.' : `다시 만들 칸이 있습니다(${preview.missing.length}칸).`}</p>
              </div>
              <div className="flex gap-2">
                <button className={BTN_SUB} onClick={() => setPreview(null)}>닫기</button>
                <button className={BTN_MAIN} disabled={!preview.version || busy} onClick={publish}><Link2 className="w-4 h-4" /> 주소 만들기</button>
              </div>
            </div>
            <iframe title="미리보기" sandbox="allow-scripts" srcDoc={preview.html} className="flex-1 w-full bg-white" />
          </div>
        </div>
      )}

      {issued && (
        <div className={MK_MODAL_BACKDROP}>
          <div className={`${MK_MODAL} w-[min(520px,calc(100vw-2rem))] p-6 break-keep`}>
            <div className="w-11 h-11 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center"><Link2 className="w-5 h-5" /></div>
            <h3 className="mt-4 text-lg font-bold text-slate-900">{issued.company} 제안 주소를 만들었습니다</h3>
            <p className="mt-1 text-sm text-slate-500">이 주소는 지금 한 번만 보입니다. 복사해 두세요. 48시간 열리고, 열릴 때마다 알림 문자가 옵니다.</p>
            <div className="mt-4 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 break-all select-all">{issued.url}</div>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button className={BTN_SUB} onClick={() => { setIssued(null); resetDraft(); setTab('list'); }}>만든 주소 보기</button>
              <button className={BTN_MAIN} onClick={() => copy(issued.url)}><Copy className="w-4 h-4" /> 주소 복사</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal state={confirm} onClose={() => setConfirm(null)} />
    </ZoneFrame>
  );
}

