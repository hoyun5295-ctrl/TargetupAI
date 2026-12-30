/**
 * ep-catalog.ts — 행사 페이지 스튜디오 원장(★ 2026-12-21 C199 · 설계서 docs/2026-12-21-c199-event-page-studio-design.md §3-1 · §5)
 *
 * 모양 4 · 칸 4 · 블록 14 + 고정 사진 · 분위기 7 · 예시 상품(가상 브랜드 결온 · 소요웨어) · 템플릿 첫 묶음 8.
 * ⛔ 예시 값은 문서로 물려주지 않는다(기간 · 할인 = 사람 값 · §3-2) · 템플릿 sample 은 갤러리 썸네일에만 쓴다.
 * ⛔ 템플릿 글 칸에 자리표시자({discount} · {period} · {to})와 예시 글을 섞지 않는다(원장 시험이 막음 · §6-2).
 * ⛔ AI 가 문구를 쓰지 않는다(§6-2) — 화면 글 = 이 원장의 템플릿 글(확인 전) · 사람이 쓴 글 · 한 줄 원문 그대로뿐.
 */
import path from 'path';

export type EpSlot = 'head' | 'pin' | 'body' | 'foot';
export type EpFrameId = 'single' | 'tabs' | 'split' | 'narrow';
export type EpBlockType =
  | 'notice' | 'hero' | 'countdown' | 'coupon' | 'products' | 'rank' | 'editorial' | 'benefit'
  | 'video' | 'photo' | 'other' | 'join' | 'consent' | 'cta' | 'notes';

export const EP_SLOTS: readonly EpSlot[] = ['head', 'pin', 'body', 'foot'];
export const EP_ASSET_DIR = path.join(__dirname, '../../../assets/event-page');

export interface EpMood {
  name: string; bg: string; ink: string; sub: string; acc: string; accInk: string;
  field: string; fieldInk: string; card: string; line: string; soft: string;
}

export const EP_MOODS: Record<string, EpMood> = {
  strong:    { name: '강한 세일',   bg: '#ffffff', ink: '#141414', sub: '#5c5c5c', acc: '#c8102e', accInk: '#ffffff', field: '#c8102e', fieldInk: '#ffffff', card: '#ffffff', line: '#ececec', soft: '#f6f6f6' },
  minimal:   { name: '미니멀',      bg: '#ffffff', ink: '#1a1a1a', sub: '#6b6b6b', acc: '#1a1a1a', accInk: '#ffffff', field: '#f3f0eb', fieldInk: '#1a1a1a', card: '#ffffff', line: '#e9e6e1', soft: '#f6f4f0' },
  playful:   { name: '플레이풀',    bg: '#fff8f3', ink: '#2a1d17', sub: '#7a6257', acc: '#f0603c', accInk: '#ffffff', field: '#ffe3d4', fieldInk: '#2a1d17', card: '#ffffff', line: '#f6dccd', soft: '#fff0e7' },
  luxe:      { name: '럭셔리 다크', bg: '#121110', ink: '#f3ede3', sub: '#b3a998', acc: '#c9a35c', accInk: '#121110', field: '#121110', fieldInk: '#f3ede3', card: '#1c1a17', line: '#2f2b26', soft: '#1a1816' },
  editorial: { name: '에디토리얼',  bg: '#f7f4ef', ink: '#1b1916', sub: '#6e665c', acc: '#7a5c3e', accInk: '#ffffff', field: '#ece5da', fieldInk: '#1b1916', card: '#ffffff', line: '#e4ddd2', soft: '#f0ebe3' },
  natural:   { name: '내추럴',      bg: '#f6f2ea', ink: '#2a2620', sub: '#6f675b', acc: '#8a6a4a', accInk: '#ffffff', field: '#ebe3d4', fieldInk: '#2a2620', card: '#fffdf9', line: '#e3dacb', soft: '#efe8dc' },
  ivory:     { name: '아이보리',    bg: '#fbf8f3', ink: '#1d1a16', sub: '#6f675c', acc: '#a8823f', accInk: '#ffffff', field: '#f2ece2', fieldInk: '#1d1a16', card: '#ffffff', line: '#ece5d8', soft: '#f5f0e8' },
};

