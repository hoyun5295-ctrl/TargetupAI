/**
 * utils/studio-design.ts — ★ §26-7 의뢰서 → 장면 → 그림 · 같은 디자인 이어 가기 · 바탕 그림 다시 올리기(스튜디오 엔진 CT 하나)
 *   설계서 team-hanjullo docs/design.md §26-7 A · B · C · 0 ⑤ ~ ⑨
 *   한줄로AI 스튜디오 화면 「의뢰서로 만들기」 · Team 보람이 같은 처리 함수(POST /image-studio/generate 의뢰서 길)를 지난다.
 *   장면 · 서체 줄 = 숨은 프롬프트(고객 · 마케터 화면 0) · 그림 속 글 = 문구 칸 셋만(buildPosterPrompt 마지막 금지 줄 그대로).
 */
import fs from 'fs';
import sharp from 'sharp';
import { callAIWithFallback } from '../services/ai';
import { extractJsonFromAiText, aiStr } from './ai-json';
import { addStudioSource, writeTempMeta, readTempMeta, findTempFile, resolvePreset, hasBenefitPattern, isValidTempId, CREDIT_SOURCE, type ChannelPreset } from './image-studio';
import { getTemplate, type StudioTemplate } from './image-studio-templates';

// ── 쓰임 표(0 ⑥ · 키 → 프리셋 하나 · 늘려 쓰지 않고 쓰임마다 따로 만든다) ──
export interface DesignUse { key: string; presetKey: string; label: string; ratio: string; note: string }
export const DESIGN_USES: readonly DesignUse[] = [
  { key: 'sns-feed', presetKey: 'use-sns-portrait', label: 'SNS 피드', ratio: '4:5', note: '인스타 피드 · 스레드 · 페이스북 · X' },
  { key: 'sns-square', presetKey: 'use-sns-square', label: 'SNS 정사각', ratio: '1:1', note: '인스타 그리드 · 카드뉴스' },
  { key: 'kakao', presetKey: 'use-kakao', label: '카카오 메시지', ratio: '4:3', note: '카카오 브랜드 메시지 이미지 · 캐러셀' },
  { key: 'inapp', presetKey: 'use-inapp', label: '인앱', ratio: '1:1', note: '앱 안 팝업' },
  { key: 'dm', presetKey: 'use-dm', label: '모바일 DM', ratio: '2:3', note: 'DM 전단' },
  { key: 'email', presetKey: 'use-email', label: '이메일', ratio: '4:3', note: '메일 본문 그림' },
  { key: 'poster', presetKey: 'poster', label: '행사 포스터', ratio: '3:4', note: '매장 · 행사 포스터' },
];
export const designUseOf = (key: unknown): DesignUse | null => DESIGN_USES.find((u) => u.key === key) ?? null;
/** 템플릿 목록 답의 uses 칸(프롬프트 0 · presetKey = 결과 그림의 presetKey 와 맞춰 쓰임 이름표를 고르는 열쇠) */
export const designUsesPublic = () => DESIGN_USES.map(({ key, label, ratio, note, presetKey }) => ({ key, label, ratio, note, presetKey }));

/** 라이브러리 그림 → 쓰임 = 그 채널 태그의 쓰임 중 실제 가로 ÷ 세로에 가장 가까운 것(채널 태그가 쓰임에 없으면 전부에서) */
export function designUseOfImage(channelSpec: string | null | undefined, width: number | null | undefined, height: number | null | undefined): DesignUse {
  const same = DESIGN_USES.filter((u) => resolvePreset(u.presetKey).channelSpec === channelSpec);
  const pool = same.length ? same : DESIGN_USES;
  if (!width || !height) return pool[0];
  const r = width / height;
  const ratioOf = (u: DesignUse) => { const [a, b] = u.ratio.split(':').map(Number); return a / b; };
  return pool.reduce((best, u) => (Math.abs(ratioOf(u) - r) < Math.abs(ratioOf(best) - r) ? u : best), pool[0]);
}

