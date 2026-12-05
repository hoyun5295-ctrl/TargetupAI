// replaces: none
/**
 * C178 카페24 주문 · CS 알림 — 실 PostgreSQL(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §8 실 PG 시험 C7 · C10 · C11 · C12 · C13 · C16 · C17)
 *
 * 운영 문장을 글자 그대로 돌린다(표 = 운영 schema-only 덤프 사본 · 시작 사건 CHECK = 원장 C178-DDL-1 블록을 이 사본에 얹는다).
 * 기대값 출처 = 설계서 §8 표(같은 주문 같은 신호 1행 · 한 사건 한 진입 · 주문마다 보류 · 10분 넘은 열린 실행 = 보류 안 함 ·
 *   보완 = 행 없는 원문만 · 받은 시각 = 로그 requested_time · 3일 지난 사건 = 진입 0 · 회원 두 번 = 고객 1행 · 옛 가입일 = 신규 아님 ·
 *   관심 재입고 = 이 몰 장바구니 · 그 뒤 주문 없음 · 7일 한 번).
 * 고객 번호 = 010-0000-xxxx(도달 불가 대역).
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'crypto';

vi.mock('../system-alert', () => ({ sendSystemAlert: async () => 1, alertPassFailures: async () => undefined }));
const processWebhookEvent = vi.fn(async (..._a: any[]): Promise<any> => undefined);
vi.mock('../provider-registry', async () => ({ ...(await vi.importActual<any>('../provider-registry')), getProvider: () => ({ processWebhookEvent }) }));
const api = vi.fn();
let INTEG: any = null;
vi.mock('../cafe24-client', async () => ({
  ...(await vi.importActual<any>('../cafe24-client')),
  cafe24ApiCall: (...a: any[]) => api(...a),
  getCafe24Integration: async () => INTEG,
  fetchCafe24ProductsByNoRaw: async (i: any, nos: string[]) => ((await api(i, '/products', { query: { product_no: nos.join(',') } })) ?? {}).products ?? [],
  fetchCafe24VariantRaw: async (i: any, no: string, vc: string) => ((await api(i, `/products/${no}/variants/${vc}`)) ?? {}).variant ?? null,
}));

// 재고 모듈을 카페24 클라이언트(흉내의 importActual)보다 먼저 올린다 — 실제 클라이언트가 정적으로 부르는 모듈이 그 안에서 처음 평가되면 그 모듈의 동적 import 가 흉내 대신 실제를 받는다
import { recordRestockInterest } from '../cafe24-restock-interest';
import { pool, query } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { recordOrderSignal } from '../cafe24-order-handle';
import { enterJourneyEventsNow, runJourneyTriggerWatcher } from '../journey-trigger-watcher';
import { ENTRY_EVENT_SUPERSEDED_SQL } from '../journey-goal-purchase';
import { reconcileCafe24WebhookLogs } from '../cafe24-webhook-reconcile-worker';
import { drainWebhookQueueForTest, deliverWebhookToCompanies } from '../cdp-webhook-delivery';
import { mapCafe24EventNo, cafe24Adapter, cafe24WebhookIdempotencyKey } from '../cafe24-client';
import { extractWebhookResource } from '../cdp-webhook-delivery';
import { continueCafe24MemberImport } from '../cafe24-member-import';
import { newSignupSql } from '../customer-joined-at';
import { syncOrder } from '../cdp-orders';
import { activateJourney } from '../journey-builder';
import { lockLineage } from '../journey-lineage';

let phoneSeq = 7800;
const phone = () => `0100000${String(phoneSeq++)}`;

async function company(name: string): Promise<{ co: string; owner: string }> {
  const co = randomUUID();
  const owner = randomUUID();
  await insertMinimalRow(pool, 'companies', { id: co, company_name: name });
  await insertMinimalRow(pool, 'users', { id: owner, company_id: co, user_type: 'admin', is_active: true, phone: phone(), login_id: `t-c178-${co.slice(0, 8)}` });
  return { co, owner };
}
async function customer(co: string): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'customers', { id, company_id: co, phone: phone(), is_active: true, sms_opt_in: true });
  return id;
}
async function link(co: string, customerId: string, externalId: string): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'cdp_identity_links', { id, company_id: co, source: 'cafe24', external_id: externalId, customer_id: customerId });
  return id;
}
/** 켜진 사건 여정 · 칸 하나(즉시 · 문자) · 커서 = 1시간 전(그 뒤 도착한 사건부터) */
async function journey(co: string, owner: string, trigger: string, cooldownDays = 0): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'journeys', {
    id, company_id: co, created_by: owner, name: `C178 ${trigger}`, status: 'active', start_kind: 'event', trigger_event: trigger,
    callback_number: '0212345678', allow_reentry: true, reentry_cooldown_days: cooldownDays,
  });
  await pool.query(`UPDATE journeys SET last_event_cursor = NOW() - INTERVAL '1 hour' WHERE id = $1`, [id]);
  await insertMinimalRow(pool, 'journey_steps', { id: randomUUID(), journey_id: id, step_order: 1, step_type: 'message', channel: 'sms', message_template: '안내', delay_mode: 'relative', delay_hours: 0 });
  return id;
}
/** 신호 행 직접(커서 시험 · 도착 순서를 손으로 정한다) — agoSec 초 전 도착 · 같은 시각 발생 */
async function signal(co: string, customerId: string, name: string, orderKey: string, agoSec: number): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'cdp_events', {
    id, company_id: co, customer_id: customerId, event_name: name, source: 'cafe24',
    properties: { order_id: orderKey, order_key: orderKey, signal_key: orderKey },
  });
  await pool.query(`UPDATE cdp_events SET created_at = NOW() - make_interval(secs => $2), occurred_at = NOW() - make_interval(secs => $2) WHERE id = $1`, [id, agoSec]);
  return id;
}
const entriesOf = async (journeyId: string): Promise<Array<{ customer: string; key: string | null; status: string }>> =>
  (await pool.query(
    `SELECT customer_id::text AS customer, entry_event_properties->'__entry'->>'key' AS key, status FROM journey_executions WHERE journey_id = $1 ORDER BY entered_at, id`,
    [journeyId],
  )).rows;

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C178-DDL-1'));
  await pool.query(ledgerBlockSql('C178-DDL-2'));   // 카페24 상품 재고 상태(재입고 한 번 · ★Codex 구현 4R)
  await pool.query(ledgerBlockSql('C98-DDL-2'));   // customers.joined_at(가입 근거 · 운영 1103 실행 · 덤프는 그 전)
  await pool.query(ledgerBlockSql('C99-DDL-1'));   // 주문 적재(syncOrder) 칸 · 운영 실행분 · 덤프는 그 전
  await pool.query(ledgerBlockSql('C99-DDL-2'));
});

describe('C7 신호 기록 = 한 전이 한 번', () => {
  it('같은 주문 같은 신호 두 번 = 1행 · 부분 환불 둘 = 2행 · 같은 환불 다시 = 그대로', async () => {
    const { co } = await company('C7 신호');
    const c = await customer(co);
    await link(co, c, 'm7');
    const sig = (kind: any, key: string) => ({ kind, key, occurredAt: new Date().toISOString(), props: { order_id: 'O7' } });
    const first = await recordOrderSignal(co, { orderKey: 'O7', externalId: 'm7', signal: sig('paid', 'O7') });
    const again = await recordOrderSignal(co, { orderKey: 'O7', externalId: 'm7', signal: sig('paid', 'O7') });
    expect(first).toBeTruthy();
    expect(again).toBeNull();
    await recordOrderSignal(co, { orderKey: 'O7', externalId: 'm7', signal: sig('refunded', 'R1') });
    await recordOrderSignal(co, { orderKey: 'O7', externalId: 'm7', signal: sig('refunded', 'R2') });
    await recordOrderSignal(co, { orderKey: 'O7', externalId: 'm7', signal: sig('refunded', 'R1') });
    const n = (await pool.query(
      `SELECT event_name, COUNT(*)::int AS n, MIN(customer_id::text) AS c FROM cdp_events WHERE company_id = $1 GROUP BY 1 ORDER BY 1`, [co],
    )).rows;
    expect(n).toEqual([{ event_name: 'custom_order_paid', n: 1, c }, { event_name: 'custom_order_refunded', n: 2, c }]);
  });
});

