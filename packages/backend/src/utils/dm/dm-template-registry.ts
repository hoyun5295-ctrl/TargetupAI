/**
 * dm-template-registry.ts — DM 템플릿 등록부 한 곳(★ 1206 §26-4 0-③ · `dm_templates` 표는 쓰지 않음 = 진실 하나)
 *
 * 키 · 갈래(A 신제품 상세 · B 상품 모음 · C 추첨 이벤트) · 업종 · 연령 태그 · 블록 줄 · 마법사 칸 표 · (A) 포스터 프롬프트.
 * 한줄로AI 갤러리 · 마법사 · Team 다리 문(/v1/dm/templates)이 같은 표를 읽는다. 등록 키 접두 = `tpl:`(한 줄 구성 표시와 다른 접두 · isTemplateDm).
 * ⚠ 0-⑨ 출고 기준 = 등록부에 올리기 전 Harold 가 실물 시안을 보고 고른다 — 이 표의 시안 그림(preview) = 견본 재료 서버 렌더(실제 결과물 사진 시안은 고른 뒤 채움).
 */
import type { TplLook } from './dm-template-looks';

/** D(★ C220) = 상품도 경품도 없이 사진 한 장(초대 · 예약) */
export type TemplateBranch = 'A' | 'B' | 'C' | 'D';
export type TemplateIndustry = 'beauty' | 'fashion' | 'food' | 'commerce';
export type TemplateAge = '20s' | '30s_40s' | '50s_plus';
export const TEMPLATE_AGES: readonly TemplateAge[] = ['20s', '30s_40s', '50s_plus'];
export const TEMPLATE_AGE_LABEL: Record<TemplateAge, string> = { '20s': '20대', '30s_40s': '30 ~ 40대', '50s_plus': '50대 이상' };
export const TEMPLATE_INDUSTRY_LABEL: Record<TemplateIndustry, string> = { beauty: '뷰티', fashion: '의류', food: '요식업', commerce: '커머스' };

/** ★ C220 창의 묶음 칩 — 새 장면 + 남긴 상품 모음 · 행사 */
export type TemplatePack = 'beauty' | 'fashion' | 'cafe' | 'clinic' | 'event' | 'many';
export const TEMPLATE_PACK_LABEL: Record<TemplatePack, string> = { beauty: '뷰티', fashion: '패션', cafe: '카페', clinic: '병원', event: '행사', many: '상품 여러 개' };

/** 블록 줄 한 칸 = 템플릿 블록(tpl) 또는 지금 기능 섹션(props 기본 위에 얹음) */
export type TemplateBlock =
  | { type: 'tpl'; block: string; fields?: Record<string, unknown> }
  | { type: 'roulette' | 'lucky_draw' | 'limited_quantity' | 'store_info' | 'countdown' | 'survey' | 'instant_coupon'; props?: Record<string, unknown> };

