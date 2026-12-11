// replaces: none
/**
 * ★ 2026-12-10 C183 대행 메일 잠긴(암호) 첨부 — 실 PostgreSQL 판 처음부터 끝까지(설계서 docs/2026-12-10-agency-mail-locked-excel-design.md §7 시험 5 · 6 · 8 · 9).
 *
 * 메일 한 통 = processMessage 운영 문장 그대로 · 첨부 = 시세이도 꼴(시트 이름 = 날짜 · 요청서 + 명단)을 시험용 Agile 암호기로 잠근 파일.
 *   ① 맞는 암호 없음 = 보류(고객 회신 0 · 회사 칸 비움 · Team 원장 · 고객 화면 0) ② 직원 메일 한 통(링크 · 암호 글자 0)
 *   ③ 링크 = 틀림 · 맞음 → 이어감 ④ 다시 처리 = 평소 접수 · 규칙으로 기억 ⑤ 다음 메일 = 기억으로 바로 ⑥ 본문 「암호: 값」
 *   ⑦ 보류 거친 반려 = 직원에게만 ⑧ 못 여는 잠금 = 직접 처리 ⑨ 직원 메일 여섯 번 실패 = 경보 ⑩ 7일 기한 ⑪ 꺼짐 = 오늘 그대로 ⑫ 링크 라우트 응답
 * 가짜 = 발신자 판정 · 요금제 관문 · 등록 발신번호 · 고객 회신 · 직원 메일 · 경보 원장 · 검사 깨우기(번호는 도달 불가 합성 값 · 문자 0).
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { randomUUID, randomBytes } from 'crypto';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import express from 'express';
import * as XLSX from 'xlsx';

const CO = randomUUID();
const OWNER = randomUUID();
const replies: any[] = [];
const staffMails: Array<{ subject: string; text: string }> = [];
const alerts: any[] = [];
// 서명 키 · 봉인 열쇠 = 시험 전용 값(모듈을 읽기 전에 · 운영 값 0)
const flags = vi.hoisted(() => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'c183-test-only-jwt-secret-0000000000000000';
  process.env.CDP_SECRET_BOX_KEY = '0f'.repeat(32);
  return { off: false, staffOutcome: 'sent' as 'sent' | 'rejected' | 'unknown' };
});

vi.mock('../agency-send-email', async (orig) => ({
  ...(await orig<any>()),
  resolveEmailSender: vi.fn(async () => ({ outcome: 'ok', candidate: { senderId: 'sender-1', companyId: CO, userId: OWNER, label: null, loginId: 't-mail', userName: null } })),
}));
vi.mock('../plan-guard', async (orig) => ({ ...(await orig<any>()), loadPlanContext: vi.fn(async () => ({})), canUseAgencySend: vi.fn(() => true) }));
vi.mock('../callback-filter', async (orig) => ({
  ...(await orig<any>()),
  getRegisteredCallbackSet: vi.fn(async () => new Set(['0200000001'])),
  isCallbackRegistered: vi.fn(async () => true),
}));
vi.mock('../agency-mailer', async (orig) => ({
  ...(await orig<any>()),
  sendAgencyReplyMail: vi.fn(async (m: any) => { replies.push(m); return { outcome: 'sent', detail: '' }; }),
  sendAgencyStaffMail: vi.fn(async (m: any) => { staffMails.push(m); return { outcome: flags.staffOutcome, detail: '' }; }),
}));
vi.mock('../agency-send-intake', async (orig) => ({ ...(await orig<any>()), kickFirstTest: vi.fn() }));
vi.mock('../system-alert', async (orig) => ({
  ...(await orig<any>()),
  persistPassFailures: vi.fn(async (spec: any) => { alerts.push(spec); return true; }),
  flushPassAlerts: vi.fn(async () => 0),
}));
// 꺼짐 시험(⑪) = 봉인 열쇠 없음과 같은 판정 · 그 밖은 실제 판정
vi.mock('../secret-box', async (orig) => {
  const real = await orig<any>();
  return { ...real, secretBoxReady: vi.fn(() => (flags.off ? false : real.secretBoxReady())) };
});

import { pool, query } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { processMessage, markProcessFailure } from '../agency-send-mail-worker';
import { readRecentRejectedIntakes } from '../agency-send-intake';
import { agencyList } from '../team-msg-reads';
import { openSecret } from '../secret-box';
import { sendHoldNotices, closeFinishedHolds, readUnlockInfo, submitUnlockPassword, closeHoldByLink } from '../agency-send-unlock';
import agencyUnlockRoutes from '../../routes/agency-unlock';
import { encryptAgile } from './office-encrypt-fixture';

/** 보낼 시각 = 실행일 7일 뒤 오전 10시(연도 없는 실물 꼴 · 해석기와 같은 현지 시계) */
const SEND_DAY = new Date(Date.now() + 7 * 86_400_000);
const SEND_AT = `${SEND_DAY.getMonth() + 1}월 ${SEND_DAY.getDate()}일 오전 10시`;
/** 이번 달 규칙 암호(받은 시각 = 지금 · 서울) */
const YM6 = (() => { const k = new Date(Date.now() + 9 * 3600 * 1000); return `${k.getUTCFullYear()}${String(k.getUTCMonth() + 1).padStart(2, '0')}`; })();
const RULE_PW = `!@Nars${YM6}`;

