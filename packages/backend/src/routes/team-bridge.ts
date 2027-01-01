/**
 * Team 한줄로 다리 라우트(한줄로AI 쪽) — 2026-11-26 · 판정은 CT utils/team-bridge.ts 가 한다.
 *   다리 문   GET /internal/team-bridge/v1/companies  (같은 서버의 Team 서버만 · 서비스 키)
 *   ★ 2026-11-29 다리 만들기 문(§23) POST /v1/produce/quote · POST /v1/produce · GET /v1/studio/templates · POST /v1/produce/asset
 *   ★ 2026-12-03 비용 · 발신번호 문(§25-6) POST /v1/deposit-request · /v1/deposit-request/:id/explanation · GET /v1/sender/list · POST /v1/sender/managers · /register · /owner-verify/:step
 *   ★ 2026-12-03 안내 문자 · 결과 · 청구 읽기 문(§25-6) POST /v1/notice · GET /v1/campaigns · POST /v1/results · GET /v1/billing · ★ 2027-01-02 POST /v1/past(지난 발송)
 *   ★ 2026-12-03 대리 접속 문(§25-6) POST /v1/proxy/open · /extend · /close · GET /v1/proxy/:grantId/state · /:grantId/assets/:itemId · POST /v1/proxy/dbfile
 *   슈퍼관리자 GET /api/admin/team-bridge/companies · PUT /api/admin/team-bridge/companies/:id  { enabled } · PUT /companies/:id/hanjul-web  { hanjulWeb }
 * 한줄로AI 화면 쪽 대리 문(입장 · 상태 · 끝내기 · 소재 올리기 · 넘어온 명단) = routes/team-proxy.ts.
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
  isTeamBridgeEnabled,
  listTeamOnlyIds,
  setHanjulWeb,
} from '../utils/team-bridge';
import { ProduceRefusal, PRODUCE_KINDS, priorAnswer, produceAccount, produceAsset, produceQuote, produceTemplates, produceUser, posterBody, runAttempt, videoAccountOrRefusal, callHandler, type ProduceRequester } from '../utils/team-produce';
import { videoCfHandlers } from './video-cf';
import { videoJobFile } from '../utils/video-cf-jobs';
import { actEngine, isActKind } from '../utils/team-act';
import { agencyList, agencyPreview, autoApproval, journeyParse, journeyRead, kakaoTemplates, AGENCY_IDS_MAX } from '../utils/team-msg-reads';
import { msgContext } from '../utils/team-msg-context';
import { dmTemplatesRead, dmPageRead, dmFrameRead, mallSearchRead, dmQuoteRead, dmPreviewRead } from '../utils/team-dm-context';
import { emailContextRead, emailTemplatesRead, emailPreviewRead, emailQuoteRead } from '../utils/team-email-context';   // ★ §26-5
import { snsContextRead, snsPublishedRead, snsFromCf } from '../utils/team-sns';   // ★ §26-6 · ★ §26-8 snsFromCf
import { epLineRead } from '../utils/team-event-page';   // ★ 1221 C199 다솜 행사 페이지
import { measureCopy, MEASURE_CHANNELS, MEASURE_PATHS, measurePairOk } from '../utils/team-copy-measure';
import multer from 'multer';
import { ProxyRefusal, PROXY_DDL_HINT, openGrant, extendGrant, closeGrant, grantState, itemsOf, addItem, switchTeamBridge, type OpenGrantInput } from '../utils/team-proxy';
import { getAsset } from '../utils/assets';
import { isMissingSchemaError } from '../utils/db-errors';
import fs from 'fs';
import { uploadDiskStorage, uploadFileFilter, parseUploadedFile, keepHandoffFile, dropHandoffFile } from '../utils/upload-parse';
import { uploadErrorText } from '../utils/http-error';
import { normalizeIp } from '../utils/geo-access';
import { isMfaSchemaMissing } from '../utils/mfa';
import { LOGIN_RATE, type LoginOrigin } from '../utils/customer-login';
import { verifyForTeam, mfaForTeam, resendForTeam, linkedAlive, enterTeamLogin, type TeamLoginAnswer } from '../utils/team-login';
import { depositExplainDoor, depositRequestDoor, ownerVerifyDoor, senderListDoor, senderUploadDoor, type DoorReply } from '../utils/team-funds-sender';
import { sendTeamNotice } from '../utils/team-notice';
import { campaignItemsFor, campaignsFor, pastFor, resultsFor, TEAM_REF_TYPES, TEAM_RESULT_REFS_MAX, TEAM_RESULTS_SINCE_DAYS } from '../utils/team-results';
import { billingFor, isTeamBillingMonth } from '../utils/team-billing';
import { viralPlanFor, viralPdfFor, viralFormOf } from '../utils/viral-order';   // ★ §26-9
import { isNuriMailReady, listViralPartners, viralInboxFor, viralUnlinked, viralInboxFile, viralLinkDoor } from '../utils/viral-mail';   // ★ §26-9
import { UserFacingError } from '../utils/http-error';
import { planContextFor } from '../utils/team-plan';   // ★ §26-10
import { parseQueryInt } from '../utils/normalize';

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

function produceError(err: unknown, res: Response, what: string, table = 'team_produce_attempts'): void {
  if (err instanceof ProduceRefusal) { res.status(err.status).json({ error: err.code, message: err.message }); return; }
  if (handleDbMigrationError(err, res, table)) return;
  console.error(`[team-bridge] ${what} 실패`, err);
  res.status(500).json({ error: 'internal', message: '한줄로AI 에서 처리하지 못했어요.' });
}

teamBridgeInternalRoutes.post('/v1/produce/quote', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const kind = req.body?.kind;
  if (!party || !['dm', 'email', 'poster', 'video', 'viral'].includes(kind)) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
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
    const prior = await priorAnswer(party.companyId, kind, token, party.requester);
    if (prior) return res.json(prior);
    // ★ §26-8 0-1 kind video = 시도 전 거절(몸 refuse · 문)도 시도 줄로 확정 · 다른 kind = 지금 길(문 거절 = 4xx)
    if (kind === 'video') {
      const v = await videoAccountOrRefusal(party.companyId, party.requester, token, req.body?.refuse);
      return res.json('answer' in v ? v.answer : await runAttempt(v.user, kind, token, req.body?.input ?? {}));
    }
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
    res.json(await produceTemplates({ companyId, userId: null }));   // ★ 1216 C190 이 다리는 사용자를 받지 않는다 = 회사 값(지금 그대로)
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
  if (!party || !['dm', 'email', 'sns', 'poster', 'video'].includes(kind) || !filename || !mime || !b64) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  const buffer = Buffer.from(b64, 'base64');
  if (!buffer.length || buffer.length > ASSET_MAX_BYTES) return res.status(400).json({ error: 'BAD_INPUT', message: '사진 크기가 맞지 않아요.' });
  try {
    const user = await produceAccount(party.companyId, party.requester);
    // ★ §26-7 C-1 poster = as(product 없음 · base) · use(바탕 그림의 쓰임)
    const r = await produceAsset(user, kind, { buffer, filename, mime }, { as: req.body?.as, use: req.body?.use });
    if ('key' in r) return res.json({ key: r.key });
    res.status(r.status).json({ error: r.code, message: r.message });
  } catch (err) {
    produceError(err, res, '재료 사진');
  }
});

// ── ★ §26-8 숏츠 CF 문(설계서 team-hanjullo docs/design.md §26-8 0-1 · E 릴스 ③) · 처리 = 화면과 같은 처리 함수 · CT ──

/** 대본 · 컷 짜기 · 다시 판정 · ★ C197 사진 읽기(화면 routes/video-cf.ts 처리 함수 그대로 · 답 = 그 상태 · 몸) */
for (const [door, handler] of [['/v1/video/plan', 'plan'], ['/v1/video/check', 'check'], ['/v1/video/read', 'read']] as const) {
  teamBridgeInternalRoutes.post(door, async (req: Request, res: Response) => {
    if (!bridgeDoorOk(req, res)) return;
    const party = readParty(req.body);
    if (!party) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
    try {
      const user = await produceAccount(party.companyId, party.requester);
      const body = handler === 'read'
        ? { productTempIds: req.body?.productKeys, people: req.body?.people, fixed: req.body?.fixed }
        : { brief: req.body?.brief, plan: req.body?.plan, hasProduct: req.body?.hasProduct === true };
      const r = await callHandler(videoCfHandlers[handler], user, body);
      res.status(r.status || 200).json(r.body ?? {});
    } catch (err) {
      produceError(err, res, handler === 'plan' ? '영상 대본' : handler === 'read' ? '영상 사진 읽기' : '영상 판정');
    }
  });
}

