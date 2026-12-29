/**
 * ★ 2026-12-16 (Harold) Team 한줄로 제안 페이지 — 「열어주는 업체만 헤더에 메뉴」 · 「psy5868 이놈만 외부IP 에서 접속하면 그 메뉴가 안보이면 그만」 ·
 *   「나머지업체들은 전부 기록만 상세하게」 · 「자동닫힘은 없애야해」.
 *   판정 한 곳(teamPitchAccess) · 1분짜리 한 번 쓰는 주소(받은 IP 만) · 워터마크 · 설정 파일(줄 세운 쓰기) · 라우트 문.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';

vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
const h = vi.hoisted(() => ({ sent: [] as any[], audits: [] as any[], viewers: new Set<string>(['sa-ceo']), switchers: new Set<string>(['sa-ceo', 'sa-suran']), auditDown: false, duringOwner: null as null | (() => Promise<unknown>) }));
vi.mock('../system-alert', () => ({ sendSystemAlert: vi.fn(async (p: any) => { h.sent.push(p); return 1; }) }));
vi.mock('../audit-log', async (orig) => ({
  ...(await orig<typeof import('../audit-log')>()),
  recordAuditLog: vi.fn(async (a: any) => { h.audits.push(a); }),
  recordAuditLogStrict: vi.fn(async (a: any) => { if (h.auditDown) throw new Error('db down'); h.audits.push(a); }),
  isWatchLogViewer: vi.fn(async (id: string) => h.viewers.has(id)),
  isTeamPitchSwitcher: vi.fn(async (id: string) => h.switchers.has(id)),
}));
vi.mock('../../config/database', () => ({ query: vi.fn(async () => ({ rows: [{ company_name: '결온' }] })) }));
// 주인 조회 = 처음 보는 IP 는 최대 4초 — 그 사이에 일어나는 일을 h.duringOwner 로 끼운다
vi.mock('../watch-alert', async (orig) => ({ ...(await orig<typeof import('../watch-alert')>()), describeIpOwner: vi.fn(async () => { await h.duringOwner?.(); return '시험 회선'; }) }));
vi.mock('../../middlewares/auth', async (orig) => ({
  ...(await orig<typeof import('../../middlewares/auth')>()),
  authenticate: (req: any, res: any, next: any) => {
    const raw = req.headers['x-test-user'];
    if (!raw) return res.status(401).json({ error: 'no token' });
    req.user = JSON.parse(String(raw));
    next();
  },
}));

import express from 'express';
import jwt from 'jsonwebtoken';
import {
  TEAM_PITCH_REOPEN_PAGE, teamPitchAccess, issueTeamPitchTicket, issueTeamPitchSignalToken, takeTeamPitchTicket, readTeamPitchTicket, guardTeamPitchPage, readTeamPitchSettings, setTeamPitchCompany, setTeamPitchExternal,
  isTeamPitchRestricted, TEAM_PITCH_TICKET_MS, TEAM_PITCH_FILE, TEAM_PITCH_OPEN_ACTION, TEAM_PITCH_BLOCKED_ACTION, TEAM_PITCH_SIGNAL_ACTION,
  TEAM_PITCH_SIGNAL_KINDS,
} from '../team-pitch';
import { query } from '../../config/database';
import { teamPitchViewRoutes, teamPitchUserRoutes, teamPitchAdminRoutes } from '../../routes/team-pitch';
import { loadPitchWatch, loadPitchWatchHistory } from '../pitch-watch';
import { PERMISSION_MATRIX } from '../admin-role';
vi.mock('../pitch-watch', () => ({ loadPitchWatch: vi.fn(async () => ({ rows: [], truncated: false })), loadPitchWatchHistory: vi.fn(async () => []) }));

const CO = '11111111-2222-4333-8444-555555555555';
const OTHER_CO = '99999999-2222-4333-8444-555555555555';
const OFFICE = '180.226.236.94';
const OUTSIDE = '203.0.113.7';
const PAGE = '<!doctype html><html><head><title>Team</title></head><body><p>제안</p></body></html>';
let dir = '';
let base = '';
let server: ReturnType<ReturnType<typeof express>['listen']>;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'team-pitch-test-'));
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use('/api/team-pitch/view', teamPitchViewRoutes);
  app.use(express.json());
  app.use('/api/team-pitch', teamPitchUserRoutes);
  app.use('/api/admin/team-pitch', teamPitchAdminRoutes);
  await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', () => r()); });
  server.keepAliveTimeout = 120_000;   // 느린 컴퓨터에서 시험 사이가 5초(기본)를 넘으면 끊긴 연결을 다시 써서 ECONNRESET(1229)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server?.close(); fs.rmSync(dir, { recursive: true, force: true }); delete process.env.PITCH_DIR; delete process.env.WATCH_OFFICE_IPS; delete process.env.TEAM_PITCH_RESTRICTED_IDS; });
beforeEach(() => {
  h.sent = []; h.audits = []; h.auditDown = false; h.duringOwner = null;
  process.env.PITCH_DIR = dir;
  delete process.env.WATCH_OFFICE_IPS;
  delete process.env.TEAM_PITCH_RESTRICTED_IDS;
  for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, TEAM_PITCH_FILE), PAGE);
});

const by = { actorUserId: 'sa-ceo' };

describe('판정 한 곳 — 켠 업체 · 제한 계정은 사무실 또는 외부 허용', () => {
  it('제한 계정 기본값 = psy5868 하나(대소문자 무관) · 다른 계정은 제한이 아니다', () => {
    expect(isTeamPitchRestricted('psy5868')).toBe(true);
    expect(isTeamPitchRestricted('PSY5868 ')).toBe(true);
    expect(isTeamPitchRestricted('ceo')).toBe(false);
    expect(isTeamPitchRestricted(null)).toBe(false);
  });
  it('안 켠 업체 = 누구도 안 보인다 · 회사 없는 계정(슈퍼관리자)도 안 보인다', async () => {
    expect((await teamPitchAccess({ companyId: CO, loginId: 'kim', ip: OFFICE })).ok).toBe(false);
    await setTeamPitchCompany(CO, true, by);
    expect((await teamPitchAccess({ companyId: OTHER_CO, loginId: 'kim', ip: OFFICE })).ok).toBe(false);
    expect((await teamPitchAccess({ companyId: null, loginId: 'ceo', ip: OFFICE })).ok).toBe(false);
  });
  it('켠 업체의 다른 계정 = 어디서든 보인다(기록만)', async () => {
    await setTeamPitchCompany(CO, true, by);
    for (const ip of [OFFICE, OUTSIDE]) expect(await teamPitchAccess({ companyId: CO, loginId: 'kim', ip })).toMatchObject({ ok: true, restricted: false });
  });
  it('제한 계정 = 사무실 IP 에서만 · 외부 허용을 켜면 밖에서도 · 끄기 전까지 그대로(시간이 지나도 꺼지지 않는다)', async () => {
    await setTeamPitchCompany(CO, true, by);
    const psy = (ip: string) => teamPitchAccess({ companyId: CO, loginId: 'psy5868', ip });
    expect((await psy(OFFICE)).ok).toBe(true);
    expect((await psy(`::ffff:${OFFICE}`)).ok).toBe(true);
    expect((await psy(OUTSIDE)).ok).toBe(false);
    expect(await setTeamPitchExternal(true, by)).toBe(true);
    expect((await psy(OUTSIDE)).ok).toBe(true);
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + 7 * 24 * 3600 * 1000);
    try { expect((await psy(OUTSIDE)).ok).toBe(true); } finally { vi.useRealTimers(); }
    expect(await setTeamPitchExternal(false, by)).toBe(false);
    expect((await psy(OUTSIDE)).ok).toBe(false);
  });
  it('설정 파일을 못 읽으면 판정은 모두 닫힘 · 바꾸기는 거절(파일 그대로) · 관리 화면은 「꺼짐」 대신 오류(Codex 1R #4 · 2R #2)', async () => {
    const file = path.join(dir, 'team-pitch-settings.json');
    const broken = `{"companies":["${CO}"],"externalAllow":true`;
    fs.writeFileSync(file, broken);
    await expect(readTeamPitchSettings()).rejects.toThrow();
    expect((await teamPitchAccess({ companyId: CO, loginId: 'kim', ip: OFFICE })).ok).toBe(false);
    await expect(setTeamPitchCompany(OTHER_CO, true, by)).rejects.toThrow();
    await expect(setTeamPitchExternal(false, by)).rejects.toThrow();
    expect(fs.readFileSync(file, 'utf8')).toBe(broken);
    expect(h.audits).toHaveLength(0);
    const ceo = { 'x-test-user': JSON.stringify({ userId: 'sa-ceo', userType: 'super_admin', loginId: 'sa-ceo' }) };
    const g = await fetch(`${base}/api/admin/team-pitch/settings`, { headers: ceo });
    expect(g.status).toBe(500);
    expect(await g.json()).not.toHaveProperty('externalAllow');
  });
  it('켜기 · 끄기를 동시에 여러 번 = 하나도 잃지 않는다(쓰기 줄 세움) · 바꿀 때마다 감사 기록', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `${String(i).padStart(8, '0')}-2222-4333-8444-555555555555`);
    await Promise.all([...ids.map((id) => setTeamPitchCompany(id, true, by)), setTeamPitchExternal(true, by)]);
    const s = await readTeamPitchSettings();
    expect(s.companies.sort()).toEqual([...ids].sort());
    expect(s.externalAllow).toBe(true);
    expect(h.audits.filter((a) => a.action === 'team_pitch_setting')).toHaveLength(13);
  });
});

describe('한 번 쓰는 주소', () => {
  const t = { userId: 'u1', companyId: CO, loginId: 'kim' };
  it('받은 IP 에서 한 번만 · 다른 IP 의 시도 = 누구 주소인지 알고 막음(주소는 그대로 · 본인은 열 수 있다) · 두 번째 = 이미 쓴 주소', () => {
    const tok = issueTeamPitchTicket({ ...t, ip: `::ffff:${OUTSIDE}` });
    expect(tok).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(takeTeamPitchTicket(tok, OFFICE)).toMatchObject({ ok: false, why: 'other_ip', ticket: { loginId: 'kim', ip: OUTSIDE } });
    expect(takeTeamPitchTicket(tok, OUTSIDE)).toMatchObject({ ok: true, ticket: { loginId: 'kim', ip: OUTSIDE } });
    expect(takeTeamPitchTicket(tok, OUTSIDE)).toMatchObject({ ok: false, why: 'reused' });
    expect(takeTeamPitchTicket(tok, OFFICE)).toMatchObject({ ok: false, why: 'other_ip' }); // 쓴 뒤에 넘겨받은 주소 = 다른 IP
  });
  it('1분이 지나면 시간 지난 주소 · 며칠 뒤 · 1,000개 넘게 발급한 뒤에도 누구 주소인지 안다(Codex 1R #3)', () => {
    const now = Date.now();
    const tok = issueTeamPitchTicket({ ...t, ip: OUTSIDE }, now);
    for (let i = 0; i < 1200; i++) issueTeamPitchTicket({ ...t, loginId: `x${i}`, ip: OUTSIDE }, now);
    expect(takeTeamPitchTicket(tok, OUTSIDE, now + TEAM_PITCH_TICKET_MS)).toMatchObject({ ok: false, why: 'expired', ticket: { loginId: 'kim' } });
    expect(takeTeamPitchTicket(tok, OFFICE, now + 3 * 24 * 3600 * 1000)).toMatchObject({ ok: false, why: 'other_ip', ticket: { loginId: 'kim' } });
  });
  it('재시작 전에 받은 주소 = 재시작 뒤 같은 IP 라도 「시간 지난 주소」(한 번 쓰는 계약 · Codex 2R #2) · 누구 주소인지는 그대로', async () => {
    const tok = issueTeamPitchTicket({ ...t, ip: OUTSIDE });
    vi.resetModules();
    const fresh = await import('../team-pitch');
    expect(fresh.takeTeamPitchTicket(tok, OUTSIDE)).toMatchObject({ ok: false, why: 'expired', ticket: { loginId: 'kim' } });
    expect(takeTeamPitchTicket(tok, OUTSIDE)).toMatchObject({ ok: true }); // 같은 프로세스 = 열림
  });
  it('열람 주소와 신호 신분은 서로 대신 못 쓴다', () => {
    const tok = issueTeamPitchTicket({ ...t, ip: OUTSIDE });
    const view = readTeamPitchTicket(tok)!;
    const sig = issueTeamPitchSignalToken(view);
    expect(readTeamPitchTicket(sig)).toBeNull();
    expect(takeTeamPitchTicket(sig, OUTSIDE)).toBeNull();
    expect(readTeamPitchTicket(tok, 'signal')).toBeNull();
    expect(readTeamPitchTicket(sig, 'signal')).toMatchObject({ loginId: 'kim', ip: OUTSIDE, jti: view.jti });
  });
  it('꼴이 다른 주소 · 서명이 틀린 주소 · 다른 용도 키로 서명한 주소 = 모르는 주소(null)', () => {
    const tok = issueTeamPitchTicket({ ...t, ip: OUTSIDE });
    const [h0, p0] = tok.split('.');
    const forged = jwt.sign({ scope: 'team_pitch_view', u: 'u1', c: CO, l: 'kim', ip: OUTSIDE, e: Date.now() + 60_000, jti: 'a' }, process.env.JWT_SECRET!, { algorithm: 'HS256' });
    for (const bad of ['', 'x', `${h0}.${p0}.sig`, `${tok}0`, forged, null, undefined, 1]) {
      expect(takeTeamPitchTicket(bad as any, OUTSIDE)).toBeNull();
      expect(readTeamPitchTicket(bad)).toBeNull();
    }
  });
});

describe('페이지 보호(guardTeamPitchPage)', () => {
  const at = new Date('2026-12-16T06:20:00Z');
  const SIG = '/api/team-pitch/view/s.i.g/signal/';
  it('워터마크 두 겹(화면 전체 · 사진 틀마다) · 글자는 이스케이프 · 보호는 본문보다 앞(<head> 바로 뒤 · 덮개 = <body> 바로 뒤 · Codex 1R #4)', () => {
    const out = guardTeamPitchPage(PAGE, { loginId: 'a"<b>&\'', ip: `::ffff:${OUTSIDE}`, at, signalUrl: SIG });
    expect(out.indexOf('<head><style>')).toBeGreaterThan(-1);
    expect(out.indexOf('<script>')).toBeLessThan(out.indexOf('<title>'));
    expect(out.indexOf('<body><div aria-hidden="true"')).toBeGreaterThan(-1);
    expect(out.indexOf('pointer-events:none')).toBeLessThan(out.indexOf('<p>제안</p>'));
    const tiles = [...out.matchAll(/svg\+xml,([^"&]+)(?:"|&quot;)/g)].map((m) => decodeURIComponent(m[1]));
    expect(tiles.length).toBeGreaterThanOrEqual(2);
    for (const svg of tiles) expect(svg).toContain(`a&quot;&lt;b&gt;&amp;&apos;   12-16 15:20   ${OUTSIDE}`);
    expect(out).toContain('.scr::after,.vph::after');
    expect(out).not.toContain('<b>&');
  });
  it('인쇄 = 내용 숨기고 안내 + 계정 · 시각 · IP · 글 선택 막기 · 막을 동작의 신호 종류 = 서버가 받는 종류', () => {
    const out = guardTeamPitchPage(PAGE, { loginId: 'kim', ip: OUTSIDE, at, signalUrl: SIG });
    expect(out).toContain('@media print{body>*{display:none!important}');
    expect(out).toContain(`이 페이지는 인쇄할 수 없습니다.   kim   12-16 15:20   ${OUTSIDE}`);
    expect(out).toContain('user-select:none');
    const script = /<script>([\s\S]*?)<\/script>/.exec(out)![1];
    const sent = new Set([...script.matchAll(/(?:stop|sig)\('([a-z]+)'\)|k='([a-z]+)'/g)].map((m) => m[1] || m[2]));
    expect([...sent].sort()).toEqual([...TEAM_PITCH_SIGNAL_KINDS].sort());
    expect(script).toContain(`U=${JSON.stringify(SIG)};`);
    expect(script).toContain('fetch(U+k');
    expect(script).not.toContain('localStorage');
  });
  it('<head> · <body> 가 없는 꼴도 내용을 잃지 않는다', () => {
    const out = guardTeamPitchPage('<p>x</p>', { loginId: 'kim', ip: OUTSIDE, at, signalUrl: SIG });
    expect(out).toContain('<p>x</p>');
    expect(out.indexOf('<style>')).toBe(0);
  });
  it('인쇄 안내 글자에 계정 꼴이 이상해도 style 을 깨지 않는다', () => {
    const out = guardTeamPitchPage(PAGE, { loginId: 'x"}</style><script>1</script>', ip: OUTSIDE, at, signalUrl: SIG });
    expect(out.match(/<\/style>/g)).toHaveLength(1);
    expect(out.match(/<script>/g)).toHaveLength(1);
  });
});

describe('라우트 — 메뉴 · 주소 · 페이지', () => {
  const user = (loginId: string, companyId: string | null = CO) => ({ 'x-test-user': JSON.stringify({ userId: `u-${loginId}`, userType: 'company_user', loginId, companyId }) });
  const open = async (loginId: string) => fetch(`${base}/api/team-pitch/open`, { method: 'POST', headers: user(loginId) });

  it('로그인 없음 = 401 · 안 켠 업체 = 메뉴 false · 주소 403', async () => {
    expect((await fetch(`${base}/api/team-pitch/menu`)).status).toBe(401);
    expect(await (await fetch(`${base}/api/team-pitch/menu`, { headers: user('kim') })).json()).toEqual({ visible: false });
    expect((await open('kim')).status).toBe(403);
  });
  it('켠 업체 = 메뉴 true → 주소 → 페이지(워터마크 · 응답 정책 · 열람 기록) · 같은 주소 두 번째 = 내용 없이 다시 여는 화면(★1228)', async () => {
    await setTeamPitchCompany(CO, true, by);
    expect(await (await fetch(`${base}/api/team-pitch/menu`, { headers: user('kim') })).json()).toEqual({ visible: true });
    const { url } = await (await open('kim')).json();
    expect(url).toMatch(/^\/api\/team-pitch\/view\/[\w-]+\.[\w-]+\.[\w-]+$/);
    expect((await fetch(`${base}${url}`, { method: 'HEAD' })).status).toBe(404); // HEAD 는 주소를 쓰지 않는다
    const r = await fetch(`${base}${url}`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(r.headers.get('cache-control')).toBe('no-store');
    const html = await r.text();
    expect(html).toContain('<p>제안</p>');
    expect(html).toContain('pointer-events:none');
    const again = await fetch(`${base}${url}`);
    expect(again.headers.get('content-security-policy')).toContain("connect-src 'self'");
    expect(await again.text()).toBe(TEAM_PITCH_REOPEN_PAGE);
    const a = h.audits.find((x) => x.action === TEAM_PITCH_OPEN_ACTION); // 내주기 전에 기록 = 응답이 오면 이미 있다
    expect(a.details).toMatchObject({ companyId: CO, company: '결온', loginId: 'kim', ip: '127.0.0.1', owner: '시험 회선', restricted: false, alerted: false });
    // ★1224 C209 페이지 안 기록 스크립트의 방문 번호 = 이 열람 기록의 번호 · 시도는 서명된 신호가 남기므로 여기서는 안 남긴다
    const config = JSON.parse(/var C=(\{[^\n]*?\}),t0=/.exec(html)![1]);
    expect(config).toEqual({ page: 'team-pitch', id: a.details.visit, tries: false });
    expect(a.details.visit).toMatch(/^[0-9a-f-]{36}$/);
    expect(h.sent).toHaveLength(0); // 다른 계정 = 기록만
  });
  it('★1228 다시 여는 화면 = 로그인한 브라우저면 새 주소로 바꿔 열기 · 로그인 없음 · 거절 · 되풀이 = 안내만 · 제안 내용 0', async () => {
    const js = /<script>([\s\S]*)<\/script>/.exec(TEAM_PITCH_REOPEN_PAGE)![1];
    const run = async (o: { token?: string | null; reply?: { status: number; body: any } | 'down'; tries?: string; noStore?: boolean }) => {
      const p = { textContent: '' }, calls: any[] = []; let went = '';
      const session: Record<string, string> = o.tries ? { hj_team_pitch_reopen: o.tries } : {};
      new Function('document', 'localStorage', 'sessionStorage', 'fetch', 'location', js)(
        { getElementById: () => p }, { getItem: () => o.token ?? null },
        { getItem: (k: string) => session[k] ?? null, setItem: (k: string, v: string) => { if (o.noStore) throw new Error('막힘'); session[k] = v; } },
        async (...a: any[]) => { calls.push(a); if (!o.reply || o.reply === 'down') throw new Error('down'); const r = o.reply; return { ok: r.status < 300, status: r.status, json: async () => r.body }; },
        { replace: (u: string) => { went = u; } },
      );
      await new Promise((r) => setTimeout(r, 5));
      return { say: p.textContent, calls, went, session };
    };
    const url = '/api/team-pitch/view/a.b.c';
    const ok = await run({ token: 'T', reply: { status: 200, body: { url } } });
    expect(ok).toMatchObject({ went: url, calls: [['/api/team-pitch/open', { method: 'POST', headers: { Authorization: 'Bearer T' } }]] });
    expect(ok.session.hj_team_pitch_reopen).toMatch(/^\d{13}$/);
    const LOGIN = '한줄로에 로그인한 뒤 「Team 한줄로」 메뉴를 다시 눌러 주세요.';
    expect(await run({ token: null })).toMatchObject({ say: LOGIN, calls: [], went: '' });
    expect(await run({ token: 'T', reply: { status: 401, body: { error: '만료' } } })).toMatchObject({ say: LOGIN, went: '' });
    expect(await run({ token: 'T', reply: { status: 403, body: { error: '지금은 이 페이지를 열 수 없습니다.' } } })).toMatchObject({ say: '지금은 이 페이지를 열 수 없습니다.', went: '' });
    expect(await run({ token: 'T', reply: { status: 200, body: { url: 'https://evil.example/' } } })).toMatchObject({ say: LOGIN, went: '' });
    expect((await run({ token: 'T', reply: 'down' })).say).toContain('새로고침');
    const now = Date.now();
    expect(await run({ token: 'T', reply: { status: 200, body: { url } }, tries: Array(5).fill(now).join(',') })).toMatchObject({ say: LOGIN, calls: [] });
    expect((await run({ token: 'T', reply: { status: 200, body: { url } }, tries: Array(5).fill(now - 30_000).join(',') })).went).toBe(url);
    expect(await run({ token: 'T', reply: { status: 200, body: { url } }, noStore: true })).toMatchObject({ say: LOGIN, calls: [] });
    expect(TEAM_PITCH_REOPEN_PAGE).not.toMatch(/<img|<video|data:|가격/);
  });
  it('열람 기록을 못 남기면 페이지를 내주지 않는다(503 · 본문 없음 · 문자 없음 · Codex 1R #2)', async () => {
    await setTeamPitchCompany(CO, true, by);
    await setTeamPitchExternal(true, by);
    process.env.WATCH_OFFICE_IPS = OFFICE; // 제한 계정 · 밖 · 외부 허용 = 문자 대상
    const { url } = await (await open('psy5868')).json();
    h.auditDown = true;
    const r = await fetch(`${base}${url}`);
    expect(r.status).toBe(503);
    expect(await r.text()).not.toContain('<p>제안</p>');
    expect(h.audits.some((x) => x.action === TEAM_PITCH_OPEN_ACTION)).toBe(false);
    expect(h.sent).toHaveLength(0);
  });
  it('제한 계정이 밖에서 = 메뉴 false · 주소 403(막힌 시도 기록 · 문자) · 사무실에선 보이고 열리며 문자 0 · 외부 허용으로 밖에서 열면 문자', async () => {
    await setTeamPitchCompany(CO, true, by);
    process.env.WATCH_OFFICE_IPS = OFFICE; // 시험 손님(127.0.0.1) = 밖
    expect(await (await fetch(`${base}/api/team-pitch/menu`, { headers: user('psy5868') })).json()).toEqual({ visible: false });
    expect((await open('psy5868')).status).toBe(403);
    await vi.waitFor(() => expect(h.sent).toHaveLength(1));
    expect(h.audits.find((a) => a.action === TEAM_PITCH_BLOCKED_ACTION).details).toMatchObject({ kind: 'outside', loginId: 'psy5868', restricted: true, office: false, alerted: true });
    expect(h.sent[0].title).toContain('사무실 밖에서 Team 제안 페이지를 열려 했습니다');
    h.sent = []; h.audits = [];
    process.env.WATCH_OFFICE_IPS = '127.0.0.1'; // 사무실
    const inOffice = await (await open('psy5868')).json();
    expect((await fetch(`${base}${inOffice.url}`)).status).toBe(200);
    expect(h.audits.some((a) => a.action === TEAM_PITCH_OPEN_ACTION)).toBe(true);
    expect(h.sent).toHaveLength(0);
    process.env.WATCH_OFFICE_IPS = OFFICE;
    await setTeamPitchExternal(true, by);
    const outside = await (await open('psy5868')).json();
    expect((await fetch(`${base}${outside.url}`)).status).toBe(200);
    await vi.waitFor(() => expect(h.sent).toHaveLength(1));
    expect(h.sent[0]).toMatchObject({ companyId: null, phones: ['01052958517'] });
  });
  it('주인 조회(느림) 중에 외부 허용을 끄면 그 요청도 안 열린다 · 열람 기록 없음 · 막힌 시도(사무실 밖) 기록 + 문자(Codex 2R #1 · ★1216 감시)', async () => {
    await setTeamPitchCompany(CO, true, by);
    await setTeamPitchExternal(true, by);
    process.env.WATCH_OFFICE_IPS = OFFICE; // 시험 손님(127.0.0.1) = 밖
    const { url } = await (await open('psy5868')).json();
    h.duringOwner = () => setTeamPitchExternal(false, by);
    const r = await fetch(`${base}${url}`);
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain('<p>제안</p>');
    expect(h.audits.some((x) => x.action === TEAM_PITCH_OPEN_ACTION)).toBe(false);
    expect(h.audits.find((x) => x.action === TEAM_PITCH_BLOCKED_ACTION).details).toMatchObject({ kind: 'outside', loginId: 'psy5868', externalAllow: false, alerted: true });
    expect(h.sent).toHaveLength(1);
  });
  it('주소를 받은 뒤 업체를 끄면 그 주소로도 안 열린다(막힌 시도 = 꺼진 업체 · 기록만) · 페이지 파일이 없으면 503', async () => {
    await setTeamPitchCompany(CO, true, by);
    const { url } = await (await open('kim')).json();
    await setTeamPitchCompany(CO, false, by);
    expect((await fetch(`${base}${url}`)).status).toBe(404);
    expect(h.audits.find((x) => x.action === TEAM_PITCH_BLOCKED_ACTION).details).toMatchObject({ kind: 'closed', loginId: 'kim', alerted: false });
    expect(h.sent).toHaveLength(0);
    await setTeamPitchCompany(CO, true, by);
    fs.rmSync(path.join(dir, TEAM_PITCH_FILE));
    expect((await open('kim')).status).toBe(503);
  });
  it('★1216 받은 주소를 다른 IP 에서 쓰면 = 404 · 막힌 시도(받은 IP · 연 IP) 기록 · 제한 계정이면 문자 · 본인은 그 주소로 연다', async () => {
    await setTeamPitchCompany(CO, true, by);
    await setTeamPitchExternal(true, by);
    process.env.WATCH_OFFICE_IPS = OFFICE;
    const { url } = await (await open('psy5868')).json();
    const r = await fetch(`${base}${url}`, { headers: { 'x-forwarded-for': '198.51.100.4' } });
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain('<p>제안</p>');
    await vi.waitFor(() => expect(h.sent).toHaveLength(1));
    expect(h.audits.find((a) => a.action === TEAM_PITCH_BLOCKED_ACTION).details).toMatchObject({ kind: 'other_ip', loginId: 'psy5868', ip: '198.51.100.4', issuedIp: '127.0.0.1', alerted: true });
    expect(h.sent[0]).toMatchObject({ companyId: null, phones: ['01052958517'] });
    expect(h.sent[0].details).toContain('받은 IP: 127.0.0.1');
    expect((await fetch(`${base}${url}`)).status).toBe(200);
  });
  it('★1216 다른 계정의 주소가 다른 IP 에서 쓰여도 = 기록만(문자 0)', async () => {
    await setTeamPitchCompany(CO, true, by);
    const { url } = await (await open('kim')).json();
    expect((await fetch(`${base}${url}`, { headers: { 'x-forwarded-for': '198.51.100.4' } })).status).toBe(404);
    await vi.waitFor(() => expect(h.audits.some((a) => a.action === TEAM_PITCH_BLOCKED_ACTION)).toBe(true));
    expect(h.audits.find((a) => a.action === TEAM_PITCH_BLOCKED_ACTION).details).toMatchObject({ kind: 'other_ip', loginId: 'kim', alerted: false });
    expect(h.sent).toHaveLength(0);
  });
  it('★1216 시도 신호 = 내준 페이지 안의 신호 신분으로만(열람 주소 · 열지 못한 주소 404 · Codex 2R #1) · 연 사람에게(로그인 없이 · 다른 계정과 무관 · 1R #2) · 정한 종류만 · 제한 계정이 10분에 3번이면 문자 한 번', async () => {
    await setTeamPitchCompany(CO, true, by);
    // 열지 못한 주소(다른 IP) = 신호 신분이 없다 · 그 열람 주소로 신호 = 404 · 기록 0
    const refused = (await (await open('kim')).json()).url;
    const r404 = await fetch(`${base}${refused}`, { headers: { 'x-forwarded-for': '198.51.100.4' } });
    expect(r404.status).toBe(404);
    expect(await r404.text()).not.toContain('/signal/');
    expect((await fetch(`${base}${refused}/signal/save`, { method: 'POST' })).status).toBe(404);
    expect(h.audits.some((a) => a.action === TEAM_PITCH_SIGNAL_ACTION)).toBe(false);
    const openPage = async (url: string) => {
      const html = await (await fetch(`${base}${url}`)).text();
      return JSON.parse(/U=("[^"]+");/.exec(html)![1]) as string;
    };
    const kim = await openPage((await (await open('kim')).json()).url);
    expect(kim).toMatch(/^\/api\/team-pitch\/view\/[\w-]+\.[\w-]+\.[\w-]+\/signal\/$/);
    const signal = (u: string, kind: string, headers: Record<string, string> = {}) => fetch(`${base}${u}${kind}`, { method: 'POST', headers });
    expect((await signal(kim, 'hack')).status).toBe(404);
    expect((await signal('/api/team-pitch/view/a.b.c/signal/', 'save')).status).toBe(404);
    expect((await signal(kim, 'save', user('psy5868'))).status).toBe(204); // 다른 계정으로 로그인한 탭에서 보내도 = 연 사람(kim)
    expect(h.audits.find((a) => a.action === TEAM_PITCH_SIGNAL_ACTION).details).toMatchObject({ kind: 'save', loginId: 'kim', company: '결온', issuedIp: '127.0.0.1', alerted: false });
    for (const k of ['contextmenu', 'print']) expect((await signal(kim, k)).status).toBe(204);
    expect(h.audits.filter((a) => a.action === TEAM_PITCH_SIGNAL_ACTION)).toHaveLength(3);
    const opened = h.audits.find((a) => a.action === TEAM_PITCH_OPEN_ACTION).details.visit;   // ★1224 C209 시도 = 그 열람 줄에 붙는다
    expect(h.audits.filter((a) => a.action === TEAM_PITCH_SIGNAL_ACTION).map((a) => a.details.visit)).toEqual([opened, opened, opened]);
    expect(h.sent).toHaveLength(0); // 다른 계정 = 기록만
    h.audits = [];
    process.env.WATCH_OFFICE_IPS = '127.0.0.1';
    const psy = await openPage((await (await open('psy5868')).json()).url);
    for (const k of ['copy', 'save']) expect((await signal(psy, k)).status).toBe(204);
    expect(h.audits.filter((a) => a.action === TEAM_PITCH_SIGNAL_ACTION)).toHaveLength(2);
    expect(h.sent).toHaveLength(0);
    expect((await signal(psy, 'print', { 'x-forwarded-for': '198.51.100.4' })).status).toBe(204); // 로그아웃 · 다른 곳에서도 = 연 사람
    expect(h.audits.filter((a) => a.action === TEAM_PITCH_SIGNAL_ACTION).at(-1).details).toMatchObject({ loginId: 'psy5868', ip: '198.51.100.4', issuedIp: '127.0.0.1' });
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0].title).toContain('저장, 복사, 인쇄 시도가 되풀이됐습니다');
  });
  it('★1216 회사 이름을 못 읽어도 막힌 시도는 빈 이름으로 기록하고 문자도 보낸다(Codex 1R #1)', async () => {
    await setTeamPitchCompany(CO, true, by);
    await setTeamPitchExternal(true, by);
    process.env.WATCH_OFFICE_IPS = OFFICE;
    const { url } = await (await open('psy5868')).json();
    vi.mocked(query).mockRejectedValueOnce(new Error('db busy'));
    expect((await fetch(`${base}${url}`, { headers: { 'x-forwarded-for': '198.51.100.4' } })).status).toBe(404);
    expect(h.audits.find((a) => a.action === TEAM_PITCH_BLOCKED_ACTION).details).toMatchObject({ kind: 'other_ip', company: '', companyId: CO, loginId: 'psy5868', alerted: true });
    expect(h.sent).toHaveLength(1);
  });
  it('★1224 C209 제안 감시(/watch) = ceo 만 · 다른 슈퍼관리자 · 고객사 계정 403 · 로그인 없음 401 · 막힌 요청은 기록을 읽지 않는다', async () => {
    const sa = (userId: string, userType = 'super_admin') => ({ 'x-test-user': JSON.stringify({ userId, userType, loginId: userId }) });
    const get = (headers?: Record<string, string>) => fetch(`${base}/api/admin/team-pitch/watch?days=30`, { headers });
    expect((await get()).status).toBe(401);
    expect((await get(sa('sa-suran'))).status).toBe(403);
    expect((await get(sa('sa-ceo', 'company_admin'))).status).toBe(403);
    expect(loadPitchWatch).not.toHaveBeenCalled();
    expect(loadPitchWatchHistory).not.toHaveBeenCalled();
    const ok = await get(sa('sa-ceo'));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
    expect(await ok.json()).toEqual({ success: true, days: 30, rows: [], truncated: false, history: [] });
    expect(loadPitchWatch).toHaveBeenCalledWith(30);
    vi.mocked(loadPitchWatch).mockRejectedValueOnce(Object.assign(new Error('column v.events does not exist'), { code: '42703' }));
    const pending = await get(sa('sa-ceo'));
    expect(pending.status).toBe(503);
    expect((await pending.json()).code).toBe('DB_MIGRATION_PENDING');
  });
  it('관리 문 = 감시 기록 권한(ceo)만 · 다른 슈퍼관리자 403 · 고객사 계정 403', async () => {
    const sa = (userId: string, userType = 'super_admin') => ({ 'x-test-user': JSON.stringify({ userId, userType, loginId: userId }) });
    expect((await fetch(`${base}/api/admin/team-pitch/settings`, { headers: sa('sa-other') })).status).toBe(403);
    expect((await fetch(`${base}/api/admin/team-pitch/settings`, { headers: sa('u-kim', 'company_admin') })).status).toBe(403);
    const put = await fetch(`${base}/api/admin/team-pitch/companies/${CO}`, { method: 'PUT', headers: { ...sa('sa-ceo'), 'content-type': 'application/json' }, body: JSON.stringify({ enabled: true }) });
    expect(await put.json()).toEqual({ enabled: true });
    const s = await (await fetch(`${base}/api/admin/team-pitch/settings`, { headers: sa('sa-ceo') })).json();
    expect(s).toMatchObject({ companyIds: [CO], externalAllow: false, restrictedIds: ['psy5868'] });
    expect(typeof s.pageUpdatedAt).toBe('string');
    const bad = await fetch(`${base}/api/admin/team-pitch/external`, { method: 'PUT', headers: { ...sa('sa-ceo'), 'content-type': 'application/json' }, body: JSON.stringify({ allow: 'yes' }) });
    expect(bad.status).toBe(400);
  });
  it('★1229 C217 켜고 끄기 계정(suran) = 업체 켜기 · 끄기만 · 켠 업체 id 만 받는다 · 외부 IP 허용 · 열람 기록 403', async () => {
    const suran = { 'x-test-user': JSON.stringify({ userId: 'sa-suran', userType: 'super_admin', loginId: 'sa-suran' }), 'content-type': 'application/json' };
    const url = (p: string) => `${base}/api/admin/team-pitch${p}`;
    const put = (enabled: boolean) => fetch(url(`/companies/${CO}`), { method: 'PUT', headers: suran, body: JSON.stringify({ enabled }) });
    expect(await (await put(true)).json()).toEqual({ enabled: true });
    expect(await (await fetch(url('/settings'), { headers: suran })).json()).toEqual({ watcher: false, companyIds: [CO] });
    expect(await (await put(false)).json()).toEqual({ enabled: false });
    expect(await (await fetch(url('/settings'), { headers: suran })).json()).toEqual({ watcher: false, companyIds: [] });
    expect((await fetch(url('/external'), { method: 'PUT', headers: suran, body: JSON.stringify({ allow: true }) })).status).toBe(403);
    expect((await fetch(url('/watch'), { headers: suran })).status).toBe(403);
    expect((await readTeamPitchSettings()).externalAllow).toBe(false);
  });
  it('★1229 C217 권한 = 감시와 다른 축(기본 ceo · suran) · 지원팀원 등급은 막는다', () => {
    const src = fs.readFileSync(path.join(__dirname, '../audit-log.ts'), 'utf8');
    expect(src).toContain("'TEAM_PITCH_SWITCH_IDS', 'ceo,suran', 'team-pitch-switch', 'teamPitchSwitch'");
    expect(PERMISSION_MATRIX.find((r) => r.key === 'teamPitchSwitch')?.levels).toEqual({ super: 'RW', lead: 'RW', support: 'NONE' });
  });
});
