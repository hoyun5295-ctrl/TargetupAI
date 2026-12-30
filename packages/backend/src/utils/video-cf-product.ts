/**
 * ★ 2026-12-28 C214 CT 상품 CF(사람 없음 · 상품 장면 + 나레이션 + 음악 + 자막 + 브랜드 화면) 규칙
 *   설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §5 · 접수 = Harold 1228 「모델없이 음악만 깔고 나레이션만 나오는 CF」
 *   컷 틀 · 대본 꼴 · 판정 · AI 글 · 엔진 글 조립 · 화면 판정 글(순수) · AI 를 부르는 함수 = video-cf.ts(planCf · writeCfProductPrompt)
 *   엔진 글 뼈대 = 1228 셔츠 15초 실물에서 통과한 글(네 컷 · 정면 · 로고 가까이 · 끝 컷 위쪽 빈 자리)
 * 값 import = 음원 목소리 표뿐 · video-cf.ts 는 타입만(순환 0).
 */
import { isAudioVoice } from './audio-engine';
import type { CfFlag, CfPlan, CfShot, CfSound } from './video-cf';

/** 네 컷(시각 · 크기 · 그 줄 음절 상한 · 하는 일) · 넷째 컷 위쪽 = 브랜드 화면 자리 */
export const CF_PRODUCT_CUTS: ReadonlyArray<{ t0: number; t1: number; shot: CfShot; max: number; ko: string }> = [
  { t0: 0, t1: 4, shot: 'full', max: 18, ko: '상품 전체를 정면에서' },
  { t0: 4, t1: 7.4, shot: 'close', max: 14, ko: '상품의 한 부분을 가까이' },
  { t0: 7.4, t1: 11, shot: 'close', max: 14, ko: '로고나 소재를 가까이' },
  { t0: 11, t1: 15, shot: 'full', max: 16, ko: '상품 전체와 브랜드 이름' },
];
/** 화면이 읽는 꼴(/api/video-cf/quote productForm) */
export const cfProductForm = () => ({ cuts: CF_PRODUCT_CUTS.map(({ t0, t1, max, ko }) => ({ t0, t1, max, ko })) });

/** 대본 조립(서버 틀 + 네 줄 + 네 동작) · 사람 영상에만 쓰는 칸(시점 · 손 · 상품 자리 · 의상) = 고정 값 */
export function cfProductPlan(p: { concept: string; place: string; lines: string[]; actions: string[]; notNumbers?: CfPlan['notNumbers'] }): CfPlan {
  return {
    format: 'product', concept: p.concept, place: p.place, outfit: '', notNumbers: p.notNumbers ?? [],
    script: CF_PRODUCT_CUTS.map((_, i) => ({ line: p.lines[i] ?? '', cut: i + 1 })),
    cuts: CF_PRODUCT_CUTS.map((c, i) => ({ t0: c.t0, t1: c.t1, shot: c.shot, pov: 'static' as const, action: p.actions[i] ?? '', left: '', right: '', product: 'none' as const, speaks: i + 1 })),
  };
}

/** 소리 칸 꼴 · 꼴 밖 = null */
export function readCfSound(v: unknown): CfSound | null {
  const s = v as any;
  if (!s || typeof s !== 'object') return null;
  if (s.voice !== null && !isAudioVoice(s.voice)) return null;
  const music = readCfMusic(s.music);
  return music ? { voice: s.voice, music } : null;
}
/** 음악 칸 = auto(어울리게) · none · 내 음원 한 곡 */
export function readCfMusic(v: unknown): CfSound['music'] | null {
  if (v === 'auto' || v === 'none') return v;
  const m = v as any;
  return m && typeof m === 'object' && typeof m.audioJobId === 'string' && /^[0-9a-f-]{36}$/i.test(m.audioJobId) && Number.isInteger(m.take) && m.take >= 1 && m.take <= 3
    ? { audioJobId: m.audioJobId.toLowerCase(), take: m.take } : null;
}

const PEOPLE_KO = /(^|[\s,.])(사람|모델|진행자|손이|손으로|손에|손가락|손끝|얼굴|여자|남자|여성이|남성이|아이가|그녀|누군가)/;
/** 상품 CF 만의 판정(줄마다 길이 · 장면에 사람 없음) · 나머지(숫자 · 혜택 · 효능 · 합 길이) = checkCfScript 그대로 */
export function checkCfProductPlan(plan: CfPlan, syllables: number[]): CfFlag[] {
  const flags: CfFlag[] = [];
  syllables.forEach((n, i) => {
    const max = CF_PRODUCT_CUTS[i]?.max;
    if (max && n > max) flags.push({ field: `script.${i + 1}`, code: 'LINE_LONG', message: `${n}음절이에요. 이 장면에서는 ${max}음절까지 읽을 수 있어요.`, lock: true });
  });
  plan.cuts.forEach((c, i) => { if (PEOPLE_KO.test(c.action)) flags.push({ field: `cuts.${i + 1}`, code: 'PRODUCT_PEOPLE', message: '상품만 나오는 영상이라 사람이나 손은 넣을 수 없어요. 대본을 다시 짜 주세요.', lock: true }); });
  return flags;
}

