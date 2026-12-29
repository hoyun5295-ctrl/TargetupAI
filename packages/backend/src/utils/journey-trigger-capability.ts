/**
 * journey-trigger-capability.ts — "이 회사가 지금 만들 수 있는 여정은 무엇인가" (2026-08-01, 설계서 §2-3)
 *   DB import 0 — 순수. 사실(facts)을 받아 트리거별 가능 여부와 사유만 만든다.
 *
 * ⛔ 우리는 정답표를 갖지 않는다
 *   고객사마다 여는 범위가 다르다. 그래서 "이 트리거는 되고 저건 안 된다"를 우리가 미리 못 박지 않고,
 *   **그 회사가 준 데이터로 판정할 수 있는지**를 계산한다. 못 하면 숨기지 않고 사유와 함께 잠근다.
 *   지금은 만들어지고 켜지고 0건으로 도는데, 고객사는 켜 뒀다고 믿고 우리는 아무것도 안 보낸다.
 *   그게 제일 나쁜 형태다.
 *
 * 사유 문구는 화면에 그대로 나간다 — 고객 언어로만 쓴다(내부 용어·컬럼명 금지).
 */

// 커서 경로 판정은 단일 출처를 재사용한다(인라인 재정의 금지).
// (2026-08-02 §11-5) 상한 전면 필수화로 classifyJourneyTrigger 의존이 사라졌다 — 커서 규약은 journey-cdp-cursor가 계속 소유.

import { isSingleStepKind } from './journey-start-kind';
import { nightArriveLabelKo } from './send-time-util';
import { NO_JOINED_AT_REASON } from './customer-joined-at';   // ★ 2026-11-04 C99 T10 신규 가입 잠금 문구 한 곳
import { GRADE_ORDER_LOCK_REASON, GRADE_ORDER_UNLOCK, type LockUnlock } from './automarketing-segment';   // ★ 2026-11-17 C142 등급 순서 잠금 한 벌(R56)

/** 화면 트리거 key — 프론트 카탈로그(journey-trigger-catalog.ts)의 key와 같다. */
export type TriggerKey =
  | 'purchase' | 'reservation' | 'cart' | 'shipped'
  | 'signup' | 'dormant' | 'birthday' | 'points'
  // ★ §11-5 신설 — 구매 스트림 분기 2종(#2 첫 구매 · #5 휴면 복귀)
  | 'first_purchase' | 'dormant_return' | 'cycle_lapsed' | 'browse' | 'grade'
  // ★ 2026-09-30 여정 V2 3차 — 상품 재구매(고른 상품을 사면)
  | 'product'
  // ★ 2026-12-05 C178 카페24 주문 · CS 알림(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-4)
  | 'paid' | 'deposit' | 'return_request' | 'refunded' | 'restock_interest'
  // ★ 2026-12-05 C178 D6 카페24 가입 즉시(Harold 「카페24 가입만 즉시」)
  | 'member_joined'
  // ★ 2026-12-29 C217 — 결제 안 한 주문
  | 'unpaid';

export const TRIGGER_KEYS: TriggerKey[] = [
  'purchase', 'reservation', 'cart', 'shipped',
  'signup', 'dormant', 'birthday', 'points',
  'first_purchase', 'dormant_return', 'cycle_lapsed', 'browse', 'grade',
  'product',
  'paid', 'deposit', 'return_request', 'refunded', 'restock_interest',
  'member_joined',
  'unpaid',
];

/**
 * 회사가 실제로 준 것. 호출부(company-data-profile)가 실측으로 채운다.
 * 여기서 기본값을 지어내지 않는다 — 모르면 false다.
 */
export interface CompanyJourneyFacts {
  /** 신규/기존을 가릴 근거가 있는가 — journey-identity-signals가 판정한 결과. */
  canJudgeNewCustomer: boolean;
  hasRecentPurchaseDate: boolean;
  hasBirthday: boolean;
  hasPoints: boolean;
  /** 등급 값 보유 — #7의 1차 근거(값이 있는가). */
  hasGrade: boolean;
  /**
   * ★ 2026-08-02 — 등급 **서열을 회사가 확인**했는가(순위가 매겨진 값 2개 이상).
   * ⛔ 값만 있고 서열이 없으면 상승·하락을 가릴 수 없다. 그 상태로 열면 **떨어진 고객에게 축하가 나간다.**
   *   우리가 등급 사전을 갖지 않기로 한 이상, 서열은 사람이 한 번 확인한 것만 믿는다.
   */
  hasGradeOrder: boolean;
  /** 자사몰·SDK에서 들어온 행동 기록. */
  hasPurchaseEvents: boolean;
  hasCartEvents: boolean;
  /** 상품 조회(product_view) 기록 — #12 조회 후 미구매의 근거. */
  hasBrowseEvents: boolean;
  hasShippedEvents: boolean;
  /**
   * ★ 2026-09-30 여정 V2 3차 — 상품 단위 구매가 들어오는가(자사몰 주문 상품 목록 · 매장 원장 상품 코드/이름).
   *   없으면 상품 재구매 여정을 열지 않는다(고를 상품이 없다 = 영영 0건).
   */
  hasProductPurchases?: boolean;
  /** ★ 2026-12-05 C178 — 카페24 몰 연동 행이 있는가(주문 · CS 알림 다섯은 카페24 웹훅 신호로만 생긴다 · 없으면 잠금 · 영영 0건 방지). */
  hasCafe24Mall?: boolean;
  /** ★ 2026-12-29 C217 — 결제를 기다리는 주문이 들어온 적이 있는가(몰 어댑터가 표식을 싣는 몰만 · 우커머스) */
  hasUnpaidOrders?: boolean;
}

export interface TriggerAvailability {
  key: TriggerKey;
  available: boolean;
  /** 왜 되는지 / 왜 안 되는지 — 화면에 그대로 나간다. */
  reason: string;
  /** ★ C142 — 잠겼고 사람이 화면에서 풀 수 있으면 그 할 일(등급 순서) · 화면이 [등급 순서 정하기] 단추를 그린다 */
  unlock?: LockUnlock;
}

/**
 * 예약은 **어떤 회사에서도 아직 만들 수 없다.**
 * 예약 데이터를 받는 연동 자체가 없다(설계서 §3-3·§8). 회사 데이터와 무관한 구조적 사유라
 * facts를 보지 않고 잠근다. 지금은 화면에서 고를 수 있는데 만들면 영영 0건이 된다.
 */
const RESERVATION_REASON = '예약 정보를 받는 연동이 아직 없어요. 준비되면 열립니다.';

/** ★ 2026-12-05 C178 — 카페24 주문 · CS 알림 다섯의 잠금 사유(화면에 그대로 · 설계서 §5-4) */
export const CAFE24_MALL_LOCK_REASON = '카페24 몰을 연결하면 열려요.';