/** 저장한 영상 파일(그 회사 · saved 만 · 탈락 · 진행 중 = 404 · base64 0) — 끝난 결과 받기라 스위치 판정 0(priorAnswer 와 같음) */
teamBridgeInternalRoutes.get('/v1/produce/video/:jobId/file', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const companyId = String(req.query.companyId ?? '').toLowerCase();
  const jobId = String(req.params.jobId ?? '').toLowerCase();
  if (!UUID_RE.test(companyId) || !UUID_RE.test(jobId)) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    const f = await videoJobFile(companyId, jobId);
    if (!f) return res.status(404).json({ error: 'NOT_FOUND', message: '영상을 찾지 못했어요.' });
    res.type('video/mp4').sendFile(f.abs);
  } catch (err) {
    produceError(err, res, '영상 파일', 'ai_video_jobs');
  }
});

/** 숏츠 CF 마무리 영상 → SNS 원본(릴스 · CT utils/team-sns.ts snsFromCf → sns-media.ts copyCfToSnsMedia) */
teamBridgeInternalRoutes.post('/v1/sns/video/from-cf', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  if (!party) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    const r = await snsFromCf(await produceAccount(party.companyId, party.requester), req.body);
    res.status(r.status).json(r.body);
  } catch (err) {
    produceError(err, res, '릴스 영상', 'sns_media');
  }
});

// ── ★ §26-9 누리 작업지시서 · 업체 회신 문(설계서 team-hanjullo docs/design.md §26-9 0-1) · 처리 = CT utils/viral-order.ts · utils/viral-mail.ts ──

const VIRAL_TABLE = 'viral_mail_inbox';
function viralError(err: unknown, res: Response, what: string, table = VIRAL_TABLE): void {
  if (err instanceof UserFacingError) { res.status(err.status).json({ error: err.code, message: err.message }); return; }
  produceError(err, res, what, table);
}

/** 지시서 짜기(글 AI 한 번 · AI 존 문) → {order, why, flags} */
teamBridgeInternalRoutes.post('/v1/viral/plan', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  if (!party) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    const r = await viralPlanFor(await produceAccount(party.companyId, party.requester), req.body);
    if (!r.ok) return res.status(r.status).json({ error: r.code, message: r.message });
    res.json({ order: r.order, why: r.why, flags: r.flags });
  } catch (err) {
    viralError(err, res, '지시서 짜기');
  }
});

/** 지시서 PDF(AI 0 · 판정 다시 · 번호 = Team 이 정한 값) → application/pdf 바이트 */
teamBridgeInternalRoutes.post('/v1/viral/pdf', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  if (!party) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    const r = await viralPdfFor(await produceAccount(party.companyId, party.requester), req.body, {
      orderNo: String(req.body?.meta?.orderNo ?? ''), marketerName: String(req.body?.meta?.marketerName ?? ''), replyToNuri: true,
    });
    if (!r.ok) return res.status(r.status).json({ error: r.code, message: r.message, ...(r.flags ? { flags: r.flags } : {}) });
    res.type('application/pdf').send(r.pdf);
  } catch (err) {
    viralError(err, res, '지시서 PDF');
  }
});

/** 켜진 업체(주소 0) · 메일 준비 · 의뢰 꼴(Team 화면이 같은 표를 쓴다) */
teamBridgeInternalRoutes.get('/v1/viral/partners', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  try {
    const partners = (await listViralPartners(true)).map((p) => ({ id: p.id, name: p.name }));
    res.json({ mailReady: isNuriMailReady(), partners, form: viralFormOf() });
  } catch (err) {
    viralError(err, res, '바이럴 업체', 'viral_partners');
  }
});

