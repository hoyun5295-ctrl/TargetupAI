/**
 * Team 대리 접속 — 한줄로AI 화면 쪽 문(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-5 B3 · B6 · B7 · B8 · §25-6 끝 단락)
 *   POST /api/auth/team-proxy/enter   (인증 전 · 입장 코드만) → team-proxy.enterGrant
 *   GET  /api/auth/team-proxy/state   (대리 토큰만 · 아니면 404) → grantState
 *   POST /api/auth/team-proxy/close   (대리 토큰만) → closeGrant
 *   POST /api/team-proxy/items        (대리 토큰만) → addItem('asset')
 *   GET  /api/upload/team-handoff     (대리 토큰만 · 아니면 빈 목록) → 넘어온 명단(다시 읽어 /save 메타를 새로 둠)
 * 판정 = CT utils/team-proxy.ts · 이 파일은 꼴 검사와 답 조립만.
 */
import { Router, Request, Response } from 'express';
import fs from 'fs';
import { authenticate, generateToken } from '../middlewares/auth';
import { loadLoginUser, loginBody, tokenUserType } from '../utils/login-issue';
import { ProxyRefusal, PROXY_DDL_HINT, enterGrant, grantState, closeGrant, addItem, itemsOf, proxyGrantOf } from '../utils/team-proxy';
import { campaignItemsFor } from '../utils/team-results';
import { getAsset } from '../utils/assets';
import { handoffWorkingCopy, parseUploadedFile } from '../utils/upload-parse';
import { isMissingSchemaError, migrationPendingBody } from '../utils/db-errors';
import { query } from '../config/database';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function proxyRouteError(err: unknown, res: Response, what: string): void {
  if (err instanceof ProxyRefusal) { res.status(err.status).json({ success: false, code: err.code, error: err.message }); return; }
  if (isMissingSchemaError(err)) { res.status(503).json(migrationPendingBody(PROXY_DDL_HINT)); return; }
  console.error(`[team-proxy] ${what} 실패`, err);
  res.status(500).json({ success: false, error: '대신 작업을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.' });
}

/** 대리 토큰이 아니면 404 — 그 밖 사용자에게 이 문은 없는 문 */
function grantOr404(req: Request, res: Response): { grantId: string; companyId: string } | null {
  const grantId = proxyGrantOf(req);
  const companyId = req.user?.companyId;
  if (!grantId || !companyId) { res.status(404).json({ success: false, error: 'Not Found' }); return null; }
  return { grantId, companyId };
}

export const teamProxyAuthRoutes = Router();

teamProxyAuthRoutes.post('/enter', async (req: Request, res: Response) => {
  const code = typeof req.body?.code === 'string' ? req.body.code : '';
  try {
    const entered = await enterGrant({ code, req, sign: (payload, exp) => generateToken(payload, exp), userTypeOf: tokenUserType });
    const user = await loadLoginUser(entered.userId);
    const kakao = await query('SELECT kakao_enabled FROM companies WHERE id = $1', [entered.companyId]);
    const minutesLeft = Math.max(1, Math.floor((Date.parse(entered.expiresAt) - Date.now()) / 60_000));
    const body = await loginBody({
      user: { ...user, must_change_password: false },
      token: entered.token,
      userType: tokenUserType(user?.user_type),
      kakaoEnabled: kakao.rows[0]?.kakao_enabled || false,
      sessionTimeoutMinutes: minutesLeft,
    });
    res.json({ ...body, proxy: { grantId: entered.grantId, expiresAt: entered.expiresAt } });
  } catch (err) {
    proxyRouteError(err, res, '입장');
  }
});

teamProxyAuthRoutes.get('/state', authenticate, async (req: Request, res: Response) => {
  const g = grantOr404(req, res);
  if (!g) return;
  try {
    const st = await grantState(g.companyId, g.grantId);
    if (!st) return res.status(404).json({ success: false, error: 'Not Found' });
    const sends = await campaignItemsFor(g.companyId, st.sends.filter((x) => x.refType === 'campaign').map((x) => x.ref));
    res.json({
      success: true,
      staffName: st.staffName,
      expiresAt: st.expiresAt,
      extended: st.extended,
      sendState: st.sendState,
      closed: !!st.closedAt,
      closedReason: st.closedReason,
      confirmed: { channel: st.channel, title: st.confirmed.title, sendAt: st.confirmed.sendAt, recipients: st.confirmed.recipients },
      sends: sends.map((s) => ({ id: s.id, channel: s.channel, sendAt: s.sendAt, recipients: s.recipients })),
    });
  } catch (err) {
    proxyRouteError(err, res, '상태');
  }
});

teamProxyAuthRoutes.post('/close', authenticate, async (req: Request, res: Response) => {
  const g = grantOr404(req, res);
  if (!g) return;
  try {
    await closeGrant(g.companyId, g.grantId, 'closed');
    res.json({ success: true });
  } catch (err) {
    proxyRouteError(err, res, '끝내기');
  }
});

export const teamProxyItemRoutes = Router();

/** C1-2 「Team 방에 시안으로 올리기」 — 이 회사 소재 보관함의 소재 하나 */
teamProxyItemRoutes.post('/items', authenticate, async (req: Request, res: Response) => {
  const g = grantOr404(req, res);
  if (!g) return;
  const assetId = String(req.body?.assetId ?? '').toLowerCase();
  if (req.body?.kind !== 'asset' || !UUID_RE.test(assetId)) return res.status(400).json({ success: false, error: '요청 꼴이 맞지 않아요.' });
  try {
    if (!(await getAsset(g.companyId, assetId))) return res.status(404).json({ success: false, error: '소재를 찾지 못했어요.' });
    const { itemId } = await addItem(g.companyId, g.grantId, 'asset', assetId);
    res.status(201).json({ success: true, itemId });
  } catch (err) {
    proxyRouteError(err, res, '소재 올리기');
  }
});

export const teamHandoffRoutes = Router();

/**
 * C1-3 「Team 에서 넘어온 명단」 — 넘어온 보관 파일마다 작업 사본을 만들어 읽고(미리보기 · /save 메타 10분 · 주인 = 이 회사)
 * 사본의 fileId 를 준다 · /save 가 사본을 지워도 보관 파일은 남아 다시 부르면 새 사본 · 보관 파일이 없으면 빠짐
 */
teamHandoffRoutes.get('/', authenticate, async (req: Request, res: Response) => {
  const grantId = proxyGrantOf(req);
  const companyId = req.user?.companyId;
  if (!grantId || !companyId) return res.json({ success: true, items: [] });
  try {
    const items = [];
    for (const it of await itemsOf(grantId, 'dbfile')) {
      const copy = handoffWorkingCopy(it.ref);
      if (!copy) continue;
      const parsed = await parseUploadedFile(copy, false, companyId);
      if (parsed.status !== 200) { fs.rmSync(copy, { force: true }); continue; }
      items.push({ itemId: it.id, createdAt: it.createdAt, ...parsed.body });
    }
    res.json({ success: true, items });
  } catch (err) {
    proxyRouteError(err, res, '넘어온 명단');
  }
});