export const EP_FRAMES: ReadonlyArray<{ id: EpFrameId; name: string; cols: number; maxW: number }> = [
  { id: 'single', name: '한 단', cols: 5, maxW: 1200 },
  { id: 'tabs', name: '위 탭', cols: 5, maxW: 1200 },
  { id: 'split', name: '두 단', cols: 3, maxW: 1200 },
  { id: 'narrow', name: '가운데', cols: 3, maxW: 760 },
];
export const epFrameOf = (id: string) => EP_FRAMES.find((f) => f.id === id) || EP_FRAMES[0];

/** 작은 선택 — 블록마다 2개 이하(§3-1) */
export type EpOptDef = { kind: 'bool'; label: string; def: boolean } | { kind: 'pick'; label: string; values: number[]; def: number };

/** 이 블록에서 사람이 넣어야 하는 링크 칸(§3-1 링크 열) */
export type EpLinkNeed = 'none' | 'hero' | 'mall-required' | 'items-mall' | 'dm';

export interface EpBlockDef {
  name: string;
  slots: EpSlot[];
  looks: Record<string, string>;
  opts: Record<string, EpOptDef>;
  link: EpLinkNeed;
  /** 블록 더하기로 새로 넣을 때의 글(이것도 확인 전 원본 · §3-2) */
  defaults: { look: string; d: Record<string, unknown> };
}

export const EP_BLOCKS: Record<EpBlockType, EpBlockDef> = {
  notice:    { name: '띠 공지', slots: ['head'], looks: { bar: '고정 한 줄' }, opts: {}, link: 'none', defaults: { look: 'bar', d: { text: '' } } },
  hero:      { name: '첫 그림', slots: ['head'], looks: { overlay: '사진 위 글', split: '좌우 나눔', bignum: '큰 숫자 글자', video: '영상' }, opts: { full: { kind: 'bool', label: '화면 끝까지 꽉 채우기', def: true } }, link: 'hero', defaults: { look: 'bignum', d: { kicker: '', big: '최대 {discount}%', sub: '{period}', btn: '', link: null } } },
  countdown: { name: '남은 시간', slots: ['body'], looks: { date: '마감 날짜' }, opts: {}, link: 'none', defaults: { look: 'date', d: { title: '남은 시간' } } },
  coupon:    { name: '쿠폰', slots: ['body'], looks: { one: '1장 크게', multi: '2 ~ 4장 묶음' }, opts: { all: { kind: 'bool', label: '한 번에 받기 단추', def: false } }, link: 'mall-required', defaults: { look: 'one', d: { title: '쿠폰', items: [{ amt: '', cond: '' }], link: null } } },
  products:  { name: '상품', slots: ['body'], looks: { grid: '격자', scroll: '가로 넘김' }, opts: { cols: { kind: 'pick', label: '한 줄에', values: [3, 4, 5], def: 4 }, badge: { kind: 'bool', label: '할인율 배지', def: true } }, link: 'items-mall', defaults: { look: 'grid', d: { title: '상품', items: [] } } },
  rank:      { name: '순위', slots: ['body'], looks: { top2: '1 · 2위 큰 카드 + 목록', list: '번호 목록' }, opts: { count: { kind: 'pick', label: '몇 위까지', values: [3, 5], def: 5 } }, link: 'items-mall', defaults: { look: 'list', d: { title: '순위', items: [] } } },
  editorial: { name: '화보 장', slots: ['body'], looks: { zigzag: '두 장 엇갈림', big: '큰 사진 + 주제' }, opts: {}, link: 'none', defaults: { look: 'big', d: { title: '화보', items: [] } } },
  benefit:   { name: '혜택 쌍', slots: ['body'], looks: { alt: '좌우 교차', three: '3칸' }, opts: {}, link: 'none', defaults: { look: 'three', d: { title: '혜택', items: [{ big: '', t: '', s: '' }] } } },
  video:     { name: '영상', slots: ['body', 'pin'], looks: { solo: '영상' }, opts: {}, link: 'none', defaults: { look: 'solo', d: { video: null, lines: [] } } },
  photo:     { name: '고정 사진', slots: ['pin'], looks: { tall: '세로 사진' }, opts: {}, link: 'none', defaults: { look: 'tall', d: { img: null, cap: '' } } },
  other:     { name: '다른 행사', slots: ['foot'], looks: { cards: '카드 두 장' }, opts: {}, link: 'items-mall', defaults: { look: 'cards', d: { title: '함께 보면 좋은 행사', items: [] } } },
  join:      { name: '참여 이벤트 가기', slots: ['foot'], looks: { card: '이벤트 카드' }, opts: {}, link: 'dm', defaults: { look: 'card', d: { t: '', s: '', btn: '참여하기', link: null } } },
  consent:   { name: '알림 동의', slots: ['foot'], looks: { band: '띠' }, opts: {}, link: 'mall-required', defaults: { look: 'band', d: { text: '', btn: '알림 받기', link: null } } },
  cta:       { name: '마무리 단추', slots: ['foot'], looks: { wide: '넓은 단추' }, opts: {}, link: 'mall-required', defaults: { look: 'wide', d: { btn: '상품 보기', link: null } } },
  notes:     { name: '유의사항', slots: ['foot'], looks: { open: '펼침', fold: '접기' }, opts: {}, link: 'none', defaults: { look: 'fold', d: { items: [] } } },
};
export const EP_BLOCK_TYPES = Object.keys(EP_BLOCKS) as EpBlockType[];

