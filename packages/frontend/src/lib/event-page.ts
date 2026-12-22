/**
 * lib/event-page.ts — 행사 페이지 고치기 CT(★ 2026-12-22 C199 구현 4R 뒤 · 설계서 docs/2026-12-21-c199-event-page-studio-design.md §3-3)
 *
 * 행사 페이지 문서를 고치는 규칙(예시 글 확인 · 기간 · 몰 · 주소 · 링크 · 상품 넣기)과 서버 요청을 한 곳에 둔다.
 * 화면(pages/EventPageStudioPage.tsx)은 이 함수를 부르기만 한다 = 화면에 주소 판정 · 확인 목록 · 상품 자르기 · 요청 주소 0.
 * 저장 순서 · 잠금 · 내보낼 판 = lib/edit-session.ts. 받기 · 코드 · 올렸는지 확인은 issue 가 준 판(Ready)으로만 부를 수 있다(꼴로 막음).
 * 주소 판정은 서버 ep-doc.ts(httpsUrlOf · prefixUrlOf)와 같은 답이어야 한다(계약 시험이 같은 값을 두 함수에 넣어 대조).
 */
import { studioFetch, studioPost, STUDIO_REQUEST_TIMEOUT_MS } from './studio-api';
import type { EditIo, Ready } from './edit-session';

// ── 서버 응답 꼴 ──────────────────────────────────────────────────────────
export type Slot = 'head' | 'pin' | 'body' | 'foot';
export const SLOTS: Slot[] = ['head', 'pin', 'body', 'foot'];
export type Link = { kind: 'block'; uid: string } | { kind: 'mall'; url: string } | { kind: 'dm'; dmId: string } | null;
export interface Block { uid: string; t: string; look: string; on: boolean; okTexts: string[]; from: unknown; opt: Record<string, any>; d: Record<string, any> }
export type Mall = { kind: 'linked'; provider: string } | { kind: 'other' } | null;
export interface Doc {
  v: 1; tpl: string; frame: string; mood: string; discount: number | null; periodOk: boolean;
  period: { from: string | null; to: string | null; toTime: string };
  slots: Record<Slot, Block[]>; aiMark: boolean;
  out: { mall: Mall; mallUrl: string | null; prefix: string | null };
  sid: string | null;
}
export interface Pending { uid: string; t: string; name: string; cells: { path: string; value: string }[]; product: boolean; video: boolean; brand: boolean; image: boolean }
export interface Check { key: string; msg: string; uid?: string; pending?: Pending }
export interface Payload {
  id: string; rev: number; title: string; doc: Doc; preview: string; locks: Record<string, { mustOn?: string; noMove?: boolean; videoBlocked?: boolean }>;
  pending: Pending[]; checks: Check[]; malls: { provider: string; label: string }[];
  assets: { images: number; videos: number }; exported: boolean; newPeriod: boolean; price: number;
}
export type Opt = { kind: 'bool'; label: string; def: boolean } | { kind: 'pick'; label: string; values: number[]; def: number };
export interface BlockDef { name: string; slots: Slot[]; looks: Record<string, string>; opts: Record<string, Opt>; link: string }
export interface Tpl { id: string; kind: string; biz: 'beauty' | 'fashion'; name: string; frame: string; moods: string[]; thumb: string }
export interface Catalog {
  templates: Tpl[]; frames: { id: string; name: string; cols: number }[];
  moods: { id: string; name: string; bg: string; acc: string; field: string }[];
  blocks: Record<string, BlockDef>; limits: { items: number }; price: number;
}
export interface Facts { from: string | null; to: string | null; name: string | null; percents: number[] }
export interface PageItem { id: string; tpl: string; title: string; exported_at: string | null; updated_at: string }

// ── 문서 읽기 ─────────────────────────────────────────────────────────────
export const allOf = (doc: Doc) => SLOTS.flatMap((s) => doc.slots[s].map((b) => ({ b, slot: s })));
export const blocksOf = (doc: Doc) => allOf(doc).map((x) => x.b);
export const blockOf = (doc: Doc, uid: string) => blocksOf(doc).find((b) => b.uid === uid);