/** ★ 2026-12-29 C217 — 「결제 안 한 주문」 시작 사건(대상 = journey-target-extractor · 결제 대기 판정 = journey-purchase-ledger unpaidOrderSql) */
export const UNPAID_ORDER_EVENT = 'cdp.order_unpaid';
/** 주문 뒤 이만큼 지나도 결제하지 않으면 들어온다(시간 · 저장값 abandon_hours 가 없을 때 · 화면 journey-start-form 과 같은 값) */
export const UNPAID_ORDER_DEFAULT_HOURS = 1;

export function resolveTriggerAvailability(facts: CompanyJourneyFacts): TriggerAvailability[] {
  const f = facts || ({} as CompanyJourneyFacts);
  const yes = (key: TriggerKey, reason: string): TriggerAvailability => ({ key, available: true, reason });
  const no = (key: TriggerKey, reason: string): TriggerAvailability => ({ key, available: false, reason });

  return [
    // ★ 2026-08-01 §11-4: 구매는 문이 둘이다(자사몰 주문 / 매장·ERP 싱크). 사유도 한쪽만 가리키지 않는다.
    f.hasPurchaseEvents
      ? yes('purchase', '구매가 들어오면 발송합니다.')
      : no('purchase', '구매 정보가 아직 들어오지 않았어요. 자사몰이나 매장 시스템을 연동하면 열립니다.'),

    no('reservation', RESERVATION_REASON),

    f.hasCartEvents
      ? yes('cart', '장바구니에 담고 결제하지 않으면 발송합니다.')
      : no('cart', '장바구니 정보가 아직 들어오지 않았어요. 자사몰을 연동하면 열립니다.'),

    f.hasUnpaidOrders
      ? yes('unpaid', '주문하고 결제하지 않으면 발송합니다.')
      : no('unpaid', '결제하지 않은 주문이 아직 들어오지 않았어요. 우커머스 몰을 연동하면 열립니다.'),

    f.hasShippedEvents
      ? yes('shipped', '배송이 시작되면 발송합니다.')
      : no('shipped', '배송 정보가 아직 들어오지 않았어요. 자사몰을 연동하면 열립니다.'),

    f.canJudgeNewCustomer
      ? yes('signup', '처음 오신 분에게 발송합니다.')
      : no('signup', NO_JOINED_AT_REASON),   // ★ 2026-11-04 C99 T10 잠금 문구 = 한 곳(CT-J6)

    f.hasRecentPurchaseDate
      ? yes('dormant', '한동안 구매가 없으면 발송합니다.')
      : no('dormant', '최근 구매일 정보가 없어요. 구매이력을 연동하면 열립니다.'),

    f.hasBirthday
      ? yes('birthday', '생일이 다가오면 발송합니다.')
      : no('birthday', '생년월일 정보가 없어요. 고객 정보에 생년월일이 있으면 열립니다.'),

    f.hasPoints
      ? yes('points', '포인트가 사라지기 전에 발송합니다.')
      : no('points', '포인트 정보가 없어요. 고객 정보에 포인트가 있으면 열립니다.'),

    // ★ §11-5 — 구매 스트림 분기 2종. 근거는 구매와 같다(문과 무관, §2-2).
    f.hasPurchaseEvents
      ? yes('first_purchase', '생애 첫 구매가 들어오면 발송합니다.')
      : no('first_purchase', '구매 정보가 아직 들어오지 않았어요. 자사몰이나 매장 시스템을 연동하면 열립니다.'),

    f.hasPurchaseEvents
      ? yes('dormant_return', '오래 쉬었다가 다시 구매하면 발송합니다.')
      : no('dormant_return', '구매 정보가 아직 들어오지 않았어요. 자사몰이나 매장 시스템을 연동하면 열립니다.'),

    f.hasPurchaseEvents
      ? yes('cycle_lapsed', '평소 구매 주기를 넘기면 발송합니다.')
      : no('cycle_lapsed', '구매 정보가 아직 들어오지 않았어요. 자사몰이나 매장 시스템을 연동하면 열립니다.'),

    f.hasBrowseEvents
      ? yes('browse', '상품을 보고 구매하지 않으면 발송합니다.')
      : no('browse', '상품 조회 기록이 아직 들어오지 않았어요. 자사몰을 연동하면 열립니다.'),

    // ★ 2026-08-02 — 상승만 발화한다. 서열을 모르면 방향을 못 가리므로 값만으로는 열지 않는다.
    !f.hasGrade
      ? no('grade', '등급 정보가 없어요. 고객 정보에 등급이 있으면 열립니다.')
      : !f.hasGradeOrder
        ? { key: 'grade', available: false, reason: GRADE_ORDER_LOCK_REASON, unlock: GRADE_ORDER_UNLOCK }
        : yes('grade', '회원 등급이 올라가면 발송합니다.'),

    // ★ 2026-09-30 여정 V2 3차 — 상품은 그 회사 현역 문에서 관측된 목록에서만 고른다(정답표 없음).
    f.hasProductPurchases
      ? yes('product', '고른 상품을 사면 발송하고, 같은 상품을 다시 사면 끝냅니다.')
      : no('product', '주문에 상품 정보가 아직 들어오지 않았어요. 자사몰 주문이나 매장 구매에 상품이 실려 오면 열립니다.'),

    // ★ 2026-12-05 C178 — 카페24 주문 · CS 알림(카페24 웹훅 신호 · 연동 행이 없으면 영영 0건이라 잠근다)
    f.hasCafe24Mall ? yes('paid', '주문 결제가 끝나면 주문마다 발송합니다.') : no('paid', CAFE24_MALL_LOCK_REASON),
    f.hasCafe24Mall ? yes('deposit', '무통장 · 가상계좌 주문이 들어오면 주문마다 입금 안내를 발송합니다.') : no('deposit', CAFE24_MALL_LOCK_REASON),
    f.hasCafe24Mall ? yes('return_request', '반품 신청이 들어오면 주문마다 발송합니다.') : no('return_request', CAFE24_MALL_LOCK_REASON),
    f.hasCafe24Mall ? yes('refunded', '환불이 끝나면 발송합니다.') : no('refunded', CAFE24_MALL_LOCK_REASON),
    f.hasCafe24Mall ? yes('restock_interest', '관심 보인 상품이 다시 입고되면 발송합니다.') : no('restock_interest', CAFE24_MALL_LOCK_REASON),
    f.hasCafe24Mall ? yes('member_joined', '쇼핑몰에 회원이 가입하면 바로 발송합니다.') : no('member_joined', CAFE24_MALL_LOCK_REASON),
  ];
}

