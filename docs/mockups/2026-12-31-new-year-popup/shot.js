// 시안 찍기: node docs/mockups/2026-12-31-new-year-popup/shot.js (첫 번 = 로그인 화면 배경도 받는다)
const path = require('path'), fs = require('fs');
const puppeteer = require('../../../packages/backend/node_modules/puppeteer');
const D = __dirname.replace(/\\/g, '/'), OUT = process.argv[2] || D;
(async () => {
  const b = await puppeteer.launch({ headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--allow-file-access-from-files'] });
  for (const [name, width, height] of [['wide', 1440, 860], ['phone', 390, 844]]) {
    if (fs.existsSync(`${D}/login-${name}.jpg`)) continue;
    const p = await b.newPage(); await p.setViewport({ width, height });
    await p.evaluateOnNewDocument(() => localStorage.setItem('loginPolicyNoticeHiddenOn', new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })));
    await p.goto('https://hanjul.ai/login', { waitUntil: 'networkidle2', timeout: 40000 }); await new Promise((r) => setTimeout(r, 1500));
    await p.screenshot({ path: `${D}/login-${name}.jpg`, type: 'jpeg', quality: 80 }); await p.close();
  }
  for (const v of process.argv[3] ? [process.argv[3]] : ['end', 'new']) for (const [name, width, height, s] of [['wide', 1440, 860, 1.5], ['low', 1280, 680, 1], ['phone', 390, 844, 2], ['small', 320, 640, 1]]) {
    const p = await b.newPage(); await p.setViewport({ width, height, deviceScaleFactor: s });
    await p.goto(`file:///${D}/index.html?v=${v}`, { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready); await new Promise((r) => setTimeout(r, 1900));
    const m = await p.evaluate(() => { const q = (s) => document.querySelector(s), w = q('.win').getBoundingClientRect(), o = q('.body'); const f = q('.foot').getBoundingClientRect(); return { foot: Math.round(w.bottom - f.bottom), win: [Math.round(w.width), Math.round(w.height)], scroll: o.scrollHeight - o.clientHeight, wide: document.documentElement.scrollWidth - innerWidth, inWide: o.scrollWidth - o.clientWidth, last: [...document.querySelectorAll('dd')].map((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))).join('') }; });
    console.log(v, name, JSON.stringify(m)); await p.screenshot({ path: path.join(OUT, `${v}-${name}.png`) }); await p.close();
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
