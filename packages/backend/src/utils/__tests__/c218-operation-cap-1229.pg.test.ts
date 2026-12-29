// replaces: none
/**
 * ★ 2026-12-29 C218 — 여정 · 자동 마케팅 실행 크레딧 = 하나당 한 달(한국 시간) 최대 100 · 실 PostgreSQL 판
 *   (설계서 docs/2026-12-29-c218-operation-credit-monthly-cap-design.md · Harold 1229 「하나당 월 최대 100, 개수 제한 없음」)
 * 기대값 = 손 계산: 하루(회차) 10 × 10 = 100 → 그 달 나머지는 0 · 다음 달은 다시 10.
 * 시각 = JS Date 만 고정(원장 줄 시각은 판정 시각을 따른다).
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { randomUUID } from 'crypto';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';

vi.mock('../system-alert', () => ({ sendSystemAlert: vi.fn(async () => 0), alertPassFailures: vi.fn(async () => 0) }));

import { deductCreditOutcome, operationCapReached } from '../ai-credit';
import { releaseOneSendCharge, releaseUnsentSendCharges } from '../ai-credit-release';
import { OPERATOR_SEND_UNSENT_SQL } from '../ai-credit-ledger';
import { reserveJourneyOperationCredit } from '../journey-executor';
import { journeyCreditForecast } from '../journey-credit-forecast';

const PLAN = randomUUID();
beforeAll(async () => {
  await pool.query(ledgerBlockSql('C90-DDL-1'));
  await insertMinimalRow(pool, 'plans', { id: PLAN, plan_code: 'C218', plan_name: 'C218', monthly_price: 1000000, ai_credits_per_month: 2400, is_active: true });
});
afterEach(() => { vi.useRealTimers(); });

const at = (iso: string): Date => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
  return new Date(iso);
};
const kst = (month: string, day: number, hm = '10:00') => `${month}-${String(day).padStart(2, '0')}T${hm}:00+09:00`;

async function company(base = 2400): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'companies', { id, plan_id: PLAN, billing_type: 'postpaid', ai_credits_base_remaining: base, ai_credits_purchased: 0, ai_credits_reset_at: '2026-12-01 00:00:00+09' });
  return id;
}
const left = async (co: string) => Number((await pool.query(`SELECT ai_credits_base_remaining + ai_credits_purchased AS n FROM companies WHERE id = $1`, [co])).rows[0].n);
const paid = async (co: string, source: string) => (await pool.query(
  `SELECT idempotency_key AS k, amount FROM ai_credit_transactions WHERE company_id = $1 AND source = $2 AND type = 'deduct' ORDER BY seq`, [co, source],
)).rows;

const journeyDay = async (co: string, root: string, iso: string) => reserveJourneyOperationCredit({ company_id: co, journey_id: root, lineage_root: root }, at(iso));

async function operator(co: string): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'continuous_operators', { id, company_id: co, name: 'C218', objective: 'x' });
  return id;
}
/**
 * 자동 마케팅 한 회차(제안 하나 · 보내기 직전 차감 한 번) — 운영 순서 그대로: 시도 표식(sending + 적재 묶음) → 차감 → 캠페인
 *   ends = 캠페인이 어떻게 됐나(sent 보냄 · failed 활성화 실패로 남음 · none 만들지 못함 = 검토로 돌아감) / proposal = 다시 승인한 제안
 */
async function round(co: string, op: string, iso: string, ends: 'sent' | 'failed' | 'none' = 'sent', proposal = ''): Promise<{ outcome: string; key: string; proposal: string }> {
  const id = proposal || randomUUID();
  const staging = randomUUID();
  if (!proposal) await insertMinimalRow(pool, 'operator_proposals', { id, operator_id: op, company_id: co, proposal_json: '{}' });
  await pool.query(`UPDATE operator_proposals SET status = 'sending', proposal_json = jsonb_build_object('meta', jsonb_build_object('sendStagingId', $2::text)) WHERE id = $1`, [id, staging]);
  const now = at(iso);
  const key = `continuous-operator-send:${id}:${staging}`;
  const outcome = await deductCreditOutcome({ companyId: co, cost: 10, source: 'continuous-operator-send', idempotencyKey: key, throwOnInsufficient: true, capUnit: { id: op, at: now } });
  if (ends !== 'none') await insertMinimalRow(pool, 'campaigns', { id: randomUUID(), company_id: co, staging_id: staging, status: ends === 'sent' ? 'completed' : 'failed' });
  await pool.query(`UPDATE operator_proposals SET status = $2 WHERE id = $1`, [id, ends === 'sent' ? 'sent' : 'admin_review']);
  return { key, outcome, proposal: id };
}
/** 되돌림 작업자의 후보 고르기 + 환불(운영과 같은 조건 · 기다리는 시간만 뺌) */
const releasePass = async () => (await releaseUnsentSendCharges({
  source: 'continuous-operator-send', pass: `test-${randomUUID()}`, keyLike: 'continuous-operator-send:%:%', lookbackDays: 36500, limit: 500,
  notSentSql: OPERATOR_SEND_UNSENT_SQL, reason: 'x',
})).released;

