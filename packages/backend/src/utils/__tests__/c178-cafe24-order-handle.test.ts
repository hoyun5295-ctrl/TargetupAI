/**
 * C178 카페24 주문 처리 한 곳 · 신호 기록 CT 계약 시험(설계서 §5-2 · §5-3 · §8 C1 · C2 · C5 · C6 · C7 · C23)
 *
 * 기대값 출처 = 카페24 웹훅 샘플 칸 · 환불정보 API 칸(설계서 1-2) · 설계서 §5-3(신호 이름 · 전이 열쇠 · 발생 시각 · 고객 열쇠 = 주문 적재와 같은 값).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const q = vi.fn();
const api = vi.fn();
vi.mock('../../config/database', () => ({ query: (...a: any[]) => q(...a) }));
vi.mock('../cdp-orders', () => ({
  syncOrder: vi.fn(async () => ({ customerId: 'c', linkId: 'l', wasCustomerCreated: false, rfmUpdated: true, stale: false })),
  identifyOrderCustomer: vi.fn(async () => ({ customerId: 'c', linkId: 'l' })),
}));
vi.mock('../cdp-events', () => ({ trackEvent: vi.fn(async () => ({ eventId: 'e1', identityLinkId: 'l', customerId: 'c' })) }));
vi.mock('../cafe24-client', () => ({
  getCafe24Integration: vi.fn(async () => ({ id: 'i1', companyId: 'co', mallId: 'eastend', connectedAt: new Date('2026-11-01T00:00:00+09:00') })),
  cafe24ApiCall: (...a: any[]) => api(...a),
}));

import { syncOrder, identifyOrderCustomer } from '../cdp-orders';
import { trackEvent } from '../cdp-events';
import { handleCafe24Order } from '../cafe24-order-handle';

const CO = 'co';
const NOW = '2026-12-05T10:00:00+09:00';
const CTX: any = { observedAt: NOW, storeCode: null, idScope: { provider: 'cafe24', mallId: 'eastend', idPrefix: 'p1:' } };
const base = { order_id: 'O1', member_id: 'm1', buyer_cellphone: '01000000000', actual_payment_amount: '35000.00', ordering_product_name: '울 코트', order_date: '2026-12-05T09:59:00+09:00' };
const signals = () => vi.mocked(trackEvent).mock.calls.map((c) => c[1]);

beforeEach(() => {
  q.mockReset();
  q.mockResolvedValue({ rows: [] });
  api.mockReset();
  vi.mocked(syncOrder).mockClear();
  vi.mocked(identifyOrderCustomer).mockClear();
  vi.mocked(trackEvent).mockClear();
});

describe('C1 · C7 결제 완료 = 주문 적재 + 신호 한 번', () => {
  it('C1 카드 결제 접수 = 적재 paid · custom_order_paid · 고객 열쇠 = 적재와 같은 값 · 발생 시각 = 받은 시각 · 조회 0', async () => {
    const r = await handleCafe24Order(CO, 'order.created', { ...base, event_code: 'create_order', paid: 'T', payment_method: ['card'], first_order: 'T' }, CTX);
    expect(api).not.toHaveBeenCalled();
    const so = vi.mocked(syncOrder).mock.calls[0][1];
    expect(so).toMatchObject({ source: 'cafe24', orderId: 'p1:O1', externalId: 'p1:m1', status: 'paid', statusKnown: true, totalAmount: 35000, firstOrder: 'T' });
    expect(signals()).toHaveLength(1);
    expect(signals()[0]).toMatchObject({ source: 'cafe24', eventName: 'custom_order_paid', externalId: so.externalId, occurredAt: NOW });
    expect(signals()[0].properties).toMatchObject({ order_id: 'O1', order_key: 'p1:O1', signal_key: 'p1:O1', product_name: '울 코트', order_amount: 35000 });
    expect(r.recorded).toEqual([{ eventName: 'custom_order_paid', eventId: 'e1' }]);
  });
  it('C7 같은 주문 같은 신호가 이미 있으면 쓰지 않는다(이름 · 몰 범위 전이 열쇠로 확인)', async () => {
    q.mockResolvedValue({ rows: [{ one: 1 }] });
    const r = await handleCafe24Order(CO, 'order.created', { ...base, event_code: 'create_order', paid: 'T', payment_method: ['card'] }, CTX);
    expect(trackEvent).not.toHaveBeenCalled();
    expect(r.recorded).toEqual([]);
    const [sql, params] = q.mock.calls[0];
    expect(sql).toContain('cdp_events');
    expect(params).toEqual([CO, 'cafe24', 'custom_order_paid', 'p1:O1']);
  });
});

describe('C2 입금 대기 = 주문 상세 먼저 읽기', () => {
  it('원문 paid F · 무통장 = 상세의 은행 이름 · 예금주로 입금 대기 신호', async () => {
    api.mockResolvedValueOnce({ order: { order_id: 'O1', paid: 'F', canceled: 'F', bank_code_name: '국민은행', bank_account_owner_name: '(주)이스트엔드' } });
    await handleCafe24Order(CO, 'order.created', { ...base, event_code: 'create_order', paid: 'F', payment_method: ['cash'], bank_account_no: '123-45', billing_name: '홍길동' }, CTX);
    expect(api.mock.calls[0][1]).toBe('/orders/O1');
    expect(signals()[0]).toMatchObject({ eventName: 'custom_order_deposit_pending' });
    expect(signals()[0].properties).toMatchObject({ bank_name: '국민은행', account_holder: '(주)이스트엔드', bank_account_no: '123-45', depositor: '홍길동' });
  });
  it('상세가 이미 입금 = 결제 신호 · 적재 paid / 이미 취소 = 신호 없음', async () => {
    api.mockResolvedValueOnce({ order: { order_id: 'O1', paid: 'T', canceled: 'F' } });
    await handleCafe24Order(CO, 'order.created', { ...base, event_code: 'create_order', paid: 'F', payment_method: ['cash'] }, CTX);
    expect(signals().map((s) => s.eventName)).toEqual(['custom_order_paid']);
    expect(vi.mocked(syncOrder).mock.calls[0][1]).toMatchObject({ status: 'paid' });
    vi.mocked(trackEvent).mockClear();
    api.mockResolvedValueOnce({ order: { order_id: 'O1', paid: 'F', canceled: 'T' } });
    await handleCafe24Order(CO, 'order.created', { ...base, event_code: 'create_order', paid: 'F', payment_method: ['cash'] }, CTX);
    expect(trackEvent).not.toHaveBeenCalled();
  });
});

describe('C5 · C23 환불 · 취소', () => {
  it('환불 = 환불 기록 조회 · 기록마다 custom_order_refunded(발생 시각 = refund_date · 전이 열쇠 = 몰 범위 refund_code) · 취소 신호 없음', async () => {
    api.mockResolvedValueOnce({ refunds: [{ refund_code: 'C-1', order_id: 'O1', refund_date: '2026-12-05T09:58:00+09:00', actual_refund_amount: '35000.00', status: 'T' }] });
    await handleCafe24Order(CO, 'order.refunded', { ...base, event_code: 'refund_order', order_date: '2026-11-25T09:00:00+09:00' }, CTX);
    expect(api.mock.calls[0][1]).toBe('/refunds');
    expect(vi.mocked(syncOrder).mock.calls[0][1]).toMatchObject({ status: 'refunded', orderId: 'p1:O1' });
    expect(signals()).toHaveLength(1);
    expect(signals()[0]).toMatchObject({ eventName: 'custom_order_refunded', occurredAt: '2026-12-05T09:58:00+09:00' });
    expect(signals()[0].properties).toMatchObject({ refund_code: 'C-1', refund_amount: 35000, order_key: 'p1:O1', signal_key: 'p1:O1:C-1' });
  });
  it('환불 조회 실패 = 던짐(그 전달 실패) · 적재 · 신호 0', async () => {
    api.mockRejectedValueOnce(new Error('카페24 API 호출 실패 (500): x'));
    await expect(handleCafe24Order(CO, 'order.refunded', { ...base, event_code: 'refund_order' }, CTX)).rejects.toThrow();
    expect(syncOrder).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();
  });
  it('취소 = 적재 cancelled + custom_order_cancelled(받은 시각)', async () => {
    await handleCafe24Order(CO, 'order.cancelled', { ...base, event_code: 'cancel_order' }, CTX);
    expect(vi.mocked(syncOrder).mock.calls[0][1]).toMatchObject({ status: 'cancelled' });
    expect(signals().map((s) => [s.eventName, s.occurredAt])).toEqual([['custom_order_cancelled', NOW]]);
  });
  it('★Codex 구현 1R #1 반품 신청 = 주문 원장 0 · 고객 연결(적재와 같은 고객 열쇠 · 주문자 연락처) + custom_order_return_requested', async () => {
    await handleCafe24Order(CO, 'order.returned', { ...base, event_code: 'return_order_request', withdraw: 'F', paid: 'T', claim_reason_type_text: '사이즈 교환' }, CTX);
    expect(syncOrder).not.toHaveBeenCalled();
    expect(vi.mocked(identifyOrderCustomer).mock.calls[0][1]).toMatchObject({ source: 'cafe24', orderId: 'p1:O1', externalId: 'p1:m1', phone: '01000000000' });
    expect(signals()[0]).toMatchObject({ eventName: 'custom_order_return_requested', externalId: 'p1:m1' });
    expect(signals()[0].properties).toMatchObject({ claim_reason: '사이즈 교환', order_key: 'p1:O1' });
  });
  it('★Codex 구현 1R #1 아직 없는 주문의 반품 완료 환불(paid T) = 구매 · 매출 0 · 환불 신호만', async () => {
    api.mockResolvedValueOnce({ refunds: [{ refund_code: 'C-R', order_id: 'O1', refund_date: '2026-12-05T09:58:00+09:00', actual_refund_amount: '50000.00', status: 'T' }] });
    await handleCafe24Order(CO, 'order.returned', { ...base, event_code: 'return_complete_refunded', paid: 'T' }, CTX);
    expect(syncOrder).not.toHaveBeenCalled();
    expect(signals().map((s) => s.eventName)).toEqual(['custom_order_refunded']);
  });
  it('★Codex 구현 1R #2 취소 신청 = 적재 · 고객 연결 · 신호 모두 0', async () => {
    await handleCafe24Order(CO, 'order.cancelled', { ...base, event_code: 'cancel_order_request', paid: 'T' }, CTX);
    expect(syncOrder).not.toHaveBeenCalled();
    expect(identifyOrderCustomer).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();
  });
});

describe('★Codex 구현 1R #3 event_code 없는 원문 = 주문 한 건이어도 일괄(조회로 채움)', () => {
  it('90073 주문 한 건 = 주문 조회 → 환불 조회 → 조회 회원 열쇠로 적재 · 신호', async () => {
    api.mockImplementation(async (_i: any, path: string) => {
      if (path === '/orders') return { orders: [{ order_id: 'A', member_id: 'mA', payment_amount: '10000.00' }] };
      if (path === '/refunds') return { refunds: [{ refund_code: 'C-A', order_id: 'A', refund_date: '2026-12-05T09:00:00+09:00', actual_refund_amount: '10000.00', status: 'T' }] };
      throw new Error(path);
    });
    await handleCafe24Order(CO, 'order.refunded', { mall_id: 'eastend', order_id: 'A' }, CTX);
    expect(api.mock.calls.map((c) => c[1])).toEqual(['/orders', '/refunds']);
    expect(vi.mocked(syncOrder).mock.calls.map((c) => [c[1].orderId, c[1].status, c[1].externalId])).toEqual([['p1:A', 'refunded', 'p1:mA']]);
    expect(signals().map((s) => [s.eventName, s.externalId])).toEqual([['custom_order_refunded', 'p1:mA']]);
  });
  it('90072 일괄 취소 = 조회 canceled T 주문만 적재 cancelled + 취소 신호', async () => {
    api.mockResolvedValueOnce({ orders: [{ order_id: 'A', member_id: 'mA', canceled: 'T', paid: 'T' }, { order_id: 'B', member_id: 'mB', canceled: 'F', paid: 'T' }] });
    await handleCafe24Order(CO, 'order.cancelled', { order_id: 'A,B' }, CTX);
    expect(vi.mocked(syncOrder).mock.calls.map((c) => [c[1].orderId, c[1].status])).toEqual([['p1:A', 'cancelled']]);
    expect(signals().map((s) => [s.eventName, s.properties!.order_id])).toEqual([['custom_order_cancelled', 'A']]);
  });
});

describe('C6 일괄 웹훅 = 주문 조회 한 번 · 환불 조회 한 번 · 주문마다 같은 처리', () => {
  it('90073 쉼표 둘 = 주문1 환불 신호 1 · 주문2 0 · 두 주문 모두 적재 refunded', async () => {
    api.mockImplementation(async (_i: any, path: string) => {
      if (path === '/orders') return { orders: [{ order_id: 'A', member_id: 'mA', payment_amount: '10000.00' }, { order_id: 'B', member_id: 'mB', payment_amount: '20000.00' }] };
      if (path === '/refunds') return { refunds: [{ refund_code: 'C-A', order_id: 'A', refund_date: '2026-12-05T09:00:00+09:00', actual_refund_amount: '10000.00', status: 'T' }] };
      throw new Error(path);
    });
    await handleCafe24Order(CO, 'order.refunded', { order_id: 'A,B' }, CTX);
    expect(api.mock.calls.map((c) => c[1])).toEqual(['/orders', '/refunds']);
    expect(vi.mocked(syncOrder).mock.calls.map((c) => [c[1].orderId, c[1].status, c[1].externalId])).toEqual([['p1:A', 'refunded', 'p1:mA'], ['p1:B', 'refunded', 'p1:mB']]);
    expect(signals().map((s) => [s.eventName, s.properties!.order_id, s.externalId])).toEqual([['custom_order_refunded', 'A', 'p1:mA']]);
  });
});
