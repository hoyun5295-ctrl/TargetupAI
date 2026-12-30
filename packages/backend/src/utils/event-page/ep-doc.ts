/**
 * ep-doc.ts — 행사 페이지 문서 CT(★ 2026-12-21 C199 · 설계서 §3-2 · §3-3 · §4-3)
 *
 *   makeEpDoc       = 템플릿 → 새 문서(예시 값 승계 0 · 한 줄에서 읽은 기간 · 행사 이름만)
 *   sanitizeEpDoc   = 화면이 보낸 문서 → 검사한 문서(모르는 키 버림 · 칸 · 꼴 · 선택 · 링크 꼴 · 그림 주소 · 상한 · 잠금 적용)
 *   lockOf          = 잠금(첫 그림 · 유의사항 · 영상 하나)
 *   epExampleLeft   = 「확인 전」 판정 하나(화면 「예시」 표 · 받기 점검 · 출구 가드가 같은 결과를 씀)
 *   epFactsLeft     = 한 줄에서 읽은 기간을 사람이 아직 확인 안 했는가
 * ⛔ 판정 사본 0 — 화면은 서버 답(문서 · 잠금 · 점검)으로만 다시 그린다(§3-3).
 */
import { randomBytes } from 'crypto';
import {
  EP_BLOCKS, EP_BLOCK_TYPES, EP_MOODS, EP_SLOTS, EP_PLAIN_TEXTS, EP_FAKE_BRANDS, EP_CHANGED_TEXTS, EP_EXAMPLE_IMAGES, EP_EXAMPLE_VIDEOS,
  epFrameOf, epTemplateOf, epExampleProductOf,
  type EpBlockType, type EpSlot, type EpFrameId,
} from './ep-catalog';

export type EpLink = { kind: 'mall'; url: string } | { kind: 'block'; uid: string } | { kind: 'dm'; dmId: string };
export type EpImage = { src: 'example'; name: string } | { src: 'own'; url: string } | { src: 'mall'; url: string };
export type EpVideo = { src: 'example'; name: string } | { src: 'cf'; jobId: string };
export type EpProduct =
  | { src: 'example'; id: string }
  | { src: 'mall'; provider: string; code: string; name: string; price: number; sale: number; img: string | null; url: string }
  | { src: 'own'; name: string; price: number; sale: number; img: string | null; url: string };

export type EpFrom = { tpl: string; slot: EpSlot; i: number } | { def: EpBlockType };
export interface EpBlock {
  uid: string; t: EpBlockType; look: string; on: boolean;
  /** 사람이 「이대로 쓸게요」로 확인한 템플릿 글(다른 칸과 같은 문서 값 · 화면이 그때 보인 글을 더해 보냄 = 되돌리기 · 저장 순서와 무관) · 서버는 이 블록 원본에 있는 글만 받는다 */
  okTexts: string[];
  /** 예시 원본(서버가 붙이고 화면은 못 바꿈) */
  from: EpFrom;
  opt: Record<string, unknown>;
  d: Record<string, any>;
}
export interface EpOut { mall: { kind: 'linked'; provider: string } | { kind: 'other' } | null; mallUrl: string | null; prefix: string | null }
export interface EpDoc {
  v: 1; tpl: string; frame: EpFrameId; mood: string;
  /** 사람이 넣은 값만 · null = 아직 안 정함 · 0 = 할인 없음 */
  discount: number | null;
  /** 한 줄에서 읽은 기간을 사람이 확인함(맞아요 · 기간 칸 고침 = 화면이 true 로 보냄 · 되돌리면 false) · 읽은 기간이 있을 때만 false 로 시작 */
  periodOk: boolean;
  period: { from: string | null; to: string | null; toTime: string };
  slots: Record<EpSlot, EpBlock[]>;
  aiMark: boolean;
  out: EpOut;
  /** 마지막 저장의 표(화면이 보낸 값 · 응답을 못 받은 저장이 들어갔는지 화면이 가린다) */
  sid: string | null;
}

