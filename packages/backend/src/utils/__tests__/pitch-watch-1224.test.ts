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
function open(opts: { tries?: boolean; deck?: boolean; titles?: string[]; token?: string; href?: string } = {}) {
  const { tries = true, deck: isDeck = true, titles = ['표지', '가격 안내', '', '연락처'], token, href } = opts;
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
    document, URL, location: { host: 'hanjul.ai', href }, innerHeight: 800, get scrollY() { return scrollY; }, Date: { now: () => now },
    localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } },
    addEventListener: listen, setInterval: (f: () => void, ms: number) => { every.push({ f, ms, next: now + ms }); },
    setTimeout: (f: () => void, ms: number) => { once.push({ f, at: now + ms, id: ++ids }); return ids; }, clearTimeout: (id: number) => { once = once.filter((x) => x.id !== id); },
    fetch: (url: string, o: any) => { sent.push({ url, headers: o.headers, ...JSON.parse(o.body) }); return Promise.resolve(); },
  };
  ctx.window = ctx;
  const html = withPitchRecorder('<head></head>', { page: isDeck ? PITCH : TEAM_PITCH_VISIT_PAGE, id: ID, tries });
  vm.runInNewContext(/<script>([\s\S]*?)<\/script>/.exec(html)![1], ctx);
  const beats = () => sent.filter((x) => x.url.endsWith('/beat'));
  return {
    ctx, secs, sent, store, fire, last: () => beats().at(-1), count: () => beats().length,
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

/** 스크롤 칸 하나 — 세로 · 가로 크기와 지금 자리(브라우저가 주는 이름 그대로) */
const pane = (o: any = {}) => ({ scrollTop: 0, scrollLeft: 0, clientHeight: 700, clientWidth: 360, scrollHeight: 700, scrollWidth: 360, parentElement: null, children: [], ...o });
/** 페이지 안에 든 틀(DM · 메일 예시) */
function frame(o: { title?: string; docTitle?: string; root?: any; closest?: () => any } = {}) {
  const on: Record<string, Array<(e?: any) => void>> = {};
  const root = o.root ?? pane();
  const contentDocument: any = { title: o.docTitle ?? '', scrollingElement: root, addEventListener: (t: string, f: (e?: any) => void) => { (on[t] ??= []).push(f); } };
  const el = { tagName: 'IFRAME', title: o.title ?? '', contentDocument, contentWindow: { innerHeight: 700, innerWidth: 360 }, ...(o.closest ? { closest: o.closest } : {}) };
  return { el, root, fire: (t: string, e?: any) => (on[t] ?? []).forEach((f) => f(e)), scroll: (to: any, target: any = contentDocument) => { Object.assign(target === contentDocument ? root : target, to); (on.scroll ?? []).forEach((f) => f({ target })); } };
}
const video = (o: { label?: string; title?: string; caption?: string; plain?: string; slide?: () => any } = {}) => {
  // 브라우저의 querySelector 는 글 순서대로 찾는다 = 'figcaption b,figcaption' 은 바깥(설명까지 든 전체)이 먼저 나온다
  const whole = { innerText: o.plain ?? `${o.caption}\n가상 브랜드 오후담` };
  const figure = o.caption || o.plain ? { querySelector: (q: string) => (q === 'figcaption b' ? (o.caption ? { innerText: o.caption } : null) : q.includes('figcaption') ? whole : null) } : null;
  const v: any = { tagName: 'VIDEO', title: o.title ?? '', currentTime: 0, paused: false, getAttribute: (k: string) => (k === 'aria-label' ? o.label ?? null : null), closest: (q: string) => (q === '.slide' ? o.slide?.() ?? null : q === 'figure' ? figure : null) };
  /** from 초부터 to 초까지 재생(브라우저처럼 0.25초마다 알림) */
  v.run = (fire: (t: string, e: any) => void, from: number, to: number) => { for (let t = from; t <= to + 1e-9; t += 0.25) { v.currentTime = t; fire('timeupdate', { target: v }); } };
  return v;
};
const lines = (s: any, ...kinds: string[]) => s.events.filter((e: any) => kinds.includes(e.k)).map((e: any) => [e.k, e.i, e.l, e.d]);

describe('②-2 틀 안 · 영상 · 들어온 링크(★1230 C223 「상세 활동 기록을 전부 체크 할 수 있도록」)', () => {
  it('틀을 내려 본 만큼 = 틀마다 한 줄 · 가장 멀리 본 % 만 커진다(되올려도 줄지 않는다) · 이름 = 틀 제목 → 안에 든 글의 제목', () => {
    const p = open();
    const dm = frame({ title: '폴라초이스 DM', root: pane({ scrollHeight: 2800 }) }), mail = frame({ docTitle: '메일 예시', root: pane({ scrollHeight: 1400 }) });
    p.fire('load', { target: dm.el }); p.fire('load', { target: mail.el });
    p.ready(); p.go(1); p.wait(3_000);
    dm.scroll({ scrollTop: 0 });                                  // 처음 자리 = 아직 내려 보지 않았다
    dm.scroll({ scrollTop: 700 }); p.wait(200); dm.scroll({ scrollTop: 1540 }); p.wait(200); dm.scroll({ scrollTop: 100 });
    mail.scroll({ scrollTop: 700 });
    p.leave();
    expect(lines(p.last(), 'f')).toEqual([['f', 1, '폴라초이스 DM', 80], ['f', 1, '메일 예시', 100]]);
    expect(parseVisitBeat(p.last())?.events).toEqual(p.last().events);
  });
  it('옆으로 넘기는 DM = 넘긴 쪽까지 합쳐 센다 · 그 안의 작은 상품 띠를 민 것은 진도로 치지 않는다', () => {
    const p = open(), dm = frame({ title: 'DM' });
    const viewer = pane({ scrollWidth: 1440, parentElement: dm.root }), pages = [0, 1, 2, 3].map(() => pane({ scrollHeight: 1400, parentElement: viewer }));
    viewer.children = pages;
    const shelf = pane({ clientHeight: 180, scrollHeight: 180, scrollWidth: 1200, parentElement: pages[1] });
    p.fire('load', { target: dm.el }); p.ready(); p.go(0); p.wait(1_500);
    dm.scroll({ scrollLeft: 360 }, viewer);                        // 넷 가운데 둘째 쪽의 위 절반
    dm.scroll({ scrollLeft: 840 }, shelf);
    p.leave();
    expect(lines(p.last(), 'f')).toEqual([['f', 0, 'DM', 38]]);
    dm.scroll({ scrollTop: 700 }, pages[1]); p.leave();            // 둘째 쪽을 끝까지
    expect(lines(p.last(), 'f')).toEqual([['f', 0, 'DM', 50]]);
    const q = open(), one = frame({ title: 'x' });
    q.fire('load', { target: one.el }); q.ready(); q.go(0); q.wait(1_500);
    one.scroll({ scrollLeft: 840 }, pane({ clientHeight: 180, scrollHeight: 180, scrollWidth: 1200, parentElement: one.root })); q.wait(1_000); q.leave();
    expect(lines(q.last(), 'f')).toEqual([]);
  });
  it('틀 안에서 누른 것 = 글자까지 따로 남고 1초 뒤 보낸다 · 틀 안의 저장 · 복사 시도도 같은 시도로 · Team(tries 꺼짐)은 시도를 안 남긴다', () => {
    const p = open(), dm = frame({ title: 'DM' });
    p.fire('load', { target: dm.el }); p.ready(); p.go(2); p.wait(500);
    dm.fire('click', { target: { closest: () => button('셀룰러유스 롱제비티 세럼') } }); dm.fire('click', { target: { closest: () => null } });
    dm.fire('contextmenu'); dm.fire('keydown', { ctrlKey: true, code: 'KeyS', key: 's' });
    p.wait(1_100);
    expect(p.last().events.filter((e: any) => e.k !== 's').map((e: any) => [e.k, e.i, e.l])).toEqual([['d', 2, '셀룰러유스 롱제비티 세럼'], ['t', 2, 'contextmenu'], ['t', 2, 'save']]);
    const t = open({ tries: false, deck: false }), f = frame();
    t.fire('load', { target: f.el }); t.ready(); f.fire('contextmenu'); t.wait(1_100); t.leave();
    expect(t.last().events.filter((e: any) => e.k === 't')).toEqual([]);
  });
  it('영상 = 실제로 본 초(건너뛴 곳 빼고 · 되감아 다시 본 것 한 번 · 멈춘 채 끌어 본 것 0) · 영상마다 한 줄 · 틀 안의 영상도', () => {
    const p = open(), dm = frame({ title: 'DM' }), cf = video({ label: '15초 영상' }), inner = video({ title: 'DM 영상' });
    p.fire('load', { target: dm.el }); p.ready(); p.go(3); p.wait(1_500);
    cf.run(p.fire, 0, 7.25); cf.run(p.fire, 12, 14.75); cf.run(p.fire, 2, 5); p.fire('timeupdate', { target: { tagName: 'AUDIO' } });
    cf.paused = true; cf.run(p.fire, 8, 11);
    inner.run(dm.fire, 0, 4);
    p.leave();
    expect(lines(p.last(), 'v')).toEqual([['v', 3, '15초 영상', 10], ['v', 3, 'DM 영상', 4]]);
  });
  it('되풀이해 도는 15초 영상 = 몇 바퀴를 돌아도 15초', () => {
    const p = open(), v = video({ label: 'CF' });
    p.ready(); p.go(3); p.wait(1_500);
    for (let i = 0; i < 3; i++) v.run(p.fire, 0.05, 14.9);
    p.leave();
    expect(lines(p.last(), 'v')).toEqual([['v', 3, 'CF', 15]]);
  });
  it('영상 이름 = 영상 자체 → 바로 아래 설명글의 제목(굵은 글자 · 설명은 안 붙음) → 설명글 전체 → 없으면 빈칸', () => {
    const p = open();
    p.ready(); p.go(3); p.wait(1_500);
    [video({ caption: '카페 새 메뉴' }), video({ plain: '생활용품' }), video({ label: '화장품 영상', caption: '화장품' }), video()].forEach((v, i) => v.run(p.fire, 0, 2 + i));
    p.leave();
    expect(lines(p.last(), 'v')).toEqual([['v', 3, '카페 새 메뉴', 2], ['v', 3, '생활용품', 3], ['v', 3, '화장품 영상', 4], ['v', 3, '', 5]]);
  });
  it('화면을 가린 동안 · 다른 쪽에 있는 동안 돌아간 몫은 안 센다 · 그 구간을 돌아와서 보면 그때 센다', () => {
    const p = open(), v = video({ label: 'CF', slide: () => p.secs[1] });
    const seconds = () => { p.leave(); return lines(p.last(), 'v'); };
    p.ready(); p.go(0); p.wait(1_500); v.run(p.fire, 0, 5);          // 아직 앞 쪽
    p.go(1); p.wait(600); v.run(p.fire, 5.25, 8);
    expect(seconds()).toEqual([['v', 1, 'CF', 3]]);
    p.show(false); v.run(p.fire, 8.25, 14.75); v.run(p.fire, 0, 0.5); p.show(true);
    v.run(p.fire, 0.75, 1);
    expect(seconds()).toEqual([['v', 1, 'CF', 3]]);
    v.run(p.fire, 0, 15);                                             // 돌아와 처음부터 끝까지
    expect(seconds()).toEqual([['v', 1, 'CF', 15]]);
  });
  it('다른 쪽에 있는 틀 · 영상이 혼자 도는 것 · 화면이 가려진 동안은 남기지 않는다', () => {
    const p = open(), away = frame({ title: 'x', root: pane({ scrollHeight: 1400 }), closest: () => p.secs[2] }), here = frame({ title: 'y', root: pane({ scrollHeight: 1400 }), closest: () => p.secs[0] });
    for (const f of [away, here]) p.fire('load', { target: f.el });
    p.ready(); p.go(0); p.wait(1_500);
    away.scroll({ scrollTop: 700 }); video().run(away.fire, 0, 9);
    p.show(false); here.scroll({ scrollTop: 300 }); p.show(true);
    here.scroll({ scrollTop: 350 }); p.leave();
    expect(lines(p.last(), 'f', 'v')).toEqual([['f', 0, 'y', 75]]);
  });
  it('머문 초가 그대로여도 본 %가 커졌으면 떠날 때 보낸다 · 상한에 찬 뒤에도 이미 있는 줄의 값은 커지고 새 줄은 안 생긴다', () => {
    const p = open(), dm = frame({ title: 'DM', root: pane({ scrollHeight: 2800 }) }), late = frame({ title: '늦은 틀', root: pane({ scrollHeight: 1400 }) });
    p.fire('load', { target: dm.el }); p.fire('load', { target: late.el }); p.ready(); p.go(0); p.wait(2_000);
    dm.scroll({ scrollTop: 700 }); p.leave();
    const n = p.count();
    dm.scroll({ scrollTop: 1400 }); p.leave();
    expect(p.count()).toBe(n + 1);
    for (let i = 0; i < PITCH_EVENTS_MAX + 5; i++) p.click(button(`단추 ${i}`));
    dm.scroll({ scrollTop: 2100 }); late.scroll({ scrollTop: 700 }); p.leave();
    expect(p.last().events).toHaveLength(PITCH_EVENTS_MAX);
    expect(lines(p.last(), 'f')).toEqual([['f', 0, 'DM', 100]]);
  });
  it('들여다볼 수 없는 틀(바깥 사이트) = 조용히 넘어가고 나머지 기록은 그대로', () => {
    const p = open();
    p.fire('load', { target: { tagName: 'IFRAME', title: '바깥', get contentDocument() { throw new Error('cross-origin'); } } });
    p.fire('load', { target: { tagName: 'IFRAME', title: '바깥', contentDocument: null } }); p.fire('load', { target: { tagName: 'IMG' } });
    p.ready(); p.go(0); p.wait(2_000); p.leave();
    expect(p.last().events).toHaveLength(1);
  });
  it('쪽 구분이 없는 페이지(DM 한 장 주소) = 문서 전체를 내려 본 % · 쪽이 있는 페이지는 바깥 스크롤을 따로 남기지 않는다', () => {
    const root = pane({ scrollHeight: 1400 });
    const run = (titles?: string[]) => { const p = open({ deck: false, titles }); Object.assign(p.ctx.document, { title: '폴라초이스 고객 안내', scrollingElement: root }); p.ready(); p.wait(1_500); root.scrollTop = 420; p.fire('scroll', { target: p.ctx.document }); p.wait(1_000); p.leave(); return lines(p.last(), 'f'); };
    expect(run([])).toEqual([['f', 0, '폴라초이스 고객 안내', 80]]);
    expect(run()).toEqual([]);
  });
  it('들어온 링크(?p=one) = 여는 신호에 싣는다 · 없으면 빈칸 · 방문 번호 = 페이지의 단추가 쓸 수 있게 내준다(만나기 요청)', () => {
    expect(open({ href: 'https://hanjul.ai/api/pitch/x?p=one' }).sent[0]).toMatchObject({ src: 'one', referrerHost: 'mail.example.com' });
    expect(open({ href: 'https://hanjul.ai/api/pitch/x' }).sent[0].src).toBeNull();
    const p = open();
    expect(p.sent[0].src).toBeNull();
    expect(p.ctx.hjlVisit).toBe(ID);
  });
  it('페이지가 통신 함수를 막아도(예시 DM) 기록은 나간다', () => {
    const p = open();
    p.ctx.fetch = () => { throw new Error('막음'); };
    p.ready(); p.go(0); p.wait(2_000); p.leave();
    expect(p.count()).toBe(1);
  });
  it('가장 긴 한 일로 상한까지 채워도 떠날 때 보내는 한도(64KB) 안', () => {
    const events = Array(PITCH_EVENTS_MAX).fill({ a: 86_400, k: 'c', i: 63, l: '🎁'.repeat(40) });
    expect(PITCH_EVENTS_MAX).toBe(240);
    expect(Buffer.byteLength(JSON.stringify({ id: ID, page: PITCH, browserKey: BK, seconds: 60, maxSlide: 63, slides: Array(64).fill(21_600), events }))).toBeLessThan(60_000);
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
    // ★1230 C223 틀을 본 % · 틀 안 누름 · 영상 본 초 — 두 페이지 모두 · JBN 은 그대로 안 받는다
    const more = [{ a: 1, k: 'f', i: 0, l: 'DM', d: 80 }, { a: 2, k: 'd', i: 0, l: '세럼' }, { a: 3, k: 'v', i: 0, l: '', d: 12 }];
    expect(beat(more)?.events).toEqual(more);
    expect(beat(more, TEAM_PITCH_VISIT_PAGE)?.events).toEqual(more);
    expect(beat(more, 'jbn')?.events).toBeNull();
    for (const bad of [{ a: 1, k: 'f', i: 0, l: 'DM', d: 101 }, { a: 1, k: 'f', i: 0, l: 'DM' }, { a: 1, k: 'v', i: 0, l: '', d: -1 }, { a: 1, k: 'v', i: 0, l: '', d: 1.5 }]) expect(beat([bad])?.events, JSON.stringify(bad)).toBeNull();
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
