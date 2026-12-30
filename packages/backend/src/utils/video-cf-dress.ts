/**
 * ★ 2026-12-28 C214 CT 영상에 입히는 것(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §5 · §7)
 *   상품 CF 의 나레이션 네 줄 · 음악 만들기 → 실제 컷에 앉히기 → 저장 직전에 소리 · 자막 · 브랜드 화면을 얹을 재료(dressCf).
 *   일(DB · 차감 · 상태) = video-cf-jobs.ts · 소리 셈 · 섞기 = cf-sound.ts · 글자 그림 = cf-overlay.ts · 엔진 = audio-engine.ts.
 * 파일 규칙 = 임시 이름으로 만들고 확인한 뒤 이름을 바꿈 → 이름이 있으면 온전한 파일(다시 걸을 때 건너뜀 · 엔진을 두 번 부르지 않음).
 */
import crypto from 'crypto';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { makeMusic, makeVoice, type AudioVoice } from './audio-engine';
import { musicPromptOf } from './audio-studio';
import { brandDisplayNameOf } from './brand-scope';
import { renderCfOverlays, type CfOverlay } from './cf-overlay';
import { cfSoundSec, cutMusic15, fitNarration, layNarration, mixCfSound, trimVoice } from './cf-sound';
import { logoLooksWhite, studioLogoState } from './studio-logo';
import { judgeCfSpeech, type CfBrief, type CfPlan } from './video-cf';
import { CfToolError, cfAudio, cfFrameAt, cfSttModels, transcribeCf, type CfDressing } from './video-cf-tools';
import { CF_PRODUCT_CUTS } from './video-cf-product';

export const FIRST_MUSIC = 'music-0.m4a';
/** 마지막 브랜드 화면 = 초안에 처음 얹은 그 그림(음악 바꾸기 · 완성이 같이 씀 · 그 사이 회사 로고가 바뀌어도 확인한 화면 그대로) */
const BRAND_FILE = 'brand.png';
const VOICE_FILE = 'voice.wav';
const lineFile = (dir: string, i: number) => path.join(dir, `line-${i + 1}.wav`);
const tag = () => crypto.randomUUID().slice(0, 8);

export type Narration = { ok: true } | { ok: false; code: 'CF_NARRATION_FAILED' | 'CF_NARRATION_LONG'; message: string };
const NARRATION_FAILED = '나레이션을 대본대로 읽지 못했어요. 크레딧은 빠지지 않았어요. 어려운 낱말을 쉬운 말로 바꿔 다시 만들어 주세요.';
export const NARRATION_LONG = '나레이션이 장면보다 길어요. 크레딧은 빠지지 않았어요. 줄을 줄여 다시 만들어 주세요.';

/** 나레이션 네 줄 — 줄마다 만들고 두 받아쓰기로 대본과 견줌(다르면 한 번 더) → 계획한 컷에 들어가는지까지 · 영상 엔진을 부르기 전에 끝냄(싼 것부터) · 엔진 · 받아쓰기 오류 = 던짐(일꾼이 다시) */
export async function makeCfNarration(dir: string, lines: string[], voice: AudioVoice, names: string[], engine: typeof makeVoice = makeVoice): Promise<Narration> {
  const models = cfSttModels();
  if (!models) throw new CfToolError('CF_STT_OFF');
  const made = await Promise.all(lines.map(async (line, i): Promise<boolean> => {
    if (fs.existsSync(lineFile(dir, i))) return true;
    const base = path.join(dir, `.line-${i + 1}-${tag()}`);
    try {
      for (let k = 0; k < 2; k++) {
        const out = await engine(line, voice);
        if (!out.ok) { if (out.blocked) return false; throw new CfToolError('CF_NARRATION_ENGINE', out.detail); }
        await fsp.writeFile(`${base}.raw`, out.buf);
        await trimVoice(`${base}.raw`, `${base}.wav`);
        await cfAudio(`${base}.wav`, `${base}.stt.wav`);
        if (!judgeCfSpeech({ script: [line], transcripts: await transcribeCf(`${base}.stt.wav`, models), silences: [], lastCutStart: null, names }).ok) continue;
        await fsp.rename(`${base}.wav`, lineFile(dir, i));
        return true;
      }
      return false;
    } finally { await Promise.all(['.raw', '.wav', '.stt.wav'].map((x) => fsp.rm(base + x, { force: true }))).catch(() => undefined); }
  }));
  if (made.includes(false)) return { ok: false, code: 'CF_NARRATION_FAILED', message: NARRATION_FAILED };
  const seconds = await Promise.all(lines.map((_, i) => cfSoundSec(lineFile(dir, i))));
  return fitNarration(seconds, CF_PRODUCT_CUTS.map((c) => c.t0)) ? { ok: true } : { ok: false, code: 'CF_NARRATION_LONG', message: NARRATION_LONG };
}

