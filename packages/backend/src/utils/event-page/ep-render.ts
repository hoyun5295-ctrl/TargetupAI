/**
 * ep-render.ts — 행사 페이지 그리기 · 자산 목록(★ 2026-12-21 C199 · 설계서 §4-2)
 *
 *   epAssetManifest = 렌더되는 블록이 쓰는 그림 · 영상마다 { key, file, preview, out, zip } — 미리보기 · 받기 · 압축 · 올렸는지 확인이 같은 목록
 *   renderEpDoc     = 문서 → 조각 HTML(인라인 스타일 · 스크립트 0 · tu-evp- 표식만) · 그림 · 영상 주소는 manifest 에서만 · 링크는 hrefOf 에서만
 * ⛔ 미리보기와 받는 HTML 은 같은 함수에서 나온다 — 다른 것은 자산 주소뿐(시험 = 자산 주소를 지운 두 HTML 이 같다).
 * ⛔ 상품 가격 = 상품 자기 정가 · 판매가 · 배지 = computeDmDiscountRate · 페이지 최대 할인은 문구({discount})에만(§2-6).
 */
import path from 'path';
import { createHmac, timingSafeEqual } from 'crypto';
import { escapeHtml as esc, computeDmDiscountRate } from '../dm/dm-section-renderer';
import { DM_IMAGE_DIR } from '../dm/dm-image-upload';
import { EP_MOODS, EP_ASSET_DIR, EP_BLOCKS, epFrameOf, epExampleProductOf, type EpMood } from './ep-catalog';
import { renderedBlocks, renderedDOf, type EpDoc, type EpBlock, type EpImage, type EpVideo, type EpLink, type EpProduct } from './ep-doc';

// ── 자산 목록 ────────────────────────────────────────────────────────────

export type EpTarget = { mode: 'preview' } | { mode: 'export'; rule: 'cafe24' | 'prefix'; prefix: string | null; pageId: string };
export interface EpAsset { key: string; kind: 'image' | 'video'; file: string | null; preview: string; out: string; zip: string | null; generated: boolean }

const SECRET = process.env.JWT_SECRET || '';
const MEDIA_TTL_SEC = 2 * 60 * 60;

/** 내 영상(영상 스튜디오 완성본) 미리보기 주소 — iframe 안 <video> 는 인증 머리가 없어 2시간 서명 주소(경로 조각) */
export function signEpMediaToken(companyId: string, jobId: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const payload = Buffer.from(JSON.stringify({ c: companyId, j: jobId, e: nowSec + MEDIA_TTL_SEC })).toString('base64url');
  return `${payload}.${createHmac('sha256', SECRET).update(payload).digest('base64url')}`;
}
export function verifyEpMediaToken(token: unknown, nowSec = Math.floor(Date.now() / 1000)): { companyId: string; jobId: string } | null {
  if (!SECRET || typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const a = Buffer.from(token.slice(dot + 1));
  const b = Buffer.from(createHmac('sha256', SECRET).update(payload).digest('base64url'));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof p.c !== 'string' || typeof p.j !== 'string' || typeof p.e !== 'number' || p.e < nowSec) return null;
    return { companyId: p.c, jobId: p.j };
  } catch { return null; }
}

type ImgRef = EpImage | { src: 'exprod'; name: string };
function imagesOf(b: EpBlock): ImgRef[] {
  const v = renderedDOf(b);
  const out: ImgRef[] = [];
  if (v.img) out.push(v.img);
  for (const x of v.items || []) {
    if (!x || typeof x !== 'object') continue;
    if (x.img && typeof x.img === 'object') out.push(x.img);
    const p = x as EpProduct;
    if (p.src === 'example') { const e = epExampleProductOf(p.id); if (e) out.push({ src: 'exprod', name: e.img }); }
    else if ((p.src === 'mall' || p.src === 'own') && p.img) out.push(p.src === 'mall' ? { src: 'mall', url: p.img } : { src: 'own', url: p.img });
  }
  return out;
}
function videosOf(b: EpBlock): EpVideo[] {
  const v = renderedDOf(b);
  return v.video ? [v.video] : [];
}

