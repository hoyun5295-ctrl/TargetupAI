// replaces: none
/**
 * C184 거래내역서 원단위 절사(항목줄 10원 단위) — 실 PostgreSQL
 * 설계서 docs/2026-12-11-billing-line-floor-unit-design.md §6 · §7. 기대값 = 설계서 §1 서버 실측(한라 11월 항목줄).
 *
 * 쥐는 것 = 슈퍼관리자 문 · 발급명 표(에이전트 발송ID 이름 · MySQL). SQL(원장 DDL · 설정 CT · 발행 INSERT 문장 · 상세 · 수량 조정 조회)은 원본 그대로 돈다.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'crypto';
import express from 'express';

vi.mock('../../middlewares/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.user = { userId: '00000000-0000-0000-0000-00000000c184', userType: 'super_admin' }; next(); },
  requireSuperAdmin: (_req: any, _res: any, next: any) => next(),
  requireCompanyAdmin: (_req: any, _res: any, next: any) => next(),
}));
vi.mock('../pay-stats', async (orig) => ({ ...(await orig<any>()), getAgentCustNameMap: async () => new Map() }));

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { getCompanyBillingSettings, upsertCompanyBillingSettings } from '../billing-settings';
import billingRouter from '../../routes/billing';

let server: Server;
let base = '';
const HALLA_NOV = [
  { message_type: 'SMS', unit_price: 8.5, success_count: 102, amount: 867 },
  { message_type: 'LMS', unit_price: 26, success_count: 8619, amount: 224094 },
  { message_type: 'KAKAO', unit_price: 5, success_count: 86442, amount: 432210 },
];

async function sheet(unit: 1 | 10 | null, subtotal: number) {
  const co = randomUUID();
  const id = randomUUID();
  await insertMinimalRow(pool, 'companies', { id: co, company_name: '절사 시험', name: '절사 시험' });
  await insertMinimalRow(pool, 'billings', {
    id, company_id: co, scope: 'combined', billing_start: '2026-10-31', billing_end: '2026-11-29', billing_year: 2026, billing_month: 11,
    subtotal, vat: Math.floor(subtotal / 10), total_amount: subtotal + Math.floor(subtotal / 10), ai_credit_supply: 0,
    ...(unit === null ? {} : { line_floor_unit: unit }),
  });
  for (const it of HALLA_NOV) {
    await insertMinimalRow(pool, 'billing_items', { billing_id: id, company_id: co, channel: 'agent', item_date: '2026-11-01', total_count: it.success_count, ...it });
  }
  return { co, id };
}
const get = async (path: string) => { const r = await fetch(`${base}${path}`); return { status: r.status, body: await r.json() as any }; };

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C184-DDL-1'));
  const app = express();
  app.use(express.json());
  app.use('/api/admin/billing', billingRouter);
  server = await new Promise<Server>((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/billing`;
}, 120_000);
afterAll(() => new Promise<void>((done) => server.close(() => done())));

describe('C184-DDL-1', () => {
  it('두 칸 = smallint · 기본 1 · NOT NULL · 다시 실행해도 오류 0 · CHECK = 1 · 10 만', async () => {
    await pool.query(ledgerBlockSql('C184-DDL-1'));
    const r = await pool.query(
      `SELECT table_name, data_type, column_default, is_nullable FROM information_schema.columns
        WHERE column_name = 'line_floor_unit' AND table_name IN ('billings','company_billing_settings') ORDER BY 1`,
    );
    expect(r.rows).toEqual([
      { table_name: 'billings', data_type: 'smallint', column_default: '1', is_nullable: 'NO' },
      { table_name: 'company_billing_settings', data_type: 'smallint', column_default: '1', is_nullable: 'NO' },
    ]);
    const co = randomUUID();
    await insertMinimalRow(pool, 'companies', { id: co, company_name: 'CHECK 시험', name: 'CHECK 시험' });
    await expect(pool.query(`INSERT INTO company_billing_settings (company_id, issue_scope, taxbill_day_policy, line_floor_unit) VALUES ($1, 'combined', 'last_day', 5)`, [co]))
      .rejects.toMatchObject({ code: '23514' });
  });
});

describe('C184 설정 CT(실 PG · to_jsonb ->> = 문자열 10 · Codex 설계 1R #1)', () => {
  it('행 없음 = 1 · 10 저장 → 10 · 미전송 저장 = 보존 · 1 저장 → 1', async () => {
    const co = randomUUID();
    await insertMinimalRow(pool, 'companies', { id: co, company_name: '설정 시험', name: '설정 시험' });
    expect((await getCompanyBillingSettings(co)).lineFloorUnit).toBe(1);
    await upsertCompanyBillingSettings(pool, co, { issueScope: 'combined', taxbillDayPolicy: 'last_day', lineFloorUnit: 10 });
    expect((await getCompanyBillingSettings(co)).lineFloorUnit).toBe(10);
    await upsertCompanyBillingSettings(pool, co, { issueScope: 'by_user', taxbillDayPolicy: 'last_day' });
    expect(await getCompanyBillingSettings(co)).toMatchObject({ issueScope: 'by_user', lineFloorUnit: 10 });
    await upsertCompanyBillingSettings(pool, co, { issueScope: 'by_user', taxbillDayPolicy: 'last_day', lineFloorUnit: 1 });
    expect((await getCompanyBillingSettings(co)).lineFloorUnit).toBe(1);
  });

  it('설정 저장 API = 10 저장 · 5 = 400(UserFacingError) · 다시 열면 10', async () => {
    const co = randomUUID();
    await insertMinimalRow(pool, 'companies', { id: co, company_name: '설정 API 시험', name: '설정 API 시험' });
    const put = async (body: any) => {
      const r = await fetch(`${base}/company-billing-settings/${co}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() as any };
    };
    expect((await put({ issue_scope: 'combined', taxbill_day_policy: 'last_day', line_floor_unit: 10 })).status).toBe(200);
    expect(await put({ issue_scope: 'combined', taxbill_day_policy: 'last_day', line_floor_unit: 5 }))
      .toMatchObject({ status: 400, body: { code: 'BILLING_SETTING_INVALID' } });
    const g = await get(`/company-billing-settings/${co}`);
    expect(g.body.settings.lineFloorUnit).toBe(10);
  });
});

describe('C184 발행 INSERT 문장(발행 코어 원문 · 실 PG)', () => {
  it('31칸 문장이 그대로 들어가고 행에 단위가 남는다', async () => {
    const src = readFileSync(resolve(__dirname, '..', 'billing-issue.ts'), 'utf8');
    const body = src.slice(src.indexOf('export async function issueBilling('), src.indexOf('export async function issueMinimumChargeBilling('));
    const sql = /`(INSERT INTO billings \([\s\S]*?RETURNING \*)`/.exec(body)![1];
    expect(sql).toContain('$31');
    const co = randomUUID();
    await insertMinimalRow(pool, 'companies', { id: co, company_name: 'INSERT 시험', name: 'INSERT 시험' });
    const params = [
      co, null, 2026, 11, '2026-10-31', '2026-11-29',
      0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0,
      657160, 65716, 722876, 0, 0, null, 'combined', null, 10,
    ];
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await c.query(sql, params);
      expect(r.rows[0]).toMatchObject({ line_floor_unit: 10, scope: 'combined' });
      expect(Number(r.rows[0].subtotal)).toBe(657160);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  });
});

describe('C184 발행 행 → 줄(상세 · 수량 조정 API · 실 PG)', () => {
  it('단위 10 행 = 860 · 224,090 · 432,210 · 헤더 대조 통과', async () => {
    const s = await sheet(10, 657160);
    const r = await get(`/${s.id}/items`);
    expect(r.status).toBe(200);
    expect(r.body.lines.map((l: any) => l.amount)).toEqual([860, 224090, 432210]);
    expect(r.body.header_check.ok).toBe(true);
    expect(r.body.billing.line_floor_unit).toBe(10);
  });

  it('칸을 적지 않은 행(기본 1) = 지금 금액 867 · 224,094 · 432,210', async () => {
    const s = await sheet(null, 657171);
    const r = await get(`/${s.id}/items`);
    expect(r.body.lines.map((l: any) => l.amount)).toEqual([867, 224094, 432210]);
    expect(r.body.header_check.ok).toBe(true);
  });

  it('수량 조정 조회(loadBillingPeriod 별칭 · to_jsonb) = 200 · 단위 10 줄', async () => {
    const s = await sheet(10, 657160);
    const r = await get(`/${s.id}/qty-adjustments`);
    expect(r.status).toBe(200);
    expect(r.body.lines.map((l: any) => [l.count, l.amount])).toEqual([[102, 860], [8619, 224090], [86442, 432210]]);
  });
});