describe('C10 · C13(3일) 즉시 진입 = 한 사건 한 진입', () => {
  let co: string; let owner: string; let J: string;
  beforeAll(async () => {
    ({ co, owner } = await company('C10 즉시 진입'));
    J = await journey(co, owner, 'custom_order_paid');
  });

  it('신호 커밋 직후 즉시 진입 1 · 정기 회차가 나중에 같은 사건을 읽어도 그대로 1', async () => {
    const c = await customer(co);
    await link(co, c, 'm10');
    const ev = await recordOrderSignal(co, { orderKey: 'O10', externalId: 'm10', signal: { kind: 'paid', key: 'O10', occurredAt: new Date().toISOString(), props: { order_id: 'O10' } } });
    expect(await enterJourneyEventsNow(co, 'custom_order_paid', [ev!])).toBe(1);
    expect(await entriesOf(J)).toEqual([{ customer: c, key: ev, status: 'active' }]);
    // 실행이 끝난 뒤 정기 회차가 같은 사건을 읽는다(도착 2분 전으로 옮겨 창 안) = 진입 표식이 뺀다(재진입 대기 0 이라 다른 막는 것 없음)
    await pool.query(`UPDATE journey_executions SET status = 'completed', completed_at = NOW() WHERE journey_id = $1`, [J]);
    await pool.query(`UPDATE cdp_events SET created_at = NOW() - INTERVAL '2 minutes' WHERE id = $1`, [ev]);
    await runJourneyTriggerWatcher();
    expect((await entriesOf(J)).filter((x) => x.key === ev)).toHaveLength(1);
  });

  it('즉시 진입과 정기 회차가 같은 사건을 동시에 = 진입 1', async () => {
    const c = await customer(co);
    const ev = await signal(co, c, 'custom_order_paid', 'O11', 120);
    await Promise.all([enterJourneyEventsNow(co, 'custom_order_paid', [ev]), runJourneyTriggerWatcher()]);
    expect((await entriesOf(J)).filter((x) => x.key === ev)).toHaveLength(1);
  });

  it('발생이 도착보다 3일 넘게 앞선 사건(보완으로 늦게 들어온 옛 원문) = 진입 0', async () => {
    const c = await customer(co);
    const ev = await signal(co, c, 'custom_order_paid', 'O12', 0);
    await pool.query(`UPDATE cdp_events SET occurred_at = NOW() - INTERVAL '4 days' WHERE id = $1`, [ev]);
    expect(await enterJourneyEventsNow(co, 'custom_order_paid', [ev])).toBe(0);
  });
});

describe('C11 · C12 주문마다 = 그 고객만 보류 · 커서는 첫 보류 앞', () => {
  it('A1 · A2 · B1 = 이번 회차 A1 · B1 · 커서 = A1 · A1 실행이 끝난 다음 회차 A2 = 합 3', async () => {
    const { co, owner } = await company('C11 주문마다');
    const J = await journey(co, owner, 'custom_order_deposit_pending');
    const A = await customer(co);
    const B = await customer(co);
    const a1 = await signal(co, A, 'custom_order_deposit_pending', 'a1', 300);
    const a2 = await signal(co, A, 'custom_order_deposit_pending', 'a2', 290);
    const b1 = await signal(co, B, 'custom_order_deposit_pending', 'b1', 280);
    await runJourneyTriggerWatcher();
    expect((await entriesOf(J)).map((x) => x.key).sort()).toEqual([a1, b1].sort());
    expect((await pool.query(`SELECT last_event_cursor_id::text AS id FROM journeys WHERE id = $1`, [J])).rows[0].id).toBe(a1);
    // A 의 실행이 아직 열려 있음 = 다음 회차도 A2 보류(B1 = 이미 그 사건으로 들어옴)
    await runJourneyTriggerWatcher();
    expect(await entriesOf(J)).toHaveLength(2);
    await pool.query(`UPDATE journey_executions SET status = 'completed', completed_at = NOW() WHERE journey_id = $1 AND customer_id = $2`, [J, A]);
    await runJourneyTriggerWatcher();
    const all = await entriesOf(J);
    expect(all).toHaveLength(3);
    expect(all.filter((x) => x.customer === A).map((x) => x.key)).toEqual([a1, a2]);
    // 커서 = 이 회차가 읽은 마지막 행(B1 = 이미 그 사건으로 들어와 사건 행 SQL 이 뺀다 → 읽은 행 = A2 뿐)
    expect((await pool.query(`SELECT last_event_cursor_id::text AS id FROM journeys WHERE id = $1`, [J])).rows[0].id).toBe(a2);

    // C11 진입 무효 — A2 실행의 주문(a2)에 결제 신호가 저장되면 그 실행을 고른다 · B1 실행 = 고르지 않는다
    const execOf = async (key: string) => (await pool.query(`SELECT id::text FROM journey_executions WHERE journey_id = $1 AND entry_event_properties->'__entry'->>'key' = $2`, [J, key])).rows[0].id;
    const exA2 = await execOf(a2);
    const exB1 = await execOf(b1);
    await signal(co, A, 'custom_order_paid', 'a2', 0);
    const voided = await pool.query(ENTRY_EVENT_SUPERSEDED_SQL, [[exA2, exB1], co, ['custom_order_paid', 'custom_order_cancelled']]);
    expect(voided.rows.map((r) => String(r.id))).toEqual([exA2]);
  });

  it('열린 실행이 있는 고객 C 의 사건 뒤 D 의 사건 = D 는 이번 회차 · C 는 보류 · 커서 = C 사건 앞', async () => {
    const { co, owner } = await company('C11 다른 고객');
    const J = await journey(co, owner, 'custom_order_deposit_pending');
    const C = await customer(co);
    const D = await customer(co);
    await insertMinimalRow(pool, 'journey_executions', {
      id: randomUUID(), journey_id: J, customer_id: C, current_step_order: 1, status: 'active', entered_at: new Date(Date.now() - 60_000),
    });
    const c1 = await signal(co, C, 'custom_order_deposit_pending', 'c1', 200);
    const d1 = await signal(co, D, 'custom_order_deposit_pending', 'd1', 190);
    await runJourneyTriggerWatcher();
    expect((await entriesOf(J)).filter((x) => x.key).map((x) => [x.customer, x.key])).toEqual([[D, d1]]);
    const cur = (await pool.query(`SELECT last_event_cursor_id::text AS id FROM journeys WHERE id = $1`, [J])).rows[0].id;
    expect(cur).not.toBe(c1);
    expect(cur).not.toBe(d1);
  });

  it('C12 열린 실행이 들어온 지 10분 지남 = 보류 안 함 · 그 주문 안내는 따로 들어간다(주문마다 한 통 · 커서 지나감)', async () => {
    const { co, owner } = await company('C12 오래 열린 실행');
    const J = await journey(co, owner, 'custom_order_deposit_pending');
    const E = await customer(co);
    await insertMinimalRow(pool, 'journey_executions', {
      id: randomUUID(), journey_id: J, customer_id: E, current_step_order: 1, status: 'active', entered_at: new Date(Date.now() - 20 * 60_000),
    });
    const e1 = await signal(co, E, 'custom_order_deposit_pending', 'e1', 200);
    await runJourneyTriggerWatcher();
    expect((await entriesOf(J)).filter((x) => x.key).map((x) => [x.customer, x.key])).toEqual([[E, e1]]);
    expect((await pool.query(`SELECT last_event_cursor_id::text AS id FROM journeys WHERE id = $1`, [J])).rows[0].id).toBe(e1);
  });

  it('환불 재구매 = 7일 대기 중 같은 고객의 다른 환불은 들어가지 않는다(7일 안 광고 한 통 · 계약 최솟값 7 = 저장 대기일) · 다른 고객은 들어간다', async () => {
    const { co, owner } = await company('C12 환불 재구매');
    const J = await journey(co, owner, 'custom_order_refunded', 7);
    const R = await customer(co);
    const S = await customer(co);
    await insertMinimalRow(pool, 'journey_executions', {
      id: randomUUID(), journey_id: J, customer_id: R, current_step_order: 1, status: 'active', entered_at: new Date(Date.now() - 2 * 86_400_000),
    });
    const r2 = await signal(co, R, 'custom_order_refunded', 'r2', 200);
    const s1 = await signal(co, S, 'custom_order_refunded', 's1', 190);
    await runJourneyTriggerWatcher();
    expect((await entriesOf(J)).filter((x) => x.key).map((x) => [x.customer, x.key])).toEqual([[S, s1]]);
    expect((await pool.query(`SELECT last_event_cursor_id::text AS id FROM journeys WHERE id = $1`, [J])).rows[0].id).toBe(s1);
    expect(r2).toBeTruthy();
  });
});

