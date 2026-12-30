// replaces: none
/**
 * C225 라인 없는 회사 = 접수 0 · 차감 0 · 크레딧 0 — 실 PostgreSQL 판(★ 2026-12-31 · 설계서 docs/2026-12-31-c225-agent-fallback-line-gate-design.md §4-4)
 *   L2 공용 접수 · L2-2 모바일 DM 첫 발행 · L2-3 자동마케팅 회차 · L3 접수 뒤 라인이 꺼짐 · L6 쓰는 라인은 못 끔
 * 바깥(MySQL 큐 · 경보 · 담당자 문자 · Redis)만 시험이 쥔다.
 */
import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'crypto';

vi.hoisted(() => { process.env.JWT_SECRET = process.env.JWT_SECRET || 'c225-test-only-jwt-secret-000000000000'; });
vi.mock('../../middlewares/auth', async (orig) => { const pass = (_q: any, _s: any, n: any) => n(); return { ...(await orig<any>()), authenticate: pass, requireSuperAdmin: pass }; });
vi.mock('../../config/database', async (orig) => ({ ...(await orig<any>()), mysqlQuery: vi.fn(async () => []), withBoundedMysql: async (_ms: number, work: any) => work(async () => []) }));
vi.mock('../../config/defaults', async (orig) => ({ ...(await orig<any>()), SEND_HOURS: { start: 0, end: 24 }, redis: { set: vi.fn(async () => 'OK'), get: vi.fn(async () => null), del: vi.fn(async () => 1) } }));
vi.mock('../system-alert', async (orig) => ({ ...(await orig<any>()), sendSystemAlert: async () => 1, alertPassFailures: async () => undefined }));
vi.mock('../direct-send-worker', async (orig) => ({ ...(await orig<any>()), triggerDirectSendWorker: () => undefined }));

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { createDirectSendCampaign } from '../direct-send-core';
import { runDirectSendOnce, __directSendTest } from '../direct-send-worker';
import { invalidateLineGroupCache } from '../sms-queue';
import { runAutoSendPass } from '../continuous-operator';
import { normalizeSegmentParams } from '../automarketing-segment';
import { dmRouter } from '../../routes/dm';
import adminRouter from '../../routes/admin';

const one = async (sql: string, p: unknown[] = []) => (await pool.query(sql, p)).rows[0];
async function line(type = 'bito', tables = ['SMSQ_SEND_13']): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'sms_line_groups', { id, group_name: `C225 ${id.slice(0, 6)}`, group_type: type, sms_tables: tables, is_active: true });
  return id;
}
async function company(o: { line?: string | null; userLine?: string | null } = {}): Promise<{ co: string; user: string }> {
  const co = randomUUID(); const user = randomUUID(); const plan = randomUUID();
  await insertMinimalRow(pool, 'plans', { id: plan, plan_code: `C225-${plan.slice(0, 8)}`, plan_name: 'C225 시험', ai_credits_per_month: 100000, is_active: true });
  await insertMinimalRow(pool, 'companies', { id: co, company_name: 'C225 시험', billing_type: 'prepaid', balance: 100000, cost_per_sms: 10, cost_per_lms: 30, line_group_id: o.line ?? null, plan_id: plan, subscription_status: 'active', opt_out_080_number: '0801234567' });
  await insertMinimalRow(pool, 'users', { id: user, company_id: co, user_type: 'admin', is_active: true, phone: '010-0000-1231', login_id: `t-1231-${co.slice(0, 8)}`, line_group_id: o.userLine ?? null });
  await insertMinimalRow(pool, 'callback_numbers', { id: randomUUID(), company_id: co, phone: '0212345678', is_default: true });
  invalidateLineGroupCache();
  return { co, user };
}
async function staging(co: string, n = 3): Promise<string> {
  const sid = randomUUID();
  await pool.query(`INSERT INTO campaign_send_staging (staging_id, company_id, phone, name) SELECT $1::uuid, $2::uuid, '0100000' || lpad(g::text, 4, '0'), NULL FROM generate_series(1, $3::int) g`, [sid, co, n]);
  return sid;
}
async function customers(co: string, n = 3) {
  for (let i = 0; i < n; i++) await insertMinimalRow(pool, 'customers', { id: randomUUID(), company_id: co, phone: `010000012${String(i).padStart(2, '0')}`, is_active: true, sms_opt_in: true });
}
const spec = (stagingId: string, total = 3) => ({
  stagingId, campaignName: 'C225', msgType: 'SMS', message: '안내드려요', subject: null, callback: '0212345678', sendChannel: 'sms', adEnabled: false, total, dedupEnabled: true, unsubFilterEnabled: true,
} as any);
const money = async (co: string) => ({
  balance: Number((await one('SELECT balance FROM companies WHERE id = $1', [co])).balance),
  tx: Number((await one('SELECT COUNT(*)::int AS n FROM balance_transactions WHERE company_id = $1', [co])).n),
  credit: Number((await one('SELECT COUNT(*)::int AS n FROM ai_credit_transactions WHERE company_id = $1', [co])).n),
  campaigns: Number((await one('SELECT COUNT(*)::int AS n FROM campaigns WHERE company_id = $1', [co])).n),
});
const NONE = { balance: 100000, tx: 0, credit: 0, campaigns: 0 };
async function call(router: any, method: string, path: string, req: any) {
  const layer = router.stack.find((l: any) => l.route?.path === path && l.route.methods?.[method]);
  const out: { status: number; body: any } = { status: 200, body: null };
  const res: any = { status(c: number) { out.status = c; return res; }, json(b: any) { out.body = b; return res; }, on() { return res; }, once() { return res; } };
  await layer.route.stack[layer.route.stack.length - 1].handle({ params: {}, query: {}, body: {}, headers: {}, ip: '127.0.0.1', get: () => undefined, ...req }, res);
  return out;
}