// ── 의뢰서 읽기(A-1 · B-1 · 꼴 밖 = 400 DESIGN_INVALID + 칸 이름) ──
export interface DesignReference { tempId: string; mode: 'same' | 'series'; slide: number | null }
export interface DesignBrief {
  use: DesignUse;
  purpose: string;
  mood: string;
  sceneIdea: string;
  /** 장면 생각에 혜택 낱말 = 그 칸 버림(안내 문장을 답에 싣는다) */
  benefitDropped: boolean;
  start: StudioTemplate | null;
  reference: DesignReference | null;
}
export type DesignRead = { ok: true; brief: DesignBrief } | { ok: false; field: string; error: string };

const TEXT_MAX = { purpose: 100, mood: 100, sceneIdea: 300 } as const;
export const SERIES_SLIDE_MIN = 2;
export const SERIES_SLIDE_MAX = 10;

export function readDesignBrief(raw: unknown): DesignRead {
  const bad = (field: string, error: string): DesignRead => ({ ok: false, field, error });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('design', '의뢰서 꼴이 맞지 않아요.');
  const d = raw as Record<string, unknown>;
  const use = designUseOf(d.use);
  if (!use) return bad('use', '쓰임을 골라 주세요.');
  const text = (k: keyof typeof TEXT_MAX): string | null => {
    const v = d[k];
    if (v === undefined || v === null) return '';
    if (typeof v !== 'string' || Array.from(v.trim()).length > TEXT_MAX[k]) return null;
    return v.trim();
  };
  const purpose = text('purpose');
  if (purpose === null) return bad('purpose', `목적은 ${TEXT_MAX.purpose}자까지 적어 주세요.`);
  const mood = text('mood');
  if (mood === null) return bad('mood', `분위기는 ${TEXT_MAX.mood}자까지 적어 주세요.`);

  // B-1 같은 디자인 이어 가기 = 기준 그림이 장면을 정한다(장면 생각 · 출발 템플릿은 읽지 않는다)
  if (d.reference !== undefined && d.reference !== null) {
    const r = d.reference as Record<string, unknown>;
    if (typeof r !== 'object' || Array.isArray(r) || typeof r.tempId !== 'string' || !isValidTempId(r.tempId)) return bad('reference', '기준 그림을 다시 골라 주세요.');
    if (r.mode !== 'same' && r.mode !== 'series') return bad('reference', '이어 가는 방법을 다시 골라 주세요.');
    let slide: number | null = null;
    if (r.mode === 'series') {
      if (!Number.isInteger(r.slide) || (r.slide as number) < SERIES_SLIDE_MIN || (r.slide as number) > SERIES_SLIDE_MAX) return bad('slide', `시리즈 장 번호는 ${SERIES_SLIDE_MIN} ~ ${SERIES_SLIDE_MAX} 사이예요.`);
      slide = r.slide as number;
    }
    return { ok: true, brief: { use, purpose, mood, sceneIdea: '', benefitDropped: false, start: null, reference: { tempId: r.tempId, mode: r.mode, slide } } };
  }

  if (!purpose) return bad('purpose', '목적을 한 줄 적어 주세요.');
  const idea = text('sceneIdea');
  if (idea === null) return bad('sceneIdea', `장면 생각은 ${TEXT_MAX.sceneIdea}자까지 적어 주세요.`);
  // 0 ④ 장면 생각의 혜택 낱말 = 그 칸 버림 + 지금 안내 문장(혜택은 문구 칸으로)
  const benefitDropped = hasBenefitPattern(idea);
  let start: StudioTemplate | null = null;
  if (d.startTemplateId !== undefined && d.startTemplateId !== null && d.startTemplateId !== '') {
    const t = typeof d.startTemplateId === 'string' ? getTemplate(d.startTemplateId) : undefined;
    if (!t) return bad('startTemplateId', '출발 템플릿을 다시 골라 주세요.');
    // 할인형 = 의뢰서 출발점에서 뺀다(혜택 숫자 틀이 장면과 함께 정해진 트랙)
    if (t.kind === 'discount') return bad('startTemplateId', '할인 템플릿은 의뢰서 출발점으로 쓸 수 없어요. 템플릿에서 바로 만들어 주세요.');
    start = t;
  }
  return { ok: true, brief: { use, purpose, mood, sceneIdea: benefitDropped ? '' : idea, benefitDropped, start, reference: null } };
}

