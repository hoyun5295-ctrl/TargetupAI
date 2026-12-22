/**
 * ★ 2026-12-21 C199 행사 페이지 스튜디오 라우트 · /api/event-pages(설계서 docs/2026-12-21-c199-event-page-studio-design.md §7-2)
 *   판정 · 그리기 · 받기 = CT utils/event-page/*(Team 다리가 같은 함수) · 라우트 = 꼴 받기 + 답만.
 *   GET  /assets/:name · /media/:token(인증 앞 · 예시 자산 · 내 영상 2시간 서명 주소)
 *   GET  /catalog · POST /read-line · POST / · GET / · GET|PUT /:id · POST /upload-image · POST /:id/export · POST /:id/verify-live
 *   Team 다리 = 한 줄 읽기만(eventPageHandlers.readLine) · 만들기 = Team 열기 링크(?tpl= · &line=)로 연 사람 계정에서(페이지 주인 = 연 사람)
 * 머리 = 인증 · 회사 · 요금제 mobile_dm · 행 = 관리자 회사 전체 · 담당자 자기 것.
 */
import path from 'path';
import fs from 'fs';
import { createHash } from 'crypto';
import axios from 'axios';
import { Router, Response } from 'express';
import { authenticate } from '../middlewares/auth';
import { requirePlanFeature, aiZonePlanBlocked, isPlanControlRequest } from '../utils/plan-guard';
import { resolveOwnerScope, canAccessOwnedRow } from '../utils/owner-scope';
import { handleDbMigrationError } from '../utils/db-migration-error';
import { respondUserError } from '../utils/http-error';
import { InsufficientCreditError, checkCredit } from '../utils/ai-credit';
import { getCreditCost } from '../utils/ai-credit-calc';
import { handleDmImageUpload } from '../utils/dm/dm-image-upload';
import { dmShortUrlOf } from '../utils/dm/dm-publish-core';
import { listMallProviders } from '../utils/mall-providers';
import { listMallAutoOriginsOf } from '../utils/mall-origins';
import { resolveIntegrationActor } from '../utils/integration-scope';
import { assertOutboundUrl, OUTBOUND_AXIOS_GUARD } from '../utils/outbound-guard';
import { tryAcquireInflight, releaseInflight, takeDailyQuota } from '../utils/inflight-lock';
import { videoJobFile } from '../utils/video-cf-jobs';
import {
  EP_ASSET_DIR, EP_BLOCKS, EP_FRAMES, EP_MOODS, EP_TEMPLATES, EP_SLOTS, EP_PLAIN_TEXTS,
  epExampleAssetOf, epTemplateOf, type EpBlockType,
} from '../utils/event-page/ep-catalog';
import {
  makeEpDoc, sanitizeEpDoc, lockOf, epExampleLeft, newEpBlock, EpDocError, EP_ITEMS_MAX,
  type EpDoc,
} from '../utils/event-page/ep-doc';
import {
  epAssetManifest, renderEpDoc, verifyEpMediaToken, EP_CAPS_SAFE, type EpAsset,
} from '../utils/event-page/ep-render';
import {
  epMallTargetOf, epExportChecks, epHrefFn, epGuard, epLinkOf, buildStoredZip, epReadme, epHostKey,
  type EpMallProvider, type EpMallTarget,
} from '../utils/event-page/ep-export';
import { parseEpLineFacts, readEpLine } from '../utils/event-page/ep-ai';
import { parseQueryInt, QUERY_LIMIT_NO_CAP } from '../utils/normalize';
import { insertEpPage, readEpPage, listEpPages, saveEpDoc, markEpExported, epReceived, lastEpOut, publishedDmRows, type EpPageRow } from '../utils/event-page/ep-store';

const eventPagesRouter = Router();
export const EVENT_PAGE_EXPORT_SOURCE = 'event-page-export';
/** 라우트 처리 함수에 이름을 붙여 내보낸다(몸은 라우트 자리 그대로) — Team 다리(utils/team-event-page.ts)가 같은 함수를 부른다(utils/reply-capture.ts) */
export const eventPageHandlers = {} as Record<'readLine' | 'exportZip', (req: any, res: Response) => Promise<unknown>>;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (res: Response, code: string, error: string, status = 400) => res.status(status).json({ success: false, error, code });

