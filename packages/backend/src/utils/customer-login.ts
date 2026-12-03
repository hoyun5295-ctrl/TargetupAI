/**
 * ★ CT: 한줄로AI 고객사 로그인 관문 — 2026-12-02 Team 승계 로그인(team-hanjullo docs/design.md §24-4 ①)
 *
 * `routes/auth.ts` 의 고객사 로그인(계정 찾기 ~ 비밀번호) · 인증번호 보내기 · 인증번호 확인 · 다시 받기 몸을
 * **글자 그대로 옮겼다**(코드 이동 · 순서 · 감사 줄 · 답 상태 · 몸 같음 · 24-6).
 * 라우트(hanjul.ai)와 Team 다리(`utils/team-login.ts`)가 같은 함수를 부른다 — 관문을 두 벌로 두지 않는다.
 *
 * `origin` = 그 요청의 접속 IP · 브라우저(라우트 = req 값 · 다리 = Team 이 넘긴 값).
 * `door` 없음 = 라우트 = 옮기기 전과 같다. `door` = Team 문이 다른 점 넷(`team-login.ts : TEAM_DOOR` 한 상수):
 *   site = 티켓에 싣고 읽을 때 대조(다른 문 티켓 = 티켓 만료와 같은 답)
 *   auditTag = 감사 details 에 더함
 *   gate = 계정(티켓)을 읽은 바로 뒤 술어 · 거짓 = 비밀번호 문은 없는 계정과 같은 답 · 인증번호 문은 티켓 만료와 같은 답(소비 · 셈 · 잠금 · 문자 0)
 *   countFailure 'none' = 비밀번호 실패를 한줄로AI 막힘 셈에 넣지 않음(기본 문장만 · 셈은 Team 문이 한다)
 */
import bcrypt from 'bcryptjs';
import { query } from '../config/database';
import { resolveCompanyAccessDenial } from './company-access';
import { loadLoginUser } from './login-issue';
import { recordFailureAndMaybeBlock } from './login-block';
import { isHanjulWebOff } from './team-bridge';   // ★ 2026-12-03 Team 전용 회사 관문(B10)
import type { RequestOrigin } from './account-action';
import {
  issueMfaChallenge, issueMfaTicket, verifyMfaTicket, verifyMfaChallenge, lockAccountForMfaFailure,
  MFA_CODE_TTL_MINUTES, type MfaSite, type MfaReq, type VerifiedPhone,
} from './mfa';

/** 로그인 IP 실패 제한(1분 10회) 수치 — hanjul.ai 라우트 제한기와 Team 다리 로그인 문 제한기가 함께 읽는다 */
export const LOGIN_RATE = {
  windowMs: 60 * 1000,
  max: 10,
  message: { error: '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해주세요.' },
};

export type LoginOrigin = { ip: string | undefined; userAgent: string };

export type LoginDoor = {
  site: MfaSite;
  auditTag: Record<string, unknown>;
  gate: (user: any) => Promise<boolean>;
  countFailure: 'none';
};

/** 거절 = 라우트가 그대로 내보내는 답(상태 · 몸) */
export type LoginRefusal = { status: 'refused'; http: number; body: Record<string, any> };

export type MfaStartBody = {
  mfaRequired: true;
  mfaTicket: string;
  maskedPhone: string;
  expiresInMinutes: number;
  resent?: false;
  retryAfterSeconds?: number;
};

/** 라우트 요청 → 관문이 읽는 두 칸 */
export function loginOriginOf(req: RequestOrigin): LoginOrigin {
  return { ip: req.ip, userAgent: req.headers['user-agent'] || '' };
}

function mfaReqOf(origin: LoginOrigin): MfaReq {
  return { ip: origin.ip, headers: { 'user-agent': origin.userAgent } };
}

function refused(http: number, body: Record<string, any>): LoginRefusal {
  return { status: 'refused', http, body };
}

const ticketDead = () => refused(401, { error: '인증 시간이 만료되었습니다. 다시 로그인해주세요.', code: 'MFA_TICKET_INVALID' });

