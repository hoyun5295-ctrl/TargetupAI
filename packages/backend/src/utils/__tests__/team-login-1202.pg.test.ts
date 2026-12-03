// replaces: none
/**
 * Team 다리 로그인(한줄로AI 계정으로 Team 고객사 로그인) — 실 PostgreSQL 판(★ 2026-12-02 · 설계서 team-hanjullo docs/design.md §24-7 targetup)
 * 실제 HTTP 로 다리 문 넷(/internal/team-bridge/v1/auth/*)과 hanjul.ai 로그인 문(/api/auth/*)을 함께 띄워 답 · 감사 줄 · 차단 줄 · 챌린지 줄 · 문자 적재 · 세션 줄을 본다.
 * 기대값 = 설계서 24-1 ~ 24-3 의 답 꼴 · 문장(손으로 옮겨 적음) · 한줄로AI 라우트가 내는 문장 그대로.
 * 번호 = 도달 불가 합성(0100000xxxx) · 문자 = MySQL 적재 손(기록만) · IP = 문서용 대역(198.51.100.0/24 국내로 등록 · 203.0.113.0/24 국외).
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';

const ctl = vi.hoisted(() => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'team-login-1202-jwt-secret-0123456789abcdef';
  process.env.SYSTEM_SMS_CALLBACK = process.env.SYSTEM_SMS_CALLBACK || '18008125';
  process.env.TEAM_BRIDGE_KEY = 'team-login-1202-bridge-key-0123456789abcdef';
  // hold = 문자 적재를 붙잡아 요청 하나를 처리 중에 세워 둠 · held = 붙잡힌 순간 알림(구현 3R 시험)
  return { sms: [] as Array<{ sql: string; params: any[] }>, hold: null as Promise<void> | null, held: null as (() => void) | null };
});
vi.mock('../../config/database', async (orig) => ({
  ...(await orig<any>()),
  mysqlQuery: vi.fn(async (sql: string, params: any[] = []) => {
    ctl.sms.push({ sql, params });
    ctl.held?.();
    if (ctl.hold) await ctl.hold;
    return [];
  }),
}));

import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID, randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import { pool, query } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import authRoutes from '../../routes/auth';
import { teamBridgeInternalRoutes } from '../../routes/team-bridge';
import { invalidateGeoCache } from '../geo-access';
import { setTeamBridge } from '../team-bridge';

const PW = 'Pw-team-1202!';
const KEY = 'team-login-1202-bridge-key-0123456789abcdef';
let HASH = '';
let server: Server;
let root = '';
let phoneSeq = 0;

const ENV_KEYS = ['MFA_ENFORCE_FROM', 'MFA_PILOT_LOGIN_IDS', 'GEO_BLOCK_ENFORCE_FROM', 'IDENTITY_VERIFY_ENFORCE_FROM', 'IDENTITY_VERIFY_PILOT_LOGIN_IDS', 'IDENTITY_VERIFY_PROVIDER', 'NODE_ENV'];
const savedEnv: Record<string, string | undefined> = {};

const ip = (n: number) => `198.51.100.${n}`;
const FOREIGN = (n: number) => `203.0.113.${n}`;
const BASE_FAIL = '아이디 또는 비밀번호가 일치하지 않습니다.';
const FAILED = { state: 'refused', status: 401, code: 'LOGIN_FAILED', message: BASE_FAIL };
const TICKET_DEAD_BODY = { error: '인증 시간이 만료되었습니다. 다시 로그인해주세요.', code: 'MFA_TICKET_INVALID' };
const TICKET_DEAD = { state: 'refused', status: 401, code: 'MFA_TICKET_INVALID', message: '인증 시간이 만료되었습니다. 다시 로그인해주세요.' };

async function company(over: Record<string, unknown> = {}, team = true): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'companies', { id, company_name: '다리 시험 상사', name: '다리 시험 상사', status: 'active', usage_type: 'web', ...over });
  if (team) expect(await setTeamBridge(id, true, null)).toBe(true);
  return id;
}
async function user(companyId: string, over: Record<string, unknown> = {}): Promise<{ id: string; login: string }> {
  const id = randomUUID();
  const login = `tl_${randomBytes(5).toString('hex')}`;
  await insertMinimalRow(pool, 'users', {
    id, company_id: companyId, login_id: login, password_hash: HASH, user_type: 'admin', status: 'active', is_active: true,
    name: '다리 담당', must_change_password: false, is_system: false, ...over,
  });
  return { id, login };
}
const newPhone = () => `0100001${String(++phoneSeq).padStart(4, '0')}`;

/** 다리 문 — 같은 서버(루프백)에서 키를 들고 부른다 */
async function bridge(path: string, body: Record<string, unknown>, opts: { key?: string; forwardedFor?: string } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'x-team-bridge-key': opts.key ?? KEY };
  if (opts.forwardedFor) headers['X-Forwarded-For'] = opts.forwardedFor;
  const r = await fetch(`${root}/internal/team-bridge${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
}
/** hanjul.ai 로그인 문 — 사람의 접속 IP 로 */
async function hanjul(path: string, body: Record<string, unknown>, from: string) {
  const r = await fetch(`${root}/api/auth${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': from, 'User-Agent': 'team-agent/1.0' },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
}
const tv = (loginId: string, password: string, clientIp: string) =>
  bridge('/v1/auth/verify', { loginId, password, clientIp, userAgent: 'team-agent/1.0' });
const tm = (mfaTicket: string, code: string, clientIp: string) =>
  bridge('/v1/auth/mfa', { mfaTicket, code, clientIp, userAgent: 'team-agent/1.0' });
const tr = (mfaTicket: string, clientIp: string) =>
  bridge('/v1/auth/mfa/resend', { mfaTicket, clientIp, userAgent: 'team-agent/1.0' });

async function audits(loginId: string) {
  const r = await query(
    `SELECT action, details, host(ip_address) AS ip, user_agent FROM audit_logs WHERE details->>'loginId' = $1 ORDER BY created_at, action`,
    [loginId],
  );
  return r.rows.map((x: any) => ({ action: x.action, details: x.details, ip: x.ip, ua: x.user_agent }));
}
const smsTo = (phone: string) => ctl.sms.filter((s) => String(s.params[0]) === phone);
const codeOf = (phone: string) => {
  const m = /인증번호 (\d{6})/.exec(String(smsTo(phone).at(-1)?.params[2] ?? ''));
  if (!m) throw new Error(`${phone} 로 간 인증번호 없음`);
  return m[1];
};
const challenges = async (userId: string) =>
  (await query(`SELECT id, consumed_at, attempts FROM mfa_challenges WHERE user_id = $1 ORDER BY created_at`, [userId])).rows;
const sessions = async (userId: string) =>
  Number((await query(`SELECT count(*)::int AS n FROM user_sessions WHERE user_id = $1`, [userId])).rows[0].n);
const blocksOf = async (loginId: string) =>
  Number((await query(`SELECT count(*)::int AS n FROM login_blocks WHERE login_id = $1`, [loginId])).rows[0].n);

beforeAll(async () => {
  HASH = await bcrypt.hash(PW, 4);
  await query(ledgerBlockSql('C166-DDL-1'));
  await query(ledgerBlockSql('C173-DDL-1')); // 묶음 4 다리 칸(hanjul_web) · 다리 스위치 CT 가 읽고 쓴다
  await insertMinimalRow(pool, 'geo_allow_cidrs', { cidr: '198.51.100.0/24' });
  invalidateGeoCache();
  const app = express();
  app.set('trust proxy', 'loopback');   // 운영 app.ts 와 같은 설정
  app.use(express.json({ limit: '30mb' }));
  app.use('/api/auth', authRoutes);
  app.use('/internal/team-bridge', teamBridgeInternalRoutes);
  server = await new Promise<Server>((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000);
afterAll(() => new Promise<void>((done) => server.close(() => done())));
beforeEach(() => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.MFA_ENFORCE_FROM = '2026-01-01';
  delete process.env.MFA_PILOT_LOGIN_IDS;
  delete process.env.GEO_BLOCK_ENFORCE_FROM;
  delete process.env.IDENTITY_VERIFY_ENFORCE_FROM;
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

describe('다리 로그인 문 — 문지기 · 꼴', () => {
  it('루프백 아님 = 403 · 키 틀림 = 401 · 접속 IP 꼴 밖 = 400(문 셋) · linked = 접속 IP 없이 200 · 501개 = 400', async () => {
    const body = { loginId: 'tl_x', password: PW, clientIp: ip(1) };
    expect((await bridge('/v1/auth/verify', body, { forwardedFor: ip(1) })).status).toBe(403);
    expect((await bridge('/v1/auth/verify', body, { key: 'wrong-key-0123456789abcdef-0123456789' })).status).toBe(401);
    for (const [path, b] of [
      ['/v1/auth/verify', { loginId: 'tl_x', password: PW }],
      ['/v1/auth/mfa', { mfaTicket: 'x', code: '123456', clientIp: 'not-an-ip' }],
      ['/v1/auth/mfa/resend', { mfaTicket: 'x', clientIp: '' }],
    ] as const) {
      expect((await bridge(path, b)).status, path).toBe(400);
    }
    const unknown = randomUUID();
    expect(await bridge('/v1/auth/linked', { userIds: [unknown] })).toEqual({ status: 200, body: { users: [{ userId: unknown, alive: false, companyId: null }] } });
    expect((await bridge('/v1/auth/linked', { userIds: Array.from({ length: 501 }, () => randomUUID()) })).status).toBe(400);
    expect((await bridge('/v1/auth/linked', { userIds: [] })).status).toBe(400);
    expect((await bridge('/v1/auth/linked', { userIds: ['not-uuid'] })).status).toBe(400);
  });

  it('만들기 문 요청자 꼴 둘 다 = 400', async () => {
    const co = await company();
    const r = await bridge('/v1/produce/quote', { companyId: co, kind: 'dm', requesterLoginId: 'tl_a', requesterUserId: randomUUID() });
    expect(r.status).toBe(400);
  });
});

describe('다리 비밀번호 문', () => {
  it('통과(인증번호 없음) = ok · 한줄로AI 세션 0 · 로그인 시각 그대로 · team_login_verified 한 줄 · login_success 0 · 비밀 원문 0', async () => {
    const co = await company();
    const u = await user(co, { user_type: 'user', name: '김다리' });
    const r = await tv(u.login, PW, ip(2));
    expect(r).toEqual({ status: 200, body: { state: 'ok', user: { id: u.id, loginId: u.login, name: '김다리', userType: 'user', companyId: co } } });
    expect(JSON.stringify(r.body)).not.toContain(HASH);
    expect(await sessions(u.id)).toBe(0);
    expect((await query(`SELECT last_login_at FROM users WHERE id = $1`, [u.id])).rows[0].last_login_at).toBeNull();
    expect(await audits(u.login)).toEqual([
      { action: 'team_login_verified', details: { loginId: u.login, companyName: '다리 시험 상사', via: 'team' }, ip: ip(2), ua: 'team-agent/1.0' },
    ]);
  });

  it('꺼진 회사 = 없는 계정과 같은 답(login_fail team_bridge_off via team) · 비밀번호 틀림도 같은 답', async () => {
    const off = await company({}, false);
    const u = await user(off);
    const none = `tl_none_${randomBytes(3).toString('hex')}`;
    const a = await tv(u.login, PW, ip(3));
    const b = await tv(none, PW, ip(3));
    const on = await company();
    const v = await user(on);
    const c = await tv(v.login, 'wrong-pw', ip(3));
    expect([a, b, c]).toEqual([{ status: 200, body: FAILED }, { status: 200, body: FAILED }, { status: 200, body: FAILED }]);
    expect((await audits(u.login)).map((x) => [x.action, x.details.reason, x.details.via])).toEqual([['login_fail', 'team_bridge_off', 'team']]);
    expect((await audits(none)).map((x) => [x.action, x.details.reason, x.details.via])).toEqual([['login_fail', 'user_not_found', 'team']]);
    expect((await audits(v.login)).map((x) => [x.action, x.details.reason, x.details.via])).toEqual([['login_fail', 'invalid_password', 'team']]);
  });

  it('다리 문 실패 다섯 = 경고 · 막힘 없음 · 한줄로AI login_blocks 0 · 그 뒤 hanjul.ai 첫 실패 = 셈 1(기본 문장)', async () => {
    const co = await company();
    const u = await user(co);
    for (let i = 0; i < 5; i++) expect((await tv(u.login, 'wrong-pw', ip(4))).body).toEqual(FAILED);
    expect(await blocksOf(u.login)).toBe(0);
    expect(await hanjul('/login', { loginId: u.login, password: 'wrong-pw' }, ip(4))).toEqual({ status: 401, body: { error: BASE_FAIL } });
    expect(await hanjul('/login', { loginId: u.login, password: 'wrong-pw' }, ip(4))).toEqual({ status: 401, body: { error: BASE_FAIL } });
    expect((await hanjul('/login', { loginId: u.login, password: 'wrong-pw' }, ip(4))).body.error).toBe(`${BASE_FAIL} 2회 더 실패하면 30분간 접속이 제한됩니다.`);
    // hanjul.ai 셈이 셋 쌓인 뒤에도 다리 문 답은 기본 문장 그대로(한줄로AI 셈 경고 · 막힘 문장을 다리 답에 싣지 않는다)
    expect((await tv(u.login, 'wrong-pw', ip(4))).body).toEqual(FAILED);
    expect(await blocksOf(u.login)).toBe(0);
  });

  it('시스템 계정 · 해지 회사 · 휴면 = 한줄로AI 문장 그대로 거절(LOGIN_REFUSED · 감사 via team)', async () => {
    const co = await company();
    const sys = await user(co, { is_system: true });
    expect((await tv(sys.login, PW, ip(5))).body).toEqual({ state: 'refused', status: 403, code: 'LOGIN_REFUSED', message: '시스템 계정은 로그인할 수 없습니다.' });
    const dor = await user(co, { status: 'dormant' });
    expect((await tv(dor.login, PW, ip(5))).body).toEqual({ state: 'refused', status: 403, code: 'LOGIN_REFUSED', message: '휴면 계정입니다. 관리자에게 문의해주세요.' });
    expect((await audits(dor.login))[0].details).toEqual({ loginId: dor.login, reason: 'account_dormant', status: 'dormant', companyName: '다리 시험 상사', via: 'team' });
    const term = await company();
    const t = await user(term);
    await query(`UPDATE companies SET status = 'suspended' WHERE id = $1`, [term]);
    const r = await tv(t.login, PW, ip(5));
    expect(r.body).toMatchObject({ state: 'refused', status: 403, code: 'LOGIN_REFUSED' });
    expect(typeof r.body.message).toBe('string');
  });

  it('본인인증 요구 = IDENTITY_REQUIRED · 첫 비밀번호 바꾸기 = PASSWORD_CHANGE_REQUIRED · 둘 다 통과 기록 0', async () => {
    const co = await company();
    const a = await user(co);
    process.env.IDENTITY_VERIFY_ENFORCE_FROM = '2026-01-01';
    process.env.IDENTITY_VERIFY_PILOT_LOGIN_IDS = a.login;
    process.env.IDENTITY_VERIFY_PROVIDER = 'stub';
    process.env.NODE_ENV = 'test';
    expect((await tv(a.login, PW, ip(6))).body).toEqual({ state: 'refused', status: 403, code: 'IDENTITY_REQUIRED', message: '한줄로AI(hanjul.ai)에서 한 번 로그인해 본인인증을 마쳐 주세요.' });
    const b = await user(co, { must_change_password: true });
    expect((await tv(b.login, PW, ip(6))).body).toEqual({ state: 'refused', status: 403, code: 'PASSWORD_CHANGE_REQUIRED', message: '한줄로AI(hanjul.ai)에서 비밀번호를 먼저 바꿔 주세요.' });
    expect((await audits(a.login)).map((x) => x.action)).toEqual([]);
    expect((await audits(b.login)).map((x) => [x.action, x.details.via])).toEqual([['login_password_change_required', 'team']]);
  });

  it('IP 제한 = 같은 접속 IP 실패 열한째 = LOGIN_RATE_LIMITED(한줄로AI 와 같은 수치)', async () => {
    const co = await company();
    const u = await user(co);
    for (let i = 0; i < 10; i++) expect((await tv(u.login, 'wrong-pw', ip(7))).body.code).toBe('LOGIN_FAILED');
    expect((await tv(u.login, PW, ip(7))).body).toEqual({ state: 'refused', status: 429, code: 'LOGIN_RATE_LIMITED', message: '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해주세요.' });
    expect((await tv(u.login, PW, ip(8))).body.state).toBe('ok');
  });

  it('맞는 비밀번호로 인증번호 단계에 들어선 답(mfa)은 IP 실패로 세지 않는다 — 한 IP 열한 명 = 열한째도 mfa(구현 1R #3)', async () => {
    const co = await company();
    const answers = [];
    for (let i = 0; i < 11; i++) {
      const u = await user(co, { mfa_phone: newPhone() });
      answers.push((await tv(u.login, PW, ip(9))).body.state);
    }
    expect(answers).toEqual(Array(11).fill('mfa'));
  });

  it('실패 아홉 뒤 같은 IP 맞는 비밀번호 둘이 겹쳐도 둘 다 mfa(처리 중 요청이 한도를 쓰지 않음 · 구현 2R)', async () => {
    const co = await company();
    const bad = await user(co);
    for (let i = 0; i < 9; i++) expect((await tv(bad.login, 'wrong-pw', ip(15))).body.code).toBe('LOGIN_FAILED');
    const a = await user(co, { mfa_phone: newPhone() });
    const b = await user(co, { mfa_phone: newPhone() });
    const both = await Promise.all([tv(a.login, PW, ip(15)), tv(b.login, PW, ip(15))]);
    expect(both.map((r) => r.body.state)).toEqual(['mfa', 'mfa']);
  });

  it('실패 아홉 뒤 같은 IP 틀린 비밀번호 셋이 한꺼번에 와도 한도 안 = 실패 하나 · 나머지 LOGIN_RATE_LIMITED(구현 2R)', async () => {
    const co = await company();
    const u = await user(co);
    for (let i = 0; i < 9; i++) expect((await tv(u.login, 'wrong-pw', ip(16))).body.code).toBe('LOGIN_FAILED');
    const burst = await Promise.all([0, 1, 2].map(() => tv(u.login, 'wrong-pw', ip(16))));
    expect(burst.map((r) => r.body.code).sort()).toEqual(['LOGIN_FAILED', 'LOGIN_RATE_LIMITED', 'LOGIN_RATE_LIMITED']);
  });

  it('기다리다 끊긴 요청은 자리를 쥐지 않는다 — 실패 아홉 · A 처리 중 · B 기다리다 끊김 · A 끝 → C 바로 ok(구현 3R)', async () => {
    const co = await company();
    const bad = await user(co);
    for (let i = 0; i < 9; i++) expect((await tv(bad.login, 'wrong-pw', ip(17))).body.code).toBe('LOGIN_FAILED');
    const a = await user(co, { mfa_phone: newPhone() });
    const b = await user(co);
    const c = await user(co);
    let release = () => {};
    ctl.hold = new Promise<void>((r) => { release = r; });
    try {
      const reached = new Promise<void>((r) => { ctl.held = r; });
      const pa = tv(a.login, PW, ip(17));
      await reached;                                    // A = 문자 적재에서 멈춤(마지막 자리를 쥠)
      ctl.held = null;
      const cut = new AbortController();
      const pb = fetch(`${root}/internal/team-bridge/v1/auth/verify`, {
        method: 'POST', signal: cut.signal,
        headers: { 'Content-Type': 'application/json', 'x-team-bridge-key': KEY },
        body: JSON.stringify({ loginId: b.login, password: PW, clientIp: ip(17), userAgent: 'team-agent/1.0' }),
      }).catch((e) => e);
      await new Promise((r) => setTimeout(r, 300));     // B = 들어와 기다림
      cut.abort();
      await pb;
      await new Promise((r) => setTimeout(r, 100));     // 끊김이 서버에 닿음
      ctl.hold = null;
      release();
      expect((await pa).body.state).toBe('mfa');
      const late = new Promise<{ body: any }>((r) => setTimeout(() => r({ body: { state: 'still-waiting' } }), 3000));
      expect((await Promise.race([tv(c.login, PW, ip(17)), late])).body.state).toBe('ok');
    } finally {
      ctl.hold = null;
      ctl.held = null;
      release();
    }
  }, 20_000);
});

describe('다리 인증번호 문', () => {
  it('인증번호 요구 = mfa · 틀림 = MFA_WRONG · 맞음 = ok · 감사 via team · 세션 0', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const first = await tv(u.login, PW, ip(10));
    // 새로 보냄 = 다시 받기까지 대기 전부(60초 · 구현 1R #4)
    expect(first).toEqual({ status: 200, body: { state: 'mfa', mfaTicket: expect.any(String), maskedPhone: `010-****-${phone.slice(-4)}`, expiresInMinutes: 5, retryAfterSeconds: 60 } });
    expect(JSON.stringify(first.body)).not.toContain(phone);
    const code = codeOf(phone);
    const wrong = await tm(first.body.mfaTicket, code === '000000' ? '111111' : '000000', ip(10));
    expect(wrong.body).toEqual({ state: 'refused', status: 401, code: 'MFA_WRONG', message: '인증번호가 일치하지 않습니다. (남은 횟수 4회)' });
    const ok = await tm(first.body.mfaTicket, code, ip(10));
    expect(ok.body).toMatchObject({ state: 'ok', user: { id: u.id, companyId: co, userType: 'admin' } });
    expect(await sessions(u.id)).toBe(0);
    expect((await audits(u.login)).map((x) => [x.action, x.details.via])).toEqual([
      ['mfa_challenge', 'team'], ['mfa_fail', 'team'], ['mfa_success', 'team'], ['team_login_verified', 'team'],
    ]);
  });

  it('다섯 번 틀림 = ACCOUNT_LOCKED · 계정 잠금', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const t = (await tv(u.login, PW, ip(11))).body.mfaTicket;
    const bad = codeOf(phone) === '000000' ? '111111' : '000000';
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await tm(t, bad, ip(11))).body.code);
    expect(codes).toEqual(['MFA_WRONG', 'MFA_WRONG', 'MFA_WRONG', 'MFA_WRONG', 'ACCOUNT_LOCKED']);
    expect((await query(`SELECT status FROM users WHERE id = $1`, [u.id])).rows[0].status).toBe('locked');
  });

  it('꺼진 회사의 인증번호 문 · 다시 받기 문 = 티켓 만료와 같은 답 · 시도 수 · 소비 · 잠금 · 문자 0', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const t = (await tv(u.login, PW, ip(12))).body.mfaTicket;
    const code = codeOf(phone);
    expect(await setTeamBridge(co, false, null)).toBe(false);
    expect((await tm(t, code, ip(12))).body).toEqual(TICKET_DEAD);
    await query(`UPDATE mfa_challenges SET created_at = now() - interval '61 seconds' WHERE user_id = $1`, [u.id]);
    expect((await tr(t, ip(12))).body).toEqual(TICKET_DEAD);
    expect((await challenges(u.id)).map((c: any) => [c.attempts, c.consumed_at])).toEqual([[0, null]]);
    expect(smsTo(phone)).toHaveLength(1);
    expect((await query(`SELECT status FROM users WHERE id = $1`, [u.id])).rows[0].status).toBe('active');
  });

  it('다시 받기 = 60초 안 429 MFA_COOLDOWN · 지나면 새 티켓(mfa)', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const t = (await tv(u.login, PW, ip(13))).body.mfaTicket;
    const cool = (await tr(t, ip(13))).body;
    expect(cool).toMatchObject({ state: 'refused', status: 429, code: 'MFA_COOLDOWN', retryAfterSeconds: expect.any(Number) });
    await query(`UPDATE mfa_challenges SET created_at = now() - interval '61 seconds' WHERE user_id = $1`, [u.id]);
    const re = await tr(t, ip(13));
    expect(re.body).toEqual({ state: 'mfa', mfaTicket: expect.any(String), maskedPhone: `010-****-${phone.slice(-4)}`, expiresInMinutes: 5, retryAfterSeconds: 60 });
    expect(smsTo(phone)).toHaveLength(2);
    expect((await tm(re.body.mfaTicket, codeOf(phone), ip(13))).body.state).toBe('ok');
  });

  it('비밀번호는 국내 IP · 인증번호는 국외 IP(시행 뒤) = GEO_BLOCKED · 국외 감사 줄 · team_login_verified 0', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const t = (await tv(u.login, PW, ip(14))).body.mfaTicket;
    process.env.GEO_BLOCK_ENFORCE_FROM = '2026-01-01';
    const r = await tm(t, codeOf(phone), FOREIGN(14));
    expect(r.body).toEqual({ state: 'refused', status: 403, code: 'GEO_BLOCKED', message: '국내에서만 접속할 수 있습니다. 해외에서 사용해야 한다면 담당자에게 예외 등록을 요청해주세요.' });
    const geo = (await query(`SELECT action, details, host(ip_address) AS ip FROM audit_logs WHERE user_id = $1 AND action LIKE 'foreign_access_%'`, [u.id])).rows;
    expect(geo).toEqual([{ action: 'foreign_access_blocked', details: { appSource: 'team', exempted: false, exceptionUnknown: false }, ip: FOREIGN(14) }]);
    expect((await audits(u.login)).map((x) => x.action)).not.toContain('team_login_verified');
  });
});

