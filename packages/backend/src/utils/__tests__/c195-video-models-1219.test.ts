// replaces: none
/**
 * ★ 1219 C195 영상 모델 고르기(설계서 docs/2026-12-19-c195-video-model-select-design.md §6 1 ~ 11 · 16 ~ 18)
 *   모델 표 CT · 기본 모델 = 지금 글 · 모델마다 엔진 글 · 의뢰 칸 · 미성년 × 피부과 · plan 잠금 · 시트 접수 · 검사 · 공개 그림 길 · 화면 소스.
 *   Team 쪽(12 ~ 15 · 19) = team-hanjullo server/src/__tests__/hanbit.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const BASE = vi.hoisted(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('path').join(require('os').tmpdir(), `c195-video-${process.pid}`);
  process.env.VIDEO_CF_PATH = p;
  process.env.VIDEO_CF_ENGINE_KEY_ID = 'k';
  process.env.VIDEO_CF_ENGINE_KEY_SECRET = 's';
  process.env.VIDEO_CF_ENGINE_FILE_HOSTS = 'files.example.test';
  process.env.VIDEO_CF_ENGINE_MODEL = 'fake/finalize-env';
  return p as string;
});

vi.mock('../brand-voice-prompt', () => ({ composeVoicePrompt: async (i: any) => ({ system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }) }));
const db = vi.hoisted(() => ({ route: (() => undefined) as (sql: string, params: any[]) => any, log: [] as Array<{ sql: string; params: any[] }> }));
vi.mock('../../config/database', () => {
  const q = async (sql: string, params: any[] = []) => { db.log.push({ sql, params }); return db.route(sql, params) ?? { rows: [] }; };
  return { query: q, pool: { connect: async () => ({ query: q, release: () => undefined }) } };
});
const credit = vi.hoisted(() => ({ check: [] as any[] }));
vi.mock('../ai-credit', () => ({
  checkCredit: async (...a: any[]) => { credit.check.push(a); },
  settleCreditInTx: async () => 'deducted',
  InsufficientCreditError: class extends Error {},
}));
const tools = vi.hoisted(() => ({} as Record<string, any>));
vi.mock('../video-cf-tools', async (orig) => {
  const real: any = await orig();
  for (const k of ['upload', 'submit', 'probe', 'scenes', 'silences', 'audio', 'stt', 'transcribe', 'frames', 'judge']) tools[k] = vi.fn();
  tools.assetOk = vi.fn(real.cfAssetOk);
  return {
    ...real, cfAssetOk: tools.assetOk, engineUpload: tools.upload, engineSubmit: tools.submit, probeCf: tools.probe, cfSceneTimes: tools.scenes, cfSilences: tools.silences,
    cfAudio: tools.audio, cfSttModels: tools.stt, transcribeCf: tools.transcribe, cfFrames: tools.frames, judgeFramesAI: tools.judge,
  };
});
vi.mock('../video-cf', async (orig) => {
  const real: any = await orig();
  return { ...real, writeCfPrompt: vi.fn(real.writeCfPrompt) };
});

import {
  CF_MODELS, CF_DEFAULT_MODEL, CF_DEFAULT_MODEL_ID, CF_MODEL_BANDS, CF_ASSET_DIR, cfAssetOk, cfModelOf, findCfModel, cfPronouns, cfModelCards, cfModelImageOf, type CfModel,
} from '../video-cf-models';
import { CF_RECIPES, recipeOf, cfRecipeOutfit, cfRecipePins, type CfRecipe } from '../video-cf-recipes';
import {
  readCfBrief, readCfPlan, cfFlagsOf, judgeCfDraft, planCf, writeCfPrompt, buildCfPrompt, cfLineCheck, cfFormOf, cfPlanSystem, cfPlanRecipeSystem, cfPromptSystem,
  CF_PLAN_SYSTEM, CF_PLAN_RECIPE_SYSTEM, CF_PROMPT_SYSTEM, CF_VOICE, CF_SHEET_SENTENCE, CF_TONE, cfVoice, type CfBrief, type CfPlan, type CfPromptParts,
} from '../video-cf';
import { stepVideoJob, runCfGates, admitVideoJob, VIDEO_MSG, type VideoJobRow } from '../video-cf-jobs';

const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const read = (p: string) => fs.readFileSync(p, 'utf8');
const NAME: Record<string, string> = { 'beauty-kyeolon': '결온 세럼', 'clinic-thermage': '써마지', 'fashion-soyo': '울 니트', 'food-ohudam': '메이플 크림', 'commerce-haru': '호텔 수건 세트' };
const briefOf = (r: CfRecipe, over: Partial<CfBrief> = {}): CfBrief => ({
  brand: r.labels.brand, industry: r.industry, product: { name: NAME[r.id], use: '' }, event: { what: '', benefit: '', period: '' },
  message: '오늘 소개하는 새 상품', tone: '', place: '', recipeId: r.id, ...over,
});
const planFromFrame = (r: CfRecipe, m: CfModel = CF_DEFAULT_MODEL): unknown => ({
  concept: r.frame.concept, outfit: cfRecipeOutfit(r, m), place: r.frame.place, notNumbers: [], ...(m.id === CF_DEFAULT_MODEL_ID ? {} : { model: m.id }),
  script: [1, 2, 3].map((k) => ({ line: '가나다', cut: r.frame.cuts.findIndex((c) => c.speaks === k) + 1 })),
  cuts: r.frame.cuts.map((c) => ({ ...c, action: '웃는다', left: '내린다', right: '든다' })),
});
const partsOf = (plan: CfPlan, m: CfModel): CfPromptParts => {
  const p = cfPronouns(m);
  return {
    productLook: 'a palm-sized plain glass bottle with a gold cap and no label', productNoun: 'glass bottle', surface: 'the white basin counter',
    outfit: 'a soft cream knit sweater with a closed neckline', narrative: `in ${p.pos} bright bathroom ${p.sub} shows one serum and closes on a warm smile`,
    cuts: plan.cuts.map((c) => ({ t0: c.t0, t1: c.t1, action: `${p.Sub} smiles at the lens and ${p.pos} right hand stays off-frame on the camera grip.` })),
    style: '', static: '',
  };
};
const KYEOLON = recipeOf('beauty-kyeolon')!;
const THERMAGE = recipeOf('clinic-thermage')!;
const CLINIC = recipeOf('clinic-thermage')!;
const MINOR = CF_MODELS.find((m) => m.minor)!;
const ADULT_MAN = findCfModel('doyun')!;

afterAll(() => { fs.rmSync(BASE, { recursive: true, force: true }); });

describe('① 모델 표 · 자산', () => {
  it('17명 · id 겹침 0 · 기본 = 첫째 Ms.한줄 · 띠 = 표의 띠', () => {
    expect(CF_MODELS).toHaveLength(17);
    expect(new Set(CF_MODELS.map((m) => m.id)).size).toBe(17);
    expect(CF_MODELS[0].id).toBe(CF_DEFAULT_MODEL_ID);
    for (const m of CF_MODELS) expect(Object.keys(CF_MODEL_BANDS)).toContain(m.band);
  });
  for (const m of CF_MODELS) {
    it(`${m.id} = 시트 · 보기 · 카드 파일 해시 = 상수 · mime = 파일 꼴 · 엔진 글 큰따옴표 0 · 영어 글 숫자 0`, () => {
      for (const a of [m.sheet, m.view, m.card]) {
        const buf = fs.readFileSync(path.join(CF_ASSET_DIR, a.file));
        expect(sha(buf)).toBe(a.sha256);
        expect(cfAssetOk(a)).toBe(true);
        expect(a.mime).toBe(buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? 'image/png' : 'image/jpeg');
      }
      // 큰따옴표 = 대사 대조(cfLineCheck)가 수를 셈 · 영어 절 숫자 0(한국어 목소리 · 진행자 줄의 「20대」는 지금 기본 글에도 있음)
      for (const s of [m.planPerson, m.promptPerson, m.sheetSentence, m.voice, m.tone]) expect(s).not.toMatch(/["“”]/);
      for (const s of [m.promptPerson, m.sheetSentence, m.tone]) expect(s).not.toMatch(/[0-9]/);
    });
  }
  it('cfModelOf = 없음 · 모르는 값 = 기본 · findCfModel = 문자열 id 만', () => {
    expect(cfModelOf(undefined)).toBe(CF_DEFAULT_MODEL);
    expect(cfModelOf('nobody')).toBe(CF_DEFAULT_MODEL);
    expect(findCfModel(['sera'])).toBeNull();
    expect(findCfModel('sera')?.name).toBe('세라');
    // ★ C196 숨겨도 이미 접수한 일(저장 의뢰 · 완성 걸음)은 세라 그대로 읽음
    expect(cfModelOf('sera').id).toBe('sera');
  });
});

describe('② 기본 모델 = 지금 글', () => {
  it('상수 = 기본 모델로 짠 함수 결과', () => {
    expect(cfPlanSystem()).toBe(CF_PLAN_SYSTEM);
    expect(cfPlanRecipeSystem(CF_DEFAULT_MODEL)).toBe(CF_PLAN_RECIPE_SYSTEM);
    expect(cfPromptSystem(false, CF_DEFAULT_MODEL)).toBe(CF_PROMPT_SYSTEM);
    expect(cfVoice(undefined, CF_DEFAULT_MODEL)).toBe(CF_VOICE);
    expect(CF_SHEET_SENTENCE).toBe(CF_DEFAULT_MODEL.sheetSentence);
    expect(CF_TONE).toBe(CF_DEFAULT_MODEL.tone);
    expect(CF_PLAN_SYSTEM).toContain('진행자는 늘 Ms.한줄 한 사람이다.');
  });
  it('buildCfPrompt = 모델 없음 · 기본 모델 같은 글자 · 레시피 다섯 × 기본 = 옷 · pins 지금 그대로', () => {
    const plan = readCfPlan(planFromFrame(KYEOLON));
    if (!plan.ok) throw new Error('plan');
    const parts = partsOf(plan.value, CF_DEFAULT_MODEL);
    expect(buildCfPrompt(parts, plan.value, { hasProduct: true, industry: 'beauty' })).toBe(buildCfPrompt(parts, plan.value, { hasProduct: true, industry: 'beauty', model: CF_DEFAULT_MODEL }));
    for (const r of CF_RECIPES) {
      expect(cfRecipeOutfit(r)).toBe(r.frame.outfit);
      expect(cfRecipePins(r)).toEqual({ ...r.pins, static: r.pins.static.replace(/\{obj\}/g, 'her') });
    }
    expect(cfRecipePins(CLINIC).static).toContain('far behind her.');   // ★ 1230 C224 = 대명사 자리가 새 예시 문장으로 옮겨감
  });
});

describe('③ ④ 모델마다 엔진 글', () => {
  const plan = readCfPlan(planFromFrame(KYEOLON));
  for (const m of CF_MODELS) {
    it(`${m.id} = 참조 · 말투 · 목소리 = 그 모델 · 다른 모델 참조 0 · 대명사 · 대사 대조 통과`, () => {
      if (!plan.ok) throw new Error('plan');
      for (const product of [true, false]) {
        const out = buildCfPrompt(partsOf(plan.value, m), plan.value, { hasProduct: product, industry: 'beauty', model: m });
        expect(out).toContain(m.sheetSentence);
        expect(out).toContain(m.tone);
        expect(out).toContain(cfVoice(undefined, m));
        for (const o of CF_MODELS) if (o.id !== m.id && o.sheetSentence !== m.sheetSentence) expect(out).not.toContain(o.sheetSentence);
        if (m.noun === 'man' || m.noun === 'boy') expect(out).not.toMatch(/\b(she|her|hers|herself)\b/i);
        else expect(out).not.toMatch(/\b(he|his|him|himself)\b/i);
        expect(() => cfLineCheck(out, plan.value)).not.toThrow();
      }
      expect(cfPlanSystem(m)).toContain(`진행자는 늘 ${m.planPerson} 한 사람이다.`);
      expect(cfPlanRecipeSystem(m)).toContain(`진행자는 늘 ${m.planPerson} 한 사람이다.`);
      expect(cfPromptSystem(true, m).split('\n')[0]).toContain(`The presenter is ${m.promptPerson}`);
    });
  }
  it('남자 모델 목소리 끝 문장 = 「그의 목소리」 · 아이 = 「그 아이의 목소리」', () => {
    expect(cfVoice('공간음', ADULT_MAN)).toContain('소리는 그의 목소리와 공간음뿐이고');
    expect(cfVoice('공간음', findCfModel('siwoo')!)).toContain('소리는 그 아이의 목소리와 공간음뿐이고');
  });
});

describe('⑤ ⑯ 의뢰 칸 · 미성년 × 피부과 장면', () => {
  const ok = (raw: unknown) => { const r = readCfBrief(raw); if (!r.ok) throw new Error(`${r.field} ${r.message}`); return r.value; };
  it('값 없음 · null · 빈 글 = 칸 없음 · 표 id = 그대로 · 모르는 값 = 거절', () => {
    for (const v of [undefined, null, '']) expect('model' in ok(briefOf(KYEOLON, { model: v as any }))).toBe(false);
    expect(ok(briefOf(KYEOLON, { model: 'jian' })).model).toBe('jian');
    // ★ C196 숨긴 세라 = 새 의뢰 거절(모르는 값과 같은 안내 · 화면 = CF_MODEL_GONE)
    for (const v of ['nobody', 'sera', 3, { id: 'jian' }, ['jian']]) expect(readCfBrief(briefOf(KYEOLON, { model: v as any }))).toEqual({ ok: false, field: 'model', message: '모델을 다시 골라 주세요.' });
  });
  it('미성년 = 피부과 예시 · 피부과 업종 · 어긋난 쌍 모두 거절 · 뷰티 × 뷰티 = 통과 · 성인 · 모델 없음 = 지금 그대로', () => {
    const no = { ok: false, field: 'model', message: '피부과 영상에는 10대 · 어린이 모델을 쓸 수 없어요.' };
    expect(readCfBrief(briefOf(THERMAGE, { industry: 'beauty', model: MINOR.id }))).toEqual(no);
    expect(readCfBrief(briefOf(KYEOLON, { industry: 'clinic', recipeId: undefined, model: MINOR.id }))).toEqual(no);
    expect(readCfBrief(briefOf(KYEOLON, { industry: 'clinic', model: MINOR.id }))).toEqual(no);
    expect(ok(briefOf(KYEOLON, { model: MINOR.id })).model).toBe(MINOR.id);
    expect(ok(briefOf(THERMAGE, { industry: 'beauty', model: ADULT_MAN.id })).recipeId).toBe(THERMAGE.id);
    expect(ok(briefOf(THERMAGE, { industry: 'beauty' })).recipeId).toBe(THERMAGE.id);
  });
  it('업종 = 문자열 키만(배열 · 숫자 · 객체 = 업종 칸 거절 · 모델 칸 유무 무관)', () => {
    for (const ind of [['clinic'], 1, { clinic: 1 }]) {
      for (const model of [undefined, MINOR.id]) expect(readCfBrief(briefOf(KYEOLON, { industry: ind as any, recipeId: undefined, model }))).toEqual({ ok: false, field: 'industry', message: '업종을 골라 주세요.' });
    }
  });
});

describe('⑥ 레시피 × 사람 갈래 옷', () => {
  for (const r of CF_RECIPES) {
    it(`${r.id} = 갈래 넷 빈칸 0 · 남자 · 아이 옷 귀걸이 0 · 입는 상품 = 상품 사진의 옷 머리`, () => {
      for (const noun of ['man', 'girl', 'boy'] as const) {
        const o = cfRecipeOutfit(r, { noun });
        expect(o.trim().length).toBeGreaterThan(0);
        expect(o).not.toContain('귀걸이');
        if (r.frame.outfit.startsWith('상품 사진의 옷')) expect(o.startsWith('상품 사진의 옷')).toBe(true);
      }
      expect(cfRecipeOutfit(r, { noun: 'woman' })).toBe(r.frame.outfit);
    });
  }
  it('clinic-thermage static = 남자 모델 = behind him', () => {
    expect(cfRecipePins(CLINIC, ADULT_MAN).static).toContain('far behind him.');
  });
});

describe('⑰ ⑱ plan 은 짠 모델에 묶임', () => {
  it('readCfPlan = 표 id 만 그대로 · 모델 없는 plan = 칸 없음', () => {
    const p = readCfPlan(planFromFrame(KYEOLON, ADULT_MAN));
    expect(p.ok && p.value.model).toBe('doyun');
    const q = readCfPlan({ ...(planFromFrame(KYEOLON) as object), model: 'nobody' });
    expect(q.ok && 'model' in q.value).toBe(false);
  });
  it('결온 기본 plan(금 귀걸이) + 도윤 의뢰 = PLAN_MODEL 잠금 · judgeCfDraft = CF_PLAN_LOCKED · 같으면 깃발 0', () => {
    const base = readCfPlan(planFromFrame(KYEOLON));
    if (!base.ok) throw new Error('plan');
    const flag = cfFlagsOf(base.value, briefOf(KYEOLON, { model: 'doyun' }), true).find((f) => f.code === 'PLAN_MODEL');
    expect(flag).toEqual({ field: 'plan', code: 'PLAN_MODEL', message: '모델을 바꿨어요. 대본 · 컷을 다시 짜 주세요.', lock: true });
    expect(judgeCfDraft(briefOf(KYEOLON, { model: 'doyun' }), planFromFrame(KYEOLON), true)).toMatchObject({ ok: false, code: 'CF_PLAN_LOCKED' });
    expect(cfFlagsOf(base.value, briefOf(KYEOLON, { model: CF_DEFAULT_MODEL_ID }), true).some((f) => f.code === 'PLAN_MODEL')).toBe(false);
    expect(judgeCfDraft(briefOf(KYEOLON, { model: 'doyun' }), planFromFrame(KYEOLON, ADULT_MAN), true)).toMatchObject({ ok: true });
  });
  it('옛 저장 의뢰(예시 피부과 + 업종 뷰티 · 모델 칸 없음) + 그 plan = 지금처럼 통과 · recipeId 그대로', () => {
    const r = judgeCfDraft(briefOf(THERMAGE, { industry: 'beauty' }), planFromFrame(THERMAGE), true);
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.brief.recipeId).toBe(THERMAGE.id);
  });
  it('planCf = 기본 아닌 모델만 plan.model · 진행자 줄 · 레시피 옷 = 그 모델', async () => {
    const answer = { script: ['결온 세럼이에요.', '오늘 소개하는 새 상품이에요.', '지금 만나 보세요.'], cuts: KYEOLON.frame.cuts.map(() => ({ action: '웃는다', left: '내린다', right: '든다' })) };
    const call = vi.fn().mockResolvedValue(JSON.stringify({ ...answer, model: 'sera' }));
    const man = await planCf(briefOf(KYEOLON, { model: 'doyun' }), { hasProduct: true, companyId: 'c', recipe: KYEOLON }, call as any);
    expect(man.ok && man.plan.model).toBe('doyun');
    expect(man.ok && man.plan.outfit).toBe(cfRecipeOutfit(KYEOLON, ADULT_MAN));
    expect(call.mock.calls[0][0].system).toBe(cfPlanRecipeSystem(ADULT_MAN));
    const def = await planCf(briefOf(KYEOLON), { hasProduct: true, companyId: 'c', recipe: KYEOLON }, call as any);
    expect(def.ok && 'model' in def.plan).toBe(false);
    expect(def.ok && def.plan.outfit).toBe(KYEOLON.frame.outfit);
  });
});

describe('⑨ ⑩ 견적 form · 공개 그림 길', () => {
  it('form.models = 공개 칸만 · 엔진 글 · 파일 이름 0 · modelBands', () => {
    const f = cfFormOf();
    expect(f.modelBands).toEqual(CF_MODEL_BANDS);
    expect(f.models).toEqual(cfModelCards());
    // ★ C196 숨긴 모델(세라) = 카드 0 · 나머지 16
    expect(f.models.map((c) => c.id)).toEqual(CF_MODELS.filter((m) => !m.hidden).map((m) => m.id));
    expect(f.models).toHaveLength(16);
    expect(CF_MODELS.filter((m) => m.hidden).map((m) => m.id)).toEqual(['sera']);
    for (const c of f.models) expect(Object.keys(c).sort()).toEqual(['band', 'fits', 'id', 'isDefault', 'minor', 'name', 'note', 'tag', 'v']);
    const text = JSON.stringify(f.models);
    for (const m of CF_MODELS) for (const s of [m.sheetSentence, m.voice, m.promptPerson, m.sheet.file]) expect(text).not.toContain(s);
  });
  it('그림 길 = 인증 앞 등록 · 표 id · card | view 만', () => {
    const src = read(path.join(ROOT, 'backend', 'src', 'routes', 'video-cf.ts'));
    expect(src.indexOf("videoCfRouter.get('/models/:id/:kind'")).toBeGreaterThan(0);
    expect(src.indexOf("videoCfRouter.get('/models/:id/:kind'")).toBeLessThan(src.indexOf('videoCfRouter.use(authenticate)'));
    expect(cfModelImageOf('jian', 'card')?.file).toBe('models/jian-card.jpg');
    for (const [id, kind] of [['jian', 'sheet'], ['nobody', 'card'], ['../x', 'view'], ['jian', '../../x'], ['sera', 'card'], ['sera', 'view']]) expect(cfModelImageOf(id, kind)).toBeNull();
  });
});

// ── ⑦ ⑧ 시트 = 접수 · 걸음 · 검사(가짜 DB · 가짜 엔진) ──

const CO = 'c1950000-0000-4000-8000-000000000001';
const JOB = 'c1950000-0000-4000-8000-0000000000d1';
const job = (over: Partial<VideoJobRow>): VideoJobRow => ({
  id: JOB, company_id: CO, user_id: null, stage: 'draft', parent_id: null, attempt_key: 'k', state: 'queued', brief: null, plan: null, prompt_sha256: null,
  engine_request_id: null, engine_corr_key: 'corr', submit_check: null, checks: null, file_path: null, file_sha256: null, bytes: null, seconds: null, credits: 0,
  error_code: null, error_text: null, holder: 'h', lease_until: null, created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:00:00Z', ended_at: null, ...over,
});
const plan0 = readCfPlan(planFromFrame(KYEOLON));

describe('⑦ ⑧ 시트', () => {
  beforeEach(() => {
    db.log.length = 0; credit.check.length = 0;
    for (const f of Object.values(tools)) f.mockReset?.();
    tools.assetOk.mockImplementation((a: any) => cfAssetOk(a));
    fs.rmSync(BASE, { recursive: true, force: true });
    db.route = (sql) => (/RETURNING id/.test(sql) || /FOR UPDATE/.test(sql) ? { rows: [{ id: JOB }] } : undefined);
  });
  for (const [label, model] of [['도윤', 'doyun'], ['모델 없음', undefined]] as const) {
    it(`시안 걸음(${label}) = 그 모델 시트 바이트 · mime 으로 올림 · 프롬프트 쓰기에 그 모델`, async () => {
      if (!plan0.ok) throw new Error('plan');
      const m = cfModelOf(model);
      vi.mocked(writeCfPrompt).mockResolvedValueOnce({ ok: true, prompt: 'P', sha256: 's' });
      tools.upload.mockResolvedValue('https://files.example.test/sheet');
      tools.submit.mockResolvedValue({ kind: 'accepted', requestId: 'r1' });
      await stepVideoJob(job({ brief: briefOf(KYEOLON, model ? { model } : {}), plan: plan0.value }), 'h');
      expect(vi.mocked(writeCfPrompt).mock.calls.at(-1)![0].model).toBe(m);
      expect(tools.upload.mock.calls[0][1].equals(fs.readFileSync(path.join(CF_ASSET_DIR, m.sheet.file)))).toBe(true);
      expect(tools.upload.mock.calls[0][2]).toBe(m.sheet.mime);
    });
    it(`검사(${label}) = 화면 대조 첫 그림 = 그 모델 시트`, async () => {
      if (!plan0.ok) throw new Error('plan');
      tools.probe.mockResolvedValue({ durationSec: 15, width: 1080, height: 1920, videoStreams: 1, audioStreams: 1, decodedOk: true });
      tools.scenes.mockResolvedValue([]); tools.silences.mockResolvedValue([]); tools.audio.mockResolvedValue(undefined);
      tools.stt.mockReturnValue(['a', 'b']); tools.transcribe.mockResolvedValue([[], []]); tools.frames.mockResolvedValue([Buffer.from('f')]);
      tools.judge.mockResolvedValue('{}');
      await runCfGates(job({}), 'f', BASE, plan0.value, briefOf(KYEOLON, model ? { model } : {}));
      expect(tools.judge.mock.calls[0][2].sheet).toBe(cfModelOf(model).sheet);
    });
  }
  it('시안 접수 = 모델 시트 해시가 틀리면 VIDEO_NOT_READY · 잔액 문 · INSERT 0 · 맞으면 접수', async () => {
    if (!plan0.ok) throw new Error('plan');
    const sera = findCfModel('sera')!;
    tools.assetOk.mockImplementation((a: any) => (a === sera.sheet ? false : cfAssetOk(a)));
    await expect(admitVideoJob({ companyId: CO, userId: null, stage: 'draft', attemptKey: 'a1', brief: briefOf(KYEOLON, { model: 'sera' }), plan: plan0.value }))
      .rejects.toMatchObject({ status: 403, code: 'VIDEO_NOT_READY', message: VIDEO_MSG.NOT_READY });
    expect(credit.check).toEqual([]);
    expect(db.log.some((l) => /INSERT INTO ai_video_jobs/.test(l.sql))).toBe(false);
    const ok = await admitVideoJob({ companyId: CO, userId: null, stage: 'draft', attemptKey: 'a2', brief: briefOf(KYEOLON, { model: 'doyun' }), plan: plan0.value });
    expect(ok.existing).toBe(false);
    expect(credit.check).toHaveLength(1);
  });
});

describe('⑪ 화면 소스 = AI 모델 · 엔진 이름 0', () => {
  const MODEL = /seedance|시드댄스|씨댄스|해피완|happy ?wan|higgsfield|힉스필드|claude|anthropic|opus|sonnet|haiku|gpt|openai|gemini|whisper/i;
  for (const f of ['pages/VideoStudioPage.tsx', 'pages/ShortsCfPage.tsx', 'components/make/hub/CfModelGrid.tsx', 'lib/video-cf.ts']) {
    it(f, () => {
      const src = read(path.join(ROOT, 'frontend', 'src', f));
      expect(src).not.toMatch(MODEL);
      if (f !== 'lib/video-cf.ts') expect(src).toMatch(/CfModelGrid/);
    });
  }
});

describe('⑳ 다시 만들기 = 목록에 없는 모델을 기본으로 바꿔 끼우지 않음(Codex 구현 1R #1)', () => {
  it('cfModelCardOf 원문 실행 = id 없음 · 빈 값 = 기본 카드 · 표 id = 그 카드 · 목록에 없는 id = null', async () => {
    const ts = await import('typescript');
    const src = read(path.join(ROOT, 'frontend', 'src', 'lib', 'video-cf.ts'));
    const body = /export const cfModelCardOf = ([\s\S]*?);\n/.exec(src)?.[1];
    expect(body).toBeTruthy();
    const js = ts.transpileModule(`const f = ${body};`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const f = new Function(`${js}\nreturn f;`)() as (ms: Array<{ id: string; isDefault: boolean }> | undefined, id: string | undefined) => { id: string } | null;
    const ms = [{ id: 'ms-hanjul', isDefault: true }, { id: 'sera', isDefault: false }];
    expect(f(ms, undefined)?.id).toBe('ms-hanjul');
    expect(f(ms, '')?.id).toBe('ms-hanjul');
    expect(f(ms, 'sera')?.id).toBe('sera');
    expect(f(ms, 'doyun')).toBeNull();
    expect(f(undefined, 'sera')).toBeNull();
  });
});