// ═══════════════════════════════════════════════════════════
// 트리거 레지스트리 — §11-5 (2026-08-02). 15종 + 상시의 계약 단일 출처.
//   §3의 정의 넷(진입/종료/재진입/필요 데이터) 중 코드가 강제할 것을 여기 선언한다.
//   화이트리스트(§5-4)·쿨다운 필수(§9-N1)·종료 신호(§5-1)가 전부 이 표에서 나온다.
//   새 트리거 = 이 표에 한 줄 추가가 유일한 등록 경로다(호출부 분기 금지).
// ═══════════════════════════════════════════════════════════

/**
 * 화면 카탈로그 템플릿 코드 — 프론트 `journey-trigger-catalog.ts`의 `TriggerDef.templateCode`와 같은 집합.
 * (여정 저장 템플릿 7종과는 다른 축이다 — 이건 "이 트리거의 카드가 어느 모양인가"이고 parity가 프론트와 1:1을 고정한다)
 */
export type CatalogTemplateCode = 'repeat' | 'reservation' | 'cart' | 'custom';

/**
 * ★ 2026-09-29 여정 V2 — 생애 지도 레인(설계서 docs/2026-09-29-journey-v2-master-design.md §3).
 *   레인은 이 계약이 소유하고 프론트 카탈로그가 미러한다(parity: 모든 트리거 = 레인 하나).
 *   signup 가입 · first_purchase 첫 구매 · repurchase 재구매 · product 상품 재구매 · winback 이탈·복귀 ·
 *   moment 언제든 생기는 순간 · standing 상시.
 */
export type JourneyLane = 'signup' | 'first_purchase' | 'repurchase' | 'product' | 'winback' | 'moment' | 'standing';

export interface TriggerContract {
  /** journeys.trigger_event 저장값. */
  event: string;
  /** ★ 2026-09-29 V2 — 사람 말 이름(카탈로그 label 미러 · parity). AI 트리거 표 · 지도가 이 이름을 쓴다. */
  label: string;
  /** ★ 2026-09-29 V2 — "언제 시작하나" 한 줄(카탈로그 desc 미러 · parity). AI 트리거 표가 이 문장을 쓴다. */
  desc: string;
  /** ★ 2026-09-29 V2 — 생애 지도 레인. */
  lane: JourneyLane;
  /**
   * ★ 2026-09-29 V2 — 구매 사건 하나로 발화하는 트리거(구매 스트림).
   *   이 집합의 모든 쌍은 overlapEvents(같이 발화) 또는 exclusiveEvents(자격이 배타) 중 한쪽에 선언돼야 한다(parity).
   *   옛: 첫 구매 ↔ 주문 완료 쌍이 어디에도 없어 첫 구매 1건에 두 여정이 시작되는데 화면이 알리지 않았다.
   */
  purchaseStream?: boolean;
  /** ★ 2026-09-29 V2 — 같은 구매 스트림이지만 자격이 배타라 한 사건으로 둘 다 발화하지 않는 트리거(대칭). */
  exclusiveEvents?: string[];
  /**
   * ★ 2026-09-29 V2 — 사건마다 다시 받아야 의미가 있는 트리거(받는 여정으로 쓰이면 재진입이 꺼지면 선이 끊긴다).
   *   프리셋 · AI 초안에서 서버가 allow_reentry를 켜고 쿨다운을 계약 최솟값으로 둔다(AI 출력에 맡기지 않는다).
   */
  reentryRequired?: boolean;
  /** 화면 카탈로그 key. null = 화면 비노출(custom·미구현 전이형). */
  key: TriggerKey | null;
  /**
   * ★ 2026-09-30 여정 V2 3차 — 상품을 골라야 대상이 정해지는 트리거(상품 재구매).
   *   AI 선택 목록 · 1클릭 프리셋 · 다음 수 추천에서 뺀다(상품을 못 고른 채 만들면 영영 0건). 만드는 길 = 상품 고르기 창 하나.
   */
  productPick?: boolean;
  /**
   * ★ 2026-08-08 이어달리기 — 화면 카탈로그 템플릿 코드(프론트 카탈로그 미러, parity 고정).
   * key가 있는 트리거만 갖는다. 추천 카드의 모양과 프리셋 생성의 저장값이 여기서 나온다.
   */
  templateCode?: CatalogTemplateCode;
  /**
   * ★ 2026-08-08 이어달리기 — 이 여정의 목표(exit)가 이뤄진 고객을 받는 다음 트리거.
   * 후속 관계를 새 테이블로 만들지 않는다. exit가 이미 목표 사건을 선언하고 있어 간선은 그 위에 얹힌다.
   * ⛔ exit가 'steps_done'인 트리거에는 달지 않는다 — 전환 사건이 없는데 "전환했어요" 추천은 성립하지 않는다(parity 고정).
   */
  nextEvents?: string[];
  /**
   * ★ 2026-08-08 — 같은 사건 하나로 함께 발화하는 트리거. 여정끼리 밀어내지 않는 것이 설계 결정이므로
   * 막지 않고 화면이 알린다(여정 문서 §4의 겹침 안내 의무). 대칭으로 적는다.
   */
  overlapEvents?: string[];
  /** §3 분류 — transition(상태 전이) / event(사건) / reservation(예약) / standing(상시). */
  cls: 'transition' | 'event' | 'reservation' | 'standing';
  /**
   * 추출·실행 경로가 실제로 있는가. false면 저장·활성화 모두 거부한다 —
   * "만들어지고 켜지는데 영원히 0건"(§2-3이 없애려는 상태)을 등록 단계에서 차단.
   */
  implemented: boolean;
  /** §5-1 종료 신호 — 실행기 배선은 §11-5 C조각. 계약 선언이 먼저다. */
  exit: 'purchase' | 'second_purchase' | 'next_purchase' | 'steps_done' | 'points_used' | 'reservation_closed' | 'product_repurchase';
  /**
   * 재진입 허용 시 최소 대기 일수(§9-N1) — ★ 2026-11-10 C123(뿌리 R87) **필수 칸**(선택 칸이던 때 적지 않은 휴면 · 생일 · 포인트 여정에서 0일이 통과했다).
   *   0 = 한 번만 들어오는 시작만(사건 커서 시작 · 앞 여정을 마치면 = 사건 키 · 고른 고객에게 = 실행이 하나라도 있으면 뽑지 않음) · 그 밖 = 1 이상(계약 시험이 기계로 본다 · R87).
   *   저장 · 켜기 검증과 실행을 넣는 자리(journey-safety-filter reentryHoldSql = 끝난 뒤 이 일수 동안 다시 넣지 않음)가 함께 읽는다.
   */
  cooldownMinDays: number;
  /**
   * ★ 2026-10-20 여정 V.3 §18 — 붙이기로만 생기는 시작 사건(앞 여정을 마치면). 만들기 · AI 선택 목록 · 프리셋에서 고를 수 없다
   *   (앞 여정 없이 만들면 영영 0건). 켜기 · 감시 · 지도는 받는다.
   */
  attachOnly?: boolean;
  /**
   * ★ 2026-11-02 발송 갈래(설계서 docs/2026-11-02-journey-batch-send-design.md 3-1 · Harold 「중요한 부분은 강제」).
   *   immediate = 거래 사건(구매 · 배송 · 예약) = 진입 그 회차에 보낸다 · daily = 그날(KST · 진입 행이 생긴 날) 들어온 고객을 모아 다음날 칸 시각에.
   *   사용자 · AI 가 고르지 않는다(여정 칸 0) · 필수 칸 = 빠지면 tsc 오류.
   */
  sendTiming: 'immediate' | 'daily';
  /**
   * ★ 2026-12-05 C178 「주문마다」(설계서 §5-6-2) — 같은 고객의 사건이 이어 와도 사건마다 한 번씩 넣는다(주문 안내 알림).
   *   넣기가 같은 고객의 열린 실행(들어온 지 10분 안) · 같은 배치의 앞 사건 뒤에 그 고객 사건을 보류한다(planCdpCursorBatch opts).
   *   이 트리거 여정은 첫 칸 「발생 즉시」 알림 하나만(대기 칸 = 활성화 관문이 막음 · journey-activate-gate) — multiStep 이면 그 제한 없음.
   */
  perEvent?: boolean;
  /** ★ 2026-12-29 C217 — perEvent 인데 뒤 칸(배송 며칠 뒤 안내)도 둘 수 있다. 그 고객의 다음 사건은 앞 실행이 들어온 지 10분 뒤 회차가 넣는다. */
  multiStep?: boolean;
  /**
   * ★ 2026-12-05 C178 — 진입 사건과 같은 주문(속성 order_key)에 이 이름들의 사건이 생기면 그 실행은 발송 없이 끝난다
   *   (실행기 진입 무효 관문 · journey-goal-purchase ENTRY_EVENT_SUPERSEDED_SQL · 입금 대기 → 결제 · 취소).
   */
  supersededBy?: string[];
  /**
   * ★ 2026-12-29 C217 — 진입한 주문이 더는 결제를 기다리지 않으면(결제 · 취소 · 지움) 그 실행은 발송 없이 끝난다
   *   (실행기 진입 무효 관문 · journey-goal-purchase ENTRY_ORDER_SETTLED_SQL · 목표 종료를 꺼 둔 여정에서도 낸 주문에 재촉 0).
   */
  voidWhenOrderSettled?: boolean;
}

