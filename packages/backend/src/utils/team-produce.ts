/**
 * ★ 2026-11-29 CT: Team 한줄로 다리 만들기(한줄로AI 쪽) — 설계서 = C:\Users\ceo\projects\team-hanjullo\docs\design.md §23-3 · §23-4
 *
 * Team 사무실 담당이 한줄로AI 의 엔진(문안 · DM · 이메일 자동제작 · SNS 캡션 · 이미지 스튜디오)을 그 업체의 한줄로AI 계정으로 부른다.
 *  - 회사 스위치 = utils/team-bridge.ts isTeamBridgeEnabled(다리 목록과 같은 술어)
 *  - 계정 = produceUser(요청한 팀원과 같은 아이디의 사용 중 사용자 · 없으면 그 회사 관리자 · DB user_type admin)
 *  - 엔진 = 화면 라우트가 등록하는 처리 함수 그대로(studioHandlers · aiHandlers · snsHandlers · dmHandlers · emailHandlers ·
 *    eventCampaignHandlers)를 요청 · 응답 꼴(utils/reply-capture.ts)로 부른다 → 요금제 문 · 체험 · 시도 키 · 잠금 · 차감 · 오류 꼴이 화면과 같다.
 *  - 크레딧 · 요금제 = 한줄로AI 규칙 그대로(돈 코드 0줄) · 차감의 행위자 = 그 계정(requestContext.run)
 *  - 같은 시도 = team_produce_attempts 한 줄(끝난 결과의 보관함) · 끊긴 시도를 짐작해 닫거나 이어 만들지 않는다(lease 지남 = unknown)
 *  - 결과물은 한줄로AI 안(DM 초안 · 이메일 초안 · 라이브러리)에 그 계정 소유로 남고, 답은 열쇠 + 글 + 그림 몸 + 미리보기 HTML
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { query } from '../config/database';
import { requestContext, type RequestContext } from './request-context';
import { captureReply, requestAs, type BridgeUser, type CapturedReply } from './reply-capture';
import { tokenUserType } from './login-issue';
import { isTeamBridgeEnabled } from './team-bridge';
import { loadPlanContext, canUseFeature, aiZonePlanBlockedFor, type FeatureKey } from './plan-guard';
import { studioTrialGate } from './studio-trial';
import { getCreditCost } from './ai-credit-calc';
import { getCreditState } from './ai-credit';
import { addStudioSource, CREDIT_SOURCE, findTempFile, findPermanentByTempId, inappImageLocalPath, readProductTempIds } from './image-studio';
import { listTemplatesPublic } from './image-studio-templates';
import { SUB_ORDER } from './image-studio-template-subs';
// ★ §26-7 쓰임 표 · 바탕 그림 다시 올리기(CT utils/studio-design.ts)
import { addDesignBase, designUseOf, designUsesPublic } from './studio-design';
import { studioIndustryCategories } from './sales-outreach-produce';
import { brandIndustryOf, type BrandScope } from './brand-scope';
import { storeDmImage } from './dm/dm-image-upload';
import { getDmDetail } from './dm/dm-builder';
import { renderDmViewerHtml, renderDmViewerHtmlWithCustomer } from './dm/dm-viewer';
import { getEmailCampaign } from './email-channel';
import { getPublicBaseUrl } from './email-tracking';
import { studioHandlers } from '../routes/image-studio';
import { aiHandlers } from '../routes/ai';
import { snsHandlers } from '../routes/sns';
import { dmHandlers } from '../routes/dm';
import { emailHandlers, ensureEmailAccess } from '../routes/email';
import { snsPublishEnabled } from './sns-constants';
import { eventCampaignHandlers } from '../routes/event-campaigns';
// ★ §26-8 한빛 숏츠 CF(CT utils/video-cf.ts 규칙 · utils/video-cf-jobs.ts 일)
import { cfFormOf } from './video-cf';
import { admitVideoJob, admitCfDraft, videoCfGate, readVideoJob, videoAnswerOf, VideoCfError, CF_PRICE_KEY, VIDEO_MSG } from './video-cf-jobs';
import { InsufficientCreditError } from './ai-credit';
// ★ §26-9 누리 업체 발송(CT utils/viral-mail.ts)
import { runViralSend, viralSendDoor } from './viral-mail';

export type ProduceKind = 'message' | 'dm' | 'email' | 'sns' | 'poster' | 'video' | 'viral';
export const PRODUCE_KINDS: readonly ProduceKind[] = ['message', 'dm', 'email', 'sns', 'poster', 'video', 'viral'];
/**
 * ★ 2026-12-06 §26-2 ③ 상태를 바꾸거나 차감하는 다리 문의 시도 종류(시도 원장 team_produce_attempts.kind · CHECK = 원장 블록 C179-DDL-1)
 *   엔진 = 그 문이 runAttempt 의 engine 이음매로 넘긴다(utils/team-act.ts actEngine) · 만들기 다섯은 위 PRODUCE_KINDS
 */
export const ACT_KINDS = [
  'agency_submit', 'agency_cancel',
  'journey_design', 'journey_step', 'journey_activate', 'journey_pause',
  'auto_preview', 'auto_update', 'auto_start', 'auto_approve',
  'kakao_match', 'kakao_template',
  'dm_template', 'dm_frame', 'dm_winners',   // ★ §26-4 0-2 다솜(모바일DM)
  'email_template',                          // ★ §26-5 0-1 서윤(이메일)
  'sns_publish', 'sns_voice', 'sns_tagset',  // ★ §26-6 0-1 하람(SNS)
] as const;
export type ActKind = (typeof ACT_KINDS)[number];
export type AttemptKind = ProduceKind | ActKind;
/** 포스터 한 번에 최대 장 수(Agent 가 고르는 템플릿 3) */
export const POSTER_MAX = 3;
/** Team 시안 이미지 꼴(team_files draft_image = PNG · JPEG · WEBP · 5MB) — 넘는 그림은 JPEG 사본으로 보낸다(한줄로AI 저장본은 그대로) */
export const TEAM_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** 살아 있음 표시 간격 · lease 길이 */
const BEAT_MS = 30_000;
const LEASE_SQL = `now() + interval '2 minutes'`;

/** 다리 앞단 거절(시도 줄을 만들기 전 · HTTP 상태로 답) */
export class ProduceRefusal extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = 'ProduceRefusal';
  }
}

// ── 계정(23-4) ───────────────────────────────────────────────────────────

/**
 * 요청한 팀원 — Team 자체 팀원 = 그 아이디(`{ loginId }`) · ★ 2026-12-02 한줄로AI 계정으로 들어온 연결 팀원 = 그 계정 id(`{ userId }` · team-hanjullo §24-4 ①) · 모름 = null
 */
export type ProduceRequester = { loginId: string } | { userId: string } | null;

