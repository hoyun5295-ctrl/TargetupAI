/**
 * mfa.ts — 다중 인증(MFA) 컨트롤타워 (★2026-08-18 전송자격인증 3.4)
 *
 * 무엇을 하나
 *   계정에 등록된 **주 인증번호 1개**로 6자리 코드를 보낸다. **로그인할 때마다 묻는다.**
 *
 * ⛔ ★2026-10-02 기기 신뢰(24시간)를 없앴다 (1001 회의 결정 · Harold 승인)
 *   인증기준 3.4는 "계정 로그인 시" 추가 인증을 요구한다. 일정 시간 유지를 허용한 것은 3.5(추가 인증)뿐이다.
 *   그래서 다중 인증은 유지 시간 없이 매 로그인마다 하고, 유지는 발신 인증(8시간)만 갖는다.
 *   남은 것은 **접속 인계용 1회 통과권**이다 — 인증번호를 통과한 직후 "이미 접속 중" 안내에 동의해
 *   다시 로그인을 보낼 때, 방금 소비한 인증번호를 또 묻지 않게 하는 장치다(0915 hoyun 순환의 처방).
 *   10분 안에 · 같은 기기 · 같은 IP 대역 · 같은 브라우저에서 · **한 번만** 쓰인다.
 *
 * ⛔ 주 번호는 계정당 하나다 (Harold 확정 0818)
 *   인증기준 3.4·3.5가 "다수의 이용자가 공동으로 사용할 수 있는 인증수단은 부적합"을 두 번 못 박고,
 *   2.1이 "실제 발송자 1인당 1계정"을 요구한다. 계정 하나에 번호를 여럿 두고 로그인 때 고르게 하면
 *   그 계정을 여러 사람이 각자 폰으로 쓰는 구조가 되어 두 기준을 동시에 어긴다.
 *   담당자가 여럿이면 번호가 아니라 **계정을 나눈다**.
 *
 * ⛔ 통과권은 기기·IP 대역·브라우저에 묶는다
 *   토큰만 맞으면 통과시키면 토큰이 새는 순간 인증이 무력해진다.
 *
 * ⛔ 전환기 — 번호가 등록된 계정만 태운다
 *   지금 전 계정에 번호가 없다. 전면 적용하면 배포 즉시 전 고객이 못 들어온다.
 *   슈퍼관리자가 순차 등록하고, 전량 등록 후에 "번호 없으면 로그인 불가"로 전환한다.
 *
 * 발송 = 담당자 테스트 라인(`getTestSmsTables()` 첫 테이블 · 기본 SMSQ_SEND_10) + `SYSTEM_SMS_CALLBACK`(1800-8125).
 *   ★ 2026-09-11 인증 라인 → 담당자 테스트 라인(Harold 확정 · 앞으로도 이 라인). 비밀번호 초기화 문자와 같은 라인·같은 적재 형태다.
 * 인증번호 발송분은 고객사 청구에 잡히지 않는다 — 식별 컬럼(app_etc1·app_etc2·bill_id)을 싣지 않아
 *   테스트발송 청구 조건(`app_etc1='test' AND app_etc2=회사`)에 걸리지 않는다. 식별 컬럼을 붙이면 그 순간 청구된다.
 */

import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { Request } from 'express';
import { query, mysqlQuery, pool } from '../config/database';
import { getTestSmsTables } from './sms-queue';
import { restrictAccount, type RequestOrigin } from './account-action';
import { isEnforcedFrom, isPilotTarget } from './rollout-gate';
import { trySendAuthCodeAlimtalk } from './system-alimtalk';

/** 코드 유효시간(분) */
export const MFA_CODE_TTL_MINUTES = 5;
/** 코드 최대 시도 횟수 — 초과하면 챌린지를 폐기하고 계정을 잠근다 */
export const MFA_MAX_ATTEMPTS = 5;
/** 재발송 쿨다운(초) */
export const MFA_RESEND_COOLDOWN_SECONDS = 60;
/**
 * 접속 인계용 1회 통과권 유효시간(분) — 인증 대기 티켓과 같은 길이.
 * ★2026-10-02 종전 `MFA_TRUST_HOURS = 24`(기기 신뢰)를 대체한다. 유지 시간이 아니라 **같은 로그인을 끝내는 시간**이다.
 */
