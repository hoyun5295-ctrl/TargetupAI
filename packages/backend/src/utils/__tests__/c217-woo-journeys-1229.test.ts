/**
 * C217 우커머스 여정 — 신규 가입 시각 · 배송 시작 신호 · 결제 안 한 주문 · 몰마다 구분(순수 · 계약 · DB 없음).
 * 기대값 출처 = 운영 실측 1229(이에스페이먼츠 4몰 · 배송 상태 글자 shipping · 송장 칸 _msex_sheet_no · 택배사 칸 _msex_dlv_name · 가입 웹훅 date_created_gmt 221/221).
 * 실제 DB 로 도는 짝 = c217-woo-journeys-1229.pg.test.ts
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../config/database', () => {
  const query = vi.fn(async () => ({ rows: [] }));
  return { query, pool: { connect: async () => ({ query, release: () => undefined }) } };
});
vi.mock('axios', () => ({ default: { get: vi.fn(), request: vi.fn() } }));
vi.mock('../cdp-identity', async (orig) => ({ ...(await orig<any>()), identifyCustomer: vi.fn(async () => ({ customerId: 'c', linkId: 'l', wasCreated: true, wasMerged: false })) }));
const placed = vi.hoisted(() => ({ stale: false }));
vi.mock('../cdp-orders', async (orig) => ({ ...(await orig<any>()), syncOrder: vi.fn(async () => ({ customerId: 'c', linkId: 'l', wasCustomerCreated: false, rfmUpdated: true, stale: placed.stale })) }));
vi.mock('../order-signal', async (orig) => ({ ...(await orig<any>()), recordOrderSignalOnce: vi.fn(async () => 'ev-1') }));

import { syncOrder } from '../cdp-orders';
import { recordOrderSignalOnce } from '../order-signal';
import { mapWooCustomerToCdp, mapWooOrderToCdp, wooShippedSignal } from '../woocommerce-core';
import { processWooResource } from '../woocommerce-client';
import { buildCustomerStoreFilterLiteral, eventMallScopeSql } from '../store-scope';
import { getTriggerContract, perEventShapeIssue, resolveTriggerAvailability, defaultGoalExitFor, storageTemplateCodeFor, UNPAID_ORDER_EVENT } from '../journey-trigger-capability';
import { classifyJourneyTrigger, resolveCdpCursorEventName } from '../journey-cdp-cursor';
import { TIMING } from '../../../../frontend/src/utils/journey-start-form';
import { TRIGGER_EVENTS } from '../../../../frontend/src/utils/journey-trigger-catalog';

const MALL = 'iroirotokyo.net';
const CO = '11111111-1111-4111-8111-111111111111';
const signal = recordOrderSignalOnce as unknown as ReturnType<typeof vi.fn>;
const sync = syncOrder as unknown as ReturnType<typeof vi.fn>;
const order = (o: any = {}) => ({
  id: 727, number: '10727', status: 'processing', currency: 'KRW', date_created_gmt: '2026-12-28T01:00:00', date_modified_gmt: '2026-12-28T05:00:00', date_paid_gmt: '2026-12-28T01:05:00',
  total: '35000', customer_id: 25, billing: { first_name: '길동', last_name: '홍', phone: '010-0000-0001' },
  line_items: [{ name: '렌즈 A', product_id: 1, quantity: 1, total: '20000', price: 20000 }, { name: '렌즈 B', product_id: 2, quantity: 1, total: '15000', price: 15000 }],
  meta_data: [{ key: '_msex_sheet_no', value: '123456789012' }, { key: '_msex_dlv_name', value: 'CJ대한통운' }],
  ...o,
});
beforeEach(() => { signal.mockClear(); sync.mockClear(); placed.stale = false; });

describe('신규 가입 = 몰이 준 가입 시각', () => {
  it('회원 원문의 가입 시각(date_created_gmt)이 joinedAt 으로 실린다 · 없으면 싣지 않는다(받은 시각을 지어내지 않는다)', () => {
    const base = { id: 7, email: 'h@example.invalid', billing: { phone: '010-0000-0001' } };
    expect(mapWooCustomerToCdp({ ...base, date_created_gmt: '2026-12-28T03:04:05' }, { mallId: MALL })!.identify.joinedAt).toBe('2026-12-28T03:04:05Z');
    expect(mapWooCustomerToCdp(base, { mallId: MALL })!.identify).not.toHaveProperty('joinedAt');
  });
});

describe('배송 시작 신호', () => {
  it('상태 shipping(wc- 접두 · 대문자 포함)만 신호 · 송장번호 · 택배사 · 주문번호(고객이 보는 번호) · 상품 이름', () => {
    for (const s of ['shipping', 'wc-shipping', 'Shipping']) {
      expect(wooShippedSignal(order({ status: s })), s).toEqual({
        occurredAt: '2026-12-28T05:00:00Z',
        props: { order_id: '10727', order_amount: 35000, product_name: '렌즈 A 외 1건', tracking_no: '123456789012', carrier: 'CJ대한통운' },
      });
    }
    for (const s of ['processing', 'completed', 'hold-shipping', 'return-shipping', 'pending', 'cancelled', '', undefined]) expect(wooShippedSignal(order({ status: s })), String(s)).toBeNull();
  });
  it('송장 칸이 없으면 그 값만 빠진다(지어내지 않는다)', () => {
    const p = wooShippedSignal(order({ status: 'shipping', meta_data: [] }))!.props;
    expect(p).not.toHaveProperty('tracking_no');
    expect(p).not.toHaveProperty('carrier');
  });
  it('주문 처리 한 곳이 적재 뒤에 기록한다 · 열쇠 = 몰 접두 주문 번호 · 옛 스냅숏(stale)이어도 기록 · 배송 아닌 주문 = 0', async () => {
    await processWooResource(CO, MALL, 'order', order({ status: 'shipping' }), null, '이로이로');
    expect(signal).toHaveBeenCalledTimes(1);
    expect(signal.mock.calls[0]).toEqual([CO, {
      source: 'woocommerce', eventName: 'custom_order_shipped', orderKey: `${MALL}:727`, signalKey: `${MALL}:727`, externalId: `${MALL}:25`,
      props: expect.objectContaining({ tracking_no: '123456789012' }), occurredAt: '2026-12-28T05:00:00Z',
    }]);
    placed.stale = true;
    expect(await processWooResource(CO, MALL, 'order', order({ status: 'shipping' }), null)).toBe('stale');
    expect(signal).toHaveBeenCalledTimes(2);
    await processWooResource(CO, MALL, 'order', order(), null);
    expect(signal).toHaveBeenCalledTimes(2);
  });
});

describe('결제 안 한 주문', () => {
  it('결제를 기다리는 상태(pending · on-hold · failed)만 표식 true · 그 밖 전부 false(지운 주문 · 임시 저장 · 모르는 상태에 결제 재촉 0)', () => {
    const waiting = (status: any, paid = false) => mapWooOrderToCdp(order({ status, date_paid_gmt: paid ? '2026-12-28T01:05:00' : null }), { mallId: MALL })!.order.awaitingPayment;
    for (const s of ['pending', 'on-hold', 'failed', 'wc-pending']) expect(waiting(s), s).toBe(true);
    for (const s of ['trash', 'draft', 'auto-draft', 'checkout-draft', 'hold-shipping', 'cancel-request', 'cancelled', 'refunded', '']) expect(waiting(s), s).toBe(false);
    expect(waiting('processing', true)).toBe(false);
    expect(waiting('pending', true)).toBe(false);   // 결제 시각이 있는데 상태만 결제 전 = 재촉하지 않는다
  });
  it('시작 사건 계약 = 하루 묶음 · 목표 구매 · 재진입 최소 1일 · 결제되면 남은 문자 없음', () => {
    expect(UNPAID_ORDER_EVENT).toBe('cdp.order_unpaid');
    expect(getTriggerContract(UNPAID_ORDER_EVENT)).toMatchObject({ key: 'unpaid', implemented: true, exit: 'purchase', sendTiming: 'daily', cooldownMinDays: 1, voidWhenOrderSettled: true });
    expect(defaultGoalExitFor(UNPAID_ORDER_EVENT)).toBe(true);
    expect(storageTemplateCodeFor(UNPAID_ORDER_EVENT)).toBe('custom');
    expect(classifyJourneyTrigger(UNPAID_ORDER_EVENT)).toBe('event_special');
    expect(resolveCdpCursorEventName(UNPAID_ORDER_EVENT)).toBeNull();
  });
  it('기다리는 시간 = 장바구니와 같은 칸(abandon_hours) · 화면 기본 1시간', () => {
    expect(TIMING[UNPAID_ORDER_EVENT]).toMatchObject({ key: 'abandon_hours', def: 1, min: 1, max: 168 });
    expect(TRIGGER_EVENTS.find((t) => t.triggerEvent === UNPAID_ORDER_EVENT)!.filters).toEqual({ abandon_hours: 1 });
  });
  it('결제 전 주문이 들어온 회사만 열린다', () => {
    const of = (hasUnpaidOrders: boolean) => resolveTriggerAvailability({ hasUnpaidOrders } as any).find((a) => a.key === 'unpaid')!.available;
    expect(of(true)).toBe(true);
    expect(of(false)).toBe(false);
  });
});

describe('배송 시작 = 주문마다 다시 받는다', () => {
  it('두 번째 주문의 배송도 안내한다(재진입 켬 · 최솟값 0)', () => {
    expect(getTriggerContract('custom_order_shipped')).toMatchObject({ reentryRequired: true, cooldownMinDays: 0, perEvent: true, multiStep: true });
    // 배송 뒤 며칠 있다 보내는 칸이 있는 여정도 지금처럼 켜진다(주문 안내 셋의 「한 칸만」 규칙을 받지 않는다)
    expect(perEventShapeIssue('custom_order_shipped', [{ type: 'message', delay: 0, delayMode: 'relative' }, { type: 'wait', delay: 72 }, { type: 'message', delay: 0 }])).toBeNull();
  });
});

describe('몰마다 여정 구분 조각', () => {
  it('담당자(분류코드) 범위에서만 생긴다 · 관리자(빈 조각) · 막힌 계정(AND FALSE) = 글자 그대로', () => {
    expect(eventMallScopeSql('', 'e.properties', '$1::uuid')).toBe('');
    expect(eventMallScopeSql(' AND FALSE', 'e.properties', '$1::uuid')).toBe('');
  });
  it('코드 목록 = 범위 조각과 같은 글자(따옴표 · 대괄호가 든 코드도 그대로)', () => {
    const codes = ["이로'이로", 'A]::text[]))B', 'back\\slash'];
    const scope = buildCustomerStoreFilterLiteral(CO, codes, 'c');
    const list = scope.slice(scope.indexOf('ANY('), -1);
    expect(eventMallScopeSql(scope, 'e.properties', '$1::uuid')).toContain(`= ${list}`);
  });
});
