/**
 * ★ 2026-12-03 업종 제안 페이지 업체 이미지 만들기(설계서 docs/2026-12-03-pitch-template-design.md §3-3)
 *   초안 = pitchDir()/drafts/<32자>/ · draft.json { id, template, company, products[{ id, rev, name, box, cut, readError }] }(제품 순번 = 배열 순서)
 *   스샷(회전 바로잡은 PNG) → 판독 extractProductShot(AI 영업 내부 회사 정산) → 좌표대로 자르기 → cutoutOrPhoto → 칸 이미지(불변 파일) → 미리보기 판 → 발급.
 *   칸 파일 = slot-<칸>-<입력 열쇠>-<내용 해시>.jpg · 한 번 쓴 파일은 덮어쓰지 않는다 · 칸의 지금 결과 = currentSlotFiles 한 함수.
 *   python 누끼 · 합성은 스튜디오 임시 폴더(내부 회사)로 주고받고 바로 지운다(AI 영업과 같은 길) · 포스터 = 정산 0(내부 원가).
 *   공개 읽기(readPitchPage)는 pitchDir()/<32자>.html 만 연다 = 초안 폴더는 공개 0.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { UserFacingError } from './http-error';
import { pitchDir, publishPitchPage } from './watch-alert';
import { pitchTemplateOf, pitchCompanyText, pitchProductName, renderPitchHtml, PITCH_PAGE_KINDS, type PitchTemplate, type PitchTemplateKey, type PitchSlot } from './pitch-template';
import { pitchCfOf } from './pitch-cf';
import { extractProductShot, productShotBox } from './event-image-extract';
import { removeBackground, composeImage, generatePoster, buildPosterPrompt, resolvePreset, allocTempPath, STUDIO_PRODUCT_MAX_BYTES } from './image-studio';
import {
  getOutreachContext, cutoutOpaqueRatio, cutoutAlphaOk, normalizePhotoForCard, framePhotoCard, codeBackdrop, pickTemplateByTone,
  OUTREACH_PHOTO_CARD, type PhotoCardRect,
} from './sales-outreach-produce';
import { productToneFromPng } from './sales-outreach-media';

export const PITCH_DRAFT_TTL_MS = 7 * 24 * 3600_000;
const DRAFT_ID_RE = /^[0-9a-f]{32}$/;
const FILE_RE = /^(?:draft\.json|shot-[0-9a-f]{8}\.png|cut-[0-9a-f]{8}-[0-9a-f]{8}\.png|slot-[a-z0-9_]+-[0-9a-f]{16}-[0-9a-f]{16}\.jpg)$/;
/** 좌표 둘레 여백(스샷 짧은 변 비율) */
const CROP_MARGIN = 0.02;
/** 카드 칸 = 코드 배경(AI 0 · 업종 공통 밝은 바탕) · 누끼 자리(가로 · 세로 상한 · 바닥선) */
const CARD_BG = { top: '#ffffff', bottom: '#efe9e2' };
const CARD_FIT = { w: 0.62, h: 0.8, bottom: 0.9 };
/** 포스터 장면 = AI 영업 업종 풀(제품 칸) · 커머스 · 피부과 = 미니멀 장면 */
const POSTER_INDUSTRY: Record<PitchTemplateKey, string> = { beauty: 'beauty', fashion: 'fashion', food: 'food', commerce: 'home', derma: 'health' };

export interface PitchBox { x: number; y: number; w: number; h: number }
export interface PitchProduct {
  id: string;
  /** 다시 자르기마다 하나 올림(칸 입력 열쇠) */
  rev: number;
  name: string;
  box: PitchBox | null;
  cut: { file: string; kind: 'cutout' | 'photo' } | null;
  readError: string | null;
}
/** cf = ★ C196 영상 쪽 예시 CF 후보 id(없음 = 틀의 기본 · utils/pitch-cf.ts) */
export interface PitchDraft { id: string; template: PitchTemplateKey; company: string; products: PitchProduct[]; cf?: string }

