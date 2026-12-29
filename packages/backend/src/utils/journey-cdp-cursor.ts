/**
 * cdp 이벤트 커서 배치 플래너 — 순수(DB import 0).
 *
 * ★ 2026-08-01 §11-3 — 커서 축을 "언제 일어났나"에서 "언제 도착했나"로 옮겼다.
 *
 *   옛 축(occurred_at)이 만든 구멍 셋:
 *     1) 배치로 늦게 도착한 데이터가 커서 뒤에 떨어져 **영영 안 잡힌다.** 매장 구매를 싱크에이전트가
 *        하루 뒤에 올리면 그 행의 발생 시각은 이미 커서보다 과거다. 배선을 해도 진입이 0이 된다.
 *     2) 브라우저 SDK는 **한 배치의 모든 이벤트에 같은 시각**을 찍는다(cdp-events의 batch.sentAt 클램프).
 *        옛 주석의 "microsecond라 동시각 확률 무시 가능"이라는 전제가 그 경로에서 성립하지 않는다.
 *     3) 로그인 전 익명 이벤트에 나중에 customer_id가 붙어도(최대 30일 소급) 커서는 이미 지나가
 *        그 구매·배송이 여정에 못 들어간다.
 *   도착 축(created_at)은 셋 다 닫는다 — 늦게 도착해도 도착 순서로는 항상 커서 앞이다.
 *
 * 동시각 타이
 *   도착 축에서도 같은 시각이 몰릴 수 있어(배치 적재) 보조 키로 이벤트 id를 함께 쓴다.
 *   `journeys.last_event_cursor_id`가 아직 없는 환경에서는 eventId=null로 시각만 쓴다 —
 *   그때도 (1)(3)은 닫히고 (2)만 남는다. 컬럼이 생기면 코드 변경 없이 정밀해진다.
 *
 * 커서 전진 규칙
 *   본 회차에 **실제로 본 마지막 행**까지만 전진한다. 못 본 구간을 건너뛰지 않는다.
 *   행이 하나도 없으면 그 창을 다 소비한 것이므로 windowEnd로 전진한다.
 */

export interface CdpEventRow {
  customerId: string;
  /** 이벤트 고유 id — 동시각 타이브레이커. */
  eventId: string;
  /** 도착 시각(cdp_events.created_at) — 커서 축. */
  createdAt: Date;
  /** 발생 시각 — 문안·통계용으로 남긴다(커서 축 아님). */
  occurredAt: Date;
  /**
   * ★ 2026-08-02 도착 시각의 DB 원문(`::text`) — 커서 전진은 **이 값으로만** 한다.
   *   DB 시각은 마이크로초인데 JS Date는 밀리초라, Date로 왕복하면 커서가 실제 마지막 행보다
   *   최대 999µs 이르게 저장된다. 다음 회차 행 비교 `(created_at, id) > (커서, id)`는 첫 항이 이기면
   *   끝이라, **마지막 밀리초에 속한 행 전부**(벌크 적재면 같은 시각 500행 전부)가 매 회차 다시 잡힌다 —
   *   구매 여정은 재진입 허용·쿨다운 0·executions UNIQUE 없음이라 그대로 중복 발송·중복 과금이다.
   */
  createdAtRaw?: string | null;
  /** 발생 시각의 DB 원문 — 구축(occurred_at) 커서 환경용. 같은 이유. */
  occurredAtRaw?: string | null;
  properties?: Record<string, any> | null;
  /** ★ 2026-11-04 C99 — 구매의 KST 날짜('YYYY-MM-DD' · 몰 = 결제 시각의 KST 날짜 · 원장 = 구매일). 진입 표식 __entry.day(CT-D5 날짜 단위 소유). */
  entryDay?: string | null;
}

/**
 * 커서 위치 — `at`은 축(도착/발생)에 해당하는 시각. eventId가 null이면 타이 보조 없이 시각만 쓴다.
 * `at`이 string이면 DB `::text` 원문(마이크로초 보존) — 그대로 파라미터로 나가 PG가 풀 정밀도로 캐스팅한다.
 */
export interface CdpCursorPosition {
  at: Date | string;
  eventId: string | null;
}

/** 커서 축 — 도착(created_at)이 기본. 컬럼 미마이그레이션 환경만 발생(occurred_at)을 유지한다. */
export type CdpCursorAxis = 'created_at' | 'occurred_at';

