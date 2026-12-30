/**
 * dm-section-defaults.ts (frontend) — DM 섹션 11종 타입/기본값/메타데이터 (Frontend SSOT 미러)
 *
 * ⚠️ SSOT — 백엔드 원본: packages/backend/src/utils/dm/dm-section-registry.ts
 *    섹션 타입/Props 구조/기본값 변경 시 양쪽 동시 수정 필수.
 *
 * 소비처:
 *  - DmBuilderPage (에디터)
 *  - components/dm/canvas/* (섹션 컴포넌트)
 *  - stores/dmBuilderStore (상태 관리)
 *  - components/dm/panels/SectionAddMenu (섹션 추가 버튼)
 */

// ────────────── 섹션 타입 (11종) ──────────────

export type SectionType =
  // 옛 11 (D119/D125 보존)
  | 'header'
  | 'hero'
  | 'coupon'
  | 'countdown'
  | 'text_card'
  | 'cta'
  | 'video'
  | 'store_info'
  | 'sns'
  | 'promo_code'
  | 'footer'
  // D216+ 신규 16 — 카테고리 A. 시각 카드형
  | 'product_carousel'
  | 'gallery'
  | 'slideshow'
  | 'tab_cards'
  // 카테고리 B. 인터랙션 수집형
  | 'poll'
  | 'survey'
  | 'email_capture'
  | 'click_rewards'
  // 카테고리 C. 참여형 이벤트
  | 'lucky_draw'
  | 'roulette'
  | 'instant_coupon'
  | 'limited_quantity'
  // 카테고리 D. 외부 임베드 + 매장 안내
  | 'youtube_embed'
  | 'instagram_embed'
  | 'map_store_locator'
  | 'reviews'
  | 'tpl';

export const SECTION_TYPES: readonly SectionType[] = [
  // 옛 11
  'header', 'hero', 'coupon', 'countdown', 'text_card',
  'cta', 'video', 'store_info', 'sns', 'promo_code', 'footer',
  // D216+ 신규 16
  'product_carousel', 'gallery', 'slideshow', 'tab_cards',
  'poll', 'survey', 'email_capture', 'click_rewards',
  'lucky_draw', 'roulette', 'instant_coupon', 'limited_quantity',
  'youtube_embed', 'instagram_embed', 'map_store_locator', 'reviews',
  'tpl',
] as const;

/** ★ 2026-10-14 참여 8종(완료 문구 공용 칸 대상) — 백엔드 registry PARTICIPATION_TYPES 미러(테스트가 같음을 고정). */
export const PARTICIPATION_TYPES: readonly SectionType[] = [
  'poll', 'survey', 'email_capture', 'click_rewards',
  'lucky_draw', 'roulette', 'instant_coupon', 'limited_quantity',
] as const;

// ────────────── Props 타입 ──────────────

export type HeaderProps = {
  variant: 'logo' | 'banner' | 'countdown' | 'coupon';
  align?: 'left' | 'center' | 'right'; // logo형 정렬(기본 center) — ★ 2026-07-08 'right' 추가(UI 좌·중·우 버튼 지원, 타입 누락으로 우측 미반영이던 문제)
  brand_size?: 'sm' | 'md' | 'lg'; // 브랜드명 크기(기본 md)
  logo_size?: 'sm' | 'md' | 'lg';  // 로고 크기(기본 md)
  logo_url?: string;
  brand_name?: string;
  phone?: string;
  event_title?: string;
  event_date?: string;
  discount_label?: string;
  coupon_code?: string;
  banner_image_url?: string;
  // ★ 2026-07-15 헤더 제목(브랜드명) 색(임은지 신고) — 미지정 = 기본 neutral-900. backend 미러.
  title_color?: string;
  // ★ 2026-07-15 브랜드명 표시 여부(서수란 신고) — 미지정/true = 표시(현행), false = 로고만. backend 미러.
  show_brand_name?: boolean;
};

export type HeroProps = {
  image_url?: string;
  headline: string;
  sub_copy?: string;
  overlay_gradient?: boolean;
  align: 'left' | 'center' | 'right';
  height: 'sm' | 'md' | 'lg' | 'full';
  // ★ 2026-07-02 텍스트 색상 직접 지정 (미지정 = 기본색) — backend dm-section-registry와 동일
  headline_color?: string;
  sub_copy_color?: string;
  // ★ 2026-07-02(2) 폰트 크기 직접 선택(px) — backend dm-section-registry와 동일
  headline_size?: number;
  sub_copy_size?: number;
  // ★ 2026-07-13 디자인 3.0 이미지 스튜디오 — backend dm-section-registry와 동일 (미지정 = 하위호환)
  overlay?: 'none' | 'soft' | 'strong' | 'brand' | 'top';
  focus?: 'center' | 'top' | 'bottom';
  // ★ 2026-07-22 이미지 맞춤 — cover(꽉 차게·잘림) / contain(전체 보임·잘림 X). 완성 포스터를 히어로에 통짜로. 미지정=cover(회귀 0). backend 미러.
  image_fit?: 'cover' | 'contain';
  headline_emphasis?: 'none' | 'marker' | 'underline';
};

