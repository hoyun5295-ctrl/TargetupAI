/**
 * ★ 2026-12-20 C197 CT 영상 상품 사진 읽기(설계서 docs/2026-12-20-c197-video-multi-cast-design.md §3-3 · §3-4)
 *
 * 사진 한 장 = 그림 AI 한 번(원천 video-cf-photo-read · 단가표 미등록 = 0크레딧 · 캐시 0) → 닫힌 칸(얼굴 · 종류 · 누구 것 · 길이 · 낱말 · 생김새).
 * 답은 그 임시 사진 곁 `<tempId>.cfread.json`(파일 지문 sha256 · 지문이 같을 때만 다시 씀 · 사이드카 `<tempId>.json` 은 건드리지 않음 ·
 * 정리 = 임시 폴더 7일 스윕이 같이 지움 · 용량 셈은 .json 을 빼므로 0).
 *   - 화면 · Team 다리 = cfReadPhotos(사진마다 답 + 짝 먼저 채우기 + 같은 상품 · 비슷함)
 *   - ★ C210 대본 짜기 · 다시 판정에 읽기 답 붙이기 = cfCastReads(사람마다 옷을 정하는 길의 문)
 *   - 접수 문(진실) = cfPhotoGate(얼굴 · 미성년 × 수영복 · 속옷 · 술 · 같은 상품 · 읽기 실패 = 거절 · 화면 값을 믿지 않음)
 */
import fsp from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { callAIWithFallback } from '../services/ai';
import { findTempFile, hasBenefitPattern, readProductTempIds } from './image-studio';
import { alertPassFailures } from './system-alert';
import { jsonOf, sha256, type CfBrief, type CfFlag } from './video-cf';
import { cfModelOf, pickableCfModel, type CfModel } from './video-cf-models';
import {
  CF_CAST_LIMITS, CF_PAIR_FULL_MSG, CF_PHOTO_KINDS, cfCastModels, cfMinorWearBlocked, cfSameNoun, cfSimilar, isPhotoKind, suggestCfPairs, withCfReads,
  type CfPairKind, type CfPairOut, type CfPhotoKind, type CfPhotoRead, type CfWearer,
} from './video-cf-cast';

export interface CfPhotoFull extends CfPhotoRead { face: boolean; exposed: boolean; wearer: CfWearer }

/**
 * ★ 1221 exposed(Harold 「넣어」 · 「정상적인 영상제작요청까지 블록이되는 경우는 생기면 안돼」) = 맨살 노출 · 성적인 사진만 true ·
 * 수영복 · 속옷 · 민소매 착용 사진 · 마네킹 · 펼친 사진 = false · 애매하면 false(엔진 검열 nsfw = 그 뒤 그대로).
 */
export const CF_PHOTO_READ_SYSTEM = `그림은 영상 광고에 쓸 상품 사진 한 장이다. JSON 하나만 낸다: {"face": true 또는 false, "exposed": true 또는 false, "kind": 종류, "wearer": 누구 것, "length": 길이, "noun": 이름, "look": 생김새}
- face: 사람 얼굴(눈 · 코 · 입)이 보이면 true · 마네킹 · 옷걸이 · 바닥에 펼친 사진 · 얼굴이 잘린 착용 사진 = false
- exposed: 사람의 맨가슴(유두) · 성기 · 맨엉덩이가 드러났거나 성적인 행위 · 자세를 찍은 사진이면 true · 수영복 · 비키니 · 속옷 · 민소매 · 크롭 상의를 입은 착용 사진 · 어깨 · 등 · 다리가 드러난 사진 · 마네킹 · 옷걸이 · 펼친 사진 · 상품만 찍은 사진 = false · 확실히 드러난 경우만 true · 애매하면 false
- kind: outer(외투) · top(상의) · bottom(하의) · dress(원피스) · sleep(잠옷) · swim(수영복) · under(속옷) · shoes(신발) · hat(모자) · bag(가방) · cosmetic(화장품) · food(먹거리 · 술이 아닌 음료) · liquor(술 · 와인 · 맥주 · 소주 · 위스키 같은 주류와 그 선물 세트) · other(그 밖) 중 하나
- wearer: man(성인 남성 것) · woman(성인 여성 것) · kid(아이 것) · any(누구나 · 입는 것이 아님)
- length: 옷 길이 long 또는 short · 옷이 아니면 none
- noun: 상품을 부르는 영어 두세 낱말(소문자 · 색 + 이름 · 예 navy padded jacket)
- look: 영어 한 문장 25낱말 안(모양 · 재질 · 색 · 크기) · 큰따옴표 · 숫자 · 가격 말 없음 · 상표 이름과 적힌 글자는 옮기지 않는다 · 로고나 라벨이 보이면 with its own logo and label 이라고만 쓰고 없으면 말하지 않는다`;