/** ★ 2026-11-10 C123 — 휴면 전환의 진입 창 길이(일 · 기준일 ~ 기준일 + 이 값 · 대상 뽑기와 재진입 최솟값이 같은 상수 = 한 번의 휴면 전환에 한 번) */
export const DORMANT_ENTRY_WINDOW_DAYS = 7;

export const TRIGGER_CONTRACTS: TriggerContract[] = [
  // §3-1 상태 전이형
  // ★ 2026-08-08 이어달리기 v1 간선 3 — exit 신호와 의미가 일치하는 것만 잇는다(설계서 §3).
  //   신규가입(exit=purchase, 신규 고객의 구매 = 생애 첫 구매) → 첫 구매
  { event: 'customer.created',              key: 'signup',   label: '신규 가입', desc: '회원이 가입하면', lane: 'signup', cls: 'transition', implemented: true,  exit: 'purchase', templateCode: 'custom', nextEvents: ['purchase.first'], cooldownMinDays: 1, sendTiming: 'daily' },
  //   첫 구매(exit=second_purchase, 두 번째 구매 = 재구매) → 재구매
  // ★ 2026-09-29 V2 — 첫 구매 1건은 주문 완료(모든 구매)도 함께 발화한다(자격 필터는 첫 구매 · 휴면 복귀 두 종뿐 · journey-trigger-watcher.ts:302).
  //   옛 계약에 이 쌍이 없어 한 번의 첫 구매에 두 여정이 시작되는데 화면이 알리지 않았다. 휴면 복귀와는 자격이 배타다(이전 구매 0건 vs 있음).
  { event: 'purchase.first',                key: 'first_purchase', label: '첫 구매', desc: '생애 첫 구매가 일어나면', lane: 'first_purchase', cls: 'transition', implemented: true, exit: 'second_purchase', templateCode: 'repeat', nextEvents: ['cdp.purchase', 'purchase.product'], purchaseStream: true, overlapEvents: ['cdp.purchase', 'purchase.product'], exclusiveEvents: ['customer.dormant_return'], cooldownMinDays: 0, sendTiming: 'immediate' }, // #2 — 구매 스트림 분기(이전 구매 0건)
  { event: 'cdp.purchase',                  key: 'purchase', label: '주문 완료', desc: '구매가 일어나면', lane: 'repurchase', cls: 'event',      implemented: true,  exit: 'next_purchase', templateCode: 'repeat', nextEvents: ['purchase.product'], purchaseStream: true, reentryRequired: true, overlapEvents: ['customer.dormant_return', 'purchase.first', 'purchase.product'], cooldownMinDays: 0, sendTiming: 'immediate' },     // #3 재구매(현행 구매)
  // ★ 2026-09-30 여정 V2 3차 — 상품 재구매. 고른 상품을 사면 시작 · 같은 상품을 다시 사면 끝(목표 = product_repurchase).
  //   구매 한 건이 주문 완료 · 첫 구매 · 휴면 복귀와 함께 발화한다(겹침). 받는 쪽이므로 사건마다 다시 받는다(reentryRequired).
  { event: 'purchase.product',              key: 'product',  label: '상품 구매', desc: '고른 상품을 사면', lane: 'product', cls: 'event',     implemented: true,  exit: 'product_repurchase', templateCode: 'repeat', productPick: true, purchaseStream: true, reentryRequired: true, overlapEvents: ['cdp.purchase', 'purchase.first', 'customer.dormant_return'], cooldownMinDays: 0, sendTiming: 'immediate' },
  //   휴면(exit=purchase, 휴면 중 구매 = 복귀) → 휴면 복귀
  { event: 'customer.dormant',              key: 'dormant',  label: '휴면 전환', desc: '한동안 구매가 없으면', lane: 'winback', cls: 'transition', implemented: true,  exit: 'purchase', templateCode: 'custom', nextEvents: ['customer.dormant_return'], cooldownMinDays: DORMANT_ENTRY_WINDOW_DAYS, sendTiming: 'daily' },
  //   ★ 2026-10-20 V.3 D5 — 휴면 복귀 → 주문 완료(돌아온 고객 → 단골 재구매) 선. 환영 여정에서 다음 구매를 하면(목표 종료) 그 구매로 주문 완료가 받는다.
  //   돌아온 그 구매 한 건은 주문 완료의 「돌아온 고객은 환영만」(exclude_dormant_return)이 빼서 같은 날 두 통이 나가지 않는다.
  //   끝 신호 = 다음 구매(간선 출발은 전환 신호가 있어야 한다 · 옛 steps_done 이면 「전환했어요」 추천이 성립하지 않는다 · catalog-parity).
  { event: 'customer.dormant_return',       key: 'dormant_return', label: '휴면 복귀', desc: '오래 쉬었다가 다시 구매하면', lane: 'winback', cls: 'transition', implemented: true, exit: 'next_purchase', templateCode: 'repeat', nextEvents: ['cdp.purchase'], purchaseStream: true, reentryRequired: true, overlapEvents: ['cdp.purchase', 'purchase.product'], exclusiveEvents: ['purchase.first'], cooldownMinDays: 0, sendTiming: 'immediate' },   // #5 — 구매 스트림 분기(직전 구매가 휴면 기준일 이상 과거)
  { event: 'customer.cycle_lapsed',         key: 'cycle_lapsed', label: '구매 주기 이탈', desc: '평소 구매 주기를 넘기면', lane: 'winback', cls: 'transition', implemented: true, exit: 'purchase', cooldownMinDays: 1, templateCode: 'custom', sendTiming: 'daily' }, // #6
  // #7 — 원장 state와 **서열 비교**(상승만). 쿨다운은 오르내리락 왕복에서 축하가 연달아 나가는 것을 막는 바닥값이고,
  //   진짜 방어는 "상승만 + 같은 급 제외"다(2026-08-02).
  { event: 'customer.grade_changed',        key: 'grade',    label: '등급 상승', desc: '회원 등급이 올라가면', lane: 'moment', cls: 'transition', implemented: true,  exit: 'steps_done', cooldownMinDays: 1, templateCode: 'custom', sendTiming: 'daily' },
  { event: 'customer.birthday_approaching', key: 'birthday', label: '생일 D-7', desc: '생일이 다가오면', lane: 'moment', cls: 'transition', implemented: true,  exit: 'steps_done', templateCode: 'custom', cooldownMinDays: 1, sendTiming: 'daily' },
  { event: 'customer.points_expiring',      key: 'points',   label: '포인트 소멸 임박', desc: '보유 포인트가 사라지기 전에', lane: 'moment', cls: 'transition', implemented: true,  exit: 'points_used', templateCode: 'custom', cooldownMinDays: 1, sendTiming: 'daily' },
  // §3-2 사건 발생형
  { event: 'cdp.cart_abandon',              key: 'cart',     label: '장바구니', desc: '장바구니에 담기면', lane: 'moment', cls: 'event',      implemented: true,  exit: 'purchase', cooldownMinDays: 1, templateCode: 'cart', sendTiming: 'daily' },  // §9-N1
  // ★ 2026-12-29 C217 — 결제 안 한 주문(장바구니와 같은 모양 · 하루 묶음). 카페24 입금 안내(무통장 주문 즉시)와 다르다 = N시간 기다려도 결제가 없을 때.
  { event: UNPAID_ORDER_EVENT,              key: 'unpaid',   label: '결제 안 한 주문', desc: '주문하고 결제하지 않으면', lane: 'moment', cls: 'event', implemented: true, exit: 'purchase', cooldownMinDays: 1, templateCode: 'cart', sendTiming: 'daily', voidWhenOrderSettled: true },
  // ★ 2026-12-29 C217 — 두 번째 주문의 배송도 안내한다(reentryRequired · 최솟값 0 = 주문마다 · perEvent = 한 회차에 두 주문이 와도 둘째를 건너뛰지 않는다)
  { event: 'custom_order_shipped',          key: 'shipped',  label: '배송 시작', desc: '배송이 시작되면', lane: 'moment', cls: 'event',      implemented: true,  exit: 'steps_done', templateCode: 'cart', reentryRequired: true, perEvent: true, multiStep: true, cooldownMinDays: 0, sendTiming: 'immediate' },
  { event: 'cdp.browse_no_purchase',        key: 'browse',   label: '조회 후 미구매', desc: '상품을 보고 구매하지 않으면', lane: 'moment', cls: 'event',      implemented: true,  exit: 'purchase', cooldownMinDays: 1, templateCode: 'cart', sendTiming: 'daily' }, // #12
  // ★ 2026-12-05 C178 카페24 주문 · CS 알림(설계서 §5-4) — 신호 = 카페24 웹훅 · 신호 기록 CT(cafe24-order-handle) · 관심 재입고 CT(cafe24-restock-interest).
  //   주문 안내 셋 = 주문마다(perEvent) · 사건마다 다시 받음 · 재진입 최솟값 0(사건 커서 시작) · 즉시. 입금 대기는 같은 주문의 결제 · 취소로 무효.
  //   환불 재구매 = 목표 구매(대기 중 다시 사면 남은 문자를 안 보냄) · 관심 재입고 = 끝까지 보냄.
  //   환불 재구매 재진입 최솟값 7일 = 「7일 안 광고 한 통」(설계서 §5-4) — 재진입 허용 여정은 같은 여정의 열린 실행을 막지 않으므로(checkCooldown =
  //   대기일만 본다 · 실 PG C12 실측) 대기 중 같은 고객의 다른 환불을 이 최솟값이 뺀다(끝난 지 7일 안도 같음).
  { event: 'custom_order_paid',             key: 'paid',     label: '결제 완료', desc: '주문 결제가 끝나면', lane: 'moment', cls: 'event', implemented: true, exit: 'steps_done', templateCode: 'cart', reentryRequired: true, perEvent: true, cooldownMinDays: 0, sendTiming: 'immediate' },
  { event: 'custom_order_deposit_pending',  key: 'deposit',  label: '입금 안내', desc: '무통장 · 가상계좌 주문이 들어오면', lane: 'moment', cls: 'event', implemented: true, exit: 'steps_done', templateCode: 'cart', reentryRequired: true, perEvent: true, supersededBy: ['custom_order_paid', 'custom_order_cancelled'], cooldownMinDays: 0, sendTiming: 'immediate' },
  { event: 'custom_order_return_requested', key: 'return_request', label: '반품 신청', desc: '반품 신청이 들어오면', lane: 'moment', cls: 'event', implemented: true, exit: 'steps_done', templateCode: 'cart', reentryRequired: true, perEvent: true, cooldownMinDays: 0, sendTiming: 'immediate' },
  { event: 'custom_order_refunded',         key: 'refunded', label: '환불 완료', desc: '환불이 끝나면', lane: 'moment', cls: 'event', implemented: true, exit: 'purchase', templateCode: 'cart', reentryRequired: true, cooldownMinDays: 7, sendTiming: 'immediate' },
  { event: 'custom_restock_interest',       key: 'restock_interest', label: '관심 상품 재입고', desc: '관심 보인 상품이 다시 입고되면', lane: 'moment', cls: 'event', implemented: true, exit: 'steps_done', templateCode: 'cart', reentryRequired: true, cooldownMinDays: 0, sendTiming: 'immediate' },
  // ★ 2026-12-05 C178 D6 가입 즉시 — 90032 가입 원문 = 회원(몰 범위 회원 키)마다 사건 한 번(cafe24-client recordCafe24MemberJoined) · 즉시 · 칸 = moment(신규 가입 칸 고르기 · 생애 지도는 그대로)
  //   기존 신규 가입(customer.created) = 하루 묶음 그대로 · 이 사건 이름은 몰 종류와 무관(다른 몰 어댑터도 같은 이름으로 쓰면 된다)
  //   사건마다(perEvent · ★Codex D6 1R #1) = 같은 고객의 두 몰 가입을 정기 회차가 함께 읽어도 둘째를 보류했다 넣는다(고객당 첫 사건만 넣고 커서를 넘기지 않음)
  { event: 'custom_member_joined',          key: 'member_joined', label: '가입 즉시', desc: '쇼핑몰에 회원이 가입하면 바로', lane: 'moment', cls: 'event', implemented: true, exit: 'steps_done', templateCode: 'custom', reentryRequired: true, perEvent: true, cooldownMinDays: 0, sendTiming: 'immediate' },
  // §3-3 예약 (원장 §8 선행 — 착수 6번. 커서 경로는 있으나 데이터 문이 없어 capability가 잠근다)
  { event: 'cdp.reservation_created',       key: 'reservation', label: '예약 확인', desc: '예약이 등록되면', lane: 'moment', cls: 'reservation', implemented: true,  exit: 'reservation_closed', templateCode: 'reservation', cooldownMinDays: 0, sendTiming: 'immediate' },
  { event: 'reservation.visit_dn',          key: null,       label: '방문 전 안내', desc: '방문 며칠 전에', lane: 'moment', cls: 'reservation', implemented: false, exit: 'reservation_closed', cooldownMinDays: 1, sendTiming: 'immediate' }, // #14 — 착수 6번
  { event: 'reservation.visit_done',        key: null,       label: '방문 뒤 안내', desc: '방문을 마치면', lane: 'moment', cls: 'reservation', implemented: false, exit: 'steps_done', cooldownMinDays: 1, sendTiming: 'immediate' },         // #15 — 착수 6번
  // 상시(자유 세그먼트) — §3-5: §5-4 게이트 뒤로
  // ★ 2026-11-10 C123 — 재진입 최솟값 0: 대상 뽑기가 「이 여정(계보)에 실행이 하나라도 있으면 뺀다」(journey-target-extractor custom 갈래)라 원래 한 번만 들어온다.
  //   날짜 기준 · 한 번 보내기도 이 시작 사건이고 템플릿 기본이 재진입 켬 · 0일 → 1 로 두면 기존 초안 · 멈춘 여정의 켜기가 거절된다(1110 C123-P1 실측 4건).
  //   반복되는 유일한 길(자동으로 다시 받기)은 autoReentryFloorDays 가 최소 1일로 건다.
  { event: 'custom',                        key: null,       label: '고른 고객에게', desc: '고른 고객에게 한 번', lane: 'standing', cls: 'standing',   implemented: true,  exit: 'steps_done', cooldownMinDays: 0, sendTiming: 'daily' },
  // ★ 2026-10-20 여정 V.3 §18 — 기존 여정 뒤에 붙이기. 레인은 지도가 앞 여정에서 정한다(여기 lane = 앞 여정을 못 찾을 때의 자리).
  { event: 'journey.after',                 key: null,       label: '앞 여정을 마치면', desc: '앞 여정을 마친 고객에게', lane: 'standing', cls: 'event', implemented: true, exit: 'steps_done', attachOnly: true, cooldownMinDays: 0, sendTiming: 'daily' },
];

