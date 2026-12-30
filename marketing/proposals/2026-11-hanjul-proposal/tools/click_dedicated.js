// 전용 제안 페이지 눌러 보기 — finish_dedicated.js 가 낸 파일을 서버처럼 내주고(실제 응답 정책 그대로 · 이 컴퓨터 안에서만) 단추를 진짜로 눌러 본다
//   node tools/click_dedicated.js <finish_dedicated 가 낸 폴더> [화면 그림을 남길 폴더]
//   만나기(실패 · 성공 · 끊김) · 소리(하나만 · 떠나면 꺼짐) · 행사 탭 · 윗분 링크 · 한 장 인쇄 · 휴대폰 · DM 한 장 · 바깥 요청 0 · 오류 0
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const B = path.resolve(__dirname, '../../../../packages/backend');
const puppeteer = require(`${B}/node_modules/puppeteer`);
const D = path.resolve(process.argv[2] || '.'), V = process.argv[3] && path.resolve(process.argv[3]);
const token = JSON.parse(fs.readFileSync(path.join(D, 'tokens.json'), 'utf8'));
const CSP = /'Content-Security-Policy': "([^"]+)"/.exec(fs.readFileSync(`${B}/src/utils/watch-alert.ts`, 'utf8'))[1];
const VISIT = '11111111-1111-4111-8111-111111111111', w = (ms) => new Promise((r) => setTimeout(r, ms));
let mode = 502, bad = 0; const got = [], errs = [], out = [];
const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, x); };
const srv = http.createServer((q, r) => {
  const m = /^\/api\/pitch\/([a-f0-9]{32})(\/reply)?$/.exec(new URL(q.url, 'http://x').pathname);
  if (m && m[2]) { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { got.push(b); if (!mode) return; r.writeHead(mode, { 'Content-Type': 'application/json' }); r.end('{}'); }); return; }
  if (!m) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP });
  r.end(fs.readFileSync(path.join(D, `${m[1]}.html`), 'utf8').replace(/<head>/i, `<head><script>window.hjlVisit='${VISIT}'</script>`));
});
srv.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${srv.address().port}/api/pitch/`;
  const b = await puppeteer.launch({ headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--autoplay-policy=user-gesture-required'] });
  const open = async (url, view) => {
    const g = await b.newPage();
    g.on('pageerror', (e) => errs.push(String(e).slice(0, 140))); g.on('console', (c) => { if (c.type() === 'error' && !/502/.test(c.text())) errs.push(c.text().slice(0, 160)); });
    g.on('request', (r) => { if (!/^(data:|about:|blob:)/.test(r.url()) && !r.url().startsWith(base)) out.push(r.url().slice(0, 80)); });
    await g.setViewport(view); await g.goto(base + url, { waitUntil: 'load' }); await w(500); return g;
  };
  const at = (g) => g.evaluate(() => document.querySelectorAll('.slide')[+document.querySelector('.deck').dataset.cur].id);
  const jump = async (g, id) => { await g.evaluate((q) => document.querySelectorAll('.hud-dots button')[[...document.querySelectorAll('.slide')].findIndex((s) => s.id === q)].click(), id); await w(1300); };
  // 지금 나는 소리 = 음소거가 풀려 도는 영상과 도는 음원 · 눌린 단추
  const heard = (g) => g.evaluate(() => {
    const v = document.querySelector('.film video'), a = [...document.querySelectorAll('audio')];
    return { on: [...(v.muted || v.paused ? [] : ['film']), ...a.filter((x) => !x.paused).map((x) => x.src ? x.parentNode.querySelector('[data-snd]').dataset.snd : '?')].join(), run: !v.paused, t: v.currentTime,
      down: [...document.querySelectorAll('#p4 [aria-pressed="true"]')].map((x) => x.dataset.snd).join(), off: [...document.querySelectorAll('#p4 button')].every((x) => x.disabled), text: [...document.querySelectorAll('#p4 button')].map((x) => x.textContent).join('/') };
  });
  const press = async (g, k) => { await g.click(k === 'film' ? '#p4 .snd' : `#p4 [data-snd="${k}"]`); await w(450); };
  try {
    const g = await open(token.page, { width: 1366, height: 768 });
    const kinds = await g.evaluate(() => { const k = [...document.querySelectorAll('#p4 [data-snd]')].map((x) => x.dataset.snd); return k.length ? k : ['film']; });
    const quiet = await g.evaluate(() => [...document.querySelectorAll('#p4 button')].map((x) => x.textContent).join('/'));
    // 4쪽 소리
    await jump(g, 'p4'); let h = await heard(g); ok('4쪽 = 소리 없이 재생', h.run && !h.on && !h.off);
    for (const k of kinds) { await press(g, k); h = await heard(g); ok(`${k} 누름 = 그 소리 하나만`, h.on === k && (h.down === k || kinds.length === 1) && (k !== 'film' || h.t < 1.3), `${h.on} · ${h.text}`); if (V && k === kinds[kinds.length - 1]) await g.screenshot({ path: `${V}/sound.png` }); }
    await press(g, kinds[kinds.length - 1]); h = await heard(g); ok('같은 단추 다시 = 꺼짐', !h.on && !h.down && h.text === quiet);
    for (const k of kinds) {
      await jump(g, 'p4'); await press(g, k); await g.keyboard.press('PageDown'); await w(1300); h = await heard(g);
      ok(`${k} 켠 채 넘기면 모두 멈춤`, (await at(g)) === 'p5' && !h.on && !h.run && h.off && h.text === quiet);
      await g.keyboard.press('Enter'); await w(300); h = await heard(g); ok('  넘긴 뒤 Enter = 그대로', !h.on && !h.run);
      await g.keyboard.press('Space'); await w(1300); h = await heard(g); ok('  넘긴 뒤 스페이스 = 다음 쪽', (await at(g)) === 'p6' && !h.on && !h.run);
    }
    if (kinds.includes('voice')) {
      await jump(g, 'p4'); await press(g, 'voice'); await g.evaluate(() => { const a = document.querySelectorAll('audio')[1]; a.currentTime = a.duration - 0.3; }); await w(900);
      h = await heard(g); ok('끝까지 들으면 저절로 꺼짐', !h.on && !h.down && h.text === quiet);
      ok('두 음원 = 15초', await g.evaluate(() => [...document.querySelectorAll('audio')].every((a) => Math.abs(a.duration - 15) < 0.2)));
    }
    // 휴대폰 틀 안을 누른 채 넘겨도 다음 글쇠가 바깥 쪽을 넘긴다
    await jump(g, 'p5'); await (await (await g.$('#p5 .win iframe')).contentFrame()).evaluate(() => { document.body.tabIndex = -1; document.body.focus(); }); await g.keyboard.press('PageDown'); await w(1300);
    const next = await at(g); await g.keyboard.press('ArrowUp'); await w(1300); const back = await at(g); await g.keyboard.press('Space'); await w(1300); ok('틀 안을 누른 뒤에도 글쇠가 바깥 쪽을 넘김', next === 'p6' && back === 'p5' && (await at(g)) === 'p6', `${next} ${back}`);
    // 행사 페이지 탭
    await jump(g, 'p5'); const ev = await (await g.$('#p5 .win iframe')).contentFrame(), tabs = (await b.pages()).length;
    await ev.evaluate(() => document.querySelectorAll('a[href^="#tu-evp"]')[1].click()); await w(1000);
    ok('행사 탭 = 틀 안에서만 · 새 창 0', (await b.pages()).length === tabs && (await ev.evaluate(() => scrollY)) > 200 && (await at(g)) === 'p5');
    // 만나기
    await g.click('.meet'); await w(1300);
    ok('만나기 = 마지막 쪽 · 위 단추 숨음', (await at(g)) === 'p11' && await g.evaluate(() => getComputedStyle(document.querySelector('.meet')).visibility === 'hidden'));
    for (const q of ['[data-fix=text]', '[data-fix=color]', '[data-when=next_am]', '[data-when=next_pm]']) await g.click(q);
    ok('고른 곳 글', (await g.$eval('.picked', (e) => e.textContent)) === '글, 색');
    const told = () => g.$eval('.told', (e) => e.textContent);
    await g.click('.send'); await w(400); ok('실패 = 다시 누를 수 있음', /전달하지 못했습니다/.test(await told()) && !(await g.$eval('.send', (e) => e.disabled)));
    mode = 200; await g.click('.send'); await w(400); ok('성공 = 잠금', /전달됐습니다/.test(await told()) && await g.$eval('.send', (e) => e.disabled));
    ok('보낸 값', got.length === 2 && got[1] === JSON.stringify({ visit: VISIT, fix: ['text', 'color'], when: 'next_pm' }));
    // 윗분 링크 · 한 장 인쇄 · 휴대폰
    const o = await open(`${token.page}?p=one`, { width: 1366, height: 768 }); ok('윗분 링크 = 한 장이 바로', (await at(o)) === 'p10');
    await o.evaluate(() => { window.print = () => {}; document.querySelector('.print').click(); });
    const pdf = Buffer.from(await o.pdf({ preferCSSPageSize: true, printBackground: true })); if (V) fs.writeFileSync(`${V}/one.pdf`, pdf);
    ok('한 장 인쇄 = 한 쪽', (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length === 1);
    const m = await open(token.page, { width: 390, height: 844, isMobile: true, hasTouch: true });
    const last = kinds[kinds.length - 1], btn = last === 'film' ? '#p4 .snd' : `#p4 [data-snd="${last}"]`;
    await m.bringToFront(); await m.evaluate((q) => { const k = document.querySelector('.deck'); k.style.scrollBehavior = 'auto'; k.scrollTop += document.querySelector(q).getBoundingClientRect().top - 150; }, btn); await w(500);
    await m.evaluate((q) => document.querySelector(q).click(), btn); await w(500); h = await heard(m); ok('휴대폰 = 단추가 보이는 자리에서 눌림', h.on === last, h.on);
    await m.evaluate(() => { document.querySelector('.deck').scrollTop += document.querySelector('#p5').getBoundingClientRect().top - 58; }); await w(500); h = await heard(m); ok('5쪽이 위 띠에 닿으면 꺼짐', !h.on && !h.run);
    for (const [x, y] of [[667, 375], [740, 360], [844, 390], [932, 430]]) {
      const l = await open(token.page, { width: x, height: y, isMobile: true, hasTouch: true, isLandscape: true });
      ok(`가로 ${x}x${y} = 영상 전체와 단추가 한눈에`, await l.evaluate(() => { const k = document.querySelector('.deck'); k.style.scrollBehavior = 'auto'; k.scrollTop += document.querySelector('.film').getBoundingClientRect().top - 66; return ['.film video', '.film .snd'].every((q) => { const c = document.querySelector(q).getBoundingClientRect(); return c.top >= 58 && c.bottom <= innerHeight && c.left >= 0 && c.right <= innerWidth; }); }));
      if (V) await l.screenshot({ path: `${V}/land-${x}.png` }); await l.close();
    }
    const d = await open(token.dm, { width: 390, height: 844, isMobile: true, hasTouch: true }); await d.keyboard.press('End'); await w(900);
    ok('DM 한 장 = 끝까지 내려감 · 글꼴', await d.evaluate(() => scrollY > 500 && document.fonts.check('16px Pretendard')));
    // 답이 끊긴 뒤 고른 것을 바꿔도 처음 값을 보낸다
    mode = 0; await g.bringToFront(); await g.reload({ waitUntil: 'load' }); await w(400); await g.click('.meet'); await w(1300); await g.click('.send'); await w(10500);
    ok('답이 없으면 10초 뒤 실패', /전달하지 못했습니다/.test(await told())); const first = got[got.length - 1];
    mode = 200; await g.click('[data-fix=text]'); await g.click('.send'); await w(400); ok('다시 눌러도 처음 값', got[got.length - 1] === first && /전달됐습니다/.test(await told()));
    ok('오류 0', !errs.length, errs.join(' | ')); ok('바깥 요청 0', !out.length, out.join(' | '));
  } catch (e) { bad++; console.log('멈춤', String(e).slice(0, 300)); }
  await b.close(); srv.closeAllConnections(); srv.close(); console.log(bad ? `실패 ${bad}` : '전부 통과'); process.exitCode = bad ? 1 : 0;
});
