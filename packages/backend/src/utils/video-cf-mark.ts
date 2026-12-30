/**
 * ★ 2026-12-28 C214 CT 상품 로고 바로잡기 · 사진 다듬기(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §2 · §3)
 *
 * 접수 = Harold 1228 「왜 로고가 반대로 들어가고 로고가 이상하지? 이런거 없어야하는데」 · 1227 「쇼핑몰에 있는거 스크린샷 따서 올리면 누끼따고 되어야하는거아냐?」
 *   - 읽기 readCfPlace = 상품 자리(1228 시험 통과 물음 그대로) → 상품만 자른 그림에서 로고 · 여밈(바로 본 그림과 좌우를 뒤집은 그림에 따로 물어 두 답이 맞을 때만 씀)
 *   - 엔진 글 markSentences(자리 · 여밈 · 선명한 로고 그림) · 자리는 네모로 코드가 계산(좌우를 AI 에게 묻지 않음)
 *   - 관문 C-6 judgeMarks = 완성 원본의 로고를 찾아 잘라 고객 로고와 대조 · 틀린 장은 그 장만 따로 다시 읽어 확정
 *   - 상품이 사진 그대로인가 judgeProductShape(C-5 · ★ C224) = 컷마다 고객 사진과 견줌
 *   - 받은 로고 사진의 문 givenLogo · 사진 다듬기 prepareCfPhoto
 * AI 원천 = video-cf-place(읽기) · video-cf-mark(관문) · 단가표 미등록 = 0크레딧.
 */
import fsp from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { callAIWithFallback } from '../services/ai';
import { findTempFile, isStudioTempFull, removeBackground, writeTempBuffer } from './image-studio';
import { alertPassFailures } from './system-alert';
import { jsonOf, sha256, type CfCheck, type CfMark, type CfMarkBox } from './video-cf';
import { CF_PHOTO_KINDS, type CfPhotoKind } from './video-cf-cast';
import { cfAiPhoto, readCfPhoto } from './video-cf-photo';
import { cfFrameAt } from './video-cf-tools';

type Call = typeof callAIWithFallback;
type Img = { media_type: string; data: string };
const img = (buf: Buffer, mime = 'image/jpeg'): Img => ({ media_type: mime, data: buf.toString('base64') });

/** 로고가 또렷하게 찍힌 것으로 보는 긴 변(원본 픽셀) · 1228 시험 = 27픽셀은 뭉개짐 */
export const MARK_SHARP_PX = 160;
const CLOSEUP_PX = 800;

// ── 네모(0 ~ 1) ───────────────────────────────────────────────────────────

/** AI 답의 네모 칸 [왼, 위, 오른, 아래] 픽셀 → 0 ~ 1 네모 · 없다고 답함(null) = null · 틀린 답(꼴 밖 · 넓이 없음 · 그림 밖으로 2% 넘게 나감) = undefined(다시 묻기 · 「없음」과 섞지 않음) */
export function boxOf(v: unknown, w: number, h: number): CfMarkBox | null | undefined {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length !== 4 || !v.every((n) => typeof n === 'number' && Number.isFinite(n)) || !(w > 0 && h > 0)) return undefined;
  const raw = [v[0] / w, v[1] / h, v[2] / w, v[3] / h];
  if (raw.some((n) => n < -0.02 || n > 1.02)) return undefined;
  const b = raw.map((n) => Math.min(1, Math.max(0, n))) as CfMarkBox;
  return b[2] - b[0] > 0.004 && b[3] - b[1] > 0.004 ? b : undefined;
}
const flip = (b: CfMarkBox): CfMarkBox => [1 - b[2], b[1], 1 - b[0], b[3]];
const midX = (b: CfMarkBox) => (b[0] + b[2]) / 2;
const midY = (b: CfMarkBox) => (b[1] + b[3]) / 2;
/** 같은 자리의 표시인가(가운데끼리 8% 안) */
const near = (a: CfMarkBox, b: CfMarkBox) => Math.abs(midX(a) - midX(b)) <= 0.08 && Math.abs(midY(a) - midY(b)) <= 0.08;
/** 상품 안에서 로고가 있는 쪽(화면 기준) — 상품 폭의 6% 안 = 가운데 */
export function markSide(mark: CfMarkBox, product: CfMarkBox = [0, 0, 1, 1]): CfMark['side'] {
  const d = (midX(mark) - midX(product)) / Math.max(0.001, product[2] - product[0]);
  return Math.abs(d) <= 0.06 ? 'center' : d < 0 ? 'left' : 'right';
}
/** 네모를 k배로 넓혀 자름 → 긴 변 px 로(작으면 키움) JPEG */
async function cropBox(buf: Buffer, b: CfMarkBox, k: number, px: number): Promise<Buffer> {
  const base = await sharp(buf).rotate().flatten({ background: '#ffffff' }).toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = base.info;
  const side = Math.max((b[2] - b[0]) * W, (b[3] - b[1]) * H) * (k - 1);
  const x0 = Math.max(0, Math.floor(b[0] * W - side / 2));
  const y0 = Math.max(0, Math.floor(b[1] * H - side / 2));
  const x1 = Math.min(W, Math.ceil(b[2] * W + side / 2));
  const y1 = Math.min(H, Math.ceil(b[3] * H + side / 2));
  return sharp(base.data).extract({ left: x0, top: y0, width: Math.max(1, x1 - x0), height: Math.max(1, y1 - y0) })
    .resize({ width: px, height: px, fit: 'inside', kernel: 'lanczos3' }).jpeg({ quality: 94 }).toBuffer();
}

// ── 읽기 ─────────────────────────────────────────────────────────────────