/** ★ V.3 §18 — 기존 여정 뒤에 붙인 여정의 시작 사건. */
export const AFTER_JOURNEY_EVENT = 'journey.after';

const CONTRACT_BY_EVENT = new Map(TRIGGER_CONTRACTS.map((c) => [c.event, c]));

/** 등록된 trigger_event인가 — DB CHECK와 같은 집합(§5-4). */
export function isRegisteredTriggerEvent(triggerEvent: string): boolean {
  return CONTRACT_BY_EVENT.has(triggerEvent);
}

/** 저장·활성화가 받아주는 trigger_event인가 — 등록 + 구현 완료. */
export function isImplementedTriggerEvent(triggerEvent: string): boolean {
  return CONTRACT_BY_EVENT.get(triggerEvent)?.implemented === true;
}

/**
 * ★ V.3 §18 — 새로 만드는 길(초안 저장 · AI 생성 · 프리셋)이 받는 시작 사건 = 구현 완료 + 붙이기 전용 아님.
 *   붙이기 전용(앞 여정을 마치면)은 붙이기 주소로만 생긴다. 켜기 · 감시는 isImplementedTriggerEvent 로 받는다.
 */
export function isCreatableTriggerEvent(triggerEvent: string): boolean {
  const c = CONTRACT_BY_EVENT.get(triggerEvent);
  return c?.implemented === true && c.attachOnly !== true;
}