/**
 * 확인 면제 일반 글(블록 제목 · 단추 이름) — 수량 · 조건 · 혜택을 말하지 않는 글만(§3-2 · 원장 시험이 숫자 · % · 수량 낱말 0 고정).
 * 이 목록 밖의 템플릿 글은 사람이 고치거나 「이대로 쓸게요」를 눌러야 받기가 열린다.
 */
export const EP_PLAIN_TEXTS: ReadonlySet<string> = new Set([
  '쿠폰', '상품', '남은 시간', '혜택', '순위', '화보', '함께 보면 좋은 행사', '유의사항',
  '쿠폰 받기', '상품 보기', '컬렉션 보기', '컬렉션 전체 보기', '혜택 받기', '참여하기', '알림 받기',
]);

/** 가상 브랜드 이름 — 받는 페이지에 남으면 막는다(§3-2) · ★ C224 앞 이름 둘 = 저장된 초안에 남아 있을 수 있어 계속 막음 */
export const EP_FAKE_BRANDS: readonly string[] = ['결온', '소요웨어', '한줄뷰티', '한줄웨어'];
/**
 * ★ 1230 C224 예시 브랜드를 바꾸며 달라진 템플릿 글 = 앞 글과 새 글 모두(두 판의 템플릿에서 기계로 뽑음 · 시험이 다시 뽑아 견줌).
 * 「확인 전」 판정은 지금 템플릿 글과 같은 문장만 보므로, 이 표가 없으면 앞 초안의 「이번 주까지 신상 10% 할인해요.」가 확인 없이 나간다(ep-doc originTextsOf 한 곳이 읽음).
 */
export const EP_CHANGED_TEXTS: readonly string[] = [
  '결온 겨울 빅세일', '결온 1+1 위크', '결온 멤버스 홀리데이',
  '결온 신상 · 말하는 행사 페이지', '찬 바람 부는 요즘, 결온 세럼이에요.', '금빛 뚜껑을 열어 한 방울 덜고, 볼에 톡톡 두드려 주세요.',
  '깊어지는 계절의 보습, 결온 세럼과 함께해요.', '결온 세럼 보러 가기', '출시 기념 할인은 결온 세럼 단품에만 적용됩니다.',
  '결온 세럼 신상 공개', '소요웨어 겨울 컬렉션', '소요웨어 시즌 오프',
  '소요웨어 이번 주 인기', '소요웨어 멤버스 데이', '첫 추위엔 울 니트, 소요웨어 신상이에요.',
  '굵게 꼬인 짜임이라 한 벌로도 따뜻해요.', '이번 주까지 신상 10% 할인해요.',
  '한줄뷰티 겨울 빅세일', '한줄뷰티 1+1 위크', '한줄뷰티 멤버스 홀리데이',
  '한줄뷰티 신상 · 말하는 행사 페이지', '요즘 아침엔, 한줄뷰티 세럼이에요.', '세안 뒤에 한 방울, 볼에 톡톡 두드려 주세요.',
  '깊어지는 계절의 보습, 한줄뷰티와 함께해요.', '한줄뷰티 세럼 보러 가기', '출시 기념 할인은 한줄뷰티 앰버 세럼 단품에만 적용됩니다.',
  '한줄뷰티 세럼 신상 공개', '한줄웨어 겨울 컬렉션', '한줄웨어 시즌 오프',
  '한줄웨어 이번 주 인기', '한줄웨어 멤버스 데이', '올겨울엔, 색 하나면 충분해요.',
  '한줄웨어 케이블 니트예요. 도톰해서 따뜻해요.', '입는 순간, 기분부터 달라져요.',
];

