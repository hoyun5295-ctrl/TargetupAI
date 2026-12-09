// 2쪽 시안(page2.html · mockups-static 8791 이 떠 있어야 함)을 안마다 이미지로 찍는다
// node tools/page2.js <출력 폴더> <배율> [export]
// 예) node tools/page2.js out 1            (미리 보기 · 구멍 네모 겹침 · 1793×1276)
//     node tools/page2.js "C:/Users/ceo/Downloads/한줄로-달력-2027-시안" 2 export   (인쇄용 · 3586×2551 = 253×180mm 360dpi · 구멍 네모 없음)
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.resolve(__dirname, '../../../..');
const puppeteer = require(path.join(ROOT, 'packages/backend/node_modules/puppeteer'));
const dir = path.join(os.homedir(), '.cache/puppeteer/chrome');
const v = fs.readdirSync(dir).sort((a, b) => parseInt(b.split('-')[1], 10) - parseInt(a.split('-')[1], 10))[0];
(async () => {
  const [out, scale = '1', mode = ''] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const b = await puppeteer.launch({ headless: true, executablePath: path.join(dir, v, 'chrome-win64/chrome.exe'), args: ['--force-color-profile=srgb'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1880, height: 1400, deviceScaleFactor: Number(scale) });
  await p.goto(`http://localhost:8791/calendar-2027/page2.html?v=${Date.now()}${mode === 'export' ? '&export' : ''}`, { waitUntil: 'networkidle0' });
  await p.evaluate(() => document.fonts.ready);
  await p.addStyleTag({ content: '.grid{grid-template-columns:1793px !important}.page{box-shadow:none !important}' });
  const els = await p.$$('.page');
  const names = ['1안-선언', '2안-목차', '3안-장면'];
  for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(out, `한줄로달력2027-2쪽-${names[i]}.png`) });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
