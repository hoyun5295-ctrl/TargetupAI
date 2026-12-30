/**
 * dm-template-make.ts — 템플릿 첫 장면의 그림을 만드는 길 한 곳(★ 1230 C220 · 설계서 docs/2026-12-29-c220-template-looks-design.md §4 · §6)
 *
 * - makeLookImages = DM · 메일 만들기가 같은 함수로 부른다(오려 내기 → 장면 · 모델 · 세우기 · 인물 나누기 · 영상 사본). 그림이 안 되면 올린 사진 그대로 · 그 장의 값 0.
 * - imageCountOf = 만들 그림 수(견적 · 확인 · 차감이 같은 값) · costOf = 이미 낸 키면 0(값이 드는 네 자리가 이 함수 하나로 값을 정한다).
 * - 여러 상품 장면은 생성 모델에 맡기지 않는다(우리가 오려 세움 = 상품이 바뀌는 길 0) · 셋이 입은 한 줄(trio)만 예외.
 */
import fs from 'fs';
import path from 'path';
import sharp, { type OverlayOptions } from 'sharp';
import { randomUUID } from 'crypto';
import { runChargedAi, chargedKeysAmong } from '../ai-credit';
import { getCreditCost } from '../ai-credit-calc';
import { UserFacingError } from '../http-error';
import { allocTempPath, generatePoster, groupProductCutouts, inappImageLocalPath, type ChannelPreset } from '../image-studio';
import { cutoutOrPhoto } from '../pitch-images';
import { fetchImageGuarded } from '../sales-outreach-produce';
import { photoPaletteFromPng } from '../sales-outreach-media';
import { CF_ASSET_DIR, cfAssetOk, pickableCfModel, type CfModel } from '../video-cf-models';
import { cfFfmpeg, runTool } from '../video-cf-tools';
import { videoJobFile } from '../video-cf-jobs';
import { DM_IMAGE_DIR, storeDmImage } from './dm-image-upload';
import { dmImageLocalPath } from './dm-viewer-utils';
import { inkOn, type TplLook } from './dm-template-looks';
import type { DmTemplate } from './dm-template-registry';

export const COPY_SOURCE = 'dm-copy-generate';
export const POSTER_SOURCE = 'image-studio-generate';
const LOOK_PRESET: ChannelPreset = { key: 'use-dm', label: '템플릿 첫 장면', aspectRatio: '9:16', imageSize: '2K', track: 'quality', channelSpec: 'dm', textZone: 'top' };

/** 이 회사 서빙 사진 주소 → 파일 경로(다른 회사 사진 0) */
export function ownImagePath(companyId: string, url: string): string | null {
  const p = inappImageLocalPath(url) || dmImageLocalPath(url);
  return p && path.basename(path.dirname(p)) === companyId ? p : null;
}
/** 사진 읽기 한 곳 — 우리 회사 사진 = 파일 · 바깥(연동 몰) 주소 = 보호된 내려받기(검증한 IP · https · 10MB) · 못 읽음 = null */
export async function photoBufferOf(companyId: string, url: string): Promise<Buffer | null> {
  try {
    const own = ownImagePath(companyId, url);
    const raw = own ? (fs.existsSync(own) ? fs.readFileSync(own) : null) : (inappImageLocalPath(url) || dmImageLocalPath(url)) ? null : (await fetchImageGuarded(url))?.buffer ?? null;
    return raw ? await sharp(raw).rotate().resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true }).png().toBuffer() : null;
  } catch { return null; }
}

