// replaces: none
/**
 * ★ 1228 C214 영상 스튜디오 2 + 음원 스튜디오 — 순수 규칙 · AI 대신 답(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §10)
 *   로고 자리 · 문장 · 관문 판정 / 상품 CF 의뢰 · 대본 · 엔진 글 / 소리 맞춤 · 얹기 인자 / 글자 그림 / 음원 칸 · 엔진 답.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';

const BASE = vi.hoisted(() => {
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('path').join(require('os').tmpdir(), `c214-unit-${process.pid}`);
  process.env.STUDIO_TEMP_PATH = p;
  return p as string;
});
vi.mock('../brand-voice-prompt', () => ({ composeVoicePrompt: async (i: any) => ({ system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }) }));
const cut = vi.hoisted(() => ({ fail: false, tiny: false }));
vi.mock('../image-studio', async (orig) => ({
  ...(await orig() as any),
  removeBackground: async (from: string, to: string) => {
    if (cut.fail) throw new Error('rembg');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sharp = require('sharp');
    const m = await sharp(from).metadata();
    const k = cut.tiny ? 0.1 : 0.7;
    const w = Math.round(m.width * k), h = Math.round(m.height * k);
    const inner = await sharp({ create: { width: w, height: h, channels: 4, background: '#803020ff' } }).png().toBuffer();
    await sharp({ create: { width: m.width, height: m.height, channels: 4, background: '#00000000' } }).composite([{ input: inner, gravity: 'center' }]).png().toFile(to);
  },
}));

vi.mock('../video-cf-tools', async (orig) => ({
  ...(await orig() as any),
  // 장 한 장 = 그 시각을 색으로 담은 그림(판정 AI 대신 답이 어느 장인지 알 수 있게)
  cfFrameAt: async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sharp = require('sharp');
    return sharp({ create: { width: 1080, height: 1920, channels: 3, background: '#cccccc' } }).png().toBuffer();
  },
}));

import sharp from 'sharp';
import { cfFlagsOf, cfLineSyllables, checkCfFile, judgeCfFrames, planCf, readCfBrief, readCfPlan, writeCfProductPrompt, type CfBrief, type CfMark, type CfPlan } from '../video-cf';
import { CF_PRODUCT_CUTS, CF_PRODUCT_FRAME_HITS, cfProductPlan, readCfMusic } from '../video-cf-product';
import { boxOf, castMarkText, givenLogo, judgeMarks, markSentences, markSide, markTimes, markVerdict, prepareCfPhoto, readCfPlace, readMark } from '../video-cf-mark';
import { cfNormalizeArgs, cfEngineProfile } from '../video-cf-tools';
import { fitNarration, musicStartOf } from '../cf-sound';
import { overlayTimes } from '../video-cf-dress';
import { cfOverlayHtml } from '../cf-overlay';
import { readAudioAnswer } from '../audio-engine';
import { musicPromptOf, readAudioBrief } from '../audio-studio';
import { writeTempBuffer } from '../image-studio';

afterAll(() => fs.rmSync(BASE, { recursive: true, force: true }));
beforeEach(() => { cut.fail = false; cut.tiny = false; });

const CO = 'c2140000-0000-4000-8000-0000000000a1';
const mark = (over: Partial<CfMark> = {}): CfMark => ({ on: [0, 0, 1, 1], box: [0.6, 0.3, 0.64, 0.34], side: 'right', front: 'right', sharp: false, ...over });
const PB = { format: 'product', brand: '온결', product: { name: '데일리 셔츠', use: '' }, event: { what: '', benefit: '', period: '' }, message: '구김이 적은 셔츠', tone: '', place: '', sound: { voice: 'warm', music: 'auto' } };
const brief = (over: any = {}): CfBrief => { const r = readCfBrief({ ...PB, ...over }); if (!r.ok) throw new Error(`${r.field} ${r.message}`); return r.value; };
const LINES = ['좋은 아침은 셔츠에서 시작돼요', '단정한 줄무늬', '구김이 적어 편안하게', '온결 데일리 셔츠'];
const ACTS = ['아침 햇살이 셔츠를 비춘다', '빛이 옷깃을 지나간다', '옷감 결이 또렷하게 보인다', '셔츠가 고요히 걸려 있다'];
const plan = (over: Partial<{ lines: string[]; actions: string[] }> = {}): CfPlan => cfProductPlan({ concept: '아침 셔츠', place: '밝은 흰 벽', lines: over.lines ?? LINES, actions: over.actions ?? ACTS });
const codes = (p: CfPlan, b: CfBrief = brief(), has = true) => cfFlagsOf(p, b, has).filter((f) => f.lock).map((f) => f.code);

describe('로고 자리 · 문장', () => {
  it('자리 = 상품 안 위치로 계산(화면 기준) · 6% 안 = 가운데 · 네모 꼴 밖 = null', () => {
    expect(markSide([0.6, 0.3, 0.66, 0.36])).toBe('right');
    expect(markSide([0.3, 0.3, 0.36, 0.36])).toBe('left');
    expect(markSide([0.47, 0.3, 0.55, 0.36])).toBe('center');
    expect(markSide([0.2, 0, 0.3, 0.1], [0.1, 0, 0.3, 1])).toBe('right');   // 상품이 그림 왼쪽에 있어도 상품 기준
    expect(boxOf([10, 10, 60, 60], 100, 100)).toEqual([0.1, 0.1, 0.6, 0.6]);
    for (const bad of [null, [1, 2, 3], ['1', 2, 3, 4], [50, 50, 50, 50], [80, 10, 114, 40], [-20, 10, 40, 40]]) expect(boxOf(bad, 100, 100)).toBe(bad === null ? null : undefined);   // 없다는 답(null)과 틀린 답(undefined)은 다름 · 그림 밖 = 틀린 답
    expect(boxOf([90, 10, 101, 40], 100, 100)).toEqual([0.9, 0.1, 1, 0.4]);
  });
  it('문장 = 화면 쪽 + 입은 사람 기준 반대쪽 + 여밈 · 선명한 그림은 보낼 때만 말함 · 가운데 = 쪽 말 없음', () => {
    const s = markSentences(mark(), 'striped shirt', { worn: true, closeup: true });
    expect(s).toContain('sits on the RIGHT side of the frame, which is the wearer\'s own left side');
    expect(s).toContain('normal un-mirrored picture');
    expect(s).toContain('the front panel on the RIGHT side of the frame lies on top');
    expect(s).toContain('The last reference image is a sharp enlarged close-up');
    const c = markSentences(mark({ side: 'center', front: null }), 'glass bottle', { worn: false, closeup: false });
    expect(c).not.toMatch(/LEFT|RIGHT|last reference image|buttonholes/);
    expect(castMarkText([])).toBe('');
    expect(castMarkText([{ mark: mark({ side: 'left' }), noun: 'navy coat' }])).toContain('navy coat sits on the LEFT side of that product');
    for (const t of [s, c]) expect(t).not.toContain('"');
  });
  it('읽기 = 바로 본 답과 뒤집어 본 답이 맞을 때만 로고 · 여밈을 씀', async () => {
    const buf = await sharp({ create: { width: 1400, height: 1400, channels: 3, background: '#ffffff' } }).png().toBuffer();   // AI 가 보는 크기 = 긴 변 1400
    const say = (a: any, z: any) => { let i = 0; return (async () => JSON.stringify(i++ === 0 ? a : z)) as any; };
    expect(await readMark(buf, CO, say({ mark: [900, 300, 1100, 500], count: 1, top: 'right' }, { mark: [300, 300, 500, 500], count: 1, top: 'left' }))).toMatchObject({ side: 'right', front: 'right', sharp: true });
    expect(await readMark(buf, CO, say({ mark: [900, 300, 960, 360], count: 1, top: 'right' }, { mark: [440, 300, 500, 360], count: 1, top: 'right' }))).toMatchObject({ side: 'right', front: null, sharp: false });
    expect(await readMark(buf, CO, say({ mark: [900, 300, 960, 360], count: 1, top: 'none' }, { mark: [900, 300, 960, 360], count: 1, top: 'none' }))).toBeNull();   // 뒤집어도 같은 자리 = 못 믿음
    expect(await readMark(buf, CO, say({ mark: null, count: 0, top: 'none' }, { mark: [1, 1, 60, 60], count: 1, top: 'none' }))).toBeNull();
    // 원래 표시가 둘인 상품(가슴 + 소매) = 어느 한쪽이라도 둘로 봄
    const two = await readMark(buf, CO, say({ mark: [900, 300, 1100, 500], count: 2, top: 'none' }, { mark: [300, 300, 500, 500], count: 1, top: 'none' }));
    expect(two).toMatchObject({ many: true });
    expect(await readMark(buf, CO, say({ mark: [900, 300, 1100, 500], count: 1, top: 'none' }, { mark: [300, 300, 500, 500], count: 1, top: 'none' }))).not.toHaveProperty('many');
  });
  it('틀린 답 = 한 번 더 물음 · 또 틀리면 던짐(「로고 없음」으로 접지 않음 · 사진 곁에 남기지도 않음)', async () => {
    const buf = await sharp({ create: { width: 1400, height: 1400, channels: 3, background: '#ffffff' } }).png().toBuffer();
    const out = { mark: [1250, 300, 1440, 500], count: 1, top: 'none' };   // 그림 밖
    const back = { mark: [0, 300, 150, 500], count: 1, top: 'none' };
    const say = (list: any[]) => { const left = [...list]; return (async () => JSON.stringify(left.length > 1 ? left.shift() : left[0])) as any; };
    expect(await readMark(buf, CO, say([out, back, { mark: [1250, 300, 1400, 500], count: 1, top: 'none' }]))).toMatchObject({ side: 'right' });
    await expect(readMark(buf, CO, say([out]))).rejects.toThrow('CF_MARK_READ');
    await expect(readMark(buf, CO, say([{ top: 'none' }]))).rejects.toThrow('CF_MARK_READ');
  });
  it('원래 표시가 여럿인 상품 = 하나뿐 · 반대쪽은 비었다고 적지 않음', () => {
    for (const t of [markSentences(mark({ many: true }), 'striped shirt', { worn: true, closeup: true }), castMarkText([{ mark: mark({ many: true }), noun: 'striped shirt' }])]) {
      expect(t).toContain('its own brand marks exactly where they are');
      expect(t).not.toMatch(/exactly one such mark|carries no mark|that one mark/);
    }
  });
});

describe('로고 관문 C-6 판정', () => {
  const v = (o: any) => markVerdict({ count: 1, side: 'right', wantSide: 'right', same: 'yes', mirrored: false, strict: true, ...o }).result;
  it('둘 · 반대쪽 · 뒤집힘 · 다른 모양 = 틀림 · 흐린 로고와 견줄 때는 모양으로 떨어뜨리지 않음', () => {
    expect(v({})).toBe('ok');
    expect(v({ count: 2 })).toBe('wrong');
    expect(v({ side: 'left' })).toBe('wrong');
    expect(v({ mirrored: true })).toBe('wrong');
    expect(v({ same: 'no' })).toBe('wrong');
    expect(v({ same: 'no', strict: false })).toBe('unclear');
    expect(v({ mirrored: true, strict: false })).toBe('wrong');   // 흐린 로고와 견줘도 뒤집힘이 분명하면 틀림(1228 접수)
    expect(v({ count: 2, many: true })).toBe('ok');   // 원래 표시가 둘인 상품
    expect(v({ side: 'left', many: true })).toBe('ok');
    expect(v({ count: 2, mirrored: true, many: true })).toBe('wrong');
    expect(v({ side: 'left', wantSide: null })).toBe('ok');   // 드는 상품 = 자리로 떨어뜨리지 않음
    expect(v({ side: null })).toBe('ok');
    expect(v({ side: 'center' })).toBe('ok');
  });
  it('볼 시각 = 컷마다 가운데가 꼭 들어가고 컷 바뀜 0.2초 안은 뺌 · 10장까지', () => {
    const t = markTimes([4, 7.4, 11], 15);
    for (const m of [2, 5.7, 9.2, 13]) expect(t).toContain(m);
    expect(t.length).toBeLessThanOrEqual(10);
    expect(t.every((x) => [4, 7.4, 11].every((s) => Math.abs(s - x) > 0.2))).toBe(true);
  });
});

describe('로고 관문 = 틀린 장만 따로 다시 읽음', () => {
  const run = async (again: 'wrong' | 'ok' | 'unclear' | 'gone', over: any = {}) => {
    const dir = path.join(BASE, `gate-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(dir, { recursive: true });
    const buf = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#335577' } }).jpeg().toBuffer();
    let asks = 0;
    const call = (async (p: any) => {
      const frames = Number(/장 (\d+)장/.exec(p.userMessage)?.[1] ?? 0);
      if (p.system.includes('"frames"')) { asks++; if (over.half && asks === 1) return JSON.stringify({ frames: Array.from({ length: frames }, (_, i) => ({ i: i + 1, front: null })) }); return JSON.stringify({ frames: Array.from({ length: frames }, (_, i) => ({ i: i + 1, marks: over.none || (again === 'gone' && frames === 1) ? [] : [[430, 300, 480, 350].map((n) => (frames === 1 ? n * 1.5 : n))], front: [100, 100, 620, 1200].map((n) => (frames === 1 ? n * 1.5 : n)) })) }); }   // 다시 읽는 장 = 1080 폭(1.5배)
      const n = Number(/조각 (\d+)장/.exec(p.userMessage)![1]);
      return JSON.stringify({ shots: Array.from({ length: n }, (_, i) => ({ i: i + 1, same: (n > 1 && i === 1) || (n === 1 && again === 'wrong') ? 'no' : n === 1 && again === 'unclear' ? 'unclear' : 'yes', ...(over.noMirror ? {} : { mirrored: false }) })) });
    }) as any;
    const out = await judgeMarks({ file: 'f', dir, scenes: [4, 7.4, 11], durationSec: 15, companyId: CO, products: [{ n: 1, photo: buf, ref: buf, mark: mark(), wear: true, strict: true }] }, call);
    return { ...out, asks, files: fs.readdirSync(dir).sort() };
  };
  it('다시 봐도 틀림 = 한 장이라도 탈락 · 다시 보니 맞음 = 통과(흔들림으로 적음) · 조각은 틀린 장부터 남김', async () => {
    const bad = await run('wrong');
    expect(bad.check).toMatchObject({ gate: 'C-6', ok: false });
    expect(bad.check.notes[0]).toContain('로고 모양이 다름');
    expect(bad.marks[0].shots[0]).toMatchObject({ n: 1, result: 'wrong' });
    expect(bad.files).toEqual(['mark-p1-1.jpg', 'mark-p1-2.jpg', 'mark-p1-3.jpg', 'mark-p1-4.jpg', 'mark-p1-ref.jpg']);
    expect(bad.asks).toBe(2);
    const fine = await run('ok');
    expect(fine.check).toMatchObject({ ok: true, notes: [] });
    expect(fine.marks[0].shots[0].result).toBe('flicker');
    // 다시 봐도 가릴 수 없음 · 크게 보니 로고를 못 찾음 = 맞다고 적지 않음(화면에서 사람이 봄)
    for (const again of ['unclear', 'gone'] as const) {
      const eye = await run(again);
      expect(eye.check.ok).toBe(true);
      expect(eye.marks[0].shots.map((s) => s.result)).not.toContain('flicker');
      expect(eye.marks[0].shots[0]).toMatchObject({ n: 1, result: 'unclear', why: '로고 모양이 다름' });   // 맞는 장에 밀려 사라지지 않음
      expect(eye.marks[0].shots).toHaveLength(4);
    }
  });
  it('답에 칸이 빠짐 = 「로고 없음 · 안 뒤집힘」으로 읽지 않고 한 번 더 물음 · 또 빠지면 던짐', async () => {
    const half = await run('ok', { half: true });
    expect([half.check.ok, half.asks]).toEqual([true, 3]);
    await expect(run('ok', { noMirror: true })).rejects.toThrow('CF_MARK_COMPARE');
  });
  /** 표시가 둘인 상품 — boxes = 첫 판독(720 폭)의 두 자리 · flip = 뒤집혀 보인 것 · again = 다시 읽을 때 찾은 것(번호 · 없으면 둘 다 그대로) */
  const pair = async (boxes: number[][], flip: number[], again?: number[]) => {
    const dir = path.join(BASE, `pair-${Math.random().toString(36).slice(2)}`);
    fs.mkdirSync(dir, { recursive: true });
    const buf = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#335577' } }).jpeg().toBuffer();
    let close = false;
    const call = (async (p: any) => {
      if (p.system.includes('"frames"')) {
        const n = Number(/장 (\d+)장/.exec(p.userMessage)![1]);
        close = n === 1;
        const marks = close ? (again ?? [0, 1]).map((k) => boxes[k].map((v) => v * 1.5)) : boxes;   // 다시 읽는 장 = 1080 폭
        return JSON.stringify({ frames: Array.from({ length: n }, (_, i) => ({ i: i + 1, marks, front: null })) });
      }
      const n = Number(/조각 (\d+)장/.exec(p.userMessage)![1]);
      return JSON.stringify({ shots: Array.from({ length: n }, (_, i) => ({ i: i + 1, same: 'yes', mirrored: !(close && again) && flip.includes(i % 2) })) });
    }) as any;
    const out = await judgeMarks({ file: 'f', dir, scenes: [4, 7.4, 11], durationSec: 15, companyId: CO, products: [{ n: 1, photo: buf, ref: buf, mark: mark({ many: true }), wear: true, strict: true }] }, call);
    const m = await sharp(path.join(dir, 'mark-p1-1.jpg')).metadata();
    return { ...out, top: out.marks[0].shots[0], wide: m.width! > m.height! };
  };
  const FAR = [[200, 300, 250, 350], [400, 300, 520, 330]];    // 멀리 떨어진 둘 · 첫째 = 네모 · 둘째 = 가로로 긺(남긴 조각이 어느 것인지 가림)
  const CLOSE = [[275, 275, 325, 325], [320, 290, 380, 305]];  // 가운데끼리 8% 안
  it('원래 표시가 둘인 상품 = 표시마다 견줌 · 둘째 것만 뒤집혀도 그 장을 다시 읽어 탈락 · 둘 다 맞으면 통과', async () => {
    const bad = await pair(FAR, [1]);
    expect(bad.check.ok).toBe(false);
    expect(bad.check.notes[0]).toContain('뒤집힘');
    expect((await pair(FAR, [])).check.ok).toBe(true);
  });
  it('다시 읽을 때 = 표시마다 짝을 찾음 · 틀렸던 표시를 놓치면 「사진과 같아요」가 아니라 그 표시를 눈으로 볼 장으로 남김', async () => {
    expect((await pair(FAR, [1], [0, 1])).top.result).toBe('flicker');
    expect((await pair(CLOSE, [0, 1], [0, 1])).top.result).toBe('flicker');
    for (const [boxes, flip, again, wide] of [
      [FAR, [1], [0], true], [FAR, [0, 1], [0], true], [FAR, [0, 1], [1], false],          // 멀리 떨어진 둘
      [CLOSE, [0, 1], [0], true], [CLOSE, [0, 1], [1], false], [CLOSE, [1], [0], true],    // 가까운 둘 = 하나의 맞음을 두 번 쓰지 않음
    ] as Array<[number[][], number[], number[], boolean]>) {
      const r = await pair(boxes, flip, again);
      expect(r.check.ok).toBe(true);
      expect(r.top).toMatchObject({ result: 'unclear', why: '로고 좌우가 뒤집힘' });
      expect(r.marks[0].shots.some((s) => s.result === 'flicker')).toBe(false);
      expect([boxes === FAR, flip, again, r.wide]).toEqual([boxes === FAR, flip, again, wide]);
    }
  });
  it('로고가 한 장도 안 보임 = 통과 · 답 꼴이 틀림 = 던짐(통과로 접지 않음)', async () => {
    expect((await run('ok', { none: true })).check.ok).toBe(true);
    const buf = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#335577' } }).jpeg().toBuffer();
    await expect(judgeMarks({ file: 'f', dir: BASE, scenes: [4], durationSec: 15, companyId: CO, products: [{ n: 1, photo: buf, ref: buf, mark: mark(), wear: true, strict: true }] }, (async () => '{}') as any)).rejects.toThrow('CF_MARK_FIND');
  });
});