export type CouponProps = {
  discount_label: string;
  // ★ 2026-09-04 (임은지 접수 cmtl45k4207zljnotyot1x338) `discount_type` 제거 — 편집기만 쓰고 캔버스·DM SSR·
  //   이메일 렌더러 어디도 읽지 않던 고아 속성이었다. 혜택 표현은 discount_label, 시각 변형은 구도가 소유. backend 미러.
  coupon_code?: string;
  expire_date?: string;
  min_purchase?: number;
  usage_condition?: string;
  cta_url?: string;
  // ★ 2026-07-15 → 2026-07-23 재정의(임은지 신고): 쿠폰코드 버튼(알약) 배경색. 미지정 = 기본 #171717. backend 미러.
  //   (옛 "쿠폰 사용하기" CTA 색 배선 폐지 — CTA는 공통 '버튼 색'(accent_color)이 담당.)
  button_color?: string;
  // ★ 2026-07-23 (임은지) 쿠폰 색 분리 — 미지정 = 기존 기본값(회귀 0). backend 미러.
  code_text_color?: string; // 쿠폰코드 글씨색 (기본 #fff)
  label_color?: string;     // 할인 라벨 글씨색 (기본 var(--dm-primary))
  card_bg_color?: string;   // 쿠폰 카드 배경색 (기본 var(--dm-bg))
};

export type CountdownProps = {
  end_datetime: string;
  urgency_text?: string;
  // 2026-07-09: 카운트다운 배경색·상단문구 글씨색 (미지정 = 기본 다크/accent)
  background_color?: string;
  urgency_color?: string;
  show_days: boolean;
  show_hours: boolean;
  show_minutes: boolean;
  show_seconds: boolean;
};

export type TextCardProps = {
  tag?: string;
  headline: string;
  body: string;
  align: 'left' | 'center';
  image_url?: string;
  image_position: 'top' | 'left' | 'right' | 'bottom';
  // ★ 2026-07-02 텍스트 색상 직접 지정 (미지정 = 기본색) — backend dm-section-registry와 동일
  headline_color?: string;
  body_color?: string;
  // ★ 2026-07-02(2) 폰트 크기 직접 선택(px) — backend dm-section-registry와 동일
  headline_size?: number;
  body_size?: number;
  // ★ 2026-07-13 디자인 3.0 — 헤드라인 강조. backend dm-section-registry와 동일
  headline_emphasis?: 'none' | 'marker' | 'underline';
};

// ★ 2026-07-02(2) 폰트 크기 선택지 — 히어로/텍스트 카드 속성 패널 공용 (''=기본 토큰 크기)
export const DM_FONT_SIZE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '기본 (자동)' },
  ...[14, 16, 18, 20, 24, 28, 32, 36, 40, 48].map((n) => ({ value: String(n), label: `${n}px` })),
];

export type CtaButton = {
  label: string;
  url: string;
  style: 'primary' | 'secondary' | 'outline';
  icon?: string;
  // ★ 2026-07-15 버튼 색 직접 지정(남지현·임은지 신고) — 미지정 = 스타일 프리셋 색 유지(회귀 0). backend registry 미러.
  color?: string;
  // ★ 2026-10-08 버튼 글씨 색(임은지 접수) — 미지정 = 구도·스타일 기본 글씨색. backend registry 미러.
  text_color?: string;
};

export type CtaProps = {
  buttons: CtaButton[];
  layout: 'stack' | 'row';
};

export type VideoProps = {
  video_url: string;
  video_type: 'youtube' | 'direct';
  thumbnail_url?: string;
  caption?: string;
  autoplay: boolean;
};

export type StoreInfoProps = {
  phone?: string;
  website?: string;
  email?: string;
  address?: string;
  map_url?: string;
  business_hours?: string;
};

export type SnsChannel = {
  type: 'instagram' | 'youtube' | 'kakao' | 'naver' | 'facebook' | 'twitter';
  url: string;
  handle?: string;
};

export type SnsProps = {
  channels: SnsChannel[];
  layout: 'icons' | 'buttons';
};

export type PromoCodeProps = {
  code: string;
  description?: string;
  instructions?: string;
  cta_url?: string;
  cta_label?: string;
};

export type FooterProps = {
  notes?: string;
  cs_phone?: string;
  cs_hours?: string;
  legal_text?: string;
  show_unsubscribe_link?: boolean;
};

// ────────────── D216+ 신규 16 Props ──────────────

