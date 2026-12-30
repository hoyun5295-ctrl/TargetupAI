/**
 * ★ 2026-12-28 C214 CT 상품 CF(사람 없음 · 상품 장면 + 나레이션 + 음악 + 자막 + 브랜드 화면) 규칙
 *   설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §5 · 접수 = Harold 1228 「모델없이 음악만 깔고 나레이션만 나오는 CF」
 *   컷 틀 · 대본 꼴 · 판정 · AI 글 · 엔진 글 조립 · 화면 판정 글(순수) · AI 를 부르는 함수 = video-cf.ts(planCf · writeCfProductPrompt)
 *   엔진 글 뼈대 = 1228 셔츠 15초 실물에서 통과한 글(네 컷 · 정면 · 로고 가까이 · 끝 컷 위쪽 빈 자리)
 * 값 import = 음원 목소리 표뿐 · video-cf.ts 는 타입만(순환 0).
 */
import { isAudioVoice } from './audio-engine';
import type { CfBrief, CfFlag, CfPlan, CfShot, CfSound } from './video-cf';
import type { CfPhotoKind, CfPhotoRead } from './video-cf-cast';

/** 네 컷(시각 · 크기 · 그 줄 음절 상한 · 하는 일) · 넷째 컷 위쪽 = 브랜드 화면 자리 */
export const CF_PRODUCT_CUTS: ReadonlyArray<{ t0: number; t1: number; shot: CfShot; max: number; ko: string }> = [
  { t0: 0, t1: 4, shot: 'full', max: 18, ko: '상품 전체를 정면에서' },
  { t0: 4, t1: 7.4, shot: 'close', max: 14, ko: '상품의 한 부분을 가까이' },
  { t0: 7.4, t1: 11, shot: 'close', max: 14, ko: '로고나 소재를 가까이' },
  { t0: 11, t1: 15, shot: 'full', max: 16, ko: '상품 전체와 브랜드 이름' },
];
/** ★ C224 움직이는 연출의 네 장면(시각 · 길이 = 위 틀 그대로) */
const CF_MOVE_KO = ['재료 하나가 빈 벽 앞을 지나가요', '그 재료가 상품으로 이어져요', '로고나 소재를 가까이', '상품 전체와 브랜드 이름'] as const;
/** 화면이 읽는 꼴(/api/video-cf/quote productForm) · move = 움직이는 연출의 장면 말 */
export const cfProductForm = () => ({ cuts: CF_PRODUCT_CUTS.map(({ t0, t1, max, ko }) => ({ t0, t1, max, ko })), move: CF_MOVE_KO });

/**
 * ★ 2026-12-30 C224 움직이는 연출의 재료(설계서 docs/2026-12-30-c224-example-video-renewal-design.md §4-3) — 대본 AI 가 하나를 고르고 서버 표로만 읽음 · 표 밖 = light.
 *   when = 고르는 때(대본 AI) · idea · first · second = 엔진 글(첫 장면 = 재료만 · 둘째 = 상품에 이어짐) · 끝나면 늘 사진 속 모습 그대로.
 *   고객 상품에 줄 · 표식을 더하지 않는다(주황 한 줄 = 우리 예시 브랜드의 표식).
 */
