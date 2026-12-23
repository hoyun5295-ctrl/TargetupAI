/**
 * ★ 2026-12-03 슈퍼관리자 「맞춤 제안 주소」(설계서 docs/2026-12-03-pitch-template-design.md §3-4) — 배선만
 *   초안 · 스샷 · 판독 · 자르기 · 칸 이미지 · 미리보기 · 발급 = utils/pitch-images.ts · 공개 파일 · 닫기 · 다시 열기 · 목록 = utils/watch-alert.ts 피치 절.
 *   문 = 슈퍼관리자 + AI 영업 허용 계정(SALES_OUTREACH_ALLOWED_USERS · 등급표 salesOutreach) · router.use 한 곳이 모든 주소를 덮는다.
 *   주소 32자는 발급 응답에서 한 번만 내준다(목록 · 기록 = 앞 8자).
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, requireSuperAdmin } from '../middlewares/auth';
import { isSalesOutreachOperator, isWatchLogViewer, recordAuditLog } from '../utils/audit-log';
import { loadPublicVisits, parseVisitDays, pitchVisitPage } from '../utils/public-visits';
import { handleDbMigrationError } from '../utils/db-migration-error';
import { UserFacingError } from '../utils/http-error';
import { StudioError, STUDIO_PRODUCT_MAX_BYTES } from '../utils/image-studio';
import { PITCH_PAGE_KINDS, PITCH_TEMPLATE_KEYS, pitchTemplateOf, pitchSlideCountOf } from '../utils/pitch-template';
import {
  createPitchDraft, readPitchDraft, addPitchShot, recropPitchProduct, renamePitchProduct, orderPitchProducts, removePitchProduct,
  makePitchSlot, currentSlotFiles, previewPitchDraft, publishPitchDraft, pitchDraftFile, choosePitchCf, type PitchDraft,
} from '../utils/pitch-images';
import { pitchCfChoices, pitchCfOf, pitchCfBytes } from '../utils/pitch-cf';
import { listPitchPages, setPitchPageOpen, pitchTokenOf, countPitchOpens, pitchIpOwners, normalizeIp, PITCH_TTL_MS } from '../utils/watch-alert';
import { getOutreachContext, PUBLIC_BASE } from '../utils/sales-outreach-produce';

const router = Router();
router.use(authenticate, requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  let ok = false;
  try { ok = await isSalesOutreachOperator(req.user?.userId); } catch { ok = false; }
  if (ok) return next();
  res.status(403).json({ error: '이 기능을 사용할 권한이 없습니다.', code: 'FORBIDDEN' });
});

/** 오류 → 안전 응답(원문 미노출 · 안내 문장이 있는 오류만 그 문장) */
function fail(res: Response, err: any, context: string): void {
  if (err instanceof UserFacingError) { res.status(err.status).json({ error: err.message, code: err.code }); return; }
  if (err instanceof StudioError) { res.status(err.httpStatus).json({ error: err.userMessage, code: err.code }); return; }
  console.error(`[admin-pitch] ${context} 실패:`, err?.message);
  res.status(500).json({ error: '처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' });
}
const wrap = (context: string, fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try { await fn(req, res); } catch (err) { fail(res, err, context); }
};
/** 감사 기록(성공 분기만) — 화면 라벨 = frontend/src/constants/audit-action-labels.ts · 주소 앞 8자 = details.page(target_id 는 uuid 칸이라 비움 · 열람 기록 pitch_open 과 같은 꼴) */
const audit = (req: Request, action: 'pitch_issue' | 'pitch_close' | 'pitch_reopen', details: { page: string } & Record<string, unknown>) => {
  recordAuditLog({ actorUserId: req.user?.userId, action, targetType: 'pitch_page', details, req }).catch(() => {});
};
/** 초안 응답 = 초안 + 칸마다 지금 파일(없음 = 「다시 만들기 필요」) */
const draftView = (d: PitchDraft) => ({ draft: d, slots: currentSlotFiles(d) });
const mustDraft = (id: unknown): PitchDraft => {
  const d = readPitchDraft(id);
  if (!d) throw new UserFacingError(404, 'PITCH_DRAFT_NOT_FOUND', '초안을 찾지 못했습니다. 처음부터 다시 만들어 주세요.');
  return d;
};

router.get('/templates', wrap('틀 목록', async (_req, res) => {
  res.json({
    ready: !!getOutreachContext(),
    templates: PITCH_TEMPLATE_KEYS.map((k) => {
      const t = pitchTemplateOf(k)!;
      return {
        key: t.key, label: t.label, productCount: t.productCount, slots: t.slots.map((s) => ({ id: s.id, role: s.role, kind: s.kind, product: s.product, w: s.w, h: s.h, title: s.texts?.title ?? null })),
        cfChoices: pitchCfChoices(t.key).map((c) => ({ id: c.id, label: c.label })),   // ★ C196 영상 쪽 예시 후보(첫 줄 = 기본)
      };
    }),
  });
}));

