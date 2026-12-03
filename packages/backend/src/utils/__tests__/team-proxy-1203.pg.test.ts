// replaces: none
/**
 * Team 대리 접속(묶음 4) — 실 PostgreSQL 판(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-5 B · §25-10 실 PG)
 * 실제 HTTP 로 다리 문(열기 · 연장 · 닫기 · 상태 · 명단) · 화면 쪽 대리 문(입장 · 상태 · 끝내기 · 소재 · 넘어온 명단)을 띄우고,
 * 기존 문 자리에는 authenticate 뒤 손 핸들러를 둬 문지기(proxyGate)의 판정 · 발송 잡기 · 판정을 본다.
 * 기대값 = 시험이 넣은 줄 · 설계서 표에서 손으로 셈(코드로 다시 계산하지 않음).
 * 번호 = 도달 불가 합성(0100000xxxx) · IP = 문서용 대역(198.51.100.0/24 국내로 등록 · 203.0.113.0/24 국외).
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';

const ctl = vi.hoisted(() => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'team-proxy-1203-jwt-secret-0123456789abcdef';
  process.env.TEAM_BRIDGE_KEY = 'team-proxy-1203-bridge-key-0123456789abcdef';
  return {
    failCreateSession: false,
    handler: null as null | ((req: any, res: any) => Promise<unknown>),
    calls: 0,
  };
});
vi.mock('../../config/database', async (orig) => ({ ...(await orig<any>()), mysqlQuery: vi.fn(async () => []) }));
vi.mock('../../config/defaults', async (orig) => {
  const real: any = await orig();
  // 값을 기억하는 흉내(올린 파일 주인 표시를 읽고 쓴다)
  const mem = new Map<string, string>();
  return { ...real, redis: {
    set: vi.fn(async (k: string, v: string) => { mem.set(k, String(v)); return 'OK'; }),
    get: vi.fn(async (k: string) => mem.get(k) ?? null),
    del: vi.fn(async (k: string) => (mem.delete(k) ? 1 : 0)),
  } };
});
vi.mock('../session-manager', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    createUserSession: vi.fn(async (p: any, db?: any) => {
      if (ctl.failCreateSession) { ctl.failCreateSession = false; throw new Error('세션 INSERT 실패(시험)'); }
      return real.createUserSession(p, db);
    }),
  };
});

import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID, randomBytes } from 'crypto';
import * as fs from 'fs';
import { Client } from 'pg';
import { existsSync, unlinkSync } from 'fs';
import * as XLSX from 'xlsx';
import { join } from 'path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import express from 'express';
import { pool, query } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { teamBridgeInternalRoutes } from '../../routes/team-bridge';
import { teamProxyAuthRoutes, teamProxyItemRoutes, teamHandoffRoutes } from '../../routes/team-proxy';
import { authenticate, generateToken } from '../../middlewares/auth';
import { setTeamBridge, setHanjulWeb, listTeamOnlyIds } from '../team-bridge';
import { checkCustomerPassword, TEAM_ONLY_LOGIN_MESSAGE } from '../customer-login';
import { createUserSession, newSessionId } from '../session-manager';
import { invalidateGeoCache } from '../geo-access';
import { BOOT_ID, ENTRY_FAIL_MESSAGE, finishSend, grantState, switchTeamBridge } from '../team-proxy';
import { UPLOAD_DIR, HANDOFF_DIR, uploadOwnedBy } from '../upload-parse';

const KEY = 'team-proxy-1203-bridge-key-0123456789abcdef';
const PW = 'Pw-proxy-1203!';
let HASH = '';
let server: Server;
let root = '';
const uploaded: string[] = [];
const STAFF_IP = '198.51.100.10';
const FOREIGN_IP = '203.0.113.5';
const TEXT = '봄 세일 안내\n오늘만 20%';
const SUBJECT = '봄 세일';
const COMMIT = '/api/campaigns/direct-send/commit';

type Co = { id: string; adminId: string; login: string };

async function door(method: 'GET' | 'POST', p: string, body?: unknown) {
  const r = await fetch(`${root}/internal/team-bridge${p}`, {
    method,
    headers: { 'x-team-bridge-key': KEY, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: (await r.json()) as any };
}
async function api(method: string, p: string, token: string | null, body?: unknown, ip = STAFF_IP, signal?: AbortSignal) {
  const r = await fetch(`${root}${p}`, {
    method,
    headers: {
      'X-Forwarded-For': ip, 'User-Agent': 'proxy-1203/1.0',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal,
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
}
async function company(team = true): Promise<Co> {
  const id = randomUUID();
  const adminId = randomUUID();
  const login = `px_${randomBytes(5).toString('hex')}`;
  await insertMinimalRow(pool, 'companies', { id, company_name: '대리 시험 상사', name: '대리 시험 상사', status: 'active', usage_type: 'web', billing_type: 'prepaid' });
  await insertMinimalRow(pool, 'users', {
    id: adminId, company_id: id, login_id: login, password_hash: HASH, user_type: 'admin', status: 'active', is_active: true,
    name: '고객 관리자', must_change_password: true, is_system: false,
  });
  if (team) expect(await setTeamBridge(id, true, null)).toBe(true);
  return { id, adminId, login };
}
const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
/** 그날 24:00 KST(다음 날 0시) — 손으로 셈 */
const kstMidnight = () => { const k = new Date(Date.now() + 9 * 3600_000); return Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + 1) - 9 * 3600_000; };
function openBody(c: Co, over: Record<string, any> = {}) {
  const { confirmed, ...rest } = over;
  return {
    grantId: randomUUID(), companyId: c.id, staffId: randomUUID(), staffName: '김직원', versionId: randomUUID(), channel: 'lms',
    confirmed: { text: TEXT, subject: SUBJECT, imageCount: 0, sendAt: null, recipients: 10, title: '봄 세일', ...(confirmed ?? {}) },
    expiresAt: inHours(2), staffIp: STAFF_IP, ...rest,
  };
}
async function open(c: Co, over: Record<string, any> = {}) {
  const r = await door('POST', '/v1/proxy/open', openBody(c, over));
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { grantId: string; code: string; expiresAt: string };
}
const enter = (code: string, ip = STAFF_IP) => api('POST', '/api/auth/team-proxy/enter', null, { code }, ip);
async function openAndEnter(c: Co, over: Record<string, any> = {}) {
  const g = await open(c, over);
  const e = await enter(g.code);
  expect(e.status, JSON.stringify(e.body)).toBe(200);
  return { ...g, token: e.body.token as string };
}
async function normalToken(c: Co): Promise<string> {
  const sessionId = newSessionId();
  await createUserSession({ sessionId, userId: c.adminId, token: 'x', appSource: 'web', req: { ip: '198.51.100.30', headers: { 'user-agent': 't' } } as any, expiresInMinutes: 60, companyId: c.id });
  return generateToken({ userId: c.adminId, companyId: c.id, userType: 'company_admin', loginId: c.login, sessionId });
}
const grantRow = async (id: string) => (await query(`SELECT * FROM team_proxy_grants WHERE id = $1`, [id])).rows[0];
const proxySessions = async (userId: string) =>
  (await query(`SELECT id, is_active, expires_at FROM user_sessions WHERE user_id = $1 AND app_source = 'team-proxy' ORDER BY created_at`, [userId])).rows;
