/**
 * ★ 2026-12-20 C197 CT 영상 상품 사진 읽기(설계서 docs/2026-12-20-c197-video-multi-cast-design.md §3-3 · §3-4)
 *
 * 사진 한 장 = 그림 AI 한 번(원천 video-cf-photo-read · 단가표 미등록 = 0크레딧 · 캐시 0) → 닫힌 칸(얼굴 · 종류 · 누구 것 · 길이 · 낱말 · 생김새).
 * 답은 그 임시 사진 곁 `<tempId>.cfread.json`(파일 지문 sha256 · 지문이 같을 때만 다시 씀 · 사이드카 `<tempId>.json` 은 건드리지 않음 ·
 * 정리 = 임시 폴더 7일 스윕이 같이 지움 · 용량 셈은 .json 을 빼므로 0).
 *   - 화면 · Team 다리 = cfReadPhotos(사진마다 답 + 짝 먼저 채우기 + 같은 상품 · 비슷함)
 *   - 접수 문(진실) = cfPhotoGate(얼굴 · 미성년 × 수영복 · 속옷 · 술 · 같은 상품 · 읽기 실패 = 거절 · 화면 값을 믿지 않음)
 */
import fsp from 'fs/promises';
import path from 'path';
import { callAIWithFallback } from '../services/ai';
import { findTempFile, hasBenefitPattern } from './image-studio';
import { alertPassFailures } from './system-alert';
import { jsonOf, sha256, type CfBrief } from './video-cf';
import { cfModelOf, pickableCfModel, type CfModel } from './video-cf-models';
import {
  CF_PHOTO_KINDS, cfCastModels, cfMinorWearBlocked, cfSameNoun, cfSimilar, isPhotoKind, suggestCfPairs,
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
- look: 영어 한 문장 200자 안(모양 · 재질 · 색 · 크기) · 큰따옴표 · 숫자 · 글자 · 로고 · 가격 말 없음 · 상표 글자는 옮기지 않고 plain and unprinted 라고 쓴다`;

const WEARERS: readonly CfWearer[] = ['man', 'woman', 'kid', 'any'];
const LENGTHS: readonly CfPhotoRead['length'][] = ['long', 'short', 'none'];

/** 사진 읽기 답 꼴(닫힌 칸만 · 표 밖 값 · 한글 · 숫자 · 큰따옴표 · 혜택 말 = null · 모르는 것을 통과로 접지 않음) */
export function cfPhotoReadOf(j: unknown): CfPhotoFull | null {
  const a = j as any;
  if (!a || typeof a !== 'object' || typeof a.face !== 'boolean' || typeof a.exposed !== 'boolean' || !isPhotoKind(a.kind) || !WEARERS.includes(a.wearer) || !LENGTHS.includes(a.length)) return null;
  const noun = typeof a.noun === 'string' ? a.noun.trim() : '';
  const look = typeof a.look === 'string' ? a.look.replace(/\s+/g, ' ').trim() : '';
  if (!/^[a-z][a-z -]{1,40}$/.test(noun) || !look || look.length > 200 || /[ㄱ-ㆎ가-힣]/.test(look) || /\d/.test(look) || /["“”]/.test(look) || hasBenefitPattern(look)) return null;
  return { face: a.face, exposed: a.exposed, kind: a.kind as CfPhotoKind, wearer: a.wearer, length: a.length, noun, look };
}

export type PhotoReadOut = { ok: true; read: CfPhotoFull } | { ok: false; gone: boolean };
/** 읽기 답 보관본 판(종류 표가 바뀌면 올림 · 2 = ★ Codex 구현 1R #1 술 종류 · 3 = ★ 1221 exposed 칸 · 옛 판 답 = 다시 읽음) */
const CF_READ_V = 3;

/** 사진 한 장 읽기(지문이 같은 답이 있으면 그 답 · 없거나 다르면 그림 AI 한 번 · 실패 = 알림 묶음 한 줄) */
export async function readCfPhoto(companyId: string, tempId: string, call: typeof callAIWithFallback = callAIWithFallback): Promise<PhotoReadOut> {
  const f = findTempFile(companyId, tempId);
  if (!f) return { ok: false, gone: true };
  const buf = await fsp.readFile(f.absPath);
  const sha = sha256(buf);
  const side = path.join(path.dirname(f.absPath), `${tempId}.cfread.json`);
  try {
    const c = JSON.parse(await fsp.readFile(side, 'utf8'));
    if (c?.v === CF_READ_V && c.sha256 === sha) { const r = cfPhotoReadOf(c); if (r) return { ok: true, read: r }; }
  } catch { /* 답 없음 = 읽음 */ }
  let read: CfPhotoFull | null = null;
  try {
    const out = await call({
      system: CF_PHOTO_READ_SYSTEM, userMessage: '상품 사진 1장. JSON 하나로.', maxTokens: 400, temperature: 0, companyId, source: 'video-cf-photo-read', noCache: true,
      images: [{ media_type: f.mime, data: buf.toString('base64') }],
    });
    read = cfPhotoReadOf(jsonOf(out));
  } catch { read = null; }
  if (!read) {
    await alertPassFailures({ pass: 'video-cf-photo', title: '영상 상품 사진 읽기', failures: [{ companyId, error: '사진 읽기 답을 받지 못함(꼴 밖 · AI 오류)', key: `video-cf-photo:${companyId}` }], action: '서버 로그 · AI 원천 video-cf-photo-read 답 확인' }).catch(() => undefined);
    return { ok: false, gone: false };
  }
  await fsp.writeFile(side, JSON.stringify({ v: CF_READ_V, sha256: sha, ...read })).catch(() => undefined);
  return { ok: true, read };
}

const BLOCK_MSG = {
  PRODUCT_EXPOSED: '노출이 심한 사진은 쓸 수 없어요. 상품만 찍은 사진으로 바꿔 주세요.',
  PRODUCT_FACE: '얼굴이 보이는 사진은 쓸 수 없어요. 옷만 찍은 사진으로 바꿔 주세요.',
  CAST_MINOR_WEAR: '아이가 나오는 영상에는 수영복 · 속옷 · 술 상품을 쓸 수 없어요.',
  PRODUCT_READ_FAILED: '사진을 읽지 못했어요. 다시 올려 주세요.',
  PRODUCT_GONE: '제품 사진을 찾지 못했어요. 다시 올려 주세요.',
  CAST_SAME_NOUN: '같은 상품을 여러 명이 입는 영상은 준비 중이에요.',
} as const;
type BlockCode = keyof typeof BLOCK_MSG;

export interface CfPhotoAnswer { tempId: string; face: boolean | null; kind: CfPhotoKind | null; wearer: CfWearer | null; length: CfPhotoRead['length'] | null; wear: boolean | null; block: { code: BlockCode; message: string } | null }

/**
 * 화면 · Team 다리의 사진 읽기(§3-3 · /api/video-cf/photos/read · /v1/video/read) — 사진마다 답 · block(쓸 수 없는 까닭) ·
 * people(모델 id 순서 · 없으면 한 명 영상 = 짝 0) 가 오면 짝 먼저 채우기 · 같은 상품 · 비슷함.
 */
export async function cfReadPhotos(companyId: string, tempIds: string[], rawPeople: unknown, rawFixed: unknown, call: typeof callAIWithFallback = callAIWithFallback): Promise<{ photos: CfPhotoAnswer[]; pairs: CfPairOut[]; flags: Array<{ code: string; message: string; tempIds: string[] }> }> {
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
    ? rawFixed.flatMap((f: any) => (f && typeof f.tempId === 'string' && (f.kind === 'wear' || f.kind === 'hold') && (f.model === null || typeof f.model === 'string') ? [{ tempId: f.tempId, model: f.model as string | null, kind: f.kind as CfPairKind }] : []))
    : [];
  const pairs = people.length ? suggestCfPairs(people, usable, fixed).pairs : [];
  const flags: Array<{ code: string; message: string; tempIds: string[] }> = [];
  const same = cfSameNoun(reads);
  if (same.length && people.length) flags.push({ code: 'CAST_SAME_NOUN', message: BLOCK_MSG.CAST_SAME_NOUN, tempIds: same.map((i) => tempIds[i]) });
  const similar = cfSimilar(reads);
  if (similar.length && people.length) flags.push({ code: 'CAST_SIMILAR', message: '비슷한 상품이 있어요. 영상에서 바뀌어 보일 수 있으니 색이 다른 사진을 권해요.', tempIds: similar.map((i) => tempIds[i]) });
  return { photos, pairs, flags };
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