// ★ 2026-11-14 C133 F2 ② signal_text · signal_name = 받는 사람에게 보이는 반응 숫자(서버가 만든 글자를 문서에 고정 · 그 숫자를 센 상품 이름). backend 미러.
export type ProductCarouselItem = { id?: string; image_url: string; name: string; price: number; discount_price?: number; discount_rate?: number; link_url?: string; signal_text?: string; signal_name?: string; };
// image_fit: 채우기(cover=꽉 차게·기존 기본) / 맞추기(contain=전체 보임·잘림 X). image_focus: cover일 때 보일 초점(정렬). 미지정=cover/center(회귀 0).
export type ProductCarouselProps = { title?: string; products: ProductCarouselItem[]; show_indicator?: boolean; show_signal?: boolean; reco_order?: boolean; reco_front?: number; image_fit?: 'cover' | 'contain'; image_focus?: 'top' | 'center' | 'bottom'; background_color?: string; caption_bg_color?: string; image_height?: 'sm' | 'md' | 'lg'; /* ★ 2026-08-26 제목 크기·색(임은지) — 백엔드 dm-section-registry 미러 */ title_size?: 'sm' | 'md' | 'lg'; title_color?: string; };

export type GalleryImage = { url: string; caption?: string; link_url?: string; };
export type GalleryProps = { title?: string; images: GalleryImage[]; layout: 'grid_2x2' | 'grid_3x3' | 'list_1xN' | 'masonry'; enable_zoom?: boolean; enable_fullscreen?: boolean; full_bleed?: boolean; };

export type SlideshowSlide = { image_url: string; caption?: string; link_url?: string; };
export type SlideshowProps = { slides: SlideshowSlide[]; interval_ms: number; show_pause?: boolean; show_indicator?: boolean; slide_ratio?: '16:9' | '1:1' | '3:4' | 'original'; };

// ★ 2026-08-31 (임은지 접수 cmtgmu3ws0536jnotc8z54i1c) `link_url` = content_type='image'일 때 이미지를 눌러
//   이동할 주소(선택). 상품 목록은 줄 안의 URL이 상품마다 링크가 되지만 이미지에는 그 자리가 없었다.
//   미지정 = 링크 없는 이미지(현행 그대로 · 회귀 0). 다른 content_type은 이 값을 읽지 않는다.
export type TabCardItem = { label: string; content_type: 'text' | 'image' | 'product_list'; content: string; link_url?: string; };
// ★ 2026-07-23 (임은지) tab_active_bg/text_color = 활성 탭 버튼 배경/글씨색(미지정=#171717/#fff·회귀 0). backend 미러.
//   탭 버튼 글씨 크기 = 섹션 '제목 크기'(--dm-fs-tab), 탭 내용 크기 = 섹션 '본문 크기'.
export type TabCardsProps = { tabs: TabCardItem[]; default_tab_index?: number; tab_active_bg?: string; tab_active_text_color?: string; };

export type PollOption = { id: string; label: string; };
// ★ 2026-10-14 success_text = 완료 문구(참여 8종 공용 칸 · 백엔드 미러)
export type PollProps = { question: string; options: PollOption[]; allow_multiple?: boolean; success_text?: string; };

export type SurveyQuestion = { id: string; type: 'single' | 'multiple' | 'text' | 'rating'; question: string; options?: string[]; required?: boolean; };
export type SurveyProps = { title?: string; questions: SurveyQuestion[]; show_progress?: boolean; completion_reward_text?: string; success_text?: string; };

export type EmailCaptureProps = { headline: string; description?: string; reward_description?: string; consent_text: string; consent_required: boolean; success_text?: string; legal_notice?: string; };

export type ClickRewardsProps = { reward_type: 'like' | 'share' | 'scroll'; target_count: number; reward_description: string; show_progress: boolean; success_text?: string; };

export type LuckyDrawFormField = { name: 'name' | 'phone' | 'email'; required: boolean; };
export type LuckyDrawPrize = { rank: number; name: string; count: number; };
// ★ 1206 §26-4 C-2 draw_mode(없음 = 마감 뒤 자동 추첨 · preset = 엑셀로 정한 당첨자) — backend 미러
export type LuckyDrawProps = { title: string; description?: string; form_fields: LuckyDrawFormField[]; draw_at: string; result_announce_url?: string; consent_text: string; prizes?: LuckyDrawPrize[]; success_text?: string; draw_mode?: 'random' | 'preset'; };

export type RouletteSegment = { id: string; label: string; probability: number; reward_description?: string; prize_count?: number; };
// ★ 1206 §26-4 C 즉석 놀이 넷(game) · 당첨 방식(win_mode) · 참여 자격(entry) — backend 미러(없음 = 지금 룰렛 그대로)
export type RouletteProps = { segments: RouletteSegment[]; spin_animation_ms?: number; success_text?: string; game?: 'wheel' | 'scratch' | 'gift' | 'capsule'; win_mode?: 'random' | 'preset_only' | 'mixed'; entry?: 'anyone' | 'token_only'; };