export class EpDocError extends Error {
  status = 400;
  userMessage: string;
  constructor(msg: string) { super(msg); this.userMessage = msg; }
}

const MAX_BLOCKS = 40;
const MAX_DOC_BYTES = 200 * 1024;
/** 상품 · 순위 블록 하나에 담는 상품 수(화면은 원장 답 limits.items 로 받아 씀) */
export const EP_ITEMS_MAX = 20;
/** 주소 길이 상한 = 바꾼 주소(%인코딩 · 한글 한 글자 9자)로 잰다 · 화면 판정과 같은 값(계약 시험이 대조) */
export const EP_URL_MAX = 2000;
/** 여러 줄 칸 하나의 글 길이(칸 전체 · 화면 칸의 입력 상한과 같은 값 · 계약 시험이 대조) = 한 줄이 이만큼까지 길 수 있다 */
export const EP_LINES_MAX = 2000;
const LIM = { title: 60, text: 300, name: 80, url: EP_URL_MAX } as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UID_RE = /^[a-z0-9]{6,16}$/;
const SID_RE = /^[a-z0-9]{8,32}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PH_RE = /\{(discount|period|to)\}/g;

export const newEpUid = () => randomBytes(5).toString('hex');
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const int0 = (v: unknown) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 0 ? n : 0; };

/** 달력에 있는 날짜 · 연도를 치는 중인 값(0002-12-31)도 그대로 둔다(비우면 치던 날짜가 화면에서 지워진다 · 네 자리 연도는 받기 전 점검이 본다) */
export function validDate(s: unknown): string | null {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);                    // Date.UTC 는 연도 0 ~ 99 를 1900년대로 읽는다
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? s : null;
}

/** https 주소 꼴(호스트 판정은 epLinkOf 가 받기 때 한다) */
export function httpsUrlOf(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v.trim());
    if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null;
    const out = u.toString();
    return out.length > LIM.url ? null : out;   // 저장하는 값으로 잰다(한 번 받은 주소가 다음 저장에서 버려지지 않게)
  } catch { return null; }
}