export const CF_MOVERS = {
  drop: {
    when: '액체 · 크림 · 음료가 사진에 보이거나 자료에 적혀 있을 때(그 방울 하나)',
    idea: (n: string) => `one single drop of what is inside the ${n} becomes one clean line that leads to the product`,
    first: () => 'one single glossy drop, in the same colour as the contents seen in the product photo, falls through the empty air, lands and stretches into one perfectly straight level line across the set',
    second: (n: string) => `the same glossy line glides along the set and comes to rest just beside the ${n}`,
  },
  thread: {
    when: '실 · 끈 · 짜임이 사진에 보이는 옷 · 신발 · 가방일 때(그 실이나 끈 한 가닥)',
    idea: (n: string) => `one single thread or lace of the ${n} flies in as a straight line and takes its own place`,
    first: () => 'one single thread, in the same colour and material as the one seen in the product photo, flies through the empty air from left to right and snaps into one perfectly straight level line, quivering slightly',
    second: (n: string) => `the same thread slips into its own place on the ${n} and lies still, exactly as in the product photo`,
  },
  cloth: {
    when: '옷 · 침구 · 천으로 된 상품일 때(그 천 한 자락)',
    idea: (n: string) => `one sweep of the fabric of the ${n} carries the whole film`,
    first: () => 'one long piece of the same fabric as in the product photo sweeps through the empty air from left to right in one smooth wave and pulls straight and level',
    second: (n: string) => `the fabric settles and the texture of the ${n} comes into view, sharp and still`,
  },
  ribbon: {
    when: '리본이 사진에 보일 때(그 리본 한 줄)',
    idea: (n: string) => `one single ribbon flies in as a straight line and comes to rest on the ${n}`,
    first: () => 'one single satin ribbon, the same as the one seen in the product photo, flies through the empty air from left to right and pulls into one perfectly straight level line',
    second: (n: string) => `the same ribbon glides over the ${n} and comes to rest exactly as it is in the product photo`,
  },
  grain: {
    when: '원두 · 곡물 · 잎 · 가루가 사진에 보이거나 자료에 적혀 있을 때(그 알갱이)',
    idea: (n: string) => `a thin stream of the grains that belong to the ${n} draws one line that leads to the product`,
    first: () => 'a thin stream of the same grains or leaves as in the product photo pours down through the empty air and lies as one straight level line across the set',
    second: (n: string) => `the last few of them bounce softly and settle on the set just in front of the ${n}`,
  },
  light: {
    when: '그 밖 모두 · 조금이라도 애매할 때(빛 한 줄기)',
    idea: (n: string) => `one narrow beam of light travels as a straight line and finds the ${n}`,
    first: () => 'one narrow bright beam of light travels across the empty wall from left to right and holds as one perfectly straight level line',
    second: (n: string) => `the same beam glides along the outline of the ${n}, edge by edge`,
  },
} as const;
export type CfMover = keyof typeof CF_MOVERS;
const MOVER_KEYS = Object.keys(CF_MOVERS) as CfMover[];
/** 상품 종류(사진 읽기 답)마다 있을 수 있는 재료 · 리본 = 생김새 문장에 적혀 있을 때 · 빛 = 늘 */
const MOVERS_OF: Record<CfPhotoKind, readonly CfMover[]> = {
  outer: ['thread', 'cloth'], top: ['thread', 'cloth'], bottom: ['thread', 'cloth'], dress: ['thread', 'cloth'], sleep: ['thread', 'cloth'], swim: ['cloth'], under: ['cloth'], hat: ['thread', 'cloth'],
  shoes: ['thread'], bag: ['thread'], cosmetic: ['drop'], food: ['drop', 'grain'], liquor: ['drop'], other: [],
};
/**
 * 고를 수 있는 재료(설계 §4-4 ① 지어내지 않음) — 대본 AI 에게도 이것만 보인다 → 셔츠에 리본 · 상자에 방울은 고를 수조차 없다.
 *   근거 = 사진을 읽은 답 하나(종류 · 생김새). 고객 글의 낱말로 짐작하지 않는다(크림색 니트의 「크림」 = 색).
 */
export const cfMoversFor = (seen?: Pick<CfPhotoRead, 'kind' | 'look'>): CfMover[] => [...(seen ? MOVERS_OF[seen.kind] : []), ...(seen && /\b(?:ribbons?|bow)\b/i.test(seen.look) ? ['ribbon' as const] : []), 'light'];
/** 재료 읽기 한 곳 = 의뢰가 움직이는 연출일 때만 · 고를 수 있는 것 밖 · 빠짐 = 빛 · 차분한 연출 = 버림(접수 = 대본을 짤 때 이미 가린 값이라 표에 있는지만) */
export const cfMoverOf = (brief: Pick<CfBrief, 'look'>, v: unknown, can: readonly CfMover[] = MOVER_KEYS): CfMover | undefined => (brief.look !== 'move' ? undefined : can.find((k) => k === v) ?? 'light');

