// replaces: none
/**
 * C217 우커머스 여정 — 실 PostgreSQL. 주문 원문을 운영 처리 함수(processWooResource)에 넣고 여정 대상 SQL 이 누구를 고르는지 본다.
 * 표 = 운영 schema-only 덤프 사본 · 시작 사건 CHECK = 원장 C217-DDL-1 블록을 이 사본에 얹는다.
 * 고객 번호 = 010-0000-xxxx(도달 불가 대역).
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { randomUUID } from 'crypto';

vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
vi.mock('../system-alert', () => ({ sendSystemAlert: async () => 1, alertPassFailures: async () => undefined }));

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { processWooResource, WOO_WEBHOOK_TOPICS } from '../woocommerce-client';
import { selectJourneyTargetCustomerIds, selectCdpEventRowsForCursor, entryPropsFor, countJourneyTargets } from '../journey-target-extractor';
import { getOwnerCustomerScopeSql } from '../store-scope';
import { ENTRY_ORDER_SETTLED_SQL } from '../journey-goal-purchase';
import { ingestBrowserEvents } from '../cdp-events';
import { issueCdpMemberToken } from '../cdp-member-token';
import { newSignupSql } from '../customer-joined-at';
import { joinedAtEvidence } from '../customer-joined-at';
import { runJourneyTriggerWatcher } from '../journey-trigger-watcher';
import { runReentryBatch } from '../journey-reentry-worker';
import { woocommerceAdapter } from '../woocommerce-adapter';
import { renderJourneySmsMessage } from '../journey-message-render';
import { getCompanyJourneyFacts } from '../company-data-profile';

const A = 'mall-a.invalid.net';
const B = 'mall-b.invalid.net';
const UNPAID = 'cdp.order_unpaid';
let phoneSeq = 9100;
let orderSeq = 1000;
const phone = () => `010-0000-${String(phoneSeq++)}`;
const iso = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3600_000).toISOString().replace(/\.\d+Z$/, '');

interface Co { co: string; admin: string; staffA: string; staffB: string }
async function company(name: string): Promise<Co> {
  const co = randomUUID();
  await insertMinimalRow(pool, 'companies', { id: co, company_name: name });
  const user = async (type: string, codes: string[] | null) => {
    const id = randomUUID();
    await insertMinimalRow(pool, 'users', { id, company_id: co, user_type: type, is_active: true, phone: phone(), login_id: `t-c217-${id.slice(0, 8)}`, ...(codes ? { store_codes: codes } : {}) });
    return id;
  };
  for (const [mall, code] of [[A, 'CODE_A'], [B, 'CODE_B']]) {
    await insertMinimalRow(pool, 'company_integrations', { id: randomUUID(), company_id: co, provider: 'woocommerce', mall_id: mall, status: 'active', meta: { store_code: code, id_prefix: `${mall}:` } });
  }
  return { co, admin: await user('admin', null), staffA: await user('user', ['CODE_A']), staffB: await user('user', ['CODE_B']) };
}
const CODE: Record<string, string> = { [A]: 'CODE_A', [B]: 'CODE_B' };
/** 주문 원문 하나를 운영 길 그대로 넣는다 — hoursAgo = 주문 시각 */
async function order(co: string, mall: string, p: { phone: string; member: number; status: string; hoursAgo: number; id?: number; paidAgo?: number; modAgo?: number; /** 수정 시각(결제 시각)을 글자로 못 박기 */ at?: string; paid?: boolean }): Promise<string> {
  const id = p.id ?? orderSeq++;
  const raw = {
    id, number: String(id), status: p.status, date_created_gmt: iso(p.hoursAgo), date_modified_gmt: iso(p.modAgo ?? p.paidAgo ?? p.hoursAgo), ...(p.paidAgo !== undefined ? { date_paid_gmt: iso(p.paidAgo) } : {}),
    ...(p.at ? { date_modified_gmt: p.at, date_paid_gmt: p.paid ? p.at : null } : {}),
    total: '35000', customer_id: p.member, billing: { first_name: '길동', last_name: '홍', phone: p.phone },
    line_items: [{ name: '렌즈 A', product_id: 1, quantity: 1, total: '35000', price: 35000 }],
    meta_data: [{ key: '_msex_sheet_no', value: '123456789012' }, { key: '_msex_dlv_name', value: 'CJ대한통운' }],
  };
  expect(await processWooResource(co, mall, 'order', raw, null, CODE[mall])).not.toBe('skipped');
  const c = await pool.query(`UPDATE customers SET sms_opt_in = true WHERE company_id = $1 AND phone = $2 RETURNING id::text`, [co, p.phone.replace(/\D/g, '')]);
  await pool.query(`UPDATE customer_stores SET sms_opt_in = true WHERE company_id = $1 AND customer_id = $2`, [co, c.rows[0].id]);   // 수신 동의 = 몰마다 따로
  return c.rows[0].id;
}
const scopeOf = (c: Co, who: 'admin' | 'staffA' | 'staffB') => getOwnerCustomerScopeSql(c.co, c[who]);
const targets = async (c: Co, trigger: string, filters: any, who: 'admin' | 'staffA' | 'staffB' = 'admin') =>
  (await selectJourneyTargetCustomerIds(c.co, trigger, filters, 100, undefined, undefined, await scopeOf(c, who))).map(String).sort();