/** 그림 올릴 주소 앞부분 = https 주소 + 뒤에 파일 이름을 이어 붙일 수 있는 꼴(? · # 가 있으면 그림 주소가 깨진다) · 끝 / 뺌 */
export function prefixUrlOf(v: unknown): string | null {
  const out = httpsUrlOf(v);
  return out && !/[?#]/.test(out) ? out.replace(/\/+$/, '') : null;
}

/** 이 회사 사진 폴더 주소만(§3-2) */
export function ownImageUrlOf(v: unknown, companyId: string): string | null {
  if (typeof v !== 'string') return null;
  const m = /^\/api\/dm\/v\/images\/([0-9a-f-]{36})\/([0-9a-f-]{36}\.(?:jpg|jpeg|png|webp))$/i.exec(v);
  return m && m[1].toLowerCase() === companyId.toLowerCase() ? v : null;
}

function linkOf(v: any): EpLink | null {
  if (!v || typeof v !== 'object') return null;
  // 몰 주소로 가기를 골랐지만 주소가 아직 비었거나 틀림 = 빈 주소로 남긴다(고른 것이 문서에 있어야 되돌리기 · 저장 답과 화면이 갈리지 않는다 · 점검이 막음)
  if (v.kind === 'mall') return { kind: 'mall', url: httpsUrlOf(v.url) || '' };
  if (v.kind === 'block' && typeof v.uid === 'string' && UID_RE.test(v.uid)) return { kind: 'block', uid: v.uid };
  if (v.kind === 'dm' && typeof v.dmId === 'string' && UUID_RE.test(v.dmId)) return { kind: 'dm', dmId: v.dmId.toLowerCase() };
  return null;
}

function imageOf(v: any, companyId: string): EpImage | null {
  if (!v || typeof v !== 'object') return null;
  if (v.src === 'example' && EP_EXAMPLE_IMAGES.includes(v.name)) return { src: 'example', name: v.name };
  if (v.src === 'own') { const url = ownImageUrlOf(v.url, companyId); return url ? { src: 'own', url } : null; }
  if (v.src === 'mall') { const url = httpsUrlOf(v.url); return url ? { src: 'mall', url } : null; }
  return null;
}

function videoOf(v: any): EpVideo | null {
  if (!v || typeof v !== 'object') return null;
  if (v.src === 'example' && EP_EXAMPLE_VIDEOS.includes(v.name)) return { src: 'example', name: v.name };
  if (v.src === 'cf' && typeof v.jobId === 'string' && UUID_RE.test(v.jobId)) return { src: 'cf', jobId: v.jobId.toLowerCase() };
  return null;
}

function productOf(v: any, companyId: string): EpProduct | null {
  if (!v || typeof v !== 'object') return null;
  if (v.src === 'example') return epExampleProductOf(v.id) ? { src: 'example', id: v.id } : null;
  if (v.src !== 'mall' && v.src !== 'own') return null;
  const name = str(v.name, LIM.name).trim();
  if (!name) return null;
  const price = int0(v.price);
  // 판매가 = 넣은 값 그대로(0원 포함) · 칸이 비었을 때만 정가
  const sale = Math.min(v.sale === undefined || v.sale === null || v.sale === '' ? price : int0(v.sale), price);
  const url = httpsUrlOf(v.url) || '';
  if (v.src === 'mall') {
    return { src: 'mall', provider: str(v.provider, 60), code: str(v.code, 80), name, price, sale, img: httpsUrlOf(v.img), url };
  }
  return { src: 'own', name, price, sale, img: ownImageUrlOf(v.img, companyId), url };
}

/** 블록 d 검사 — 블록마다 받는 칸만(§3-2) */
function cleanD(t: EpBlockType, d: any, companyId: string): Record<string, any> {
  const o = d && typeof d === 'object' ? d : {};
  const T = (k: string) => str(o[k], LIM.title);
  const X = (k: string) => str(o[k], LIM.text);
  const lines = (k: string, max = 6) => (Array.isArray(o[k]) ? o[k].slice(0, max).map((x: unknown) => str(x, EP_LINES_MAX)) : []);
  const items = <R>(map: (x: any) => R | null): R[] => (Array.isArray(o.items) ? o.items.slice(0, EP_ITEMS_MAX).map(map).filter((x: R | null): x is R => x !== null) : []);
  switch (t) {
    case 'notice': return { text: X('text') };
    case 'hero': return {
      kicker: T('kicker'), big: T('big'), sub: X('sub'), btn: T('btn'), link: linkOf(o.link),
      img: imageOf(o.img, companyId), video: videoOf(o.video), lines: lines('lines', 4),
      tone: o.tone === 'light' ? 'light' : 'dark', pos: o.pos === 'top' ? 'top' : 'left',
      focus: typeof o.focus === 'string' && /^\d{1,3}% \d{1,3}%$/.test(o.focus) ? o.focus : '50% 50%',
    };
    case 'countdown': return { title: T('title') };
    case 'coupon': return { title: T('title'), link: linkOf(o.link), items: items((x) => (x && typeof x === 'object' ? { amt: str(x.amt, LIM.title), cond: str(x.cond, LIM.text) } : null)).slice(0, 4) };
    case 'products':
    case 'rank': return { title: T('title'), ...(t === 'products' ? { badge: str(o.badge, 12) } : {}), items: items((x) => productOf(x, companyId)) };
    case 'editorial': return { title: T('title'), items: items((x) => (x && typeof x === 'object' ? { img: imageOf(x.img, companyId), t: str(x.t, LIM.title), s: str(x.s, LIM.text) } : null)).slice(0, 4) };
    case 'benefit': return { title: T('title'), items: items((x) => (x && typeof x === 'object' ? { img: imageOf(x.img, companyId), big: str(x.big, LIM.title), t: str(x.t, LIM.title), s: str(x.s, LIM.text) } : null)).slice(0, 4) };
    case 'video': return { video: videoOf(o.video), lines: lines('lines', 4) };
    case 'photo': return { img: imageOf(o.img, companyId), cap: X('cap') };
    case 'other': return { title: T('title'), items: items((x) => (x && typeof x === 'object' ? { t: str(x.t, LIM.title), s: str(x.s, LIM.text), link: linkOf(x.link) } : null)).slice(0, 4) };
    case 'join': return { t: T('t'), s: X('s'), btn: T('btn'), link: linkOf(o.link) };
    case 'consent': return { text: X('text'), btn: T('btn'), link: linkOf(o.link) };
    case 'cta': return { btn: T('btn'), link: linkOf(o.link) };
    case 'notes': return { items: lines('items', 12) };
  }
}

function cleanOpt(t: EpBlockType, raw: any, frameCols: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, def] of Object.entries(EP_BLOCKS[t].opts)) {
    const v = raw && typeof raw === 'object' ? raw[k] : undefined;
    if (def.kind === 'bool') out[k] = typeof v === 'boolean' ? v : def.def;
    else {
      const n = Number(v);
      let pick = def.values.includes(n) ? n : def.def;
      if (k === 'cols') pick = Math.min(pick, frameCols);
      out[k] = pick;
    }
  }
  return out;
}