/** 마법사 칸 — material = 재료(주소 · 상품 · 경품 · 알릴 이벤트 DM) · human = 사람 칸(혜택 · 가격 · 기간 · 주소 · 당첨 방식) */
export interface WizardField { id: string; label: string; step: 'material' | 'human'; kind: 'url' | 'text' | 'long' | 'price' | 'date' | 'products' | 'prizes' | 'choice' | 'event_dm' | 'who' | 'photo' | 'colors' | 'slots' | 'video'; required?: boolean; options?: string[] }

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
  /** ★ C220 첫 장면 · 묶음 칩 · 이럴 때 · 필요한 것(창의 카드) */
  look?: TplLook;
  pack?: TemplatePack;
  when?: string;
  need?: string;
  /** 상품 개수 · 구매 주소가 꼭 있어야 하는지(없음 = 6 ~ 10 · 필수) · modelCount = 우리 모델이 입으면 꼭 이 수 */
  products?: ProductRange;
  modelCount?: number;
}
export interface ProductRange { min: number; max: number; url: boolean }
/** 상품 개수 판정 한 곳(서버 재료 판정 · 목록 답 · 마법사가 같은 값) */
export function productRangeOf(tpl: Pick<DmTemplate, 'products' | 'modelCount'>, withModel = false): ProductRange {
  const r = tpl.products || { min: 6, max: 10, url: true };
  return withModel && tpl.modelCount ? { ...r, min: tpl.modelCount, max: tpl.modelCount } : r;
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
  // ★ C220 새 칸
  who: { id: 'who', label: '인물', step: 'material', kind: 'who', required: true } as WizardField,
  texture: { id: 'texture_url', label: '제형 사진', step: 'material', kind: 'photo' } as WizardField,
  place: { id: 'photo_url', label: '매장 사진', step: 'material', kind: 'photo', required: true } as WizardField,
  room: { id: 'photo_url', label: '원내 사진이나 직원 사진', step: 'material', kind: 'photo', required: true } as WizardField,
  eventPhoto: { id: 'photo_url', label: '행사 그림(없으면 준비된 그림)', step: 'material', kind: 'photo' } as WizardField,
  colors: { id: 'colors', label: '색 목록', step: 'material', kind: 'colors', required: true } as WizardField,
  video: { id: 'video_id', label: '첫 화면 영상', step: 'material', kind: 'video', required: true } as WizardField,
  scene: { id: 'scene', label: '첫 화면 그림', step: 'material', kind: 'choice', options: ['make', 'asis'] } as WizardField,
  slots: { id: 'slots', label: '희망 날짜와 시간', step: 'human', kind: 'slots' } as WizardField,
  when: { id: 'when_text', label: '행사 날짜와 시간', step: 'human', kind: 'text', required: true } as WizardField,
  site: { id: 'store_address', label: '오시는 곳 주소', step: 'human', kind: 'text', required: true } as WizardField,
  booking: { id: 'booking_url', label: '예약 페이지 주소(있으면)', step: 'human', kind: 'url' } as WizardField,
  gift: { id: 'benefit', label: '쿠폰 혜택', step: 'human', kind: 'text', required: true } as WizardField,
  until: { id: 'expires_at', label: '쿠폰 기한', step: 'human', kind: 'date', required: true } as WizardField,
  usage: { id: 'usage', label: '쿠폰 쓰는 법', step: 'human', kind: 'text', required: true } as WizardField,
  endAt: { id: 'ends_at', label: '끝나는 시각', step: 'human', kind: 'date', required: true } as WizardField,
  shopUrl: { id: 'cta_url', label: '단추를 누르면 갈 주소', step: 'human', kind: 'url' } as WizardField,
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
    when: { grid: '상품을 고르게 보여 줄 때', big_first: '밀고 싶은 상품이 하나 있을 때', rank: '잘 팔리는 순서로 보여 줄 때', rows: '받는 사람이나 종류별로 나눌 때', timesale: '정해진 시각까지만 할인할 때', lookbook: '분위기 사진으로 시작할 때' }[layout],
    need: '상품 6개에서 10개. 연동몰에서 불러올 수 있어요',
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
    when: { wheel: '누구나 아는 방식으로 참여를 끌 때', scratch: '긁는 재미로 결과를 보여 줄 때', gift: '상자 셋 중 하나를 고르게 할 때', capsule: '캡슐을 뽑게 할 때' }[game],
    need: '경품 표만 채우면 됩니다',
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
    when: '며칠 동안 응모를 받아 한 번에 뽑을 때',
    need: '경품 표와 추첨 날짜',
    industry: null,
    ages: ALL_AGES,
    blocks: [head, { type: 'tpl', block: 'event_head' }, { type: 'lucky_draw' }, frame],
    wizard: [W.prizes, W.drawMode, W.drawAt, W.period],
  },
];