describe('티켓은 낸 문에서만', () => {
  it('hanjul.ai 에서 (IP · 아이디) 막힌 계정의 Team 티켓 → hanjul.ai 인증 · 다시 받기 = 401 MFA_TICKET_INVALID · 세션 · 소비 · 문자 0', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    await query(`INSERT INTO login_blocks (ip_address, login_id, expires_at, reason, fail_count) VALUES ($1::inet, $2, NOW() + interval '20 minutes', 'auto_5fail_10min', 5)`, [ip(20), u.login]);
    expect((await hanjul('/login', { loginId: u.login, password: PW }, ip(20))).body.code).toBe('LOGIN_BLOCKED');
    const t = (await tv(u.login, PW, ip(20))).body.mfaTicket;
    expect(typeof t).toBe('string');
    expect(await hanjul('/mfa/verify', { mfaTicket: t, code: codeOf(phone) }, ip(20))).toEqual({ status: 401, body: TICKET_DEAD_BODY });
    await query(`UPDATE mfa_challenges SET created_at = now() - interval '61 seconds' WHERE user_id = $1`, [u.id]);
    expect(await hanjul('/mfa/resend', { mfaTicket: t }, ip(20))).toEqual({ status: 401, body: TICKET_DEAD_BODY });
    expect(await sessions(u.id)).toBe(0);
    expect((await challenges(u.id)).map((c: any) => [c.attempts, c.consumed_at])).toEqual([[0, null]]);
    expect(smsTo(phone)).toHaveLength(1);
  });

  it('hanjul.ai 티켓 → Team 인증번호 · 다시 받기 문 = 티켓 만료와 같은 답 · 소비 · 문자 0', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const t = (await hanjul('/login', { loginId: u.login, password: PW }, ip(21))).body.mfaTicket;
    expect((await tm(t, codeOf(phone), ip(21))).body).toEqual(TICKET_DEAD);
    await query(`UPDATE mfa_challenges SET created_at = now() - interval '61 seconds' WHERE user_id = $1`, [u.id]);
    expect((await tr(t, ip(21))).body).toEqual(TICKET_DEAD);
    expect((await challenges(u.id)).map((c: any) => [c.attempts, c.consumed_at])).toEqual([[0, null]]);
    expect(smsTo(phone)).toHaveLength(1);
    // 그 티켓은 hanjul.ai 에서는 그대로 통한다
    expect((await hanjul('/mfa/verify', { mfaTicket: t, code: codeOf(phone) }, ip(21))).status).toBe(200);
  });
});