const PLACE_SYSTEM = `그림은 고객이 올린 상품 사진 한 장이다(상품만 찍은 사진 · 모델이 입거나 든 사진 · 쇼핑몰 화면 캡처). 영상 광고에 쓸 상품 하나만 잘라 낼 자리를 찾는다. JSON 하나만 낸다: {"tidy": true 또는 false, "box": [왼쪽, 위, 오른쪽, 아래]}
- tidy: 상품만 찍혔고 사람 얼굴 · 화면 글자(가격 · 단추 · 메뉴 · 배지) · 다른 상품이 없으면 true
- box: 팔려는 상품 하나를 빠짐없이 감싸는 가장 작은 네모 · 그림 왼쪽 위가 0, 0 인 픽셀 정수 · 그림 크기는 사용자 글에 있다
- 입고 있는 옷이면 그 옷만 = 위 끝은 턱 아래 옷깃 · 얼굴과 머리카락은 넣지 않는다 · 아래 끝은 그 옷의 밑단
- 사람이 여럿이면 가장 크게 잘 보이는 사람의 것 하나 · 같은 상품 여러 개가 한 묶음이면 묶음 전체
- 화면 캡처면 가장 큰 상품 사진 안의 상품 · 작은 미리보기 그림 · 글자 · 단추는 넣지 않는다`;
const MARK_SYSTEM = `그림은 상품 하나를 잘라 낸 사진이다. 상품 겉면의 브랜드 표시와 앞 여밈만 본다. JSON 하나만 낸다: {"mark": [왼쪽, 위, 오른쪽, 아래] 또는 null, "count": 표시 개수(정수), "top": "left" 또는 "right" 또는 "none"}
- mark: 상품에 붙은 로고 · 자수 · 상표 글자 가운데 가장 눈에 띄는 것 하나를 딱 맞게 감싸는 네모 · 그림 왼쪽 위가 0, 0 인 픽셀 정수 · 목 안쪽 라벨 · 무늬 · 단추 · 주머니 · 그림자는 표시가 아니다 · 없거나 확실하지 않으면 null
- count: 겉면에 보이는 그런 표시의 개수(가슴과 소매에 하나씩 = 2 · 신발 한 켤레에 하나씩 = 2 · 한 표시 안의 그림과 글자는 하나로 센다) · 없으면 0
- top: 앞을 단추로 여미는 옷이고 두 자락이 겹친 모습이 보일 때, 위에 덮인 자락(단춧구멍이 있는 자락)이 그림의 왼쪽이면 left · 오른쪽이면 right · 지퍼 · 당겨 입는 옷 · 옷이 아님 · 잘 안 보임 = none`;

export interface CfPlace { tidy: boolean; box: CfMarkBox; mark: CfMark | null }
/** 상품만 자른 그림에서 읽은 것(on = 사진 속 상품 네모는 readCfPlace 가 붙임) */
type MarkOnCrop = Omit<CfMark, 'on'>;
const PLACE_V = 1;
const placeSide = (abs: string, tempId: string) => path.join(path.dirname(abs), `${tempId}.cfplace.json`);
const reading = new Map<string, Promise<CfPlace | null>>();

/**
 * 이 파일의 그림 물음은 모두 여기 하나 — read 가 답의 꼴을 봄(칸 하나라도 빠지거나 꼴 밖 = undefined → 한 번 더 → 또 그러면 던짐).
 * 틀린 답을 「로고 없음 · 안 뒤집힘 · 통과」로 읽는 자리가 생기지 않게 부르는 쪽은 꼴이 맞는 값만 받는다.
 */
async function ask<T>(call: Call, q: { companyId: string; source: string; code: string; system: string; text: string; images: Img[]; maxTokens?: number }, read: (a: any) => T | undefined): Promise<T> {
  for (let i = 0; i < 2; i++) {
    const v = read(jsonOf(await call({ system: q.system, userMessage: q.text, maxTokens: q.maxTokens ?? 400, temperature: 0, companyId: q.companyId, source: q.source, noCache: true, images: q.images })));
    if (v !== undefined) return v;
  }
  throw new Error(q.code);
}

/** 상품 그림 → 로고 · 여밈(바로 · 뒤집어 두 번 물음 · 두 답이 맞는 것만) */
export async function readMark(product: Buffer, companyId: string, call: Call = callAIWithFallback): Promise<MarkOnCrop | null> {
  const src = await sharp(product).metadata();
  const seen = await sharp(product).resize({ width: 1400, height: 1400, fit: 'inside' }).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = seen.info;
  const back = await sharp(seen.data).flop().jpeg({ quality: 92 }).toBuffer();
  const one = (b: Buffer) => ask(call, { companyId, source: 'video-cf-place', code: 'CF_MARK_READ', system: MARK_SYSTEM, text: `그림 크기 = 가로 ${w} · 세로 ${h} 픽셀. JSON 하나로.`, images: [img(b)] }, (a) => {
    const box = boxOf(a?.mark, w, h);
    return box !== undefined && Number.isInteger(a.count) && ['left', 'right', 'none'].includes(a.top) ? { box, count: a.count as number, top: a.top as string } : undefined;
  });
  const [a, z] = await Promise.all([one(seen.data), one(back)]);
  const [b1, b2] = [a.box, z.box];
  if (!b1 || !b2) return null;
  const m = flip(b2);
  if (!near(b1, m)) return null;
  const front = (a.top === 'left' && z.top === 'right') || (a.top === 'right' && z.top === 'left') ? (a.top as 'left' | 'right') : null;
  const px = Math.max((b1[2] - b1[0]) * (src.width ?? w), (b1[3] - b1[1]) * (src.height ?? h));
  return { box: b1, side: markSide(b1), front, sharp: px >= MARK_SHARP_PX, ...(Math.max(a.count, z.count) > 1 ? { many: true as const } : {}) };
}

