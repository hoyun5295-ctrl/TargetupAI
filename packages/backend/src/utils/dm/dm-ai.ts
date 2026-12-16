/**
 * dm-ai.ts — DM 빌더 AI 엔진 4모듈 (D125 프로모델)
 *
 *  1. parsePrompt       — 자연어 한 줄 → 구조화된 CampaignSpec
 *  2. recommendLayout   — CampaignSpec → Section[] (섹션 구성 + 스타일 변형)
 *  3. generateCopy      — Section + spec → 섹션별 카피 3안
 *  4. transformTone     — 기존 문안 → 지정 톤으로 변환
 *  (보너스) improveMessage — 전체 섹션 문안 AI 개선 제안
 *
 * 기존 services/ai.ts 의 callAIWithFallback (Claude → GPT 폴백) 재활용.
 *
 * 설계서: status/DM-PRO-DESIGN.md §9
 */
import { brandKitOf, brandKitRawOf } from '../brand-scope';
import { UserFacingError } from '../http-error';
import { composeVoicePrompt, voiceLearned } from '../brand-voice-prompt';
import { resolveCopyIntent } from '../copy-content-type';
import { extractJsonFromAiText } from '../ai-json';
import { claimsInventedEfficacy, dropInventedEfficacy, pairClaimsInventedEfficacy, rewriteAddsFacts, readingAddsEfficacy, EFFICACY_PROMPT_RULES, EFFICACY_REWRITE_RULE, EFFICACY_RETRY_HINT, HEADLINE_PLACEHOLDER } from '../copy-benefit-detector';
import { callAIWithFallback, getKoreanCalendar } from '../../services/ai';
// ★ 2026-07-03 DM 문안두뇌 주입 (전 채널 학습 통합 Phase 1c) — 회사 성과 DM 문안 RAG + 브랜드 키트
import { composeCopyBrain } from '../copy-prompt-composer';
// ★ 2026-07-08 행사 원문 상품 구조 추출 — 원문 실존 검증(환각 가격 차단) 공용 CT
// ★ 2026-07-16 M1 — EventBrief 구조화(요약 병목 제거) + 커버리지 게이트 + 카피 출구 가드
import {
  validateProductsAgainstEventText, type ExtractedEventProduct,
  extractEventBrief, computeBriefCoverage, copyFactsExistInText, textContainsNormalized,
  normalizeEventText, type EventBrief, type BriefCoverageItem,
} from '../event-brief';
// ★ 2026-07-13 — 상품 URL 페이지의 og:image 자동 채움 (브랜드 추출기 CT 재사용)
import { fetchProductOgImages } from './dm-brand-extractor';
// ★ 2026-10-10 한 줄 DM 강화 — 사람이 고른 몰 상품의 확정 카드 배치(CT)
import { placeLineMallCards, type LineMallCard } from '../line-mall-cards';
import { placeLineHero, placeLineLink } from '../line-materials';   // ★ 2026-10-17 한 줄 단계 모달 — 대표 사진 · 버튼 주소(코드가 놓는다)
import {
  SECTION_META, SECTION_DEFAULTS, type Section, type SectionType,
  createSection,
} from './dm-section-registry';
import type { DmBrandKit } from './dm-tokens';
// ★ 2026-07-21 브랜드 학습 통합 — one-shot 생성 시 회사 brand_kit.contact를 footer·store_info에 시드(페이지 분할 전)

import { DM_AUTO_LAYOUT, splitSectionsIntoPages, type DmLayoutMode } from './dm-page-split';
import { normalizeVisualConcept, applyVisualDirection, type VisualConcept } from './dm-visual-direction';
import { normalizeSectionChain } from './dm-section-layout';
import { mapWithConcurrency } from '../concurrency';
// ★ 2026-09-03 참조 골격 학습층(설계서 §6-1) — serving off·골격 없음이면 아래 두 import는 결과에 아무 영향이 없다.
import { getStructureSkeleton } from '../best-copy-assets';
import { AVAIL_UNKNOWN, pickVariant, resolveStructure, seedDateKey, type Avail, type StructureSource } from './dm-structure-resolve';

// ────────────── 타입 ──────────────

export type CampaignObjective = 'awareness' | 'sale' | 'retention' | 'reactivation' | 'loyalty';
export type CampaignTone = 'premium' | 'friendly' | 'urgent' | 'elegant' | 'playful';
export type CampaignIndustry = 'beauty' | 'fashion' | 'food' | 'tech' | 'luxury' | 'general';

export type CampaignSpec = {
  brand: { name: string; tone?: CampaignTone };
  objective: CampaignObjective;
  target: {
    age_range?: [number, number];
    gender?: 'F' | 'M' | 'all';
    region?: string;
    segment?: string;
  };
  benefit?: {
    type: 'discount' | 'coupon' | 'free_gift' | 'point' | 'limited_time';
    value?: string;
  };
  urgency?: {
    end_datetime?: string;
    label?: string;
  };
  personalization?: string[];
  tone: CampaignTone;
  industry?: CampaignIndustry;
  recommended_sections?: SectionType[];
};

export type CopyDraft = {
  headlines?: Array<{ style: 'direct' | 'emotional' | 'urgent'; text: string }>;
  subCopies?: string[];
  ctaLabels?: string[];
  body?: string;
  /** ★ 2026-10-24 ② 근거 없는 효능으로 뺀 수(후보 · 문장) — 결과 안내 문장의 재료(원문은 싣지 않는다) */
  efficacyDropped?: number;
};

export type ToneKey = 'direct' | 'emotional' | 'premium' | 'urgent' | 'friendly' | 'sales';
export const TONE_LABELS: Record<ToneKey, string> = {
  direct: '직관형',
  emotional: '감성형',
  premium: '고급형',
  urgent: '긴박형',
  friendly: '친절형',
  sales: '세일즈형',
};

// ────────────── 유틸: JSON 추출 ──────────────

/** AI 응답에서 첫 번째 JSON 블록을 안전하게 파싱 (D216+ — CT-86~90 공용 export) */
export function extractJson<T = unknown>(raw: string): T {
  if (!raw) throw new Error('빈 응답');
  let s = raw.trim();
  // 마크다운 코드블록 제거
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
  // JSON 블록만 추출 (첫 { ~ 마지막 })
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first < 0 || last < first) throw new Error('JSON 형식이 아닙니다: ' + s.slice(0, 120));
  const jsonStr = s.slice(first, last + 1);
  // ★ 2026-09-30 WP4 — JSON 추출은 CT 하나(ai-json · 코드펜스 · 머리말 · 문자열 안 줄바꿈 제어문자 복구 · 0630 사고 부류). 인라인 추출 정의 금지. 객체 구간은 여기서 먼저 자른다(객체만 원한다 · 종전 동작).
  try {
    return extractJsonFromAiText<T>(jsonStr);
  } catch (e: any) {
    throw new Error(`JSON 파싱 실패: ${e.message}, raw: ${jsonStr.slice(0, 200)}`);
  }
}

function extractJsonArray<T = unknown>(raw: string): T[] {
  if (!raw) return [];
  let s = raw.trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
  const first = s.indexOf('[');
  const last = s.lastIndexOf(']');
  if (first < 0 || last < first) throw new Error('JSON 배열 형식이 아닙니다');
  const jsonStr = s.slice(first, last + 1);
  return extractJsonFromAiText<T[]>(jsonStr);   // 파싱은 CT(제어문자 복구) · 배열 구간은 위에서 자른다
}

// ────────────── 1. Prompt Parser ──────────────

const PROMPT_PARSER_SYSTEM = `당신은 리테일·이커머스 마케팅 캠페인을 구조화하는 어시스턴트입니다.
사용자의 자연어 입력을 JSON 스펙으로 변환합니다.

반드시 아래 스키마로만 출력합니다 (코드블록/설명 금지):
{
  "brand": { "name": "...", "tone": "premium|friendly|urgent|elegant|playful" },
  "objective": "awareness|sale|retention|reactivation|loyalty",
  "target": {
    "age_range": [20, 30] | null,
    "gender": "F|M|all",
    "region": "서울|..." | null,
    "segment": "VIP|휴면|..." | null
  },
  "benefit": {
    "type": "discount|coupon|free_gift|point|limited_time",
    "value": "20%|5만원|..."
  } | null,
  "urgency": {
    "end_datetime": "ISO-8601 형식" | null,
    "label": "오늘 자정 마감|..." | null
  } | null,
  "personalization": ["고객명","최근구매매장","보유포인트"] | [],
  "tone": "premium|friendly|urgent|elegant|playful",
  "industry": "beauty|fashion|food|tech|luxury|general"
}

규칙:
- "오늘 자정" 같은 상대 표현은 현재 시각(UTC+9 한국) 기준으로 ISO-8601 문자열로 변환합니다.
- 브랜드명이 명시되지 않으면 name을 빈 문자열 ""로 둡니다.
- 추측하지 말 것. 정보가 없으면 해당 필드는 null 또는 기본값.
- JSON 외 다른 텍스트 절대 출력하지 마세요.`;

export async function parsePrompt(rawPrompt: string, companyId?: string): Promise<CampaignSpec> {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000).toISOString().replace('Z', '+09:00');
  // ★ 2026-09-30 WP5(D76) — 상대 표현을 날짜로 바꾸는 파서다. 시각만 주면 요일을 모델이 계산한다 → 시스템 달력을 준다.
  const userMessage = `현재 한국 시각: ${kst}
요일이 걸린 상대 표현("이번 주 토요일" · "이번 주말")은 아래 달력으로 날짜를 찾으세요. 요일을 직접 계산하지 마세요.
${getKoreanCalendar()}

입력:
${rawPrompt}

위 입력을 JSON으로 변환하세요.`;

  const text = await callAIWithFallback({
    system: PROMPT_PARSER_SYSTEM,
    userMessage,
    maxTokens: 1200,
    temperature: 0.2,
    model: 'opus',
    companyId,
    source: 'dm-parse', // ★ D227+ 종량제: 집계용(맵 미등록=0). dm-builder 묶음 안에선 자동 0
  });

  const parsed = extractJson<Partial<CampaignSpec>>(text);

  // Normalize + defaults
  const spec: CampaignSpec = {
    brand: { name: parsed.brand?.name || '', tone: parsed.brand?.tone as CampaignTone | undefined },
    objective: (parsed.objective as CampaignObjective) || 'sale',
    target: parsed.target || {},
    benefit: parsed.benefit || undefined,
    urgency: parsed.urgency || undefined,
    personalization: parsed.personalization || [],
    tone: (parsed.tone as CampaignTone) || parsed.brand?.tone || 'friendly',
    industry: (parsed.industry as CampaignIndustry) || 'general',
  };
  return spec;
}