export interface EpExampleProduct { id: string; img: string; name: string; price: number; sale: number }
export const EP_EXAMPLE_PRODUCTS: readonly EpExampleProduct[] = [
  { id: 'b1', img: 'kyeolon-serum', name: '결온 수분 세럼 30ml', price: 42000, sale: 21000 },
  { id: 'b2', img: 'kyeolon-cream', name: '결온 보습 크림 50ml', price: 38000, sale: 22800 },
  { id: 'b3', img: 'kyeolon-toner', name: '결온 결 토너 150ml', price: 26000, sale: 15600 },
  { id: 'b4', img: 'kyeolon-ampoule', name: '결온 집중 앰플 15ml', price: 48000, sale: 28800 },
  { id: 'b5', img: 'kyeolon-foam', name: '결온 약산성 클렌징 폼', price: 18000, sale: 10800 },
  { id: 'b6', img: 'kyeolon-sun', name: '결온 데일리 선크림 50ml', price: 24000, sale: 14400 },
  { id: 'b7', img: 'kyeolon-eye', name: '결온 아이 크림 15ml', price: 36000, sale: 21600 },
  { id: 'b8', img: 'kyeolon-mist', name: '결온 보습 미스트 100ml', price: 22000, sale: 13200 },
  { id: 'b9', img: 'kyeolon-lip', name: '결온 컬러 립밤', price: 14000, sale: 8400 },
  { id: 'b10', img: 'kyeolon-set', name: '결온 겨울 보습 세트', price: 72000, sale: 39600 },
  { id: 'f1', img: 'soyo-p1', name: '소요웨어 울 크루넥 니트', price: 89000, sale: 53400 },
  { id: 'f2', img: 'soyo-p2', name: '소요웨어 캐멀 울 재킷', price: 219000, sale: 131400 },
  { id: 'f3', img: 'soyo-p3', name: '소요웨어 플리츠 원피스', price: 129000, sale: 77400 },
  { id: 'f4', img: 'soyo-p4', name: '소요웨어 가죽 호보백', price: 159000, sale: 95400 },
  { id: 'f5', img: 'soyo-p5', name: '소요웨어 가죽 스니커즈', price: 99000, sale: 59400 },
];
export const epExampleProductOf = (id: unknown) => EP_EXAMPLE_PRODUCTS.find((p) => p.id === id) || null;