/** 비밀번호 문 실패 답 — ★0827 경고·차단 문구는 CT(login-block)가 소유한다(전송자격인증 3.4). 임계값을 여기서 다시 쓰지 않는다. */
async function passwordFailure(origin: LoginOrigin, loginId: string, door?: LoginDoor): Promise<LoginRefusal> {
  if (door?.countFailure === 'none') return refused(401, { error: '아이디 또는 비밀번호가 일치하지 않습니다.' });
  const fail = await recordFailureAndMaybeBlock(origin.ip || '', loginId);
  return refused(401, {
    error: fail.blockedMessage || ['아이디 또는 비밀번호가 일치하지 않습니다.', fail.warning].filter(Boolean).join(' '),
  });
}

/** 계정 찾기 → (문 술어) → 시스템 계정 → 회사 상태 → 계정 상태 → 비밀번호 (옮긴 자리 = routes/auth.ts 271 ~ 352줄) */
export async function checkCustomerPassword(p: {
  loginId: string;
  password: any;
  origin: LoginOrigin;
  door?: LoginDoor;
}): Promise<LoginRefusal | { status: 'passed'; user: any }> {
  const { loginId, password, origin, door } = p;
  const tag = door?.auditTag;
  const result = await query(
    // ★ 2026-08-18 c.status 추가 — 반드시 별칭 `company_status`.
    //   `u.*`가 이미 `status`(계정 상태)를 싣고 있어 별칭 없이 넣으면 **계정 상태가 회사 상태로 덮인다**
    //   (같은 컬럼명이 둘이면 뒤엣것이 이긴다) → 아래 계정 상태 게이트가 통째로 오작동한다.
    `SELECT u.*, u.must_change_password, u.hidden_features, c.company_name as company_name, c.id as company_code, c.subscription_status, c.usage_type, c.status AS company_status
     FROM users u
     JOIN companies c ON u.company_id = c.id
     WHERE u.login_id = $1`,
    [loginId]
  );

  if (result.rows.length === 0) {
    await query(
      `INSERT INTO audit_logs (id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), 'login_fail', 'user', $1, $2, $3, NOW())`,
      [JSON.stringify({ loginId, reason: 'user_not_found', ...tag }), origin.ip, origin.userAgent]
    );
    return passwordFailure(origin, loginId, door);
  }

  const user = result.rows[0];

  // ★ 2026-12-02 문 술어(Team 켜짐) — 꺼진 회사 = 없는 계정과 같은 답 · 같은 셈(비밀번호를 맞춰 보지 않는다 · 24-1 ⑧)
  if (door && !(await door.gate(user))) {
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'login_fail', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId, reason: 'team_bridge_off', ...tag }), origin.ip, origin.userAgent]
    );
    return passwordFailure(origin, loginId, door);
  }

  // ===== SyncAgent v1.5.0: is_system 계정 로그인 차단 =====
  // 시스템 가상 user (싱크에이전트 uploaded_by 기록용)는 로그인 불가.
  if (user.is_system === true) {
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'login_blocked', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId, reason: 'system_account', ...tag }), origin.ip, origin.userAgent]
    );
    return refused(403, { error: '시스템 계정은 로그인할 수 없습니다.' });
  }

  // ===== ★ 2026-08-18 회사 상태 체크 — 계정 상태보다 먼저 =====
  //   계약이 끝난 고객사는 계정 상태와 무관하게 못 들어온다.
  //   [왜 계정 축이 아니라 회사 축인가] 해지 라우트가 소속 계정을 dormant로 바꾸긴 하지만 그 전파는
  //   경로마다 달라 샌다(실측 0818 — 해지 14곳 중 1곳은 계정이 active, 정지 4곳은 전파 코드 자체가 없다).
  //   전파에 기대지 않고 회사 상태 하나로 닫는다.
  //   판정 소유 = utils/company-access.ts (NULL 취급·긍정 비교 근거는 그쪽 주석)
  const companyDenial = resolveCompanyAccessDenial(user.company_status);
  if (companyDenial) {
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'login_blocked', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId, reason: companyDenial.reason, companyName: user.company_name, ...tag }), origin.ip, origin.userAgent]
    );
    return refused(403, { error: companyDenial.message });
  }

  // ===== 계정 상태 체크 =====
  if (!user.is_active || user.status !== 'active') {
    const statusReason = !user.is_active ? 'account_disabled' : `account_${user.status}`;
    const statusMessages: Record<string, string> = {
      'account_locked': '계정이 잠금 상태입니다. 관리자에게 문의해주세요.',
      'account_dormant': '휴면 계정입니다. 관리자에게 문의해주세요.',
      'account_disabled': '비활성화된 계정입니다. 관리자에게 문의해주세요.',
    };
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'login_blocked', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId, reason: statusReason, status: user.status, companyName: user.company_name, ...tag }), origin.ip, origin.userAgent]
    );
    return refused(403, { error: statusMessages[statusReason] || '로그인할 수 없는 계정입니다. 관리자에게 문의해주세요.' });
  }
  const validPassword = await bcrypt.compare(password, user.password_hash);

  if (!validPassword) {
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'login_fail', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId, reason: 'invalid_password', companyName: user.company_name, ...tag }), origin.ip, origin.userAgent]
    );
    return passwordFailure(origin, loginId, door);
  }

  // ★ 2026-12-03 Team 으로만 로그인하는 회사(team-hanjullo §25-5 B10) — hanjul.ai 로그인 문(door 없음)만 · 비밀번호가 맞은 뒤
  //   Team 다리 로그인(door team) · 대리 입장(이 함수를 지나지 않음)은 이 관문이 없다 · 칸 true(기본) = 지금과 같음
  if (!door && (await isHanjulWebOff(String(user.company_id)))) {
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'login_fail', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId, reason: 'team_only', companyName: user.company_name }), origin.ip, origin.userAgent]
    );
    return refused(403, { error: TEAM_ONLY_LOGIN_MESSAGE, code: 'TEAM_ONLY' });
  }

  return { status: 'passed', user };
}