export interface CdpCursorBatch {
  ids: string[];
  propertiesByCustomer: Record<string, Record<string, any>>;  // customerId → 첫 등장 이벤트 properties (알림톡 변수 치환용)
  /**
   * ★ 2026-09-29 여정 V2 1차 — customerId → 진입 사건 id(첫 등장 행). 진입 행의 진입 표식(__entry.key)으로 남아
   *   생애 지도 선 숫자가 "같은 구매로 두 여정에 동시에 들어온 경우"를 가려낸다(설계서 §3 숫자). 선택 필드 — 없으면 표식 key = null.
   */
  eventIdByCustomer?: Record<string, string | null>;
  /** ★ 2026-11-04 C99 — customerId → 진입 사건(첫 등장 행)의 KST 날짜(구매만 · 진입 표식 __entry.day). */
  dayByCustomer?: Record<string, string | null>;
  newCursor: CdpCursorPosition;
  truncated: boolean;
}

/**
 * ★ 2026-12-05 C178 「주문마다」 진입(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-6-2) — 계약 perEvent 트리거만 넘긴다.
 *   held = 그 여정 계보에 들어온 지 10분 안의 끝나지 않은 실행이 있는 고객(넣기 트랜잭션이 계보 잠금 뒤 읽는다) ·
 *   currentCursor = 지금 커서(첫 보류가 배치 첫 행이면 그대로 둔다).
 */
export interface CdpCursorPlanOpts {
  perEvent: true;
  held: ReadonlySet<string>;
  currentCursor: CdpCursorPosition;
}

export function planCdpCursorBatch(
  rows: CdpEventRow[],
  chunk: number,
  windowEnd: Date,
  axis: CdpCursorAxis = 'created_at',
  opts?: CdpCursorPlanOpts,
): CdpCursorBatch {
  const truncated = rows.length > chunk;
  const usable = truncated ? rows.slice(0, chunk) : rows;

  const seen = new Set<string>();
  const ids: string[] = [];
  const propertiesByCustomer: Record<string, Record<string, any>> = {};
  const eventIdByCustomer: Record<string, string | null> = {};
  const dayByCustomer: Record<string, string | null> = {};
  // ★ C178 — 「주문마다」: 열린 실행이 있거나 이 배치에서 이미 넣은 고객의 사건 = 보류(그 고객의 뒤 사건도 모두) · 다른 고객은 계속 넣는다
  const blocked = new Set<string>(opts?.held ?? []);
  let firstHeld = -1;
  for (let i = 0; i < usable.length; i++) {
    const r = usable[i];
    if (opts && (blocked.has(r.customerId) || seen.has(r.customerId))) {
      blocked.add(r.customerId);
      if (firstHeld < 0) firstHeld = i;
      continue;
    }
    if (!seen.has(r.customerId)) {
      seen.add(r.customerId);
      ids.push(r.customerId);
      eventIdByCustomer[r.customerId] = r.eventId ?? null;
      dayByCustomer[r.customerId] = r.entryDay ?? null;
      if (r.properties && typeof r.properties === 'object') {
        propertiesByCustomer[r.customerId] = r.properties;
      }
    }
  }

  // 실제로 본 마지막 행까지만 전진한다. 절단 여부와 무관 — 못 본 것을 건너뛰지 않는 쪽이 항상 안전하다.
  // 커서 값은 축에 맞춰 고른다. 옛 축(occurred_at)에 도착 시각을 써 넣으면 다음 회차 비교가 어긋난다.
  // ★ 2026-08-02: DB 원문(raw)이 있으면 그것으로 전진한다 — JS Date는 마이크로초를 절사해
  //   마지막 밀리초 묶음이 매 회차 재진입한다(CdpEventRow.createdAtRaw 주석). Date 폴백은 테스트·구경로용.
  // ★ C178 「주문마다」 — 보류가 있으면 첫 보류 사건 바로 앞 행까지만(첫 행이 보류면 커서 그대로) · 다음 회차가 첫 보류부터 다시 읽는다
  //   (그 사이 넣은 다른 고객 사건은 selectCdpEventRowsForCursor 의 「이미 그 사건으로 들어온 행 빼기」로 빠진다).
  if (opts && firstHeld === 0) return { ids, propertiesByCustomer, eventIdByCustomer, dayByCustomer, newCursor: opts.currentCursor, truncated };
  const last = opts && firstHeld > 0 ? usable[firstHeld - 1] : (usable.length > 0 ? usable[usable.length - 1] : null);
  const newCursor: CdpCursorPosition = last
    ? {
        at: axis === 'occurred_at'
          ? (last.occurredAtRaw ?? last.occurredAt)
          : (last.createdAtRaw ?? last.createdAt),
        eventId: last.eventId,
      }
    : { at: windowEnd, eventId: null };

  return { ids, propertiesByCustomer, eventIdByCustomer, dayByCustomer, newCursor, truncated };
}

