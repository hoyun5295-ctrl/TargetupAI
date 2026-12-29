/**
 * ★ 2026-12-16 Team 한줄로 제안 페이지 — 배선만. 판정 · 주소 · 기록 · 설정 = utils/team-pitch.ts
 *   teamPitchViewRoutes  = GET /api/team-pitch/view/:token  (무인증 · 1분짜리 한 번 쓰는 서명 주소 · app.ts 에서 helmet 앞 · 본문 없는 요청뿐이라 본문 파서 불필요)
 *                          POST /api/team-pitch/view/:token/signal/:kind  (★1216 페이지 안 저장 · 인쇄 · 복사 시도 신호 · 주소 주인에게 기록 · 답 204)
 *   teamPitchUserRoutes  = GET /api/team-pitch/menu · POST /api/team-pitch/open  (로그인한 고객사 사용자 · 헤더 메뉴)
 *   teamPitchAdminRoutes = /api/admin/team-pitch/*  (슈퍼관리자 + 감시 기록 권한 isWatchLogViewer · 기본 ceo) · ★1224 C209 /watch = 슈퍼관리자 「제안 감시」(맞춤 제안 주소까지)
 */
import { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, requireSuperAdmin } from '../middlewares/auth';
import { isWatchLogViewer, isTeamPitchSwitcher } from '../utils/audit-log';
import { PITCH_RATE, PITCH_RESPONSE_HEADERS } from '../utils/watch-alert';
import { parseVisitDays } from '../utils/public-visits';
import { loadPitchWatch, loadPitchWatchHistory } from '../utils/pitch-watch';
import { handleDbMigrationError } from '../utils/db-migration-error';
import { respondUserError } from '../utils/http-error';
import {
  teamPitchAccess, issueTeamPitchTicket, takeTeamPitchTicket, readTeamPitchTicket, teamPitchPageUpdatedAt,
  openTeamPitchView, readTeamPitchSettings, setTeamPitchCompany, setTeamPitchExternal, teamPitchCompanyNames,
  isTeamPitchReopen, TEAM_PITCH_REOPEN_PAGE, teamPitchRestrictedIds, teamPitchRefusal, recordTeamPitchBlocked, recordTeamPitchSignal, isTeamPitchSignalKind, TEAM_PITCH_RATE, TEAM_PITCH_VIEW_PATH,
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
  const userAgent = String(req.headers['user-agent'] || '');
  const take = takeTeamPitchTicket(req.params.token, ip);
  if (!take) return res.status(404).type('html').send(CLOSED_PAGE);
  if (!take.ok) {
    // 누구 주소인지 아는 막힌 시도(다른 IP · 이미 씀 · 시간 지남) — 기록(던지지 않음) 뒤 막는 답
    await recordTeamPitchBlocked({ kind: take.why, who: take.ticket, ip, issuedIp: take.ticket.ip, userAgent, req });
    // 받은 IP 에서 다시 연 것(새로고침 · 닫은 창) = 로그인한 브라우저면 새 주소로 저절로 다시 연다(★1228 · 내용은 이 응답에 없음)
    if (isTeamPitchReopen(take.why)) return res.status(200).type('html').send(TEAM_PITCH_REOPEN_PAGE);
    return res.status(404).type('html').send(CLOSED_PAGE);
  }
  const ticket = take.ticket;
  // 판정 · 기록 · 순서 = openTeamPitchView 한 곳(주소를 받은 뒤 설정이 바뀌었을 수 있어 내주는 순간 다시 판정 · 막히면 그 안에서 기록)
  try {
    const html = await openTeamPitchView({ ticket, ip, userAgent, req });
    if (!html) return res.status(404).type('html').send(CLOSED_PAGE);
    return res.status(200).type('html').end(html);
  } catch (err: any) {
    // 열람 기록을 못 남겼다 — 페이지를 내주지 않는다(메뉴를 다시 누르면 새 주소)
    console.error('[team-pitch] 열람 기록 실패 — 페이지를 내주지 않음:', err?.message);
    return res.status(503).type('html').send(BUSY_PAGE);
  }
});

/**
 * 페이지 안 시도 신호 — :token = 열람이 성공한 페이지에만 넣은 신호 신분(scope signal · 열람 주소로는 안 됨) = 연 사람 ·
 * 로그인 상태와 무관(Codex 1R #2 · 2R #1) · 시간 · IP 는 보지 않고 그대로 기록(받은 IP · 보낸 IP 를 같이 남김).
 * 정한 종류 밖 · 서명 틀림 · 다른 scope = 404 · 기록(던지지 않음) 뒤 204.
 */
