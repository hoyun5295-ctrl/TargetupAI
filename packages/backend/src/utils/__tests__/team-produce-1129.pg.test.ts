// replaces: none
/**
 * Team 다리 만들기(한줄로AI 쪽) — 실 PostgreSQL 판(★ 2026-11-29 · 설계서 team-hanjullo docs/design.md §23-3 ④ · §23-4 · §23-9)
 * 표 = 운영 schema-only 덤프 사본 · 대기 DDL = 원장 블록 C166-DDL-1 · C169-DDL-1 을 글자 그대로 얹는다.
 *   1. 시도 표가 없으면 42P01(라우트가 503 DB_MIGRATION_PENDING 으로 바꾼다)
 *   2. 회사 스위치 · 계정 판정(같은 아이디 · 쉬는 사용자 · 시스템 · 다른 회사 · 관리자 대체 · 가장 먼저 만든 관리자 · 없으면 거절)
 *   3. 같은 토큰 = 엔진 한 번 · done 다시 답 = 같은 결과 · failed 에도 걷힌 크레딧 · 만드는 중 = running · lease 지남 = unknown(엔진 0) ·
 *      늦게 끝나면 done · 다른 종류의 같은 토큰 = 409 · 엔진 안의 currentUserId = 그 계정
 */
import { describe, it, expect, vi } from 'vitest';
// middlewares/auth.ts 는 불러올 때 JWT_SECRET 이 없으면 프로세스를 끝낸다(다리 CT 가 라우트 처리 함수를 불러온다) — 시험 전용 값(도달 불가)
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
import { pool, query } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { setTeamBridge } from '../team-bridge';
import { setCreditEvent, currentUserId } from '../request-context';
import { priorAnswer, produceAccount, produceUser, produceDoor, runAttempt, ProduceRefusal, type EngineOut } from '../team-produce';

