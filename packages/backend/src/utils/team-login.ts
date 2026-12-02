/**
 * ★ CT: Team 한줄로 다리 로그인(한줄로AI 계정으로 Team 고객사 로그인) — 2026-12-02 · 설계서 team-hanjullo docs/design.md §24
 *
 * 한줄로AI 고객사 로그인 관문(`utils/customer-login.ts`)을 **같은 함수로 그대로 지난다**(24-2).
 * ⛔ 한줄로AI 세션을 만들지 않는다 — hanjul.ai 에 접속해 있는 사람을 밀어내지 않고 마지막 로그인 시각 · 단일 세션 표도 건드리지 않는다(24-1 ④).
 *   세션을 연 것은 Team 기록(member_login)이 소유한다. 여기 통과 기록 = `team_login_verified`(한줄로AI 관문을 다 지남).
 * Team 문이 다른 점 넷 = TEAM_DOOR 한 상수(티켓 문 · 감사 표식 · Team 켜짐 술어 · 실패 셈은 Team 이 한다).
 */
import { ipKeyGenerator } from 'express-rate-limit';
import { query } from '../config/database';
import { isTeamBridgeEnabled } from './team-bridge';
import { evaluateIdentityGate } from './identity-verify';
import { isMfaRequiredFor, MFA_RESEND_COOLDOWN_SECONDS } from './mfa';
import { checkLoginOrigin } from './geo-access';
import { resolveCompanyAccessDenial } from './company-access';
import {
  checkCustomerPassword, startMfaChallenge, checkMfaCode, resendMfaCode, LOGIN_RATE,
  type LoginDoor, type LoginOrigin, type LoginRefusal,
} from './customer-login';

/**
 * 다리 로그인 문 셋의 IP 실패 한도(수치 = LOGIN_RATE · hanjul.ai 로그인 제한기와 같음) — 실패 = 거절 답만(구현 1R #3 · 2R).
 * 세는 것 = 끝난 거절. 처리 중인 요청은 결과가 나기 전까지 「실패일 수도」 자리 하나를 잡는다:
 *   끝난 실패 ≥ 한도 = 막음 · 끝난 실패 + 처리 중 < 한도 = 들어감 · 그 사이 = 처리 중 하나가 끝날 때까지 기다렸다 다시 본다.
 *   → 한꺼번에 몰려도 한 창의 시도는 한도를 넘지 않고, 맞는 비밀번호 요청이 남의 처리 중 요청 때문에 막히지 않는다.
 * 창 = 그 IP 첫 실패부터 windowMs 고정 창 · 프로세스 메모리(옛 express-rate-limit 메모리 저장소와 같은 자리).
 */
type IpSlot = { fails: number; resetAt: number; inFlight: number; waiters: Array<() => void> };
const ipSlots = new Map<string, IpSlot>();

function slotOf(key: string): IpSlot {
  let s = ipSlots.get(key);
  if (!s) ipSlots.set(key, (s = { fails: 0, resetAt: 0, inFlight: 0, waiters: [] }));
  if (s.fails > 0 && Date.now() >= s.resetAt) s.fails = 0;
  return s;
}

// 지난 창 · 빈 자리 치우기(처리 중 · 기다림이 있는 자리는 남긴다)
setInterval(() => {
  const now = Date.now();
  for (const [key, s] of ipSlots) {
    if (s.inFlight === 0 && s.waiters.length === 0 && (s.fails === 0 || now >= s.resetAt)) ipSlots.delete(key);
  }
}, LOGIN_RATE.windowMs).unref();

/** 들어가기 — 막히면 null · 들어가면 끝날 때 한 번 부를 함수(거절 답이었나) · 부르는 쪽이 끝까지 쥐고 꼭 한 번 부른다 */
export async function enterTeamLogin(ip: string): Promise<((refused: boolean) => void) | null> {
  const key = ipKeyGenerator(ip);
  for (;;) {
    const s = slotOf(key);
    if (s.fails >= LOGIN_RATE.max) return null;
    if (s.fails + s.inFlight < LOGIN_RATE.max) {
      s.inFlight++;
      let left = false;
      return (refused: boolean) => {
        if (left) return;
        left = true;
        const t = slotOf(key);
        if (refused) {
          if (t.fails === 0) t.resetAt = Date.now() + LOGIN_RATE.windowMs;
          t.fails++;
        }
        t.inFlight--;
        for (const wake of t.waiters.splice(0)) wake();
      };
    }
    await new Promise<void>((wake) => s.waiters.push(wake));
  }
}