/** 대본 조립(서버 틀 + 네 줄 + 네 동작) · 사람 영상에만 쓰는 칸(시점 · 손 · 상품 자리 · 의상) = 고정 값 */
export function cfProductPlan(p: { concept: string; place: string; lines: string[]; actions: string[]; notNumbers?: CfPlan['notNumbers']; mover?: CfMover }): CfPlan {
  return {
    format: 'product', ...(p.mover ? { mover: p.mover } : {}), concept: p.concept, place: p.place, outfit: '', notNumbers: p.notNumbers ?? [],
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

/** 장면 글의 사람(「여자 코트가 걸려 있다」처럼 상품을 꾸미는 말은 사람이 아님 · ★ C224) */
const PEOPLE_KO = /(^|[\s,.])(사람|모델|진행자|손이|손으로|손에|손가락|손끝|얼굴|(?:여자|남자)(?=[가는를와도]|에게|\s한|\s두|\s*$)|여성이|남성이|아이가|그녀|누군가)/;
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

/** 대본 AI 글 — 네 줄 나레이션 + 네 장면(말투 · 근거 규칙 = 부르는 쪽이 넘기는 공통 규칙) · ★ C224 movers(고를 수 있는 재료) 있음 = 움직이는 연출(꼴 · 장면 · 자리만 다름 · 나머지 줄은 같은 글 한 벌) */
export const cfProductPlanSystem = (lineRules: string, efficacy: string, movers: readonly CfMover[] = []): string => `너는 한줄로AI 의 15초 세로 상품 CF 대본 엔진이다. 사람은 나오지 않는다. 상품 장면 네 개 위에 성우가 나레이션 네 줄을 읽고 음악이 깔린다. 컷 시각과 크기는 자료의 「틀」에 정해져 있다.
[꼴] JSON 하나만 낸다. {"concept": 한 줄 80자, "place": 상품이 놓인 자리 80자, ${movers.length ? `"mover": ${movers.map((k) => `"${k}"`).join(' | ')}, ` : ''}"script": [나레이션 네 줄(글만 · 순서대로)], "cuts": [장면 네 개(글만 · 60자 · 순서대로)]}
[줄 순서] 첫 줄 = 듣는 사람의 하루나 바람에서 시작하는 한마디. 둘째 = 상품의 눈에 보이는 좋은 점 하나. 셋째 = 자료의 「셋째장면」에 보이는 것 한 가지. 넷째 = 브랜드 이름과 상품 이름만(길면 브랜드 이름과 짧게 줄인 상품 이름). 행사 말은 자료의 혜택 · 기간 칸에 있을 때만 셋째 줄에 쓴다. 줄마다 틀의 음절 상한을 넘기지 않는다. 광고 성우가 읽는 짧고 편안한 말로 쓴다.
${lineRules}
${movers.length ? moveScenes(movers) : CF_CALM_SCENES}
${efficacy}`;
const CF_CALM_SCENES = `[장면] 상품과 빛 · 카메라의 움직임만 적는다(예 아침 햇살이 옷감 위를 천천히 지나간다). 사람 · 손 · 얼굴 · 마네킹 · 글자 · 자막 · 화면 · 거울을 적지 않는다. 상품은 하나이고 스스로 크게 움직이지 않는다. 옷은 걸려 있거나 놓여 있다.
[자리] 무늬 없는 밝은 벽과 단순한 받침 · 자연광 · 상품의 쓰임과 분위기에 맞는 자리. 네 장면이 같은 자리 · 같은 빛이다.`;
const moveScenes = (movers: readonly CfMover[]) => `[움직임] 재료 하나가 이 광고를 처음부터 끌고 간다. mover 는 아래에서 하나만 고른다.
${movers.map((k) => `- ${k}: ${CF_MOVERS[k].when}`).join('\n')}
재료는 자료의 「생김새」에 보이거나 고객이 적은 것만 고른다. 없는 성분 · 재료를 지어내면 거짓 광고가 된다. 조금이라도 애매하면 light 다.
[장면] 첫 장면 = 그 재료 하나만 빈 벽 앞을 가로질러 곧은 한 줄이 된다(상품은 아직 나오지 않는다). 둘째 = 그 재료가 상품으로 이어진다(상품의 한 부분을 가까이). 셋째 = 자료의 「셋째장면」. 넷째 = 상품 전체가 화면 아래쪽에 가만히 서 있다. 재료와 상품, 빛, 카메라의 움직임만 적는다. 사람 · 손 · 얼굴 · 마네킹 · 글자 · 자막 · 화면 · 거울을 적지 않는다. 상품은 하나이고, 움직임이 끝나면 언제나 사진 속 모습 그대로다. 뚜껑이 열리거나 내용물이 쏟아지거나 포장이 풀리는 장면, 상품에 줄이나 표식이 새로 생기는 장면은 적지 않는다.
[concept] 고객이 읽는 한 줄이다. 무엇이 어떻게 상품으로 이어지는지 쉬운 말로 쓴다(예 딸기 시럽 한 줄이 잔을 향해 미끄러져 와요). mover 이름을 영어로 쓰지 않는다.
[자리] 상품 색이 돋보이는 밝고 선명한 한 가지 색 벽과 같은 색의 낮은 받침. 네 장면이 같은 색 · 같은 빛이다. 자료의 「장소생각」이 있으면 그 자리를 따른다.`;

/** 엔진 글의 보이는 부분(영어 · AI 가 씀) */
export interface CfProductPromptParts { style: string; productLook: string; productNoun: string; setting: string; cuts: string[]; static: string }
const PROMPT_LINES = (calm: boolean) => [
  'You write the visual parts of a 15-second vertical commercial film that shows one single product and no people at all: no hands, no face, no mannequin, no body inside clothes.',
  'Return one JSON object only: {"style": string, "productLook": string, "productNoun": string, "setting": string, "cuts": [string, string, string, string], "static": string}.',
  'Rules: English only. No double quotes inside strings. No digits anywhere. Never write dialogue, captions or any on-screen text. Never mention prices, discounts, coupons, free gifts or sales. Never mention a person, a hand or a wearer.',
  calm ? 'style: one sentence about the look that suits this brand, high-key natural daylight from a window, crisp clean whites, real soft shadows, real material texture, calm and confident, tripod framing.'
    : 'style: one sentence about the look that suits this brand, one seamless studio set in one single bright clean colour that makes the product stand out, crisp light, clean saturated colour, real material texture.',
  'productLook: describe the product exactly as seen in the product photo (shape, material, colour, relative size in words). Never copy the words on it and never describe its logo.',
  'productNoun: two or three lowercase words naming the product, such as striped shirt or glass bottle.',
  calm ? 'setting: one phrase saying how the product stays in place, the same in every cut, such as hangs on a plain light oak hanger on an oak peg against a plain white wall, or stands on a pale stone block against a plain warm white wall. Clothes hang or lie folded; nothing is worn.'
    : 'setting: one phrase saying how the product stays in place whenever it is in the picture, such as stands upright on a low round plinth of the same colour as the wall, or lies neatly folded on a low plinth. Clothes hang or lie folded; nothing is worn.',
  calm ? 'cuts: exactly four phrases in present tense, one per given scene in order, describing only how the light, the air and the product surface behave. Translate the given scene. No camera words, no logo, no new objects.'
    : 'cuts: exactly four phrases in present tense, one per given scene in order. Translate the given scene. The first phrase is only about the moving material named in the material field and does not mention the product. The second phrase says how that material reaches the product. From then on the product looks exactly as in the product photo: it is closed if it is closed in the photo, nothing comes out of it, and no line, band or mark that is not in the photo appears on it. No camera words, no logo.',
  calm ? 'static: the place as one sentence: a plain wall with no lettering, one simple support, soft window light, no furniture, no mirror, no screens.'
    : 'static: the set as one sentence: one seamless studio set in one single bright colour with no lettering, one low plain support in the same colour, crisp light from one side, no furniture, no mirror, no screens.',
].join('\n');
export const CF_PRODUCT_PROMPT_SYSTEM = PROMPT_LINES(true);
/** ★ C224 움직이는 연출(보는 법 · 자리 · 장면 · 무대 네 줄만 다름) */
export const CF_PRODUCT_MOVE_SYSTEM = PROMPT_LINES(false);

const FORBID_PEOPLE = /\b(she|he|her|his|person|people|wom[ae]n|m[ae]n|girls?|boys?|models?|hands?|fingers?|face|wearer|mannequin|someone)\b(?!-)/i;
/**
 * ★ 1230 C224 실측(비타민 상자 여섯 번 중 네 번) — 상자의 앞면(the white face of the box)을 사람 얼굴로 읽어 지시문을 통째로 버렸다.
 *   빼는 말 둘뿐 = 물건의 면(face of the box · carton face · front face) · 상품 낱말 두 개가 이어진 말(hand cream). 그 밖 = 전처럼 버림(없다는 말도 쓰지 말라고 시킨다).
 */
const OBJECT_FACE = String.raw`\bface(?=\s+of\s+(?:the|its)\b)|\b(?:front|back|side|top|label|box|carton|package|panel)\s+face\b`;
const showsPeople = (v: string, noun: string) => {
  const words = noun.trim().split(/\s+/);   // 꼴 = 소문자 영어 · 줄표뿐(cfProductPartsIssue 첫 판정)
  const pairs = words.slice(1).map((w, i) => String.raw`\b${words[i]} ${w}\b`);
  return FORBID_PEOPLE.test(v.replace(new RegExp([OBJECT_FACE, ...pairs].join('|'), 'gi'), ' '));
};
/** 쓴 부분 판정 = 공통 판정(부르는 쪽 partIssue) 뒤 상품 CF 만의 것 */
export function cfProductPartsIssue(p: CfProductPromptParts): string | null {
  if (p.cuts.length !== CF_PRODUCT_CUTS.length) return 'cuts: 컷 수';
  if (!/^[a-z][a-z -]{1,40}$/.test(p.productNoun.trim())) return 'productNoun: 꼴 밖';
  for (const [k, v] of [['setting', p.setting], ['static', p.static], ...p.cuts.map((c, i) => [`cut${i + 1}`, c] as [string, string])]) if (showsPeople(v, p.productNoun)) return `${k}: 사람`;
  return null;
}

const dot = (s: string) => s.trim().replace(/[.;,\s]+$/, '');
const sec = (n: number) => n.toFixed(2);
/** 엔진 글 조립(소리 0 · markText = 로고 문단(video-cf-mark.ts markSentences) · closeup = 셋째 컷이 로고를 크게 잡음) */
export function buildCfProductPrompt(parts: CfProductPromptParts, opts: { markText: string; closeup: boolean; forbidProduct: string; mover?: CfMover }): string {
  const noun = parts.productNoun.trim();
  const [a, b, c, d] = parts.cuts.map(dot);
  const at = (i: number) => `Cut ${i + 1} (${sec(CF_PRODUCT_CUTS[i].t0)}-${sec(CF_PRODUCT_CUTS[i].t1)}s): `;
  const third = opts.closeup
    ? `${at(2)}CLOSE-UP of the brand mark on the ${noun}, large and sharp in the middle of the picture, the material around it clearly visible. ${c}. The camera is locked off. Hard cut to.`
    : `${at(2)}CLOSE-UP of the material and finish of the ${noun}, no brand mark in the picture. ${c}. The camera is locked off. Hard cut to.`;
  const never = `No people, no hands, no face, no mannequin, no body inside the ${noun}, only one ${noun}. No on-screen text, no subtitles, no captions, no watermarks, no signs or lettering anywhere other than on the product itself, no other logos, no price tag`;
  if (opts.mover) {
    // ★ C224 움직이는 연출 — 떠 있는 것 금지 · 새 물건 금지 줄이 없음(재료가 날아온다) · 상품은 끝까지 사진 속 모습
    const m = CF_MOVERS[opts.mover];
    return [
      `Style & Mood: a bold, art-directed Korean brand film with no people at all. ${dot(parts.style)}. Macro detail, precise motion-control camera, rich clean colour. One idea runs through the film: ${m.idea(noun)}. One continuous 15-second film of four cuts, each change a hard cut. The same single ${noun}, the same set and the same light in every cut.`,
      `References: the ${noun} matches the product photo exactly: ${dot(parts.productLook)}. Whenever it is in the picture it ${dot(parts.setting)}.`,
      opts.markText,
      `Dynamic Description:\n${[
        `${at(0)}WIDE VIEW of the empty set, the ${noun} not in the picture yet: ${m.first()}. ${a}. The camera tracks with it. Hard cut to.`,
        `${at(1)}CLOSE-UP of one part of the ${noun} that carries no brand mark: ${m.second(noun)}. ${b}. The camera is locked off. Hard cut to.`,
        third,
        `${at(3)}HERO FRONT VIEW, locked off: the same ${noun}, exactly as in the product photo, stays still in the lower half of the frame, a large empty plain wall above it. ${d}. It holds still until the end.`,
      ].join('\n')}`,
      `Static Description: ${dot(parts.static)}.`,
      `${never}, no mirror, no reflection. The ${noun} never opens, never spills, never comes apart and never changes its shape; no line, band or mark that is not in the product photo ever appears on it. ${opts.forbidProduct}`,
    ].filter(Boolean).join('\n\n');
  }
  return [
    `Style & Mood: a premium Korean brand commercial with no people at all. ${dot(parts.style)}. One continuous 15-second film of four cuts, each change a hard cut. The same single ${noun}, the same place and the same light in every cut.`,
    `References: the ${noun} matches the product photo exactly: ${dot(parts.productLook)}. In every cut it ${dot(parts.setting)}.`,
    opts.markText,
    `Dynamic Description:\n${[
      `${at(0)}FULL FRONT VIEW: the whole ${noun} inside the frame, facing the camera straight on. ${a}. The camera pushes in very slowly. Hard cut to.`,
      `${at(1)}CLOSE-UP of one detail of the ${noun} that carries no brand mark. ${b}. The camera slides very slowly and stops before any brand mark comes into the picture. Hard cut to.`,
      third,
      `${at(3)}WIDE CALM FRONT VIEW, locked off: the same ${noun}, smaller in the frame and placed in the lower two thirds, a large empty plain wall above it. ${d}. The light grows slightly brighter and holds still until the end.`,
    ].join('\n')}`,
    `Static Description: ${dot(parts.static)}.`,
    `${never}, no slow motion effect, no mirror, no reflection, no floating objects. ${opts.forbidProduct}`,
  ].filter(Boolean).join('\n\n');
}

/** 화면 판정(C-5) 항목 · 글 — 상품 CF(사람이 없어야 함) · 상품이 사진 그대로인지는 따로 묻는다(video-cf-mark.ts:judgeProductShape) */
export const CF_PRODUCT_FRAME_HITS: Record<string, string> = { person: '사람', hand: '손', text: '화면 글자', logo: '다른 로고', product_two: '상품이 둘' };
export const CF_PRODUCT_FRAME_SYSTEM = `그림은 사람이 나오지 않는 15초 세로 상품 광고에서 0.5초마다 뽑은 장이다(1번 = 0.0초 · 2번 = 0.5초 …). 맨 마지막 그림은 장이 아니라 고객의 상품 사진이다(장 번호에 넣지 않는다).
장마다 아래 항목만 본다(장마다 같은 질문).
- person: 사람 얼굴이나 몸 · 마네킹이 보인다
- hand: 손이 보인다
- text: 상품이 아닌 곳에 읽을 수 있는 글자 · 자막이 있다
- logo: 상품이 아닌 곳에 로고가 있다
- product_two: 같은 상품이 둘 이상 보인다(세트 상품이 사진처럼 여러 개인 것은 아니다)
상품에 붙은 로고 · 글자 · 라벨 · 자수는 고객 자기 것이므로 적지 않는다.
JSON 하나만 낸다: {"frames": [{"i": 장 번호, "hits": ["항목", ...]}]} · 걸린 장만 적는다 · 걸린 장이 없으면 {"frames": []}.`;
