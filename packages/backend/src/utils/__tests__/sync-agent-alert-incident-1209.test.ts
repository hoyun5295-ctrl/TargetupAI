/**
 * ★ 2026-12-09 싱크에이전트 경보 = 사건당 한 통(system-monitor-worker checkSyncAgents).
 *   접수: 업체가 일부러 끊어 둔 동안 게이트웨이 「Agent 접속 끊김」이 30분마다 · 한줄로 「싱크에이전트가 멈춘 것으로 보입니다」가 12시간마다 다시 왔다.
 *   종전 키 = 에이전트뿐 + 12시간 쿨다운 → 꺼 둔 PC 하나에 7일간 최대 14통.
 *   경보 입구(sendSystemAlert)의 쿨다운 판정은 실제 함수(isAlertOnCooldown)로 흉내 낸다 — 키별 마지막 보낸 시각 · 쿨다운 안이면 0.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isAlertOnCooldown } from '../system-alert-cooldown';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

let agents: any[] = [];
let now = Date.UTC(2026, 11, 8, 7, 0, 0);
const lastSent = new Map<string, number>();
const sent: any[] = [];

vi.mock('../../config/database', () => ({ query: vi.fn(async () => ({ rows: agents })), mysqlQuery: vi.fn() }));
vi.mock('../system-alert', () => ({
  sendSystemAlert: async (p: any) => {
    if (isAlertOnCooldown(lastSent.get(p.dedupKey) ?? null, p.cooldownMs, now)) return 0;
    lastSent.set(p.dedupKey, now);
    sent.push(p);
    return 1;
  },
}));
vi.mock('../sms-queue', () => ({ getQueueTableSets: vi.fn() }));

import { checkSyncAgents } from '../system-monitor-worker';

const agent = (over: Record<string, any>) => ({
  id: 'a0000000-0000-4000-8000-000000000001', company_id: 'c0000000-0000-4000-8000-000000000001',
  company_name: '시험회사', agent_name: '시험 에이전트', sync_interval_customers: 60, ...over,
});

// 5분 주기 감시 패스를 from ~ to 동안 돈다.
async function passes(from: number, to: number) {
  for (now = from; now <= to; now += 5 * MIN) await checkSyncAgents();
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  lastSent.clear();
  sent.length = 0;
});

describe('싱크에이전트 경보 = 사건당 한 통', () => {
  it('꺼 둔 PC 하나 = 7일(방치 판정 전까지) 내내 멈춤 경보 한 통', async () => {
    const t0 = Date.UTC(2026, 11, 8, 7, 0, 0);
    agents = [agent({ last_heartbeat_at: new Date(t0), last_sync_at: new Date(t0) })];
    await passes(t0 + 5 * MIN, t0 + 7 * DAY);
    expect(sent.map((p) => p.title)).toEqual(['싱크에이전트가 멈춘 것으로 보입니다.']);
    expect(sent[0].companyId).toBe('c0000000-0000-4000-8000-000000000001');
  });

  it('다시 붙었다가 또 끊기면 새 사건 = 한 통 더 · 그 사건도 한 통', async () => {
    const t0 = Date.UTC(2026, 11, 8, 7, 0, 0);
    agents = [agent({ last_heartbeat_at: new Date(t0), last_sync_at: new Date(t0) })];
    await passes(t0 + 5 * MIN, t0 + 3 * HOUR);
    expect(sent).toHaveLength(1);
    const t1 = t0 + 4 * HOUR; // 다시 붙어 신호를 보내다가 t1 에 또 끊김
    agents = [agent({ last_heartbeat_at: new Date(t1), last_sync_at: new Date(t1) })];
    await passes(t1 + 5 * MIN, t1 + 2 * DAY);
    expect(sent).toHaveLength(2);
    expect(sent[0].dedupKey).not.toBe(sent[1].dedupKey);
  });

  it('신호는 오는데 동기화가 멈춤 = 정체 경보 한 통 · 동기화가 다시 됐다가 또 멈추면 한 통 더', async () => {
    const l0 = Date.UTC(2026, 11, 8, 7, 0, 0);
    agents = [agent({ last_heartbeat_at: new Date(l0), last_sync_at: new Date(l0) })];
    for (now = l0 + 5 * MIN; now <= l0 + 3 * DAY; now += 5 * MIN) {
      agents[0].last_heartbeat_at = new Date(now - MIN); // 신호는 살아 있다
      await checkSyncAgents();
    }
    expect(sent.map((p) => p.title)).toEqual(['싱크에이전트가 연결은 되어 있는데 자료를 받아오지 못하고 있습니다.']);
    const l1 = now;
    agents[0].last_sync_at = new Date(l1);
    for (now = l1 + 5 * MIN; now <= l1 + 1 * DAY; now += 5 * MIN) {
      agents[0].last_heartbeat_at = new Date(now - MIN);
      await checkSyncAgents();
    }
    expect(sent).toHaveLength(2);
  });

  it('신호는 살아 있는데 동기화가 14일 내내 멈춤 = 정체 경보 한 통(7일이 지나도 다시 안 보냄 · Codex 1R)', async () => {
    const l0 = Date.UTC(2026, 11, 8, 7, 0, 0);
    agents = [agent({ last_heartbeat_at: new Date(l0), last_sync_at: new Date(l0) })];
    for (now = l0 + 5 * MIN; now <= l0 + 14 * DAY; now += 5 * MIN) {
      agents[0].last_heartbeat_at = new Date(now - MIN);
      await checkSyncAgents();
    }
    expect(sent.map((p) => p.title)).toEqual(['싱크에이전트가 연결은 되어 있는데 자료를 받아오지 못하고 있습니다.']);
  });

  it('7일 넘게 신호 없는 에이전트(방치) = 경보 0(종전 그대로)', async () => {
    const t0 = Date.UTC(2026, 11, 1, 0, 0, 0);
    agents = [agent({ last_heartbeat_at: new Date(t0), last_sync_at: new Date(t0) })];
    now = t0 + 8 * DAY;
    await checkSyncAgents();
    expect(sent).toHaveLength(0);
  });
});
