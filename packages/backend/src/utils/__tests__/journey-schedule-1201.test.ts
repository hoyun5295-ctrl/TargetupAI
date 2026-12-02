/**
 * ★ 2026-12-01 C170 A — 날짜축 · 단발 일정 CT(journey-schedule.ts) 계약 시험(설계서 docs/2026-12-01-c170-groupware-four-tickets-design.md §3-A1 ~ §3-A3)
 *   ⓪ 회차 판정 · 그날 칸(밤 시각 D-0 · 겹치는 회차) ① 화면 글자(접수 사례 · 월 경계 · 지난 칸 · 오늘 칸 · 반복 넘김 · 다 지남 · 단발 여섯)
 *   ② 실행기 대조(같은 입력 = 같은 발송일 · 같은 시각) ③ 소스(문구 한 곳 · 실행기 회차 처리 · 바로 판정) ④ 화면(빌더 · 멈춤 처방 자리)
 *   ⑤ 고치기 판정(바뀐 칸 · 잡힌 실행 · 다시 나감) · 기계 추출(기준일 글자 읽기 · 화면 날짜 산수 0 · 간격 편집기) = root-ledger R116
 *   실 PG 는 journey-schedule-pg-1201(같은 도구 · 실제 DB).
 */
import { describe, it, expect } from 'vitest';
import { stripComments } from './helpers/producer-scan';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import {
  anchorCycleVerdict, anchorStepsOn, anchorStepRunAt, anchorDispatchDue, effectiveAnchor, effectiveCycle, nextStepSends, resendConfirmKeys, journeyScheduleView,
  scheduleViewPreview, scheduleChangeVerdict, kstDateStr, ANCHOR_ALL_PAST_MESSAGE, EMPTY_FACTS,
  type AnchorSchedule, type ScheduleStep, type ScheduleFacts,
} from '../journey-schedule';
import { computeAnchorStepRunAt, isAnchorCycleComplete, sendableAt } from '../send-time-util';
import { SEND_HOURS } from '../../config/defaults';

const BACK = resolve(__dirname, '..', '..');
const FRONT = resolve(__dirname, '../../../../frontend/src');
const strip = (s: string) => stripComments(s.replace(/\r\n/g, '\n'));
const back = (rel: string) => readFileSync(join(BACK, rel), 'utf8').replace(/\r\n/g, '\n');
const front = (rel: string) => readFileSync(join(FRONT, rel), 'utf8').replace(/\r\n/g, '\n');
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== '__tests__' && n !== 'node_modules') walk(p, out); }
    else if (/\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}

/** KST 시각 */
const kst = (y: number, m: number, d: number, h = 0, min = 0) => new Date(Date.UTC(y, m - 1, d, h - 9, min));
const sched = (anchorDay: string | null, recurrence = 'none', recurrenceDay: number | null = null, hourKst: number | null = 10): AnchorSchedule =>
  ({ anchorDay, recurrence, recurrenceDay, hourKst });
const step = (id: string, stepOrder: number, offsetDays: number | null, hourKst: number | null = null, extra: Partial<ScheduleStep> = {}): ScheduleStep =>
  ({ id, stepOrder, offsetDays, hourKst, channel: 'lms', stepType: 'message', ...extra });
const facts = (f: Partial<ScheduleFacts> = {}): ScheduleFacts => ({ ...EMPTY_FACTS, cycleColumnsReady: true, ...f });
const view = (startKind: string, status: string, schedule: AnchorSchedule, steps: ScheduleStep[], now: Date, f: Partial<ScheduleFacts> = {}, oneShotScheduledAt: string | null = null) =>
  journeyScheduleView({ startKind, status, schedule, steps, facts: facts(f), now, oneShotScheduledAt })!;

