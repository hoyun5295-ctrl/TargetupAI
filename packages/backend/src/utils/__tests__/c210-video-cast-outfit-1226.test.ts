// replaces: none
/**
 * ★ 1226 C210 영상 출연 = 상품 칸 하나 · 옷은 AI 가 정함(설계서 docs/2026-12-26-c210-video-cast-outfit-design.md §5 T2 ~ T8)
 *   T1(옷 칸 없는 출연 = 글자 그대로) = c210-cast-golden-1226.test.ts · T9 실 PG = c197-video-cast-1220.pg.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import crypto from 'crypto';

const BASE = vi.hoisted(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('path').join(require('os').tmpdir(), `c210-cast-${process.pid}`);
  process.env.VIDEO_CF_PATH = require('path').join(p, 'jobs');
  process.env.STUDIO_TEMP_PATH = require('path').join(p, 'temp');
  return p as string;
});
vi.mock('../brand-voice-prompt', () => ({ composeVoicePrompt: async (i: any) => ({ system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }) }));
const db = vi.hoisted(() => ({ log: [] as string[] }));
vi.mock('../../config/database', () => {
  const q = async (sql: string) => { db.log.push(sql); return { rows: [] }; };
  return { query: q, pool: { connect: async () => ({ query: q, release: () => undefined }) } };
});
const credit = vi.hoisted(() => ({ n: 0 }));
vi.mock('../ai-credit', () => ({ checkCredit: async () => { credit.n++; }, settleCreditInTx: async () => { credit.n++; return 'deducted'; }, InsufficientCreditError: class extends Error {} }));
vi.mock('../video-cf-tools', async (orig) => ({ ...(await orig() as any), cfAssetOk: () => true }));
const ai = vi.hoisted(() => ({ calls: [] as any[], route: ((_p: any): string => { throw new Error('AI 대역 없음'); }) }));
vi.mock('../../services/ai', async (orig) => ({ ...(await orig() as any), callAIWithFallback: async (p: any) => { ai.calls.push(p); return ai.route(p); } }));
vi.mock('../system-alert', async (orig) => ({ ...(await orig() as any), alertPassFailures: async () => 0 }));

import { readCfBrief, readCfPlan, cfFlagsOf, planCf, judgeCfOutfits, buildCfCastPrompt, checkCfCastPromptParts, writeCfCastPrompt, type CfBrief, type CfCastPromptParts, type CfPlan } from '../video-cf';
import {
  CF_CAST_OUTFIT_EACH, CF_OUTFIT_WHY, assembleCastPlan, castFrame, cfCastModels, cfOutfitFlags, cfOutfitScope, cfOutfitVerdict, cfWornKind, suggestCfPairs, withCfReads, type CfPhotoRead,
} from '../video-cf-cast';
import { findCfModel } from '../video-cf-models';
import { cfCastReads, cfReadPhotos } from '../video-cf-photo';
import { admitCfDraft } from '../video-cf-jobs';
import { writeTempBuffer } from '../image-studio';

afterAll(() => fs.rmSync(BASE, { recursive: true, force: true }));
beforeEach(() => { db.log = []; credit.n = 0; ai.calls = []; ai.route = () => { throw new Error('AI 대역 없음'); }; });

const CO = '11111111-1111-4111-8111-111111111111';
type P = { owner: number | null; kind: 'wear' | 'hold' };
const raw = (people: string[], products: P[], over: Record<string, unknown> = {}) => ({
  brand: '온겨울', industry: 'fashion', product: { name: '겨울 상품', use: '' }, event: { what: '', benefit: '', period: '' }, message: '겨울 상품 소개', tone: '', place: '',
  cast: { people: people.map((model) => ({ model })), products }, ...over,
});
const READ = (kind: CfPhotoRead['kind'], noun: string, look = `a plain ${noun} with no label`): CfPhotoRead => ({ noun, look, kind, length: 'long' });
const briefOf = (people: string[], products: P[], reads: CfPhotoRead[] | null, over: Record<string, unknown> = {}): CfBrief => {
  const r = readCfBrief(raw(people, products, over));
  if (!r.ok) throw new Error(`${r.field} ${r.message}`);
  return reads ? withCfReads(r.value, reads) : r.value;
};
const LINES = ['온겨울이에요', '함께 걸어요', '오늘도 좋아요', '우리 같이 가요'];
const planOf = (brief: CfBrief, texts?: string[]): CfPlan => {
  const frame = castFrame(cfCastModels(brief.cast!));
  const r = readCfPlan(assembleCastPlan(frame, { concept: '겨울 나들이', place: '집 앞', script: frame.lines.map((_, k) => LINES[k]), cuts: frame.cuts.map(() => ({ action: '웃는다', left: '내린다', right: '내린다' })) }, brief.cast!, {},
    texts?.map((text, i) => ({ on: cfWornKind(brief.cast!, i + 1), text }))));
  if (!r.ok) throw new Error(`${r.field} ${r.message}`);
  return r.value;
};
const parts = (plan: CfPlan, outfits?: string[], surface = 'the low oak bench'): CfCastPromptParts => ({
  style: 'bright daylight look.', narrative: 'in a bright hall they step out together', static: 'a bright hall with plain walls and no other people.', surface,
  cuts: plan.cuts.map((c) => ({ t0: c.t0, t1: c.t1, action: 'smiles at the camera' })), ...(outfits ? { outfits } : {}),
});
/** 대본 AI 대역 — 옷은 부르는 쪽이 줌 · 판정 AI = verdict */
const planAI = (outfits: unknown, verdict: string | (() => string) = '{"bad":[]}') => (p: any): string => {
  if (p.source === 'video-cf-outfit-judge') return typeof verdict === 'string' ? verdict : verdict();
  if (p.source === 'video-cf-minor-judge') return '{"promo":[],"scene":[]}';
  const m = JSON.parse(p.userMessage.replace(/^[^\n]*\n/, ''));
  return JSON.stringify({ concept: '겨울 나들이', place: '집 앞', palette: '크림 · 네이비', script: m.틀.줄.map((_: unknown, i: number) => LINES[i]), cuts: m.틀.컷.map(() => ({ action: '웃는다', left: '내린다', right: '내린다' })), outfits });
};
const dressPlan = (brief: CfBrief) => planCf(brief, { hasProduct: brief.cast!.products.length > 0, companyId: CO, dress: true });
const matOf = (source: string) => JSON.parse(ai.calls.find((c) => c.source === source).userMessage.replace(/^[^\n]*\n/, ''));