export const MFA_TAKEOVER_PASS_MINUTES = 10;
/** 인증 대기 티켓 유효시간(분) — 코드 입력에 쓰는 시간 */
const MFA_TICKET_TTL_MINUTES = 10;
/** 티켓 JWT 식별 클레임 — authenticate 미들웨어는 userId/userType이 없는 토큰을 거부하므로 이 티켓은 API 인증으로 통과하지 못한다 */
const MFA_PURPOSE = 'mfa_pending';

/**
 * 시행일 게이트 (★Harold 확정 0818 — 9월 1일 시행, 그 전은 사전 고지 기간)
 *
 * 왜 날짜 스위치인가
 *   고객사에 예고 없이 인증을 요구하면 장애로 인식된다. 고지 기간에는 **번호를 미리 등록만** 해두고
 *   인증은 묻지 않는다. 시행일이 되면 등록된 계정부터 자동으로 인증이 걸린다.
 *
 * ⚠ 미설정 = 미시행이 기본값이다. 배포만으로는 아무것도 바뀌지 않는다 —
 *   `MFA_ENFORCE_FROM=2026-09-01` 를 넣는 순간 시행된다. 되돌리려면 그 값을 지우면 된다.
 */
export function isMfaEnforced(now: Date = new Date()): boolean {
  return isEnforcedFrom(process.env.MFA_ENFORCE_FROM, now);
}

/**
 * ★ 2026-09-11 시범 명단 (Harold 확정 · 전송자격인증 4.1 다중인증 로그 증적)
 *
 * 왜 명단인가
 *   담당자 번호가 전 계정에 기입되지 않아 전면 시행하면 혼란이 온다. 시행은 명단 계정에만 건다.
 *   `MFA_PILOT_LOGIN_IDS=hoyun,psy5868,suran` 처럼 로그인 아이디를 쉼표로 적는다(대소문자·공백 무시).
 *
 * ⚠ 비어 있으면 명단 제한이 없다 = 시행일 스위치만으로 번호 등록 계정 전체(종전 동작, 전면 시행 때의 형태).
 *   그래서 시범 운영 중에는 `MFA_ENFORCE_FROM`과 이 값을 **반드시 함께** 넣는다.
 */
export function isMfaPilotTarget(loginId: string | null | undefined): boolean {
  return isPilotTarget(process.env.MFA_PILOT_LOGIN_IDS, loginId);
}

/**
 * 이 계정에 로그인 인증번호를 요구하는가 — 판정은 여기 하나다(로그인 게이트 `auth.ts`가 이것만 부른다).
 *   시행일 스위치 AND 시범 명단 AND 주 인증번호 등록. 셋 중 하나라도 아니면 묻지 않는다.
 */
export function isMfaRequiredFor(
  user: { mfa_phone?: string | null; login_id?: string | null },
  now: Date = new Date()
): boolean {
  if (!user?.mfa_phone) return false;
  if (!isMfaEnforced(now)) return false;
  return isMfaPilotTarget(user.login_id);
}

/** DDL 미적용 감지 — 호출부가 503 DB_MIGRATION_PENDING으로 돌려주기 위한 판정 */
export function isMfaSchemaMissing(err: any): boolean {
  const msg = String(err?.message || '');
  return (
    (msg.includes('column') && msg.includes('does not exist')) ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

/** 화면·로그에 쓰는 마스킹 — 원본 번호를 응답으로 내보내지 않는다 */
export function maskPhone(raw: any): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 7) return '***';
  return `${digits.slice(0, 3)}-****-${digits.slice(-4)}`;
}

/** 접속 IP의 대역(앞 2옥텟) — 같은 사무실·같은 통신사 대역이면 유지, 대역이 바뀌면 재인증 */
export function ipPrefix(raw: any): string {
  const ip = String(raw || '').replace(/^::ffff:/, '').trim();
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\./);
  if (v4) return `${v4[1]}.${v4[2]}`;
  const groups = ip.split(':').filter(Boolean);
  if (groups.length >= 2) return `${groups[0]}:${groups[1]}`;
  return ip || 'unknown';
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/** 6자리 숫자 코드 — 예측 불가 난수(Math.random 금지) */
export function generateMfaCode(): string {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function ticketSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET missing');
  return secret;
}

