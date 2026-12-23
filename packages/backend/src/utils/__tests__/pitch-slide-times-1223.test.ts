// replaces: none
/**
 * ★ 2026-12-23 C205 맞춤 제안 주소 상세이력 — 쪽별 머문 시간 · 회선 주인 · 자동 접속 표시(설계서 docs/2026-12-03-pitch-template-design.md §11)
 *   ① 신호 꼴 · SQL 갈래(JBN · Team 제안 페이지 = 새 칸 글자 0) ② 해외 회선 이름 ③ 발급본 스크립트가 실제로 보내는 값(가짜 화면 · 가짜 시계)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import vm from 'vm';
const h = vi.hoisted(() => ({ sql: [] as Array<{ text: string; params: unknown[] }> }));
vi.mock('../../config/database', () => ({
  query: vi.fn(async (text: string, params: unknown[] = []) => { h.sql.push({ text, params }); return { rows: [], rowCount: 0 }; }),
  pool: { query: vi.fn(async () => ({ rows: [] })), connect: vi.fn() },
}));
import { parseVisitBeat, recordVisitBeat, loadPublicVisits, pitchVisitPage, TEAM_PITCH_VISIT_PAGE } from '../public-visits';
import { parseOverseasWhois } from '../watch-alert';
import fs from 'fs';
import path from 'path';

beforeEach(() => { h.sql = []; });
const ID = '6f1c2a3b-4d5e-4f60-8a71-b2c3d4e5f607';
const BK = '0a1b2c3d-4e5f-4a6b-9c7d-8e9fa0b1c2d3';
const PITCH = pitchVisitPage('abcdef12');
const beat = (page: string, slides: unknown, maxSlide: unknown = 2) => parseVisitBeat({ id: ID, browserKey: BK, page, seconds: 10, maxSlide, slides });

describe('① 신호 · SQL 갈래', () => {
  it('쪽별 시간 = 맞춤 제안 주소만 · 0 이상 정수 64칸까지 · 꼴이 틀리면 그 칸만 버리고 머문 시간 · 본 쪽은 받는다', () => {
    expect(beat(PITCH, [3, 0, 7])?.slides).toEqual([3, 0, 7]);
    for (const bad of [[], [1.5], [-1], ['3'], [null], [21601], 'x', { 0: 1 }, undefined, Array(65).fill(0)]) {
      expect(beat(PITCH, bad), JSON.stringify(bad)).toMatchObject({ seconds: 10, maxSlide: 2, slides: null });
    }
    expect(beat('jbn', [3])?.slides).toBeNull();
    expect(beat(TEAM_PITCH_VISIT_PAGE, [3])?.slides).toBeNull();
  });
  it('쓰기 SQL = 쪽별이 있을 때만 slide_seconds · 인자 8 = 쪽별 · 9 = 합 · 없으면 옛 SQL(인자 7 · 6)', async () => {
    await recordVisitBeat(beat(PITCH, [3, 0, 7])!);
    expect(h.sql[0].text).toContain('slide_seconds = CASE');
    expect(h.sql[0].params.slice(6)).toEqual([2, [3, 0, 7], 10]);
    for (const [v, n] of [[beat(PITCH, 'x'), 7], [beat(TEAM_PITCH_VISIT_PAGE, [3]), 7], [beat('jbn', [3]), 6]] as const) {
      h.sql = [];
      await recordVisitBeat(v!);
      expect(h.sql[0].text).not.toContain('slide_seconds');
      expect(h.sql[0].params).toHaveLength(n);
    }
  });
  it('읽기 SQL = 맞춤 제안 주소만 쪽별 칸 · 0초를 뺀 평균 · JBN · Team 은 옛 글자', async () => {
    const text = async (page: any) => { h.sql = []; await loadPublicVisits(page, 7, async () => new Map()); return h.sql.map((s) => s.text).join('\n'); };
    const pitch = await text(PITCH);
    expect(pitch).toContain('w.slide_seconds');
    expect(pitch).toContain('AVG(visible_seconds) FILTER (WHERE visible_seconds > 0)');
    for (const page of ['jbn', TEAM_PITCH_VISIT_PAGE]) {
      const t = await text(page);
      expect(t, page).not.toMatch(/slide_seconds|settled|FILTER \(WHERE visible_seconds/);
      expect(t, page).toContain('COALESCE(ROUND(AVG(visible_seconds)), 0)::int');
    }
  });
});

describe('② 해외 회선 이름(KISA 가 돌려주는 해외 원장 글)', () => {
  it('ARIN · RIPE · APNIC 꼴에서 기관 이름과 나라', () => {
    expect(parseOverseasWhois('NetName:        AMAZON-2011L\nOrganization:   Amazon Technologies Inc. (AT-88-Z)\n\nOrgName:        Amazon Technologies Inc.\nCountry:        US\n'))
      .toEqual({ org: 'Amazon Technologies Inc.', country: 'US' });
    expect(parseOverseasWhois('netname:        RIPE-NCC\r\ndescr:          RIPE Network Coordination Centre\r\ndescr:          Amsterdam\r\ncountry:        NL\r\n'))
      .toEqual({ org: 'RIPE Network Coordination Centre', country: 'NL' });
    expect(parseOverseasWhois('netname:        APNIC-LABS\ndescr:          Resolver project\ncountry:        AU\norg-name:       APNIC Research and Development\n'))
      .toEqual({ org: 'APNIC Research and Development', country: 'AU' });
    expect(parseOverseasWhois('OrgName:\nCountry: US')).toBeNull();
    expect(parseOverseasWhois('')).toBeNull();
  });
});

describe('③ 발급본 스크립트가 보내는 값', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../pitch-template.ts'), 'utf8');
  const script = /const PITCH_VISIT_SCRIPT = String\.raw`([\s\S]*?)`;/.exec(src)![1];
  const open = () => {
    let now = 1_000_000;
    const on: Record<string, () => void> = {};
    const sent: any[] = [];
    let changed = () => {};
    let timer = () => {};
    const deck = { dataset: {} as Record<string, string> };
    const document = { visibilityState: 'visible', referrer: '', querySelector: () => deck, addEventListener: (t: string, f: () => void) => { on[t] = f; } };
    vm.runInNewContext(script, {
      location: { pathname: `/api/pitch/abcdef12${'0'.repeat(24)}`, host: 'hanjul.ai' }, document, URL,
      crypto: { randomUUID: () => ID }, localStorage: { getItem: () => null, setItem: () => {} }, Date: { now: () => now },
      MutationObserver: class { constructor(f: () => void) { changed = f; } observe() {} },
      fetch: (_u: string, o: any) => { sent.push(JSON.parse(o.body)); return Promise.resolve(); },
      addEventListener: (t: string, f: () => void) => { on[t] = f; }, setInterval: (f: () => void) => { timer = f; },
    });
    return {
      sent, wait: (ms: number) => { now += ms; }, beat: () => timer(), leave: () => on.pagehide(),
      go: (i: number) => { deck.dataset.cur = String(i); if (i > (Number(deck.dataset.max) || 0)) deck.dataset.max = String(i); changed(); },
      show: (v: boolean) => { document.visibilityState = v ? 'visible' : 'hidden'; on.visibilitychange(); },
    };
  };
  it('쪽을 옮기면 앞쪽 몫으로 · 돌아온 쪽은 이어서 더함 · 신호마다 지금까지 합 · 숨긴 동안은 안 셈', () => {
    const p = open();
    p.go(0); p.wait(5_000); p.go(1); p.wait(12_400); p.go(3); p.wait(2_600); p.beat();
    expect(p.sent.at(-1)).toMatchObject({ seconds: 20, maxSlide: 3, slides: [5, 12, 0, 2] });
    p.go(1); p.wait(4_000); p.show(false); p.wait(600_000); p.show(true); p.wait(3_000); p.leave();
    expect(p.sent.at(-1)).toMatchObject({ seconds: 3, maxSlide: 3, slides: [5, 19, 0, 2] });
  });
  it('떠날 때 남은 시간이 1초가 안 돼도 쪽별 초가 늘었으면 보낸다 · 바뀐 것이 없으면 안 보낸다', () => {
    const p = open();
    p.go(0); p.wait(10_200); p.go(1); p.wait(19_800); p.beat();
    expect(p.sent.at(-1).slides).toEqual([10, 19]);
    p.wait(300); p.leave();
    expect(p.sent.at(-1)).toMatchObject({ seconds: 0, slides: [10, 20] });
    const n = p.sent.length;
    p.wait(100); p.leave();
    expect(p.sent).toHaveLength(n);
  });
  it('화면을 켠 채 절전에 들어갔다 깨면 한 쪽에 60초까지만 더한다', () => {
    const p = open();
    p.go(0); p.wait(3_600_000); p.beat();
    expect(p.sent.at(-1).slides).toEqual([60]);
  });
  it('넘기기 스크립트가 지금 쪽을 적는다(60% 판정 뒤 · 본 쪽과 같은 자리)', () => {
    expect(src).toMatch(/intersectionRatio >= 0\.6\)\) return;[\s\S]{0,400}deck\.dataset\.max = i;\n\s*deck\.dataset\.cur = i;/);
  });
});
