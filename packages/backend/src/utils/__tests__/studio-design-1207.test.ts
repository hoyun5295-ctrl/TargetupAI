// replaces: none
/**
 * ★ §26-7 보람 · 의뢰서 → 장면 → 그림(한줄로AI 스튜디오 엔진) — 단위 · 계약
 *   설계서 team-hanjullo docs/design.md §26-7 A · B · C · 0 ⑥ · I
 *   의뢰서 꼴 판정 · 장면 판정 · 기준 장면 상수 · 쓰임 표 = 프리셋 · OpenAI 크기 = 채널 비율 판정 안(두 표를 읽어 댄다) ·
 *   지금 크기 문자열 스냅 · 프롬프트(기준 줄 · 기준 없음 = 지금 출력) · 지문(templateId 요청 = 지금 키) · 다리 입력 가름
 */
import { describe, it, expect, vi } from 'vitest';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
import fs from 'fs';
import path from 'path';
import { readDesignBrief, checkDesignScene, designReferenceScene, designTemplate, designUseOf, designUseOfImage, designUsesPublic, DESIGN_USES, DESIGN_REFERENCE_TYPOGRAPHY, DESIGN_BASE_PROMPT } from '../studio-design';
import { buildPosterPrompt, openaiImageSize, resolvePreset, CHANNEL_PRESETS, channelLabelKo } from '../image-studio';
import { STUDIO_TEMPLATES, getTemplate } from '../image-studio-templates';
import { MEASURE_PATHS, measurePairOk } from '../team-copy-measure';

const SRC = path.resolve(__dirname, '..', '..');
const read = (...p: string[]) => fs.readFileSync(path.join(SRC, ...p), 'utf8');
const T = '0f8fad5b-d9cb-469f-a165-70867728950e';
const plainTemplate = STUDIO_TEMPLATES.find((t) => t.kind !== 'discount')!;
const discountTemplate = STUDIO_TEMPLATES.find((t) => t.kind === 'discount')!;

describe('의뢰서 꼴(A-1 · B-1 · 꼴 밖 = 칸 이름)', () => {
  it('쓰임 · 목적 · 칸 길이 · 꼴 = 칸 이름으로 거절', () => {
    expect(readDesignBrief(null)).toMatchObject({ ok: false, field: 'design' });
    expect(readDesignBrief({ use: 'tiktok', purpose: '겨울 보습' })).toMatchObject({ ok: false, field: 'use' });
    expect(readDesignBrief({ use: 'sns-feed' })).toMatchObject({ ok: false, field: 'purpose' });
    expect(readDesignBrief({ use: 'sns-feed', purpose: '가'.repeat(101) })).toMatchObject({ ok: false, field: 'purpose' });
    expect(readDesignBrief({ use: 'sns-feed', purpose: '겨울', mood: 3 })).toMatchObject({ ok: false, field: 'mood' });
    expect(readDesignBrief({ use: 'sns-feed', purpose: '겨울', sceneIdea: '가'.repeat(301) })).toMatchObject({ ok: false, field: 'sceneIdea' });
  });
  it('장면 생각의 혜택 낱말 = 그 칸 버림 + 안내 표시 · 그 밖 장면 생각 = 그대로', () => {
    const a = readDesignBrief({ use: 'sns-feed', purpose: '겨울 보습', sceneIdea: '창가 눈 · 30% 할인 스티커' });
    expect(a).toMatchObject({ ok: true, brief: { sceneIdea: '', benefitDropped: true } });
    const b = readDesignBrief({ use: 'kakao', purpose: '겨울 보습', sceneIdea: '눈 내린 창가 · 따뜻한 빛' });
    expect(b).toMatchObject({ ok: true, brief: { sceneIdea: '눈 내린 창가 · 따뜻한 빛', benefitDropped: false } });
    if (b.ok) expect(b.brief.use.presetKey).toBe('use-kakao');
  });
  it('출발 템플릿 = 있는 템플릿만 · 할인형 = 400', () => {
    expect(readDesignBrief({ use: 'poster', purpose: '송년', startTemplateId: 'no-such' })).toMatchObject({ ok: false, field: 'startTemplateId' });
    expect(readDesignBrief({ use: 'poster', purpose: '송년', startTemplateId: discountTemplate.id })).toMatchObject({ ok: false, field: 'startTemplateId' });
    const ok = readDesignBrief({ use: 'poster', purpose: '송년', startTemplateId: plainTemplate.id });
    expect(ok.ok && ok.brief.start?.id).toBe(plainTemplate.id);
  });
  it('기준 그림 = same · series(장 번호 2 ~ 10) · 참고 길은 장면 생각 · 출발 템플릿 · 목적을 읽지 않는다', () => {
    expect(readDesignBrief({ use: 'kakao', reference: { tempId: 'x', mode: 'same' } })).toMatchObject({ ok: false, field: 'reference' });
    expect(readDesignBrief({ use: 'kakao', reference: { tempId: T, mode: 'copy' } })).toMatchObject({ ok: false, field: 'reference' });
    expect(readDesignBrief({ use: 'sns-square', reference: { tempId: T, mode: 'series', slide: 1 } })).toMatchObject({ ok: false, field: 'slide' });
    expect(readDesignBrief({ use: 'sns-square', reference: { tempId: T, mode: 'series', slide: 11 } })).toMatchObject({ ok: false, field: 'slide' });
    const s = readDesignBrief({ use: 'sns-square', sceneIdea: 9, startTemplateId: 'no-such', reference: { tempId: T, mode: 'series', slide: 3 } });
    expect(s).toMatchObject({ ok: true, brief: { reference: { tempId: T, mode: 'series', slide: 3 }, start: null, sceneIdea: '' } });
    expect(readDesignBrief({ use: 'kakao', reference: { tempId: T, mode: 'same', slide: 4 } })).toMatchObject({ ok: true, brief: { reference: { mode: 'same', slide: null } } });
  });
});

