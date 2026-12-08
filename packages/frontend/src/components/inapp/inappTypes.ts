/**
 * ★ 1208 C181 인앱 유형표 CT(설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md §2-6 · §2-7)
 * 화면(입구 카드 · 유형 창) · 마법사(질문) · 편집기 시작 상태(seedOf)가 이 표 하나를 읽는다.
 * ⛔ 혜택 지어내기 0 = 빈 혜택은 BENEFIT_SLOT(게시 점검이 막음) · 빈 사진 = 포스터 계열만 빈 칸 · 그 밖 유형은 그림 자리 0 · 예시 그림 · 글은 미리보기에만.
 * 마법사는 저장 · 과금 0 — 시작 상태만 만들고 저장 · 게시 · 과금은 지금 편집기 흐름 그대로.
 */
import { localInputToIso } from '../DateTimeField';
import { inAppDeadlineText } from './legacy-app-view';
import { designForKey, duplicateSlide, defaultMediaAspect, MAX_SLIDES } from './inappSlides';
import { BENEFIT_SLOT } from './inappStarters';
import type { PickedMallProduct } from '../dm/MallProductPickerModal';
import type { InAppMineStatus } from '../make/hub/HubCards';

export type InAppChannel = 'web' | 'app';
export type InAppTypeKey = 'slides' | 'posters' | 'event' | 'link' | 'picks' | 'cart' | 'welcome' | 'fab';
export type InAppGroupKey = 'notice' | 'benefit' | 'product' | 'keep';
/** 마법사 질문(설계서 §2-7 표) */
export type InAppQuestion = 'count' | 'photos' | 'posters' | 'photos1' | 'copy' | 'link' | 'link1' | 'benefit' | 'line' | 'line2' | 'products' | 'when' | 'when2';
export const INAPP_QUESTIONS: readonly InAppQuestion[] = ['count', 'photos', 'posters', 'photos1', 'copy', 'link', 'link1', 'benefit', 'line', 'line2', 'products', 'when', 'when2'];

export interface InAppTypeDef {
  k: InAppTypeKey; g: InAppGroupKey; name: string; sum: string;
  /** 꼬리표(n = 강조 · w = 주의) · 채널 꼬리표는 channels 로 붙인다 */
  tags: ReadonlyArray<readonly ['' | 'n' | 'w', string]>;
  channels: readonly InAppChannel[];
  q: readonly InAppQuestion[];
  /** 개수 질문이 있는 유형만 */
  cnt?: { min: number; max: number; def: number; unit: string; ask: string };
}

export const INAPP_TYPES: readonly InAppTypeDef[] = [
  { k: 'slides', g: 'notice', name: '슬라이드형', sum: '이벤트 여러 개를 한 창에서 좌우로 넘겨 보여 줘요', tags: [['n', '이벤트 2 ~ 5개']], channels: ['web', 'app'], q: ['count', 'photos', 'copy', 'link', 'when'], cnt: { min: 2, max: 5, def: 3, unit: '개', ask: '슬라이드에 들어갈 이벤트가 몇 가지인가요?' } },
  { k: 'posters', g: 'notice', name: '포스터형', sum: '이미지 스튜디오에서 만든 포스터를 크게 띄워요', tags: [['n', '포스터 1 ~ 5장']], channels: ['web', 'app'], q: ['count', 'posters', 'copy', 'link', 'when'], cnt: { min: 1, max: 5, def: 2, unit: '장', ask: '포스터를 몇 장 띄울까요?' } },
  { k: 'event', g: 'benefit', name: '이벤트형', sum: '혜택 · 기간을 한 장에 · 버튼 하나로 참여', tags: [['', '남은 시간(웹)']], channels: ['web', 'app'], q: ['benefit', 'photos1', 'link1', 'when'] },
  { k: 'link', g: 'notice', name: '링크형', sum: '한 줄 안내와 버튼 하나로 보낼 페이지로 데려가요', tags: [['', '구석 카드 · 아래 시트']], channels: ['web', 'app'], q: ['line', 'link1', 'when'] },
  { k: 'picks', g: 'product', name: '상품 추천형', sum: '지금 팔고 싶은 상품을 카드로 모아 보여 줘요', tags: [['n', '상품 2 ~ 4개']], channels: ['web'], q: ['count', 'products', 'when'], cnt: { min: 2, max: 4, def: 3, unit: '개', ask: '상품을 몇 개 보여 줄까요?' } },
  { k: 'cart', g: 'keep', name: '장바구니 붙잡기형', sum: '장바구니를 보거나 나가려 할 때 혜택으로 붙잡아요', tags: [['w', '자사몰 연결 필요']], channels: ['web'], q: ['benefit', 'when2'] },
  { k: 'welcome', g: 'keep', name: '이름 불러 환영형', sum: '들어온 고객에게 이름을 부르며 인사해요', tags: [['', '이름 자동']], channels: ['web', 'app'], q: ['benefit', 'photos1', 'link1'] },
  { k: 'fab', g: 'benefit', name: '떠 있는 버튼형', sum: '화면 구석 버튼으로 쿠폰 · 기획전 입구를 늘 열어 둬요', tags: [['', '쇼핑을 가리지 않음']], channels: ['web'], q: ['line2', 'link'] },
];
export const INAPP_GROUPS: ReadonlyArray<readonly ['all' | InAppGroupKey, string]> = [['all', '전체'], ['notice', '알리기'], ['benefit', '혜택'], ['product', '상품'], ['keep', '붙잡기']];
export const inappTypeOf = (k: InAppTypeKey): InAppTypeDef => INAPP_TYPES.find((t) => t.k === k) ?? INAPP_TYPES[0];
/** 채널 꼬리표(웹 · 앱 / 웹) */
export const inappChannelTag = (t: InAppTypeDef) => (t.channels.includes('app') ? '웹 · 앱' : '웹');

