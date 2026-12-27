// replaces: none
/**
 * ★ 1220 C197 영상 여러 모델 × 여러 제품(설계서 docs/2026-12-20-c197-video-multi-cast-design.md §6 T2 ~ T12 · T16 ~ T18)
 *   출연 꼴 · 짝 · 컷 틀 · 엔진 글 · 대본 대조 · 대본 판정 · 미성년 뜻 판정 · 화면 판정 · 사진 읽기 · 사진 문 · 되살리기 · 접수 입구 · 옛 판 문.
 *   T1(한 명 금 기준) = c197-one-person-golden-1220.test.ts · T13 실 PG = c197-video-cast-1220.pg.test.ts · T15 Team = team-hanjullo.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import sharp from 'sharp';

const BASE = vi.hoisted(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('path').join(require('os').tmpdir(), `c197-cast-${process.pid}`);
  process.env.VIDEO_CF_PATH = require('path').join(p, 'jobs');
  process.env.STUDIO_TEMP_PATH = require('path').join(p, 'temp');
  return p as string;
});

vi.mock('../brand-voice-prompt', () => ({ composeVoicePrompt: async (i: any) => ({ system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }) }));
const db = vi.hoisted(() => ({ route: (() => undefined) as (sql: string, params: any[]) => any, log: [] as Array<{ sql: string; params: any[] }> }));
vi.mock('../../config/database', () => {
  const q = async (sql: string, params: any[] = []) => { db.log.push({ sql, params }); return db.route(sql, params) ?? { rows: [] }; };
  return { query: q, pool: { connect: async () => ({ query: q, release: () => undefined }) } };
});
const credit = vi.hoisted(() => ({ check: [] as any[] }));
vi.mock('../ai-credit', () => ({ checkCredit: async (...a: any[]) => { credit.check.push(a); }, settleCreditInTx: async () => 'deducted', InsufficientCreditError: class extends Error {} }));
vi.mock('../video-cf-tools', async (orig) => ({ ...(await orig() as any), cfAssetOk: () => true }));
const ai = vi.hoisted(() => ({ calls: [] as any[], route: ((_p: any): string | Promise<string> => { throw new Error('AI 대역 없음'); }) }));
vi.mock('../../services/ai', async (orig) => ({ ...(await orig() as any), callAIWithFallback: async (p: any) => { ai.calls.push(p); return ai.route(p); } }));
const alerts = vi.hoisted(() => [] as any[]);
vi.mock('../system-alert', async (orig) => ({ ...(await orig() as any), alertPassFailures: async (o: any) => { alerts.push(o); return 0; } }));

import { findCfModel, type CfModel } from '../video-cf-models';
import {
  readCfBrief, readCfPlan, cfFlagsOf, judgeCfDraft, checkCfCuts, checkCfScript, planCf, judgeCfMinorContent, buildCfCastPrompt, checkCfCastPromptParts,
  cfCastLineCheck, cfCastForbid, writeCfCastPrompt, cfFormOf, CF_PRODUCT_SPOTS, type CfBrief, type CfPlan, type CfCastPromptParts,
} from '../video-cf';
import {
  CF_CAST_LIMITS, CF_CAST_SPOT, readCfCast, cfCastKey, cfCastModels, cfDefaultCalls, suggestCfPairs, cfSameNoun, cfSimilar, castFrame, cfPromoLine,
  assembleCastPlan, judgeCfCastFrames, withCfReads, type CfCast, type CfPhotoRead,
} from '../video-cf-cast';
import { cfAiPhoto, cfPhotoReadOf, readCfPhoto, cfPhotoGate, cfReadPhotos } from '../video-cf-photo';
import { admitCfDraft, reuseVideoJob, jobDir, isCastDraft } from '../video-cf-jobs';
import { writeTempBuffer, readTempMeta, findTempFile } from '../image-studio';

afterAll(() => fs.rmSync(BASE, { recursive: true, force: true }));
beforeEach(() => { db.log = []; db.route = () => undefined; credit.check = []; ai.calls = []; ai.route = () => { throw new Error('AI 대역 없음'); }; alerts.length = 0; });

const CO = '11111111-1111-4111-8111-111111111111';
const M = (id: string): CfModel => findCfModel(id)!;
const FAM = ['junghoon', 'mikyung', 'jiho', 'haeun'];
const briefRaw = (people: Array<string | { model: string; call?: string }>, products: Array<{ owner: number | null; kind: 'wear' | 'hold'; read?: unknown }>, over: Record<string, unknown> = {}) => ({
  brand: '온겨울', industry: 'fashion', product: { name: '가족 아우터', use: '' }, event: { what: '', benefit: '', period: '' }, message: '가족 겨울 아우터', tone: '', place: '',
  cast: { people: people.map((p) => (typeof p === 'string' ? { model: p } : p)), products }, ...over,
});
const briefOf = (...a: Parameters<typeof briefRaw>): CfBrief => { const r = readCfBrief(briefRaw(...a)); if (!r.ok) throw new Error(`${r.field} ${r.message}`); return r.value; };
const castOf = (...a: Parameters<typeof briefRaw>): CfCast => briefOf(...a).cast!;
const LINES = ['온겨울이에요', '함께 걸어요', '오늘도 좋아요', '우리 같이 가요'];
const planOf = (brief: CfBrief, lines?: string[]): CfPlan => {
  const frame = castFrame(cfCastModels(brief.cast!));
  const raw = { concept: '가족 겨울 나들이', place: '눈 내린 집 앞', script: lines ?? frame.lines.map((_, k) => LINES[k]), cuts: frame.cuts.map(() => ({ action: '웃으며 걷는다', left: '내린다', right: '내린다' })) };
  const r = readCfPlan(assembleCastPlan(frame, raw, brief.cast!));
  if (!r.ok) throw new Error(`${r.field} ${r.message}`);
  return r.value;
};
const codes = (plan: CfPlan, brief: CfBrief, hasProduct = false) => cfFlagsOf(plan, brief, hasProduct).filter((f) => f.lock).map((f) => f.code);
const READ = (noun: string, kind: CfPhotoRead['kind'] = 'outer', look = `a plain ${noun} with no label`): CfPhotoRead => ({ noun, look, kind, length: 'long' });
const FOUR = [READ('navy hooded parka'), READ('camel belted coat'), READ('olive puffer jacket', 'outer'), READ('pink fleece jacket', 'outer')];
const famBrief = () => briefOf(FAM, [{ owner: 1, kind: 'wear' }, { owner: 2, kind: 'wear' }, { owner: 3, kind: 'wear' }, { owner: 4, kind: 'wear' }]);

describe('T2 readCfCast · 출연 꼴', () => {
  const ctx = { industry: 'fashion' as const, recipeIndustry: null, hasPromo: false };
  const rc = (people: any[], products: any[] = [], c: Partial<typeof ctx> = {}) => readCfCast({ people, products }, { ...ctx, ...c });
  const msg = (r: ReturnType<typeof readCfCast>) => (r.ok ? 'ok' : r.message);
  it('사람 수 1 ~ 4 · 같은 모델 · 숨긴 모델', () => {
    expect(msg(rc([]))).toMatch(/1명부터 4명/);
    expect(msg(rc([...FAM, 'doyun'].map((model) => ({ model }))))).toMatch(/1명부터 4명/);
    expect(msg(rc([{ model: 'doyun' }, { model: 'doyun' }]))).toMatch(/1명부터 4명/);
    expect(msg(rc([{ model: 'sera' }, { model: 'doyun' }]))).toBe('모델을 다시 골라 주세요.');
  });
  it('미성년 × 피부과(의뢰 · 예시 업종)', () => {
    expect(msg(rc([{ model: 'mikyung' }, { model: 'haeun' }], [], { industry: 'clinic' }))).toMatch(/피부과/);
    expect(msg(rc([{ model: 'mikyung' }, { model: 'haeun' }], [], { recipeIndustry: 'clinic' }))).toMatch(/피부과/);
    expect(msg(rc([{ model: 'mikyung' }, { model: 'jian' }], [], { industry: 'clinic' }))).toBe('ok');
  });
  it('부르는 말: 빈 칸 = 기본 · 표 밖 · 성별 · 나이 · 미성년 × 커플 · 겹침', () => {
    const r = rc(FAM.map((model) => ({ model })));
    expect(r.ok && r.value.people.map((p) => p.call)).toEqual(['father', 'mother', 'son', 'daughter']);
    expect(cfDefaultCalls(FAM.map(M))).toEqual(['father', 'mother', 'son', 'daughter']);
    expect(msg(rc([{ model: 'junghoon', call: 'uncle' }, { model: 'mikyung' }]))).toBe('부르는 말을 다시 골라 주세요.');
    expect(msg(rc([{ model: 'junghoon', call: 'mother' }, { model: 'mikyung' }]))).toBe('부르는 말을 다시 골라 주세요.');
    expect(msg(rc([{ model: 'jiho', call: 'father' }, { model: 'mikyung' }]))).toBe('부르는 말을 다시 골라 주세요.');
    expect(msg(rc([{ model: 'junghoon', call: 'husband' }, { model: 'jiho' }]))).toMatch(/아이가 나오는 영상에는/);
    expect(msg(rc([{ model: 'doyun', call: 'husband' }, { model: 'jian', call: 'wife' }]))).toBe('ok');
    expect(msg(rc([{ model: 'doyun', call: 'man' }, { model: 'taehyun', call: 'man' }]))).toBe('부르는 말을 다시 골라 주세요.');
  });
  it('짝 한도 · 상품 수 · 한 명 상품 상한(soloProducts)', () => {
    const two = [{ model: 'doyun' }, { model: 'jian' }];
    expect(msg(rc(two, [{ owner: 1, kind: 'wear' }, { owner: 1, kind: 'wear' }]))).toMatch(/입는 상품 하나와 드는 상품 하나/);
    expect(msg(rc(two, [{ owner: 1, kind: 'wear' }, { owner: 1, kind: 'hold' }]))).toBe('ok');
    expect(msg(rc(two, [{ owner: 3, kind: 'wear' }]))).toMatch(/입는 상품 하나/);
    expect(msg(rc(two, [{ owner: 1, kind: 'eat' }]))).toMatch(/입는 상품 하나/);
    expect(msg(rc(two, Array.from({ length: 5 }, () => ({ owner: null, kind: 'hold' }))))).toBe('상품은 4개까지예요.');
    // ★ 1220 U1 실측 다섯째(한 명 × 상품 둘) 통과 → 한 명 = 입기 하나 + 들기 하나까지(R9)
    expect(CF_CAST_LIMITS.soloProducts).toBe(2);
    expect(msg(rc([{ model: 'doyun' }], [{ owner: 1, kind: 'wear' }, { owner: 1, kind: 'hold' }]))).toBe('ok');
    expect(msg(rc([{ model: 'doyun' }], [{ owner: 1, kind: 'wear' }, { owner: 1, kind: 'wear' }]))).toMatch(/입는 상품 하나와 드는 상품 하나/);
    expect(msg(rc([{ model: 'doyun' }], [{ owner: 1, kind: 'wear' }, { owner: 1, kind: 'hold' }, { owner: null, kind: 'hold' }]))).toBe('상품은 2개까지예요.');
    expect(msg(rc([{ model: 'doyun' }], [{ owner: 1, kind: 'wear' }]))).toMatch(/출연 칸 없이/);
  });
  it('어른 없음 × 혜택 · 기간 = 거절 · 어른 있음 = 통과', () => {
    expect(rc([{ model: 'jiho' }, { model: 'haeun' }], [], { hasPromo: true })).toMatchObject({ ok: false, field: 'event.benefit' });
    expect(msg(rc([{ model: 'mikyung' }, { model: 'haeun' }], [], { hasPromo: true }))).toBe('ok');
  });
  it('화면이 보낸 read 칸 = 버림 · readCfBrief = 출연이면 model 칸 거절', () => {
    const r = rc([{ model: 'doyun' }, { model: 'jian' }], [{ owner: 1, kind: 'wear', read: { noun: 'x', look: 'y', kind: 'outer', length: 'long' } }]);
    expect(r.ok && r.value.products[0]).toEqual({ owner: 1, kind: 'wear' });
    expect(readCfBrief(briefRaw(['doyun', 'jian'], [], { model: 'doyun' }))).toMatchObject({ ok: false, field: 'model' });
  });
});

describe('T3 짝 먼저 채우기 · 같은 상품', () => {
  const pairIn = (tempId: string, kind: any, wearer: any) => ({ tempId, kind, wearer });
  it('1220 넷 = 아버지 · 어머니 · 아들 · 딸 순서대로 입기', () => {
    const r = suggestCfPairs(FAM.map(M), [pairIn('t1', 'outer', 'man'), pairIn('t2', 'outer', 'woman'), pairIn('t3', 'outer', 'kid'), pairIn('t4', 'outer', 'kid')]);
    expect(r.pairs.map((p) => [p.owner, p.kind])).toEqual([[1, 'wear'], [2, 'wear'], [3, 'wear'], [4, 'wear']]);
    expect(r.blocked).toEqual([]);
  });
  it('미성년 출연 × 수영복 = 짝 없음 + blocked', () => {
    const r = suggestCfPairs(FAM.map(M), [pairIn('t1', 'outer', 'man'), pairIn('t5', 'swim', 'kid')]);
    expect(r.blocked).toEqual(['t5']);
    expect(r.pairs.map((p) => p.tempId)).toEqual(['t1']);
  });
  it('고친 짝 먼저 예약 · 사진을 더해도 고정 그대로 · 빠진 모델 고정 = 버림 · 순서 바꿈 = 모델 id 로 따라감', () => {
    const ms = ['junghoon', 'mikyung', 'jiho'].map(M);
    const fixed = [{ tempId: 't1', model: 'mikyung', kind: 'wear' as const }, { tempId: 't2', model: 'junghoon', kind: 'wear' as const }];
    const reads = [pairIn('t1', 'outer', 'man'), pairIn('t2', 'outer', 'woman'), pairIn('t3', 'outer', 'kid')];
    expect(suggestCfPairs(ms, reads, fixed).pairs.map((p) => [p.tempId, p.owner, p.auto])).toEqual([['t1', 2, false], ['t2', 1, false], ['t3', 3, true]]);
    const more = suggestCfPairs(ms, [...reads, pairIn('t4', 'bag', 'any')], fixed).pairs;
    expect(more.map((p) => [p.tempId, p.owner, p.kind])).toEqual([['t1', 2, 'wear'], ['t2', 1, 'wear'], ['t3', 3, 'wear'], ['t4', 1, 'hold']]);
    expect(suggestCfPairs(ms, reads, [{ tempId: 't1', model: 'doyun', kind: 'wear' }]).pairs[0]).toMatchObject({ owner: 1, auto: true });
    const swapped = ['mikyung', 'junghoon', 'jiho'].map(M);
    expect(suggestCfPairs(swapped, reads, fixed).pairs.slice(0, 2).map((p) => p.owner)).toEqual([1, 2]);
  });
  it('같은 낱말 = 겹친 번호 · 비슷함 = 같은 종류 · 끝 낱말 같음', () => {
    expect(cfSameNoun([{ noun: 'navy jacket' }, null, { noun: ' Navy Jacket ' }])).toEqual([0, 2]);
    expect(cfSimilar([{ noun: 'navy padded jacket', kind: 'outer' }, { noun: 'black padded jacket', kind: 'outer' }, { noun: 'red bag', kind: 'bag' }])).toEqual([0, 1]);
  });
});

describe('T4 castFrame(1 ~ 4)', () => {
  const sets: string[][] = [['doyun'], ['doyun', 'jian'], ['junghoon', 'mikyung', 'haeun'], FAM];
  for (const ids of sets) {
    it(`${ids.length}명 = 15.0초 · 빈틈 0 · 마지막 컷 말 없음 · 2.0초 이상 · checkCfCuts 통과`, () => {
      const f = castFrame(ids.map(M));
      let at = 0;
      for (const c of f.cuts) { expect(c.t0).toBeCloseTo(at, 6); expect(c.t1 - c.t0).toBeGreaterThanOrEqual(2); at = c.t1; }
      expect(at).toBeCloseTo(15, 6);
      expect(f.cuts.at(-1)!.speaks).toBeNull();
      expect(f.cuts.at(-1)!.who).toEqual(ids.map((_, i) => i + 1));
      if (ids.length < 2) return;
      const brief = briefOf(ids, []);
      const plan = planOf(brief);
      expect(checkCfCuts(plan, false)).toEqual([]);
      expect(checkCfCuts(plan, true)).toEqual([]);
      expect(codes(plan, brief)).toEqual([]);
    });
  }
  it('2명 셋째 컷 말하는 사람 = A 어른 · 둘 다 아이 = A · 아니면 B · 행사 줄 = 마지막 어른 줄', () => {
    expect(castFrame(['mikyung', 'haeun'].map(M)).lines.map((l) => l.by)).toEqual([1, 2, 1]);
    expect(castFrame(['haeun', 'mikyung'].map(M)).lines.map((l) => l.by)).toEqual([1, 2, 2]);
    expect(castFrame(['jiho', 'haeun'].map(M)).lines.map((l) => l.by)).toEqual([1, 2, 1]);
    expect(cfPromoLine(castFrame(FAM.map(M)), FAM.map(M))).toBe(2);
    expect(cfPromoLine(castFrame(['jiho', 'haeun'].map(M)), ['jiho', 'haeun'].map(M))).toBeNull();
    expect(castFrame(FAM.map(M)).cuts.map((c) => c.shot)).toEqual(['waist', 'waist', 'chest', 'chest', 'full']);
  });
});

/** 1220 네 사람 고정 parts(prompt-a 동작 · 장소 · 분위기) */
const parts4 = (plan: CfPlan, over: Partial<CfCastPromptParts> = {}): CfCastPromptParts => ({
  style: 'Bright, fresh phone-camera look for a family winter outerwear brand, crisp winter morning daylight, deep focus, natural skin texture with no smoothing, vertical social format.',
  narrative: 'on a bright snowy morning in front of their house the family shows off new winter jackets and walks out together',
  static: 'a quiet residential street covered in fresh snow, a clean modern house with a dark wooden gate, plain walls with no lettering, no signs, no other people, no screens.',
  surface: '',
  cuts: plan.cuts.map((c, i) => ({ t0: c.t0, t1: c.t1, action: ['zips the navy parka up to the chin and nods with a proud smile', 'ties the belt of the camel coat and smiles warmly', 'pulls up the stand collar of the olive puffer jacket and grins', 'does a small happy spin in the pink fleece jacket and laughs', 'walk side by side toward the camera on the snowy path'][i] })),
  ...over,
});

