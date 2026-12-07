/**
 * dm-section-registry.ts — DM 섹션 11종의 타입/기본값/메타데이터 레지스트리 (Backend SSOT)
 *
 * ⚠️ SSOT — 프론트 미러: packages/frontend/src/utils/dm-section-defaults.ts
 *    섹션 타입/Props 구조/기본값 변경 시 양쪽 동시 수정 필수.
 *
 * 소비처:
 *  - dm-viewer.ts (HTML 렌더)
 *  - dm-ai.ts (Layout Recommender, Copy Generator)
 *  - dm-validate.ts (검수 엔진)
 *  - dm-builder.ts (CRUD)
 *
 * 설계서: status/DM-PRO-DESIGN.md §7
 */

// ────────────── 섹션 타입 정의 (11종) ──────────────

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
  // ★ 1206 §26-4 0-② 템플릿 디자인 블록(렌더 = dm-template-blocks.ts 한 곳 · 템플릿 만들기만 넣음 · 블록 추가 팔레트 밖)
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

/**
 * ★ 2026-10-14 참여 8종(임은지 접수 ② 완료 문구) — "받는 사람이 눌러서 서버에 남기는" 블록.
 *  완료 문구(`success_text`)·변수 치환표·뷰어 완료 분기·커버리지 테스트가 전부 이 하나를 읽는다(손 목록 3벌 금지).
 *  렌더러가 `data-dm-result`를 내는 타입과 같아야 하고(테스트 고정) 프론트 미러 = `dm-section-defaults.ts` PARTICIPATION_TYPES.
 */
export const PARTICIPATION_TYPES: readonly SectionType[] = [
  'poll', 'survey', 'email_capture', 'click_rewards',
  'lucky_draw', 'roulette', 'instant_coupon', 'limited_quantity',
] as const;

// ────────────── Props 타입 (섹션별) ──────────────

export type HeaderProps = {
  variant: 'logo' | 'banner' | 'countdown' | 'coupon';
  align?: 'left' | 'center' | 'right'; // logo형 정렬(기본 center) — ★ 2026-07-08 'right' 추가(프론트 미러, UI 좌·중·우 지원)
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
  // ★ 2026-07-15 헤더 제목(브랜드명) 색(임은지 신고) — 미지정 = 기본 neutral-900. 프론트 미러.
  title_color?: string;
  // ★ 2026-07-15 브랜드명 표시 여부(서수란 신고) — 미지정/true = 표시(현행), false = 로고만. 프론트 미러.
  show_brand_name?: boolean;
};

export type HeroProps = {
  image_url?: string;
  headline: string;
  sub_copy?: string;
  overlay_gradient?: boolean;
  align: 'left' | 'center' | 'right';
  height: 'sm' | 'md' | 'lg' | 'full';
  // ★ 2026-07-02 텍스트 색상 직접 지정 — 미지정 = 기존 기본색 그대로 (이메일 + DM classic 렌더 적용)
  headline_color?: string;
  sub_copy_color?: string;
  // ★ 2026-07-02(2) 폰트 크기 직접 선택(px, 10~80) — 미지정 = 기존 토큰 크기 그대로
  headline_size?: number;
  sub_copy_size?: number;
  // ★ 2026-07-13 디자인 3.0 이미지 스튜디오 — 미지정 = overlay_gradient 하위호환 렌더 그대로
  overlay?: 'none' | 'soft' | 'strong' | 'brand' | 'top';   // 오버레이 프리셋(방향·강도·브랜드 틴트)
  focus?: 'center' | 'top' | 'bottom';                      // 이미지 초점(object-position)
  image_fit?: 'cover' | 'contain';                          // ★ 2026-07-22 cover(꽉 차게·잘림)/contain(전체·잘림X). 완성 포스터 통짜. 미지정=cover(회귀 0)
  headline_emphasis?: 'none' | 'marker' | 'underline';      // 헤드라인 강조(형광 마커/밑줄 스트로크)
};

