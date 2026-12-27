// replaces: none
/**
 * ★ 1220 C197 영상 여러 모델 × 여러 제품 — 실 PostgreSQL 판(설계서 docs/2026-12-20-c197-video-multi-cast-design.md §6 T13 · T18 · §8-4)
 *   T13 = 접수 입구(admitCfDraft)가 출연 일 1건(사진 넷 복사 · brief jsonb 에 cast · 서버 사진 읽기 답 · photoCount) · 한 명 일 1건(지금 꼴)을 실제 표에 넣는다.
 *   T18 = 되돌리기 확인 SQL(원장 C197 확인 칸과 같은 글) = 진행 중 출연 일(자기 brief 또는 부모 시안 brief 에 cast) 수 · 한 명 일 = 0.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import fs from 'fs';

const BASE = vi.hoisted(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('path').join(require('os').tmpdir(), `c197-cast-pg-${process.pid}`);
  process.env.VIDEO_CF_PATH = require('path').join(p, 'jobs');
  process.env.STUDIO_TEMP_PATH = require('path').join(p, 'temp');
  return p as string;
});
vi.mock('../ai-credit', () => ({ checkCredit: async () => undefined, settleCreditInTx: async () => 'deducted', InsufficientCreditError: class extends Error {} }));
vi.mock('../video-cf-tools', async (orig) => ({ ...(await orig() as any), cfAssetOk: () => true }));
vi.mock('../brand-voice-prompt', () => ({ composeVoicePrompt: async (i: any) => ({ system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }) }));
const ANS = vi.hoisted(() => ({} as Record<string, unknown>));
vi.mock('../../services/ai', async (orig) => ({
  ...(await orig() as any),
  callAIWithFallback: async (p: any) => (p.source === 'video-cf-minor-judge' ? '{"promo":[],"scene":[]}' : p.source === 'video-cf-outfit-judge' ? JSON.stringify({ bad: p.userMessage.includes('로고') ? [{ n: 1, why: 'letters' }] : [] }) : JSON.stringify(ANS[p.images?.[0]?.data] ?? null)),
}));

import crypto from 'crypto';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { admitCfDraft, cfDraftMinutes, jobDir } from '../video-cf-jobs';
import { readCfBrief, readCfPlan } from '../video-cf';
import { castFrame, assembleCastPlan, cfCastModels } from '../video-cf-cast';
import { writeTempBuffer } from '../image-studio';

/** 되돌리기 확인 SQL(원장 C197 확인 칸 · 설계 §8-4 ② · 완성 일 = brief NULL 이라 부모 시안 brief 로 봄) */
const CAST_LIVE_SQL = `SELECT count(*)::int AS n FROM ai_video_jobs j LEFT JOIN ai_video_jobs p ON p.id = j.parent_id AND p.company_id = j.company_id WHERE j.state IN ('queued','submitting','submitted','checking','finishing') AND COALESCE(j.brief, p.brief) ? 'cast'`;

beforeAll(async () => {
  let sql = ledgerBlockSql('C179-DDL-3');
  if (!(await pool.query(`SELECT to_regclass('public.team_produce_attempts') AS t`)).rows[0].t) sql = sql.replace(/ALTER TABLE team_produce_attempts[^;]*;/, '');
  await pool.query(sql);
});
afterAll(() => fs.rmSync(BASE, { recursive: true, force: true }));

const CO = 'c1970000-0000-4000-8000-0000000000a1';
const CO2 = 'c1970000-0000-4000-8000-0000000000a2';
const CO3 = 'c1970000-0000-4000-8000-0000000000a3';
const CO4 = 'c1970000-0000-4000-8000-0000000000a4';
const photo = (co: string, seed: string) => {
  const buf = Buffer.from(`img-${seed}`);
  ANS[buf.toString('base64')] = { face: false, exposed: false, kind: 'outer', wearer: 'any', length: 'long', noun: `${seed} coat`, look: `a plain ${seed} coat with no label` };
  return writeTempBuffer(co, buf, { kind: 'source', ext: 'jpg', mime: 'image/jpeg', width: null, height: null });
};
const BRIEF = { brand: '온겨울', industry: 'fashion', product: { name: '가족 아우터', use: '' }, event: { what: '', benefit: '', period: '' }, message: '가족 겨울 아우터', tone: '', place: '' };
const FAM_CAST = { people: ['junghoon', 'mikyung', 'jiho', 'haeun'].map((model) => ({ model })), products: [1, 2, 3, 4].map((owner) => ({ owner, kind: 'wear' })) };