/** 대본 AI 글 — 네 줄 나레이션 + 네 장면(말투 · 근거 규칙 = 부르는 쪽이 넘기는 공통 규칙) */
export const cfProductPlanSystem = (lineRules: string, efficacy: string): string => `너는 한줄로AI 의 15초 세로 상품 CF 대본 엔진이다. 사람은 나오지 않는다. 상품 장면 네 개 위에 성우가 나레이션 네 줄을 읽고 음악이 깔린다. 컷 시각과 크기는 자료의 「틀」에 정해져 있다.
[꼴] JSON 하나만 낸다. {"concept": 한 줄 80자, "place": 상품이 놓인 자리 80자, "script": [나레이션 네 줄(글만 · 순서대로)], "cuts": [장면 네 개(글만 · 60자 · 순서대로)]}
[줄 순서] 첫 줄 = 듣는 사람의 하루나 바람에서 시작하는 한마디. 둘째 = 상품의 눈에 보이는 좋은 점 하나. 셋째 = 자료의 「셋째장면」에 보이는 것 한 가지. 넷째 = 브랜드 이름과 상품 이름만(길면 브랜드 이름과 짧게 줄인 상품 이름). 행사 말은 자료의 혜택 · 기간 칸에 있을 때만 셋째 줄에 쓴다. 줄마다 틀의 음절 상한을 넘기지 않는다. 광고 성우가 읽는 짧고 편안한 말로 쓴다.
${lineRules}
[장면] 상품과 빛 · 카메라의 움직임만 적는다(예 아침 햇살이 옷감 위를 천천히 지나간다). 사람 · 손 · 얼굴 · 마네킹 · 글자 · 자막 · 화면 · 거울을 적지 않는다. 상품은 하나이고 스스로 크게 움직이지 않는다. 옷은 걸려 있거나 놓여 있다.
[자리] 무늬 없는 밝은 벽과 단순한 받침 · 자연광 · 상품의 쓰임과 분위기에 맞는 자리. 네 장면이 같은 자리 · 같은 빛이다.
${efficacy}`;

/** 엔진 글의 보이는 부분(영어 · AI 가 씀) */
export interface CfProductPromptParts { style: string; productLook: string; productNoun: string; setting: string; cuts: string[]; static: string }
export const CF_PRODUCT_PROMPT_SYSTEM = [
  'You write the visual parts of a 15-second vertical commercial film that shows one single product and no people at all: no hands, no face, no mannequin, no body inside clothes.',
  'Return one JSON object only: {"style": string, "productLook": string, "productNoun": string, "setting": string, "cuts": [string, string, string, string], "static": string}.',
  'Rules: English only. No double quotes inside strings. No digits anywhere. Never write dialogue, captions or any on-screen text. Never mention prices, discounts, coupons, free gifts or sales. Never mention a person, a hand or a wearer.',
  'style: one sentence about the look that suits this brand, high-key natural daylight from a window, crisp clean whites, real soft shadows, real material texture, calm and confident, tripod framing.',
  'productLook: describe the product exactly as seen in the product photo (shape, material, colour, relative size in words). Never copy the words on it and never describe its logo.',
  'productNoun: two or three lowercase words naming the product, such as striped shirt or glass bottle.',
  'setting: one phrase saying how the product stays in place, the same in every cut, such as hangs on a plain light oak hanger on an oak peg against a plain white wall, or stands on a pale stone block against a plain warm white wall. Clothes hang or lie folded; nothing is worn.',
  'cuts: exactly four phrases in present tense, one per given scene in order, describing only how the light, the air and the product surface behave. Translate the given scene. No camera words, no logo, no new objects.',
  'static: the place as one sentence: a plain wall with no lettering, one simple support, soft window light, no furniture, no mirror, no screens.',
].join('\n');

const FORBID_PEOPLE = /\b(she|he|her|his|person|people|wom[ae]n|m[ae]n|girls?|boys?|models?|hands?|fingers?|face|wearer|mannequin|someone)\b/i;
/** 쓴 부분 판정 = 공통 판정(부르는 쪽 partIssue) 뒤 상품 CF 만의 것 */
export function cfProductPartsIssue(p: CfProductPromptParts): string | null {
  if (p.cuts.length !== CF_PRODUCT_CUTS.length) return 'cuts: 컷 수';
  if (!/^[a-z][a-z -]{1,40}$/.test(p.productNoun.trim())) return 'productNoun: 꼴 밖';
  for (const [k, v] of [['setting', p.setting], ['static', p.static], ...p.cuts.map((c, i) => [`cut${i + 1}`, c] as [string, string])]) if (FORBID_PEOPLE.test(v)) return `${k}: 사람`;
  return null;
}

