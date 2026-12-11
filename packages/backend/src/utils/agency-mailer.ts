/**
 * utils/agency-mailer.ts — 대행발송 이메일 접수 · 자동 회신 발신 CT (★2026-08-26 §18-5)
 *
 * outreach-mailer의 계약(3값 sent|rejected|unknown · ENV 없으면 정직하게 잠금)을 복제하되 `to`를 받는다.
 * ⛔ `to`는 아무 데나 못 간다 — **그 메일의 발신 주소이면서 활성 허용 목록에 있는 주소**일 때만.
 *   그 게이트는 호출부(메일 워커)의 단일 지점이 소유한다(위조 메일에 답해도 진짜 소유자에게 간다 · §18-2).
 *   미등록·판정 실패 메일에는 회신 자체가 없다(백스캐터 반사판 금지).
 * ⛔ 계정 축 = 접수 메일함 계정(AGENCY_MAIL_USER/PASS) 하나다. 정산(SMTP_USER)·영업(OUTREACH_SMTP_USER)과
 *   분리된 세 번째 축(평판 분리 · outreach-mailer 헤더 근거와 동일).
 * ⛔ 이 CT가 없으면(ENV 미설정) 회신만이 아니라 **접수·폴링 전체가 잠긴다**(회의론자 필수 4 · 워커가 판정).
 * ⛔ 회신 본문 줄표 0(불변 10) — 문안은 워커의 빌더가 소유하고 여기는 운반만 한다.
 */
import nodemailer from 'nodemailer';
import { isRecipientRejected, isRecipientRefusedError } from './billing-recipients';
import { INVITO_INFO } from '../config/defaults';

export type AgencyMailOutcome = 'sent' | 'rejected' | 'unknown';

/** 접수 메일함 계정(POP3 수신·SMTP 발신 공용). 예: hanjullo@invitocorp.com */
export function agencyMailUser(): string {
  return (process.env.AGENCY_MAIL_USER || '').trim();
}

/** 수신·발신 축이 함께 선다/잠긴다 — 회신은 이 경로의 유일한 통지라 반쪽 가동을 허용하지 않는다 */
export function isAgencyMailerReady(): boolean {
  return !!(agencyMailUser() && (process.env.AGENCY_MAIL_PASS || '').trim());
}

const TOTAL_TIMEOUT_MS = 30_000;

/** ★ 2026-12-07 §26-9 C-3 발신 계정(대행 회신 · 누리 지시서가 같은 발신 몸을 쓴다) */
export interface MailAccount { user: string; pass: string; host: string; port: number }
export interface AccountMail {
  from: string;
  to: string;
  subject: string;
  text: string;
  headers?: Record<string, string>;
  /** 받은 메일의 Message-ID — 같은 스레드로(In-Reply-To/References) */
  inReplyTo?: string | null;
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
  /** 우리가 정한 Message-ID(회신 연결의 열쇠) */
  messageId?: string;
}

/** 대행 접수 메일함 계정(ENV · 호스트 · 포트 기본값 그대로) */
function agencyAccount(): MailAccount {
  return {
    user: agencyMailUser(), pass: (process.env.AGENCY_MAIL_PASS || '').trim(),
    host: (process.env.AGENCY_SMTP_HOST || 'smtps.hiworks.com').trim(), port: Number(process.env.AGENCY_SMTP_PORT) || 465,
  };
}

/**
 * ★ 2026-12-07 §26-9 C-3 계정 하나로 메일 한 통 — transport · 총 시간 30초 · 받는 주소 거부 · accepted 판정(대행 회신 몸을 꺼냄 · 결과 셋 그대로)
 *   sent = 받는 서버가 받음 · rejected = 받는 주소 거부 · unknown = 답 없음 · 시간 넘김(갔을 수 있음)
 */