export const epImageKey = (i: ImgRef) => (i.src === 'example' || i.src === 'exprod' ? `ex:${i.name}` : `${i.src}:${i.url}`);
export const epVideoKey = (v: EpVideo) => (v.src === 'example' ? `exv:${v.name}` : `cf:${v.jobId}`);

/**
 * 자산 목록 하나(§4-2 · §4-4). cfFile = 내 영상 파일 찾기(라우트가 그 회사 · 그 사람이 볼 수 있는 완성본만 돌려줌 · 못 찾으면 null).
 * 카페24 = out /web/upload/evp/{page}/{이름} · zip 같은 폴더 · 그 밖 = out {prefix}/{이름} · zip evp-{page}/{이름}.
 */
export async function epAssetManifest(
  doc: EpDoc, target: EpTarget,
  ctx: { companyId: string; cfFile: (jobId: string) => Promise<string | null> },
): Promise<Map<string, EpAsset>> {
  const m = new Map<string, EpAsset>();
  const place = (name: string): { out: string; zip: string } | null => {
    if (target.mode === 'preview') return null;
    if (target.rule === 'cafe24') return { out: `/web/upload/evp/${target.pageId}/${name}`, zip: `web/upload/evp/${target.pageId}/${name}` };
    return { out: `${target.prefix || ''}/${name}`, zip: `evp-${target.pageId}/${name}` };
  };
  for (const b of renderedBlocks(doc)) {
    for (const i of imagesOf(b)) {
      const key = epImageKey(i);
      if (m.has(key)) continue;
      if (i.src === 'mall') { m.set(key, { key, kind: 'image', file: null, preview: i.url, out: i.url, zip: null, generated: false }); continue; }
      const name = i.src === 'own' ? path.basename(i.url) : `${i.name}.webp`;
      const file = i.src === 'own' ? path.join(DM_IMAGE_DIR, ctx.companyId, name) : path.join(EP_ASSET_DIR, name);
      const preview = i.src === 'own' ? i.url : `/api/event-pages/assets/${i.name}`;
      const p = place(name);
      m.set(key, { key, kind: 'image', file, preview, out: p ? p.out : preview, zip: p ? p.zip : null, generated: i.src !== 'own' });
    }
    for (const v of videosOf(b)) {
      const key = epVideoKey(v);
      if (m.has(key)) continue;
      const name = v.src === 'example' ? `${v.name}.mp4` : `video-${v.jobId.slice(0, 8)}.mp4`;
      const file = v.src === 'example' ? path.join(EP_ASSET_DIR, name) : await ctx.cfFile(v.jobId);
      // 내 영상 = 그 사람이 볼 수 있는 파일일 때만 서명(못 보면 미리보기 비움 · 받기 = 파일 없음 점검으로 막힘)
      const preview = v.src === 'example' ? `/api/event-pages/assets/${v.name}` : file ? `/api/event-pages/media/${signEpMediaToken(ctx.companyId, v.jobId)}` : '';
      const p = place(name);
      m.set(key, { key, kind: 'video', file, preview, out: p ? p.out : preview, zip: p ? p.zip : null, generated: true });
    }
  }
  return m;
}

// ── 그리기 ───────────────────────────────────────────────────────────────

/** 몰마다 남는 꼴(§11 · 모르는 몰 = 모두 거짓 = 가장 보수적 꼴) */
export interface EpCaps { sticky: boolean; details: boolean; containerUnits: boolean }
export const EP_CAPS_SAFE: EpCaps = { sticky: false, details: false, containerUnits: false };
export const EP_CAPS_PREVIEW: EpCaps = { sticky: true, details: true, containerUnits: true };

export interface EpRenderCtx {
  assets: Map<string, EpAsset>;
  mode: 'preview' | 'export';
  /** 링크 → 주소(받기 = epLinkOf 가 만든 값 · 없음 = '#') */
  hrefOf: (link: EpLink | null | undefined) => string;
  caps: EpCaps;
}

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const day = (s: string) => { const [y, m, d] = s.split('-').map(Number); return { y, m, d, wd: WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] }; };
const md = (s: string) => { const t = day(s); return `${t.m}월 ${t.d}일`; };
const ymdw = (s: string) => { const t = day(s); return `${t.y}년 ${t.m}월 ${t.d}일(${t.wd})`; };
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

