// replaces: none
/**
 * C189 다시 켤 때 「지금 보내기 / 정한 시각에 보내기」 계약 시험(★ 2026-12-16 · 설계서 docs/2026-12-16-journey-resume-timing-design.md §7 T1 ~ T5)
 *
 * 손으로 정한 기대(독립 출처 = 설계서 문장):
 *   T1 켜기 관문 호출 전수가 보낼 때 값을 넘긴다(멈춘 여정을 켜지 않는 자리 = 초안 · 켜진 원본만 = 호출 인자에 draftOnly · requireActiveSource)
 *   T2 화면의 켜기 요청 전수가 보낼 때 값을 싣는다 · 「지금 / 정한 시각」 글자는 두 단추 부품에만
 *   T3 미리보기 · 정한 시각 지키기 · 되살리기 · 지난 날 끝냄이 같은 조건 조각을 쓴다 · 다음 칸 = current_step_order + 1
 *   T4 순수 함수(값 읽기 · 합치기 · 첫 문자 시각)
 *   T5 보정 기준 시각 = 켜는 문장의 activated_clock
 *   T6 (구현 1R #4) 실행기의 next_run_at 쓰기 전수 = 미루는 문장은 계획 보관 · 계획을 정하는 문장은 보관 지움 · 정한 시각 = 보관한 계획
 *   T7 (구현 1R #5) 보낼 때를 읽는 주소 = /v2 만 · 옛 주소 · Team 다리 = now · 화면 = /v2
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import {
  applyResumeAdjustments, parseResumeTiming, firstSendAtOf, mergeResumeOutcomes, resumeAnswer,
  resumeOverdueCond, resumeKeepClockExpr, resumeRevivableCond, resumeStaleAnchorCond,
  RESUME_KEEP_CLOCK_SQL, RESUME_REVIVE_SQL, RESUME_STALE_ANCHOR_SQL, RESUME_CURSOR_SQL,
  PLANNED_RUN_REASON, dropErrorLogReasonsSql,
} from '../journey-resume';
import { UserFacingError } from '../http-error';
import { MANUAL_PAUSE_REASON } from '../journey-pause-reason';

const BE = path.join(__dirname, '..', '..');
const FE = path.join(BE, '..', '..', 'frontend', 'src');
const read = (p: string) => fs.readFileSync(p, 'utf-8');
function files(dir: string, re: RegExp): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'node_modules') out.push(...files(p, re)); }
    else if (re.test(e.name)) out.push(p);
  }
  return out;
}
/** 여는 괄호 위치부터 짝이 맞는 닫는 괄호까지(글자열 안 괄호는 이 시험 대상 호출에 없다) */
function callText(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') { depth--; if (depth === 0) return src.slice(open, i + 1); }
  }
  return src.slice(open);
}

describe('T1 켜기 관문 호출 전수 = 보낼 때 값을 넘긴다', () => {
  it('backend src 의 activateJourneyGuarded( 호출마다 resumeTiming · 아니면 멈춘 여정을 켜지 않는 자리(draftOnly · requireActiveSource)', () => {
    const sites: string[] = [];
    for (const f of files(BE, /\.ts$/)) {
      const src = read(f);
      let i = src.indexOf('activateJourneyGuarded(');
      while (i >= 0) {
        const lineHead = src.slice(src.lastIndexOf('\n', i) + 1, i).trim();
        if (!/function\s+$/.test(src.slice(Math.max(0, i - 20), i)) && !/^(\*|\/\/)/.test(lineHead)) {
          const call = callText(src, i + 'activateJourneyGuarded'.length);
          const rel = path.relative(BE, f).replace(/\\/g, '/');
          sites.push(rel);
          expect(/resumeTiming/.test(call) || /draftOnly|requireActiveSource/.test(call), `${rel} 호출에 보낼 때 값이 없다: ${call.slice(0, 160)}`).toBe(true);
        }
        i = src.indexOf('activateJourneyGuarded(', i + 1);
      }
    }
    // 뽑기가 살아 있다(라우트 · 계보 옛 판 · 모두 켜기 · 새 모양 켜기)
    expect(sites.sort()).toEqual(['routes/ai.ts', 'utils/journey-activation.ts', 'utils/journey-activation.ts', 'utils/journey-reshape.ts']);
  });
  it('계보 옛 판은 본판이 실제로 쓴 값으로 켠다(옛 판에 ask 를 넘기지 않는다)', () => {
    const a = read(path.join(BE, 'utils', 'journey-activation.ts'));
    const fn = a.slice(a.indexOf('export async function resumeLineageSiblings('), a.indexOf('export const MAX_BATCH_ACTIVATION'));
    expect(fn).toMatch(/timing: 'now' \| 'scheduled'/);
    expect(fn).toContain('resumeTiming: timing');
  });
});