/**
 * 티켓을 낸 문 — hanjul.ai 로그인(`routes/auth.ts`) · Team 다리 로그인(`utils/team-login.ts`).
 * ★ 2026-12-02 Team 승계 로그인(team-hanjullo docs/design.md §24-2 의 13) — 티켓은 「이 문의 비밀번호 앞 관문을 지났다」의 증명이다.
 *   두 문의 앞 관문이 다르므로(hanjul.ai = (IP · 아이디) 막힘 · Team 문 = Team 셈) 문마다 자기 티켓만 받는다.
 */
export type MfaSite = 'hanjul' | 'team';

/**
 * 문마다 티켓 목적(purpose) — hanjul.ai = 지금 글자(mfa_pending) 그대로 · Team 문 = 따로.
 * 목적으로 가르므로 이 판 이전의 검증기(목적 = mfa_pending 만 받음)도 Team 티켓을 거절한다(되돌리기 호환 · 구현 1R #1).
 */
function ticketPurpose(site: MfaSite): string {
  return site === 'team' ? 'team_mfa_pending' : MFA_PURPOSE;
}

/** 인증 대기 티켓 — 로그인 토큰이 아니다. userId를 표준 클레임명으로 담지 않는다 · hanjul.ai 티켓 = 지금 글자 그대로 */
export function issueMfaTicket(userId: string, challengeId: string, site: MfaSite = 'hanjul'): string {
  return jwt.sign({ purpose: ticketPurpose(site), tuid: userId, chid: challengeId }, ticketSecret(), {
    expiresIn: MFA_TICKET_TTL_MINUTES * 60,
  });
}

/** 부른 문과 티켓의 문이 다르면 null(죽은 티켓과 같은 답) */
export function verifyMfaTicket(ticket: any, site: MfaSite = 'hanjul'): { userId: string; challengeId: string } | null {
  if (!ticket || typeof ticket !== 'string') return null;
  try {
    const decoded = jwt.verify(ticket, ticketSecret()) as any;
    if (decoded?.purpose !== ticketPurpose(site) || !decoded?.tuid || !decoded?.chid) return null;
    return { userId: String(decoded.tuid), challengeId: String(decoded.chid) };
  } catch {
    return null;
  }
}

/**
 * 접속 인계용 통과권을 **쓰고 없앤다**(1회용).
 * 기기 토큰 + IP 대역 + UA가 모두 맞고, 발급 뒤 유효시간 안이어야 한다.
 *
 * ⛔ 조회와 삭제를 한 문장으로 한다 — 조회 뒤 삭제면 같은 토큰으로 동시에 들어온 두 요청이 둘 다 통과한다.
 * ⛔ 옛 24시간 신뢰 행은 통과권으로 쓰이지 않는다 — 조건 둘로 거른다(★Codex 1R).
 *    `created_at` : 발급 뒤 유효시간을 넘긴 행은 쓰지 못한다.
 *    저장된 유효기간 : `expires_at`이 발급 시각 + 통과권 길이 이내인 행만 통과권이다. 배포 직전 10분 안에 만들어진
 *      옛 행은 앞 조건을 통과하지만 유효기간이 24시간이라 여기서 걸린다(배포 순간부터 매 로그인 인증).
 * 저장소는 종전 `mfa_trusted_devices` 표를 그대로 쓴다(DDL 0).
 */
export async function consumeTakeoverPass(userId: string, deviceToken: any, req: Request): Promise<boolean> {
  const token = String(deviceToken || '');
  if (!token) return false;
  const result = await query(
    `DELETE FROM mfa_trusted_devices
      WHERE user_id = $1 AND device_token_hash = $2 AND ip_prefix = $3 AND user_agent_hash = $4
        AND expires_at > NOW()
        AND created_at > NOW() - INTERVAL '1 minute' * $5
        AND expires_at <= created_at + INTERVAL '1 minute' * $5
      RETURNING id`,
    [userId, sha256(token), ipPrefix(req.ip), sha256(String(req.headers['user-agent'] || '')), MFA_TAKEOVER_PASS_MINUTES]
  );
  return result.rows.length > 0;
}