const sendItems = async (grantId: string) => (await query(`SELECT ref_type, ref FROM team_proxy_items WHERE grant_id = $1 AND kind = 'send'`, [grantId])).rows;
async function waitFor(check: () => Promise<boolean>, ms = 5000) {
  const until = Date.now() + ms;
  while (Date.now() < until) { if (await check()) return; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error('기다림 초과');
}
const settled = (grantId: string) => waitFor(async () => (await grantRow(grantId)).send_state !== 'running');
/** 회사 잠금을 쥔 연결(풀 밖 트랜잭션) — 놓을 때 commit */
async function holdLock(companyId: string) {
  const c = await pool.connect();
  await c.query('BEGIN');
  await c.query(`SELECT pg_advisory_xact_lock(hashtext('team-proxy:' || $1::text))`, [companyId]);
  return c;
}
const lockWaiter = () => waitFor(async () => (await query(
  `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
)).rows[0].n > 0);

/** 발송 문 손 핸들러 — /commit 저장 규칙(campaignName trim · 200자)대로 캠페인 줄을 넣고 정해진 상태로 답한다 */
function sendHandler(o: { code: number; phase?: string | null; status?: string; gate?: Promise<void> }) {
  return async (req: any, res: any) => {
    if (!/direct-send/.test(req.originalUrl)) return res.json({ ok: true });
    ctl.calls++;
    if (o.gate) await o.gate;
    let id: string | null = null;
    if (o.phase !== undefined) {
      id = randomUUID();
      await insertMinimalRow(pool, 'campaigns', {
        id, company_id: req.user.companyId, created_by: req.user.userId,
        campaign_name: String(req.body.campaignName ?? '').trim().slice(0, 200), send_phase: o.phase, ...(o.status ? { status: o.status } : {}),
      });
    }
    res.status(o.code).json({ success: o.code < 300, campaignId: id, campaignName: req.body.campaignName });
  };
}
/** 직접발송 일꾼이 적재를 마치고 종결한 캠페인(적재 있음) — direct-send-worker 종결 = send_phase sent · status completed */
const DONE = { phase: 'sent', status: 'completed' } as const;
const commitBody = (over: Record<string, unknown> = {}) => ({ stagingId: 's-1203', msgType: 'LMS', message: TEXT, subject: SUBJECT, callback: '0212345678', ...over });

beforeAll(async () => {
  HASH = await bcrypt.hash(PW, 4);
  // vitest 는 xlsx.mjs(파일 읽기에 set_fs 필요)를 연다 · 운영(CommonJS xlsx.js)은 require('fs') 를 스스로 씀(sheet-read-upgrade-1026 주석)
  XLSX.set_fs(fs);
  await query(ledgerBlockSql('C166-DDL-1'));
  await query(ledgerBlockSql('C173-DDL-1'));
  await query(ledgerBlockSql('C172-DDL-1'));
  await query(ledgerBlockSql('C172-DDL-2')); // 다리 캠페인 목록(이메일 발송 기준 시각)을 읽는 시험
  await insertMinimalRow(pool, 'geo_allow_cidrs', { cidr: '198.51.100.0/24' });
  invalidateGeoCache();
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json({ limit: '1mb' }));
  app.use('/internal/team-bridge', teamBridgeInternalRoutes);
  app.use('/api/upload/team-handoff', teamHandoffRoutes);
  app.use('/api/auth/team-proxy', teamProxyAuthRoutes);
  app.use('/api/team-proxy', teamProxyItemRoutes);
  // 기존 문 자리 = authenticate 뒤 손 핸들러(문지기만 본다)
  const stub = express.Router();
  stub.use(authenticate);
  stub.use(async (req: any, res: any) => (ctl.handler ? ctl.handler(req, res) : res.json({ ok: true, path: req.originalUrl, body: req.body ?? null })));
  for (const p of ['/api/campaigns', '/api/sender-registration', '/api/customers']) app.use(p, stub);
  server = await new Promise<Server>((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000);
afterAll(async () => {
  for (const f of uploaded) for (const d of [UPLOAD_DIR, HANDOFF_DIR]) { const p = join(d, f); if (existsSync(p)) unlinkSync(p); }
  await new Promise<void>((done) => server.close(() => done()));
});
beforeEach(() => { ctl.handler = null; ctl.calls = 0; ctl.failCreateSession = false; });
const savedGeo = process.env.GEO_BLOCK_ENFORCE_FROM;
afterEach(() => { if (savedGeo === undefined) delete process.env.GEO_BLOCK_ENFORCE_FROM; else process.env.GEO_BLOCK_ENFORCE_FROM = savedGeo; });

describe('열기(B2)', () => {
  it('회사당 열린 허가 하나 — 동시 열기 둘 = 201 하나 · 409 PROXY_BUSY 하나', async () => {
    const c = await company();
    const [a, b] = await Promise.all([door('POST', '/v1/proxy/open', openBody(c)), door('POST', '/v1/proxy/open', openBody(c))]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect([a, b].find((x) => x.status === 409)!.body).toEqual({ error: 'PROXY_BUSY', message: '다른 분이 대신 작업 중이에요.' });
    expect((await query(`SELECT count(*)::int AS n FROM team_proxy_grants WHERE company_id = $1`, [c.id])).rows[0].n).toBe(1);
  });

  it('같은 판이 running · sent(닫힌 허가 포함) = 409 PROXY_VERSION_SENT · 다른 판 = 201', async () => {
    const c = await company();
    const versionId = randomUUID();
    const g = await open(c, { versionId });
    await query(`UPDATE team_proxy_grants SET send_state = 'running', send_claim_id = gen_random_uuid(), send_claim_boot = 'old', closed_at = now(), closed_reason = 'expired' WHERE id = $1`, [g.grantId]);
    expect(await door('POST', '/v1/proxy/open', openBody(c, { versionId }))).toEqual({ status: 409, body: { error: 'PROXY_VERSION_SENT', message: '이 시안은 이미 대신 보냈거나 보내는 중이에요.' } });
    await query(`UPDATE team_proxy_grants SET send_state = 'sent' WHERE id = $1`, [g.grantId]);
    expect((await door('POST', '/v1/proxy/open', openBody(c, { versionId }))).status).toBe(409);
    expect((await door('POST', '/v1/proxy/open', openBody(c))).status).toBe(201);
  });

  it('끝 시각 = least(요청 · 지금 + 2시간 · 그날 24:00 KST) · 지난 끝 = 400 · Team 꺼짐 403 · 관리자 없음 409', async () => {
    const c = await company();
    const before = Date.now();
    const g = await open(c, { expiresAt: inHours(5) });
    const want = Math.min(before + 2 * 3600_000, kstMidnight());
    expect(Math.abs(Date.parse(g.expiresAt) - want)).toBeLessThan(5000);
    expect(Date.parse(g.expiresAt)).toBeLessThanOrEqual(kstMidnight());
    expect(g.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await grantRow(g.grantId)).entry_code_hash).not.toBe(g.code);
    const c2 = await company();
    expect(await door('POST', '/v1/proxy/open', openBody(c2, { expiresAt: new Date(Date.now() - 60_000).toISOString() }))).toEqual({ status: 400, body: { error: 'BAD_INPUT', message: '끝 시각이 이미 지났어요.' } });
    const off = await company(false);
    expect((await door('POST', '/v1/proxy/open', openBody(off))).status).toBe(403);
    const none = await company();
    await query(`UPDATE users SET is_active = false WHERE company_id = $1`, [none.id]);
    expect((await door('POST', '/v1/proxy/open', openBody(none))).body.error).toBe('NO_ADMIN');
  });
});

describe('입장(B3)', () => {
  it('입장 = 로그인 답 꼴 + proxy · 비밀번호 바꾸기 요구 없음 · 대리 세션 하나 · 세션 끝 = 허가 끝 · 토큰 끝 ≤ 24:00 KST', async () => {
    const c = await company();
    const g = await open(c);
    const e = await enter(g.code);
    expect(e.status).toBe(200);
    expect(e.body.user).toMatchObject({ id: c.adminId, loginId: c.login, userType: 'company_admin', mustChangePassword: false, company: { id: c.id } });
    expect(e.body.proxy).toEqual({ grantId: g.grantId, expiresAt: g.expiresAt });
    const d = jwt.decode(e.body.token) as any;
    expect(d).toMatchObject({ userId: c.adminId, companyId: c.id, proxyGrantId: g.grantId });
    expect(d.exp * 1000).toBeLessThanOrEqual(kstMidnight());
    const s = await proxySessions(c.adminId);
    expect(s).toHaveLength(1);
    expect(s[0].is_active).toBe(true);
    expect(String(s[0].id)).toBe(d.sessionId);
    expect(Math.abs(new Date(s[0].expires_at).getTime() - Date.parse(g.expiresAt))).toBeLessThan(5);
    const row = await grantRow(g.grantId);
    expect(row.entry_used_at).not.toBeNull();
    expect(String(row.session_id)).toBe(d.sessionId);
    expect((await query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'team_proxy_enter' AND target_id::text = $1`, [g.grantId])).rows[0].n).toBe(1);
  });

  it('같은 코드 두 번 = 한 번만 · 동시 둘 = 세션 하나 · 진 요청 = 실패 문장', async () => {
    const c = await company();
    const g = await open(c);
    const [a, b] = await Promise.all([enter(g.code), enter(g.code)]);
    expect([a.status, b.status].sort()).toEqual([200, 401]);
    expect([a, b].find((x) => x.status === 401)!.body).toEqual({ success: false, code: 'PROXY_ENTRY_FAILED', error: ENTRY_FAIL_MESSAGE });
    expect(await enter(g.code)).toMatchObject({ status: 401 });
    expect((await proxySessions(c.adminId)).filter((s: any) => s.is_active)).toHaveLength(1);
  });

  it('꼴 밖 코드 · 다른 IP · 60초 지남 = 같은 실패 문장 · 코드 소비 0', async () => {
    const c = await company();
    expect((await enter('short')).body.error).toBe(ENTRY_FAIL_MESSAGE);
    const g = await open(c);
    expect((await enter(g.code, '198.51.100.11')).body).toEqual({ success: false, code: 'PROXY_ENTRY_FAILED', error: ENTRY_FAIL_MESSAGE });
    expect((await grantRow(g.grantId)).entry_used_at).toBeNull();
    await query(`UPDATE team_proxy_grants SET opened_at = now() - interval '61 seconds' WHERE id = $1`, [g.grantId]);
    expect((await enter(g.code)).status).toBe(401);
    expect((await grantRow(g.grantId)).entry_used_at).toBeNull();
    expect(await proxySessions(c.adminId)).toHaveLength(0);
  });

  it('닫힌 허가 A 의 늦은 입장 = 코드 소비 0 · 세션 쓰기 0 · 열린 허가 B 의 세션 그대로', async () => {
    const c = await company();
    const a = await open(c);
    expect(await door('POST', '/v1/proxy/close', { companyId: c.id, grantId: a.grantId })).toEqual({ status: 200, body: { closed: true } });
    const b = await openAndEnter(c);
    const before = await proxySessions(c.adminId);
    expect((await enter(a.code)).status).toBe(401);
    expect((await grantRow(a.grantId)).entry_used_at).toBeNull();
    expect(await proxySessions(c.adminId)).toEqual(before);
    expect((await api('GET', '/api/customers', b.token)).status).toBe(200);
  });

  it('세션 INSERT 실패 = 코드 소비 · 옛 대리 세션 끄기 모두 되돌림 · 같은 코드로 다시 입장 가능', async () => {
    const c = await company();
    const stale = newSessionId();
    await createUserSession({ sessionId: stale, userId: c.adminId, token: 'x', appSource: 'team-proxy', req: { ip: STAFF_IP, headers: {} } as any, expiresInMinutes: 30, companyId: c.id });
    const g = await open(c);
    ctl.failCreateSession = true;
    expect((await enter(g.code)).status).toBe(500);
    const row = await grantRow(g.grantId);
    expect([row.entry_used_at, row.session_id]).toEqual([null, null]);
    expect((await proxySessions(c.adminId)).map((s: any) => [String(s.id), s.is_active])).toEqual([[stale, true]]);
    const again = await enter(g.code);
    expect(again.status).toBe(200);
    const after = await proxySessions(c.adminId);
    expect(after.map((s: any) => s.is_active)).toEqual([false, true]);
  });

  it('잠금을 기다린 뒤 입장 = 세션 끝 = 허가 끝(대기만큼 짧아지지 않음)', async () => {
    const c = await company();
    const g = await open(c);
    const held = await holdLock(c.id);
    const p = enter(g.code);
    await lockWaiter();
    await new Promise((r) => setTimeout(r, 1200));
    await held.query('COMMIT');
    held.release();
    expect((await p).status).toBe(200);
    const s = await proxySessions(c.adminId);
    expect(Math.abs(new Date(s[0].expires_at).getTime() - Date.parse(g.expiresAt))).toBeLessThan(5);
  });

  it('국외 차단 = 403 · 코드 소비 0 · 정상 입장 뒤 같은 코드 국외 요청 = 403 · 허가 · 세션 그대로', async () => {
    process.env.GEO_BLOCK_ENFORCE_FROM = '2026-01-01';
    const c = await company();
    const f = await open(c, { staffIp: FOREIGN_IP });
    const blocked = await enter(f.code, FOREIGN_IP);
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('GEO_BLOCKED');
    expect((await grantRow(f.grantId)).entry_used_at).toBeNull();
    await door('POST', '/v1/proxy/close', { companyId: c.id, grantId: f.grantId });
    const g = await openAndEnter(c);
    expect((await enter(g.code, FOREIGN_IP)).status).toBe(403);
    expect((await grantRow(g.grantId)).closed_at).toBeNull();
    expect((await api('GET', '/api/customers', g.token)).status).toBe(200);
  });
});

