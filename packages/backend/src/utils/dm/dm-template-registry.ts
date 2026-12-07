/**
 * dm-template-registry.ts — DM 템플릿 등록부 한 곳(★ 1206 §26-4 0-③ · `dm_templates` 표는 쓰지 않음 = 진실 하나)
 *
 * 키 · 갈래(A 신제품 상세 · B 상품 모음 · C 추첨 이벤트) · 업종 · 연령 태그 · 블록 줄 · 마법사 칸 표 · (A) 포스터 프롬프트.
 * 한줄로AI 갤러리 · 마법사 · Team 다리 문(/v1/dm/templates)이 같은 표를 읽는다. 등록 키 접두 = `tpl:`(한 줄 구성 표시와 다른 접두 · isTemplateDm).
 * ⚠ 0-⑨ 출고 기준 = 등록부에 올리기 전 Harold 가 실물 시안을 보고 고른다 — 이 표의 시안 그림(preview) = 견본 재료 서버 렌더(실제 결과물 사진 시안은 고른 뒤 채움).
 */
export type TemplateBranch = 'A' | 'B' | 'C';
export type TemplateIndustry = 'beauty' | 'fashion' | 'food' | 'commerce';
export type TemplateAge = '20s' | '30s_40s' | '50s_plus';
export const TEMPLATE_AGES: readonly TemplateAge[] = ['20s', '30s_40s', '50s_plus'];
export const TEMPLATE_AGE_LABEL: Record<TemplateAge, string> = { '20s': '20대', '30s_40s': '30 ~ 40대', '50s_plus': '50대 이상' };
export const TEMPLATE_INDUSTRY_LABEL: Record<TemplateIndustry, string> = { beauty: '뷰티', fashion: '의류', food: '요식업', commerce: '커머스' };

/** 블록 줄 한 칸 = 템플릿 블록(tpl) 또는 지금 기능 섹션(props 기본 위에 얹음) */
export type TemplateBlock =
  | { type: 'tpl'; block: string; fields?: Record<string, unknown> }
  | { type: 'roulette' | 'lucky_draw' | 'limited_quantity' | 'store_info' | 'countdown'; props?: Record<string, unknown> };

/** 마법사 칸 — material = 재료(주소 · 상품 · 경품 · 알릴 이벤트 DM) · human = 사람 칸(혜택 · 가격 · 기간 · 주소 · 당첨 방식) */
export interface WizardField { id: string; label: string; step: 'material' | 'human'; kind: 'url' | 'text' | 'long' | 'price' | 'date' | 'products' | 'prizes' | 'choice' | 'event_dm'; required?: boolean; options?: string[] }

/** ★ 1206 §26-5 A-1 채널 = 같은 등록부의 DM 판 · 메일 판(없으면 dm) */
export type TemplateChannel = 'dm' | 'email';
export const templateChannelOf = (v: unknown): TemplateChannel => (v === 'email' ? 'email' : 'dm');

export interface DmTemplate {
  key: string;
  branch: TemplateBranch;
  name: string;
  /** 한 줄 설명(갤러리 카드) */
  summary: string;
  /** null = 업종 무관(B · C) */
  industry: TemplateIndustry | null;
  ages: TemplateAge[];
  blocks: TemplateBlock[];
  wizard: WizardField[];
  /** A 첫 화면 포스터 프롬프트(글 = 템플릿 칸 값만 · 색감 = 사진 팔레트) · 없음 = 사진 첫 화면 */
  posterPrompt?: string;
}

