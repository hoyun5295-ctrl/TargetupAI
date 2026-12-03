// replaces: none
/**
 * ★ 2026-12-03 맞춤 제안 주소 정제(설계서 docs/2026-12-03-pitch-template-design.md §10)
 *   ① 열람 기록 = JBN 방문 기록 CT(public-visits) 재사용 · 제안 페이지만 「본 쪽」 · JBN SQL 은 옛 글자 그대로
 *   ② 포스터 틀 = 제품 사진 색감에 가까운 대표색(Harold 「오른쪽은 좀...?」 = 민트 바탕 + 은색 튜브)
 *   기대값 = 손으로 정한 픽셀 · 손으로 계산한 거리 · 설계서의 SQL 갈래.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
const h = vi.hoisted(() => ({ sql: [] as Array<{ text: string; params: unknown[] }> }));
vi.mock('../../config/database', () => ({
  query: vi.fn(async (text: string, params: unknown[] = []) => { h.sql.push({ text, params }); return { rows: [], rowCount: 0 }; }),
  pool: { query: vi.fn(async () => ({ rows: [] })), connect: vi.fn() },
}));

import { parseVisitStart, parseVisitBeat, recordVisitBeat, loadPublicVisits, pitchVisitPage } from '../public-visits';
import { productToneFromPng, accentTone, toneDistance, dominantColorFromPng } from '../sales-outreach-media';
import { pickTemplate, pickTemplateByTone, outreachTemplatePool } from '../sales-outreach-produce';

beforeEach(() => { h.sql = []; });

const ID = '6f1c2a3b-4d5e-4f60-8a71-b2c3d4e5f607';
const BK = '0a1b2c3d-4e5f-4a6b-9c7d-8e9fa0b1c2d3';
const PITCH = 'pitch-abcdef12';

describe('① 열람 기록 — 제안 페이지 = public_page_visits 의 pitch-앞 8자', () => {
  it('페이지 이름 = pitch-소문자 16진수 8자만 · 그 밖 = 받지 않음', () => {
    expect(pitchVisitPage('abcdef12')).toBe(PITCH);
    expect(parseVisitStart({ id: ID, browserKey: BK, page: PITCH })?.page).toBe(PITCH);
    for (const bad of ['pitch-ABCDEF12', 'pitch-abcdef1', 'pitch-abcdef123', 'pitch-', 'pitchabcdef12', 'pitch-abcdef12 ']) {
      expect(parseVisitStart({ id: ID, browserKey: BK, page: bad }), bad).toBeNull();
    }
  });
  it('본 쪽(maxSlide) = 제안 페이지만 0 ~ 63 정수 · JBN 이 보내면 버림 · 꼴이 틀리면 null(머문 시간은 그대로 받음)', () => {
    expect(parseVisitBeat({ id: ID, browserKey: BK, page: PITCH, seconds: 10, maxSlide: 13 })).toMatchObject({ seconds: 10, maxSlide: 13 });
    expect(parseVisitBeat({ id: ID, browserKey: BK, page: PITCH, seconds: 10, maxSlide: 0 })?.maxSlide).toBe(0);
    for (const bad of [-1, 64, 2.5, '3', null, undefined, NaN]) {
      expect(parseVisitBeat({ id: ID, browserKey: BK, page: PITCH, seconds: 10, maxSlide: bad }), String(bad)).toMatchObject({ seconds: 10, maxSlide: null });
    }
    expect(parseVisitBeat({ id: ID, browserKey: BK, page: 'jbn', seconds: 10, maxSlide: 5 })?.maxSlide).toBeNull();
  });
  it('JBN 신호 SQL = max_slide 글자 0 · 인자 6개(칸 추가 DDL 전에 배포돼도 JBN 기록은 그대로)', async () => {
    await recordVisitBeat(parseVisitBeat({ id: ID, browserKey: BK, page: 'jbn', seconds: 10, maxSlide: 5 })!);
    expect(h.sql).toHaveLength(1);
    expect(h.sql[0].text).not.toContain('max_slide');
    expect(h.sql[0].params).toHaveLength(6);
    // 직접 부르는 쪽이 maxSlide 를 빼도(실 PG 시험 c145 가 그렇게 부른다) = 같은 옛 SQL
    h.sql = [];
    await recordVisitBeat({ id: ID, page: 'jbn', browserKey: BK, seconds: 10 });
    expect(h.sql[0].text).not.toContain('max_slide');
    expect(h.sql[0].params).toHaveLength(6);
  });
  it('제안 페이지 신호 SQL = 가장 멀리 간 쪽만 남김(GREATEST) · 7번째 인자 = 쪽', async () => {
    await recordVisitBeat(parseVisitBeat({ id: ID, browserKey: BK, page: PITCH, seconds: 10, maxSlide: 9 })!);
    expect(h.sql[0].text).toContain('max_slide = GREATEST(COALESCE(max_slide, 0), $7::int)');
    expect(h.sql[0].params).toHaveLength(7);
    expect(h.sql[0].params[6]).toBe(9);
    // 쪽 꼴이 틀린 제안 페이지 신호 = JBN 과 같은 SQL(쪽 칸을 건드리지 않음)
    h.sql = [];
    await recordVisitBeat(parseVisitBeat({ id: ID, browserKey: BK, page: PITCH, seconds: 10, maxSlide: 'x' })!);
    expect(h.sql[0].text).not.toContain('max_slide');
  });
  it('불러오기 SQL = 제안 페이지만 w.max_slide 를 읽는다 · JBN = NULL 자리(옛 표에서도 돈다)', async () => {
    await loadPublicVisits('jbn' as any, 7, async () => new Map()).catch(() => {});
    const jbn = h.sql.map((s) => s.text).join('\n');
    expect(jbn).not.toContain('w.max_slide');
    h.sql = [];
    await loadPublicVisits(pitchVisitPage('abcdef12'), 7, async () => new Map()).catch(() => {});
    expect(h.sql.map((s) => s.text).join('\n')).toContain('w.max_slide');
  });
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PNG } = require('pngjs');
const makePng = (w: number, hgt: number, paint: (x: number, y: number) => [number, number, number, number]): Buffer => {
  const png = new PNG({ width: w, height: hgt });
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; const [r, g, b, a] = paint(x, y); png.data[i] = r; png.data[i + 1] = g; png.data[i + 2] = b; png.data[i + 3] = a; }
  return PNG.sync.write(png) as Buffer;
};
/** 가운데 세로 튜브(가로 40%) · 바깥 = 투명 */
const tube = (paint: (x: number, y: number) => [number, number, number]) =>
  makePng(100, 100, (x, y) => (x >= 30 && x < 70 ? [...paint(x, y), 255] as [number, number, number, number] : [0, 0, 0, 0]));