function sendError(res: Response, err: any): void {
  if (err instanceof EpDocError) { res.status(err.status).json({ success: false, error: err.userMessage, code: 'EP_DOC' }); return; }
  if (respondUserError(res, err)) return;
  if (err instanceof InsufficientCreditError) { res.status(402).json({ success: false, error: '크레딧이 부족합니다. 충전 후 다시 시도해주세요.', code: 'INSUFFICIENT_CREDIT' }); return; }
  if (handleDbMigrationError(err, res, 'event_pages')) return;
  console.error('[event-pages] 처리 오류:', err?.message || err);
  res.status(500).json({ success: false, error: '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.', code: 'EVENT_PAGE_FAILED' });
}

// ── 인증 앞(공개) ────────────────────────────────────────────────────────

eventPagesRouter.get('/assets/:name', (req: any, res: Response) => {
  const a = epExampleAssetOf(req.params.name);
  if (!a) return res.status(404).json({ success: false, error: '자산을 찾을 수 없어요.' });
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  // Team 한줄로 미리보기(다른 출처)가 예시 그림을 띄운다 — helmet 기본(same-origin)을 공개 예시 자산에만 덮는다(dm.ts · image-studio.ts 와 같음 · 고객 영상 서명 길은 그대로)
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  return res.sendFile(path.join(EP_ASSET_DIR, a.file));
});

eventPagesRouter.get('/media/:token', async (req: any, res: Response) => {
  const t = verifyEpMediaToken(req.params.token);
  if (!t) return res.status(404).end();
  try {
    const f = await videoJobFile(t.companyId, t.jobId);
    if (!f) return res.status(404).end();
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.sendFile(f.abs);
  } catch { return res.status(404).end(); }
});

eventPagesRouter.use(authenticate);
eventPagesRouter.use((req: any, res: Response, next) => {
  if (!req.user?.companyId) return bad(res, 'NO_COMPANY', '회사 권한이 필요합니다.', 403);
  next();
});
eventPagesRouter.use(requirePlanFeature('mobile_dm', { except: isPlanControlRequest }));

// ── 공용 조각 ─────────────────────────────────────────────────────────────

async function loadRow(req: any, id: string): Promise<EpPageRow | null> {
  if (!UUID_RE.test(String(id || ''))) return null;
  const row = await readEpPage(req.user.companyId, id);
  if (!row || !canAccessOwnedRow(req, row.created_by)) return null;
  return row;
}

/** 내 영상 = 그 회사 · 그 사람이 볼 수 있는 완성본만(§3-2) */
function cfFileFor(req: any) {
  return async (jobId: string): Promise<string | null> => {
    const f = await videoJobFile(req.user.companyId, jobId);
    return f && canAccessOwnedRow(req, (f.job as any).user_id) ? f.abs : null;
  };
}

/** 문서가 가리키는 DM → 발행 주소(이 회사 · 이 사람이 볼 수 있는 · 발행됨 · 중지 아님) */
async function dmHrefs(req: any, doc: EpDoc): Promise<Map<string, string>> {
  const ids = new Set<string>();
  for (const s of EP_SLOTS) for (const b of doc.slots[s]) if (b.d.link?.kind === 'dm') ids.add(b.d.link.dmId);
  const out = new Map<string, string>();
  for (const row of await publishedDmRows(req.user.companyId, [...ids])) {
    if (!canAccessOwnedRow(req, row.created_by)) continue;
    out.set(String(row.id).toLowerCase(), dmShortUrlOf(row.short_code));
  }
  return out;
}

/** 이 페이지 몰 판정(그 사람이 다룰 수 있는 연동 몰 · 그 연동 행 auto_origins) */
async function mallTarget(req: any, doc: EpDoc): Promise<{ target: EpMallTarget; providers: EpMallProvider[] }> {
  const actor = await resolveIntegrationActor(req.user);
  const { list } = await listMallProviders(req.user.companyId, actor);
  const providers = list.map((p) => ({ provider: p.provider, label: p.label, home: p.home }));
  // 고른 연동 몰 행이 넣은 도메인만(설계 §4-1 · 그 사람이 다룰 수 있는 몰일 때만 · 다른 몰 도메인 0 · meta.auto_origins 읽기 = mall-origins.ts CT 하나)
  const want = doc.out.mall?.kind === 'linked' ? doc.out.mall.provider : null;
  const auto = want && providers.some((p) => p.provider === want) ? await listMallAutoOriginsOf(req.user.companyId, want) : [];
  return { target: epMallTargetOf(doc, providers, auto), providers };
}