// ★ 2026-07-23 (임은지) button_bg_color/button_text_color = '쿠폰 받기' 버튼 배경/글씨색(미지정=primary/#fff·회귀 0). backend 미러.
export type InstantCouponProps = { coupon_label: string; discount_description: string; expires_at?: string; conditions?: string; usage_instructions?: string; button_bg_color?: string; button_text_color?: string; success_text?: string; };

export type LimitedQuantityProps = { title: string; description?: string; total_quantity: number; current_remaining?: number; signup_url?: string; success_text?: string; };

export type YoutubeEmbedProps = { video_url: string; auto_play?: boolean; thumbnail_url?: string; };

export type InstagramEmbedProps = { post_url: string; };

export type MapStore = { id: string; name: string; address: string; phone?: string; hours?: string; };
export type MapStoreLocatorProps = { stores: MapStore[]; default_zoom?: number; };

export type ReviewItem = { rating: number; author: string; body: string; date?: string; };
export type ReviewsProps = { title?: string; reviews: ReviewItem[]; show_average_rating?: boolean; show_more_link?: string; star_color?: string; };

// ★ 1206 §26-4 템플릿 블록 — backend 미러(렌더 = 서버 dm-template-blocks 한 곳)
export type TplProps = { block: string; age?: 'base' | 'senior'; palette?: Record<string, string | boolean>; fields: Record<string, unknown>; };

/**
 * 섹션 칸 고치기 한 곳(DM · 메일 편집 저장소가 모두 이 함수로 덮는다) — 템플릿 블록은 칸이 `fields` 한 묶음이라 보낸 칸만 덮는다(상품 줄 `items` 도 줄마다).
 * 사진은 올리는 데 시간이 걸린다. 묶음째 덮으면 그사이 고친 글과 값이 올리기 시작할 때의 값으로 되돌아간다.
 */
export function patchSectionProps(section: { type: string; props: unknown }, patch: Record<string, any>): any {
  const cur = (section.props || {}) as Record<string, any>;
  if (section.type !== 'tpl' || !patch.fields) return { ...cur, ...patch };
  const items = Array.isArray(patch.fields.items) && Array.isArray(cur.fields?.items) ? { items: cur.fields.items.map((x: any, i: number) => ({ ...x, ...patch.fields.items[i] })) } : {};
  return { ...cur, ...patch, fields: { ...cur.fields, ...patch.fields, ...items } };
}

/** ★ C220 장면의 큰 사진 바꾸기(바꿀 칸만) — 옛 사진에서 나온 것(앞에 겹친 인물 · 메일용 그림)을 버리고, 화면 가득한 새 사진 위에서도 글이 읽히게 바탕을 깐다 */
export function lookImagePatch(props: TplProps, url: string): Pick<TplProps, 'fields' | 'palette'> {
  const f = props.fields || {};
  return {
    fields: { image: url, layer: undefined, still: undefined, ...(f.fit === 'cut' ? { fit: 'card' } : {}) },
    palette: f.fit === 'cover' ? { ...props.palette, top_scrim: true, bottom_scrim: true } : props.palette,
  };
}

/**
 * ★ C220 첫 장면과 그 아래 상품 모음(products 블록)은 같은 상품을 보인다 — 장면에서 고친 이름 · 값 · 주소를 상품 모음의 그 상품에도 옮긴다(한 DM 에 값이 둘이 되지 않게).
 * was · now = 고친 장면의 앞 · 뒤 · list = 살필 섹션(다른 장에 있을 수 있어 장마다 부른다) · 그 상품 = 같은 자리 + 고치기 전 이름과 주소가 같은 것.
 * 사진은 장면마다 다르므로 옮기지 않는다 · 색 목록 · 복제한 다른 장면은 따로 고치는 것이라 건드리지 않는다.
 */
export function syncTplItems<S extends { type: string; props: unknown }>(list: S[], was: S | undefined, now: S | undefined): S[] {
  const fieldsOf = (s: S | undefined): any => (s?.type === 'tpl' ? (s.props as any)?.fields : null);
  const a = fieldsOf(was)?.items, b = fieldsOf(now)?.items;
  if (!fieldsOf(now)?.look || !Array.isArray(a) || !Array.isArray(b) || a === b) return list;
  const same = (x: any, y: any) => String(x?.name ?? '') === String(y?.name ?? '') && String(x?.url ?? '') === String(y?.url ?? '');
  // 이번에 바뀐 칸만(복제한 장면에서 다른 줄을 고쳐도 옛 값이 되돌아오지 않게)
  const changed = (i: number) => Object.fromEntries(['name', 'price', 'sale_price', 'url'].filter((k) => a[i]?.[k] !== b[i]?.[k]).map((k) => [k, b[i]?.[k]]));
  return list.map((s) => {
    const f = fieldsOf(s);
    if ((s.props as any)?.block !== 'products' || !Array.isArray(f?.items)) return s;
    const items = f.items.map((x: any, i: number) => (a[i] && b[i] && same(a[i], x) ? { ...x, ...changed(i) } : x));
    return { ...s, props: { ...(s.props as any), fields: { ...f, items } } };
  });
}