describe('L2 공용 접수', () => {
  it('라인이 없으면 거절 · 캠페인 0 · 잔액 그대로', async () => {
    const s = await company();
    await expect(createDirectSendCampaign(spec(await staging(s.co)), { companyId: s.co, userId: s.user })).rejects.toMatchObject({ code: 'LINE_GROUP_NOT_SET', httpStatus: 400, message: '발송 라인그룹이 설정되지 않았습니다. 관리자에게 문의해주세요.' });
    expect(await money(s.co)).toEqual(NONE);
  });
  it('회사 라인 · 사용자 라인 어느 쪽이든 있으면 접수된다', async () => {
    const l = await line();
    for (const o of [{ line: l }, { userLine: l }]) {
      const s = await company(o);
      const r = await createDirectSendCampaign(spec(await staging(s.co)), { companyId: s.co, userId: s.user });
      expect(r.campaignId).toBeTruthy();
      expect((await money(s.co)).campaigns).toBe(1);
    }
  });
  it('캠페인을 만들기 전에 던졌는지 부른 쪽이 안다 = 거절 · 라인 조회의 DB 오류에는 알림 0 · 접수되면 한 번', async () => {
    const onInsert = vi.fn();
    const none = await company();
    await expect(createDirectSendCampaign(spec(await staging(none.co)), { companyId: none.co, userId: none.user, onInsert })).rejects.toMatchObject({ code: 'LINE_GROUP_NOT_SET' });
    const s = await company({ line: await line() });
    const broken = createDirectSendCampaign(spec(await staging(s.co)), { companyId: s.co, userId: '아이디 꼴이 아님', onInsert });
    await expect(broken).rejects.toThrow(/uuid/);   // 라인 조회가 DB 오류로 실패
    expect(onInsert).not.toHaveBeenCalled();
    expect(await money(s.co)).toEqual(NONE);
    await createDirectSendCampaign(spec(await staging(s.co)), { companyId: s.co, userId: s.user, onInsert });
    expect(onInsert).toHaveBeenCalledTimes(1);
  });
});

describe('L2-2 모바일 DM 첫 발행', () => {
  it('발행 확인까지 눌러도 라인이 없으면 400 · 발행 상태 · 주소 · 크레딧 그대로', async () => {
    const s = await company(); await customers(s.co);
    const dm = randomUUID();
    await insertMinimalRow(pool, 'dm_pages', { id: dm, company_id: s.co, title: 'C225 DM', status: 'draft', layout_mode: 'scroll', created_by: s.user, short_code: null });
    await pool.query(`UPDATE dm_pages SET sections = $1::jsonb WHERE id = $2`, [JSON.stringify([{ id: 't1', type: 'text_card', order: 0, visible: true, props: { headline: '안내', body: '매장 안내입니다' } }]), dm]);
    const r = await call(dmRouter, 'post', '/:id/send-to-target', { params: { id: dm }, user: { companyId: s.co, userId: s.user, userType: 'company_admin' }, body: { allCustomers: true, messageText: '안내 %DM링크%', confirmPublishFee: true } });
    expect([r.status, r.body.code]).toEqual([400, 'LINE_GROUP_NOT_SET']);
    expect(await one(`SELECT status, short_code FROM dm_pages WHERE id = $1`, [dm])).toEqual({ status: 'draft', short_code: null });
    expect(await money(s.co)).toEqual(NONE);
  });
});