describe('C13 보완 = 그 회사 전달 행이 없는 원문만 · 받은 시각 = requested_time · 커서 = 마지막 log_id', () => {
  const body = (order: string) => ({ event_no: 90023, resource: { mall_id: 'eastend13', order_id: order, event_code: 'create_order' } });
  const keyOf = (b: any) => cafe24Adapter.buildIdempotencyKey(mapCafe24EventNo(b.event_no) as string, extractWebhookResource('cafe24', b), b);
  let co: string; let integId: string;
  beforeAll(async () => {
    ({ co } = await company('C13 보완'));
    integId = randomUUID();
    await insertMinimalRow(pool, 'company_integrations', { id: integId, company_id: co, provider: 'cafe24', mall_id: 'eastend13', status: 'active', connected_at: new Date(), meta: {} });
  });
  beforeEach(() => { api.mockReset(); processWebhookEvent.mockClear(); });

  it('행 있음 0 · 행 없음 1(그 시각으로 처리) · 커서 저장 · 다음 회차 = since_log_id', async () => {
    await insertMinimalRow(pool, 'cdp_webhook_deliveries', {
      id: randomUUID(), company_id: co, source: 'cafe24', webhook_event: 'order.created', idempotency_key: keyOf(body('A')), payload: body('A'), status: 'processed', retry_count: 0,
    });
    const at = '2026-12-04T09:00:00+09:00';
    api.mockResolvedValueOnce({ logs: [
      { log_id: 'L1', event_no: 90023, requested_time: at, request_body: JSON.stringify(body('A')), success: 'T' },
      { log_id: 'L2', event_no: 90023, requested_time: at, request_body: JSON.stringify(body('B')), success: 'F' },
    ] });
    const integ = { id: integId, companyId: co, mallId: 'eastend13', scope: '' } as any;
    expect(await reconcileCafe24WebhookLogs(integ)).toEqual({ scanned: 2, delivered: 1, failedAtCafe24: 1 });
    await drainWebhookQueueForTest();
    const rows = (await pool.query(`SELECT idempotency_key, status, payload->>'_observed_at' AS seen FROM cdp_webhook_deliveries WHERE company_id = $1 ORDER BY created_at`, [co])).rows;
    expect(rows.map((r) => [r.idempotency_key, r.status])).toEqual([[keyOf(body('A')), 'processed'], [keyOf(body('B')), 'processed']]);
    expect(rows[1].seen).toBe(new Date(at).toISOString());
    expect(processWebhookEvent).toHaveBeenCalledTimes(1);
    expect((processWebhookEvent.mock.calls[0] as any[])[3].observedAt).toBe(new Date(at).toISOString());
    expect((await pool.query(`SELECT meta->>'webhook_log_cursor' AS c FROM company_integrations WHERE id = $1`, [integId])).rows[0].c).toBe('L2');

    api.mockResolvedValueOnce({ logs: [] });
    await reconcileCafe24WebhookLogs(integ);
    expect(api.mock.calls[1][2].query).toEqual({ since_log_id: 'L2', limit: 1000 });
  });
});

describe('C16 회원 가져오기 = 같은 회원 두 번 고객 1행 · 동의 = 그 줄 · 옛 가입일 = 신규 아님', () => {
  it('T(옛 회원 · 새 회원) → F(수신 거부 회원) · 두 번 돌려도 고객 셋 · 진행 표시 켬 → 끔', async () => {
    const { co } = await company('C16 회원 가져오기');
    const integId = randomUUID();
    await insertMinimalRow(pool, 'company_integrations', { id: integId, company_id: co, provider: 'cafe24', mall_id: 'eastend16', status: 'active', connected_at: new Date(), scope: 'mall.read_customer,mall.read_privacy', meta: {} });
    const integ = { id: integId, companyId: co, mallId: 'eastend16', scope: 'mall.read_customer,mall.read_privacy' } as any;
    const now = new Date().toISOString();
    const pages = () => {
      api.mockReset();
      api.mockResolvedValueOnce({ customersprivacy: [
        { member_id: 'old1', name: '옛 회원', cellphone: '010-0000-7901', created_date: '2019-03-01T10:00:00+09:00' },
        { member_id: 'new1', name: '새 회원', cellphone: '010-0000-7902', created_date: now },
      ] }).mockResolvedValueOnce({ customersprivacy: [
        { member_id: 'no1', name: '거부 회원', cellphone: '010-0000-7903', created_date: '2020-05-01T10:00:00+09:00' },
      ] });
    };
    pages();
    expect(await continueCafe24MemberImport(integ)).toEqual({ imported: 3, finished: true });
    const meta = (await pool.query(`SELECT meta FROM company_integrations WHERE id = $1`, [integId])).rows[0].meta;
    expect(meta.first_import_started_at).toBeUndefined();
    expect(meta.cafe24_member_import).toMatchObject({ phase: 'F', imported: 3, skipped: 0 });
    expect(meta.cafe24_member_import.finished_at).toBeTruthy();

    // 다시 처음부터(상태를 지우고) = 같은 회원 = 고객 그대로 셋
    await pool.query(`UPDATE company_integrations SET meta = meta - 'cafe24_member_import' WHERE id = $1`, [integId]);
    pages();
    await continueCafe24MemberImport(integ);
    const who = (await pool.query(
      `SELECT il.external_id, c.sms_opt_in, ${newSignupSql('c', `NOW() - INTERVAL '72 hours'`)} AS is_new
         FROM cdp_identity_links il JOIN customers c ON c.id = il.customer_id
        WHERE il.company_id = $1 AND il.source = 'cafe24' ORDER BY il.external_id`, [co],
    )).rows;
    expect(who).toEqual([
      { external_id: 'new1', sms_opt_in: true, is_new: true },
      { external_id: 'no1', sms_opt_in: false, is_new: false },
      { external_id: 'old1', sms_opt_in: true, is_new: false },
    ]);
    expect((await pool.query(`SELECT COUNT(*)::int AS n FROM customers WHERE company_id = $1`, [co])).rows[0].n).toBe(3);
  });
});

