/**
 * login-issue.ts — 고객사 사용자 로그인 세션 발급·응답 조립 컨트롤타워 (★2026-08-18)
 *
 * 왜 뽑았나
 *   MFA 도입으로 세션 발급 지점이 둘이 됐다 — `/auth/login`(인증 면제·신뢰 기기)과 `/auth/mfa/verify`(코드 통과).
 *   응답 조립이 두 벌이 되면 한쪽만 고쳐지는 날이 온다(회사 정보·권한 필드가 화면 게이팅의 입력이라 조용히 갈린다).
 *   **본문은 기존 `/auth/login` 코드를 그대로 옮긴 것이다** — 기억으로 다시 쓰지 않았다.
 *
 * 호출부는 이 함수만 부르고 자체 세션 SQL·응답 조립을 작성하지 않는다.
 */

import { isDemoCompany } from './demo-company';   // ★ 2026-10-09 로그인 응답 시연 표식
import type { Request } from 'express';
import { query } from '../config/database';
import { TIMEOUTS } from '../config/defaults';
import { generateToken, JwtPayload } from '../middlewares/auth';
import { rotateUserSession, newSessionId, SessionConflict } from './session-manager';
import { clearBlocksOnSuccess } from './login-block';
import type { IdentityClearance } from './identity-verify';
import { handleWatchEvent } from './watch-alert'; // ★ 2026-10-07 지정 계정 감시 알림(로그인 영향 0)

/**
 * 로그인 판정에 쓰는 사용자 행 — `/auth/login`의 조회와 같은 컬럼을 계정 id로 읽는다.
 * 인증 대기 티켓(다중인증 · 본인인증)으로 돌아온 요청이 이것을 쓴다. 조회 문장이 경로마다 따로 있으면
 * 한쪽에만 컬럼이 빠져 회사 상태 판정이 조용히 갈린다.
 * ⛔ `c.status`는 반드시 별칭 `company_status` — `u.*`의 계정 상태를 덮지 않게.
 */
/**
 * ★ 2026-11-29 DB 의 계정 종류(`users.user_type` = admin · user · system) → 로그인 토큰의 역할값(company_admin · company_user).
 *   토큰 발급 두 자리와 Team 다리 만들기(같은 아이디 계정으로 엔진을 부를 때 · utils/team-produce.ts)가 같은 식을 쓴다.
 */
export function tokenUserType(dbUserType: unknown): 'company_admin' | 'company_user' {
  return dbUserType === 'admin' ? 'company_admin' : 'company_user';
}

export async function loadLoginUser(userId: string): Promise<any | null> {
  const result = await query(
    `SELECT u.*, u.must_change_password, u.hidden_features, c.company_name as company_name, c.id as company_code, c.subscription_status, c.usage_type, c.status AS company_status
       FROM users u JOIN companies c ON u.company_id = c.id
      WHERE u.id = $1`,
    [userId]
  );
  return result.rows[0] || null;
}

export type LoginIssueResult =
  | { status: 'ok'; body: any }
  | { status: 'conflict'; conflict: SessionConflict }
  /** 국외 접근 차단 — 세션을 만들지 않았다(전송자격인증 2.2) */
  | { status: 'geo_blocked'; message: string };

/**
 * 세션을 발급하고 로그인 응답 본문을 만든다.
 * 기존 접속이 살아 있고 인계 동의가 없으면 세션을 만들지 않고 conflict를 돌려준다.
 */
