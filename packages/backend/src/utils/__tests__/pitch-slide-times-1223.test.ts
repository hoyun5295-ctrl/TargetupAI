// replaces: none
/**
 * ★ 2026-12-23 C205 맞춤 제안 주소 상세이력 — 쪽별 머문 시간 · 회선 주인 · 자동 접속 표시(설계서 docs/2026-12-03-pitch-template-design.md §11)
 *   ① 신호 꼴 · SQL 갈래(JBN = 새 칸 글자 0 · ★1224 C209 부터 Team 제안 페이지도 쪽별) ② 해외 회선 이름 ③ 넘기기 스크립트가 지금 쪽을 적는다
 *   스크립트가 실제로 보내는 값 = pitch-watch-1224.test.ts
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
const h = vi.hoisted(() => ({ sql: [] as Array<{ text: string; params: unknown[] }> }));
vi.mock('../../config/database', () => ({
  query: vi.fn(async (text: string, params: unknown[] = []) => { h.sql.push({ text, params }); return { rows: [], rowCount: 0 }; }),
  pool: { query: vi.fn(async () => ({ rows: [] })), connect: vi.fn() },
}));
import { parseVisitBeat, recordVisitBeat, pitchVisitPage, TEAM_PITCH_VISIT_PAGE } from '../public-visits';
import { parseOverseasWhois } from '../watch-alert';
import fs from 'fs';
import path from 'path';

beforeEach(() => { h.sql = []; });
const ID = '6f1c2a3b-4d5e-4f60-8a71-b2c3d4e5f607';
const BK = '0a1b2c3d-4e5f-4a6b-9c7d-8e9fa0b1c2d3';
const PITCH = pitchVisitPage('abcdef12');
const beat = (page: string, slides: unknown, maxSlide: unknown = 2) => parseVisitBeat({ id: ID, browserKey: BK, page, seconds: 10, maxSlide, slides });

describe('① 신호 · SQL 갈래', () => {
  it('쪽별 시간 = 제안 페이지만(맞춤 · Team) · 0 이상 정수 64칸까지 · 꼴이 틀리면 그 칸만 버리고 머문 시간 · 본 쪽은 받는다', () => {
    expect(beat(PITCH, [3, 0, 7])?.slides).toEqual([3, 0, 7]);
    for (const bad of [[], [1.5], [-1], ['3'], [null], [21601], 'x', { 0: 1 }, undefined, Array(65).fill(0)]) {
      expect(beat(PITCH, bad), JSON.stringify(bad)).toMatchObject({ seconds: 10, maxSlide: 2, slides: null });
    }
    expect(beat('jbn', [3])?.slides).toBeNull();
    expect(beat(TEAM_PITCH_VISIT_PAGE, [3])?.slides).toEqual([3]);
  });
  it('쓰기 SQL = 쪽별이 있을 때만 slide_seconds · 인자 8 = 쪽별 · 9 = 합 · 없으면 옛 SQL(인자 7 · 6)', async () => {
    await recordVisitBeat(beat(PITCH, [3, 0, 7])!);
    expect(h.sql[0].text).toContain('slide_seconds = CASE');
    expect(h.sql[0].params.slice(6)).toEqual([2, [3, 0, 7], 10]);
    for (const [v, n] of [[beat(PITCH, 'x'), 7], [beat(TEAM_PITCH_VISIT_PAGE, 'x'), 7], [beat('jbn', [3]), 6]] as const) {
      h.sql = [];
      await recordVisitBeat(v!);
      expect(h.sql[0].text).not.toContain('slide_seconds');
      expect(h.sql[0].params).toHaveLength(n);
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

describe('③ 발급본의 넘기기 스크립트', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../pitch-template.ts'), 'utf8');
  it('넘기기 스크립트가 지금 쪽을 적는다(60% 판정 뒤 · 본 쪽과 같은 자리)', () => {
    expect(src).toMatch(/intersectionRatio >= 0\.6\)\) return;[\s\S]{0,400}deck\.dataset\.max = i;\n\s*deck\.dataset\.cur = i;/);
  });
});
