/**
 * dm-template-examples.ts — 템플릿 미리보기 예시 채움 CT(★ 1208 C180 §3 · ★ 1230 C220 한줄 브랜드로 바꿈 · 설계서 docs/2026-12-29-c220-template-looks-design.md §8)
 *
 * - 소유 = templateExampleOf(tpl) 하나 → 갤러리 카드 · 템플릿 창 큰 미리보기가 보여 줄 예시 브랜드의 글 · 사진.
 * - 읽는 곳 = templatePreviewHtml(미리보기) · templateGalleryOf(카드의 예시 표) 둘뿐 · 만들기 경로(buildTemplateDm · buildTemplateEmail)는 읽지 않는다.
 * - 예시 브랜드 = 한줄뷰티 · 한줄웨어 · 한줄카페 · 한줄의원 · 한줄마켓 · 사업자 칸은 지어내지 않는다(꼬리 = ○○ 그대로) ·
 *   주소 = example.invalid 만 · 「080-」 · 「수신거부」 0 · 사진 = 프론트 공개 파일 /templates/looks/(상품 표식 밖 글자 없음).
 */
import type { DmTemplate } from './dm-template-registry';
import type { LookImages, LookItem } from './dm-template-make';
import type { TplLook } from './dm-template-looks';

const P = '/templates/looks';
const URL = 'https://example.invalid';
const pic = (n: string) => `${P}/${n}.webp`;

type Prize = { name: string; count: number; probability: number; image: string };
type Product = { name: string; price: number; sale_price: number | null; image: string; url: string; group: string };
export type TemplateExample = {
  brand: string;
  /** 메일 제목(갤러리 카드 · 메일 창 머리) */
  subject: string;
  product: { name: string; photo: string };
  cuts: string[];
  human: Record<string, string>;
  /** `${block}.${id}` → 글(칸 표의 글 칸) */
  copy: Record<string, string>;
  products: Product[];
  prizes: Prize[];
  /** 메일 판 C 의 알릴 이벤트 DM(제목 · 기간 · 정지 그림) */
  eventDm: { title: string; period: string; still: string };
  /** ★ C220 첫 장면 그림 · 희망 날짜와 시간 */
  look?: LookImages;
  /** 남긴 행사 셋의 제목 위 큰 그림 */
  eventImage?: string;
  slots?: { dates: string[]; times: string[] };
};

/** 날짜 칸(카운트다운 끝 · 추첨 시각) = 지금부터 며칠 뒤 KST 「YYYY-MM-DDTHH:00」(마법사 date 칸과 같은 꼴) */
const daysLater = (n: number): string => new Date(Date.now() + 9 * 3600_000 + n * 86400_000).toISOString().slice(0, 13) + ':00';
/** 오늘 밤 12시(시계 장면 예시) */
const tonight = (): string => `${new Date(Date.now() + 9 * 3600_000 + 86400_000).toISOString().slice(0, 10)}T00:00`;
/** 다음 평일 n 일(희망 날짜 기본값 · 마법사도 같은 함수) */
export function nextWeekdays(n: number, now = Date.now()): string[] {
  const out: string[] = [];
  for (let i = 1; out.length < n && i < 30; i++) { const d = new Date(now + 9 * 3600_000 + i * 86400_000); if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10)); }
  return out;
}
export const DEFAULT_SLOT_TIMES = ['10:00', '11:30', '14:00', '16:30'];

type Brand = Pick<TemplateExample, 'brand' | 'subject' | 'product' | 'cuts' | 'human' | 'copy' | 'prizes'>;