const hex = (n: number) => crypto.randomBytes(n).toString('hex');
const hash = (v: string | Buffer, len: number) => crypto.createHash('sha256').update(v).digest('hex').slice(0, len);
const draftsRoot = () => path.join(pitchDir(), 'drafts');
const dirOf = (id: unknown): string | null => (typeof id === 'string' && DRAFT_ID_RE.test(id) ? path.join(draftsRoot(), id) : null);
const notFound = () => new UserFacingError(404, 'PITCH_DRAFT_NOT_FOUND', '초안을 찾지 못했습니다. 처음부터 다시 만들어 주세요.');
const noProduct = () => new UserFacingError(404, 'PITCH_PRODUCT_NOT_FOUND', '제품을 찾지 못했습니다. 화면을 새로 고쳐 주세요.');

function writeAtomic(p: string, data: string | Buffer): void {
  const tmp = `${p}.${hex(4)}.tmp`;
  try { fs.writeFileSync(tmp, data); fs.renameSync(tmp, p); } finally { fs.rmSync(tmp, { force: true }); }
}

/** 초안 폴더의 파일 경로(화면 미리 보기용) — 이름 꼴 · 초안 id 꼴이 다르거나 없으면 null */
export function pitchDraftFile(id: unknown, name: unknown): string | null {
  const dir = dirOf(id);
  if (!dir || typeof name !== 'string' || !FILE_RE.test(name)) return null;
  const p = path.join(dir, name);
  return fs.existsSync(p) ? p : null;
}

export function readPitchDraft(id: unknown): PitchDraft | null {
  const dir = dirOf(id);
  if (!dir) return null;
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'draft.json'), 'utf8')) as PitchDraft; } catch { return null; }
}

// ponytail: 프로세스 안 잠금(백엔드 = fork 1개 · ecosystem.config.js) · 여러 프로세스가 되면 파일 잠금으로
const locks = new Map<string, Promise<void>>();
/** draft.json 읽고 고치고 쓰기 한 곳(초안마다 차례로 · 느린 일은 잠금 밖에서 끝내고 들어온다) */
async function mutateDraft<T>(id: string, fn: (d: PitchDraft) => T): Promise<T> {
  const prev = locks.get(id) || Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const mine = prev.then(() => gate);
  locks.set(id, mine);
  await prev;
  try {
    const d = readPitchDraft(id);
    if (!d) throw notFound();
    const r = fn(d);
    writeAtomic(path.join(dirOf(id)!, 'draft.json'), JSON.stringify(d));
    return r;
  } finally {
    release();
    if (locks.get(id) === mine) locks.delete(id);
  }
}

function outreachCtx(): { companyId: string; userId: string } {
  const c = getOutreachContext();
  if (!c) throw new UserFacingError(503, 'PITCH_NOT_READY', '이미지 만들기 준비가 되지 않았습니다(내부 회사 설정). 관리자에게 알려 주세요.');
  return c;
}

function sweepPitchDrafts(now: number): void {
  let names: string[] = [];
  try { names = fs.readdirSync(draftsRoot()); } catch { return; }
  for (const n of names) {
    const dir = dirOf(n);
    if (!dir) continue;
    try {
      if (now - fs.statSync(path.join(dir, 'draft.json')).mtimeMs > PITCH_DRAFT_TTL_MS) fs.rmSync(dir, { recursive: true, force: true });
    } catch { /* draft.json 이 아직 없는 폴더 = 만드는 중 · 둔다 */ }
  }
}

