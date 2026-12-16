// replaces: none
/**
 * C189 다시 켤 때 「지금 보내기 / 정한 시각에 보내기」 · 실 PostgreSQL(★ 2026-12-16 · 설계서 docs/2026-12-16-journey-resume-timing-design.md §7 P1 ~ P8)
 *   운영 함수 그대로(activateJourney · activateJourneyGuarded · activateJourneysInOrder · applyResumeAdjustments · resumeStats · RESUME_KEEP_CLOCK_SQL).
 *   기대값 = 손으로 정한 KST 시각(독립 출처 = 설계서 문장) · 날짜를 고르는 칸(next_business_day)은 기준 시각을 글자로 넣어 요일을 고정한다.
 *   2026-12-17 = 목 · 12-19 = 토 · 12-20 = 일 · 12-21 = 월(KST).
 */
import { describe, it, expect } from 'vitest';
import { randomUUID } from 'crypto';
import { pool, query } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { activateJourney } from '../journey-builder';
import { activateJourneyGuarded, activateJourneysInOrder } from '../journey-activation';
import { applyResumeAdjustments, resumeStats, mergeResumeOutcomes, resumeAnswer, RESUME_KEEP_CLOCK_SQL, keepPlannedRunSql, dropErrorLogReasonsSql, PLANNED_RUN_REASON } from '../journey-resume';
import { ERRORED_ON_DAY_SQL } from '../journey-selfcheck';
import { MANUAL_PAUSE_REASON } from '../journey-pause-reason';

type StepSpec = { type: 'message' | 'wait' | 'condition' | 'end'; mode?: string; hour?: number | null; event?: string | null };
const MSG = (mode = 'relative', hour: number | null = null): StepSpec => ({ type: 'message', mode, hour });
const TIME_WAIT: StepSpec = { type: 'wait', mode: 'relative' };
const EVENT_WAIT: StepSpec = { type: 'wait', mode: 'relative', event: 'cdp.purchase' };
const COND: StepSpec = { type: 'condition', mode: 'relative' };
const END: StepSpec = { type: 'end', mode: 'relative' };