const shippedRows = async (c: Co, who: 'admin' | 'staffA' | 'staffB') => (await selectCdpEventRowsForCursor(
  c.co, 'custom_order_shipped', {}, { at: '-infinity', eventId: null, axis: 'created_at' }, 'infinity', 72, 100, await scopeOf(c, who),
)).map((r) => String(r.properties?.order_key)).sort();

beforeAll(async () => {
  for (const id of ['C98-DDL-2', 'C99-DDL-1', 'C99-DDL-2', 'C178-DDL-1', 'C217-DDL-1']) await pool.query(ledgerBlockSql(id));
});

describe('신규 가입', () => {
  it('회원 원문의 가입 시각이 고객 행에 남고 신규 판정이 열린다 · 옛 회원(3년 전 가입)은 신규가 아니다', async () => {
    const { co } = await company('C217 가입');
    expect((await joinedAtEvidence(co)).ok).toBe(false);
    const member = (id: number, tel: string, joined: string) => ({ id, email: `m${id}@example.invalid`, first_name: '길동', last_name: '홍', billing: { phone: tel }, date_created_gmt: joined });
    await processWooResource(co, A, 'customer', member(1, phone(), iso(1)), null, 'CODE_A');
    await processWooResource(co, A, 'customer', member(2, phone(), '2023-01-02T03:04:05'), null, 'CODE_A');
    expect((await joinedAtEvidence(co)).ok).toBe(true);
    const fresh = await pool.query(`SELECT COUNT(*)::int AS n FROM customers c WHERE c.company_id = $1 AND ${newSignupSql('c', `NOW() - INTERVAL '72 hours'`)}`, [co]);
    expect(fresh.rows[0].n).toBe(1);
  });
});

describe('배송 시작', () => {
  it('배송 상태로 두 번 와도 신호 1 · 완료로 바뀌어도 그대로 · 고객 연결 · 송장번호', async () => {
    const { co } = await company('C217 배송');
    const tel = phone();
    const c = await order(co, A, { id: 501, phone: tel, member: 1, status: 'processing', hoursAgo: 5, paidAgo: 5 });
    await order(co, A, { id: 501, phone: tel, member: 1, status: 'shipping', hoursAgo: 5, paidAgo: 5, modAgo: 2 });
    await order(co, A, { id: 501, phone: tel, member: 1, status: 'shipping', hoursAgo: 5, paidAgo: 5, modAgo: 1 });
    await order(co, A, { id: 501, phone: tel, member: 1, status: 'completed', hoursAgo: 5, paidAgo: 5, modAgo: 0.5 });
    const ev = (await pool.query(`SELECT customer_id::text AS c, properties FROM cdp_events WHERE company_id = $1 AND event_name = 'custom_order_shipped'`, [co])).rows;
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ c, properties: { order_key: `${A}:501`, order_id: '501', tracking_no: '123456789012', carrier: 'CJ대한통운' } });
    expect((await getCompanyJourneyFacts(co)).hasShippedEvents).toBe(true);
  });
});

