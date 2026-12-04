/**
 * C177 기능3 문안 검수 = 보이는 글의 결과만(★ 2026-12-04 · 설계서 docs/2026-12-04-c177-copy-review-feature3-design.md §5 · 뿌리 R122)
 *
 * F1 판정 결과에 검수한 글이 실린다(세 갈래) · F2 /ai-line/review 문 · 입력 검사 · F3 화면 묶음 함수(reviewOf · reviewTone).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { stripComments } from './helpers/producer-scan';

const m = vi.hoisted(() => ({
  ai: vi.fn(async (_p: any): Promise<string> => '{}'),
  blocked: false,
}));

vi.mock('../../middlewares/auth', () => ({ authenticate: (_q: any, _r: any, n: any) => n() }));
vi.mock('../plan-guard', async (orig) => ({
  ...(await orig() as any),
  aiZonePlanBlocked: vi.fn(async (_q: any, res: any) => {
    if (!m.blocked) return false;
    res.status(403).json({ success: false, error: '이 기능은 요금제 가입 후 이용할 수 있어요.' });
    return true;
  }),
}));
vi.mock('../../config/database', () => {
  const q = vi.fn(async () => ({ rows: [] }));
  return { default: { query: q, connect: vi.fn() }, query: q, pool: { query: q, connect: vi.fn() } };
});
vi.mock('../../services/ai', async (orig) => ({ ...(await orig() as any), callAIWithFallback: (p: any) => m.ai(p) }));

import { checkCompliance } from '../../services/ai-orchestrator';
import router from '../../routes/ai-line';
import { reviewOf, reviewTone, reviewFailNote, COPY_REVIEW_MIN } from '../../../../frontend/src/utils/copy-review';
import { operatorTypedMsgType } from '../operator-final-copy';
import { previewExpiredMessage, PREVIEW_EXPIRED_MESSAGE, APPROVAL_EXPIRED_MESSAGE } from '../automarketing-preview';

function handler(method: string, path: string) {
  const layer = (router as any).stack.find((l: any) => l.route && l.route.path === path && l.route.methods[method]);
  const hs = layer.route.stack.map((s: any) => s.handle);
  return hs[hs.length - 1];
}
function mockRes() {
  const res: any = { statusCode: 200, body: undefined };
  res.status = (c: number) => { res.statusCode = c; return res; };
  res.json = (b: any) => { res.body = b; return res; };
  return res;
}
const USER = { companyId: '00000000-0000-0000-0000-000000000001', userId: 'u1', userType: 'company_user' };
const SPAM = '100% 무료 당첨! 오늘만 확정 혜택 지금 바로 받으세요!!!';

beforeEach(() => {
  m.blocked = false;
  m.ai.mockReset();
  m.ai.mockImplementation(async () => JSON.stringify({ passed: false, riskLevel: 'high', warnings: ['과장 표현'], suggestions: ['"100%" 를 빼세요'] }));
});

describe('F1 판정 결과 = 검수한 글을 싣는다(세 갈래)', () => {
  it('AI 성공 = 판정 값 + text 그대로', async () => {
    const r = await checkCompliance(SPAM, 'LMS', true, USER.companyId);
    expect(r).toEqual({ passed: false, riskLevel: 'high', warnings: ['과장 표현'], suggestions: ['"100%" 를 빼세요'], text: SPAM, channel: 'LMS', isAd: true, completed: true });
    expect(m.ai.mock.calls[0][0].source).toBe('compliance-check');
    // 구현 1R #2 — 5분 캐시 = 판정 형식인 답만(형식 아닌 답이 캐시되면 「다시 검수」가 5분 동안 같은 실패)
    const cacheIf = m.ai.mock.calls[0][0].cacheIf as (t: string) => boolean;
    expect(cacheIf(JSON.stringify({ passed: true, riskLevel: 'low', warnings: [], suggestions: [] }))).toBe(true);
    expect(cacheIf(JSON.stringify({ passed: 'false', riskLevel: 'low' }))).toBe(false);
    expect(cacheIf(JSON.stringify({ passed: true, riskLevel: ['low'] }))).toBe(false);
    expect(cacheIf('판정 아님')).toBe(false);
  });
  it('5자 미만 = AI 0 · text 그대로', async () => {
    const r = await checkCompliance(' 짧음 ', 'SMS', false);
    expect(r).toMatchObject({ text: ' 짧음 ', channel: 'SMS', isAd: false, passed: false, completed: true });
    expect(m.ai).not.toHaveBeenCalled();
  });
  it('AI 던짐 = 불통과 · medium · 판정 못함(completed false) · text 그대로', async () => {
    m.ai.mockImplementation(async () => { throw new Error('down'); });
    const r = await checkCompliance(SPAM, 'SMS', true);
    expect(r).toMatchObject({ passed: false, riskLevel: 'medium', text: SPAM, channel: 'SMS', isAd: true, completed: false });
  });
  it('판정 형식 아님(passed 글자 · 위험도 없음 · 밖 값) = 실패 갈래(불통과 · completed false) · 대소문자 · 공백만 다른 위험도 = 판정', async () => {
    for (const bad of [
      { passed: 'false', riskLevel: 'low', warnings: [], suggestions: [] },
      { passed: true, warnings: [], suggestions: [] },
      { passed: true, riskLevel: 'none', warnings: [], suggestions: [] },
      { passed: true, riskLevel: ['low'], warnings: [], suggestions: [] },
      ['x'],
    ]) {
      m.ai.mockImplementation(async () => JSON.stringify(bad));
      expect(await checkCompliance(SPAM, 'SMS', true)).toMatchObject({ passed: false, riskLevel: 'medium', completed: false });
    }
    m.ai.mockImplementation(async () => JSON.stringify({ passed: true, riskLevel: ' Low ', warnings: [], suggestions: [] }));
    expect(await checkCompliance(SPAM, 'SMS', true)).toMatchObject({ passed: true, riskLevel: 'low', completed: true });
  });
});

describe('F2 POST /review = AI 존 문 · 입력 검사 · 결과 = 판정 그대로', () => {
  const call = async (body: any) => { const res = mockRes(); await handler('post', '/review')({ user: USER, body }, res); return res; };
  it('정상 = review.text 가 보낸 글', async () => {
    const res = await call({ body: SPAM, channel: 'LMS', isAd: true });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ success: true, review: { passed: false, riskLevel: 'high', text: SPAM, channel: 'LMS', isAd: true } });
    expect(m.ai).toHaveBeenCalledTimes(1);
  });
  it('5자 미만 · 2,000자 초과 · 글 아님 · 채널 밖 · 채널 글 아님 · 광고 참거짓 아님 = 400 · 판정 호출 0', async () => {
    for (const body of [
      { body: '짧다', channel: 'SMS', isAd: false },
      { body: 'ㄱ'.repeat(2001), channel: 'SMS', isAd: false },
      { body: 123, channel: 'SMS', isAd: false },
      { body: SPAM, channel: 'KAKAO', isAd: false },
      { body: SPAM, channel: ['SMS'], isAd: false },
      { body: SPAM, channel: 'SMS', isAd: 'yes' },
      { body: SPAM, channel: 'SMS' },
    ]) {
      const res = await call(body);
      expect(res.statusCode).toBe(400);
      expect(res.body?.code).toBe('REVIEW_INVALID');
    }
    expect(m.ai).not.toHaveBeenCalled();
  });
  it('판정 못함(AI 실패) = 503 REVIEW_UNAVAILABLE · 판정 결과를 주지 않는다', async () => {
    m.ai.mockImplementation(async () => { throw new Error('down'); });
    const res = await call({ body: SPAM, channel: 'SMS', isAd: true });
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({ success: false, code: 'REVIEW_UNAVAILABLE' });
    expect(res.body.review).toBeUndefined();
    m.ai.mockImplementation(async () => JSON.stringify({ passed: 'false', warnings: [], suggestions: [] }));   // 예외 없이 온 형식 아닌 답
    const res2 = await call({ body: SPAM, channel: 'SMS', isAd: true });
    expect(res2.statusCode).toBe(503);
    expect(res2.body?.code).toBe('REVIEW_UNAVAILABLE');
  });
  it('요금제 막힘 = 403 · 판정 호출 0', async () => {
    m.blocked = true;
    const res = await call({ body: SPAM, channel: 'SMS', isAd: true });
    expect(res.statusCode).toBe(403);
    expect(m.ai).not.toHaveBeenCalled();
  });
  it('광고 false = 정보로 판정 · 결과에 isAd false', async () => {
    const res = await call({ body: SPAM, channel: 'SMS', isAd: false });
    expect(m.ai.mock.calls[0][0].userMessage).toContain('정보 (Info)');
    expect(res.body.review).toMatchObject({ channel: 'SMS', isAd: false });
  });
});

describe('F3 화면 묶음 = 보이는 글 · 종류 · 광고가 셋 다 같은 결과만', () => {
  const r = (text?: string, channel = 'LMS', isAd = true) => ({ passed: true, riskLevel: 'low' as const, warnings: [], suggestions: [], completed: true, ...(text !== undefined ? { text, channel, isAd } : {}) });
  const K = { text: '가나다라마', channel: 'LMS', isAd: true };
  it('셋 다 같고 판정을 마침 = 그 결과 · 다른 글 · 다른 종류 · 다른 광고 · 조건 없는 옛 결과 · 판정 못함 · 빈 값 = null', () => {
    expect(reviewOf(K, r('가나다라마'))).toEqual(r('가나다라마'));
    expect(reviewOf(K, r('가나다라'))).toBeNull();
    expect(reviewOf(K, r('가나다라마', 'SMS'))).toBeNull();
    expect(reviewOf(K, r('가나다라마', 'lms'))?.text).toBe('가나다라마');
    expect(reviewOf(K, r('가나다라마', 'LMS', false))).toBeNull();
    expect(reviewOf(K, r())).toBeNull();
    expect(reviewOf(K, { ...r('가나다라마'), completed: false })).toBeNull();   // 판정 못한 결과(AI 실패) = 다시 검수
    expect(reviewOf(K, { ...r('가나다라마'), completed: undefined })).toBeNull();
    expect(reviewOf(K, { ...r(), text: '가나다라마' })).toBeNull();
    expect(reviewOf(K, null, undefined)).toBeNull();
    expect(reviewOf(K, r('x'), r('가나다라마'))?.text).toBe('가나다라마');
  });
  it('상태 말 = 높음 → 발송 차단 권장 · 통과 + 낮음 → 통과 · 그 밖 → 검토 필요', () => {
    expect(reviewTone({ ...r('a'), riskLevel: 'high' })).toBe('block');
    expect(reviewTone({ ...r('a'), passed: false, riskLevel: 'high' })).toBe('block');
    expect(reviewTone(r('a'))).toBe('pass');
    expect(reviewTone({ ...r('a'), passed: false })).toBe('warn');
    expect(reviewTone({ ...r('a'), riskLevel: 'medium' })).toBe('warn');
    expect(COPY_REVIEW_MIN).toBe(5);
  });
  it('실패 안내 = 4xx(창 만료 · 요금제 · 길이) 서버 안내만 · 5xx · 판정 못함 · 망 = null(다시 검수)', () => {
    expect(reviewFailNote({ status: 410, message: '미리보기가 만료됐어요. 다시 [제안 받기]를 눌러 주세요.' })).toBe('미리보기가 만료됐어요. 다시 [제안 받기]를 눌러 주세요.');
    expect(reviewFailNote({ status: 403, message: '' })).toBe('이 문안은 지금 검수할 수 없어요.');
    expect(reviewFailNote({ status: 503, message: '검수 결과를 받지 못했어요.' })).toBeNull();
    expect(reviewFailNote({ status: 500 })).toBeNull();
    expect(reviewFailNote({ status: 429, message: '요청이 많아요.' })).toBeNull();   // 요청 제한 = 다시 보내도 되는 4xx(구현 3R #1)
    expect(reviewFailNote({ status: 408 })).toBeNull();
    expect(reviewFailNote(new TypeError('Failed to fetch'))).toBeNull();
    expect(reviewFailNote(null)).toBeNull();
    // 훅 · 판이 이 안내를 쓴다(안내가 있으면 다시 검수 단추 0)
    const hook = stripComments(readFileSync(join(__dirname, '..', '..', '..', '..', 'frontend', 'src', 'components', 'check', 'CopyReview.tsx'), 'utf8'));
    expect(hook).toContain("setFailNote(reviewFailNote(err)); setPhase('failed');");
    expect(hook).toMatch(/\{failed && \(failNote\s*\?\s*<p className="mt-1\.5 text-\[12px\] text-rose-700">\{failNote\}<\/p>/);
  });
});

describe('F4 직접 쓴 문안 회차 = 실제 판정(옛 통과 고정 B-1202-1)', () => {
  const src = stripComments(readFileSync(join(__dirname, '..', 'continuous-operator.ts'), 'utf8'));
  it('buildFixedCopyRoundResult 가 회차 글 · 종류 · 광고로 판정을 부르고 · 부르는 곳이 기다린다', () => {
    const fn = /async function buildFixedCopyRoundResult\([\s\S]*?\n\}/.exec(src.replace(/\r\n/g, '\n'))?.[0] ?? '';
    expect(fn).toContain('const body = operator.fixedCopy?.body || ');
    expect(fn).toContain('compliance: await checkCompliance(body, channel, true, operator.companyId)');
    expect(src).toMatch(/orchestratorResult = await buildFixedCopyRoundResult\(/);
  });
});

describe('F5 자동마케팅에서 사람이 쓴 글의 검수 종류 = 서버 나가는 문안 확정 함수(구현 1R #1)', () => {
  const ctx = { benefit: null, opt080: '0801234567', callback: '' };
  it('단문 설정 + (광고) · 080 을 붙여 90바이트 안 = SMS · 넘으면 LMS · 장문 · MMS 설정 = 그대로', () => {
    expect(operatorTypedMsgType('가'.repeat(10), 'SMS', ctx)).toBe('SMS');
    expect(operatorTypedMsgType('가'.repeat(40), 'sms', ctx)).toBe('LMS');   // 본문 80바이트 + (광고) · 무료거부 줄 = 90 초과
    expect(operatorTypedMsgType('가'.repeat(10), 'LMS', ctx)).toBe('LMS');
    expect(operatorTypedMsgType('가'.repeat(10), 'MMS', ctx)).toBe('MMS');
  });
  it('카드 편집 · 미리보기 창 직접 쓴 문안의 서버 문 = 그 확정 함수의 종류로 판정 · 같은 입력 · 응답 한 벌', () => {
    const src = (rel: string) => stripComments(readFileSync(join(__dirname, '..', '..', rel), 'utf8')).replace(/\r\n/g, '\n');
    const routes = src('routes/ai.ts');
    for (const [name, typed] of [['reviewProposalCopy', 'await proposalTypedMsgType(gate.companyId, req.params.id, body)'], ['reviewPreviewCopy', 'await previewTypedMsgType(previewId, gate.companyId, gate.userId, body)']]) {
      const fn = new RegExp(`async function ${name}\\([\\s\\S]*?\\n\\}\\);`).exec(routes)?.[0] ?? '';
      expect(fn, name).toContain('const body = copyReviewText(req.body?.body);');
      expect(fn, name).toContain(typed);
      expect(fn, name).toContain('return respondCopyReview(res, await checkCompliance(body, msgType, true, gate.companyId));');
    }
    expect(src('utils/continuous-operator.ts')).toContain('return c ? operatorTypedMsgType(body, c.pj?.channel?.recommended, c.ctx) : null;');
    const preview = src('utils/automarketing-preview.ts');
    expect(preview).toContain('return e ? operatorTypedMsgType(body, e.input.channel, await previewCopyContext(e, true)) : null;');   // 080 조회 실패 = 던짐(구현 2R #1)
    expect(preview).toContain("const opt080 = strict ? await getOpt080Number(owner, e.companyId) : await getOpt080Number(owner, e.companyId).catch(() => '');");
    expect(preview).toContain('return finalCopiesOf(result, await previewCopyContext(e));');   // 나가는 문안과 같은 문맥
    // 창 만료 안내 = 그 창의 다시 여는 길(구현 3R #2 · 4R) · 고르는 곳 = previewExpiredMessage 하나 · 창 보관본을 쓰는 두 주소(수정 · 검수)가 같이 쓴다
    expect(previewExpiredMessage('renewal')).toBe(APPROVAL_EXPIRED_MESSAGE);
    expect(previewExpiredMessage('new')).toBe(PREVIEW_EXPIRED_MESSAGE);
    expect(previewExpiredMessage(undefined)).toBe(PREVIEW_EXPIRED_MESSAGE);
    expect(routes.split("error: previewExpiredMessage(req.body?.window), code: 'PREVIEW_EXPIRED'").length - 1).toBe(2);
    expect(routes).not.toMatch(/window === 'renewal'/);
    const page = readFileSync(join(__dirname, '..', '..', '..', '..', 'frontend', 'src', 'pages', 'ContinuousOperatorPage.tsx'), 'utf8');
    expect(page).toContain('JSON.stringify({ preview_id: cur.data.previewId, revision: cur.data.revision, window: cur.mode, ...patch })');
  });
});
