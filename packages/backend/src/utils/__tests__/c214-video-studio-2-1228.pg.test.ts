// replaces: none
/**
 * ★ 1228 C214 상품 CF · 음악 바꾸기 · 음원 스튜디오 — 실 PostgreSQL 판(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §10)
 *   엔진 · ffmpeg · AI 만 대신 답 · 표 · 트랜잭션 · 상태 · 차감 부름은 실제 코드 그대로.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';

const BASE = vi.hoisted(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('path').join(require('os').tmpdir(), `c214-pg-${process.pid}`);
  for (const [k, d] of [['VIDEO_CF_PATH', 'jobs'], ['STUDIO_TEMP_PATH', 'temp'], ['AUDIO_STUDIO_PATH', 'audio']]) process.env[k] = require('path').join(p, d);
  return p as string;
});
const credit = vi.hoisted(() => ({ settle: [] as any[], short: false }));
vi.mock('../ai-credit', () => {
  class InsufficientCreditError extends Error {}
  return { InsufficientCreditError, checkCredit: async () => undefined, settleCreditInTx: async (_c: any, o: any) => { if (credit.short) throw new InsufficientCreditError(); credit.settle.push(o); return 'deducted'; } };
});
vi.mock('../brand-voice-prompt', () => ({ composeVoicePrompt: async (i: any) => ({ system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }) }));
vi.mock('../system-alert', async (orig) => ({ ...(await orig() as any), alertPassFailures: async () => 0 }));
vi.mock('../image-studio', async (orig) => ({ ...(await orig() as any), GEMINI_API_KEY: 'k' }));
vi.mock('../../services/ai', async (orig) => ({
  ...(await orig() as any),
  callAIWithFallback: async (p: any) => {
    if (p.source === 'video-cf-photo-read') return JSON.stringify({ face: false, exposed: false, kind: 'top', wearer: 'man', length: 'long', noun: 'striped shirt', look: 'a striped cotton shirt' });
    if (p.source === 'video-cf-place') return p.system.includes('"tidy"') ? JSON.stringify({ tidy: true, box: [0, 0, 400, 400] }) : JSON.stringify({ mark: null, count: 0, top: 'none' });
    if (p.source === 'video-cf-prompt') return JSON.stringify({ style: 'soft daylight and crisp whites', productLook: 'a striped cotton shirt', productNoun: 'striped shirt', setting: 'hangs on an oak hanger against a plain white wall', static: 'a plain white wall with soft light', cuts: ['light washes over it', 'light slides along the fabric', 'the weave shows clearly', 'it hangs still'] });
    return '{"frames": []}';
  },
}));
const eng = vi.hoisted(() => ({ submit: [] as any[], lines: [] as string[], wrong: false, brands: 0, mid: null as null | (() => Promise<unknown>) }));
vi.mock('../video-cf-tools', async (orig) => {
  const real: any = await orig();
  const write = (to: string, t: string) => { require('fs').mkdirSync(require('path').dirname(to), { recursive: true }); require('fs').writeFileSync(to, t); };
  let n = 0;
  return {
    ...real, cfEngineConfig: () => ({ keyId: 'k', secret: 's', model: 'alibaba/happy-wan/reference-to-video', fileHosts: ['f.test'] }), cfSttModels: () => ['a', 'b'], cfAssetOk: () => true, cfToolsOk: async () => true,
    engineUpload: async () => 'https://f.test/p.png', engineSubmit: async (_c: any, _m: any, _s: any, body: any) => { eng.submit.push(body); return { kind: 'accepted', requestId: `r${Date.now()}${n++}` }; },
    engineStatus: async () => ({ state: 'done', videoUrl: 'https://f.test/a.mp4', expiresAt: null }), engineDownload: async (_c: any, _u: string, to: string) => { write(to, 'engine'); return 6; },
    probeCf: async () => ({ durationSec: 15, width: 1080, height: 1920, videoStreams: 1, audioStreams: 0, decodedOk: true }), cfSceneTimes: async () => [4, 7.4, 11], cfFrames: async () => [Buffer.from('f')],
    cfAudio: async (_f: string, to: string) => write(to, 'wav'), transcribeCf: async (f: string) => { const t = eng.wrong ? '전혀 다른 말' : eng.lines[Number(/line-(\d)/.exec(f)![1]) - 1]; const w = t.split(' ').map((x) => ({ text: x })); return [w, w]; },
    normalizeCfMp4: async (i: any) => { write(i.outAbs, `mp4 ${i.stage} ${i.sound ? require('fs').readFileSync(i.sound, 'utf8') : 'own'} ${i.overlays?.length ?? 0}`); return { bytes: 5 }; },
  };
});
vi.mock('../sns-video-probe', async (orig) => ({ ...(await orig().catch(() => ({})) as any), probeSnsVideoFile: async () => ({ container: 'mp4', fastStart: true, videoCodec: 'avc1', audioCodec: 'mp4a', width: 1080, height: 1920, durationSec: 15 }) }));
vi.mock('../cf-sound', async (orig) => {
  const f = require('fs');
  return {
    ...(await orig() as any), cfSoundSec: async () => 2, trimVoice: async (a: string, b: string) => f.copyFileSync(a, b), cutMusic15: async (_a: string, b: string) => f.writeFileSync(b, 'cut'),
    copyAudio: async (a: string, b: string) => f.copyFileSync(a, b), cfEnvelope: async (a: string) => Array.from({ length: a.endsWith('-15.m4a') ? 300 : 900 }, () => 0.2),
    layNarration: async (_l: any, _p: any, b: string) => f.writeFileSync(b, 'voice'),
    mixCfSound: async (v: string | null, m: string | null, b: string) => { const mid = eng.mid; eng.mid = null; await mid?.(); f.writeFileSync(b, `${v ? f.readFileSync(v, 'utf8') : '-'}+${m ? f.readFileSync(m, 'utf8') : '-'}`); },
  };
});
const shape = vi.hoisted(() => ({ ok: true, seen: [] as any[] }));
vi.mock('../video-cf-mark', async (orig) => ({ ...(await orig() as any), judgeProductShape: async (g: any) => { shape.seen.push(g.scenes); return { check: { gate: 'C-5', ok: shape.ok, notes: shape.ok ? [] : ['7.0초 상품에 붙어 있던 것이 사라짐'], at: [] }, shots: [] }; } }));
vi.mock('../cf-overlay', async (orig) => ({ ...(await orig() as any), renderCfOverlays: async (l: any[]) => { eng.brands += l.filter((o) => o.kind === 'brand').length; return l.map(() => Buffer.from('png')); } }));
const audio = vi.hoisted(() => ({ music: 0, bad: new Set<number>(), blocked: false }));
vi.mock('../audio-engine', async (orig) => ({
  ...(await orig() as any), audioEngineConfig: () => ({ music: 'm', voice: 'v' }),
  makeVoice: async () => { return { ok: true, buf: Buffer.from('v'), mime: 'audio/wav', text: '' }; },
  makeMusic: async () => { const n = ++audio.music; return audio.blocked ? { ok: false, blocked: true, detail: 'x' } : audio.bad.has(n) ? { ok: false, blocked: false, detail: '500' } : { ok: true, buf: Buffer.from('ID3 song'), mime: 'audio/mpeg', text: '' }; },
}));

import crypto from 'crypto';
import sharp from 'sharp';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { admitCfDraft, admitVideoJob, cfDraftMinutes, jobDir, listVideoJobs, readVideoJob, swapCfSound, videoCfTick, videoJobView } from '../video-cf-jobs';
import { cfProductPlan } from '../video-cf-product';
import { admitAudioJob, audioDir, audioStudioTick, claimAudioJob, deleteAudioJob, readAudioJob, stepAudioJob, type AudioBrief } from '../audio-studio';
import { writeTempBuffer } from '../image-studio';

beforeAll(async () => {
  let sql = ledgerBlockSql('C179-DDL-3');
  if (!(await pool.query(`SELECT to_regclass('public.team_produce_attempts') AS t`)).rows[0].t) sql = sql.replace(/ALTER TABLE team_produce_attempts[^;]*;/, '');
  await pool.query(sql);
  await pool.query(ledgerBlockSql('C214-DDL-1'));
});
afterAll(() => fs.rmSync(BASE, { recursive: true, force: true }));
beforeEach(async () => {
  credit.settle.length = 0; credit.short = false; eng.submit.length = 0; eng.wrong = false; eng.brands = 0; eng.lines = PLAN.script.map((x) => x.line); audio.music = 0; audio.bad.clear(); audio.blocked = false;
  await pool.query(`UPDATE ai_video_jobs SET state = 'failed', ended_at = now() WHERE ended_at IS NULL`);
  await pool.query(`UPDATE ai_audio_jobs SET state = 'failed', ended_at = now() WHERE ended_at IS NULL`);
});

let seq = 0;
async function company(): Promise<string> {
  const id = `c2140000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
  await insertMinimalRow(pool, 'companies', { id, company_name: '온결 상사', status: 'active' });
  return id;
}
async function user(co: string): Promise<string> {
  const id = crypto.randomUUID();
  await insertMinimalRow(pool, 'users', { id, company_id: co, login_id: `u${id.slice(0, 8)}`, user_type: 'user', status: 'active' });
  return id;
}
const photo = async (co: string) => writeTempBuffer(co, await sharp({ create: { width: 400, height: 400, channels: 3, background: '#8899aa' } }).jpeg().toBuffer(), { kind: 'source', ext: 'jpg', mime: 'image/jpeg', width: null, height: null });
const PLAN = cfProductPlan({ concept: '아침 셔츠', place: '밝은 흰 벽', lines: ['좋은 아침은 셔츠에서', '단정한 줄무늬', '구김이 적어 편안하게', '온결 데일리 셔츠'], actions: ['햇살이 비춘다', '빛이 지나간다', '결이 보인다', '고요히 걸려 있다'] });
const BRIEF = (sound: any = { voice: 'warm', music: 'auto' }) => ({ format: 'product', brand: '온결', product: { name: '데일리 셔츠', use: '' }, event: { what: '', benefit: '', period: '' }, message: '구김이 적은 셔츠', tone: '', place: '', sound });
const admit = async (co: string, sound?: any, over: any = {}) => admitCfDraft({ companyId: co, userId: null, attemptKey: crypto.randomUUID(), brief: BRIEF(sound), plan: PLAN, productTempIds: [await photo(co)], ...over });
async function runVideo(id: string) {
  for (let i = 0; i < 4; i++) { await pool.query(`UPDATE ai_video_jobs SET lease_until = NULL WHERE id = $1`, [id]); await videoCfTick(); }
  return (await pool.query(`SELECT * FROM ai_video_jobs WHERE id = $1`, [id])).rows[0];
}
const fileOf = (j: any) => fs.readFileSync(path.join(BASE, 'jobs', j.file_path), 'utf8');
async function track(co: string, owner: string | null = null, brief: AudioBrief = { kind: 'bgm', mood: 'calm', note: '' }) {
  const { jobId } = await admitAudioJob({ companyId: co, userId: owner, attemptKey: crypto.randomUUID(), brief });
  await audioStudioTick();
  return jobId;
}

describe('C214 상품 CF — 실 PG', () => {
  it('접수 → 나레이션 · 음악 → 소리 없는 영상 → 검사 → 저장 · 차감 한 번 · 자막 셋 + 브랜드 화면', async () => {
    const co = await company();
    const j = await runVideo((await admit(co)).jobId);
    expect([j.state, j.error_text]).toEqual(['saved', null]);
    expect(credit.settle).toEqual([expect.objectContaining({ cost: 50, idempotencyKey: `video-cf:${j.id}` })]);
    expect(eng.submit).toHaveLength(1);
    expect(eng.submit[0]).toMatchObject({ generate_audio: false, image_urls: ['https://f.test/p.png'] });
    expect(eng.submit[0].prompt).not.toContain('"');
    expect(j.checks.gates.map((g: any) => [g.gate, g.ok])).toEqual([['C-1', true], ['C-2', true], ['C-3', true], ['C-4', true], ['C-5', true]]);
    expect(j.checks.sound.at).toHaveLength(4);
    expect(fileOf(j)).toBe('mp4 draft voice+cut 4');
    expect(videoJobView(j)).toMatchObject({ format: 'product', title: '데일리 셔츠', sound: { voice: 'warm', can: true, now: { title: '어울리게 만든 음악' } } });
    expect(fs.readdirSync(jobDir(co, j.id)).filter((f) => f.startsWith('.'))).toEqual([]);   // 임시 파일 0
  });
  it('나레이션을 대본대로 못 읽음 = 엔진을 부르기 전에 0크레딧으로 끝', async () => {
    const co = await company();
    const { jobId } = await admit(co);
    eng.wrong = true;
    expect(await runVideo(jobId)).toMatchObject({ state: 'failed', error_code: 'CF_NARRATION_FAILED' });
    expect(eng.submit).toEqual([]);
    expect(credit.settle).toEqual([]);
  });
  it('상품이 사진과 다른 영상(★ C224) = 0크레딧으로 끝 · 까닭이 남음', async () => {
    const co = await company();
    const { jobId } = await admit(co);
    shape.ok = false; shape.seen.length = 0;
    const end = await runVideo(jobId);
    shape.ok = true;
    expect(end).toMatchObject({ state: 'failed', error_code: 'CF_CHECK_FAILED' });
    expect(end.error_text).toContain('화면 · 7.0초 상품에 붙어 있던 것이 사라짐');
    expect(shape.seen).toEqual([[4, 7.4, 11]]);
    expect(credit.settle).toEqual([]);
  });
  it('사진 없음 · 두 장 · 사람 CF 대본 = 접수 전에 거절', async () => {
    const co = await company();
    await expect(admit(co, undefined, { productTempIds: [] })).rejects.toMatchObject({ code: expect.any(String) });
    await expect(admit(co, undefined, { productTempIds: [await photo(co), await photo(co)] })).rejects.toMatchObject({ code: 'BAD_INPUT' });
    await expect(admit(co, undefined, { plan: { ...PLAN, format: undefined } })).rejects.toBeTruthy();
    expect((await pool.query(`SELECT count(*)::int AS n FROM ai_video_jobs WHERE company_id = $1`, [co])).rows[0].n).toBe(0);
  });
  it('내 음원을 골라 만들기 = 접수 순간의 사본 · 음원을 지워도 그대로 · 남의 음원 = 404 · 노래만 = 자막 없음', async () => {
    const co = await company();
    const [a, b] = [await user(co), await user(co)];
    const song = await track(co, a, { kind: 'song', mood: 'city', brand: '온결', note: '', lyrics: '온결 온결' });
    await expect(admit(co, { voice: null, music: { audioJobId: song, take: 1 } }, { audioOwnerId: b })).rejects.toMatchObject({ code: 'AUDIO_GONE' });
    const other = await company();
    await expect(admit(other, { voice: null, music: { audioJobId: song, take: 1 } }, { audioOwnerId: null })).rejects.toMatchObject({ code: 'AUDIO_GONE' });
    const { jobId } = await admit(co, { voice: null, music: { audioJobId: song, take: 2 } }, { audioOwnerId: a });
    expect(await deleteAudioJob(co, song)).toBe(true);
    const j = await runVideo(jobId);
    expect(j.state).toBe('saved');
    expect(fileOf(j)).toBe('mp4 draft -+cut 1');
    expect(audio.music).toBe(3);   // 영상이 음악을 새로 만들지 않음
    const none = await swapCfSound(co, jobId, a, 'none');
    expect(none.brief!.sound).toMatchObject({ music: 'none', now: null });
    expect((await swapCfSound(co, jobId, a, 'first')).brief!.sound).toMatchObject({ music: { audioJobId: song, take: 2 } });   // 처음 고른 그 곡으로
  });
});

describe('C214 음악 바꾸기 · 완성 — 실 PG', () => {
  it('바꾸면 새 파일 · 옛 지문으로 완성 = 409 · 지문 없이(Team)도 409 · 새 지문 = 완성에 그 음악 · 엔진 0', async () => {
    const co = await company();
    const j = await runVideo((await admit(co)).jobId);
    const bgm = await track(co);
    const row = await swapCfSound(co, j.id, null, { audioJobId: bgm, take: 3 });
    expect(row.file_sha256).not.toBe(null);
    expect(row.brief!.sound).toMatchObject({ voice: 'warm', now: { title: '잔잔한 배경음악' }, first: { title: '어울리게 만든 음악' } });
    expect(row.brief!.sound!.changedAt).toBeTruthy();
    expect(fs.existsSync(path.join(BASE, 'jobs', j.file_path))).toBe(row.file_path === j.file_path);
    const fin = (draftSha?: string) => admitVideoJob({ companyId: co, userId: null, stage: 'final', attemptKey: crypto.randomUUID(), draftJobId: j.id, heard: true, draftSha });
    await expect(fin('0'.repeat(64))).rejects.toMatchObject({ code: 'VIDEO_DRAFT_CHANGED' });
    await expect(fin()).rejects.toMatchObject({ code: 'VIDEO_DRAFT_CHANGED' });
    const f = await runVideo((await fin(row.file_sha256!)).jobId);
    expect([f.state, f.error_text]).toEqual(['saved', null]);
    expect(fileOf(f)).toBe('mp4 final voice+cut 4');
    expect(eng.brands).toBe(1);   // 마지막 브랜드 화면 = 초안에서 만든 그 그림을 음악 바꾸기 · 완성이 같이 씀(그 사이 회사 로고가 바뀌어도 그대로)
    expect(eng.submit).toHaveLength(1);
    expect(credit.settle.map((s) => s.cost)).toEqual([50, 10, 150]);
    expect(videoJobView((await readVideoJob(co, f.id))!)).toMatchObject({ format: 'product', title: '데일리 셔츠', sound: null });
    await expect(swapCfSound(co, j.id, null, 'none')).rejects.toMatchObject({ code: 'VIDEO_SOUND_LOCKED' });   // 완성한 뒤
  });
  it('없음 · 처음 음악으로 · 바꾼 적 없는 시안은 지문 없이도 완성 · 기한이 지났거나 도중에 파일이 바뀌면 409', async () => {
    const co = await company();
    const j = await runVideo((await admit(co)).jobId);
    const none = await swapCfSound(co, j.id, null, 'none');
    expect(fileOf(none)).toBe('mp4 draft voice+- 4');
    const first = await swapCfSound(co, j.id, null, 'first');
    expect(fileOf(first)).toBe('mp4 draft voice+cut 4');
    expect(first.brief!.sound).toMatchObject({ music: 'auto', now: { title: '어울리게 만든 음악' } });   // 다시 만들기에 앞서 고른 음악이 남지 않음
    eng.mid = () => pool.query(`UPDATE ai_video_jobs SET file_sha256 = 'x' WHERE id = $1`, [j.id]);   // 소리를 섞는 도중에 파일이 바뀜
    await expect(swapCfSound(co, j.id, null, 'none')).rejects.toMatchObject({ code: 'VIDEO_SOUND_LOCKED' });
    expect(eng.mid).toBeNull();
    await pool.query(`UPDATE ai_video_jobs SET ended_at = now() - interval '30 days' WHERE id = $1`, [j.id]);
    await expect(swapCfSound(co, j.id, null, 'first')).rejects.toMatchObject({ code: 'VIDEO_SOUND_LOCKED' });
    const k = await company();
    const d = await runVideo((await admit(k)).jobId);
    await expect(admitVideoJob({ companyId: k, userId: null, stage: 'final', attemptKey: crypto.randomUUID(), draftJobId: d.id, heard: true })).resolves.toMatchObject({ existing: false });
  });
});

describe('C214 목록 · 시간 — 실 PG', () => {
  it('직접 쓰기 목록 = 상품 CF 가 스물이 넘어도 옛 사람 영상이 보임(완성 줄도 부모 갈래로) · 멈춰 있던 초안은 시간에서 뺌', async () => {
    const co = await company();
    const add = (id: string, brief: any, min: number, took = 6) => insertMinimalRow(pool, 'ai_video_jobs', { id, company_id: co, stage: 'draft', state: 'saved', attempt_key: crypto.randomUUID(), engine_corr_key: crypto.randomUUID(), brief: JSON.stringify(brief), created_at: new Date(Date.now() - min * 60_000), ended_at: new Date(Date.now() - (min - took) * 60_000) });
    const people = crypto.randomUUID();
    await add(people, { product: { name: '코트' } }, 9000);
    for (let i = 0; i < 21; i++) await add(crypto.randomUUID(), { format: 'product', product: { name: 'x' } }, 300 + i, i < 12 ? 231 : 6);
    const last = crypto.randomUUID();
    await add(last, { format: 'product' }, 200);
    await insertMinimalRow(pool, 'ai_video_jobs', { id: crypto.randomUUID(), company_id: co, stage: 'final', parent_id: last, state: 'saved', attempt_key: crypto.randomUUID(), engine_corr_key: crypto.randomUUID(), brief: null });
    expect(await listVideoJobs(co, null)).toHaveLength(20);
    expect((await listVideoJobs(co, null, 20, true)).map((r) => r.id)).toEqual([people]);
    expect(await cfDraftMinutes(co)).toBe(6);
  });
});

describe('C214 음원 일 — 실 PG', () => {
  const bgm: AudioBrief = { kind: 'bgm', mood: 'calm', note: '' };
  const row = async (co: string, id: string) => (await readAudioJob(co, id))!;
  it('세 곡 = 10크레딧 · 같은 시도 키 = 그 일 · 만드는 중 = 409 · 만드는 중에는 못 지움', async () => {
    const co = await company();
    const key = crypto.randomUUID();
    const a = await admitAudioJob({ companyId: co, userId: null, attemptKey: key, brief: bgm });
    expect(await admitAudioJob({ companyId: co, userId: null, attemptKey: key, brief: bgm })).toEqual({ jobId: a.jobId, existing: true });
    await expect(admitAudioJob({ companyId: co, userId: null, attemptKey: crypto.randomUUID(), brief: bgm })).rejects.toMatchObject({ code: 'AUDIO_BUSY' });
    expect(await deleteAudioJob(co, a.jobId)).toBe(false);
    await audioStudioTick();
    const j = await row(co, a.jobId);
    expect([j.state, j.credits, j.takes.map((t) => t.n)]).toEqual(['saved', 10, [1, 2, 3]]);
    expect(j.takes.every((t) => t.cut && t.peaks.length === 60 && t.seconds === 45)).toBe(true);
    expect(credit.settle).toEqual([expect.objectContaining({ cost: 10, source: 'audio-studio-tracks', idempotencyKey: `audio-studio:${a.jobId}` })]);
  });
  it('한 곡이 끝내 안 나오면 나온 두 곡은 주고 0크레딧 · 나온 곡은 다시 만들지 않음', async () => {
    const co = await company();
    audio.bad = new Set([2, 4, 5]);   // 둘째 곡 = 세 번 다 실패
    const { jobId } = await admitAudioJob({ companyId: co, userId: null, attemptKey: crypto.randomUUID(), brief: bgm });
    for (let i = 0; i < 3; i++) { await pool.query(`UPDATE ai_audio_jobs SET lease_until = NULL WHERE id = $1`, [jobId]); await audioStudioTick(); }
    const j = await row(co, jobId);
    expect([j.state, j.credits, j.takes.length, audio.music]).toEqual(['saved', 0, 2, 5]);
    expect(credit.settle).toEqual([]);
  });
  it('파일만 있고 완료표가 없는 곡 = 다시 만듦 · 저장 때 잔액 부족 = 0크레딧으로 끝 · 막힘 = 까닭을 알림', async () => {
    const co = await company();
    const { jobId } = await admitAudioJob({ companyId: co, userId: null, attemptKey: crypto.randomUUID(), brief: bgm });
    fs.mkdirSync(audioDir(co, jobId), { recursive: true });
    fs.writeFileSync(path.join(audioDir(co, jobId), 'take-1-half.mp3'), 'half');
    credit.short = true;
    await audioStudioTick();
    expect(audio.music).toBe(3);
    expect(await row(co, jobId)).toMatchObject({ state: 'failed', error_code: 'CREDIT_SHORT', credits: 0 });
    credit.short = false; audio.blocked = true;
    const b = await track(co);
    expect(await row(co, b)).toMatchObject({ state: 'failed', error_code: 'AUDIO_BLOCKED' });
  });
  it('접수한 지 30분이 지나면 0크레딧으로 끝나 다음 일이 들어감 · 임대를 잃은 일꾼은 저장 · 차감 0', async () => {
    const co = await company();
    const { jobId } = await admitAudioJob({ companyId: co, userId: null, attemptKey: crypto.randomUUID(), brief: bgm });
    const mine = (await claimAudioJob('w1'))!;
    await pool.query(`UPDATE ai_audio_jobs SET holder = 'w2' WHERE id = $1`, [jobId]);
    await stepAudioJob(mine, 'w1');
    expect(await row(co, jobId)).toMatchObject({ state: 'making', takes: [] });
    expect(credit.settle).toEqual([]);
    await pool.query(`UPDATE ai_audio_jobs SET created_at = now() - interval '31 minutes', lease_until = NULL WHERE id = $1`, [jobId]);
    await audioStudioTick();
    expect(await row(co, jobId)).toMatchObject({ state: 'failed', error_code: 'AUDIO_TIMEOUT', credits: 0 });
    await expect(admitAudioJob({ companyId: co, userId: null, attemptKey: crypto.randomUUID(), brief: bgm })).resolves.toMatchObject({ existing: false });
  });
});
