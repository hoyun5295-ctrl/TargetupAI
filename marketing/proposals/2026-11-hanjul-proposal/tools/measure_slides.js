// 쪽마다 점검(인쇄 모양 = 움직임 끝 장면)
//  ① 왼쪽 반 · 오른쪽 반 내용 끝 높이(넓은 요소는 양쪽에 셈) → 빈 공간 · 끝선 어긋남
//  ② 안전 영역 밖으로 나간 요소(오른쪽 1212 · 아래 672 넘음)
//  ③ 잘림 = overflow hidden 상자 안 글자가 상자 밖(scrollHeight > clientHeight)
//  ④ 가장 작은 글자(화면 예시 안 · 밖 따로)
//  ⑤ ★1116 그림 옆 잘림 = object-fit cover 그림의 상자가 그림보다 홀쭉해 좌우가 5% 넘게 잘림(원본 사진 src- · 누끼 cut- 는 뺀다) · ⑤-2 object-fit 없는 그림의 상자 비율이 그림과 2% 넘게 다르면 찌그러짐(포스터 제목 글자가 잘리는 자리 · 1116 10쪽 카탈로그)
//  ⑥ ★1116 글자 대비 = 글자색 ↔ 가장 가까운 단색 바탕(그라데이션은 흰 바탕으로 셈) · 작은 글자 4.5 · 큰 글자(24px 또는 굵은 18.7px 이상) 3 미만이면 표시
const puppeteer = require('C:/Users/ceo/projects/targetup/packages/backend/node_modules/puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  await page.emulateMediaType('print');
  const FILE = process.argv[2] || 'index.html'; const SKIP = (process.argv[3] || 's1,s25').split(',');
  await page.goto('file:///C:/Users/ceo/projects/targetup/marketing/proposals/2026-11-hanjul-proposal/' + FILE, { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all([...document.images].map((im) => (im.complete ? 0 : new Promise((ok) => { im.onload = im.onerror = ok; })))));
  const out = await page.evaluate((SKIP) => {
    const rgb = (s) => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(s || ''); return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    // ★1116 Codex 1R — 반투명 색을 버리지 않고 겹친다(위 = 뿌리부터 아래 = 그 글자까지 · 그 상자 안에서는 바탕색 위에 바탕 그림)
    const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
    const bgOf = (el) => {
      const chain = []; for (let e = el; e; e = e.parentElement) chain.push(e);
      let base = { r: 255, g: 255, b: 255, a: 1 };
      for (let k = chain.length - 1; k >= 0; k--) {
        const st = getComputedStyle(chain[k]);
        const c = rgb(st.backgroundColor); if (c && c.a > 0) base = over(c, base);
        if (st.backgroundImage && st.backgroundImage !== 'none' && !chain[k].classList.contains('hl')) base = { r: 255, g: 255, b: 255, a: 1 };   // 그라데이션 = 흰 바탕으로 셈(이 문서들의 그라데이션은 흰색 ~ 연한 주황)
      }
      return base;
    };
    const res = [];
    document.querySelectorAll('.slide').forEach((sl, i) => {
      const r0 = sl.getBoundingClientRect();
      let L = 0, R = 0; const outside = []; const clipped = []; const cropped = [];
      let minIn = 99, minOut = 99, minOutTxt = '';
      let minCr = 99, minCrTxt = '';
      const all = sl.querySelectorAll('*');
      all.forEach((c) => {
        if (c.closest('.foot')) return;
        const r = c.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return;
        const cs = getComputedStyle(c);
        const tag = c.tagName.toLowerCase();
        const inSvgChild = c.closest('svg') && tag !== 'svg';
        const leaf = !inSvgChild && (['svg', 'img', 'table'].includes(tag) || c.classList.contains('card') || c.classList.contains('tint') || c.classList.contains('gray') || c.classList.contains('phone') || c.classList.contains('win') || c.classList.contains('take') || c.classList.contains('pt') || c.classList.contains('chip'));
        if (leaf && !SKIP.includes(sl.id)) {
          const b = r.bottom - r0.top, x0 = r.left - r0.left, x1 = r.right - r0.left;
          if (x1 - x0 > 700) { L = Math.max(L, b); R = Math.max(R, b); }
          else if ((x0 + x1) / 2 < 640) L = Math.max(L, b); else R = Math.max(R, b);
        }
        if (!inSvgChild && (r.right - r0.left > 1214 || r.bottom - r0.top > 676) && !(SKIP.includes(sl.id) && (sl.id === 's1' || sl.id === 'c1' || sl.id === 's25'))) outside.push(`${tag}.${c.className || ''}`.slice(0, 40) + ` b${Math.round(r.bottom - r0.top)} r${Math.round(r.right - r0.left)}`);
        if (!inSvgChild && (cs.overflow === 'hidden') && c.scrollHeight > c.clientHeight + 3 && !['img'].includes(tag) && c !== sl) clipped.push(`${tag}.${c.className || ''}`.slice(0, 40) + ` ${c.scrollHeight}>${c.clientHeight}`);
        // 글자 크기
        const hasText = [...c.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (hasText) {
          const fs = parseFloat(cs.fontSize);
          const mock = !!c.closest('.phone, .win');
          if (mock) minIn = Math.min(minIn, fs); else if (fs < minOut) { minOut = fs; minOutTxt = c.textContent.trim().slice(0, 16); }
          if (!inSvgChild) {
            const fg0 = rgb(cs.color), bg = bgOf(c);
            if (fg0) {
              const fg = over(fg0, bg);   // 글자색의 투명도까지 겹친 실제 색
              const a = lum(fg), b = lum(bg); const cr = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
              const big = fs >= 24 || (fs >= 18.66 && parseInt(cs.fontWeight, 10) >= 700);
              const need = big ? 3 : 4.5;
              if (cr / need < minCr) { minCr = cr / need; minCrTxt = `${cr.toFixed(2)}:1 "${c.textContent.trim().slice(0, 14)}"`; }
            }
          }
        }
        // ⑤ 그림 옆 잘림(cover 상자가 그림보다 홀쭉)
        const srcName = (c.getAttribute('src') || '').split('/').pop();
        if (tag === 'img' && c.naturalWidth && cs.objectFit === 'cover' && !/^(src|cut)-/.test(srcName)) {
          const ir = c.naturalWidth / c.naturalHeight, br = r.width / r.height;
          if (br < ir * 0.95) cropped.push(`${srcName} 좌우 ${Math.round((1 - br / ir) * 100)}%`);
        }
        // ⑤-2 그림 찌그러짐(object-fit 없음 · 상자 비율 ≠ 그림 비율)
        if (tag === 'img' && c.naturalWidth && cs.objectFit === 'fill') {
          const ir = c.naturalWidth / c.naturalHeight, br = r.width / r.height;
          if (Math.abs(br / ir - 1) > 0.02) cropped.push(`${srcName} 찌그러짐 ${Math.round((br / ir - 1) * 100)}%`);
        }
      });
      res.push({ n: i + 1, L: Math.round(L), R: Math.round(R), outside: outside.slice(0, 4), clipped: clipped.slice(0, 4), cropped: cropped.slice(0, 4), minIn, minOut, minOutTxt, minCr, minCrTxt });
    });
    return res;
  }, SKIP);
  for (const o of out) {
    const gapL = 662 - o.L, gapR = 662 - o.R;
    const bad = [];
    if (o.L && gapL > 40) bad.push(`왼쪽 빈 ${gapL}`);
    if (o.R && gapR > 40) bad.push(`오른쪽 빈 ${gapR}`);
    if (o.L && o.R && Math.abs(o.L - o.R) > 30) bad.push(`끝선 차이 ${Math.abs(o.L - o.R)}`);
    if (o.outside.length) bad.push(`밖 ${o.outside.join(' / ')}`);
    if (o.clipped.length) bad.push(`잘림 ${o.clipped.join(' / ')}`);
    if (o.minOut < 13.5) bad.push(`작은 글자 ${o.minOut}px "${o.minOutTxt}"`);
    if (o.minIn < 12.5) bad.push(`예시 안 작은 글자 ${o.minIn}px`);
    if (o.cropped.length) bad.push(`그림 잘림 ${o.cropped.join(' / ')}`);
    if (o.minCr < 1) bad.push(`대비 부족 ${o.minCrTxt}`);
    console.log(`p${String(o.n).padStart(2, '0')} 끝 L${o.L} R${o.R} | 글자 최소 ${o.minOut}px(예시 ${o.minIn === 99 ? '-' : o.minIn}px) · 대비 최저 ${o.minCrTxt || '-'} ${bad.length ? '  << ' + bad.join(' | ') : '  ok'}`);
  }
  await browser.close();
})();
