// replaces: none
/**
 * ★ 2026-12-16 Team 한줄로 제안 페이지 — 실 PostgreSQL 판(새 SQL 셋 + 방문 신호 페이지 이름)
 *   ① 켠 회사 이름(companies.company_name · id = ANY(uuid[])) ② 열린 기록 읽기(audit_logs · 기간 시작 = 방문 기록과 같은 꼴)
 *   ③ 열람 처리(recordTeamPitchOpen = 회사 이름 읽기 + 감사 기록 쓰기 · 실패 = 던짐) ④ 방문 신호 page = team-pitch 의 본 칸 · 다른 제안 페이지와 안 섞임
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import { pool, query } from '../../config/database';
import { ledgerBlockSql } from './pg/global-setup';
import { insertMinimalRow } from './pg/fixtures';
import { recordVisitStart, recordVisitBeat, parseVisitBeat, pitchVisitPage, TEAM_PITCH_VISIT_PAGE } from '../public-visits';

vi.mock('../system-alert', () => ({ sendSystemAlert: vi.fn(async () => 1) }));
vi.mock('../watch-alert', async (orig) => ({ ...(await orig<typeof import('../watch-alert')>()), describeIpOwner: vi.fn(async () => '시험 회선') }));

import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  teamPitchCompanyNames, recordTeamPitchOpen, recordTeamPitchBlocked, recordTeamPitchSignal, setTeamPitchCompany,
  TEAM_PITCH_OPEN_ACTION, TEAM_PITCH_BLOCKED_ACTION, TEAM_PITCH_SIGNAL_ACTION,
} from '../team-pitch';
import { loadPitchWatch } from '../pitch-watch';

const CO = randomUUID();
const CO2 = randomUUID();
const USER = randomUUID();

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C145-DDL-2'));
  await pool.query(ledgerBlockSql('C174-DDL-1'));
  await pool.query(ledgerBlockSql('C205-DDL-1'));
  await pool.query(ledgerBlockSql('C209-DDL-1'));
  await insertMinimalRow(pool, 'companies', { id: CO, company_name: '결온 시험' });
  await insertMinimalRow(pool, 'companies', { id: CO2, company_name: '가나 시험' });
  await insertMinimalRow(pool, 'users', { id: USER, company_id: CO, user_type: 'user', login_id: `tp-${USER.slice(0, 8)}` });
});

describe('Team 제안 페이지 SQL', () => {
  it('켠 회사 이름 = id 목록 그대로 · 이름순 · 빈 목록 = 쿼리 없이 빈 값', async () => {
    expect(await teamPitchCompanyNames([CO, CO2])).toEqual([{ id: CO2, name: '가나 시험' }, { id: CO, name: '결온 시험' }]);
    expect(await teamPitchCompanyNames([])).toEqual([]);
  });
  it('업체 켜기 기록 = 슈퍼관리자 id 로도 감사 기록에 남는다', async () => {
    process.env.PITCH_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'team-pitch-pg-'));
    const sa = randomUUID();
    expect(await setTeamPitchCompany(CO, true, { actorUserId: sa })).toBe(true);
    const r = await query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'team_pitch_setting' AND user_id = $1`, [sa]);
    expect(r.rows[0].n).toBe(1);
    fs.rmSync(process.env.PITCH_DIR, { recursive: true, force: true });
    delete process.env.PITCH_DIR;
  });
  it('열람 처리 = 회사 이름 읽기 + 감사 기록 · 열린 기록 읽기에 그 줄이 나온다(오늘 · 최근부터)', async () => {
    await recordTeamPitchOpen({
      ticket: { userId: USER, companyId: CO, loginId: 'psy5868', ip: '203.0.113.9', exp: Date.now() + 1000, jti: randomUUID(), boot: 'b' },
      access: { ok: true, enabled: true, restricted: true, office: false, externalAllow: true },
      ip: '203.0.113.9',
      owner: '시험 회선',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
    });
    const n = await query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = $1 AND user_id = $2`, [TEAM_PITCH_OPEN_ACTION, USER]);
    expect(n.rows[0].n).toBe(1);
    const { rows, truncated } = await loadPitchWatch(1);
    expect(truncated).toBe(false);
    expect(rows.find((r) => r.loginId === 'psy5868' && r.ip === '203.0.113.9')).toMatchObject({
      type: 'open', what: '열람', company: '결온 시험', owner: '시험 회선', restricted: true, office: false, externalAllow: true, alerted: true,
    });
  });
  it('★1216 막힌 시도 · 페이지 안 시도 = 감사 기록 · 같은 기록 읽기에 「무엇」 · 받은 IP 와 함께 나온다', async () => {
    const who = { userId: USER, companyId: CO, loginId: 'psy5868' };
    await recordTeamPitchBlocked({ kind: 'other_ip', who, ip: '198.51.100.4', issuedIp: '203.0.113.9', userAgent: 'Mozilla/5.0 (Windows NT 10.0)' });
    await recordTeamPitchSignal({ kind: 'save', who, ip: '203.0.113.9', userAgent: 'Mozilla/5.0 (Windows NT 10.0)' });
    for (const action of [TEAM_PITCH_BLOCKED_ACTION, TEAM_PITCH_SIGNAL_ACTION]) {
      const c = await query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = $1 AND user_id = $2`, [action, USER]);
      expect(c.rows[0].n, action).toBe(1);
    }
    const { rows } = await loadPitchWatch(1);
    expect(rows.find((r) => r.type === 'blocked' && r.ip === '198.51.100.4')).toMatchObject({
      what: '막힘 · 다른 IP 에서 주소 사용', issuedIp: '203.0.113.9', company: '결온 시험', loginId: 'psy5868', restricted: true, alerted: true,
    });
    expect(rows.find((r) => r.type === 'signal' && r.loginId === 'psy5868')).toMatchObject({ what: '시도 · 저장', device: expect.stringContaining('윈도우 PC') });
  });
});

describe('방문 신호 page = team-pitch', () => {
  const meta = { ip: '203.0.113.7', userAgent: 'Mozilla/5.0', loginId: 'kim', userType: 'company_user' };
  const start = async (page: string) => {
    const v = { id: randomUUID(), browserKey: randomUUID() };
    await recordVisitStart({ ...v, page: page as any, src: null, referrerHost: null }, meta);
    return v;
  };
  const beat = (v: { id: string; browserKey: string }, page: string, maxSlide: number) =>
    recordVisitBeat(parseVisitBeat({ ...v, page, seconds: 5, maxSlide })!);

  it('본 칸 = 가장 멀리 간 값 · 계정이 남는다 · 다른 제안 페이지 기록과 안 섞인다', async () => {
    const t = await start(TEAM_PITCH_VISIT_PAGE);
    await beat(t, TEAM_PITCH_VISIT_PAGE, 5);
    await beat(t, TEAM_PITCH_VISIT_PAGE, 2);
    await beat(t, TEAM_PITCH_VISIT_PAGE, 7);
    const other = await start(pitchVisitPage('abcdef12'));
    await beat(other, pitchVisitPage('abcdef12'), 3);
    const { rows } = await loadPitchWatch(7);
    expect(rows.find((r) => r.key === t.id)).toMatchObject({ page: 'team', loginId: 'kim', visit: { far: 8, total: 8 } });
    expect(rows.find((r) => r.key === other.id)).toMatchObject({ page: 'abcdef12', visit: { far: 4 } });
    expect((await loadPitchWatch(7, 'abcdef12')).rows.map((r) => r.key)).toEqual([other.id]);
  });
});
