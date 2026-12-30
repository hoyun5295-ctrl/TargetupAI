// replaces: none
/**
 * ★ 1230 C224 움직이는 상품 CF · 이름 글씨 색(설계서 docs/2026-12-30-c224-example-video-renewal-design.md §4 · §5 · §9)
 *   차분한 연출 = C224 전과 글자 그대로 · 지문 = 구현 전 코드로 적은 값(fixtures/c224-calm-1230.json · 다시 적기 = C224_GOLDEN_WRITE=1 · 구현 전에만)
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../brand-voice-prompt', () => ({ composeVoicePrompt: async (i: any) => ({ system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }) }));

import { judgeCfCuts, judgeCfDraft, pickSceneCuts, planCf, readCfBrief, writeCfProductPrompt, type CfBrief } from '../video-cf';
import { judgeProductShape, markSentences, readShapeShots, shapeTimes, shapeVerdict } from '../video-cf-mark';
import { CF_MOVERS, CF_PRODUCT_CUTS, cfMoversFor, cfProductForm } from '../video-cf-product';
import { CF_PHOTO_KINDS } from '../video-cf-cast';
import { brandWallDark, lightInkOf } from '../video-cf-dress';
import { cfOverlayHtml } from '../cf-overlay';

const wall = vi.hoisted(() => ({ colors: [] as string[], fail: false, asked: [] as number[] }));
vi.mock('../video-cf-tools', async (orig) => ({
  ...(await orig() as any),
  cfFrameAt: async (_f: string, at: number) => {
    if (wall.fail) throw new Error('frame');
    wall.asked.push(at);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const s = require('sharp');
    // 이름 자리만 그 색 · 나머지는 반대로 밝은 회색(자리를 잘못 재면 답이 달라짐)
    const box = await s({ create: { width: 1080, height: 620, channels: 3, background: wall.colors[(wall.asked.length - 1) % wall.colors.length] } }).png().toBuffer();
    return s({ create: { width: 1080, height: 1920, channels: 3, background: '#808080' } }).composite([{ input: box, left: 0, top: 0 }]).png().toBuffer();
  },
}));

const FILE = path.join(__dirname, 'fixtures', 'c224-calm-1230.json');
const CO = 'c2240000-0000-4000-8000-0000000000a1';
const PB = { format: 'product', brand: '온결', product: { name: '데일리 셔츠', use: '' }, event: { what: '', benefit: '', period: '' }, message: '구김이 적은 셔츠', tone: '', place: '', sound: { voice: 'warm', music: 'auto' } };
const brief = (over: any = {}): CfBrief => { const r = readCfBrief({ ...PB, ...over }); if (!r.ok) throw new Error(`${r.field} ${r.message}`); return r.value; };
const ANSWER = { concept: '아침 셔츠', place: '밝은 흰 벽', script: ['좋은 아침은 셔츠에서 시작돼요', '단정한 줄무늬', '구김이 적어 편안하게', '온결 데일리 셔츠'], cuts: ['아침 햇살이 셔츠를 비춘다', '빛이 옷깃을 지나간다', '옷감 결이 또렷하게 보인다', '셔츠가 고요히 걸려 있다'] };
const PARTS = { style: 'high-key daylight', productLook: 'a striped cotton shirt', productNoun: 'striped shirt', setting: 'hangs on a plain oak hanger against a white wall', cuts: ['Soft light rests on it', 'Light moves over the collar', 'The weave shows clearly', 'It hangs still'], static: 'a plain white wall with one oak peg' };
const MARK: any = { on: [0, 0, 1, 1], box: [0.6, 0.3, 0.64, 0.34], side: 'right', front: 'right', sharp: true };

/** 대본 요청 → 대본 → 엔진 글 요청 → 엔진 글(로고 있음 · 없음) */
async function run(b: CfBrief, answer: any = ANSWER, parts: any = PARTS, seen: any = { kind: 'top', look: 'a striped cotton shirt' }) {
  const calls: any[] = [];
  const call = (reply: any): any => async (p: any) => { calls.push([p.source, p.system, p.userMessage, p.maxTokens, p.temperature]); return JSON.stringify(reply); };
  const planned = await planCf(b, { hasProduct: true, companyId: CO, seen: { ...seen, near: true } }, call(answer));
  if (!planned.ok) throw new Error(planned.message);
  const write = (near: boolean) => writeCfProductPrompt({ plan: planned.plan, brief: b, companyId: CO, productImage: { media_type: 'image/png', data: 'AA' }, logo: near ? { near: true, text: (n) => markSentences(MARK, n, { worn: false, closeup: true }) } : null }, call(parts));
  return { calls, plan: planned.plan, near: await write(true), plain: await write(false) };
}
const calm = async () => ({
  ...(await run(brief())),
  card: cfOverlayHtml({ kind: 'brand', brand: '온결', product: '데일리 셔츠', logo: null }, null), cardLogo: cfOverlayHtml({ kind: 'brand', brand: '온결', product: '데일리 셔츠', logo: 'data:image/png;base64,AA' }, null),
});

