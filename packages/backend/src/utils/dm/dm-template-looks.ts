/**
 * dm-template-looks.ts — 템플릿 첫 장면 17가지 그리기 한 곳(★ 1230 C220 · 설계서 docs/2026-12-29-c220-template-looks-design.md §2 · §3)
 *
 * - 장면 = `tpl` 섹션(hero_photo · event_head)의 fields.look 값 하나 · 겉그림 = 기능 섹션(roulette · survey · limited_quantity)의 props.skin.look.
 *   이름 모를 값 = 지금 그림 그대로(앞 판으로 되돌려도 DM 이 비지 않는다).
 * - 높이 = 화면 폭의 비율(vh 0 · 미리보기 틀이 문서 높이로 자라기 때문) · 글자 = 폭 비율에 위아래 한계 · 줄바꿈 = 낱말 단위.
 * - 스크립트 0(눌러 고르기 = 라디오 + :checked · 시계 = 지금 시계 스크립트 · 밀기만 dm-viewer 의 작은 스크립트) · 투명으로 시작하는 움직임 0.
 */
import { escapeHtml, safeUrl, safeColor } from './dm-section-renderer';
import { isSlotSurvey, recipientsOnly, slotOpen } from './dm-interaction-core';

export const TPL_LOOKS = ['float', 'cover', 'texture', 'shelf', 'film', 'colors', 'through', 'trio', 'video', 'menu', 'word', 'night', 'slide', 'clinic', 'gift', 'capsule', 'clock'] as const;
export type TplLook = (typeof TPL_LOOKS)[number];
export const lookOf = (v: unknown): TplLook | null => ((TPL_LOOKS as readonly string[]).includes(String(v)) ? (v as TplLook) : null);
/** 시계 스크립트를 실어야 하는 섹션(장면 clock) */
export const isClockLook = (section: any): boolean => section?.type === 'tpl' && section?.props?.fields?.look === 'clock';

type F = Record<string, any>;
type Pal = { bg: string; ink: string };
/** 장면이 받는 값 — pal · tone = 만들 때 사진에서 잰 색 · fit = 그림 꼴(cover 화면 가득 · cut 오린 상품 · card 둥근 사진) */
interface C { f: F; pal: Pal; senior: boolean; id: string; top: string; bottom: string; topScrim: boolean; bottomScrim: boolean }

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const num = (v: unknown) => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
const won = (v: unknown) => (num(v) ? `${num(v).toLocaleString('ko-KR')}원` : '');
const br = (v: string) => escapeHtml(v).replace(/\r?\n/g, '<br>');
/** 폭 390 기준 px → 화면 폭 비율(위 한계 = 폭 430) · 편집 캔버스는 --tl-w 로 제 폭을 알려 준다 */
const u = (n: number) => `min(calc(var(--tl-w,100vw)*${(n / 390).toFixed(4)}),${Math.round((n * 43) / 39)}px)`;
/** 글자 크기 = 폭 비율 + 아래 한계(50대 이상 17px · 그 밖 13px) */
const fz = (c: C, n: number) => `max(${c.senior ? Math.max(17, Math.min(n, 19)) : 13}px,${u(n)})`;
export const inkOn = (hex: string): string => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#111111';
  const n = parseInt(m[1], 16);
  const lin = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? '#111111' : '#ffffff';
};
const hash = (t: string) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return `tl${h.toString(36)}`; };

function ctxOf(fields: F, palette: any, senior: boolean): C {
  const bg = safeColor(palette?.bg, '#f7f5f2');
  const top = safeColor(palette?.top, inkOn(bg));
  const bottom = safeColor(palette?.bottom, inkOn(bg));
  return {
    f: fields, pal: { bg, ink: safeColor(palette?.ink, '#1d1c1a') }, senior, top, bottom,
    topScrim: palette?.top_scrim === true, bottomScrim: palette?.bottom_scrim === true,
    id: hash(`${s(fields.look)}|${s(fields.title)}|${s(fields.image)}|${(Array.isArray(fields.items) ? fields.items : []).map((x: any) => s(x?.name)).join(',')}`),
  };
}

const CSS = `<style>.tl{position:relative;overflow:hidden;font-family:inherit;text-align:left;letter-spacing:-.02em;word-break:keep-all;overflow-wrap:anywhere;line-height:1.45}
.tl-h{padding-top:205.13%}.tl *{box-sizing:border-box}.tl-a{position:absolute;left:0;top:0;right:0;bottom:0}
.tl-bg{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;max-width:none}
.tl-t{position:absolute;z-index:3;left:6.4%;right:6.4%}.tl-hd{font-weight:800;letter-spacing:-.045em;line-height:1.13;text-wrap:balance}
.tl-go{display:flex;align-items:center;justify-content:center;width:100%;min-height:54px;padding:12px 16px;border-radius:16px;font-weight:800;text-decoration:none;text-align:center;border:0;cursor:pointer;font-family:inherit;letter-spacing:inherit}
.tl-ol{height:4px;transform-origin:left;animation:tlDraw 1.1s .35s cubic-bezier(.2,.8,.2,1) both}
.tl-up{animation:tlUp .8s cubic-bezier(.2,.8,.2,1) both}.tl-u2{animation-delay:.12s}
@keyframes tlDraw{from{transform:scaleX(.2)}}@keyframes tlUp{from{transform:translateY(22px)}}@keyframes tlFloat{0%,100%{transform:translateY(-2%) scale(1.04)}50%{transform:translateY(-3.6%) scale(1.07)}}
@keyframes tlBob{50%{transform:translateY(-3%)}}@keyframes tlNear{from{transform:scale(1.14)}}@keyframes tlPulse{from{transform:scale(1);opacity:.85}to{transform:scale(2.4);opacity:0}}
.tl-r{position:absolute;left:50%;top:50%;width:1px;height:1px;opacity:0;margin:0;pointer-events:none}
.tl-dot{position:absolute;z-index:4;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;cursor:pointer;-webkit-tap-highlight-color:transparent}
.tl-dot::before,.tl-dot::after{content:"";position:absolute;left:15px;top:15px;width:18px;height:18px;border-radius:50%;background:#fff}.tl-dot::before{box-shadow:0 0 0 2px rgba(0,0,0,.28)}.tl-dot::after{animation:tlPulse 2.2s infinite}
.tl-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.tl-pn{display:none;align-items:center;justify-content:space-between;gap:12px;width:100%}.tl-pn.tl-x{display:flex}.tl-r:checked~.tl-a .tl-x{display:none}
.tl-still,.tl-still *{animation:none!important;transition:none!important}
@media (prefers-reduced-motion:reduce){.tl,.tl *{animation:none!important;transition:none!important}}</style>`;