/** 그 회사에 연결된 회신(link_seq 차례 · 20건) */
teamBridgeInternalRoutes.get('/v1/viral/inbox', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const companyId = String(req.query.companyId ?? '').toLowerCase();
  const after = parseQueryInt(req.query.after, { fallback: 0, min: 1, max: Number.MAX_SAFE_INTEGER });   // 연결 차례 커서(없음 · 꼴 깨짐 = 처음부터 · Team 은 회신 id 로 거른다)
  if (!UUID_RE.test(companyId)) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    res.json({ items: await viralInboxFor(companyId, after) });
  } catch (err) {
    viralError(err, res, '업체 회신');
  }
});

/** 미연결 회신(회사 칸 0 · 운영 관리자 화면) */
teamBridgeInternalRoutes.get('/v1/viral/inbox/unlinked', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  try {
    res.json({ items: await viralUnlinked() });
  } catch (err) {
    viralError(err, res, '미연결 회신');
  }
});

/** 회신 첨부(kept 만 · 연결된 회신 = 그 회사 · 미연결 = unlinked=true) */
teamBridgeInternalRoutes.get('/v1/viral/inbox/:id/file/:n', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const id = String(req.params.id ?? '').toLowerCase();
  const n = Number(req.params.n);
  const companyId = String(req.query.companyId ?? '').toLowerCase();
  const fromUnlinked = req.query.unlinked === 'true';
  if (!UUID_RE.test(id) || !Number.isInteger(n) || n < 0 || (fromUnlinked === UUID_RE.test(companyId))) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    const f = await viralInboxFile(id, n, fromUnlinked ? { unlinked: true } : { companyId });
    if (!f) return res.status(404).json({ error: 'NOT_FOUND', message: '첨부를 찾지 못했어요.' });
    res.type(f.mime).sendFile(f.abs);
  } catch (err) {
    viralError(err, res, '회신 첨부');
  }
});

/** 미연결 회신을 그 회사 · 그 보내기에 붙임(D-4 · 같은 몸 다시 = 같은 결과) */
teamBridgeInternalRoutes.post('/v1/viral/inbox/:id/link', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const id = String(req.params.id ?? '').toLowerCase();
  const companyId = String(req.body?.companyId ?? '').toLowerCase();
  const token = String(req.body?.attemptToken ?? '').toLowerCase();
  if (!UUID_RE.test(id) || !UUID_RE.test(companyId) || !UUID_RE.test(token)) return res.status(400).json({ error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' });
  try {
    res.json(await viralLinkDoor(id, companyId, token));
  } catch (err) {
    viralError(err, res, '회신 붙이기');
  }
});

// ── ★ 2026-12-03 비용 · 발신번호 문(설계서 team-hanjullo docs/design.md §25-5 H3 · H3b · H4 · §25-6) · 판정 = 라우트가 등록한 줄 그대로(CT utils/team-funds-sender.ts) ──
//   계정 = produceAccount(Team 켠 회사 · 요청한 팀원 · 없으면 회사 관리자) · 답 = { error: 코드, message } 또는 고른 칸.

const BAD_INPUT = { error: 'BAD_INPUT', message: '요청 꼴이 맞지 않아요.' };
const sendDoor = (res: Response, r: DoorReply) => res.status(r.status).json(r.body);

teamBridgeInternalRoutes.post('/v1/deposit-request', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  if (!party) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await depositRequestDoor(await produceAccount(party.companyId, party.requester), req.body));
  } catch (err) {
    produceError(err, res, '입금 요청', 'deposit_requests');
  }
});

teamBridgeInternalRoutes.post('/v1/deposit-request/:id/explanation', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  if (!party) return res.status(400).json(BAD_INPUT);
  const id = String(req.params.id).toLowerCase();
  if (!UUID_RE.test(id)) return res.status(404).json({ error: 'NOT_FOUND', message: '소명할 수 있는 요청이 아닙니다.' });
  try {
    sendDoor(res, await depositExplainDoor(await produceAccount(party.companyId, party.requester), id, req.body?.note));
  } catch (err) {
    produceError(err, res, '소명', 'deposit_requests');
  }
});

teamBridgeInternalRoutes.get('/v1/sender/list', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  if (!party) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await senderListDoor(await produceAccount(party.companyId, party.requester)));
  } catch (err) {
    produceError(err, res, '발신번호 목록', 'sender_registrations');
  }
});

/** 서류를 싣는 두 문 — 회사 · 요청자 = 주소 물음(몸은 라우트의 multer 칸이 읽는다) */
for (const [path, kind] of [['/v1/sender/managers', 'manager'], ['/v1/sender/register', 'register']] as const) {
  teamBridgeInternalRoutes.post(path, async (req: Request, res: Response) => {
    if (!bridgeDoorOk(req, res)) return;
    const party = readParty(req.query);
    if (!party) return res.status(400).json(BAD_INPUT);
    try {
      sendDoor(res, await senderUploadDoor(kind, await produceAccount(party.companyId, party.requester), req));
    } catch (err) {
      produceError(err, res, '발신번호 서류', 'sender_registrations');
    }
  });
}

teamBridgeInternalRoutes.post('/v1/sender/owner-verify/:step', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const step = req.params.step;
  if (!party || (step !== 'start' && step !== 'complete')) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await ownerVerifyDoor(step, await produceAccount(party.companyId, party.requester), req.body));
  } catch (err) {
    produceError(err, res, '명의자 본인인증', 'sender_owner_verifications');
  }
});

// ── ★ 2026-12-03 안내 문자 · 결과 · 청구 읽기 문(설계서 team-hanjullo docs/design.md §25-5 C1 · C3 · D5 · H1 · §25-6) ──
//   판정 = CT utils/team-notice.ts · team-results.ts · team-billing.ts · 읽기 문 셋 = Team 켠 회사만(꺼짐 403 TEAM_BRIDGE_OFF)

teamBridgeInternalRoutes.post('/v1/notice', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  try {
    const r = await sendTeamNotice(req.body);
    res.status(r.status).json(r.body);
  } catch (err) {
    if (handleDbMigrationError(err, res, 'team_notice_sends')) return;
    console.error('[team-bridge] 안내 문자 실패', err);
    res.status(500).json({ error: 'internal', message: '한줄로AI 에서 처리하지 못했어요.' });
  }
});