describe('차분한 연출 = C224 전과 글자 그대로', () => {
  it('대본 요청 · 대본 · 엔진 글 · 이름 화면(화면 판정 글 = 두 연출 함께 바꿈 · 아래 「사진 그대로인가」)', async () => {
    const now = await calm();
    if (process.env.C224_GOLDEN_WRITE === '1') fs.writeFileSync(FILE, `${JSON.stringify(now, null, 1)}\n`);
    expect(JSON.parse(JSON.stringify(now))).toEqual(JSON.parse(fs.readFileSync(FILE, 'utf8')));
  });
});

const MOVE = { ...PB, look: 'move' };
const joined = (calls: any[]) => calls.map((c) => c[1]).join('\n');
describe('움직이는 연출', () => {
  it('의뢰 = 상품 CF 에만 · 대본의 재료 = 서버 표로만(표 밖 · 빠짐 · 물려받은 이름 = 빛) · 차분한 연출에는 붙지 않음', async () => {
    expect(brief({ look: 'move' }).look).toBe('move');
    expect(brief({ look: 'x' })).not.toHaveProperty('look');
    const person = readCfBrief({ ...PB, format: undefined, sound: undefined, industry: 'fashion', look: 'move' });
    expect(person).toMatchObject({ ok: true, value: expect.not.objectContaining({ look: expect.anything() }) });
    for (const [sent, got] of [['thread', 'thread'], ['smoke', 'light'], [undefined, 'light'], ['toString', 'light'], ['', 'light']] as const) expect((await run(brief({ look: 'move' }), { ...ANSWER, mover: sent })).plan.mover).toBe(got);
    expect((await run(brief(), { ...ANSWER, mover: 'thread' })).plan).not.toHaveProperty('mover');
  });
  it('접수 판정 = 연출은 의뢰가 정함(의뢰에 없는데 온 재료 = 버림 · 빠진 재료 = 빛)', async () => {
    const { plan } = await run(brief({ look: 'move' }), { ...ANSWER, mover: 'cloth' });
    const judged = (b: any, p: any) => { const r = judgeCfDraft(b, p, true); if (!r.ok) throw new Error(r.message); return r; };
    expect(judged(MOVE, plan).plan.mover).toBe('cloth');
    expect(judged(MOVE, { ...plan, mover: undefined }).plan.mover).toBe('light');
    expect(judged(MOVE, { ...plan, mover: '__proto__' }).plan.mover).toBe('light');
    expect(judged(PB, plan).plan).not.toHaveProperty('mover');
    expect(judged(PB, plan).brief).not.toHaveProperty('look');
  });
  it('대본 글 · 지시문 글 = 뒤집는 문장을 덧붙이지 않고 뺌 · 고를 수 있는 재료와 지어내지 않는 규칙이 들어감 · 시각 · 길이는 그대로', async () => {
    const { calls, near, plain, plan } = await run(brief({ look: 'move' }), { ...ANSWER, mover: 'ribbon' }, PARTS, { kind: 'food', look: 'a box of roasted coffee beans tied with one satin ribbon' });
    const all = joined(calls);
    for (const gone of ['스스로 크게 움직이지 않는다', '무늬 없는 밝은 벽', 'describing only how the light', 'no new objects', 'high-key natural daylight from a window']) expect(all).not.toContain(gone);
    for (const k of ['drop', 'grain', 'ribbon', 'light']) expect(calls[0][1]).toContain(`- ${k}: `);
    for (const has of ['없는 성분 · 재료를 지어내면 거짓 광고가 된다', '사진 속 모습 그대로다', '줄이나 표식이 새로 생기는 장면']) expect(calls[0][1]).toContain(has);
    expect(calls[0][2]).toContain(cfProductForm().move[0]);
    expect(calls[1][2]).toContain('satin ribbon');
    for (const p of [near.prompt, plain.prompt]) {
      expect(p).not.toMatch(/no floating objects|slow motion/);
      expect(p).toContain('never opens, never spills');
      expect(p).toContain('no line, band or mark that is not in the product photo');
      expect(p).toContain('No people, no hands, no face');
      for (const [i, c] of CF_PRODUCT_CUTS.entries()) expect(p).toContain(`Cut ${i + 1} (${c.t0.toFixed(2)}-${c.t1.toFixed(2)}s): `);
      expect(p).not.toContain('"');
    }
    expect(near.prompt).toContain('CLOSE-UP of the brand mark');
    expect(plain.prompt).toContain('no brand mark in the picture');
    expect(plan.cuts.map((c) => [c.t0, c.t1])).toEqual(CF_PRODUCT_CUTS.map((c) => [c.t0, c.t1]));
  });
  it('고를 수 있는 재료 = 사진이 말하는 상품 종류의 것 + 빛 · 리본 = 생김새에 적혔을 때 · 대본 AI 에게도 그것만 보임(없는 리본을 지어내지 않음)', async () => {
    const can = (kind: string, look: string) => cfMoversFor({ kind, look } as any);
    expect(can('cosmetic', 'A clear glass perfume bottle filled with pale pink liquid')).toEqual(['drop', 'light']);
    expect(can('top', 'A cream cable knit sweater')).toEqual(['thread', 'cloth', 'light']);          // 크림색 = 색(방울 아님)
    expect(can('other', 'A matte-coated white paper carton')).toEqual(['light']);                      // 코팅 = 천 아님
    expect(can('food', 'A brown paper pouch of roasted coffee beans')).toEqual(['drop', 'grain', 'light']);
    expect(can('other', 'A square box tied with a red ribbon')).toEqual(['ribbon', 'light']);
    expect(can('top', 'A ribbed long sleeve top')).not.toContain('ribbon');
    expect(cfMoversFor()).toEqual(['light']);
    for (const kind of Object.keys(CF_PHOTO_KINDS)) expect(can(kind, 'a thing').at(-1)).toBe('light');
    const { calls, plan, near } = await run(brief({ look: 'move' }), { ...ANSWER, mover: 'ribbon' });
    expect(calls[0][1]).toContain('"mover": "thread" | "cloth" | "light", ');
    expect(calls[0][1]).not.toContain('- ribbon: ');
    expect(plan.mover).toBe('light');
    expect(near.prompt).not.toContain('ribbon');
  });
  it('재료마다 엔진 글이 서로 다르고 숫자 · 한글 · 따옴표가 없음', () => {
    const seen = new Set<string>();
    for (const m of Object.values(CF_MOVERS)) {
      const s = `${m.idea('glass bottle')} ${m.first()} ${m.second('glass bottle')}`;
      expect(s).not.toMatch(/[0-9"가-힣]/);
      seen.add(s);
    }
    expect(seen.size).toBe(6);
  });
});

describe('사진 그대로인가 = 컷마다 고객 사진과 견줌(두 연출 공통)', () => {
  const S = [4, 7.4, 11], T = [2.8, 3.6, 6.2, 7, 9.8, 10.6, 13.8, 14.6];
  const shot = (over: any = {}) => ({ look: '병 하나', part: 'all', open: false, lost: false, added: false, shape: false, ...over });
  const film = (over: Record<number, any> = {}) => T.map((_, i) => shot(over[i]));
  it('볼 시각 = 컷마다 움직임이 끝난 뒤 두 장 · 아주 짧은 컷도 그 컷 안', () => {
    expect(shapeTimes(S, 15)).toEqual(T);
    expect(shapeTimes([1], 15).slice(0, 2)).toEqual([0.2, 0.6]);
  });
  it('한 컷의 두 장이 다 걸릴 때만 탈락 · 한 장만 · 이웃 컷에 하나씩 · 상품이 안 보이는 장 = 통과', () => {
    const v = (over: Record<number, any>) => shapeVerdict(film(over), T);
    expect(v({})).toEqual({ gate: 'C-5', ok: true, notes: [], at: [] });
    expect(v({ 2: { open: true, lost: true }, 3: { open: true } })).toEqual({ gate: 'C-5', ok: false, notes: ['7.0초 상품이 사진과 다르게 열리거나 풀림'], at: [7] });
    expect(v({ 6: { shape: true }, 7: { shape: true, added: true } }).notes).toEqual(['14.6초 상품에 없던 것이 생김 · 상품 모양이 사진과 다름']);
    expect(v({ 2: { open: true } }).ok).toBe(true);
    expect(v({ 3: { lost: true }, 4: { lost: true } }).ok).toBe(true);
    expect(v({ 0: { part: 'none', lost: true }, 1: { part: 'none', lost: true } }).ok).toBe(true);
  });
  it('장마다 네 물음에 모두 답해야 함 = 빈 답 · 빠진 장 · 빠진 칸은 「이상 없음」이 아니라 다시 묻고 또 빠지면 던짐', async () => {
    const all = { photo: '병', shots: film().map((s, i) => ({ i: i + 1, ...s })) };
    expect(readShapeShots(all, 8)).toHaveLength(8);
    const { open: _, ...noOpen } = all.shots[4];
    for (const bad of [null, { shots: [] }, { frames: [] }, { shots: all.shots.slice(1) }, { shots: all.shots.map((s, i) => (i === 4 ? noOpen : s)) }]) expect(readShapeShots(bad, 8)).toBeUndefined();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c224-shape-'));
    const photo = await sharp({ create: { width: 60, height: 90, channels: 3, background: '#335577' } }).png().toBuffer();
    const go = (answers: any[]) => { const asked: any[] = []; wall.colors = ['#ffffff']; wall.asked = []; return judgeProductShape({ file: 'f', dir, scenes: S, durationSec: 15, companyId: CO, photo }, (async (p: any) => { asked.push(p); return JSON.stringify(answers[Math.min(asked.length, answers.length) - 1]); }) as any).then((r) => ({ ...r, asked })); };
    const again = await go([{ shots: [] }, { ...all, shots: all.shots.map((s, i) => (i === 2 || i === 3 ? { ...s, lost: true } : s)) }]);
    expect(again.asked).toHaveLength(2);
    expect(again.asked[0].images).toHaveLength(9);
    expect(wall.asked).toEqual(T);
    expect(again.check).toMatchObject({ ok: false, notes: ['7.0초 상품에 붙어 있던 것이 사라짐'] });
    await expect(go([{ frames: [] }])).rejects.toThrow('CF_SHAPE_READ');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('이름 글씨 색', () => {
  it('밝은 벽 = 검정 · 어두운 벽 = 흰 · 갈리면 가장 나쁜 장이 더 나은 쪽 · 못 재면 검정', async () => {
    expect(lightInkOf([])).toBe(false);
    expect(lightInkOf([0.9, 0.9, 0.9])).toBe(false);
    expect(lightInkOf([0.02, 0.02, 0.02])).toBe(true);
    expect(lightInkOf([0.03, 0.03, 0.9])).toBe(false);   // 흰 글씨는 밝은 장에서 안 보임 · 검정은 어두운 장에서 덜 나쁨
    const dark = async (...c: string[]) => { wall.colors = c; wall.asked = []; return brandWallDark('f.mp4', 11, 14.5, path.join(__dirname, 'none')); };
    expect(await dark('#0d3b2a')).toBe(true);
    expect(wall.asked).toEqual([11.4, 12.75, 14.2]);
    expect(await dark('#fdf3e6')).toBe(false);
    expect(await dark('#f26a1b')).toBe(false);   // 선명한 주황 = 검정이 더 잘 보임
    wall.fail = true;
    expect(await dark('#0d3b2a')).toBe(false);
    wall.fail = false;
  });
  it('흰 글씨 = 이름 · 상품 이름 두 곳만 바뀜 · 검정 = 지금 글자 그대로', () => {
    const card = (light?: boolean) => cfOverlayHtml({ kind: 'brand', brand: '온결', product: '데일리 셔츠', logo: null, light }, null);
    expect(card(false)).toBe(card());
    expect(card(true).replace(' style="color:#ffffff"', '').replace(' style="color:#ffe9d2"', '')).toBe(card());
    expect(card(true)).toContain('<div class="brand" style="color:#ffffff">');
  });
});

describe('지시문 판정 = 사람이 나온다는 말만 막음(서버 실측 원문 여섯)', () => {
  const RAW = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'c224-box-raw-1230.json'), 'utf8')) as { ask: string; all: string[] };
  const plan = async () => {
    const b = brief(MOVE);
    const p = await planCf(b, { hasProduct: true, companyId: CO, seen: { kind: 'other', look: 'a white box', near: true } }, (async () => JSON.stringify({ ...ANSWER, mover: 'light' })) as any);
    if (!p.ok) throw new Error(p.message);
    return { plan: p.plan, b };
  };
  const write = async (raw: string) => { const { plan: p, b } = await plan(); return writeCfProductPrompt({ plan: p, brief: b, companyId: CO, productImage: { media_type: 'image/png', data: 'AA' }, logo: null }, (async () => raw) as any); };
  const withCut = (cut: string, noun = 'striped shirt') => JSON.stringify({ ...PARTS, productNoun: noun, cuts: [PARTS.cuts[0], cut, PARTS.cuts[2], PARTS.cuts[3]] });
  it('비타민 상자 원문 여섯 = 모두 씀(상자의 앞면 face 가 든 넷 포함)', async () => {
    expect(RAW.all.filter((x) => /\bface of the|carton face/.test(x))).toHaveLength(4);
    for (const raw of RAW.all) expect((await write(raw)).ok).toBe(true);
  });
  it('상품을 꾸미는 말 · 물건의 면 = 통과', async () => {
    for (const [cut, noun] of [['light slides over the hand cream', 'hand cream tube'], ['the hand-knitted texture glows', 'cable knit'], ['light crosses the model car', 'model car'], ['the label sits on the front face', 'paper box'], ['light slides over the face cream', 'face cream jar']]) expect((await write(withCut(cut, noun))).ok, cut).toBe(true);
  });
  it('사람 · 손이 나오는 말 = 계속 버리고 까닭을 서버 기록에 남김', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const [cut, noun] of [['a hand lifts the box', 'paper box'], ['a hand picks up the hand cream', 'hand cream tube'], ['she smiles beside it', 'paper box'], ['a woman walks past the box', 'paper box'], ['a smiling face appears behind it', 'paper box'], ['two fingers touch the lid', 'glass jar'], ['a model wears it', 'wool coat'], ["a woman's face appears behind the box", 'paper box'], ["a man's bare hands hold it", 'paper box'], ['a face appears behind the box', 'paper box'], ['the face of a woman glows', 'paper box'], ["a woman's smooth face glows beside the jar", 'glass jar'], ['a smooth face glows beside the jar', 'glass jar'], ['no face, hands gently lift the bottle', 'glass bottle']]) expect((await write(withCut(cut, noun))).ok, cut).toBe(false);
    expect(warn).toHaveBeenCalledWith('[VideoCF] 지시문 버림 ·', 'cut2: 사람');
    warn.mockRestore();
  });
  it('장면 글(한국어) = 상품을 꾸미는 「여자 코트」는 통과 · 사람이 하는 일은 막음', async () => {
    const lock = async (cut: string) => { const p = await planCf(brief(MOVE), { hasProduct: true, companyId: CO, seen: { kind: 'outer', look: 'a coat', near: false } }, (async () => JSON.stringify({ ...ANSWER, mover: 'light', cuts: [ANSWER.cuts[0], cut, ANSWER.cuts[2], ANSWER.cuts[3]] })) as any); return p.ok && p.flags.some((f) => f.code === 'PRODUCT_PEOPLE'); };
    expect(await lock('빛이 여자 코트의 단추를 지나간다')).toBe(false);
    expect(await lock('남자 지갑 가죽이 빛난다')).toBe(false);
    expect(await lock('여자가 코트를 입고 걷는다')).toBe(true);
    expect(await lock('남자 한 명이 지나간다')).toBe(true);
  });
});

describe('컷 세기(C-4) = 실제 영상에서 잰 점수', () => {
  const s = (...x: Array<[number, number]>) => x.map(([at, score]) => ({ at, score })).sort((a, b) => a.at - b.at);
  const P = [4, 7.4, 11];
  const ok = (scores: Array<{ at: number; score: number }>, planned = P) => judgeCfCuts(pickSceneCuts(scores, planned), planned.length + 1, 15).ok;
  it('깨끗한데 버려지던 다섯 편 = 통과(약한 컷도 대본이 둔 시각에서 셈)', () => {
    expect(ok(s([4, 0.837], [7.46, 0.406], [11, 0.21]))).toBe(true);
    expect(ok(s([7.42, 0.337], [11, 0.303], [4, 0.218], [7.46, 0.143], [9.04, 0.134]))).toBe(true);
    expect(ok(s([4, 0.759], [11, 0.508], [4.04, 0.217], [7.42, 0.167]))).toBe(true);
    expect(ok(s([12.67, 0.443], [8.46, 0.242], [3.42, 0.226]), [3.4, 8.4, 12.6])).toBe(true);
    expect(ok(s([4.04, 0.682], [11.04, 0.558], [7.46, 0.217]))).toBe(true);
  });
  it('컷이 빠진 영상 · 대본에 없는 컷이 든 영상 = 계속 버림 · 이어진 두 장은 한 컷', () => {
    expect(ok(s([4, 0.7], [11, 0.5]))).toBe(false);                          // 둘째 컷 없음
    expect(ok(s([4, 0.7], [11, 0.5], [9.04, 0.134]))).toBe(false);           // 불꽃은 컷이 아님(대본 시각 밖)
    expect(ok(s([4, 0.7], [7.4, 0.4], [9, 0.5], [11, 0.5]))).toBe(false);    // 대본에 없는 컷
    expect(ok(s([4, 0.7], [4.04, 0.3], [7.4, 0.4], [11, 0.5]))).toBe(true);
  });
  it('뚜렷한 바뀜만으로 수가 맞으면 시각이 밀려도 지금처럼 통과(앞 엔진)', () => {
    expect(pickSceneCuts(s([3.2, 0.9], [6.5, 0.5], [12, 0.5]), P)).toEqual([3.2, 6.5, 12]);
  });
});