describe('C197 출연 접수 · 되돌리기 확인 — 실 PG', () => {
  it('T13 출연 일 · 한 명 일 · T18 진행 중 출연 일 수', async () => {
    for (const [id, name] of [[CO, '가 상사'], [CO2, '나 상사'], [CO3, '다 상사']]) await insertMinimalRow(pool, 'companies', { id, company_name: name, status: 'active' });

    // 출연 일(가족 넷 · 사진 넷)
    const b = readCfBrief({ ...BRIEF, cast: FAM_CAST });
    if (!b.ok) throw new Error(b.message);
    const frame = castFrame(cfCastModels(b.value.cast!));
    const plan = readCfPlan(assembleCastPlan(frame, { concept: '가족 겨울 나들이', place: '눈 내린 집 앞', script: ['온겨울이에요', '함께 걸어요', '오늘도 좋아요', '우리 같이 가요'], cuts: frame.cuts.map(() => ({ action: '웃으며 걷는다', left: '내린다', right: '내린다' })) }, b.value.cast!));
    if (!plan.ok) throw new Error(plan.message);
    const ids = ['pa', 'pb', 'pc', 'pd'].map((s) => photo(CO, s));
    const cast = await admitCfDraft({ companyId: CO, userId: null, attemptKey: crypto.randomUUID(), brief: { ...BRIEF, cast: FAM_CAST }, plan: plan.value, productTempIds: ids });
    const r1 = (await pool.query(`SELECT state, brief, plan FROM ai_video_jobs WHERE id = $1`, [cast.jobId])).rows[0];
    expect(r1.state).toBe('queued');
    expect(r1.brief.photoCount).toBe(4);
    expect(r1.brief.cast.people.map((p: any) => p.call)).toEqual(['father', 'mother', 'son', 'daughter']);
    expect(r1.brief.cast.products.map((p: any) => p.read.noun)).toEqual(['pa coat', 'pb coat', 'pc coat', 'pd coat']);
    expect(r1.plan.castKey).toMatch(/^[0-9a-f]{16}$/);
    expect(fs.readdirSync(jobDir(CO, cast.jobId)).sort()).toEqual(['product-1.jpg', 'product-2.jpg', 'product-3.jpg', 'product-4.jpg']);

    // 한 명 일(지금 꼴 · cast 칸 없음 · photoCount 1 · product.jpg)
    const onePlan = readCfPlan({ concept: '가', outfit: '니트', place: '집', notNumbers: [], script: [{ line: '가나다', cut: 1 }, { line: '가나다', cut: 2 }, { line: '가나다', cut: 3 }], cuts: [[0, 3.6, 1], [3.6, 7.8, 2], [7.8, 12.6, 3], [12.6, 15, null]].map(([t0, t1, speaks]) => ({ t0, t1, shot: 'chest', pov: 'static', action: '웃는다', left: '내린다', right: '든다', product: 'right', speaks })) });
    if (!onePlan.ok) throw new Error(onePlan.message);
    const one = await admitCfDraft({ companyId: CO2, userId: null, attemptKey: crypto.randomUUID(), brief: BRIEF, plan: onePlan.value, productTempIds: [photo(CO2, 'solo')] });
    const r2 = (await pool.query(`SELECT brief FROM ai_video_jobs WHERE id = $1`, [one.jobId])).rows[0];
    expect([r2.brief.cast, r2.brief.photoCount]).toEqual([undefined, 1]);
    expect(fs.readdirSync(jobDir(CO2, one.jobId))).toEqual(['product.jpg']);

    // 저장된 출연 시안(진행 중 아님) + 그 완성 자식(checking · brief NULL) = 1건
    const draft = crypto.randomUUID();
    await insertMinimalRow(pool, 'ai_video_jobs', { id: draft, company_id: CO3, stage: 'draft', state: 'saved', attempt_key: crypto.randomUUID(), engine_corr_key: crypto.randomUUID(), brief: JSON.stringify(r1.brief), ended_at: new Date() });
    await insertMinimalRow(pool, 'ai_video_jobs', { id: crypto.randomUUID(), company_id: CO3, stage: 'final', state: 'checking', parent_id: draft, attempt_key: crypto.randomUUID(), engine_corr_key: crypto.randomUUID() });

    // 진행 중 출연 일 = 가 상사 queued 출연 + 다 상사 checking 완성 = 2 · 나 상사 한 명 일 = 0
    expect((await pool.query(CAST_LIVE_SQL)).rows[0].n).toBe(2);
    await pool.query(`UPDATE ai_video_jobs SET state = 'failed', ended_at = now() WHERE id = $1`, [cast.jobId]);
    expect((await pool.query(CAST_LIVE_SQL)).rows[0].n).toBe(1);
  });

  // ★ 1226 C210 T9(설계서 docs/2026-12-26-c210-video-cast-outfit-design.md §5)
  it('C212 초안이 실제로 걸린 시간 = 끝까지 돈 초안의 가운데 값(올림) · 엔진 실패 · 만드는 중 · 완성 일은 안 셈 · 기록 없음 = null', async () => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('DELETE FROM ai_video_jobs');
      const one = async (): Promise<number | null> => {
        const q = vi.spyOn(pool, 'query').mockImplementation(((sql: string, params: any[]) => c.query(sql, params)) as any);
        try { return await cfDraftMinutes(CO); } finally { q.mockRestore(); }
      };
      expect(await one()).toBeNull();
      const add = (state: string, min: number, code: string | null, stage = 'draft') => c.query(
        `INSERT INTO ai_video_jobs (id, company_id, stage, attempt_key, engine_corr_key, state, error_code, created_at, ended_at) VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), gen_random_uuid(), $3, $4, now() - ($5 * interval '1 minute'), now())`, [CO, stage, state, code, min]);
      const other = await c.query(`SELECT id FROM companies WHERE id <> $1 LIMIT 1`, [CO]);
      await c.query(`INSERT INTO ai_video_jobs (id, company_id, stage, attempt_key, engine_corr_key, state, created_at, ended_at) VALUES (gen_random_uuid(), $1, 'draft', gen_random_uuid(), gen_random_uuid(), 'saved', now() - interval '40 minutes', now())`, [other.rows[0].id]);
      expect(await one()).toBeNull();   // 다른 회사 기록 = 안 셈
      await add('saved', 11, null); await add('failed', 5.4, 'CF_CHECK_FAILED'); await add('failed', 0.7, 'CF_ENGINE_FAILED');
      expect(await one()).toBe(9);
      await add('saved', 12, null);
      expect(await one()).toBe(11);
    } finally { await c.query('ROLLBACK'); c.release(); }
  });
  it('C210 사람마다 옷 = plan jsonb 에 그대로 저장 · 옷 판정에 걸림 = 일 0건', async () => {
    await insertMinimalRow(pool, 'companies', { id: CO4, company_name: '라 상사', status: 'active' });
    const castRaw = { people: ['doyun', 'jian'].map((model) => ({ model })), products: [{ owner: 1, kind: 'wear' }] };
    const b = readCfBrief({ ...BRIEF, cast: castRaw });
    if (!b.ok) throw new Error(b.message);
    const frame = castFrame(cfCastModels(b.value.cast!));
    const outfits = [{ on: 'outer' as const, text: '크림 니트와 회색 바지' }, { on: null, text: '베이지 니트 원피스와 갈색 부츠' }];
    const plan = readCfPlan(assembleCastPlan(frame, { concept: '겨울 나들이', place: '집 앞', script: ['온겨울이에요', '함께 걸어요', '오늘도 좋아요'], cuts: frame.cuts.map(() => ({ action: '웃는다', left: '내린다', right: '내린다' })) }, b.value.cast!, {}, outfits));
    if (!plan.ok) throw new Error(plan.message);
    const send = (p: typeof plan.value, seed: string) => admitCfDraft({ companyId: CO4, userId: null, attemptKey: crypto.randomUUID(), brief: { ...BRIEF, cast: castRaw }, plan: p, productTempIds: [photo(CO4, seed)] });
    await expect(send({ ...plan.value, outfits: [{ on: 'outer', text: '로고 티셔츠와 바지' }, outfits[1]] }, 'qa')).rejects.toMatchObject({ code: 'CAST_OUTFIT' });
    expect((await pool.query(`SELECT count(*)::int AS n FROM ai_video_jobs WHERE company_id = $1`, [CO4])).rows[0].n).toBe(0);
    const ok = await send(plan.value, 'qb');
    const row = (await pool.query(`SELECT plan FROM ai_video_jobs WHERE id = $1`, [ok.jobId])).rows[0];
    expect([row.plan.outfit, row.plan.outfits]).toEqual(['사람마다 따로', outfits]);
  });
});