describe('사진 다듬기 · 로고 사진', () => {
  const photo = async (w = 600, h = 800) => writeTempBuffer(CO, await sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: Math.floor(Math.random() * 255), b: Math.floor(Math.random() * 255) } } }).jpeg().toBuffer(), { kind: 'source', ext: 'jpg', mime: 'image/jpeg', width: null, height: null });
  const read = { face: true, exposed: false, kind: 'top', wearer: 'man', length: 'long', noun: 'striped shirt', look: 'a striped shirt' };
  /** 읽기 두 번(올린 사진 · 다듬은 사진) + 자리 + 로고 둘 + 같은 상품인가 */
  const ai = (o: { after?: any; good?: boolean; tidy?: boolean } = {}) => {
    let reads = 0;
    return (async (p: any) => {
      if (p.source === 'video-cf-photo-read') return JSON.stringify(reads++ === 0 ? read : { ...read, face: false, ...o.after });
      if (p.system.includes('"tidy"')) return JSON.stringify({ tidy: o.tidy ?? false, box: [100, 200, 500, 700] });
      if (p.system.includes('"good"')) return JSON.stringify({ good: o.good ?? true });
      return JSON.stringify({ mark: null, count: 0, top: 'none' });
    }) as any;
  };
  it('얼굴이 있는 캡처 → 상품만 · 같은 상품 확인까지 되면 새 사진', async () => {
    const id = await photo();
    const out = await prepareCfPhoto(CO, id, ai());
    expect(out.changed).toBe(true);
    expect(out.tempId).not.toBe(id);
  });
  it('어떤 실패든 올린 사진 그대로 — 누끼 오류 · 너무 조금 남음 · 다른 종류 · 얼굴이 남음 · 다른 상품', async () => {
    const same = async (a: any) => { const id = await photo(); expect(await prepareCfPhoto(CO, id, a)).toEqual({ tempId: id, changed: false }); };
    cut.fail = true; await same(ai()); cut.fail = false;
    cut.tiny = true; await same(ai()); cut.tiny = false;
    await same(ai({ after: { kind: 'bag' } }));
    await same(ai({ after: { face: true } }));
    await same(ai({ good: false }));
  });
  it('단정한 상품 사진(얼굴 없음) = 손대지 않음', async () => {
    const id = await photo();
    const calls: string[] = [];
    const a = (async (p: any) => { calls.push(p.source); return p.source === 'video-cf-photo-read' ? JSON.stringify({ ...read, face: false }) : p.system.includes('"tidy"') ? JSON.stringify({ tidy: true, box: [0, 0, 600, 800] }) : JSON.stringify({ mark: null, count: 0, top: 'none' }); }) as any;
    expect(await prepareCfPhoto(CO, id, a)).toEqual({ tempId: id, changed: false });
    expect(calls.filter((c) => c === 'video-cf-photo-read')).toHaveLength(1);
  });
  it('자리 읽기 답은 사진 곁에 남아 다시 묻지 않음 · AI 오류 = null(사진을 막지 않음)', async () => {
    const id = await photo();
    let n = 0;
    const a = (async (p: any) => { n++; return p.system.includes('"tidy"') ? JSON.stringify({ tidy: true, box: [0, 0, 600, 800] }) : JSON.stringify({ mark: null, count: 0, top: 'none' }); }) as any;
    await readCfPlace(CO, id, a);
    const first = n;
    expect(await readCfPlace(CO, id, a)).toMatchObject({ tidy: true, mark: null });
    expect(n).toBe(first);
    expect(await readCfPlace(CO, await photo(), (async () => { throw new Error('ai'); }) as any)).toBeNull();
  });
  it('로고 사진의 문 = 다름 · 흐림 · 작음 · 상품에 로고 없음을 접수 전에 거절 · 통과한 조각은 다시 묻지 않음', async () => {
    const product = await photo(1000, 1000);
    const place = { tidy: true, box: [0, 0, 1000, 1000] };
    const say = (o: any, seen: string[] = []) => (async (p: any) => {
      seen.push(p.source);
      if (p.source === 'video-cf-photo-read') return JSON.stringify({ ...read, face: false, kind: 'other' });
      if (p.system.includes('"tidy"')) return JSON.stringify(place);
      if (p.system.includes('"same"')) return JSON.stringify(o);
      return JSON.stringify(seen.filter((x) => x === 'video-cf-place').length % 2 ? { mark: [340, 300, 400, 360], count: 1, top: 'none' } : { mark: [1000, 300, 1060, 360], count: 1, top: 'none' });
    }) as any;
    const logo = () => photo(900, 900);
    const code = async (o: any) => { const r = await givenLogo(CO, await logo(), product, say(o)); return r.ok ? 'ok' : r.code; };
    expect(await code({ same: 'no', clear: true, box: null })).toBe('LOGO_DIFFERENT');
    expect(await code({ same: 'yes', clear: false, box: null })).toBe('LOGO_SMALL');
    expect(await code({ same: 'yes', clear: true, box: [10, 10, 110, 90] })).toBe('LOGO_SMALL');
    expect(await code({ same: 'yes', clear: true, box: [820, 100, 930, 180] })).toBe('LOGO_UNREAD');   // 그림 밖 좌표 = 그림 전체로 읽지 않음
    expect(await code({ same: 'yes', clear: true })).toBe('LOGO_UNREAD');
    // 얼굴 · 노출을 확인하지 못한 로고 사진 = 받지 않음
    await readCfPlace(CO, product, say({}));
    const blind = (async (p: any) => { if (p.source === 'video-cf-photo-read') return '{}'; return JSON.stringify({ same: 'yes', clear: true, box: [100, 100, 800, 800] }); }) as any;
    expect(await givenLogo(CO, await logo(), product, blind)).toMatchObject({ ok: false, code: 'LOGO_UNREAD' });
    const l = await logo();
    const seen: string[] = [];
    expect((await givenLogo(CO, l, product, say({ same: 'unclear', clear: true, box: [100, 100, 800, 800] }, seen))).ok).toBe(true);
    const n = seen.length;
    expect((await givenLogo(CO, l, product, say({ same: 'no', clear: false, box: null }, seen))).ok).toBe(true);
    expect(seen.length).toBe(n);
    const bare = await photo(1000, 1000);
    const none = (async (p: any) => (p.system.includes('"tidy"') ? JSON.stringify(place) : JSON.stringify({ mark: null, count: 0, top: 'none' }))) as any;
    expect(await givenLogo(CO, await logo(), bare, none)).toMatchObject({ ok: false, code: 'LOGO_NO_MARK' });
    expect(await givenLogo(CO, 'c2140000-0000-4000-8000-00000000dead', product, none)).toMatchObject({ ok: false, code: 'LOGO_GONE' });
  });
});

