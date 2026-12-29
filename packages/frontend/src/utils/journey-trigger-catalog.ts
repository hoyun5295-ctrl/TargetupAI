/**
 * 여정 트리거 카탈로그 + 알림톡 템플릿 호환 판정 (2026-07-28)
 *
 * 왜 있나
 *   정보 알림 빌더가 거래 4종만 열어두고 있었다. 그런데 백엔드
 *   `journey-target-extractor.ts`의 switch는 8종을 이미 처리한다 — 못 만든 게 아니라 안 연 것이다.
 *   가입 환영·포인트 소멸 안내 같은 전형적인 정보성 알림톡을 여정으로 만들 수 없었던 원인이 여기다.
 *   (2026-07-27 박성용 접수 "신규회원에게 알림톡 1회 발송"이 이 벽에 부딪힌 건이다)
 *
 * 호환 판정이 왜 필요한가 — 백엔드 실측
 *   알림톡 `#{주문번호}` 같은 **이벤트 변수**는 진입 시점 `entry_event_properties`로만 채워진다.
 *   그 properties를 싣는 트리거는 4종뿐이다:
 *     · cdp.purchase / cdp.reservation_created / custom_order_shipped
 *         → journey-cdp-cursor.ts `resolveCdpCursorEventName` 커서 경로
 *     · cdp.cart_abandon
 *         → journey-trigger-watcher.ts:167 `selectCartAbandonProperties` 전용 경로
 *   나머지 4종(가입·휴면·생일·포인트소멸)은 `enqueueCandidates(j, ids)`로 properties 없이 진입한다.
 *   따라서 이벤트 변수가 든 템플릿을 그 4종에 붙이면 **치환이 빈 채로 발송된다.**
 *
 *   이건 AI 판단에 맡길 문제가 아니라 규칙으로 100% 갈린다. 그래서 순수 함수로 둔다.
 */

/** 진입 시점 이벤트 properties를 실어주는 트리거 — 백엔드 두 경로(커서 + 장바구니 전용)와 1:1. */
export const TRIGGERS_WITH_EVENT_PROPS = [
  'cdp.purchase',
  'purchase.first',
  'customer.dormant_return',
  'purchase.product',
  'cdp.reservation_created',
  'custom_order_shipped',
  // ★ 2026-12-05 C178 카페24 주문 · CS 알림(커서 경로 · 진입 사건 속성 = 판정 CT 속성 이름)
  'custom_order_paid',
  'custom_order_deposit_pending',
  'custom_order_return_requested',
  'custom_order_refunded',
  'custom_restock_interest',
  'custom_member_joined',   // ★ C178 D6 가입 즉시
  'cdp.cart_abandon',
  'cdp.order_unpaid',   // ★ 1229 C217 결제 안 한 주문(그 주문의 상품 · 금액 = entryPropsFor)
] as const;

export type TriggerGroup = 'tx' | 'lifecycle';

/** ★ 2026-09-29 여정 V2 — 생애 지도 레인. 백엔드 계약 `TriggerContract.lane` 미러(parity 고정). */
export type JourneyLane = 'signup' | 'first_purchase' | 'repurchase' | 'product' | 'winback' | 'moment' | 'standing';