/**
 * ★ 2026-11-02 발송 갈래(설계서 3-1) — 모르는 시작 사건 = 'immediate'(지금 규칙 그대로 · 시각을 바꾸지 않는 쪽).
 *   등록된 사건은 계약이 정한다(계약 시험이 18종 전부를 확인).
 */
export function sendTimingForTrigger(triggerEvent: string): 'immediate' | 'daily' {
  return CONTRACT_BY_EVENT.get(triggerEvent)?.sendTiming ?? 'immediate';
}

/**
 * ★ 2026-11-02 발송 갈래 한 줄(설계서 docs/2026-11-02-journey-batch-send-design.md 3-6 · SC-40) — 화면(시작 칸 · 켜기 확인 창)은 이 글자만 그린다(화면에 갈래 표 0).
 *   한 번 보내기 · 날짜 기준 여정 = 지정 시각이 이미 묶음 = 갈래 규정 밖(null · 3-1). 괄호 = 첫 칸에 기다림 · 시각을 정한 여정도 맞는 말(값 문구 = 생산 갈래 전부).
 */
export function sendTimingLine(triggerEvent: string | null | undefined, startKind?: string | null): string | null {
  if (isSingleStepKind(startKind ?? null)) return null;
  return sendTimingForTrigger(String(triggerEvent || '')) === 'daily'
    ? `그날 들어온 고객을 모아 다음날 ${nightArriveLabelKo()}에 보내요(칸에 기다림 · 시각을 정하면 그에 맞춰).`   // ★ 2026-11-02 시각 = CT 상수(설계서 3-0 CT-J7 · 옛 「아침 9시」 글자)
    : '사건이 생기면 몇 분 안에 보내요(첫 칸에 기다림을 정하면 그만큼 뒤).';
}