export type SectionPropsMap = {
  // 옛 11
  header:     HeaderProps;
  hero:       HeroProps;
  coupon:     CouponProps;
  countdown:  CountdownProps;
  text_card:  TextCardProps;
  cta:        CtaProps;
  video:      VideoProps;
  store_info: StoreInfoProps;
  sns:        SnsProps;
  promo_code: PromoCodeProps;
  footer:     FooterProps;
  // D216+ 신규 16
  product_carousel:  ProductCarouselProps;
  gallery:           GalleryProps;
  slideshow:         SlideshowProps;
  tab_cards:         TabCardsProps;
  poll:              PollProps;
  survey:            SurveyProps;
  email_capture:     EmailCaptureProps;
  click_rewards:     ClickRewardsProps;
  lucky_draw:        LuckyDrawProps;
  roulette:          RouletteProps;
  instant_coupon:    InstantCouponProps;
  limited_quantity:  LimitedQuantityProps;
  youtube_embed:     YoutubeEmbedProps;
  instagram_embed:   InstagramEmbedProps;
  map_store_locator: MapStoreLocatorProps;
  reviews:           ReviewsProps;
  tpl:               TplProps;
};

export type SectionProps = SectionPropsMap[SectionType];

export type VariableBinding = {
  variable: string;
  fallback: string;
  hide_section_if_empty?: boolean;
};

export type Section = {
  id: string;
  type: SectionType;
  order: number;
  visible: boolean;
  style_variant?: string;
  /** 섹션 구도 변형(아트디렉션). 미설정=classic(기본). 허용값은 백엔드 dm-art-direction.TREATMENTS */
  treatment?: string;
  props: SectionProps;
  ai_locked?: boolean;
  variable_fallbacks?: VariableBinding[];
  /** 섹션 공통 정렬(좌/가운데/우) — 전 섹션 일괄. 미설정 시 가운데 */
  align?: 'left' | 'center' | 'right';
  /** 섹션 버튼/액센트 색 override — 미설정 시 브랜드 색 */
  accent_color?: string;
  /** ★ 2026-07-14 배경면=그라데이션 두 번째 색 직접 지정(임은지). 미설정=--dm-primary 기반 자동 도출(회귀 0) */
  accent_color_2?: string;
  /** ★ 2026-07-02(2) 섹션 공통 텍스트 크기(px) — 제목급/본문급 토큰 일괄 override. 미설정=기본 */
  title_size?: number;
  text_size?: number;
  /** ★ 2026-07-13 디자인 3.0 — 섹션 배경면/연결부/겹침. backend dm-section-registry와 동일 (미설정=현행) */
  background?: 'soft' | 'tint' | 'dark' | 'gradient' | 'glass';
  divider_shape?: 'wave' | 'slant' | 'curve';
  pull_up?: boolean;
  /** ★ 2026-09-04 (남지현 접수) 이 블록만 포인트 장식(모티프) 끄기. 미설정 = 캠페인 테마를 따름. backend 미러 */
  motif?: 'none';
  /** ★ 2026-10-17 템플릿 캠페인 — 슬라이드 장 채움(남은 높이) · 템플릿 장 키(배치 전환 다시 묶기). backend 미러 · 미설정 = 현행 */
  fit?: 'grow';
  tpl_slot?: string;
  /** 개인화 조건부 표시 — 충족 안 하는 수신자에겐 이 섹션 제외(미설정=항상 표시). 이메일 발송 시 평가 */
  display_condition?: {
    field: string;
    op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains';
    value: string;
  };
};

// ────────────── 기본값 ──────────────

