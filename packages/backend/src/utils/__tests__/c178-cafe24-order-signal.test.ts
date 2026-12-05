/**
 * C178 카페24 주문 판정 CT 계약 시험(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-1 · §8 C1 ~ C6 · C23 · C24)
 *
 * 기대값 출처 = 카페24 공식 웹훅 샘플 칸(설계서 1-2) · 주문 조회 · 환불정보 API 칸 · event_code 표.
 * 판정 = 상태 · 신호를 한 곳에서(신호마다 전이 열쇠 · 발생 시각까지 이 함수가 정한다).
 */
import { describe, it, expect } from 'vitest';
import { cafe24OrderSignalOf } from '../cafe24-order-signal';

const NOW = '2026-12-05T10:00:00+09:00';
const base = {
  order_id: '20261205-0000001',
  member_id: 'm1',
  actual_payment_amount: '35000.00',
  ordering_product_name: '울 코트,니트 머플러,가죽 장갑',
  order_date: '2026-11-25T09:00:00+09:00',
};
const kinds = (r: ReturnType<typeof cafe24OrderSignalOf>) => r.signals.map((s) => s.kind);

describe('C1 · C2 주문 접수(90023)', () => {
  it('C1 카드 결제 완료 접수 = paid · 결제 신호', () => {
    const r = cafe24OrderSignalOf('order.created', { ...base, event_code: 'create_order', paid: 'T', payment_method: ['card'] }, NOW);
    expect(r.status).toBe('paid');
    expect(kinds(r)).toEqual(['paid']);
    expect(r.signals[0]).toMatchObject({ key: base.order_id, occurredAt: NOW });
    expect(r.signals[0].props).toMatchObject({ order_id: base.order_id, order_amount: 35000, product_name: '울 코트 외 2건' });
  });
  it('C2 미입금 = 무통장 · 가상계좌만 입금 대기 · 카드 미결제 = 신호 없음', () => {
    const cash = cafe24OrderSignalOf('order.created', { ...base, paid: 'F', payment_method: ['cash'], bank_code_name: '국민은행', bank_account_no: '123-45', bank_account_owner_name: '(주)이스트엔드', billing_name: '홍길동' }, NOW);
    expect(cash.status).toBe('pending');
    expect(kinds(cash)).toEqual(['deposit_pending']);
    expect(cash.signals[0].props).toMatchObject({ bank_name: '국민은행', bank_account_no: '123-45', account_holder: '(주)이스트엔드', depositor: '홍길동', payment_method: '무통장' });
    expect(kinds(cafe24OrderSignalOf('order.created', { ...base, paid: 'F', payment_method: 'icash' }, NOW))).toEqual(['deposit_pending']);
    // 결제수단 변수 = 고객에게 가는 글자(영문 코드 그대로 0) · 설계서 1-1 코드표(cash 무통장 · tcash 계좌이체 · icash 가상계좌) · 모르는 코드 = 기타
    expect(cafe24OrderSignalOf('order.created', { ...base, paid: 'T', payment_method: ['card', 'mileage'] }, NOW).signals[0].props.payment_method).toBe('신용카드, 적립금');
    expect(cafe24OrderSignalOf('order.created', { ...base, paid: 'F', payment_method: 'icash' }, NOW).signals[0].props.payment_method).toBe('가상계좌');
    expect(cafe24OrderSignalOf('order.created', { ...base, paid: 'T', payment_method: ['tcash', 'zzz'] }, NOW).signals[0].props.payment_method).toBe('계좌이체, 기타');
    expect(kinds(cafe24OrderSignalOf('order.created', { ...base, paid: 'F', payment_method: ['card'] }, NOW))).toEqual([]);
  });
  it('C2 상세 조회가 덮어쓴 값: 이미 입금 = 결제 신호 · 이미 취소 = 신호 없음', () => {
    expect(kinds(cafe24OrderSignalOf('order.created', { ...base, paid: 'T', payment_method: ['cash'] }, NOW))).toEqual(['paid']);
    expect(kinds(cafe24OrderSignalOf('order.created', { ...base, paid: 'F', canceled: 'T', payment_method: ['cash'] }, NOW))).toEqual([]);
  });
  it('원문에 order_status 가 있으면 지금 코드표 그대로', () => {
    expect(cafe24OrderSignalOf('order.created', { ...base, order_status: 'N10', paid: 'F' }, NOW).status).toBe('paid');
    expect(cafe24OrderSignalOf('order.created', { ...base, order_status: 'N00' }, NOW)).toMatchObject({ status: 'N00', known: true });
  });
});

