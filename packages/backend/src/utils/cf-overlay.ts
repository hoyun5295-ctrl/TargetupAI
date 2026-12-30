/**
 * ★ 2026-12-28 C214 CT 영상에 얹는 글자 그림(자막 띠 · 마지막 브랜드 화면) = 1080×1920 투명 PNG(설계서 §5)
 *   서버 크롬으로 찍음 — 크롬 띄우기 · 자리(동시 둘) · 글꼴 = 바이럴 PDF 와 같은 함수(utils/viral-order.ts) · 바깥 요청 0(data: 만).
 *   크기 · 자리 = 1228 실물에서 통과한 값(자막 52px · 아래 띠 가운데 1746 · 브랜드 132px · 상품 이름 50px).
 */
import { startChrome, viralFontDataUrl, viralPdfAllowedUrl, withPdfSlot } from './viral-order';

const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export type CfOverlay = { kind: 'caption'; text: string } | { kind: 'brand'; brand: string; product: string; logo: string | null; /** ★ C224 어두운 벽 = 흰 글씨 */ light?: boolean };

/** 한 장의 HTML(순수) — 긴 글 = 줄을 고르게 나눔 · 긴 이름 = 글자를 줄임 */
export function cfOverlayHtml(o: CfOverlay, font: string | null): string {
  const face = font ? `@font-face{font-family:'Pretendard';src:url(${font}) format('woff2');font-weight:100 900;}` : '';
  const n = o.kind === 'brand' ? Array.from(o.brand).length : 0;
  const body = o.kind === 'caption'
    ? `<div class="cap"><span>${esc(o.text)}</span></div>`
    : `<div class="brand"${o.light ? ' style="color:#ffffff"' : ''}>${o.logo ? `<img src="${esc(o.logo)}">` : `<b style="font-size:${n <= 6 ? 132 : n <= 10 ? 96 : 72}px">${esc(o.brand)}</b>`}<p${o.light ? ' style="color:#ffe9d2"' : ''}>${esc(o.product)}</p></div>`;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>${face}
*{margin:0;box-sizing:border-box}html,body{width:1080px;height:1920px;background:transparent;overflow:hidden;font-family:'Pretendard','Noto Sans KR',sans-serif;color:#18140f;word-break:keep-all;letter-spacing:-.02em}
.cap{position:absolute;left:60px;right:60px;bottom:128px;display:flex;justify-content:center}
.cap span{max-width:960px;padding:20px 38px 22px;border-radius:34px;background:rgba(255,255,255,.925);font-size:52px;font-weight:600;line-height:1.32;text-align:center;text-wrap:balance}
.brand{position:absolute;left:70px;right:70px;top:170px;text-align:center}
.brand b{display:block;font-weight:700;line-height:1.16;text-wrap:balance}
.brand img{display:block;margin:0 auto;max-width:620px;max-height:170px;object-fit:contain}
.brand p{margin-top:26px;font-size:50px;font-weight:500;line-height:1.3;color:#3c342e;text-wrap:balance}
</style></head><body>${body}</body></html>`;
}

/** 여러 장을 크롬 한 번에(순서 그대로) · 자리가 없으면 던짐(일꾼이 다시) */
export async function renderCfOverlays(list: CfOverlay[]): Promise<Buffer[]> {
  if (!list.length) return [];
  const font = viralFontDataUrl();
  const out = await withPdfSlot(async (msLeft, hold) => {
    const deadline = Date.now() + msLeft;
    const left = () => Math.max(1, deadline - Date.now());
    const starting = startChrome();
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const work = (async () => {
        const browser = await (await starting).browser(left());
        const page = await browser.newPage();
        await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
        await page.setRequestInterception(true);
        page.on('request', (req: any) => (viralPdfAllowedUrl(req.url()) ? req.continue() : req.abort()));
        const shots: Buffer[] = [];
        for (const o of list) {
          await page.setContent(cfOverlayHtml(o, font), { waitUntil: 'load', timeout: left() });
          await page.evaluate(() => (globalThis as any).document.fonts.ready);
          shots.push(Buffer.from(await page.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: 1080, height: 1920 } })));
        }
        return shots;
      })();
      return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('글자 그림 시간 초과')), left()); })]);
    } finally {
      if (timer) clearTimeout(timer);
      hold(starting.then((c) => c.close(), () => undefined));
    }
  }, 60_000);
  if (out === 'busy') throw new Error('글자 그림 자리 없음');
  return out;
}
