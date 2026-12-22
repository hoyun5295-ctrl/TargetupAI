// replaces: none
/**
 * C201 D1-1 · D1-2 · D1-6 — 멈출 수 있는 행 · 취소 정산 한 길 · 남은 건 멈추기 — 실 PostgreSQL
 *   (★ 2026-12-22 · 설계서 docs/2026-12-22-c201-five-tickets-design.md §6 A2 ~ A10)
 *   돈(차감 · 환불 · 정산 일꾼)과 상태는 운영 함수 그대로 · 발송 표 = pg/smsq-fake(운영이 내는 MySQL 글을 그대로 실행 · 같은 파일을 실제 MySQL 로도 돌린다).
 *   라인 = QTmsg SMSQ_SEND_1(이력 표 있음) · 비토 SMSQ_SEND_15(이력 표 없음). 번호 = 도달 불가 010-0000-xxxx.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { randomUUID } from 'crypto';

const ctl = vi.hoisted(() => { process.env.SMS_TABLES = 'SMSQ_SEND_1'; return {
  smsq: null as any,
  alerts: [] as string[],
  /** 이 글이 나가기 직전에 끼울 일(한 번) */
  before: null as null | { match: RegExp; run: () => Promise<void> },
  /** 이 글을 실패시킨다(한 번) */
  fail: null as null | RegExp,
}; });
vi.mock('../../config/database', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    mysqlQuery: async (sql: string, params?: any[]) => {
      if (ctl.before?.match.test(sql)) { const b = ctl.before; ctl.before = null; await b.run(); }
      if (ctl.fail?.test(sql)) { ctl.fail = null; throw new Error('시험: MySQL 끊김'); }
      return ctl.smsq.query(sql, params);
    },
  };
});
vi.mock('../system-alert', () => ({
  sendSystemAlert: async (p: any) => { ctl.alerts.push(String(p?.dedupKey)); return 1; },
  alertPassFailures: async () => undefined, queuePassFailures: async () => undefined, persistPassFailures: async () => true, flushPassAlerts: async () => undefined,
}));

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { makeSmsq } from './pg/smsq-fake';
import { prepaidDeduct, prepaidRefund, REFUND_KEYS } from '../prepaid';
import { cancelCampaign } from '../campaign-lifecycle';
import { countGone, countStoppable, deleteStoppable } from '../queue-stoppable';
import { stopRemaining, previewStop, listStoppedRecipients } from '../campaign-stop';
import { runMysqlRefundSweepOnce } from '../mysql-refund-sweeper';
import { runDirectSendOnce } from '../direct-send-worker';
import { sweepCancelledQueuesOnce } from '../cancelled-queue-sweeper';
import { cancelAgencyRequestTx } from '../agency-send-cancel';

