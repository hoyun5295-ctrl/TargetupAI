/**
 * 톤28 전용 제안 예시 생성(제품 코드 아님 · C223 설계서 §2 · gen_paulaschoice_examples.ts 가 본) — 한줄로 DM 뷰어로 뽑은 휴대폰 화면 둘(블루 펩타이드 · VIP 라운지) · 메일 렌더러로 뽑은 이메일 · 행사 페이지 엔진으로 뽑은 몰 행사 페이지
 *   쓰기(PowerShell · packages/backend 에서): $env:TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}'; npx ts-node -T -P tsconfig.json <이 파일>
 *   제품 그림 = 공식몰 상품 사진(배경이 이미 투명)에서 그림자만 뗀 것 · 고체 세럼은 뚫려 있던 빈 유리만 맑은 유리색으로 채움(assets/toun28/cut · 라벨 원본 그대로 · AI 생성 0) · 값 · 할인 · 지어낸 혜택 0
 *   레벨 글 = 공식몰 「레벨 선정 기준」 창 · VIP 라운지 쪽(2026-12-30)의 사실만 · 「12월까지 변경될 수 있다」고 적혀 있어 2027년 1월에 다시 대조한다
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
const A = `${R}/marketing/proposals/2026-11-hanjul-proposal/assets/toun28`;
const MALL = 'https://www.toun28.com';
const BRAND = 'TOUN28';

const GOODS = [
  { id: 'blueserum', name: '더 퍼스트 블루 펩타이드 : 고체\u00a0세럼', no: 2096, bg: '#d3f1e5' },
  { id: 'bluebooster', name: '더 퍼스트 블루 펩타이드 : 스킨\u00a0부스터', no: 1895, bg: '#d5e3ff' },
  { id: 'bluecream', name: '더 퍼스트 블루 펩타이드 : 크림', no: 1897, bg: '#e2e2fb' },
  { id: 'toner', name: '펩타시카 토너 250ml', no: 1584, bg: '#f5e4d0' },
  { id: 'glow', name: '글로우 크림&세럼 50ml', no: 1336, bg: '#e0f0d6' },
  { id: 'pad', name: '펩타시카 세럼패드 60매', no: 1585, bg: '#f2f3d3' },
];
const urlOf = (g: { no: number }) => `${MALL}/renew/product/${g.no}`;
const PLAIN = { bg: '#ffffff', ink: '#1c1b1a', sub: '#5f5b55', soft: '#f4f3f1', line: '#e4e0da' };
const SKY = { bg: '#cfe0ff', ink: '#0c2a9e', sub: '#3a3a3a', soft: '#eaf1ff', line: '#a9c4f7', top: '#111111', bottom: '#111111' };

// 이 시안에서만 다듬는 것 = 순서 글 왼쪽 맞춤 · 값이 없는 상품 칸의 빈 줄 · 꼬리 글 왼쪽 맞춤 · 큰 숫자 3 이 아래 글에 붙지 않게
const TIDY = `div[style*="align-items:flex-start"],div[style*="padding:28px 22px 32px"]{text-align:left}
[data-dm-product-link]>div[style*="margin:4px 0 8px"]{height:2px;margin:0 0 8px!important;overflow:hidden}
.tl-through div[aria-hidden][style*="top:50%"]{top:47%!important}`;
// 화면 안 이동(행사 페이지 분류 탭 「#」) = 새 창이 아니라 그 화면 안에서만 내려간다(scrollIntoView 는 바깥 쪽까지 밀어 쓰지 않는다)
const INPAGE = `<script>addEventListener('click',function(e){var a=!e.defaultPrevented&&e.target.closest&&e.target.closest('a[href^="#"]');if(!a)return;e.preventDefault();var t=document.getElementById(a.getAttribute('href').slice(1));if(t)window.scrollTo({top:t.getBoundingClientRect().top+scrollY-60,behavior:'smooth'})},true)</script>`;
const inject = (h: string) => h.replace(/(https:\/\/__ex__)?\/__ex__\//g, '')
  .replace(/<head>/i, `<head><base target="_blank">${QUIET}<style>${TIDY}</style>`) // 링크 = 새 창(틀 안 예시는 그대로)
  .replace(/<a href="\/api\/unsubscribes\/form"[^>]*>([^<]*)<\/a>/g, '<span>$1</span>') // 시안의 수신거부 = 글자만(실제 해지 화면으로 가지 않게)
  .replace(/<\/body>/i, `${HELPER}${INPAGE}</body>`);

/** 병처럼 두 층으로 나뉜 바탕 — 병 속 초록과 파랑이 만나는 높이에 화면의 경계를 맞춘다 */
async function twoLayer(jar: Buffer): Promise<Buffer> {
  const W = 1080, H = 2215, w = 770, top = 800;
  const p = await sharp(jar).resize({ width: w }).png().toBuffer({ resolveWithObject: true });
  const seam = Math.round(top + p.info.height * 0.485);
  const wave = (dy: number, k: number) => `M0 ${seam + dy} C ${W * 0.22} ${seam + dy - 46 * k}, ${W * 0.36} ${seam + dy + 40 * k}, ${W * 0.55} ${seam + dy + 6} S ${W * 0.86} ${seam + dy - 44 * k}, ${W} ${seam + dy + 10} L ${W} ${H} L 0 ${H} Z`;
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><defs>
    <linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dff7ec"/><stop offset="1" stop-color="#7fdcb8"/></linearGradient>
    <linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f86ff"/><stop offset=".45" stop-color="#1f55e6"/><stop offset="1" stop-color="#0c2a9e"/></linearGradient>
    <filter id="s" x="-40%" y="-300%" width="180%" height="700%"><feGaussianBlur stdDeviation="26"/></filter></defs>
    <rect width="${W}" height="${Math.round(H * 0.62)}" fill="url(#a)"/>
    <path d="${wave(-26, 1.3)}" fill="#0f8f68" fill-opacity=".55"/><path d="${wave(0, 1)}" fill="url(#b)"/>
    <ellipse cx="${W / 2}" cy="${top + p.info.height - 4}" rx="${w * 0.45}" ry="34" fill="#061a66" fill-opacity=".7" filter="url(#s)"/></svg>`;
  return sharp(Buffer.from(svg)).composite([{ input: p.data, left: Math.round((W - w) / 2), top }]).jpeg({ quality: 90 }).toBuffer();
}

const cut = (id: string): Buffer => fs.readFileSync(`${A}/cut/${id}.png`);
/** 행사 페이지와 메일의 첫 그림 — 1쪽과 같은 두 층 바탕을 넓게 · 블루 펩타이드 셋이 경계 앞에 선다(위쪽은 큰 글자 자리) */
async function wideLayers(W: number, H: number, k: number, foot: number, seam: number): Promise<Buffer> {
  const wave = (dy: number, k: number) => `M0 ${seam + dy} C ${W * 0.18} ${seam + dy - 40 * k}, ${W * 0.34} ${seam + dy + 36 * k}, ${W * 0.52} ${seam + dy + 4} S ${W * 0.84} ${seam + dy - 38 * k}, ${W} ${seam + dy + 8} L ${W} ${H} L 0 ${H} Z`;
  let shadows = ''; const put: Array<{ input: Buffer; left: number; top: number }> = [];
  const trio = await Promise.all([['bluebooster', 520], ['blueserum', 330], ['bluecream', 280]].map(([id, h]) => sharp(cut(id as string)).resize({ height: Math.round((h as number) * k) }).png().toBuffer({ resolveWithObject: true })));
  const gap = Math.round(38 * k);
  let x = Math.round((W - trio.reduce((n, p) => n + p.info.width, 0) - gap * 2) / 2); // 병 너비대로 나란히 · 가운데
  for (const p of trio) {
    const mid = x + p.info.width / 2;
    shadows += `<ellipse cx="${mid + 5}" cy="${foot - 3}" rx="${Math.round(p.info.width * 0.48)}" ry="15" fill="#061a66" fill-opacity=".6" filter="url(#s)"/>`;
    put.push({ input: p.data, left: x, top: foot - p.info.height });
    x += p.info.width + gap;
  }
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><defs>
    <linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dff7ec"/><stop offset="1" stop-color="#7fdcb8"/></linearGradient>
    <linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f86ff"/><stop offset="1" stop-color="#1746cf"/></linearGradient>
    <filter id="s" x="-40%" y="-300%" width="180%" height="700%"><feGaussianBlur stdDeviation="12"/></filter></defs>
    <rect width="${W}" height="${Math.min(H, seam + 60)}" fill="url(#a)"/><path d="${wave(-20, 1.3)}" fill="#0f8f68" fill-opacity=".55"/><path d="${wave(0, 1)}" fill="url(#b)"/>${shadows}</svg>`;
  return sharp(Buffer.from(svg)).composite(put).jpeg({ quality: 88 }).toBuffer();
}

