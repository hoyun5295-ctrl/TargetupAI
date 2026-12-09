// HTML → PDF(인쇄 모양 = 움직임 끝 장면 · 쪽 크기 = 문서의 @page 1280×720)
// 실행: node marketing/proposals/2026-11-hanjul-proposal/tools/print_pdf.js index.html "C:/Users/ceo/Downloads/한줄로_서비스제안서_2026-11/한줄로_서비스제안서.pdf"
// ★1116 Chrome 명령 줄 인쇄(--print-to-pdf)가 파일을 안 쓰고 끝나는 일이 있어 같은 Chrome 을 puppeteer 로 부른다
const puppeteer = require('C:/Users/ceo/projects/targetup/packages/backend/node_modules/puppeteer');
const DIR = 'C:/Users/ceo/projects/targetup/marketing/proposals/2026-11-hanjul-proposal/';
(async () => {
  const [file, out] = process.argv.slice(2);
  if (!file || !out) { console.log('사용법: print_pdf.js <html> <PDF 절대 경로>'); process.exitCode = 1; return; }
  const browser = await puppeteer.launch({ headless: 'new', executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const page = await browser.newPage();
  await page.goto('file:///' + DIR + file, { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all([...document.images].map((im) => (im.complete ? 0 : new Promise((ok) => { im.onload = im.onerror = ok; })))));
  const broken = await page.evaluate(() => [...document.images].filter((im) => !im.naturalWidth).map((im) => im.getAttribute('src')));
  if (broken.length) throw new Error('안 열린 그림: ' + broken.join(', '));
  await page.pdf({ path: out, preferCSSPageSize: true, printBackground: true });
  const n = await page.evaluate(() => document.querySelectorAll('.slide').length);
  console.log('저장', out, '쪽', n);
  await browser.close();
})();