const dot = (s: string) => s.trim().replace(/[.;,\s]+$/, '');
const sec = (n: number) => n.toFixed(2);
/** 엔진 글 조립(소리 0 · markText = 로고 문단(video-cf-mark.ts markSentences) · closeup = 셋째 컷이 로고를 크게 잡음) */
export function buildCfProductPrompt(parts: CfProductPromptParts, opts: { markText: string; closeup: boolean; forbidProduct: string }): string {
  const noun = parts.productNoun.trim();
  const [a, b, c, d] = parts.cuts.map(dot);
  const at = (i: number) => `Cut ${i + 1} (${sec(CF_PRODUCT_CUTS[i].t0)}-${sec(CF_PRODUCT_CUTS[i].t1)}s): `;
  return [
    `Style & Mood: a premium Korean brand commercial with no people at all. ${dot(parts.style)}. One continuous 15-second film of four cuts, each change a hard cut. The same single ${noun}, the same place and the same light in every cut.`,
    `References: the ${noun} matches the product photo exactly: ${dot(parts.productLook)}. In every cut it ${dot(parts.setting)}.`,
    opts.markText,
    `Dynamic Description:\n${[
      `${at(0)}FULL FRONT VIEW: the whole ${noun} inside the frame, facing the camera straight on. ${a}. The camera pushes in very slowly. Hard cut to.`,
      `${at(1)}CLOSE-UP of one detail of the ${noun} that carries no brand mark. ${b}. The camera slides very slowly and stops before any brand mark comes into the picture. Hard cut to.`,
      opts.closeup
        ? `${at(2)}CLOSE-UP of the brand mark on the ${noun}, large and sharp in the middle of the picture, the material around it clearly visible. ${c}. The camera is locked off. Hard cut to.`
        : `${at(2)}CLOSE-UP of the material and finish of the ${noun}, no brand mark in the picture. ${c}. The camera is locked off. Hard cut to.`,
      `${at(3)}WIDE CALM FRONT VIEW, locked off: the same ${noun}, smaller in the frame and placed in the lower two thirds, a large empty plain wall above it. ${d}. The light grows slightly brighter and holds still until the end.`,
    ].join('\n')}`,
    `Static Description: ${dot(parts.static)}.`,
    `No people, no hands, no face, no mannequin, no body inside the ${noun}, only one ${noun}. No on-screen text, no subtitles, no captions, no watermarks, no signs or lettering anywhere other than on the product itself, no other logos, no price tag, no slow motion effect, no mirror, no reflection, no floating objects. ${opts.forbidProduct}`,
  ].filter(Boolean).join('\n\n');
}

/** 화면 판정(C-5) 항목 · 글 — 상품 CF(사람이 없어야 함) */
export const CF_PRODUCT_FRAME_HITS: Record<string, string> = { person: '사람', hand: '손', text: '화면 글자', logo: '다른 로고', product_two: '상품이 둘', product_broken: '상품 모양이 깨짐' };
export const CF_PRODUCT_FRAME_SYSTEM = `그림은 사람이 나오지 않는 15초 세로 상품 광고에서 0.5초마다 뽑은 장이다(1번 = 0.0초 · 2번 = 0.5초 …). 맨 마지막 그림은 장이 아니라 고객의 상품 사진이다(장 번호에 넣지 않는다).
장마다 아래 항목만 본다(장마다 같은 질문).
- person: 사람 얼굴이나 몸 · 마네킹이 보인다
- hand: 손이 보인다
- text: 상품이 아닌 곳에 읽을 수 있는 글자 · 자막이 있다
- logo: 상품이 아닌 곳에 로고가 있다
- product_two: 같은 상품이 둘 이상 보인다(세트 상품이 사진처럼 여러 개인 것은 아니다)
- product_broken: 상품의 모양이 사진과 다르게 녹거나 끊기거나 겹쳐 보인다 · 가까이 찍어 일부만 보이는 것 · 빛이 달라진 것은 아니다
상품에 붙은 로고 · 글자 · 라벨 · 자수는 고객 자기 것이므로 적지 않는다.
JSON 하나만 낸다: {"frames": [{"i": 장 번호, "hits": ["항목", ...]}]} · 걸린 장만 적는다 · 걸린 장이 없으면 {"frames": []}.`;
