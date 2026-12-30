// replaces: none
/**
 * ★ 1208 C182 영상 스튜디오(설계서 docs/2026-12-08-c182-video-studio-design.md §8 1 ~ 8)
 *   레시피 CT · 레시피 입력 계약(planCf · writeCfPrompt) · 입은 상품 · 엔진 꼴(finalize · once) · 검열 · 단가 · 화면.
 *   쓸기 SQL(살아 있는 once 자식 동안 미룸) = 실 PG 판 c182-video-sweep-1208.pg.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const BASE = vi.hoisted(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('path').join(require('os').tmpdir(), `c182-video-${process.pid}`);
  process.env.VIDEO_CF_PATH = p;
  process.env.VIDEO_CF_ENGINE_KEY_ID = 'k';
  process.env.VIDEO_CF_ENGINE_KEY_SECRET = 's';
  process.env.VIDEO_CF_ENGINE_FILE_HOSTS = 'files.example.test';
  process.env.VIDEO_CF_ENGINE_MODEL = 'fake/finalize-env';
  return p as string;
});

// 목소리 CT = 목소리 없는 회사 꼴(basePrompt 그대로)
const voice = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock('../brand-voice-prompt', () => ({ composeVoicePrompt: async (i: any) => { voice.calls.push(i); return { system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }; } }));

// DB = 글로 고르는 가짜(일 한 줄 · 잠금 줄 · 갱신 줄) · 부른 SQL 은 db.log
const db = vi.hoisted(() => ({ route: (() => undefined) as (sql: string, params: any[]) => any, log: [] as Array<{ sql: string; params: any[] }> }));
vi.mock('../../config/database', () => {
  const q = async (sql: string, params: any[] = []) => { db.log.push({ sql, params }); return db.route(sql, params) ?? { rows: [] }; };
  return { query: q, pool: { connect: async () => ({ query: q, release: () => undefined }) } };
});
const credit = vi.hoisted(() => ({ check: [] as any[], settle: [] as any[] }));
vi.mock('../ai-credit', () => ({
  checkCredit: async (...a: any[]) => { credit.check.push(a); },
  settleCreditInTx: async (_c: any, o: any) => { credit.settle.push(o); return 'deducted'; },
  InsufficientCreditError: class extends Error {},
}));
vi.mock('../sns-video-probe', () => ({
  probeSnsVideoFile: async () => ({ container: 'mp4', fastStart: true, videoCodec: 'avc1', audioCodec: 'mp4a', width: 1080, height: 1920, durationSec: 15 }),
}));
// 바깥 도구 = 엔진 · ffmpeg 만 가짜(꼴 표 · 인자 · 경로는 진짜)
const tools = vi.hoisted(() => ({ probe: null as any, normalize: null as any, submit: null as any, status: null as any, download: null as any, upload: null as any }));
vi.mock('../video-cf-tools', async (orig) => {
  const real: any = await orig();
  tools.probe = vi.fn(); tools.normalize = vi.fn(); tools.submit = vi.fn(); tools.status = vi.fn(); tools.download = vi.fn(); tools.upload = vi.fn();
  return { ...real, probeCf: tools.probe, normalizeCfMp4: tools.normalize, engineSubmit: tools.submit, engineStatus: tools.status, engineDownload: tools.download, engineUpload: tools.upload };
});
// 프롬프트 쓰기 = 기본은 진짜(③ 시험) · 일꾼 시험에서만 한 번 대신 답
vi.mock('../video-cf', async (orig) => {
  const real: any = await orig();
  return { ...real, writeCfPrompt: vi.fn(real.writeCfPrompt) };
});

import { CF_RECIPES, recipeOf, type CfRecipe } from '../video-cf-recipes';
import {
  readCfPlan, checkCfScript, checkCfCuts, cfFlagsOf, cfProductMode, judgeCfDraft, planCf, writeCfPrompt, buildCfPrompt, checkCfPromptParts, cfLineCheck, cfWornRule,
  CF_PLAN_SYSTEM, CF_PLAN_RECIPE_SYSTEM, CF_PROMPT_SYSTEM, CF_VOICE, CF_LAST_CUT_MIN, cfVoice, type CfBrief, type CfPlan, type CfPromptParts,
} from '../video-cf';
import { EFFICACY_PROMPT_RULES } from '../copy-benefit-detector';
import { CF_ENGINE_PROFILES, cfEngineProfile, cfDraftBody, cfSubmitPath, cfNormalizeArgs } from '../video-cf-tools';
import {
  stepVideoJob, runCfGates, admitVideoJob, draftEngineOf, draftDeadlineOf, videoJobView, cfFinalNote, VIDEO_MSG, CF_DRAFT_DAYS, type VideoJobRow,
} from '../video-cf-jobs';
import { getCreditCost } from '../ai-credit-calc';

const sha = (s: string | Buffer) => crypto.createHash('sha256').update(s).digest('hex');
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const FRONT = path.join(ROOT, 'frontend', 'src');
const read = (p: string) => fs.readFileSync(p, 'utf8');

afterAll(() => { fs.rmSync(BASE, { recursive: true, force: true }); delete CF_ENGINE_PROFILES['fake/once']; });

/** 레시피마다 사람 칸(한글 · 행사 없음) · 정상 AI 답(세 줄 · 컷마다 동작 · 두 손 하나씩) */
const HANGUL_NAME: Record<string, string> = { 'beauty-kyeolon': '결온 세럼', 'clinic-thermage': '써마지', 'fashion-soyo': '울 니트', 'food-ohudam': '메이플 크림', 'commerce-haru': '호텔 수건 세트' };
const briefOf = (r: CfRecipe): CfBrief => ({
  brand: r.labels.brand, industry: r.industry, product: { name: HANGUL_NAME[r.id], use: '' }, event: { what: '', benefit: '', period: '' },
  message: '오늘 소개하는 새 상품', tone: '', place: '', recipeId: r.id,
});
const aiAnswerOf = (r: CfRecipe, over: Partial<{ left: string }> = {}) => ({
  script: [`${r.labels.brand}, ${HANGUL_NAME[r.id]}이에요.`, '오늘 소개하는 새 상품이에요.', '지금 만나 보세요.'],
  cuts: r.frame.cuts.map(() => ({ action: '렌즈를 보며 밝게 웃는다', left: over.left ?? '옆으로 내린다', right: '카메라를 든다' })),
});
const planFromFrame = (r: CfRecipe): unknown => ({
  concept: r.frame.concept, outfit: r.frame.outfit, place: r.frame.place, notNumbers: [],
  script: [1, 2, 3].map((k) => ({ line: '가나다', cut: r.frame.cuts.findIndex((c) => c.speaks === k) + 1 })),
  cuts: r.frame.cuts.map((c) => ({ ...c, action: '웃는다', left: '내린다', right: '든다' })),
});