describe('T2 화면의 켜기 요청 전수 = 보낼 때 값', () => {
  const fe = files(FE, /\.(ts|tsx)$/);
  it('/activate · /journeys-activate-batch 로 보내는 몸마다 resumeTiming', () => {
    const sites: string[] = [];
    for (const f of fe) {
      const src = read(f);
      for (const m of src.matchAll(/(\/activate\/v2`|journeys-activate-batch\/v2')/g)) {
        const rel = path.relative(FE, f).replace(/\\/g, '/');
        sites.push(rel);
        const tail = src.slice(m.index!, m.index! + 900);
        const body = tail.slice(0, tail.search(/\)\s*;/) + 1);
        expect(body, `${rel} 켜기 몸에 resumeTiming 이 없다`).toMatch(/resumeTiming/);
      }
    }
    expect(sites.sort()).toEqual(['components/journey/JourneyActivationConfirmModal.tsx', 'components/journey/map/BatchActivateModal.tsx', 'components/journey/workspace/useJourneyActions.tsx']);
  });
  it("'now' · 'scheduled' 글자는 두 단추 부품에만 · 세 창은 받은 값 · 아니면 'ask'", () => {
    for (const rel of ['components/journey/JourneyActivationConfirmModal.tsx', 'components/journey/map/BatchActivateModal.tsx', 'components/journey/workspace/useJourneyActions.tsx']) {
      const src = read(path.join(FE, rel));
      expect(src, rel).not.toMatch(/'now'|'scheduled'/);
      expect(src, rel).toContain("'ask'");
    }
    const choice = read(path.join(FE, 'components', 'journey', 'ResumeTimingChoice.tsx'));
    expect(choice).toContain("onPick('now')");
    expect(choice).toContain("onPick('scheduled')");
  });
});

describe('T3 같은 조건 조각', () => {
  it('때가 지난 조건 = 다음 칸(current_step_order + 1) · 끝 칸 · 사건 기다리기 제외 · 기준 시각 미만', () => {
    const c = resumeOverdueCond('$2');
    expect(c).toContain('s.step_order = e.current_step_order + 1');
    expect(c).toContain("s.step_type <> 'end'");
    expect(c).toContain("NOT (s.step_type = 'wait' AND NULLIF(btrim(s.wait_event_name), '') IS NOT NULL)");
    expect(c).toContain('e.next_run_at < $2::timestamptz');
  });
  it('정한 시각 지키기 = 진행 중 · 같은 조건 · 같은 식 · 기준 = $2', () => {
    expect(RESUME_KEEP_CLOCK_SQL).toContain(`SET next_run_at = ${resumeKeepClockExpr('$2')}`);
    expect(RESUME_KEEP_CLOCK_SQL).toContain(`e.status = 'active' AND ${resumeOverdueCond('$2')}`);
    expect(resumeKeepClockExpr('$2')).toContain("WHEN 6 THEN 2 WHEN 7 THEN 1");
    expect(resumeKeepClockExpr('$2')).toContain("= 'next_business_day'");
  });
  it('되살리기 · 지난 날 끝냄 = 조각 그대로(옛 문장 글자 불변)', () => {
    expect(RESUME_REVIVE_SQL).toContain(resumeRevivableCond('$2'));
    expect(RESUME_STALE_ANCHOR_SQL).toContain(resumeStaleAnchorCond(''));
  });
  it('미리보기 셈(resumeStats) = 같은 조각 · 같은 식 · 되살릴 실행 · 날짜 기준 지난 날', () => {
    const r = read(path.join(BE, 'utils', 'journey-resume.ts'));
    const fn = r.slice(r.indexOf('export async function resumeStats('), r.indexOf('export interface ResumeOutcome'));
    expect(fn).toContain("${resumeOverdueCond('$2')}");
    expect(fn).toContain("${resumeKeepClockExpr('$2')}");
    expect(fn).toContain("${resumeRevivableCond('$3')}");
    expect(fn).toContain("${resumeStaleAnchorCond('e.')}");
    expect(fn).toContain("${EVENT_WAIT_STEP}");
  });
});

describe('T4 순수 함수', () => {
  it('parseResumeTiming: 없음 = now · 세 값 그대로 · 그 밖 = 400', () => {
    expect(parseResumeTiming(undefined)).toBe('now');
    expect(parseResumeTiming(null)).toBe('now');
    for (const v of ['now', 'scheduled', 'ask'] as const) expect(parseResumeTiming(v)).toBe(v);
    for (const v of ['', 'later', 1, true, {}]) {
      try { parseResumeTiming(v); throw new Error('던지지 않음'); }
      catch (e: any) { expect(e).toBeInstanceOf(UserFacingError); expect(e.status).toBe(400); expect(e.code).toBe('RESUME_TIMING_INVALID'); }
    }
  });
  it('firstSendAtOf: 메시지만 = 그 값 · 같거나 메시지가 이름 = 메시지 · 기다리기가 더 이름 = null · 메시지 없음 = null', () => {
    const m = '2026-12-17T01:00:00.000Z';
    expect(firstSendAtOf(m, null)).toBe(m);
    expect(firstSendAtOf(m, m)).toBe(m);
    expect(firstSendAtOf(m, '2026-12-17T02:00:00.000Z')).toBe(m);
    expect(firstSendAtOf(m, '2026-12-17T00:00:00.000Z')).toBeNull();
    expect(firstSendAtOf(null, '2026-12-17T00:00:00.000Z')).toBeNull();
    expect(firstSendAtOf(null, null)).toBeNull();
  });
  it('mergeResumeOutcomes + resumeAnswer: 합 · 원값 각각 최솟값 · 날짜는 합친 뒤 한 번', () => {
    const main = { timing: 'scheduled' as const, kept: 3, msgMin: '2026-12-17T01:00:00.000Z', otherMin: null };
    const olderEarlyWait = { timing: 'scheduled' as const, kept: 2, msgMin: null, otherMin: '2026-12-17T00:00:00.000Z' };
    const olderLateWait = { timing: 'scheduled' as const, kept: 1, msgMin: null, otherMin: '2026-12-17T02:00:00.000Z' };
    expect(resumeAnswer(mergeResumeOutcomes([main, olderEarlyWait]), 0)).toEqual({ timing: 'scheduled', kept: 5, firstSendAt: null, olderFailed: 0 });
    expect(resumeAnswer(mergeResumeOutcomes([main, olderLateWait]), 1)).toEqual({ timing: 'scheduled', kept: 4, firstSendAt: '2026-12-17T01:00:00.000Z', olderFailed: 1 });
    expect(mergeResumeOutcomes([main, { timing: 'scheduled', kept: 0, msgMin: '2026-12-17T00:30:00.000Z', otherMin: null }]).msgMin).toBe('2026-12-17T00:30:00.000Z');
    expect(resumeAnswer(mergeResumeOutcomes([undefined]), 0)).toEqual({ timing: 'now', kept: 0, firstSendAt: null, olderFailed: 0 });
  });
});

describe('applyResumeAdjustments 다섯째 인자', () => {
  const rec = (statsOverdue = 0) => {
    const calls: Array<{ text: string; params: any[] }> = [];
    return {
      calls,
      run: { query: async (text: string, params: any[] = []) => {
        calls.push({ text, params });
        if (text.includes('AS overdue')) return { rows: [{ overdue: statsOverdue, stale_end: 0, event_wait: 0, msg_min: null, other_min: null }] };
        if (text === RESUME_KEEP_CLOCK_SQL) return { rows: [{ at: new Date('2026-12-17T01:00:00Z'), next_type: 'message' }, { at: new Date('2026-12-17T00:00:00Z'), next_type: 'wait' }] };
        return { rows: [{ id: 'x' }] };
      } },
    };
  };
  const PAUSED = { status: 'paused', pausedRaw: null, startKind: 'event', pauseReason: MANUAL_PAUSE_REASON };
  it('scheduled = 되살리기 → 정한 시각 지키기($2 = 켜는 문장 시각) → 커서 · 원값 둘', async () => {
    const { calls, run } = rec();
    const r = await applyResumeAdjustments(run, 'J', PAUSED, 'A', { timing: 'scheduled', activatedClock: 'C' });
    expect(calls.map((c) => c.text)).toEqual([RESUME_REVIVE_SQL, RESUME_KEEP_CLOCK_SQL, RESUME_CURSOR_SQL]);
    expect(calls[1].params).toEqual(['J', 'C']);
    expect(calls[2].params).toEqual(['J', 'A']);
    expect(r.outcome).toEqual({ timing: 'scheduled', kept: 2, msgMin: '2026-12-17T01:00:00.000Z', otherMin: '2026-12-17T00:00:00.000Z' });
  });
  it('단발 여정에 scheduled = now(날짜 기준 = 지난 날 끝냄 · 한 번 보내기 = 그대로)', async () => {
    for (const startKind of ['date_anchor', 'one_shot']) {
      const { calls, run } = rec();
      const r = await applyResumeAdjustments(run, 'J', { ...PAUSED, startKind }, 'A', { timing: 'scheduled', activatedClock: 'C' });
      expect(calls.map((c) => c.text)).not.toContain(RESUME_KEEP_CLOCK_SQL);
      expect(r.outcome?.timing).toBe('now');
    }
  });
  it("ask · 고를 것 있음 = 셈만 하고 쓰기 0 · needsChoice(본판 + 옛 판 한 집합)", async () => {
    const { calls, run } = rec(3);
    const r = await applyResumeAdjustments(run, 'J', PAUSED, 'A', { timing: 'ask', activatedClock: 'C', siblingIds: ['O'] });
    expect(calls).toHaveLength(1);
    expect(calls[0].params[0]).toEqual(['J', 'O']);
    expect(calls[0].params[1]).toBe('C');
    expect(r.needsChoice?.overdue).toBe(3);
  });
  it('ask · 고를 것 0 = now 로 이어 간다 · 단발 = 셈 없이 now', async () => {
    const a = rec(0);
    const r = await applyResumeAdjustments(a.run, 'J', PAUSED, 'A', { timing: 'ask', activatedClock: 'C' });
    expect(a.calls.map((c) => c.text).slice(1)).toEqual([RESUME_REVIVE_SQL, RESUME_CURSOR_SQL]);
    expect(r.outcome?.timing).toBe('now');
    const b = rec(5);
    const s = await applyResumeAdjustments(b.run, 'J', { ...PAUSED, startKind: 'one_shot' }, 'A', { timing: 'ask', activatedClock: 'C' });
    expect(b.calls.map((c) => c.text)).toEqual([RESUME_REVIVE_SQL, RESUME_CURSOR_SQL]);
    expect(s.needsChoice).toBeUndefined();
  });
});

describe('T5 보정 기준 시각 = 켜는 문장의 activated_clock', () => {
  it('activateJourney 의 applyResumeAdjustments 호출이 activatedClock 에 activated_clock 을 넘긴다 · ask 되돌림 = 같은 트랜잭션 ROLLBACK', () => {
    const b = read(path.join(BE, 'utils', 'journey-builder.ts'));
    const fn = b.slice(b.indexOf('export async function activateJourney('), b.indexOf('async function createJourneyStepSnapshots'));
    const call = callText(fn, fn.indexOf('await applyResumeAdjustments(') + 'await applyResumeAdjustments'.length);
    expect(call).toContain('activatedClock: r.rows[0].activated_clock');
    expect(call).toContain('timing: opts.resumeTiming');
    const after = fn.slice(fn.indexOf('await applyResumeAdjustments('));
    expect(after.indexOf('adj.needsChoice')).toBeGreaterThan(-1);
    expect(after.indexOf("await actClient.query('ROLLBACK')")).toBeGreaterThan(after.indexOf('adj.needsChoice'));
    expect(after.indexOf("await actClient.query('ROLLBACK')")).toBeLessThan(after.indexOf('CLOSE_OTHER_VERSIONS_ENTRY_SQL'));
  });
});

describe('T6 실행기 next_run_at 쓰기 전수 = 계획 보관 규칙(구현 1R #4)', () => {
  const ex = read(path.join(BE, 'utils', 'journey-executor.ts'));
  /** `UPDATE journey_executions 로 시작하는 문장 글자(다음 백틱까지 · 안의 ${...} 는 백틱이 없다) */
  const stmts = ex.split('`UPDATE journey_executions').slice(1).map((s) => s.slice(0, s.indexOf('`')));
  const writes = stmts.filter((s) => /next_run_at\s*=/.test(s));
  it('next_run_at 을 쓰는 문장마다 = 칸을 정하면(current_step_order =) 보관 지움 · 아니면(미룸) 보관', () => {
    expect(writes.length).toBe(7);   // 뽑기가 살아 있다(발송 창 · 미룸 · 적재 실패 재시도 · 결과 불명 · 조건 오류 · 칸 넘김 · 분기)
    for (const s of writes) {
      if (/current_step_order\s*=/.test(s)) expect(s, s.slice(0, 160)).toContain('dropErrorLogReasonsSql(');
      else expect(s, s.slice(0, 160)).toContain("keepPlannedRunSql('e')");
    }
    expect(writes.filter((s) => s.includes('dropErrorLogReasonsSql(')).length).toBe(2);
  });
  it('칸 넘김 = 적재 시도 기록과 보관한 계획을 함께 지운다 · 정한 시각 지키기 = 보관 계획을 읽고 지운다', () => {
    const adv = writes.find((s) => s.includes('next_run_at = x.at'))!;
    expect(adv).toContain("dropErrorLogReasonsSql('e', ['load_attempt', PLANNED_RUN_REASON])");
    expect(PLANNED_RUN_REASON).toBe('planned_run');
    expect(resumeKeepClockExpr('$2')).toContain("WHERE pl.v->>'reason' = 'planned_run' ORDER BY pl.n LIMIT 1");
    expect(resumeKeepClockExpr('$2')).toContain("(pl.v->>'run_at')::timestamptz");
    expect(RESUME_KEEP_CLOCK_SQL).toContain(`error_log = ${dropErrorLogReasonsSql('e', [PLANNED_RUN_REASON])}`);
  });
});

describe('T7 보낼 때를 읽는 주소 = /v2 만(구현 1R #5)', () => {
  it('옛 주소 · Team 다리(aiHandlers) = now 고정 · /v2 = parseResumeTiming', () => {
    const r = read(path.join(BE, 'routes', 'ai.ts'));
    expect(r).toContain("router.post('/operator/journeys/:id/activate', aiHandlers.journeyActivate = journeyActivateWith(() => 'now'));");
    expect(r).toContain("router.post('/operator/journeys/:id/activate/v2', journeyActivateWith((req) => parseResumeTiming((req.body as any)?.resumeTiming)));");
    expect(r).toContain("router.post('/operator/journeys-activate-batch', journeysActivateBatchWith(() => 'now'));");
    expect(r).toContain("router.post('/operator/journeys-activate-batch/v2', journeysActivateBatchWith((req) => parseResumeTiming((req.body || {}).resumeTiming)));");
    expect((r.match(/parseResumeTiming\(/g) || []).length).toBe(2);   // 읽는 자리 = /v2 둘뿐
  });
  it('화면 켜기 요청에 옛 주소가 남지 않는다', () => {
    for (const f of files(FE, /\.(ts|tsx)$/)) {
      const src = read(f);
      expect(/\/activate`|journeys-activate-batch'/.test(src), path.relative(FE, f)).toBe(false);
    }
  });
});

describe('T8 하나씩 켜기 알림 = 옛 판 실패를 덧붙인다(구현 1R #6)', () => {
  it('하나씩 켜는 두 창의 성공 알림이 withOlderFailedLine(…, 답 resume) 로 감싼다 · 받는 분 넣는 중 갈래 포함', () => {
    for (const rel of ['components/journey/workspace/useJourneyActions.tsx', 'components/journey/JourneyActivationConfirmModal.tsx']) {
      const src = read(path.join(FE, rel));
      const at = src.indexOf('toast.success(withOlderFailedLine(');
      expect(at, rel).toBeGreaterThan(-1);
      const call = callText(src, at + 'toast.success(withOlderFailedLine'.length);
      expect(call, rel).toContain('dispatchPending');
      expect(call, rel).toMatch(/, (d|data)\.resume\)$/);
    }
    const copy = read(path.join(FE, 'utils', 'journey-credit-copy.ts'));
    expect(copy).toContain('const older = resumeOlderFailedLine(Number(r?.olderFailed) || 0);');
  });
});