/** 읽기 문 셋의 회사 판정 — 꼴 밖 400 · Team 꺼짐 403 · 맞으면 회사 id */
async function readCompany(raw: unknown, res: Response): Promise<string | null> {
  const companyId = String(raw ?? '').toLowerCase();
  if (!UUID_RE.test(companyId)) { res.status(400).json(BAD_INPUT); return null; }
  if (!(await isTeamBridgeEnabled(companyId))) { res.status(403).json({ error: 'TEAM_BRIDGE_OFF', message: '이 업체는 Team 한줄로 연결이 꺼져 있어요.' }); return null; }
  return companyId;
}

teamBridgeInternalRoutes.get('/v1/campaigns', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const since = new Date(String(req.query.since ?? ''));
  if (typeof req.query.since !== 'string' || Number.isNaN(since.getTime())) return res.status(400).json(BAD_INPUT);
  try {
    const companyId = await readCompany(req.query.companyId, res);
    if (!companyId) return;
    const floor = new Date(Date.now() - TEAM_RESULTS_SINCE_DAYS * 86_400_000);
    res.json({ items: await campaignsFor(companyId, since < floor ? floor : since) });
  } catch (err) {
    produceError(err, res, '캠페인 목록', 'email_campaigns · team_proxy_grants');   // 이 문이 읽는 새 칸 = email_campaigns.send_base_at(C172-DDL-2) · team_proxy_grants(C173-DDL-1 · 대신 작업 표지)
  }
});

teamBridgeInternalRoutes.post('/v1/results', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const refs = req.body?.refs;
  const refOk = (r: any) => r && TEAM_REF_TYPES.includes(r.type) && typeof r.id === 'string' && r.id.length > 0 && r.id.length <= 64;
  if (!Array.isArray(refs) || refs.length > TEAM_RESULT_REFS_MAX || !refs.every(refOk)) return res.status(400).json(BAD_INPUT);
  try {
    const companyId = await readCompany(req.body?.companyId, res);
    if (!companyId) return;
    res.json({ items: await resultsFor(companyId, refs) });
  } catch (err) {
    produceError(err, res, '결과', 'campaigns');
  }
});

// ★ 2027-01-02 T28 Team 을 쓰기 전에 보낸 것(끝난 문자 · 카카오만 · 읽기) — 찾는 말이 주소줄 · 접속 기록에 남지 않게 몸으로 받는다
teamBridgeInternalRoutes.post('/v1/past', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const b = req.body ?? {};
  const day = (v: unknown): Date | null | undefined => (v === undefined || v === null ? null : typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : undefined);
  const [before, from, to] = [day(b.before), day(b.from), day(b.to)];
  const words = b.words ?? [];
  const cur = b.cursor === undefined || b.cursor === null ? null : /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)\|([0-9a-f-]{36})$/.exec(String(b.cursor));
  if (!before || from === undefined || to === undefined || !Array.isArray(words) || words.length > 10 || !words.every((w: unknown) => typeof w === 'string' && w.length <= 50) || (b.cursor && (!cur || !UUID_RE.test(cur[2])))) return res.status(400).json(BAD_INPUT);
  try {
    const companyId = await readCompany(b.companyId, res);
    if (!companyId) return;
    res.json(await pastFor(companyId, { before, from, to, words, cursor: cur ? { at: cur[1], id: cur[2] } : null }));
  } catch (err) {
    produceError(err, res, '지난 발송', 'campaigns');
  }
});

teamBridgeInternalRoutes.get('/v1/billing', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  if (!isTeamBillingMonth(req.query.month)) return res.status(400).json(BAD_INPUT);
  try {
    const companyId = await readCompany(req.query.companyId, res);
    if (!companyId) return;
    res.json(await billingFor(companyId, req.query.month));
  } catch (err) {
    produceError(err, res, '청구', 'billings');
  }
});

// ★ 2026-12-07 §26-10 0-1 마루 회의 자료(진단 집계 · 만들기 문) · 처리 = CT utils/team-plan.ts · 읽기만 · 차감 0
teamBridgeInternalRoutes.get('/v1/plan/context', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  if (!party) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await planContextFor(await produceAccount(party.companyId, party.requester)));
  } catch (err) {
    produceError(err, res, '회의 자료');
  }
});

// ── ★ 2026-12-06 메시징 다리 문(설계서 team-hanjullo docs/design.md §26-2 · §26-3) · 실행 = CT utils/team-act.ts(시도 원장 runAttempt) · 읽기 = team-msg-reads · team-msg-context · team-copy-measure ──
//   계정 = produceAccount(Team 켠 회사 · 요청한 팀원 · 없으면 회사 관리자) · 실행 답 = 만들기 문과 같은 시도 답 · 읽기 답 = 처리 함수 상태 · 몸.

/** 실행 문 하나(JSON 종류 열하나) — 같은 토큰 = 문보다 먼저 그 시도 줄로 답 */
teamBridgeInternalRoutes.post('/v1/act', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const kind = req.body?.kind;
  const token = String(req.body?.attemptToken ?? '').toLowerCase();
  if (!party || !isActKind(kind) || kind === 'agency_submit' || kind === 'dm_winners' || !UUID_RE.test(token)) return res.status(400).json(BAD_INPUT);
  try {
    const prior = await priorAnswer(party.companyId, kind, token, party.requester);
    if (prior) return res.json(prior);
    const user = await produceAccount(party.companyId, party.requester);
    res.json(await runAttempt(user, kind, token, req.body?.input ?? {}, actEngine));
  } catch (err) {
    produceError(err, res, '실행');
  }
});

/** 대행 접수 두 문 — 회사 · 요청자 · 토큰 = 주소 물음(몸 = 처리 함수의 multer 칸이 읽는다 · 발신번호 서류 문과 같은 꼴) */
teamBridgeInternalRoutes.post('/v1/agency/preview', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  if (!party) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await agencyPreview(await produceAccount(party.companyId, party.requester), req));
  } catch (err) {
    produceError(err, res, '대행 미리보기', 'agency_send_requests');
  }
});