export const SECTION_DEFAULTS: { [K in SectionType]: SectionPropsMap[K] } = {
  header: {
    variant: 'logo',
    brand_name: '',
  },
  hero: {
    headline: '',
    align: 'center',
    height: 'md',
  },
  coupon: {
    discount_label: '',
  },
  countdown: {
    end_datetime: '',
    show_days: true,
    show_hours: true,
    show_minutes: true,
    show_seconds: false,
  },
  text_card: {
    headline: '',
    body: '',
    align: 'left',
    image_position: 'top',
  },
  cta: {
    buttons: [{ label: '자세히 보기', url: '', style: 'primary' }],
    layout: 'stack',
  },
  video: {
    video_url: '',
    video_type: 'youtube',
    autoplay: false,
  },
  store_info: {},
  sns: {
    channels: [],
    layout: 'icons',
  },
  promo_code: {
    code: '',
  },
  footer: {
    show_unsubscribe_link: true,
  },
  // D216+ 신규 16
  product_carousel: { products: [], show_indicator: true },
  gallery: { images: [], layout: 'grid_2x2', enable_zoom: true, enable_fullscreen: false },
  slideshow: { slides: [], interval_ms: 4000, slide_ratio: '16:9', show_pause: true, show_indicator: true },
  tab_cards: { tabs: [{ label: '탭 1', content_type: 'text', content: '[직접 작성해주세요]' }], default_tab_index: 0 },
  poll: { question: '[직접 작성해주세요]', options: [{ id: '1', label: '옵션 1' }, { id: '2', label: '옵션 2' }], allow_multiple: false },
  survey: { questions: [], show_progress: true },
  email_capture: { headline: '[직접 작성해주세요]', consent_text: '개인정보 수집 및 마케팅 정보 수신 동의', consent_required: true },
  click_rewards: { reward_type: 'like', target_count: 10, reward_description: '[직접 작성해주세요]', show_progress: true },
  lucky_draw: { title: '[직접 작성해주세요]', form_fields: [{ name: 'name', required: true }, { name: 'phone', required: true }], draw_at: '', consent_text: '개인정보 수집 및 마케팅 정보 수신 동의' },
  roulette: { segments: Array.from({ length: 8 }, (_, i) => ({ id: String(i + 1), label: `옵션 ${i + 1}`, probability: 0.125 })), spin_animation_ms: 3000 },
  instant_coupon: { coupon_label: '[직접 작성해주세요]', discount_description: '[직접 작성해주세요]' },
  limited_quantity: { title: '[직접 작성해주세요]', total_quantity: 100 },
  youtube_embed: { video_url: '', auto_play: false },
  instagram_embed: { post_url: '' },
  map_store_locator: { stores: [], default_zoom: 14 },
  reviews: { reviews: [], show_average_rating: true },
  tpl: { block: 'hero_photo', fields: { title: '머리 글', cta_label: '자세히 보기' } },
};

// ────────────── 메타데이터 ──────────────

export type SectionCategory = 'header_footer' | 'hero_visual' | 'commerce' | 'interactive' | 'event' | 'embed' | 'info';

export type SectionMeta = {
  label: string;
  description: string;
  icon: string;
  maxCount: number;
  defaultStyleVariant: string;
  supportsStyleVariants: string[];
  aiAware: boolean;
  category?: SectionCategory;
  beta?: boolean;
};

/**
 * ★ 2026-07-16 M4 — 스타일 변형 한국어 라벨 (단일 소스).
 * 편집기에 beauty-elegant 같은 개발자 코드값 노출 절대 금지(설계서 §1-5-3) —
 * select 등 UI는 반드시 styleVariantLabel()을 거친다. 신규 변형 추가 시 여기 등재 의무
 * (m4 게이트 테스트가 SECTION_META 전 변형의 등재를 기계 검증).
 */
export const STYLE_VARIANT_LABELS: Record<string, string> = {
  'default': '기본',
  'beauty-elegant': '뷰티 · 우아한',
  'beauty-bold': '뷰티 · 강렬한',
  'fashion-editorial': '패션 · 에디토리얼',
  'food-warm': '푸드 · 따뜻한',
  'luxury': '럭셔리',
  'editorial': '에디토리얼',
  'elegant': '우아한',
  'minimal': '미니멀',
  'bold': '강렬한',
  'urgent': '긴박한',
};

/** 스타일 변형 표시 라벨 — 미등재 값도 코드값 원문 노출 대신 순화 (하이픈 제거) */
export function styleVariantLabel(v: string): string {
  return STYLE_VARIANT_LABELS[v] || String(v || '').replace(/[-_]/g, ' ');
}

