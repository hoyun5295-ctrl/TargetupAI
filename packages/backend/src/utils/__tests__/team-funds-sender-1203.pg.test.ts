// replaces: none
/**
 * Team 다리 비용 · 발신번호 문 — 실 PostgreSQL 판(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-5 H3 · H3b · H4 · §25-6)
 * 실제 HTTP 로 다리 문을 띄워 답 · 표 줄을 본다. 기대 문장 = routes/balance.ts · routes/sender-registration.ts 가 내는 문장(손으로 옮겨 적음).
 * 번호 = 도달 불가 합성(0100000xxxx) · 문자 = MySQL 적재 손(기록만) · 서류 = 시험 뒤 지움.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

const ctl = vi.hoisted(() => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'team-funds-1203-jwt-secret-0123456789abcdef';
  process.env.TEAM_BRIDGE_KEY = 'team-funds-1203-bridge-key-0123456789abcdef';
  return { sms: [] as Array<{ sql: string; params: any[] }> };
});
vi.mock('../../config/database', async (orig) => ({
  ...(await orig<any>()),
  mysqlQuery: vi.fn(async (sql: string, params: any[] = []) => {
    ctl.sms.push({ sql, params });
    return [];
  }),
}));

import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'crypto';
import { rmSync } from 'fs';
import path from 'path';
import express from 'express';
import { pool, query } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { teamBridgeInternalRoutes } from '../../routes/team-bridge';
import { setTeamBridge } from '../team-bridge';

const KEY = 'team-funds-1203-bridge-key-0123456789abcdef';
const DOCS = path.resolve(__dirname, '../../../uploads/sender-docs');
let server: Server;
let root = '';
let CO = '';
let ADMIN = '';
const stored: string[] = [];

async function company(over: Record<string, unknown> = {}, team = true): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'companies', { id, company_name: '다리 비용 상사', name: '다리 비용 상사', ceo_name: '나대표', status: 'active', billing_type: 'prepaid', ...over });
  if (team) expect(await setTeamBridge(id, true, null)).toBe(true);
  return id;
}
async function user(companyId: string, loginId: string, userType: 'admin' | 'user'): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'users', { id, company_id: companyId, login_id: loginId, user_type: userType, status: 'active', is_active: true, is_system: false, name: '다리 담당', phone: '01000001203', created_at: userType === 'admin' ? '2026-01-01' : '2026-02-01' });
  return id;
}
async function door(method: 'GET' | 'POST', p: string, body?: unknown) {
  const isForm = body instanceof FormData;
  const r = await fetch(`${root}/internal/team-bridge${p}`, {
    method,
    headers: { 'x-team-bridge-key': KEY, ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: isForm ? (body as FormData) : JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: (await r.json()) as any };
}
const deposits = async (cid: string) => (await query(`SELECT id, amount, depositor_name, held_reason, explanation_note FROM deposit_requests WHERE company_id = $1 ORDER BY created_at`, [cid])).rows;

beforeAll(async () => {
  await query(ledgerBlockSql('C166-DDL-1'));
  await query(ledgerBlockSql('C173-DDL-1')); // 묶음 4 다리 칸(hanjul_web) · 다리 스위치 CT 가 읽고 쓴다
  CO = await company();
  ADMIN = await user(CO, 'tf_admin_1203', 'admin');
  await user(CO, 'tf_member_1203', 'user');
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json({ limit: '30mb' }));
  app.use('/internal/team-bridge', teamBridgeInternalRoutes);
  server = await new Promise<Server>((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000);
afterAll(async () => {
  for (const f of stored) rmSync(path.join(DOCS, f), { force: true });
  await new Promise<void>((done) => server.close(() => done()));
});

describe('입금 요청 · 소명 문(H3 · H3b)', () => {
  it('접수 = 201 · 고른 칸만(보류 사유 원문 0) · 확인 필요 = 표의 보류와 같음 · 라우트 거절 문장 그대로', async () => {
    const ok = await door('POST', '/v1/deposit-request', { companyId: CO, requesterLoginId: null, amount: 100000, depositorName: '나대표' });
    expect(ok.status).toBe(201);
    expect(Object.keys(ok.body.request).sort()).toEqual(['amount', 'createdAt', 'depositorName', 'id', 'status']);
    const [row] = await deposits(CO);
    expect(ok.body.request).toMatchObject({ id: row.id, amount: 100000, depositorName: '나대표', status: 'pending' });
    expect(ok.body.reviewRequired).toBe(row.held_reason !== null);
    expect(ok.body.message).toBe(row.held_reason ? '입금 확인 요청이 접수되었습니다. 입금자명 확인이 필요해 담당자 확인 후 처리됩니다.' : '입금 확인 요청이 접수되었습니다.');
    expect(JSON.stringify(ok.body)).not.toContain('held');

    const refuse = async (body: Record<string, unknown>) => (await door('POST', '/v1/deposit-request', { companyId: CO, ...body })).body;
    expect(await refuse({ amount: 100000, depositorName: '나대표' })).toEqual({ error: 'REFUSED', message: '동일 금액의 입금 요청이 이미 접수되어 있습니다. 잠시 후 다시 시도해주세요.' });
    expect(await refuse({ amount: 999, depositorName: '나대표' })).toEqual({ error: 'REFUSED', message: '1,000원 이상 1억원 이하의 원 단위 금액을 입력해주세요.' });
    expect(await refuse({ amount: 5000, depositorName: ' ' })).toEqual({ error: 'REFUSED', message: '입금자명을 입력해주세요.' });
    expect(await deposits(CO)).toHaveLength(1);
  });
  it('후불 = 라우트 문장 · 시연 회사 = 시연 막기 · Team 꺼짐 = 403(표 줄 0)', async () => {
    const post = await company({ billing_type: 'postpaid' });
    await user(post, 'tf_post_admin', 'admin');
    expect((await door('POST', '/v1/deposit-request', { companyId: post, amount: 5000, depositorName: '나대표' })).body).toEqual({ error: 'REFUSED', message: '선불 요금제 고객사만 이용 가능합니다.' });
    const demo = await company({ is_demo: true });
    await user(demo, 'tf_demo_admin', 'admin');
    expect(await door('POST', '/v1/deposit-request', { companyId: demo, amount: 5000, depositorName: '나대표' })).toEqual({ status: 409, body: { error: 'DEMO_BLOCKED', message: '시연 회사는 실제로 보내거나 결제하지 않습니다.' } });
    const off = await company({}, false);
    await user(off, 'tf_off_admin', 'admin');
    expect((await door('POST', '/v1/deposit-request', { companyId: off, amount: 5000, depositorName: '나대표' })).status).toBe(403);
    for (const c of [post, demo, off]) expect(await deposits(c)).toHaveLength(0);
  });
  it('소명 = 보류 줄만 · 다른 회사 · 보류 아님 · 꼴 밖 = 404 같은 문장', async () => {
    const held = randomUUID();
    const plain = randomUUID();
    const other = await company();
    const otherHeld = randomUUID();
    await insertMinimalRow(pool, 'deposit_requests', { id: held, company_id: CO, amount: 7000, depositor_name: '김다른', status: 'pending', held_reason: '시험 보류', created_at: new Date() });
    await insertMinimalRow(pool, 'deposit_requests', { id: plain, company_id: CO, amount: 8000, depositor_name: '나대표', status: 'pending', created_at: new Date() });
    await insertMinimalRow(pool, 'deposit_requests', { id: otherHeld, company_id: other, amount: 7000, depositor_name: '김다른', status: 'pending', held_reason: '시험 보류', created_at: new Date() });
    expect(await door('POST', `/v1/deposit-request/${held}/explanation`, { companyId: CO, note: '본인 가족 계좌예요' })).toEqual({ status: 200, body: { message: '소명이 접수되었습니다. 담당자 확인 후 처리됩니다.' } });
    expect((await deposits(CO)).find((d: any) => d.id === held)?.explanation_note).toBe('본인 가족 계좌예요');
    const NO = { error: 'REFUSED', message: '소명할 수 있는 요청이 아닙니다.' };
    expect(await door('POST', `/v1/deposit-request/${plain}/explanation`, { companyId: CO, note: 'a' })).toEqual({ status: 404, body: NO });
    expect(await door('POST', `/v1/deposit-request/${otherHeld}/explanation`, { companyId: CO, note: 'a' })).toEqual({ status: 404, body: NO });
    expect((await door('POST', '/v1/deposit-request/x/explanation', { companyId: CO, note: 'a' })).status).toBe(404);
    expect(await door('POST', `/v1/deposit-request/${held}/explanation`, { companyId: CO, note: ' ' })).toEqual({ status: 400, body: { error: 'REFUSED', message: '소명 내용을 입력해주세요.' } });
  });
});

describe('발신번호 문(H4)', () => {
  it('목록 = 고른 칸만(서류 이름 · 경로 · 검토자 0) · 관리자 아닌 계정 = 고객 문장 403', async () => {
    await insertMinimalRow(pool, 'sender_managers', { company_id: CO, manager_name: '김담당', manager_phone: '01000001204', status: 'approved', authorization_doc: { storedName: 's.pdf', filePath: '/uploads/sender-docs/s.pdf' } });
    await insertMinimalRow(pool, 'sender_registrations', { company_id: CO, requested_by: ADMIN, phone: '0212341203', number_type: 'company', status: 'pending', documents: JSON.stringify([{ storedName: 'x.pdf' }]) });
    const r = await door('GET', `/v1/sender/list?companyId=${CO}`);
    expect(r.status).toBe(200);
    expect(r.body.hasApprovedManager).toBe(true);
    expect(Object.keys(r.body.managers[0]).sort()).toEqual(['created_at', 'id', 'manager_name', 'manager_phone', 'reject_reason', 'status']);
    expect(r.body.registrations[0]).toMatchObject({ phone: '0212341203', number_type: 'company', status: 'pending' });
    expect(JSON.stringify(r.body)).not.toMatch(/storedName|filePath|sender-docs|reviewed_by|company_id|requested_by/);
    expect(await door('GET', `/v1/sender/list?companyId=${CO}&requesterLoginId=tf_member_1203`)).toEqual({ status: 403, body: { error: 'REFUSED', message: '한줄로AI 업체 관리자 계정만 할 수 있어요.' } });
  });
  it('서류 문 = 라우트 줄 그대로(관리자 → 시연 → 서류 받기 → 처리) · 한글 파일 이름 · 거절 문장 그대로', async () => {
    const pdf = () => new Blob([Buffer.from('%PDF-1.4 test')], { type: 'application/pdf' });
    const m = new FormData();
    m.append('managerName', '서류 담당');
    m.append('managerPhone', '01000001205');
    m.append('authorizationDoc', pdf(), '위임장.pdf');
    expect(await door('POST', `/v1/sender/managers?companyId=${CO}&requesterLoginId=`, m)).toEqual({ status: 200, body: { success: true } });
    const row = (await query(`SELECT authorization_doc FROM sender_managers WHERE company_id = $1 AND manager_name = '서류 담당'`, [CO])).rows[0];
    stored.push(row.authorization_doc.storedName);
    expect(row.authorization_doc.originalName).toBe('위임장.pdf');

    const noFile = new FormData();
    noFile.append('phone', '0212341206');
    expect(await door('POST', `/v1/sender/register?companyId=${CO}`, noFile)).toEqual({ status: 400, body: { error: 'REFUSED', message: '통신가입증명원 파일을 첨부해주세요.' } });
    const noPhone = new FormData();
    noPhone.append('documents', pdf(), '증명원.pdf');
    expect(await door('POST', `/v1/sender/register?companyId=${CO}`, noPhone)).toEqual({ status: 400, body: { error: 'REFUSED', message: '발신번호는 필수입니다.' } });
    // 관리자 아닌 계정 = 서류를 받기 전에 403
    const before = (await query(`SELECT count(*)::int AS n FROM sender_managers WHERE company_id = $1`, [CO])).rows[0].n;
    const m2 = new FormData();
    m2.append('managerName', '안 됨');
    m2.append('managerPhone', '01000001207');
    m2.append('authorizationDoc', pdf(), '위임장2.pdf');
    expect((await door('POST', `/v1/sender/managers?companyId=${CO}&requesterLoginId=tf_member_1203`, m2)).status).toBe(403);
    expect((await query(`SELECT count(*)::int AS n FROM sender_managers WHERE company_id = $1`, [CO])).rows[0].n).toBe(before);
    expect((await door('POST', '/v1/sender/register?companyId=x', noFile)).status).toBe(400);
    // 10MB 넘는 서류 = 두 서류 문 모두 라우트와 같은 400 · 용량 안내 문장 그대로(줄 0)
    const big = () => new Blob([Buffer.alloc(10 * 1024 * 1024 + 1)], { type: 'application/pdf' });
    const tooBig = { status: 400, body: { error: 'REFUSED', message: '파일 하나는 10MB 이하만 올릴 수 있어요.' } };
    const bm = new FormData();
    bm.append('managerName', '큰 서류');
    bm.append('managerPhone', '01000001209');
    bm.append('authorizationDoc', big(), '큰위임장.pdf');
    expect(await door('POST', `/v1/sender/managers?companyId=${CO}&requesterLoginId=`, bm)).toEqual(tooBig);
    const br = new FormData();
    br.append('phone', '0212341210');
    br.append('documents', big(), '큰증명원.pdf');
    expect(await door('POST', `/v1/sender/register?companyId=${CO}`, br)).toEqual(tooBig);
    expect((await query(`SELECT count(*)::int AS n FROM sender_managers WHERE company_id = $1 AND manager_name = '큰 서류'`, [CO])).rows[0].n).toBe(0);
  });
  it('본인인증 끝 = 라우트 코드 · 문장 그대로', async () => {
    expect(await door('POST', '/v1/sender/owner-verify/complete', { companyId: CO, verificationId: 'x', phone: '01000001208' })).toEqual({ status: 409, body: { error: 'IDENTITY_EXPIRED', message: '본인인증 시간이 지났어요. 처음부터 다시 해 주세요.' } });
    expect((await door('POST', '/v1/sender/owner-verify/other', { companyId: CO })).status).toBe(400);
  });
});