/** 사진 한 장의 상품 자리 · 로고(지문 같은 답 = 그대로 · 못 읽음 = null = 지금 길 그대로 · 사진을 막지 않음) */
export function readCfPlace(companyId: string, tempId: string, call: Call = callAIWithFallback): Promise<CfPlace | null> {
  const key = `${companyId}/${tempId}`;
  const now = reading.get(key);
  if (now) return now;
  const p = readPlaceOnce(companyId, tempId, call).finally(() => { reading.delete(key); });
  reading.set(key, p);
  return p;
}
async function readPlaceOnce(companyId: string, tempId: string, call: Call): Promise<CfPlace | null> {
  const f = findTempFile(companyId, tempId);
  if (!f) return null;
  const buf = await fsp.readFile(f.absPath);
  const sha = sha256(buf);
  try {
    const c = JSON.parse(await fsp.readFile(placeSide(f.absPath, tempId), 'utf8'));
    if (c?.v === PLACE_V && c.sha256 === sha) return { tidy: c.tidy, box: c.box, mark: c.mark };
  } catch { /* 없음 = 읽음 */ }
  try {
    const p = await cfAiPhoto(buf, f.mime);
    const m = await sharp(p.buf).rotate().metadata();
    const [w, h] = (m.orientation ?? 1) >= 5 ? [m.height ?? 0, m.width ?? 0] : [m.width ?? 0, m.height ?? 0];
    const { box, tidy } = await ask(call, { companyId, source: 'video-cf-place', code: 'CF_PLACE', system: PLACE_SYSTEM, text: `그림 크기 = 가로 ${w} · 세로 ${h} 픽셀. JSON 하나로.`, images: [img(p.buf, p.mime)] }, (a) => {
      const b = boxOf(a?.box, w, h);
      return b && typeof a.tidy === 'boolean' ? { box: b, tidy: a.tidy as boolean } : undefined;
    });
    const crop = await cutBox(buf, box);
    const m1 = await readMark(crop, companyId, call);
    const place: CfPlace = { tidy, box, mark: m1 && { on: box, ...m1 } };
    await fsp.writeFile(placeSide(f.absPath, tempId), JSON.stringify({ v: PLACE_V, sha256: sha, ...place })).catch(() => undefined);
    return place;
  } catch (e: any) {
    await alertPassFailures({ pass: 'video-cf-place', title: '영상 상품 로고 읽기', failures: [{ companyId, error: String(e?.message || e).slice(0, 160), key: `video-cf-place:${companyId}` }], action: '서버 로그 · AI 원천 video-cf-place 답 확인' }).catch(() => undefined);
    return null;
  }
}
/** 네모 그대로 자름(원본 크기 · 여백 pad = 네모 긴 변의 비율) */
async function cutBox(buf: Buffer, b: CfMarkBox, pad = 0): Promise<Buffer> {
  const base = await sharp(buf).rotate().flatten({ background: '#ffffff' }).toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = base.info;
  const add = Math.max((b[2] - b[0]) * W, (b[3] - b[1]) * H) * pad;
  const left = Math.max(0, Math.floor(b[0] * W - add));
  const top = Math.max(0, Math.floor(b[1] * H - add));
  return sharp(base.data).extract({ left, top, width: Math.max(1, Math.min(W, Math.ceil(b[2] * W + add)) - left), height: Math.max(1, Math.min(H, Math.ceil(b[3] * H + add)) - top) }).jpeg({ quality: 95 }).toBuffer();
}

/** 상품 사진 속 로고 조각(상품 네모 on 안의 로고 네모 box · 엔진 · 관문 · 화면 대조의 기준) */
export async function markCrop(photo: Buffer, mark: Pick<CfMark, 'on' | 'box'>): Promise<Buffer> {
  return cropBox(await cutBox(photo, mark.on), mark.box, 1.6, CLOSEUP_PX);
}

// ── 받은 로고 사진의 문(§2-2) ──────────────────────────────────────────────