/** 계약 조회 — 없으면 null(fail-closed는 호출부 몫). */
export function getTriggerContract(triggerEvent: string): TriggerContract | null {
  return CONTRACT_BY_EVENT.get(triggerEvent) ?? null;
}

/**
 * ★ 2026-12-05 C178 「사건마다」(주문 안내 셋 · 가입 즉시) 여정 모양(설계서 §5-6-2 · C22) — 발생 즉시 보내는 칸 하나(+ 끝 칸)만. 대기 · 조건 · 다음 문자 칸 · 지연 = 막는 문장.
 *   보류가 「열린 실행 10분」으로 풀리려면 실행이 실행기 한 회차에 끝나야 한다. 「주문마다」가 아닌 트리거 = null(검사 안 함).
 *   켜기 관문(journey-builder activationBlockCore)이 부른다.
 */
export function perEventShapeIssue(
  triggerEvent: string,
  steps: ReadonlyArray<{ type?: string | null; delay?: unknown; delayMode?: string | null }>,
): string | null {
  const c = getTriggerContract(triggerEvent);
  if (!c?.perEvent || c.multiStep) return null;
  const live = steps.filter((x) => String(x.type || 'message') !== 'end');
  const one = live.length === 1 ? live[0] : null;
  const immediate = one && String(one.type || 'message') === 'message' && Number(one.delay || 0) === 0 && String(one.delayMode || 'relative') === 'relative';
  return immediate ? null : '주문 · 가입마다 보내는 알림은 그때 바로 한 번만 보내요. 기다리기 · 조건 · 다음 문자 칸 없이 첫 칸 하나로 두세요.';
}

/**
 * 저장된 trigger_event → 화면 트리거 key. 레지스트리에서 파생(단일 출처).
 *   'custom'(상시)·미구현 전이형은 null — 가능 여부를 묻지 않는다.
 */
export function triggerKeyForEvent(triggerEvent: string): TriggerKey | null {
  return CONTRACT_BY_EVENT.get(triggerEvent)?.key ?? null;
}

/**
 * ★ 2026-08-08 이어달리기 — 이 트리거의 목표가 이뤄진 고객을 받는 다음 트리거들.
 * 모르는 트리거·간선 없는 트리거는 빈 배열(추천이 없을 뿐이다).
 */
export function nextTriggerEvents(triggerEvent: string): string[] {
  return CONTRACT_BY_EVENT.get(triggerEvent)?.nextEvents ?? [];
}

/** ★ 2026-08-08 — 같은 사건 하나로 함께 발화하는 트리거들(겹침 안내의 유일한 근거). */
export function overlapTriggerEvents(triggerEvent: string): string[] {
  return CONTRACT_BY_EVENT.get(triggerEvent)?.overlapEvents ?? [];
}

/** ★ 2026-09-29 V2 — 같은 구매 스트림이지만 자격이 배타인 트리거들(겹침 판정에서 빼는 근거). */
export function exclusiveTriggerEvents(triggerEvent: string): string[] {
  return CONTRACT_BY_EVENT.get(triggerEvent)?.exclusiveEvents ?? [];
}

/** ★ 2026-09-29 V2 — 사람 말 이름. 모르는 값은 빈 문자열(화면이 지어내지 않는다). */
export function triggerLabel(triggerEvent: string): string {
  return CONTRACT_BY_EVENT.get(triggerEvent)?.label ?? '';
}

/** ★ 2026-09-29 V2 — 생애 지도 레인. 모르는 값은 null(지도가 "분류 안 됨"으로 보인다 · 숨기지 않는다). */
export function laneForTrigger(triggerEvent: string): JourneyLane | null {
  return CONTRACT_BY_EVENT.get(triggerEvent)?.lane ?? null;
}

/** 목표 달성으로 끝낼 사건이 있는 종료 신호(steps_done · reservation_closed = 끝까지 보내는 여정). */
const GOAL_EXIT_SIGNALS: ReadonlyArray<TriggerContract['exit']> = ['purchase', 'second_purchase', 'next_purchase', 'points_used', 'product_repurchase'];

/**
 * ★ 2026-09-29 V2(Harold 승인 결정 1) — **새 여정**의 "목표를 이루면 남은 문자 안 보냄" 기본값.
 *   옛: 화면 템플릿 목록(repeat · cart · dormant)이 정했고 같은 트리거도 만드는 길마다 달랐다
 *   (AI 자유 생성 'dormant' = 켜짐 · 프리셋 'custom' = 꺼짐 · 가입은 목록에 없어 늘 꺼짐 → 첫 구매 뒤에도 가입 문자 계속).
 *   이제 계약의 종료 신호 하나가 정한다. 기존 여정 행은 건드리지 않는다(저장값 그대로).
 */
export function defaultGoalExitFor(triggerEvent: string): boolean {
  const exit = CONTRACT_BY_EVENT.get(triggerEvent)?.exit;
  return !!exit && GOAL_EXIT_SIGNALS.includes(exit);
}

/**
 * ★ 2026-09-29 V2(Harold 승인 결정 2) — **새 여정**에 저장할 목표 종류. 포인트 소멸 여정은 "포인트 사용"이 목표다.
 *   옛: goal_kind가 NOT NULL DEFAULT 'purchase'라 계약 파생 분기(journey-executor.ts isGoalConvertedSinceEntry)에
 *   도달하지 못하고 포인트 여정도 "구매"로 끝났다. 기존 행은 건드리지 않는다.
 */
export function goalKindForTrigger(triggerEvent: string): 'purchase' | 'points_used' | 'product' {
  const exit = CONTRACT_BY_EVENT.get(triggerEvent)?.exit;
  // ★ 2026-09-30 V2 3차 — 상품 재구매 여정의 목표 = 같은 상품을 다시 산 것(journey-product CT 판정).
  if (exit === 'product_repurchase') return 'product';
  return exit === 'points_used' ? 'points_used' : 'purchase';
}

/** ★ 2026-09-30 V2 3차 — 상품을 골라야 만들 수 있는 트리거인가(AI 선택 · 1클릭 프리셋 · 다음 수에서 뺀다). */
export function isProductPickTrigger(triggerEvent: string): boolean {
  return CONTRACT_BY_EVENT.get(triggerEvent)?.productPick === true;
}

/**
 * ★ 2026-09-29 V2 — 프리셋 · AI 초안의 재진입 값을 계약이 정한다(AI 출력에 맡기지 않는다).
 *   사건마다 받아야 하는 트리거(reentryRequired)는 "다음 사건 때 다시 받기"를 켜고 쿨다운 = 계약 최솟값.
 *   그 밖은 null = 기존 규칙(AI 제안 + 활성화 게이트의 최소 쿨다운)을 그대로 둔다.
 */
