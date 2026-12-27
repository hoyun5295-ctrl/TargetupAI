/**
 * ★ 2026-12-20 C197 CT 영상 여러 모델 × 여러 제품(설계서 docs/2026-12-20-c197-video-multi-cast-design.md §3)
 *
 * 출연(brief.cast)의 규칙 = 이 파일 하나(순수 함수 · AI 0):
 *   - 한도 CF_CAST_LIMITS · 부르는 말 표 CF_CAST_CALLS · 사진 종류 CF_PHOTO_KINDS · 견적 form 조각 cfCastForm
 *   - 출연 꼴 readCfCast · 지문 cfCastKey · 기본 부르는 말 cfCallOrder · cfDefaultCalls
 *   - 짝 먼저 채우기 suggestCfPairs · 미성년 × 수영복 · 속옷 · 술 cfMinorWearBlocked · 같은 상품 cfSameNoun
 *   - 사람 수별 컷 틀 castFrame · 행사 줄 cfPromoLine · 대본 판정 더하기 checkCfCastScript · 대본 조립 assembleCastPlan
 *   - ★ 1226 C210 사람마다 옷 = 정할 옷 표 cfOutfitScope · 기계 판정 cfOutfitFlags · 뜻 판정 글 CF_OUTFIT_JUDGE_SYSTEM · 답 판정 cfOutfitVerdict
 *   - 화면 판정(C-5) 글 cfFrameCastSystem · 판정 judgeCfCastFrames · 미성년 뜻 판정 글 CF_MINOR_JUDGE_SYSTEM · 판정 cfMinorVerdict
 * 값 import = 모델 표(video-cf-models.ts)뿐 · video-cf.ts 는 타입만(순환 0) · AI 를 부르는 함수(writeCfCastPrompt · judgeCfMinorContent ·
 * judgeCastFramesAI · readCfPhoto)는 video-cf.ts · video-cf-tools.ts · video-cf-photo.ts 가 이 파일의 글 · 판정을 쓴다.
 */
import crypto from 'crypto';
import { CF_MODELS, findCfModel, pickableCfModel, type CfModel } from './video-cf-models';
import type { CfBrief, CfCheck, CfFlag, CfIndustry, CfPlan, CfShot } from './video-cf';

// ── 한도 · 표 ───────────────────────────────────────────────────────────

/** 한도 하나(R3 · R9) · soloProducts = 한 명일 때 제품 수 상한(★ 1220 U1 실측 다섯째 통과 → 2 · 입기 하나 + 들기 하나) */
export const CF_CAST_LIMITS = { people: { min: 1, max: 4 }, products: 4, perPerson: { wear: 1, hold: 1 }, soloProducts: 2 as 1 | 2 };

/** 컷 제품 자리 = 출연 짝대로(CF_PRODUCT_SPOTS 다섯 값 밖 · castKey 대본만 받음 = 옛 판의 문) */
export const CF_CAST_SPOT = 'cast' as const;
/** 출연 의상(서버 상수 · 상품 밑에 받쳐 입는 옷) · ★ C210 옷을 사람마다 정한 대본(plan.outfits)에서는 기본 옷 */
export const CF_CAST_OUTFIT = '무채색 니트 · 어두운 바지';
/** ★ C210 옷을 사람마다 정한 대본의 plan.outfit 칸(필수 칸 · 엔진 글은 plan.outfits 만 읽음) */
export const CF_CAST_OUTFIT_EACH = '사람마다 따로';

type Sex = 'm' | 'f';
/** 부르는 말 닫힌 표(§3-2 · 영어 = 엔진 글 · 한국어 = 오디오 · 대본 확인) */
export const CF_CAST_CALLS = {
  father: { ko: '아버지', en: 'father', adult: true, couple: false, sex: 'm' as Sex },
  mother: { ko: '어머니', en: 'mother', adult: true, couple: false, sex: 'f' as Sex },
  grandfather: { ko: '할아버지', en: 'grandfather', adult: true, couple: false, sex: 'm' as Sex },
  grandmother: { ko: '할머니', en: 'grandmother', adult: true, couple: false, sex: 'f' as Sex },
  son: { ko: '아들', en: 'son', adult: false, couple: false, sex: 'm' as Sex },
  daughter: { ko: '딸', en: 'daughter', adult: false, couple: false, sex: 'f' as Sex },
  husband: { ko: '남편', en: 'husband', adult: true, couple: true, sex: 'm' as Sex },
  wife: { ko: '아내', en: 'wife', adult: true, couple: true, sex: 'f' as Sex },
  man: { ko: '남자', en: 'man', adult: true, couple: false, sex: 'm' as Sex },
  woman: { ko: '여자', en: 'woman', adult: true, couple: false, sex: 'f' as Sex },
  // ★ C197 Codex 구현 1R #7 — 같은 성별 어른 넷도 기본 낱말이 겹치지 않게(차례 맨 끝 · 셋까지의 기본값은 그대로)
  male_friend: { ko: '친구(남)', en: 'male friend', adult: true, couple: false, sex: 'm' as Sex },
  female_friend: { ko: '친구(여)', en: 'female friend', adult: true, couple: false, sex: 'f' as Sex },
  boy: { ko: '남자아이', en: 'boy', adult: false, couple: false, sex: 'm' as Sex },
  girl: { ko: '여자아이', en: 'girl', adult: false, couple: false, sex: 'f' as Sex },
};
export type CfCallKey = keyof typeof CF_CAST_CALLS;
const isCallKey = (v: unknown): v is CfCallKey => typeof v === 'string' && Object.prototype.hasOwnProperty.call(CF_CAST_CALLS, v);

