// 시세이도 발표 파일 → 게시용 한 파일(그림 · 글꼴 · 영상 · 예시 화면을 안에 넣고 주석을 걷는다)
//   node tools/bundle_shiseido.js [--draft] [--src=파일] [출력 경로]
//   기본 출력 = 저장소 scratch/shiseido-pitch/shiseido-pitch.html(깃 밖)
//   게시 문의 응답 정책(img · font · media = data 주소만 · 바깥 통신 0 · 다른 주소의 iframe 0)에 맞춘다:
//     iframe src → srcdoc · 바깥 글꼴 링크 → 부모 글꼴을 FontFace 로 넘겨받음 · script src → 안에 넣음
//   --draft 없이 돌리면 다시 채울 값(data-todo) · 실물 자리(class slot)가 남은 원본을 거절한다
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const esbuild = require('../../../../packages/frontend/node_modules/esbuild');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
// 다른 발표 파일을 묶을 때 = --src=proposal-ibk.html(출력 경로를 함께 적는다)
const SRC = path.join(ROOT, (args.find((a) => a.startsWith('--src=')) || '--src=proposal-shiseido.html').slice(6));
if (path.basename(SRC) !== 'proposal-shiseido.html' && !args.some((a) => !a.startsWith('--'))) { console.error('실패: --src 를 쓰면 출력 경로도 적는다'); process.exit(1); }
const DRAFT = args.includes('--draft');
// 초안은 게시본과 다른 이름(게시 자리에 초안이 남지 않게)
const OUT = path.resolve(args.find((a) => !a.startsWith('--')) || path.join(ROOT, `../../../scratch/shiseido-pitch/shiseido-pitch${DRAFT ? '.draft' : ''}.html`));
const FFMPEG = process.env.FFMPEG || 'C:/Users/ceo/AppData/Roaming/Python/Python314/site-packages/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe';
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.m4a': 'audio/mp4' };

const die = (m) => { console.error(`실패: ${m}`); process.exit(1); };
const b64 = (buf, ext) => `data:${MIME[ext]};base64,${buf.toString('base64')}`;

// 영상 = 폭 720 · H.264 · 소리 유지(2쪽 「소리 켜고 보기」) · 한 번 돌릴 때마다 새로 줄인다(남겨 둔 중간 파일에 기대지 않는다)
const videoCache = new Map();
function videoData(abs) {
  if (videoCache.has(abs)) return videoCache.get(abs);
  const tmp = path.join(os.tmpdir(), `hjl-bundle-${process.pid}-${path.basename(abs)}`);
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', abs, '-vf', 'scale=min(720\\,iw):-2', '-c:v', 'libx264', '-preset', 'slow', '-crf', '24',
    '-maxrate', '3000k', '-bufsize', '6000k', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', tmp]);
  const buf = fs.readFileSync(tmp);
  fs.unlinkSync(tmp);
  console.log(`  영상 ${path.basename(abs)} ${(fs.statSync(abs).size / 1e6).toFixed(1)}MB → ${(buf.length / 1e6).toFixed(1)}MB`);
  const d = b64(buf, '.mp4');
  videoCache.set(abs, d);
  return d;
}

// 상대 경로 파일 하나 → data 주소(그림 · 글꼴 · 영상 · 음원만)
function dataOf(ref, baseDir) {
  const abs = path.resolve(baseDir, ref);
  const ext = path.extname(abs).toLowerCase();
  if (!MIME[ext]) die(`묶을 수 없는 종류 ${ref}`);
  if (!fs.existsSync(abs)) die(`없는 파일 ${ref}(${baseDir})`);
  return ext === '.mp4' ? videoData(abs) : b64(fs.readFileSync(abs), ext);
}

// 예시 화면 안 글꼴 = 부모 페이지의 글꼴 data 를 한 번 풀어 FontFace 로 넣는다(같은 2MB 를 화면마다 다시 싣지 않는다 · 바깥 글꼴 주소 0)
const CHILD_FONT = '<script>(function(){try{var w=parent,b=w.__hjlFont;if(!b){var s=[].map.call(w.document.querySelectorAll(\'style\'),function(x){return x.textContent}).join(\'\');'
  + 'var m=/font\\/woff2;base64,([A-Za-z0-9+\\/=]+)/.exec(s);if(!m)return;var r=atob(m[1]),u=new Uint8Array(r.length);for(var i=0;i<r.length;i++)u[i]=r.charCodeAt(i);b=w.__hjlFont=u.buffer;}'
  + '[\'Pretendard Variable\',\'Pretendard\'].forEach(function(n){document.fonts.add(new FontFace(n,b,{weight:\'100 900\'}))});}catch(e){}})();</script>';

