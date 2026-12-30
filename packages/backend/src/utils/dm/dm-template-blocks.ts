/**
 * dm-template-blocks.ts — 템플릿 디자인 블록 렌더 한 곳(★ 1206 §26-4 0-② · 섹션 종류 `tpl` 의 HTML · CSS 소유)
 *
 * - props = { block, age?, palette?, fields } · 블록마다 칸 표(TPL_BLOCK_FIELDS)가 편집기 · 마법사 · 재료 판정의 칸 기준.
 * - 색 = 판 바탕 · 글 · 띠는 사진 팔레트(palette) · 회사 주색(var(--dm-primary))은 행동 단추에만(0-④).
 * - 움직임 = CSS 만 · 처음 그림이 다 보임(시작 투명 0 · 스크립트가 켜야 보이는 꼴 0 · 0-⑤) · 50대 이상 단계 = 본문 17px 이상(0-⑦).
 * - 꼬리(frame) = 그 회사 정보 + 수신거부뿐 · 빠진 칸 = 그 줄 통째로 안 그림 · 구분점은 있는 값끼리만(J-4).
 */
import { escapeHtml, safeUrl, safeColor, dmKstDateTime, renderSection } from './dm-section-renderer';
import { dmRecipientLink } from './dm-recipient-link';
import { lookOf, renderLook, type TplLook } from './dm-template-looks';

export type TplFieldKind = 'text' | 'long' | 'url' | 'image' | 'price' | 'date';
export interface TplField { id: string; label: string; kind: TplFieldKind; /** 사람 칸(혜택 · 가격 · 기간 · 주소) = AI 가 채우지 않는다 */ human?: boolean }

const f = (id: string, label: string, kind: TplFieldKind = 'text', human = false): TplField => ({ id, label, kind, ...(human ? { human: true } : {}) });

/** 블록 칸 표 — 목록 칸(products · prizes · images)은 만들기 재료가 채우고 편집기는 글 칸만 고친다 */
export const TPL_BLOCK_FIELDS: Record<string, TplField[]> = {
  head: [f('brand_name', '브랜드 이름')],
  // 포스터 그림엔 글자가 없다 → 상품명 · 사람이 넣은 가격 · 혜택 · 기간은 포스터 아래 글로(사진 첫 화면과 같은 확정 정보)
  hero_poster: [
    f('image', '첫 화면 포스터', 'image'), f('title', '상품 이름', 'text', true),
    f('price', '정가', 'price', true), f('sale_price', '판매가', 'price', true), f('benefit', '혜택', 'text', true), f('period', '기간', 'text', true),
    f('cta_label', '단추 글'), f('cta_url', '단추 주소', 'url', true),
  ],
  hero_photo: [
    f('image', '상품 사진', 'image'), f('eyebrow', '머리 위 작은 글'), f('title', '머리 글'), f('subtitle', '부제', 'long'),
    f('price', '정가', 'price', true), f('sale_price', '판매가', 'price', true), f('benefit', '혜택', 'text', true), f('period', '기간', 'text', true),
    f('cta_label', '단추 글'), f('cta_url', '단추 주소', 'url', true),
  ],
  features: [
    f('title', '특징 제목'),
    f('f1_title', '특징 1'), f('f1_line', '특징 1 설명', 'long'), f('f1_image', '특징 1 사진', 'image'),
    f('f2_title', '특징 2'), f('f2_line', '특징 2 설명', 'long'), f('f2_image', '특징 2 사진', 'image'),
    f('f3_title', '특징 3'), f('f3_line', '특징 3 설명', 'long'), f('f3_image', '특징 3 사진', 'image'),
  ],
  steps: [
    f('title', '순서 제목'),
    f('s1_title', '1단계'), f('s1_line', '1단계 설명', 'long'),
    f('s2_title', '2단계'), f('s2_line', '2단계 설명', 'long'),
    f('s3_title', '3단계'), f('s3_line', '3단계 설명', 'long'),
  ],
  gallery: [f('title', '사진 제목'), f('subtitle', '사진 설명', 'long')],
  products: [f('title', '기획전 제목'), f('subtitle', '부제', 'long'), f('benefit', '혜택', 'text', true), f('period', '기간', 'text', true), f('ends_at', '세일 끝 시각', 'date', true), f('mood_image', '분위기 사진', 'image')],
  cta: [f('benefit', '혜택', 'text', true), f('period', '기간', 'text', true), f('cta_label', '단추 글'), f('cta_url', '단추 주소', 'url', true)],
  event_head: [f('title', '이벤트 제목'), f('subtitle', '이벤트 설명', 'long'), f('period', '기간', 'text', true)],
  // ★ 1206 §26-5 C-1 이벤트 알림(메일 판 C) · 연결 칸(event_dm_id · event_dm_code) · 정지 그림 = 만들기가 넣음(편집 칸 아님) · 기간 = 그 이벤트 DM 값
  event_notice: [f('title', '이벤트 제목'), f('subtitle', '이벤트 설명', 'long'), f('period', '기간', 'text', true), f('cta_label', '단추 글')],
  frame: [],
};
// ★ C220 첫 장면마다 고칠 칸(글 칸은 지금 블록 이름 그대로 · 문구 AI · 메일 렌더 · 평문이 고침 없이 따라온다)
const H = Object.fromEntries(TPL_BLOCK_FIELDS.hero_photo.map((x) => [x.id, x])) as Record<string, TplField>;
const hero = (...ids: string[]) => ids.map((id) => H[id]);
const FACT = ['price', 'sale_price', 'benefit', 'period', 'cta_label', 'cta_url'];
const pictureOf = (label: string): TplField => ({ ...H.image, label });
export const TPL_LOOK_FIELDS: Record<TplLook, TplField[]> = {
  float: hero('image', 'eyebrow', 'title', 'subtitle', ...FACT),
  cover: [pictureOf('인물 사진'), ...hero('eyebrow', 'title', 'subtitle', ...FACT)],
  texture: [pictureOf('제형 사진'), ...hero('eyebrow', 'title', 'subtitle'), f('n1', '짚는 글 1(12자까지)'), f('n2', '짚는 글 2(12자까지)'), f('n3', '짚는 글 3(12자까지)'), ...hero(...FACT)],
  shelf: hero('title'),
  film: hero('title'),
  colors: hero('title', ...FACT),
  through: [H.image, f('big', '큰 글자(띄어쓰기 없이 두 글자에서 네 글자)'), ...hero('title', ...FACT)],
  trio: hero('eyebrow', 'title'),
  video: [f('poster_image', '영상이 뜨기 전 그림', 'image'), ...hero('eyebrow', 'title', 'subtitle', ...FACT)],
  menu: hero('title'),
  word: [pictureOf('인물 사진'), ...hero('eyebrow', 'title', 'subtitle', 'cta_label')],
  night: [pictureOf('매장 사진'), ...hero('eyebrow', 'title', 'subtitle'), f('when', '행사 날짜와 시간', 'text', true), f('place', '오시는 곳', 'text', true), ...hero('cta_label', 'cta_url')],
  slide: hero('image', 'eyebrow', 'title', 'price', 'sale_price', 'benefit', 'period'),
  clinic: [pictureOf('원내 사진'), ...hero('eyebrow', 'title')],
  gift: TPL_BLOCK_FIELDS.event_head,
  capsule: TPL_BLOCK_FIELDS.event_head,
  clock: hero('image', 'title', 'subtitle', 'price', 'sale_price', 'benefit').concat([f('end_at', '끝나는 시각', 'date', true)], hero('cta_label', 'cta_url')),
};
/** 첫 장면 글 길이(공백 포함) — 글이 사진 위에 놓여, 넘치면 상품이나 얼굴을 덮는다 · 문구 AI 만 지킨다(담당자가 고친 글은 그대로) */
export const LOOK_COPY_MAX: Record<string, number> = { eyebrow: 16, title: 20, subtitle: 34, cta_label: 12, big: 4, n1: 12, n2: 12, n3: 12 };
/** 그 블록의 칸 — 장면이 있으면 장면 칸(편집기 · 문구 AI · 평문이 같은 표) */
export const tplFieldsOf = (block: string, look?: unknown): TplField[] => { const k = lookOf(look); return k ? TPL_LOOK_FIELDS[k] : TPL_BLOCK_FIELDS[block] || []; };

