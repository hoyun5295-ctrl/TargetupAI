// replaces: none
/**
 * ★ 1228 C213 만드는 중에 영영 머물지 않게 — 실 PostgreSQL 판(videoCfTick 을 그대로 돌린다 · 엔진 · ffmpeg 만 대신 답)
 *   접수 = 원본 68.2MB 를 60MB 상한이 막아 1시간 넘게 「만드는 중」 + 회사당 하나인 자리를 쥐어 새 초안도 막힘(f3778177).
 *   ① 엔진이 맡긴 지 40분 넘게 안 끝남(만드는 중 · 상태 조회 실패) = 차감 0 · 끝 · 경보에 까닭 ② 내려받기가 30분 넘게 계속 실패 = 차감 0 · 끝
 *   ③ 다른 걸음(저장 전 정규화)도 같은 자리에서 끝 ④ 중간에 걸음이 성공하면 30분을 새로 센다 ⑤ 끝난 뒤 같은 회사의 새 일이 들어간다
 *   ⑥ 한 번 돌 때 앞 일이 쓴 시간은 다음 일의 기한에 들어가지 않는다(Codex 1R).
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import fs from 'fs';

const BASE = vi.hoisted(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('path').join(require('os').tmpdir(), `c213-give-up-pg-${process.pid}`);
  process.env.VIDEO_CF_PATH = p;
  return p as string;
});
const eng = vi.hoisted(() => ({ status: null as any, download: null as any, submit: null as any, probe: null as any }));
const alerts = vi.hoisted(() => [] as string[]);
vi.mock('../video-cf-tools', async (orig) => {
  const real: any = await orig();
  eng.status = vi.fn(); eng.download = vi.fn(); eng.submit = vi.fn(); eng.probe = vi.fn();
  return {
    ...real, cfEngineConfig: () => ({ keyId: 'k', secret: 's', model: 'fake/once', fileHosts: ['files.example.test'] }), cfSttModels: () => ['a', 'b'], cfAssetOk: () => true, cfToolsOk: async () => true,
    engineStatus: eng.status, engineDownload: eng.download, engineSubmit: eng.submit, probeCf: eng.probe,
  };
});
vi.mock('../system-alert', async (orig) => ({ ...(await orig() as any), alertPassFailures: async (o: any) => { for (const f of o.failures) alerts.push(f.error); return 0; } }));

import crypto from 'crypto';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { videoCfTick, VIDEO_MSG } from '../video-cf-jobs';

beforeAll(async () => {
  let sql = ledgerBlockSql('C179-DDL-3');
  if (!(await pool.query(`SELECT to_regclass('public.team_produce_attempts') AS t`)).rows[0].t) sql = sql.replace(/ALTER TABLE team_produce_attempts[^;]*;/, '');
  await pool.query(sql);
});
afterAll(() => fs.rmSync(BASE, { recursive: true, force: true }));
beforeEach(() => { alerts.length = 0; eng.status.mockReset(); eng.download.mockReset(); eng.submit.mockReset(); eng.probe.mockReset(); });

const T0 = Date.now();
const at = (min: number) => new Date(T0 + min * 60_000);
let seq = 0;
async function job(state: string, sc: Record<string, unknown> = {}): Promise<{ co: string; id: string }> {
  const n = String(++seq).padStart(12, '0');
  const co = `c2130000-0000-4000-8000-${n}`, id = `c2130000-0000-4000-9000-${n}`;
  await pool.query(`UPDATE ai_video_jobs SET state = 'failed', ended_at = now() WHERE ended_at IS NULL`);   // 앞 시험의 남은 일이 이 돌기에 섞이지 않게
  await insertMinimalRow(pool, 'companies', { id: co, company_name: '가나 상사', status: 'active' });
  await live(co, id, state, sc);
  return { co, id };
}
const live = (co: string, id: string, state: string, sc: Record<string, unknown> = {}) => insertMinimalRow(pool, 'ai_video_jobs', {
  id, company_id: co, stage: 'draft', state, attempt_key: crypto.randomUUID(), engine_corr_key: crypto.randomUUID(), engine_request_id: crypto.randomUUID(), ended_at: null, lease_until: null,
  submit_check: JSON.stringify({ engine: { model: 'fake/once', mode: 'once' }, submittedAt: at(0).toISOString(), ...sc }),
});
/** 임대를 풀고(1분 기다림 대신) 그 시각으로 한 번 돈 뒤의 그 줄 */
async function tick(id: string, min: number) {
  await pool.query(`UPDATE ai_video_jobs SET lease_until = NULL WHERE id = $1`, [id]);
  await videoCfTick(at(min));
  return (await pool.query(`SELECT state, error_code, error_text, credits::float8 AS credits, ended_at IS NOT NULL AS ended FROM ai_video_jobs WHERE id = $1`, [id])).rows[0];
}

