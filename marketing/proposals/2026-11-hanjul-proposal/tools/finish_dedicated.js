// 전용 제안 페이지의 마지막 조립 — 주소 둘(본 페이지 · DM 한 장)을 정하고 QR 과 「바로 열기」를 채워 올릴 파일로 만든다
//   node tools/finish_dedicated.js <업체 영문> <회사 이름> [출력 폴더]     예) node tools/finish_dedicated.js paulaschoice 폴라초이스
//   읽는 것 = proposal-<업체>.html · proposal-<업체>-dm.html · 내는 곳 = scratch/<업체>-pitch/final(깃 밖)
//   다시 돌려도 같은 주소를 쓴다(그 폴더의 tokens.json). ⛔ 주소 32자는 화면에 찍지 않는다(앞 8자만) · 문서와 대화에 옮기지 않는다
'use strict';
const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const QR = require('../../../../packages/backend/node_modules/qrcode');
const BASE = 'https://hanjul.ai/api/pitch/';
const [id, company, dir] = process.argv.slice(2);
const die = (m) => { console.error(`실패: ${m}`); process.exit(1); };
if (!/^[a-z0-9-]+$/.test(id || '') || !company) die('node tools/finish_dedicated.js <업체 영문> <회사 이름>');
const OUT = path.resolve(dir || path.join(ROOT, `../../../scratch/${id}-pitch/final`));
fs.mkdirSync(OUT, { recursive: true });
const keep = path.join(OUT, 'tokens.json');
const token = fs.existsSync(keep) ? JSON.parse(fs.readFileSync(keep, 'utf8')) : { page: randomBytes(16).toString('hex'), dm: randomBytes(16).toString('hex') };
fs.writeFileSync(keep, JSON.stringify(token));

const bundle = (src) => { // 채울 자리가 남은 채로 묶는다(여기서 채우고 아래에서 0 을 확인한다)
  const tmp = path.join(OUT, 'bundle.tmp');
  execFileSync(process.execPath, [path.join(__dirname, 'bundle_shiseido.js'), `--src=${src}`, '--draft', tmp], { stdio: ['ignore', 'ignore', 'inherit'] });
  const html = fs.readFileSync(tmp, 'utf8'); fs.unlinkSync(tmp); return html;
};
(async () => {
  const qr = await QR.toDataURL(BASE + token.dm, { margin: 1, width: 400, errorCorrectionLevel: 'M' });
  const main = bundle(`proposal-${id}.html`)
    .replace(/<img data-todo="QR" src="[^"]*"/g, `<img src="${qr}"`)
    .replace(/data-todo="DM 한 장 주소" href="#"/g, `href="${BASE}${token.dm}" target="_blank" rel="noopener"`);
  const dm = bundle(`proposal-${id}-dm.html`);
  for (const [name, html] of [['본 페이지', main], ['DM 한 장', dm]]) if (/\sdata-todo\s*=/.test(html)) die(`${name}에 채울 자리가 남았다`);
  if (!main.includes(qr) || !main.includes(`href="${BASE}${token.dm}"`)) die('QR 이나 바로 열기 자리를 못 찾았다');
  const slides = (main.match(/<section class="slide/g) || []).length;
  for (const [key, html, count] of [['page', main, slides], ['dm', dm, 1]]) {
    fs.writeFileSync(path.join(OUT, `${token[key]}.html`), html);
    fs.writeFileSync(path.join(OUT, `${token[key]}.meta.json`), JSON.stringify({ template: id, company: key === 'dm' ? `${company} DM 한 장` : company, draftId: null, draftVersion: null, issuedBy: null, issuedAt: new Date().toISOString(), slideCount: count }));
    console.log(key === 'dm' ? 'DM 한 장' : '본 페이지', token[key].slice(0, 8), `${count}쪽`, `${(Buffer.byteLength(html) / 1e6).toFixed(1)}MB`);
  }
})().catch((e) => die(String(e.message).replace(/([a-f0-9]{8})[a-f0-9]{24}/g, '$1…'))); // 파일 이름이 곧 주소라 오류 글에서도 앞 8자만
