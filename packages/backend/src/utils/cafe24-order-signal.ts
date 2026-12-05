/**
 * ★ 2026-12-05 C178 카페24 주문 판정 CT — 적재 상태와 여정 신호를 한 곳에서 정한다(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-1).
 *
 * 신호는 전이 기록으로만 만든다:
 *   결제 · 반품 신청 · 취소 = 원문 event_code(그 변화가 일어난 순간의 기록) · 열쇠 = order_id · 발생 시각 = 받은 시각
 *   환불 = 카페24 환불 기록 한 건(_refunds · cafe24-order-fetch.fetchCafe24Refunds 가 채움) · 열쇠 = refund_code · 발생 시각 = refund_date
 *   입금 대기 = 판정 직전 주문 상세로 덮어쓴 paid · canceled(이미 입금 · 취소된 주문 제외)
 * 그 시점 상태 스냅숏(품목 order_status · 늦게 처리된 원문의 paid)이나 주문 단위 묶음으로 전이를 정하지 않는다.
 * ledger = 주문 원장(syncOrder)을 쓰는가 — 반품 갈래 · 취소 신청 = false(★Codex 구현 1R #1 · #2 · 반품의 paid T 스냅숏으로 구매 · 매출을 만들지 않고
 *   신청만으로 매출을 빼지 않는다 · 매출 차감 = 90029 환불 · 90026 취소 확정 갈래). event_code 없는 원문 = 주문 조회 원문(일괄 · 처리 CT 가 채움).
 */
import { firstPositiveAmount } from './normalize';

/**
 * ★ 2026-10-04 카페24 주문 상태 코드 → 주문 적재 CT 의 상태(cdp-orders · 매출 판정은 'paid'·'completed'·'cancelled'·'refunded' 만 안다).
 * 근거 = 카페24 Admin API 공식 문서 주문 상태 코드표(partners.cafe24.co.jp/docs/api/admin · 2026-10-04 원문 확인):
 *   N00 입금전 · N02 주문접수중/카드결제대기 · N10 상품준비중 · N20 배송준비중 · N21 배송대기 · N22 배송보류 · N30 배송중 ·
 *   N40 배송완료 · N50 구매확정 · C40~C43 취소완료 · C47~C49 입금전취소 · R40~R43 반품완료 · (C00·C10·C34~C36 = 취소 진행 ·
 *   R00~R36 = 반품 진행 · E** = 교환 진행/완료 · N01·N03 = 교환 관련).
 * 결제 뒤 진행 상태(N10~N50)만 'paid' 로 올린다. 진행 중 취소·반품·교환은 매출을 건드리지 않는다(취소 완료·반품 완료만 차감).
 * (★ C178 = cafe24-client.ts 에서 이 파일로 옮김 · cafe24-client 가 다시 내보낸다)
 */
const CAFE24_PAID_STATUS = new Set(['N10', 'N20', 'N21', 'N22', 'N30', 'N40', 'N50']);
const CAFE24_CANCELLED_STATUS = new Set(['C40', 'C41', 'C42', 'C43', 'C47', 'C48', 'C49']);
const CAFE24_REFUNDED_STATUS = new Set(['R40', 'R41', 'R42', 'R43']);
/** 공식 코드표에 있으나 매출을 건드리지 않는 진행 코드(입금전 · 접수 · 교환 · 취소 · 반품 진행) — 「아는 상태」 판정용(K10 SC2) */
const CAFE24_PROGRESS_STATUS_RE = /^(N0[0-3]|C(00|10|3[4-6])|R([0-2]\d|3[0-6])|E\d\d)$/;

/** ★ 2026-10-27 자사몰 대비 K10 SC2 — { 적재 상태, 코드표에 있는 글자인가 }. 모르는 글자 = 원문 그대로(매출 변화 없음) + known false */
export function cafe24OrderStatusOf(raw: unknown): { status: string; known: boolean } {
  const s = String(raw ?? '').trim();
  if (!s) return { status: 'pending', known: false };
  const code = s.toUpperCase();
  if (CAFE24_PAID_STATUS.has(code)) return { status: 'paid', known: true };
  if (CAFE24_CANCELLED_STATUS.has(code)) return { status: 'cancelled', known: true };
  if (CAFE24_REFUNDED_STATUS.has(code)) return { status: 'refunded', known: true };
  if (s.toLowerCase() === 'completed') return { status: 'completed', known: true };
  return { status: s, known: CAFE24_PROGRESS_STATUS_RE.test(code) };
}

export function mapCafe24OrderStatus(raw: unknown): string {
  return cafe24OrderStatusOf(raw).status;
}