export interface TriggerDef {
  key: string;
  triggerEvent: string;
  /** 여정 템플릿 코드 — 백엔드 journey-builder가 기대하는 값. */
  templateCode: 'repeat' | 'reservation' | 'cart' | 'custom';
  group: TriggerGroup;
  label: string;
  desc: string;
  /** 이 트리거가 채워주는 이벤트 변수(라벨) — 템플릿 호환 판정 기준. */
  eventFields: { key: string; label: string }[];
  /** 트리거 기본 필터 — 백엔드 extractor가 읽는 키만 넣는다(실측 확정). */
  filters: Record<string, any>;
  /** 자사몰 연동이 있어야 발생하는 이벤트인가. */
  gated?: boolean;
  /** 사용자가 값을 넣어야 대상이 정해지는 트리거(기본값을 지어내지 않는다). */
  /**
   * 사용자가 값을 넣어야 대상이 정해지는 트리거(기본값을 지어내지 않는다).
   * ★ 2026-09-30 V2 3차 'product_pick' = 상품 고르기 창에서만 만든다 — 정보 알림 빌더 · 다음 수 카드 · AI 추천 후보에서 뺀다(PICKER_TRIGGERS).
   */
  requiresConfig?: 'points_min' | 'product_pick';
  /**
   * ★ 2026-08-08 이어달리기 — 이 여정의 목표가 이뤄진 고객을 받는 다음 트리거(key 축).
   * 백엔드 계약 `TriggerContract.nextEvents`의 미러다. parity 테스트가 둘의 1:1을 고정한다.
   */
  nextKeys?: string[];
  /**
   * ★ 2026-08-08 — 같은 사건 하나로 함께 발화하는 트리거(key 축). 백엔드 `overlapEvents` 미러.
   * 막지 않고 화면이 알린다 — 한 번의 구매에 두 통이 나가는 것을 사용자가 알고 켜야 한다.
   */
  overlapKeys?: string[];
  /** ★ 2026-09-29 V2 — 같은 구매 스트림이지만 자격이 배타인 트리거(key 축). 백엔드 `exclusiveEvents` 미러. */
  exclusiveKeys?: string[];
  /** ★ 2026-09-29 V2 — 생애 지도 레인. 백엔드 `lane` 미러. */
  lane: JourneyLane;
}

/**
 * 백엔드 `selectJourneyTargetCustomerIds` switch가 실제로 대상을 뽑는 8종.
 * 여기 없는 값은 백엔드가 `default: return []`로 조용히 0건이 된다 — 임의로 늘리지 않는다.
 */
