/**
 * ★ 2026-12-02 (Harold) 임시 공개 페이지 열람 감시 — 「페이지를 별도로 만들어서 열어줬다가 · 접속감시 · 임시로 올려서」.
 *   영업 자료를 긴 주소 하나로 잠깐 연다 · 열릴 때마다 대표 번호로만 문자 + 기록 · 파일을 지우면 그 즉시 닫힌다 · 올린 지 48시간 뒤 스스로 닫힌다.
 *   기대값 = 설계에서 정한 값(48시간 · 30분 · 대표 번호) · 브라우저 원문은 실제 꼴 그대로.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import http, { type Server } from 'http';

const h = vi.hoisted(() => ({ sent: [] as any[], audits: [] as any[], alertFails: false, alertCount: 1, strictFails: false, already: new Set<string>() }));
vi.mock('../system-alert', () => ({
  sendSystemAlert: vi.fn(async (p: any) => { if (h.alertFails) throw new Error('문자 길 고장'); h.sent.push(p); if (h.alertCount > 0) h.already.add(p.dedupKey); return h.alertCount; }),
  wasSystemAlertSent: vi.fn(async (key: string) => h.already.has(key)),
}));
vi.mock('../audit-log', () => ({
  recordAuditLog: vi.fn(async (a: any) => { h.audits.push(a); }),
  recordAuditLogStrict: vi.fn(async (a: any) => { if (h.strictFails) throw new Error('저장 고장'); h.audits.push(a); }),
}));
vi.mock('../../config/database', () => ({ query: vi.fn(async () => ({ rows: [] })) }));

import express from 'express';
import { PITCH_NO_EXPIRY_MTIME, PITCH_TTL_MS, describeDevice, handlePitchOpen, pitchDir, pitchPageState, readPitchPage } from '../watch-alert';
import pitchPublicRouter from '../../routes/pitch-public';

const TOKEN = '0123456789abcdef0123456789abcdef';
const OTHER = 'fedcba9876543210fedcba9876543210';
const PAGE = '<!doctype html><html><head><title>시험 자료</title></head><body><script>1</script></body></html>';
const IP6 = '2001:db8::7'; // IPv4 가 아니면 주인 조회(바깥 통신)를 하지 않는다
let dir = '';

beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pitch-test-')); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); delete process.env.PITCH_DIR; });
beforeEach(() => {
  h.sent = []; h.audits = []; h.alertFails = false; h.alertCount = 1; h.strictFails = false; h.already.clear();
  delete process.env.WATCH_ALERT_PHONES;
  delete process.env.PITCH_REPLY_PHONES;
  process.env.PITCH_DIR = dir;
  for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, `${TOKEN}.html`), PAGE);
});

describe('무엇을 열어도 되는가', () => {
  it('폴더 기본값 = 저장소 밖 홈 폴더의 pitch-pages', () => {
    delete process.env.PITCH_DIR;
    expect(pitchDir()).toBe(path.join(os.homedir(), 'pitch-pages'));
  });
  it('32자 주소 + 그 이름의 파일이 있으면 내용을 준다', async () => {
    expect((await readPitchPage(TOKEN))?.toString('utf8')).toBe(PAGE);
  });
  it('파일이 없는 주소 · 꼴이 다른 주소 = 열지 않는다(폴더 밖으로 나가지 못한다)', async () => {
    fs.writeFileSync(path.join(dir, 'secret.html'), 'x');
    for (const t of [OTHER, TOKEN.toUpperCase(), TOKEN.slice(1), `${TOKEN}0`, `${TOKEN}.html`, 'secret', '../secret', `..%2F${TOKEN}`, '', null, undefined, 123, [TOKEN]]) {
      expect(await readPitchPage(t as any)).toBeNull();
    }
  });
  it('올린 지 48시간까지 열리고 그 뒤로는 스스로 닫힌다', async () => {
    const mtime = fs.statSync(path.join(dir, `${TOKEN}.html`)).mtimeMs;
    expect(PITCH_TTL_MS).toBe(48 * 3600 * 1000);
    expect(await readPitchPage(TOKEN, mtime + 48 * 3600 * 1000)).not.toBeNull();
    expect(await readPitchPage(TOKEN, mtime + 48 * 3600 * 1000 + 1)).toBeNull();
  });
  it('★1211 수정 시각 2100-01-01 = 기한 없음 · 지금도 10년 뒤도 열리고 상태 = 열림', async () => {
    fs.utimesSync(path.join(dir, `${TOKEN}.html`), PITCH_NO_EXPIRY_MTIME, PITCH_NO_EXPIRY_MTIME);
    expect(await readPitchPage(TOKEN)).not.toBeNull();
    expect(await readPitchPage(TOKEN, Date.now() + 10 * 365 * 24 * 3600 * 1000)).not.toBeNull();
    expect(await pitchPageState(TOKEN)).toBe('open');
  });
  it('같은 이름의 폴더는 페이지가 아니다', async () => {
    fs.mkdirSync(path.join(dir, `${OTHER}.html`));
    expect(await readPitchPage(OTHER)).toBeNull();
  });
});

describe('열렸을 때 = 대표 번호로만 문자 + 기록', () => {
  it('번호를 명시해서 보낸다(운영자 공용 번호로 넘어가지 않는다) · 같은 IP 는 30분에 한 번', async () => {
    await handlePitchOpen({ token: TOKEN, ip: IP6, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ companyId: null, phones: ['01052958517'], cooldownMs: 30 * 60 * 1000, dedupKey: `watch:pitch:01234567:${IP6}` });
    const body = [h.sent[0].title, ...h.sent[0].details].join('\n');
    expect(body).toContain('임시 공개 페이지가 열렸습니다');
    expect(body).toContain(`IP: ${IP6}`);
    expect(body).toContain('기기: 윈도우 PC');
  });
  it('★1230 C223 어느 회사 페이지인지 = 곁 파일의 회사 이름으로 시작한다 · 이름이 없으면 옛 글 그대로', async () => {
    const meta = path.join(dir, `${TOKEN}.meta.json`);
    fs.writeFileSync(meta, JSON.stringify({ company: ' 폴라초이스 ' }));
    await handlePitchOpen({ token: TOKEN, ip: IP6 });
    expect(h.sent[0].title).toMatch(/^(\[시간 외\] )?폴라초이스 제안 페이지가 열렸습니다\.$/);
    for (const bad of [JSON.stringify({ company: '' }), JSON.stringify({}), '{깨짐']) {
      fs.writeFileSync(meta, bad);
      await handlePitchOpen({ token: TOKEN, ip: IP6 });
      expect(h.sent.at(-1).title).toMatch(/^(\[시간 외\] )?임시 공개 페이지가 열렸습니다\.$/);
    }
  });
  it('번호를 비워 두면 아무에게도 안 간다(공용으로 새지 않는다)', async () => {
    process.env.WATCH_ALERT_PHONES = '';
    await handlePitchOpen({ token: TOKEN, ip: IP6 });
    expect(h.sent[0].phones).toEqual([]);
  });
  it('기록 = pitch_open · 주소 32자는 문자에도 기록에도 통째로 남기지 않는다(앞 8자만)', async () => {
    await handlePitchOpen({ token: TOKEN, ip: `::ffff:${IP6}`, userAgent: 'kakaotalk-scrap/1.0; +https://devtalk.kakao.com/t/scrap/33984' });
    expect(h.audits).toHaveLength(1);
    expect(h.audits[0]).toMatchObject({ action: 'pitch_open', targetType: 'pitch_page', details: { page: '01234567', ip: IP6, smsSent: true } });
    expect(h.audits[0].targetId ?? null).toBeNull(); // target_id 는 uuid 칸 — 주소를 넣으면 기록이 통째로 실패한다
    expect(JSON.stringify([h.sent, h.audits])).not.toContain(TOKEN);
  });
  it('문자 길이 고장 나도 던지지 않는다(페이지 응답을 막지 않는다)', async () => {
    h.alertFails = true;
    await expect(handlePitchOpen({ token: TOKEN, ip: IP6 })).resolves.toBeUndefined();
  });
});

describe('기기 한 줄 — 브라우저 원문 그대로의 꼴에서', () => {
  it('PC · 휴대폰 · 카카오톡 안 · 링크 미리보기 로봇', () => {
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('윈도우 PC');
    expect(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15')).toBe('맥');
    expect(describeDevice('Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1')).toBe('아이패드');
    expect(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK/25.9.0 (INAPP)')).toBe('아이폰 · 카카오톡 안');
    expect(describeDevice('Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe('안드로이드');
    expect(describeDevice('Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WorksMobile/4.2')).toBe('아이패드 · 네이버웍스 안');
    const kakao = describeDevice('kakaotalk-scrap/1.0; +https://devtalk.kakao.com/t/scrap/33984');
    expect(kakao).toContain('로봇(메신저 · 게시판에 붙은 주소를 따라옴)');
    expect(kakao).toContain('kakaotalk-scrap/1.0');
    expect(describeDevice('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)')).toMatch(/^로봇\(/);
    expect(describeDevice('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toMatch(/^로봇\(/);
    expect(describeDevice('curl/8.4.0')).toBe('curl/8.4.0'); // 모르는 꼴은 원문 앞머리 그대로
    expect(describeDevice('')).toBe('알 수 없음');
    expect(describeDevice(undefined)).toBe('알 수 없음');
  });
});

describe('주소 하나 — 열기 · 닫기 · 응답 정책', () => {
  let server: Server;
  let base = '';
  beforeAll(async () => {
    const app = express();
    app.set('trust proxy', 'loopback'); // 운영 app.ts 와 같은 설정
    app.use('/api/pitch', pitchPublicRouter);
    server = await new Promise<Server>((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/pitch`;
  });
  afterAll(() => new Promise<void>((done) => { server.close(() => done()); }));
  const open = (t: string) => fetch(`${base}/${t}`, { headers: { 'x-forwarded-for': IP6, 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } });

  /** 내준 페이지 = 올린 파일 + <head> 바로 뒤의 기록 스크립트 하나(★1224 C209) — 스크립트를 떼면 올린 파일 그대로 */
  const RECORDER_RE = /<script>\(function\(\)\{\s*var C=(\{[^\n]*?\}),t0=[\s\S]*?<\/script>/;
  it('있는 주소 = 올린 페이지 그대로 + 기록 스크립트 하나 + 문자 · 기록 한 번(nginx 가 넘긴 실제 출발지로) · 방문 번호 = 감사 기록의 번호 · 열 때마다 새 번호', async () => {
    const r = await open(TOKEN);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/html');
    const html = await r.text();
    expect(html.replace(RECORDER_RE, '')).toBe(PAGE);
    expect(html.startsWith('<!doctype html><html><head><script>')).toBe(true);
    const config = JSON.parse(RECORDER_RE.exec(html)![1]);
    expect(config).toEqual({ page: `pitch-${TOKEN.slice(0, 8)}`, id: expect.stringMatching(/^[0-9a-f-]{36}$/), tries: true });
    await vi.waitFor(() => expect(h.audits).toHaveLength(1));
    expect(h.sent).toHaveLength(1);
    expect(h.audits[0].details).toMatchObject({ ip: IP6, device: '맥' });
    expect(h.audits[0].req?.ip).toBe(IP6);
    expect(h.audits[0].details.visit).toBe(config.id);
    expect(JSON.parse(RECORDER_RE.exec(await (await open(TOKEN)).text())![1]).id).not.toBe(config.id);
    await vi.waitFor(() => expect(h.audits).toHaveLength(2));   // 둘째 열람의 처리까지 끝내고 넘어간다
  });
  it('응답 정책 = 저장 안 함 · 검색 로봇 금지 · 주소가 다른 사이트로 새지 않음 · 다른 사이트에 끼워 넣지 못함 · 통신은 같은 주소(열람 기록)만', async () => {
    const r = await open(TOKEN);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
    expect(r.headers.get('referrer-policy')).toBe('no-referrer');
    const csp = r.headers.get('content-security-policy') || '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("script-src 'unsafe-inline'"); // 발표 페이지의 넘기기 스크립트
    expect(csp).toContain('font-src data:');             // 안에 넣은 글꼴
    expect(csp).toContain('img-src data:');              // 안에 넣은 포스터
    expect(csp).toContain('media-src data:');            // ★1209 안에 넣은 예시 CF 영상
    expect(csp).not.toMatch(/media-src[^;]*(https?:|\*|'self')/); // 바깥 주소 영상 0
    expect(csp).toContain("connect-src 'self'");         // ★1203 열람 기록 신호(/api/public/visits) · 다른 곳 0
    expect(csp).not.toMatch(/connect-src[^;]*(https?:|\*)/);
    await vi.waitFor(() => expect(h.audits).toHaveLength(1));   // 열람 처리는 응답 뒤에 끝난다 — 다음 시험으로 넘어가지 않게
  });
  it('없는 주소 · 꼴이 다른 주소 = 404 · 문자도 기록도 없음', async () => {
    for (const t of [OTHER, 'abc', `${TOKEN}.html`]) expect((await open(t)).status).toBe(404);
    await new Promise((r) => setTimeout(r, 50));
    expect(h.sent).toHaveLength(0);
    expect(h.audits).toHaveLength(0);
  });
  it('머리말만 묻는 요청(HEAD)은 열람이 아니다 = 문자 · 기록 0 · 바로 뒤의 진짜 열람이 문자 · 기록을 남긴다(Codex 1R)', async () => {
    const head = await fetch(`${base}/${TOKEN}`, { method: 'HEAD', headers: { 'x-forwarded-for': IP6 } });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    await new Promise((r) => setTimeout(r, 50));
    expect(h.sent).toHaveLength(0);
    expect(h.audits).toHaveLength(0);
    expect((await open(TOKEN)).status).toBe(200);
    await vi.waitFor(() => expect(h.audits).toHaveLength(1));
    expect(h.sent).toHaveLength(1);
  });
  it('조건을 단 요청(If-None-Match)에도 언제나 본문과 200 = 본문 없이 끝나는 열람이 없다(Codex 2R)', async () => {
    // fetch 는 조건 머리말에 Cache-Control: no-cache 를 덧붙여 조건부 응답이 안 나온다 → 날것 요청으로 보낸다
    const r = await new Promise<{ status?: number; etag?: string; type?: string; body: string }>((ok, no) => {
      http.get(`${base}/${TOKEN}`, { headers: { 'x-forwarded-for': IP6, 'if-none-match': '*' } }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { body += c; });
        res.on('end', () => ok({ status: res.statusCode, etag: res.headers.etag, type: res.headers['content-type'], body }));
      }).on('error', no);
    });
    expect({ ...r, body: r.body.replace(RECORDER_RE, '') }).toEqual({ status: 200, etag: undefined, type: 'text/html; charset=utf-8', body: PAGE });
    await vi.waitFor(() => expect(h.audits).toHaveLength(1));
    expect(h.sent).toHaveLength(1);
  });
  it('★ 파일을 지우면 재시작 없이 그 즉시 닫힌다', async () => {
    expect((await open(TOKEN)).status).toBe(200);
    fs.rmSync(path.join(dir, `${TOKEN}.html`));
    const r = await open(TOKEN);
    expect(r.status).toBe(404);
    expect(await r.text()).not.toContain('시험 자료');
  });
});

