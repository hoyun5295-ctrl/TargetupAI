/**
 * ★ 2026-12-03 제품 상세 화면 스샷 판독(설계서 docs/2026-12-03-pitch-template-design.md §3-3 ② · §6 판독)
 *   스샷 한 장 = 제품 하나 → 제품명(보이는 글자 그대로) + 제품 사진 자리(비율 좌표).
 *   정산 = 형제 함수와 같은 runChargedAi · 성공 조건 = 제품명 있음 그리고 좌표가 쓸 수 있음(productShotBox).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ reply: '', calls: [] as any[], charges: [] as any[] }));
vi.mock('../../services/ai', () => ({ callAIWithFallback: vi.fn(async (p: any) => { h.calls.push(p); return h.reply; }) }));
vi.mock('../ai-credit', () => ({
  runChargedAi: vi.fn(async (o: any) => {
    const result = await o.run();
    const charged = o.accept(result);
    h.charges.push({ companyId: o.companyId, cost: o.cost, source: o.source, charged });
    return { result, charged };
  }),
}));

import { productShotBox, extractProductShot, extractEventsFromImages } from '../event-image-extract';
import { getCreditCost } from '../ai-credit-calc';

const IMG = { media_type: 'image/png', data: 'iVBORw0KGgo=' };
beforeEach(() => { h.reply = ''; h.calls = []; h.charges = []; });

describe('좌표 판정 한 함수 — productShotBox', () => {
  it('0 ~ 1 안의 좌표는 그대로', () => {
    expect(productShotBox({ x: 0.1, y: 0.2, w: 0.3, h: 0.5 })).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.5 });
  });
  it('스샷 밖으로 나간 좌표는 안으로 자른다', () => {
    const b = productShotBox({ x: -0.1, y: 0.5, w: 0.4, h: 0.8 })!;
    expect(b.x).toBe(0);
    expect(b.w).toBeCloseTo(0.3);
    expect(b.y).toBe(0.5);
    expect(b.h).toBeCloseTo(0.5);
  });
  it('자른 뒤 가로 · 세로가 5% 미만 · 전부 밖 · 숫자 아님 = null', () => {
    expect(productShotBox({ x: 0.1, y: 0.1, w: 0.04, h: 0.5 })).toBeNull();
    expect(productShotBox({ x: 0.98, y: 0.1, w: 0.3, h: 0.5 })).toBeNull();
    expect(productShotBox({ x: 1.2, y: 1.2, w: 0.3, h: 0.3 })).toBeNull();
    expect(productShotBox({ x: 'a', y: 0, w: 0.5, h: 0.5 })).toBeNull();
    expect(productShotBox(null)).toBeNull();
    expect(productShotBox({ x: 0, y: 0, w: Infinity, h: 0.5 })).toBeNull();
  });
});

describe('판독 — 제품명 + 제품 사진 자리 · 정산', () => {
  it('정상 = 제품명 · 좌표 · 단가표 값으로 한 번 정산(내부 회사)', async () => {
    h.reply = '{"name":"시세이도 싱크로 스킨 래디언트 리프팅 파운데이션","box":{"x":0.05,"y":0.12,"w":0.42,"h":0.6}}';
    const r = await extractProductShot({ image: IMG, companyId: 'c-out', userId: 'u1' });
    expect(r).toEqual({ name: '시세이도 싱크로 스킨 래디언트 리프팅 파운데이션', box: { x: 0.05, y: 0.12, w: 0.42, h: 0.6 } });
    expect(h.charges).toEqual([{ companyId: 'c-out', cost: getCreditCost('event-image-extract'), source: 'event-image-extract', charged: true }]);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].images).toEqual([IMG]);
    expect(h.calls[0].system).toMatch(/보이는/);
  });
  it('코드펜스 · 앞뒤 설명이 붙어도 JSON 만 읽는다', async () => {
    h.reply = '다음입니다\n```json\n{"name":"톤28 바르는 거","box":{"x":0.1,"y":0.1,"w":0.5,"h":0.5}}\n```';
    expect((await extractProductShot({ image: IMG, companyId: 'c' })).name).toBe('톤28 바르는 거');
  });
  it('좌표를 쓸 수 없으면 = 미차감 + 422(손으로 자르는 길)', async () => {
    h.reply = '{"name":"아이소이 세럼","box":{"x":0.99,"y":0.1,"w":0.3,"h":0.5}}';
    await expect(extractProductShot({ image: IMG, companyId: 'c' })).rejects.toMatchObject({ status: 422, code: 'PRODUCT_SHOT_UNREADABLE' });
    expect(h.charges[0].charged).toBe(false);
  });
  it('제품명이 비면 = 미차감 + 422', async () => {
    h.reply = '{"name":"  ","box":{"x":0.1,"y":0.1,"w":0.5,"h":0.5}}';
    await expect(extractProductShot({ image: IMG, companyId: 'c' })).rejects.toMatchObject({ status: 422 });
    expect(h.charges[0].charged).toBe(false);
  });
  it('JSON 이 아니면 = 미차감 + 422', async () => {
    h.reply = '제품을 찾지 못했습니다';
    await expect(extractProductShot({ image: IMG, companyId: 'c' })).rejects.toMatchObject({ status: 422 });
    expect(h.charges[0].charged).toBe(false);
  });
  it('그림 꼴이 아니면 AI 를 부르지 않고 400', async () => {
    await expect(extractProductShot({ image: { media_type: 'text/html', data: 'x' }, companyId: 'c' })).rejects.toMatchObject({ status: 400 });
    expect(h.calls).toHaveLength(0);
    expect(h.charges).toHaveLength(0);
  });
  it('제품명 길이 상한 · 제어 문자 제거', async () => {
    h.reply = JSON.stringify({ name: `가${'\u0007'}나${'다'.repeat(200)}`, box: { x: 0, y: 0, w: 0.5, h: 0.5 } });
    const r = await extractProductShot({ image: IMG, companyId: 'c' });
    expect(r.name.startsWith('가나')).toBe(true);
    expect(r.name.length).toBeLessThanOrEqual(80);
  });
});

describe('기존 함수 그대로', () => {
  it('extractEventsFromImages 의 프롬프트 · 정산 출처는 바뀌지 않는다', async () => {
    h.reply = '{"events":[{"brand":"","title":"겨울 기획전","subtitle":"","benefit":"","products":[]}]}';
    await extractEventsFromImages({ images: [IMG], companyId: 'c' });
    expect(h.calls[0].system).toMatch(/기획전\/행사 페이지 스크린샷/);
    expect(h.charges[0].source).toBe('event-image-extract');
  });
});