describe('장면 판정(A-3 · 하나라도 걸리면 버림)', () => {
  const scene = 'A calm winter windowsill with soft morning light, frosted glass and a pale blue palette, the upper area left quiet and empty.';
  it('길이 · 숫자 · 큰따옴표 · 혜택 낱말', () => {
    expect(checkDesignScene({ scene, typography: 'Clean modern sans serif, bold headline.' })).toEqual({ scene, typography: 'Clean modern sans serif, bold headline.' });
    expect(checkDesignScene({ scene: 'short', typography: 'Clean modern sans serif.' })).toBeNull();
    expect(checkDesignScene({ scene: 'x'.repeat(801), typography: 'Clean modern sans serif.' })).toBeNull();
    expect(checkDesignScene({ scene, typography: 'bold' })).toBeNull();
    expect(checkDesignScene({ scene: `${scene} 3 candles`, typography: 'Clean modern sans serif.' })).toBeNull();
    expect(checkDesignScene({ scene: `${scene} "WINTER"`, typography: 'Clean modern sans serif.' })).toBeNull();
    expect(checkDesignScene({ scene: `${scene} big sale banner`, typography: 'Clean modern sans serif.' })).toBeNull();
    expect(checkDesignScene(null)).toBeNull();
  });
});

describe('같은 디자인 이어 가기 장면(B-2 · 서버 상수 · 장면 쓰기 AI 0)', () => {
  it('same · series = 상수 · 서체 줄 상수 · 글자를 옮기지 않는다', () => {
    const same = designReferenceScene({ tempId: T, mode: 'same', slide: null });
    const series = designReferenceScene({ tempId: T, mode: 'series', slide: 4 });
    expect(same.typography).toBe(DESIGN_REFERENCE_TYPOGRAPHY);
    expect(same.scene).toMatch(/Do not carry over any text from the reference image\./);
    expect(series.scene).toMatch(/card number 4 of the same series/);
    expect(series.scene).toMatch(/Do not carry over any text from the cover\./);
    // 참고 길 = 생성 처리 함수가 장면 쓰기 AI 를 부르지 않는다(참고가 있으면 상수 · 없을 때만 writeDesignScene)
    expect(read('routes', 'image-studio.ts')).toMatch(/const scene = design\.reference\s+\? designReferenceScene\(design\.reference\)\s+: await writeDesignScene\(/);
  });
  it('바탕 그림 사이드카 = 상수 프롬프트', () => expect(DESIGN_BASE_PROMPT).toBe('A finished marketing poster design.'));
});

describe('쓰임 표 · 프리셋(0 ⑥)', () => {
  it('쓰임마다 프리셋 하나 · 비율 = 프리셋 비율 · 새 셋 = 2K · 채널 태그 sns · kakao · 이름표', () => {
    for (const u of DESIGN_USES) {
      expect(CHANNEL_PRESETS[u.presetKey], u.key).toBeTruthy();
      expect(resolvePreset(u.presetKey).aspectRatio, u.key).toBe(u.ratio);
      expect(u.key).toMatch(/^[a-z0-9-]{1,32}$/);
    }
    expect(['use-sns-portrait', 'use-sns-square', 'use-kakao'].map((k) => [CHANNEL_PRESETS[k].aspectRatio, CHANNEL_PRESETS[k].imageSize, CHANNEL_PRESETS[k].channelSpec])).toEqual([['4:5', '2K', 'sns'], ['1:1', '2K', 'sns'], ['4:3', '2K', 'kakao']]);
    expect([channelLabelKo('sns'), channelLabelKo('kakao')]).toEqual(['SNS', '카카오']);
    expect(designUseOf('sns-feed')?.presetKey).toBe('use-sns-portrait');
    expect(designUseOf('nope')).toBeNull();
  });
  it('라이브러리 그림 쓰임 = 채널 태그 안에서 실제 비율에 가장 가까운 것', () => {
    expect(designUseOfImage('sns', 1080, 1080).key).toBe('sns-square');
    expect(designUseOfImage('sns', 1536, 1920).key).toBe('sns-feed');
    expect(designUseOfImage('email', 2048, 1536).key).toBe('email');
    expect(designUseOfImage(null, 1536, 2048).key).toBe('poster');
    expect(designUseOfImage('dm', null, null).key).toBe('dm');
  });
});

describe('OpenAI 크기(0 ⑥ · 설계 리뷰 1R #1)', () => {
  const ratioOf = (s: string) => { const [w, h] = s.split('x').map(Number); return w / h; };
  it('4:5 2K = 1536x1920 · 표에 없는 비율 = 지금 식 그대로(스냅)', () => {
    expect(openaiImageSize('4:5', '2K')).toBe('1536x1920');
    expect(Object.fromEntries(['3:4', '1:1', '4:3', '2:3', '16:9'].flatMap((a) => (['1K', '2K'] as const).map((s) => [`${a} ${s}`, openaiImageSize(a, s)])))).toEqual({
      '3:4 1K': '1008x1344', '3:4 2K': '1536x2048', '1:1 1K': '1168x1168', '1:1 2K': '1776x1776', '4:3 1K': '1344x1008', '4:3 2K': '2048x1536',
      '2:3 1K': '944x1424', '2:3 2K': '1456x2192', '16:9 1K': '1552x880', '16:9 2K': '2368x1328',
    });
  });
  it('SNS 쓰임 = 인스타 비율 판정 안 · 카카오 쓰임 = 카카오 이미지 비율 판정 안(두 표를 읽어 댄다)', () => {
    const ig = read('utils', 'sns', 'instagram.ts');
    const igMin = Number(ig.match(/imageAspectMin:\s*([\d.]+)/)![1]);
    const igMax = Number(ig.match(/imageAspectMax:\s*([\d.]+)/)![1]);
    const kk = fs.readFileSync(path.resolve(SRC, '..', '..', 'frontend', 'src', 'components', 'brand-send', 'brandImageSpec.ts'), 'utf8');
    const km = kk.match(/main:\s*\{[^}]*ratioMin:\s*([\d.]+),\s*ratioMax:\s*([\d.]+)/)!;
    for (const u of DESIGN_USES) {
      const p = resolvePreset(u.presetKey);
      const r = ratioOf(openaiImageSize(p.aspectRatio, p.imageSize));
      if (p.channelSpec === 'sns') { expect(r, u.key).toBeGreaterThanOrEqual(igMin); expect(r, u.key).toBeLessThanOrEqual(igMax); }
      if (p.channelSpec === 'kakao') { expect(r, u.key).toBeGreaterThanOrEqual(Number(km[1])); expect(r, u.key).toBeLessThanOrEqual(Number(km[2])); }
    }
  });
});

describe('프롬프트(A-4 · B-3)', () => {
  const base = { template: plainTemplate, preset: resolvePreset('use-sns-portrait'), texts: { title: '겨울 보습 루틴' }, hasProduct: false, now: new Date('2026-12-07T00:00:00Z') };
  it('기준 없음 = 지금 출력 그대로(reference null · 생략 같음)', () => {
    expect(buildPosterPrompt({ ...base, reference: null })).toBe(buildPosterPrompt(base));
  });
  it('기준 줄 = 형식 줄 바로 다음 · 제품과 함께면 첫 그림 = 제품 · 둘째 = 기준', () => {
    const lines = buildPosterPrompt({ ...base, hasProduct: true, reference: { mode: 'same', slide: null, withProduct: true } }).split('\n');
    const i = lines.findIndex((l) => l.startsWith('This is a complete marketing poster design'));
    expect(lines[i + 1]).toMatch(/^Two images are attached: the first is the product photo, the second is the reference design\./);
    const solo = buildPosterPrompt({ ...base, reference: { mode: 'series', slide: 2, withProduct: false } }).split('\n');
    expect(solo[solo.findIndex((l) => l.startsWith('This is a complete marketing poster design')) + 1]).toMatch(/^One image is attached: it is the reference design, not a product\./);
  });
  it('의뢰서 장면 = scaffold 자리 · 서체 줄 = 쓴 줄 · 금지 줄 · 글자 바닥 = 지금 차례', () => {
    const scene = { scene: 'A calm winter windowsill with soft morning light and a pale blue palette, the upper area quiet.', typography: 'Clean modern sans serif, bold headline.' };
    const p = buildPosterPrompt({ ...base, template: designTemplate(scene, null), scaffold: scene.scene, textPosition: 'top' });
    const lines = p.split('\n');
    expect(lines[0]).toBe(scene.scene);
    expect(p).toContain(`Typography direction (font mood and styling reference ONLY`);
    expect(p).toContain(scene.typography);
    expect(lines.findIndex((l) => l.startsWith('Use ONLY the text given above'))).toBeLessThan(lines.findIndex((l) => l.startsWith('FINAL LAYOUT RULE')));
    expect(p).not.toMatch(/Current Korean season/);
    // 출발 템플릿 = 그 템플릿 칸 그대로 + 쓴 서체 줄
    const t = designTemplate(scene, getTemplate(plainTemplate.id)!);
    expect([t.id, t.textStyle, t.scaffold]).toEqual([plainTemplate.id, scene.typography, scene.scene]);
  });
});

describe('처리 함수 · 다리 계약(A-2 · 0-1 · H)', () => {
  const route = read('routes', 'image-studio.ts');
  const produce = read('utils', 'team-produce.ts');
  it('지문 = templateId 요청은 지금 키(design 을 넣지 않음) · 의뢰서 길만 design', () => {
    expect(route).toMatch(/const designPath = !templateId && req\.body\?\.design !== undefined;/);
    expect(route).toMatch(/offer: offerRaw, \.\.\.\(designPath \? \{ design: req\.body\.design \} : \{\}\) \}\);/);
  });
  it('장면 쓰기 실패 = 400 DESIGN_SCENE_FAILED(미차감 · 체험 칸 되돌림 = 생성 catch) · 장면 쓰기 = 체험 칸 선점 뒤', () => {
    const gen = route.slice(route.indexOf("imageStudioRouter.post('/generate'"), route.indexOf("imageStudioRouter.get('/trial'"));
    expect(gen.indexOf('reserveStudioTrial(')).toBeLessThan(gen.indexOf('await writeDesignScene('));
    expect(gen.indexOf('await writeDesignScene(')).toBeLessThan(gen.indexOf('await generatePoster('));
    expect(gen).toMatch(/if \(!scene\) throw new StudioError\('DESIGN_SCENE_FAILED', 400, true\);/);
    expect(read('utils', 'studio-design.ts')).toMatch(/source: 'studio-design-scene', charge: \{ kind: 'included-in', parent: CREDIT_SOURCE\.generate \}, noCache: true/);
  });
  it('수정 = 처리 함수 이름만 붙임 · 다리 입력 꼴 가름 한 곳(items · designs · edit) · 바탕 다시 올리기 = as base', () => {
    expect(route).toMatch(/imageStudioRouter\.post\('\/edit', studioHandlers\.edit = async/);
    expect(produce).toMatch(/case 'poster': return runPosterKind\(user, token, input\);/);
    expect(produce).toMatch(/if \(Array\.isArray\(input\?\.designs\)\) return runDesigns\(user, token, input\);\s+if \(input\?\.edit && typeof input\.edit === 'object'\) return runDesignEdit\(user, token, input\);\s+return runPoster\(user, token, input\);/);
    expect(produce).toMatch(/attemptToken: `\$\{token\}-\$\{i\}`,\s+\}\);\s+if \(gen\.status !== 200\) \{\s+const f = failOf\(gen\)[\s\S]{0,200}out\.push\(\{ i, templateId, use, ok: false/);
    expect(produce).toMatch(/call\(studioHandlers\.edit, user, \{ tempId: e\.baseKey, instruction: e\.instruction, attemptToken: `\$\{token\}-0` \}\)/);
    expect(produce).toMatch(/if \(kind === 'poster' && opts\.as === 'base'\) \{/);
    expect(read('routes', 'team-bridge.ts')).toMatch(/produceAsset\(user, kind, \{ buffer, filename, mime \}, \{ as: req\.body\?\.as, use: req\.body\?\.use \}\)/);
  });
  it('재기 길 = img(그림 판 IMAGE 만 · 판정 새로 0)', () => {
    expect(MEASURE_PATHS).toContain('img');
    expect([measurePairOk('img', 'IMAGE'), measurePairOk('img', 'SNS'), measurePairOk('direct', 'IMAGE'), measurePairOk('sns', 'SNS')]).toEqual([true, false, false, true]);
  });
});

describe('한줄로AI 스튜디오 화면(F)', () => {
  const FRONT = path.resolve(SRC, '..', '..', 'frontend', 'src');
  const fe = (...p: string[]) => fs.readFileSync(path.join(FRONT, ...p), 'utf8');
  const page = fe('pages', 'ImageStudioPage.tsx');
  const design = fe('components', 'studio', 'StudioDesign.tsx');
  it('templates uses = 키 · 이름 · 비율 · 메모 · 프리셋 키만(프롬프트 0)', () => {
    for (const u of designUsesPublic()) expect(Object.keys(u).sort()).toEqual(['key', 'label', 'note', 'presetKey', 'ratio']);
  });
  it('의뢰서 길 = templateId 없이 design · 다른 규격 = same(그 카드 임시) · 시리즈 = 칸이 쥔 표지 하나 + 장 번호', () => {
    const body = fe('components', 'studio', 'StudioMake.tsx');
    expect(body).toMatch(/const buildDesignBody = [\s\S]{0,200}design: \{ use: design\.use,/);
    expect(body.slice(body.indexOf('const buildDesignBody = '), body.indexOf('const generate = async'))).not.toContain('templateId');
    expect(page).toMatch(/design: \{ use, reference: \{ tempId: base\.tempId, mode: 'same' \} \}/);
    expect(page).toMatch(/design: \{ use: s\.use, reference: \{ tempId: s\.tempId, mode: 'series', slide \} \}/);
    // 다음 장 단추 = 시리즈 칸 하나(카드 0)
    expect(page).not.toContain('다음 장 만들기');
    expect(design.match(/^\s+다음 장 만들기 · /gm)).toHaveLength(1);
    expect(page.match(/onNext=\{/g)).toHaveLength(1);
  });
  it('표지 저장 = 소재를 바탕으로 다시 올려 이어 간다 · 표지 지움 = 칸 닫힘 · 라이브러리 = design-base', () => {
    expect(page).toMatch(/if \(series\?\.tempId === c\.tempId\) void rebaseSeries\(r\.asset\.id, c\.tempId\);/);
    expect(page).toMatch(/setSeries\(\(cur\) => \(cur && cur\.tempId === c\.tempId \? null : cur\)\);/);
    expect(page.match(/studioPost\('\/api\/image-studio\/design-base', \{ assetId/g)).toHaveLength(2);
  });
  it('화면 문장 = 모델 이름 0 · native dialog 0', () => {
    for (const s of [design, page]) {
      expect(s).not.toMatch(/Gemini|GPT|OpenAI|Claude|Anthropic|나노바나나|\bopus\b|\bsonnet\b|\bhaiku\b/i);
      expect(s).not.toMatch(/\b(alert|confirm|prompt)\(/);
    }
  });
});