const CO = 'c2900000-0000-4000-8000-000000000001';
const CO2 = 'c2900000-0000-4000-8000-000000000002';
const ADMIN_OLD = 'c2900000-0000-4000-8000-0000000000a1';
const ADMIN_NEW = 'c2900000-0000-4000-8000-0000000000a2';
const MEMBER = 'c2900000-0000-4000-8000-0000000000b1';
const RESTING = 'c2900000-0000-4000-8000-0000000000b2';
const SYSTEM = 'c2900000-0000-4000-8000-0000000000b3';
const OTHER = 'c2900000-0000-4000-8000-0000000000c1';
const tok = (n: number) => `c2900000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function user(id: string, co: string, loginId: string, extra: Record<string, unknown>): Promise<void> {
  await insertMinimalRow(pool, 'users', { id, company_id: co, login_id: loginId, phone: '010-0000-0000', ...extra });
}

describe('Team 다리 만들기 — 실 PG', () => {
  it('시도 표 없음 = 42P01 → DDL · 스위치 · 계정 판정 · 시도 표', async () => {
    await query(ledgerBlockSql('C166-DDL-1'));
    await query(ledgerBlockSql('C173-DDL-1')); // 묶음 4 다리 칸(hanjul_web) · 다리 스위치 CT 가 읽고 쓴다
    await insertMinimalRow(pool, 'companies', { id: CO, company_name: '가나 상사', status: 'active' });
    await insertMinimalRow(pool, 'companies', { id: CO2, company_name: '다라 상사', status: 'active' });
    await user(ADMIN_NEW, CO, 't-admin-new', { user_type: 'admin', is_active: true, status: 'active', created_at: '2026-02-01' });
    await user(ADMIN_OLD, CO, 't-admin-old', { user_type: 'admin', is_active: true, status: 'active', created_at: '2026-01-01' });
    await user(MEMBER, CO, 't-member', { user_type: 'user', is_active: true, status: 'active', created_at: '2026-03-01' });
    await user(RESTING, CO, 't-resting', { user_type: 'user', is_active: true, status: 'dormant', created_at: '2026-03-02' });
    await user(SYSTEM, CO, 't-system', { user_type: 'system', is_active: true, status: 'active', is_system: true, created_at: '2025-01-01' });
    await user(OTHER, CO2, 't-other', { user_type: 'user', is_active: true, status: 'active', created_at: '2026-03-03' });

    // 1. 스위치 꺼짐 = 403 · 켬 = 계정
    await expect(produceAccount(CO, { loginId: 't-member' })).rejects.toMatchObject({ status: 403, code: 'TEAM_BRIDGE_OFF' });
    expect(await setTeamBridge(CO, true, null)).toBe(true);
    // 2. 같은 아이디 = 그 사용자(토큰 역할값 company_user)
    expect(await produceUser(CO, { loginId: 't-member' })).toEqual({ companyId: CO, userId: MEMBER, loginId: 't-member', userType: 'company_user' });
    // 쉬는 사용자 · 시스템 계정 · 다른 회사 같은 아이디 · 아이디 없음 = 가장 먼저 만든 관리자(DB admin → company_admin)
    for (const login of ['t-resting', 't-system', 't-other', null, 'T-MEMBER']) {
      expect(await produceUser(CO, login === null ? null : { loginId: login })).toEqual({ companyId: CO, userId: ADMIN_OLD, loginId: 't-admin-old', userType: 'company_admin' });
    }
    // ★ 2026-12-02 연결 팀원(계정 id) = 그 사람 · 쉬는 · 시스템 · 다른 회사 계정 id = 같은 관리자 규칙(team-hanjullo §24-7)
    expect(await produceUser(CO, { userId: MEMBER })).toEqual({ companyId: CO, userId: MEMBER, loginId: 't-member', userType: 'company_user' });
    for (const id of [RESTING, SYSTEM, OTHER]) {
      expect(await produceUser(CO, { userId: id })).toEqual({ companyId: CO, userId: ADMIN_OLD, loginId: 't-admin-old', userType: 'company_admin' });
    }
    // 관리자도 없는 회사 = null → 404
    expect(await setTeamBridge(CO2, true, null)).toBe(true);
    expect(await produceUser(CO2, null)).toBeNull();
    await expect(produceAccount(CO2, null)).rejects.toMatchObject({ status: 404, code: 'NO_ACCOUNT' });
    // 해지 회사 = 스위치가 켜져 있어도 403
    await query(`UPDATE companies SET status = 'terminated' WHERE id = $1`, [CO2]);
    await expect(produceAccount(CO2, { loginId: 't-other' })).rejects.toBeInstanceOf(ProduceRefusal);

    const u = await produceAccount(CO, { loginId: 't-member' });
    // 이메일 문 = 이메일 라우트의 문 그대로(유료 요금제 아님 = 403 · 라우트 문장)
    expect(await produceDoor(u, 'email')).toEqual({ status: 403, code: 'PLAN_FEATURE_LOCKED', message: 'Email 캠페인은 유료 요금제 가입 후 이용 가능합니다.' });
    const okEngine = (calls: { n: number; seenUser?: string }) => async (): Promise<EngineOut> => {
      calls.n++;
      calls.seenUser = currentUserId();
      setCreditEvent({ used: 2, balance: 98, source: 't' });
      setCreditEvent({ used: 3, balance: 95, source: 't' });
      return { ok: true, result: { variants: [{ sms_text: '안녕하세요' }] } };
    };

    // 3. 시도 표 없음 = 42P01
    await expect(runAttempt(u, 'message', tok(1), {}, okEngine({ n: 0 }))).rejects.toMatchObject({ code: '42P01' });
    await query(ledgerBlockSql('C169-DDL-1'));

    // 같은 토큰 두 번 = 엔진 한 번 · 같은 답 · credits = 실제 차감 합 · 엔진 안의 사용자 = 그 계정
    const c1 = { n: 0 } as { n: number; seenUser?: string };
    const a1 = await runAttempt(u, 'message', tok(1), {}, okEngine(c1));
    expect(a1).toEqual({ state: 'done', credits: 5, result: { variants: [{ sms_text: '안녕하세요' }] } });
    expect(c1.seenUser).toBe(MEMBER);
    const a1b = await runAttempt(u, 'message', tok(1), {}, okEngine(c1));
    expect(a1b).toEqual(a1);
    expect(c1.n).toBe(1);
    // 다른 종류 · 같은 토큰 = 409
    await expect(runAttempt(u, 'sns', tok(1), {}, okEngine(c1))).rejects.toMatchObject({ status: 409, code: 'TOKEN_MISMATCH' });

    // failed 에도 걷힌 크레딧(판독비만 걷히고 생성비 402 꼴) · 다시 답 = 같음 · 엔진 0
    const c2 = { n: 0 };
    const failEngine = async (): Promise<EngineOut> => { c2.n++; setCreditEvent({ used: 3, balance: 0, source: 'read' }); return { ok: false, code: 'INSUFFICIENT_CREDIT', message: '크레딧이 부족합니다.' }; };
    const f1 = await runAttempt(u, 'dm', tok(2), {}, failEngine);
    expect(f1).toEqual({ state: 'failed', code: 'INSUFFICIENT_CREDIT', message: '크레딧이 부족합니다.', credits: 3 });
    expect(await runAttempt(u, 'dm', tok(2), {}, failEngine)).toEqual(f1);
    expect(c2.n).toBe(1);

    // 만드는 중 = running(엔진 다시 0) · lease 지남 = unknown(엔진 0 · 줄만) · 늦게 끝나면 done
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const c3 = { n: 0 };
    const slowEngine = async (): Promise<EngineOut> => { c3.n++; await gate; setCreditEvent({ used: 2, balance: 1, source: 'gen' }); return { ok: true, result: { caption: '봄 신상' } }; };
    const first = runAttempt(u, 'sns', tok(3), {}, slowEngine);
    for (let i = 0; i < 50 && c3.n === 0; i++) await new Promise((r) => setTimeout(r, 20));
    expect(await runAttempt(u, 'sns', tok(3), {}, slowEngine)).toEqual({ state: 'running' });
    await query(`UPDATE team_produce_attempts SET lease_until = now() - interval '1 second' WHERE attempt_token = $1`, [tok(3)]);
    expect(await runAttempt(u, 'sns', tok(3), {}, slowEngine)).toEqual({ state: 'unknown' });
    expect((await query(`SELECT state FROM team_produce_attempts WHERE attempt_token = $1`, [tok(3)])).rows[0].state).toBe('unknown');
    expect(await runAttempt(u, 'sns', tok(3), {}, slowEngine)).toEqual({ state: 'unknown' });
    release();
    expect(await first).toEqual({ state: 'done', credits: 2, result: { caption: '봄 신상' } });
    expect(await runAttempt(u, 'sns', tok(3), {}, slowEngine)).toEqual({ state: 'done', credits: 2, result: { caption: '봄 신상' } });
    expect(c3.n).toBe(1);

    // 엔진이 던져도 줄은 failed(행이 running 으로 남지 않는다) · 던지기 전에 걷힌 크레딧도 적힌다
    const thrown = await runAttempt(u, 'message', tok(4), {}, async () => { setCreditEvent({ used: 1, balance: 0, source: 'x' }); throw new Error('boom'); });
    expect(thrown).toEqual({ state: 'failed', code: 'ENGINE_FAILED', message: '만들지 못했어요. 잠시 뒤 다시 시도해 주세요.', credits: 1 });

    // 이미 있는 시도 = 스위치를 끈 뒤에도 그 줄로 답(끝난 결과 · 걷힌 크레딧) · 없는 토큰 = null(문 → 처음 시도) · 다른 회사 = 409
    expect(await setTeamBridge(CO, false, null)).toBe(false);   // 돌려주는 값 = 바뀐 뒤의 켬 여부
    await expect(produceAccount(CO, { loginId: 't-member' })).rejects.toMatchObject({ status: 403 });
    expect(await priorAnswer(CO, 'message', tok(1))).toEqual(a1);
    expect(await priorAnswer(CO, 'dm', tok(2))).toEqual(f1);
    expect(await priorAnswer(CO, 'message', tok(97))).toBeNull();
    await expect(priorAnswer(CO2, 'message', tok(1))).rejects.toMatchObject({ status: 409, code: 'TOKEN_MISMATCH' });
  });
});