(async () => {
  fs.mkdirSync(`${A}/ex/img`, { recursive: true });
  const two = await twoLayer(cut('blueserum'));
  fs.writeFileSync(`${A}/ex/img/two.jpg`, two);
  fs.writeFileSync(`${A}/ex/img/booster.webp`, await sharp(cut('bluebooster')).webp({ quality: 90 }).toBuffer());
  for (const g of GOODS) {
    const p = await sharp(cut(g.id)).resize({ height: 540, width: 440, fit: 'inside' }).toBuffer({ resolveWithObject: true });
    const top = Math.round((640 - p.info.height) / 2), left = Math.round((640 - p.info.width) / 2), foot = top + p.info.height;
    const shade = Buffer.from(`<svg width="640" height="640"><defs><filter id="b" x="-40%" y="-300%" width="180%" height="700%"><feGaussianBlur stdDeviation="9"/></filter></defs><ellipse cx="324" cy="${foot - 3}" rx="${Math.round(p.info.width * 0.5)}" ry="11" fill="#000" fill-opacity=".26" filter="url(#b)"/></svg>`);
    await sharp({ create: { width: 640, height: 640, channels: 3, background: g.bg } }).composite([{ input: shade, left: 0, top: 0 }, { input: p.data, left, top }]).jpeg({ quality: 88 }).toFile(`${A}/ex/img/${g.id}.jpg`);
  }

  const make = (file: string, title: string, add: (push: (t: string, p: Record<string, unknown>) => void, tpl: (b: string, f: Record<string, unknown>, pal?: unknown) => void) => void) => {
    const out: any[] = [];
    const push = (type: string, props: Record<string, unknown>) => { out.push(createSection(type, `${type}-${out.length + 1}`, out.length, props)); };
    add(push, (block, fields, palette = PLAIN) => push('tpl', { block, age: 'base', palette, fields }));
    push('tpl', { block: 'frame', age: 'base', palette: PLAIN, fields: { brand_name: BRAND, cs_phone: '1588-3512', website: MALL } });
    fs.writeFileSync(`${A}/ex/${file}`, inject(renderDmViewerHtml({ id: file, title, layout_mode: 'scroll', sections: out, brand_kit: { primary_color: '#1A1A1A' } }, '/api/dm/v')));
  };
  const cards = (ids: string[]) => ids.map((id) => GOODS.find((g) => g.id === id)!).map((g) => ({ name: g.name, image: `/__ex__/img/${g.id}.jpg`, url: urlOf(g) }));

  const tone = await lookToneOf(two);
  make('dm-blue.html', '두 층으로 담았습니다', (push, tpl) => {
    tpl('hero_photo', {
      look: 'float', fit: 'cover', brand_name: BRAND, title: '두 층으로\n담았습니다', image: '/__ex__/img/two.jpg',
      subtitle: '더 퍼스트 블루 펩타이드 고체 세럼', cta_label: '제품 보러 가기', cta_url: urlOf(GOODS[0]),
    }, tone);
    tpl('products', { layout: 'big_first', title: '블루 펩타이드 세 가지', items: cards(['blueserum', 'bluebooster', 'bluecream']) });
    tpl('products', { layout: 'big_first', title: '함께 고르는 세 가지', items: cards(['pad', 'toner', 'glow']) });
    push('text_card', { headline: '혜택과 기간이 들어갈 자리', body: '담당자님이 정해 주신 내용을 그대로 넣습니다.', align: 'left' });
  });
  // DM 한 장 주소(QR · 「바로 열기」가 여는 곳) = 같은 DM 하나에 시안 표시와 열람 안내 한 줄만 더한다 · 글꼴은 파일 안에 싣는다
  const FACE = `@font-face{font-family:'Pretendard';font-weight:100 900;font-display:swap;src:url('../../../packages/frontend/public/diagnosis-examples/assets/fonts/PretendardVariable.woff2') format('woff2')}`;
  const NOTE = (t: string, css: string) => `<p style="margin:0;text-align:center;font:700 13.5px/1.5 Pretendard,sans-serif;${css}">${t}</p>`;
  const framed = fs.readFileSync(`${A}/ex/dm-blue.html`, 'utf8');
  if (!framed.includes(HELPER)) throw new Error('틀 전용 스크립트를 못 찾음');
  const one = framed.replace(HELPER, '').replace(INPAGE, '').replace(/(["'(])img\//g, '$1assets/toun28/ex/img/')
    .replace(/<\/head>/i, `<style>${FACE}</style></head>`)
    .replace(/<body([^>]*)>/i, `<body$1>${NOTE('제안용 시안(브랜드 확인 전)', 'padding:9px 12px;background:#1a1a1a;color:#fff')}`)
    .replace(/<\/body>/i, `${NOTE('이 페이지는 열람 기록(시각, 접속 주소, 본 화면)을 남깁니다', 'padding:16px 20px 26px;background:#fff;color:#66605b;font-weight:500')}</body>`);
  fs.writeFileSync(path.join(__dirname, '../proposal-toun28-dm.html'), one);

  make('dm-vip.html', 'L3부터 VIP 라운지가 열립니다', (push, tpl) => {
    tpl('hero_photo', {
      look: 'through', fit: 'cut', brand_name: BRAND, big: 'L3', title: 'L3부터 VIP 라운지가 열립니다', benefit: '최근 6개월 점수로 매월 1일 정해집니다',
      image: '/__ex__/img/booster.webp', cta_label: '내 레벨 확인하기', cta_url: `${MALL}/renew/vip`,
    }, SKY);
    tpl('steps', {
      title: '레벨은 이렇게 정해집니다',
      s1_title: '구매 점수', s1_line: '구매 확정 금액 1원이 1점입니다',
      s2_title: '행동 점수', s2_line: '리뷰나 설문 한 번에 1,000점(레벨별 한도)',
      s3_title: '동행 점수', s3_line: '가입일부터 하루에 1점씩 쌓입니다',
    });
    push('text_card', { headline: 'L3은 60,000점부터입니다', body: '라운지에서만 살 수 있는 제품이 따로 있습니다.', align: 'left' });
    tpl('cta', { cta_label: '내 레벨 확인하기', cta_url: `${MALL}/renew/vip` });
  });

  // ── 이메일 · 실제 발송과 같은 껍데기(제목 (광고) · 수신거부 꼬리)까지 입힌다 · 보내는 주소는 고객사 값이라 자리로 둔다
  const SUBJECT = '블루부터 하나씩 골라 보세요';
  fs.writeFileSync(`${A}/ex/img/mail-hero.jpg`, await wideLayers(1080, 1350, 1.02, 1190, 960));
  const mail: any[] = [];
  const mtpl = (block: string, fields: Record<string, unknown>) => mail.push(createSection('tpl', `tpl-${mail.length + 1}`, mail.length, { block, age: 'base', palette: PLAIN, fields }));
  mtpl('head', { brand_name: BRAND, website: MALL });
  mtpl('hero_photo', { image: '/__ex__/img/mail-hero.jpg', title: SUBJECT, subtitle: '블루 펩타이드 세 가지와 함께 고르는 세 가지입니다', cta_label: '공식몰 보러 가기', cta_url: MALL });
  mtpl('products', { layout: 'grid', title: '여섯 가지를 모았습니다', items: cards(GOODS.map((g) => g.id)) });
  mail.push(createSection('text_card', 'text_card-1', mail.length, { headline: '혜택과 기간이 들어갈 자리', body: '담당자님이 정해 주신 내용을 그대로 넣습니다.', align: 'left' }));
  mtpl('frame', { brand_name: BRAND, cs_phone: '1588-3512', website: MALL });
  const body = renderEmailSections(mail, { brandKit: { primary_color: '#1A1A1A' }, design: null, publicBase: 'https://__ex__' });
  const shell = composeCampaignShell({ subject: SUBJECT, htmlBody: body, isAd: true }, buildEmailAdFooter(BRAND, '보내는 주소', '/api/unsubscribes/form'));
  // 보는 사람의 컴퓨터가 어두운 모드여도 시안은 밝게(메일 바깥 바탕만 까맣게 바뀌는 규칙을 뺀다)
  const light = shell.html.replace(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{[^{}]*\{[^{}]*\}\s*\}/g, '').replace(/content="light dark"/g, 'content="light"');
  if (/scheme:\s*dark/.test(light)) throw new Error('어두운 모드 규칙이 남음');
  fs.writeFileSync(`${A}/ex/mail.html`, inject(light));

  // ── 몰 행사 페이지 · 제품과 같은 검사(sanitizeEpDoc)를 지난 문서만 그린다 · 올린 그림 이름은 uuid 만 받으므로 문서에는 uuid, 화면에는 실제 파일
  fs.writeFileSync(`${A}/ex/img/ev-hero.jpg`, await wideLayers(1800, 1000, 0.86, 905, 700));
  const CO = '00000000-0000-4000-8000-000000000000';
  const files = ['ev-hero', ...GOODS.map((g) => g.id)];
  const own = (f: string) => ({ src: 'own', url: `/api/dm/v/images/${CO}/00000000-0000-4000-8000-00000000000${files.indexOf(f) + 1}.jpg` });
  const blk = (t: string, look: string, d: Record<string, unknown>, opt: Record<string, unknown> = {}) => ({ ...newEpBlock(t, 'tabs', CO), look, d, opt });
  const goods = (ids: string[]) => ids.map((id) => GOODS.find((g) => g.id === id)!).map((g) => ({ src: 'own', name: g.name, price: 0, sale: 0, img: own(g.id).url, url: urlOf(g) }));
  const doc = sanitizeEpDoc({
    ...makeEpDoc('launch', { companyId: CO }), frame: 'tabs', mood: 'minimal', discount: null, periodOk: true, aiMark: false,
    slots: {
      head: [blk('hero', 'overlay', { img: own('ev-hero'), tone: 'dark', pos: 'top', focus: '50% 50%', kicker: '', big: '블루부터 하나씩\u00a0골라\u00a0보세요', sub: '', btn: '', link: null }, { full: true })],
      pin: [],
      body: [
        blk('products', 'grid', { title: '블루 펩타이드 세 가지', items: goods(['blueserum', 'bluebooster', 'bluecream']) }, { cols: 3, badge: false }),
        blk('products', 'grid', { title: '함께 고르는 세 가지', items: goods(['pad', 'toner', 'glow']) }, { cols: 3, badge: false }),
      ],
      foot: [
        blk('join', 'card', { t: '혜택과 기간이 들어갈 자리', s: '담당자님이 정해 주신 내용을 그대로 넣습니다.', btn: '', link: null }),
        blk('cta', 'wide', { btn: '전체 상품 보기', link: { kind: 'mall', url: `${MALL}/renew/product?category=all` } }),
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