/** 마법사로만 넣는 메일 블록(§26-5 A-3) · 한 블록 판정 = 섹션에 `tpl` 이 있음 */
export function isTemplateEmail(sections: unknown): boolean {
  return Array.isArray(sections) && sections.some((x: any) => x?.type === 'tpl');
}
/** 이벤트 알림 단추 글 기본값(C-1) */
export const EVENT_NOTICE_CTA = '지금 참여하기';
export const TPL_BLOCKS = Object.keys(TPL_BLOCK_FIELDS);

export const TPL_DEFAULT_PALETTE = { bg: '#f7f5f2', ink: '#1d1c1a', sub: '#5f5b55', soft: '#ece8e2', line: '#dcd6ce' } as const;
type Pal = { bg: string; ink: string; sub: string; soft: string; line: string };

function palOf(p: unknown): Pal {
  const o = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
  const d = TPL_DEFAULT_PALETTE;
  return { bg: safeColor(o.bg, d.bg), ink: safeColor(o.ink, d.ink), sub: safeColor(o.sub, d.sub), soft: safeColor(o.soft, d.soft), line: safeColor(o.line, d.line) };
}
const isDark = (hex: string) => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255 < 0.45;
};
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
/** 가격 · 할인율 한 덩어리 = 숫자 가운데서 줄이 꺾이지 않는다(폭 320 · 두 칸 카드) · 덩어리 사이에서만 꺾인다 */
const NOWRAP = 'display:inline-block;white-space:nowrap;';
const won = (v: unknown) => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) && n > 0 ? `${Math.round(n).toLocaleString('ko-KR')}원` : ''; };
/** 있는 값끼리만 구분점으로 잇는다(빈 이름표 · 남는 구분점 0) */
export const joinPresent = (parts: string[], sep = ' · ') => parts.filter((x) => x !== '').join(sep);

function btn(label: string, url: string, big: boolean): string {
  if (!label) return '';
  return `<a href="${safeUrl(url || '#')}" target="_blank" rel="noopener" class="dm-cta dm-cta-primary" style="display:block;width:100%;box-sizing:border-box;text-align:center;padding:${big ? 18 : 15}px 16px;border-radius:14px;background:var(--dm-primary,#111);color:var(--dm-primary-contrast,#fff);font-weight:800;font-size:${big ? 18 : 16}px;text-decoration:none">${escapeHtml(label)}</a>`;
}
function img(src: unknown, alt: string, style: string): string {
  const u = s(src);
  if (!u) return '';
  return `<img src="${safeUrl(u)}" alt="${escapeHtml(alt)}" loading="lazy" style="display:block;${style}"/>`;
}

type Ctx = { pal: Pal; senior: boolean; f: Record<string, unknown> };
/** 가격 줄(정가 · 판매가) · 혜택 · 기간 칩 — 사진 첫 화면 · 포스터 첫 화면이 같은 그림 */
function priceRowOf(c: Ctx): string {
  const t = T(c);
  const price = won(c.f.price), sale = won(c.f.sale_price);
  return sale && price && sale !== price
    ? `<div style="margin-top:14px;font-variant-numeric:tabular-nums"><span style="${NOWRAP}font-size:${t.small}px;color:${c.pal.sub};text-decoration:line-through;margin-right:8px">${price}</span><span style="${NOWRAP}font-size:${t.h2}px;font-weight:900;color:${c.pal.ink}">${sale}</span></div>`
    : (sale || price) ? `<div style="margin-top:14px;font-size:${t.h2}px;font-weight:900;color:${c.pal.ink}">${sale || price}</div>` : '';
}
function chipOf(c: Ctx): string {
  const chip = joinPresent([s(c.f.benefit), s(c.f.period)]);
  return chip ? `<div style="display:inline-block;margin-top:14px;padding:7px 12px;border-radius:999px;background:${c.pal.soft};font-size:${T(c).small}px;font-weight:700">${escapeHtml(chip)}</div>` : '';
}
/** 사진 칸 = 주소 글 또는 { image, caption } · 만들기는 주소 글로 넣는다(옛 렌더는 { image } 만 읽어 갤러리가 비었다) */
const galleryOf = (fields: Record<string, unknown>): Array<{ image: string; caption: string }> =>
  (Array.isArray(fields.images) ? (fields.images as unknown[]) : [])
    .map((x: any) => (typeof x === 'string' ? { image: s(x), caption: '' } : { image: s(x?.image), caption: s(x?.caption) }))
    .filter((x) => x.image)
    .slice(0, 6);
/** 이벤트 알림 단추 글(빈 칸 = 기본 글) */
const noticeLabel = (fields: Record<string, unknown>) => s(fields.cta_label) || EVENT_NOTICE_CTA;
const T = (c: Ctx) => ({ body: c.senior ? 17 : 15, small: c.senior ? 15 : 13, h1: c.senior ? 30 : 28, h2: c.senior ? 24 : 21 });

