/**
 * 금강제화 전용 제안 예시 생성(제품 코드 아님 · C223 설계서 §12 · gen_toun28_examples.ts 가 본) — 한줄로 DM 뷰어로 뽑은 휴대폰 화면 둘(현관의 여섯 켤레 · 수선 안내) · 메일 렌더러로 뽑은 이메일 · 행사 페이지 엔진으로 뽑은 몰 행사 페이지
 *   쓰기(PowerShell · packages/backend 에서): $env:TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}'; npx ts-node -T -P tsconfig.json <이 파일>
 *   신발 그림 = 공식몰 상품 사진에서 흰 바탕만 뗀 것(assets/kumkang/cut · 1 = 비스듬히 · 3 = 위에서 · 4 = 밑창 · 비스듬한 사진은 사진 속 그림자까지 그대로 · AI 생성 0) · 값 · 할인 · 지어낸 혜택 0
 *   수선 글 = 공식몰 「수선안내」(2026-12-30)의 사실만 · 수선비는 바뀔 수 있어 넣지 않는다
 */
import fs from 'fs';
import path from 'path';
const R = 'C:/Users/ceo/projects/targetup';
const sharp = require(`${R}/packages/backend/node_modules/sharp`);
const { renderDmViewerHtml } = require(`${R}/packages/backend/src/utils/dm/dm-viewer`);
const { createSection } = require(`${R}/packages/backend/src/utils/dm/dm-section-registry`);
const { lookToneOf } = require(`${R}/packages/backend/src/utils/dm/dm-template-make`);
const { renderEmailSections } = require(`${R}/packages/backend/src/utils/email/email-section-renderer`);
const { composeCampaignShell, buildEmailAdFooter } = require(`${R}/packages/backend/src/utils/email-channel`);
const { makeEpDoc, newEpBlock, sanitizeEpDoc } = require(`${R}/packages/backend/src/utils/event-page/ep-doc`);
const { renderEpDoc, epImageKey, EP_CAPS_PREVIEW } = require(`${R}/packages/backend/src/utils/event-page/ep-render`);
const src = fs.readFileSync(path.join(__dirname, 'gen_shiseido_examples.ts'), 'utf8');
const HELPER = /const HELPER = `([\s\S]*?)`;/.exec(src)![1].replace(",'KeyP']", ']'); // 바깥 쪽과 같게 인쇄 단축키는 연다
if (HELPER.includes('KeyP')) throw new Error('인쇄 단축키가 막혀 있음');
const QUIET = /const QUIET = `([\s\S]*?)`;/.exec(src)![1];
const A = `${R}/marketing/proposals/2026-11-hanjul-proposal/assets/kumkang`;
const MALL = 'https://www.kumkangshoe.com';
const BRAND = '금강제화';

// 현관에 놓는 차례(왼쪽 위부터) · 이름 = 공식몰 베스트 페이지 그대로
const GOODS = [
  { id: 'boot', name: '랜드로바 부츠', no: 144473, bg: '#ffe3bd' },
  { id: 'slip', name: '랜드로바 하이드로 플랫폼 슬립온', no: 143723, bg: '#d6e9fb' },
  { id: 'penny', name: '금강제화 세미 페니로퍼', no: 143738, bg: '#cfeedd' },
  { id: 'pump', name: '르느와르 드레스 장식 리본 펌프스', no: 139021, bg: '#fbd9d6' },
  { id: 'deck', name: '랜드로바 비즈캐주얼 데크슈', no: 144202, bg: '#e2e0f7' },
  { id: 'tip', name: '리갈 스트레이트 팁 정장화', no: 139503, bg: '#f3e9c4' },
];
const urlOf = (g: { no: number }) => `${MALL}/product/${g.no}`;
const PLAIN = { bg: '#ffffff', ink: '#1c1b1a', sub: '#5f5b55', soft: '#f4f3f1', line: '#e4e0da' };
const RED = { bg: '#e0301f', ink: '#ffffff', sub: '#ffffff', soft: '#ffe9e5', line: '#f3a79d', top: '#ffffff', bottom: '#ffffff' };