/** 초안 만들기 — 틀 · 업체 이름 검사 · 7일 지난 초안 정리(따로 워커 0) */
export async function createPitchDraft(input: { template: unknown; company: unknown }, now = Date.now()): Promise<PitchDraft> {
  const t = pitchTemplateOf(input.template);
  if (!t) throw new UserFacingError(400, 'PITCH_TEMPLATE_UNKNOWN', '업종 틀을 골라 주세요.');
  if (!pitchCompanyText(input.company)) throw new UserFacingError(400, 'PITCH_COMPANY_INVALID', '업체 이름은 한 줄 20자 안으로 적어 주세요.');
  sweepPitchDrafts(now);
  const d: PitchDraft = { id: hex(16), template: t.key, company: (input.company as string).trim(), products: [] };
  const dir = dirOf(d.id)!;
  fs.mkdirSync(dir, { recursive: true });
  writeAtomic(path.join(dir, 'draft.json'), JSON.stringify(d));
  return d;
}

const fullError = (t: PitchTemplate) => new UserFacingError(409, 'PITCH_PRODUCTS_FULL', `이 틀은 제품 스샷 ${t.productCount}장이 필요합니다. 더 올리려면 먼저 하나를 지워 주세요.`);

async function cropShot(shot: Buffer, box: PitchBox): Promise<Buffer> {
  const m = await sharp(shot).metadata();
  const W = Number(m.width) || 0;
  const H = Number(m.height) || 0;
  const pad = Math.round(Math.min(W, H) * CROP_MARGIN);
  const left = Math.max(0, Math.floor(box.x * W) - pad);
  const top = Math.max(0, Math.floor(box.y * H) - pad);
  const right = Math.min(W, Math.ceil((box.x + box.w) * W) + pad);
  const bottom = Math.min(H, Math.ceil((box.y + box.h) * H) + pad);
  return sharp(shot).extract({ left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) }).png().toBuffer();
}

/**
 * 누끼 / 사진 카드 한 함수 — 누끼 서비스 예외(503 · 시간 초과) · 출력 디코드 실패(비율 null) · 알파 범위 밖 = 사진 카드(잘린 사진 그대로).
 *   공용 cutoutAlphaOk(null) = 통과는 AI 영업 동작이라 그대로 두고, 여기서는 null 을 넘기지 않는다.
 */
export async function cutoutOrPhoto(photo: Buffer, companyId: string): Promise<{ kind: 'cutout' | 'photo'; buffer: Buffer }> {
  const src = allocTempPath(companyId, 'png');
  const out = allocTempPath(companyId, 'png');
  try {
    fs.writeFileSync(src.absPath, photo);
    await removeBackground(src.absPath, out.absPath);
    const cut = fs.readFileSync(out.absPath);
    const ratio = await cutoutOpaqueRatio(cut);
    if (ratio !== null && cutoutAlphaOk(ratio, 'rembg')) return { kind: 'cutout', buffer: cut };
  } catch { /* 누끼 서비스 장애 · 출력 없음 = 사진 카드 */ } finally {
    fs.rmSync(src.absPath, { force: true });
    fs.rmSync(out.absPath, { force: true });
  }
  return { kind: 'photo', buffer: photo };
}

async function cutFrom(dir: string, pid: string, box: PitchBox, companyId: string): Promise<{ file: string; kind: 'cutout' | 'photo' }> {
  const r = await cutoutOrPhoto(await cropShot(fs.readFileSync(path.join(dir, `shot-${pid}.png`)), box), companyId);
  const file = `cut-${pid}-${hex(4)}.png`;
  writeAtomic(path.join(dir, file), r.buffer);
  return { file, kind: r.kind };
}

const badImage = () => new UserFacingError(400, 'PITCH_SHOT_INVALID', `JPG · PNG · WEBP 스샷만 ${STUDIO_PRODUCT_MAX_BYTES / 1024 / 1024}MB 까지 올릴 수 있어요.`);

