import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { query } from '../config/database';
import { TIMEOUTS, LIMITS, superAdminSessionMinutesFor } from '../config/defaults';
import { requestContext } from '../utils/request-context';
import { isBestLayoutViewer } from '../utils/audit-log';
import { fetchAdminRole, canForMethod } from '../utils/admin-role';
import { endSessions, readSessionEndReason, sessionEndMessage, SESSION_TOKEN_EXPIRED_MESSAGE } from '../utils/session-manager';
import { proxyGate } from '../utils/team-proxy';

export interface JwtPayload {
  userId: string;
  companyId?: string;
  userType: 'super_admin' | 'company_admin' | 'company_user';
  loginId: string;
  sessionId?: string;
  /** ★2026-12-03 Team 대리 접속 토큰만 가진다(utils/team-proxy.ts enterGrant) — 있으면 authenticate 가 proxyGate 를 지난다 */
  proxyGrantId?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

// ★ 보안: JWT_SECRET 미설정 시 서버 기동 차단 (fail-fast)
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error('❌ [FATAL] JWT_SECRET 환경변수가 설정되지 않았습니다. 서버를 시작할 수 없습니다.');
  process.exit(1);
}

export const generateToken = (
  payload: JwtPayload,
  /** ★2026-12-03 대리 토큰만 넘김(그날 24:00 KST) · 없으면 지금 그대로 LIMITS.jwtExpiry */
  expiresAt?: Date,
): string => {
  const expiresIn = expiresAt ? Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000)) : LIMITS.jwtExpiry;
  return jwt.sign(payload as object, JWT_SECRET, { expiresIn } as any);
};

// last_activity_at 갱신 주기 (5분)
const ACTIVITY_UPDATE_INTERVAL = TIMEOUTS.activityUpdate;

export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as JwtPayload;

    // ★ 2026-08-18: 같은 비밀키로 서명되지만 API 인증용이 아닌 단명 토큰들(접속 인계 동의 티켓,
    //   슈퍼관리자 2FA 등록 토큰)이 Bearer로 재사용되는 것을 막는다.
    //   아래에 "sessionId 없는 토큰은 통과"시키는 분기가 있어, 가드가 없으면 그대로 인증을 통과한다.
    //   토큰 종류를 하나씩 나열하지 않고, API 인증 토큰이 반드시 갖는 값(userId + userType)으로 판정한다.
    if (!decoded.userId || !decoded.userType) {
      return res.status(401).json({ error: 'Invalid token' });
    }

    req.user = decoded;
    // 이후 호출 체인(callAIWithFallback 등)이 현재 사용자 ID를 인자 없이 읽도록 컨텍스트 저장
    requestContext.enterWith({ userId: decoded.userId, companyId: decoded.companyId, userType: decoded.userType });

    // ★2026-08-30 보안 보강 B4 — sessionId 없는 토큰은 거절한다. 과도기 유예("배포 후 자연 만료")였는데
    //   발급 3지점(auth.ts 2곳·login-issue.ts) 전부가 sessionId를 실은 지 오래고 만료도 24시간이라
    //   정상 토큰은 이 분기에 올 수 없다. 남겨 두면 위조·탈취 토큰이 sessionId만 빼고
    //   세션 대조(강제 로그아웃·유휴 만료)를 통째로 건너뛴다.
    if (!decoded.sessionId) {
      return res.status(401).json({ error: 'Invalid token' });
    }

    // ★ 세션 유효성 체크 — is_active + expires_at 만료 여부
    const sessionResult = await query(
      'SELECT id, last_activity_at, expires_at FROM user_sessions WHERE id = $1 AND user_id = $2 AND is_active = true',
      [decoded.sessionId, decoded.userId]
    );

    if (sessionResult.rows.length === 0) {
      // ★ 2026-11-19 C145 — 꺼진 세션은 끈 원인대로 말한다(살아 있는 행 조회는 그대로 · 0행일 때만 원인을 한 번 더 읽는다 · R56)
      const reason = await readSessionEndReason(decoded.sessionId, decoded.userId);
      return res.status(401).json({
        error: sessionEndMessage(reason),
        forceLogout: true,
        code: 'SESSION_ENDED',
        reason,
      });
    }

    // ★ 보안: expires_at 지났으면 세션 만료 처리 (브라우저 닫았다 열어도 서버가 차단)
    const expiresAt = new Date(sessionResult.rows[0].expires_at);
    const now = new Date();
    if (now > expiresAt) {
      // 세션 비활성화(끄는 문장 = 세션 CT 하나 · 원인 expired)
      endSessions({ query }, 'id = $1', [decoded.sessionId], 'expired').catch(() => {});
      return res.status(401).json({
        error: sessionEndMessage('expired'),
        forceLogout: true,
        code: 'SESSION_ENDED',
        reason: 'expired',
      });
    }

    // ★2026-12-03 Team 대리 토큰만 문지기를 지난다(활동 갱신 0 = 대리 세션 끝 = 허가 끝) · 그 밖 토큰은 이 줄을 지나지 않는다
    if (decoded.proxyGrantId !== undefined) return proxyGate(req, res, next, decoded);

    // last_activity_at + expires_at 갱신 (5분 간격 — DB 부하 최소화)
    const lastActivity = new Date(sessionResult.rows[0].last_activity_at);
    if (now.getTime() - lastActivity.getTime() > ACTIVITY_UPDATE_INTERVAL) {
      // 활동이 있으면 expires_at도 연장
      // ★ 2026-09-27 한줄로 V2 S2-04 — 고객사는 회사 설정 시간(companies.session_timeout_minutes · 없거나 0이면 기본값 = 연장 라우트와 같은 규칙).
      //   옛: 회사 설정과 무관하게 30분으로 되돌려, 설정이 더 긴 회사도 API 호출 없이 30분이 지나면 서버가 끊었다.
      // ★ 2026-10-02 기본값 = TIMEOUTS.companySessionDefaultMinutes(8시간). 로그인·연장과 같은 상수를 본다.
      const isSuper = decoded.userType === 'super_admin';
      const sessionSql = isSuper
        ? `UPDATE user_sessions SET last_activity_at = NOW(), expires_at = NOW() + INTERVAL '1 minute' * $2 WHERE id = $1`
        : `UPDATE user_sessions SET last_activity_at = NOW(),
                  expires_at = NOW() + INTERVAL '1 minute' * COALESCE((
                    SELECT NULLIF(c.session_timeout_minutes, 0) FROM users u JOIN companies c ON c.id = u.company_id WHERE u.id = $2
                  ), $3::int)
            WHERE id = $1`;
      query(
        sessionSql,
        isSuper
          ? [decoded.sessionId, superAdminSessionMinutesFor(decoded.loginId)]
          : [decoded.sessionId, decoded.userId, TIMEOUTS.companySessionDefaultMinutes]
      ).catch(err => console.error('세션 활동 갱신 실패:', err));
    }

    next();
  } catch (error: any) {
    // ★ 2026-11-19 C145 결정 ③ — 24시간 로그인 시간이 끝난 토큰은 안내와 함께 끝낸다(서명 틀림 등은 지금 그대로)
    if (error?.name === 'TokenExpiredError') {
      return res.status(401).json({ error: SESSION_TOKEN_EXPIRED_MESSAGE, forceLogout: true, code: 'TOKEN_EXPIRED' });
    }
    return res.status(401).json({ error: 'Invalid token' });
  }
};