/** 블록 예시 원본의 d(템플릿 블록 · 또는 원장 기본값) */
export function originDOf(from: EpFrom): Record<string, any> | null {
  if ('def' in from) return EP_BLOCKS[from.def]?.defaults.d || null;
  const tpl = epTemplateOf(from.tpl);
  return tpl?.blocks[from.slot]?.[from.i]?.d || null;
}

/**
 * 블록의 예시 원본 = 문서가 들고 다니는 값 · 같은 종류의 진짜 템플릿 블록일 때만 받고 아니면 원장 기본값.
 * 이전 저장본에서 찾지 않는다(모양을 바꿔 빠졌다가 되돌아온 블록이 원본을 잃으면 확인 전 글이 점검을 지나친다).
 */
function fromOf(v: any, t: EpBlockType): EpFrom {
  const ok = v && typeof v.tpl === 'string' && EP_SLOTS.includes(v.slot) && Number.isInteger(v.i) && epTemplateOf(v.tpl)?.blocks[v.slot as EpSlot]?.[v.i]?.t === t;
  return ok ? { tpl: v.tpl, slot: v.slot, i: v.i } : { def: t };
}

function blockOf(t: EpBlockType, look: string, d: Record<string, any>, opt: Record<string, unknown>, from: EpFrom, frameCols: number, companyId: string): EpBlock {
  const def = EP_BLOCKS[t];
  return {
    uid: newEpUid(), t, look: def.looks[look] ? look : def.defaults.look, on: true, okTexts: [], from,
    opt: cleanOpt(t, opt, frameCols), d: cleanD(t, clone(d), companyId),
  };
}

/** 한 줄에서 읽은 값(§6-1 · ep-ai parseEpLineFacts 결과의 문서 쪽 몫) */
export interface EpLineFacts { from: string | null; to: string | null; name: string | null }

/** 템플릿 → 새 문서 · 예시 기간 · 할인 승계 0 · out = 그 사람의 지난 받은 페이지 값(같은 몰일 때 화면이 씀) */
export function makeEpDoc(tplId: string, opts: { companyId: string; mood?: string; facts?: EpLineFacts | null; out?: EpOut | null }): EpDoc {
  const tpl = epTemplateOf(tplId);
  if (!tpl) throw new EpDocError('템플릿을 찾을 수 없어요.');
  const frame = epFrameOf(tpl.frame);
  const slots = { head: [], pin: [], body: [], foot: [] } as Record<EpSlot, EpBlock[]>;
  for (const slot of EP_SLOTS) {
    tpl.blocks[slot].forEach((b, i) => slots[slot].push(blockOf(b.t, b.look, b.d, b.opt || {}, { tpl: tpl.id, slot, i }, frame.cols, opts.companyId)));
  }
  const f = opts.facts || null;
  if (f?.name) { const hero = slots.head.find((b) => b.t === 'hero'); if (hero) hero.d.kicker = f.name.slice(0, LIM.title); }
  const read = !!(f && (f.from || f.to));
  const doc: EpDoc = {
    v: 1, tpl: tpl.id, frame: tpl.frame, mood: opts.mood && tpl.moods.includes(opts.mood) ? opts.mood : tpl.moods[0],
    discount: null, periodOk: !read,
    period: { from: f?.from || null, to: f?.to || null, toTime: '23:59' },
    slots, aiMark: true,
    out: opts.out ? clone(opts.out) : { mall: null, mallUrl: null, prefix: null },
    sid: null,
  };
  return applyLocks(doc);
}

