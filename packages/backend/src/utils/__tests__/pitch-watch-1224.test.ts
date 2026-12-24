// replaces: none
/**
 * ★ 2026-12-24 C209 제안 감시(Harold 「어떤 IP 에서 어디까지 뭘 봤고 뭘 눌렀는지」 · 「내 계정만 볼 수 있는 메뉴」)
 *   ① 끼우는 자리 · 옛 신호 재우기 ② 스크립트가 실제로 보내는 값(가짜 화면 · 가짜 시계) ③ 서버가 받는 꼴 ④ 연 기록 ↔ 방문 잇기 ⑤ 화면 배선(ceo 문 · 옛 자리 0)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
const h = vi.hoisted(() => ({ sql: [] as Array<{ text: string; params: unknown[] }> }));
vi.mock('../../config/database', () => ({
  query: vi.fn(async (text: string, params: unknown[] = []) => { h.sql.push({ text, params }); return { rows: [], rowCount: 0 }; }),
  pool: { query: vi.fn(async () => ({ rows: [] })), connect: vi.fn() },
}));
import { withPitchRecorder, PITCH_EVENTS_MAX } from '../pitch-recorder';
import { parseVisitBeat, recordVisitBeat, pitchVisitPage, TEAM_PITCH_VISIT_PAGE } from '../public-visits';
import { linkPitchVisits } from '../pitch-watch';

beforeEach(() => { h.sql = []; });
const ID = '6f1c2a3b-4d5e-4f60-8a71-b2c3d4e5f607';
const BK = '0a1b2c3d-4e5f-4a6b-9c7d-8e9fa0b1c2d3';
const PITCH = pitchVisitPage('abcdef12');

describe('① 끼우는 자리', () => {
  it('첫 <head> 바로 뒤 한 곳(안에 든 다른 HTML 의 <head> 는 안 건드림) · 나머지 글자는 그대로 · <head> 가 없으면 맨 앞', () => {
    const page = '<!doctype html><html><head lang="ko"><title>a</title></head><body><iframe srcdoc="<head></head>"></iframe></body></html>';
    const out = withPitchRecorder(page, { page: PITCH, id: ID, tries: true });
    expect(out.indexOf('<script>')).toBe(out.indexOf('<head lang="ko">') + '<head lang="ko">'.length);
    expect(out.match(/<script>/g)).toHaveLength(1);
    expect(out.replace(/<script>[\s\S]*?<\/script>/, '')).toBe(page);
    expect(withPitchRecorder('<p>x</p>', { page: PITCH, id: ID, tries: true })).toMatch(/^<script>[\s\S]*<\/script><p>x<\/p>$/);
  });
  it('페이지 파일 안의 옛 신호 스크립트 둘(맞춤 1203 ~ 1223 · Team 1216)은 시작 검사가 거짓 = 한 번 연 것이 두 방문으로 남지 않는다', () => {
    const oldPitch = String.raw`<head></head><script>(() => { const m = /^\/api\/pitch\/([a-f0-9]{8})[a-f0-9]{24}$/.exec(location.pathname); if (!m) return; sent.push('옛 신호'); })();</script>`;
    const oldTeam = '<head></head><script>(() => { if (!location.pathname.startsWith("/api/team-pitch/view/")) return; sent.push("옛 신호"); })();</script>';
    for (const [html, pathname] of [[oldPitch, `/api/pitch/abcdef12${'0'.repeat(24)}`], [oldTeam, '/api/team-pitch/view/a.b.c']] as const) {
      const run = (page: string) => {
        const sent: string[] = [];
        vm.runInNewContext([...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)![1], { sent, location: { pathname } });
        return sent;
      };
      expect(run(html), pathname).toEqual(['옛 신호']);                       // 끼우기 전 = 옛 스크립트가 돈다(이 시험이 헛돌지 않는다)
      expect(run(withPitchRecorder(html, { page: PITCH, id: ID, tries: true })), pathname).toEqual([]);
    }
  });
  it('지금 서버에 있는 세 페이지 파일(은행 · 롯데월드 · Team)의 옛 신호 글이 실제로 재워진다(파일이 있을 때만)', () => {
    const root = path.resolve(__dirname, '../../../../../scratch');
    for (const [file, gone] of [['ibk-pitch/ibk-pitch.html', '.exec(location.pathname)'], ['lotteworld-pitch/lotteworld-pitch.html', '.exec(location.pathname)'], ['team-pitch/team-pitch.html', 'location.pathname.startsWith("/api/team-pitch/view/")']] as const) {
      const f = path.join(root, file);
      if (!fs.existsSync(f)) continue;
      const html = fs.readFileSync(f, 'utf8');
      expect(html.includes(gone), `${file} 에 옛 신호`).toBe(true);
      expect(withPitchRecorder(html, { page: PITCH, id: ID, tries: true }).includes(gone), file).toBe(false);
    }
  });
});

/** 가짜 화면 하나 — 쪽마다 제목 · 위치(쌓인 화면 = 높이 800 씩) */
function open(opts: { tries?: boolean; deck?: boolean; titles?: string[]; token?: string } = {}) {
  const { tries = true, deck: isDeck = true, titles = ['표지', '가격 안내', '', '연락처'], token } = opts;
  let now = 1_000_000;
  let scrollY = 0;
  const on: Record<string, Array<(e?: any) => void>> = {};
  const listen = (t: string, f: (e?: any) => void) => { (on[t] ??= []).push(f); };
  const fire = (t: string, e?: any) => (on[t] ?? []).forEach((f) => f(e));
  const sent: any[] = [];
  const every: Array<{ f: () => void; ms: number; next: number }> = [];
  let once: Array<{ f: () => void; at: number; id: number }> = [];
  let ids = 0;
  const store: Record<string, string> = token ? { token } : {};
  const deck = { dataset: {} as Record<string, string> };
  const secs = titles.map((t, i) => ({ querySelector: () => (t ? { innerText: ` ${t}\n` } : null), getBoundingClientRect: () => ({ top: i * 800 - scrollY, bottom: (i + 1) * 800 - scrollY }) }));
  const document = {
    visibilityState: 'visible', referrer: 'https://mail.example.com/x?y=1', addEventListener: listen,
    documentElement: { scrollHeight: titles.length * 800 }, querySelector: () => (isDeck ? deck : null), querySelectorAll: () => secs,
  };
  const ctx: any = {
    document, URL, location: { host: 'hanjul.ai' }, innerHeight: 800, get scrollY() { return scrollY; }, Date: { now: () => now },
    localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } },
    addEventListener: listen, setInterval: (f: () => void, ms: number) => { every.push({ f, ms, next: now + ms }); },
    setTimeout: (f: () => void, ms: number) => { once.push({ f, at: now + ms, id: ++ids }); return ids; }, clearTimeout: (id: number) => { once = once.filter((x) => x.id !== id); },
    fetch: (url: string, o: any) => { sent.push({ url, headers: o.headers, ...JSON.parse(o.body) }); return Promise.resolve(); },
  };
  const html = withPitchRecorder('<head></head>', { page: isDeck ? PITCH : TEAM_PITCH_VISIT_PAGE, id: ID, tries });
  vm.runInNewContext(/<script>([\s\S]*?)<\/script>/.exec(html)![1], ctx);
  const beats = () => sent.filter((x) => x.url.endsWith('/beat'));
  return {
    sent, store, fire, last: () => beats().at(-1), count: () => beats().length,
    ready: () => fire('DOMContentLoaded'),
    /** 시계를 100ms 씩 — 반복 · 예약을 제 때 부른다 */
    wait: (ms: number) => { for (const end = now + ms; now < end;) { now += 100; for (const e of every) if (now >= e.next) { e.next += e.ms; e.f(); } const due = once.filter((x) => x.at <= now); once = once.filter((x) => x.at > now); due.forEach((x) => x.f()); } },
    /** 절전 = 시계만 뛴다 */
    sleep: (ms: number) => { now += ms; every.forEach((e) => { e.next = now + 1; }); },
    go: (i: number) => { deck.dataset.cur = String(i); if (i > (Number(deck.dataset.max) || 0)) deck.dataset.max = String(i); },
    scroll: (y: number) => { scrollY = y; },
    click: (el: any) => fire('click', { target: { closest: () => el } }),
    show: (v: boolean) => { document.visibilityState = v ? 'visible' : 'hidden'; fire('visibilitychange'); },
    leave: () => fire('pagehide'),
  };
}
const button = (text: string, extra: any = {}) => ({ tagName: 'BUTTON', innerText: text, getAttribute: (k: string) => (k === 'aria-label' ? extra.aria ?? null : null), querySelector: () => (extra.b ? { innerText: extra.b } : null) });