describe('C26 카페24 가입 즉시(D6) = 90032 원문 → 회원마다 가입 사건 한 행 → 즉시 진입 · 첫 칸 = 지금', () => {
  const ctx = (mallId: string) => ({ observedAt: new Date().toISOString(), storeCode: null, idScope: { provider: 'cafe24', mallId, idPrefix: '' } }) as any;
  it('새 회원 · 같은 원문 다시 = 사건 1 · 이미 있던 고객의 가입 = 사건 1 · 켜진 가입 즉시 여정 = 둘 다 진입 · 첫 칸 시각 = 지금(다음 날 아침 아님)', async () => {
    const { co, owner } = await company('C18 가입 즉시');
    const J = await journey(co, owner, 'custom_member_joined');   // DB 시작 사건 목록(원장 C178-DDL-1)이 받아야 저장된다
    await pool.query(`UPDATE journey_steps SET channel = 'kakao' WHERE journey_id = $1`, [J]);   // 정보성 알림톡 칸(밤 예외 · 시각 = 계약 갈래만 본다)
    const now = new Date().toISOString();
    const fresh = { member_id: 'join1', name: '새 가입자', cellphone: phone(), created_date: now, sms: 'T' };
    await cafe24Adapter.processWebhookEvent(co, 'customer.created', fresh, ctx('eastend18'));
    await cafe24Adapter.processWebhookEvent(co, 'customer.created', fresh, ctx('eastend18'));   // 재전송 · 보완 사본
    const before = await customer(co);   // 비회원 주문 · 명단으로 먼저 있던 고객(같은 번호)
    const beforePhone = (await pool.query(`SELECT phone FROM customers WHERE id = $1`, [before])).rows[0].phone;
    await cafe24Adapter.processWebhookEvent(co, 'customer.created', { member_id: 'join2', name: '먼저 있던 고객', cellphone: beforePhone, created_date: now, sms: 'T' }, ctx('eastend18'));
    await cafe24Adapter.processWebhookEvent(co, 'customer.updated', { member_id: 'join2', name: '정보 수정', cellphone: beforePhone, sms: 'T' }, ctx('eastend18'));

    const evs = (await pool.query(
      `SELECT e.customer_id::text AS c, e.properties->>'member_key' AS k FROM cdp_events e WHERE e.company_id = $1 AND e.event_name = 'custom_member_joined' ORDER BY k`, [co],
    )).rows;
    const freshId = (await pool.query(`SELECT customer_id::text AS c FROM cdp_identity_links WHERE company_id = $1 AND external_id = 'join1'`, [co])).rows[0].c;
    expect(evs).toEqual([{ c: freshId, k: 'join1' }, { c: before, k: 'join2' }]);

    // 어댑터가 응답을 기다리지 않고 부른 즉시 진입(enterSignalsNow)이 넣는다
    await vi.waitFor(async () => expect((await entriesOf(J)).map((x) => x.customer).sort()).toEqual([freshId, before].sort()), { timeout: 10000, interval: 100 });
    const late = (await pool.query(
      `SELECT COUNT(*)::int AS n FROM journey_executions WHERE journey_id = $1 AND next_run_at > NOW() + INTERVAL '1 minute'`, [J],
    )).rows[0].n;
    expect(late).toBe(0);
  });

  it('★Codex D6 1R #1 같은 고객의 두 몰 가입 사건 둘을 정기 회차가 함께 읽음 = 첫 사건 진입 · 둘째 보류 → 첫 실행이 끝난 다음 회차에 둘째 진입(사건마다 한 통)', async () => {
    const { co, owner } = await company('C26 두 몰 가입');
    const J = await journey(co, owner, 'custom_member_joined');
    await pool.query(`UPDATE journey_steps SET channel = 'kakao' WHERE journey_id = $1`, [J]);
    const c = await customer(co);
    const e1 = await signal(co, c, 'custom_member_joined', 'mallA:m1', 120);   // 즉시 진입이 둘 다 실패해 정기 회차가 줍는 경우
    const e2 = await signal(co, c, 'custom_member_joined', 'mallB:m1', 110);
    await runJourneyTriggerWatcher();
    expect((await entriesOf(J)).map((x) => x.key)).toEqual([e1]);
    await pool.query(`UPDATE journey_executions SET status = 'completed', completed_at = NOW() WHERE journey_id = $1`, [J]);
    await runJourneyTriggerWatcher();
    expect((await entriesOf(J)).map((x) => x.key)).toEqual([e1, e2]);
  });

  it('★Codex D6 2R #1 불수용 근거 실측 — 보완으로 늦게 온 둘째 가입(발생 = 도착 72시간 직전)이 보류된 사이 지금 기준 72시간이 지나도 다음 회차에 진입(3일 창 = 사건 자기 도착 시각 기준 · 시간이 지나도 바뀌지 않음)', async () => {
    const { co, owner } = await company('C26 늦은 둘째 가입');
    const J = await journey(co, owner, 'custom_member_joined');
    await pool.query(`UPDATE journey_steps SET channel = 'kakao' WHERE journey_id = $1`, [J]);
    const c = await customer(co);
    const e1 = await signal(co, c, 'custom_member_joined', 'mallA:m2', 120);
    const e2 = await signal(co, c, 'custom_member_joined', 'mallB:m2', 110);
    // 둘째 = 발생이 도착보다 71시간 59분 30초 앞(창 안) → 다음 회차 때는 지금 기준 72시간이 지난 발생
    await pool.query(`UPDATE cdp_events SET occurred_at = created_at - INTERVAL '71 hours 59 minutes 30 seconds' WHERE id = $1`, [e2]);
    await runJourneyTriggerWatcher();
    expect((await entriesOf(J)).map((x) => x.key)).toEqual([e1]);
    expect((await pool.query(`SELECT NOW() - occurred_at > INTERVAL '72 hours' AS past FROM cdp_events WHERE id = $1`, [e2])).rows[0].past).toBe(true);
    await pool.query(`UPDATE journey_executions SET status = 'completed', completed_at = NOW() WHERE journey_id = $1`, [J]);
    await runJourneyTriggerWatcher();
    expect((await entriesOf(J)).map((x) => x.key)).toEqual([e1, e2]);
  });
});