export const TRIGGER_EVENTS: TriggerDef[] = [
  // ── 거래가 일어날 때 (이벤트 properties 있음) ──
  {
    key: 'purchase', triggerEvent: 'cdp.purchase', templateCode: 'repeat', group: 'tx', lane: 'repurchase',
    label: '주문 완료', desc: '구매가 일어나면',
    eventFields: [{ key: 'order_no', label: '주문번호' }, { key: 'product_name', label: '상품명' }, { key: 'total_amount', label: '결제금액' }],
    filters: {},
    nextKeys: ['product'],   // ★ 0930 V2 3차 — 다음 구매가 고른 상품이면 상품 재구매 여정이 이어받는다
    overlapKeys: ['dormant_return', 'first_purchase', 'product'],   // 같은 구매 한 번에 둘 다 발화한다(★ 0929 첫 구매 · 0930 상품 쌍 추가)
  },
  // ★ §13-5 (2026-08-02) — 배열 순서 = 화면 표시 순서다(소비처가 group으로 거르고 그대로 그린다).
  //   신규 5종이 뒤에 붙어 묻히던 것을 자주 쓰는 순서로 다시 놓았다. 구매 계열끼리 이웃하게 둔다.
  //   ⛔ `purchase`는 첫 자리를 유지한다 — 소비처가 TRIGGER_EVENTS[0]을 기본값으로 쓴다.
  {
    key: 'first_purchase', triggerEvent: 'purchase.first', templateCode: 'repeat', group: 'tx', lane: 'first_purchase',
    label: '첫 구매', desc: '생애 첫 구매가 일어나면',
    eventFields: [{ key: 'product_name', label: '상품명' }, { key: 'total_amount', label: '결제금액' }, { key: 'store_name', label: '매장명' }],
    filters: {},
    nextKeys: ['purchase', 'product'],   // 두 번째 구매 = 재구매(고른 상품이면 상품 재구매)
    overlapKeys: ['purchase', 'product'],          // ★ 0929 첫 구매 1건은 주문 완료도 함께 발화한다(0930 상품 구매도)
    exclusiveKeys: ['dormant_return'],  // 이전 구매 0건 vs 있음 — 한 구매로 둘 다 발화하지 않는다
  },
  {
    key: 'dormant_return', triggerEvent: 'customer.dormant_return', templateCode: 'repeat', group: 'tx', lane: 'winback',
    label: '휴면 복귀', desc: '오래 쉬었다가 다시 구매하면',
    eventFields: [{ key: 'product_name', label: '상품명' }, { key: 'total_amount', label: '결제금액' }, { key: 'store_name', label: '매장명' }],
    filters: { dormant_days: 30 },   // 복귀 판정 기준(직전 구매와의 간격) — 백엔드 기본값과 동일
    nextKeys: ['purchase'],          // ★ 2026-10-20 V.3 D5 — 돌아온 고객의 다음 구매 = 단골 재구매(주문 완료)
    overlapKeys: ['purchase', 'product'],       // 같은 구매 한 번에 둘 다 발화한다
    exclusiveKeys: ['first_purchase'],
  },
  // ★ 2026-09-30 여정 V2 3차 — 상품 재구매. 상품은 여정 지도의 상품 고르기 창에서만 고른다(관측 목록 · 직접 입력 없음).
  {
    key: 'product', triggerEvent: 'purchase.product', templateCode: 'repeat', group: 'tx', lane: 'product',
    label: '상품 구매', desc: '고른 상품을 사면',
    eventFields: [{ key: 'product_name', label: '상품명' }, { key: 'total_amount', label: '결제금액' }],
    filters: {},
    requiresConfig: 'product_pick',
    overlapKeys: ['purchase', 'first_purchase', 'dormant_return'],
  },
  {
    key: 'cart', triggerEvent: 'cdp.cart_abandon', templateCode: 'cart', group: 'tx', lane: 'moment',
    label: '장바구니', desc: '장바구니에 담기면',
    eventFields: [{ key: 'product_name', label: '상품명' }],
    filters: { abandon_hours: 24 },
  },
  {
    key: 'browse', triggerEvent: 'cdp.browse_no_purchase', templateCode: 'cart', group: 'tx', lane: 'moment',
    label: '조회 후 미구매', desc: '상품을 보고 구매하지 않으면',
    eventFields: [],
    filters: { browse_days: 3 },   // 백엔드 기본값과 동일(journey-target-extractor)
    gated: true,   // product_view는 자사몰 연동이 있어야 발생한다(Codex 지적 수용)
  },
  // ★ 2026-12-29 C217 — 결제 안 한 주문(기다리는 시간 = 장바구니와 같은 칸 abandon_hours · 백엔드 기본값과 같은 1시간)
  {
    key: 'unpaid', triggerEvent: 'cdp.order_unpaid', templateCode: 'cart', group: 'tx', lane: 'moment',
    label: '결제 안 한 주문', desc: '주문하고 결제하지 않으면',
    eventFields: [{ key: 'product_name', label: '상품명' }, { key: 'order_amount', label: '주문금액' }],
    filters: { abandon_hours: 1 }, gated: true,
  },
  {
    key: 'shipped', triggerEvent: 'custom_order_shipped', templateCode: 'cart', group: 'tx', lane: 'moment',
    label: '배송 시작', desc: '배송이 시작되면',
    eventFields: [{ key: 'tracking_no', label: '운송장번호' }, { key: 'carrier', label: '택배사' }],
    filters: {}, gated: true,
  },
  // ★ 2026-12-05 C178 카페24 주문 · CS 알림(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-4 · 변수 key = 판정 CT cafe24-order-signal 속성 이름)
  {
    key: 'paid', triggerEvent: 'custom_order_paid', templateCode: 'cart', group: 'tx', lane: 'moment',
    label: '결제 완료', desc: '주문 결제가 끝나면',
    eventFields: [{ key: 'order_id', label: '주문번호' }, { key: 'product_name', label: '상품명' }, { key: 'order_amount', label: '결제금액' }, { key: 'payment_method', label: '결제수단' }],
    filters: {}, gated: true,
  },
  {
    key: 'deposit', triggerEvent: 'custom_order_deposit_pending', templateCode: 'cart', group: 'tx', lane: 'moment',
    label: '입금 안내', desc: '무통장 · 가상계좌 주문이 들어오면',
    eventFields: [
      { key: 'order_id', label: '주문번호' }, { key: 'product_name', label: '상품명' }, { key: 'order_amount', label: '결제금액' },
      { key: 'bank_name', label: '은행' }, { key: 'bank_account_no', label: '계좌번호' }, { key: 'account_holder', label: '예금주' }, { key: 'depositor', label: '입금자명' },
    ],
    filters: {}, gated: true,
  },
  {
    key: 'return_request', triggerEvent: 'custom_order_return_requested', templateCode: 'cart', group: 'tx', lane: 'moment',
    label: '반품 신청', desc: '반품 신청이 들어오면',
    eventFields: [{ key: 'order_id', label: '주문번호' }, { key: 'product_name', label: '상품명' }, { key: 'claim_reason', label: '반품 사유' }],
    filters: {}, gated: true,
  },
  {
    key: 'refunded', triggerEvent: 'custom_order_refunded', templateCode: 'cart', group: 'tx', lane: 'moment',
    label: '환불 완료', desc: '환불이 끝나면',
    eventFields: [{ key: 'order_id', label: '주문번호' }, { key: 'product_name', label: '상품명' }, { key: 'refund_amount', label: '환불금액' }],
    filters: {}, gated: true,
  },
  {
    key: 'restock_interest', triggerEvent: 'custom_restock_interest', templateCode: 'cart', group: 'tx', lane: 'moment',
    label: '관심 상품 재입고', desc: '관심 보인 상품이 다시 입고되면',
    eventFields: [{ key: 'product_name', label: '상품명' }, { key: 'product_url', label: '상품 주소' }],
    filters: {}, gated: true,
  },
  // ★ 2026-12-05 C178 D6 가입 즉시(90032 가입 원문 · 회원마다 한 번 · 신규 가입(하루 묶음)과 별개)
  {
    key: 'member_joined', triggerEvent: 'custom_member_joined', templateCode: 'custom', group: 'tx', lane: 'moment',
    label: '가입 즉시', desc: '쇼핑몰에 회원이 가입하면 바로',
    eventFields: [],
    filters: {}, gated: true,
  },
  {
    key: 'reservation', triggerEvent: 'cdp.reservation_created', templateCode: 'reservation', group: 'tx', lane: 'moment',
    label: '예약 확인', desc: '예약이 등록되면',
    eventFields: [{ key: 'reservation_no', label: '예약번호' }, { key: 'reservation_date', label: '예약일시' }],
    filters: {},
  },
  // ── 고객 상태가 바뀔 때 (이벤트 properties 없음 — 고객 변수만 쓸 수 있다) ──
  {
    key: 'signup', triggerEvent: 'customer.created', templateCode: 'custom', group: 'lifecycle', lane: 'signup',
    label: '신규 가입', desc: '회원이 가입하면',
    eventFields: [],
    filters: {},
    nextKeys: ['first_purchase'],   // 신규 고객의 구매 = 생애 첫 구매
  },
  {
    key: 'birthday', triggerEvent: 'customer.birthday_approaching', templateCode: 'custom', group: 'lifecycle', lane: 'moment',
    label: '생일 D-7', desc: '생일이 다가오면',
    eventFields: [],
    filters: { days_before: 7 },     // 백엔드 기본값과 동일
  },
  {
    key: 'dormant', triggerEvent: 'customer.dormant', templateCode: 'custom', group: 'lifecycle', lane: 'winback',
    label: '휴면 전환', desc: '한동안 구매가 없으면',
    eventFields: [],
    filters: { dormant_days: 30 },   // 백엔드 기본값과 동일(journey-target-extractor)
    nextKeys: ['dormant_return'],    // 휴면 중 구매 = 복귀
  },
  {
    key: 'cycle_lapsed', triggerEvent: 'customer.cycle_lapsed', templateCode: 'custom', group: 'lifecycle', lane: 'winback',
    label: '구매 주기 이탈', desc: '평소 구매 주기를 넘기면',
    eventFields: [],
    filters: { cycle_factor: 1.5 },   // 평균 구매 간격 × 계수 — 백엔드 기본값과 동일
  },
  {
    key: 'grade', triggerEvent: 'customer.grade_changed', templateCode: 'custom', group: 'lifecycle', lane: 'moment',
    label: '등급 상승', desc: '회원 등급이 올라가면',
    eventFields: [],
    filters: {},
  },
  {
    key: 'points', triggerEvent: 'customer.points_expiring', templateCode: 'custom', group: 'lifecycle', lane: 'moment',
    label: '포인트 소멸 임박', desc: '보유 포인트가 사라지기 전에',
    eventFields: [],
    // points_min 기본값은 백엔드가 0이라 그대로 열면 사실상 전원이 대상이 된다.
    // 숫자를 여기서 지어내지 않고 사용자에게 받는다.
    filters: { inactive_days: 180 }, // 백엔드 기본값과 동일
    requiresConfig: 'points_min',
  },
];

