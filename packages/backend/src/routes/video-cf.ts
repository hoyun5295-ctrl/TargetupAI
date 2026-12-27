/**
 * ★ 2026-12-07 숏츠 CF 화면 라우트(설계서 = team-hanjullo docs/design.md §26-8 A · B-1 · D-1 · F) · /api/video-cf
 *   판정 · 접수 · 일 = CT utils/video-cf.ts · utils/video-cf-jobs.ts(Team 다리가 같은 함수) · 라우트 = 꼴 받기 + 답만.
 *   GET  /quote          → { ready, prices: { draft, final }, brand, form: { industries, briefLimits, planLimits }, recipes }(C182 예시 · 브랜드 미리 채움)
 *   POST /plan           { brief(recipeId?), hasProduct, productTempIds? } → { plan, flags, syllables }(글 AI 한 번 · 0크레딧 · 문 = AI 존 + 엔진 준비 · recipeId = 레시피 입력 계약 · ★ C210 출연 + productTempIds = 사람마다 옷도 정함)
 *   POST /check          { brief, plan, hasProduct, productTempIds? }  → { flags, syllables }(고친 칸 다시 판정 · AI 0)
 *   POST /photos/read    { productTempIds, people?, fixed?, slots? }   → { photos, pairs, flags }(★ C197 사진 읽기 · 짝 먼저 채우기 · 0크레딧 · ★ C210 slots = 칸 방식)
 *   POST /draft          { brief, plan, productTempId? | productTempIds?, attemptKey } → 202 { jobId }(제품 사진 = /api/image-studio/upload-product 의 tempId · ★ C197 입구 = admitCfDraft)
 *   POST /jobs/:id/reuse                                              → { photos, brief, photosUnknown? } · 410 PRODUCT_EXPIRED(★ C197 다시 만들기 사진 되살리기)
 *   POST /final          { draftJobId, heard, attemptKey }             → 202 { jobId }
 *   GET  /jobs · /jobs/:id · /jobs/:id/file(재생 · 내려받기 = 화면이 같은 파일 하나를 받는다)
 *   GET  /models/:id/:kind(★ C195 · card | view · 인증 앞 · 공개 그림)
 */
import path from 'path';
import { Router, Response } from 'express';
import { authenticate } from '../middlewares/auth';
import { CF_ASSET_DIR, cfModelImageOf } from '../utils/video-cf-models';
import { handleDbMigrationError } from '../utils/db-migration-error';
import { respondUserError } from '../utils/http-error';
import { resolveOwnerScope, canAccessOwnedRow } from '../utils/owner-scope';
import { InsufficientCreditError } from '../utils/ai-credit';
import { getCreditCost } from '../utils/ai-credit-calc';
import { readCfBrief, readCfPlan, planCf, cfFlagsOf, cfLineSyllables, cfFormOf } from '../utils/video-cf';
import { CF_RECIPES, recipeOf } from '../utils/video-cf-recipes';
import { brandDisplayNameOf } from '../utils/brand-scope';   // ★ 2026-12-16 C190
import { readProductTempIds } from '../utils/image-studio';
import { cfCastReads, cfReadPhotos } from '../utils/video-cf-photo';   // ★ C197 · C210
import {
  admitVideoJob, admitCfDraft, reuseVideoJob, isVideoCfReady, videoCfGate, readVideoJob, listVideoJobs, videoJobFile, videoJobView, cfDraftMinutes, CF_PRICE_KEY, VIDEO_MSG,
} from '../utils/video-cf-jobs';

const videoCfRouter = Router();
/** 이름 붙인 처리 함수(Team 다리가 callHandler 로 같은 함수를 부른다 · 설계 A-2 videoCfHandlers · ★ C197 read = 사진 읽기) */
export const videoCfHandlers = {} as Record<'plan' | 'check' | 'read', (req: any, res: any) => Promise<unknown>>;
/** ★ C197 영상 사진 칸(출연 = productTempIds 1 ~ 4 · 한 명 = productTempId) */
const VIDEO_PHOTO_FIELDS = { many: 'productTempIds', one: 'productTempId', max: 4 } as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const bad = (res: Response, code: string, error: string, status = 400) => res.status(status).json({ success: false, error, code });

function sendError(res: Response, err: any): void {
  if (respondUserError(res, err)) return;
  if (err instanceof InsufficientCreditError) { res.status(402).json({ success: false, error: '크레딧이 부족합니다. 충전 후 다시 시도해주세요.', code: 'INSUFFICIENT_CREDIT' }); return; }
  if (handleDbMigrationError(err, res, 'ai_video_jobs')) return;
  console.error('[video-cf] 처리 오류:', err?.message || err);
  res.status(500).json({ success: false, error: '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.', code: 'VIDEO_CF_FAILED' });
}