async function payload(req: any, row: EpPageRow) {
  const doc = row.doc;
  const [dm, mall, assets] = await Promise.all([
    dmHrefs(req, doc), mallTarget(req, doc),
    epAssetManifest(doc, { mode: 'preview' }, { companyId: req.user.companyId, cfFile: cfFileFor(req) }),
  ]);
  const hrefOf = epHrefFn({ doc, hosts: null, dm });
  const preview = renderEpDoc(doc, { assets, mode: 'preview', hrefOf, caps: EP_CAPS_SAFE });
  const checks = epExportChecks(doc, { mall: mall.target, dm });
  const list = [...assets.values()];
  return {
    success: true, id: row.id, rev: row.rev, title: row.title, doc, preview,
    locks: lockOf(doc), pending: epExampleLeft(doc), checks,
    malls: mall.providers.map((p) => ({ provider: p.provider, label: p.label })),
    assets: { images: list.filter((a) => a.kind === 'image').length, videos: list.filter((a) => a.kind === 'video').length },
    // 이 행사 기간으로 받았나 · 받은 적은 있는데 기간이 달라졌나(확인 창이 왜 다시 차감되는지 말한다)
    exported: epReceived(row), newPeriod: !!row.exported_at && !epReceived(row),
    price: getCreditCost(EVENT_PAGE_EXPORT_SOURCE),
  };
}

// ── 원장 · 한 줄 읽기 ──────────────────────────────────────────────────────

/** 갤러리 썸네일 = 원장 템플릿을 그 sample 값으로 그린 미리보기(문서로 물려주지 않음) */
async function thumbOf(req: any, tplId: string, mood: string | null, sample?: { from: string | null; to: string | null; discount: number | null }) {
  const tpl = epTemplateOf(tplId)!;
  const doc = makeEpDoc(tpl.id, { companyId: req.user.companyId, mood: mood || undefined });
  doc.period = { from: sample?.from ?? tpl.sample.from, to: sample?.to ?? tpl.sample.to, toTime: '23:59' };
  doc.discount = sample?.discount ?? tpl.sample.discount;
  const assets = await epAssetManifest(doc, { mode: 'preview' }, { companyId: req.user.companyId, cfFile: async () => null });
  return renderEpDoc(doc, { assets, mode: 'preview', hrefOf: () => '#', caps: EP_CAPS_SAFE });
}

eventPagesRouter.get('/catalog', async (req: any, res: Response) => {
  try {
    const templates = await Promise.all(EP_TEMPLATES.map(async (t) => ({
      id: t.id, kind: t.kind, biz: t.biz, name: t.name, frame: t.frame, moods: t.moods, thumb: await thumbOf(req, t.id, null),
    })));
    res.json({
      success: true, templates,
      frames: EP_FRAMES.map((f) => ({ id: f.id, name: f.name, cols: f.cols })),
      moods: Object.entries(EP_MOODS).map(([id, m]) => ({ id, name: m.name, bg: m.bg, acc: m.acc, field: m.field })),
      blocks: Object.fromEntries(Object.entries(EP_BLOCKS).map(([t, b]) => [t, { name: b.name, slots: b.slots, looks: b.looks, opts: b.opts, link: b.link }])),
      plain: [...EP_PLAIN_TEXTS],
      limits: { items: EP_ITEMS_MAX },
      price: getCreditCost(EVENT_PAGE_EXPORT_SOURCE),
    });
  } catch (err) { sendError(res, err); }
});

