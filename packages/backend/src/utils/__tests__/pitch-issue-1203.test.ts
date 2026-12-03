/**
 * ★ 2026-12-03 업종 제안 페이지 — 임시 공개 주소 발급 · 닫기 · 다시 열기(설계서 docs/2026-12-03-pitch-template-design.md §3-4 · §6 파일 CT)
 *   페이지 = 파일 하나 `<32자>.html` · 상태 = 그 파일의 수정 시각 하나(닫힘 = 2000-01-01) · 공개 읽기(readPitchPage)는 그대로.
 *   기대값 = 설계에서 정한 값(48시간 · 닫힘 표시 시각 · 곁 파일 먼저 · HTML 마지막).
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

const h = vi.hoisted(() => ({ rows: [] as any[], sql: [] as any[] }));
vi.mock('../system-alert', () => ({ sendSystemAlert: vi.fn(async () => 1) }));
vi.mock('../audit-log', () => ({ recordAuditLog: vi.fn(async () => {}) }));
vi.mock('../../config/database', () => ({ query: vi.fn(async (sql: string, params: any[]) => { h.sql.push({ sql, params }); return { rows: h.rows }; }) }));

import {
  PITCH_TTL_MS, PITCH_CLOSED_MTIME, readPitchPage, publishPitchPage, setPitchPageOpen, pitchPageState, listPitchPages,
  pitchTokenOf, countPitchOpens, type PitchPageMeta,
} from '../watch-alert';

const META: PitchPageMeta = { template: 'beauty', company: '시험 화장품', draftId: 'd1', draftVersion: 'v1', issuedBy: 'u1', issuedAt: '2026-12-03T00:00:00.000Z' };
const HTML = '<!doctype html><html><body>시험 제안</body></html>';
let dir = '';
const files = () => fs.readdirSync(dir).sort();

beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pitch-issue-')); });
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); delete process.env.PITCH_DIR; });
beforeEach(() => {
  process.env.PITCH_DIR = dir;
  h.rows = []; h.sql = [];
  for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
});
afterEach(() => { vi.restoreAllMocks(); });

describe('발급 = 곁 파일 먼저 · HTML 마지막(공개 = HTML 이름 바꾸기 한 번)', () => {
  it('발급하면 32자 주소로 그 내용이 열리고 목록에 「열림」', async () => {
    const token = await publishPitchPage({ html: HTML, meta: META });
    expect(token).toMatch(/^[a-f0-9]{32}$/);
    expect((await readPitchPage(token))?.toString('utf8')).toBe(HTML);
    expect(files()).toEqual([`${token}.html`, `${token}.meta.json`]);
    const list = await listPitchPages();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ token, state: 'open', meta: META });
  });
  it('쓰는 순서 = 곁 파일 이름 바꾸기가 HTML 이름 바꾸기보다 먼저', async () => {
    const order: string[] = [];
    const real = fs.promises.rename.bind(fs.promises);
    vi.spyOn(fs.promises, 'rename').mockImplementation(async (a: any, b: any) => { order.push(path.basename(String(b))); return real(a, b); });
    const token = await publishPitchPage({ html: HTML, meta: META });
    expect(order).toEqual([`${token}.meta.json`, `${token}.html`]);
  });
  it('HTML 쓰기가 실패하면 = 던지고 · 공개 0 · 목록 제외 · 다시 열기도 공개 0 · 파일 생김 0 · 임시 파일 0', async () => {
    const real = fs.promises.rename.bind(fs.promises);
    vi.spyOn(fs.promises, 'rename').mockImplementation(async (a: any, b: any) => {
      if (String(b).endsWith('.html')) throw new Error('디스크 고장');
      return real(a, b);
    });
    await expect(publishPitchPage({ html: HTML, meta: META })).rejects.toThrow();
    vi.restoreAllMocks();
    const metaFile = files().find((f) => f.endsWith('.meta.json'))!;
    const token = metaFile.slice(0, 32);
    expect(await readPitchPage(token)).toBeNull();
    expect(await listPitchPages()).toEqual([]);
    expect(await setPitchPageOpen(token, true)).toBe('missing');
    expect(await readPitchPage(token)).toBeNull();
    expect(files()).toEqual([metaFile]);
  });
  it('곁 파일 · 임시 파일은 공개 읽기로 열리지 않는다', async () => {
    const token = await publishPitchPage({ html: HTML, meta: META });
    fs.writeFileSync(path.join(dir, `.${token}.abc.tmp`), HTML);
    for (const t of [`${token}.meta`, `${token}.meta.json`, `.${token}.abc`, `.${token}.abc.tmp`]) expect(await readPitchPage(t)).toBeNull();
    expect((await listPitchPages()).map((p) => p.token)).toEqual([token]);
  });
});

describe('닫기 · 다시 열기 = 수정 시각 하나(utimes 한 번)', () => {
  it('닫기 → 공개 null · 「닫힘」 / 다시 열기 → 같은 내용 · 새 48시간 · 「열림」', async () => {
    const token = await publishPitchPage({ html: HTML, meta: META });
    expect(await setPitchPageOpen(token, false)).toBe('closed');
    expect(await readPitchPage(token)).toBeNull();
    expect((await listPitchPages())[0].state).toBe('closed');
    const before = Date.now();
    expect(await setPitchPageOpen(token, true)).toBe('open');
    expect((await readPitchPage(token))?.toString('utf8')).toBe(HTML);
    expect(fs.statSync(path.join(dir, `${token}.html`)).mtimeMs).toBeGreaterThanOrEqual(before - 2000);
  });
  it('닫힘 표시 시각 = 2000-01-01 · 판정 경계 = 2001-01-01 미만 닫힘 · 48시간까지 열림 · 그 뒤 만료', async () => {
    expect(PITCH_CLOSED_MTIME.toISOString()).toBe('2000-01-01T00:00:00.000Z');
    const token = await publishPitchPage({ html: HTML, meta: META });
    const file = path.join(dir, `${token}.html`);
    const now = Date.parse('2026-12-03T00:00:00Z');
    fs.utimesSync(file, new Date(now), new Date(now));
    expect(await pitchPageState(token, now + PITCH_TTL_MS)).toBe('open');
    expect(await pitchPageState(token, now + PITCH_TTL_MS + 1)).toBe('expired');
    fs.utimesSync(file, new Date('2000-12-31T23:59:59Z'), new Date('2000-12-31T23:59:59Z'));
    expect(await pitchPageState(token, now)).toBe('closed');
    expect(await pitchPageState('0'.repeat(32), now)).toBe('missing');
    expect(await pitchPageState('../x', now)).toBe('missing');
  });
  it('만료 → 다시 열기 → 열림', async () => {
    const token = await publishPitchPage({ html: HTML, meta: META });
    const old = new Date(Date.now() - PITCH_TTL_MS - 3600_000);
    fs.utimesSync(path.join(dir, `${token}.html`), old, old);
    expect(await pitchPageState(token)).toBe('expired');
    expect(await readPitchPage(token)).toBeNull();
    expect(await setPitchPageOpen(token, true)).toBe('open');
    expect(await readPitchPage(token)).not.toBeNull();
  });
  it('시각 갱신이 실패하면 상태 그대로 · 돌려준 값 = 그대로의 상태(단계 성공 · 실패로 추측하지 않음)', async () => {
    const token = await publishPitchPage({ html: HTML, meta: META });
    await setPitchPageOpen(token, false);
    vi.spyOn(fs.promises, 'utimes').mockRejectedValue(new Error('디스크 고장'));
    expect(await setPitchPageOpen(token, true)).toBe('closed');
    vi.restoreAllMocks();
    expect(await readPitchPage(token)).toBeNull();
  });
  it('엇갈린 요청 = 최종 상태가 마지막 utimes 의 상태 · 발급된 주소가 「missing」으로 판정되는 순서 0', async () => {
    const token = await publishPitchPage({ html: HTML, meta: META });
    for (let i = 0; i < 20; i++) {
      const results = await Promise.all([setPitchPageOpen(token, i % 2 === 0), setPitchPageOpen(token, i % 2 !== 0), pitchPageState(token)]);
      for (const r of results) expect(['open', 'closed']).toContain(r);
      const final = await pitchPageState(token);
      expect(['open', 'closed']).toContain(final);
      expect((await readPitchPage(token)) !== null).toBe(final === 'open');
    }
    await Promise.all([setPitchPageOpen(token, true), setPitchPageOpen(token, true)]);
    expect(await pitchPageState(token)).toBe('open');
  });
});

describe('주소 앞 8자 → 주소(목록 · 닫기 · 다시 열기가 쓰는 이름) · 열람 수', () => {
  it('앞 8자가 하나의 발급과 맞을 때만 주소를 준다 · 꼴이 다르면 null', async () => {
    const token = await publishPitchPage({ html: HTML, meta: META });
    expect(await pitchTokenOf(token.slice(0, 8))).toBe(token);
    expect(await pitchTokenOf(token.slice(0, 7))).toBeNull();
    expect(await pitchTokenOf('zzzzzzzz')).toBeNull();
    expect(await pitchTokenOf(token)).toBeNull();
  });
  it('앞 8자가 겹치는 발급이 둘이면 null(어느 것인지 모른다)', async () => {
    const a = 'abcdef01' + '0'.repeat(24);
    const b = 'abcdef01' + '1'.repeat(24);
    for (const t of [a, b]) {
      fs.writeFileSync(path.join(dir, `${t}.meta.json`), JSON.stringify(META));
      fs.writeFileSync(path.join(dir, `${t}.html`), HTML);
    }
    expect(await pitchTokenOf('abcdef01')).toBeNull();
  });
  it('열람 수 = audit_logs pitch_open 의 details.page 별 건수 · 앞 8자만 묻는다', async () => {
    h.rows = [{ page: 'abcdef01', n: 3 }];
    const m = await countPitchOpens(['abcdef01', 'bad page']);
    expect(m.get('abcdef01')).toBe(3);
    expect(h.sql).toHaveLength(1);
    expect(h.sql[0].sql).toMatch(/action = 'pitch_open'/);
    expect(h.sql[0].params[0]).toEqual(['abcdef01']);
    expect((await countPitchOpens([])).size).toBe(0);
  });
});