let seq = 0;
async function world(): Promise<{ co: string; admin: string; cb: string }> {
  const co = randomUUID(); const admin = randomUUID();
  const n = String(++seq).padStart(3, '0');
  const cb = `021216${n}9`;
  await insertMinimalRow(pool, 'companies', { id: co, company_name: `C189 다시 켜기 보낼 때 ${n}` });
  await insertMinimalRow(pool, 'users', { id: admin, company_id: co, user_type: 'admin', is_active: true, login_id: `t-c189-${co.slice(0, 8)}` });
  await insertMinimalRow(pool, 'sender_numbers', { id: randomUUID(), company_id: co, phone_number: cb, is_active: true, is_verified: true });
  return { co, admin, cb };
}
async function journey(w: { co: string; admin: string; cb: string }, steps: StepSpec[], o: { status?: string; startKind?: string; lineage?: string; closed?: boolean; pretest?: boolean } = {}): Promise<{ id: string; steps: string[] }> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'journeys', {
    id, company_id: w.co, created_by: w.admin, name: `C189 여정 ${id.slice(0, 6)}`, status: o.status ?? 'paused', start_kind: o.startKind ?? 'event', trigger_event: 'custom',
    trigger_filters: { all_customers: true }, callback_number: w.cb, last_pretest_passed_at: o.pretest === false ? null : new Date().toISOString(),
    ...(o.lineage ? { lineage_id: o.lineage } : {}), ...(o.closed ? { entry_closed_at: new Date().toISOString() } : {}),
  });
  if ((o.status ?? 'paused') === 'paused') await pool.query(`UPDATE journeys SET paused_at = NOW() - INTERVAL '3 days', pause_reason = $2 WHERE id = $1`, [id, MANUAL_PAUSE_REASON]);
  const ids: string[] = [];
  for (const [i, s] of steps.entries()) {
    const sid = randomUUID();
    await insertMinimalRow(pool, 'journey_steps', {
      id: sid, journey_id: id, step_order: i + 1, step_type: s.type, channel: 'sms', message_template: '반가워요. 오늘 매장에 들러 주세요.',
      delay_mode: s.mode ?? 'relative', delay_hours: 0, target_hour_kst: s.hour ?? null, wait_event_name: s.event ?? null,
    });
    ids.push(sid);
  }
  return { id, steps: ids };
}
/** 실행 한 줄 — at = SQL 식(KST 글자 또는 NOW 기준) · 고객은 도달 불가 합성 번호 */
async function exec(w: { co: string }, j: string, order: number, at: string, status = 'paused'): Promise<string> {
  const cust = randomUUID();
  await insertMinimalRow(pool, 'customers', { id: cust, company_id: w.co, phone: `0100216${String(++seq).padStart(4, '0')}`, is_active: true, sms_opt_in: true });
  const id = randomUUID();
  await insertMinimalRow(pool, 'journey_executions', { id, journey_id: j, customer_id: cust, current_step_order: order, status, entered_at: new Date().toISOString() });
  await pool.query(`UPDATE journey_executions SET next_run_at = ${at} WHERE id = $1`, [id]);
  return id;
}
const kst = (s: string) => `'${s}+09'::timestamptz`;
const runAt = async (id: string): Promise<string> => new Date((await query(`SELECT next_run_at FROM journey_executions WHERE id = $1`, [id])).rows[0].next_run_at).toISOString();
const statusOf = async (table: 'journeys' | 'journey_executions', id: string) => String((await query(`SELECT status FROM ${table} WHERE id = $1`, [id])).rows[0].status);
const iso = (s: string) => new Date(`${s}+09:00`).toISOString();
/** 멈춘 실행을 진행 중으로(정한 시각 지키기 문장만 따로 돌릴 때 · 되살리기 앞 단계를 흉내) */
const activeAll = (j: string) => pool.query(`UPDATE journey_executions SET status = 'active' WHERE journey_id = $1`, [j]);
const PREV = { status: 'paused', pausedRaw: null, startKind: 'event', pauseReason: MANUAL_PAUSE_REASON };

describe('P1 지난 실행만 처음 정한 시:분으로 · 앞날 실행은 그대로 · now = 지금 동작', () => {
  it('scheduled — 어제 10:00 실행 = 켠 뒤 첫 10:00(KST) · 내일 실행 그대로 · 답 = 옮긴 수 1', async () => {
    const w = await world();
    const j = await journey(w, [MSG('relative_at_hour', 10), MSG()]);
    const past = await exec(w, j.id, 0, `date_trunc('day', NOW() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul' - INTERVAL '1 day' + INTERVAL '10 hours'`);
    const future = await exec(w, j.id, 1, `NOW() + INTERVAL '1 day'`);
    await activeAll(j.id);
    const before = { past: await runAt(past), future: await runAt(future) };
    const r = await activateJourney(w.co, j.id, w.admin, { resumeTiming: 'scheduled' });
    expect(r.ok).toBe(true);
    expect(r.resume).toMatchObject({ timing: 'scheduled', kept: 1 });
    const moved = new Date(await runAt(past)).getTime();
    const now = Date.now();
    expect((moved - new Date(before.past).getTime()) % 86_400_000).toBe(0);   // 같은 시:분(날짜만)
    expect(moved).toBeGreaterThan(now - 60_000);
    expect(moved - now).toBeLessThan(86_400_000);
    expect(await runAt(future)).toBe(before.future);
  });
  it('now · 값 없음 = 둘 다 그대로(11-02 결정 ⑧ · 답 timing = now · 옮긴 수 0)', async () => {
    for (const opts of [{ resumeTiming: 'now' as const }, {}]) {
      const w = await world();
      const j = await journey(w, [MSG('relative_at_hour', 10), MSG()]);
      const past = await exec(w, j.id, 0, `NOW() - INTERVAL '1 day'`, 'active');
      const future = await exec(w, j.id, 1, `NOW() + INTERVAL '1 day'`, 'active');
      const before = [await runAt(past), await runAt(future)];
      const r = await activateJourney(w.co, j.id, w.admin, opts);
      expect(r.ok).toBe(true);
      expect(r.resume).toMatchObject({ timing: 'now', kept: 0 });
      expect([await runAt(past), await runAt(future)]).toEqual(before);
    }
  });
});

