/**
 * ★ 1220 C197 §5 한 명 영상 = 엔진 글 · 시스템 글 · 판정 · 꼴 읽기가 글자 그대로(금 기준 지문)
 *   지문 = C197 구현 전 코드로 한 번 적은 값(fixtures/c197-golden-1220.json) · 다시 적기 = C197_GOLDEN_WRITE=1 (구현 전에만)
 *   ★ 1228 C212 다시 적음 = 상품이 있는 엔진 글(prompt · direct 끝 1)과 엔진 글 시스템 글(sys)만 바뀜(고객 상품의 로고 · 라벨을 그대로 둠) · 상품 없음 · 판정 · 꼴 읽기 = 그대로
 *   ★ 1230 C224 다시 적음 = 예시 다섯의 글(brief · plan · prompt)만 바뀜 · 직접 쓰기 34 · 시스템 글 17 · 판정 깃발 170 · 틀 글 = 앞 지문과 같음을 키마다 대조함
 *   레시피 5 × 모델 17(숨김 포함) × 사진 있음 · 없음 = 엔진 글 170 + 직접 쓰기 34 + 모델마다 시스템 글 · 꼴 읽기 · 판정 깃발.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { CF_MODELS, CF_DEFAULT_MODEL } from '../video-cf-models';
import { CF_RECIPES, cfRecipePins } from '../video-cf-recipes';
import {
  readCfBrief, readCfPlan, cfFlagsOf, assembleRecipePlan, buildCfPrompt, cfPlanSystem, cfPlanRecipeSystem, cfPromptSystem, cfVoice,
  CF_FRAME_SYSTEM, CF_FRAME_WORN_LINE, type CfPlan, type CfPromptParts,
} from '../video-cf';

const FILE = path.join(__dirname, 'fixtures', 'c197-golden-1220.json');
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const RAW_SCRIPT = ['결온 세럼이에요.', '한 방울 덜어 볼에 두드려 주세요.', '보습을 결온과 함께해요.'];
const raw = (n: number) => ({ script: RAW_SCRIPT, cuts: Array.from({ length: n }, () => ({ action: '제품을 화면에 보여 준다', left: '제품을 든다', right: '손을 편다' })) });
const DIRECT = {
  concept: '밝은 방에서 제품 소개', outfit: '크림색 니트', place: '밝은 거실', notNumbers: [],
  script: [{ line: RAW_SCRIPT[0], cut: 1 }, { line: RAW_SCRIPT[1], cut: 2 }, { line: RAW_SCRIPT[2], cut: 3 }],
  cuts: [
    { t0: 0, t1: 3.4, shot: 'chest', pov: 'selfie', action: '제품을 든다', left: '제품을 든다', right: '카메라를 든다', product: 'left', speaks: 1 },
    { t0: 3.4, t1: 8.4, shot: 'waist', pov: 'static', action: '제품을 쓴다', left: '제품을 든다', right: '볼을 두드린다', product: 'left', speaks: 2 },
    { t0: 8.4, t1: 12.6, shot: 'close', pov: 'selfie', action: '웃으며 말한다', left: '카메라를 든다', right: '손을 편다', product: 'none', speaks: 3 },
    { t0: 12.6, t1: 15, shot: 'waist', pov: 'static', action: '미소 짓는다', left: '손을 모은다', right: '손을 모은다', product: 'counter', speaks: null },
  ],
};
const partsOf = (plan: CfPlan, hp: boolean, pins: { style: string; static: string } | null): CfPromptParts => ({
  style: pins ? pins.style : 'a bright phone-camera look with soft daylight, vertical social format.',
  productLook: hp ? 'a plain palm-sized white bottle with a smooth cap, plain and unprinted with no label' : '', productNoun: hp ? 'white bottle' : '', surface: hp ? 'the white counter' : '',
  outfit: 'a cream knit crew-neck sweater with a closed neckline', narrative: 'in a bright room the presenter shows the product and closes on a warm smile',
  cuts: plan.cuts.map((c) => ({ t0: c.t0, t1: c.t1, action: 'shows the product to the camera' })), static: pins ? pins.static : 'a bright airy living room in natural daylight, plain walls with no lettering.',
});

function golden(): Record<string, string> {
  const out: Record<string, string> = {};
  out['frame-system'] = sha(CF_FRAME_SYSTEM);
  out['frame-worn'] = sha(CF_FRAME_WORN_LINE);
  for (const m of CF_MODELS) {
    const modelArg = m.id === CF_DEFAULT_MODEL.id ? undefined : m.id;
    out[`sys|${m.id}`] = sha([cfPlanSystem(m), cfPlanRecipeSystem(m), cfPromptSystem(false, m), cfPromptSystem(true, m), cfVoice(undefined, m)].join('\n§\n'));
    for (const hp of [true, false]) {
      const d = readCfPlan({ ...DIRECT, ...(modelArg ? { model: modelArg } : {}), cuts: DIRECT.cuts.map((c) => ({ ...c, product: hp ? c.product : 'none' })) });
      if (!d.ok) throw new Error(`direct ${m.id}`);
      out[`direct|${m.id}|${hp ? 1 : 0}`] = sha(buildCfPrompt(partsOf(d.value, hp, null), d.value, { hasProduct: hp, industry: 'beauty', model: m }));
    }
    for (const r of CF_RECIPES) {
      const brief = { brand: r.labels.brand, industry: r.industry, product: { name: r.labels.product, use: '' }, event: { what: '', benefit: '', period: '' }, message: r.labels.say, tone: '', place: '', recipeId: r.id, ...(modelArg ? { model: modelArg } : {}) };
      const b = readCfBrief(brief);
      out[`brief|${r.id}|${m.id}`] = sha(JSON.stringify(b));
      for (const hp of [true, false]) {
        const shaped = assembleRecipePlan(r, raw(r.frame.cuts.length), hp, m) as object;
        const p = readCfPlan({ ...shaped, ...(modelArg ? { model: modelArg } : {}) });
        if (!p.ok) throw new Error(`plan ${r.id} ${m.id}`);
        const pins = cfRecipePins(r, m);
        out[`plan|${r.id}|${m.id}|${hp ? 1 : 0}`] = sha(JSON.stringify(p.value));
        out[`flags|${r.id}|${m.id}|${hp ? 1 : 0}`] = sha(JSON.stringify(b.ok ? cfFlagsOf(p.value, b.value, hp) : b));
        out[`prompt|${r.id}|${m.id}|${hp ? 1 : 0}`] = sha(buildCfPrompt(partsOf(p.value, hp, pins), p.value, { hasProduct: hp, industry: r.industry, model: m, ambience: pins.ambience }));
      }
    }
  }
  return out;
}

describe('C197 §5 한 명 영상 금 기준 지문', () => {
  it('지금 코드의 지문 = C197 구현 전 지문', () => {
    const now = golden();
    if (process.env.C197_GOLDEN_WRITE === '1') {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      fs.writeFileSync(FILE, `${JSON.stringify(now, null, 1)}\n`);
    }
    const want = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Record<string, string>;
    expect(Object.keys(want).filter((k) => k.startsWith('prompt|')).length).toBe(CF_RECIPES.length * CF_MODELS.length * 2);
    expect(now).toEqual(want);
  });
});
