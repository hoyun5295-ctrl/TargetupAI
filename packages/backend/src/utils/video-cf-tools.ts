/**
 * ★ 2026-12-07 CT 숏츠 CF 바깥 도구(설계서 = team-hanjullo docs/design.md §26-8 0 ⑧ ⑫ ⑬ ⑯ · B-4 · C · D-3)
 *
 * 이 파일 = 한줄로AI 서버 밖으로 나가는 것 · 밖의 프로그램을 띄우는 것의 유일한 자리.
 *   - 영상 엔진(힉스필드 공식 API · 키 = 서버 ENV 둘 · 모델 = ENV · 화면 · 오류 문장에 이름 0)
 *     공식 문서(1207 열람 · docs.higgsfield.ai/docs/concepts/requests · idempotency · file-uploads · openapi.json)로 본 꼴:
 *       인증 `Authorization: Key {id}:{secret}` · 제출 POST https://api.higgsfield.ai/<모델 경로> + `Idempotency-Key`(같은 키 · 같은 본문 = 원래 request_id · 새 생성 · 과금 0) ·
 *       상태 GET /requests/{id}/status → status(queued · in_progress · completed · failed · nsfw · canceled) · video.url · expires_at ·
 *       파일 올리기 POST /files/generate-upload-url {content_type} → upload_url(PUT · upload_headers 그대로) · public_url
 *     미검증(공식 공개 문서에 없음 · 모델 문서는 콘솔 안) = 초안 `draft: true` · 마무리 `<모델 경로>/finalize-draft` 본문 · 결과 파일 주소 호스트 → I 실측 ①
 *   - ffmpeg · ffprobe(서버에 Harold 님이 설치 · 경로 = ENV · 셸 0 · 인자 배열)
 *   - 받아쓰기 두 모델(OpenAI 받아쓰기 문 · 기존 OPENAI_API_KEY · 모델 = ENV 둘 · D-3 미검증)
 *   - 화면 판정 그림 AI(callAIWithFallback · 원천 video-cf-frames)
 * 규칙 판정(순수) = utils/video-cf.ts · 일 · DB · 돈 = utils/video-cf-jobs.ts.
 */
import { spawn } from 'child_process';
import fsp from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { callAIWithFallback } from '../services/ai';
import { CF_FRAME_OWN_LINE, CF_FRAME_SYSTEM, CF_FRAME_WORN_LINE, CF_SCENE, parseSceneScores, parseSilences, pickSceneCuts, type CfProbe, type CfWord } from './video-cf';
// ★ C195 자산 폴더 · 해시 검사 = 모델 표 CT(video-cf-models.ts) 한 곳 · 여기서는 다시 내보냄(지금 import 하는 곳 그대로)
import { CF_ASSET_DIR, CF_DEFAULT_MODEL, cfAssetOk, type CfAsset } from './video-cf-models';
import { cfFrameCastSystem } from './video-cf-cast';
import { CF_PRODUCT_FRAME_SYSTEM } from './video-cf-product';   // ★ C214
export { CF_ASSET_DIR, cfAssetOk };

/** 진행자 기준 시트 v1(④ · 얼굴 · 머리만 따른다) = 기본 모델(Ms.한줄) 시트 · 모델마다 시트 = video-cf-models.ts */
export const CF_SHEET = CF_DEFAULT_MODEL.sheet;
/** AI 생성 표시(D-4 가 · 1080 폭 기준 168×56) */
export const CF_MARK = { file: 'ai-mark.png', sha256: '6422792b257b3419fd0506d8633d01f5f5899c0ce68134c8edeaf4a2043561f3', width: 168 } as const;
/** 고객 파일 상한(⑬) · 받기 상한(B-4) */
export const CF_FILE_MAX_BYTES = 40 * 1024 * 1024;
export const CF_DOWNLOAD_MAX_BYTES = 200 * 1024 * 1024;   // ★ 1228 C213 60 → 200(1080p 15초 원본 실측 46.8 · 68.2MB · 저장본은 정규화가 다시 줄임)
const ENGINE_BASE = 'https://api.higgsfield.ai';
const ENGINE_TIMEOUT_MS = 60_000;

export class CfToolError extends Error {
  constructor(public code: string, detail?: string) { super(detail ? `${code}: ${detail}` : code); }
}

// ── 준비 판정 재료 ──────────────────────────────────────────────────────