const HOLD2 = () => briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'hold' }], [READ('cosmetic', 'glass serum bottle', 'a small amber bottle')]);

describe('T2 옷까지 짜기', () => {
  it('드는 상품만 · 상품 없음 = 사람마다 한 벌 · 의상이 틀이라는 문장 0 · 계절 · 생김새 · 정할옷이 자료에', async () => {
    ai.route = planAI(['차콜 코트와 크림 니트, 회색 슬랙스', '베이지 니트 원피스와 갈색 부츠']);
    const r = await dressPlan(HOLD2());
    if (!r.ok) throw new Error(r.message);
    expect(r.plan.outfits).toEqual([{ on: null, text: '차콜 코트와 크림 니트, 회색 슬랙스' }, { on: null, text: '베이지 니트 원피스와 갈색 부츠' }]);
    expect(r.plan.outfit).toBe(CF_CAST_OUTFIT_EACH);
    expect(r.flags.filter((f) => f.lock)).toEqual([]);
    const sys = ai.calls[0].system as string;
    expect(sys).toContain('[옷] 먼저 palette');
    expect(sys).toContain('말하는 사람)은 자료의 「틀」');
    expect(sys).not.toMatch(/· 의상|동작에 의상을 새로/);
    const m = matOf('video-cf-plan');
    expect(m.틀.의상).toBeUndefined();
    expect(m.옷자료.계절).toBeTruthy();
    expect(m.옷자료.사람[0]).toMatchObject({ 정할옷: '상의 · 하의 · 신발', 상품: [{ 쓰임: '드는 상품', 종류: '화장품', 생김새: 'a small amber bottle' }] });
    expect(m.사람[0].상품).toEqual(['드는 상품(화장품)']);
  });
  it('입는 상품의 종류 = 정할옷 범위 + on', async () => {
    const b = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }, { owner: 2, kind: 'wear' }], [READ('outer', 'navy parka'), READ('dress', 'ivory dress')]);
    ai.route = planAI(['회색 니트와 청바지, 흰 운동화', '검정 로퍼']);
    const r = await dressPlan(b);
    if (!r.ok) throw new Error(r.message);
    expect(r.plan.outfits!.map((o) => o.on)).toEqual(['outer', 'dress']);
    expect(matOf('video-cf-plan').옷자료.사람.map((p: any) => p.정할옷)).toEqual(['외투 안에 입는 상의 · 하의 · 신발', '신발']);
  });
  it('답에 옷이 없음 · 모자람 · 너무 김 · 글이 아님 = 그 사람만 기본 옷(대본은 삶)', async () => {
    for (const bad of [undefined, 'x', ['차콜 코트와 회색 슬랙스'], ['차콜 코트와 회색 슬랙스', '가'.repeat(61)], ['차콜 코트와 회색 슬랙스', { text: 'x' }]]) {
      ai.route = planAI(bad);
      const r = await dressPlan(HOLD2());
      if (!r.ok) throw new Error(r.message);
      expect(r.plan.outfits![1].text).toBe(cfOutfitScope(null).base);
    }
  });
  it('dress 없음 = 옷 칸 0 · 옷 판정 0(Team · 옛 화면)', async () => {
    ai.route = planAI(['차콜 코트', '니트']);
    const r = await planCf(HOLD2(), { hasProduct: true, companyId: CO });
    if (!r.ok) throw new Error(r.message);
    expect(r.plan.outfits).toBeUndefined();
    expect(ai.calls.map((c) => c.source)).toEqual(['video-cf-plan']);
  });
});