describe('C17 관심 재입고 = 이 몰 장바구니 30일 · 그 뒤 주문 없음 · 7일 한 번', () => {
  const ctx = (mallId: string) => ({ observedAt: new Date().toISOString(), storeCode: null, idScope: { provider: 'cafe24', mallId, idPrefix: '' } });
  const stock = { product_no: '7', sold_out_by_current_shop: 'F', product_name: '울 코트' };
  async function cart(co: string, linkId: string, customerId: string, props: Record<string, unknown>, agoDays: number): Promise<void> {
    const id = randomUUID();
    await insertMinimalRow(pool, 'cdp_events', { id, company_id: co, customer_id: customerId, identity_link_id: linkId, event_name: 'cart_add', source: 'cafe24', properties: props });
    await pool.query(`UPDATE cdp_events SET occurred_at = NOW() - make_interval(days => $2), created_at = NOW() - make_interval(days => $2) WHERE id = $1`, [id, agoDays]);
  }
  const restockRows = async (co: string): Promise<string[]> =>
    (await pool.query(`SELECT customer_id::text AS c FROM cdp_events WHERE company_id = $1 AND event_name = 'custom_restock_interest' ORDER BY 1`, [co])).rows.map((x) => x.c);
  async function cartAgoSec(co: string, linkId: string, customerId: string, mallId: string, agoSec: number): Promise<void> {
    const id = randomUUID();
    await insertMinimalRow(pool, 'cdp_events', { id, company_id: co, customer_id: customerId, identity_link_id: linkId, event_name: 'cart_add', source: 'cafe24', properties: { product_no: '7', mall_id: mallId } });
    await pool.query(`UPDATE cdp_events SET occurred_at = NOW() - make_interval(secs => $2), created_at = NOW() - make_interval(secs => $2) WHERE id = $1`, [id, agoSec]);
  }
  /** 상품 조회(지금 재고) = 판매 · 전시 중 · 품절 T/F · 품목 조회 = 재고 사용 · 수량 */
  const nowStock = (soldOut: 'T' | 'F', variantQty = 5) => api.mockImplementation(async (_i: any, path: string) => (
    path === '/products' ? { products: [{ product_no: 7, selling: 'T', display: 'T', sold_out: soldOut }] }
      : path.startsWith('/products/7/variants/') ? { variant: { variant_code: path.split('/').pop(), display: 'T', selling: 'T', use_inventory: 'T', quantity: variantQty } } : {}));
  const released = { product_no: '7', sold_out_by_current_shop: 'F' };   // 90150 품절 해제 원문
  const soldOut = { product_no: '7', sold_out_by_current_shop: 'T' };    // 90150 품절 원문
  async function mall(name: string, mallId: string): Promise<string> {
    const { co } = await company(name);
    const integId = randomUUID();
    await insertMinimalRow(pool, 'company_integrations', { id: integId, company_id: co, provider: 'cafe24', mall_id: mallId, status: 'active', connected_at: new Date(), scope: 'mall.read_product', meta: {} });
    INTEG = { id: integId, companyId: co, mallId, scope: 'mall.read_product' };
    return co;
  }
  beforeEach(() => { api.mockReset(); nowStock('F'); });

  it('★Codex 구현 2R #3 · 4R 같은 해제가 다시 옴 = 0(그 뒤 담은 고객 문자 0) · 품절을 본 뒤 해제 = 새 재입고 한 번', async () => {
    const co = await mall('C178 재입고 한 번', 'eastend23');
    const a = await customer(co); const la = await link(co, a, 'r1');
    const b = await customer(co); const lb = await link(co, b, 'r2');
    await cart(co, la, a, { product_no: '7', mall_id: 'eastend23' }, 2);
    expect(await recordRestockInterest(co, released, ctx('eastend23'))).toHaveLength(1);      // 재입고
    await cartAgoSec(co, lb, b, 'eastend23', 30);                                              // 재고 있을 때 담음
    expect(await recordRestockInterest(co, released, ctx('eastend23'))).toEqual([]);           // 같은 해제가 다시 옴
    nowStock('T');
    expect(await recordRestockInterest(co, soldOut, ctx('eastend23'))).toEqual([]);            // 품절
    nowStock('F');
    expect(await recordRestockInterest(co, released, ctx('eastend23'))).toHaveLength(1);      // 새 재입고 = b(a 는 7일 안)
    expect(await recordRestockInterest(co, released, ctx('eastend23'))).toEqual([]);
    expect(await restockRows(co)).toEqual([a, b].sort());
  });

  it('★Codex 구현 3R #1 품절이 보완으로 늦게 들어와도 그때 품절이면 = 품절로 봄 · 그 뒤 해제 = 새 재입고', async () => {
    const co = await mall('C178 3R #1 보완 품절', 'eastend31');
    const a = await customer(co); const la = await link(co, a, 'q1');
    expect(await recordRestockInterest(co, released, ctx('eastend31'))).toEqual([]);           // 첫 해제(관심 고객 없음)
    await cartAgoSec(co, la, a, 'eastend31', 30);
    nowStock('T');
    const lateCtx = { ...ctx('eastend31'), observedAt: new Date(Date.now() - 60_000).toISOString() };
    expect(await recordRestockInterest(co, soldOut, lateCtx)).toEqual([]);                     // 보완 품절(원래 시각 1분 전) · 지금 품절
    nowStock('F');
    expect(await recordRestockInterest(co, released, ctx('eastend31'))).toHaveLength(1);
    expect(await restockRows(co)).toEqual([a]);
  });

  it('★Codex 구현 3R #2 · 4R #1 품절 중 다시 온 옛 해제 = 문자 0 · 품절 재처리가 재입고 뒤에 끝나도 · 실제 해제 = 재입고 한 번', async () => {
    const co = await mall('C178 4R #1 품절 중 옛 해제', 'eastend41');
    const a = await customer(co); const la = await link(co, a, 'w1');
    const b = await customer(co); const lb = await link(co, b, 'w2');
    await cart(co, la, a, { product_no: '7', mall_id: 'eastend41' }, 2);
    expect(await recordRestockInterest(co, released, ctx('eastend41'))).toHaveLength(1);      // 09:00 해제 = a
    await cartAgoSec(co, lb, b, 'eastend41', 30);
    // 09:10 품절 전달 = 수신 줄 포화로 재처리 대기(아직 처리 안 함)
    nowStock('T');
    expect(await recordRestockInterest(co, released, ctx('eastend41'))).toEqual([]);           // 09:11 품절 중 09:00 해제가 다시 옴
    nowStock('F');
    expect(await recordRestockInterest(co, soldOut, ctx('eastend41'))).toEqual([]);            // 09:10 품절 재처리 = 이미 재입고 뒤(지금 재고 있음)
    expect(await recordRestockInterest(co, released, ctx('eastend41'))).toHaveLength(1);      // 09:25 실제 재입고 = b
    expect(await restockRows(co)).toEqual([a, b].sort());
  });

  it('★Codex 구현 4R #2 정상 처리한 품절 · 해제의 보완 사본(지금 재고 있음) = 이미 처리한 재입고를 다시 열지 않는다', async () => {
    const co = await mall('C178 4R #2 보완 사본', 'eastend42');
    const a = await customer(co); const la = await link(co, a, 'v1');
    const b = await customer(co); const lb = await link(co, b, 'v2');
    await cart(co, la, a, { product_no: '7', mall_id: 'eastend42' }, 2);
    nowStock('T');
    expect(await recordRestockInterest(co, soldOut, ctx('eastend42'))).toEqual([]);            // 10:00 품절
    nowStock('F');
    expect(await recordRestockInterest(co, released, ctx('eastend42'))).toHaveLength(1);      // 10:01 해제 = a
    await cartAgoSec(co, lb, b, 'eastend42', 30);                                              // 10:05 b 가 담음
    expect(await recordRestockInterest(co, soldOut, ctx('eastend42'))).toEqual([]);            // 10:10 보완 사본 품절
    expect(await recordRestockInterest(co, released, ctx('eastend42'))).toEqual([]);           // 10:10 보완 사본 해제
    expect(await restockRows(co)).toEqual([a]);
  });

  it('★Codex 구현 5R #1 옛 해제 사본이 실제 해제보다 먼저 처리돼 재입고를 깨워도 = 후보 기준 = 우리가 재입고를 본 때(그 사이 담은 고객 포함) · 뒤따른 해제 = 0', async () => {
    const co = await mall('C178 5R #1 사본 먼저', 'eastend51');
    const a = await customer(co); const la = await link(co, a, 'u1');
    const b = await customer(co); const lb = await link(co, b, 'u2');
    await cart(co, la, a, { product_no: '7', mall_id: 'eastend51' }, 2);
    const at = (agoMin: number) => ({ ...ctx('eastend51'), observedAt: new Date(Date.now() - agoMin * 60_000).toISOString() });
    expect(await recordRestockInterest(co, released, at(20))).toHaveLength(1);              // 09:00 재입고 = a
    await cartAgoSec(co, lb, b, 'eastend51', 15 * 60);                                      // 09:05 b 가 담음
    nowStock('T');
    expect(await recordRestockInterest(co, soldOut, at(10))).toEqual([]);                   // 09:10 품절(제때 처리)
    nowStock('F');                                                                           // 09:15 실제 재입고
    expect(await recordRestockInterest(co, released, at(20))).toHaveLength(1);              // 09:00 해제의 보완 사본이 먼저 처리 = b
    expect(await recordRestockInterest(co, released, ctx('eastend51'))).toEqual([]);        // 09:15 해제
    expect(await restockRows(co)).toEqual([a, b].sort());
  });

  it('★Codex 구현 5R #2 90075 품목 재입고 = 상품은 계속 판매 가능해도 그 품목 품절 → 해제 = 재입고 한 번 · 상품 단위(90150) 상태와 따로', async () => {
    const co = await mall('C178 5R #2 품목', 'eastend52');
    const a = await customer(co); const la = await link(co, a, 't1');
    await cart(co, la, a, { product_no: '7', mall_id: 'eastend52' }, 2);
    expect(await recordRestockInterest(co, released, ctx('eastend52'))).toHaveLength(1);    // 상품 단위 재입고(90150) = a · 상품 상태 = 재고 있음
    const b = await customer(co); const lb = await link(co, b, 't2');
    await cartAgoSec(co, lb, b, 'eastend52', 30);
    const white = { product_no: '7', variant_code: 'P0007W', product_name: '울 코트 흰색' };
    nowStock('F', 0);
    expect(await recordRestockInterest(co, { ...white, status_text: '품절' }, ctx('eastend52'))).toEqual([]);      // 흰색만 품절(상품은 판매 가능)
    nowStock('F', 4);
    expect(await recordRestockInterest(co, { ...white, status_text: '품절해제' }, ctx('eastend52'))).toHaveLength(1);   // 흰색 재입고 = b(a 는 7일 안)
    expect(await recordRestockInterest(co, { ...white, status_text: '품절해제' }, ctx('eastend52'))).toEqual([]);       // 다시 온 같은 해제
    expect(await restockRows(co)).toEqual([a, b].sort());
    const v = (await pool.query(`SELECT properties->>'variant_code' AS v FROM cdp_events WHERE company_id = $1 AND event_name = 'custom_restock_interest' AND customer_id = $2`, [co, b])).rows;
    expect(v).toEqual([{ v: 'P0007W' }]);
  });

  const white = { product_no: '7', variant_code: 'P0007W', product_name: '울 코트 흰색' };
  const tenMinAgo = (co: string) => pool.query(`UPDATE cafe24_stock_states SET seen_at = NOW() - INTERVAL '10 minutes' WHERE company_id = $1`, [co]);

  it('★Codex 구현 6R #1 장바구니 상한 = 그 단위를 재고 없음으로 처음 본 때 · 새 시각이 붙은 옛 해제 재전송이 먼저여도 원본이 먼저여도 같은 고객', async () => {
    for (const [mallId, resendFirst] of [['eastend61', true], ['eastend62', false]] as const) {
      const co = await mall(`C178 6R #1 ${mallId}`, mallId);
      const a = await customer(co); const la = await link(co, a, `${mallId}a`);
      const b = await customer(co); const lb = await link(co, b, `${mallId}b`);
      await cart(co, la, a, { product_no: '7', mall_id: mallId }, 2);                          // 흰색 품절 전에 담음
      nowStock('F', 0);
      expect(await recordRestockInterest(co, { ...white, status_text: '품절' }, ctx(mallId))).toEqual([]);   // 09:10 흰색 품절을 봄
      await tenMinAgo(co);
      await cartAgoSec(co, lb, b, mallId, 5 * 60);                                              // 09:15 b 가 같은 상품(판매 중인 다른 품목)을 담음
      nowStock('F', 4);                                                                          // 09:20 흰색 실제 재입고
      const resend = { ...ctx(mallId), observedAt: new Date(Date.now() - 9 * 60_000).toISOString() };   // 09:11 에 받은 옛 해제 재전송
      const rel = { ...white, status_text: '품절해제' };
      const first = await recordRestockInterest(co, rel, resendFirst ? resend : ctx(mallId));
      const second = await recordRestockInterest(co, rel, resendFirst ? ctx(mallId) : resend);
      expect([first.length, second.length]).toEqual([1, 0]);
      expect(await restockRows(co)).toEqual([a]);
    }
  });

  it('★Codex 구현 7R #1 품절 → 짧은 재입고(못 봄) 사이 담음 → 다시 품절을 봄 → 재입고 = 그 고객 포함(상한 = 재고 없음을 마지막 본 때)', async () => {
    const co = await mall('C178 7R #1 두 번 품절', 'eastend71');
    const a = await customer(co); const la = await link(co, a, 'eastend71a');
    nowStock('T');
    expect(await recordRestockInterest(co, soldOut, ctx('eastend71'))).toEqual([]);           // 09:00 품절을 봄
    await pool.query(`UPDATE cafe24_stock_states SET seen_at = NOW() - INTERVAL '20 minutes' WHERE company_id = $1`, [co]);
    await cartAgoSec(co, la, a, 'eastend71', 17 * 60);                                         // 09:02 재입고(아직 처리 못 함) · 09:03 a 가 담음
    expect(await recordRestockInterest(co, soldOut, ctx('eastend71'))).toEqual([]);            // 09:05 다시 품절 · 품절 중 처리
    const late = { ...ctx('eastend71'), observedAt: new Date(Date.now() - 18 * 60_000).toISOString() };
    expect(await recordRestockInterest(co, released, late)).toEqual([]);                       // 09:02 해제가 두 번째 품절 중 보완 처리
    nowStock('F');
    expect(await recordRestockInterest(co, released, ctx('eastend71'))).toHaveLength(1);      // 09:20 재입고 = a
    expect(await restockRows(co)).toEqual([a]);
  });

  it('★Codex 구현 6R 장바구니 = 최근 30일(재입고를 본 때 기준) ~ 그 단위를 재고 없음으로 처음 본 때 · 품절이 길어도 30일 넘은 장바구니 0', async () => {
    const co = await mall('C178 6R 30일', 'eastend65');
    const a = await customer(co); const la = await link(co, a, 'eastend65a');
    const b = await customer(co); const lb = await link(co, b, 'eastend65b');
    await cart(co, la, a, { product_no: '7', mall_id: 'eastend65' }, 45);                     // 품절 25일 전 · 지금부터 45일 전
    await cart(co, lb, b, { product_no: '7', mall_id: 'eastend65' }, 25);                     // 품절 5일 전
    nowStock('T');
    expect(await recordRestockInterest(co, soldOut, ctx('eastend65'))).toEqual([]);
    await pool.query(`UPDATE cafe24_stock_states SET seen_at = NOW() - INTERVAL '20 days' WHERE company_id = $1`, [co]);   // 20일 전 품절을 봄
    nowStock('F');
    expect(await recordRestockInterest(co, released, ctx('eastend65'))).toHaveLength(1);
    expect(await restockRows(co)).toEqual([b]);
  });

  it('★Codex 구현 6R #2 같은 재입고의 90075 · 90150 이 따로 깨워도 = 재입고 뒤에 담은 고객 0(어느 쪽이 먼저든)', async () => {
    for (const [mallId, variantFirst] of [['eastend63', true], ['eastend64', false]] as const) {
      const co = await mall(`C178 6R #2 ${mallId}`, mallId);
      const a = await customer(co); const la = await link(co, a, `${mallId}a`);
      const b = await customer(co); const lb = await link(co, b, `${mallId}b`);
      await cart(co, la, a, { product_no: '7', mall_id: mallId }, 2);
      nowStock('T', 0);                                                                          // 마지막 품목 품절 = 상품도 품절
      expect(await recordRestockInterest(co, soldOut, ctx(mallId))).toEqual([]);
      expect(await recordRestockInterest(co, { ...white, status_text: '품절' }, ctx(mallId))).toEqual([]);
      await tenMinAgo(co);
      nowStock('F', 4);                                                                          // 함께 재입고
      const byVariant = () => recordRestockInterest(co, { ...white, status_text: '품절해제' }, ctx(mallId));
      const byProduct = () => recordRestockInterest(co, released, ctx(mallId));
      expect(await (variantFirst ? byVariant() : byProduct())).toHaveLength(1);                // a
      await cartAgoSec(co, lb, b, mallId, 120);                                                  // 재입고(3분 전쯤) 뒤 2분 전 b 가 담음 · 두 해제는 지금 처리
      expect(await (variantFirst ? byProduct() : byVariant())).toEqual([]);
      expect(await restockRows(co)).toEqual([a]);
    }
  });

  it('연동 하나: 이 몰 1 · 그 뒤 주문 0 · 다른 몰 0 · mall_id 없는 옛 행 1 · 31일 전 0 → 두 번째 = 0', async () => {
    const { co } = await company('C17 관심 재입고');
    const integId = randomUUID();
    await insertMinimalRow(pool, 'company_integrations', { id: integId, company_id: co, provider: 'cafe24', mall_id: 'eastend17', status: 'active', connected_at: new Date(), scope: 'mall.read_product', meta: {} });
    INTEG = { id: integId, companyId: co, mallId: 'eastend17', scope: 'mall.read_product' };
    const mk = async (ext: string) => { const c = await customer(co); return { c, l: await link(co, c, ext) }; };
    const here = await mk('h1');
    const bought = await mk('b1');
    const other = await mk('o1');
    const old = await mk('n1');
    const stale = await mk('s1');
    await cart(co, here.l, here.c, { product_no: '7', mall_id: 'eastend17' }, 5);
    await cart(co, bought.l, bought.c, { product_no: '7', mall_id: 'eastend17' }, 5);
    await insertMinimalRow(pool, 'cdp_events', { id: randomUUID(), company_id: co, customer_id: bought.c, event_name: 'purchase', source: 'cafe24', properties: {} });
    await cart(co, other.l, other.c, { product_no: '7', mall_id: 'othermall' }, 5);
    await cart(co, old.l, old.c, { product_no: '7' }, 5);
    await cart(co, stale.l, stale.c, { product_no: '7', mall_id: 'eastend17' }, 31);

    const first = await recordRestockInterest(co, stock, ctx('eastend17'));
    expect(first).toHaveLength(2);
    const got = (await pool.query(
      `SELECT customer_id::text AS c, properties->>'product_name' AS name, properties->>'mall_id' AS mall FROM cdp_events WHERE company_id = $1 AND event_name = 'custom_restock_interest' ORDER BY 1`, [co],
    )).rows;
    expect(got.map((x) => x.c).sort()).toEqual([here.c, old.c].sort());
    expect(got.every((x) => x.name === '울 코트' && x.mall === 'eastend17')).toBe(true);
    expect(await recordRestockInterest(co, stock, ctx('eastend17'))).toEqual([]);
  });

  it('연동 둘(같은 회사 다른 몰) = mall_id 없는 옛 행 0', async () => {
    const { co } = await company('C17 연동 둘');
    const integId = randomUUID();
    await insertMinimalRow(pool, 'company_integrations', { id: integId, company_id: co, provider: 'cafe24', mall_id: 'malla', status: 'active', connected_at: new Date(), scope: 'mall.read_product', meta: {} });
    await insertMinimalRow(pool, 'company_integrations', { id: randomUUID(), company_id: co, provider: 'cafe24', mall_id: 'mallb', status: 'active', connected_at: new Date(), scope: 'mall.read_product', meta: {} });
    INTEG = { id: integId, companyId: co, mallId: 'malla', scope: 'mall.read_product' };
    const c = await customer(co);
    const l = await link(co, c, 'x1');
    await cart(co, l, c, { product_no: '7' }, 5);
    expect(await recordRestockInterest(co, stock, ctx('malla'))).toEqual([]);
  });

  it('★Codex 구현 1R #7 보완으로 늦게 처리한 재입고 = 재입고 시각 뒤에 담은 장바구니는 고르지 않는다', async () => {
    const { co } = await company('C178 #7 재입고 뒤 장바구니');
    const integId = randomUUID();
    await insertMinimalRow(pool, 'company_integrations', { id: integId, company_id: co, provider: 'cafe24', mall_id: 'eastend7', status: 'active', connected_at: new Date(), scope: 'mall.read_product', meta: {} });
    INTEG = { id: integId, companyId: co, mallId: 'eastend7', scope: 'mall.read_product' };
    const before = await customer(co); const lb = await link(co, before, 'k1');
    const after = await customer(co); const la = await link(co, after, 'k2');
    await cart(co, lb, before, { product_no: '7', mall_id: 'eastend7' }, 2);                      // 재입고(1일 전) 앞
    const late = randomUUID();
    await insertMinimalRow(pool, 'cdp_events', { id: late, company_id: co, customer_id: after, identity_link_id: la, event_name: 'cart_add', source: 'cafe24', properties: { product_no: '7', mall_id: 'eastend7' } });
    await pool.query(`UPDATE cdp_events SET occurred_at = NOW() - INTERVAL '12 hours' WHERE id = $1`, [late]);   // 재입고 뒤
    const observedAt = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const out = await recordRestockInterest(co, stock, { observedAt, storeCode: null, idScope: { provider: 'cafe24', mallId: 'eastend7', idPrefix: '' } } as any);
    expect(out).toHaveLength(1);
    const got = (await pool.query(`SELECT customer_id::text AS c FROM cdp_events WHERE company_id = $1 AND event_name = 'custom_restock_interest'`, [co])).rows;
    expect(got.map((x) => x.c)).toEqual([before]);
  });

  it('★Codex 구현 1R #8 상품 이름 = 이 몰 장바구니에서만(같은 번호 다른 몰 이름 0) · 이 몰에 없으면 이 연동 상품 조회', async () => {
    const { co } = await company('C178 #8 몰별 상품 이름');
    const integId = randomUUID();
    await insertMinimalRow(pool, 'company_integrations', { id: integId, company_id: co, provider: 'cafe24', mall_id: 'malla8', status: 'active', connected_at: new Date(), scope: 'mall.read_product', meta: {} });
    await insertMinimalRow(pool, 'company_integrations', { id: randomUUID(), company_id: co, provider: 'cafe24', mall_id: 'mallb8', status: 'active', connected_at: new Date(), scope: 'mall.read_product', meta: {} });
    INTEG = { id: integId, companyId: co, mallId: 'malla8', scope: 'mall.read_product' };
    const a = await customer(co); const la = await link(co, a, 'a1');
    const b = await customer(co); const lb = await link(co, b, 'b1');
    await cart(co, la, a, { product_no: '7', mall_id: 'malla8', product_name: '울 코트' }, 5);
    await cart(co, lb, b, { product_no: '7', mall_id: 'mallb8', product_name: '운동화' }, 1);   // 더 최근 · 다른 몰
    api.mockClear();
    const noName = { product_no: '7', sold_out_by_current_shop: 'F' };
    expect(await recordRestockInterest(co, noName, ctx('malla8'))).toHaveLength(1);
    const got = (await pool.query(`SELECT properties->>'product_name' AS name FROM cdp_events WHERE company_id = $1 AND event_name = 'custom_restock_interest'`, [co])).rows;
    expect(got).toEqual([{ name: '울 코트' }]);
    expect(api.mock.calls.map((c: any[]) => c[1])).toEqual(['/products']);   // 재고 확인 한 번 · 이름은 이 몰 장바구니(같은 조회를 다시 부르지 않음)
  });
});