describe('C3 입금 · 배송(90025 · 90024)', () => {
  it('입금확인 = 결제 신호 · 배송 웹훅의 paid T 로는 만들지 않음', () => {
    const paid = cafe24OrderSignalOf('order.updated', { ...base, event_code: 'paid_order', paid: 'T' }, NOW);
    expect(paid.status).toBe('paid');
    expect(kinds(paid)).toEqual(['paid']);
    const ship = cafe24OrderSignalOf('order.updated', { ...base, event_code: 'shipping_begin', paid: 'T' }, NOW);
    expect(ship.status).toBe('paid');
    expect(kinds(ship)).toEqual([]);
  });
});

describe('C4 반품 신청(90027)', () => {
  it('반품 신청 · 철회 아님 = 반품 신청 신호 · 철회 = 없음', () => {
    const r = cafe24OrderSignalOf('order.returned', { ...base, event_code: 'return_order_request', withdraw: 'F', paid: 'T', claim_reason_type_text: '사이즈 교환' }, NOW);
    expect(kinds(r)).toEqual(['return_requested']);
    expect(r.signals[0]).toMatchObject({ key: base.order_id, occurredAt: NOW });
    expect(r.signals[0].props).toMatchObject({ claim_reason: '사이즈 교환' });
    expect(kinds(cafe24OrderSignalOf('order.returned', { ...base, event_code: 'return_order_request', withdraw: 'T', paid: 'T' }, NOW))).toEqual([]);
  });
  it('★Codex 구현 1R #1 반품 갈래 = 주문 원장을 쓰지 않는다(paid T 스냅숏으로 구매 · 매출을 만들지 않음 · 매출 차감 = 90029 환불 갈래)', () => {
    expect(cafe24OrderSignalOf('order.returned', { ...base, event_code: 'return_order_request', withdraw: 'F', paid: 'T' }, NOW).ledger).toBe(false);
    const done = cafe24OrderSignalOf('order.returned', { ...base, event_code: 'return_complete_refunded', paid: 'T', _refunds: [{ refund_code: 'C-R', refund_date: '2026-12-05T09:00:00+09:00', actual_refund_amount: '50000.00' }] }, NOW);
    expect(done.ledger).toBe(false);
    expect(kinds(done)).toEqual(['refunded']);
    expect(cafe24OrderSignalOf('order.returned', { ...base, event_code: 'return_hold', paid: 'T' }, NOW)).toMatchObject({ ledger: false, signals: [] });
  });
});

describe('★Codex 구현 1R #2 취소 = 신청과 확정을 가른다', () => {
  it('단건 cancel_order_request = 원장 · 신호 0 · 취소 확정 코드 = cancelled + 취소 신호', () => {
    expect(cafe24OrderSignalOf('order.cancelled', { ...base, event_code: 'cancel_order_request', paid: 'T' }, NOW)).toMatchObject({ ledger: false, signals: [] });
    for (const code of ['cancel_order', 'cancel_unpaid_order', 'cancellation_complete', 'auto_order_cancel']) {
      const r = cafe24OrderSignalOf('order.cancelled', { ...base, event_code: code }, NOW);
      expect(r, code).toMatchObject({ status: 'cancelled', known: true, ledger: true });
      expect(kinds(r), code).toEqual(['cancelled']);
    }
  });
  it('일괄(event_code 없음 = 주문 조회 원문) = 조회 canceled T 만 확정 · 그 밖 = 원장 · 신호 0', () => {
    const yes = cafe24OrderSignalOf('order.cancelled', { order_id: 'A', member_id: 'mA', canceled: 'T', paid: 'T' }, NOW);
    expect(yes).toMatchObject({ status: 'cancelled', ledger: true });
    expect(kinds(yes)).toEqual(['cancelled']);
    expect(cafe24OrderSignalOf('order.cancelled', { order_id: 'B', member_id: 'mB', canceled: 'F', paid: 'T' }, NOW)).toMatchObject({ ledger: false, signals: [] });
  });
  it('그 밖 갈래 = 원장 씀(지금 그대로)', () => {
    expect(cafe24OrderSignalOf('order.created', { ...base, event_code: 'create_order', paid: 'T' }, NOW).ledger).toBe(true);
    expect(cafe24OrderSignalOf('order.updated', { ...base, event_code: 'shipping_begin', paid: 'T' }, NOW).ledger).toBe(true);
    expect(cafe24OrderSignalOf('order.refunded', { ...base, event_code: 'refund_order', _refunds: [] }, NOW).ledger).toBe(true);
  });
});

