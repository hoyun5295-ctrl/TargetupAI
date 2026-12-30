/**
 * ★ 2026-12-28 C214 CT 영상 소리(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §5 · §7)
 *
 * 상품 CF 의 나레이션 자리 · 음악 15초 자르기 · 섞기 — 영상 일꾼(video-cf-jobs) · 음악 바꾸기 · 음원 스튜디오(15초 판 · 파형)가 같이 부른다.
 * 값 = 1228 실물 세 판에서 통과한 것(목소리 -17 · 음악 -19 · 노래만 -16.5 LUFS · 말할 때 음악 낮춤 · 끝나는 박 13.1초).
 * 소리 필터는 낱개마다 꼴(표본 · 채널)을 적는다(옛 ffmpeg 이 채널 꼴을 못 고름 · 1228).
 */
import fsp from 'fs/promises';
import { CfToolError, cfFfmpeg, cfFfprobe, runTool } from './video-cf-tools';

export const CF_SOUND_SEC = 15;
const VOICE_LUFS = -17;
const MUSIC_LUFS = -19;
const MUSIC_ALONE_LUFS = -16.5;
const HIT_AT = 13.1;
const ENV_STEP = 0.05;
const STEREO = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';
const MONO = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=mono';
/** 길이 고정 = 앞을 0초부터 · 모자라면 무음 · 넘치면 자름 */
const FIX15 = `aresample=48000:async=1:first_pts=0,apad,atrim=0:${CF_SOUND_SEC}`;

const ff = async (args: string[], code: string, ms = 120_000) => {
  const r = await runTool(cfFfmpeg(), ['-hide_banner', '-y', ...args], ms);
  if (r.code !== 0) throw new CfToolError(code, r.stderr.slice(-300));
  return r;
};