/**
 * 인증을 **실제로 통과한** 번호 (★2026-10-02 Codex 3R).
 *
 * 왜 따로 만드나 — 통과권 발급의 증거로 "방금 인증한 번호"를 넘겨야 하는 자리에, 호출부가 계정을 다시 조회한
 *   `mfa_phone`을 넘겼다. 그 사이 다른 번호 변경이 커밋되면 재조회 값은 새 번호라서 잠금 아래 대조가
 *   "새 번호 = 새 번호"로 통과해 버린다. 같은 뿌리가 세 번째였다 — 재조회한 값은 증거가 아니다.
 *
 * ⛔ 형만으로는 못 막는다 — 계정 행은 `any`로 읽히고, `any`는 어떤 형에도 들어간다(실측: 재조회 값을 넘겨도 tsc 0).
 *    그래서 **실행 시점에도 막는다.** 이 객체는 `markVerifiedPhone`이 만든 것만 아래 명부에 오르고,
 *    `issueTakeoverPass`는 명부에 없는 값(문자열 · 흉내 낸 객체)을 받으면 통과권을 만들지 않는다.
 * 만드는 곳은 둘뿐이다 — 인증번호 검증(`verifyMfaChallenge`)과 본인인증 완료(`identity-verify.ts`).
 */
export interface VerifiedPhone {
  readonly digits: string;
}
const verifiedPhoneRegistry = new WeakSet<object>();

/**
 * 인증을 통과한 번호에 표식을 단다. ⛔ **인증을 실제로 끝낸 자리에서만 부른다**(라우트에서 부르지 않는다 —
 *   계약 테스트가 호출 위치를 고정한다). 조회한 번호에 이 표식을 달면 막으려던 일이 그대로 일어난다.
 */
export function markVerifiedPhone(phone: string): VerifiedPhone {
  const verified: VerifiedPhone = Object.freeze({ digits: String(phone) });
  verifiedPhoneRegistry.add(verified);
  return verified;
}

/**
 * 계정 행을 잠근 채로 **지금의 인증번호**를 읽고 일을 한다 (★2026-10-02 Codex 2R).
 *
 * 왜 있나 — 같은 뿌리가 두 번 나왔다. 인증 결과를 권한(인증번호 소비 · 통과권 발급)으로 바꾸는 문장이
 *   번호 변경과 줄을 서지 않으면, "현재 번호가 맞다"를 확인한 뒤 권한을 쓰기 전 그 틈에 번호가 바뀐다.
 *   번호를 바꾸는 쪽(`identity-verify.ts` 완료)도 같은 계정 행을 먼저 잠그므로, 여기서 잠그면 둘이 한 줄로 선다.
 * ⛔ 잠금 순서는 언제나 **계정 행이 먼저**다(교착 방지). 이 안에서 다른 계정 행을 잠그지 않는다.
 * ⛔ 느린 일(bcrypt 대조 · 외부 호출)을 이 안에 넣지 않는다. 잠금은 판정과 쓰기 한두 문장 동안만 쥔다.
 * 계정이 없으면 일을 하지 않고 null을 돌려준다.
 */
async function withLockedMfaPhone<T>(
  userId: string,
  work: (client: { query: (sql: string, params?: any[]) => Promise<any> }, currentPhone: string | null) => Promise<T>
): Promise<T | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query('SELECT mfa_phone FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (locked.rows.length === 0) {
      await client.query('ROLLBACK');
      return null;
    }
    const out = await work(client, locked.rows[0].mfa_phone ?? null);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* 아래 전파에 포함 */ }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * 인증번호를 통과했는데 "이미 접속 중"으로 세션을 못 받은 경우에만 발급한다.
 * 반환값(평문 토큰)은 그 응답에 실려 나가고, 인계 동의 뒤 재시도 한 번에 소비된다.
 *
 * ⛔ `verifiedPhone` = 방금 인증을 통과한 번호(`markVerifiedPhone`이 만든 것만 받는다). 계정 행을 잠그고 **그 번호가 지금도 계정의 인증번호일 때만** 발급한다
 *    (★Codex 2R). 인증 통과와 발급 사이에 담당자 번호가 바뀌면, 번호 변경이 통과권을 다 지운 뒤에
 *    옛 번호의 인증 결과로 새 통과권이 생긴다. 못 주는 경우는 null — 인계에 동의하면 인증번호를 다시 묻는다.
 */
