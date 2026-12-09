// 인쇄용 PDF(250×180mm · 쪽 14 · 글자 아웃라인) — 인쇄소 「서체가 다를 수 있으니 아웃라인으로」(1201)
// 크롬이 잡은 글자 자리(글자마다 위치)를 그대로 두고, 같은 굵기의 프리텐다드 고정 굵기 OTF 윤곽선(벡터)으로 바꿔 그린 뒤 원래 글자는 숨긴다
// → PDF 에 글꼴이 하나도 실리지 않는다(마지막에 검사). mockups-static(8791)이 떠 있어야 한다.
// node tools/pdf.js <출력 PDF 경로> [비교 그림 폴더 · 없으면 ""] [쪽 주소 · 기본 = index.html]
// 예) 2쪽 1안(253×180mm) = node tools/pdf.js "<폴더>/한줄로달력2027-2쪽-253x180-아웃라인-RGB.pdf" "" "page2.html?only=a"
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.resolve(__dirname, '../../../..');
const puppeteer = require(path.join(ROOT, 'packages/backend/node_modules/puppeteer'));
const fontkit = require(path.join(ROOT, 'packages/backend/node_modules/fontkit'));

const FONT_DIR = path.join(process.env.LOCALAPPDATA || '', 'Microsoft/Windows/Fonts');
const WEIGHT = { 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold' };
const fonts = {};
const fontFor = (w) => {
  const name = WEIGHT[w];
  if (!name) throw new Error(`굵기 ${w} 에 맞는 고정 굵기 글꼴이 없다`);
  return (fonts[w] ||= fontkit.openSync(path.join(FONT_DIR, `Pretendard-${name}.otf`)));
};

const dir = path.join(os.homedir(), '.cache/puppeteer/chrome');
const v = fs.readdirSync(dir).sort((a, b) => parseInt(b.split('-')[1], 10) - parseInt(a.split('-')[1], 10))[0];

(async () => {
  const [outPdf, cmpDir, page = ''] = process.argv.slice(2);
  const b = await puppeteer.launch({ headless: true, executablePath: path.join(dir, v, 'chrome-win64/chrome.exe') });
  const p = await b.newPage();
  await p.setViewport({ width: 1200, height: 900, deviceScaleFactor: 2 });
  await p.emulateMediaType('print');
  await p.goto(`http://localhost:8791/calendar-2027/${page}${page.includes('?') ? '&' : '?'}v=${Date.now()}`, { waitUntil: 'networkidle0' });
  await p.evaluate(() => document.fonts.ready);

  const shoot = async (tag) => {
    if (!cmpDir) return;
    fs.mkdirSync(cmpDir, { recursive: true });
    const els = await p.$$('.page');
    for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(cmpDir, `${tag}-${String(i).padStart(2, '0')}.png`) });
  };
  await shoot('a');

  // 1) 글자마다 자리 · 크기 · 굵기 · 색 + 기준선 비율(글자 상자 위끝 → 기준선)
  const data = await p.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;left:0;top:0;font:800 100px PretendardV;white-space:nowrap';
    probe.innerHTML = '<span>가</span><span style="display:inline-block;width:0;height:0;vertical-align:baseline"></span>';
    document.body.appendChild(probe);
    const r0 = document.createRange(); r0.selectNodeContents(probe.firstChild);
    const ratio = (probe.lastChild.getBoundingClientRect().bottom - r0.getClientRects()[0].top) / 100;
    probe.remove();
    const pages = [...document.querySelectorAll('.page')].map((pg) => {
      const pr = pg.getBoundingClientRect();
      const out = [];
      const tw = document.createTreeWalker(pg, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        if (!n.data.trim()) continue;
        const el = n.parentElement, cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        for (let i = 0; i < n.data.length; i++) {
          if (/\s/.test(n.data[i])) continue;
          const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
          const rc = r.getClientRects()[0];
          if (!rc) continue;
          out.push({ ch: n.data[i], x: rc.left - pr.left, top: rc.top - pr.top, fs: parseFloat(cs.fontSize), w: Number(cs.fontWeight), color: cs.color });
        }
        el.setAttribute('data-outlined', '');
      }
      return { w: pr.width, h: pr.height, out };
    });
    return { ratio, pages };
  });

  // 2) 윤곽선 SVG
  let glyphs = 0;
  const svgs = data.pages.map(({ w, h, out }) => {
    const paths = out.map(({ ch, x, top, fs: size, w: wt, color }) => {
      const f = fontFor(wt);
      const g = f.glyphForCodePoint(ch.codePointAt(0));
      if (!g || !g.id) throw new Error(`글꼴에 없는 글자: ${ch}`);
      const s = size / f.unitsPerEm, base = top + data.ratio * size;
      glyphs++;
      return `<path fill="${color}" transform="translate(${x.toFixed(3)} ${base.toFixed(3)}) scale(${s.toFixed(6)} ${(-s).toFixed(6)})" d="${g.path.toSVG()}"/>`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" style="position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none">${paths}</svg>`;
  });

  // 3) 원래 글자 숨기고 윤곽선 얹기 · 남은 글자 0 확인
  const left = await p.evaluate((svgs) => {
    document.querySelectorAll('[data-outlined]').forEach((el) => { el.style.visibility = 'hidden'; });
    document.querySelectorAll('.page').forEach((pg, i) => { pg.style.position = 'relative'; pg.insertAdjacentHTML('beforeend', svgs[i]); });
    let n = 0;
    document.querySelectorAll('.page').forEach((pg) => {
      const tw = document.createTreeWalker(pg, NodeFilter.SHOW_TEXT);
      for (let t = tw.nextNode(); t; t = tw.nextNode()) if (t.data.trim() && getComputedStyle(t.parentElement).visibility !== 'hidden') n++;
    });
    return n;
  }, svgs);
  if (left) throw new Error(`아웃라인으로 안 바뀐 글자 덩어리 ${left}`);
  await shoot('b');

  await p.pdf({ path: outPdf, preferCSSPageSize: true, printBackground: true });
  await b.close();
  console.log(`쪽 ${data.pages.length} · 글자 ${glyphs} · 기준선 비율 ${data.ratio.toFixed(4)} · ${outPdf}`);
  // 쪽 크기 정확히(인쇄 CSS 쪽 = mm 정수) + 글꼴 0 검사
  const mm = (px) => String(Math.round((px * 25.4) / 96));
  require('child_process').execFileSync('python', [path.join(__dirname, 'pdfbox.py'), outPdf, mm(data.pages[0].w), mm(data.pages[0].h)], { stdio: 'inherit' });
})().catch((e) => { console.error(e); process.exit(1); });