const SAME_SYSTEM = `첫 그림은 상품 사진에서 잘라 낸 로고 조각이다(작아서 흐릴 수 있다). 둘째 그림은 고객이 따로 올린 로고 그림이다. JSON 하나만 낸다: {"same": "yes" 또는 "no" 또는 "unclear", "clear": true 또는 false, "box": [왼쪽, 위, 오른쪽, 아래] 또는 null}
- same: 둘째 그림에 첫 그림과 같은 브랜드 표시가 있으면 yes · 분명히 다른 표시면 no · 첫 그림이 흐려 가릴 수 없으면 unclear · 색만 다른 것은 yes
- clear: 둘째 그림에서 그 표시의 윤곽과 글자가 또렷하면 true · 흐리거나 뭉개졌으면 false
- box: 둘째 그림에서 그 표시를 딱 맞게 감싸는 네모 · 왼쪽 위가 0, 0 인 픽셀 정수 · 그림 전체가 표시면 null`;
export type GivenLogo = { ok: true; buf: Buffer } | { ok: false; code: 'LOGO_GONE' | 'LOGO_NO_MARK' | 'LOGO_DIFFERENT' | 'LOGO_BLOCKED' | 'LOGO_UNREAD' | 'LOGO_SMALL'; message: string };
/** 고객이 준 로고 사진 → 엔진에 보낼 로고 조각(얼굴 · 노출 = 거절 · 상품의 로고와 분명히 다름 = 거절 · 받은 사진 그대로는 쓰지 않음) */
export async function givenLogo(companyId: string, logoTempId: string, productTempId: string, call: Call = callAIWithFallback): Promise<GivenLogo> {
  const f = findTempFile(companyId, logoTempId);
  const p = findTempFile(companyId, productTempId);
  if (f && p) {
    // 넣을 때 · 대본 때 · 접수 때 같은 답(두 사진의 지문이 같으면 통과한 조각을 그대로 · AI 다시 부르지 않음)
    const key = sha256(Buffer.concat([await fsp.readFile(f.absPath), await fsp.readFile(p.absPath)]));
    const kept = await fsp.readFile(passedLogo(f.absPath, logoTempId, key)).catch(() => null);
    if (kept) return { ok: true, buf: kept };
    const out = await checkLogo(companyId, f, p, logoTempId, productTempId, call);
    if (out.ok) await fsp.writeFile(passedLogo(f.absPath, logoTempId, key), out.buf).catch(() => undefined);
    return out;
  }
  return { ok: false, code: 'LOGO_GONE', message: '로고 사진을 찾지 못했어요. 다시 올려 주세요.' };
}
const passedLogo = (abs: string, id: string, key: string) => path.join(path.dirname(abs), `${id}.cflogo-${key.slice(0, 16)}.jpg`);
type Temp = NonNullable<ReturnType<typeof findTempFile>>;
const LOGO_UNREAD: GivenLogo = { ok: false, code: 'LOGO_UNREAD', message: '로고 사진을 확인하지 못했어요. 잠시 뒤 다시 올려 주세요.' };
async function checkLogo(companyId: string, f: Temp, p: Temp, logoTempId: string, productTempId: string, call: Call): Promise<GivenLogo> {
  const place = await readCfPlace(companyId, productTempId, call);
  if (!place?.mark) return { ok: false, code: 'LOGO_NO_MARK', message: '상품 사진에서 로고를 찾지 못했어요. 로고 사진을 빼고 만들어 주세요.' };
  const read = await readCfPhoto(companyId, logoTempId, call);
  if (!read.ok) return LOGO_UNREAD;
  if (read.read.face || read.read.exposed) return { ok: false, code: 'LOGO_BLOCKED', message: '로고만 나온 사진으로 바꿔 주세요.' };
  const buf = await fsp.readFile(f.absPath);
  const seen = await sharp(buf).rotate().flatten({ background: '#ffffff' }).resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 94 }).toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = seen.info;
  const productMark = await markCrop(await fsp.readFile(p.absPath), place.mark);
  const a = await ask(call, { companyId, source: 'video-cf-place', code: 'CF_LOGO_SAME', system: SAME_SYSTEM, text: `둘째 그림 크기 = 가로 ${w} · 세로 ${h} 픽셀. JSON 하나로.`, images: [img(productMark), img(seen.data)] }, (r) => {
    const b = boxOf(r?.box, w, h);
    return b !== undefined && ['yes', 'no', 'unclear'].includes(r.same) && typeof r.clear === 'boolean' ? { same: r.same as string, clear: r.clear as boolean, box: b } : undefined;
  }).catch(() => null);
  if (!a) return LOGO_UNREAD;
  if (a.same === 'no') return { ok: false, code: 'LOGO_DIFFERENT', message: '상품에 붙은 로고와 달라 보여요. 같은 로고가 크게 나온 사진으로 바꿔 주세요.' };
  const box = a.box ?? ([0, 0, 1, 1] as CfMarkBox);   // null = 그림 전체가 그 표시
  const real = await sharp(buf).metadata();
  const px = Math.max((box[2] - box[0]) * w, (box[3] - box[1]) * h) * Math.max(1, Math.max(real.width ?? 0, real.height ?? 0) / Math.max(w, h));
  if (!a.clear || px < MARK_SHARP_PX) return { ok: false, code: 'LOGO_SMALL', message: '로고가 작거나 흐려요. 더 크고 또렷하게 나온 로고 사진으로 바꿔 주세요.' };
  return { ok: true, buf: await cropBox(buf, box, 1.4, CLOSEUP_PX) };
}

// ── 엔진 글(§2-3 · 1228 통과본 문장) ───────────────────────────────────────

const OTHER = { left: 'right', right: 'left' } as const;
/** 로고 · 여밈 문단 하나(closeup = 맨 뒤 참조 그림이 선명한 로고 · worn = 사람이 입음) */
export function markSentences(mark: CfMark, noun: string, opts: { worn: boolean; closeup: boolean }): string {
  const S = mark.side;
  return [
    `Logo of the ${noun}, the same in every cut: every shot is a normal un-mirrored picture.`,
    mark.many
      ? `The ${noun} carries its own brand marks exactly where they are in the product photo, each the right way round; none is redrawn, mirrored, moved, removed or added.`
      : S === 'center'
      ? `The ${noun} carries its own brand mark exactly where it is in the product photo, the right way round.`
      : `The brand mark sits on the ${S.toUpperCase()} side of the frame${opts.worn ? `, which is the wearer's own ${OTHER[S]} side` : ''}, exactly where it is in the product photo. The ${OTHER[S]} side of the ${noun} carries no mark.`,
    mark.many ? '' : 'There is exactly one such mark; it is never redrawn, never mirrored and never added a second time.',
    opts.closeup ? `The last reference image is a sharp enlarged close-up of ${mark.many ? 'one of those marks' : 'that one mark'}: copy its exact shape from there. It is a detail of the same ${noun}, not another object in the scene.` : '',
    mark.front
      ? `The ${noun} closes as in the product photo: the front panel on the ${mark.front.toUpperCase()} side of the frame lies on top and carries the buttonholes, its folded edge runs down just to the ${OTHER[mark.front].toUpperCase()} of the row of buttons, and the panel on the ${OTHER[mark.front]} side of the frame tucks underneath it.`
      : '',
  ].filter(Boolean).join(' ');
}

/** 출연 = 상품마다 자리만(여러 사람이 서 있어 「화면 쪽」 대신 「그 상품에서」 · 그림은 보내지 않음) */
export function castMarkText(list: Array<{ mark: CfMark; noun: string }>): string {
  if (!list.length) return '';
  return [
    'Logos, the same in every cut: every shot is a normal un-mirrored picture.',
    ...list.map(({ mark, noun }) => (mark.many
      ? `The ${noun} carries its own brand marks exactly where they are in its product photo.`
      : mark.side === 'center'
      ? `The ${noun} carries its own brand mark exactly where it is in its product photo.`
      : `The brand mark of the ${noun} sits on the ${mark.side.toUpperCase()} side of that product as seen in the frame, exactly where it is in its product photo; its ${OTHER[mark.side]} side carries no mark.`)),
    list.some((l) => l.mark.many)
      ? 'No mark is redrawn, mirrored, moved, removed or added.'
      : 'Each of these products carries exactly one such mark; it is never redrawn, never mirrored and never added a second time.',
  ].join(' ');
}

