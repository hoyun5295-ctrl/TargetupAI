// 금강제화 시안의 휴대폰용 그림 넷(현관 첫 화면 · 수선 안내 전체 · 이메일 · 행사 페이지)을 뜬다 — gen_kumkang_examples.ts 를 돌린 뒤 실행 · 인자 full = 확인용으로 전체를 scratch 에
const path = require('path');
const puppeteer = require('C:/Users/ceo/projects/targetup/packages/backend/node_modules/puppeteer');
const A = path.resolve(__dirname, '../assets/kumkang/ex').replace(/\\/g, '/');
const check = process.argv[2] === 'full';
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--allow-file-access-from-files'] });
  for (const [file, out, height] of [['dm-entry', 'first-entry', 800], ['dm-repair', 'full-repair', 0], ['mail', 'first-mail', 740], ['event', 'first-event', 800]]) { // 한 탭씩(뒤에 있는 탭은 늦게 부르는 그림을 안 불러온다)
    const page = await browser.newPage();
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.setViewport({ width: 390, height: height || 800, deviceScaleFactor: 2 });
    await page.goto(`file:///${A}/${file}.html`, { waitUntil: 'load' });
    await page.evaluate(async () => { await document.fonts.ready; for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, 400)); });
    const broken = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).length);
    if (broken) throw new Error(`${file} 그림 ${broken}장이 안 열림`);
    const to = check ? path.resolve(__dirname, `../../../../scratch/kumkang-pitch/full-${file}.jpg`) : `${A}/img/${out}.jpg`;
    await page.screenshot({ path: to, type: 'jpeg', quality: 84, fullPage: check || !height });
    console.log(file, await page.evaluate(() => document.documentElement.scrollHeight));
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