teamBridgeInternalRoutes.post('/v1/agency/submit', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  const token = String(req.query.attemptToken ?? '').toLowerCase();
  if (!party || !UUID_RE.test(token)) return res.status(400).json(BAD_INPUT);
  try {
    const prior = await priorAnswer(party.companyId, 'agency_submit', token, party.requester);
    if (prior) return res.json(prior);
    const user = await produceAccount(party.companyId, party.requester);
    res.json(await runAttempt(user, 'agency_submit', token, { req }, actEngine));
  } catch (err) {
    produceError(err, res, '대행 접수');
  }
});

/** 대행 원장 읽기(POST = 끝나지 않은 id 목록이 주소에 다 안 들어감) */
teamBridgeInternalRoutes.post('/v1/agency/list', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const b = req.body ?? {};
  const ids = (v: unknown) => (Array.isArray(v) && v.length <= AGENCY_IDS_MAX && v.every((x) => typeof x === 'string') ? (v as string[]) : null);
  const openRequestIds = ids(b.openRequestIds ?? []);
  const openMailIds = ids(b.openMailIds ?? []);
  if (!openRequestIds || !openMailIds) return res.status(400).json(BAD_INPUT);
  try {
    const companyId = await readCompany(b.companyId, res);
    if (!companyId) return;
    res.json({ success: true, ...(await agencyList(companyId, { requestsAfter: b.requestsAfter ?? null, mailsAfter: b.mailsAfter ?? null, openRequestIds, openMailIds })) });
  } catch (err) {
    produceError(err, res, '대행 원장', 'agency_send_requests · agency_send_email_intake');
  }
});

teamBridgeInternalRoutes.post('/v1/msg/context', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  if (!party) return res.status(400).json(BAD_INPUT);
  try {
    res.json({ success: true, ...(await msgContext(await produceAccount(party.companyId, party.requester))) });
  } catch (err) {
    produceError(err, res, '메시징 자료');
  }
});

/** 판 옆 점검 — 글 칸 하나 상한(가장 긴 입구 = 근거 글) */
const MEASURE_TEXT_MAX = 20_000;
teamBridgeInternalRoutes.post('/v1/copy/measure', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const m = req.body?.measure ?? {};
  const text = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.length <= MEASURE_TEXT_MAX);
  const fields = ['body', 'subject', 'templateText', 'ground', 'triggerEvent', 'readText', 'engineText'] as const;
  if (!party || !MEASURE_PATHS.includes(m.path) || !MEASURE_CHANNELS.includes(m.channel) || !measurePairOk(m.path, m.channel) || typeof m.isAd !== 'boolean' || !fields.every((k) => text(m[k]))) {
    return res.status(400).json(BAD_INPUT);
  }
  try {
    const user = await produceAccount(party.companyId, party.requester);
    res.json({ success: true, ...(await measureCopy(user, m)) });
  } catch (err) {
    produceError(err, res, '판 점검');
  }
});

teamBridgeInternalRoutes.post('/v1/journey/parse', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const sentence = req.body?.sentence;
  if (!party || typeof sentence !== 'string' || !sentence.trim() || sentence.length > MEASURE_TEXT_MAX) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await journeyParse(await produceAccount(party.companyId, party.requester), sentence));
  } catch (err) {
    produceError(err, res, '여정 문장 읽기');
  }
});

teamBridgeInternalRoutes.get('/v1/journey/read', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  const journeyId = String(req.query.journeyId ?? '').toLowerCase();
  if (!party || !UUID_RE.test(journeyId)) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await journeyRead(await produceAccount(party.companyId, party.requester), journeyId));
  } catch (err) {
    produceError(err, res, '여정 판 읽기', 'journeys');
  }
});

teamBridgeInternalRoutes.post('/v1/auto/approval-preview', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const operatorId = String(req.body?.operatorId ?? '').toLowerCase();
  if (!party || !UUID_RE.test(operatorId)) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await autoApproval(await produceAccount(party.companyId, party.requester), operatorId));
  } catch (err) {
    produceError(err, res, '승인 창 열기', 'team_auto_previews');
  }
});

teamBridgeInternalRoutes.get('/v1/kakao/templates', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  if (!party) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await kakaoTemplates(await produceAccount(party.companyId, party.requester)));
  } catch (err) {
    produceError(err, res, '알림톡 템플릿 목록', 'kakao_templates');
  }
});

// ── ★ 2026-12-06 다솜(모바일DM) 다리 문(설계서 team-hanjullo docs/design.md §26-4 0-2) · 읽기 = CT utils/team-dm-context.ts · 실행 = /v1/act(dm_template · dm_frame) · 명단 파일 = /v1/dm/winners ──
teamBridgeInternalRoutes.get('/v1/dm/templates', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  if (!party) return res.status(400).json(BAD_INPUT);
  try {
    // ★ §26-5 0-1 channel=email = 같은 등록부의 메일 판(문 = 메일 문 · CT utils/team-email-context.ts)
    const user = await produceAccount(party.companyId, party.requester);
    sendDoor(res, req.query.channel === 'email' ? await emailTemplatesRead(user) : await dmTemplatesRead(user));
  } catch (err) {
    produceError(err, res, 'DM 템플릿 목록');
  }
});

// ★ §26-5 0-1 서윤 메일 준비(회사 메일 연결 · 보내는 이름 · 받을 수 있는 고객 수 · 주소 · 명단 0)
teamBridgeInternalRoutes.get('/v1/email/context', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  if (!party) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await emailContextRead(await produceAccount(party.companyId, party.requester)));
  } catch (err) {
    produceError(err, res, '메일 준비');
  }
});

// ★ §26-6 0-1 하람(SNS) 읽기 문 둘 · 처리 = CT utils/team-sns.ts(문 = produceDoor 'sns' 먼저) · 쓰기 = /v1/act(sns_publish · sns_voice · sns_tagset)
teamBridgeInternalRoutes.get('/v1/sns/context', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  if (!party) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await snsContextRead(await produceAccount(party.companyId, party.requester)));
  } catch (err) {
    produceError(err, res, 'SNS 자료', 'sns_accounts');
  }
});

teamBridgeInternalRoutes.post('/v1/sns/published', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  if (!party) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await snsPublishedRead(await produceAccount(party.companyId, party.requester), req.body?.key, req.body?.channels));
  } catch (err) {
    produceError(err, res, 'SNS 게시 상태', 'sns_posts');
  }
});