export interface CfEngineConfig { keyId: string; secret: string; model: string; fileHosts: string[] }
/** 엔진 ENV(키 둘 · 모델 경로 · 결과 파일 호스트 허용 목록) — 하나라도 없으면 null = 준비 중 */
export function cfEngineConfig(): CfEngineConfig | null {
  const keyId = String(process.env.VIDEO_CF_ENGINE_KEY_ID || '').trim();
  const secret = String(process.env.VIDEO_CF_ENGINE_KEY_SECRET || '').trim();
  const model = String(process.env.VIDEO_CF_ENGINE_MODEL || '').trim().replace(/^\/+|\/+$/g, '');
  const fileHosts = String(process.env.VIDEO_CF_ENGINE_FILE_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (!keyId || !secret || !/^[a-z0-9][a-z0-9._/-]{2,120}$/i.test(model) || !fileHosts.length) return null;
  return { keyId, secret, model, fileHosts };
}

/** 받아쓰기 두 모델(D-3 · ENV · 정확히 둘) */
export function cfSttModels(): [string, string] | null {
  const m = String(process.env.VIDEO_CF_STT_MODELS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return m.length === 2 && m[0] !== m[1] && !!process.env.OPENAI_API_KEY ? [m[0], m[1]] : null;
}

export const cfFfmpeg = () => process.env.VIDEO_CF_FFMPEG || 'ffmpeg';
export const cfFfprobe = () => process.env.VIDEO_CF_FFPROBE || 'ffprobe';

let toolsCache: { at: number; ok: boolean } | null = null;
/** ffmpeg · ffprobe 가 실제로 뜨는가(10분 기억) */
export async function cfToolsOk(): Promise<boolean> {
  if (toolsCache && Date.now() - toolsCache.at < 10 * 60_000) return toolsCache.ok;
  const ok = (await Promise.all([runTool(cfFfmpeg(), ['-version'], 10_000), runTool(cfFfprobe(), ['-version'], 10_000)])).every((r) => r.code === 0);
  toolsCache = { at: Date.now(), ok };
  return ok;
}

// ── 프로그램 띄우기(셸 0) ─────────────────────────────────────────────────

export function runTool(bin: string, args: string[], timeoutMs = 120_000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let done = false;
    const finish = (code: number) => { if (!done) { done = true; resolve({ code, stdout, stderr }); } };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      finish(-1);
      return;
    }
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(-2); }, timeoutMs);
    child.stdout?.on('data', (b) => { if (stdout.length < 4_000_000) stdout += b; });
    child.stderr?.on('data', (b) => { if (stderr.length < 4_000_000) stderr += b; });
    child.on('error', () => { clearTimeout(timer); finish(-1); });
    child.on('close', (code) => { clearTimeout(timer); finish(code ?? -1); });
  });
}

// ── 파일 읽기(C-2 · C-4 · C-3 무음 · C-5 장) ─────────────────────────────

