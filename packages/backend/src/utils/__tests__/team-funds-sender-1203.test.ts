// replaces: none
/**
 * Team 다리 비용 · 발신번호 문(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-5 H3 · H3b · H4 · §25-6) — 단위 · 계약.
 *   1. runChain = express 와 같은 차례(next · 나중 next · 응답 쓰면 멈춤 · 처리 함수 끝 · next(err) 던짐)
 *   2. 다리 답 꼴(실패 = { error: 코드, message: 고객 문장 } · 한국어 아닌 문장만 바꿈 · 입금 요청 = 고른 칸 · 금액 정수)
 *   3. 계약 — 다리 문이 지나는 칸 줄 = 라우트가 등록한 줄(authenticate 뒤) 글자 그대로 · 라우트 몸은 이름만 붙임
 */
import { describe, it, expect, vi } from 'vitest';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
import { readFileSync } from 'fs';
import path from 'path';
import { runChain, requestAs } from '../reply-capture';
import { doorReply, teamDepositView } from '../team-funds-sender';
import { publicErrorText } from '../http-error';

const U = { companyId: 'c1', userId: 'u1', loginId: 'l1', userType: 'company_admin' as const };

describe('runChain', () => {
  it('next 면 다음 칸 · 나중에 부르는 next 도 기다림 · 처리 함수의 답 = 담김', async () => {
    const seen: string[] = [];
    const r = await runChain([
      (_q, _s, next) => { seen.push('a'); next(); },
      async (_q, _s, next) => { await new Promise((x) => setTimeout(x, 5)); seen.push('b'); next(); },
      (_q, _s, next) => { setTimeout(() => { seen.push('c'); next(); }, 5); },
      async (q, s) => { seen.push('h'); s.status(201).json({ who: q.user.userId }); },
    ], requestAs(U, {}));
    expect(seen).toEqual(['a', 'b', 'c', 'h']);
    expect(r).toEqual({ status: 201, body: { who: 'u1' } });
  });
  it('응답을 쓴 칸에서 멈춤(뒤 칸 0) · next(err) · 던짐 = 오류', async () => {
    const after = vi.fn();
    expect(await runChain([(_q, s) => { s.status(409).json({ error: '막힘', code: 'X' }); }, after], requestAs(U, {}))).toEqual({ status: 409, body: { error: '막힘', code: 'X' } });
    expect(after).not.toHaveBeenCalled();
    await expect(runChain([(_q, _s, next) => next(new Error('e1'))], requestAs(U, {}))).rejects.toThrow('e1');
    await expect(runChain([() => { throw new Error('e2'); }], requestAs(U, {}))).rejects.toThrow('e2');
  });
});

describe('다리 답 꼴', () => {
  it('실패 = 코드 · 라우트 문장 그대로 · 한국어 아닌 문장 = 고객 문장 · 성공인데 몸 없음 = 500', () => {
    expect(doorReply({ status: 400, body: { error: '입금자명을 입력해주세요.' } }, (b) => b)).toEqual({ status: 400, body: { error: 'REFUSED', message: '입금자명을 입력해주세요.' } });
    expect(doorReply({ status: 409, body: { error: '시연 회사는 실제로 보내거나 결제하지 않습니다.', code: 'DEMO_BLOCKED' } }, (b) => b).body).toEqual({ error: 'DEMO_BLOCKED', message: '시연 회사는 실제로 보내거나 결제하지 않습니다.' });
    expect(doorReply({ status: 403, body: { error: 'Admin access required' } }, (b) => b).body).toEqual({ error: 'REFUSED', message: '한줄로AI 업체 관리자 계정만 할 수 있어요.' });
    expect(doorReply({ status: 200, body: undefined }, (b) => b).status).toBe(500);
    // 숫자에 붙은 단위 = 우리 문장(용량 안내 그대로) · 로마자 · 밑줄에 붙은 단위 = 원문
    expect(doorReply({ status: 400, body: { error: '파일 하나는 10MB 이하만 올릴 수 있어요.' } }, (b) => b).body.message).toBe('파일 하나는 10MB 이하만 올릴 수 있어요.');
    expect(publicErrorText('파일 하나는 1.5MB 이하만 올릴 수 있어요.')).toBe('파일 하나는 1.5MB 이하만 올릴 수 있어요.');
    expect(publicErrorText('xMB 오류', 'F')).toBe('F');
    expect(publicErrorText('SMS_QUEUE 오류', 'F')).toBe('F');
  });
  it('입금 요청 = 고른 칸만(보류 사유 원문 0) · 금액 = 정수 원 · 시각 = ISO', () => {
    const v = teamDepositView({ message: 'm', reviewRequired: true, request: { id: 'i', amount: '100000.00', depositor_name: '홍길동', status: 'pending', held_reason: '사유', created_at: new Date('2026-12-03T01:00:00Z') } });
    expect(v).toEqual({ message: 'm', reviewRequired: true, request: { id: 'i', amount: 100000, depositorName: '홍길동', status: 'pending', createdAt: '2026-12-03T01:00:00.000Z' } });
    expect(JSON.stringify(v)).not.toContain('사유');
  });
});