/**
 * 만드는 계정 — 그 회사의 사용 중 사용자 중 로그인 아이디가 같은 사람(글자 그대로 = 한줄로AI 로그인과 같은 비교) · 없으면 그 회사 관리자(DB 'admin' · 가장 먼저 만든 것).
 * 연결 팀원(`{ userId }`) = 그 회사 사용 중 사용자 중 계정 id 가 같은 사람 · 없으면 같은 관리자 규칙.
 * 사용 중 = 로그인 판정과 같은 술어(is_active · status 'active' · 시스템 계정 아님). 둘 다 없으면 null.
 */
export async function produceUser(companyId: string, requester: ProduceRequester): Promise<BridgeUser | null> {
  const r = requester && 'userId' in requester
    ? await query(
      `SELECT id, login_id, user_type
         FROM users
        WHERE company_id = $1
          AND is_active = true AND status = 'active' AND COALESCE(is_system, false) = false AND user_type IN ('admin', 'user')
          AND (id = $2 OR user_type = 'admin')
        ORDER BY (id = $2) DESC, created_at ASC, id ASC
        LIMIT 1`,
      [companyId, requester.userId],
    )
    : await query(
      `SELECT id, login_id, user_type
       FROM users
      WHERE company_id = $1
        AND is_active = true AND status = 'active' AND COALESCE(is_system, false) = false AND user_type IN ('admin', 'user')
        AND (COALESCE(login_id = $2, false) OR user_type = 'admin')
      ORDER BY COALESCE(login_id = $2, false) DESC, created_at ASC, id ASC
      LIMIT 1`,
      [companyId, requester ? requester.loginId : null],
    );
  const row = r.rows[0];
  if (!row) return null;
  return { companyId, userId: String(row.id), loginId: String(row.login_id), userType: tokenUserType(row.user_type) };
}

/** 다리 문 공통 앞단 — 회사 스위치 → 계정 */
export async function produceAccount(companyId: string, requester: ProduceRequester): Promise<BridgeUser> {
  if (!(await isTeamBridgeEnabled(companyId))) throw new ProduceRefusal(403, 'TEAM_BRIDGE_OFF', '이 업체는 Team 한줄로 연결이 꺼져 있어요.');
  const user = await produceUser(companyId, requester);
  if (!user) throw new ProduceRefusal(404, 'NO_ACCOUNT', '한줄로AI 업체 계정이 없어요.');
  return user;
}

// ── 엔진 부르기의 공통 ───────────────────────────────────────────────────

export type EngineOut =
  | { ok: true; result: Record<string, unknown> }
  | { ok: false; code: string; message: string; status?: number; extra?: Record<string, unknown>; firstOnly?: Record<string, unknown> };

/**
 * ★ 2026-12-06 §26-2 ⑤ 종류별 허용 덧칸(서버 표 하나 · 표 밖 칸 0) — 그 종류 · 상태 · 코드의 거절이 처리 함수 답에서 실어 보내는 칸
 *   store = 시도 원장 실패 줄에 적어 같은 토큰 재조회도 같은 답 · 아니면 그 호출의 첫 답에만(살아 있는 보관본의 그림 = 원장에 적지 않음)
 */
const FAIL_EXTRAS: Partial<Record<AttemptKind, { status: number; code: string; field: string; store: boolean }[]>> = {
  journey_activate: [{ status: 409, code: 'OVERLAP_UNRESOLVED', field: 'pairs', store: true }],
  auto_update: [{ status: 409, code: 'PREVIEW_STALE', field: 'current', store: false }],
  auto_start: [{ status: 409, code: 'PREVIEW_STALE', field: 'current', store: false }],
  auto_approve: [{ status: 409, code: 'PREVIEW_STALE', field: 'current', store: false }],
};

/** 처리 함수의 답 → 실패 꼴(코드 · 문장 · HTTP 상태 = 라우트가 고객에게 주는 그대로 · ★ §26-2 ⑤ 그 종류의 허용 덧칸) */
export function failOf(reply: CapturedReply, kind?: AttemptKind): EngineOut & { ok: false } {
  const b = reply.body ?? {};
  const code = String(b.code || `HTTP_${reply.status}`);
  const out: EngineOut & { ok: false } = { ok: false, code, message: String(b.error || b.message || '만들지 못했어요. 잠시 뒤 다시 시도해 주세요.'), status: reply.status };
  for (const x of (kind && FAIL_EXTRAS[kind]) || []) {
    if (x.status !== reply.status || x.code !== code || b[x.field] === undefined) continue;
    const slot = x.store ? (out.extra ??= {}) : (out.firstOnly ??= {});
    slot[x.field] = b[x.field];
  }
  return out;
}

/** 요금제 기능 문(requirePlanFeature 가 부르는 판정 함수 그 둘 · 응답 꼴은 미들웨어와 같은 코드 · 문장) */
async function featureGate(companyId: string, key: FeatureKey): Promise<EngineOut | null> {
  const ctx = await loadPlanContext(companyId);
  if (!ctx) return { ok: false, code: 'COMPANY_NOT_FOUND', message: '회사 정보를 찾을 수 없습니다.' };
  const check = canUseFeature(ctx, key);
  if (!check.allowed) return { ok: false, code: check.errorCode || 'PLAN_FEATURE_LOCKED', message: check.errorMsg || '요금제에서 쓸 수 없는 기능이에요.' };
  return null;
}

/** 문에서 막힘(시도 줄을 만들기 전 · 라우트가 주는 상태 · 코드 · 문장 그대로) */
export interface DoorBlock { status: number; code: string; message: string }

/**
 * 문 — 그 kind 의 라우트가 처리 함수 앞(라우터 단 미들웨어)에서 지나는 문을 같은 판정 함수로 지난다(처리 함수 밖이라 다리가 따로 지나야 한다 · 설계서 §23-11).
 * 견적 · 만들기 · 재료 사진이 모두 먼저 부른다. message · dm = 요금제 문 · sns = 요금제 문 + ENV 문(SNS 라우터) · email = 이메일 라우트의 문 그대로 · poster = 처리 함수 안(체험 · AI 존).
 */