describe('상품 CF 의뢰 · 대본', () => {
  it('업종 칸이 없어도 되고 소리 칸은 필수 · 모델 · 출연 · 예시와 함께 = 거절 · 서버만 쓰는 칸은 버림', () => {
    expect(brief()).toMatchObject({ format: 'product', industry: 'commerce', sound: { voice: 'warm', music: 'auto' } });
    const no = (o: any) => { const r = readCfBrief({ ...PB, ...o }); return r.ok ? 'ok' : r.field; };
    expect(no({ sound: undefined })).toBe('sound');
    expect(no({ sound: { voice: 'x', music: 'auto' } })).toBe('sound');
    expect(no({ sound: { voice: null, music: { audioJobId: '../x', take: 1 } } })).toBe('sound');
    expect(no({ model: 'yuna' })).toBe('format');
    expect(no({ cast: { people: [], products: [] } })).toBe('format');
    expect(no({ format: 'x' })).toBe('format');
    expect(no({ industry: 'nope' })).toBe('industry');
    const r = brief({ marks: [mark()], sound: { voice: null, music: 'none', now: { file: '../../x', song: false, title: '' } } });
    expect(r.marks).toBeUndefined();
    expect(r.sound).toEqual({ voice: null, music: 'none' });
    expect(readCfBrief({ ...PB, format: undefined, industry: 'fashion' })).toMatchObject({ ok: true, value: expect.not.objectContaining({ format: expect.anything(), sound: expect.anything() }) });
    expect(readCfMusic({ audioJobId: CO, take: 4 })).toBeNull();
  });
  it('대본 = 네 줄 · 네 장면만 읽고 컷 틀은 서버 값 · 사람 CF 대본과 섞이면 잠금', () => {
    const r = readCfPlan({ ...plan(), cuts: plan().cuts.map((c) => ({ ...c, t0: 99, shot: 'waist' })), outfit: '드레스' });
    if (!r.ok) throw new Error(r.message);
    expect(r.value.cuts.map((c) => [c.t0, c.t1])).toEqual(CF_PRODUCT_CUTS.map((c) => [c.t0, c.t1]));
    expect(r.value.outfit).toBe('');
    expect(codes(r.value)).toEqual([]);
    expect(codes(r.value, brief(), false)).toEqual(['PRODUCT_PHOTO']);
    const people = readCfBrief({ ...PB, format: undefined, sound: undefined, industry: 'fashion' });
    if (!people.ok) throw new Error('people');
    expect(codes(r.value, people.value)).toEqual(['PLAN_FORMAT']);
    expect(readCfPlan({ ...plan(), script: plan().script.slice(1) })).toMatchObject({ ok: false, field: 'script' });
  });
  it('줄이 장면보다 김 · 장면에 사람 · 손 · 지어낸 할인 = 잠금', () => {
    expect(codes(plan({ lines: [LINES[0], '아주 아주 길고 길게 이어지는 줄무늬 이야기', LINES[2], LINES[3]] }))).toContain('LINE_LONG');
    for (const a of ['모델이 셔츠를 걸친다', '손으로 옷감을 만진다', '하얀 손가락이 지나간다']) expect(codes(plan({ actions: [a, ...ACTS.slice(1)] }))).toContain('PRODUCT_PEOPLE');
    for (const a of ['햇살이 손잡이를 비춘다', '바람이 손수건 결을 살린다']) expect(codes(plan({ actions: [a, ...ACTS.slice(1)] }))).toEqual([]);
    expect(codes(plan({ lines: [LINES[0], '지금 반값 할인', LINES[2], LINES[3]] })).length).toBeGreaterThan(0);
  });
  it('화면이 보내는 본문 그대로 짜기 → 다시 판정이 이어짐', async () => {
    const seen: any[] = [];
    const out = await planCf(brief(), { hasProduct: true, companyId: CO, seen: { look: 'a striped cotton shirt', near: true } }, (async (p: any) => { seen.push(p); return JSON.stringify({ concept: '아침 셔츠', place: '밝은 흰 벽', script: LINES, cuts: ACTS }); }) as any);
    if (!out.ok) throw new Error(out.message);
    expect(seen).toHaveLength(1);
    expect(seen[0].userMessage).toContain('상품에 붙은 로고를 크게');
    const back = readCfPlan(JSON.parse(JSON.stringify(out.plan)));
    expect(back.ok && codes(back.value)).toEqual([]);
    expect(cfLineSyllables(out.plan)).toHaveLength(4);
    expect(await planCf(brief(), { hasProduct: true, companyId: CO }, (async () => '{"script": []}') as any)).toMatchObject({ ok: false, code: 'CF_PLAN_FAILED' });
  });
});