/** 스샷 한 장 올리기 = 제품 하나 · 판독 실패 = 이름 · 좌표 · 자른 사진 비움(화면에서 적고 손으로 자른다 · 미차감) */
export async function addPitchShot(id: unknown, file: { buffer: Buffer; mimetype: string }): Promise<PitchProduct> {
  const d = readPitchDraft(id);
  if (!d) throw notFound();
  const t = pitchTemplateOf(d.template)!;
  if (d.products.length >= t.productCount) throw fullError(t);
  if (!String(file.mimetype || '').toLowerCase().startsWith('image/') || file.buffer.length > STUDIO_PRODUCT_MAX_BYTES) throw badImage();
  const ctx = outreachCtx();
  let shot: Buffer;
  try {
    const format = String((await sharp(file.buffer).metadata()).format || '');
    if (!['jpeg', 'png', 'webp'].includes(format)) throw badImage();
    shot = await sharp(file.buffer).rotate().png().toBuffer();
  } catch { throw badImage(); }
  const dir = dirOf(d.id)!;
  const p: PitchProduct = { id: hex(4), rev: 1, name: '', box: null, cut: null, readError: null };
  writeAtomic(path.join(dir, `shot-${p.id}.png`), shot);
  try {
    const r = await extractProductShot({ image: { media_type: 'image/png', data: shot.toString('base64') }, companyId: ctx.companyId, userId: ctx.userId });
    p.box = r.box;
    p.name = pitchProductName(r.name) || '';
    if (!p.name) p.readError = '읽은 제품명에 가격이나 혜택 글자가 있어 비웠습니다. 제품명을 적어 주세요.';
  } catch (err: any) {
    p.readError = err instanceof UserFacingError ? err.message : '스샷을 읽지 못했습니다. 제품명을 적고 사진을 직접 잘라 주세요.';
  }
  if (p.box) p.cut = await cutFrom(dir, p.id, p.box, ctx.companyId);
  return mutateDraft(d.id, (cur) => {
    if (cur.products.length >= t.productCount) throw fullError(t);
    cur.products.push(p);
    return p;
  });
}

/** 다시 자르기(손으로 고친 좌표 · 판독 실패 뒤 첫 자르기) = rev 하나 올림 */
export async function recropPitchProduct(id: unknown, pid: unknown, rawBox: unknown): Promise<PitchProduct> {
  const box = productShotBox(rawBox);
  if (!box) throw new UserFacingError(400, 'PITCH_BOX_INVALID', '자를 자리가 너무 작거나 스샷 밖입니다. 다시 골라 주세요.');
  const d = readPitchDraft(id);
  if (!d) throw notFound();
  if (!d.products.some((p) => p.id === pid)) throw noProduct();
  const ctx = outreachCtx();
  const cut = await cutFrom(dirOf(d.id)!, pid as string, box, ctx.companyId);
  return mutateDraft(d.id, (cur) => {
    const q = cur.products.find((p) => p.id === pid);
    if (!q) throw noProduct();
    q.box = box;
    q.cut = cut;
    q.rev += 1;
    q.readError = null;
    return { ...q };
  });
}

/** 제품명 고치기 = 이름만(이름은 칸 이미지가 아니라 페이지 글자 · 판에는 들어간다) */
export async function renamePitchProduct(id: unknown, pid: unknown, raw: unknown): Promise<PitchProduct> {
  const name = pitchProductName(raw);
  if (!name) throw new UserFacingError(400, 'PITCH_PRODUCT_NAME_INVALID', '제품명은 한 줄 80자 안으로, 가격 · 할인 · 혜택 글자 없이 적어 주세요.');
  if (!dirOf(id)) throw notFound();
  return mutateDraft(id as string, (cur) => {
    const q = cur.products.find((p) => p.id === pid);
    if (!q) throw noProduct();
    q.name = name;
    q.readError = null;
    return { ...q };
  });
}

/** 순서 바꾸기 = 지금 제품들의 순열만 */
export async function orderPitchProducts(id: unknown, ids: unknown): Promise<PitchDraft> {
  if (!dirOf(id)) throw notFound();
  return mutateDraft(id as string, (cur) => {
    const want = Array.isArray(ids) ? ids : [];
    const have = cur.products.map((p) => p.id);
    if (want.length !== have.length || new Set(want).size !== want.length || !want.every((x) => have.includes(x))) {
      throw new UserFacingError(400, 'PITCH_ORDER_INVALID', '순서가 맞지 않습니다. 화면을 새로 고쳐 주세요.');
    }
    cur.products = want.map((x) => cur.products.find((p) => p.id === x)!);
    return cur;
  });
}

