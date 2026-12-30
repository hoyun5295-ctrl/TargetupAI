// 영상 첫 장면의 시작 그림 — 실제 상품 누끼를 민트 벽 앞에 세운다(엔진이 병을 새로 그리지 않게 · start_image 로 넣는다 · 비용 0)
//   node tools/film_first_frame.js <누끼.png> <낼 그림.png>
const sharp = require('../../../../packages/backend/node_modules/sharp');
const W = 1080, H = 1920, FOOT = 1330, JAR = 620; // 병 바닥 높이 · 병 너비
(async () => {
  const [src, out] = process.argv.slice(2);
  const p = await sharp(src).trim().resize({ width: JAR }).png().toBuffer({ resolveWithObject: true });
  const top = FOOT - p.info.height, left = (W - JAR) / 2;
  const bg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><defs>
    <radialGradient id="w" cx=".45" cy=".36" r=".8"><stop offset="0" stop-color="#d3ecd2"/><stop offset=".55" stop-color="#b3d9b4"/><stop offset="1" stop-color="#93c299"/></radialGradient>
    <linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b4d8b5" stop-opacity="0"/><stop offset=".05" stop-color="#b4d8b5"/><stop offset="1" stop-color="#c9e6c9"/></linearGradient>
    <filter id="b" x="-60%" y="-400%" width="220%" height="900%"><feGaussianBlur stdDeviation="26"/></filter><filter id="c" x="-60%" y="-400%" width="220%" height="900%"><feGaussianBlur stdDeviation="8"/></filter></defs>
    <rect width="${W}" height="${H}" fill="url(#w)"/><rect y="${FOOT - 105}" width="${W}" height="${H - FOOT + 105}" fill="url(#f)"/>
    <ellipse cx="${W / 2 + 120}" cy="${FOOT - 8}" rx="${JAR * 0.56}" ry="26" fill="#2c5a3a" fill-opacity=".42" filter="url(#b)"/><ellipse cx="${W / 2 + 6}" cy="${FOOT - 5}" rx="${JAR * 0.45}" ry="12" fill="#17382a" fill-opacity=".6" filter="url(#c)"/></svg>`;
  // 바닥에 옅게 비친 병
  const mirror = await sharp(p.data).flip().ensureAlpha().composite([{ input: Buffer.from(`<svg width="${JAR}" height="${p.info.height}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".26" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`), blend: 'dest-in' }]).blur(3).png().toBuffer();
  await sharp(Buffer.from(bg)).composite([{ input: mirror, left, top: FOOT - 14 }, { input: p.data, left, top }]).png().toFile(out);
  console.log('끝', p.info.width, p.info.height, 'top', top);
})();
