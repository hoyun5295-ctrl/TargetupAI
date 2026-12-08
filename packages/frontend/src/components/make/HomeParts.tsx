/**
 * HomeParts — DM·이메일 첫 화면 공용 부품(★ 2026-09-27 만들기 개편 · 목업 (마) ①③)
 *
 * ★ 2026-09-30 AI 존 대개편: 만들기 카드(MakeHeroCard)는 명령 카드(한 줄 입력 · 다른 방법 칩)로 흡수되어 지웠다(설계서 D8).
 * "다른 방법으로 만들기" 접힘 · 상태 거름 칩 · 찾기 · 정렬 · 카드칩(요약 숫자는 명령 카드로).
 * 카드칩 숫자는 저장값만(열람 수 · 오픈/클릭 = 서버 집계) — 화면이 지어내는 비율 0.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Eye, Mail, Search, Trash2 } from 'lucide-react';
import { CHIP_ACTION_LABEL, CHIP_STATUS_LABEL, type ChipStatus } from '../../utils/make-flow';
import ZoneSegmented from '../zone/ZoneSegmented';
import ZoneSelect from '../zone/ZoneSelect';
import HubModal, { type HubTone } from './hub/HubModal';

const PER = 5;
/** 쪽 번호 줄(7쪽 넘으면 처음 · 끝 · 지금 앞뒤만 · 사이는 …) */
function pageList(cur: number, n: number): Array<number | null> {
  if (n <= 7) return Array.from({ length: n }, (_, i) => i);
  const a = [...new Set([0, n - 1, cur - 1, cur, cur + 1].filter((x) => x >= 0 && x < n))].sort((x, y) => x - y);
  const out: Array<number | null> = [];
  a.forEach((x, i) => { if (i && x - a[i - 1] > 1) out.push(null); out.push(x); });
  return out;
}

/**
 * ★ 1208 C180 만든 DM · 만든 이메일 창(옛 ListHead + 목록 절 → 큰 창 · 다섯 장씩 넘김 · 설계서 §2-4).
 * 거름 · 찾기 · 정렬 = 화면이 거른 목록(rows)을 넘긴다 · 바뀌면 첫 쪽 · ← → 키 · 끝 쪽에 end(이메일 「지난 메일 더 불러오기」).
 */
export function MinePagerModal<F extends string, R>({ open, onClose, tone, title, desc, filters, filter, onFilter, query, onQuery, queryPlaceholder, sort, onSort, sortOptions, rows, rowKey, renderRow, emptyText, footNote, end }: {
  open: boolean; onClose: () => void; tone: HubTone; title: string; desc: string;
  filters: Array<{ key: F; label: string; count: number }>; filter: F; onFilter: (f: F) => void;
  query: string; onQuery: (v: string) => void; queryPlaceholder: string;
  sort: string; onSort: (v: string) => void; sortOptions: Array<{ value: string; label: string }>;
  rows: R[]; rowKey: (r: R) => string; renderRow: (r: R) => ReactNode; emptyText: string; footNote?: string; end?: ReactNode;
}) {
  const [page, setPage] = useState(0);
  const [dir, setDir] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / PER));
  const cur = Math.min(page, pages - 1);
  useEffect(() => { setPage(0); setDir(0); }, [filter, query, sort, open]);
  const go = (p: number) => { if (p < 0 || p >= pages || p === cur) return; setDir(p > cur ? 1 : -1); setPage(p); };
  const from = rows.length ? cur * PER + 1 : 0;
  const to = Math.min(rows.length, cur * PER + PER);
  return (
    <HubModal open={open} onClose={onClose} tone={tone} title={title} desc={desc}
      onKey={(e) => {
        if ((e.target as HTMLElement | null)?.closest?.('input, select, textarea')) return;
        if (e.key === 'ArrowRight') go(cur + 1);
        else if (e.key === 'ArrowLeft') go(cur - 1);
      }}
      toolbar={(
        <>
          <ZoneSegmented ariaLabel={`${title} 거르기`} items={filters.map((f) => ({ id: f.key, label: f.label, count: f.count }))} value={filter} onChange={onFilter} />
          <div className="mh-r">
            <label className="mh-srch"><Search className="w-[15px] h-[15px] shrink-0" /><input value={query} onChange={(e) => onQuery(e.target.value)} placeholder={queryPlaceholder} aria-label={queryPlaceholder} /></label>
            <ZoneSelect ariaLabel="정렬" value={sort} onChange={onSort} options={sortOptions} />
          </div>
        </>
      )}>
      <div className="mh-dbody">
        <div className="mh-pagewin">
          {rows.length === 0 ? <div className="mh-empty">{emptyText}</div> : (
            <div key={cur} className={`mh-pg5${dir < 0 ? ' back' : dir === 0 ? ' still' : ''}`}>
              {rows.slice(cur * PER, cur * PER + PER).map((r) => <div key={rowKey(r)} className="min-w-0 flex">{renderRow(r)}</div>)}
            </div>
          )}
          {end && cur === pages - 1 && <div className="mh-end">{end}</div>}
        </div>
        {rows.length > 0 && (
          <nav className="mh-pager" aria-label="쪽 넘기기">
            <button type="button" aria-label="앞 쪽" disabled={cur === 0} onClick={() => go(cur - 1)}><ChevronLeft className="w-4 h-4" strokeWidth={2.2} /></button>
            {pageList(cur, pages).map((p, i) => (p === null
              ? <span key={`gap${i}`} className="px-1 text-slate-400" aria-hidden="true">…</span>
              : <button key={p} type="button" className={p === cur ? 'on' : ''} aria-current={p === cur ? 'page' : undefined} onClick={() => go(p)}>{p + 1}</button>))}
            <button type="button" aria-label="다음 쪽" disabled={cur >= pages - 1} onClick={() => go(cur + 1)}><ChevronRight className="w-4 h-4" strokeWidth={2.2} /></button>
            <span className="mh-rg">{from}–{to} / {rows.length.toLocaleString()}개</span>
          </nav>
        )}
        {footNote && <div className="mh-footnote">{footNote}</div>}
      </div>
    </HubModal>
  );
}