describe('T3 옷 기계 판정', () => {
  const lock = (plan: CfPlan, brief: CfBrief) => cfFlagsOf(plan, brief, true).filter((f) => f.lock && f.field.startsWith('outfits')).map((f) => [f.field, f.code]);
  it('빈 글 · 숫자 · 큰따옴표 · 혜택 말 · 줄 수', () => {
    const b = HOLD2();
    expect(lock(planOf(b, ['차콜 코트', '베이지 니트']), b)).toEqual([]);
    expect(lock(planOf(b, ['차콜 코트', '']), b)).toEqual([['outfits.2', 'CAST_OUTFIT']]);
    expect(lock(planOf(b, ['차콜 코트', '7부 바지']), b)).toContainEqual(['outfits.2', 'CAST_OUTFIT']);
    expect(lock(planOf(b, ['"차콜" 코트', '니트']), b)).toEqual([['outfits.1', 'CAST_OUTFIT']]);
    expect(lock(planOf(b, ['차콜 코트', '반값 할인 니트']), b)).toContainEqual(['outfits.2', 'INVENTED_BENEFIT']);
    expect(cfOutfitFlags({ ...planOf(b, ['차콜 코트', '니트']), outfits: [{ on: null, text: '차콜 코트' }] }, b).map((f) => f.code)).toEqual(['CAST_FRAME']);
  });
  it('입는 상품의 종류가 바뀜 = 잠금(글을 고쳐도 안 풀림) · 같은 종류로 바꾼 사진 = 그대로 · 읽기 답 없는 의뢰 = 판정 안 함', () => {
    const shoes = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }], [READ('shoes', 'white sneakers')]);
    const plan = planOf(shoes, ['회색 셔츠와 검정 바지', '베이지 니트와 청바지']);
    const swap = (r: CfPhotoRead) => briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }], [r]);
    expect(lock(plan, swap(READ('dress', 'ivory dress')))).toEqual([['outfits.1', 'CAST_OUTFIT_CHANGED']]);
    expect(lock(plan, swap(READ('shoes', 'black loafers')))).toEqual([]);
    expect(lock(plan, briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }], null))).toEqual([]);
  });
  it('readCfPlan: 옷 = 출연 대본만 · 종류 밖 · 길이 밖 = 거절', () => {
    const b = HOLD2();
    const p = planOf(b, ['차콜 코트', '니트']);
    expect(readCfPlan({ ...p, outfits: [{ on: 'pants', text: '가' }, { on: null, text: '나' }] })).toMatchObject({ ok: false, field: 'outfits.1' });
    expect(readCfPlan({ ...p, outfits: [{ text: '가' }] })).toMatchObject({ ok: false });
    expect(readCfPlan({ ...p, outfits: [{ on: null, text: '가'.repeat(61) }] })).toMatchObject({ ok: false, field: 'outfits.1' });
    expect(readCfPlan({ ...p, outfits: 'x' })).toMatchObject({ ok: false, field: 'outfits' });
    const one = readCfPlan({ ...p, castKey: undefined, cuts: p.cuts.map((c) => ({ ...c, product: 'none' })) });
    expect(one.ok && one.value.outfits).toBe(undefined);
  });
});

