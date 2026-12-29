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
import { getCompanyJourneyFacts, shippedEventKeys } from '../company-data-profile';
import { fillAlimtalkVarMap } from '../alimtalk-vars';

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
async function order(co: string, mall: string, p: { phone: string; member: number; status: string; hoursAgo: number; id?: number; paidAgo?: number; modAgo?: number; /** 수정 시각(결제 시각)을 글자로 못 박기 */ at?: string; paid?: boolean; /** 고객이 보는 주문번호(주문번호 플러그인을 쓰는 몰은 id 와 다르다) */ number?: string; /** 품목 이름들 */ names?: string[] }): Promise<string> {
  const id = p.id ?? orderSeq++;
  const raw = {
    id, number: p.number ?? String(id), status: p.status, date_created_gmt: iso(p.hoursAgo), date_modified_gmt: iso(p.modAgo ?? p.paidAgo ?? p.hoursAgo), ...(p.paidAgo !== undefined ? { date_paid_gmt: iso(p.paidAgo) } : {}),
    ...(p.at ? { date_modified_gmt: p.at, date_paid_gmt: p.paid ? p.at : null } : {}),
    total: '35000', customer_id: p.member, billing: { first_name: '길동', last_name: '홍', phone: p.phone },
    line_items: (p.names ?? ['렌즈 A']).map((name, i) => ({ name, product_id: i + 1, quantity: 1, total: '35000', price: 35000 })),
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
    expect((await shippedEventKeys(co)).sort()).toEqual(expect.arrayContaining(['carrier', 'order_amount', 'order_id', 'product_name', 'tracking_no']));
  });

  // ★ C221 — 화면이 고르게 할 값 = 최근 배송 사건의 절반 넘게 값이 있는 칸(빈 글자는 없는 것 · 다른 회사 사건은 안 본다)
  it('송장번호가 드물게만 오는 회사 = 송장번호 칸을 돌려주지 않는다 · 배송 사건이 없으면 빈 목록', async () => {
    const { co } = await company('C221 배송 값');
    const other = await company('C221 다른 회사');
    expect(await shippedEventKeys(co)).toEqual([]);
    const put = (id: string, properties: Record<string, unknown>) => insertMinimalRow(pool, 'cdp_events', { id: randomUUID(), company_id: id, source: 'woocommerce', event_name: 'custom_order_shipped', occurred_at: new Date(), properties });
    await put(co, { order_id: '1', product_name: '렌즈', tracking_no: '123' });
    await put(co, { order_id: '2', product_name: '렌즈', tracking_no: '' });
    await put(co, { order_id: '3', product_name: '렌즈', tracking_no: '  ' });
    await put(co, { order_id: '4' });
    await put(other.co, { tracking_no: '9', carrier: 'x' });
    expect((await shippedEventKeys(co)).sort()).toEqual(['order_id', 'product_name']);
    expect((await shippedEventKeys(other.co)).sort()).toEqual(['carrier', 'tracking_no']);
  });
});

// ★ C221(C178 F5) — 화면이 고르게 하는 주문번호(order_no) · 상품명(product_name)을 자사몰 구매 사건은 order_id · items 로 갖고 있어 빈칸으로 나갔다
describe('주문 완료 알림톡 = 주문번호 · 상품명 · 결제금액이 채워진다', () => {
  const MAP = { '#{주문번호}': '@@order_no@@', '#{상품명}': '@@product_name@@', '#{결제금액}': '@@total_amount@@' };
  const purchaseRows = async (c: Co) => selectCdpEventRowsForCursor(
    c.co, 'purchase', {}, { at: new Date(Date.now() - 86400_000), eventId: null, axis: 'created_at' }, new Date(Date.now() + 60_000), 72, 100, await getOwnerCustomerScopeSql(c.co, c.admin));
  const text = (r: { properties?: Record<string, any> | null }) => fillAlimtalkVarMap('#{주문번호} / #{상품명} / #{결제금액}', MAP, r.properties!);
  it('우커머스 주문 = 고객이 보는 번호(배송 시작과 같은 번호) · 결제 대기로 먼저 와도 같다', async () => {
    const c = await company('C221 주문 완료');
    const tel = phone();
    await order(c.co, A, { id: 951, number: '10951', phone: tel, member: 51, status: 'pending', hoursAgo: 2 });
    await order(c.co, A, { id: 951, number: '10951', phone: tel, member: 51, status: 'processing', hoursAgo: 2, paidAgo: 1 });
    await order(c.co, A, { id: 951, number: '10951', phone: tel, member: 51, status: 'shipping', hoursAgo: 2, paidAgo: 1, modAgo: 0.5 });
    const [row] = await purchaseRows(c);
    expect(text(row)).toBe('10951 / 렌즈 A / 35000');
    expect(row.properties).toMatchObject({ order_id: `${A}:951` });
    const ship = await pool.query(`SELECT properties->>'order_id' AS n FROM cdp_events WHERE company_id = $1 AND event_name = 'custom_order_shipped'`, [c.co]);
    expect(ship.rows).toEqual([{ n: '10951' }]);
  });
  it('목록이 이벤트 한도를 넘는 큰 주문 = 매출 한 번 · 상품명은 200자까지 남는다(이모지가 자르는 자리에 걸려도 저장된다)', async () => {
    const c = await company('C221 큰 주문');
    const long = `${'가'.repeat(199)}🎁`;
    const cust = await order(c.co, A, { id: 961, phone: phone(), member: 61, status: 'processing', hoursAgo: 1, paidAgo: 1, names: Array.from({ length: 400 }, () => long) });
    const [row] = await purchaseRows(c);
    expect(row.properties).toMatchObject({ items_omitted: true, order_no: '961', product_name: long });
    expect((await pool.query(`SELECT total_purchase_amount::int AS amt, purchase_count::int AS n FROM customers WHERE id = $1`, [cust])).rows).toEqual([{ amt: 35000, n: 1 }]);
  });
  it('접두 없는 몰(카페24 등) = 주문번호 그대로 · 상품 여럿 = 외 N건 · 이미 실린 값은 그대로', async () => {
    const c = await company('C221 접두 없음');
    const cu = await order(c.co, A, { id: 952, phone: phone(), member: 52, status: 'pending', hoursAgo: 1 });
    const put = (id: string, properties: Record<string, unknown>) => insertMinimalRow(pool, 'cdp_events', { id: randomUUID(), company_id: c.co, customer_id: cu, source: 'cafe24', event_name: 'purchase', occurred_at: new Date(), properties: { status: 'paid', ...properties } });
    await put('1', { order_id: '20261229-0000012', items: [{ productName: '가' }, { productName: '나' }] });
    await put('3', { order_id: `${A}:953`, items: [{ productName: '라' }] });   // 배포 전에 쌓인 우커머스 사건(order_no 없음) = 몰 주소만 뗀다
    await put('2', { order_id: 'SDK-1', order_no: 'N-1', product_name: '직접 실은 이름', items: [{ productName: '다' }] });
    const got = (await purchaseRows(c)).map((r) => [r.properties!.order_no, r.properties!.product_name]).sort();
    expect(got).toEqual([['20261229-0000012', '가 외 1건'], ['953', '라'], ['N-1', '직접 실은 이름']]);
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
