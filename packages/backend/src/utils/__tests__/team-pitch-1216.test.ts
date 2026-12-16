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
const h = vi.hoisted(() => ({ sent: [] as any[], audits: [] as any[], viewers: new Set<string>(['sa-ceo']), auditDown: false, duringOwner: null as null | (() => Promise<unknown>) }));
vi.mock('../system-alert', () => ({ sendSystemAlert: vi.fn(async (p: any) => { h.sent.push(p); return 1; }) }));
vi.mock('../audit-log', async (orig) => ({
  ...(await orig<typeof import('../audit-log')>()),
  recordAuditLog: vi.fn(async (a: any) => { h.audits.push(a); }),
  recordAuditLogStrict: vi.fn(async (a: any) => { if (h.auditDown) throw new Error('db down'); h.audits.push(a); }),
  isWatchLogViewer: vi.fn(async (id: string) => h.viewers.has(id)),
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
import {
  teamPitchAccess, issueTeamPitchTicket, takeTeamPitchTicket, watermarkTeamPitch, readTeamPitchSettings, setTeamPitchCompany, setTeamPitchExternal,
  isTeamPitchRestricted, TEAM_PITCH_TICKET_MS, TEAM_PITCH_FILE, TEAM_PITCH_OPEN_ACTION,
} from '../team-pitch';
import { teamPitchViewRoutes, teamPitchUserRoutes, teamPitchAdminRoutes } from '../../routes/team-pitch';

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
  it('받은 IP 에서 한 번만 · 다른 IP 의 시도는 주소를 지우지 않는다', () => {
    const tok = issueTeamPitchTicket({ ...t, ip: `::ffff:${OUTSIDE}` });
    expect(tok).toMatch(/^[a-f0-9]{32}$/);
    expect(takeTeamPitchTicket(tok, OFFICE)).toBeNull();
    expect(takeTeamPitchTicket(tok, OUTSIDE)).toMatchObject({ loginId: 'kim', ip: OUTSIDE });
    expect(takeTeamPitchTicket(tok, OUTSIDE)).toBeNull();
  });
  it('1분이 지나면 안 열린다 · 꼴이 다른 주소는 안 열린다', () => {
    const now = Date.now();
    const tok = issueTeamPitchTicket({ ...t, ip: OUTSIDE }, now);
    expect(takeTeamPitchTicket(tok, OUTSIDE, now + TEAM_PITCH_TICKET_MS)).toBeNull();
    for (const bad of ['', 'x', tok.toUpperCase(), `${tok}0`, null, undefined, 1]) expect(takeTeamPitchTicket(bad as any, OUTSIDE)).toBeNull();
  });
});

describe('워터마크', () => {
  it('계정 · 시각 · IP 를 body 끝에 · 글자는 이스케이프', () => {
    const out = watermarkTeamPitch(PAGE, { loginId: 'a"<b>&\'', ip: `::ffff:${OUTSIDE}`, at: new Date('2026-12-16T06:20:00Z') });
    expect(out.indexOf('pointer-events:none')).toBeLessThan(out.lastIndexOf('</body>'));
    const svg = decodeURIComponent(/svg\+xml,([^&]+)&quot;/.exec(out)![1]);
    expect(svg).toContain(`a&quot;&lt;b&gt;&amp;&apos;   12-16 15:20   ${OUTSIDE}`);
    expect(out).not.toContain('<b>&');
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
  it('켠 업체 = 메뉴 true → 주소 → 페이지(워터마크 · 응답 정책 · 열람 기록) · 같은 주소 두 번째 = 404', async () => {
    await setTeamPitchCompany(CO, true, by);
    expect(await (await fetch(`${base}/api/team-pitch/menu`, { headers: user('kim') })).json()).toEqual({ visible: true });
    const { url } = await (await open('kim')).json();
    expect(url).toMatch(/^\/api\/team-pitch\/view\/[a-f0-9]{32}$/);
    expect((await fetch(`${base}${url}`, { method: 'HEAD' })).status).toBe(404); // HEAD 는 주소를 쓰지 않는다
    const r = await fetch(`${base}${url}`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(r.headers.get('cache-control')).toBe('no-store');
    const html = await r.text();
    expect(html).toContain('<p>제안</p>');
    expect(html).toContain('pointer-events:none');
    expect((await fetch(`${base}${url}`)).status).toBe(404);
    const a = h.audits.find((x) => x.action === TEAM_PITCH_OPEN_ACTION); // 내주기 전에 기록 = 응답이 오면 이미 있다
    expect(a.details).toMatchObject({ companyId: CO, company: '결온', loginId: 'kim', ip: '127.0.0.1', owner: '시험 회선', restricted: false, alerted: false });
    expect(h.sent).toHaveLength(0); // 다른 계정 = 기록만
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
  it('제한 계정이 밖에서 = 메뉴 false · 주소 403 · 사무실에선 보이고 열리며 문자 0 · 외부 허용으로 밖에서 열면 문자', async () => {
    await setTeamPitchCompany(CO, true, by);
    process.env.WATCH_OFFICE_IPS = OFFICE; // 시험 손님(127.0.0.1) = 밖
    expect(await (await fetch(`${base}/api/team-pitch/menu`, { headers: user('psy5868') })).json()).toEqual({ visible: false });
    expect((await open('psy5868')).status).toBe(403);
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
  it('주인 조회(느림) 중에 외부 허용을 끄면 그 요청도 안 열린다 · 기록 · 문자 없음(Codex 2R #1)', async () => {
    await setTeamPitchCompany(CO, true, by);
    await setTeamPitchExternal(true, by);
    process.env.WATCH_OFFICE_IPS = OFFICE; // 시험 손님(127.0.0.1) = 밖
    const { url } = await (await open('psy5868')).json();
    h.duringOwner = () => setTeamPitchExternal(false, by);
    const r = await fetch(`${base}${url}`);
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain('<p>제안</p>');
    expect(h.audits.some((x) => x.action === TEAM_PITCH_OPEN_ACTION)).toBe(false);
    expect(h.sent).toHaveLength(0);
  });
  it('주소를 받은 뒤 업체를 끄면 그 주소로도 안 열린다 · 페이지 파일이 없으면 503', async () => {
    await setTeamPitchCompany(CO, true, by);
    const { url } = await (await open('kim')).json();
    await setTeamPitchCompany(CO, false, by);
    expect((await fetch(`${base}${url}`)).status).toBe(404);
    await setTeamPitchCompany(CO, true, by);
    fs.rmSync(path.join(dir, TEAM_PITCH_FILE));
    expect((await open('kim')).status).toBe(503);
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
});