export const TEAM_ONLY_LOGIN_MESSAGE = '이 회사는 Team 한줄로(team.hanjul.ai)에서 로그인해요.';

/** 인증번호 보내기 · 감사 · 티켓(옮긴 자리 = routes/auth.ts 402 ~ 415줄) · 답 = 401 몸(인증 통과 전에는 로그인 토큰을 주지 않는다 — 티켓만 나간다) */
export async function startMfaChallenge(p: {
  user: any;
  loginId: string;
  origin: LoginOrigin;
  door?: LoginDoor;
}): Promise<MfaStartBody> {
  const { user, loginId, origin, door } = p;
  const issued = await issueMfaChallenge(user.id, user.mfa_phone, mfaReqOf(origin));
  await query(
    `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
     VALUES (gen_random_uuid(), $1, 'mfa_challenge', 'user', $2, $3, $4, NOW())`,
    [user.id, JSON.stringify({ loginId, delivery: issued.status, ...door?.auditTag }), origin.ip, origin.userAgent]
  );
  return {
    mfaRequired: true,
    mfaTicket: issueMfaTicket(user.id, issued.challengeId, door?.site),
    maskedPhone: issued.maskedPhone,
    expiresInMinutes: MFA_CODE_TTL_MINUTES,
    ...(issued.status === 'reused' ? { resent: false as const, retryAfterSeconds: issued.retryAfterSeconds } : {}),
  };
}

/** 티켓 → 사용자 행. 티켓이 죽었으면(또는 다른 문 티켓이면) 처음부터 다시 로그인시킨다 */
async function loadMfaUser(ticket: any, site?: MfaSite) {
  const parsed = verifyMfaTicket(ticket, site);
  if (!parsed) return null;
  // ★ 2026-10-02 조회 문장을 CT로 옮겼다(본인인증 티켓 경로와 같은 것을 쓴다 · 문장 불변)
  const user = await loadLoginUser(parsed.userId);
  if (!user) return null;
  return { user, challengeId: parsed.challengeId };
}

/**
 * 인증번호 확인(옮긴 자리 = routes/auth.ts 547 ~ 595줄 · `mfa_success` 감사까지).
 * 통과 = 계정 · 이 인증이 확인한 번호(phone · 라우트가 인계 409 의 통과권에 그대로 쓴다).
 */