describe('C213 만드는 중에 영영 머물지 않음 — 실 PG', () => {
  it('① 엔진이 40분 넘게 안 끝남(만드는 중 · 조회 실패) = 차감 0 · 끝 · 경보에 까닭 · ⑤ 새 일이 들어감', async () => {
    for (const [answer, why] of [[{ state: 'running' }, '만드는 중'], [{ state: 'unknown', detail: '401' }, '상태 조회 실패 401']] as const) {
      const j = await job('submitted');
      eng.status.mockResolvedValue(answer);
      expect(await tick(j.id, 39)).toMatchObject({ state: 'submitted', ended: false });
      expect(alerts).toEqual([]);
      expect(await tick(j.id, 41)).toMatchObject({ state: 'failed', error_code: 'CF_ENGINE_TIMEOUT', error_text: VIDEO_MSG.ENGINE_FAILED, credits: 0, ended: true });
      expect(alerts.join()).toContain(why);
      alerts.length = 0;
      await expect(live(j.co, crypto.randomUUID(), 'queued')).resolves.not.toThrow();
    }
  });
  it('② 내려받기가 계속 실패 = 검사 걸음에서 다시 받고 · 30분 넘으면 차감 0 · 끝', async () => {
    const j = await job('submitted');
    eng.status.mockResolvedValue({ state: 'done', videoUrl: 'https://files.example.test/a.mp4', expiresAt: null });
    eng.download.mockRejectedValue(new Error('CF_DOWNLOAD_TOO_LARGE'));
    expect(await tick(j.id, 10)).toMatchObject({ state: 'checking', ended: false });
    expect(await tick(j.id, 39)).toMatchObject({ state: 'checking', ended: false });
    expect(await tick(j.id, 41)).toMatchObject({ state: 'failed', error_code: 'CF_RETRY_GIVE_UP', error_text: VIDEO_MSG.ENGINE_FAILED, credits: 0, ended: true });
    expect(eng.download).toHaveBeenCalledTimes(3);
    expect(eng.status).toHaveBeenCalledTimes(1);   // 끝난 엔진에 다시 묻지 않음
    expect(alerts.every((a) => a.includes('CF_DOWNLOAD_TOO_LARGE'))).toBe(true);
  });
  it('③ 저장 전 걸음이 계속 실패해도 같은 자리에서 끝', async () => {
    const j = await job('finishing');
    eng.probe.mockRejectedValue(new Error('CF_PROBE_FAILED'));
    expect(await tick(j.id, 0)).toMatchObject({ state: 'finishing', ended: false });
    expect(await tick(j.id, 31)).toMatchObject({ state: 'failed', error_code: 'CF_RETRY_GIVE_UP', credits: 0 });
  });
  it('④ 중간에 걸음이 성공하면 30분을 새로 셈', async () => {
    const j = await job('submitting');
    eng.submit.mockResolvedValueOnce({ kind: 'unknown', detail: '503' }).mockResolvedValueOnce({ kind: 'accepted', requestId: 'r9' });
    expect(await tick(j.id, 11)).toMatchObject({ state: 'submitting', ended: false });   // 제출 10분 넘게 답 없음 = 첫 실패
    eng.status.mockResolvedValue({ state: 'done', videoUrl: 'https://files.example.test/a.mp4', expiresAt: null });
    eng.download.mockRejectedValue(new Error('CF_DOWNLOAD_FAILED'));
    await tick(j.id, 20);   // 제출 성공 → 같은 돌기에서 이어서 내려받기 첫 실패
    expect(await tick(j.id, 45)).toMatchObject({ state: 'checking', ended: false });   // 첫 실패(11분)부터면 34분 · 새로 세면 25분
    expect(await tick(j.id, 52)).toMatchObject({ state: 'failed', error_code: 'CF_RETRY_GIVE_UP' });
  });
  it('⑥ 앞 일의 받기가 4분 걸려도 다음 일의 30분은 자기 첫 실패부터', async () => {
    const slow = await job('checking', { videoUrl: 'https://files.example.test/slow.mp4' });
    const [co, id] = ['c2130000-0000-4000-8000-0000000000b1', 'c2130000-0000-4000-9000-0000000000b1'];
    await insertMinimalRow(pool, 'companies', { id: co, company_name: '다라 상사', status: 'active' });
    await live(co, id, 'checking', { videoUrl: 'https://files.example.test/next.mp4' });
    await pool.query(`UPDATE ai_video_jobs SET created_at = now() - interval '1 hour' WHERE id = $1`, [slow.id]);   // 먼저 잡히게
    let shift = 0;
    const real = Date.now.bind(Date);
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => real() + shift);
    try {
      eng.download.mockImplementation(async (_c: unknown, url: string) => { if (url.includes('slow')) shift += 4 * 60_000; throw new Error('CF_DOWNLOAD_FAILED'); });
      await tick(id, 0);   // 앞 일 4분 → 다음 일의 첫 실패 = 4분
      expect(eng.download.mock.calls.map((c: any[]) => c[1])).toEqual(['https://files.example.test/slow.mp4', 'https://files.example.test/next.mp4']);
      await pool.query(`UPDATE ai_video_jobs SET state = 'failed', ended_at = now() WHERE id = $1`, [slow.id]);
      expect(await tick(id, 33)).toMatchObject({ state: 'checking', ended: false });
      expect(await tick(id, 35)).toMatchObject({ state: 'failed', error_code: 'CF_RETRY_GIVE_UP' });
    } finally { spy.mockRestore(); }
  });
});