describe('⓪ 회차 판정 · 그날 칸', () => {
  // 밤 시각(이전 저장 21시) D-0 = 12/5 21시 → 실행기 야간 보정 = 12/6 아침
  const night = [step('n0', 1, 0)];
  it('밤 시각 D-0 = 보정 뒤 날(12/6)까지 회차가 안 끝난다 · 옛 판정(최소 D-N)은 12/6 0시 30분에 끝냈다', () => {
    const s = sched('2026-12-05', 'none', null, 21);
    expect(kstDateStr(anchorStepRunAt(s, night[0])!)).toBe('2026-12-06');
    expect(isAnchorCycleComplete(0, '2026-12-05', kst(2026, 12, 6, 0, 30))).toBe(true); // 옛 결함 그대로(비교용)
    expect(anchorCycleVerdict(s, night, 0, kst(2026, 12, 6, 0, 30)).kind).toBe('run');
    expect(anchorCycleVerdict(s, night, 0, kst(2026, 12, 6, 9)).kind).toBe('run');
    expect(anchorCycleVerdict(s, night, 0, kst(2026, 12, 7, 0, 30)).kind).toBe('done');
    expect(anchorCycleVerdict(s, night, 3, kst(2026, 12, 7, 0, 30)).kind).toBe('wait');
    // 그날 칸 = 12/6(실행기 후보와 같은 함수)
    expect(anchorStepsOn(s, night, '2026-12-06', true).map((x) => x.step.id)).toEqual(['n0']);
    expect(anchorStepsOn(s, night, '2026-12-05', true)).toEqual([]);
  });
  it('밤 시각 D-0 반복 = 12/6 은 그대로 · 12/7 에 넘김', () => {
    const s = sched('2026-12-05', 'monthly_day', 5, 21);
    expect(anchorCycleVerdict(s, night, 0, kst(2026, 12, 6, 0, 30)).kind).toBe('run');
    expect(anchorCycleVerdict(s, night, 0, kst(2026, 12, 7, 0, 30))).toEqual({ kind: 'roll', nextAnchor: '2027-01-05' });
  });
  it('밤 칸 없는 여정 = 옛 판정(최소 D-N)과 같은 날에 끝난다', () => {
    const s = sched('2026-12-10');
    const st = [step('a', 1, 3), step('b', 2, 0, 15)];
    for (let d = 1; d <= 14; d++) {
      for (const h of [0, 12, 23]) {
        const now = kst(2026, 12, d, h, 30);
        expect(anchorCycleVerdict(s, st, 0, now).kind !== 'run', `12/${d} ${h}시`).toBe(isAnchorCycleComplete(0, '2026-12-10', now));
      }
    }
  });
  it('겹치는 회차(말일 반복 1/31 · D-0 21시 · D-27 10시) = 2/1 에 옛 회차 D-0 과 다음 회차 D-27 둘', () => {
    const s = sched('2027-01-31', 'monthly_last');
    const st = [step('d0', 1, 0, 21), step('d27', 2, 27, 10)];
    const on = anchorStepsOn(s, st, '2027-02-01', true);
    expect(on.map((x) => [x.step.id, x.anchorDay, x.runAt.toISOString(), x.ahead])).toEqual([
      ['d0', '2027-01-31', kst(2027, 2, 1, SEND_HOURS.start).toISOString(), 0],
      ['d27', '2027-02-28', kst(2027, 2, 1, 10).toISOString(), 1],   // 표식 회차 번호 = 저장 번호 + 1(넘김 뒤 번호와 같음 · 구현 1R #1)
    ]);
    // 칸 준비 전(DDL-2 전) = 저장 기준일 한 회차(옛 동작)
    expect(anchorStepsOn(s, st, '2027-02-01', false).map((x) => x.step.id)).toEqual(['d0']);
    // 2/2 = 1/31 회차 끝 → 2/28 로 넘김
    expect(anchorCycleVerdict(s, st, 0, kst(2027, 2, 2, 0, 30))).toEqual({ kind: 'roll', nextAnchor: '2027-02-28' });
  });
  it('겹침 없는 여정 = 저장 기준일 회차 칸만', () => {
    const s = sched('2026-12-10', 'monthly_day', 10);
    const st = [step('a', 1, 3), step('b', 2, 0)];
    expect(anchorStepsOn(s, st, '2026-12-07', true).map((x) => [x.step.id, x.anchorDay])).toEqual([['a', '2026-12-10']]);
    expect(anchorStepsOn(s, st, '2026-12-08', true)).toEqual([]);
  });
});

