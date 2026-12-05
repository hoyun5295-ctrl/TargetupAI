/**
 * C178 카페24 주문 · 환불 조회 CT 계약 시험(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-2 · §8 C6 · C24)
 *
 * 기대값 출처 = 카페24 환불정보 목록 API(요청제한 100건 · limit ≤ 500 · refund_status T · date_type refund_date · start_date · end_date 필수)
 * · 주문 조회 API(order_id · embed=items) · 설계서 시작 바닥 = max(연동 connected_at, 받은 시각 - 72시간) · 끝 = 받은 시각 + 10분.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const api = vi.fn();
vi.mock('../cafe24-client', () => ({ cafe24ApiCall: (...a: any[]) => api(...a) }));

import { fetchCafe24Refunds, fetchCafe24Orders, fetchCafe24OrderDetail, splitCafe24OrderIds } from '../cafe24-order-fetch';

const INTEG: any = { id: 'i1', companyId: 'co', mallId: 'eastend', connectedAt: new Date('2026-11-01T00:00:00+09:00') };
const RECEIVED = '2026-12-05T10:00:00+09:00';
const rec = (code: string, order: string, date: string, status = 'T') => ({ refund_code: code, order_id: order, refund_date: date, actual_refund_amount: '1000.00', status });

beforeEach(() => api.mockReset());

describe('일괄 주문 번호 나누기', () => {
  it('쉼표 묶음 · 공백 · 중복 = 한 번씩', () => {
    expect(splitCafe24OrderIds('A, B,A,,C')).toEqual(['A', 'B', 'C']);
    expect(splitCafe24OrderIds('A')).toEqual(['A']);
  });
});

describe('fetchCafe24Refunds', () => {
  it('조건 = 환불완료 · 환불완료일 · 시작 바닥(받은 시각 72시간 전 KST 날짜) · 끝(받은 시각 + 10분) · 500건씩', async () => {
    api.mockResolvedValueOnce({ refunds: [rec('C1', 'A', '2026-12-05T09:00:00+09:00')] });
    const m = await fetchCafe24Refunds(INTEG, ['A'], RECEIVED);
    expect(api).toHaveBeenCalledTimes(1);
    const [, path, opts] = api.mock.calls[0];
    expect(path).toBe('/refunds');
    expect(opts.query).toMatchObject({ order_id: 'A', refund_status: 'T', date_type: 'refund_date', start_date: '2026-12-02', end_date: '2026-12-05', limit: 500, offset: 0 });
    expect(m.get('A')!.map((r) => r.refund_code)).toEqual(['C1']);
  });
  it('연동이 72시간 안이면 바닥 = 연결 시각 · 그 앞에 끝난 환불 · 환불완료 아님 · 끝 뒤 = 뺌', async () => {
    const fresh = { ...INTEG, connectedAt: new Date('2026-12-04T12:00:00+09:00') };
    api.mockResolvedValueOnce({ refunds: [
      rec('Z', 'A', '2026-12-04T11:59:00+09:00'),
      rec('W', 'A', '2026-12-04T12:01:00+09:00'),
      rec('M', 'A', '2026-12-05T09:00:00+09:00', 'M'),
      rec('LATE', 'A', '2026-12-05T10:11:00+09:00'),
    ] });
    const m = await fetchCafe24Refunds(fresh, ['A'], RECEIVED);
    expect(api.mock.calls[0][2].query.start_date).toBe('2026-12-04');
    expect(m.get('A')!.map((r) => r.refund_code)).toEqual(['W']);
  });
  it('C6 501건 = 두 페이지(offset 0 · 500) 끝까지 · 둘째 페이지 실패 = 던짐(그 전달 실패)', async () => {
    const page1 = Array.from({ length: 500 }, (_, i) => rec(`C${i}`, i < 250 ? 'A' : 'B', '2026-12-05T09:00:00+09:00'));
    api.mockResolvedValueOnce({ refunds: page1 }).mockResolvedValueOnce({ refunds: [rec('C500', 'B', '2026-12-05T09:00:00+09:00')] });
    const m = await fetchCafe24Refunds(INTEG, ['A', 'B'], RECEIVED);
    expect(api.mock.calls.map((c) => c[2].query.offset)).toEqual([0, 500]);
    expect((m.get('A')!.length) + (m.get('B')!.length)).toBe(501);

    api.mockReset();
    api.mockResolvedValueOnce({ refunds: page1 }).mockRejectedValueOnce(new Error('카페24 API 호출 실패 (500): x'));
    await expect(fetchCafe24Refunds(INTEG, ['A', 'B'], RECEIVED)).rejects.toThrow();
  });
  it('주문 번호 150개 = 100 · 50 두 묶음', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `O${i}`);
    api.mockResolvedValue({ refunds: [] });
    await fetchCafe24Refunds(INTEG, ids, RECEIVED);
    expect(api.mock.calls.map((c) => String(c[2].query.order_id).split(',').length)).toEqual([100, 50]);
  });
});

describe('fetchCafe24Orders · fetchCafe24OrderDetail', () => {
  it('일괄 주문 = order_id 묶음 · embed=items 한 번 · 주문 번호 글자', async () => {
    api.mockResolvedValueOnce({ orders: [{ order_id: 'A', paid: 'T', items: [{ product_name: '울 코트' }] }, { order_id: 'B', paid: 'F' }] });
    const orders = await fetchCafe24Orders(INTEG, ['A', 'B']);
    expect(api).toHaveBeenCalledTimes(1);
    expect(api.mock.calls[0][1]).toBe('/orders');
    expect(api.mock.calls[0][2].query).toMatchObject({ order_id: 'A,B', embed: 'items' });
    expect(orders.map((o) => o.order_id)).toEqual(['A', 'B']);
  });
  it('요청하지 않은 번호 = 버림 · 요청한 번호가 빠지면 던짐(조용히 빠지지 않게)', async () => {
    api.mockResolvedValueOnce({ orders: [{ order_id: 'B' }, { order_id: 'X' }, { order_id: 'A' }] });
    expect((await fetchCafe24Orders(INTEG, ['A', 'B'])).map((o) => o.order_id)).toEqual(['A', 'B']);
    api.mockResolvedValueOnce({ orders: [{ order_id: 'A' }] });
    await expect(fetchCafe24Orders(INTEG, ['A', 'B'])).rejects.toThrow();
  });
  it('주문 상세 = /orders/{order_id} 의 order', async () => {
    api.mockResolvedValueOnce({ order: { order_id: 'A', paid: 'T', canceled: 'F', bank_code_name: '국민은행' } });
    const o = await fetchCafe24OrderDetail(INTEG, 'A');
    expect(api.mock.calls[0][1]).toBe('/orders/A');
    expect(o).toMatchObject({ paid: 'T', bank_code_name: '국민은행' });
  });
});