/** ★ 2026-09-30 V2 3차 — 목록에서 바로 고를 수 있는 트리거(상품 고르기 창 전용 트리거 제외). 고르기 화면 · AI 추천 후보는 이 목록만. */
export const PICKER_TRIGGERS: TriggerDef[] = TRIGGER_EVENTS.filter((t) => t.requiresConfig !== 'product_pick');

/** ★ 2026-12-29 C221 — 송장번호 없이 오는 배송 시작 사건이 실을 수 있는 값(백엔드 woocommerce-core wooShippedSignal 의 속성 이름) */
const SHIPPED_WITHOUT_TRACKING = [
  { key: 'order_id', label: '주문번호' }, { key: 'product_name', label: '상품명' }, { key: 'order_amount', label: '주문금액' }, { key: 'carrier', label: '택배사' },
];

/**
 * ★ 2026-12-29 C221 — 이 회사에서 그 시작 시점이 채워 주는 값. 배송 시작만 회사마다 다르다:
 *   shippedKeys = 그 회사 배송 사건이 실제로 싣는 칸(백엔드 shippedEventKeys) · 못 읽었거나 비었거나 송장번호가 있으면 목록 그대로.
 */
export function eventFieldsOf(t: TriggerDef, shippedKeys: string[] | null): TriggerDef['eventFields'] {
  if (t.key !== 'shipped' || !shippedKeys?.length || shippedKeys.includes('tracking_no')) return t.eventFields;
  return SHIPPED_WITHOUT_TRACKING.filter((f) => shippedKeys.includes(f.key));
}