const RENDER: Record<string, (c: Ctx) => string> = {
  head(c) {
    const logo = s(c.f.logo_url);
    const name = s(c.f.brand_name);
    const plate = logo && isDark(c.pal.bg) && c.f.logo_backdrop === 'white';
    const mark = logo
      ? `<span style="display:inline-flex;align-items:center;justify-content:center;height:44px;max-width:180px;${plate ? 'padding:6px 14px;background:#fff;border-radius:999px;' : ''}">${img(logo, name || '로고', 'height:100%;max-width:100%;object-fit:contain')}</span>`
      : `<span style="font-size:20px;font-weight:900;letter-spacing:-0.02em;color:${c.pal.ink}">${escapeHtml(name || '브랜드')}</span>`;
    const site = s(c.f.website);
    return `<div style="display:flex;align-items:center;justify-content:center;height:72px;padding:0 20px;background:${c.pal.bg};border-bottom:1px solid ${c.pal.line}">${site ? `<a href="${safeUrl(site)}" target="_blank" rel="noopener" style="display:inline-flex;height:100%;align-items:center;text-decoration:none">${mark}</a>` : mark}</div>`;
  },
  hero_poster(c) {
    const poster = img(c.f.image, s(c.f.title) || s(c.f.cta_label) || '첫 화면', 'width:100%;height:auto');
    const name = s(c.f.title);
    const info = `${name ? `<div style="font-size:${T(c).h2}px;font-weight:900;line-height:1.3;letter-spacing:-0.02em;word-break:keep-all">${escapeHtml(name)}</div>` : ''}${priceRowOf(c)}${chipOf(c)}`;
    return `<div style="background:${c.pal.bg};color:${c.pal.ink}">${poster || `<div style="aspect-ratio:2/3;background:${c.pal.soft}"></div>`}${info ? `<div style="padding:20px 22px 0">${info}</div>` : ''}<div style="padding:16px 20px 24px">${btn(s(c.f.cta_label), s(c.f.cta_url), c.senior)}</div></div>`;
  },
  hero_photo(c) {
    const t = T(c);
    return `<div style="background:${c.pal.bg};color:${c.pal.ink}">
      ${img(c.f.image, s(c.f.title) || '상품 사진', 'width:100%;aspect-ratio:4/5;object-fit:cover')}
      <div style="padding:24px 22px 28px">
        ${s(c.f.eyebrow) ? `<div style="font-size:${t.small}px;font-weight:700;letter-spacing:0.08em;color:${c.pal.sub};margin-bottom:8px">${escapeHtml(s(c.f.eyebrow))}</div>` : ''}
        <div style="font-size:${t.h1}px;font-weight:900;line-height:1.25;letter-spacing:-0.02em;word-break:keep-all">${escapeHtml(s(c.f.title) || '[머리 글]')}</div>
        ${s(c.f.subtitle) ? `<div style="font-size:${t.body}px;line-height:1.6;color:${c.pal.sub};margin-top:10px;word-break:keep-all;white-space:pre-line">${escapeHtml(s(c.f.subtitle))}</div>` : ''}
        ${priceRowOf(c)}
        ${chipOf(c)}
        ${s(c.f.cta_label) ? `<div style="margin-top:20px">${btn(s(c.f.cta_label), s(c.f.cta_url), c.senior)}</div>` : ''}
      </div></div>`;
  },
  features(c) {
    const t = T(c);
    const items = [1, 2, 3].map((n) => ({ title: s(c.f[`f${n}_title`]), line: s(c.f[`f${n}_line`]), image: s(c.f[`f${n}_image`]) })).filter((x) => x.title || x.line);
    return `<div style="background:${c.pal.bg};color:${c.pal.ink};padding:32px 20px">
      ${s(c.f.title) ? `<div style="font-size:${t.h2}px;font-weight:900;text-align:center;margin-bottom:20px;word-break:keep-all">${escapeHtml(s(c.f.title))}</div>` : ''}
      ${items.map((x, i) => `<div style="background:${c.pal.soft};border-radius:18px;overflow:hidden;margin-bottom:14px">
        ${img(x.image, x.title, 'width:100%;aspect-ratio:16/10;object-fit:cover')}
        <div style="padding:18px 18px 20px"><div style="font-size:${t.small}px;font-weight:800;color:${c.pal.sub}">POINT ${i + 1}</div>
        <div style="font-size:${t.h2 - 3}px;font-weight:900;margin-top:4px;word-break:keep-all">${escapeHtml(x.title)}</div>
        ${x.line ? `<div style="font-size:${t.body}px;line-height:1.6;color:${c.pal.sub};margin-top:6px;word-break:keep-all">${escapeHtml(x.line)}</div>` : ''}</div></div>`).join('')}
    </div>`;
  },
  steps(c) {
    const t = T(c);
    const items = [1, 2, 3].map((n) => ({ title: s(c.f[`s${n}_title`]), line: s(c.f[`s${n}_line`]) })).filter((x) => x.title || x.line);
    return `<div style="background:${c.pal.bg};color:${c.pal.ink};padding:32px 20px">
      ${s(c.f.title) ? `<div style="font-size:${t.h2}px;font-weight:900;text-align:center;margin-bottom:20px">${escapeHtml(s(c.f.title))}</div>` : ''}
      ${items.map((x, i) => `<div style="display:flex;gap:14px;align-items:flex-start;padding:16px 0;border-top:1px solid ${c.pal.line}">
        <div style="flex:none;width:36px;height:36px;border-radius:50%;background:${c.pal.ink};color:${c.pal.bg};display:flex;align-items:center;justify-content:center;font-weight:900">${i + 1}</div>
        <div><div style="font-size:${t.body + 1}px;font-weight:800;word-break:keep-all">${escapeHtml(x.title)}</div>${x.line ? `<div style="font-size:${t.body}px;line-height:1.6;color:${c.pal.sub};margin-top:4px;word-break:keep-all">${escapeHtml(x.line)}</div>` : ''}</div></div>`).join('')}
    </div>`;
  },
  gallery(c) {
    const t = T(c);
    const list = galleryOf(c.f);
    return `<div style="background:${c.pal.bg};color:${c.pal.ink};padding:32px 20px">
      ${s(c.f.title) ? `<div style="font-size:${t.h2}px;font-weight:900;text-align:center">${escapeHtml(s(c.f.title))}</div>` : ''}
      ${s(c.f.subtitle) ? `<div style="font-size:${t.body}px;color:${c.pal.sub};text-align:center;margin-top:6px;line-height:1.6">${escapeHtml(s(c.f.subtitle))}</div>` : ''}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px">${list.map((x) => `<figure style="margin:0">${img(x.image, x.caption || s(c.f.title) || '사진', 'width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:14px')}${x.caption ? `<figcaption style="font-size:${t.small}px;color:${c.pal.sub};margin-top:6px;text-align:center">${escapeHtml(x.caption)}</figcaption>` : ''}</figure>`).join('')}</div>
    </div>`;
  },
  products(c) {
    const t = T(c);
    const layout = ['grid', 'big_first', 'rank', 'rows', 'timesale', 'lookbook'].includes(s(c.f.layout)) ? s(c.f.layout) : 'grid';
    const items = Array.isArray(c.f.items) ? (c.f.items as any[]).filter((x) => x && s(x.name)).slice(0, 10) : [];
    const card = (x: any, i: number, big = false) => {
      const price = won(x.price), sale = won(x.sale_price);
      const rate = price && sale && Number(String(x.sale_price).replace(/[^0-9]/g, '')) < Number(String(x.price).replace(/[^0-9]/g, ''))
        ? Math.round((1 - Number(String(x.sale_price).replace(/[^0-9]/g, '')) / Number(String(x.price).replace(/[^0-9]/g, ''))) * 100) : 0;
      // 칸 = 세로 flex · 단추 margin-top:auto = 같은 줄 칸끼리 단추 높이가 같다(상품 이름 1줄 · 2줄이 섞여도 · 1214 시세이도 덱 직원 의견)
      // ★ C220 주소가 없는 메뉴 = 링크 · 단추 없는 카드(옛 상품 모음은 주소가 꼭 있어 그대로)
      const tag = s(x.url) || c.f.no_link !== true ? 'a' : 'div';
      return `<${tag}${tag === 'a' ? ` href="${safeUrl(s(x.url) || '#')}" target="_blank" rel="noopener" data-dm-product-link` : ''} style="display:flex;flex-direction:column;text-decoration:none;color:${c.pal.ink};position:relative">
        ${layout === 'rank' ? `<span style="position:absolute;left:8px;top:8px;z-index:1;min-width:28px;height:28px;padding:0 6px;border-radius:8px;background:${c.pal.ink};color:${c.pal.bg};${i === 0 ? 'transform:scale(1.15);transform-origin:top left;' : ''}font-weight:900;font-size:14px;display:flex;align-items:center;justify-content:center">${i + 1}</span>` : ''}
        ${img(x.image, s(x.name), `width:100%;aspect-ratio:${big ? '4/3' : '1/1'};object-fit:cover;border-radius:14px;background:${c.pal.soft}`)}
        <div style="font-size:${big ? t.body + 2 : t.small + 1}px;font-weight:700;margin-top:8px;line-height:1.4;word-break:keep-all;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${escapeHtml(s(x.name))}</div>
        <div style="margin:4px 0 8px;font-variant-numeric:tabular-nums">${rate ? `<span style="${NOWRAP}color:#e5484d;font-weight:900;margin-right:4px">${rate}%</span>` : ''}<span style="${NOWRAP}font-weight:900;font-size:${big ? t.h2 - 3 : t.body}px">${sale || price}</span>${rate ? ` <span style="${NOWRAP}font-size:${t.small - 1}px;color:${c.pal.sub};text-decoration:line-through">${price}</span>` : ''}</div>
        ${tag === 'a' ? `<div class="dm-cta" style="display:block;min-height:0;margin-top:auto;padding:9px 0;border-radius:10px;background:var(--dm-primary,#111);color:var(--dm-primary-contrast,#fff);font-size:${t.small}px;font-weight:800;text-align:center">구매하기</div>` : ''}
      </${tag}>`;
    };
    let body = '';
    if (layout === 'big_first' && items.length) body = `${card(items[0], 0, true)}<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:18px">${items.slice(1).map((x, i) => card(x, i + 1)).join('')}</div>`;
    else if (layout === 'rows') {
      const groups = new Map<string, any[]>();
      for (const x of items) { const g = s(x.group) || '추천'; groups.set(g, [...(groups.get(g) || []), x]); }
      body = [...groups.entries()].map(([g, xs]) => `<div style="font-size:${t.body + 1}px;font-weight:900;margin:18px 0 10px">${escapeHtml(g)}</div><div style="display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:6px">${xs.map((x, i) => `<div style="flex:0 0 46%;scroll-snap-align:start;display:grid">${card(x, i)}</div>`).join('')}</div>`).join('');
    } else if (layout === 'lookbook') body = `${img(c.f.mood_image, s(c.f.title) || '분위기 사진', 'width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:18px;margin-bottom:18px')}<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">${items.map((x, i) => card(x, i)).join('')}</div>`;
    else body = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">${items.map((x, i) => card(x, i)).join('')}</div>`;
    const facts = joinPresent([s(c.f.benefit), s(c.f.period)]);
    const ends = layout === 'timesale' && s(c.f.ends_at) ? `<div style="display:inline-block;margin-top:10px;padding:6px 12px;border-radius:999px;background:${c.pal.ink};color:${c.pal.bg};font-size:${t.small}px;font-weight:800">${escapeHtml(dmKstDateTime(s(c.f.ends_at)))} 까지</div>` : '';
    return `<div style="background:${c.pal.bg};color:${c.pal.ink};padding:32px 18px">
      <div style="text-align:center;margin-bottom:20px">
        <div style="font-size:${t.h1 - 2}px;font-weight:900;letter-spacing:-0.02em;word-break:keep-all">${escapeHtml(s(c.f.title) || '[기획전 제목]')}</div>
        ${s(c.f.subtitle) ? `<div style="font-size:${t.body}px;color:${c.pal.sub};margin-top:8px;line-height:1.6;word-break:keep-all">${escapeHtml(s(c.f.subtitle))}</div>` : ''}
        ${facts ? `<div style="display:inline-block;margin-top:12px;padding:7px 12px;border-radius:999px;background:${c.pal.soft};font-size:${t.small}px;font-weight:800">${escapeHtml(facts)}</div>` : ''}
        ${ends}
      </div>${body}</div>`;
  },
  cta(c) {
    const t = T(c);
    const line = joinPresent([s(c.f.benefit), s(c.f.period)]);
    if (!line && !s(c.f.cta_label)) return `<div style="height:8px;background:${c.pal.bg}"></div>`;
    return `<div style="background:${c.pal.soft};color:${c.pal.ink};padding:28px 20px;text-align:center">
      ${line ? `<div style="font-size:${t.body + 1}px;font-weight:800;margin-bottom:16px;word-break:keep-all">${escapeHtml(line)}</div>` : ''}
      ${btn(s(c.f.cta_label), s(c.f.cta_url), true)}</div>`;
  },
  event_head(c) {
    const t = T(c);
    const prizes = Array.isArray(c.f.prizes) ? (c.f.prizes as any[]).filter((x) => x && s(x.name)).slice(0, 6) : [];
    return `${img(c.f.image, s(c.f.title) || '이벤트', 'width:100%;aspect-ratio:4/3;object-fit:cover')}<div style="background:${c.pal.bg};color:${c.pal.ink};padding:36px 20px 20px;text-align:center">
      <div style="font-size:${t.small}px;font-weight:800;letter-spacing:0.12em;color:${c.pal.sub}">EVENT</div>
      <div style="font-size:${t.h1}px;font-weight:900;line-height:1.25;margin-top:8px;word-break:keep-all">${escapeHtml(s(c.f.title) || '[이벤트 제목]')}</div>
      ${s(c.f.subtitle) ? `<div style="font-size:${t.body}px;color:${c.pal.sub};margin-top:10px;line-height:1.6;word-break:keep-all;white-space:pre-line">${escapeHtml(s(c.f.subtitle))}</div>` : ''}
      ${s(c.f.period) ? `<div style="display:inline-block;margin-top:14px;padding:7px 12px;border-radius:999px;background:${c.pal.soft};font-size:${t.small}px;font-weight:700">${escapeHtml(s(c.f.period))}</div>` : ''}
      ${prizes.length ? `<div style="display:grid;grid-template-columns:repeat(${Math.min(prizes.length, 3)},1fr);gap:10px;margin-top:20px">${prizes.map((x) => `<div style="background:${c.pal.soft};border-radius:14px;padding:12px 8px">${img(x.image, s(x.name), 'width:100%;aspect-ratio:1/1;object-fit:contain;margin-bottom:6px')}<div style="font-size:${t.small}px;font-weight:800;word-break:keep-all">${escapeHtml(s(x.name))}</div>${Number(x.count) > 0 ? `<div style="font-size:${t.small - 1}px;color:${c.pal.sub};margin-top:2px">${Math.floor(Number(x.count))}명</div>` : ''}</div>`).join('')}</div>` : ''}
    </div>`;
  },
  frame(c) {
    const t = T(c);
    const v = (k: string) => s(c.f[k]);
    const L = frameFooterLines(c, 'dm');
    const logo = v('logo_url');
    const row = (html: string, extra = '') => (html ? `<div style="margin-top:8px;${extra}">${html}</div>` : '');
    return `<div style="background:${c.pal.ink};color:${c.pal.bg};padding:28px 22px 32px;font-size:${t.small - 1}px;line-height:1.7">
      <div style="display:flex;align-items:center;gap:10px">${logo ? `<span style="display:inline-flex;align-items:center;height:28px;max-width:120px;${c.f.logo_backdrop === 'white' ? 'padding:4px 10px;background:#fff;border-radius:999px;' : ''}">${img(logo, v('brand_name') || '로고', 'height:100%;max-width:100%;object-fit:contain')}</span>` : ''}${v('brand_name') ? `<span style="font-weight:800;font-size:${t.small}px">${escapeHtml(v('brand_name'))}</span>` : ''}</div>
      ${row(L.contact, `font-size:${t.small}px`)}
      ${row(L.legal, 'opacity:.78')}
      ${row(L.address, 'opacity:.78')}
      ${row(L.links, 'opacity:.9')}
      ${row(L.optout, 'opacity:.7')}
    </div>`;
  },
  // ★ 1206 §26-5 C-1 이벤트 알림(DM 판 = 같은 글 · 메일 판은 EMAIL_RENDER) · 단추 = 공개 링크
  event_notice(c) {
    const t = T(c);
    const code = s(c.f.event_dm_code);
    return `<div style="background:${c.pal.bg};color:${c.pal.ink};padding:36px 20px 28px;text-align:center">
      <div style="font-size:${t.small}px;font-weight:800;letter-spacing:0.12em;color:${c.pal.sub}">EVENT</div>
      <div style="font-size:${t.h1}px;font-weight:900;line-height:1.25;margin-top:8px;word-break:keep-all">${escapeHtml(s(c.f.title) || '[이벤트 제목]')}</div>
      ${s(c.f.subtitle) ? `<div style="font-size:${t.body}px;color:${c.pal.sub};margin-top:10px;line-height:1.6;word-break:keep-all;white-space:pre-line">${escapeHtml(s(c.f.subtitle))}</div>` : ''}
      ${s(c.f.period) ? `<div style="display:inline-block;margin-top:14px;padding:7px 12px;border-radius:999px;background:${c.pal.soft};font-size:${t.small}px;font-weight:700">${escapeHtml(s(c.f.period))}</div>` : ''}
      ${img(c.f.image, s(c.f.title) || '이벤트', 'width:100%;margin-top:20px;border-radius:18px')}
      <div style="margin-top:20px">${btn(noticeLabel(c.f), code ? dmRecipientLink(code, 'public') : '', true)}</div>
    </div>`;
  },
};

