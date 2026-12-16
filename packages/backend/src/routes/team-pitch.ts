/**
 * ★ 2026-12-16 Team 한줄로 제안 페이지 — 배선만. 판정 · 주소 · 기록 · 설정 = utils/team-pitch.ts
 *   teamPitchViewRoutes  = GET /api/team-pitch/view/:token  (무인증 · 1분짜리 한 번 쓰는 주소 · app.ts 에서 helmet 앞 · 본문 없는 GET 뿐이라 본문 파서 불필요)
 *   teamPitchUserRoutes  = GET /api/team-pitch/menu · POST /api/team-pitch/open  (로그인한 고객사 사용자 · 헤더 메뉴)
 *   teamPitchAdminRoutes = /api/admin/team-pitch/*  (슈퍼관리자 + 감시 기록 권한 isWatchLogViewer · 기본 ceo)
 */
import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, requireSuperAdmin } from '../middlewares/auth';
import { isWatchLogViewer } from '../utils/audit-log';
import { PITCH_RATE, PITCH_RESPONSE_HEADERS } from '../utils/watch-alert';
import { loadPublicVisits, parseVisitDays, TEAM_PITCH_VISIT_PAGE } from '../utils/public-visits';
import { handleDbMigrationError } from '../utils/db-migration-error';
import { respondUserError } from '../utils/http-error';
import {
  teamPitchAccess, issueTeamPitchTicket, takeTeamPitchTicket, teamPitchPageUpdatedAt,
  openTeamPitchView, readTeamPitchSettings, setTeamPitchCompany, setTeamPitchExternal, teamPitchCompanyNames, loadTeamPitchOpens,
  teamPitchRestrictedIds, TEAM_PITCH_RATE, TEAM_PITCH_SECTION_COUNT,
} from '../utils/team-pitch';

const CLOSED_PAGE = '<meta charset="utf-8"/>열 수 없는 주소입니다. 한줄로 화면에서 메뉴를 다시 눌러 주세요.';
const BUSY_PAGE = '<meta charset="utf-8"/>지금은 페이지를 열 수 없습니다. 잠시 뒤 한줄로 화면에서 메뉴를 다시 눌러 주세요.';

// ── 페이지 내주기(무인증 · 주소가 곧 열쇠) ──
export const teamPitchViewRoutes = Router();
teamPitchViewRoutes.get('/:token', rateLimit({ ...PITCH_RATE, standardHeaders: true, legacyHeaders: false }), async (req: Request, res: Response) => {
  res.set(PITCH_RESPONSE_HEADERS);
  // HEAD 는 열람이 아니다 — 주소를 쓰지 않는다(본문을 내주는 GET 만 한 번 쓴다)
  if (req.method !== 'GET') return res.status(404).type('html').send(CLOSED_PAGE);
  const ip = req.ip || '';
  const ticket = takeTeamPitchTicket(req.params.token, ip);
  if (!ticket) return res.status(404).type('html').send(CLOSED_PAGE);
  // 판정 · 기록 · 순서 = openTeamPitchView 한 곳(주소를 받은 뒤 설정이 바뀌었을 수 있어 내주는 순간 다시 판정)
  try {
    const html = await openTeamPitchView({ ticket, ip, userAgent: String(req.headers['user-agent'] || ''), req });
    if (!html) return res.status(404).type('html').send(CLOSED_PAGE);
    return res.status(200).type('html').end(html);
  } catch (err: any) {
    // 열람 기록을 못 남겼다 — 페이지를 내주지 않는다(메뉴를 다시 누르면 새 주소)
    console.error('[team-pitch] 열람 기록 실패 — 페이지를 내주지 않음:', err?.message);
    return res.status(503).type('html').send(BUSY_PAGE);
  }
});

// ── 헤더 메뉴(로그인한 고객사 사용자) ──
export const teamPitchUserRoutes = Router();
teamPitchUserRoutes.use(authenticate);

/** 메뉴를 그릴지 — 모르면 안 그린다 */
teamPitchUserRoutes.get('/menu', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const a = await teamPitchAccess({ companyId: req.user?.companyId, loginId: req.user?.loginId, ip: req.ip || '' });
    return res.json({ visible: a.ok });
  } catch (err: any) {
    console.error('[team-pitch] 메뉴 판정 실패:', err?.message);
    return res.json({ visible: false });
  }
});

