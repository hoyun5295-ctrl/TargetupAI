/**
 * ★ 2026-12-07 CT: 누리 메일(설계서 = team-hanjullo docs/design.md §26-9 0 ⑤ ⑥ ⑧ · C-3 · D)
 *   업체 원장(viral_partners · 슈퍼관리자만 등록 · 끄기 · 지움 0) · 보내기(runViralSend = Team 만들기 kind viral 의 엔진)
 *   받은편지함 일꾼(POP3S 1분 · 업체 원장 주소만 받음 · 서버 메일 삭제 0) · 회신 연결(matchViralReply · linkViralReply = 연결의 유일한 자리)
 *   다리 읽기(inbox · unlinked · 첨부 파일 · 붙이기).
 * ⛔ 계정 축 = 누리 전용 계정(NURI_MAIL_USER/PASS) · 네 번째 발신 축(정산 · 영업 · 대행과 분리) · 없으면 보내기 · 받기 둘 다 잠금.
 * ⛔ 업체에 가는 글 = 줄표 0 · 가운뎃점 0 · 모델명 0.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { simpleParser, type ParsedMail } from 'mailparser';
import pool, { query } from '../config/database';
import { Pop3Client, Pop3Error } from './pop3-client';
import { sendAccountMail, type MailAccount } from './agency-mailer';
import { loadMailState, saveMailStateOk, recordLoginFail, pauseMailbox } from './mailbox-state';
import { sendSystemAlert } from './system-alert';
import { maskPIIForAgent } from './pii-masking';
import { htmlVisibleText } from './copy-benefit-detector';
import { UserFacingError } from './http-error';
import type { BridgeUser } from './reply-capture';
import type { EngineOut, DoorBlock } from './team-produce';

// ── 계정(0 ⑥) ───────────────────────────────────────────────────────────

export function nuriMailUser(): string {
  return (process.env.NURI_MAIL_USER || '').trim();
}
export function isNuriMailReady(): boolean {
  return !!(nuriMailUser() && (process.env.NURI_MAIL_PASS || '').trim());
}
function nuriAccount(): MailAccount {
  return {
    user: nuriMailUser(), pass: (process.env.NURI_MAIL_PASS || '').trim(),
    host: (process.env.NURI_SMTP_HOST || 'smtps.hiworks.com').trim(), port: Number(process.env.NURI_SMTP_PORT) || 465,
  };
}
/** 받은편지함 일꾼 = NURI_MAIL_ENABLED=true + 계정 */
export function isNuriInboxEnabled(): boolean {
  return String(process.env.NURI_MAIL_ENABLED || '').trim() === 'true' && isNuriMailReady();
}

const MSG = {
  NOT_READY: '업체 메일이 아직 준비되지 않았어요.',
  PARTNER_OFF: '이 업체는 지금 받지 않아요. 업체 원장을 확인해 주세요.',
  NO_PARTNER: '켜진 바이럴 업체가 없어요. 업체 원장을 확인해 주세요.',
  REJECTED: '업체 주소가 메일을 받지 않았어요. 업체 원장의 주소를 확인해 주세요.',
} as const;

// ── 업체 원장(0 ⑤ · F 슈퍼관리자) ────────────────────────────────────────

export interface ViralPartner { id: string; name: string; email: string; active: boolean; createdAt: string; updatedAt: string }
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const partnerOf = (r: any): ViralPartner => ({
  id: String(r.id), name: String(r.name), email: String(r.email), active: r.active === true,
  createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString(),
});

export async function listViralPartners(activeOnly: boolean): Promise<ViralPartner[]> {
  const r = await query(`SELECT * FROM viral_partners ${activeOnly ? 'WHERE active = true' : ''} ORDER BY created_at, id`);
  return r.rows.map(partnerOf);
}

function readPartnerFields(body: any, partial: boolean): { name?: string; email?: string; active?: boolean } {
  const out: { name?: string; email?: string; active?: boolean } = {};
  if (!partial || body?.name !== undefined) {
    const name = String(body?.name ?? '').trim();
    if (!name || Array.from(name).length > 40) throw new UserFacingError(400, 'BAD_INPUT', '업체 이름은 1자에서 40자까지예요.');
    out.name = name;
  }
  if (!partial || body?.email !== undefined) {
    const email = String(body?.email ?? '').trim();
    if (!EMAIL_RE.test(email) || email.length > 254) throw new UserFacingError(400, 'BAD_INPUT', '받는 주소가 메일 주소 꼴이 아니에요.');
    out.email = email;
  }
  if (body?.active !== undefined) {
    if (typeof body.active !== 'boolean') throw new UserFacingError(400, 'BAD_INPUT', '켜기 값이 맞지 않아요.');
    out.active = body.active;
  }
  return out;
}