export async function removePitchProduct(id: unknown, pid: unknown): Promise<PitchDraft> {
  if (!dirOf(id)) throw notFound();
  return mutateDraft(id as string, (cur) => {
    const i = cur.products.findIndex((p) => p.id === pid);
    if (i < 0) throw noProduct();
    cur.products.splice(i, 1);
    return cur;
  });
}

/** ★ C196 영상 쪽 예시 CF 고르기 = 틀의 후보 id 만(후보 밖 = 400) · 기본을 고르면 칸을 지운다(옛 초안 · 새 초안과 같은 꼴 · 같은 판) */
export async function choosePitchCf(id: unknown, cf: unknown): Promise<PitchDraft> {
  if (!dirOf(id)) throw notFound();
  return mutateDraft(id as string, (cur) => {
    const c = typeof cf === 'string' && cf ? pitchCfOf(cur.template, cf) : null;
    if (!c) throw new UserFacingError(400, 'PITCH_CF_UNKNOWN', '이 틀의 예시 영상을 골라 주세요.');
    if (c === pitchCfOf(cur.template)) delete cur.cf;
    else cur.cf = c.id;
    return cur;
  });
}

/** 칸 입력 열쇠 = 칸 id + 그 칸 순번 자리 제품의 (id · rev) — 다시 자르기 · 순서 바꾸기 · 제품 바꾸기면 바뀐다 */
export function slotInputKey(d: PitchDraft, slot: PitchSlot): string | null {
  const p = d.products[slot.product];
  return p?.cut ? hash(`${slot.id}|${p.id}:${p.rev}`, 16) : null;
}

/** 칸마다 지금 결과 = 지금 입력 열쇠 파일 중 가장 늦게 생긴 것 · 없으면 null(「다시 만들기 필요」) */
export function currentSlotFiles(d: PitchDraft): Record<string, string | null> {
  const dir = dirOf(d.id)!;
  let names: string[] = [];
  try { names = fs.readdirSync(dir); } catch { names = []; }
  const out: Record<string, string | null> = {};
  for (const s of pitchTemplateOf(d.template)!.slots) {
    const key = slotInputKey(d, s);
    let best: string | null = null;
    let bestMs = -1;
    if (key) {
      const prefix = `slot-${s.id}-${key}-`;
      for (const n of names) {
        if (!n.startsWith(prefix) || !FILE_RE.test(n)) continue;
        const ms = fs.statSync(path.join(dir, n)).mtimeMs;
        if (ms > bestMs || (ms === bestMs && best !== null && n > best)) { best = n; bestMs = ms; }
      }
    }
    out[s.id] = best;
  }
  return out;
}

/** 판 = 틀 · 업체 이름 · 제품명 · 칸마다 고른 파일 이름(내용 해시 포함) */
export function pitchDraftVersion(d: PitchDraft, files: Record<string, string | null>): string {
  const t = pitchTemplateOf(d.template)!;
  // 판 = 입력 + 렌더 모양(쪽 종류 · 영상 · ★1209 Codex 1R · 배포 전에 본 미리보기 판은 배포 뒤 409 로 다시 보게)
  // ★ C196 영상 = 고른 후보 id + 파일 해시(고르기를 바꾸거나 파일을 갈아 끼우면 판이 바뀜)
  const cf = pitchCfOf(d.template, d.cf);
  return hash(JSON.stringify([d.template, d.company, d.products.map((p) => p.name), t.slots.map((s) => files[s.id] ?? null), PITCH_PAGE_KINDS, cf ? [cf.id, cf.sha256] : null]), 32);
}

