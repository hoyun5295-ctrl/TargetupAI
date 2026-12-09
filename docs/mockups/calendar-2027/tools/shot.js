// 홍보 영상 4판(index.html)을 시각 t 로 맞춰 화면을 찍는다 · 영상 폴더에는 쓰지 않는다
// node tools/shot.js <출력 폴더> <배율> <t1,t2,...> [solid]
// 예) node tools/shot.js raw 3 34.6,129.2,119.8,133.7,237.5,262.6,228.2,156.2,75.7,197.1,138.2,274.8
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.resolve(__dirname, '../../../..');
const FILM = path.join(ROOT, 'marketing/promo/2026-11-hanjul-ai-v4');
const puppeteer = require(path.join(ROOT, 'packages/backend/node_modules/puppeteer'));
function chrome() {
  const dir = path.join(os.homedir(), '.cache/puppeteer/chrome');
  const vers = fs.existsSync(dir) ? fs.readdirSync(dir).sort((a, b) => parseInt(b.split('-')[1], 10) - parseInt(a.split('-')[1], 10)) : [];
  for (const v of vers) { const exe = path.join(dir, v, 'chrome-win64/chrome.exe'); if (fs.existsSync(exe)) return exe; }
}
(async () => {
  const [out, scale, list] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await puppeteer.launch({ headless: true, executablePath: chrome(), args: ['--allow-file-access-from-files', '--force-color-profile=srgb', '--font-render-hinting=none'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1920, height: 1080, deviceScaleFactor: Number(scale) });
  await p.goto('file:///' + FILM.replace(/\\/g, '/') + '/index.html');
  await p.evaluate(() => window.ready);
  // 앞에서부터 차례로 맞춘다(장면 상태가 앞 시각에 기대는 경우)
  let last = 0;
  for (const t of list.split(',').map(Number).sort((a, c) => a - c)) {
    await p.evaluate((x, y) => { for (let s = x; s < y; s += 1 / 30) window.seek(s); window.seek(y); }, last, t);
    last = t;
    // solid = 여는 장 할 일 목록 위끝의 걷히는 줄(움직임 효과)을 진하게 · 인쇄 정지 그림용(2쪽 3안)
    if (process.argv[5] === 'solid') await p.evaluate(() => document.querySelectorAll('[data-g="todo"] > .a').forEach((r) => { const o = Number(r.style.opacity); if (o > 0.05 && o < 1) r.style.opacity = '1'; }));
    await p.screenshot({ path: path.join(out, `f${t.toFixed(1)}.png`) });
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