/** ★ C196 후보 영상 바이트(발급 화면에서 보고 고르기 · 틀의 후보 id 만 · 해시 맞을 때만) */
router.get('/templates/:key/cf/:cf', wrap('예시 영상', async (req, res) => {
  const t = pitchTemplateOf(req.params.key);
  const c = t && req.params.cf ? pitchCfOf(t.key, req.params.cf) : null;
  const buf = c ? pitchCfBytes(c) : null;
  if (!buf) return res.status(404).json({ error: '영상을 찾지 못했습니다.' });
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.type('video/mp4').send(buf);
}));

router.post('/drafts', wrap('초안 만들기', async (req, res) => {
  res.json(draftView(await createPitchDraft({ template: req.body?.template, company: req.body?.company })));
}));

router.get('/drafts/:id', wrap('초안 읽기', async (req, res) => { res.json(draftView(mustDraft(req.params.id))); }));

const shotUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: STUDIO_PRODUCT_MAX_BYTES, files: 1 } });
router.post('/drafts/:id/shots', (req: Request, res: Response) => {
  shotUpload.single('file')(req as any, res as any, async (err: any) => {
    if (err) {
      const mb = STUDIO_PRODUCT_MAX_BYTES / 1024 / 1024;
      return res.status(400).json({ error: err?.code === 'LIMIT_FILE_SIZE' ? `스샷 한 장은 ${mb}MB 까지 올릴 수 있어요.` : '스샷 올리기에 실패했습니다.', code: 'PITCH_SHOT_INVALID' });
    }
    try {
      const file = (req as any).file as { buffer: Buffer; mimetype: string } | undefined;
      if (!file?.buffer) return res.status(400).json({ error: '스샷을 골라 주세요.', code: 'PITCH_SHOT_INVALID' });
      const product = await addPitchShot(req.params.id, file);
      res.json({ product, ...draftView(mustDraft(req.params.id)) });
    } catch (e) {
      fail(res, e, '스샷 올리기');
    }
  });
});

router.post('/drafts/:id/products/:pid/crop', wrap('다시 자르기', async (req, res) => {
  await recropPitchProduct(req.params.id, req.params.pid, req.body?.box);
  res.json(draftView(mustDraft(req.params.id)));
}));
router.post('/drafts/:id/products/:pid/name', wrap('제품명 고치기', async (req, res) => {
  await renamePitchProduct(req.params.id, req.params.pid, req.body?.name);
  res.json(draftView(mustDraft(req.params.id)));
}));
router.post('/drafts/:id/order', wrap('순서 바꾸기', async (req, res) => {
  res.json(draftView(await orderPitchProducts(req.params.id, req.body?.ids)));
}));
router.post('/drafts/:id/cf', wrap('예시 영상 고르기', async (req, res) => {
  res.json(draftView(await choosePitchCf(req.params.id, req.body?.cf)));
}));
router.delete('/drafts/:id/products/:pid', wrap('제품 지우기', async (req, res) => {
  res.json(draftView(await removePitchProduct(req.params.id, req.params.pid)));
}));
router.post('/drafts/:id/slots/:slot', wrap('칸 이미지 만들기', async (req, res) => {
  const { file } = await makePitchSlot(req.params.id, req.params.slot);
  res.json({ file, ...draftView(mustDraft(req.params.id)) });
}));

/** 초안 폴더 그림(스샷 · 자른 사진 · 칸 이미지) — 화면 확인용 · 저장 0 */
router.get('/drafts/:id/files/:name', wrap('초안 그림', async (req, res) => {
  const abs = pitchDraftFile(req.params.id, req.params.name);
  if (!abs || !/\.(png|jpg)$/.test(abs)) return res.status(404).json({ error: '그림을 찾지 못했습니다.' });
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.type(abs.endsWith('.png') ? 'image/png' : 'image/jpeg').sendFile(abs);
}));

router.get('/drafts/:id/preview', wrap('미리보기', async (req, res) => { res.json(await previewPitchDraft(req.params.id)); }));

router.post('/drafts/:id/publish', wrap('주소 만들기', async (req, res) => {
  const { token, draft } = await publishPitchDraft(req.params.id, req.body?.version, req.user?.loginId || null);
  const page = token.slice(0, 8);
  console.log('[admin-pitch] 주소 만들기:', page, draft.template, req.user?.userId);
  audit(req, 'pitch_issue', { page, template: draft.template, company: draft.company, draftId: draft.id });
  res.json({ url: `${PUBLIC_BASE}/api/pitch/${token}`, page });
}));

