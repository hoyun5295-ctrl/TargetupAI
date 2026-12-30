/**
 * 전용 제안 3쪽의 포스터 · 문자 그림 요청문 — 제품과 같은 함수(이미지 스튜디오 buildPosterPrompt)로 뽑는다(그림은 만들지 않는다 · 비용 0)
 *   쓰기(PowerShell · packages/backend 에서): $env:TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node"}'; npx ts-node -T -P tsconfig.json <이 파일>
 *   다음 업체 = 아래 LIST 와 같은 꼴의 json 파일을 뒤에 적는다(틀 이름 = image-studio-templates.ts · 글 세 줄) · 혜택 · 효능 말 0
 */
const R = 'C:/Users/ceo/projects/targetup/packages/backend/src/utils';
const { buildPosterPrompt, CHANNEL_PRESETS } = require(`${R}/image-studio`);
const { getTemplate } = require(`${R}/image-studio-templates`);
const LIST = process.argv[2] ? JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8')) : [
  { id: 'beauty-blind-stripes', preset: 'poster', texts: { label: 'NEW YEAR', title: '새해 첫 루틴', subtitle: '셀룰러유스 롱제비티 세럼' } },
  { id: 'beauty-acrylic-steps', preset: 'mms', texts: { label: 'NEW YEAR', title: '하나씩 골라 보세요', subtitle: '셀룰러유스 롱제비티 세럼' } },
];
for (const x of LIST) {
  const template = getTemplate(x.id);
  if (!template) throw new Error(`없는 틀 ${x.id}`);
  console.log(`\n===== ${x.id} (${CHANNEL_PRESETS[x.preset].aspectRatio})\n${buildPosterPrompt({ template, preset: CHANNEL_PRESETS[x.preset], texts: x.texts, hasProduct: true })}`);
}
process.exit(0);
