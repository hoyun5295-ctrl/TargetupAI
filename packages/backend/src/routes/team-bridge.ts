/**
 * Team 한줄로 다리 라우트(한줄로AI 쪽) — 2026-11-26 · 판정은 CT utils/team-bridge.ts 가 한다.
 *   다리 문   GET /internal/team-bridge/v1/companies  (같은 서버의 Team 서버만 · 서비스 키)
 *   ★ 2026-11-29 다리 만들기 문(§23) POST /v1/produce/quote · POST /v1/produce · GET /v1/studio/templates · POST /v1/produce/asset
 *   슈퍼관리자 GET /api/admin/team-bridge/companies · PUT /api/admin/team-bridge/companies/:id  { enabled }
 * 기존 라우트 · 발송 · 정산 경로와 무관(새 표 team_bridge_companies 만 읽고 쓴다).
 */
import { Router, Request, Response } from 'express';
import { authenticate, requireSuperAdmin, requireUuidId } from '../middlewares/auth';
import { handleDbMigrationError } from '../utils/db-migration-error';
import { recordAuditLog } from '../utils/audit-log';
import {
  isTeamBridgeCallerAllowed,
  teamBridgeKeyOk,
  listTeamEnabledCompanies,
  listTeamEnabledIds,
  setTeamBridge,
  isTeamBridgeEnabled,
} from '../utils/team-bridge';
import { ProduceRefusal, PRODUCE_KINDS, priorAnswer, produceAccount, produceAsset, produceQuote, produceTemplates, runAttempt } from '../utils/team-produce';

export const teamBridgeInternalRoutes = Router();

teamBridgeInternalRoutes.get('/v1/companies', async (req: Request, res: Response) => {
  if (!isTeamBridgeCallerAllowed(req.ip)) return res.status(403).json({ error: 'Forbidden' });
  if (!teamBridgeKeyOk(req.get('x-team-bridge-key'))) return res.status(401).json({ error: 'Unauthorized' });
  try {
    res.json({ companies: await listTeamEnabledCompanies() });
  } catch (err) {
    if (handleDbMigrationError(err, res, 'team_bridge_companies')) return;
    console.error('[team-bridge] 목록 실패', err);
    res.status(500).json({ error: 'internal' });
  }
});

// ── ★ 2026-11-29 다리 만들기 문(설계서 team-hanjullo docs/design.md §23-3) · 판정 = CT utils/team-produce.ts ──

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LOGIN_RE = /^[A-Za-z0-9._@-]{1,50}$/;
/** 재료 사진 한 장 상한(가장 큰 입구 = SNS 원본 20MB) */
const ASSET_MAX_BYTES = 20 * 1024 * 1024;

/** 문지기(루프백 + 서비스 키) — 지금 회사 목록 문과 같은 판정 */
function bridgeDoorOk(req: Request, res: Response): boolean {
  if (!isTeamBridgeCallerAllowed(req.ip)) { res.status(403).json({ error: 'Forbidden' }); return false; }
  if (!teamBridgeKeyOk(req.get('x-team-bridge-key'))) { res.status(401).json({ error: 'Unauthorized' }); return false; }
  return true;
}

/** 공통 몸 꼴 — 회사 id · 요청자 아이디(없으면 null) */
function readParty(body: any): { companyId: string; requesterLoginId: string | null } | null {
  const companyId = String(body?.companyId ?? '').toLowerCase();
  if (!UUID_RE.test(companyId)) return null;
  const raw = body?.requesterLoginId;
  if (raw === null || raw === undefined || raw === '') return { companyId, requesterLoginId: null };
  if (typeof raw !== 'string' || !LOGIN_RE.test(raw)) return null;
  return { companyId, requesterLoginId: raw };
}

function produceError(err: unknown, res: Response, what: string): void {
  if (err instanceof ProduceRefusal) { res.status(err.status).json({ error: err.code, message: err.message }); return; }
  if (handleDbMigrationError(err, res, 'team_produce_attempts')) return;
  console.error(`[team-bridge] ${what} 실패`, err);
  res.status(500).json({ error: 'internal', message: '한줄로AI 에서 처리하지 못했어요.' });
}