/** 파일 꼴(C-2) = ffprobe 줄 정보 + 끝까지 풀기 */
export async function probeCf(abs: string): Promise<CfProbe> {
  const r = await runTool(cfFfprobe(), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', abs], 60_000);
  if (r.code !== 0) throw new CfToolError('CF_PROBE_FAILED', r.stderr.slice(0, 300));
  const probeJson = r.stdout || '{}';   // ffprobe 출력(로컬 도구 · AI 응답 아님)
  const j = JSON.parse(probeJson);
  const streams: any[] = Array.isArray(j.streams) ? j.streams : [];
  const v = streams.filter((s) => s.codec_type === 'video');
  const a = streams.filter((s) => s.codec_type === 'audio');
  const [n, d] = String(v[0]?.r_frame_rate || '0/1').split('/').map(Number);
  const decode = await runTool(cfFfmpeg(), ['-v', 'error', '-xerror', '-i', abs, '-f', 'null', '-'], 180_000);
  return {
    durationSec: Number(j.format?.duration) || 0,
    width: Number(v[0]?.width) || 0,
    height: Number(v[0]?.height) || 0,
    videoStreams: v.length,
    audioStreams: a.length,
    decodedOk: decode.code === 0 && !decode.stderr.trim(),
    videoCodec: v[0]?.codec_name,
    audioCodec: a[0]?.codec_name,
    fps: d ? Math.round((n / d) * 100) / 100 : undefined,
  };
}

/** 컷 시각(C-4 · planned = 대본이 컷을 둔 시각 · 고르기 = pickSceneCuts 한 곳) */
export async function cfSceneTimes(abs: string, planned: number[]): Promise<number[]> {
  const r = await runTool(cfFfmpeg(), ['-hide_banner', '-i', abs, '-vf', `select='gt(scene,${CF_SCENE.weak})',metadata=print`, '-an', '-f', 'null', '-'], 180_000);
  if (r.code !== 0) throw new CfToolError('CF_SCENE_FAILED', r.stderr.slice(-300));
  return pickSceneCuts(parseSceneScores(r.stderr), planned);
}

/** 무음 구간(C-3 · −40dB · 0.12초) */
export async function cfSilences(abs: string, durationSec: number): Promise<Array<[number, number]>> {
  const r = await runTool(cfFfmpeg(), ['-hide_banner', '-i', abs, '-af', 'silencedetect=noise=-40dB:d=0.12', '-vn', '-f', 'null', '-'], 120_000);
  if (r.code !== 0) throw new CfToolError('CF_SILENCE_FAILED', r.stderr.slice(-300));
  return parseSilences(r.stderr, durationSec);
}

/** 0.5초마다 장(C-5 · 30장 · 폭 360 · ★ C197 출연 = 540 · 4명 단체 컷 얼굴이 작음) → JPEG 바이트 */
export async function cfFrames(abs: string, workDir: string, width = 360): Promise<Buffer[]> {
  const dir = path.join(workDir, 'frames');
  await fsp.mkdir(dir, { recursive: true });
  const r = await runTool(cfFfmpeg(), ['-hide_banner', '-y', '-i', abs, '-vf', `fps=2,scale=${width}:-2`, '-frames:v', '30', '-q:v', '4', path.join(dir, 'f%02d.jpg')], 120_000);
  if (r.code !== 0) throw new CfToolError('CF_FRAMES_FAILED', r.stderr.slice(-300));
  const names = (await fsp.readdir(dir)).filter((f) => /^f\d{2}\.jpg$/.test(f)).sort();
  return Promise.all(names.map((f) => fsp.readFile(path.join(dir, f))));
}

/** ★ C214 그 시각의 원본 크기 한 장(PNG · 로고 관문) */
export async function cfFrameAt(abs: string, at: number, outAbs: string): Promise<Buffer> {
  const r = await runTool(cfFfmpeg(), ['-hide_banner', '-y', '-ss', at.toFixed(2), '-i', abs, '-frames:v', '1', outAbs], 60_000);
  if (r.code !== 0) throw new CfToolError('CF_FRAMES_FAILED', r.stderr.slice(-300));
  return fsp.readFile(outAbs);
}

/** 받아쓰기용 소리(모노 16kHz WAV) */
export async function cfAudio(abs: string, outAbs: string): Promise<void> {
  const r = await runTool(cfFfmpeg(), ['-hide_banner', '-y', '-i', abs, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', outAbs], 60_000);
  if (r.code !== 0) throw new CfToolError('CF_AUDIO_FAILED', r.stderr.slice(-300));
}

// ── 정규화 + AI 생성 표시(⑬ · ⑯) ─────────────────────────────────────────

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** ★ C214 얹는 것 — sound = 원본 소리 대신 싣는 소리 파일 · overlays = 1080×1920 투명 PNG 와 보이는 구간(초) · 둘 다 없음 = 인자 배열이 지금과 글자까지 같음 */
export interface CfDressing { sound?: string; overlays?: Array<{ abs: string; from: number; to: number }> }
/**
 * 정규화 인자(순수 · 시험 대상) — H.264 yuv420p · 영상 12Mbps 상한 · AAC 128k · faststart · 엔진 fps 그대로 ·
 * 마무리 = 1080×1920(화면비 1% 안만 · 밖은 던짐) · 시안 = 엔진 크기 그대로(짝수) · 표시 = 마지막 컷 시작부터 오른쪽 아래 + 파일 메타.
 */
export function cfNormalizeArgs(input: { inAbs: string; outAbs: string; markAbs: string; stage: 'draft' | 'final'; width: number; height: number; markFrom: number | null; once?: boolean } & CfDressing): string[] {
  const ratio = input.width && input.height ? (input.width / input.height) / (9 / 16) : 0;
  // 고정 크기 = 마무리 1080×1920 · once 시안 480×854(C182 §2-4 · 같은 1080p 원본을 줄인 들어보기용)
  const fixed: [number, number] | null = input.stage === 'final' ? [1080, 1920] : input.once ? [480, 854] : null;
  if (fixed && !(Math.abs(ratio - 1) <= 0.01)) throw new CfToolError('CF_ASPECT', `${input.width}x${input.height}`);
  const outW = fixed ? fixed[0] : even(input.width);
  const outH = fixed ? fixed[1] : even(input.height);
  const markW = even((CF_MARK.width * outW) / 1080);
  const pad = Math.max(4, Math.round((36 * outW) / 1080));
  const from = Math.max(0, Number(input.markFrom ?? 0)).toFixed(2);
  const over = input.overlays ?? [];
  const first = input.sound ? 3 : 2;   // 0 = 원본 · 1 = AI 표시 · 2 = 소리 · 그 뒤 = 글자 그림
  const layers = over.map((o, i) => `[${first + i}:v]scale=${outW}:${outH}[g${i}];[${i ? `v${i - 1}` : 'v'}][g${i}]overlay=0:0:enable='between(t,${o.from.toFixed(2)},${o.to.toFixed(2)})'[v${i}];`).join('');
  const graph = `[0:v]scale=${outW}:${outH}:flags=lanczos,setsar=1,format=yuv420p[v];${layers}[1:v]scale=${markW}:-1[m];[${over.length ? `v${over.length - 1}` : 'v'}][m]overlay=W-w-${pad}:H-h-${pad}:enable='gte(t,${from})'[out]`;
  return [
    '-hide_banner', '-y', '-i', input.inAbs, '-i', input.markAbs, ...(input.sound ? ['-i', input.sound] : []), ...over.flatMap((o) => ['-i', o.abs]),
    '-filter_complex', graph, '-map', '[out]', '-map', input.sound ? '2:a:0' : '0:a:0',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-maxrate', '12M', '-bufsize', '24M', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '-1', '-metadata', 'comment=AI 생성 영상', '-movflags', '+faststart', input.outAbs,
  ];
}

/** 정규화 실행 — 40MB 넘으면 지우고 던짐(CF_FILE_TOO_LARGE · 0크레딧) */
export async function normalizeCfMp4(input: { inAbs: string; outAbs: string; stage: 'draft' | 'final'; width: number; height: number; markFrom: number | null; once?: boolean } & CfDressing): Promise<{ bytes: number }> {
  const args = cfNormalizeArgs({ ...input, markAbs: path.join(CF_ASSET_DIR, CF_MARK.file) });
  const r = await runTool(cfFfmpeg(), args, 300_000);
  if (r.code !== 0) throw new CfToolError('CF_NORMALIZE_FAILED', r.stderr.slice(-300));
  const { size } = await fsp.stat(input.outAbs);
  if (size > CF_FILE_MAX_BYTES) {
    await fsp.unlink(input.outAbs).catch(() => undefined);
    throw new CfToolError('CF_FILE_TOO_LARGE', String(size));
  }
  return { bytes: size };
}

// ── 받아쓰기 두 모델(C-3 · D-3) ─────────────────────────────────────────

/** 받아쓰기 답 → 낱말(시각 있으면 낱말 시각 · 없으면 구간 시각 · 둘 다 없으면 글만) */
export function cfWordsOf(j: any): CfWord[] {
  if (Array.isArray(j?.words) && j.words.length) {
    return j.words.map((w: any) => ({ text: String(w?.word ?? w?.text ?? '').trim(), start: Number(w?.start), end: Number(w?.end) }))
      .filter((w: CfWord) => w.text)
      .map((w: CfWord) => (Number.isFinite(w.start) && Number.isFinite(w.end) ? w : { text: w.text }));
  }
  if (Array.isArray(j?.segments) && j.segments.length) {
    return j.segments.flatMap((s: any) => String(s?.text ?? '').split(/\s+/).filter(Boolean).map((text: string) => ({ text, start: Number(s.start), end: Number(s.end) })));
  }
  return String(j?.text ?? '').split(/\s+/).filter(Boolean).map((text) => ({ text }));
}

export async function transcribeCf(wavAbs: string, models: [string, string]): Promise<[CfWord[], CfWord[]]> {
  const buf = await fsp.readFile(wavAbs);
  const one = async (model: string): Promise<CfWord[]> => {
    const form = new FormData();
    form.append('file', new Blob([buf], { type: 'audio/wav' }), 'cf.wav');
    form.append('model', model);
    form.append('language', 'ko');
    if (/^whisper/i.test(model)) {
      form.append('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'word');
      form.append('timestamp_granularities[]', 'segment');
    } else {
      form.append('response_format', 'json');
    }
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: form, signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS),
    });
    if (!res.ok) throw new CfToolError('CF_STT_FAILED', `${res.status}`);
    return cfWordsOf(await res.json());
  };
  const [a, b] = await Promise.all([one(models[0]), one(models[1])]);
  return [a, b];
}

// ── 화면 판정 그림 AI(C-5) ────────────────────────────────────────────────

/** 첫 그림 = 그 일의 모델 시트(★ C195 · opts.sheet 필수 · 부르는 곳 = runCfGates 하나 · 기본값을 두지 않음) */
export async function judgeFramesAI(frames: Buffer[], companyId: string, opts: { worn?: boolean; sheet: CfAsset; product?: { mime: string; buf: Buffer } | null }): Promise<string> {
  const sheet = await fsp.readFile(path.join(CF_ASSET_DIR, opts.sheet.file));
  return callAIWithFallback({
    // 입은 상품 일(C182 §3-4 · cfProductMode = worn) = 한 줄을 늘 붙임 · 다른 일 = 지금 글 그대로
    // ★ 1228 C212 상품 사진 = 맨 뒤 한 장 + 한 줄(고객 상품의 로고 · 글자는 걸리지 않음)
    system: [CF_FRAME_SYSTEM, opts.worn ? CF_FRAME_WORN_LINE : '', opts.product ? CF_FRAME_OWN_LINE : ''].filter(Boolean).join('\n'),
    userMessage: `기준 시트 1장 + 장 ${frames.length}장(0.5초 간격)${opts.product ? ' + 제품 사진 1장' : ''}. 걸린 장만 JSON 으로.`,
    maxTokens: 1500, temperature: 0, companyId, source: 'video-cf-frames', noCache: true,
    images: [{ media_type: opts.sheet.mime, data: sheet.toString('base64') }, ...frames.map((f) => ({ media_type: 'image/jpeg', data: f.toString('base64') })), ...(opts.product ? [{ media_type: opts.product.mime, data: opts.product.buf.toString('base64') }] : [])],
  });
}

/** ★ C214 상품 CF 화면 판정(C-5) 그림 AI — 장들 + 맨 뒤 상품 사진 한 장(시트 없음 · 사람이 없어야 함) */
export async function judgeProductFramesAI(frames: Buffer[], companyId: string, product: { mime: string; buf: Buffer }): Promise<string> {
  return callAIWithFallback({
    system: CF_PRODUCT_FRAME_SYSTEM, userMessage: `장 ${frames.length}장(0.5초 간격) + 상품 사진 1장. 걸린 장만 JSON 으로.`,
    maxTokens: 1500, temperature: 0, companyId, source: 'video-cf-frames', noCache: true,
    images: [...frames.map((f) => ({ media_type: 'image/jpeg', data: f.toString('base64') })), { media_type: product.mime, data: product.buf.toString('base64') }],
  });
}

/** ★ C197 출연 화면 판정(C-5) 그림 AI — 시트 N장(사람 순서) + 상품 사진 P장(사진 순서) + 장들 · 글 = cfFrameCastSystem · 판정 = judgeCfCastFrames */
export async function judgeCastFramesAI(frames: Buffer[], companyId: string, opts: { sheets: CfAsset[]; products: Array<{ mime: string; buf: Buffer }> }): Promise<string> {
  const sheets = await Promise.all(opts.sheets.map((s) => fsp.readFile(path.join(CF_ASSET_DIR, s.file))));
  return callAIWithFallback({
    system: cfFrameCastSystem(opts.sheets.length, opts.products.length),
    userMessage: `기준 시트 ${opts.sheets.length}장 + 상품 사진 ${opts.products.length}장 + 장 ${frames.length}장(0.5초 간격). 모든 장을 JSON 으로.`,
    maxTokens: 4000, temperature: 0, companyId, source: 'video-cf-frames', noCache: true,
    images: [
      ...sheets.map((b, i) => ({ media_type: opts.sheets[i].mime, data: b.toString('base64') })),
      ...opts.products.map((p) => ({ media_type: p.mime, data: p.buf.toString('base64') })),
      ...frames.map((f) => ({ media_type: 'image/jpeg', data: f.toString('base64') })),
    ],
  });
}

// ── 영상 엔진 ─────────────────────────────────────────────────────────────

const engineHeaders = (c: CfEngineConfig, extra: Record<string, string> = {}) => ({ Authorization: `Key ${c.keyId}:${c.secret}`, 'Content-Type': 'application/json', ...extra });

/** 참조 그림 올리기(공식 문서 file-uploads · 업로드 주소 1시간) → public_url */
export async function engineUpload(c: CfEngineConfig, buf: Buffer, mime: 'image/png' | 'image/jpeg' | 'image/webp'): Promise<string> {
  const r = await fetch(`${ENGINE_BASE}/files/generate-upload-url`, { method: 'POST', headers: engineHeaders(c), body: JSON.stringify({ content_type: mime }), signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS) });
  if (!r.ok) throw new CfToolError('CF_ENGINE_UPLOAD', `${r.status}`);
  const j: any = await r.json();
  if (typeof j?.upload_url !== 'string' || typeof j?.public_url !== 'string') throw new CfToolError('CF_ENGINE_UPLOAD', 'shape');
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(j.upload_headers ?? {})) headers[k] = String(v);
  const put = await fetch(j.upload_url, { method: 'PUT', headers, body: new Uint8Array(buf), signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS) });
  if (!put.ok) throw new CfToolError('CF_ENGINE_UPLOAD', `put ${put.status}`);
  return j.public_url;
}

