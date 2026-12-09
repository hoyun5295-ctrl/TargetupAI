// 요금제 안내 HTML → PNG(2배) · 넘침 · 글자 크기 점검
const puppeteer = require('C:/Users/ceo/projects/targetup/packages/backend/node_modules/puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1200, deviceScaleFactor: 2 });
  await page.goto('file:///C:/Users/ceo/projects/targetup/marketing/proposals/2026-11-hanjul-proposal/pricing-plans.html', { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  const info = await page.evaluate(() => {
    const sh = document.getElementById('sheet').getBoundingClientRect();
    let minFs = 99, minTxt = '';
    const over = [];
    document.querySelectorAll('#sheet *').forEach((el) => {
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (hasText) { const fs = parseFloat(getComputedStyle(el).fontSize); if (fs < minFs) { minFs = fs; minTxt = el.textContent.trim().slice(0, 20); } }
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible') over.push(el.className);
    });
    const cards = [...document.querySelectorAll('.card')].map((c) => Math.round(c.getBoundingClientRect().height));
    const ops = [...document.querySelectorAll('.op')].map((c) => Math.round(c.getBoundingClientRect().bottom));
    return { w: sh.width, h: sh.height, minFs, minTxt, over, cards, ops };
  });
  console.log(JSON.stringify(info));
  const el = await page.$('#sheet');
  await el.screenshot({ path: process.argv[2] });
  await browser.close();
})();