const isUniqueViolation = (e: any) => e?.code === '23505';

export async function createViralPartner(body: any): Promise<ViralPartner> {
  const f = readPartnerFields(body, false);
  try {
    const r = await query(
      `INSERT INTO viral_partners (id, name, email, active) VALUES ($1, $2, $3, $4) RETURNING *`,
      [crypto.randomUUID(), f.name, f.email, f.active ?? true],
    );
    return partnerOf(r.rows[0]);
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserFacingError(409, 'DUPLICATE', '같은 주소의 업체가 이미 있어요.');
    throw e;
  }
}

export async function updateViralPartner(id: string, body: any): Promise<ViralPartner> {
  const f = readPartnerFields(body, true);
  try {
    const r = await query(
      `UPDATE viral_partners SET name = COALESCE($2, name), email = COALESCE($3, email), active = COALESCE($4, active), updated_at = now()
        WHERE id = $1 RETURNING *`,
      [id, f.name ?? null, f.email ?? null, f.active ?? null],
    );
    if (!r.rows[0]) throw new UserFacingError(404, 'NOT_FOUND', '업체를 찾지 못했어요.');
    return partnerOf(r.rows[0]);
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserFacingError(409, 'DUPLICATE', '같은 주소의 업체가 이미 있어요.');
    throw e;
  }
}

/** 보내기 문(produceDoor(viral) · 견적) = 누리 메일 준비 + 켜진 업체 하나 이상 */
export async function viralSendDoor(): Promise<DoorBlock | null> {
  if (!isNuriMailReady()) return { status: 503, code: 'VIRAL_MAIL_NOT_READY', message: MSG.NOT_READY };
  const r = await query(`SELECT 1 FROM viral_partners WHERE active = true LIMIT 1`);
  return r.rows.length ? null : { status: 409, code: 'VIRAL_PARTNER_OFF', message: MSG.NO_PARTNER };
}

// ── 보내기(C-3) ─────────────────────────────────────────────────────────

const ORDER_NO_RE = /^NURI-[0-9A-F]{8}$/;
const PDF_MAX_BYTES = 10 * 1024 * 1024;
const oneLine = (v: unknown, max: number) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max);

/** 업체에 가는 본문(서버 상수 · 줄표 0 · 가운뎃점 0 · 모델명 0) */
export function viralMailText(partnerName: string, orderNo: string, brand: string, marketerName: string): string {
  return [
    `${partnerName} 담당자님, 안녕하세요.`,
    '한줄로 바이럴 작업지시서를 보내 드려요.',
    '',
    `지시서 번호: ${orderNo}`,
    `브랜드: ${brand}`,
    `담당: ${marketerName || '한줄로 담당 마케터'}`,
    '',
    '첨부한 PDF 에 작업 종류, 수량, 작업별 가이드, 대가 표기, 일정, 결과 보고 양식이 있어요.',
    '견적, 일정 가능 여부, 진행 담당을 이 메일에 회신해 주세요.',
    '회신할 때 제목의 지시서 번호를 지우지 말아 주세요.',
    '',
    '한줄로 바이럴',
  ].join('\n');
}

export const viralMailSubject = (orderNo: string, brand: string, title: string) =>
  oneLine(`[한줄로 바이럴 작업지시서] ${orderNo} ${oneLine(brand, 40)} ${oneLine(title, 80)}`, 120);

/**
 * 업체에 지시서 한 통(runAttempt 의 엔진 · 같은 토큰 = 엔진 0) — ① 누리 메일 준비 ② 켜진 업체 ③ PDF 꼴 · sha256
 *   ④ 보낸 기록 줄 sending(보내기 전에 · 보낸 뒤 죽어도 회신이 이 줄에 연결) ⑤ 메일 ⑥ 결과 적기(오류 = 로그만) ⑦ 답.
 *   failed = 업체에 가지 않은 것이 확실할 때만(① ~ ④ · rejected) · ⑤ 를 부른 뒤로는 던지지 않는다(던지면 runAttempt 가 failed 로 닫아 간 메일이 「못 보냄」이 된다).
 */
