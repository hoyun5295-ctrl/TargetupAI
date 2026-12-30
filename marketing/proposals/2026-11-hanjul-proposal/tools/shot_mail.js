// 메일에 넣을 그림(1200×750) 셋 — shot_paulaschoice.js 의 메일 그림과 같은 방법(1쪽 구도 · 단추와 QR 없음)
const puppeteer = require('../../../../packages/backend/node_modules/puppeteer');
const R = 'C:/Users/ceo/projects/targetup/';
(async () => {
  const b = await puppeteer.launch({ headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--allow-file-access-from-files'] });
  for (const [id, name] of [['paulaschoice', '폴라초이스'], ['toun28', '톤28'], ['kumkang', '금강제화']]) { // 한 장씩(한꺼번에 찍으면 캡처가 실패한다)
    const p = await b.newPage(); await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]); await p.setViewport({ width: 1200, height: 750 });
    await p.goto(`file:///${R}marketing/proposals/2026-11-hanjul-proposal/proposal-${id}.html`, { waitUntil: 'load' });
    await p.addStyleTag({ content: '.meet,.qr1,.hud-dots,.onwide{display:none!important}' }); await p.evaluate(() => document.fonts.ready); await new Promise((r) => setTimeout(r, 1500));
    await p.screenshot({ path: `${R}scratch/c223/mail/메일그림-${name}.jpg`, type: 'jpeg', quality: 88 });
    await p.close();
  }
  await b.close(); console.log('끝');
})().catch((e) => { console.error(e); process.exit(1); });