/** 어울리게 만든 음악(auto) → 15초 판 · 콘셉트 글 때문에 막히면 글 없이 한 번 더 · 실패 = 던짐 */
export async function makeCfMusic(dir: string, concept: string, engine: typeof makeMusic = makeMusic): Promise<void> {
  const out = path.join(dir, FIRST_MUSIC);
  if (fs.existsSync(out)) return;
  const ask = (note: string) => engine(musicPromptOf({ kind: 'bgm', mood: 'warm', note }, 1));
  let a = await ask(concept);
  if (!a.ok && a.blocked && concept) a = await ask('');
  if (!a.ok) throw new CfToolError('CF_MUSIC_ENGINE', a.detail);
  const base = path.join(dir, `.music-${tag()}`);
  try {
    await fsp.writeFile(`${base}.raw`, a.buf);
    await cutMusic15(`${base}.raw`, `${base}.m4a`);
    await fsp.rename(`${base}.m4a`, out);
  } finally { await Promise.all(['.raw', '.m4a'].map((x) => fsp.rm(base + x, { force: true }))).catch(() => undefined); }
}

/** 실제 컷에 앉힌 소리 자리(한 번 정하면 초안 · 음악 바꾸기 · 완성이 같이 읽음 = checks.sound) */
export interface CfSoundPlace { cuts: number[]; at: number[]; end: number[]; tempo: number }
/** 실제 컷 시작들에 나레이션을 앉혀 voice.wav 로 · 안 들어감 = null · 나레이션 없음 = 자막 자리만 */
export async function placeCfNarration(dir: string, starts: number[], voiced: boolean): Promise<CfSoundPlace | null> {
  if (!voiced) return { cuts: starts, at: starts.map((s) => Math.round((s + 0.25) * 1000) / 1000), end: [], tempo: 1 };
  const files = starts.map((_, i) => lineFile(dir, i));
  const fit = fitNarration(await Promise.all(files.map(cfSoundSec)), starts);
  if (!fit) return null;
  const tmp = path.join(dir, `.voice-${tag()}.wav`);
  try {
    await layNarration(files, fit, tmp);
    await fsp.rename(tmp, path.join(dir, VOICE_FILE));
  } finally { await fsp.rm(tmp, { force: true }).catch(() => undefined); }
  return { cuts: starts, at: fit.at, end: fit.end, tempo: fit.tempo };
}

/** 글자 그림이 보이는 구간 — 자막 k = 그 줄 시작 ~ 다음 줄 시작 · 마지막 줄 자리 = 브랜드 화면(순수) */
export function overlayTimes(at: number[]): Array<{ from: number; to: number }> {
  return at.map((t, i) => ({ from: Math.max(0, t - 0.05), to: i + 1 < at.length ? at[i + 1] - 0.05 : 16 }));
}
/** 이름이 앉는 자리(cf-overlay .brand · 가로 6.5 ~ 93.5% · 세로 8.8 ~ 30%) · 지금 검정 글씨의 밝기 */
const BRAND_BOX = { x: 0.065, y: 0.088, w: 0.87, h: 0.212 };
const luma = (rgb: number[]) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
const INK = luma([0x18, 0x14, 0x0f]);
/** ★ C224 흰 글씨인가(순수) — 장마다 흰 · 검정 글씨의 대비를 재고 가장 나쁜 장이 더 나은 쪽 */
export function lightInkOf(walls: number[]): boolean {
  if (!walls.length) return false;
  const worst = (f: (l: number) => number) => Math.min(...walls.map(f));
  return worst((l) => 1.05 / (l + 0.05)) > worst((l) => (Math.max(l, INK) + 0.05) / (Math.min(l, INK) + 0.05));
}
/** 이름이 떠 있는 동안의 세 장(뜬 뒤 0.4초 · 가운데 · 끝 0.3초 앞 · 끝 = 받아 주는 가장 짧은 파일 14.5초)에서 이름 자리의 밝기 · 못 재면 false = 지금 검정 글씨 */
export async function brandWallDark(engineFile: string, from: number, to: number, base: string): Promise<boolean> {
  try {
    const walls: number[] = [];
    for (const [k, at] of [from + 0.4, (from + to) / 2, to - 0.3].entries()) {
      const abs = `${base}-wall-${k}.png`;
      try {
        const png = await cfFrameAt(engineFile, at, abs);
        const { width = 0, height = 0 } = await sharp(png).metadata();
        const area = { left: Math.round(width * BRAND_BOX.x), top: Math.round(height * BRAND_BOX.y), width: Math.round(width * BRAND_BOX.w), height: Math.round(height * BRAND_BOX.h) };
        walls.push(luma([...await sharp(png).extract(area).removeAlpha().toColourspace('srgb').resize(1, 1, { fit: 'fill' }).raw().toBuffer()]));
      } finally { await fsp.rm(abs, { force: true }).catch(() => undefined); }
    }
    return lightInkOf(walls);
  } catch (e: any) { console.warn('[video-cf] 이름 자리 밝기 못 잼 = 검정 글씨', e?.message); return false; }
}
/** 마지막 화면의 회사 로고 — 저장된 로고가 있고 · 적은 브랜드가 그 회사 브랜드일 때만(남의 브랜드 광고에 우리 로고가 뜨지 않게) · 밝은 벽의 흰 로고 · 어두운 벽의 그 밖 로고 = 글자로 */
async function brandLogoOf(companyId: string, brand: string, dark: boolean): Promise<string | null> {
  try {
    const flat = (t: string) => t.toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
    if (!flat(brand) || flat(await brandDisplayNameOf({ companyId, userId: null })) !== flat(brand)) return null;
    const l = await studioLogoState(companyId);
    return l.state === 'ready' && (await logoLooksWhite(l.png)) === dark ? `data:image/png;base64,${l.png.toString('base64')}` : null;
  } catch { return null; }
}

