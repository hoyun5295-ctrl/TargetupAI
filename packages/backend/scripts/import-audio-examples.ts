/**
 * 음원 스튜디오 예시 소리 넣기 — 노트북 스크립트(★ 2026-12-28 C214 §14-5)
 *   서버에서 만든 소리(<예시 id>-<번호>.mp3 · 나레이션 = .wav) 가운데 고른 것을 프론트 정적 파일(128k mp3)로 넣고, 실제 소리에서 잰 길이 · 파형을 예시 표에 적는다.
 *   고른 표에 없는 예시 = 지금 있는 것 그대로. 돈 · DB · 서버 접촉 0.
 *
 * 실행: cd packages/backend && VIDEO_CF_FFMPEG=<ffmpeg> npx tsx scripts/import-audio-examples.ts <폴더> song-new=2 song-open=1 …
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { AUDIO_EXAMPLES } from '../src/content/audio-examples';
import { cfEnvelope, cfPeaks } from '../src/utils/cf-sound';
import { cfFfmpeg } from '../src/utils/video-cf-tools';

const OUT = path.resolve(__dirname, '../../frontend/public/hub/audio');
const TABLE = path.resolve(__dirname, '../src/content/audio-example-sounds.json');

(async () => {
  const [dir, ...picks] = process.argv.slice(2);
  const table = JSON.parse(fs.readFileSync(TABLE, 'utf8')) as Record<string, { seconds: number; peaks: number[] }>;
  for (const p of picks) {
    const [id, n] = p.split('=');
    if (!AUDIO_EXAMPLES.some((e) => e.id === id)) throw new Error(`표에 없는 예시 ${id}`);
    const src = ['mp3', 'wav'].map((x) => path.join(dir, `${id}-${n}.${x}`)).find((f) => fs.existsSync(f));
    if (!src) throw new Error(`소리 없음 ${id}-${n}`);
    const out = path.join(OUT, `${id}.mp3`);
    execFileSync(cfFfmpeg(), ['-y', '-v', 'error', '-i', src, '-vn', '-af', 'loudnorm=I=-16:TP=-1.5', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '128k', '-map_metadata', '-1', '-metadata', 'comment=AI 생성 음원', out]);
    const env = await cfEnvelope(out);
    table[id] = { seconds: Math.round(env.length * 0.05 * 10) / 10, peaks: cfPeaks(env) };
    console.log(id, `${table[id].seconds}초`, `${Math.round(fs.statSync(out).size / 1024)}KB`);
  }
  const sorted = Object.fromEntries(AUDIO_EXAMPLES.filter((e) => table[e.id]).map((e) => [e.id, table[e.id]]));
  fs.writeFileSync(TABLE, `${JSON.stringify(sorted)}\n`);
  const left = AUDIO_EXAMPLES.filter((e) => !sorted[e.id]).map((e) => e.id);
  console.log(left.length ? `아직 소리가 없는 예시 ${left.length}: ${left.join(' ')}` : '예시 열둘 모두 소리가 있음');
  process.exit(0);   // 물려 들어온 DB 풀이 프로그램을 붙잡지 않게
})().catch((e) => { console.error(e?.message || e); process.exit(1); });