const READ_DAILY_MAX = 200;
eventPagesRouter.post('/read-line', eventPageHandlers.readLine = async (req: any, res: Response) => {
  const line = String(req.body?.line || '').trim().slice(0, 300);
  if (!line) return bad(res, 'EMPTY_LINE', '행사를 한 줄로 적어 주세요.');
  if (await aiZonePlanBlocked(req, res)) return;
  const companyId = req.user.companyId;
  const key = `event-page-read:${companyId}`;
  if (!takeDailyQuota(key, READ_DAILY_MAX)) return bad(res, 'DAILY_LIMIT', '오늘 한 줄 읽기를 많이 썼어요. 내일 다시 쓰거나 템플릿을 골라 주세요.', 429);
  if (!tryAcquireInflight(key)) return bad(res, 'IN_FLIGHT', '한 줄을 읽는 중이에요. 잠시만 기다려 주세요.', 409);
  try {
    const biz = req.body?.biz === 'beauty' || req.body?.biz === 'fashion' ? req.body.biz : null;
    const facts = parseEpLineFacts(line);
    const picks = await readEpLine(line, { companyId, biz });
    // 썸네일 할인 = 템플릿 예시 값(한 줄의 숫자를 할인율로 읽지 않는다 · 설계 §6-1 할인 추정 0)
    const recs = await Promise.all(picks.map(async (id) => {
      const t = epTemplateOf(id)!;
      return { id, name: t.name, kind: t.kind, biz: t.biz, thumb: await thumbOf(req, id, null, { from: facts.from ?? t.sample.from, to: facts.to ?? t.sample.to, discount: t.sample.discount }) };
    }));
    res.json({ success: true, facts, recs });
  } catch (err) { sendError(res, err); } finally { releaseInflight(key); }
});

// ── 페이지 ────────────────────────────────────────────────────────────────

eventPagesRouter.post('/', async (req: any, res: Response) => {
  try {
    const tpl = epTemplateOf(req.body?.tpl);
    if (!tpl) return bad(res, 'NO_TEMPLATE', '템플릿을 골라 주세요.');
    const line = String(req.body?.line || '').trim().slice(0, 300);
    const facts = line ? parseEpLineFacts(line) : null;
    const userId = req.user.userId || null;
    // 그 사람의 지난 받은 페이지 몰 값(같은 몰일 때 화면이 그대로 씀 · 회사 공용 칸 0)
    const last = userId ? await lastEpOut(req.user.companyId, userId) : null;
    const doc = makeEpDoc(tpl.id, { companyId: req.user.companyId, mood: req.body?.mood, facts, out: last });
    // 목록 이름 = 한 줄의 행사 이름 · 없으면 템플릿 종류(가상 브랜드 이름은 목록에 안 씀)
    const title = (facts?.name || `${tpl.kind} 행사 페이지`).slice(0, 80);
    res.json({ ...(await payload(req, await insertEpPage(req.user.companyId, userId, tpl.id, title, doc))), facts });
  } catch (err) { sendError(res, err); }
});

eventPagesRouter.get('/', async (req: any, res: Response) => {
  try {
    const n = parseQueryInt(req.query?.n, { fallback: 12, min: 1, max: QUERY_LIMIT_NO_CAP, clamp: true });
    res.json({ success: true, ...(await listEpPages(req.user.companyId, resolveOwnerScope(req), n)) });
  } catch (err) { sendError(res, err); }
});

eventPagesRouter.post('/upload-image', (req: any, res: Response) => handleDmImageUpload(req, res));

eventPagesRouter.get('/blocks/new/:t', async (req: any, res: Response) => {
  const t = req.params.t as EpBlockType;
  if (!EP_BLOCKS[t]) return bad(res, 'NO_BLOCK', '블록을 찾을 수 없어요.');
  const frame = EP_FRAMES.find((f) => f.id === req.query.frame)?.id || 'single';
  res.json({ success: true, block: newEpBlock(t, frame, req.user.companyId) });
});

eventPagesRouter.get('/:id', async (req: any, res: Response) => {
  try {
    const row = await loadRow(req, req.params.id);
    if (!row) return bad(res, 'NOT_FOUND', '페이지를 찾을 수 없어요.', 404);
    res.json(await payload(req, row));
  } catch (err) { sendError(res, err); }
});

eventPagesRouter.put('/:id', async (req: any, res: Response) => {
  try {
    const row = await loadRow(req, req.params.id);
    if (!row) return bad(res, 'NOT_FOUND', '페이지를 찾을 수 없어요.', 404);
    const doc = sanitizeEpDoc(req.body?.doc, { companyId: req.user.companyId, prev: row.doc, sid: req.body?.sid });
    // 내 영상 = 그 회사 · 그 사람이 볼 수 있는 완성본만(§3-2)
    const cf = cfFileFor(req);
    for (const s of EP_SLOTS) for (const b of doc.slots[s]) {
      if (b.d.video?.src === 'cf' && !(await cf(b.d.video.jobId))) b.d.video = null;
    }
    const saved = await saveEpDoc(req.user.companyId, row.id, doc, Number(req.body?.rev));
    if (!saved) return bad(res, 'STALE', '다른 창에서 이 페이지를 먼저 고쳤어요. 최신 판을 다시 불러올게요.', 409);
    res.json(await payload(req, saved));
  } catch (err) { sendError(res, err); }
});