// ★ 1221 C199 다솜 행사 페이지 한 줄 읽기(추천 셋 + 미리보기 · 쓰기 0 · 만들기 = Team 열기 링크) · 처리 = CT utils/team-event-page.ts
teamBridgeInternalRoutes.post('/v1/event-page/read-line', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const line = req.body?.line;
  if (!party || typeof line !== 'string' || !line.trim() || line.length > 300) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await epLineRead(await produceAccount(party.companyId, party.requester), line, req.body?.biz));
  } catch (err) {
    produceError(err, res, '행사 페이지 한 줄 읽기');
  }
});

teamBridgeInternalRoutes.get('/v1/dm/templates/preview', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  const key = String(req.query.key ?? '');
  const age = req.query.age === 'senior' ? 'senior' : 'base';
  if (!party || !key || key.length > 80) return res.status(400).json(BAD_INPUT);
  try {
    const user = await produceAccount(party.companyId, party.requester);
    sendDoor(res, req.query.channel === 'email' ? await emailPreviewRead(user, { key, age }) : await dmPreviewRead(user, { key, age }));
  } catch (err) {
    produceError(err, res, 'DM 템플릿 미리보기');
  }
});

teamBridgeInternalRoutes.post('/v1/dm/page', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  const url = req.body?.url;
  if (!party || typeof url !== 'string' || !url.trim() || url.length > 2000) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await dmPageRead(await produceAccount(party.companyId, party.requester), url, req.body?.channel === 'email' ? 'email' : 'dm'));
  } catch (err) {
    produceError(err, res, '상품 주소 읽기');
  }
});

teamBridgeInternalRoutes.get('/v1/dm/frame', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  const viewer = req.query.viewer;
  if (!party || (viewer !== 'marketer' && viewer !== 'agent')) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await dmFrameRead(await produceAccount(party.companyId, party.requester), viewer, req.query.channel === 'email' ? 'email' : 'dm'));
  } catch (err) {
    produceError(err, res, '머리 · 꼬리 회사 정보');
  }
});

teamBridgeInternalRoutes.get('/v1/mall/search', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  const provider = String(req.query.provider ?? '');
  const q = String(req.query.q ?? '');
  const limit = parseQueryInt(req.query.limit, { fallback: null, min: 1, max: 100 });   // 없음 · 꼴 밖 = 기본 건수
  if (!party || !/^[a-z0-9_-]{1,30}$/.test(provider) || q.length > 200) return res.status(400).json(BAD_INPUT);
  try {
    sendDoor(res, await mallSearchRead(await produceAccount(party.companyId, party.requester), { provider, q, limit: limit ?? undefined }, req.query.channel === 'email' ? 'email' : 'dm'));
  } catch (err) {
    produceError(err, res, '몰 상품 검색');
  }
});

teamBridgeInternalRoutes.post('/v1/dm/quote', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.body);
  if (!party || typeof req.body?.key !== 'string') return res.status(400).json(BAD_INPUT);
  try {
    const user = await produceAccount(party.companyId, party.requester);
    const q = { key: req.body.key, input: req.body.input ?? {}, stage: req.body.stage };
    sendDoor(res, req.body.channel === 'email' ? await emailQuoteRead(user, q) : await dmQuoteRead(user, q));
  } catch (err) {
    produceError(err, res, 'DM 템플릿 견적');
  }
});