teamBridgeInternalRoutes.post('/v1/produce/quote', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const kind = req.body?.kind;
  if (!party || !['dm', 'email', 'poster'].includes(kind)) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    const user = await produceAccount(party.companyId, party.requesterLoginId);
    res.json(await produceQuote(user, kind, req.body));
  } catch (err) {
    produceError(err, res, '견적');
  }
});

teamBridgeInternalRoutes.post('/v1/produce', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const kind = req.body?.kind;
  const token = String(req.body?.attemptToken ?? '').toLowerCase();
  if (!party || !PRODUCE_KINDS.includes(kind) || !UUID_RE.test(token)) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    // 같은 토큰 = 문보다 먼저 그 시도 줄로 답(이미 끝난 결과는 스위치 · 계정이 바뀌어도 돌려준다 · CT priorAnswer)
    const prior = await priorAnswer(party.companyId, kind, token);
    if (prior) return res.json(prior);
    const user = await produceAccount(party.companyId, party.requesterLoginId);
    res.json(await runAttempt(user, kind, token, req.body?.input ?? {}));
  } catch (err) {
    produceError(err, res, '만들기');
  }
});

teamBridgeInternalRoutes.get('/v1/studio/templates', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const companyId = String(req.query.companyId ?? '').toLowerCase();
  if (!UUID_RE.test(companyId)) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    if (!(await isTeamBridgeEnabled(companyId))) return res.status(403).json({ error: 'TEAM_BRIDGE_OFF', message: '이 업체는 Team 한줄로 연결이 꺼져 있어요.' });
    res.json(await produceTemplates(companyId));
  } catch (err) {
    produceError(err, res, '템플릿');
  }
});

teamBridgeInternalRoutes.post('/v1/produce/asset', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const kind = req.body?.kind;
  const filename = String(req.body?.filename ?? '').slice(0, 200);
  const mime = String(req.body?.mime ?? '').toLowerCase();
  const b64 = typeof req.body?.base64 === 'string' ? req.body.base64 : '';
  if (!party || !['dm', 'email', 'sns', 'poster'].includes(kind) || !filename || !mime || !b64) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  const buffer = Buffer.from(b64, 'base64');
  if (!buffer.length || buffer.length > ASSET_MAX_BYTES) return res.status(400).json({ error: 'BAD_INPUT', message: '사진 크기가 맞지 않아요.' });
  try {
    const user = await produceAccount(party.companyId, party.requesterLoginId);
    const r = await produceAsset(user, kind, { buffer, filename, mime });
    if ('key' in r) return res.json({ key: r.key });
    res.status(r.status).json({ error: r.code, message: r.message });
  } catch (err) {
    produceError(err, res, '재료 사진');
  }
});

export const teamBridgeAdminRoutes = Router();
teamBridgeAdminRoutes.use(authenticate, requireSuperAdmin);

teamBridgeAdminRoutes.get('/companies', async (_req: Request, res: Response) => {
  try {
    res.json({ companyIds: await listTeamEnabledIds() });
  } catch (err) {
    if (handleDbMigrationError(err, res, 'team_bridge_companies')) return;
    console.error('[team-bridge] 켠 회사 읽기 실패', err);
    res.status(500).json({ error: 'Team 연동 상태를 읽지 못했습니다.' });
  }
});

teamBridgeAdminRoutes.put('/companies/:id', requireUuidId, async (req: Request, res: Response) => {
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled 값이 필요합니다.' });
  try {
    const enabled = await setTeamBridge(req.params.id, req.body.enabled, req.user?.userId ?? null);
    if (enabled === null) return res.status(404).json({ error: '회사를 찾을 수 없거나 해지된 회사입니다.' });
    await recordAuditLog({
      actorUserId: req.user?.userId ?? null,
      action: 'team_bridge_set',
      targetType: 'company',
      targetId: req.params.id,
      details: { enabled },
      req,
    });
    res.json({ ok: true, enabled });
  } catch (err) {
    if (handleDbMigrationError(err, res, 'team_bridge_companies')) return;
    console.error('[team-bridge] 스위치 실패', err);
    res.status(500).json({ error: 'Team 연동 상태를 바꾸지 못했습니다.' });
  }
});