export type CouponProps = {
  discount_label: string;
  // ★ 2026-09-04 (임은지 접수 cmtl45k4207zljnotyot1x338) `discount_type` 제거 — 편집기만 쓰고 캔버스·DM SSR·
  //   이메일 렌더러 어디도 읽지 않던 고아 속성이었다(고르는 대로 화면이 안 바뀐다는 접수 그대로).
  //   혜택 표현은 discount_label 자유 입력이, 시각 변형은 구도(treatment)가 소유한다. 옛 저장값은 무시된다.
  coupon_code?: string;
  expire_date?: string;
  min_purchase?: number;
  usage_condition?: string;
  // ★ 2026-07-15 → 2026-07-23 재정의(임은지 신고): 쿠폰코드 버튼(알약) 배경색. 미지정 = 기본 #171717. 프론트 미러.
  //   (옛 "쿠폰 사용하기" CTA 색 배선 폐지 — CTA는 공통 '버튼 색'(accent_color)이 담당.)
  button_color?: string;
  // ★ 2026-07-23 (임은지) 쿠폰 색 분리 — 각 요소 개별 지정. 미지정 = 기존 기본값(회귀 0). 프론트 미러.
  code_text_color?: string; // 쿠폰코드 글씨색 (기본 #fff)
  label_color?: string;     // 할인 라벨 글씨색 (기본 var(--dm-primary))
  card_bg_color?: string;   // 쿠폰 카드 배경색 (기본 var(--dm-bg))
  cta_url?: string;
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
  // ★ 2026-07-02 텍스트 색상 직접 지정 — 미지정 = 기존 기본색 그대로
  headline_color?: string;
  body_color?: string;
  // ★ 2026-07-02(2) 폰트 크기 직접 선택(px, 10~80) — 미지정 = 기존 토큰 크기 그대로
  headline_size?: number;
  body_size?: number;
  // ★ 2026-07-13 디자인 3.0 — 헤드라인 강조(형광 마커/밑줄 스트로크). 미지정 = 현행
  headline_emphasis?: 'none' | 'marker' | 'underline';
};