const W = {
  url: { id: 'product_url', label: '상품 주소', step: 'material', kind: 'url', required: true } as WizardField,
  benefit: { id: 'benefit', label: '혜택', step: 'human', kind: 'text' } as WizardField,
  period: { id: 'period', label: '기간', step: 'human', kind: 'text' } as WizardField,
  price: { id: 'price', label: '정가', step: 'human', kind: 'price' } as WizardField,
  sale: { id: 'sale_price', label: '판매가', step: 'human', kind: 'price' } as WizardField,
  cta: { id: 'cta_url', label: '구매 주소', step: 'human', kind: 'url', required: true } as WizardField,
  products: { id: 'products', label: '상품(6 ~ 10)', step: 'material', kind: 'products', required: true } as WizardField,
  title: { id: 'title_hint', label: '기획전 이름', step: 'human', kind: 'text' } as WizardField,
  endsAt: { id: 'ends_at', label: '세일 끝 시각', step: 'human', kind: 'date', required: true } as WizardField,
  prizes: { id: 'prizes', label: '경품(이름 · 수량 · 확률)', step: 'material', kind: 'prizes', required: true } as WizardField,
  winMode: { id: 'win_mode', label: '당첨 방식', step: 'human', kind: 'choice', required: true, options: ['random', 'preset_only', 'mixed'] } as WizardField,
  entry: { id: 'entry', label: '참여 자격', step: 'human', kind: 'choice', options: ['token_only', 'anyone'] } as WizardField,
  drawAt: { id: 'draw_at', label: '추첨 시각', step: 'human', kind: 'date', required: true } as WizardField,
  // 응모 추첨 방식(C-2) — 없음 = random(마감 뒤 자동 추첨 · 지금) · preset = 엑셀로 정한 당첨자(만든 뒤 같은 창에서 명단)
  drawMode: { id: 'draw_mode', label: '추첨 방식', step: 'human', kind: 'choice', options: ['random', 'preset'] } as WizardField,
  store: { id: 'store_address', label: '매장 주소', step: 'human', kind: 'text', required: true } as WizardField,
  quantity: { id: 'total_quantity', label: '한정 수량', step: 'human', kind: 'price', required: true } as WizardField,
  eventDm: { id: 'event_dm_id', label: '알릴 이벤트 DM', step: 'material', kind: 'event_dm', required: true } as WizardField,
};
const A_WIZ = [W.url, W.price, W.sale, W.benefit, W.period, W.cta];

const head: TemplateBlock = { type: 'tpl', block: 'head' };
const frame: TemplateBlock = { type: 'tpl', block: 'frame' };
const cta: TemplateBlock = { type: 'tpl', block: 'cta' };
const ALL_AGES: TemplateAge[] = ['20s', '30s_40s', '50s_plus'];

function a(key: string, industry: TemplateIndustry, name: string, summary: string, ages: TemplateAge[], middle: TemplateBlock[], posterPrompt?: string, extraWiz: WizardField[] = []): DmTemplate {
  const hero: TemplateBlock = posterPrompt ? { type: 'tpl', block: 'hero_poster' } : { type: 'tpl', block: 'hero_photo' };
  return { key: `tpl:a-${key}`, branch: 'A', name, summary, industry, ages, blocks: [head, hero, ...middle, cta, frame], wizard: [...A_WIZ, ...extraWiz], ...(posterPrompt ? { posterPrompt } : {}) };
}
const features: TemplateBlock = { type: 'tpl', block: 'features' };
const steps: TemplateBlock = { type: 'tpl', block: 'steps' };
const gallery: TemplateBlock = { type: 'tpl', block: 'gallery' };
const photo: TemplateBlock = { type: 'tpl', block: 'hero_photo' };

const POSTER = (mood: string) => `한국 모바일 쇼핑 첫 화면 포스터. 상품이 화면의 주인공으로 크게, ${mood}. 글자 없음(글은 화면이 따로 얹는다). 지어낸 소품 · 인물 · 다른 상품 0. 바탕은 상품 사진의 색과 어울리는 단색 또는 부드러운 그라데이션.`;