/** 받는 HTML 하나(받기 · 코드 복사 · 개발팀 화면이 같은 결과) — 점검 · 가드를 통과해야만 */
async function buildExport(req: any, row: EpPageRow): Promise<
  | { ok: true; html: string; assets: Map<string, EpAsset>; target: Extract<EpMallTarget, { ok: true }> }
  | { ok: false; checks: ReturnType<typeof epExportChecks> }
> {
  const doc = row.doc;
  const [dm, mall] = await Promise.all([dmHrefs(req, doc), mallTarget(req, doc)]);
  const checks = epExportChecks(doc, { mall: mall.target, dm });
  if (checks.length || !mall.target.ok) return { ok: false, checks };
  const target = mall.target;
  const assets = await epAssetManifest(doc, { mode: 'export', rule: target.rule, prefix: target.prefix, pageId: row.id }, { companyId: req.user.companyId, cfFile: cfFileFor(req) });
  const linkCtx = { doc, hosts: target.hosts, dm };
  const hrefs = new Set<string>();
  const hrefOf = (l: any) => { const r = epLinkOf(l, linkCtx); const v = r.ok ? r.href : '#'; if (v !== '#') hrefs.add(v); return v; };
  const html = renderEpDoc(doc, { assets, mode: 'export', hrefOf, caps: EP_CAPS_SAFE });
  for (const m of html.matchAll(/href="#(tu-evp-b-[a-z0-9]+)"/g)) hrefs.add(`#${m[1]}`);
  const missing = [...assets.values()].filter((a) => a.zip && (!a.file || !fs.existsSync(a.file)));
  if (missing.length) return { ok: false, checks: [{ key: 'example', msg: '파일을 찾을 수 없는 그림 · 영상이 있어요. 다시 골라 주세요.' }] };
  const guard = epGuard(html, { hrefs, srcs: new Set([...assets.values()].map((a) => a.out)) });
  if (!guard.ok) {
    console.error(`[event-pages] 출구 가드 거절 page=${row.id} why=${guard.why}`);
    return { ok: false, checks: [{ key: 'guard', msg: '받는 파일을 만들지 못했어요. 운영팀에 알렸어요.' }] };
  }
  return { ok: true, html, assets, target };
}

/**
 * 받는 결과의 입구 하나(압축 · 코드 · 올렸는지 확인이 모두 여기를 지난다) = 페이지 → 화면이 점검을 본 판인가 → 점검 · 그리기 · 가드.
 * 못 내면 답을 보내고 null. 판이 다르면 아무것도 그리지 않는다(다른 창이 고친 판을 압축 · 차감 · 복사하지 않게).
 */
async function openExport(req: any, res: Response) {
  const row = await loadRow(req, req.params.id);
  if (!row) { bad(res, 'NOT_FOUND', '페이지를 찾을 수 없어요.', 404); return null; }
  if (String(req.body?.rev ?? req.query?.rev) !== String(row.rev)) { bad(res, 'STALE', '다른 창에서 이 페이지를 고쳤어요. 최신 판을 불러올게요. 점검을 다시 확인해 주세요.', 409); return null; }
  const built = await buildExport(req, row);
  if (!built.ok) { res.status(422).json({ success: false, code: 'EXPORT_CHECKS', error: '받기 전 점검을 마쳐 주세요.', checks: built.checks }); return null; }
  return { ...built, row };
}