describe('T4 · T5 옷 뜻 판정', () => {
  it('답 = 닫힌 꼴만(꼴 · 번호 · 까닭 밖 = 실패)', () => {
    expect(cfOutfitVerdict({ bad: [] }, 2)).toEqual({ ok: true, bad: [] });
    expect(cfOutfitVerdict({ bad: [{ n: 2, why: 'letters' }, { n: 2, why: 'age' }, { n: 1, why: 'clash' }] }, 2)).toEqual({ ok: true, bad: [{ n: 1, why: 'clash' }, { n: 2, why: 'letters' }] });
    for (const x of [null, {}, { bad: 'x' }, { bad: [{ n: 3, why: 'letters' }] }, { bad: [{ n: 0, why: 'letters' }] }, { bad: [{ n: 1, why: 'toString' }] }, { bad: [{ n: '1', why: 'age' }] }, { bad: [null] }]) expect(cfOutfitVerdict(x, 2)).toEqual({ ok: false });
  });
  it('짜기 = 걸린 사람만 기본 옷 · 잠금 0', async () => {
    ai.route = planAI(['로고 티셔츠', '베이지 니트와 청바지'], '{"bad":[{"n":1,"why":"letters"}]}');
    const r = await dressPlan(HOLD2());
    if (!r.ok) throw new Error(r.message);
    expect(r.plan.outfits!.map((o) => o.text)).toEqual([cfOutfitScope(null).base, '베이지 니트와 청바지']);
    expect(r.flags.filter((f) => f.lock)).toEqual([]);
  });
  it('짜기 = 숫자 · 혜택 말이 든 옷도 기본 옷 · 판정 실패 = 잠금', async () => {
    ai.route = planAI(['7부 바지와 셔츠', '베이지 니트와 청바지']);
    const a = await dressPlan(HOLD2());
    if (!a.ok) throw new Error(a.message);
    expect([a.plan.outfits![0].text, a.flags.filter((f) => f.lock).length]).toEqual([cfOutfitScope(null).base, 0]);
    for (const v of ['몰라요', () => { throw new Error('AI'); }]) {
      ai.route = planAI(['차콜 코트', '베이지 니트'], v as any);
      const r = await dressPlan(HOLD2());
      if (!r.ok) throw new Error(r.message);
      expect(r.flags.filter((f) => f.lock).map((f) => [f.field, f.code])).toEqual([['outfits', 'CAST_OUTFIT_JUDGE_FAILED']]);
    }
  });
  it('자료 = 나이 · 상품 생김새(이름이 같아도 색이 갈림) · 정할옷 · 옷 글 · 함께 놓는 상품 · 업종', async () => {
    const b = briefOf(['junghoon', 'jiho', 'haeun'], [{ owner: 1, kind: 'wear' }, { owner: null, kind: 'hold' }], [READ('outer', 'coat', 'a bright red coat'), READ('food', 'tea box', 'a green paper box')]);
    ai.route = () => '{"bad":[]}';
    expect(await judgeCfOutfits(planOf(b, ['회색 니트', '파란 셔츠', '노란 스웨터']), b, { companyId: CO })).toEqual({ ok: true, bad: [] });
    const m = matOf('video-cf-outfit-judge');
    expect(m.업종).toBe('의류');
    expect(m.사람.map((p: any) => [p.나이, p.옷])).toEqual([['어른', '회색 니트'], ['10대', '파란 셔츠'], ['어린이', '노란 스웨터']]);
    expect(m.사람[0].상품[0].생김새).toBe('a bright red coat');
    expect(m.함께놓는상품[0].생김새).toBe('a green paper box');
    expect(ai.calls[0].temperature).toBe(0);
  });
  it('기본 옷 = 상품과 헷갈림만 받음(그 밖의 까닭 0) · 모두 기본 옷이고 상품 없음 = AI 0', async () => {
    const base = cfOutfitScope(null).base;
    const none = briefOf(['doyun', 'jian'], [], []);
    expect(await judgeCfOutfits(planOf(none, [base, base]), none, { companyId: CO })).toEqual({ ok: true, bad: [] });
    expect(ai.calls.length).toBe(0);
    const b = HOLD2();
    ai.route = () => '{"bad":[{"n":1,"why":"age"},{"n":2,"why":"reveal"}]}';
    expect(await judgeCfOutfits(planOf(b, [base, '시스루 블라우스']), b, { companyId: CO })).toEqual({ ok: true, bad: [{ n: 2, why: 'reveal' }] });
  });
  // Codex 구현 1R #2 = 앞사람 상품이 어두운 바지 · 뒷사람(상의가 상품)의 기본 옷도 어두운 바지
  it('기본 옷이 다른 사람의 상품과 헷갈림 = 판정이 거절 · 짜기 = 바꾼 뒤 한 번 더 보고 그 사람 칸 잠금', async () => {
    const b = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }, { owner: 2, kind: 'wear' }], [READ('bottom', 'black trousers', 'plain black trousers'), READ('top', 'ivory blouse')]);
    const base = cfOutfitScope('top').base;
    ai.route = () => '{"bad":[{"n":2,"why":"clash"}]}';
    expect(await judgeCfOutfits(planOf(b, ['흰 셔츠와 갈색 구두', base]), b, { companyId: CO })).toEqual({ ok: true, bad: [{ n: 2, why: 'clash' }] });
    ai.route = planAI(['흰 셔츠와 갈색 구두', '검정 슬랙스와 로퍼'], '{"bad":[{"n":2,"why":"clash"}]}');
    const r = await dressPlan(b);
    if (!r.ok) throw new Error(r.message);
    expect(r.plan.outfits![1].text).toBe(base);
    expect(r.flags.filter((f) => f.lock).map((f) => [f.field, f.code])).toEqual([['outfits.2', 'CAST_OUTFIT']]);
  });
  it('미성년 뜻 판정 = 부름 한 번 · 자료에 옷 0', async () => {
    ai.route = planAI(['차콜 코트', '파란 후드티와 청바지']);
    const r = await dressPlan(briefOf(['junghoon', 'jiho'], [], []));
    expect(r.ok).toBe(true);
    expect(ai.calls.map((c) => c.source).sort()).toEqual(['video-cf-minor-judge', 'video-cf-outfit-judge', 'video-cf-plan']);
    expect(JSON.stringify(matOf('video-cf-minor-judge'))).not.toContain('후드티');
  });
});

