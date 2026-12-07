// replaces: none
/**
 * ★ §26-8 한빛 · 숏츠 CF 일 줄(utils/video-cf-jobs.ts) — 답 꼴 · 화면 꼴 · 파일 자리 지킴
 *   설계서 team-hanjullo docs/design.md §26-8 B(다리 답) · F(탈락본 다시 보기) · G(저장 자리)
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
const BASE = vi.hoisted(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('path').join(require('os').tmpdir(), `video-cf-test-${process.pid}`);
  process.env.VIDEO_CF_PATH = p;
  return p as string;
});
import { videoAnswerOf, videoJobView, cfFileAbs, VIDEO_MSG, type VideoJobRow } from '../video-cf-jobs';

const row = (over: Partial<VideoJobRow> = {}): VideoJobRow => ({
  id: '11111111-2222-4333-8444-555555555555', company_id: 'c', user_id: 'u', stage: 'draft', parent_id: null, attempt_key: 'k', state: 'saved',
  brief: null, plan: null, prompt_sha256: null, engine_request_id: null, engine_corr_key: 'e', submit_check: null,
  checks: { gates: [{ gate: 'C-4', ok: true, notes: [], at: [3.4] }], lastCutSec: 2.4, ear: ['결온'] },
  file_path: 'c/x/cf-draft.mp4', file_sha256: 'a'.repeat(64), bytes: 1000, seconds: '15.00', credits: 34, swept_at: null,
  error_code: null, error_text: null, holder: null, lease_until: null, created_at: '2026-12-07T00:00:00Z', updated_at: '2026-12-07T00:00:00Z', ended_at: '2026-12-07T00:05:00Z',
  ...over,
});

describe('다리 답(videoAnswerOf)', () => {
  it('없음 · 살아 있음 · 실패 · 저장', () => {
    expect(videoAnswerOf(null)).toMatchObject({ state: 'failed', code: 'VIDEO_GONE', credits: 0 });
    for (const s of ['queued', 'submitting', 'submitted', 'checking', 'finishing'] as const) expect(videoAnswerOf(row({ state: s }))).toEqual({ state: 'running' });
    expect(videoAnswerOf(row({ state: 'failed', error_code: null, error_text: null, checks: null }))).toEqual({ state: 'failed', code: 'VIDEO_FAILED', message: VIDEO_MSG.ENGINE_FAILED, credits: 0 });
    const done = videoAnswerOf(row()) as any;
    expect(done).toMatchObject({ state: 'done', credits: 34, result: { stage: 'draft', fileUrl: `/v1/produce/video/${row().id}/file`, seconds: 15, checks: { lastCutSec: 2.4, ear: ['결온'] } } });
  });
});

describe('화면 꼴(videoJobView)', () => {
  it('파일 있음 = saved + 자리 · 탈락본 = 검사 탈락 시안 · 쓸기 전만', () => {
    expect(videoJobView(row()).hasFile).toBe(true);
    expect(videoJobView(row({ state: 'failed' })).hasFile).toBe(false);
    const rejected = row({ state: 'failed', error_code: 'CF_CHECK_FAILED' });
    expect(videoJobView(rejected).rejectedFile).toBe(true);
    expect(videoJobView({ ...rejected, swept_at: '2026-12-08T00:00:00Z' }).rejectedFile).toBe(false);
    expect(videoJobView({ ...rejected, stage: 'final', parent_id: 'p' }).rejectedFile).toBe(false);
    expect(videoJobView({ ...rejected, error_code: 'VIDEO_ENGINE_FAILED' }).rejectedFile).toBe(false);
  });
  it('마무리 기한 = 끝난 뒤 7일과 엔진 보관 기한 중 이른 것', () => {
    expect(videoJobView(row()).draftExpiresAt).toBe('2026-12-14T00:05:00.000Z');
    expect(videoJobView(row({ submit_check: { expiresAt: '2026-12-10T00:00:00Z' } })).draftExpiresAt).toBe('2026-12-10T00:00:00.000Z');
    expect(videoJobView(row({ stage: 'final', parent_id: 'p' })).draftExpiresAt).toBeNull();
  });
});

describe('파일 자리 지킴(cfFileAbs)', () => {
  it('저장 자리 안 · 있는 파일만', () => {
    fs.mkdirSync(path.join(BASE, 'c', 'x'), { recursive: true });
    fs.writeFileSync(path.join(BASE, 'c', 'x', 'cf-draft.mp4'), 'x');
    try {
      expect(cfFileAbs('c/x/cf-draft.mp4')).toBe(path.join(BASE, 'c', 'x', 'cf-draft.mp4'));
      expect(cfFileAbs('c/x/none.mp4')).toBeNull();
      expect(cfFileAbs('../outside.mp4')).toBeNull();
      expect(cfFileAbs(path.relative(BASE, path.join(os.tmpdir(), 'x.mp4')))).toBeNull();
    } finally {
      fs.rmSync(BASE, { recursive: true, force: true });
    }
  });
});