/** 꼬리 줄 한 곳(J-4 · §26-5 ⑥) — DM = 080 · 수신거부 줄 포함 · 메일 = 그 줄 0(메일 수신거부 = 발송 엔진의 법정 꼬리 한 길) */
function frameFooterLines(c: Ctx, channel: 'dm' | 'email'): { contact: string; legal: string; address: string; links: string; optout: string } {
  const v = (k: string) => s(c.f[k]);
  const phone = v('cs_phone');
  const legal = joinPresent([
    v('company_name') && `상호 ${v('company_name')}`, v('ceo_name') && `대표 ${v('ceo_name')}`,
    v('business_number') && `사업자등록번호 ${v('business_number')}`, v('mail_order_no') && `통신판매업 ${v('mail_order_no')}`,
  ].map((x) => x || ''));
  const links = [
    v('email') ? `<a href="mailto:${escapeHtml(v('email'))}" style="color:inherit">${escapeHtml(v('email'))}</a>` : '',
    v('website') ? `<a href="${safeUrl(v('website'))}" target="_blank" rel="noopener" style="color:inherit">홈페이지</a>` : '',
    v('instagram') ? `<a href="${safeUrl(v('instagram'))}" target="_blank" rel="noopener" style="color:inherit">인스타그램</a>` : '',
    v('youtube') ? `<a href="${safeUrl(v('youtube'))}" target="_blank" rel="noopener" style="color:inherit">유튜브</a>` : '',
    v('kakao') ? `<a href="${safeUrl(v('kakao'))}" target="_blank" rel="noopener" style="color:inherit">카카오톡 채널</a>` : '',
  ];
  return {
    contact: joinPresent([phone ? `고객센터 <a href="tel:${escapeHtml(phone.replace(/[^0-9+]/g, ''))}" style="color:inherit;font-weight:800">${escapeHtml(phone)}</a>` : '', escapeHtml(v('cs_hours'))]),
    legal: escapeHtml(legal),
    address: escapeHtml(v('address')),
    links: joinPresent(links),
    optout: channel === 'dm' ? joinPresent([v('opt080') && `무료수신거부 ${escapeHtml(v('opt080'))}`, '<a href="/api/unsubscribes/form" target="_blank" style="color:inherit;text-decoration:underline">수신거부</a>']) : '',
  };
}

