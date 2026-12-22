/**
 * 발송이 시작된 캠페인의 취소 (★2026-09-26 한줄로 V2 F35 · Codex 4차 1R high A로 구조 정정)
 *
 * 15분 게이트는 "0 < 남은 분 < 15"만 막아, 예약 시각이 지난 뒤엔 취소가 통과했다. 옛 취소는 삭제 전에 센 대기 수로 환불하고
 * 결과와 무관하게 'cancelled'로 확정해, 이미 나간 발송이 청구(status='completed'만)와 정산 스위퍼(취소 제외)에서 빠졌다.
 * 1R 처방(라이브의 픽업 행 수로 사전 거절)은 ①세고 지우는 사이의 픽업 ②이력으로 넘어간 분할 발송 앞 회차를 못 막았다.
 *
 * 못 박는 것
 *   1. 사용자 사전 거절(큐를 건드리기 전) = 예약 시각이 지났고 [적재 중 · 대기를 떠난 행(라이브 비대기 + 이력)]이 있을 때.
 *   2. 상태를 바꾸는 취소는 건수 대신 "사실로 다시 정산하라"는 의무를 남긴다(삭제 전).
 *   3. 대기 삭제·잔존 0 검증 **뒤에** 공용 CT(settleCancelOutcome)가 결말을 가른다 — 나간 행이 있으면 발송 캠페인으로 넘기고 거절 응답,
 *      없으면 CT가 취소 확정 + 전체 기준 환불. 이 함수 안에 무조건 cancelled로 바꾸는 UPDATE가 남아 있으면 안 된다.
 *   4. ★ 2026-12-22 C201 D1-2 — 대행(queueOnly)도 같은 길이다. 건수 의무 · 건수 환불은 없다(지우기 전에 센 수는 사실이 아니다).
 *   5. 재시도 워커는 의무 형식을 보지 않고 같은 CT로 정산한다(배포 전 건수 의무도 같은 길 · 값 = c201-cancel-one-way-1222.pg).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const src = readFileSync(join(__dirname, '..', 'campaign-lifecycle.ts'), 'utf8');
const body = src.slice(src.indexOf('export async function cancelCampaign('), src.indexOf('// ===== 결과 동기화 ====='));
const worker = readFileSync(join(__dirname, '..', 'direct-send-worker.ts'), 'utf8');

describe('사용자 사전 거절', () => {
  it('예약 시각이 지났고 적재 중이면 적재 중단 표식보다 먼저 tooLate(거절한 취소가 워커를 멈추면 안 된다)', () => {
    const i = body.indexOf('if (!skipTimeCheck && !queueOnly && scheduledPassed && isLoadingSendPhase(camp.send_phase)) {');
    expect(i).toBeGreaterThan(-1);
    expect(body.slice(i, i + 300)).toMatch(/return \{ success: false, error: '[^']+', tooLate: true, cancelledCount: 0, refundedAmount: 0 \};/);
    expect(i).toBeLessThan(body.indexOf('refundPendingCancel: {'));
  });

  it('취소 의무는 한 형식(정산하라)으로 기존 의무를 덮고, 적재 중단 표식은 같은 UPDATE에 싣는다(워커가 표식을 보면 반드시 의무도 본다 · Codex 4차 3R · 4R)', () => {
    const w = body.slice(body.indexOf('const writeObligation = async'), body.indexOf('const notStarted ='));
    expect(w).toContain('refundPendingCancel: { mode: CANCEL_SETTLE_MODE, at: new Date().toISOString() },');
    expect(w).toContain('...(loading ? { [LOAD_CANCEL_FLAG]: true } : {}),');
    expect(w).toContain("SET send_config = COALESCE(send_config, '{}'::jsonb) || $2::jsonb");
    expect(w.match(/UPDATE campaigns/g)).toHaveLength(1);
    expect(w).toContain('if (loading) loadStopped = true;');
    // 지우기 전에 센 수를 의무에 적지 않는다
    expect(w).not.toMatch(/count|messageType/);
  });

  it('예약 시각이 지났고 대기를 떠난 행(이력 포함)이 있으면 tooLate', () => {
    const i = body.indexOf('if (!skipTimeCheck && !queueOnly && scheduledPassed) {');
    expect(i).toBeGreaterThan(-1);
    const guard = body.slice(i, body.indexOf('const markPicked = async', i));
    expect(guard).toContain('countCampaignStartedRows(companyId, camp.created_by || \'\', campaignId, cancelTables, refDates)');
    expect(guard).toMatch(/return \{ success: false, error: '[^']+', tooLate: true, cancelledCount: 0, refundedAmount: 0 \};/);
  });

  it('거절은 큐를 건드리기 전(환불 의무 기록·DELETE보다 앞)', () => {
    const iGuard = body.indexOf('if (!skipTimeCheck && !queueOnly && scheduledPassed) {');
    expect(iGuard).toBeLessThan(body.indexOf('await writeObligation(false)'));
    expect(iGuard).toBeLessThan(body.indexOf('await deleteStoppable('));
  });
});

describe('상태를 바꾸는 취소의 결말', () => {
  it('의무는 삭제 전에 남긴다 — 못 남기면 아무것도 지우지 않는다', () => {
    const iObl = body.indexOf('if (!loadStopped && !(await writeObligation(false))) return notStarted();');
    expect(iObl).toBeGreaterThan(-1);
    expect(iObl).toBeLessThan(body.indexOf('await deleteStoppable('));
  });

  it('대기 삭제·잔존 0 검증 뒤에 공용 CT가 가른다 · 나간 행이 있으면 거절 응답', () => {
    const iVerify = body.indexOf('const remaining = await countStoppable(cancelTables, campaignId);');
    const iSettle = body.indexOf('await settleCancelOutcome({');
    expect(iVerify).toBeGreaterThan(-1);
    expect(iSettle).toBeGreaterThan(iVerify);
    const after = body.slice(iSettle);
    expect(after).toMatch(/if \(settled\.outcome === 'sent'\) \{\s*return \{ success: false, error: '[^']+', tooLate: true, cancelledCount: 0, refundedAmount: 0 \};/);
    expect(after).toContain('refundedAmount: settled.refunded');
  });

  it('무조건 cancelled로 바꾸는 UPDATE가 이 함수에 남아 있지 않다(결말은 CT가 정한다)', () => {
    expect(body).not.toMatch(/UPDATE campaigns SET\s+status = 'cancelled'/);
    expect(body).not.toMatch(/UPDATE campaign_runs SET\s+status = 'cancelled'/);
  });

  it('이 함수는 돈을 직접 움직이지 않는다(대행 포함 · 환불은 정산 CT만)', () => {
    expect(body).not.toContain('prepaidRefund(');
  });
});

describe('적재 중 취소의 결말은 적재 주체(워커)가 정한다 (Codex 4차 2R high)', () => {
  it('적재 중이고 예약 시각이 지났거나 슈퍼관리자 · 대행 취소면 결말 판정 전에 위임 응답(대기 삭제·의무 승격 뒤)', () => {
    const iDefer = body.indexOf('if (loadStopped && (queueOnly || scheduledPassed || skipTimeCheck)) {');
    expect(iDefer).toBeGreaterThan(body.indexOf('const remaining = await countStoppable('));
    expect(iDefer).toBeLessThan(body.indexOf('await settleCancelOutcome({'));
    expect(body.slice(iDefer, iDefer + 400)).toContain('deferred: true');
  });

  it('워커 취소 분기: 정산 모드 의무가 있으면 상태와 무관하게 결말 CT 하나로 · 그 밖(대행·옛 의무)은 종전 전체 기준 정산 (Codex 4차 3R)', () => {
    const branch = worker.slice(worker.indexOf('if (fin.rowCount === 0) {'), worker.indexOf('// ★ 2026-07-27 (B-0727-1): 환불 미완료 표시'));
    expect(branch).toContain("send_config->'refundPendingCancel'->>'mode' AS cancel_mode");
    expect(branch).toContain('if (freshCamp?.cancel_mode === CANCEL_SETTLE_MODE) {');
    expect(branch).not.toContain("st === 'scheduled'");
    expect(branch).toContain('settleCancelOutcome({ camp: freshCamp, liveTables: companyTables, refDates })');
    expect(branch).toContain('settleCancelledLoadRefund({');
    // 대기 삭제가 결말 판정보다 먼저
    expect(branch.indexOf('deleteStoppable(')).toBeGreaterThan(-1);
    expect(branch.indexOf('deleteStoppable(')).toBeLessThan(branch.indexOf('settleCancelOutcome('));
  });
});

describe('취소 환불 재시도 워커', () => {
  // ★ Codex 4차 5R — 캠페인별 처리는 processCancelObligation로 뺐다(재시도 함수 + 처리 함수를 함께 본다)
  const fn = () => worker.slice(worker.indexOf('async function processCancelObligation('), worker.indexOf('async function retryPendingRefunds('));

  it('캠페인 단위 취소 의무 잠금 안에서 의무를 다시 읽고 처리한다 · 취소 CT의 의무 기록도 같은 잠금 (Codex 4차 5R)', () => {
    const f = fn();
    const loop = f.slice(f.indexOf('async function retryPendingCancelRefunds('));
    expect(loop).toContain('await withCancelObligationLock(cand.id, async () => {');
    const inLock = loop.slice(loop.indexOf('await withCancelObligationLock(cand.id, async () => {'));
    expect(inLock).toContain("FROM campaigns WHERE id = $1 AND send_config ? 'refundPendingCancel'");
    expect(inLock).toContain('if (isLoadingSendPhase(row.send_phase)) return;');
    expect(inLock).toContain('await processCancelObligation(row);');
    expect(body).toContain('await withCancelObligationLock(campaignId, () => query(');
  });

  it('의무 형식을 보지 않고 같은 CT로 결말을 다시 가른다 · 끝나면 해제 · 아니면 backoff', () => {
    const f = fn();
    const p = f.slice(0, f.indexOf('async function retryPendingCancelRefunds('));
    expect(p).toContain('settleCancelOutcome({ camp: row, liveTables: tables, refDates: campaignRefDates(row) })');
    expect(p).not.toMatch(/rp\.(mode|state|sms|brand)/);
    expect(p).not.toContain('prepaidRefund(');
    expect(p.indexOf("send_config - 'refundPendingCancel'")).toBeGreaterThan(p.indexOf('if (settled) {'));
    expect(p).toContain('nextAttemptAt:');
  });

  it('멈출 수 있는 행이 남아 있으면 정산하지 않는다', () => {
    const f = fn();
    const i = f.indexOf('if ((await countStoppable(tables, row.id)) > 0) return;');
    expect(i).toBeGreaterThan(-1);
    expect(i).toBeLessThan(f.indexOf('settleCancelOutcome('));
  });

  it('후보 조회가 결말 판정에 필요한 열을 함께 읽는다', () => {
    expect(fn()).toMatch(/SELECT id, company_id, created_by, status, send_channel, message_type, created_at, scheduled_at, send_phase, send_config,/);
  });

  it('적재 중 의무는(형식 무관) 후보 조회에서 한도 적용 전에 뺀다(적재 주체가 먼저 정한다 · 다른 의무를 굶기지 않는다 · Codex 4차 3R)', () => {
    const f = fn();
    const sel = f.slice(f.indexOf('const rows = await query('), f.indexOf('LIMIT 20'));
    expect(sel).toContain("AND COALESCE(send_phase, '') NOT IN (${LOADING_SEND_PHASES_SQL})");
    // 루프 안 대기 장치는 걷었다(구조로 대체)
    expect(f).not.toContain('if (isLoadingSendPhase(row.send_phase)) continue;');
  });
});
