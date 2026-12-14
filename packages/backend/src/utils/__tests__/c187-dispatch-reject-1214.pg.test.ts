// replaces: none
/**
 * C187 대행발송 예약 거절 사유(실 PostgreSQL 판 · ★ 2026-12-14 · 설계서 docs/2026-12-14-c187-agency-dispatch-reject-reason-design.md §5)
 *   새 SQL = 첫 거절 판정(isFirstDispatchReject) · 마지막 시도 결과(lastDispatchAttemptOf) · 비용 추정 조회(estimatePrepaidSendCost · MMS 단가 칸 더함).
 *   새 칸 · 새 표 0(DDL 0 · agency_send_events.kind 에 CHECK 없음).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomUUID } from 'crypto';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { isFirstDispatchReject, lastDispatchAttemptOf } from '../agency-send-worker';
import { estimatePrepaidSendCost } from '../prepaid';
import { AGENCY_BALANCE_SHORT_REASON } from '../agency-send-notify';

const CO = randomUUID();
const APPROVED = '2026-12-14T03:00:00Z';
const at = (min: number) => new Date(Date.parse(APPROVED) + min * 60_000).toISOString();

const request = async () => {
  const id = randomUUID();
  await insertMinimalRow(pool, 'agency_send_requests', { id, company_id: CO, current_content: '겨울 세일 안내', original_content: '겨울 세일 안내', approved_at: APPROVED });
  return { id, approved_at: APPROVED };
};
const event = async (requestId: string, kind: string, payload: Record<string, unknown>, createdAt: string) => {
  await pool.query(
    `INSERT INTO agency_send_events (request_id, kind, payload, created_at) VALUES ($1::uuid, $2, $3::jsonb, $4::timestamptz)`,
    [requestId, kind, JSON.stringify(payload), createdAt],
  );
};

beforeAll(async () => {
  await insertMinimalRow(pool, 'companies', { id: CO });
});

describe('C187 첫 거절 판정(실 PG)', () => {
  it('이 승인 뒤 그 사유를 알린 기록이 없을 때만 처음 · 승인 전 기록 · 다른 사유 · 알리지 못한 시도(dispatch_retry 만)는 세지 않는다', async () => {
    const row = await request();
    expect(await isFirstDispatchReject(row, AGENCY_BALANCE_SHORT_REASON)).toBe(true);
    await event(row.id, 'dispatch_reject_notified', { reason: AGENCY_BALANCE_SHORT_REASON }, at(-5));                                      // 지난 승인 때 알림
    await event(row.id, 'dispatch_retry', { code: 'INSUFFICIENT_BALANCE', message: 'x' }, at(1));                                         // 사유 없는 같은 코드
    await event(row.id, 'dispatch_retry', { code: 'INSUFFICIENT_BALANCE', message: 'x', reason: AGENCY_BALANCE_SHORT_REASON }, at(2));   // 판정 · 적재 실패로 알리지 못한 시도
    await event(row.id, 'dispatch_reject_notified', { reason: '다른 사유' }, at(2));
    expect(await isFirstDispatchReject(row, AGENCY_BALANCE_SHORT_REASON)).toBe(true);
    await event(row.id, 'dispatch_reject_notified', { reason: AGENCY_BALANCE_SHORT_REASON }, at(3));
    expect(await isFirstDispatchReject(row, AGENCY_BALANCE_SHORT_REASON)).toBe(false);
    expect(await isFirstDispatchReject(row, '다른 사유')).toBe(false);
    expect(await isFirstDispatchReject({ id: row.id, approved_at: at(10) }, AGENCY_BALANCE_SHORT_REASON)).toBe(true);   // 재승인 = 다시 한 번
    expect(await isFirstDispatchReject({ id: row.id, approved_at: null }, AGENCY_BALANCE_SHORT_REASON)).toBe(false);   // 승인 시각 없음 = 전부 본다
  });
});

describe('C187 마지막 시도 결과(실 PG)', () => {
  it('시도 없음 = null · 마지막이 거절 = 그 사유 · 사유 없는 거절 = reason null · 그 뒤 다른 결과 = null · 승인 전 사건은 보지 않는다', async () => {
    const row = await request();
    await event(row.id, 'dispatch_retry', { code: 'INSUFFICIENT_BALANCE', reason: AGENCY_BALANCE_SHORT_REASON }, at(-5));
    await event(row.id, 'approved', {}, at(1));   // 결과 사건 아님
    expect(await lastDispatchAttemptOf(row)).toBeNull();

    await event(row.id, 'dispatch_retry', { code: 'INSUFFICIENT_BALANCE', message: 'x', reason: AGENCY_BALANCE_SHORT_REASON }, at(2));
    expect(await lastDispatchAttemptOf(row)).toEqual({ reason: AGENCY_BALANCE_SHORT_REASON });

    await event(row.id, 'dispatch_retry', { code: 'COMMIT_FAILED', message: 'x' }, at(3));
    expect(await lastDispatchAttemptOf(row)).toEqual({ reason: null });

    await event(row.id, 'final_test_error', { message: 'x' }, at(4));
    expect(await lastDispatchAttemptOf(row)).toBeNull();

    await event(row.id, 'dispatch_retry', { code: 'INSUFFICIENT_BALANCE', reason: AGENCY_BALANCE_SHORT_REASON }, at(5));
    await event(row.id, 'balance_short', { estimate: 1, balance: 0 }, at(6));   // 결과 사건 아님 = 마지막 거절 그대로
    expect(await lastDispatchAttemptOf(row)).toEqual({ reason: AGENCY_BALANCE_SHORT_REASON });
  });
});

describe('C187 비용 추정 조회(실 PG)', () => {
  it('선불 · 단가 칸 셋(MMS 포함)을 읽고 · 후불 · 단가 없음은 그대로 표시', async () => {
    const pre = randomUUID();
    await insertMinimalRow(pool, 'companies', { id: pre, billing_type: 'prepaid', balance: 2084583.65, unit_price_basis: 'vat_included', cost_per_sms: 9.9, cost_per_lms: 25.85, cost_per_mms: 60 });
    const lms = await estimatePrepaidSendCost(pre, 'LMS', 89354);
    expect(lms.prepaid).toBe(true);
    expect(lms.unset).toBe(false);
    expect(lms.unitPrice).toBe(25.85);
    expect(lms.balance).toBe(2084583.65);
    expect(lms.chargeCount).toBeLessThanOrEqual(89354);
    expect(typeof lms.freeUnknown).toBe('boolean');
    const mms = await estimatePrepaidSendCost(pre, 'MMS', 10);
    expect(mms.unitPrice).toBe(60);

    const post = randomUUID();
    await insertMinimalRow(pool, 'companies', { id: post, billing_type: 'postpaid', cost_per_lms: 25.85 });
    expect((await estimatePrepaidSendCost(post, 'LMS', 10)).prepaid).toBe(false);

    const none = await estimatePrepaidSendCost(randomUUID(), 'LMS', 10);   // 회사 없음
    expect(none.prepaid).toBe(false);
  });
});