describe('배송 시작 = 한 회차에 두 주문이 와도 둘 다', () => {
  it('첫 주문이 들어온 동안 둘째는 보류 · 10분 뒤 회차가 둘째를 넣는다(커서가 건너뛰지 않는다)', async () => {
    const c = await company('C217 배송 둘');
    const tel = phone();
    const journey = randomUUID();
    await insertMinimalRow(pool, 'journeys', {
      id: journey, company_id: c.co, created_by: c.admin, name: 'C217 배송', status: 'active', start_kind: 'event', trigger_event: 'custom_order_shipped', trigger_filters: {},
      callback_number: '0212345678', allow_reentry: true, reentry_cooldown_days: 0,
    });
    await pool.query(`UPDATE journeys SET last_event_cursor = NOW() - INTERVAL '1 hour' WHERE id = $1`, [journey]);
    await insertMinimalRow(pool, 'journey_steps', { id: randomUUID(), journey_id: journey, step_order: 1, step_type: 'message', channel: 'sms', message_template: '배송', delay_mode: 'relative', delay_hours: 0 });
    const other = await order(c.co, A, { id: 520, phone: phone(), member: 20, status: 'shipping', hoursAgo: 5, paidAgo: 5, modAgo: 1 });
    const cu = await order(c.co, A, { id: 521, phone: tel, member: 21, status: 'shipping', hoursAgo: 5, paidAgo: 5, modAgo: 1 });
    await order(c.co, A, { id: 522, phone: tel, member: 21, status: 'shipping', hoursAgo: 4, paidAgo: 4, modAgo: 1 });
    await pool.query(`UPDATE cdp_events SET created_at = created_at - INTERVAL '20 minutes' WHERE company_id = $1`, [c.co]);   // 감시 창 = 막 들어온 사건은 조금 뒤 회차가 읽는다
    const keys = async () => (await pool.query(`SELECT customer_id::text AS c, entry_event_properties->>'order_key' AS k FROM journey_executions WHERE journey_id = $1 ORDER BY k`, [journey])).rows;
    await runJourneyTriggerWatcher();
    expect(await keys()).toEqual([{ c: other, k: `${A}:520` }, { c: cu, k: `${A}:521` }]);
    await runJourneyTriggerWatcher();
    expect(await keys()).toHaveLength(2);
    await pool.query(`UPDATE journey_executions SET entered_at = NOW() - INTERVAL '11 minutes' WHERE journey_id = $1`, [journey]);
    await runJourneyTriggerWatcher();
    await runJourneyTriggerWatcher();
    expect((await keys()).map((r: any) => r.k)).toEqual([`${A}:520`, `${A}:521`, `${A}:522`]);
  });
});