export const DM_TEMPLATES: readonly DmTemplate[] = [
  // ── A 신제품 상세(업종 넷 × 넷) ──
  a('beauty-ingredient', 'beauty', '성분 클로즈업', '첫 화면 포스터 + 성분 셋 디테일 컷', ['20s', '30s_40s'], [features], POSTER('성분이 돋보이는 맑고 촉촉한 질감 표현')),
  a('beauty-steps', 'beauty', '사용 순서', '1 · 2 · 3 단계로 쓰는 법', ALL_AGES, [steps, features]),
  a('beauty-texture', 'beauty', '질감 컷', '제형을 크게 보여 주는 상세', ['20s', '30s_40s'], [gallery, features], POSTER('제형과 질감을 크게 클로즈업한 부드러운 빛')),
  a('beauty-giftset', 'beauty', '선물 세트', '구성품을 펼쳐 보여 주는 세트 상세', ALL_AGES, [gallery, features]),
  a('fashion-look', 'fashion', '룩 첫 화면', '사진 바탕 첫 화면 + 특징마다 디테일 컷', ['20s', '30s_40s'], [features]),
  a('fashion-material', 'fashion', '소재 디테일', '확대 컷 셋으로 소재를 보여 줌', ['30s_40s', '50s_plus'], [features, gallery]),
  a('fashion-pair', 'fashion', '같이 입기', '함께 입는 상품 둘을 같이', ['20s', '30s_40s'], [features, gallery]),
  a('fashion-colors', 'fashion', '색상 고르기', '색마다 컷을 나란히', ALL_AGES, [gallery, features]),
  a('food-signature', 'food', '시그니처 메뉴', '첫 화면 포스터로 대표 메뉴', ALL_AGES, [features], POSTER('먹음직스러운 따뜻한 빛과 김이 오르는 분위기')),
  a('food-set', 'food', '세트 구성', '구성 메뉴를 펼쳐 보여 줌', ALL_AGES, [gallery, features]),
  a('food-launch', 'food', '신메뉴 출시', '카운트다운으로 출시를 알림', ['20s', '30s_40s'], [{ type: 'countdown' }, features], POSTER('새로 나온 메뉴를 무대 조명처럼 밝게'), [W.endsAt]),
  a('food-visit', 'food', '매장 방문', '매장 정보로 방문을 부름', ALL_AGES, [features, { type: 'store_info' }], undefined, [W.store]),
  a('commerce-spotlight', 'commerce', '신상품 스포트라이트', '첫 화면 포스터 + 핵심 특징', ['20s', '30s_40s'], [features], POSTER('제품 하나에 조명이 떨어지는 깔끔한 스튜디오')),
  a('commerce-three', 'commerce', '기능 셋', '기능 셋을 카드로', ALL_AGES, [features]),
  a('commerce-compare', 'commerce', '비교', '근거 글에 있는 항목만 비교', ['30s_40s', '50s_plus'], [steps, features]),
  a('commerce-limited', 'commerce', '한정 수량', '선착순 한정 수량 섹션 연결', ['20s', '30s_40s'], [features, { type: 'limited_quantity' }], undefined, [W.quantity]),
  // ── B 상품 모음(여섯) ──
  ...(['grid', 'big_first', 'rank', 'rows', 'timesale', 'lookbook'] as const).map((layout): DmTemplate => ({
    key: `tpl:b-${layout.replace('_', '-')}`,
    branch: 'B',
    name: { grid: '두 줄 그리드', big_first: '큰 첫 상품 + 그리드', rank: '순위', rows: '가로 넘김', timesale: '타임 세일', lookbook: '룩북' }[layout],
    summary: { grid: '상품 6 ~ 10 · 두 칸', big_first: '첫 상품 크게 · 나머지 두 칸', rank: '1 ~ 10 번호 · 첫째 강조', rows: '묶음마다 가로 줄', timesale: '카운트다운 + 그리드 · 할인율', lookbook: '분위기 컷 + 상품 태그' }[layout],
    industry: null,
    ages: layout === 'rows' || layout === 'lookbook' ? ['20s', '30s_40s'] : ALL_AGES,
    blocks: [head, { type: 'tpl', block: 'products', fields: { layout } }, ...(layout === 'timesale' ? [{ type: 'countdown' } as TemplateBlock] : []), cta, frame],
    wizard: [W.products, W.title, W.benefit, W.period, ...(layout === 'timesale' ? [W.endsAt] : [])],
  })),
  // ── C 추첨 이벤트(다섯) ──
  ...(['wheel', 'scratch', 'gift', 'capsule'] as const).map((game): DmTemplate => ({
    key: `tpl:c-${game}`,
    branch: 'C',
    name: { wheel: '룰렛', scratch: '복권 긁기', gift: '선물상자 고르기', capsule: '캡슐 뽑기' }[game],
    summary: { wheel: '돌림판 돌리기 · 바로 결과', scratch: '손가락으로 긁어 결과 보기', gift: '상자 셋 중 하나 열기', capsule: '손잡이 돌려 캡슐 열기' }[game],
    industry: null,
    ages: ALL_AGES,
    blocks: [head, { type: 'tpl', block: 'event_head' }, { type: 'roulette', props: { game } }, frame],
    wizard: [W.prizes, W.winMode, W.entry, W.period],
  })),
  {
    key: 'tpl:c-draw',
    branch: 'C',
    name: '응모 추첨',
    summary: '응모 → 마감 뒤 추첨 · 발표',
    industry: null,
    ages: ALL_AGES,
    blocks: [head, { type: 'tpl', block: 'event_head' }, { type: 'lucky_draw' }, frame],
    wizard: [W.prizes, W.drawMode, W.drawAt, W.period],
  },
];