export async function issueTakeoverPass(
  userId: string,
  req: Request,
  verifiedPhone: VerifiedPhone | null | undefined
): Promise<string | null> {
  // 명부에 없는 값은 증거가 아니다 — 계정 행에서 다시 읽은 번호(문자열)가 여기로 와도 통과권은 나가지 않는다
  if (!verifiedPhone || typeof verifiedPhone !== 'object' || !verifiedPhoneRegistry.has(verifiedPhone)) return null;
  const verifiedDigits = verifiedPhone.digits;
  if (!verifiedDigits) return null;
  const token = crypto.randomBytes(32).toString('hex');
  const issued = await withLockedMfaPhone(userId, async (client, currentPhone) => {
    if (currentPhone !== verifiedDigits) return false;
    await client.query(
      `INSERT INTO mfa_trusted_devices
         (id, user_id, device_token_hash, ip_prefix, user_agent_hash, expires_at, created_at, last_used_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, NOW() + INTERVAL '1 minute' * $5, NOW(), NOW())`,
      [userId, sha256(token), ipPrefix(req.ip), sha256(String(req.headers['user-agent'] || '')), MFA_TAKEOVER_PASS_MINUTES]
    );
    return true;
  });
  return issued ? token : null;
}

/** 계정의 통과권(옛 신뢰 기기 행 포함) 전부 해제 — 인증번호 변경·계정 잠금 시 호출 */
export async function revokeTakeoverPasses(userId: string): Promise<number> {
  const result = await query('DELETE FROM mfa_trusted_devices WHERE user_id = $1', [userId]);
  return (result as any).rowCount ?? 0;
}

export type ChallengeIssue =
  /** 새 코드를 보냈다 */
  | { status: 'sent'; challengeId: string; maskedPhone: string }
  /** 쿨다운 안이라 새로 보내지 않고 **살아있는 코드를 그대로 쓴다** — 사용자는 이미 받은 번호를 입력하면 된다 */
  | { status: 'reused'; challengeId: string; maskedPhone: string; retryAfterSeconds: number };

/** 인증번호 발급 · 잠금이 읽는 요청의 두 칸(접속 IP · 브라우저) = 계정 조치 CT 와 같은 꼴(★2026-12-02) */
export type MfaReq = RequestOrigin;

/**
 * 6자리 코드를 만들어 인증 라인으로 보내고 챌린지를 남긴다.
 * 쿨다운 안이면 새로 보내지 않고 기존 챌린지를 재사용한다(문자 폭탄 방지 + 사용자는 막히지 않는다).
 * ⚠ 코드 평문은 저장하지 않는다 — 해시만 남긴다.
 *
 * ★ 2026-12-02 살아 있는 인증번호는 계정에 하나 — 조회 · 폐기 · 삽입을 계정 행 잠금(withLockedMfaPhone · 번호 변경과 같은 잠금) 안에서 한다.
 *   겹친 두 발급(hanjul.ai 와 Team 다리가 함께 부름 · 같은 창 두 번)도 챌린지 하나 · 문자 하나 · 두 답이 같은 challengeId.
 *   느린 일(코드 해시 · 문자 적재)은 잠금 밖 — 해시는 먼저 만들고(재사용이면 버림) 문자는 커밋 뒤에 보낸다.
 *   문자 적재가 실패하면 그 챌린지만 폐기하고(아직 안 쓴 것만) 오류를 그대로 낸다 — 실패한 번호가 60초 동안 재사용되지 않는다
 *   (team-hanjullo docs/design.md §24-2 의 13 · 24-4 ①).
 */
