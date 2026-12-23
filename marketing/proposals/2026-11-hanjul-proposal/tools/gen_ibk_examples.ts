/**
 * 기업은행 맞춤 제안 7쪽 예시 생성(제품 코드 아님) — 한줄로 DM 뷰어로 뽑은 「OO은행」 가상 예시 셋.
 *   쓰기(PowerShell · packages/backend 에서): $env:TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}'; npx ts-node -T -P tsconfig.json <이 파일> <포스터 원본 폴더>
 *   포스터 원본 = 이미지 스튜디오 템플릿 예시(공개 주소 /api/image-studio/template-sample/<id>) · 금리 · 한도 · 혜택 숫자 0
 */
import fs from 'fs';
import path from 'path';
const R = 'C:/Users/ceo/projects/targetup';
const sharp = require(`${R}/packages/backend/node_modules/sharp`);
const { renderDmViewerHtml } = require(`${R}/packages/backend/src/utils/dm/dm-viewer`);
const { createSection } = require(`${R}/packages/backend/src/utils/dm/dm-section-registry`);
const src = fs.readFileSync(path.join(__dirname, 'gen_shiseido_examples.ts'), 'utf8');
const HELPER = /const HELPER = `([\s\S]*?)`;/.exec(src)![1];
const QUIET = /const QUIET = `([\s\S]*?)`;/.exec(src)![1];
const RAW = process.argv[2];
const A = `${R}/marketing/proposals/2026-11-hanjul-proposal/assets/ibk`;

// 예시 단추는 아무 데도 가지 않는다(가상 은행)
const inject = (h: string) => h.replace(/(https:\/\/__ex__)?\/__ex__\//g, '')
  .replace(/<head>/i, `<head>${QUIET}<style>div[style*="align-items:flex-start"]{text-align:left}</style>`)
  .replace(/<a href="\/api\/unsubscribes\/form"[^>]*>([^<]*)<\/a>/g, '<span>$1</span>')
  .replace(/<\/body>/i, `<script>addEventListener('click',function(e){if(e.target.closest&&e.target.closest('a'))e.preventDefault();},true);</script>${HELPER}</body>`);

const POSTERS = ['event-day-graduation', 'event-day-payday', 'event-open-moving', 'event-open-counter', 'event-mem-longtime', 'event-season-newyear-reset'];
const NOTICE = '금리와 한도, 대상 조건, 유의사항, 설명서와 약관 안내, 심의필 표시가 들어가는 자리입니다. 은행이 정해 주신 문구를 그대로 넣습니다.';
type Ex = { file: string; poster: string; title: string; cta: string; head: string; steps: [string, string][]; last: string };
const EX: Ex[] = [
  { file: 'dm-first.html', poster: 'event-day-payday', title: '첫 급여가 들어왔어요', cta: '급여통장 살펴보기', head: '이렇게 시작해 보세요', last: '앱에서 이어 보기',
    steps: [['자동이체 옮기기', '월세와 통신비, 보험료를 급여일 뒤로 맞춰 두면 챙기기 쉬워요'], ['통장 나누기', '쓰는 돈과 모으는 돈을 따로 두면 남는 돈이 보여요'], ['알림 켜기', '들어오고 나간 돈을 앱 알림으로 바로 확인하세요']] },
  { file: 'dm-shop.html', poster: 'event-open-counter', title: '개업을 축하드립니다', cta: '사장님 안내 보기', head: '문을 여는 날 챙길 것', last: '상담 예약하기',
    steps: [['사업용 통장 만들기', '개인 돈과 가게 돈을 나누면 장부 정리가 쉬워져요'], ['매출 입금 계좌 정하기', '카드 매출이 들어올 계좌를 먼저 정해 두세요'], ['세금 낼 돈 따로 두기', '부가세와 소득세 낼 돈을 미리 나눠 모아 두세요']] },
  { file: 'dm-long.html', poster: 'event-mem-longtime', title: '오래 함께해 주셔서 고맙습니다', cta: '이번 달 챙길 것 보기', head: '이번 달 챙겨 보세요', last: '담당 창구에 문의하기',
    steps: [['만기 날짜 확인', '곧 만기가 되는 예금이 있는지 살펴보세요'], ['연락처 확인', '바뀐 휴대폰 번호와 주소가 있으면 알려 주세요'], ['상담 시간 잡기', '기다리지 않게 방문 시간을 미리 정하세요']] },
];
const PLAIN = { bg: '#ffffff', ink: '#1c1b1a', sub: '#5f5b55', soft: '#f4f1ed', line: '#e4dfd8' };

(async () => {
  for (const p of POSTERS) {
    await sharp(`${RAW}/${p}.jpg`).resize({ width: 520 }).jpeg({ quality: 84 }).toFile(`${A}/poster/${p}.jpg`);
  }
  for (const e of EX) {
    await sharp(`${RAW}/${e.poster}.jpg`).resize({ width: 860 }).jpeg({ quality: 84 }).toFile(`${A}/ex/img/${e.poster}.jpg`);
    const out: any[] = [];
    const push = (type: string, props: Record<string, unknown>) => out.push(createSection(type, `${type}-${out.length + 1}`, out.length, props));
    const tpl = (block: string, fields: Record<string, unknown>) => push('tpl', { block, age: 'base', palette: PLAIN, fields });
    tpl('head', { brand_name: 'OO은행' });
    tpl('hero_poster', { image: `/__ex__/img/${e.poster}.jpg`, title: e.title, cta_label: e.cta, cta_url: 'https://__ex__/#' });
    tpl('steps', { title: e.head, ...Object.fromEntries(e.steps.flatMap(([t, l], i) => [[`s${i + 1}_title`, t], [`s${i + 1}_line`, l]])) });
    push('text_card', { headline: '꼭 확인해 주세요', body: NOTICE, align: 'left' });
    tpl('cta', { cta_label: e.last, cta_url: 'https://__ex__/#' });
    tpl('frame', { brand_name: 'OO은행' });
    fs.writeFileSync(`${A}/ex/${e.file}`, inject(renderDmViewerHtml({ id: e.file, title: e.title, layout_mode: 'scroll', sections: out, brand_kit: { primary_color: '#1A1A1A' } }, '/api/dm/v')));
  }
  console.log('끝', fs.readdirSync(`${A}/ex`).join(' '), fs.readdirSync(`${A}/poster`).length);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