const BRAND: Record<'food' | 'beauty' | 'fashion' | 'commerce', Brand> = {
  food: {
    brand: '한줄카페',
    subject: '한줄카페 딸기 라떼, 오늘 들어온 딸기로 만들었어요',
    product: { name: '딸기 라떼', photo: pic('video') },
    cuts: [pic('p-latte'), pic('p-cake'), pic('p-ade')],
    human: { price: '6500', sale_price: '5500', benefit: '이번 주 1,000원 할인', period: '일요일까지' },
    copy: {
      'hero_photo.eyebrow': '한줄카페 겨울 딸기', 'hero_photo.title': '딸기가 오늘 왔어요', 'hero_photo.subtitle': '아침에 들어온 딸기로 그날 만들고 그날 다 씁니다', 'hero_photo.cta_label': '가까운 매장 보기',
      'features.title': '한 잔에 담은 것',
      'features.f1_title': '아침에 온 딸기', 'features.f1_line': '손질해서 바로 갈아 넣어요',
      'features.f2_title': '함께 먹는 케이크', 'features.f2_line': '생크림 케이크 한 조각과 잘 어울려요',
      'features.f3_title': '시원한 에이드', 'features.f3_line': '우유가 부담스러운 날에는 오렌지 에이드를 권해요',
      'steps.title': '이렇게 드셔 보세요',
      'steps.s1_title': '젓지 말고 한 모금', 'steps.s1_line': '위에 뜬 우유부터 맛보세요',
      'steps.s2_title': '아래까지 저어서', 'steps.s2_line': '딸기를 끌어 올려 섞어요',
      'steps.s3_title': '케이크와 함께', 'steps.s3_line': '한 조각 곁들이면 더 좋아요',
      'gallery.title': '겨울 메뉴 한눈에', 'gallery.subtitle': '딸기 라떼와 함께 즐기기 좋은 메뉴예요',
      'cta.cta_label': '메뉴 보러 가기',
    },
    prizes: [
      { name: '딸기 라떼 한 잔', count: 30, probability: 10, image: pic('p-latte') },
      { name: '딸기 생크림 케이크', count: 5, probability: 2, image: pic('p-cake') },
      { name: '음료 1,000원 할인 쿠폰', count: 300, probability: 40, image: '' },
    ],
  },
  beauty: {
    brand: '한줄뷰티',
    subject: '한줄뷰티 결 세럼, 아침 첫 줄은 한 방울로',
    product: { name: '결 세럼 30ml', photo: pic('float') },
    cuts: [pic('p-serum'), pic('p-cream'), pic('p-lotion')],
    human: { price: '48000', sale_price: '38400', benefit: '첫 주문 20% 할인', period: '이번 달 말까지' },
    copy: {
      'hero_photo.eyebrow': '한줄뷰티 새로 나온 세럼', 'hero_photo.title': '아침 첫 줄은\n한 방울로', 'hero_photo.subtitle': '세수하고 물기가 남았을 때 쓰는 가벼운 세럼이에요', 'hero_photo.cta_label': '결 세럼 보러 가기',
      'features.title': '한 병에 담은 세 가지',
      'features.f1_title': '스포이드로 두 번', 'features.f1_line': '얼굴 전체에 펴 바르기 넉넉한 양이에요',
      'features.f2_title': '크림 앞에 한 겹', 'features.f2_line': '세럼을 먼저, 크림을 나중에 발라요',
      'features.f3_title': '로션과 함께', 'features.f3_line': '가벼운 날에는 로션 하나만 더해도 충분해요',
      'steps.title': '이렇게 발라 보세요',
      'steps.s1_title': '세수한 뒤', 'steps.s1_line': '물기를 가볍게 닦아 내요',
      'steps.s2_title': '두 방울', 'steps.s2_line': '손바닥에 덜어 볼부터 펴 발라요',
      'steps.s3_title': '지그시 눌러서', 'steps.s3_line': '손바닥으로 감싸 마무리해요',
      'gallery.title': '한줄뷰티의 겨울', 'gallery.subtitle': '세럼과 함께 쓰는 크림과 로션',
      'cta.cta_label': '지금 보러 가기',
    },
    prizes: [
      { name: '결 세럼 30ml', count: 20, probability: 5, image: pic('p-serum') },
      { name: '코랄 립스틱', count: 100, probability: 15, image: pic('p-lip') },
      { name: '5,000원 할인 쿠폰', count: 500, probability: 40, image: '' },
    ],
  },
  fashion: {
    brand: '한줄웨어',
    subject: '한줄웨어 케이블 니트, 뛰어도 따뜻한 파랑',
    product: { name: '케이블 니트', photo: pic('film-1') },
    cuts: [pic('p-jump'), pic('knit-1'), pic('p-sneaker')],
    human: { price: '89000', sale_price: '71200', benefit: '신상품 20% 할인', period: '일요일까지' },
    copy: {
      'hero_photo.eyebrow': '한줄웨어 겨울 룩북', 'hero_photo.title': '뛰어도 따뜻한 파랑', 'hero_photo.subtitle': '도톰한 케이블 짜임으로 포근하게 입는 니트예요', 'hero_photo.cta_label': '니트 보러 가기',
      'features.title': '오래 입는 니트',
      'features.f1_title': '움직이기 편한 품', 'features.f1_line': '팔을 크게 뻗어도 당기지 않아요',
      'features.f2_title': '도톰한 케이블 짜임', 'features.f2_line': '한 장만 입어도 멋스러운 입체 짜임이에요',
      'features.f3_title': '흰 스니커즈와 함께', 'features.f3_line': '면바지와 스니커즈면 차림이 끝나요',
      'steps.title': '이렇게 입어 보세요',
      'steps.s1_title': '셔츠 위에', 'steps.s1_line': '깃만 살짝 꺼내 입어요',
      'steps.s2_title': '코트 안에', 'steps.s2_line': '두툼한 코트 안에도 잘 맞아요',
      'steps.s3_title': '운동화와 함께', 'steps.s3_line': '가볍게 걷는 날 신기 좋아요',
      'gallery.title': '한줄웨어 겨울 차림', 'gallery.subtitle': '니트와 스니커즈로 완성한 따뜻한 차림',
      'cta.cta_label': '지금 보러 가기',
    },
    prizes: [
      { name: '케이블 니트', count: 10, probability: 3, image: pic('knit-1') },
      { name: '한 줄 스니커즈', count: 30, probability: 10, image: pic('p-sneaker') },
      { name: '30% 할인 쿠폰', count: 500, probability: 40, image: '' },
    ],
  },
  commerce: {
    brand: '한줄마켓',
    subject: '한줄마켓 겨울 선물 모음, 이번 주만 할인해요',
    product: { name: '겨울 선물 세트', photo: pic('clock') },
    cuts: [pic('p-serum'), pic('knit-2'), pic('p-cake')],
    human: { price: '59000', sale_price: '47200', benefit: '세트 20% 할인', period: '이번 주말까지' },
    copy: {
      'hero_photo.eyebrow': '한줄마켓 이번 주 추천', 'hero_photo.title': '겨울 선물 세트', 'hero_photo.subtitle': '세럼, 니트, 케이크를 골라 담는 연말 선물 세트예요', 'hero_photo.cta_label': '세트 보러 가기',
      'features.title': '세트 하나에 담은 셋',
      'features.f1_title': '결 세럼', 'features.f1_line': '아침저녁으로 쓰기 좋은 가벼운 세럼',
      'features.f2_title': '케이블 니트', 'features.f2_line': '포근한 케이블 짜임 니트',
      'features.f3_title': '딸기 케이크', 'features.f3_line': '모임에 어울리는 생크림 케이크',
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

const goods = (name: string, price: number, sale: number | null, image: string, group = '추천'): Product => ({ name, price, sale_price: sale, image: pic(image), url: URL, group });
/** 한줄마켓 상품 여섯(B 갈래 · 업종 무관) */
const MARKET_PRODUCTS: Product[] = [
  goods('결 세럼 30ml', 48000, 38400, 'p-serum'), goods('케이블 니트 파랑', 89000, 71200, 'knit-1'), goods('한 줄 스니커즈', 129000, 103200, 'p-sneaker'),
  goods('딸기 생크림 케이크', 42000, 37800, 'p-cake', '신상품'), goods('수분 크림 50ml', 39000, 31200, 'p-cream', '신상품'), goods('코랄 립스틱', 24000, 19200, 'p-lip', '신상품'),
];

/** 키별 작은 덮어쓰기(머리 글 · 그 키에만 있는 블록 글) — 같은 브랜드라도 카드마다 다른 판으로 보이게 */
const KEY_COPY: Record<string, Record<string, string>> = {
  'tpl:a-food-set': { 'hero_photo.title': '라떼와 케이크 세트', 'gallery.title': '세트 구성' },
  'tpl:a-food-launch': { 'hero_photo.title': '딸기 라떼 출시' },
  'tpl:a-food-visit': { 'hero_photo.eyebrow': '한줄카페 ○○점', 'hero_photo.title': '따뜻한 오후, 한줄카페에서', 'features.title': '매장에서 더 맛있는 이유' },
  'tpl:a-beauty-steps': { 'hero_photo.title': '세 단계 저녁 순서' },
  'tpl:a-beauty-giftset': { 'hero_photo.title': '결 세럼 선물 세트', 'gallery.title': '세트 구성' },
  'tpl:a-fashion-material': { 'hero_photo.title': '도톰한 케이블 니트', 'gallery.title': '가까이 본 짜임' },
  'tpl:a-fashion-colors': { 'hero_photo.title': '케이블 니트 네 가지 색', 'gallery.title': '컷마다 한 색' },
  'tpl:a-commerce-compare': { 'hero_photo.title': '어떤 세트가 맞을까요' },
  'tpl:a-commerce-limited': { 'hero_photo.title': '겨울 선물 세트 300개 한정' },
  'tpl:b-big-first': { 'products.title': '이번 주 대표 상품' },
  'tpl:b-rank': { 'products.title': '이번 주 인기 순위' },
  'tpl:b-rows': { 'products.title': '받는 사람별 선물 고르기' },
  'tpl:b-timesale': { 'products.title': '주말 타임 세일' },
  'tpl:b-lookbook': { 'products.title': '겨울 룩북', 'products.subtitle': '니트와 스니커즈로 완성한 차림' },
};

/** C 키 하나 = 한 줄(예시 브랜드 · 이벤트 제목 · 그 놀이의 참여 방법 · 놀이 그림) — 제목과 참여 방법이 늘 같은 키에서 나온다 */
const C_EVENT: Record<string, { kind: 'food' | 'beauty' | 'fashion'; title: string; subtitle: string; game: string }> = {
  'tpl:c-wheel': { kind: 'food', title: '한줄카페 겨울 룰렛', subtitle: '돌림판을 돌리고 딸기 라떼 한 잔을 받아 가세요', game: 'wheel' },
  'tpl:c-draw': { kind: 'food', title: '한줄카페 겨울 응모 추첨', subtitle: '응모해 두면 추첨일에 당첨 결과를 알려 드려요', game: 'draw' },
  'tpl:c-scratch': { kind: 'beauty', title: '한줄뷰티 긁기 이벤트', subtitle: '손가락으로 긁고 바로 결과를 확인해 보세요', game: 'scratch' },
  'tpl:c-gift': { kind: 'fashion', title: '한줄웨어 선물상자 이벤트', subtitle: '상자 셋 중 하나를 골라 열어 보세요', game: 'gift' },
  'tpl:c-capsule': { kind: 'fashion', title: '한줄웨어 캡슐 뽑기', subtitle: '손잡이를 돌려 캡슐 하나를 열어 보세요', game: 'capsule' },
};
const C_PERIOD = '이벤트 기간 2주';

/** ★ C220 첫 장면마다의 예시 — 그림 · 색은 만들기와 같은 함수(composeShelf · composeMenu · lookToneOf)로 한 번 뽑아 적은 값 */
type LookEx = { kind: keyof typeof BRAND; brand?: string; product?: string; subject?: string; copy: Record<string, string>; human?: Record<string, string>; cuts?: string[]; look: LookImages; slots?: true };
const at = (name: string, price: number, image: string, x?: number, y?: number, extra: Partial<LookItem> = {}): LookItem => ({ name, price, sale_price: null, image: pic(image), url: URL, ...(x ? { x, y } : {}), ...extra });
const TONE: Record<string, Record<string, unknown>> = {
  float: { bg: '#fec19b', ink: '#2d1d18', sub: '#6f4034', soft: '#fc8d73', line: '#db7962', top: '#291f19', bottom: '#28120f', top_scrim: false, bottom_scrim: false, edge_bottom: '#fc5b4e' },
  cover: { bg: '#73c8ef', ink: '#261c18', sub: '#434f55', soft: '#8bb7cd', line: '#72a1b9', top: '#121e23', bottom: '#231916', top_scrim: false, bottom_scrim: true, edge_bottom: '#df8575' },
  texture: { bg: '#e1b4bc', ink: '#2b1211', sub: '#5d4a4d', soft: '#ccb6c0', line: '#aea5b0', top: '#251617', bottom: '#23191a', top_scrim: false, bottom_scrim: false, edge_bottom: '#bbc3d2' },
  shelf: { bg: '#f5d4c1', ink: '#2b1d15', sub: '#694734', soft: '#eea175', line: '#cf8c66', top: '#27221f', bottom: '#251309', top_scrim: false, bottom_scrim: false, edge_bottom: '#ed722c' },
  trio: { bg: '#ed9436', ink: '#2c1e0d', sub: '#5d3b18', soft: '#cb7f31', line: '#ad6b29', top: '#261909', bottom: '#ffffff', top_scrim: false, bottom_scrim: true, edge_bottom: '#30221b' },
  video: { bg: '#87e6c0', ink: '#21100c', sub: '#415445', soft: '#8bd4af', line: '#75c3a2', top: '#15251e', bottom: '#141d18', top_scrim: false, bottom_scrim: true, edge_bottom: '#93eac6' },
  menu: { bg: '#fdd46b', ink: '#272014', sub: '#6c5c38', soft: '#f9d681', line: '#dbbd72', top: '#272215', bottom: '#262115', top_scrim: false, bottom_scrim: false, edge_bottom: '#fdd46b' },
  word: { bg: '#88e4bf', ink: '#14251f', sub: '#335d4e', soft: '#72d4b0', line: '#64b899', top: '#16241f', bottom: '#161c19', top_scrim: false, bottom_scrim: true, edge_bottom: '#3ba382' },
  night: { bg: '#02619b', ink: '#efe8e4', sub: '#acabad', soft: '#322e32', line: '#3f4853', top: '#ffffff', bottom: '#ffffff', top_scrim: false, bottom_scrim: false, edge_bottom: '#422c2e' },
  slide: { bg: '#c52f52', ink: '#281418', sub: '#64303c', soft: '#e26c88', line: '#c55e76', top: '#230a10', bottom: '#211516', top_scrim: false, bottom_scrim: true, edge_bottom: '#d9909c' },
  clinic: { bg: '#b4b8b9', ink: '#221a17', sub: '#4d4a48', soft: '#ababac', line: '#939799', top: '#1b1d1e', bottom: '#21201f', top_scrim: false, bottom_scrim: false, edge_bottom: '#cec7c2' },
  gift: { bg: '#0f3629', ink: '#f8f6f2', sub: '#afb7af', soft: '#3a4d3a', line: '#385042', top: '#ffffff', bottom: '#ffffff', top_scrim: false, bottom_scrim: true, edge_bottom: '#57563c' },
  capsule: { bg: '#f6482b', ink: '#faebe6', sub: '#f9b8aa', soft: '#ee4e2c', line: '#f7644a', top: '#270b06', bottom: '#230d06', top_scrim: false, bottom_scrim: true, edge_bottom: '#fc5935' },
  clock: { bg: '#011107', ink: '#e2e9e7', sub: '#9ba8a2', soft: '#062619', line: '#273d33', top: '#ffffff', bottom: '#ffffff', top_scrim: false, bottom_scrim: true, edge_bottom: '#164630' },
};
const STILL = ['shelf', 'menu', 'word', 'trio', 'clock'];
const scene = (n: string, extra: LookImages = {}): LookImages => ({ image: pic(n), still: pic(STILL.includes(n) ? `${n}-still` : n), fit: 'cover', palette: TONE[n], ...extra });
const SPOT = { shelf: [[14.5, 40.1], [47.9, 37.3], [81.2, 41.9], [14.5, 72.5], [47.9, 65.7], [81.2, 76]], menu: [[27, 25.4], [72, 25.4], [27, 48.7], [72, 48.7], [27, 72.1], [72, 72.1]] } as Record<'shelf' | 'menu', Array<[number, number]>>;
const placed = (key: 'shelf' | 'menu', list: Array<[string, number, string]>): LookItem[] => list.map(([n, p, i], k) => at(n, p, i, ...SPOT[key][k]));
const LOOK_EX: Record<TplLook, LookEx> = {
  float: { kind: 'beauty', copy: {}, look: scene('float') },
  cover: { kind: 'beauty', subject: '한줄뷰티 겨울호, 지안이 매일 쓰는 것', copy: { 'hero_photo.eyebrow': '한줄뷰티 겨울호', 'hero_photo.title': '지안이\n매일 쓰는 것', 'hero_photo.subtitle': '결 세럼과 세 가지 습관', 'hero_photo.cta_label': '화보 보러 가기' }, human: { price: '', sale_price: '', benefit: '', period: '' }, look: scene('cover', { layer: pic('cover-cut') }) },
  texture: { kind: 'beauty', product: '젤 크림 50ml', cuts: ['p-cream', 'p-serum', 'p-lotion'], subject: '한줄뷰티 젤 크림, 젤처럼 펴지고 크림처럼 감싸요', copy: { 'hero_photo.eyebrow': '', 'hero_photo.title': '젤 크림, 가까이 보기', 'hero_photo.subtitle': '아침저녁으로 얇게 한 번이면 충분해요', 'hero_photo.n1': '젤처럼 얇게', 'hero_photo.n2': '크림처럼 폭', 'hero_photo.n3': '한 줄이면 충분', 'hero_photo.cta_label': '젤 크림 보러 가기', 'features.title': '젤 크림 쓰는 법', 'features.f1_title': '콩알만큼 덜어서', 'features.f1_line': '손끝으로 얼굴 전체에 펴 발라요', 'features.f2_title': '세럼 다음에', 'features.f2_line': '결 세럼을 먼저 바르고 크림으로 감싸요', 'features.f3_title': '건조한 날에는', 'features.f3_line': '로션 자리에 한 번 더 발라 보세요' }, human: { price: '29000', sale_price: '', benefit: '', period: '' }, look: scene('texture') },
  shelf: { kind: 'beauty', subject: '한줄뷰티 여섯 가지를 한 줄로', copy: { 'hero_photo.title': '여섯 가지를\n한 줄로', 'hero_photo.subtitle': '', 'products.title': '한줄뷰티 여섯 가지', 'products.subtitle': '세 가지를 고르면 무료로 배송해요' }, look: scene('shelf', { items: placed('shelf', [['결 세럼', 48000, 'p-serum'], ['데일리 로션', 32000, 'p-lotion'], ['가벼운 선크림', 26000, 'p-sun'], ['수분 크림', 39000, 'p-cream'], ['코랄 립스틱', 24000, 'p-lip'], ['얇은 쿠션', 36000, 'p-cushion']]) }) },
  film: { kind: 'fashion', subject: '한줄웨어 겨울 룩북이 나왔어요', copy: { 'hero_photo.title': '뛰어도\n따뜻한 파랑', 'products.title': '룩북에 나온 옷', 'products.subtitle': '세 벌 모두 오늘 출발합니다' }, look: { image: pic('film-1'), still: pic('film-1'), fit: 'cover', items: [at('케이블 니트', 89000, 'film-1', 0, 0, { scrim: false, color: '#e9d98f' }), at('울 코트 빨강', 248000, 'film-2', 0, 0, { line: '빨강은\n코트로 입어요', scrim: false, color: '#e9c1c2' }), at('울 코트 초록', 268000, 'film-3', 0, 0, { line: '초록 코트에\n한 줄 머플러', scrim: false, color: '#8c4931' })] } },
  colors: { kind: 'fashion', copy: { 'hero_photo.title': '한줄웨어 케이블 니트', 'hero_photo.cta_label': '니트 보러 가기' }, human: { price: '89000', sale_price: '', benefit: '', period: '' }, look: { image: pic('knit-1'), still: pic('knit-1'), items: [at('코발트', 0, 'knit-1', 0, 0, { color: '#5dcaef', chip: '#1b46b4' }), at('토마토', 0, 'knit-2', 0, 0, { color: '#f58d95', chip: '#d8342b' }), at('포레스트', 0, 'knit-3', 0, 0, { color: '#9cdfba', chip: '#1d6b45' }), at('버터', 0, 'knit-4', 0, 0, { color: '#f6a344', chip: '#f4cd54' })] } },
  through: { kind: 'fashion', product: '한 줄 스니커즈', cuts: ['p-sneaker', 'p-jump', 'film-1'], subject: '한줄웨어 스니커즈, 한 짝에 218g', copy: { 'hero_photo.big': '가볍게', 'hero_photo.title': '한 짝에 218g. 신은 줄 모르고 걸었어요', 'hero_photo.subtitle': '', 'hero_photo.cta_label': '한 줄 스니커즈 보러 가기', 'features.title': '밑창의 한 줄이 발을 잡아 줍니다', 'features.f1_title': '가벼운 한 켤레', 'features.f1_line': '현관에서 드는 순간부터 가벼워요', 'features.f2_title': '어디에나 어울리는 흰색', 'features.f2_line': '면바지에도 니트에도 잘 맞아요', 'features.f3_title': '주황 한 줄', 'features.f3_line': '걸을 때마다 살짝 보여요' }, human: { price: '129000', sale_price: '', benefit: '', period: '' }, look: { image: pic('through'), still: pic('p-sneaker'), fit: 'cut', palette: { bg: '#ff5a1f', ink: '#111111', sub: '#4a4a4a', soft: '#ffe3d8', line: '#f3b9a3', top: '#111111', bottom: '#111111' } } },
  trio: { kind: 'fashion', subject: '한줄웨어 니트, 셋이 사면 한 벌 값이 빠져요', copy: { 'hero_photo.eyebrow': '', 'hero_photo.title': '셋이 사면\n한 벌 값이\n빠져요', 'products.title': '셋이 입은 니트', 'products.subtitle': '색을 하나씩 골라 보세요' }, look: scene('trio', { items: [at('케이블 니트 파랑', 89000, 'knit-1', 18, 72), at('케이블 니트 노랑', 89000, 'knit-4', 50, 68), at('케이블 니트 빨강', 89000, 'knit-2', 83, 72)] }) },
  video: { kind: 'food', copy: { 'hero_photo.eyebrow': '', 'hero_photo.title': '딸기가\n오늘 왔어요', 'hero_photo.subtitle': '딸기 라떼, 이번 주는 5,500원' }, human: { price: '', sale_price: '', benefit: '', period: '' }, look: scene('video', { poster_image: pic('video'), video_url: `${P}/video.mp4` }) },
  menu: { kind: 'food', subject: '한줄카페, 오늘은 무엇으로 할까요', copy: { 'hero_photo.title': '오늘은 무엇으로 할까요', 'hero_photo.subtitle': '', 'products.title': '한줄카페 음료', 'products.subtitle': '오후 두 시부터 다섯 시까지 1,000원 가볍게' }, look: scene('menu', { items: placed('menu', [['아메리카노', 4500, 'p-americano'], ['오렌지 에이드', 6000, 'p-ade'], ['말차 라떼', 6000, 'p-matcha'], ['블루베리 스무디', 6500, 'p-berry'], ['딸기 라떼', 6500, 'p-latte'], ['메이플 크림 라떼', 6300, 'p-maple']]).map((x) => ({ ...x, url: '' })) }) },
  word: { kind: 'food', subject: '한줄카페, 오늘은 제가 살게요', copy: { 'hero_photo.eyebrow': '', 'hero_photo.title': '오늘은\n제가 살게요', 'hero_photo.subtitle': '한 달 만에 오셨네요. 딸기 라떼를 준비했어요', 'hero_photo.cta_label': '딸기 라떼 한 잔 받기' }, human: { benefit: '딸기 라떼 한 잔 무료', usage: '계산할 때 이 화면을 보여 주세요', expires_at: 'days:14' }, look: scene('word') },
  night: { kind: 'food', subject: '한줄카페 올해 마지막 밤에 초대합니다', copy: { 'hero_photo.eyebrow': '올해 마지막 밤', 'hero_photo.title': '불 켜 두고\n기다릴게요', 'hero_photo.subtitle': '', 'hero_photo.cta_label': '자리 맡기' }, human: { when_text: '12월 31일 목요일 저녁 7시', store_address: '○○시 ○○구 한줄로 1' }, look: scene('night'), slots: true },
  slide: { kind: 'food', product: '딸기 생크림 케이크', cuts: ['p-cake', 'p-latte', 'p-americano'], copy: { 'hero_photo.eyebrow': '', 'hero_photo.title': '하루에\n스무 판만', 'hero_photo.subtitle': '', 'features.title': '받은 날 드세요', 'features.f1_title': '생크림은 당일에', 'features.f1_line': '받은 날 드시는 것이 가장 맛있어요', 'features.f2_title': '딸기 라떼와 함께', 'features.f2_line': '겨울 딸기를 두 가지로 즐겨 보세요', 'features.f3_title': '아메리카노와 함께', 'features.f3_line': '달콤한 한 입 뒤에 잘 어울려요' }, human: { price: '42000', sale_price: '', benefit: '', period: '', total_quantity: '20' }, look: scene('slide') },
  clinic: { kind: 'beauty', brand: '한줄의원', copy: { 'hero_photo.eyebrow': '1월 상담 예약', 'hero_photo.title': '기다리지 않게\n자리를 비워 둘게요', 'hero_photo.subtitle': '' }, human: { store_address: '○○시 ○○구 한줄로 1 · 3층' }, look: scene('clinic'), slots: true },
  gift: { kind: 'fashion', copy: { 'event_head.title': '하나는\n당신 거예요', 'event_head.subtitle': '상자를 열면 바로 결과가 나와요' }, look: scene('gift') },
  capsule: { kind: 'food', copy: { 'event_head.title': '하루 한 번\n돌려 보세요', 'event_head.subtitle': '' }, look: scene('capsule') },
  clock: { kind: 'commerce', subject: '한줄마켓, 오늘 밤 12시에 끝나요', copy: { 'hero_photo.eyebrow': '', 'hero_photo.title': '모두 반값으로 드려요', 'hero_photo.subtitle': '', 'hero_photo.cta_label': '반값으로 보러 가기' }, human: { price: '', sale_price: '', benefit: '', period: '', ends_at: 'tonight' }, look: scene('clock') },
};

/** 템플릿 하나 → 그 미리보기의 예시 브랜드 · 글 · 사진(순수 · DB · AI 0) */
export function templateExampleOf(tpl: DmTemplate): TemplateExample {
  const lx = tpl.look ? LOOK_EX[tpl.look] : null;
  const ev = C_EVENT[tpl.key] || C_EVENT['tpl:c-wheel'];
  const kind = lx ? lx.kind : tpl.branch === 'C' ? ev.kind : tpl.branch === 'B' ? 'commerce' : (tpl.industry || 'commerce');
  const b = BRAND[kind];
  const eventTitle = ev.title;
  const brand = lx?.brand || b.brand;
  const copy: Record<string, string> = {
    ...b.copy,
    'hero_poster.cta_label': b.copy['hero_photo.cta_label'],
    'event_head.title': eventTitle, 'event_head.subtitle': ev.subtitle,
    'event_notice.title': eventTitle, 'event_notice.subtitle': ev.subtitle, 'event_notice.cta_label': '지금 참여하기',
    ...(KEY_COPY[tpl.key] || {}), ...(lx?.copy || {}),
  };
  const isC = tpl.branch === 'C';
  const human: Record<string, string> = {
    ...b.human, ...(isC ? { period: C_PERIOD } : {}),
    cta_url: URL, title_hint: copy['products.title'] || '',
    store_address: '○○시 ○○구 ○○로 00 · 1층', total_quantity: '300', ends_at: daysLater(3), draw_at: daysLater(7),
    ...(lx?.human || {}),
  };
  if (human.ends_at === 'tonight') human.ends_at = tonight();
  if (human.expires_at?.startsWith('days:')) human.expires_at = daysLater(Number(human.expires_at.slice(5)));
  return {
    brand,
    subject: lx?.subject || (isC && !lx ? `${eventTitle}에 참여해 보세요` : tpl.branch === 'B' ? `${brand} ${copy['products.title']}, 이번 주만 할인해요` : b.subject),
    product: lx?.product ? { name: lx.product, photo: lx.look.image || b.product.photo } : b.product,
    cuts: lx?.cuts?.map(pic) || b.cuts,
    human,
    copy,
    products: lx?.look.items ? lx.look.items.map((x) => ({ name: x.name, price: Number(x.price) || 0, sale_price: null, image: x.image, url: x.url, group: '추천' })) : MARKET_PRODUCTS,
    prizes: b.prizes,
    eventDm: { title: eventTitle, period: C_PERIOD, still: `/templates/event-${ev.game}.png` },
    ...(lx ? { look: lx.look } : isC && ['wheel', 'scratch', 'draw'].includes(ev.game) ? { eventImage: pic(ev.game) } : {}),
    ...(lx?.slots ? { slots: { dates: nextWeekdays(5), times: DEFAULT_SLOT_TIMES } } : {}),
  };
}