describe('① 화면 글자(서버가 만든 글자 · 화면은 그리기만)', () => {
  it('접수 사례 = 기준 2026-12-04 · D-3 · 10시 → 「12/1(화) 10시」', () => {
    const now = kst(2026, 11, 28, 12);
    const v = view('date_anchor', 'draft', sched('2026-12-04'), [step('s1', 1, 3)], now);
    expect(v.anchorLabel).toBe('12/4(금)');
    expect(v.steps![0]).toMatchObject({ label: '12/1(화) 10시', sendDate: '2026-12-01', timingText: '기준일 3일 전 · 12/1(화) 10시', state: 'future', stateText: '12/1(화) 10시에 보내요' });
    // 초안 = 켜면 보낼 첫 때가 다음 발송(시트 A 5 「다음 발송 12/17(목) 10시」 · 구현 1R #4) · 멈춤 = 없음
    expect(v.nextAt).toBe(kst(2026, 12, 1, 10).toISOString());
    expect(v.nextText).toBe('12/1(화) 10시');
    expect(view('date_anchor', 'paused', sched('2026-12-04'), [step('s1', 1, 3)], now).nextAt).toBeNull();
    // 만들기 전 미리보기 = 같은 글자
    const p = scheduleViewPreview({ startKind: 'date_anchor', anchorDate: '2026-12-04', anchorHourKst: 10, steps: [{ id: '0', offsetDays: 3 }] }, now)!;
    expect(p.steps![0].label).toBe('12/1(화) 10시');
    expect(p.blocked).toBeNull();
  });
  it('겹치는 다음 회차 칸이 먼저 나감 = 그 칸 시각 · 다음 발송(말일 반복 1/31 · D-0 18시 · D-29 10시 · 1/29) · 칸 준비 전 = 한 회차(구현 2R #2)', () => {
    const s = sched('2027-01-31', 'monthly_last');
    const st = [step('d0', 1, 0, 18), step('d29', 2, 29, 10)];
    const now = kst(2027, 1, 29, 9);
    const d = view('date_anchor', 'draft', s, st, now);
    expect(d.nextAt).toBe(kst(2027, 1, 30, 10).toISOString());
    expect(d.steps!.map((x) => [x.stepId, x.state, x.label, x.timingText])).toEqual([
      ['d0', 'future', '1/31(일) 18시', '기준일 당일 · 1/31(일) 18시'],
      ['d29', 'future', '1/30(토) 10시', '다음 회차 기준일 2/28(일) 29일 전 · 1/30(토) 10시'],
    ]);
    expect(view('date_anchor', 'active', s, st, now).nextAt).toBe(kst(2027, 1, 30, 10).toISOString());
    // DDL-2 전 = 실행기가 다음 회차를 안 봄 = 화면도 한 회차(D-29 = 1/2 지남)
    const old = view('date_anchor', 'draft', s, st, now, { cycleColumnsReady: false });
    expect(old.nextAt).toBe(kst(2027, 1, 31, 18).toISOString());
    expect(old.steps![1].state).toBe('past');
    // 칸마다 다음 때 · 회차 번호(넘김 수 + 앞선 회차 수)
    const n = nextStepSends(s, st, 0, now, true);
    expect([n.get('d0')!.cycle, n.get('d29')!.cycle, n.get('d29')!.anchorDay]).toEqual([0, 1, '2027-02-28']);
    expect(nextStepSends(sched('2026-10-31', 'monthly_last'), [step('a', 1, 0)], 0, kst(2026, 12, 1, 12), true).get('a')).toMatchObject({ anchorDay: '2026-12-31', cycle: 2 });
  });
  it('월 경계 · 해 넘김 = 「2027년 2/27(토) 10시」', () => {
    const v = view('date_anchor', 'draft', sched('2027-03-02'), [step('s1', 1, 3)], kst(2026, 12, 1, 12));
    expect(v.steps![0].label).toBe('2027년 2/27(토) 10시');
  });
  it('지난 칸 = 켜기 전 「지난 날짜라 보내지 않아요」 · 켜짐 「지났어요」 · 다음 발송 = 남은 칸', () => {
    const st = [step('s1', 1, 3), step('s2', 2, 0)];
    const now = kst(2026, 12, 2, 12);
    const d = view('date_anchor', 'draft', sched('2026-12-04'), st, now);
    expect(d.steps!.map((x) => [x.state, x.stateText])).toEqual([['past', '지난 날짜라 보내지 않아요'], ['future', '12/4(금) 10시에 보내요']]);
    const a = view('date_anchor', 'active', sched('2026-12-04'), st, now);
    expect(a.steps![0].stateText).toBe('지났어요');
    expect(a.nextAt).toBe(kst(2026, 12, 4, 10).toISOString());
    expect(a.nextText).toBe('12/4(금) 10시');
  });
  describe('오늘 칸(12/1 10시)', () => {
    const s = sched('2026-12-04');
    const st = [step('s1', 1, 3)];
    it('켜기 전 · 칸 시각 전 = 그 시각', () => {
      expect(view('date_anchor', 'draft', s, st, kst(2026, 12, 1, 8)).steps![0]).toMatchObject({ state: 'today_on', stateText: '오늘 켜면 12/1(화) 10시에 보내요' });
    });
    it('켜기 전 · 칸 시각 지남 = 켤 때 보낼 수 있는 때(sendableAt) · 밤이면 다음 날 아침', () => {
      const now = kst(2026, 12, 1, 11);
      expect(sendableAt(now, false).getTime()).toBe(now.getTime());
      expect(view('date_anchor', 'draft', s, st, now).steps![0].stateText).toBe('오늘 켜면 12/1(화) 11시에 보내요');
      expect(view('date_anchor', 'draft', s, st, kst(2026, 12, 1, 21, 30)).steps![0].stateText).toBe(`오늘 켜면 12/2(수) ${SEND_HOURS.start}시에 보내요`);
    });
    it('켜짐 · 적재 창 전 = 칸 시각 · 다음 발송 후보', () => {
      const v = view('date_anchor', 'active', s, st, kst(2026, 12, 1, 7));
      expect(v.steps![0]).toMatchObject({ state: 'today_wait', stateText: '12/1(화) 10시에 보내요' });
      expect(v.nextAt).toBe(kst(2026, 12, 1, 10).toISOString());
    });
    it('켜짐 · 적재 창 안 · 표식 · 잡힌 실행 0 = 확인 중(다음 발송 후보 아님)', () => {
      const v = view('date_anchor', 'active', s, st, kst(2026, 12, 1, 8, 30));
      expect(v.steps![0]).toMatchObject({ state: 'checking', stateText: '보낼 고객을 확인하고 있어요(없으면 보내지 않아요)' });
      expect(v.nextAt).toBeNull();
      expect(v.nextText).toBe('오늘 10시 보낼 고객 확인 중');
    });
    it('표식 있음 = 오늘 처리 · 빠짐', () => {
      const v = view('date_anchor', 'active', s, st, kst(2026, 12, 1, 8, 30), { markedTodayStepIds: ['s1'] });
      expect(v.steps![0]).toMatchObject({ state: 'done_today', stateText: '오늘 처리했어요' });
      expect(v.nextAt).toBeNull();
      expect(v.nextText).toBeNull();
    });
    it('잡힌 실행 = 그 시각(발송 대기)', () => {
      const at = kst(2026, 12, 1, 10).toISOString();
      const v = view('date_anchor', 'active', s, st, kst(2026, 12, 1, 9), { activeCount: 3, pendingByOrder: { 0: { count: 3, earliest: at } } });
      expect(v.steps![0]).toMatchObject({ state: 'queued', stateText: '12/1(화) 10시 발송 대기' });
      expect(v.nextAt).toBe(at);
    });
  });
  it('반복 셋 = 지난 기준일을 실행기가 닿을 날로 넘겨 보인다', () => {
    const now = kst(2026, 12, 1, 12);
    const st = [step('s1', 1, 0)];
    expect(anchorCycleVerdict(sched('2026-11-20', 'monthly_day', 20), st, 0, now)).toEqual({ kind: 'roll', nextAnchor: '2026-12-20' });
    expect(view('date_anchor', 'active', sched('2026-11-20', 'monthly_day', 20), st, now).anchorDate).toBe('2026-12-20');
    expect(effectiveAnchor(sched('2026-10-31', 'monthly_last'), st, 0, now)).toBe('2026-12-31');
    expect(effectiveAnchor(sched('2025-11-15', 'yearly'), st, 0, now)).toBe('2027-11-15');
    // 회차 번호에 더할 넘김 수 = 넘긴 회차 수(오래 멈춘 여정 = 여러 회차 · 구현 1R #1)
    expect(effectiveCycle(sched('2026-10-31', 'monthly_last'), st, 0, now)).toEqual({ anchorDay: '2026-12-31', rolls: 2 });
    expect(effectiveCycle(sched('2026-12-10', 'monthly_day', 10), st, 0, now)).toEqual({ anchorDay: '2026-12-10', rolls: 0 });
    expect(view('date_anchor', 'active', sched('2025-11-15', 'yearly'), st, now).anchorLabel).toBe('2027년 11/15(월)');
  });
  it('반복 없음 다 지남 = 막음 문구 · active 실행 남음 = 막지 않음(wait)', () => {
    const now = kst(2026, 12, 1, 12);
    const st = [step('s1', 1, 0)];
    expect(view('date_anchor', 'draft', sched('2026-11-20'), st, now).blocked).toBe(ANCHOR_ALL_PAST_MESSAGE);
    expect(anchorCycleVerdict(sched('2026-11-20'), st, 2, now).kind).toBe('wait');
    expect(view('date_anchor', 'active', sched('2026-11-20'), st, now, { activeCount: 2 }).blocked).toBeNull();
  });
  describe('단발 여섯 상태', () => {
    const now = kst(2026, 12, 1, 12);
    const later = kst(2026, 12, 3, 15).toISOString();
    const v = (status: string, f: Partial<ScheduleFacts>, at: string | null = later) => view('one_shot', status, sched(null), [step('o', 1, null)], now, f, at);
    it('잡힌 실행 = 그 시각 보낼 예정', () => {
      const r = v('active', { pendingByOrder: { 0: { count: 5, earliest: later } } });
      expect(r.stateText).toBe('12/3(목) 15시 보낼 예정');
      expect(r.nextAt).toBe(later);
    });
    it('넣음 + 비교군 아닌 실행 = 발송 처리 마침', () => {
      expect(v('active', { oneShotDispatched: true, oneShotHasNonHoldout: true }).stateText).toBe('발송 처리를 마쳤어요 · 결과는 발송 결과에서 봐요');
    });
    it('넣음 + 비교군만 = 「보내지 않았어요」', () => {
      expect(v('active', { oneShotDispatched: true, oneShotHasHoldout: true }).stateText).toBe('모든 대상이 비교군이라 보내지 않았어요');
    });
    it('넣음 + 실행 0 = 대상 없음', () => {
      expect(v('active', { oneShotDispatched: true }).stateText).toBe('보낼 고객이 없어 보내지 않았어요');
    });
    it('켜짐 · 아직 = 예약 시각 · 예약 없음 = 곧', () => {
      expect(v('active', {}).stateText).toBe('12/3(목) 15시 보낼 예정');
      expect(v('active', {}, null).stateText).toBe('곧 보낼 예정');
    });
    it('켜기 전 = 그때 보냄 · 예약 없음 = 켜면 바로', () => {
      expect(v('draft', {}).stateText).toBe('12/3(목) 15시에 보내요');
      expect(v('draft', {}, null).stateText).toBe('켜면 바로 보내요');
      expect(v('draft', {}).scheduledLabel).toBe('12/3(목) 15시');
    });
  });
});

