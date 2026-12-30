// 폴라초이스 시안의 휴대폰용 그림 넷(진열대 첫 화면 · 멤버십 전체 · 이메일 · 행사 페이지)을 뜬다 — gen_paulaschoice_examples.ts 를 돌린 뒤 실행
const path = require('path');
const puppeteer = require('C:/Users/ceo/projects/targetup/packages/backend/node_modules/puppeteer');
const A = path.resolve(__dirname, '../assets/paulaschoice/ex').replace(/\\/g, '/');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--allow-file-access-from-files'] });
  for (const [file, out, height] of [['dm-shelf', 'first-shelf', 800], ['dm-member', 'full-member', 0], ['mail', 'first-mail', 740], ['event', 'first-event', 800]]) {
    const page = await browser.newPage();
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.setViewport({ width: 390, height: height || 800, deviceScaleFactor: 2 });
    await page.goto(`file:///${A}/${file}.html`, { waitUntil: 'load' });
    await page.evaluate(async () => { await document.fonts.ready; for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, 200)); });
    const broken = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).length);
    if (broken) throw new Error(`${file} 그림 ${broken}장이 안 열림`);
    await page.screenshot({ path: `${A}/img/${out}.jpg`, type: 'jpeg', quality: 84, fullPage: !height });
  }
  // 메일에 넣을 그림 한 장(1200×750 · 1쪽과 같은 구도 · 단추와 QR 은 빼고) — 깃 밖 scratch 로 낸다
  const mail = await browser.newPage(); await mail.setViewport({ width: 1200, height: 750 });
  await mail.goto('file:///' + path.resolve(__dirname, '../proposal-paulaschoice.html').replace(/\\/g, '/'), { waitUntil: 'load' });
  await mail.addStyleTag({ content: '.meet,.qr1,.hud-dots,.onwide{display:none!important}' }); await new Promise((r) => setTimeout(r, 700));
  await mail.screenshot({ path: path.resolve(__dirname, '../../../../scratch/paulaschoice-pitch/메일그림.jpg'), type: 'jpeg', quality: 88 });
  await browser.close();
  console.log('끝');
})().catch((e) => { console.error(e); process.exit(1); });
