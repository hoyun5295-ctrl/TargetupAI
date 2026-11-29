/**
 * ★ 행사 캠페인 API (2026-07-08)
 *
 * 1) POST /api/event-campaigns/extract-image — 업로드 이미지(스샷) → 행사 내용 텍스트 (vision 판독, 3크레딧 성공 시 차감)
 * 2) 생성 초안 DB 임시 보관 (소멸 방지) — 3채널 생성 세트를 계정에 보관하고 재개:
 *    POST   /api/event-campaigns/drafts            — 세트 생성
 *    PATCH  /api/event-campaigns/drafts/:id         — 채널 payload/상태/제목 갱신
 *    GET    /api/event-campaigns/drafts             — 활성 세트 목록(최근 30일) — 재개용
 *    GET    /api/event-campaigns/drafts/:id         — 세트 1건
 *    POST   /api/event-campaigns/drafts/:id/archive — 보관 종료(status='archived')
 *
 * 발송·정산 테이블은 건드리지 않는다 — 생성 payload JSON만 별도 테이블(event_campaign_drafts)에 보관.
 * 신규 테이블 미생성(배포 순간) = handleDbMigrationError 503(DB_MIGRATION_PENDING).
 */
import { Router, Response } from 'express';
import multer from 'multer';
import { authenticate } from '../middlewares/auth';
   // ★ 2026-10-17 템플릿 캠페인 이벤트 페이지 읽기
import { lineBannerOf } from '../utils/line-template-page';
import { resolveOwnerScope } from '../utils/owner-scope';
import { query } from '../config/database';
import { normalizeEventText } from '../utils/event-brief';
import { extractEventsFromImages, MAX_EVENT_IMAGES } from '../utils/event-image-extract';
import { handleDbMigrationError } from '../utils/db-migration-error';
import { InsufficientCreditError } from '../utils/ai-credit';
// ★ 2026-09-06 S5 재료 입구(사본 저장 · 텍스트 비었을 때만 판독 · 견적)
import { requirePlanFeature } from '../utils/plan-guard';
import { saveMaterialImages, extractMaterialsText, quickPlanLocked, quickMaterialsEnabled, quoteFromBuildMaterials, QUICK_CARD_UPLOAD_MAX } from '../utils/campaign-quick';
// ★ 2026-09-14 T4 AI 자동제작 v1 견적(POST · 재료 본문) — 신규 ENV 게이트 · 화면 배지·버튼 잠금·금액의 단일 출처
import { isBuildMaterialsV1, aiAutoBuildEnabled, aiAutoBuildErrorResponse, AI_AUTO_BUILD_CARDS_MAX, AI_AUTO_BUILD_CARD_IMAGES, AI_AUTO_BUILD_PRODUCTS_MAX, AI_AUTO_BUILD_MIN_TEXT_CHARS } from '../utils/ai-auto-build-materials';
import { isCdpEnabledForPlan } from '../utils/cdp-auth';
// ★ 2026-09-27 만들기 개편 S12 — 주소 하나 → 재료 프리필(AI 0 · 가드 크롤 · 렌더 대기 0 · 10분 캐시)
import { readBrandPage, PageReadError } from '../utils/brand-page-reader';
import { tryAcquireInflight, releaseInflight, takeDailyQuota } from '../utils/inflight-lock';

import { publicErrorText, respondUserError, uploadErrorText } from '../utils/http-error';
export const eventCampaignRouter = Router();

/** ★ 2026-11-29 라우트 처리 함수에 이름을 붙여 내보낸다(몸은 라우트 자리 그대로) — Team 다리 만들기(utils/team-produce.ts)가 같은 함수를 부른다(utils/reply-capture.ts) */
export const eventCampaignHandlers = {} as Record<'materialsQuote', (req: any, res: any) => Promise<unknown>>;
eventCampaignRouter.use(authenticate);

const CHANNEL_KEYS = new Set(['dm', 'email', 'inapp']);
const DRAFT_STATUS = new Set(['active', 'archived']);
const SOURCE_KINDS = new Set(['text', 'image']);

// 이미지 업로드 — dm.ts dmImageUpload 미러(메모리 저장, 5MB×5장, jpg/png/webp)
const EXTRACT_UPLOAD_LIMITS = { fileSize: 5 * 1024 * 1024, files: MAX_EVENT_IMAGES };
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: EXTRACT_UPLOAD_LIMITS,
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || '').toLowerCase();
    if (['image/jpeg', 'image/png', 'image/webp'].includes(mime)) cb(null, true);
    else cb(new Error('JPG, PNG, WebP 이미지만 업로드 가능합니다.'));
  },
});