describe('② 실행기 대조(같은 입력 = 같은 발송일 · 같은 시각)', () => {
  const anchors = ['2026-12-04', '2027-01-31', '2027-03-01', '2028-02-29'];
  const offsets = [null, 0, 1, 3, 27, 40];
  const stepHours = [null, 8, 10, 20, 21];
  const journeyHours = [null, 9, 21];
  it('칸 보낼 때 = computeAnchorStepRunAt(기준일 · D-N ?? 0 · 칸 시각 ?? 여정 시각 ?? 10)', () => {
    for (const a of anchors) for (const o of offsets) for (const sh of stepHours) for (const jh of journeyHours) {
      const got = anchorStepRunAt(sched(a, 'none', null, jh), { offsetDays: o, hourKst: sh })!;
      const want = computeAnchorStepRunAt(a, o ?? 0, sh ?? jh ?? 10);
      expect(got.getTime(), `${a} D-${o} ${sh}/${jh}`).toBe(want.getTime());
    }
  });
  it('그날 칸 · 적재 창 = 실행기 후보 식(발송일 일치 + anchorDispatchDue)과 화면 오늘 상태가 같다', () => {
    const s = sched('2026-12-04');
    const st = [step('a', 1, 3), step('b', 2, 3, 20), step('c', 3, 0)];
    for (let h = 0; h < 24; h++) {
      const now = kst(2026, 12, 1, h, 15);
      const day = kstDateStr(now);
      const runner = st.filter((x) => kstDateStr(computeAnchorStepRunAt('2026-12-04', x.offsetDays ?? 0, x.hourKst ?? 10)) === day)
        .filter((x) => anchorDispatchDue(computeAnchorStepRunAt('2026-12-04', x.offsetDays ?? 0, x.hourKst ?? 10), now)).map((x) => x.id);
      const ct = anchorStepsOn(s, st, day, true).filter((x) => anchorDispatchDue(x.runAt, now)).map((x) => x.step.id);
      expect(ct, `${h}시`).toEqual(runner);
      const v = view('date_anchor', 'active', s, st, now);
      expect(v.steps!.filter((x) => x.state === 'checking').map((x) => x.stepId), `${h}시`).toEqual(runner);
    }
  });
});

