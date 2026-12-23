// replaces: none
/**
 * ★ 2026-12-03 맞춤 제안 주소 열람 기록 — 실 PostgreSQL 판(설계서 docs/2026-12-03-pitch-template-design.md §10 · 원장 C174-DDL-1)
 *   원장 블록 C145-DDL-2(방문 표) · C174-DDL-1(본 쪽 칸)을 글자 그대로 돌린다.
 *   0. C174-DDL-1 전 = JBN 신호 · 불러오기 그대로 · 제안 페이지 신호 = 42703(경로는 503)
 *   1. 뒤 = 본 쪽은 가장 멀리 간 값만 남음 · 불러오기에 본 쪽 · JBN 행은 본 쪽 없음
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomUUID } from 'crypto';
import { pool, query } from '../../config/database';
import { ledgerBlockSql } from './pg/global-setup';
import { recordVisitStart, recordVisitBeat, loadPublicVisits, parseVisitBeat, pitchVisitPage } from '../public-visits';

const PITCH = pitchVisitPage('abcdef12');
const meta = { ip: '203.0.113.7', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', loginId: null, userType: null };
const start = async (page: string) => {
  const id = randomUUID();
  const browserKey = randomUUID();
  await recordVisitStart({ id, page: page as any, browserKey, src: null, referrerHost: null }, meta);
  return { id, browserKey };
};
const beat = (v: { id: string; browserKey: string }, page: string, maxSlide?: unknown) =>
  recordVisitBeat(parseVisitBeat({ id: v.id, browserKey: v.browserKey, page, seconds: 5, maxSlide })!);
const none = async () => new Map();

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C145-DDL-2'));
  // 원장 C174-DDL-1 이 닫혀(§2) 사본에 칸이 있어도 이 시험은 DDL 전부터 본다(이 파일 사본 안에서만 · Codex 정제 2R #1)
  await pool.query(`ALTER TABLE public_page_visits DROP COLUMN IF EXISTS max_slide`);
});

describe('0. 본 쪽 칸 전(C174-DDL-1 전)', () => {
  it('JBN 신호 · 불러오기 = 그대로 돈다 · 제안 페이지 신호(쪽 있음) = 42703 · 쪽 없는 신호 = 돈다', async () => {
    const j = await start('jbn');
    await beat(j, 'jbn', 4);
    expect((await query(`SELECT visible_seconds FROM public_page_visits WHERE id = $1`, [j.id])).rows[0].visible_seconds).toBeGreaterThan(0);
    const out = await loadPublicVisits('jbn', 7, none);
    expect(out.rows.find((r) => r.id === j.id)?.maxSlide).toBeNull();
    const p = await start(PITCH);
    await expect(beat(p, PITCH, 3)).rejects.toMatchObject({ code: '42703' });
    await beat(p, PITCH, 'x'); // 쪽 꼴이 틀림 = 옛 SQL
    await expect(loadPublicVisits(PITCH, 7, none)).rejects.toMatchObject({ code: '42703' });
  });
});

describe('1. 본 쪽 칸 뒤', () => {
  beforeAll(async () => {
    await pool.query(ledgerBlockSql('C174-DDL-1'));
    await pool.query(ledgerBlockSql('C205-DDL-1')); // ★1223 맞춤 제안 주소 불러오기가 쪽별 칸도 읽는다
  });
  it('본 쪽 = 가장 멀리 간 값만(3 → 1 → 9 = 9) · 불러오기 maxSlide · JBN 행 = null', async () => {
    const p = await start(PITCH);
    await beat(p, PITCH, 3);
    await beat(p, PITCH, 1);
    expect((await query(`SELECT max_slide FROM public_page_visits WHERE id = $1`, [p.id])).rows[0].max_slide).toBe(3);
    await beat(p, PITCH, 9);
    const out = await loadPublicVisits(PITCH, 7, none);
    expect(out.rows.find((r) => r.id === p.id)?.maxSlide).toBe(9);
    expect(out.summary.visits).toBeGreaterThanOrEqual(1);
    const j = await start('jbn');
    await beat(j, 'jbn', 5);
    expect((await query(`SELECT max_slide FROM public_page_visits WHERE id = $1`, [j.id])).rows[0].max_slide).toBeNull();
    expect((await loadPublicVisits('jbn', 7, none)).rows.find((r) => r.id === j.id)?.maxSlide).toBeNull();
  });
  it('다른 제안 페이지 · JBN 기록은 그 페이지 상세이력에 섞이지 않는다', async () => {
    const other = await start(pitchVisitPage('12345678'));
    await beat(other, pitchVisitPage('12345678'), 2);
    const ids = (await loadPublicVisits(PITCH, 7, none)).rows.map((r) => r.id);
    expect(ids).not.toContain(other.id);
  });
});