export async function produceDoor(user: BridgeUser, kind: ProduceKind): Promise<DoorBlock | null> {
  const plan = async (key: FeatureKey): Promise<DoorBlock | null> => {
    const g = await featureGate(user.companyId, key);
    return g && !g.ok ? { status: g.code === 'COMPANY_NOT_FOUND' ? 404 : 403, code: g.code, message: g.message } : null;
  };
  if (kind === 'message') return plan('ai_messaging');
  if (kind === 'dm') return plan('mobile_dm');
  if (kind === 'sns') {
    const blocked = await plan('sns_publish');
    if (blocked) return blocked;
    return snsPublishEnabled(user.companyId) ? null : { status: 403, code: 'SNS_NOT_OPENED', message: '아직 열리지 않은 기능이에요.' };
  }
  if (kind === 'email') {
    const { res, reply } = captureReply();
    if (await ensureEmailAccess(requestAs(user, {}), res)) return null;
    const f = failOf(reply) as { code: string; message: string };
    return { status: reply.status, code: f.code, message: f.message };
  }
  if (kind === 'video') return videoDoor(user);
  // ★ §26-9 ⑩ 업체 발송 = 누리 메일 준비 + 켜진 업체 하나 이상(요금제 문 0 · 짜기 · PDF 가 AI 존 문을 지남)
  if (kind === 'viral') return viralSendDoor();
  return null;
}

/** ★ §26-8 숏츠 CF 문 = AI 존 요금제 문(화면 routes/video-cf.ts 와 같은 함수) → 엔진 준비(꺼짐 = 「준비 중인 기능이에요.」) */
export async function videoDoor(user: BridgeUser): Promise<DoorBlock | null> {
  const { res, reply } = captureReply();
  if (!(await videoCfGate(user.companyId, user, res))) return null;
  return { status: reply.status || 403, code: String(reply.body?.code || 'PLAN_FEATURE_LOCKED'), message: String(reply.body?.error || '요금제에서 쓸 수 없는 기능이에요.') };
}

async function call(handler: (req: any, res: any) => Promise<unknown>, user: BridgeUser, body: unknown, extra?: Record<string, unknown>): Promise<CapturedReply> {
  const { res, reply } = captureReply();
  const req = requestAs(user, body);
  if (extra) Object.assign(req, extra);
  await handler(req, res);
  return reply;
}
/** ★ §26-3 새 종류 엔진(utils/team-act.ts)이 같은 부르기를 쓴다 */
export const callHandler = call;

// ── kind 마다 엔진(23-5) ────────────────────────────────────────────────

async function runMessage(user: BridgeUser, input: any): Promise<EngineOut> {
  const door = await produceDoor(user, 'message');
  if (door) return { ok: false, code: door.code, message: door.message };
  const r = await call(aiHandlers.generateMessage, user, {
    prompt: String(input?.prompt ?? ''),
    channel: input?.channel,
    isAd: input?.isAd === true,
    usePersonalization: false,
    brandName: input?.brandName,
  });
  if (r.status !== 200) return failOf(r);
  const b = r.body ?? {};
  return { ok: true, result: { variants: Array.isArray(b.variants) ? b.variants : [], recommendation: b.recommendation ?? null, recommendationReason: b.recommendation_reason ?? null, fallback: b.fallback === true } };
}

async function runBuild(user: BridgeUser, kind: 'dm' | 'email', token: string, input: any): Promise<EngineOut> {
  // 재료의 돈 단위 = 이 시도 토큰 · 채널 = kind(같은 토큰 = 엔진 멱등키가 같다)
  const materials = { ...(input?.materials ?? {}), version: 1, attemptToken: token, channel: kind };
  const door = await produceDoor(user, kind);
  if (door) return { ok: false, code: door.code, message: door.message };
  const r = kind === 'dm'
    ? await call(dmHandlers.oneShotGenerate, user, { materials })
    : await call(emailHandlers.generateSections, user, { materials });
  if (r.status !== 200) return failOf(r);
  const draftId = String(r.body?.data?.draft_id ?? '');
  if (!draftId) return { ok: false, code: 'ENGINE_FAILED', message: '만들지 못했어요. 잠시 뒤 다시 시도해 주세요.' };
  return { ok: true, result: { draftId } };
}

async function runSns(user: BridgeUser, input: any): Promise<EngineOut> {
  const door = await produceDoor(user, 'sns');
  if (door) return { ok: false, code: door.code, message: door.message };
  // ★ §26-6 0-1 새 꼴(message · channels) = 채널마다 따로 쓰기 · 옛 꼴(body · tags · mediaIds) = 지금 캡션 길 그대로(배포 사이 옛 Team)
  if (Array.isArray(input?.channels)) {
    const r = await call(snsHandlers.channelSet, user, {
      message: String(input?.message ?? ''),
      channels: input.channels,
      mediaIds: Array.isArray(input?.mediaIds) ? input.mediaIds : [],
      formats: { instagram: input?.formats?.instagram === 'carousel' ? 'carousel' : 'single' },
      slideCount: input?.slideCount,
    });
    if (r.status !== 200) return failOf(r);
    const b = r.body ?? {};
    return { ok: true, result: { channelSet: true, mode: b.mode ?? null, channels: b.channels ?? {}, tagIdeas: Array.isArray(b.tagIdeas) ? b.tagIdeas : [], imageText: Array.isArray(b.imageText) ? b.imageText : [], notes: b.notes ?? {}, fit: b.fit ?? {} } };
  }
  const r = await call(snsHandlers.caption, user, {
    body: String(input?.body ?? ''),
    tags: Array.isArray(input?.tags) ? input.tags : [],
    mediaIds: Array.isArray(input?.mediaIds) ? input.mediaIds : [],
    action: 'write',
  });
  if (r.status !== 200) return failOf(r);
  const b = r.body ?? {};
  return { ok: true, result: { caption: String(b.caption ?? ''), tags: Array.isArray(b.tags) ? b.tags : [], note: b.note ?? null, imageText: b.imageText ?? null, mode: b.mode ?? null, changed: b.changed === true } };
}

/** 포스터 장 칸 — 저장 CT 의 실제 자리(url = 저장 주소 · tempId = 만든 임시) */
export interface PosterItem {
  i: number;
  templateId: string;
  ok: boolean;
  code?: string;
  message?: string;
  assetId?: string | null;
  url?: string | null;
  tempId?: string | null;
  note?: string | null;
  /** ★ §26-7 의뢰서 · 이어 가기 · 수정 장 = 쓰임 키(옛 템플릿 장 = 없음) */
  use?: string | null;
}

/** 만든 임시 그림 하나 → 라이브러리 저장 → 장 칸(저장 못 함 = 걷힌 그림은 그대로 Team 에 · 그림 자리 = 임시 → 옮긴 영구 순) */
async function savePosterItem(user: BridgeUser, base: Pick<PosterItem, 'i' | 'templateId' | 'use'>, tempId: string, title: unknown): Promise<PosterItem> {
  const save = await call(studioHandlers.save, user, { tempId, title });
  if (save.status === 200 && save.body?.asset?.url) return { ...base, ok: true, assetId: String(save.body.asset.id ?? ''), url: String(save.body.asset.url), tempId, note: null };
  const why = String(save.body?.error || '라이브러리에 올리지 못했어요.');
  return { ...base, ok: true, assetId: null, url: null, tempId, note: `한줄로AI 라이브러리에 올리지 못했어요: ${why}` };
}