describe('문지기(B4)', () => {
  it('대리 토큰 = 막힌 접두어 · 금지 쓰기 · 다른 글 발송 403 · 읽기 통과 / 일반 토큰 = 지금과 같은 답', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    expect(await api('GET', '/api/sender-registration', g.token)).toEqual({ status: 403, body: { success: false, code: 'PROXY_FORBIDDEN', error: '대신 작업 중에는 할 수 없는 일이에요(발신번호 등록)' } });
    expect((await api('POST', '/api/customers', g.token, {})).body).toMatchObject({ code: 'PROXY_FORBIDDEN', error: '대신 작업 중에는 할 수 없는 일이에요(고객 관리)' });
    expect((await api('GET', '/api/customers/export', g.token)).body.error).toBe('대신 작업 중에는 할 수 없는 일이에요(내려받기)');
    expect((await api('GET', '/api/customers', g.token)).status).toBe(200);
    expect(await api('POST', COMMIT, g.token, commitBody({ message: '다른 글' }))).toEqual({ status: 403, body: { success: false, code: 'PROXY_NOT_CONFIRMED', error: '컨펌된 시안과 글이 달라요' } });
    expect((await grantRow(g.grantId)).send_state).toBe('none');
    // 쓰기 요청 = 막혀도 감사 한 줄(방식 · 길 · 갈래 · 상태) · 읽기 = 0줄
    const audits = async () => (await query(`SELECT details FROM audit_logs WHERE action = 'team_proxy_request' AND target_id::text = $1`, [g.grantId]))
      .rows.map((r: any) => [r.details.method, r.details.path, r.details.kind, r.details.status]).sort();
    await waitFor(async () => (await audits()).length >= 2);
    expect(await audits()).toEqual([['POST', '/api/campaigns/direct-send/commit', 'send', 403], ['POST', '/api/customers', 'forbidden', 403]]);

    const t = await normalToken(c);
    for (const [m, p, b] of [['GET', '/api/sender-registration'], ['POST', '/api/customers', {}], ['GET', '/api/customers/export'], ['POST', COMMIT, commitBody({ message: '다른 글', campaignName: '내 이름' })]] as const) {
      const r = await api(m, p, t, b);
      expect(r.status, `${m} ${p}`).toBe(200);
      expect(r.body.ok).toBe(true);
      if (p === COMMIT) expect(r.body.body.campaignName).toBe('내 이름');
    }
  });

  it('허가 닫힘 · 만료 = 401 SESSION_ENDED · 세션 끝', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    await query(`UPDATE team_proxy_grants SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [g.grantId]);
    expect(await api('GET', '/api/customers', g.token)).toEqual({ status: 401, body: { error: '대신 작업이 끝났어요.', forceLogout: true, code: 'SESSION_ENDED', reason: 'expired' } });
    expect((await proxySessions(c.adminId))[0].is_active).toBe(false);
    const c2 = await company();
    const g2 = await openAndEnter(c2);
    expect((await door('POST', '/v1/proxy/close', { companyId: c2.id, grantId: g2.grantId })).body).toEqual({ closed: true });
    const r = await api('GET', '/api/customers', g2.token);
    expect([r.status, r.body.code]).toEqual([401, 'SESSION_ENDED']);
  });
});

describe('발송 잡기 · 판정(B4 ② · B5)', () => {
  it('2xx + 일꾼 종결(적재 있음) 캠페인 = sent · 허가 닫힘 · 세션 끝 · 넘긴 것 한 줄 · 캠페인 이름 = 표지', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    ctl.handler = sendHandler({ code: 202, ...DONE });
    const r = await api('POST', COMMIT, g.token, commitBody({ campaignName: '아무 이름' }));
    expect(r.status).toBe(202);
    expect(r.body.campaignName).toMatch(/^\[Team [0-9a-f]{8}\] 봄 세일$/);
    await settled(g.grantId);
    const row = await grantRow(g.grantId);
    expect([row.send_state, row.closed_reason]).toEqual(['sent', 'sent']);
    expect(await sendItems(g.grantId)).toEqual([{ ref_type: 'campaign', ref: r.body.campaignId }]);
    expect((await proxySessions(c.adminId))[0].is_active).toBe(false);
    const st = await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`);
    expect(st.body).toMatchObject({ sendState: 'sent', closedReason: 'sent', sendRefs: [{ refType: 'campaign', ref: r.body.campaignId }] });
  });

  it('큐 적재 전(queued · processing) = 잡기 쥠 · 상태 조회마다 다시 판정 · 적재 0 종결(sent + failed) = 풀림 · 적재 있음 종결 = sent', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    const state = async () => (await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`)).body;
    ctl.handler = sendHandler({ code: 202, phase: 'queued' });
    const r = await api('POST', COMMIT, g.token, commitBody());
    expect(r.status).toBe(202);
    await waitFor(async () => (await grantRow(g.grantId)).send_ended_at !== null);
    expect(await state()).toMatchObject({ sendState: 'running', closedAt: null });
    expect((await api('POST', COMMIT, g.token, commitBody())).status).toBe(409);   // 쥔 동안 다른 발송 = 막힘
    await query(`UPDATE campaigns SET send_phase = 'processing' WHERE id = $1`, [r.body.campaignId]);
    expect(await state()).toMatchObject({ sendState: 'running', closedAt: null });
    // 일꾼 재시작 복구가 적재 0 으로 종결(send_phase sent · status failed) = 보낸 것 아님 → 풀림 · 같은 판 다시 보냄
    await query(`UPDATE campaigns SET send_phase = 'sent', status = 'failed' WHERE id = $1`, [r.body.campaignId]);
    expect(await state()).toMatchObject({ sendState: 'none', closedAt: null, sendRefs: [] });
    ctl.handler = sendHandler({ code: 202, phase: 'queued' });
    const r2 = await api('POST', COMMIT, g.token, commitBody());
    expect(r2.status).toBe(202);
    await waitFor(async () => (await grantRow(g.grantId)).send_ended_at !== null);
    await query(`UPDATE campaigns SET send_phase = 'sent', status = 'completed' WHERE id = $1`, [r2.body.campaignId]);
    expect(await state()).toMatchObject({ sendState: 'sent', closedReason: 'sent', sendRefs: [{ refType: 'campaign', ref: r2.body.campaignId }] });
    expect((await proxySessions(c.adminId))[0].is_active).toBe(false);
  });

  it('402(캠페인 없음) · 400(활성화 실패 중화 = send_phase failed) = 잡기 풀림 · 다시 보냄 통과', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    ctl.handler = sendHandler({ code: 402 });
    expect((await api('POST', COMMIT, g.token, commitBody())).status).toBe(402);
    await settled(g.grantId);
    expect((await grantRow(g.grantId)).send_state).toBe('none');
    // direct-send-core 활성화 실패 = preparing 캠페인을 send_phase failed · status failed 로 중화하고 400
    ctl.handler = sendHandler({ code: 400, phase: 'failed', status: 'failed' });
    expect((await api('POST', COMMIT, g.token, commitBody())).status).toBe(400);
    await settled(g.grantId);
    const row = await grantRow(g.grantId);
    expect([row.send_state, row.send_claim_id, row.send_door, row.closed_at]).toEqual(['none', null, null, null]);
    ctl.handler = sendHandler({ code: 202, ...DONE });
    expect((await api('POST', COMMIT, g.token, commitBody())).status).toBe(202);
    await settled(g.grantId);
    expect((await grantRow(g.grantId)).send_state).toBe('sent');
    expect(ctl.calls).toBe(3);
  });

  it('종결 뒤 500(sent · completed) = sent · 한 번에 보내기 /direct-send = 403 금지 · 핸들러 0 · 잡기 없음', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    ctl.handler = sendHandler({ code: 500, ...DONE });
    expect((await api('POST', COMMIT, g.token, commitBody())).status).toBe(500);
    await settled(g.grantId);
    expect((await grantRow(g.grantId)).send_state).toBe('sent');
    const c2 = await company();
    const g2 = await openAndEnter(c2);
    ctl.calls = 0;
    ctl.handler = sendHandler({ code: 200, phase: null });
    expect(await api('POST', '/api/campaigns/direct-send', g2.token, { message: TEXT, subject: SUBJECT, recipients: [{ phone: '01000001203' }] }))
      .toEqual({ status: 403, body: { success: false, code: 'PROXY_FORBIDDEN', error: '대신 작업 중에는 할 수 없는 일이에요(캠페인)' } });
    expect(ctl.calls).toBe(0);
    expect((await grantRow(g2.grantId)).send_state).toBe('none');
  });

  it('같은 허가로 발송 둘 동시 = 하나만 핸들러 · 핸들러가 끝나기 전 다른 발송 = 409', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    let release!: () => void;
    ctl.handler = sendHandler({ code: 202, ...DONE, gate: new Promise<void>((r) => { release = r; }) });
    const a = api('POST', COMMIT, g.token, commitBody());
    const b = api('POST', COMMIT, g.token, commitBody());
    const first = await Promise.race([a, b]);
    expect(first).toEqual({ status: 409, body: { success: false, code: 'PROXY_SEND_BUSY', error: '이 대신 작업으로 이미 보냈거나 보내는 중이에요' } });
    expect((await api('POST', COMMIT, g.token, commitBody())).status).toBe(409);
    release();
    const both = await Promise.all([a, b]);
    expect(both.map((x) => x.status).sort()).toEqual([202, 409]);
    expect(ctl.calls).toBe(1);
    await settled(g.grantId);
    expect(await sendItems(g.grantId)).toHaveLength(1);
  });

  it('손님 연결 끊김 뒤 핸들러가 늦게 202 = sent', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    let release!: () => void;
    ctl.handler = sendHandler({ code: 202, ...DONE, gate: new Promise<void>((r) => { release = r; }) });
    const ac = new AbortController();
    const p = api('POST', COMMIT, g.token, commitBody(), STAFF_IP, ac.signal).catch((e) => e);
    await waitFor(async () => ctl.calls === 1);
    ac.abort();
    await p;
    release();
    await waitFor(async () => (await grantRow(g.grantId)).send_state === 'sent');
    expect(await sendItems(g.grantId)).toHaveLength(1);
  });

  it('옛 프로세스(BOOT_ID 다름) running = 상태 조회가 판정(있음 = sent · 없음 = 풀림) · 이 프로세스인데 도는 핸들러 없음(끝 표시 쓰기 실패) = 풀림', async () => {
    const c = await company();
    const g = await open(c);
    const claim = randomUUID();
    await query(`UPDATE team_proxy_grants SET send_state = 'running', send_claim_id = $2, send_claim_boot = 'old-boot', send_door = 'POST /api/campaigns/direct-send/commit' WHERE id = $1`, [g.grantId, claim]);
    const camp = randomUUID();
    await insertMinimalRow(pool, 'campaigns', { id: camp, company_id: c.id, created_by: c.adminId, campaign_name: `[Team ${claim.slice(0, 8)}] 봄 세일`, send_phase: 'sent', status: 'completed' });
    expect((await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`)).body).toMatchObject({ sendState: 'sent', closedReason: 'sent' });
    // 판정 뒤 늦게 온 핸들러 끝 = 아무것도 안 함(같은 캠페인 한 번)
    await finishSend(claim);
    expect(await sendItems(g.grantId)).toEqual([{ ref_type: 'campaign', ref: camp }]);

    const c2 = await company();
    const g2 = await open(c2);
    await query(`UPDATE team_proxy_grants SET send_state = 'running', send_claim_id = gen_random_uuid(), send_claim_boot = 'old-boot', send_door = 'POST /api/campaigns/direct-send/commit' WHERE id = $1`, [g2.grantId]);
    expect((await grantState(c2.id, g2.grantId))!.sendState).toBe('none');

    const c3 = await company();
    const g3 = await open(c3);
    await query(`UPDATE team_proxy_grants SET send_state = 'running', send_claim_id = gen_random_uuid(), send_claim_boot = $2, send_door = 'POST /api/campaigns/direct-send/commit' WHERE id = $1`, [g3.grantId, BOOT_ID]);
    expect((await grantState(c3.id, g3.grantId))!.sendState).toBe('none');
  });

  it('핸들러가 도는 동안(캠페인 만들기 전) = 상태 조회가 판정해도 running · 핸들러가 캠페인 없이 끝남(402) = 끝 표시 쓰기가 실패해도 다음 조회가 풀림', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    let release!: () => void;
    ctl.handler = sendHandler({ code: 402, gate: new Promise<void>((r) => { release = r; }) });
    const p = api('POST', COMMIT, g.token, commitBody());
    await waitFor(async () => ctl.calls === 1);
    expect((await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`)).body.sendState).toBe('running');
    // 끝 표시 · 판정 쓰기 실패 = 핸들러 끝 뒤 finishSend 가 아무것도 못 씀
    await query(`CREATE OR REPLACE FUNCTION t_proxy_end_fail_1203() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.id = '${g.grantId}'::uuid THEN RAISE EXCEPTION 'boom(시험)'; END IF; RETURN NEW; END $$`);
    await query(`DROP TRIGGER IF EXISTS t_proxy_end_fail_1203 ON team_proxy_grants`);
    await query(`CREATE TRIGGER t_proxy_end_fail_1203 BEFORE UPDATE ON team_proxy_grants FOR EACH ROW EXECUTE FUNCTION t_proxy_end_fail_1203()`);
    try {
      release();
      expect((await p).status).toBe(402);
      await new Promise((r) => setTimeout(r, 300));
      expect((await grantRow(g.grantId)).send_state).toBe('running');
    } finally {
      await query(`DROP TRIGGER IF EXISTS t_proxy_end_fail_1203 ON team_proxy_grants`);
    }
    expect((await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`)).body.sendState).toBe('none');
    expect(await sendItems(g.grantId)).toEqual([]);
  });

  it('판정 중 DB 오류 = running 그대로(상태 조회는 답함)', async () => {
    const c = await company();
    const g = await open(c);
    const claim = randomUUID();
    await query(`UPDATE team_proxy_grants SET send_state = 'running', send_claim_id = $2, send_claim_boot = 'old-boot', send_door = 'POST /api/campaigns/direct-send/commit' WHERE id = $1`, [g.grantId, claim]);
    await insertMinimalRow(pool, 'campaigns', { id: randomUUID(), company_id: c.id, created_by: c.adminId, campaign_name: `[Team ${claim.slice(0, 8)}] 봄`, send_phase: 'sent', status: 'completed' });
    await query(`CREATE TABLE IF NOT EXISTS t_proxy_fail_1203 (grant_id uuid)`);
    await query(`INSERT INTO t_proxy_fail_1203 VALUES ($1)`, [g.grantId]);
    await query(`CREATE OR REPLACE FUNCTION t_proxy_fail_1203() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF EXISTS (SELECT 1 FROM t_proxy_fail_1203 WHERE grant_id = NEW.grant_id) THEN RAISE EXCEPTION 'boom(시험)'; END IF; RETURN NEW; END $$`);
    await query(`DROP TRIGGER IF EXISTS t_proxy_fail_1203 ON team_proxy_items`);
    await query(`CREATE TRIGGER t_proxy_fail_1203 BEFORE INSERT ON team_proxy_items FOR EACH ROW EXECUTE FUNCTION t_proxy_fail_1203()`);
    try {
      const st = await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`);
      expect(st.status).toBe(200);
      expect(st.body.sendState).toBe('running');
      expect((await grantRow(g.grantId)).send_state).toBe('running');
    } finally {
      await query(`DROP TRIGGER IF EXISTS t_proxy_fail_1203 ON team_proxy_items`);
    }
  });

  it('고객 본인 세션이 같은 글을 같은 때 보냄 + 대리 402 = 대리 잡기 풀림(고객 캠페인 안 잡힘)', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    await insertMinimalRow(pool, 'campaigns', { id: randomUUID(), company_id: c.id, created_by: c.adminId, campaign_name: '봄 세일', send_phase: 'queued' });
    ctl.handler = sendHandler({ code: 402 });
    expect((await api('POST', COMMIT, g.token, commitBody())).status).toBe(402);
    await settled(g.grantId);
    expect((await grantRow(g.grantId)).send_state).toBe('none');
    expect(await sendItems(g.grantId)).toEqual([]);
  });

  it('판 제목 150번째가 공백 = 저장 규칙(trim) 뒤에도 표지로 잡혀 sent', async () => {
    const c = await company();
    const g = await openAndEnter(c, { confirmed: { title: `${'가'.repeat(149)} 나머지` } });
    ctl.handler = sendHandler({ code: 202, ...DONE });
    const r = await api('POST', COMMIT, g.token, commitBody());
    expect(r.body.campaignName.endsWith('가')).toBe(true);
    await settled(g.grantId);
    expect((await grantRow(g.grantId)).send_state).toBe('sent');
  });

  it('잠금을 기다린 잡기가 그 사이 만료 = 409 · 핸들러 0', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    ctl.handler = sendHandler({ code: 202, phase: 'queued' });
    const held = await holdLock(c.id);
    const p = api('POST', COMMIT, g.token, commitBody());
    await lockWaiter();
    await held.query(`UPDATE team_proxy_grants SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [g.grantId]);
    await held.query('COMMIT');
    held.release();
    expect((await p).status).toBe(409);
    expect(ctl.calls).toBe(0);
  });
});