const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

describe('② 제품 색감 — productToneFromPng', () => {
  it('은색 튜브(회색 그러데이션) = 무채', () => {
    const t = productToneFromPng(tube((_x, y) => { const v = 150 + Math.round(y * 0.7); return [v, v, v + 4]; }))!;
    expect(t.neutral).toBe(true);
  });
  it('빨간 튜브 = 색 있음 · 색상 0° 근처', () => {
    const t = productToneFromPng(tube(() => [200, 30, 40]))!;
    expect(t.neutral).toBe(false);
    expect(hueGap(t.hue, 0)).toBeLessThan(12);
  });
  it('은색 몸통에 작은 빨간 글씨(몸통의 30% 미만) = 무채', () => {
    const t = productToneFromPng(tube((_x, y) => (y >= 45 && y < 55 ? [200, 30, 40] : [180, 180, 186])))!;
    expect(t.neutral).toBe(true);
  });
  it('흰 바탕에 흰 제품(몸통 거의 없음) = 무채 · 밝기 1 · PNG 아님 = null', () => {
    expect(productToneFromPng(makePng(40, 40, () => [252, 252, 252, 255]))).toEqual({ neutral: true, hue: 0, value: 1 });
    expect(productToneFromPng(Buffer.from('not png'))).toBeNull();
  });
  it('지배색 읽기(dominantColorFromPng)는 옛 동작 그대로', () => {
    const logo = makePng(60, 60, (x, y) => (x > 10 && x < 50 && y > 25 && y < 35 ? [255, 255, 255, 255] : [18, 180, 100, 255]));
    expect(dominantColorFromPng(logo)).toBe('#12b464');
    expect(dominantColorFromPng(makePng(20, 20, () => [120, 120, 120, 255]))).toBeNull();
  });
});