describe('계약 — 다리 문의 칸 줄 = 라우트가 등록한 줄', () => {
  const src = (rel: string) => readFileSync(path.resolve(__dirname, '..', '..', rel), 'utf8');
  const STEP = /\b(authenticate|requireCompanyAdmin|demoBlock|senderUploads\.\w+|senderHandlers\.\w+|depositHandlers\.\w+)\b/g;
  /** 라우트 등록 한 줄(router.* 부터 그 처리 함수 이름까지)의 칸 차례 · authenticate 뺌 */
  const routeSteps = (file: string, handler: string): string[] => {
    const s = src(file);
    const at = s.indexOf(`${handler} = async`);
    expect(at, handler).toBeGreaterThan(0);
    return [...s.slice(s.lastIndexOf('router.', at), at + handler.length).matchAll(STEP)].map((m) => m[0]).filter((x) => x !== 'authenticate');
  };
  /** 다리 CT 의 칸 줄(handler 가 든 배열 글자) */
  const doorSteps = (handler: string): string[][] => {
    const s = src('utils/team-funds-sender.ts');
    return [...s.matchAll(/\[([^\[\]]*)\]/g)].map((m) => m[1]).filter((a) => a.includes(handler)).map((a) => [...a.matchAll(STEP)].map((m) => m[0]));
  };
  it('입금 요청 · 소명 = balance 라우트 줄 · 라우터 단 authenticate 만 다름', () => {
    expect(src('routes/balance.ts')).toMatch(/router\.use\(authenticate\);/);
    expect(doorSteps('depositHandlers.request')).toEqual([routeSteps('routes/balance.ts', 'depositHandlers.request')]);
    expect(doorSteps('depositHandlers.explain')).toEqual([routeSteps('routes/balance.ts', 'depositHandlers.explain')]);
  });
  it('발신번호 = sender-registration 라우트 줄(서류 받기 칸 · 시연 · 관리자 차례 그대로)', () => {
    const f = 'routes/sender-registration.ts';
    expect(doorSteps('senderHandlers.createManager')).toEqual([routeSteps(f, 'senderHandlers.createManager')]);
    expect(doorSteps('senderHandlers.register')).toEqual([routeSteps(f, 'senderHandlers.register')]);
    expect(routeSteps(f, 'senderHandlers.register')).toEqual(['demoBlock', 'requireCompanyAdmin', 'senderUploads.documents', 'senderHandlers.register']);
    for (const h of ['ownerStart', 'ownerComplete']) expect(routeSteps(f, `senderHandlers.${h}`)).toEqual(['requireCompanyAdmin', 'demoBlock', `senderHandlers.${h}`]);
    // 목록 셋 · 본인인증 둘 = 함수 안에서 줄을 짠다 → 그 줄의 칸 = [관리자 (· 시연)] + 처리 함수
    const door = src('utils/team-funds-sender.ts');
    expect(door).toContain('runChain([requireCompanyAdmin, h], requestAs(user, {}))');
    for (const h of ['managers', 'my', 'hasApprovedManager']) expect(routeSteps(f, `senderHandlers.${h}`)).toEqual(['requireCompanyAdmin', `senderHandlers.${h}`]);
    expect(door).toContain("runChain([requireCompanyAdmin, demoBlock, step === 'start' ? senderHandlers.ownerStart : senderHandlers.ownerComplete], req)");
  });
});
