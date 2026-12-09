// 한 쪽을 그림으로 뜬다(인쇄 모양 = 움직임 끝 장면) · 제안서 29쪽에 넣는 「함께 드리는 예시 보고서」 표지용
// 실행: node marketing/proposals/2026-11-hanjul-proposal/tools/shot_cover.js consulting-attrangs.html c1 assets/example-report-cover.png
const path = require('path');
const puppeteer = require('C:/Users/ceo/projects/targetup/packages/backend/node_modules/puppeteer');
const DIR = 'C:/Users/ceo/projects/targetup/marketing/proposals/2026-11-hanjul-proposal/';
(async () => {
  const [file, id, out] = process.argv.slice(2);
  if (!file || !id || !out) { console.log('사용법: shot_cover.js <html> <쪽 id> <저장 경로(폴더 기준)>'); process.exitCode = 1; return; }
  const browser = await puppeteer.launch({ headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });
  await page.emulateMediaType('print');
  await page.goto('file:///' + DIR + file, { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  const el = await page.$('#' + id);
  if (!el) throw new Error('쪽 없음 ' + id);
  // ★1116 Codex 1R — 그 쪽의 그림이 하나라도 안 열렸으면 저장(덮어쓰기) 전에 멈춘다
  const broken = await page.evaluate(async (sid) => {
    const imgs = [...document.querySelectorAll('#' + sid + ' img')];
    await Promise.all(imgs.map((im) => (im.complete ? 0 : new Promise((ok) => { im.onload = im.onerror = ok; }))));
    return imgs.filter((im) => !im.naturalWidth).map((im) => im.getAttribute('src'));
  }, id);
  if (broken.length) throw new Error('안 열린 그림: ' + broken.join(', '));
  await el.screenshot({ path: path.join(DIR, out) });
  console.log('저장', out);
  await browser.close();
})();
