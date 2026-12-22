// replaces: none
/**
 * C201 ⑤ 템플릿 숨기기 — 저장 · 권한 · 다른 회사 · 칸 없음 503 · AI 추천에서 빠짐 — 실 PostgreSQL(★ 2026-12-22 · 설계서 §6 F1 · F2)
 *   라우트 · 추천 = 운영 코드 그대로 · 가짜 = 로그인 확인 · AI 호출.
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
import { ledgerBlockSql } from './pg/global-setup';
import alimtalkRoutes from '../../routes/alimtalk';
import { matchAlimtalkTemplate } from '../alimtalk-ai-matcher';
import { CAMPAIGN_PURPOSES, purposeCodes } from '../campaign-purpose';

/** 정보성 목적 하나 · 그 카테고리(후보가 하나면 AI 를 부르지 않는다) */
const PURPOSE = CAMPAIGN_PURPOSES.find((p) => p.kind !== 'ad')!;

const CO = randomUUID(); const OTHER = randomUUID();
const ADMIN = randomUUID(); const STAFF = randomUUID(); const OTHER_ADMIN = randomUUID();
const PROFILE = randomUUID();
let server: Server; let base = '';
const as = (userId: string, companyId: string, userType: string) => { who.user = { userId, companyId, userType }; };
const hide = async (code: string, body: unknown = { hidden: true }) => {
  const r = await fetch(`${base}/api/alimtalk/templates/${code}/hidden`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() as any };
};
const row = async (code: string) => (await pool.query('SELECT hidden_at, hidden_by FROM kakao_templates WHERE template_code = $1', [code])).rows[0];
const list = async () => ((await (await fetch(`${base}/api/alimtalk/templates`)).json()) as any).templates as any[];

beforeAll(async () => {
  for (const [id, name] of [[CO, 'C201 숨기기'], [OTHER, 'C201 다른 회사']]) await insertMinimalRow(pool, 'companies', { id, company_name: name, status: 'active' });
  for (const [id, co, t] of [[ADMIN, CO, 'admin'], [STAFF, CO, 'user'], [OTHER_ADMIN, OTHER, 'admin']]) {
    await insertMinimalRow(pool, 'users', { id, company_id: co, login_id: `c201h-${id.slice(0, 8)}`, user_type: t, status: 'active', is_active: true });
  }
  await insertMinimalRow(pool, 'kakao_sender_profiles', { id: PROFILE, company_id: CO, profile_key: 'c201-key', profile_name: 'C201', approval_status: 'APPROVED' });
  for (const code of ['C201_A', 'C201_B']) {
    await insertMinimalRow(pool, 'kakao_templates', { company_id: CO, profile_id: PROFILE, template_code: code, template_name: code, content: '주문이 접수되었습니다', status: 'APPROVED', category: purposeCodes(PURPOSE)[0], created_by: ADMIN });
  }
  const app = express();
  app.use(express.json());
  app.use('/api/alimtalk', alimtalkRoutes);
  await new Promise<void>((ok) => { server = app.listen(0, '127.0.0.1', () => ok()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);
afterAll(async () => { await new Promise((ok) => server?.close(ok)); });

describe('C201 ⑤', () => {
  it('F2 칸이 없으면(DDL 전) 503 DB_MIGRATION_PENDING', async () => {
    as(ADMIN, CO, 'company_admin');
    const r = await hide('C201_A');
    expect(r).toMatchObject({ status: 503, body: { code: 'DB_MIGRATION_PENDING' } });
  });

  it('숨기기 · 다시 눌러도 처음 시각 · 해제 · 목록 API 에는 남는다', async () => {
    await pool.query(ledgerBlockSql('C201-DDL-1'));
    as(ADMIN, CO, 'company_admin');
    const first = await hide('C201_A');
    expect(first.status).toBe(200);
    expect(first.body.hidden_at).toBeTruthy();
    expect((await hide('C201_A')).body.hidden_at).toBe(first.body.hidden_at);
    const saved = await row('C201_A');
    expect(saved.hidden_by).toBe(ADMIN);
    expect((await list()).map((t) => t.template_code).sort()).toEqual(['C201_A', 'C201_B']);
    expect((await hide('C201_A', { hidden: false })).body.hidden_at).toBeNull();
    expect(await row('C201_A')).toMatchObject({ hidden_at: null, hidden_by: null });
    expect((await hide('C201_A', { hidden: 'true' })).status).toBe(400);
  });

  it('F2 다른 회사 = 404 · 등록하지 않은 직원 = 403 · 값은 그대로', async () => {
    as(OTHER_ADMIN, OTHER, 'company_admin');
    expect((await hide('C201_B')).status).toBe(404);
    as(STAFF, CO, 'company_user');
    expect((await hide('C201_B')).status).toBe(403);
    expect((await row('C201_B')).hidden_at).toBeNull();
  });

  it('F1 숨긴 템플릿은 AI 추천 후보에서 빠진다', async () => {
    as(ADMIN, CO, 'company_admin');
    const pick = () => matchAlimtalkTemplate({ companyId: CO, campaignObjective: '주문 접수 안내', purposeKey: PURPOSE.key });
    await hide('C201_A');
    const one = await pick();
    expect([one.template, ...one.alternativeTemplates.map((a) => a.template)].filter(Boolean).map((t) => t!.template_code)).toEqual(['C201_B']);
    await hide('C201_B');
    expect((await pick()).suggestion).toContain('보낼 수 있는 승인 알림톡 템플릿이 없습니다');
  });
});