// ────────────── 2. Layout Recommender ──────────────

/** objective별 기본 섹션 구성 (규칙 기반) */
const OBJECTIVE_TEMPLATES: Record<CampaignObjective, SectionType[]> = {
  sale:         ['header', 'hero', 'coupon', 'countdown', 'cta', 'store_info', 'footer'],
  awareness:    ['header', 'hero', 'video', 'text_card', 'cta', 'footer'],
  retention:    ['header', 'text_card', 'cta', 'sns', 'footer'],
  reactivation: ['header', 'hero', 'coupon', 'text_card', 'cta', 'footer'],
  loyalty:      ['header', 'hero', 'promo_code', 'text_card', 'cta', 'footer'],
};

/** industry → style_variant 추천 */
const INDUSTRY_VARIANT: Record<CampaignIndustry, string> = {
  beauty:  'beauty-elegant',
  fashion: 'fashion-editorial',
  food:    'food-warm',
  tech:    'default',
  luxury:  'luxury',
  general: 'default',
};

export function recommendLayout(spec: CampaignSpec): Section[] {
  const types = (spec.recommended_sections && spec.recommended_sections.length > 0)
    ? spec.recommended_sections
    : OBJECTIVE_TEMPLATES[spec.objective] || OBJECTIVE_TEMPLATES.sale;

  const variant = INDUSTRY_VARIANT[spec.industry || 'general'];

  const sections: Section[] = types.map((type, idx) => {
    const base = createSection(type, cryptoId(), idx);

    // objective별 기본값 초기 주입
    switch (type) {
      case 'header':
        (base.props as any).variant = 'logo';
        if (spec.brand.name) (base.props as any).brand_name = spec.brand.name;
        break;
      case 'hero':
        if (spec.benefit?.value) (base.props as any).headline = `${spec.benefit.value} 특별 혜택`;
        break;
      case 'coupon':
        if (spec.benefit?.type === 'discount' || spec.benefit?.type === 'coupon') {
          // ★ 2026-09-04 discount_type 주입 제거 — 읽는 쪽이 없는 고아 속성이었다(임은지 접수 · CouponEditor 주석)
          (base.props as any).discount_label = spec.benefit.value || '';
        }
        if (spec.urgency?.end_datetime) (base.props as any).expire_date = spec.urgency.end_datetime;
        break;
      case 'countdown':
        if (spec.urgency?.end_datetime) (base.props as any).end_datetime = spec.urgency.end_datetime;
        if (spec.urgency?.label) (base.props as any).urgency_text = spec.urgency.label;
        break;
      case 'cta':
        (base.props as any).buttons = [{ label: '자세히 보기', url: '', style: 'primary' }];
        break;
      case 'footer':
        (base.props as any).show_unsubscribe_link = true;
        break;
    }

    // 스타일 변형 적용 (해당 섹션이 지원하는 경우만)
    if (SECTION_META[type].supportsStyleVariants.includes(variant)) {
      base.style_variant = variant;
    }
    return base;
  });

  return sections;
}

/**
 * ★ 2026-07-21 브랜드 학습 통합 — DM 생성 시 회사 브랜드킷 연락처를 footer·store_info 빈 필드에 시드.
 * "향후 DM은 브랜드학습을 참조해 자동으로 채움"(Harold). 생성 시점 시드라 편집기·발송물이 같은 값을 봄(편집=발송·#3 파리티 유지).
 * 이미 값이 있는 필드는 덮어쓰지 않는다(사용자 입력 보존). 순수 함수(DB 접근 X) — 엔드포인트에서 brandKit 주입.
 */
export function seedBrandContact(
  sections: Section[],
  brandKit: { contact?: { phone?: string; cs_phone?: string; email?: string; website?: string; address?: string } } | null | undefined,
): Section[] {
  const c = brandKit?.contact;
  if (!c) return sections;
  return sections.map((s) => {
    if (s.type === 'footer') {
      const p = s.props as any;
      if (!p.cs_phone && c.cs_phone) return { ...s, props: { ...p, cs_phone: c.cs_phone } };
      return s;
    }
    if (s.type === 'store_info') {
      const p = s.props as any;
      const patch: Record<string, string> = {};
      if (!p.phone && c.phone) patch.phone = c.phone;
      if (!p.email && c.email) patch.email = c.email;
      if (!p.website && c.website) patch.website = c.website;
      if (!p.address && c.address) patch.address = c.address;
      return Object.keys(patch).length ? { ...s, props: { ...p, ...patch } } : s;
    }
    return s;
  });
}

// ────────────── 3. Copy Generator ──────────────

const COPY_GEN_SYSTEM = `당신은 리테일 브랜드 모바일 DM 카피라이터입니다.
브랜드/타겟/혜택/긴급성/톤을 고려해 섹션별 카피를 생성합니다.

제약:
- 한국어만 사용
- 이모지 사용 금지. 발행물의 절제된 톤을 깨뜨린다. 장식이 필요하면 문장과 단어 선택으로 표현 (2026-07-02 디자인 v2 카피 규율)
- 느낌표 최대 1개
- (광고)·무료수신거부·080 번호 같은 발송 표기를 카피에 절대 넣지 않는다. 발송 시스템이 설정값으로 별도 합성
- 브랜드명을 카피 본문에 직접 삽입하지 않음 (브랜드 영역은 별도)
- 과장 표현("반드시 성공", "무조건") 금지
- 개인화 변수는 %고객명% 같은 형태 유지
- 구체 혜택 수치(20%, 5만원, 1+1, 무료배송, 쿠폰 금액, 사은품, 당첨 인원, 남은 수량 등) 절대 생성 금지. 회사가 직접 채울 자리이므로 비워 둔다
- 모르는 사실(상품명·가격·일정·수량)을 지어내지 않는다. 구조와 분위기만 카피로 표현
${EFFICACY_PROMPT_RULES}
- JSON 외 다른 텍스트 출력 금지`;

/** ★ 2026-07-16 M1 — 카피 생성에 행사 원문·브리프를 직투입하는 컨텍스트 (요약 병목 제거) */
export interface EventCopyContext {
  raw: string;
  brief?: EventBrief | null;
}

/**
 * ★ 2026-09-26 한줄로 V2 R1-29 — DM 문안두뇌(회사 성과 문안 RAG + 브랜드 키트) 덧붙임 문자열. 실패하면 ''(기본 프롬프트로 진행).
 * 원스텝 생성은 루프 앞에서 한 번 만들어 섹션마다 넘긴다(옛: 섹션 수만큼 같은 조회를 반복).
 */
/** ★ 2026-12-16 C190 brandUserId = 브랜드 주인(업종 = 그 계정 범위 · 없으면 null = 회사 값) */
export async function resolveDmCopyBrainSuffix(companyId: string | undefined, brandUserId: string | null): Promise<string> {
  if (!companyId) return '';
  try {
    const brain = await composeCopyBrain({ companyId, userId: brandUserId, channels: ['DM'], isAd: true });
    return brain.promptSuffix || '';
  } catch (err) {
    console.warn('[copy-brain] DM generateCopy 주입 실패 — 기본 프롬프트로 진행:', (err as Error)?.message);
    return '';
  }
}

/**
 * @param humanGround ★ 2026-10-24 ② 효능 근거 = 사람이 보고 남긴 글(한 줄 · 행사 원문 · 브랜드 · 상품 이름). 없으면 행사 원문.
 *   specSummary(parsePrompt 의 AI 요약)는 효능 근거가 아니다(자기 참조).
 */