/** 띄우는 때 → 트리거(편집기 트리거 칸과 같은 키) · when2 = 뒤 둘 */
export type InAppWhenKey = 'load' | 'stay' | 'scroll' | 'cart' | 'exit';
export const INAPP_WHEN: ReadonlyArray<{ k: InAppWhenKey; label: string; event: string; cond: Record<string, any> }> = [
  { k: 'load', label: '들어오자마자', event: 'page_load', cond: { event: 'page_load' } },
  { k: 'stay', label: '10초 머문 뒤', event: 'time_on_page', cond: { event: 'time_on_page', time_on_page_seconds: 10 } },
  { k: 'scroll', label: '절반 내렸을 때', event: 'scroll', cond: { event: 'scroll', scroll_percent: 50 } },
  { k: 'cart', label: '장바구니 볼 때', event: 'cart_view', cond: { event: 'cart_view' } },
  { k: 'exit', label: '나가려 할 때', event: 'exit_intent', cond: { event: 'exit_intent' } },
];
export const inappWhenList = (q: 'when' | 'when2') => (q === 'when2' ? INAPP_WHEN.filter((w) => w.k === 'cart' || w.k === 'exit') : INAPP_WHEN);

/** 마법사 답(빈 값 = 건너뜀 · photos1 = photos[0] · link1 = links[0] + linkLabel · line2 = line(버튼 글) + lineSub(설명)) */
export interface InAppAnswers {
  count: number;
  photos: string[];
  copy: string[];
  links: string[];
  linkLabel: string;
  benefit: string;
  /** 이벤트형 끝나는 때(datetime-local · 브라우저 시계 · 편집기와 같은 칸 뜻) */
  endLocal: string;
  line: string;
  lineSub: string;
  products: PickedMallProduct[];
  when: InAppWhenKey;
}
export function emptyAnswers(k: InAppTypeKey): InAppAnswers {
  const t = inappTypeOf(k);
  return {
    count: t.cnt?.def ?? 1, photos: [], copy: [], links: [], linkLabel: '', benefit: '', endLocal: '', line: '', lineSub: '',
    products: [], when: t.q.includes('when2') ? 'cart' : 'load',
  };
}
/** 이 유형의 장 · 칸 수(개수 질문이 없으면 1) */
export const inappSlotCount = (k: InAppTypeKey, a: InAppAnswers) => {
  const c = inappTypeOf(k).cnt;
  return c ? Math.min(c.max, MAX_SLIDES, Math.max(c.min, Math.round(a.count) || c.def)) : 1;
};
/** 건너뛸 수 없는 질문이 비었는가(글 · 상품 = 필수 · 「다음」 잠김) */
export function inappAnswerMissing(k: InAppTypeKey, q: InAppQuestion, a: InAppAnswers): boolean {
  const n = inappSlotCount(k, a);
  if (q === 'copy') return Array.from({ length: n }, (_, i) => (a.copy[i] || '').trim()).some((s) => !s);
  if (q === 'line' || q === 'line2') return !a.line.trim() || !a.lineSub.trim();
  if (q === 'products') return a.products.length < n;
  return false;
}

/** 자사몰 상품 → 인앱 상품 블록(이름 · 그림 · 가격 · 할인가 · 상품 주소) */
export const inappProductBlockOf = (p: PickedMallProduct) => ({
  type: 'product', name: p.name, image: p.imageUrl || '',
  ...(p.price > 0 ? { price: p.price } : {}),
  ...(p.salePrice > 0 && p.salePrice < p.price ? { discount_price: p.salePrice } : {}),
  link_url: p.productUrl || '',
});

/** 끝나는 때 칸 → ISO · 마감 글자(편집기와 같은 변환 localInputToIso · 서버 · 레거시 앱과 같은 글자 inAppDeadlineText · 시작 상태와 미리보기가 같이 씀) */
export function inappEndOf(endLocal: string): { iso: string; deadline: string | null } {
  const iso = localInputToIso(endLocal);
  return { iso, deadline: iso ? inAppDeadlineText(iso) : null };
}

const flatButton = (label: string, url: string) => ({ id: 'btn_primary', label, action_url: url, style: 'primary' as const, background_color: '#4f46e5', text_color: '#ffffff' });

