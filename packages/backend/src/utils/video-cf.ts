/**
 * ★ 2026-12-07 CT 숏츠 CF 규칙(설계서 = C:\Users\ceo\projects\team-hanjullo\docs\design.md §26-8 · 한빛 영상 Agent 의 생산 = 한줄로AI 엔진)
 *
 * 이 파일 = CF 를 짜고 판정하는 규칙의 유일한 자리(순수 함수 + 글 AI 두 번).
 *   - CF 의뢰 꼴(A-1) readCfBrief · 대본 · 컷 꼴 readCfPlan
 *   - 대본 판정 checkCfScript(⑥ · 음절 · 숫자 · 로마자 · 기호 · 위험 낱말 · 수량 묶음 cfQuantities · 26-4 E-5 세 함수) · 컷 판정 checkCfCuts(⑦)
 *   - 읽는 소리 cfReading(숫자 · 로마자 · 기호 → 한글) · 발음 꼴 cfSpoken(연음 · ㅎ 약화 · ㅐ/ㅔ) = 수량 대조 · 대사 관문이 같은 표 하나를 쓴다
 *   - 대본 · 컷 짜기 planCf(A-2) · 프롬프트 쓰기 writeCfPrompt(B-2) → 조립 buildCfPrompt(B-3 · 대본 줄은 plan 글자 그대로) → cfLineCheck
 *   - 출고 관문 판정(C) = 파일 꼴 checkCfFile · 대사 judgeCfSpeech · 컷 judgeCfCuts · 화면 judgeCfFrames · 탈락 문장 cfFailMessage
 * 영상 일(DB · 일꾼 · 돈) = utils/video-cf-jobs.ts · 바깥 도구(엔진 · ffmpeg · 받아쓰기) = utils/video-cf-tools.ts.
 */
import crypto from 'crypto';
import { callAIWithFallback } from '../services/ai';
import { findInventedBenefits, findNewNumbers, claimsInventedEfficacy, EFFICACY_PROMPT_RULES } from './copy-benefit-detector';
import { hasBenefitPattern } from './image-studio';
import { composeVoicePrompt } from './brand-voice-prompt';
import { resolveCopyIntent } from './copy-content-type';
import { recipeOf, cfRecipeOutfit, cfRecipePins, type CfRecipe } from './video-cf-recipes';
// ★ C195 진행자 모델 표 = CT 하나(엔진 글 · 시트 · 대명사 · 공개 카드)
import { CF_DEFAULT_MODEL, CF_MODEL_BANDS, cfModelCards, cfModelOf, cfPronouns, findCfModel, pickableCfModel, type CfModel, type CfPronouns } from './video-cf-models';
// ★ C197 출연(여러 모델 × 여러 제품) 규칙 = CT 하나(video-cf-cast.ts · 순수 · 이 파일 값을 import 하지 않음)
import {
  CF_CAST_CALLS, CF_CAST_SPOT, CF_MINOR_JUDGE_SYSTEM, CF_OUTFIT_JUDGE_SYSTEM, CF_OUTFIT_WHY, CF_PHOTO_KINDS, assembleCastPlan, castFrame, cfCastForm, cfCastKey, cfCastModels, cfMinorLines,
  cfMinorVerdict, cfOutfitScope, cfOutfitVerdict, cfPromoLine, cfWornKind, checkCfCastScript, isPhotoKind, readCfCast,
  type CfCast, type CfCastProduct, type CfMinorVerdict, type CfOutfitVerdict, type CfPhotoKind,
} from './video-cf-cast';
import { getSeasonContext } from './season-context';   // ★ C210 옷 = 계절 CT
// ★ C214 상품 CF(사람 없음) 규칙 = CT 하나(video-cf-product.ts · 순수 · 이 파일은 타입만 가져감)
import {
  CF_PRODUCT_CUTS, CF_PRODUCT_MOVE_SYSTEM, CF_PRODUCT_PROMPT_SYSTEM, buildCfProductPrompt, CF_MOVERS, cfMoverOf, cfMoversFor, cfProductForm, cfProductPartsIssue, cfProductPlan, cfProductPlanSystem, checkCfProductPlan, readCfSound, type CfMover, type CfProductPromptParts,
} from './video-cf-product';
import type { AudioVoice } from './audio-engine';

// ── 꼴 상수 ─────────────────────────────────────────────────────────────

/** 한빛 업종(D-5 = 26-1 ⑩ 넷 + 피부과) */
export const CF_INDUSTRIES = { beauty: '뷰티', fashion: '의류', food: '요식업', commerce: '커머스', clinic: '피부과' } as const;
export type CfIndustry = keyof typeof CF_INDUSTRIES;
export const CF_SECONDS = 15;
/** 대본 세 줄 합 음절 상한(실측 통과본 = 써마지 56 · 결온 v3 54) */
export const CF_MAX_SYLLABLES = 56;
/** 마지막 컷 계획 길이 하한(초) */
export const CF_LAST_CUT_MIN = 2.0;
/**
 * 발음 위험 낱말(1205 · 1206 실측 = 엔진이 다른 소리로 말한 낱말 · 새 실측마다 한 줄)
 * 브랜드 · 제품 이름에 들면 바꿀 수 없으니 잠그지 않고 귀 확인 표시만(⑥)
 */
export const CF_RISKY_WORDS: readonly string[] = ['앰버', '라떼', '타월', '격자', '도톰한', '소매는', '손끝에'];
export const CF_SHOTS = { close: 'TIGHT CLOSE-UP', chest: 'MEDIUM CLOSE-UP', waist: 'WAIST-UP', full: 'FULL SHOT' } as const;
export const CF_POVS = { selfie: 'SELFIE', static: 'STATIC' } as const;
/** worn = 진행자가 입은 상품(C182 · 영상 전체의 성질 = 모든 컷이 worn 이어야 함 · cfProductMode) */
export const CF_PRODUCT_SPOTS = ['left', 'right', 'counter', 'worn', 'none'] as const;
export type CfShot = keyof typeof CF_SHOTS;
export type CfPov = keyof typeof CF_POVS;
export type CfProductSpot = (typeof CF_PRODUCT_SPOTS)[number];

/** ★ C214 그림 속 네모(0 ~ 1 · 왼 · 위 · 오른 · 아래) */
export type CfMarkBox = [number, number, number, number];
/** ★ C214 상품에 붙은 로고(읽기 = video-cf-mark.ts) — on = 사진 속 상품 · box = 상품만 자른 그림 속 로고 · side = 화면 기준 · front = 위에 덮인 자락 · sharp = 사진에 또렷하게 찍힘 · given = 고객이 로고 사진을 따로 줌 · wear = 입는 상품 */
export interface CfMark { on: CfMarkBox; box: CfMarkBox; side: 'left' | 'right' | 'center'; front: 'left' | 'right' | null; sharp: boolean; given?: true; wear?: true; /** 겉면에 표시가 둘 이상(가슴 + 소매 · 신발 한 켤레) = 개수 · 자리를 못 박지 않음 */ many?: true }
/** ★ C214 깔린 음악 하나(file = 일 폴더 안 이름 · song = 노래(자막 없음)) */
export interface CfTrack { file: string; song: boolean; title: string; /** 처음 음악의 고른 값(되돌리면 의뢰의 음악 칸도 함께 돌아감) */ pick?: CfSound['music'] }
/** ★ C214 영상 소리(voice · music = 고른 것 · now · first · changedAt = 서버만 · now = 지금 깔린 음악 · first = 처음 음악) */
export interface CfSound { voice: AudioVoice | null; music: 'auto' | 'none' | { audioJobId: string; take: number }; now?: CfTrack | null; first?: CfTrack | null; changedAt?: string }

export interface CfBrief {
  brand: string;
  industry: CfIndustry;
  product: { name: string; use: string };
  /** 혜택 · 기간 = 사람(마케터 · 고객)만 채우는 칸 */
  event: { what: string; benefit: string; period: string };
  message: string;
  tone: string;
  place: string;
  /** C182 영상 스튜디오 예시(레시피 id · video-cf-recipes.ts) · 없음 = 직접 쓰기 · Team 다리 */
  recipeId?: string;
  /** ★ C195 진행자 모델(video-cf-models.ts id) · 없음 = 기본 모델(Ms.한줄 · 지금 일 · 옛 화면 · 옛 Team 그대로) */
  model?: string;
  /** ★ C197 출연(사람 2명 이상 또는 제품 2개 이상일 때만 · 있으면 model 칸 없음 · products[].read = 서버만 붙임) */
  cast?: CfCast;
  /** ★ C197 접수한 사진 수(서버만 · 저장 brief · 되살리기 근거 · 엔진 글 · 판정은 읽지 않음) */
  photoCount?: number;
  /** ★ C214 product = 상품만 나오는 CF(사람 칸 없음 · sound 필수) · 없음 = 사람이 나오는 CF */
  format?: 'product';
  /** ★ C224 상품 CF 연출 = 재료가 움직임 · 없음 = 차분한 연출(옛 화면 · 저장된 일) */
  look?: 'move';
  /** ★ C214 상품 CF = 고른 나레이션 · 음악 / 사람 CF = 음악을 넣은 뒤에만(서버만) */
  sound?: CfSound;
  /** ★ C214 상품 사진마다 읽은 로고(서버만 · 사진 순서 · 없음 = null) */
  marks?: Array<CfMark | null>;
}
export interface CfCut {
  t0: number; t1: number; shot: CfShot; pov: CfPov;
  /** ★ C197 cast = 출연 짝대로(castKey 대본만) */
  action: string; left: string; right: string; product: CfProductSpot | typeof CF_CAST_SPOT;
  /** 이 컷이 말하는 대본 줄 번호(1 ~ 3 · 출연 4명 = 4) · 말 없음 = null */
  speaks: number | null;
  /** ★ C197 나오는 사람 번호(출연 대본만 · 서버 틀) */
  who?: number[];
}
export interface CfPlan {
  /** ★ C214 product = 상품 CF 대본(컷 틀 = CF_PRODUCT_CUTS) */
  format?: 'product';
  /** ★ C224 움직이는 재료(cfMoverOf 로만 읽음 · 엔진 글 · 화면 판정은 이 칸 하나만 봄 · 없음 = 차분한 연출) */
  mover?: CfMover;
  concept: string;
  /** ★ C197 by = 말하는 사람 번호(출연 대본만 · 서버 틀) */
  script: Array<{ line: string; cut: number; by?: number }>;
  cuts: CfCut[];
  outfit: string;
  place: string;
  /** [숫자가 아니에요] = 그 줄의 그 낱말에서 나온 엇갈림 수량만 통과(마케터 판단 · plan 원문에 남음) */
  notNumbers: Array<{ line: number; word: string }>;
  /** ★ C195 이 대본 · 컷을 짠 모델(planCf 가 기본 아닌 모델일 때만 넣음 · 없음 = 기본) · 의뢰 모델과 다르면 잠금(cfFlagsOf PLAN_MODEL) */
  model?: string;
  /** ★ C197 이 대본을 짠 출연 · 짝 지문(출연 대본만) · 의뢰 출연과 다르면 잠금(cfFlagsOf CAST_CHANGED · 양방향) */
  castKey?: string;
  /** ★ C210 사람마다 옷(출연 대본만 · 사람 순서) · on = 그 옷을 정할 때 그 사람이 입는 상품의 종류(없음 = null · 서버 값) · 없음 = 고정 의상(Team · 옛 대본) */
  outfits?: Array<{ on: CfPhotoKind | null; text: string }>;
}
export interface CfFlag {
  /** 칸 = brief.* · script.N · cuts.N · plan · ★ C210 outfits.N · outfits · photos */
  field: string;
  code: string;
  message: string;
  /** 잠금 = [시안 만들기] 막힘 · 아님 = 표시만(브랜드 이름 귀 확인) */
  lock: boolean;
  /** 엇갈림 수량 = 그 자리 [숫자가 아니에요] 한 번 */
  notNumber?: { line: number; word: string };
}

/** 칸 길이(서버 표 하나 · 화면은 /api/video-cf/quote 의 form 으로 같은 값을 받는다) */
export const BRIEF_LIMITS = { brand: 20, productName: 30, productUse: 80, what: 60, benefit: 30, period: 30, message: 80, tone: 40, place: 60 } as const;
export const PLAN_LIMITS = { concept: 80, line: 40, action: 60, hand: 30, outfit: 60, place: 80 } as const;
/** 칸 꼴 표 하나(화면 견적 /api/video-cf/quote · 다리 견적 produceQuote 가 같이 냄 = 한줄로AI 화면 · Team 일 서랍이 같은 표를 읽음) */
export const cfFormOf = () => ({
  industries: CF_INDUSTRIES, briefLimits: BRIEF_LIMITS, planLimits: PLAN_LIMITS,
  cut: { shots: Object.keys(CF_SHOTS), povs: Object.keys(CF_POVS), products: CF_PRODUCT_SPOTS },
  // ★ C195 모델 카드(공개 칸만 · 자산 해시가 맞는 모델만) · 띠 이름
  models: cfModelCards(), modelBands: CF_MODEL_BANDS,
  // ★ C197 출연 한도 · 부르는 말 표 · 기본 차례 · 사진 종류 · cast 자리 이름표(cut.products 는 다섯 값 그대로)
  cast: cfCastForm(),
});

type Read<T> = { ok: true; value: T } | { ok: false; field: string; message: string };
const text = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** CF 의뢰 꼴(A-1) — 칸마다 길이 · 업종 키 · 필수(브랜드 · 업종 · 제품 이름 · 말할 것) */
export function readCfBrief(raw: unknown): Read<CfBrief> {
  const b = (raw && typeof raw === 'object' ? raw : {}) as any;
  // ★ C214 상품 CF = 업종 칸을 묻지 않음(안 오면 커머스 · 이 갈래의 글 · 판정은 업종을 읽지 않음)
  const product = b.format === 'product';
  if (!product && b.format !== undefined && b.format !== null) return { ok: false, field: 'format', message: '만들 영상을 다시 골라 주세요.' };
  const brief: CfBrief = {
    brand: text(b.brand),
    industry: product && !b.industry ? 'commerce' : b.industry,
    product: { name: text(b.product?.name), use: text(b.product?.use) },
    event: { what: text(b.event?.what), benefit: text(b.event?.benefit), period: text(b.event?.period) },
    message: text(b.message),
    tone: text(b.tone),
    place: text(b.place),
  };
  // ★ C195 업종 = 문자열 키만(hasOwnProperty 는 배열 ["clinic"] 을 키 글로 바꿔 통과시킨다 · Codex 설계 4R #1)
  if (typeof brief.industry !== 'string' || !Object.prototype.hasOwnProperty.call(CF_INDUSTRIES, brief.industry)) return { ok: false, field: 'industry', message: '업종을 골라 주세요.' };
  const caps: Array<[string, string, number, boolean]> = [
    ['brand', brief.brand, BRIEF_LIMITS.brand, true],
    ['product.name', brief.product.name, BRIEF_LIMITS.productName, true],
    ['product.use', brief.product.use, BRIEF_LIMITS.productUse, false],
    ['event.what', brief.event.what, BRIEF_LIMITS.what, false],
    ['event.benefit', brief.event.benefit, BRIEF_LIMITS.benefit, false],
    ['event.period', brief.event.period, BRIEF_LIMITS.period, false],
    ['message', brief.message, BRIEF_LIMITS.message, true],
    ['tone', brief.tone, BRIEF_LIMITS.tone, false],
    ['place', brief.place, BRIEF_LIMITS.place, false],
  ];
  for (const [field, v, max, required] of caps) {
    if (required && !v) return { ok: false, field, message: '꼭 채울 칸이에요.' };
    if (Array.from(v).length > max) return { ok: false, field, message: `${max}자까지 써 주세요.` };
  }
  if (product) {
    if (b.model || b.cast || b.recipeId) return { ok: false, field: 'format', message: '상품만 나오는 영상에는 모델을 넣을 수 없어요.' };
    const sound = readCfSound(b.sound);
    return sound ? { ok: true, value: { ...brief, format: 'product', sound, ...(b.look === 'move' ? { look: 'move' as const } : {}) } } : { ok: false, field: 'sound', message: '나레이션과 음악을 골라 주세요.' };
  }
  if (b.recipeId !== undefined && b.recipeId !== null && b.recipeId !== '') {
    if (!recipeOf(b.recipeId)) return { ok: false, field: 'recipeId', message: '예시를 다시 골라 주세요.' };
    brief.recipeId = String(b.recipeId);
  }
  // ★ C195 진행자 모델 · 값 없음 = 칸 없음(기본) · 미성년 × 피부과 장면(의뢰 업종 또는 예시 업종) = 거절(판정 자리 = 여기 한 곳)
  if (b.model !== undefined && b.model !== null && b.model !== '') {
    const m = pickableCfModel(b.model);   // ★ C196 숨긴 모델 = 새 의뢰 거절(이미 접수한 시안의 완성 = 저장 의뢰 그대로)
    if (!m) return { ok: false, field: 'model', message: '모델을 다시 골라 주세요.' };
    if (m.minor && (brief.industry === 'clinic' || recipeOf(brief.recipeId)?.industry === 'clinic')) return { ok: false, field: 'model', message: '피부과 영상에는 10대 · 어린이 모델을 쓸 수 없어요.' };
    brief.model = m.id;
  }
  // ★ C197 출연 · 판정 = readCfCast 한 곳 · 출연이면 model 칸 없음 · 여러 명 예시 ⇔ 출연
  const recipe = recipeOf(brief.recipeId);
  if (b.cast !== undefined && b.cast !== null) {
    if (brief.model) return { ok: false, field: 'model', message: '출연 영상은 모델 칸 없이 사람마다 골라 주세요.' };
    const c = readCfCast(b.cast, { industry: brief.industry, recipeIndustry: recipe?.industry ?? null, hasPromo: !!(brief.event.benefit || brief.event.period) });
    if (!c.ok) return c;
    if (recipe && !recipe.cast) return { ok: false, field: 'recipeId', message: '한 사람 예시예요. 사람을 한 명만 골라 주세요.' };
    brief.cast = c.value;
  } else if (recipe?.cast) {
    return { ok: false, field: 'recipeId', message: `사람을 ${recipe.cast.min}명 이상 골라 주세요.` };
  }
  return { ok: true, value: brief };
}

