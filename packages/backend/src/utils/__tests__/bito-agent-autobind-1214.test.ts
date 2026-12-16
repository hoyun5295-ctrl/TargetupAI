// replaces: none
/**
 * ★ 2026-12-14 C188 같은 게이트웨이 고객사 V 자동 묶음(서수란 「매핑 ID 자동 증가」 재오픈 ·
 * 설계서 docs/2026-12-14-bito-console-reopen-design.md §2 B3 · B4 · §5) — 판정(순수) · 입구 · 배선.
 *   넣기 · 되돌림 · 해제 기록 SQL = bito-agent-autobind-1214.pg.test.ts(실 PG).
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { readFileSync } from 'fs';
import { join } from 'path';

vi.mock('../../config/database', () => ({
  query: vi.fn(async () => ({ rows: [] })),
  withTransaction: vi.fn(),
  default: { connect: vi.fn() },
  pool: { connect: vi.fn() },
}));

import express from 'express';
import { parseBitoAgentGroups, planBitoAutoBind, bitoAutoBindMemo } from '../bito-sender-sync';
import { parseAgentLedgerFields } from '../pay-stats';
import bitoSyncRouter from '../../routes/bito-sync';
import { stripComments } from './helpers/producer-scan';

const BE = join(__dirname, '..', '..');
const src = (rel: string) => stripComments(readFileSync(join(BE, rel), 'utf8').replace(/\r\n/g, '\n'));
const GW = '58.227.193.65';
const TOKEN = 't'.repeat(40);
const CO_A = '11111111-2222-3333-4444-555555555555';
const CO_B = '66666666-7777-8888-9999-000000000000';

describe('묶음 몸통 꼴', () => {
  it('고객사 코드 1 ~ 32자 · V 2 ~ 1000개 · 대문자 V 숫자만 · 그룹 안 · 두 그룹에 같은 V = 통째로 거절', () => {
    expect(parseBitoAgentGroups({ groups: [{ customer: 'R9026', agentSendIds: ['V0021', 'V0034'] }] }))
      .toEqual([{ customer: 'R9026', agentSendIds: ['V0021', 'V0034'] }]);
    expect(parseBitoAgentGroups({ groups: [] })).toEqual([]);
    for (const bad of [
      null, {}, { groups: 'x' },
      { groups: [{ customer: '', agentSendIds: ['V1', 'V2'] }] },
      { groups: [{ customer: 'R'.repeat(33), agentSendIds: ['V1', 'V2'] }] },
      { groups: [{ customer: 'R1\n', agentSendIds: ['V1', 'V2'] }] },
      { groups: [{ customer: 7, agentSendIds: ['V1', 'V2'] }] },
      { groups: [{ customer: 'R1', agentSendIds: ['V1'] }] },
      { groups: [{ customer: 'R1', agentSendIds: ['V1', 'v2'] }] },
      { groups: [{ customer: 'R1', agentSendIds: ['V1', 'B2'] }] },
      { groups: [{ customer: 'R1', agentSendIds: ['V1', 'V1'] }] },
      { groups: [{ customer: 'R1', agentSendIds: ['V1', 'V2'] }, { customer: 'R2', agentSendIds: ['V2', 'V3'] }] },
      { groups: [{ customer: 'R1', agentSendIds: Array.from({ length: 1001 }, (_, i) => `V${i}`) }] },
    ]) expect(parseBitoAgentGroups(bad)).toBeNull();
  });
});

describe('묶을지 정하는 곳 하나(planBitoAutoBind)', () => {
  const row = (v: string, c: string) => ({ agent_send_id: v, company_id: c });
  it('후보 0 = 할 일 0 · 첫 V = 사람이 · 회사 둘 = 건너뜀 · 회사 하나 = 안 묶인 V 전부', () => {
    expect(planBitoAutoBind(['V1', 'V2'], [row('V1', CO_A), row('V2', CO_A)], new Set())).toEqual({ action: 'none' });
    expect(planBitoAutoBind(['V1', 'V2'], [], new Set())).toEqual({ action: 'skip', reason: 'first_v_manual', candidates: ['V1', 'V2'] });
    expect(planBitoAutoBind(['V1', 'V2', 'V3'], [row('V1', CO_A), row('V2', CO_B)], new Set()))
      .toEqual({ action: 'skip', reason: 'companies_differ', candidates: ['V3'] });
    expect(planBitoAutoBind(['V1', 'V2', 'V3'], [row('V1', CO_A)], new Set()))
      .toEqual({ action: 'bind', companyId: CO_A, candidates: ['V2', 'V3'] });
  });
  it('안 묶인 V 에 사람이 푼 V 가 있으면 그룹 전체를 사람에게(그 V 만 빼고 묶지 않는다 · Codex 구현 1R #1) · 다시 손으로 묶은 V 는 묶인 V', () => {
    expect(planBitoAutoBind(['V1', 'V2', 'V3'], [row('V1', CO_A)], new Set(['V2'])))
      .toEqual({ action: 'skip', reason: 'unbound_by_staff', candidates: ['V2', 'V3'] });
    expect(planBitoAutoBind(['V1', 'V2'], [row('V1', CO_A)], new Set(['V2'])))
      .toEqual({ action: 'skip', reason: 'unbound_by_staff', candidates: ['V2'] });
    expect(planBitoAutoBind(['V1', 'V2', 'V3'], [row('V1', CO_A), row('V2', CO_A)], new Set(['V2'])))
      .toEqual({ action: 'bind', companyId: CO_A, candidates: ['V3'] });
  });
  it('묶을 때 돈 칸 = 손 「추가」에서 아무것도 안 고른 값(후불 · 단가 미설정) · 메모에 고객사 코드와 확인할 것', () => {
    expect(parseAgentLedgerFields({})).toEqual({
      billingType: 'postpaid', costPerSms: null, costPerLms: null, costPerMms: null, costPerKakao: null, costPerBrand: null, costPerBrandNonfriend: null,
    });
    expect(bitoAutoBindMemo('R9026')).toBe('비토엔진 자동 묶음(같은 고객사 R9026) · 선불/후불 · 단가 확인 필요');
    expect(bitoAutoBindMemo('R'.repeat(32)).length).toBeLessThanOrEqual(200);   // company_agent_ids.memo varchar(200)
  });
});

describe('입구(nginx 뒤 · 운영과 같은 trust proxy)', () => {
  let server: Server;
  let base = '';
  const saved = { t: process.env.BITO_SENDER_SYNC_TOKEN, i: process.env.BITO_SENDER_SYNC_IPS };
  beforeAll(async () => {
    process.env.BITO_SENDER_SYNC_TOKEN = TOKEN;
    process.env.BITO_SENDER_SYNC_IPS = GW;
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use(express.json());
    app.use('/api/bito-sync', bitoSyncRouter);
    server = await new Promise<Server>((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bito-sync`;
  });
  afterAll(async () => {
    if (saved.t === undefined) delete process.env.BITO_SENDER_SYNC_TOKEN; else process.env.BITO_SENDER_SYNC_TOKEN = saved.t;
    if (saved.i === undefined) delete process.env.BITO_SENDER_SYNC_IPS; else process.env.BITO_SENDER_SYNC_IPS = saved.i;
    await new Promise<void>((done) => server.close(() => done()));
  });
  const post = (body: any, xff = GW, token = TOKEN) => fetch(`${base}/agent-groups`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': xff, 'x-bito-sync-token': token }, body: JSON.stringify(body),
  });
  it('토큰 틀림 401 · 출발지 밖 403 · 몸통 틀림 400 · 빈 묶음 = 결과 0', async () => {
    expect((await post({ groups: [] }, GW, 'x'.repeat(40))).status).toBe(401);
    expect((await post({ groups: [] }, '10.0.0.9')).status).toBe(403);
    expect((await post({ groups: [{ customer: 'R1', agentSendIds: ['V1'] }] })).status).toBe(400);
    const ok = await post({ groups: [] });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ results: [] });
  });
});

describe('배선(소스 계약)', () => {
  const ct = src('utils/bito-sender-sync.ts');
  it('넣기 = ON CONFLICT DO NOTHING · 못 넣은 V 가 있으면 그룹 되돌림 · 넣은 뒤 해제 기록 다시 읽기(캐시 없이)', () => {
    const at = ct.indexOf('export async function autoBindBitoAgentGroups');
    const body = ct.slice(at, ct.indexOf('\nexport ', at + 1));
    expect(body).toMatch(/FOR UPDATE/);
    expect(body).toMatch(/ON CONFLICT \(agent_send_id\) DO NOTHING RETURNING agent_send_id/);
    expect(body).toMatch(/if \(ins\.rows\.length !== plan\.candidates\.length\) throw new GroupRolledBack/);
    expect(body).toMatch(/readStaffUnbinds\(run, plan\.candidates, false\)\)\.size > 0\) throw new GroupRolledBack/);
    expect(body).toMatch(/const ledger = parseAgentLedgerFields\(\{\}\)/);   // 돈 칸 = 손 「추가」 빈 입력과 같은 함수
  });
  it('손 해제 = 지우기 + 기록 한 트랜잭션 · 회사 화면 DELETE 가 그 함수를 부른다 · 지우기 SQL 은 CT 한 곳', () => {
    const at = ct.indexOf('export async function unbindCompanyAgentId');
    const body = ct.slice(at, ct.indexOf('\n}', at));
    expect(body).toMatch(/withTransaction\(async \(run\) =>/);
    expect(body).toMatch(/DELETE FROM company_agent_ids WHERE id = \$1 AND company_id = \$2 RETURNING agent_send_id/);
    expect(body).toMatch(/recordAuditLogStrict\(\{[\s\S]*action: AGENT_ID_UNBIND_ACTION[\s\S]*\}, run\)/);
    const companies = src('routes/companies.ts');
    expect(companies).toMatch(/if \(!\(await unbindCompanyAgentId\(id, agentIdRowId, req\)\)\)/);
    expect(companies).not.toMatch(/DELETE FROM company_agent_ids/);
  });
  it('감사 기록 CT = 부르는 쪽 트랜잭션을 받는다 · 안 주면 지금 그대로', () => {
    expect(src('utils/audit-log.ts')).toMatch(/export async function recordAuditLogStrict\(input: AuditLogInput, run: TxRun = query\)/);
  });
});