// ─────────────── ★ C220 새 첫 장면 17(설계서 §3-1) ───────────────
const products2 = (fields: Record<string, unknown> = {}): TemplateBlock => ({ type: 'tpl', block: 'products', fields: { layout: 'grid', ...fields } });
const scene = (look: TplLook): TemplateBlock => ({ type: 'tpl', block: look === 'gift' || look === 'capsule' ? 'event_head' : 'hero_photo', fields: { look } });
function lk(look: TplLook, pack: TemplatePack, branch: TemplateBranch, name: string, when: string, need: string, middle: TemplateBlock[], wizard: WizardField[], extra: Partial<DmTemplate> = {}): DmTemplate {
  return { key: `tpl:s-${look}`, branch, name, summary: when, industry: null, ages: ALL_AGES, blocks: [scene(look), ...middle, frame], wizard, look, pack, when, need, ...extra };
}
const FACTS = [W.price, W.sale, W.benefit, W.period, W.cta];
const LISTED: ProductRange = { min: 3, max: 6, url: true };
export const LOOK_TEMPLATES: readonly DmTemplate[] = [
  lk('float', 'beauty', 'A', '떠 있는 제품', '신제품 하나를 크게 알릴 때', '상품 사진 한 장으로 장면을 새로 만듭니다', [features], [W.url, ...FACTS]),
  lk('cover', 'beauty', 'A', '화보 표지', '모델이 있는 시즌 캠페인', '인물 사진 한 장, 또는 우리 모델', [features], [W.url, W.who, ...FACTS]),
  lk('texture', 'beauty', 'A', '질감 지도', '제형이나 재료를 보여 줄 때', '제형을 가까이 찍은 사진. 없으면 만들어 드립니다', [features], [W.url, W.texture, ...FACTS]),
  lk('shelf', 'beauty', 'B', '눌러 보는 진열대', '여러 상품을 한 장면에서 고르게 할 때', '상품 사진 3장에서 6장', [products2()], [W.products, W.title, W.benefit, W.period], { products: LISTED }),
  lk('film', 'fashion', 'B', '룩북 필름', '착장 여러 벌을 화보처럼 넘길 때', '착장 사진 3장부터. 우리 모델이 입을 수도 있어요', [products2()], [W.products, W.who, W.title, W.benefit, W.period], { products: { min: 3, max: 5, url: true }, modelCount: 3 }),
  lk('colors', 'fashion', 'A', '색 고르기', '색이 여러 가지인 상품', '색마다 사진 한 장', [features], [W.url, W.colors, ...FACTS]),
  lk('through', 'fashion', 'A', '글자 사이로', '상품 하나로 강하게 시작할 때', '상품 사진 한 장. 배경은 지워 드립니다', [features], [W.url, ...FACTS]),
  lk('trio', 'fashion', 'B', '셋이 입은 한 줄', '함께 입는 옷, 가족이나 친구 세트', '옷 사진 2장이나 3장. 우리 모델 셋이 입습니다', [products2()], [W.products, W.title, W.benefit, W.period], { products: { min: 2, max: 3, url: true } }),
  lk('video', 'cafe', 'A', '움직이는 첫 화면', '짧은 영상으로 시선을 잡을 때', '영상 스튜디오에서 완성한 영상 한 편', [features], [W.url, W.video, ...FACTS]),
  lk('menu', 'cafe', 'B', '누르는 메뉴판', '메뉴를 한눈에 보여 줄 때', '메뉴 사진 4장에서 6장', [products2({ no_link: true })], [W.products, W.title, W.benefit, W.period], { products: { min: 4, max: 6, url: false } }),
  lk('word', 'cafe', 'A', '사장님의 한마디', '사람이 직접 건네는 쿠폰', '사장님 사진 한 장, 또는 우리 모델', [{ type: 'instant_coupon' }, features], [W.url, W.who, W.gift, W.until, W.usage]),
  lk('night', 'cafe', 'D', '눈 오는 밤 초대', '매장 행사에 초대할 때', '매장 바깥 사진 한 장', [{ type: 'survey', props: { skin: { look: 'slots' } } }, { type: 'store_info' }], [W.place, W.when, W.site, W.slots, W.booking]),
  lk('slide', 'cafe', 'A', '밀어서 예약', '수량이 정해진 사전 주문', '상품 사진 한 장', [{ type: 'limited_quantity', props: { skin: { look: 'swipe' } } }, features], [W.url, W.scene, W.quantity, W.price, W.sale, W.benefit, W.period]),
  lk('clinic', 'clinic', 'D', '예약 카드', '상담 예약, 정기 검진 안내', '원내 사진이나 직원 사진 한 장', [{ type: 'survey', props: { skin: { look: 'slots' } } }, { type: 'store_info' }], [W.room, W.site, W.slots, W.booking]),
  lk('gift', 'event', 'C', '선물 상자 열기', '쿠폰을 재미있게 건넬 때', '경품 표만 채우면 됩니다', [{ type: 'roulette', props: { game: 'gift', skin: { look: 'gift' } } }], [W.prizes, W.eventPhoto, W.winMode, W.entry, W.period]),
  lk('capsule', 'event', 'C', '캡슐 뽑기', '참여를 끌어내는 추첨 행사', '경품 표만 채우면 됩니다', [{ type: 'roulette', props: { game: 'capsule', skin: { look: 'capsule' } } }], [W.prizes, W.eventPhoto, W.winMode, W.entry, W.period]),
  lk('clock', 'event', 'A', '줄어드는 시간', '오늘 끝나는 할인', '상품 사진 한 장과 끝나는 시각', [features], [W.url, W.scene, W.endAt, W.price, W.sale, W.benefit, W.cta]),
];
/** 메일로는 참여할 수 없는 장면 = 메일 목록에 없음(발행한 그 DM 을 「이벤트 알림」으로 알린다) */
const DM_ONLY: readonly TplLook[] = ['gift', 'capsule', 'slide', 'night', 'clinic'];
/** 새 창(set 2)에 남기는 옛 템플릿 — 대신할 장면이 없는 것만 · 상세 16 · 선물상자 · 캡슐은 빼되 키는 남는다 */
const KEPT = (t: DmTemplate) => t.branch === 'B' || ['tpl:c-wheel', 'tpl:c-scratch', 'tpl:c-draw'].includes(t.key);
export const templatePackOf = (t: DmTemplate): TemplatePack => t.pack || (t.branch === 'B' ? 'many' : 'event');

