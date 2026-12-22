/**
 * ep-export.ts — 행사 페이지 받기(출구) CT(★ 2026-12-21 C199 · 설계서 §4)
 *
 *   epLinkOf        = 링크 판정 하나(문서 검사 · 렌더 · 점검 · 출구 가드가 같은 결과)
 *   epMallTargetOf  = 이 페이지의 몰(그 사람이 다룰 수 있는 연동 몰 · 그 밖의 몰) → 자산 규칙 · 몰 호스트 목록
 *   epExportChecks  = 받기 전 점검(화면 빨간 줄과 서버 거절이 같은 목록 · §4-3)
 *   epGuard         = 출구 가드(받는 HTML 이 불러오는 것 · 이동 링크 · 금지 꼴)
 *   buildStoredZip  = 저장만(무압축) ZIP · 새 의존성 0
 * 불변식(§4-1): 받는 HTML 이 불러오는 것 = 압축 안 파일 · 몰 경로 · https 몰 상품 그림뿐 · 이동 링크 = 블록 앵커 · 몰 주소 · 내 발행 DM 뿐.
 */
import zlib from 'zlib';
import { mallPlatformOrigins } from '../mall-origins';
import { EP_BLOCKS } from './ep-catalog';
import {
  renderedBlocks, renderedDOf, epExampleLeft, epFactsLeft, epUsesDiscount,
  type EpDoc, type EpLink, type EpBlock, type EpProduct, type EpPending,
} from './ep-doc';

// ── 링크 ─────────────────────────────────────────────────────────────────

/** 호스트 비교 꼴 — 소문자 · 앞 www. 뗌(www 붙음 · 뗌을 같게) */
export const epHostKey = (h: string) => String(h || '').trim().toLowerCase().replace(/^www\./, '');
const hostOfUrl = (u: string | null | undefined): string | null => { try { return u ? epHostKey(new URL(u).hostname) : null; } catch { return null; } };

export interface EpLinkCtx {
  doc: EpDoc;
  /** 받기 점검 = 그 페이지 몰 호스트 목록 · 편집 중 = null(꼴만) */
  hosts: Set<string> | null;
  /** 이 회사 · 이 사람이 쓸 수 있는 발행 DM → 주소(못 쓰면 목록에 없음) */
  dm: Map<string, string>;
}
export type EpLinkResult = { ok: true; href: string } | { ok: false; why: string };

export function epLinkOf(link: EpLink | null | undefined, ctx: EpLinkCtx): EpLinkResult {
  if (!link || (link.kind === 'mall' && !link.url)) return { ok: false, why: '주소가 비어 있어요.' };
  if (link.kind === 'block') {
    const hit = renderedBlocks(ctx.doc).some((b) => b.uid === link.uid);
    return hit ? { ok: true, href: `#tu-evp-b-${link.uid}` } : { ok: false, why: '링크가 가리키는 블록이 없어요.' };
  }
  if (link.kind === 'dm') {
    const href = ctx.dm.get(link.dmId);
    return href ? { ok: true, href } : { ok: false, why: '이어질 이벤트를 다시 골라 주세요.' };
  }
  let u: URL;
  try { u = new URL(link.url); } catch { return { ok: false, why: '주소 꼴이 맞지 않아요.' }; }
  if (u.protocol !== 'https:' || u.username || u.password) return { ok: false, why: 'https 로 시작하는 몰 주소만 쓸 수 있어요.' };
  if (ctx.hosts && !ctx.hosts.has(epHostKey(u.hostname))) return { ok: false, why: `몰 밖 주소예요(${u.hostname}). 이 몰 주소를 넣어 주세요.` };
  return { ok: true, href: u.toString() };
}

/** 블록마다 사람이 넣어야 하는 링크(§3-1 링크 열) — 점검이 하나씩 판정 */
export function epRequiredLinks(b: EpBlock): Array<{ link: EpLink | null; label: string }> {
  const d = renderedDOf(b);
  const need = EP_BLOCKS[b.t].link;
  if (need === 'hero') return d.btn ? [{ link: d.link, label: `첫 그림 단추 「${d.btn}」` }] : [];
  if (need === 'mall-required') return [{ link: d.link, label: `${EP_BLOCKS[b.t].name} 단추` }];
  if (need === 'dm') return [{ link: d.link, label: '이어질 이벤트' }];
  if (need === 'items-mall') {
    return (d.items || []).flatMap((x: any, i: number) => {
      if (b.t === 'other') return [{ link: x?.link || null, label: `다른 행사 카드 ${i + 1}` }];
      const p = x as EpProduct;
      if (p?.src === 'mall' || p?.src === 'own') return [{ link: p.url ? { kind: 'mall' as const, url: p.url } : null, label: `상품 「${p.name}」 주소` }];
      return [];
    });
  }
  return [];
}