describe('T6 엔진 글', () => {
  const build = (b: CfBrief, outfits?: string[], surface?: string) => { const plan = planOf(b, outfits ? b.cast!.people.map(() => '차콜 코트') : undefined); return buildCfCastPrompt(parts(plan, outfits, surface), plan, b.cast!, { industry: 'fashion' }); };
  const last = (s: string) => s.split('\n').find((l) => /^Cut 4 /.test(l))!;
  it('사람별 옷 문장(입는 상품 = also wears) · 고정 무채색 문장 0 · wears 로 시작한 답 정리', () => {
    const s = build(briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }], [READ('outer', 'navy parka')]), ['wears a cream knit top and grey trousers.', 'a wine red knit dress and brown boots']);
    expect(s).toContain('Outfits (fixed, the same in every cut, plain with no logo and no lettering, always quieter than the products): the man also wears a cream knit top and grey trousers; the woman wears a wine red knit dress and brown boots.');
    expect(s).toContain('the man wears the navy parka; the woman carries no product.');
    expect(s).not.toMatch(/dark knitwear|dark, unbranded/);
    expect(last(s)).not.toContain('each with their own product');
    expect(last(s)).toContain('any hand not busy with the action rests in their own pocket, hangs relaxed at their own side or holds only their own product, and nobody holds hands');
  });
  it('상품 0개 + 옷 = 상품 말 0', () => {
    const s = build(briefOf(['doyun', 'jian'], [], []), ['a grey coat', 'a cream knit dress']);
    expect(s).toContain('no lettering): the man wears a grey coat;');
    expect(s).not.toMatch(/quieter than the products|carries no product|Hands:/);
  });
  it('옷 없는 대본: 일부만 입음 · 아무도 안 입음 · 모두 입음', () => {
    const w = (owner: number) => ({ owner, kind: 'wear' as const });
    expect(build(briefOf(['doyun', 'jian'], [w(1)], [READ('outer', 'navy parka')]))).toContain('Everyone wears plain dark knitwear and dark trousers. A worn product goes over it.');
    expect(build(HOLD2())).toMatch(/in every cut\. Everyone wears plain dark knitwear and dark trousers\.\n/);
    const all = build(briefOf(['doyun', 'jian'], [w(1), w(2)], [READ('outer', 'navy parka'), READ('outer', 'camel coat')]));
    expect(all).toContain('with its own logo and label unchanged, and stays with that same person in every cut. Under the products everyone wears plain dark knitwear and dark trousers.');
    expect(all).toContain('stays in their own pocket or holds only their own product, and');
    expect(last(all)).toContain('from left to right, each with their own product');
  });
  it('함께 놓는 상품만 = 사람을 떠나지 않는다는 말 0 · 받침에 둠 · 손 규칙은 주인 절만 빠짐', () => {
    const s = build(briefOf(['doyun', 'jian'], [{ owner: null, kind: 'hold' }], [READ('cosmetic', 'serum bottle')]));
    expect(s).toContain('with its own logo and label unchanged. Every shared product stays on the low oak bench and nobody picks it up.');
    expect(s).not.toMatch(/stays with that same person|its owner|each with their own/);
    expect(s).toContain('Hands: each person has exactly two hands and each hand does one job at a time.\n');
  });
  it('한 사람 들기 + 함께 놓기 = 둘 다', () => {
    const s = build(briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'hold' }, { owner: null, kind: 'hold' }], [READ('bag', 'canvas tote'), READ('food', 'tea box')]));
    expect(s).toContain('A worn or held product stays with that same person in every cut. Every shared product stays on');
    expect(s).toContain('a held product is always in one hand of its owner');
  });
  it('쓴 부분 판정: 와인색 · 미성년 통과 · 줄 수 · 길이 · 한글 · 다른 사람 말 = 거절', () => {
    const b = briefOf(['junghoon', 'jiho'], [], []);
    const plan = planOf(b, ['와인색 니트', '파란 후드티']);
    const c = (o?: string[]) => checkCfCastPromptParts(parts(plan, o), plan, b.cast!);
    expect(c(['a wine red knit top and grey trousers', 'a blue hooded top and jeans'])).toBeNull();
    expect(c(['a grey coat'])).toBe('outfits: 사람 수');
    expect(c(undefined)).toBe('outfits: 사람 수');
    expect(c(['a grey coat', ' '])).toContain('outfit2');
    expect(c(['a grey coat', 'x'.repeat(201)])).toContain('outfit2');
    expect(c(['a grey coat', '파란 후드티'])).toContain('한글');
    expect(c(['a grey coat', 'jeans like the other people wear'])).toContain('출연 밖 사람');
  });
  it('쓰기: 옷 글을 사람 자료에 실어 구절을 받음 · 답에 옷이 없으면 실패', async () => {
    const b = HOLD2();
    const plan = planOf(b, ['차콜 코트와 회색 슬랙스', '베이지 니트 원피스']);
    const answer = (extra: object) => (p: any) => { const m = JSON.parse(p.userMessage.replace(/^[^\n]*\n/, '')); return JSON.stringify({ style: 'bright.', narrative: 'in a hall they smile', static: 'a bright hall.', cuts: m.cuts.map((x: any) => ({ t0: x.t0, t1: x.t1, action: 'smiles' })), ...extra }); };
    ai.route = answer({ outfits: ['a charcoal coat and grey slacks', 'a beige knit dress'] });
    const r = await writeCfCastPrompt({ plan, brief: b, companyId: CO });
    expect(r.ok && r.prompt).toContain('the woman wears a beige knit dress.');
    expect(matOf('video-cf-prompt').people.map((x: any) => x.outfit)).toEqual(['차콜 코트와 회색 슬랙스', '베이지 니트 원피스']);
    expect(ai.calls[0].system).toContain('"outfits": [string]');
    ai.route = answer({});
    expect((await writeCfCastPrompt({ plan, brief: b, companyId: CO })).ok).toBe(false);
  });
});

