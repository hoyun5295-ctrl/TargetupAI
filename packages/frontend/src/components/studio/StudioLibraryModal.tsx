/**
 * ★ 1208 C181 이미지 스튜디오 「내 라이브러리」 창(설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md §2-4)
 * 거름(전체 · 만든 그림 · 상품 사진 · 올린 사진) · 서버 찾기(`GET /api/assets?q=` · 0.25초 멈춤 뒤 · 요청 순번 가드) · 저장 공간 ·
 * 카드 = 누르면 페이지 발사대(onPick) · 오른 위 지우기(확인 창 → `DELETE /api/assets/:id`).
 * 쓰는 순서 한 줄(§2-4) = 지우기 보내기 전 순번 올림(나가 있는 찾기 답 버림) · 지우는 동안 찾기 0(마지막 글자만 기억) · 다른 지우기 막음 →
 *   DELETE 답 뜻 판정 한 곳 goneOf = 200 · 404 「그 소재가 이제 서버에 없다」 → 목록 · 사용량에서 한 번 뺌 / 그 밖 = 그대로 + 알림 →
 *   마지막 찾기 글자로 다시 읽음(실패하면 지금 상태 그대로 + 알림) · 서버에 없으면 onChanged(첫 화면 카드 다시 읽기).
 */
import { useEffect, useRef, useState } from 'react';
import { Search, Trash2, X } from 'lucide-react';
import HubModal from '../make/hub/HubModal';
import { bgUrl, libUsageText } from '../make/hub/HubCards';
import { fmtDate } from '../make/HomeParts';
import ConfirmModal, { type ConfirmState } from '../ConfirmModal';
import { useToast } from '../ToastProvider';

export type StudioLibKind = 'made' | 'product' | 'upload';
export const STUDIO_LIB_KIND_LABEL: Record<StudioLibKind, string> = { made: '만든 그림', product: '상품 사진', upload: '올린 사진' };
/** 소재 종류 판정 한 곳(cdp_assets.kind) = generated · variant → 만든 그림 / nukki → 상품 사진 / uploaded · 그 밖 → 올린 사진 */
export function studioLibKindOf(kind?: string | null): StudioLibKind {
  return kind === 'generated' || kind === 'variant' ? 'made' : kind === 'nukki' ? 'product' : 'upload';
}

/** 라이브러리 소재 한 줄(페이지 첫 화면 카드 · 이 창 · 발사대가 같은 꼴) */
export type StudioLibAsset = { id: string; url: string; filename: string | null; bytes: number; channelSpec: string | null; kind: string | null; createdAt: string | null };
/** `/api/assets` 답 한 줄 → 소재(옮겨 담기 한 곳) */
export const studioLibAssetOf = (a: any): StudioLibAsset => ({
  id: String(a.id), url: String(a.url || ''), filename: a.filename ?? null, bytes: Number(a.bytes) || 0,
  channelSpec: a.channel_spec ?? null, kind: a.kind ?? null, createdAt: a.created_at ?? null,
});
export type StudioLibUsage = { usedBytes: number; limitBytes: number };
const nameOf = (a: StudioLibAsset) => (a.filename || '').replace(/\.[^.]+$/, '') || '이름 없는 소재';
/** DELETE 답의 뜻 판정 한 곳 = 그 소재가 이제 서버에 없다(지움 200 · 이미 지워짐 404) */
const goneOf = (status: number, ok: boolean, body: any) => (ok && body?.success !== false) || status === 404;

type Filter = 'all' | StudioLibKind;
type Phase = 'loading' | 'ok' | 'failed' | 'migrating';