describe('③ 소스', () => {
  it('「정한 날짜가 모두 지나」 문구 = 일정 CT 한 곳', () => {
    const hits = walk(BACK).filter((f) => readFileSync(f, 'utf8').includes('정한 날짜가 모두 지나')).map((f) => f.slice(BACK.length).replace(/\\/g, '/'));
    expect(hits).toEqual(['/utils/journey-schedule.ts']);
    expect(walk(FRONT).filter((f) => readFileSync(f, 'utf8').includes('정한 날짜가 모두 지나'))).toEqual([]);
  });
  it('실행기 = 회차 판정 CT 를 부르고 인라인 판정 0 · 회차 처리가 칸 적재보다 앞 · 쓰기는 잠금 안 새로 읽기 뒤', () => {
    const a = strip(back('utils/journey-anchor-scheduler.ts'));
    expect(a).toContain('anchorCycleVerdict(');
    expect(a).not.toMatch(/isAnchorCycleComplete|computeNextAnchor\(|computeAnchorStepRunAt\(/);
    const proc = a.slice(a.indexOf('async function processAnchorJourney('), a.indexOf('export function runAnchorJourneyNow('));
    expect(proc.indexOf('await settleAnchorCycle(')).toBeGreaterThan(0);
    expect(proc.indexOf('await settleAnchorCycle(')).toBeLessThan(proc.indexOf('anchorStepsOn('));
    const settle = a.slice(a.indexOf('async function settleAnchorCycle('), a.indexOf('async function processAnchorJourney('));
    const lockAt = settle.indexOf("readAnchorScheduleLocked(client, journeyId, 'update')");
    expect(lockAt).toBeGreaterThan(0);
    for (const m of settle.matchAll(/UPDATE journeys SET/g)) expect(m.index!).toBeGreaterThan(lockAt);
    const disp = a.slice(a.indexOf('export async function dispatchAnchorStep('), a.indexOf('export async function dispatchOneShotJourney('));
    const fresh = disp.indexOf("readAnchorScheduleLocked(client, j.id, 'key share')");
    expect(fresh).toBeGreaterThan(0);
    expect(disp.indexOf('INSERT INTO journey_anchor_dispatch')).toBeGreaterThan(fresh);
    expect(disp.indexOf('UPDATE journeys SET')).toBeGreaterThan(fresh);
  });
  it('바로 판정 = 켜기 CT · 옵션 저장(커밋 뒤)', () => {
    const act = strip(back('utils/journey-activation.ts'));
    expect(act).toContain("if (String(row.start_kind) === 'date_anchor') runAnchorJourneyNow(journeyId);");
    const ai = strip(back('routes/ai.ts'));
    const call = ai.indexOf("if (status === 'active' && String(cur.start_kind || '') === 'date_anchor') runAnchorJourneyNow(journeyId);");
    expect(call).toBeGreaterThan(0);
    expect(ai.lastIndexOf("await client.query('COMMIT');", call)).toBeGreaterThan(ai.lastIndexOf('UPDATE journeys SET ${sets.join', call));
  });
});

describe('④ 화면 소스', () => {
  it('빌더 = 서버 미리보기 글자 · 다 지남이면 만들기 막음', () => {
    const s = strip(front('components/journey/DateAnchorJourneyBuilder.tsx'));
    expect(s).toContain("startKind: 'date_anchor'");
    expect(s).toMatch(/canBuild[^\n]*&& !schedule\?\.blocked/);
  });
  it('멈춤 처방 「기준 날짜 정하기」(edit_anchor) = 그 칸이 있는 자리로 간다', () => {
    expect(back('utils/journey-pause-reason.ts')).toContain("fix: { action: 'edit_anchor', label: '기준 날짜 정하기' }");
    const ws = front('components/journey/workspace/JourneyWorkspace.tsx');
    expect(ws).toContain(`if (action === 'edit_anchor') { pickStep('start'); window.setTimeout(() => document.querySelector('[data-fix-target="anchor"]')`);
    const card = strip(front('components/journey/workspace/JourneyStartCard.tsx'));
    expect(card.split('data-fix-target="anchor"').length - 1).toBe(2); // 날짜축 · 단발 각각
    expect(front('utils/journey-map.ts')).toMatch(/PauseFixAction = [^;]*'edit_anchor'/);
  });
});

describe('⑤ 고치기 판정(scheduleChangeVerdict)', () => {
  const S = sched('2026-12-10');
  const now = kst(2026, 12, 4, 12);
  const base = [step('s1', 1, 9), step('s2', 2, 0)];
  const withOff = (id: string, off: number) => base.map((x) => (x.id === id ? { ...x, offsetDays: off } : x));
  // 표식 = 발송일 글자만 주면 번호 없는 표식(cycleBase null = 칸 전 = 전부 이번 회차) · 번호 표식은 marks 로
  const run = (o: Record<string, any>) => scheduleChangeVerdict({
    oldSchedule: S, newSchedule: S, oldSteps: base, newSteps: base, facts: facts(), confirmed: [], cycleBase: null, now, ...o,
    cycleMarkers: o.marks ?? Object.fromEntries(Object.entries((o.cycleMarkers ?? {}) as Record<string, string[]>).map(([k, v]) => [k, v.map((date) => ({ date, cycle: null }))])),
  } as any);
  it('바뀐 칸 0 = 통과(새 판정 0)', () => {
    expect(run({ cycleMarkers: { s1: ['2026-12-01'] }, facts: facts({ pendingByOrder: { 0: { count: 1, earliest: null } } }) })).toEqual({ ok: true, changedStepIds: [] });
  });
  it('다 지남 = 400', () => {
    expect(run({ newSchedule: sched('2026-11-20') })).toMatchObject({ ok: false, status: 400, code: 'ANCHOR_ALL_PAST', error: ANCHOR_ALL_PAST_MESSAGE });
  });
  it('바뀐 칸에 잡힌 실행 = 409 · 다른 칸에만 = 통과', () => {
    const pend = (order: number) => facts({ pendingByOrder: { [order]: { count: 2, earliest: kst(2026, 12, 10, 10).toISOString() } } });
    expect(run({ newSteps: withOff('s2', 1), facts: pend(1) })).toMatchObject({ ok: false, status: 409, code: 'ANCHOR_QUEUE_PENDING' });
    expect(run({ newSteps: withOff('s2', 1), facts: pend(0) })).toEqual({ ok: true, changedStepIds: ['s2'] });
  });
  it('이번 회차에 보낸 칸이 다시 나감 = 409 확인 → 확인하면 통과', () => {
    const r = run({ newSteps: withOff('s1', 5), cycleMarkers: { s1: ['2026-12-01'] } });
    expect(r).toMatchObject({ ok: false, status: 409, code: 'ANCHOR_RESEND_CONFIRM' });
    expect((r as any).items).toEqual([{ stepId: 's1', stepOrder: 1, text: 'D-5 · 12/1(화)에 보냈어요 → 12/5(토) 10시에 다시 보내요', key: 's1@2026-12-05' }]);
    expect(run({ newSteps: withOff('s1', 5), cycleMarkers: { s1: ['2026-12-01'] }, confirmed: ['s1@2026-12-05'] })).toEqual({ ok: true, changedStepIds: ['s1'] });
  });
  it('확인 = 409 가 준 열쇠(칸 · 새 발송일)에만 묶인다 — 다른 칸 · 다른 날 확인으로는 안 지나감 · 남은 줄만 다시 묻는다(구현 1R #2)', () => {
    const two = base.map((x) => ({ ...x, offsetDays: x.id === 's1' ? 5 : 1 }));
    const markers = { s1: ['2026-12-01'], s2: ['2026-12-10'] };
    const r = run({ newSteps: two, cycleMarkers: markers, confirmed: ['s1@2026-12-05'] });
    expect(r).toMatchObject({ ok: false, code: 'ANCHOR_RESEND_CONFIRM' });
    expect((r as any).items.map((x: any) => x.key)).toEqual(['s2@2026-12-09']);
    expect(run({ newSteps: withOff('s1', 5), cycleMarkers: { s1: ['2026-12-01'] }, confirmed: ['s1@2026-12-06'] })).toMatchObject({ ok: false, code: 'ANCHOR_RESEND_CONFIRM' });
    expect(run({ newSteps: two, cycleMarkers: markers, confirmed: ['s1@2026-12-05', 's2@2026-12-09'] })).toEqual({ ok: true, changedStepIds: ['s1', 's2'] });
    // 요청 값 = 열쇠 목록만(참 거짓 · 글자 하나 = 확인 0)
    expect(resendConfirmKeys(true)).toEqual([]);
    expect(resendConfirmKeys('s1@2026-12-05')).toEqual([]);
    expect(resendConfirmKeys(['s1@2026-12-05', 3, null])).toEqual(['s1@2026-12-05']);
  });
  it('다시 나감 = 새 일정이 실제로 쓸 회차의 표식으로 본다(구현 2R #1)', () => {
    // 멈춘 매월 25일 여정 · 11/25 D-0 나감(번호 0) · 11/26 에 기준일 11/28 로 = 실행기는 11/28 을 번호 0 회차로 = 다시 나감 확인
    const M = sched('2026-11-25', 'monthly_day', 25);
    const d0 = [step('a', 1, 0)];
    const at = kst(2026, 11, 26, 9);
    const r = run({ oldSchedule: M, newSchedule: sched('2026-11-28', 'monthly_day', 25), oldSteps: d0, newSteps: d0, now: at, cycleBase: 0, marks: { a: [{ date: '2026-11-25', cycle: 0 }] } });
    expect(r).toMatchObject({ ok: false, code: 'ANCHOR_RESEND_CONFIRM' });
    expect((r as any).items.map((x: any) => x.key)).toEqual(['a@2026-11-28']);
    // 같은 고침이라도 그 표식이 앞 회차 번호면(이미 넘긴 뒤 · 저장 번호 1) = 다른 회차 = 확인 0
    expect(run({ oldSchedule: M, newSchedule: sched('2026-11-28', 'monthly_day', 25), oldSteps: d0, newSteps: d0, now: at, cycleBase: 1, marks: { a: [{ date: '2026-11-25', cycle: 0 }] } })).toEqual({ ok: true, changedStepIds: ['a'] });
    // 겹친 회차: 2/1 에 2/28 회차 D-27 을 미리 보냄(번호 1) · 같은 날 D-26 으로 = 2/2 에 그 회차로 다시 나감 → 확인
    const L = sched('2027-01-31', 'monthly_last');
    const st = [step('d0', 1, 0, 21), step('d27', 2, 27, 10)];
    const moved = st.map((x) => (x.id === 'd27' ? { ...x, offsetDays: 26 } : x));
    const marks = { d0: [{ date: '2027-02-01', cycle: 0 }], d27: [{ date: '2027-02-01', cycle: 1 }] };
    const o = run({ oldSchedule: L, newSchedule: L, oldSteps: st, newSteps: moved, now: kst(2027, 2, 1, 12), cycleBase: 0, marks });
    expect((o as any).items?.map((x: any) => x.key)).toEqual(['d27@2027-02-02']);
    // 칸 준비 전(겹침 안 봄 · cycleBase null) = 옛 동작(D-26 = 1/5 지남 = 확인 0)
    expect(run({ oldSchedule: L, newSchedule: L, oldSteps: st, newSteps: moved, now: kst(2027, 2, 1, 12), facts: facts({ cycleColumnsReady: false }), marks })).toEqual({ ok: true, changedStepIds: ['d27'] });
  });
  it('다시 나감 = 표식이 있는 회차마다 옛 · 새 발송일 대조(첫 발송 시각이 같아도 · 구현 3R)', () => {
    // 1/30 에 2/28 회차 D-29(번호 1)가 먼저 나감 → 같은 날 D-1 로 = 새 첫 발송 1/30 10시(번호 0)는 같지만 번호 1 회차는 2/27 에 다시 나감
    const L = sched('2027-01-31', 'monthly_last');
    const st = [step('d0', 1, 0, 18), step('d29', 2, 29, 10)];
    const toD1 = st.map((x) => (x.id === 'd29' ? { ...x, offsetDays: 1 } : x));
    const at = kst(2027, 1, 30, 12);
    const marks = { d29: [{ date: '2027-01-30', cycle: 1 }] };
    const r = run({ oldSchedule: L, newSchedule: L, oldSteps: st, newSteps: toD1, now: at, cycleBase: 0, marks });
    expect(r).toMatchObject({ ok: false, code: 'ANCHOR_RESEND_CONFIRM' });
    expect((r as any).items.map((x: any) => x.key)).toEqual(['d29@2027-02-27']);
    // 시각까지 11시로 바꿔도 같은 회차(번호 1) 대조
    const toD1h11 = toD1.map((x) => (x.id === 'd29' ? { ...x, hourKst: 11 } : x));
    expect((run({ oldSchedule: L, newSchedule: L, oldSteps: st, newSteps: toD1h11, now: at, cycleBase: 0, marks }) as any).items.map((x: any) => x.key)).toEqual(['d29@2027-02-27']);
    // 표식 없어도 다음 때의 회차가 바뀌면 바뀐 칸(같은 시각 · 다른 회차 = 뒤 회차 발송일이 다름)
    expect(run({ oldSchedule: L, newSchedule: L, oldSteps: st, newSteps: toD1, now: at, cycleBase: 0, marks: {} })).toEqual({ ok: true, changedStepIds: ['d29'] });
    // 그 회차 발송일이 그대로인 칸(이번 고침과 무관) = 확인 0 · 앞서 확인해 저장한 다시 나감을 또 묻지 않는다
    const keep = [step('a', 1, 5), step('b', 2, 0)];   // a = 앞서 D-9(12/1 나감) → D-5 로 확인 저장한 칸(12/5 다시 나감 예정)
    const keepNew = keep.map((x) => (x.id === 'b' ? { ...x, hourKst: 15 } : x));
    expect(run({ oldSchedule: S, newSchedule: S, oldSteps: keep, newSteps: keepNew, cycleBase: 0, marks: { a: [{ date: '2026-12-01', cycle: 0 }] } })).toEqual({ ok: true, changedStepIds: ['b'] });
  });
  it('새 발송일에 그 칸이 다른 회차로 이미 나갔으면 = 실행기가 건너뜀 = 확인 0(구현 4R)', () => {
    // 1/31 회차 D-29 = 1/2 나감(번호 0) · 2/28 회차 D-29 = 1/30 나감(번호 1) → 1/30 에 기준일 2/28 · 반복 끔 = 새 번호 0 회차 D-29 = 1/30(이미 나간 날)
    const L = sched('2027-01-31', 'monthly_last');
    const st = [step('d0', 1, 0, 18), step('d29', 2, 29, 10)];
    const marks = { d29: [{ date: '2027-01-02', cycle: 0 }, { date: '2027-01-30', cycle: 1 }] };
    expect(run({ oldSchedule: L, newSchedule: sched('2027-02-28'), oldSteps: st, newSteps: st, now: kst(2027, 1, 30, 12), cycleBase: 0, marks })).toEqual({ ok: true, changedStepIds: ['d0', 'd29'] });
  });
  it('같은 발송일 · 지난 날짜로 옮김 = 확인 0', () => {
    expect(run({ newSteps: withOff('s1', 5), cycleMarkers: { s1: ['2026-12-05'] } })).toEqual({ ok: true, changedStepIds: ['s1'] });
    expect(run({ newSteps: withOff('s1', 8), cycleMarkers: { s1: ['2026-12-01'] } })).toEqual({ ok: true, changedStepIds: ['s1'] });
  });
  it('지난 날짜 경유 두 번 옮김(D-9 보냄 → D-8 → D-5) = 둘째 저장 409', () => {
    const oldSteps = withOff('s1', 8);
    expect(run({ oldSteps, newSteps: withOff('s1', 5), cycleMarkers: { s1: ['2026-12-01'] } })).toMatchObject({ ok: false, code: 'ANCHOR_RESEND_CONFIRM' });
  });
  it('기준일을 옮겨 보낸 칸이 다시 나감 = 같은 확인', () => {
    expect(run({ newSchedule: sched('2026-12-15'), cycleMarkers: { s1: ['2026-12-01'] } })).toMatchObject({ ok: false, code: 'ANCHOR_RESEND_CONFIRM' });
    expect(run({ newSchedule: sched('2026-12-12'), cycleMarkers: { s1: ['2026-12-01'] } })).toEqual({ ok: true, changedStepIds: ['s1', 's2'] }); // s1 → 12/3 지남
  });
});