describe('상품 CF 엔진 글 · 관문', () => {
  const parts = { style: 'high-key natural daylight with crisp clean whites', productLook: 'a long-sleeved striped cotton shirt', productNoun: 'striped shirt', setting: 'hangs on a plain oak hanger against a plain white wall', static: 'a plain white wall with one oak peg and soft window light', cuts: ['soft light washes over it', 'light slides along the fabric', 'the weave shows clearly', 'it hangs still'] };
  const write = (over: any = {}, near = true) => writeCfProductPrompt({ plan: plan(), brief: brief(), companyId: CO, productImage: { media_type: 'image/png', data: 'AA' }, logo: near ? { near: true, text: (n) => markSentences(mark({ sharp: true }), n, { worn: false, closeup: true }) } : null }, (async () => JSON.stringify({ ...parts, ...over })) as any);
  it('사람 없음 · 대사 0(따옴표 0) · 로고가 또렷하면 셋째 컷이 로고 · 아니면 소재', async () => {
    const a = await write();
    if (!a.ok) throw new Error(a.message);
    expect(a.prompt).not.toContain('"');
    expect(a.prompt).toContain('CLOSE-UP of the brand mark on the striped shirt');
    expect(a.prompt).toContain('No people, no hands, no face, no mannequin');
    expect(a.prompt).toContain('Cut 4 (11.00-15.00s)');
    const b = await write({}, false);
    expect(b.ok && b.prompt).toContain('CLOSE-UP of the material and finish');
    expect(b.ok && b.prompt).not.toContain('last reference image');
  });
  it('쓴 글에 사람 · 손 · 한글 · 숫자 · 컷 수가 틀리면 실패', async () => {
    for (const bad of [{ cuts: ['a hand lifts it', ...parts.cuts.slice(1)] }, { static: 'a woman by the wall' }, { style: '밝은 빛' }, { productLook: 'a shirt with 5 buttons' }, { cuts: parts.cuts.slice(1) }]) expect((await write(bad)).ok).toBe(false);
  });
  it('엔진 본문 = 소리를 끔(상품 CF 만) · 소리 줄 0 은 상품 CF 에서만 통과', () => {
    const d = cfEngineProfile('alibaba/happy-wan/reference-to-video').draftBody;
    expect(d('P', ['a'], { silent: true })).toMatchObject({ generate_audio: false });
    expect(d('P', ['a'])).toMatchObject({ generate_audio: true });
    const p = { durationSec: 15, width: 1080, height: 1920, videoStreams: 1, audioStreams: 0, decodedOk: true };
    expect(checkCfFile(p).ok).toBe(false);
    expect(checkCfFile(p, { silent: true }).ok).toBe(true);
    expect(checkCfFile({ ...p, audioStreams: 2 }, { silent: true }).ok).toBe(false);
  });
  it('화면 판정 = 상품 깨짐은 이어진 두 장일 때만 · 사람 · 손은 한 장이라도', () => {
    const j = (frames: any[]) => judgeCfFrames(JSON.stringify({ frames }), 10, 0.5, CF_PRODUCT_FRAME_HITS, ['product_broken']).ok;
    expect(j([])).toBe(true);
    expect(j([{ i: 3, hits: ['product_broken'] }])).toBe(true);
    expect(j([{ i: 3, hits: ['product_broken'] }, { i: 4, hits: ['product_broken'] }])).toBe(false);
    expect(j([{ i: 5, hits: ['hand'] }])).toBe(false);
    expect(j([{ i: 5, hits: ['phone'] }])).toBe(false);   // 표 밖 = 모르는 답 = 탈락
  });
});