describe('P2 · P3 정한 시각 지키기 문장(기준 시각 = 글자로 고정)', () => {
  it('P2 다음 칸 next_business_day · 옮긴 날 토 · 일 → 월요일 같은 시각 · relative = 토요일 그대로', async () => {
    const w = await world();
    const biz = await journey(w, [MSG('next_business_day')]);
    const rel = await journey(w, [MSG()]);
    const a = await exec(w, biz.id, 0, kst('2026-12-17 10:00'), 'active');
    const b = await exec(w, rel.id, 0, kst('2026-12-17 10:00'), 'active');
    await pool.query(RESUME_KEEP_CLOCK_SQL, [biz.id, '2026-12-19 09:00+09']);   // 옮긴 날 = 토 10:00
    await pool.query(RESUME_KEEP_CLOCK_SQL, [rel.id, '2026-12-19 09:00+09']);
    expect(await runAt(a)).toBe(iso('2026-12-21T10:00'));
    expect(await runAt(b)).toBe(iso('2026-12-19T10:00'));
    const c = await exec(w, biz.id, 0, kst('2026-12-17 10:00'), 'active');
    await pool.query(RESUME_KEEP_CLOCK_SQL, [biz.id, '2026-12-19 11:00+09']);   // 옮긴 날 = 일 10:00
    expect(await runAt(c)).toBe(iso('2026-12-21T10:00'));
  });
  it('P3 다음 칸 시간 기다리기 · 조건 · 사건 기다리기 뒤 메시지 = 옮김 · 사건 기다리기 · 끝 = 그대로', async () => {
    const w = await world();
    const j = await journey(w, [MSG(), TIME_WAIT, COND, EVENT_WAIT, MSG(), END]);
    const at = kst('2026-12-17 10:00');
    const toTimeWait = await exec(w, j.id, 1, at, 'active');
    const toCond = await exec(w, j.id, 2, at, 'active');
    const toEventWait = await exec(w, j.id, 3, at, 'active');
    const afterEventWait = await exec(w, j.id, 4, at, 'active');   // 실행기가 사건 기다리기를 지나 저장한 꼴(다음 = 메시지)
    const toEnd = await exec(w, j.id, 5, at, 'active');
    const r = await pool.query(RESUME_KEEP_CLOCK_SQL, [j.id, '2026-12-19 09:00+09']);
    expect(r.rows.length).toBe(3);
    for (const id of [toTimeWait, toCond, afterEventWait]) expect(await runAt(id)).toBe(iso('2026-12-19T10:00'));
    for (const id of [toEventWait, toEnd]) expect(await runAt(id)).toBe(iso('2026-12-17T10:00'));
  });
});