/** 블록 하나 더하기(원장 기본값 · 확인 전 원본 = 원장 기본값) */
export function newEpBlock(t: EpBlockType, frame: EpFrameId, companyId: string): EpBlock {
  const def = EP_BLOCKS[t];
  return blockOf(t, def.defaults.look, def.defaults.d, {}, { def: t }, epFrameOf(frame).cols, companyId);
}

const SLOT_OK = (t: EpBlockType, slot: EpSlot) => EP_BLOCKS[t].slots.includes(slot);

/**
 * 화면이 보낸 문서 → 검사한 문서. 답은 보낸 문서만으로 정해진다(이전 저장본과 대조하지 않음 = 저장 순서에 따라 답이 갈리지 않게).
 * prev = 저장된 문서(템플릿은 못 바꿈 · 분위기 · 기간 확인 칸이 아예 없을 때의 값).
 * 받는 것: 모양 · 분위기 · 할인 · 기간 · 블록 순서 · 켬 · 꼴 · 작은 선택 · 글 · 링크 · 그림 · 상품 · from(진짜 템플릿 블록만 = fromOf) · okTexts(확인한 글 · 이 블록 원본에 있는 글만) · periodOk(맞아요) · out(몰 바꿈 때 주소 비움 = 화면 CT setMall · 되돌리면 그때 짝 그대로) · aiMark.
 * 서버가 정하는 것: 잠금 결과 · sid.
 */