export type CtaButton = {
  label: string;
  url: string;
  style: 'primary' | 'secondary' | 'outline';
  icon?: string;
  // ★ 2026-07-15 버튼 색 직접 지정(남지현·임은지 신고) — 미지정 = 스타일 프리셋 색(dm-cta-*) 유지(회귀 0). 프론트 defaults 미러.
  color?: string;
  // ★ 2026-10-08 버튼 글씨 색(임은지 접수 cmuz1aijm0) — 미지정 = 구도·스타일 기본 글씨색(회귀 0). DM 발행 · DM 캔버스 · 이메일 렌더러가 같은 규칙. 프론트 defaults 미러.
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

// ────────────── D216+ 신규 16 섹션 Props ──────────────

// 카테고리 A. 시각 카드형

export type ProductCarouselItem = {
  id?: string;
  image_url: string;
  name: string;
  price: number;
  discount_price?: number;
  discount_rate?: number;
  link_url?: string;
  // ★ 2026-11-14 C133 F2 ② 받는 사람에게 보이는 반응 숫자 — 서버가 만든 글자를 문서에 고정한다(보여 줄 때 다시 세지 않는다).
  //   signal_name = 그 숫자를 센 상품 이름(이름을 바꾸면 줄이 사라진다 = 옛 상품의 숫자가 붙지 않는다). 그리는 조건 = product-signal-text signalLineOf.
  signal_text?: string;
  signal_name?: string;
};

export type ProductCarouselProps = {
  title?: string;
  products: ProductCarouselItem[];
  show_indicator?: boolean;
  // ★ 2026-07-14 이미지 맞춤(남지현) — 프론트 미러(옛 프론트에만 있던 필드 정합)
  image_fit?: 'cover' | 'contain';
  image_focus?: 'top' | 'center' | 'bottom';
  // ★ 2026-07-15 상품슬라이드 색·이미지 높이(서수란 신고) — 미지정 = 현행(배경 회색·캡션 무배경·md 높이). 프론트 미러.
  background_color?: string;   // 슬라이드 섹션 배경(기본 회색 var(--dm-neutral-50) 대체)
  caption_bg_color?: string;   // 상품명·가격 글씨공간(카드) 배경
  image_height?: 'sm' | 'md' | 'lg';  // 이미지 높이 조정(기본 md — 기존 고정 높이)
  // ★ 2026-08-26 제목 크기·색(임은지 접수) — 미지정 = 현행(md·본문색). DM·이메일 양쪽 렌더러가 함께 소비한다.
  title_size?: 'sm' | 'md' | 'lg';
  title_color?: string;
  // ★ 2026-11-14 C133 F2 ② 반응 숫자 표시(미지정 = 끔 = 옛 출력 그대로) · F2 ① 받는 분마다 관심 상품을 앞에(열람 · 발송 때 서버가 순서만 바꾼다 · dm-reco-order)
  show_signal?: boolean;
  reco_order?: boolean;
  // reco_front = 그 받는 사람에게 앞세울 상품의 자리 — 열람 · 발송 길이 그 사람 것으로 싣는 값(편집기 속성 아님 · 저장하는 값이 아니다 · dm-reco-order)
  reco_front?: number;
};

export type GalleryImage = {
  url: string;
  caption?: string;
  link_url?: string;
};

export type GalleryProps = {
  title?: string;
  images: GalleryImage[];
  layout: 'grid_2x2' | 'grid_3x3' | 'list_1xN' | 'masonry';
  enable_zoom?: boolean;
  enable_fullscreen?: boolean;
  /** ★ 2026-07-15 풀화면(패딩·테두리·라운드·간격 0) — DM 렌더러가 읽어 왔고 ★ 2026-09-09 이메일 렌더러도 세로 1열에서 읽는다(타입만 뒤늦게 등재 · 동작 무변경) */
  full_bleed?: boolean;
};

export type SlideshowSlide = {
  image_url: string;
  caption?: string;
  link_url?: string;
};

export type SlideshowProps = {
  slides: SlideshowSlide[];
  interval_ms: number;
  show_pause?: boolean;
  show_indicator?: boolean;
  /** ★ 2026-07-30 (남지현 접수) 슬라이드 크기 — 16:9(기본·현행)/1:1 정방형/3:4 세로 = 고정 비율 cover, original = 원본 비율 그대로(크롭 0) */
  slide_ratio?: '16:9' | '1:1' | '3:4' | 'original';
};

export type TabCardItem = {
  label: string;
  content_type: 'text' | 'image' | 'product_list';
  content: string;
  /**
   * ★ 2026-08-31 (임은지 접수 cmtgmu3ws0536jnotc8z54i1c) 이미지 탭을 눌렀을 때 이동할 주소.
   * `content_type='image'`일 때만 읽는다. 미지정 = 링크 없는 이미지(현행 · 회귀 0).
   * frontend `utils/dm-section-defaults.ts`의 미러(registry ↔ defaults 복제 패턴).
   */
  link_url?: string;
};

export type TabCardsProps = {
  tabs: TabCardItem[];
  default_tab_index?: number;
  // ★ 2026-07-23 (임은지) 활성 탭 버튼 배경/글씨색 — 프론트 미러(옛 프론트에만 있던 필드 정합 · 렌더러는 이미 읽음)
  tab_active_bg?: string;
  tab_active_text_color?: string;
};

// 카테고리 B. 인터랙션 수집형

export type PollOption = {
  id: string;
  label: string;
};

export type PollProps = {
  question: string;
  options: PollOption[];
  allow_multiple?: boolean;
  /** ★ 2026-10-14 완료 문구 — 참여 8종(PARTICIPATION_TYPES) 공용 칸. 미지정 = 뷰어 기본 문구(출력 불변). */
  success_text?: string;
};

export type SurveyQuestion = {
  id: string;
  type: 'single' | 'multiple' | 'text' | 'rating';
  question: string;
  options?: string[];
  required?: boolean;
};

export type SurveyProps = {
  title?: string;
  questions: SurveyQuestion[];
  show_progress?: boolean;
  completion_reward_text?: string;
  success_text?: string; // ★ 2026-10-14 완료 문구(공용 칸) · 비면 completion_reward_text가 완료 문구로(renderer doneTextOf)
};

export type EmailCaptureProps = {
  headline: string;
  description?: string;
  reward_description?: string;
  consent_text: string;
  consent_required: boolean;
  success_text?: string;
  legal_notice?: string;
};

export type ClickRewardsProps = {
  reward_type: 'like' | 'share' | 'scroll';
  target_count: number;
  reward_description: string;
  show_progress: boolean;
  success_text?: string; // ★ 2026-10-14 완료 문구(공용 칸)
};

// 카테고리 C. 참여형 이벤트

export type LuckyDrawFormField = {
  name: 'name' | 'phone' | 'email';
  required: boolean;
};

/** 추첨 경품 등급 (A editor 설정 → 발행 시 dm_prizes win_method='random' 동기화) */
export type LuckyDrawPrize = {
  rank: number;
  name: string;
  count: number;
};

export type LuckyDrawProps = {
  title: string;
  description?: string;
  form_fields: LuckyDrawFormField[];
  draw_at: string;
  result_announce_url?: string;
  consent_text: string;
  prizes?: LuckyDrawPrize[];
  success_text?: string; // ★ 2026-10-14 완료 문구(공용 칸)
  // ★ 1206 §26-4 C-2 추첨 방식 — 없음 = 마감 뒤 자동 추첨(지금) · preset = 엑셀로 정한 당첨자(발행 전 명단 = 발행 관문 · 명단이 있는 섹션은 경품 동기화 · 자동 추첨 경품 0)
  draw_mode?: 'random' | 'preset';
};

export type RouletteSegment = {
  id: string;
  label: string;
  probability: number;
  reward_description?: string;
  prize_count?: number; // 재고(>0=경품, 0/없음=꽝). 발행 시 dm_prizes win_method='roulette' 동기화
};

export type RouletteProps = {
  segments: RouletteSegment[];
  spin_animation_ms?: number;
  success_text?: string; // ★ 2026-10-14 당첨 시 안내 문구(공용 칸 · 당첨 분기 둘째 줄에만)
  // ★ 1206 §26-4 C 즉석 놀이 넷 = 같은 엔진(runInstantDraw) 위 겉모양 · 없음 = wheel(지금 룰렛)
  game?: 'wheel' | 'scratch' | 'gift' | 'capsule';
  // 당첨 방식 — 없음 = random(지금) · preset_only = 엑셀로 정한 사람만 · mixed = 정한 사람 + 나머지 확률
  win_mode?: 'random' | 'preset_only' | 'mixed';
  // 참여 자격 — 없음 = anyone(지금) · token_only = 문자 · 메일로 받은 사람만(지정 방식이면 고정)
  entry?: 'anyone' | 'token_only';
};

export type InstantCouponProps = {
  coupon_label: string;
  discount_description: string;
  expires_at?: string;
  conditions?: string;
  usage_instructions?: string;
  // ★ 2026-07-23 (임은지) '쿠폰 받기' 버튼 배경/글씨색 — 프론트 미러(옛 프론트에만 있던 필드 정합 · 렌더러는 이미 읽음)
  button_bg_color?: string;
  button_text_color?: string;
  success_text?: string; // ★ 2026-10-14 완료 문구(공용 칸) · 지정 시 usage_instructions 합성 문구 대신
};

export type LimitedQuantityProps = {
  title: string;
  description?: string;
  total_quantity: number;
  current_remaining?: number;
  signup_url?: string;
  success_text?: string; // ★ 2026-10-14 완료 문구(공용 칸 · signup_url 있으면 버튼이 링크라 편집기가 숨김)
};

// 카테고리 D. 외부 임베드 + 매장 안내

export type YoutubeEmbedProps = {
  video_url: string;
  auto_play?: boolean;
  thumbnail_url?: string;
};

export type InstagramEmbedProps = {
  post_url: string;
};

export type MapStore = {
  id: string;
  name: string;
  address: string;
  phone?: string;
  hours?: string;
};

export type MapStoreLocatorProps = {
  stores: MapStore[];
  default_zoom?: number;
};

export type ReviewItem = {
  rating: number;
  author: string;
  body: string;
  date?: string;
};

export type ReviewsProps = {
  title?: string;
  reviews: ReviewItem[];
  show_average_rating?: boolean;
  show_more_link?: string;
  /** ★ 2026-09-15 별점 색(미지정 = 강조색) · DM·이메일 렌더러·캔버스 소비 · 원장 DM_REVIEWS_PROPS·EMAIL_REVIEWS_PROPS */
  star_color?: string;
};

/** ★ 1206 §26-4 템플릿 블록 — block = TPL_BLOCK_FIELDS 키 · fields = 그 블록 칸 값(목록 칸 포함) · palette = 사진 팔레트 · age = 글자 단계 */
export type TplProps = { block: string; age?: 'base' | 'senior'; palette?: Record<string, string>; fields: Record<string, unknown>; };

// ────────────── Props 맵 (타입 레벨) ──────────────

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

// ────────────── 변수 바인딩 (개인화 fallback) ──────────────

export type VariableBinding = {
  variable: string;             // '%고객명%'
  fallback: string;             // '고객님'
  hide_section_if_empty?: boolean;
};

// ────────────── 통합 Section 타입 ──────────────

export type Section = {
  id: string;
  type: SectionType;
  order: number;
  visible: boolean;
  style_variant?: string;       // 'beauty-elegant' | 'fashion-editorial' | ... (색/톤 변형)
  treatment?: string;           // 섹션 구도 변형(아트디렉션). 미설정=classic(현행). 허용값=dm-art-direction.TREATMENTS
  props: SectionProps;
  ai_locked?: boolean;
  variable_fallbacks?: VariableBinding[];
  align?: 'left' | 'center' | 'right';  // 섹션 공통 정렬(전 섹션 일괄, 미설정=가운데)
  accent_color?: string;                // 섹션 버튼/액센트 색 override(미설정=브랜드 색)
  accent_color_2?: string;              // ★ 2026-07-14 배경면=그라데이션 두 번째 색(임은지). 미설정=자동 도출
  // ★ 2026-07-02(2) 섹션 공통 텍스트 크기(px, 10~80) — 제목급(hero/h1~h3)·본문급(body/small) 토큰 일괄 override. 미설정=기본
  title_size?: number;
  text_size?: number;
  // ★ 2026-07-13 디자인 3.0 — 섹션 배경면/연결부/겹침 (미설정 = 현행 렌더 그대로. 3면: SSR renderSection·캔버스 SectionRenderer·RightPanel)
  background?: 'soft' | 'tint' | 'dark' | 'gradient' | 'glass';
  divider_shape?: 'wave' | 'slant' | 'curve';
  pull_up?: boolean;
  // ★ 2026-09-04 (남지현 접수 cmtl3y8c207z2jnotlgv7nz4c) 이 블록만 포인트 장식(아트디렉션 모티프) 끄기.
  //   미설정 = 캠페인 design의 accentMotif를 따른다(현행 출력 무변화). 'none' = 이 블록에만 장식 0.
  //   소비 = email-section-renderer renderBlock. 계약 = email-property-contract.EMAIL_SECTION_MOTIF_OFF
  motif?: 'none';
  // ★ 2026-10-17 템플릿 캠페인(docs/2026-10-17-line-template-campaign-design.md §2-4 · §2-8) — 미설정 = 현행 출력 그대로.
  //   fit = 슬라이드 장에서 남은 높이를 이 섹션이 채운다(뷰어가 장 클래스를 계산 · 장 설정 깃발 금지 = 편집기 저장이 지운다).
  //   tpl_slot = 템플릿 장 키 `p{n}.{부분}`(배치 전환 = 이 키로 다시 묶기 · 서버 호출 0). 둘 다 섹션 최상위라 편집기 저장을 지난다.
  fit?: 'grow';
  tpl_slot?: string;
  // 개인화 조건부 표시 — 충족 안 하는 수신자에겐 이 섹션 제외(미설정=항상 표시). 이메일 발송 시 평가
  display_condition?: {
    field: string;
    op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains';
    value: string;
  };
};

// ────────────── 기본값 ──────────────

export const SECTION_DEFAULTS: { [K in SectionType]: SectionPropsMap[K] } = {
  // 옛 11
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
  product_carousel: {
    products: [],
    show_indicator: true,
  },
  gallery: {
    images: [],
    layout: 'grid_2x2',
    enable_zoom: true,
    enable_fullscreen: false,
  },
  slideshow: {
    slides: [],
    interval_ms: 4000,
    slide_ratio: '16:9',
    show_pause: true,
    show_indicator: true,
  },
  tab_cards: {
    tabs: [
      { label: '탭 1', content_type: 'text', content: '[직접 작성해주세요]' },
    ],
    default_tab_index: 0,
  },
  poll: {
    question: '[직접 작성해주세요]',
    options: [
      { id: '1', label: '옵션 1' },
      { id: '2', label: '옵션 2' },
    ],
    allow_multiple: false,
  },
  survey: {
    questions: [],
    show_progress: true,
  },
  email_capture: {
    headline: '[직접 작성해주세요]',
    consent_text: '개인정보 수집 및 마케팅 정보 수신 동의',
    consent_required: true,
  },
  click_rewards: {
    reward_type: 'like',
    target_count: 10,
    reward_description: '[직접 작성해주세요]',
    show_progress: true,
  },
  lucky_draw: {
    title: '[직접 작성해주세요]',
    form_fields: [
      { name: 'name', required: true },
      { name: 'phone', required: true },
    ],
    draw_at: '',
    consent_text: '개인정보 수집 및 마케팅 정보 수신 동의',
  },
  roulette: {
    segments: Array.from({ length: 8 }, (_, i) => ({
      id: String(i + 1),
      label: `옵션 ${i + 1}`,
      probability: 0.125,
    })),
    spin_animation_ms: 3000,
  },
  instant_coupon: {
    coupon_label: '[직접 작성해주세요]',
    discount_description: '[직접 작성해주세요]',
  },
  limited_quantity: {
    title: '[직접 작성해주세요]',
    total_quantity: 100,
  },
  youtube_embed: {
    video_url: '',
    auto_play: false,
  },
  instagram_embed: {
    post_url: '',
  },
  map_store_locator: {
    stores: [],
    default_zoom: 14,
  },
  reviews: {
    reviews: [],
    show_average_rating: true,
  },
  tpl: {
    block: 'hero_photo',
    fields: { title: '머리 글', cta_label: '자세히 보기' },
  },
};

// ────────────── 메타데이터 (에디터/AI용) ──────────────

export type SectionCategory =
  | 'header_footer'
  | 'hero_visual'
  | 'commerce'
  | 'interactive'
  | 'event'
  | 'embed'
  | 'info';

export type SectionMeta = {
  label: string;
  description: string;
  icon: string;                 // 이모지 (프론트 패널용 가볍게)
  maxCount: number;             // 한 DM 내 최대 허용 개수
  defaultStyleVariant: string;
  supportsStyleVariants: string[];
  aiAware: boolean;             // AI가 생성할 수 있는 섹션인지
  category?: SectionCategory;   // D216+ 신규 — 섹션 분류
  beta?: boolean;               // D216+ 신규 — 베타 표기
};

export const SECTION_META: Record<SectionType, SectionMeta> = {
  header: {
    label: '헤더',
    description: '브랜드 로고 + 고객센터번호 또는 배너/카운트다운/쿠폰 헤더',
    icon: '🏷️',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'beauty-elegant', 'fashion-editorial', 'luxury'],
    aiAware: true,
    category: 'header_footer',
  },
  hero: {
    label: '히어로 (메인 비주얼)',
    description: '풀 배너 이미지 + 메인 헤드라인 + 서브카피',
    icon: '🎯',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'beauty-elegant', 'beauty-bold', 'fashion-editorial', 'food-warm', 'luxury'],
    aiAware: true,
    category: 'hero_visual',
  },
  coupon: {
    label: '쿠폰',
    description: '할인율 + 쿠폰코드 + 유효기간',
    icon: '🎟️',
    maxCount: 3,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'beauty-elegant', 'fashion-editorial', 'food-warm'],
    aiAware: true,
    category: 'event',
  },
  countdown: {
    label: '카운트다운',
    description: '종료 시각 + 긴급성 문구',
    icon: '⏰',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'urgent', 'elegant'],
    aiAware: true,
    category: 'event',
  },
  text_card: {
    label: '텍스트 카드',
    description: '헤드라인 + 본문 + 강조 태그',
    icon: '📝',
    maxCount: 10,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'beauty-elegant', 'fashion-editorial', 'food-warm', 'luxury'],
    aiAware: true,
    category: 'info',
  },
  cta: {
    label: 'CTA 버튼',
    description: '버튼 1~2개 + 링크',
    icon: '👆',
    maxCount: 5,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'bold', 'elegant'],
    aiAware: true,
    category: 'commerce',
  },
  video: {
    label: '영상',
    description: '썸네일 + 재생 버튼 + 랜딩',
    icon: '🎬',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'editorial'],
    aiAware: false,
    category: 'hero_visual',
  },
  store_info: {
    label: '매장/고객센터',
    description: '전화 + 홈페이지 + 매장찾기',
    icon: '📞',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'elegant'],
    aiAware: false,
    category: 'info',
  },
  sns: {
    label: 'SNS',
    description: '인스타/유튜브/카카오',
    icon: '📱',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'minimal'],
    aiAware: false,
    category: 'info',
  },
  promo_code: {
    label: '프로모션 코드',
    description: '프로모션 코드 + 사용안내',
    icon: '🎁',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'bold'],
    aiAware: true,
    category: 'event',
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
  // 카테고리 A. 시각 카드형
  product_carousel: {
    label: '상품 슬라이드',
    description: '상품 다수 (사진 + 가격 + 할인) 2열 중앙 그리드',
    icon: '🛍️',
    maxCount: 3,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'beauty-elegant', 'fashion-editorial'],
    aiAware: true,
    category: 'commerce',
  },
  gallery: {
    label: '갤러리',
    description: '다중 사진 그리드 (2×2 / 3×3 / 1×N) + 풀스크린',
    icon: '🖼️',
    maxCount: 5,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'minimal', 'editorial'],
    aiAware: true,
    category: 'hero_visual',
  },
  slideshow: {
    label: '자동 슬라이드쇼',
    description: '3~5초 자동 전환 + 일시정지',
    icon: '🎞️',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: true,
    category: 'hero_visual',
  },
  tab_cards: {
    label: '탭 카드',
    description: '카테고리별 탭 분기 콘텐츠',
    icon: '📑',
    maxCount: 3,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: false,
    category: 'commerce',
  },
  // 카테고리 B. 인터랙션 수집형
  poll: {
    label: '실시간 투표',
    description: '질문 + 옵션 2~5 + 실시간 결과 %',
    icon: '📊',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: true,
    category: 'interactive',
    beta: true,
  },
  survey: {
    label: '설문',
    description: '다중 질문 + 진행률 + 완료 보상',
    icon: '📝',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: true,
    category: 'interactive',
    beta: true,
  },
  email_capture: {
    label: '이메일 수집',
    description: '이메일 입력 + 동의 체크 + 즉시 쿠폰 발급',
    icon: '✉️',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: true,
    category: 'interactive',
  },
  click_rewards: {
    label: '참여 보상',
    description: '좋아요 / 공유 / 스크롤 적립 + 진행률',
    icon: '⭐',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: false,
    category: 'interactive',
    beta: true,
  },
  // 카테고리 C. 참여형 이벤트
  lucky_draw: {
    label: '추첨 이벤트',
    description: '응모 + 자동 추첨 + 결과 발표',
    icon: '🎁',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: true,
    category: 'event',
    beta: true,
  },
  roulette: {
    label: '룰렛 이벤트',
    description: '8 영역 회전 휠 + 자동 당첨',
    icon: '🎡',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: false,
    category: 'event',
    beta: true,
  },
  instant_coupon: {
    label: '즉시 쿠폰 발급',
    description: '만료 카운트다운 + 사용 안내',
    icon: '🎟️',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: true,
    category: 'event',
  },
  limited_quantity: {
    label: '선착순 한정',
    description: '실시간 잔여 수량 + 완료 알림',
    icon: '⏳',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default', 'urgent'],
    aiAware: true,
    category: 'event',
  },
  // 카테고리 D. 외부 임베드 + 매장 안내
  youtube_embed: {
    label: 'YouTube 임베드',
    description: 'YouTube URL 공식 임베드',
    icon: '▶️',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: false,
    category: 'embed',
  },
  instagram_embed: {
    label: 'Instagram 임베드',
    description: 'Instagram post 공식 임베드',
    icon: '📷',
    maxCount: 2,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: false,
    category: 'embed',
  },
  map_store_locator: {
    label: '매장 찾기 지도',
    description: '지도 + 매장 다수 + 가까운 매장 자동 정렬',
    icon: '🗺️',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: false,
    category: 'info',
  },
  reviews: {
    label: '리뷰',
    description: '별점 + 본문 + 평균 별점 + 더 보기',
    icon: '⭐',
    maxCount: 1,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: true,
    category: 'info',
  },
  tpl: {
    label: '템플릿 블록',
    description: '템플릿으로 만든 DM 의 디자인 블록(칸 표로 고침)',
    icon: '🧩',
    maxCount: 16,
    defaultStyleVariant: 'default',
    supportsStyleVariants: ['default'],
    aiAware: false,
    category: 'hero_visual',
  },
};

