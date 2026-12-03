// replaces: none
/**
 * C175 Codex 구현 2R — 플래너 알림톡 재진입(같은 결정적 키의 템플릿이 이미 우리 표에 있음) = 그 템플릿을 등록한 발신프로필로 검수 재요청.
 *   옛 = 재진입도 회사 기본 프로필(정상 조각 · id 순 첫째)을 다시 골라, 프로필이 여럿인 회사에서 다른 키로 검수를 요청할 수 있었다.
 *   C175 가 정상 판정에 동기화 글자 A 를 넣으면서 그 경우가 실제로 생긴다(옛 글자 NORMAL 프로필로 등록 · 더 앞 id 의 A 프로필).
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { randomUUID } from 'crypto';

// IMC · 담당자 통지만 대역(그 밖 = 운영 문장 그대로 실 PG)
const imcSpy = vi.hoisted(() => ({
  inspect: vi.fn(async () => ({ code: '0000' })),
  create: vi.fn(async () => { throw new Error('시험 = 새 등록을 부르면 안 된다'); }),
  get: vi.fn(async () => null),
  cats: vi.fn(async () => ({ code: '0000', data: [] })),
}));
vi.mock('../alimtalk-api', async (orig) => ({
  ...(await orig<any>()),
  requestInspection: imcSpy.inspect, createAlimtalkTemplate: imcSpy.create,
  getAlimtalkTemplate: imcSpy.get, listTemplateCategories: imcSpy.cats,
}));
vi.mock('../continuous-operator', () => ({ notifyOperatorAdmins: vi.fn(async () => true) }));

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { loadPlannerTemplateWithProfile, buildTemplateKey, runPlannerAlimtalkPass } from '../planner-alimtalk';
import { senderProfileNormalSql } from '../kakao-template-state';

const CO = randomUUID();
const OTHER = randomUUID();
const [A_ID, N_ID] = [randomUUID(), randomUUID()].sort();   // 동기화 글자 A 프로필이 id 순 앞
const FOREIGN = randomUUID();
const DORMANT = randomUUID();
const OFF = randomUUID();
const INACTIVE = randomUUID();
const OWN_KEY = 'PLNc175own0';
const FOREIGN_KEY = 'PLNc175foreign0';
const DORMANT_KEY = 'PLNc175dormant0';
const OFF_KEY = 'PLNc175off0';
const INACTIVE_KEY = 'PLNc175inactive0';

beforeAll(async () => {
  await insertMinimalRow(pool, 'companies', { id: CO });
  await insertMinimalRow(pool, 'companies', { id: OTHER });
  const profile = (id: string, company_id: string, profile_key: string, status: string, more: Record<string, unknown> = {}) => insertMinimalRow(pool, 'kakao_sender_profiles', {
    id, company_id, profile_key, profile_name: profile_key, status, block_yn: 'N', dormant_yn: 'N', is_active: true, ...more,
  });
  await profile(A_ID, CO, 'pk-c175-pl-a', 'A');
  await profile(N_ID, CO, 'pk-c175-pl-n', 'NORMAL');
  await profile(FOREIGN, OTHER, 'pk-c175-pl-o', 'A');
  await profile(DORMANT, CO, 'pk-c175-pl-d', 'A', { dormant_yn: 'Y' });
  await profile(OFF, CO, 'pk-c175-pl-x', 'DELETED', { is_active: false });
  await profile(INACTIVE, CO, 'pk-c175-pl-i', 'A', { is_active: false });   // 고객사 프로필 수정이 사용 여부만 끈 꼴(status 그대로)
  for (const [profile_id, template_key] of [[DORMANT, DORMANT_KEY], [OFF, OFF_KEY], [INACTIVE, INACTIVE_KEY]]) {
    await insertMinimalRow(pool, 'kakao_templates', {
      id: randomUUID(), company_id: CO, profile_id, template_code: `tc-${template_key}`, template_key,
      template_name: '플래너 시험', content: '안내', status: 'REQUESTED',
    });
  }
  await insertMinimalRow(pool, 'kakao_templates', {
    id: randomUUID(), company_id: CO, profile_id: N_ID, template_code: 'tc-c175-own', template_key: OWN_KEY,
    template_name: '플래너 시험', content: '안내', status: 'REQUESTED',
  });
  await insertMinimalRow(pool, 'kakao_templates', {
    id: randomUUID(), company_id: CO, profile_id: FOREIGN, template_code: 'tc-c175-foreign', template_key: FOREIGN_KEY,
    template_name: '플래너 시험', content: '안내', status: 'REQUESTED',
  });
});

describe('C175 2R · 플래너 알림톡 재진입 = 템플릿을 등록한 발신프로필', () => {
  it('시나리오 성립 = 회사 기본 프로필(정상 조각 · id 순 첫째)은 A 프로필', async () => {
    const { rows } = await pool.query(
      `SELECT p.id FROM kakao_sender_profiles p
        WHERE p.company_id = $1::uuid AND p.profile_key IS NOT NULL
          AND COALESCE(p.is_active, true) = true AND ${senderProfileNormalSql('p')}
        ORDER BY p.id ASC LIMIT 1`, [CO],
    );
    expect(rows[0]?.id).toBe(A_ID);
  });
  it('이미 있는 템플릿 = 그 템플릿의 프로필(옛 글자 NORMAL)로 · 코드 그대로', async () => {
    const got = await loadPlannerTemplateWithProfile(CO, OWN_KEY);
    expect(got?.templateCode).toBe('tc-c175-own');
    expect(got?.profile).toEqual({ id: N_ID, profileKey: 'pk-c175-pl-n' });
    expect(got?.profileBlock).toBeNull();
  });
  it('다른 회사 프로필을 가리키는 템플릿 = 프로필 없음(그 회사 키로 요청하지 않음)', async () => {
    const got = await loadPlannerTemplateWithProfile(CO, FOREIGN_KEY);
    expect(got).not.toBeNull();
    expect(got?.profile).toBeNull();
    expect(got?.profileBlock).toContain('찾지 못해');
  });
  it('등록한 프로필이 휴면 · 사용 중지 = 프로필 없음 + 정상 아님 사유(그 키로 요청하지 않음 · Codex 3R)', async () => {
    for (const key of [DORMANT_KEY, OFF_KEY, INACTIVE_KEY]) {
      const got = await loadPlannerTemplateWithProfile(CO, key);
      expect(got?.rowId, key).toBeTruthy();
      expect(got?.profile, key).toBeNull();
      expect(got?.profileBlock, key).toContain('정상 상태가 아니어서');
    }
  });
  it('없는 키 = null(새 등록으로 간다)', async () => {
    expect(await loadPlannerTemplateWithProfile(CO, 'PLNc175none0')).toBeNull();
  });
});

// ── Codex 4R — 패스 전체(선점 → 재진입 판정 → 보류 · 검수 요청)를 운영 문장 그대로 ──
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const plusDays = (ymd: string, n: number) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** 회사 하나 · 프로필 하나 · 승인 행사 하나 · 등록까지 된(registered) 알림톡 접점 하나 · 그 접점 결정적 키의 템플릿 행 */
async function seedRegistered(profileMore: Record<string, unknown>) {
  const company = randomUUID(); const profileId = randomUUID(); const eventId = randomUUID(); const tpId = randomUUID(); const rowId = randomUUID();
  const profileKey = `pk-c175-pass-${company.slice(0, 8)}`;
  const templateKey = buildTemplateKey(tpId, 0);
  const startsOn = plusDays(kstToday(), 40);
  await insertMinimalRow(pool, 'companies', { id: company });
  await insertMinimalRow(pool, 'kakao_sender_profiles', {
    id: profileId, company_id: company, profile_key: profileKey, profile_name: profileKey,
    status: 'A', block_yn: 'N', dormant_yn: 'N', is_active: true, ...profileMore,
  });
  await insertMinimalRow(pool, 'planner_events', {
    id: eventId, company_id: company, plan_month: startsOn.slice(0, 7), title: 'C175 시험 행사',
    starts_on: startsOn, ends_on: plusDays(startsOn, 3), status: 'approved',
  });
  await insertMinimalRow(pool, 'planner_touchpoints', {
    id: tpId, event_id: eventId, company_id: company, channel: 'alimtalk', timing_rule: {}, status: 'planned',
    exec_meta: { alimtalk_stage: 'registered', alimtalk_attempt: 0 },
  });
  await insertMinimalRow(pool, 'kakao_templates', {
    id: rowId, company_id: company, profile_id: profileId, template_code: `tc-${templateKey}`, template_key: templateKey,
    template_name: '플래너 시험', content: '안내', status: 'REG',
  });
  return { company, tpId, rowId, profileKey, templateKey };
}
const touchpoint = async (id: string) => (await pool.query(
  `SELECT status, lock_reason, exec_meta FROM planner_touchpoints WHERE id = $1::uuid`, [id])).rows[0];