// ── ★ 1206 §26-5 A 메일 판 렌더 — 같은 칸 = 같은 글(계약 시험) · 표 배치 · 인라인 스타일 · 폭 600 · 움직임 · 스크립트 0 · 그림마다 alt ──
export interface TplEmailCtx {
  /** 회사 주색 단추(메일 렌더러의 불릿프루프 단추 · 아웃룩 VML 포함) — 주색은 단추에만 */
  button: (label: string, url: string) => string;
  primary: string;
  /** 그림 절대 주소(메일 앱은 상대 주소를 못 엶) */
  abs: (src: string) => string;
  /** 이벤트 DM 링크 — 받는 분마다(발송) · 없으면 시험 링크(저장 · 미리보기 · 시험 발송 · C-4) */
  link?: (dmId: string, dmCode: string) => string;
}
type ECtx = Ctx & { e: TplEmailCtx };
const TD = (bg: string, ink: string, pad: string, extra = '') => `<tr><td style="background:${bg};color:${ink};padding:${pad};${extra}">`;
function eimg(c: ECtx, src: unknown, alt: string, width: number, extra = ''): string {
  const u = s(src);
  if (!u) return '';
  return `<img src="${safeUrl(c.e.abs(u))}" alt="${escapeHtml(alt)}" width="${width}" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;${extra}"/>`;
}
const ebtn = (c: ECtx, label: string, url: string) => (label ? c.e.button(label, url) : '');
/** 두 칸 표(B 가로 넘김 · 그리드 = 메일은 두 칸 그리드 · A-5) — 칸 폭 = 퍼센트라 320 ~ 600 어디서도 가로 넘침 0
 *  feet = 칸마다 밑줄(단추) · 있으면 줄마다 따로 한 행 = 같은 줄 두 칸의 단추 높이가 같다(메일 앱은 flex 를 못 믿는다 · 1214) */
function twoCol(cells: string[], feet?: string[]): string {
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 2) {
    if (!feet) {
      rows.push(`<tr><td width="50%" valign="top" style="width:50%;padding:0 6px 14px 0">${cells[i]}</td><td width="50%" valign="top" style="width:50%;padding:0 0 14px 6px">${cells[i + 1] || ''}</td></tr>`);
      continue;
    }
    rows.push(`<tr><td width="50%" valign="top" style="width:50%;padding:0 6px 0 0">${cells[i]}</td><td width="50%" valign="top" style="width:50%;padding:0 0 0 6px">${cells[i + 1] || ''}</td></tr>`);
    rows.push(`<tr><td width="50%" valign="top" style="width:50%;padding:0 6px 14px 0">${feet[i]}</td><td width="50%" valign="top" style="width:50%;padding:0 0 14px 6px">${feet[i + 1] || ''}</td></tr>`);
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed">${rows.join('')}</table>`;
}
function eHeroText(c: ECtx): string {
  const t = T(c);
  const price = won(c.f.price), sale = won(c.f.sale_price);
  const priceRow = sale && price && sale !== price
    ? `<div style="margin-top:14px"><span style="${NOWRAP}font-size:${t.small}px;color:${c.pal.sub};text-decoration:line-through;margin-right:8px">${price}</span><span style="${NOWRAP}font-size:${t.h2}px;font-weight:900;color:${c.pal.ink}">${sale}</span></div>`
    : (sale || price) ? `<div style="margin-top:14px;font-size:${t.h2}px;font-weight:900;color:${c.pal.ink}">${sale || price}</div>` : '';
  const chip = joinPresent([s(c.f.benefit), s(c.f.period)]);
  return `${s(c.f.eyebrow) ? `<div style="font-size:${t.small}px;font-weight:700;letter-spacing:0.08em;color:${c.pal.sub};margin-bottom:8px">${escapeHtml(s(c.f.eyebrow))}</div>` : ''}
      <div style="font-size:${t.h1}px;font-weight:900;line-height:1.25;letter-spacing:-0.02em;word-break:keep-all">${escapeHtml(s(c.f.title) || '[머리 글]')}</div>
      ${s(c.f.subtitle) ? `<div style="font-size:${t.body}px;line-height:1.6;color:${c.pal.sub};margin-top:10px;word-break:keep-all">${escapeHtml(s(c.f.subtitle)).replace(/\n/g, '<br>')}</div>` : ''}
      ${priceRow}
      ${chip ? `<div style="display:inline-block;margin-top:14px;padding:7px 12px;border-radius:999px;background:${c.pal.soft};font-size:${t.small}px;font-weight:700">${escapeHtml(chip)}</div>` : ''}
      ${s(c.f.cta_label) ? `<div style="margin-top:20px">${ebtn(c, s(c.f.cta_label), s(c.f.cta_url))}</div>` : ''}`;
}