// ─────────────────────────────────────────────────────────────────────
// 1. POST /extract-image — 이미지 → 행사 내용 텍스트
// ─────────────────────────────────────────────────────────────────────
eventCampaignRouter.post('/extract-image', (req: any, res: Response) => {
  imageUpload.array('images', MAX_EVENT_IMAGES)(req, res, async (uploadErr: any) => {
    if (uploadErr) {
      return res.status(400).json({ success: false, error: uploadErrorText(uploadErr, EXTRACT_UPLOAD_LIMITS) });   // ★ 2026-10-25 원장 #106
    }
    try {
      const companyId = req.user?.companyId;
      if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
      const files = (req.files as Express.Multer.File[]) || [];
      if (!files.length) return res.status(400).json({ success: false, error: '이미지를 1장 이상 올려주세요.' });
      const images = files.map((f) => ({ media_type: f.mimetype, data: f.buffer.toString('base64') }));
      // ★ 2026-07-19 구조화 판독 — event_text(산문·기존 소비처 호환) + events(구조 — DM 디터미니스틱 조립용)
      const { events, eventText } = await extractEventsFromImages({ images, companyId, userId: req.user?.userId });
      return res.json({ success: true, event_text: eventText, events });
    } catch (err: any) {
      if (err instanceof InsufficientCreditError) {
        return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
      }
      if (respondUserError(res, err)) return;   // ★ 2026-10-25 이미지 없음 400 · 읽지 못함 422 · 원장 쓰기 실패 503
      console.error('[event-campaigns extract-image] 오류:', err?.message);
      return res.status(500).json({ success: false, error: publicErrorText(err, '이미지 판독 실패') });
    }
  });
});

// ─────────────────────────────────────────────────────────────────────
// ★ 2026-09-06 S5 재료 입구 — GET /materials/quote(노출 스위치) · POST /materials(사본 저장 + 텍스트 비었을 때만 판독)
//   ★ 2026-10-25 원장 #104 — GET 은 스위치만 답한다(옛 v0 견적 · 요금제 잠금 · 상한은 읽는 화면이 지워져 뺐다 · 견적은 POST v1 한 곳)
// ─────────────────────────────────────────────────────────────────────
eventCampaignRouter.get('/materials/quote', async (req: any, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    // ★ 2026-09-14 T6 auto_build_enabled = 신규 ENV(AI_AUTO_BUILD_COMPANY_IDS) 노출 스위치 — 화면(카드띠·패널 링크·페이지 분기)이 묻는 값
    return res.json({ success: true, auto_build_enabled: aiAutoBuildEnabled(companyId) });
  } catch (err: any) {
    console.error('[event-campaigns materials/quote] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '견적을 계산하지 못했습니다.' });
  }
});

