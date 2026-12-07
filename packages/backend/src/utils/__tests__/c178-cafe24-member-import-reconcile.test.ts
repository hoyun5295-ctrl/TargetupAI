/**
 * C178 카페24 기존 회원 가져오기 · 빠진 웹훅 보완 워커 계약 시험(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-9 · §5-10 · C13 · C16)
 *
 * 기대값 출처 = 카페24 API 문서(2026-12-05 열람):
 *   customersprivacy = search_type member_id · since_member_id(직전 쪽 마지막 회원아이디) · sms T/F · limit ≤ 1000 · 응답 `customersprivacy[]`(sms 칸 없음)
 *   webhooks/logs = since_log_id · requested_start_date · limit ≤ 10000 · 응답 `logs[]` · request_body = 보낸 원문 JSON 글자 · success T/F
 * 멱등키 기대값 = 수신 라우트(routes/cafe24.ts)가 쓰는 cafe24Adapter.buildIdempotencyKey(이벤트, extractWebhookResource, 원문).
 * 실 PG(옛 가입일 = 가입 여정 0 · 같은 회원 두 번 = 고객 1행)는 C16 실 PG 시험이 본다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const q = vi.fn();
vi.mock('../../config/database', () => ({ query: (...a: any[]) => q(...a) }));
vi.mock('../integration-scope', () => ({ integrationRowScopeOf: async () => ({ storeCode: 'S1', idPrefix: 'p1:' }) }));
const api = vi.fn();
const identify = vi.fn(async (..._a: any[]) => ({ customerId: 'c', wasCreated: true }));
let PRIVACY = true;
vi.mock('../cafe24-client', async () => {
  const real = await vi.importActual<any>('../cafe24-client');
  return {
    cafe24HasPrivacy: () => PRIVACY,
    cafe24ApiCall: (...a: any[]) => api(...a),
    identifyCafe24Member: (...a: any[]) => identify(...a),
    mapCafe24EventNo: real.mapCafe24EventNo,
    cafe24Adapter: real.cafe24Adapter,
    cafe24WebhookIdempotencyKey: real.cafe24WebhookIdempotencyKey,
    cafe24DateTime: real.cafe24DateTime,
    getCafe24Integration: async () => null,
  };
});
const deliver = vi.fn(async (..._a: any[]) => ({ recorded: 1, duplicate: 0 }));
vi.mock('../cdp-webhook-delivery', async () => {
  const real = await vi.importActual<any>('../cdp-webhook-delivery');
  return { extractWebhookResource: real.extractWebhookResource, deliverWebhookToCompanies: (...a: any[]) => deliver(...a) };
});
const alert = vi.fn(async (..._a: any[]) => 1);
vi.mock('../system-alert', () => ({ sendSystemAlert: (...a: any[]) => alert(...a) }));

import { continueCafe24MemberImport } from '../cafe24-member-import';
import { reconcileCafe24WebhookLogs } from '../cafe24-webhook-reconcile-worker';

const INTEG = { id: 'i1', companyId: 'co1', mallId: 'eastend', scope: 'x' } as any;
let importState: any = null;
let logCursor: string | null = null;
let haveKeys: string[] = [];
const saves: Array<{ state: any; mark: string }> = [];
const cursorSaves: string[] = [];
beforeEach(() => {
  q.mockReset(); api.mockReset(); identify.mockClear(); deliver.mockClear(); alert.mockClear();
  PRIVACY = true; importState = null; logCursor = null; haveKeys = []; saves.length = 0; cursorSaves.length = 0;
  q.mockImplementation(async (sql: string, p: any[]) => {
    if (/meta->'cafe24_member_import' AS s/.test(sql)) return { rows: [{ s: importState }] };
    if (/'cafe24_member_import', \$2::jsonb/.test(sql)) { importState = JSON.parse(p[1]); saves.push({ state: importState, mark: p[2] }); return { rows: [] }; }
    if (/webhook_log_cursor' AS c/.test(sql)) return { rows: [{ c: logCursor }] };
    if (/'webhook_log_cursor', \$2::text/.test(sql)) { logCursor = p[1]; cursorSaves.push(p[1]); return { rows: [] }; }
    if (/FROM cdp_webhook_deliveries/.test(sql)) return { rows: (p[1] as string[]).filter((k) => haveKeys.includes(k)).map((k) => ({ idempotency_key: k })) };
    return { rows: [] };
  });
});

const members = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ member_id: `m${from + i}`, cellphone: '010-0000-0000', name: 'x', created_date: '2020-01-01T00:00:00+09:00' }));

describe('C16 회원 가져오기 = sms T 끝까지 → sms F 끝까지 · 갈래 = 동의 값 · 쪽마다 커서 저장', () => {
  it('권한 없음 = 조회 · 저장 0', async () => {
    PRIVACY = false;
    expect(await continueCafe24MemberImport(INTEG)).toEqual({ imported: 0, finished: false });
    expect(api).not.toHaveBeenCalled();
    expect(saves).toHaveLength(0);
  });
  it('T 1000(가득) → T 5 → F 0 = 한 회차에 끝 · 진행 표시 켬 → 끔', async () => {
    api.mockResolvedValueOnce({ customersprivacy: members(1000) })
      .mockResolvedValueOnce({ customersprivacy: members(5, 1000) })
      .mockResolvedValueOnce({ customersprivacy: [] });
    const r = await continueCafe24MemberImport(INTEG);
    expect(r).toEqual({ imported: 1005, finished: true });
    expect(api.mock.calls.map((c) => [c[1], c[2].query])).toEqual([
      ['/customersprivacy', { search_type: 'member_id', sms: 'T', limit: 1000 }],
      ['/customersprivacy', { search_type: 'member_id', sms: 'T', limit: 1000, since_member_id: 'm999' }],
      ['/customersprivacy', { search_type: 'member_id', sms: 'F', limit: 1000 }],
    ]);
    expect(identify.mock.calls.every((c) => c[2].smsOptIn === true && c[2].storeCode === 'S1' && c[2].idScope.idPrefix === 'p1:' && Number.isFinite(Date.parse(c[2].consentAt)))).toBe(true);
    expect(saves[0].mark).toBe('on');
    expect(saves[saves.length - 1].mark).toBe('off');
    expect(importState).toMatchObject({ imported: 1005, skipped: 0 });
    expect(importState.finished_at).toBeTruthy();
  });
  it('F 갈래 회원 = smsOptIn false · 끝난 연동 = 다시 읽지 않음', async () => {
    importState = { phase: 'F', since: null, started_at: '2026-12-05T00:00:00.000Z', imported: 0, skipped: 0 };
    api.mockResolvedValueOnce({ customersprivacy: members(2) });
    expect(await continueCafe24MemberImport(INTEG)).toEqual({ imported: 2, finished: true });
    expect(identify.mock.calls.map((c) => c[2].smsOptIn)).toEqual([false, false]);
    api.mockClear();
    expect(await continueCafe24MemberImport(INTEG)).toEqual({ imported: 0, finished: true });
    expect(api).not.toHaveBeenCalled();
  });
});

describe('C13 보완 = 그 회사 전달 행이 없는 원문만 · 받은 시각 = requested_time · 커서 = 마지막 log_id', () => {
  const body = (order: string, eventNo = 90023) => ({ event_no: eventNo, resource: { mall_id: 'eastend', order_id: order, event_code: 'create_order' } });
  const log = (id: string, b: any, success = 'T', at = '2026-12-05T10:00:00+09:00') => ({ log_id: id, event_no: b.event_no, requested_time: at, request_body: JSON.stringify(b), success });
  const routeKey = async (b: any) => {
    const real = await vi.importActual<any>('../cafe24-client');
    const d = await vi.importActual<any>('../cdp-webhook-delivery');
    const event = real.mapCafe24EventNo(b.event_no);
    return real.cafe24Adapter.buildIdempotencyKey(event, d.extractWebhookResource('cafe24', b), b);
  };
  it('행 있음 0 · 행 없음 1 · 같은 원문 재발송 로그 1번 · 모르는 이벤트 0 · 처음 = 최근 3일 · 커서 저장', async () => {
    haveKeys = [await routeKey(body('A'))];
    api.mockResolvedValueOnce({ logs: [log('L1', body('A')), log('L2', body('B'), 'F', '2026-12-04T09:00:00+09:00'), log('L3', body('B'), 'T'), log('L4', body('Z', 99999))] });
    const r = await reconcileCafe24WebhookLogs(INTEG);
    expect(r).toEqual({ scanned: 4, delivered: 1, failedAtCafe24: 1 });
    expect(deliver).toHaveBeenCalledTimes(1);
    const d = (deliver.mock.calls[0] as any[])[0];
    expect(d).toMatchObject({ source: 'cafe24', companyIds: ['co1'], event: 'order.created', mallId: 'eastend', observedAt: '2026-12-04T09:00:00+09:00', payload: body('B') });
    expect(d.idempotencyKey).toBe(await routeKey(body('B')));
    const qy = api.mock.calls[0][2].query;
    expect(qy.since_log_id).toBeUndefined();
    expect(Date.now() - Date.parse(qy.requested_start_date)).toBeGreaterThan(3 * 24 * 3600 * 1000 - 60_000);
    expect(cursorSaves).toEqual(['L4']);
    expect(alert).not.toHaveBeenCalled();
  });
  // ★ 2026-12-07 운영 422 「Invalid date format (parameter.requested_start_date)」 — toISOString(밀리초 · Z)을 보냄.
  //   기대값 출처 = 카페24 GET API 사용 가이드 「날짜 형식: ISO 8601 (YYYY-MM-DDTHH:MM:SS+09:00)」 · 손 계산(02:24:04Z + 9시간 − 3일).
  it('처음 조회 시작일시 = 카페24 문서 형식 KST YYYY-MM-DDTHH:MM:SS+09:00(밀리초 · Z 없음)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T02:24:04.123Z'));
    try {
      api.mockResolvedValueOnce({ logs: [] });
      await reconcileCafe24WebhookLogs(INTEG);
      expect(api.mock.calls[0][2].query.requested_start_date).toBe('2026-12-04T11:24:04+09:00');
    } finally {
      vi.useRealTimers();
    }
  });
  it('cafe24DateTime = KST 로 날짜 · 해가 넘어간다', async () => {
    const real = await vi.importActual<any>('../cafe24-client');
    expect(real.cafe24DateTime(new Date('2026-12-31T15:30:00.999Z'))).toBe('2027-01-01T00:30:00+09:00');
  });
  it('커서가 있으면 since_log_id · 카페24 쪽 실패 10건 이상 = 경보', async () => {
    logCursor = 'L4';
    haveKeys = await Promise.all(Array.from({ length: 10 }, (_, i) => routeKey(body(`F${i}`))));
    api.mockResolvedValueOnce({ logs: Array.from({ length: 10 }, (_, i) => log(`M${i}`, body(`F${i}`), 'F')) });
    const r = await reconcileCafe24WebhookLogs(INTEG);
    expect(api.mock.calls[0][2].query).toEqual({ since_log_id: 'L4', limit: 1000 });
    expect(r).toEqual({ scanned: 10, delivered: 0, failedAtCafe24: 10 });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(cursorSaves).toEqual(['M9']);
  });
  it('★Codex 구현 1R #6 · 2R #1 #3 전이 식별 없는 원문(재고 · 일괄 주문) = 전달마다 다른 키(같은 분 안 두 번째 재입고 · 같은 묶음의 취소 확정이 버려지지 않게) · 같은 시각 = 같은 키(보완 워커 다시 읽기) · 보완 워커 = 로그 requested_time 으로 같은 함수', async () => {
    const real = await vi.importActual<any>('../cafe24-client');
    const stock = { event_no: 90150, resource: { mall_id: 'eastend', product_no: '7', sold_out_by_current_shop: 'F' } };
    const k = (at: string) => real.cafe24WebhookIdempotencyKey('product.stock', stock.resource, stock, at);
    expect(k('2026-12-05T10:00:05+09:00')).not.toBe(k('2026-12-05T10:00:55+09:00'));
    expect(k('2026-12-05T10:00:05+09:00')).toBe(k('2026-12-05T10:00:05+09:00'));
    expect(k('2026-12-05T10:00:05+09:00')).not.toBe(k('2026-12-05T15:00:05+09:00'));
    // 일괄 주문(event_code 없음 · 쉼표 묶음 또는 한 건) = 같은 글자 · 다른 시각 = 다른 키
    const bulk = { event_no: 90072, resource: { mall_id: 'eastend', order_id: 'A,B' } };
    const bk = (b: any, at: string) => real.cafe24WebhookIdempotencyKey('order.cancelled', b.resource, b, at);
    expect(bk(bulk, '2026-12-05T10:00:05+09:00')).not.toBe(bk(bulk, '2026-12-05T10:00:06+09:00'));
    const one = { event_no: 90073, resource: { mall_id: 'eastend', order_id: 'A' } };
    expect(real.cafe24WebhookIdempotencyKey('order.refunded', one.resource, one, '2026-12-05T10:00:05+09:00'))
      .not.toBe(real.cafe24WebhookIdempotencyKey('order.refunded', one.resource, one, '2026-12-05T11:00:05+09:00'));
    const o = body('A');   // 재고 밖 = 받은 시각과 무관(CT-85 그대로 · 수신 라우트 키와 같음)
    expect(real.cafe24WebhookIdempotencyKey('order.created', o.resource, o, '2026-12-06T10:00:05+09:00')).toBe(await routeKey(o));
    haveKeys = [k('2026-12-05T10:00:05+09:00')];
    api.mockResolvedValueOnce({ logs: [log('S1', stock, 'T', '2026-12-05T10:00:05+09:00'), log('S2', stock, 'T', '2026-12-05T15:00:05+09:00')] });
    expect((await reconcileCafe24WebhookLogs(INTEG)).delivered).toBe(1);
    expect((deliver.mock.calls[0] as any[])[0]).toMatchObject({ event: 'product.stock', observedAt: '2026-12-05T15:00:05+09:00', idempotencyKey: k('2026-12-05T15:00:05+09:00') });
  });
});