export async function issueUserLogin(params: {
  user: any;
  loginId: string;
  appSource: string;
  req: Request;
  takeoverTicket?: any;
  /** (ip, loginId) 차단 해제용 — 원 로그인 경로가 쓰던 값 그대로 */
  ipForBlock: string;
  /**
   * ★ 2026-10-02 본인인증 관문을 지났다는 증표(전송자격인증 2.1 ①-1).
   *   `utils/identity-verify.ts`만 만들 수 있다. 세션을 만드는 경로가 늘어도 관문을 빠뜨리면 tsc가 잡는다.
   */
  identity: IdentityClearance;
}): Promise<LoginIssueResult> {
  const { user, loginId, appSource, req, takeoverTicket, ipForBlock } = params;

  // ★ 2026-10-09 첫 로그인 비밀번호 변경 = 서버 강제(설계서 docs/2026-10-09-demo-company-design.md §7).
  //   옛: 플래그만 응답에 싣고 토큰은 그대로 발급해 화면만 막았다(변경 실패해도 로그인됐다). 이제 세션·토큰을 만들지 않는다 —
  //   화면은 변경 창을 띄우고 /auth/change-password(현재 비밀번호 확인) 뒤 새 비밀번호로 다시 로그인한다(슈퍼관리자 경로와 같은 규칙).
  if (user.must_change_password === true) {
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'login_password_change_required', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId, companyName: user.company_name }), req.ip, req.headers['user-agent'] || '']
    );
    return {
      status: 'ok',
      // ⛔ passwordChangeRequired 이름을 쓰지 않는다 — 그 키는 슈퍼관리자 초기 비밀번호 응답(changeToken)이고 화면이 그쪽으로 보낸다(Codex 1R high).
      //   일반 계정은 user.mustChangePassword 로만 알린다 → 화면 applyLoginSuccess 가 /auth/change-password 창을 띄운다(로그인 · MFA · 본인인증 · 인계 공통).
      body: {
        token: null,
        user: { id: user.id, loginId: user.login_id, name: user.name, userType: tokenUserType(user.user_type), mustChangePassword: true },
      },
    };
  }

  const sessionId = newSessionId();
  const payload: JwtPayload = {
    userId: user.id,
    companyId: user.company_id,
    userType: tokenUserType(user.user_type),
    loginId: user.login_id,
    sessionId,
  };

  const token = generateToken(payload);

  // ★ 2026-09-15 서버 세션 만료 = 처음부터 회사 세션 시간(화면 타이머와 같은 값). 슈퍼관리자 경로와 같은 규칙.
  //   종전 24시간은 "로그인 5분 뒤 첫 요청"(미들웨어 갱신)이 와야 30분으로 줄었다. 로그인 직후 창을 닫으면
  //   세션이 하루 살아 있다가 다음 날 옛 토큰 요청 1건에 되살아나 본인 로그인을 "사용 중"으로 막았다(0915 hoyun).
  //   ⛔ 이 조회를 세션 회전 뒤로 옮기지 말 것. 만료 값이 회전의 입력이다.
  const timeoutResult = await query(
    'SELECT session_timeout_minutes, kakao_enabled FROM companies WHERE id = $1',
    [user.company_id]
  );
  const sessionTimeoutMinutes = timeoutResult.rows[0]?.session_timeout_minutes || TIMEOUTS.companySessionDefaultMinutes;
  const kakaoEnabled = timeoutResult.rows[0]?.kakao_enabled || false;

  const rotate = await rotateUserSession({
    sessionId,
    userId: user.id,
    token,
    appSource,
    req,
    expiresInMinutes: sessionTimeoutMinutes,
    takeoverTicket,
    companyId: user.company_id,   // 회사 범위 예외 판정 입력
  });

  if (rotate.status === 'geo_blocked') {
    return { status: 'geo_blocked', message: rotate.message };
  }

  if (rotate.status === 'conflict') {
    // ★ 2026-10-07 liveIp = 지금 쓰고 있는 쪽 접속 IP(감사 기록에만 · 화면 응답에는 싣지 않는다)
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'login_session_conflict', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId, companyName: user.company_name, liveIp: rotate.liveIp ?? null }), req.ip, req.headers['user-agent'] || '']
    );
    void handleWatchEvent({ kind: 'conflict', userId: user.id, loginId: user.login_id, ip: req.ip || '', otherIp: rotate.liveIp, req });
    return { status: 'conflict', conflict: rotate.conflict };
  }

  // ★ 2026-08-27 이 경로는 고객사 사용자(appSource !== 'super')라 여기까지 오지 않는다.
  //   그래도 열어 두지 않는다 — 나중에 이 헬퍼를 슈퍼관리자에 재사용하면 조용히 통과해 버린다.
  //   세션은 이미 회전됐으므로 통과가 아니라 오류로 접는다.
  if (rotate.status === 'password_change_required') {
    console.error('[login-issue] 고객사 경로에서 비밀번호 변경 요구가 나왔다 — 배선을 확인해야 한다');
    throw new Error('PASSWORD_CHANGE_REQUIRED_ON_USER_PATH');
  }

  if (rotate.takeover) {
    // ★ 2026-10-07 takenOverIp = 밀려난 쪽 접속 IP(그전에는 남지 않아 「어디를 밀어냈는지」 알 수 없었다)
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'login_takeover', 'user', $2, $3, $4, NOW())`,
      [user.id, JSON.stringify({ loginId, companyName: user.company_name, takenOverIp: rotate.liveIp ?? null }), req.ip, req.headers['user-agent'] || '']
    );
    void handleWatchEvent({ kind: 'takeover', userId: user.id, loginId: user.login_id, ip: req.ip || '', otherIp: rotate.liveIp, req });
  }

  // 로그인 기록
  await query(
    `INSERT INTO audit_logs (id, user_id, action, target_type, details, ip_address, user_agent, created_at)
     VALUES (gen_random_uuid(), $1, 'login_success', 'user', $2, $3, $4, NOW())`,
    [user.id, JSON.stringify({ loginId, companyName: user.company_name, userType: user.user_type }), req.ip, req.headers['user-agent'] || '']
  );

  // ★ 2026-10-07 감시 대상이면 사무실 밖 로그인 알림(로그인 기록 INSERT 뒤 · 몇 번째 IP 인지 세려고) · 응답을 기다리게 하지 않는다
  void handleWatchEvent({ kind: 'login', userId: user.id, loginId: user.login_id, ip: req.ip || '', req });

  // ★ D145: 성공 시 같은 (ip, loginId)의 미만료 차단 자동 해제
  await clearBlocksOnSuccess(ipForBlock, loginId, user.id);

  // 로그인 시간 갱신
  await query(
    'UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1',
    [user.id]
  );

  return {
    status: 'ok',
    body: await loginBody({ user, token, userType: payload.userType, kakaoEnabled, sessionTimeoutMinutes }),
  };
}

/**
 * ★ 2026-12-03 로그인 응답 본문 조립 — issueUserLogin 끝의 조립을 글자 그대로 옮겼다(Team 대리 입장 `routes/team-proxy.ts` 가 같은 꼴을 낸다).
 * user = loadLoginUser 와 같은 칸(u.* + 회사 칸) · 화면 게이팅의 입력이라 두 벌로 두지 않는다.
 */
export async function loginBody(p: { user: any; token: string; userType: JwtPayload['userType']; kakaoEnabled: boolean; sessionTimeoutMinutes: number }): Promise<any> {
  const { user, token, kakaoEnabled, sessionTimeoutMinutes } = p;
  return {
    token,
    user: {
      id: user.id,
      loginId: user.login_id,
      name: user.name,
      email: user.email,
      userType: p.userType,
      mustChangePassword: user.must_change_password || false,
      hiddenFeatures: user.hidden_features || [],
      storeCodes: user.store_codes || [],
      company: {
        id: user.company_id,
        name: user.company_name,
        code: user.company_code,
        kakaoEnabled,
        // ★ 2026-10-26 빈 상태(미가입 · 요금제 없음)를 'trial' 로 메우지 않는다 — 체험 중이 아닌 회사가 체험 중으로 보인다(뿌리 대장 R20)
        subscriptionStatus: user.subscription_status || null,
        // ★ 2026-07-03 사용구분: web(웹발송) / agent(QTmsg 에이전트 전용 — 메뉴 게이팅) / both
        usageType: user.usage_type || 'web',
        // ★ 2026-10-09 시연 회사 표식(화면 띠 전용 · 차단 판정은 서버가 따로 한다)
        isDemo: await isDemoCompany(user.company_id),
      },
    },
    sessionTimeoutMinutes,
  };
}