describe('★Codex 구현 2R #1 #3 전이 식별 없는 원문 = 같은 글자라도 다른 전달은 둘 다 받는다(전달 표 UNIQUE)', () => {
  it('같은 묶음 90072 두 번(취소 접수 → 취소 완료) · 같은 분 재입고 두 번 = 전달 행 둘씩 · 같은 시각 다시 = 중복', async () => {
    const { co } = await company('C178 2R 전달마다 키');
    const bulk = { event_no: 90072, resource: { mall_id: 'eastend21', order_id: 'A,B' } };
    const stock = { event_no: 90150, resource: { mall_id: 'eastend21', product_no: '7', sold_out_by_current_shop: 'F' } };
    const send = (event: string, b: any, at: string) => deliverWebhookToCompanies({
      source: 'cafe24', companyIds: [co], event, idempotencyKey: cafe24WebhookIdempotencyKey(event, b.resource, b, at), payload: b, mallId: 'eastend21', logTag: 't',
    });
    expect(await send('order.cancelled', bulk, '2026-12-05T10:00:05+09:00')).toEqual({ recorded: 1, duplicate: 0 });
    expect(await send('order.cancelled', bulk, '2026-12-05T10:00:40+09:00')).toEqual({ recorded: 1, duplicate: 0 });
    expect(await send('product.stock', stock, '2026-12-05T10:00:05+09:00')).toEqual({ recorded: 1, duplicate: 0 });
    expect(await send('product.stock', stock, '2026-12-05T10:00:55+09:00')).toEqual({ recorded: 1, duplicate: 0 });
    expect(await send('product.stock', stock, '2026-12-05T10:00:55+09:00')).toEqual({ recorded: 0, duplicate: 1 });
    await drainWebhookQueueForTest();
  });
});

