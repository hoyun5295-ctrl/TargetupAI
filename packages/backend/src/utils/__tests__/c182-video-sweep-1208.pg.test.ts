// replaces: none
/**
 * ★ 1208 C182 쓸기(sweepVideoCf) — 실 PostgreSQL 판(설계서 docs/2026-12-08-c182-video-studio-design.md §2-4 · §8 ⑤)
 *   once 시안 원본은 완성 자식이 읽는다 → 저장 8일 지난 once 시안이라도 살아 있는 완성 자식이 있으면 쓸기 0 · 자식이 끝나면 쓸기 ·
 *   finalize 시안(엔진 갈래 없음 포함)은 살아 있는 자식이 있어도 8일에 쓸기 · 8일 안 시안 = 쓸기 0 · 실패 일 = 2일 뒤 쓸기.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
import crypto from 'crypto';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { sweepVideoCf } from '../video-cf-jobs';

// 표 = 덤프 사본 + 원장 C179-DDL-3(ai_video_jobs · 덤프 뒤 배포) · 같은 블록의 team_produce_attempts 줄은 그 표가 사본에 있을 때만
beforeAll(async () => {
  let sql = ledgerBlockSql('C179-DDL-3');
  if (!(await pool.query(`SELECT to_regclass('public.team_produce_attempts') AS t`)).rows[0].t) sql = sql.replace(/ALTER TABLE team_produce_attempts[^;]*;/, '');
  await pool.query(sql);
});

const CO = 'c1820000-0000-4000-8000-0000000000a1';
const CO2 = 'c1820000-0000-4000-8000-0000000000a2';
const id = (n: number) => `c1820000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ONCE = { engine: { model: 'fake/once', mode: 'once' } };
const FIN = { engine: { model: 'fake/fin', mode: 'finalize' } };

async function row(v: { id: string; company: string; stage: 'draft' | 'final'; state: string; parent?: string; endedDaysAgo: number | null; sc?: unknown }) {
  await insertMinimalRow(pool, 'ai_video_jobs', {
    id: v.id, company_id: v.company, stage: v.stage, state: v.state, parent_id: v.parent ?? null, attempt_key: crypto.randomUUID(), engine_corr_key: crypto.randomUUID(),
    submit_check: v.sc === undefined ? null : JSON.stringify(v.sc),
    ended_at: v.endedDaysAgo === null ? null : new Date(Date.now() - v.endedDaysAgo * 86_400_000),
  });
}

describe('쓸기 — 실 PG', () => {
  it('once 시안 = 살아 있는 완성 자식 동안만 미룸 · finalize 시안 · 실패 일은 그대로', async () => {
    await insertMinimalRow(pool, 'companies', { id: CO, company_name: '가나 상사', status: 'active' });
    await insertMinimalRow(pool, 'companies', { id: CO2, company_name: '다라 상사', status: 'active' });
    // 1 = once 9일 · 살아 있는 완성 자식(2) → 미룸
    await row({ id: id(1), company: CO, stage: 'draft', state: 'saved', endedDaysAgo: 9, sc: ONCE });
    await row({ id: id(2), company: CO, stage: 'final', state: 'finishing', parent: id(1), endedDaysAgo: null, sc: ONCE });
    // 3 = once 9일 · 완성 자식(4)이 끝남 → 쓸기
    await row({ id: id(3), company: CO, stage: 'draft', state: 'saved', endedDaysAgo: 9, sc: ONCE });
    await row({ id: id(4), company: CO, stage: 'final', state: 'saved', parent: id(3), endedDaysAgo: 8, sc: ONCE });
    // 5 = finalize 9일 · 살아 있는 완성 자식(6 · 다른 회사 = 회사당 살아 있는 일 하나) → 쓸기
    await row({ id: id(5), company: CO2, stage: 'draft', state: 'saved', endedDaysAgo: 9, sc: FIN });
    await row({ id: id(6), company: CO2, stage: 'final', state: 'submitted', parent: id(5), endedDaysAgo: null, sc: FIN });
    // 7 = 엔진 갈래 없는 시안(이 배포 전) 9일 → 쓸기 · 8 = once 3일 → 쓸기 0 · 9 = 실패 3일 → 쓸기 · 10 = 실패 1일 → 0
    await row({ id: id(7), company: CO, stage: 'draft', state: 'saved', endedDaysAgo: 9, sc: { expiresAt: 'x' } });
    await row({ id: id(8), company: CO, stage: 'draft', state: 'saved', endedDaysAgo: 3, sc: ONCE });
    await row({ id: id(9), company: CO, stage: 'draft', state: 'failed', endedDaysAgo: 3 });
    await row({ id: id(10), company: CO, stage: 'draft', state: 'failed', endedDaysAgo: 1 });

    await sweepVideoCf();
    const swept = async () => (await pool.query(`SELECT id FROM ai_video_jobs WHERE swept_at IS NOT NULL ORDER BY id`)).rows.map((r) => r.id);
    expect(await swept()).toEqual([id(3), id(5), id(7), id(9)]);

    // 자식이 끝나면(저장) 다음 쓸기에서 쓸림
    await pool.query(`UPDATE ai_video_jobs SET state = 'saved', ended_at = now() WHERE id = $1`, [id(2)]);
    await sweepVideoCf();
    expect(await swept()).toEqual([id(1), id(3), id(5), id(7), id(9)]);
  });
});