// ── 관문 C-6(§2-4) ────────────────────────────────────────────────────────

const FIND_SYSTEM = `첫 그림은 고객 상품에 붙은 로고를 크게 자른 것이다. 둘째 그림은 그 상품 사진이다. 그 뒤 그림은 영상에서 뽑은 장이다(1번부터). 장마다 그 상품에 붙은 그 로고 자리에 있는 표시를 찾는다. 모양이 조금 달라도 상품의 로고 자리 표시면 적는다.
JSON 하나만 낸다: {"frames": [{"i": 장 번호, "marks": [[왼쪽, 위, 오른쪽, 아래], ...], "front": [왼쪽, 위, 오른쪽, 아래] 또는 null}]}
- 모든 장을 순서대로 하나씩 적는다 · 네모 = 그 장 왼쪽 위가 0, 0 인 픽셀 정수 · 장 크기는 사용자 글에 있다
- marks: 상품에 보이는 로고 표시마다 딱 맞는 네모 · 안 보이면 [] · 무늬 · 단추 · 주름은 표시가 아니다
- front: 상품의 앞면이 좌우 끝까지 다 보이면 그 상품을 감싸는 네모 · 일부만 보이거나 옆 · 뒤가 보이면 null`;
const COMPARE_SYSTEM = `첫 그림은 고객 상품의 진짜 로고다. 그 뒤 그림은 광고 영상의 여러 장에서 로고 자리를 잘라 키운 것이다(1번부터). 조각마다 첫 그림과 견준다.
JSON 하나만 낸다: {"shots": [{"i": 번호, "same": "yes" 또는 "no" 또는 "unclear", "mirrored": true 또는 false}]}
- same: 모양이 같으면 yes · 분명히 다른 모양(부분이 늘거나 빠짐 · 다른 그림 · 다른 글자)이면 no · 작거나 흐리거나 주름 · 움직임으로 가릴 수 없으면 unclear · 색 · 밝기 · 실 결 · 비스듬한 각도 차이는 다른 것이 아니다
- mirrored: 첫 그림을 좌우로 뒤집은 모양이 분명하면 true · 그 밖 false`;

export type MarkResult = 'ok' | 'wrong' | 'flicker' | 'unclear';
export interface MarkShot { n: number; at: number; result: MarkResult; why?: string }
interface Look { at: number; /** 그 장에서 표시의 자리 */ box: CfMarkBox; crop: Buffer; result: Exclude<MarkResult, 'flicker'>; why?: string }

/** 같은 장을 두 번 읽은 표시끼리 하나씩 짝(가까운 것부터 · 하나는 한 번만 · 자리가 다르면 짝 없음) */
function pairLooks(a: Look[], b: Look[]): Map<Look, Look> {
  const gap = ([x, y]: readonly [Look, Look]) => Math.hypot(midX(x.box) - midX(y.box), midY(x.box) - midY(y.box));
  const out = new Map<Look, Look>();
  const used = new Set<Look>();
  const all = a.flatMap((x) => b.map((y) => [x, y] as const)).filter(([x, y]) => near(x.box, y.box)).sort((p, q) => gap(p) - gap(q));
  for (const [x, y] of all) if (!out.has(x) && !used.has(y)) { out.set(x, y); used.add(y); }
  return out;
}

/** 볼 시각 — 컷마다 가운데 + 1초 간격 · 컷 바뀜 0.2초 안은 뺌 · 최대 10 */
export function markTimes(scenes: number[], durationSec: number): number[] {
  const edges = [0, ...scenes, durationSec];
  const mids = edges.slice(1).map((e, i) => Math.round(((edges[i] + e) / 2) * 10) / 10);
  const free = (t: number) => t > 0.2 && t < durationSec - 0.2 && scenes.every((s) => Math.abs(s - t) > 0.2);
  const grid = Array.from({ length: Math.floor(durationSec) }, (_, i) => i + 0.5).filter(free);
  const out = mids.filter(free);
  for (const t of grid) if (out.length < 10 && out.every((o) => Math.abs(o - t) >= 0.5)) out.push(t);
  return out.slice(0, 10).sort((a, b) => a - b);
}
/** 한 장의 판정(순수) — 개수 · 자리 · 뒤집힘 · 모양(strict = 고객 로고가 선명할 때만 모양으로 탈락 · many = 원래 표시가 여럿인 상품 = 개수 · 자리 · 모양으로는 떨어뜨리지 않음) */
export function markVerdict(i: { count: number; side: CfMark['side'] | null; wantSide: CfMark['side'] | null; same: string; mirrored: boolean; strict: boolean; many?: boolean }): { result: Look['result']; why?: string } {
  if (i.count > 1 && !i.many) return { result: 'wrong', why: '로고가 둘' };
  if (!i.many && i.side && i.wantSide && i.wantSide !== 'center' && i.side !== 'center' && i.side !== i.wantSide) return { result: 'wrong', why: '로고가 반대쪽' };
  if (i.mirrored) return { result: 'wrong', why: '로고 좌우가 뒤집힘' };
  if (i.same === 'no') return i.strict && !i.many ? { result: 'wrong', why: '로고 모양이 다름' } : { result: 'unclear' };
  return i.same === 'yes' ? { result: 'ok' } : { result: 'unclear' };
}