describe('소리 · 얹기', () => {
  it('나레이션 = 컷마다 앉히고 넘치면 가장 덜 빠르게 · 1.2배로도 안 들어가면 null', () => {
    const starts = [0, 4, 7.4, 11];
    const a = fitNarration([2.4, 2, 2.2, 2.5], starts)!;
    expect(a.tempo).toBe(1);
    expect(a.at[0]).toBeCloseTo(0.25, 2);
    expect(a.at.every((t, i) => t >= starts[i] + 0.24)).toBe(true);
    const b = fitNarration([2.4, 2, 2.2, 3.9], starts)!;
    expect(b.tempo).toBeGreaterThan(1);
    expect(b.end[3]).toBeLessThanOrEqual(14.6);
    expect(fitNarration([6, 6, 6, 6], starts)).toBeNull();
  });
  it('15초 자리 = 마지막 큰 소리가 13.1초쯤 오게 · 큰 끝이 없으면 앞에서', () => {
    const env = Array.from({ length: 900 }, (_, i) => (i > 780 ? 0.001 : i === 780 ? 0.9 : 0.3));   // 45초 · 39초에 마지막 큰 소리
    const s = musicStartOf(env);
    expect(s).toBeGreaterThan(24.5);
    expect(s).toBeLessThan(27.5);
    expect(musicStartOf(Array.from({ length: 200 }, () => 0.2))).toBe(0);
  });
  it('소리 · 글자 그림이 없으면 인자 배열이 옛것과 같음 · 있으면 소리는 그 파일 · 그림은 시각마다', () => {
    const base = { inAbs: 'i', outAbs: 'o', markAbs: 'm', stage: 'draft' as const, width: 1080, height: 1920, markFrom: 11, once: true };
    expect(cfNormalizeArgs({ ...base, overlays: [] })).toEqual(cfNormalizeArgs(base));
    const plain = cfNormalizeArgs(base);
    expect(plain[plain.indexOf('-filter_complex') + 1]).toMatch(/^\[0:v\]scale=480:854:flags=lanczos,setsar=1,format=yuv420p\[v\];\[1:v\]scale=\d+:-1\[m\];\[v\]\[m\]overlay=/);
    expect(plain).toContain('0:a:0');
    const a = cfNormalizeArgs({ ...base, sound: 's.wav', overlays: [{ abs: 'c1.png', from: 0.2, to: 4.1 }, { abs: 'b.png', from: 11, to: 16 }] });
    expect(a.filter((x) => x === '-i')).toHaveLength(5);
    expect(a).toContain('2:a:0');
    const g = a[a.indexOf('-filter_complex') + 1];
    expect(g).toContain("[3:v]scale=480:854[g0];[v][g0]overlay=0:0:enable='between(t,0.20,4.10)'[v0]");
    expect(g).toContain('[v1][m]overlay=');
  });
  it('글자 그림 구간 = 줄 시작부터 다음 줄 앞까지 · 마지막 = 브랜드 화면이 끝까지', () => {
    expect(overlayTimes([0.25, 4.25, 7.65, 11.25])).toEqual([{ from: 0.2, to: 4.2 }, { from: 4.2, to: 7.6000000000000005 }, { from: 7.6000000000000005, to: 11.2 }, { from: 11.2, to: 16 }]);
  });
  it('글자 그림 = 고객 글을 그대로 넣지 않음(꺾쇠 · 따옴표) · 긴 브랜드는 작게', () => {
    const h = cfOverlayHtml({ kind: 'brand', brand: '<img src=x>"', product: 'a&b', logo: null }, null);
    expect(h).not.toContain('<img src=x>');
    expect(h).toContain('a&amp;b');
    expect(cfOverlayHtml({ kind: 'brand', brand: '빈폴', product: '', logo: null }, null)).toContain('132px');
    expect(cfOverlayHtml({ kind: 'brand', brand: '아주긴브랜드이름입니다', product: '', logo: null }, null)).toContain('72px');
  });
});