describe('★1230 C223 만나기 요청 — POST /:token/reply', () => {
  let server: Server;
  let base = '';
  const VISIT = '6f1c2a3b-4d5e-4f60-8a71-b2c3d4e5f607';
  beforeAll(async () => {
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use('/api/pitch', pitchPublicRouter);
    server = await new Promise<Server>((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/pitch`;
  });
  afterAll(() => new Promise<void>((done) => { server.close(() => done()); }));
  let from = 0;
  /** 호출 상한이 IP 마다라 시험마다 다른 곳에서 보낸다 */
  const reply = async (body: unknown, o: { token?: string; ip?: string; raw?: string } = {}) => {
    const r = await fetch(`${base}/${o.token ?? TOKEN}/reply`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': o.ip ?? `198.51.100.${++from}`, 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }, body: o.raw ?? JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) as any };
  };
  const ok = { visit: VISIT, fix: ['text', 'color'], when: 'next_am' };

  it('저장 + 문자 = 성공 · 받는 곳 = 대표 + 영업 담당(설정) · 글 = 회사 · 고칠 곳 · 만날 때 · 누른 때 · IP 와 기기는 싣지 않는다', async () => {
    process.env.PITCH_REPLY_PHONES = '010-0000-0001, 010-0000-0002';
    fs.writeFileSync(path.join(dir, `${TOKEN}.meta.json`), JSON.stringify({ company: '폴라초이스' }));
    expect(await reply(ok, { ip: '203.0.113.7' })).toEqual({ status: 200, body: { success: true } });
    expect(h.audits).toHaveLength(1);
    expect(h.audits[0]).toMatchObject({ action: 'pitch_reply', targetType: 'pitch_page', details: { page: '01234567', visit: VISIT, fix: ['text', 'color'], when: 'next_am', ip: '203.0.113.7' } });
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({ companyId: null, title: '폴라초이스에서 만나기를 요청했습니다.', phones: ['01052958517', '01000000001', '01000000002'], adminHint: false });
    expect(h.sent[0].details).toEqual(['고칠 곳: 글, 색', '만날 때: 다음 주 오전', expect.stringMatching(/^누른 때: \d\d-\d\d \d\d:\d\d$/)]);
    const text = JSON.stringify([h.sent[0].title, h.sent[0].details, h.sent[0].action]);
    expect(text).not.toMatch(/203\.0\.113|기기|맥|IP/);
    expect(JSON.stringify([h.sent, h.audits.map((a) => a.details)])).not.toContain(TOKEN);
  });
  it('아무것도 안 골라도 받는다 · 영업 번호를 안 적었으면 대표에게만 · 회사 이름이 없으면 주소 앞 8자', async () => {
    expect((await reply({ visit: VISIT, fix: [] })).status).toBe(200);
    expect(h.sent[0].phones).toEqual(['01052958517']);
    expect(h.sent[0].title).toBe('제안 페이지(01234567)에서 만나기를 요청했습니다.');
    expect(h.sent[0].details.slice(0, 2)).toEqual(['고칠 곳: 고르지 않음', '만날 때: 고르지 않음']);
  });
  it('저장이 안 됐거나 문자가 한 통도 안 나갔으면 성공이라 하지 않는다 · 다시 누르면 다시 보낸다', async () => {
    h.strictFails = true;
    expect(await reply(ok)).toMatchObject({ status: 502, body: { success: false } });
    expect(h.sent).toHaveLength(0);                                            // 저장 전에는 문자도 안 간다
    h.strictFails = false; h.alertCount = 0;
    expect((await reply(ok)).status).toBe(502);
    h.alertFails = true;
    expect((await reply(ok)).status).toBe(502);
    h.alertFails = false; h.alertCount = 1;
    expect((await reply(ok)).status).toBe(200);
  });
  it('이미 나간 요청을 다시 보내거나(끊긴 답) 두 번 겹쳐 눌러도 문자는 한 통 · 답은 성공', async () => {
    expect((await Promise.all([reply(ok), reply(ok)])).map((r) => r.status)).toEqual([200, 200]);
    expect((await reply({ ...ok, when: 'later' })).status).toBe(200);
    expect(h.sent).toHaveLength(1);
    expect(h.audits).toHaveLength(1);
    expect((await reply({ ...ok, visit: '7f1c2a3b-4d5e-4f60-8a71-b2c3d4e5f607' })).status).toBe(200);   // 새로 연 화면 = 새 요청
    expect(h.sent).toHaveLength(2);
  });
  it('정한 값만 받는다 · 틀린 값 · 글자 · 깨진 본문 · 큰 본문 = 400 · 저장 0 · 문자 0', async () => {
    for (const bad of [{}, { ...ok, visit: 'x' }, { ...ok, fix: 'text' }, { ...ok, fix: ['text', '직접 쓴 글'] }, { ...ok, fix: ['text', 'text'] }, { ...ok, when: '내일' }, { ...ok, when: 3 }, null, []]) expect((await reply(bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await reply(null, { raw: '{깨짐' })).status).toBe(400);
    expect((await reply({ ...ok, memo: 'x'.repeat(5000) })).status).toBe(400);
    expect(h.audits).toHaveLength(0);
    expect(h.sent).toHaveLength(0);
  });
  it('닫힌 주소 · 없는 주소 = 404(까닭을 가르지 않는다) · 저장 0 · 문자 0', async () => {
    expect((await reply(ok, { token: OTHER })).status).toBe(404);
    expect((await reply(ok, { token: 'abc' })).status).toBe(404);
    const old = new Date(Date.now() - PITCH_TTL_MS - 1000);
    fs.utimesSync(path.join(dir, `${TOKEN}.html`), old, old);
    expect((await reply(ok)).status).toBe(404);
    expect(h.audits).toHaveLength(0);
    expect(h.sent).toHaveLength(0);
  });
  it('한 곳에서 10분에 10번까지', async () => {
    const got: number[] = [];
    for (let i = 0; i < 11; i++) got.push((await reply({}, { ip: '203.0.113.99' })).status);
    expect(got).toEqual([...Array(10).fill(400), 429]);
  });
});

describe('배선', () => {
  const back = (p: string) => fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');
  it('app.ts = helmet 앞에 마운트(뒤에 두면 페이지의 인라인 스크립트가 막혀 넘기기가 죽는다)', () => {
    const app = back('app.ts');
    const at = app.indexOf("app.use('/api/pitch', pitchPublicRoutes)");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(app.indexOf('app.use(helmet())'));
  });
  it('라우트는 판정 · 문자 · 기록을 CT 에 맡긴다(인라인 0) · 열람 처리는 기다리지 않는다', () => {
    const route = back('routes/pitch-public.ts');
    expect(route).toContain('readPitchPage(');
    expect(route).toContain('void handlePitchOpen(');
    expect(route).not.toMatch(/sendSystemAlert|recordAuditLog|fs\.|readFile/);
  });
});