export const TEMPLATE_KEY_PREFIX = 'tpl:';
export function templateOf(key: unknown): DmTemplate | null {
  return DM_TEMPLATES.find((t) => t.key === key) || LOOK_TEMPLATES.find((t) => t.key === key) || null;
}
/** 템플릿 DM 판정 하나(dm_pages.template_id 접두) — 지금 DM · 한 줄 구성 DM 은 false · ★ C220 표에 없는 키도 템플릿(앞 판으로 되돌려도 발행 잠금이 풀리지 않게) */
export function isTemplateDm(templateId: unknown): boolean {
  return typeof templateId === 'string' && templateId.startsWith(TEMPLATE_KEY_PREFIX);
}
/**
 * ★ 1206 §26-5 A-5 메일 판 블록 줄 = 같은 블록 키 · 다른 꼴만 — 포스터 첫 화면 = 사진 첫 화면(⑤ 그림 속 글 0) · 한정 수량 = 메일 렌더 0 이라 뺌 ·
 *   카운트다운 · 매장 정보 = 지금 메일 렌더(마감 날짜 글 · 주소 글) · C = 알림 블록 하나(놀이 · 추첨은 이벤트 DM 에서 ③)
 */
export function templateBlocksFor(tpl: DmTemplate, channel: TemplateChannel): TemplateBlock[] {
  if (channel === 'dm') return tpl.blocks;
  if (tpl.branch === 'C') return [head, { type: 'tpl', block: 'event_notice' }, frame];
  // ★ C220 장면의 메일 판 = 로고 띠 + 멈춘 그림(hero_photo) + 아래 이야기 · 참여 섹션은 메일에서 못 써서 뺌
  if (tpl.look) return [head, ...tpl.blocks.filter((b) => b.type === 'tpl')];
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
/** set 2 = 새 창(새 장면 + 남긴 옛 템플릿) · 없음 = 옛 목록 그대로(Team · 이미 열어 둔 화면) */
export function templatesFor(channel: TemplateChannel, set?: 2): readonly DmTemplate[] {
  const firstC = DM_TEMPLATES.find((t) => t.branch === 'C');
  if (set === 2) {
    const looks = channel === 'dm' ? LOOK_TEMPLATES : LOOK_TEMPLATES.filter((t) => !DM_ONLY.includes(t.look!));
    return [...looks, ...DM_TEMPLATES.filter((t) => (channel === 'dm' ? KEPT(t) : t.branch === 'B' || t === firstC))];
  }
  if (channel === 'dm') return DM_TEMPLATES;
  return DM_TEMPLATES.filter((t) => t.branch !== 'C' || t === firstC);
}
/** 메일 판 마법사 칸 = 메일에 보일 자리가 없는 칸(한정 수량 · 쿠폰 쓰는 법 = 메일에서는 쿠폰을 받지 않음)을 뺌 · C = 알릴 이벤트 DM 하나(기간 · 경품 = 그 DM 값 · 다시 입력 0) */
export function templateWizardFor(tpl: DmTemplate, channel: TemplateChannel): WizardField[] {
  if (channel === 'dm') return tpl.wizard;
  if (tpl.branch === 'C') return [W.eventDm];
  return tpl.wizard.filter((w) => w.id !== W.quantity.id && w.id !== W.usage.id);
}

/** 회사 업종 코드(industry-codes) → 템플릿 업종(뷰티 · 의류 · 요식업 밖 = 커머스) */
export function templateIndustryOf(code: string | null | undefined): TemplateIndustry {
  return code === 'beauty' ? 'beauty' : code === 'fashion' ? 'fashion' : code === 'food' ? 'food' : 'commerce';
}