/** Team 켜짐 — 계정의 회사가 Team 으로 값이 가는 회사인가(다리 목록 · 만들기 문과 같은 판정) */
export async function teamGate(user: { company_id?: unknown }): Promise<boolean> {
  if (!user?.company_id) return false;
  return isTeamBridgeEnabled(String(user.company_id));
}

export const TEAM_DOOR: LoginDoor = { site: 'team', auditTag: { via: 'team' }, gate: teamGate, countFailure: 'none' };

export type TeamLoginUser = { id: string; loginId: string; name: string; userType: 'admin' | 'user'; companyId: string };

/** 다리 로그인 문의 답(언제나 200 · 4xx · 5xx = 문 문제만) */
export type TeamLoginAnswer =
  | { state: 'ok'; user: TeamLoginUser }
  | { state: 'mfa'; mfaTicket: string; maskedPhone: string; expiresInMinutes: number; retryAfterSeconds?: number }
  | { state: 'refused'; status: number; code: string; message: string; retryAfterSeconds?: number };

function refusal(status: number, code: string, message: string): TeamLoginAnswer {
  return { state: 'refused', status, code, message };
}

/**
 * 관문 거절 → 다리 답. 코드 없는 401 = 비밀번호 문의 「없음 · 꺼짐 · 비밀번호 틀림」 하나(Team 셈이 세는 LOGIN_FAILED) ·
 * 그 밖 코드 없는 거절 = LOGIN_REFUSED · 문장은 한줄로AI 가 낸 그대로.
 */
function answerOf(r: LoginRefusal): TeamLoginAnswer {
  const code = typeof r.body.code === 'string' ? r.body.code : r.http === 401 ? 'LOGIN_FAILED' : 'LOGIN_REFUSED';
  return {
    state: 'refused',
    status: r.http,
    code,
    message: String(r.body.error ?? ''),
    ...(typeof r.body.retryAfterSeconds === 'number' ? { retryAfterSeconds: r.body.retryAfterSeconds } : {}),
  };
}

const IDENTITY_REQUIRED = () => refusal(403, 'IDENTITY_REQUIRED', '한줄로AI(hanjul.ai)에서 한 번 로그인해 본인인증을 마쳐 주세요.');

/**
 * 인증번호 단계 답 — 다시 받기까지 남은 초를 늘 싣는다(화면이 그 시각까지 다시 받기를 잠금 · 구현 1R #4).
 * 재사용 = 관문이 준 그 번호의 남은 초 · 새로 보냄 = 막 만든 번호라 대기 전부(issueMfaChallenge 의 재발송 대기와 같은 값).
 * hanjul.ai 로그인 답(customer-login.ts 의 몸)은 건드리지 않는다.
 */
function mfaAnswer(b: { mfaTicket: string; maskedPhone: string; expiresInMinutes: number; retryAfterSeconds?: number }): TeamLoginAnswer {
  return {
    state: 'mfa',
    mfaTicket: b.mfaTicket,
    maskedPhone: b.maskedPhone,
    expiresInMinutes: b.expiresInMinutes,
    retryAfterSeconds: b.retryAfterSeconds ?? MFA_RESEND_COOLDOWN_SECONDS,
  };
}

/**
 * 「통과」의 유일한 자리 — 본인인증(12) → 첫 비밀번호 바꾸기(11) → 국외 접속(10 · 이 요청의 접속 IP) → 감사 `team_login_verified`.
 * 한줄로AI 의 세션 열기 직전과 같은 자리 · 같은 판정 함수(evaluateIdentityGate · checkLoginOrigin).
 */