function assertProductsReady(d: PitchDraft, t: PitchTemplate): void {
  if (d.products.length !== t.productCount || d.products.some((p) => !p.name || !p.cut)) {
    throw new UserFacingError(409, 'PITCH_PRODUCTS_INCOMPLETE', `제품 스샷 ${t.productCount}장을 모두 올리고 제품명과 자른 사진을 채워 주세요.`);
  }
}

async function posterImage(d: PitchDraft, slot: PitchSlot, cut: Buffer): Promise<Buffer> {
  // ★1203 틀 = 제품 사진 색감에 가까운 대표색(읽지 못하면 옛 해시 고르기 · sales-outreach-produce.ts pickTemplateByTone)
  const template = pickTemplateByTone(POSTER_INDUSTRY[d.template], `${d.id}:${slot.id}`, productToneFromPng(cut));
  const preset = resolvePreset('poster');
  const prompt = buildPosterPrompt({ template, preset, texts: slot.texts || {}, hasProduct: true, textPosition: 'top' });
  const img = await generatePoster(prompt, preset, { base64: cut.toString('base64'), mime: 'image/png' });
  return sharp(Buffer.from(img.base64, 'base64')).resize(slot.w, slot.h, { fit: 'cover' }).jpeg({ quality: 86 }).toBuffer();
}

/** 누끼를 불투명 자리만 남게 자른다 — 합성 서비스의 크기 계산(가로 비율)이 실제 제품 꼴을 쓰게 */
async function trimAlpha(png: Buffer): Promise<{ buffer: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let x0 = info.width; let y0 = info.height; let x1 = -1; let y1 = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * info.channels + 3] < 128) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return { buffer: png, width: info.width, height: info.height };
  const width = x1 - x0 + 1;
  const height = y1 - y0 + 1;
  return { buffer: await sharp(png).extract({ left: x0, top: y0, width, height }).png().toBuffer(), width, height };
}

/** 사진 카드 자리 = 칸 가운데 80% 안에 맞춤(확대 상한 = AI 영업 사진 카드와 같은 값) */
function cardPhotoRect(W: number, H: number, w: number, h: number): PhotoCardRect {
  const scale = Math.min((W * 0.8) / w, (H * 0.8) / h, OUTREACH_PHOTO_CARD.upscaleMax);
  const width = Math.max(1, Math.round(w * scale));
  const height = Math.max(1, Math.round(h * scale));
  return { left: Math.round((W - width) / 2), top: Math.round((H - height) / 2), width, height, scale, shortPx: Math.min(width, height) };
}

async function cardImage(slot: PitchSlot, kind: 'cutout' | 'photo', cut: Buffer, companyId: string): Promise<Buffer> {
  const bg = await codeBackdrop(slot.w, slot.h, CARD_BG);
  if (kind === 'photo') {
    const norm = await normalizePhotoForCard(cut);
    if (!norm) throw new UserFacingError(422, 'PITCH_PHOTO_UNREADABLE', '자른 사진을 읽지 못했습니다. 다시 잘라 주세요.');
    const framed = await framePhotoCard(bg, norm.buffer, cardPhotoRect(slot.w, slot.h, norm.width, norm.height), slot.w, slot.h);
    return sharp(framed).jpeg({ quality: 88 }).toBuffer();
  }
  const t = await trimAlpha(cut);
  const scale = Math.min(CARD_FIT.w, (CARD_FIT.h * slot.h * t.width) / (t.height * slot.w));
  const b = allocTempPath(companyId, 'png');
  const c = allocTempPath(companyId, 'png');
  const o = allocTempPath(companyId, 'jpeg');
  try {
    fs.writeFileSync(b.absPath, bg);
    fs.writeFileSync(c.absPath, t.buffer);
    await composeImage({ bgPath: b.absPath, cutoutPath: c.absPath, outPath: o.absPath, layout: { x: 0.5, y: CARD_FIT.bottom, scale }, typography: [], format: 'jpeg' });
    return fs.readFileSync(o.absPath);
  } finally {
    for (const p of [b, c, o]) fs.rmSync(p.absPath, { force: true });
  }
}