// ─────────────── 색 재기 ───────────────
type Rgb = [number, number, number];
const hex = (c: Rgb) => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] * (1 - t) + b[i] * t) as Rgb;
const lum = (c: Rgb) => { const f = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const hsl = (h: number, s: number, l: number): string => {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return hex([f(0), f(8), f(4)]);
};
const avg = (list: Rgb[]): Rgb => (list.length ? ([0, 1, 2].map((i) => list.reduce((s, c) => s + c[i], 0) / list.length) as Rgb) : [247, 245, 242]);

/** 장면 색 — 글 자리(위 · 아래 띠)의 밝기로 글자색을 정한다 · 가장 나쁜 곳에서도 4.5 : 1 이 안 되면 옅은 바탕(scrim)을 깐다 */
export async function lookToneOf(photo: Buffer): Promise<Record<string, unknown>> {
  const W = 39, H = 80;
  const { data } = await sharp(photo).flatten({ background: '#ffffff' }).resize(W, H, { fit: 'cover' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const band = (y0: number, y1: number): Rgb[] => { const out: Rgb[] = []; for (let y = Math.floor(H * y0); y < Math.floor(H * y1); y++) for (let x = 2; x < W - 2; x++) { const i = (y * W + x) * 3; out.push([data[i], data[i + 1], data[i + 2]]); } return out; };
  const ink = (list: Rgb[], least: number) => {
    const ls = list.map(lum).sort((a, b) => a - b);
    const lo = ls[Math.floor(ls.length * 0.12)], hi = ls[Math.floor(ls.length * 0.88)];
    const deep = mix(avg(list), [0, 0, 0], 0.84);
    const white = 1.05 / (hi + 0.05), dark = (lo + 0.05) / (lum(deep) + 0.05);
    return white >= dark ? { color: '#ffffff', scrim: white < least } : { color: hex(deep), scrim: dark < least };
  };
  // 위 = 큰 머리 글(3 : 1 이면 읽힌다 · 여유를 둠) · 아래 = 부제와 값(4.5 : 1)
  const top = ink(band(0.02, 0.25), 3.6), bottom = ink(band(0.76, 0.98), 4.5);
  const small = await sharp(photo).flatten({ background: '#ffffff' }).resize(200, 200, { fit: 'inside' }).png().toBuffer();
  const pal = photoPaletteFromPng(small);
  return { ...(pal || {}), bg: hex(avg(band(0, 0.03))), top: top.color, bottom: bottom.color, top_scrim: top.scrim, bottom_scrim: bottom.scrim, edge_bottom: hex(avg(band(0.96, 1))) };
}

/** 상품들의 으뜸 색상(도) · 무채색뿐 = null */
async function hueOfAll(list: Buffer[]): Promise<number | null> {
  const bins = new Array(24).fill(0);
  for (const b of list) {
    const { data } = await sharp(b).ensureAlpha().resize(60, 60, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 160) continue;
      const [r, g, bl] = [data[i], data[i + 1], data[i + 2]];
      const max = Math.max(r, g, bl), min = Math.min(r, g, bl);
      if (max - min < 45) continue;
      const h = max === r ? ((g - bl) / (max - min)) * 60 : max === g ? 120 + ((bl - r) / (max - min)) * 60 : 240 + ((r - g) / (max - min)) * 60;
      bins[Math.floor(((h + 360) % 360) / 15)] += (max - min) / 255;
    }
  }
  const best = bins.indexOf(Math.max(...bins));
  return bins[best] > 20 ? best * 15 + 7 : null;
}
const PHRASE: Array<[number, string]> = [[22, 'coral to peach'], [46, 'bright orange to light apricot'], [68, 'butter yellow to cream'], [165, 'fresh green to pale mint'], [200, 'teal to pale aqua'], [255, 'cobalt blue to sky blue'], [300, 'violet to pale lavender'], [345, 'rose to pale pink'], [361, 'coral to peach']];
const backdropOf = (h: number | null) => (h === null ? 'warm beige to ivory' : PHRASE.find(([to]) => h < to)![1]);

// ─────────────── 우리 서버가 세우는 그림(진열대 · 메뉴판) ───────────────
export type CutImage = { kind: 'cutout' | 'photo'; buffer: Buffer };
const W = 1080, H = 2215;
/** 오린 상품을 자리 크기에 맞춤 · 못 오린 사진 = 둥근 카드 */
async function fitCut(c: CutImage, w: number, h: number): Promise<{ png: Buffer; w: number; h: number }> {
  let src = c.buffer;
  if (c.kind === 'cutout') src = await sharp(c.buffer).trim().png().toBuffer().catch(() => c.buffer);
  else {
    const side = Math.round(Math.min(w, h) * 0.9);
    const mask = Buffer.from(`<svg width="${side}" height="${side}"><rect width="${side}" height="${side}" rx="${Math.round(side * 0.12)}"/></svg>`);
    src = await sharp(c.buffer).resize(side, side, { fit: 'cover' }).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  }
  const r = await sharp(src).resize({ width: Math.round(w), height: Math.round(h), fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
  return { png: r.data, w: r.info.width, h: r.info.height };
}
type Spot = { x: number; y: number };
const pct = (x: number, y: number): Spot => ({ x: Math.round((x / W) * 1000) / 10, y: Math.round((y / H) * 1000) / 10 });
const layerOf = async (svg: string) => sharp(Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`)).png().toBuffer();

/** 진열대 — 뒤 줄 · 앞 줄 계단에 하나씩 세우고 닿는 그림자를 그린다 · 점 = 우리가 놓은 자리 */
export async function composeShelf(cuts: CutImage[]): Promise<{ jpg: Buffer; spots: Spot[] }> {
  const h = await hueOfAll(cuts.map((c) => c.buffer));
  const C = h === null ? { bg: '#ebe6de', face: '#a79c8c', side: '#8d8374', top: '#bdb3a4' } : { bg: hsl(h, 0.72, 0.86), face: hsl(h, 0.86, 0.56), side: hsl(h, 0.8, 0.47), top: hsl(h, 0.92, 0.67) };
  const back = Math.ceil(cuts.length / 2);
  const rows = [{ n: back, from: 0, base: 0.5, max: 0.215, step: [0, -0.028, 0.018] }, { n: cuts.length - back, from: back, base: 0.765, max: 0.19, step: [0.012, -0.02, 0.026] }];
  const layers: OverlayOptions[] = [];
  const spots: Spot[] = [];
  for (const r of rows) {
    const slot = W / r.n;
    let blocks = '', shadows = '';
    const goods: Array<{ p: Awaited<ReturnType<typeof fitCut>>; cx: number; y: number }> = [];
    for (let i = 0; i < r.n; i++) {
      const y = Math.round((r.base + r.step[i % 3]) * H), x = Math.round(i * slot), w = Math.ceil(slot) + 1, side = Math.round(slot * 0.13);
      blocks += `<rect x="${x}" y="${y}" width="${w}" height="${H - y}" fill="${C.face}"/><rect x="${x + w - side}" y="${y}" width="${side}" height="${H - y}" fill="${C.side}"/><rect x="${x}" y="${y}" width="${w}" height="26" fill="${C.top}"/>`;
      const p = await fitCut(cuts[r.from + i], slot * 0.76, r.max * H);
      const cx = Math.round(x + (slot - side) / 2);
      shadows += `<ellipse cx="${cx + 8}" cy="${y + 10}" rx="${Math.round(p.w * 0.5)}" ry="13" fill="#000" fill-opacity=".34" filter="url(#b)"/>`;
      goods.push({ p, cx, y });
      spots[r.from + i] = pct(cx, y - p.h * 0.46);
    }
    if (r.n) layers.push({ input: await layerOf(`<defs><filter id="b" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="9"/></filter></defs>${blocks}${shadows}`), left: 0, top: 0 });
    for (const g of goods) layers.push({ input: g.p.png, left: Math.max(0, Math.round(g.cx - g.p.w / 2)), top: Math.max(0, g.y + 10 - g.p.h) });
  }
  return { jpg: await sharp({ create: { width: W, height: H, channels: 3, background: C.bg } }).composite(layers).jpeg({ quality: 88 }).toBuffer(), spots };
}

/** 메뉴판 — 두 칸으로 차리고 한쪽으로 길게 지는 그림자(오린 모양 그대로)를 그린다 */
export async function composeMenu(cuts: CutImage[]): Promise<{ jpg: Buffer; spots: Spot[] }> {
  const rows = Math.ceil(cuts.length / 2);
  const top = 0.135, area = 0.7, rowH = (area / rows) * H;
  const layers: OverlayOptions[] = [{ input: await layerOf(`<circle cx="${W * 0.5}" cy="${H * 0.5}" r="${W * 0.86}" fill="#ffe6a3"/>`), left: 0, top: 0 }];
  const spots: Spot[] = [];
  for (let i = 0; i < cuts.length; i++) {
    const last = cuts.length % 2 === 1 && i === cuts.length - 1;
    const p = await fitCut(cuts[i], W * 0.33, rowH * 0.78);
    const cx = Math.round(W * (last ? 0.5 : i % 2 ? 0.72 : 0.27)), base = Math.round(top * H + rowH * (Math.floor(i / 2) + 0.9));
    if (cuts[i].kind === 'cutout') {
      const alpha = await sharp(p.png).ensureAlpha().extractChannel(3).raw().toBuffer();
      const rgba = Buffer.alloc(p.w * p.h * 4);
      for (let k = 0; k < p.w * p.h; k++) { rgba[k * 4] = 150; rgba[k * 4 + 1] = 82; rgba[k * 4 + 3] = Math.round((alpha[k] ?? 0) * 0.34); }
      // 바닥에 비스듬히 눕힌 그림자 = 발치에서 오른쪽 아래로(뒤집고 기울임)
      const laid = await sharp(rgba, { raw: { width: p.w, height: p.h, channels: 4 } }).affine([[1, -0.62], [0, -0.34]], { background: { r: 150, g: 82, b: 0, alpha: 0 } }).extend({ top: 20, bottom: 20, left: 20, right: 20, background: { r: 150, g: 82, b: 0, alpha: 0 } }).png().toBuffer();
      layers.push({ input: await sharp(laid).blur(5).png().toBuffer(), left: Math.round(cx - p.w / 2) - 20, top: base - 36 });
    }
    layers.push({ input: p.png, left: Math.max(0, Math.round(cx - p.w / 2)), top: Math.max(0, base - p.h) });
    spots.push(pct(cx, base - p.h / 2));
  }
  return { jpg: await sharp({ create: { width: W, height: H, channels: 3, background: '#ffd36b' } }).composite(layers).jpeg({ quality: 88 }).toBuffer(), spots };
}

// ─────────────── 재료 · 견적 ───────────────
/** 장면마다 더 받는 재료(판정 = templateMaterialsOf) */
export interface LookInput {
  /** 인물 = 내 사진 또는 우리 모델 */
  who?: { photo?: string; model?: string };
  photo?: string;
  texture?: string;
  /** slide · clock = 장면을 새로 만들지 · 올린 사진 그대로 */
  scene?: 'make' | 'asis';
  colors?: Array<{ name: string; image: string }>;
  video?: string;
}
export interface LookItem { name: string; price?: number | string; sale_price?: number | string | null; image: string; url: string; x?: number; y?: number; color?: string; chip?: string; scrim?: boolean; line?: string; still?: string }
/** 장면에 넣을 그림 묶음(만들기 · 예시 미리보기가 같은 꼴) */
export interface LookImages { image?: string; fit?: 'cover' | 'cut' | 'card'; still?: string; layer?: string; items?: LookItem[]; video_url?: string; poster_image?: string; palette?: Record<string, unknown> }

/** 만들 그림 수 한 곳(견적 · 확인 · 차감 · 메일이 같은 값) — 재료가 없으면(창의 카드) 가장 적은 수 */
export function imageCountOf(tpl: DmTemplate, x?: LookInput): number {
  switch (tpl.look) {
    case 'float': case 'trio': return 1;
    case 'cover': case 'word': return x?.who?.model ? 1 : 0;
    case 'film': return x?.who?.model ? 3 : 0;
    case 'texture': return !x || x.texture ? 0 : 1;
    case 'slide': case 'clock': return x?.scene === 'make' ? 1 : 0;
    default: return 0;
  }
}
/** 값이 드는 자리의 값 한 곳 — 그 시도에서 이미 낸 키 = 0(다시 만들되 다시 걷지 않는다) */
export const costOf = (paid: ReadonlySet<string>, key: string, source: string): number => (paid.has(key) ? 0 : getCreditCost(source));
export const lookKey = (idem: string, slot: number) => `${idem}:look:${slot}`;
/** 그 시도의 차감 키 가운데 이미 낸 것(원장 한 번 · 못 읽으면 던짐 = 만들기를 시작하지 않는다) */
export const paidKeysOf = (companyId: string, idem: string): Promise<Set<string>> => chargedKeysAmong(companyId, [`${idem}:copy`, `${idem}:poster`, ...[0, 1, 2].map((i) => lookKey(idem, i))]);

// ─────────────── 장면 글 ───────────────
const KEEP = 'Preserve the attached product EXACTLY as provided: do not redraw, restyle, recolor or alter its shape, proportions, packaging or label text in any way. If anything that is not the product is still attached to it (a cable, a hand, a tag, a hanger), leave only that part out. ';
const WEAR = 'Reproduce the attached garment or item EXACTLY: same colour, same pattern, same stripe position, same neckline, cuffs and length, nothing added or removed. ';
const FACE = ' Keep the same face, hair and body as in the reference sheet, natural skin, natural hands.';
const NO_TEXT = ' No text, letters, logos, watermarks or graphics anywhere except what is printed on the product itself.';
const QUALITY = ' Vertical 9:16 full-bleed advertising photograph, vivid colour, crisp studio quality.';
const ROOM = ' Keep the top third and the bottom quarter calm and uncluttered so copy can sit there.';
const TAIL = `${QUALITY}${NO_TEXT}${ROOM}`;
const TWO = 'Two images are attached. The first is the product with a transparent background. The second is a reference sheet of the model. ';
const person = (m: CfModel) => (m.noun === 'man' ? 'He' : 'She');
export const LOOK_PROMPT = {
  float: (bg: string) => `The attached image is a product with a transparent background. ${KEEP}The product floats in mid-air, slightly tilted, large and centred, against a smooth ${bg} gradient studio backdrop. A few translucent glossy ribbons and small spheres of the same colour family drift around it without touching or covering it. Hard clean studio light, realistic highlights and reflections. No people, no hands, no other products, no ingredients.${TAIL}`,
  slide: (bg: string) => `The attached image is a product with a transparent background. ${KEEP}The product stands on a clean surface in the lower half of the frame, large and centred, against a smooth ${bg} studio backdrop with one hard-edged shadow. Bright appetising light. No people, no hands, no other products, no props.${TAIL}`,
  clock: (bg: string) => `The attached image is a product with a transparent background. ${KEEP}The product is lit by a single dramatic spotlight in the middle of the frame against a very dark ${bg.split(' ')[0]} backdrop, a few fine glowing particles rising behind it. No people, no hands, no other products.${TAIL}`,
  texture: 'Extreme macro photograph of the texture of the product in the attached image: a thick generous smear of its cream, gel or liquid in the same colour as the product, swept diagonally across a pale complementary surface, soft peaks, tiny bubbles and wet highlights, seen from above, filling most of the frame. No containers, no people, no hands.' + TAIL,
  cover: (m: CfModel, bg: string) => `${TWO}${KEEP}Magazine cover portrait: the model holds the product next to the cheek, label facing the camera, calm confident gaze, simple elegant styling, head in the middle of the frame with clear space above, plain ${bg.split(' ')[0]} backdrop, soft beauty light. ${person(m)} is the only person.${FACE}${TAIL}`,
  word: (m: CfModel, bg: string) => `${TWO}${KEEP}The model is a friendly shop owner in a neat shirt and a plain apron, holding out the product toward the camera with both hands, label facing the camera, warm laughing smile, waist up, seamless ${bg.split(' to ')[1] || 'pale'} backdrop with a soft shadow. ${person(m)} is the only person.${FACE}${TAIL}`,
  film: [
    (m: CfModel) => `${TWO}${WEAR}The model wears this exact item with simple matching basics, caught mid-step with arms relaxed and a big natural smile, full body in frame, in front of a seamless plain colour wall with a hard clean shadow. ${person(m)} is the only person.${FACE}${TAIL}`,
    (m: CfModel) => `${TWO}${WEAR}The model wears this exact item with simple matching basics, standing tall and facing the camera with a calm gaze, full body in frame, in front of a seamless pastel wall with one large soft shadow. ${person(m)} is the only person.${FACE}${TAIL}`,
    (m: CfModel) => `${TWO}${WEAR}The model wears this exact item with simple matching basics, walking toward the camera, hair and fabric moving slightly, full body in frame, in front of a warm coloured plaster wall in low sunlight. ${person(m)} is the only person.${FACE}${TAIL}`,
  ],
  trio: (n: number) => `Two images are attached. The first shows ${n === 2 ? 'two' : 'three'} different clothes side by side with a transparent background. The second is a reference sheet of three models side by side. ${WEAR}The three models stand close together, arms linked, laughing. ${n === 2 ? 'The left and right models wear the left item, the middle model wears the right item' : 'The left model wears the left item, the middle model wears the middle item, the right model wears the right item'}, all with plain dark trousers. Framed from the hips up in the lower two thirds of the frame, in front of a seamless plain warm colour backdrop, soft hard-edged studio light. This is one single photograph, not a collage: no repeated picture, no split frame, every person appears exactly once. Exactly three people.${FACE}${QUALITY}${NO_TEXT}`,
} as const;

const sheetPng = (m: CfModel) => sharp(fs.readFileSync(path.join(CF_ASSET_DIR, m.sheet.file))).resize({ height: 1100 }).flatten({ background: '#ffffff' }).png().toBuffer();
/** 고를 수 있는 어른 모델 · 자산이 맞는 것만 */
export function lookModelOf(id: unknown): CfModel | null {
  const m = pickableCfModel(id);
  return m && !m.minor && cfAssetOk(m.sheet) ? m : null;
}
const TRIO_MODELS = ['ms-hanjul', 'doyun', 'jian'];
async function trioSheet(): Promise<Buffer> {
  const list = TRIO_MODELS.map(lookModelOf);
  if (list.some((m) => !m)) throw new Error('모델 기준 그림 없음');
  const parts: OverlayOptions[] = [];
  let x = 0;
  for (const m of list) { const b = await sheetPng(m!); parts.push({ input: b, left: x, top: 0 }); x += (await sharp(b).metadata()).width || 0; }
  return sharp({ create: { width: x, height: 1100, channels: 3, background: '#ffffff' } }).composite(parts).png().toBuffer();
}

// ─────────────── 저장 ───────────────
function save(companyId: string, buffer: Buffer, ext: 'jpg' | 'webp'): string {
  const r = storeDmImage(companyId, { buffer, originalName: `look.${ext}`, mimetype: ext === 'jpg' ? 'image/jpeg' : 'image/webp' });
  if (!r.ok) throw new Error(r.error);
  return r.url;
}
const jpgOf = (b: Buffer, width = 1440) => sharp(b).flatten({ background: '#ffffff' }).resize({ width, withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
const cutWebp = async (b: Buffer, trim = true) => sharp(trim ? await sharp(b).trim().png().toBuffer().catch(() => b) : b).resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
/** 메일의 멈춘 그림 = 세로 4 : 5(글 자리를 비운 위쪽을 조금 덜어 냄) · range = 진열대 · 메뉴판처럼 우리가 세운 상품이 다 들어가는 높이 */
export const STILL_RANGE: Partial<Record<TplLook, [number, number]>> = { shelf: [0.24, 0.82], menu: [0.11, 0.87] };
export async function stillOf(jpg: Buffer, range?: [number, number]): Promise<Buffer> {
  const m = await sharp(jpg).metadata();
  const w = m.width || 1, h = m.height || 1, want = Math.round(w * 1.25);
  if (range) return sharp(jpg).extract({ left: 0, top: Math.round(h * range[0]), width: w, height: Math.round(h * (range[1] - range[0])) }).jpeg({ quality: 88 }).toBuffer();
  if (h <= want) return jpg;
  return sharp(jpg).extract({ left: 0, top: Math.min(h - want, Math.round(h * 0.22)), width: w, height: want }).jpeg({ quality: 88 }).toBuffer();
}
/** 준비된 행사 그림(상자 · 캡슐 · 룰렛 · 긁기 · 추첨) — 만들 때 그 회사 폴더로 복사(우리가 예시를 바꿔도 보낸 DM 이 깨지지 않는다) */
export const READY_DIR = path.join(__dirname, '../../../assets/dm-looks');
/** 남긴 행사 셋(룰렛 · 긁기 · 추첨)의 제목 위 큰 그림 — 못 넣으면 그림 없이(지금 화면 그대로) */
export function readyEventImage(companyId: string, blocks: DmTemplate['blocks']): string | null {
  const game = blocks.map((b) => (b.type === 'roulette' ? String((b.props as any)?.game || 'wheel') : b.type === 'lucky_draw' ? 'draw' : '')).find(Boolean);
  const b = game ? readyPhoto(game) : null;
  try { return b ? save(companyId, b, 'jpg') : null; } catch { return null; }
}
const readyPhoto = (name: string): Buffer | null => { try { return fs.readFileSync(path.join(READY_DIR, `${name}.jpg`)); } catch { return null; } };

/** 장면이 쓰는 올린 사진 — own = 인물 · 제형 · 매장 사진 한 장 · list = 상품(또는 색)마다 한 장 */
export interface LookPhotos { own: Buffer | null; list: Buffer[] }
/** 올린 사진은 돈(문구 · 그림)보다 먼저 여기서 전부 읽는다 — 하나라도 못 읽으면 차감 0 으로 끝 · 만들기 안에는 「못 읽은 사진」 갈래가 없다 */
export async function readLookPhotos(companyId: string, tpl: DmTemplate, x: LookInput = {}, products: Array<{ name: string; image: string }> = []): Promise<LookPhotos> {
  if (!tpl.look) return { own: null, list: [] };
  const read = async (url: string, fail: string): Promise<Buffer> => {
    const b = await photoBufferOf(companyId, url);
    if (!b) throw new UserFacingError(422, 'TEMPLATE_PHOTO_READ', `${fail} 차감은 없어요.`);
    return b;
  };
  const own = x.texture || x.who?.photo || x.photo;
  return {
    own: own ? await read(own, '올린 사진을 읽지 못했어요. 사진을 다시 올려 주세요.') : null,
    list: await Promise.all((x.colors || products).map((p) => read(p.image, `「${p.name}」 사진을 읽지 못했어요. 사진을 직접 올려 주세요.`))),
  };
}

type MakeInput = {
  companyId: string; userId: string; tpl: DmTemplate; idem: string; paid: ReadonlySet<string>;
  look: LookInput; photos: LookPhotos; productPhoto: Buffer | null; productUrl?: string;
  products?: Array<{ name: string; price: number; sale_price: number | null; image: string; url: string }>;
};
export type LookMade = { look: LookImages; images: Array<{ slot: number; ok: boolean }> };

/**
 * 첫 장면 그림 한 곳 — 실패한 장 = 올린 사진 그대로 · 값 0(다른 장 · 문구는 그대로 간다).
 * 그림을 새로 만드는 장면은 문구값을 낸 뒤에 불린다 → 안에서 무엇이 막혀도(디스크 · 임시 폴더 · 오려 내기) 던지지 않고 올린 사진으로 초안까지 간다.
 * 새 그림이 없는 장면은 문구 앞에 불린다 → 던지면 차감 없이 끝난다.
 */
export async function makeLookImages(input: MakeInput): Promise<LookMade | null> {
  const { companyId, userId, tpl, idem, paid, look: x, photos } = input;
  if (!tpl.look) return null;
  const kind = tpl.look;
  const count = imageCountOf(tpl, x);
  const images: Array<{ slot: number; ok: boolean }> = [];
  /** 오려 내기 = 임시 폴더 · 파일 정리까지 무엇이 막혀도 사진 카드(한 장이 막혀도 값을 낸 다른 장은 그대로 들어간다) */
  const cutOf = (b: Buffer): Promise<CutImage> => cutoutOrPhoto(b, companyId).catch(() => ({ kind: 'photo', buffer: b }));
  const png = (b: Buffer) => ({ base64: b.toString('base64'), mime: 'image/png' });
  /** 그림 한 장 = 생성 → keep(다듬기 · 이 회사 폴더 저장)까지 됐을 때만 차감 */
  const make = async <T>(slot: number, prompt: string, product: Buffer | null, reference: Buffer | null, keep: (jpg: Buffer) => Promise<T>): Promise<T | null> => {
    const key = lookKey(idem, slot);
    const cost = costOf(paid, key, POSTER_SOURCE);
    try {
      const { result } = await runChargedAi({
        companyId, cost, source: POSTER_SOURCE, createdBy: userId, idempotencyKey: key,
        run: async () => keep(await jpgOf(Buffer.from((await generatePoster(prompt, LOOK_PRESET, product ? png(product) : null, { reference: reference ? png(reference) : null })).base64, 'base64'))),
        accept: () => true,
      });
      images.push({ slot, ok: true });
      return result;
    } catch (e: any) {
      console.warn(`[템플릿 장면] ${tpl.key} ${slot}번 그림 실패 → 올린 사진 그대로:`, e?.message);
      images.push({ slot, ok: false });
      return null;
    }
  };
  /** 만들지 못했다(오려 내기 실패 포함) = 시도한 장으로 세되 값 0 */
  const miss = (slot: number): null => { images.push({ slot, ok: false }); return null; };
  const done = (look: LookImages): LookMade => ({ look, images: images.sort((a, b) => a.slot - b.slot) });
  const cover = async (jpg: Buffer, extra: LookImages = {}): Promise<LookImages> => ({ image: save(companyId, jpg, 'jpg'), still: save(companyId, await stillOf(jpg, STILL_RANGE[kind]), 'jpg'), fit: 'cover', palette: await lookToneOf(jpg), ...extra });
  const photo = input.productPhoto;
  const cardOf = async (cut: CutImage | null): Promise<LookImages> => {
    if (cut?.kind === 'cutout') {
      const h = await hueOfAll([cut.buffer]);
      const bg = h === null ? '#efe9e1' : hsl(h, 0.7, 0.87);
      const deep = h === null ? '#2a2520' : hsl(h, 0.5, 0.13);
      return { image: save(companyId, await cutWebp(cut.buffer), 'webp'), still: input.productUrl, fit: 'cut', palette: { bg, ink: deep, sub: h === null ? '#6a625a' : hsl(h, 0.3, 0.3), soft: h === null ? '#e2dacf' : hsl(h, 0.6, 0.8), line: h === null ? '#d3c9bc' : hsl(h, 0.45, 0.74), top: deep, bottom: deep } };
    }
    const pal = photo ? photoPaletteFromPng(await sharp(photo).resize(200, 200, { fit: 'inside' }).png().toBuffer()) : null;
    const ink = pal ? inkOn(pal.bg) : '#111111';
    return { image: input.productUrl, still: input.productUrl, fit: 'card', palette: { ...(pal || {}), top: ink, bottom: ink } };
  };
  const model = lookModelOf(x.who?.model);
  const goods = (): LookItem[] | undefined => input.products?.map((p, i) => ({ ...p, x: input.products!.length === 2 ? [18, 50][i] : [18, 50, 82][i], y: 74 }));

  if (!count) return scene();
  try { return await scene(); } catch (e: any) {
    console.warn(`[템플릿 장면] ${tpl.key} 실패 → 올린 사진으로:`, e?.message);
    for (let i = 0; i < count; i++) if (!images.some((r) => r.slot === i)) miss(i);
    const first = input.products?.[0]?.image;
    return done(first ? { image: first, still: first, fit: 'card', items: goods() } : await cardOf(null));
  }

  async function scene(): Promise<LookMade> {
  if (kind === 'float' || ((kind === 'slide' || kind === 'clock') && x.scene === 'make')) {
    if (!photo) { miss(0); return done(await cardOf(null)); }
    const cut = await cutOf(photo);
    if (cut.kind !== 'cutout') { miss(0); return done(await cardOf(null)); }
    const bg = backdropOf(await hueOfAll([cut.buffer]));
    return done(await make(0, LOOK_PROMPT[kind](bg), cut.buffer, null, (jpg) => cover(jpg)) || await cardOf(cut));
  }
  if (kind === 'slide' || kind === 'clock') return done(await coverOrCard());
  if (kind === 'through') return done(await throughOf());
  if (kind === 'texture') {
    if (photos.own) return done(await cover(await jpgOf(photos.own)));
    const cut = photo ? await cutOf(photo) : null;
    if (!cut || cut.kind !== 'cutout') { miss(0); return done(await cardOf(null)); }
    return done(await make(0, LOOK_PROMPT.texture, cut.buffer, null, (jpg) => cover(jpg)) || await cardOf(cut));
  }
  if (kind === 'cover' || kind === 'word') {
    const portrait = async (jpg: Buffer): Promise<LookImages> => {
      if (kind === 'word') return cover(jpg);
      // 인물 나누기 = 같은 크기의 투명 그림 한 겹(글자를 머리 뒤로) · 못 나누면 겹 없이(글자는 사진 위 빈 띠)
      const layer = await cutOf(await sharp(jpg).png().toBuffer());
      const same = layer.kind === 'cutout' ? await sharp(layer.buffer).resize({ width: 1080, withoutEnlargement: true }).webp({ quality: 88 }).toBuffer() : null;
      return cover(jpg, same ? { layer: save(companyId, same, 'webp') } : {});
    };
    if (photos.own) return done(await portrait(await jpgOf(photos.own)));
    const cut = photo ? await cutOf(photo) : null;
    if (!model || cut?.kind !== 'cutout') { miss(0); return done(await cardOf(cut)); }
    return done(await make(0, LOOK_PROMPT[kind](model, backdropOf(await hueOfAll([cut.buffer]))), cut.buffer, await sheetPng(model), portrait) || await cardOf(cut));
  }
  if (kind === 'film') {
    const list = input.products || [];
    const sheet = model ? await sheetPng(model) : null;
    const items = await Promise.all(list.map(async (p, i): Promise<LookItem> => {
      const dress = async (jpg: Buffer, saved: Partial<LookItem>): Promise<LookItem> => { const tone = await lookToneOf(jpg); return { ...p, ...saved, color: String(tone.bg), scrim: tone.top_scrim === true }; };
      if (sheet && i < 3) {
        const cut = await cutOf(photos.list[i]);
        // still = 메일 상품 줄에 쓰는 세로 4 : 5(값을 낸 그림 세 장이 메일에도 다 들어간다)
        const worn = cut.kind === 'cutout' ? await make(i, LOOK_PROMPT.film[i](model!), cut.buffer, sheet, async (jpg) => dress(jpg, { image: save(companyId, jpg, 'jpg'), still: save(companyId, await stillOf(jpg), 'jpg') })) : miss(i);
        if (worn) return worn;
      }
      return dress(photos.list[i], {});
    }));
    return done({ image: items[0]?.image, still: items[0]?.still || items[0]?.image, fit: 'cover', items });
  }
  if (kind === 'trio') {
    const list = input.products || [];
    const cuts: CutImage[] = await Promise.all(photos.list.map((b) => cutOf(b)));
    const items = goods()!;
    let worn: LookImages | null = null;
    if (cuts.every((c) => c.kind === 'cutout')) {
      const files: string[] = [];
      try {
        cuts.forEach((c) => { const f = allocTempPath(companyId, 'png').absPath; files.push(f); fs.writeFileSync(f, c.buffer); });
        const row = await groupProductCutouts(files);
        worn = await make(0, LOOK_PROMPT.trio(list.length), Buffer.from(row.base64, 'base64'), await trioSheet(), (jpg) => cover(jpg, { items }));
      } catch (e: any) { console.warn('[템플릿 장면] 셋이 입기 준비 실패:', e?.message); miss(0); } finally { files.forEach((f) => { fs.promises.rm(f, { force: true }).catch(() => {}); }); }
    } else miss(0);
    if (worn) return done(worn);
    // 못 만들었으면 오린(또는 둥근) 상품을 세운 진열대로 — 옷이 한 장에 다 보인다
    const s = await composeShelf(cuts);
    return done(await cover(s.jpg, { items: items.map((it, i) => ({ ...it, ...s.spots[i] })) }));
  }
  if (kind === 'shelf' || kind === 'menu') {
    const list = input.products || [];
    const s = await (kind === 'shelf' ? composeShelf : composeMenu)(await Promise.all(photos.list.map((b): Promise<CutImage> => cutOf(b))));
    return done(await cover(s.jpg, { items: list.map((p, i) => ({ ...p, ...s.spots[i] })) }));
  }
  if (kind === 'colors') {
    const items = await Promise.all((x.colors || []).map(async (c, i): Promise<LookItem> => {
      const pal = photoPaletteFromPng(await sharp(photos.list[i]).flatten({ background: '#ffffff' }).resize(200, 200, { fit: 'inside' }).png().toBuffer());
      return { name: c.name, image: c.image, url: '', color: pal?.bg || '#efece7', chip: await chipOf(photos.list[i]) };
    }));
    return done({ image: items[0]?.image, still: items[0]?.image, items });
  }
  if (kind === 'video') {
    const v = await videoCopy(companyId, x.video || '');
    return done({ image: v.poster, still: v.poster, poster_image: v.poster, video_url: v.url, fit: 'cover', palette: v.palette });
  }
  // night · clinic = 올린 사진 · gift · capsule = 준비된 그림(내 사진으로 바꿀 수 있음)
  const base = photos.own ? await jpgOf(photos.own) : readyPhoto(kind);
  if (!base) throw new UserFacingError(422, 'TEMPLATE_PHOTO_READ', '사진을 읽지 못했어요. 사진을 다시 올려 주세요. 차감은 없어요.');
  return done(await cover(base));
  }

  async function coverOrCard(): Promise<LookImages> {
    if (!photo) return cardOf(null);
    const m = await sharp(photo).metadata();
    // 세로 사진만 화면 가득 · 가로 · 정사각은 잘리므로 둥근 카드
    return (m.height || 0) > (m.width || 1) * 1.25 ? cover(await jpgOf(photo)) : cardOf(null);
  }
  async function throughOf(): Promise<LookImages> {
    const cut = photo ? await cutOf(photo) : null;
    const h = cut ? await hueOfAll([cut.buffer]) : null;
    const bg = h === null ? '#ff5a1f' : hsl(h, 0.78, 0.8);
    const deep = h === null ? '#111111' : hsl(h, 0.75, 0.26);
    const palette = { bg, ink: deep, sub: '#4a4a4a', soft: h === null ? '#ffe3d8' : hsl(h, 0.6, 0.9), line: h === null ? '#f3b9a3' : hsl(h, 0.5, 0.7), top: '#111111', bottom: '#111111' };
    return cut?.kind === 'cutout'
      ? { image: save(companyId, await cutWebp(cut.buffer), 'webp'), still: input.productUrl, fit: 'cut', palette }
      : { image: input.productUrl, still: input.productUrl, fit: 'card', palette };
  }
}

/** 색 고르기 단추 색 = 상품의 으뜸 색(바탕을 뺀 가운데 부분의 평균) */
async function chipOf(b: Buffer): Promise<string> {
  const m = await sharp(b).metadata();
  const w = m.width || 1, h = m.height || 1;
  const { data } = await sharp(b).flatten({ background: '#ffffff' }).extract({ left: Math.floor(w * 0.35), top: Math.floor(h * 0.35), width: Math.max(1, Math.floor(w * 0.3)), height: Math.max(1, Math.floor(h * 0.3)) }).resize(1, 1).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return hex([data[0], data[1], data[2]]);
}

/** 영상 스튜디오 완성 영상 → 가볍게 줄인 사본(소리 없음 · 720 폭 · 12초까지) + 첫 장 그림 · 이 회사 완성 영상만 */
async function videoCopy(companyId: string, jobId: string): Promise<{ url: string; poster: string; palette: Record<string, unknown> }> {
  const hit = /^[0-9a-f-]{36}$/i.test(jobId) ? await videoJobFile(companyId, jobId) : null;
  if (!hit || hit.job.stage !== 'final') throw new UserFacingError(422, 'TEMPLATE_VIDEO', '고른 영상을 찾지 못했어요. 영상 스튜디오에서 완성한 영상을 골라 주세요. 차감은 없어요.');
  const dir = path.join(DM_IMAGE_DIR, companyId);
  fs.mkdirSync(dir, { recursive: true });
  const name = randomUUID();
  const mp4 = path.join(dir, `${name}.mp4`), first = allocTempPath(companyId, 'png');
  const fail = () => { fs.rmSync(mp4, { force: true }); return new UserFacingError(502, 'TEMPLATE_VIDEO', '영상을 넣지 못했어요. 차감은 없어요. 잠시 후 다시 시도해 주세요.'); };
  try {
    const a = await runTool(cfFfmpeg(), ['-y', '-i', hit.abs, '-t', '12', '-an', '-vf', "scale='min(720,iw)':-2", '-c:v', 'libx264', '-preset', 'medium', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], 180_000);
    if (a.code !== 0 || !fs.existsSync(mp4)) throw fail();
    const b = await runTool(cfFfmpeg(), ['-y', '-i', mp4, '-frames:v', '1', first.absPath], 60_000);
    if (b.code !== 0 || !fs.existsSync(first.absPath)) throw fail();
    const jpg = await jpgOf(fs.readFileSync(first.absPath));
    return { url: `/api/dm/v/images/${companyId}/${name}.mp4`, poster: save(companyId, jpg, 'jpg'), palette: await lookToneOf(jpg) };
  } finally { fs.rmSync(first.absPath, { force: true }); }
}