export default function StudioLibraryModal({ open, onClose, onPick, onChanged }: {
  open: boolean; onClose: () => void;
  onPick: (a: StudioLibAsset) => void;
  /** 소재가 서버에서 빠졌을 때(첫 화면 카드 다시 읽기) */
  onChanged: () => void;
}) {
  const toast = useToast();
  /** 목록 · 사용량 = 한 상태(서버 값은 둘을 함께 씀 · 지우기는 목록에서 빠질 때만 사용량을 뺌 = 어느 순서로 답이 와도 한 번만 · Codex 코드 1R #2) */
  const [lib, setLib] = useState<{ list: StudioLibAsset[]; usage: StudioLibUsage | null }>({ list: [], usage: null });
  const { list, usage } = lib;
  const [phase, setPhase] = useState<Phase>('loading');
  /** 지금 화면 상태(늦게 끝난 요청도 지금 값을 읽음) · 바꾸는 곳 = show 하나 */
  const phaseRef = useRef<Phase>('loading');
  const show = (p: Phase) => { phaseRef.current = p; setPhase(p); };
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const seq = useRef(0);           // 요청 순번(늦게 온 옛 답 버림)
  const deletingRef = useRef(false);
  const lastQ = useRef('');        // 마지막 찾기 글자(지우는 동안 친 글자도 여기)

  /** 서버 값으로 맞춤 · keep = 지운 뒤 다시 읽기 · 실패 출구 한 곳(503 · 그 밖 실패 같은 길) = 답이 온 때 화면에 목록이 있으면(keep) 그대로 + 알림 ·
   *  없으면(다시 열어 불러오는 중 등) 준비 중(503) · 다시 불러오기 화면(Codex 코드 2R #2 · 3R #1) */
  const load = async (keyword: string, keep = false) => {
    const my = ++seq.current;
    let fail: Phase = 'failed';
    try {
      const r = await fetch(`/api/assets${keyword ? `?q=${encodeURIComponent(keyword)}` : ''}`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
      const d = await r.json().catch(() => null);
      if (my !== seq.current) return;
      if (r.status === 503 && d?.code === 'DB_MIGRATION_PENDING') fail = 'migrating';
      else if (r.ok && d?.success) {
        setLib({ list: Array.isArray(d.assets) ? d.assets.map(studioLibAssetOf) : [], usage: d.usage || null });
        show('ok');
        return;
      }
    } catch { /* 아래 실패 출구 */ }
    if (my !== seq.current) return;
    if (keep && phaseRef.current === 'ok') toast.error('목록을 다시 읽지 못했어요 · 지금 보이는 목록은 그대로예요');
    else { show(fail); setLib((s) => ({ ...s, list: [] })); }
  };

  useEffect(() => {
    if (!open) return;
    setQ(''); setFilter('all'); lastQ.current = '';
    show('loading'); setLib((s) => ({ ...s, list: [] }));
    void load('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 찾기 = 0.25초 멈춤 뒤 · 지우는 동안은 글자만 기억(끝나면 그 글자로 다시 읽음)
  useEffect(() => {
    if (!open) return;
    const k = q.trim();
    if (k === lastQ.current) return;
    const t = window.setTimeout(() => {
      lastQ.current = k;
      if (!deletingRef.current) void load(k);
    }, 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, open]);

  const remove = async (a: StudioLibAsset) => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(a.id);
    seq.current++;   // 나가 있는 찾기 답을 모두 버린다(지우기 전 서버 값 위에서 뺀다)
    let gone = false;
    try {
      const r = await fetch(`/api/assets/${encodeURIComponent(a.id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
      const d = await r.json().catch(() => null);
      gone = goneOf(r.status, r.ok, d);
      if (gone) {
        // 목록에 아직 있을 때만 빼고 그 크기를 사용량에서 뺌(이미 그 소재가 빠진 서버 값이 먼저 왔으면 그대로)
        setLib((s) => (s.list.some((x) => x.id === a.id)
          ? { list: s.list.filter((x) => x.id !== a.id), usage: s.usage ? { ...s.usage, usedBytes: Math.max(0, s.usage.usedBytes - a.bytes) } : s.usage }
          : s));
        if (r.status === 404) toast.info('이미 지워진 소재예요');
      } else {
        toast.error(String(d?.error || '삭제하지 못했어요'));
      }
    } catch {
      toast.error('삭제하지 못했어요 · 연결을 확인해 주세요');
    } finally {
      deletingRef.current = false;
      setDeleting(null);
    }
    await load(lastQ.current, true);
    if (gone) onChanged();
  };

  const askDelete = (a: StudioLibAsset) => setConfirm({
    mode: 'danger', title: '이 소재를 지울까요?', description: `「${nameOf(a)}」를 라이브러리에서 지워요. 지운 소재는 되돌릴 수 없어요.`, confirmLabel: '지우기',
    onConfirm: () => { void remove(a); },
  });

  const count = (f: Filter) => (f === 'all' ? list.length : list.filter((a) => studioLibKindOf(a.kind) === f).length);
  const shown = filter === 'all' ? list : list.filter((a) => studioLibKindOf(a.kind) === filter);
  const filters: Array<[Filter, string]> = [['all', '전체'], ['made', STUDIO_LIB_KIND_LABEL.made], ['product', STUDIO_LIB_KIND_LABEL.product], ['upload', STUDIO_LIB_KIND_LABEL.upload]];

  return (
    <HubModal open={open} onClose={onClose} tone="studio" title="내 라이브러리"
      desc="만든 포스터와 올린 사진이 모여 있어요 · DM · 인앱 · 이메일에서 바로 꺼내 써요"
      toolbar={(
        <>
          <div className="mh-seg" role="group" aria-label="소재 종류">
            {filters.map(([f, label]) => (
              <button key={f} type="button" className={filter === f ? 'on' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {label}<em>{count(f).toLocaleString()}</em>
              </button>
            ))}
          </div>
          <label className="mh-srch r">
            <Search className="w-[15px] h-[15px] shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="파일 이름으로 찾기" aria-label="소재 찾기" />
            {q && <button type="button" className="mh-clr" onClick={() => setQ('')} aria-label="검색어 지우기"><X className="w-3.5 h-3.5" /></button>}
          </label>
          {usage && <span className="mh-usage">{libUsageText(usage)} 사용</span>}
        </>
      )}
      after={<ConfirmModal state={confirm} onClose={() => setConfirm(null)} />}>
      <div className="mh-lbody">
        <div className="mh-grid5">
          {phase === 'loading' ? <div className="mh-gempty">라이브러리를 불러오는 중이에요</div>
            : phase === 'migrating' ? <div className="mh-gempty">이미지 보관함을 준비 중이에요 · 잠시 후 다시 열어 주세요</div>
            : phase === 'failed' ? (
              <div className="mh-gempty">
                라이브러리를 불러오지 못했어요
                <div className="mt-3"><button type="button" className="mh-btn ghost" onClick={() => { show('loading'); void load(lastQ.current); }}>다시 불러오기</button></div>
              </div>
            )
            : shown.length === 0 ? <div className="mh-gempty">{lastQ.current ? '맞는 소재가 없어요 · 다른 말로 찾아보세요' : list.length ? '이 종류 소재가 없어요' : '아직 저장한 소재가 없어요 · 만든 포스터와 올린 사진이 여기에 모여요'}</div>
            : shown.map((a, i) => {
              const name = nameOf(a);
              const meta = [STUDIO_LIB_KIND_LABEL[studioLibKindOf(a.kind)], fmtDate(a.createdAt), `${(a.bytes / 1048576).toFixed(1)}MB`].filter(Boolean).join(' · ');
              return (
                <div key={a.id} className="mh-lc" style={{ animationDelay: `${Math.min(i, 14) * 30}ms` }}>
                  <button type="button" className="mh-open" onClick={() => onPick(a)} aria-label={`${name} 쓰기`}>
                    <div className="mh-im" style={{ backgroundImage: bgUrl(a.url) }} />
                    <div className="mh-tin"><b>{name}</b><span>{meta}</span></div>
                  </button>
                  <button type="button" className="mh-del" disabled={!!deleting} onClick={() => askDelete(a)} aria-label={`${name} 지우기`}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
        </div>
      </div>
    </HubModal>
  );
}
