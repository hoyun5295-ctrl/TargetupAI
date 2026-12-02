// replaces: none
/**
 * C170 A 날짜축 여정 일정 — 실 PostgreSQL 판(★ 2026-12-01 설계서 docs/2026-12-01-c170-groupware-four-tickets-design.md §3-A1 ~ A3)
 *
 * 운영 덤프에는 C170-DDL-2 칸(journeys.anchor_cycle_seq · journey_anchor_dispatch.anchor_cycle)이 없다.
 *   앞 묶음 = 칸 없는 DB(배포 직후 · DDL 전) · 뒤 묶음 = ALTER 로 칸을 더한 DB(DDL 뒤).
 *   순서가 뜻을 가진다(앞 묶음에서 넣은 표식이 뒤 묶음의 「DDL 전 표식」이 된다).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomUUID } from 'crypto';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { dispatchAnchorStep, runAnchorJourneyNow, resetAnchorNoTargetMemory } from '../journey-anchor-scheduler';
import {
  loadScheduleViews, scheduleOptionEditInLock, stepScheduleEditInLock, resetAnchorCycleColumnCache, loadCycleMarkers, JourneyScheduleError,
} from '../journey-schedule';

const kst = (y: number, m: number, d: number, h: number, min = 0) => new Date(Date.UTC(y, m - 1, d, h - 9, min));
const run = (t: string, p?: any[]) => pool.query(t, p);

const CO = randomUUID();
const OWNER = randomUUID();
const CUSTS = Array.from({ length: 3 }, () => randomUUID());

beforeAll(async () => {
  resetAnchorNoTargetMemory();
  await insertMinimalRow(pool, 'companies', { id: CO });
  await insertMinimalRow(pool, 'users', { id: OWNER, company_id: CO, user_type: 'admin', is_active: true, phone: '010-0000-1201', login_id: 't-1201-schedule' });
  for (const [i, id] of CUSTS.entries()) {
    await insertMinimalRow(pool, 'customers', { id, company_id: CO, phone: `0100000${String(7300 + i)}`, is_active: true, sms_opt_in: true });
  }
});

type StepDef = { offset: number | null; hour?: number | null; channel?: string };
async function journey(o: {
  anchor: string; recurrence?: string; recurrenceDay?: number | null; hour?: number | null; cap?: number | null;
  steps: StepDef[]; company?: string; owner?: string;
}): Promise<{ id: string; steps: string[] }> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'journeys', {
    id, company_id: o.company ?? CO, created_by: o.owner ?? OWNER, status: 'active', trigger_event: 'custom', trigger_filters: {},
    callback_number: '0212345678', name: 'C170 일정', start_kind: 'date_anchor', anchor_date: o.anchor,
    anchor_recurrence: o.recurrence ?? 'none', anchor_recurrence_day: o.recurrenceDay ?? null, anchor_hour_kst: o.hour ?? null,
    threshold_recipients_per_step: o.cap ?? null,
  });
  const steps: string[] = [];
  for (const [i, s] of o.steps.entries()) {
    const sid = randomUUID();
    await insertMinimalRow(pool, 'journey_steps', {
      id: sid, journey_id: id, step_order: i + 1, step_type: 'message', channel: s.channel ?? 'sms', message_template: '안내',
      delay_mode: 'relative', delay_hours: 0, anchor_offset_days: s.offset, target_hour_kst: s.hour ?? null,
    });
    steps.push(sid);
  }
  return { id, steps };
}
const anchorOf = async (j: string) => (await run(`SELECT anchor_date::text AS d FROM journeys WHERE id = $1::uuid`, [j])).rows[0].d;
const seqOf = async (j: string) => Number((await run(`SELECT anchor_cycle_seq FROM journeys WHERE id = $1::uuid`, [j])).rows[0].anchor_cycle_seq);
const cyclesOf = async (j: string) =>
  (await run(`SELECT DISTINCT anchor_cycle FROM journey_anchor_dispatch WHERE journey_id = $1::uuid ORDER BY 1`, [j])).rows.map((r: any) => r.anchor_cycle);
const markers = async (j: string, s: string) => Number((await run(`SELECT count(*)::int AS n FROM journey_anchor_dispatch WHERE journey_id = $1::uuid AND step_id = $2::uuid`, [j, s])).rows[0].n);
const finishAll = (j: string) => run(`UPDATE journey_executions SET status = 'completed' WHERE journey_id = $1::uuid AND status = 'active'`, [j]);
const nextRuns = async (j: string, order: number) =>
  (await run(`SELECT DISTINCT next_run_at FROM journey_executions WHERE journey_id = $1::uuid AND current_step_order = $2`, [j, order])).rows.map((r: any) => new Date(r.next_run_at).toISOString());
async function editError(p: Promise<unknown>): Promise<JourneyScheduleError | null> {
  try { await p; return null; } catch (e) { if (e instanceof JourneyScheduleError) return e; throw e; }
}

// 뒤 묶음이 쓰는 「DDL 전 표식」 여정(앞 묶음에서 넣는다)
let PRE: { id: string; steps: string[] };

describe('C170 A · 칸 없는 DB(DDL-2 전) = 옛 문장으로 적재 · 넘김(오류 0)', () => {
  beforeAll(() => resetAnchorCycleColumnCache());

  it('적재 · 회차 끝 넘김 · 이번 회차 표식(칸 없음 = 전부)', async () => {
    const J = await journey({ anchor: '2026-11-05', recurrence: 'monthly_day', recurrenceDay: 5, steps: [{ offset: 0 }] });
    expect(await runAnchorJourneyNow(J.id, kst(2026, 11, 5, 9))).toEqual({ dispatched: 1, enqueued: 3 });
    expect(await markers(J.id, J.steps[0])).toBe(3);
    await finishAll(J.id);
    expect(await runAnchorJourneyNow(J.id, kst(2026, 11, 6, 9))).toEqual({ dispatched: 0, enqueued: 0 });
    expect(await anchorOf(J.id)).toBe('2026-12-05');
    expect(await loadCycleMarkers(run, J.id, J.steps, false)).toEqual({ [J.steps[0]]: [{ date: '2026-11-05', cycle: null }] });
  });

  it('고치기 — 잡힌 실행 = 409 · 다 나간 뒤 다시 나감 = 확인 409 · 확인하면 통과 · 다른 옵션만 = 그대로', async () => {
    const J = await journey({ anchor: '2026-12-10', steps: [{ offset: 5 }, { offset: 0 }] });
    expect(await runAnchorJourneyNow(J.id, kst(2026, 12, 5, 9))).toEqual({ dispatched: 1, enqueued: 3 });
    const now = kst(2026, 12, 5, 11);
    expect((await editError(stepScheduleEditInLock(run, J.id, J.steps[0], { anchorOffsetDays: 3 }, now)))?.code).toBe('ANCHOR_QUEUE_PENDING');
    await finishAll(J.id);
    const e = await editError(stepScheduleEditInLock(run, J.id, J.steps[0], { anchorOffsetDays: 3 }, now));
    expect(e?.status).toBe(409);
    expect(e?.code).toBe('ANCHOR_RESEND_CONFIRM');
    expect(e?.items?.map((x) => x.stepId)).toEqual([J.steps[0]]);
    // 확인 = 409 가 준 열쇠 그대로(참 거짓 확인은 없음 · 구현 1R #2)
    expect((await editError(stepScheduleEditInLock(run, J.id, J.steps[0], { anchorOffsetDays: 3, confirmResend: true }, now)))?.code).toBe('ANCHOR_RESEND_CONFIRM');
    expect(await editError(stepScheduleEditInLock(run, J.id, J.steps[0], { anchorOffsetDays: 3, confirmResend: e!.items!.map((x) => x.key) }, now))).toBeNull();
    expect(await scheduleOptionEditInLock(run, J.id, { anchorHourKst: 10 }, now)).toEqual([['anchor_hour_kst', 10]]);
    // 다 지난 날로 = 400 · 저장 0
    expect((await editError(scheduleOptionEditInLock(run, J.id, { anchorDate: '2026-12-01' }, now)))?.code).toBe('ANCHOR_ALL_PAST');
  });

  it('(뒤 묶음 재료) DDL 전 표식 = 기준일 칸 없이 넣는다', async () => {
    PRE = await journey({ anchor: '2026-11-20', recurrence: 'monthly_day', recurrenceDay: 20, steps: [{ offset: 0 }] });
    expect((await runAnchorJourneyNow(PRE.id, kst(2026, 11, 20, 9))).enqueued).toBe(3);
    await finishAll(PRE.id);
  });
});

describe('C170 A · 칸 있는 DB(DDL-2 뒤)', () => {
  beforeAll(async () => {
    await run(`ALTER TABLE journeys ADD COLUMN IF NOT EXISTS anchor_cycle_seq integer NOT NULL DEFAULT 0`);
    await run(`ALTER TABLE journey_anchor_dispatch ADD COLUMN IF NOT EXISTS anchor_cycle integer`);
    resetAnchorCycleColumnCache();
  });

  it('10R — DDL 전 표식(번호 NULL = 0 회차)은 DDL 뒤 넘김(번호 1)이 지나면 이번 회차가 아니다 = 고치기 확인 0', async () => {
    expect(await runAnchorJourneyNow(PRE.id, kst(2026, 11, 21, 9))).toEqual({ dispatched: 0, enqueued: 0 });
    expect(await anchorOf(PRE.id)).toBe('2026-12-20');
    expect(await seqOf(PRE.id)).toBe(1);
    expect(await loadCycleMarkers(run, PRE.id, PRE.steps, true)).toEqual({ [PRE.steps[0]]: [{ date: '2026-11-20', cycle: null }] });
    expect(await editError(stepScheduleEditInLock(run, PRE.id, PRE.steps[0], { anchorOffsetDays: 1 }, kst(2026, 11, 21, 10)))).toBeNull();
  });

  it('9R — 표식에 회차 기준일 · 넘김 전 30분 틈에 고쳐도 옛 회차 표식은 이번 회차 아님 · 같은 회차는 확인 409', async () => {
    const J = await journey({ anchor: '2026-11-25', recurrence: 'monthly_day', recurrenceDay: 25, steps: [{ offset: 0 }] });
    expect((await runAnchorJourneyNow(J.id, kst(2026, 11, 25, 9))).enqueued).toBe(3);
    expect(await cyclesOf(J.id)).toEqual([0]);
    await finishAll(J.id);
    // 같은 회차 · 날을 뒤로 = 다시 나감 확인
    expect((await editError(scheduleOptionEditInLock(run, J.id, { anchorDate: '2026-11-28' }, kst(2026, 11, 25, 11))))?.code).toBe('ANCHOR_RESEND_CONFIRM');
    // 실행기 넘김 전(DB 기준일 = 11/25) · 판정 기준일 = 12/25 → 11/25 표식은 옛 회차
    // 넘김 전(멈춘 여정과 같은 처지) 기준일을 11/28 로 = 실행기는 11/28 을 번호 0 회차로 = 11/25 에 나간 칸이 다시 나감 확인(구현 2R #1)
    const back = await editError(scheduleOptionEditInLock(run, J.id, { anchorDate: '2026-11-28' }, kst(2026, 11, 26, 9)));
    expect(back?.code).toBe('ANCHOR_RESEND_CONFIRM');
    expect(back?.items?.map((x) => x.key)).toEqual([`${J.steps[0]}@2026-11-28`]);
    expect(await editError(stepScheduleEditInLock(run, J.id, J.steps[0], { anchorOffsetDays: 1 }, kst(2026, 11, 26, 9)))).toBeNull();
    await runAnchorJourneyNow(J.id, kst(2026, 11, 26, 9));
    expect(await anchorOf(J.id)).toBe('2026-12-25');
    expect(await seqOf(J.id)).toBe(1);
    expect(await editError(stepScheduleEditInLock(run, J.id, J.steps[0], { anchorOffsetDays: 1 }, kst(2026, 11, 26, 10)))).toBeNull();
  });

  it('8R — 월말 겹친 회차: 2/1 = 1/31 D-0(밤 9시 → 아침 8시) · 2/28 D-27 둘 다 · 2/2 = 2/28 로 넘김', async () => {
    const J = await journey({ anchor: '2027-01-31', recurrence: 'monthly_last', steps: [{ offset: 0, hour: 21 }, { offset: 27, hour: 10 }] });
    expect(await runAnchorJourneyNow(J.id, kst(2027, 2, 1, 10))).toEqual({ dispatched: 2, enqueued: 6 });
    // 1/31 회차 D-0 = 번호 0 · 2/28 회차 D-27 = 번호 1(저장 번호 0 + 한 회차 앞)
    const days = (await run(`SELECT step_id::text AS s, anchor_cycle AS c, send_date::text AS sd FROM journey_anchor_dispatch WHERE journey_id = $1::uuid GROUP BY 1, 2, 3`, [J.id])).rows;
    expect(days.map((r: any) => [r.s, r.c, r.sd]).sort()).toEqual([[J.steps[0], 0, '2027-02-01'], [J.steps[1], 1, '2027-02-01']].sort());
    expect(await anchorOf(J.id)).toBe('2027-01-31');
    await finishAll(J.id);
    // 같은 날 2/28 회차 D-27(2/1 나감 · 번호 1)을 D-26 으로 = 2/2 에 그 회차로 다시 나감 → 확인(구현 2R #1)
    const ov = await editError(stepScheduleEditInLock(run, J.id, J.steps[1], { anchorOffsetDays: 26 }, kst(2027, 2, 1, 12)));
    expect(ov?.code).toBe('ANCHOR_RESEND_CONFIRM');
    expect(ov?.items?.map((x) => x.key)).toEqual([`${J.steps[1]}@2027-02-02`]);
    expect(await runAnchorJourneyNow(J.id, kst(2027, 2, 2, 9))).toEqual({ dispatched: 0, enqueued: 0 });
    expect(await anchorOf(J.id)).toBe('2027-02-28');
    expect(await seqOf(J.id)).toBe(1);
    const mk = await loadCycleMarkers(run, J.id, J.steps, true);
    expect([mk[J.steps[0]], mk[J.steps[1]]]).toEqual([[{ date: '2027-02-01', cycle: 0 }], [{ date: '2027-02-01', cycle: 1 }]]);
  });

  it('구현 3R — 2/28 회차 D-29 가 1/30 에 먼저 나감(번호 1) → 같은 날 D-1 로 = 첫 발송 시각은 같아도 그 회차 2/27 다시 나감 확인', async () => {
    const J = await journey({ anchor: '2027-01-31', recurrence: 'monthly_last', steps: [{ offset: 0, hour: 18 }, { offset: 29, hour: 10 }] });
    expect(await runAnchorJourneyNow(J.id, kst(2027, 1, 30, 9))).toEqual({ dispatched: 1, enqueued: 3 });
    expect(await cyclesOf(J.id)).toEqual([1]);
    await finishAll(J.id);
    const e = await editError(stepScheduleEditInLock(run, J.id, J.steps[1], { anchorOffsetDays: 1 }, kst(2027, 1, 30, 12)));
    expect(e?.code).toBe('ANCHOR_RESEND_CONFIRM');
    expect(e?.items?.map((x) => x.key)).toEqual([`${J.steps[1]}@2027-02-27`]);
    expect(await editError(stepScheduleEditInLock(run, J.id, J.steps[1], { anchorOffsetDays: 1, confirmResend: [`${J.steps[1]}@2027-02-27`] }, kst(2027, 1, 30, 12)))).toBeNull();
  });

  it('구현 4R — 같은 칸이 두 회차로 나간 뒤(1/2 번호 0 · 1/30 번호 1) 기준일 2/28 · 반복 끔 = 새 발송일 1/30 은 이미 나간 날 = 확인 0 · 저장', async () => {
    const J = await journey({ anchor: '2027-01-31', recurrence: 'monthly_last', steps: [{ offset: 0, hour: 18 }, { offset: 29, hour: 10 }] });
    expect(await runAnchorJourneyNow(J.id, kst(2027, 1, 2, 9))).toEqual({ dispatched: 1, enqueued: 3 });
    await finishAll(J.id);
    expect(await runAnchorJourneyNow(J.id, kst(2027, 1, 30, 9))).toEqual({ dispatched: 1, enqueued: 3 });
    await finishAll(J.id);
    expect(await cyclesOf(J.id)).toEqual([0, 1]);
    expect(await editError(scheduleOptionEditInLock(run, J.id, { anchorDate: '2027-02-28', anchorRecurrence: 'none' }, kst(2027, 1, 30, 12)))).toBeNull();
  });

  it('6R #1 — 지난 회차에 켜짐 = 넘김 뒤 오늘 칸까지 한 번에(넘김 = 번호 1 · 표식 = 번호 1)', async () => {
    const J = await journey({ anchor: '2026-11-03', recurrence: 'monthly_day', recurrenceDay: 3, steps: [{ offset: 0 }] });
    expect(await runAnchorJourneyNow(J.id, kst(2026, 12, 3, 9))).toEqual({ dispatched: 1, enqueued: 3 });
    expect(await anchorOf(J.id)).toBe('2026-12-03');
    expect(await seqOf(J.id)).toBe(1);
    expect(await cyclesOf(J.id)).toEqual([1]);
  });

  it('구현 1R #1 — 사람이 기준일을 두 번 고쳐도 이번 회차 표식은 남는다(나간 칸이 다시 나가면 확인 409 · 열쇠는 그 칸 · 그 날만)', async () => {
    const J = await journey({ anchor: '2026-12-10', steps: [{ offset: 9 }, { offset: 0 }] });
    expect(await runAnchorJourneyNow(J.id, kst(2026, 12, 1, 9))).toEqual({ dispatched: 1, enqueued: 3 });
    await finishAll(J.id);
    const now = kst(2026, 12, 4, 11);
    // 첫 고침 12/10 → 12/9 = D-9 가 지난 날(11/30) = 다시 나감 없음
    expect(await editError(scheduleOptionEditInLock(run, J.id, { anchorDate: '2026-12-09' }, now))).toBeNull();
    await run(`UPDATE journeys SET anchor_date = '2026-12-09' WHERE id = $1::uuid`, [J.id]);
    // 둘째 고침 12/9 → 12/15 = D-9 가 12/6 로 다시 나감 → 확인(옛 「표식 기준일 = 지금 기준일」은 여기서 표식을 잃었다)
    const e = await editError(scheduleOptionEditInLock(run, J.id, { anchorDate: '2026-12-15' }, now));
    expect(e?.code).toBe('ANCHOR_RESEND_CONFIRM');
    expect(e?.items?.map((x) => x.key)).toEqual([`${J.steps[0]}@2026-12-06`]);
    // 다른 칸 · 다른 날 열쇠 = 확인 아님
    expect((await editError(scheduleOptionEditInLock(run, J.id, { anchorDate: '2026-12-15', confirmResend: [`${J.steps[1]}@2026-12-06`, `${J.steps[0]}@2026-12-07`] }, now)))?.code).toBe('ANCHOR_RESEND_CONFIRM');
    expect(await editError(scheduleOptionEditInLock(run, J.id, { anchorDate: '2026-12-15', confirmResend: [`${J.steps[0]}@2026-12-06`] }, now))).toBeNull();
  });

  it('㉯ ㉰ — 적재 판정 = 잠금 안 새 값: 칸 D-N 바뀜 = stale(넣기 0) · 상한 낮아짐 = 멈춤(넣기 0)', async () => {
    const J = await journey({ anchor: '2026-12-10', steps: [{ offset: 0 }] });
    const row = { id: J.id, company_id: CO, anchor_day: '2026-12-10', anchor_recurrence: 'none', anchor_recurrence_day: null, anchor_hour_kst: null, trigger_filters: {}, threshold_recipients_per_step: null };
    const step = { id: J.steps[0], step_order: 1, anchor_offset_days: 0, target_hour_kst: null };
    const at = kst(2026, 12, 10, 10);
    const now = kst(2026, 12, 10, 9);
    await run(`UPDATE journey_steps SET anchor_offset_days = 2 WHERE id = $1::uuid`, [J.steps[0]]);
    expect(await dispatchAnchorStep(row as any, step as any, at, '2026-12-10', now)).toEqual({ kind: 'stale', enqueued: 0 });
    expect(await markers(J.id, J.steps[0])).toBe(0);
    await run(`UPDATE journey_steps SET anchor_offset_days = 0 WHERE id = $1::uuid`, [J.steps[0]]);
    await run(`UPDATE journeys SET threshold_recipients_per_step = 1 WHERE id = $1::uuid`, [J.id]);
    expect(await dispatchAnchorStep(row as any, step as any, at, '2026-12-10', now)).toEqual({ kind: 'capped', enqueued: 0 });
    expect(await markers(J.id, J.steps[0])).toBe(0);
    expect((await run(`SELECT status FROM journeys WHERE id = $1::uuid`, [J.id])).rows[0].status).toBe('paused');
  });

  it('㉱ — 대상 0 기억 = 같은 조건이면 건너뜀 · 조건 바뀌면 같은 날 다시 판정', async () => {
    const CO2 = randomUUID();
    const OWNER2 = randomUUID();
    await insertMinimalRow(pool, 'companies', { id: CO2 });
    await insertMinimalRow(pool, 'users', { id: OWNER2, company_id: CO2, user_type: 'admin', is_active: true, phone: '010-0000-1202', login_id: 't-1201-schedule-2' });
    const J = await journey({ anchor: '2026-12-12', steps: [{ offset: 0 }], company: CO2, owner: OWNER2 });
    expect(await runAnchorJourneyNow(J.id, kst(2026, 12, 12, 9))).toEqual({ dispatched: 1, enqueued: 0 });
    for (const [i, id] of [randomUUID(), randomUUID()].entries()) {
      await insertMinimalRow(pool, 'customers', { id, company_id: CO2, phone: `0100000${String(7400 + i)}`, is_active: true, sms_opt_in: true });
    }
    expect(await runAnchorJourneyNow(J.id, kst(2026, 12, 12, 9, 30))).toEqual({ dispatched: 0, enqueued: 0 });
    await run(`UPDATE journeys SET threshold_recipients_per_step = 100 WHERE id = $1::uuid`, [J.id]);
    expect(await runAnchorJourneyNow(J.id, kst(2026, 12, 12, 10))).toEqual({ dispatched: 1, enqueued: 2 });
  });

  it('㉲ ㉴ — 밤 11시 45분 바로 판정: 문자 칸 = 다음 날 아침 8시 · 정보성 알림톡 칸 = 그 자리', async () => {
    const J = await journey({ anchor: '2026-12-15', steps: [{ offset: 0, hour: 10 }, { offset: 0, hour: 10, channel: 'kakao' }] });
    const now = kst(2026, 12, 15, 23, 45);
    expect(await runAnchorJourneyNow(J.id, now)).toEqual({ dispatched: 2, enqueued: 6 });
    expect(await nextRuns(J.id, 0)).toEqual([kst(2026, 12, 16, 8).toISOString()]);
    expect(await nextRuns(J.id, 1)).toEqual([now.toISOString()]);
  });

  it('화면 일정(loadScheduleViews) — 오늘 칸 = 확인 중 → 넣은 뒤 = 발송 대기 시각', async () => {
    const J = await journey({ anchor: '2026-12-18', steps: [{ offset: 0, hour: 10 }] });
    const rowOf = async () => (await run(
      `SELECT id::text AS id, start_kind, status, anchor_date::text AS anchor_day, anchor_recurrence, anchor_recurrence_day, anchor_hour_kst, one_shot_scheduled_at
         FROM journeys WHERE id = $1::uuid`, [J.id])).rows[0];
    const stepsOf = async () => (await run(`SELECT * FROM journey_steps WHERE journey_id = $1::uuid ORDER BY step_order`, [J.id])).rows;
    const now = kst(2026, 12, 18, 9);
    const before = (await loadScheduleViews(run, [{ row: await rowOf(), steps: await stepsOf() }], now)).get(J.id);
    expect(before?.steps?.[0].state).toBe('checking');
    await runAnchorJourneyNow(J.id, now);
    const after = (await loadScheduleViews(run, [{ row: await rowOf(), steps: await stepsOf() }], now)).get(J.id);
    expect(after?.steps?.[0].state).toBe('queued');
    expect(after?.nextAt).toBe(kst(2026, 12, 18, 10).toISOString());
  });
});