/** 소리 길이(초) */
export async function cfSoundSec(abs: string): Promise<number> {
  const r = await runTool(cfFfprobe(), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', abs], 30_000);
  const n = Number(r.stdout.trim());
  if (r.code !== 0 || !(n > 0)) throw new CfToolError('CF_SOUND_READ', r.stderr.slice(0, 200));
  return n;
}

/** 크기 줄기(0.05초마다 0 ~ 1) — 끝나는 박 찾기 · 파형 그림이 같이 읽는다 */
export async function cfEnvelope(abs: string): Promise<number[]> {
  const raw = `${abs}.pcm`;
  try {
    await ff(['-i', abs, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', raw], 'CF_SOUND_READ');
    const b = await fsp.readFile(raw);
    const n = 8000 * ENV_STEP;
    const out: number[] = [];
    for (let i = 0; i + n <= b.length / 2; i += n) {
      let s = 0;
      for (let k = 0; k < n; k++) { const v = b.readInt16LE((i + k) * 2) / 32768; s += v * v; }
      out.push(Math.sqrt(s / n));
    }
    return out;
  } finally { await fsp.rm(raw, { force: true }).catch(() => undefined); }
}

/** 파형 n칸(가장 큰 칸 = 1) */
export function cfPeaks(env: number[], n = 60): number[] {
  if (!env.length) return Array(n).fill(0);
  const cells = Array.from({ length: n }, (_, i) => Math.max(...env.slice(Math.floor((i * env.length) / n), Math.max(Math.floor((i * env.length) / n) + 1, Math.floor(((i + 1) * env.length) / n)))));
  const top = Math.max(...cells, 1e-6);
  return cells.map((v) => Math.round((v / top) * 100) / 100);
}

/**
 * 15초를 자를 시작 자리 — 마지막 큰 소리(갑자기 커지는 자리 · 전체 큰 소리의 절반 넘음)를 13.1초에 오게 = 노래가 끝나는 느낌으로 닫힌다 ·
 * 15초 이하 · 못 찾음 = 처음부터.
 */
export function musicStartOf(env: number[]): number {
  if (env.length * ENV_STEP <= CF_SOUND_SEC + 0.2) return 0;
  const loud = [...env].sort((a, b) => a - b)[Math.floor(env.length * 0.95)] * 0.5;
  for (let i = env.length - 1; i >= 4; i--) {
    const before = (env[i - 4] + env[i - 3] + env[i - 2] + env[i - 1]) / 4;
    if (env[i] >= loud && env[i] > before * 1.35) return Math.max(0, Math.round((i * ENV_STEP - HIT_AT) * 100) / 100);
  }
  return 0;
}

const AAC = ['-ar', '48000', '-ac', '2', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];
const AI_MARK = ['-map_metadata', '-1', '-metadata', 'comment=AI 생성 음원'];
/** 음악 → 영상에 까는 15초 판(m4a · 앞 0.12초 켜짐 · 뒤 1초 꺼짐) · env = 이미 잰 크기 줄기 */
export async function cutMusic15(inAbs: string, outAbs: string, env?: number[]): Promise<void> {
  const start = musicStartOf(env ?? await cfEnvelope(inAbs));
  await ff(['-ss', start.toFixed(2), '-i', inAbs, '-vn', '-af', `${STEREO},${FIX15},afade=t=in:st=0:d=0.12,afade=t=out:st=${CF_SOUND_SEC - 1}:d=1`, ...AAC, ...AI_MARK, outAbs], 'CF_MUSIC_CUT');
}
/** 받은 소리 → 내려받는 파일 · MP3 = 받은 그대로(엔진이 넣은 AI 생성 출처 표식 C2PA 를 지우지 않음 · 엔진 안내 「나눠 줄 때 남길 것」) · 그 밖 = m4a + AI 생성 표시 */
export async function copyAudio(inAbs: string, outAbs: string, mp3: boolean): Promise<void> {
  if (mp3) await fsp.copyFile(inAbs, outAbs);
  else await ff(['-i', inAbs, '-vn', ...AAC, ...AI_MARK, outAbs], 'CF_SOUND_COPY');
}

/** 전체 크기(LUFS) — 무음 = null */
async function loudness(abs: string): Promise<number | null> {
  const r = await ff(['-i', abs, '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], 'CF_SOUND_READ');
  const m = /"input_i"\s*:\s*"(-?[0-9.]+|-inf)"/.exec(r.stderr);
  const v = m ? Number(m[1]) : NaN;
  return Number.isFinite(v) && v > -60 ? v : null;
}

/** 받은 목소리 → 앞뒤 무음을 뺀 모노 48k WAV(줄 길이 = 실제 말 길이) */
export async function trimVoice(inAbs: string, outAbs: string): Promise<void> {
  const cut = (keep: number) => `silenceremove=start_periods=1:start_silence=${keep}:start_threshold=-48dB`;
  await ff(['-i', inAbs, '-vn', '-af', `${MONO},${cut(0.03)},areverse,${cut(0.08)},areverse`, '-c:a', 'pcm_s16le', outAbs], 'CF_VOICE_TRIM');
  if (await cfSoundSec(outAbs) < 0.3) throw new CfToolError('CF_VOICE_TRIM', 'empty');
}

export interface NarrationFit { tempo: number; at: number[]; end: number[] }
/**
 * 나레이션 자리 — 줄 k 시작 = 그 컷 시작 + 0.25초 와 앞 줄 끝 + 0.12초 중 늦은 쪽 · 다 들어가는 가장 느린 속도(1.0 ~ 1.2 · 줄마다 같은 속도) ·
 * 마지막 줄 끝 = 14.6초 안 · 안 들어감 = null.
 */
export function fitNarration(durations: number[], cutStarts: number[]): NarrationFit | null {
  for (let p = 100; p <= 120; p += 2) {
    const tempo = p / 100;
    const at: number[] = [];
    const end: number[] = [];
    durations.forEach((d, k) => {
      const s = Math.max((cutStarts[k] ?? 0) + 0.25, k ? end[k - 1] + 0.12 : 0);
      at.push(Math.round(s * 1000) / 1000);
      end.push(Math.round((s + d / tempo) * 1000) / 1000);
    });
    if (end.length && end[end.length - 1] <= 14.6) return { tempo, at, end };
  }
  return null;
}

/** 나레이션 줄들 → 15초 목소리 한 줄(WAV) */
export async function layNarration(lines: string[], fit: NarrationFit, outAbs: string): Promise<void> {
  const graph = [
    ...lines.map((_, i) => `[${i}:a]${MONO},highpass=f=70,atempo=${fit.tempo},adelay=${Math.round(fit.at[i] * 1000)}:all=1[a${i}]`),
    `${lines.map((_, i) => `[a${i}]`).join('')}amix=inputs=${lines.length}:normalize=0:duration=longest,${FIX15}[out]`,
  ].join(';');
  await ff([...lines.flatMap((l) => ['-i', l]), '-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_s16le', outAbs], 'CF_NARRATION_LAY');
}

/** 목소리(없으면 null) + 음악 15초 판(없으면 null) → 영상에 싣는 소리 한 줄(48k 스테레오 WAV) · 둘 다 없음 = 무음 */
export async function mixCfSound(voice: string | null, music: string | null, outAbs: string): Promise<void> {
  const [v, m] = await Promise.all([voice ? loudness(voice) : null, music ? loudness(music) : null]);
  const gain = (now: number, want: number) => `volume=${(want - now).toFixed(2)}dB`;
  const end = `${FIX15},alimiter=limit=0.84:level=disabled`;
  const out = ['-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', outAbs];
  if (v !== null && m !== null) {
    const graph = `[0:a]${STEREO},${gain(v, VOICE_LUFS)},asplit=2[v][key];[1:a]${STEREO},${gain(m, MUSIC_LUFS)}[m];`
      + `[m][key]sidechaincompress=threshold=0.02:ratio=5:attack=25:release=380[md];[v][md]amix=inputs=2:normalize=0:duration=longest,volume=3dB,${end}[out]`;
    await ff(['-i', voice!, '-i', music!, '-filter_complex', graph, '-map', '[out]', ...out], 'CF_SOUND_MIX');
  } else if (v !== null || m !== null) {
    await ff(['-i', (v !== null ? voice : music)!, '-vn', '-af', `${STEREO},${v !== null ? gain(v, VOICE_LUFS) : gain(m!, MUSIC_ALONE_LUFS)},volume=3dB,${end}`, ...out], 'CF_SOUND_MIX');
  } else {
    await ff(['-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo`, '-t', String(CF_SOUND_SEC), ...out], 'CF_SOUND_MIX');
  }
}
