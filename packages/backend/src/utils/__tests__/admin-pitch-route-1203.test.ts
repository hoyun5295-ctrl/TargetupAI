// replaces: none
/**
 * ★ 2026-12-03 「맞춤 제안 주소」 라우트 문(설계서 docs/2026-12-03-pitch-template-design.md §6 라우트)
 *   모든 주소 = 로그인 없음 401 · 슈퍼관리자 아님 403 · AI 영업 허용 계정 아님 403 · 거절 때 초안 · 이미지 · 발급 함수 호출 0.
 *   주소 목록은 라우터에서 뽑는다(새 주소가 생겨도 이 시험이 덮는다).
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
const h = vi.hoisted(() => ({ calls: [] as string[], allowed: new Set<string>(['sa-ok', 'sa-op']), viewers: new Set<string>(['sa-ok']), token: null as string | null, state: 'closed', audits: [] as any[] }));

vi.mock('../../config/database', () => ({ query: vi.fn(async () => ({ rows: [] })), pool: { query: vi.fn(async () => ({ rows: [] })), connect: vi.fn() } }));
vi.mock('../../middlewares/auth', async (orig) => ({
  ...(await orig<typeof import('../../middlewares/auth')>()),
  authenticate: (req: any, res: any, next: any) => {
    const raw = req.headers['x-test-user'];
    if (!raw) return res.status(401).json({ error: 'no token' });
    req.user = JSON.parse(String(raw));
    next();
  },
}));
vi.mock('../audit-log', async (orig) => ({
  ...(await orig<typeof import('../audit-log')>()),
  isSalesOutreachOperator: vi.fn(async (id: string) => h.allowed.has(id)),
  isWatchLogViewer: vi.fn(async (id: string) => h.viewers.has(id)),
  recordAuditLog: vi.fn(async (x: any) => { h.audits.push(x); }),
}));
vi.mock('../public-visits', async (orig) => ({
  ...(await orig<typeof import('../public-visits')>()),
  loadPublicVisits: vi.fn(async (page: string, days: number) => {
    h.calls.push(`loadPublicVisits:${page}:${days}`);
    return { days, summary: { visits: 0, browsers: 0, avgSeconds: 0, appliedBrowsers: 0 }, rows: [], truncated: false };
  }),
}));
vi.mock('../pitch-images', () => {
  const spy = (name: string) => vi.fn(async () => { h.calls.push(name); return {}; });
  return {
    createPitchDraft: spy('createPitchDraft'), readPitchDraft: vi.fn(() => { h.calls.push('readPitchDraft'); return null; }),
    addPitchShot: spy('addPitchShot'), recropPitchProduct: spy('recropPitchProduct'), renamePitchProduct: spy('renamePitchProduct'),
    orderPitchProducts: spy('orderPitchProducts'), removePitchProduct: spy('removePitchProduct'), makePitchSlot: spy('makePitchSlot'),
    currentSlotFiles: vi.fn(() => ({})), previewPitchDraft: spy('previewPitchDraft'), publishPitchDraft: spy('publishPitchDraft'),
    pitchDraftFile: vi.fn(() => { h.calls.push('pitchDraftFile'); return null; }),
  };
});
vi.mock('../watch-alert', async (orig) => ({
  ...(await orig<typeof import('../watch-alert')>()),
  listPitchPages: vi.fn(async () => { h.calls.push('listPitchPages'); return []; }),
  setPitchPageOpen: vi.fn(async () => { h.calls.push('setPitchPageOpen'); return h.state; }),
  pitchTokenOf: vi.fn(async () => { h.calls.push('pitchTokenOf'); return h.token; }),
  countPitchOpens: vi.fn(async () => new Map()),
  pitchIpOwners: vi.fn(async () => new Map()),
}));

import express from 'express';
import type { AddressInfo } from 'net';
import fs from 'fs';
import path from 'path';
import router from '../../routes/admin-pitch';

let base = '';
let server: ReturnType<ReturnType<typeof express>['listen']>;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin/pitch', router);
  await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', () => r()); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/admin/pitch`;
});
afterAll(() => { server?.close(); });
beforeEach(() => { h.calls = []; h.audits = []; h.token = null; h.state = 'closed'; });

/** 라우터의 모든 주소(경로 인자는 꼴이 맞는 값으로) */
const ROUTES: Array<{ method: string; url: string }> = (router as any).stack
  .filter((l: any) => l.route)
  .flatMap((l: any) => Object.keys(l.route.methods).map((m) => ({ method: m.toUpperCase(), url: String(l.route.path).replace(/:(\w+)/g, (_s: string, k: string) => (k === 'page' ? 'abcdef12' : 'a'.repeat(32))) })));

