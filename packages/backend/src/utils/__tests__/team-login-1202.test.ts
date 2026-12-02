// replaces: none
/**
 * Team 다리 로그인 — 소스 계약(★ 2026-12-02 · 설계서 team-hanjullo docs/design.md §24-1 ④ · ⑥ · 24-7)
 *   1. 다리 로그인 CT 는 한줄로AI 세션을 만들지 않는다(issueUserLogin · rotateUserSession · createUserSession 0)
 *   2. hanjul.ai 라우트와 다리가 같은 관문 함수를 부른다(라우트에 관문 몸이 다시 생기지 않음)
 *   3. Team 문은 네 관문 함수에 늘 TEAM_DOOR 를 넘긴다
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const SRC = path.resolve(__dirname, '..', '..');
const read = (...p: string[]) => fs.readFileSync(path.join(SRC, ...p), 'utf8');

describe('다리 로그인 CT', () => {
  it('한줄로AI 세션을 만드는 함수를 부르지 않는다', () => {
    const tl = read('utils', 'team-login.ts');
    for (const fn of ['issueUserLogin', 'rotateUserSession', 'createUserSession', 'clearBlocksOnSuccess', 'last_login_at', "'login_success'"]) {
      expect(tl, fn).not.toContain(fn);
    }
  });

  it('관문 함수 넷을 늘 TEAM_DOOR 로 부른다', () => {
    const tl = read('utils', 'team-login.ts');
    for (const fn of ['checkCustomerPassword', 'startMfaChallenge', 'checkMfaCode', 'resendMfaCode']) {
      const calls = tl.match(new RegExp(`await ${fn}\\(\\{[^}]*\\}\\)`, 'g')) ?? [];
      expect(calls.length, fn).toBeGreaterThan(0);
      for (const c of calls) expect(c, fn).toContain('door: TEAM_DOOR');
    }
  });
});

describe('hanjul.ai 로그인 라우트 = 관문 CT 를 부른다(몸 두 벌 0)', () => {
  it('라우트에 관문 몸이 없다', () => {
    const auth = read('routes', 'auth.ts');
    for (const fn of ['checkCustomerPassword({ loginId, password, origin })', 'startMfaChallenge({ user, loginId, origin })', 'checkMfaCode({', 'resendMfaCode({']) {
      expect(auth, fn).toContain(fn);
    }
    for (const body of ['issueMfaChallenge(', 'verifyMfaChallenge(', 'lockAccountForMfaFailure(', 'verifyMfaTicket(', 'issueMfaTicket(', "'mfa_fail'", "'mfa_locked'", "'mfa_success'", "reason: 'invalid_password', companyName"]) {
      expect(auth, body).not.toContain(body);
    }
    // 라우트는 door 를 넘기지 않는다(넘기면 hanjul.ai 가 Team 문이 된다)
    expect(auth).not.toContain('door:');
  });

  it('IP 실패 제한 수치는 한 곳(LOGIN_RATE) — 라우트 제한기 · 다리 한도 CT 가 같이 읽는다', () => {
    expect(read('routes', 'auth.ts')).toContain('windowMs: LOGIN_RATE.windowMs,\n  max: LOGIN_RATE.max,');
    const tl = read('utils', 'team-login.ts');
    expect(tl).toContain('s.fails >= LOGIN_RATE.max');
    expect(tl).toContain('t.resetAt = Date.now() + LOGIN_RATE.windowMs');
    expect(read('routes', 'team-bridge.ts')).toContain('await enterTeamLogin(');
  });

  it('국외 판정 · 감사 줄 = checkLoginOrigin 하나(세션 회전 · 다리 통과 자리)', () => {
    expect(read('utils', 'session-manager.ts')).toContain('await checkLoginOrigin({');
    expect(read('utils', 'session-manager.ts')).not.toContain('evaluateLoginOrigin(');
    expect(read('utils', 'team-login.ts')).toContain('await checkLoginOrigin({');
  });
});
