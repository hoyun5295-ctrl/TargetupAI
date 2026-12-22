/**
 * ★ 2026-12-22 C199 편집 저장 CT(frontend/src/lib/edit-session.ts) 순서 시험 — 소스 글자를 찾지 않고 실제로 돌린다.
 *   도구 · 지킬 것 = helpers/edit-session-sim.ts
 */
import { describe, it, expect } from 'vitest';
import { openEditSession } from '../../../../frontend/src/lib/edit-session';
import { runEditSim, SIM_EVENTS } from './helpers/edit-session-sim';

/** 씨앗 난수(같은 씨앗 = 같은 순서 · 실패를 그대로 다시 돌린다) */
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

describe('편집 저장 CT', () => {
  it('지적이 났던 순서', async () => {
    for (const e of [
      'SlW', 'TWlTWr', 'SlOTWrrr',              // 답만 끊긴 저장 뒤 이어 저장 · 그 사이 다른 창
      'SzTWrvr', 'SzvTWrrr',                    // 끊긴 저장이 늦게 닿음
      'APTWrpr', 'APrpr', 'ASPrrpr',            // 저장 답이 순서를 고치는 동안 올린 사진
      'PSp', 'PUp', 'PLp', 'POTWrrp',           // 사진을 올리는 동안 구조 바꾸기 · 되돌리기 · 나가기 · 다른 창
      'TXrrx', 'SXrrTx', 'XrOx', 'TXrOrx',      // 받기 누른 뒤 고침 · 다른 창
      'TLTr', 'TLlr', 'SLrT',                   // 나가는 동안 고침 · 나가는 저장이 끊김
      'STUWr', 'TSTUUWr',                       // 글과 구조를 섞어 고친 뒤 되돌리기
      'XrxXyOr', 'XrxXyOry',                    // 내보낸 뒤 다시 읽는 답이 다음 내보내기 도중에 다른 창 판을 들고 옴(5R #1)
      'TWr', 'TWrTWr', 'PTWrpr', 'PTWrq',       // 서버가 고쳐 저장한 글(5R #2) · 사진이 실패로 끝남
    ]) expect(await runEditSim(openEditSession, e), e).toBeNull();
  });
  it('사건 셋까지 = 모든 순서', async () => {
    const all = [...SIM_EVENTS];
    for (const a of all) for (const b of all) for (const c of all) {
      const e = a + b + c;
      const r = await runEditSim(openEditSession, e);
      if (r) expect.fail(`${e}: ${r}`);
    }
  });
  it('긴 순서 5,000개(섞음 · 앞 일이 끝나기 전에 다음 사건)', async () => {
    for (let seed = 1; seed <= 5000; seed++) {
      const rnd = rng(seed);
      const e = Array.from({ length: 24 }, () => SIM_EVENTS[Math.floor(rnd() * SIM_EVENTS.length)]).join('');
      const hurry = Array.from({ length: 24 }, () => rnd() < 0.3);
      const r = await runEditSim(openEditSession, e, (i) => hurry[i]);
      if (r) expect.fail(`씨앗 ${seed} · ${e} · ${hurry.map((x) => (x ? 1 : 0)).join('')}: ${r}`);
    }
  });
  it('구조 고침 하나 = 되돌리기 하나(앞뒤 글과 묶이지 않음) · 이어 적은 글 = 되돌리기 하나', () => {
    const s = openEditSession({ id: 'p', rev: 1, doc: { t: '', n: 0 } }, { load: () => new Promise(() => {}), save: () => new Promise(() => {}), sidOf: () => null, draw: () => {}, say: () => {} });
    s.change((d) => { d.t = '가'; }, true);
    s.change((d) => { d.t = '가나'; }, true);
    s.change((d) => { d.n = 1; });
    s.change((d) => { d.t = '가나다'; }, true);
    s.undo(); expect(s.doc).toEqual({ t: '가나', n: 1 });
    s.undo(); expect(s.doc).toEqual({ t: '가나', n: 0 });
    s.undo(); expect(s.doc).toEqual({ t: '', n: 0 });
    expect(s.canUndo).toBe(false);
    s.close();
  });
  it('사진을 푼 그 자리에서 넣음 = 그 틈에 구조 고침이 끼지 못한다', async () => {
    const s = openEditSession({ id: 'p', rev: 1, doc: { n: 0 } }, { load: () => new Promise(() => {}), save: () => new Promise(() => {}), sidOf: () => null, draw: () => {}, say: () => {} });
    let put = false;
    void s.during('사진을 올리는', async () => 1, () => { put = true; });
    let tries = 0;
    while (!s.change((d) => { d.n++; }) && tries++ < 50) await null;
    expect(tries).toBeGreaterThan(0);
    expect(put).toBe(true);
    s.close();
  });
  it('내보낸 뒤 = 받음 상태를 새로 읽고 나서 잠금이 풀림 · 그동안 다음 내보내기는 시작하지 않음(5R #1)', async () => {
    let exported = false;
    const loads: Array<() => void> = [];
    const page = () => ({ id: 'p', rev: 1, doc: { t: '' }, exported });
    const s = openEditSession(page(), { load: () => new Promise((r) => { const data = page(); loads.push(() => r({ status: 200, ok: true, data })); }), save: () => new Promise(() => {}), sidOf: () => null, draw: () => {}, say: () => {} });
    const beat = () => new Promise<void>((r) => setImmediate(r));
    const first = s.issue('파일을 받는', async (_p, sent) => { sent(); exported = true; });
    await beat(); loads.shift()!(); await beat();
    expect([loads.length, s.frozen, s.page.exported]).toEqual([1, true, false]);     // 일은 끝났고 다시 읽는 중
    expect(await s.issue('코드를 불러오는', async () => 1)).toBeNull();
    loads.shift()!(); await first;
    expect([loads.length, s.frozen, s.page.exported]).toEqual([0, false, true]);
  });
  it('보내지 않고 끝난 내보내기(크레딧 확인 취소 · 점검 남음) = 다시 읽지 않고 바로 풀림 · 보낸 뒤 실패 = 다시 읽음(6R #3)', async () => {
    let loads = 0;
    const page = { id: 'p', rev: 1, doc: { t: '' } };
    const s = openEditSession(page, { load: async () => { loads++; return { status: 200, ok: true, data: page }; }, save: () => new Promise(() => {}), sidOf: () => null, draw: () => {}, say: () => {} });
    expect(await s.issue('파일을 받는', async () => '취소')).toBe('취소');
    expect([loads, s.frozen]).toEqual([1, false]);
    await expect(s.issue('파일을 받는', async (_p, sent) => { sent(); throw new Error('끊김'); })).rejects.toThrow('끊김');
    expect([loads, s.frozen]).toEqual([3, false]);
  });
  it('틀린 칸이 떠 있으면 내보내지 않음 · 고치면 나감 · 작업이 실패해도 잠금이 풀림', async () => {
    const page = { id: 'p', rev: 1, doc: { t: '' } };
    const said: string[] = [];
    const s = openEditSession(page, { load: async () => ({ status: 200, ok: true, data: page }), save: async () => ({ status: 200, ok: true, data: page }), sidOf: () => null, draw: () => {}, say: (_k, t) => { said.push(t); } });
    s.flag('u', true);
    expect(s.hasBad).toBe(true);
    expect(await s.issue('파일을 받는', async () => 1)).toBeNull();
    expect(said).toHaveLength(1);
    s.flag('u', false);
    expect(await s.issue('파일을 받는', async (p) => p.rev)).toBe(1);
    await expect(s.issue('파일을 받는', async () => { throw new Error('x'); })).rejects.toThrow('x');
    await expect(s.during('사진을 올리는', async () => { throw new Error('y'); }, () => {})).rejects.toThrow('y');
    expect(s.frozen).toBe(false);
    expect(s.busy()).toBe(false);
    // 상태를 못 읽음 = 작업을 부르지 않음(크레딧 창이 안 뜬다)
    let ran = false;
    const t = openEditSession(page, { load: async () => ({ status: 0, ok: false, data: {} }), save: async () => ({ status: 200, ok: true, data: page }), sidOf: () => null, draw: () => {}, say: () => {} });
    expect(await t.issue('파일을 받는', async () => { ran = true; })).toBeNull();
    expect(ran).toBe(false);
  });
});