export function sanitizeEpDoc(raw: any, ctx: { companyId: string; prev: EpDoc | null; sid?: string | null }): EpDoc {
  if (!raw || typeof raw !== 'object') throw new EpDocError('문서를 읽지 못했어요.');
  if (Buffer.byteLength(JSON.stringify(raw)) > MAX_DOC_BYTES) throw new EpDocError('페이지가 너무 커요. 블록이나 글을 줄여 주세요.');
  const prev = ctx.prev;
  const tpl = prev?.tpl || (epTemplateOf(raw.tpl)?.id ?? null);
  if (!tpl) throw new EpDocError('템플릿을 찾을 수 없어요.');
  const frame = epFrameOf(String(raw.frame)).id;
  const cols = epFrameOf(frame).cols;
  const mood = EP_MOODS[raw.mood] ? raw.mood : (prev?.mood || 'minimal');
  const dn = raw.discount === null || raw.discount === undefined || raw.discount === '' ? null : Math.floor(Number(raw.discount));
  const discount = dn === null || !Number.isFinite(dn) ? null : dn === 0 ? 0 : dn >= 1 && dn <= 90 ? dn : null;
  const p = raw.period && typeof raw.period === 'object' ? raw.period : {};
  const period = { from: validDate(p.from), to: validDate(p.to), toTime: TIME_RE.test(String(p.toTime)) ? String(p.toTime) : '23:59' };

  const slots = { head: [], pin: [], body: [], foot: [] } as Record<EpSlot, EpBlock[]>;
  const seen = new Set<string>();
  let count = 0;
  for (const s of EP_SLOTS) {
    const arr = raw.slots && Array.isArray(raw.slots[s]) ? raw.slots[s] : [];
    for (const rb of arr) {
      if (!rb || typeof rb !== 'object' || !EP_BLOCK_TYPES.includes(rb.t)) continue;   // 모르는 블록 버림
      const t = rb.t as EpBlockType;
      const uid = typeof rb.uid === 'string' && UID_RE.test(rb.uid) && !seen.has(rb.uid) ? rb.uid : newEpUid();
      seen.add(uid);
      // 모양이 두 단이 아니면 고정 칸 블록은 본문 맨 앞으로(고정 사진 자체는 빠짐 · §3-3)
      let slot: EpSlot = s;
      if (s === 'pin' && frame !== 'split') { if (t === 'photo') continue; slot = 'body'; }
      if (!SLOT_OK(t, slot)) throw new EpDocError(`「${EP_BLOCKS[t].name}」 블록은 그 자리에 둘 수 없어요.`);
      if (++count > MAX_BLOCKS) throw new EpDocError(`블록은 ${MAX_BLOCKS}개까지 둘 수 있어요.`);
      const from = fromOf(rb.from, t);
      const def = EP_BLOCKS[t];
      const originTexts = originTextsOf(from);
      const b: EpBlock = {
        uid, t, look: def.looks[rb.look] ? rb.look : def.defaults.look, on: rb.on !== false, from,
        okTexts: Array.isArray(rb.okTexts) ? [...originTexts].filter((v) => rb.okTexts.includes(v)) : [],
        opt: cleanOpt(t, rb.opt, cols), d: cleanD(t, rb.d, ctx.companyId),
      };
      if (s === 'pin' && slot === 'body') slots.body.unshift(b); else slots[slot].push(b);
    }
  }
  if (slots.head.filter((b) => b.t === 'hero').length !== 1) throw new EpDocError('첫 그림은 꼭 하나 있어야 해요.');
  // 블록 링크는 그 문서에 있는 uid 만
  const uids = new Set(EP_SLOTS.flatMap((s) => slots[s].map((b) => b.uid)));
  for (const s of EP_SLOTS) for (const b of slots[s]) if (b.d.link?.kind === 'block' && !uids.has(b.d.link.uid)) b.d.link = null;

  // 기간 확인 = 사람이 「맞아요」를 눌렀거나 기간 칸을 고침(화면이 true 로 보냄 · §2-3) · 되돌리면 다시 확인 전
  const periodOk = typeof raw.periodOk === 'boolean' ? raw.periodOk : prev ? prev.periodOk : true;

  const o = raw.out && typeof raw.out === 'object' ? raw.out : {};
  const mall = o.mall?.kind === 'linked' && typeof o.mall.provider === 'string' && /^[a-z0-9:._-]{2,80}$/i.test(o.mall.provider)
    ? { kind: 'linked' as const, provider: o.mall.provider }
    : o.mall?.kind === 'other' ? { kind: 'other' as const } : null;
  const doc: EpDoc = {
    v: 1, tpl, frame, mood, discount, periodOk, period, slots, aiMark: raw.aiMark !== false,
    out: { mall, mallUrl: httpsUrlOf(o.mallUrl), prefix: prefixUrlOf(o.prefix) },
    sid: typeof ctx.sid === 'string' && SID_RE.test(ctx.sid) ? ctx.sid : null,
  };
  return applyLocks(doc);
}

// ── 잠금(§3-3) ────────────────────────────────────────────────────────────

export interface EpLock { mustOn?: string; noMove?: boolean; videoBlocked?: boolean }

const isVideoOn = (b: EpBlock) => b.on && (b.t === 'video' || (b.t === 'hero' && b.look === 'video'));
const needsNotes = (b: EpBlock) => b.on && (['coupon', 'countdown', 'benefit', 'rank'].includes(b.t)
  || (b.t === 'products' && (b.d.items || []).some((p: EpProduct) => {
    const x = p.src === 'example' ? epExampleProductOf(p.id) : p;
    return !!x && x.sale < x.price;
  })));