export type Cafe24SignalKind = 'paid' | 'deposit_pending' | 'return_requested' | 'refunded' | 'cancelled';
export interface Cafe24Signal { kind: Cafe24SignalKind; key: string; occurredAt: string; props: Record<string, unknown> }
export interface Cafe24Refund { refund_code: string; order_id?: string; refund_date: string; actual_refund_amount?: unknown }

/** 신호 이름(cdp_events.event_name) — 여정 트리거 · 기록 CT 가 같은 표를 읽는다 */
export const CAFE24_SIGNAL_EVENT: Record<Cafe24SignalKind, string> = {
  paid: 'custom_order_paid',
  deposit_pending: 'custom_order_deposit_pending',
  return_requested: 'custom_order_return_requested',
  refunded: 'custom_order_refunded',
  cancelled: 'custom_order_cancelled',
};

const isT = (v: unknown) => String(v ?? '').trim().toUpperCase() === 'T';
const methodsOf = (v: unknown): string[] =>
  (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean);

/**
 * 결제수단 변수 글자(고객에게 가는 글자 · 영문 코드 그대로 내보내지 않는다).
 * cash · tcash · icash = 설계서 1-1 코드표(카페24 주문 조회 문서) · 나머지 = 코드 이름의 우리말(카페24 관리자 표기 대조 = 첫 실주문 · 미검증) · 표에 없는 코드 = 기타.
 */
const PAYMENT_METHOD_LABEL: Record<string, string> = {
  cash: '무통장', tcash: '계좌이체', icash: '가상계좌', card: '신용카드', cell: '휴대폰', deferpay: '후불',
  cvs: '편의점', point: '포인트', mileage: '적립금', deposit: '예치금', giftcard: '상품권', pointcard: '포인트카드', etc: '기타',
};
const paymentMethodText = (v: unknown): string =>
  Array.from(new Set(methodsOf(v).map((m) => PAYMENT_METHOD_LABEL[m] ?? '기타'))).join(', ');

/** 상품 이름 = 첫 상품 + 「외 N건」(원문 ordering_product_name 쉼표 묶음 · 없으면 품목 이름) */
function productNameOf(r: Record<string, any>): string | undefined {
  const names = typeof r.ordering_product_name === 'string' && r.ordering_product_name.trim()
    ? r.ordering_product_name.split(',').map((x: string) => x.trim()).filter(Boolean)
    : (Array.isArray(r.items) ? r.items.map((it: any) => String(it?.product_name ?? '').trim()).filter(Boolean) : []);
  if (names.length === 0) return undefined;
  return names.length === 1 ? names[0] : `${names[0]} 외 ${names.length - 1}건`;
}

/**
 * 주문 금액 한 곳 — 주문 적재(syncOrder totalAmount) · 신호 속성(order_amount)이 같은 값을 쓴다.
 * 순서 = 실결제액 → 주문 총액(배송비 포함) → 상품 금액(2026-07-03 gyunoo83 실주문 실측 · 옛 어댑터 순서 그대로) → 주문 조회의 payment_amount(일괄 웹훅 = 조회 원문).
 */
export function cafe24OrderAmountOf(r: Record<string, any>): number {
  return firstPositiveAmount(r.actual_payment_amount, r.initial_total_amount_due, r.order_price_amount, r.payment_amount);
}

/** 신호 속성(개인정보 칸 0 · 주문 · 계좌 안내에 필요한 것만) */
function orderProps(r: Record<string, any>): Record<string, unknown> {
  const p: Record<string, unknown> = {
    order_id: String(r.order_id ?? ''),
    order_amount: cafe24OrderAmountOf(r),
    product_name: productNameOf(r),
    payment_method: paymentMethodText(r.payment_method),
  };
  for (const [k, v] of Object.entries(p)) if (v === undefined || v === '') delete p[k];
  return p;
}

function refundSignals(r: Record<string, any>): Cafe24Signal[] {
  const recs: Cafe24Refund[] = Array.isArray(r._refunds) ? r._refunds : [];
  return recs
    .filter((x) => x && String(x.refund_code ?? '').trim() && String(x.refund_date ?? '').trim())
    .slice()
    .sort((a, b) => Date.parse(a.refund_date) - Date.parse(b.refund_date))   // 끝난 순서 = 쓰는 순서(설계서 §5-3)
    .map((x) => ({
      kind: 'refunded' as const,
      key: String(x.refund_code),
      occurredAt: String(x.refund_date),
      props: { ...orderProps(r), refund_code: String(x.refund_code), refund_amount: firstPositiveAmount(x.actual_refund_amount) },
    }));
}

/**
 * 일괄 원문 판정 한 곳 — 주문 번호가 둘 이상(쉼표 묶음)이거나 한 건이어도 event_code 가 없으면 일괄(설계서 1-2 「일괄은 다른 칸이 없다」 · ★Codex 구현 1R #3).
 * 처리(cafe24-order-handle handleCafe24Order = 주문 조회 원문으로 판정) · 멱등키(cafe24-client cafe24WebhookIdempotencyKey = 전달마다 다른 키)가 같은 판정.
 */