export async function issueMfaChallenge(userId: string, phone: string, req: MfaReq): Promise<ChallengeIssue> {
  const code = generateMfaCode();
  const codeHash = await bcrypt.hash(code, 8);
  const issued = await withLockedMfaPhone(userId, async (client): Promise<ChallengeIssue> => {
    const recent = await client.query(
      `SELECT id, created_at FROM mfa_challenges
        WHERE user_id = $1 AND consumed_at IS NULL AND expires_at > NOW() AND attempts < $2
        ORDER BY created_at DESC LIMIT 1`,
      [userId, MFA_MAX_ATTEMPTS]
    );
    if (recent.rows.length > 0) {
      const elapsed = (Date.now() - new Date(recent.rows[0].created_at).getTime()) / 1000;
      if (elapsed < MFA_RESEND_COOLDOWN_SECONDS) {
        return {
          status: 'reused',
          challengeId: recent.rows[0].id,
          maskedPhone: maskPhone(phone),
          retryAfterSeconds: Math.ceil(MFA_RESEND_COOLDOWN_SECONDS - elapsed),
        };
      }
    }

    // 미소비 챌린지는 폐기 — 살아있는 코드가 둘 이상이면 안 된다
    await client.query(
      `UPDATE mfa_challenges SET consumed_at = NOW() WHERE user_id = $1 AND consumed_at IS NULL`,
      [userId]
    );

    const inserted = await client.query(
      `INSERT INTO mfa_challenges
         (id, user_id, code_hash, phone, attempts, expires_at, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, $2, $3, 0, NOW() + INTERVAL '1 minute' * $4, $5, $6, NOW())
       RETURNING id`,
      [userId, codeHash, phone, MFA_CODE_TTL_MINUTES, req.ip || '', String(req.headers['user-agent'] || '')]
    );
    return { status: 'sent', challengeId: inserted.rows[0].id, maskedPhone: maskPhone(phone) };
  });
  // 계정 행이 없음 = 넣을 계정이 없다(옛 판은 삽입이 외래 키로 실패했다 · 호출부 답 = 500 그대로)
  if (!issued) throw new Error('MFA_USER_NOT_FOUND');
  if (issued.status === 'reused') return issued;

  try {
    await sendMfaCode(phone, code);
  } catch (err) {
    await query(`UPDATE mfa_challenges SET consumed_at = NOW() WHERE id = $1 AND consumed_at IS NULL`, [issued.challengeId]);
    throw err;
  }
  return issued;
}

/**
 * 인증번호 발송 — 담당자 테스트 라인(★2026-09-11 Harold 확정 · 머리주석 참조).
 * ⚠ 발송이 실패하면 로그인이 불가능해지므로 오류를 삼키지 않고 그대로 올린다(호출부가 사용자에게 알린다).
 * ⛔ 식별 컬럼(app_etc1·app_etc2·bill_id)을 싣지 않는다 — 실으면 테스트발송으로 고객사에 청구된다.
 */
async function sendMfaCode(phone: string, code: string): Promise<void> {
  // ★ 2026-09-19 Harold 지시 — 승인 알림톡(다중인증 인증번호) 우선 · 실패 시 게이트웨이가 같은 문구 SMS로 전환.
  //   스위치(ENV)가 꺼졌거나 알림톡을 못 실으면 아래 종전 문자 그대로(로그인이 막히지 않는다 · CT = system-alimtalk.ts).
  if (await trySendAuthCodeAlimtalk('mfa_login', phone, code)) return;
  await sendAuthCodeSms(phone, `[한줄로] 인증번호 ${code}\n${MFA_CODE_TTL_MINUTES}분 안에 입력해주세요.`);
}

/**
 * 인증 계열 문자 발송 — 로그인 다중인증(3.4)과 발신 인증(3.5)이 **같은 라인·같은 적재 형태**를 쓴다.
 * 심사에서 "인증수단이 하나로 관리된다"가 성립하려면 두 인증이 다른 경로로 나가면 안 된다.
 * ⛔ 식별 컬럼 금지 규율은 위 주석과 동일 — 이 함수 하나가 그 규율을 소유한다.
 */
export async function sendAuthCodeSms(phone: string, message: string): Promise<void> {
  const [table] = await getTestSmsTables();
  const callback = process.env.SYSTEM_SMS_CALLBACK;
  if (!callback) throw new Error('SYSTEM_SMS_CALLBACK 환경변수가 설정되지 않았습니다');
  await mysqlQuery(
    `INSERT INTO ${table} (dest_no, call_back, msg_contents, msg_type, sendreq_time, status_code, rsv1) VALUES (?, ?, ?, 'S', NOW(), 100, '1')`,
    [String(phone).replace(/\D/g, ''), String(callback).replace(/\D/g, ''), message]
  );
}

export type ChallengeVerdict =
  /** 통과 — `phone`은 이 인증이 확인한 번호(소비 순간의 계정 인증번호와 같다) */
  | { status: 'ok'; phone: VerifiedPhone }
  | { status: 'wrong'; remainingAttempts: number }
  | { status: 'locked' }
  | { status: 'expired' };

/**
 * 코드 검증.
 * - 만료·소비된 챌린지는 expired
 * - 발급된 번호가 계정의 현재 인증번호가 아니면 expired(번호가 바뀌면 옛 번호의 인증번호는 죽는다)
 * - 틀리면 시도 횟수 증가, 한도 초과면 locked(호출부가 계정을 잠근다)
 */