describe('★Codex 구현 1R #4 결제 승격 = 몰이 알려 준 최초 주문(first_order)을 남긴다', () => {
  it('입금 전 주문(order_placed · first_order 없음) → 결제 원문 first_order F = purchase 행 F · 뒤 원문에 없으면 그대로', async () => {
    const { co } = await company('C178 승격 first_order');
    const ago = (sec: number) => new Date(Date.now() - sec * 1000).toISOString();
    const base = { source: 'cafe24', orderId: 'p1:FO1', externalId: 'p1:fo1', phone: phone(), totalAmount: 50000, currency: 'KRW', orderedAt: ago(3600) };
    await syncOrder(co, { ...base, status: 'pending', srcAt: ago(180) });
    await syncOrder(co, { ...base, status: 'paid', firstOrder: 'F', srcAt: ago(120) });
    const rows = async () => (await pool.query(
      `SELECT event_name, properties->>'first_order' AS fo FROM cdp_events WHERE company_id = $1 AND properties->>'order_id' = 'p1:FO1' AND event_name IN ('purchase', 'order_placed')`, [co],
    )).rows;
    expect(await rows()).toEqual([{ event_name: 'purchase', fo: 'F' }]);
    await syncOrder(co, { ...base, status: 'paid', srcAt: ago(60) });   // 배송 원문(first_order 없음) = 기존 값 유지
    expect(await rows()).toEqual([{ event_name: 'purchase', fo: 'F' }]);
  });
});