/** ★ 2026-12-16 C190 brandUserId = 브랜드 주인(목소리 꼴 칸 대표전화 = 그 계정 범위 · 부르는 곳 = oneShotGenerate 하나가 요청 계정을 넘긴다) */
export async function generateCopy(spec: CampaignSpec, section: Section, companyId?: string, eventContext?: EventCopyContext, copyBrainSuffix?: string, humanGround?: string, brandUserId: string | null = null): Promise<CopyDraft> {
  const specSummary = JSON.stringify({
    brand: spec.brand.name,
    objective: spec.objective,
    target: spec.target,
    benefit: spec.benefit,
    urgency: spec.urgency?.label,
    tone: spec.tone,
    industry: spec.industry,
    personalization: spec.personalization,
  });

  let sectionHint = '';
  let schema = '';

  switch (section.type) {
    case 'hero':
      sectionHint = '히어로 섹션의 메인 헤드라인 3안 + 서브카피 1개를 생성';
      schema = `{
  "headlines": [
    { "style": "direct", "text": "18자 이내" },
    { "style": "emotional", "text": "18자 이내" },
    { "style": "urgent", "text": "18자 이내" }
  ],
  "subCopies": ["30자 이내"]
}`;
      break;
    case 'text_card':
      sectionHint = '텍스트 카드의 헤드라인 + 본문(2~3문장)을 생성';
      schema = `{
  "headlines": [{ "style": "direct", "text": "15자 이내" }],
  "body": "본문 2~3문장"
}`;
      break;
    case 'cta':
      sectionHint = 'CTA 버튼 라벨 3안을 생성';
      schema = `{ "ctaLabels": ["10자 이내", "10자 이내", "10자 이내"] }`;
      break;
    case 'coupon':
      sectionHint = '쿠폰 강조 문구(discount_label)와 사용 조건 1줄';
      schema = `{
  "headlines": [{ "style": "direct", "text": "15자 이내" }],
  "body": "사용 조건 1줄"
}`;
      break;
    case 'countdown':
      sectionHint = '카운트다운 상단 긴급 문구 3안';
      schema = `{ "headlines": [
  { "style": "urgent", "text": "10자 이내" },
  { "style": "direct", "text": "10자 이내" },
  { "style": "emotional", "text": "10자 이내" }
] }`;
      break;
    case 'promo_code':
      sectionHint = '프로모션 코드 상단 설명 + 사용법 1줄';
      schema = `{
  "headlines": [{ "style": "direct", "text": "15자 이내" }],
  "body": "사용법 1줄"
}`;
      break;
    case 'footer':
      sectionHint = '유의사항 2~3줄 (법정 안내 톤)';
      schema = `{ "body": "유의사항 2~3줄 (줄바꿈 \\n)" }`;
      break;
    // D216+ 신규 인터랙션·시각 섹션 — 제목/질문/안내 골격만 생성, 구체 혜택·숫자는 비워 둔다
    case 'product_carousel':
    case 'gallery':
    case 'reviews':
    case 'survey':
      sectionHint = `${SECTION_META[section.type].label} 섹션의 제목 1개 (상품명·가격·할인·수량 등 구체 숫자 절대 포함 금지)`;
      schema = `{ "headlines": [{ "style": "direct", "text": "14자 이내" }] }`;
      break;
    case 'poll':
      sectionHint = '투표 질문 1개 (찬반/선호를 묻는 중립적 질문, 혜택 약속 금지)';
      schema = `{ "headlines": [{ "style": "direct", "text": "질문 24자 이내" }] }`;
      break;
    case 'lucky_draw':
      sectionHint = '추첨 이벤트 제목 + 참여 안내 1줄 (경품명·당첨 인원·혜택 숫자 절대 생성 금지)';
      schema = `{ "headlines": [{ "style": "emotional", "text": "14자 이내" }], "body": "참여 안내 1줄" }`;
      break;
    case 'email_capture':
      sectionHint = '이메일 수집 헤드라인 + 안내 1줄 (할인율·쿠폰·금액 등 구체 혜택 절대 생성 금지)';
      schema = `{ "headlines": [{ "style": "direct", "text": "16자 이내" }], "body": "안내 1줄" }`;
      break;
    case 'limited_quantity':
      sectionHint = '선착순 한정 섹션 제목 1개 (남은 수량·할인 숫자 절대 포함 금지)';
      schema = `{ "headlines": [{ "style": "urgent", "text": "14자 이내" }] }`;
      break;
    case 'instant_coupon':
      sectionHint = '즉시 쿠폰 섹션의 짧은 라벨 1개 (할인율·금액 등 구체 혜택 숫자 절대 생성 금지)';
      schema = `{ "headlines": [{ "style": "direct", "text": "12자 이내" }] }`;
      break;
    case 'header':
      return {}; // 헤더는 브랜드명/로고 위주라 AI 생성 제외
    default:
      return {}; // video/store_info/sns/slideshow 등은 AI 생성 대상 아님
  }

  // ★ 2026-07-16 M1 — 행사 원문+구조 브리프 직투입: 카피가 원문 사실(기간·품목별 혜택·유의사항)을
  //   그대로 인용할 수 있게 한다. 요약(spec)만 주던 병목이 "상품 카탈로그만 반영"의 근본이었다.
  const rawEvent = eventContext?.raw ? String(eventContext.raw).slice(0, 6000) : '';
  const briefSummary = eventContext?.brief
    ? JSON.stringify({
        event_name: eventContext.brief.event_name,
        period: eventContext.brief.period_raw,
        benefits: eventContext.brief.benefits.map((b) => (b.target ? `${b.target}: ${b.content}` : b.content)),
        notices: eventContext.brief.notices,
        place: eventContext.brief.place,
      })
    : '';
  const eventBlock = rawEvent
    ? `\n\n[행사 원문: 사용자가 직접 적은 사실. 카피는 이 원문에 근거해 작성]\n${rawEvent}\n${briefSummary ? `\n[구조 요약]\n${briefSummary}\n` : ''}
[원문 사용 규칙]
- 원문에 적힌 행사명·기간·혜택·조건·수치는 원문 그대로 인용해 이 섹션의 역할에 맞게 적극 반영
- 원문에 없는 수치·혜택·사실 생성은 여전히 절대 금지`
    : '';

  const userMessage = `캠페인 스펙: ${specSummary}${eventBlock}

${sectionHint}

아래 JSON 스키마로만 응답:
${schema}`;

  // ★ 2026-07-03 문안두뇌 주입 — 회사 성과 DM 문안 RAG + 브랜드 키트(시그니처·슬로건·금지어)를 시스템에 덧붙임.
  //   companyId 있을 때만, 실패해도 기본 프롬프트로 그대로 생성(생성 무영향). isAd=true(DM=판촉 기본).
  // ★ 2026-07-16 M1 — 행사 원문이 있으면 "원문 기재 수치 인용 허용" 예외를 명시 (임의 생성 금지는 유지)
  let genSystem = rawEvent
    ? COPY_GEN_SYSTEM + '\n- 예외: [행사 원문]에 사용자가 직접 적은 혜택·수치·상품명·기간은 원문 그대로 인용해 반영한다 (원문에 없는 수치는 여전히 금지)'
    : COPY_GEN_SYSTEM;
  // ★ 2026-09-26 한줄로 V2 R1-29 — 호출부가 미리 만든 값을 넘기면 다시 읽지 않는다(원스텝 = 한 번). 안 넘기면 지금처럼 읽는다.
  // ★ 1216 C190 접미어 없이 부른 길도 받은 주인 칸(brandUserId · 없으면 null = 회사 값)으로 읽는다
  const brainSuffix = copyBrainSuffix !== undefined ? copyBrainSuffix : await resolveDmCopyBrainSuffix(companyId, brandUserId);
  if (brainSuffix) genSystem = genSystem + brainSuffix;

  // ★ 2026-10-28 AI 메모리 설계 K11-1 · K11-2 — DM 생성 = 쓰기 · 페이지 글이라 말투 · 호칭 · 맺음만 · DM = 판촉 기본(광고)
  genSystem = (await composeVoicePrompt({
    companyId, brandUserId, producer: 'dm-generate', mode: 'write', scope: 'tone', kind: resolveCopyIntent({ inputType: rawEvent ? 'promo' : null, isAd: true }).kind, basePrompt: genSystem,
  })).system;

  // ★ 2026-10-24 ② 「1회 생성」 = 부르기 + 혜택 출구 가드 + 효능 거름(재생성 결과도 같은 거름을 지난다)
  const effGround = humanGround !== undefined ? humanGround : rawEvent;
  const runOnce = async (retryHint: string): Promise<{ draft: CopyDraft; headlinesLost: boolean; dropped: number }> => {
    const text = await callAIWithFallback({
      system: retryHint ? `${genSystem}\n- 다시 쓰기: ${retryHint}` : genSystem,
      userMessage,
      maxTokens: 800,
      temperature: 0.8,
      model: 'opus',
      companyId,
      source: 'dm-copy', // ★ D227+ 종량제: 집계용(맵 미등록=0). dm-builder 묶음 안에선 자동 0
    });
    const draft = extractJson<CopyDraft>(text);
    // ★ 2026-07-16 M1 출구 가드 — 원문 투입 시 카피의 혜택·수치 토큰은 전부 원문에 실존해야 한다.
    //   지시(프롬프트)는 확률적으로 뚫린다 — 보장은 출구에서 코드가 한다 (0706 Liquid 사고 원칙).
    //   위반 필드만 버리고 나머지는 유지(전체 실패 X — 빈 필드는 기존 placeholder 규칙).
    // ★ 2026-09-30 WP2 — 행사 원문이 없을 때도 같은 출구 가드. 근거 = 캠페인 스펙(사용자 요청에서 뽑은 혜택 · 대상 · 목적).
    //   옛: 원문이 없으면 "구체 혜택 수치 생성 금지" 지시뿐이라 지어낸 수치가 그대로 나갈 수 있었다.
    const factGround = rawEvent || specSummary;
    const d: any = draft;
    if (Array.isArray(d.headlines)) d.headlines = d.headlines.filter((h: any) => copyFactsExistInText(h?.text, factGround));
    if (Array.isArray(d.subCopies)) d.subCopies = d.subCopies.filter((s: any) => copyFactsExistInText(s, factGround));
    if (Array.isArray(d.ctaLabels)) d.ctaLabels = d.ctaLabels.filter((l: any) => copyFactsExistInText(l, factGround));
    if (d.body && !copyFactsExistInText(d.body, factGround)) d.body = '';
    // ★ 2026-10-24 세 채널 구조체크 ② — 근거 없는 효능(근거 = 사람 글 · 판정 = copy-benefit-detector 효능 절)
    //   후보 = 걸린 후보만 버림 · 본문 = 문장 빼기(다 빠지면 직접 채울 자리) · 첫 헤드라인 + 본문 = 문장 경계로 이어 읽기
    let dropped = 0;
    const keep = <T,>(arr: T[], textOf: (x: T) => string): T[] => {
      const out = arr.filter((x) => !claimsInventedEfficacy(textOf(x), effGround));
      dropped += arr.length - out.length;
      return out;
    };
    const hadHeadlines = Array.isArray(d.headlines) && d.headlines.length > 0;
    if (Array.isArray(d.headlines)) d.headlines = keep(d.headlines, (h: any) => String(h?.text || ''));
    if (Array.isArray(d.subCopies)) d.subCopies = keep(d.subCopies, (x: any) => String(x || ''));
    if (Array.isArray(d.ctaLabels)) d.ctaLabels = keep(d.ctaLabels, (x: any) => String(x || ''));
    if (d.body) {
      const r = dropInventedEfficacy(String(d.body), effGround);
      dropped += r.dropped.length;
      d.body = r.text;
    }
    if (Array.isArray(d.headlines) && d.headlines.length > 0 && d.body) {
      const ok = d.headlines.findIndex((h: any) => !pairClaimsInventedEfficacy(String(h?.text || ''), String(d.body), effGround));
      if (ok < 0) { dropped += d.headlines.length; d.headlines = []; }
      else if (ok > 0) d.headlines = [d.headlines[ok], ...d.headlines.filter((_: any, i: number) => i !== ok)];
    }
    // ★ Codex 1R — 히어로 = 첫 헤드라인 + 부제를 이어 읽는다 · 걸린 부제 후보만 버린다(부제 = 비워도 되는 칸)
    if (Array.isArray(d.headlines) && d.headlines.length > 0 && Array.isArray(d.subCopies)) {
      const head = String(d.headlines[0]?.text || '');
      const kept = d.subCopies.filter((x: any) => !pairClaimsInventedEfficacy(head, String(x || ''), effGround));
      dropped += d.subCopies.length - kept.length;
      d.subCopies = kept;
    }
    return { draft, headlinesLost: hadHeadlines && (!Array.isArray(d.headlines) || d.headlines.length === 0) && dropped > 0, dropped };
  };
  let r = await runOnce('');
  // 헤드라인 후보가 효능으로 다 빠졌을 때만 이 섹션을 한 번 다시 만든다(묶음 안 · 고객 차감 0)
  // 안내 수 = 쓰는 결과에서 뺀 곳만(버린 1회차는 세지 않는다 · 1025 렌더 검사 = 인앱이 두 회차를 합쳐 부풀었다 · 같은 규칙)
  if (r.headlinesLost) r = await runOnce(EFFICACY_RETRY_HINT);
  if (r.headlinesLost && section.type !== 'cta') {
    // 그래도 없으면 직접 채울 자리(버튼 섹션은 기본 라벨 「자세히 보기」가 남는다 · 말없이 빈 헤드라인 0)
    (r.draft as any).headlines = [{ style: 'direct', text: HEADLINE_PLACEHOLDER }];
  }
  r.draft.efficacyDropped = r.dropped;
  return r.draft;
}

