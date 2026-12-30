// replaces: none
/**
 * ★ 2026-12-24 C209 제안 감시 — 실 PostgreSQL 판(원장 C209-DDL-1 을 글자 그대로 돌린다)
 *   0. 칸이 없을 때 = JBN 그대로 · 한 일이 실린 제안 신호 · 불러오기만 42703(경로는 503)
 *   1. 한 일 저장 = 늦게 닿은 옛 신호 · 줄어든 목록 · 흐른 시간을 넘는 값은 버린다
 *   2. 한 화면 읽기 = 연 기록 + 본 기록 + 시도 · 여러 곳에서 열림 · 주소 하나로 좁히기 · 켜고 끈 이력(누가)
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import { pool, query } from '../../config/database';
import { ledgerBlockSql } from './pg/global-setup';
import { insertMinimalRow } from './pg/fixtures';
import { recordVisitStart, recordVisitBeat, loadPublicVisits, parseVisitBeat, pitchVisitPage, TEAM_PITCH_VISIT_PAGE } from '../public-visits';
vi.mock('../watch-alert', async (orig) => ({ ...(await orig<typeof import('../watch-alert')>()), fillIpOwners: vi.fn(async (known: Map<string, string>) => new Map(known)), listPitchPages: vi.fn(async () => []) }));
import { loadPitchWatch, loadPitchWatchHistory } from '../pitch-watch';
import { fillIpOwners } from '../watch-alert';

const PITCH = pitchVisitPage('abcdef12');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const start = async (page: string, o: { ip?: string; ago?: number; loginId?: string; userType?: string; id?: string } = {}) => {
  const v = { id: o.id ?? randomUUID(), browserKey: randomUUID() };
  await recordVisitStart({ ...v, page: page as any, src: null, referrerHost: null }, { ip: o.ip ?? '203.0.113.7', userAgent: UA, loginId: o.loginId ?? null, userType: o.userType ?? null });
  await query(`UPDATE public_page_visits SET started_at = now() - make_interval(secs => $2), last_seen_at = now() - make_interval(secs => $2) WHERE id = $1`, [v.id, o.ago ?? 100]);
  return v;
};
const click = (a: number, l: string, i = 0) => ({ a, k: 'c', i, l });
const beat = (v: { id: string; browserKey: string }, page: string, slides: number[], events?: unknown[], seconds = 5) =>
  recordVisitBeat(parseVisitBeat({ ...v, page, seconds, maxSlide: slides.length - 1, slides, events })!);
const saved = async (id: string) => (await query(`SELECT events FROM public_page_visits WHERE id = $1`, [id])).rows[0].events;
const audit = (action: string, details: any, ago = 100, userId: string | null = null, targetId: string | null = null) =>
  query(`INSERT INTO audit_logs (action, target_type, details, created_at, user_id, target_id) VALUES ($1, 'pitch_page', $2::jsonb, now() - make_interval(secs => $3), $4, $5)`, [action, JSON.stringify(details), ago, userId, targetId]);

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C145-DDL-2'));
  await pool.query(ledgerBlockSql('C174-DDL-1'));
  await pool.query(ledgerBlockSql('C205-DDL-1'));
  await pool.query(`ALTER TABLE public_page_visits DROP COLUMN IF EXISTS events`);
});

describe('0. 한 일 칸 전', () => {
  it('JBN = 신호 · 불러오기 그대로 · 한 일이 실린 제안 신호 · 제안 감시 불러오기만 42703 · 한 일 없는 제안 신호는 쌓인다', async () => {
    const j = await start('jbn');
    await beat(j, 'jbn', [1], [click(1, 'x')]);
    expect((await loadPublicVisits('jbn', 7, async () => new Map())).rows.find((r) => r.id === j.id)!.seconds).toBeGreaterThan(0);
    const p = await start(PITCH);
    await expect(beat(p, PITCH, [1], [click(1, 'x')])).rejects.toMatchObject({ code: '42703' });
    await beat(p, PITCH, [1]);
    await expect(loadPitchWatch(7)).rejects.toMatchObject({ code: '42703' });
    await query(`DELETE FROM public_page_visits`);
  });
});

describe('1. 한 일 저장', () => {
  beforeAll(async () => { await pool.query(ledgerBlockSql('C209-DDL-1')); });
  it('늘어난 목록으로 바뀌고 · 늦게 닿은 옛 신호 · 줄어든 목록 · 흐른 시간을 넘는 신호는 버린다 · 한 일 없는 신호는 칸을 안 건드린다', async () => {
    const p = await start(PITCH);
    await beat(p, PITCH, [10], [click(3, '가')]);
    await beat(p, PITCH, [10, 5], [click(3, '가'), click(12, '나', 1)]);
    expect(await saved(p.id)).toEqual([click(3, '가'), click(12, '나', 1)]);
    await beat(p, PITCH, [10], [click(3, '가')]);                         // 늦게 닿은 옛 신호(합이 작다)
    await beat(p, PITCH, [10, 6], [click(3, '가')]);                      // 목록이 줄었다
    await beat(p, PITCH, [10, 4000], [click(1, 'ㄱ'), click(2, 'ㄴ'), click(3, 'ㄷ')]); // 연 지 100초인데 4010초
    await beat(p, PITCH, [10, 6]);
    expect(await saved(p.id)).toEqual([click(3, '가'), click(12, '나', 1)]);
    await beat(p, PITCH, [10, 7], [click(3, '가'), click(12, '나', 1), { a: 14, k: 't', i: 1, l: 'copy' }]);
    expect(await saved(p.id)).toHaveLength(3);
  });
  it('이모지 · 따옴표 · 반쪽 글자가 섞인 단추 이름도 저장된다(jsonb 거절 0)', async () => {
    const p = await start(PITCH);
    await beat(p, PITCH, [5], [click(1, `"큰 따옴표" \\ \u0000 🎁 \ud83d`)]);
    expect((await saved(p.id))[0].l).toContain('🎁');
  });
});

describe('2. 한 화면 읽기', () => {
  beforeAll(async () => { await query(`DELETE FROM public_page_visits`); await query(`DELETE FROM audit_logs`); });
  it('맞춤 = 연 기록(IP · 회선 · 기기)과 방문(본 곳 · 누른 것)이 번호로 한 줄 · 시간순 · 시도 이름은 한글', async () => {
    const v = await start(PITCH, { ago: 60 });
    await audit('pitch_open', { page: 'abcdef12', ip: '203.0.113.7', owner: '시험통신', device: '윈도우 PC', office: false, visit: v.id }, 60);
    await beat(v, PITCH, [10, 20, 0], [{ a: 10, k: 's', i: 1, l: '가격 안내', d: 20 }, click(15, '가격 보기', 1), { a: 0, k: 's', i: 0, l: '표지', d: 10 }, { a: 18, k: 't', i: 1, l: 'contextmenu' }, click(20, '#video', 1)], 30);
    const { rows } = await loadPitchWatch(7);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'open', what: '열람', page: 'abcdef12', ip: '203.0.113.7', owner: '시험통신', device: '윈도우 PC', openMissing: false, visit: { seconds: 30, far: 3, total: 3, clicks: 2, detailed: true, full: false, slides: [10, 20, 0] } });
    expect(rows[0].visit!.steps.map((s) => [s.kind, s.label, s.slide, s.seconds])).toEqual([
      ['see', '표지', 1, 10], ['see', '가격 안내', 2, 20], ['click', '가격 보기', 2, undefined], ['try', '우클릭', 2, undefined], ['click', '영상', 2, undefined],
    ]);
    expect(Date.parse(rows[0].visit!.steps[2].at) - Date.parse(rows[0].at)).toBe(15_000);
  });
  it('Team = 서명된 시도 신호가 그 열람 줄에 붙는다(다른 IP 면 표시) · 열람 줄이 없는 시도와 막힘은 따로 한 줄', async () => {
    const v = await start(TEAM_PITCH_VISIT_PAGE, { ago: 50, loginId: 'kim' });
    const who = { company: '결온 시험', loginId: 'kim', ip: '203.0.113.9', owner: '시험 회선' };
    await audit('team_pitch_open', { ...who, visit: v.id }, 50);
    await audit('team_pitch_signal', { ...who, kind: 'save', visit: v.id }, 40);
    await audit('team_pitch_signal', { ...who, kind: 'copy', ip: '198.51.100.4', visit: v.id }, 30);
    await audit('team_pitch_signal', { ...who, kind: 'print' }, 20);
    await audit('team_pitch_blocked', { ...who, kind: 'other_ip', ip: '198.51.100.4', issuedIp: '203.0.113.9' }, 10);
    const team = (await loadPitchWatch(7)).rows.filter((r) => r.page === 'team');
    expect(team.map((r) => r.what)).toEqual(['막힘 · 다른 IP 에서 주소 사용', '시도 · 인쇄', '열람']);
    expect(team[0]).toMatchObject({ issuedIp: '203.0.113.9', visit: null, places: null });
    expect(team[2]).toMatchObject({ company: '결온 시험', loginId: 'kim' });
    expect(team[2].visit!.steps.map((s) => [s.label, s.otherIp])).toEqual([['저장', undefined], ['복사', '198.51.100.4']]);
  });
  it('★1228 새로고침으로 막혔다가 곧바로 다시 열린 것 = 열람 줄 하나 · 다시 안 열린 것 · 다른 곳 · 다른 계정 · 한참 뒤에 연 것 = 막힘 그대로', async () => {
    const who = { company: '결온 시험', loginId: 'again', ip: '203.0.113.95' };
    await audit('team_pitch_blocked', { ...who, kind: 'expired', issuedIp: who.ip }, 500); await audit('team_pitch_open', { ...who, visit: randomUUID() }, 495);
    await audit('team_pitch_blocked', { ...who, kind: 'reused', issuedIp: who.ip }, 400); await audit('team_pitch_open', { ...who, visit: randomUUID() }, 398);
    await audit('team_pitch_blocked', { ...who, kind: 'expired', issuedIp: who.ip }, 300); await audit('team_pitch_open', { ...who, visit: randomUUID() }, 240);
    await audit('team_pitch_blocked', { ...who, kind: 'other_ip', issuedIp: '203.0.113.96' }, 200); await audit('team_pitch_open', { ...who, visit: randomUUID() }, 198);
    await audit('team_pitch_blocked', { ...who, kind: 'expired', issuedIp: who.ip }, 100); await audit('team_pitch_open', { ...who, loginId: 'someone', visit: randomUUID() }, 98);
    const rows = (await loadPitchWatch(7)).rows.filter((r) => r.loginId === 'again').map((r) => r.what);
    expect(rows).toEqual(['막힘 · 시간 지난 주소', '열람', '막힘 · 다른 IP 에서 주소 사용', '열람', '막힘 · 시간 지난 주소', '열람', '열람']);
  });
  it('★1228 막힘 둘 뒤 열람 하나 = 앞의 막힘은 남고 바로 앞 막힘만 열람으로 · 막힘 · 열람이 번갈아 둘씩 = 열람 둘', async () => {
    const who = { company: '결온 시험', loginId: 'twice', ip: '203.0.113.97' }, block = (ago: number) => audit('team_pitch_blocked', { ...who, kind: 'expired', issuedIp: who.ip }, ago), opened = (ago: number) => audit('team_pitch_open', { ...who, visit: randomUUID() }, ago);
    await block(100); await block(95); await opened(93);
    const of = async () => (await loadPitchWatch(7)).rows.filter((r) => r.loginId === 'twice').map((r) => r.what);
    expect(await of()).toEqual(['열람', '막힘 · 시간 지난 주소']);
    await block(60); await opened(58); await block(55); await opened(53);
    expect(await of()).toEqual(['열람', '열람', '열람', '막힘 · 시간 지난 주소']);
  });
  it('방문 등록이 실패해 본 기록이 없어도 서명된 시도는 따로 한 줄로 보인다(Codex 1R #1)', async () => {
    const id = randomUUID(), who = { company: '결온 시험', loginId: 'lost', ip: '203.0.113.90' };
    await audit('team_pitch_open', { ...who, visit: id }, 9);
    await audit('team_pitch_signal', { ...who, kind: 'save', visit: id }, 8);
    const rows = (await loadPitchWatch(7)).rows.filter((r) => r.loginId === 'lost');
    expect(rows.map((r) => [r.type, r.what, r.visit])).toEqual([['signal', '시도 · 저장', null], ['open', '열람', null]]);
  });
  it('Team 열람 번호로 다른 페이지 방문이 등록돼 있어도 그 줄에 안 붙는다 = 서명된 시도만 · 다른 페이지 방문은 제 페이지 줄로(Codex 2R)', async () => {
    const id = randomUUID(), who = { company: '결온 시험', loginId: 'mix', ip: '203.0.113.92' }, other = pitchVisitPage('0000beef');
    await audit('team_pitch_open', { ...who, visit: id }, 9);
    await audit('team_pitch_signal', { ...who, kind: 'save', visit: id }, 8);
    await beat(await start(other, { id, ago: 7 }), other, [3], [{ a: 1, k: 't', i: 0, l: 'copy' }], 3);
    const rows = (await loadPitchWatch(7)).rows;
    expect(rows.filter((r) => r.loginId === 'mix').map((r) => [r.type, r.what, r.visit])).toEqual([['signal', '시도 · 저장', null], ['open', '열람', null]]);
    expect(rows.filter((r) => r.page === '0000beef').map((r) => [r.openMissing, r.visit!.steps.map((s) => s.label)])).toEqual([[true, ['복사']]]);
    // 주소 하나로 좁힌 표 · 비토 소개 페이지(jbn) 번호도 같다
    const id2 = randomUUID(), id3 = randomUUID();
    await audit('pitch_open', { page: '0000aaaa', ip: '203.0.113.93', visit: id2 }, 6); await start(other, { id: id2, ago: 6 });
    await audit('pitch_open', { page: '0000aaaa', ip: '203.0.113.93', visit: id3 }, 5); await start('jbn', { id: id3, ago: 5 });
    expect((await loadPitchWatch(7, '0000aaaa')).rows.map((r) => [r.page, r.visit])).toEqual([['0000aaaa', null], ['0000aaaa', null]]);
    expect((await loadPitchWatch(7)).rows.some((r) => r.key === id3)).toBe(false);
  });
  it('어제 연 페이지에서 오늘 온 시도 = 오늘 줄은 시도 하나뿐 · 어제 열람을 끌어오지 않는다(Codex 1R #3)', async () => {
    const who = { company: '결온 시험', loginId: 'late', ip: '203.0.113.91' }, day = 86_400;
    const v = await start(TEAM_PITCH_VISIT_PAGE, { ago: 2 * day, loginId: 'late', ip: '203.0.113.91' });
    await audit('team_pitch_open', { ...who, visit: v.id }, 2 * day);
    await audit('team_pitch_signal', { ...who, kind: 'copy', visit: v.id }, 0);
    const of = async (days: number) => (await loadPitchWatch(days)).rows.filter((r) => r.loginId === 'late').map((r) => [r.type, r.openMissing, r.visit?.steps.length ?? null]);
    expect(await of(1)).toEqual([['signal', false, null]]);
    expect(await of(7)).toEqual([['open', false, 1]]);
  });
  it('여러 곳에서 열림 = 화면을 실제로 본 서로 다른 곳 · 사무실 · 슈퍼관리자 흔적 · 0초(미리보기 로봇) 빼고 · 같은 통신사 휴대폰 회선은 하나', async () => {
    process.env.WATCH_OFFICE_IPS = '198.51.100.200';
    const see = async (ip: string, o: any = {}, seconds = 5) => { const v = await start(PITCH, { ip, ago: 40, ...o }); if (seconds) await beat(v, PITCH, [seconds], [], seconds); return v; };
    const places = async () => (await loadPitchWatch(7, 'abcdef12')).rows[0].places;
    expect(await places()).toBe(1);
    await see('198.51.100.200');                              // 사무실
    await see('198.51.100.50', { userType: 'super_admin' });   // 대표가 휴대폰으로 확인
    await see('198.51.100.60', {}, 0);                         // 미리보기 로봇
    expect(await places()).toBe(1);
    for (const ip of ['192.0.2.10', '192.0.2.11']) { await see(ip); await audit('pitch_open', { page: 'abcdef12', ip, owner: 'SK텔레콤 · 휴대폰 등 통신사 공용' }, 40); }
    expect(await places()).toBe(2);
    await see('192.0.2.77');
    expect(await places()).toBe(3);
    // 열 때 회선 조회가 실패했던 IP 를 다시 찾으면 = 표의 회선 주인과 같은 값으로 센다(같은 통신사 = 그대로 3 · Codex 1R #4)
    await see('192.0.2.12'); await audit('pitch_open', { page: 'abcdef12', ip: '192.0.2.12', owner: '주인 조회 실패' }, 40);
    expect(await places()).toBe(4);
    vi.mocked(fillIpOwners).mockImplementationOnce(async (known, ips) => { expect(ips).toContain('192.0.2.12'); return new Map(known).set('192.0.2.12', 'SK텔레콤 · 휴대폰 등 통신사 공용'); });
    expect(await places()).toBe(3);
    delete process.env.WATCH_OFFICE_IPS;
  });
  it('연 기록이 없는 방문도 숨기지 않는다 · 연 기록만 있으면(로봇 · 바로 닫음) 방문 없음 · 주소 하나로 좁히면 다른 주소 · Team 은 안 섞인다', async () => {
    const lone = await start(pitchVisitPage('12345678'), { ago: 30 });
    await audit('pitch_open', { page: '12345678', ip: '203.0.113.50', device: '로봇(메신저 · 게시판에 붙은 주소를 따라옴) · kakaotalk-scrap/1.0' }, 5000);
    const { rows, truncated } = await loadPitchWatch(7, '12345678');
    expect(truncated).toBe(false);
    expect(rows.map((r) => [r.page, r.openMissing, r.visit?.detailed ?? null, r.robot])).toEqual([['12345678', true, false, false], ['12345678', false, null, true]]);
    expect(rows[0].key).toBe(lone.id);
  });
  it('★1230 C223 틀을 본 % · 틀 안 누름 · 영상 본 초 · 윗분용 링크 · 만나기 요청이 그 열람 줄에 시간순으로', async () => {
    const page = pitchVisitPage('c2230001'), ip = '203.0.113.201';
    const v = await start(page, { ago: 90, ip });
    await query(`UPDATE public_page_visits SET src = 'one' WHERE id = $1`, [v.id]);
    await audit('pitch_open', { page: 'c2230001', ip, visit: v.id }, 90);
    await beat(v, page, [20, 30], [{ a: 5, k: 'f', i: 0, l: '폴라초이스 DM', d: 80 }, { a: 8, k: 'd', i: 0, l: '롱제비티 세럼' }, { a: 9, k: 'f', i: 0, l: '', d: 30 }, { a: 25, k: 'v', i: 1, l: '', d: 12 }, { a: 26, k: 'v', i: 1, l: '카페 새 메뉴', d: 4 }, click(40, '이 시안으로 만나기', 1)], 50);
    await audit('pitch_reply', { page: 'c2230001', ip, visit: v.id, fix: ['text', 'color'], when: 'next_am' }, 45);
    const { rows } = await loadPitchWatch(7, 'c2230001');
    expect(rows).toHaveLength(1);
    expect(rows[0].visit).toMatchObject({ src: 'one', clicks: 2 });
    expect(rows[0].visit!.steps.map((s) => [s.kind, s.label, s.slide])).toEqual([
      ['view', '폴라초이스 DM 80%까지 봄', 1], ['click', '화면 안 · 롱제비티 세럼', 1], ['view', '예시 화면 30%까지 봄', 1], ['view', '영상 12초 봄', 2], ['view', '영상 · 카페 새 메뉴 4초 봄', 2],
      ['click', '이 시안으로 만나기', 2], ['reply', '고칠 곳 글, 색 · 다음 주 오전', null],
    ]);
    expect(rows[0].reply).toEqual(rows[0].visit!.steps.at(-1));
    expect((await loadPitchWatch(7)).rows.find((r) => r.page === 'c2230001')!.reply).toBeTruthy();   // 전체 표에도
  });
  it('★1230 C223 만나기 요청은 이을 열람이 없어도 숨지 않는다 · 본 기록이 없으면 연 줄에 · 번호만 같은 다른 주소에는 안 붙는다', async () => {
    const ip = '203.0.113.202', day = 86_400;
    const only = randomUUID();
    await audit('pitch_open', { page: 'c2230002', ip, visit: only }, 60);
    await audit('pitch_reply', { page: 'c2230002', ip, visit: only, fix: [], when: null }, 30);
    expect((await loadPitchWatch(7, 'c2230002')).rows.map((r) => [r.type, r.visit, r.reply?.label])).toEqual([['open', null, '고른 것 없음']]);
    // 어제 열어 둔 화면에서 오늘 누름 = 오늘 줄로 따로
    const old = await start(pitchVisitPage('c2230003'), { ago: 2 * day, ip });
    await audit('pitch_open', { page: 'c2230003', ip, visit: old.id }, 2 * day);
    await audit('pitch_reply', { page: 'c2230003', ip, visit: old.id, fix: ['photo'], when: 'later' }, 0);
    expect((await loadPitchWatch(1, 'c2230003')).rows.map((r) => [r.type, r.what, r.ip, r.reply?.label])).toEqual([['reply', '만나기 요청', ip, '고칠 곳 사진 · 그다음 주']]);
    expect((await loadPitchWatch(7, 'c2230003')).rows.map((r) => r.type)).toEqual(['open']);
    await audit('pitch_open', { page: 'c2230005', ip, visit: only }, 20);
    expect((await loadPitchWatch(7, 'c2230005')).rows.map((r) => [r.type, r.reply])).toEqual([['open', null]]);
    // 연 기록이 없는 방문의 요청
    const lone = await start(pitchVisitPage('c2230004'), { ago: 40, ip });
    await audit('pitch_reply', { page: 'c2230004', ip, visit: lone.id, fix: [], when: 'next_pm' }, 10);
    expect((await loadPitchWatch(7, 'c2230004')).rows.map((r) => [r.type, r.openMissing, r.reply?.label])).toEqual([['open', true, '다음 주 오후']]);
  });
  it('켜고 끈 이력 = 누가 · 언제 · 무엇을 · 최근부터', async () => {
    const co = randomUUID(), sa = randomUUID();
    await insertMinimalRow(pool, 'companies', { id: co, company_name: '결온 시험' });
    await insertMinimalRow(pool, 'super_admins', { id: sa, login_id: `sa-${sa.slice(0, 8)}` });
    await audit('team_pitch_setting', { kind: 'company', enabled: true }, 30, sa, co);
    await audit('team_pitch_setting', { kind: 'external', allow: true }, 20, sa);
    await audit('pitch_issue', { page: 'abcdef12', company: '기업은행' }, 10, sa);
    const h = await loadPitchWatchHistory(7);
    expect(h.map((x) => [x.what, x.target, x.loginId])).toEqual([
      ['맞춤 제안 주소 만듦', '기업은행', `sa-${sa.slice(0, 8)}`], ['외부 IP 허용 켬', '', `sa-${sa.slice(0, 8)}`], ['제안 메뉴 켬', '결온 시험', `sa-${sa.slice(0, 8)}`],
    ]);
  });
});