const actionBtn = (status: ChipStatus) => `h-[34px] min-w-0 flex-1 px-3 rounded-[10px] text-[12.5px] font-bold inline-flex items-center justify-center whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-slate-300 ${status === 'draft' || status === 'scheduled' ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300' : 'bg-slate-900 text-white hover:bg-slate-800'}`;

const STATUS_DOT: Record<ChipStatus, string> = { draft: 'bg-slate-400', scheduled: 'bg-amber-500', sent: 'bg-emerald-500', stopped: 'bg-slate-300', failed: 'bg-rose-500' };
const STATUS_TEXT: Record<ChipStatus, string> = { draft: 'text-slate-700', scheduled: 'text-amber-800', sent: 'text-emerald-700', stopped: 'text-slate-500', failed: 'text-rose-700' };
/** 상태 표지 = 점 + 글자(★ 2026-09-30 AI 존 보정 · 사진 위에서도 읽히게 흰 바탕) */
export function StatusChip({ status, className = '' }: { status: ChipStatus; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 h-6 px-2 rounded-full bg-white/95 border border-slate-200 text-[11.5px] font-semibold ${STATUS_TEXT[status]} ${className}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[status]}`} />{CHIP_STATUS_LABEL[status]}
    </span>
  );
}

/**
 * DM 카드칩(휴대폰 모양 표지) · onDelete = 초안 전용 삭제(★2026-10-03 남지현 접수 · 초안은 상세 창이 안 열려 지울 길이 없었다)
 * ★ 1208 C180 만든 DM 창 카드 꼴(표지 위 상태 · 오른 위 지우기 · 제목 두 줄 · 메타 · 아래 동작 단추 = CHIP_ACTION_LABEL)
 */
export function DmChip({ cover, fallback, status, catalog, title, meta, views, onOpen, onAction, onDelete }: {
  cover: string | null; fallback: ReactNode; status: ChipStatus; catalog?: boolean; title: string; meta: string; views?: number; onOpen: () => void; onAction: () => void; onDelete?: () => void;
}) {
  return (
    <div className="group relative rounded-2xl border border-slate-200 bg-white overflow-hidden w-full flex flex-col transition-[transform,box-shadow] duration-200 hover:-translate-y-[3px] hover:shadow-[0_18px_34px_-20px_rgba(15,23,42,0.45)]">
      <button type="button" onClick={onOpen} className="block w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-300" aria-label={`${title} 열기`}>
        <div className="relative aspect-[9/13] bg-slate-100 overflow-hidden">
          {cover ? <img src={cover} alt="" className="w-full h-full object-cover object-top" loading="lazy" /> : <div className="w-full h-full flex items-center justify-center bg-white">{fallback}</div>}
          <div className="absolute left-2.5 top-2.5 flex gap-1">
            <StatusChip status={status} />
            {catalog && <span className="inline-flex items-center h-6 px-2 rounded-full bg-white/95 border border-slate-200 text-[11.5px] font-semibold text-sky-700">카탈로그</span>}
          </div>
        </div>
        <div className="px-3 pt-3">
          <b className="block text-[14px] font-bold text-slate-900 leading-[1.35] line-clamp-2 min-h-[38px] break-keep">{title}</b>
          <span className="block text-[12px] text-slate-500 mt-1 truncate">{meta}</span>
        </div>
      </button>
      <div className="mt-auto px-3 pt-2.5 pb-3 flex items-center gap-1.5">
        {status !== 'draft' && views !== undefined && <span className="inline-flex items-center gap-1 text-[12px] font-bold text-slate-700 whitespace-nowrap"><Eye className="w-3.5 h-3.5" />열람 {views.toLocaleString()}</span>}
        <button type="button" onClick={onAction} className={actionBtn(status)}>{CHIP_ACTION_LABEL[status]}</button>
      </div>
      {/* 카드 버튼 안에 넣지 않는다(형제 버튼) — 안에 두면 키보드·Enter 가 편집기 열기로 샌다 · 휴대폰 폭은 늘 보인다 */}
      {status === 'draft' && onDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label="초안 삭제"
          title="초안 삭제"
          className="absolute right-2 top-2 h-[30px] w-[30px] inline-flex items-center justify-center rounded-[9px] bg-white/95 text-slate-600 hover:text-rose-600 shadow-sm focus-visible:opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
        >
          <Trash2 className="w-[15px] h-[15px]" />
        </button>
      )}
    </div>
  );
}

/**
 * 이메일 카드칩(표지 + 보낸 사람 · 제목) · onDelete = 초안 전용 삭제(★2026-10-06 남지현 재오픈 · DmChip 과 같은 구조)
 * ★ 1208 C180 만든 이메일 창 카드 꼴(표지 위 상태 · 오른 위 지우기 · 보낸 사람 · 이름 · 제목 두 줄 · 메타 · 아래 동작 단추)
 */
export function EmailChip({ from, subject, cover, status, title, meta, openPct, onOpen, onAction, onDelete }: {
  from: string; subject: string; cover: string | null; status: ChipStatus; title: string; meta: ReactNode; openPct?: number | null; onOpen: () => void; onAction: () => void; onDelete?: () => void;
}) {
  return (
    <div className="group relative rounded-2xl border border-slate-200 bg-white overflow-hidden w-full flex flex-col transition-[transform,box-shadow] duration-200 hover:-translate-y-[3px] hover:shadow-[0_18px_34px_-20px_rgba(15,23,42,0.45)]">
      <button type="button" onClick={onOpen} className="block w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-300" aria-label={`${title} 열기`}>
        <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-blue-50 to-white">
          {cover ? <img src={cover} alt="" className="w-full h-full object-cover" loading="lazy" /> : (
            <div className="absolute inset-0" aria-hidden="true">
              <span className="absolute left-4 h-[9px] w-[60%] rounded-[5px] bg-blue-700/10" style={{ top: '28%' }} />
              <span className="absolute left-4 right-4 h-[9px] rounded-[5px] bg-blue-700/10" style={{ top: '42%' }} />
              <span className="absolute left-4 h-[9px] w-[72%] rounded-[5px] bg-blue-700/10" style={{ top: '56%' }} />
            </div>
          )}
          <StatusChip status={status} className="absolute left-2.5 top-2.5" />
        </div>
        <div className="px-3 pt-2.5">
          <div className="flex items-center gap-1.5 min-w-0 text-[11.5px] text-slate-500">
            <span className="w-[18px] h-[18px] rounded-full bg-slate-900 text-white text-[9.5px] font-bold flex items-center justify-center shrink-0">{(from || 'H').slice(0, 1)}</span>
            <span className="truncate">{from || '보내는 사람'} · {title}</span>
          </div>
          <b className="block text-[14px] font-bold text-slate-900 leading-[1.35] line-clamp-2 min-h-[38px] mt-1.5 break-keep">{subject || '(제목 없음)'}</b>
          <span className="block text-[12px] text-slate-500 mt-1 truncate">{meta}</span>
        </div>
      </button>
      <div className="mt-auto px-3 pt-2.5 pb-3 flex items-center gap-1.5">
        {status === 'sent' && openPct != null && <span className="inline-flex items-center gap-1 text-[12px] font-bold text-slate-700 whitespace-nowrap"><Mail className="w-3.5 h-3.5" />오픈 {openPct.toFixed(1)}%</span>}
        <button type="button" onClick={onAction} className={actionBtn(status)}>{CHIP_ACTION_LABEL[status]}</button>
      </div>
      {/* 카드 버튼 안에 넣지 않는다(형제 버튼) — 안에 두면 키보드·Enter 가 편집기 열기로 샌다 · 휴대폰 폭은 늘 보인다 */}
      {status === 'draft' && onDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label="초안 삭제"
          title="초안 삭제"
          className="absolute right-2 top-2 h-[30px] w-[30px] inline-flex items-center justify-center rounded-[9px] bg-white/95 text-slate-600 hover:text-rose-600 shadow-sm focus-visible:opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
        >
          <Trash2 className="w-[15px] h-[15px]" />
        </button>
      )}
    </div>
  );
}

export function Meter({ label, pct }: { label: ReactNode; pct: number | null }) {
  return (
    <div>
      <div className="text-[12px] font-bold text-slate-900">{label}</div>
      {pct !== null && <div className="h-1.5 rounded-full bg-slate-100 mt-1.5 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400" style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} /></div>}
    </div>
  );
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return '방금';
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400 && d.getDate() === new Date().getDate()) return `오늘 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}