/**
 * ★ 2026-12-05 C178 구매 전이 판정 기준 행(설계서 §5-11) — 고객마다 배치 행 중 **가장 이른 발생 시각 행**(같으면 먼저 본 행).
 *   ① 진입 값(사건 id · 속성 · 날짜)을 그 행으로 덮어쓴다(자격과 진입이 같은 행 · 도착이 뒤집힌 배치에서 첫 구매 실행이 둘째 주문을 싣지 않게).
 *   ② 그 행의 카페24 first_order 가 F 면 「이전 구매 있음」 표시(연결 전 구매 이력이 한줄로에 없는 옛 회원) · 다른 행의 F 는 보지 않는다.
 *   구매 전이 판정이 도는 여정만 부른다(journey-trigger-watcher qualifyPurchaseTransition).
 */
export function applyPurchaseBasis(
  batch: CdpCursorBatch,
  rows: CdpEventRow[],
): { enteredAt: Map<string, Date | string>; firstOrderF: Set<string> } {
  const basis = new Map<string, CdpEventRow>();
  for (const r of rows) {
    const cur = basis.get(r.customerId);
    if (!cur || new Date(r.occurredAt).getTime() < new Date(cur.occurredAt).getTime()) basis.set(r.customerId, r);
  }
  const enteredAt = new Map<string, Date | string>();
  const firstOrderF = new Set<string>();
  const eventIds = (batch.eventIdByCustomer ??= {});
  const days = (batch.dayByCustomer ??= {});
  for (const id of batch.ids) {
    const b = basis.get(id);
    if (!b) continue;
    enteredAt.set(id, b.occurredAt);
    eventIds[id] = b.eventId ?? null;
    days[id] = b.entryDay ?? null;
    if (b.properties && typeof b.properties === 'object') batch.propertiesByCustomer[id] = b.properties;
    else delete batch.propertiesByCustomer[id];
    if (String((b.properties as any)?.first_order ?? '').trim().toUpperCase() === 'F') firstOrderF.add(id);
  }
  return { enteredAt, firstOrderF };
}

/**
 * 진입 properties를 customerId 순서에 정렬한 jsonb[] 파라미터 배열로 변환 (enqueueCandidates의 unnest 두 배열 정렬용).
 *   - propsByCustomer에 있고 비어있지 않으면 JSON.stringify, 없거나 빈 객체면 null.
 *   - props 미전달(cdp 커서 외 트리거) 시 전부 null → entry_event_properties NULL(기존 동작 불변).
 */
export function buildEntryPropsArray(
  customerIds: string[],
  propsByCustomer?: Record<string, Record<string, any>>,
): (string | null)[] {
  return customerIds.map((id) => {
    const p = propsByCustomer?.[id];
    if (p && typeof p === 'object' && Object.keys(p).length > 0) return JSON.stringify(p);
    return null;
  });
}

// ═══════════════════════════════════════════════════════════
// 구매는 문(door)이 둘이다 — 원천이 다르지 커서 규약은 같다 (2026-08-01 §11-4)
// ═══════════════════════════════════════════════════════════

/**
 * 이 트리거가 **구매 원장(`purchases`)** 도 커서로 읽는가 — 단일 출처.
 *
 * 배경 (설계서 §2-2)
 *   구매가 들어오는 문이 둘인데 서로 다른 테이블에 쌓인다.
 *     - 자사몰(웹훅·SDK) → `cdp_events`(event_name='purchase')
 *     - 싱크에이전트(ERP·POS) → `purchases` 원장. `cdp_events`는 건드리지 않는다.
 *   그래서 싱크 연동사는 구매를 정상 적재하고도 구매 여정을 못 썼다.
 *
 * ⛔ 왜 원장을 이벤트로 복사하지 않는가 (2026-08-01 Codex 적대검증이 뒤집은 판단)
 *   처음엔 싱크 적재 시점에 `cdp_events`로 미러를 만들었다. 복사본을 만드는 순간 문제가 셋 생긴다 —
 *   원본과 짝을 맞출 멱등키가 필요하고(시각으로 대신했다가 교차 문 중복 발송으로 깨졌다),
 *   무엇이 새 것인지 몰라 창 전체를 다시 읽어야 하고(요청 경로 부하), 복사가 실패하면 복구할 길이 없다
 *   (대조 워커 필요 = 이중 진실). 게다가 `cdp_events`를 **세는** 소비처(hasCdpData·활성고객·자가진단)가
 *   이름과 무관하게 함께 움직인다.
 *   **원장을 그대로 읽으면 진실이 하나다.** 원장 행 자체가 사건이고, 커서가 (도착시각, 행 id)로 도니까
 *   중복 진입은 구조가 막는다. 멱등키도, 대조 워커도, 새 이벤트 이름도 필요 없다.
 */