/** 시세이도 꼴 통합문서(시트 이름 = 날짜) · grade 마다 문안이 달라 같은 요청 판정에 걸리지 않는다 */
function book(grade: string): Buffer {
  const content = `(광고) [시세이도] 메이크업쇼\n소중한 [고객명] 고객님 ${grade} 초대\n*장소: [소속매장명]\n*문의: [소속매장전화번호]\n*무료수신거부 : 080-000-0000`;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    [null, '구 분', '내 용'],
    [null, '브랜드명 (과금부서)', 'NARS', null, null, null, '테스트 명단'],
    [null, '문자타입', null, null, null, null, '고객명', '휴대폰번호', '소속매장명', '매장전화번호'],
    [null, '발송날짜 및 시간', SEND_AT, null, null, null, '가', '010-0000-0001', '본점', '02-0000-0001'],
    [null, '테스트번호\n(여러 개 가능)', '(오른쪽 테스트 명단 참고) →'],
    [null, '메시지 제목\n(LMS,MMS만 해당)', '(광고) 메이크업쇼'],
    [null, '메시지 내용', content],
    [],
    [null, '발신번호'],
  ]), '12.10');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['고객명', '휴대폰번호', '소속매장명', '소속매장전화번호'],
    ['다', '010-0000-0101', '본점', '02-0000-0001'],
    ['라', '010-0000-0102', '본점', '02-0000-0001'],
  ]), '12.10 발송');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
/** 요청서가 아닌 통합문서(풀려도 짝이 없어 반려) */
function notAForm(): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['메모'], ['내용 없음']]), '메모');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
function rawMail(xlsx: Buffer, body = 'please', meta: { subject?: string; filename?: string } = {}): Buffer {
  const b64 = (buf: Buffer) => buf.toString('base64').replace(/.{76}/g, '$&\r\n');
  const fname = meta.filename ?? 'request.xlsx';
  return Buffer.from(
    `From: Kim <kim@example.invalid>\r\nTo: intake@example.invalid\r\nSubject: =?UTF-8?B?${Buffer.from(meta.subject ?? '메이크업쇼 문자 요청').toString('base64')}?=\r\n`
    + `Message-ID: <${randomUUID()}@example.invalid>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="B"\r\n\r\n`
    + `--B\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(Buffer.from(body, 'utf8'))}\r\n`
    + `--B\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet; name="${fname}"\r\nContent-Disposition: attachment; filename="${fname}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(xlsx)}\r\n`
    + `--B--\r\n`,
  );
}
const MB = `intake-unlock-${randomUUID().slice(0, 6)}@example.invalid`;
async function deliver(uidl: string, raw: Buffer): Promise<void> {
  const head = raw.subarray(0, raw.indexOf('\r\n\r\n') + 4);
  const client = { top: async () => head, retr: async () => raw } as any;
  await processMessage({ client, mailbox: MB, octets: new Map([[1, raw.length]]), now: new Date() }, 1, uidl);
}
const intakeRow = async (uidl: string) =>
  (await query(`SELECT id, status, reason, company_id, reply_status, request_ids, attempt_count FROM agency_send_email_intake WHERE mailbox = $1 AND uidl = $2`, [MB, uidl])).rows[0];