describe('T7 상품 칸 하나(칸 방식)', () => {
  const ms = ['doyun', 'jian'].map((id) => findCfModel(id)!);
  const R = (tempId: string, kind: CfPhotoRead['kind'], wearer: any = 'any') => ({ tempId, kind, wearer });
  it('놓은 칸을 떠나지 않음 · 종류는 사진이 정함 · 같은 종류 둘 = 둘 다 그대로 + full', () => {
    const reads = [R('a', 'outer', 'woman'), R('b', 'top'), R('c', 'cosmetic')];
    const r = suggestCfPairs(ms, reads, [{ tempId: 'a', model: 'doyun' }, { tempId: 'b', model: 'doyun' }, { tempId: 'c', model: null }], true);
    expect(r.pairs.map((p) => [p.tempId, p.owner, p.kind])).toEqual([['a', 1, 'wear'], ['b', 1, 'wear'], ['c', null, 'hold']]);
    expect(r.full).toEqual(['a', 'b']);
    const flip = suggestCfPairs(ms, reads, [{ tempId: 'a', model: 'doyun' }, { tempId: 'b', model: 'doyun', kind: 'hold' }, { tempId: 'c', model: null }], true);
    expect([flip.pairs[1].kind, flip.full]).toEqual(['hold', []]);
  });
  it('옮기면 그 사진만 움직임 · 칸 없는 사진 = 빈 칸 자동', () => {
    const reads = [R('a', 'outer'), R('b', 'outer'), R('c', 'bag')];
    const at = (fixed: any[]) => suggestCfPairs(ms, reads, fixed, true);
    expect(at([{ tempId: 'a', model: 'doyun' }, { tempId: 'b', model: 'jian' }]).pairs.map((p) => [p.owner, p.auto])).toEqual([[1, false], [2, false], [1, true]]);
    const moved = at([{ tempId: 'a', model: 'jian' }, { tempId: 'b', model: 'jian' }]);
    expect(moved.pairs.slice(0, 2).map((p) => p.owner)).toEqual([2, 2]);
    expect(moved.full).toEqual(['a', 'b']);
  });
  it('slots 없음(Team) = 지금 그대로: 자리가 찼으면 다른 사람 · kind 없는 고정 = 버림', () => {
    const reads = [R('a', 'outer'), R('b', 'top')];
    const r = suggestCfPairs(ms, reads, [{ tempId: 'a', model: 'doyun', kind: 'wear' }, { tempId: 'b', model: 'doyun', kind: 'wear' }]);
    expect(r.pairs.map((p) => p.owner)).toEqual([1, 2]);
    expect(suggestCfPairs(ms, reads, [{ tempId: 'a', model: 'jian' }]).pairs[0]).toMatchObject({ owner: 1, auto: true });
  });
});