// ★ 2026-09-27 만들기 개편 S12 — POST /materials/read-url { url } → 재료 프리필(행사 카드 ≤3 · 사진 사본 ≤6 · 로고·색 · 홈페이지 상품 ≤4)
//   차감 0 · AI 0 · 면허는 여기서 주지 않는다(생성 요청의 readId+readHash 를 서버가 대조) · 회사당 동시 1건(크롤은 무겁다).
/** 회사당 하루 주소 읽기 상한(한 줄 창 · 만들기 화면 합계 · 사진 사본 ≤ 6장씩 영구 저장) */
const READ_URL_DAILY_MAX = 40;
eventCampaignRouter.post('/materials/read-url', async (req: any, res: Response) => {
  const companyId = req.user?.companyId;
  if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
  // ★ 2026-10-17 템플릿 캠페인 이벤트 페이지 단계도 같은 읽기를 쓴다(AI 0 · 0원) · ★1021 전 회사 개방 = 하루 상한(사진 사본 누적 차단)
  const lockKey = `make-read-url:${companyId}`;
  if (!tryAcquireInflight(lockKey)) return res.status(409).json({ success: false, error: '지금 다른 주소를 읽는 중이에요. 잠시 뒤 다시 눌러 주세요.', code: 'IN_FLIGHT' });
  if (!takeDailyQuota(`read-url:${companyId}`, READ_URL_DAILY_MAX)) { releaseInflight(lockKey); return res.status(429).json({ success: false, error: '오늘 읽을 수 있는 주소 수를 다 썼어요. 사진 · 글을 직접 넣거나 내일 다시 읽어 주세요.', code: 'READ_URL_DAILY_LIMIT' }); }
  try {
    const r = await readBrandPage(companyId, req.body?.url);
    // ★ 2026-10-17 템플릿 캠페인 — 표지로 쓸 사진(생성과 같은 고르기 함수 · 화면은 이 값만 본다 · 칸 추가만)
    return res.json({ success: true, ...r, line_banner: lineBannerOf(r) });
  } catch (err: any) {
    if (err instanceof PageReadError) return res.status(err.status).json({ success: false, error: err.message, code: err.code });
    console.error('[event-campaigns materials/read-url] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '페이지를 읽지 못했어요. 사진·글을 직접 넣어 주세요.' });
  } finally {
    releaseInflight(lockKey);
  }
});

// ★ 2026-09-14 T4 AI 자동제작 v1 견적 — POST(재료 본문 그대로 · attemptToken 은 화면이 이미 가진 값 · expectedTotal 0) · 정규화·이미지 실물·역할·최소 재료 게이트·견적을
//   생성 경로와 같은 함수로(단일 출처) · 차감·AI·초안 0 · 게이트 미달은 결과(gate.missing = 버튼 잠금 사유) · 이메일이면 SMTP 상태(세그먼트 비활성 사유) · 요금제 잠금은 채널별.
eventCampaignRouter.post('/materials/quote', eventCampaignHandlers.materialsQuote = async (req: any, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (!aiAutoBuildEnabled(companyId)) return res.status(403).json({ success: false, error: '이 기능은 아직 열리지 않았습니다.', code: 'FEATURE_DISABLED' });
    if (!req.body?.materials || !isBuildMaterialsV1(req.body.materials)) return res.status(400).json({ success: false, error: '요청 형식이 맞지 않아요. 화면을 새로고침한 뒤 다시 시도해 주세요.', code: 'MATERIALS_INVALID' });
    const q = await quoteFromBuildMaterials({ companyId, materials: req.body.materials });
    // 카탈로그 DM 은 DM 가족(mobile_dm 요금제) — 이메일만 CDP 축
    const planLocked = q.channel === 'email' ? !(await isCdpEnabledForPlan(companyId)) : await quickPlanLocked(companyId);
    return res.json({
      success: true, enabled: true, version: 1, channel: q.channel,
      total: q.quote.total, parts: q.quote.parts, credit_enabled: q.creditEnabled,
      gate: q.gate, image_roles: q.imageRoles, text_chars: q.textChars, images: q.images, images_dropped: q.imagesDropped, materials_hash: q.materialsHash,
      plan_locked: planLocked, smtp_configured: q.smtpConfigured,
      max_cards: AI_AUTO_BUILD_CARDS_MAX, max_card_images: AI_AUTO_BUILD_CARD_IMAGES, max_products: AI_AUTO_BUILD_PRODUCTS_MAX, min_text_chars: AI_AUTO_BUILD_MIN_TEXT_CHARS,
    });
  } catch (err: any) {
    const mapped = aiAutoBuildErrorResponse(err);
    if (mapped) return res.status(mapped.status).json(mapped.body);
    console.error('[event-campaigns materials/quote v1] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '견적을 계산하지 못했습니다.' });
  }
});

// ★ v3 행사 카드 업로드(카드당 3장 × 3카드 = 9) — 같은 저장 경로 · 판독은 read 파라미터로만(read=0 = 업로드 전용 · 기본 1 = 현행)
const CARD_UPLOAD_LIMITS = { fileSize: 5 * 1024 * 1024, files: QUICK_CARD_UPLOAD_MAX };
const cardImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: CARD_UPLOAD_LIMITS,
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || '').toLowerCase();
    if (['image/jpeg', 'image/png', 'image/webp'].includes(mime)) cb(null, true);
    else cb(new Error('JPG, PNG, WebP 이미지만 업로드 가능합니다.'));
  },
});