export async function runViralSend(user: BridgeUser, token: string, input: any, send: typeof sendAccountMail = sendAccountMail): Promise<EngineOut> {
  if (!isNuriMailReady()) return { ok: false, code: 'VIRAL_MAIL_NOT_READY', message: MSG.NOT_READY, status: 503 };
  const partnerId = String(input?.partnerId ?? '').toLowerCase();
  const p = /^[0-9a-f-]{36}$/.test(partnerId) ? await query(`SELECT id, name, email FROM viral_partners WHERE id = $1 AND active = true`, [partnerId]) : { rows: [] as any[] };
  const partner = p.rows[0];
  if (!partner) return { ok: false, code: 'VIRAL_PARTNER_OFF', message: MSG.PARTNER_OFF, status: 409 };
  const orderNo = String(input?.orderNo ?? '');
  const b64 = typeof input?.pdf?.base64 === 'string' ? input.pdf.base64 : '';
  const sha = String(input?.pdf?.sha256 ?? '').toLowerCase();
  const pdf = Buffer.from(b64, 'base64');
  if (!ORDER_NO_RE.test(orderNo) || !pdf.length || pdf.length > PDF_MAX_BYTES || pdf.subarray(0, 5).toString('latin1') !== '%PDF-'
    || crypto.createHash('sha256').update(pdf).digest('hex') !== sha) {
    return { ok: false, code: 'BAD_INPUT', message: '지시서 PDF 꼴이 맞지 않아요.', status: 400 };
  }
  const sendId = crypto.randomUUID();
  const domain = nuriMailUser().split('@')[1] || 'hanjul.ai';
  const messageId = `<nuri.${sendId}@${domain}>`;
  const brand = oneLine(input?.brand, 40);
  const marketerName = oneLine(input?.marketerName, 30);
  await query(
    `INSERT INTO viral_mail_sends (id, company_id, attempt_token, partner_id, partner_email, order_no, message_id, pdf_sha256, bytes, outcome)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'sending')`,
    [sendId, user.companyId, token, partner.id, partner.email, orderNo, messageId, sha, pdf.length],
  );
  // ⑤ 뒤로는 던지지 않는다
  let r: { outcome: 'sent' | 'rejected' | 'unknown'; detail: string };
  try {
    const account = nuriAccount();
    r = await send(account, {
      from: `"한줄로 바이럴" <${account.user}>`,
      to: String(partner.email),
      subject: viralMailSubject(orderNo, brand, input?.title),
      text: viralMailText(oneLine(partner.name, 40), orderNo, brand, marketerName),
      attachments: [{ filename: `작업지시서_${orderNo}.pdf`, content: pdf, contentType: 'application/pdf' }],
      messageId,
    });
  } catch (e: any) {
    r = { outcome: 'unknown', detail: String(e?.message || '발송 요청 실패') };
  }
  try {
    await query(`UPDATE viral_mail_sends SET outcome = $2, detail = $3, updated_at = now() WHERE id = $1`, [sendId, r.outcome, r.detail.slice(0, 500)]);
  } catch (e: any) {
    console.error('[viral-mail] 보낸 기록 결과 적기 실패', sendId, e?.message || e);
  }
  if (r.outcome === 'rejected') return { ok: false, code: 'VIRAL_MAIL_REJECTED', message: MSG.REJECTED, status: 422 };
  if (r.outcome === 'unknown') return { ok: true, result: { sendId, outcome: 'unknown' } };
  return { ok: true, result: { sendId, outcome: 'sent', messageId, sentAt: new Date().toISOString() } };
}

// ── 회신 연결(D-1 ③ ⑥ · D-4) ───────────────────────────────────────────

export interface SendRow { id: string; company_id: string; partner_email: string; order_no: string; attempt_token: string }
export interface ReplyHead { from: string; inReplyTo: string | null; subject: string }

/** 제목 속 지시서 번호(중복 뺌) */
export const orderNosIn = (subject: string): string[] => [...new Set((String(subject || '').toUpperCase().match(/NURI-[0-9A-F]{8}/g) ?? []))];

/**
 * 연결 판정(순수 · 신호 둘만 · References 는 쓰지 않음):
 *   (가) 직접 부모 = In-Reply-To 가 우리 Message-ID 와 같고 그 줄의 업체 주소 = From → 그 줄 · 단 제목에 그 줄과 다른 번호 = 미연결
 *   (나) 직접 부모 없음 → 제목 번호가 정확히 하나 · 그 번호 · 그 업체 주소 줄들의 회사가 하나 → 그 회사의 가장 최근 줄 / 그 밖 = 미연결
 */
export function decideViralLink(head: ReplyHead, parent: SendRow | null, bySubject: SendRow[]): SendRow | null {
  const from = head.from.toLowerCase();
  const nos = orderNosIn(head.subject);
  if (parent && parent.partner_email.toLowerCase() === from) return nos.some((n) => n !== parent.order_no) ? null : parent;
  if (nos.length !== 1) return null;
  const rows = bySubject.filter((r) => r.order_no === nos[0] && r.partner_email.toLowerCase() === from);
  if (!rows.length || new Set(rows.map((r) => r.company_id)).size !== 1) return null;
  return rows[0];
}

