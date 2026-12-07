// replaces: none
/**
 * ★ §26-10 마루 — 회의 자료 다리 문(utils/team-plan.ts) · 다리 목록 floorAt(utils/team-results.ts · email-channel.listRecentSendEmailCampaigns)
 *   설계서 team-hanjullo docs/design.md §26-10 0-1 · D-1-1 · D-1-2 · H · I(targetup 줄)
 *   기대값 = 설계서 표 · 손으로 적은 값.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });

const db = vi.hoisted(() => ({
  impl: (async (_sql: string, _params?: unknown[]) => ({ rows: [] as any[] })) as (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>,
}));
vi.mock('../../config/database', () => {
  const run = async (sql: string, params?: unknown[]) => db.impl(sql, params);
  return { query: vi.fn(run), default: { connect: vi.fn(async () => ({ query: vi.fn(run), release: vi.fn() })) } };
});
const engine = vi.hoisted(() => ({
  reply: { status: 200, body: {} as any },
  doors: {} as Record<string, { status: number; code: string; message: string } | null>,
  seen: [] as Array<{ handler: unknown; user: unknown; body: unknown }>,
}));
vi.mock('../../routes/ai', () => ({ aiHandlers: { operatorSelfDiagnosis: async () => undefined } }));
vi.mock('../team-produce', () => ({
  PRODUCE_KINDS: ['message', 'dm', 'email', 'sns', 'poster', 'video', 'viral'],
  callHandler: vi.fn(async (handler: unknown, user: unknown, body: unknown) => { engine.seen.push({ handler, user, body }); return engine.reply; }),
  produceDoor: vi.fn(async (_u: unknown, kind: string) => engine.doors[kind] ?? null),
}));

import { planContextFor, planDiagnosisOf } from '../team-plan';
import { aiHandlers } from '../../routes/ai';
import { campaignFloorAt, campaignsFor } from '../team-results';
import { listRecentSendEmailCampaigns } from '../email-channel';

const src = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8');
const USER = { companyId: 'c0000000-0000-4000-8000-000000001207', userId: 'u0000000-0000-4000-8000-000000001207', loginId: 'plan-test', userType: 'company_admin' } as any;

const DIAG = {
  success: true,
  diagnosis: {
    companyId: USER.companyId, diagnosedAt: '2026-12-07T00:00:00Z', overallScore: 61, topConcerns: ['휴면'],
    signals: [{ category: 'churn', severity: 'warning', metric: '90일 휴면', value: 312, trend: 'up', message: '90일 넘게 구매 없는 고객이 늘었어요', phone: '01000000000' }],
    recommendations: [{ id: 'r1', priority: 1, type: 'churn_recovery', title: '휴면 고객 되살리기', reason: '휴면 위험 고객이 늘었어요', targetCount: 312, expectedImpact: '재방문 기대', oneClickObjective: '휴면 고객에게 문자', customers: [{ name: '홍길동' }] }],
  },
  brief: { brief_date: '2026-12-07', headline: '이번 주는 휴면 고객이 늘었어요', recommendations: [{ x: 1 }], signals: [] },
  autoMarketing: { active: 2, pendingProposals: 1 },
};

beforeEach(() => {
  engine.reply = { status: 200, body: DIAG };
  engine.doors = {};
  engine.seen = [];
  db.impl = async () => ({ rows: [] });
});

describe('회의 자료 planContextFor(0-1)', () => {
  it('진단 = 화면 문 처리 함수 그대로(같은 사용자 · 빈 몸) · 집계 칸만(⑪ · 칸 밖 · 고객 행 0) · doors = 일곱 종류 모두 판정', async () => {
    engine.doors = { sns: { status: 403, code: 'SNS_NOT_OPENED', message: '아직 열리지 않은 기능이에요.' }, viral: { status: 403, code: 'VIRAL_MAIL_OFF', message: '업체 발송 준비가 안 됐어요.' } };
    const r = await planContextFor(USER);
    expect(engine.seen).toEqual([{ handler: aiHandlers.operatorSelfDiagnosis, user: USER, body: {} }]);
    expect(r).toEqual({
      status: 200,
      body: {
        success: true,
        diagnosis: {
          signals: [{ category: 'churn', severity: 'warning', metric: '90일 휴면', value: '312', message: '90일 넘게 구매 없는 고객이 늘었어요' }],
          recommendations: [{ type: 'churn_recovery', title: '휴면 고객 되살리기', reason: '휴면 위험 고객이 늘었어요', targetCount: 312, expectedImpact: '재방문 기대' }],
          headline: '이번 주는 휴면 고객이 늘었어요',
          autoMarketing: { active: 2, pendingProposals: 1 },
        },
        diagnosisMessage: null,
        doors: {
          message: null, dm: null, email: null, poster: null, video: null,
          sns: { code: 'SNS_NOT_OPENED', message: '아직 열리지 않은 기능이에요.' },
          viral: { code: 'VIRAL_MAIL_OFF', message: '업체 발송 준비가 안 됐어요.' },
        },
      },
    });
    expect(JSON.stringify(r.body)).not.toMatch(/01000000000|홍길동|oneClickObjective|overallScore/);
  });

  it('요금제 막힘 · 오류 = diagnosis null + 처리 함수 문장(회의는 막지 않음 · doors 는 그대로)', async () => {
    engine.reply = { status: 403, body: { success: false, code: 'PLAN_FEATURE_LOCKED', error: '이 기능은 요금제 가입 후 이용할 수 있어요.' } };
    const r = await planContextFor(USER);
    expect(r.body).toMatchObject({ success: true, diagnosis: null, diagnosisMessage: '이 기능은 요금제 가입 후 이용할 수 있어요.' });
    expect(Object.keys(r.body.doors)).toEqual(['message', 'dm', 'email', 'sns', 'poster', 'video', 'viral']);
    engine.reply = { status: 500, body: { success: false, error: '자율 진단 조회 실패' } };
    expect((await planContextFor(USER)).body).toMatchObject({ diagnosis: null, diagnosisMessage: '자율 진단 조회 실패' });
  });

  it('집계 칸 길이 상한 · 빈 브리핑 머리 = null · 숫자 아닌 대상 수 = null', () => {
    const d = planDiagnosisOf({ diagnosis: { signals: [{ message: '가'.repeat(300) }], recommendations: [{ title: 'x', targetCount: 'many' }] }, brief: { headline: '  ' }, autoMarketing: {} });
    expect(d.signals[0].message).toHaveLength(200);
    expect(d.recommendations[0].targetCount).toBeNull();
    expect(d.headline).toBeNull();
    expect(d.autoMarketing).toEqual({ active: 0, pendingProposals: 0 });
  });

  it('배선 — 화면 문 몸에 이름만 붙임(몸 0줄) · 다리 문 = produceAccount 뒤 planContextFor · team-plan 직접 SQL 0', () => {
    const ai = src('routes/ai.ts');
    expect(ai).toContain("router.get('/operator/self-diagnosis', aiHandlers.operatorSelfDiagnosis = async (req: Request, res: Response) => {");
    expect(ai).toContain("| 'operatorSelfDiagnosis',");
    const bridge = src('routes/team-bridge.ts');
    expect(bridge).toContain("teamBridgeInternalRoutes.get('/v1/plan/context', async (req: Request, res: Response) => {");
    expect(bridge).toContain('sendDoor(res, await planContextFor(await produceAccount(party.companyId, party.requester)));');
    expect(src('utils/team-plan.ts')).not.toMatch(/\bquery\(/);
  });
});

describe('다리 목록 floorAt(D-1-2)', () => {
  it('캠페인 = 끝난 발송만 · 예약 = 예약 시각 · 즉시 = 만든 시각 · 예약 · 보내는 중 = null', () => {
    const at = '2026-12-07T03:00:00.000Z';
    const made = '2026-12-07T02:59:58.123Z';
    expect(campaignFloorAt({ status: 'sent', scheduled_at: new Date(at), created_at: new Date(made) })).toBe(at);
    expect(campaignFloorAt({ status: 'completed', scheduled_at: null, created_at: new Date(made) })).toBe(made);
    expect(campaignFloorAt({ status: 'scheduled', scheduled_at: new Date(at), created_at: new Date(made) })).toBeNull();
    expect(campaignFloorAt({ status: 'sending', scheduled_at: null, created_at: new Date(made) })).toBeNull();
    expect(campaignFloorAt({ status: 'completed', scheduled_at: null, created_at: null })).toBeNull();
  });

  it('목록 줄 = 칸 하나(floorAt)만 더함 · 이메일 = completed + 기준 시각 · DM = null · SELECT 거름 · 정렬 그대로', async () => {
    const t = (s: string) => new Date(s);
    db.impl = async (sql: string) => {
      if (/FROM campaigns/.test(sql)) return { rows: [
        { id: 'a0000000-0000-4000-8000-000000000001', message_type: 'LMS', message_content: '연말 감사 행사', send_channel: 'sms', scheduled_at: null, sent_at: t('2026-12-07T03:00:05Z'), target_count: 10, status: 'completed', created_at: t('2026-12-07T03:00:01.500Z'), proxy: false },
        { id: 'a0000000-0000-4000-8000-000000000002', message_type: 'SMS', message_content: '예약 안내', send_channel: 'sms', scheduled_at: t('2026-12-08T01:00:00Z'), sent_at: null, target_count: 5, status: 'scheduled', created_at: t('2026-12-07T03:00:00Z'), proxy: false },
      ] };
      if (/FROM email_campaigns/.test(sql)) return { rows: [
        { id: 'e0000000-0000-4000-8000-000000000001', subject: '12월 소식', text_body: '본문', status: 'completed', send_base_at: t('2026-12-07T04:00:00Z'), base_at: t('2026-12-07T04:00:00Z'), sent_count: 3 },
        { id: 'e0000000-0000-4000-8000-000000000002', subject: '옛 메일', text_body: '', status: 'completed', send_base_at: null, base_at: t('2026-12-07T05:00:00Z'), sent_count: 2 },
        { id: 'e0000000-0000-4000-8000-000000000003', subject: '보내는 중', text_body: '', status: 'sending', send_base_at: t('2026-12-07T06:00:00Z'), base_at: t('2026-12-07T06:00:00Z'), sent_count: 0 },
      ] };
      if (/FROM dm_recipient_tokens/.test(sql)) return { rows: [{ id: 'd0000000-0000-4000-8000-000000000001', title: 'DM', last_at: t('2026-12-07T07:00:00Z'), n: 4 }] };
      return { rows: [] };
    };
    const items = await campaignsFor('c0000000-0000-4000-8000-000000001207', new Date('2026-12-01T00:00:00Z'));
    expect(items.map((i) => [i.id.slice(0, 1) + i.id.slice(-1), i.sendAt, i.floorAt])).toEqual([
      ['a1', '2026-12-07T03:00:05.000Z', '2026-12-07T03:00:01.500Z'],
      ['a2', '2026-12-08T01:00:00.000Z', null],
      ['e1', '2026-12-07T04:00:00.000Z', '2026-12-07T04:00:00.000Z'],
      ['e2', '2026-12-07T05:00:00.000Z', null],
      ['e3', '2026-12-07T06:00:00.000Z', null],
      ['d1', '2026-12-07T07:00:00.000Z', null],
    ]);
    const s = src('utils/team-results.ts');
    expect(s).toContain("AND COALESCE(scheduled_at, sent_at, created_at) >= $2::timestamptz\n    ORDER BY COALESCE(scheduled_at, sent_at, created_at) DESC");
    const e = await listRecentSendEmailCampaigns('c0000000-0000-4000-8000-000000001207', new Date('2026-12-01T00:00:00Z'));
    expect(e.map((x) => x.floorAt?.toISOString() ?? null)).toEqual(['2026-12-07T04:00:00.000Z', null, null]);
  });
});