describe('C5 · C6 · C23 · C24 환불 = 환불 기록 한 건마다 · 취소 분리', () => {
  const rec = (code: string, date: string, amount: string) => ({ refund_code: code, order_id: base.order_id, refund_date: date, actual_refund_amount: amount });
  it('C5 환불 = 기록 한 건 = 신호 한 건(취소 신호 없음) · 기록 없음 = 신호 없음 · 취소 = 취소 신호만', () => {
    const r = cafe24OrderSignalOf('order.refunded', { ...base, event_code: 'refund_order', _refunds: [rec('C20261205-0000001', '2026-12-05T09:58:00+09:00', '35000.00')] }, NOW);
    expect(r.status).toBe('refunded');
    expect(kinds(r)).toEqual(['refunded']);
    const un = cafe24OrderSignalOf('order.refunded', { ...base, event_code: 'unrefund_order', _refunds: [] }, NOW);
    expect(kinds(un)).toEqual([]);
    const c = cafe24OrderSignalOf('order.cancelled', { ...base, event_code: 'cancel_order' }, NOW);
    expect(c.status).toBe('cancelled');
    expect(kinds(c)).toEqual(['cancelled']);
  });
  it('C23 · C24 열쇠 = refund_code · 발생 시각 = 그 기록의 refund_date · 금액 = 그 기록 · 끝난 순서대로', () => {
    const r = cafe24OrderSignalOf('order.refunded', {
      order_id: base.order_id,
      _refunds: [rec('C-Y', '2026-12-05T09:00:00+09:00', '30000.00'), rec('C-X', '2026-12-04T09:00:00+09:00', '10000.00')],
    }, NOW);
    expect(r.signals.map((s) => [s.key, s.occurredAt, s.props.refund_amount, s.props.refund_code])).toEqual([
      ['C-X', '2026-12-04T09:00:00+09:00', 10000, 'C-X'],
      ['C-Y', '2026-12-05T09:00:00+09:00', 30000, 'C-Y'],
    ]);
  });
  it('반품 완료 환불(90027 return_complete_refunded)도 같은 환불 신호(원장은 쓰지 않음 · 위 #1)', () => {
    const r = cafe24OrderSignalOf('order.returned', { ...base, event_code: 'return_complete_refunded', paid: 'T', _refunds: [rec('C-R', '2026-12-05T09:00:00+09:00', '35000.00')] }, NOW);
    expect(kinds(r)).toEqual(['refunded']);
  });
  it('C6 일괄 원문(event_code 없음 · 조회로 채운 _refunds) = 기록마다 · 품목 상태는 보지 않음', () => {
    const r = cafe24OrderSignalOf('order.refunded', { order_id: base.order_id, items: [{ order_status: 'R40' }, { order_status: 'R41' }], _refunds: [] }, NOW);
    expect(kinds(r)).toEqual([]);
  });
});

describe('그 밖 이벤트', () => {
  it('모르는 이벤트 = 신호 없음', () => {
    expect(cafe24OrderSignalOf('cart.added', base, NOW).signals).toEqual([]);
  });
});