export function lockOf(doc: EpDoc): Record<string, EpLock> {
  const out: Record<string, EpLock> = {};
  const all = EP_SLOTS.flatMap((s) => doc.slots[s]);
  const reason = all.find(needsNotes);
  const firstVideo = all.find(isVideoOn);
  for (const b of all) {
    const l: EpLock = {};
    if (b.t === 'hero') { l.mustOn = '첫 그림은 꼭 있어야 해요.'; l.noMove = true; }
    if (b.t === 'notes' && reason) l.mustOn = `「${EP_BLOCKS[reason.t].name}」이(가) 있어 유의사항은 꼭 있어야 해요. 기간이 여기에 자동으로 들어가요.`;
    if (firstVideo && firstVideo.uid !== b.uid && (b.t === 'video' || b.t === 'hero')) l.videoBlocked = true;
    if (Object.keys(l).length) out[b.uid] = l;
  }
  return out;
}

/** 잠금을 문서에 적용 — 첫 그림 켬 · 필요한 유의사항 켬(없으면 더함) · 유의사항 맨 끝 · 영상 하나 */
function applyLocks(doc: EpDoc): EpDoc {
  for (const b of doc.slots.head) if (b.t === 'hero') b.on = true;
  const all = () => EP_SLOTS.flatMap((s) => doc.slots[s]);
  let seenVideo = false;
  for (const b of all()) {
    if (!isVideoOn(b)) continue;
    if (seenVideo) { if (b.t === 'video') b.on = false; else b.look = 'bignum'; } else seenVideo = true;
  }
  const notes = doc.slots.foot.filter((b) => b.t === 'notes');
  doc.slots.foot = [...doc.slots.foot.filter((b) => b.t !== 'notes'), ...notes];
  if (all().some(needsNotes)) {
    if (!doc.slots.foot.some((b) => b.t === 'notes')) doc.slots.foot.push(newEpBlock('notes', doc.frame, ''));
    for (const b of doc.slots.foot) if (b.t === 'notes') b.on = true;
  }
  return doc;
}

// ── 「확인 전」 판정(§3-2) ────────────────────────────────────────────────

/** 자리표시자 칸 = 자리표시자를 뺀 나머지가 「최대」 · 「%」 · 「까지」 · 「~」 · 「·」 · 공백뿐 */
export function isPlaceholderCell(s: string): boolean {
  if (!/\{(discount|period|to)\}/.test(s)) return false;
  return s.replace(PH_RE, '').replace(/최대|까지|%|~|·|\s/g, '') === '';
}

/** d 안의 글 칸(경로 · 값) — 링크 · 그림 · 영상 · 상품 객체와 꼴 키는 글 칸이 아님 */
export function epTextCells(d: unknown, prefix = ''): Array<{ path: string; value: string }> {
  const out: Array<{ path: string; value: string }> = [];
  const walk = (v: unknown, p: string) => {
    if (typeof v === 'string') { out.push({ path: p, value: v }); return; }
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, p ? `${p}.${i}` : String(i))); return; }
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if ('src' in o || 'kind' in o) return;
      for (const [k, x] of Object.entries(o)) if (!['tone', 'pos', 'focus'].includes(k)) walk(x, p ? `${p}.${k}` : k);
    }
  };
  walk(d, prefix);
  return out;
}

/** 그 꼴에서 실제로 그려지는 d(판정 · 렌더가 같은 투영) */
export function renderedDOf(b: EpBlock): Record<string, any> {
  const d = b.d;
  if (b.t === 'hero') {
    if (b.look === 'video') return { kicker: d.kicker, lines: d.lines, btn: d.btn, link: d.link, video: d.video };
    if (b.look === 'bignum') return { kicker: d.kicker, big: d.big, sub: d.sub, btn: d.btn, link: d.link };
    return { kicker: d.kicker, big: d.big, sub: d.sub, btn: d.btn, link: d.link, img: d.img };
  }
  if (b.t === 'coupon' && b.look === 'one') return { ...d, items: (d.items || []).slice(0, 1) };
  if (b.t === 'rank') return { ...d, items: (d.items || []).slice(0, Number(b.opt.count) || 5) };
  if (b.t === 'benefit' && b.look === 'three') return { ...d, items: (d.items || []).map((x: any) => ({ big: x.big, t: x.t, s: x.s })) };
  if (b.t === 'benefit' && b.look === 'alt') return { ...d, items: (d.items || []).map((x: any) => ({ img: x.img, t: x.t, s: x.s })) };
  return d;
}

