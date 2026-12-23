/**
 * 기업은행 맞춤 제안 10쪽 예시 생성(제품 코드 아님) — 행사 페이지 엔진(utils/event-page)으로 뽑은 「OO은행」 가상 세미나 초대 페이지.
 *   쓰기(PowerShell · packages/backend 에서): $env:TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}'; npx ts-node -T -P tsconfig.json <이 파일> [그림 원본 폴더]
 *   그림 원본 = 이 예시용으로 1223 에 AI 로 새로 만든 세 장(폴더를 안 주면 이미 줄여 둔 assets 그림을 그대로 씀) · 금리 · 한도 · 혜택 숫자 0
 */
import fs from 'fs';
const R = 'C:/Users/ceo/projects/targetup';
const sharp = require(`${R}/packages/backend/node_modules/sharp`);
const { makeEpDoc, newEpBlock, sanitizeEpDoc } = require(`${R}/packages/backend/src/utils/event-page/ep-doc`);
const { renderEpDoc, epImageKey, EP_CAPS_PREVIEW } = require(`${R}/packages/backend/src/utils/event-page/ep-render`);
const RAW = process.argv[2];
const A = `${R}/marketing/proposals/2026-11-hanjul-proposal/assets/ibk/ex`;
const CO = '00000000-0000-4000-8000-000000000000';
const IMG: Record<string, { from: string; w: number }> = {
  'ev-talk.jpg': { from: 'g1', w: 860 },
  'ev-ask.jpg': { from: 'g5', w: 700 },
  'ev-meet.jpg': { from: 'g4', w: 700 },
};

// 제품 검사는 올린 그림 이름을 uuid 로만 받는다 → 문서에는 uuid 이름 · 화면에는 실제 파일(img/…)로 잇는다
const own = (f: string) => ({ src: 'own', url: `/api/dm/v/images/${CO}/00000000-0000-4000-8000-00000000000${Object.keys(IMG).indexOf(f) + 1}.jpg` });

(async () => {
  if (RAW) for (const [f, v] of Object.entries(IMG)) await sharp(`${RAW}/${v.from}.png`).resize({ width: v.w }).jpeg({ quality: 82 }).toFile(`${A}/img/${f}`);
  const doc = makeEpDoc('launch', { companyId: CO });
  const b = (t: string, look: string, d: Record<string, unknown>) => ({ ...newEpBlock(t, 'single', CO), look, d });
  const raw = {
    ...doc, mood: 'natural', discount: null, periodOk: true, period: { from: '2027-01-18', to: '2027-01-22', toTime: '18:00' },
    slots: {
      head: [b('hero', 'split', { img: own('ev-talk.jpg'), kicker: 'OO은행 기업 고객 초대', big: '사장님 세미나 주간', sub: '{period}, 가까운 영업점에서 만나요', btn: '참석 신청하기', link: null })],
      pin: [],
      body: [
        b('benefit', 'three', { title: '이날 들려드리는 이야기', items: [
          { big: '세금', t: '신고 전에 챙길 것', s: '부가가치세와 원천세 일정을 정리합니다' },
          { big: '자금', t: '한 장으로 보는 계획', s: '들어오고 나가는 돈을 함께 적어 봅니다' },
          { big: '업무', t: '앱으로 줄이는 일', s: '이체와 증빙을 앱에서 처리하는 법입니다' }] }),
        b('benefit', 'alt', { title: '함께 준비했습니다', items: [
          { img: own('ev-ask.jpg'), t: '묻고 답하는 시간', s: '미리 적어 주신 질문부터 차례로 답해 드립니다.' },
          { img: own('ev-meet.jpg'), t: '따로 하는 상담', s: '세미나 뒤에 영업점 담당자와 조용히 이야기 나눌 수 있습니다.' }] }),
      ],
      foot: [
        b('join', 'card', { t: '자리를 준비해 두겠습니다', s: '신청하시면 장소와 시간을 알려 드립니다', btn: '참석 신청하기', link: null }),
        b('notes', 'open', { items: ['상품에 가입하지 않으셔도 참석하실 수 있습니다.', '강연 내용과 시간은 영업점마다 다를 수 있습니다.', '심의필 표시와 은행이 정한 유의사항이 들어가는 자리입니다.'] }),
      ],
    },
  };
  const ok = sanitizeEpDoc(raw, { companyId: CO, prev: null });   // 제품과 같은 검사를 지난 문서만 그린다
  const assets = new Map();
  for (const f of Object.keys(IMG)) { const i = own(f); const key = epImageKey(i); assets.set(key, { key, kind: 'image', file: null, preview: `img/${f}`, out: '', zip: null, generated: true }); }
  const html = renderEpDoc(ok, { assets, mode: 'preview', hrefOf: () => '#', caps: EP_CAPS_PREVIEW });
  const dm = fs.readFileSync(`${A}/dm-first.html`, 'utf8');
  const tail = dm.slice(dm.lastIndexOf("<script>addEventListener('click'"));   // 단추 막기 · 쪽 넘김 키 전달 = 7쪽 예시와 같은 글
  fs.writeFileSync(`${A}/event-seminar.html`, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OO은행 사장님 세미나 주간(가상 예시)</title><style>html,body{margin:0;background:#f6f2ea}html{scrollbar-width:none}::-webkit-scrollbar{display:none}</style></head><body>${html}${tail.startsWith('<script>') ? tail : ''}`);
  console.log('끝', html.length, tail.length, tail.slice(-60));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