describe('T5 · T7 buildCfCastPrompt(1220 네 사람) · cfCastLineCheck', () => {
  const brief = famBrief();
  const cast = withCfReads(brief, FOUR).cast!;
  const plan = planOf(brief);
  const prompt = buildCfCastPrompt(parts4(plan), plan, cast, { industry: 'fashion' });
  it('prompt-a 뼈대 문장 순서', () => {
    const order = ['Style & Mood:', 'References: four people', 'Products in this clip (fixed pairing, never swapped)', 'Narrative Summary:', 'Dynamic Description:', 'Static Description:', '오디오:', 'Facial features clear'];
    const at = order.map((s) => prompt.indexOf(s));
    expect(at.every((x) => x >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  it('사람마다 시트 · 생김새 · 짝 줄 · 상품 사진 차례', () => {
    expect(prompt).toContain(`The father is exactly the man in the first reference sheet: ${M('junghoon').castLook}.`);
    expect(prompt).toContain(`The daughter is exactly the girl in the fourth reference sheet: ${M('haeun').castLook}.`);
    expect(prompt).toContain('the father wears the navy hooded parka; the mother wears the camel belted coat; the son wears the olive puffer jacket; the daughter wears the pink fleece jacket.');
    expect(prompt).toContain('The four product photos, in order, show: a plain navy hooded parka with no label; a plain camel belted coat');
  });
  it('컷: 혼자 · 마지막 단체 · 말 없음 · 크기', () => {
    expect(prompt).toContain('Cut 1 (0.00-3.00s): WAIST-UP, STATIC: the father alone zips the navy parka up to the chin and nods with a proud smile. He says the first line. Hard cut to.');
    expect(prompt).toContain('Cut 4 (9.00-12.00s): MEDIUM CLOSE-UP, STATIC: the daughter alone does a small happy spin in the pink fleece jacket and laughs. She says the fourth line.');
    expect(prompt).toContain('Cut 5 (12.00-15.00s): FULL SHOT, STATIC: all four of them walk side by side toward the camera on the snowy path, the father, the mother, the son and the daughter from left to right, each with their own product.');
    expect(prompt).toContain("Nobody speaks and everyone's lips stay closed; the clip ends on their smiles, mid-motion.");
  });
  it('오디오 네 목소리 · 말하는 사람 붙은 대사 · 마지막 컷 말 없음', () => {
    const voices = ['아버지는', '어머니는', '아들은', '딸은'].map((w, i) => `${w} ${M(FAM[i]).castVoice}로`).join(', ');
    expect(prompt).toContain(`오디오: ${voices} 말한다.`);
    expect(prompt).toContain('소리는 네 사람의 목소리와');
    expect(prompt).toContain('컷 1 아버지: "온겨울이에요"\n컷 2 어머니: "함께 걸어요"\n컷 3 아들: "오늘도 좋아요"\n컷 4 딸: "우리 같이 가요"');
    expect(prompt).toContain('컷 5에서는 아무도 말하지 않고 모두 입을 다물고 있다.');
  });
  it('금지 줄 = 다섯째 사람 없음 · 짝 바꿈 0 · 아이 줄 · 두 구절이 실제로 바뀜', () => {
    expect(prompt).toContain('no duplicated person, no fifth person, no other people, nobody swaps products, nobody touches anyone else. No kissing, no hugging, no alcohol.');
    expect(prompt).toContain('each person keeps the same face, hair and outfit in every cut');
    expect(prompt).not.toContain('no second person');
    expect(cfCastForbid(2, false)).toContain('no third person');
    expect(cfCastForbid(2, false)).not.toContain('No kissing');
  });
  it('T7 대본 대조 = 통과 · 말하는 사람 다름 · 따옴표 더함 = 던짐', () => {
    expect(() => cfCastLineCheck(prompt, plan, cast)).not.toThrow();
    expect(() => cfCastLineCheck(prompt.replace('컷 2 어머니:', '컷 2 아버지:'), plan, cast)).toThrow('CF_LINE_MISMATCH');
    expect(() => cfCastLineCheck(prompt.replace('Static Description: ', 'Static Description: "x" '), plan, cast)).toThrow('CF_LINE_MISMATCH');
  });
});

describe('T6 checkCfCastPromptParts', () => {
  const brief = famBrief();
  const cast = withCfReads(brief, FOUR).cast!;
  const plan = planOf(brief);
  const cut = (i: number, action: string) => parts4(plan, { cuts: parts4(plan).cuts.map((c, k) => (k === i ? { ...c, action } : c)) });
  it('정상 = 통과(장소 글의 no other people 포함)', () => expect(checkCfCastPromptParts(parts4(plan), plan, cast)).toBeNull());
  it('혼자 컷에 다른 사람 부르는 말 · 다른 사람 상품 낱말 = 거절', () => {
    expect(checkCfCastPromptParts(cut(0, 'waves at the mother and smiles'), plan, cast)).toBe('cut1: 다른 사람 · 상품');
    expect(checkCfCastPromptParts(cut(0, 'holds up the camel belted coat and smiles'), plan, cast)).toBe('cut1: 다른 사람 · 상품');
  });
  it('무리 · 다른 사람 · 출연에 없는 부르는 말 = 거절', () => {
    expect(checkCfCastPromptParts(parts4(plan, { narrative: 'a crowd watches the family walk out' }), plan, cast)).toBe('narrative: 출연 밖 사람');
    expect(checkCfCastPromptParts(parts4(plan, { narrative: 'the family walks out while other people wave' }), plan, cast)).toBe('narrative: 출연 밖 사람');
    expect(checkCfCastPromptParts(parts4(plan, { narrative: 'the family walks out to meet the grandmother' }), plan, cast)).toBe('narrative: 출연 밖 사람');
  });
  it('미성년 × 포옹 · 술 = 거절 · 동사로 시작 안 함 · 숫자 · 시각', () => {
    expect(checkCfCastPromptParts(cut(4, 'walk out together and hug at the gate'), plan, cast)).toBe('cut5: 아이 장면 금지 말');
    expect(checkCfCastPromptParts(cut(1, 'the mother ties the belt and smiles'), plan, cast)).toBe('cut2: 동사로 시작하지 않음');
    expect(checkCfCastPromptParts(cut(1, 'she ties the belt and smiles'), plan, cast)).toBe('cut2: 동사로 시작하지 않음');
    expect(checkCfCastPromptParts(cut(1, 'ties the belt 2 times'), plan, cast)).toBe('cut2: 숫자');
    expect(checkCfCastPromptParts(parts4(plan, { cuts: parts4(plan).cuts.map((c, k) => (k === 0 ? { ...c, t1: 3.5 } : c)) }), plan, cast)).toBe('cut1: 시각');
  });
  it('함께 보여 주는 상품이 있으면 surface 필수', () => {
    const b2 = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }, { owner: null, kind: 'hold' }]);
    const c2 = withCfReads(b2, [READ('grey wool coat'), READ('cream scarf box', 'other')]).cast!;
    const p2 = planOf(b2);
    const base: CfCastPromptParts = { style: 'bright daylight look', narrative: 'in a bright hall the couple shows the new coat', static: 'a bright hall with plain walls', surface: '', cuts: p2.cuts.map((c) => ({ t0: c.t0, t1: c.t1, action: 'smiles at the camera' })) };
    expect(checkCfCastPromptParts(base, p2, c2)).toBe('surface: 비었어요');
    expect(checkCfCastPromptParts({ ...base, surface: 'the low oak bench' }, p2, c2)).toBeNull();
  });
});

describe('T17 2명 틀 조립', () => {
  it('셋째 컷 = 함께 · 말하는 사람만 말함 · alone 0 · 대조 통과', () => {
    const b = briefOf(['mikyung', 'haeun'], []);
    const p = planOf(b);
    const parts: CfCastPromptParts = { style: 'bright daylight look', narrative: 'in a bright kitchen they bake together', static: 'a bright kitchen with plain walls', surface: '', cuts: p.cuts.map((c) => ({ t0: c.t0, t1: c.t1, action: 'smiles at the camera' })) };
    expect(checkCfCastPromptParts(parts, p, b.cast!)).toBeNull();
    const pr = buildCfCastPrompt(parts, p, b.cast!, { industry: 'fashion' });
    const cut3 = pr.split('\n').find((l) => l.startsWith('Cut 3'))!;
    expect(cut3).toContain('the mother and the daughter together, smiles at the camera.');
    expect(cut3).toContain('Only the mother speaks: she says the third line while the other keeps their lips closed.');
    expect(cut3).not.toContain('alone');
    // ★ U1 ③ 실측 글 — 둘일 때 「all two of them」 0 · 「both of them」
    const last = pr.split('\n').find((l) => l.startsWith('Cut 4'))!;
    expect(last).toContain('FULL SHOT, STATIC: both of them smiles at the camera, the mother and the daughter from left to right.');
    expect(pr).not.toContain('all two of them');
    // ★ U1 ② 실측(단체 컷 어깨에 팔 · 손잡기) — 둘 이상 나오는 컷마다 떨어져 서기 줄 · 혼자 컷 0
    const apart = 'They stay a small step apart; any hand not busy with the action stays in their own pocket or holds only their own product, and nobody holds hands, links arms or puts an arm around anyone.';
    expect(cut3).toContain(`smiles at the camera. ${apart} Only the mother speaks`);
    expect(last).toContain(`from left to right. ${apart} This last cut lasts`);
    expect(pr.split('\n').filter((l) => l.startsWith('Cut ') && l.includes(apart)).length).toBe(2);
    expect(pr.split('\n').find((l) => l.startsWith('Cut 1'))).not.toContain(apart);
    expect(() => cfCastLineCheck(pr, p, b.cast!)).not.toThrow();
    expect(pr).toContain('References: two people');
    expect(pr).toContain('Everyone wears plain dark knitwear and dark trousers.');
  });
});

describe('T8 출연 대본 판정 · readCfPlan', () => {
  it('2명 · 사진 0장 출연 = plan · check · draft 통과(CUT_PRODUCT 0)', () => {
    const b = briefOf(['doyun', 'jian'], []);
    const p = planOf(b);
    expect(codes(p, b)).toEqual([]);
    expect(judgeCfDraft(briefRaw(['doyun', 'jian'], []), p, false)).toMatchObject({ ok: true });
  });
  it('미성년 줄 기계 행사 판정 0 · NUMBER_LIKE 해제 = 한 명과 같음', () => {
    const b = briefOf(['mikyung', 'haeun'], [], { event: { what: '', benefit: '', period: '이번 주말' } });
    expect(codes(planOf(b, ['결온 세럼이에요', '아주 말랑해요', '이번엔 무슨 색이야']), b)).toEqual([]);
    const p = planOf(b, ['결온 세럼이에요', '페이스 오일로 발라요', '함께해요']);
    expect(checkCfScript(p, b, 3).find((f) => f.code === 'NUMBER_LIKE')?.notNumber).toEqual({ line: 2, word: '오일로' });
    expect(codes({ ...p, notNumbers: [{ line: 2, word: '오일로' }] }, b)).toEqual([]);
  });
  it('TESTIMONIAL · LINE_LONG · CAST_FRAME · 줄 수', () => {
    const b = briefOf(['doyun', 'jian'], []);
    expect(codes(planOf(b, ['온겨울이에요', '입어 봤어요', '좋아요']), b)).toContain('TESTIMONIAL');
    expect(codes(planOf(b, ['온겨울이에요', '가나다라마바사아자차카타파하가나다라마', '좋아요']), b)).toContain('LINE_LONG');
    const p = planOf(b);
    expect(codes({ ...p, cuts: p.cuts.map((c, i) => (i === 0 ? { ...c, shot: 'full' as const } : c)) }, b)).toContain('CAST_FRAME');
    expect(codes({ ...p, cuts: p.cuts.map((c, i) => (i === 0 ? { ...c, who: [2] } : c)) }, b)).toContain('CAST_FRAME');
    expect(cfFlagsOf({ ...p, script: p.script.slice(0, 2) }, b, false).find((f) => f.code === 'SCRIPT_LINES')?.message).toBe('대사는 세 줄이어야 해요.');
    const b4 = famBrief();
    expect(cfFlagsOf({ ...planOf(b4), script: planOf(b4).script.slice(0, 3) }, b4, true).find((f) => f.code === 'SCRIPT_LINES')?.message).toBe('대사는 네 줄이어야 해요.');
  });
  it('CAST_CHANGED 양방향 · 한 명 + 한 명 = 서지 않음 · 출연을 바꿈 = 잠금', () => {
    const b2 = briefOf(['doyun', 'jian'], []);
    const p2 = planOf(b2);
    const one = readCfBrief({ ...briefRaw([], []), cast: undefined });
    if (!one.ok) throw new Error('one');
    expect(codes(p2, one.value)).toContain('CAST_CHANGED');
    const onePlan = readCfPlan({ concept: '가', outfit: '니트', place: '집', notNumbers: [], script: [{ line: '가나다', cut: 1 }, { line: '가나다', cut: 2 }, { line: '가나다', cut: 3 }], cuts: [[0, 3.6, 1], [3.6, 7.8, 2], [7.8, 12.6, 3], [12.6, 15, null]].map(([t0, t1, speaks]) => ({ t0, t1, shot: 'chest', pov: 'static', action: '웃는다', left: '내린다', right: '든다', product: 'none', speaks })) });
    if (!onePlan.ok) throw new Error(onePlan.message);
    expect(codes(onePlan.value, b2)).toContain('CAST_CHANGED');
    expect(codes(onePlan.value, one.value)).not.toContain('CAST_CHANGED');
    const swapped = briefOf([{ model: 'doyun', call: 'husband' }, { model: 'jian', call: 'wife' }], []);
    expect(codes(p2, swapped)).toContain('CAST_CHANGED');
    expect(cfCastKey(b2.cast!)).not.toBe(cfCastKey(swapped.cast!));
  });
  it('readCfPlan: castKey 없는 cast 자리 · castKey 대본의 none 자리 · who · by 빠짐 = 거절', () => {
    const b = briefOf(['doyun', 'jian'], []);
    const p = planOf(b) as any;
    const { castKey, ...noKey } = p;
    expect(readCfPlan(noKey)).toMatchObject({ ok: false, field: 'cuts.1' });
    expect(readCfPlan({ ...p, cuts: p.cuts.map((c: any) => ({ ...c, product: 'none' })) })).toMatchObject({ ok: false, field: 'cuts.1' });
    expect(readCfPlan({ ...p, cuts: p.cuts.map((c: any, i: number) => (i === 1 ? { ...c, who: [] } : c)) })).toMatchObject({ ok: false, field: 'cuts.2' });
    expect(readCfPlan({ ...p, script: p.script.map((s: any, i: number) => (i === 0 ? { line: s.line, cut: s.cut } : s)) })).toMatchObject({ ok: false, field: 'script.1' });
    expect(castKey).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('T8b 미성년 뜻 판정 · 출연 대본 짜기', () => {
  const b = briefOf(['mikyung', 'haeun'], [], { event: { what: '겨울 행사', benefit: '', period: '이번 주말' } });
  const p = planOf(b, ['온겨울이에요', '엄마 이거 사 주세요', '함께해요']);
  const judge = (answer: string) => { ai.route = () => answer; return judgeCfMinorContent(p, b, { companyId: CO }); };
  it('아이 줄 권유 = 거절 · 어른 줄 = 셈하지 않음 · 몸 닿는 컷 = 거절', async () => {
    expect(await judge('{"promo":[2],"scene":[]}')).toMatchObject({ ok: false, code: 'CAST_MINOR_CONTENT', field: 'script.2' });
    expect(await judge('{"promo":[1,3],"scene":[]}')).toEqual({ ok: true });
    expect(await judge('{"promo":[],"scene":[3]}')).toMatchObject({ ok: false, code: 'CAST_MINOR_CONTENT', field: 'cuts.3' });
  });
  it('꼴 밖 · 번호 밖 · AI 오류 = 실패', async () => {
    expect(await judge('{"promo":"2","scene":[]}')).toMatchObject({ ok: false, code: 'CAST_MINOR_JUDGE_FAILED' });
    expect(await judge('{"promo":[9],"scene":[]}')).toMatchObject({ ok: false, code: 'CAST_MINOR_JUDGE_FAILED' });
    ai.route = () => { throw new Error('down'); };
    expect(await judgeCfMinorContent(p, b, { companyId: CO })).toMatchObject({ ok: false, code: 'CAST_MINOR_JUDGE_FAILED' });
  });
  it('자료 = 혜택 · 기간 · 행사 칸 값 + 아이 줄 번호(서버가 넣음)', async () => {
    await judge('{"promo":[],"scene":[]}');
    const m = JSON.parse(ai.calls[0].userMessage.replace(/^[^\n]*\n/, ''));
    expect([m.혜택, m.기간, m.행사, m.아이가말하는줄]).toEqual([null, '이번 주말', '겨울 행사', [2]]);
    expect(ai.calls[0].source).toBe('video-cf-minor-judge');
  });
  it('대본 짜기: 미성년 있음 = 뜻 판정 한 번(걸림 = 잠금 깃발) · 어른만 = 부르지 않음', async () => {
    const planAns = JSON.stringify({ script: ['온겨울이에요', '엄마 이거 사 주세요', '함께해요'], cuts: [1, 2, 3, 4].map(() => ({ action: '웃는다', left: '내린다', right: '내린다' })), concept: '겨울 나들이', place: '집 앞' });
    ai.route = (q) => (q.source === 'video-cf-minor-judge' ? '{"promo":[2],"scene":[]}' : planAns);
    const out = await planCf(b, { hasProduct: false, companyId: CO });
    expect(out.ok && out.flags.find((f) => f.code === 'CAST_MINOR_CONTENT')?.lock).toBe(true);
    expect(ai.calls.map((c) => c.source)).toEqual(['video-cf-plan', 'video-cf-minor-judge']);
    ai.calls = [];
    const adults = await planCf(briefOf(['doyun', 'jian'], []), { hasProduct: false, companyId: CO });
    expect(adults.ok && adults.plan.castKey).toMatch(/^[0-9a-f]{16}$/);
    expect(ai.calls.map((c) => c.source)).toEqual(['video-cf-plan']);
  });
});

describe('T9 출연 화면 판정', () => {
  const b = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }, { owner: 2, kind: 'wear' }]);
  const cast = b.cast!;
  const plan = planOf(b);
  const SC = [3.6, 7.2, 12.6];
  const answer = (c: CfCast, pl: CfPlan, scenes: number[], edit: (t: number, f: any) => void = () => undefined) => ({
    frames: Array.from({ length: 30 }, (_, n) => {
      const t = n * 0.5;
      const k = Math.min(scenes.filter((s) => s <= t).length, pl.cuts.length - 1);
      const who = pl.cuts[k].who!;
      const last = k === pl.cuts.length - 1;
      const items = c.products.flatMap((p, pi) => (p.owner === null ? (last ? [{ p: pi + 1, on: 0 }] : []) : who.includes(p.owner) ? [{ p: pi + 1, on: p.owner }] : []));
      const f = { i: n + 1, who: [...who], items, hits: [] as string[] };
      edit(t, f);
      return f;
    }),
  });
  const judge = (a: unknown, scenes = SC, c = cast, pl = plan) => judgeCfCastFrames(a, { frameCount: 30, plan: pl, cast: c, sceneTimes: scenes, durationSec: 15 });
  it('정상 = 통과', () => expect(judge(answer(cast, plan, SC))).toMatchObject({ ok: true }));
  it('A 혼자 컷에 B 만 · 모르는 얼굴 · 겹친 얼굴 = 탈락', () => {
    expect(judge(answer(cast, plan, SC, (t, f) => { if (t === 1) f.who = [2]; })).notes).toContain('1.0초 사람이 맞지 않음');
    expect(judge(answer(cast, plan, SC, (t, f) => { if (t === 1) f.who = [0]; })).ok).toBe(false);
    expect(judge(answer(cast, plan, SC, (t, f) => { if (t === 1) f.who = [1, 1]; })).ok).toBe(false);
  });
  it('짝 바뀜 · 컷 내내 안 보인 상품(입기 · 마지막 단체 컷) = 탈락', () => {
    expect(judge(answer(cast, plan, SC, (t, f) => { if (t === 9) f.items = [{ p: 1, on: 2 }, { p: 2, on: 1 }]; })).notes).toContain('9.0초 상품 짝이 바뀜');
    expect(judge(answer(cast, plan, SC, (t, f) => { if (t >= 3.6 && t < 7.2) f.items = []; })).notes).toContain('컷 2 상품 2 이 보이지 않음');
    expect(judge(answer(cast, plan, SC, (t, f) => { if (t >= 12.6) f.items = f.items.filter((x: any) => x.p !== 1); })).notes).toContain('컷 4 상품 1 이 보이지 않음');
  });
  it('미성년 contact = 경계 장이어도 탈락 · 어른 contact = 표시만', () => {
    const bm = briefOf(['mikyung', 'haeun'], []);
    const pm = planOf(bm);
    expect(judge(answer(bm.cast!, pm, SC, (t, f) => { if (t === 12.5) f.hits = ['contact']; }), SC, bm.cast!, pm)).toMatchObject({ ok: false });
    const adult = judge(answer(cast, plan, SC, (t, f) => { if (t === 13) f.hits = ['contact']; }));
    expect(adult.ok).toBe(true);
    expect(adult.notes).toContain('13.0초 몸이 닿음(표시)');
  });
  it('실제 장면 바뀜이 0.6초 늦음 = 실제 구간으로 나눔(정상 통과) · 장면 바뀜 수 틀림 = 컷 판정 건너뜀', () => {
    const late = [4.2, 7.8, 13.2];
    expect(judge(answer(cast, plan, late), late)).toMatchObject({ ok: true });
    expect(judge(answer(cast, plan, late), SC).ok).toBe(false);
    expect(judge(answer(cast, plan, [3.6, 7.2]), [3.6, 7.2])).toMatchObject({ ok: true });
  });
  it('마지막 장면 바뀜 14.4초 = 마지막 컷 0장 = 탈락 · 꼴 틀림 · 빠진 장 = 탈락', () => {
    const sc = [3.6, 7.2, 14.4];
    expect(judge(answer(cast, plan, sc), sc).notes).toContain('컷 4 을 확인하지 못함');
    expect(judge({ frames: 'x' }).ok).toBe(false);
    expect(judge({ frames: answer(cast, plan, SC).frames.slice(1) }).ok).toBe(false);
    expect(judge({ frames: answer(cast, plan, SC, (t, f) => { if (t === 0) f.hits = ['ghost']; }).frames }).ok).toBe(false);
  });
});

// ── 사진 읽기 · 사진 문 · 접수 입구(임시 폴더 · AI 대역) ──────────────────────

const photo = (seed: string) => writeTempBuffer(CO, Buffer.from(`img-${seed}`), { kind: 'source', ext: 'jpg', mime: 'image/jpeg', width: null, height: null });
const ANS: Record<string, unknown> = {};
const readAns = (seed: string, over: Record<string, unknown> = {}) => { ANS[Buffer.from(`img-${seed}`).toString('base64')] = { face: false, exposed: false, kind: 'outer', wearer: 'any', length: 'long', noun: `${seed} coat`, look: `a plain ${seed} coat with no label`, ...over }; };
const photoAi = (extra?: (q: any) => string | undefined) => { ai.route = (q) => extra?.(q) ?? JSON.stringify(ANS[q.images?.[0]?.data] ?? null); };

describe('T10 사진 읽기 답', () => {
  it('답 꼴: 닫힌 칸의 표 밖 값 · 영어 이름 없음 = 실패', () => {
    const ok = { face: false, exposed: false, kind: 'outer', wearer: 'man', length: 'long', noun: 'navy parka', look: 'a long navy hooded parka with no label' };
    expect(cfPhotoReadOf(ok)).toEqual(ok);
    for (const bad of [{ kind: 'shirt' }, { wearer: 'dog' }, { face: 'no' }, { exposed: undefined }, { exposed: 'no' }, { noun: '패딩' }, { noun: undefined }]) expect(cfPhotoReadOf({ ...ok, ...bad })).toBeNull();
  });
  it('★ 1227 설명 = 다듬어 받음(길이 · 숫자 · 한글 · 따옴표 · 혜택 말 때문에 사진을 버리지 않음 · Harold 실물 둘)', () => {
    const ok = { face: false, exposed: false, kind: 'top', wearer: 'man', length: 'long', noun: 'brown striped shirt', look: '' };
    const real = [
      'A long-sleeved button-down dress shirt in crisp cotton poplin with narrow dark brown and white vertical stripes, a button-down collar, a front placket with round white buttons, buttoned barrel cuffs, a small embroidered emblem on the chest and a woven neck label, all plain and unprinted.',
      'A long-sleeved button-down dress shirt in crisp cotton poplin with thin dark brown and white vertical stripes, a button-down collar, buttoned cuffs, and a small embroidered emblem on the chest, with the brand label plain and unprinted.',
    ];
    for (const look of real) {
      expect(look.length).toBeGreaterThan(200);
      const r = cfPhotoReadOf({ ...ok, look })!;
      expect(r).toMatchObject({ face: false, kind: 'top', noun: 'brown striped shirt' });
      expect(r.look.length).toBeLessThanOrEqual(200);
      expect(r.look.startsWith('A long-sleeved button-down dress shirt in crisp cotton poplin')).toBe(true);
      expect(r.look).toMatch(/(cuffs|on the chest)$/);   // 마디 끝에서 자름(낱말 가운데 0)
    }
    const look = (v: unknown) => cfPhotoReadOf({ ...ok, look: v })!.look;
    expect(look('a wool coat, 2 pockets, a "BEANPOLE" patch, 남색, 50% off, plain and unprinted.')).toBe('a wool coat, plain and unprinted');
    for (const v of ['a 2 pocket coat', '남색 코트', '', undefined, 7]) expect(look(v)).toBe('a brown striped shirt');
    const long = look(`a ${'very '.repeat(60)}long coat`);
    expect(long.length).toBeLessThanOrEqual(200);
    expect(long).toMatch(/^a very .*very$/);
    const noun = (v: unknown) => cfPhotoReadOf({ ...ok, noun: v })?.noun;
    expect(noun('Navy Parka')).toBe('navy parka');
    expect(noun('Black & White Striped Shirt.')).toBe('black white striped shirt');
    expect(noun('dark chocolate brown and ivory vertical striped cotton shirt')).toBe('ivory vertical striped cotton shirt');
    expect(noun("a men's t-shirt")).toBe('mens t-shirt');
  });
  it('★ 1227 얼굴 · 노출 판정은 설명이 엉켜도 그대로 막음', async () => {
    const [f, x] = ['long-face', 'long-exp'].map(photo);
    readAns('long-face', { face: true, look: `a coat, ${'with a wide collar, '.repeat(20)}2 pockets` }); readAns('long-exp', { exposed: true, look: '코트 50% 할인' });
    photoAi();
    const one = readCfBrief({ ...briefRaw([], []), cast: undefined });
    if (!one.ok) throw new Error('one');
    expect(await cfPhotoGate(CO, [f], one.value)).toMatchObject({ ok: false, code: 'PRODUCT_FACE' });
    expect(await cfPhotoGate(CO, [x], one.value)).toMatchObject({ ok: false, code: 'PRODUCT_EXPOSED' });
  });
  it('★ 1227 꼴 밖 답 = 한 번 더 읽음(두 번째가 맞으면 통과 · 둘 다 틀리면 실패) · AI 오류 = 다시 부르지 않음', async () => {
    const id = photo('again');
    readAns('again');
    let n = 0;
    ai.route = (q) => (n++ ? JSON.stringify(ANS[q.images[0].data]) : 'not json');
    expect(await readCfPhoto(CO, id)).toMatchObject({ ok: true, read: { noun: 'again coat' } });
    expect(n).toBe(2);
    n = 0;
    ai.route = () => { n++; return '{}'; };
    expect(await readCfPhoto(CO, photo('again2'))).toEqual({ ok: false, gone: false });
    expect(n).toBe(2);
    n = 0;
    ai.route = () => { n++; throw new Error('down'); };
    expect(await readCfPhoto(CO, photo('again3'))).toEqual({ ok: false, gone: false });
    expect(n).toBe(1);
  });
  it('★ 1227 같은 사진을 동시에 물음(올린 즉시 확인 + 접수 문) = AI 한 번 · 같은 답 · 끝나면 다시 물을 수 있음', async () => {
    const id = photo('both');
    readAns('both');
    let n = 0;
    ai.route = async (q) => { n++; await new Promise((r) => setTimeout(r, 30)); return JSON.stringify(ANS[q.images[0].data]); };
    const one = readCfBrief({ ...briefRaw([], []), cast: undefined });
    if (!one.ok) throw new Error('one');
    const [a, b] = await Promise.all([cfReadPhotos(CO, [id], ['doyun'], []), cfPhotoGate(CO, [id], one.value)]);
    expect([a.photos[0].block, b.ok, n]).toEqual([null, true, 1]);
    const bad = photo('both2');
    ai.route = () => { n++; throw new Error('down'); };
    expect(await readCfPhoto(CO, bad)).toEqual({ ok: false, gone: false });
    readAns('both2'); photoAi();
    expect(await readCfPhoto(CO, bad)).toMatchObject({ ok: true });
  });
  it('★ 1227 AI 에 보내는 사진 = 상한 안이면 원본 그대로 · 길거나 큰 화면 캡처 = 줄인 JPEG', async () => {
    const make = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#aa7744' } }).png().toBuffer();
    const small = await make(896, 1244);
    expect(await cfAiPhoto(small, 'image/png')).toEqual({ mime: 'image/png', buf: small });
    const tall = await cfAiPhoto(await make(800, 9000), 'image/png');
    expect(tall.mime).toBe('image/jpeg');
    expect(await sharp(tall.buf).metadata()).toMatchObject({ format: 'jpeg', height: 2000 });
    const noise = await sharp(crypto.randomBytes(1400 * 1400 * 3), { raw: { width: 1400, height: 1400, channels: 3 } }).png().toBuffer();
    expect(noise.length).toBeGreaterThan(3.5 * 1024 * 1024);
    expect((await cfAiPhoto(noise, 'image/png')).buf.length).toBeLessThanOrEqual(3.5 * 1024 * 1024);
    const dense = await sharp(crypto.randomBytes(2560 * 2560 * 3), { raw: { width: 2560, height: 2560, channels: 3 } }).jpeg({ quality: 80 }).toBuffer();   // 가장 큰 경우(무늬가 아니라 잡음)
    expect((await cfAiPhoto(dense, 'image/jpeg')).buf.length).toBeLessThanOrEqual(3.5 * 1024 * 1024);
    const junk = Buffer.from('img-x');
    expect(await cfAiPhoto(junk, 'image/jpeg')).toEqual({ mime: 'image/jpeg', buf: junk });
  });
  it('같은 지문 = 다시 읽지 않음 · 지문 다름 = 다시 읽음 · 사이드카(createdAt) 그대로 · 실패 = 알림 묶음', async () => {
    const id = photo('ten');
    readAns('ten');
    photoAi();
    const meta0 = readTempMeta(CO, id);
    expect(await readCfPhoto(CO, id)).toMatchObject({ ok: true, read: { noun: 'ten coat' } });
    expect(await readCfPhoto(CO, id)).toMatchObject({ ok: true });
    expect(ai.calls).toHaveLength(1);
    expect(readTempMeta(CO, id)).toEqual(meta0);
    fs.writeFileSync(findTempFile(CO, id)!.absPath, Buffer.from('img-tenb'));
    readAns('tenb', { noun: 'other coat' });
    expect(await readCfPhoto(CO, id)).toMatchObject({ ok: true, read: { noun: 'other coat' } });
    expect(ai.calls).toHaveLength(2);
    const bad = photo('tenbad');
    ai.route = () => 'not json';
    expect(await readCfPhoto(CO, bad)).toEqual({ ok: false, gone: false });
    expect(alerts.at(-1)).toMatchObject({ pass: 'video-cf-photo' });
    expect(await readCfPhoto(CO, crypto.randomUUID())).toEqual({ ok: false, gone: true });
  });
});

describe('T11 사진 문 · 사진 읽기 답(화면)', () => {
  it('얼굴 · 미성년 × 수영복(함께 보여 주기 포함) · 한 명 미성년 × 속옷 · 읽기 실패 · 없음 · 같은 상품', async () => {
    const [a, f, s, u] = ['g-a', 'g-face', 'g-swim', 'g-under'].map(photo);
    readAns('g-a'); readAns('g-face', { face: true }); readAns('g-swim', { kind: 'swim' }); readAns('g-under', { kind: 'under' });
    photoAi();
    const fam2 = briefOf(['mikyung', 'haeun'], [{ owner: 1, kind: 'wear' }, { owner: null, kind: 'hold' }]);
    expect(await cfPhotoGate(CO, [a, f], fam2)).toMatchObject({ ok: false, code: 'PRODUCT_FACE', status: 400 });
    expect(await cfPhotoGate(CO, [a, s], fam2)).toMatchObject({ ok: false, code: 'CAST_MINOR_WEAR' });
    const kidOne = readCfBrief({ ...briefRaw([], []), cast: undefined, model: 'haeun' });
    if (!kidOne.ok) throw new Error('kid');
    expect(await cfPhotoGate(CO, [u], kidOne.value)).toMatchObject({ ok: false, code: 'CAST_MINOR_WEAR' });
    const adults = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }, { owner: 2, kind: 'wear' }]);
    expect(await cfPhotoGate(CO, [a, s], adults)).toMatchObject({ ok: true });
    expect(await cfPhotoGate(CO, [a, a], adults)).toMatchObject({ ok: false, code: 'CAST_SAME_NOUN' });
    expect(await cfPhotoGate(CO, [a, crypto.randomUUID()], adults)).toMatchObject({ ok: false, code: 'PRODUCT_GONE', status: 404 });
    ai.route = () => '{}';
    expect(await cfPhotoGate(CO, [photo('g-new')], adults)).toMatchObject({ ok: false, code: 'PRODUCT_READ_FAILED' });
  });
  it('화면 답: 사진마다 block · 짝 먼저 채우기 · 같은 상품 깃발', async () => {
    const [a, b, s] = ['r-a', 'r-b', 'r-s'].map(photo);
    readAns('r-a', { wearer: 'woman' }); readAns('r-b', { wearer: 'kid', noun: 'r-a coat' }); readAns('r-s', { kind: 'swim', wearer: 'kid' });
    photoAi();
    const out = await cfReadPhotos(CO, [a, b, s], ['mikyung', 'haeun'], []);
    expect(out.photos.map((p) => p.block?.code ?? null)).toEqual([null, null, 'CAST_MINOR_WEAR']);
    expect(out.pairs.map((p) => [p.tempId, p.owner])).toEqual([[a, 1], [b, 2]]);
    expect(out.flags.map((x) => x.code)).toEqual(['CAST_SAME_NOUN']);
    expect((await cfReadPhotos(CO, [a], undefined, undefined)).pairs).toEqual([]);
  });
});

