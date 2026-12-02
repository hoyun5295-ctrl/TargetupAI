/**
 * 여정 칸 관문 · 담당자 안내(★ 2026-10-31 · 설계서 docs/2026-10-31-journey-step-gate-notice-design.md §5 · 뿌리 R30)
 *
 * 손으로 정한 기대(독립 출처 = 설계서 문장):
 *   - 알림 기본값 = 첫 메시지 칸 · 마지막 메시지 칸(기다림 칸이 앞에 있어도) · 서버 · 화면 같은 답
 *   - 결과 안내 = 오늘은 예정분이 다 나가고 대기 0 · 지난 날은 08시 뒤 · 첫 안내 뒤 더 보낸 날만 하루 합계
 *   - 미룰 시각 = 지금 + 10분 · 21시를 넘으면 다음 날 08시
 *   - 날짜 기준 = 보낼 시각 2시간 전부터 같은 날에만 만든다
 *   - 안내 쓰기 = 시도 잡기 → 적재 → 기록(적재 실패 = 기록 0)
 *   - 상한 있는 MySQL = 넘기면 그 연결 destroy · 늦게 온 연결 destroy · 공용 풀을 쌓아 막지 않는다
 * ★ 2026-11-02 엔진 재설계 E3(docs/2026-11-01-journey-automarketing-engine-design.md) — 옛 「그날 검사 기록 관문 · 미룰 시각 · 묶음 경보 · 통과 안내」를 뒤집었다:
 *   관문 = 지금 판의 가장 최근 결정이 보류면 1시간 뒤(경보 0) · 표식 < 100 = 검사를 기다림 · 통과 안내 문자 0 · 보류 · 자동 보정 · 지연 안내만.
 */
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { isStepNotifyOn } from '../journey-step-notify';
import { isStepNotifyOn as isStepNotifyOnScreen } from '../../../../frontend/src/utils/journey-step-notify';
import { decideResultNotice, buildResultNoticeBody, type ResultNoticeFacts } from '../journey-result-notice';
import { buildPretestLmsBody, IMMEDIATE_STEP_NOTICE_LINE, PRETEST_LEAD_HOURS, stepHeldSql, PRETEST_DECISION_STATUSES } from '../journey-pretest-notifier';
import { isImmediateStep, groupPretestBundles } from '../journey-pretest-scan';
import { latestSnapshotSql } from '../journey-step-versions';
import { anchorDispatchDue } from '../journey-anchor-scheduler';
import { PRETEST_HELD_RECHECK_MINUTES } from '../journey-executor';
import { sendNoticeOnce } from '../journey-notice-once';
import { withBoundedMysql } from '../../config/database';

const read = (...p: string[]) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8').replace(/\r\n/g, '\n');
/** KST 벽시계 → Date */
const kst = (s: string) => new Date(`${s}+09:00`);

describe('알림 기본값 = 첫 · 마지막 메시지 칸(서버 · 화면 같은 함수)', () => {
  const cases: Array<[boolean | null, number, number | null, number | null, boolean]> = [
    [null, 2, 2, 3, true],   // 1 기다림 · 2 문자 · 3 문자 → 2 켬(옛 2시간 전 안내 = 끔)
    [null, 3, 2, 3, true],   // 3 켬(옛 결과 안내 · 화면 = 끔)
    [null, 1, 1, 1, true],   // 문자 칸 하나
    [null, 2, 1, 3, false],  // 1 · 2 · 3 문자 중간
    [true, 2, 1, 3, true],
    [false, 1, 1, 3, false],
    [null, 1, null, null, false],
  ];
  it.each(cases)('flag=%s step=%s first=%s last=%s → %s', (flag, o, f, l, want) => {
    expect(isStepNotifyOn(flag, o, f, l)).toBe(want);
    expect(isStepNotifyOnScreen(flag, o, f, l)).toBe(want);
  });
  it('스캔 묶음의 알림 = 같은 함수(옛 「모든 칸 수」 판정 0)', () => {
    const [b] = groupPretestBundles([{
      execution_id: 'e', journey_id: 'j', company_id: 'c', created_by: null, next_run_at: kst('2026-10-31T10:00:00'),
      step_id: 's', channel: 'lms', is_ad: true, subject: null, notify_manager_on_pretest: null, step_order: 2,
      first_message_order: 2, last_message_order: 3, start_kind: 'event', delay_mode: 'relative', delay_hours: 0,
    }]);
    expect(b.notifyManager).toBe(true);
    expect(b.immediate).toBe(true);
    expect(read('journey-pretest-scan.ts')).not.toContain('total_steps');
  });
});