eventCampaignRouter.post('/materials', requirePlanFeature('mobile_dm'), (req: any, res: Response) => {
  cardImageUpload.array('images', QUICK_CARD_UPLOAD_MAX)(req, res, async (uploadErr: any) => {
    if (uploadErr) return res.status(400).json({ success: false, error: uploadErrorText(uploadErr, CARD_UPLOAD_LIMITS) });   // ★ 2026-10-25 원장 #106
    try {
      const companyId = req.user?.companyId;
      if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
      if (!quickMaterialsEnabled(companyId)) return res.status(403).json({ success: false, error: '이 기능은 아직 열리지 않았습니다.' });
      const files = (req.files as Express.Multer.File[]) || [];
      const eventText = normalizeEventText(req.body?.event_text);
      // ★ v3 read=0 이면 판독하지 않는다(카드 이미지 즉시 저장 · 판독은 [제작] 때 대표 이미지 묶음 1회) · 기본 1 = 현행 무변경
      const wantRead = String(req.body?.read ?? '1') !== '0';
      if (!files.length && !eventText) return res.status(400).json({ success: false, error: '이미지 1장 이상 또는 행사 내용을 입력해주세요.' });
      const images = saveMaterialImages(companyId, files, QUICK_CARD_UPLOAD_MAX);
      let text = eventText;
      let events: unknown[] | null = null;
      let extracted = false;
      if (wantRead && !eventText && files.length) {
        // 텍스트가 비었을 때만 판독(3크레딧 · 성공 시만 · 판독 함수가 차감) — 판독본은 origin 'vision'(면허 아님)
        const r = await extractMaterialsText({ companyId, userId: req.user?.userId, files });
        text = r.eventText; events = r.events; extracted = true;
      }
      return res.json({ success: true, images, event_text: text, events, extracted });
    } catch (err: any) {
      if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
      if (respondUserError(res, err)) return;   // ★ 2026-10-25 이미지 없음 400 · 읽지 못함 422 · 원장 쓰기 실패 503
      console.error('[event-campaigns materials] 오류:', err?.message);
      return res.status(500).json({ success: false, error: '재료를 저장하지 못했습니다. 잠시 후 다시 시도해주세요.' });
    }
  });
});

// ─────────────────────────────────────────────────────────────────────
// 2. 생성 초안 DB 임시 보관
// ─────────────────────────────────────────────────────────────────────

/** 행사 원문 첫 줄에서 제목 파생 (최대 60자) */
function deriveTitle(eventText: string): string {
  const first = String(eventText || '').split('\n').map((l) => l.trim()).find((l) => l.length > 0) || '행사 캠페인';
  return first.slice(0, 60);
}

// POST /drafts — 세트 생성
eventCampaignRouter.post('/drafts', async (req: any, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const eventText = normalizeEventText(req.body?.event_text);
    const sourceKind = SOURCE_KINDS.has(req.body?.source_kind) ? req.body.source_kind : 'text';
    const channels = req.body?.channels && typeof req.body.channels === 'object' ? req.body.channels : {};
    const title = (typeof req.body?.title === 'string' && req.body.title.trim()) ? req.body.title.trim().slice(0, 120) : deriveTitle(eventText);

    const r = await query(
      `INSERT INTO event_campaign_drafts (company_id, created_by, title, event_text, source_kind, channels)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::jsonb)
       RETURNING id`,
      [companyId, req.user?.userId || null, title, eventText, sourceKind, JSON.stringify(channels)],
    );
    return res.json({ success: true, id: r.rows[0].id });
  } catch (err: any) {
    if (handleDbMigrationError(err, res, 'event_campaign_drafts')) return;
    console.error('[event-campaigns POST /drafts] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '초안 보관 실패') });
  }
});