/**
 * 답 → 편집기 시작 상태(설계서 §2-7 유형표 그대로). 호출부 = `{ ...EMPTY_FORM, ...seedOf(…), channel, status: 'paused' }`.
 * 공통 = 하루 1회(환영형 = 세션당 1회) · 앱 = 트리거 칸 없음(편집기가 앱 = 실행 시로 고정).
 */
export function seedOf(k: InAppTypeKey, a: InAppAnswers, ch: InAppChannel): Record<string, any> {
  const n = inappSlotCount(k, a);
  const app = ch === 'app';
  const photo = (i: number) => (a.photos[i] || '').trim();
  const link = (i: number) => (a.links[i] || '').trim();
  const copy = (i: number) => (a.copy[i] || '').trim();
  const benefit = a.benefit.trim() || BENEFIT_SLOT;
  const label = a.linkLabel.trim() || '자세히 보기';
  const w = INAPP_WHEN.find((x) => x.k === a.when) ?? INAPP_WHEN[0];
  const base: Record<string, any> = {
    display_frequency: k === 'welcome' ? 'once_per_session' : 'once_per_day',
    ...(app ? {} : { trigger_event: w.event, trigger_conditions: { ...w.cond } }),
  };
  const idx = Array.from({ length: n }, (_, i) => i);
  switch (k) {
    case 'slides':
      return {
        ...base, template: 'full_image', design: { dismiss_mode: 'snooze_day' },
        slides_ws: idx.map((i) => ({ ...duplicateSlide(undefined, 'overlay', null), image_url: photo(i), title: copy(i), cta: { label: '자세히 보기', action_url: link(i) }, link_url: link(i) })),
      };
    case 'posters':
      return {
        ...base, template: 'full_image', design: designForKey('baked_sheet', { dismiss_mode: 'snooze_day' }),
        slides_ws: idx.map((i) => ({ ...duplicateSlide(undefined, 'overlay', null), image_url: photo(i), title: copy(i), link_url: link(i) })),
      };
    case 'event': {
      const { iso, deadline } = inappEndOf(a.endLocal);
      const body = deadline ? `${deadline}까지` : benefit;
      const flat = {
        ...base, template: 'center_modal', badge_text: 'EVENT', title: benefit, body,
        ...(photo(0) ? { image_url: photo(0) } : {}),
        buttons: [flatButton(label, link(0))],
        ...(iso ? { endAt: iso, end_at: iso } : {}),
      };
      if (app) return flat;
      return {
        ...flat,
        content_blocks: [
          ...(photo(0) ? [{ type: 'media', variant: 'image', url: photo(0), aspect: defaultMediaAspect('center_modal') }] : []),
          { type: 'eyebrow', text: 'EVENT', tone: 'accent' },
          { type: 'headline', text: benefit, size: 'lg' },
          { type: 'body', text: body },
          ...(iso ? [{ type: 'countdown', ends_at: iso, label: '마감까지' }] : []),
          { type: 'cta_group', layout: 'stack', buttons: [{ id: 'btn_primary', label, action_url: link(0), style: 'primary' }] },
        ],
      };
    }
    case 'link':
      return { ...base, template: app ? 'bottom_banner' : 'slide_in', title: a.line.trim(), body: a.lineSub.trim(), buttons: [flatButton(label, link(0))] };
    case 'picks':
      return {
        ...base, template: 'center_modal', badge_text: 'PICK', title: '이번 주 추천', body: '이번 주 추천',
        content_blocks: [
          { type: 'eyebrow', text: 'PICK', tone: 'accent' },
          { type: 'headline', text: '이번 주 추천', size: 'lg' },
          ...a.products.slice(0, n).map(inappProductBlockOf),
        ],
      };
    case 'cart':
      return { ...base, template: 'slide_in', title: '장바구니에 담아 두신 상품이 있어요', body: benefit, buttons: [flatButton('장바구니 보기', '/order/basket.html')] };
    case 'welcome':
      return {
        ...base, template: 'center_modal', badge_text: 'WELCOME', title: '%이름%님, 반가워요', body: `들러 주셔서 고마워요\n${benefit}`,
        ...(photo(0) ? { image_url: photo(0) } : {}),
        buttons: [flatButton(label, link(0))],
      };
    case 'fab':
      return { ...base, template: 'floating_button', title: a.line.trim(), body: a.lineSub.trim(), buttons: [flatButton(a.line.trim(), link(0))] };
  }
}

/** 만든 인앱 상태 판정 한 곳 = active → 켜짐 · archived → 보관함 · paused + 게시 과금 이력 → 멈춤 · paused + 이력 없음 → 초안(채널 목록 · 거름과 같은 규칙) */
export function inappChipStatus(m: { status?: string | null; publish_charged?: boolean | null }): InAppMineStatus {
  if (m.status === 'active') return 'on';
  if (m.status === 'archived') return 'archived';
  return m.publish_charged ? 'paused' : 'draft';
}