/** 당첨자 명단 = 주소 물음(회사 · 요청자 · 토큰 · DM) · 몸 = 처리 함수 줄의 multer 가 읽는다 · Team 저장 0 */
teamBridgeInternalRoutes.post('/v1/dm/winners', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const party = readParty(req.query);
  const token = String(req.query.attemptToken ?? '').toLowerCase();
  const dmId = String(req.query.dmId ?? '').toLowerCase();
  if (!party || !UUID_RE.test(token) || !UUID_RE.test(dmId)) return res.status(400).json(BAD_INPUT);
  try {
    const prior = await priorAnswer(party.companyId, 'dm_winners', token, party.requester);
    if (prior) return res.json(prior);
    const user = await produceAccount(party.companyId, party.requester);
    res.json(await runAttempt(user, 'dm_winners', token, { req, dmId }, actEngine));
  } catch (err) {
    produceError(err, res, '당첨자 명단');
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

// ── ★ 2026-12-03 대리 접속 문(설계서 team-hanjullo docs/design.md §25-5 B2 · B7 · B8 · B9 · §25-6) · 판정 = CT utils/team-proxy.ts ──
//   답 = 고른 칸 · 실패 = { error: 코드, message }(다리 공통 꼴).

function proxyDoorError(err: unknown, res: Response, what: string): void {
  if (err instanceof ProxyRefusal) { res.status(err.status).json({ error: err.code, message: err.message }); return; }
  if (isMissingSchemaError(err)) { res.status(503).json({ error: 'DB_MIGRATION_PENDING', code: 'DB_MIGRATION_PENDING', message: `DB 마이그레이션 필요: ${PROXY_DDL_HINT} 생성 요청` }); return; }
  console.error(`[team-bridge] 대리 ${what} 실패`, err);
  res.status(500).json({ error: 'internal', message: '한줄로AI 에서 처리하지 못했어요.' });
}

const PROXY_TEXT_MAX = 20_000;
const isoOrNull = (v: unknown): string | null | undefined =>
  v === null ? null : typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : undefined;

/** 열기 몸 꼴 — 꼴 밖 = null(관리자 계정은 라우트가 찾음) */
function readOpenBody(b: any): Omit<OpenGrantInput, 'adminUserId'> | null {
  const s = (v: unknown, max: number, min = 1) => (typeof v === 'string' && v.length >= min && v.length <= max ? v : null);
  const companyId = String(b?.companyId ?? '').toLowerCase();
  const staffId = String(b?.staffId ?? '').toLowerCase();
  const versionId = String(b?.versionId ?? '').toLowerCase();
  const c = b?.confirmed;
  const staffName = s(typeof b?.staffName === 'string' ? b.staffName.trim() : null, 40);
  const channel = typeof b?.channel === 'string' && /^[a-z_]{1,20}$/.test(b.channel) ? b.channel : null;
  const text = s(c?.text, PROXY_TEXT_MAX, 0);
  const noSubject = c?.subject === null || c?.subject === undefined;
  const subject = noSubject ? null : s(c.subject, 2000, 0);
  const title = s(c?.title, 200, 0);
  const imageCount = Number.isInteger(c?.imageCount) && c.imageCount >= 0 && c.imageCount <= 20 ? (c.imageCount as number) : null;
  const recipients = c?.recipients === null ? null : Number.isInteger(c?.recipients) && c.recipients >= 0 ? (c.recipients as number) : undefined;
  const sendAt = isoOrNull(c?.sendAt);
  const expiresAt = isoOrNull(b?.expiresAt);
  const staffIp = normalizeIp(typeof b?.staffIp === 'string' ? b.staffIp : null);
  const grantId = String(b?.grantId ?? '').toLowerCase();
  if (![grantId, companyId, staffId, versionId].every((x) => UUID_RE.test(x)) || !staffName || !channel || text === null
    || (!noSubject && subject === null) || title === null || imageCount === null || recipients === undefined
    || sendAt === undefined || !expiresAt || !staffIp) return null;
  return { grantId, companyId, staffId, staffName, versionId, channel, confirmed: { text, subject, imageCount, sendAt, recipients, title }, expiresAt, staffIp };
}

teamBridgeInternalRoutes.post('/v1/proxy/open', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const input = readOpenBody(req.body);
  if (!input) return res.status(400).json(BAD_INPUT);
  try {
    // Team 연결 꺼짐 = openGrant 가 잠금 안에서 거절(TEAM_BRIDGE_OFF · 켜짐 판정과 허가 만들기 사이 끄기를 막는다)
    const admin = await produceUser(input.companyId, null);
    if (!admin) return res.status(409).json({ error: 'NO_ADMIN', message: '한줄로AI 업체 관리자 계정이 없어요.' });
    res.status(201).json(await openGrant({ ...input, adminUserId: admin.userId }));
  } catch (err) {
    proxyDoorError(err, res, '열기');
  }
});

/** 허가 문 셋의 몸 꼴 — 회사 · 허가 id */
function readGrantRef(raw: any): { companyId: string; grantId: string } | null {
  const companyId = String(raw?.companyId ?? '').toLowerCase();
  const grantId = String(raw?.grantId ?? '').toLowerCase();
  return UUID_RE.test(companyId) && UUID_RE.test(grantId) ? { companyId, grantId } : null;
}

teamBridgeInternalRoutes.post('/v1/proxy/extend', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const ref = readGrantRef(req.body);
  if (!ref) return res.status(400).json(BAD_INPUT);
  try {
    res.json(await extendGrant(ref.companyId, ref.grantId));
  } catch (err) {
    proxyDoorError(err, res, '연장');
  }
});

teamBridgeInternalRoutes.post('/v1/proxy/close', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const ref = readGrantRef(req.body);
  if (!ref) return res.status(400).json(BAD_INPUT);
  try {
    res.json({ closed: await closeGrant(ref.companyId, ref.grantId, 'closed') });
  } catch (err) {
    proxyDoorError(err, res, '닫기');
  }
});

/** 상태(Team 사후 대조 일꾼 B9) — 허가 줄 + 이 허가가 기록한 발송 참조의 목록 줄만 */
teamBridgeInternalRoutes.get('/v1/proxy/:grantId/state', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const ref = readGrantRef({ companyId: req.query.companyId, grantId: req.params.grantId });
  if (!ref) return res.status(400).json(BAD_INPUT);
  try {
    const st = await grantState(ref.companyId, ref.grantId);
    if (!st) return res.status(404).json({ error: 'NOT_FOUND', message: '대신 작업을 찾지 못했어요.' });
    const sends = await campaignItemsFor(ref.companyId, st.sends.filter((x) => x.refType === 'campaign').map((x) => x.ref));
    // 넘어온 소재(C1-2) = Team B5 「넘어온 소재」 목록 · 그림은 assets 문으로 하나씩(Team 꺼짐 = 목록 비움 · 그림 문도 거절)
    const assets = st.teamOn ? (await itemsOf(st.id, 'asset')).map((x) => ({ itemId: x.id, createdAt: x.createdAt })) : [];
    // 받은 명단(Team 멱등 키 있는 줄만) — 답을 잃은 넘기기를 Team 이 이 목록으로 기록한다(2R)
    const dbfiles = (await itemsOf(st.id, 'dbfile')).filter((x) => x.sourceKey).map((x) => ({ itemId: x.id, key: x.sourceKey, createdAt: x.createdAt }));
    res.json({
      grantId: st.id, versionId: st.versionId, channel: st.channel, openedAt: st.openedAt, expiresAt: st.expiresAt,
      extended: st.extended, entered: st.entered, sendState: st.sendState, closedAt: st.closedAt, closedReason: st.closedReason,
      sendRefs: st.sends, sends, assets, dbfiles, asOf: st.asOf,
    });
  } catch (err) {
    proxyDoorError(err, res, '상태');
  }
});

/** 직원이 한줄로AI 에서 올린 소재(C1-2)의 그림 — Team 이 「시안으로 올리기」에 싣는다(5MB 꼴 = fitTeamImage) */
teamBridgeInternalRoutes.get('/v1/proxy/:grantId/assets/:itemId', async (req: Request, res: Response) => {
  if (!bridgeDoorOk(req, res)) return;
  const ref = readGrantRef({ companyId: req.query.companyId, grantId: req.params.grantId });
  const itemId = String(req.params.itemId).toLowerCase();
  if (!ref || !UUID_RE.test(itemId)) return res.status(400).json(BAD_INPUT);
  try {
    const st = await grantState(ref.companyId, ref.grantId);
    if (st && !st.teamOn) return res.status(403).json({ error: 'TEAM_BRIDGE_OFF', message: '이 업체는 Team 한줄로 연결이 꺼져 있어요.' });
    const item = st ? (await itemsOf(ref.grantId, 'asset')).find((x) => x.id === itemId) : undefined;
    const asset = item ? await getAsset(ref.companyId, item.ref) : null;
    const body = asset ? await posterBody(ref.companyId, { url: asset.url }) : null;
    if (!body) return res.status(404).json({ error: 'NOT_FOUND', message: '소재를 찾지 못했어요.' });
    res.json({ mime: body.mime, base64: body.buffer.toString('base64'), filename: asset?.filename ?? null });
  } catch (err) {
    proxyDoorError(err, res, '소재');
  }
});