router.get('/pages', wrap('발급 목록', async (req, res) => {
  const now = Date.now();
  const pages = await listPitchPages(now);
  const opens = await countPitchOpens(pages.map((p) => p.token.slice(0, 8)));
  res.json({
    // ★1203 열람 상세이력 = 감시 기록 권한(기본 ceo · Harold 「그 페이지 자체는 나만」) · 화면은 이 값으로 버튼을 그린다 · 서버 문은 아래 /visits 가 다시 막는다
    visitsAllowed: await isWatchLogViewer(req.user?.userId).catch(() => false),
    pages: pages.map((p) => {
      const page = p.token.slice(0, 8);
      return {
        page,
        template: p.meta.template,
        templateLabel: pitchTemplateOf(p.meta.template)?.label ?? p.meta.template,
        company: p.meta.company,
        issuedBy: p.meta.issuedBy,
        issuedAt: p.meta.issuedAt,
        state: p.state,
        expiresAt: p.state === 'open' ? new Date(p.mtimeMs + PITCH_TTL_MS).toISOString() : null,
        opens: opens.get(page) || 0,
      };
    }),
  });
}));

/** 닫기 · 다시 열기 — 성공 = 호출이 끝난 뒤 실제 상태가 요청한 상태일 때만(시각 바꾸기 실패면 옛 상태가 돌아온다 · 그때 409 · 감사 0) */
async function togglePitchPage(req: Request, res: Response, open: boolean): Promise<void> {
  const token = await pitchTokenOf(req.params.page);
  if (!token) { res.status(404).json({ error: '주소를 찾지 못했습니다.' }); return; }
  const state = await setPitchPageOpen(token, open);
  const page = token.slice(0, 8);
  console.log(`[admin-pitch] ${open ? '다시 열기' : '닫기'}:`, page, state, req.user?.userId);
  if (state !== (open ? 'open' : 'closed')) {
    res.status(409).json({ error: `${open ? '다시 열지' : '닫지'} 못했습니다. 목록을 새로 고쳐 지금 상태를 확인해 주세요.`, code: 'PITCH_STATE_UNCHANGED', page, state });
    return;
  }
  audit(req, open ? 'pitch_reopen' : 'pitch_close', { page, state });
  res.json({ page, state });
}
router.post('/pages/:page/close', wrap('닫기', (req, res) => togglePitchPage(req, res, false)));
router.post('/pages/:page/reopen', wrap('다시 열기', (req, res) => togglePitchPage(req, res, true)));

/**
 * ★1203 열람 상세이력(누가 · 어떤 IP · 얼마나 · 몇 쪽까지) — JBN 방문 기록과 같은 CT(utils/public-visits.ts loadPublicVisits) · 페이지 = `pitch-<앞 8자>`.
 * 문 = 위 router.use(AI 영업 허용 계정) + 감시 기록 권한(isWatchLogViewer · 기본 ceo) · 신청 이름은 없다(제안 페이지는 신청을 받지 않는다).
 */
router.get('/pages/:page/visits', async (req: Request, res: Response) => {
  let allowed = false;
  try { allowed = await isWatchLogViewer(req.user?.userId); } catch { allowed = false; }
  if (!allowed) return res.status(403).json({ error: '이 기록을 볼 권한이 없습니다.', code: 'FORBIDDEN' });
  if (!/^[a-f0-9]{8}$/.test(String(req.params.page))) return res.status(404).json({ error: '주소를 찾지 못했습니다.' });
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const data = await loadPublicVisits(pitchVisitPage(req.params.page), parseVisitDays(req.query?.days), async () => new Map());
    // 「본 쪽 n/쪽 수」의 분모 = 그 주소를 발급한 판의 쪽 수(★1209 곁 파일 slideCount · 옛 발급 = 14) · 곁 파일을 못 찾으면 지금 판
    const hits = (await listPitchPages()).filter((p) => p.token.startsWith(req.params.page));
    // ★1223 C205 회선 주인 — 조회가 실패해도 기록은 그대로 보인다(주인 칸만 빔)
    const owners = await pitchIpOwners(req.params.page, data.rows.map((r) => r.ip ?? '')).catch((err) => {
      console.error('[admin-pitch] 회선 주인 불러오기 실패:', err?.message);
      return new Map<string, string>();
    });
    const rows = data.rows.map((r) => ({ ...r, owner: owners.get(normalizeIp(r.ip)) ?? null }));
    return res.json({ success: true, ...data, rows, slideCount: hits.length === 1 ? pitchSlideCountOf(hits[0].meta) : PITCH_PAGE_KINDS.length });
  } catch (err: any) {
    if (handleDbMigrationError(err, res, 'public_page_visits')) return;
    console.error('[admin-pitch] 열람 상세이력 불러오기 실패:', err?.message);
    return res.status(500).json({ success: false, error: '열람 기록을 불러오지 못했습니다.' });
  }
});

export default router;