export function usesPurchaseLedger(triggerEvent: string): boolean {
  // ★ §11-5: 첫 구매·휴면 복귀는 같은 구매 스트림의 분기 필터다 — 문 규약도 같다.
  return triggerEvent === 'cdp.purchase'
    || triggerEvent === 'purchase.first'
    || triggerEvent === 'customer.dormant_return'
    // ★ 2026-09-30 V2 3차 — 상품 재구매도 같은 구매 스트림(두 문)을 읽고 상품으로 거른다.
    || triggerEvent === 'purchase.product';
}

/**
 * 커서 경로(이벤트 스트림 + 누락 0 + 정확히 1회 + properties 동봉)를 타는 trigger 판정 — 단일 출처.
 *   반환값 = cdp_events.event_name(매칭용), null이면 enqueueCandidates(상태 재평가) 경로.
 *   구매·예약·배송(custom_order_shipped)은 1회성 이벤트라 커서 경로 → 진입 이벤트 properties를 알림톡 변수로 채운다.
 */
export function resolveCdpCursorEventName(triggerEvent: string): string | null {
  switch (triggerEvent) {
    case 'cdp.purchase': return 'purchase';
    // ★ §11-5: 첫 구매(#2)·휴면 복귀(#5)는 구매 스트림을 같이 읽고 자격 필터로 갈린다(§3-1).
    case 'purchase.first': return 'purchase';
    case 'customer.dormant_return': return 'purchase';
    case 'purchase.product': return 'purchase';
    case 'cdp.reservation_created': return 'reservation_created';
    case 'custom_order_shipped': return 'custom_order_shipped';
    // ★ 2026-12-05 C178 카페24 주문 · CS 신호(시작 사건 = 사건 이름 · 신호 기록 CT cafe24-order-handle · 관심 재입고 cafe24-restock-interest)
    case 'custom_order_paid': return 'custom_order_paid';
    case 'custom_order_deposit_pending': return 'custom_order_deposit_pending';
    case 'custom_order_return_requested': return 'custom_order_return_requested';
    case 'custom_order_refunded': return 'custom_order_refunded';
    case 'custom_restock_interest': return 'custom_restock_interest';
    case 'custom_member_joined': return 'custom_member_joined';   // ★ 1205 C178 D6 가입 즉시
    default: return null;
  }
}

export type JourneyTriggerClass = 'event_cursor' | 'event_special' | 'state';

/**
 * 여정 트리거 이벤트성/상태성 분류 — 단일 출처 (2026-06-25 gap 1).
 *   - event_cursor: 진입 cdp_event + 치환 가치 properties 보유 → 커서 경로(누락 0·정확히 1회·properties 동봉).
 *   - event_special: cart_abandon · order_unpaid(★ 1229 C217) — 이벤트 기반이나 "이후 결제 없음" 파생 상태라 별도 properties 동봉(trigger-watcher).
 *   - state: 휴면/생일/포인트/신규/자유 세그먼트 — 진입 이벤트 없음(properties 원천 부재, 설계상 정상).
 * 새 이벤트성 트리거 추가 시 event_cursor면 resolveCdpCursorEventName도 함께 추가(verify 가드가 강제).
 * (옛: 수신자 상한 필수 판정도 이 분류를 썼다 — ★ 2026-11-01 상한 = 선택으로 판정 함수가 없어졌다)
 */
/** 사건 커서 트리거 한 목록(★1205 C178 Codex 구현 1R #5 — 분류 · 첫 켜기 커서(journey-builder activateJourney)가 같은 목록을 읽는다) */
export const EVENT_CURSOR_TRIGGERS: readonly string[] = [
  'cdp.purchase', 'purchase.first', 'customer.dormant_return', 'purchase.product', 'cdp.reservation_created', 'custom_order_shipped',
  'custom_order_paid', 'custom_order_deposit_pending', 'custom_order_return_requested', 'custom_order_refunded', 'custom_restock_interest',
  'custom_member_joined',
];

export function classifyJourneyTrigger(triggerEvent: string): JourneyTriggerClass {
  if (EVENT_CURSOR_TRIGGERS.includes(triggerEvent)) return 'event_cursor';
  return triggerEvent === 'cdp.cart_abandon' || triggerEvent === 'cdp.order_unpaid' ? 'event_special' : 'state';
}
