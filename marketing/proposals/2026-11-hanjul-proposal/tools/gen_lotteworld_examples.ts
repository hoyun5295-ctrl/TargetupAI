/**
 * 롯데월드 맞춤 제안 예시 생성(제품 코드 아님) — 한줄로 DM 뷰어로 뽑은 휴대폰 예시 셋 + 행사 페이지 엔진으로 뽑은 봄 축제 예시 하나.
 *   쓰기(PowerShell · packages/backend 에서): $env:TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}'; npx ts-node -T -P tsconfig.json <이 파일> [그림 원본 폴더]
 *   그림 원본 = 이 제안용으로 1223 에 AI 로 새로 만든 그림(폴더를 안 주면 줄여 둔 assets 그림을 그대로 씀) · 할인 · 날짜 · 경품 0 · 롯데월드 로고 · 캐릭터 0
 */
import fs from 'fs';
import path from 'path';
const R = 'C:/Users/ceo/projects/targetup';
const sharp = require(`${R}/packages/backend/node_modules/sharp`);
const { renderDmViewerHtml } = require(`${R}/packages/backend/src/utils/dm/dm-viewer`);
const { createSection } = require(`${R}/packages/backend/src/utils/dm/dm-section-registry`);
const { makeEpDoc, newEpBlock, sanitizeEpDoc } = require(`${R}/packages/backend/src/utils/event-page/ep-doc`);
const { renderEpDoc, epImageKey, EP_CAPS_PREVIEW } = require(`${R}/packages/backend/src/utils/event-page/ep-render`);
const src = fs.readFileSync(path.join(__dirname, 'gen_shiseido_examples.ts'), 'utf8');
const HELPER = /const HELPER = `([\s\S]*?)`;/.exec(src)![1].replace(",'KeyP']", ']'); // 바깥 쪽과 같게 인쇄 단축키는 연다
if (HELPER.includes('KeyP')) throw new Error('인쇄 단축키가 막혀 있음');
const QUIET = /const QUIET = `([\s\S]*?)`;/.exec(src)![1];
const RAW = process.argv[2];
const A = `${R}/marketing/proposals/2026-11-hanjul-proposal/assets/lotteworld`;
const CO = '00000000-0000-4000-8000-000000000000';
const BRAND = '롯데월드 어드벤처';