async function runPoster(user: BridgeUser, token: string, input: any): Promise<EngineOut> {
  const items: any[] = Array.isArray(input?.items) ? input.items.slice(0, POSTER_MAX) : [];
  if (!items.length) return { ok: false, code: 'BAD_INPUT', message: '만들 포스터를 골라 주세요.' };
  const out: PosterItem[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i] ?? {};
    const templateId = String(it.templateId ?? '');
    // 장 시도 키 = {토큰}-{i}(스튜디오 시도 토큰 꼴 [A-Za-z0-9-]{8,64} · 같은 장 = 같은 키 = 다시 걷지 않음)
    const gen = await call(studioHandlers.generate, user, {
      templateId, presetKey: it.presetKey, userHint: it.userHint, texts: it.texts, textPosition: it.textPosition, offer: it.offer,
      cutoutTempIds: Array.isArray(it.cutoutTempIds) ? it.cutoutTempIds : [],
      attemptToken: `${token}-${i}`,
    });
    if (gen.status !== 200) {
      const f = failOf(gen) as { code: string; message: string };
      out.push({ i, templateId, ok: false, code: f.code, message: f.message });
      continue;
    }
    const tempId = String(gen.body?.images?.[0]?.tempId ?? '');
    if (!tempId) {
      out.push({ i, templateId, ok: false, code: 'GEN_FAILED', message: '이미지 생성에 실패했어요.' });
      continue;
    }
    out.push(await savePosterItem(user, { i, templateId }, tempId, it.texts?.title));
  }
  return posterOut(out);
}

function posterOut(out: PosterItem[]): EngineOut {
  if (!out.some((x) => x.ok)) {
    const first = out[0];
    return { ok: false, code: first?.code || 'GEN_FAILED', message: first?.message || '포스터를 만들지 못했어요.' };
  }
  return { ok: true, result: { items: out } };
}

/**
 * ★ §26-7 A · B 의뢰서 · 같은 디자인 이어 가기 = 스튜디오 생성 처리 함수의 의뢰서 길(design) 그대로 · 한 번 3장까지
 *   장 시도 키 = {토큰}-{i}(runPoster 와 같은 꼴) · 장면 쓰기 · 참고 · 판정 · 차감 = 처리 함수 안
 */
async function runDesigns(user: BridgeUser, token: string, input: any): Promise<EngineOut> {
  const designs: any[] = Array.isArray(input?.designs) ? input.designs.slice(0, POSTER_MAX) : [];
  if (!designs.length) return { ok: false, code: 'BAD_INPUT', message: '만들 의뢰서를 넣어 주세요.' };
  const out: PosterItem[] = [];
  for (let i = 0; i < designs.length; i++) {
    const d = designs[i] ?? {};
    const use = typeof d.use === 'string' ? d.use : null;
    const templateId = typeof d.startTemplateId === 'string' ? d.startTemplateId : '';
    const gen = await call(studioHandlers.generate, user, {
      design: { use: d.use, purpose: d.purpose, mood: d.mood, sceneIdea: d.sceneIdea, startTemplateId: d.startTemplateId, reference: d.reference },
      texts: d.texts, textPosition: d.textPosition,
      cutoutTempIds: Array.isArray(d.cutoutTempIds) ? d.cutoutTempIds : [],
      attemptToken: `${token}-${i}`,
    });
    if (gen.status !== 200) {
      const f = failOf(gen) as { code: string; message: string };
      out.push({ i, templateId, use, ok: false, code: f.code, message: f.message });
      continue;
    }
    const tempId = String(gen.body?.images?.[0]?.tempId ?? '');
    if (!tempId) {
      out.push({ i, templateId, use, ok: false, code: 'GEN_FAILED', message: '이미지 생성에 실패했어요.' });
      continue;
    }
    out.push(await savePosterItem(user, { i, templateId, use }, tempId, d.texts?.title));
  }
  return posterOut(out);
}

/** ★ §26-7 C 수정 = 스튜디오 수정 처리 함수 그대로(바탕 = 다시 올린 임시 · 시도 키 = {토큰}-0) → 저장 */
async function runDesignEdit(user: BridgeUser, token: string, input: any): Promise<EngineOut> {
  const e = input?.edit ?? {};
  const use = typeof e.of?.use === 'string' ? e.of.use : null;
  const r = await call(studioHandlers.edit, user, { tempId: e.baseKey, instruction: e.instruction, attemptToken: `${token}-0` });
  if (r.status !== 200) {
    const f = failOf(r) as { code: string; message: string };
    return { ok: false, code: f.code, message: f.message };
  }
  const tempId = String(r.body?.image?.tempId ?? '');
  if (!tempId) return { ok: false, code: 'GEN_FAILED', message: '이미지 수정에 실패했어요.' };
  return posterOut([await savePosterItem(user, { i: 0, templateId: '', use }, tempId, e.of?.texts?.title)]);
}

/** 포스터 입력 꼴 가름 한 곳 — items = 템플릿 고르기(옛) · designs = 의뢰서 · 이어 가기 · edit = 수정 */
function runPosterKind(user: BridgeUser, token: string, input: any): Promise<EngineOut> {
  if (Array.isArray(input?.designs)) return runDesigns(user, token, input);
  if (input?.edit && typeof input.edit === 'object') return runDesignEdit(user, token, input);
  return runPoster(user, token, input);
}

/**
 * ★ §26-8 숏츠 CF 만들기 = 접수만(영상은 일꾼이 만든다) — 시안 = 의뢰 · 대본 · 컷 꼴 → 대본 · 컷 판정(잠금 = 거절) · 마무리 = 시안 시도 토큰 → 그 일 + 귀 확인.
 *   접수 트랜잭션 안에서 이 시도 줄을 done { videoJobId } 로 닫는다(일 줄과 시도 줄이 함께 커밋 · 갈라짐 0) · 답 = 일 줄(videoAnswerOf).
 */
