/**
 * ★2026-10-22 오류접수(서수란) — 이메일 대행 승인 뒤 취소하면 고객 발송결과에 「직접발송(실패)」로 보였다.
 *
 * 경로(실측 10/19 · 10/20 담당자 링크 취소 2건): 예약 대행 캠페인은 예약 시각까지 'scheduled' →
 *   대행 취소 = 캠페인 취소 CT queueOnly(큐만 지우고 상태는 둔다) → 예약 시각 +10분 예약 정리가 큐 0건을 'failed'로 굳혔다.
 * 처방: 아무것도 안 나갔으면 취소로 확정한다. ★ 2026-12-22 C201 D1-2 — 대행만의 확정 함수(confirmQueueOnlyCancel)를 없애고
 *   모든 취소가 정산 CT settleCancelOutcome 한 길로 간다(확정 · 환불 · 상태 보존을 한 곳이 정한다).
 *   결말의 값은 실 PG 시험 c201-cancel-one-way-1222.pg.test.ts 가 본다(대행 예약 · 즉시 대행 · 일부 나감).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const lifecycle = readFileSync(join(__dirname, '..', 'campaign-lifecycle.ts'), 'utf8');
const settle = readFileSync(join(__dirname, '..', 'cancel-settle.ts'), 'utf8');
const body = lifecycle.slice(lifecycle.indexOf('export async function cancelCampaign('), lifecycle.indexOf('// ===== 결과 동기화 ====='));

describe('대행 예약 취소의 확정 = 정산 CT 한 곳', () => {
  it('대행만의 확정 함수 · 건수 환불이 남아 있지 않다', () => {
    expect(lifecycle + settle).not.toContain('confirmQueueOnlyCancel');
    expect(body).not.toContain('prepaidRefund(');
  });

  it('정산을 부른 뒤에 대행 답을 돌려준다 · 멈춘 수 = 실제로 지운 수', () => {
    const iSettle = body.indexOf('await settleCancelOutcome({');
    const iReply = body.indexOf('if (queueOnly) {', iSettle);
    expect(iSettle).toBeGreaterThan(-1);
    expect(iReply).toBeGreaterThan(iSettle);
    expect(body.slice(iReply, body.indexOf("if (settled.outcome === 'sent')", iReply))).toContain('cancelledCount: deleted,');
  });

  it('취소 확정은 실행 행까지 함께 · 이미 취소된 캠페인은 다시 쓰지 않는다', () => {
    const fn = settle.slice(settle.indexOf("UPDATE campaigns SET status = 'cancelled',"));
    expect(fn).toContain("WHERE id = $4 AND status <> 'cancelled'");
    expect(fn).toContain("UPDATE campaign_runs SET status = 'cancelled' WHERE campaign_id = $1 AND status IN ('scheduled', 'sending')");
  });

  it('취소 함수 본문에 취소 UPDATE 를 직접 쓰지 않는다', () => {
    expect(body).not.toMatch(/UPDATE campaigns SET\s+status = 'cancelled'/);
  });
});