// ── 몰 ──────────────────────────────────────────────────────────────────

export interface EpMallProvider { provider: string; label: string; home: string | null }
export type EpMallTarget =
  | { ok: true; rule: 'cafe24' | 'prefix'; prefix: string | null; hosts: Set<string>; label: string }
  | { ok: false; why: string };

/**
 * 이 페이지의 몰 판정 하나. providers = listMallProviders(그 사람이 다룰 수 있는 연동 몰) · autoOrigins = 그 연동 행 meta.auto_origins.
 * 카페24 = 그림 경로 자동 · 그 밖(연동 · 그 밖의 몰) = 그림 주소 앞부분 필수 · 그 밖의 몰 = 몰 주소 필수(§2-4 · §4-4).
 */
export function epMallTargetOf(doc: EpDoc, providers: EpMallProvider[], autoOrigins: string[]): EpMallTarget {
  const out = doc.out;
  if (!out.mall) return { ok: false, why: '어느 몰에 올릴지 골라 주세요.' };
  const hosts = new Set<string>();
  const add = (u: string | null | undefined) => { const h = hostOfUrl(u); if (h) hosts.add(h); };
  for (const o of autoOrigins) add(o);
  add(out.mallUrl);
  if (out.mall.kind === 'linked') {
    const want = out.mall.provider;
    const p = providers.find((x) => x.provider === want);
    if (!p) return { ok: false, why: '고른 연동 몰을 지금 쓸 수 없어요. 몰을 다시 골라 주세요.' };
    const home = hostOfUrl(p.home);
    if (home) {
      add(`https://${home}`);
      const kind = want.split(':')[0];
      const cafe = /^([a-z0-9-]+)\.cafe24\.com$/.exec(home);
      for (const o of kind === 'cafe24' && cafe ? mallPlatformOrigins('cafe24', cafe[1]) : mallPlatformOrigins(kind, home)) add(o);
    }
    if (want === 'cafe24') return { ok: true, rule: 'cafe24', prefix: null, hosts, label: p.label };
    if (!out.prefix) return { ok: false, why: '그림을 올릴 주소 앞부분을 넣어 주세요.' };
    return { ok: true, rule: 'prefix', prefix: out.prefix, hosts, label: p.label };
  }
  if (!out.mallUrl) return { ok: false, why: '몰 주소를 넣어 주세요.' };
  if (!out.prefix) return { ok: false, why: '그림을 올릴 주소 앞부분을 넣어 주세요.' };
  return { ok: true, rule: 'prefix', prefix: out.prefix, hosts, label: '그 밖의 몰' };
}

// ── 점검(§4-3) ───────────────────────────────────────────────────────────

export type EpCheckKey = 'period' | 'discount' | 'facts' | 'example' | 'link' | 'mall' | 'guard';
export interface EpCheck { key: EpCheckKey; msg: string; uid?: string; pending?: EpPending }

export function epExportChecks(doc: EpDoc, ctx: { mall: EpMallTarget; dm: Map<string, string> }): EpCheck[] {
  const out: EpCheck[] = [];
  const p = doc.period;
  if (!p.from || !p.to) out.push({ key: 'period', msg: '행사 기간을 정해 주세요.' });
  else if (p.from < '2000' || p.to < '2000') out.push({ key: 'period', msg: '행사 기간의 연도를 네 자리로 넣어 주세요.' });
  else if (p.to < p.from) out.push({ key: 'period', msg: '끝 날짜가 시작 날짜보다 앞이에요.' });
  if (epUsesDiscount(doc)) {
    if (doc.discount === null) out.push({ key: 'discount', msg: '최대 할인을 정해 주세요.' });
    else if (doc.discount === 0) out.push({ key: 'discount', msg: '할인 없음으로 정했는데 할인율 문구가 남아 있어요. 그 문구를 고쳐 주세요.' });
  }
  if (epFactsLeft(doc)) out.push({ key: 'facts', msg: '한 줄에서 읽은 기간이 맞는지 확인해 주세요.' });
  for (const pend of epExampleLeft(doc)) {
    const why = pend.product ? '예시 상품이 남아 있어요.' : pend.video ? '예시 영상이 남아 있어요.' : pend.brand ? '예시 브랜드 이름이 남아 있어요.' : '템플릿 글을 확인해 주세요.';
    out.push({ key: 'example', msg: `「${pend.name}」 ${why}`, uid: pend.uid, pending: pend });
  }
  if (!ctx.mall.ok) out.push({ key: 'mall', msg: ctx.mall.why });
  const linkCtx: EpLinkCtx = { doc, hosts: ctx.mall.ok ? ctx.mall.hosts : null, dm: ctx.dm };
  for (const b of renderedBlocks(doc)) {
    for (const r of epRequiredLinks(b)) {
      const res = epLinkOf(r.link, linkCtx);
      if (!res.ok) out.push({ key: 'link', msg: `${r.label}: ${res.why}`, uid: b.uid });
    }
  }
  return out;
}

