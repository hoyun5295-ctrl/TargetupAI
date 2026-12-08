/**
 * dm-template-examples.ts — 템플릿 미리보기 예시 채움 CT(★ 1208 C180 §3 · 설계서 docs/2026-12-08-c180-dm-email-first-screen-design.md)
 *
 * - 소유 = templateExampleOf(tpl) 하나 → 갤러리 카드 · 템플릿 창 큰 미리보기가 보여 줄 가상 예시 브랜드의 글 · 사진.
 * - 읽는 곳 = templatePreviewHtml(미리보기) · templateGalleryOf(카드의 예시 표) 둘뿐 · 만들기 경로(buildTemplateDm · buildTemplateEmail)는 읽지 않는다.
 * - 예시 브랜드 넷 = 가상(오후담 · 결온 · 소요웨어 · 담다마켓) · 사업자 칸은 지어내지 않는다(꼬리 = ○○ 그대로) ·
 *   주소 = example.invalid 만 · 「080-」 · 「수신거부」 0 · 사진 = 프론트 공개 파일 /templates/examples/(글자 없는 컷).
 */
import type { DmTemplate } from './dm-template-registry';

const P = '/templates/examples';
const URL = 'https://example.invalid';

type Prize = { name: string; count: number; probability: number; image: string };
type Product = { name: string; price: number; sale_price: number | null; image: string; url: string; group: string };
export type TemplateExample = {
  brand: string;
  /** 메일 제목(갤러리 카드 · 메일 창 머리) */
  subject: string;
  product: { name: string; photo: string };
  cuts: string[];
  human: Record<string, string>;
  /** `${block}.${id}` → 글(TPL_BLOCK_FIELDS 의 글 칸) */
  copy: Record<string, string>;
  products: Product[];
  prizes: Prize[];
  /** 메일 판 C 의 알릴 이벤트 DM(제목 · 기간 · 정지 그림) */
  eventDm: { title: string; period: string; still: string };
};

/** 날짜 칸(카운트다운 끝 · 추첨 시각) = 지금부터 며칠 뒤 KST 「YYYY-MM-DDTHH:00」(마법사 date 칸과 같은 꼴) */
const daysLater = (n: number): string => new Date(Date.now() + 9 * 3600_000 + n * 86400_000).toISOString().slice(0, 13) + ':00';

type Brand = Pick<TemplateExample, 'brand' | 'subject' | 'product' | 'cuts' | 'human' | 'copy' | 'prizes'>;

