// replaces: none
/**
 * 한줄로AI 고객사 로그인 회귀 시험 — 실 PostgreSQL 판(★ 2026-12-02 · Team 승계 로그인 설계서 team-hanjullo docs/design.md §24-6)
 * 판정을 라우트 몸에서 CT(utils/customer-login.ts)로 옮기기 **전** 코드에서 먼저 돌려 답 상태 · 몸 · 감사 줄 · 차단 줄 · 챌린지 줄 · 문자 적재를 적고,
 * 옮긴 뒤에도 같은 시험이 초록이어야 한다(코드 이동 = 동작 변화 0).
 * 기대값 = 지금 라우트(routes/auth.ts)가 고객에게 주는 문장 · 상태(손으로 옮겨 적음) · 숫자 = 막힘 5회 · 10분 · 30분 · 인증번호 5분 · 5회 · 60초.
 * 끝 두 경우(겹친 두 발급 · 문자 적재 실패)는 설계서 24-6 의 「지금 결함」 확인 — 옮기기 전 판에서 빨간불이어야 한다.
 * 번호 = 도달 불가 합성(0100000xxxx) · 문자 = MySQL 적재 손(기록만) · IP = 문서용 대역(198.51.100.0/24 국내로 등록 · 203.0.113.0/24 국외).
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';

const ctl = vi.hoisted(() => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'regression-1202-jwt-secret-0123456789abcdef';
  process.env.SYSTEM_SMS_CALLBACK = process.env.SYSTEM_SMS_CALLBACK || '18008125';
  return { sms: [] as Array<{ sql: string; params: any[] }>, failSmsTo: null as string | null };
});
vi.mock('../../config/database', async (orig) => ({
  ...(await orig<any>()),
  mysqlQuery: vi.fn(async (sql: string, params: any[] = []) => {
    if (ctl.failSmsTo && String(params[0]) === ctl.failSmsTo && /msg_contents/.test(sql)) {
      ctl.failSmsTo = null;
      throw new Error('MYSQL_DOWN(시험)');
    }
    ctl.sms.push({ sql, params });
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
import authRoutes from '../../routes/auth';
import { invalidateGeoCache } from '../geo-access';
import { issueMfaChallenge } from '../mfa';

const PW = 'Pw-regress-1202!';
let HASH = '';
let server: Server;
let base = '';
let phoneSeq = 0;

const ENV_KEYS = ['MFA_ENFORCE_FROM', 'MFA_PILOT_LOGIN_IDS', 'GEO_BLOCK_ENFORCE_FROM', 'IDENTITY_VERIFY_ENFORCE_FROM', 'IDENTITY_VERIFY_PILOT_LOGIN_IDS', 'IDENTITY_VERIFY_PROVIDER', 'NODE_ENV'];
const savedEnv: Record<string, string | undefined> = {};

const ip = (n: number) => `198.51.100.${n}`;
const FOREIGN = (n: number) => `203.0.113.${n}`;

async function company(over: Record<string, unknown> = {}): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'companies', { id, company_name: '회귀 시험 상사', name: '회귀 시험 상사', status: 'active', usage_type: 'web', ...over });
  return id;
}
async function user(companyId: string, over: Record<string, unknown> = {}): Promise<{ id: string; login: string; phone: string | null }> {
  const id = randomUUID();
  const login = `rg_${randomBytes(5).toString('hex')}`;
  const phone = over.mfa_phone === undefined ? null : String(over.mfa_phone);
  await insertMinimalRow(pool, 'users', {
    id, company_id: companyId, login_id: login, password_hash: HASH, user_type: 'admin', status: 'active', is_active: true,
    name: '회귀 담당', must_change_password: false, is_system: false, ...over,
  });
  return { id, login, phone };
}
const newPhone = () => `0100000${String(++phoneSeq).padStart(4, '0')}`;

async function post(path: string, body: Record<string, unknown>, from: string) {
  const r = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': from, 'User-Agent': 'regress-agent/1.0' },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
}
/** 그 아이디의 감사 줄(시각 순 · 행동 · details · ip) */
async function audits(loginId: string) {
  const r = await query(
    `SELECT action, target_type, details, host(ip_address) AS ip, user_agent FROM audit_logs WHERE details->>'loginId' = $1 ORDER BY created_at, action`,
    [loginId],
  );
  return r.rows.map((x: any) => ({ action: x.action, target: x.target_type, details: x.details, ip: x.ip, ua: x.user_agent }));
}
const smsTo = (phone: string) => ctl.sms.filter((s) => String(s.params[0]) === phone);
const codeOf = (phone: string) => {
  const last = smsTo(phone).at(-1);
  const m = /인증번호 (\d{6})/.exec(String(last?.params[2] ?? ''));
  if (!m) throw new Error(`${phone} 로 간 인증번호 없음`);
  return m[1];
};
const challenges = async (userId: string) =>
  (await query(`SELECT id, consumed_at, attempts FROM mfa_challenges WHERE user_id = $1 ORDER BY created_at`, [userId])).rows;