describe('② 틀 대표색 · 거리', () => {
  it('대표색 무채 판정 = (최대 − 최소)/255 < 0.08 · 민트 #a8d0c4 = 색 있음 · 꼴이 틀리면 null', () => {
    expect(accentTone('#ffffff')).toMatchObject({ neutral: true, value: 1 });
    expect(accentTone('#1a1a1c')?.neutral).toBe(true);
    expect(accentTone('#a8d0c4')?.neutral).toBe(false);
    expect(accentTone('mint')).toBeNull();
    expect(accentTone(null)).toBeNull();
  });
  it('거리 = 손 계산 값', () => {
    const silver = { neutral: true, hue: 0, value: 0.75 };
    const red = { neutral: false, hue: 0, value: 0.8 };
    expect(toneDistance(silver, { neutral: true, hue: 0, value: 1 })).toBeCloseTo(10);        // 0.25 × 40
    expect(toneDistance(silver, { neutral: false, hue: 160, value: 0.75 })).toBeCloseTo(100); // 색 있는 틀 = 100 뒤
    expect(toneDistance(red, { neutral: false, hue: 350, value: 0.8 })).toBeCloseTo(10);      // 각도 차 10
    expect(toneDistance(red, { neutral: false, hue: 160, value: 0.8 })).toBeCloseTo(160);
    expect(toneDistance(red, { neutral: true, hue: 0, value: 0.8 })).toBeCloseTo(60);          // 무채 틀 = 60 뒤
    expect(toneDistance(red, null)).toBe(999);
  });
});

describe('② 포스터 틀 고르기 — pickTemplateByTone', () => {
  const NOW = new Date('2026-12-03T12:00:00+09:00');
  const seeds = Array.from({ length: 20 }, (_, i) => `draft-${i}:poster`);
  it('색을 못 읽으면(null) = 옛 고르기 그대로', () => {
    for (const s of seeds) expect(pickTemplateByTone('beauty', s, null, NOW).id).toBe(pickTemplate('beauty', s, true, NOW).id);
  });
  it('은색 튜브 = 무채 대표색 틀(업종 풀 다섯 모두 무채 틀이 셋 이상)', () => {
    const silver = { neutral: true, hue: 0, value: 0.75 };
    for (const code of ['beauty', 'fashion', 'food', 'home', 'health'] as const) {
      expect(outreachTemplatePool(code, 'product', NOW).filter((t) => accentTone(t.accent)?.neutral).length, code).toBeGreaterThanOrEqual(3);
      for (const s of seeds) expect(accentTone(pickTemplateByTone(code, s, silver, NOW).accent)?.neutral, `${code} ${s}`).toBe(true);
    }
  });
  it('빨간 제품 = 대표색 색상이 빨강 30° 안의 틀', () => {
    const red = { neutral: false, hue: 0, value: 0.8 };
    for (const s of seeds) {
      const a = accentTone(pickTemplateByTone('beauty', s, red, NOW).accent)!;
      expect(a.neutral, s).toBe(false);
      expect(hueGap(a.hue, 0), s).toBeLessThanOrEqual(30);
    }
  });
  it('같은 초안 · 같은 칸 = 같은 틀(다시 만들어도 흔들리지 않음)', () => {
    const red = { neutral: false, hue: 0, value: 0.8 };
    expect(pickTemplateByTone('beauty', 'd1:poster', red, NOW).id).toBe(pickTemplateByTone('beauty', 'd1:poster', red, NOW).id);
  });
});