describe('여정 = 보내는 날마다 10 · 한 달 최대 100', () => {
  it('열흘은 10씩 · 열하루째부터 그 달은 0(보내기는 된다) · 다음 달은 다시 10', async () => {
    const co = await company();
    const j = randomUUID();
    for (let d = 1; d <= 14; d++) expect(await journeyDay(co, j, kst('2026-12', d)), `12/${d}`).toBe(true);
    expect((await paid(co, 'journey-operation')).map((r) => r.k.slice(-8))).toEqual(Array.from({ length: 10 }, (_, i) => `202612${String(i + 1).padStart(2, '0')}`));
    expect(await left(co)).toBe(2300);
    expect(await journeyDay(co, j, kst('2027-01', 1, '00:10'))).toBe(true);
    expect((await paid(co, 'journey-operation')).at(-1)).toEqual({ k: `journey-operation:${j}:20270101`, amount: 10 });
  });
  it('상한을 채운 달은 잔액이 0 이어도 보낸다 · 안 채운 여정은 지금처럼 멈춘다', async () => {
    const co = await company(100);
    const full = randomUUID();
    for (let d = 1; d <= 10; d++) await journeyDay(co, full, kst('2026-12', d));
    expect(await left(co)).toBe(0);
    expect(await journeyDay(co, full, kst('2026-12', 11))).toBe(true);
    expect(await journeyDay(co, randomUUID(), kst('2026-12', 11))).toBe(false);
  });
  it('여정마다 따로 센다(한 여정이 채워도 다른 여정은 10) · 되돌린 날은 낸 것으로 세지 않는다', async () => {
    const co = await company();
    const a = randomUUID();
    const b = randomUUID();
    for (let d = 1; d <= 10; d++) await journeyDay(co, a, kst('2026-12', d));
    await journeyDay(co, b, kst('2026-12', 10));
    expect(await left(co)).toBe(2290);
    at(kst('2026-12', 11, '09:00'));
    await releaseOneSendCharge({ companyId: co, key: `journey-operation:${a}:20261210`, amount: 10, source: 'journey-operation', reason: 'x', pass: 'test' });
    expect(await left(co)).toBe(2300);
    await journeyDay(co, a, kst('2026-12', 12));   // 아홉 날만 냈다 → 열 번째 날
    await journeyDay(co, a, kst('2026-12', 13));
    expect((await paid(co, 'journey-operation')).filter((r) => r.k.includes(a)).at(-1)!.k).toBe(`journey-operation:${a}:20261212`);
    expect(await left(co)).toBe(2290);
  });
  it('마지막 자리를 두 날짜가 동시에 잡아도 100 을 넘지 않는다(회사 행 잠금 안에서 센다)', async () => {
    const co = await company();
    const j = randomUUID();
    for (let d = 1; d <= 9; d++) await journeyDay(co, j, kst('2026-12', d));
    const now = at(kst('2026-12', 20));
    const day = (tag: string) => deductCreditOutcome({ companyId: co, cost: 10, source: 'journey-operation', idempotencyKey: `journey-operation:${j}:${tag}`, capUnit: { id: j, at: now } });
    expect((await Promise.all(['20261218', '20261219', '20261220'].map(day))).sort()).toEqual(['deducted', 'not_required', 'not_required']);
    expect(await left(co)).toBe(2300);
  });
  it('지난달 몫을 늦게 받아도 그 달로 센다', async () => {
    const co = await company();
    const j = randomUUID();
    for (let d = 1; d <= 10; d++) await journeyDay(co, j, kst('2027-01', d));
    const late = await deductCreditOutcome({ companyId: co, cost: 10, source: 'journey-operation', idempotencyKey: `journey-operation:${j}:20261231`, capUnit: { id: j, at: new Date(kst('2026-12', 31, '23:50')) } });
    expect(late).toBe('deducted');
  });
});