beforeAll(async () => {
  HASH = await bcrypt.hash(PW, 4);
  // 시험 대역을 국내로(이 표가 비면 판정 자체가 「모름 = 통과」라 국외 경우를 볼 수 없다)
  await insertMinimalRow(pool, 'geo_allow_cidrs', { cidr: '198.51.100.0/24' });
  invalidateGeoCache();
  const app = express();
  app.set('trust proxy', 'loopback');   // 운영 app.ts 와 같은 설정 · X-Forwarded-For = 접속 IP
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  server = await new Promise<Server>((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/auth`;
}, 120_000);
afterAll(() => new Promise<void>((done) => server.close(() => done())));
beforeEach(() => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  process.env.MFA_ENFORCE_FROM = '2026-01-01';   // 명단 비움 = 번호 등록 계정 전부(번호 없는 계정 = 묻지 않음)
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

const BASE_FAIL = '아이디 또는 비밀번호가 일치하지 않습니다.';

describe('고객사 로그인 — 비밀번호 앞 관문', () => {
  it('성공(인증번호 없음) = 200 · 토큰 · 감사 login_success', async () => {
    const co = await company();
    const u = await user(co);
    const r = await post('/login', { loginId: u.login, password: PW }, ip(1));
    expect(r.status).toBe(200);
    expect(typeof r.body.token).toBe('string');
    expect(r.body.user).toMatchObject({ id: u.id, loginId: u.login, userType: 'company_admin', company: { id: co, name: '회귀 시험 상사' } });
    expect((await audits(u.login)).map((a) => a.action)).toEqual(['login_success']);
  });

  it('없는 아이디 = 401 기본 문장 · login_fail user_not_found', async () => {
    const login = `rg_none_${randomBytes(3).toString('hex')}`;
    const r = await post('/login', { loginId: login, password: PW }, ip(2));
    expect(r).toEqual({ status: 401, body: { error: BASE_FAIL } });
    const a = await audits(login);
    expect(a).toEqual([{ action: 'login_fail', target: 'user', details: { loginId: login, reason: 'user_not_found' }, ip: ip(2), ua: 'regress-agent/1.0' }]);
  });

  it('막힌 (IP · 아이디) = 403 LOGIN_BLOCKED · 감사 0', async () => {
    const co = await company();
    const u = await user(co);
    await query(`INSERT INTO login_blocks (ip_address, login_id, expires_at, reason, fail_count) VALUES ($1::inet, $2, NOW() + interval '20 minutes', 'auto_5fail_10min', 5)`, [ip(3), u.login]);
    const r = await post('/login', { loginId: u.login, password: PW }, ip(3));
    expect(r.status).toBe(403);
    expect(r.body).toEqual({ error: '로그인 시도 5회 초과로 임시 차단되었습니다. 20분 후 자동 해제 또는 관리자에게 문의하세요.', code: 'LOGIN_BLOCKED', remainingSeconds: expect.any(Number) });
    expect(await audits(u.login)).toEqual([]);
  });

  it('시스템 계정 = 403 · login_blocked system_account', async () => {
    const co = await company();
    const u = await user(co, { is_system: true });
    const r = await post('/login', { loginId: u.login, password: PW }, ip(4));
    expect(r).toEqual({ status: 403, body: { error: '시스템 계정은 로그인할 수 없습니다.' } });
    expect((await audits(u.login)).map((a) => [a.action, a.details.reason])).toEqual([['login_blocked', 'system_account']]);
  });

  it('해지 회사 = 403 · login_blocked(회사 사유 · 회사 이름)', async () => {
    const co = await company({ status: 'terminated' });
    const u = await user(co);
    const r = await post('/login', { loginId: u.login, password: PW }, ip(5));
    expect(r.status).toBe(403);
    expect(typeof r.body.error).toBe('string');
    const a = await audits(u.login);
    expect(a.map((x) => x.action)).toEqual(['login_blocked']);
    expect(a[0].details).toMatchObject({ loginId: u.login, companyName: '회귀 시험 상사' });
  });

  it('휴면 계정 = 403 휴면 문장 · login_blocked account_dormant', async () => {
    const co = await company();
    const u = await user(co, { status: 'dormant' });
    const r = await post('/login', { loginId: u.login, password: PW }, ip(6));
    expect(r).toEqual({ status: 403, body: { error: '휴면 계정입니다. 관리자에게 문의해주세요.' } });
    expect((await audits(u.login))[0].details).toEqual({ loginId: u.login, reason: 'account_dormant', status: 'dormant', companyName: '회귀 시험 상사' });
  });

  it('비밀번호 틀림 다섯 번 = 셋째부터 경고 · 다섯째 막힘(차단 줄 하나) · 여섯째 = 막힘 403', async () => {
    const co = await company();
    const u = await user(co);
    const got: any[] = [];
    for (let i = 0; i < 5; i++) got.push((await post('/login', { loginId: u.login, password: 'wrong' }, ip(7))).body.error);
    expect(got).toEqual([
      BASE_FAIL,
      BASE_FAIL,
      `${BASE_FAIL} 2회 더 실패하면 30분간 접속이 제한됩니다.`,
      `${BASE_FAIL} 1회 더 실패하면 30분간 접속이 제한됩니다.`,
      '로그인 시도 5회 초과로 30분간 접속이 제한되었습니다. 30분 후 자동 해제되며, 그 전에 이용하시려면 관리자에게 문의해주세요.',
    ]);
    const blocks = (await query(`SELECT host(ip_address) AS ip, reason, fail_count FROM login_blocks WHERE login_id = $1`, [u.login])).rows;
    expect(blocks).toEqual([{ ip: ip(7), reason: 'auto_5fail_10min', fail_count: 5 }]);
    expect((await audits(u.login)).map((a) => [a.action, a.details.reason])).toEqual(Array(5).fill(['login_fail', 'invalid_password']));
    const sixth = await post('/login', { loginId: u.login, password: PW }, ip(7));
    expect([sixth.status, sixth.body.code]).toEqual([403, 'LOGIN_BLOCKED']);
  });

  it('고객사 관리자 페이지 · 사용자 계정 = 403 · 에이전트 전용 회사 관리자 = 403', async () => {
    const co = await company();
    const u = await user(co, { user_type: 'user' });
    expect(await post('/login', { loginId: u.login, password: PW, loginSource: 'company-admin' }, ip(8))).toEqual({ status: 403, body: { error: '고객사 관리자 권한이 없습니다.' } });
    expect((await audits(u.login)).map((a) => a.details.reason)).toEqual(['not_company_admin']);
    const ag = await company({ usage_type: 'agent' });
    const a = await user(ag);
    expect(await post('/login', { loginId: a.login, password: PW, loginSource: 'company-admin' }, ip(8))).toEqual({ status: 403, body: { error: '에이전트 전용 계정은 이 페이지를 사용할 수 없습니다.' } });
    expect((await audits(a.login)).map((x) => x.details.reason)).toEqual(['agent_only_company']);
  });

  it('본인인증 요구 = 401 identityRequired · 세션 0', async () => {
    const co = await company();
    const u = await user(co);
    process.env.IDENTITY_VERIFY_ENFORCE_FROM = '2026-01-01';
    process.env.IDENTITY_VERIFY_PILOT_LOGIN_IDS = u.login;
    process.env.IDENTITY_VERIFY_PROVIDER = 'stub';
    process.env.NODE_ENV = 'test';
    const r = await post('/login', { loginId: u.login, password: PW }, ip(9));
    expect(r).toEqual({ status: 401, body: { identityRequired: true, identityTicket: expect.any(String), expiresInMinutes: expect.any(Number) } });
    expect(await audits(u.login)).toEqual([]);
  });

  it('국외 접속 · 시행 전 = 200 + foreign_access_detected · 시행 뒤 = 403 안내 + foreign_access_blocked', async () => {
    const co = await company();
    const u = await user(co);
    const rec = await post('/login', { loginId: u.login, password: PW }, FOREIGN(10));
    expect(rec.status).toBe(200);
    const detected = (await query(`SELECT action, details, host(ip_address) AS ip FROM audit_logs WHERE user_id = $1 AND action LIKE 'foreign_access_%'`, [u.id])).rows;
    expect(detected).toEqual([{ action: 'foreign_access_detected', details: { appSource: 'hanjul', exempted: false, exceptionUnknown: false }, ip: FOREIGN(10) }]);

    const v = await user(co);
    process.env.GEO_BLOCK_ENFORCE_FROM = '2026-01-01';
    const blk = await post('/login', { loginId: v.login, password: PW }, FOREIGN(11));
    expect(blk).toEqual({ status: 403, body: { error: '국내에서만 접속할 수 있습니다. 해외에서 사용해야 한다면 담당자에게 예외 등록을 요청해주세요.' } });
    const blocked = (await query(`SELECT action FROM audit_logs WHERE user_id = $1 AND action LIKE 'foreign_access_%'`, [v.id])).rows;
    expect(blocked).toEqual([{ action: 'foreign_access_blocked' }]);
    expect((await audits(v.login)).map((a) => a.action)).toEqual([]);   // 세션 · login_success 0
  });

  it('슈퍼관리자 갈래 실패 = 401 · login_fail super_admin', async () => {
    const login = `rg_sa_${randomBytes(3).toString('hex')}`;
    const r = await post('/login', { loginId: login, password: PW, userType: 'super_admin' }, ip(12));
    expect(r).toEqual({ status: 401, body: { error: BASE_FAIL } });
    expect((await audits(login)).map((a) => [a.action, a.target, a.details.reason])).toEqual([['login_fail', 'super_admin', 'user_not_found']]);
  });
});

describe('고객사 로그인 — 인증번호', () => {
  it('인증번호 요구 = 401 mfaRequired · 챌린지 1 · 문자 1 · 60초 안 다시 로그인 = 재사용(resent false)', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const first = await post('/login', { loginId: u.login, password: PW }, ip(20));
    expect(first).toEqual({ status: 401, body: { mfaRequired: true, mfaTicket: expect.any(String), maskedPhone: `010-****-${phone.slice(-4)}`, expiresInMinutes: 5 } });
    expect(smsTo(phone)).toHaveLength(1);
    expect(smsTo(phone)[0].params.slice(0, 2)).toEqual([phone, '18008125']);
    expect(await challenges(u.id)).toHaveLength(1);
    const again = await post('/login', { loginId: u.login, password: PW }, ip(20));
    expect(again.status).toBe(401);
    expect(again.body).toMatchObject({ mfaRequired: true, maskedPhone: `010-****-${phone.slice(-4)}`, expiresInMinutes: 5, resent: false });
    expect(again.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(again.body.retryAfterSeconds).toBeLessThanOrEqual(60);
    expect(smsTo(phone)).toHaveLength(1);
    expect(await challenges(u.id)).toHaveLength(1);
    expect((await audits(u.login)).map((a) => [a.action, a.details.delivery])).toEqual([['mfa_challenge', 'sent'], ['mfa_challenge', 'reused']]);
  });

  it('인증번호 틀림 = 401 MFA_WRONG(남은 4) · 맞음 = 200 · mfa_success · login_success', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const t = (await post('/login', { loginId: u.login, password: PW }, ip(21))).body.mfaTicket;
    const code = codeOf(phone);
    const wrong = await post('/mfa/verify', { mfaTicket: t, code: code === '000000' ? '111111' : '000000' }, ip(21));
    expect(wrong).toEqual({ status: 401, body: { error: '인증번호가 일치하지 않습니다. (남은 횟수 4회)', code: 'MFA_WRONG', remainingAttempts: 4 } });
    const ok = await post('/mfa/verify', { mfaTicket: t, code }, ip(21));
    expect(ok.status).toBe(200);
    expect(typeof ok.body.token).toBe('string');
    expect((await audits(u.login)).map((a) => a.action)).toEqual(['mfa_challenge', 'mfa_fail', 'mfa_success', 'login_success']);
  });

  it('인증번호 다섯 번 틀림 = 423 ACCOUNT_LOCKED · 계정 잠금 · mfa_locked', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const t = (await post('/login', { loginId: u.login, password: PW }, ip(22))).body.mfaTicket;
    const code = codeOf(phone);
    const bad = code === '000000' ? '111111' : '000000';
    const outs = [];
    for (let i = 0; i < 5; i++) outs.push((await post('/mfa/verify', { mfaTicket: t, code: bad }, ip(22))).status);
    expect(outs).toEqual([401, 401, 401, 401, 423]);
    expect((await query(`SELECT status FROM users WHERE id = $1`, [u.id])).rows[0].status).toBe('locked');
    expect((await audits(u.login)).map((a) => a.action).filter((x) => x === 'mfa_locked')).toHaveLength(1);
    const after = await post('/mfa/verify', { mfaTicket: t, code }, ip(22));
    expect(after).toEqual({ status: 403, body: { error: '로그인할 수 없는 계정입니다. 관리자에게 문의해주세요.' } });
  });

  it('다시 받기 60초 안 = 429 MFA_COOLDOWN · 60초 뒤 = 200 새 티켓 · 새 문자 · 옛 티켓은 만료', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const t = (await post('/login', { loginId: u.login, password: PW }, ip(23))).body.mfaTicket;
    const cool = await post('/mfa/resend', { mfaTicket: t }, ip(23));
    expect(cool.status).toBe(429);
    expect(cool.body).toMatchObject({ code: 'MFA_COOLDOWN' });
    expect(cool.body.error).toMatch(/^\d+초 후에 다시 받을 수 있습니다\.$/);
    await query(`UPDATE mfa_challenges SET created_at = now() - interval '61 seconds' WHERE user_id = $1`, [u.id]);
    const re = await post('/mfa/resend', { mfaTicket: t }, ip(23));
    expect(re).toEqual({ status: 200, body: { mfaTicket: expect.any(String), maskedPhone: `010-****-${phone.slice(-4)}`, expiresInMinutes: 5 } });
    expect(smsTo(phone)).toHaveLength(2);
    const old = await post('/mfa/verify', { mfaTicket: t, code: codeOf(phone) }, ip(23));
    expect(old).toEqual({ status: 401, body: { error: '인증번호가 만료되었습니다. 다시 받아주세요.', code: 'MFA_EXPIRED' } });
    const ok = await post('/mfa/verify', { mfaTicket: re.body.mfaTicket, code: codeOf(phone) }, ip(23));
    expect(ok.status).toBe(200);
    expect((await audits(u.login)).map((a) => [a.action, a.details.delivery ?? null])).toEqual([
      ['mfa_challenge', 'sent'], ['mfa_challenge', 'resend'], ['mfa_success', null], ['login_success', null],
    ]);
  });

  it('죽은 티켓 = 401 MFA_TICKET_INVALID(인증 · 다시 받기)', async () => {
    expect(await post('/mfa/verify', { mfaTicket: 'x.y.z', code: '123456' }, ip(24))).toEqual({ status: 401, body: { error: '인증 시간이 만료되었습니다. 다시 로그인해주세요.', code: 'MFA_TICKET_INVALID' } });
    expect(await post('/mfa/resend', { mfaTicket: 'x.y.z' }, ip(24))).toEqual({ status: 401, body: { error: '인증 시간이 만료되었습니다. 다시 로그인해주세요.', code: 'MFA_TICKET_INVALID' } });
  });

  it('인증 뒤 이미 접속 중 = 409 SESSION_IN_USE + 통과권', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const t1 = (await post('/login', { loginId: u.login, password: PW }, ip(25))).body.mfaTicket;
    expect((await post('/mfa/verify', { mfaTicket: t1, code: codeOf(phone) }, ip(25))).status).toBe(200);
    const t2 = (await post('/login', { loginId: u.login, password: PW }, ip(26))).body.mfaTicket;
    const r = await post('/mfa/verify', { mfaTicket: t2, code: codeOf(phone) }, ip(26));
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'SESSION_IN_USE', takeoverTicket: expect.any(String), mfaDeviceToken: expect.any(String) });
  });
});

describe('인증번호 발급 — 지금 결함(옮기기 전 판 = 빨간불)', () => {
  it('겹친 두 발급 = 챌린지 1 · 문자 1 · 두 답 같은 challengeId', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    const req: any = { ip: ip(30), headers: { 'user-agent': 'regress-agent/1.0' } };
    // 연결을 미리 열어 둔다 — 차가운 풀이면 둘째 요청이 새 연결을 기다리는 사이 첫 요청이 끝나 겹침이 재현되지 않는다
    await Promise.all(Array.from({ length: 4 }, () => query('SELECT pg_sleep(0.05)')));
    const [a, b] = await Promise.all([issueMfaChallenge(u.id, phone, req), issueMfaChallenge(u.id, phone, req)]);
    expect(a.challengeId).toBe(b.challengeId);
    expect([a.status, b.status].sort()).toEqual(['reused', 'sent']);
    expect(await challenges(u.id)).toHaveLength(1);
    expect(smsTo(phone)).toHaveLength(1);
  });

  it('문자 적재 실패 = 500 그대로 · 그 챌린지 폐기 · 다시 로그인 = 새 문자(60초 재사용 0)', async () => {
    const co = await company();
    const phone = newPhone();
    const u = await user(co, { mfa_phone: phone });
    ctl.failSmsTo = phone;
    const fail = await post('/login', { loginId: u.login, password: PW }, ip(31));
    expect(fail).toEqual({ status: 500, body: { error: 'Server error' } });
    const rows = await challenges(u.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].consumed_at).not.toBeNull();
    const again = await post('/login', { loginId: u.login, password: PW }, ip(31));
    expect(again).toEqual({ status: 401, body: { mfaRequired: true, mfaTicket: expect.any(String), maskedPhone: `010-****-${phone.slice(-4)}`, expiresInMinutes: 5 } });
    expect(smsTo(phone)).toHaveLength(1);
    expect(await challenges(u.id)).toHaveLength(2);
  });
});