export interface MarkGateInput {
  file: string; dir: string; scenes: number[]; durationSec: number; companyId: string;
  products: Array<{ n: number; photo: Buffer; ref: Buffer; mark: CfMark; wear: boolean; strict: boolean }>;
}
/** 로고 관문 — 상품마다 장에서 로고를 찾아 잘라 견줌 → 틀린 장 = 그 장만 따로 다시 읽음 → 또 틀림이면 탈락 · AI 답을 못 읽음 = 던짐(검사 도구 오류와 같은 길) */
export async function judgeMarks(g: MarkGateInput, call: Call = callAIWithFallback): Promise<{ check: CfCheck; marks: Array<{ product: number; shots: MarkShot[] }> }> {
  const work = path.join(g.dir, 'marks');
  await fsp.mkdir(work, { recursive: true });
  const cache = new Map<number, Promise<Buffer>>();
  const frame = (t: number) => { const c = cache.get(t) ?? cfFrameAt(g.file, t, path.join(work, `${t.toFixed(2)}.png`)); cache.set(t, c); return c; };
  const times = markTimes(g.scenes, g.durationSec);
  /** 장마다 보인 표시마다 하나(표시가 하나인 상품 = 첫 표시만 · 둘 이상 보이면 그것만으로 틀림) */
  const look = async (p: MarkGateInput['products'][number], ts: number[], close = false): Promise<Look[]> => {
    if (!ts.length) return [];
    const full: Buffer[] = [];
    for (const t of ts) full.push(await frame(t));
    const small = await Promise.all(full.map((b) => sharp(b).resize({ width: close ? 1080 : 720 }).jpeg({ quality: 90 }).toBuffer({ resolveWithObject: true })));
    const { width: w, height: h } = small[0].info;
    const photo = await sharp(p.photo).resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const found = await ask(call, {
      companyId: g.companyId, source: 'video-cf-mark', code: 'CF_MARK_FIND', system: FIND_SYSTEM, maxTokens: 2000,
      text: `로고 1장 + 상품 사진 1장 + 장 ${ts.length}장. 장 크기 = 가로 ${w} · 세로 ${h} 픽셀. 모든 장을 JSON 으로.`, images: [img(p.ref), img(photo), ...small.map((s) => img(s.data))],
    }, (a) => {
      const rows = ts.map((_, i) => {
        const row = Array.isArray(a?.frames) ? a.frames.find((f: any) => f?.i === i + 1) : null;
        const boxes = Array.isArray(row?.marks) ? (row.marks as unknown[]).map((b) => boxOf(b, w, h)) : [undefined];
        const front = boxOf(row?.front, w, h);
        return boxes.every(Boolean) && front !== undefined ? { boxes: boxes as CfMarkBox[], front } : undefined;
      });
      return rows.every(Boolean) ? (rows as Array<{ boxes: CfMarkBox[]; front: CfMarkBox | null }>) : undefined;
    });
    const seen: Array<{ at: number; box: CfMarkBox; crop: Buffer; count: number; side: CfMark['side'] | null }> = [];
    for (const [i, t] of ts.entries()) {
      const { boxes, front } = found[i];
      for (const b of boxes.slice(0, p.mark.many ? 4 : 1)) seen.push({ at: t, box: b, crop: await cropBox(full[i], b, 1.8, close ? 900 : 512), count: boxes.length, side: front ? markSide(b, front) : null });
    }
    if (!seen.length) return [];
    const same = await ask(call, {
      companyId: g.companyId, source: 'video-cf-mark', code: 'CF_MARK_COMPARE', system: COMPARE_SYSTEM, maxTokens: 2000,
      text: `진짜 로고 1장 + 조각 ${seen.length}장. 모든 조각을 JSON 으로.`, images: [img(p.ref), ...seen.map((s) => img(s.crop))],
    }, (c) => {
      const rows = seen.map((_, i) => (Array.isArray(c?.shots) ? c.shots.find((x: any) => x?.i === i + 1) : null));
      return rows.every((r: any) => r && ['yes', 'no', 'unclear'].includes(r.same) && typeof r.mirrored === 'boolean') ? (rows as Array<{ same: string; mirrored: boolean }>) : undefined;
    });
    return seen.map((s, i) => ({ at: s.at, box: s.box, crop: s.crop, ...markVerdict({ count: s.count, side: s.side, wantSide: p.wear ? p.mark.side : null, same: same[i].same, mirrored: same[i].mirrored, strict: p.strict, many: p.mark.many }) }));
  };
  const notes: string[] = [];
  const at: number[] = [];
  const marks: Array<{ product: number; shots: MarkShot[] }> = [];
  for (const p of g.products) {
    const first = await look(p, times);
    // 한 장의 답 = 틀린 표시가 하나라도 있으면 그 장 하나만 크게 따로 다시 읽음 → 또 틀림 = 확정(한 장이라도 탈락) ·
    //   처음 틀렸던 표시가 저마다 짝을 찾아 다 맞음 = 첫 판독의 흔들림 · 하나라도 가릴 수 없거나 다시 못 찾음 = 그 표시를 눈으로 볼 장
    const shots: Array<{ at: number; crop: Buffer; result: MarkResult; why?: string }> = [];
    for (const t of times) {
      const all = first.filter((l) => l.at === t);
      const bad = all.filter((l) => l.result === 'wrong');
      if (!bad.length) { const l = all.find((x) => x.result === 'unclear') ?? all[0]; if (l) shots.push(l); continue; }
      const again = await look(p, [t], true);
      const still = again.find((l) => l.result === 'wrong');
      const mate = pairLooks(all, again);
      const open = bad.find((b) => mate.get(b)?.result !== 'ok');
      shots.push(still ?? (open ? { ...open, result: 'unclear' } : { ...bad[0], result: 'flicker' }));
    }
    // 남기는 넷 = 틀림 → 처음에 틀려 보였는데 가릴 수 없는 장(사람이 꼭 봐야 함) → 흔들림 → 맞음 → 그냥 읽기 어려움
    const rank = (s: (typeof shots)[number]) => (s.result === 'unclear' && s.why ? 1 : { wrong: 0, flicker: 2, ok: 3, unclear: 4 }[s.result]);
    const keep = [...shots].sort((a, b) => rank(a) - rank(b) || a.at - b.at).slice(0, 4);
    await fsp.writeFile(path.join(g.dir, `mark-p${p.n}-ref.jpg`), p.ref);
    for (const [i, s] of keep.entries()) await fsp.writeFile(path.join(g.dir, `mark-p${p.n}-${i + 1}.jpg`), s.crop);
    marks.push({ product: p.n, shots: keep.map((s, i) => ({ n: i + 1, at: s.at, result: s.result, ...(s.why ? { why: s.why } : {}) })) });
    for (const s of shots) if (s.result === 'wrong') { at.push(s.at); notes.push(`${s.at.toFixed(1)}초 ${s.why}`); }
  }
  await fsp.rm(work, { recursive: true, force: true }).catch(() => undefined);
  return { check: { gate: 'C-6', ok: !notes.length, notes, at }, marks };
}