export const SECTION_META: Record<SectionType, SectionMeta> = {
  header: {
    label: '헤더',
    description: '브랜드 로고 + 고객센터번호 또는 배너/카운트다운/쿠폰 헤더',
    icon: '🏷️',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'beauty-elegant', 'fashion-editorial', 'luxury'],
    aiAware: true,
  },
  hero: {
    label: '히어로 (메인 비주얼)',
    description: '풀 배너 이미지 + 메인 헤드라인 + 서브카피',
    icon: '🎯',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'beauty-elegant', 'beauty-bold', 'fashion-editorial', 'food-warm', 'luxury'],
    aiAware: true,
  },
  coupon: {
    label: '쿠폰',
    description: '할인율 + 쿠폰코드 + 유효기간',
    icon: '🎟️',
    maxCount: 3,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'beauty-elegant', 'fashion-editorial', 'food-warm'],
    aiAware: true,
  },
  countdown: {
    label: '카운트다운',
    description: '종료 시각 + 긴급성 문구',
    icon: '⏰',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'urgent', 'elegant'],
    aiAware: true,
  },
  text_card: {
    label: '텍스트 카드',
    description: '헤드라인 + 본문 + 강조 태그',
    icon: '📝',
    maxCount: 10,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'beauty-elegant', 'fashion-editorial', 'food-warm', 'luxury'],
    aiAware: true,
  },
  cta: {
    label: 'CTA 버튼',
    description: '버튼 1~2개 + 링크',
    icon: '👆',
    maxCount: 5,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'bold', 'elegant'],
    aiAware: true,
  },
  video: {
    label: '영상',
    description: '썸네일 + 재생 버튼 + 랜딩',
    icon: '🎬',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'editorial'],
    aiAware: false,
  },
  store_info: {
    label: '매장/고객센터',
    description: '전화 + 홈페이지 + 매장찾기',
    icon: '📞',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'elegant'],
    aiAware: false,
  },
  sns: {
    label: 'SNS',
    description: '인스타/유튜브/카카오',
    icon: '📱',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'minimal'],
    aiAware: false,
  },
  promo_code: {
    label: '프로모션 코드',
    description: '프로모션 코드 + 사용안내',
    icon: '🎁',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'bold'],
    aiAware: true,
  },
  footer: {
    label: '하단 정보',
    description: '유의사항 + 고객센터 + 법정안내 + 수신거부',
    icon: '📄',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'minimal'],
    aiAware: true,
    category: 'header_footer',
  },
  // ────────────── D216+ 신규 16 메타 ──────────────
  product_carousel: { label: '상품 슬라이드', description: '상품 다수 (사진 + 가격 + 할인) 좌우 슬라이드', icon: '🛍️', maxCount: 3, defaultStyleVariant: 'default', supportsStyleVariants: ['default', 'beauty-elegant', 'fashion-editorial'], aiAware: true, category: 'commerce' },
  gallery: { label: '갤러리', description: '다중 사진 그리드 (2×2 / 3×3 / 1×N)', icon: '🖼️', maxCount: 5, defaultStyleVariant: 'default', supportsStyleVariants: ['default', 'minimal', 'editorial'], aiAware: true, category: 'hero_visual' },
  slideshow: { label: '자동 슬라이드쇼', description: '3~5초 자동 전환 + 일시정지', icon: '🎞️', maxCount: 2, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: true, category: 'hero_visual' },
  tab_cards: { label: '탭 카드', description: '카테고리별 탭 분기 콘텐츠', icon: '📑', maxCount: 3, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: false, category: 'commerce' },
  poll: { label: '실시간 투표', description: '질문 + 선택지 · 1인 1회', icon: '📊', maxCount: 2, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: true, category: 'interactive', beta: true },
  survey: { label: '설문', description: '다중 질문 + 진행률 + 완료 보상', icon: '📝', maxCount: 1, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: true, category: 'interactive', beta: true },
  email_capture: { label: '이메일 수집', description: '이메일 입력 + 동의 + 즉시 쿠폰 발급', icon: '✉️', maxCount: 1, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: true, category: 'interactive' },
  click_rewards: { label: '참여 보상', description: '좋아요 / 공유 / 스크롤 적립', icon: '⭐', maxCount: 1, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: false, category: 'interactive', beta: true },
  lucky_draw: { label: '추첨 이벤트', description: '응모 + 자동 추첨 + 결과 발표', icon: '🎁', maxCount: 1, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: true, category: 'event', beta: true },
  roulette: { label: '룰렛 이벤트', description: '8 영역 회전 휠 + 자동 당첨', icon: '🎡', maxCount: 1, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: false, category: 'event', beta: true },
  instant_coupon: { label: '즉시 쿠폰 발급', description: '만료 카운트다운 + 사용 안내', icon: '🎟️', maxCount: 2, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: true, category: 'event' },
  limited_quantity: { label: '선착순 한정', description: '실시간 잔여 수량 + 완료 알림', icon: '⏳', maxCount: 1, defaultStyleVariant: 'default', supportsStyleVariants: ['default', 'urgent'], aiAware: true, category: 'event' },
  youtube_embed: { label: 'YouTube 임베드', description: 'YouTube URL 공식 임베드', icon: '▶️', maxCount: 2, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: false, category: 'embed' },
  instagram_embed: { label: 'Instagram 임베드', description: 'Instagram post 공식 임베드', icon: '📷', maxCount: 2, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: false, category: 'embed' },
  map_store_locator: { label: '매장 찾기 지도', description: '지도 + 매장 다수 + 가까운 매장 정렬', icon: '🗺️', maxCount: 1, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: false, category: 'info' },
  reviews: { label: '리뷰', description: '별점 + 본문 + 평균 별점', icon: '⭐', maxCount: 1, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: true, category: 'info' },
  tpl: { label: '템플릿 블록', description: '템플릿으로 만든 DM 의 디자인 블록(칸 표로 고침)', icon: '🧩', maxCount: 16, defaultStyleVariant: 'default', supportsStyleVariants: ['default'], aiAware: false, category: 'hero_visual' },
};

// ────────────── 헬퍼 ──────────────