// ────────────── 5. Improve Message (전체 섹션) ──────────────

/** 섹션당 남기는 개선 제안 상한(부분 수락 조합 검사 = 2^n · 섹션 칸은 4개 안팎) */
const IMPROVE_KEEP_PER_SECTION = 6;
/**
 * DM 섹션 글 칸의 화면 표시 순서(dm-section-renderer 의 변형 전부를 읽어 확인 · 변형은 편집기에서 바뀌므로 그 타입의 순서 **전부**를 본다).
 *   히어로 = 제목 → 부제(5 변형 같음) · 텍스트 카드 = 태그 → 제목 → 본문(classic · lead · framed) · 인용형(quote) = 제목 → 본문 → 태그(★ Codex 5R).
 *   소비처 = improveMessage(부분 조합 이어 읽기) · sales-outreach-produce sanitizeDmCopyBenefits(AI 영업 · 고객 입구 거름). 표에 없는 타입 = 칸끼리 잇지 않는다.
 */
export const DM_READING_ORDERS: Partial<Record<string, ReadonlyArray<readonly string[]>>> = {
  hero: [['headline', 'sub_copy']],
  text_card: [['tag', 'headline', 'body'], ['headline', 'body', 'tag']],
};

const IMPROVE_SYSTEM = `당신은 리테일 DM 카피 편집자입니다.
여러 섹션의 카피를 받아 다음 기준으로 개선안을 제시합니다:
- 문구 더 짧게 정리
- 전환 유도 강화
- CTA 더 강하게
- 혜택 강조 순서 개선
- 너무 장황한 문구 축약
- 반복 표현 제거
${EFFICACY_REWRITE_RULE}

출력 JSON:
{ "suggestions": [
  { "section_id": "...", "field": "headline|body|cta_label|...", "before": "...", "after": "...", "reason": "짧은 이유" }
] }

개선이 필요 없는 항목은 포함하지 않음. JSON 외 다른 텍스트 금지.`;

export type ImprovementSuggestion = {
  section_id: string;
  field: string;
  before: string;
  after: string;
  reason: string;
};

/** ★ 2026-12-16 C190 brandUserId = 요청 계정(목소리 꼴 칸 대표전화 = 그 계정 범위) */
export async function improveMessage(sections: Section[], brandKit: DmBrandKit | undefined, companyId: string | undefined, brandUserId: string | null): Promise<{ suggestions: ImprovementSuggestion[]; rejected: number }> {
  // AI가 분석 가능한 섹션만 추려 페이로드 축소
  const payload = sections
    .filter((s) => SECTION_META[s.type].aiAware && s.visible && !s.ai_locked)
    .map((s) => ({
      section_id: s.id,
      type: s.type,
      props: extractEditableFields(s),
    }));

  if (payload.length === 0) return { suggestions: [], rejected: 0 };

  // ★ 2026-10-28 K13-6 — 목소리 회사 = 브랜드킷 톤 칩 대신 배운 목소리(아래 목소리 CT) · 아니면 지금처럼 톤 칩
  const toneLine = (await voiceLearned(companyId)) ? '' : `브랜드 톤: ${brandKit?.tone || 'friendly'}

`;
  const userMessage = `${toneLine}현재 섹션 카피:
${JSON.stringify(payload, null, 2)}

개선 제안 JSON.`;

  // ★ 2026-10-28 K11-1 — DM 개선 = 고치기(예시 0 · 원문 꼴 유지) · 말투만
  const { system: improveSystem } = await composeVoicePrompt({
    companyId, brandUserId, producer: 'dm-improve', mode: 'rewrite', scope: 'tone', kind: resolveCopyIntent({ isAd: true }).kind, basePrompt: IMPROVE_SYSTEM,
  });
  const raw = await callAIWithFallback({
    system: improveSystem,
    userMessage,
    maxTokens: 1800,
    temperature: 0.5,
    model: 'opus',
    companyId,
    source: 'dm-improve', // ★ D227+ 종량제: 집계용(맵 미등록=0)
  });
  const parsed = extractJson<{ suggestions?: ImprovementSuggestion[] }>(raw);
  // ★ 2026-09-30 WP2 — 개선은 표현만. 고치기 전 글에 없던 숫자 · 혜택 값이 고친 글에 생긴 제안은 뺀다.
  // ★ 2026-10-24 세 채널 구조체크 ② — 판정 = rewriteAddsFacts(숫자 ∥ 혜택 ∥ 효능) · 근거 = **요청 sections 의 실제 칸 값**
  //   (옛: AI 가 돌려준 sg.before 를 근거로 써 자기 참조였다 · 화면은 after 를 그 칸에 그대로 넣는다). 화면 비교의 「전」도 실제 값으로 싣는다.
  //   ★ Codex 1R — 판정 단위 = 그 섹션의 칸 전부(바뀐 칸 + 그대로 둔 칸을 고객이 이어 읽는다).
  //   ★ Codex 2R — 사람은 제안을 골라 받는다 → 그 섹션에 남긴 제안의 **모든 부분 조합** + 이 제안이 걸리지 않아야 남긴다
  //     (새 제안을 더할 때 그것을 포함한 조합만 보면 귀납으로 전 조합이 덮인다 · 섹션당 남기는 제안 상한 = IMPROVE_KEEP_PER_SECTION).
  const byId = new Map(sections.map((s) => [s.id, s]));
  const kept = new Map<string, Array<{ field: string; after: string }>>();   // 섹션 id → 남긴 제안(순서 = 화면이 적용하는 순서)
  //   ★ Codex 3R · 4R · 5R — 이어 읽기는 **화면 표시 순서를 확인한 섹션**만(DM_READING_ORDERS · 변형마다의 순서 전부 · 빈 칸을 채우는 제안도 제자리) · 편집 칸 표는 표시 순서가 아니다
  //     (머리글은 변형마다 보이는 칸이 다르다). 숫자 · 혜택 · 칸 하나의 효능 = 그 칸의 실제 값 대비 rewriteAddsFacts(지금 계약).
  const partsOf = (order: readonly string[], f: Record<string, unknown>) => order.map((k) => f[k]).filter((v): v is string => typeof v === 'string');
  let rejected = 0;
  const suggestions: ImprovementSuggestion[] = [];
  for (const sg of parsed.suggestions || []) {
    const sec = byId.get(String(sg?.section_id || ''));
    if (!sec) { rejected += 1; continue; }
    const fields = extractEditableFields(sec);
    const field = String(sg?.field || '');
    const actual = typeof fields[field] === 'string' ? String(fields[field]) : '';
    const after = String(sg?.after || '');
    if (rewriteAddsFacts(after, actual || JSON.stringify(fields))) { rejected += 1; continue; }
    const orders = DM_READING_ORDERS[sec.type];
    if (orders) {
      const prev = kept.get(sec.id) || [];
      if (prev.length >= IMPROVE_KEEP_PER_SECTION) continue;   // 상한 넘는 제안은 싣지 않는다(고객 글을 바꾸지 않음 · 조합 검사 2^n 상한)
      let bad = false;
      for (let mask = 0; mask < (1 << prev.length) && !bad; mask++) {
        const state: Record<string, unknown> = { ...fields };
        prev.forEach((p, i) => { if (mask & (1 << i)) state[p.field] = p.after; });
        state[field] = after;
        bad = orders.some((order) => readingAddsEfficacy(partsOf(order, state), partsOf(order, fields)));
      }
      if (bad) { rejected += 1; continue; }
      kept.set(sec.id, [...prev, { field, after }]);
    }
    suggestions.push(actual ? { ...sg, before: actual } : sg);
  }
  return { suggestions, rejected };
}

// ────────────── 내부 헬퍼 ──────────────