describe('P4 단발(날짜 기준 · 한 번 보내기)에 scheduled = 지금과 같음', () => {
  it('날짜 기준 = 지난 날 끝냄 · 오늘 지난 실행 그대로 · 답 now · 미리보기 staleEnd = 날짜 기준만', async () => {
    const w = await world();
    const anchor = await journey(w, [MSG()], { startKind: 'date_anchor' });
    const shot = await journey(w, [MSG()], { startKind: 'one_shot' });
    const stale = await exec(w, anchor.id, 0, `NOW() - INTERVAL '2 days'`, 'active');
    const today = await exec(w, anchor.id, 0, `NOW() - INTERVAL '1 second'`, 'active');
    const shotStale = await exec(w, shot.id, 0, `NOW() - INTERVAL '2 days'`, 'active');
    expect((await resumeStats(pool, [anchor.id], 'now')).staleEnd).toBe(1);
    expect((await resumeStats(pool, [shot.id], 'now')).staleEnd).toBe(0);
    const before = { today: await runAt(today), shot: await runAt(shotStale) };
    const clock = String((await query(`SELECT clock_timestamp()::text AS c`)).rows[0].c);
    const a = await applyResumeAdjustments(pool, anchor.id, { ...PREV, startKind: 'date_anchor' }, new Date().toISOString(), { timing: 'scheduled', activatedClock: clock });
    const s = await applyResumeAdjustments(pool, shot.id, { ...PREV, startKind: 'one_shot' }, new Date().toISOString(), { timing: 'scheduled', activatedClock: clock });
    expect(a.outcome).toMatchObject({ timing: 'now', kept: 0 });
    expect(s.outcome).toMatchObject({ timing: 'now', kept: 0 });
    expect(await statusOf('journey_executions', stale)).toBe('ended');
    expect(await runAt(today)).toBe(before.today);
    expect(await statusOf('journey_executions', shotStale)).toBe('active');
    expect(await runAt(shotStale)).toBe(before.shot);
  });
});

describe('P5 미리보기 셈 = 같은 시각의 정한 시각 지키기', () => {
  const CLOCK = '2026-12-19 08:00+09';
  it('지난 메시지 행 · 앞날 행 · 되살릴 자동 멈춤 행 · 되살리지 않는 멈춤 행 = overdue = 옮긴 수 · 첫 문자 시각 같음', async () => {
    const w = await world();
    const j = await journey(w, [MSG(), MSG()]);
    await exec(w, j.id, 0, kst('2026-12-17 10:00'), 'active');
    await exec(w, j.id, 0, kst('2026-12-20 10:00'), 'active');                // 앞날(기준 시각 뒤)
    const revive = await exec(w, j.id, 0, kst('2026-12-18 11:00'), 'paused'); // 잔액 부족 자동 멈춤 = 되살린다
    await insertMinimalRow(pool, 'journey_step_pause_logs', { id: randomUUID(), journey_id: j.id, step_id: j.steps[0], execution_id: revive, execution_status_at_pause: 'active', pause_reason: 'balance_insufficient' });
    await exec(w, j.id, 0, kst('2026-12-17 09:00'), 'paused');                // 기록 없는 멈춤 = 되살리지 않는다
    const stats = await resumeStats(pool, [j.id], CLOCK);
    const adj = await applyResumeAdjustments(pool, j.id, PREV, CLOCK, { timing: 'scheduled', activatedClock: CLOCK });
    expect(stats.overdue).toBe(2);
    expect(adj.outcome?.kept).toBe(2);
    expect(stats.firstSendAt).toBe(iso('2026-12-19T10:00'));
    expect(resumeAnswer(adj.outcome!, 0).firstSendAt).toBe(stats.firstSendAt);
  });
  it('다음 칸 기다리기만 = null · 기다리기 행이 더 이름 = null · 더 늦음 = 메시지 값(미리보기 · 켜기 답 같음)', async () => {
    const cases: Array<[string, string | null, string | null]> = [
      // [기다리기 행 원래 시각, 메시지 행 원래 시각, 기대 첫 문자 시각]
      ['2026-12-17 09:00', null, null],
      ['2026-12-17 09:00', '2026-12-17 10:00', null],
      ['2026-12-17 11:00', '2026-12-17 10:00', iso('2026-12-19T10:00')],
    ];
    for (const [waitAt, msgAt, want] of cases) {
      const w = await world();
      const j = await journey(w, [MSG(), TIME_WAIT, MSG()]);
      await exec(w, j.id, 1, kst(waitAt), 'active');                   // 다음 = 시간 기다리기
      if (msgAt) await exec(w, j.id, 0, kst(msgAt), 'active');         // 다음 = 메시지
      const stats = await resumeStats(pool, [j.id], CLOCK);
      const adj = await applyResumeAdjustments(pool, j.id, PREV, CLOCK, { timing: 'scheduled', activatedClock: CLOCK });
      expect(stats.firstSendAt, `${waitAt} / ${msgAt}`).toBe(want);
      expect(resumeAnswer(adj.outcome!, 0).firstSendAt).toBe(want);
      expect(stats.overdue).toBe(adj.outcome!.kept);
    }
  });
  it('본판 메시지 10시 + 옛 판 기다리기 9시 = 미리보기 · 합친 켜기 답 둘 다 null · 옛 판 기다리기 11시 = 둘 다 본판 메시지 값', async () => {
    for (const [waitAt, want] of [['2026-12-17 09:00', null], ['2026-12-17 11:00', iso('2026-12-19T10:00')]] as const) {
      const w = await world();
      const lineage = randomUUID();
      const main = await journey(w, [MSG(), MSG()], { lineage });
      const older = await journey(w, [MSG(), TIME_WAIT, MSG()], { lineage, closed: true });
      await exec(w, main.id, 0, kst('2026-12-17 10:00'), 'active');
      await exec(w, older.id, 1, kst(waitAt), 'active');
      const stats = await resumeStats(pool, [main.id, older.id], CLOCK);
      const a = await applyResumeAdjustments(pool, main.id, PREV, CLOCK, { timing: 'scheduled', activatedClock: CLOCK });
      const b = await applyResumeAdjustments(pool, older.id, PREV, CLOCK, { timing: 'scheduled', activatedClock: CLOCK });
      const merged = mergeResumeOutcomes([a.outcome, b.outcome]);
      expect(stats.firstSendAt).toBe(want);
      expect(resumeAnswer(merged, 0)).toEqual({ timing: 'scheduled', kept: 2, firstSendAt: want, olderFailed: 0 });
      expect(stats.overdue).toBe(merged.kept);
    }
  });
});

