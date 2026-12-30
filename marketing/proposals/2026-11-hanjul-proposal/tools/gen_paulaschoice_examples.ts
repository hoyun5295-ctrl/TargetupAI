/**
 * 폴라초이스 전용 제안 예시 생성(제품 코드 아님 · C223 설계서 §2) — 한줄로 DM 뷰어로 뽑은 휴대폰 화면 둘(상품 진열대 · 새 멤버십) · 메일 렌더러로 뽑은 이메일 · 행사 페이지 엔진으로 뽑은 몰 행사 페이지.
 *   쓰기(PowerShell · packages/backend 에서): $env:TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}'; npx ts-node -T -P tsconfig.json <이 파일>
 *   제품 그림 = 공식몰 상품 사진에서 제품만 남긴 것(assets/paulaschoice/cut · 라벨 원본 그대로 · AI 생성 0) · 값 · 할인 · 지어낸 혜택 0
 *   멤버십 글 = 공식몰 「2027 멤버십 개편 공지」(2026-12-14)의 사실만 · 2027-01-01 뒤 멤버십 페이지로 다시 대조한다
 */
import fs from 'fs';
import path from 'path';
const R = 'C:/Users/ceo/projects/targetup';
const sharp = require(`${R}/packages/backend/node_modules/sharp`);
const { renderDmViewerHtml } = require(`${R}/packages/backend/src/utils/dm/dm-viewer`);
const { createSection } = require(`${R}/packages/backend/src/utils/dm/dm-section-registry`);
const { composeShelf, lookToneOf } = require(`${R}/packages/backend/src/utils/dm/dm-template-make`);
const { renderEmailSections } = require(`${R}/packages/backend/src/utils/email/email-section-renderer`);
const { composeCampaignShell, buildEmailAdFooter } = require(`${R}/packages/backend/src/utils/email-channel`);
const { makeEpDoc, newEpBlock, sanitizeEpDoc } = require(`${R}/packages/backend/src/utils/event-page/ep-doc`);
const { renderEpDoc, epImageKey, EP_CAPS_PREVIEW } = require(`${R}/packages/backend/src/utils/event-page/ep-render`);
const src = fs.readFileSync(path.join(__dirname, 'gen_shiseido_examples.ts'), 'utf8');
const HELPER = /const HELPER = `([\s\S]*?)`;/.exec(src)![1].replace(",'KeyP']", ']'); // 바깥 쪽과 같게 인쇄 단축키는 연다
if (HELPER.includes('KeyP')) throw new Error('인쇄 단축키가 막혀 있음');
const QUIET = /const QUIET = `([\s\S]*?)`;/.exec(src)![1];
const A = `${R}/marketing/proposals/2026-11-hanjul-proposal/assets/paulaschoice`;
const MALL = 'https://www.paulaschoice.co.kr';
const BRAND = '폴라초이스';

// cap = 누르는 점을 놓을 자리(위에서부터의 비율 · 뚜껑 가운데) — 기본 자리는 상표 글자를 가린다
const GOODS = [
  { id: 'bha', name: '바하 리퀴드 엑스폴리언트', page: '313-3131', cap: 0.1, bg: '#e8e8ea' },
  { id: 'youth', name: '셀룰러유스 롱제비티 세럼', page: '225-2250', cap: 0.24, bg: '#e6def6' },
  { id: 'toner', name: '스킨 발란싱 포어-리듀싱 토너', page: '135-1351', cap: 0.1, bg: '#d6ebf3' },
  { id: 'c15', name: 'C15 슈퍼 부스터 앰플', page: '808-8080', cap: 0.255, bg: '#ffe8c9' },
  { id: 'nia10', name: '10% 나이아신아마이드 부스터 앰플', page: '798-7980', cap: 0.255, bg: '#e1f4d6' },
  { id: 'peptide', name: '프로콜라겐 멀티-펩타이드 부스터 앰플', page: '3020-3020', cap: 0.255, bg: '#fbdcec' },
];
const urlOf = (g: { page: string }) => `${MALL}/paulas-choice-skincare/${g.page}.html`;
const PLAIN = { bg: '#ffffff', ink: '#1c1b1a', sub: '#5f5b55', soft: '#f4f3f1', line: '#e4e0da' };
const VIOLET = { bg: '#d9cdf6', ink: '#2c1660', sub: '#4a4a4a', soft: '#ece6fb', line: '#b7a4e6', top: '#111111', bottom: '#111111' };