describe('연장 · 닫기 · 넘긴 것(B7 · B8)', () => {
  it('연장 = 한 번 · 두 번째 409 · 만료 뒤 409 · 끝 = least(끝 + 2시간, 24:00 KST) · 세션 끝도 같이', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    const old = Date.parse(g.expiresAt);
    const ex = await door('POST', '/v1/proxy/extend', { companyId: c.id, grantId: g.grantId });
    expect(ex.status).toBe(200);
    expect(Date.parse(ex.body.expiresAt)).toBe(Math.min(old + 2 * 3600_000, kstMidnight()));
    expect(new Date((await proxySessions(c.adminId))[0].expires_at).toISOString()).toBe(ex.body.expiresAt);
    expect(await door('POST', '/v1/proxy/extend', { companyId: c.id, grantId: g.grantId })).toEqual({ status: 409, body: { error: 'PROXY_ENDED', message: '이미 끝난 대신 작업이에요' } });
    const c2 = await company();
    const g2 = await open(c2);
    await query(`UPDATE team_proxy_grants SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [g2.grantId]);
    expect((await door('POST', '/v1/proxy/extend', { companyId: c2.id, grantId: g2.grantId })).status).toBe(409);
  });

  it('닫기 = 멱등 · 다른 회사 404 · 화면 끝내기 = 닫힘 · 대리 토큰 아님 = 404', async () => {
    const c = await company();
    const other = await company();
    const g = await openAndEnter(c);
    expect((await door('POST', '/v1/proxy/close', { companyId: other.id, grantId: g.grantId })).status).toBe(404);
    expect((await api('GET', '/api/auth/team-proxy/state', g.token)).body).toMatchObject({ success: true, staffName: '김직원', closed: false, sendState: 'none' });
    expect((await api('GET', '/api/auth/team-proxy/state', await normalToken(c))).status).toBe(404);
    expect(await api('POST', '/api/auth/team-proxy/close', g.token, {})).toEqual({ status: 200, body: { success: true } });
    expect((await grantRow(g.grantId)).closed_reason).toBe('closed');
    expect(await door('POST', '/v1/proxy/close', { companyId: c.id, grantId: g.grantId })).toEqual({ status: 200, body: { closed: false } });
  });

  it('소재 올리기 = 이 회사 소재만 · 명단 넘기기 → 넘어온 명단(대리 토큰만) · 닫힌 허가 = 409', async () => {
    const c = await company();
    const other = await company();
    const g = await openAndEnter(c);
    const mine = randomUUID();
    const theirs = randomUUID();
    await insertMinimalRow(pool, 'cdp_assets', { id: mine, company_id: c.id, kind: 'image', url: '/uploads/assets/a.png', filename: 'a.png' });
    await insertMinimalRow(pool, 'cdp_assets', { id: theirs, company_id: other.id, kind: 'image', url: '/uploads/assets/b.png', filename: 'b.png' });
    const ok = await api('POST', '/api/team-proxy/items', g.token, { kind: 'asset', assetId: mine });
    expect(ok.status).toBe(201);
    expect((await api('POST', '/api/team-proxy/items', g.token, { kind: 'asset', assetId: theirs })).status).toBe(404);
    expect((await api('POST', '/api/team-proxy/items', await normalToken(c), { kind: 'asset', assetId: mine })).status).toBe(404);
    expect((await door('GET', `/v1/proxy/${g.grantId}/assets/${randomUUID()}?companyId=${c.id}`)).status).toBe(404);

    const upload = async (grantId: string, csv: string) => {
      const fd = new FormData();
      fd.append('file', new Blob([csv], { type: 'text/csv' }), 'list.csv');
      const r = await fetch(`${root}/internal/team-bridge/v1/proxy/dbfile?companyId=${c.id}&grantId=${grantId}`, { method: 'POST', headers: { 'x-team-bridge-key': KEY }, body: fd });
      return { status: r.status, body: (await r.json()) as any };
    };
    const up = await upload(g.grantId, '이름,전화\n홍길동,01000001203\n김철수,01000001204\n');
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body.totalRows).toBe(2);
    const kept = (await query(`SELECT ref FROM team_proxy_items WHERE id = $1`, [up.body.itemId])).rows[0].ref as string;
    uploaded.push(kept);
    expect(existsSync(join(HANDOFF_DIR, kept))).toBe(true);   // 보관 폴더(24시간 · 1시간 정리 밖)
    expect(existsSync(join(UPLOAD_DIR, kept))).toBe(false);

    // 넘어온 명단 = 부를 때마다 새 작업 사본 · 주인 = 이 회사 · 사본을 지워도(/save 끝) 다시 부르면 또 나옴
    const h = await api('GET', '/api/upload/team-handoff', g.token);
    expect(h.status).toBe(200);
    expect(h.body.items).toHaveLength(1);
    expect(h.body.items[0]).toMatchObject({ itemId: up.body.itemId, totalRows: 2 });
    const copy = h.body.items[0].fileId as string;
    uploaded.push(copy);
    expect(copy).not.toBe(kept);
    expect(await uploadOwnedBy(copy, c.id)).toBe(true);
    expect(await uploadOwnedBy(copy, other.id)).toBe(false);
    unlinkSync(join(UPLOAD_DIR, copy));
    const h2 = await api('GET', '/api/upload/team-handoff', g.token);
    expect(h2.body.items).toHaveLength(1);
    uploaded.push(h2.body.items[0].fileId);
    expect(h2.body.items[0].fileId).not.toBe(copy);
    expect(await api('GET', '/api/upload/team-handoff', await normalToken(c))).toEqual({ status: 200, body: { success: true, items: [] } });

    // 거절 = 올라온 파일을 남기지 않음(맨 위 · 보관 둘 다)
    const snap = () => [...fs.readdirSync(UPLOAD_DIR), ...fs.readdirSync(HANDOFF_DIR)].sort().join('|');
    const before = snap();
    await door('POST', '/v1/proxy/close', { companyId: c.id, grantId: g.grantId });
    expect((await upload(g.grantId, '이름,전화\n홍길동,01000001203\n')).status).toBe(409);
    expect(snap()).toBe(before);
    const g2 = await open(c);
    await door('POST', '/v1/proxy/close', { companyId: c.id, grantId: g2.grantId });
    expect((await upload(g2.grantId, '이름,전화\n홍길동,01000001203\n')).status).toBe(409);
    expect(snap()).toBe(before);
  });

  it('명단 넘기기 멱등 키 = 같은 키 두 번 = 같은 줄 · 같은 파일 이름(덮어씀) · 앞 파일이 없어져도 다시 넘기면 그 줄의 파일이 생김 · 상태가 키로 넘긴 명단을 답함 · 닫힌 뒤 같은 키 = 201 같은 줄 · 꼴 밖 키 = 400', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    const key = `${randomUUID()}:${randomUUID()}`;
    const upload = async (k: string | null, grantId = g.grantId) => {
      const fd = new FormData();
      fd.append('file', new Blob(['이름,전화\n홍길동,01000001203\n'], { type: 'text/csv' }), 'list.csv');
      const q = k === null ? '' : `&key=${encodeURIComponent(k)}`;
      const r = await fetch(`${root}/internal/team-bridge/v1/proxy/dbfile?companyId=${c.id}&grantId=${grantId}${q}`, { method: 'POST', headers: { 'x-team-bridge-key': KEY }, body: fd });
      return { status: r.status, body: (await r.json()) as any };
    };
    const snap = () => [...fs.readdirSync(UPLOAD_DIR), ...fs.readdirSync(HANDOFF_DIR)].sort().join('|');
    const first = await upload(key.toUpperCase());
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const keptRow = (await query(`SELECT ref, source_key FROM team_proxy_items WHERE id = $1`, [first.body.itemId])).rows[0];
    uploaded.push(keptRow.ref);
    expect(keptRow.source_key).toBe(key);
    const before = snap();
    const again = await upload(key);
    expect(again).toEqual({ status: 201, body: { itemId: first.body.itemId, totalRows: 1 } });
    expect(snap()).toBe(before);
    // 앞 시도가 결과를 모른 채 파일을 잃음(줄은 적힘) = 같은 키로 다시 넘기면 그 줄이 가리키는 이름에 다시 생김
    unlinkSync(join(HANDOFF_DIR, keptRow.ref));
    expect(await upload(key)).toEqual({ status: 201, body: { itemId: first.body.itemId, totalRows: 1 } });
    expect(existsSync(join(HANDOFF_DIR, keptRow.ref))).toBe(true);
    expect(snap()).toBe(before);
    expect((await query(`SELECT count(*)::int AS n FROM team_proxy_items WHERE grant_id = $1 AND kind = 'dbfile'`, [g.grantId])).rows[0].n).toBe(1);
    const noKey = await upload(null);
    expect(noKey.status).toBe(201);
    uploaded.push((await query(`SELECT ref FROM team_proxy_items WHERE id = $1`, [noKey.body.itemId])).rows[0].ref);
    const st = await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`);
    expect(st.body.dbfiles).toEqual([{ itemId: first.body.itemId, key, createdAt: expect.any(String) }]);
    // 닫힌 뒤 = 새 명단은 409 · 이미 받은 키를 다시 보냄(응답을 못 받은 재시도) = 앞 줄 그대로 201 · 파일 남김 0
    await door('POST', '/v1/proxy/close', { companyId: c.id, grantId: g.grantId });
    const closedSnap = snap();
    expect(await upload(key)).toEqual({ status: 201, body: { itemId: first.body.itemId, totalRows: 1 } });
    expect((await upload(`${randomUUID()}:${randomUUID()}`)).status).toBe(409);
    expect(snap()).toBe(closedSnap);
    expect((await upload('잘못된-키')).status).toBe(400);
    expect(snap()).toBe(closedSnap);
  });
});