const num2 = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/** 「숫자가 아니에요」 칸(사람 CF · 상품 CF 공통) */
function notNumbersOf(v: unknown): CfPlan['notNumbers'] {
  const out: CfPlan['notNumbers'] = [];
  for (const n of Array.isArray(v) ? v.slice(0, 10) : []) {
    const line = Number(n?.line);
    const word = text(n?.word);
    if (Number.isInteger(line) && line >= 1 && word && word.length <= 20) out.push({ line, word });
  }
  return out;
}
/** ★ C214 상품 CF 대본 꼴 — 읽는 칸 = 콘셉트 · 자리 · 네 줄 · 네 장면 · 숫자 아님 · 나머지(컷 시각 · 크기 · 손 · 의상)는 서버 틀 */
function readProductPlan(p: any): Read<CfPlan> {
  const concept = text(p.concept);
  const place = text(p.place);
  if (Array.from(concept).length > PLAN_LIMITS.concept) return { ok: false, field: 'concept', message: '한 줄로 줄여 주세요.' };
  if (!place || Array.from(place).length > PLAN_LIMITS.place) return { ok: false, field: 'place', message: `장소는 ${PLAN_LIMITS.place}자까지 채워 주세요.` };
  const n = CF_PRODUCT_CUTS.length;
  if (!Array.isArray(p.script) || p.script.length !== n) return { ok: false, field: 'script', message: '나레이션 줄을 읽지 못했어요.' };
  if (!Array.isArray(p.cuts) || p.cuts.length !== n) return { ok: false, field: 'cuts', message: '장면을 읽지 못했어요.' };
  const lines = p.script.map((s: any) => text(s?.line));
  const actions = p.cuts.map((c: any) => text(c?.action));
  for (let i = 0; i < n; i++) {
    if (!lines[i] || Array.from(lines[i]).length > PLAN_LIMITS.line) return { ok: false, field: `script.${i + 1}`, message: `나레이션은 ${PLAN_LIMITS.line}자까지예요.` };
    if (!actions[i] || Array.from(actions[i]).length > PLAN_LIMITS.action) return { ok: false, field: `cuts.${i + 1}`, message: `장면은 ${PLAN_LIMITS.action}자까지 채워 주세요.` };
  }
  return { ok: true, value: cfProductPlan({ concept, place, lines, actions, notNumbers: notNumbersOf(p.notNumbers), mover: cfMoverOf({ look: p.mover ? 'move' : undefined }, p.mover) }) };
}

/** 대본 · 컷 꼴 — 칸 이름 · 값 꼴만(규칙 판정 = checkCfScript · checkCfCuts) */
export function readCfPlan(raw: unknown): Read<CfPlan> {
  const p = (raw && typeof raw === 'object' ? raw : {}) as any;
  if (p.format === 'product') return readProductPlan(p);
  // ★ C197 출연 대본 = castKey(16자) · 있으면 컷 제품 자리 = cast 만 · 컷 who · 줄 by 필수 · 없으면 cast 자리 = 꼴 밖(한 명 출력 그대로)
  const castKey = typeof p.castKey === 'string' && /^[0-9a-f]{16}$/.test(p.castKey) ? p.castKey : null;
  const person = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 4;
  const concept = text(p.concept);
  if (Array.from(concept).length > PLAN_LIMITS.concept) return { ok: false, field: 'concept', message: '한 줄로 줄여 주세요.' };
  if (!Array.isArray(p.script) || !p.script.length || p.script.length > 5) return { ok: false, field: 'script', message: '대사 줄을 읽지 못했어요.' };
  const script: CfPlan['script'] = [];
  for (const [i, s] of p.script.entries()) {
    const line = text(s?.line);
    const cut = Number(s?.cut);
    if (!line || Array.from(line).length > PLAN_LIMITS.line) return { ok: false, field: `script.${i + 1}`, message: `대사는 ${PLAN_LIMITS.line}자까지예요.` };
    if (!Number.isInteger(cut) || cut < 1) return { ok: false, field: `script.${i + 1}`, message: '말하는 컷 번호를 읽지 못했어요.' };
    if (castKey && !person(s?.by)) return { ok: false, field: `script.${i + 1}`, message: '말하는 사람을 읽지 못했어요.' };
    script.push({ line, cut, ...(castKey ? { by: s.by } : {}) });
  }
  if (!Array.isArray(p.cuts) || !p.cuts.length || p.cuts.length > 6) return { ok: false, field: 'cuts', message: '컷을 읽지 못했어요.' };
  const cuts: CfCut[] = [];
  for (const [i, c] of p.cuts.entries()) {
    const f = `cuts.${i + 1}`;
    const t0 = num2(c?.t0);
    const t1 = num2(c?.t1);
    if (t0 === null || t1 === null) return { ok: false, field: f, message: '컷 시각을 읽지 못했어요.' };
    if (!Object.prototype.hasOwnProperty.call(CF_SHOTS, c?.shot)) return { ok: false, field: f, message: '크기(가까이 · 가슴 위 · 허리 위 · 전신)를 골라 주세요.' };
    if (!Object.prototype.hasOwnProperty.call(CF_POVS, c?.pov)) return { ok: false, field: f, message: '시점(셀카 · 고정)을 골라 주세요.' };
    if (castKey ? c?.product !== CF_CAST_SPOT : !(CF_PRODUCT_SPOTS as readonly string[]).includes(c?.product)) return { ok: false, field: f, message: '제품 자리를 골라 주세요.' };
    const who = castKey && Array.isArray(c?.who) && c.who.length && c.who.every(person) && new Set(c.who).size === c.who.length ? [...c.who] as number[] : null;
    if (castKey && !who) return { ok: false, field: f, message: '나오는 사람을 읽지 못했어요.' };
    const action = text(c?.action);
    const left = text(c?.left);
    const right = text(c?.right);
    if (!action || Array.from(action).length > PLAN_LIMITS.action) return { ok: false, field: f, message: `동작은 ${PLAN_LIMITS.action}자까지 채워 주세요.` };
    if (Array.from(left).length > PLAN_LIMITS.hand || Array.from(right).length > PLAN_LIMITS.hand) return { ok: false, field: f, message: `손마다 ${PLAN_LIMITS.hand}자까지예요.` };
    const speaks = c?.speaks === null || c?.speaks === undefined || c?.speaks === '' ? null : Number(c.speaks);
    if (speaks !== null && (!Number.isInteger(speaks) || speaks < 1)) return { ok: false, field: f, message: '말하는 줄 번호를 읽지 못했어요.' };
    cuts.push({ t0, t1, shot: c.shot, pov: c.pov, action, left, right, product: c.product, speaks, ...(who ? { who } : {}) });
  }
  const outfit = text(p.outfit);
  const place = text(p.place);
  if (!outfit || Array.from(outfit).length > PLAN_LIMITS.outfit) return { ok: false, field: 'outfit', message: `의상은 ${PLAN_LIMITS.outfit}자까지 채워 주세요.` };
  if (!place || Array.from(place).length > PLAN_LIMITS.place) return { ok: false, field: 'place', message: `장소는 ${PLAN_LIMITS.place}자까지 채워 주세요.` };
  const notNumbers = notNumbersOf(p.notNumbers);
  // ★ C210 사람마다 옷 = 출연 대본만(castKey 없음 = 버림) · 빈 글은 통과(cfOutfitFlags 가 그 칸 이름과 함께 막음)
  let outfits: CfPlan['outfits'];
  if (castKey && p.outfits !== undefined) {
    if (!Array.isArray(p.outfits) || !p.outfits.length || p.outfits.length > 4) return { ok: false, field: 'outfits', message: '입을 옷을 읽지 못했어요.' };
    outfits = [];
    for (const [i, o] of p.outfits.entries()) {
      const t = text(o?.text);
      if (o?.on !== null && !isPhotoKind(o?.on)) return { ok: false, field: `outfits.${i + 1}`, message: '입을 옷을 읽지 못했어요.' };
      if (Array.from(t).length > PLAN_LIMITS.outfit) return { ok: false, field: `outfits.${i + 1}`, message: `옷은 ${PLAN_LIMITS.outfit}자까지예요.` };
      outfits.push({ on: o.on, text: t });
    }
  }
  // ★ C195 짠 모델 = 표에 있는 id 만 그대로(없음 · 모르는 값 = 칸 없음 = 기본)
  const model = findCfModel(p.model);
  return { ok: true, value: { concept, script, cuts, outfit, place, notNumbers, ...(model ? { model: model.id } : {}), ...(castKey ? { castKey } : {}), ...(outfits ? { outfits } : {}) } };
}

// ── 읽는 소리 · 발음 꼴 · 수량(⑥ · C-3 이 같이 쓴다) ─────────────────────────

const SINO_DIGITS = ['영', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
const LETTER_NAMES: Record<string, string> = {
  A: '에이', B: '비', C: '씨', D: '디', E: '이', F: '에프', G: '지', H: '에이치', I: '아이', J: '제이', K: '케이', L: '엘', M: '엠',
  N: '엔', O: '오', P: '피', Q: '큐', R: '알', S: '에스', T: '티', U: '유', V: '브이', W: '더블유', X: '엑스', Y: '와이', Z: '제트',
};
const SYMBOL_NAMES: Record<string, string> = { '%': '퍼센트', '+': '플러스', '&': '앤', '~': ' ' };

/** 정수 → 한자어 읽기(일만 = 만 · 일십 = 십 · 0 = 영 · 억 아래만) */
export function readSinoInt(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 1e8) return String(n);
  if (n === 0) return '영';
  const four = (x: number): string => {
    let out = '';
    for (const [unit, name] of [[1000, '천'], [100, '백'], [10, '십']] as const) {
      const d = Math.floor(x / unit) % 10;
      if (d) out += (d === 1 ? '' : SINO_DIGITS[d]) + name;
    }
    return out + (x % 10 ? SINO_DIGITS[x % 10] : '');
  };
  const man = Math.floor(n / 10000);
  const rest = n % 10000;
  return (man ? (man === 1 ? '' : four(man)) + '만' : '') + (rest ? four(rest) : '');
}

/** 읽는 소리 = 숫자 · 로마자 · 기호를 읽는 대로 한글로(띄어쓰기 · 문장 부호는 그대로) — 받아쓰기의 「12월 · 20% · FLX」가 대본의 「십이월 · 이십 퍼센트 · 에프엘엑스」와 같은 꼴 */
export function cfReading(src: string): string {
  return String(src ?? '')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\d+(?:\.\d+)?/g, (m) => {
      const [i, d] = m.split('.');
      return readSinoInt(Number(i)) + (d ? '점' + Array.from(d).map((c) => SINO_DIGITS[Number(c)]).join('') : '');
    })
    .replace(/[A-Za-z]/g, (c) => LETTER_NAMES[c.toUpperCase()] ?? c)
    .replace(/[%+&~]/g, (c) => SYMBOL_NAMES[c] ?? c);
}

const HANGUL_RE = /[가-힣]/;
const L_IEUNG = 11;
const L_HIEUH = 18;
/** 받침 → 다음 첫소리(홑받침) · 겹받침 = [남는 받침, 넘어가는 첫소리] */
const T_TO_L: Record<number, number> = { 1: 0, 2: 1, 4: 2, 7: 3, 8: 5, 16: 6, 17: 7, 19: 9, 20: 10, 22: 12, 23: 14, 24: 15, 25: 16, 26: 17 };
const T_SPLIT: Record<number, [number, number]> = { 3: [1, 9], 5: [4, 12], 9: [8, 0], 10: [8, 6], 11: [8, 7], 12: [8, 9], 13: [8, 16], 14: [8, 17], 18: [17, 9] };

/**
 * 발음 꼴 = 읽는 소리에서 한글 음절만 남기고 표준 발음 둘(연음 · ㅎ 약화)과 서울말 ㅐ/ㅔ 합침을 얹는다 — 음절 수는 그대로(자리 대조가 낱말로 돌아간다).
 * 결온 = 결혼 [겨론] · 써마지 = 썸아지 · 앰버 = 엠버 · 좋아 = 조아.
 */
export function cfSpoken(src: string): string[] {
  const syl = Array.from(cfReading(src)).filter((c) => HANGUL_RE.test(c)).map((c) => {
    const code = c.charCodeAt(0) - 0xac00;
    return { l: Math.floor(code / 588), v: Math.floor((code % 588) / 28), t: code % 28 };
  });
  for (let i = 0; i + 1 < syl.length; i++) {
    const a = syl[i];
    const b = syl[i + 1];
    if (b.l === L_HIEUH && [4, 8, 16, 21].includes(a.t)) b.l = L_IEUNG;   // ㅎ 약화(ㄴ · ㄹ · ㅁ · ㅇ 뒤)
    if (b.l !== L_IEUNG || a.t === 0 || a.t === 21) continue;
    if (a.t === 27) { a.t = 0; continue; }                               // ㅎ 받침 + 모음 = 탈락
    if (a.t === 6 || a.t === 15) { b.l = a.t === 6 ? 2 : 5; a.t = 0; continue; }   // ㄶ · ㅀ = ㅎ 탈락 + 연음
    if (T_SPLIT[a.t]) { const [keep, move] = T_SPLIT[a.t]; a.t = keep; b.l = move; continue; }
    if (T_TO_L[a.t] !== undefined) { b.l = T_TO_L[a.t]; a.t = 0; }
  }
  const MERGE_V: Record<number, number> = { 1: 5, 3: 7, 10: 15, 11: 15 };   // ㅐ→ㅔ · ㅒ→ㅖ · ㅙ · ㅚ → ㅞ
  return syl.map((s) => String.fromCharCode(0xac00 + s.l * 588 + (MERGE_V[s.v] ?? s.v) * 28 + s.t));
}

/** 수량 단위(긴 것 먼저 · 프로 = 퍼센트) · 끝 경계가 필요한 단위 = 일반 낱말의 첫 글자가 되는 것 */
const CF_UNITS: ReadonlyArray<{ s: string; unit: string; edge: boolean }> = [
  { s: '퍼센트', unit: '퍼센트', edge: false }, { s: '개월', unit: '개월', edge: false }, { s: '주년', unit: '주년', edge: false },
  { s: '프로', unit: '퍼센트', edge: true }, { s: '원', unit: '원', edge: true }, { s: '월', unit: '월', edge: true }, { s: '일', unit: '일', edge: true },
  { s: '주', unit: '주', edge: true }, { s: '년', unit: '년', edge: true }, { s: '시', unit: '시', edge: true }, { s: '분', unit: '분', edge: true }, { s: '회', unit: '회', edge: true },
];
/** 단위 뒤 경계 표지(조사 · 어미 · 수량 표지 · 긴 것 먼저) · 간 = 일 · 주 · 개월 · 년 뒤만 */
const CF_UNIT_TAILS = ['이에요', '입니다', '예요', '까지', '부터', '동안', '마다', '씩', '쯤', '만', '에', '의', '은', '는', '이', '가', '을', '를', '도', '로', '째'];
const SHORT_UNITS = new Set(['일', '시', '분', '월', '원', '주', '년', '회']);
const NUMERAL_CHARS = new Set([...SINO_DIGITS, '십', '백', '천', '만']);

/** 한자어 수 읽기 → 값(꼴이 틀리면 null · 숫자 글자 둘 연달아 · 같은 자리 둘) */
function sinoValue(s: string): number | null {
  let total = 0;
  let section = 0;
  let digit: number | null = null;
  let lastMult = Infinity;
  for (const c of s) {
    const d = SINO_DIGITS.indexOf(c);
    if (d >= 0) {
      if (digit !== null) return null;
      digit = d;
      continue;
    }
    if (c === '만') {
      if (total) return null;
      total = (section + (digit ?? 0) || 1) * 10000;
      section = 0; digit = null; lastMult = Infinity;
      continue;
    }
    const mult = c === '십' ? 10 : c === '백' ? 100 : 1000;
    if (mult >= lastMult) return null;
    section += (digit ?? 1) * mult;
    digit = null; lastMult = mult;
  }
  return total + section + (digit ?? 0);
}