/** 시각 칸 값 → 시간대가 든 ISO(시간대 없음 = 한국 시각) */
export const kstIso = (v: unknown): string => { const raw = s(v); return !raw || /[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw.length === 16 ? `${raw}:00` : raw}+09:00`; };
/** 끝나는 시각(한국) → 「12월 30일 밤 12시까지」 · 「1월 5일 오후 6시 30분까지」 · 못 읽는 값 = 빈 글 */
export function endText(v: unknown): string {
  const t = Date.parse(kstIso(v));
  if (!Number.isFinite(t)) return '';
  const d = new Date(t + 9 * 3600_000);
  const midnight = !d.getUTCHours() && !d.getUTCMinutes();
  const day = midnight ? new Date(d.getTime() - 1) : d;
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return `${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일 ${midnight ? '밤 12시' : `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${m ? ` ${m}분` : ''}`}까지`;
}
const img = (src: unknown, alt: string, cls: string, style = ''): string => (s(src) ? `<img src="${safeUrl(s(src))}" alt="${escapeHtml(alt)}" class="${cls}" style="${style}"/>` : '');
/** 머리 글 크기 = 글이 길수록 한 단계씩 작게(24자 · 40자) */
// 큰 글이 석 줄을 넘지 않게(lines = 그 크기로 적을 때의 줄 수 · 폭 390 · 긴 글이 상품이나 얼굴을 덮지 않게)
const headSize = (t: string, base: number) => { const lines = (t.replace(/\s/g, '').length * base) / 390; return lines > 3 ? base * 0.62 : lines > 1.5 ? base * 0.78 : base; };
const titleHtml = (c: C, base: number, align = ''): string => {
  const t = s(c.f.title) || '[머리 글]';
  return `<div class="tl-hd" style="font-size:${u(headSize(t, base))};${align}">${br(t)}</div>`;
};
/** 글자색이 짙은 쪽인가(밝은 바탕 위) */
const isDarkInk = (ink: string) => inkOn(ink) === '#ffffff';
const isLogoPlate = (c: C, ink: string) => c.f.logo_backdrop === 'white' && !isDarkInk(ink);
/** 왼쪽 위 회사 표시(로고가 있으면 로고 · 없으면 이름) */
function brandMark(c: C, ink: string, center = false): string {
  const logo = s(c.f.logo_url), name = s(c.f.brand_name);
  if (!logo && !name) return '';
  const inner = logo
    ? `<span style="display:inline-flex;align-items:center;height:28px;max-width:150px;${isLogoPlate(c, ink) ? 'padding:4px 10px;background:#fff;border-radius:999px;' : ''}">${img(logo, name || '로고', '', 'display:block;height:100%;max-width:100%;object-fit:contain')}</span>`
    : `<span style="font-size:${fz(c, 16)};font-weight:800">${escapeHtml(name)}</span>`;
  return `<div style="min-height:28px;display:flex;align-items:center;${center ? 'justify-content:center;' : ''}margin-bottom:${u(12)}">${inner}</div>`;
}
const eyebrow = (c: C) => (s(c.f.eyebrow) ? `<div style="font-size:${fz(c, 16)};font-weight:700;margin-bottom:${u(6)}">${escapeHtml(s(c.f.eyebrow))}</div>` : '');
const subtitle = (c: C, n = 17, extra = '') => (s(c.f.subtitle) ? `<div style="font-size:${fz(c, n)};font-weight:600;line-height:1.5;${extra}">${br(s(c.f.subtitle))}</div>` : '');
/** 값 줄 · 혜택과 기간(사람이 넣은 확정 정보 · 있는 것만) */
function priceText(f: F): string {
  const p = won(f.price), sale = won(f.sale_price);
  return sale && p && sale !== p ? `<s style="font-weight:600;opacity:.75;margin-right:.4em;white-space:nowrap">${p}</s><span style="white-space:nowrap">${sale}</span>` : (sale || p) ? `<span style="white-space:nowrap">${sale || p}</span>` : '';
}
function factLine(c: C): string {
  const price = priceText(c.f);
  const facts = [s(c.f.benefit), s(c.f.period)].filter(Boolean).map(escapeHtml).join(', ');
  return `${price ? `<div style="font-size:${fz(c, 21)};font-weight:800;margin-top:${u(8)};font-variant-numeric:tabular-nums">${price}</div>` : ''}${facts ? `<div style="font-size:${fz(c, 15)};font-weight:700;margin-top:${u(4)}">${facts}</div>` : ''}`;
}
/** 단추 = 밝은 글 자리면 흰 단추 · 짙은 글 자리면 검은 단추(배경과 늘 갈린다) */
function go(c: C, label: string, href: string, ink = c.bottom, style = ''): string {
  if (!label) return '';
  const light = !isDarkInk(ink);
  const own = inkOn(c.pal.ink) === '#ffffff' ? c.pal.ink : '#111111';
  const inner = href === next(c);   // 우리가 만든 그 자리 하나만 안쪽 이동 · 담당자가 고친 주소는 늘 safeUrl 을 지난다
  return `<a href="${safeUrl(href || '#')}"${inner ? '' : ' target="_blank" rel="noopener"'} class="tl-go" style="background:${light ? '#ffffff' : '#111111'};color:${light ? own : '#ffffff'};font-size:${fz(c, 18)};${style}">${escapeHtml(label)}</a>`;
}
const scrim = (on: boolean, ink: string, at: 'top' | 'bottom', h = 38) => (on
  ? `<div aria-hidden="true" style="position:absolute;z-index:2;left:0;right:0;${at}:0;height:${h}%;background:linear-gradient(to ${at === 'top' ? 'bottom' : 'top'},${isDarkInk(ink) ? 'rgba(255,255,255,.82),rgba(255,255,255,.6) 55%,rgba(255,255,255,0)' : 'rgba(0,0,0,.62),rgba(0,0,0,.42) 55%,rgba(0,0,0,0)'})"></div>` : '');
/** 주인공 그림 — cover = 화면 가득 · cut = 오린 상품 · 그 밖 = 둥근 사진 카드(그림을 새로 만들지 못했을 때) */
function pic(c: C, move = '', pos = ''): string {
  const alt = s(c.f.title) || '상품 사진';
  if (c.f.fit === 'cover') return img(c.f.image, alt, 'tl-bg', `${move}${pos ? `object-position:${pos};` : ''}`);
  if (!s(c.f.image)) return '';
  return `<div style="position:absolute;left:9%;right:9%;top:29%;height:40%;${move ? 'animation:tlBob 6s ease-in-out infinite' : ''}">${img(c.f.image, alt, '', `display:block;width:100%;height:100%;${c.f.fit === 'cut' ? 'object-fit:contain;filter:drop-shadow(0 18px 14px rgba(0,0,0,.22))' : 'object-fit:cover;border-radius:28px'}`)}</div>`;
}
const topBlock = (c: C, inner: string, center = false) => `${scrim(c.topScrim, c.top, 'top')}<div class="tl-t tl-up" style="top:2.8%;color:${c.top};${center ? 'text-align:center;' : ''}">${brandMark(c, c.top, center)}${inner}</div>`;
const bottomBlock = (c: C, inner: string, center = false, h = 38) => `${scrim(c.bottomScrim, c.bottom, 'bottom', h)}<div class="tl-t tl-up tl-u2" style="bottom:3.4%;color:${c.bottom};${center ? 'text-align:center;' : ''}">${inner}</div>`;
const next = (c: C) => `#tpl-next-${c.id}`;
const box = (c: C, cls: string, inner: string, o: { before?: string; bg?: string; tall?: string; anchor?: boolean } = {}) =>
  `${CSS}<div class="tl tl-${cls}${c.senior ? ' tl-still' : ''}" style="background:${o.bg || c.pal.bg};color:${c.top}">${o.before || ''}<div class="tl-h"${o.tall ? ` style="padding-top:${o.tall}"` : ''}></div><div class="tl-a">${inner}</div></div>${o.anchor ? `<span id="tpl-next-${c.id}"></span>` : ''}`;

/** 여러 상품 장면의 목록(이름 · 값 · 주소 · 사진 · 자리 · 색) */
interface Item { name: string; line: string; price: any; sale_price: any; image: string; url: string; x: number; y: number; color: string; chip: string; scrim: boolean }
const itemsOf = (f: F, max: number): Item[] => (Array.isArray(f.items) ? f.items : []).filter((x: any) => x && s(x.name)).slice(0, max).map((x: any) => ({
  name: s(x.name), line: s(x.line), price: x.price, sale_price: x.sale_price, image: s(x.image), url: s(x.url),
  x: Math.min(97, Math.max(3, Number(x.x) || 50)), y: Math.min(97, Math.max(3, Number(x.y) || 50)),
  color: safeColor(x.color, '#efece7'), chip: safeColor(x.chip, ''), scrim: x.scrim !== false,
}));
/** 누르는 점 · 고른 것 판 = 라디오 하나씩(키보드 화살표로도 옮겨진다) */
function radios(c: C, items: Item[], first: number | null, extra: (i: number, sel: string) => string = () => ''): string {
  const css = items.map((_, i) => { const on = `#${c.id}-${i}:checked~.tl-a`; return `${on} .p${i}{display:flex}${on} .d${i}::before{background:#111;box-shadow:0 0 0 3px #fff}#${c.id}-${i}:focus-visible~.tl-a .d${i}{outline:3px solid #111;outline-offset:2px;box-shadow:0 0 0 3px #fff}${extra(i, on)}`; }).join('');
  return `<style>${css}</style>${items.map((x, i) => `<input type="radio" class="tl-r" name="${c.id}" id="${c.id}-${i}" aria-label="${escapeHtml(x.name)}"${i === first ? ' checked' : ''}/>`).join('')}`;
}
const dot = (c: C, x: Item, i: number) => `<label for="${c.id}-${i}" class="tl-dot d${i}" style="left:${x.x}%;top:${x.y}%"><span class="tl-sr">${escapeHtml(x.name)}</span></label>`;
function panel(c: C, x: Item, i: number, ink = '#111111'): string {
  const price = priceText(x as unknown as F);
  return `<div class="tl-pn p${i}"><div style="min-width:0"><div style="font-size:${fz(c, 19)};font-weight:800;line-height:1.35">${escapeHtml(x.name)}</div>${price ? `<div style="font-size:${fz(c, 17)};font-weight:700;margin-top:2px;font-variant-numeric:tabular-nums">${price}</div>` : ''}</div>${x.url
    ? `<a href="${safeUrl(x.url)}" target="_blank" rel="noopener" data-dm-product-link style="flex:none;display:inline-flex;align-items:center;min-height:48px;padding:0 18px;border-radius:14px;background:${ink};color:${inkOn(ink)};font-size:${fz(c, 16)};font-weight:800;text-decoration:none;white-space:nowrap">보러 가기</a>` : ''}</div>`;
}
const hint = (c: C, text: string) => `<div class="tl-pn tl-x" style="font-size:${fz(c, 18)};font-weight:700;min-height:48px">${escapeHtml(text)}</div>`;
const plate = (inner: string, bg = '#ffffff', ink = '#111111') => `<div style="position:absolute;z-index:5;left:3.6%;right:3.6%;bottom:1.8%;padding:16px 18px;border-radius:22px;background:${bg};color:${ink}">${inner}</div>`;

const LOOK: Record<TplLook, (c: C) => string> = {
  float: (c) => box(c, 'float', `${pic(c, 'animation:tlFloat 6s ease-in-out infinite;')}${topBlock(c, `${eyebrow(c)}${titleHtml(c, 46)}`)}${bottomBlock(c, `<div class="tl-ol" style="width:74px;margin-bottom:${u(14)};background:${c.bottom}"></div>${subtitle(c, 18)}${factLine(c)}<div style="margin-top:${u(16)}">${go(c, s(c.f.cta_label), s(c.f.cta_url))}</div>`)}`),

  cover(c) {
    const name = s(c.f.brand_name) || '브랜드';
    const size = Math.min(112, 356 / Math.max(2, [...name].length * 0.86));
    const layer = s(c.f.layer);
    // 사람을 따로 오린 그림이 있을 때만 이름을 머리 뒤로 · 없으면 사진 위 빈 띠에 이름을 둔다(얼굴을 덮지 않는다)
    const mast = `<div style="position:absolute;z-index:1;left:0;right:0;top:${layer ? '6.5%' : '3.2%'};text-align:center;font-size:${u(size)};font-weight:900;letter-spacing:-.07em;line-height:1;white-space:nowrap;color:${layer ? c.top : inkOn(c.pal.bg)}">${escapeHtml(name)}</div>`;
    const people = layer
      ? `${img(c.f.image, `${name} 화보`, 'tl-bg')}${mast}${img(layer, '', 'tl-bg', 'z-index:2')}`
      : `${mast}${img(c.f.image, `${name} 화보`, '', 'position:absolute;left:0;width:100%;max-width:none;top:19%;height:81%;object-fit:cover;object-position:50% 20%')}`;
    const label = s(c.f.cta_label);
    return box(c, 'cover', `${people}${scrim(c.bottomScrim || !layer, c.bottom, 'bottom', 44)}<div class="tl-t tl-up tl-u2" style="bottom:3.4%;color:${c.bottom}">${eyebrow(c)}${titleHtml(c, 43)}<div class="tl-ol" style="width:100%;margin:${u(14)} 0;background:${c.bottom}"></div>${subtitle(c, 17)}${factLine(c)}${label ? `<div style="margin-top:${u(14)}">${go(c, label, s(c.f.cta_url))}</div>` : ''}</div>`);
  },

  texture(c) {
    const at = [['left:56%', 'top:19.5%'], ['left:6.4%', 'top:52%'], ['left:15%', 'top:63%']];
    const notes = ['n1', 'n2', 'n3'].map((k, i) => (s(c.f[k]) ? `<div class="tl-up" style="position:absolute;z-index:3;${at[i].join(';')};max-width:42%;padding:8px 13px;border-radius:12px;background:#fff;color:#111;font-size:${fz(c, 17)};font-weight:800;line-height:1.35">${escapeHtml(s(c.f[k]))}</div>` : '')).join('');
    const lines = [['n1', 'M150 236 L236 236 L236 190'], ['n2', 'M196 376 L70 376 L70 418'], ['n3', 'M250 600 L250 526 L200 526']].filter(([k]) => s(c.f[k])).map(([, d]) => `<path d="${d}" fill="none" stroke="#fff" stroke-width="2.5"/>`).join('');
    return box(c, 'texture', `${c.f.fit === 'cover' ? img(c.f.image, s(c.f.title) || '제형 사진', 'tl-bg', 'animation:tlNear 7s cubic-bezier(.2,.7,.2,1) both') : pic(c)}<svg viewBox="0 0 390 800" preserveAspectRatio="none" aria-hidden="true" style="position:absolute;z-index:2;left:0;top:0;width:100%;height:100%">${lines}</svg>${notes}${topBlock(c, `${eyebrow(c)}${titleHtml(c, 32)}`)}${bottomBlock(c, `${subtitle(c, 17)}${factLine(c)}<div style="margin-top:${u(14)}">${go(c, s(c.f.cta_label), s(c.f.cta_url))}</div>`)}`);
  },

  shelf(c) {
    const items = itemsOf(c.f, 6);
    return box(c, 'shelf', `${img(c.f.image, s(c.f.title) || '진열대', 'tl-bg')}${topBlock(c, `${titleHtml(c, 48)}<div style="font-size:${fz(c, 17)};font-weight:600;line-height:1.5;margin-top:${u(10)}">점을 눌러 보세요</div>`)}${items.map((x, i) => dot(c, x, i)).join('')}${plate(items.map((x, i) => panel(c, x, i)).join(''))}`,
      { before: radios(c, items, 0) });
  },

  film(c) {
    const items = itemsOf(c.f, 5);
    const slides = items.map((x, i) => {
      const t = i === 0 ? s(c.f.title) || x.name : x.line || x.name;
      const ink = x.scrim ? '#ffffff' : inkOn(x.color);
      return `<div style="flex:0 0 100%;position:relative;height:100%;scroll-snap-align:start;overflow:hidden">${img(x.image, x.name, 'tl-bg')}${scrim(x.scrim, ink, 'top', 34)}<div class="tl-t" style="top:2.8%;color:${ink}">${brandMark(c, ink)}<div style="font-size:${fz(c, 15)};font-weight:800;font-variant-numeric:tabular-nums">${i + 1} / ${items.length}</div><div class="tl-hd" style="font-size:${u(headSize(t, 44))};margin-top:${u(6)}">${br(t)}</div></div>${plate(`<div style="display:flex">${panel(c, x, i).replace('class="tl-pn ', 'style="display:flex" class="tl-pn ')}</div>`)}</div>`;
    }).join('');
    return box(c, 'film', `<div tabindex="0" role="group" aria-label="옆으로 넘겨 보기" style="display:flex;height:100%;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;scrollbar-width:none">${slides}</div>`);
  },

  colors(c) {
    const items = itemsOf(c.f, 6);
    // 단추 색 = 만들 때 잰 색 · 편집에서 사진을 바꾼 줄은 잰 색이 없다 → 그 사진의 가운데를 단추에 그대로 보인다
    const extra = (i: number, on: string) => `${on}{background:${items[i].color};color:${inkOn(items[i].color)}}${on} .k${i}{display:block}${on} .w${i}{box-shadow:0 0 0 3px ${items[i].color},0 0 0 6px ${inkOn(items[i].color)}}#${c.id}-${i}:focus-visible~.tl-a .w${i}{outline:3px solid ${inkOn(items[i].color)};outline-offset:9px}`;
    const longest = Math.max(2, ...items.map((x) => [...x.name].length));
    return box(c, 'colors', `<style>.tl-k{display:none}.tl-colors .tl-a{transition:background .45s}</style>${items.map((x, i) => `<div class="tl-k k${i}">${img(x.image, `${s(c.f.title)} ${x.name}`, '', 'position:absolute;left:0;top:23%;width:100%;height:48.75%;object-fit:contain;max-width:none;-webkit-mask-image:linear-gradient(transparent,#000 14%,#000 86%,transparent);mask-image:linear-gradient(transparent,#000 14%,#000 86%,transparent)')}</div>`).join('')}
      <div class="tl-t" style="top:2.8%">${brandMark(c, items[0] ? inkOn(items[0].color) : c.top)}<div style="font-size:${fz(c, 18)};font-weight:700;line-height:1.4">${br(s(c.f.title) || '[머리 글]')}</div>${items.map((x, i) => `<div class="tl-k k${i} tl-hd" style="font-size:${u(Math.min(82, 350 / (longest * 0.84)))};letter-spacing:-.07em;margin-top:${u(6)}">${escapeHtml(x.name)}</div>`).join('')}</div>
      <div class="tl-t" style="bottom:3.4%"><div style="display:flex;flex-wrap:wrap;gap:16px;justify-content:center;margin-bottom:${u(20)}">${items.map((x, i) => `<label for="${c.id}-${i}" class="w${i}" style="position:relative;overflow:hidden;width:48px;height:48px;border-radius:50%;background:${x.chip || x.color};border:2px solid #fff;cursor:pointer">${x.chip ? '' : img(x.image, '', '', 'position:absolute;left:-115%;top:-115%;width:330%;height:330%;max-width:none;object-fit:cover')}<span class="tl-sr">${escapeHtml(x.name)}</span></label>`).join('')}</div>${factLine(c) ? `<div style="text-align:center;margin-bottom:${u(12)}">${factLine(c)}</div>` : ''}${go(c, s(c.f.cta_label), s(c.f.cta_url), '#111111')}</div>`,
      { before: radios(c, items, 0, extra), bg: items[0]?.color });
  },

  through(c) {
    const word = [...(s(c.f.big).replace(/\s/g, '') || s(c.f.title).replace(/\s/g, '').slice(0, 3))].slice(0, 4);
    const cut = Math.max(1, Math.ceil(word.length / 2));
    const size = cut > 1 ? 204 : 300;
    const vivid = inkOn(c.pal.bg) === '#ffffff' || /^#ff/i.test(c.pal.bg);
    const w = (t: string, top: string, color: string) => `<div aria-hidden="true" style="position:absolute;left:3.4%;top:${top};font-size:${u(size)};font-weight:900;letter-spacing:-.09em;line-height:.88;white-space:nowrap;color:${color}">${escapeHtml(t)}</div>`;
    const at = c.f.fit === 'cut'
      ? `<div style="position:absolute;z-index:2;left:-13%;width:126%;top:24%;height:40%;animation:tlBob 5s ease-in-out infinite">${img(c.f.image, s(c.f.title) || '상품', '', 'display:block;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 22px 16px rgba(0,0,0,.26))')}</div>`
      : `<div style="position:absolute;z-index:2;left:12%;right:12%;top:27%;height:34%">${img(c.f.image, s(c.f.title) || '상품', '', 'display:block;width:100%;height:100%;object-fit:cover;border-radius:28px')}</div>`;
    return box(c, 'through', `<div class="tl-t" style="top:2.8%;z-index:4;color:${c.top}">${brandMark(c, c.top)}</div>${w(word.slice(0, cut).join(''), '9%', vivid ? '#ffffff' : c.pal.ink)}${w(word.slice(cut).join(''), '50%', '#111111')}${at}
      <div class="tl-t tl-up tl-u2" style="bottom:3.4%;color:${c.bottom}"><div style="font-size:${fz(c, 20)};font-weight:800;line-height:1.35">${br(s(c.f.title) || '[머리 글]')}</div>${factLine(c)}<div style="margin-top:${u(14)}">${go(c, s(c.f.cta_label), s(c.f.cta_url), '#111111')}</div></div>`);
  },

  trio(c) {
    const items = itemsOf(c.f, 3);
    return box(c, 'trio', `${pic(c, '', '50% 100%')}${topBlock(c, `${eyebrow(c)}${titleHtml(c, 46)}`)}${c.f.fit === 'cover' ? items.map((x, i) => dot(c, x, i)).join('') : ''}${plate(`${hint(c, c.f.fit === 'cover' ? '입은 옷을 눌러 보세요' : '아래에서 골라 보세요')}${items.map((x, i) => panel(c, x, i, '#ffffff')).join('')}`, '#111111', '#ffffff')}`,
      { before: radios(c, items, null) });
  },

  video(c) {
    const poster = s(c.f.poster_image) || s(c.f.image);
    const v = s(c.f.video_url) && !c.senior ? `<video class="tl-bg" src="${safeUrl(s(c.f.video_url))}"${poster ? ` poster="${safeUrl(poster)}"` : ''} autoplay muted loop playsinline preload="metadata" aria-hidden="true"></video>` : img(poster, s(c.f.title) || '영상 첫 장면', 'tl-bg');
    return box(c, 'video', `${v}${topBlock(c, `${eyebrow(c)}${titleHtml(c, 48)}${s(c.f.subtitle) ? subtitle(c, 18, `margin-top:${u(10)}`) : ''}`)}${bottomBlock(c, `${factLine(c)}<div style="margin-top:${u(12)}">${go(c, s(c.f.cta_label), s(c.f.cta_url))}</div>`)}`);
  },

  menu(c) {
    const items = itemsOf(c.f, 6);
    const extra = (i: number, on: string) => `${on} .tl-pic{transform:scale(1.55);transform-origin:${items[i].x}% ${items[i].y}%}${on} .tl-dot{visibility:hidden}`;
    const again = items.map((_, i) => `${`#${c.id}-${i}:checked~.tl-a`} .tl-back{display:block}`).join('');
    return box(c, 'menu', `<style>.tl-pic{transition:transform .7s cubic-bezier(.2,.8,.2,1)}.tl-back{display:none}${again}</style><div class="tl-a tl-pic">${img(c.f.image, s(c.f.title) || '메뉴판', 'tl-bg')}</div>${topBlock(c, titleHtml(c, 30))}${items.map((x, i) => dot(c, x, i)).join('')}
      <label for="${c.id}-x" class="tl-a tl-back" style="z-index:4;cursor:pointer"><span class="tl-sr">메뉴판 전체 보기</span></label>${plate(`${hint(c, '궁금한 메뉴를 눌러 보세요')}${items.map((x, i) => panel(c, x, i)).join('')}`)}`,
      { before: `${radios(c, items, null, extra)}<input type="radio" class="tl-r tl-all" name="${c.id}" id="${c.id}-x" aria-label="메뉴판 전체 보기"/><style>.tl-all:checked~.tl-a .tl-x{display:flex!important}</style>` });
  },

  word: (c) => box(c, 'word', `${pic(c, '', '50% 60%')}${topBlock(c, `${eyebrow(c)}${titleHtml(c, 56)}`)}${bottomBlock(c, `${subtitle(c, 17)}<div style="margin-top:${u(12)}">${go(c, s(c.f.cta_label), next(c), c.bottom, `min-height:${u(64)};`)}</div>`, false, 26)}`, { anchor: true }),

  night(c) {
    const place = s(c.f.place), when = s(c.f.when);
    const map = place ? `https://map.naver.com/p/search/${encodeURIComponent(place)}` : '';
    // 두 벌을 위아래로 이어 붙여 끊김 없이 내린다 · [왼쪽 %, 위 %, 크기 px]
    const flakes = [[6, 12, 5], [13, 64, 4], [19, 38, 6], [27, 83, 4], [34, 21, 4], [41, 55, 5], [48, 5, 3], [55, 74, 6], [62, 31, 4], [69, 92, 5], [76, 47, 4], [83, 16, 6], [90, 69, 4], [96, 36, 5]];
    const snow = c.senior ? '' : `<div aria-hidden="true" class="tl-a" style="z-index:2;pointer-events:none"><div style="position:absolute;left:0;right:0;top:0;height:200%;animation:tlSnow 16s linear infinite">${[0, 50].map((from) => flakes.map(([x, y, r]) => `<i style="position:absolute;top:${from + y / 2}%;left:${x}%;width:${r}px;height:${r}px;border-radius:50%;background:#fff"></i>`).join('')).join('')}</div></div>`;
    return box(c, 'night', `<style>@keyframes tlSnow{from{transform:translateY(-50%)}to{transform:none}}</style>${img(c.f.image, s(c.f.title) || '매장 사진', 'tl-bg')}${snow}${topBlock(c, `${eyebrow(c)}${titleHtml(c, 48)}`, true)}${bottomBlock(c, `${subtitle(c, 16)}${when ? `<div style="font-size:${fz(c, 21)};font-weight:800;margin-top:${u(8)}">${escapeHtml(when)}</div>` : ''}${place ? `<div style="font-size:${fz(c, 15)};font-weight:600;margin-top:2px">${escapeHtml(place)}</div>` : ''}<div style="display:flex;gap:10px;margin-top:${u(16)}">${go(c, s(c.f.cta_label), s(c.f.cta_url) || next(c))}${map ? `<a href="${map}" target="_blank" rel="noopener" class="tl-go" style="border:2px solid ${c.bottom};color:${c.bottom};font-size:${fz(c, 18)};flex:0 0 38%">길 찾기</a>` : ''}</div>`, true)}`, { anchor: true });
  },

  slide: (c) => box(c, 'slide', `${pic(c)}${topBlock(c, `${eyebrow(c)}${titleHtml(c, 50)}`)}${factLine(c) ? bottomBlock(c, factLine(c), false, 18) : ''}`, { anchor: true, tall: '172%' }),

  clinic: (c) => box(c, 'clinic', `${img(c.f.image, s(c.f.title) || '원내 사진', 'tl-bg', 'object-position:60% 30%')}${topBlock(c, `${eyebrow(c)}${titleHtml(c, 38)}`)}`, { anchor: true, tall: '128%' }),

  // 상자 · 캡슐 = 글만(그림과 놀이는 바로 아래 roulette 섹션의 겉그림 · 같은 바탕색으로 이어진다)
  gift: (c) => eventTop(c),
  capsule: (c) => eventTop(c),

  clock(c) {
    const end = s(c.f.end_at);
    const iso = kstIso(end);
    const left = iso ? new Date(iso).getTime() - Date.now() : 0;
    // 처음 값도 지금 남은 시간으로 적어 둔다(스크립트가 없는 미리보기에서도 시계가 보인다)
    const now = { d: Math.floor(left / 86400000), h: Math.floor(left / 3600000) % 24, m: Math.floor(left / 60000) % 60, s: Math.floor(left / 1000) % 60 };
    const unit = (k: 'd' | 'h' | 'm' | 's') => `<span data-unit="${k}">${String(Math.max(0, now[k])).padStart(k === 'd' ? 1 : 2, '0')}</span>`;
    return box(c, 'clock', `${pic(c)}${topBlock(c, `<div style="font-size:${fz(c, 18)};font-weight:800">${escapeHtml(endText(end) || '끝나는 시각을 넣어 주세요')}</div><div class="dm-countdown" data-end="${escapeHtml(iso)}" style="font-size:${u(left >= 86400000 ? 54 : 78)};font-weight:800;letter-spacing:-.06em;line-height:1.1;white-space:nowrap;margin:${u(6)} 0;font-variant-numeric:tabular-nums">${left >= 86400000 ? `${unit('d')}일 ` : ''}${unit('h')}:${unit('m')}:${unit('s')}</div><div class="tl-ol" style="width:100%;background:${c.top}"></div><div style="margin-top:${u(14)}">${titleHtml(c, 30)}</div>`)}${bottomBlock(c, `${subtitle(c, 16)}${factLine(c)}<div style="margin-top:${u(14)}">${go(c, s(c.f.cta_label), s(c.f.cta_url))}</div>`)}`);
  },
};
const eventTop = (c: C) => `${CSS}<div class="tl${c.senior ? ' tl-still' : ''}" style="background:${c.pal.bg};color:${c.top};padding:18px 6.4% 20px">${brandMark(c, c.top)}<div class="tl-up">${titleHtml(c, 50)}${s(c.f.subtitle) ? subtitle(c, 17, `margin-top:${u(10)}`) : ''}${s(c.f.period) ? `<div style="font-size:${fz(c, 15)};font-weight:700;margin-top:${u(6)}">${escapeHtml(s(c.f.period))}</div>` : ''}</div></div>`;

/** 첫 장면 하나(tpl 섹션) — 이름 모를 look = null(지금 블록 그대로) */
export function renderLook(p: { fields?: F; palette?: unknown; age?: unknown }): string | null {
  const look = lookOf(p?.fields?.look);
  return look ? LOOK[look](ctxOf(p.fields || {}, p.palette, p.age === 'senior')) : null;
}

// ─────────────── 기능 섹션의 겉그림(저장 · 판정 · 스크립트 표식은 지금 그대로) ───────────────
const skinCtx = (p: any): C => ctxOf({ look: s(p?.skin?.look), title: s(p?.title), image: s(p?.skin?.image) }, p?.skin?.palette, p?.skin?.age === 'senior');
const tokenNote = (type: string, p: any, c: C) => (recipientsOnly({ type, props: p }) ? `<div style="font-size:${fz(c, 14)};margin-top:8px;text-align:center">문자나 메일로 받은 분만 참여할 수 있어요</div>` : '');
const RESULT = '<div data-dm-result style="display:none;background:#fff;border-radius:12px;padding:12px"></div>';

/** 즉석 놀이 — 상자(누르는 그림 안에 결과) · 캡슐(손잡이 단추 · 결과 판이 올라온다) · 그 밖 = null */
export function rouletteSkin(p: any, segmentsJson: string): string | null {
  const look = p?.skin?.look;
  if (look !== 'gift' && look !== 'capsule') return null;
  const c = skinCtx(p);
  const prizes = (Array.isArray(p?.segments) ? p.segments : []).filter((x: any) => Number(x?.prize_count) > 0);
  const table = prizes.length ? `<div style="background:#fff;color:#111;padding:28px 6.4%"><div style="font-size:${fz(c, 20)};font-weight:800;margin-bottom:8px">받을 수 있는 선물</div>${prizes.map((x: any) => `<div style="display:flex;justify-content:space-between;gap:16px;padding:14px 0;border-top:1px solid #dedede;font-size:${fz(c, 17)};font-weight:700"><span>${escapeHtml(s(x.reward_description) || s(x.label))}</span><span style="font-weight:500;white-space:nowrap">${Math.floor(Number(x.prize_count)).toLocaleString('ko-KR')}명</span></div>`).join('')}</div>` : '';
  const foot = `<div style="padding:12px 6.4% 24px;font-size:${fz(c, 14)};text-align:center">한 사람이 한 번 참여할 수 있어요${tokenNote('roulette', p, c)}${RESULT}</div>`;
  const picture = img(c.f.image, look === 'gift' ? '선물 상자' : '캡슐 뽑기 기계', 'tl-bg', '-webkit-mask-image:linear-gradient(transparent,#000 16%,#000 90%,transparent);mask-image:linear-gradient(transparent,#000 16%,#000 90%,transparent)');
  const stage = look === 'gift'
    ? `<style>.tl-win{position:absolute;left:0;top:0;right:0;bottom:0;z-index:3;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;background:#ff5a1f;color:#111;text-align:center;clip-path:circle(0 at 46% 46%);transition:clip-path .8s cubic-bezier(.7,0,.2,1)}[data-open]>.tl-win{clip-path:circle(150% at 46% 46%)}[data-playing] .tl-gift-pic{animation:tlShake .5s infinite}@keyframes tlShake{20%{transform:translateX(-2%) rotate(-1.2deg)}40%{transform:translateX(2%) rotate(1.2deg)}60%{transform:translateX(-1.5%)}80%{transform:translateX(1.5%)}}</style>
      <button type="button" data-dm-spin aria-label="상자 열기" style="position:relative;display:block;width:100%;padding:0;border:0;background:none;cursor:pointer;color:inherit;font-family:inherit;letter-spacing:inherit;overflow:hidden"><span style="display:block;padding-top:133%"></span><span class="tl-a tl-gift-pic">${picture}</span><span class="tl-t" style="bottom:5%;display:block"><span class="tl-go" style="background:#fff;color:#111;font-size:${fz(c, 18)}">${escapeHtml(s(p.skin.button_label) || '상자를 눌러 열어 보세요')}</span></span><span class="tl-win"><span style="font-size:${fz(c, 20)};font-weight:700">열렸어요</span><span data-dm-reveal style="font-size:${u(44)};font-weight:900;letter-spacing:-.05em;line-height:1.2;margin-top:10px"></span></span></button>`
    : `<style>.tl-cap .tl-win{position:absolute;left:0;right:0;bottom:0;z-index:4;background:#fff;color:#111;border-radius:28px 28px 0 0;padding:32px 24px;text-align:center;transform:translateY(105%);transition:transform .6s cubic-bezier(.2,.9,.2,1)}[data-open] .tl-win{transform:none!important}[data-playing] .tl-cap-pic{animation:tlShake .5s infinite}@keyframes tlShake{20%{transform:translateX(-2%) rotate(-1.4deg)}40%{transform:translateX(2%) rotate(1.4deg)}60%{transform:translateX(-1.5%)}80%{transform:translateX(1.5%)}}</style>
      <div class="tl-cap" style="position:relative;overflow:hidden"><div style="padding-top:133%"></div><div class="tl-a tl-cap-pic">${picture}</div><div class="tl-t" style="bottom:4%"><button type="button" data-dm-spin class="tl-go" style="background:#111;color:#fff;min-height:${u(64)};font-size:${fz(c, 20)}">${escapeHtml(s(p.skin.button_label) || '손잡이 돌리기')}</button></div><div class="tl-win"><div style="font-size:${fz(c, 17)};font-weight:700">캡슐이 나왔어요</div><div data-dm-reveal style="font-size:${u(34)};font-weight:900;letter-spacing:-.04em;line-height:1.25;margin-top:8px"></div></div></div>`;
  return `<div class="dm-section dm-roulette tl${c.senior ? ' tl-still' : ''}" data-dm-roulette data-game="${look}" data-segments="${segmentsJson}" style="background:${c.pal.bg};color:${c.top}">${CSS}${stage}${foot}${table}</div>`;
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
/** 희망 시간 남기기 = 설문 섹션(질문 date · time) · 지난 날짜는 처음부터 빼고 · 확정이 아니라 「남기기」 */
export function surveySkin(p: any): string | null {
  if (!isSlotSurvey('survey', p)) return null;
  const c = skinCtx(p);
  const options = (id: string): string[] => ((Array.isArray(p.questions) ? p.questions : []).find((q: any) => q?.id === id)?.options || []).map(s).filter(Boolean);
  const times = options('time');
  const dates = options('date').filter((d) => times.some((t) => slotOpen(p, d, t)));
  const phone = s(p.skin.phone);
  const call = phone ? `<a href="tel:${escapeHtml(phone.replace(/[^0-9+]/g, ''))}" class="tl-go" style="margin-top:10px;border:2px solid #111;color:#111;font-size:${fz(c, 17)}">전화로 잡기</a>` : '';
  const wrap = (inner: string) => `<div class="dm-section dm-survey tl${c.senior ? ' tl-still' : ''}" data-dm-survey style="background:${c.pal.bg}">${CSS}<style>.tl-ck{display:flex;flex-wrap:wrap;gap:8px}.tl-ck label{position:relative;flex:1 0 50px;cursor:pointer}.tl-ck input{position:absolute;left:0;top:0;width:100%;height:100%;opacity:0;margin:0;cursor:pointer}.tl-ck span{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:52px;padding:6px 2px;border-radius:14px;background:#f1f1ef;color:#111;font-weight:700;line-height:1.3;white-space:nowrap}.tl-ck input:checked+span{background:#111;color:#fff}.tl-ck input:focus-visible+span{outline:3px solid #111;outline-offset:2px}</style><div style="background:#fff;color:#111;border-radius:28px 28px 0 0;padding:26px 6.4% 28px">${inner}</div></div>`;
  if (!dates.length) return wrap(`<div style="font-size:${fz(c, 19)};font-weight:800">접수가 끝났어요</div>${call}`);
  const pick = (id: string, label: string, opts: Array<[string, string]>) => `<div data-dm-question data-required="1" style="margin-top:14px"><div class="tl-sr">${label}</div><div class="tl-ck" role="radiogroup" aria-label="${label}">${opts.map(([v, html]) => `<label><input type="radio" name="dmq-${id}" value="${escapeHtml(v)}" data-dm-q="${id}"/><span style="font-size:${fz(c, 16)}">${html}</span></label>`).join('')}</div></div>`;
  const day = (d: string) => { const [y, m, n] = d.split('-').map(Number); return `${m}/${n}<small style="font-size:13px;font-weight:600">${WEEK[new Date(Date.UTC(y, m - 1, n)).getUTCDay()]}요일</small>`; };
  return wrap(`<div style="font-size:${fz(c, 20)};font-weight:800;line-height:1.35">${escapeHtml(s(p.title) || '오시기 편한 시간을 골라 주세요')}</div>${pick('date', '날짜', dates.map((d) => [d, day(d)]))}${pick('time', '시간', times.map((t) => [t, escapeHtml(t)]))}
    <button type="button" data-dm-submit class="tl-go" style="margin-top:18px;background:#111;color:#fff;font-size:${fz(c, 18)}">${escapeHtml(s(p.skin.button_label) || '이 시간으로 남기기')}</button><div style="font-size:${fz(c, 14)};margin-top:10px;text-align:center;color:#555">남겨 주시면 확인하고 연락드려요</div>${tokenNote('survey', p, c)}${call}${RESULT}`);
}

/** 밀어서 참여 = 선착순 섹션 · 끝까지 밀면 같은 카드의 참여 단추(data-dm-claim)를 누른다 · 키보드 · 화면 읽기는 그 단추를 쓴다 */
export function limitedSkin(p: any): string | null {
  if (p?.skin?.look !== 'swipe' || s(p?.signup_url)) return null;
  const c = skinCtx(p);
  const total = num(p.total_quantity);
  return `<div class="dm-section dm-limited-quantity tl${c.senior ? ' tl-still' : ''}" style="background:${c.pal.bg};color:${c.top};padding:14px 6.4% 26px">${CSS}<style>.tl-sw{position:relative;height:66px;border-radius:18px;background:rgba(0,0,0,.34);color:#fff;display:flex;align-items:center;justify-content:center;padding-left:60px;font-weight:800;touch-action:pan-y;user-select:none;-webkit-user-select:none;overflow:hidden}.tl-kb{position:absolute;left:6px;top:6px;width:54px;height:54px;border-radius:13px;background:#fff;color:#111;font-size:26px;font-weight:800;line-height:54px;text-align:center;cursor:grab}.tl-claim{position:absolute;left:0;top:0;width:100%;height:100%;opacity:0;pointer-events:none}.tl-claim:focus-visible{opacity:1;z-index:3;background:#111;color:#fff;border-radius:18px;font-weight:800;font-size:17px}</style>
    ${s(p.title) ? `<div style="font-size:${fz(c, 18)};font-weight:800;margin-bottom:10px">${escapeHtml(s(p.title))}</div>` : ''}<div class="tl-sw" data-dm-swipe style="font-size:${fz(c, 17)}"><span>${escapeHtml(s(p.skin.button_label) || '밀어서 참여하기')}</span><span class="tl-kb" data-dm-swipe-knob aria-hidden="true">→</span><button type="button" data-dm-claim data-claim-success="참여가 완료되었습니다!" class="tl-claim">${escapeHtml(s(p.skin.button_label) || '선착순 참여하기')}</button></div>${total ? `<div style="font-size:${fz(c, 14)};margin-top:10px;text-align:center">선착순 ${total.toLocaleString('ko-KR')}명</div>` : ''}${tokenNote('limited_quantity', p, c)}${RESULT}</div>`;
}

/** 밀기 스크립트 — swipe 겉그림을 쓴 DM 에만 싣는다(dm-viewer) */
export const isSwipeSection = (section: any): boolean => section?.type === 'limited_quantity' && section?.props?.skin?.look === 'swipe';
export const SWIPE_SCRIPT = `
(function(){
  Array.prototype.forEach.call(document.querySelectorAll('[data-dm-swipe]'), function(track){
    var knob = track.querySelector('[data-dm-swipe-knob]'), btn = track.querySelector('[data-dm-claim]');
    if (!knob || !btn) return;
    var on = false, start = 0, x = 0;
    function max(){ return Math.max(1, track.clientWidth - knob.offsetWidth - 12); }
    function put(v, ease){ x = v; knob.style.transition = ease ? 'transform .3s' : 'none'; knob.style.transform = 'translateX(' + v + 'px)'; }
    function end(){
      if (!on) return;
      on = false;
      if (x < max() * 0.8) { put(0, true); return; }
      put(max(), true); btn.click();
      var iv = setInterval(function(){ if (!btn.disabled) { clearInterval(iv); put(0, true); } }, 400);
      setTimeout(function(){ clearInterval(iv); }, 20000);
    }
    knob.addEventListener('pointerdown', function(e){ if (btn.disabled) return; on = true; start = e.clientX - x; if (knob.setPointerCapture) { try { knob.setPointerCapture(e.pointerId); } catch (err) {} } if (e.preventDefault) e.preventDefault(); });
    knob.addEventListener('pointermove', function(e){ if (on) put(Math.min(max(), Math.max(0, e.clientX - start)), false); });
    knob.addEventListener('pointerup', end);
    knob.addEventListener('pointercancel', end);
  });
})();
`;
