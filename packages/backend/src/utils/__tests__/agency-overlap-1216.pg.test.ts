// replaces: none
/**
 * ★ 2026-12-16 C191 대행발송 같은 날 겹치는 접수 — 실 PostgreSQL 판(설계서 docs/2026-12-16-agency-overlap-confirm-design.md §7 T4 · T5).
 *   T4 찾기 = 같은 회사 · 서울 날짜 · 작은 쪽 절반 · 취소 · 만료 제외 · 취소 중 = 기다림 · 나감 = 대상 아님 · 범위(관리자 = 회사 전체 · 그 밖 = 같은 계정)
 *   T5 승인 = 확인값 없음 409 · 둘 다 · 앞 접수 취소 · 먼저 접수 건은 취소 못 함 · 목록 바뀜 · 취소 중 · 취소 기다림 · 취소 실패 · 링크 · 동시 · 정리 뒤 오류
 *   가짜 = 발신 인증(꺼짐) · 적재 워커 깨움 · 번호 = 도달 불가 합성 값(010-0000-xxxx) · 문자 0.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';

vi.mock('../sender-auth', async (orig) => ({
  ...(await orig<any>()),
  isSenderAuthEnforced: vi.fn(() => false),
  checkSenderAuthGate: vi.fn(async () => ({ ok: true })),
}));
vi.mock('../agency-send-worker', async (orig) => ({ ...(await orig<any>()), triggerAgencySendDispatch: vi.fn() }));

import { randomUUID } from 'crypto';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { approveAgencyRequestTx } from '../agency-send-approve';
import { overrideSpamBlockTx } from '../agency-send-change';
import { cancelAgencyRequestTx } from '../agency-send-cancel';
import { findAgencyOverlaps, agencyOverlapNoticeLine, loadAgencyOverlapCounts } from '../agency-send-overlap';

const PHONE = '01000000000';
/** 서울 날짜 기준 days 뒤 hh:mm(서울) */
const kst = (days: number, hh: number, mm = 0) => {
  const k = new Date(Date.now() + 9 * 3_600_000);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + days, hh - 9, mm));
};
const SEND = kst(3, 13);

async function company(): Promise<{ co: string; admin: string; userA: string; userB: string }> {
  const co = randomUUID(); const admin = randomUUID(); const userA = randomUUID(); const userB = randomUUID();
  await insertMinimalRow(pool, 'companies', { id: co });
  for (const [id, t] of [[admin, 'admin'], [userA, 'user'], [userB, 'user']] as const) {
    await insertMinimalRow(pool, 'users', { id, company_id: co, user_type: t, is_active: true, login_id: `t-c191-${id.slice(0, 8)}` });
  }
  return { co, admin, userA, userB };
}

/** 접수 한 건 + 명단(번호 from..to · 010-0000-xxxx) */
async function req(o: {
  co: string; by: string | null; from: number; to: number; status?: string; createdAt?: Date; requestedAt?: Date;
  file?: string; dispatchKey?: string | null; marker?: boolean;
}): Promise<string> {
  const id = randomUUID();
  const n = o.to - o.from + 1;
  await insertMinimalRow(pool, 'agency_send_requests', {
    id, company_id: o.co, created_by: o.by, status: o.status ?? 'awaiting_approval', source: 'screen', content_version: 2, revision: 5,
    original_content: '(광고) 겹침 시험\n무료 수신거부 080-000-0000', current_content: '(광고) 겹침 시험\n무료 수신거부 080-000-0000',
    file_name: o.file ?? '겹침 시험.xlsx', message_type: 'SMS', callback_number: '0221231216', manager_phone: PHONE, phone_column: '전화번호',
    requested_at: o.requestedAt ?? SEND, recipient_count: n, created_at: o.createdAt ?? new Date(),
    approval_requested_at: new Date(Date.now() - 3_600_000),
    ...(o.dispatchKey ? { dispatch_key: o.dispatchKey } : {}),
    ...(o.marker ? { last_test_result: JSON.stringify({ round: 3, spamOverridable: { version: 2, submitted: '(광고) 처음 문안\n무료 수신거부 080-000-0000', checkedAt: new Date().toISOString(), submittedTested: true } }) } : {}),
  });
  await pool.query(
    `INSERT INTO agency_send_recipients (request_id, row_no, phone, vars)
     SELECT $1::uuid, g, '0100000' || lpad(g::text, 4, '0'), '{}'::jsonb FROM generate_series($2::int, $3::int) g`,
    [id, o.from, o.to],
  );
  return id;
}
const rowOf = async (id: string) => (await pool.query(`SELECT * FROM agency_send_requests WHERE id = $1`, [id])).rows[0];
const eventsOf = async (id: string, kind: string) => (await pool.query(`SELECT payload FROM agency_send_events WHERE request_id = $1 AND kind = $2`, [id, kind])).rows;
const ago = (min: number) => new Date(Date.now() - min * 60_000);
const screen = (c: { admin: string }) => ({ via: 'screen' as const, userId: c.admin, ownerUserId: null, userType: 'company_admin' });
const approveScreen = (c: { co: string; admin: string }, id: string, revision: number, overlapAck?: unknown) =>
  approveAgencyRequestTx({ requestId: id, revision, companyId: c.co, approvedBy: c.admin, via: 'screen', ownerUserId: null, userType: 'company_admin', overlapAck });