/** 받기 렌더에 쓰는 링크 → 주소(점검을 통과한 값만 · 그 밖 = '#' · 받기 가드가 '#' 홀로를 막음) */
export function epHrefFn(ctx: EpLinkCtx): (link: EpLink | null | undefined) => string {
  return (link) => { const r = epLinkOf(link, ctx); return r.ok ? r.href : '#'; };
}

// ── 출구 가드(§4-1) ──────────────────────────────────────────────────────

const BANNED: Array<[RegExp, string]> = [
  [/<script/i, 'script'], [/\son[a-z]+\s*=/i, 'on 속성'], [/javascript:/i, 'javascript:'], [/<iframe/i, 'iframe'],
  [/<form/i, 'form'], [/<link/i, 'link'], [/@import/i, '@import'], [/url\(/i, 'url('], [/가상으로 생성된/, '예시 표기'],
];
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function epGuard(html: string, allow: { hrefs: Set<string>; srcs: Set<string> }): { ok: true } | { ok: false; why: string } {
  for (const [re, name] of BANNED) if (re.test(html)) return { ok: false, why: `금지된 꼴(${name})` };
  for (const m of html.matchAll(/\shref="([^"]*)"/g)) {
    const v = unesc(m[1]);
    if (!allow.hrefs.has(v)) return { ok: false, why: `허용 밖 링크(${v.slice(0, 80)})` };
  }
  for (const m of html.matchAll(/\ssrc="([^"]*)"/g)) {
    const v = unesc(m[1]);
    if (!allow.srcs.has(v)) return { ok: false, why: `허용 밖 불러오기(${v.slice(0, 80)})` };
  }
  return { ok: true };
}

// ── 압축(저장만 ZIP) ──────────────────────────────────────────────────────

let CRC_TABLE: Uint32Array | null = null;
/** CRC32 — 표 계산(zlib.crc32 와 같은 값 · 시험이 둘을 대조) */
export function crc32Table(buf: Buffer): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function crc32(buf: Buffer): number {
  const f = (zlib as unknown as { crc32?: (b: Buffer) => number }).crc32;
  return typeof f === 'function' ? f(buf) >>> 0 : crc32Table(buf);
}

/** 저장만(무압축) ZIP · 이름 = UTF-8(일반 목적 비트 11) */
export function buildStoredZip(files: Array<{ name: string; data: Buffer }>, when: Date = new Date()): Buffer {
  const dosTime = ((when.getHours() << 11) | (when.getMinutes() << 5) | (Math.floor(when.getSeconds() / 2))) & 0xffff;
  const dosDate = (((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()) & 0xffff;
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const crc = crc32(f.data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(dosTime, 10); lh.writeUInt16LE(dosDate, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(f.data.length, 18); lh.writeUInt32LE(f.data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, f.data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(dosTime, 12); ch.writeUInt16LE(dosDate, 14); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(f.data.length, 20); ch.writeUInt32LE(f.data.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36); ch.writeUInt32LE(0, 38); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + f.data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cd, end]);
}

/** 압축 안 안내 글 */
export function epReadme(target: Extract<EpMallTarget, { ok: true }>, pageId: string, counts: { images: number; videos: number }): string {
  const files = counts.images + counts.videos;
  const lines = [
    '한줄로AI 행사 페이지 받기',
    '',
    `그림 ${counts.images}장 · 영상 ${counts.videos}편`,
    '',
  ];
  if (!files) {
    lines.push('1. 올릴 그림 · 영상이 없어요. index.html 내용만 몰 편집기의 HTML 칸에 붙여 넣어 주세요.');
    return lines.join('\r\n');
  }
  if (target.rule === 'cafe24') {
    lines.push(
      `1. web/upload/evp/${pageId} 폴더를 몰 FTP 의 같은 경로(/web/upload/evp/${pageId})에 그대로 올려 주세요.`,
      '2. index.html 내용을 기획전 · 게시판 편집기의 HTML 칸에 붙여 넣어 주세요.',
    );
  } else {
    lines.push(
      `1. evp-${pageId} 폴더 안 파일 ${files}개를 ${target.prefix}/ 아래에 올려 주세요.`,
      '2. index.html 내용을 몰 편집기의 HTML 칸에 붙여 넣어 주세요.',
    );
  }
  lines.push('3. 올린 뒤 한줄로AI 받기 창의 「올렸는지 확인」에 페이지 주소를 넣으면 그림 · 영상이 보이는지 봐 드려요.');
  return lines.join('\r\n');
}