function cryptoId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `sec-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 섹션에서 AI가 편집할 수 있는 텍스트 필드만 추출 */
function extractEditableFields(section: Section): Record<string, unknown> {
  const p = section.props as any;
  const type = section.type;
  const out: Record<string, unknown> = {};
  for (const k of DM_EDITABLE_TEXT_KEYS[type] || []) {
    if (p[k] !== undefined && p[k] !== null && p[k] !== '') out[k] = p[k];
  }
  return out;
}

/** 섹션 타입별 AI 편집 가능 텍스트 prop 목록 (★ 2026-09-05 export : 아웃리치 DM 혜택 차단이 같은 표를 쓴다 · 값 무변경) */
export const DM_EDITABLE_TEXT_KEYS: Record<SectionType, string[]> = {
  // 옛 11
  header:     ['event_title', 'discount_label'],
  hero:       ['headline', 'sub_copy'],
  coupon:     ['discount_label', 'usage_condition'],
  countdown:  ['urgency_text'],
  text_card:  ['tag', 'headline', 'body'],
  cta:        ['buttons'],
  video:      ['caption'],
  store_info: [],
  sns:        [],
  promo_code: ['description', 'instructions', 'cta_label'],
  footer:     ['notes'],
  // D216+ 신규 16 — AI 편집 가능 텍스트 필드
  product_carousel:  ['title'],
  gallery:           ['title'],
  slideshow:         [],
  tab_cards:         [],
  poll:              ['question'],
  survey:            ['title', 'completion_reward_text'],
  email_capture:     ['headline', 'description', 'reward_description', 'success_text'],
  click_rewards:     ['reward_description'],
  lucky_draw:        ['title', 'description'],
  roulette:          [],
  instant_coupon:    ['coupon_label', 'discount_description', 'conditions', 'usage_instructions'],
  limited_quantity:  ['title', 'description'],
  youtube_embed:     [],
  instagram_embed:   [],
  map_store_locator: [],
  reviews:           ['title'],
  tpl:               [],   // ★ 1206 §26-4 템플릿 블록 = 칸 표(dm-template-blocks)로만 고침 · AI 다듬기 대상 아님
};

// ────────────── Compatibility: 사용되지 않는 SECTION_DEFAULTS import 방지 ──────────────
void SECTION_DEFAULTS;

// ────────────── D216+ One-Shot AI 생성 (parsePrompt + recommendLayout + generateCopy 통합) ──────────────

import { randomUUID } from 'crypto';

/** 빠른 시작 12 시나리오 → 섹션 chain 매핑 */
const SCENARIO_MAP: Record<string, { sections: SectionType[]; toneHint: CampaignTone; objective: CampaignObjective }> = {
  '신상품 출시':   { sections: ['header', 'hero', 'product_carousel', 'cta', 'footer'], toneHint: 'premium',  objective: 'sale' },
  '시즌 세일':     { sections: ['header', 'countdown', 'coupon', 'cta', 'footer'],      toneHint: 'urgent',   objective: 'sale' },
  '추첨 이벤트':   { sections: ['header', 'hero', 'lucky_draw', 'cta', 'footer'],       toneHint: 'playful',  objective: 'awareness' },
  '매장 안내':     { sections: ['header', 'hero', 'map_store_locator', 'store_info', 'footer'], toneHint: 'friendly', objective: 'loyalty' },
  '설문 + 보상':   { sections: ['header', 'survey', 'instant_coupon', 'footer'],        toneHint: 'friendly', objective: 'retention' },
  '신규 환영':     { sections: ['header', 'hero', 'email_capture', 'cta', 'footer'],    toneHint: 'friendly', objective: 'awareness' },
  '룰렛 이벤트':   { sections: ['header', 'roulette', 'cta', 'footer'],                 toneHint: 'playful',  objective: 'awareness' },
  '갤러리 룩북':   { sections: ['header', 'hero', 'gallery', 'product_carousel', 'cta', 'footer'], toneHint: 'premium',  objective: 'sale' },
  '리뷰 모음':     { sections: ['header', 'hero', 'reviews', 'cta', 'footer'],          toneHint: 'friendly', objective: 'retention' },
  '선착순 한정특가': { sections: ['header', 'countdown', 'limited_quantity', 'coupon', 'cta', 'footer'], toneHint: 'urgent', objective: 'sale' },
  '실시간 투표':   { sections: ['header', 'hero', 'poll', 'cta', 'footer'],             toneHint: 'playful',  objective: 'awareness' },
  'VIP 초대':      { sections: ['header', 'hero', 'promo_code', 'text_card', 'cta', 'store_info', 'footer'], toneHint: 'premium', objective: 'loyalty' },
};

export interface OneShotResult {
  spec: CampaignSpec;
  sections: Section[];
  brandKit: Partial<DmBrandKit>;
  scenario?: string;
  layoutMode: DmLayoutMode;
  pages: Section[][];
  /** ★ 2026-07-16 M1 — 행사 원문 구조 브리프 (행사문 입력 시에만) */
  brief?: EventBrief;
  /** ★ 2026-07-16 M1 — 반영 커버리지 (missing = 보강 후에도 미반영 — 숨기지 않고 사용자에게 표시) */
  coverage?: { missing: BriefCoverageItem[] };
  /** ★ 2026-09-03 참조 골격 — 구성이 어디서 왔는가(근거 패널이 지어내지 않게). 참조 골격을 쓴 경우에만 실린다. */
  structureSource?: { source: StructureSource; skeletonId: string; chainIdx: number; variant: 'media' | 'catalog'; removed: SectionType[] };
  /** ★ 2026-10-24 ② 근거 없는 효능으로 뺀 수(섹션 합) — 라우트가 결과 안내 문장(efficacyNote)으로 싣는다 */
  efficacyDropped?: number;
}

// ────────────── ★ 2026-07-16 M1 — 브리프 → 섹션 결정적 주입/보강 (순수 — 계약 테스트 고정) ──────────────

/** 섹션 사실 직렬화 — 커버리지 판정 대상 텍스트 */
export function sectionsFactText(sections: Section[]): string {
  return JSON.stringify(sections.map((s) => s.props));
}

/**
 * 브리프의 확정 사실을 섹션 props에 결정적으로 주입 (빈 곳만 — AI 카피가 채운 값은 보존).
 * 카운트다운·쿠폰 기간, 헤더 브랜드/행사명, 푸터 유의사항, CTA 잔여 링크(상품에 배정 안 된 URL).
 */
export function applyBriefToSections(sections: Section[], brief: EventBrief): Section[] {
  const productLinks = new Set(brief.products.map((p) => p.link_url).filter(Boolean));
  const leftoverLink = brief.links.find((l) => !productLinks.has(l));
  return sections.map((s) => {
    const p: any = { ...(s.props as any) };
    if (s.type === 'header') {
      if (brief.brand && !p.brand_name) p.brand_name = brief.brand;
      if (brief.event_name && !p.event_title) p.event_title = brief.event_name;
    }
    if (s.type === 'hero' && brief.event_name && !String(p.headline || '').trim()) {
      p.headline = brief.event_name;
    }
    if (s.type === 'countdown' && brief.period_end && !p.end_datetime) {
      p.end_datetime = `${brief.period_end}T23:59:59+09:00`;
    }
    if (s.type === 'coupon' && brief.period_end && !p.expire_date) {
      p.expire_date = brief.period_end;
    }
    if (s.type === 'footer' && brief.notices.length > 0) {
      const cur = String(p.notes || '');
      const add = brief.notices.filter((n) => !textContainsNormalized(cur, n));
      if (add.length > 0) p.notes = [cur, ...add].filter(Boolean).join('\n');
    }
    if (s.type === 'cta' && leftoverLink && Array.isArray(p.buttons) && p.buttons.length > 0 && !p.buttons[0]?.url) {
      p.buttons = [{ ...p.buttons[0], url: leftoverLink }, ...p.buttons.slice(1)];
    }
    return { ...s, props: p };
  });
}

/**
 * 커버리지 미반영분 결정적 보강 — 원문 실존 검증 통과분을 "원문 그대로" 텍스트 카드/푸터에 인용.
 * (AI 재생성이 아니라 결정적 인용 = 보강 자체가 또 빗나갈 수 없다. 남는 항목은 정직하게 missing으로.)
 */
export function repairBriefCoverage(sections: Section[], brief: EventBrief, missing: BriefCoverageItem[]): Section[] {
  const benefitLines = missing.filter((m) => m.kind === 'benefit')
    // ★ Codex 1R — 커버리지 라벨이 "target — content" 합성형이 될 수 있어 양쪽 형식으로 매칭
    .map((m) => brief.benefits.find((b) => {
      const composed = b.target ? `${b.target}: ${b.content}` : b.content;
      const key = m.label.slice(0, 30);
      return composed.startsWith(key) || b.content.startsWith(key);
    }) || null)
    .filter(Boolean)
    .map((b) => (b!.target ? `${b!.target}: ${b!.content}` : `${b!.content}`));
  const periodMissing = missing.some((m) => m.kind === 'period') && (brief.period_raw || brief.period_end);
  const noticeLines = missing.filter((m) => m.kind === 'notice')
    .map((m) => brief.notices.find((n) => n.startsWith(m.label.slice(0, 30))))
    .filter(Boolean) as string[];

  if (benefitLines.length === 0 && !periodMissing && noticeLines.length === 0) return sections;

  let out = sections.map((s) => ({ ...s, props: { ...(s.props as any) } }));

  // 유의사항 → 푸터 (없으면 아래 텍스트 카드로 합류)
  let noticesLeft = [...noticeLines];
  const footer = out.find((s) => s.type === 'footer');
  if (footer && noticesLeft.length > 0) {
    const p: any = footer.props;
    p.notes = [String(p.notes || ''), ...noticesLeft].filter(Boolean).join('\n');
    noticesLeft = [];
  }

  // 혜택·기간(+잔여 유의사항) → 기존 text_card에 합류, 없으면 신설(히어로 뒤/없으면 맨 앞)
  const bodyLines = [
    ...benefitLines.map((l) => `• ${l}`),
    ...(periodMissing ? [`기간: ${brief.period_raw || brief.period_end}`] : []),
    ...noticesLeft.map((l) => `※ ${l}`),
  ];
  if (bodyLines.length > 0) {
    const card = out.find((s) => s.type === 'text_card');
    if (card) {
      const p: any = card.props;
      p.body = [String(p.body || ''), ...bodyLines].filter(Boolean).join('\n');
    } else {
      const heroIdx = out.findIndex((s) => s.type === 'hero');
      const insertAt = heroIdx >= 0 ? heroIdx + 1 : 0;
      const fresh = createSection('text_card', cryptoId(), insertAt);
      (fresh.props as any).headline = brief.event_name || '행사 안내';
      (fresh.props as any).body = bodyLines.join('\n');
      out = [...out.slice(0, insertAt), fresh, ...out.slice(insertAt)].map((s, i) => ({ ...s, order: i }));
    }
  }
  return out;
}

// ────────────── 행사 원문 상품 구조 추출 (2026-07-08) ──────────────

const PRODUCT_EXTRACT_SYSTEM = `당신은 행사 원문에서 상품 정보를 구조화하는 파서입니다.
원문에 명시된 상품만 추출합니다. 원문에 없는 상품·가격·할인 창작 절대 금지.

규칙:
- name = 상품명 (원문 표기 그대로, 앞뒤 라벨 정리만 허용)
- price = 정가 (원문 숫자 그대로, 콤마 제거한 정수)
- discount_price = 할인가 (원문에 있을 때만), discount_rate = 할인율 % (원문에 있을 때만)
- link_url = 그 상품 블록에 붙은 URL (원문에 있을 때만, 원문 글자 그대로). URL 창작·축약·변형 절대 금지. 없으면 생략
- 가격이 하나만 적힌 상품은 price에 넣고 discount_price 생략
- 가격이 전혀 없는 상품·상품이 없는 원문 = 빈 배열