const who = {
  none: null,
  company: { userId: 'u-co', userType: 'company_admin', loginId: 'co', companyId: 'c1' },
  superNotAllowed: { userId: 'sa-no', userType: 'super_admin', loginId: 'other' },
  allowed: { userId: 'sa-ok', userType: 'super_admin', loginId: 'ceo' },
};
const call = (method: string, url: string, user: object | null) => fetch(`${base}${url}`, {
  method,
  headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': JSON.stringify(user) } : {}) },
  body: method === 'GET' || method === 'DELETE' ? undefined : '{}',
});

describe('라우트 문 — 모든 주소', () => {
  it('주소 목록이 비지 않았다(틀 · 초안 · 스샷 · 자르기 · 이름 · 순서 · 지우기 · 칸 · 그림 · 미리보기 · 발급 · 목록 · 닫기 · 다시 열기)', () => {
    expect(ROUTES.length).toBeGreaterThanOrEqual(15);
  });
  for (const [label, user, status] of [['로그인 없음', who.none, 401], ['슈퍼관리자 아님', who.company, 403], ['허용 계정 아님', who.superNotAllowed, 403]] as const) {
    it(`${label} = ${status} · 함수 호출 0`, async () => {
      for (const r of ROUTES) {
        const res = await call(r.method, r.url, user);
        expect(res.status, `${r.method} ${r.url}`).toBe(status);
      }
      expect(h.calls).toEqual([]);
    });
  }
  it('허용 계정 = 틀 다섯 · 칸 정의', async () => {
    const res = await call('GET', '/templates', who.allowed);
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.templates.map((t: any) => t.key)).toEqual(['beauty', 'fashion', 'food', 'commerce', 'derma']);
    expect(body.templates[0].slots.length).toBe(10);
  });
  it('닫기 · 다시 열기 = 호출 뒤 실제 상태가 요청한 상태일 때만 성공 · 감사 target_id(uuid 칸) 비움 · 앞 8자는 details.page', async () => {
    h.token = 'abcdef12'.padEnd(32, '0');
    for (const [suffix, state, status] of [['close', 'closed', 200], ['close', 'open', 409], ['reopen', 'open', 200], ['reopen', 'closed', 409], ['reopen', 'missing', 409]] as const) {
      h.state = state;
      h.audits = [];
      const res = await call('POST', `/pages/abcdef12/${suffix}`, who.allowed);
      expect(res.status, `${suffix} → ${state}`).toBe(status);
      const body: any = await res.json();
      expect(body.state).toBe(state);
      if (status === 200) {
        expect(h.audits).toHaveLength(1);
        expect(h.audits[0].action).toBe(suffix === 'close' ? 'pitch_close' : 'pitch_reopen');
        expect(h.audits[0].targetId).toBeUndefined();
        expect(h.audits[0].details.page).toBe('abcdef12');
      } else {
        expect(body.code).toBe('PITCH_STATE_UNCHANGED');
        expect(h.audits).toHaveLength(0);
      }
    }
  });
  it('★1203 열람 상세이력 = AI 영업 허용 계정이어도 감시 기록 권한(ceo)이 아니면 403 · 불러오기 0 · 목록의 visitsAllowed 도 같은 판정', async () => {
    const op = { userId: 'sa-op', userType: 'super_admin', loginId: 'suran' };
    const res = await call('GET', '/pages/abcdef12/visits?days=7', op);
    expect(res.status).toBe(403);
    expect(h.calls.filter((c) => c.startsWith('loadPublicVisits'))).toEqual([]);
    expect(((await (await call('GET', '/pages', op)).json()) as any).visitsAllowed).toBe(false);
    expect(((await (await call('GET', '/pages', who.allowed)).json()) as any).visitsAllowed).toBe(true);
  });
  it('★1203 열람 상세이력 = ceo 는 200 · 페이지 이름 pitch-앞 8자 · 쪽 수 = 발급한 판 · 저장 안 함 · 꼴이 다른 앞 8자 = 404', async () => {
    const res = await call('GET', '/pages/abcdef12/visits?days=30', who.allowed);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const body: any = await res.json();
    // 곁 파일 못 찾음 = 지금 판 쪽 수(★1209 영상 쪽 15)
    expect(body.slideCount).toBe(15);
    expect(h.calls).toContain('loadPublicVisits:pitch-abcdef12:30');
    // ★1209 분모 = 그 주소를 발급한 판의 쪽 수 · 곁 파일에 쪽 수 없음(1209 앞 발급) = 14 · 있으면 그 값
    const { listPitchPages } = await import('../watch-alert');
    const entry = (slideCount?: number) => [{ token: 'abcdef12' + '0'.repeat(24), state: 'open', mtimeMs: 0, meta: { template: 'beauty', company: 'x', draftId: 'd', draftVersion: 'v', issuedBy: null, issuedAt: '', ...(slideCount ? { slideCount } : {}) } }];
    vi.mocked(listPitchPages).mockResolvedValueOnce(entry() as any);
    expect(((await (await call('GET', '/pages/abcdef12/visits', who.allowed)).json()) as any).slideCount).toBe(14);
    vi.mocked(listPitchPages).mockResolvedValueOnce(entry(15) as any);
    expect(((await (await call('GET', '/pages/abcdef12/visits', who.allowed)).json()) as any).slideCount).toBe(15);
    h.calls = [];
    for (const bad of ['ABCDEF12', 'abcdef1', 'abcdef123', 'xyzxyz12']) expect((await call('GET', `/pages/${bad}/visits`, who.allowed)).status, bad).toBe(404);
    expect(h.calls).toEqual([]);
  });
  it('★1223 C205 회선 주인 = 줄마다 그 IP 의 주인 · 못 찾으면 null · 주인 조회가 던져도 기록은 200', async () => {
    const { loadPublicVisits } = await import('../public-visits');
    const { pitchIpOwners } = await import('../watch-alert');
    const row = (id: string, ip: string | null) => ({ id, ip, seconds: 3 });
    const data = { days: 7, summary: { visits: 3, browsers: 3, avgSeconds: 3, appliedBrowsers: 0 }, rows: [row('a', '203.0.113.7'), row('b', '203.0.113.8'), row('c', null)], truncated: false };
    const owners = async () => {
      vi.mocked(loadPublicVisits).mockResolvedValueOnce(data as any);
      const res = await call('GET', '/pages/abcdef12/visits', who.allowed);
      expect(res.status).toBe(200);
      return ((await res.json()) as any).rows.map((r: any) => r.owner);
    };
    vi.mocked(pitchIpOwners).mockResolvedValueOnce(new Map([['203.0.113.7', '시험통신']]));
    expect(await owners()).toEqual(['시험통신', null, null]);
    expect(vi.mocked(pitchIpOwners).mock.calls.at(-1)?.[0]).toBe('abcdef12');
    vi.mocked(pitchIpOwners).mockRejectedValueOnce(new Error('시험'));
    expect(await owners()).toEqual([null, null, null]);
  });
  it('문 = router.use 한 곳(첫 주소보다 앞)', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../routes/admin-pitch.ts'), 'utf8');
    const gate = src.indexOf('router.use(authenticate, requireSuperAdmin, async');
    expect(gate).toBeGreaterThan(0);
    expect(gate).toBeLessThan(src.search(/router\.(get|post|put|patch|delete)\(/));
  });
});