describe('① 레시피 다섯 = 틀 · pins · 예시 파일', () => {
  it('다섯 개 · id 하나씩 · recipeOf', () => {
    expect(CF_RECIPES.map((r) => r.id).sort()).toEqual(['beauty-kyeolon', 'clinic-thermage', 'commerce-haru', 'fashion-soyo', 'food-ohudam']);
    expect(recipeOf('fashion-soyo')?.industry).toBe('fashion');
    expect(recipeOf('bikini-yunseul')).toBeNull();
    expect(recipeOf(undefined)).toBeNull();
  });
  for (const r of CF_RECIPES) {
    it(`${r.id} = readCfPlan 통과 · 0 ~ 15초 이어짐 · 마지막 컷 말 없음 ${CF_LAST_CUT_MIN}초 이상 · 말하는 줄 1 ~ 3 하나씩`, () => {
      expect(readCfPlan(planFromFrame(r)).ok).toBe(true);
      let at = 0;
      for (const c of r.frame.cuts) { expect(c.t0).toBeCloseTo(at, 3); expect(c.t1).toBeGreaterThan(c.t0); at = c.t1; }
      expect(at).toBeCloseTo(15, 3);
      const last = r.frame.cuts[r.frame.cuts.length - 1];
      expect(last.speaks).toBeNull();
      expect(last.t1 - last.t0).toBeGreaterThanOrEqual(CF_LAST_CUT_MIN - 0.001);
      expect(r.frame.cuts.map((c) => c.speaks).filter((s) => s !== null).sort()).toEqual([1, 2, 3]);
      expect(r.frame.cuts.length >= 4 && r.frame.cuts.length <= 5).toBe(true);
    });
    it(`${r.id} = pins 영어 · 한글 0 · 숫자 0 · 예시 파일 sha256 = public/hub/video`, () => {
      for (const s of [r.pins.style, r.pins.static]) {
        expect(s).not.toMatch(/[ㄱ-ㆎ가-힣]/);
        expect(s).not.toMatch(/\d/);
        expect(s).not.toMatch(/["“”]/);
      }
      const file = path.join(ROOT, 'frontend', 'public', 'hub', 'video', r.sample.file);
      expect(sha(fs.readFileSync(file)), r.sample.file).toBe(r.sample.sha256);
    });
  }
  it('입는 상품 = 의류 하나 · 모든 컷 worn · 사진 꼭', () => {
    for (const r of CF_RECIPES) {
      const worn = r.frame.cuts.filter((c) => c.product === 'worn').length;
      expect(worn === 0 || worn === r.frame.cuts.length, r.id).toBe(true);
      expect(r.needsPhoto, r.id).toBe(worn > 0);
    }
    expect(CF_RECIPES.filter((r) => r.needsPhoto).map((r) => r.id)).toEqual(['fashion-soyo']);
  });
});

describe('② planCf(recipe) = 입력 계약', () => {
  beforeEach(() => { voice.calls.length = 0; });
  for (const r of CF_RECIPES) {
    it(`${r.id} = 틀이 AI 에게 감 · 결과 틀 · 줄 컷 · 콘셉트 · 옷 · 장소 = 레시피 · 동작 = AI · 잠금 0`, async () => {
      const call = vi.fn().mockResolvedValue(JSON.stringify(aiAnswerOf(r)));
      const out = await planCf(briefOf(r), { hasProduct: true, companyId: 'c', recipe: r }, call as any);
      expect(out.ok, JSON.stringify(out)).toBe(true);
      if (!out.ok) return;
      const sent = call.mock.calls[0][0];
      expect(sent.system).toBe(CF_PLAN_RECIPE_SYSTEM);
      const material = JSON.parse(String(sent.userMessage).replace(/^자료\(JSON\):\n/, ''));
      expect(material.틀.컷).toEqual(r.frame.cuts.map((c) => ({ t0: c.t0, t1: c.t1, shot: c.shot, pov: c.pov, product: c.product, speaks: c.speaks })));
      expect(material.틀.의상).toBe(r.frame.outfit);
      const p = out.plan;
      expect([p.concept, p.outfit, p.place]).toEqual([r.frame.concept, r.frame.outfit, r.frame.place]);
      expect(p.cuts.map((c) => [c.t0, c.t1, c.shot, c.pov, c.product, c.speaks])).toEqual(r.frame.cuts.map((c) => [c.t0, c.t1, c.shot, c.pov, c.product, c.speaks]));
      expect(p.script.map((s) => s.cut)).toEqual([1, 2, 3].map((k) => r.frame.cuts.findIndex((c) => c.speaks === k) + 1));
      expect(p.cuts.every((c) => c.action === '렌즈를 보며 밝게 웃는다' && c.right === '카메라를 든다')).toBe(true);
      expect(checkCfScript(p, briefOf(r)).filter((f) => f.lock), 'checkCfScript').toEqual([]);
      expect(checkCfCuts(p, true).filter((f) => f.lock), 'checkCfCuts').toEqual([]);
      expect(out.flags.filter((f) => f.lock)).toEqual([]);
    });
  }
  it('손 하나에 일 둘 = CUT_TWO_JOBS 잠금', async () => {
    const r = CF_RECIPES[0];
    const out = await planCf(briefOf(r), { hasProduct: true, companyId: 'c', recipe: r }, vi.fn().mockResolvedValue(JSON.stringify(aiAnswerOf(r, { left: '병을 들고 그리고 연다' }))) as any);
    expect(out.ok && out.flags.some((f) => f.code === 'CUT_TWO_JOBS' && f.lock)).toBe(true);
  });
  it('사진 없음 = 틀 · 결과의 제품 자리 전부 none(입는 상품도)', async () => {
    for (const r of CF_RECIPES) {
      const call = vi.fn().mockResolvedValue(JSON.stringify(aiAnswerOf(r)));
      const out = await planCf(briefOf(r), { hasProduct: false, companyId: 'c', recipe: r }, call as any);
      expect(out.ok && out.plan.cuts.every((c) => c.product === 'none'), r.id).toBe(true);
      expect(JSON.parse(String(call.mock.calls[0][0].userMessage).replace(/^자료\(JSON\):\n/, '')).틀.컷.every((c: any) => c.product === 'none')).toBe(true);
    }
  });
  it('AI 컷 수 · 줄 수가 틀과 다르면 CF_PLAN_FAILED(다시 짜기 0)', async () => {
    const r = CF_RECIPES[1];
    const a = aiAnswerOf(r);
    for (const bad of [{ ...a, cuts: a.cuts.slice(1) }, { ...a, script: a.script.slice(0, 2) }]) {
      const call = vi.fn().mockResolvedValue(JSON.stringify(bad));
      expect(await planCf(briefOf(r), { hasProduct: true, companyId: 'c', recipe: r }, call as any)).toMatchObject({ ok: false, code: 'CF_PLAN_FAILED' });
      expect(call).toHaveBeenCalledTimes(1);
    }
  });
  it('레시피 없음 = 시스템 글이 지금 CF_PLAN_SYSTEM 글자 그대로(효능 규칙 뺀 해시 = 1208 착수 전 값)', async () => {
    expect(sha(CF_PLAN_SYSTEM.replace(EFFICACY_PROMPT_RULES, ''))).toBe('e7fcc06fb4d3e0fc83e9038348c1056dbae37a8d91fa40777182e55609575948');
    const call = vi.fn().mockResolvedValue('{}');
    await planCf(briefOf(CF_RECIPES[0]), { hasProduct: true, companyId: 'c' }, call as any);
    expect(call.mock.calls[0][0].system).toBe(CF_PLAN_SYSTEM);
    expect(String(call.mock.calls[0][0].userMessage)).not.toContain('틀');
  });
});

describe('③ writeCfPrompt(recipe) = pins 그대로', () => {
  const r = recipeOf('beauty-kyeolon')!;
  const parts = (plan: CfPlan, product: boolean) => ({
    productLook: product ? 'a palm-sized plain glass bottle with a gold cap and no label' : '', productNoun: product ? 'glass bottle' : '', surface: product ? 'the white basin counter' : '',
    outfit: 'a soft cream knit sweater with a closed neckline', narrative: 'in her bright bathroom she shows one serum and closes on a warm smile',
    cuts: plan.cuts.map((c) => ({ t0: c.t0, t1: c.t1, action: 'She smiles at the lens and her right hand stays off-frame on the camera grip.' })),
    style: '밝게', static: '한글 장소',   // pinned = AI 가 내도 쓰지 않음
  });
  it('style · static · 소리 공간 = 레시피 · 시스템 글에 style · static 질문 0 · 대본 대조 통과', async () => {
    const planOut = await planCf(briefOf(r), { hasProduct: true, companyId: 'c', recipe: r }, vi.fn().mockResolvedValue(JSON.stringify(aiAnswerOf(r))) as any);
    if (!planOut.ok) throw new Error('plan');
    const call = vi.fn().mockResolvedValue(JSON.stringify(parts(planOut.plan, true)));
    const out = await writeCfPrompt({ plan: planOut.plan, industry: r.industry, productImage: { media_type: 'image/png', data: 'AAAA' }, companyId: 'c', recipe: r }, call as any);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.prompt).toContain(`Style & Mood: ${r.pins.style}`);
    expect(out.prompt).toContain(`Static Description: ${r.pins.static}`);
    expect(out.prompt).toContain(cfVoice(r.pins.ambience));
    expect(() => cfLineCheck(out.prompt, planOut.plan)).not.toThrow();
    expect(call.mock.calls[0][0].system).not.toContain('"style": string');
    expect(call.mock.calls[0][0].system).not.toContain('static: the place');
  });
  it('레시피 없음 = 지금 글(시스템 글 · 목소리 해시 = 1208 착수 전 값 · ★ 1228 C212 상품 라벨 줄만 바뀜)', async () => {
    expect(sha(CF_PROMPT_SYSTEM)).toBe('9a397d4f2d9645c76509b1e09d50e5de6faaf7f469201eadf519a6b9fdb187eb');
    expect(sha(CF_VOICE)).toBe('0271fbb1ed05fbf3df8a6f97680070982f40a4a0633fd0c4a1f59b6f8c49a0df');
    const plan = readCfPlan(planFromFrame(r));
    if (!plan.ok) throw new Error('plan');
    const call = vi.fn().mockResolvedValue(JSON.stringify({ ...parts(plan.value, false), style: 'a bright phone-camera look', static: 'a bright airy room with plain walls' }));
    const out = await writeCfPrompt({ plan: plan.value, industry: r.industry, productImage: null, companyId: 'c' }, call as any);
    expect(call.mock.calls[0][0].system).toBe(CF_PROMPT_SYSTEM);
    expect(out.ok && out.prompt.includes('Style & Mood: a bright phone-camera look') && out.prompt.includes(CF_VOICE)).toBe(true);
  });
});

describe('④ 입은 상품(full · worn)', () => {
  const r = recipeOf('fashion-soyo')!;
  const base = readCfPlan(planFromFrame(r));
  if (!base.ok) throw new Error('plan');
  const worn: CfPlan = { ...base.value, cuts: base.value.cuts.map((c, i) => ({ ...c, shot: i === 1 ? 'full' : c.shot })) };
  const mix = (spot: 'left' | 'none'): CfPlan => ({ ...worn, cuts: worn.cuts.map((c, i) => (i === 0 ? { ...c, product: spot } : c)) });
  const held: CfPlan = { ...worn, cuts: worn.cuts.map((c, i) => ({ ...c, product: i === 0 ? 'left' : 'counter' })) };
  const none: CfPlan = { ...worn, cuts: worn.cuts.map((c) => ({ ...c, product: 'none' })) };
  const P: CfPromptParts = {
    style: 'a bright phone-camera look', productLook: 'a cream cable-knit wool sweater', productNoun: 'knit sweater', surface: '', outfit: 'cream straight trousers with small gold earrings',
    narrative: 'in her bright dressing room she shows the knit she wears', cuts: worn.cuts.map((c) => ({ t0: c.t0, t1: c.t1, action: 'She smiles at the lens.' })), static: 'a bright airy dressing room',
  };
  it('full · worn = readCfPlan 통과 · 제품 모양 네 값', () => {
    expect(readCfPlan(worn).ok).toBe(true);
    expect([cfProductMode(worn), cfProductMode(mix('left')), cfProductMode(held), cfProductMode(none)]).toEqual(['worn', 'mixed', 'held', 'none']);
  });
  it('worn 만 = 받침 빈 값 통과 · worn 문장 · 손 · 받침 문장 없음', () => {
    expect(checkCfPromptParts(P, worn, true)).toBeNull();
    const prompt = buildCfPrompt(P, worn, { hasProduct: true, industry: 'fashion' });
    expect(prompt).toContain(cfWornRule('knit sweater'));
    expect(prompt).not.toContain('Hands and');
    expect(prompt).toContain('FULL SHOT');
  });
  it('worn + 손 · worn + none 섞임 = CUT_PRODUCT_MIX 잠금 · 접수 거절', () => {
    for (const p of [mix('left'), mix('none')]) {
      expect(checkCfCuts(p, true).some((f) => f.code === 'CUT_PRODUCT_MIX' && f.lock)).toBe(true);
      const j = judgeCfDraft({ ...briefOf(r), recipeId: undefined }, p, true);
      expect(j.ok).toBe(false);
    }
    expect(checkCfCuts(worn, true).some((f) => f.code === 'CUT_PRODUCT_MIX')).toBe(false);
  });
  it('손 · 받침 plan · 사진 있고 전부 none = 지금과 같은 판정 · 같은 글(손 문장 · 받침 필수)', () => {
    for (const p of [held, none]) {
      expect(checkCfPromptParts(P, p, true)).toBe('product: 비었거나 꼴 밖');
      const withSurface = { ...P, surface: 'the white shelf' };
      expect(checkCfPromptParts(withSurface, p, true)).toBeNull();
      const prompt = buildCfPrompt(withSurface, p, { hasProduct: true, industry: 'fashion' });
      expect(prompt).toContain('Hands and knit sweater: she has exactly two hands');
      expect(prompt).not.toContain('from the product photo in every cut');
    }
  });
  it('입는 상품 예시 + 사진 없음 = 유료 접수 거절(Codex 코드 1R #3) · 같은 plan 을 레시피 없이 = 지금 판정 그대로', () => {
    expect(judgeCfDraft(briefOf(r), none, false)).toMatchObject({ ok: false, code: 'CF_PLAN_INVALID', message: expect.stringContaining('상품 사진') });
    expect(judgeCfDraft({ ...briefOf(r), recipeId: undefined }, none, false)).toMatchObject({ ok: true });
    expect(judgeCfDraft(briefOf(r), worn, true)).toMatchObject({ ok: true });
  });
  it('flag 전체 = 대본 · 컷 두 판정 합(cfFlagsOf)', () => {
    expect(cfFlagsOf(mix('none'), briefOf(r), true).map((f) => f.code)).toContain('CUT_PRODUCT_MIX');
  });
});

// ── ⑤ 엔진 꼴 · ⑥ 검열 = 일꾼 한 걸음(가짜 DB · 가짜 엔진 · 진짜 꼴 표 · 경로 · 정규화 인자) ──

const CO = 'c1820000-0000-4000-8000-000000000001';
const PARENT = 'c1820000-0000-4000-8000-0000000000d1';
const CHILD = 'c1820000-0000-4000-8000-0000000000f1';
const C4 = { gate: 'C-4' as const, ok: true, notes: [], at: [3.4, 8.4, 12.6] };
const PARENT_CHECKS = { gates: [C4], lastCutSec: 2.4, ear: [] };
const plan0 = readCfPlan(planFromFrame(recipeOf('beauty-kyeolon')!));
const job = (over: Partial<VideoJobRow>): VideoJobRow => ({
  id: CHILD, company_id: CO, user_id: null, stage: 'final', parent_id: PARENT, attempt_key: 'k', state: 'queued', brief: null, plan: null, prompt_sha256: null,
  engine_request_id: null, engine_corr_key: 'corr', submit_check: null, checks: null, file_path: null, file_sha256: null, bytes: null, seconds: null, credits: 0,
  error_code: null, error_text: null, holder: 'h', lease_until: null, created_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z', ended_at: null, ...over,
});
const updates = () => db.log.filter((l) => /^UPDATE ai_video_jobs SET/.test(l.sql.trim()) && /RETURNING id/.test(l.sql));
const failedWith = (code: string) => updates().find((u) => u.params.includes('failed') && u.params.includes(code));
let parentRow: any = null;

describe('⑤ 엔진 꼴 · ⑥ 검열', () => {
  beforeEach(() => {
    db.log.length = 0; credit.check.length = 0; credit.settle.length = 0; parentRow = null;
    for (const f of Object.values(tools)) f.mockReset();
    CF_ENGINE_PROFILES['fake/once'] = { mode: 'once', draftBody: (prompt, imageUrls) => ({ prompt, images: imageUrls, resolution: '1080p' }) };
    process.env.VIDEO_CF_ENGINE_MODEL = 'fake/finalize-env';
    fs.rmSync(BASE, { recursive: true, force: true });
    db.route = (sql) => {
      if (/SELECT engine_request_id, submit_check, checks FROM ai_video_jobs/.test(sql)) return { rows: parentRow ? [parentRow] : [] };
      if (/^SELECT (brief|plan) FROM ai_video_jobs/.test(sql) && plan0.ok) return { rows: [{ brief: briefOf(CF_RECIPES[0]), plan: plan0.value }] };   // ★ C214 완성도 부모 의뢰 · 대본을 읽음(소리 · 글자 얹기)
      if (/RETURNING id/.test(sql) || /FOR UPDATE/.test(sql)) return { rows: [{ id: CHILD }] };
      return undefined;
    };
    tools.normalize.mockImplementation(async (i: any) => { fs.mkdirSync(path.dirname(i.outAbs), { recursive: true }); fs.writeFileSync(i.outAbs, 'mp4'); return { bytes: 3 }; });
    tools.probe.mockResolvedValue({ durationSec: 15, width: 1080, height: 1920, videoStreams: 1, audioStreams: 1, decodedOk: true });
  });

  it('표에 없는 모델 = finalize · 지금 본문 · 지금 경로', () => {
    expect(cfEngineProfile('fake/finalize-env').mode).toBe('finalize');
    expect(cfEngineProfile('fake/finalize-env').draftBody).toBe(cfDraftBody);
    expect(cfDraftBody('P', ['u'])).toEqual({ prompt: 'P', image_urls: ['u'], aspect_ratio: '9:16', duration: 15, generate_audio: true, draft: true });
    expect([cfSubmitPath('a/b', 'draft'), cfSubmitPath('a/b', 'final')]).toEqual(['/a/b', '/a/b/finalize-draft']);
  });
  it('★ 1220 해피완 줄 = once · 본문 칸 = 공식 문서 칸만(draft 0) · 1080p · 15초 · 9:16 · 참조 그림 순서 그대로', () => {
    const hw = cfEngineProfile('alibaba/happy-wan/reference-to-video');
    expect(hw.mode).toBe('once');
    const body = hw.draftBody('P', ['s1', 'p1']);
    // 문서 JSON schema properties(additionalProperties false) — 이 밖의 칸 = 엔진 거절
    const DOC_KEYS = ['mode', 'prompt', 'duration', 'audio_urls', 'image_urls', 'resolution', 'video_urls', 'aspect_ratio', 'generate_audio'];
    expect(Object.keys(body).filter((k) => !DOC_KEYS.includes(k))).toEqual([]);
    expect(body).toEqual({ prompt: 'P', image_urls: ['s1', 'p1'], aspect_ratio: '9:16', duration: 15, resolution: '1080p', generate_audio: true });
    expect(cfSubmitPath('alibaba/happy-wan/reference-to-video', 'draft')).toBe('/alibaba/happy-wan/reference-to-video');
  });
  it('once 시안 정규화 = 480×854 · 완성 = 1080×1920 · finalize 시안 = 엔진 크기 그대로', () => {
    const args = (o: any) => cfNormalizeArgs({ inAbs: 'i', outAbs: 'o', markAbs: 'm', width: 1080, height: 1920, markFrom: 12.6, ...o }).join(' ');
    expect(args({ stage: 'draft', once: true })).toContain('scale=480:854');
    expect(args({ stage: 'final', once: true })).toContain('scale=1080:1920');
    expect(args({ stage: 'draft', width: 720, height: 1280 })).toContain('scale=720:1280');
  });
  it('once 시안 원본 1079 폭 = C-2 탈락(늘려 저장 0) · finalize 시안은 같은 원본 통과', async () => {
    if (!plan0.ok) throw new Error('plan');
    tools.probe.mockResolvedValue({ durationSec: 15, width: 1079, height: 1918, videoStreams: 1, audioStreams: 1, decodedOk: true });
    const once = await runCfGates(job({ stage: 'draft' }), 'f', BASE, plan0.value, briefOf(CF_RECIPES[0]), { once: true });
    expect(once.pass).toBe(false);
    expect(once.checks.gates.find((g) => g.gate === 'C-2')).toMatchObject({ ok: false, notes: ['해상도 1079×1918'] });
  });
  it('once 시안 제출 = 엔진 갈래 { 모델 · once } 를 남기고 꼴 표의 본문으로', async () => {
    if (!plan0.ok) throw new Error('plan');
    process.env.VIDEO_CF_ENGINE_MODEL = 'fake/once';
    vi.mocked(writeCfPrompt).mockResolvedValueOnce({ ok: true, prompt: 'P', sha256: 's' });
    tools.upload.mockResolvedValue('https://files.example.test/sheet.png');
    tools.submit.mockResolvedValue({ kind: 'accepted', requestId: 'r1' });
    await stepVideoJob(job({ id: PARENT, stage: 'draft', parent_id: null, brief: briefOf(CF_RECIPES[0]), plan: plan0.value }), 'h', new Date('2026-12-08T01:00:00Z'));
    const toSubmitting = updates().find((u) => u.params.includes('submitting'))!;
    const sc = JSON.parse(toSubmitting.params.find((p: any) => typeof p === 'string' && p.includes('"engine"')));
    expect(sc.engine).toEqual({ model: 'fake/once', mode: 'once' });
    expect(sc.body).toEqual({ prompt: 'P', images: ['https://files.example.test/sheet.png'], resolution: '1080p' });
    expect(tools.submit).toHaveBeenCalledWith(expect.anything(), 'fake/once', 'draft', sc.body, 'corr');
  });
  it('once 완성 = 엔진 제출 0 · 부모 원본 읽기 · 자기 폴더 사본 0 · 표시 = 부모 C-4 마지막 · 1080 · 저장 + 차감 한 번 · 부모 갈래가 ENV 보다 우선', async () => {
    const parentDir = path.join(BASE, CO, PARENT);
    fs.mkdirSync(parentDir, { recursive: true });
    fs.writeFileSync(path.join(parentDir, 'engine.mp4'), 'src');
    parentRow = { engine_request_id: 'r1', submit_check: { engine: { model: 'fake/once', mode: 'once' } }, checks: PARENT_CHECKS };
    await stepVideoJob(job({}), 'h', new Date('2026-12-08T01:00:00Z'));
    expect(tools.submit).not.toHaveBeenCalled();
    expect(tools.upload).not.toHaveBeenCalled();
    expect(tools.normalize).toHaveBeenCalledTimes(1);
    expect(tools.normalize.mock.calls[0][0]).toMatchObject({ inAbs: path.join(parentDir, 'engine.mp4'), stage: 'final', once: true, markFrom: 12.6 });
    expect(fs.existsSync(path.join(BASE, CO, CHILD, 'engine.mp4'))).toBe(false);
    const toFinishing = updates().find((u) => u.params.includes('finishing'))!;
    expect(JSON.parse(toFinishing.params.find((p: any) => typeof p === 'string' && p.includes('"engine"'))).engine).toEqual({ model: 'fake/once', mode: 'once' });
    expect(credit.settle).toEqual([expect.objectContaining({ companyId: CO, cost: 150, source: 'video-cf-final', idempotencyKey: `video-cf:${CHILD}` })]);
    const saved = db.log.filter((l) => /SET state = 'saved'/.test(l.sql));
    expect(saved).toHaveLength(1);
    expect(saved[0].params[5]).toBe(150);
  });
  it('once 완성 · 부모 원본 없음 = VIDEO_DRAFT_EXPIRED · 0크레딧 · 정규화 0', async () => {
    parentRow = { engine_request_id: 'r1', submit_check: { engine: { model: 'fake/once', mode: 'once' } }, checks: PARENT_CHECKS };
    await stepVideoJob(job({}), 'h');
    const f = failedWith('VIDEO_DRAFT_EXPIRED');
    expect(f && f.params.includes(VIDEO_MSG.DRAFT_EXPIRED) && f.params.includes(0)).toBe(true);
    expect(tools.normalize).not.toHaveBeenCalled();
    expect(credit.settle).toEqual([]);
  });
  it('finalize 완성 = 제출 경로 모델 = 부모 값(ENV 가 바뀌어도) · 본문 = 부모 request_id', async () => {
    process.env.VIDEO_CF_ENGINE_MODEL = 'fake/once';
    parentRow = { engine_request_id: 'r-old', submit_check: { engine: { model: 'old/model', mode: 'finalize' } }, checks: PARENT_CHECKS };
    tools.submit.mockResolvedValue({ kind: 'accepted', requestId: 'r2' });
    await stepVideoJob(job({}), 'h');
    expect(tools.submit).toHaveBeenCalledWith(expect.anything(), 'old/model', 'final', { request_id: 'r-old' }, 'corr');
  });
  it('갈래 없는 초안 = 지금 ENV 모델 + finalize · 마무리 기한(once = 엔진 만료 안 봄 · 날짜 아닌 만료 글 = 안 던짐)', () => {
    expect(draftEngineOf({ submit_check: {} })).toEqual({ model: 'fake/finalize-env', mode: 'finalize' });
    expect(draftEngineOf(null)).toEqual({ model: 'fake/finalize-env', mode: 'finalize' });
    const ended = '2026-12-08T00:00:00Z';
    const days = Date.parse(ended) + CF_DRAFT_DAYS * 86_400_000;
    const early = '2026-12-09T00:00:00Z';
    expect(draftDeadlineOf({ ended_at: ended, submit_check: { expiresAt: early } })).toBe(Date.parse(early));
    expect(draftDeadlineOf({ ended_at: ended, submit_check: { expiresAt: early, engine: { model: 'fake/once', mode: 'once' } } })).toBe(days);
    expect(draftDeadlineOf({ ended_at: ended, submit_check: { expiresAt: '내일' } })).toBe(days);
    expect(draftDeadlineOf({ ended_at: null })).toBeNull();
    const view = (sc: any) => videoJobView(job({ id: PARENT, stage: 'draft', parent_id: null, state: 'saved', ended_at: ended, submit_check: sc }));
    expect(() => view({ expiresAt: '내일' })).not.toThrow();
    expect(view({ expiresAt: '내일' }).draftExpiresAt).toBe(new Date(days).toISOString());
    expect(view({ expiresAt: early, engine: { model: 'fake/once', mode: 'once' } }).draftExpiresAt).toBe(new Date(days).toISOString());
    expect(view({ engine: { model: 'fake/once', mode: 'once' } }).finalNote).toBe(cfFinalNote({ model: 'fake/once', mode: 'once' }));
    expect(view({}).finalNote).toBe('시안과 같은 대본 · 컷으로 1080p 영상을 만들어요. 몇 분 걸리고, 저장된 영상에만 차감돼요.');
  });
  it('완성 접수 = 파일 0 · 접수 기한 = 일 보기와 같은 함수(once = 엔진 만료가 지나도 7일 안이면 받음 · finalize = 거절)', async () => {
    const ended = new Date(Date.now() - 86_400_000).toISOString();
    const past = new Date(Date.now() - 3_600_000).toISOString();
    const draft = (sc: any) => ({ id: PARENT, stage: 'draft', state: 'saved', ended_at: ended, submit_check: sc });
    let current: any = draft({ expiresAt: past, engine: { model: 'fake/once', mode: 'once' } });
    db.route = (sql) => (/SELECT id, stage, state, ended_at, submit_check, file_sha256, brief FROM ai_video_jobs/.test(sql) ? { rows: [current] } : undefined);
    fs.mkdirSync(path.join(BASE, CO), { recursive: true });
    const before = fs.readdirSync(path.join(BASE, CO));
    const ok = await admitVideoJob({ companyId: CO, userId: null, stage: 'final', attemptKey: 'a1', draftJobId: PARENT, heard: true });
    expect(ok.existing).toBe(false);
    expect(fs.readdirSync(path.join(BASE, CO))).toEqual(before);
    expect(credit.check).toEqual([[CO, 150, 'video-cf-final']]);
    expect(db.log.find((l) => /INSERT INTO ai_video_jobs/.test(l.sql))!.params[4]).toBe(PARENT);
    current = draft({ expiresAt: past });
    await expect(admitVideoJob({ companyId: CO, userId: null, stage: 'final', attemptKey: 'a2', draftJobId: PARENT, heard: true })).rejects.toMatchObject({ code: 'VIDEO_DRAFT_EXPIRED' });
  });
  it('⑥ 엔진 검열(nsfw) = CF_ENGINE_BLOCKED · 자기 글 · 0크레딧 · 그 밖 실패 = CF_ENGINE_FAILED', async () => {
    tools.status.mockResolvedValueOnce({ state: 'failed', reason: 'nsfw' });
    await stepVideoJob(job({ id: PARENT, stage: 'draft', parent_id: null, state: 'submitted', engine_request_id: 'r1', submit_check: { engine: { model: 'm', mode: 'finalize' } } }), 'h');
    const blocked = failedWith('CF_ENGINE_BLOCKED');
    expect(blocked && blocked.params.includes(VIDEO_MSG.ENGINE_BLOCKED) && blocked.params.includes(0)).toBe(true);
    tools.status.mockResolvedValueOnce({ state: 'failed', reason: 'canceled' });
    await stepVideoJob(job({ id: PARENT, stage: 'draft', parent_id: null, state: 'submitted', engine_request_id: 'r1' }), 'h');
    expect(failedWith('CF_ENGINE_FAILED')?.params).toContain(VIDEO_MSG.ENGINE_FAILED);
    expect(credit.settle).toEqual([]);
    expect(tools.download).not.toHaveBeenCalled();
  });
});

describe('⑦ 단가', () => {
  it('시안 50 · 완성 150 · 프론트 생성 값 같음', () => {
    expect([getCreditCost('video-cf-draft'), getCreditCost('video-cf-final')]).toEqual([50, 150]);
    const gen = read(path.join(FRONT, 'constants', 'credit.generated.ts'));
    expect(gen).toContain("'video-cf-draft': 50,");
    expect(gen).toContain("'video-cf-final': 150,");
  });
});

describe('⑧ 화면', () => {
  it('제작 도구 줄 = 이미지 스튜디오 · 영상 스튜디오 · 음원 스튜디오 · 행사 페이지 · SNS(★1209 · ★1221 C199 행사 페이지 · ★1228 C214 음원 = 영상 바로 옆 · 허브는 카드 배열 순서로 그린다) · 이미지 스튜디오 탭에 숏츠 CF 0', () => {
    const mod = read(path.join(FRONT, 'constants', 'ai-operator-modules.ts'));
    expect(mod).toContain("{ label: '제작 도구', ids: ['image-studio', 'video-studio', 'audio-studio', 'event-page', 'sns'] }");
    const at = (id: string) => mod.indexOf(`id: '${id}'`);
    expect(at('image-studio')).toBeLessThan(at('video-studio'));
    expect(at('video-studio')).toBeLessThan(at('sns'));
    const tabs = read(path.join(FRONT, 'components', 'zone', 'zone-tabs.ts'));
    const block = tabs.slice(tabs.indexOf('export const IMAGE_STUDIO_TABS'), tabs.indexOf('];', tabs.indexOf('export const IMAGE_STUDIO_TABS')));
    expect(block).not.toMatch(/shorts-cf|숏츠/);
  });
  it('예시 카드 = 무슨 CF 인가가 큰 글씨 · 브랜드는 「가상 브랜드」로 작게(★1209 실제 입점 브랜드로 보이지 않게)', () => {
    for (const r of CF_RECIPES) {
      expect(r.labels.kind.trim(), r.id).not.toBe('');
      expect(r.labels.item.trim(), r.id).not.toBe('');
      expect(r.labels.kind, r.id).not.toContain(r.labels.brand);
    }
    const page = read(path.join(FRONT, 'pages', 'VideoStudioPage.tsx'));
    expect(page).toContain('<div className="mh-in"><b>{r.labels.kind}</b><span>가상 브랜드 {r.labels.brand} · {r.labels.item}</span></div>');
    expect(page).toContain("t: '업종별 예시 CF'");
    expect(page).toContain('가상 브랜드 {recipe.labels.brand}로 만든 예시');
    expect(page).not.toMatch(/「\$?\{(recipe\.labels|L)\.brand\}」/);   // 브랜드를 예시 이름처럼 부르지 않는다
    expect(read(path.join(FRONT, 'components', 'make', 'hub', 'HubCards.tsx'))).toContain('<div className="mh-cn"><i />{s.kind}</div>');
    // 입구 카드 세 칸 = 긴 이름이 옆 칸과 겹치지 않게 칸 안 줄바꿈(1209 실브라우저 폭 320 ~ 1440 확인)
    const css = read(path.join(FRONT, 'styles', 'make-hub.css'));
    expect(css).toContain('.mh-video .mh-cn{white-space:normal;word-break:keep-all;text-wrap:balance;text-align:center;line-height:1.3;padding:0 16%}');
    // 예시 목록 카드 = 가상 브랜드 · 상품이 말줄임으로 잘리지 않게 줄바꿈(1209 Codex 1R · 폭 320 두 열 실브라우저 잘림 0)
    expect(page).toContain('className="mh-vc ex"');
    expect(css).toContain('.mh-vc.ex .mh-in b,.mh-vc.ex .mh-in span{white-space:normal;word-break:keep-all;overflow:visible}');
  });
  it('/video-studio · /image-studio/shorts-cf = 요금제 문 video-studio(안내 원장 id)', () => {
    const app = read(path.join(FRONT, 'App.tsx'));
    for (const route of ['/video-studio', '/image-studio/shorts-cf']) {
      const at = app.indexOf(`path="${route}"`);
      expect(at, route).toBeGreaterThan(0);
      expect(app.slice(at, app.indexOf('/>', app.indexOf('</PlanGate>', at)))).toMatch(/<PlanGate featureId="video-studio">/);
    }
    expect(read(path.join(ROOT, 'backend', 'src', 'content', 'plan-feature-intros.ts'))).toMatch(/id: 'video-studio',\s*path: '\/video-studio'/);
  });
  it('주소 → 메뉴: 숏츠 CF = 영상 스튜디오 · 바이럴 = 이미지 스튜디오 · 구체 경로 넷 그대로', async () => {
    const { zoneModuleIdForPath } = await import('../../../../frontend/src/constants/ai-operator-modules');
    expect(zoneModuleIdForPath('/image-studio/shorts-cf')).toBe('video-studio');
    expect(zoneModuleIdForPath('/video-studio')).toBe('video-studio');
    expect(zoneModuleIdForPath('/image-studio/viral')).toBe('image-studio');
    expect(zoneModuleIdForPath('/image-studio')).toBe('image-studio');
    expect(['/ai-journeys/x', '/marketing-calendar', '/quick-campaign/a', '/segments'].map(zoneModuleIdForPath)).toEqual(['journeys', 'planner', 'make', 'ai-memory']);
  });
  it('화면 글 · 안내 글에 엔진 · 모델 이름 0', () => {
    const MODEL = /seedance|시드댄스|씨댄스|해피완|happy ?wan|higgsfield|힉스필드|claude|anthropic|opus|sonnet|haiku|gpt|openai|gemini|whisper/i;
    for (const rel of ['pages/VideoStudioPage.tsx', 'pages/ShortsCfPage.tsx', 'lib/video-cf.ts', 'components/make/hub/HubCards.tsx']) {
      expect(read(path.join(FRONT, rel)), rel).not.toMatch(MODEL);
    }
    const intros = read(path.join(ROOT, 'backend', 'src', 'content', 'plan-feature-intros.ts'));
    const at = intros.indexOf("id: 'video-studio'");
    expect(intros.slice(at, intros.indexOf('\n  {\n', at))).not.toMatch(MODEL);
    expect([...Object.values(VIDEO_MSG), cfFinalNote({ model: 'x', mode: 'once' }), cfFinalNote({ model: 'x', mode: 'finalize' })].join('\n')).not.toMatch(MODEL);
    for (const r of CF_RECIPES) expect(JSON.stringify(r.labels) + r.sample.lines.join(''), r.id).not.toMatch(MODEL);
  });
});