export function contractReentryPolicy(triggerEvent: string): { allowReentry: true; cooldownDays: number } | null {
  const c = CONTRACT_BY_EVENT.get(triggerEvent);
  if (!c?.reentryRequired) return null;
  return { allowReentry: true, cooldownDays: c.cooldownMinDays };
}

/**
 * ★ 2026-11-10 C123(뿌리 R87) — 재진입 대기 최솟값(일). 다른 파일은 계약 칸을 직접 읽지 않고 이 둘만 부른다.
 *   모르는 시작 사건 = 1(덜 보내는 쪽).
 */
export function reentryFloorDays(triggerEvent: string | null | undefined): number {
  const c = CONTRACT_BY_EVENT.get(String(triggerEvent || ''));
  return c ? c.cooldownMinDays : 1;
}

/** 자동으로 다시 받기 = 시작 사건 없이 시각만으로 다시 넣는다 → 사건형이어도 최소 1일(0일 = 마친 고객 전부를 매 회차 다시 넣는다). */
/**
 * ★ 2026-11-11 C126(D3) — 한 번만 들어오는 시작인가(상시 = 고른 고객에게): 대상 뽑기가 재진입 설정과 무관하게 「실행이 하나라도 있으면 뺀다」.
 *   감시 묶음 넣기 가드가 같은 집합을 보게 하는 판정 한 곳(옛: 넣기 가드는 재진입 허용이면 진행 중만 빼 대조군 실행이 두 줄 생겼다).
 */
export function entersOncePerCustomer(triggerEvent: string | null | undefined): boolean {
  return CONTRACT_BY_EVENT.get(String(triggerEvent || ''))?.cls === 'standing';
}

export function autoReentryFloorDays(triggerEvent: string | null | undefined): number {
  return Math.max(1, reentryFloorDays(triggerEvent));
}

/**
 * ★ 2026-09-29 V2 0차 ⑧ — AI 여정 설계가 고를 수 있는 시작 사건(레지스트리 파생 · 단일 출처).
 *   옛: 프롬프트에 7종을 손으로 적어 첫 구매 · 휴면 복귀 · 구매 주기 이탈 · 등급 · 포인트 · 조회 후 미구매 · 배송에 문장이 닿지 않았다.
 *   예약은 정보 알림 축으로 빠졌다(여정 문서 §4) → 제외. 프롬프트와 서버 검증이 이 한 목록을 같이 쓴다.
 */
export function aiSelectableTriggerEvents(): string[] {
  // ★ 2026-09-30 V2 3차 — 상품을 골라야 하는 트리거는 AI 가 고르지 않는다(상품은 담당자가 관측 목록에서 고른다).
  return TRIGGER_CONTRACTS.filter((c) => c.implemented && c.cls !== 'reservation' && !c.productPick && !c.attachOnly).map((c) => c.event);
}

/** AI 프롬프트용 시작 사건 표 — "- 값: 이름 (언제)" 한 줄씩. */
export function formatTriggerMenuForAi(): string {
  return TRIGGER_CONTRACTS
    .filter((c) => c.implemented && c.cls !== 'reservation' && !c.productPick && !c.attachOnly)
    .map((c) => `   - ${c.event}: ${c.label} (${c.desc})`)
    .join('\n');
}

/**
 * ★ 2026-09-29 V2 (회의론자 0차 검증 2-가) — 저장 템플릿 코드(journeys.template_code)를 **트리거에서 파생**한다.
 *   옛: AI 가 templateCode 와 triggerEvent 를 따로 냈다. 화면이 트리거를 저장하기 시작하면(0차 ①) 둘이 어긋난 채 저장돼
 *   template_code 로 여정 종류를 세는 곳(기회 엔진 · 목록 아이콘)이 엉뚱하게 판정한다. 저장 템플릿 7종 + 포인트.
 */
export function storageTemplateCodeFor(triggerEvent: string):
  'onboarding' | 'repeat' | 'dormant' | 'points_expiring' | 'cart' | 'birthday' | 'reservation' | 'custom' {
  switch (triggerEvent) {
    case 'customer.created': return 'onboarding';
    case 'purchase.first':
    case 'cdp.purchase':
    case 'customer.dormant_return':
    case 'purchase.product': return 'repeat';
    case 'customer.dormant': return 'dormant';
    case 'customer.points_expiring': return 'points_expiring';
    case 'cdp.cart_abandon': return 'cart';
    case 'customer.birthday_approaching': return 'birthday';
    case 'cdp.reservation_created': return 'reservation';
    default: return 'custom';
  }
}

/** ★ 2026-08-08 — 화면 카탈로그 템플릿 코드. 없으면 null(화면 비노출 트리거). */
export function triggerTemplateCode(triggerEvent: string): CatalogTemplateCode | null {
  return CONTRACT_BY_EVENT.get(triggerEvent)?.templateCode ?? null;
}

// ★ 2026-11-01 Harold — 수신자 상한(한 번에 보낼 최대 인원) = 선택. 옛 「전 트리거 필수」(0802 §9-C6) 판정 함수 · 면제 목록은 지웠다.
//   상한 없는 여정 = 조건에 맞는 분 모두(날짜 기준 · 한 번 보내기 = 끝까지 한 번에 · 사건 · 상태 = 회차당 10만 · 남은 분 다음 회차) · 상한 있는 여정 = 넘는 회차 자동 멈춤.

/** 화면이 쓰기 좋은 형태 — key → 가능 여부·사유. */
export function toAvailabilityMap(list: TriggerAvailability[]): Record<string, { available: boolean; reason: string; unlock?: LockUnlock }> {
  const map: Record<string, { available: boolean; reason: string; unlock?: LockUnlock }> = {};
  for (const a of list) map[a.key] = { available: a.available, reason: a.reason, ...(!a.available && a.unlock ? { unlock: a.unlock } : {}) };
  return map;
}

/** 하나라도 만들 수 있는가 — 전부 잠기면 화면이 "무엇을 연동해야 하는지"만 안내한다. */
export function hasAnyAvailableTrigger(list: TriggerAvailability[]): boolean {
  return list.some((a) => a.available);
}

/**
 * ★ 2026-09-30 여정 V2 2차 — 시작 사건(trigger_event) 기준 가능 여부. toAvailabilityMap 은 트리거 키 기준이다.
 * 키가 없는 사건(상시 · 구현 전 예약)은 넣지 않는다(= 판정 없음 · 호출부가 막지 않는다).
 */
export function availabilityByEvent(list: TriggerAvailability[]): Record<string, { available: boolean; reason: string; unlock?: LockUnlock }> {
  const byKey = toAvailabilityMap(list);
  const out: Record<string, { available: boolean; reason: string; unlock?: LockUnlock }> = {};
  for (const c of TRIGGER_CONTRACTS) {
    if (c.key && byKey[c.key]) out[c.event] = { ...byKey[c.key] };
  }
  return out;
}
