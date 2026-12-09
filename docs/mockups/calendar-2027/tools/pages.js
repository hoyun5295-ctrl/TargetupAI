// 시안 페이지(mockups-static · 8791 이 떠 있어야 함)를 쪽마다 이미지로 찍는다
// node tools/pages.js <출력 폴더> <배율> [파일 이름 앞말]
// 예) node tools/pages.js out 1            (확인용 · 쪽 너비 1800)
//     node tools/pages.js "C:/Users/ceo/Downloads/한줄로-달력-2027-시안" 2 "한줄로달력2027-"   (3600×2400)
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.resolve(__dirname, '../../../..');
const puppeteer = require(path.join(ROOT, 'packages/backend/node_modules/puppeteer'));
const dir = path.join(os.homedir(), '.cache/puppeteer/chrome');
const v = fs.readdirSync(dir).sort((a, b) => parseInt(b.split('-')[1], 10) - parseInt(a.split('-')[1], 10))[0];
(async () => {
  const [out, scale = '1', pre = ''] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await puppeteer.launch({ headless: true, executablePath: path.join(dir, v, 'chrome-win64/chrome.exe') });
  const p = await b.newPage();
  await p.setViewport({ width: 1920, height: 1200, deviceScaleFactor: 1 });
  await p.goto(`http://localhost:8791/calendar-2027/?v=${Date.now()}`, { waitUntil: 'networkidle0' });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(out, `${pre}전체보기.jpg`), fullPage: true, quality: 85 });
  // 쪽마다 = 쪽 너비 1800px 로 키워 찍는다
  await p.setViewport({ width: 1880, height: 1300, deviceScaleFactor: Number(scale) });
  await p.addStyleTag({ content: '.grid{grid-template-columns:1800px !important}' });
  const els = await p.$$('.page');
  const names = ['00-표지', ...Array.from({ length: 12 }, (_, i) => `${String(i + 1).padStart(2, '0')}월-뒷면`), '13-뒷표지'];
  for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(out, `${pre}${names[i]}.png`) });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
