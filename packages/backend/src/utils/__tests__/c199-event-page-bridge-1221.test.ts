/**
 * ★ 2026-12-21 C199 Team 다솜 행사 페이지 다리(설계서 docs/2026-12-21-c199-event-page-studio-design.md §9) — 읽기만 · 요금제 문 · 처리 함수 그대로 · 공개 예시 자산 교차 출처
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';

const h = vi.hoisted(() => ({ door: null as any, reply: { status: 200, body: {} as any }, calls: [] as any[] }));
vi.mock('../team-produce', async (orig) => ({
  ...(await orig<typeof import('../team-produce')>()),
  produceDoor: vi.fn(async () => h.door),
  callHandler: vi.fn(async (handler: unknown, user: unknown, body: unknown) => { h.calls.push({ handler, user, body }); return h.reply; }),
}));

import { epLineRead } from '../team-event-page';
import { eventPageHandlers } from '../../routes/event-pages';
import { getPublicBaseUrl } from '../email-tracking';

const USER = { companyId: '11111111-2222-3333-4444-555555555555', userId: '99999999-0000-4000-8000-000000000001', loginId: 'mock', userType: 'company_admin' as const };
const src = (rel: string) => fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8');

describe('다리 읽기 epLineRead', () => {
  beforeEach(() => { h.door = null; h.calls = []; h.reply = { status: 200, body: {} }; });

  it('요금제 문이 막으면 처리 함수를 부르지 않고 403 · 그 사유 그대로', async () => {
    h.door = { status: 403, code: 'PLAN_FEATURE_LOCKED', message: '요금제에서 쓸 수 없어요.' };
    const r = await epLineRead(USER, '겨울 빅세일', null);
    expect(r).toEqual({ status: 403, body: { success: false, code: 'PLAN_FEATURE_LOCKED', error: '요금제에서 쓸 수 없어요.' } });
    expect(h.calls).toHaveLength(0);
  });

  it('처리 함수 = 화면 라우트의 한 줄 읽기 그대로 · 썸네일에 공개 주소 base · 받은 칸만', async () => {
    h.reply = { status: 200, body: { success: true, facts: { from: null, to: '2026-12-31', name: '겨울 빅세일', percents: [50] }, recs: [{ id: 'bigsale', name: '결온 겨울 빅세일', kind: '빅세일', biz: 'beauty', thumb: '<div class="tu-evp"></div>', extra: 1 }] } };
    const r = await epLineRead(USER, '겨울 빅세일, 최대 50%', 'beauty');
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0].handler).toBe(eventPageHandlers.readLine);
    expect(h.calls[0].body).toEqual({ line: '겨울 빅세일, 최대 50%', biz: 'beauty' });
    expect(r.status).toBe(200);
    expect(r.body.facts.percents).toEqual([50]);
    expect(r.body.recs).toEqual([{ id: 'bigsale', name: '결온 겨울 빅세일', kind: '빅세일', biz: 'beauty', thumb: `<base href="${getPublicBaseUrl()}/"><div class="tu-evp"></div>` }]);
  });

  it('처리 함수 거절(하루 상한 · 빈 줄) = 그 상태 · 몸 그대로', async () => {
    h.reply = { status: 429, body: { success: false, error: '오늘 한 줄 읽기를 많이 썼어요.', code: 'DAILY_LIMIT' } };
    expect(await epLineRead(USER, 'x', null)).toEqual(h.reply);
  });
});

describe('계약(소스)', () => {
  it('다리 문 = 문지기 · 회사 · 요청자 · 계정 · CT 하나 · 줄 300 상한', () => {
    const b = src('routes/team-bridge.ts');
    const door = b.slice(b.indexOf("teamBridgeInternalRoutes.post('/v1/event-page/read-line'"), b.indexOf("teamBridgeInternalRoutes.get('/v1/dm/templates/preview'"));
    expect(door).toContain('if (!bridgeDoorOk(req, res)) return;');
    expect(door).toContain('readParty(req.body)');
    expect(door).toContain('line.length > 300');
    expect(door).toContain('epLineRead(await produceAccount(party.companyId, party.requester), line, req.body?.biz)');
  });
  it('다리는 쓰기 0(만들기 문 · act 종류 추가 0) · 공개 예시 자산만 교차 출처', () => {
    const b = src('routes/team-bridge.ts');
    expect(b).not.toMatch(/\/v1\/event-page\/(create|page|export)/);
    expect(src('utils/team-produce.ts')).not.toMatch(/'event_page/);
    const r = src('routes/event-pages.ts');
    const assets = r.slice(r.indexOf("eventPagesRouter.get('/assets/:name'"), r.indexOf("eventPagesRouter.get('/media/:token'"));
    expect(assets).toContain("res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');");
    const media = r.slice(r.indexOf("eventPagesRouter.get('/media/:token'"), r.indexOf('eventPagesRouter.use(authenticate);'));
    expect(media).not.toContain('Cross-Origin-Resource-Policy');
  });
});