async function runVideo(user: BridgeUser, token: string, input: any): Promise<EngineOut> {
  const door = await produceDoor(user, 'video');
  if (door) return { ok: false, code: door.code, message: door.message, status: door.status };
  const bad = (code: string, message: string, status = 400): EngineOut => ({ ok: false, code, message, status });
  // 접수 트랜잭션 안에서 이 시도 줄을 닫는다(일 줄과 함께 커밋)
  const closeRow = async (client: { query: (text: string, params?: any[]) => Promise<any> }, jobId: string) => {
    await client.query(
      `UPDATE team_produce_attempts SET state = 'done', result = $2::jsonb, credits = 0, error_code = NULL, error_text = NULL, ended_at = now(), updated_at = now()
        WHERE attempt_token = $1 AND state IN ('running', 'unknown')`,
      [token, JSON.stringify({ videoJobId: jobId })],
    );
  };
  try {
    let jobId: string;
    if (input?.stage === 'final') {
      const r = await query(
        `SELECT result FROM team_produce_attempts WHERE attempt_token = $1 AND company_id = $2 AND kind = 'video' AND state = 'done'`,
        [String(input?.draftToken ?? ''), user.companyId],
      );
      const draftJobId = String((r.rows[0]?.result as { videoJobId?: unknown } | undefined)?.videoJobId ?? '');
      if (!draftJobId) return bad('VIDEO_DRAFT_NOT_READY', VIDEO_MSG.DRAFT_NOT_READY, 409);
      ({ jobId } = await admitVideoJob({ companyId: user.companyId, userId: user.userId, stage: 'final', attemptKey: token, draftJobId, heard: input?.heard === true }, closeRow));
    } else {
      // ★ C197 시안 = 화면 /draft 와 같은 입구(같은 시도 키 · 대본 판정 · 사진 문 · 뜻 판정) · 사진 = productKeys(출연 1 ~ 4) | productKey(한 명)
      const productTempIds = readProductTempIds(input, { many: 'productKeys', one: 'productKey', max: 4 });
      if (!productTempIds) return bad('BAD_INPUT', '사진 꼴이 맞지 않아요.');
      ({ jobId } = await admitCfDraft({ companyId: user.companyId, userId: user.userId, attemptKey: token, brief: input?.brief, plan: input?.plan, productTempIds }, closeRow));
    }
    return { ok: true, result: { videoJobId: jobId } };
  } catch (e: any) {
    if (e instanceof VideoCfError) return bad(e.code, e.message, e.status);
    if (e instanceof InsufficientCreditError) return bad('INSUFFICIENT_CREDIT', e.message, 402);
    throw e;
  }
}

function runKind(kind: AttemptKind, user: BridgeUser, token: string, input: unknown): Promise<EngineOut> {
  switch (kind) {
    case 'message': return runMessage(user, input);
    case 'dm': return runBuild(user, 'dm', token, input);
    case 'email': return runBuild(user, 'email', token, input);
    case 'sns': return runSns(user, input);
    case 'poster': return runPosterKind(user, token, input);
    case 'video': return runVideo(user, token, input);
    case 'viral': return runViralSend(user, token, input);
    default: return Promise.resolve({ ok: false, code: 'BAD_KIND', message: '이 문에서 받지 않는 종류예요.' });
  }
}

const isProduceKind = (k: AttemptKind): k is ProduceKind => (PRODUCE_KINDS as readonly string[]).includes(k);

// ── 시도 표(23-3 ④) ─────────────────────────────────────────────────────

interface AttemptRow {
  attempt_token: string;
  company_id: string;
  kind: AttemptKind;
  user_id: string;
  state: 'running' | 'done' | 'failed' | 'unknown';
  lease_until: string;
  result: Record<string, unknown> | null;
  credits: string | number;
  error_code: string | null;
  error_text: string | null;
}

async function readAttempt(token: string): Promise<AttemptRow | null> {
  const r = await query(`SELECT *, (lease_until < now()) AS lease_over FROM team_produce_attempts WHERE attempt_token = $1`, [token]);
  return (r.rows[0] as AttemptRow) || null;
}

/**
 * 같은 시도 = 한 번만 만든다. 처음 = 줄 선점 → 엔진(그 계정 · 요청 칸) → 끝 기록 → answerOf.
 * 이미 있는 토큰 = 엔진 0: done · failed = 적힌 줄로 답 · running(lease 안) = running · lease 지남 = unknown(짐작 0) · unknown = unknown.
 */
export async function runAttempt(
  user: BridgeUser, kind: AttemptKind, token: string, input: unknown,
  engine: (kind: AttemptKind, user: BridgeUser, token: string, input: unknown) => Promise<EngineOut> = runKind,   // 이음매(기본 = 만들기 다섯 · 새 종류 = utils/team-act.ts actEngine · 시험)
): Promise<Record<string, unknown>> {
  const holder = crypto.randomUUID();
  const ins = await query(
    `INSERT INTO team_produce_attempts (attempt_token, company_id, kind, user_id, state, holder, lease_until)
     VALUES ($1, $2, $3, $4, 'running', $5, ${LEASE_SQL})
     ON CONFLICT (attempt_token) DO NOTHING RETURNING attempt_token`,
    [token, user.companyId, kind, user.userId, holder],
  );
  if (!ins.rows.length) return existingAnswer(user.companyId, kind, token, user.userId);

  const beat = setInterval(() => {
    query(
      `UPDATE team_produce_attempts SET lease_until = ${LEASE_SQL}, updated_at = now() WHERE attempt_token = $1 AND holder = $2 AND state = 'running'`,
      [token, holder],
    ).catch((e: any) => console.error('[team-produce] 살아 있음 표시 실패', token, e?.message || e));
  }, BEAT_MS);
  beat.unref?.();
  // 차감의 행위자 = 그 계정 · 이 시도 안의 실제 차감 합(setCreditEvent 가 더함)
  const store: RequestContext = { userId: user.userId, companyId: user.companyId, userType: user.userType, creditUsed: 0 };
  let out: EngineOut;
  try {
    out = await requestContext.run(store, () => engine(kind, user, token, input));
  } catch (err: any) {
    console.error('[team-produce] 엔진 오류', kind, token, err?.message || err);
    out = { ok: false, code: 'ENGINE_FAILED', message: '만들지 못했어요. 잠시 뒤 다시 시도해 주세요.' };
  } finally {
    clearInterval(beat);
  }
  const credits = store.creditUsed ?? 0;
  // ★ §26-2 ⑤ 새 종류의 실패 줄 = result 칸에 { status, extra }(허용 덧칸 중 원장에 적는 것만) · 만들기 다섯 = 종전 그대로 null
  const failResult = !out.ok && !isProduceKind(kind) ? { status: out.status ?? null, extra: out.extra ?? {} } : null;
  // 끝 기록 = 이 holder 만 · lease 를 넘겨 unknown 이 된 줄도 늦게 끝난 결과를 적는다
  await query(
    `UPDATE team_produce_attempts
        SET state = $3, result = $4::jsonb, credits = $5, error_code = $6, error_text = $7, ended_at = now(), updated_at = now()
      WHERE attempt_token = $1 AND holder = $2 AND state IN ('running', 'unknown')`,
    [token, holder, out.ok ? 'done' : 'failed', out.ok ? JSON.stringify(out.result) : failResult ? JSON.stringify(failResult) : null, credits, out.ok ? null : out.code, out.ok ? null : out.message],
  );
  const row = await readAttempt(token);
  if (!row) return { state: 'unknown' };
  const answer = await answerOf(row, user.userId);
  // 첫 답에만 = 처리 함수에서 막 받은 덧칸(원장에 적지 않는 것 · 이 줄이 이번 실패로 닫혔을 때만)
  if (!out.ok && out.firstOnly && answer.state === 'failed' && answer.code === out.code) Object.assign(answer, out.firstOnly);
  return answer;
}