describe('결제 안 한 주문 대상', () => {
  it('N시간 지난 결제 전 주문만 · 결제 · 취소 · 지움 · 다른 주문 결제 · 뒤에 다시 주문 · 아직 이른 주문은 뺀다', async () => {
    const c = await company('C217 미결제');
    const who: Record<string, string> = {};
    const one = async (name: string, status: string, hoursAgo = 3, extra: any = {}) => { const tel = phone(); const member = orderSeq; who[name] = await order(c.co, A, { phone: tel, member, status, hoursAgo, ...extra }); return { tel, member }; };
    await one('대기', 'pending');
    await one('입금', 'on-hold');
    await one('실패', 'failed');
    await one('취소', 'cancelled');
    await one('지움', 'trash');
    await one('결제', 'processing', 3, { paidAgo: 2.9 });
    await one('이름', 'pending', 0.5);
    await one('오래', 'pending', 30);
    const re = await one('딴주문결제', 'failed');
    await order(c.co, A, { phone: re.tel, member: re.member, status: 'processing', hoursAgo: 2, paidAgo: 2 });
    const later = await one('뒤에또주문', 'pending');
    await order(c.co, A, { phone: later.tel, member: later.member, status: 'pending', hoursAgo: 0.2 });
    const cancelLater = await one('뒤주문취소', 'pending');
    await order(c.co, A, { phone: cancelLater.tel, member: cancelLater.member, status: 'cancelled', hoursAgo: 0.2 });
    // 뒤에 산 주문이 환불됐다 = 산 것이 아니다(CT-J3) → 앞의 결제 대기 주문은 그대로 대상
    const refunded = await one('뒤구매환불', 'pending');
    const rid = orderSeq++;
    await order(c.co, A, { id: rid, phone: refunded.tel, member: refunded.member, status: 'processing', hoursAgo: 2, paidAgo: 2 });
    await order(c.co, A, { id: rid, phone: refunded.tel, member: refunded.member, status: 'refunded', hoursAgo: 2, paidAgo: 2, modAgo: 1.5 });
    const got = await targets(c, UNPAID, { abandon_hours: 1 });
    const names = Object.keys(who).filter((n) => got.includes(who[n])).sort();
    expect(names).toEqual(['대기', '뒤구매환불', '뒤주문취소', '실패', '입금'].sort());
    expect((await countJourneyTargets(c.co, UNPAID, { abandon_hours: 1 })).total).toBe(5);   // 화면 인원 = 같은 문장
    expect((await getCompanyJourneyFacts(c.co)).hasUnpaidOrders).toBe(true);
  });

  it('진입 값 = 그 주문의 상품 · 금액 · 진입 뒤 결제 · 취소되면 그 실행만 끝낸다', async () => {
    const c = await company('C217 진입 값');
    const [t1, t2, t3] = [phone(), phone(), phone()];
    const c1 = await order(c.co, A, { id: 611, phone: t1, member: 11, status: 'pending', hoursAgo: 3 });
    const c2 = await order(c.co, A, { id: 612, phone: t2, member: 12, status: 'on-hold', hoursAgo: 3 });
    const c3 = await order(c.co, A, { id: 613, phone: t3, member: 13, status: 'pending', hoursAgo: 3 });
    const props = (await entryPropsFor({ company_id: c.co, trigger_event: UNPAID, trigger_filters: { abandon_hours: 1 } }, [c1, c2, c3], await scopeOf(c, 'admin')))!;
    expect(props[c1]).toEqual({ order_key: `${A}:611`, product_name: '렌즈 A', order_amount: 35000 });
    const journey = randomUUID();
    await insertMinimalRow(pool, 'journeys', { id: journey, company_id: c.co, created_by: c.admin, name: 'C217', status: 'active', start_kind: 'event', trigger_event: UNPAID });
    const ex: string[] = [];
    for (const cu of [c1, c2, c3]) {
      const id = randomUUID();
      ex.push(id);
      await insertMinimalRow(pool, 'journey_executions', { id, journey_id: journey, customer_id: cu, status: 'active', entry_event_properties: props[cu] });
    }
    const settled = async () => (await pool.query(ENTRY_ORDER_SETTLED_SQL, [ex, c.co])).rows.map((r: any) => r.id).sort();
    expect(await settled()).toEqual([]);
    await order(c.co, A, { id: 611, phone: t1, member: 11, status: 'processing', hoursAgo: 3, paidAgo: 0.1 });
    await order(c.co, A, { id: 612, phone: t2, member: 12, status: 'cancelled', hoursAgo: 3, modAgo: 0.1 });
    expect(await settled()).toEqual([ex[0], ex[1]].sort());
    // ★ Codex 1R — 주문 값 없이 들어온 실행(뽑은 직후 결제돼 진입 값을 못 찾음) = 재촉하지 않고 끝낸다
    const bare = randomUUID();
    await insertMinimalRow(pool, 'journey_executions', { id: bare, journey_id: journey, customer_id: c3, status: 'active' });
    expect((await pool.query(ENTRY_ORDER_SETTLED_SQL, [[bare, ex[2]], c.co])).rows.map((r: any) => r.id)).toEqual([bare]);
  });

  it('자동 재진입 = 지금도 결제 안 한 주문이 있는 고객만(완료 이력만으로 넣지 않는다)', async () => {
    const c = await company('C217 자동 재진입');
    const [paidTel, waitTel] = [phone(), phone()];
    const paid = await order(c.co, A, { id: 631, phone: paidTel, member: 31, status: 'processing', hoursAgo: 80, paidAgo: 79 });
    const wait = await order(c.co, A, { id: 632, phone: waitTel, member: 32, status: 'pending', hoursAgo: 3 });
    const journey = randomUUID();
    await insertMinimalRow(pool, 'journeys', {
      id: journey, company_id: c.co, created_by: c.admin, name: 'C217 재진입', status: 'active', start_kind: 'event', trigger_event: UNPAID, trigger_filters: { abandon_hours: 1 },
      callback_number: '0212345678', allow_reentry: true, auto_reentry_enabled: true, reentry_cooldown_days: 1,
    });
    await insertMinimalRow(pool, 'journey_steps', { id: randomUUID(), journey_id: journey, step_order: 1, step_type: 'message', channel: 'sms', message_template: '안내', delay_mode: 'relative', delay_hours: 0 });
    for (const cu of [paid, wait]) {
      const id = randomUUID();
      await insertMinimalRow(pool, 'journey_executions', { id, journey_id: journey, customer_id: cu, status: 'completed' });
      await pool.query(`UPDATE journey_executions SET entered_at = NOW() - INTERVAL '4 days', completed_at = NOW() - INTERVAL '3 days' WHERE id = $1`, [id]);
    }
    await runReentryBatch();
    const rows = (await pool.query(`SELECT customer_id::text AS c, entry_event_properties->>'order_key' AS k FROM journey_executions WHERE journey_id = $1 AND status = 'active'`, [journey])).rows;
    expect(rows).toEqual([{ c: wait, k: `${A}:632` }]);
  });

  it('주문과 결제가 같은 초에 와도 결제로 바뀐다 · 거꾸로 와도 결제 그대로 · 매출 한 번', async () => {
    const c = await company('C217 같은 초');
    const tel = phone(); const at = iso(2);
    const send = (status: string, paid: boolean) => order(c.co, A, { id: 641, phone: tel, member: 41, status, hoursAgo: 3, at, paid });
    const cu = await send('pending', false);
    const row = async () => (await pool.query(`SELECT event_name AS e, properties->>'awaiting_payment' AS w FROM cdp_events WHERE company_id = $1 AND properties->>'order_id' = $2`, [c.co, `${A}:641`])).rows;
    expect(await targets(c, UNPAID, { abandon_hours: 1 })).toEqual([cu]);
    await send('processing', true);
    expect(await row()).toEqual([{ e: 'purchase', w: 'false' }]);
    await send('pending', false);
    await send('processing', true);
    expect(await row()).toEqual([{ e: 'purchase', w: 'false' }]);
    expect((await pool.query(`SELECT purchase_count::int AS n FROM customers WHERE id = $1`, [cu])).rows[0].n).toBe(1);
    expect(await targets(c, UNPAID, { abandon_hours: 1 })).toEqual([]);
    // 마지막 대기 주문이 결제돼도 이 회사는 이 여정을 켤 수 있다(표식을 싣는 몰이라는 근거)
    expect((await getCompanyJourneyFacts(c.co)).hasUnpaidOrders).toBe(true);
  });

  it('결제 시각이 붙은 결제 전 본문 → 같은 초의 결제 본문 = 끝까지 결제로 바뀐다 · 매출 한 번', async () => {
    const c = await company('C217 같은 초 셋');
    const tel = phone(); const at = iso(2);
    const send = (status: string, paid: boolean) => order(c.co, A, { id: 642, phone: tel, member: 42, status, hoursAgo: 3, at, paid });
    const cu = await send('pending', false);
    await send('pending', true);
    expect(await targets(c, UNPAID, { abandon_hours: 1 })).toEqual([]);
    await send('processing', true);
    const r = (await pool.query(`SELECT event_name AS e FROM cdp_events WHERE company_id = $1 AND properties->>'order_id' = $2`, [c.co, `${A}:642`])).rows;
    expect(r).toEqual([{ e: 'purchase' }]);
    expect((await pool.query(`SELECT purchase_count::int AS n FROM customers WHERE id = $1`, [cu])).rows[0].n).toBe(1);
  });

  it('취소를 본 주문의 같은 초 본문 = 취소가 이기고 · 취소 뒤 다시 결제하면 매출이 한 번 돌아온다', async () => {
    const c = await company('C217 같은 초 취소');
    const tel = phone();
    const [t0, t1, t2] = [iso(5), iso(4), iso(3)];
    const send = (id: number, status: string, at: string) => order(c.co, A, { id, phone: tel, member: 43, status, hoursAgo: 6, at, paid: status === 'processing' });
    const cu = await send(643, 'cancelled', t0);
    await send(643, 'refunded', t1);
    await send(643, 'processing', t1);
    const count = async () => (await pool.query(`SELECT COALESCE(purchase_count, 0)::int AS n FROM customers WHERE id = $1`, [cu])).rows[0].n;
    expect(await count()).toBe(0);
    await send(644, 'processing', t0);
    await send(644, 'cancelled', t1);
    expect(await count()).toBe(0);
    await send(644, 'pending', t2);
    await send(644, 'processing', t2);
    await send(644, 'processing', t2);
    expect(await count()).toBe(1);
  });

  it('몰에서 지운 주문 = 더는 결제를 기다리지 않는다 · 삭제가 주문보다 먼저 와도 같다(삭제 웹훅)', async () => {
    const c = await company('C217 지운 주문');
    const erase = (id: number) => woocommerceAdapter.processWebhookEvent!(c.co, `${A}:order.deleted`, { id }, { observedAt: new Date().toISOString() } as any);
    const cu = await order(c.co, A, { id: 651, phone: phone(), member: 51, status: 'pending', hoursAgo: 3 });
    expect(await targets(c, UNPAID, { abandon_hours: 1 })).toEqual([cu]);
    await erase(651);
    await erase(651);
    expect(await targets(c, UNPAID, { abandon_hours: 1 })).toEqual([]);
    await erase(652);
    await order(c.co, A, { id: 652, phone: phone(), member: 52, status: 'pending', hoursAgo: 3 });
    expect(await targets(c, UNPAID, { abandon_hours: 1 })).toEqual([]);
    expect((await pool.query(`SELECT COUNT(*)::int AS n FROM cdp_events WHERE company_id = $1 AND event_name = 'custom_order_deleted'`, [c.co])).rows[0].n).toBe(2);
    expect(WOO_WEBHOOK_TOPICS).toContain('order.deleted');   // 자동으로 만드는 목록에 있어야 삭제 소식이 온다
  });

  it('감시 한 회차 = 진입 1 · 다시 돌아도 1', async () => {
    const c = await company('C217 감시');
    const cu = await order(c.co, A, { phone: phone(), member: 21, status: 'pending', hoursAgo: 3 });
    const journey = randomUUID();
    await insertMinimalRow(pool, 'journeys', {
      id: journey, company_id: c.co, created_by: c.admin, name: 'C217 감시', status: 'active', start_kind: 'event', trigger_event: UNPAID, trigger_filters: { abandon_hours: 1 },
      callback_number: '0212345678', allow_reentry: true, reentry_cooldown_days: 1,
    });
    await insertMinimalRow(pool, 'journey_steps', { id: randomUUID(), journey_id: journey, step_order: 1, step_type: 'message', channel: 'sms', message_template: '안내', delay_mode: 'relative', delay_hours: 0 });
    await runJourneyTriggerWatcher();
    await runJourneyTriggerWatcher();
    const rows = (await pool.query(`SELECT customer_id::text AS c, entry_event_properties->>'product_name' AS p FROM journey_executions WHERE journey_id = $1`, [journey])).rows;
    expect(rows).toEqual([{ c: cu, p: '렌즈 A' }]);
  });
});