// ────────────── 헬퍼 ──────────────

/** 섹션 타입의 기본 props를 깊은 복사로 반환 */
export function getDefaultProps<T extends SectionType>(type: T): SectionPropsMap[T] {
  return JSON.parse(JSON.stringify(SECTION_DEFAULTS[type])) as SectionPropsMap[T];
}

/** 새 Section 객체 생성 (id는 호출부에서 uuid 등으로 지정) */
export function createSection<T extends SectionType>(
  type: T,
  id: string,
  order: number,
  overrides?: Partial<SectionPropsMap[T]>,
): Section {
  const meta = SECTION_META[type];
  const defaults = getDefaultProps(type);
  return {
    id,
    type,
    order,
    visible: true,
    style_variant: meta.defaultStyleVariant,
    props: { ...defaults, ...(overrides || {}) } as SectionProps,
    variable_fallbacks: [],
  };
}

/** 섹션 배열 순서 재정렬 (0부터) */
export function normalizeOrder(sections: Section[]): Section[] {
  return sections
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((s, i) => ({ ...s, order: i }));
}

/** 섹션 타입이 유효한지 검증 */
export function isValidSectionType(type: string): type is SectionType {
  return SECTION_TYPES.includes(type as SectionType);
}

/** 섹션 최대 개수 초과 여부 체크 */
/**
 * ★ 2026-10-25 원장 #69 — DM 한 장(모든 쪽)에 하나만 둘 수 있는 블록. 추첨 = DM 당 한 번(dm_draw_runs 가 DM 하나에 한 행 · 후보 = 첫 추첨 블록)이라
 *   둘째 추첨 블록은 영영 추첨되지 않았다. 편집기 · 서버 저장 · 발행 검사가 이 판정 하나를 쓴다(DDL 0).
 */