describe('C175 4R · 재진입 판정 = 회사 기본 프로필 조회보다 먼저(패스 전체)', () => {
  it('유일한 프로필을 사용 중지한 회사의 registered 접점 = 「정상 상태가 아니어서」 보류 · IMC 호출 0', async () => {
    const s = await seedRegistered({ is_active: false });
    imcSpy.inspect.mockClear(); imcSpy.create.mockClear();
    await runPlannerAlimtalkPass({ companyId: s.company });
    const tp = await touchpoint(s.tpId);
    expect(tp.status).toBe('locked');
    expect(tp.lock_reason).toContain('정상 상태가 아니어서');
    expect(imcSpy.inspect).not.toHaveBeenCalled();
    expect(imcSpy.create).not.toHaveBeenCalled();
  });
  it('정상 프로필 하나뿐인 회사의 registered 접점 = 그 프로필 · 템플릿 키로 검수 요청 · inspecting(기존 동작)', async () => {
    const s = await seedRegistered({});
    imcSpy.inspect.mockClear(); imcSpy.create.mockClear();
    await runPlannerAlimtalkPass({ companyId: s.company });
    expect(imcSpy.inspect).toHaveBeenCalledTimes(1);
    expect(imcSpy.inspect.mock.calls[0].slice(0, 2)).toEqual([s.profileKey, s.templateKey]);
    expect(imcSpy.create).not.toHaveBeenCalled();
    const tp = await touchpoint(s.tpId);
    expect(tp.status).toBe('planned');
    expect(tp.exec_meta.alimtalk_stage).toBe('inspecting');
    expect(tp.exec_meta.alimtalk_template_code).toBe(`tc-${s.templateKey}`);
    const t = await pool.query(`SELECT status FROM kakao_templates WHERE id = $1::uuid`, [s.rowId]);
    expect(t.rows[0].status).toBe('REQUESTED');
  });
});