/** 시안 제출 본문(엔진 원장 submit_check.body 에 그대로 남겨 같은 키로 다시 보낸다) */
export function cfDraftBody(prompt: string, imageUrls: string[]): Record<string, unknown> {
  return { prompt, image_urls: imageUrls, aspect_ratio: '9:16', duration: 15, generate_audio: true, draft: true };
}
/** 마무리 제출 본문(미검증 · 콘솔 모델 문서 · I 실측 ①) */
export function cfFinalBody(draftRequestId: string): Record<string, unknown> {
  return { request_id: draftRequestId };
}
/** 제출 경로 = 그 일의 모델(submit_check.engine.model · C182 §2-4 · ENV 를 그 사이에 바꿔도 같은 모델) */
export const cfSubmitPath = (model: string, stage: 'draft' | 'final') => (stage === 'draft' ? `/${model}` : `/${model}/finalize-draft`);

/**
 * 엔진 꼴(C182 §2-4) — finalize = 시안 draft:true → /finalize-draft 로 같은 영상 마무리(지금) ·
 * once = 1080p 로 한 번 만들고 시안 = 같은 원본을 480×854 로 줄임 · 완성 = 엔진 호출 0.
 */
export type CfEngineMode = 'finalize' | 'once';
export interface CfEngineProfile { mode: CfEngineMode; draftBody: (prompt: string, imageUrls: string[], opts?: { silent?: boolean }) => Record<string, unknown> }
/**
 * 꼴 표(모델 경로 → 꼴 · 시안 본문) · 표에 없는 모델 = finalize + cfDraftBody = 지금 동작 그대로.
 * ★ 1220 해피완(Harold 「해피완으로 바꿔」) = 공식 문서 docs.higgsfield.ai/docs/models/happy-wan/reference-to-video 의 칸 이름 그대로 ·
 * 문서 꼴 = 칸 밖 이름 거절(additionalProperties false · draft 칸 없음) · once = 1080p 한 번(시안 = 같은 원본 줄인 표시본 · 완성 = 엔진 호출 0).
 */