type Q = (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;

/** 연결 찾기 = 직접 부모 읽기 + 제목 번호 줄 읽기(최근 차례) → decideViralLink */
export async function matchViralReply(q: Q, head: ReplyHead): Promise<SendRow | null> {
  const cols = 'id, company_id, partner_email, order_no, attempt_token';
  const parent = head.inReplyTo ? (await q(`SELECT ${cols} FROM viral_mail_sends WHERE message_id = $1`, [head.inReplyTo.trim().slice(0, 200)])).rows[0] ?? null : null;
  const nos = orderNosIn(head.subject);
  const bySubject = nos.length === 1
    ? (await q(`SELECT ${cols} FROM viral_mail_sends WHERE order_no = $1 AND lower(partner_email) = lower($2) ORDER BY created_at DESC, id DESC`, [nos[0], head.from])).rows
    : [];
  return decideViralLink(head, parent, bySubject);
}

export interface InboxInsert {
  id: string; mailbox: string; uidl: string; messageId: string | null; inReplyTo: string | null; fromEmail: string; subject: string;
  receivedAt: Date | null; text: string | null; attachments: AttachMeta[]; tooLarge: boolean;
}
export interface AttachMeta { n: number; name: string; mime: string; bytes: number; kept: boolean }

/**
 * 연결의 유일한 자리 — 회사 잠금(pg_advisory_xact_lock · 커밋까지 쥠 = 같은 회사 연결 차례 = link_seq 차례) → 새 순번 →
 *   새 줄 INSERT(linked · ON CONFLICT (mailbox, uidl) DO NOTHING) 또는 미연결 줄 UPDATE(state = 'unlinked' 일 때만)
 *   답 = linked(이번에 붙음) · same(이미 이 보내기에) · other(다른 보내기 · 붙일 수 없는 줄) · lost(같은 uidl 을 다른 쪽이 먼저 씀)
 */
export async function linkViralReply(client: { query: Q }, send: Pick<SendRow, 'id' | 'company_id'>, target: { insert: InboxInsert } | { rowId: string }): Promise<{ result: 'linked' | 'same' | 'other' | 'lost'; linkSeq: number | null }> {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('viral-link:' || $1::text))`, [send.company_id]);
  const seq = Number((await client.query(`SELECT nextval('viral_mail_inbox_link_seq') AS s`)).rows[0].s);
  if ('insert' in target) {
    const x = target.insert;
    const r = await client.query(
      `INSERT INTO viral_mail_inbox (id, mailbox, uidl, message_id, in_reply_to, from_email, subject, received_at, state, send_id, company_id, link_seq, text_body, attachments, too_large)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'linked', $9, $10, $11, $12, $13::jsonb, $14)
       ON CONFLICT (mailbox, uidl) DO NOTHING RETURNING id`,
      [x.id, x.mailbox, x.uidl, x.messageId, x.inReplyTo, x.fromEmail, x.subject, x.receivedAt, send.id, send.company_id, seq, x.text, JSON.stringify(x.attachments), x.tooLarge],
    );
    return r.rows.length ? { result: 'linked', linkSeq: seq } : { result: 'lost', linkSeq: null };
  }
  const u = await client.query(
    `UPDATE viral_mail_inbox SET state = 'linked', send_id = $2, company_id = $3, link_seq = $4, updated_at = now()
      WHERE id = $1 AND state = 'unlinked' RETURNING id`,
    [target.rowId, send.id, send.company_id, seq],
  );
  if (u.rows.length) return { result: 'linked', linkSeq: seq };
  const again = (await client.query(`SELECT send_id, link_seq FROM viral_mail_inbox WHERE id = $1`, [target.rowId])).rows[0];
  return again?.send_id === send.id ? { result: 'same', linkSeq: Number(again.link_seq) } : { result: 'other', linkSeq: null };
}

/** 한 트랜잭션(전용 연결 · 실패 = 되돌림) */
async function inTx<T>(fn: (client: { query: Q }) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client as unknown as { query: Q });
    await client.query('COMMIT');
    return out;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch { /* 연결 반납으로 정리 */ }
    throw e;
  } finally {
    client.release();
  }
}

// ── 받은편지함 일꾼(D-1) ────────────────────────────────────────────────

const TICK_MS = 60_000;
const MAX_PER_TICK = 20;
const MAX_MESSAGE_OCTETS = 25 * 1024 * 1024;
const ATTACH_ONE_MAX = 10 * 1024 * 1024;
const ATTACH_TOTAL_MAX = 20 * 1024 * 1024;
const ATTACH_KEEP_MAX = 10;
const TEXT_MAX = 20_000;
const KEEP_DAYS = 90;
const POLL_STALL_ALERT_MS = 30 * 60 * 1000;
const LOGIN_FAIL_PAUSE_AT = 3;
const INBOX_DIR = path.resolve(process.env.VIRAL_INBOX_PATH || './uploads/viral-inbox');
const log = (m: string) => console.log(`[viral-mail] ${m}`);
const isMissingRelation = (err: any) => {
  const msg = String(err?.message || '');
  return (msg.includes('relation') || msg.includes('column')) && msg.includes('does not exist');
};

/** 첨부 꼴 = 바이트 머리로(이름 · 선언 꼴은 보지 않음) · 그림 넷 · PDF 만 보관 */
export function sniffAttachment(b: Buffer): string | null {
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 6 && b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length > 5 && b.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

/** 첨부 고르기(하나 10MB · 합 20MB · 10개까지 보관 · 그 밖 = 이름 · 꼴 · 크기만) */
export function pickAttachments(list: Array<{ filename?: string; contentType?: string; content: Buffer }>): { meta: AttachMeta[]; keep: Array<{ n: number; content: Buffer }> } {
  const meta: AttachMeta[] = [];
  const keep: Array<{ n: number; content: Buffer }> = [];
  let total = 0;
  list.forEach((a, n) => {
    const sniffed = sniffAttachment(a.content);
    const fits = !!sniffed && a.content.length <= ATTACH_ONE_MAX && total + a.content.length <= ATTACH_TOTAL_MAX && keep.length < ATTACH_KEEP_MAX;
    if (fits) { total += a.content.length; keep.push({ n, content: a.content }); }
    meta.push({ n, name: String(a.filename || `첨부${n + 1}`).slice(0, 200), mime: sniffed ?? String(a.contentType || 'application/octet-stream').slice(0, 100), bytes: a.content.length, kept: fits });
  });
  return { meta, keep };
}

/** 받은 글(text · 없으면 html 을 글로 · 2만 자) */
export function replyTextOf(parsed: Pick<ParsedMail, 'text' | 'html'>): string {
  const raw = parsed.text && parsed.text.trim() ? parsed.text : typeof parsed.html === 'string' ? htmlVisibleText(parsed.html.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '')) : '';
  return raw.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, TEXT_MAX);
}

/** 업체 주소 = 원장(켜짐 · 꺼짐 모두) + 보낸 기록의 주소(원장 주소를 바꾼 뒤 옛 주소의 회신) */
async function isPartnerAddress(from: string): Promise<boolean> {
  if (!from) return false;
  const r = await query(
    `SELECT 1 FROM viral_partners WHERE lower(email) = lower($1)
     UNION ALL SELECT 1 FROM viral_mail_sends WHERE lower(partner_email) = lower($1) LIMIT 1`,
    [from],
  );
  return r.rows.length > 0;
}

/** 한 통 — 머리 → 업체 주소 아님 = ignored(본문 0) → 연결 판정 → 본문(25MB 넘음 = 0) → 첨부 파일 → 줄 쓰기 한 트랜잭션 */
export async function processViralMessage(pop: Pick<Pop3Client, 'top' | 'retr'>, mailbox: string, seq: number, uidl: string, octets: number): Promise<void> {
  const head = await simpleParser(await pop.top(seq));
  const from = String(head.from?.value?.[0]?.address || '').toLowerCase().slice(0, 254);
  const subject = String(head.subject || '').slice(0, 300);
  const messageId = head.messageId ? String(head.messageId).slice(0, 990) : null;
  const inReplyTo = typeof head.inReplyTo === 'string' ? head.inReplyTo.trim().slice(0, 990) : null;
  const receivedAt = head.date instanceof Date && !Number.isNaN(head.date.getTime()) ? head.date : null;
  const id = crypto.randomUUID();
  if (!(await isPartnerAddress(from))) {
    await query(
      `INSERT INTO viral_mail_inbox (id, mailbox, uidl, message_id, from_email, subject, received_at, state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'ignored') ON CONFLICT (mailbox, uidl) DO NOTHING`,
      [id, mailbox, uidl, messageId, from || null, subject.slice(0, 200), receivedAt],
    );
    return;
  }
  const tooLarge = octets > MAX_MESSAGE_OCTETS;
  let text: string | null = null;
  let picked: ReturnType<typeof pickAttachments> = { meta: [], keep: [] };
  if (!tooLarge) {
    const parsed = await simpleParser(await pop.retr(seq));
    text = replyTextOf(parsed);
    picked = pickAttachments((parsed.attachments || []).map((a) => ({ filename: a.filename, contentType: a.contentType, content: a.content as Buffer })));
  }
  const dir = path.join(INBOX_DIR, id);
  const row: InboxInsert = { id, mailbox, uidl, messageId, inReplyTo, fromEmail: from, subject, receivedAt, text, attachments: picked.meta, tooLarge };
  try {
    if (picked.keep.length) {
      fs.mkdirSync(dir, { recursive: true });
      for (const k of picked.keep) fs.writeFileSync(path.join(dir, String(k.n)), k.content);
    }
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });   // 쓰다 실패 = 남은 파일 지움(원장 쓰기 전)
    throw err;
  }
  // 줄 쓰기가 던지면 파일을 남긴다 — 커밋 결과를 모를 수 있다(커밋 직후 연결 끊김 · 새 연결 조회는 커밋보다 먼저 볼 수 있음).
  //   원장에 끝내 없는 폴더 = sweepOrphanInbox 가 하루 뒤 지움 · 진 쪽(이미 있는 UIDL · 연결 안 됨)만 바로 지움
  const wrote = await inTx(async (client) => {
    const send = await matchViralReply(client.query.bind(client), { from, inReplyTo, subject });
    if (send) return (await linkViralReply(client, send, { insert: row })).result === 'linked';
    const r = await client.query(
      `INSERT INTO viral_mail_inbox (id, mailbox, uidl, message_id, in_reply_to, from_email, subject, received_at, state, text_body, attachments, too_large)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'unlinked', $9, $10::jsonb, $11) ON CONFLICT (mailbox, uidl) DO NOTHING RETURNING id`,
      [id, mailbox, uidl, messageId, inReplyTo, from, subject, receivedAt, text, JSON.stringify(picked.meta), tooLarge],
    );
    return r.rows.length > 0;
  });
  if (!wrote && picked.keep.length) fs.rmSync(dir, { recursive: true, force: true });
}

const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;
const ORPHAN_SWEEP_EVERY_MS = 60 * 60 * 1000;
let lastOrphanSweep = 0;
/** 원장에 없는 첨부 폴더(줄 쓰기가 던진 통) = 하루 지나면 지움 · 한 시간에 한 번 · 하루 지난 폴더 전부를 500개씩 원장과 대조 */
export async function sweepOrphanInbox(nowMs: number = Date.now()): Promise<number> {
  if (nowMs - lastOrphanSweep < ORPHAN_SWEEP_EVERY_MS) return 0;
  lastOrphanSweep = nowMs;
  let names: string[] = [];
  try { names = fs.readdirSync(INBOX_DIR); } catch { return 0; }
  const old = names.filter((n) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(n)).filter((n) => {
    try { return nowMs - fs.statSync(path.join(INBOX_DIR, n)).mtimeMs > ORPHAN_AGE_MS; } catch { return false; }
  });
  let removed = 0;
  for (let i = 0; i < old.length; i += 500) {
    const part = old.slice(i, i + 500);
    const have = new Set((await query(`SELECT id::text AS id FROM viral_mail_inbox WHERE id = ANY($1::uuid[])`, [part])).rows.map((r: any) => String(r.id).toLowerCase()));
    for (const n of part) if (!have.has(n.toLowerCase())) { fs.rmSync(path.join(INBOX_DIR, n), { recursive: true, force: true }); removed++; }
  }
  return removed;
}

/** 90일 지난 줄 = 첨부 파일 · 글 비움(줄은 연결 기록으로 남음) */
export async function sweepViralInbox(): Promise<number> {
  const r = await query(
    `SELECT id FROM viral_mail_inbox WHERE swept_at IS NULL AND created_at < now() - interval '${KEEP_DAYS} days' ORDER BY created_at LIMIT 100`,
  );
  for (const row of r.rows) {
    fs.rmSync(path.join(INBOX_DIR, String(row.id)), { recursive: true, force: true });
    await query(
      `UPDATE viral_mail_inbox SET text_body = NULL,
              attachments = COALESCE((SELECT jsonb_agg(a || '{"kept": false}'::jsonb) FROM jsonb_array_elements(attachments) a), '[]'::jsonb),
              swept_at = now(), updated_at = now()
        WHERE id = $1`,
      [row.id],
    );
  }
  return r.rows.length;
}

let running = false;
// ponytail: 성공 기록이 없는 메일함의 정체 기준 = 이 프로세스의 첫 주기 시각(재시작하면 다시 셈 · 성공 기록 칸에 첫 시도 시각을 따로 두는 것은 재시작이 잦을 때 더함)
let firstTickAt = 0;

export async function runViralMailTick(): Promise<void> {
  if (!isNuriInboxEnabled() || running) return;
  running = true;
  const mailbox = nuriMailUser();
  let lockClient: import('pg').PoolClient;
  try {
    lockClient = await pool.connect();
  } catch (e: any) {
    running = false;
    log(`DB 연결을 얻지 못해 이번 주기를 건너뜀: ${e?.message || e}`);
    return;
  }
  let held = false;
  try {
    const lock = await lockClient.query(`SELECT pg_try_advisory_lock(hashtext('viral-mail-worker')) AS ok`);
    if (!lock.rows[0]?.ok) return;
    held = true;
    await sweepViralInbox().catch((e: any) => log(`90일 비우기 실패(다음 주기): ${e?.message || e}`));
    await sweepOrphanInbox().catch((e: any) => log(`원장 없는 첨부 비우기 실패(다음 주기): ${e?.message || e}`));
    const state = await loadMailState(mailbox);
    if (state?.pausedAt) return;
    if (!firstTickAt) firstTickAt = Date.now();
    const since = state?.lastOkAt ? state.lastOkAt.getTime() : firstTickAt;
    const stallAlert = async () => {
      if (Date.now() - since > POLL_STALL_ALERT_MS) {
        await sendSystemAlert({ companyId: null, dedupKey: 'viral-mail-poll-fail', message: `누리 메일 받기가 ${Math.round((Date.now() - since) / 60000)}분째 진행되지 않고 있습니다(접속 · 목록 · 회신 저장 중 하나가 계속 실패).`, cooldownMs: 60 * 60 * 1000 });
      }
    };
    let pop: Pop3Client;
    try {
      pop = await Pop3Client.connect({
        host: (process.env.NURI_POP3_HOST || 'pop3s.hiworks.com').trim(),
        port: Number(process.env.NURI_POP3_PORT) || 995,
        user: mailbox,
        pass: (process.env.NURI_MAIL_PASS || '').trim(),
      });
    } catch (err: any) {
      if (err instanceof Pop3Error && err.kind === 'auth') {
        const fails = await recordLoginFail(mailbox);
        log(`POP3 로그인 실패 ${fails}회: ${err.message}`);
        if (fails >= LOGIN_FAIL_PAUSE_AT) {
          await pauseMailbox(mailbox, `login_fail_x${fails}`);
          await sendSystemAlert({ companyId: null, dedupKey: 'viral-mail-login-fail', message: `누리 메일함 로그인이 ${fails}회 연속 실패해 받기를 멈췄습니다. 비밀번호 확인 후 mail_state.paused_at을 비워 재개하세요.`, cooldownMs: 60 * 60 * 1000 });
        }
        return;
      }
      log(`POP3 접속 실패(네트워크): ${err?.message || err}`);
      await stallAlert();
      return;
    }
    // 성공 시각 = 실제로 나아간 주기만(목록 조회 성공 + 새 통이 없거나 한 통 이상 저장) · 목록 · 저장이 계속 실패하면 정체 경보
    let progressed = false;
    try {
      const uidls = await pop.uidl();
      const octets = new Map((await pop.list()).map((e) => [e.seq, e.octets]));
      const known = uidls.length ? new Set((await query(`SELECT uidl FROM viral_mail_inbox WHERE mailbox = $1 AND uidl = ANY($2::text[])`, [mailbox, uidls.map((u) => u.uidl)])).rows.map((r: any) => String(r.uidl))) : new Set<string>();
      const todo = uidls.filter((u) => !known.has(u.uidl)).slice(0, MAX_PER_TICK);
      let stored = 0;
      for (const u of todo) {
        try {
          await processViralMessage(pop, mailbox, u.seq, u.uidl, octets.get(u.seq) ?? 0);
          stored++;
        } catch (err: any) {
          if (isMissingRelation(err)) return;
          log(`한 통 처리 실패(다음 주기 다시): uidl=${u.uidl} ${err?.message || err}`);
        }
      }
      progressed = todo.length === 0 || stored > 0;
      if (progressed) await saveMailStateOk(mailbox);
    } finally {
      await pop.quit().catch(() => undefined);
      if (!progressed) await stallAlert().catch((e: any) => log(`정체 경보 실패: ${e?.message || e}`));
    }
  } catch (err: any) {
    if (isMissingRelation(err)) return;
    log(`주기 실패: ${err?.message || err}`);
  } finally {
    if (held) {
      try { await lockClient.query(`SELECT pg_advisory_unlock(hashtext('viral-mail-worker'))`); } catch (e: any) { log(`advisory unlock 실패: ${e?.message}`); }
    }
    lockClient.release();
    running = false;
  }
}

export function startViralMailWorker(): void {
  if (!isNuriInboxEnabled()) {
    log(`누리 받은편지함 비활성(NURI_MAIL_ENABLED=${process.env.NURI_MAIL_ENABLED || '미설정'} · 계정 ${isNuriMailReady() ? '설정됨' : '미설정'}) — 받기를 시작하지 않습니다.`);
    return;
  }
  log(`누리 받은편지함 일꾼 시작: ${nuriMailUser()} · ${TICK_MS / 1000}초 주기`);
  setInterval(() => { void runViralMailTick(); }, TICK_MS);
}

// ── 다리 읽기 · 붙이기(0-1 · D-4) ──────────────────────────────────────

export interface InboxItem {
  id: string; seq: number; linkSeq: number | null; attemptToken: string | null; orderNo: string | null; fromEmail: string; subject: string;
  receivedAt: string | null; text: string | null; textForAgent: string | null; attachments: AttachMeta[]; tooLarge: boolean;
}
const itemOf = (r: any): InboxItem => ({
  id: String(r.id), seq: Number(r.seq), linkSeq: r.link_seq == null ? null : Number(r.link_seq), attemptToken: r.attempt_token ? String(r.attempt_token) : null,
  orderNo: r.order_no ? String(r.order_no) : orderNosIn(String(r.subject || ''))[0] ?? null,
  fromEmail: String(r.from_email || ''), subject: String(r.subject || ''), receivedAt: r.received_at ? new Date(r.received_at).toISOString() : null,
  // Agent 몫 = 제목 + 글을 같은 규칙으로 가린 꼴(제목에 적힌 연락처도 가림 · 25MB 넘은 메일 = 제목만)
  text: r.text_body == null ? null : String(r.text_body), textForAgent: maskPIIForAgent(`제목: ${String(r.subject || '')}\n\n${r.text_body == null ? '' : String(r.text_body)}`),
  attachments: Array.isArray(r.attachments) ? r.attachments : [], tooLarge: r.too_large === true,
});

/** 그 회사에 연결된 회신 20건(link_seq 차례 · after 뒤) */
export async function viralInboxFor(companyId: string, after: number): Promise<InboxItem[]> {
  const r = await query(
    `SELECT i.*, s.attempt_token, s.order_no FROM viral_mail_inbox i JOIN viral_mail_sends s ON s.id = i.send_id
      WHERE i.company_id = $1 AND i.state = 'linked' AND i.link_seq > $2 ORDER BY i.link_seq LIMIT 20`,
    [companyId, Math.max(0, Math.trunc(after) || 0)],
  );
  return r.rows.map(itemOf);
}

/** 미연결 회신 전부(90일 안 · 100건까지) */
export async function viralUnlinked(): Promise<InboxItem[]> {
  const r = await query(
    `SELECT i.*, NULL::uuid AS attempt_token, NULL::text AS order_no FROM viral_mail_inbox i
      WHERE i.state = 'unlinked' AND i.created_at > now() - interval '${KEEP_DAYS} days' ORDER BY i.created_at DESC, i.id LIMIT 100`,
  );
  return r.rows.map(itemOf);
}

/** 첨부 파일(연결된 회신 = 그 회사일 때 · 미연결 = unlinked 줄만 · kept 만) */
export async function viralInboxFile(id: string, n: number, scope: { companyId: string } | { unlinked: true }): Promise<{ abs: string; mime: string; name: string } | null> {
  const r = await query(`SELECT state, company_id, attachments FROM viral_mail_inbox WHERE id = $1`, [id]);
  const row = r.rows[0];
  if (!row) return null;
  if ('companyId' in scope ? !(row.state === 'linked' && String(row.company_id) === scope.companyId) : row.state !== 'unlinked') return null;
  const a = (Array.isArray(row.attachments) ? row.attachments : []).find((x: AttachMeta) => x.n === n && x.kept);
  if (!a) return null;
  const abs = path.join(INBOX_DIR, id, String(n));
  return fs.existsSync(abs) ? { abs, mime: a.mime, name: a.name } : null;
}

/** 붙이기 문(D-4) — 그 토큰의 보낸 기록 줄 · 회사 = companyId · 업체 주소 = 회신 From · 아니면 409 → linkViralReply */
export async function viralLinkDoor(rowId: string, companyId: string, attemptToken: string): Promise<{ linkSeq: number }> {
  return inTx(async (client) => {
    const send = (await client.query(`SELECT id, company_id, partner_email FROM viral_mail_sends WHERE attempt_token = $1`, [attemptToken])).rows[0];
    const row = (await client.query(`SELECT from_email FROM viral_mail_inbox WHERE id = $1`, [rowId])).rows[0];
    if (!row) throw new UserFacingError(404, 'NOT_FOUND', '회신을 찾지 못했어요.');
    if (!send || String(send.company_id) !== companyId || String(send.partner_email).toLowerCase() !== String(row.from_email || '').toLowerCase()) {
      throw new UserFacingError(409, 'VIRAL_LINK_MISMATCH', '이 회신을 보낸 업체와 그 지시서를 받은 업체가 달라요.');
    }
    const r = await linkViralReply(client, { id: String(send.id), company_id: companyId }, { rowId });
    if (r.result === 'other') throw new UserFacingError(409, 'VIRAL_ALREADY_LINKED', '이미 다른 지시서에 붙은 회신이에요.');
    return { linkSeq: r.linkSeq as number };
  });
}