/**
 * ★ 2026-12-29 C221 — 템플릿 변수 이름이 가리키는 그 시점의 칸(호환 판정 · 변수 잇기가 같이 쓴다). 이름 = 라벨(주문번호) 또는 칸 열쇠(order_no) =
 *   템플릿을 고를 때 자동으로 잇는 규칙(AlimtalkChannelPanel)과 같다. 열쇠가 시점마다 달라도 라벨이 같으면 같은 값이다(order_no · order_id = 주문번호).
 *   store_name 은 고객 칸에도 있어 열쇠로는 보지 않는다(고객 값으로 잇는다).
 */
function eventFieldFor(name: string, fields: TriggerDef['eventFields']): TriggerDef['eventFields'][number] | undefined {
  if (name === 'store_name') return undefined;
  const labels = TRIGGER_EVENTS.flatMap((t) => t.eventFields).filter((f) => f.key === name).map((f) => f.label);
  return fields.find((f) => f.key === name || f.label === name) || fields.find((f) => labels.includes(f.label));
}

/**
 * ★ 2026-12-29 C221 — 알림톡 변수를 고른 시작 시점의 칸에 잇는다. 템플릿을 고를 때 이어 둔 칸은 그때의 시작 시점 것이라
 *   시점을 바꾸면 비거나 다른 칸을 가리킨다(주문 완료의 주문번호 = order_no · 배송 시작 = order_id → 빈칸으로 나감). 고객 칸 · 직접 적은 값은 두고 본다.
 */
export function bindEventVars(map: Record<string, string>, fields: TriggerDef['eventFields']): Record<string, string> {
  return Object.fromEntries(Object.entries(map).map(([token, value]) => {
    const field = eventFieldFor(token.slice(2, -1).trim(), fields);
    const eventValue = TRIGGER_EVENTS.some((t) => t.eventFields.some((f) => value === `@@${f.key}@@`));
    return [token, field && (!value || eventValue) ? `@@${field.key}@@` : value];
  }));
}