export const CF_ENGINE_PROFILES: Record<string, CfEngineProfile> = {
  'alibaba/happy-wan/reference-to-video': {
    mode: 'once',
    // ★ C214 silent = 상품 CF(나레이션 · 음악은 우리가 얹음)
    draftBody: (prompt, imageUrls, opts) => ({ prompt, image_urls: imageUrls, aspect_ratio: '9:16', duration: 15, resolution: '1080p', generate_audio: !opts?.silent }),
  },
};
export const cfEngineProfile = (model: string): CfEngineProfile => CF_ENGINE_PROFILES[model] ?? { mode: 'finalize', draftBody: cfDraftBody };

export type EngineSubmitOut =
  | { kind: 'accepted'; requestId: string }
  | { kind: 'rejected'; status: number; detail: string }       // 4xx(검증 · 같은 키 다른 본문 422) = 다시 보내도 같다
  | { kind: 'unknown'; detail: string };                       // 시간 넘김 · 연결 끊김 · 5xx = 같은 키로 다시 보낸다(문서 = 원래 request_id · 새 생성 0)

/** 제출(같은 Idempotency-Key + 같은 본문 = 몇 번을 보내도 생성 하나 · 공식 문서 idempotency) */
export async function engineSubmit(c: CfEngineConfig, model: string, stage: 'draft' | 'final', body: Record<string, unknown>, idempotencyKey: string): Promise<EngineSubmitOut> {
  try {
    const r = await fetch(`${ENGINE_BASE}${cfSubmitPath(model, stage)}`, {
      method: 'POST', headers: engineHeaders(c, { 'Idempotency-Key': idempotencyKey }), body: JSON.stringify(body), signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS),
    });
    if (r.status >= 500 || r.status === 429) return { kind: 'unknown', detail: `${r.status}` };
    if (!r.ok) return { kind: 'rejected', status: r.status, detail: (await r.text()).slice(0, 300) };
    const j: any = await r.json();   // 꼴 깨짐 = 던짐 → 아래 catch = unknown(같은 키로 다시 보냄 · 종전과 같은 갈래)
    return typeof j?.request_id === 'string' && j.request_id ? { kind: 'accepted', requestId: j.request_id } : { kind: 'unknown', detail: 'no request_id' };
  } catch (e: any) {
    return { kind: 'unknown', detail: String(e?.name || e?.message || e).slice(0, 120) };
  }
}