/** 렌더되는 블록(켜짐 · 두 단이 아니면 고정 칸 제외) */
export function renderedBlocks(doc: EpDoc): EpBlock[] {
  return EP_SLOTS.filter((s) => s !== 'pin' || doc.frame === 'split').flatMap((s) => doc.slots[s].filter((b) => b.on));
}

export interface EpPending { uid: string; t: EpBlockType; name: string; cells: Array<{ path: string; value: string }>; product: boolean; video: boolean; brand: boolean; image: boolean }

/** 그 블록 원본(템플릿 · 원장 기본값)의 글 + ★ C224 예시 브랜드를 바꾸며 달라진 글(앞 초안 · 새 초안이 어느 판에서도 확인 전으로 읽히게) */
const originTextsOf = (from: EpFrom): Set<string> => new Set([...epTextCells(originDOf(from) || {}).map((c) => c.value), ...EP_CHANGED_TEXTS]);

/**
 * 그 블록의 확인 전 템플릿 글 = 지금 꼴에서 그려지는 글 칸 중 원본 블록 어느 칸의 글과 같은 값(자리 대조 아님 · 빼기 · 순서 바꾸기 무관)
 * · 사람이 이대로 쓸게요로 확인한 글(okTexts) 제외 · 일반 글 · 자리표시자 칸 제외.
 */
function pendingCellsOf(b: EpBlock): Array<{ path: string; value: string }> {
  const originTexts = originTextsOf(b.from);
  const ok = new Set(b.okTexts || []);
  return epTextCells(renderedDOf(b)).filter(({ value }) => !!value.trim() && !EP_PLAIN_TEXTS.has(value.trim()) && !isPlaceholderCell(value) && originTexts.has(value) && !ok.has(value));
}

export function epExampleLeft(doc: EpDoc): EpPending[] {
  const out: EpPending[] = [];
  for (const b of renderedBlocks(doc)) {
    const view = renderedDOf(b);
    const cells = pendingCellsOf(b);
    const product = (view.items || []).some((p: any) => p && p.src === 'example' && typeof p.id === 'string');
    const video = view.video?.src === 'example';
    const image = [view.img, ...(view.items || []).map((x: any) => x?.img)].some((x: any) => x?.src === 'example');
    // 가상 브랜드 = 글 칸 + 직접 넣은 상품 이름(몰 상품 이름 = 몰 값이라 보지 않음)
    const names = [...epTextCells(view).map((c) => c.value), ...(view.items || []).filter((p: any) => p?.src === 'own').map((p: any) => String(p.name || ''))];
    const brand = names.some((value) => EP_FAKE_BRANDS.some((n) => value.includes(n)));
    if (cells.length || product || video || brand) out.push({ uid: b.uid, t: b.t, name: EP_BLOCKS[b.t].name, cells, product, video, brand, image });
  }
  return out;
}

/** 한 줄에서 읽은 기간을 사람이 아직 확인 안 했는가(§4-3 facts) */
export const epFactsLeft = (doc: EpDoc): boolean => !doc.periodOk;

/** 행사 하나 = 시작 날짜 ~ 끝 날짜(끝나는 시각은 보지 않는다) — 받기 차감 단위(Harold 1222 · 같은 기간 다시 받기 무료 · 기간이 바뀌면 새 행사) */
export const epPeriodKey = (doc: Pick<EpDoc, 'period'>): string => `${doc.period.from || ''}~${doc.period.to || ''}`;

/** 렌더되는 글 칸 어디든 {discount} 가 있는가(§4-3 discount) */
export function epUsesDiscount(doc: EpDoc): boolean {
  return renderedBlocks(doc).some((b) => epTextCells(renderedDOf(b)).some(({ value }) => value.includes('{discount}')));
}
