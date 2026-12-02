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
import { ProduceRefusal, PRODUCE_KINDS, priorAnswer, produceAccount, produceAsset, produceQuote, produceTemplates, runAttempt, type ProduceRequester } from '../utils/team-produce';
import { normalizeIp } from '../utils/geo-access';
import { isMfaSchemaMissing } from '../utils/mfa';
import { LOGIN_RATE, type LoginOrigin } from '../utils/customer-login';
import { verifyForTeam, mfaForTeam, resendForTeam, linkedAlive, enterTeamLogin, type TeamLoginAnswer } from '../utils/team-login';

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

/**
 * 공통 몸 꼴 — 회사 id · 요청자(없으면 null).
 * 요청자 = Team 자체 팀원 아이디(requesterLoginId) 또는 ★ 2026-12-02 한줄로AI 계정으로 들어온 연결 팀원의 계정 id(requesterUserId · uuid) · 둘 다 = 꼴 밖
 */
function readParty(body: any): { companyId: string; requester: ProduceRequester } | null {
  const companyId = String(body?.companyId ?? '').toLowerCase();
  if (!UUID_RE.test(companyId)) return null;
  const absent = (v: unknown) => v === null || v === undefined || v === '';
  const rawLogin = body?.requesterLoginId;
  const rawUser = body?.requesterUserId;
  if (!absent(rawLogin) && !absent(rawUser)) return null;
  if (!absent(rawUser)) {
    if (typeof rawUser !== 'string' || !UUID_RE.test(rawUser.toLowerCase())) return null;
    return { companyId, requester: { userId: rawUser.toLowerCase() } };
  }
  if (absent(rawLogin)) return { companyId, requester: null };
  if (typeof rawLogin !== 'string' || !LOGIN_RE.test(rawLogin)) return null;
  return { companyId, requester: { loginId: rawLogin } };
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
    const user = await produceAccount(party.companyId, party.requester);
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
    const user = await produceAccount(party.companyId, party.requester);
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
    const user = await produceAccount(party.companyId, party.requester);
    const r = await produceAsset(user, kind, { buffer, filename, mime });
    if ('key' in r) return res.json({ key: r.key });
    res.status(r.status).json({ error: r.code, message: r.message });
  } catch (err) {
    produceError(err, res, '재료 사진');
  }
});

// ── ★ 2026-12-02 다리 로그인 문(한줄로AI 계정으로 Team 로그인 · 설계서 team-hanjullo docs/design.md §24-3 · 24-4 ①) · 판정 = CT utils/team-login.ts ──
//   답 = 언제나 200 { state: 'ok' | 'mfa' | 'refused', … } · 4xx · 5xx = 문 문제(문지기 · 꼴 · 서버)만.

/** 로그인 문 셋의 앞단 — 문지기 → 접속 IP 칸(Team 이 넘긴 사람의 IP · 꼴 밖 400) → res.locals.teamOrigin */
function teamLoginDoor(req: Request, res: Response, next: () => void): void {
  if (!bridgeDoorOk(req, res)) return;
  const ip = normalizeIp(typeof req.body?.clientIp === 'string' ? req.body.clientIp : null);
  if (!ip) { res.status(400).json({ error: 'BAD_INPUT', message: '접속 IP 꼴이 맞지 않아요.' }); return; }
  const ua = typeof req.body?.userAgent === 'string' ? req.body.userAgent.slice(0, 500) : '';
  const origin: LoginOrigin = { ip, userAgent: ua };
  res.locals.teamOrigin = origin;
  next();
}

/**
 * IP 실패 한도 — 판정 = CT enterTeamLogin(끝난 거절만 셈 · 처리 중 요청은 기다림) · 열쇠 = 사람의 접속 IP.
 * 응답이 닫힐 때 한 번 나간다 · 실패 = 거절 답(res.locals 표시) · 답을 다 보내기 전에 끊긴 요청 = 실패로 셈(옛 제한기와 같이 보수적으로).
 */