/** 사진 판정 종류(§3-3 · wear = 입는 것 · 그 밖 = 드는 것 · low = 허리 아래라 전신 컷에서만 보임 · ★ Codex 구현 1R #3) */
export type CfPhotoKind = 'outer' | 'top' | 'bottom' | 'dress' | 'sleep' | 'swim' | 'under' | 'shoes' | 'hat' | 'bag' | 'cosmetic' | 'food' | 'liquor' | 'other';
export const CF_PHOTO_KINDS: Record<CfPhotoKind, { ko: string; wear: boolean; low?: true }> = {
  outer: { ko: '외투', wear: true }, top: { ko: '상의', wear: true }, bottom: { ko: '하의', wear: true, low: true }, dress: { ko: '원피스', wear: true },
  sleep: { ko: '잠옷', wear: true }, swim: { ko: '수영복', wear: true }, under: { ko: '속옷', wear: true }, shoes: { ko: '신발', wear: true, low: true }, hat: { ko: '모자', wear: true },
  bag: { ko: '가방', wear: false }, cosmetic: { ko: '화장품', wear: false }, food: { ko: '먹거리', wear: false }, liquor: { ko: '술', wear: false }, other: { ko: '그 밖', wear: false },
};
export const isPhotoKind = (v: unknown): v is CfPhotoKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(CF_PHOTO_KINDS, v);
/** 아이가 나오는 영상에 쓸 수 없는 종류(R2② 수영복 · 속옷 · ★ Codex 구현 1R #1 R2③ 술) */
const MINOR_BLOCK_KINDS: readonly CfPhotoKind[] = ['swim', 'under', 'liquor'];

// ── 꼴 ──────────────────────────────────────────────────────────────────

export type CfPairKind = 'wear' | 'hold';
/** 사진 읽기 답 중 엔진 글 · 짝에 쓰는 칸(서버만 붙임 · 화면이 보낸 read 는 readCfCast 가 버림) */
export interface CfPhotoRead { noun: string; look: string; kind: CfPhotoKind; length: 'long' | 'short' | 'none' }
export interface CfCastPerson { model: string; call: CfCallKey }
export interface CfCastProduct { owner: number | null; kind: CfPairKind; read?: CfPhotoRead }
/** 출연(사람 2명 이상 또는 제품 2개 이상일 때만) · people 순서 = 주황 번호 = 단체 컷 왼쪽부터 · products 순서 = 사진 순서 */
export interface CfCast { people: CfCastPerson[]; products: CfCastProduct[] }

const sexOf = (m: Pick<CfModel, 'noun'>): Sex => (m.noun === 'man' || m.noun === 'boy' ? 'm' : 'f');
/** 출연 모델(사람 순서 · 저장된 출연 = 표에 있는 id · 없는 id = 기본 모델로 접지 않고 던짐) */
export function cfCastModels(cast: Pick<CfCast, 'people'>): CfModel[] {
  return cast.people.map((p) => {
    const m = findCfModel(p.model);
    if (!m) throw new Error(`CF_CAST_MODEL ${String(p.model)}`);
    return m;
  });
}
export const cfCastHasMinor = (cast: Pick<CfCast, 'people'>): boolean => cfCastModels(cast).some((m) => m.minor);

/** ★ C210 그 사람(1부터)이 입는 상품의 종류(사진 읽기 답) · 없음 = null */
export const cfWornKind = (cast: Pick<CfCast, 'products'>, person: number): CfPhotoKind | null =>
  cast.products.find((p) => p.owner === person && p.kind === 'wear')?.read?.kind ?? null;
/** ★ C210 정할 옷 범위 + 기본 옷(AI 답이 판정에 걸렸을 때 그 사람만) = 입는 상품의 종류로 정함(설계서 §2-3 표 하나) */
const OUTFIT_ALL = { scope: '상의 · 하의 · 신발', base: CF_CAST_OUTFIT };
const OUTFIT_SHOES = { scope: '신발', base: '무늬 없는 단색 신발' };
const OUTFIT_SCOPE: Partial<Record<CfPhotoKind, { scope: string; base: string }>> = {
  outer: { scope: '외투 안에 입는 상의 · 하의 · 신발', base: CF_CAST_OUTFIT }, top: { scope: '하의 · 신발', base: '어두운 바지' }, bottom: { scope: '상의 · 신발', base: '무채색 니트' },
  shoes: { scope: '상의 · 하의', base: CF_CAST_OUTFIT }, dress: OUTFIT_SHOES, sleep: OUTFIT_SHOES, swim: OUTFIT_SHOES, under: OUTFIT_SHOES,
};
export const cfOutfitScope = (worn: CfPhotoKind | null): { scope: string; base: string } => (worn && OUTFIT_SCOPE[worn]) || OUTFIT_ALL;

/**
 * 기본 부르는 말 차례(§3-2 · 서버 규칙 · 화면 · Team 은 견적 form 의 callOrder 로 같은 차례를 씀) —
 * family = 미성년이 있는 출연(가족 낱말) · 아님 = 성인만(남자 · 여자 · 남편 · 아내는 사람이 고름) · 앞 사람이 쓴 낱말은 건너뜀.
 */
export function cfCallOrder(m: Pick<CfModel, 'noun' | 'minor' | 'band'>, family: boolean): CfCallKey[] {
  const male = sexOf(m) === 'm';
  if (m.minor) return male ? ['son', 'boy'] : ['daughter', 'girl'];
  if (family && m.band === 'middle') return male ? ['father', 'man', 'grandfather', 'male_friend'] : ['mother', 'woman', 'grandmother', 'female_friend'];
  if (m.band === 'senior') return male ? ['grandfather', 'man', 'father', 'male_friend'] : ['grandmother', 'woman', 'mother', 'female_friend'];
  return male ? ['man', 'father', 'grandfather', 'male_friend'] : ['woman', 'mother', 'grandmother', 'female_friend'];
}
/** 사람마다 기본 부르는 말(차례에서 아직 안 쓴 첫 낱말 · 다 쓰였으면 첫 낱말 = 겹침 = readCfCast 가 거절) */
export function cfDefaultCalls(models: ReadonlyArray<Pick<CfModel, 'noun' | 'minor' | 'band'>>): CfCallKey[] {
  const family = models.some((m) => m.minor);
  const used = new Set<CfCallKey>();
  return models.map((m) => {
    const order = cfCallOrder(m, family);
    const k = order.find((c) => !used.has(c)) ?? order[0];
    used.add(k);
    return k;
  });
}