/** 한 번 쓰는 주소 — 판정을 지난 사람에게만 · 이 IP 에서 1분 */
teamPitchUserRoutes.post('/open', rateLimit({ ...TEAM_PITCH_RATE, standardHeaders: true, legacyHeaders: false }), async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const u = req.user;
    const a = await teamPitchAccess({ companyId: u?.companyId, loginId: u?.loginId, ip: req.ip || '' });
    if (!u?.companyId || !a.ok) return res.status(403).json({ error: '지금은 이 페이지를 열 수 없습니다.', code: 'TEAM_PITCH_CLOSED' });
    if (!(await teamPitchPageUpdatedAt())) return res.status(503).json({ error: '페이지를 준비하고 있습니다. 잠시 뒤 다시 눌러 주세요.', code: 'TEAM_PITCH_NOT_READY' });
    const token = issueTeamPitchTicket({ userId: u.userId, companyId: u.companyId, loginId: u.loginId, ip: req.ip || '' });
    return res.json({ url: `/api/team-pitch/view/${token}` });
  } catch (err: any) {
    console.error('[team-pitch] 주소 발급 실패:', err?.message);
    return res.status(500).json({ error: '페이지를 열지 못했습니다. 잠시 뒤 다시 눌러 주세요.' });
  }
});

// ── 관리(슈퍼관리자 + 감시 기록 권한) ──
export const teamPitchAdminRoutes = Router();
teamPitchAdminRoutes.use(authenticate, requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  let ok = false;
  try { ok = await isWatchLogViewer(req.user?.userId); } catch { ok = false; }
  if (ok) return next();
  res.status(403).json({ error: '이 기능을 사용할 권한이 없습니다.', code: 'FORBIDDEN' });
});

teamPitchAdminRoutes.get('/settings', async (_req: Request, res: Response) => {
  try {
    const s = await readTeamPitchSettings();
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      companyIds: s.companies,
      companies: await teamPitchCompanyNames(s.companies),
      externalAllow: s.externalAllow,
      restrictedIds: teamPitchRestrictedIds(),
      pageUpdatedAt: await teamPitchPageUpdatedAt(),
    });
  } catch (err: any) {
    console.error('[team-pitch] 설정 읽기 실패:', err?.message);
    return res.status(500).json({ error: 'Team 제안 페이지 설정을 읽지 못했습니다.' });
  }
});

teamPitchAdminRoutes.put('/companies/:id', async (req: Request, res: Response) => {
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: '요청 꼴이 맞지 않습니다.' });
  try {
    const enabled = await setTeamPitchCompany(String(req.params.id), req.body.enabled, { actorUserId: req.user?.userId, req });
    return res.json({ enabled });
  } catch (err: any) {
    if (respondUserError(res, err)) return;
    console.error('[team-pitch] 업체 설정 실패:', err?.message);
    return res.status(500).json({ error: '설정을 바꾸지 못했습니다.' });
  }
});

teamPitchAdminRoutes.put('/external', async (req: Request, res: Response) => {
  if (typeof req.body?.allow !== 'boolean') return res.status(400).json({ error: '요청 꼴이 맞지 않습니다.' });
  try {
    const externalAllow = await setTeamPitchExternal(req.body.allow, { actorUserId: req.user?.userId, req });
    return res.json({ externalAllow });
  } catch (err: any) {
    console.error('[team-pitch] 외부 허용 설정 실패:', err?.message);
    return res.status(500).json({ error: '설정을 바꾸지 못했습니다.' });
  }
});

/** 열린 기록(업체 · 계정 · IP · 주인 · 기기) */
teamPitchAdminRoutes.get('/opens', async (req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const days = parseVisitDays(req.query?.days);
    return res.json({ success: true, days, ...(await loadTeamPitchOpens(days)) });
  } catch (err: any) {
    console.error('[team-pitch] 열린 기록 불러오기 실패:', err?.message);
    return res.status(500).json({ success: false, error: '열린 기록을 불러오지 못했습니다.' });
  }
});

/** 머문 시간 · 본 칸(방문 기록 CT · 맞춤 제안 주소 상세이력과 같은 표) */
teamPitchAdminRoutes.get('/visits', async (req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const data = await loadPublicVisits(TEAM_PITCH_VISIT_PAGE, parseVisitDays(req.query?.days), async () => new Map());
    return res.json({ success: true, ...data, slideCount: TEAM_PITCH_SECTION_COUNT });
  } catch (err: any) {
    if (handleDbMigrationError(err, res, 'public_page_visits')) return;
    console.error('[team-pitch] 방문 기록 불러오기 실패:', err?.message);
    return res.status(500).json({ success: false, error: '방문 기록을 불러오지 못했습니다.' });
  }
});