const ackOf = async (id: string, choice: 'both' | 'cancel_others', c: { admin: string }) => {
  const v = await findAgencyOverlaps(await rowOf(id), screen(c));
  return { choice, items: v.items.map((i) => ({ id: i.id, revision: i.revision })) };
};
async function waitLockWaiters(n: number) {
  for (let i = 0; i < 100; i += 1) {
    const r = await pool.query(`SELECT count(*)::int AS c FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`);
    if (r.rows[0].c >= n) return;
    await new Promise((s) => setTimeout(s, 50));
  }
  throw new Error(`잠금 대기 ${n} 에 닿지 않음`);
}

describe('T4 찾기(실 PG)', () => {
  let c: Awaited<ReturnType<typeof company>>;
  beforeAll(async () => { c = await company(); });

  it('작은 쪽 절반 · 다른 회사 · 취소 · 만료 · 다른 서울 날짜 · 절반 미만 = 빠짐', async () => {
    const base = await req({ co: c.co, by: c.userA, from: 1, to: 10 });
    const big = await req({ co: c.co, by: c.userA, from: 1, to: 40, createdAt: ago(60) });          // 10/10 겹침(큰 명단 안)
    await req({ co: c.co, by: c.userA, from: 7, to: 30, createdAt: ago(50) });                         // 4/10 = 빠짐
    await req({ co: c.co, by: c.userA, from: 1, to: 10, status: 'expired', createdAt: ago(40) });
    await req({ co: c.co, by: c.userA, from: 1, to: 10, status: 'cancelled', createdAt: ago(30) });
    await req({ co: c.co, by: c.userA, from: 1, to: 10, requestedAt: kst(4, 13), createdAt: ago(20) });
    const other = await company();
    await req({ co: other.co, by: other.userA, from: 1, to: 10, createdAt: ago(10) });
    const v = await findAgencyOverlaps(await rowOf(base), screen(c));
    expect(v.items.map((i) => [i.id, i.overlap])).toEqual([[big, 10]]);
    expect(v.items[0]).toMatchObject({ earlier: true, target: true, gone: false, recipientCount: 40 });
    expect(v.cancelable).toBe(true);
    expect(v.targets).toEqual([big]);
  });

  it('서울 날짜 경계 = 23:30 과 다음 날 00:30 은 다른 날 · 같은 날 00:30 은 같은 날', async () => {
    const late = await req({ co: c.co, by: c.userB, from: 101, to: 110, requestedAt: kst(5, 23, 30) });
    const nextDay = await req({ co: c.co, by: c.userB, from: 101, to: 110, requestedAt: kst(6, 0, 30), createdAt: ago(5) });
    const sameDay = await req({ co: c.co, by: c.userB, from: 101, to: 110, requestedAt: kst(5, 0, 30), createdAt: ago(6) });
    const ids = (await findAgencyOverlaps(await rowOf(late), screen(c))).items.map((i) => i.id);
    expect(ids).toContain(sameDay);
    expect(ids).not.toContain(nextDay);
  });

  it('취소 중 = 기다림 · 나감 = 대상 아님 · 나중 접수 = 대상 아님(취소 사유)', async () => {
    const d = await company();
    const mine = await req({ co: d.co, by: d.userA, from: 1, to: 10, createdAt: ago(30) });
    const cancelling = await req({ co: d.co, by: d.userA, from: 1, to: 10, status: 'cancelling', createdAt: ago(40) });
    const sent = await req({ co: d.co, by: d.userA, from: 1, to: 10, status: 'sent', createdAt: ago(50) });
    const later = await req({ co: d.co, by: d.userA, from: 1, to: 10, createdAt: ago(10) });
    const v = await findAgencyOverlaps(await rowOf(mine), screen(d));
    expect(v.waiting).toBe(true);
    const byId = Object.fromEntries(v.items.map((i) => [i.id, i]));
    expect(byId[cancelling]).toMatchObject({ target: false, earlier: true });
    expect(byId[sent]).toMatchObject({ gone: true, target: false });
    expect(byId[later]).toMatchObject({ earlier: false, target: false, cancel: { ok: false } });
    expect(v.targets).toEqual([]);
    expect(v.cancelable).toBe(false);
  });

  it('범위 = 관리자 화면은 회사 전체 · 일반 사용자 · 링크 · 문자 = 같은 계정만 · 링크 이름 = 담당자일 때만', async () => {
    const d = await company();
    const a = await req({ co: d.co, by: d.userA, from: 1, to: 10 });
    const bOther = await req({ co: d.co, by: d.userB, from: 1, to: 10, createdAt: ago(30), file: '다른 계정.xlsx' });
    const aSame = await req({ co: d.co, by: d.userA, from: 1, to: 10, createdAt: ago(20), file: '같은 계정.xlsx' });
    const row = await rowOf(a);
    expect((await findAgencyOverlaps(row, screen(d))).items.map((i) => i.id).sort()).toEqual([bOther, aSame].sort());
    expect((await findAgencyOverlaps(row, { via: 'screen', userId: d.userA, ownerUserId: d.userA })).items.map((i) => i.id)).toEqual([aSame]);
    expect((await findAgencyOverlaps(row, { via: 'system' })).items.map((i) => [i.id, i.label])).toEqual([[aSame, '']]);
    expect((await findAgencyOverlaps(row, { via: 'link', phone: PHONE })).items.map((i) => i.label)).toEqual(['같은 계정.xlsx']);
    expect((await findAgencyOverlaps(row, { via: 'link', phone: '01000009999' })).items.map((i) => i.label)).toEqual(['같은 계정의 다른 접수']);
    const nobody = await req({ co: d.co, by: null, from: 1, to: 10 });
    expect((await findAgencyOverlaps(await rowOf(nobody), { via: 'system' })).items).toEqual([]);
  });

  it('승인 요청 문자 한 줄 · 운영 내역 건수', async () => {
    const d = await company();
    const a = await req({ co: d.co, by: d.userA, from: 1, to: 10 });
    const b = await req({ co: d.co, by: d.userA, from: 1, to: 10, createdAt: ago(10) });
    const alone = await req({ co: d.co, by: d.userA, from: 501, to: 510 });
    expect(await agencyOverlapNoticeLine(await rowOf(a))).toBe('같은 날 13:00에 보낼 다른 접수와 받는 분 10명이 겹칩니다. 승인할 때 둘 다 보낼지 고르게 됩니다.');
    expect(await agencyOverlapNoticeLine(await rowOf(alone))).toBe('');
    const counts = await loadAgencyOverlapCounts([await rowOf(a), await rowOf(b), await rowOf(alone)]);
    expect([counts.get(a), counts.get(b), counts.get(alone)]).toEqual([1, 1, undefined]);
  });
});