/**
 * 이미 있는 시도 = 문 판정(스위치 · 계정) 전에 그 줄로 답한다 — 시도가 생긴 뒤 스위치 · 계정이 바뀌어도 끝난 결과 · 걷힌 크레딧을 돌려준다
 * (다시 받기에서 문이 거절하면 Team 이 「한줄로AI 에 시도 없음 = 못 만듦 · 0」으로 닫는다 · 엔진 0 · 차감 0) · 없으면 null = 처음 시도(문 → runAttempt).
 * ★ §26-2 ⑤ 덧칸을 받을 계정 = 그 요청자 대신 움직이는 계정(produceUser · 스위치 판정 전이라 계정만 고름 · 없음 = 덧칸 0)
 */
export async function priorAnswer(companyId: string, kind: AttemptKind, token: string, requester: ProduceRequester = null): Promise<Record<string, unknown> | null> {
  const row = await readAttempt(token);
  if (!row) return null;
  // 계정 조회 = 그 시도 계정에게만 보이는 덧칸이 있는 실패 답에서만 · 조회 실패 = 덧칸 없는 기본 답(기존 만들기 다시 받기가 계정 조회에 매이지 않는다)
  const needsViewer = row.company_id === companyId && row.kind === kind && row.state === 'failed' && !!(row.result as { extra?: unknown } | null)?.extra;
  const viewer = needsViewer ? await produceUser(companyId, requester).catch(() => null) : null;
  return existingAnswer(companyId, kind, token, viewer?.userId ?? null);
}

/**
 * ★ §26-8 0-1 kind video 의 계정 앞단 — 시도 전 거절을 시도 줄로 확정(설계 리뷰 4R · 5R):
 *   ① 몸 refuse {code: 'VIDEO_BLOCKED', message}(Team 이 지금 영상을 받을 수 없는 일이라 판정 · 계정 문 0)
 *   ② 문(스위치 · 계정) 거절 = 그 code · message
 *   → refuseAttempt 답(answer) · 아니면 계정(user = runAttempt 로)
 */
export async function videoAccountOrRefusal(companyId: string, requester: ProduceRequester, token: string, refuse: unknown): Promise<{ answer: Record<string, unknown> } | { user: BridgeUser }> {
  const viewerId = async () => (await produceUser(companyId, requester))?.userId ?? null;
  const r = refuse as { code?: unknown; message?: unknown } | null | undefined;
  if (r && r.code === 'VIDEO_BLOCKED') {
    const message = String(r.message ?? '').slice(0, 300) || '이 일은 지금 영상을 만들 수 없어요.';
    return { answer: await refuseAttempt(companyId, 'video', token, 'VIDEO_BLOCKED', message, await viewerId()) };
  }
  try {
    return { user: await produceAccount(companyId, requester) };
  } catch (err) {
    if (!(err instanceof ProduceRefusal)) throw err;
    return { answer: await refuseAttempt(companyId, 'video', token, err.code, err.message, await viewerId()) };
  }
}

/**
 * ★ §26-8 거절 줄 — 시도 줄을 failed 로 남겨(크레딧 0 · 계정 = 요청자 계정 또는 null) 같은 토큰의 다시 받기도 같은 답(Team 정리 일꾼이 끝없이 다시 묻지 않게).
 *   이미 줄이 있으면 그 줄로 답(ON CONFLICT DO NOTHING · 늦은 거절이 끝난 결과를 덮지 않는다).
 */
export async function refuseAttempt(companyId: string, kind: AttemptKind, token: string, code: string, message: string, userId: string | null): Promise<Record<string, unknown>> {
  await query(
    `INSERT INTO team_produce_attempts (attempt_token, company_id, kind, user_id, state, holder, lease_until, credits, error_code, error_text, ended_at)
     VALUES ($1, $2, $3, $4, 'failed', $5, now(), 0, $6, $7, now())
     ON CONFLICT (attempt_token) DO NOTHING`,
    [token, companyId, kind, userId, crypto.randomUUID(), code, message],
  );
  return existingAnswer(companyId, kind, token, userId);
}

async function existingAnswer(companyId: string, kind: AttemptKind, token: string, viewerUserId: string | null): Promise<Record<string, unknown>> {
  const row = await readAttempt(token);
  if (!row) return { state: 'unknown' };
  if (row.company_id !== companyId || row.kind !== kind) throw new ProduceRefusal(409, 'TOKEN_MISMATCH', '다른 만들기의 토큰이에요.');
  if (row.state === 'running' && (row as any).lease_over) {
    const u = await query(
      `UPDATE team_produce_attempts SET state = 'unknown', updated_at = now() WHERE attempt_token = $1 AND state = 'running' AND lease_until < now() RETURNING attempt_token`,
      [token],
    );
    if (u.rows.length) return { state: 'unknown' };
    const again = await readAttempt(token);   // 그새 끝 기록이 들어옴 = 그 상태로 답
    return again ? answerOf(again, viewerUserId) : { state: 'unknown' };
  }
  return answerOf(row, viewerUserId);
}

/**
 * 답 = 시도 줄 하나에서만 꾸린다(첫 답 · 다시 답이 늘 같다).
 * ★ §26-2 ⑤ 새 종류 실패 = 코드 · 문장 · 상태 · 크레딧 + 원장 덧칸(그 시도를 한 계정 = 지금 요청자의 계정일 때만 · 아니면 덧칸 0)
 */
export async function answerOf(row: AttemptRow, viewerUserId: string | null = null): Promise<Record<string, unknown>> {
  const credits = Number(row.credits) || 0;
  if (row.state === 'running' || row.state === 'unknown') return { state: row.state };
  if (row.state === 'failed') {
    const out: Record<string, unknown> = { state: 'failed', code: row.error_code || 'ENGINE_FAILED', message: row.error_text || '만들지 못했어요.', credits };
    const fr = row.result as { status?: unknown; extra?: Record<string, unknown> } | null;
    if (fr && typeof fr.status === 'number') out.status = fr.status;
    if (fr?.extra && viewerUserId && String(row.user_id) === viewerUserId) Object.assign(out, fr.extra);
    return out;
  }
  // ★ §26-8 영상 = 시도 줄은 접수 영수증 · 답은 일 줄(만드는 중 = running · 저장 = done + 차감 크레딧 · 실패 = 0)
  if (row.kind === 'video') return videoAnswerOf(await readVideoJob(row.company_id, String((row.result as { videoJobId?: unknown } | null)?.videoJobId ?? '')));
  return { state: 'done', credits, result: await materialize(row.kind, row.company_id, row.result ?? {}) };
}