export async function sendAccountMail(account: MailAccount, mail: AccountMail): Promise<{ outcome: AgencyMailOutcome; detail: string }> {
  const transporter = nodemailer.createTransport({
    host: account.host,
    port: account.port,
    secure: true,
    auth: { user: account.user, pass: account.pass },
    // socketTimeout은 비활동 상한이라 총 소요를 못 막는다 — 아래 Promise.race가 총 상한(billing 선례)
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });

  try {
    const send = transporter.sendMail({
      from: mail.from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      ...(mail.headers ? { headers: mail.headers } : {}),
      ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo, references: mail.inReplyTo } : {}),
      ...(mail.attachments?.length ? { attachments: mail.attachments } : {}),
      ...(mail.messageId ? { messageId: mail.messageId } : {}),
    });
    const info: any = await Promise.race([
      send,
      new Promise((_, reject) => setTimeout(() => reject(new Error('회신 발송 총 시간 초과')), TOTAL_TIMEOUT_MS)),
    ]);
    if (isRecipientRejected(info, mail.to)) {
      return { outcome: 'rejected', detail: `수신 주소가 거부되었습니다: ${mail.to}` };
    }
    const accepted: string[] = Array.isArray(info?.accepted) ? info.accepted.map((x: any) => String(x)) : [];
    if (accepted.some((a) => a.toLowerCase().includes(mail.to.toLowerCase()))) {
      return { outcome: 'sent', detail: String(info?.messageId || '') };
    }
    return { outcome: 'unknown', detail: '발송 결과를 확인하지 못했습니다.' };
  } catch (err: any) {
    console.error('[agency-mail] 회신 발송 실패:', err?.message);
    // 받는 사람 하나가 RCPT TO 에서 영구 거부되면 nodemailer 는 오류로 준다 = 확정 거부(주소 수정 필요)
    if (isRecipientRefusedError(err, mail.to)) return { outcome: 'rejected', detail: `수신 주소가 거부되었습니다: ${mail.to}` };
    return { outcome: 'unknown', detail: String(err?.message || '발송 요청 실패') };
  } finally {
    try { transporter.close(); } catch { /* noop */ }
  }
}

export async function sendAgencyReplyMail(input: {
  to: string;
  subject: string;
  text: string;
  /** 수신 메일의 Message-ID — 같은 스레드로 회신(In-Reply-To/References) */
  inReplyTo?: string | null;
}): Promise<{ outcome: AgencyMailOutcome; detail: string }> {
  if (!isAgencyMailerReady()) {
    return { outcome: 'unknown', detail: '접수 메일 계정(AGENCY_MAIL_USER/PASS)이 설정되지 않았습니다.' };
  }
  const account = agencyAccount();
  return sendAccountMail(account, {
    from: `"한줄로 대행발송" <${account.user}>`,
    to: input.to,
    subject: input.subject,
    text: input.text,
    // 자동응답 루프 방지(§18-5): 우리 회신은 자동 발신임을 밝힌다
    headers: { 'Auto-Submitted': 'auto-replied' },
    inReplyTo: input.inReplyTo,
  });
}

/**
 * ★ 2026-12-10 C183 — 잠긴 첨부 보류의 직원 알림(받는 곳 = 고정 주소 INVITO_INFO.email · 메일 내용에서 주소를 뽑지 않는다).
 *   보내는 계정 = 대행 접수 메일함 · 첨부 0(원본 메일을 붙이지 않는다 · 본문 암호가 직원 메일에 복제되지 않게).
 *   ⛔ 부르는 곳 = agency-send-unlock.ts:sendHoldNotices 하나(설계서 §3-5 · 불변 신설).
 */
export async function sendAgencyStaffMail(input: { subject: string; text: string }): Promise<{ outcome: AgencyMailOutcome; detail: string }> {
  if (!isAgencyMailerReady()) {
    return { outcome: 'unknown', detail: '접수 메일 계정(AGENCY_MAIL_USER/PASS)이 설정되지 않았습니다.' };
  }
  const account = agencyAccount();
  return sendAccountMail(account, {
    from: `"한줄로 대행발송" <${account.user}>`,
    to: INVITO_INFO.email,
    subject: input.subject,
    text: input.text,
    headers: { 'Auto-Submitted': 'auto-generated' },
  });
}