const EMAIL_RENDER: Record<string, (c: ECtx) => string> = {
  head(c) {
    const logo = s(c.f.logo_url);
    const name = s(c.f.brand_name);
    const plate = logo && isDark(c.pal.bg) && c.f.logo_backdrop === 'white';
    const mark = logo
      ? `<img src="${safeUrl(c.e.abs(logo))}" alt="${escapeHtml(name || '로고')}" height="40" style="display:inline-block;height:40px;width:auto;max-width:180px;border:0;${plate ? 'padding:6px 14px;background:#fff;border-radius:999px;' : ''}"/>`
      : `<span style="font-size:20px;font-weight:900;letter-spacing:-0.02em;color:${c.pal.ink}">${escapeHtml(name || '브랜드')}</span>`;
    const site = s(c.f.website);
    return `${TD(c.pal.bg, c.pal.ink, '16px 20px', `text-align:center;border-bottom:1px solid ${c.pal.line}`)}${site ? `<a href="${safeUrl(site)}" target="_blank" style="text-decoration:none">${mark}</a>` : mark}</td></tr>`;
  },
  // 메일 판 A 첫 화면 = 사진 첫 화면(⑤ · 포스터 = 그림 속 글) — 포스터 칸이 와도 사진 첫 화면 꼴로 그림
  hero_poster(c) { return EMAIL_RENDER.hero_photo(c); },
  hero_photo(c) {
    return `${TD(c.pal.bg, c.pal.ink, '0')}${eimg(c, c.f.image, s(c.f.title) || '상품 사진', 600)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:24px 22px 28px;color:${c.pal.ink}">${eHeroText(c)}</td></tr></table></td></tr>`;
  },
  features(c) {
    const t = T(c);
    const items = [1, 2, 3].map((n) => ({ title: s(c.f[`f${n}_title`]), line: s(c.f[`f${n}_line`]), image: s(c.f[`f${n}_image`]) })).filter((x) => x.title || x.line);
    return `${TD(c.pal.bg, c.pal.ink, '32px 20px')}
      ${s(c.f.title) ? `<div style="font-size:${t.h2}px;font-weight:900;text-align:center;margin-bottom:20px;word-break:keep-all">${escapeHtml(s(c.f.title))}</div>` : ''}
      ${items.map((x, i) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:0;margin-bottom:14px"><tr><td style="background:${c.pal.soft};border-radius:18px;overflow:hidden">
        ${eimg(c, x.image, x.title || `POINT ${i + 1}`, 560, 'border-radius:18px 18px 0 0')}
        <div style="padding:18px 18px 20px"><div style="font-size:${t.small}px;font-weight:800;color:${c.pal.sub}">POINT ${i + 1}</div>
        <div style="font-size:${t.h2 - 3}px;font-weight:900;margin-top:4px;word-break:keep-all">${escapeHtml(x.title)}</div>
        ${x.line ? `<div style="font-size:${t.body}px;line-height:1.6;color:${c.pal.sub};margin-top:6px;word-break:keep-all">${escapeHtml(x.line)}</div>` : ''}</div></td></tr></table>`).join('')}
    </td></tr>`;
  },
  steps(c) {
    const t = T(c);
    const items = [1, 2, 3].map((n) => ({ title: s(c.f[`s${n}_title`]), line: s(c.f[`s${n}_line`]) })).filter((x) => x.title || x.line);
    return `${TD(c.pal.bg, c.pal.ink, '32px 20px')}
      ${s(c.f.title) ? `<div style="font-size:${t.h2}px;font-weight:900;text-align:center;margin-bottom:20px">${escapeHtml(s(c.f.title))}</div>` : ''}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${items.map((x, i) => `<tr>
        <td width="50" valign="top" style="width:50px;padding:16px 14px 16px 0;border-top:1px solid ${c.pal.line}"><div style="width:36px;height:36px;line-height:36px;border-radius:18px;background:${c.pal.ink};color:${c.pal.bg};text-align:center;font-weight:900">${i + 1}</div></td>
        <td valign="top" style="padding:16px 0;border-top:1px solid ${c.pal.line}"><div style="font-size:${t.body + 1}px;font-weight:800;word-break:keep-all">${escapeHtml(x.title)}</div>${x.line ? `<div style="font-size:${t.body}px;line-height:1.6;color:${c.pal.sub};margin-top:4px;word-break:keep-all">${escapeHtml(x.line)}</div>` : ''}</td></tr>`).join('')}</table>
    </td></tr>`;
  },
  gallery(c) {
    const t = T(c);
    const list = galleryOf(c.f);
    return `${TD(c.pal.bg, c.pal.ink, '32px 20px')}
      ${s(c.f.title) ? `<div style="font-size:${t.h2}px;font-weight:900;text-align:center">${escapeHtml(s(c.f.title))}</div>` : ''}
      ${s(c.f.subtitle) ? `<div style="font-size:${t.body}px;color:${c.pal.sub};text-align:center;margin-top:6px;line-height:1.6">${escapeHtml(s(c.f.subtitle))}</div>` : ''}
      <div style="margin-top:18px">${twoCol(list.map((x) => `${eimg(c, x.image, x.caption || s(c.f.title) || '사진', 274, 'border-radius:14px')}${x.caption ? `<div style="font-size:${t.small}px;color:${c.pal.sub};margin-top:6px;text-align:center">${escapeHtml(x.caption)}</div>` : ''}`))}</div>
    </td></tr>`;
  },
  products(c) {
    const t = T(c);
    const layout = ['grid', 'big_first', 'rank', 'rows', 'timesale', 'lookbook'].includes(s(c.f.layout)) ? s(c.f.layout) : 'grid';
    const items = Array.isArray(c.f.items) ? (c.f.items as any[]).filter((x) => x && s(x.name)).slice(0, 10) : [];
    const card = (x: any, i: number, big = false) => {
      const price = won(x.price), sale = won(x.sale_price);
      const rate = price && sale && Number(String(x.sale_price).replace(/[^0-9]/g, '')) < Number(String(x.price).replace(/[^0-9]/g, ''))
        ? Math.round((1 - Number(String(x.sale_price).replace(/[^0-9]/g, '')) / Number(String(x.price).replace(/[^0-9]/g, ''))) * 100) : 0;
      const href = safeUrl(s(x.url) || '#');
      const open = !s(x.url) && c.f.no_link === true ? 'div' : '';   // ★ C220 주소가 없는 메뉴 = 링크 · 단추 없는 카드
      // 칸 = 위(그림 · 이름 · 가격) + 밑(단추) 두 덩어리 · 두 칸 표가 밑을 줄마다 따로 한 행에 둔다(twoCol feet)
      return {
        top: `<${open || `a href="${href}" target="_blank"`} style="display:block;text-decoration:none;color:${c.pal.ink}">
        ${layout === 'rank' ? `<div style="display:inline-block;min-width:28px;height:28px;line-height:28px;padding:0 6px;margin-bottom:6px;border-radius:8px;background:${c.pal.ink};color:${c.pal.bg};font-weight:900;font-size:14px;text-align:center">${i + 1}</div>` : ''}
        ${eimg(c, x.image, s(x.name), big ? 560 : 274, `border-radius:14px;background:${c.pal.soft}`)}
        <div style="font-size:${big ? t.body + 2 : t.small + 1}px;font-weight:700;margin-top:8px;line-height:1.4;word-break:keep-all">${escapeHtml(s(x.name))}</div>
        <div style="margin-top:4px">${rate ? `<span style="${NOWRAP}color:#e5484d;font-weight:900;margin-right:4px">${rate}%</span>` : ''}<span style="${NOWRAP}font-weight:900;font-size:${big ? t.h2 - 3 : t.body}px">${sale || price}</span>${rate ? ` <span style="${NOWRAP}font-size:${t.small - 1}px;color:${c.pal.sub};text-decoration:line-through">${price}</span>` : ''}</div>
      </${open || 'a'}>`,
        // 단추만 따로 링크가 되므로 링크 이름에 상품명을 싣는다(화면낭독기 링크 목록에서 「구매하기」 여섯 개가 구분되게)
        foot: open ? '' : `<a href="${href}" target="_blank" aria-label="${escapeHtml(`${s(x.name)} 구매하기`)}" style="display:block;text-decoration:none;color:${c.pal.ink}"><div style="margin-top:8px;padding:9px 0;border-radius:10px;background:${c.e.primary};color:#ffffff;font-size:${t.small}px;font-weight:800;text-align:center">구매하기</div></a>`,
      };
    };
    const grid = (xs: any[], from = 0) => { const cs = xs.map((x, i) => card(x, i + from)); return twoCol(cs.map((k) => k.top), cs.map((k) => k.foot)); };
    let body = '';
    if (layout === 'big_first' && items.length) { const k = card(items[0], 0, true); body = `<div style="margin-bottom:18px">${k.top}${k.foot}</div>${grid(items.slice(1), 1)}`; }
    else if (layout === 'rows') {
      const groups = new Map<string, any[]>();
      for (const x of items) { const g = s(x.group) || '추천'; groups.set(g, [...(groups.get(g) || []), x]); }
      body = [...groups.entries()].map(([g, xs]) => `<div style="font-size:${t.body + 1}px;font-weight:900;margin:18px 0 10px">${escapeHtml(g)}</div>${grid(xs)}`).join('');
    } else if (layout === 'lookbook') body = `${eimg(c, c.f.mood_image, s(c.f.title) || '분위기 사진', 564, 'border-radius:18px;margin-bottom:18px')}${grid(items)}`;
    else body = grid(items);
    const facts = joinPresent([s(c.f.benefit), s(c.f.period)]);
    const ends = layout === 'timesale' && s(c.f.ends_at) ? `<div style="display:inline-block;margin-top:10px;padding:6px 12px;border-radius:999px;background:${c.pal.ink};color:${c.pal.bg};font-size:${t.small}px;font-weight:800">${escapeHtml(dmKstDateTime(s(c.f.ends_at)))} 까지</div>` : '';
    return `${TD(c.pal.bg, c.pal.ink, '32px 18px')}
      <div style="text-align:center;margin-bottom:20px">
        <div style="font-size:${t.h1 - 2}px;font-weight:900;letter-spacing:-0.02em;word-break:keep-all">${escapeHtml(s(c.f.title) || '[기획전 제목]')}</div>
        ${s(c.f.subtitle) ? `<div style="font-size:${t.body}px;color:${c.pal.sub};margin-top:8px;line-height:1.6;word-break:keep-all">${escapeHtml(s(c.f.subtitle))}</div>` : ''}
        ${facts ? `<div style="display:inline-block;margin-top:12px;padding:7px 12px;border-radius:999px;background:${c.pal.soft};font-size:${t.small}px;font-weight:800">${escapeHtml(facts)}</div>` : ''}
        ${ends}
      </div>${body}</td></tr>`;
  },
  cta(c) {
    const t = T(c);
    const line = joinPresent([s(c.f.benefit), s(c.f.period)]);
    if (!line && !s(c.f.cta_label)) return '';
    return `${TD(c.pal.soft, c.pal.ink, '28px 20px', 'text-align:center')}
      ${line ? `<div style="font-size:${t.body + 1}px;font-weight:800;margin-bottom:16px;word-break:keep-all">${escapeHtml(line)}</div>` : ''}
      ${ebtn(c, s(c.f.cta_label), s(c.f.cta_url))}</td></tr>`;
  },
  // 메일 안 놀이 0(③) — 이벤트 머리 = 글만(확률 · 경품 수량 0)
  event_head(c) {
    const t = T(c);
    return `${TD(c.pal.bg, c.pal.ink, '36px 20px 20px', 'text-align:center')}
      <div style="font-size:${t.small}px;font-weight:800;letter-spacing:0.12em;color:${c.pal.sub}">EVENT</div>
      <div style="font-size:${t.h1}px;font-weight:900;line-height:1.25;margin-top:8px;word-break:keep-all">${escapeHtml(s(c.f.title) || '[이벤트 제목]')}</div>
      ${s(c.f.subtitle) ? `<div style="font-size:${t.body}px;color:${c.pal.sub};margin-top:10px;line-height:1.6;word-break:keep-all">${escapeHtml(s(c.f.subtitle)).replace(/\n/g, '<br>')}</div>` : ''}
      ${s(c.f.period) ? `<div style="display:inline-block;margin-top:14px;padding:7px 12px;border-radius:999px;background:${c.pal.soft};font-size:${t.small}px;font-weight:700">${escapeHtml(s(c.f.period))}</div>` : ''}
    </td></tr>`;
  },
  // C-1 알림 블록 = 머리 글 · 기간 · 놀이 정지 그림 · [지금 참여하기](받는 분마다 링크 · 없으면 시험 링크)
  event_notice(c) {
    const t = T(c);
    const id = s(c.f.event_dm_id), code = s(c.f.event_dm_code);
    const url = code ? (c.e.link ? c.e.link(id, code) : dmRecipientLink(code, 'test')) : '';
    return `${TD(c.pal.bg, c.pal.ink, '36px 20px 28px', 'text-align:center')}
      <div style="font-size:${t.small}px;font-weight:800;letter-spacing:0.12em;color:${c.pal.sub}">EVENT</div>
      <div style="font-size:${t.h1}px;font-weight:900;line-height:1.25;margin-top:8px;word-break:keep-all">${escapeHtml(s(c.f.title) || '[이벤트 제목]')}</div>
      ${s(c.f.subtitle) ? `<div style="font-size:${t.body}px;color:${c.pal.sub};margin-top:10px;line-height:1.6;word-break:keep-all">${escapeHtml(s(c.f.subtitle)).replace(/\n/g, '<br>')}</div>` : ''}
      ${s(c.f.period) ? `<div style="display:inline-block;margin-top:14px;padding:7px 12px;border-radius:999px;background:${c.pal.soft};font-size:${t.small}px;font-weight:700">${escapeHtml(s(c.f.period))}</div>` : ''}
      ${eimg(c, c.f.image, s(c.f.title) || '이벤트', 560, 'margin:20px auto 0;border-radius:18px')}
      <div style="margin-top:20px">${ebtn(c, noticeLabel(c.f), url)}</div>
    </td></tr>`;
  },
  frame(c) {
    const t = T(c);
    const v = (k: string) => s(c.f[k]);
    const L = frameFooterLines(c, 'email');
    const logo = v('logo_url');
    const row = (html: string, extra = '') => (html ? `<div style="margin-top:8px;${extra}">${html}</div>` : '');
    return `${TD(c.pal.ink, c.pal.bg, '28px 22px 32px', `font-size:${t.small - 1}px;line-height:1.7`)}
      <div>${logo ? `<img src="${safeUrl(c.e.abs(logo))}" alt="${escapeHtml(v('brand_name') || '로고')}" height="28" style="display:inline-block;vertical-align:middle;height:28px;width:auto;max-width:120px;border:0;margin-right:10px;${c.f.logo_backdrop === 'white' ? 'padding:4px 10px;background:#fff;border-radius:999px;' : ''}"/>` : ''}${v('brand_name') ? `<span style="vertical-align:middle;font-weight:800;font-size:${t.small}px">${escapeHtml(v('brand_name'))}</span>` : ''}</div>
      ${row(L.contact, `font-size:${t.small}px`)}
      ${row(L.legal, 'opacity:.78')}
      ${row(L.address, 'opacity:.78')}
      ${row(L.links, 'opacity:.9')}
    </td></tr>`;
  },
};

/** `tpl` 섹션의 메일 판(모르는 블록 = 빈 행 · 지금 메일에 닿지 않음) */
export function renderTplBlockEmail(props: any, e: TplEmailCtx): string {
  const block = s(props?.block);
  const fn = Object.prototype.hasOwnProperty.call(EMAIL_RENDER, block) ? EMAIL_RENDER[block] : null;
  if (!fn) return '';
  const fields = props?.fields && typeof props.fields === 'object' ? props.fields : {};
  return fn({ pal: palOf(props?.palette), senior: props?.age === 'senior', f: fields, e });
}

/** 평문(그림을 끈 메일 앱 · 텍스트 본문 · C-4) — 칸 표 순서의 글 칸 + 단추 「글 주소」 · 링크 = 받는 분마다(없으면 시험 링크) */
export function tplEmailText(props: any, link?: (dmId: string, dmCode: string) => string, withLinks = true): string[] {
  const block = s(props?.block);
  const f0 = props?.fields && typeof props.fields === 'object' ? (props.fields as Record<string, unknown>) : {};
  const out: string[] = [];
  const push = (v: unknown) => { const x = s(v); if (x) out.push(x); };
  for (const fd of TPL_BLOCK_FIELDS[block] || []) {
    if (fd.kind === 'image' || fd.kind === 'url' || fd.id === 'cta_label') continue;
    if (fd.kind === 'price') { push(won(f0[fd.id])); continue; }
    if (fd.kind === 'date') { if (s(f0[fd.id])) push(`${dmKstDateTime(s(f0[fd.id]))} 까지`); continue; }
    push(f0[fd.id]);
  }
  if (block === 'products' && Array.isArray(f0.items)) {
    for (const x of (f0.items as any[]).filter((y) => y && s(y.name)).slice(0, 10)) out.push(joinPresent([s(x.name), won(x.sale_price) || won(x.price), withLinks ? s(x.url) : '']));
  }
  if (block === 'frame') {
    const v = (k: string) => s(f0[k]);
    push(joinPresent([v('cs_phone') && `고객센터 ${v('cs_phone')}`, v('cs_hours')]));
    push(joinPresent([v('company_name') && `상호 ${v('company_name')}`, v('ceo_name') && `대표 ${v('ceo_name')}`, v('business_number') && `사업자등록번호 ${v('business_number')}`, v('mail_order_no') && `통신판매업 ${v('mail_order_no')}`].map((x) => x || '')));
    push(v('address'));
  }
  const label = block === 'event_notice' ? noticeLabel(f0) : s(f0.cta_label);
  if (label) {
    const code = s(f0.event_dm_code);
    const url = block === 'event_notice' ? (code ? (link ? link(s(f0.event_dm_id), code) : dmRecipientLink(code, 'test')) : '') : s(f0.cta_url);
    out.push(withLinks && url ? `${label} ${url}` : label);
  }
  return out;
}

/** `tpl` 섹션 렌더(모르는 블록 = 빈 칸 · 지금 섹션에 닿지 않음) */
export function renderTplBlock(props: any): string {
  const block = s(props?.block);
  const fn = Object.prototype.hasOwnProperty.call(RENDER, block) ? RENDER[block] : null;
  if (!fn) return `<div class="dm-section dm-tpl" style="padding:24px;text-align:center;color:#999">[템플릿 블록]</div>`;
  const fields = props?.fields && typeof props.fields === 'object' ? props.fields : {};
  const senior = props?.age === 'senior';
  // ★ C220 첫 장면(look) = 그 장면 그림 · 이름 모를 값 = 지금 블록 그대로
  const look = block === 'hero_photo' || block === 'event_head' ? renderLook({ fields, palette: props?.palette, age: props?.age }) : null;
  if (look) return `<div class="dm-section dm-tpl" data-tpl-block="${escapeHtml(block)}" data-tpl-look="${escapeHtml(s(fields.look))}">${look}</div>`;
  // 움직임 = CSS 만 · 위치만 움직이고 투명도는 건드리지 않음(처음 그림이 다 보임 · 0-⑤) · 움직임 끔 설정 = 멈춤 · 50대 이상 단계 = 움직임 0(0-⑦)
  const motion = senior ? '' : `<style>@keyframes dmTplRise{from{transform:translateY(10px) scale(.985)}to{transform:none}}.dm-tpl-m img{animation:dmTplRise .7s ease-out both}@media (prefers-reduced-motion:reduce){.dm-tpl-m img{animation:none}}</style>`;
  return `<div class="dm-section dm-tpl${senior ? '' : ' dm-tpl-m'}" data-tpl-block="${escapeHtml(block)}">${motion}${fn({ pal: palOf(props?.palette), senior, f: fields })}</div>`;
}

/**
 * 그리기 문(/tpl-render)의 답 하나 — 편집 화면은 props 를 `{ props }` 로 감싸 보낸다(tpl-api.ts:renderTpl) · 감싸지 않은 꼴도 받음.
 * ★ 1229 옛: 라우트가 감싸지 않은 꼴만 읽어 템플릿 블록의 고칠 칸이 0개 · 버전 기록과 블록 조립 화면에는 「[템플릿 블록]」 글자만(12-07 부터 · 가운데 휴대폰 미리보기는 다른 문이라 정상).
 */
export function tplRenderOf(body: any): { html: string; fields: TplField[] } {
  const p = body?.props && typeof body.props === 'object' ? body.props : body;
  // ★ C220 장면의 놀이 · 접수 판(skin)도 서버가 그린 그대로 편집 화면에 보인다
  if (['roulette', 'survey', 'limited_quantity'].includes(s(body?.type)) && p?.skin) return { html: renderSection({ id: 'preview', type: body.type, order: 0, visible: true, props: p } as any, {}), fields: [] };
  return { html: renderTplBlock(p), fields: tplFieldsOf(s(p?.block), p?.fields?.look) };
}