describe('자동 마케팅 = 보내는 회차마다 10 · 한 달 최대 100', () => {
  it('열 회차는 10씩 · 열한 번째부터 0 · 다른 자동 마케팅은 따로 · 다음 달은 다시 10', async () => {
    const co = await company();
    const a = await operator(co);
    const b = await operator(co);
    const out: string[] = [];
    for (let d = 1; d <= 12; d++) out.push((await round(co, a, kst('2026-12', d))).outcome);
    expect(out).toEqual([...Array(10).fill('deducted'), 'not_required', 'not_required']);
    expect((await round(co, b, kst('2026-12', 12))).outcome).toBe('deducted');
    expect(await left(co)).toBe(2290);
    expect((await round(co, a, kst('2027-01', 1, '00:10'))).outcome).toBe('deducted');
  });
  it('못 보내 되돌린 회차는 낸 것으로 세지 않는다 · 상한을 채웠나 = 크레딧 부족 정지를 푸는 판정도 같은 값', async () => {
    const co = await company(100);
    const op = await operator(co);
    let last = '';
    for (let d = 1; d <= 10; d++) last = (await round(co, op, kst('2026-12', d))).key;
    expect(await operationCapReached(co, 'continuous-operator-send', { id: op, at: at(kst('2026-12', 11)) })).toBe(true);
    expect((await round(co, op, kst('2026-12', 11))).outcome).toBe('not_required');   // 잔액 0 이어도 보낸다
    await releaseOneSendCharge({ companyId: co, key: last, amount: 10, source: 'continuous-operator-send', reason: 'x', pass: 'test' });
    expect(await operationCapReached(co, 'continuous-operator-send', { id: op, at: new Date() })).toBe(false);
    expect((await round(co, op, kst('2026-12', 12))).outcome).toBe('deducted');
    expect(await operationCapReached(co, 'continuous-operator-send', { id: op, at: new Date(kst('2027-01', 2)) })).toBe(false);
  });
});

describe('못 보낸 회차를 되돌리기 전에 다시 승인(Codex 1R)', () => {
  const nine = async () => {
    const co = await company();
    const op = await operator(co);
    for (let d = 1; d <= 9; d++) await round(co, op, kst('2026-12', d));
    return { co, op };
  };
  it('캠페인을 만들지 못한 시도(돌려줄 차감) = 세지 않는다 → 재승인은 다시 걷고 되돌린 뒤 낸 합 = 100', async () => {
    const { co, op } = await nine();
    const failed = await round(co, op, kst('2026-12', 10), 'none');
    expect((await round(co, op, kst('2026-12', 10, '10:05'), 'sent', failed.proposal)).outcome).toBe('deducted');
    expect(await releasePass()).toBe(1);
    expect(await left(co)).toBe(2300);   // 열 회차를 보냈고 100 을 냈다
    expect((await round(co, op, kst('2026-12', 11))).outcome).toBe('not_required');
  });
  it('활성화 실패로 캠페인이 남은 시도(돌려주지 않는 차감) = 센다 → 재승인은 걷지 않고 낸 합 = 100(Codex 2R)', async () => {
    const { co, op } = await nine();
    const failed = await round(co, op, kst('2026-12', 10), 'failed');
    expect((await round(co, op, kst('2026-12', 10, '10:05'), 'sent', failed.proposal)).outcome).toBe('not_required');
    expect(await releasePass()).toBe(0);
    expect(await left(co)).toBe(2300);
  });
  it('되돌리기 전에 다른 회차가 나가도 같다 · 지금 보내는 중인 시도(캠페인 전)는 낸 것으로 센다', async () => {
    const { co, op } = await nine();
    await round(co, op, kst('2026-12', 10), 'none');
    const next = await round(co, op, kst('2026-12', 10, '10:05'));
    expect(next.outcome).toBe('deducted');
    await pool.query(`UPDATE operator_proposals SET status = 'sending' WHERE id = $1`, [next.proposal]);
    await pool.query(`DELETE FROM campaigns WHERE company_id = $1 AND staging_id::text = $2`, [co, next.key.split(':')[2]]);
    expect((await round(co, op, kst('2026-12', 10, '10:06'))).outcome).toBe('not_required');
  });
});

describe('한 달 예상(요금제 내림 경고)', () => {
  it('자동 마케팅 = 하나마다 최대 100(두 달에 걸친 30일이 100 을 넘어도)', async () => {
    const co = await company();
    const a = await operator(co);
    const b = await operator(co);
    for (let d = 18; d <= 27; d++) await round(co, a, kst('2026-12', d));
    for (let d = 1; d <= 5; d++) await round(co, a, kst('2027-01', d));
    for (let d = 1; d <= 3; d++) await round(co, b, kst('2027-01', d));
    const f = await journeyCreditForecast(co, at(kst('2027-01', 6)));
    expect(f.autoMarketing30).toBe(130);   // a = 150 → 100 · b = 30
    expect(f.total).toBe(130);
  });
});