export function epFill(s: unknown, doc: EpDoc): string {
  const p = doc.period;
  const period = p.from && p.to ? `${md(p.from)} ~ ${md(p.to)}` : p.to ? `${md(p.to)}까지` : '기간을 정해 주세요';
  return String(s ?? '')
    .split('{discount}').join(doc.discount === null ? '__' : String(doc.discount))
    .split('{period}').join(period)
    .split('{to}').join(p.to ? md(p.to) : '__');
}
export function epPeriodLine(doc: EpDoc): string {
  const p = doc.period;
  if (!p.from || !p.to) return '행사 기간: 기간을 정해 주세요';
  return `행사 기간: ${ymdw(p.from)} ~ ${ymdw(p.to).replace(/^\d+년 /, '')} ${p.toTime}`;
}

const FONT = "'Pretendard Variable',Pretendard,-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif";

export function renderEpDoc(doc: EpDoc, ctx: EpRenderCtx): string {
  const m: EpMood = EP_MOODS[doc.mood] || EP_MOODS.minimal;
  const frame = epFrameOf(doc.frame);
  const maxW = frame.maxW;
  const F = (s: unknown) => esc(epFill(s, doc));
  const wrap = (inner: string, extra = '') => `<div style="max-width:${maxW}px;margin:0 auto;padding:0 clamp(16px,4cqw,40px);${extra}">${inner}</div>`;
  const h2 = (t: unknown) => (t ? `<h2 style="margin:0 0 clamp(16px,2.6cqw,28px);font-size:clamp(22px,3.2cqw,34px);line-height:1.2;font-weight:800;letter-spacing:-0.02em;color:${m.ink};text-wrap:balance">${F(t)}</h2>` : '');
  const btn = (label: unknown, href: string, bg: string, ink: string, extra = '') => (label ? `<a class="tu-evp-btn" href="${esc(href)}" style="display:inline-block;padding:15px 28px;border-radius:999px;background:${bg};color:${ink};font-weight:700;font-size:16px;text-decoration:none;line-height:1.2;${extra}">${F(label)}</a>` : '');
  const src = (key: string) => { const a = ctx.assets.get(key); return a ? (ctx.mode === 'export' ? a.out : a.preview) : ''; };
  const img = (ref: ImgRef | null | undefined, alt: unknown, style: string) => {
    if (!ref) return `<div style="display:block;width:100%;background:${m.soft};${style}"></div>`;
    return `<img src="${esc(src(epImageKey(ref)))}" alt="${esc(epFill(alt, doc))}" loading="lazy" style="display:block;width:100%;${style}">`;
  };
  const vid = (v: EpVideo | null | undefined, style: string) => (v
    ? `<video class="tu-evp-video" src="${esc(src(epVideoKey(v)))}" muted autoplay loop playsinline preload="metadata" style="display:block;width:100%;background:${m.ink};${style}"></video>`
    : `<div style="width:100%;aspect-ratio:9/16;background:${m.soft};${style}"></div>`);
  const colW = (n: number) => `width:max(calc((100% - ${(n - 1) * 16}px) / ${n}), min(calc(50% - 8px), 170px))`;
  const productOf = (p: EpProduct) => {
    if (p.src === 'example') { const e = epExampleProductOf(p.id); return e ? { name: e.name, price: e.price, sale: e.sale, img: { src: 'exprod', name: e.img } as ImgRef, href: '#' } : null; }
    const ref: ImgRef | null = p.img ? (p.src === 'mall' ? { src: 'mall', url: p.img } : { src: 'own', url: p.img }) : null;
    return { name: p.name, price: p.price, sale: p.sale, img: ref, href: ctx.hrefOf(p.url ? { kind: 'mall', url: p.url } : null) };
  };
  const priceHtml = (x: { price: number; sale: number }) => (x.sale < x.price
    ? `<span style="font-size:17px;font-weight:800;color:${m.ink}">${won(x.sale)}</span> <s style="font-size:13px;color:${m.sub}">${won(x.price)}</s>`
    : `<span style="font-size:17px;font-weight:800;color:${m.ink}">${won(x.price)}</span>`);

  const R: Record<string, (b: EpBlock) => string> = {};
  R.notice = (b) => `<div class="tu-evp-notice" style="background:${m.ink};color:${m.bg};text-align:center;font-size:14px;font-weight:600;padding:11px 16px;letter-spacing:-0.01em">${F(b.d.text)}</div>`;
  R.hero = (b) => {
    const d = b.d;
    const href = ctx.hrefOf(d.link);
    const kick = (c: string) => (d.kicker ? `<p style="margin:0 0 12px;font-size:clamp(15px,1.8cqw,20px);font-weight:700;color:${c};opacity:.85">${F(d.kicker)}</p>` : '');
    const big = (c: string, size: string) => `<p style="margin:0;font-size:${size};line-height:1;font-weight:900;letter-spacing:-0.04em;color:${c};text-wrap:balance">${F(d.big)}</p>`;
    const sub = (c: string) => (d.sub ? `<p style="margin:clamp(14px,2cqw,22px) 0 0;font-size:clamp(16px,2cqw,22px);line-height:1.45;color:${c};text-wrap:pretty">${F(d.sub)}</p>` : '');
    const onField = m.field === m.acc;
    const fbtn = () => (d.btn ? `<div style="margin-top:clamp(22px,3cqw,36px)">${btn(d.btn, href, onField ? m.fieldInk : m.acc, onField ? m.acc : m.accInk)}</div>` : '');
    if (b.look === 'bignum') return `<div class="tu-evp-hero" style="background:${m.field};color:${m.fieldInk};padding-block:clamp(56px,10cqw,128px)">${wrap(kick(m.fieldInk) + big(m.fieldInk, 'clamp(64px,14cqw,176px)') + sub(m.fieldInk) + fbtn())}</div>`;
    if (b.look === 'split') {
      const text = `<div style="flex:1 1 300px;align-self:center;padding:clamp(8px,2cqw,24px) 0">${kick(m.fieldInk)}${big(m.fieldInk, 'clamp(40px,6.6cqw,84px)')}${sub(m.fieldInk)}${fbtn()}</div>`;
      return `<div class="tu-evp-hero" style="background:${m.field};padding-block:clamp(32px,6cqw,80px)">${wrap(`<div style="display:flex;flex-wrap:wrap;gap:clamp(24px,4cqw,56px)">${text}<div style="flex:1 1 300px">${img(d.img, d.big, 'aspect-ratio:1/1;object-fit:cover;border-radius:20px')}</div></div>`)}</div>`;
    }
    if (b.look === 'video') {
      const lines = (d.lines || []).map((l: string) => `<p style="margin:0 0 0.55em;font-size:clamp(21px,3cqw,34px);line-height:1.35;font-weight:700;letter-spacing:-0.02em;color:${m.fieldInk};text-wrap:balance">${F(l)}</p>`).join('');
      const text = `<div style="flex:1 1 320px;align-self:center">${kick(m.fieldInk)}${lines}${fbtn()}</div>`;
      return `<div class="tu-evp-hero" style="background:${m.field};padding-block:clamp(32px,6cqw,80px)">${wrap(`<div style="display:flex;flex-wrap:wrap;gap:clamp(24px,5cqw,64px)">${text}<div style="flex:0 1 380px;margin-inline:auto">${vid(d.video, 'border-radius:20px')}</div></div>`)}</div>`;
    }
    const light = d.tone === 'light';
    const c = light ? '#ffffff' : m.ink;
    const sc = light ? 'rgba(255,255,255,.86)' : m.sub;
    const top = d.pos === 'top';
    const scrim = light ? `linear-gradient(${top ? 'to bottom' : 'to top'},rgba(0,0,0,.55),rgba(0,0,0,0) 72%)` : `linear-gradient(${top ? 'to bottom' : 'to top'},${m.bg}f0,${m.bg}00 74%)`;
    const pic = img(d.img, d.big, `height:clamp(440px,52cqw,640px);object-fit:cover;object-position:${esc(d.focus || '50% 50%')}`);
    const txt = `<div style="position:absolute;inset:0;background:${scrim};display:flex;align-items:${top ? 'flex-start' : 'flex-end'}"><div style="width:100%;max-width:${maxW}px;margin:0 auto;padding:clamp(28px,5cqw,64px) clamp(20px,5cqw,56px)"><div style="max-width:560px">${kick(c)}${big(c, 'clamp(38px,6.2cqw,76px)')}${d.sub ? `<p style="margin:clamp(12px,2cqw,20px) 0 0;font-size:clamp(16px,2cqw,21px);line-height:1.45;color:${sc}">${F(d.sub)}</p>` : ''}${d.btn ? `<div style="margin-top:clamp(20px,3cqw,32px)">${btn(d.btn, href, m.acc, m.accInk)}</div>` : ''}</div></div></div>`;
    const box = `<div style="position:relative;overflow:hidden">${pic}${txt}</div>`;
    return `<div class="tu-evp-hero" style="background:${m.bg}">${b.opt.full ? box : wrap(`<div style="border-radius:20px;overflow:hidden">${box}</div>`, 'padding-top:24px')}</div>`;
  };
  R.countdown = (b) => {
    const to = doc.period.to;
    if (!to) return `${h2(b.d.title)}<p style="margin:0;font-size:15px;color:${m.sub}">기간을 정해 주세요</p>`;
    const t = day(to);
    const cell = (v: string, l: string) => `<div style="flex:1 1 120px;background:${m.card};border:1px solid ${m.line};border-radius:16px;padding:clamp(16px,2.4cqw,24px);text-align:center"><div style="font-size:clamp(30px,5cqw,56px);line-height:1;font-weight:800;letter-spacing:-0.03em;color:${m.ink}">${v}</div><div style="margin-top:8px;font-size:14px;color:${m.sub}">${l}</div></div>`;
    return `${h2(b.d.title)}<div style="display:flex;flex-wrap:wrap;gap:12px">${cell(`${t.m}월`, '마감 달')}${cell(`${t.d}일`, `${t.wd}요일`)}${cell(esc(doc.period.toTime), '마감 시각')}</div><p style="margin:14px 0 0;font-size:15px;color:${m.sub}">${ymdw(to)} ${esc(doc.period.toTime)}에 행사가 끝나요.</p>`;
  };
  R.coupon = (b) => {
    const items = renderedDOf(b).items || [];
    const href = ctx.hrefOf(b.d.link);
    if (b.look === 'one') {
      const c = items[0] || { amt: '', cond: '' };
      return `${h2(b.d.title)}<div style="max-width:560px;margin:0 auto;border:2px dashed ${m.acc};border-radius:20px;padding:clamp(24px,4cqw,40px);text-align:center;background:${m.card}"><div style="font-size:clamp(44px,8cqw,84px);line-height:1;font-weight:900;letter-spacing:-0.04em;white-space:nowrap;color:${m.acc}">${F(c.amt)}</div><p style="margin:12px 0 22px;font-size:16px;color:${m.sub}">${F(c.cond)}</p>${btn('쿠폰 받기', href, m.acc, m.accInk)}</div>`;
    }
    const cards = items.map((c: any) => `<div style="flex:1 1 170px;display:flex;flex-direction:column;align-items:flex-start;gap:14px;border:2px dashed ${m.acc};border-radius:16px;padding:18px 18px 16px;background:${m.card}"><div><div style="font-size:clamp(24px,3cqw,34px);line-height:1;font-weight:900;letter-spacing:-0.03em;white-space:nowrap;color:${m.acc}">${F(c.amt)}</div><div style="margin-top:8px;font-size:14px;color:${m.sub}">${F(c.cond)}</div></div>${btn('받기', href, m.acc, m.accInk, 'padding:9px 16px;font-size:14px;margin-top:auto')}</div>`).join('');
    const all = b.opt.all ? `<div style="margin-top:18px;text-align:center">${btn('쿠폰 한 번에 받기', href, m.ink, m.bg)}</div>` : '';
    return `${h2(b.d.title)}<div style="display:flex;flex-wrap:wrap;gap:14px">${cards}</div>${all}`;
  };
  const card = (p: EpProduct, b: EpBlock) => {
    const x = productOf(p);
    if (!x) return '';
    const rate = computeDmDiscountRate(x.price, x.sale);
    const label = b.d.badge ? epFill(b.d.badge, doc) : b.opt.badge !== false && rate ? `${rate}%` : '';
    const bd = label ? `<span style="position:absolute;left:10px;top:10px;background:${m.acc};color:${m.accInk};font-size:13px;font-weight:800;padding:5px 9px;border-radius:8px">${esc(label)}</span>` : '';
    return `<a class="tu-evp-item" href="${esc(x.href)}" style="display:block;color:inherit;text-decoration:none"><div style="position:relative;border-radius:14px;overflow:hidden;background:${m.soft}">${img(x.img, x.name, 'aspect-ratio:1/1;object-fit:cover')}${bd}</div><p style="margin:12px 0 4px;font-size:15px;line-height:1.4;font-weight:600;color:${m.ink}">${esc(x.name)}</p><p style="margin:0">${priceHtml(x)}</p></a>`;
  };
  R.products = (b) => {
    const n = Math.min(Number(b.opt.cols) || 4, frame.cols);
    const items: EpProduct[] = b.d.items || [];
    if (b.look === 'scroll') return `${h2(b.d.title)}<div style="display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:8px">${items.map((p) => `<div style="flex:0 0 min(240px,62%);scroll-snap-align:start">${card(p, b)}</div>`).join('')}</div>`;
    return `${h2(b.d.title)}<div style="display:flex;flex-wrap:wrap;gap:28px 16px">${items.map((p) => `<div style="${colW(n)}">${card(p, b)}</div>`).join('')}</div>`;
  };
  R.rank = (b) => {
    const items = (renderedDOf(b).items as EpProduct[]).map(productOf).filter((x): x is NonNullable<ReturnType<typeof productOf>> => !!x);
    const row = (x: (typeof items)[number], i: number) => `<a href="${esc(x.href)}" style="display:flex;align-items:center;gap:16px;padding:14px 0;border-top:1px solid ${m.line};color:inherit;text-decoration:none"><span style="flex:none;width:32px;font-size:22px;font-weight:900;color:${m.acc}">${i + 1}</span><span style="flex:none;width:64px;border-radius:10px;overflow:hidden;background:${m.soft}">${img(x.img, x.name, 'aspect-ratio:1/1;object-fit:cover')}</span><span style="flex:1 1 auto;font-size:15px;font-weight:600;color:${m.ink}">${esc(x.name)}</span><span style="flex:none;font-size:15px;font-weight:800;color:${m.ink}">${won(x.sale)}</span></a>`;
    if (b.look === 'list') return `${h2(b.d.title)}<div>${items.map(row).join('')}</div>`;
    const big = items.slice(0, 2).map((x, i) => `<a href="${esc(x.href)}" style="flex:1 1 240px;display:block;color:inherit;text-decoration:none"><div style="position:relative;border-radius:16px;overflow:hidden;background:${m.soft}">${img(x.img, x.name, 'aspect-ratio:4/5;object-fit:cover')}<span style="position:absolute;left:14px;top:10px;font-size:clamp(48px,7cqw,72px);line-height:1;font-weight:900;color:${m.acc}">${i + 1}</span></div><p style="margin:12px 0 4px;font-size:16px;font-weight:700;color:${m.ink}">${esc(x.name)}</p><p style="margin:0">${priceHtml(x)}</p></a>`).join('');
    return `${h2(b.d.title)}<div style="display:flex;flex-wrap:wrap;gap:16px;margin-bottom:18px">${big}</div><div>${items.slice(2).map((x, i) => row(x, i + 2)).join('')}</div>`;
  };
  const pair = (it: any, reverse: boolean) => `<div style="display:flex;flex-wrap:wrap;${reverse ? 'flex-direction:row-reverse;' : ''}gap:clamp(20px,4cqw,48px);align-items:center;margin-bottom:clamp(28px,5cqw,56px)"><div style="flex:1 1 300px">${img(it.img, it.t, 'aspect-ratio:4/5;object-fit:cover;border-radius:18px')}</div><div style="flex:1 1 260px"><h3 style="margin:0 0 12px;font-size:clamp(22px,3cqw,30px);line-height:1.25;font-weight:800;letter-spacing:-0.02em;color:${m.ink}">${F(it.t)}</h3><p style="margin:0;font-size:16px;line-height:1.65;color:${m.sub};text-wrap:pretty">${F(it.s)}</p></div></div>`;
  R.editorial = (b) => {
    const items = b.d.items || [];
    if (b.look === 'big') return `${h2(b.d.title)}${items.map((it: any) => `<figure style="margin:0 0 28px">${img(it.img, it.t, 'aspect-ratio:16/10;object-fit:cover;border-radius:18px')}<figcaption style="margin-top:12px;font-size:16px;color:${m.sub}"><b style="color:${m.ink}">${F(it.t)}</b> · ${F(it.s)}</figcaption></figure>`).join('')}`;
    return `${h2(b.d.title)}${items.map((it: any, i: number) => pair(it, i % 2 === 1)).join('')}`;
  };
  R.benefit = (b) => {
    const items = b.d.items || [];
    if (b.look === 'alt') return `${h2(b.d.title)}${items.map((it: any, i: number) => pair(it, i % 2 === 1)).join('')}`;
    return `${h2(b.d.title)}<div style="display:flex;flex-wrap:wrap;gap:14px">${items.map((it: any) => `<div style="flex:1 1 200px;background:${m.soft};border-radius:18px;padding:clamp(20px,3cqw,30px)"><div style="font-size:clamp(30px,4.4cqw,46px);line-height:1.05;font-weight:900;letter-spacing:-0.03em;color:${m.acc}">${F(it.big)}</div><div style="margin-top:12px;font-size:18px;font-weight:700;color:${m.ink}">${F(it.t)}</div><div style="margin-top:4px;font-size:14px;color:${m.sub}">${F(it.s)}</div></div>`).join('')}</div>`;
  };
  R.video = (b) => `${vid(b.d.video, 'border-radius:18px')}${(b.d.lines || []).map((l: string) => `<p style="margin:10px 0 0;font-size:16px;line-height:1.5;font-weight:600;color:${m.ink}">${F(l)}</p>`).join('')}`;
  R.photo = (b) => `${img(b.d.img, b.d.cap, 'aspect-ratio:3/4;object-fit:cover;border-radius:18px')}<p style="margin:12px 0 0;font-size:15px;font-weight:600;color:${m.ink}">${F(b.d.cap)}</p>`;
  R.other = (b) => `${h2(b.d.title)}<div style="display:flex;flex-wrap:wrap;gap:14px">${(b.d.items || []).map((it: any) => `<a href="${esc(ctx.hrefOf(it.link))}" style="flex:1 1 240px;display:block;background:${m.soft};border-radius:18px;padding:24px;color:inherit;text-decoration:none"><div style="font-size:19px;font-weight:800;color:${m.ink}">${F(it.t)}</div><div style="margin-top:6px;font-size:15px;color:${m.sub}">${F(it.s)}</div><div style="margin-top:14px;font-size:14px;font-weight:700;color:${m.acc}">보러 가기 →</div></a>`).join('')}</div>`;
  R.join = (b) => `<div style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between;border:2px solid ${m.acc};border-radius:20px;padding:clamp(20px,3cqw,32px)"><div style="flex:1 1 240px"><div style="font-size:clamp(20px,2.6cqw,26px);font-weight:800;color:${m.ink}">${F(b.d.t)}</div><div style="margin-top:6px;font-size:15px;color:${m.sub}">${F(b.d.s)}</div></div>${btn(b.d.btn, ctx.hrefOf(b.d.link), m.acc, m.accInk, 'flex:none')}</div>`;
  R.consent = (b) => `<div style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between;background:${m.field};border-radius:20px;padding:clamp(20px,3cqw,32px)"><p style="flex:1 1 240px;margin:0;font-size:17px;font-weight:600;color:${m.fieldInk}">${F(b.d.text)}</p>${btn(b.d.btn, ctx.hrefOf(b.d.link), m.ink, m.bg, 'flex:none')}</div>`;
  R.cta = (b) => `<div style="text-align:center">${btn(b.d.btn, ctx.hrefOf(b.d.link), m.ink, m.bg, 'padding:18px 40px;font-size:17px')}</div>`;
  R.notes = (b) => {
    const li = [epPeriodLine(doc), ...(b.d.items || []).map((t: string) => epFill(t, doc))].map((t) => `<li style="margin:0 0 6px">${esc(t)}</li>`).join('');
    const ul = `<ul style="margin:12px 0 0;padding-left:18px;font-size:14px;line-height:1.6;color:${m.sub}">${li}</ul>`;
    if (b.look === 'fold' && ctx.caps.details) return `<details style="border-top:1px solid ${m.line};padding-top:16px"><summary style="cursor:pointer;font-size:15px;font-weight:700;color:${m.ink}">유의사항</summary>${ul}</details>`;
    return `<div style="border-top:1px solid ${m.line};padding-top:16px"><p style="margin:0;font-size:15px;font-weight:700;color:${m.ink}">유의사항</p>${ul}</div>`;
  };

  const blk = (b: EpBlock) => R[b.t](b);
  const id = (b: EpBlock) => `tu-evp-b-${b.uid}`;
  const on = renderedBlocks(doc);
  const inSlot = (s: 'head' | 'pin' | 'body' | 'foot') => on.filter((b) => doc.slots[s].includes(b));
  const head = inSlot('head').map((b) => `<div id="${id(b)}">${blk(b)}</div>`).join('');
  const body = inSlot('body');
  const sec = (b: EpBlock, pad = 'padding-block:clamp(26px,4.6cqw,52px)') => `<section id="${id(b)}" class="tu-evp-sec" style="${pad}">${blk(b)}</section>`;
  let tabs = '';
  if (doc.frame === 'tabs') {
    const t = body.filter((b) => b.d.title);
    const pos = ctx.caps.sticky ? 'position:sticky;top:0;z-index:5;' : '';
    tabs = `<nav class="tu-evp-tabs" style="${pos}background:${m.bg};border-bottom:1px solid ${m.line}">${wrap(`<div style="display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding-block:10px">${t.map((b) => `<a href="#${id(b)}" style="flex:none;padding:9px 16px;border-radius:999px;background:${m.soft};color:${m.ink};font-size:15px;font-weight:700;text-decoration:none">${F(b.d.title)}</a>`).join('')}</div>`)}</nav>`;
  }
  let middle: string;
  if (doc.frame === 'split') {
    const pin = inSlot('pin').map((b) => `<div id="${id(b)}">${blk(b)}</div>`).join('');
    middle = wrap(`<div style="display:flex;flex-wrap:wrap;gap:clamp(20px,3cqw,36px);padding-top:clamp(26px,4.6cqw,52px)">${pin ? `<div class="tu-evp-pin" style="flex:2 1 340px;max-width:520px">${pin}</div>` : ''}<div class="tu-evp-body" style="flex:3 1 460px">${body.map((b) => sec(b, 'padding-bottom:clamp(26px,4.6cqw,52px)')).join('')}</div></div>`);
  } else {
    middle = wrap(body.map((b) => sec(b)).join(''));
  }
  const foot = inSlot('foot').map((b) => sec(b)).join('');
  const generated = [...ctx.assets.values()].some((a) => a.generated);
  const mark = doc.aiMark && generated ? `<p style="margin:0;padding-bottom:28px;font-size:13px;color:${m.sub}">이 페이지의 일부 그림은 인공지능으로 만들었습니다.</p>` : '';
  const root = ctx.caps.containerUnits ? 'container-type:inline-size;' : '';
  let html = `<div class="tu-evp" style="${root}background:${m.bg};color:${m.ink};font-family:${FONT};line-height:1.5;word-break:keep-all;overflow-wrap:break-word;-webkit-text-size-adjust:100%">${head}${tabs}${middle}${wrap(foot + mark)}</div>`;
  if (!ctx.caps.containerUnits) html = html.replace(/(\d(?:\.\d+)?)cqw/g, '$1vw');
  return html;
}

/** 블록 이름(점검 · 화면 줄) */
export const epBlockName = (b: EpBlock) => EP_BLOCKS[b.t].name;
