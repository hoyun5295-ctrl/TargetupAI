// replaces: none
/**
 * ★ 2026-12-14 C188 같은 게이트웨이 고객사 V 자동 묶음 — 실 PostgreSQL 판(설계서 docs/2026-12-14-bito-console-reopen-design.md §2 B4 · §5).
 *   넣기 = 묶인 V 의 회사 하나에 · 돈 칸 = 빈 입력 값 · 두 번 돌려도 하나 · 첫 V · 회사 둘 = 0 줄
 *   그 사이 사람이 하나 묶음 = 그 그룹 0 줄 · 해제 = 지우기 + 기록 한 줄 · 해제 뒤 자동 0 · 다시 손으로 묶기 가능
 *   기록 읽은 뒤 사람이 추가하고 풂 → 자동 넣기 = 그 그룹 0 줄
 *   손으로 푼 V 가 있는 그룹 = 그룹 전체 사람 몫(그 V 를 사람이 다른 회사에 다시 넣는 중에도 새 V 자동 0)
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomUUID } from 'crypto';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { autoBindBitoAgentGroups, unbindCompanyAgentId, AGENT_ID_UNBIND_ACTION } from '../bito-sender-sync';

const A = randomUUID();
const B = randomUUID();
const tag = String(Math.floor(Math.random() * 10_000)).padStart(4, '0');
const V = (n: number) => `V7${tag}${String(n).padStart(2, '0')}`;
const REQ = { user: { userId: null }, ip: '127.0.0.1', headers: { 'user-agent': 'autobind-test' } };

const rowOf = async (v: string) => (await pool.query(
  `SELECT company_id, memo, billing_type, cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao, cost_per_brand, cost_per_brand_nonfriend
     FROM company_agent_ids WHERE agent_send_id = $1`, [v])).rows;
const bind = (company: string, v: string) => insertMinimalRow(pool, 'company_agent_ids', { company_id: company, agent_send_id: v });
const outcomes = (rs: Array<{ agentSendId: string; outcome: string }>) => Object.fromEntries(rs.map((r) => [r.agentSendId, r.outcome]));

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C132-DDL-1'));   // 덤프(10-28) 뒤 칸 · 운영 = 1113 적용
  for (const id of [A, B]) await insertMinimalRow(pool, 'companies', { id });
});

describe('같은 고객사 V 자동 묶음(실 PG)', () => {
  it('묶인 V 의 회사 하나에 안 묶인 V 전부 · 돈 칸 = 후불 · 단가 미설정 · 메모 · 두 번 돌려도 하나', async () => {
    await bind(A, V(1));
    const r1 = await autoBindBitoAgentGroups([{ customer: 'R9026', agentSendIds: [V(1), V(2), V(3)] }]);
    expect(outcomes(r1)).toEqual({ [V(1)]: 'already_bound', [V(2)]: 'bound', [V(3)]: 'bound' });
    expect(r1.find((r) => r.agentSendId === V(2))?.companyId).toBe(A);
    expect(await rowOf(V(2))).toEqual([{
      company_id: A, memo: '비토엔진 자동 묶음(같은 고객사 R9026) · 선불/후불 · 단가 확인 필요', billing_type: 'postpaid',
      cost_per_sms: null, cost_per_lms: null, cost_per_mms: null, cost_per_kakao: null, cost_per_brand: null, cost_per_brand_nonfriend: null,
    }]);
    const r2 = await autoBindBitoAgentGroups([{ customer: 'R9026', agentSendIds: [V(1), V(2), V(3)] }]);
    expect(r2.every((r) => r.outcome === 'already_bound')).toBe(true);
    expect((await pool.query(`SELECT count(*)::int AS n FROM company_agent_ids WHERE agent_send_id = ANY($1::text[])`, [[V(1), V(2), V(3)]])).rows[0].n).toBe(3);
  });

  it('첫 V = 사람이 고른다 · 묶인 회사 둘 = 건너뜀(0 줄)', async () => {
    const first = await autoBindBitoAgentGroups([{ customer: 'R1', agentSendIds: [V(4), V(5)] }]);
    expect(outcomes(first)).toEqual({ [V(4)]: 'first_v_manual', [V(5)]: 'first_v_manual' });
    await bind(A, V(6));
    await bind(B, V(7));
    const differ = await autoBindBitoAgentGroups([{ customer: 'R2', agentSendIds: [V(6), V(7), V(8)] }]);
    expect(outcomes(differ)[V(8)]).toBe('companies_differ');
    expect(await rowOf(V(4))).toEqual([]);
    expect(await rowOf(V(8))).toEqual([]);
  });

  it('그 사이 사람이 후보 하나를 묶음 = 그 그룹 0 줄(다음 회차에 새로 판정)', async () => {
    await bind(A, V(10));
    const staff = await pool.connect();
    try {
      await staff.query('BEGIN');
      await staff.query(`INSERT INTO company_agent_ids (company_id, agent_send_id) VALUES ($1, $2)`, [B, V(11)]);
      const auto = autoBindBitoAgentGroups([{ customer: 'R3', agentSendIds: [V(10), V(11), V(12)] }]);
      await new Promise((r) => setTimeout(r, 400));
      await staff.query('COMMIT');
      expect(outcomes(await auto)).toEqual({ [V(10)]: 'retry_next_round', [V(11)]: 'retry_next_round', [V(12)]: 'retry_next_round' });
    } finally {
      staff.release();
    }
    expect(await rowOf(V(12))).toEqual([]);
    expect((await rowOf(V(11)))[0].company_id).toBe(B);   // 사람이 고른 대로
    const next = await autoBindBitoAgentGroups([{ customer: 'R3', agentSendIds: [V(10), V(11), V(12)] }]);
    expect(outcomes(next)[V(12)]).toBe('companies_differ');
  });

  it('손 해제 = 지우기 + 기록 한 줄 · 해제 뒤 자동 0 · 다시 손으로 묶기 가능 · 다른 회사 주소 = null', async () => {
    const row = (await pool.query(`SELECT id FROM company_agent_ids WHERE agent_send_id = $1`, [V(2)])).rows[0];
    expect(await unbindCompanyAgentId(B, row.id, REQ)).toBeNull();
    expect(await rowOf(V(2))).toHaveLength(1);
    expect(await unbindCompanyAgentId(A, row.id, REQ)).toBe(V(2));
    expect(await rowOf(V(2))).toEqual([]);
    const audit = (await pool.query(
      `SELECT target_type, target_id, details, user_agent FROM audit_logs WHERE action = $1 AND details->>'agentSendId' = $2`, [AGENT_ID_UNBIND_ACTION, V(2)])).rows;
    expect(audit).toEqual([{ target_type: 'company', target_id: A, details: { agentSendId: V(2) }, user_agent: 'autobind-test' }]);
    const again = await autoBindBitoAgentGroups([{ customer: 'R9026', agentSendIds: [V(1), V(2), V(3)] }]);
    expect(outcomes(again)[V(2)]).toBe('unbound_by_staff');
    expect(await rowOf(V(2))).toEqual([]);
    await bind(B, V(2));   // 사람이 다시 「추가」
    expect((await rowOf(V(2)))[0].company_id).toBe(B);
  });

  it('기록 읽은 뒤 사람이 추가하고 풂 → 자동 넣기 = 그 그룹 0 줄(넣은 뒤 다시 읽기)', async () => {
    await bind(A, V(13));
    const staff = await pool.connect();
    try {
      await staff.query('BEGIN');
      await staff.query(`INSERT INTO company_agent_ids (company_id, agent_send_id) VALUES ($1, $2)`, [A, V(14)]);
      const auto = autoBindBitoAgentGroups([{ customer: 'R4', agentSendIds: [V(13), V(14)] }]);
      await new Promise((r) => setTimeout(r, 400));   // 자동 = 해제 기록 없음을 읽고 넣기에서 사람 줄을 기다린다
      await staff.query(`DELETE FROM company_agent_ids WHERE agent_send_id = $1`, [V(14)]);
      await staff.query(`INSERT INTO audit_logs (action, target_type, target_id, details) VALUES ($1, 'company', $2, $3)`,
        [AGENT_ID_UNBIND_ACTION, A, JSON.stringify({ agentSendId: V(14) })]);
      await staff.query('COMMIT');
      expect(outcomes(await auto)[V(14)]).toBe('retry_next_round');
    } finally {
      staff.release();
    }
    expect(await rowOf(V(14))).toEqual([]);
    const next = await autoBindBitoAgentGroups([{ customer: 'R4', agentSendIds: [V(13), V(14)] }]);
    expect(outcomes(next)[V(14)]).toBe('unbound_by_staff');
  });

  it('손으로 푼 V 가 있는 그룹 = 그룹 전체 사람 몫 · 그 V 를 사람이 다른 회사에 다시 넣는 중에도 새 V 자동 0(구현 1R #1)', async () => {
    await bind(A, V(20));
    await bind(A, V(21));
    const row21 = (await pool.query(`SELECT id FROM company_agent_ids WHERE agent_send_id = $1`, [V(21)])).rows[0];
    expect(await unbindCompanyAgentId(A, row21.id, REQ)).toBe(V(21));
    const staff = await pool.connect();
    try {
      await staff.query('BEGIN');
      await staff.query(`INSERT INTO company_agent_ids (company_id, agent_send_id) VALUES ($1, $2)`, [B, V(21)]);   // 사람이 다른 회사에 다시 「추가」(커밋 전)
      const r = await autoBindBitoAgentGroups([{ customer: 'R5', agentSendIds: [V(20), V(21), V(22)] }]);
      expect(outcomes(r)).toEqual({ [V(20)]: 'already_bound', [V(21)]: 'unbound_by_staff', [V(22)]: 'unbound_by_staff' });
      await staff.query('COMMIT');
    } finally {
      staff.release();
    }
    expect(await rowOf(V(22))).toEqual([]);
    const next = await autoBindBitoAgentGroups([{ customer: 'R5', agentSendIds: [V(20), V(21), V(22)] }]);
    expect(outcomes(next)[V(22)]).toBe('companies_differ');
  });
});