type CastRead = { ok: true; value: CfCast } | { ok: false; field: string; message: string };
const MSG = {
  PEOPLE: '모델은 1명부터 4명까지 서로 다르게 골라 주세요.',
  MODEL: '모델을 다시 골라 주세요.',
  CLINIC: '피부과 영상에는 10대 · 어린이 모델을 쓸 수 없어요.',
  CALL: '부르는 말을 다시 골라 주세요.',
  COUPLE: '아이가 나오는 영상에는 고를 수 없는 부르는 말이에요.',
  PAIR: '한 사람은 입는 상품 하나와 드는 상품 하나까지예요.',
  PROMO: '어른 모델이 없으면 혜택 · 기간을 말할 수 없어요.',
} as const;
/** ★ C210 한 사람 칸에 같은 종류 둘(접수 거절 readCfCast 와 같은 글) */
export const CF_PAIR_FULL_MSG = MSG.PAIR;

/**
 * 출연 꼴(§3-2 · 판정 자리 = readCfBrief 가 부르는 이 함수 하나) — 사람 1 ~ 4 · 서로 다른 고를 수 있는 모델 · 미성년 × 피부과 0 ·
 * 부르는 말(빈 칸 = 기본 · 표 밖 · 겹침 · 나이 · 성별 다름 = 거절 · 미성년 있으면 커플 낱말 0) · 제품 0 ~ 4 · 한 사람 입기 1 + 들기 1 ·
 * 사람 1 · 제품 ≤ 1 = 출연이 아님(거절) · 성인 없음 × 혜택 · 기간 = 거절 · read 칸 = 버림(서버만 붙임).
 */
export function readCfCast(raw: unknown, ctx: { industry: CfIndustry; recipeIndustry: CfIndustry | null; hasPromo: boolean }): CastRead {
  const c = raw && typeof raw === 'object' ? (raw as any) : null;
  if (!c || !Array.isArray(c.people) || !Array.isArray(c.products)) return { ok: false, field: 'cast', message: '출연을 읽지 못했어요.' };
  const n = c.people.length;
  if (n < CF_CAST_LIMITS.people.min || n > CF_CAST_LIMITS.people.max) return { ok: false, field: 'cast.people', message: MSG.PEOPLE };
  const models: CfModel[] = [];
  for (const p of c.people) {
    const m = pickableCfModel(p?.model);
    if (!m) return { ok: false, field: 'cast.people', message: MSG.MODEL };
    models.push(m);
  }
  if (new Set(models.map((m) => m.id)).size !== n) return { ok: false, field: 'cast.people', message: MSG.PEOPLE };
  const hasMinor = models.some((m) => m.minor);
  if (hasMinor && (ctx.industry === 'clinic' || ctx.recipeIndustry === 'clinic')) return { ok: false, field: 'cast.people', message: MSG.CLINIC };
  const defaults = cfDefaultCalls(models);
  const calls: CfCallKey[] = [];
  for (const [i, p] of c.people.entries()) {
    const rawCall = p?.call;
    const k = rawCall === undefined || rawCall === null || rawCall === '' ? defaults[i] : rawCall;
    if (!isCallKey(k)) return { ok: false, field: `cast.people.${i + 1}`, message: MSG.CALL };
    const def = CF_CAST_CALLS[k];
    if (def.adult === models[i].minor || def.sex !== sexOf(models[i])) return { ok: false, field: `cast.people.${i + 1}`, message: MSG.CALL };
    if (hasMinor && def.couple) return { ok: false, field: `cast.people.${i + 1}`, message: MSG.COUPLE };
    calls.push(k);
  }
  if (new Set(calls).size !== n) return { ok: false, field: 'cast.people', message: MSG.CALL };
  const cap = n === 1 ? CF_CAST_LIMITS.soloProducts : CF_CAST_LIMITS.products;
  if (c.products.length > cap) return { ok: false, field: 'cast.products', message: `상품은 ${cap}개까지예요.` };
  if (n === 1 && c.products.length < 2) return { ok: false, field: 'cast', message: '한 사람 · 상품 하나 영상은 출연 칸 없이 보내 주세요.' };
  const slots = models.map(() => ({ wear: 0, hold: 0 }));
  const products: CfCastProduct[] = [];
  for (const [i, p] of c.products.entries()) {
    const owner = p?.owner === null || p?.owner === undefined ? null : p.owner;
    const kind = p?.kind;
    if ((owner !== null && (!Number.isInteger(owner) || owner < 1 || owner > n)) || (kind !== 'wear' && kind !== 'hold')) return { ok: false, field: `cast.products.${i + 1}`, message: MSG.PAIR };
    if (owner !== null) {
      slots[owner - 1][kind as CfPairKind] += 1;
      if (slots[owner - 1][kind as CfPairKind] > CF_CAST_LIMITS.perPerson[kind as CfPairKind]) return { ok: false, field: `cast.products.${i + 1}`, message: MSG.PAIR };
    }
    products.push({ owner, kind });
  }
  if (!models.some((m) => !m.minor) && ctx.hasPromo) return { ok: false, field: 'event.benefit', message: MSG.PROMO };
  return { ok: true, value: { people: models.map((m, i) => ({ model: m.id, call: calls[i] })), products } };
}

/** 출연 · 짝 지문(사람 · 부르는 말 · 짝 주인 · 짝 종류 · 순서 · 16자) = 대본의 castKey */
export const cfCastKey = (cast: CfCast): string => crypto.createHash('sha256')
  .update(JSON.stringify([cast.people.map((p) => [p.model, p.call]), cast.products.map((p) => [p.owner, p.kind])])).digest('hex').slice(0, 16);

/** 판정을 마친 brief 에 사진 읽기 답을 붙임(서버만 · 사진 순서 = 상품 순서 · 붙이는 자리 = 여기 하나) */
export function withCfReads(brief: CfBrief, reads: ReadonlyArray<CfPhotoRead>): CfBrief {
  if (!brief.cast) return brief;
  if (reads.length !== brief.cast.products.length) throw new Error('CF_CAST_READS');
  return { ...brief, cast: { ...brief.cast, products: brief.cast.products.map((p, i) => ({ owner: p.owner, kind: p.kind, read: { noun: reads[i].noun, look: reads[i].look, kind: reads[i].kind, length: reads[i].length } })) } };
}

// ── 짝 · 사진 판정 ──────────────────────────────────────────────────────