// ── 상품이 사진 그대로인가(C-5 · 상품 CF 두 연출 · C224 §4-8) ─────────────────

/**
 * ★ 1230 C224 서버 실측 — 서른 장을 한꺼번에 보이고 「걸린 장만 적어라」로 물었더니 흠 있는 두 편(뚜껑 열림 + 띠 사라짐 · 상자 모양)에 빈 답이 왔다.
 *   못 본 것과 이상 없음이 같은 답이 되지 않게 = 장마다 모습을 먼저 적고 네 물음에 저마다 답한다 · 빠진 칸 = 다시 묻기 → 또 빠지면 던짐.
 */
const SHAPE_SYSTEM = `첫 그림은 고객이 파는 상품의 사진이다. 그 뒤 그림은 그 상품의 광고 영상에서 뽑은 장이다(1번부터). 장마다 그 상품이 사진과 같은 상품 · 같은 상태인지 견준다. 광고가 예쁜지는 보지 않는다.
JSON 하나만 낸다: {"photo": "사진 속 상품의 모양과 붙어 있는 것을 빠짐없이 한 줄(뚜껑 · 줄 · 띠 · 끈 · 라벨 · 단추)", "shots": [{"i": 번호, "look": "이 장의 상품이 보이는 그대로 한 줄", "part": "all" 또는 "some" 또는 "none", "open": true 또는 false, "lost": true 또는 false, "added": true 또는 false, "shape": true 또는 false}]}
- 모든 장을 순서대로 하나씩 적는다 · look 을 먼저 적고 photo 와 견주어 나머지를 답한다
- part: 상품 전체가 보이면 all · 한 부분만 보이면 some · 상품이 없고 배경이나 재료(방울 · 실 · 천 · 리본 · 알갱이 · 빛)만 보이면 none(나머지는 모두 false)
- open: 사진에서 닫힌 뚜껑이나 묶인 포장이 열려 있거나 풀려 있으면 true
- lost: 사진에서 상품에 붙어 있는 것이, 그 자리가 이 장에 보이는데도 없으면 true · 화면 밖이거나 각도 때문에 안 보이는 것은 false
- added: 사진에 없는 줄 · 띠 · 표식 · 부품이 상품에 붙어 있으면 true · 상품 위를 지나는 빛 · 곁에 있거나 얹힌 재료 · 그림자 · 물방울은 false
- shape: 상품이 사진과 분명히 다른 물건이면 true(비율이나 윤곽이 다름 · 녹거나 끊기거나 겹침) · 보는 각도 · 거리 · 빛 · 색감 · 옷 주름이 다른 것, 여러 개인 상품의 하나만 보이는 것은 false
- 또렷하지 않아 가릴 수 없으면 false`;
const SHAPE_WHY = { open: '상품이 사진과 다르게 열리거나 풀림', lost: '상품에 붙어 있던 것이 사라짐', added: '상품에 없던 것이 생김', shape: '상품 모양이 사진과 다름' } as const;
export type ShapeShot = { look: string; part: 'all' | 'some' | 'none' } & Record<keyof typeof SHAPE_WHY, boolean>;
const SHAPE_KEYS = Object.keys(SHAPE_WHY) as Array<keyof typeof SHAPE_WHY>;