export async function verifyMfaChallenge(
  challengeId: string,
  userId: string,
  code: any
): Promise<ChallengeVerdict> {
  // ★ 2026-10-02 (Codex 1R high) 인증번호는 **발급된 번호가 그 계정의 현재 인증번호일 때만** 유효하다.
  //   담당자 번호가 바뀐 뒤에도 옛 번호로 받은 6자리가 통하면, 옛 번호를 가진 사람이 세션을 받는다.
  //   번호를 바꾸는 자리마다 인증번호를 폐기하게 하면 자리가 늘 때마다 빠진다(본인인증 변경 · 슈퍼관리자 등록,
  //   그리고 번호 변경과 동시에 발급 중이던 인증번호). 그래서 쓰는 순간에 현재 번호와 대조한다.
  //   아래 조회의 대조는 빠른 거절용이다. 확정은 맨 끝의 소비 문장이 계정 행 잠금 아래에서 다시 한다.
  const result = await query(
    `SELECT c.id, c.code_hash, c.attempts, c.expires_at, c.consumed_at,
            (c.phone IS NOT DISTINCT FROM u.mfa_phone) AS phone_current
       FROM mfa_challenges c JOIN users u ON u.id = c.user_id
      WHERE c.id = $1 AND c.user_id = $2`,
    [challengeId, userId]
  );
  if (result.rows.length === 0) return { status: 'expired' };

  const row = result.rows[0];
  if (row.consumed_at || new Date(row.expires_at) <= new Date()) return { status: 'expired' };
  if (row.phone_current !== true) return { status: 'expired' };
  if (row.attempts >= MFA_MAX_ATTEMPTS) return { status: 'locked' };

  const matched = await bcrypt.compare(String(code || ''), row.code_hash);
  if (matched) {
    // ★ 2026-10-02 (Codex 2R high) 통과 = **조건이 붙은 한 문장**으로 소비에 성공한 것이다. 갱신 0행이면 실패.
    //   위 조회에서 번호가 맞았어도, 느린 코드 대조(bcrypt) 사이에 담당자 번호가 바뀌면 옛 번호의 인증번호가
    //   통과해 버린다. 계정 행을 잠그고(번호 변경과 줄을 선다) 미소비 · 미만료 · 시도 한도 · 현재 번호를 그 자리에서 다시 본다.
    const verifiedPhone = await withLockedMfaPhone(userId, async (client, currentPhone) => {
      const consumed = await client.query(
        `UPDATE mfa_challenges SET consumed_at = NOW()
          WHERE id = $1 AND user_id = $2 AND consumed_at IS NULL AND expires_at > NOW()
            AND attempts < $3 AND phone IS NOT DISTINCT FROM $4
          RETURNING phone`,
        [challengeId, userId, MFA_MAX_ATTEMPTS, currentPhone]
      );
      return consumed.rows[0] ? String(consumed.rows[0].phone ?? '') : null;
    });
    if (!verifiedPhone) return { status: 'expired' };
    return { status: 'ok', phone: markVerifiedPhone(verifiedPhone) };
  }

  const bumped = await query(
    'UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts',
    [challengeId]
  );
  const attempts = Number(bumped.rows[0]?.attempts ?? MFA_MAX_ATTEMPTS);
  if (attempts >= MFA_MAX_ATTEMPTS) {
    await query('UPDATE mfa_challenges SET consumed_at = NOW() WHERE id = $1', [challengeId]);
    return { status: 'locked' };
  }
  return { status: 'wrong', remainingAttempts: MFA_MAX_ATTEMPTS - attempts };
}

/**
 * 인증 실패 한도 초과 — 계정 잠금 + 통과권 전부 해제 + **이용자 고지**.
 * 인증기준 3.4 ④(실패 초과 시 계정 잠금 및 경고 안내) · 5.1(조치 시 이용자 고지·이력).
 * ⚠ 잠금·세션·고지·이력은 조치 컨트롤타워(`account-action.ts`)가 한 벌로 처리한다 —
 *   여기서 직접 UPDATE하면 경로마다 고지가 빠지는 구멍이 다시 생긴다.
 */
export async function lockAccountForMfaFailure(userId: string, req?: MfaReq): Promise<void> {
  await restrictAccount({ userId, status: 'locked', reason: 'mfa_failure', req });
  await revokeTakeoverPasses(userId);
}