eventPagesRouter.post('/:id/export', eventPageHandlers.exportZip = async (req: any, res: Response) => {
  const lockKey = `event-page-export:${req.params.id}`;
  if (!tryAcquireInflight(lockKey)) return bad(res, 'IN_FLIGHT', '파일을 만드는 중이에요.', 409);
  try {
    const built = await openExport(req, res);
    if (!built) return;
    const { row } = built;
    const cost = epReceived(row) ? 0 : getCreditCost(EVENT_PAGE_EXPORT_SOURCE);
    if (cost > 0) await checkCredit(req.user.companyId, cost, EVENT_PAGE_EXPORT_SOURCE);
    const list = [...built.assets.values()];
    const files: Array<{ name: string; data: Buffer }> = [{ name: 'index.html', data: Buffer.from(built.html, 'utf8') }];
    for (const a of list) if (a.zip && a.file) files.push({ name: a.zip, data: fs.readFileSync(a.file) });
    const counts = { images: list.filter((a) => a.kind === 'image' && a.zip).length, videos: list.filter((a) => a.kind === 'video' && a.zip).length };
    files.push({ name: '읽어 주세요.txt', data: Buffer.from(epReadme(built.target, row.id, counts), 'utf8') });
    const zip = buildStoredZip(files);
    // 그 기간 첫 받기 차감 + 받기 기록 = 한 트랜잭션(ep-store) · 응답 금액 = 실제로 걷은 값
    const hash = createHash('sha256').update(built.html).digest('hex');
    const charged = await markEpExported(req.user.companyId, row, hash, cost > 0 ? { cost, source: EVENT_PAGE_EXPORT_SOURCE, createdBy: req.user.userId || null } : null);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="event-page-${row.id.slice(0, 8)}.zip"`);
    res.setHeader('X-Event-Page-Charged', String(charged));
    return res.end(zip);
  } catch (err) { sendError(res, err); } finally { releaseInflight(lockKey); }
});

/** 코드 복사 · 개발팀 화면 = 받은 뒤에만(같은 받기 HTML · 차감 0) */
eventPagesRouter.get('/:id/export-html', async (req: any, res: Response) => {
  try {
    const built = await openExport(req, res);
    if (!built) return;
    if (!epReceived(built.row)) return bad(res, 'NOT_EXPORTED', '먼저 압축 파일을 받아 주세요.', 409);
    const list = [...built.assets.values()];
    res.json({
      success: true, html: built.html, bytes: Buffer.byteLength(built.html),
      facts: { scripts: 0, ourHost: 0, fake: 0, marks: (built.html.match(/tu-evp/g) || []).length, images: list.filter((a) => a.kind === 'image').length, videos: list.filter((a) => a.kind === 'video').length },
    });
  } catch (err) { sendError(res, err); }
});

const VERIFY_PER_MIN = 6;
const verifyHits = new Map<string, number[]>();
eventPagesRouter.post('/:id/verify-live', async (req: any, res: Response) => {
  try {
    const built = await openExport(req, res);
    if (!built) return;
    const now = Date.now();
    const hits = (verifyHits.get(built.row.id) || []).filter((t) => now - t < 60_000);
    if (hits.length >= VERIFY_PER_MIN) return bad(res, 'TOO_MANY', '잠시 뒤 다시 확인해 주세요.', 429);
    verifyHits.set(built.row.id, [...hits, now]);
    let page: URL;
    try { page = new URL(String(req.body?.url || '')); } catch { return bad(res, 'BAD_URL', '올린 페이지 주소를 넣어 주세요.'); }
    if (page.protocol !== 'https:' || !built.target.hosts.has(epHostKey(page.hostname))) return bad(res, 'OFF_MALL', '이 페이지 몰의 주소만 확인할 수 있어요.');
    assertOutboundUrl(page.toString());
    const html = String((await axios.get(page.toString(), { timeout: 8000, maxRedirects: 3, responseType: 'text', maxContentLength: 5 * 1024 * 1024, validateStatus: () => true, ...OUTBOUND_AXIOS_GUARD })).data || '');
    const results: Array<{ kind: string; out: string; zip: string | null; inPage: boolean; reachable: boolean }> = [];
    for (const a of built.assets.values()) {
      if (!a.zip) continue;
      const abs = new URL(a.out, page).toString();
      const inPage = html.includes(a.out);
      let reachable = false;
      try {
        assertOutboundUrl(abs);
        const h = await axios.head(abs, { timeout: 6000, maxRedirects: 2, validateStatus: () => true, ...OUTBOUND_AXIOS_GUARD });
        reachable = h.status >= 200 && h.status < 300;
      } catch { reachable = false; }
      results.push({ kind: a.kind, out: a.out, zip: a.zip, inPage, reachable });
    }
    res.json({ success: true, results, seen: results.filter((r) => r.inPage && r.reachable).length, total: results.length });
  } catch (err) { sendError(res, err); }
});

export default eventPagesRouter;