describe('★Codex 구현 1R #5 · 2R #2 사건 커서 여정 첫 켜기 = 커서 = 켜는 문장의 실제 시각(켜기 트랜잭션 안 · 진입 잠금을 잡은 뒤)', () => {
  async function draftPaidJourney(name: string): Promise<{ co: string; owner: string; id: string }> {
    const { co, owner } = await company(name);
    await insertMinimalRow(pool, 'company_integrations', { id: randomUUID(), company_id: co, provider: 'cafe24', mall_id: 'eastend5', status: 'active', connected_at: new Date(), meta: {} });
    await insertMinimalRow(pool, 'sender_numbers', { id: randomUUID(), company_id: co, phone_number: '0212345678', is_active: true });
    const id = randomUUID();
    await insertMinimalRow(pool, 'journeys', {
      id, company_id: co, created_by: owner, name: 'C178 첫 켜기', status: 'draft', start_kind: 'event', trigger_event: 'custom_order_paid',
      callback_number: '0212345678', allow_reentry: true, reentry_cooldown_days: 0, last_pretest_passed_at: new Date().toISOString(),
    });
    await insertMinimalRow(pool, 'journey_steps', { id: randomUUID(), journey_id: id, step_order: 1, step_type: 'message', channel: 'sms', message_template: '주문해 주셔서 고맙습니다.', delay_mode: 'relative', delay_hours: 0 });
    return { co, owner, id };
  }

  it('결제 완료 여정을 켜면 커서가 채워진다(NULL 이면 첫 정기 회차가 빈 창 = 켠 뒤 ~ 첫 회차 사이 보류된 주문을 지나친다) · 켠 시각 이후', async () => {
    const { co, owner, id } = await draftPaidJourney('C178 첫 켜기 커서');
    const r = await activateJourney(co, id, owner);
    expect(r.reason ?? null).toBeNull();
    const j = (await pool.query(`SELECT status, last_event_cursor IS NOT NULL AS has, last_event_cursor >= approved_at AS not_before FROM journeys WHERE id = $1`, [id])).rows[0];
    expect(j).toEqual({ status: 'active', has: true, not_before: true });
  });

  it('★Codex 구현 2R #2 켜는 동안(진입 잠금 대기) 도착한 사건 = 첫 창 밖(커서 > 그 사건 도착 · 트랜잭션 시작 시각이 아님)', async () => {
    const { co, owner, id } = await draftPaidJourney('C178 켜는 동안 도착');
    const c = await customer(co);
    const holder = await pool.connect();
    let ev = '';
    try {
      await holder.query('BEGIN');
      await lockLineage(holder, id);
      const pending = activateJourney(co, id, owner);
      for (let i = 0; i < 100; i++) {   // 켜기가 진입 잠금을 기다리는 것을 본 뒤에 사건을 넣는다
        const w = await pool.query(
          `SELECT COUNT(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
              AND classid::bigint = (hashtext('journey-entry')::bigint & 4294967295) AND objid::bigint = (hashtext($1)::bigint & 4294967295)`, [id],
        );
        if (w.rows[0].n > 0) break;
        await new Promise((res) => setTimeout(res, 20));
      }
      ev = await signal(co, c, 'custom_order_paid', 'HOLD1', 0);
      await holder.query('COMMIT');
      expect((await pending).reason ?? null).toBeNull();
    } finally {
      holder.release();
    }
    const j = (await pool.query(
      `SELECT j.last_event_cursor > e.created_at AS after_event, j.approved_at < e.created_at AS tx_started_before
         FROM journeys j, cdp_events e WHERE j.id = $1 AND e.id = $2`, [id, ev],
    )).rows[0];
    expect(j).toEqual({ after_event: true, tx_started_before: true });
  });

  it('★Codex 구현 3R #3 켜는 문장(active) 뒤 · 커서 문장 앞에 도착한 사건 = 첫 창 안(커서 = 켜는 문장의 시각)', async () => {
    const { co, owner, id } = await draftPaidJourney('C178 켜는 문장 뒤 도착');
    const c = await customer(co);
    let ev = '';
    const realConnect = pool.connect.bind(pool);
    const spy = vi.spyOn(pool, 'connect').mockImplementation(((cb?: any) => {
      if (typeof cb === 'function') return realConnect(cb);   // pool.query 의 콜백 꼴 = 그대로
      return (async () => {
      const client: any = await realConnect();
      const realQuery = client.query.bind(client);
      client.query = async (text: any, params?: any) => {
        const out = await realQuery(text, params);
        if (!ev && typeof text === 'string' && text.includes(`status = 'active'`) && text.includes('RETURNING id, approved_at')) {
          ev = await signal(co, c, 'custom_order_paid', 'AFTER1', 0);   // 켜는 문장이 끝난 뒤 · 다른 연결에서 적재(커밋)
        }
        return out;
      };
      const realRelease = client.release.bind(client);
      client.release = (...a: any[]) => { client.query = realQuery; client.release = realRelease; return realRelease(...a); };
      return client;
      })();
    }) as any);
    try {
      expect((await activateJourney(co, id, owner)).reason ?? null).toBeNull();
    } finally {
      spy.mockRestore();
    }
    expect(ev).not.toBe('');
    const j = (await pool.query(
      `SELECT j.last_event_cursor < e.created_at AS event_in_first_window FROM journeys j, cdp_events e WHERE j.id = $1 AND e.id = $2`, [id, ev],
    )).rows[0];
    expect(j).toEqual({ event_in_first_window: true });
  });
});
