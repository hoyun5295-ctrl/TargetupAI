/**
 * 전용 제안 4쪽의 15초 영상 — 엔진이 만든 화면에 자막 · 음악(있으면 나레이션) · 브랜드 화면을 얹는다(영상 스튜디오와 같은 함수 · 비용 0)
 *   쓰기(PowerShell · packages/backend 에서):
 *     $env:VIDEO_CF_FFMPEG='…/ffmpeg.exe'; $env:TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}'
 *     npx ts-node -T -P tsconfig.json <이 파일> <엔진 영상.mp4> <낼 파일.mp4> <첫 화면.jpg> [설정.json]
 *   다음 업체 = 설정 파일 { lines: 셋, brand, product, music, voices?: 넷 } · 줄마다 컷 하나 · 혜택 · 효능 말 0 · 넷째 줄 = 브랜드 화면(상품 이름)
 *   설정에 voices 가 있으면(VIDEO_CF_FFPROBE 도 필요) 첫 화면 옆에 따로 듣는 music.m4a · voice.m4a 도 낸다 · 목소리가 15초 안에 안 들어가면 음악만 쓴다
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
const R = 'C:/Users/ceo/projects/targetup/packages';
const { cfSoundSec, copyAudio, cutMusic15, fitNarration, layNarration, mixCfSound, trimVoice } = require(`${R}/backend/src/utils/cf-sound`);
const { cfOverlayHtml } = require(`${R}/backend/src/utils/cf-overlay`);
const { cfSceneTimes, normalizeCfMp4 } = require(`${R}/backend/src/utils/video-cf-tools`);
const { viralFontDataUrl } = require(`${R}/backend/src/utils/viral-order`);
const puppeteer = require(`${R}/backend/node_modules/puppeteer`);

const SET = process.argv[5] ? JSON.parse(fs.readFileSync(process.argv[5], 'utf8')) : {
  lines: ['새해 첫 루틴,', '한 방울부터 시작합니다.', '하나씩, 내 순서대로.'], brand: '폴라초이스', product: '셀룰러유스 롱제비티 세럼',
  music: `${R}/frontend/public/hub/audio/bgm-calm.mp3`, voices: null,
};
const PLAN = [0, 4, 7.4, 11]; // 컷이 바뀌는 계획 시각(실제 바뀐 자리를 0.9초 안에서 찾아 맞춘다)

(async () => {
  const [engine, out, still] = process.argv.slice(2);
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'pitch-cf-'));
  const scenes: number[] = await cfSceneTimes(engine);
  const cut = PLAN.map((t, i) => (i ? scenes.find((s) => Math.abs(s - t) <= 0.9) ?? t : 0));
  console.log('장면 바뀜', scenes.join(' '), '· 컷 시작', cut.join(' '));
  await cutMusic15(SET.music, `${T}/music.m4a`);
  let voice: string | null = null;
  if (SET.voices) {
    const said = SET.voices.map((_: string, i: number) => `${T}/v${i}.wav`), secs: number[] = [];
    for (const [i, v] of SET.voices.entries()) { await trimVoice(v, said[i]); secs.push(await cfSoundSec(said[i])); }
    const fit = fitNarration(secs, cut);
    console.log('나레이션', secs.map((n) => n.toFixed(2)).join(' '), fit ? `속도 ${fit.tempo} · 시작 ${fit.at.join(' ')} · 끝 ${fit.end.join(' ')}` : '15초 안에 안 들어감 = 음악만');
    if (fit) await layNarration(said, fit, (voice = `${T}/voice.wav`));
    // 따로 듣는 두 파일 = 영상 속과 같은 소리를 크기만 맞춰(목소리는 쓴 판에서만)
    for (const [name, v, m] of [['music', null, `${T}/music.m4a`], ['voice', voice, null]] as const) {
      const to = path.join(path.dirname(still), `${name}.m4a`); fs.rmSync(to, { force: true });
      if (v || m) { await mixCfSound(v, m, `${T}/${name}-alone.wav`); await copyAudio(`${T}/${name}-alone.wav`, to, false); }
    }
  }
  await mixCfSound(voice, `${T}/music.m4a`, `${T}/mix.wav`);
  const list = [...SET.lines.map((text: string) => ({ kind: 'caption', text })), { kind: 'brand', brand: SET.brand, product: SET.product, logo: null }];
  const browser = await puppeteer.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const page = await browser.newPage(); await page.setViewport({ width: 1080, height: 1920 });
  const overlays: Array<{ abs: string; from: number; to: number }> = [];
  for (const [i, o] of list.entries()) {
    await page.setContent(cfOverlayHtml(o, viralFontDataUrl()), { waitUntil: 'load' }); await page.evaluate(() => (globalThis as any).document.fonts.ready);
    const abs = `${T}/ov-${i}.png`; await page.screenshot({ path: abs, omitBackground: true });
    overlays.push({ abs, from: cut[i] + (i === 3 ? 0.7 : 0.35), to: i < 3 ? cut[i + 1] - 0.1 : 16 });
  }
  await browser.close();
  const ff = (a: string[]) => { const r = spawnSync(process.env.VIDEO_CF_FFMPEG!, ['-hide_banner', '-y', ...a], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr.slice(-300)); return r.stderr; };
  const [, w, h] = /, (\d{3,4})x(\d{3,4})/.exec(spawnSync(process.env.VIDEO_CF_FFMPEG!, ['-hide_banner', '-i', engine], { encoding: 'utf8' }).stderr)!;
  const r = await normalizeCfMp4({ inAbs: engine, outAbs: out, stage: 'draft', width: Number(w), height: Number(h), markFrom: cut[3], once: false, sound: `${T}/mix.wav`, overlays });
  ff(['-ss', '3.4', '-i', out, '-frames:v', '1', '-q:v', '3', still]);
  console.log('끝', `${w}x${h}`, r.bytes);
  process.exit(0);
})().catch((e) => { console.error('실패', e?.message, String(e?.stack).slice(0, 500)); process.exit(1); });