describe('T21 노출 사진(1221 · 노출만 막고 정상 사진은 그대로)', () => {
  it('노출 = 사진 문 · 화면 답 모두 PRODUCT_EXPOSED · 한 명 · 여럿 · 얼굴보다 먼저', async () => {
    const [a, x, xf] = ['e-a', 'e-x', 'e-xf'].map(photo);
    readAns('e-a'); readAns('e-x', { exposed: true }); readAns('e-xf', { exposed: true, face: true });
    photoAi();
    const adults = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }, { owner: 2, kind: 'wear' }]);
    expect(await cfPhotoGate(CO, [a, x], adults)).toMatchObject({ ok: false, code: 'PRODUCT_EXPOSED', status: 400 });
    expect(await cfPhotoGate(CO, [a, xf], adults)).toMatchObject({ ok: false, code: 'PRODUCT_EXPOSED' });
    const one = readCfBrief({ ...briefRaw([], []), cast: undefined });
    if (!one.ok) throw new Error('one');
    expect(await cfPhotoGate(CO, [x], one.value)).toMatchObject({ ok: false, code: 'PRODUCT_EXPOSED' });
    expect((await cfReadPhotos(CO, [a, x], ['doyun', 'jian'], [])).photos.map((p) => p.block?.code ?? null)).toEqual([null, 'PRODUCT_EXPOSED']);
  });
  it('정상 사진 = 그대로 통과(어른 영상 · 수영복 · 속옷 · 잠옷 착용 사진 = exposed false)', async () => {
    const [s, u, sl] = ['e-swim', 'e-under', 'e-sleep'].map(photo);
    readAns('e-swim', { kind: 'swim', wearer: 'woman' }); readAns('e-under', { kind: 'under', wearer: 'woman' }); readAns('e-sleep', { kind: 'sleep', wearer: 'woman' });
    photoAi();
    const one = readCfBrief({ ...briefRaw([], []), cast: undefined });
    if (!one.ok) throw new Error('one');
    for (const id of [s, u, sl]) expect(await cfPhotoGate(CO, [id], one.value)).toMatchObject({ ok: true });
    const adults = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }, { owner: 2, kind: 'wear' }]);
    expect(await cfPhotoGate(CO, [s, u], adults)).toMatchObject({ ok: true });
    expect((await cfReadPhotos(CO, [s, u], ['doyun', 'jian'], [])).photos.map((p) => p.block?.code ?? null)).toEqual([null, null]);
  });
  it('옛 판(v2) 답 보관본 = exposed 칸이 없던 답이라 다시 읽음', async () => {
    const id = photo('v2old');
    readAns('v2old', { noun: 'grey wool coat', look: 'a plain grey wool coat with no label' });
    photoAi();
    const abs = findTempFile(CO, id)!.absPath;
    const sha = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
    fs.writeFileSync(path.join(path.dirname(abs), `${id}.cfread.json`), JSON.stringify({ v: 2, sha256: sha, face: false, kind: 'outer', wearer: 'any', length: 'long', noun: 'grey wool coat', look: 'a plain grey wool coat with no label' }));
    expect(await readCfPhoto(CO, id)).toMatchObject({ ok: true, read: { exposed: false } });
    expect(ai.calls).toHaveLength(1);
  });
});