describe('P6 · P7 관문 · 모두 켜기(운영 함수 그대로)', () => {
  it('P6 옛 판 하나가 켜지 못함 = 항목 resume.kept 는 켠 판만 · olderFailed 1', async () => {
    const w = await world();
    const lineage = randomUUID();
    const main = await journey(w, [MSG('relative_at_hour', 10), MSG()], { lineage });
    const older = await journey(w, [MSG(), MSG()], { lineage, closed: true, pretest: false });   // 검증 표식 없음 = 켜지 못함
    await exec(w, main.id, 0, `NOW() - INTERVAL '1 day'`, 'active');
    await exec(w, older.id, 0, `NOW() - INTERVAL '1 day'`, 'active');
    const out = await activateJourneysInOrder(w.co, w.admin, [main.id], { resumeTiming: 'scheduled' });
    expect(out.ok).toBe(true);
    const item = out.ok ? out.items[0] : null;
    expect(item?.result.ok).toBe(true);
    expect(item?.resume?.outcome).toMatchObject({ timing: 'scheduled', kept: 1 });
    expect(item?.resume?.olderFailed).toBe(1);
    expect(await statusOf('journeys', older.id)).toBe('paused');
  });
  it('P7 ask · 지난 실행 있음 = 켜지 않음(여정 · 실행 · 커서 그대로) · 셈 = 그 시각 scheduled 가 옮길 수', async () => {
    const w = await world();
    const j = await journey(w, [MSG('relative_at_hour', 10), MSG()]);
    const past = await exec(w, j.id, 0, `NOW() - INTERVAL '1 day'`, 'active');
    await exec(w, j.id, 1, `NOW() - INTERVAL '2 hours'`, 'active');
    await pool.query(`UPDATE journeys SET last_event_cursor = NOW() - INTERVAL '5 days' WHERE id = $1`, [j.id]);
    const snap = async () => (await query(`SELECT status, paused_at::text AS p, pause_reason, approved_at::text AS a, last_event_cursor::text AS c FROM journeys WHERE id = $1`, [j.id])).rows[0];
    const before = { row: await snap(), at: await runAt(past) };
    const r = await activateJourneyGuarded(w.co, j.id, w.admin, { resumeTiming: 'ask' });
    expect(r).toMatchObject({ ok: false, code: 'RESUME_TIMING_REQUIRED', resumeChoice: { choice: true, overdue: 2 } });
    expect(await snap()).toEqual(before.row);
    expect(await runAt(past)).toBe(before.at);
    expect(await statusOf('journey_executions', past)).toBe('active');
  });
  it('P7 ask · 본판 0 · 옛 판만 지남 = 같은 답 · 지난 실행 0 = 켜짐(now)', async () => {
    const w = await world();
    const lineage = randomUUID();
    const main = await journey(w, [MSG(), MSG()], { lineage });
    const older = await journey(w, [MSG(), MSG()], { lineage, closed: true });
    await exec(w, main.id, 0, `NOW() + INTERVAL '1 day'`, 'active');
    await exec(w, older.id, 0, `NOW() - INTERVAL '1 day'`, 'active');
    expect(await activateJourneyGuarded(w.co, main.id, w.admin, { resumeTiming: 'ask' })).toMatchObject({ ok: false, code: 'RESUME_TIMING_REQUIRED', resumeChoice: { overdue: 1 } });
    expect(await statusOf('journeys', main.id)).toBe('paused');
    const clean = await journey(w, [MSG(), MSG()]);
    await exec(w, clean.id, 0, `NOW() + INTERVAL '1 day'`, 'active');
    const ok = await activateJourneyGuarded(w.co, clean.id, w.admin, { resumeTiming: 'ask' });
    expect(ok).toMatchObject({ ok: true, resume: { timing: 'now', kept: 0 } });
    expect(await statusOf('journeys', clean.id)).toBe('active');
  });
  it('P7 모두 켜기 ask = 고를 것 있는 항목만 같은 코드 · 뒤 항목은 켜짐', async () => {
    const w = await world();
    const held = await journey(w, [MSG(), MSG()]);
    const clean = await journey(w, [MSG(), MSG()]);
    await exec(w, held.id, 0, `NOW() - INTERVAL '1 day'`, 'active');
    await exec(w, clean.id, 0, `NOW() + INTERVAL '1 day'`, 'active');
    const out = await activateJourneysInOrder(w.co, w.admin, [held.id, clean.id], { resumeTiming: 'ask' });
    expect(out.ok).toBe(true);
    const items = out.ok ? out.items : [];
    const byId = Object.fromEntries(items.map((it) => [it.journeyId, it]));
    expect(byId[held.id].result).toMatchObject({ ok: false, code: 'RESUME_TIMING_REQUIRED' });
    expect(byId[clean.id].result.ok).toBe(true);
    expect(await statusOf('journeys', held.id)).toBe('paused');
    expect(await statusOf('journeys', clean.id)).toBe('active');
  });
});