const REF = /(["'(])((?:\.\.\/)*(?:[\w-]+\/)*[\w.-]+\.(?:jpe?g|png|webp|woff2|mp4|m4a))(?=["')])/g;

function bundleHtml(html, baseDir, child) {
  const keep = [];
  const hold = (s) => `\u0000${keep.push(s) - 1}\u0000`;
  // ① script · style 은 먼저 떼어 둔다(주석 걷기 = esbuild · 안의 '<!--' 글자를 HTML 주석으로 오인하지 않게)
  html = html.replace(/<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi, (all, tag, attrs, body) => {
    tag = tag.toLowerCase();
    if (tag === 'script') {
      // script src(예시 안 SDK)도 안에 넣고 같은 transform 을 거친다 = 주석 · 소스맵 주석이 한 길에서 걷힌다
      const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
      if (src && /^https?:/i.test(src[1])) die(`바깥 스크립트 ${src[1]}`);
      if (/\btype\s*=/i.test(attrs) && !/\btype\s*=\s*["'](?:text\/javascript|module)["']/i.test(attrs)) die(`모르는 스크립트 종류 ${attrs}`);
      const code = src ? fs.readFileSync(path.resolve(baseDir, src[1]), 'utf8') : body;
      const out = esbuild.transformSync(code, { loader: 'js', charset: 'utf8', legalComments: 'none' }).code;
      return hold(`<script${src ? attrs.replace(src[0], '') : attrs}>${out.replace(/<\/script/gi, '<\\/script')}</script>`);
    }
    const css = esbuild.transformSync(body, { loader: 'css', charset: 'utf8', legalComments: 'none' }).code;
    return hold(`<style${attrs}>${css}</style>`);
  });
  // ② HTML 주석 · 바깥 글꼴 링크 걷기
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  html = html.replace(/<link\b[^>]*href\s*=\s*["']https:\/\/cdn\.jsdelivr\.net\/gh\/orioncactus\/pretendard[^"']*["'][^>]*>/gi, '');
  if (/<link\b[^>]*\bhref\s*=/i.test(html)) die('남은 link 태그');
  // ③ 예시 화면 iframe = 그 HTML 을 묶어 srcdoc 으로
  html = html.replace(/<iframe\b([^>]*?)\ssrc\s*=\s*"([^"]+\.html)"([^>]*)>/gi, (all, a, ref, b) => {
    const abs = path.resolve(baseDir, ref);
    const inner = bundleHtml(fs.readFileSync(abs, 'utf8'), path.dirname(abs), true);
    return `<iframe${a} srcdoc="${inner.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"${b}>`;
  });
  // ④ 떼어 둔 블록 되돌리기 → 상대 경로 그림 · 글꼴 · 영상 = data 주소
  html = html.replace(/\u0000(\d+)\u0000/g, (all, i) => keep[+i]);
  html = html.replace(REF, (all, q, ref) => q + dataOf(ref, baseDir));
  if (child) html = html.replace(/<head>/i, `<head>${CHILD_FONT}`);
  return html;
}

let src = fs.readFileSync(SRC, 'utf8');
// 판정 = 속성(check_shiseido_copy.py 와 같은 기준) · 주석 안 안내 글자는 세지 않는다
if (!DRAFT && (/\sdata-todo\s*=/.test(src) || /\sclass="[^"]*\bslot\b/.test(src))) die('다시 채울 값(data-todo) · 실물 자리(slot)가 남았다 · 게시본은 check_shiseido_copy.py --final 통과 뒤');
let out = bundleHtml(src, ROOT, false);
out = out.replace(/<meta charset="utf-8">/i, '<meta charset="utf-8">\n<meta name="robots" content="noindex, nofollow">\n<meta name="referrer" content="no-referrer">');

// ⑤ 점검 = 남은 바깥 · 상대 참조 0 · 내부 표지 0(data 주소를 뺀 글에서)
const bare = out.replace(/data:[a-z]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g, 'data:');
const decoded = bare.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const left = [];
for (const m of decoded.matchAll(/\b(?:src|poster|srcset)\s*=\s*["']([^"']*)["']/gi)) if (!/^data:/.test(m[1])) left.push(m[0]);
// CSS url( 만(스크립트의 new URL( · toUrl( 은 아니다) · %23 = SVG 안 「#이름」 참조
for (const m of decoded.matchAll(/(?<![\w.$])url\(\s*["']?([^"')]*)/g)) if (!/^(data:|#|%23)/.test(m[1])) left.push(m[0]);
for (const m of decoded.matchAll(/(["'(])((?:\.\.\/)*(?:[\w-]+\/)+[\w.-]+\.(?:jpe?g|png|webp|woff2|mp4|m4a|html|js|css))(?=["')])/gi)) left.push(m[2]);
if (left.length) die(`묶지 못한 참조 ${[...new Set(left)].slice(0, 8).join(' · ')}`);
const MARKS = ['★', 'Codex', 'Harold', '설계서', 'assets/', 'tools/', 'scratch/', 'data-todo', 'TODO', 'approve', 'docs/', 'packages/', 'sourceMappingURL', 'Opus', 'Sonnet', 'Haiku', 'Claude', 'Anthropic', 'GPT', 'Gemini', 'Higgsfield', '힉스필드', '해피완'];
const hit = MARKS.filter((w) => decoded.includes(w) && !(DRAFT && w === 'data-todo'));
if (hit.length) die(`내부 표지가 남았다 ${hit.map((w) => { const i = decoded.indexOf(w); return `${w}(…${decoded.slice(Math.max(0, i - 40), i + 40).replace(/\s+/g, ' ')}…)`; }).join(' · ')}`);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, out);
console.log(`묶음 ${OUT} ${(Buffer.byteLength(out) / 1e6).toFixed(1)}MB${DRAFT ? ' (초안 · 게시 금지)' : ''}`);