/** 예시 자산(이름 → 파일 · 형식) — 공개 자산 길은 이 목록 이름만 연다 */
// ★ C224 이름이 곧 내용 = 바꾼 그림 · 영상은 새 이름(hj-) · 앞 이름은 저장된 초안이 들고 있어 지우지 않고 계속 연다(내용도 앞 그대로)
export const EP_EXAMPLE_IMAGES: readonly string[] = [
  'hj-serum', 'hj-cream', 'hj-cushion', 'hj-lotion', 'hj-foam', 'hj-sun', 'hj-hand', 'hj-mist', 'hj-lip', 'hj-gifts', 'hj-plus', 'hj-luxe', 'hj-wrap', 'hj-sample',
  'soyo-p1', 'soyo-p2', 'soyo-p3', 'soyo-p4', 'soyo-p5', 'hero-editorial', 'edit-coat', 'edit-dress', 'rank-pin', 'member-pin',
  'kyeolon-serum', 'kyeolon-cream', 'kyeolon-toner', 'kyeolon-ampoule', 'kyeolon-foam', 'kyeolon-sun', 'kyeolon-eye', 'kyeolon-mist', 'kyeolon-lip', 'kyeolon-set', 'hero-1plus1', 'hero-luxe', 'luxe-wrap', 'luxe-sample',
];
export const EP_EXAMPLE_VIDEOS: readonly string[] = ['hj-beauty-jian', 'hj-wear-ms', 'beauty-kyeolon', 'fashion-soyo'];
export function epExampleAssetOf(name: unknown): { file: string; mime: string } | null {
  const n = String(name || '');
  if (EP_EXAMPLE_IMAGES.includes(n)) return { file: `${n}.webp`, mime: 'image/webp' };
  if (EP_EXAMPLE_VIDEOS.includes(n)) return { file: `${n}.mp4`, mime: 'video/mp4' };
  return null;
}

export interface EpTemplateBlock { t: EpBlockType; look: string; opt?: Record<string, unknown>; d: Record<string, unknown> }
export interface EpTemplate {
  id: string; kind: string; biz: 'beauty' | 'fashion'; name: string; frame: EpFrameId; moods: [string, string, string];
  /** 갤러리 썸네일 전용 값(문서로 물려주지 않음 · §3-2) */
  sample: { from: string; to: string; discount: number | null };
  blocks: Record<EpSlot, EpTemplateBlock[]>;
}

const ex = (name: string) => ({ src: 'example', name });
const pr = (...ids: string[]) => ids.map((id) => ({ src: 'example', id }));
const kyeolonLines = ['찬 바람 부는 요즘, 결온 세럼이에요.', '금빛 뚜껑을 열어 한 방울 덜고, 볼에 톡톡 두드려 주세요.', '깊어지는 계절의 보습, 결온 세럼과 함께해요.'];
const soyoLines = ['첫 추위엔 울 니트, 소요웨어 신상이에요.', '굵게 꼬인 짜임이라 한 벌로도 따뜻해요.', '이번 주까지 신상 10% 할인해요.'];

