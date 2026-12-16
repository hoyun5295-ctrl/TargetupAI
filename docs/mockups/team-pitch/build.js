// Team 한줄로 제안 페이지 배포판 묶기 — B안(b.html) → 파일 하나(글꼴 · 화면 · 영상을 data 주소로 · 바깥 요청 0)
//   node docs/mockups/team-pitch/build.js [출력 경로]   기본 = scratch/team-pitch/team-pitch.html(깃 밖)
//   서버 응답 정책(utils/watch-alert.ts PITCH_RESPONSE_HEADERS)이 data 주소만 허락해서 전부 안에 넣는다.
//   목업 표지 · 알림을 빼고 연락 창 · 열람 신호(final.js · final.css)를 넣는다.
'use strict';
const fs = require('fs');
const path = require('path');

const D = __dirname;
const OUT = path.resolve(process.argv[2] || path.join(D, '../../../scratch/team-pitch/team-pitch.html'));
const read = (p) => fs.readFileSync(path.join(D, p), 'utf8');
const data = (p, mime) => `data:${mime};base64,${fs.readFileSync(path.join(D, p)).toString('base64')}`;
const die = (m) => { console.error(`실패: ${m}`); process.exit(1); };
const swap = (s, from, to) => { if (!s.includes(from)) die(`못 찾음: ${from.slice(0, 60)}`); return s.split(from).join(typeof to === 'function' ? to() : to); };

const SHOTS = fs.readdirSync(path.join(D, 'shots')).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5));
const VIDS = ['beauty-kyeolon', 'clinic-thermage', 'fashion-soyo', 'food-ohudam', 'commerce-haru'];
const MEDIA = `const SHOT = ${JSON.stringify(Object.fromEntries(SHOTS.map((s) => [s, data(`shots/${s}.webp`, 'image/webp')])))};\n`
  + `const VID = ${JSON.stringify(Object.fromEntries(VIDS.map((v) => [v, data(`../video-studio-start/src/v/${v}.mp4`, 'video/mp4')])))};\n`;

// 주석 · 목업 표지 · 알림을 걷어 낸다(esbuild = frontend 에 이미 있음 · 주석 0)
const esbuild = require('../../../packages/frontend/node_modules/esbuild');
const tidy = (code, loader) => esbuild.transformSync(code, { loader, charset: 'utf8', legalComments: 'none' }).code;

let css = (read('base.css') + read('final.css')).replace(/^\/\* 목업 표지[^\n]*\n(\.mock-tag|\.toast)[^\n]*\n(\.toast)[^\n]*\n(\.toast)[^\n]*\n/m, '');
css = swap(css, "url('../calendar-2027/img/PretendardVariable.woff2')", `url('${data('../calendar-2027/img/PretendardVariable.woff2', 'font/woff2')}')`);
css = tidy(css, 'css');

let js = read('base.js');
js = js.replace(/\nfunction toast\(msg\) \{[\s\S]*?\n\}\n/, '\n');
js = swap(js, 'src="shots/${s}.webp"', 'src="${SHOT[s]}"');
js = swap(js, 'src="../video-studio-start/src/v/${v.id}.mp4"', 'src="${VID[v.id]}"');
js = tidy(js, 'js');

let html = read('b.html');
html = swap(html, '<title>Team 한줄로 · 목업 B안 체험형</title>', '<title>Team 한줄로 | 마케팅은 맡기고, 기록은 쌓으세요</title>\n<meta name="robots" content="noindex, nofollow">');
html = swap(html, '<link rel="stylesheet" href="base.css">', () => `<style>${css}</style>`);
html = swap(html, '<div class="mock-tag">목업 B안 체험형</div>\n', '');
html = swap(html, "$$('[data-cta]').forEach((b) => b.addEventListener('click', () => toast('목업입니다. 실제 페이지에서는 신청 화면으로 이어집니다.')));\n", '');
html = swap(html, 'background-image:url(shots/${shot}.webp)', 'background-image:url(${SHOT[shot]})');
html = swap(html, '<script src="base.js"></script>', () => `<script>${MEDIA}${js}</script>`);
html = swap(html, '</script>\n</body>', () => `</script>\n<script>${tidy(read('final.js'), 'js')}</script>\n</body>`);
// 페이지 안 스크립트 · 스타일의 주석도 걷는다
html = html.replace(/<(script|style)>([\s\S]*?)<\/\1>/g, (all, tag, body) => (body.includes('data:') ? all : `<${tag}>${tidy(body, tag === 'style' ? 'css' : 'js')}</${tag}>`));

// 점검 — 바깥 · 상대 참조 0 · 목업 표지 0 · 모델명 0(data 주소를 뺀 글에서)
const bare = html.replace(/data:[a-z]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g, 'data:');
const left = [
  ...bare.matchAll(/\b(?:src|href)\s*=\s*["'](?!data:|#|tel:|mailto:|\$\{)[^"']+["']/gi),
  ...bare.matchAll(/url\((?!['"]?data:|\$\{)[^)]*\)/gi),
].map((m) => m[0]);
for (const w of ['목업', 'mock-tag', 'toast(', '.webp', '.mp4', '.woff2', 'Claude', 'Opus', 'Sonnet', 'Haiku', 'GPT', 'Gemini', 'Higgsfield', 'Anthropic']) if (bare.includes(w)) left.push(w);
if (left.length) die(`남은 참조 · 표지: ${[...new Set(left)].join(' | ')}`);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
console.log(`${OUT} ${(fs.statSync(OUT).size / 1024 / 1024).toFixed(1)}MB · 화면 ${SHOTS.length} · 영상 ${VIDS.length}`);