/**
 * ★ 2026-11-19 C145 — 서명 · 만료만 본다(세션 행 조회 0). 공개 방문 기록이 「이 브라우저는 누구 것」을 적을 때만 쓴다.
 * API 인증 토큰 꼴(userId + userType)이 아니면 null.
 */
export const verifyApiTokenSignature = (token: string): JwtPayload | null => {
  try {
    const d = jwt.verify(token, JWT_SECRET) as JwtPayload;
    return d && d.userId && d.userType ? d : null;
  } catch {
    return null;
  }
};

export const requireSuperAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (!req.user || req.user.userType !== 'super_admin') {
    return res.status(403).json({ error: 'Super admin access required' });
  }
  next();
};

/**
 * ★ 2026-09-03 베스트 구성(참조 골격) 열람 게이트 — ENV 허용 계정(기본 ceo) AND 등급표. fail-closed(판정 실패 = 403).
 * 라우트마다 덧대지 않고 `router.use('/best-layout', …)` 한 곳에서 모든 입구를 덮는다(LESSONS_BACKEND 0829).
 */
export const requireBestLayoutViewer = async (req: Request, res: Response, next: NextFunction) => {
  if (!(await isBestLayoutViewer(req.user?.userId))) {
    return res.status(403).json({ error: '베스트 구성 열람 권한이 없습니다.' });
  }
  next();
};

/**
 * ★ 2026-10-03 등급표 축 하나로 라우트를 막는다(보안 · 인증 묶음: 금칙어 · 국외 접근 통제 · 로그인 차단).
 * 필요한 수준은 요청 방식이 정한다(`canForMethod`: 조회 = 조회 · DELETE = 삭제 · 그 밖 = 변경).
 * fail-closed — 등급 조회 실패 · 미등록은 최저 등급(`support`)이라 열리지 않는다.
 * ⚠ `authenticate` · `requireSuperAdmin` 뒤에 둔다(req.user 가 있어야 등급을 본다).
 */
export const requireAdminArea = (key: string) => async (req: Request, res: Response, next: NextFunction) => {
  const role = await fetchAdminRole(req.user?.userId);
  if (!canForMethod(role, key, req.method)) {
    return res.status(403).json({ error: '이 화면을 쓸 수 있는 등급이 아닙니다.' });
  }
  next();
};

export const requireCompanyAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (!req.user || (req.user.userType !== 'company_admin' && req.user.userType !== 'super_admin')) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

// ★ D162-4 (2026-05-15) PDF 0515 알림톡 #3 root cause fix:
//   `/:id` 라우트가 같은 파일 뒤의 명시 path 라우트(`/kakao-templates` 등)를 가로채는 사고 방지.
//   req.params.id가 UUID 형식이 아니면 next('route')로 다음 라우트 매칭으로 진행 → 명시 path 라우트 정확 매칭 보장.
//   path-to-regexp regex 패턴 (`/:id([0-9a-f-]{36})`)이 Express 4/5 path-to-regexp 버전 차이로 의도대로 작동 안 할 우려 100% 제거.
//   Express 버전 무관 작동 보장.
export const requireUuidId = (req: Request, _res: Response, next: NextFunction) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id || '')) return next('route');
  next();
};

export default { authenticate, requireSuperAdmin, requireCompanyAdmin, requireUuidId, generateToken };