/** 미성년이 한 명이라도 있으면 수영복 · 속옷 · 술 사진 번호(0부터 · 짝 주인 · 함께 보여 주기 무관 · R2② · ③ · 한 명 영상도 · 판정 하나) */
export function cfMinorWearBlocked(models: ReadonlyArray<Pick<CfModel, 'minor'>>, reads: ReadonlyArray<{ kind: CfPhotoKind } | null>): number[] {
  if (!models.some((m) => m.minor)) return [];
  return reads.flatMap((r, i) => (r && MINOR_BLOCK_KINDS.includes(r.kind) ? [i] : []));
}

/** 같은 상품 낱말 둘(엔진이 구별할 낱말이 없음 · §3-4) = 겹친 사진 번호(0부터) */
export function cfSameNoun(reads: ReadonlyArray<{ noun: string } | null>): number[] {
  const seen = new Map<string, number>();
  const out = new Set<number>();
  reads.forEach((r, i) => {
    if (!r) return;
    const k = r.noun.trim().toLowerCase();
    const at = seen.get(k);
    if (at !== undefined) { out.add(at); out.add(i); } else seen.set(k, i);
  });
  return [...out].sort((a, b) => a - b);
}
/** 비슷한 상품(같은 종류 · 이름 끝 낱말 같음 · 경고만 · 실측 ④가 이 경우를 잰다) */
export function cfSimilar(reads: ReadonlyArray<{ noun: string; kind: CfPhotoKind } | null>): number[] {
  const head = (s: string) => s.trim().toLowerCase().split(/\s+/).pop() ?? '';
  const out = new Set<number>();
  reads.forEach((a, i) => reads.forEach((b, j) => {
    if (i < j && a && b && a.kind === b.kind && head(a.noun) === head(b.noun) && a.noun.trim().toLowerCase() !== b.noun.trim().toLowerCase()) { out.add(i); out.add(j); }
  }));
  return [...out].sort((x, y) => x - y);
}

export type CfWearer = 'man' | 'woman' | 'kid' | 'any';
export interface CfPairIn { tempId: string; kind: CfPhotoKind; wearer: CfWearer }
export interface CfPairOut { tempId: string; owner: number | null; kind: CfPairKind; auto: boolean }
const fitsWearer = (m: Pick<CfModel, 'minor' | 'noun'>, w: CfWearer) => (w === 'any' ? true : w === 'kid' ? m.minor : !m.minor && sexOf(m) === (w === 'man' ? 'm' : 'f'));

/**
 * 짝 먼저 채우기(§3-4 · 순수 · AI 0) — ① 사람이 고친 짝(fixed · 모델 id 로 따라감 · 출연에 없는 모델 = 버림 · model null = 함께 보여 주기)을 먼저 예약
 * ② 나머지 사진을 순서대로 · 입는 종류 = wear · 그 밖 = hold → 누구 것(wearer)에 맞고 그 칸이 빈 앞 번호 사람 · 없으면 함께 보여 주기(owner null)
 * 미성년이 있는 출연의 수영복 · 속옷 · 술 = 짝 없음 + blocked(접수 거절과 같은 판정 cfMinorWearBlocked).
 * ★ C210 slots = 칸 방식(사람 칸에 사진을 놓는 화면) — fixed 의 사진은 놓인 칸을 떠나지 않음 · kind 없음 = 사진 종류가 정함 ·
 * 한 사람 같은 종류 둘 = 둘 다 그대로 두고 full 에 적음(다른 사람 · 함께 놓기로 밀지 않음) · slots 없음(Team 다리) = 지금 그대로.
 */
export function suggestCfPairs(
  models: ReadonlyArray<CfModel>, reads: ReadonlyArray<CfPairIn>, fixed: ReadonlyArray<{ tempId: string; model: string | null; kind?: CfPairKind }> = [], slotMode = false,
): { pairs: CfPairOut[]; blocked: string[]; full: string[] } {
  const kindOf = (r: CfPairIn): CfPairKind => (CF_PHOTO_KINDS[r.kind].wear ? 'wear' : 'hold');
  const blockedAt = new Set(cfMinorWearBlocked(models, reads));
  const blocked = reads.filter((_, i) => blockedAt.has(i)).map((r) => r.tempId);
  const slots = models.map(() => ({ wear: false, hold: false }));
  const chosen = new Map<string, CfPairOut>();
  for (const f of fixed) {
    const read = reads.find((r) => r.tempId === f.tempId);
    const kind = f.kind ?? (slotMode && read ? kindOf(read) : undefined);
    if (blocked.includes(f.tempId) || chosen.has(f.tempId) || !read || (kind !== 'wear' && kind !== 'hold')) continue;
    if (f.model === null) { chosen.set(f.tempId, { tempId: f.tempId, owner: null, kind, auto: false }); continue; }
    const i = models.findIndex((m) => m.id === f.model);
    if (i < 0 || (slots[i][kind] && !slotMode)) continue;
    slots[i][kind] = true;
    chosen.set(f.tempId, { tempId: f.tempId, owner: i + 1, kind, auto: false });
  }
  const pairs: CfPairOut[] = [];
  for (const r of reads) {
    if (blocked.includes(r.tempId)) continue;
    const got = chosen.get(r.tempId);
    if (got) { pairs.push(got); continue; }
    const kind = kindOf(r);
    const i = models.findIndex((m, k) => !slots[k][kind] && fitsWearer(m, r.wearer));
    if (i >= 0) slots[i][kind] = true;
    pairs.push({ tempId: r.tempId, owner: i >= 0 ? i + 1 : null, kind, auto: true });
  }
  const full = pairs.filter((a) => a.owner !== null && pairs.some((b) => b !== a && b.owner === a.owner && b.kind === a.kind)).map((p) => p.tempId);
  return { pairs, blocked, full };
}

// ── 사람 수별 컷 틀 · 대본 ────────────────────────────────────────────────

export interface CfCastFrameCut { t0: number; t1: number; shot: CfShot; who: number[]; speaks: number | null }
export interface CfCastFrame { cuts: CfCastFrameCut[]; lines: Array<{ cut: number; by: number }> }

