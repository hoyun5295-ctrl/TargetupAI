/**
 * 만든 포스터의 병 뚜껑을 실제 상품 사진의 뚜껑으로 맞춘다(비용 0) — 반투명 뚜껑은 엔진이 안쪽을 지어내기 쉽다.
 *   쓰기: node tools/keep_cap.js <포스터.png> <누끼.png> <낼 파일.jpg> <왼쪽> <위> <너비> <높이> [누끼에서 뚜껑이 차지하는 높이 비율]
 *   왼쪽 · 위 · 너비 · 높이 = 포스터 원본 크기에서 뚜껑 자리(px)
 *   빛은 포스터 것을 쓴다 = 원본 뚜껑의 밝기 무늬에 그 자리의 평균 색을 입힌다
 */
const sharp = require('../../../../packages/backend/node_modules/sharp');
const [poster, cut, out, ...n] = process.argv.slice(2);
const [left, top, width, height, part = 0.424] = n.map(Number);
(async () => {
  const c = await sharp(cut).metadata();
  const cap = sharp(cut).extract({ left: 0, top: 0, width: c.width, height: Math.round(c.height * part) }).resize(width, height, { fit: 'fill', kernel: 'lanczos3' }).ensureAlpha();
  const { data } = await cap.raw().toBuffer({ resolveWithObject: true });
  const base = await sharp(poster).removeAlpha().extract({ left, top, width, height }).raw().toBuffer();
  let a = [0, 0, 0], b = [0, 0, 0], k = 0;
  for (let i = 0; i < width * height; i++) if (data[i * 4 + 3] > 250) { for (let j = 0; j < 3; j++) { a[j] += data[i * 4 + j]; b[j] += base[i * 3 + j]; } k++; }
  const gain = a.map((v, j) => b[j] / v);
  const f = Math.round(width * 0.03); // 가장자리는 포스터와 섞는다
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, e = Math.min(x, width - 1 - x, y, (height - 1 - y) * 2) / f;
    for (let j = 0; j < 3; j++) data[i + j] = Math.min(255, data[i + j] * gain[j]);
    data[i + 3] *= Math.max(0, Math.min(1, e));
  }
  const patch = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
  const full = await sharp(poster).removeAlpha().composite([{ input: patch, left, top }]).png().toBuffer();
  await sharp(full).resize(1200).jpeg({ quality: 88, mozjpeg: true }).toFile(out);
  console.log('gain', gain.map((v) => v.toFixed(2)).join(' '), 'k', k);
})();