async function teamLoginLimiter(_req: Request, res: Response, next: () => void): Promise<void> {
  // 닫힘은 기다리기 전에 듣는다 — 기다리다 끊긴 요청이 받은 자리는 바로 돌려주고 처리하지 않는다 · 처리한 자리는 닫힐 때 한 번(구현 3R)
  let closed = false;
  let leave: ((refused: boolean) => void) | null = null;
  res.once('close', () => {
    closed = true;
    leave?.(res.locals.teamLoginFailed === true || !res.writableFinished);
  });
  leave = await enterTeamLogin(String((res.locals.teamOrigin as LoginOrigin).ip));
  if (closed) {
    leave?.(false);
    return;
  }
  if (!leave) {
    res.json({ state: 'refused', status: 429, code: 'LOGIN_RATE_LIMITED', message: LOGIN_RATE.message.error });
    return;
  }
  next();
}

/** 거절만 실패로 센다 — 맞는 비밀번호로 인증번호 단계에 들어선 답(mfa)은 실패가 아니다(한 사무실 IP 여럿의 정상 로그인이 한도를 쓰지 않게 · 구현 1R #3) */
function sendLoginAnswer(res: Response, answer: TeamLoginAnswer): void {
  if (answer.state === 'refused') res.locals.teamLoginFailed = true;
  res.json(answer);
}

function loginDoorError(err: unknown, res: Response, what: string): void {
  if (isMfaSchemaMissing(err)) {
    res.status(503).json({ error: 'DB_MIGRATION_PENDING', code: 'DB_MIGRATION_PENDING', message: 'DB 마이그레이션 필요: users.mfa_phone · mfa_challenges · mfa_trusted_devices 생성 요청' });
    return;
  }
  if (handleDbMigrationError(err, res, 'team_bridge_companies')) return;
  console.error(`[team-bridge] ${what} 실패`, err);
  res.status(500).json({ error: 'internal', message: '한줄로AI 에서 처리하지 못했어요.' });
}

const shortText = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

teamBridgeInternalRoutes.post('/v1/auth/verify', teamLoginDoor, teamLoginLimiter, async (req: Request, res: Response) => {
  const loginId = shortText(typeof req.body?.loginId === 'string' ? req.body.loginId.trim() : null, 100);
  const password = shortText(req.body?.password, 200);
  if (!loginId || !password) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    sendLoginAnswer(res, await verifyForTeam({ loginId, password, origin: res.locals.teamOrigin }));
  } catch (err) {
    loginDoorError(err, res, '로그인 확인');
  }
});

teamBridgeInternalRoutes.post('/v1/auth/mfa', teamLoginDoor, teamLoginLimiter, async (req: Request, res: Response) => {
  const ticket = shortText(req.body?.mfaTicket, 2000);
  const code = shortText(req.body?.code, 20);
  if (!ticket || !code) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    sendLoginAnswer(res, await mfaForTeam({ ticket, code, origin: res.locals.teamOrigin }));
  } catch (err) {
    loginDoorError(err, res, '인증번호 확인');
  }
});

teamBridgeInternalRoutes.post('/v1/auth/mfa/resend', teamLoginDoor, teamLoginLimiter, async (req: Request, res: Response) => {
  const ticket = shortText(req.body?.mfaTicket, 2000);
  if (!ticket) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    sendLoginAnswer(res, await resendForTeam({ ticket, origin: res.locals.teamOrigin }));
  } catch (err) {
    loginDoorError(err, res, '인증번호 다시 받기');
  }
});

/** 연결 팀원 대조(Team 일꾼) — 서비스 사이 문 = 문지기만(접속 IP 칸 · IP 제한기 없음) · 계정 id 1 ~ 500 · 보낸 id 마다 한 줄 */
teamBridgeInternalRoutes.post('/v1/auth/linked', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const ids = req.body?.userIds;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500 || !ids.every((x) => typeof x === 'string' && UUID_RE.test(x.toLowerCase()))) {
    return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  }
  try {
    res.json({ users: await linkedAlive(ids.map((x: string) => x.toLowerCase())) });
  } catch (err) {
    loginDoorError(err, res, '연결 대조');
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
