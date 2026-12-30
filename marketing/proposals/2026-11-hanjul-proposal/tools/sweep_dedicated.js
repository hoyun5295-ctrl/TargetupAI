// 전용 제안 페이지 — 창 크기마다 「만나기」 단추가 쪽의 그림 · 글을 가리는지, 휴대폰 폭마다 옆으로 넘치는지 잰다(1분 안)
//   node tools/sweep_dedicated.js proposal-paulaschoice.html
'use strict';
const path = require('path');
const puppeteer = require('../../../../packages/backend/node_modules/puppeteer');
const file = 'file:///' + path.resolve(__dirname, '..', process.argv[2]).replace(/\\/g, '/');
(async () => {
  const b = await puppeteer.launch({ headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--allow-file-access-from-files'] });
  const g = await b.newPage(); const bad = []; let n = 0;
  const settle = () => g.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await g.setViewport({ width: 1280, height: 720 }); await g.goto(file, { waitUntil: 'load' });
  for (let w = 480; w <= 2560; w += 104) for (let h = 300; h <= 1440; h += 57) {
    await g.setViewport({ width: w, height: h }); await settle(); n++;
    if (await g.evaluate(() => matchMedia('(orientation: portrait) and (max-width: 700px)').matches)) continue;
    const hit = await g.evaluate(() => {
      const m = document.querySelector('.meet').getBoundingClientRect(), out = [];
      document.querySelectorAll('.sec').forEach((sec) => {
        const s = sec.querySelector('.slide'), y0 = sec.getBoundingClientRect().top; if (s.id === 'p11') return;
        s.querySelectorAll('img, iframe, video, button, h1, h2, h3, p, b, td, dt, dd, .band, .pane, .xphone, .card, .tray, .paper, .sheet, .scr').forEach((e) => {
          const r = e.getBoundingClientRect(); if (!r.width || !r.height) return;
          if (r.left < m.right - 2 && r.right > m.left + 2 && r.top - y0 < m.bottom - 2 && r.bottom - y0 > m.top + 2) out.push(s.id + ' ' + (e.className || e.tagName));
        });
      });
      return [...new Set(out)];
    });
    if (hit.length) bad.push(`${w}x${h} ${hit.slice(0, 4).join(' / ')}`);
  }
  console.log(`넓은 화면 ${n}가지 · 가림 ${bad.length}`, bad.slice(0, 12));
  const over = [];
  for (const [w, h] of [[320], [344], [360], [375], [390], [412], [430], [480], [540], [600], [700], [667, 375], [740, 360], [844, 390], [932, 430]]) { // 뒤의 넷 = 가로로 눕힌 휴대폰
    await g.setViewport({ width: w, height: h || 1000, isMobile: true, hasTouch: true }); await settle();
    if (!(await g.evaluate(() => getComputedStyle(document.querySelector('.top')).display === 'flex'))) over.push(`${w} 휴대폰 모양이 아님`);
    const o = await g.evaluate(() => [...document.querySelectorAll('.slide *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => (e.closest('.slide').id + ' ' + (e.className || e.tagName))));
    if (o.length) over.push(`${w} ${[...new Set(o)].slice(0, 5).join(' / ')}`);
  }
  console.log('휴대폰 15가지(가로 4) · 넘침', over.length, over);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