JSON만 출력:
{ "products": [{ "name": "상품명", "price": 0, "discount_price": 0, "discount_rate": 0, "link_url": "https://..." }] }`;

/**
 * 행사 원문 → 상품 목록 추출 + 원문 실존 기계 검증(validateProductsAgainstEventText).
 * 검증 탈락/파싱 실패 = 빈 배열 (호출부는 placeholder 유지 — 생성 흐름 무영향).
 */
export async function extractEventProducts(sourceText: string, companyId?: string): Promise<ExtractedEventProduct[]> {
  const text = String(sourceText || '').trim();
  if (!text) return [];
  try {
    const raw = await callAIWithFallback({
      system: PRODUCT_EXTRACT_SYSTEM,
      userMessage: `[행사 원문]\n${text.slice(0, 4000)}\n\n위 원문에서 상품 목록을 JSON으로 추출하세요.`,
      maxTokens: 2000,
      temperature: 0,
      model: 'sonnet',
      companyId,
      source: 'dm-product-extract', // 종량제: 맵 미등록=0 — dm-ai-generate 묶음 안 집계만
    });
    const parsed = extractJson<{ products?: unknown[] }>(raw);
    return validateProductsAgainstEventText(parsed?.products, text);
  } catch (err) {
    console.warn('[extractEventProducts] 추출 실패 — 빈 배열 폴백:', (err as any)?.message);
    return [];
  }
}

/**
 * 자연어 한 줄 OR 시나리오명 → 완성된 sections[] + brandKit 통합 생성.
 *
 * 흐름:
 *   1. scenario 영역 지정 시 = SCENARIO_MAP 매핑 활용 (섹션 chain 강제 + 톤 hint)
 *   2. scenario 영역 X = parsePrompt → spec.recommended_sections 영역 활용
 *   3. recommendLayout → 옛 영역 정합 (다만 scenario 강제 시 = override)
 *   4. 섹션별 generateCopy → 섹션 props 자동 매핑
 *   5. 완성된 Section[] + brandKit 반환
 */
/** ★ 2026-09-26 한줄로 V2 R1-29 — 원스텝 DM 섹션 카피 AI 동시 호출 상한 */
const DM_ONESHOT_COPY_CONCURRENCY = 3;

export async function oneShotGenerate(opts: {
  prompt: string;
  scenario?: string;
  brandName?: string;
  companyId?: string; // ★ D227+ 종량제: 묶음 집계용 — 내부 parse/copy에 전파
  /** ★ 2026-12-16 C190 브랜드 주인 = 요청 계정(문안 두뇌 업종 · 킷 연락처 시드 = 그 계정 범위) */
  userId: string | null;
  eventText?: string; // ★ 2026-07-08 행사 원문 — product_carousel 상품 구조 추출 근거(없으면 prompt로 폴백)
  /**
   * ★ 2026-08-13 원스텝 생성 — **사람이 고른 구성**. 오면 AI 구조 설계를 하지 않는다.
   *
   * 설계 근거(docs/2026-08-13-one-step-content-interview-design.md §0-2·§0-5):
   * 카피는 원문·브리프 직투입으로 요약 병목이 걷혔지만 **구성 설계는 아직 spec 요약만 보고 있었다**
   * (`designSectionLayout(spec)`). 사람이 후킹·긴급성·증거·큐레이션을 고르는 기능에서 그 경로가 살아 있으면
   * 고른 값이 AI 재설계에 덮인다. 그래서 이 파라미터가 오면 **parsePrompt·designSectionLayout 둘 다 건너뛴다.**
   * ⛔ 기존 두 호출부(routes/dm.ts · planner-production.ts)는 이 값을 넘기지 않으므로 동작이 바뀌지 않는다.
   */
  structure?: {
    sectionTypes: SectionType[];
    toneHint?: CampaignTone;
    objective?: CampaignObjective;
  };
  /**
   * ★ 2026-09-03 참조 골격 탈출구(설계서 §6-1). true면 자유 프롬프트 경로에서 참조 골격을 조회하지 않고 기존 AI 설계로 간다.
   * 기본 false. opt-in이 아니라 opt-out인 이유 = 소비처 4곳을 각각 배선하면 빠뜨린 곳이 조용히 옛 동작으로 남는다.
   */
  disableLearnedStructure?: boolean;
  /**
   * ★ 2026-10-10 한 줄 DM 강화(설계서 docs/2026-10-10-oneline-dm-email-design.md §3-8) — **사람이 고른 몰 상품의 확정 카드**(재조회 ok 만).
   * 오면 AI 상품 추출을 건너뛰고, 장 나누기 · 검산 **전에** 첫 상품 슬라이드를 이 카드로 통째 바꾼다(없으면 히어로 뒤에 하나).
   * 검산에서는 브리프 상품을 뺀다(한 줄의 「니트 3종」이 몰 상품명으로 바뀌어도 누락으로 세지 않게). 미지정 = 지금 그대로.
   */
  confirmedCards?: LineMallCard[];
  // ★ 2026-10-25 R15 — 확정 카드 + 원문 상품 합쳐 놓기 옵션은 넘기던 원스텝 인터뷰 주소를 지워 뺐다(늘 꺼진 갈래 0)
  /** ★ 2026-10-10 — 회사가 저장한 주색(읽히게 보정한 값). 오면 비주얼 디렉터 팔레트 주색을 이 값으로 고정한다. 미지정 = 지금 그대로. */
  pinPrimary?: string;
  /**
   * ★ 2026-10-17 한 줄 단계 모달(설계서 docs/2026-10-17-oneline-steps-modal-design.md §3-8 · §3-9) — 사람이 올린 대표 사진 · 버튼 주소.
   * 확정 카드와 같은 자리(장 나누기 · 비주얼 디렉터보다 앞)에서 코드가 놓는다(AI 를 지나지 않는다). 미지정 = 지금 그대로.
   */
  lineMaterials?: { heroImageUrl?: string | null; linkUrl?: string | null };
  /**
   * ★ 2026-10-24 ② 효능 근거로 쓸 사람 글(호출부가 보증 · 라우트가 행사 원문을 우리 규칙 문장으로 감싸 prompt 에 넣으므로 감싸기 전 글을 따로 받는다).
   *   없으면 행사 원문(있을 때) 또는 prompt.
   */
  groundText?: string;
}): Promise<OneShotResult> {
  const prompt = (opts.prompt || '').trim();
  const structure = opts.structure && Array.isArray(opts.structure.sectionTypes) && opts.structure.sectionTypes.length > 0
    ? opts.structure
    : undefined;
  if (!prompt && !opts.scenario && !structure) {
    throw new UserFacingError(400, 'DM_PROMPT_REQUIRED', '만들 내용을 한 줄로 적어 주세요.');
  }

  // ★ 2026-07-16 M1 — 행사 원문 구조화(EventBrief): 요약(spec) 병목 제거의 축.
  //   원문+브리프가 섹션별 카피 생성에 직투입되고, 생성 후 반영 커버리지를 기계 검증한다.
  const rawEvent = normalizeEventText(opts.eventText || '');
  const brief: EventBrief | null = rawEvent ? await extractEventBrief(rawEvent, opts.companyId) : null;
  const eventContext: EventCopyContext | undefined = rawEvent ? { raw: rawEvent, brief } : undefined;

  // 1. spec 영역 생성 (scenario 영역 지정 시 = 기본 spec 영역 + scenario 매핑 활용)
  let spec: CampaignSpec;
  let scenarioMeta = opts.scenario ? SCENARIO_MAP[opts.scenario] : undefined;

  if (structure) {
    // ⛔ 사람이 고른 구성이 있으면 프롬프트 요약을 만들지 않는다 — 검증되지 않은 `spec.benefit`이
    //   검증된 브리프 옆에 나란히 실리는 자리를 없앤다(원스텝 설계 §0-5).
    spec = {
      brand: { name: opts.brandName || '', tone: structure.toneHint || 'friendly' },
      objective: structure.objective || 'sale',
      target: {},
      personalization: [],
      tone: structure.toneHint || 'friendly',
      industry: 'general',
      recommended_sections: structure.sectionTypes,
    };
  } else if (prompt) {
    spec = await parsePrompt(prompt, opts.companyId);
  } else {
    // scenario 영역만 지정 시 = 옛 CampaignSpec 타입 정합 default spec
    spec = {
      brand: { name: opts.brandName || '', tone: scenarioMeta?.toneHint || 'friendly' },
      objective: scenarioMeta?.objective || 'sale',
      target: {},
      personalization: [],
      tone: scenarioMeta?.toneHint || 'friendly',
      industry: 'general',
      recommended_sections: scenarioMeta?.sections || ['header', 'hero', 'cta', 'footer'],
    };
  }

  // brandKit 영역 = 옛 spec 영역 정합 (회사 admin 영역 = override 가능)
  const brandKit: Partial<DmBrandKit> = {
    tone: spec.tone || scenarioMeta?.toneHint || 'friendly',
  };

  // 2. sections chain 결정 — 빠른 시작 시나리오는 고정, 자유 프롬프트는 AI 설계 + 안전 정규화(Phase 3).
  //   ★ 2026-09-03 사다리 = 사람이 고른 구성 > 빠른 시작 시나리오 > 참조 골격 > AI 설계(설계서 §5-5 · resolveStructure가 순위를 소유).
  let sectionTypes: SectionType[];
  let structureSource: OneShotResult['structureSource'];
  if (structure) {
    // ⛔ AI 구조 설계를 부르지 않는다 — 사람이 고른 구성을 AI가 다시 설계하면 그 답이 덮인다.
    //   정규화는 그대로 태운다(header·footer 강제·maxCount 준수는 발송 가능성의 최소 조건이다).
    sectionTypes = normalizeSectionChain(structure.sectionTypes, spec.objective);
  } else if (scenarioMeta?.sections) {
    sectionTypes = scenarioMeta.sections;
  } else if (prompt) {
    // ★ 2026-09-03 참조 골격 — serving이 켜진 general 골격이 있으면 AI 설계 대신 결정적으로 고른다(temperature 0 · 더하기 없음).
    //   조회 실패·serving off·골격 없음 = null → 아래 기존 경로와 문자 단위 동일(계약 테스트 §9-3).
    const learned = opts.disableLearnedStructure ? null : await getStructureSkeleton('general', 'DM');
    const avail: Avail = brief
      ? {
          products: brief.products.length > 0 ? 'present' : 'absent',
          productCount: brief.products.length,
          benefit: brief.benefits.length > 0 ? 'present' : 'absent',
          embeds: 'unknown',
          social: 'unknown',
        }
      : { ...AVAIL_UNKNOWN };
    const seed = `${opts.companyId || ''}:${String(brief?.event_name || prompt).slice(0, 40)}:${seedDateKey(new Date())}`;
    const picked = learned
      ? resolveStructure({ learned: learned.meta, variant: pickVariant(avail, seed), seed, avail })
      : null;
    if (picked && picked.types && picked.chainIdx !== null) {
      sectionTypes = normalizeSectionChain(picked.types, spec.objective);
      structureSource = { source: picked.source, skeletonId: learned!.id, chainIdx: picked.chainIdx, variant: pickVariant(avail, seed), removed: picked.removed };
    } else {
      const aiChain = await designSectionLayout(spec, opts.companyId);
      sectionTypes = normalizeSectionChain(aiChain, spec.objective);
    }
  } else {
    sectionTypes = normalizeSectionChain(
      Array.isArray(spec.recommended_sections) ? (spec.recommended_sections as SectionType[]) : [],
      spec.objective,
    );
  }

  // 3. 섹션 영역 생성 + 카피 자동 매핑
  // ★ 2026-09-26 한줄로 V2 R1-29 — 문안두뇌는 한 번만 읽어 섹션마다 넘긴다(같은 회사·채널·입력 = 같은 결과)
  const copyBrainSuffix = await resolveDmCopyBrainSuffix(opts.companyId, opts.userId);
  // ★ 2026-10-24 ② 효능 근거 = 사람 글 + 브랜드 · 확정 상품 이름(AI 요약 spec · brief 는 근거가 아니다)
  const efficacyGround = [
    opts.groundText !== undefined ? opts.groundText : (rawEvent || prompt),
    opts.brandName || '',
    ...(Array.isArray(opts.confirmedCards) ? opts.confirmedCards.map((c: any) => String(c?.name || '')) : []),
  ].filter(Boolean).join('\n');
  let efficacyDropped = 0;
  const sections: Section[] = [];
  for (let i = 0; i < sectionTypes.length; i++) {
    const type = sectionTypes[i];
    if (!SECTION_META[type]) continue;
    sections.push(createSection(type, randomUUID(), i));
  }

  // 4. 섹션별 카피 자동 생성 (AI 영역 = 옛 영역 정합) + 신규 16 영역 = default props 정합
  // ★ 2026-07-16 M1 — 행사 원문·브리프 직투입 (eventContext) — 원문 기재 사실이 카피에 그대로 반영
  // ★ 2026-09-26 한줄로 V2 R1-29 — 섹션마다 순서대로 기다리던 AI 호출을 동시 3개까지(입력 순서 보존 CT · 섹션끼리 독립).
  //   실패 격리는 종전 그대로(그 섹션만 기본 문안) · 상한은 공급사 동시 호출을 한 요청이 몰아 쓰지 않게.
  await mapWithConcurrency(sections, DM_ONESHOT_COPY_CONCURRENCY, async (section) => {
    const type = section.type as SectionType;
    if (!SECTION_META[type]?.aiAware) return;
    try {
      const copy = await generateCopy(spec, section, opts.companyId, eventContext, copyBrainSuffix, efficacyGround, opts.userId);
      efficacyDropped += copy.efficacyDropped || 0;
      section.props = mergeCopyIntoProps(section.props as any, type, copy) as any;
    } catch (err) {
      console.warn(`[oneShotGenerate] generateCopy 실패 type=${type}:`, (err as any)?.message);
    }
  });
  for (const section of sections) applyInteractionDefaults(section);

  // ★ 2026-07-08 행사 원문 상품 구조 반영 — 첫 product_carousel.products에 원문 실존 검증 통과분 주입.
  //   추출 실패/검증 탈락 = placeholder 유지(기존 흐름 무영향). 이미지는 직접 업로드(image_url '').
  // ★ 2026-07-16 M1 — 브리프가 있으면 브리프 상품(이미 원문 검증 통과)을 사용 — 추출 AI 이중 호출 제거
  const productSource = rawEvent || prompt;
  const carouselIdx = sections.findIndex((s) => s.type === 'product_carousel');
  const confirmed = Array.isArray(opts.confirmedCards) && opts.confirmedCards.length > 0 ? opts.confirmedCards : null;
  if (!confirmed && carouselIdx >= 0 && productSource) {
    // ★ Codex 1R — 브리프 추출이 실패(폴백 브리프)하거나 상품 0이면 옛 전용 상품 추출기로 재시도
    //   (일시 JSON 실패가 상품 placeholder 캐러셀로 끝나던 회귀 차단)
    const extracted = (brief && brief.products.length > 0)
      ? brief.products
      : await extractEventProducts(productSource, opts.companyId);
    if (extracted.length > 0) {
      // ★ 2026-07-13 — 상품 URL 매핑(원문 실존 검증 통과분) + URL 페이지의 og:image로 상품 이미지 자동 채움.
      //   이미지 fetch 실패/사설 호스트/og 부재 = 빈 값 유지(생성 차단 X — 사용자가 직접 업로드).
      const ogImages = await fetchProductOgImages(extracted.map((p) => p.link_url));
      const items = extracted.map((p, i) => ({
        id: randomUUID(),
        image_url: ogImages[i] || '',
        name: p.name,
        price: p.price,
        ...(p.discount_price ? { discount_price: p.discount_price } : {}),
        ...(p.discount_rate ? { discount_rate: p.discount_rate } : {}),
        ...(p.link_url ? { link_url: p.link_url } : {}),
      }));
      (sections[carouselIdx].props as any).products = items;
    }
  }

  // ★ 2026-07-16 M1 — 브리프 확정 사실 주입 → 커버리지 1차 → 결정적 보강(원문 그대로 인용) → 최종 커버리지.
  //   남은 missing은 숨기지 않고 응답에 실어 사용자에게 표시한다 (겉만 화려한 빈껍데기 차단 게이트).
  // ★ 2026-10-10 — 사람이 고른 몰 상품(확정 카드)은 여기서 놓는다(장 나누기 · 검산 · 비주얼 디렉터보다 앞 · 가격은 AI 를 지나지 않는다).
  let assembled: Section[] = confirmed
    ? placeLineMallCards(sections, confirmed, { newId: () => randomUUID(), makeCarousel: (order) => createSection('product_carousel', randomUUID(), order) })
    : sections;
  // ★ 2026-10-17 한 줄 단계 모달 — 대표 사진(히어로 · 없으면 머리 뒤에 하나) · 비주얼 디렉터가 사진 있는 히어로로 구도를 고른다
  if (opts.lineMaterials?.heroImageUrl) {
    assembled = placeLineHero(assembled, opts.lineMaterials.heroImageUrl, (order) => createSection('hero', randomUUID(), order));
  }
  let coverage: { missing: BriefCoverageItem[] } | undefined;
  if (brief) {
    // 확정 카드가 있으면 브리프 상품은 검산 대상이 아니다(한 줄의 상품 표현이 몰 상품명으로 바뀐다 · CTA 남은 링크 배정도 상품 링크를 빼지 않는다)
    const factBrief: EventBrief = confirmed ? { ...brief, products: [] } : brief;
    assembled = applyBriefToSections(assembled, factBrief);
    const first = computeBriefCoverage(factBrief, sectionsFactText(assembled));
    if (first.missing.length > 0) assembled = repairBriefCoverage(assembled, factBrief, first.missing);
    coverage = computeBriefCoverage(factBrief, sectionsFactText(assembled));
  }
  // ★ 2026-10-17 한 줄 단계 모달 — 버튼 주소(첫 CTA 첫 버튼이 비어 있을 때만 · 브리프가 원문 주소로 채운 것은 덮지 않는다)
  if (opts.lineMaterials?.linkUrl) assembled = placeLineLink(assembled, opts.lineMaterials.linkUrl);

  // ★ AI 비주얼 디렉터 — 캠페인별 색·무드·강조 + 섹션 구도(treatment)를 설계해 섹션에 입힘(사진 없어도 완성형).
  // ★ 2026-09-27 한줄로 V2 R210 — 회사가 저장한 브랜드 킷(설정한 경우만)을 넘긴다. 옛: undefined라 대표 색이 프롬프트에 안 들어가 생성 색이 브랜드와 무관했다.
  const brandKitRaw = opts.companyId ? await brandKitRawOf({ companyId: opts.companyId, userId: opts.userId }) : null;   // ★ 1216 C190
  const concept = await designVisualConcept(spec, (brandKitRaw || undefined) as DmBrandKit | undefined, opts.companyId);
  // ★ 2026-10-10 — 회사 저장 주색 고정(읽히게 보정한 값만 온다). 히어로 배경 · 글자색이 이 값으로 정해진다(렌더러 무접촉 · 새 초안 값만).
  if (opts.pinPrimary) concept.palette = { ...concept.palette, primary: opts.pinPrimary };
  // 디렉터의 섹션 타입별 treatment 추천 → 섹션 id 맵(없으면 applyVisualDirection이 typeScale 기반 기본 적용).
  const treatmentById: Record<string, string> = {};
  if (concept.treatments) {
    for (const s of assembled) {
      const t = concept.treatments[s.type];
      if (t) treatmentById[s.id] = t;
    }
  }
  const directed = applyVisualDirection(assembled, concept, treatmentById);
  // ★ 2026-07-13 디자인 3.0 — 비주얼 컨셉의 타입스케일을 brand_kit.art_direction으로 영속화(뷰어 실주입 — 디자인만, 사실/혜택 무관)
  const adBase = (brandKit as any)?.art_direction || {};
  const enrichedKit = {
    ...brandKit,
    art_direction: {
      ...adBase,
      typeScale: concept.type_scale,
      headlineFont: adBase.headlineFont || (concept.type_scale === 'editorial' ? 'serif' : 'sans'),
      spacingDensity: adBase.spacingDensity || (concept.type_scale === 'editorial' ? 'airy' : 'standard'),
      accentMotif: adBase.accentMotif || (concept.type_scale === 'editorial' ? 'rule' : 'none'),
      sectionDivider: adBase.sectionDivider || (concept.type_scale === 'editorial' ? 'hairline' : 'none'),
    },
    ...(concept.type_scale === 'editorial' && !(brandKit as any)?.font_display ? { font_display: '"Noto Serif KR", serif' } : {}),
  } as typeof brandKit;
  // ★ 2026-07-21 회사 브랜드킷 연락처를 footer·store_info 빈 필드에 시드 — enrichedKit엔 회사 contact가 없어 실제 회사 brand_kit 조회.
  //   페이지 분할 "전"에 적용해 sections·pages가 동일하게 시드됨(에디터=발송·#3 파리티. Codex R2 High 2건 정정).
  let seeded = directed;
  if (opts.companyId) {
    // ★ 1216 C190 연락처 = 요청 계정 범위(사용자 값 · 없으면 회사 값)
    try { seeded = seedBrandContact(directed, await brandKitOf({ companyId: opts.companyId, userId: opts.userId })); } catch { /* 조회 실패 = 미시드(회귀 0) */ }
  }
  // ★ 2026-10-21 형태 = 세로 스크롤(자동 판정 폐지 · dm-page-split DM_AUTO_LAYOUT) · 슬라이드는 사람이 고를 때만
  const layoutMode: DmLayoutMode = DM_AUTO_LAYOUT;
  const pages = splitSectionsIntoPages(seeded, layoutMode);
  return {
    spec, sections: seeded, brandKit: enrichedKit, scenario: opts.scenario, layoutMode, pages,
    ...(brief ? { brief, coverage } : {}),
    ...(structureSource ? { structureSource } : {}),
    ...(efficacyDropped > 0 ? { efficacyDropped } : {}),
  };
}

/**
 * 인터랙션 섹션 자동 구조화 — 경품/등급 틀을 placeholder로 채워 1클릭 캠페인을 바로 편집 가능 상태로.
 * 구체 혜택(%/원/쿠폰/무료) 임의 생성 절대 금지 — 이름은 항상 [직접 작성해주세요]. 확률·인원 구조만 제안.
 */
function applyInteractionDefaults(section: Section): void {
  const p = section.props as any;
  if (section.type === 'lucky_draw') {
    if (!Array.isArray(p.prizes) || p.prizes.length === 0) {
      p.prizes = [{ rank: 1, name: '[직접 작성해주세요]', count: 1 }];
    }
  } else if (section.type === 'roulette') {
    if (Array.isArray(p.segments) && p.segments.length >= 2) {
      const n = p.segments.length;
      const winners = Math.min(2, n - 1);
      const loseProb = (1 - 0.05 * winners) / (n - winners);
      p.segments = p.segments.map((s: any, i: number) =>
        i < winners
          ? { ...s, label: `${i + 1}등`, reward_description: '[직접 작성해주세요]', prize_count: 1, probability: 0.05 }
          : { ...s, label: '꽝', reward_description: undefined, prize_count: 0, probability: loseProb },
      );
    }
  } else if (section.type === 'survey') {
    // 설문 기본 1문항 골격 — 질문·선택지는 [직접 작성해주세요] (사실·혜택 생성 X)
    if (!Array.isArray(p.questions) || p.questions.length === 0) {
      p.questions = [
        { id: '1', type: 'single', question: '[직접 작성해주세요]', options: ['[직접 작성해주세요]', '[직접 작성해주세요]'], required: false },
      ];
    }
  }
}

/** AI 생성 카피 영역 → 섹션 props 매핑 (옛 11 + 신규 16 정합) */
function mergeCopyIntoProps(currentProps: Record<string, unknown>, type: SectionType, copy: any): Record<string, unknown> {
  const next = { ...currentProps };
  const firstHeadline = Array.isArray(copy?.headlines) && copy.headlines[0]?.text ? copy.headlines[0].text : '';
  const body = copy?.body || '';

  switch (type) {
    case 'header':
      if (firstHeadline) next.event_title = firstHeadline;
      break;
    case 'hero':
      if (firstHeadline) next.headline = firstHeadline;
      if (body) next.sub_copy = body;
      break;
    case 'coupon':
      if (firstHeadline) next.discount_label = firstHeadline;
      if (body) next.usage_condition = body;
      break;
    case 'countdown':
      if (firstHeadline) next.urgency_text = firstHeadline;
      break;
    case 'text_card':
      if (firstHeadline) next.headline = firstHeadline;
      if (body) next.body = body;
      break;
    case 'cta':
      if (firstHeadline && Array.isArray(next.buttons) && next.buttons.length > 0) {
        (next.buttons as any[])[0] = { ...(next.buttons as any[])[0], label: firstHeadline };
      }
      break;
    case 'promo_code':
      if (firstHeadline) next.description = firstHeadline;
      if (body) next.instructions = body;
      break;
    case 'footer':
      if (body) next.notes = body;
      break;
    // 신규 16 — AI 생성 영역 (default props 안 placeholder 영역 정합)
    case 'product_carousel':
    case 'gallery':
    case 'reviews':
      if (firstHeadline) next.title = firstHeadline;
      break;
    case 'poll':
      if (firstHeadline) next.question = firstHeadline;
      break;
    case 'survey':
      if (firstHeadline) next.title = firstHeadline;
      break;
    case 'email_capture':
      if (firstHeadline) next.headline = firstHeadline;
      if (body) next.description = body;
      break;
    case 'click_rewards':
      if (firstHeadline) next.reward_description = firstHeadline;
      break;
    case 'lucky_draw':
    case 'limited_quantity':
      if (firstHeadline) next.title = firstHeadline;
      if (body) next.description = body;
      break;
    case 'instant_coupon':
      if (firstHeadline) next.coupon_label = firstHeadline;
      if (body) next.discount_description = body;
      break;
    default:
      // roulette / tab_cards / slideshow / youtube_embed / instagram_embed / map_store_locator / video / store_info / sns = 회사 admin 직접 작성
      break;
  }
  return next;
}

// ────────────── AI 비주얼 디렉터 (Phase 1) ──────────────

const VISUAL_DIRECTOR_SYSTEM = `당신은 모바일 DM 아트 디렉터입니다.
브랜드·목적·업종·톤을 보고 이 캠페인의 비주얼 컨셉(색 팔레트·무드·강조 + 섹션 구도)을 설계합니다.
제약:
- 색은 HEX 6자리. 브랜드 색이 주어지면 그와 조화롭게, 없으면 업종 무드에 맞게.
- treatments는 섹션 "구도(레이아웃)"만 고른다. 각 섹션 타입은 아래 목록에서만 선택:
  hero: classic|full_bleed|split|typographic|editorial_overlap
  coupon: classic|ticket|spotlight
  text_card: classic|lead|framed|quote
  cta: classic|bar|ghost|sticky
  product_carousel: classic|focus|list
  gallery: classic|mosaic
  reviews: classic|quote
  countdown: classic|banner
  promo_code: classic|light
  store_info: classic|card
  (캠페인 톤·맥락에 맞게 다양하게. 고급/에디토리얼이면 typographic·quote·focus·ticket, 세일/긴박이면 full_bleed·banner·sticky를 적극 활용.)