// PATCH /drafts/:id — 채널 payload/상태/제목 갱신
eventCampaignRouter.patch('/drafts/:id', async (req: any, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const id = String(req.params.id || '');

    const sets: string[] = ['updated_at = NOW()'];
    const vals: any[] = [];
    let n = 1;

    const channel = req.body?.channel;
    if (channel !== undefined) {
      if (!CHANNEL_KEYS.has(channel)) return res.status(400).json({ success: false, error: '알 수 없는 채널입니다.' });
      const channelData = req.body?.channel_data ?? {};
      // 한 채널만 병합 — 나머지 채널 payload 보존 (jsonb ||)
      sets.push(`channels = channels || jsonb_build_object($${n}::text, $${n + 1}::jsonb)`);
      vals.push(channel, JSON.stringify(channelData));
      n += 2;
    }
    if (typeof req.body?.title === 'string') { sets.push(`title = $${n}`); vals.push(req.body.title.slice(0, 120)); n += 1; }
    if (typeof req.body?.event_text === 'string') { sets.push(`event_text = $${n}`); vals.push(normalizeEventText(req.body.event_text)); n += 1; }
    if (DRAFT_STATUS.has(req.body?.status)) { sets.push(`status = $${n}`); vals.push(req.body.status); n += 1; }

    const ownerId = resolveOwnerScope(req);
    const idParam = n; const compParam = n + 1;
    vals.push(id, companyId);
    const ownerClause = ownerId ? ` AND created_by = $${n + 2}::uuid` : '';
    if (ownerId) vals.push(ownerId);
    const r = await query(
      `UPDATE event_campaign_drafts SET ${sets.join(', ')}
       WHERE id = $${idParam}::uuid AND company_id = $${compParam}::uuid${ownerClause}
       RETURNING id`,
      vals,
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: '초안을 찾을 수 없습니다.' });
    return res.json({ success: true, id: r.rows[0].id });
  } catch (err: any) {
    if (handleDbMigrationError(err, res, 'event_campaign_drafts')) return;
    console.error('[event-campaigns PATCH /drafts] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '초안 갱신 실패') });
  }
});

// GET /drafts — 활성 세트 목록 (최근 30일, 재개용)
eventCampaignRouter.get('/drafts', async (req: any, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    // ★ 생성물 격리 — 담당자=본인 초안만, 관리자=회사 전체.
    const ownerId = resolveOwnerScope(req);
    const ownerClause = ownerId ? ' AND created_by = $2::uuid' : '';
    const params: any[] = [companyId];
    if (ownerId) params.push(ownerId);
    const r = await query(
      `SELECT id, title, event_text, source_kind, channels, status, created_at, updated_at
       FROM event_campaign_drafts
       WHERE company_id = $1::uuid AND status = 'active' AND updated_at > NOW() - INTERVAL '30 days'${ownerClause}
       ORDER BY updated_at DESC
       LIMIT 51`,
      params,
    );
    // ★ 2026-10-25 원장 #100 — 상한(50)에 걸렸으면 잘림을 싣는다(옛: 51번째부터 말없이 잘렸다)
    return res.json({ success: true, drafts: r.rows.slice(0, 50), truncated: r.rows.length > 50 });
  } catch (err: any) {
    if (handleDbMigrationError(err, res, 'event_campaign_drafts')) return;
    console.error('[event-campaigns GET /drafts] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '초안 목록 조회 실패') });
  }
});

// GET /drafts/:id — 세트 1건
eventCampaignRouter.get('/drafts/:id', async (req: any, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const ownerId = resolveOwnerScope(req);
    const ownerClause = ownerId ? ' AND created_by = $3::uuid' : '';
    const params: any[] = [String(req.params.id || ''), companyId];
    if (ownerId) params.push(ownerId);
    const r = await query(
      `SELECT id, title, event_text, source_kind, channels, status, created_at, updated_at
       FROM event_campaign_drafts
       WHERE id = $1::uuid AND company_id = $2::uuid${ownerClause}`,
      params,
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: '초안을 찾을 수 없습니다.' });
    return res.json({ success: true, draft: r.rows[0] });
  } catch (err: any) {
    if (handleDbMigrationError(err, res, 'event_campaign_drafts')) return;
    console.error('[event-campaigns GET /drafts/:id] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '초안 조회 실패') });
  }
});

// POST /drafts/:id/archive — 보관 종료
eventCampaignRouter.post('/drafts/:id/archive', async (req: any, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const ownerId = resolveOwnerScope(req);
    const ownerClause = ownerId ? ' AND created_by = $3::uuid' : '';
    const params: any[] = [String(req.params.id || ''), companyId];
    if (ownerId) params.push(ownerId);
    const r = await query(
      `UPDATE event_campaign_drafts SET status = 'archived', updated_at = NOW()
       WHERE id = $1::uuid AND company_id = $2::uuid${ownerClause}
       RETURNING id`,
      params,
    );
    if (!r.rows.length) return res.status(404).json({ success: false, error: '초안을 찾을 수 없습니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    if (handleDbMigrationError(err, res, 'event_campaign_drafts')) return;
    console.error('[event-campaigns POST /drafts/:id/archive] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '보관 종료 실패') });
  }
});