export const DM_WIDE_ONE_TYPES: readonly SectionType[] = ['lucky_draw'];
export function dmWideOneOverflow(sections: Array<{ type?: string } | null | undefined>): { type: SectionType; label: string } | null {
  for (const t of DM_WIDE_ONE_TYPES) {
    if (sections.filter((s) => s?.type === t).length > 1) return { type: t, label: SECTION_META[t].label };
  }
  return null;
}
/** 저장 모양(pages · sections)에서 모든 쪽의 블록을 펼친다(순수 · dm-builder extractFlatSectionsFromDm 와 같은 규칙) */
export function flatSectionsOfBody(body: { pages?: any; sections?: any }): any[] {
  let pages = body?.pages;
  if (typeof pages === 'string') { try { pages = JSON.parse(pages); } catch { pages = null; } }
  if (Array.isArray(pages) && pages.length > 0 && pages[0] && Array.isArray(pages[0].sections)) return pages.flatMap((p: any) => (Array.isArray(p?.sections) ? p.sections : []));
  let sections = body?.sections;
  if (typeof sections === 'string') { try { sections = JSON.parse(sections); } catch { sections = null; } }
  return Array.isArray(sections) ? sections : [];
}
export function dmWideOneError(o: { label: string }): string {
  return `${o.label}은(는) 한 DM 에 하나만 둘 수 있어요(추첨은 DM 마다 한 번 해요). 하나만 남겨 주세요.`;
}

export function isMaxCountExceeded(sections: Section[], type: SectionType): boolean {
  const max = SECTION_META[type].maxCount;
  const count = sections.filter((s) => s.type === type).length;
  return count >= max;
}