export const EP_TEMPLATES: readonly EpTemplate[] = [
  {
    id: 'bigsale', kind: '빅세일', biz: 'beauty', name: '결온 겨울 빅세일', frame: 'tabs', moods: ['strong', 'ivory', 'minimal'],
    sample: { from: '2026-12-14', to: '2026-12-31', discount: 50 },
    blocks: {
      head: [
        { t: 'notice', look: 'bar', d: { text: '겨울 빅세일 기간 전 상품 무료 배송' } },
        { t: 'hero', look: 'bignum', d: { kicker: '결온 겨울 빅세일', big: '최대 {discount}%', sub: '{period}', btn: '쿠폰 먼저 받기', link: null } },
      ],
      pin: [],
      body: [
        { t: 'countdown', look: 'date', d: { title: '남은 시간' } },
        { t: 'coupon', look: 'multi', opt: { all: true }, d: { title: '쿠폰', items: [{ amt: '10%', cond: '3만 원 이상 구매 시' }, { amt: '5,000원', cond: '5만 원 이상 구매 시' }, { amt: '무료 배송', cond: '전 상품' }], link: null } },
        { t: 'products', look: 'grid', opt: { cols: 5, badge: true }, d: { title: '베스트 보습', items: pr('b1', 'b2', 'b4', 'b7', 'b10') } },
        { t: 'products', look: 'grid', opt: { cols: 5, badge: true }, d: { title: '데일리 케어', items: pr('b3', 'b5', 'b6', 'b8', 'b9') } },
      ],
      foot: [
        { t: 'other', look: 'cards', d: { title: '함께 보면 좋은 행사', items: [{ t: '결온 1+1 위크', s: '하나 사면 하나 더', link: null }, { t: '결온 멤버스 홀리데이', s: '구매 고객 세 가지 혜택', link: null }] } },
        { t: 'notes', look: 'fold', d: { items: ['쿠폰은 한 아이디당 한 번 쓸 수 있습니다.', '할인 쿠폰은 다른 쿠폰과 함께 쓸 수 없습니다.', '세트 상품은 구성품을 나눠 교환할 수 없습니다.'] } },
      ],
    },
  },
  {
    id: 'launch', kind: '신상 공개', biz: 'beauty', name: '결온 세럼 신상 공개', frame: 'single', moods: ['minimal', 'ivory', 'luxe'],
    sample: { from: '2026-12-15', to: '2026-12-31', discount: 20 },
    blocks: {
      head: [
        { t: 'hero', look: 'video', d: { kicker: '결온 신상 · 말하는 행사 페이지', video: ex('beauty-kyeolon'), lines: kyeolonLines, btn: '결온 세럼 보러 가기', link: null } },
      ],
      pin: [],
      body: [
        { t: 'benefit', look: 'three', d: { title: '출시 혜택', items: [{ big: '{discount}%', t: '출시 기념 할인', s: '{to}까지' }, { big: '미니 앰플', t: '구매 고객 증정', s: '선착순 500명' }, { big: '무료', t: '선물 포장', s: '주문할 때 요청' }] } },
        { t: 'products', look: 'grid', opt: { cols: 3, badge: true }, d: { title: '이번 신상', items: pr('b1', 'b4', 'b10') } },
      ],
      foot: [
        { t: 'consent', look: 'band', d: { text: '알림을 받으면 다음 신상 소식을 먼저 알려 드려요.', btn: '알림 받기', link: null } },
        { t: 'notes', look: 'fold', d: { items: ['미니 앰플은 선착순 500명에게 드리며 소진되면 끝납니다.', '출시 기념 할인은 결온 세럼 단품에만 적용됩니다.'] } },
      ],
    },
  },
  {
    id: 'oneplus', kind: '1+1', biz: 'beauty', name: '결온 1+1 위크', frame: 'single', moods: ['playful', 'ivory', 'strong'],
    sample: { from: '2026-12-22', to: '2026-12-28', discount: 50 },
    blocks: {
      head: [
        { t: 'notice', look: 'bar', d: { text: '단 7일 · 하나 사면 하나 더' } },
        { t: 'hero', look: 'split', d: { img: ex('hero-1plus1'), kicker: '결온 1+1 위크', big: '하나 사면 하나 더', sub: '{period}', btn: '1+1 상품 보기', link: null } },
      ],
      pin: [],
      body: [
        { t: 'products', look: 'grid', opt: { cols: 4, badge: false }, d: { title: '1+1 상품', badge: '1+1', items: pr('b1', 'b2', 'b3', 'b8') } },
      ],
      foot: [
        { t: 'other', look: 'cards', d: { title: '함께 보면 좋은 행사', items: [{ t: '결온 겨울 빅세일', s: '최대 50%', link: null }, { t: '결온 세럼 신상 공개', s: '출시 기념 20%', link: null }] } },
        { t: 'notes', look: 'fold', d: { items: ['1+1은 같은 상품 두 개가 함께 배송됩니다.', '1+1 상품은 하나만 따로 반품할 수 없습니다.'] } },
      ],
    },
  },
  {
    id: 'luxe', kind: '고급 혜택', biz: 'beauty', name: '결온 멤버스 홀리데이', frame: 'narrow', moods: ['luxe', 'ivory', 'editorial'],
    sample: { from: '2026-12-18', to: '2026-12-25', discount: 15 },
    blocks: {
      head: [
        { t: 'hero', look: 'overlay', opt: { full: true }, d: { tone: 'light', pos: 'left', focus: '70% 50%', img: ex('hero-luxe'), kicker: '결온 멤버스 홀리데이', big: '올해의 마지막 선물', sub: '구매 고객께 드리는 세 가지 혜택', btn: '혜택 받기', link: null } },
      ],
      pin: [],
      body: [
        { t: 'benefit', look: 'alt', d: { title: '세 가지 혜택', items: [{ img: ex('luxe-wrap'), t: '홀리데이 선물 포장', s: '모든 주문에 금빛 리본 포장을 해 드려요. 받는 분께 바로 보내도 됩니다.' }, { img: ex('luxe-sample'), t: '미니 다섯 종 증정', s: '7만 원 이상 구매하시면 세럼부터 크림까지 미니 다섯 종을 함께 보내 드려요.' }] } },
        { t: 'coupon', look: 'one', d: { title: '홀리데이 쿠폰', items: [{ amt: '{discount}%', cond: '홀리데이 세트 전용 · 한 번' }], link: null } },
        { t: 'products', look: 'grid', opt: { cols: 3, badge: false }, d: { title: '홀리데이 추천', items: pr('b10', 'b1', 'b2') } },
      ],
      foot: [
        { t: 'consent', look: 'band', d: { text: '알림을 받으면 멤버스 전용 혜택을 먼저 알려 드려요.', btn: '알림 받기', link: null } },
        { t: 'notes', look: 'fold', d: { items: ['미니 다섯 종은 7만 원 이상 결제 금액 기준입니다.', '선물 포장은 주문 메모에 요청하시면 됩니다.'] } },
      ],
    },
  },
  {
    id: 'editorial', kind: '화보', biz: 'fashion', name: '소요웨어 겨울 컬렉션', frame: 'narrow', moods: ['editorial', 'natural', 'minimal'],
    sample: { from: '2026-12-10', to: '2027-01-10', discount: null },
    blocks: {
      head: [
        { t: 'hero', look: 'overlay', opt: { full: true }, d: { tone: 'dark', pos: 'left', focus: '82% 40%', img: ex('hero-editorial'), kicker: '소요웨어 겨울 컬렉션', big: '조용한 온기', sub: '부드러운 울과 낙타색으로 채운 겨울', btn: '컬렉션 보기', link: null } },
      ],
      pin: [],
      body: [
        { t: 'editorial', look: 'zigzag', d: { title: '이번 겨울의 두 장면', items: [{ img: ex('edit-coat'), t: '캐멀 울 코트', s: '긴 기장의 울 코트 하나로 겨울 아침이 단정해집니다.' }, { img: ex('edit-dress'), t: '플리츠 원피스와 카디건', s: '잔잔한 주름 원피스에 크림 카디건을 걸쳐 실내에서도 따뜻하게.' }] } },
        { t: 'products', look: 'grid', opt: { cols: 3, badge: false }, d: { title: '컬렉션 상품', items: pr('f1', 'f2', 'f3', 'f4', 'f5') } },
      ],
      foot: [
        { t: 'cta', look: 'wide', d: { btn: '컬렉션 전체 보기', link: null } },
        { t: 'notes', look: 'fold', d: { items: ['모델 착용 사진은 실제 색과 조금 다를 수 있습니다.'] } },
      ],
    },
  },
  {
    id: 'seasonoff', kind: '시즌 오프', biz: 'fashion', name: '소요웨어 시즌 오프', frame: 'single', moods: ['minimal', 'strong', 'natural'],
    sample: { from: '2026-12-26', to: '2027-01-04', discount: 40 },
    blocks: {
      head: [
        { t: 'notice', look: 'bar', d: { text: '시즌 오프 · 두 벌 이상 10% 추가' } },
        { t: 'hero', look: 'bignum', d: { kicker: '소요웨어 시즌 오프', big: '최대 {discount}%', sub: '{period}', btn: '상품 보기', link: null } },
      ],
      pin: [],
      body: [
        { t: 'countdown', look: 'date', d: { title: '남은 시간' } },
        { t: 'coupon', look: 'one', d: { title: '추가 쿠폰', items: [{ amt: '10%', cond: '두 벌 이상 구매 시' }], link: null } },
        { t: 'products', look: 'grid', opt: { cols: 5, badge: true }, d: { title: '시즌 오프 상품', items: pr('f1', 'f2', 'f3', 'f4', 'f5') } },
      ],
      foot: [
        { t: 'notes', look: 'fold', d: { items: ['시즌 오프 상품은 교환만 되고 반품은 되지 않습니다.', '추가 쿠폰은 두 벌 이상 담았을 때 적용됩니다.'] } },
      ],
    },
  },
  {
    id: 'ranking', kind: '순위', biz: 'fashion', name: '소요웨어 이번 주 순위', frame: 'split', moods: ['strong', 'minimal', 'editorial'],
    sample: { from: '2026-12-21', to: '2026-12-27', discount: 40 },
    blocks: {
      head: [
        { t: 'notice', look: 'bar', d: { text: '이번 주 순위 상품 최대 40%' } },
        { t: 'hero', look: 'bignum', d: { kicker: '소요웨어 이번 주 인기', big: '1위 ~ 5위', sub: '가장 많이 담긴 다섯 벌', btn: '1위 상품 보기', link: null } },
      ],
      pin: [
        { t: 'photo', look: 'tall', d: { img: ex('rank-pin'), cap: '이번 주 1위 · 울 크루넥 니트' } },
      ],
      body: [
        { t: 'rank', look: 'top2', opt: { count: 5 }, d: { title: '이번 주 순위', items: pr('f1', 'f3', 'f2', 'f4', 'f5') } },
        { t: 'coupon', look: 'multi', d: { title: '순위 상품 쿠폰', items: [{ amt: '10%', cond: '순위 상품 전용' }, { amt: '무료 배송', cond: '두 벌 이상' }], link: null } },
      ],
      foot: [
        { t: 'notes', look: 'fold', d: { items: ['순위는 지난 7일 동안 장바구니에 담긴 수로 정했습니다.', '쿠폰은 순위 상품에만 쓸 수 있습니다.'] } },
      ],
    },
  },
  {
    id: 'member', kind: '회원 혜택', biz: 'fashion', name: '소요웨어 멤버스 데이', frame: 'split', moods: ['natural', 'editorial', 'minimal'],
    sample: { from: '2026-12-19', to: '2026-12-21', discount: 10 },
    blocks: {
      head: [
        { t: 'hero', look: 'overlay', opt: { full: true }, d: { tone: 'dark', pos: 'top', focus: '50% 58%', img: ex('member-pin'), kicker: '소요웨어 멤버스 데이', big: '회원만 누리는 사흘', sub: '{period}', btn: '회원 혜택 받기', link: null } },
      ],
      pin: [
        { t: 'video', look: 'solo', d: { video: ex('fashion-soyo'), lines: soyoLines } },
      ],
      body: [
        { t: 'benefit', look: 'three', d: { title: '회원 혜택', items: [{ big: '{discount}%', t: '회원 전용 할인', s: '사흘 동안 전 상품' }, { big: '무료', t: '교환 · 반품 배송', s: '회원이면 언제나' }, { big: '두 배', t: '적립금', s: '이번 사흘 결제분' }] } },
        { t: 'coupon', look: 'multi', d: { title: '회원 쿠폰', items: [{ amt: '10%', cond: '회원 전용' }, { amt: '5,000원', cond: '10만 원 이상' }], link: null } },
        { t: 'products', look: 'grid', opt: { cols: 3, badge: false }, d: { title: '회원 추천', items: pr('f1', 'f3', 'f5') } },
      ],
      foot: [
        { t: 'join', look: 'card', d: { t: '겨울 룰렛 이벤트', s: '회원이면 하루 한 번 돌릴 수 있어요', btn: '참여하기', link: null } },
        { t: 'consent', look: 'band', d: { text: '알림을 받으면 다음 멤버스 데이를 먼저 알려 드려요.', btn: '알림 받기', link: null } },
        { t: 'notes', look: 'fold', d: { items: ['회원 혜택은 로그인한 회원에게만 적용됩니다.', '적립금 두 배는 사흘 동안 결제한 금액에 적용됩니다.'] } },
      ],
    },
  },
];
export const epTemplateOf = (id: unknown) => EP_TEMPLATES.find((t) => t.id === id) || null;

/** 업종 기본 추천 셋(한 줄 읽기 실패 · 빈 답 때 · §6-1) */
export const EP_DEFAULT_PICKS: Record<'beauty' | 'fashion', string[]> = {
  beauty: ['bigsale', 'launch', 'oneplus'],
  fashion: ['seasonoff', 'editorial', 'ranking'],
};