describe('Team 연결 꺼짐 = 열린 허가 닫힘(잠금 안 판정)', () => {
  it('끈 뒤 = 상태는 닫은 결말을 답함(revoked · 소재 목록 비움) · 연장 · 소재 그림 · 명단 403 TEAM_BRIDGE_OFF · 대리 세션 끝', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    const st = await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`);
    expect(st.status).toBe(200);
    expect(Number.isFinite(Date.parse(st.body.asOf))).toBe(true);
    const mine = randomUUID();
    await insertMinimalRow(pool, 'cdp_assets', { id: mine, company_id: c.id, kind: 'image', url: '/uploads/assets/off.png', filename: 'off.png' });
    const item = (await api('POST', '/api/team-proxy/items', g.token, { kind: 'asset', assetId: mine })).body.itemId as string;
    expect(await setTeamBridge(c.id, false, null)).toBe(false);   // 스위치 SQL 만(허가는 그대로) = 문마다 잠금 안에서 닫는지 본다
    const OFF = { error: 'TEAM_BRIDGE_OFF', message: '이 업체는 Team 한줄로 연결이 꺼져 있어요.' };
    const off = await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`);
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ closedReason: 'revoked', sendState: 'none', assets: [] });
    const row = await grantRow(g.grantId);
    expect([row.closed_reason, row.closed_at === null]).toEqual(['revoked', false]);
    expect((await proxySessions(c.adminId))[0].is_active).toBe(false);
    expect(await door('POST', '/v1/proxy/extend', { companyId: c.id, grantId: g.grantId })).toEqual({ status: 403, body: OFF });
    expect(await door('GET', `/v1/proxy/${g.grantId}/assets/${item}?companyId=${c.id}`)).toEqual({ status: 403, body: OFF });
    const fd = new FormData();
    fd.append('file', new Blob(['이름,전화\n홍길동,01000001203\n'], { type: 'text/csv' }), 'list.csv');
    const dirs = () => [...fs.readdirSync(UPLOAD_DIR), ...(existsSync(HANDOFF_DIR) ? fs.readdirSync(HANDOFF_DIR) : [])].sort().join('|');
    const before = dirs();
    const up = await fetch(`${root}/internal/team-bridge/v1/proxy/dbfile?companyId=${c.id}&grantId=${g.grantId}`, { method: 'POST', headers: { 'x-team-bridge-key': KEY }, body: fd });
    expect([up.status, ((await up.json()) as any).error]).toEqual([403, 'TEAM_BRIDGE_OFF']);
    expect(dirs()).toBe(before);
  });

  it('끄기 전에 접수된 발송(큐 적재 전) = 끈 뒤에도 상태가 결말을 답함 → 일꾼 종결 뒤 sent · 발송 참조(Team 이 집행으로 잇는다)', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    ctl.handler = sendHandler({ code: 202, phase: 'queued' });
    const r = await api('POST', COMMIT, g.token, commitBody());
    expect(r.status).toBe(202);
    await waitFor(async () => (await grantRow(g.grantId)).send_ended_at !== null);
    expect(await switchTeamBridge(c.id, false, null)).toBe(false);
    const st = async () => (await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`)).body;
    expect(await st()).toMatchObject({ sendState: 'running', closedReason: 'revoked' });
    await query(`UPDATE campaigns SET send_phase = 'sent', status = 'completed' WHERE id = $1`, [r.body.campaignId]);
    const done = await st();
    expect(done).toMatchObject({ sendState: 'sent', closedReason: 'revoked', sendRefs: [{ refType: 'campaign', ref: r.body.campaignId }] });
    expect(done.sends.map((s: any) => s.id)).toEqual([r.body.campaignId]);
  });

  it('대신 작업 발송 = 다리 목록에 proxy true(발송 참조 기록 전부터) · 상태의 발송 참조도 true · 같은 꼴 이름의 손 발송 · 다른 사람 발송 = false(4R #2)', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    ctl.handler = sendHandler({ code: 202, phase: 'queued', status: 'sending' });
    const r = await api('POST', COMMIT, g.token, commitBody());
    expect(r.status).toBe(202);
    await waitFor(async () => (await grantRow(g.grantId)).send_ended_at !== null);
    const claim = String((await grantRow(g.grantId)).send_claim_id);
    const forged = randomUUID();
    await insertMinimalRow(pool, 'campaigns', { id: forged, company_id: c.id, created_by: c.adminId, campaign_name: '[Team 00000000] 봄', send_phase: 'sent', status: 'completed' });
    const since = encodeURIComponent(new Date(Date.now() - 86_400_000).toISOString());
    const marks = async () => Object.fromEntries(((await door('GET', `/v1/campaigns?companyId=${c.id}&since=${since}`)).body.items as any[])
      .filter((x) => x.type === 'campaign').map((x) => [x.id, x.proxy]));
    expect(await marks()).toEqual({ [r.body.campaignId]: true, [forged]: false });
    expect([(await grantRow(g.grantId)).send_state, (await sendItems(g.grantId)).length]).toEqual(['running', 0]);
    // 같은 표지 이름이라도 만든 사람이 허가의 관리자가 아니면 대신 작업 발송이 아니다
    const otherUser = randomUUID();
    await insertMinimalRow(pool, 'users', {
      id: otherUser, company_id: c.id, login_id: `px_${randomBytes(5).toString('hex')}`, password_hash: HASH, user_type: 'user', status: 'active', is_active: true,
      name: '다른 사용자', must_change_password: false, is_system: false,
    });
    const stranger = randomUUID();
    await insertMinimalRow(pool, 'campaigns', { id: stranger, company_id: c.id, created_by: otherUser, campaign_name: `[Team ${claim.slice(0, 8)}] 봄`, send_phase: 'sent', status: 'completed' });
    expect((await marks())[stranger]).toBe(false);
    // 같은 관리자가 뒤에 같은 이름을 다시 쓴 일반 발송 = 그 잡기의 첫 캠페인이 아니다 = false(한줄로AI 4R #2)
    const reuse = randomUUID();
    await insertMinimalRow(pool, 'campaigns', { id: reuse, company_id: c.id, created_by: c.adminId, campaign_name: `[Team ${claim.slice(0, 8)}] 봄 세일`, send_phase: 'sent', status: 'completed' });
    expect(await marks()).toMatchObject({ [r.body.campaignId]: true, [reuse]: false });
    await query(`UPDATE campaigns SET send_phase = 'sent', status = 'completed' WHERE id = $1`, [r.body.campaignId]);
    const st = (await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`)).body;
    expect(st.sends.map((s: any) => [s.id, s.proxy])).toEqual([[r.body.campaignId, true]]);
    expect((await marks())[r.body.campaignId]).toBe(true);
  });

  it('상태 조회의 캠페인 조회가 빈 답을 받은 뒤 · 판정 전에 발송이 202 로 끝나도 잡기를 풀지 않음 · 같은 허가 두 번째 발송 409 · 일꾼 종결 뒤 첫 캠페인으로 sent(한줄로AI 4R #1)', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    let release!: () => void;
    ctl.handler = sendHandler({ code: 202, phase: 'queued', status: 'sending', gate: new Promise<void>((r) => { release = r; }) });
    const first = api('POST', COMMIT, g.token, commitBody());
    await waitFor(async () => ctl.calls === 1);
    const realQuery = Client.prototype.query as any;
    let hooked = false;
    const spy = vi.spyOn(Client.prototype, 'query').mockImplementation(function (this: any, ...args: any[]) {
      const out = realQuery.apply(this, args);
      const text = typeof args[0] === 'string' ? args[0] : args[0]?.text;
      if (!hooked && typeof text === 'string' && text.includes('c.send_phase, c.status') && out && typeof out.then === 'function') {
        hooked = true;
        // 조회는 빈 답으로 끝났고 판정 전 — 이 사이에 핸들러가 캠페인을 만들고 202 를 쓴다
        return out.then(async (r: any) => { release(); await first; return r; });
      }
      return out;
    } as any);
    try {
      expect((await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`)).body.sendState).toBe('running');
    } finally {
      spy.mockRestore();
    }
    expect(hooked).toBe(true);
    const sent = await first;
    expect(sent.status).toBe(202);
    await waitFor(async () => (await grantRow(g.grantId)).send_ended_at !== null);
    expect((await grantRow(g.grantId)).send_state).toBe('running');
    ctl.handler = sendHandler({ code: 202, ...DONE });
    const again = await api('POST', COMMIT, g.token, commitBody());
    expect([again.status, again.body.code, ctl.calls]).toEqual([409, 'PROXY_SEND_BUSY', 1]);
    await query(`UPDATE campaigns SET send_phase = 'sent', status = 'completed' WHERE id = $1`, [sent.body.campaignId]);
    expect((await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`)).body.sendState).toBe('sent');
    expect(await sendItems(g.grantId)).toEqual([{ ref_type: 'campaign', ref: sent.body.campaignId }]);
  });

  it('잡기가 커밋된 직후(문지기가 다음 줄로 가기 전) 상태 조회 = 도는 중으로 봄 · 잡기를 풀지 않음(한줄로AI 4R #1)', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    ctl.handler = sendHandler({ code: 202, ...DONE });
    const realQuery = Client.prototype.query as any;
    let claimClient: unknown = null;
    let mid: any = null;
    const spy = vi.spyOn(Client.prototype, 'query').mockImplementation(function (this: any, ...args: any[]) {
      const out = realQuery.apply(this, args);
      const text = typeof args[0] === 'string' ? args[0] : args[0]?.text;
      if (typeof text === 'string' && text.includes("SET send_state = 'running'")) claimClient = this;
      if (mid === null && this === claimClient && text === 'COMMIT' && out && typeof out.then === 'function') {
        mid = 'waiting';
        return out.then(async (r: any) => { mid = (await door('GET', `/v1/proxy/${g.grantId}/state?companyId=${c.id}`)).body; return r; });
      }
      return out;
    } as any);
    let r: any;
    try {
      r = await api('POST', COMMIT, g.token, commitBody());
    } finally {
      spy.mockRestore();
    }
    expect(mid.sendState).toBe('running');
    expect(r.status).toBe(202);
    await waitFor(async () => (await grantRow(g.grantId)).send_state === 'sent');
    expect(await sendItems(g.grantId)).toEqual([{ ref_type: 'campaign', ref: r.body.campaignId }]);
  });

  it('스위치 끄기(switchTeamBridge · 주소에 대문자로 와도) = 같은 잠금 안에서 열린 허가 revoked · 세션 끝 · 다시 켜도 그대로 닫힘 · 대리 토큰 401', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    expect(await switchTeamBridge(c.id.toUpperCase(), false, null)).toBe(false);
    const row = await grantRow(g.grantId);
    expect([row.closed_reason, row.closed_at === null]).toEqual(['revoked', false]);
    expect((await proxySessions(c.adminId))[0].is_active).toBe(false);
    expect(await switchTeamBridge(c.id, true, null)).toBe(true);
    expect((await grantRow(g.grantId)).closed_reason).toBe('revoked');
    const r = await api('GET', '/api/customers', g.token);
    expect([r.status, r.body.code]).toEqual([401, 'SESSION_ENDED']);
    expect(await switchTeamBridge(randomUUID(), true, null)).toBeNull();
  });

  it('스위치 끄기가 열기 뒤 잠금을 기다림 = 열기가 끝난 뒤 그 허가까지 닫음(열린 허가 0)', async () => {
    const c = await company();
    const held = await holdLock(c.id);
    const opening = door('POST', '/v1/proxy/open', openBody(c));
    await lockWaiter();
    const switching = switchTeamBridge(c.id, false, null);
    await waitFor(async () => (await query(
      `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
    )).rows[0].n >= 2);
    await held.query('COMMIT');
    held.release();
    const o = await opening;
    expect(await switching).toBe(false);
    expect([201, 403]).toContain(o.status);
    expect((await query(`SELECT count(*)::int AS n FROM team_proxy_grants WHERE company_id = $1 AND closed_at IS NULL`, [c.id])).rows[0].n).toBe(0);
  });

  it('끈 뒤 첫 화면 요청(문지기) = 허가 revoked · 401 SESSION_ENDED · 발송 잡기 0', async () => {
    const c = await company();
    const g = await openAndEnter(c);
    ctl.handler = sendHandler({ code: 202, phase: 'queued' });
    expect(await setTeamBridge(c.id, false, null)).toBe(false);
    const r = await api('POST', COMMIT, g.token, commitBody());
    expect([r.status, r.body.code]).toEqual([401, 'SESSION_ENDED']);
    expect(ctl.calls).toBe(0);
    const row = await grantRow(g.grantId);
    expect([row.closed_reason, row.send_state]).toEqual(['revoked', 'none']);
  });

  it('열기 · 끄기가 겹침 = 끄기가 잠금을 먼저 쥐면 열기 403 · 허가 0', async () => {
    const c = await company();
    const held = await holdLock(c.id);
    const p = door('POST', '/v1/proxy/open', openBody(c));
    await lockWaiter();
    await held.query(`UPDATE team_bridge_companies SET enabled = false WHERE company_id = $1`, [c.id]);
    await held.query('COMMIT');
    held.release();
    expect((await p).status).toBe(403);
    expect((await query(`SELECT count(*)::int AS n FROM team_proxy_grants WHERE company_id = $1`, [c.id])).rows[0].n).toBe(0);
  });
});

describe('hanjul.ai 로그인 칸(B10)', () => {
  it('hanjul_web false = 403 TEAM_ONLY · true = 지금 그대로 · Team 문(door) = 통과 · 다리 줄 없는 회사 = null', async () => {
    const c = await company();
    const origin = { ip: '198.51.100.20', userAgent: 'proxy-1203' };
    expect(await checkCustomerPassword({ loginId: c.login, password: PW, origin })).toMatchObject({ status: 'passed' });
    expect(await setHanjulWeb(c.id, false, null)).toBe(false);
    expect(await listTeamOnlyIds()).toContain(c.id);
    expect(await checkCustomerPassword({ loginId: c.login, password: PW, origin })).toEqual({ status: 'refused', http: 403, body: { error: TEAM_ONLY_LOGIN_MESSAGE, code: 'TEAM_ONLY' } });
    const door = { site: 'team', auditTag: { via: 'team' }, gate: async () => true, countFailure: 'none' } as any;
    expect(await checkCustomerPassword({ loginId: c.login, password: PW, origin, door })).toMatchObject({ status: 'passed' });
    expect(await setHanjulWeb(c.id, true, null)).toBe(true);
    expect(await checkCustomerPassword({ loginId: c.login, password: PW, origin })).toMatchObject({ status: 'passed' });
    // Team 을 끄면 로그인 칸도 기본(true)으로 — 다시 켰을 때 옛 「Team 에서만」이 되살아나 막히지 않는다
    expect(await setHanjulWeb(c.id, false, null)).toBe(false);
    expect(await setTeamBridge(c.id, false, null)).toBe(false);
    expect(await setTeamBridge(c.id, true, null)).toBe(true);
    expect(await listTeamOnlyIds()).not.toContain(c.id);
    expect(await checkCustomerPassword({ loginId: c.login, password: PW, origin })).toMatchObject({ status: 'passed' });
    const plain = await company(false);
    expect(await setHanjulWeb(plain.id, false, null)).toBeNull();
    expect(await checkCustomerPassword({ loginId: plain.login, password: PW, origin })).toMatchObject({ status: 'passed' });
  });
});