/** 템플릿 내용에서 `#{...}` 변수명을 뽑는다(중괄호 제외). */
export function extractTemplateVariableNames(content: string): string[] {
  const matches = String(content || '').match(/#\{[^}]+\}/g) || [];
  return Array.from(new Set(matches.map((m) => m.slice(2, -1).trim()))).filter(Boolean);
}

export interface TriggerCompatResult {
  /** 이 템플릿에 붙일 수 있는 트리거 */
  allowed: TriggerDef[];
  /** 붙일 수 없는 트리거 + 사유 */
  blocked: { trigger: TriggerDef; reason: string }[];
  /** 템플릿에서 발견된 이벤트 변수(라벨) — 사용자에게 이유를 보여줄 때 쓴다 */
  eventVarsFound: string[];
}

/**
 * 템플릿이 쓰는 변수로 붙일 수 있는 트리거를 가른다.
 *
 * - 이벤트 변수(주문번호·예약일시 등)를 쓰면 → 그 변수를 채워주는 트리거만 허용.
 * - 고객 변수(#{이름}·#{등급})만 쓰면 → 8종 전부 허용(고객 필드는 어느 트리거에서나 치환된다).
 *
 * 판정 기준은 **변수 이름이 어떤 트리거의 eventFields 라벨 · 칸 열쇠와 일치하는가**다(eventFieldFor).
 * 회사가 승인받은 템플릿의 변수명은 자유라 완전 일치가 아닐 수 있는데,
 * 그때는 이벤트 변수로 보지 않아 8종이 다 열린다 — 막는 쪽이 아니라 여는 쪽으로 실패한다.
 * (잘못 막으면 쓸 수 있는 조합을 못 쓰게 되고, 잘못 열어도 검토 화면에서 사람이 본다)
 */
export function resolveTriggerCompat(templateContent: string, hasMallIntegration = false, shippedKeys: string[] | null = null): TriggerCompatResult {
  const vars = extractTemplateVariableNames(templateContent);
  const available = PICKER_TRIGGERS.filter((t) => !t.gated || hasMallIntegration);

  // 이벤트 변수인가 = 어느 트리거든 그 이름의 값을 갖는가.
  // ★ 소유자 판정은 **전체 카탈로그**로 한다(available 아님). gated로 먼저 걸러내면
  //   자사몰 미연동 회사에서 `#{운송장번호}`의 소유자(배송)가 사라져 "이벤트 변수 없음"으로 오판하고
  //   가입·생일 같은 트리거가 전부 열린다 — 값이 빈 채로 발송된다. (Codex 1R 지적, 실결함)
  const eventVarsFound = vars.filter((v) => TRIGGER_EVENTS.some((t) => eventFieldFor(v, t.eventFields)));
  if (eventVarsFound.length === 0) {
    return { allowed: available, blocked: [], eventVarsFound: [] };
  }

  // 발견된 이벤트 변수를 **전부** 채워줄 수 있는 트리거만 허용한다.
  const missing = (t: TriggerDef, fields: TriggerDef['eventFields']) => eventVarsFound.filter((v) => !eventFieldFor(v, fields));
  const allowed = available.filter((t) => missing(t, eventFieldsOf(t, shippedKeys)).length === 0);
  const allowedSet = new Set(allowed.map((t) => t.triggerEvent));
  const blocked = available
    .filter((t) => !allowedSet.has(t.triggerEvent))
    .map((t) => ({
      trigger: t,
      // ★ C221 — 목록에는 있는데 이 회사 배송 사건에는 없는 값(송장번호)이면 그 까닭을 말한다
      reason: missing(t, t.eventFields).length === 0
        ? `배송이 시작될 때 ${missing(t, eventFieldsOf(t, shippedKeys)).join('·')} 값이 아직 들어오지 않아 빈칸으로 나가요`
        : TRIGGERS_WITH_EVENT_PROPS.includes(t.triggerEvent as any)
        ? `이 트리거는 ${eventVarsFound.join('·')} 값을 주지 않아요`
        : `이 트리거에는 거래 정보가 없어 ${eventVarsFound.join('·')}가 빈 채로 나가요`,
    }));

  return { allowed, blocked, eventVarsFound };
}