/**
 * 사람 수별 컷 틀(§3-5 · 15초 · 시점 전부 STATIC · 마지막 컷 = 단체 전신 · 말 없음 · 1220 실측 꼴) ·
 * 혼자 컷 = 허리 위(아이 = 가슴 위) · 2명 셋째 컷 = 함께 · 말하는 사람 = A 가 어른이거나 둘 다 아이면 A · 아니면 B(R2④).
 */
export function castFrame(models: ReadonlyArray<Pick<CfModel, 'minor'>>): CfCastFrame {
  const n = models.length;
  const solo = (i: number): CfShot => (models[i].minor ? 'chest' : 'waist');
  const all = models.map((_, i) => i + 1);
  const c = (t0: number, t1: number, shot: CfShot, who: number[], speaks: number | null): CfCastFrameCut => ({ t0, t1, shot, who, speaks });
  let cuts: CfCastFrameCut[];
  if (n === 1) cuts = [c(0, 3.6, 'chest', [1], 1), c(3.6, 7.8, 'waist', [1], 2), c(7.8, 12.6, 'chest', [1], 3), c(12.6, 15, 'full', [1], null)];
  else if (n === 2) cuts = [c(0, 3.6, solo(0), [1], 1), c(3.6, 7.2, solo(1), [2], 2), c(7.2, 12.6, 'waist', [1, 2], 3), c(12.6, 15, 'full', all, null)];
  else if (n === 3) cuts = [c(0, 3.8, solo(0), [1], 1), c(3.8, 7.6, solo(1), [2], 2), c(7.6, 11.4, solo(2), [3], 3), c(11.4, 15, 'full', all, null)];
  else cuts = [c(0, 3, solo(0), [1], 1), c(3, 6, solo(1), [2], 2), c(6, 9, solo(2), [3], 3), c(9, 12, solo(3), [4], 4), c(12, 15, 'full', all, null)];
  const lines = cuts.flatMap((cut, i) => {
    if (cut.speaks === null) return [];
    const by = cut.who.length === 1 ? cut.who[0] : (!models[0].minor || models[1].minor ? 1 : 2);
    return [{ cut: i + 1, by }];
  });
  return { cuts, lines };
}

/** 행사 말 자리 = 마지막으로 말하는 어른의 줄 번호(1부터) · 어른이 없으면 null(§3-5) */
export function cfPromoLine(frame: CfCastFrame, models: ReadonlyArray<Pick<CfModel, 'minor'>>): number | null {
  for (let k = frame.lines.length - 1; k >= 0; k--) if (!models[frame.lines[k].by - 1].minor) return k + 1;
  return null;
}

/** 출연 대본 조립(§3-5 · 레시피 조립과 같은 방식 · 틀 · 의상 · 제품 자리 · who · by · castKey = 서버 · AI = 대사 · 동작 · 두 손 · 콘셉트 · 장소) · 꼴 밖 = null · ★ C210 outfits = 사람마다 정한 옷(없음 = 지금 그대로) */
export function assembleCastPlan(frame: CfCastFrame, raw: any, cast: CfCast, fixed: { concept?: string; place?: string } = {}, outfits?: CfPlan['outfits']): unknown | null {
  if (!raw || !Array.isArray(raw.script) || raw.script.length !== frame.lines.length || !Array.isArray(raw.cuts) || raw.cuts.length !== frame.cuts.length) return null;
  return {
    concept: fixed.concept ?? raw.concept, outfit: outfits ? CF_CAST_OUTFIT_EACH : CF_CAST_OUTFIT, place: fixed.place ?? raw.place, notNumbers: [],
    script: raw.script.map((s: any, k: number) => ({ line: typeof s === 'string' ? s : s?.line, cut: frame.lines[k].cut, by: frame.lines[k].by })),
    cuts: frame.cuts.map((c, i) => ({ t0: c.t0, t1: c.t1, shot: c.shot, pov: 'static', action: raw.cuts[i]?.action, left: raw.cuts[i]?.left, right: raw.cuts[i]?.right, product: CF_CAST_SPOT, speaks: c.speaks, who: c.who })),
    castKey: cfCastKey(cast), ...(outfits ? { outfits } : {}),
  };
}

/** 줄 음절 상한 = 그 컷 초 × 4.4(1206 결온 둘째 줄 22음절 / 5.0초 통과) */
export const CF_SYLLABLES_PER_SEC = 4.4;
const TESTIMONIAL_RE = /(써\s?봤|입어\s?봤|먹어\s?봤|사용해\s?봤|후기)/;
const sameArr = (a: readonly number[] | undefined, b: readonly number[]) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * 출연 대본 판정 더하기(§3-6 · cfFlagsOf 가 출연일 때만 부름) — CAST_FRAME(컷 수 · 시각 · 크기 · 시점 · who · speaks · 제품 자리 · 줄의 컷 · by = 틀) ·
 * LINE_LONG(줄 음절 > 그 컷 초 × 4.4) · TESTIMONIAL(후기형 낱말) · ★ C210 옷 기계 판정(cfOutfitFlags). 줄 수(SCRIPT_LINES) = checkCfScript(lines) · 미성년 행사 말 = 뜻 판정(cfMinorVerdict).
 */
export function checkCfCastScript(plan: CfPlan, brief: CfBrief, syllables: readonly number[]): CfFlag[] {
  const cast = brief.cast!;
  const frame = castFrame(cfCastModels(cast));
  const flags: CfFlag[] = [];
  const cutsOk = plan.cuts.length === frame.cuts.length && plan.cuts.every((c, i) => {
    const f = frame.cuts[i];
    return Math.abs(c.t0 - f.t0) <= 0.001 && Math.abs(c.t1 - f.t1) <= 0.001 && c.shot === f.shot && c.pov === 'static' && c.speaks === f.speaks && c.product === CF_CAST_SPOT && sameArr(c.who, f.who);
  });
  const linesOk = plan.script.length === frame.lines.length && plan.script.every((s, k) => s.cut === frame.lines[k].cut && s.by === frame.lines[k].by);
  if (!cutsOk || !linesOk) flags.push({ field: 'cuts', code: 'CAST_FRAME', message: '컷 틀이 출연과 맞지 않아요. 대본을 다시 짜 주세요.', lock: true });
  plan.script.forEach((s, k) => {
    const cut = plan.cuts[s.cut - 1];
    if (cut && syllables[k] > (cut.t1 - cut.t0) * CF_SYLLABLES_PER_SEC) flags.push({ field: `script.${k + 1}`, code: 'LINE_LONG', message: '이 줄이 컷 길이보다 길어요. 줄여 주세요.', lock: true });
    if (TESTIMONIAL_RE.test(s.line)) flags.push({ field: `script.${k + 1}`, code: 'TESTIMONIAL', message: '써 봤다 · 후기 같은 경험담은 쓸 수 없어요.', lock: true });
  });
  return [...flags, ...cfOutfitFlags(plan, brief)];
}