// 이 시안에서만 다듬는 것 = 순서 글 왼쪽 맞춤 · 값이 없는 상품 칸의 빈 줄 · 꼬리 글 왼쪽 맞춤 · 큰 글자 2027 이 병에 가리지 않게 병을 오른쪽으로
const TIDY = `div[style*="align-items:flex-start"],div[style*="padding:28px 22px 32px"]{text-align:left}
[data-dm-product-link]>div[style*="margin:4px 0 8px"]{height:2px;margin:0 0 8px!important;overflow:hidden}
.tl-through .tl-a>div[style*="left:-13%"]{left:10%!important;top:20.5%!important;height:42%!important}`;
// 화면 안 이동(행사 페이지 분류 탭 「#」) = 새 창이 아니라 그 화면 안에서만 내려간다(scrollIntoView 는 바깥 쪽까지 밀어 쓰지 않는다)
const INPAGE = `<script>addEventListener('click',function(e){var a=!e.defaultPrevented&&e.target.closest&&e.target.closest('a[href^="#"]');if(!a)return;e.preventDefault();var t=document.getElementById(a.getAttribute('href').slice(1));if(t)window.scrollTo({top:t.getBoundingClientRect().top+scrollY-60,behavior:'smooth'})},true)</script>`;
const inject = (h: string) => h.replace(/(https:\/\/__ex__)?\/__ex__\//g, '')
  .replace(/<head>/i, `<head><base target="_blank">${QUIET}<style>${TIDY}</style>`) // 링크 = 새 창(틀 안 예시는 그대로)
  .replace(/<a href="\/api\/unsubscribes\/form"[^>]*>([^<]*)<\/a>/g, '<span>$1</span>')
  .replace(/<\/body>/i, `${HELPER}${INPAGE}</body>`);

/** 행사 페이지 첫 그림 — DM 진열대와 같은 색 계단을 가로로 넓게(여섯 칸 · 휴대폰에서는 가운데 세 칸이 보인다) */
async function wideShelf(cuts: Buffer[]): Promise<Buffer> {
  const W = 1800, H = 1000, slot = W / cuts.length, side = 38;
  const step = [0.88, 0.83, 0.9, 0.85, 0.81, 0.89];
  let blocks = '', shadows = '';
  const goods: Array<{ input: Buffer; left: number; top: number }> = [];
  for (let i = 0; i < cuts.length; i++) {
    const y = Math.round(step[i] * H), x = Math.round(i * slot);
    blocks += `<rect x="${x}" y="${y}" width="${slot + 1}" height="${H - y}" fill="hsl(202,86%,56%)"/><rect x="${x + slot + 1 - side}" y="${y}" width="${side}" height="${H - y}" fill="hsl(202,80%,47%)"/><rect x="${x}" y="${y}" width="${slot + 1}" height="18" fill="hsl(202,92%,67%)"/>`;
    const p = await sharp(cuts[i]).resize({ height: i < 3 ? 430 : 380, width: 200, fit: 'inside' }).toBuffer({ resolveWithObject: true });
    const cx = Math.round(x + (slot - side) / 2);
    shadows += `<ellipse cx="${cx + 6}" cy="${y + 7}" rx="${Math.round(p.info.width * 0.5)}" ry="9" fill="#000" fill-opacity=".34" filter="url(#b)"/>`;
    goods.push({ input: p.data, left: Math.round(cx - p.info.width / 2), top: y + 7 - p.info.height });
  }
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><defs><filter id="b" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="7"/></filter></defs>${blocks}${shadows}</svg>`;
  return sharp({ create: { width: W, height: H, channels: 3, background: '#c2e3f6' } }).composite([{ input: Buffer.from(svg), left: 0, top: 0 }, ...goods]).jpeg({ quality: 88 }).toBuffer();
}

(async () => {
  const cut = (id: string): Buffer => fs.readFileSync(`${A}/cut/${id}.png`);
  const shelf = await composeShelf(GOODS.map((g) => ({ kind: 'cutout', buffer: cut(g.id) })));
  fs.writeFileSync(`${A}/ex/img/shelf.jpg`, shelf.jpg);
  fs.writeFileSync(`${A}/ex/img/youth.webp`, await sharp(cut('youth')).webp({ quality: 88 }).toBuffer());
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
    push('tpl', { block: 'frame', age: 'base', palette: PLAIN, fields: { brand_name: BRAND, cs_phone: '1661-6656', website: MALL } });
    fs.writeFileSync(`${A}/ex/${file}`, inject(renderDmViewerHtml({ id: file, title, layout_mode: 'scroll', sections: out, brand_kit: { primary_color: '#1A1A1A' } }, '/api/dm/v')));
  };

  const tone = await lookToneOf(shelf.jpg);
  make('dm-shelf.html', '새해 루틴, 하나씩 골라 보세요', (push, tpl) => {
    tpl('hero_photo', {
      look: 'shelf', fit: 'cover', brand_name: BRAND, title: '새해 루틴,\n하나씩 골라 보세요', image: '/__ex__/img/shelf.jpg',
      items: GOODS.map((g, i) => ({ name: g.name, image: '', url: urlOf(g), x: shelf.spots[i].x, y: shelf.spots[i].y - (0.54 - g.cap) * (i < 3 ? 21.5 : 19) })),
    }, tone);
    tpl('products', { layout: 'grid', title: '오늘의 여섯 가지', items: GOODS.map((g) => ({ name: g.name, image: `/__ex__/img/${g.id}.jpg`, url: urlOf(g) })) });
    push('text_card', { headline: '혜택과 기간이 들어갈 자리', body: '담당자님이 정해 주신 내용을 그대로 넣습니다.', align: 'left' });
  });
  // DM 한 장 주소(QR · 「바로 열기」가 여는 곳) = 같은 DM 하나에 시안 표시와 열람 안내 한 줄만 더한다 · 글꼴은 파일 안에 싣는다
  const FACE = `@font-face{font-family:'Pretendard';font-weight:100 900;font-display:swap;src:url('../../../packages/frontend/public/diagnosis-examples/assets/fonts/PretendardVariable.woff2') format('woff2')}`;
  const NOTE = (t: string, css: string) => `<p style="margin:0;text-align:center;font:700 13.5px/1.5 Pretendard,sans-serif;${css}">${t}</p>`;
  const framed = fs.readFileSync(`${A}/ex/dm-shelf.html`, 'utf8');
  if (!framed.includes(HELPER)) throw new Error('틀 전용 스크립트를 못 찾음');
  const one = framed.replace(HELPER, '').replace(/(["'(])img\//g, '$1assets/paulaschoice/ex/img/')
    .replace(/<\/head>/i, `<style>${FACE}</style></head>`)
    .replace(/<body([^>]*)>/i, `<body$1>${NOTE('제안용 시안(브랜드 확인 전)', 'padding:9px 12px;background:#1a1a1a;color:#fff')}`)
    .replace(/<\/body>/i, `${NOTE('이 페이지는 열람 기록(시각, 접속 주소, 본 화면)을 남깁니다', 'padding:16px 20px 26px;background:#fff;color:#66605b;font-weight:500')}</body>`);
  fs.writeFileSync(path.join(__dirname, '../proposal-paulaschoice-dm.html'), one);
  make('dm-member.html', '새 멤버십이 시작됐습니다', (push, tpl) => {
    tpl('hero_photo', {
      look: 'through', fit: 'cut', brand_name: BRAND, big: '2027', title: '새 멤버십이 시작됐습니다', benefit: '등급마다 필요한 구매금액이 낮아졌습니다',
      image: '/__ex__/img/youth.webp', cta_label: '내 등급 확인하기', cta_url: `${MALL}/membership`,
    }, VIOLET);
    tpl('steps', {
      title: '이렇게 바뀌었습니다',
      s1_title: 'Bronze 등급은 Silver로 통합됐습니다',
      s2_title: '등급마다 필요한 구매금액이 낮아졌습니다',
      s3_title: '생일 혜택은 할인 쿠폰으로 바뀌었습니다',
    });
    push('text_card', { headline: '개편 전 Diamond 고객님은', body: '기존 유효기간까지 등급과 혜택이 그대로입니다', align: 'left' });
    tpl('cta', { cta_label: '내 등급 확인하기', cta_url: `${MALL}/membership` });
  });

  // ── 이메일 · 실제 발송과 같은 껍데기(제목 (광고) · 수신거부 꼬리)까지 입힌다 · 보내는 주소는 고객사 값이라 자리로 둔다
  await sharp(shelf.jpg).extract({ left: 0, top: 470, width: 1080, height: 1350 }).jpeg({ quality: 88 }).toFile(`${A}/ex/img/mail-hero.jpg`);
  const mail: any[] = [];
  const mtpl = (block: string, fields: Record<string, unknown>) => mail.push(createSection('tpl', `tpl-${mail.length + 1}`, mail.length, { block, age: 'base', palette: PLAIN, fields }));
  mtpl('head', { brand_name: BRAND, website: MALL });
  mtpl('hero_photo', { image: '/__ex__/img/mail-hero.jpg', title: '새해 루틴, 하나씩 골라 보세요', subtitle: '여섯 가지를 한자리에 모았습니다', cta_label: '공식몰 보러 가기', cta_url: MALL });
  mtpl('products', { layout: 'grid', title: '새해 루틴 여섯 가지', items: GOODS.map((g) => ({ name: g.name, image: `/__ex__/img/${g.id}.jpg`, url: urlOf(g) })) });
  mail.push(createSection('text_card', 'text_card-1', mail.length, { headline: '혜택과 기간이 들어갈 자리', body: '담당자님이 정해 주신 내용을 그대로 넣습니다.', align: 'left' }));
  mtpl('frame', { brand_name: BRAND, cs_phone: '1661-6656', website: MALL });
  const body = renderEmailSections(mail, { brandKit: { primary_color: '#1A1A1A' }, design: null, publicBase: 'https://__ex__' });
  const shell = composeCampaignShell({ subject: '새해 루틴, 하나씩 골라 보세요', htmlBody: body, isAd: true }, buildEmailAdFooter(BRAND, '보내는 주소', '/api/unsubscribes/form'));
  // 보는 사람의 컴퓨터가 어두운 모드여도 시안은 밝게(메일 바깥 바탕만 까맣게 바뀌는 규칙을 뺀다)
  const light = shell.html.replace(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{[^{}]*\{[^{}]*\}\s*\}/g, '').replace(/content="light dark"/g, 'content="light"');
  if (/scheme:\s*dark/.test(light)) throw new Error('어두운 모드 규칙이 남음');
  fs.writeFileSync(`${A}/ex/mail.html`, inject(light));

  // ── 몰 행사 페이지 · 제품과 같은 검사(sanitizeEpDoc)를 지난 문서만 그린다 · 올린 그림 이름은 uuid 만 받으므로 문서에는 uuid, 화면에는 실제 파일
  fs.writeFileSync(`${A}/ex/img/ev-hero.jpg`, await wideShelf(GOODS.map((g) => cut(g.id))));
  const CO = '00000000-0000-4000-8000-000000000000';
  const files = ['ev-hero', ...GOODS.map((g) => g.id)];
  const own = (f: string) => ({ src: 'own', url: `/api/dm/v/images/${CO}/00000000-0000-4000-8000-00000000000${files.indexOf(f) + 1}.jpg` });
  const blk = (t: string, look: string, d: Record<string, unknown>, opt: Record<string, unknown> = {}) => ({ ...newEpBlock(t, 'tabs', CO), look, d, opt });
  const goods = (ids: string[]) => ids.map((id) => GOODS.find((g) => g.id === id)!).map((g) => ({ src: 'own', name: g.name, price: 0, sale: 0, img: own(g.id).url, url: urlOf(g) }));
  const doc = sanitizeEpDoc({
    ...makeEpDoc('launch', { companyId: CO }), frame: 'tabs', mood: 'minimal', discount: null, periodOk: true, aiMark: false,
    slots: {
      head: [blk('hero', 'overlay', { img: own('ev-hero'), tone: 'dark', pos: 'top', focus: '34% 50%', kicker: '', big: '새해 루틴, 하나씩\u00a0골라\u00a0보세요', sub: '', btn: '', link: null }, { full: true })],
      pin: [],
      body: [
        blk('products', 'grid', { title: '부스터 앰플 세 가지', items: goods(['c15', 'nia10', 'peptide']) }, { cols: 3, badge: false }),
        blk('products', 'grid', { title: '함께 고르는 세 가지', items: goods(['bha', 'youth', 'toner']) }, { cols: 3, badge: false }),
      ],
      foot: [
        blk('join', 'card', { t: '혜택과 기간이 들어갈 자리', s: '담당자님이 정해 주신 내용을 그대로 넣습니다.', btn: '', link: null }),
        blk('cta', 'wide', { btn: '전체 상품 보기', link: { kind: 'mall', url: MALL } }),
      ],
    },
  }, { companyId: CO, prev: null });
  const assets = new Map(files.map((f) => { const key = epImageKey(own(f)); return [key, { key, kind: 'image', file: null, preview: `img/${f}.jpg`, out: '', zip: null, generated: false }]; }));
  const page = renderEpDoc(doc, { assets, mode: 'preview', hrefOf: (l: any) => (l && l.kind === 'mall' && l.url) || '#', caps: EP_CAPS_PREVIEW })
    .replace(/<p style="margin:0"><span[^>]*>0원<\/span><\/p>/g, '');   // 값은 비워 둔다(공식몰 값은 행사마다 바뀐다)
  if (/0원|기간을 정해|undefined/.test(page)) throw new Error('행사 페이지에 빈 값이 보임');
  fs.writeFileSync(`${A}/ex/event.html`, inject(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>새해 루틴, 하나씩 골라 보세요</title><style>html,body{margin:0;background:#fff}html{scrollbar-width:none}::-webkit-scrollbar{display:none}</style></head><body>${page}</body></html>`));
  console.log('제목', shell.subject);
  console.log('끝', fs.readdirSync(`${A}/ex`).join(' '));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