const WEARERS: readonly CfWearer[] = ['man', 'woman', 'kid', 'any'];
const LENGTHS: readonly CfPhotoRead['length'][] = ['long', 'short', 'none'];

const LOOK_MAX = 200;
const NOUN_MAX = 41;
/** 생김새에 넣지 않는 것(한글 · 숫자 · 따옴표 글자 · 혜택 말 = 사진 속 글자가 엔진 글로 새지 않게) */
const lookDirty = (t: string) => /[ㄱ-ㆎ가-힣]/.test(t) || /\d/.test(t) || /["“”]/.test(t) || hasBenefitPattern(t);

/** 상품 이름 = 소문자 영어 낱말만 · 길면 뒤쪽 낱말을 남김(상품 이름은 끝 낱말) · 남는 낱말 없음 = null */
function nounOf(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  let words = v.toLowerCase().replace(/['’]/g, '').replace(/[^a-z-]+/g, ' ').split(' ').map((w) => w.replace(/^-+|-+$/g, '')).filter(Boolean);
  while (words.length > 1 && (words.join(' ').length > NOUN_MAX || /^(a|an|the|and|with|in|of|for)$/.test(words[0]))) words = words.slice(1);
  const noun = words.join(' ');
  return noun.length >= 2 && noun.length <= NOUN_MAX ? noun : null;
}
/** ★ 1228 C212 옛 지시로 읽어 둔 답에 남은 「무지」 구절(고객 상품의 로고를 지움) = 읽을 때 뺌(보관본 판은 그대로 = 쓰던 대본이 잠기지 않음) */
const OLD_PLAIN = /,?\s*(?:and\s+)?(?:all\s+)?plain and unprinted(?:\s+with no label)?/gi;
/** 생김새 = 쓸 수 없는 것이 든 마디만 빼고 앞 마디부터 200자 안 · 맞는 글 = 그대로 · 남는 마디 없음 = 이름만 */
function lookOf(v: unknown, noun: string): string {
  const look = typeof v === 'string' ? v.replace(/\s+/g, ' ').replace(OLD_PLAIN, '').trim() : '';
  if (look && look.length <= LOOK_MAX && !lookDirty(look)) return look;
  let out = '';
  for (const part of look.split(/[,;.]\s+|[.;,]$/).map((t) => t.trim()).filter((t) => t && !lookDirty(t))) {
    const next = out ? `${out}, ${part}` : part;
    if (next.length > LOOK_MAX) { if (!out) out = part.slice(0, LOOK_MAX + 1).replace(/\s+\S*$/, ''); break; }
    out = next;
  }
  return out && out.length <= LOOK_MAX ? out : `a ${noun}`;
}

/**
 * 사진 읽기 답 꼴(닫힌 칸만 · 얼굴 · 노출 · 종류 · 누구 것 · 길이의 표 밖 값 = null · 모르는 것을 통과로 접지 않음).
 * ★ 1227 이름 · 생김새 = 엔진 글에 쓰는 설명일 뿐이라 다듬어 받는다(옛: 설명이 200자를 넘거나 숫자 하나면 얼굴 · 종류를 다 읽고도 사진을 버렸다 · Harold 실물 288자 · 235자).
 */
export function cfPhotoReadOf(j: unknown): CfPhotoFull | null {
  const a = j as any;
  if (!a || typeof a !== 'object' || typeof a.face !== 'boolean' || typeof a.exposed !== 'boolean' || !isPhotoKind(a.kind) || !WEARERS.includes(a.wearer) || !LENGTHS.includes(a.length)) return null;
  const noun = nounOf(a.noun);
  return noun ? { face: a.face, exposed: a.exposed, kind: a.kind as CfPhotoKind, wearer: a.wearer, length: a.length, noun, look: lookOf(a.look, noun) } : null;
}

export type PhotoReadOut = { ok: true; read: CfPhotoFull } | { ok: false; gone: boolean };
/** 읽기 답 보관본 판(종류 표가 바뀌면 올림 · 2 = ★ Codex 구현 1R #1 술 종류 · 3 = ★ 1221 exposed 칸 · 옛 판 답 = 다시 읽음) */
const CF_READ_V = 3;

type TempFile = NonNullable<ReturnType<typeof findTempFile>>;
const sideOf = (f: TempFile, tempId: string) => path.join(path.dirname(f.absPath), `${tempId}.cfread.json`);
/** 보관된 답(지문 · 판이 같을 때만 · 없음 = null · AI 0) */
async function storedCfRead(f: TempFile, tempId: string, sha: string): Promise<CfPhotoFull | null> {
  try {
    const c = JSON.parse(await fsp.readFile(sideOf(f, tempId), 'utf8'));
    return c?.v === CF_READ_V && c.sha256 === sha ? cfPhotoReadOf(c) : null;
  } catch { return null; }
}

const AI_PHOTO_EDGE = 2576;
const AI_PHOTO_BYTES = 3.5 * 1024 * 1024;
/** 줄인 사진 = 2000 · 품질 80(무작위 잡음 = 가장 큰 경우가 2.42MB 라 늘 상한 안 · 1227 실측) */
const AI_PHOTO_SHRINK = { edge: 2000, quality: 80 };
/**
 * AI 에 보내는 상품 사진(읽기 · 엔진 글 쓰기 · 화면 판정이 같이 씀) = 긴 변 · 용량이 AI 한 장 상한 안이면 원본 그대로 ·
 * 넘으면 줄인 JPEG(쇼핑몰 화면 캡처 = 세로로 길거나 몇 MB) · 못 여는 파일 = 원본.
 */
export async function cfAiPhoto(buf: Buffer, mime: string): Promise<{ mime: string; buf: Buffer }> {
  try {
    const m = await sharp(buf).metadata();
    if (buf.length <= AI_PHOTO_BYTES && Math.max(m.width ?? 0, m.height ?? 0) <= AI_PHOTO_EDGE) return { mime, buf };
    return { mime: 'image/jpeg', buf: await sharp(buf).rotate().flatten({ background: '#ffffff' }).resize({ width: AI_PHOTO_SHRINK.edge, height: AI_PHOTO_SHRINK.edge, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: AI_PHOTO_SHRINK.quality }).toBuffer() };
  } catch { return { mime, buf }; }
}

/** 지금 읽는 중인 사진(회사 · 사진마다 하나) */
const readingNow = new Map<string, Promise<PhotoReadOut>>();
/** 사진 한 장 읽기 = 같은 사진을 동시에 물으면 한 번만 읽고 같은 답(올린 즉시 확인 중에 접수 문이 물어도 AI 한 번 · 답이 갈리지 않음) */
export function readCfPhoto(companyId: string, tempId: string, call: typeof callAIWithFallback = callAIWithFallback): Promise<PhotoReadOut> {
  const key = `${companyId}/${tempId}`;
  const running = readingNow.get(key);
  if (running) return running;
  const p = readCfPhotoOnce(companyId, tempId, call).finally(() => { readingNow.delete(key); });
  readingNow.set(key, p);
  return p;
}
/** 지문이 같은 답이 있으면 그 답 · 없거나 다르면 그림 AI 한 번 · 꼴 밖 답이면 한 번 더 · 실패 = 알림 묶음 한 줄 */
async function readCfPhotoOnce(companyId: string, tempId: string, call: typeof callAIWithFallback): Promise<PhotoReadOut> {
  const f = findTempFile(companyId, tempId);
  if (!f) return { ok: false, gone: true };
  const buf = await fsp.readFile(f.absPath);
  const sha = sha256(buf);
  const stored = await storedCfRead(f, tempId, sha);
  if (stored) return { ok: true, read: stored };
  let read: CfPhotoFull | null = null;
  try {
    const p = await cfAiPhoto(buf, f.mime);
    // 꼴 밖 답 = 한 번 더(AI 오류 = callAIWithFallback 이 이미 두 길을 씀 · 다시 부르지 않음)
    for (let i = 0; i < 2 && !read; i++) {
      const out = await call({
        system: CF_PHOTO_READ_SYSTEM, userMessage: '상품 사진 1장. JSON 하나로.', maxTokens: 400, temperature: 0, companyId, source: 'video-cf-photo-read', noCache: true,
        images: [{ media_type: p.mime, data: p.buf.toString('base64') }],
      });
      read = cfPhotoReadOf(jsonOf(out));
      if (!read) console.warn(`[video-cf-photo] 사진 읽기 답 꼴 밖(${i + 1}번째): ${String(out).slice(0, 400)}`);
    }
  } catch { read = null; }
  if (!read) {
    await alertPassFailures({ pass: 'video-cf-photo', title: '영상 상품 사진 읽기', failures: [{ companyId, error: '사진 읽기 답을 받지 못함(꼴 밖 · AI 오류)', key: `video-cf-photo:${companyId}` }], action: '서버 로그 · AI 원천 video-cf-photo-read 답 확인' }).catch(() => undefined);
    return { ok: false, gone: false };
  }
  await fsp.writeFile(sideOf(f, tempId), JSON.stringify({ v: CF_READ_V, sha256: sha, ...read })).catch(() => undefined);
  return { ok: true, read };
}

const BLOCK_MSG = {
  PRODUCT_EXPOSED: '노출이 심한 사진은 쓸 수 없어요. 상품만 찍은 사진으로 바꿔 주세요.',
  PRODUCT_FACE: '얼굴이 보이는 사진은 쓸 수 없어요. 옷만 찍은 사진으로 바꿔 주세요.',
  CAST_MINOR_WEAR: '아이가 나오는 영상에는 수영복 · 속옷 · 술 상품을 쓸 수 없어요.',
  PRODUCT_READ_FAILED: '사진을 읽지 못했어요. 다시 올려 주세요.',
  PRODUCT_GONE: '제품 사진을 찾지 못했어요. 다시 올려 주세요.',
  CAST_SAME_NOUN: '같은 상품을 여러 명이 입거나 드는 영상은 준비 중이에요.',
} as const;
type BlockCode = keyof typeof BLOCK_MSG;

export interface CfPhotoAnswer { tempId: string; face: boolean | null; kind: CfPhotoKind | null; wearer: CfWearer | null; length: CfPhotoRead['length'] | null; wear: boolean | null; block: { code: BlockCode; message: string } | null }

/**
 * 화면 · Team 다리의 사진 읽기(§3-3 · /api/video-cf/photos/read · /v1/video/read) — 사진마다 답 · block(쓸 수 없는 까닭) ·
 * people(모델 id 순서 · 없으면 한 명 영상 = 짝 0) 가 오면 짝 먼저 채우기 · 같은 상품 · 비슷함.
 * ★ C210 slots = 칸 방식(새 화면만 · fixed = 사진이 놓인 칸 · kind 없음 = 사진 종류가 정함) · 한 칸에 같은 종류 둘 = CAST_PERSON_FULL.
 */
export async function cfReadPhotos(companyId: string, tempIds: string[], rawPeople: unknown, rawFixed: unknown, call: typeof callAIWithFallback = callAIWithFallback, slots = false): Promise<{ photos: CfPhotoAnswer[]; pairs: CfPairOut[]; flags: Array<{ code: string; message: string; tempIds: string[] }> }> {
  const people: CfModel[] = Array.isArray(rawPeople) ? rawPeople.flatMap((id) => { const m = pickableCfModel(id); return m ? [m] : []; }) : [];
  const outs = await Promise.all(tempIds.map((id) => readCfPhoto(companyId, id, call)));
  const reads = outs.map((o) => (o.ok ? o.read : null));
  const minorAt = new Set(cfMinorWearBlocked(people, reads));
  const photos: CfPhotoAnswer[] = tempIds.map((tempId, i) => {
    const o = outs[i];
    const r = reads[i];
    const code: BlockCode | null = !o.ok ? (o.gone ? 'PRODUCT_GONE' : 'PRODUCT_READ_FAILED') : r!.exposed ? 'PRODUCT_EXPOSED' : r!.face ? 'PRODUCT_FACE' : minorAt.has(i) ? 'CAST_MINOR_WEAR' : null;
    return { tempId, face: r?.face ?? null, kind: r?.kind ?? null, wearer: r?.wearer ?? null, length: r?.length ?? null, wear: r ? CF_PHOTO_KINDS[r.kind].wear : null, block: code ? { code, message: BLOCK_MSG[code] } : null };
  });
  const usable = photos.flatMap((p, i) => (!p.block || p.block.code === 'CAST_MINOR_WEAR' ? [{ tempId: p.tempId, kind: reads[i]!.kind, wearer: reads[i]!.wearer }] : []));
  const fixed = Array.isArray(rawFixed)
    ? rawFixed.flatMap((f: any) => (f && typeof f.tempId === 'string' && (f.kind === 'wear' || f.kind === 'hold' || (slots && f.kind === undefined)) && (f.model === null || typeof f.model === 'string') ? [{ tempId: f.tempId, model: f.model as string | null, kind: f.kind as CfPairKind | undefined }] : []))
    : [];
  const { pairs, full } = people.length ? suggestCfPairs(people, usable, fixed, slots) : { pairs: [], full: [] };
  const flags: Array<{ code: string; message: string; tempIds: string[] }> = [];
  if (full.length) flags.push({ code: 'CAST_PERSON_FULL', message: CF_PAIR_FULL_MSG, tempIds: full });
  const same = cfSameNoun(reads);
  if (same.length && people.length) flags.push({ code: 'CAST_SAME_NOUN', message: BLOCK_MSG.CAST_SAME_NOUN, tempIds: same.map((i) => tempIds[i]) });
  const similar = cfSimilar(reads);
  if (similar.length && people.length) flags.push({ code: 'CAST_SIMILAR', message: '비슷한 상품이 있어요. 영상에서 바뀌어 보일 수 있으니 색이 다른 사진을 권해요.', tempIds: similar.map((i) => tempIds[i]) });
  return { photos, pairs, flags };
}

export type CastReadsOut = { ok: true; brief: CfBrief; dress: boolean; flags: CfFlag[] } | { ok: false; status: number; code: 'BAD_INPUT' | 'PRODUCT_GONE' | 'PRODUCT_READ_FAILED'; message: string };
/**
 * ★ C210 출연 의뢰에 사진 읽기 답 붙이기(설계서 §2-1 · /plan · /check) — productTempIds 칸을 안 보낸 요청(Team · 옛 화면) · 한 명 의뢰 = 그대로(dress false = 고정 의상) ·
 * 보낸 요청 = 옛 길로 떨어지지 않음: 꼴 · 수가 출연 상품과 다름 = 400 · read(짜기) = 없는 답은 읽음 · 못 읽으면 거절 ·
 * read 아님(고칠 때마다 다시 판정) = 보관된 답만(AI 0) · 없으면 잠금 깃발(접수의 답과 갈리지 않게).
 */
export async function cfCastReads(companyId: string, body: unknown, brief: CfBrief, read: boolean, call: typeof callAIWithFallback = callAIWithFallback): Promise<CastReadsOut> {
  if (!brief.cast || !Object.hasOwn((body ?? {}) as object, 'productTempIds')) return { ok: true, brief, dress: false, flags: [] };
  const ids = readProductTempIds(body, { many: 'productTempIds', max: CF_CAST_LIMITS.products });
  if (!ids || ids.length !== brief.cast.products.length) return { ok: false, status: 400, code: 'BAD_INPUT', message: '상품 사진 수가 출연 상품 수와 달라요.' };
  const outs: PhotoReadOut[] = await Promise.all(ids.map(async (id) => {
    if (read) return readCfPhoto(companyId, id, call);
    const f = findTempFile(companyId, id);
    const r = f ? await storedCfRead(f, id, sha256(await fsp.readFile(f.absPath))) : null;
    return r ? { ok: true, read: r } : { ok: false, gone: !f };
  }));
  const miss = outs.find((o) => !o.ok) as { ok: false; gone: boolean } | undefined;
  if (!miss) return { ok: true, brief: withCfReads(brief, outs.map((o) => (o as { ok: true; read: CfPhotoFull }).read)), dress: true, flags: [] };
  const code = miss.gone ? 'PRODUCT_GONE' : 'PRODUCT_READ_FAILED';
  if (read) return { ok: false, status: miss.gone ? 404 : 400, code, message: BLOCK_MSG[code] };
  return { ok: true, brief, dress: true, flags: [{ field: 'photos', code, message: BLOCK_MSG[code], lock: true }] };
}

export type PhotoGateOut = { ok: true; reads: CfPhotoFull[] } | { ok: false; status: number; code: BlockCode; message: string };

/**
 * 접수 문(§3-3 · 진실 · admitCfDraft 가 엔진 전 · 트랜잭션 밖에서 부름) — 사진마다 읽기(지문 같은 답 = 그대로) ·
 * 없음 = PRODUCT_GONE · 읽기 실패 = PRODUCT_READ_FAILED · 노출 = PRODUCT_EXPOSED(★ 1221) · 얼굴 = PRODUCT_FACE · 영상에 미성년이 있고 수영복 · 속옷 · 술 = CAST_MINOR_WEAR(한 명 영상도) ·
 * 출연에 같은 상품 낱말 둘 = CAST_SAME_NOUN · 사진 0장 = 판정 0.
 */
export async function cfPhotoGate(companyId: string, tempIds: string[], brief: CfBrief, call: typeof callAIWithFallback = callAIWithFallback): Promise<PhotoGateOut> {
  if (!tempIds.length) return { ok: true, reads: [] };
  const outs = await Promise.all(tempIds.map((id) => readCfPhoto(companyId, id, call)));
  const deny = (status: number, code: BlockCode): PhotoGateOut => ({ ok: false, status, code, message: BLOCK_MSG[code] });
  if (outs.some((o) => !o.ok && o.gone)) return deny(404, 'PRODUCT_GONE');
  if (outs.some((o) => !o.ok)) return deny(400, 'PRODUCT_READ_FAILED');
  const reads = outs.map((o) => (o as { ok: true; read: CfPhotoFull }).read);
  if (reads.some((r) => r.exposed)) return deny(400, 'PRODUCT_EXPOSED');
  if (reads.some((r) => r.face)) return deny(400, 'PRODUCT_FACE');
  const models = brief.cast ? cfCastModels(brief.cast) : [cfModelOf(brief.model)];
  if (cfMinorWearBlocked(models, reads).length) return deny(400, 'CAST_MINOR_WEAR');
  if (brief.cast && cfSameNoun(reads).length) return deny(400, 'CAST_SAME_NOUN');
  return { ok: true, reads };
}