describe('L2-3 자동마케팅 회차', () => {
  it('라인이 없으면 검토로 · 사유 = 라인 · 회차 크레딧 0 · 운영자는 그대로 켜 둠', async () => {
    const s = await company(); await customers(s.co);
    const op = randomUUID(); const id = randomUUID();
    await insertMinimalRow(pool, 'continuous_operators', { id: op, company_id: s.co, name: 'C225 안내', status: 'active', created_by: s.user, schedule: 'daily', schedule_time: '10:00', segment_key: 'all', callback_number: '0212345678', channel: 'sms', copy_mode: 'fixed', fixed_copy: { subject: '', body: '매장 안내드려요' } });
    await insertMinimalRow(pool, 'operator_proposals', {
      id, operator_id: op, company_id: s.co, status: 'scheduled', recipient_count: 3, cost_estimate: 30, scheduled_send_at: new Date(Date.now() - 60_000), spam_test_status: 'pass', reviewed_by: s.user, reviewed_at: new Date(),
      proposal_json: { messages: [{ variantId: 'a', body: '매장 안내드려요', subject: '' }], channel: { recommended: 'SMS', isAd: false }, target: { segmentKey: 'all', segmentParams: normalizeSegmentParams('all', null), filters: {} }, meta: { copyMode: 'fixed' } },
      expires_at: new Date(Date.now() + 86400_000),
    });
    await runAutoSendPass();
    const p = await one(`SELECT status, auto_execute_reason FROM operator_proposals WHERE id = $1`, [id]);
    expect(p).toEqual({ status: 'admin_review', auto_execute_reason: '발송 라인그룹이 설정되지 않았습니다. 관리자에게 문의해주세요' });
    expect((await one(`SELECT status FROM continuous_operators WHERE id = $1`, [op])).status).toBe('active');
    expect(await money(s.co)).toEqual(NONE);
  });
});

describe('L3 접수 뒤 라인이 꺼지면 = 적재 0 · 전량 환불 · 사유', () => {
  it('실패로 마감하고 차감한 만큼 돌려준다', async () => {
    const l = await line(); const s = await company({ line: l });
    await pool.query(`UPDATE campaigns SET send_phase = 'sent' WHERE send_phase IN ('queued', 'processing')`);
    __directSendTest.reset();
    const { campaignId } = await createDirectSendCampaign(spec(await staging(s.co)), { companyId: s.co, userId: s.user });
    expect((await money(s.co)).balance).toBeLessThan(100000);
    await pool.query(`UPDATE sms_line_groups SET is_active = false WHERE id = $1`, [l]); invalidateLineGroupCache();
    for (let i = 0; i < 100; i++) {
      await runDirectSendOnce();
      if ((await one(`SELECT send_phase FROM campaigns WHERE id = $1`, [campaignId])).send_phase === 'sent') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const c = await one(`SELECT status, send_phase, sent_count, send_config->'failure'->>'reason' AS why FROM campaigns WHERE id = $1`, [campaignId]);
    expect(c).toMatchObject({ status: 'failed', send_phase: 'sent', sent_count: 0, why: '발송 라인이 정해지지 않았습니다 · 적재하지 않고 전량 환불합니다' });
    expect((await money(s.co)).balance).toBe(100000);
  });
});

describe('L6 라인 끄기', () => {
  const put = (id: string, body: any) => call(adminRouter, 'put', '/line-groups/:id', { params: { id }, body, user: { userId: ADMIN_ID } });
  const ADMIN_ID = randomUUID();
  const active = async (id: string) => (await one('SELECT is_active FROM sms_line_groups WHERE id = $1', [id])).is_active;
  it('쓰는 고객사 · 사용자가 있으면 400 · 테스트 · 인증은 언제나 400 · 아무도 안 쓰면 꺼진다', async () => {
    await insertMinimalRow(pool, 'super_admins', { id: ADMIN_ID, login_id: `ceo-c225-${ADMIN_ID.slice(0, 6)}`, name: 'C225' });
    process.env.LINE_GROUP_ADMIN_USERS = `ceo-c225-${ADMIN_ID.slice(0, 6)}`;
    const byCompany = await line(); await company({ line: byCompany }); await company({ line: byCompany });
    const byUser = await line(); await company({ userLine: byUser });
    const free = await line(); const auth = await line('auth', ['SMSQ_SEND_16']);
    let r = await put(byCompany, { isActive: false });
    expect([r.status, r.body.error]).toEqual([400, '이 라인을 쓰는 고객사 2곳, 사용자 0명이 있어 끌 수 없습니다. 먼저 다른 라인으로 바꿔 주세요.']);
    r = await put(byUser, { isActive: false });
    expect([r.status, r.body.error]).toEqual([400, '이 라인을 쓰는 고객사 0곳, 사용자 1명이 있어 끌 수 없습니다. 먼저 다른 라인으로 바꿔 주세요.']);
    r = await put(byCompany, { groupType: 'test' });
    expect(r.status).toBe(400);
    r = await put(auth, { isActive: false });
    expect([r.status, r.body.error]).toEqual([400, '로그인 인증과 안내 문자가 나가는 라인이라 끄거나 타입을 바꿀 수 없습니다.']);
    expect((await put(auth, { groupType: 'bito' })).status).toBe(400);
    expect((await put(auth, { groupType: 'auth', isActive: true, groupName: '인증 이름' })).status).toBe(200);
    expect([await active(byCompany), await active(byUser), await active(auth)]).toEqual([true, true, true]);
    r = await put(free, { isActive: false });
    expect([r.status, await active(free)]).toEqual([200, false]);
    // 쓰는 라인도 이름 · 순서는 고칠 수 있다
    r = await put(byCompany, { groupName: '바꾼 이름', isActive: true });
    expect([r.status, r.body.lineGroup.group_name]).toEqual([200, '바꾼 이름']);
  });
});