const holdRow = async (id: string) => (await query(`SELECT * FROM agency_send_mail_holds WHERE intake_id = $1`, [id])).rows[0];
const noticesOf = async (id: string) =>
  (await query(`SELECT id, kind, status, attempts, body FROM agency_send_hold_notices WHERE intake_id = $1 ORDER BY id`, [id])).rows;
const memoryRows = async () =>
  (await query(`SELECT secret, is_rule, source, last_matched_at FROM agency_send_file_passwords WHERE company_id = $1 ORDER BY id`, [CO])).rows;
const tokenOf = (text: string) => /#t=([A-Za-z0-9._-]+)/.exec(text)?.[1] ?? '';
const teamSees = async (id: string) => (await agencyList(CO, {})).mails.some((m: any) => m.id === String(id));
const adminRow = async (uidl: string) => (await readRecentRejectedIntakes()).rows.find((r: any) => r.uidl === uidl);

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C183-DDL-1'));
  await insertMinimalRow(pool, 'companies', { id: CO, agency_send_enabled: true });
  await insertMinimalRow(pool, 'users', { id: OWNER, company_id: CO, user_type: 'admin', is_active: true, status: 'active', phone: '010-0000-1111', login_id: `t-unl-${OWNER.slice(0, 8)}` });
});

describe('C183-DDL-1(옛 agency-unlock-1210.pg.test.ts 에서 옮김 · CT 를 부르는 파일이라야 실 PG 도장 대조가 판정한다)', () => {
  it('새 표 셋 칸 = 원장 확인 줄과 같다 · 다시 실행해도 오류 0', async () => {
    await pool.query(ledgerBlockSql('C183-DDL-1'));
    const r = await pool.query(
      `SELECT table_name, string_agg(column_name, ',' ORDER BY ordinal_position) AS cols FROM information_schema.columns
        WHERE table_name IN ('agency_send_file_passwords','agency_send_mail_holds','agency_send_hold_notices') GROUP BY 1 ORDER BY 1`,
    );
    expect(r.rows).toEqual([
      { table_name: 'agency_send_file_passwords', cols: 'id,company_id,secret,is_rule,source,created_at,last_matched_at' },
      { table_name: 'agency_send_hold_notices', cols: 'id,intake_id,gen,kind,body,status,attempts,next_at,created_at,updated_at' },
      { table_name: 'agency_send_mail_holds', cols: 'intake_id,gen,base_at,from_email,subject,files,linkable,tries,state,released_at,created_at,updated_at' },
    ]);
  });
});

