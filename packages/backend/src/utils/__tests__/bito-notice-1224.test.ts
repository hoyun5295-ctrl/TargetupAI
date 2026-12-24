/**
 * C208 비토 Agent 접속 안내 문자 입구(설계서 docs/2026-12-24-bito-six-tickets-design.md E)
 *   몸통 꼴 · 관문(토큰 + 출발지) · 싣는 줄(발신 대표번호 · LMS · 회사 칸 bito-notice) · 실패 답 = 비토가 다시 정하게 500.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const bulk = vi.hoisted(() => vi.fn(async (_t: string[], rows: any[][], _u?: boolean) => rows.length));
vi.mock('../sms-queue', () => ({
  getAuthSmsTable: async () => 'SMSQ_AUTH_T',
  getTestSmsTables: async () => ['SMSQ_TEST_T'],
  bulkInsertSmsQueue: (...a: any[]) => (bulk as any)(...a),
}));

import bitoSyncRouter from '../../routes/bito-sync';
import { parseBitoNotice } from '../bito-notice';

const TEXT = '[인비토] 가나상사 문자 Agent(gana) 연결이 12/24 09:10부터 끊겨 있습니다.';

describe('몸통 꼴', () => {
  it('휴대폰 숫자 · 「[인비토] 」로 시작하는 1,000자까지만', () => {
    expect(parseBitoNotice({ phone: '01000000001', text: TEXT })).toEqual({ phone: '01000000001', text: TEXT });
    expect(parseBitoNotice({ phone: '01000000001', text: `[인비토] ${'가'.repeat(994)}` })).not.toBeNull();
    for (const bad of [
      null, {}, { phone: '01000000001' }, { phone: '18008125', text: TEXT }, { phone: '010-0000-0001', text: TEXT }, { phone: 1000000001, text: TEXT }, { phone: '82100000001', text: TEXT },
      { phone: '01000000001', text: '아무 글' }, { phone: '01000000001', text: `[인비토] ${'가'.repeat(995)}` }, { phone: ['01000000001'], text: TEXT },
    ]) expect(parseBitoNotice(bad as any)).toBeNull();
  });
});

describe('입구', () => {
  let server: Server;
  let base = '';
  const saved = { token: process.env.BITO_SENDER_SYNC_TOKEN, ips: process.env.BITO_SENDER_SYNC_IPS };
  beforeAll(async () => {
    process.env.BITO_SENDER_SYNC_TOKEN = 'k';
    process.env.BITO_SENDER_SYNC_IPS = '127.0.0.1';
    const app = express();
    app.use(express.json());
    app.use('/api/bito-sync', bitoSyncRouter);
    server = await new Promise<Server>((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/bito-sync/notice`;
  });
  afterAll(() => {
    server.close();
    for (const [k, v] of [['BITO_SENDER_SYNC_TOKEN', saved.token], ['BITO_SENDER_SYNC_IPS', saved.ips]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
  beforeEach(() => { bulk.mockClear(); });
  const post = (body: unknown, token = 'k') => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Bito-Sync-Token': token }, body: JSON.stringify(body) });

  it('한 통 = 대표번호 · LMS · 제목 · 회사 칸 bito-notice', async () => {
    expect((await post({ phone: '01000000001', text: TEXT })).status).toBe(200);
    const [tables, rows, now] = bulk.mock.calls[0];
    expect([tables, now]).toEqual([['SMSQ_AUTH_T'], true]);
    expect(rows).toEqual([['01000000001', '18008125', TEXT, 'L', '비토 Agent 접속 안내', null, '', 'bito-notice', '', '', '']]);
  });

  it('토큰 틀림 · 출발지 밖 · 틀린 몸통 = 싣지 않는다', async () => {
    expect((await post({ phone: '01000000001', text: TEXT }, 'x')).status).toBe(401);
    expect((await post({ phone: '1800', text: TEXT })).status).toBe(400);
    process.env.BITO_SENDER_SYNC_IPS = '10.0.0.1';
    expect((await post({ phone: '01000000001', text: TEXT })).status).toBe(403);
    process.env.BITO_SENDER_SYNC_IPS = '127.0.0.1';
    expect(bulk).not.toHaveBeenCalled();
  });

  it('적재 0건 · 오류 = 500(비토가 못 보낸 것으로 센다)', async () => {
    bulk.mockResolvedValueOnce(0);
    expect((await post({ phone: '01000000001', text: TEXT })).status).toBe(500);
    bulk.mockRejectedValueOnce(new Error('mysql down'));
    expect((await post({ phone: '01000000001', text: TEXT })).status).toBe(500);
  });
});