describe('T19 Codex 구현 1R 회귀(술 사진 · 옛 답 보관본 · 허리 아래 상품 · 네 번째 부르는 말)', () => {
  it('#1 미성년 × 술 사진 = 여럿 · 한 명 모두 거절 · 어른만 = 통과 · 화면 답에도 block', async () => {
    const [a, w] = ['k-a', 'k-wine'].map(photo);
    readAns('k-a'); readAns('k-wine', { kind: 'liquor', noun: 'red wine gift set', look: 'a plain red wine bottle gift set with no label' });
    photoAi();
    const fam2 = briefOf(['mikyung', 'haeun'], [{ owner: 1, kind: 'wear' }, { owner: null, kind: 'hold' }]);
    expect(await cfPhotoGate(CO, [a, w], fam2)).toMatchObject({ ok: false, code: 'CAST_MINOR_WEAR' });
    const kidOne = readCfBrief({ ...briefRaw([], []), cast: undefined, model: 'jiho' });
    if (!kidOne.ok) throw new Error('kid');
    expect(await cfPhotoGate(CO, [w], kidOne.value)).toMatchObject({ ok: false, code: 'CAST_MINOR_WEAR' });
    const adults = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }, { owner: 2, kind: 'hold' }]);
    expect(await cfPhotoGate(CO, [a, w], adults)).toMatchObject({ ok: true });
    expect((await cfReadPhotos(CO, [a, w], ['mikyung', 'haeun'], [])).photos.map((p) => p.block?.code ?? null)).toEqual([null, 'CAST_MINOR_WEAR']);
  });
  it('#1 옛 판(v1) 답 보관본 = 술 종류가 없던 답이라 다시 읽음', async () => {
    const id = photo('v1old');
    readAns('v1old', { kind: 'liquor', noun: 'green soju bottle', look: 'a plain green glass bottle with no label' });
    photoAi();
    const abs = findTempFile(CO, id)!.absPath;
    const sha = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
    fs.writeFileSync(path.join(path.dirname(abs), `${id}.cfread.json`), JSON.stringify({ v: 1, sha256: sha, face: false, kind: 'food', wearer: 'any', length: 'none', noun: 'green bottle', look: 'a plain green glass bottle with no label' }));
    expect(await readCfPhoto(CO, id)).toMatchObject({ ok: true, read: { kind: 'liquor' } });
    expect(ai.calls).toHaveLength(1);
  });
  it('#3 신발 · 하의 = 허리 위 · 가슴 위 컷에서는 안 셈 · 마지막 전신 컷에서는 셈', () => {
    const b = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }, { owner: 2, kind: 'wear' }]);
    const cast = withCfReads(b, [READ('black leather boots', 'shoes'), READ('camel wool coat')]).cast!;
    const plan = planOf(b);
    const SC = [3.6, 7.2, 12.6];
    const frames = (dropLastShoes: boolean) => ({
      frames: Array.from({ length: 30 }, (_, n) => {
        const t = n * 0.5;
        const k = Math.min(SC.filter((s) => s <= t).length, plan.cuts.length - 1);
        const cut = plan.cuts[k];
        const items = cast.products.flatMap((p, pi) => (p.owner !== null && cut.who!.includes(p.owner) && (cut.shot === 'full' ? !(dropLastShoes && pi === 0) : pi !== 0) ? [{ p: pi + 1, on: p.owner }] : []));
        return { i: n + 1, who: [...cut.who!], items, hits: [] };
      }),
    });
    const judge = (a: unknown) => judgeCfCastFrames(a, { frameCount: 30, plan, cast, sceneTimes: SC, durationSec: 15 });
    expect(judge(frames(false))).toMatchObject({ ok: true });
    expect(judge(frames(true)).notes).toContain('컷 4 상품 1 이 보이지 않음');
  });
  it('#8 출연 시안 판정 = 시안 + 자기 brief 의 cast 일 때만 · 다리 답 · 화면 줄이 같은 값', () => {
    const fam = famBrief();
    expect(isCastDraft({ stage: 'draft', brief: fam } as any)).toBe(true);
    expect(isCastDraft({ stage: 'final', brief: fam } as any)).toBe(false);
    expect(isCastDraft({ stage: 'draft', brief: { ...fam, cast: undefined } } as any)).toBe(false);
    expect(isCastDraft({ stage: 'draft', brief: null } as any)).toBe(false);
  });
  it('#7 같은 성별 어른 넷 = 기본 부르는 말이 겹치지 않고 그대로 접수 · 셋까지 기본값은 그대로', () => {
    const women = ['ms-hanjul', 'jian', 'yujin', 'boram'];
    expect(cfDefaultCalls(women.map(M))).toEqual(['woman', 'mother', 'grandmother', 'female_friend']);
    expect(readCfCast({ people: women.map((model) => ({ model })), products: [] }, { industry: 'fashion', recipeIndustry: null, hasPromo: false })).toMatchObject({ ok: true });
    expect(cfDefaultCalls(['doyun', 'taehyun', 'junseo'].map(M))).toEqual(['man', 'father', 'grandfather']);
  });
});