// ── 장면 쓰기(A-3 · 글 AI 한 번 · 생성 단가에 포함 · 판정에 걸리면 버림) ──
export const DESIGN_SCENE_SYSTEM = [
  'You write the hidden scene direction for a marketing poster that an image model will render.',
  'Return JSON only: {"scene": "...", "typography": "..."}.',
  'scene = one English paragraph in the style of a professional art direction: subject, placement, light, color, composition and mood. Keep the area where the copy goes calm and uncluttered.',
  'typography = one English line describing the font mood and styling of the marketing copy (no position words).',
  'Never describe any text, letters, signs, labels, prices, numbers, logos, QR codes or brand names in the scene. Never use digits or double quotes.',
  'If no product photo is attached, do not invent a specific product: leave a softly lit empty display surface where a product would be.',
  'Show people only when the brief explicitly asks for them.',
  'When a starting template is given, rewrite from its scene and typography so the result keeps its proven style while serving this brief.',
].join('\n');

export interface DesignScene { scene: string; typography: string }

/** A-3 판정 — 하나라도 걸리면 그 답 버림(장면 40 ~ 800자 · 서체 줄 10 ~ 200자 · 숫자 · 큰따옴표 0 · 혜택 낱말 0) */
export function checkDesignScene(v: { scene?: unknown; typography?: unknown } | null | undefined): DesignScene | null {
  const scene = typeof v?.scene === 'string' ? v.scene.trim() : '';
  const typography = typeof v?.typography === 'string' ? v.typography.trim() : '';
  if (scene.length < 40 || scene.length > 800) return null;
  if (typography.length < 10 || typography.length > 200) return null;
  const both = `${scene}\n${typography}`;
  if (/\d/.test(both) || /["“”]/.test(both) || hasBenefitPattern(both)) return null;
  return { scene, typography };
}

const POSITION_TEXT = { top: 'upper third', center: 'vertical center', bottom: 'lower third' } as const;

export async function writeDesignScene(input: {
  brief: DesignBrief;
  preset: ChannelPreset;
  hasProduct: boolean;
  productCount: number;
  textPosition: 'top' | 'center' | 'bottom' | null;
  companyId: string;
  userId?: string | null;
}): Promise<DesignScene | null> {
  const { brief } = input;
  const lines = [
    `Use: ${brief.use.label} (${input.preset.aspectRatio}).`,
    `Purpose: ${brief.purpose}`,
    brief.mood ? `Mood: ${brief.mood}` : '',
    brief.sceneIdea ? `Scene idea from the marketer: ${brief.sceneIdea}` : '',
    input.hasProduct ? `Product photo attached: ${input.productCount} product(s) as the hero.` : 'No product photo is attached.',
    input.textPosition ? `The copy sits in the ${POSITION_TEXT[input.textPosition]}.` : '',
    brief.start ? `Starting template scene: ${brief.start.scaffold}\nStarting template typography: ${brief.start.textStyle}` : 'No starting template: write from scratch.',
  ].filter(Boolean);
  const raw = await callAIWithFallback({
    system: DESIGN_SCENE_SYSTEM, userMessage: lines.join('\n'), maxTokens: 1200, temperature: 0.7,
    companyId: input.companyId, userId: input.userId ?? undefined,
    source: 'studio-design-scene', charge: { kind: 'included-in', parent: CREDIT_SOURCE.generate }, noCache: true,
  });
  let parsed: Record<string, unknown> | null = null;
  try { parsed = extractJsonFromAiText(String(raw)); } catch { return null; }
  return checkDesignScene({ scene: aiStr(parsed?.scene), typography: aiStr(parsed?.typography) });
}

/** A-4 출발 템플릿이 없을 때의 틀(장면 · 서체 칸만 · 시즌 0 · 할인 0) · 있으면 그 템플릿에 쓴 서체 줄만 바꿔 쓴다 */
export function designTemplate(scene: DesignScene, start: StudioTemplate | null): StudioTemplate {
  if (start) return { ...start, scaffold: scene.scene, textStyle: scene.typography };
  return {
    id: 'design', name: '의뢰서', category: '미니멀', kind: 'event', desc: '', useCase: '', accent: '#000000',
    scaffold: scene.scene, textStyle: scene.typography, defaultTexts: {}, sample: { title: '' }, useSeason: false,
  };
}

// ── 같은 디자인 이어 가기(B-2 · 장면 = 서버 상수 · 장면 쓰기 AI 0) ──
export const DESIGN_REFERENCE_TYPOGRAPHY = 'Follow the typography mood of the attached reference design.';
export function designReferenceScene(ref: DesignReference): DesignScene {
  const scene = ref.mode === 'same'
    ? 'Continue the attached reference design: keep its scene, color palette, lighting, typography mood and graphic elements, and recompose it to fit this aspect ratio and this copy. Do not carry over any text from the reference image.'
    : `The attached image is the cover of a card-news series. Make card number ${ref.slide} of the same series with the same scene style, color palette, typography mood, margins and element placement so the whole set reads as one. Do not carry over any text from the cover.`;
  return { scene, typography: DESIGN_REFERENCE_TYPOGRAPHY };
}

/** B-1 기준 그림 = 이 회사 임시 · kind poster 만(아니면 null = 404) */
export function readReferenceImage(companyId: string, tempId: string): { base64: string; mime: string } | null {
  if (!isValidTempId(tempId)) return null;
  const meta = readTempMeta(companyId, tempId);
  const f = findTempFile(companyId, tempId);
  if (!meta || !f || meta.kind !== 'poster') return null;
  return { base64: fs.readFileSync(f.absPath).toString('base64'), mime: f.mime };
}

// ── 바탕 그림 다시 올리기(C-1 · 참고 · 수정의 바탕 · 라이브러리 그림 · 누끼 0) ──
export const DESIGN_BASE_PROMPT = 'A finished marketing poster design.';

export async function addDesignBase(
  companyId: string,
  file: { buffer: Buffer; mimetype: string },
  use: DesignUse,
): Promise<{ ok: true; tempId: string } | { ok: false; status: number; body: Record<string, unknown> }> {
  const src = await addStudioSource(companyId, file);
  if (!src.ok) return src;
  const meta = readTempMeta(companyId, src.tempId);
  const preset = resolvePreset(use.presetKey);
  // 프리셋 칸 셋 = 그 쓰임 프리셋 하나에서(수정 결과가 바탕의 channelSpec 을 옮기고 저장이 그 값을 쓴다)
  writeTempMeta(companyId, src.tempId, {
    kind: 'poster', ext: meta?.ext || 'jpeg', mime: meta?.mime || 'image/jpeg', prompt: DESIGN_BASE_PROMPT,
    presetKey: preset.key, channelSpec: preset.channelSpec, aspectRatio: preset.aspectRatio, width: null, height: null,
  });
  return { ok: true, tempId: src.tempId };
}

/** 라이브러리 그림의 가로 · 세로(쓰임 고르기용 · 못 읽으면 null) */
export async function imageSizeOf(buffer: Buffer): Promise<{ width: number; height: number } | null> {
  try {
    const m = await sharp(buffer).metadata();
    return m.width && m.height ? { width: m.width, height: m.height } : null;
  } catch {
    return null;
  }
}