const BRAND: Record<'food' | 'beauty' | 'fashion' | 'commerce', Brand> = {
  food: {
    brand: '오후담',
    subject: '오후담 겨울 한정 메이플 크림 라떼가 나왔어요',
    product: { name: '메이플 크림 라떼', photo: `${P}/ohudam.jpg` },
    cuts: [`${P}/ohudam-1.jpg`, `${P}/ohudam-2.jpg`, `${P}/ohudam-3.jpg`],
    human: { price: '6500', sale_price: '5500', benefit: '첫 잔 1,000원 할인', period: '출시 기념 2주간' },
    copy: {
      'hero_photo.eyebrow': '오후담 겨울 시즌', 'hero_photo.title': '메이플 크림 라떼', 'hero_photo.subtitle': '직접 졸인 메이플 시럽에 부드러운 크림을 올린 겨울 한정 라떼예요', 'hero_photo.cta_label': '메뉴 보러 가기',
      'features.title': '한 잔에 담은 세 가지',
      'features.f1_title': '메이플 시럽', 'features.f1_line': '매장에서 직접 졸여 단맛을 은은하게 냈어요',
      'features.f2_title': '부드러운 크림', 'features.f2_line': '매일 아침 휘핑해 올려요',
      'features.f3_title': '따뜻한 한 잔', 'features.f3_line': '추운 오후에 어울리는 온도로 내려 드려요',
      'steps.title': '이렇게 즐겨 보세요',
      'steps.s1_title': '크림 먼저', 'steps.s1_line': '위에 올린 크림을 한 입 맛보세요',
      'steps.s2_title': '살짝 저어서', 'steps.s2_line': '시럽과 라떼를 고루 섞어요',
      'steps.s3_title': '디저트와 함께', 'steps.s3_line': '케이크 한 조각과 잘 어울려요',
      'gallery.title': '겨울 메뉴 한눈에', 'gallery.subtitle': '라떼와 함께 즐기기 좋은 디저트도 준비했어요',
      'cta.cta_label': '메뉴 보러 가기',
    },
    prizes: [
      { name: '메이플 크림 라떼', count: 30, probability: 10, image: `${P}/ohudam.jpg` },
      { name: '겨울 홀 케이크', count: 5, probability: 2, image: `${P}/ohudam-2.jpg` },
      { name: '음료 1,000원 할인 쿠폰', count: 300, probability: 40, image: '' },
    ],
  },
  beauty: {
    brand: '결온',
    subject: '결온 앰버 세럼, 건조한 겨울을 위한 한 방울',
    product: { name: '앰버 세럼', photo: `${P}/kyeolon.jpg` },
    cuts: [`${P}/kyeolon-1.jpg`, `${P}/kyeolon-2.jpg`, `${P}/kyeolon-3.jpg`],
    human: { price: '32000', sale_price: '25600', benefit: '첫 구매 20% 할인', period: '이번 달 말까지' },
    copy: {
      'hero_photo.eyebrow': '결온 데일리 세럼', 'hero_photo.title': '앰버 세럼', 'hero_photo.subtitle': '세안 뒤 두세 방울로 촉촉하게 마무리하는 가벼운 세럼이에요', 'hero_photo.cta_label': '자세히 보기',
      'features.title': '결온 앰버 세럼',
      'features.f1_title': '가벼운 제형', 'features.f1_line': '바르는 순간 산뜻하게 스며들어요',
      'features.f2_title': '호박색 유리병', 'features.f2_line': '빛을 가려 주는 앰버 병에 담았어요',
      'features.f3_title': '스포이트 용기', 'features.f3_line': '쓰는 만큼만 덜어 깔끔하게 써요',
      'steps.title': '이렇게 발라 보세요',
      'steps.s1_title': '세안 뒤', 'steps.s1_line': '물기를 가볍게 닦아 내요',
      'steps.s2_title': '두세 방울', 'steps.s2_line': '손바닥에 덜어 얼굴 전체에 펴 발라요',
      'steps.s3_title': '감싸 주기', 'steps.s3_line': '손바닥으로 가볍게 눌러 마무리해요',
      'gallery.title': '결온의 겨울', 'gallery.subtitle': '포근한 계절에 어울리는 앰버 세럼',
      'cta.cta_label': '지금 보러 가기',
    },
    prizes: [
      { name: '앰버 세럼 30ml', count: 20, probability: 5, image: `${P}/kyeolon.jpg` },
      { name: '앰버 세럼 미니', count: 100, probability: 15, image: `${P}/kyeolon-1.jpg` },
      { name: '5,000원 할인 쿠폰', count: 500, probability: 40, image: '' },
    ],
  },
  fashion: {
    brand: '소요웨어',
    subject: '소요웨어 윈터 컬렉션, 첫 추위엔 울 니트',
    product: { name: '케이블 울 니트', photo: `${P}/soyo.jpg` },
    cuts: [`${P}/soyo-1.jpg`, `${P}/soyo-2.jpg`, `${P}/soyo-3.jpg`],
    human: { price: '89000', sale_price: '71200', benefit: '신상품 20% 할인', period: '일요일까지' },
    copy: {
      'hero_photo.eyebrow': '소요웨어 윈터 컬렉션', 'hero_photo.title': '첫 추위엔 울 니트', 'hero_photo.subtitle': '도톰한 케이블 짜임으로 포근하게 입는 겨울 니트예요', 'hero_photo.cta_label': '컬렉션 보기',
      'features.title': '오래 입는 니트',
      'features.f1_title': '울 혼방 원사', 'features.f1_line': '부드럽고 따뜻한 원사로 짰어요',
      'features.f2_title': '케이블 짜임', 'features.f2_line': '한 장만 입어도 멋스러운 입체 짜임이에요',
      'features.f3_title': '넉넉한 품', 'features.f3_line': '셔츠 위에 겹쳐 입기 좋은 여유 있는 핏이에요',
      'steps.title': '이렇게 입어 보세요',
      'steps.s1_title': '셔츠 위에', 'steps.s1_line': '깃만 살짝 꺼내 입어요',
      'steps.s2_title': '머플러 하나', 'steps.s2_line': '체크 머플러로 색을 더해요',
      'steps.s3_title': '코트 안에', 'steps.s3_line': '두툼한 코트 안에도 잘 맞아요',
      'gallery.title': '소요웨어 겨울 룩', 'gallery.subtitle': '니트와 머플러로 완성한 따뜻한 차림',
      'cta.cta_label': '지금 보러 가기',
    },
    prizes: [
      { name: '케이블 울 니트', count: 10, probability: 3, image: `${P}/soyo.jpg` },
      { name: '체크 울 머플러', count: 30, probability: 10, image: `${P}/soyo-2.jpg` },
      { name: '10% 할인 쿠폰', count: 500, probability: 40, image: '' },
    ],
  },
  commerce: {
    brand: '담다마켓',
    subject: '담다마켓 겨울 선물 모음, 이번 주만 할인해요',
    product: { name: '겨울 선물 세트', photo: `${P}/ohudam-2.jpg` },
    cuts: [`${P}/kyeolon.jpg`, `${P}/soyo.jpg`, `${P}/kyeolon-3.jpg`],
    human: { price: '59000', sale_price: '47200', benefit: '세트 20% 할인', period: '이번 주말까지' },
    copy: {
      'hero_photo.eyebrow': '담다마켓 이번 주 추천', 'hero_photo.title': '겨울 선물 세트', 'hero_photo.subtitle': '세럼 · 니트 · 잔을 골라 담는 연말 선물 세트예요', 'hero_photo.cta_label': '세트 보러 가기',
      'features.title': '세트 하나에 담은 셋',
      'features.f1_title': '앰버 세럼', 'features.f1_line': '건조한 계절에 쓰기 좋은 데일리 세럼',
      'features.f2_title': '울 니트', 'features.f2_line': '포근한 케이블 짜임 니트',
      'features.f3_title': '크리스털 잔', 'features.f3_line': '연말 모임에 어울리는 잔 두 개',
      'steps.title': '고르는 순서',
      'steps.s1_title': '받을 사람', 'steps.s1_line': '누구에게 줄지 먼저 정해요',
      'steps.s2_title': '구성 고르기', 'steps.s2_line': '세 가지 중 둘을 골라 담아요',
      'steps.s3_title': '포장 선택', 'steps.s3_line': '선물 포장은 무료로 해 드려요',
      'gallery.title': '선물 구성 보기', 'gallery.subtitle': '하나씩 골라 담을 수 있어요',
      'products.title': '겨울 선물 모음', 'products.subtitle': '이번 주 많이 찾은 상품만 모았어요',
      'cta.cta_label': '전체 상품 보기',
    },
    prizes: [],
  },
};