describe('연결 대조(linked)', () => {
  it('살아 있음 · 잠김 · 정지 회사 · 꺼진 회사 · 해지 회사 · 다른 회사 · 없는 id = 보낸 차례대로 한 줄씩', async () => {
    const co = await company();
    const live = await user(co);
    const locked = await user(co, { status: 'locked' });
    const susp = await company();
    const s = await user(susp);
    await query(`UPDATE companies SET status = 'suspended' WHERE id = $1`, [susp]);
    const off = await company({}, false);
    const o = await user(off);
    const term = await company();
    const t = await user(term);
    await query(`UPDATE companies SET status = 'terminated' WHERE id = $1`, [term]);
    const other = await company();
    const x = await user(other);
    const gone = randomUUID();
    const r = await bridge('/v1/auth/linked', { userIds: [live.id, locked.id, s.id, o.id, t.id, x.id, gone.toUpperCase()] });
    expect(r).toEqual({
      status: 200,
      body: {
        users: [
          { userId: live.id, alive: true, companyId: co },
          { userId: locked.id, alive: false, companyId: co },
          { userId: s.id, alive: false, companyId: susp },
          { userId: o.id, alive: false, companyId: off },
          { userId: t.id, alive: false, companyId: term },
          { userId: x.id, alive: true, companyId: other },
          { userId: gone, alive: false, companyId: null },
        ],
      },
    });
  });
});