/** 섹션 타입의 기본 props를 깊은 복사로 반환 */
export function getDefaultProps<T extends SectionType>(type: T): SectionPropsMap[T] {
  return JSON.parse(JSON.stringify(SECTION_DEFAULTS[type])) as SectionPropsMap[T];
}

/** 새 Section 생성 (uuid는 호출부에서 crypto.randomUUID()) */
export function createSection<T extends SectionType>(
  type: T,
  order: number,
  overrides?: Partial<SectionPropsMap[T]>,
): Section {
  const meta = SECTION_META[type];
  const defaults = getDefaultProps(type);
  return {
    id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    order,
    visible: true,
    style_variant: meta.defaultStyleVariant,
    props: { ...defaults, ...(overrides || {}) } as SectionProps,
    variable_fallbacks: [],
  };
}

/**
 * **`order` 값을 진실로 삼아** 다시 정렬하고 0부터 번호를 매긴다.
 *
 * ⛔ 순서를 **바꾼 직후에는 쓰지 마라.** 배열 위치만 바꾸고 이 함수에 넘기면
 *   옛 `order`로 다시 정렬해 **이동이 그대로 취소된다.** 그때는 `resequence`를 쓴다.
 *   (경위 = 2026-08-25 접수 임은지 "이메일 블록이 드래그로도 화살표로도 안 움직인다")
 *   쓰는 자리 = 서버에서 받은 목록 정리 · 추가·삭제 뒤 번호 메우기.
 */
export function normalizeOrder(sections: Section[]): Section[] {
  return sections
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((s, i) => ({ ...s, order: i }));
}

/**
 * **현재 배열 순서를 진실로 삼아** `order`를 다시 매긴다(★2026-08-25 신설).
 *
 * 순서를 바꾸는 모든 자리(드래그·화살표 이동·복제 끼워넣기)가 쓴다. DM 스토어(`reorderSections`)가
 * 인라인으로 하던 것과 같은 계약이며, 이름이 있어야 다음 사람이 `normalizeOrder`를 잘못 고르지 않는다.
 */
export function resequence(sections: Section[]): Section[] {
  return sections.map((s, i) => ({ ...s, order: i }));
}

/**
 * `order` 순으로 세운 뒤 `from` 자리의 섹션을 `to` 자리로 옮기고 번호를 다시 매긴다(순수).
 *
 * 드래그와 화살표가 **같은 함수**를 쓰게 하려고 뽑았다. 이동 로직이 두 벌이면 한쪽만 고쳐진다
 * (실제로 그렇게 됐다 — DM은 고쳐졌고 이메일은 안 고쳐져 2026-08-25 접수가 됐다).
 * 경계를 벗어나거나 제자리면 **원본을 그대로 돌려준다**(호출부가 경계 검사를 또 하지 않아도 된다).
 */
export function moveWithin(sections: Section[], from: number, to: number): Section[] {
  const arr = sections.slice().sort((a, b) => a.order - b.order);
  if (from < 0 || to < 0 || from >= arr.length || to >= arr.length || from === to) return sections;
  const [moved] = arr.splice(from, 1);
  arr.splice(to, 0, moved);
  return resequence(arr);
}

/** 섹션 타입 유효성 */
export function isValidSectionType(type: string): type is SectionType {
  return SECTION_TYPES.includes(type as SectionType);
}

/** 섹션 최대 개수 초과 여부 */
export function isMaxCountExceeded(sections: Section[], type: SectionType): boolean {
  const max = SECTION_META[type].maxCount;
  const count = sections.filter((s) => s.type === type).length;
  return count >= max;
}

/** 섹션 추가 메뉴 정렬 순서 (권장 배치 순).
 *  ★ 2026-07-15 상품 슬라이드 등 신규 섹션 누락(임은지 신고) — D216+ 신규 16종이 SECTION_META·렌더엔 있는데
 *  이 메뉴 배열만 갱신 누락돼 수동 추가에서 안 보였다(AI 자동생성은 사용). 신규 안정 섹션 전체를 카테고리 순 편입.
 *  품질 미보증(SECTION_META.beta) 5종(poll·survey·click_rewards·lucky_draw·roulette)은 실험실 정책상 제외. */
export const SECTION_ADD_MENU_ORDER: SectionType[] = [
  // 헤더/히어로
  'header',
  'hero',
  // 비주얼
  'gallery',
  'slideshow',
  // 커머스
  'product_carousel',
  'tab_cards',
  // 혜택/긴급
  'coupon',
  'instant_coupon',
  'countdown',
  'limited_quantity',
  // 본문/행동
  'text_card',
  'cta',
  'promo_code',
  'email_capture',
  // 미디어
  'video',
  'youtube_embed',
  'instagram_embed',
  // 정보/마감
  'reviews',
  'map_store_locator',
  'store_info',
  'sns',
  'footer',
];