describe('T12 다시 만들기 사진 되살리기', () => {
  const rows = new Map<string, any>();
  beforeEach(() => { rows.clear(); db.route = (sql, params) => (/SELECT \* FROM ai_video_jobs WHERE id = \$1 AND company_id = \$2/.test(sql) ? { rows: rows.has(params[0]) && params[1] === CO ? [rows.get(params[0])] : [] } : undefined); });
  const job = (over: Record<string, unknown>) => { const id = crypto.randomUUID(); rows.set(id, { id, company_id: CO, stage: 'draft', parent_id: null, brief: null, submit_check: null, ...over }); return id; };
  const files = (id: string, names: string[]) => { fs.mkdirSync(jobDir(CO, id), { recursive: true }); names.forEach((n) => fs.writeFileSync(path.join(jobDir(CO, id), n), Buffer.from(`job-${n}`))); };
  const bytesOf = (tempId: string) => fs.readFileSync(findTempFile(CO, tempId)!.absPath).toString();
  it('한 명 · 출연(사진 순서) · 완성 = 부모 사진', async () => {
    const one = job({ brief: { photoCount: 1 } });
    files(one, ['product.jpg']);
    const r1 = await reuseVideoJob(CO, one);
    expect(r1.photos.map((p) => bytesOf(p.tempId))).toEqual(['job-product.jpg']);
    const cast = job({ brief: { photoCount: 3, cast: { people: [{}, {}], products: [] } } });
    files(cast, ['product-1.jpg', 'product-2.png', 'product-3.jpg']);
    expect((await reuseVideoJob(CO, cast)).photos.map((p) => bytesOf(p.tempId))).toEqual(['job-product-1.jpg', 'job-product-2.png', 'job-product-3.jpg']);
    const fin = job({ stage: 'final', parent_id: cast });
    expect((await reuseVideoJob(CO, fin)).photos).toHaveLength(3);
  });
  it('photoCount 0 = 사진 없음 · 옛 일 폴더 없음 + 본문 그림 2 = 410 + brief · 근거 없음 = photosUnknown · 남의 일 = 404', async () => {
    expect(await reuseVideoJob(CO, job({ brief: { photoCount: 0 } }))).toEqual({ photos: [], brief: { photoCount: 0 } });
    const old = job({ brief: { brand: '가' }, submit_check: { body: { image_urls: ['sheet', 'product'] } } });
    await expect(reuseVideoJob(CO, old)).rejects.toMatchObject({ status: 410, code: 'PRODUCT_EXPIRED' });
    expect(await reuseVideoJob(CO, job({ brief: { brand: '가' } }))).toMatchObject({ photos: [], photosUnknown: true });
    expect(await reuseVideoJob(CO, job({ brief: { brand: '가' }, submit_check: { body: { image_urls: ['sheet'] } } }))).toEqual({ photos: [], brief: { brand: '가' } });
    await expect(reuseVideoJob(CO, crypto.randomUUID())).rejects.toMatchObject({ status: 404 });
  });
});