export const TEMPLATE_KEY_PREFIX = 'tpl:';
export function templateOf(key: unknown): DmTemplate | null {
  return DM_TEMPLATES.find((t) => t.key === key) || null;
}
/** 템플릿 DM 판정 하나(dm_pages.template_id 접두) — 지금 DM · 한 줄 구성 DM 은 false */
export function isTemplateDm(templateId: unknown): boolean {
  return typeof templateId === 'string' && templateId.startsWith(TEMPLATE_KEY_PREFIX) && !!templateOf(templateId);
}
/**
 * ★ 1206 §26-5 A-5 메일 판 블록 줄 = 같은 블록 키 · 다른 꼴만 — 포스터 첫 화면 = 사진 첫 화면(⑤ 그림 속 글 0) · 한정 수량 = 메일 렌더 0 이라 뺌 ·
 *   카운트다운 · 매장 정보 = 지금 메일 렌더(마감 날짜 글 · 주소 글) · C = 알림 블록 하나(놀이 · 추첨은 이벤트 DM 에서 ③)
 */
export function templateBlocksFor(tpl: DmTemplate, channel: TemplateChannel): TemplateBlock[] {
  if (channel === 'dm') return tpl.blocks;
  if (tpl.branch === 'C') return [head, { type: 'tpl', block: 'event_notice' }, frame];
  return tpl.blocks.filter((b) => b.type !== 'limited_quantity').map((b) => (b.type === 'tpl' && b.block === 'hero_poster' ? photo : b));
}
/**
 * 메일 판 C = 알림 블록 하나(놀이 그림 = 고른 이벤트 DM 의 놀이) — 다섯 C 키가 같은 메일이 되므로 갤러리 카드는 첫 키 하나 · 이름 = 「이벤트 알림」
 *   (다른 C 키로 와도 같은 메일을 만든다 · Team 고르기 · 다리 문 호환)
 */
const EMAIL_EVENT_LABEL = { name: '이벤트 알림', summary: '발행한 이벤트 DM 을 놀이 그림 · 기간 · [지금 참여하기]로 알려요' };
export function templateLabelFor(tpl: DmTemplate, channel: TemplateChannel): { name: string; summary: string } {
  return channel === 'email' && tpl.branch === 'C' ? EMAIL_EVENT_LABEL : { name: tpl.name, summary: tpl.summary };
}
export function templatesFor(channel: TemplateChannel): readonly DmTemplate[] {
  if (channel === 'dm') return DM_TEMPLATES;
  const firstC = DM_TEMPLATES.find((t) => t.branch === 'C');
  return DM_TEMPLATES.filter((t) => t.branch !== 'C' || t === firstC);
}
/** 메일 판 마법사 칸 = 블록에서 빠진 칸(한정 수량)을 뺌 · C = 알릴 이벤트 DM 하나(기간 · 경품 = 그 DM 값 · 다시 입력 0) */
export function templateWizardFor(tpl: DmTemplate, channel: TemplateChannel): WizardField[] {
  if (channel === 'dm') return tpl.wizard;
  if (tpl.branch === 'C') return [W.eventDm];
  return tpl.wizard.filter((w) => w.id !== W.quantity.id);
}

/** 회사 업종 코드(industry-codes) → 템플릿 업종(뷰티 · 의류 · 요식업 밖 = 커머스) */
export function templateIndustryOf(code: string | null | undefined): TemplateIndustry {
  return code === 'beauty' ? 'beauty' : code === 'fashion' ? 'fashion' : code === 'food' ? 'food' : 'commerce';
}