// [나오는 파일, 원본, 폭, 자를 자리(왼쪽 · 위 · 폭 · 높이)]
const PICS: [string, string, number, [number, number, number, number]?][] = [
  ['season/spring.jpg', 's1', 1920], ['season/summer.jpg', 's2', 1920], ['season/autumn.jpg', 's3', 1920], ['season/winter.jpg', 's4', 1920],
  ['when/first.jpg', 'm1', 900], ['when/birthday.jpg', 'm2', 900], ['when/rain.jpg', 'm3', 900], ['when/graduation.jpg', 'm4', 900], ['when/again.jpg', 'm5', 900], ['when/travel.jpg', 'm6', 900],
  ['cut/1.jpg', 'c1', 600], ['cut/2.jpg', 'c2', 600], ['cut/3.jpg', 'c3', 600], ['cut/4.jpg', 'c4', 600],
  ['ex/img/spring.jpg', 's1', 860, [0.415, 0, 0.53, 1]], ['ex/img/spring-hero.jpg', 's1', 860, [0.40, 0, 0.5, 1]], ['ex/img/first.jpg', 'm1', 860], ['ex/img/birthday.jpg', 'm2', 860],
  ['ex/img/food.jpg', 'e1', 760], ['ex/img/parade.jpg', 'c3', 760, [0, 0.28, 1, 0.5]],
];
const inject = (h: string) => h.replace(/(https:\/\/__ex__)?\/__ex__\//g, '')
  .replace(/<head>/i, `<head>${QUIET}<style>div[style*="align-items:flex-start"]{text-align:left}</style>`)
  .replace(/<a href="\/api\/unsubscribes\/form"[^>]*>([^<]*)<\/a>/g, '<span>$1</span>')
  .replace(/<\/body>/i, `<script>addEventListener('click',function(e){if(e.target.closest&&e.target.closest('a'))e.preventDefault();},true);</script>${HELPER}</body>`);

const NOTICE = '운영 시간과 휴무, 이용 요금, 우대 조건, 유의사항이 들어가는 자리입니다. 롯데월드가 정해 주신 내용을 그대로 넣습니다.';
type Ex = { file: string; pic: string; title: string; cta: string; head: string; steps: [string, string][]; last: string };
const EX: Ex[] = [
  { file: 'dm-spring.html', pic: 'spring', title: '올봄에도 여기서 만나요', cta: '봄 축제 먼저 보기', head: '하루를 이렇게 보내 보세요', last: '예매하러 가기',
    steps: [['낮에는 꽃길', '유리 지붕으로 빛이 드는 시간에 사진부터 남겨 두세요'], ['오후에는 퍼레이드', '시작 전에 자리를 잡으면 앞에서 볼 수 있어요'], ['밤에는 회전목마', '불이 켜지면 낮과 전혀 다른 모습이에요']] },
  { file: 'dm-birthday.html', pic: 'birthday', title: '이번 달은 네가 주인공', cta: '생일 하루 계획하기', head: '생일 하루, 이렇게 정해요', last: '친구에게 보내기',
    steps: [['함께 갈 친구 정하기', '이 화면을 보내고 되는 날을 골라 보세요'], ['먼저 탈 것 고르기', '꼭 타고 싶은 것 세 가지만 미리 정해요'], ['사진 남길 곳 정하기', '해가 질 무렵이 가장 예쁘게 나와요']] },
  { file: 'dm-first.html', pic: 'first', title: '아이와 처음 오시는 날', cta: '첫 방문 안내 보기', head: '오시기 전에 챙겨 주세요', last: '이용 안내 더 보기',
    steps: [['아이 키 재기', '놀이기구마다 탈 수 있는 키가 달라요. 오기 전에 확인해 주세요'], ['쉬는 시간 넣기', '아이 컨디션을 보면서 중간중간 쉬는 시간을 넣어 주세요'], ['만날 곳 정하기', '아이와 떨어졌을 때 만날 곳을 먼저 정해 주세요']] },
];
const PLAIN = { bg: '#ffffff', ink: '#1c1b1a', sub: '#5f5b55', soft: '#f4f1ed', line: '#e4dfd8' };

(async () => {
  for (const d of ['season', 'when', 'cut', 'ex/img']) fs.mkdirSync(`${A}/${d}`, { recursive: true });
  if (RAW) for (const [out, from, w, cut] of PICS) {
    if (!fs.existsSync(`${RAW}/${from}.png`)) continue;   // 원본을 안 준 그림 = 줄여 둔 것 그대로
    let s = sharp(`${RAW}/${from}.png`);
    if (cut) { const m = await s.metadata(); s = s.extract({ left: Math.round(cut[0] * m.width), top: Math.round(cut[1] * m.height), width: Math.round(cut[2] * m.width), height: Math.round(cut[3] * m.height) }); }
    let px = await s.resize({ width: w }).png().toBuffer();
    if (out.endsWith('spring-hero.jpg')) { // 글이 놓이는 아래쪽만 어둡게 — 회전목마 장식 위에서도 글이 읽히게
      const m = await sharp(px).metadata();
      px = await sharp(px).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${m.width}" height="${m.height}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset=".32" stop-color="#1a0f0c" stop-opacity="0"/><stop offset=".60" stop-color="#1a0f0c" stop-opacity=".66"/><stop offset="1" stop-color="#1a0f0c" stop-opacity=".74"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`) }]).png().toBuffer();
    }
    await sharp(px).jpeg({ quality: 80, mozjpeg: true }).toFile(`${A}/${out}`);
  }
  for (const e of EX) {
    const out: any[] = [];
    const push = (type: string, props: Record<string, unknown>) => out.push(createSection(type, `${type}-${out.length + 1}`, out.length, props));
    const tpl = (block: string, fields: Record<string, unknown>) => push('tpl', { block, age: 'base', palette: PLAIN, fields });
    tpl('head', { brand_name: BRAND });
    tpl('hero_poster', { image: `/__ex__/img/${e.pic}.jpg`, title: e.title, cta_label: e.cta, cta_url: 'https://__ex__/#' });
    tpl('steps', { title: e.head, ...Object.fromEntries(e.steps.flatMap(([t, l], i) => [[`s${i + 1}_title`, t], [`s${i + 1}_line`, l]])) });
    push('text_card', { headline: '꼭 확인해 주세요', body: NOTICE, align: 'left' });
    tpl('cta', { cta_label: e.last, cta_url: 'https://__ex__/#' });
    tpl('frame', { brand_name: BRAND });
    fs.writeFileSync(`${A}/ex/${e.file}`, inject(renderDmViewerHtml({ id: e.file, title: e.title, layout_mode: 'scroll', sections: out, brand_kit: { primary_color: '#1A1A1A' } }, '/api/dm/v')));
  }

  // 행사 페이지 — 제품 검사는 올린 그림 이름을 uuid 로만 받는다 → 문서에는 uuid 이름 · 화면에는 실제 파일(img/…)로 잇는다
  const IMG = ['spring-hero.jpg', 'parade.jpg', 'food.jpg', 'first.jpg'];
  const own = (f: string) => ({ src: 'own', url: `/api/dm/v/images/${CO}/00000000-0000-4000-8000-00000000000${IMG.indexOf(f) + 1}.jpg` });
  const doc = makeEpDoc('launch', { companyId: CO });
  const b = (t: string, look: string, d: Record<string, unknown>) => ({ ...newEpBlock(t, 'single', CO), look, d });
  const raw = {
    ...doc, mood: 'playful', discount: null,
    slots: {
      head: [b('hero', 'overlay', { img: own('spring-hero.jpg'), kicker: BRAND, big: '봄, 한 바퀴 더', sub: '꽃으로 꾸민 회전목마 앞에서 만나요', btn: '예매하러 가기', link: null, tone: 'light', pos: 'bottom', focus: '50% 40%' })],
      pin: [],
      body: [
        b('benefit', 'three', { title: '이번 봄에 할 일 세 가지', items: [
          { big: '걷기', t: '실내 꽃길 한 바퀴', s: '사진 남기기 좋은 자리를 미리 골라 두었습니다' },
          { big: '보기', t: '봄밤 퍼레이드', s: '시작 시간과 잘 보이는 자리를 알려 드립니다' },
          { big: '먹기', t: '봄에만 나오는 간식', s: '걷다가 들르기 좋은 순서로 모았습니다' }] }),
        b('benefit', 'alt', { title: '미리 보는 봄 축제', items: [
          { img: own('parade.jpg'), t: '꽃잎이 내리는 밤', s: '불이 꺼지면 퍼레이드가 시작됩니다.' },
          { img: own('food.jpg'), t: '벚꽃 아래 한 입', s: '손에 들고 걷기 좋은 간식을 골랐습니다.' },
          { img: own('first.jpg'), t: '아이와 함께라면', s: '놀이기구마다 탈 수 있는 키를 먼저 확인해 주세요.' }] }),
      ],
      foot: [
        b('join', 'card', { t: '누구와 함께 오시나요', s: '가는 날을 정하고 예매해 보세요', btn: '예매하러 가기', link: null }),
        b('notes', 'open', { items: ['운영 시간과 휴무, 공연 일정이 들어가는 자리입니다.', '놀이기구마다 키와 나이, 건강 상태에 따른 이용 제한이 있습니다.', '우대 조건과 유의사항은 롯데월드가 정해 주신 내용을 그대로 넣습니다.'] }),
      ],
    },
  };
  const ok = sanitizeEpDoc(raw, { companyId: CO, prev: null });
  const assets = new Map();
  for (const f of IMG) { const i = own(f); const key = epImageKey(i); assets.set(key, { key, kind: 'image', file: null, preview: `img/${f}`, out: '', zip: null, generated: true }); }
  const html = renderEpDoc(ok, { assets, mode: 'preview', hrefOf: () => '#', caps: EP_CAPS_PREVIEW });
  const dm = fs.readFileSync(`${A}/ex/dm-first.html`, 'utf8');
  const tail = dm.slice(dm.lastIndexOf("<script>addEventListener('click'"));   // 단추 막기 · 쪽 넘김 키 전달 = 휴대폰 예시와 같은 글
  if (!tail.startsWith('<script>')) throw new Error('예시 꼬리 스크립트를 못 찾음');
  fs.writeFileSync(`${A}/ex/event-spring.html`, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>봄 축제 행사 페이지(가상 예시)</title><style>html,body{margin:0;background:#fff8f3}html{scrollbar-width:none}::-webkit-scrollbar{display:none}</style></head><body>${html}${tail}`);
  console.log('끝', html.length, fs.readdirSync(`${A}/ex`).join(' '), JSON.stringify(ok.period), ok.aiMark);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