export async function checkMfaCode(p: {
  ticket: any;
  code: any;
  origin: LoginOrigin;
  door?: LoginDoor;
}): Promise<LoginRefusal | { status: 'passed'; user: any; phone: VerifiedPhone }> {
  const { origin, door } = p;
  const tag = door?.auditTag;
  const loaded = await loadMfaUser(p.ticket, door?.site);
  if (!loaded) return ticketDead();
  const { user, challengeId } = loaded;
  // ★ 2026-12-02 문 술어 — 꺼진 회사 = 티켓 만료와 같은 답(인증번호를 맞춰 보지도 · 세지도 · 잠그지도 않는다 · 24-2 의 4)
  if (door && !(await door.gate(user))) return ticketDead();

  // 티켓 발급 이후 회사·계정 상태가 바뀌었을 수 있다 — 통과 직전에 다시 본다
  const denial = resolveCompanyAccessDenial(user.company_status);
  if (denial) return refused(403, { error: denial.message });
  if (!user.is_active || user.status !== 'active') {
    return refused(403, { error: '로그인할 수 없는 계정입니다. 관리자에게 문의해주세요.' });
  }

  const verdict = await verifyMfaChallenge(challengeId, user.id, p.code);

  if (verdict.status === 'locked') {
    await lockAccountForMfaFailure(user.id, mfaReqOf(origin));
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'mfa_locked', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId: user.login_id, ...tag }), origin.ip, origin.userAgent]
    );
    return refused(423, {
      error: '인증번호를 여러 번 잘못 입력해 계정이 잠겼습니다. 담당자에게 문의해주세요.',
      code: 'ACCOUNT_LOCKED',
    });
  }
  if (verdict.status === 'expired') {
    return refused(401, { error: '인증번호가 만료되었습니다. 다시 받아주세요.', code: 'MFA_EXPIRED' });
  }
  if (verdict.status === 'wrong') {
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'mfa_fail', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId: user.login_id, remainingAttempts: verdict.remainingAttempts, ...tag }), origin.ip, origin.userAgent]
    );
    return refused(401, {
      error: `인증번호가 일치하지 않습니다. (남은 횟수 ${verdict.remainingAttempts}회)`,
      code: 'MFA_WRONG',
      remainingAttempts: verdict.remainingAttempts,
    });
  }

  // 통과(★2026-10-02 기기 신뢰 없음 · 다음 로그인 때 다시 묻는다)
  await query(
    `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
     VALUES (gen_random_uuid(), $1, 'mfa_success', 'user', $2, $3, $4, NOW())`,
    [user.id, JSON.stringify({ loginId: user.login_id, ...tag }), origin.ip, origin.userAgent]
  );
  return { status: 'passed', user, phone: verdict.phone };
}

/** 인증번호 다시 받기(옮긴 자리 = routes/auth.ts 641 ~ 669줄) */
export async function resendMfaCode(p: {
  ticket: any;
  origin: LoginOrigin;
  door?: LoginDoor;
}): Promise<LoginRefusal | { status: 'sent'; body: { mfaTicket: string; maskedPhone: string; expiresInMinutes: number } }> {
  const { origin, door } = p;
  const loaded = await loadMfaUser(p.ticket, door?.site);
  if (!loaded) return ticketDead();
  const { user } = loaded;
  // ★ 2026-12-02 문 술어 — 꺼진 회사 = 티켓 만료와 같은 답(문자 0)
  if (door && !(await door.gate(user))) return ticketDead();
  if (!user.mfa_phone) {
    return refused(400, { error: '등록된 인증번호가 없습니다. 담당자에게 문의해주세요.' });
  }

  const issued = await issueMfaChallenge(user.id, user.mfa_phone, mfaReqOf(origin));
  if (issued.status === 'reused') {
    return refused(429, {
      error: `${issued.retryAfterSeconds}초 후에 다시 받을 수 있습니다.`,
      code: 'MFA_COOLDOWN',
      retryAfterSeconds: issued.retryAfterSeconds,
    });
  }

  await query(
    `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
     VALUES (gen_random_uuid(), $1, 'mfa_challenge', 'user', $2, $3, $4, NOW())`,
    [user.id, JSON.stringify({ loginId: user.login_id, delivery: 'resend', ...door?.auditTag }), origin.ip, origin.userAgent]
  );
  // 챌린지가 새로 생겼으므로 티켓도 새로 발급한다(옛 티켓은 옛 챌린지를 가리킨다)
  return {
    status: 'sent',
    body: {
      mfaTicket: issueMfaTicket(user.id, issued.challengeId, door?.site),
      maskedPhone: issued.maskedPhone,
      expiresInMinutes: MFA_CODE_TTL_MINUTES,
    },
  };
}