describe('P8 사건 기다리기 = 셈만 · 두 선택 모두 손대지 않음', () => {
  it('대기 기록 있음 · 없음 모두 eventWait · scheduled 도 next_run_at · 상태 그대로', async () => {
    const w = await world();
    const j = await journey(w, [MSG(), EVENT_WAIT, MSG()]);
    const withLog = await exec(w, j.id, 1, kst('2026-12-17 10:00'), 'active');
    const noLog = await exec(w, j.id, 1, kst('2026-12-17 10:15'), 'active');
    await pool.query(`INSERT INTO journey_step_logs (execution_id, step_id, sent_at, status) VALUES ($1, $2, $3::timestamptz, 'waiting_event')`, [withLog, j.steps[1], '2026-12-17 10:00+09']);
    const CLOCK = '2026-12-19 08:00+09';
    const stats = await resumeStats(pool, [j.id], CLOCK);
    expect(stats).toMatchObject({ overdue: 0, eventWait: 2 });
    await applyResumeAdjustments(pool, j.id, PREV, CLOCK, { timing: 'scheduled', activatedClock: CLOCK });
    expect(await runAt(withLog)).toBe(iso('2026-12-17T10:00'));
    expect(await runAt(noLog)).toBe(iso('2026-12-17T10:15'));
    for (const id of [withLog, noLog]) expect(await statusOf('journey_executions', id)).toBe('active');
  });
});