describe('음원 스튜디오', () => {
  it('만들기 칸 = 종류마다 필요한 것만 · 표 밖 느낌 · 목소리 = 거절', () => {
    expect(readAudioBrief('bgm', { mood: 'calm', note: ' 커피  향 ' })).toEqual({ ok: true, value: { kind: 'bgm', mood: 'calm', note: '커피 향' } });
    const no = (k: any, b: any) => { const r = readAudioBrief(k, b); return r.ok ? 'ok' : r.field; };
    expect(no('bgm', { mood: 'toString' })).toBe('mood');
    expect(no('song', { mood: 'calm', brand: '온결' })).toBe('lyrics');
    expect(no('song', { mood: 'calm', lyrics: '가사' })).toBe('brand');
    expect(no('voice', { text: 'a'.repeat(301), voice: 'warm' })).toBe('text');
    expect(no('voice', { text: '안녕', voice: 'x' })).toBe('voice');
    expect(no('x', {})).toBe('kind');
  });
  it('세 곡은 악기가 서로 다르고 배경음악에는 노래가 없음 · 노래는 가사 그대로', () => {
    const b = { kind: 'bgm' as const, mood: 'city' as const, note: '' };
    expect(new Set([1, 2, 3].map((n) => musicPromptOf(b, n))).size).toBe(3);
    expect(musicPromptOf(b, 1)).toContain('no vocals');
    expect(musicPromptOf({ kind: 'song', mood: 'city', brand: '온결', note: '', lyrics: '[Chorus]\n온결 온결' }, 1)).toContain('[Chorus]\n온결 온결');
  });
  it('엔진 답 = 소리 꺼냄 · 막힘 코드 구분 · 소리 없음 = 실패 · 머리 없는 PCM = WAV 로', () => {
    const ok = readAudioAnswer(200, { steps: [{ type: 'model_output', content: [{ type: 'audio', data: Buffer.from('ID3x').toString('base64'), mime_type: 'audio/mpeg' }] }] });
    expect(ok.ok && ok.buf.toString()).toBe('ID3x');
    expect(readAudioAnswer(400, { error: { code: 'prohibited_content', message: 'm' } })).toMatchObject({ ok: false, blocked: true });
    expect(readAudioAnswer(500, {})).toMatchObject({ ok: false, blocked: false });
    expect(readAudioAnswer(200, { steps: [] })).toMatchObject({ ok: false });
    const pcm = readAudioAnswer(200, { steps: [{ type: 'model_output', content: [{ type: 'audio', data: Buffer.alloc(100).toString('base64'), mime_type: 'audio/L16;rate=24000' }] }] });
    expect(pcm.ok && [pcm.buf.subarray(0, 4).toString(), pcm.buf.readUInt32LE(24), pcm.buf.length, pcm.mime]).toEqual(['RIFF', 24000, 144, 'audio/wav']);
  });
});

it('모델 이름은 고객에게 가는 글 · 화면 표에 없음', () => {
  const src = ['audio-studio.ts', 'video-cf-dress.ts', 'video-cf-product.ts', 'video-cf-mark.ts'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
  expect(src).not.toMatch(/lyria|gemini-3|happy-wan|elevenlabs/i);
});