export type EngineStatus = { state: 'running' } | { state: 'done'; videoUrl: string; expiresAt: string | null } | { state: 'failed'; reason: string } | { state: 'unknown'; detail: string };
export async function engineStatus(c: CfEngineConfig, requestId: string): Promise<EngineStatus> {
  try {
    const r = await fetch(`${ENGINE_BASE}/requests/${encodeURIComponent(requestId)}/status`, { headers: engineHeaders(c), signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS) });
    if (!r.ok) return r.status === 404 ? { state: 'failed', reason: 'not_found' } : { state: 'unknown', detail: `${r.status}` };
    const j: any = await r.json();
    if (j?.status === 'queued' || j?.status === 'in_progress') return { state: 'running' };
    if (j?.status === 'completed' && typeof j?.video?.url === 'string') return { state: 'done', videoUrl: j.video.url, expiresAt: typeof j.expires_at === 'string' ? j.expires_at : null };
    if (['failed', 'nsfw', 'canceled', 'completed'].includes(j?.status)) return { state: 'failed', reason: String(j.status) };
    return { state: 'unknown', detail: `답 ${String(j?.status).slice(0, 40)}` };
  } catch (e: any) {
    return { state: 'unknown', detail: String(e?.name || e?.message || e).slice(0, 120) };
  }
}

