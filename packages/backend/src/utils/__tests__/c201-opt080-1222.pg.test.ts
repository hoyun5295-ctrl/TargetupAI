// replaces: none
/**
 * C201 ④ 080 저장 두 길 · 수신거부 전화 매칭 · 표시 번호 — 실 PostgreSQL(★ 2026-12-22 · 설계서 docs/2026-12-22-c201-five-tickets-design.md §6 E2 · E2-2)
 *   라우트 · CT = 운영 코드 그대로 · 가짜 = 로그인 확인만. 번호 = 도달 불가 080-000-xxxx · 010-0000-xxxx.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import express from 'express';

const who = vi.hoisted(() => { process.env.JWT_SECRET = process.env.JWT_SECRET || 'c201-test-only-jwt-secret-000000000000'; return { user: null as any }; });
vi.mock('../../middlewares/auth', async (orig) => {
  const pass = (req: any, _res: any, next: any) => { req.user = who.user; next(); };
  return { ...(await orig<any>()), authenticate: pass, requireSuperAdmin: pass, requireCompanyAdmin: pass };
});

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { getOpt080Number } from '../messageUtils';
import { process080Callback, CAMPAIGN_OPT080_SELECT_EXPR, CAMPAIGN_OPT080_LEFT_JOIN } from '../unsubscribe-helper';
import adminRoutes from '../../routes/admin';
import companiesRoutes from '../../routes/companies';

const A = '080-000-0001'; const B = '080-000-0002'; const C = '080-000-0003';
let server: Server; let base = '';
const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() as any };
};
async function company(values: Record<string, unknown>): Promise<{ co: string; user: string }> {
  const co = randomUUID(); const user = randomUUID();
  await insertMinimalRow(pool, 'companies', { id: co, company_name: `C201 080 ${co.slice(0, 6)}`, status: 'active', ...values });
  await insertMinimalRow(pool, 'users', { id: user, company_id: co, login_id: `c201-${user.slice(0, 8)}`, user_type: 'admin', status: 'active', is_active: true });
  return { co, user };
}
const cols = async (co: string) => (await pool.query('SELECT opt_out_080_number AS o, reject_number AS r, contact_name AS n, opt_out_auto_sync AS s FROM companies WHERE id = $1', [co])).rows[0];

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use('/api/companies', companiesRoutes);
  await new Promise<void>((ok) => { server = app.listen(0, '127.0.0.1', () => ok()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);
afterAll(async () => { await new Promise((ok) => server?.close(ok)); });

describe('E2 저장', () => {
  it('슈퍼관리자 — 두 칸이 다른 회사에서 연락처만 저장 = 두 칸 · 발송 번호 그대로 / 화면 = 지금 발송에 붙는 번호', async () => {
    const { co, user } = await company({ opt_out_080_number: A, reject_number: B });
    who.user = { userId: user, userType: 'super_admin' };
    const seen = (await call('GET', `/api/admin/companies/${co}`)).body.company;
    expect(seen.reject_number).toBe(A);
    expect(seen).not.toHaveProperty('opt080_now');
    const r = await call('PUT', `/api/admin/companies/${co}`, { contactName: '담당 바꿈', rejectNumber: seen.reject_number });
    expect(r.status).toBe(200);
    expect(await cols(co)).toMatchObject({ o: A, r: B, n: '담당 바꿈' });
    expect(await getOpt080Number(user, co)).toBe(A);
    // 하이픈만 다른 같은 번호 · 안 보낸 칸 = 그대로
    await call('PUT', `/api/admin/companies/${co}`, { rejectNumber: A.replace(/-/g, '') });
    await call('PUT', `/api/admin/companies/${co}`, { contactName: '또 바꿈' });
    expect(await cols(co)).toMatchObject({ o: A, r: B, n: '또 바꿈' });
  });

  it('슈퍼관리자 — 번호를 바꾸면 두 칸 함께 = 바로 발송 번호 · 비우면 둘 다 지움', async () => {
    const { co, user } = await company({ opt_out_080_number: A, reject_number: B });
    who.user = { userId: user, userType: 'super_admin' };
    expect((await call('PUT', `/api/admin/companies/${co}`, { rejectNumber: ` ${C} ` })).status).toBe(200);
    expect(await cols(co)).toMatchObject({ o: C, r: C });
    expect(await getOpt080Number(user, co)).toBe(C);
    expect((await call('PUT', `/api/admin/companies/${co}`, { rejectNumber: '' })).status).toBe(200);
    expect(await cols(co)).toMatchObject({ o: null, r: null });
  });

  it('슈퍼관리자 사용자 저장 — 안 보낸 칸은 저장하는 순간의 값 그대로(읽고 쓰는 사이 다른 관리자가 바꾼 080 을 되돌리지 않는다) · 보낸 빈 값은 지움', async () => {
    const { user } = await company({});
    who.user = { userId: user, userType: 'super_admin' };
    await pool.query("UPDATE users SET opt_out_080_number = $2, store_codes = ARRAY['S1'] WHERE id = $1", [user, A]);
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      await other.query("UPDATE users SET opt_out_080_number = $2, store_codes = ARRAY['S2'] WHERE id = $1", [user, B]);
      const saving = call('PUT', `/api/admin/users/${user}`, { name: '이름만 바꿈' });   // 줄 잠금에서 기다린다
      for (let i = 0; ; i++) {
        const w = await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FROM users WHERE id = $1 FOR UPDATE%'");
        if (w.rows.length > 0) break;
        if (i > 100) throw new Error('저장이 잠금에서 기다리지 않았다');
        await new Promise((ok) => setTimeout(ok, 20));
      }
      await other.query('COMMIT');
      expect((await saving).status).toBe(200);
    } finally { other.release(); }
    const row = async () => (await pool.query('SELECT name, opt_out_080_number AS o, store_codes AS s FROM users WHERE id = $1', [user])).rows[0];
    expect(await row()).toEqual({ name: '이름만 바꿈', o: B, s: ['S2'] });
    // 이 관리자의 감사 기록 = 이 관리자가 바꾼 이름만
    const log = await pool.query("SELECT details->'changed' AS c FROM audit_logs WHERE action = 'user_update' AND target_id = $1", [user]);
    expect(log.rows).toEqual([{ c: ['name'] }]);
    expect((await call('PUT', `/api/admin/users/${user}`, { optOut080Number: null, storeCodes: null })).status).toBe(200);
    expect(await row()).toEqual({ name: '이름만 바꿈', o: null, s: null });
  });

  it('고객사 — 080 은 그대로 · 나머지 칸 저장 · 다른 번호를 보냈으면 안 바뀌었다고 답한다', async () => {
    const { co, user } = await company({ opt_out_080_number: A, reject_number: B });
    await pool.query('UPDATE users SET opt_out_080_number = $2 WHERE id = $1', [user, C]);
    who.user = { userId: user, companyId: co, userType: 'company_admin' };
    const r = await call('PUT', '/api/companies/settings/v2', { reject_number: '080-000-0009', monthly_budget: 12345 });
    expect(r.status).toBe(200);
    expect(r.body.message).toContain('080 번호는 바뀌지 않았습니다');
    expect(await cols(co)).toMatchObject({ o: A, r: B });
    expect((await pool.query('SELECT opt_out_080_number AS o FROM users WHERE id = $1', [user])).rows[0].o).toBe(C);
    expect(Number((await pool.query('SELECT monthly_budget AS m FROM companies WHERE id = $1', [co])).rows[0].m)).toBe(12345);
    for (const body of [{ reject_number: C.replace(/-/g, '') }, { monthly_budget: 1 }]) {
      expect((await call('PUT', '/api/companies/settings/v2', body)).body.message).toBe('설정이 저장되었습니다');
    }
  });
});

describe('E2-2 회사 자동연동 · 표시 번호', () => {
  it('번호가 reject_number 에만 있는 회사 — 끄면 0명 · 켜면 활성 계정에 등록 · 계정별 표가 같은 번호', async () => {
    const num = '0800000077';
    const { co, user } = await company({ reject_number: '080-000-0077', opt_out_auto_sync: false });
    who.user = { userId: user, userType: 'super_admin' };
    expect((await process080Callback('01000000077', num)).success).toBe(false);
    const before = (await call('GET', `/api/admin/companies/${co}/opt080`)).body;
    expect(before).toMatchObject({ number: '080-000-0077', autoSync: false });
    expect(before.accounts).toMatchObject([{ id: user, number: '080-000-0077', own: false, auto_sync: false }]);
    expect((await call('PUT', `/api/admin/companies/${co}/opt080`, { autoSync: 'yes' })).status).toBe(400);
    expect((await call('PUT', `/api/admin/companies/${co}/opt080`, { autoSync: true })).body).toEqual({ autoSync: true });
    expect((await process080Callback('01000000077', num)).insertedCount).toBe(1);
    expect((await pool.query('SELECT source FROM unsubscribes WHERE company_id = $1 AND phone = $2', [co, '01000000077'])).rows).toEqual([{ source: '080_ars' }]);
  });

  it('결과 화면 번호 = 발송에 붙은 번호(자동연동이 꺼진 계정의 자기 번호 · reject_number 에만 있는 회사)', async () => {
    const own = await company({ opt_out_080_number: A });
    await pool.query('UPDATE users SET opt_out_080_number = $2, opt_out_auto_sync = false WHERE id = $1', [own.user, C]);
    const only = await company({ reject_number: B });
    for (const t of [own, only]) {
      const id = randomUUID();
      await insertMinimalRow(pool, 'campaigns', { id, company_id: t.co, created_by: t.user, campaign_name: 'C201', status: 'completed' });
      const shown = (await pool.query(`SELECT ${CAMPAIGN_OPT080_SELECT_EXPR} FROM campaigns c ${CAMPAIGN_OPT080_LEFT_JOIN} WHERE c.id = $1`, [id])).rows[0].opt_out_080_number;
      expect(shown).toBe(await getOpt080Number(t.user, t.co));
    }
  });
});