// ── GET /models/:id/:kind — 영상 모델 얼굴 그림(★ C195 · 인증 앞 = 공개 · <img src> 는 인증 머리가 없음) ──
//   숨길 것 없음(우리 모델 그림뿐 · 엔진 글 · 목소리 글은 이 길에 없음) · 경로 = 모델 표의 파일 이름으로만(cfModelImageOf · 해시 맞을 때만).
videoCfRouter.get('/models/:id/:kind', (req: any, res: Response) => {
  const asset = cfModelImageOf(req.params.id, req.params.kind);
  if (!asset) return res.status(404).json({ success: false, error: '모델 그림을 찾을 수 없어요.' });
  res.setHeader('Content-Type', asset.mime);
  res.setHeader('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
  return res.sendFile(path.join(CF_ASSET_DIR, asset.file));
});

videoCfRouter.use(authenticate);

videoCfRouter.use((req: any, res: Response, next) => {
  if (!req.user?.companyId) return bad(res, 'NO_COMPANY', '회사 권한이 필요합니다.', 403);
  next();
});

videoCfRouter.get('/quote', async (req: any, res: Response) => {
  try {
    // C182 브랜드 칸 미리 채움(brand_name → company_name · 못 읽으면 빈 칸 · 화면이 사람에게 묻는다) · ★ 1216 C190 = 요청 계정 범위
    const brandName = await brandDisplayNameOf({ companyId: req.user.companyId, userId: req.user.userId ?? null }).catch(() => '');
    res.json({
      success: true, ready: await isVideoCfReady(), prices: { draft: getCreditCost(CF_PRICE_KEY.draft), final: getCreditCost(CF_PRICE_KEY.final) },
      draftMinutes: await cfDraftMinutes(req.user.companyId).catch(() => null),   // 실제 걸린 시간(못 읽음 · 그 회사 기록 없음 = null)
      brand: String(brandName || '').trim(),
      form: cfFormOf(),   // 칸 꼴 = 서버 표 하나
      // C182 예시 = 레시피 CT 그대로(카드 글 · 영상 주소 · 칸 · 사진 필수) · pins 는 서버에만
      recipes: CF_RECIPES.map((r) => ({
        id: r.id, industry: r.industry, labels: r.labels, needsPhoto: r.needsPhoto, ...(r.cast ? { cast: r.cast } : {}),   // ★ C197 여러 명 예시만 cast 칸
        sample: { url: `/hub/video/${r.sample.file}`, lines: r.sample.lines },
        cuts: r.frame.cuts.map(({ t0, t1, shot, speaks }) => ({ t0, t1, shot, speaks })),
      })),
    });
  } catch (err) {
    sendError(res, err);
  }
});

videoCfRouter.post('/plan', videoCfHandlers.plan = async (req: any, res: Response) => {
  const { companyId, userId } = req.user;
  try {
    if (await videoCfGate(companyId, req.user, res)) return;
    const b = readCfBrief(req.body?.brief);
    if (!b.ok) return bad(res, 'CF_BRIEF_INVALID', `${b.field} · ${b.message}`);
    // 출연 = 사진 유무를 출연 상품 수가 정함(planCf 출연 갈래 · hasProduct 는 한 명 길에만)
    // ★ C210 출연 + productTempIds = 사진 읽기 답을 붙이고 사람마다 옷도 정함(칸 없음 = 지금 그대로)
    const c = await cfCastReads(companyId, req.body, b.value, true);
    if (!c.ok) return bad(res, c.code, c.message, c.status);
    const out = await planCf(c.brief, { hasProduct: req.body?.hasProduct === true, companyId, userId, recipe: recipeOf(b.value.recipeId) ?? undefined, dress: c.dress });
    if (!out.ok) return bad(res, out.code, out.message);
    res.json({ success: true, plan: out.plan, flags: out.flags, syllables: cfLineSyllables(out.plan) });
  } catch (err) {
    sendError(res, err);
  }
});

videoCfRouter.post('/check', videoCfHandlers.check = async (req: any, res: Response) => {
  const b = readCfBrief(req.body?.brief);
  if (!b.ok) return bad(res, 'CF_BRIEF_INVALID', `${b.field} · ${b.message}`);
  const p = readCfPlan(req.body?.plan);
  if (!p.ok) return bad(res, 'CF_PLAN_INVALID', `${p.field} · ${p.message}`);
  try {
    const c = await cfCastReads(req.user.companyId, req.body, b.value, false);
    if (!c.ok) return bad(res, c.code, c.message, c.status);
    res.json({ success: true, flags: [...c.flags, ...cfFlagsOf(p.value, c.brief, req.body?.hasProduct === true)], syllables: cfLineSyllables(p.value) });
  } catch (err) {
    sendError(res, err);
  }
});

// ── ★ C197 사진 읽기(사진마다 얼굴 · 종류 · 누구 것 + 짝 먼저 채우기 · 0크레딧) ──
videoCfRouter.post('/photos/read', videoCfHandlers.read = async (req: any, res: Response) => {
  const { companyId } = req.user;
  const ids = readProductTempIds(req.body, VIDEO_PHOTO_FIELDS);
  if (!ids || !ids.length) return bad(res, 'BAD_INPUT', '사진을 1장부터 4장까지 골라 주세요.');
  try {
    if (await videoCfGate(companyId, req.user, res)) return;
    res.json({ success: true, ...(await cfReadPhotos(companyId, ids, req.body?.people, req.body?.fixed, undefined, req.body?.slots === true)) });
  } catch (err) {
    sendError(res, err);
  }
});

videoCfRouter.post('/draft', async (req: any, res: Response) => {
  const { companyId, userId } = req.user;
  const attemptKey = String(req.body?.attemptKey ?? '').toLowerCase();
  if (!UUID_RE.test(attemptKey)) return bad(res, 'BAD_INPUT', '요청 꼴이 맞지 않아요.');
  const productTempIds = readProductTempIds(req.body, VIDEO_PHOTO_FIELDS);
  if (!productTempIds) return bad(res, 'BAD_INPUT', '요청 꼴이 맞지 않아요.');
  try {
    if (await videoCfGate(companyId, req.user, res)) return;
    // ★ C197 접수 입구 하나(같은 시도 키 · 대본 판정 · 사진 문 · 뜻 판정 · 접수 = Team runVideo 와 같은 함수)
    const { jobId } = await admitCfDraft({ companyId, userId, attemptKey, brief: req.body?.brief, plan: req.body?.plan, productTempIds });
    res.status(202).json({ success: true, jobId });
  } catch (err) {
    sendError(res, err);
  }
});

// ── ★ C197 다시 만들기 · 다시 불러오기 = 그 일의 사진 되살리기(R10) ──
videoCfRouter.post('/jobs/:id/reuse', async (req: any, res: Response) => {
  try {
    const job = await readVideoJob(req.user.companyId, String(req.params.id));
    if (!job || !canAccessOwnedRow(req, job.user_id)) return bad(res, 'NOT_FOUND', '영상을 찾지 못했어요.', 404);
    res.json({ success: true, ...(await reuseVideoJob(req.user.companyId, job.id)) });
  } catch (err) {
    sendError(res, err);
  }
});

videoCfRouter.post('/final', async (req: any, res: Response) => {
  const { companyId, userId } = req.user;
  const attemptKey = String(req.body?.attemptKey ?? '').toLowerCase();
  const draftJobId = String(req.body?.draftJobId ?? '').toLowerCase();
  if (!UUID_RE.test(attemptKey) || !UUID_RE.test(draftJobId)) return bad(res, 'BAD_INPUT', '요청 꼴이 맞지 않아요.');
  try {
    if (await videoCfGate(companyId, req.user, res)) return;
    // 담당자 = 자기 시안만 마무리(관리자 = 회사 전체 · 판정 = 목록과 같은 함수)
    const draft = await readVideoJob(companyId, draftJobId);
    if (!draft || !canAccessOwnedRow(req, draft.user_id)) return bad(res, 'VIDEO_DRAFT_NOT_READY', VIDEO_MSG.DRAFT_NOT_READY, 409);
    const { jobId } = await admitVideoJob({ companyId, userId, stage: 'final', attemptKey, draftJobId, heard: req.body?.heard === true });
    res.status(202).json({ success: true, jobId });
  } catch (err) {
    sendError(res, err);
  }
});

videoCfRouter.get('/jobs', async (req: any, res: Response) => {
  try {
    res.json({ success: true, jobs: (await listVideoJobs(req.user.companyId, resolveOwnerScope(req))).map(videoJobView) });
  } catch (err) {
    sendError(res, err);
  }
});

videoCfRouter.get('/jobs/:id', async (req: any, res: Response) => {
  try {
    const job = await readVideoJob(req.user.companyId, String(req.params.id));
    if (!job || !canAccessOwnedRow(req, job.user_id)) return bad(res, 'NOT_FOUND', '영상을 찾지 못했어요.', 404);
    res.json({ success: true, job: videoJobView(job) });
  } catch (err) {
    sendError(res, err);
  }
});

videoCfRouter.get('/jobs/:id/file', async (req: any, res: Response) => {
  try {
    const f = await videoJobFile(req.user.companyId, String(req.params.id), { rejected: true });
    if (!f || !canAccessOwnedRow(req, f.job.user_id)) return bad(res, 'NOT_FOUND', '영상을 찾지 못했어요.', 404);
    res.type('video/mp4').sendFile(f.abs);
  } catch (err) {
    sendError(res, err);
  }
});

export default videoCfRouter;