describe('P9 미루는 문장이 덮은 계획(구현 1R #4) = 처음 계획의 시:분', () => {
  const logOf = async (id: string): Promise<any[]> => (await query(`SELECT error_log FROM journey_executions WHERE id = $1`, [id])).rows[0].error_log || [];
  it('어제 10:00 계획 → 미룸 두 번(11:05 · 11:10) · 보관 = 처음 계획 하나 · 그날 오류 판정 0 · 미리보기 = scheduled = 켠 뒤 첫 10:00 · 보관 지움', async () => {
    const w = await world();
    const j = await journey(w, [MSG('relative_at_hour', 10), MSG()]);
    const x = await exec(w, j.id, 0, `date_trunc('day', NOW() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul' - INTERVAL '1 day' + INTERVAL '10 hours'`, 'active');
    const plan = await runAt(x);
    for (const add of ['65 minutes', '5 minutes']) {
      await pool.query(`UPDATE journey_executions e SET next_run_at = e.next_run_at + INTERVAL '${add}', error_log = ${keepPlannedRunSql('e')} WHERE e.id = $1`, [x]);
    }
    expect(new Date(await runAt(x)).getTime() - new Date(plan).getTime()).toBe(70 * 60_000);
    const kept = (await logOf(x)).filter((v) => v.reason === PLANNED_RUN_REASON);
    expect(kept.length).toBe(1);
    expect(new Date(kept[0].run_at).toISOString()).toBe(plan);
    const day = new Date(new Date(plan).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
    expect((await query(`SELECT ${ERRORED_ON_DAY_SQL} AS x FROM journey_executions e WHERE e.id = $1`, [x, day])).rows[0].x).toBe(false);
    const preview = await resumeStats(pool, [j.id], 'now');
    const r = await activateJourney(w.co, j.id, w.admin, { resumeTiming: 'scheduled' });
    expect(r.ok).toBe(true);
    expect(r.resume).toMatchObject({ timing: 'scheduled', kept: 1 });
    const moved = new Date(await runAt(x)).getTime();
    expect((moved - new Date(plan).getTime()) % 86_400_000).toBe(0);   // 처음 계획의 시:분(미룬 11:10 이 아니다)
    expect(moved).toBeGreaterThan(Date.now() - 60_000);
    expect(moved - Date.now()).toBeLessThan(86_400_000);
    expect(preview.firstSendAt).toBe(new Date(moved).toISOString());
    expect((await logOf(x)).some((v) => v.reason === PLANNED_RUN_REASON)).toBe(false);
  });
  it('계획을 정하는 문장의 식 = 고른 이유만 빼고 순서 유지(이유 없는 항목은 남김)', async () => {
    const w = await world();
    const j = await journey(w, [MSG()]);
    const x = await exec(w, j.id, 0, `NOW()`, 'active');
    const log = [{ reason: 'load_attempt', step_id: 's' }, { reason: PLANNED_RUN_REASON, run_at: new Date().toISOString() }, { at: new Date().toISOString(), reason: 'queue_insert_failed' }, { stage: 'process_execution' }];
    await pool.query(`UPDATE journey_executions SET error_log = $2::jsonb WHERE id = $1`, [x, JSON.stringify(log)]);
    await pool.query(`UPDATE journey_executions e SET error_log = ${dropErrorLogReasonsSql('e', ['load_attempt', PLANNED_RUN_REASON])} WHERE e.id = $1`, [x]);
    expect(await logOf(x)).toEqual([log[2], log[3]]);
  });
});