describe('② 스크립트가 보내는 값', () => {
  it('페이지가 다 뜨기 전에 「열었다」를 먼저 보낸다 · 서버가 준 방문 번호 그대로 · 들어온 곳은 주소 이름만 · 로그인 토큰이 있으면 싣는다', () => {
    const p = open({ token: 'tk' });
    expect(p.sent).toHaveLength(1);
    expect(p.sent[0]).toMatchObject({ url: '/api/public/visits/start', id: ID, page: PITCH, browserKey: ID, referrerHost: 'mail.example.com', headers: { Authorization: 'Bearer tk' } });
    expect(p.store['hanjul.visitor']).toBe(ID);   // 처음 온 브라우저 = 이 번호를 브라우저 표로 남긴다
  });
  it('쪽을 옮긴 차례대로 본 쪽 · 머문 초 · 누른 단추가 시간순으로 · 제목 없는 쪽 = 빈 글자 · 쪽별 합과 같은 신호', () => {
    const p = open();
    p.ready(); p.go(0); p.wait(5_000); p.go(1); p.wait(12_000);
    p.click(button('가격\n  보기'));
    p.wait(2_000); p.go(2); p.wait(3_000); p.leave();
    const s = p.last();
    expect(s).toMatchObject({ url: '/api/public/visits/beat', page: PITCH, maxSlide: 2 });
    expect(s.events.map((e: any) => [e.k, e.i, e.l])).toEqual([['c', 1, '가격 보기'], ['s', 0, '표지'], ['s', 1, '가격 안내'], ['s', 2, '']].sort((a: any, b: any) => s.events.findIndex((e: any) => e.k === a[0] && e.i === a[1]) - s.events.findIndex((e: any) => e.k === b[0] && e.i === b[1])));
    const see = Object.fromEntries(s.events.filter((e: any) => e.k === 's').map((e: any) => [e.i, e]));
    expect(see[0].a).toBe(0);
    expect(see[1].a).toBeGreaterThanOrEqual(5);
    expect(Math.abs(see[1].d - 14)).toBeLessThanOrEqual(1);
    expect(s.events.find((e: any) => e.k === 'c').a).toBe(17);
    expect(s.slides).toHaveLength(4);
    expect(Math.abs(s.slides[1] - 14)).toBeLessThanOrEqual(1);
  });
  it('누르면 1초 뒤에 바로 보낸다(30초를 기다리지 않는다) · 이름 = 안내 글자 → 굵은 글자 → 글자 · 영상 = #video · 단추가 아닌 곳을 누른 것은 안 남긴다', () => {
    const p = open();
    p.ready(); p.go(0); p.wait(500);
    const n = p.count();
    p.click(button('x', { aria: '다음 쪽' })); p.click(button('아이콘 설명 긴 글', { b: '보내기' })); p.click({ ...button(''), tagName: 'VIDEO' }); p.fire('click', { target: { closest: () => null } });
    expect(p.count()).toBe(n);
    p.wait(1_100);
    expect(p.count()).toBe(n + 1);
    expect(p.last().events.filter((e: any) => e.k === 'c').map((e: any) => e.l)).toEqual(['다음 쪽', '보내기', '#video']);
  });
  it('시도 = 맞춤 제안 주소만 · 같은 종류는 3초에 한 번 · Team(tries 꺼짐)은 안 남긴다(보호 스크립트가 서명된 신호로 따로 남긴다)', () => {
    const p = open();
    p.ready(); p.go(0);
    for (const _ of [1, 2, 3]) p.fire('contextmenu');
    p.fire('keydown', { ctrlKey: true, code: 'KeyS', key: 's' }); p.fire('keydown', { key: 'F12' }); p.fire('keyup', { key: 'PrintScreen' }); p.fire('copy'); p.fire('dragstart'); p.fire('beforeprint');
    p.fire('keydown', { code: 'KeyS', key: 's' });   // 그냥 글자 = 시도 아님
    p.wait(3_500); p.fire('contextmenu'); p.wait(1_100);
    expect(p.last().events.filter((e: any) => e.k === 't').map((e: any) => e.l)).toEqual(['contextmenu', 'save', 'devtools', 'capture', 'copy', 'drag', 'print', 'contextmenu']);
    const t = open({ tries: false, deck: false });
    t.ready(); t.fire('contextmenu'); t.fire('copy'); t.wait(1_100); t.leave();
    expect(t.last().events.filter((e: any) => e.k === 't')).toEqual([]);
  });
  it('Team 제안 페이지 = 화면 가운데를 덮은 칸 · 맨 아래까지 내리면 마지막 칸(낮은 마지막 칸을 놓치지 않는다)', () => {
    const p = open({ deck: false, tries: false });
    p.ready(); p.wait(3_000); p.scroll(900); p.wait(4_000); p.scroll(2_400); p.wait(2_000); p.leave();
    expect(p.last()).toMatchObject({ page: TEAM_PITCH_VISIT_PAGE, maxSlide: 3 });
    expect(p.last().events.map((e: any) => [e.k, e.i, e.l])).toEqual([['s', 0, '표지'], ['s', 1, '가격 안내'], ['s', 3, '연락처']]);
  });
  it('숨긴 동안은 안 센다 · 돌아온 쪽은 이어서 더한다 · 떠날 때 바뀐 것이 없으면 안 보낸다', () => {
    const p = open();
    p.ready(); p.go(0); p.wait(4_000); p.show(false);
    const n = p.count();
    p.wait(600_000);
    expect(p.count()).toBe(n);
    p.show(true); p.wait(3_000); p.leave();
    expect(p.last().slides[0]).toBe(7);
    expect(p.last().events).toHaveLength(1);
    const m = p.count();
    p.leave();
    expect(p.count()).toBe(m);
  });
  it('화면을 켠 채 절전에 들어갔다 깨면 한 쪽에 60초까지만 더한다 · 1초 안에 지나간 쪽은 「본 것」으로 남기지 않는다', () => {
    const p = open();
    p.ready(); p.go(0); p.sleep(3_600_000); p.wait(500); p.leave();
    expect(p.last().slides[0]).toBeLessThanOrEqual(61);
    const q = open();
    q.ready(); q.go(0); q.wait(3_000); q.go(1); q.wait(500); q.go(3); q.wait(3_000); q.leave();
    expect(q.last().events.map((e: any) => e.i)).toEqual([0, 3]);
    expect(q.last().maxSlide).toBe(3);
  });
  it('한 일은 상한까지만 · 그 뒤에도 머문 시간 · 쪽별 초는 계속 쌓인다 · 보낸 신호는 서버가 그대로 받는다', () => {
    const p = open();
    p.ready(); p.go(0);
    for (let i = 0; i < PITCH_EVENTS_MAX + 30; i++) { p.click(button(`단추 ${i}`)); p.wait(200); }
    p.wait(20_000); p.leave();
    const s = p.last();
    expect(s.events.length).toBeLessThanOrEqual(PITCH_EVENTS_MAX);
    expect(s.events.length).toBeGreaterThanOrEqual(PITCH_EVENTS_MAX - 1);
    expect(s.slides[0]).toBeGreaterThan(40);
    expect(parseVisitBeat(s)?.events).toEqual(s.events);
  });
  it('상한에 닿은 뒤 쪽을 옮겨도 이미 보낸 줄은 다른 줄로 바뀌지 않는다(쪽별 초만 는다 · Codex 1R #5)', () => {
    for (const clicks of [PITCH_EVENTS_MAX - 1, PITCH_EVENTS_MAX, PITCH_EVENTS_MAX + 5]) {
      const p = open();
      p.ready(); p.go(0); p.wait(1_500);
      for (let i = 0; i < clicks; i++) { p.click(button(`단추 ${i}`)); p.wait(200); }
      p.wait(1_100);
      const before = p.last();
      expect(before.events, String(clicks)).toHaveLength(PITCH_EVENTS_MAX);
      const line = (e: any) => [e.a, e.k, e.i, e.l];
      for (const i of [1, 2, 3]) { p.go(i); p.wait(3_000); p.click(button('늦은 단추')); }
      p.leave();
      expect(p.last().events.map(line), String(clicks)).toEqual(before.events.map(line));
      expect(p.last().slides[2]).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('③ 서버가 받는 꼴', () => {
  const beat = (events: unknown, page = PITCH, slides: unknown = [3]) => parseVisitBeat({ id: ID, browserKey: BK, page, seconds: 3, maxSlide: 1, slides, events });
  it('제안 페이지만 · 틀린 것이 하나라도 있으면 한 일만 통째로 버리고 머문 시간 · 쪽별 초는 받는다 · 모르는 칸은 떨어진다', () => {
    const ok = [{ a: 0, k: 's', i: 0, l: '표지', d: 5, x: 1 }, { a: 5, k: 'c', i: 1, l: '가격 보기' }, { a: 6, k: 't', i: 1, l: 'save' }];
    expect(beat(ok)?.events).toEqual([{ a: 0, k: 's', i: 0, l: '표지', d: 5 }, { a: 5, k: 'c', i: 1, l: '가격 보기' }, { a: 6, k: 't', i: 1, l: 'save' }]);
    expect(beat(ok.slice(0, 2), TEAM_PITCH_VISIT_PAGE)?.events).toHaveLength(2);
    expect(beat(ok, TEAM_PITCH_VISIT_PAGE)).toMatchObject({ slides: [3], events: null });   // Team 의 시도 = 서명된 신호만(Codex 1R #2)
    expect(beat([{ a: 1, k: 't', i: 0, l: 'hacked' }])?.events).toBeNull();                  // 정한 종류만
    expect(beat(ok, 'jbn')?.events).toBeNull();
    for (const bad of ['x', {}, [null], [{ a: -1, k: 'c', i: 0, l: '' }], [{ a: 1, k: 'z', i: 0, l: '' }], [{ a: 1, k: 'c', i: 64, l: '' }], [{ a: 1, k: 'c', i: 0 }], [{ a: 1, k: 's', i: 0, l: '' }], [{ a: 1, k: 't', i: 0, l: '<b>' }], Array(PITCH_EVENTS_MAX + 1).fill({ a: 1, k: 'c', i: 0, l: '' })]) {
      expect(beat(bad), JSON.stringify(bad).slice(0, 60)).toMatchObject({ seconds: 3, slides: [3], events: null });
    }
  });
  it('글자 = 40자까지 · 제어 문자 · 짝 없는 반쪽 글자를 걷는다(jsonb 가 거절하는 값이 들어가지 않는다)', () => {
    const l = beat([{ a: 1, k: 'c', i: 0, l: `\u0000가\ud83d${'나'.repeat(60)}` }])!.events![0].l;
    expect([...l]).toHaveLength(40);
    expect(l).not.toMatch(/[\u0000-\u001f]/);
    expect(JSON.stringify(l)).not.toMatch(/\\ud83d(?!\\u)/i);
  });
  it('쓰기 SQL = 한 일이 있을 때만 events 칸 · 줄어든 목록 · 늦은 옛 신호는 덮지 않는 판정 · JBN 은 옛 SQL', async () => {
    await recordVisitBeat(beat([{ a: 1, k: 'c', i: 0, l: 'x' }])!);
    expect(h.sql[0].text).toMatch(/events = CASE WHEN[\s\S]*jsonb_array_length\(events\)[\s\S]*ELSE events END/);
    expect(h.sql[0].params.slice(9)).toEqual([JSON.stringify([{ a: 1, k: 'c', i: 0, l: 'x' }]), 1]);
    for (const [v, n] of [[beat('x'), 9], [beat([], 'jbn'), 6]] as const) {
      h.sql = [];
      await recordVisitBeat(v!);
      expect(h.sql[0].text).not.toContain('events');
      expect(h.sql[0].params).toHaveLength(n);
    }
  });
});

describe('④ 연 기록 ↔ 방문', () => {
  const T0 = Date.parse('2026-12-24T01:00:00Z');
  const audit = (min: number, d: any, action = 'pitch_open') => ({ action, created_at: new Date(T0 + min * 60_000), details: { page: 'abcdef12', ip: '203.0.113.7', ...d } });
  const visit = (id: string, min: number, page = PITCH, ip = '203.0.113.7') => ({ id, page, ip, started_at: new Date(T0 + min * 60_000) }) as any;
  it('번호가 있으면 번호로만(가까운 다른 방문에 붙지 않는다) · 번호 없는 옛 열람 = 같은 페이지 · 같은 IP · 3분 안에서 가장 가까운 것 · 방문 하나는 한 번만', () => {
    const numbered = audit(0, { visit: 'v-num' }), gone = audit(0, { visit: 'v-없음' });
    const old1 = audit(10, {}), old2 = audit(11, {}), far = audit(30, {}), team = audit(10, { page: undefined }, 'team_pitch_open');
    const visits = [visit('v-num', 9), visit('v-old', 10.2), visit('v-other-ip', 10, PITCH, '198.51.100.4'), visit('v-other-page', 10, pitchVisitPage('12345678')), visit('v-team', 10, TEAM_PITCH_VISIT_PAGE), visit('v-late', 34)];
    const m = linkPitchVisits([numbered, gone, old1, old2, far, team], visits);
    expect([numbered, gone, old1, old2, far, team].map((a) => m.get(a)?.id)).toEqual(['v-num', undefined, 'v-old', undefined, undefined, 'v-team']);
  });
  it('번호가 같아도 페이지가 다르면 잇지 않는다(방문의 번호 · 페이지는 공개 입력 · Codex 2R)', () => {
    const team = audit(0, { page: undefined, visit: 'v-x' }, 'team_pitch_open'), pitch = audit(0, { visit: 'v-y' });
    expect(linkPitchVisits([team, pitch], [visit('v-x', 0), visit('v-y', 0, pitchVisitPage('12345678'))]).size).toBe(0);
    expect(linkPitchVisits([team, pitch], [visit('v-x', 0, TEAM_PITCH_VISIT_PAGE), visit('v-y', 0)]).size).toBe(2);
  });
});

describe('⑤ 화면 배선', () => {
  const front = (p: string) => fs.readFileSync(path.resolve(__dirname, '../../../../frontend/src', p), 'utf8');
  it('메뉴 · 화면 둘 다 감시 기록 권한(기본 ceo)일 때만 · 옛 자리(감시 기록 맨 위)는 없다', () => {
    const dash = front('pages/AdminDashboard.tsx');
    expect(dash).toContain("...(watchLogAllowed ? [{ key: 'pitchWatch', label: '제안 감시' }] : [])");
    expect(dash).toContain("{activeTab === 'pitchWatch' && watchLogAllowed && <PitchWatchTab />}");
    expect(dash.match(/<PitchWatchTab/g)).toHaveLength(1);
    expect(front('components/admin/WatchLogTab.tsx')).not.toContain('TeamPitch');
  });
  it('맞춤 제안 주소의 상세이력 창 = 같은 표', () => {
    expect(front('pages/PitchPage.tsx')).toContain('<PitchWatchList url={url} />');
  });
});