// 이 시안에서만 다듬는 것 = 순서 글 왼쪽 맞춤 · 값이 없는 상품 칸의 빈 줄 · 꼬리 글 왼쪽 맞춤
const TIDY = `div[style*="align-items:flex-start"],div[style*="padding:28px 22px 32px"]{text-align:left}
[data-dm-product-link]>div[style*="margin:4px 0 8px"]{height:2px;margin:0 0 8px!important;overflow:hidden}`;
// 화면 안 이동(행사 페이지 분류 탭 「#」) = 새 창이 아니라 그 화면 안에서만 내려간다(scrollIntoView 는 바깥 쪽까지 밀어 쓰지 않는다)
const INPAGE = `<script>addEventListener('click',function(e){var a=!e.defaultPrevented&&e.target.closest&&e.target.closest('a[href^="#"]');if(!a)return;e.preventDefault();var t=document.getElementById(a.getAttribute('href').slice(1));if(t)window.scrollTo({top:t.getBoundingClientRect().top+scrollY-60,behavior:'smooth'})},true)</script>`;
const inject = (h: string) => h.replace(/(https:\/\/__ex__)?\/__ex__\//g, '')
  .replace(/<head>/i, `<head><base target="_blank">${QUIET}<style>${TIDY}</style>`) // 링크 = 새 창(틀 안 예시는 그대로)
  .replace(/<a href="\/api\/unsubscribes\/form"[^>]*>([^<]*)<\/a>/g, '<span>$1</span>') // 시안의 수신거부 = 글자만(실제 해지 화면으로 가지 않게)
  .replace(/<\/body>/i, `${HELPER}${INPAGE}</body>`);

const cut = (id: string): string => `${A}/cut/${id}.png`;
const svgBuf = (w: number, h: number, inner: string) => Buffer.from(`<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`);
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
/** 신발 모양 그대로의 부드러운 그림자 한 장 */
async function shadeOf(shoe: Buffer, pad: number, blur: number, a: number, color: string): Promise<Buffer> {
  const big = await sharp(shoe).extend({ top: pad, bottom: pad, left: pad, right: pad, background: CLEAR }).png().toBuffer();
  const al = await sharp(await sharp(big).extractChannel(3).toBuffer()).blur(blur).linear(a, 0).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  return sharp({ create: { width: al.info.width, height: al.info.height, channels: 3, background: color } }).joinChannel(al.data, { raw: { width: al.info.width, height: al.info.height, channels: 1 } }).png().toBuffer();
}
/** 위에서 본 현관 — 타일 바닥 · 비껴 든 햇빛 · 신발을 벗어 둔 자리 · 아래는 마루 끝(floor 를 그림 밖으로 두면 마루 없음) */
async function entry(o: { W: number; H: number; tile: number; floor: number; veil: number; k: number; at: Array<[string, number, number]> }): Promise<{ jpg: Buffer; spots: Array<{ x: number; y: number }> }> {
  const { W, H, tile: T, floor } = o, base = Math.min(H, floor); let tiles = '', wood = '';
  for (let r = 0; r * T < base; r++) for (let c = 0; c * T < W; c++) { const k = ((r * 7 + c * 5) % 6) - 2.5; tiles += `<rect x="${c * T + 4}" y="${r * T + 4}" width="${T - 8}" height="${T - 8}" rx="5" fill="hsl(155 ${40 + k}% ${69 + k * 0.7}%)"/>`; }
  for (let i = 0; floor + 26 + i * 92 < H; i++) wood += `<rect x="0" y="${floor + 26 + i * 92}" width="${W}" height="89" fill="hsl(33 52% ${66 + (i % 2) * 2.2}%)"/><rect x="${[620, 250, 830, 420, 150][i % 5]}" y="${floor + 26 + i * 92}" width="3" height="89" fill="#b98a52"/>`;
  let light = ''; for (let x = W * 0.94; x < W + base * 0.55; x += 290) light += `<path d="M${x} -40 L${x + 250} -40 L${x + 250 - base * 0.43} ${base} L${x - base * 0.43} ${base} Z" fill="#fffbe6" fill-opacity=".36"/>`;
  const bg = svgBuf(W, H, `<defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a5dcc3" stop-opacity=".92"/><stop offset=".55" stop-color="#a5dcc3" stop-opacity=".8"/><stop offset="1" stop-color="#a5dcc3" stop-opacity="0"/></linearGradient><filter id="b"><feGaussianBlur stdDeviation="7"/></filter><linearGradient id="e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#123c2a" stop-opacity="0"/><stop offset="1" stop-color="#123c2a" stop-opacity=".34"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="#e9f3ea"/>${tiles}<g filter="url(#b)">${light}</g><rect width="${W}" height="${o.veil}" fill="url(#t)"/>
    ${floor < H ? `<rect y="${floor - 70}" width="${W}" height="70" fill="url(#e)"/><rect y="${floor}" width="${W}" height="${H - floor}" fill="#b98a52"/><rect y="${floor}" width="${W}" height="24" fill="#d8ab72"/>${wood}` : ''}`);
  const shade: any[] = [], tops: any[] = [], spots: Array<{ x: number; y: number }> = [];
  for (const [id, cx, cy] of o.at) {
    const m = await sharp(cut(`${id}-3`)).metadata(), w = Math.round(m.width * o.k), h = Math.round(m.height * o.k);
    const shoe = await sharp(cut(`${id}-3`)).resize(w, h).png().toBuffer(), left = Math.round(cx - w / 2), top = Math.round(cy - h / 2);
    // 햇빛 반대쪽(왼쪽 아래)으로 지는 옅은 그림자 + 바닥에 닿는 자리의 짙은 그림자
    for (const [dx, dy, blur, a] of [[-16, 20, 13, 0.34], [-5, 6, 4, 0.42]]) shade.push({ input: await shadeOf(shoe, 60, blur, a, '#0b2a1d'), left: left - 60 + dx, top: top - 60 + dy });
    tops.push({ input: shoe, left, top }); spots.push({ x: +((cx / W) * 100).toFixed(1), y: +(((top + h * 0.05) / H) * 100).toFixed(1) });
  }
  // 그림 밖으로 나가는 그림자도 잘리지 않게 여백을 두고 얹은 뒤 도로 자른다
  const M = 120, all = [...shade, ...tops].map((q) => ({ ...q, left: q.left + M, top: q.top + M }));
  const big = await sharp(bg).extend({ top: M, bottom: M, left: M, right: M, extendWith: 'copy' }).composite(all).png().toBuffer();
  return { jpg: await sharp(big).extract({ left: M, top: M, width: W, height: H }).jpeg({ quality: 88 }).toBuffer(), spots };
}
/** 밑창을 크게 — 장면의 안내 줄 셋이 앞창 · 볼 · 굽을 가리킨다 */
async function sole(W: number, H: number): Promise<Buffer> {
  const turned = await sharp(cut('tip-4')).resize({ width: 1220, kernel: 'lanczos3' }).rotate(50, { background: CLEAR }).sharpen({ sigma: 1.1 }).png().toBuffer();
  const t = await sharp(turned).trim().png().toBuffer({ resolveWithObject: true }), left = Math.round(520 - t.info.width / 2), top = 545;
  return sharp(svgBuf(W, H, `<defs><radialGradient id="a" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="#ff5a45"/><stop offset=".6" stop-color="#e0301f"/><stop offset="1" stop-color="#b21a12"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#a)"/>`))
    .composite([{ input: await shadeOf(t.data, 90, 34, 0.5, '#5b0a08'), left: left - 64, top: top - 46 }, { input: t.data, left, top }]).jpeg({ quality: 90 }).toBuffer();
}

(async () => {
  fs.mkdirSync(`${A}/ex/img`, { recursive: true });
  const ids = GOODS.map((g) => g.id);
  const hall = await entry({ W: 1080, H: 2215, tile: 270, floor: 1770, veil: 900, k: 0.8, at: ids.map((id, i) => [id, [200, 540, 880][i % 3], i < 3 ? 860 : 1385]) });
  fs.writeFileSync(`${A}/ex/img/entry.jpg`, hall.jpg);
  const red = await sole(1080, 2215);
  fs.writeFileSync(`${A}/ex/img/sole.jpg`, red);
  for (const g of GOODS) {
    const p = await sharp(cut(`${g.id}-1`)).resize({ width: 560, height: 480, fit: 'inside' }).toBuffer({ resolveWithObject: true });
    const top = Math.round((640 - p.info.height) / 2) + 14, left = Math.round((640 - p.info.width) / 2);
    await sharp({ create: { width: 640, height: 640, channels: 3, background: g.bg } }).composite([{ input: p.data, left, top }]).jpeg({ quality: 88 }).toFile(`${A}/ex/img/${g.id}.jpg`);
  }

  const make = (file: string, title: string, add: (push: (t: string, p: Record<string, unknown>) => void, tpl: (b: string, f: Record<string, unknown>, pal?: unknown) => void) => void) => {
    const out: any[] = [];
    const push = (type: string, props: Record<string, unknown>) => { out.push(createSection(type, `${type}-${out.length + 1}`, out.length, props)); };
    add(push, (block, fields, palette = PLAIN) => push('tpl', { block, age: 'base', palette, fields }));
    push('tpl', { block: 'frame', age: 'base', palette: PLAIN, fields: { brand_name: BRAND, cs_phone: '1644-9247', website: MALL } });
    fs.writeFileSync(`${A}/ex/${file}`, inject(renderDmViewerHtml({ id: file, title, layout_mode: 'scroll', sections: out, brand_kit: { primary_color: '#1A1A1A' } }, '/api/dm/v')));
  };
  const cards = (list: string[]) => list.map((id) => GOODS.find((g) => g.id === id)!).map((g) => ({ name: g.name, image: `/__ex__/img/${g.id}.jpg`, url: urlOf(g) }));

  const SHELF = GOODS.map((g, i) => ({ name: g.name, image: '', url: urlOf(g), ...hall.spots[i] }));
  const DAILY = ['boot', 'slip', 'deck'], DRESS = ['penny', 'pump', 'tip'];
  const tone = await lookToneOf(hall.jpg);
  make('dm-entry.html', '오늘은 어떤 신발을 신을까요', (push, tpl) => {
    tpl('hero_photo', { look: 'shelf', fit: 'cover', brand_name: BRAND, title: '오늘은 어떤\n신발을 신을까요', image: '/__ex__/img/entry.jpg', items: SHELF }, tone);
    tpl('products', { layout: 'big_first', title: '편하게 나서는 날', items: cards(DAILY) });
    tpl('products', { layout: 'big_first', title: '차려입는 날', items: cards(DRESS) });
    push('text_card', { headline: '혜택과 기간이 들어갈 자리', body: '담당자님이 정해 주신 내용을 그대로 넣습니다.', align: 'left' });
  });
  // DM 한 장 주소(QR · 「바로 열기」가 여는 곳) = 같은 DM 하나에 시안 표시와 열람 안내 한 줄만 더한다 · 글꼴은 파일 안에 싣는다
  const FACE = `@font-face{font-family:'Pretendard';font-weight:100 900;font-display:swap;src:url('../../../packages/frontend/public/diagnosis-examples/assets/fonts/PretendardVariable.woff2') format('woff2')}`;
  const NOTE = (t: string, css: string) => `<p style="margin:0;text-align:center;font:700 13.5px/1.5 Pretendard,sans-serif;${css}">${t}</p>`;
  const framed = fs.readFileSync(`${A}/ex/dm-entry.html`, 'utf8');
  if (!framed.includes(HELPER)) throw new Error('틀 전용 스크립트를 못 찾음');
  const one = framed.replace(HELPER, '').replace(INPAGE, '').replace(/(["'(])img\//g, '$1assets/kumkang/ex/img/')
    .replace(/<\/head>/i, `<style>${FACE}</style></head>`)
    .replace(/<body([^>]*)>/i, `<body$1>${NOTE('제안용 시안(브랜드 확인 전)', 'padding:9px 12px;background:#1a1a1a;color:#fff')}`)
    .replace(/<\/body>/i, `${NOTE('이 페이지는 열람 기록(시각, 접속 주소, 본 화면)을 남깁니다', 'padding:16px 20px 26px;background:#fff;color:#66605b;font-weight:500')}</body>`);
  fs.writeFileSync(path.join(__dirname, '../proposal-kumkang-dm.html'), one);

  make('dm-repair.html', '신던 구두, 고쳐 신으세요', (push, tpl) => {
    tpl('hero_photo', {
      look: 'texture', fit: 'cover', brand_name: BRAND, title: '신던 구두,\n고쳐 신으세요', image: '/__ex__/img/sole.jpg', n1: '밑창 교환', n2: '볼 늘림', n3: '굽 교환',
      subtitle: '백화점과 대리점에서도\n수선을 접수합니다', cta_label: '수선 안내 보기', cta_url: `${MALL}/repair`,
    }, RED);
    tpl('steps', {
      title: '이런 수선을 받습니다',
      s1_title: '밑창 교환', s1_line: '앞부분만 갈거나 전체를 갈아 드립니다',
      s2_title: '굽 교환', s2_line: '굽의 고무 부분만 가는 수선도 있습니다',
      s3_title: '볼 늘림', s3_line: '발볼과 발등을 늘려 드립니다',
    });
    push('text_card', { headline: '수선비는 안내에서 먼저 보세요', body: '제주도와 울릉도 등 일부 도서 지역은 배송으로 수선비가 더해질 수 있습니다.', align: 'left' });
    tpl('cta', { cta_label: '수선 안내 보기', cta_url: `${MALL}/repair` });
  });

  // ── 이메일 · 실제 발송과 같은 껍데기(제목 (광고) · 수신거부 꼬리)까지 입힌다 · 보내는 주소는 고객사 값이라 자리로 둔다
  const SUBJECT = '오늘은 어떤 신발을 신을까요';
  fs.writeFileSync(`${A}/ex/img/mail-hero.jpg`, (await entry({ W: 1080, H: 1026, tile: 216, floor: 9999, veil: 0, k: 0.76, at: ids.map((id, i) => [id, [203, 540, 877][i % 3], i < 3 ? 268 : 756]) })).jpg);
  const mail: any[] = [];
  const mtpl = (block: string, fields: Record<string, unknown>) => mail.push(createSection('tpl', `tpl-${mail.length + 1}`, mail.length, { block, age: 'base', palette: PLAIN, fields }));
  mtpl('head', { brand_name: BRAND, website: MALL });
  mtpl('hero_photo', { image: '/__ex__/img/mail-hero.jpg', title: SUBJECT, subtitle: '편하게 나서는 날 세 켤레, 차려입는 날 세 켤레입니다', cta_label: '공식몰 보러 가기', cta_url: MALL });
  mtpl('products', { layout: 'grid', title: '여섯 켤레를 모았습니다', items: cards(ids) });
  mail.push(createSection('text_card', 'text_card-1', mail.length, { headline: '혜택과 기간이 들어갈 자리', body: '담당자님이 정해 주신 내용을 그대로 넣습니다.', align: 'left' }));
  mtpl('frame', { brand_name: BRAND, cs_phone: '1644-9247', website: MALL });
  const body = renderEmailSections(mail, { brandKit: { primary_color: '#1A1A1A' }, design: null, publicBase: 'https://__ex__' });
  const shell = composeCampaignShell({ subject: SUBJECT, htmlBody: body, isAd: true }, buildEmailAdFooter(BRAND, '보내는 주소', '/api/unsubscribes/form'));
  // 보는 사람의 컴퓨터가 어두운 모드여도 시안은 밝게(메일 바깥 바탕만 까맣게 바뀌는 규칙을 뺀다)
  const light = shell.html.replace(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{[^{}]*\{[^{}]*\}\s*\}/g, '').replace(/content="light dark"/g, 'content="light"');
  if (/scheme:\s*dark/.test(light)) throw new Error('어두운 모드 규칙이 남음');
  fs.writeFileSync(`${A}/ex/mail.html`, inject(light));

  // ── 몰 행사 페이지 · 제품과 같은 검사(sanitizeEpDoc)를 지난 문서만 그린다 · 올린 그림 이름은 uuid 만 받으므로 문서에는 uuid, 화면에는 실제 파일
  fs.writeFileSync(`${A}/ex/img/ev-hero.jpg`, (await entry({ W: 1800, H: 1000, tile: 225, floor: 9999, veil: 640, k: 0.72, at: ids.map((id, i) => [id, 190 + i * 284, 748]) })).jpg);
  const CO = '00000000-0000-4000-8000-000000000000';
  const files = ['ev-hero', ...ids];
  const own = (f: string) => ({ src: 'own', url: `/api/dm/v/images/${CO}/00000000-0000-4000-8000-00000000000${files.indexOf(f) + 1}.jpg` });
  const blk = (t: string, look: string, d: Record<string, unknown>, opt: Record<string, unknown> = {}) => ({ ...newEpBlock(t, 'tabs', CO), look, d, opt });
  const goods = (list: string[]) => list.map((id) => GOODS.find((g) => g.id === id)!).map((g) => ({ src: 'own', name: g.name, price: 0, sale: 0, img: own(g.id).url, url: urlOf(g) }));
  const doc = sanitizeEpDoc({
    ...makeEpDoc('launch', { companyId: CO }), frame: 'tabs', mood: 'minimal', discount: null, periodOk: true, aiMark: false,
    slots: {
      head: [blk('hero', 'overlay', { img: own('ev-hero'), tone: 'dark', pos: 'top', focus: '64% 50%', kicker: '', big: '오늘은 어떤 신발을\u00a0신을까요', sub: '', btn: '', link: null }, { full: true })],
      pin: [],
      body: [
        blk('products', 'grid', { title: '편하게 나서는 날', items: goods(DAILY) }, { cols: 3, badge: false }),
        blk('products', 'grid', { title: '차려입는 날', items: goods(DRESS) }, { cols: 3, badge: false }),
      ],
      foot: [
        blk('join', 'card', { t: '혜택과 기간이 들어갈 자리', s: '담당자님이 정해 주신 내용을 그대로 넣습니다.', btn: '', link: null }),
        blk('cta', 'wide', { btn: '공식몰 보러 가기', link: { kind: 'mall', url: MALL } }),
      ],
    },
  }, { companyId: CO, prev: null });
  const assets = new Map(files.map((f) => { const key = epImageKey(own(f)); return [key, { key, kind: 'image', file: null, preview: `img/${f}.jpg`, out: '', zip: null, generated: false }]; }));
  const page = renderEpDoc(doc, { assets, mode: 'preview', hrefOf: (l: any) => (l && l.kind === 'mall' && l.url) || '#', caps: EP_CAPS_PREVIEW })
    .replace(/<p style="margin:0"><span[^>]*>0원<\/span><\/p>/g, '');   // 값은 비워 둔다(공식몰 값은 행사마다 바뀐다)
  if (/0원|기간을 정해|undefined/.test(page)) throw new Error('행사 페이지에 빈 값이 보임');
  fs.writeFileSync(`${A}/ex/event.html`, inject(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${SUBJECT}</title><style>html,body{margin:0;background:#fff}html{scrollbar-width:none}::-webkit-scrollbar{display:none}</style></head><body>${page}</body></html>`));
  console.log('제목', shell.subject);
  console.log('끝', fs.readdirSync(`${A}/ex`).join(' '));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