describe('T16 접수 입구 admitCfDraft', () => {
  let inserts: any[][];
  let committed: { id: string; company_id: string } | null;
  beforeEach(() => {
    inserts = []; committed = null;
    db.route = (sql, params) => {
      if (/FROM ai_video_jobs WHERE attempt_key = \$1/.test(sql)) return { rows: committed ? [committed] : [] };
      if (/INSERT INTO ai_video_jobs/.test(sql)) { inserts.push(params); committed = { id: params[0], company_id: params[1] }; }
      return undefined;
    };
  });
  const castInput = (ids: string[], key = crypto.randomUUID()) => ({
    companyId: CO, userId: null, attemptKey: key, productTempIds: ids,
    brief: briefRaw(['doyun', 'jian'], [{ owner: 1, kind: 'wear', read: { noun: 'hack', look: 'x', kind: 'swim', length: 'none' } }, { owner: 2, kind: 'wear' }]),
    plan: planOf(briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }, { owner: 2, kind: 'wear' }])),
  });
  it('출연 = 서버 사진 읽기 답이 저장 brief 에 · 화면 read 버림 · photoCount · 사진 product-1 · 2', async () => {
    const ids = ['aa', 'ab'].map(photo);
    readAns('aa'); readAns('ab');
    photoAi();
    const r = await admitCfDraft(castInput(ids));
    const saved = JSON.parse(inserts[0][6]);
    expect(saved.cast.products.map((p: any) => p.read.noun)).toEqual(['aa coat', 'ab coat']);
    expect(saved.photoCount).toBe(2);
    expect(fs.readdirSync(jobDir(CO, r.jobId)).sort()).toEqual(['product-1.jpg', 'product-2.jpg']);
  });
  it('한 명 = 읽기 답 안 붙음 · photoCount 1 · product.jpg · 사진 둘 = 거절', async () => {
    const id = photo('one');
    readAns('one');
    photoAi();
    const one = { ...briefRaw([], []), cast: undefined };
    const plan = readCfPlan({ concept: '가', outfit: '니트', place: '집', notNumbers: [], script: [{ line: '가나다', cut: 1 }, { line: '가나다', cut: 2 }, { line: '가나다', cut: 3 }], cuts: [[0, 3.6, 1], [3.6, 7.8, 2], [7.8, 12.6, 3], [12.6, 15, null]].map(([t0, t1, speaks]) => ({ t0, t1, shot: 'chest', pov: 'static', action: '웃는다', left: '내린다', right: '든다', product: 'right', speaks })) });
    if (!plan.ok) throw new Error(plan.message);
    const r = await admitCfDraft({ companyId: CO, userId: null, attemptKey: crypto.randomUUID(), brief: one, plan: plan.value, productTempIds: [id] });
    const saved = JSON.parse(inserts[0][6]);
    expect([saved.cast, saved.photoCount]).toEqual([undefined, 1]);
    expect(fs.readdirSync(jobDir(CO, r.jobId))).toEqual(['product.jpg']);
    committed = null;
    await expect(admitCfDraft({ companyId: CO, userId: null, attemptKey: crypto.randomUUID(), brief: one, plan: plan.value, productTempIds: [id, id] })).rejects.toMatchObject({ code: 'BAD_INPUT' });
  });
  it('사진 수 ≠ 출연 상품 수 · 사진 문 거절 = 차감 0 · 접수 0', async () => {
    const id = photo('ma');
    readAns('ma', { face: true }); readAns('mb');
    photoAi();
    await expect(admitCfDraft(castInput([id]))).rejects.toMatchObject({ code: 'BAD_INPUT' });
    await expect(admitCfDraft(castInput([id, photo('mb')]))).rejects.toMatchObject({ code: 'PRODUCT_FACE' });
    expect(credit.check).toEqual([]);
    expect(inserts).toEqual([]);
  });
  it('같은 시도 키: 처리 중 = 같은 처리(AI 한 벌) · 끝난 뒤 = 그 일(임시 사진이 지워져도 · 판정 0)', async () => {
    const ids = ['sa', 'sb'].map(photo);
    readAns('sa'); readAns('sb');
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    ai.route = async (q) => { await gate; return JSON.stringify(ANS[q.images[0].data]); };
    const input = castInput(ids);
    const p1 = admitCfDraft(input);
    const p2 = admitCfDraft(input);
    open();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r2).toBe(r1);
    expect(ai.calls).toHaveLength(2);
    expect(inserts).toHaveLength(1);
    ids.forEach((id) => fs.rmSync(findTempFile(CO, id)!.absPath));
    const r3 = await admitCfDraft(input);
    expect(r3).toEqual({ jobId: r1.jobId, existing: true });
    expect(ai.calls).toHaveLength(2);
  });
});