/** 명단 넘기기 멱등 키 꼴 = Team 대신 작업 id:명단 id(없음 = null · 옛 Team) · 꼴 밖 = undefined(400) */
const HANDOFF_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const handoffKeyOf = (v: unknown): string | null | undefined =>
  v === undefined ? null : typeof v === 'string' && HANDOFF_KEY_RE.test(v.toLowerCase()) ? v.toLowerCase() : undefined;

/** 명단 넘기기(B8) — Team 이 복호화한 명단 파일 · 회사 · 허가 · 멱등 키 = 주소 물음 · 10MB · 꼴 = /parse 와 같음 */
const proxyDbfileUpload = multer({ storage: uploadDiskStorage, limits: { fileSize: 10 * 1024 * 1024, files: 1 }, fileFilter: uploadFileFilter });
teamBridgeInternalRoutes.post('/v1/proxy/dbfile', (req: Request, res: Response, next) => {
  if (!bridgeDoorOk(req, res)) return;
  if (!readGrantRef(req.query) || handoffKeyOf(req.query.key) === undefined) return res.status(400).json(BAD_INPUT);
  proxyDbfileUpload.single('file')(req, res, (err: any) => {
    if (err) return res.status(400).json({ error: 'BAD_INPUT', message: uploadErrorText(err, { fileSize: 10 * 1024 * 1024, files: 1 }) });
    next();
  });
}, async (req: Request, res: Response) => {
  const ref = readGrantRef(req.query)!;
  const key = handoffKeyOf(req.query.key) ?? null;
  if (!req.file) return res.status(400).json({ error: 'BAD_INPUT', message: '파일이 없습니다.' });
  // 꼴 거절 · 허가 거절로 끝나면 올라온 파일을 남기지 않는다(맨 위 임시 = 1시간 정리 전이라도 · 보관 = 24시간 전이라도)
  // 그 밖 오류(줄을 적었는지 모름) = 보관 파일을 남긴다(적혔으면 그 줄이 가리킴 · 아니면 24시간 정리)
  const tmp = req.file.path;
  let kept: string | null = null;
  try {
    const parsed = await parseUploadedFile(tmp, false);
    if (parsed.status !== 200) {
      fs.rmSync(tmp, { force: true });
      return res.status(parsed.status).json({ error: 'BAD_INPUT', message: String(parsed.body?.error ?? '파일 꼴이 맞지 않아요.') });
    }
    // 키가 있으면 이름 = 허가 · 키로 고정(다시 넘김 = 같은 이름에 덮어씀 = 앞 줄이 가리키는 파일)
    kept = keepHandoffFile(tmp, key ? `${ref.grantId.toLowerCase()}:${key}` : null);
    // Team 연결 꺼짐 · 허가 닫힘 = addItem 이 잠금 안에서 거절(TEAM_BRIDGE_OFF · PROXY_ENDED) · 같은 키 다시 보냄 = 앞 줄 그대로(같은 파일 이름)
    const { itemId } = await addItem(ref.companyId, ref.grantId, 'dbfile', kept, key);
    res.status(201).json({ itemId, totalRows: parsed.body.totalRows });
  } catch (err) {
    if (!kept) fs.rmSync(tmp, { force: true });
    else if (err instanceof ProxyRefusal) dropHandoffFile(kept);
    proxyDoorError(err, res, '명단');
  }
});

export const teamBridgeAdminRoutes = Router();
teamBridgeAdminRoutes.use(authenticate, requireSuperAdmin);

teamBridgeAdminRoutes.get('/companies', async (_req: Request, res: Response) => {
  try {
    // ★ 2026-12-03 teamOnlyIds = hanjul.ai 로그인을 막은 회사(Team 으로만 · #44 사용 형태 표시)
    res.json({ companyIds: await listTeamEnabledIds(), teamOnlyIds: await listTeamOnlyIds() });
  } catch (err) {
    if (handleDbMigrationError(err, res, 'team_bridge_companies')) return;
    console.error('[team-bridge] 켠 회사 읽기 실패', err);
    res.status(500).json({ error: 'Team 연동 상태를 읽지 못했습니다.' });
  }
});

teamBridgeAdminRoutes.put('/companies/:id', requireUuidId, async (req: Request, res: Response) => {
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'enabled 값이 필요합니다.' });
  try {
    // 끄기 = 같은 잠금 안에서 그 회사 열린 대리 허가 · 세션도 닫는다(utils/team-proxy.switchTeamBridge)
    const enabled = await switchTeamBridge(req.params.id, req.body.enabled, req.user?.userId ?? null);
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

/** ★ 2026-12-03 hanjul.ai 로그인 칸(#34 · false = Team 으로만 로그인) — 다리 줄이 있는 회사만 */
teamBridgeAdminRoutes.put('/companies/:id/hanjul-web', requireUuidId, async (req: Request, res: Response) => {
  if (typeof req.body?.hanjulWeb !== 'boolean') return res.status(400).json({ error: 'hanjulWeb 값이 필요합니다.' });
  try {
    const hanjulWeb = await setHanjulWeb(req.params.id, req.body.hanjulWeb, req.user?.userId ?? null);
    if (hanjulWeb === null) return res.status(404).json({ error: 'Team 연동을 한 번도 켜지 않은 회사입니다.' });
    await recordAuditLog({
      actorUserId: req.user?.userId ?? null,
      action: 'team_bridge_hanjul_web',
      targetType: 'company',
      targetId: req.params.id,
      details: { hanjulWeb },
      req,
    });
    res.json({ ok: true, hanjulWeb });
  } catch (err) {
    if (handleDbMigrationError(err, res, 'team_bridge_companies')) return;
    console.error('[team-bridge] 로그인 칸 실패', err);
    res.status(500).json({ error: 'hanjul.ai 로그인 설정을 바꾸지 못했습니다.' });
  }
});