/** 볼 시각 = 컷마다 움직임이 끝난 뒤 두 장(끝 1.2초 · 0.4초 앞) — 재료가 제자리로 오는 도중은 흠이 아니다 */
export function shapeTimes(scenes: number[], durationSec: number): number[] {
  const edges = [0, ...scenes, durationSec];
  return edges.slice(1).flatMap((end, i) => [1.2, 0.4].map((back) => Math.round(Math.max(edges[i] + 0.2, end - back) * 100) / 100));
}
/** 답 읽기(순수) — 장이 하나라도 빠지거나 칸이 꼴 밖 = undefined(다시 묻기) */
export function readShapeShots(a: any, count: number): ShapeShot[] | undefined {
  const rows = Array.from({ length: count }, (_, i) => (Array.isArray(a?.shots) ? a.shots.find((s: any) => s?.i === i + 1) : null));
  return rows.every((r: any) => r && typeof r.look === 'string' && ['all', 'some', 'none'].includes(r.part) && SHAPE_KEYS.every((k) => typeof r[k] === 'boolean')) ? rows : undefined;
}
/** 판정(순수) = 한 컷의 두 장이 모두 걸릴 때만 탈락(한 장만 = 판독의 흔들림) · 상품이 안 보이는 장 = 볼 것 없음 */
export function shapeVerdict(shots: ShapeShot[], times: number[]): CfCheck {
  const bad = (s?: ShapeShot) => (s && s.part !== 'none' ? SHAPE_KEYS.filter((k) => s[k]) : []);
  const notes: string[] = [];
  const at: number[] = [];
  for (let i = 0; i < shots.length; i += 2) {
    const [a, b] = [bad(shots[i]), bad(shots[i + 1])];
    if (!a.length || !b.length) continue;
    at.push(times[i + 1]);
    notes.push(`${times[i + 1].toFixed(1)}초 ${b.map((k) => SHAPE_WHY[k]).join(' · ')}`);
  }
  return { gate: 'C-5', ok: !notes.length, notes, at };
}
/** 상품 CF 한 편 → 컷마다 고객 사진과 견줌(photo = 엔진에 보낸 상품 사진) */
export async function judgeProductShape(g: { file: string; dir: string; scenes: number[]; durationSec: number; companyId: string; photo: Buffer }, call: Call = callAIWithFallback): Promise<{ check: CfCheck; shots: ShapeShot[] }> {
  const work = path.join(g.dir, 'shape');
  await fsp.mkdir(work, { recursive: true });
  const times = shapeTimes(g.scenes, g.durationSec);
  const fit = (b: Buffer, px: number) => sharp(b).rotate().flatten({ background: '#ffffff' }).resize({ width: px, height: px, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  const images = [img(await fit(g.photo, 1000))];
  for (const [i, t] of times.entries()) images.push(img(await fit(await cfFrameAt(g.file, t, path.join(work, `${i}.png`)), 1000)));
  await fsp.rm(work, { recursive: true, force: true }).catch(() => undefined);
  const shots = await ask(call, {
    companyId: g.companyId, source: 'video-cf-frames', code: 'CF_SHAPE_READ', system: SHAPE_SYSTEM, maxTokens: 3000,
    text: `상품 사진 1장 + 장 ${times.length}장. 모든 장을 JSON 으로.`, images,
  }, (a) => readShapeShots(a, times.length));
  return { check: shapeVerdict(shots, times), shots };
}

// ── 사진 다듬기(§3 · 쇼핑몰 캡처 → 상품만) ─────────────────────────────────

const KEEP_SYSTEM = `첫 그림은 고객이 올린 사진이다. 둘째 그림은 거기서 팔려는 상품만 잘라 흰 바탕에 올린 것이다. JSON 하나만 낸다: {"good": true 또는 false}
- good: 둘째 그림이 첫 그림의 주된 상품 그것이고(색 · 모양 · 무늬 · 로고 자리가 같음) 상품의 큰 부분이 잘려 나가지 않았고 사람 얼굴 · 화면 글자가 없으면 true · 다른 상품이 남았거나 많이 잘렸거나 판별하기 어려우면 false`;
/** 만들지 않는 종류 = 지금 문이 따로 다룸(노출 · 아이) */
const SKIP: readonly CfPhotoKind[] = ['swim', 'under'];
/**
 * 올린 사진 → 영상에 쓸 사진(단정한 사진 · 노출 · 수영복 · 속옷 · 어떤 실패든 = 올린 사진 그대로).
 * 바꾸는 것은 새 사진을 다시 읽어 얼굴 · 노출이 없고 · 종류가 같고 · 같은 상품임을 확인했을 때만.
 */
export async function prepareCfPhoto(companyId: string, tempId: string, call: Call = callAIWithFallback): Promise<{ tempId: string; changed: boolean }> {
  const same = { tempId, changed: false };
  const f = findTempFile(companyId, tempId);
  if (!f) return same;
  const [read, place] = await Promise.all([readCfPhoto(companyId, tempId, call), readCfPlace(companyId, tempId, call)]);
  if (!read.ok || !place || read.read.exposed || SKIP.includes(read.read.kind) || (place.tidy && !read.read.face)) return same;
  if ((place.box[2] - place.box[0]) * (place.box[3] - place.box[1]) < 0.04 || isStudioTempFull(companyId)) return same;
  const work = `${f.absPath}.cut-${process.pid}-${Date.now()}`;
  try {
    const src = await fsp.readFile(f.absPath);
    const cut = await cutBox(src, place.box, 0.04);
    await fsp.writeFile(`${work}.jpg`, cut);
    await removeBackground(`${work}.jpg`, `${work}.png`);
    const white = await onWhite(await fsp.readFile(`${work}.png`));
    if (!white) return same;
    const id = writeTempBuffer(companyId, white, { kind: 'source', ext: 'jpg', mime: 'image/jpeg', width: null, height: null });
    const after = await readCfPhoto(companyId, id, call);
    if (!after.ok || after.read.face || after.read.exposed || after.read.kind !== read.read.kind) return same;
    const small = (b: Buffer) => sharp(b).rotate().flatten({ background: '#ffffff' }).resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const good = await ask(call, { companyId, source: 'video-cf-place', code: 'CF_PHOTO_KEEP', system: KEEP_SYSTEM, text: '올린 사진 1장 + 다듬은 사진 1장. JSON 하나로.', images: [img(await small(src)), img(white)] }, (a) => (typeof a?.good === 'boolean' ? (a.good as boolean) : undefined));
    return good ? { tempId: id, changed: true } : same;
  } catch (e: any) {
    console.warn(`[video-cf-place] 사진 다듬기 실패 · 올린 사진 그대로: ${String(e?.message || e).slice(0, 160)}`);
    return same;
  } finally {
    await Promise.all(['.jpg', '.png'].map((x) => fsp.rm(work + x, { force: true }).catch(() => undefined)));
  }
}
/** 누끼 → 옅은 자국 지움 → 흰 바탕 · 여백 8% · 긴 변 1024 까지 키움(남은 면적 8% 아래 = null) */
export async function onWhite(png: Buffer): Promise<Buffer | null> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 3; i < data.length; i += 4) { if (data[i] < 24) data[i] = 0; else n++; }
  if (n / (info.width * info.height) < 0.08) return null;
  const solid = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  const t = await sharp(solid).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).toBuffer({ resolveWithObject: true });
  const long = Math.max(t.info.width, t.info.height);
  const body = long < 880 ? await sharp(t.data).resize({ width: 880, height: 880, fit: 'inside', kernel: 'lanczos3' }).toBuffer({ resolveWithObject: true }) : t;
  const pad = Math.round(Math.max(body.info.width, body.info.height) * 0.08);
  return sharp({ create: { width: body.info.width + pad * 2, height: body.info.height + pad * 2, channels: 3, background: '#ffffff' } }).composite([{ input: body.data, left: pad, top: pad }]).jpeg({ quality: 94 }).toBuffer();
}

/** 그 종류가 입는 것인가(자리 판정 = 입는 상품만 · 드는 상품은 돌려 보일 수 있음) */
export const isWearKind = (k: CfPhotoKind | null | undefined): boolean => !!k && CF_PHOTO_KINDS[k].wear;