export async function finishForTeam(user: any, origin: LoginOrigin): Promise<TeamLoginAnswer> {
  const identity = await evaluateIdentityGate(user);
  if (identity.status === 'required') return IDENTITY_REQUIRED();
  if (user.must_change_password === true) {
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'login_password_change_required', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId: user.login_id, companyName: user.company_name, via: 'team' }), origin.ip, origin.userAgent]
    );
    return refusal(403, 'PASSWORD_CHANGE_REQUIRED', '한줄로AI(hanjul.ai)에서 비밀번호를 먼저 바꿔 주세요.');
  }
  const geo = await checkLoginOrigin({
    ip: origin.ip,
    userAgent: origin.userAgent,
    userId: user.id,
    companyId: user.company_id ?? null,
    appSource: 'team',
  });
  if (geo.status === 'geo_blocked') return refusal(403, 'GEO_BLOCKED', geo.message);
  await query(
    `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
     VALUES (gen_random_uuid(), $1, 'team_login_verified', 'user', $2, $3, $4, NOW())`,
    [user.id, JSON.stringify({ loginId: user.login_id, companyName: user.company_name, via: 'team' }), origin.ip, origin.userAgent]
  );
  return {
    state: 'ok',
    user: {
      id: String(user.id),
      loginId: String(user.login_id),
      name: String(user.name ?? ''),
      userType: user.user_type === 'admin' ? 'admin' : 'user',
      companyId: String(user.company_id),
    },
  };
}

/** 비밀번호 문 — 관문 1 · 3 ~ 9(같은 CT) → 다중인증이면 본인인증(12) 뒤 인증번호 · 아니면 통과 자리 */
export async function verifyForTeam(p: { loginId: string; password: string; origin: LoginOrigin }): Promise<TeamLoginAnswer> {
  const checked = await checkCustomerPassword({ loginId: p.loginId, password: p.password, origin: p.origin, door: TEAM_DOOR });
  if (checked.status === 'refused') return answerOf(checked);
  const { user } = checked;
  if (!isMfaRequiredFor(user)) return finishForTeam(user, p.origin);
  // 본인인증은 다중인증보다 먼저(hanjul.ai 와 같은 순서)
  const identity = await evaluateIdentityGate(user);
  if (identity.status === 'required') return IDENTITY_REQUIRED();
  return mfaAnswer(await startMfaChallenge({ user, loginId: p.loginId, origin: p.origin, door: TEAM_DOOR }));
}

/** 인증번호 문 — 같은 CT(티켓 문 대조 · 켜짐 · 회사 · 계정 · 인증번호) → 통과 자리 */
export async function mfaForTeam(p: { ticket: string; code: string; origin: LoginOrigin }): Promise<TeamLoginAnswer> {
  const checked = await checkMfaCode({ ticket: p.ticket, code: p.code, origin: p.origin, door: TEAM_DOOR });
  if (checked.status === 'refused') return answerOf(checked);
  return finishForTeam(checked.user, p.origin);
}

/** 다시 받기 문 — 같은 CT */
export async function resendForTeam(p: { ticket: string; origin: LoginOrigin }): Promise<TeamLoginAnswer> {
  const sent = await resendMfaCode({ ticket: p.ticket, origin: p.origin, door: TEAM_DOOR });
  if (sent.status === 'refused') return answerOf(sent);
  return mfaAnswer(sent.body);
}

/**
 * 연결 팀원 대조(Team 일꾼 · 24-3 의 8) — 보낸 계정 id 마다 한 줄.
 * 살아 있음 = 계정 사용 중(is_active · status active · 시스템 아님) · 회사 해지 · 정지 아님(로그인 판정과 같은 함수) · Team 켜짐(teamGate).
 * companyId = 그 계정의 지금 회사(Team 이 세션의 업체와 대조 · 없는 계정 = null).
 */
export async function linkedAlive(userIds: string[]): Promise<{ userId: string; alive: boolean; companyId: string | null }[]> {
  const r = await query(
    `SELECT u.id, u.company_id, u.status, u.is_active, u.is_system, c.status AS company_status
       FROM users u JOIN companies c ON c.id = u.company_id
      WHERE u.id = ANY($1::uuid[])`,
    [userIds]
  );
  const rows = new Map<string, any>(r.rows.map((row: any) => [String(row.id), row]));
  const gateOf = new Map<string, boolean>();
  for (const companyId of new Set(r.rows.map((row: any) => String(row.company_id)))) {
    gateOf.set(companyId, await teamGate({ company_id: companyId }));
  }
  return userIds.map((userId) => {
    const row = rows.get(userId);
    if (!row) return { userId, alive: false, companyId: null };
    const companyId = String(row.company_id);
    const alive = row.is_active === true && row.status === 'active' && row.is_system !== true
      && !resolveCompanyAccessDenial(row.company_status) && gateOf.get(companyId) === true;
    return { userId, alive, companyId };
  });
}