describe('바로 보내는 칸 판정', () => {
  it('단발 아님 + relative 0시간 = 바로', () => {
    expect(isImmediateStep('event', 'relative', 0)).toBe(true);
    expect(isImmediateStep('standing', null, null)).toBe(true);
    expect(isImmediateStep('event', 'relative', 24)).toBe(false);
    expect(isImmediateStep('event', 'specific_hour', 0)).toBe(false);
    expect(isImmediateStep('date_anchor', 'relative', 0)).toBe(false);
    expect(isImmediateStep('one_shot', 'relative', 0)).toBe(false);
  });
});

describe('발송 전 안내 본문(§2-4 · ★ 1102 통과 안내 없음)', () => {
  const at = kst('2026-10-31T10:10:00');
  it('자동 보정 = 바로 칸이면 이어서 나간다는 줄 · 즉시 정지 링크', () => {
    const b = buildPretestLmsBody({ journeyName: '여정', stepOrder: 1, scheduledSendAt: at, messagePreview: '미리', pauseUrl: 'https://app.hanjul.ai/c/x', mode: 'pretest_autofixed', immediate: true });
    expect(b.startsWith('[발송 전 자동 보정 안내]')).toBe(true);
    expect(b).toContain(IMMEDIATE_STEP_NOTICE_LINE);
    expect(b).toContain('즉시 정지: https://app.hanjul.ai/c/x');
  });
  it('보류 · 지연 안내 = 그 칸만 · 여정의 다른 칸은 그대로 · 바로 칸 줄 없음', () => {
    const held = buildPretestLmsBody({ journeyName: '여정', stepOrder: 1, scheduledSendAt: at, messagePreview: '', pauseUrl: 'https://app.hanjul.ai/c/x', mode: 'pretest_held', immediate: true });
    expect(held.startsWith('[발송 보류 안내]')).toBe(true);
    expect(held).toContain('여정의 다른 칸은 그대로 나가요');
    expect(held).not.toContain(IMMEDIATE_STEP_NOTICE_LINE);
    expect(held).toContain('확인·여정 일시정지: https://app.hanjul.ai/c/x');
    const late = buildPretestLmsBody({ journeyName: '여정', stepOrder: 1, scheduledSendAt: at, messagePreview: '', pauseUrl: null, mode: 'pretest_late', immediate: false });
    expect(late.startsWith('[검사 지연 안내]')).toBe(true);
    expect(late).toContain('여정의 다른 칸은 그대로 나가요');
  });
  it('멈춤 사유 · 경보 문장에 「2시간 전」 0 · 여정 멈춤 호출 0(★ 1102 보류만)', () => {
    const n = read('journey-pretest-notifier.ts');
    expect(n).not.toMatch(/'발송 2시간 전 스팸|`여정 발송 2시간 전|\[발송 2시간 전 안내\]/);
    expect(n).not.toMatch(/\bpauseJourney\(/);
    expect(n).not.toMatch(/'pretest_pass'|'pretest_paused'/);
  });
});

describe('결과 안내 판정(§2-6)', () => {
  const base: ResultNoticeFacts = {
    notifyOn: true, sendDay: '2026-10-31', todayKst: '2026-10-31', kstHour: 14, sendStartHour: 8,
    noticed: false, sentCount: 18, noticedSent: 0, stillDue: false, countsKnown: true, pending: 0,
  };
  const cases: Array<[string, Partial<ResultNoticeFacts>, string]> = [
    ['오늘 · 진행 중 0 · 대기 0 = 첫 안내', {}, 'first'],
    ['오늘 · 진행 중 남음 = 기다림', { stillDue: true }, 'wait'],
    ['오늘 · 대기 남음 = 기다림', { pending: 2 }, 'wait'],
    ['오늘 · 셀 수 없음 = 기다림', { countsKnown: false }, 'wait'],
    ['어제 · 기록 없음 · 09시 = 첫 안내(대기 밝힘)', { sendDay: '2026-10-30', kstHour: 9, pending: 3, stillDue: true }, 'first'],
    ['어제 · 기록 없음 · 07시 = 기다림', { sendDay: '2026-10-30', kstHour: 7 }, 'wait'],
    ['어제 · 첫 안내 뒤 더 보냄 · 09시 = 하루 합계', { sendDay: '2026-10-30', kstHour: 9, noticed: true, noticedSent: 1, sentCount: 37 }, 'day_total'],
    ['하루 합계 07시 = 기다림', { sendDay: '2026-10-30', kstHour: 7, noticed: true, noticedSent: 1 }, 'wait'],
    ['오늘 · 첫 안내 뒤 더 보냄 = 하루가 닫힐 때까지 기다림', { noticed: true, noticedSent: 1 }, 'wait'],
    ['더 안 보냄 = 할 일 없음', { noticed: true, noticedSent: 18 }, 'wait'],
    ['알림 꺼짐 = 보내지 않고 기록만', { notifyOn: false }, 'record_only'],
    ['알림 꺼짐 · 어제 · 07시 = 기록만(날짜 판정보다 먼저 · Codex 구현 2R ②)', { notifyOn: false, sendDay: '2026-10-30', kstHour: 7 }, 'record_only'],
    ['알림 꺼짐 · 오늘 · 진행 중 남음 = 기록만', { notifyOn: false, stillDue: true }, 'record_only'],
  ];
  it.each(cases)('%s', (_n, over, want) => {
    expect(decideResultNotice({ ...base, ...over })).toBe(want);
  });
  it('본문 = 칸 · 날짜 · 보낸 수 · 성공/실패/대기 · 하루 합계 줄 · 마지막 칸', () => {
    const b = buildResultNoticeBody({ journeyName: '생일 축하', stepOrder: 1, messageSteps: 2, isLast: false, sendDay: '2026-10-30', sentCount: 18, countsKnown: true, success: 0, fail: 18, pending: 0, dayTotal: true });
    expect(b).toContain('step 1 / 2');
    expect(b).toContain('날짜: 10월 30일');
    expect(b).toContain('보낸 수: 18건');
    expect(b).toContain('성공: 0건 / 실패: 18건');
    expect(b).toContain('10월 30일 하루 합계입니다.');
    expect(b).toContain('다음 칸은 정한 때에 이어서 나갑니다.');
    expect(buildResultNoticeBody({ journeyName: 'x', stepOrder: 2, messageSteps: 2, isLast: true, sendDay: '2026-11-01', sentCount: 1, countsKnown: false, success: 0, fail: 0, pending: 0, dayTotal: false }))
      .toContain('결과 집계 전');
  });
});

describe('실행기 관문 = 보류만(★ 1102 E3-1 · 옛 그날 기록 · 미룰 시각 · 묶음 경보 뒤집음)', () => {
  it('보류 판정 = 결정 기록 중 가장 최근이 held · 지금 판(가장 최근 스냅숏)과 같을 때만', () => {
    const sql = stepHeldSql('$1', '$2');
    expect(sql).toContain("last_dec.status = 'held'");
    expect(sql).toContain('ORDER BY ps_h.notify_at DESC, ps_h.id DESC LIMIT 1');
    expect(sql).toContain('last_dec.snapshot_id IS NOT DISTINCT FROM');
    // ★ 2026-11-02 지금 판 = 판 읽기 CT(journey-step-versions latestSnapshotSql · 설계서 3-0 CT-J1)
    expect(sql).toContain(`(SELECT ls_h.id FROM ${latestSnapshotSql('$1', '$2')} ls_h)`);
    expect([...PRETEST_DECISION_STATUSES]).toEqual(['notified', 'unverified', 'cancelled', 'held', 'paused', 'pending']);
    expect([...PRETEST_DECISION_STATUSES]).not.toContain('error');
    expect([...PRETEST_DECISION_STATUSES]).not.toContain('late');
  });
  it('보류 다시 보기 간격 = 60분', () => {
    expect(PRETEST_HELD_RECHECK_MINUTES).toBe(60);
  });
});

describe('날짜 기준 = 2시간 앞서 만든다(§2-3)', () => {
  it('runAt 10:00 · 같은 날 08:00 부터', () => {
    const runAt = kst('2026-10-31T10:00:00');
    expect(PRETEST_LEAD_HOURS).toBe(2);
    expect(anchorDispatchDue(runAt, kst('2026-10-31T07:59:00'))).toBe(false);
    expect(anchorDispatchDue(runAt, kst('2026-10-31T08:00:00'))).toBe(true);
    expect(anchorDispatchDue(runAt, kst('2026-10-31T10:30:00'))).toBe(true);
    expect(anchorDispatchDue(runAt, kst('2026-10-30T22:00:00'))).toBe(false);
  });
});

describe('안내 쓰기 한 꼴(§2-8)', () => {
  it('시도 잡기 → 적재 → 기록 · 잡지 못하면 적재 0 · 적재 실패 · 오류 = 기록 0', async () => {
    const order: string[] = [];
    const steps = (claim: boolean, enqueue: boolean | 'throw') => ({
      claim: async () => { order.push('claim'); return claim; },
      enqueue: async () => { order.push('enqueue'); if (enqueue === 'throw') throw new Error('x'); return enqueue; },
      finalize: async () => { order.push('finalize'); return true; },
    });
    expect(await sendNoticeOnce(steps(true, true))).toBe('sent');
    expect(order).toEqual(['claim', 'enqueue', 'finalize']);
    order.length = 0;
    expect(await sendNoticeOnce(steps(false, true))).toBe('not_claimed');
    expect(order).toEqual(['claim']);
    order.length = 0;
    expect(await sendNoticeOnce(steps(true, false))).toBe('enqueue_failed');
    expect(await sendNoticeOnce(steps(true, 'throw'))).toBe('enqueue_failed');
    expect(order).not.toContain('finalize');
  });
});

describe('상한 있는 MySQL 연결(§2-8 · withBoundedMysql)', () => {
  /** 연결 n 개짜리 가짜 풀(빌린 연결이 돌아오지 않으면 다음 요청이 기다린다 = waitForConnections) */
  function fakePool(size: number, mode: 'hang' | 'ok') {
    let free = size;
    const waiters: Array<() => void> = [];
    const stats = { destroyed: 0, released: 0 };
    const give = () => {
      free--;
      return {
        query: () => (mode === 'hang' ? new Promise<any>(() => undefined) : Promise.resolve([[{ ok: 1 }], []])),
        release: () => { stats.released++; free++; waiters.shift()?.(); },
        destroy: () => { stats.destroyed++; free++; waiters.shift()?.(); },
      };
    };
    return {
      stats,
      setMode: (m: 'hang' | 'ok') => { mode = m; },
      getConnection: () => (free > 0 ? Promise.resolve(give()) : new Promise<any>((res) => waiters.push(() => res(give())))),
    };
  }
  it('끝나지 않는 실행 = 상한 뒤 던짐 · 그 연결 destroy 1 · release 0', async () => {
    const pool = fakePool(2, 'hang');
    await expect(withBoundedMysql(30, (run) => run('INSERT 1'), pool as any)).rejects.toThrow(/상한/);
    expect(pool.stats).toEqual({ destroyed: 1, released: 0 });
  });
  it('정상 = rows · release 1', async () => {
    const pool = fakePool(2, 'ok');
    expect(await withBoundedMysql(1000, (run) => run('SELECT 1'), pool as any)).toEqual([{ ok: 1 }]);
    expect(pool.stats).toEqual({ destroyed: 0, released: 1 });
  });
  it('연결 10개짜리 풀에서 멈춘 안내 12번 뒤에도 다른 요청이 연결을 받는다', async () => {
    const pool = fakePool(10, 'hang');
    for (let i = 0; i < 12; i++) await withBoundedMysql(10, (run) => run('INSERT'), pool as any).catch(() => undefined);
    pool.setMode('ok');
    expect(await withBoundedMysql(1000, (run) => run('SELECT 1'), pool as any)).toEqual([{ ok: 1 }]);
  });
  it('연결이 상한 안에 안 오면 던지고 · 늦게 온 연결은 받자마자 destroy', async () => {
    let late: (c: any) => void = () => undefined;
    const destroy = vi.fn();
    const pool = { getConnection: () => new Promise<any>((res) => { late = res; }) };
    await expect(withBoundedMysql(10, (run) => run('INSERT'), pool as any)).rejects.toThrow(/연결 받기/);
    late({ query: vi.fn(), release: vi.fn(), destroy });
    await new Promise((r) => setTimeout(r, 0));
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});

describe('소스 계약', () => {
  it('실행기 = 보류 관문 → 재검사 전 관문 → 발송 시간 판정 한 번(창 밖 = 바로 끝) → 변이 고르기 → 발송 표식(★ 1102 그날 기록 관문 0)', () => {
    const ex = read('journey-executor.ts');
    // ★ 1102 묶음 발송 — 관문 = 칸마다 한 번(processMessageBatch) · 발송 창 = 판정 함수 하나(sendWindowState · I7) · 단위마다 다시(창 · 보류 · R30)
    const held = ex.indexOf('if (gate.rows[0]?.held && isTextChannel) {');
    const pending = ex.indexOf('if (snap.pendingSnapshotAt && isTextChannel) {');
    const hours = ex.indexOf('const win = sendWindowStateFor(new Date(), isNightExemptStep(step));');
    expect(held).toBeGreaterThan(-1);
    expect(held).toBeLessThan(ex.indexOf('if (snap.snapshotReadFailed && isTextChannel) {'));
    expect(pending).toBeGreaterThan(held);
    expect(hours).toBeGreaterThan(pending);
    // 발송 창 판정 = sendWindowStateFor 한 함수(send-time-util · ★ 2026-11-02 CT-J7 · 시작 = 지금 · 끝 = 지금 + 여유 · 다음 창 = 같은 기준 시각)
    const util = read('send-time-util.ts');
    const sw = util.slice(util.indexOf('export function sendWindowStateFor('), util.indexOf('export function sendableAt('));
    expect(sw.match(/isWithinSendHours\(/g)).toHaveLength(2);
    expect(sw).toContain('const t = new Date(now.getTime() + NIGHT_AD_LOAD_LEAD_MS);');
    expect(sw).toContain('return { open: false, next: nextSendWindowStart(t) };');
    const mb = ex.slice(ex.indexOf('async function processMessageBatch('), ex.indexOf('async function applyRowOutcomes('));
    expect(mb.match(/isWithinSendHours\(/g)).toBeNull();
    expect(hours).toBeLessThan(ex.indexOf('const variants = await listJourneyStepVariants(step.id);'));
    expect(ex).toContain("${stepHeldSql('$2::uuid', '$3::uuid')} AS held");
    expect(ex).toContain('[snap.pendingSnapshotAt, head.journey_id, step.id]');
    expect(ex).not.toMatch(/checked_today|pretestHoldUntil|trackGateHold|pretestDoneSql/);
  });
  it('보류 판정 조각을 부르는 곳 = 실행기 관문(옛 「그날 마침」 조각 없음)', () => {
    expect(read('journey-pretest-notifier.ts')).not.toContain('export function pretestDoneSql(');
  });
  it('날짜 기준 = 판정 함수 · 앞보기 창 상수 · 옛 「now < runAt」 0', () => {
    const a = read('journey-anchor-scheduler.ts');
    expect(a).toContain('if (!anchorDispatchDue(runAt, now)) continue;');
    // ★ 2026-12-01 C170 A — 판정 함수 · 앞보기 창 상수 = 일정 CT(journey-schedule.ts) · 알림기는 다시 내보내기만
    const sc = read('journey-schedule.ts');
    expect(sc).toContain('export const PRETEST_LEAD_HOURS = 2;');
    expect(sc).toContain('return now.getTime() >= runAt.getTime() - PRETEST_LEAD_HOURS * 60 * 60 * 1000;');
    expect(read('journey-pretest-notifier.ts')).toContain("import { PRETEST_LEAD_HOURS } from './journey-schedule';");
    expect(a).not.toContain('if (now.getTime() < runAt.getTime()) continue;');
  });
  it('결과 안내 = 동기화 워커는 CT 만 부른다 · 실행 완료 후보 0', () => {
    const w = read('campaign-sync-worker.ts');
    expect(w).toContain('await notifyJourneyStepResults();');
    // Codex 구현 1R ③ — 사이클마다(대상 회사 0 의 조기 종료 · 오류와 무관) = finally 안 · _running 해제 앞
    const fin = w.indexOf('} finally {', w.indexOf("log('대상 회사 0개 → 종료');"));
    expect(w.indexOf('await notifyJourneyStepResults();')).toBeGreaterThan(fin);
    expect(w.indexOf('await notifyJourneyStepResults();')).toBeLessThan(w.indexOf('_running = false;', fin));
    expect(w).not.toMatch(/notifyJourneyResultsToManagers|result_notified_at|e\.status = 'completed'/);
    const r = read('journey-result-notice.ts');
    expect(r).not.toMatch(/status = 'completed'/);
    expect(r).toContain("EXISTS (SELECT 1 ${dueExecutionsSql('jsc.journey_id', 'jsc.step_id', 'jsc.send_date')}) AS still_due");
    // Codex 구현 2R ② — 후보 SQL 은 판정을 베끼지 않는다(판정 = decideResultNotice 한 곳 · 진행 중 실행 조각은 SELECT 칸 하나뿐 · 시각 거름 0)
    expect(r.match(/dueExecutionsSql\(/g)).toHaveLength(1);
    expect(r).not.toMatch(/AT TIME ZONE 'Asia\/Seoul'\) >= \$|result_notice_at IS NULL/);
  });
  it('문안 수정의 기록 지우기 = 스냅숏과 같은 트랜잭션(run)', () => {
    // ★ 2026-11-01 B1-3 — 칸 갱신 몸통이 applyStepPatchInLock(run 을 받는다)으로 옮겨 감 · 잠금 · 트랜잭션은 부르는 쪽 withJourneyValidationReset 하나
    const jb = read('journey-builder.ts');
    const fn = jb.slice(jb.indexOf('export async function applyStepPatchInLock('));
    const at = fn.indexOf('await createStepSnapshot(companyId, journeyId, stepId, run);');
    expect(at).toBeGreaterThan(-1);
    expect(fn.indexOf('await run(`DELETE FROM journey_pretest_schedules WHERE journey_id = $1::uuid AND step_id = $2::uuid`, [journeyId, stepId]);')).toBeGreaterThan(at);
    // ★ 2026-11-02 — 잠금 안 콜백(A/B 칸 관문 · 몸통 · 보낼 글 판정 · 설계서 3-16 · 3-3 ③)이 같은 트랜잭션 하나
    expect(jb).toContain('(await withJourneyValidationReset(companyId, journeyId, async (run, journey) => {');
    expect(jb).toContain('    const out = await applyStepPatchInLock(run, journey, companyId, journeyId, stepId, patch);\n');
  });
  it('화면 문구 = 실제 시점 · 채널별 머리 · 옛 약속 0 · 모델명 · native dialog · 줄표 0', () => {
    const fe = (...p: string[]) => fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', 'frontend', 'src', ...p), 'utf8');
    const toggle = fe('components', 'journey', 'JourneyStepNotifyToggle.tsx');
    const act = fe('components', 'journey', 'JourneyActivationConfirmModal.tsx');
    const edit = fe('components', 'journey', 'JourneyMessageEditModal.tsx');
    expect(toggle).toContain('담당자 알림(보낸 결과)');
    expect(toggle).not.toContain('보내기 전 · 보낸 결과');
    expect(toggle).toContain('스팸 검사는 문안을 고칠 때와 일주일에 한 번 해요. 걸리면 이 칸만 잠시 멈추고 바로 알려 드려요.');
    expect(toggle).not.toContain('10~20분');
    expect(toggle).toContain('isStepNotifyOn(null, stepOrder, firstMessageOrder, lastMessageOrder)');
    expect(toggle).not.toContain('보내기 2시간 전 · 보낸 결과');
    expect(act).not.toContain('보내기 2시간 전에는 담당자에게 확인 문자를 보내요.');
    expect(act).toContain('그 밖에는 일주일에 한 번 다시 검사해요. 검사에 걸리면 그 칸만 잠시 멈추고 바로 알려 드려요(여정은 멈추지 않아요).');
    expect(act).not.toContain('10~20분');
    expect(edit).not.toContain('2시간 이내로 예정된 발송에는');
    for (const src of [toggle, act, edit]) {
      const strings = [...src.matchAll(/['"`]([^'"`\n]*[가-힣][^'"`\n]*)['"`]/g)].map((m) => m[1]).join('\n');
      expect(strings).not.toMatch(/Opus|Sonnet|Haiku|GPT|Claude|Anthropic/);
      expect(src).not.toMatch(/\b(window\.)?(alert|confirm|prompt)\(/);
    }
    for (const line of toggle.split('\n').filter((l) => /바로 보내는 칸|보낸 결과는|기본은 첫 메시지/.test(l))) expect(line).not.toContain('—');
  });
});