describe('T5 승인(실 PG)', () => {
  it('확인값 없음 = 409 · 상태 · revision 그대로 / 둘 다 = 승인 · 앞 접수 그대로 · 사건에 고른 것', async () => {
    const c = await company();
    const early = await req({ co: c.co, by: c.userA, from: 1, to: 10, createdAt: ago(30) });
    const late = await req({ co: c.co, by: c.userA, from: 1, to: 10 });
    const no = await approveScreen(c, late, 5);
    expect(no).toMatchObject({ ok: false, status: 409, code: 'OVERLAP_ACK_REQUIRED' });
    expect(await rowOf(late)).toMatchObject({ status: 'awaiting_approval', revision: 5 });
    const out = await approveScreen(c, late, 5, await ackOf(late, 'both', c));
    expect(out.ok ? 'ok' : JSON.stringify(out)).toBe('ok');
    expect(await rowOf(early)).toMatchObject({ status: 'awaiting_approval', revision: 5 });
    expect((await eventsOf(late, 'approved'))[0]?.payload?.overlap).toEqual({ choice: 'both', items: 1, cancelled: 0 });   // 건수만 · 다른 접수 id 0(Codex 구현 1R #3)
  });

  it('나중 접수에서 앞 접수 취소 = 앞 건 취소 · 이 건 승인 · 사건에 취소한 건 / 겹침 없는 승인 = 사건 칸 0', async () => {
    const c = await company();
    const early = await req({ co: c.co, by: c.userA, from: 1, to: 10, createdAt: ago(30) });
    const late = await req({ co: c.co, by: c.userA, from: 1, to: 10 });
    const out = await approveScreen(c, late, 5, await ackOf(late, 'cancel_others', c));
    expect(out.ok ? 'ok' : JSON.stringify(out)).toBe('ok');
    const e = await rowOf(early);
    expect(e.status).toBe('cancelled');
    expect(e.cancel_reason).toBe('같은 분들께 나갈 다른 접수를 승인하며 취소');
    expect(await rowOf(late)).toMatchObject({ status: 'approved' });
    expect((await eventsOf(late, 'approved'))[0]?.payload?.overlap).toEqual({ choice: 'cancel_others', items: 1, cancelled: 1 });
    const solo = await req({ co: c.co, by: c.userA, from: 901, to: 910 });
    expect((await approveScreen(c, solo, 5)).ok).toBe(true);
    expect((await eventsOf(solo, 'approved'))[0]?.payload?.overlap).toBeUndefined();
  });

  it('먼저 접수한 건에서 앞 접수 취소 = UNAVAILABLE · 둘 다 그대로 / 링크 = UNAVAILABLE', async () => {
    const c = await company();
    const early = await req({ co: c.co, by: c.userA, from: 1, to: 10, createdAt: ago(30) });
    const late = await req({ co: c.co, by: c.userA, from: 1, to: 10 });
    const out = await approveScreen(c, early, 5, await ackOf(early, 'cancel_others', c));
    expect(out).toMatchObject({ ok: false, code: 'OVERLAP_CANCEL_UNAVAILABLE' });
    const v = await findAgencyOverlaps(await rowOf(late), { via: 'link', phone: PHONE });
    const link = await approveAgencyRequestTx({
      requestId: late, revision: 5, approvedBy: null, via: 'link', link: { phone: PHONE, contentVersion: 2 },
      overlapAck: { choice: 'cancel_others', items: v.items.map((i) => ({ id: i.id, revision: i.revision })) },
    });
    expect(link).toMatchObject({ ok: false, code: 'OVERLAP_CANCEL_UNAVAILABLE' });
    expect([(await rowOf(early)).status, (await rowOf(late)).status]).toEqual(['awaiting_approval', 'awaiting_approval']);
  });

  it('본 목록과 지금이 다름(앞 건 revision 바뀜) = ACK_REQUIRED / 앞 건 취소 중 = PENDING', async () => {
    const c = await company();
    const early = await req({ co: c.co, by: c.userA, from: 1, to: 10, createdAt: ago(30) });
    const late = await req({ co: c.co, by: c.userA, from: 1, to: 10 });
    const ack = await ackOf(late, 'both', c);
    await pool.query(`UPDATE agency_send_requests SET revision = revision + 1 WHERE id = $1`, [early]);
    expect(await approveScreen(c, late, 5, ack)).toMatchObject({ ok: false, code: 'OVERLAP_ACK_REQUIRED' });
    await pool.query(`UPDATE agency_send_requests SET status = 'cancelling' WHERE id = $1`, [early]);
    expect(await approveScreen(c, late, 5, await ackOf(late, 'both', c))).toMatchObject({ ok: false, code: 'OVERLAP_CANCEL_PENDING' });
    expect(await rowOf(late)).toMatchObject({ status: 'awaiting_approval', revision: 5 });
  });

  it('앞 건 취소가 기다림으로 끝남(시도 키만 있음) = 관문 2 PENDING · 이 건 승인 대기 · revision +1', async () => {
    const c = await company();
    const early = await req({ co: c.co, by: c.userA, from: 1, to: 10, createdAt: ago(30), status: 'approved', dispatchKey: randomUUID() });
    const late = await req({ co: c.co, by: c.userA, from: 1, to: 10 });
    const out = await approveScreen(c, late, 5, await ackOf(late, 'cancel_others', c));
    expect(out).toMatchObject({ ok: false, code: 'OVERLAP_CANCEL_PENDING' });
    expect((await rowOf(early)).status).toBe('cancelling');
    expect(await rowOf(late)).toMatchObject({ status: 'awaiting_approval', revision: 6 });
  });

  it('앞 건 취소 실패(잠금 사이 revision 바뀜) = CANCEL_FAILED · 앞 건 그대로 · 이 건 revision +1', async () => {
    const c = await company();
    const early = await req({ co: c.co, by: c.userA, from: 1, to: 10, createdAt: ago(30) });
    const late = await req({ co: c.co, by: c.userA, from: 1, to: 10 });
    const ack = await ackOf(late, 'cancel_others', c);
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query(`UPDATE agency_send_requests SET revision = revision + 1 WHERE id = $1`, [early]);   // 커밋 전 = 관문 1 은 옛 값을 본다
      const p = approveScreen(c, late, 5, ack);
      await waitLockWaiters(1);
      await holder.query('COMMIT');
      const out = await p;
      expect(out).toMatchObject({ ok: false, code: 'OVERLAP_CANCEL_FAILED' });
    } finally { holder.release(); }
    expect(await rowOf(early)).toMatchObject({ status: 'awaiting_approval', revision: 6 });
    expect(await rowOf(late)).toMatchObject({ status: 'awaiting_approval', revision: 6 });
  });

  it('동시 = 앞 건 잠금 동안 승인 · 이 건 자기 취소가 줄 섬 → 승인 · 앞 건 취소 · 자기 취소 409', async () => {
    const c = await company();
    const early = await req({ co: c.co, by: c.userA, from: 1, to: 10, createdAt: ago(30) });
    const late = await req({ co: c.co, by: c.userA, from: 1, to: 10 });
    const ack = await ackOf(late, 'cancel_others', c);
    const holder = await pool.connect();
    let selfCancel: any;
    try {
      await holder.query('BEGIN');
      await holder.query(`SELECT 1 FROM agency_send_requests WHERE id = $1 FOR UPDATE`, [early]);
      const p = approveScreen(c, late, 5, ack);
      await waitLockWaiters(1);
      const q = cancelAgencyRequestTx({ requestId: late, companyId: c.co, reason: '시험', ownerUserId: null, cancelledBy: c.admin, revision: 5 });
      await waitLockWaiters(2);
      await holder.query('COMMIT');
      expect((await p).ok).toBe(true);
      selfCancel = await q;
    } finally { holder.release(); }
    expect(selfCancel).toMatchObject({ ok: false, status: 409 });
    expect((await rowOf(early)).status).toBe('cancelled');
    expect((await rowOf(late)).status).toBe('approved');
  });

  it('정리 뒤 오류(승인 사건 INSERT 실패) = 던짐 · 앞 건 취소 그대로 · 이 건 승인 대기 · revision +1', async () => {
    const c = await company();
    const early = await req({ co: c.co, by: c.userA, from: 1, to: 10, createdAt: ago(30) });
    const late = await req({ co: c.co, by: c.userA, from: 1, to: 10 });
    const ack = await ackOf(late, 'cancel_others', c);
    await pool.query(`CREATE OR REPLACE FUNCTION t_c191_reject() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 't_c191 시험 거절'; END $$`);
    await pool.query(`CREATE TRIGGER t_c191_reject BEFORE INSERT ON agency_send_events FOR EACH ROW WHEN (NEW.kind = 'approved' AND NEW.request_id = '${late}'::uuid) EXECUTE FUNCTION t_c191_reject()`);
    try {
      await expect(approveScreen(c, late, 5, ack)).rejects.toThrow(/t_c191/);
    } finally {
      await pool.query(`DROP TRIGGER IF EXISTS t_c191_reject ON agency_send_events`);
      await pool.query(`DROP FUNCTION IF EXISTS t_c191_reject()`);
    }
    expect((await rowOf(early)).status).toBe('cancelled');
    expect(await rowOf(late)).toMatchObject({ status: 'awaiting_approval', revision: 6 });
  });

  it('처음 문안 그대로 승인도 같은 관문 = 확인값 없음 409 · 앞 접수 취소 = 앞 건 취소 · 이 건 승인', async () => {
    const c = await company();
    const early = await req({ co: c.co, by: c.userA, from: 1, to: 10, createdAt: ago(30) });
    const late = await req({ co: c.co, by: c.userA, from: 1, to: 10, status: 'test_failed', marker: true });
    const actor = { via: 'screen' as const, userId: c.admin, ownerUserId: null };
    const no = await overrideSpamBlockTx({ requestId: late, companyId: c.co, actor, revision: 5 });
    expect(no).toMatchObject({ ok: false, status: 409, code: 'OVERLAP_ACK_REQUIRED' });
    const out = await overrideSpamBlockTx({ requestId: late, companyId: c.co, actor, revision: 5, userType: 'company_admin', overlapAck: await ackOf(late, 'cancel_others', c) });
    expect(out.ok ? 'ok' : JSON.stringify(out)).toBe('ok');
    expect((await rowOf(early)).status).toBe('cancelled');
    expect((await rowOf(late)).status).toBe('approved');
    expect((await eventsOf(late, 'approved'))[0]?.payload?.overlap).toEqual({ choice: 'cancel_others', items: 1, cancelled: 1 });
  });
});
