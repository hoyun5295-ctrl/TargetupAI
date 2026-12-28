/**
 * ★ 2026-12-22 C202 스팸 문안 고치기 라우트 · /api/spam-fix(설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §6-6)
 *   판단 · 보내기 · 기억 = CT utils/spam-fix/* · 라우트 = 요금제 문 + 꼴 받기 + 답만.
 *   POST /runs · GET /runs · GET /runs/:id · POST /runs/:id/url · POST /runs/:id/open · POST /runs/:id/stop
 *   볼 수 있는 일감 = 그 회사 · 담당자 = 자기 것. 차감 = 찾았을 때만(CT fix-run 이 결과 저장과 함께 · 설계서 §24).
 *   시작하는 자리 둘(★2026-12-26 Harold) = AI 오퍼레이터의 카드(요금제 문 + 회사 스위치 spam_diag_enabled) · 막힌 무료 체험 검사(체험 스위치 · 기본 꺼짐 · 요금제 문 없음).
 *   ⛔ 요금제 문은 새로 시작할 때만 — 보기 · 멈춤 · 주소 물음의 답 · 보관한 결과 열기는 열어 둔다.
 */
import { Router, type Request, type Response } from 'express';
import { authenticate } from '../middlewares/auth';
import { demoBlock } from '../utils/demo-company';
import { resolveOwnerScope } from '../utils/owner-scope';
import { isUuid } from '../utils/normalize';
import { handleDbMigrationError } from '../utils/db-migration-error';
import { migrationPendingBody } from '../utils/db-errors';
import { aiZonePlanBlocked } from '../utils/plan-guard';
import { readFixParent } from '../utils/spam-diag';
import { hasLiteralVar } from '../utils/var-tokens';
import { answerFixUrl, fixRunView, listFixRuns, openFixRun, readFixRunFor, startFixRun, stopFixRun, type FixRun } from '../utils/spam-fix/fix-run';
import { FIX_SHORT_HOSTS } from '../utils/spam-fix/fix-plan';

const router = Router();
router.use(authenticate);

const userOf = (req: Request) => (req as any).user as { userId: string; companyId: string };
const bad = (res: Response, status: number, code: string, error: string, extra: Record<string, unknown> = {}) => res.status(status).json({ success: false, code, error, ...extra });
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const short = (res: Response) => bad(res, 402, 'INSUFFICIENT_CREDIT', '크레딧이 부족합니다. 충전 후 다시 시도해주세요.');
const FAIL = '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.';

/** 처리 함수 공통 — DDL 전 = 503 DB_MIGRATION_PENDING · 그 밖 = 500 한 문장(원문은 로그만) */
const guard = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try { await fn(req, res); } catch (err: any) {
    if (handleDbMigrationError(err, res, 'spam_fix_runs')) return;
    console.error('[spam-fix] 처리 오류:', err?.message || err);
    if (!res.headersSent) bad(res, 500, 'SPAM_FIX_FAILED', FAIL);
  }
};
async function mine(req: Request, res: Response): Promise<FixRun | null> {
  const id = str(req.params.id);
  const r = isUuid(id) ? await readFixRunFor(id, userOf(req).companyId, resolveOwnerScope(req)) : null;
  if (!r) bad(res, 404, 'NOT_FOUND', '고친 기록을 찾을 수 없어요.');
  return r;
}

/** 화면이 준 칸 이름 → 받는 사람 값 — 본문에 글자 그대로 있는 이름의 글자 값만(그 값으로 만든 글이 검사가 보낸 글과 같은지는 startFixRun 이 본다) */
const sampleOf = (b: any): Record<string, string> => Object.fromEntries(
  Object.entries<unknown>(b.sample ?? {}).filter((x): x is [string, string] => /^%.+%$/.test(x[0]) && typeof x[1] === 'string' && hasLiteralVar(str(b.body), x[0])),
);

router.post('/runs', demoBlock, guard(async (req, res) => {
  const u = userOf(req);
  const b = req.body || {};
  const testId = str(b.testId);
  // 검사 창에서 시작 = 그 사람이 볼 수 있는 막힌 무료 체험 검사 · 발신번호 · 유형 · 막힌 통신사는 그 검사에서 읽는다(화면 값을 믿지 않는다)
  const parent = testId ? (isUuid(testId) ? await readFixParent(testId, u.companyId, resolveOwnerScope(req)) : null) : undefined;
  if (parent === null) return bad(res, 404, 'NOT_FOUND', '막힌 무료 체험 검사를 찾을 수 없어요.');
  if (!parent && await aiZonePlanBlocked(req, res)) return undefined;
  const r = await startFixRun({
    companyId: u.companyId, userId: u.userId, owner: parent ? 'check' : 'card', body: str(b.body), subject: str(b.subject), callback: parent ? parent.callback : str(b.callback), isAd: b.isAd === true,
    ...(typeof b.swapLinks === 'boolean' ? { swapLinks: b.swapLinks } : {}), ...(typeof b.fee === 'number' ? { fee: b.fee } : {}),
    ...(parent ? { parentTestId: parent.id, carriers: parent.blocked, lms: parent.messageType === 'LMS', sent: parent.sent, sample: sampleOf(b) } : {}),
  });
  if (r.ok) return res.json({ success: true, id: r.id });
  if (r.code === 'credit') return short(res);
  if (r.code === 'schema') return res.status(503).json(migrationPendingBody('spam_fix_runs'));
  const status = r.code === 'busy' || r.code === 'price' ? 409 : r.code === 'off' || r.code === 'demo' ? 403 : r.code === 'cap' ? 429 : r.code === 'device' ? 503 : 400;
  return bad(res, status, `FIX_${r.code.toUpperCase()}`, r.error, r.runId ? { runId: r.runId } : {});
}));

router.get('/runs', guard(async (req, res) => {
  res.json({ success: true, runs: await listFixRuns(userOf(req).companyId, resolveOwnerScope(req)), shortHosts: FIX_SHORT_HOSTS });
}));

router.get('/runs/:id', guard(async (req, res) => {
  const r = await mine(req, res);
  if (r) res.json({ success: true, run: await fixRunView(r) });
}));

router.post('/runs/:id/url', demoBlock, guard(async (req, res) => {
  const r = await mine(req, res);
  if (!r) return;
  if (typeof req.body?.swap !== 'boolean' || !Array.isArray(req.body.urls)) return bad(res, 400, 'BAD_INPUT', '바꿀지 그대로 둘지 골라 주세요.');
  if (!(await answerFixUrl(r.id, req.body.swap, req.body.urls))) return bad(res, 409, 'FIX_LATE', '시간이 지나 멈췄어요. 다시 시작해 주세요.');
  return res.json({ success: true });
}));

router.post('/runs/:id/open', demoBlock, guard(async (req, res) => {
  const r = await mine(req, res);
  if (!r) return;
  const got = await openFixRun(r.id);
  if (got === 'short') return short(res);
  if (got === 'gone') return bad(res, 409, 'FIX_NOT_HELD', '열 결과가 없어요. 새로 고침해 주세요.');
  return res.json({ success: true });
}));

router.post('/runs/:id/stop', guard(async (req, res) => {
  const r = await mine(req, res);
  if (!r) return;
  await stopFixRun(r.id);   // 이미 끝난 일감이면 그대로
  res.json({ success: true });
}));

export default router;
