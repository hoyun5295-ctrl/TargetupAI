/**
 * C178 수신 CT 받은 시각 선택 칸(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §3 단계 3 · §5-10 · C13)
 *
 * 기대값 출처 = 설계서 §3 단계 3: 받은 시각 = 원문의 `_observed_at`(보완 워커만 씀 · 수신 CT 가 받은 원문의 같은 이름 칸은 지움) → 없으면 `created_at`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const q = vi.fn();
vi.mock('../../config/database', () => ({ query: (...a: any[]) => q(...a) }));
const processWebhookEvent = vi.fn(async (..._a: any[]): Promise<any> => undefined);
vi.mock('../provider-registry', () => ({ getProvider: () => ({ processWebhookEvent }) }));
vi.mock('../integration-scope', () => ({ integrationRowScopeOf: async () => ({ storeCode: null, idPrefix: null }) }));

import { deliverWebhookToCompanies, processClaimedDelivery } from '../cdp-webhook-delivery';

const CO = '00000000-0000-0000-0000-0000000000c1';
beforeEach(() => {
  q.mockReset();
  processWebhookEvent.mockClear();
  q.mockImplementation(async (sql: string) => (/INSERT INTO cdp_webhook_deliveries/.test(sql) ? { rows: [] } : { rows: [], rowCount: 0 }));
});
const storedPayload = () => JSON.parse(q.mock.calls.find((c) => /INSERT INTO cdp_webhook_deliveries/.test(c[0]))![1][4]);

describe('적재 = 받은 원문의 _observed_at 은 지우고 · 보완 워커가 준 값만 싣는다', () => {
  it('라우트 호출(선택 칸 없음) · 원문에 _observed_at 이 끼어 와도 = 저장 원문에 없음', async () => {
    await deliverWebhookToCompanies({ source: 'cafe24', companyIds: [CO], event: 'order.created', idempotencyKey: 'k1', payload: { resource: { order_id: 'A' }, _observed_at: '2020-01-01T00:00:00Z' }, mallId: 'm', logTag: 't' });
    const p = storedPayload();
    expect(p._observed_at).toBeUndefined();
    expect(p._mall_id).toBe('m');
  });
  it('보완 워커 호출 = 로그 requested_time 을 _observed_at 으로', async () => {
    await deliverWebhookToCompanies({ source: 'cafe24', companyIds: [CO], event: 'order.created', idempotencyKey: 'k2', payload: { resource: { order_id: 'A' } }, mallId: 'm', logTag: 't', observedAt: '2026-12-05T01:02:03.000Z' });
    expect(storedPayload()._observed_at).toBe('2026-12-05T01:02:03.000Z');
  });
});

describe('처리 = _observed_at 이 있으면 그 값 · 없거나 글자가 시각이 아니면 created_at', () => {
  const row = (payload: any) => ({ id: 'd1', company_id: CO, source: 'cafe24', webhook_event: 'order.created', payload, retry_count: 0, created_at: '2026-12-05T09:00:00.000Z' });
  it('세 갈래', async () => {
    await processClaimedDelivery(row({ resource: {}, _mall_id: 'm', _observed_at: '2026-12-03T00:00:00.000Z' }) as any, false);
    await processClaimedDelivery(row({ resource: {}, _mall_id: 'm' }) as any, false);
    await processClaimedDelivery(row({ resource: {}, _mall_id: 'm', _observed_at: 'not-a-time' }) as any, false);
    expect(processWebhookEvent.mock.calls.map((c) => c[3].observedAt)).toEqual(['2026-12-03T00:00:00.000Z', '2026-12-05T09:00:00.000Z', '2026-12-05T09:00:00.000Z']);
  });
});