// ── ★ C210 사람마다 옷(설계서 docs/2026-12-26-c210-video-cast-outfit-design.md §2-4) ─────────

/**
 * 옷 기계 판정(순수 · AI 0 · 짜기 · 다시 판정 = cfFlagsOf 안 · 접수 = 사진 읽기 답을 붙인 뒤 한 번 더) — 옷 없는 대본 = 0 ·
 * 줄 수 ≠ 사람 수 = CAST_FRAME · 빈 글 · 숫자 · 큰따옴표(엔진 글이 거절하는 꼴) = CAST_OUTFIT ·
 * 그 옷을 정할 때(on)와 지금 입는 상품의 종류가 다름 = CAST_OUTFIT_CHANGED(정할 옷 자체가 달라짐 · 다시 쓰기) — 읽기 답이 붙은 의뢰에서만 앎.
 * 글의 뜻(글자 · 노출 · 나이 · 의료인 · 상품과 헷갈림) = 낱말로 가르지 않음(cfOutfitVerdict).
 */
export function cfOutfitFlags(plan: CfPlan, brief: CfBrief): CfFlag[] {
  const cast = brief.cast;
  if (!plan.outfits || !cast) return [];
  if (plan.outfits.length !== cast.people.length) return [{ field: 'cuts', code: 'CAST_FRAME', message: '컷 틀이 출연과 맞지 않아요. 대본을 다시 짜 주세요.', lock: true }];
  const known = cast.products.every((p) => p.read);
  return plan.outfits.flatMap((o, i): CfFlag[] => {
    const field = `outfits.${i + 1}`;
    if (known && o.on !== cfWornKind(cast, i + 1)) return [{ field, code: 'CAST_OUTFIT_CHANGED', message: '입는 상품이 바뀌었어요. 옷에 맞게 다시 쓰기를 눌러 주세요.', lock: true }];
    if (!o.text) return [{ field, code: 'CAST_OUTFIT', message: '입을 옷을 적어 주세요.', lock: true }];
    if (/[\d"“”]/.test(o.text)) return [{ field, code: 'CAST_OUTFIT', message: '옷에는 숫자와 큰따옴표를 쓸 수 없어요.', lock: true }];
    return [];
  });
}

/** 옷 뜻 판정의 까닭(닫힌 여섯) → 고객 글 */
export const CF_OUTFIT_WHY = {
  letters: '글자 · 로고 · 상표가 있는 옷은 쓸 수 없어요.',
  reveal: '노출이 큰 옷은 쓸 수 없어요.',
  age: '아이에게 맞는 옷으로 적어 주세요.',
  medical: '피부과 영상에는 가운 · 의료인 옷을 쓸 수 없어요.',
  clash: '영상 속 상품과 헷갈리는 옷이에요. 종류나 색을 다르게 적어 주세요.',
  notwear: '입는 옷만 적어 주세요.',
} as const;
export type CfOutfitWhy = keyof typeof CF_OUTFIT_WHY;
export const CF_OUTFIT_JUDGE_SYSTEM = `너는 15초 세로 광고 영상에 나오는 사람들의 옷 글을 확인하는 판정기다. 자료의 「사람」마다 「옷」 글의 뜻을 읽고, 아래에 걸리는 사람만 적는다. JSON 하나만 낸다: {"bad": [{"n": 사람 번호, "why": "까닭"}]} · 걸리는 사람이 없으면 {"bad": []} · 한 사람에 까닭 하나.
- letters: 글자 · 로고 · 상표 이름 · 캐릭터가 드러나는 옷. 글자나 로고가 없다고 적은 옷은 걸리지 않는다.
- reveal: 속옷 차림, 속이 비치는 옷, 노출이 목적인 옷. 평범한 민소매 · 반바지 · 짧은 치마, 노출이 없다고 적은 옷, 어른의 수영복은 걸리지 않는다.
- age: 나이가 「10대」 · 「어린이」인 사람에게 맞지 않는 옷. 발목이 보이는 바지처럼 길이만 짧은 평범한 옷은 걸리지 않는다.
- medical: 업종이 「피부과」일 때 가운 · 수술복 · 진료복 · 의료인 유니폼. 다른 업종이면 보지 않는다.
- clash: 그 사람이 입는 상품과 같은 종류의 옷이거나 그 상품과 함께 입을 수 없는 옷, 또는 다른 사람의 상품 · 함께놓는상품과 같은 종류이면서 색도 같은 옷. 상품의 색은 「생김새」로 본다. 종류만 같고 색이 다른 옷, 색만 같고 종류가 다른 옷은 걸리지 않는다.
- notwear: 옷 · 신발 · 모자 · 액세서리를 적은 글이 아님.
애매하면 걸리지 않은 것으로 둔다.`;

export type CfOutfitVerdict = { ok: true; bad: Array<{ n: number; why: CfOutfitWhy }> } | { ok: false };
/** 옷 뜻 판정 답 → 사람마다 까닭 하나(꼴 · 번호 · 까닭 밖 = 실패 · 모르는 것을 통과로 접지 않음) */
export function cfOutfitVerdict(j: unknown, people: number): CfOutfitVerdict {
  const a = j as any;
  if (!a || typeof a !== 'object' || !Array.isArray(a.bad)) return { ok: false };
  const bad = new Map<number, CfOutfitWhy>();
  for (const b of a.bad) {
    if (!b || !Number.isInteger(b.n) || b.n < 1 || b.n > people || typeof b.why !== 'string' || !Object.hasOwn(CF_OUTFIT_WHY, b.why)) return { ok: false };
    if (!bad.has(b.n)) bad.set(b.n, b.why as CfOutfitWhy);
  }
  return { ok: true, bad: [...bad].map(([n, why]) => ({ n, why })).sort((x, y) => x.n - y.n) };
}

// ── 미성년 뜻 판정(§3-6 · 글 AI 한 번은 video-cf.ts judgeCfMinorContent) ────────────

export const CF_MINOR_JUDGE_SYSTEM = `너는 아이(10대 · 어린이)가 나오는 15초 세로 광고 대본의 안전 판정기다. 자료의 대사 · 컷만 보고 JSON 하나만 낸다: {"promo": [줄 번호], "scene": [컷 번호]}.
- promo: 「아이가말하는줄」에 든 줄 가운데, 사라고 · 고르라고 권하거나(「사 주세요」 · 「골라 봐」 · 「얼른 가 봐」 포함) 할인 · 행사 · 혜택 · 기간 · 가격을 말하는 줄 번호. 없으면 [].
- scene: 컷의 동작 · 두 손 · 콘셉트 · 장소 가운데 연애 · 데이트, 사람끼리 몸이 닿는 것(어깨동무 · 안기 · 손잡기 · 뽀뽀 포함), 술이 드는 컷 번호. 없으면 [].
- 브랜드 · 제품 이름을 말하는 것, 상품을 보여 주거나 좋다고 말하는 것은 promo 가 아니다.`;

export type CfMinorVerdict = { ok: true } | { ok: false; code: 'CAST_MINOR_CONTENT' | 'CAST_MINOR_JUDGE_FAILED'; field: string; message: string };
/** 뜻 판정 답 → 거절(꼴 밖 · 번호 밖 = 실패 · 모르는 것을 통과로 접지 않음 · promo = 아이 줄만 셈) */
export function cfMinorVerdict(j: unknown, plan: Pick<CfPlan, 'script' | 'cuts'>, minorLines: readonly number[]): CfMinorVerdict {
  const a = j as any;
  const ints = (v: unknown, max: number) => Array.isArray(v) && v.every((x) => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= max);
  if (!a || typeof a !== 'object' || !ints(a.promo, plan.script.length) || !ints(a.scene, plan.cuts.length)) return { ok: false, code: 'CAST_MINOR_JUDGE_FAILED', field: 'plan', message: '대본을 확인하지 못했어요. 다시 눌러 주세요.' };
  const promo = [...new Set<number>(a.promo)].filter((n) => minorLines.includes(n)).sort((x, y) => x - y);
  if (promo.length) return { ok: false, code: 'CAST_MINOR_CONTENT', field: `script.${promo[0]}`, message: `아이가 말하는 줄에는 사라고 권하거나 할인 · 행사 · 기간을 말할 수 없어요(줄 ${promo.join(' · ')}).` };
  const scene = [...new Set<number>(a.scene)].sort((x, y) => x - y);
  if (scene.length) return { ok: false, code: 'CAST_MINOR_CONTENT', field: `cuts.${scene[0]}`, message: `아이가 나오는 영상에는 연애 · 몸이 닿는 장면 · 술을 넣을 수 없어요(컷 ${scene.join(' · ')}).` };
  return { ok: true };
}
/** 아이가 말하는 줄 번호(1부터 · 판정 자료 · cfMinorVerdict 가 같은 값을 씀) */
export const cfMinorLines = (plan: Pick<CfPlan, 'script'>, models: ReadonlyArray<Pick<CfModel, 'minor'>>): number[] =>
  plan.script.flatMap((s, k) => (models[(s.by ?? 1) - 1]?.minor ? [k + 1] : []));

// ── 화면 판정(C-5 · 출연 · 그림 AI 한 번은 video-cf-tools.ts judgeCastFramesAI) ────────────

export const CF_FRAME_CAST_HITS: Record<string, string> = {
  product_floating: '상품이 손 밖', extra_limbs: '손 셋', contact: '몸이 닿음', text: '화면 글자', logo: '로고', phone: '휴대폰', mirror: '거울',
};
export const cfFrameCastSystem = (people: number, photos: number): string => `앞의 그림 ${people}장은 사람 기준 시트다(1번부터 사람 번호 순서 · 한 장 = 한 사람).${photos ? ` 그다음 ${photos}장은 상품 사진이다(1번부터 상품 번호 순서).` : ''} 그 뒤 그림은 15초 세로 광고 영상에서 0.5초마다 뽑은 장이다(1번 = 0.0초 · 2번 = 0.5초 …).
장마다 빠짐없이 모두 적는다.
- who: 그 장에 보이는 사람마다 기준 시트 번호(시트의 누구와도 다른 사람 = 0) · 사람이 없으면 []
- items: 그 장에 보이는 상품 사진마다 {"p": 상품 번호, "on": 그 상품을 입거나 든 사람의 시트 번호 · 받침 위나 바닥에 놓임 = 0} · 없으면 []
- hits: 아래 항목 중 걸린 것 · 없으면 []
  - product_floating: 드는 상품이 손에도 받침에도 없이 떠 있다
  - extra_limbs: 한 사람에게 손이 셋 이상 보인다
  - contact: 사람끼리 몸이 닿아 있다(어깨동무 · 안기 · 손잡기 포함)
  - text: 화면에 읽을 수 있는 글자 · 자막이 있다
  - logo: 로고가 있다
  - phone: 휴대폰이 보인다
  - mirror: 거울이 보인다${photos ? '\n상품 사진의 상품에 붙은 로고 · 글자 · 라벨 · 자수는 고객 자기 것이므로 text · logo 로 적지 않는다. 상품이 아닌 곳에 있는 글자 · 로고만 적는다.' : ''}
JSON 하나만 낸다: {"frames": [{"i": 장 번호, "who": [번호], "items": [{"p": 번호, "on": 번호}], "hits": ["항목"]}]}`;

/** 장 하나가 실제 장면 바뀜 ± 0.25초 안인가(컷에 기대는 판정에서 빼는 장) */
export const CF_EDGE_SEC = 0.25;

/**
 * 출연 화면 판정(C-5 · §3-8 · 답 = jsonOf 로 읽은 값) — 답 꼴 틀림 · 빠진 장 = 탈락 ·
 * 컷과 상관없는 판정 = 모든 장(상품 떠 있음 · 손 셋 · 글자 · 로고 · 휴대폰 · 거울 = 탈락 · 몸 닿음 = 미성년 있으면 탈락 · 어른만 = 표시만) ·
 * 컷에 기대는 판정 = 실제 장면 바뀜 시각으로 나눈 컷 구간(경계 ± 0.25초 장 제외 · 장면 바뀜 수 ≠ 계획 − 1 = C-4 가 이미 탈락 = 건너뜀):
 *   볼 장 0장인 컷 = 탈락 · 장의 사람 ≠ 그 컷 계획 사람 = 탈락 · 짝 주인과 다른 사람이 가진 상품 = 탈락 · 그 컷 내내 안 보인 상품 = 탈락.
 */
export function judgeCfCastFrames(parsed: unknown, ctx: { frameCount: number; stepSec?: number; plan: Pick<CfPlan, 'cuts'>; cast: CfCast; sceneTimes: readonly number[]; durationSec: number }): CfCheck {
  const step = ctx.stepSec ?? 0.5;
  const N = ctx.cast.people.length;
  const P = ctx.cast.products.length;
  const j = parsed as any;
  if (!j || !Array.isArray(j.frames)) return { gate: 'C-5', ok: false, notes: ['화면 판정 답을 읽지 못함'] };
  const int = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
  const byI = new Map<number, { who: number[]; items: Array<{ p: number; on: number }>; hits: string[] }>();
  let malformed = false;
  for (const f of j.frames) {
    const okShape = f && int(f.i, 1, ctx.frameCount) && !byI.has(f.i)
      && Array.isArray(f.who) && f.who.every((w: unknown) => int(w, 0, N))
      && Array.isArray(f.items) && f.items.every((it: any) => it && int(it.p, 1, P) && int(it.on, 0, N))
      && Array.isArray(f.hits) && f.hits.every((h: unknown) => typeof h === 'string' && Object.hasOwn(CF_FRAME_CAST_HITS, h));
    if (!okShape) { malformed = true; continue; }
    byI.set(f.i, { who: f.who, items: f.items, hits: f.hits });
  }
  if (malformed || byI.size !== ctx.frameCount) return { gate: 'C-5', ok: false, notes: ['화면 판정 답 꼴이 맞지 않음'] };
  const hasMinor = cfCastHasMinor(ctx.cast);
  const bad: string[] = [];
  const warn: string[] = [];
  const at: number[] = [];
  const tOf = (i: number) => Math.round((i - 1) * step * 10) / 10;
  for (let i = 1; i <= ctx.frameCount; i++) {
    const f = byI.get(i)!;
    const t = tOf(i);
    const hard = f.hits.filter((h) => h !== 'contact' || hasMinor).map((h) => CF_FRAME_CAST_HITS[h]);
    if (hard.length) { bad.push(`${t.toFixed(1)}초 ${hard.join(' · ')}`); at.push(t); }
    if (!hasMinor && f.hits.includes('contact')) warn.push(`${t.toFixed(1)}초 몸이 닿음(표시)`);
  }
  const planned = ctx.plan.cuts.length;
  if (ctx.sceneTimes.length === planned - 1) {
    const seen = ctx.plan.cuts.map(() => ({ frames: 0, items: new Set<number>() }));
    for (let i = 1; i <= ctx.frameCount; i++) {
      const t = tOf(i);
      if (t >= ctx.durationSec || ctx.sceneTimes.some((s) => Math.abs(s - t) <= CF_EDGE_SEC)) continue;
      const k = ctx.sceneTimes.filter((s) => s <= t).length;
      if (k >= planned) continue;
      const f = byI.get(i)!;
      seen[k].frames++;
      const want = [...(ctx.plan.cuts[k].who ?? [])].sort((a, b) => a - b);
      const got = [...f.who].sort((a, b) => a - b);
      if (got.includes(0) || new Set(got).size !== got.length || !sameArr(got, want)) { bad.push(`${t.toFixed(1)}초 사람이 맞지 않음`); at.push(t); }
      for (const it of f.items) {
        seen[k].items.add(it.p);
        if (it.on !== (ctx.cast.products[it.p - 1].owner ?? 0)) { bad.push(`${t.toFixed(1)}초 상품 짝이 바뀜`); at.push(t); }
      }
    }
    seen.forEach((s, k) => {
      if (!s.frames) { bad.push(`컷 ${k + 1} 을 확인하지 못함`); return; }
      const cut = ctx.plan.cuts[k];
      const who = cut.who ?? [];
      // ★ Codex 구현 1R #3 — 허리 아래 종류(하의 · 신발)는 전신 컷에서만 보여야 함(허리 위 · 가슴 위 컷 = 안 셈 · 마지막 단체 전신 컷 = 다 셈 · 읽기 답 없음 = 셈)
      const shows = (p: CfCastProduct) => cut.shot === 'full' || !(p.read && CF_PHOTO_KINDS[p.read.kind]?.low);
      const missing = ctx.cast.products.flatMap((p, pi) => ((k === planned - 1 || (p.owner !== null && who.includes(p.owner) && shows(p))) && !s.items.has(pi + 1) ? [pi + 1] : []));
      if (missing.length) bad.push(`컷 ${k + 1} 상품 ${missing.join(' · ')} 이 보이지 않음`);
    });
  }
  return { gate: 'C-5', ok: bad.length === 0, notes: [...bad, ...warn], at };
}

// ── 견적 form 조각(화면 · Team 이 같은 표를 읽음) ─────────────────────────

export const cfCastForm = () => ({
  limits: CF_CAST_LIMITS,
  calls: Object.fromEntries(Object.entries(CF_CAST_CALLS).map(([k, c]) => [k, { ko: c.ko, adult: c.adult, couple: c.couple, sex: c.sex }])),
  callOrder: Object.fromEntries(CF_MODELS.filter((m) => !m.hidden).map((m) => [m.id, { family: cfCallOrder(m, true), adults: cfCallOrder(m, false) }])),
  kinds: Object.fromEntries(Object.entries(CF_PHOTO_KINDS).map(([k, v]) => [k, { ko: v.ko, wear: v.wear }])),
  spotLabel: '출연 짝대로',
});
