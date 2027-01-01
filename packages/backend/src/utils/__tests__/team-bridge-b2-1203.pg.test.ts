// replaces: none
/**
 * Team 다리 묶음 2 남은 문 — 실 PostgreSQL 판(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-5 C1 · C3 · D5 · H1 · §25-6)
 * 실제 HTTP 로 다리 문을 띄워 답 · 표 줄을 본다. 기대값 = 시험이 넣은 줄에서 손으로 셈(코드로 다시 계산하지 않음).
 * 번호 = 도달 불가 합성(0100000xxxx) · 문자 = MySQL 적재 손(기록만).
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

const ctl = vi.hoisted(() => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'team-b2-1203-jwt-secret-0123456789abcdef';
  process.env.TEAM_BRIDGE_KEY = 'team-b2-1203-bridge-key-0123456789abcdef';
  return { sms: [] as Array<{ sql: string; params: any[] }>, failSms: false, onSend: null as null | (() => Promise<void>) };
});
// 이메일 발송 엔진을 실제로 돌리되 메일 서버만 손(한 통 받음 · 받는 순간 시험 손 실행)
vi.mock('../company-smtp-client', async (orig) => ({
  ...(await orig<any>()),
  isSmtpConfigured: vi.fn(async () => true),
  getSmtpConfigPublic: vi.fn(async () => ({ host: 'smtp.example.invalid', port: 587, user: 'u', secure: false, fromEmail: 'noreply@example.invalid', fromName: '다리 결과 상사', isConfigured: true })),
  sendEmail: vi.fn(async (inp: any) => {
    if (ctl.onSend) await ctl.onSend();
    return { messageId: 'm-b2', accepted: [typeof inp.to === 'string' ? inp.to : inp.to.email], rejected: [] };
  }),
}));
vi.mock('../training-logger', async (orig) => ({ ...(await orig<any>()), logCampaignTraining: vi.fn(async () => undefined), updateTrainingMetrics: vi.fn(async () => undefined) }));
vi.mock('../../config/database', async (orig) => ({
  ...(await orig<any>()),
  mysqlQuery: vi.fn(async (sql: string, params: any[] = []) => {
    if (ctl.failSms && /insert/i.test(sql)) throw new Error('mysql 적재 실패(시험)');
    ctl.sms.push({ sql, params });
    return [];
  }),
}));

import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createHash, randomUUID } from 'crypto';
import express from 'express';
import { pool, query } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { teamBridgeInternalRoutes } from '../../routes/team-bridge';
import { setTeamBridge } from '../team-bridge';
import { sendEmailCampaign, emailSendingSet } from '../email-channel';
import { sweepScheduledEmailsOnce } from '../email-send-sweeper';

const KEY = 'team-b2-1203-bridge-key-0123456789abcdef';
let server: Server;
let root = '';
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

async function door(method: 'GET' | 'POST', p: string, body?: unknown, key = KEY) {
  const r = await fetch(`${root}/internal/team-bridge${p}`, {
    method,
    headers: { 'x-team-bridge-key': key, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, body: (await r.json()) as any };
}
async function company(over: Record<string, unknown> = {}, team = true): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'companies', { id, company_name: '다리 결과 상사', name: '다리 결과 상사', ceo_name: '나대표', status: 'active', billing_type: 'prepaid', ...over });
  if (team) expect(await setTeamBridge(id, true, null)).toBe(true);
  return id;
}
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);

beforeAll(async () => {
  await query(ledgerBlockSql('C166-DDL-1'));
  await query(ledgerBlockSql('C173-DDL-1')); // 묶음 4 다리 칸(hanjul_web) · 다리 스위치 CT 가 읽고 쓴다
  await query(ledgerBlockSql('C172-DDL-1'));
  await query(ledgerBlockSql('C172-DDL-2'));
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json({ limit: '1mb' }));
  app.use('/internal/team-bridge', teamBridgeInternalRoutes);
  server = await new Promise<Server>((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000);
afterAll(async () => {
  await query(`DELETE FROM team_notice_sends`);
  await new Promise<void>((done) => server.close(() => done()));
});

describe('안내 문자 문 /v1/notice', () => {
  it('키 없음 401 · 꼴 400 · 적재 1건 = 인증 라인 행(발신 = 플랫폼 대표번호 · 식별 칸 team-notice · SMS) · 기록 = 번호 해시만', async () => {
    expect((await door('POST', '/v1/notice', { phone: '01000001201', text: '[Team 한줄로] 안내' }, 'wrong')).status).toBe(401);
    const bad = await door('POST', '/v1/notice', { phone: '01000001201', text: '안내' });
    expect(bad).toEqual({ status: 400, body: { error: 'BAD_INPUT', message: '글은 「[Team 한줄로]」로 시작해야 해요.' } });
    ctl.sms.length = 0;
    const ok = await door('POST', '/v1/notice', { phone: '01000001201', text: '[Team 한줄로] 한빛상사 방에 새 일이 왔어요. team.hanjul.ai' });
    expect(ok).toEqual({ status: 200, body: { inserted: 1 } });
    expect(ctl.sms).toHaveLength(1);
    const p = ctl.sms[0].params.map(String);
    expect(p).toContain('01000001201');
    expect(p).toContain('team-notice');
    expect(p).toContain('[Team 한줄로] 한빛상사 방에 새 일이 왔어요. team.hanjul.ai');
    expect(p).toContain(String(process.env.SYSTEM_SMS_CALLBACK || '18008125').replace(/\D/g, ''));
    const rows = (await query(`SELECT audience, phone_hash FROM team_notice_sends WHERE phone_hash = $1`, [sha('01000001201')])).rows;
    expect(rows).toEqual([{ audience: 'staff', phone_hash: sha('01000001201') }]);
  });

  it('한 번호 분당 3통 → 넷째 429 minute · urgent 는 넘겨 받음 · 초대 = LMS 제목 고정', async () => {
    const phone = '01000001202';
    for (let i = 0; i < 3; i++) expect((await door('POST', '/v1/notice', { phone, text: `[Team 한줄로] 안내 ${i}` })).status).toBe(200);
    expect(await door('POST', '/v1/notice', { phone, text: '[Team 한줄로] 안내 3' })).toEqual({ status: 429, body: { error: 'RATE_LIMITED', limit: 'minute', message: '잠시 뒤 다시 보내요.' } });
    expect((await door('POST', '/v1/notice', { phone, text: '[Team 한줄로] 급한 연락', audience: 'urgent' })).status).toBe(200);
    ctl.sms.length = 0;
    const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';
    expect((await door('POST', '/v1/notice', { phone: '01000001203', text: `한빛상사 방에 초대받았어요.\nteam.hanjul.ai/join#t=${token}`, audience: 'invite' })).status).toBe(200);
    const p = ctl.sms[0].params.map(String);
    expect(p).toContain('[Team 한줄로] 초대');
    expect(p).toContain('L');
  });

  it('한 번호 하루 20 → 429 day · 90일 지난 기록은 보낼 때 함께 지움', async () => {
    const phone = '01000001204';
    await query(
      `INSERT INTO team_notice_sends (audience, phone_hash, created_at)
       SELECT 'staff', $1, greatest(date_trunc('day', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul', now() - interval '5 minutes') FROM generate_series(1, 20)`,
      [sha(phone)],
    );
    await query(`INSERT INTO team_notice_sends (audience, phone_hash, created_at) VALUES ('staff', $1, now() - interval '91 days')`, [sha('01000009999')]);
    expect(await door('POST', '/v1/notice', { phone, text: '[Team 한줄로] 안내' })).toEqual({ status: 429, body: { error: 'RATE_LIMITED', limit: 'day', message: '오늘 보낼 수 있는 안내 문자를 다 썼어요.' } });
    expect((await door('POST', '/v1/notice', { phone, text: '[Team 한줄로] 급한 연락', audience: 'urgent' })).status).toBe(200);
    expect((await query(`SELECT count(*)::int AS n FROM team_notice_sends WHERE phone_hash = $1`, [sha('01000009999')])).rows[0].n).toBe(0);
  });

  it('전체 하루 1,000 → urgent 도 429 day', async () => {
    await query(
      `INSERT INTO team_notice_sends (audience, phone_hash, created_at)
       SELECT 'staff', md5(g::text) || md5(g::text), greatest(date_trunc('day', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul', now() - interval '5 minutes') FROM generate_series(1, 1000) g`,
    );
    expect((await door('POST', '/v1/notice', { phone: '01000001205', text: '[Team 한줄로] 급한 연락', audience: 'urgent' })).body.limit).toBe('day');
    await query(`DELETE FROM team_notice_sends`);
  });

  it('기록 = 적재보다 먼저 커밋 — 적재가 실패해도(500) 상한 셈에 남는다(다시 보낸 요청이 셈 밖으로 새지 않음)', async () => {
    const phone = '01000001206';
    ctl.failSms = true;
    try {
      expect((await door('POST', '/v1/notice', { phone, text: '[Team 한줄로] 안내' })).status).toBe(500);
    } finally { ctl.failSms = false; }
    expect((await query(`SELECT count(*)::int AS n FROM team_notice_sends WHERE phone_hash = $1`, [sha(phone)])).rows[0].n).toBe(1);
    // 셋째 칸까지 = 실패 1 + 성공 2 → 넷째 429 minute
    for (let i = 0; i < 2; i++) expect((await door('POST', '/v1/notice', { phone, text: `[Team 한줄로] 안내 ${i}` })).status).toBe(200);
    expect((await door('POST', '/v1/notice', { phone, text: '[Team 한줄로] 안내 3' })).body.limit).toBe('minute');
  });

  it('한국 날짜 = 잠금 뒤 시각으로 판정 — 어제(한국) 자정 직전 20통은 오늘 셈 밖', async () => {
    const phone = '01000001207';
    await query(
      `INSERT INTO team_notice_sends (audience, phone_hash, created_at)
       SELECT 'staff', $1, least((date_trunc('day', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul') - interval '1 second', now() - interval '2 minutes') FROM generate_series(1, 20)`,
      [sha(phone)],
    );
    expect((await door('POST', '/v1/notice', { phone, text: '[Team 한줄로] 안내' })).status).toBe(200);
    await query(`DELETE FROM team_notice_sends`);
  });
});

describe('목록 · 결과 · 청구 문', () => {
  let A = ''; let B = ''; let OFF = ''; let OWNER = '';
  const SCHED = daysAgo(1);
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    A = await company();
    B = await company({ billing_type: 'postpaid' });
    OFF = await company({}, false);
    const camp = async (key: string, co: string, over: Record<string, unknown>) => {
      ids[key] = randomUUID();
      await insertMinimalRow(pool, 'campaigns', { id: ids[key], company_id: co, campaign_name: key, message_type: 'SMS', send_channel: 'sms', ...over });
    };
    await camp('done', A, { status: 'completed', result_final: true, sent_count: 10, success_count: 9, fail_count: 1, target_count: 10, message_content: '  한빛 세일\r\n오늘만 ', scheduled_at: SCHED });
    await camp('alim', A, { status: 'sending', send_channel: 'alimtalk', message_type: 'LMS', result_final: false, target_count: 5, message_content: '알림톡 안내', sent_at: daysAgo(2) });
    await camp('draft', A, { status: 'draft', message_content: '초안', scheduled_at: daysAgo(1) });
    await camp('cancel', A, { status: 'cancelled', message_content: '취소', scheduled_at: daysAgo(1) });
    await camp('prep', A, { status: 'sending', send_phase: 'preparing', message_content: '준비', sent_at: daysAgo(1) });
    await camp('old', A, { status: 'completed', result_final: true, message_content: '옛 발송', scheduled_at: daysAgo(40) });
    await camp('other', B, { status: 'completed', result_final: true, sent_count: 3, success_count: 3, fail_count: 0, message_content: '다른 회사', scheduled_at: daysAgo(1) });
    for (const [n, clicks] of [[1, 3], [2, 4]] as const) {
      await insertMinimalRow(pool, 'message_short_urls', { hash: `tb2${n}${Date.now().toString(36)}`.slice(0, 10), full_url: `https://example.invalid/${n}`, company_id: A, campaign_id: ids.done, click_count: clicks });
    }
    ids.mail = randomUUID();
    await insertMinimalRow(pool, 'email_campaigns', { id: ids.mail, company_id: A, name: '12월 소식', subject: '12월 소식', html_body: '<p>본문</p>', text_body: '본문', status: 'completed', sent_at: daysAgo(2), sent_count: 5, open_count: 2, click_count: 1, bounce_count: 1 });
    ids.mailDraft = randomUUID();
    await insertMinimalRow(pool, 'email_campaigns', { id: ids.mailDraft, company_id: A, name: '초안', subject: '초안', html_body: '<p>x</p>', status: 'draft' });
    ids.dm = randomUUID();
    const owner = OWNER = randomUUID();
    await insertMinimalRow(pool, 'users', { id: owner, company_id: A, login_id: `tb2_${Date.now().toString(36)}`, user_type: 'admin', status: 'active', is_active: true, is_system: false, name: '다리 담당', phone: '01000001209' });
    await insertMinimalRow(pool, 'dm_pages', { id: ids.dm, company_id: A, created_by: owner, title: '겨울 DM', view_count: 12 });
    for (let i = 0; i < 2; i++) {
      const cust = randomUUID();
      await insertMinimalRow(pool, 'customers', { id: cust, company_id: A, phone: `0100000130${i}` });
      await insertMinimalRow(pool, 'dm_recipient_tokens', { dm_id: ids.dm, company_id: A, customer_id: cust, campaign_id: ids.done, token: `tb2tok${i}${Date.now().toString(36)}`, created_at: daysAgo(1) });
    }
  }, 120_000);

  it('Team 꺼짐 403 · 꼴 400', async () => {
    expect((await door('GET', `/v1/campaigns?companyId=${OFF}&since=${daysAgo(30).toISOString()}`)).body.error).toBe('TEAM_BRIDGE_OFF');
    expect((await door('GET', `/v1/campaigns?companyId=${A}&since=어제`)).status).toBe(400);
    expect((await door('POST', '/v1/results', { companyId: A, refs: [{ type: 'sns', id: 'x' }] })).status).toBe(400);
    expect((await door('POST', '/v1/results', { companyId: A, refs: Array.from({ length: 201 }, () => ({ type: 'campaign', id: ids.done })) })).status).toBe(400);
    expect((await door('GET', `/v1/billing?companyId=${A}&month=2026-13`)).status).toBe(400);
  });

  it('목록 = 보낸 · 보내는 · 예약 발송만(초안 · 취소 · 준비 중 · 30일 밖 · 다른 회사 0) · 글 해시 = 정규화 글의 sha256 · 채널 말', async () => {
    const r = await door('GET', `/v1/campaigns?companyId=${A}&since=${daysAgo(90).toISOString()}`);
    expect(r.status).toBe(200);
    const byId = new Map(r.body.items.map((x: any) => [x.id, x]));
    expect([...byId.keys()].sort()).toEqual([ids.done, ids.alim, ids.mail, ids.dm].sort());
    expect(byId.get(ids.done)).toEqual({ type: 'campaign', id: ids.done, head: '한빛 세일 오늘만', textHash: sha('한빛 세일\n오늘만'), channel: 'sms', sendAt: SCHED.toISOString(), recipients: 10, proxy: false, floorAt: SCHED.toISOString() });   // floorAt = §26-10 D-1-2(끝난 예약 발송 = 예약 시각)
    expect(byId.get(ids.alim)).toMatchObject({ type: 'campaign', channel: 'kakao', textHash: sha('알림톡 안내'), recipients: 5 });
    expect(byId.get(ids.mail)).toMatchObject({ type: 'email', head: '12월 소식', textHash: sha('12월 소식\n본문'), channel: 'email', recipients: 5 });
    expect(byId.get(ids.dm)).toMatchObject({ type: 'dm', head: '겨울 DM', textHash: sha('겨울 DM'), channel: 'mobile_dm', recipients: 2 });
  });

  it('결과 = 그 회사 것만(다른 회사 · 없는 참조 · uuid 아닌 참조 = 답에 없음) · 문자 = 확정 캐시 · 링크 수 · 클릭 / 이메일 / DM = 열람 + 실어 보낸 캠페인 숫자', async () => {
    const r = await door('POST', '/v1/results', { companyId: A, refs: [
      { type: 'campaign', id: ids.done }, { type: 'campaign', id: ids.other }, { type: 'campaign', id: 'not-a-uuid' }, { type: 'campaign', id: ids.done },
      { type: 'email', id: ids.mail }, { type: 'dm', id: ids.dm }, { type: 'dm', id: randomUUID() },
    ] });
    expect(r.status).toBe(200);
    expect(r.body.items).toHaveLength(3);
    const byKey = new Map(r.body.items.map((x: any) => [`${x.type}:${x.id}`, x]));
    expect(byKey.get(`campaign:${ids.done}`)).toEqual({ type: 'campaign', id: ids.done, sent: 10, success: 9, fail: 1, pending: 0, opened: null, clicked: 7, costKrw: null, linkCount: 2, final: true });
    expect(byKey.get(`email:${ids.mail}`)).toEqual({ type: 'email', id: ids.mail, sent: 5, success: null, fail: 1, pending: null, opened: 2, clicked: 1, costKrw: null, linkCount: null, final: true });
    expect(byKey.get(`dm:${ids.dm}`)).toEqual({ type: 'dm', id: ids.dm, sent: 10, success: 9, fail: 1, pending: 0, opened: 12, clicked: null, costKrw: null, linkCount: null, final: true });
  });

  it('청구 = 그 달 발행 장(메일 나간 것만 · 살아 있는 토큰 주소) · 추가 항목 · 대행료 합 · 선불 잔액 · 입금 요청(소명할 줄 = 나이 무관 · 그 밖 90일 · 사유 원문 0)', async () => {
    await query(`UPDATE companies SET balance = 12345.6 WHERE id = $1`, [A]);
    const sent = randomUUID(); const draft = randomUUID();
    await insertMinimalRow(pool, 'billings', { id: sent, company_id: A, billing_year: 2026, billing_month: 11, total_amount: 55000.4, status: 'confirmed', emailed_at: new Date() });
    await insertMinimalRow(pool, 'billings', { id: draft, company_id: A, user_id: OWNER, billing_year: 2026, billing_month: 11, total_amount: 1, status: 'draft' });
    await insertMinimalRow(pool, 'invoice_confirmations', { billing_id: sent, company_id: A, token: 'aa11', superseded_at: new Date(), created_at: daysAgo(3) });
    await insertMinimalRow(pool, 'invoice_confirmations', { billing_id: sent, company_id: A, token: 'bb22', created_at: daysAgo(2) });
    await insertMinimalRow(pool, 'billing_extra_items', { company_id: A, period_month: '2026-11-01', kind: 'manual', label: 'Team 한줄로 대행료', supply_amount: 300000, quantity: 1 });
    await insertMinimalRow(pool, 'billing_extra_items', { company_id: A, period_month: '2026-11-01', kind: 'manual', label: '단축 URL 제작', supply_amount: 50000, quantity: 2 });
    await insertMinimalRow(pool, 'billing_extra_items', { company_id: A, period_month: '2026-10-01', kind: 'manual', label: 'Team 한줄로 대행료', supply_amount: 999, quantity: 1 });
    const held = randomUUID(); const recent = randomUUID(); const oldDone = randomUUID();
    await insertMinimalRow(pool, 'deposit_requests', { id: held, company_id: A, amount: 100000, depositor_name: '나대표', status: 'pending', held_reason: '입금자명 다름 원문', explanation_note: '가족 계좌', created_at: daysAgo(200) });
    await insertMinimalRow(pool, 'deposit_requests', { id: recent, company_id: A, amount: 50000, depositor_name: null, status: 'approved', created_at: daysAgo(10) });
    await insertMinimalRow(pool, 'deposit_requests', { id: oldDone, company_id: A, amount: 70000, depositor_name: '나대표', status: 'approved', created_at: daysAgo(100) });
    const r = await door('GET', `/v1/billing?companyId=${A}&month=2026-11`);
    expect(r.status).toBe(200);
    expect(r.body.issued).toEqual([{ id: sent, month: '2026-11', totalKrw: 55000, status: 'confirmed', url: 'https://hanjul.ai/api/invoice-view/bb22' }]);
    expect(r.body.extra).toEqual([{ label: 'Team 한줄로 대행료', amountKrw: 300000, teamFee: true }, { label: '단축 URL 제작', amountKrw: 100000, teamFee: false }]);
    expect(r.body.teamFee).toBe(300000);
    expect(r.body.balance).toBe(12346);
    expect(r.body.deposits.map((d: any) => d.id)).toEqual([recent, held]);
    expect(r.body.deposits[0]).toMatchObject({ amount: 50000, depositorName: '', status: 'approved', reviewRequired: false, explained: false });
    expect(r.body.deposits[1]).toMatchObject({ amount: 100000, depositorName: '나대표', status: 'pending', reviewRequired: true, explained: true });
    expect(JSON.stringify(r.body)).not.toContain('입금자명 다름 원문');
    const post = await door('GET', `/v1/billing?companyId=${B}&month=2026-11`);
    expect(post.body).toEqual({ issued: [], extra: [], teamFee: null, balance: null, deposits: [] });
  });

  it('청구 입금 = 최근 줄이 200건을 넘어도 소명할 보류 줄은 빠지지 않는다', async () => {
    const C = await company();
    const held = randomUUID();
    await insertMinimalRow(pool, 'deposit_requests', { id: held, company_id: C, amount: 10000, depositor_name: '나대표', status: 'pending', held_reason: '입금자명 다름', created_at: daysAgo(200) });
    for (let i = 0; i < 205; i++) await insertMinimalRow(pool, 'deposit_requests', { company_id: C, amount: 1000 + i, depositor_name: '나대표', status: 'approved', created_at: daysAgo(1) });
    const d = (await door('GET', `/v1/billing?companyId=${C}&month=2026-11`)).body.deposits;
    expect(d).toHaveLength(201);
    expect(d[200]).toMatchObject({ id: held, reviewRequired: true });
  }, 120_000);

  it('이메일 목록 = 보낸 시각 기준 — 오래전에 만들고 최근에 보낸 메일이 만든 순 200건 뒤에 있어도 나온다', async () => {
    const C = await company();
    for (let i = 0; i < 200; i++) await insertMinimalRow(pool, 'email_campaigns', { company_id: C, name: `초안 ${i}`, subject: `초안 ${i}`, html_body: '<p>x</p>', status: 'draft', created_at: daysAgo(100) });
    const late = randomUUID();
    await insertMinimalRow(pool, 'email_campaigns', { id: late, company_id: C, name: '늦게 보낸 소식', subject: '늦게 보낸 소식', html_body: '<p>본문</p>', text_body: '본문', status: 'completed', sent_count: 3, created_at: daysAgo(200), sent_at: daysAgo(1) });
    const items = (await door('GET', `/v1/campaigns?companyId=${C}&since=${daysAgo(30).toISOString()}`)).body.items;
    expect(items).toEqual([expect.objectContaining({ type: 'email', id: late, head: '늦게 보낸 소식', textHash: sha('늦게 보낸 소식\n본문'), recipients: 3 })]);
  }, 120_000);

  it('이메일 보낸 시각 — 31일 전 예약이 실패한 뒤 오늘 즉시 다시 보낸 메일 = 목록에 나오고 보낸 시각 = 오늘 · 예약 중 메일 = 예약 시각', async () => {
    const C = await company();
    const resent = randomUUID(); const pending = randomUUID();
    const sentAt = new Date(Date.now() - 2 * 3600_000); const due = new Date(Date.now() + 2 * 86_400_000);
    await insertMinimalRow(pool, 'email_campaigns', { id: resent, company_id: C, name: '다시 보낸 소식', subject: '다시 보낸 소식', html_body: '<p>x</p>', status: 'completed', sent_count: 4, created_at: daysAgo(40), scheduled_at: daysAgo(31), sent_at: sentAt, updated_at: sentAt });
    await insertMinimalRow(pool, 'email_campaigns', { id: pending, company_id: C, name: '예약 소식', subject: '예약 소식', html_body: '<p>x</p>', status: 'scheduled', created_at: daysAgo(1), scheduled_at: due });
    const items = (await door('GET', `/v1/campaigns?companyId=${C}&since=${daysAgo(30).toISOString()}`)).body.items;
    const byId = new Map(items.map((x: any) => [x.id, x]));
    expect(byId.get(resent)).toMatchObject({ type: 'email', sendAt: sentAt.toISOString() });
    expect(byId.get(pending)).toMatchObject({ type: 'email', sendAt: due.toISOString() });
  }, 120_000);

  it('이메일 보낸 시각 — 실제 선점 · 발송 엔진 · 선점 직후 · 보내는 중(다음 배치가 몇 분 뒤) · 끝난 뒤 모두 같은 값 · 예약 도래 = 예약 시각 · 즉시 다시 보내기 = 선점한 때 · 선점 없는 플래너 길 = 엔진이 시작한 때', async () => {
    const C = await company();
    const due = new Date(Date.now() - 10 * 60_000);   // 10분 전에 도래한 예약
    const sched = randomUUID(); const again = randomUUID(); const plan = randomUUID();
    const mail = { company_id: C, html_body: '<p>x</p>' };
    await insertMinimalRow(pool, 'email_campaigns', { ...mail, id: sched, name: '예약 도래 소식', subject: '예약 도래 소식', status: 'scheduled', created_at: daysAgo(2), scheduled_at: due,
      target_spec: JSON.stringify({ type: 'list', recipients: [{ email: 'b2-sched@example.invalid' }] }) });
    // 31일 전 시도의 기준 시각이 남은 실패 메일(오늘 즉시 다시 보냄) · 앞선 시도가 보내는 중에 멈춘 플래너 메일(35일 전 값 · 정체 복구 전에 「다시 시작」 = 선점 없이 엔진)
    await insertMinimalRow(pool, 'email_campaigns', { ...mail, id: again, name: '다시 보낸 소식', subject: '다시 보낸 소식', status: 'failed', created_at: daysAgo(40), scheduled_at: daysAgo(31), send_base_at: daysAgo(31) });
    await insertMinimalRow(pool, 'email_campaigns', { ...mail, id: plan, name: '플래너 소식', subject: '플래너 소식', status: 'sending', created_at: daysAgo(40), send_base_at: daysAgo(35), updated_at: new Date(Date.now() - 10 * 60_000) });
    const list = async () => new Map(((await door('GET', `/v1/campaigns?companyId=${C}&since=${daysAgo(30).toISOString()}`)).body.items as any[]).map((x) => [x.id, x.sendAt]));
    const statusOf = async (id: string) => (await query(`SELECT status FROM email_campaigns WHERE id = $1::uuid`, [id])).rows[0].status;
    const during: Record<string, unknown> = {};
    let current = '';
    // 메일 서버가 받는 순간 = 보내는 중 · 다음 배치가 5분 뒤에 끝난 것처럼 진행 시각을 미룬 뒤 목록을 본다(옛 = 보낸 시각이 진행 시각으로 바뀜)
    ctl.onSend = async () => {
      await query(`UPDATE email_campaigns SET updated_at = NOW() + interval '5 minutes' WHERE id = $1::uuid`, [current]);
      during[current] = (await list()).get(current);
    };
    const near = (v: unknown, before: number, after: number) => {
      const t = Date.parse(String(v));
      expect(t).toBeGreaterThanOrEqual(before - 2000);
      expect(t).toBeLessThanOrEqual(after + 2000);
    };
    try {
      // 예약 도래 = 예약 일꾼 그대로(선점 → 받는 사람 → 엔진은 기다리지 않고 시작)
      current = sched;
      expect((await sweepScheduledEmailsOnce()).dispatched).toBe(1);
      const afterClaim = (await list()).get(sched);
      for (let i = 0; i < 100 && (await statusOf(sched)) !== 'completed'; i++) await new Promise((r) => setTimeout(r, 100));
      expect(await statusOf(sched)).toBe('completed');
      expect(afterClaim).toBe(due.toISOString());
      expect(during[sched]).toBe(due.toISOString());
      expect((await list()).get(sched)).toBe(due.toISOString());

      // 즉시 다시 보내기 = 즉시 발송 라우트와 같은 선점(조각 emailSendingSet) → 선점 직후 목록에 오늘로 나온다 → 엔진은 그 값 그대로
      current = again;
      const before = Date.now();
      expect((await query(`UPDATE email_campaigns SET ${await emailSendingSet()} WHERE id = $1::uuid AND company_id = $2::uuid AND status <> 'sending' RETURNING id`, [again, C])).rows).toHaveLength(1);
      const claimed = (await list()).get(again);
      near(claimed, before, Date.now());
      await sendEmailCampaign({ campaignId: again, recipients: [{ email: 'b2-again@example.invalid' }], immediate: true, claimed: true });
      expect(during[again]).toBe(claimed);
      expect((await list()).get(again)).toBe(claimed);

      // 플래너 다시 시작 = 선점 없이 엔진 → 앞선 시도가 보내는 중에 멈춰 있어도 엔진이 보내는 중으로 바꾸는 때(35일 전 값을 덮음)
      current = plan;
      const b2 = Date.now();
      await sendEmailCampaign({ campaignId: plan, recipients: [{ email: 'b2-plan@example.invalid' }], immediate: true, notifyFailure: false });
      near(during[plan], b2, Date.now());
      expect((await list()).get(plan)).toBe(during[plan]);
    } finally {
      ctl.onSend = null;
    }
  }, 120_000);
});

describe('지난 발송 문 /v1/past(★ 2027-01-02 T28)', () => {
  let P = '';
  const ask = (body: object) => door('POST', '/v1/past', { companyId: P, before: new Date().toISOString(), ...body });
  const texts = (r: { body: any }) => r.body.items.map((x: any) => x.text);

  beforeAll(async () => {
    P = await company();
    const camp = (text: string, over: Record<string, unknown>) => insertMinimalRow(pool, 'campaigns', { id: randomUUID(), company_id: P, campaign_name: '지난', message_type: 'LMS', send_channel: 'sms', status: 'completed', result_final: true, sent_count: 10, success_count: 9, fail_count: 1, target_count: 12, message_content: text, ...over });
    await camp('(광고) 설 선물 세트 30% 할인', { message_subject: '설맞이 안내', scheduled_at: '2026-02-01T01:00:00Z' });
    await camp('가을 신상이 나왔어요', { sent_at: '2026-10-05T01:00:00Z', scheduled_at: null, message_type: 'SMS' });
    await camp('알림톡 배송 안내', { send_channel: 'alimtalk', scheduled_at: '2026-11-05T01:00:00Z' });
    await camp('아직 안 나간 것', { status: 'scheduled', scheduled_at: '2026-12-01T01:00:00Z' });
    await camp('실패한 것', { status: 'completed', send_phase: 'failed', scheduled_at: '2026-12-01T01:00:00Z' });
    const other = await company();
    await insertMinimalRow(pool, 'campaigns', { id: randomUUID(), company_id: other, campaign_name: '남', message_type: 'SMS', send_channel: 'sms', status: 'completed', message_content: '다른 회사 설 선물', scheduled_at: '2026-02-01T01:00:00Z' });
  }, 120_000);

  it('끝난 발송만 새것부터 · 그 회사 것만 · 글 전체 · 숫자 = 결과 문과 같은 값', async () => {
    const r = await ask({});
    expect(texts(r)).toEqual(['알림톡 배송 안내', '가을 신상이 나왔어요', '(광고) 설 선물 세트 30% 할인']);
    expect(r.body.next).toBeNull();
    expect(r.body.items[2]).toMatchObject({ channel: 'lms', subject: '설맞이 안내', sentAt: '2026-02-01T01:00:00.000Z', recipients: 12, success: 9, clicked: null });
    expect(r.body.items.map((x: any) => x.channel)).toEqual(['kakao', 'sms', 'lms']);
  });
  it('찾는 말(띄어쓰기 · 대소문자 무시 · 모두 든 것) · 기간 · Team 을 연 때 앞만 · 꼴 밖 400 · 꺼진 회사 403', async () => {
    expect(texts(await ask({ words: ['선물세트', '설맞이'] }))).toEqual(['(광고) 설 선물 세트 30% 할인']);
    expect(texts(await ask({ words: ['선물세트', '가을'] }))).toEqual([]);
    expect(texts(await ask({ words: ['30%'] }))).toHaveLength(1);
    expect(texts(await ask({ words: ['안내(광고)'] }))).toEqual([]); // 제목 끝과 글 앞을 이은 말은 없는 말이다
    expect(texts(await ask({ from: '2026-10-01T00:00:00+09:00', to: '2026-11-01T00:00:00+09:00' }))).toEqual(['가을 신상이 나왔어요']);
    expect(texts(await ask({ before: '2026-10-05T01:00:00Z' }))).toEqual(['(광고) 설 선물 세트 30% 할인']);
    for (const bad of [{ before: '어제' }, { before: null }, { words: '설' }, { words: [1] }, { words: Array(11).fill('가') }, { cursor: 'x' }, { cursor: '2026-10-05T01:00:00.000000Z|zz' }]) expect((await ask(bad)).status).toBe(400);
    expect((await door('POST', '/v1/past', { companyId: P, before: new Date().toISOString() }, 'wrong')).status).toBe(401);
    expect((await door('POST', '/v1/past', { companyId: await company({}, false), before: new Date().toISOString() })).body.error).toBe('TEAM_BRIDGE_OFF');
  });
  it('쪽 = 50개씩 · 같은 시각의 줄이 쪽 사이에서 빠지거나 겹치지 않는다', async () => {
    const many = await company();
    for (let i = 0; i < 53; i++) await insertMinimalRow(pool, 'campaigns', { id: randomUUID(), company_id: many, campaign_name: 'n', message_type: 'SMS', send_channel: 'sms', status: 'completed', result_final: true, message_content: `글 ${i}`, scheduled_at: '2026-05-01T01:00:00.123456Z' });
    const one = await ask({ companyId: many });
    const two = await ask({ companyId: many, cursor: one.body.next });
    expect([one.body.items.length, two.body.items.length, two.body.next]).toEqual([50, 3, null]);
    expect(new Set([...texts(one), ...texts(two)]).size).toBe(53);
  });
});