/** 담다마켓 상품 여섯(B 갈래 · 업종 무관) */
const MARKET_PRODUCTS: Product[] = [
  { name: '앰버 세럼 30ml', price: 32000, sale_price: 25600, image: `${P}/kyeolon.jpg`, url: URL, group: '추천' },
  { name: '케이블 울 니트', price: 89000, sale_price: 71200, image: `${P}/soyo.jpg`, url: URL, group: '추천' },
  { name: '체크 울 머플러', price: 45000, sale_price: 36000, image: `${P}/soyo-2.jpg`, url: URL, group: '추천' },
  { name: '메이플 라떼 드립백', price: 18000, sale_price: 14400, image: `${P}/ohudam.jpg`, url: URL, group: '신상품' },
  { name: '겨울 홀 케이크', price: 38000, sale_price: 32300, image: `${P}/ohudam-2.jpg`, url: URL, group: '신상품' },
  { name: '크리스털 잔 2개', price: 42000, sale_price: 33600, image: `${P}/kyeolon-3.jpg`, url: URL, group: '신상품' },
];

/** 키별 작은 덮어쓰기(머리 글 · 그 키에만 있는 블록 글) — 같은 브랜드라도 카드마다 다른 판으로 보이게 */
const KEY_COPY: Record<string, Record<string, string>> = {
  'tpl:a-food-signature': { 'hero_photo.eyebrow': '오후담 시그니처' },
  'tpl:a-food-set': { 'hero_photo.eyebrow': '오후담 겨울 세트', 'hero_photo.title': '라떼와 케이크 세트', 'gallery.title': '세트 구성' },
  'tpl:a-food-launch': { 'hero_photo.eyebrow': '신메뉴 출시', 'hero_photo.title': '메이플 크림 라떼 출시' },
  'tpl:a-food-visit': { 'hero_photo.eyebrow': '오후담 ○○점', 'hero_photo.title': '따뜻한 오후, 오후담에서', 'features.title': '매장에서 더 맛있는 이유' },
  'tpl:a-beauty-ingredient': { 'hero_photo.eyebrow': '결온 성분 이야기', 'features.title': '세럼에 담은 것' },
  'tpl:a-beauty-steps': { 'hero_photo.eyebrow': '결온 사용법', 'hero_photo.title': '세 단계 저녁 루틴' },
  'tpl:a-beauty-texture': { 'hero_photo.eyebrow': '결온 텍스처', 'hero_photo.title': '한 방울의 질감', 'gallery.title': '질감 가까이 보기' },
  'tpl:a-beauty-giftset': { 'hero_photo.eyebrow': '결온 선물 세트', 'hero_photo.title': '앰버 세럼 선물 세트', 'gallery.title': '세트 구성' },
  'tpl:a-fashion-material': { 'hero_photo.eyebrow': '소재 이야기', 'hero_photo.title': '울 혼방 케이블 니트', 'gallery.title': '가까이 본 짜임' },
  'tpl:a-fashion-pair': { 'hero_photo.eyebrow': '같이 입기', 'hero_photo.title': '니트와 머플러', 'gallery.title': '함께 입으면 좋은 것' },
  'tpl:a-fashion-colors': { 'hero_photo.eyebrow': '색상 고르기', 'hero_photo.title': '울 니트 세 가지 무드', 'gallery.title': '컷마다 한 무드' },
  'tpl:a-commerce-three': { 'hero_photo.eyebrow': '담다마켓 기획' },
  'tpl:a-commerce-compare': { 'hero_photo.eyebrow': '담다마켓 비교', 'hero_photo.title': '어떤 세트가 맞을까요' },
  'tpl:a-commerce-limited': { 'hero_photo.eyebrow': '선착순 한정', 'hero_photo.title': '겨울 선물 세트 300개 한정' },
  'tpl:b-grid': { 'products.title': '겨울 선물 모음' },
  'tpl:b-big-first': { 'products.title': '이번 주 대표 상품' },
  'tpl:b-rank': { 'products.title': '이번 주 인기 순위' },
  'tpl:b-rows': { 'products.title': '받는 사람별 선물 고르기' },
  'tpl:b-timesale': { 'products.title': '주말 타임 세일' },
  'tpl:b-lookbook': { 'products.title': '겨울 룩북', 'products.subtitle': '니트와 머플러로 완성한 차림' },
};