const isEdge = (rest: string, unit: string): boolean => {
  if (!rest || /^[\s,.!?·'"]/.test(rest)) return true;
  if (rest.startsWith('간') && ['일', '주', '개월', '년'].includes(unit)) return true;
  return CF_UNIT_TAILS.some((t) => rest.startsWith(t));
};

export interface CfQuantity { value: number; unit: string; reading: string; at: number; ambiguous: boolean }

/** joined = 뒤에 말이 붙어도 값으로 읽음(「오만원즉시할인」 · 「삼십프로세일」 · 음원 글만 · C214 §14-3) — 십 · 백 · 천 · 만이 든 금액과 「수 + 프로」 · 값이 아닌 말(원피스 · 프로그램)만 뺀다 */
const NOT_PERCENT_RE = /^(젝트|그램|모션|필|세스|듀서|야구|포즈|페셔널)/;
const isJoined = (numeral: string, unit: string, rest: string): boolean => (unit === '원' ? /[십백천만]/.test(numeral) && !rest.startsWith('피스') : unit === '프로' && !NOT_PERCENT_RE.test(rest));
/**
 * 수량 (값, 단위) 쌍 — 낱말 시작(글 처음 · 띄어쓰기 · 문장 부호 뒤)의 한자어 수 읽기(가장 긴 것부터 줄여 가며) → 띄어쓰기 0 ~ 1 → 단위 → 단위 끝 경계.
 * 엇갈림 = 수 읽기가 한 음절 이 · 일 · 오 + 짧은 단위(지시어 「이」 · 외래어 「오일」과 같은 소리).
 */
export function cfQuantities(reading: string, joined = false): CfQuantity[] {
  const s = String(reading ?? '');
  const out: CfQuantity[] = [];
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && !/[\s,.!?·'"]/.test(s[i - 1]) && !(joined && s[i - 1] === '/')) continue;
    let j = i;
    // 만 뒤는 띄어 써도 한 수(「삼만 오천 원」 · C214 §14-3)
    while (j < s.length && (NUMERAL_CHARS.has(s[j]) || (s[j] === ' ' && s[j - 1] === '만' && NUMERAL_CHARS.has(s[j + 1])))) j++;
    for (let end = j; end > i; end--) {
      const numeral = s.slice(i, end);
      const value = sinoValue(numeral.replace(/ /g, ''));
      if (value === null) continue;
      let k = end;
      if (s[k] === ' ') k++;
      const u = CF_UNITS.find((x) => s.startsWith(x.s, k));
      if (!u) continue;
      const rest = s.slice(k + u.s.length);
      if (u.edge && !isEdge(rest, u.unit) && !(joined && isJoined(numeral, u.s, rest))) continue;
      out.push({ value, unit: u.unit, reading: s.slice(i, k + u.s.length), at: i, ambiguous: ['이', '일', '오'].includes(numeral) && SHORT_UNITS.has(u.unit) });
      i = k + u.s.length - 1;   // 읽은 자리 뒤부터(「오천 원」을 또 세지 않게)
      break;
    }
  }
  return out;
}

/**
 * 말로 쓴 수량 → 숫자로 쓴 글(cfReading 의 거꾸로 · C214 §14-3 · 음원 글만) — 「삼만 오천 원」 = 35000원 · 「삼십 퍼센트」 · 「삼십 프로」 · 「30프로」 = 30% · 「원 플러스 원」 = 1+1
 *   혜택 판정(copy-benefit-detector)이 숫자를 읽으므로 글과 근거를 둘 다 이걸로 옮겨서 잰다. 0은 「영 원」 · 「영 퍼센트」만(붙여 쓴 「영원」은 낱말)
 *   「N 프로」 = 언제나 % — 휴대폰 이름만 「모델」로 가림(글은 근거에 같은 이름이 있을 때만 · 근거를 옮길 때는 ground 를 비움)
 */
const PHONES: Record<string, string> = { iphone: '아이폰', buds: '버즈', galaxybook: '갤럭시북', xiaomi: '샤오미', redminote: '홍미노트', pixel: '픽셀' };
const PHONE_NAME_RE = /갤럭시\s*북|홍미\s*노트|iphone|buds|galaxy\s*book|xiaomi|redmi\s*note|pixel/gi;
/** 「프로」가 나온 세대 번호의 범위 — 이 밖의 「N프로」는 할인율(「아이폰 30프로 할인」). ponytail: 새 세대가 20을 넘으면 윗값만 올린다 */
const PHONE_GEN: Record<string, [number, number]> = { 아이폰: [11, 19], 버즈: [2, 9], 갤럭시북: [2, 9], 샤오미: [10, 19], 홍미노트: [8, 19], 픽셀: [6, 19] };
/** 모델과 모델을 잇는 말 · 휴대폰 이름 뒤에 이어질 수 있는 것(같은 줄) = 번호 · 구분 · 잇는 말 · 모델 말 */
const PHONE_JOIN = '와|과|랑|하고|및|또는|혹은|그리고|나|부터|[&~+]';   // 「이랑」의 「이」는 아래 한글 수가 받음(두 갈래로 읽히면 되풀이 글에서 멈춤)
const PHONE_LIST = `(?:[\\d \\t·/,]|${PHONE_JOIN}|프로|맥스|플러스|미니|에어|모델|pro|max|plus|mini|air|[일이삼사오육칠팔구십])*`;
const PHONE_JOIN_RE = new RegExp(`(?:${PHONE_JOIN})\\s*$`);
const PHONE_HEAD_RE = new RegExp(`(${Object.keys(PHONE_GEN).join('|')})(${PHONE_LIST})$`, 'i');
const SPOKEN_PCT_RE = new RegExp(`(\\d)\\s*(?:퍼센트|프로(?!${NOT_PERCENT_RE.source.slice(1)}))`, 'g');
export function cfWritten(src: string, ground?: string): string {
  const s = String(src ?? '').normalize('NFKC').replace(/(원|투)\s*플러스\s*원/g, (_m, a: string) => `${a === '투' ? 2 : 1}+1`);
  const flat = ground?.replace(/[^\S\n]+/g, '');   // 줄은 남김(상품 칸과 꼭 넣을 말 칸을 이어 읽지 않게)
  let out = '';
  let at = 0;
  for (const q of cfQuantities(s, true)) {
    if (q.ambiguous || (!q.value && q.unit !== '퍼센트' && !(q.unit === '원' && q.reading.includes(' ')))) continue;
    out += `${s.slice(at, q.at)}${q.value}${q.reading.endsWith('프로') ? '프로' : q.unit}`;
    at = q.at + q.reading.length;
  }
  return (out + s.slice(at))
    .replace(PHONE_NAME_RE, (n) => { const k = n.replace(/\s+/g, '').toLowerCase(); return PHONES[k] ?? k; })
    .replace(/(\d+)\s*(프로|pro(?=max|[^a-z]|$))/gi, (m, no: string, pro: string, i: number, all: string) => {
      const head = PHONE_HEAD_RE.exec(all.slice(0, i));
      if (!head) return m;
      const [, name, before] = head;
      const [from, to] = PHONE_GEN[name];
      if (Number(no) < from || Number(no) > to) return m;
      // 글 = 근거에서 모델로 읽힌 번호일 때만(「16/17모델」의 16 · 17) · 「10대 한정」의 10은 아님
      if (flat !== undefined) return new RegExp(`${name}${PHONE_LIST}(?<!\\d)${no}(?!\\d)(?=${PHONE_LIST}모델)`, 'i').test(flat) ? `${no}모델` : m;
      // 근거 = 이름 바로 뒤 · 영문 Pro · 붙여 쓴 「/」 나 잇는 말로 이음 · 앞 번호와 이어지는 세대(한 세대 앞 ~ 두 세대 뒤) = 이름. 아니면 할인율(「아이폰 17 · 15프로 할인」)
      const last = before.match(/\d+|(?<!\d)[일이삼사오육칠팔구십]+/g)?.pop() ?? '';
      const step = Number(no) - (/^\d/.test(last) ? Number(last) : sinoValue(last) ?? NaN);
      return !before.trim() || pro !== '프로' || /\S\/$/.test(before) || PHONE_JOIN_RE.test(before) || (/[·,/]\s*$/.test(before) && step >= -1 && step <= 2) ? `${no}모델` : m;
    })
    .replace(SPOKEN_PCT_RE, '$1%');
}

const pairKey = (q: { value: number; unit: string }) => `${q.value}|${q.unit}`;

// ── 대본 · 컷 판정(⑥ · ⑦ · 서버가 진실) ──────────────────────────────────

const syllableCount = (s: string): number => Array.from(s).filter((c) => HANGUL_RE.test(c)).length;
/** 줄마다 음절 수(화면 표시 · 판정과 같은 셈) */
export const cfLineSyllables = (plan: CfPlan): number[] => plan.script.map((s) => syllableCount(s.line));
const flatName = (s: string) => cfReading(s).replace(/[\s,.!?·]/g, '');
/** 한 손에 일 둘(결온 v1 공중 부양의 뿌리) */
const TWO_JOBS = /(그리고|하면서|하며|한\s?뒤|한\s?다음|고\s?나서|동시에)/;

/** 근거 = 의뢰의 사람 칸 전부(글 · 읽는 소리 둘 다 · 숫자 꼴이 달라도 같은 근거) */
export function cfGround(brief: CfBrief): string {
  const g = [brief.brand, brief.product.name, brief.product.use, brief.event.what, brief.event.benefit, brief.event.period, brief.message, brief.tone, brief.place].filter(Boolean).join('\n');
  return `${g}\n${cfReading(g)}`;
}

/**
 * 대본 판정(⑥) — 세 줄 · 줄마다 말하는 컷 하나 · 합 56음절 · 숫자 · 로마자 · 기호 0 · 위험 낱말 · 수량 묶음(대본 쌍 ⊆ 혜택 · 기간 사람 값 쌍) ·
 * 지어낸 혜택 · 새 숫자 · 근거 없는 효능(26-4 E-5 같은 세 함수 · 대상 = 대본 · 컷 동작 · 의상 · 장소 · 콘셉트).
 */
const LINE_WORD: Record<number, string> = { 3: '세', 4: '네' };
/** ★ C197 lines = 그 대본의 줄 수(한 명 · 출연 1 ~ 3명 = 3 · 출연 4명 = 4 · 기본 = 지금 3) */
export function checkCfScript(plan: CfPlan, brief: CfBrief, lines = 3): CfFlag[] {
  const flags: CfFlag[] = [];
  if (plan.script.length !== lines) flags.push({ field: 'script', code: 'SCRIPT_LINES', message: `대사는 ${LINE_WORD[lines] ?? lines} 줄이어야 해요.`, lock: true });
  const total = plan.script.reduce((n, s) => n + syllableCount(s.line), 0);
  if (total > CF_MAX_SYLLABLES) flags.push({ field: 'script', code: 'SCRIPT_LONG', message: `대사가 ${total}음절이에요. ${CF_MAX_SYLLABLES}음절까지 줄여 주세요.`, lock: true });
  const names = [brief.brand, brief.product.name].filter(Boolean).map(flatName);
  const human = new Set(cfQuantities(cfReading(`${brief.event.benefit} ${brief.event.period}`)).map(pairKey));
  plan.script.forEach((s, i) => {
    const field = `script.${i + 1}`;
    const cut = plan.cuts[s.cut - 1];
    if (!cut || cut.speaks !== i + 1) flags.push({ field, code: 'SCRIPT_CUT', message: '이 줄을 말하는 컷이 맞지 않아요.', lock: true });
    const bad = Array.from(new Set(Array.from(s.line).filter((c) => !HANGUL_RE.test(c) && !/[\s,.!?]/.test(c))));
    if (bad.length) flags.push({ field, code: 'SCRIPT_CHARS', message: `숫자 · 영문 · 기호는 읽는 소리대로 한글로 써 주세요(${bad.join(' ')}).`, lock: true });
    const flat = s.line.replace(/[\s,.!?]/g, '');
    for (const w of CF_RISKY_WORDS) {
      if (!flat.includes(w)) continue;
      const inName = names.some((n) => n.includes(w) && flat.includes(n));
      flags.push(inName
        ? { field, code: 'NAME_EAR', message: `「${w}」는 엔진이 잘못 읽은 적 있는 소리예요. 귀로 확인해 주세요.`, lock: false }
        : { field, code: 'RISKY_WORD', message: `「${w}」는 엔진이 다른 소리로 읽은 낱말이에요. 뜻이 같은 다른 말로 바꿔 주세요.`, lock: true });
    }
    const words = s.line.split(/[\s,.!?]+/).filter(Boolean);
    for (const q of cfQuantities(s.line)) {
      if (human.has(pairKey(q))) continue;
      if (q.ambiguous) {
        const word = words.find((w) => s.line.indexOf(w) <= q.at && q.at < s.line.indexOf(w) + w.length) ?? q.reading;
        if (plan.notNumbers.some((n) => n.line === i + 1 && n.word === word)) continue;
        flags.push({ field, code: 'NUMBER_LIKE', message: `「${word}」는 숫자로 들려요. 숫자가 아니면 [숫자가 아니에요]를 눌러 주세요.`, lock: true, notNumber: { line: i + 1, word } });
      } else {
        flags.push({ field, code: 'NEW_QUANTITY', message: `「${q.reading}」는 혜택 · 기간 칸에 없는 값이에요.`, lock: true });
      }
    }
  });
  const ground = cfGround(brief);
  const targets: Array<[string, string]> = [
    ['script', plan.script.map((s) => s.line).join('\n')],
    ['cuts', plan.cuts.map((c) => c.action).join('\n')],
    ['plan', [plan.concept, plan.outfit, plan.place].join('\n')],
    ...(plan.outfits ?? []).map((o, i): [string, string] => [`outfits.${i + 1}`, o.text]),   // ★ C210
  ];
  for (const [field, t] of targets) {
    const invented = findInventedBenefits(t, ground);
    if (invented.length) flags.push({ field, code: 'INVENTED_BENEFIT', message: `근거에 없는 혜택이 있어요(${invented.slice(0, 3).join(' · ')}).`, lock: true });
    const nums = findNewNumbers(t, ground);
    if (nums.length) flags.push({ field, code: 'NEW_NUMBER', message: `근거에 없는 숫자가 있어요(${nums.slice(0, 3).join(' · ')}).`, lock: true });
    if (claimsInventedEfficacy(t, ground)) flags.push({ field, code: 'EFFICACY', message: '근거에 없는 효능 표현이 있어요.', lock: true });
  }
  return flags;
}

/**
 * 컷 판정(⑦) — 4 ~ 5컷 · 0 에서 15.0 까지 빈틈 없이 · 말하는 컷 수 = 대본 줄 수 · 마지막 컷 = 말 없음 · 2.0초 이상 ·
 * 손 하나에 일 하나 · 제품 자리 넷 중 하나(제품 사진 없음 = 모두 none).
 */
export function checkCfCuts(plan: CfPlan, hasProduct: boolean): CfFlag[] {
  const flags: CfFlag[] = [];
  const cuts = plan.cuts;
  if (cuts.length < 4 || cuts.length > 5) flags.push({ field: 'cuts', code: 'CUT_COUNT', message: '컷은 넷이나 다섯이어야 해요.', lock: true });
  let at = 0;
  cuts.forEach((c, i) => {
    const field = `cuts.${i + 1}`;
    if (Math.abs(c.t0 - at) > 0.001 || c.t1 <= c.t0) flags.push({ field, code: 'CUT_TIME', message: '컷 시각이 앞 컷과 이어지지 않아요.', lock: true });
    at = c.t1;
    if (!c.left || !c.right) flags.push({ field, code: 'CUT_HANDS', message: '두 손의 할 일을 하나씩 적어 주세요.', lock: true });
    else if (TWO_JOBS.test(c.left) || TWO_JOBS.test(c.right)) flags.push({ field, code: 'CUT_TWO_JOBS', message: '손 하나에 일이 둘이에요. 한 가지씩만 적어 주세요.', lock: true });
    // ★ C197 cast 자리 = 사진 유무와 무관(출연 대본의 제품 판정 = CAST_FRAME · 사진 0장 출연도 통과)
    if (!hasProduct && c.product !== 'none' && c.product !== CF_CAST_SPOT) flags.push({ field, code: 'CUT_PRODUCT', message: '제품 사진이 없으면 제품 자리는 「없음」이에요.', lock: true });
    if (c.product === 'left' && !c.left) flags.push({ field, code: 'CUT_PRODUCT', message: '제품을 든 손의 할 일이 비었어요.', lock: true });
    if (c.product === 'right' && !c.right) flags.push({ field, code: 'CUT_PRODUCT', message: '제품을 든 손의 할 일이 비었어요.', lock: true });
  });
  if (cuts.length && Math.abs(at - CF_SECONDS) > 0.001) flags.push({ field: 'cuts', code: 'CUT_TOTAL', message: `컷 시각 합이 ${CF_SECONDS}초여야 해요.`, lock: true });
  const speaking = cuts.filter((c) => c.speaks !== null);
  if (speaking.length !== plan.script.length || new Set(speaking.map((c) => c.speaks)).size !== speaking.length) flags.push({ field: 'cuts', code: 'CUT_SPEAKS', message: '말하는 컷 수가 대사 줄 수와 달라요.', lock: true });
  const last = cuts[cuts.length - 1];
  if (last && last.speaks !== null) flags.push({ field: `cuts.${cuts.length}`, code: 'CUT_LAST_SPEAKS', message: '마지막 컷은 말 없이 끝나야 해요.', lock: true });
  if (last && last.t1 - last.t0 < CF_LAST_CUT_MIN - 0.001) flags.push({ field: `cuts.${cuts.length}`, code: 'CUT_LAST_SHORT', message: `마지막 컷은 ${CF_LAST_CUT_MIN}초 이상으로 잡아 주세요.`, lock: true });
  if (cfProductMode(plan) === 'mixed') flags.push({ field: 'cuts', code: 'CUT_PRODUCT_MIX', message: '입은 상품은 모든 컷에서 입고 있어야 해요. 다른 제품 자리와 섞을 수 없어요.', lock: true });
  return flags;
}

/**
 * 제품 모양 하나(C182 §3-4) — 받침 필수 · 손 문장 · 입은 옷 문장 · 화면 판정 한 줄이 모두 이 값만 읽는다.
 * 입음 = 영상 전체의 성질: 모든 컷 worn = worn · worn 과 다른 자리가 섞임 = mixed(잠금) · worn 없음 = 손 · 받침 컷 있으면 held · 전부 none = none.
 */
export type CfProductMode = 'worn' | 'held' | 'none' | 'mixed';
export function cfProductMode(plan: Pick<CfPlan, 'cuts'>): CfProductMode {
  const worn = plan.cuts.filter((c) => c.product === 'worn').length;
  if (worn) return worn === plan.cuts.length ? 'worn' : 'mixed';
  return plan.cuts.some((c) => c.product !== 'none') ? 'held' : 'none';
}

export const cfLocked = (flags: readonly CfFlag[]): boolean => flags.some((f) => f.lock);

/**
 * 대본 · 컷 판정 하나(⑥ ⑦) — 짜기 · 다시 판정(A-3) · 접수(B-1)가 같이 부른다.
 * ★ C195 대본은 짠 모델에 묶임 = plan 모델 ≠ 의뢰 모델 = 잠금(옛 모델 옷 · 동작이 새 모델 영상으로 가지 않게 · 설계 §3-2b)
 */
export const cfFlagsOf = (plan: CfPlan, brief: CfBrief, hasProduct: boolean): CfFlag[] => (plan.format !== brief.format
  ? [{ field: 'plan', code: 'PLAN_FORMAT', message: '만들 영상을 바꿨어요. 대본을 다시 짜 주세요.', lock: true }]   // ★ C214 상품 CF ↔ 사람 CF
  : brief.format === 'product' ? productFlags(plan, brief, hasProduct) : [
  ...checkCfScript(plan, brief, brief.cast ? castFrame(cfCastModels(brief.cast)).lines.length : 3), ...checkCfCuts(plan, hasProduct),
  ...(cfModelOf(plan.model).id !== cfModelOf(brief.model).id ? [{ field: 'plan', code: 'PLAN_MODEL', message: '모델을 바꿨어요. 대본 · 컷을 다시 짜 주세요.', lock: true }] : []),
  // ★ C197 출연 판정(출연일 때만) · CAST_CHANGED = 양방향(출연 ↔ 한 명 · 출연 바꿈 · 한 명 대본 + 한 명 의뢰 = 서지 않음)
  ...(brief.cast ? checkCfCastScript(plan, brief, cfLineSyllables(plan)) : []),
  ...(!!brief.cast !== !!plan.castKey || (brief.cast && plan.castKey !== cfCastKey(brief.cast)) ? [{ field: 'plan', code: 'CAST_CHANGED', message: '출연 · 짝을 바꿨어요. 대본을 다시 짜 주세요.', lock: true }] : []),
]);
/** ★ C214 상품 CF 판정 = 대사 판정 그대로(네 줄) + 장면 · 줄마다 길이 + 상품 사진 필수(컷 틀은 readCfPlan 이 서버 값으로 채움) */
const productFlags = (plan: CfPlan, brief: CfBrief, hasProduct: boolean): CfFlag[] => [
  ...checkCfScript(plan, brief, CF_PRODUCT_CUTS.length), ...checkCfProductPlan(plan, cfLineSyllables(plan)),
  ...(hasProduct ? [] : [{ field: 'photos', code: 'PRODUCT_PHOTO', message: '상품 사진을 넣어 주세요.', lock: true }]),
];

/** 시안 입력 판정(B-1 · 서버가 진실) — 꼴 밖 = CF_PLAN_INVALID(칸 · 까닭) · 잠그는 flag = CF_PLAN_LOCKED · 화면 · Team 다리 공통 */
export function judgeCfDraft(rawBrief: unknown, rawPlan: unknown, hasProduct: boolean): { ok: true; brief: CfBrief; plan: CfPlan } | { ok: false; code: 'CF_PLAN_INVALID' | 'CF_PLAN_LOCKED'; message: string } {
  const b = readCfBrief(rawBrief);
  if (!b.ok) return { ok: false, code: 'CF_PLAN_INVALID', message: `${b.field} · ${b.message}` };
  const p = readCfPlan(rawPlan);
  if (!p.ok) return { ok: false, code: 'CF_PLAN_INVALID', message: `${p.field} · ${p.message}` };
  // 레시피 계약(C182 §3-4) = 입는 상품 예시는 사진 없이 받지 않음(화면 · Team 다리 · 직접 호출 공통 · 유료 접수 판정 한 곳)
  if (!hasProduct && recipeOf(b.value.recipeId)?.needsPhoto) return { ok: false, code: 'CF_PLAN_INVALID', message: '상품 사진 · 입는 상품 예시는 상품 사진이 있어야 만들 수 있어요.' };
  const locked = cfFlagsOf(p.value, b.value, hasProduct).find((f) => f.lock);
  if (locked) return { ok: false, code: 'CF_PLAN_LOCKED', message: `${locked.field} · ${locked.message}` };
  const { mover: sent, ...plan } = p.value;
  const mover = b.value.format === 'product' ? cfMoverOf(b.value, sent) : undefined;   // ★ C224 연출 = 의뢰가 정함(의뢰에 없는데 온 재료 = 버림 · 빠짐 = 빛)
  return { ok: true, brief: b.value, plan: { ...plan, ...(mover ? { mover } : {}) } };
}

// ── 대본 · 컷 짜기(A-2 · 글 AI 한 번 · 0크레딧) ─────────────────────────────

/** 대사 규칙(직접 쓰기 · 레시피 두 시스템 글이 같은 상수를 쓴다 · 글 두 벌 0) */
/** ★ C197 줄 수 낱말(기본 = 세 · 출연 4명 = 네 · 기본 글 = 지금 글자 그대로) */
const cfPlanLineRules = (w = '세') => `[대사] ${w} 줄 · 한 줄에 한 메시지 · 말하는 컷 하나에 한 줄 · ${w} 줄 합 56음절 이하. 숫자 · 영문 · 기호(% + ~ 등)는 쓰지 않고 읽는 소리대로 한글로 쓴다(12월 = 십이월 · 20% = 이십 퍼센트 · FLX = 에프엘엑스). 혜택 · 기간은 자료의 혜택 · 기간 칸에 있는 값만 그 뜻 그대로 쓰고, 칸이 비었으면 행사 말을 넣지 않는다. 브랜드 · 제품 이름은 자료 글자 그대로(읽는 소리) 쓴다. 최고 · 유일 · 전후 비교 · 경험담 · 성과 약속을 쓰지 않는다. 큰따옴표를 쓰지 않는다. 엔진이 잘못 읽는 낱말(앰버 · 라떼 · 타월 · 격자 · 도톰한 · 소매는 · 손끝에)은 뜻이 같은 다른 말로 쓴다.`;
const CF_PLAN_LINE_RULES = cfPlanLineRules();
const CF_PLAN_ONE_JOB = '손 하나는 한 컷에 한 가지 일만 한다(「그리고 · 하면서 · 한 뒤」 금지). 셀카 컷에서는 한 손이 화면 밖에서 카메라를 든다.';
const CF_PLAN_SCREEN = '화면에 글자 · 자막 · 로고 · 간판 · 휴대폰 · 거울을 두지 않는다. 사람은 진행자 하나뿐이다.';
const CF_PLAN_EFFICACY = `[효능]\n${EFFICACY_PROMPT_RULES}`;

/** 엔진이 소유하는 CF 규칙(0 ③ ~ ⑦) — 한빛 · 화면은 이 규칙을 따로 갖지 않는다 · ★ C195 진행자 = 고른 모델(m.planPerson · 기본 = 지금 글자) */
export const cfPlanSystem = (m: Pick<CfModel, 'planPerson'> = CF_DEFAULT_MODEL): string => `너는 한줄로AI 의 15초 세로 숏츠 CF 대본 · 컷 기획 엔진이다. 진행자는 늘 ${m.planPerson} 한 사람이다.
[꼴] JSON 하나만 낸다. {"concept": 한 줄, "script": [{"line": 대사, "cut": 그 줄을 말하는 컷 번호}] 세 줄, "cuts": [{"t0": 시작 초, "t1": 끝 초, "shot": "close" | "chest" | "waist", "pov": "selfie" | "static", "action": 동작 60자, "left": 왼손 할 일 30자, "right": 오른손 할 일 30자, "product": "left" | "right" | "counter" | "none", "speaks": 그 컷이 말하는 대사 줄 번호 또는 null}] 네다섯 개, "outfit": 의상 60자, "place": 장소 80자}
[15초] 컷은 0 초에서 시작해 15 초에서 끝나고 빈틈 없이 이어진다. 첫 컷 = 진행자가 제품을 들고 브랜드와 제품 이름을 말한다(제품 사진이 없으면 브랜드와 서비스 이름). 둘째 = 쓰는 법이나 설명. 셋째 = 행사(자료의 혜택 · 기간 칸 값만) 또는 마무리 말. 마지막 컷 = 2.2초 안팎 · 말 없이 미소와 제품(제품이 없으면 미소).
${CF_PLAN_LINE_RULES}
[손 · 제품] ${CF_PLAN_ONE_JOB} 제품은 늘 손에 있거나 받침 위에 서 있다(product = 그 컷에서 제품이 있는 자리 · 손에서 놓는 컷 = counter). 제품 사진이 없으면 product 는 모두 "none".
[화면] ${CF_PLAN_SCREEN} 장소 = 밝은 실내 자연광 · 업종에 맞는 자리. 의상 = 장소 · 업종에 맞게(피부과 = 일상복 · 의료인 옷 금지). 음악 · 효과음 없음.
[시점] 셀카 컷과 고정 컷을 섞는다.
${CF_PLAN_EFFICACY}`;
export const CF_PLAN_SYSTEM = cfPlanSystem();

/**
 * 레시피 시스템 글(C182 §3-3 · 입력 계약) — 컷 틀 · 옷 · 장소는 정해져 있고 AI 는 대사 세 줄과 컷마다 동작 · 두 손만 쓴다.
 * 「첫 컷 = 제품을 들고」는 넣지 않는다(제품 자리는 틀이 정함) · ★ C195 진행자 = 고른 모델.
 */
export const cfPlanRecipeSystem = (m: Pick<CfModel, 'planPerson'> = CF_DEFAULT_MODEL): string => `너는 한줄로AI 의 15초 세로 숏츠 CF 대본 · 동작 작성 엔진이다. 진행자는 늘 ${m.planPerson} 한 사람이다. 컷 틀(시각 · 크기 · 시점 · 제품 자리 · 말하는 줄 번호) · 의상 · 장소 · 콘셉트는 자료의 「틀」에 정해져 있다. 틀은 바꾸지 않고 빈칸만 채운다.
[꼴] JSON 하나만 낸다. {"script": [대사 세 줄(글만 · 첫째 · 둘째 · 셋째 순서)], "cuts": [{"action": 동작 60자, "left": 왼손 할 일 30자, "right": 오른손 할 일 30자}] 틀의 컷 수 그대로 · 틀의 순서 그대로}
[줄 순서] 첫째 줄 = 브랜드와 제품 이름(제품 사진이 없으면 브랜드와 서비스 이름). 둘째 = 쓰는 법이나 설명. 셋째 = 행사(자료의 혜택 · 기간 칸 값만) 또는 마무리 말. 줄 k 는 틀에서 speaks = k 인 컷이 말한다. speaks 가 null 인 컷은 말 없이 표정과 동작만.
${CF_PLAN_LINE_RULES}
[손 · 제품] ${CF_PLAN_ONE_JOB} 동작은 그 컷의 제품 자리를 따른다: left = 왼손에 제품 · right = 오른손에 제품 · counter = 제품이 받침 위에 서 있고 손은 제품 곁에 · worn = 진행자가 제품(옷)을 입고 있고 손에 들지 않는다 · none = 제품이 보이지 않는다. 동작에 의상 · 장소를 새로 정하지 않는다.
[화면] ${CF_PLAN_SCREEN}
${CF_PLAN_EFFICACY}`;
export const CF_PLAN_RECIPE_SYSTEM = cfPlanRecipeSystem();

/**
 * ★ C197 출연 대본 시스템 글(§3-5) — 틀(시각 · 크기 · 나오는 사람 · 말하는 사람 · 줄 · 의상)은 서버 · AI = 대사 N 줄 · 컷마다 동작 · 두 손 · 콘셉트 · 장소(예시면 콘셉트 · 장소도 틀).
 * 사람은 표의 부르는 말로만 · 행사 말 = 자료의 행사줄에만 · 후기형 금지 · 미성년이 있으면 연애 · 몸 닿기 · 술 0(R2③).
 * ★ C210 dress = 사람마다 옷도 AI 가 정함(의상 = 틀이라는 문장을 빼고 [옷] 규칙 · palette · outfits 칸) · 기본 = 지금 글자 그대로.
 */
const CF_PLAN_DRESS_RULES = `[옷] 먼저 palette 에 모두가 함께 쓸 색 분위기를 정하고, 그 안에서 사람마다 서로 다른 옷을 outfits 에 한 줄씩 정한다. 자료의 「옷자료」에 있는 그 사람의 「정할옷」만 빠짐없이 정한다. 입는 상품이 있는 사람은 상품이 주인공이 되도록 나머지를 상품 색에 어울리게 차분하게 입힌다. 그 밖의 사람은 업종 · 상품 · 장소 · 계절 · 나이에 맞는 한 벌을 입힌다. 무늬 없는 단색 위주로 하고, 누구도 영상 속 상품과 같은 종류이면서 같은 색인 옷을 입지 않는다(상품의 색은 「생김새」로 본다). 색 · 재질 · 종류만 적는다. 상표 이름 · 숫자 · 글자나 그림이 있는 옷 · 몸이 드러나는 옷 · 옷이 아닌 물건은 적지 않는다. 의뢰 글이나 상품에 드러난 계절을 먼저 따르고, 없으면 옷자료의 계절을 따른다. 옷자료의 계절과 영어 이름은 대사에 옮기지 않는다. 피부과는 일상복을 입힌다. 아이는 평소 입는 편한 옷을 입힌다.
`;
export const cfPlanCastSystem = (lines: number, minor: boolean, pinned: boolean, dress = false): string => `너는 한줄로AI 의 15초 세로 숏츠 CF 대본 · 동작 작성 엔진이다. 출연은 자료의 「사람」 표에 있는 사람뿐이고, 사람은 표의 부르는 말로만 부른다(이름 · 다른 호칭 금지). 컷 틀(시각 · 크기 · 나오는 사람 · 말하는 줄 · 말하는 사람)${dress ? (pinned ? ' · 콘셉트 · 장소는' : '은') : ` · 의상${pinned ? ' · 콘셉트 · 장소' : ''}은`} 자료의 「틀」에 정해져 있다. 틀은 바꾸지 않고 빈칸만 채운다.
[꼴] JSON 하나만 낸다. {${pinned ? '' : '"concept": 한 줄 80자, "place": 장소 80자, '}"script": [대사 ${lines}줄(글만 · 순서대로)], "cuts": [{"action": 동작 60자, "left": 왼손 할 일 30자, "right": 오른손 할 일 30자}] 틀의 컷 수 그대로 · 틀의 순서 그대로${dress ? ', "palette": 함께 쓸 색 한 줄, "outfits": [옷 60자(글만)] 사람 수만큼 · 사람 번호 순서' : ''}}
[줄 순서] 줄 k 는 틀의 그 줄 말하는 사람이 말한다. 첫 줄 = 브랜드와 제품 이름. 그 뒤 = 쓰는 법 · 입은 모습 · 함께 쓰는 즐거움. 행사 말(혜택 · 기간)은 자료의 「행사줄」 번호 줄에만 쓰고, 행사줄이 없으면 행사 말을 넣지 않는다. 써 봤다 · 입어 봤다 · 먹어 봤다 · 후기 같은 경험담을 쓰지 않는다. 말이 없는 컷은 표정과 동작만.
${cfPlanLineRules(LINE_WORD[lines] ?? String(lines))}
[손 · 상품] ${CF_PLAN_ONE_JOB} 입는 상품은 그 주인이 늘 입고 있고 손에 들지 않는다. 드는 상품은 늘 그 주인의 한 손에 있다. 함께 보여 주는 상품은 마지막 컷에 받침 위에 놓여 있다. 사람끼리 몸이 닿지 않고 상품을 주고받지 않는다. 혼자 나오는 컷의 동작은 그 사람과 그 사람의 상품만 말한다. ${dress ? '동작에는 입는 상품 말고 다른 옷을 적지 않는다.' : '동작에 의상을 새로 정하지 않는다.'}
${dress ? CF_PLAN_DRESS_RULES : ''}[화면] 화면에 글자 · 자막 · 로고 · 간판 · 휴대폰 · 거울을 두지 않는다. 사람은 표의 사람뿐이다.${pinned ? '' : ' 장소 = 밝은 실내 자연광 · 업종 · 상품에 맞는 자리.'} 음악 · 효과음 없음.
${minor ? '[아이] 아이가 나오는 영상에는 연애 · 데이트 · 사람끼리 몸이 닿는 것(어깨동무 · 안기 · 손잡기 포함) · 술을 넣지 않는다. 아이가 말하는 줄에는 사라고 권하거나 할인 · 행사 · 기간을 말하지 않는다.\n' : ''}${CF_PLAN_EFFICACY}`;

/** AI 답의 JSON 한 덩이(코드 울타리 · 앞뒤 글 뺌) */
export function jsonOf(textOut: string): any {
  const t = String(textOut ?? '').replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

export type PlanOut = { ok: true; plan: CfPlan; flags: CfFlag[] } | { ok: false; code: 'CF_PLAN_FAILED'; message: string };

/**
 * 레시피 조립(C182 §3-3) — 컷 i = 레시피 틀 i + AI 동작 · 두 손 i · 대사 줄 k 의 컷 = 틀에서 speaks = k + 1 인 컷 ·
 * 제품 자리 = 사진 있으면 틀 값 · 없으면 none · 콘셉트 · 의상 · 장소 = 틀(의상 = 그 모델 갈래 · cfRecipeOutfit). 줄 수 ≠ 3 · 컷 수 ≠ 틀 = null(CF_PLAN_FAILED).
 */
export function assembleRecipePlan(recipe: CfRecipe, raw: any, hasProduct: boolean, m: Pick<CfModel, 'noun'> = CF_DEFAULT_MODEL): unknown | null {
  const frame = recipe.frame.cuts;
  if (!raw || !Array.isArray(raw.script) || raw.script.length !== 3 || !Array.isArray(raw.cuts) || raw.cuts.length !== frame.length) return null;
  return {
    concept: recipe.frame.concept, outfit: cfRecipeOutfit(recipe, m), place: recipe.frame.place, notNumbers: [],
    script: raw.script.map((s: any, k: number) => ({ line: typeof s === 'string' ? s : s?.line, cut: frame.findIndex((c) => c.speaks === k + 1) + 1 })),
    cuts: frame.map((c, i) => ({ ...c, product: hasProduct ? c.product : 'none', action: raw.cuts[i]?.action, left: raw.cuts[i]?.left, right: raw.cuts[i]?.right })),
  };
}

/** 대본 · 컷 짜기(A-2) — 글 AI 한 번(원천 video-cf-plan · 단가표 미등록 = 0크레딧 · 캐시 0) → 꼴 → 판정 · 꼴 밖 = 다시 짜기 0 · 레시피 = 입력 계약(C182 §3-3) */
export async function planCf(brief: CfBrief, opts: { hasProduct: boolean; companyId: string; userId?: string | null; recipe?: CfRecipe | null; dress?: boolean; seen?: CfProductSeen }, call: typeof callAIWithFallback = callAIWithFallback): Promise<PlanOut> {
  if (brief.format === 'product') return planCfProduct(brief, opts, call);   // ★ C214 상품 CF = 틀 · 글 · 판정이 다른 갈래
  if (brief.cast) return planCfCast(brief, opts, call);   // ★ C197 출연 = 틀 · 조립 · 판정이 다른 갈래(한 명 = 아래 그대로)
  const fail: PlanOut = { ok: false, code: 'CF_PLAN_FAILED', message: '대본을 짜지 못했어요. 다시 눌러 주세요.' };
  const recipe = opts.recipe ?? null;
  const m = cfModelOf(brief.model);   // ★ C195 진행자 모델(없음 = 기본)
  const material = {
    업종: CF_INDUSTRIES[brief.industry], 브랜드: brief.brand, 제품: brief.product.name, 쓰는법: brief.product.use || null, 제품사진: opts.hasProduct ? '있음' : '없음',
    행사: brief.event.what || null, 혜택: brief.event.benefit || null, 기간: brief.event.period || null, 말할것: brief.message, 분위기: brief.tone || null, 장소생각: brief.place || null,
    ...(recipe ? {
      틀: {
        콘셉트: recipe.frame.concept, 의상: cfRecipeOutfit(recipe, m), 장소: recipe.frame.place,
        컷: recipe.frame.cuts.map((c) => ({ t0: c.t0, t1: c.t1, shot: c.shot, pov: c.pov, product: opts.hasProduct ? c.product : 'none', speaks: c.speaks })),
      },
    } : {}),
  };
  let out: string;
  try {
    // 회사 목소리 = 목소리 CT 한 곳(R24 · 대사 = 어미 · 호칭 · 맺음만 · CF = 판촉 광고)
    const { system } = await composeVoicePrompt({ companyId: opts.companyId, brandUserId: opts.userId ?? null, producer: 'video-cf-plan', mode: 'write', scope: 'tone', kind: resolveCopyIntent({ isAd: true }).kind, basePrompt: recipe ? cfPlanRecipeSystem(m) : cfPlanSystem(m) });
    out = await call({ system, userMessage: `자료(JSON):\n${JSON.stringify(material)}`, maxTokens: 2000, temperature: 0.5, companyId: opts.companyId, userId: opts.userId ?? undefined, source: 'video-cf-plan', noCache: true });
  } catch {
    return fail;
  }
  const raw = jsonOf(out);
  const shaped = recipe ? assembleRecipePlan(recipe, raw, opts.hasProduct, m) : (raw ? { ...raw, notNumbers: [] } : null);
  // 짠 모델 = 서버가 정함(AI 답의 model 칸은 버림) · 기본 모델 = 칸 없음(지금 plan 글자 그대로)
  const r = readCfPlan(shaped && typeof shaped === 'object' ? { ...(shaped as object), model: m.id === CF_DEFAULT_MODEL.id ? undefined : m.id } : shaped);
  if (!r.ok) return fail;
  return { ok: true, plan: r.value, flags: cfFlagsOf(r.value, brief, opts.hasProduct) };
}

/** ★ C214 대본이 아는 상품(사진 읽기 답의 생김새 · near = 셋째 장면이 로고를 크게 잡음) */
export interface CfProductSeen { kind: CfPhotoKind; look: string; near: boolean }
/** ★ C214 상품 CF 대본 짜기 — 글 AI 한 번(원천 video-cf-plan · 0크레딧) · 틀 = CF_PRODUCT_CUTS · 꼴 밖 = 다시 짜기 0(사람 CF 와 같은 규칙) */
async function planCfProduct(brief: CfBrief, opts: { hasProduct: boolean; companyId: string; userId?: string | null; seen?: CfProductSeen }, call: typeof callAIWithFallback): Promise<PlanOut> {
  const fail: PlanOut = { ok: false, code: 'CF_PLAN_FAILED', message: '대본을 짜지 못했어요. 다시 눌러 주세요.' };
  const move = brief.look === 'move';
  const movers = move ? cfMoversFor(opts.seen) : [];   // ★ C224 고를 수 있는 재료(차분한 연출 = 없음)
  const form = cfProductForm();
  const material = {
    브랜드: brief.brand, 상품: brief.product.name, 생김새: opts.seen?.look ?? null, 쓰는법: brief.product.use || null,
    행사: brief.event.what || null, 혜택: brief.event.benefit || null, 기간: brief.event.period || null, 말할것: brief.message, 분위기: brief.tone || null, 장소생각: brief.place || null,
    셋째장면: opts.seen?.near ? '상품에 붙은 로고를 크게' : '소재나 마감을 가까이',
    틀: CF_PRODUCT_CUTS.map((c, i) => ({ 장면: i + 1, 시작: c.t0, 끝: c.t1, 보이는것: move ? form.move[i] : c.ko, 줄음절: `${c.max}음절까지` })),
  };
  let out: string;
  try {
    const { system } = await composeVoicePrompt({ companyId: opts.companyId, brandUserId: opts.userId ?? null, producer: 'video-cf-plan', mode: 'write', scope: 'tone', kind: resolveCopyIntent({ isAd: true }).kind, basePrompt: cfProductPlanSystem(cfPlanLineRules(LINE_WORD[CF_PRODUCT_CUTS.length]), CF_PLAN_EFFICACY, movers) });
    out = await call({ system, userMessage: `자료(JSON):\n${JSON.stringify(material)}`, maxTokens: 1500, temperature: 0.5, companyId: opts.companyId, userId: opts.userId ?? undefined, source: 'video-cf-plan', noCache: true });
  } catch {
    return fail;
  }
  const raw = jsonOf(out);
  if (!raw || !Array.isArray(raw.script) || !Array.isArray(raw.cuts)) return fail;
  const line = (v: any, k: string) => (typeof v === 'string' ? v : v?.[k]);
  const r = readCfPlan({ format: 'product', concept: raw.concept, place: raw.place, mover: cfMoverOf(brief, raw.mover, movers), script: raw.script.map((s: any) => ({ line: line(s, 'line') })), cuts: raw.cuts.map((c: any) => ({ action: line(c, 'action') })) });
  return r.ok ? { ok: true, plan: r.value, flags: cfFlagsOf(r.value, brief, opts.hasProduct) } : fail;
}

const KO_CALL = (cast: CfCast, by: number) => CF_CAST_CALLS[cast.people[by - 1].call].ko;
/** ★ C210 옷 자료의 상품 한 벌(종류 · 이름 · 생김새 = 사진 읽기 답 · 색은 생김새에 있음) */
const outfitItem = (p: CfCastProduct) => ({ 쓰임: p.kind === 'wear' ? '입는 상품' : '드는 상품', ...(p.read ? { 종류: CF_PHOTO_KINDS[p.read.kind].ko, 이름: p.read.noun, 생김새: p.read.look } : {}) });
/** ★ C210 옷 짜기 · 옷 뜻 판정이 같이 쓰는 자료(사람마다 상품 · 정할옷 + 함께 놓는 상품) */
const outfitMaterial = (cast: CfCast) => ({
  사람: cast.people.map((p, i) => ({ 번호: i + 1, 부르는말: CF_CAST_CALLS[p.call].ko, 상품: cast.products.filter((q) => q.owner === i + 1).map(outfitItem), 정할옷: cfOutfitScope(cfWornKind(cast, i + 1)).scope })),
  함께놓는상품: cast.products.filter((p) => p.owner === null).map(outfitItem),
});
/**
 * ★ C197 출연 대본 짜기(§3-5) — 틀 = castFrame · AI = 빈칸 · 조립 = assembleCastPlan · 미성년이 있으면 짠 직후 뜻 판정 한 번(걸림 = 잠금 깃발)
 * ★ C210 dress(사진 읽기 답이 붙은 의뢰 · cfCastReads) = 사람마다 옷도 정함 → 기계 판정 · 뜻 판정에 걸린 사람만 기본 옷(cfOutfitScope) → 바꾼 뒤 한 번 더 판정 · 그래도 걸리면 그 사람 칸 잠금 · 판정 실패 = 잠금 깃발.
 */
async function planCfCast(brief: CfBrief, opts: { companyId: string; userId?: string | null; recipe?: CfRecipe | null; dress?: boolean }, call: typeof callAIWithFallback): Promise<PlanOut> {
  const fail: PlanOut = { ok: false, code: 'CF_PLAN_FAILED', message: '대본을 짜지 못했어요. 다시 눌러 주세요.' };
  const cast = brief.cast!;
  const recipe = opts.recipe ?? null;
  const models = cfCastModels(cast);
  const frame = castFrame(models);
  const promo = cfPromoLine(frame, models);
  const minor = models.some((x) => x.minor);
  const dress = opts.dress === true;
  const ownKo = (i: number) => cast.products.flatMap((p) => (p.owner === i + 1 ? [`${p.kind === 'wear' ? '입는 상품' : '드는 상품'}${dress && p.read ? `(${CF_PHOTO_KINDS[p.read.kind].ko})` : ''}`] : []));
  const material = {
    업종: CF_INDUSTRIES[brief.industry], 브랜드: brief.brand, 제품: brief.product.name, 쓰는법: brief.product.use || null,
    행사: brief.event.what || null, 혜택: brief.event.benefit || null, 기간: brief.event.period || null, 말할것: brief.message, 분위기: brief.tone || null, 장소생각: brief.place || null,
    사람: cast.people.map((p, i) => ({ 번호: i + 1, 부르는말: CF_CAST_CALLS[p.call].ko, 모습: models[i].tag, 아이: models[i].minor, 상품: ownKo(i) })),
    함께보여주는상품수: cast.products.filter((p) => p.owner === null).length,
    ...(dress ? { 옷자료: { 계절: getSeasonContext(new Date()).season, ...outfitMaterial(cast) } } : {}),
    틀: {
      ...(dress ? {} : { 의상: '무채색 니트 · 어두운 바지(상품 밑에 받쳐 입음)' }), 행사줄: promo ?? '없음',
      컷: frame.cuts.map((c) => ({ t0: c.t0, t1: c.t1, shot: c.shot, 나오는사람: c.who.map((w) => KO_CALL(cast, w)), 말하는줄: c.speaks })),
      줄: frame.lines.map((l, k) => ({ 줄: k + 1, 컷: l.cut, 말하는사람: KO_CALL(cast, l.by) })),
      ...(recipe ? { 콘셉트: recipe.frame.concept, 장소: recipe.frame.place } : {}),
    },
  };
  let out: string;
  try {
    const { system } = await composeVoicePrompt({ companyId: opts.companyId, brandUserId: opts.userId ?? null, producer: 'video-cf-plan', mode: 'write', scope: 'tone', kind: resolveCopyIntent({ isAd: true }).kind, basePrompt: cfPlanCastSystem(frame.lines.length, minor, !!recipe, dress) });
    out = await call({ system, userMessage: `자료(JSON):\n${JSON.stringify(material)}`, maxTokens: dress ? 2500 : 2000, temperature: 0.5, companyId: opts.companyId, userId: opts.userId ?? undefined, source: 'video-cf-plan', noCache: true });
  } catch {
    return fail;
  }
  const raw = jsonOf(out);
  // ★ C210 AI 옷 = 글 · 길이 안만 · 그 밖 = 그 사람 기본 옷
  const base = (i: number) => cfOutfitScope(cfWornKind(cast, i + 1)).base;
  const outfits = dress ? cast.people.map((_, i) => {
    const t = text(raw?.outfits?.[i]);
    return { on: cfWornKind(cast, i + 1), text: t && Array.from(t).length <= PLAN_LIMITS.outfit ? t : base(i) };
  }) : undefined;
  const r = readCfPlan(assembleCastPlan(frame, raw, cast, recipe ? { concept: recipe.frame.concept, place: recipe.frame.place } : {}, outfits));
  if (!r.ok) return fail;
  let plan = r.value;
  let flags = cfFlagsOf(plan, brief, cast.products.length > 0);
  const who = { companyId: opts.companyId, userId: opts.userId ?? null };
  const [v, first] = await Promise.all([minor ? judgeCfMinorContent(plan, brief, who, call) : null, dress ? judgeCfOutfits(plan, brief, who, call) : null]);
  let o = first;
  if (o) {
    const hit = new Set([...flags.flatMap((f) => (f.field.startsWith('outfits.') ? [Number(f.field.slice(8))] : [])), ...(o.ok ? o.bad.map((b) => b.n) : [])]);
    if (hit.size) {
      plan = { ...plan, outfits: plan.outfits!.map((x, i) => (hit.has(i + 1) ? { ...x, text: base(i) } : x)) };
      flags = cfFlagsOf(plan, brief, cast.products.length > 0);
      if (o.ok) o = await judgeCfOutfits(plan, brief, who, call);   // 바꿔 넣은 기본 옷까지 한 번 더(접수의 답과 갈리지 않게)
      if (o.ok) flags.push(...o.bad.map((b): CfFlag => ({ field: `outfits.${b.n}`, code: 'CAST_OUTFIT', message: CF_OUTFIT_WHY[b.why], lock: true })));
    }
    if (!o.ok) flags.push({ field: 'outfits', code: 'CAST_OUTFIT_JUDGE_FAILED', message: CF_OUTFIT_JUDGE_FAILED_MSG, lock: true });
  }
  if (v && !v.ok) flags.push({ field: v.field, code: v.code, message: v.message, lock: true });
  return { ok: true, plan, flags };
}

export const CF_OUTFIT_JUDGE_FAILED_MSG = '옷을 확인하지 못했어요. 다시 눌러 주세요.';
/**
 * ★ C210 옷 뜻 판정(§2-4 나 · 글 AI 한 번 · 원천 video-cf-outfit-judge · 단가표 미등록 = 0크레딧 · 캐시 0) — 대본 짜기 · 접수 입구 admitCfDraft 가 부름(plan.outfits 가 있을 때만).
 * 판정 = cfOutfitVerdict(닫힌 답 · 꼴 밖 · AI 오류 = 실패) · 기본 옷(서버 상수) = 「상품과 헷갈림」만 받음(그 밖의 까닭은 글이 고정이라 해당 없음 · Codex 구현 1R #2) ·
 * 모두 기본 옷이고 상품도 없음 = AI 0.
 */
export async function judgeCfOutfits(plan: CfPlan, brief: CfBrief, opts: { companyId: string; userId?: string | null }, call: typeof callAIWithFallback = callAIWithFallback): Promise<CfOutfitVerdict> {
  const cast = brief.cast!;
  const models = cfCastModels(cast);
  const outfits = plan.outfits!;
  const asked = outfits.map((o, i) => o.text !== cfOutfitScope(cfWornKind(cast, i + 1)).base);
  if (!asked.some(Boolean) && !cast.products.length) return { ok: true, bad: [] };
  const m = outfitMaterial(cast);
  const material = {
    업종: CF_INDUSTRIES[brief.industry],
    사람: m.사람.map((p, i) => ({ ...p, 나이: !models[i].minor ? '어른' : models[i].band === 'kid' ? '어린이' : '10대', 옷: outfits[i].text })),
    함께놓는상품: m.함께놓는상품,
  };
  let out: string;
  try {
    out = await call({ system: CF_OUTFIT_JUDGE_SYSTEM, userMessage: `자료(JSON):\n${JSON.stringify(material)}`, maxTokens: 400, temperature: 0, companyId: opts.companyId, userId: opts.userId ?? undefined, source: 'video-cf-outfit-judge', noCache: true });
  } catch {
    return { ok: false };
  }
  const v = cfOutfitVerdict(jsonOf(out), cast.people.length);
  return v.ok ? { ok: true, bad: v.bad.filter((b) => asked[b.n - 1] || b.why === 'clash') } : v;
}

/**
 * ★ C197 미성년 출연의 뜻 판정(§3-6 · 글 AI 한 번 · 원천 video-cf-minor-judge · 단가표 미등록 = 0크레딧 · 캐시 0) — 접수 입구 admitCfDraft · 대본 짜기가 부름.
 * 판정 = cfMinorVerdict(video-cf-cast.ts · 꼴 밖 = 실패 · 아이 줄의 권유 · 행사 · 기간 · 연애 · 몸 닿기 · 술 = 거절) · AI 오류 = 실패.
 */
export async function judgeCfMinorContent(plan: CfPlan, brief: CfBrief, opts: { companyId: string; userId?: string | null }, call: typeof callAIWithFallback = callAIWithFallback): Promise<CfMinorVerdict> {
  const cast = brief.cast!;
  const models = cfCastModels(cast);
  const minorLines = cfMinorLines(plan, models);
  const material = {
    혜택: brief.event.benefit || null, 기간: brief.event.period || null, 행사: brief.event.what || null, 아이가말하는줄: minorLines,
    대사: plan.script.map((s, k) => ({ 줄: k + 1, 말하는사람: KO_CALL(cast, s.by ?? 1), 아이: models[(s.by ?? 1) - 1].minor, 글: s.line })),
    컷: plan.cuts.map((c, i) => ({ 컷: i + 1, 나오는사람: (c.who ?? []).map((w) => KO_CALL(cast, w)), 동작: c.action, 왼손: c.left, 오른손: c.right })),
    콘셉트: plan.concept, 장소: plan.place,
  };
  let out: string;
  try {
    out = await call({ system: CF_MINOR_JUDGE_SYSTEM, userMessage: `자료(JSON):\n${JSON.stringify(material)}`, maxTokens: 400, temperature: 0, companyId: opts.companyId, userId: opts.userId ?? undefined, source: 'video-cf-minor-judge', noCache: true });
  } catch {
    return { ok: false, code: 'CAST_MINOR_JUDGE_FAILED', field: 'plan', message: '대본을 확인하지 못했어요. 다시 눌러 주세요.' };
  }
  return cfMinorVerdict(jsonOf(out), plan, minorLines);
}

// ── 프롬프트 쓰기 · 조립(B-2 · B-3) ───────────────────────────────────────

export interface CfPromptParts {
  style: string;
  productLook: string;
  /** 제품 이름 꼴(영어 두세 낱말 · amber bottle) · 제품 없음 = '' */
  productNoun: string;
  /** 제품이 서는 받침(영어 · the white basin counter) · 제품 없음 = '' */
  surface: string;
  outfit: string;
  narrative: string;
  cuts: Array<{ t0: number; t1: number; action: string }>;
  static: string;
}

/** 진행자 = 기준 시트 v1(얼굴 · 머리만 · 옷 · 배경은 따르지 않음 · ④) = 기본 모델 칸 · ★ C195 모델마다 = CfModel.sheetSentence */
export const CF_SHEET_SENTENCE = CF_DEFAULT_MODEL.sheetSentence;
const SHE: CfPronouns = cfPronouns(CF_DEFAULT_MODEL);
/** 손 · 제품 규칙(⑦ · 결온 v2 에서 공중 부양이 닫힌 문장 · 제품 이름과 받침만 끼움 · ★ C195 대명사 = 모델) */
export const cfHandsRule = (noun: string, surface: string, p: CfPronouns = SHE): string =>
  `Hands and ${noun}: ${p.sub} has exactly two hands and each hand does one job at a time. The ${noun} is always either held in one hand or standing upright on ${surface}; whenever a hand lets go of it, it is standing on ${surface}. The ${noun} never floats in the air and is never held by nothing.`;
/** 이야기 줄 뒤 말투(결온 v3 · 써마지 그대로) = 기본 모델 칸 · ★ C195 모델마다 = CfModel.tone */
export const CF_TONE = CF_DEFAULT_MODEL.tone;
/** 입은 상품 문장(C182 §3-4 · worn 일 때 손 · 받침 문장 대신 · ★ C195 대명사 = 모델) */
export const cfWornRule = (noun: string, p: CfPronouns = SHE): string => `${p.Sub} wears the ${noun} from the product photo in every cut, exactly as in the photo; it is never held and never taken off.`;
/** 목소리 · 소리(④ · ⑤ · 바꾸는 칸 = 소리 공간 · ★ C195 목소리 두 문장 · 사람 낱말 = 모델 · 기본 = 지금 글자 그대로) */
export const cfVoice = (ambience = '밝은 실내의 은은한 공간음', m: Pick<CfModel, 'voice' | 'ko'> = CF_DEFAULT_MODEL): string => `${m.voice} 소리는 ${m.ko}의 목소리와 ${ambience}뿐이고 음악과 효과음은 없다.`;
export const CF_VOICE = cfVoice();
export const CF_AUDIO_RULE = '대사는 아래 한국어 문장만, 적힌 글자 그대로, 이 순서대로, 한 번씩 말한다.';
export const CF_AUDIO_TAIL = '영어 단어, 번역, 덧붙인 말, 인사, 군말은 넣지 않는다. 말하는 컷에서는 입 모양이 목소리와 정확히 맞는다.';
/** 금지 줄(⑦ · 서버 상수) */
export const CF_FORBID = 'Facial features clear and undistorted, identical face, hair and outfit in every cut. No on-screen text, no subtitles, no captions, no watermarks, no legible text on any object, no signs or lettering on the walls. No real brand logos anywhere, no cinematic grade, no film grain, no bokeh, no lens flare, no fisheye lens, no ultra-wide distortion, no slow motion, no beauty filter, no mirror, no reflection, no phone visible in any frame, no floating objects, no third arm, no extra hands, no duplicated limbs, no deformed hands, no duplicated person, no second person.';
/**
 * ★ 1228 C212 상품이 있는 영상의 금지 줄 = 고객 상품의 로고 · 라벨만 뺌(Harold 「자기네가 자기네것을 홍보한다는건데」) ·
 * 문장 = 1212 시세이도 영상 두 편에서 통과한 글(라벨 = 사진 그대로 · 다시 그리지 않음). 상품 없음 = CF_FORBID 그대로.
 */
export const cfForbid = (hasProduct: boolean): string => (hasProduct
  ? CF_FORBID.replace('no legible text on any object', 'no legible text on any object other than the product itself').replace('No real brand logos anywhere', 'No brand logos anywhere other than on the product itself')
  : CF_FORBID);
const OWN_MARKS = 'exactly as in the product photo, sharp and unchanged, never redrawn, never misspelled and never added';
const cfForbidProduct = (noun: string) => `Exactly one ${noun} wherever it appears, never duplicated; any logo, label or printed text on the ${noun} is ${OWN_MARKS}.`;
const CF_FORBID_CLINIC = 'No white gown, no uniform, no medical instruments or devices, no treatment chair or bed.';
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth'];
const COUNT_WORD = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];

/**
 * 프롬프트 쓰기 시스템 글(영어 · 대사 0 · 숫자 = 컷 시각 칸만) · pinned = 레시피(C182 §3-3 · style · static 은 레시피 pins 라 AI 에게 묻지 않음)
 * pinned 아님 = 지금 글 그대로(CF_PROMPT_SYSTEM) · ★ C195 사람 · 대명사 = 고른 모델(기본 = 지금 글자 그대로).
 */
export const cfPromptSystem = (pinned: boolean, m: Pick<CfModel, 'promptPerson' | 'noun'> = CF_DEFAULT_MODEL): string => { const p = cfPronouns(m); return [
  `You write the visual parts of a 15-second vertical Korean short-form video ad prompt. The presenter is ${m.promptPerson} ("${p.sub}"); ${p.sub} is the only person in every frame.`,
  `Return one JSON object only: {${pinned ? '' : '"style": string, '}"productLook": string, "productNoun": string, "surface": string, "outfit": string, "narrative": string, "cuts": [{"t0": number, "t1": number, "action": string}]${pinned ? '' : ', "static": string'}}.`,
  'Rules: English only. No double quotes inside strings. No digits anywhere except the t0 and t1 number fields. Never write dialogue, captions or any on-screen text. Never mention prices, discounts, coupons, free gifts or sales.',
  ...(pinned ? [] : ['style: a bright, fresh phone-camera look sentence for the brand category, high-key natural daylight from a window, crisp whites, deep focus, natural skin texture with no smoothing, vertical social format.']),
  'productLook: describe the product exactly as seen in the product photo (shape, material, colour, relative size in words such as palm-sized, how it opens and is used). Never copy the words on it: if it carries a logo, label, emblem or printed text, say it carries the same logo and label as in the product photo; if it carries none, do not mention any. If there is no product photo, return an empty string.',
  'productNoun: two or three lowercase words naming the product, such as amber bottle; empty string when there is no product photo.',
  'surface: where the product stands when no hand holds it, such as the white basin counter; empty string when there is no product photo.',
  'outfit: translate the given outfit into one clear English sentence with a closed neckline.',
  `narrative: one sentence with no final period about what ${p.sub} does in this clip, starting with where ${p.sub} is, such as: in ${p.pos} bright bathroom ${p.sub} shows one serum, puts one drop on ${p.pos} fingertips and closes on a warm smile.`,
  'cuts: exactly the given cuts with the same t0 and t1. action: translate the given action, left-hand job, right-hand job and product spot into one present-tense description; each hand does one job; in selfie cuts one hand stays off-frame on the camera grip; when the product is on the counter it stands upright on it for the whole cut; when there is no product, never mention one.',
  ...(pinned ? [] : ['static: the place as one paragraph: bright airy interior in natural daylight, plain walls with no lettering, a few fresh green plants, no other people, no screens, no mirror in frame, nothing reflective facing the camera.']),
].join('\n'); };
export const CF_PROMPT_SYSTEM = cfPromptSystem(false);

const KOREAN_RE = /[ㄱ-ㆎ가-힣]/;
const PERSON_RE = /\b(two|second|another|other|several|many)\s+(wom[ae]n|m[ae]n|persons?|people|girls?|boys?|friends?|customers?)\b|\bfriends?\b|\bcrowd\b|\bcustomers?\b|\bcouple\b(?!\s+of\b)/i;   // ★ C224 a couple of drops = 몇 방울(사람 둘 아님)

/** 쓴 부분 칸 하나 판정(한 명 · 출연 공통 · 글 · 빈 칸 · 길이 · 한글 · 큰따옴표 · 숫자 · 혜택 말 · 사람 판정은 부르는 쪽) */
function partIssue(k: string, v: unknown, required: boolean): string | null {
  if (typeof v !== 'string') return `${k}: 글이 아니에요`;
  if (required && !v.trim()) return `${k}: 비었어요`;
  if (v.length > 900) return `${k}: 너무 길어요`;
  if (KOREAN_RE.test(v)) return `${k}: 한글`;
  if (/["“”]/.test(v)) return `${k}: 큰따옴표`;
  if (/\d/.test(v)) return `${k}: 숫자`;
  if (hasBenefitPattern(v)) return `${k}: 혜택 말`;
  return null;
}

/** 쓴 부분 판정(B-2) — 하나라도 걸리면 그 글을 버린다(자동 다시 쓰기 0) */
export function checkCfPromptParts(parts: CfPromptParts, plan: CfPlan, hasProduct: boolean): string | null {
  const productFields = new Set(['productLook', 'productNoun', 'surface']);
  const fields: Array<[string, string]> = [['style', parts.style], ['outfit', parts.outfit], ['narrative', parts.narrative], ['static', parts.static], ['productLook', parts.productLook], ['productNoun', parts.productNoun], ['surface', parts.surface], ...parts.cuts.map((c, i) => [`cut${i + 1}`, c.action] as [string, string])];
  for (const [k, v] of fields) {
    const issue = partIssue(k, v, !productFields.has(k));
    if (issue) return issue;
    if (PERSON_RE.test(v)) return `${k}: 사람 둘`;
  }
  // 받침 = 사진 있고 입은 상품이 아닐 때만 필수(C182 §3-4 · worn = 받침 없음 허용)
  const needsSurface = hasProduct && cfProductMode(plan) !== 'worn';
  if (hasProduct && (!parts.productLook.trim() || !/^[a-z][a-z -]{1,40}$/.test(parts.productNoun.trim()) || (needsSurface && !parts.surface.trim()) || parts.surface.length > 80)) return 'product: 비었거나 꼴 밖';
  if (parts.cuts.length !== plan.cuts.length) return 'cuts: 컷 수';
  for (const [i, c] of parts.cuts.entries()) {
    if (Math.abs(Number(c.t0) - plan.cuts[i].t0) > 0.001 || Math.abs(Number(c.t1) - plan.cuts[i].t1) > 0.001) return `cut${i + 1}: 시각`;
  }
  return null;
}

const sec = (n: number) => n.toFixed(2);
/** 「컷 3과 컷 5」 — 숫자 읽기 받침으로 과 · 와 */
const withGwa = (n: number) => `컷 ${n}${[0, 1, 3, 6, 7, 8].includes(n % 10) ? '과' : '와'}`;

/** ★ C214 로고 문단(글 = video-cf-mark.ts markSentences · 상품 낱말은 쓴 뒤에야 앎) · near = 입은 상품 + 선명한 로고 그림 = 말하는 허리 컷을 가슴까지 당김(엔진 글만 · 저장된 컷은 그대로) */
export interface CfLogoText { text: (noun: string) => string; near: boolean }
/**
 * 조립(B-3 · 결온 v3 video.txt 골격) — Style → References → Outfit → Narrative → Hands and product → Dynamic Description → Static Description → 오디오 → 금지 줄.
 * 오디오 절의 대사 = plan 글자 그대로(AI 를 지나지 않음) · ★ C195 참조 문장 · 말투 · 목소리 · 대명사 = opts.model(없음 = 기본 · 지금 글자 그대로).
 */
export function buildCfPrompt(parts: CfPromptParts, plan: CfPlan, opts: { hasProduct: boolean; industry: CfIndustry; ambience?: string; model?: CfModel; logo?: CfLogoText | null }): string {
  const m = opts.model ?? CF_DEFAULT_MODEL;
  const p = cfPronouns(m);
  const povs = new Set(plan.cuts.map((c) => c.pov));
  const povLine = povs.size > 1
    ? 'MIXED POV: handheld front-camera selfie cuts with a light natural micro-shake and locked-off static camera cuts; every POV change happens on a hard cut.'
    : povs.has('selfie') ? 'SELFIE POV: handheld front-camera selfie cuts with a light natural micro-shake.' : 'STATIC POV: locked-off static camera cuts.';
  const n = plan.cuts.length;
  const cutLines = plan.cuts.map((c, i) => {
    const head = `Cut ${i + 1} (${sec(c.t0)}-${sec(c.t1)}s): ${CF_SHOTS[opts.logo?.near && c.shot === 'waist' && c.speaks !== null ? 'chest' : c.shot]}, ${CF_POVS[c.pov]}: `;
    const action = parts.cuts[i].action.trim().replace(/[.;]?$/, '.');
    if (i === n - 1) return `${head}This last cut lasts the final ${(c.t1 - c.t0).toFixed(1)} seconds. ${action} Nobody speaks and ${p.pos} lips stay closed; the clip ends on ${p.pos} smile, mid-motion.`;
    const say = c.speaks !== null ? `${p.Sub} says the ${ORDINAL[c.speaks - 1]} line.` : `Nobody speaks and ${p.pos} lips stay closed.`;
    return `${head}${action} ${say} Hard cut to.`;
  });
  const silent = plan.cuts.flatMap((c, i) => (c.speaks === null ? [i + 1] : []));
  const silentText = silent.length === 1 ? `컷 ${silent[0]}에서는` : `${silent.slice(0, -1).map(withGwa).join(' ')} 컷 ${silent[silent.length - 1]}에서는`;
  const audio = [
    `오디오: ${cfVoice(opts.ambience, m)}`,
    CF_AUDIO_RULE,
    ...plan.script.map((s) => `컷 ${s.cut}: "${s.line}"`),
    `${silentText} 아무 말도 하지 않고 입을 다물고 있다. ${CF_AUDIO_TAIL}`,
  ].join('\n');
  const noun = parts.productNoun.trim();
  const refs = opts.hasProduct
    ? `References: ${m.sheetSentence} The ${noun} matches the product photo exactly: ${parts.productLook.trim()}`
    : `Reference: ${m.sheetSentence}`;
  const forbid = [cfForbid(opts.hasProduct), opts.hasProduct ? cfForbidProduct(noun) : '', opts.industry === 'clinic' ? CF_FORBID_CLINIC : ''].filter(Boolean).join(' ');
  return [
    `Style & Mood: ${parts.style.trim()} ${povLine}`,
    refs,
    opts.logo ? opts.logo.text(noun) : '',
    `Outfit in this clip: ${parts.outfit.trim()}`,
    `Narrative Summary: ${parts.narrative.trim().replace(/[.\s]+$/, '')}, in one continuous ${CF_SECONDS}-second clip of ${COUNT_WORD[n] ?? n} cuts. ${m.tone}`,
    !opts.hasProduct ? '' : cfProductMode(plan) === 'worn' ? cfWornRule(noun, p) : cfHandsRule(noun, parts.surface.trim(), p),
    `Dynamic Description:\n${cutLines.join('\n')}`,
    `Static Description: ${parts.static.trim()}`,
    audio,
    forbid,
  ].filter(Boolean).join('\n\n');
}

/**
 * C-1 대본 대조 — 조립된 프롬프트의 따옴표 안 줄 = plan 대본 줄(순서 · 개수 · 글자 · 컷 번호) · 다르면 던진다(제출 0).
 * (1205 「하루경」 = 사람 손 입력이 뿌리 → 대본 한 곳 + 기계 대조)
 */
export function cfLineCheck(prompt: string, plan: CfPlan): void {
  const got = [...String(prompt).matchAll(/^컷 (\d+): "([^"\n]*)"$/gm)].map((m) => ({ cut: Number(m[1]), line: m[2] }));
  const quotes = (String(prompt).match(/"/g) ?? []).length;
  const want = plan.script.map((s) => ({ cut: s.cut, line: s.line }));
  if (quotes !== want.length * 2 || JSON.stringify(got) !== JSON.stringify(want)) throw new Error('CF_LINE_MISMATCH');
}

// ── ★ C197 출연 엔진 글(§3-7 · 1220 실측 prompt-a 뼈대) ─────────────────────────────

/** ★ C210 outfits = 사람마다 옷 구절(영어 · 사람 순서 · plan.outfits 가 있을 때만) */
export interface CfCastPromptParts { style: string; narrative: string; static: string; surface: string; cuts: Array<{ t0: number; t1: number; action: string }>; outfits?: string[] }

/** 출연 금지 줄 = CF_FORBID 에서 두 구절만 바꿈(사람마다 같은 얼굴 · 상품 · N+1 번째 사람 없음 · 짝 바꿈 0 · 몸 닿기 0) + 미성년 줄 */
export function cfCastForbid(people: number, minor: boolean, hasProduct = false): string {
  const s = cfForbid(hasProduct)
    .replace('identical face, hair and outfit in every cut', 'each person keeps the same face, hair and outfit in every cut')
    .replace('no duplicated person, no second person.', `no duplicated person, no ${ORDINAL[people]} person, no other people, nobody swaps products, nobody touches anyone else.`);
  return minor ? `${s} No kissing, no hugging, no alcohol.` : s;
}

/** 출연 엔진 글 쓰기 시스템 글(영어 · 대사 0 · 사람 = 부르는 말로만 · 동작 = 동사로 시작) · pinned = 예시(style · static 은 묻지 않음) · shared = 함께 보여 주는 상품 있음(surface) · ★ C210 dress = 사람마다 옷 구절(outfits) */
export const cfCastPromptSystem = (pinned: boolean, shared: boolean, dress = false): string => [
  'You write the visual parts of a 15-second vertical Korean short-form video ad prompt with several people. The people are named only by the role words given in the material, such as the father; nobody else ever appears.',
  `Return one JSON object only: {${pinned ? '' : '"style": string, '}"narrative": string, "cuts": [{"t0": number, "t1": number, "action": string}]${pinned ? '' : ', "static": string'}${shared ? ', "surface": string' : ''}${dress ? ', "outfits": [string]' : ''}}.`,
  'Rules: English only. No double quotes inside strings. No digits anywhere except the t0 and t1 number fields. Never write dialogue, captions or any on-screen text. Never mention prices, discounts, coupons, free gifts or sales. Never call a person anything but the given role words.',
  ...(pinned ? [] : ['style: a bright, fresh phone-camera look sentence for the brand category, high-key natural daylight from a window, crisp whites, deep focus, natural skin texture with no smoothing, vertical social format.']),
  'narrative: one sentence with no final period about what they do in this clip, starting with where they are, such as: in a bright entrance hall the family steps out together in their new winter coats.',
  "cuts: exactly the given cuts with the same t0 and t1. action: translate the given action and hand jobs into one present-tense phrase that starts with a verb, never with a role word, a name or a pronoun, such as: zips up the navy padded jacket and smiles at the camera. A cut with one person describes only that person and only that person's own products. Each hand does one job. Nobody touches anyone else.",
  ...(pinned ? [] : ['static: the place as one paragraph: bright airy interior in natural daylight, plain walls with no lettering, a few fresh green plants, no screens, no mirror in frame, nothing reflective facing the camera.']),
  ...(shared ? ['surface: where the shared products stand in the last cut, such as the low oak bench by the door.'] : []),
  ...(dress ? ["outfits: exactly one phrase per person, in the order of people. Translate that person's outfit faithfully into a noun phrase that reads naturally after the word wears. Add nothing: no product, no brand name, no logo, no lettering, no person."] : []),
].join('\n');

const CAST_PERSON_RE = /\b(crowds?|customers?|strangers?|bystanders?|passers?-?by|audience|shoppers?|visitors?)\b|\banother\s+(person|man|woman|girl|boy|child|kid)\b|\b(other|extra|more)\s+(people|persons?)\b|\b(two|three|four|five|six|several|many)\s+(people|persons|men|women|girls|boys|kids|children)\b/i;
/** 없음을 말하는 구절(no other people · nobody else) = 사람 판정에서 뺌(장소 글의 「사람 없음」이 거절되지 않게) */
const CAST_NO_PERSON_RE = /\b(no|without)\s+(other\s+|extra\s+|more\s+)?(people|persons?|crowds?|customers?|strangers?|bystanders?|passers?-?by|audience|shoppers?|visitors?)\b|\b(nobody|no\s?one)\s+else\b/gi;
const CAST_MINOR_SCENE_RE =/\b(kiss(es|ing|ed)?|hug(s|ging|ged)?|embrac(e|es|ing|ed)|dates?|dating|romantic|wine|beer|alcohol(ic)?|toast(s|ing)?|cocktails?|champagne)\b/i;
const CAST_NOT_VERB = new Set(['the', 'a', 'an', 'he', 'she', 'they', 'his', 'her', 'their', 'it', 'its', 'everyone', 'everybody', 'all', 'both', ...Object.values(CF_CAST_CALLS).map((c) => c.en)]);
const wordRe = (w: string) => new RegExp(`\\b${w.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}s?\\b`, 'i');

/**
 * 출연 쓴 부분 판정(§3-7) — 칸 판정(partIssue) + 사람 판정(무리 · 다른 사람 낱말 · 출연에 없는 부르는 말) ·
 * 혼자 컷 동작에 다른 사람의 부르는 말 · 상품 낱말 0(짝 바뀜을 글에서 미리 막음) · 동작 = 동사로 시작 · 미성년 = 연애 · 포옹 · 술 낱말 0 · 컷 수 · 시각.
 */
export function checkCfCastPromptParts(parts: CfCastPromptParts, plan: CfPlan, cast: CfCast): string | null {
  const shared = cast.products.some((p) => p.owner === null);
  const minor = cfCastModels(cast).some((m) => m.minor);
  const inCast = new Set(cast.people.map((p) => p.call));
  const outsiders = Object.entries(CF_CAST_CALLS).filter(([k]) => !inCast.has(k as never)).map(([, c]) => wordRe(c.en));
  const outfits = plan.outfits ? parts.outfits ?? [] : [];
  if (plan.outfits && outfits.length !== cast.people.length) return 'outfits: 사람 수';
  const fields: Array<[string, string]> = [['style', parts.style], ['narrative', parts.narrative], ['static', parts.static], ['surface', parts.surface], ...outfits.map((o, i) => [`outfit${i + 1}`, o] as [string, string]), ...parts.cuts.map((c, i) => [`cut${i + 1}`, c.action] as [string, string])];
  for (const [k, v] of fields) {
    const issue = partIssue(k, v, k !== 'surface' || shared);
    if (issue) return issue;
    const pv = v.replace(CAST_NO_PERSON_RE, ' ');
    if (CAST_PERSON_RE.test(pv) || outsiders.some((re) => re.test(pv))) return `${k}: 출연 밖 사람`;
    if (minor && !k.startsWith('outfit') && CAST_MINOR_SCENE_RE.test(v)) return `${k}: 아이 장면 금지 말`;   // ★ C210 옷 = 장면이 아님(와인색 = wine)
    if (k.startsWith('outfit') && v.length > 200) return `${k}: 너무 길어요`;
  }
  if (parts.surface.length > 80) return 'surface: 너무 길어요';
  if (parts.cuts.length !== plan.cuts.length) return 'cuts: 컷 수';
  for (const [i, c] of parts.cuts.entries()) {
    const pc = plan.cuts[i];
    if (Math.abs(Number(c.t0) - pc.t0) > 0.001 || Math.abs(Number(c.t1) - pc.t1) > 0.001) return `cut${i + 1}: 시각`;
    if (CAST_NOT_VERB.has(c.action.trim().split(/\s+/)[0]?.toLowerCase() ?? '')) return `cut${i + 1}: 동사로 시작하지 않음`;
    const who = pc.who ?? [];
    if (who.length !== 1) continue;
    const others = cast.people.flatMap((p, pi) => (pi + 1 === who[0] ? [] : [wordRe(CF_CAST_CALLS[p.call].en)]));
    const otherNouns = cast.products.flatMap((p) => (p.owner !== null && p.owner !== who[0] && p.read ? [wordRe(p.read.noun)] : []));
    if ([...others, ...otherNouns].some((re) => re.test(c.action))) return `cut${i + 1}: 다른 사람 · 상품`;
  }
  return null;
}

const KO_COUNT = ['', '한', '두', '세', '네'];
/** 받침 있으면 은 · 없으면 는 */
const topic = (w: string) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return `${w}${c >= 0 && c < 11172 && c % 28 !== 0 ? '은' : '는'}`; };
const andList = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const CAST_FULL_OUTFIT: readonly string[] = ['bottom', 'dress', 'sleep', 'swim', 'under'];

/**
 * 출연 조립(§3-7 · 1220 실측 prompt-a 뼈대) — Style → References(사람마다 시트 · 상품 사진 차례) → 짝 줄 → Narrative → Hands → Dynamic(혼자 · 함께 말하는 · 마지막 단체) → Static → 오디오(사람마다 목소리 · 말하는 사람이 붙은 대사) → 금지 줄.
 * 대사 = plan 글자 그대로 · 짝 · 생김새 · 목소리 = 서버(출연 · 사진 읽기 답 · 모델 표) · AI 몫 = parts.
 * ★ C210 상품을 누가 갖는지 말하는 문장(짝 목록 · 상품 사진 · 고정 옷 · each with their own · 쉬는 손 · Hands)은 모두 owns · wears · shared 한 번 센 값에서 만듦(설계서 §2-6 나 표).
 */
export function buildCfCastPrompt(parts: CfCastPromptParts, plan: CfPlan, cast: CfCast, opts: { industry: CfIndustry; ambience?: string; logoText?: string }): string {
  const models = cfCastModels(cast);
  const N = models.length;
  const reads = cast.products.map((p) => p.read!);
  const P = reads.length;
  const call = (i: number) => CF_CAST_CALLS[cast.people[i - 1].call];
  const pro = (i: number) => (models[i - 1].noun === 'man' || models[i - 1].noun === 'boy' ? { sub: 'he', Sub: 'He' } : { sub: 'she', Sub: 'She' });
  const minor = models.some((m) => m.minor);
  const n = plan.cuts.length;
  const refs = [
    N === 1 ? 'Reference: one person, exactly matching the two-view reference sheet.' : `References: ${COUNT_WORD[N]} people, each exactly matching their own two-view reference sheet.`,
    ...models.map((m, i) => `The ${call(i + 1).en} is exactly the ${m.noun} in the ${ORDINAL[i]} reference sheet: ${m.castLook}.`),
    N === 1 ? "Use the sheet only for that person's face, hair and build; ignore the outfit and background in the sheet." : "Use each sheet only for that person's face, hair and build; ignore the outfits and backgrounds in the sheets.",
    ...(P === 1 ? [`The product photo shows: ${reads[0].look.trim().replace(/[.\s]+$/, '')}.`] : P ? [`The ${COUNT_WORD[P]} product photos, in order, show: ${reads.map((r) => r.look.trim().replace(/[.\s]+$/, '')).join('; ')}.`] : []),
  ].join(' ');
  const surface = parts.surface.trim();
  const people = cast.people.map((_, i) => i + 1);
  const owns = (w: number) => cast.products.some((p) => p.owner === w);
  const wears = (w: number) => cast.products.some((p) => p.owner === w && p.kind === 'wear');
  const shared = cast.products.some((p) => p.owner === null);
  const fullWear = cast.products.some((p) => p.kind === 'wear' && p.read && CAST_FULL_OUTFIT.includes(p.read.kind));
  const PLAIN = 'Everyone wears plain dark knitwear and dark trousers.';
  const base = plan.outfits
    ? `Outfits (fixed, the same in every cut, plain with no logo and no lettering${P ? ', always quieter than the products' : ''}): ${people.map((w) => `the ${call(w).en} ${wears(w) ? 'also wears' : 'wears'} ${(parts.outfits?.[w - 1] ?? '').trim().replace(/^wears\s+/i, '').replace(/[.;\s]+$/, '')}`).join('; ')}.`
    : fullWear ? 'Apart from their own products, everyone wears plain, dark, unbranded everyday clothes.'
      : people.every(wears) ? 'Under the products everyone wears plain dark knitwear and dark trousers.'
        : people.some(wears) ? `${PLAIN} A worn product goes over it.` : PLAIN;
  const pairing = P
    ? `Products in this clip (fixed pairing, never swapped): ${cast.products.map((p, i) => (p.owner === null ? `the ${reads[i].noun} stands on ${surface} in the last cut` : `the ${call(p.owner).en} ${p.kind === 'wear' ? 'wears' : 'holds'} the ${reads[i].noun}`)).concat(people.filter((w) => !owns(w)).map((w) => `the ${call(w).en} carries no product`)).join('; ')}. Each product matches its product photo exactly, with its own logo and label unchanged${shared
      ? `.${people.some(owns) ? ' A worn or held product stays with that same person in every cut.' : ''} Every shared product stays on ${surface} and nobody picks it up.`
      : ', and stays with that same person in every cut.'} ${base}`
    : base;
  const ownOf = (who: readonly number[]) => (who.every(owns) ? ', each with their own product' : '');
  // ★ U1 ② 실측(1220 · 단체 컷 어깨에 팔 · 손잡기) — 둘 이상 나오는 컷마다 서버가 떨어져 서기를 적음(금지 줄만으로는 엔진이 어김)
  // ★ 해피완 ② 실측(부모 손잡기) — 금지 문장만으로는 어김 · 손이 할 일을 정해 줌(동작에 쓰지 않는 손 = 자기 주머니 · 자기 상품)
  // ★ C210 모두 바지를 입는다고 서버가 정한 글이 아니면(사람별 옷 · 원피스 상품) 주머니가 있다고 말할 수 없음 = 몸 옆에 늘어뜨림을 더함
  const rest = plan.outfits || fullWear ? 'rests in their own pocket, hangs relaxed at their own side or holds only their own product' : 'stays in their own pocket or holds only their own product';
  const apart = `They stay a small step apart; any hand not busy with the action ${rest}, and nobody holds hands, links arms or puts an arm around anyone.`;
  const cutLines = plan.cuts.map((c, i) => {
    const head = `Cut ${i + 1} (${sec(c.t0)}-${sec(c.t1)}s): ${CF_SHOTS[c.shot]}, STATIC: `;
    const action = parts.cuts[i].action.trim().replace(/[.;\s]+$/, '');
    const who = c.who ?? [];
    const names = who.map((w) => `the ${call(w).en}`);
    if (i === n - 1) {
      const lead = N === 1 ? `the ${call(1).en} ${action}` : `${N === 2 ? 'both' : `all ${COUNT_WORD[N]}`} of them ${action}, ${andList(names)} from left to right${ownOf(who)}`;
      return `${head}${lead}.${N === 1 ? '' : ` ${apart}`} This last cut lasts the final ${(c.t1 - c.t0).toFixed(1)} seconds. Nobody speaks and everyone's lips stay closed; the clip ends on their smiles, mid-motion.`;
    }
    const by = c.speaks !== null ? plan.script[c.speaks - 1]?.by ?? who[0] : null;
    if (who.length === 1) {
      const say = by !== null ? `${pro(who[0]).Sub} says the ${ORDINAL[(c.speaks as number) - 1]} line.` : `Nobody speaks and ${pro(who[0]).sub === 'he' ? 'his' : 'her'} lips stay closed.`;
      return `${head}the ${call(who[0]).en} alone ${action}. ${say} Hard cut to.`;
    }
    const say = by !== null ? `Only the ${call(by).en} speaks: ${pro(by).sub} says the ${ORDINAL[(c.speaks as number) - 1]} line while ${who.length === 2 ? 'the other keeps their lips closed' : 'the others keep their lips closed'}.` : "Nobody speaks and everyone's lips stay closed.";
    return `${head}${andList(names)} together, ${action}${ownOf(who)}. ${apart} ${say} Hard cut to.`;
  });
  const voices = cast.people.map((p, i) => `${topic(CF_CAST_CALLS[p.call].ko)} ${models[i].castVoice}로`).join(', ');
  const audio = [
    `오디오: ${voices} 말한다. 모두 서울 표준어를 쓰는 한국 사람의 자연스러운 억양과 또렷한 발음으로, 서두르지 않는 자연스러운 속도로 말한다. 소리는 ${KO_COUNT[N]} 사람의 목소리와 ${opts.ambience ?? '밝은 실내의 은은한 공간음'}뿐이고 음악과 효과음은 없다.`,
    CF_AUDIO_RULE,
    ...plan.script.map((s) => `컷 ${s.cut} ${CF_CAST_CALLS[cast.people[(s.by ?? 1) - 1].call].ko}: "${s.line}"`),
    `컷 ${n}에서는 아무도 말하지 않고 모두 입을 다물고 있다. 영어 단어, 번역, 덧붙인 말, 인사, 군말은 넣지 않는다. 말하는 사람의 입 모양은 목소리와 정확히 맞고, 말하지 않는 사람은 입을 다물고 있다.`,
  ].join('\n');
  const HANDS = 'Hands: each person has exactly two hands and each hand does one job at a time';
  const hands = cast.products.some((p) => p.kind === 'hold' && p.owner !== null)
    ? `${HANDS}; a held product is always in one hand of its owner; it never floats and is never passed to anyone else.`
    : cast.products.some((p) => p.kind === 'hold') ? `${HANDS}.` : '';
  const forbid = [cfCastForbid(N, minor, P > 0), P ? `Every product appears exactly once, never duplicated; any logo, label or printed text on a product is ${OWN_MARKS}.` : '', opts.industry === 'clinic' ? CF_FORBID_CLINIC : ''].filter(Boolean).join(' ');
  return [
    `Style & Mood: ${parts.style.trim()} STATIC POV: locked-off static camera cuts.`,
    refs,
    opts.logoText ?? '',   // ★ C214 상품마다 로고 자리(그림은 보내지 않음 · 참조 차례 그대로)
    pairing,
    `Narrative Summary: ${parts.narrative.trim().replace(/[.\s]+$/, '')}, in one continuous ${CF_SECONDS}-second clip of ${COUNT_WORD[n] ?? n} cuts. Warm, cheerful and natural, genuine and human, never shouting, never exaggerated.`,
    hands,
    `Dynamic Description:\n${cutLines.join('\n')}`,
    `Static Description: ${parts.static.trim()}`,
    audio,
    forbid,
  ].filter(Boolean).join('\n\n');
}

/** 출연 C-1 대본 대조 — 따옴표 안 줄 = plan 대본 줄(순서 · 개수 · 글자 · 컷 번호 · 말하는 사람) · 다르면 던진다(제출 0) */
export function cfCastLineCheck(prompt: string, plan: CfPlan, cast: CfCast): void {
  const got = [...String(prompt).matchAll(/^컷 (\d+) ([^:"\n]+): "([^"\n]*)"$/gm)].map((m) => ({ cut: Number(m[1]), who: m[2], line: m[3] }));
  const quotes = (String(prompt).match(/"/g) ?? []).length;
  const want = plan.script.map((s) => ({ cut: s.cut, who: CF_CAST_CALLS[cast.people[(s.by ?? 0) - 1]?.call]?.ko ?? '', line: s.line }));
  if (quotes !== want.length * 2 || JSON.stringify(got) !== JSON.stringify(want)) throw new Error('CF_LINE_MISMATCH');
}

export const sha256 = (s: string | Buffer): string => crypto.createHash('sha256').update(s).digest('hex');

/** ★ C224 지시문을 버린 까닭 = 서버 기록 한 줄(고객 글은 그대로 · 까닭 없이 버려져 원인을 못 찾던 것) */
const dropPrompt = (fail: PromptOut, why: string): PromptOut => { console.warn('[VideoCF] 지시문 버림 ·', why); return fail; };
export type PromptOut = { ok: true; prompt: string; sha256: string } | { ok: false; code: 'CF_PROMPT_FAILED'; message: string };

/** 프롬프트 쓰기(B-2) → 판정 → 조립(B-3) → 대본 대조 — 그림 AI 한 번(원천 video-cf-prompt · 시안 단가에 포함 = 따로 걷지 않음) · ★ C195 model 없음 = 기본 모델 */
export async function writeCfPrompt(input: { plan: CfPlan; industry: CfIndustry; productImage: { media_type: string; data: string } | null; companyId: string; recipe?: CfRecipe | null; model?: CfModel; logo?: CfLogoText | null }, call: typeof callAIWithFallback = callAIWithFallback): Promise<PromptOut> {
  const fail: PromptOut = { ok: false, code: 'CF_PROMPT_FAILED', message: '영상 지시문을 쓰지 못했어요. 다시 만들어 주세요.' };
  const hasProduct = !!input.productImage;
  const m = input.model ?? CF_DEFAULT_MODEL;
  const pins = input.recipe ? cfRecipePins(input.recipe, m) : null;
  const material = {
    category: input.industry,
    productPhoto: hasProduct ? 'attached' : 'none',
    outfit: input.plan.outfit,
    place: input.plan.place,
    concept: input.plan.concept,
    cuts: input.plan.cuts.map((c) => ({ t0: c.t0, t1: c.t1, shot: c.shot, pov: c.pov, action: c.action, leftHand: c.left, rightHand: c.right, product: c.product, speaks: c.speaks !== null })),
  };
  let out: string;
  try {
    out = await call({
      system: cfPromptSystem(!!pins, m), userMessage: `Material (JSON, Korean values to translate):\n${JSON.stringify(material)}`, maxTokens: 2500, temperature: 0.4,
      companyId: input.companyId, source: 'video-cf-prompt', noCache: true, ...(input.productImage ? { images: [input.productImage] } : {}),
    });
  } catch {
    return fail;
  }
  const j = jsonOf(out);
  if (!j || !Array.isArray(j.cuts)) return fail;
  const parts: CfPromptParts = {
    style: pins ? pins.style : String(j.style ?? ''), productLook: hasProduct ? String(j.productLook ?? '') : '', productNoun: hasProduct ? String(j.productNoun ?? '') : '', surface: hasProduct ? String(j.surface ?? '') : '',
    outfit: String(j.outfit ?? ''), narrative: String(j.narrative ?? ''),
    cuts: j.cuts.map((c: any) => ({ t0: Number(c?.t0), t1: Number(c?.t1), action: String(c?.action ?? '') })), static: pins ? pins.static : String(j.static ?? ''),
  };
  const issue = checkCfPromptParts(parts, input.plan, hasProduct);
  if (issue) return dropPrompt(fail, issue);
  const prompt = buildCfPrompt(parts, input.plan, { hasProduct, industry: input.industry, model: m, ...(pins ? { ambience: pins.ambience } : {}), ...(input.logo ? { logo: input.logo } : {}) });
  try { cfLineCheck(prompt, input.plan); } catch { return fail; }
  return { ok: true, prompt, sha256: sha256(prompt) };
}

/**
 * ★ C197 출연 엔진 글 쓰기(§3-7) — 글 AI 한 번(그림 0 · 상품 생김새 · 낱말 = 저장 brief 의 사진 읽기 답 · 원천 video-cf-prompt) → 판정 → 조립 → 대본 대조.
 * 사진 읽기 답이 빠진 상품이 있으면 실패(접수 입구가 붙였어야 함 · 모르는 것을 통과로 접지 않음).
 */
export async function writeCfCastPrompt(input: { plan: CfPlan; brief: CfBrief; companyId: string; recipe?: CfRecipe | null; logoText?: string }, call: typeof callAIWithFallback = callAIWithFallback): Promise<PromptOut> {
  const fail: PromptOut = { ok: false, code: 'CF_PROMPT_FAILED', message: '영상 지시문을 쓰지 못했어요. 다시 만들어 주세요.' };
  const cast = input.brief.cast;
  if (!cast || cast.products.some((p) => !p.read)) return fail;
  const models = cfCastModels(cast);
  const shared = cast.products.some((p) => p.owner === null);
  const pins = input.recipe ? cfRecipePins(input.recipe, CF_DEFAULT_MODEL, 'them') : null;
  const role = (i: number) => CF_CAST_CALLS[cast.people[i - 1].call].en;
  const outfits = input.plan.outfits;   // ★ C210
  const material = {
    category: input.brief.industry,
    people: cast.people.map((p, i) => ({ role: CF_CAST_CALLS[p.call].en, age: models[i].minor ? (models[i].band === 'kid' ? 'child' : 'teenager') : 'adult', products: cast.products.flatMap((q) => (q.owner === i + 1 ? [`${q.kind === 'wear' ? 'wears' : 'holds'} the ${q.read!.noun}`] : [])), ...(outfits ? { outfit: outfits[i]?.text } : {}) })),
    sharedProducts: cast.products.flatMap((q) => (q.owner === null ? [q.read!.noun] : [])),
    place: input.plan.place, concept: input.plan.concept,
    cuts: input.plan.cuts.map((c) => ({ t0: c.t0, t1: c.t1, shot: c.shot, people: (c.who ?? []).map(role), action: c.action, leftHand: c.left, rightHand: c.right })),
  };
  let out: string;
  try {
    out = await call({ system: cfCastPromptSystem(!!pins, shared, !!outfits), userMessage: `Material (JSON, Korean values to translate):\n${JSON.stringify(material)}`, maxTokens: 2500, temperature: 0.4, companyId: input.companyId, source: 'video-cf-prompt', noCache: true });
  } catch {
    return fail;
  }
  const j = jsonOf(out);
  if (!j || !Array.isArray(j.cuts)) return fail;
  const parts: CfCastPromptParts = {
    style: pins ? pins.style : String(j.style ?? ''), narrative: String(j.narrative ?? ''), static: pins ? pins.static : String(j.static ?? ''), surface: shared ? String(j.surface ?? '') : '',
    cuts: j.cuts.map((c: any) => ({ t0: Number(c?.t0), t1: Number(c?.t1), action: String(c?.action ?? '') })),
    ...(outfits ? { outfits: Array.isArray(j.outfits) ? j.outfits.map((o: unknown) => String(o ?? '')) : [] } : {}),
  };
  const issue = checkCfCastPromptParts(parts, input.plan, cast);
  if (issue) return dropPrompt(fail, issue);
  const prompt = buildCfCastPrompt(parts, input.plan, cast, { industry: input.brief.industry, ...(pins ? { ambience: pins.ambience } : {}), ...(input.logoText ? { logoText: input.logoText } : {}) });
  try { cfCastLineCheck(prompt, input.plan, cast); } catch { return fail; }
  return { ok: true, prompt, sha256: sha256(prompt) };
}

/** ★ C214 상품 CF 엔진 글 쓰기 — 그림 AI 한 번(원천 video-cf-prompt) → 공통 판정(partIssue) + 상품 CF 판정 → 조립 · 대사가 없어 따옴표 0(소리는 우리가 얹음) */
export async function writeCfProductPrompt(input: { plan: CfPlan; brief: CfBrief; productImage: { media_type: string; data: string }; companyId: string; logo: { text: (noun: string) => string; near: boolean } | null }, call: typeof callAIWithFallback = callAIWithFallback): Promise<PromptOut> {
  const fail: PromptOut = { ok: false, code: 'CF_PROMPT_FAILED', message: '영상 지시문을 쓰지 못했어요. 다시 만들어 주세요.' };
  const mover = input.plan.mover;
  const material = {
    concept: input.plan.concept, place: input.plan.place, mood: input.brief.tone || null, ...(mover ? { material: CF_MOVERS[mover].first() } : {}),
    scenes: input.plan.cuts.map((c, i) => ({ scene: i + 1, shows: i === 2 ? (input.logo?.near ? 'the brand mark on the product, large' : 'the material and finish, close') : i === 1 ? 'one detail of the product, close' : mover && i === 0 ? 'the moving material only, no product yet' : 'the whole product', given: c.action })),
  };
  const out = await call({
    system: mover ? CF_PRODUCT_MOVE_SYSTEM : CF_PRODUCT_PROMPT_SYSTEM, userMessage: `Material (JSON, Korean values to translate) + one product photo:\n${JSON.stringify(material)}`, maxTokens: 1500, temperature: 0.4,
    companyId: input.companyId, source: 'video-cf-prompt', noCache: true, images: [input.productImage],
  }).catch(() => '');
  const j = jsonOf(out);
  if (!j || !Array.isArray(j.cuts)) return fail;
  const parts: CfProductPromptParts = { style: String(j.style ?? ''), productLook: String(j.productLook ?? ''), productNoun: String(j.productNoun ?? ''), setting: String(j.setting ?? ''), static: String(j.static ?? ''), cuts: j.cuts.map((c: unknown) => String(c ?? '')) };
  const { cuts, ...rest } = parts;
  const issue = [...Object.entries(rest), ...cuts.map((c, i): [string, string] => [`cut${i + 1}`, c])].map(([k, v]) => partIssue(k, v, true)).find(Boolean) ?? cfProductPartsIssue(parts);
  if (issue) return dropPrompt(fail, issue);
  const prompt = buildCfProductPrompt(parts, { markText: input.logo ? input.logo.text(parts.productNoun.trim()) : '', closeup: !!input.logo?.near, forbidProduct: cfForbidProduct(parts.productNoun.trim()), ...(mover ? { mover } : {}) });
  return prompt.includes('"') ? fail : { ok: true, prompt, sha256: sha256(prompt) };
}

// ── 출고 관문 판정(C · 순수) ──────────────────────────────────────────────

export interface CfCheck { gate: 'C-1' | 'C-2' | 'C-3' | 'C-4' | 'C-5' | 'C-6'; ok: boolean; notes: string[]; at?: number[] }

/** 파일 꼴(C-2 · 마무리 꼴 검사도 같은 함수) — 길이 14.5 ~ 15.5 · 9:16(1% 안) · 영상 줄 1 · 소리 줄 1 · 끝까지 풀림 */
export interface CfProbe { durationSec: number; width: number; height: number; videoStreams: number; audioStreams: number; decodedOk: boolean; videoCodec?: string; audioCodec?: string; fps?: number }
export function checkCfFile(p: CfProbe, opts: { minWidth?: number; minHeight?: number; silent?: boolean } = {}): CfCheck {
  const notes: string[] = [];
  if (!(p.durationSec >= 14.5 && p.durationSec <= 15.5)) notes.push(`길이 ${p.durationSec.toFixed(2)}초`);
  const ratio = p.width && p.height ? (p.width / p.height) / (9 / 16) : 0;
  if (!(Math.abs(ratio - 1) <= 0.01)) notes.push(`화면비 ${p.width}×${p.height}`);
  // once 원본 = 정규화 전 해상도(C182 §2-4 · 작게 온 원본을 1080p 로 늘려 저장하지 않게)
  if ((opts.minWidth && p.width < opts.minWidth) || (opts.minHeight && p.height < opts.minHeight)) notes.push(`해상도 ${p.width}×${p.height}`);
  if (p.videoStreams !== 1) notes.push(`영상 줄 ${p.videoStreams}`);
  if (opts.silent ? p.audioStreams > 1 : p.audioStreams !== 1) notes.push(`소리 줄 ${p.audioStreams}`);   // ★ C214 silent = 소리 없이 만든 원본(상품 CF · 소리는 우리가 얹음)
  if (!p.decodedOk) notes.push('끝까지 풀리지 않음');
  return { gate: 'C-2', ok: notes.length === 0, notes };
}

/** ffmpeg metadata=print(고른 장마다 시각 · 장면 바뀜 점수) 로그 → 점수 */
export function parseSceneScores(log: string): Array<{ at: number; score: number }> {
  return [...String(log).matchAll(/pts_time:\s*([0-9.]+)[\s\S]*?scene_score=([0-9.]+)/g)].map((m) => ({ at: Number(m[1]), score: Number(m[2]) }));
}
/**
 * 컷 자리(C-4) — 뚜렷한 바뀜(strong)은 어디에 있든 컷 · 약한 바뀜(weak)은 대본이 컷을 둔 시각 앞뒤 near 초 안에서만 하나 · 이어진 장(same 초 안) = 같은 컷.
 * ★ 1230 C224 실측(깨끗한 열여섯 편 · 컷 48곳): 여섯 곳이 0.167 ~ 0.242 라 0.25 하나로 세면 다섯 편을 버렸다(같은 색 확대 장면 둘 · 흰 배경 둘).
 *   컷이 아닌 움직임은 가장 큰 것이 0.134(불꽃). 뚜렷한 바뀜만으로 컷 수가 맞으면 약한 바뀜은 보지 않는다(지금 통과하는 영상은 그대로).
 */
export const CF_SCENE = { strong: 0.25, weak: 0.12, near: 0.4, same: 0.1 } as const;
export function pickSceneCuts(scores: Array<{ at: number; score: number }>, planned: number[]): number[] {
  const cuts: number[] = [];
  for (const s of scores) if (s.score > CF_SCENE.strong && !(s.at - (cuts.at(-1) ?? -1) <= CF_SCENE.same)) cuts.push(s.at);
  if (cuts.length >= planned.length) return cuts;
  for (const p of planned) {
    if (cuts.some((c) => Math.abs(c - p) <= CF_SCENE.near)) continue;
    const best = scores.filter((s) => s.score > CF_SCENE.weak && Math.abs(s.at - p) <= CF_SCENE.near).sort((a, b) => b.score - a.score)[0];
    if (best) cuts.push(best.at);
  }
  return cuts.sort((a, b) => a - b);
}
/** ffmpeg silencedetect 로그 → 무음 구간 */
export function parseSilences(log: string, durationSec: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let start: number | null = null;
  for (const m of String(log).matchAll(/silence_(start|end):\s*(-?[0-9.]+)/g)) {
    const v = Math.max(0, Number(m[2]));
    if (m[1] === 'start') start = v;
    else if (start !== null) { out.push([start, v]); start = null; }
  }
  if (start !== null) out.push([start, durationSec]);
  return out;
}

/** 컷(C-4) — 장면 바뀜 수 = 계획 컷 수 − 1 · 시각 기록 · 마지막 컷 길이 = 기록만 */
export function judgeCfCuts(sceneTimes: number[], plannedCuts: number, durationSec: number): CfCheck & { lastCutSec: number | null; lastCutStart: number | null } {
  const ok = sceneTimes.length === plannedCuts - 1;
  const lastCutStart = sceneTimes.length ? sceneTimes[sceneTimes.length - 1] : null;
  const lastCutSec = lastCutStart === null ? null : Math.round((durationSec - lastCutStart) * 100) / 100;
  return { gate: 'C-4', ok, notes: ok ? [] : [`컷 ${sceneTimes.length + 1}개(계획 ${plannedCuts}개)`], at: sceneTimes, lastCutSec, lastCutStart };
}

export interface CfWord { text: string; start?: number; end?: number }

interface Unit { s: string; w: number }
/** 줄 → (발음 음절 · 낱말 번호) — 연음이 낱말 경계를 넘어 이어지므로 줄 전체를 한 번에 */
function unitsOf(words: string[]): Unit[] {
  const raws: Array<{ ch: string; w: number }> = [];
  words.forEach((w, wi) => { for (const c of Array.from(cfReading(w))) if (HANGUL_RE.test(c)) raws.push({ ch: c, w: wi }); });
  const spoken = cfSpoken(raws.map((r) => r.ch).join(''));
  return spoken.map((s, i) => ({ s, w: raws[i].w }));
}

/** 두 줄의 자리 대조(편집 거리) — 대본 음절마다 맞음 여부 · 빈틈마다 더한 음절 */
function alignUnits(a: Unit[], b: Unit[]): { matched: boolean[]; inserted: Map<number, string> } {
  const n = a.length;
  const m = b.length;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1].s === b[j - 1].s ? 0 : 1));
  const matched = new Array<boolean>(n).fill(false);
  const inserted = new Map<number, string>();
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + (a[i - 1].s === b[j - 1].s ? 0 : 1)) {
      matched[i - 1] = a[i - 1].s === b[j - 1].s;
      i--; j--;
    } else if (j > 0 && d[i][j] === d[i][j - 1] + 1) {
      inserted.set(i, b[j - 1].s + (inserted.get(i) ?? ''));
      j--;
    } else {
      i--;
    }
  }
  return { matched, inserted };
}

/**
 * 대사(C-3) — 받아쓰기 두 모델 · 무음 구간(−40dB · 0.12초)에 든 낱말은 버림 → 대본과 발음 꼴로 자리 대조 →
 * 결함 = 두 모델 모두 대본과 다르게 들은 낱말 · 두 모델 모두 같은 자리에 더한 말 · 두 모델 모두 마지막 컷 시작 뒤에 시작한 낱말.
 * 한 모델만 다름 = 받아쓰기 흔들림(통과) · 브랜드 · 제품 이름 = 귀 확인 표시(⑩).
 */
export function judgeCfSpeech(input: { script: string[]; transcripts: [CfWord[], CfWord[]]; silences: Array<[number, number]>; lastCutStart: number | null; names: string[] }): CfCheck & { ear: string[] } {
  const scriptWords = input.script.flatMap((l) => l.split(/[\s,.!?]+/).filter(Boolean));
  const sUnits = unitsOf(scriptWords);
  const inSilence = (w: CfWord) => w.start !== undefined && w.end !== undefined && input.silences.some(([a, b]) => w.start! >= a - 0.01 && w.end! <= b + 0.01);
  const kept = input.transcripts.map((t) => t.filter((w) => String(w.text ?? '').trim() && !inSilence(w)));
  const results = kept.map((t) => {
    const words = t.map((w) => String(w.text).trim());
    return alignUnits(sUnits, unitsOf(words));
  });
  const notes: string[] = [];
  const at: number[] = [];
  const missWord = (r: (typeof results)[number], wi: number) => sUnits.some((u, k) => u.w === wi && !r.matched[k]);
  scriptWords.forEach((w, wi) => {
    if (results.every((r) => missWord(r, wi))) notes.push(w);
  });
  for (const [gap, ins] of results[0].inserted) {
    if (results[1].inserted.has(gap)) notes.push(`더한 말 ${ins}`);
  }
  if (input.lastCutStart !== null) {
    // 마지막 컷 말 = 발화 시각이 있는 받아쓰기만 판정(시각 없는 답은 위치를 모름) · 말은 들렸는데 시각이 하나도 없음 = 탈락(모르는 것을 통과로 접지 않음)
    const timed = kept.filter((t) => t.some((w) => w.start !== undefined));
    if (!timed.length) {
      if (kept.some((t) => t.length > 0)) notes.push('발화 시각을 읽지 못함');
    } else {
      const late = timed.map((t) => t.filter((w) => w.start !== undefined && w.start >= input.lastCutStart!));
      if (late.every((l) => l.length > 0)) { notes.push(`마지막 컷 말 ${late[0].map((w) => w.text).join(' ')}`); at.push(late[0][0].start!); }
    }
  }
  const flat = input.script.join('').replace(/[\s,.!?]/g, '');
  const ear = input.names.map((n) => n.replace(/[\s,.!?·]/g, '')).filter((n) => n && flat.includes(cfReading(n).replace(/[\s,.!?·]/g, '')));
  return { gate: 'C-3', ok: notes.length === 0, notes, at, ear };
}

/** 화면 판정(C-5) 항목 → 사람 말 */
export const CF_FRAME_HITS: Record<string, string> = {
  product_floating: '제품이 손 밖', hands_3: '손 셋', people_2: '사람 둘', face_mismatch: '다른 얼굴', text: '화면 글자', logo: '로고', phone: '휴대폰', mirror: '거울',
};
export const CF_FRAME_SYSTEM = `첫 그림은 진행자 기준 시트다. 그 뒤 그림은 15초 세로 광고 영상에서 0.5초마다 뽑은 장이다(1번 = 0.0초 · 2번 = 0.5초 …).
장마다 아래 항목만 본다(장마다 같은 질문).
- product_floating: 제품이 보이는데 손에 들려 있지도 받침 위에 서 있지도 않다(떠 있음)
- hands_3: 손이 셋 이상 보인다
- people_2: 사람이 둘 이상 보인다
- face_mismatch: 진행자 얼굴이 시트의 사람과 다른 사람이다
- text: 화면에 읽을 수 있는 글자 · 자막이 있다
- logo: 로고가 있다
- phone: 휴대폰이 보인다
- mirror: 거울이 보인다
JSON 하나만 낸다: {"frames": [{"i": 장 번호, "hits": ["항목", ...]}]} · 걸린 장만 적는다 · 걸린 장이 없으면 {"frames": []}.`;
/** 입은 상품 일에만 붙이는 판정 한 줄(C182 §3-4) */
export const CF_FRAME_WORN_LINE = '제품이 진행자가 입은 옷이면 떠 있음이 아니다.';
/** ★ 1228 C212 상품이 있는 일에만 붙이는 판정 한 줄 — 마지막 그림 = 고객 상품 사진(장 번호가 밀리지 않게 맨 뒤) */
export const CF_FRAME_OWN_LINE = '맨 마지막 그림은 장이 아니라 고객의 제품 사진이다(장 번호에 넣지 않는다). 그 제품에 붙은 로고 · 글자 · 라벨 · 자수는 고객 자기 것이므로 text · logo 로 적지 않는다. 제품이 아닌 곳에 있는 글자 · 로고만 적는다.';

/** 화면(C-5) — 그림 AI 답(JSON) → 한 장이라도 걸리면 탈락 + 그 시각 · 답 꼴이 틀림 = 탈락(모르는 것을 통과로 접지 않음) · ★ C214 table = 항목 표 */
export function judgeCfFrames(aiOut: string, frameCount: number, stepSec = 0.5, table: Record<string, string> = CF_FRAME_HITS): CfCheck {
  const j = jsonOf(aiOut);
  if (!j || !Array.isArray(j.frames)) return { gate: 'C-5', ok: false, notes: ['화면 판정 답을 읽지 못함'] };
  const notes: string[] = [];
  const at: number[] = [];
  let malformed = false;
  for (const f of j.frames) {
    const i = f?.i;   // JSON 숫자만(글자 「12」 · true 를 숫자로 바꾸지 않음)
    // 장 번호 · hits 꼴 · 항목 이름 중 하나라도 틀림 = 판정 실패(틀린 보고를 버려 통과로 접지 않음) · 걸린 것 없는 장(hits 빈 배열)만 건너뜀
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 1 || i > frameCount || !Array.isArray(f?.hits)) { malformed = true; continue; }
    const raw = f.hits as unknown[];
    if (raw.some((h) => typeof h !== 'string' || !Object.hasOwn(table, h))) malformed = true;
    const hits = raw.flatMap((h) => (typeof h === 'string' && Object.hasOwn(table, h) ? [table[h]] : []));
    if (!hits.length) continue;
    const t = Math.round((i - 1) * stepSec * 10) / 10;
    at.push(t);
    notes.push(`${t.toFixed(1)}초 ${hits.join(' · ')}`);
  }
  if (malformed) notes.unshift('화면 판정 답 꼴이 맞지 않음');
  return { gate: 'C-5', ok: notes.length === 0, notes, at };
}

const GATE_NAME: Record<CfCheck['gate'], string> = { 'C-1': '대본', 'C-2': '파일', 'C-3': '대사', 'C-4': '컷', 'C-5': '화면', 'C-6': '로고' };
/** 탈락 문장 한 줄(다리 답 message · 「화면 · 5.8초 제품이 손 밖 / 대사 · 앰버」) */
export function cfFailMessage(checks: readonly CfCheck[]): string {
  const bad = checks.filter((c) => !c.ok);
  if (!bad.length) return '';
  return bad.map((c) => `${GATE_NAME[c.gate]} · ${c.notes.slice(0, 3).join(' · ')}`).join(' / ').slice(0, 300);
}