describe('화면 — 요청 겹침 0(pages/PitchPage.tsx · Codex 구현 1R #5 · 2R #1 ~ #3)', () => {
  const page = fs.readFileSync(path.resolve(__dirname, '../../../../frontend/src/pages/PitchPage.tsx'), 'utf8');
  /** 화면 함수 몸(`const 이름 = ` 부터 다음 맨 앞 두 칸 `const ` 앞까지) */
  const bodies = [...page.matchAll(/^ {2}const (\w+) = /gm)].map((m, i, all) => ({ name: m[1], body: page.slice(m.index!, all[i + 1]?.index ?? page.length) }));
  it('서버 초안 · 주소를 바꾸는 요청(/drafts · /pages/…/close · reopen)을 보내는 화면 함수 = 모두 잠금 guard 한 곳을 지난다(3R)', () => {
    // guard 자신 = 잠금(실패 뒤 서버 초안 다시 읽기만 · 잠금을 쥔 채)
    const senders = bodies.filter((b) => b.name !== 'guard' && /\b(post|api)(<[^>]*>)?\([`']\/(drafts|pages\/)|fetch\(`\$\{API\}\/drafts\/\$\{draft\.id\}/.test(b.body));
    // 손으로 적은 기대 목록(코드에서 다시 뽑지 않음)
    expect(senders.map((b) => b.name).sort()).toEqual(['makeSlots', 'moveProduct', 'openPreview', 'pickCf', 'publish', 'removeProduct', 'rename', 'saveCrop', 'setOpen', 'startDraft', 'upload'].sort());   // ★1219 C196 pickCf = 예시 영상 고르기
    for (const b of senders) expect(b.body, b.name).toMatch(/\bguard\(/);
  });
  it('응답 판정 = readJson 한 곳 · 본문을 못 읽으면 성공 코드여도 실패(빈 객체로 삼키지 않음 · 4R)', () => {
    expect(page).not.toMatch(/\.json\(\)\.catch\(/);
    expect(page.match(/\.json\(\)/g)).toHaveLength(1);
    expect(page).toMatch(/try \{ body = await res\.json\(\); \} catch \{ throw new Error\(/);
    expect(page).toContain('return readJson<T>(await outreachFetch(`${API}${path}`, init));');
    expect(bodies.find((b) => b.name === 'upload')!.body).toContain('await readJson<');
    expect(page).not.toMatch(/끝까지 받지 못했습니다\. 다시 시도/);
  });
  it('실패 뒤 화면 = 서버 초안 다시 읽기(guard 실패 분기 한 곳 · 스샷 · 칸 만들기 실패도 그리로 · 5R)', () => {
    const g = bodies.find((b) => b.name === 'guard')!.body;
    expect(g).toContain('if (draft) await api<DraftView>(`/drafts/${draft.id}`).then(setView).catch(() => {});');
    const up = bodies.find((b) => b.name === 'upload')!.body;
    expect(up).not.toMatch(/catch\s*\(/);
    const mk = bodies.find((b) => b.name === 'makeSlots')!.body;
    expect(mk).toContain('if (firstError) throw firstError;');
    expect(mk).not.toMatch(/toast\.error\(/);
  });
  it('잠금 = 동기 ref(쥐고 있으면 진입 0 · 끝나면 그 호출이 놓음) · 진행 표시 work 는 표시만', () => {
    const g = bodies.find((b) => b.name === 'guard')!.body;
    expect(g).toMatch(/if \(lock\.current\) return;\s*lock\.current = true;/);
    expect(g).toContain('finally { lock.current = false; setWork(null); }');
    // setWork(null) = guard 안 한 곳뿐(차례 실행이 따로 잠금을 풀지 않음)
    expect(page.match(/setWork\(null\)/g)).toHaveLength(1);
  });
  it('제품명 입력칸 = 진행 중 잠금 · 서버 초안 그대로 · 목록 = 보낸 차례가 보이는 것보다 뒤일 때만 반영 · 닫기 · 다시 열기는 목록 다시 읽기까지 잠금 안', () => {
    expect(page).toMatch(/<input value=\{names\[p\.id\] \?\? ''\} disabled=\{busy\}/);
    expect(page).toContain("useEffect(() => { setNames(Object.fromEntries((draft?.products || []).map((p) => [p.id, p.name]))); }, [draft]);");
    const load = bodies.find((b) => b.name === 'loadPages')!.body;
    expect(load).toContain('const my = ++pagesSent.current;');
    expect(load).toContain('if (my > pagesShown.current) { pagesShown.current = my; setPages(r.pages); setVisitsAllowed(r.visitsAllowed === true); }');
    expect(bodies.find((b) => b.name === 'setOpen')!.body).toContain('finally { await loadPages(); }');
  });
  it('판독 실패 사유 = 제품 카드 한 곳(서버 초안의 readError 그대로 · 응답이 끊겨 다시 읽은 초안 · 다시 연 화면도 같다) · 스샷 올리기는 안내를 따로 띄우지 않음(6R #2)', () => {
    expect(page).toContain('{p.readError && <p className="text-[11px] leading-snug text-rose-600 break-keep">{p.readError}</p>}');
    expect(page.match(/readError/g)?.length).toBe(3); // 타입 한 줄 + 카드 두 번(조건 · 글) · 그 밖(스샷 올리기 안내 등) 0
  });
});