/** C 키 하나 = 한 줄(예시 브랜드 · 이벤트 제목 · 그 놀이의 참여 방법 · 놀이 그림) — 제목과 참여 방법이 늘 같은 키에서 나온다 */
const C_EVENT: Record<string, { kind: 'food' | 'beauty' | 'fashion'; title: string; subtitle: string; game: string }> = {
  'tpl:c-wheel': { kind: 'food', title: '오후담 겨울 룰렛', subtitle: '돌림판을 돌리고 겨울 라떼 한 잔을 받아 가세요', game: 'wheel' },
  'tpl:c-draw': { kind: 'food', title: '오후담 겨울 응모 추첨', subtitle: '응모해 두면 추첨일에 당첨 결과를 알려 드려요', game: 'draw' },
  'tpl:c-scratch': { kind: 'beauty', title: '결온 긁기 이벤트', subtitle: '손가락으로 긁고 바로 결과를 확인해 보세요', game: 'scratch' },
  'tpl:c-gift': { kind: 'fashion', title: '소요웨어 선물상자 이벤트', subtitle: '상자 셋 중 하나를 골라 열어 보세요', game: 'gift' },
  'tpl:c-capsule': { kind: 'fashion', title: '소요웨어 캡슐 뽑기', subtitle: '손잡이를 돌려 캡슐 하나를 열어 보세요', game: 'capsule' },
};
const C_PERIOD = '이벤트 기간 2주';

/** 템플릿 하나 → 그 미리보기의 예시 브랜드 · 글 · 사진(순수 · DB · AI 0) */
export function templateExampleOf(tpl: DmTemplate): TemplateExample {
  const ev = C_EVENT[tpl.key] || C_EVENT['tpl:c-wheel'];
  const kind = tpl.branch === 'C' ? ev.kind : tpl.branch === 'B' ? 'commerce' : (tpl.industry || 'commerce');
  const b = BRAND[kind];
  const eventTitle = ev.title;
  const copy: Record<string, string> = {
    ...b.copy,
    'hero_poster.cta_label': b.copy['hero_photo.cta_label'],
    'event_head.title': eventTitle, 'event_head.subtitle': ev.subtitle,
    'event_notice.title': eventTitle, 'event_notice.subtitle': ev.subtitle, 'event_notice.cta_label': '지금 참여하기',
    ...(KEY_COPY[tpl.key] || {}),
  };
  const isC = tpl.branch === 'C';
  return {
    brand: b.brand,
    subject: isC ? `${eventTitle}에 참여해 보세요` : tpl.branch === 'B' ? `${b.brand} ${copy['products.title']}, 이번 주만 할인해요` : b.subject,
    product: b.product,
    cuts: b.cuts,
    human: {
      ...b.human, ...(isC ? { period: C_PERIOD } : {}),
      cta_url: URL, title_hint: copy['products.title'] || '',
      store_address: '○○시 ○○구 ○○로 00 · 1층', total_quantity: '300', ends_at: daysLater(3), draw_at: daysLater(7),
    },
    copy,
    products: MARKET_PRODUCTS,
    prizes: b.prizes,
    eventDm: { title: eventTitle, period: C_PERIOD, still: `/templates/event-${ev.game}.png` },
  };
}