describe('대행 메일 잠긴 첨부(실 PG · processMessage 그대로)', () => {
  const raw1 = rawMail(encryptAgile(book('A'), RULE_PW));
  let token1 = '';

  it('① 맞는 암호 없음 = 보류 · 고객 회신 0 · 회사 칸 비움 · Team 원장 · 관리자 목록 표시 · 직원 알림 한 줄', async () => {
    replies.length = 0;
    await deliver('u1', raw1);
    const ir = await intakeRow('u1');
    expect(ir.status).toBe('held');
    expect(ir.reason).toBe('locked_attachment');
    expect(ir.company_id).toBeNull();
    expect(replies).toHaveLength(0);
    const h = await holdRow(ir.id);
    expect(h.state).toBe('held');
    expect(h.linkable).toBe(true);
    expect(h.files.map((f: any) => [f.name, f.kind, f.verified])).toEqual([['첨부 1.xlsx', 'nomatch', null]]);
    expect((await noticesOf(ir.id)).map((n: any) => [n.kind, n.status])).toEqual([['unlock', 'pending']]);
    expect(await teamSees(ir.id)).toBe(false);
    const ar = await adminRow('u1');
    expect(ar?.status).toBe('held');
    expect(ar?.locked).toBe(true);
    expect(ar?.notice_lost).toBe(false);
  }, 120_000);

  it('② 틱 단계 = 직원 메일 한 통(링크 · 처음 확인한 시각 · 보낸 분) · 암호 글자 0 · 보냄 기록', async () => {
    staffMails.length = 0;
    await sendHoldNotices();
    expect(staffMails).toHaveLength(1);
    expect(staffMails[0].subject).toContain('잠긴 첨부를 열 암호가 필요합니다');
    expect(staffMails[0].text).toContain('/agency-unlock#t=');
    expect(staffMails[0].text).toContain('보낸 분: kim@example.invalid');
    expect(staffMails[0].text).toContain('처음 확인한 시각: ');
    expect(staffMails[0].text).toContain('보낸 분 주소로 찾기');
    expect(staffMails[0].text).toContain('잠긴 파일: 첨부 1.xlsx');
    expect(staffMails[0].text).not.toContain(RULE_PW);
    token1 = tokenOf(staffMails[0].text);
    expect(token1).not.toBe('');
    const ir = await intakeRow('u1');
    expect((await noticesOf(ir.id)).map((n: any) => n.status)).toEqual(['sent']);
    await sendHoldNotices();
    expect(staffMails).toHaveLength(1);
  });

  it('③ 링크 = 틀린 암호는 시도만 줄고 · 맞는 암호면 이어감(원장 failed · 시도 0 · 봉인 저장 · 그 뒤 링크 = 이미 이어감)', async () => {
    const info = await readUnlockInfo(token1);
    expect(info).toMatchObject({ state: 'held', canEnter: true, triesLeft: 10 });
    expect(JSON.stringify(info)).not.toContain('메이크업쇼 문자 요청');   // 보류 화면 = 고객 글 0
    expect(info?.files).toEqual([{ name: '첨부 1.xlsx', verified: false, kind: 'nomatch' }]);
    const wrong = await submitUnlockPassword(token1, '!@Nars190001');
    expect(wrong).toMatchObject({ kind: 'done', result: 'wrong', triesLeft: 9 });
    const right = await submitUnlockPassword(token1, RULE_PW);
    expect(right).toMatchObject({ kind: 'done', result: 'released' });
    const ir = await intakeRow('u1');
    expect([ir.status, ir.reason, Number(ir.attempt_count), ir.company_id]).toEqual(['failed', 'unlock_released', 0, null]);
    const h = await holdRow(ir.id);
    expect(h.state).toBe('released');
    expect(String(h.files[0].verified)).toMatch(/^enc:v1:/);
    expect(JSON.stringify(h.files)).not.toContain(RULE_PW);
    expect(await readUnlockInfo(token1)).toEqual({ state: 'released' });
    expect(await submitUnlockPassword(token1, RULE_PW)).toEqual({ kind: 'gone' });
    expect(await teamSees(ir.id)).toBe(false);
  }, 60_000);

  it('④ 다시 처리 = 직원 값으로 열어 평소 접수 · 고객에게는 접수 안내 한 통(암호 글자 0) · 규칙으로 기억 · 끝난 보류 닫힘(새 알림 0)', async () => {
    replies.length = 0;
    await deliver('u1', raw1);
    const ir = await intakeRow('u1');
    expect(ir.status, ir.reason).toBe('accepted');
    expect(ir.company_id).toBe(CO);
    expect(ir.request_ids).toHaveLength(1);
    expect(replies).toHaveLength(1);
    expect(JSON.stringify(replies[0])).not.toContain(RULE_PW);
    const mem = await memoryRows();
    expect(mem).toHaveLength(1);
    expect([mem[0].is_rule, mem[0].source]).toEqual([true, 'staff']);
    expect(String(mem[0].secret)).toMatch(/^enc:v1:/);
    expect(openSecret(mem[0].secret)).toBe('!@Nars{YYYYMM}');
    await closeFinishedHolds();
    const h = await holdRow(ir.id);
    expect([h.state, h.files]).toEqual(['closed', null]);
    expect((await noticesOf(ir.id)).map((n: any) => n.kind)).toEqual(['unlock']);
  }, 120_000);

  it('⑤ 다음 메일 = 기억 규칙으로 바로 열림(보류 0 · 직원 메일 0 · 맞은 시각 갱신)', async () => {
    staffMails.length = 0;
    await deliver('u2', rawMail(encryptAgile(book('B'), RULE_PW)));
    const ir = await intakeRow('u2');
    expect(ir.status, ir.reason).toBe('accepted');
    expect(await holdRow(ir.id)).toBeUndefined();
    await sendHoldNotices();
    expect(staffMails).toHaveLength(0);
    expect((await memoryRows())[0].last_matched_at).not.toBeNull();
  }, 120_000);

  it('⑥ 본문 「암호: 값」 = 그 값으로 열림 · 연월이 없으면 그대로 값으로 기억', async () => {
    const pw = `Xy-${randomBytes(3).toString('hex')}`;
    await deliver('u3', rawMail(encryptAgile(book('C'), pw), `안녕하세요\n암호: ${pw}\n감사합니다`));
    const ir = await intakeRow('u3');
    expect(ir.status, ir.reason).toBe('accepted');
    const mem = await memoryRows();
    expect(mem).toHaveLength(2);
    expect([mem[1].is_rule, mem[1].source, openSecret(mem[1].secret)]).toEqual([false, 'body', pw]);
  }, 120_000);

  it('⑦ 보류를 거친 메일이 반려되면 = 고객 회신 0 · 회사 칸 비움 · 직원 알림 rejected(고객사에 보내지 않은 안내 원문) · 기억 0', async () => {
    const pw = `Zz-${randomBytes(3).toString('hex')}`;
    const raw = rawMail(encryptAgile(notAForm(), pw));
    await deliver('u4', raw);
    let ir = await intakeRow('u4');
    expect(ir.status).toBe('held');
    staffMails.length = 0;
    await sendHoldNotices();
    expect(await submitUnlockPassword(tokenOf(staffMails[0].text), pw)).toMatchObject({ result: 'released' });
    replies.length = 0;
    await deliver('u4', raw);
    ir = await intakeRow('u4');
    expect([ir.status, ir.company_id, ir.reply_status]).toEqual(['rejected', null, 'skipped']);
    expect(replies).toHaveLength(0);
    const ns = await noticesOf(ir.id);
    const rej = ns.find((n: any) => n.kind === 'rejected');
    expect(rej?.status).toBe('pending');
    expect(String(rej?.body)).toContain('[고객사에 보내지 않은 안내 원문]');
    expect(String(rej?.body)).not.toContain(pw);
    expect((await holdRow(ir.id)).state).toBe('closed');
    expect(await memoryRows()).toHaveLength(2);
    expect(await teamSees(ir.id)).toBe(false);
    staffMails.length = 0;
    await sendHoldNotices();
    expect(staffMails.map((m) => m.subject)).toEqual(['[한줄로 대행] 암호를 넣어 이어간 메일이 반려되었습니다']);
    expect(staffMails[0].text).not.toContain('/agency-unlock');
  }, 120_000);

  let manualToken = '';
  it('⑧ 못 여는 잠금(무결성 깨짐) = 직접 처리 알림 · 암호 칸 없음 · 「직접 처리했습니다」 = 반려(고객 회신 0) · 두 번째 = 더 쓸 수 없음', async () => {
    const tampered = encryptAgile(book('D'), RULE_PW, { tamper: (p) => { const q = Buffer.from(p); q[q.length - 1] ^= 1; return q; } });
    replies.length = 0;
    await deliver('u5', rawMail(tampered));
    const ir = await intakeRow('u5');
    expect(ir.status).toBe('held');
    const h = await holdRow(ir.id);
    expect([h.linkable, h.files[0].kind]).toEqual([false, 'unsupported']);
    staffMails.length = 0;
    await sendHoldNotices();
    expect(staffMails[0].subject).toContain('자동으로 열지 못했습니다');
    manualToken = tokenOf(staffMails[0].text);
    expect(await readUnlockInfo(manualToken)).toMatchObject({ state: 'held', canEnter: false });
    expect(await submitUnlockPassword(manualToken, RULE_PW)).toEqual({ kind: 'manual_only' });
    expect(await closeHoldByLink(manualToken)).toBe('closed');
    const after = await intakeRow('u5');
    expect([after.status, after.reason, after.company_id, after.reply_status]).toEqual(['rejected', 'manual_handled', null, 'skipped']);
    expect(replies).toHaveLength(0);
    expect(await closeHoldByLink(manualToken)).toBe('gone');
  }, 120_000);

  it('⑨ 직원 메일 여섯 번 실패 = 운영 경보 원장 · gave_up · 관리자 목록 「직원 알림 못 감」', async () => {
    flags.staffOutcome = 'unknown';
    alerts.length = 0;
    try {
      await deliver('u6', rawMail(encryptAgile(book('E'), `No-${randomBytes(3).toString('hex')}`)));
      const ir = await intakeRow('u6');
      expect(ir.status).toBe('held');
      for (let i = 0; i < 6; i++) {
        await query(`UPDATE agency_send_hold_notices SET next_at = NOW() - interval '1 second' WHERE intake_id = $1`, [ir.id]);
        await sendHoldNotices();
      }
      expect((await noticesOf(ir.id)).map((n: any) => [n.status, n.attempts])).toEqual([['pending', 6]]);
      expect(alerts).toHaveLength(0);
      await query(`UPDATE agency_send_hold_notices SET next_at = NOW() - interval '1 second' WHERE intake_id = $1`, [ir.id]);
      await sendHoldNotices();
      expect((await noticesOf(ir.id)).map((n: any) => n.status)).toEqual(['gave_up']);
      expect(alerts).toHaveLength(1);
      expect(alerts[0].failures.map((f: any) => f.key)).toEqual([`notice:${(await noticesOf(ir.id))[0].id}`]);
      expect((await adminRow('u6'))?.notice_lost).toBe(true);
    } finally {
      flags.staffOutcome = 'sent';
    }
  }, 120_000);

  it('⑨-2 보류 커밋 뒤 처리 실패 기록(커밋 응답 유실 흉내) = 원장 held · 세대 그대로', async () => {
    const ir = await intakeRow('u6');
    const gen = (await holdRow(ir.id)).gen;
    await markProcessFailure(MB, 'u6', new Error('커밋 응답 유실 흉내'));
    expect((await intakeRow('u6')).status).toBe('held');
    expect((await holdRow(ir.id)).gen).toBe(gen);
  });

  it('⑩ 보류 7일 = 원장 반려(unlock_expired · 회사 칸 비움) + 직원 알림 expired · 지난 링크 알림(경보 낸 줄) void = 「직원 알림 못 감」 내려감', async () => {
    const ir = await intakeRow('u6');
    await query(`UPDATE agency_send_mail_holds SET updated_at = NOW() - interval '8 days' WHERE intake_id = $1`, [ir.id]);
    await closeFinishedHolds();
    const after = await intakeRow('u6');
    expect([after.status, after.reason, after.company_id]).toEqual(['rejected', 'unlock_expired', null]);
    expect((await noticesOf(ir.id)).map((n: any) => [n.kind, n.status])).toEqual([['unlock', 'void'], ['expired', 'pending']]);
    expect((await adminRow('u6'))?.notice_lost).toBe(false);
  });

  it('⑩-2 켜짐 · 잠기지 않은 메일 = 오늘 그대로 접수(보류 0 · 직원 알림 0 · 기억 줄 그대로)', async () => {
    const before = (await memoryRows()).length;
    await deliver('u8', rawMail(book('G')));
    const ir = await intakeRow('u8');
    expect(ir.status, ir.reason).toBe('accepted');
    expect(await holdRow(ir.id)).toBeUndefined();
    expect((await memoryRows()).length).toBe(before);
    expect(await noticesOf(ir.id)).toHaveLength(0);
  }, 120_000);

  it('⑩-3 제목 · 파일 이름에 적힌 암호 = 보류 표 · 직원 메일 · 링크 정보에 고객 글 0(제목 NULL · 「첨부 1.xlsx」 · Codex 코드 1R #3 ~ 5R)', async () => {
    const inSubject = `Zq9!${randomBytes(2).toString('hex')}`;
    const inName = `Q${randomBytes(3).toString('hex')}`;
    staffMails.length = 0;
    await deliver('u9', rawMail(encryptAgile(book('H'), `No-${randomBytes(3).toString('hex')}`), 'please', {
      subject: `NARS 요청 (암호: ${inSubject})`, filename: `202612암호${inName}.xlsx`,
    }));
    const ir = await intakeRow('u9');
    expect(ir.status).toBe('held');
    const h = await holdRow(ir.id);
    expect(h.subject).toBeNull();
    expect(h.files.map((f: any) => f.name)).toEqual(['첨부 1.xlsx']);
    await sendHoldNotices();
    expect(staffMails.length).toBeGreaterThan(0);
    for (const m of staffMails) {
      expect(m.text).not.toContain(inSubject);
      expect(m.text).not.toContain(inName);
      const info = await readUnlockInfo(tokenOf(m.text));
      expect(JSON.stringify(info)).not.toContain(inSubject);
      expect(JSON.stringify(info)).not.toContain(inName);
    }
    expect((await noticesOf(ir.id)).every((n: any) => !String(n.body).includes(inName))).toBe(true);
  }, 120_000);

  it('⑪ 꺼짐(봉인 열쇠 없음) = 잠긴 첨부도 오늘 그대로(고객 반려 회신 · 보류 0)', async () => {
    flags.off = true;
    replies.length = 0;
    try {
      await deliver('u7', rawMail(encryptAgile(book('F'), RULE_PW)));
      const ir = await intakeRow('u7');
      expect(ir.status).toBe('rejected');
      expect(ir.company_id).toBe(CO);
      expect(replies).toHaveLength(1);
      expect(await holdRow(ir.id)).toBeUndefined();
    } finally {
      flags.off = false;
    }
  }, 120_000);

  describe('⑫ 링크 라우트 응답', () => {
    let server: Server;
    let base = '';
    beforeAll(async () => {
      const app = express();
      app.use(express.json());
      app.use('/api/agency-unlock', agencyUnlockRoutes);
      server = app.listen(0);
      await new Promise((r) => server.once('listening', r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/agency-unlock`;
    });
    afterAll(() => new Promise<void>((r) => server.close(() => r())));
    const call = (path: string, token: string, body?: unknown) => fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Agency-Unlock-Token': token },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    it('토큰 없음 · 엉뚱한 토큰 = 404 · 암호 없음 · 256자 = 400 · 닫힌 보류 = 409 · 끝난 보류 info = gone', async () => {
      expect((await call('/info', '')).status).toBe(404);
      expect((await call('/info', 'x.y.z')).status).toBe(404);
      expect((await call('/submit', manualToken, {})).status).toBe(400);
      expect((await call('/submit', manualToken, { password: 'a'.repeat(256) })).status).toBe(400);
      expect((await call('/submit', manualToken, { password: 'a' })).status).toBe(409);
      expect((await call('/close', manualToken, {})).status).toBe(409);
      const r = await call('/info', token1);
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ success: true, state: 'gone' });
    });
  });
});