// ── 주소 ─────────────────────────────────────────────────────────────────
export const EP_URL_MAX = 2000;
/** 문서에 넣을 주소(바꾼 주소 = 저장 답이 와도 칸이 바뀌지 않는다) · 꼴이 틀림 = null */
export function httpsUrl(t: string): string | null {
  try {
    const u = new URL(t.trim());
    if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null;
    const out = u.toString();
    return out.length > EP_URL_MAX ? null : out;
  } catch { return null; }
}
/** 그림 올릴 주소 앞부분 = 뒤에 파일 이름을 이어 붙일 수 있는 https 주소 · 끝 / 뺌 */
export function prefixUrl(t: string): string | null {
  const out = httpsUrl(t);
  return out && !/[?#]/.test(out) ? out.replace(/\/+$/, '') : null;
}
export type AddressKind = 'link' | 'prefix';
export const ADDRESS_BAD: Record<AddressKind, string> = {
  link: 'https:// 로 시작하는 주소를 2,000자 안으로 넣어 주세요(한글은 한 글자를 9자로 셉니다)',
  prefix: 'https:// 로 시작하고 ? 나 # 이 없는 폴더 주소를 넣어 주세요',
};
/** 주소 칸 하나의 답 — 빈 칸 = 비움 · 맞음 = 바꾼 주소 · 틀림 = 문서는 비우고 칸에 알림(알림이 떠 있는데 옛 주소로 나가지 않게) */
export function readAddress(text: string, kind: AddressKind): { url: string; bad: boolean } {
  const t = text.trim();
  if (!t) return { url: '', bad: false };
  const url = kind === 'prefix' ? prefixUrl(t) : httpsUrl(t);
  return { url: url || '', bad: url === null };
}

/** 여러 줄 칸 하나의 글 길이(칸 전체 · 서버 EP_LINES_MAX 와 같은 값) = 칸의 입력 상한이 넘치는 입력만 막는다(이미 적은 글은 자르지 않는다) */
export const EP_LINES_MAX = 2000;
/** 여러 줄 칸 = 한 줄에 하나 · 줄이 넘치면 버리지 않고 마지막 줄에 이어 붙인다 */
export function linesOf(text: string, max: number): string[] {
  const l = text.split('\n');
  return l.length <= max ? l : [...l.slice(0, max - 1), l.slice(max - 1).filter(Boolean).join(' ')];
}

// ── 고치기 ────────────────────────────────────────────────────────────────
/** 이대로 쓸게요 = 그때 화면에 보이던 글만 확인(꼴을 바꿔 새로 드러난 글은 다시 확인 전) */
export function confirmTexts(b: Block, seen: string[]) { b.okTexts = [...new Set([...b.okTexts, ...seen])]; }
/** 기간 칸을 고침 = 사람이 정한 값(읽은 기간 확인도 끝남) */
export function setPeriod(d: Doc, key: 'from' | 'to', value: string) { d.period[key] = value || null; confirmPeriod(d); }
export function confirmPeriod(d: Doc) { d.periodOk = true; }
/** 몰 주소로 가기 = 주소가 비었어도 문서에 남는다(고른 것과 칸이 늘 문서와 같다) */
export const mallLink = (url: string): Link => ({ kind: 'mall', url });
export const mallUrlOf = (l: Link | undefined): string => (l?.kind === 'mall' ? l.url : '');
export const mallKeyOf = (m: Mall): string => (m?.kind === 'linked' ? m.provider : m?.kind === 'other' ? 'other' : '');
/** 몰을 바꾸면 몰 주소 · 그림 주소 앞부분을 비운다(다른 몰 주소가 링크 허용에 남지 않게) */
export function setMall(d: Doc, key: string) {
  d.out = { mall: key === 'other' ? { kind: 'other' } : { kind: 'linked', provider: key }, mallUrl: null, prefix: null };
}
/** 그림 주소 앞부분이 필요한 몰(카페24 연동만 자동) */
export const needsPrefix = (m: Mall) => !!m && !(m.kind === 'linked' && m.provider === 'cafe24');

const realItems = (b: Block): any[] => (b.d.items || []).filter((x: any) => x.src !== 'example');
/** 그 블록에 더 넣을 수 있는 상품 수(예시 상품은 넣을 때 빠지므로 안 셈) */
export const roomFor = (b: Block | undefined, max: number) => (b ? Math.max(0, max - realItems(b).length) : 0);
/** 들어갈 수 있는 만큼만(뒤가 잘림) · 화면은 이 답의 개수로 말한다 */
export const fitProducts = <T,>(b: Block | undefined, items: T[], max: number): T[] => items.slice(0, roomFor(b, max));
/** 상품 넣기 = 예시를 빼고 뒤에 붙임(fitProducts 의 답을 넣는다) */
export function putProducts(b: Block, items: any[]) { b.d.items = [...realItems(b), ...items]; }

// ── 서버 요청 ─────────────────────────────────────────────────────────────
const ROOT = '/api/event-pages';
/** 내 행사 페이지 한 묶음(더 보기 = 이만큼 더) */
export const EP_LIST_STEP = 12;
/** 열린 페이지를 다시 읽을 때 기다리는 시간(이 답을 기다리는 동안 창이 멈춘다) */
const LOAD_WAIT_MS = 20_000;
export const epIo: Pick<EditIo<Doc>, 'load' | 'save' | 'sidOf'> = {
  load: (id) => studioFetch(`${ROOT}/${id}`, {}, LOAD_WAIT_MS),
  save: (id, body) => studioFetch(`${ROOT}/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  sidOf: (doc) => doc?.sid || null,
};
export const epApi = {
  catalog: () => studioFetch(`${ROOT}/catalog`),
  /** 처음부터 n개(이어 붙이지 않고 통째로 받는다 = 겹친 두 요청이 가운데를 비우지 않는다) */
  list: (n: number) => studioFetch(`${ROOT}?n=${n}`),
  readLine: (line: string, biz: string | null) => studioPost(`${ROOT}/read-line`, { line, biz }),
  create: (tpl: string, line?: string) => studioPost(ROOT, { tpl, line }),
  open: (id: string) => studioFetch(`${ROOT}/${id}`),
  newBlock: (t: string, frame: string) => studioFetch(`${ROOT}/blocks/new/${t}?frame=${encodeURIComponent(frame)}`),
  async uploadImage(f: File): Promise<{ url: string | null; error: string }> {
    const fd = new FormData();
    fd.append('images', f);
    const r = await studioFetch(`${ROOT}/upload-image`, { method: 'POST', body: fd });
    const url = r.ok ? r.data?.images?.[0]?.url || null : null;
    return { url, error: url ? '' : r.data?.error || '사진을 올리지 못했어요.' };
  },
  // 아래 셋 = 내보내기 · sent = issue 가 준 것(보내기 직전에 부른다 → 끝난 뒤 받음 상태를 다시 읽는다)
  /** 압축 받기 · 걷은 크레딧 = 서버가 답한 값 */
  async zip(p: Ready<Payload>, sent: () => void): Promise<{ blob: Blob; charged: number } | { blob: null; error: string }> {
    sent();
    try {
      const r = await fetch(`${ROOT}/${p.id}/export`, {
        method: 'POST', signal: AbortSignal.timeout(STUDIO_REQUEST_TIMEOUT_MS), body: JSON.stringify({ rev: p.rev }),
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json' },
      });
      if (!r.ok) return { blob: null, error: (await r.json().catch(() => null))?.error || '파일을 만들지 못했어요.' };
      return { blob: await r.blob(), charged: Number(r.headers.get('X-Event-Page-Charged') || 0) };
    } catch { return { blob: null, error: '파일을 다 받지 못했어요. 다시 받아 주세요.' }; }
  },
  code: (p: Ready<Payload>, sent: () => void) => { sent(); return studioFetch(`${ROOT}/${p.id}/export-html?rev=${p.rev}`); },
  verifyLive: (p: Ready<Payload>, url: string, sent: () => void) => { sent(); return studioPost(`${ROOT}/${p.id}/verify-live`, { rev: p.rev, url }); },
};
