/**
 * C178 D6 카페24 가입 즉시(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-4 · §5-6-1 · D6) 계약 시험
 *
 * 기대값 출처 = Harold 결정 1205 「카페24 가입만 즉시」:
 *   90032(회원 가입) 원문 하나 = 그 몰 회원마다 가입 사건 custom_member_joined 한 번 · 기록 뒤 즉시 진입.
 *   이미 있던 고객(비회원 주문 · 명단 올리기로 같은 번호가 먼저 있음)이 가입해도 한 번(고객 행 새로 생김 여부와 무관).
 *   재전송 · 보완 사본 = 같은 회원 키가 이미 있으면 쓰지 않음 · 회원 정보 수정(customer.updated) = 0.
 *   기존 신규 가입(customer.created · 하루 묶음) 여정의 즉시 감시는 그대로(고객이 새로 생겼을 때만).
 * 실 PG(사건 한 행 · DB 시작 사건 목록 · 즉시 진입 · 첫 칸 시각)는 c178-cafe24-1205.pg.test.ts C26.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const q = vi.fn();
vi.mock('../../config/database', () => ({ query: (...a: any[]) => q(...a) }));
const identify = vi.fn(async (..._a: any[]) => ({ customerId: 'c1', linkId: 'l1', wasCreated: true, wasMerged: false }));
vi.mock('../cdp-identity', async () => ({ ...(await vi.importActual<any>('../cdp-identity')), identifyCustomer: (...a: any[]) => identify(...a) }));
const track = vi.fn(async (..._a: any[]) => ({ eventId: 'e1', identityLinkId: 'l1', customerId: 'c1' }));
vi.mock('../cdp-events', async () => ({ ...(await vi.importActual<any>('../cdp-events')), trackEvent: (...a: any[]) => track(...a) }));
const enterSignals = vi.fn(async (..._a: any[]) => undefined);
const enterSignup = vi.fn(async (..._a: any[]) => undefined);
vi.mock('../journey-trigger-watcher', () => ({ enterSignalsNow: (...a: any[]) => enterSignals(...a), enterSignupNow: (...a: any[]) => enterSignup(...a) }));

import { cafe24Adapter } from '../cafe24-client';
import { getTriggerContract, sendTimingForTrigger, reentryFloorDays } from '../journey-trigger-capability';
import { resolveCdpCursorEventName, classifyJourneyTrigger } from '../journey-cdp-cursor';

let HAVE = false;   // 같은 회원 키의 가입 사건이 이미 있다
beforeEach(() => {
  q.mockReset(); identify.mockClear(); track.mockClear(); enterSignals.mockClear(); enterSignup.mockClear();
  HAVE = false;
  identify.mockImplementation(async () => ({ customerId: 'c1', linkId: 'l1', wasCreated: true, wasMerged: false }));
  q.mockImplementation(async (sql: string) => (/cdp_events/.test(sql) ? { rows: HAVE ? [{ one: 1 }] : [] } : { rows: [] }));
});

const ctx = { observedAt: '2026-12-05T01:00:00.000Z', storeCode: null, idScope: { provider: 'cafe24', mallId: 'eastend', idPrefix: 'p1:' } } as any;
const body = { member_id: 'm1', name: '가입자', cellphone: '010-0000-0000', created_date: '2026-12-05T10:00:00+09:00', sms: 'T' };
const settle = () => new Promise((r) => setTimeout(r, 20));

describe('D6 90032 가입 원문 = 회원마다 가입 사건 한 번 · 기록 뒤 즉시 진입', () => {
  it('새 회원 = 가입 사건 하나(몰 범위 회원 키 · 발생 = 원문 가입 시각 · 몰) → 즉시 진입에 그 사건 id', async () => {
    await cafe24Adapter.processWebhookEvent('co1', 'customer.created', body, ctx);
    await settle();
    expect(track).toHaveBeenCalledTimes(1);
    expect(track.mock.calls[0][0]).toBe('co1');
    expect(track.mock.calls[0][1]).toMatchObject({
      source: 'cafe24', eventName: 'custom_member_joined', externalId: 'p1:m1',
      occurredAt: '2026-12-05T10:00:00+09:00', properties: { member_key: 'p1:m1', mall_id: 'eastend' },
    });
    expect(enterSignals).toHaveBeenCalledWith('co1', [{ eventName: 'custom_member_joined', eventId: 'e1' }]);
  });

  it('이미 있던 고객이 가입(고객 행 새로 생기지 않음) = 그래도 가입 사건 하나 · 기존 신규 가입 감시는 부르지 않음(지금 그대로)', async () => {
    identify.mockImplementation(async () => ({ customerId: 'c1', linkId: 'l1', wasCreated: false, wasMerged: true }));
    await cafe24Adapter.processWebhookEvent('co1', 'customer.created', body, ctx);
    await settle();
    expect(track).toHaveBeenCalledTimes(1);
    expect(enterSignals).toHaveBeenCalledTimes(1);
    expect(enterSignup).not.toHaveBeenCalled();
  });

  it('같은 회원 키의 가입 사건이 이미 있음(재전송 · 보완 사본) = 쓰지 않음 · 즉시 진입 0', async () => {
    HAVE = true;
    await cafe24Adapter.processWebhookEvent('co1', 'customer.created', body, ctx);
    await settle();
    expect(track).not.toHaveBeenCalled();
    expect(enterSignals).not.toHaveBeenCalled();
  });

  it('회원 정보 수정(customer.updated) = 가입 사건 0', async () => {
    await cafe24Adapter.processWebhookEvent('co1', 'customer.updated', body, ctx);
    await settle();
    expect(track).not.toHaveBeenCalled();
    expect(enterSignals).not.toHaveBeenCalled();
  });

  it('가입 시각이 없는 원문 = 발생 = 받은 시각', async () => {
    const { created_date: _d, ...noDate } = body;
    await cafe24Adapter.processWebhookEvent('co1', 'customer.created', noDate, ctx);
    await settle();
    expect(track.mock.calls[0][1]).toMatchObject({ occurredAt: '2026-12-05T01:00:00.000Z' });
  });

  it('기존 신규 가입 여정 즉시 감시 = 고객이 새로 생긴 가입만(지금 그대로)', async () => {
    await cafe24Adapter.processWebhookEvent('co1', 'customer.created', body, ctx);
    await settle();
    expect(enterSignup).toHaveBeenCalledWith('co1');
  });
});

describe('D6 트리거 계약 = 사건 커서 · 사건마다 · 즉시 · 재진입 0일 · 기존 신규 가입은 하루 묶음 그대로', () => {
  it('custom_member_joined', () => {
    expect(resolveCdpCursorEventName('custom_member_joined')).toBe('custom_member_joined');
    expect(classifyJourneyTrigger('custom_member_joined')).toBe('event_cursor');
    expect(getTriggerContract('custom_member_joined')).toMatchObject({ key: 'member_joined', cls: 'event', implemented: true, reentryRequired: true, cooldownMinDays: 0, sendTiming: 'immediate', lane: 'moment' });
    expect(getTriggerContract('custom_member_joined')?.perEvent).toBe(true);   // ★Codex D6 1R #1 — 같은 고객의 두 몰 가입 = 사건마다 한 통(정기 회차 보류)
    expect(reentryFloorDays('custom_member_joined')).toBe(0);
  });
  it('customer.created = daily 그대로', () => {
    expect(sendTimingForTrigger('customer.created')).toBe('daily');
  });
});