describe('몰마다 구분 — 두 몰 회원이 A 몰에서만 움직였을 때', () => {
  let c: Co; let cu: string; const tel = '010-0000-9990';
  beforeAll(async () => {
    c = await company('C217 두 몰');
    await order(c.co, B, { id: 71, phone: tel, member: 5, status: 'completed', hoursAgo: 24 * 40, paidAgo: 24 * 40 });   // B 몰 회원이기도 하다(40일 전 구매)
    cu = await order(c.co, A, { id: 72, phone: tel, member: 9, status: 'shipping', hoursAgo: 5, paidAgo: 5, modAgo: 1 });
    await order(c.co, A, { id: 73, phone: tel, member: 9, status: 'pending', hoursAgo: 3 });
  });
  it('배송 시작 · 구매 · 결제 안 한 주문 = A 담당자 · 관리자만 · B 담당자 0', async () => {
    expect(await shippedRows(c, 'admin')).toEqual([`${A}:72`]);
    expect(await shippedRows(c, 'staffA')).toEqual([`${A}:72`]);
    expect(await shippedRows(c, 'staffB')).toEqual([]);
    for (const [trigger, filters] of [['cdp.purchase', {}], ['custom_order_shipped', {}], [UNPAID, { abandon_hours: 1 }], ['purchase.product', { door: 'mall', product_keys: ['1'], product_names: ['렌즈 A'] }]] as const) {
      expect(await targets(c, trigger, filters, 'admin'), trigger).toEqual([cu]);
      expect(await targets(c, trigger, filters, 'staffA'), trigger).toEqual([cu]);
      expect(await targets(c, trigger, filters, 'staffB'), trigger).toEqual([]);
    }
  });
  it('장바구니 · 조회 = 회원 증명이 온 몰로 가른다 · 진입 값도 그 몰 상품 · 몰을 모르는 사건은 지금처럼 통과', async () => {
    const c2 = await company('C217 두 몰 담기');
    const t = phone();
    await order(c2.co, B, { phone: t, member: 5, status: 'completed', hoursAgo: 24 * 40, paidAgo: 24 * 40 });
    const who = await order(c2.co, A, { phone: t, member: 9, status: 'completed', hoursAgo: 24 * 40, paidAgo: 24 * 40 });
    const put = async (mall: string, member: number, name: string, hoursAgo: number) => {
      const ext = `${mall}:${member}`;
      const r = await ingestBrowserEvents(c2.co, {
        anonymousId: `anon-${randomUUID()}`, sessionId: null, schemaVersion: 'v1', sentAt: new Date(Date.now() - hoursAgo * 3600_000).toISOString(),
        member: { externalId: ext, memberToken: issueCdpMemberToken(c2.co, ext).token },
        events: [{ type: 'track', event: 'cart_add', properties: { product_name: name } }, { type: 'track', event: 'product_view', properties: { product_name: name } }],
      } as any);
      expect(r.customerId).toBe(who);
    };
    await put(A, 9, 'A 상품', 30);
    const cart = { abandon_hours: 24 }; const browse = { browse_days: 1 };
    expect(await targets(c2, 'cdp.cart_abandon', cart, 'staffA')).toEqual([who]);
    expect(await targets(c2, 'cdp.cart_abandon', cart, 'staffB')).toEqual([]);
    expect(await targets(c2, 'cdp.browse_no_purchase', browse, 'staffA')).toEqual([who]);
    expect(await targets(c2, 'cdp.browse_no_purchase', browse, 'staffB')).toEqual([]);
    await put(B, 5, 'B 상품', 26);
    const j = { company_id: c2.co, trigger_event: 'cdp.cart_abandon', trigger_filters: cart };
    expect((await entryPropsFor(j, [who], await scopeOf(c2, 'staffA')))![who]).toMatchObject({ product_name: 'A 상품' });
    expect((await entryPropsFor(j, [who], await scopeOf(c2, 'staffB')))![who]).toMatchObject({ product_name: 'B 상품' });
    // ★ Codex 1R — 문자의 {{ cart.* }} 도 그 담당자 몰의 상품(관리자 = 가장 최근 담기 그대로)
    const text = async (by: 'admin' | 'staffA' | 'staffB') => (await renderJourneySmsMessage({
      companyId: c2.co, createdBy: c2[by], channel: 'lms', template: '담아 둔 {{ cart.product_name }} 보러 오세요', subject: '', isAd: false, customer: { id: who },
    } as any)).message;
    expect(await text('staffA')).toContain('담아 둔 A 상품 보러');
    expect(await text('staffB')).toContain('담아 둔 B 상품 보러');
    expect(await text('admin')).toContain('담아 둔 B 상품 보러');
    // 몰을 모르는 담기(옛 행 · 다른 연동) = 지금 동작 그대로
    await pool.query(`UPDATE cdp_events SET properties = properties - 'member_ref' WHERE company_id = $1 AND event_name = 'cart_add'`, [c2.co]);
    expect(await targets(c2, 'cdp.cart_abandon', cart, 'staffB')).toEqual([who]);
  });
});
