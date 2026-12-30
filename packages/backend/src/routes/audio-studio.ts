/**
 * ★ 2026-12-28 C214 음원 스튜디오 라우트(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §6 · §14) · /api/audio-studio
 *   판정 · 접수 · 일 = CT utils/audio-studio.ts · 라우트 = 꼴 받기 + 답만.
 *   GET  /quote    → { ready, prices: { tracks, voice }, form, brand }
 *   POST /write    { kind: song | voice, brand, item, note?, mood?, ex? } → { text }(가사 · 읽을 글 · 글 AI · 0크레딧)
 *   POST /jobs     { kind, brief, attemptKey } → 202 { jobId }
 *   GET  /jobs · /jobs/:id · /jobs/:id/take/:n(재생 · ?cut=1 = 영상에 넣는 15초 판) · DELETE /jobs/:id
 */
import { Router, Response } from 'express';
import { authenticate } from '../middlewares/auth';
import { InsufficientCreditError } from '../utils/ai-credit';
import { getCreditCost } from '../utils/ai-credit-calc';
import {
  AUDIO_PRICE_KEY, admitAudioJob, audioFormOf, audioJobView, audioStudioGate, audioStudioTick, audioTakeFile, deleteAudioJob, isAudioStudioReady, listAudioJobs, readAudioBrief, readAudioJob, readTextAsk, writeAudioText,
} from '../utils/audio-studio';
import { brandDisplayNameOf } from '../utils/brand-scope';
import { handleDbMigrationError } from '../utils/db-migration-error';
import { respondUserError } from '../utils/http-error';
import { canAccessOwnedRow, resolveOwnerScope } from '../utils/owner-scope';

const audioStudioRouter = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const bad = (res: Response, code: string, error: string, status = 400) => res.status(status).json({ success: false, error, code });
const GONE = '음원을 찾지 못했어요.';

function sendError(res: Response, err: any): void {
  if (respondUserError(res, err)) return;
  if (err instanceof InsufficientCreditError) { res.status(402).json({ success: false, error: '크레딧이 부족합니다. 충전 후 다시 시도해주세요.', code: 'INSUFFICIENT_CREDIT' }); return; }
  if (handleDbMigrationError(err, res, 'ai_audio_jobs')) return;
  console.error('[audio-studio] 처리 오류:', err?.message || err);
  res.status(500).json({ success: false, error: '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.', code: 'AUDIO_STUDIO_FAILED' });
}

audioStudioRouter.use(authenticate);
audioStudioRouter.use((req: any, res: Response, next) => {
  if (!req.user?.companyId) return bad(res, 'NO_COMPANY', '회사 권한이 필요합니다.', 403);
  next();
});

audioStudioRouter.get('/quote', async (req: any, res: Response) => {
  try {
    const brand = await brandDisplayNameOf({ companyId: req.user.companyId, userId: req.user.userId ?? null }).catch(() => '');
    res.json({ success: true, ready: await isAudioStudioReady(), prices: { tracks: getCreditCost(AUDIO_PRICE_KEY.bgm), voice: getCreditCost(AUDIO_PRICE_KEY.voice) }, form: audioFormOf(), brand: String(brand || '').trim() });
  } catch (err) {
    sendError(res, err);
  }
});

audioStudioRouter.post('/write', async (req: any, res: Response) => {
  const { companyId, userId } = req.user;
  const ask = readTextAsk(req.body);
  if (!ask.ok) return bad(res, 'BAD_INPUT', ask.message);
  try {
    if (await audioStudioGate(companyId, req.user, res)) return;
    const out = await writeAudioText({ ...ask.value, companyId, userId });
    if (!out.ok) return bad(res, 'AUDIO_TEXT_FAILED', out.message);
    res.json({ success: true, text: out.text });
  } catch (err) {
    sendError(res, err);
  }
});

audioStudioRouter.post('/jobs', async (req: any, res: Response) => {
  const { companyId, userId } = req.user;
  const attemptKey = String(req.body?.attemptKey ?? '').toLowerCase();
  if (!UUID_RE.test(attemptKey)) return bad(res, 'BAD_INPUT', '요청 꼴이 맞지 않아요.');
  const b = readAudioBrief(req.body?.kind, req.body?.brief);
  if (!b.ok) return bad(res, 'AUDIO_BRIEF_INVALID', b.message);
  try {
    if (await audioStudioGate(companyId, req.user, res)) return;
    const { jobId } = await admitAudioJob({ companyId, userId, attemptKey, brief: b.value });
    void audioStudioTick().catch(() => undefined);   // 접수 직후 한 번(타이머를 기다리지 않음 · 실패 = 15초 타이머가 이어감)
    res.status(202).json({ success: true, jobId });
  } catch (err) {
    sendError(res, err);
  }
});

audioStudioRouter.get('/jobs', async (req: any, res: Response) => {
  try {
    res.json({ success: true, jobs: (await listAudioJobs(req.user.companyId, resolveOwnerScope(req))).map(audioJobView) });
  } catch (err) {
    sendError(res, err);
  }
});

/** 내가 볼 수 있는 일 하나(없음 · 남의 것 = null) */
const mine = async (req: any) => {
  const job = await readAudioJob(req.user.companyId, String(req.params.id));
  return job && canAccessOwnedRow(req, job.user_id) ? job : null;
};
audioStudioRouter.get('/jobs/:id', async (req: any, res: Response) => {
  try {
    const job = await mine(req);
    if (!job) return bad(res, 'NOT_FOUND', GONE, 404);
    res.json({ success: true, job: audioJobView(job) });
  } catch (err) {
    sendError(res, err);
  }
});
audioStudioRouter.get('/jobs/:id/take/:n', async (req: any, res: Response) => {
  try {
    const job = await mine(req);
    const abs = job && audioTakeFile(job, Number(req.params.n), req.query.cut === '1');
    if (!abs) return bad(res, 'NOT_FOUND', GONE, 404);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.type(abs.endsWith('.mp3') ? 'audio/mpeg' : 'audio/mp4').sendFile(abs);
  } catch (err) {
    sendError(res, err);
  }
});
audioStudioRouter.delete('/jobs/:id', async (req: any, res: Response) => {
  try {
    const job = await mine(req);
    if (!job) return bad(res, 'NOT_FOUND', GONE, 404);
    if (!(await deleteAudioJob(req.user.companyId, job.id))) return bad(res, 'AUDIO_BUSY', '만드는 중인 음원은 지울 수 없어요.', 409);
    res.json({ success: true });
  } catch (err) {
    sendError(res, err);
  }
});

export default audioStudioRouter;