- 디자인 디렉션만. 상품명·가격·할인율·쿠폰·무료·혜택 문구 등 사실/카피는 절대 만들지 않는다.
- JSON만 출력:
{ "palette": { "primary":"#xxxxxx","accent":"#xxxxxx","surface":"#xxxxxx","on_surface":"#xxxxxx" },
  "mood":"한두 단어","hero_treatment":"gradient|color_block|image","emphasis_sections":["hero"],"type_scale":"bold|editorial|minimal",
  "treatments":{ "hero":"...","coupon":"...","text_card":"...","cta":"...","product_carousel":"...","gallery":"...","reviews":"...","countdown":"...","promo_code":"...","store_info":"..." } }`;

/**
 * AI 비주얼 디렉터 — 캠페인별 색·무드·강조 컨셉을 설계. 색·무드만 만든다(혜택/사실 생성 X — 영구 룰).
 * 실패해도 업종 기본 팔레트로 안전 degrade(발송·생성 차단 X).
 */
export async function designVisualConcept(spec: CampaignSpec, brandKit?: DmBrandKit, companyId?: string): Promise<VisualConcept> {
  try {
    const userMessage = `브랜드: ${spec.brand.name || '(미정)'} / 목적: ${spec.objective} / 업종: ${spec.industry} / 톤: ${spec.tone}` +
      (brandKit?.primary_color ? ` / 브랜드색: ${brandKit.primary_color}` : '');
    const text = await callAIWithFallback({
      system: VISUAL_DIRECTOR_SYSTEM,
      userMessage,
      maxTokens: 400,
      temperature: 0.7,
      model: 'opus',
      companyId,
      source: 'dm-visual', // ★ D227+ 종량제: 묶음 안에선 0(과차감 방지)
    });
    return normalizeVisualConcept(extractJson(text) as any, spec.industry || 'general');
  } catch (e: any) {
    console.warn('[designVisualConcept] fallback:', e?.message);
    return normalizeVisualConcept({}, spec.industry || 'general');
  }
}

// ────────────── AI 섹션 디자이너 (Phase 3) — 자유 프롬프트 섹션 chain 다양화 ──────────────

const SECTION_LAYOUT_SYSTEM = `당신은 모바일 DM 정보구조 설계자입니다.
브랜드·목적·업종·캠페인 맥락을 보고 어떤 섹션을 어떤 순서로 배치할지 설계합니다.
사용 가능한 섹션 타입(이 중에서만 선택):
header, hero, coupon, countdown, text_card, cta, video, store_info, sns, promo_code, footer,
product_carousel, gallery, slideshow, tab_cards, poll, survey, email_capture, click_rewards,
lucky_draw, roulette, instant_coupon, limited_quantity, youtube_embed, instagram_embed, map_store_locator, reviews
제약:
- 목적에 맞는 섹션을 5~8개. 같은 목적이라도 캠페인 맥락에 따라 다르게 구성.
- header로 시작, footer로 끝. cta는 1개 이상.
- 섹션 "구성"만 설계한다. 카피·혜택·상품·숫자는 만들지 않는다.
- JSON 배열만 출력: ["header","hero","coupon","cta","footer"]`;

/**
 * AI 섹션 디자이너 — 자유 프롬프트일 때 섹션 chain(타입 순서)을 콘텐츠 기반으로 설계.
 * 반환값은 normalizeSectionChain으로 안전 정규화해 사용(유효성·순서·maxCount 가드).
 * 실패 시 빈 배열 → 정규화가 최소 chain 보장(degrade).
 */
export async function designSectionLayout(spec: CampaignSpec, companyId?: string): Promise<SectionType[]> {
  try {
    const userMessage = `목적: ${spec.objective} / 업종: ${spec.industry} / 톤: ${spec.tone}`
      + (spec.brand.name ? ` / 브랜드: ${spec.brand.name}` : '')
      + (spec.benefit?.type ? ` / 혜택유형: ${spec.benefit.type}` : '')
      + (spec.urgency?.label ? ` / 긴급성 있음` : '');
    const text = await callAIWithFallback({
      system: SECTION_LAYOUT_SYSTEM,
      userMessage,
      maxTokens: 300,
      temperature: 0.8,
      model: 'opus',
      companyId,
      source: 'dm-layout', // ★ D227+ 종량제: 묶음 안에선 0(과차감 방지)
    });
    return extractJsonArray<string>(text) as SectionType[];
  } catch (e: any) {
    console.warn('[designSectionLayout] fallback:', e?.message);
    return [];
  }
}