const QT = 'SMSQ_SEND_1';
const BITO = 'SMSQ_SEND_15';
const now = new Date();
const LOG = `${QT}_${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
const OWNER: Record<string, string> = {};
const smsq = makeSmsq(() => pool);
ctl.smsq = smsq;

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C201-DDL-1'));
  await smsq.create([QT, LOG, BITO]);
  await insertMinimalRow(pool, 'sms_line_groups', { group_name: 'C201 QT', group_type: 'bulk', sms_tables: [QT], is_active: true });
  await insertMinimalRow(pool, 'sms_line_groups', { group_name: 'C201 비토', group_type: 'bito', sms_tables: [BITO], is_active: true });
});
afterAll(async () => { await smsq.end(); });
beforeEach(() => { ctl.alerts.length = 0; ctl.before = null; ctl.fail = null; });

/** 선불 회사 · 실단가(부가세 포함) SMS 11원 · 브랜드 22원 */
async function company(billing = 'prepaid'): Promise<string> {
  const id = randomUUID();
  const u = randomUUID();
  await insertMinimalRow(pool, 'companies', { id, company_name: 'C201 시험', billing_type: billing, balance: 100000, cost_per_sms: 10, cost_per_lms: 30, cost_per_brand: 20, cost_per_brand_nonfriend: 20 });
  await insertMinimalRow(pool, 'users', { id: u, company_id: id, user_type: 'admin', is_active: true, phone: '010-0000-1222', login_id: `t-1222-${id.slice(0, 8)}` });
  OWNER[id] = u;
  return id;
}
interface CampOpt { table?: string; status?: string; phase?: string | null; schedMin?: number | null; channel?: string; charge?: number; brandCharge?: number; config?: any; sendType?: string }
async function campaign(co: string, o: CampOpt = {}): Promise<string> {
  const id = randomUUID();
  const sent = (o.charge ?? 0) + (o.brandCharge ?? 0);
  await insertMinimalRow(pool, 'campaigns', {
    id, company_id: co, created_by: OWNER[co], campaign_name: 'C201 분할', status: o.status ?? 'completed', send_type: o.sendType ?? 'direct',
    message_type: 'SMS', send_channel: o.channel ?? 'sms', send_phase: o.phase === undefined ? 'sent' : o.phase, target_count: sent, sent_count: sent, success_count: 0, fail_count: 0,
    scheduled_at: o.schedMin == null ? null : new Date(Date.now() + o.schedMin * 60_000), sent_at: new Date(Date.now() - 60 * 60_000),
    send_config: { sentTables: [o.table ?? BITO], ...(o.config || {}) },
  });
  if (o.charge) expect((await prepaidDeduct(co, o.charge, 'SMS', id)).ok).toBe(true);
  if (o.brandCharge) expect((await prepaidDeduct(co, o.brandCharge, 'BRAND', id)).ok).toBe(true);
  return id;
}
/** 나감 3(성공 2 · 결과 대기 1) + 10분 뒤 5 */
async function split(table: string, id: string, o: { future?: number; type?: string } = {}): Promise<{ waiting: number }> {
  const live = table === QT ? LOG : table;
  await smsq.add(live, id, { due: -900, code: 6, type: o.type });
  await smsq.add(live, id, { due: -900, code: 1000, type: o.type });
  // 넘어가 결과를 기다리는 행: 비토 = 100 그대로 · QTmsg = 100 을 떠난 라이브 행(통신사 전달)
  const waiting = await smsq.add(table, id, { due: -300, code: table === QT ? 200 : 100, type: o.type });
  for (let i = 0; i < (o.future ?? 5); i++) await smsq.add(table, id, { due: 600 + i, type: o.type });
  return { waiting };
}
const camp = async (id: string) => (await pool.query('SELECT status, sent_count, success_count, fail_count, send_config, sent_count - success_count - fail_count AS wait FROM campaigns WHERE id = $1', [id])).rows[0];
/** 순환불(환불 − 회수) 건수 */
async function refunded(id: string, type = 'SMS', unit = type === 'BRAND' ? 22 : 11): Promise<number> {
  const r = await pool.query(
    `SELECT COALESCE(SUM(amount) FILTER (WHERE type = 'refund'), 0) - COALESCE(SUM(-amount) FILTER (WHERE type = 'admin_deduct'), 0) AS amt
       FROM balance_transactions WHERE reference_id = $1 AND message_type = $2`, [id, type]);
  return Number(r.rows[0].amt) / unit;
}
const setCode = (t: string, seq: number, code: number) => smsq.query(`UPDATE ${t} SET status_code = ?, mobsend_time = NOW() WHERE seqno = ?`, [code, seq]);
/** 두 일꾼(의무 재정산 · 정산)을 두 번씩 — 차등 주기 마커에 걸리지 않게 예약 · 발송 시각은 48시간 안 */
async function workers(times = 2): Promise<void> {
  for (let i = 0; i < times; i++) { await runDirectSendOnce(); await runMysqlRefundSweepOnce(); }
}
const superCancel = (co: string, id: string) => cancelCampaign(id, co, { skipTimeCheck: true, reason: '시험', cancelledByType: 'super_admin' });
const agencyCancel = (co: string, id: string) => cancelCampaign(id, co, { queueOnly: true, reason: '시험' });

describe('A2 · A3 멈출 수 있는 행', () => {
  it('A2 비토 = 60초 넘게 남은 100 행만 지운다 · 지난 행 · 30초 뒤 행 · 결과 행은 코드까지 그대로', async () => {
    const id = randomUUID();
    const past = await smsq.add(BITO, id, { due: -10 });
    const soon = await smsq.add(BITO, id, { due: 30 });
    await smsq.add(BITO, id, { due: 600 });
    const ok = await smsq.add(BITO, id, { due: -600, code: 1000 });
    const ng = await smsq.add(BITO, id, { due: -600, code: 4000 });
    expect(await countStoppable([BITO], id)).toBe(1);
    expect(await countGone([BITO], id)).toBe(4);
    expect(await deleteStoppable([BITO], id)).toBe(1);
    expect((await smsq.rows(BITO, id)).map((r) => [r.seqno, r.status_code])).toEqual([[past, 100], [soon, 100], [ok, 1000], [ng, 4000]]);
    expect(await deleteStoppable([BITO], id)).toBe(0);
  });

  it('A3 QTmsg = 옛 조건(status_code = 100)과 같은 행 · 비토 + 예약 20분 전 = 옛 조건과 같은 행', async () => {
    for (const [table, dues] of [[QT, [-10, 30, 600]], [BITO, [1200, 1260]]] as Array<[string, number[]]>) {
      const a = randomUUID();
      const b = randomUUID();
      for (const id of [a, b]) for (const due of dues) await smsq.add(table, id, { due });
      for (const id of [a, b]) await smsq.add(table, id, { due: -600, code: 1000 });
      await smsq.query(`DELETE FROM ${table} WHERE app_etc1 = ? AND status_code = 100`, [a]);
      expect(await deleteStoppable([table], b)).toBe(dues.length);
      expect((await smsq.rows(table, b)).map((r) => r.status_code)).toEqual((await smsq.rows(table, a)).map((r) => r.status_code));
    }
  });
});

describe('A4 · A5 이미 넘어간 비토 행', () => {
  it('A4 예약 시각 1분 뒤 사용자 취소 = 거절 · 환불 0 · 행 그대로', async () => {
    const co = await company();
    const id = await campaign(co, { status: 'scheduled', schedMin: -1, charge: 3 });
    for (let i = 0; i < 3; i++) await smsq.add(BITO, id, { due: -60 });
    const r = await cancelCampaign(id, co, { cancelledByType: 'company_user' });
    expect([r.success, r.tooLate]).toEqual([false, true]);
    expect(await smsq.rows(BITO, id)).toHaveLength(3);
    expect([(await camp(id)).status, await refunded(id)]).toEqual(['scheduled', 0]);
  });

  it('A5 다 나간 비토 대행 접수 취소 = ALREADY_SENT · 접수는 원래 상태 · 행 그대로', async () => {
    const co = await company();
    const key = randomUUID();
    const id = await campaign(co, { charge: 2 });
    await pool.query('UPDATE campaigns SET staging_id = $2 WHERE id = $1', [id, key]);
    for (let i = 0; i < 2; i++) await smsq.add(BITO, id, { due: -120 });
    const req = randomUUID();
    await insertMinimalRow(pool, 'agency_send_requests', { id: req, company_id: co, created_by: OWNER[co], status: 'queued', dispatch_key: key, requested_at: new Date(Date.now() - 120_000), revision: 1 });
    const r: any = await cancelAgencyRequestTx({ requestId: req, companyId: co, reason: '시험', ownerUserId: null, cancelledBy: null });
    expect([r.ok, r.code]).toEqual([false, 'ALREADY_SENT']);
    expect((await pool.query('SELECT status FROM agency_send_requests WHERE id = $1', [req])).rows[0].status).toBe('queued');
    expect((await smsq.rows(BITO, id)).map((x) => x.status_code)).toEqual([100, 100]);
    expect([(await camp(id)).status, await refunded(id)]).toEqual(['completed', 0]);
  });
});

describe.each([['비토', BITO], ['QTmsg', QT]])('A6 · A8 나감 3 · 남음 5 (%s)', (_n, table) => {
  it('A6 남은 건 멈추기 = 멈춘 수 5 · 명단 5 · 적재 3 · 결과 대기 1만 대기 · 환불 5 · 두 번째는 남은 발송 없음', async () => {
    const co = await company();
    const id = await campaign(co, { table, charge: 8 });
    const { waiting } = await split(table, id);
    expect(await previewStop(id)).toMatchObject({ gone: 3, stoppable: 5, blocked: null });
    expect(await stopRemaining(id, { adminId: null, reason: '시험' })).toEqual({ ok: true, stopped: 5, refundPending: false });
    expect(await listStoppedRecipients(id)).toHaveLength(5);
    const c = await camp(id);
    expect([c.status, c.sent_count, c.success_count, c.wait, !!c.send_config.stopped]).toEqual(['completed', 3, 2, 1, true]);
    expect(await refunded(id)).toBe(5);
    // 집힌 행의 결과를 덮지 않는다(9999 0)
    expect((await smsq.rows(table, id)).map((r) => r.status_code)).not.toContain(9999);
    expect(await stopRemaining(id, { adminId: null, reason: '시험' })).toEqual({ ok: false, status: 409, error: '남은 발송이 없습니다.' });
    await setCode(table, waiting, table === QT ? 200 : 1000);
    await workers();
    expect(await refunded(id)).toBe(5);
    if (table === BITO) expect(await camp(id)).toMatchObject({ sent_count: 3, success_count: 3, wait: 0 });
  });

  it.each([['성공', 1000, 5], ['실패', 4000, 6]])('A8 대행 취소 → 결과 대기 1건이 %s 로 끝남 (코드 %i) = 누적 %i · 일꾼 두 번 더 0', async (_k, code, want) => {
    const co = await company();
    const id = await campaign(co, { table, charge: 8 });
    const { waiting } = await split(table, id);
    const r = await agencyCancel(co, id);
    expect(r).toMatchObject({ success: true, alreadySent: false, cancelledCount: 5 });
    const c = await camp(id);
    expect([c.status, c.sent_count, await refunded(id)]).toEqual(['completed', 3, 5]);
    if (table === QT) {
      // 에이전트가 결과를 이력 표로 옮긴다(행 번호 그대로)
      await smsq.query(`DELETE FROM ${QT} WHERE seqno = ?`, [waiting]);
      await smsq.add(LOG, id, { due: -300, code, seqno: waiting + 1_000_000 });
    } else await setCode(BITO, waiting, code);
    await workers();
    expect(await refunded(id)).toBe(want);
    expect(Number((await camp(id)).wait)).toBe(0);
    await workers();
    expect(await refunded(id)).toBe(want);
  });
});

describe('A8 그 밖의 결말', () => {
  it('하나도 안 나감 = 취소 확정 · 전액 · 실패로 안 보임(대행 completed · 슈퍼관리자 scheduled)', async () => {
    const co = await company();
    for (const [status, run] of [['completed', agencyCancel], ['scheduled', superCancel]] as const) {
      const id = await campaign(co, { status, schedMin: 30, charge: 4 });
      for (let i = 0; i < 4; i++) await smsq.add(BITO, id, { due: 1800 });
      expect(await run(co, id)).toMatchObject({ success: true, cancelledCount: 4, refundedAmount: 44 });
      expect((await camp(id)).status).toBe('cancelled');
      await workers();
      expect([await refunded(id), await smsq.rows(BITO, id)]).toEqual([4, []]);
    }
  });

  it('문자는 일부 나가고 브랜드는 전부 멈춤 = 브랜드 몫도 이 자리에서 환불 · 일꾼이 더 주거나 거두지 않는다', async () => {
    const co = await company();
    for (const run of [agencyCancel, superCancel]) {
      const id = await campaign(co, { status: run === superCancel ? 'scheduled' : 'completed', schedMin: -5, channel: 'both', charge: 8, brandCharge: 3 });
      const { waiting } = await split(BITO, id);
      for (let i = 0; i < 3; i++) await smsq.add(BITO, id, { due: 900, type: 'F' });
      const r = await run(co, id);
      expect(r.success).toBe(run === agencyCancel);   // 일반 취소의 「전체 취소는 되지 않았습니다」 답은 그대로
      const c = await camp(id);
      expect([c.status, c.sent_count, c.send_config.readHigh.brandLoaded, c.send_config.readHigh.nonBrandLoaded]).toEqual(['completed', 3, 0, 3]);
      expect([await refunded(id), await refunded(id, 'BRAND')]).toEqual([5, 3]);
      await setCode(BITO, waiting, 1000);
      await workers();
      expect([await refunded(id), await refunded(id, 'BRAND')]).toEqual([5, 3]);
    }
  });

  it('첫 조각이 들어오기 전(queued) 대행 취소 = 이미 발송 아님 · 표식과 정산 의무가 한 번에 · 재호출이 updated_at 을 안 건드림', async () => {
    const co = await company();
    const id = await campaign(co, { status: 'sending', phase: 'queued', charge: 4 });
    expect(await agencyCancel(co, id)).toMatchObject({ success: true, alreadySent: false, deferred: true, cancelledCount: 0 });
    const cfg = (await camp(id)).send_config;
    expect([cfg.loadCancelled, cfg.refundPendingCancel?.mode]).toEqual([true, 'settle']);
    const at = async () => String((await pool.query('SELECT updated_at::text AS u FROM campaigns WHERE id = $1', [id])).rows[0].u);
    const u = await at();
    expect(await agencyCancel(co, id)).toMatchObject({ success: true, alreadySent: false });
    expect(await at()).toBe(u);
  });

  it('후불 회사 = 적재 수만 맞추고 환불 0 · 비토 행에 이미 적힌 실패 코드는 9999 로 덮지 않는다', async () => {
    const co = await company('postpaid');
    const id = await campaign(co);
    await pool.query('UPDATE campaigns SET sent_count = 9 WHERE id = $1', [id]);
    await split(BITO, id);
    const ng = await smsq.add(BITO, id, { due: -900, code: 4000 });
    expect(await agencyCancel(co, id)).toMatchObject({ success: true, cancelledCount: 5, refundedAmount: 0 });
    expect(await camp(id)).toMatchObject({ status: 'completed', sent_count: 4 });
    expect((await smsq.rows(BITO, id)).find((r) => r.seqno === ng)?.status_code).toBe(4000);
  });
});

describe('A7 · A9 끊김 · 경합', () => {
  it('A9 세고 지우는 사이 모두 60초 선을 넘음 = 멈춘 수 0 · 환불 0 · 이미 발송 · 행 그대로', async () => {
    const co = await company();
    const id = await campaign(co, { charge: 3 });
    for (let i = 0; i < 3; i++) await smsq.add(BITO, id, { due: 300 });
    ctl.before = { match: /^DELETE/, run: async () => { await smsq.query(`UPDATE ${BITO} SET sendreq_time = NOW() WHERE app_etc1 = ?`, [id]); } };
    expect(await agencyCancel(co, id)).toMatchObject({ success: true, alreadySent: true, cancelledCount: 0, refundedAmount: 0 });
    expect(await smsq.rows(BITO, id)).toHaveLength(3);
    await workers();
    expect([(await camp(id)).status, (await camp(id)).sent_count, await refunded(id)]).toEqual(['completed', 3, 0]);
  });

  it('A7 명단 저장 실패 = 아무것도 안 지움', async () => {
    const co = await company();
    const id = await campaign(co, { charge: 8 });
    await split(BITO, id);
    ctl.fail = /DATE_FORMAT\(sendreq_time/;
    const r: any = await stopRemaining(id, { adminId: null, reason: '시험' });
    expect([r.ok, r.error]).toEqual([false, '멈출 명단을 저장하지 못해 멈추지 않았습니다. 잠시 후 다시 시도해 주세요.']);
    expect(await smsq.rows(BITO, id)).toHaveLength(8);
    expect([await refunded(id), (await camp(id)).send_config.refundPendingCancel]).toEqual([0, undefined]);
  });

  it('A7 두 표 중 하나만 지우고 끊김 = 명단은 실제로 없어진 행만 · 다시 멈추면 나머지까지 · 그 사이 이력 표로 옮겨진 행은 명단에 없음', async () => {
    const co = await company();
    const id = await campaign(co, { table: QT, charge: 6 });
    const q = [await smsq.add(QT, id, { due: 600 }), await smsq.add(QT, id, { due: 601 }), await smsq.add(QT, id, { due: 602 })];
    await smsq.add(BITO, id, { due: -300, code: 1000 });
    for (let i = 0; i < 2; i++) await smsq.add(BITO, id, { due: 700 });
    // 후보를 적은 뒤 · 지우기 직전에 한 행이 나가 이력 표로 옮겨진다
    ctl.before = { match: /^DELETE FROM SMSQ_SEND_1 /, run: async () => {
      await smsq.query(`DELETE FROM ${QT} WHERE seqno = ?`, [q[0]]);
      await smsq.add(LOG, id, { due: 0, code: 6, seqno: q[0] });
    } };
    ctl.fail = /^DELETE FROM SMSQ_SEND_15 /;
    await expect(stopRemaining(id, { adminId: null, reason: '시험' })).rejects.toThrow('시험: MySQL 끊김');
    expect(await listStoppedRecipients(id)).toHaveLength(2);
    expect(await refunded(id)).toBe(0);
    // 돌려주는 수 = 끊긴 첫 시도가 지운 2 + 이번 2 = 내려받는 명단과 같다
    expect(await stopRemaining(id, { adminId: null, reason: '시험' })).toMatchObject({ ok: true, stopped: 4 });
    expect(await listStoppedRecipients(id)).toHaveLength(4);
    await workers();
    expect([(await camp(id)).sent_count, await refunded(id)]).toEqual([2, 4]);
  });

  it('A7 멈춘 뒤 명단을 세지 못하면 수를 지어내지 않는다(null) · 명단을 받을 때 전부 나온다', async () => {
    const id = await campaign(await company(), { charge: 8 });
    await split(BITO, id);
    ctl.fail = /^SELECT seqno FROM SMSQ_SEND_15 WHERE app_etc1 = \? AND seqno IN/;
    const r: any = await stopRemaining(id, { adminId: null, reason: '시험' });
    expect([r.ok, r.stopped]).toEqual([true, null]);
    const left = (await smsq.rows(BITO, id)).length;
    expect(left).toBeLessThan(8);
    expect(await listStoppedRecipients(id)).toHaveLength(8 - left);
  });

  it('A7 명단이 한 쪽(5,000)을 넘고 행 번호 자릿수가 바뀌어도 첫 내려받기에 전부 나온다', async () => {
    const id = await campaign(await company());
    await pool.query(
      `INSERT INTO campaign_stopped_recipients (campaign_id, queue_table, seqno, phone, due_at)
       SELECT $1::uuid, $2, n, '0100000' || lpad((n % 10000)::text, 4, '0'), NOW() FROM generate_series(99999999::bigint, 100004999::bigint) AS n`, [id, BITO]);
    expect(await listStoppedRecipients(id)).toHaveLength(5001);
  });

  it('A7 받지 않는 경우와 답', async () => {
    const co = await company();
    const cases: Array<[CampOpt, string]> = [
      [{ sendType: 'journey' }, '여정 발송은 여정 화면에서 멈춰 주세요.'],
      [{ phase: 'processing' }, '아직 대기열에 넣는 중입니다. 잠시 뒤 다시 눌러 주세요.'],
      [{ status: 'sending' }, '아직 대기열에 넣는 중입니다. 잠시 뒤 다시 눌러 주세요.'],
      [{ status: 'scheduled', schedMin: 5 }, '아직 예약 시각 전입니다. [취소]를 눌러 주세요.'],
      [{ status: 'cancelled' }, '멈출 수 있는 상태가 아닙니다.'],
    ];
    for (const [o, error] of cases) {
      const id = await campaign(co, o);
      await split(BITO, id);
      expect(await stopRemaining(id, { adminId: null, reason: '시험' })).toEqual({ ok: false, status: 409, error });
      expect(await smsq.rows(BITO, id)).toHaveLength(8);
    }
    const key = randomUUID();
    const id = await campaign(co);
    await pool.query('UPDATE campaigns SET staging_id = $2 WHERE id = $1', [id, key]);
    await insertMinimalRow(pool, 'agency_send_requests', { id: randomUUID(), company_id: co, created_by: OWNER[co], status: 'queued', dispatch_key: key });
    await smsq.add(BITO, id, { due: 600 });
    expect(await stopRemaining(id, { adminId: null, reason: '시험' })).toMatchObject({ ok: false, error: '아직 한 통도 나가지 않은 대행발송입니다. 대행발송 내역에서 취소해 주세요.' });
  });

  it('정산이 실패하면 의무가 남고 일꾼이 같은 길로 한 번만 갚는다', async () => {
    const co = await company();
    const id = await campaign(co, { charge: 8 });
    await split(BITO, id);
    ctl.fail = /AS _g0/;   // 남은 행 세기 실패
    await expect(agencyCancel(co, id)).rejects.toThrow('시험: MySQL 끊김');
    expect([await refunded(id), (await camp(id)).send_config.refundPendingCancel?.mode]).toEqual([0, 'settle']);
    await workers();
    expect([(await camp(id)).sent_count, await refunded(id), (await camp(id)).send_config.refundPendingCancel]).toEqual([3, 5, undefined]);
  });
});

describe('A10 배포 경계 — 옛 건수 의무를 새 일꾼이 정산한다', () => {
  const ob = (state: string, n: number) => ({ refundPendingCancel: { state, sms: { count: n, messageType: 'SMS' }, at: new Date().toISOString() } });
  const pay = (co: string, id: string, n: number, key: string, type = 'SMS') =>
    prepaidRefund(co, n, type, id, '예약 취소 환불', 'campaign', { refundKey: key, forceKeyedPot: true });

  it.each([
    ['prepared 인데 CANCEL 로 이미 5건 지급', 'prepared', [['cancel', 5]], 5],
    ['ready + CANCEL 로 이미 5건 지급', 'ready', [['cancel', 5]], 5],
    ['CANCEL 2 · NOT_LOADED 3 으로 나뉘어 지급', 'ready', [['cancel', 2], ['notloaded', 3]], 5],
    ['CANCEL 2 만 지급', 'ready', [['cancel', 2]], 5],
    ['아직 안 줌', 'ready', [], 5],
  ] as Array<[string, string, Array<[string, number]>, number]>)('나감 3 · 지움 5 · %s → 누적 5 · 두 번 더 0', async (_n, state, paid, want) => {
    const co = await company();
    const id = await campaign(co, { charge: 8, config: ob(state, 5) });
    await split(BITO, id, { future: 0 });
    for (const [key, n] of paid) expect((await pay(co, id, n, key)).refunded).toBe(n * 11);
    await workers();
    expect(await refunded(id)).toBe(want);
    await workers();
    expect(await refunded(id)).toBe(want);
    expect((await camp(id)).send_config.refundPendingCancel).toBeUndefined();
  });

  it('센 수 3 · 지운 수 2 · 그 사이 집힌 1건 성공 → 2건', async () => {
    const co = await company();
    const id = await campaign(co, { charge: 3, config: ob('ready', 3) });
    await smsq.add(BITO, id, { due: -300, code: 1000 });
    await workers();
    expect(await refunded(id)).toBe(2);
  });

  it('문자 축만 지급 · 브랜드 3건은 전부 지움 → 브랜드 3건만', async () => {
    const co = await company();
    const id = await campaign(co, { channel: 'both', charge: 8, brandCharge: 3, config: ob('ready', 5) });
    await split(BITO, id, { future: 0 });
    await pay(co, id, 5, REFUND_KEYS.CANCEL);
    await workers();
    expect([await refunded(id), await refunded(id, 'BRAND')]).toEqual([5, 3]);
  });

  it('실패 환불 2건이 나간 뒤 3건 지움 → 합 5 · 이어서 대기 1건 실패 → 합 6', async () => {
    const co = await company();
    const id = await campaign(co, { charge: 8 });
    await smsq.add(BITO, id, { due: -900, code: 1000 });
    await smsq.add(BITO, id, { due: -900, code: 1000 });
    await smsq.add(BITO, id, { due: -900, code: 4000 });
    await smsq.add(BITO, id, { due: -900, code: 4000 });
    const w = await smsq.add(BITO, id, { due: -300 });
    for (let i = 0; i < 3; i++) await smsq.add(BITO, id, { due: 600 });
    await workers(1);
    expect(await refunded(id)).toBe(2);
    await agencyCancel(co, id);
    expect(await refunded(id)).toBe(5);
    await setCode(BITO, w, 4000);
    await workers();
    expect(await refunded(id)).toBe(6);
  });

  it('prepared · 예약까지 59초 남은 비토 행 → 0(나가는 행)', async () => {
    const co = await company();
    const id = await campaign(co, { status: 'scheduled', schedMin: 1, charge: 5, config: ob('prepared', 5) });
    for (let i = 0; i < 5; i++) await smsq.add(BITO, id, { due: 55 });
    await workers();
    expect([await refunded(id), (await camp(id)).status, (await smsq.rows(BITO, id)).length]).toEqual([0, 'completed', 5]);
  });

  it('적재 중이면 옛 형식 의무도 기다린다', async () => {
    const co = await company();
    const id = await campaign(co, { status: 'sending', phase: 'processing', charge: 5, config: ob('ready', 5) });
    await workers(1);
    expect([await refunded(id), !!(await camp(id)).send_config.refundPendingCancel]).toEqual([0, true]);
  });
});

describe('취소된 캠페인의 정리 일꾼', () => {
  it('비토에서 넘어간 행은 지우지도 덮지도 않고 알림 · 남은 미래 행은 지움 · QTmsg 집힌 행은 지금처럼 9999', async () => {
    const co = await company();
    const id = await campaign(co, { status: 'cancelled', table: QT });
    await pool.query('UPDATE campaigns SET cancelled_at = NOW() WHERE id = $1', [id]);
    const gone = await smsq.add(BITO, id, { due: -60 });
    const ng = await smsq.add(BITO, id, { due: -600, code: 4000 });
    await smsq.add(BITO, id, { due: 600 });
    await smsq.add(QT, id, { due: 600 });
    const picked = await smsq.add(QT, id, { due: -60, code: 200 });
    await sweepCancelledQueuesOnce();
    expect((await smsq.rows(BITO, id)).map((r) => [r.seqno, r.status_code])).toEqual([[gone, 100], [ng, 4000]]);
    expect((await smsq.rows(QT, id)).map((r) => [r.seqno, r.status_code])).toEqual([[picked, 9999]]);
    expect(ctl.alerts).toContain(`cancelled-but-sent:${id}`);
  });
});