const ANS: Record<string, unknown> = {};
const photo = (seed: string, kind: CfPhotoRead['kind']) => {
  const buf = Buffer.from(`img-${seed}`);
  ANS[buf.toString('base64')] = { face: false, exposed: false, kind, wearer: 'any', length: 'none', noun: `${seed} item`, look: `a plain ${seed} item` };
  return writeTempBuffer(CO, buf, { kind: 'source', ext: 'jpg', mime: 'image/jpeg', width: null, height: null });
};
const readAI = (p: any) => JSON.stringify(ANS[p.images?.[0]?.data] ?? null);

describe('T8 읽기 답 붙이기 · 화면 답 · 접수', () => {
  const two = (n: number) => briefOf(['doyun', 'jian'], Array.from({ length: n }, (_, i) => ({ owner: i + 1, kind: 'hold' as const })), null);
  it('칸을 안 보냄 · 한 명 = 그대로 · 수 · 꼴 다름 = 400', async () => {
    expect(await cfCastReads(CO, { hasProduct: true }, two(1), true)).toMatchObject({ ok: true, dress: false });
    const one = readCfBrief({ ...raw([], []), cast: undefined });
    if (!one.ok) throw new Error(one.message);
    expect(await cfCastReads(CO, { productTempIds: ['x'] }, one.value, true)).toMatchObject({ ok: true, dress: false });
    for (const ids of [[], 'x', null, [crypto.randomUUID(), crypto.randomUUID()]]) expect(await cfCastReads(CO, { productTempIds: ids }, two(1), true)).toMatchObject({ ok: false, status: 400, code: 'BAD_INPUT' });
    expect(await cfCastReads(CO, { productTempIds: [] }, two(0), true)).toMatchObject({ ok: true, dress: true });
    expect(ai.calls.length).toBe(0);
  });
  it('짜기 = 없는 답만 읽음 · 다시 판정 = AI 0 · 답 없음 = 잠금 · 없는 사진 = 거절', async () => {
    ai.route = readAI;
    const ids = [photo('aa', 'bag'), photo('bb', 'cosmetic')];
    expect(await cfCastReads(CO, { productTempIds: ids }, two(2), false)).toMatchObject({ ok: true, dress: true, flags: [{ field: 'photos', code: 'PRODUCT_READ_FAILED', lock: true }] });
    expect(ai.calls.length).toBe(0);
    const r = await cfCastReads(CO, { productTempIds: ids }, two(2), true);
    expect(r.ok && r.brief.cast!.products.map((p) => p.read!.kind)).toEqual(['bag', 'cosmetic']);
    expect(ai.calls.length).toBe(2);
    expect(await cfCastReads(CO, { productTempIds: ids }, two(2), false)).toMatchObject({ ok: true, flags: [] });
    expect(ai.calls.length).toBe(2);
    expect(await cfCastReads(CO, { productTempIds: [crypto.randomUUID()] }, two(1), true)).toMatchObject({ ok: false, status: 404, code: 'PRODUCT_GONE' });
    ai.route = () => '몰라요';
    expect(await cfCastReads(CO, { productTempIds: [photo('cc', 'bag')] }, two(1), true)).toMatchObject({ ok: false, status: 400, code: 'PRODUCT_READ_FAILED' });
  });
  it('화면 답: 같은 사람 같은 종류 둘 = CAST_PERSON_FULL', async () => {
    ai.route = readAI;
    const ids = [photo('dd', 'outer'), photo('ee', 'top')];
    const fixed = ids.map((tempId) => ({ tempId, model: 'jian' }));
    const r = await cfReadPhotos(CO, ids, ['doyun', 'jian'], fixed, undefined, true);
    expect(r.flags.find((f) => f.code === 'CAST_PERSON_FULL')?.tempIds).toEqual(ids);
    expect(r.pairs.map((p) => p.owner)).toEqual([2, 2]);
    expect((await cfReadPhotos(CO, ids, ['doyun', 'jian'], fixed)).flags.some((f) => f.code === 'CAST_PERSON_FULL')).toBe(false);
  });
  it('접수: 옷 뜻 판정에 걸림 · 판정 실패 · 입는 종류가 바뀜 = 거절 · 접수 줄 0 · 차감 0', async () => {
    const id = photo('ff', 'shoes');
    const b = briefOf(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }], [READ('shoes', 'white sneakers')]);
    const sent = raw(['doyun', 'jian'], [{ owner: 1, kind: 'wear' }]);
    const send = (plan: CfPlan) => admitCfDraft({ companyId: CO, userId: null, attemptKey: crypto.randomUUID(), brief: sent, plan, productTempIds: [id] });
    const route = (verdict: string) => (p: any) => (p.source === 'video-cf-outfit-judge' ? verdict : readAI(p));
    const plan = planOf(b, ['회색 셔츠와 검정 바지', '로고 티셔츠와 청바지']);
    ai.route = route('{"bad":[{"n":2,"why":"letters"}]}');
    await expect(send(plan)).rejects.toMatchObject({ code: 'CAST_OUTFIT', message: `지안 옷: ${CF_OUTFIT_WHY.letters}` });
    ai.route = route('몰라요');
    await expect(send(plan)).rejects.toMatchObject({ code: 'CAST_OUTFIT_JUDGE_FAILED' });
    ai.route = route('{"bad":[]}');
    const other = { ...plan, outfits: [{ on: 'dress' as const, text: '검정 로퍼' }, plan.outfits![1]] };
    await expect(send(other)).rejects.toMatchObject({ code: 'CAST_OUTFIT_CHANGED' });
    expect([credit.n, db.log.filter((q) => /INSERT INTO ai_video_jobs/.test(q)).length]).toEqual([0, 0]);
  });
});