export function isCafe24BulkOrderBody(resource: Record<string, any> | null | undefined): boolean {
  const n = new Set(String(resource?.order_id ?? '').split(',').map((s) => s.trim()).filter(Boolean)).size;
  return n > 1 || (n === 1 && !String(resource?.event_code ?? '').trim());
}

/**
 * 판정 한 곳 — event = 매핑 이름(order.created · order.updated · order.cancelled · order.refunded · order.returned) ·
 * resource = 웹훅 원문(일괄은 주문 조회로 원문 모양을 만든 것 · 입금 대기 후보는 주문 상세로 paid · canceled · 계좌를 덮어쓴 것) ·
 * observedAt = 받은 시각(보완 워커분 = 로그 requested_time).
 */
export function cafe24OrderSignalOf(
  event: string,
  resource: Record<string, any>,
  observedAt: string,
): { status: string; known: boolean; ledger: boolean; signals: Cafe24Signal[] } {
  const r = resource || {};
  const code = String(r.event_code ?? '').trim();
  const orderKey = String(r.order_id ?? '').trim();
  const signal = (kind: Cafe24SignalKind, extra: Record<string, unknown> = {}): Cafe24Signal =>
    ({ kind, key: orderKey, occurredAt: observedAt, props: { ...orderProps(r), ...extra } });
  const fromStatus = (fallbackPaid: boolean) => {
    if (String(r.order_status ?? '').trim()) return cafe24OrderStatusOf(r.order_status);
    return fallbackPaid ? { status: 'paid', known: true } : { status: 'pending', known: false };
  };

  switch (event) {
    case 'order.created': {
      const st = fromStatus(isT(r.paid));
      const signals: Cafe24Signal[] = [];
      if (isT(r.paid)) signals.push(signal('paid'));
      else if (String(r.paid ?? '').trim().toUpperCase() === 'F' && !isT(r.canceled)
        && methodsOf(r.payment_method).some((m) => m === 'cash' || m === 'icash')) {
        signals.push(signal('deposit_pending', {
          bank_name: r.bank_code_name || undefined,
          bank_account_no: r.bank_account_no || undefined,
          account_holder: r.bank_account_owner_name || undefined,
          depositor: r.billing_name || undefined,
        }));
      }
      return { ...st, ledger: true, signals: signals.map(dropEmpty) };
    }
    case 'order.updated': {
      const st = fromStatus(isT(r.paid) || code === 'paid_order');
      return { ...st, ledger: true, signals: code === 'paid_order' ? [signal('paid')] : [] };
    }
    case 'order.cancelled': {
      // 확정 = 단건은 신청(cancel_order_request) 밖의 취소 코드 · 일괄(조회 원문)은 주문 canceled T
      const confirmed = code ? code !== 'cancel_order_request' : isT(r.canceled);
      return confirmed
        ? { status: 'cancelled', known: true, ledger: true, signals: [signal('cancelled')] }
        : { status: 'pending', known: false, ledger: false, signals: [] };
    }
    case 'order.refunded':
      return { status: 'refunded', known: true, ledger: true, signals: refundSignals(r) };
    case 'order.returned': {
      const st = { status: 'pending', known: false, ledger: false };   // 원장 안 씀 = 상태 미사용
      if (code === 'return_order_request' && !isT(r.withdraw)) {
        return { ...st, signals: [dropEmpty(signal('return_requested', { claim_reason: r.claim_reason_type_text || r.claim_reason || undefined }))] };
      }
      if (code === 'return_complete_refunded') return { ...st, signals: refundSignals(r) };
      return { ...st, signals: [] };
    }
    default:
      return { ...fromStatus(false), ledger: true, signals: [] };
  }
}

function dropEmpty(s: Cafe24Signal): Cafe24Signal {
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s.props)) if (v !== undefined && v !== null && v !== '') props[k] = v;
  return { ...s, props };
}

/** 이 이벤트가 환불 기록 조회를 먼저 해야 하는가(§5-2 · 판정이 _refunds 를 읽는 갈래) */
export function cafe24NeedsRefundLookup(event: string, resource: Record<string, any>): boolean {
  if (event === 'order.refunded') return true;
  return event === 'order.returned' && String(resource?.event_code ?? '').trim() === 'return_complete_refunded';
}

/** 이 이벤트가 판정 전에 주문 상세를 먼저 읽어야 하는가(§5-2 · 늦게 처리된 접수 원문의 paid F 로 입금 안내가 나가지 않게) */
export function cafe24NeedsOrderDetail(event: string, resource: Record<string, any>): boolean {
  return event === 'order.created' && !isT(resource?.paid);
}