/** 칸 이미지 하나 만들기 — 시작할 때의 입력 열쇠로 이름을 붙인다(입력이 바뀐 뒤 늦게 끝난 결과는 옛 열쇠라 안 골린다) */
export async function makePitchSlot(id: unknown, slotId: unknown): Promise<{ file: string }> {
  const d = readPitchDraft(id);
  if (!d) throw notFound();
  const t = pitchTemplateOf(d.template)!;
  const slot = t.slots.find((s) => s.id === slotId);
  if (!slot) throw new UserFacingError(404, 'PITCH_SLOT_UNKNOWN', '없는 칸입니다.');
  assertProductsReady(d, t);
  const ctx = outreachCtx();
  const p = d.products[slot.product];
  const key = slotInputKey(d, slot)!;
  const dir = dirOf(d.id)!;
  const cut = fs.readFileSync(path.join(dir, p.cut!.file));
  const jpeg = slot.kind === 'poster' ? await posterImage(d, slot, cut) : await cardImage(slot, p.cut!.kind, cut, ctx.companyId);
  const file = `slot-${slot.id}-${key}-${hash(jpeg, 16)}.jpg`;
  const abs = path.join(dir, file);
  if (!fs.existsSync(abs)) writeAtomic(abs, jpeg);
  return { file };
}

function imagesOf(d: PitchDraft, files: Record<string, string | null>): Record<string, string> {
  const dir = dirOf(d.id)!;
  const out: Record<string, string> = {};
  for (const [slot, f] of Object.entries(files)) if (f) out[slot] = `data:image/jpeg;base64,${fs.readFileSync(path.join(dir, f)).toString('base64')}`;
  return out;
}

/** 미리보기 = 빈 칸은 빈 자리로 그리고 판은 null · 칸이 다 있으면 판(발급 요청이 싣는 값) */
export async function previewPitchDraft(id: unknown): Promise<{ html: string; version: string | null; missing: string[] }> {
  const d = readPitchDraft(id);
  if (!d) throw notFound();
  const t = pitchTemplateOf(d.template)!;
  assertProductsReady(d, t);
  const files = currentSlotFiles(d);
  const missing = t.slots.filter((s) => !files[s.id]).map((s) => s.id);
  const html = renderPitchHtml({ template: d.template, company: d.company, products: d.products.map((p) => p.name), images: imagesOf(d, files), preview: true, cf: d.cf });
  return { html, version: missing.length ? null : pitchDraftVersion(d, files), missing };
}

/** 발급 = 미리보기 판 그대로 · 판을 다시 계산해 다르면 409 · 같으면 그 목록 파일만 읽어 렌더(파일 불변) */
export async function publishPitchDraft(id: unknown, version: unknown, issuedBy: string | null): Promise<{ token: string; draft: PitchDraft }> {
  const d = readPitchDraft(id);
  if (!d) throw notFound();
  const t = pitchTemplateOf(d.template)!;
  assertProductsReady(d, t);
  const files = currentSlotFiles(d);
  if (t.slots.some((s) => !files[s.id]) || typeof version !== 'string' || pitchDraftVersion(d, files) !== version) {
    throw new UserFacingError(409, 'PITCH_DRAFT_CHANGED', '미리보기 뒤에 바뀌었거나 다시 만들 칸이 있습니다. 미리보기를 다시 보고 주소를 만들어 주세요.');
  }
  const html = renderPitchHtml({ template: d.template, company: d.company, products: d.products.map((p) => p.name), images: imagesOf(d, files), cf: d.cf });
  const token = await publishPitchPage({ html, meta: { template: d.template, company: d.company, draftId: d.id, draftVersion: version, issuedBy, issuedAt: new Date().toISOString(), slideCount: PITCH_PAGE_KINDS.length } });
  return { token, draft: d };
}