/**
 * 저장할 파일에 얹을 재료 — 얹을 것이 없는 일(사람 CF + 음악을 바꾼 적 없음) = 빈 값 = 지금 만들기 그대로.
 * srcDir = 원본 · 목소리 · 음악이 있는 폴더(완성 = 부모 시안 폴더) · workDir = 만든 파일을 둘 폴더 · 다 쓰면 drop().
 */
export async function dressCf(i: { companyId: string; srcDir: string; workDir: string; engineFile: string; brief: CfBrief; plan: CfPlan; place: CfSoundPlace | null }): Promise<CfDressing & { drop: () => Promise<void> }> {
  const product = i.brief.format === 'product';
  const now = i.brief.sound?.now ?? null;
  if (!product && !now) return { drop: async () => undefined };
  const music = now ? path.join(i.srcDir, path.basename(now.file)) : null;
  if (music && !fs.existsSync(music)) throw new CfToolError('CF_MUSIC_GONE');
  const base = path.join(i.workDir, `.dress-${tag()}`);
  const mine: string[] = [`${base}.wav`];
  const drop = async () => { await Promise.all(mine.map((f) => fsp.rm(f, { force: true }))).catch(() => undefined); };
  try {
    const voice = !product ? i.engineFile : i.brief.sound?.voice ? path.join(i.srcDir, VOICE_FILE) : null;
    await mixCfSound(voice, music, `${base}.wav`);
    if (!product) return { sound: `${base}.wav`, drop };
    if (!i.place) throw new CfToolError('CF_SOUND_PLACE');
    const times = overlayTimes(i.place.at);
    const last = times.length - 1;
    const list: Array<{ o: CfOverlay; from: number; to: number }> = [];
    if (i.brief.sound?.voice || !now?.song) i.plan.script.slice(0, last).forEach((s, k) => list.push({ o: { kind: 'caption', text: s.line }, ...times[k] }));   // 노래만 = 자막 없음(부르는 말과 다른 글이 뜨지 않게)
    const card = path.join(i.srcDir, BRAND_FILE);
    const kept = fs.existsSync(card);
    const dark = !kept && await brandWallDark(i.engineFile, times[last].from, 14.5, base);
    const brand: CfOverlay[] = kept ? [] : [{ kind: 'brand', brand: i.brief.brand, product: i.brief.product.name, logo: await brandLogoOf(i.companyId, i.brief.brand, dark), light: dark }];
    const pngs = await renderCfOverlays([...list.map((l) => l.o), ...brand]);
    if (!kept) {
      mine.push(`${base}-brand.png`);
      await fsp.writeFile(`${base}-brand.png`, pngs.pop()!);
      await fsp.rename(`${base}-brand.png`, card);
    }
    const overlays: NonNullable<CfDressing['overlays']> = [];
    for (const [k, png] of pngs.entries()) {
      const abs = `${base}-${k}.png`;
      mine.push(abs);
      await fsp.writeFile(abs, png);
      overlays.push({ abs, from: list[k].from, to: list[k].to });
    }
    overlays.push({ abs: card, ...times[last] });
    return { sound: `${base}.wav`, overlays, drop };
  } catch (e) { await drop(); throw e; }
}