teamPitchViewRoutes.post('/:token/signal/:kind', rateLimit({ ...TEAM_PITCH_RATE, standardHeaders: true, legacyHeaders: false }), async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const t = readTeamPitchTicket(req.params.token, 'signal');
  const kind = req.params.kind;
  if (!t || !isTeamPitchSignalKind(kind)) return res.status(404).end();
  await recordTeamPitchSignal({ kind, who: t, ip: req.ip || '', issuedIp: t.ip, visit: t.jti, userAgent: String(req.headers['user-agent'] || ''), req });
  return res.status(204).end();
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
    if (!u?.companyId || !a.ok) {
      // 막힌 발급(제한 계정이 사무실 밖 · 꺼진 업체) — 기록(던지지 않음) · 제한 계정이 밖이면 문자 · 그 뒤 막는 답
      if (u?.loginId) await recordTeamPitchBlocked({ kind: teamPitchRefusal(a), who: { userId: u.userId, companyId: u.companyId ?? null, loginId: u.loginId }, ip: req.ip || '', access: a, userAgent: String(req.headers['user-agent'] || ''), req });
      return res.status(403).json({ error: '지금은 이 페이지를 열 수 없습니다.', code: 'TEAM_PITCH_CLOSED' });
    }
    if (!(await teamPitchPageUpdatedAt())) return res.status(503).json({ error: '페이지를 준비하고 있습니다. 잠시 뒤 다시 눌러 주세요.', code: 'TEAM_PITCH_NOT_READY' });
    const token = issueTeamPitchTicket({ userId: u.userId, companyId: u.companyId, loginId: u.loginId, ip: req.ip || '' });
    return res.json({ url: `${TEAM_PITCH_VIEW_PATH}${token}` });
  } catch (err: any) {
    console.error('[team-pitch] 주소 발급 실패:', err?.message);
    return res.status(500).json({ error: '페이지를 열지 못했습니다. 잠시 뒤 다시 눌러 주세요.' });
  }
});

// ── 관리(슈퍼관리자) ── ★ 2026-12-29 C217 두 권한: 업체 켜기 · 끄기 = isTeamPitchSwitcher(기본 ceo · suran) 또는 감시 권한 ·
//   열람 기록 · 외부 IP 허용 · 그 설정 값 = 감시 권한(isWatchLogViewer · 기본 ceo)만.
export const teamPitchAdminRoutes = Router();
teamPitchAdminRoutes.use(authenticate, requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  let watcher = false;
  let ok = false;
  try {
    watcher = await isWatchLogViewer(req.user?.userId);
    ok = watcher || await isTeamPitchSwitcher(req.user?.userId);
  } catch { ok = false; }
  res.locals.pitchWatcher = watcher;
  if (ok) return next();
  res.status(403).json({ error: '이 기능을 사용할 권한이 없습니다.', code: 'FORBIDDEN' });
});
const watcherOnly = (_req: Request, res: Response, next: NextFunction) => {
  if (res.locals.pitchWatcher === true) return next();
  res.status(403).json({ error: '이 기능을 사용할 권한이 없습니다.', code: 'FORBIDDEN' });
};

teamPitchAdminRoutes.get('/settings', async (_req: Request, res: Response) => {
  try {
    const s = await readTeamPitchSettings();
    res.setHeader('Cache-Control', 'private, no-store');
    if (res.locals.pitchWatcher !== true) return res.json({ watcher: false, companyIds: s.companies });   // 켜고 끄는 단추에 필요한 것만
    return res.json({
      watcher: true,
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

teamPitchAdminRoutes.put('/external', watcherOnly, async (req: Request, res: Response) => {
  if (typeof req.body?.allow !== 'boolean') return res.status(400).json({ error: '요청 꼴이 맞지 않습니다.' });
  try {
    const externalAllow = await setTeamPitchExternal(req.body.allow, { actorUserId: req.user?.userId, req });
    return res.json({ externalAllow });
  } catch (err: any) {
    console.error('[team-pitch] 외부 허용 설정 실패:', err?.message);
    return res.status(500).json({ error: '설정을 바꾸지 못했습니다.' });
  }
});

/** ★1224 C209 제안 감시 — 두 제안 페이지의 열람 · 막힘 · 시도 + 켜고 끈 이력(한 줄 = 한 번 연 것 · 어디까지 봤고 무엇을 눌렀나) */
teamPitchAdminRoutes.get('/watch', watcherOnly, async (req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const days = parseVisitDays(req.query?.days);
    const [data, history] = await Promise.all([loadPitchWatch(days), loadPitchWatchHistory(days)]);
    return res.json({ success: true, days, ...data, history });
  } catch (err: any) {
    if (handleDbMigrationError(err, res, 'public_page_visits')) return;
    console.error('[team-pitch] 제안 감시 불러오기 실패:', err?.message);
    return res.status(500).json({ success: false, error: '제안 감시 기록을 불러오지 못했습니다.' });
  }
});