/** 결과 받기 — https · 호스트 허용 목록 · 200MB 상한 · 임시 이름 → rename */
export async function engineDownload(c: CfEngineConfig, url: string, outAbs: string): Promise<number> {
  let u: URL;
  try { u = new URL(url); } catch { throw new CfToolError('CF_DOWNLOAD_URL'); }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || !c.fileHosts.some((h) => host === h || host.endsWith(`.${h}`))) throw new CfToolError('CF_DOWNLOAD_URL', host);
  const r = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(180_000) });
  if (!r.ok || !r.body) throw new CfToolError('CF_DOWNLOAD_FAILED', `${r.status}`);
  if (Number(r.headers.get('content-length') || 0) > CF_DOWNLOAD_MAX_BYTES) throw new CfToolError('CF_DOWNLOAD_TOO_LARGE');
  const tmp = `${outAbs}.part-${crypto.randomUUID()}`;
  const fh = await fsp.open(tmp, 'w');
  let total = 0;
  try {
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > CF_DOWNLOAD_MAX_BYTES) { await reader.cancel().catch(() => undefined); throw new CfToolError('CF_DOWNLOAD_TOO_LARGE'); }
      await fh.write(value);
    }
  } catch (e) {
    await fh.close().catch(() => undefined);
    await fsp.unlink(tmp).catch(() => undefined);
    throw e;
  }
  await fh.close();
  await fsp.rename(tmp, outAbs);
  return total;
}