describe('T18 옛 판 문 · 견적 form', () => {
  it('cast 자리 = 옛 다섯 값 밖(옛 readCfPlan 이 거절) · form.cut.products 다섯 값 그대로 · form.cast 한도', () => {
    expect((CF_PRODUCT_SPOTS as readonly string[]).includes(CF_CAST_SPOT)).toBe(false);
    const plan = planOf(famBrief());
    expect(plan.cuts.every((c) => c.product === CF_CAST_SPOT)).toBe(true);
    const form = cfFormOf();
    expect(form.cut.products).toEqual(['left', 'right', 'counter', 'worn', 'none']);
    expect(form.cast.limits).toEqual(CF_CAST_LIMITS);
    expect(form.cast.spotLabel).toBe('출연 짝대로');
    expect(Object.keys(form.cast.callOrder)).not.toContain('sera');
  });
});

describe('writeCfCastPrompt(글 AI 대역)', () => {
  it('읽기 답 없는 상품 = 실패 · 정상 = 조립 · 대조 통과 · 그림 0', async () => {
    const brief = famBrief();
    const plan = planOf(brief);
    expect(await writeCfCastPrompt({ plan, brief, companyId: CO })).toMatchObject({ ok: false });
    const p = parts4(plan);
    ai.route = () => JSON.stringify({ style: p.style, narrative: p.narrative, static: p.static, cuts: p.cuts });
    const out = await writeCfCastPrompt({ plan, brief: withCfReads(brief, FOUR), companyId: CO });
    expect(out.ok).toBe(true);
    expect(ai.calls[0].images).toBeUndefined();
    expect(ai.calls[0].source).toBe('video-cf-prompt');
  });
});
