/**
 * ★ 2026-12-07 §26-9 바이럴 작업지시서(설계서 team-hanjullo docs/design.md §26-9 F)
 *   고객 화면 = 의뢰 꼴 → 지시서 짜기 → 다시 판정 → PDF 내려받기(고객이 자기 업체에 보냄 · 업체 발송 · 회신 0)
 *   슈퍼관리자 = 바이럴 업체 원장(이름 · 받는 주소 · 켜기 · 끄기 · 지움 0) · 누리 메일 준비 상태
 *   처리 = CT utils/viral-order.ts(viralPlanFor · viralCheckFor · viralPdfFor = Team 다리와 같은 함수) · utils/viral-mail.ts(원장)
 */
import crypto from 'crypto';
import { Router, Response } from 'express';
import { authenticate, requireSuperAdmin, requireUuidId } from '../middlewares/auth';
import { handleDbMigrationError } from '../utils/db-migration-error';
import { respondUserError } from '../utils/http-error';
import { viralFormOf, viralPlanFor, viralCheckFor, viralPdfFor } from '../utils/viral-order';
import { isNuriMailReady, isNuriInboxEnabled, listViralPartners, createViralPartner, updateViralPartner } from '../utils/viral-mail';

const bad = (res: Response, code: string, error: string, status = 400) => res.status(status).json({ success: false, error, code });

/** table = 새 표를 쓰는 문만(짜기 · PDF 는 새 표 0) */
function sendError(res: Response, err: any, table?: string): void {
  if (respondUserError(res, err)) return;
  if (table && handleDbMigrationError(err, res, table)) return;
  console.error('[viral] 처리 오류:', err?.message || err);
  res.status(500).json({ success: false, error: '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.', code: 'VIRAL_FAILED' });
}

// ── 고객 화면 ─────────────────────────────────────────────────────────

export const viralRouter = Router();
viralRouter.use(authenticate);
viralRouter.use((req: any, res: Response, next) => {
  if (!req.user?.companyId) return bad(res, 'NO_COMPANY', '회사 권한이 필요합니다.', 403);
  next();
});

viralRouter.get('/form', (_req: any, res: Response) => {
  res.json({ success: true, form: viralFormOf() });
});

viralRouter.post('/plan', async (req: any, res: Response) => {
  try {
    const r = await viralPlanFor(req.user, req.body);
    if (!r.ok) return bad(res, r.code, r.message, r.status);
    res.json({ success: true, order: r.order, why: r.why, flags: r.flags });
  } catch (err) {
    sendError(res, err);
  }
});

viralRouter.post('/check', (req: any, res: Response) => {
  const { order, flags } = viralCheckFor(req.body);
  res.json({ success: true, order, flags });
});

/** PDF 내려받기 — 번호 = 서버가 새로(NURI- + 8자) · 회신 주소 0(고객이 자기 업체와 주고받음) */
viralRouter.post('/pdf', async (req: any, res: Response) => {
  try {
    const orderNo = `NURI-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const r = await viralPdfFor(req.user, req.body, { orderNo, marketerName: String(req.body?.marketerName ?? ''), replyToNuri: false });
    if (!r.ok) return res.status(r.status).json({ success: false, error: r.message, code: r.code, ...(r.flags ? { flags: r.flags } : {}) });
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(`작업지시서_${r.orderNo}.pdf`)}`);
    res.type('application/pdf').send(r.pdf);
  } catch (err) {
    sendError(res, err);
  }
});

// ── 슈퍼관리자 업체 원장 ───────────────────────────────────────────────

export const viralAdminRouter = Router();
viralAdminRouter.use(authenticate, requireSuperAdmin);

viralAdminRouter.get('/partners', async (_req: any, res: Response) => {
  try {
    res.json({ success: true, mailReady: isNuriMailReady(), inboxOn: isNuriInboxEnabled(), partners: await listViralPartners(false) });
  } catch (err) {
    sendError(res, err, 'viral_partners');
  }
});

viralAdminRouter.post('/partners', async (req: any, res: Response) => {
  try {
    res.json({ success: true, partner: await createViralPartner(req.body) });
  } catch (err) {
    sendError(res, err, 'viral_partners');
  }
});

viralAdminRouter.put('/partners/:id', requireUuidId, async (req: any, res: Response) => {
  try {
    res.json({ success: true, partner: await updateViralPartner(String(req.params.id).toLowerCase(), req.body) });
  } catch (err) {
    sendError(res, err, 'viral_partners');
  }
});