/** 미리보기 HTML 에 한줄로AI 공개 주소를 기준으로(그림 · 글꼴이 한줄로AI 에서 온다) */
export function withBase(html: string, base: string): string {
  const tag = `<base href="${base.replace(/"/g, '')}/">`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${tag}`) : `${tag}${html}`;
}

/** DM 초안 미리보기(공개 뷰어 그대로 · 지워진 초안 = null) — 만들기 문 dm · 실행 문 dm_template 이 같이 쓴다 */
async function dmPreviewOf(dmId: string, companyId: string): Promise<{ title: string | null; preview: string } | null> {
  const dm = await getDmDetail(dmId, companyId);
  if (!dm) return null;
  let html: string;
  try { html = await renderDmViewerHtmlWithCustomer(dm, '/api/dm/v', null, companyId); } catch { html = renderDmViewerHtml(dm, '/api/dm/v'); }
  return { title: dm.title ?? null, preview: withBase(html, getPublicBaseUrl()) };
}

async function materialize(kind: AttemptKind, companyId: string, result: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (kind === 'dm') {
    const p = await dmPreviewOf(String(result.draftId), companyId);
    if (!p) return { ...result, gone: true, preview: null };
    return { draftId: result.draftId, ...p };
  }
  // ★ §26-4 다솜 템플릿 만들기 = 만들기 문 dm 과 같은 칸(draftId · title · preview)에 만들기 덧칸을 그대로 얹는다(Team 결과 판 · 시안 미리보기)
  if (kind === 'dm_template') {
    const dmId = String((result.dm as { id?: unknown } | null)?.id ?? '');
    const p = dmId ? await dmPreviewOf(dmId, companyId) : null;
    return { ...result, draftId: dmId || null, ...(p ?? { gone: true, preview: null }) };
  }
  if (kind === 'email') {
    const c: any = await getEmailCampaign(companyId, String(result.draftId));
    if (!c) return { ...result, gone: true, preview: null };
    return { draftId: result.draftId, subject: c.subject ?? null, title: c.name ?? null, preview: withBase(String(c.html_body ?? ''), getPublicBaseUrl()) };
  }
  // ★ §26-5 서윤 템플릿 메일 = 만들기 문 email 과 같은 칸(draftId · subject · title · preview) + 만들기 덧칸(제목 후보 · 미리 보기 글 · 점검)
  if (kind === 'email_template') {
    const id = String((result.campaign as { id?: unknown } | null)?.id ?? '');
    const c: any = id ? await getEmailCampaign(companyId, id) : null;
    if (!c) return { ...result, draftId: id || null, gone: true, preview: null };
    return { ...result, draftId: id, subject: c.subject ?? null, title: c.name ?? null, preview: withBase(String(c.html_body ?? ''), getPublicBaseUrl()) };
  }
  if (kind === 'poster') {
    const items = (Array.isArray(result.items) ? result.items : []) as PosterItem[];
    const images = [];
    for (const it of items) {
      if (!it.ok) { images.push({ i: it.i, templateId: it.templateId, ok: false, code: it.code, message: it.message, ...(it.use ? { use: it.use } : {}) }); continue; }
      const body = await posterBody(companyId, it);
      images.push(body
        ? { i: it.i, templateId: it.templateId, ok: true, assetId: it.assetId ?? null, mime: body.mime, base64: body.buffer.toString('base64'), note: it.note ?? null, ...(it.use ? { use: it.use } : {}) }
        : { i: it.i, templateId: it.templateId, ok: false, code: 'FILE_GONE', message: '그림 파일이 지워졌어요.' });
    }
    return { images };
  }
  return result;   // message · sns = 글
}

const MIME_OF: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

/** 포스터 그림 몸 — 저장 주소 → 임시 → 옮긴 영구(같은 임시 id 이름) 순 · Team 시안 이미지 꼴로(5MB 넘으면 JPEG 사본) */
export async function posterBody(companyId: string, it: Pick<PosterItem, 'url' | 'tempId'>): Promise<{ buffer: Buffer; mime: string } | null> {
  let abs: string | null = null;
  if (it.url) abs = inappImageLocalPath(it.url);
  if ((!abs || !fs.existsSync(abs)) && it.tempId) {
    const t = findTempFile(companyId, it.tempId);
    if (t) abs = t.absPath;
    else {
      const p = findPermanentByTempId(companyId, it.tempId);
      abs = p ? inappImageLocalPath(p.url) : null;
    }
  }
  if (!abs || !fs.existsSync(abs)) return null;
  const buffer = fs.readFileSync(abs);
  const mime = MIME_OF[path.extname(abs).toLowerCase()] || 'image/jpeg';
  return fitTeamImage(buffer, mime);
}

/** Team 시안 이미지 꼴(PNG · JPEG · WEBP · 5MB) — 넘으면 JPEG 품질 90 → 80 → 70(크기 그대로) */
export async function fitTeamImage(buffer: Buffer, mime: string): Promise<{ buffer: Buffer; mime: string } | null> {
  if (buffer.length <= TEAM_IMAGE_MAX_BYTES && ['image/png', 'image/jpeg', 'image/webp'].includes(mime)) return { buffer, mime };
  for (const quality of [90, 80, 70]) {
    const out = await sharp(buffer).jpeg({ quality }).toBuffer();
    if (out.length <= TEAM_IMAGE_MAX_BYTES) return { buffer: out, mime: 'image/jpeg' };
  }
  return null;
}

// ── 견적 · 템플릿 · 재료(다리 문) ─────────────────────────────────────

/** 견적 — DM · 이메일 = 화면 견적 처리 함수 그대로 · 포스터 = 체험 문 · AI 존 문 뒤 장 수 × 단가표 값 */
export async function produceQuote(user: BridgeUser, kind: 'dm' | 'email' | 'poster' | 'video' | 'viral', input: any): Promise<Record<string, unknown>> {
  const state = await getCreditState(user.companyId);
  const remaining = state.creditEnabled ? state.total : null;
  // ★ §26-9 업체 발송 = 0크레딧 · 문(누리 메일 준비 · 켜진 업체)만
  if (kind === 'viral') {
    const door = await viralSendDoor();
    if (door) return { blocked: true, code: door.code, message: door.message };
    return { credits: 0, remaining, creditEnabled: state.creditEnabled, trial: false };
  }
  // ★ §26-8 숏츠 CF = 문(AI 존 · 준비) 뒤 그 단계 단가 하나
  if (kind === 'video') {
    const door = await videoDoor(user);
    if (door) return { blocked: true, code: door.code, message: door.message };
    // form = 화면 견적 문(routes/video-cf.ts /quote)과 같은 서버 표(Team 일 서랍 칸 꼴)
    return {
      credits: getCreditCost(CF_PRICE_KEY[input?.stage === 'final' ? 'final' : 'draft']), remaining, creditEnabled: state.creditEnabled, trial: false,
      form: cfFormOf(),
    };
  }
  if (kind === 'poster') {
    const count = Math.min(POSTER_MAX, Math.max(1, Number(input?.count) || 1));
    const gate = await studioTrialGate(user.companyId, user);
    // ★ §26-7 C 수정 견적 = AI 존 문 뒤 1 × 수정 단가(체험 길 0 = 지금 수정 처리 함수가 체험을 보지 않음과 같음)
    if (input?.edit === true) {
      const { res, reply } = captureReply();
      if (await aiZonePlanBlockedFor(user.companyId, user, res, gate.plan)) return { blocked: true, code: String(reply.body?.code || 'PLAN_FEATURE_LOCKED'), message: String(reply.body?.error || '요금제에서 쓸 수 없는 기능이에요.') };
      return { credits: getCreditCost(CREDIT_SOURCE.edit), remaining, creditEnabled: state.creditEnabled, trial: false };
    }
    if (gate.trial) return { credits: 0, remaining, creditEnabled: state.creditEnabled, trial: true };
    const { res, reply } = captureReply();
    if (await aiZonePlanBlockedFor(user.companyId, user, res, gate.plan)) return { blocked: true, code: String(reply.body?.code || 'PLAN_FEATURE_LOCKED'), message: String(reply.body?.error || '요금제에서 쓸 수 없는 기능이에요.') };
    return { credits: count * getCreditCost(CREDIT_SOURCE.generate), remaining, creditEnabled: state.creditEnabled, trial: false };
  }
  const door = await produceDoor(user, kind);
  if (door) return { blocked: true, code: door.code, message: door.message };
  const materials = { ...(input?.materials ?? {}), version: 1, channel: kind };
  const r = await call(eventCampaignHandlers.materialsQuote, user, { materials });
  if (r.status !== 200) { const f = failOf(r) as { code: string; message: string }; return { blocked: true, code: f.code, message: f.message }; }
  const b = r.body ?? {};
  if (b.plan_locked) return { blocked: true, code: 'PLAN_FEATURE_LOCKED', message: '요금제에서 쓸 수 없는 기능이에요.' };
  return {
    credits: Number(b.total) || 0, remaining, creditEnabled: b.credit_enabled === true,
    gate: b.gate ?? null, maxCardImages: b.max_card_images ?? null, smtpConfigured: b.smtp_configured ?? null,
  };
}

/** 스튜디오 공개 템플릿 목록(은닉 프롬프트 0) + 그 회사 업종 칸 = Agent 의 고르기 재료 */
/** ★ 2026-12-16 C190 scope = Team 이 넘기는 사용자(지금 이 다리는 사용자를 넘기지 않는다 = userId null = 회사 값 · 지금 그대로) */
export async function produceTemplates(scope: BrandScope): Promise<Record<string, unknown>> {
  const templates = listTemplatesPublic().map((t) => ({ ...t, exampleUrl: `/api/image-studio/template-sample/${t.id}` }));
  const industryCategories = studioIndustryCategories(await brandIndustryOf(scope));
  // ★ §26-7 uses = 의뢰서 쓰임 표(이름 · 비율 · 채널 메모 · 프롬프트 0)
  return { templates, subOrder: SUB_ORDER, industryCategories, uses: designUsesPublic() };
}

/** 재료 사진 한 장 — 그 kind 의 라우트가 사진을 받는 자리와 같은 함수 · 답 = 그 자리의 열쇠 */
export async function produceAsset(
  user: BridgeUser, kind: ProduceKind, file: { buffer: Buffer; filename: string; mime: string },
  /** ★ §26-7 C-1 poster 만 · as = product(없음 · 지금 누끼) | base(그 일에서 만든 그림을 바탕으로 다시 올림 · 누끼 0 · 쓰임 하나) */
  opts: { as?: unknown; use?: unknown } = {},
): Promise<{ key: string } | DoorBlock> {
  const door = await produceDoor(user, kind);
  if (door) return door;
  if (kind === 'dm' || kind === 'email') {
    const r = storeDmImage(user.companyId, { buffer: file.buffer, originalName: file.filename, mimetype: file.mime });
    return r.ok ? { key: r.url } : { status: 400, code: 'BAD_IMAGE', message: r.error };
  }
  if (kind === 'sns') {
    const r = await call(snsHandlers.media, user, {}, { file: { buffer: file.buffer, originalname: file.filename } });
    if (r.status !== 200) { const f = failOf(r) as { code: string; message: string }; return { status: r.status, code: f.code, message: f.message }; }
    return { key: String(r.body?.media?.id ?? '') };
  }
  if (kind === 'poster' && opts.as === 'base') {
    const use = designUseOf(opts.use);
    if (!use) return { status: 400, code: 'BAD_INPUT', message: '그 그림의 쓰임을 알 수 없어요.' };
    const r = await addDesignBase(user.companyId, { buffer: file.buffer, mimetype: file.mime }, use);
    return r.ok ? { key: r.tempId } : { status: r.status, code: String(r.body.code || 'BAD_IMAGE'), message: String(r.body.error || '그림을 받지 못했어요.') };
  }
  if (kind === 'poster' && opts.as !== undefined && opts.as !== null && opts.as !== 'product') return { status: 400, code: 'BAD_INPUT', message: '사진 쓰임이 맞지 않아요.' };
  // ★ §26-8 숏츠 CF 제품 사진 = 누끼 없이 그대로(엔진이 사진 속 제품을 본다) → 임시 키
  if (kind === 'video') {
    const src = await addStudioSource(user.companyId, { buffer: file.buffer, mimetype: file.mime });
    return src.ok ? { key: src.tempId } : { status: src.status, code: String(src.body.code || 'BAD_IMAGE'), message: String(src.body.error || '사진을 받지 못했어요.') };
  }
  if (kind === 'poster') {
    const src = await addStudioSource(user.companyId, { buffer: file.buffer, mimetype: file.mime });
    if (!src.ok) return { status: src.status, code: String(src.body.code || 'BAD_IMAGE'), message: String(src.body.error || '사진을 받지 못했어요.') };
    // 스튜디오 화면과 같은 차례 = 올리기 뒤 늘 누끼(frontend/src/lib/studio-products.ts)
    const cut = await call(studioHandlers.removeBg, user, { sourceTempId: src.tempId });
    if (cut.status !== 200) { const f = failOf(cut) as { code: string; message: string }; return { status: cut.status, code: f.code, message: f.message }; }
    return { key: String(cut.body?.cutout?.tempId ?? '') };
  }
  return { status: 400, code: 'BAD_KIND', message: '사진을 받지 않는 종류예요.' };
}
