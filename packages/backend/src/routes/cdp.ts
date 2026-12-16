/**
 * ★ 한줄로 CDP (Customer Data Platform) API — D172 (2026-05-19)
 *
 * 자사몰 → 한줄로AI sync endpoint.
 * - 인증: X-Hanjullo-Key + X-Hanjullo-Secret 헤더 (requireCdpApiKey CT-19)
 * - 요금제: BUSINESS+ + cdp_events_per_month 한도 (CT-19에서 자동 게이팅)
 *
 * 운영 endpoint:
 *   POST /api/cdp/identify       — 회원 식별/upsert
 *   POST /api/cdp/event          — 행동 이벤트 기록
 *   POST /api/cdp/order          — 주문 sync + RFM 자동 갱신
 *   POST /api/cdp/bulk-import    — 초기 마이그레이션 (최대 1,000건/요청)
 *
 * 운영 모니터링 endpoint (회사 사용자 인증, 별도):
 *   GET  /api/cdp/recent-events  — 최근 이벤트 50건 (CdpSettingsPage 표시)
 *   GET  /api/cdp/usage          — 이번 달 API 호출 누적 + 한도
 *   POST /api/cdp/issue-key      — public/secret key 발급 또는 재발급 (raw 1회 노출)
 */

import { aiZonePlanBlocked } from '../utils/plan-guard';
import { Router, Request, Response, json } from 'express';
import { findLinkDefectDeep, findLinkDefectInText, webLinkReason, isUuid } from '../utils/normalize';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { authenticate } from '../middlewares/auth';
import { resolveOwnerScope } from '../utils/owner-scope';
import { requireCdpApiKey, requireCdpBrowserOrigin, requireCdpKeyOrBrowserOrigin, recordCdpApiCall, issueCdpKeyPair, isCdpEnabledForPlan, cdpFactCollectGate } from '../utils/cdp-auth';
import { listMallAutoOrigins } from '../utils/mall-origins';
import { requireCdpPluginKey } from '../utils/cdp-plugin-auth';   // ★ 1028 K8 플러그인 키(몰 하나 · 회원 토큰 발급만)
import { wooPluginMemberExternalId } from '../utils/woocommerce-client';
import { isValidBundleId } from '../utils/cdp-app-id';
import { identifyCustomer, parseConsentValue } from '../utils/cdp-identity';
import { trackEvent, ingestBrowserEvents } from '../utils/cdp-events';
import { syncOrder, bulkImport } from '../utils/cdp-orders';
// ★ D214+ (2026-05-24) CDP 진단 + multi-source 융합 신규 CT 6건
// (query import = line 67 영역에서 단일 등록 — duplicate import X)
import { buildCdpDiagnostics, buildCdpFunnel, buildCdpTimeline24h } from '../utils/cdp-diagnostics';
import { buildCdpActiveCustomers } from '../utils/cdp-active-customers';
import { groupCustomersByChannel, getCompanyChannelCapabilities } from '../utils/source-aware-channel-selector';
import { explainCdpDiagnostics } from '../utils/cdp-fusion-explainer';
// ★ D189 #4 (2026-05-22): Journey Step A/B/Bandit 트래킹 — SDK 호출용 endpoint
import { recordJourneyStepVariantReward } from '../utils/bandit-optimizer';
import { listProvidersForUI } from '../utils/provider-registry';
// ★ 2026-06-25 (gap 6): 회사별 버스트 rate limit — write 경로 폭주 1차 방어
import { cdpBurstLimit } from '../utils/cdp-burst-limit';
// ★ 2026-06-25 (gap 7): provider 등록은 app.ts registerAllProviders() 단일 출처로 이전
//   (기존 cafe24-client / naver-commerce-client side-effect import 제거 — 로드 순서 취약성 차단)
// ★ D178 (2026-05-19): 자체 호스팅 자사몰 Adapter (Harold 명시 — 카페24보다 자체 호스팅 위주)
import {
  customSelfHostedAdapter,
  issueCustomWebhookSecret,
  getCustomWebhookInfo,
  getCustomIntegrationByCompanyId,
  revokeCustomWebhookSecret,
} from '../utils/custom-self-hosted-adapter';
// ★ D175-A (2026-05-19): Web Push + In-app Message 채널
import {
  getVapidPublicKey,
  saveSubscription,
  revokeSubscription,
  sendPushCampaign, PushDuplicateError,
  countActiveSubscriptions,
  listPushCampaigns,
} from '../utils/web-push';
import { createInAppMessage, listInAppMessages, updateInAppMessage, deleteInAppMessage, isInAppMessageOwned, getActiveMessagesForCustomerV2, trackImpression, getMessageStatsBatch, setInAppAudienceFilter, sanitizeAppMessageColors, sanitizeActionUrl, sanitizeButtonsActionUrls, sanitizePosterSlidesActionUrls, parseInAppNotPublishable, INAPP_DRAFT_ON_LIVE_ERROR, INAPP_TEMPLATE_ALLOWED_BLOCKS, filterBlocksForTemplate, sanitizeInAppDesign, settleInAppPublish, prebakeInAppMessage, inAppAppReady } from '../utils/inapp-message';
// ★ 2026-07-18 P3 에셋 라이브러리 — 업로드 자동 등재 + 플랜별 용량 한도
import { registerAsset, getStorageUsage, isAssetsTableMissing } from '../utils/assets';
// ★ D215+ (2026-05-25) 인앱 메시지 압도적 강화 CT-77~84
import { generateInAppMessagePackage, listQuickStartCards } from '../utils/inapp-ai-generator';
import { efficacyNote } from '../utils/copy-benefit-detector';
// ★ 2026-07-06 인앱 표시 가능성 게이트 — 표시할 곳 없는 고객의 크레딧 낭비 차단 (네이버 단독 등)
import { getInAppDisplayEligibility } from '../utils/inapp-display-eligibility';
import { countSegment, describeSegment } from '../utils/inapp-segment-matcher';
import { buildEditorPreviewCustomers, listAvailableVariables, extractUsedInAppVariables, getInAppCustomerForBrowser, renderTextForCustomer, renderBlocksForCustomer } from '../utils/inapp-personalization';
import { brandIndustryOf, brandKitRawOf, requestBrandScope, withScopedBrandName } from '../utils/brand-scope';   // ★ 2026-12-16 C190 브랜드 범위 CT
import { createVariant, listVariantsWithStats, declareWinnerIfReady, setVariantStatus , VariantOfVariantError } from '../utils/inapp-variant-optimizer';
import { explainInAppMessage } from '../utils/inapp-explainer';
import {
  buildInAppFunnel,
  buildHourlyDistribution,
  buildHeatmap,
  buildDeviceBreakdown,
  buildTopMessages,
  buildInAppOverview,
  buildIdentifiedViewers,
} from '../utils/inapp-funnel-stats';
import {
  quickActionAIRefine,
  quickActionTimeOptimize,
  quickActionSegmentRefine,
} from '../utils/inapp-quick-action';
import { query } from '../config/database';
import { deliverWebhookToCompanies } from '../utils/cdp-webhook-delivery';
import { checkCredit, isChargedByKey, chargedKeysAmong, InsufficientCreditError } from '../utils/ai-credit';
import { sanitizeLineProducts, lineProductsKey, sanitizeLineReads, applyLineReads, oneLineInflightKey } from '../utils/one-line-facts';   // ★ 2026-10-05 한줄로 시그니처
// ★ 2026-10-17 한 줄 단계 모달(설계서 docs/2026-10-17-oneline-steps-modal-design.md §3-12) — 인앱도 같은 돈 계약(시도 토큰 · 잠금 · 결과 뒤 1회 차감)
import { buildLineStepsEventText } from '../utils/one-line-steps';
import { getLineTemplate } from '../utils/design-core/line-templates';   // ★ 2026-10-17 템플릿 캠페인
import { lineTemplateBrand, LineTemplateError } from '../utils/line-template-run';
import { getLineComposition, draftLineCook, buildLineCookInapp, lineCookManual } from '../utils/one-line-ct';   // ★ 2026-10-22 한줄 CT 구성 5종
import { runLineCookOrder } from '../utils/one-line-ct/order';   // ★ 2026-10-23 돈 순서 한 곳
import { prepareLineStepsRequest, isLineStepsReqError, resolveLineStepsDelivery } from '../utils/line-steps-context';
import { placeInAppLineMaterials, type LineInAppMessage } from '../utils/line-materials';
import { linePinnedPrimary, type LineMallCard } from '../utils/line-mall-cards';
import { resolveIntegrationActor } from '../utils/integration-scope';
import { singleFlight } from '../utils/inflight-lock';
import { restoreUploadFileName } from '../utils/mms-image-fit';
// ★ 2026-09-26 한줄로 V2 R1-03(Codex 7차 2R) — 같은 인앱 메시지의 게시 PUT 직렬화(공용 잠금 CT)
import { withKeyedLock, uuidLockKey } from '../utils/keyed-lock';
// ★ 2026-09-26 한줄로 V2 R1-30 — 키 재발급 뒤 카페24 스크립트태그 재맞춤
import { resyncCafe24ScriptTagsForCompany } from '../utils/cafe24-scripttag';
// ★ 2026-09-26 한줄로 V2 R1-49 — 인앱 개인화는 확인된 회원만(회원 토큰 발급·검증 CT)
import { issueCdpMemberToken, isCdpMemberConfirmed } from '../utils/cdp-member-token';
import { getCreditCost } from '../utils/ai-credit-calc';
import { getServePath, parseFitOption } from '../utils/image-serve';
import { trustedImageHosts } from '../utils/brand-image-resolver';   // ★ C116-B D6 편집기 거울 = 서버 목록
// ★ 2026-11-05 인앱 포스터 재구성 §3-9 예시 갤러리 · §3-2 서빙 관문
import { findInAppExample, findInAppExampleImage, listInAppExamplesForGallery } from '../utils/inapp-examples';
import { parseInAppClientCaps } from '../utils/inapp-message';
import { buildInAppWebviewPage } from '../utils/inapp-webview-page';
import { randomUUID } from 'crypto';

import { publicErrorText, respondUserError, UserFacingError, uploadErrorText } from '../utils/http-error';
import { parsePageParams, parseQueryInt } from '../utils/normalize';   // ★ C105 H4(R59) 주소 · SQL 숫자 값 CT
import { storeCodeForConnect } from '../utils/integration-scope';   // ★1028 N6 연결 분류코드

const router = Router();

// ★ 2026-06-25 (gap 6): CDP write 버스트 한도 — 회사당 50req/10초(보수적). bulk-import는 제외(월 한도+1000건 캡).
const cdpWriteBurst = cdpBurstLimit(50, 10_000);
// ★ 2026-09-27 한줄로 V2 R179 — 브라우저 적재는 방문자(익명 id · 없으면 IP) 단위(쇼핑객 합산으로 막히지 않게)
const cdpIngestBurst = cdpBurstLimit(50, 10_000, (req, companyId) => `${companyId}:v:${String((req.body || {}).anonymous_id || req.ip || '')}`);
// ★ 2026-09-27 한줄로 V2 R317 — 공개 변이 보상 기록은 방문자·변이당 30분 2회(클릭 1 + 전환 1). 옛: 제한이 없어 반복 호출만으로 밴딧 보상이 늘었다.
const cdpVariantTrackOnce = cdpBurstLimit(2, 30 * 60_000, (req, companyId) => `${companyId}:jv:${req.params.variantId}:${String((req.body || {}).anonymous_id || req.ip || '')}`);

// ════════════════════════════════════════════════════════════════════
// 외부 API (X-Hanjullo-Key + X-Hanjullo-Secret 인증)
// ════════════════════════════════════════════════════════════════════

// ════════════════════════════════════════════════════════════════════
// ★ D226+ (2026-05-29) v0.3.5-a — Auto-Capture batch ingestion endpoint
// §12 #5 — schema_version 'v1' 의무 + 7 분류 PII masking 자동 (이중 안전망)
// ════════════════════════════════════════════════════════════════════

router.post('/ingest', requireCdpBrowserOrigin, cdpIngestBurst, async (req: Request, res: Response) => {
  try {
    const { schema_version, anonymous_id, session_id, sent_at, events, member } = req.body || {};

    if (schema_version !== 'v1') {
      return res.status(400).json({
        success: false,
        error: `schema_version 'v1' 의무: 옛 값 = ${schema_version || '(누락)'}`,
        code: 'INVALID_SCHEMA_VERSION',
      });
    }

    if (!Array.isArray(events) || events.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'events 배열 비어 있음',
        code: 'EMPTY_EVENTS',
      });
    }

    if (events.length > 100) {
      return res.status(413).json({
        success: false,
        error: 'events 최대 100건/batch 한도 초과',
        code: 'BATCH_TOO_LARGE',
      });
    }

    const companyId = (req as any).cdpAuth?.companyId || (req as any).cdp?.companyId;
    if (!companyId) {
      return res.status(401).json({
        success: false,
        error: 'CDP API key 인증 실패',
        code: 'AUTH_FAILED',
      });
    }

    // ★ 정규화 적재 (CT-21 ingestBrowserEvents) — SDK type → 표준 event_name +
    //   identify 식별 + 익명→회원 소급. PII masking 2차 안전망은 함수 내부 normalizeBrowserEvent에서 수행.
    //   옛 inline INSERT는 없는 event_type/payload 컬럼 참조로 항상 503이었음.
    // ★ 2026-10-28 자사몰 대비 K4 — 브라우저는 고객을 잇기만 해서(고객 칸 · 소속 행 쓰기 0) 몰 분류코드를 찾지 않는다.
    //   소속 행은 몰 서버의 회원 정보 · 주문이 연동 행의 분류코드로 쓴다(옛 2026-09-18 Origin 분류코드 조회는 브라우저 identify 용이었다).
    const ingestResult = await ingestBrowserEvents(companyId, {
      anonymousId: anonymous_id || null,
      sessionId: session_id || null,
      schemaVersion: schema_version,
      sentAt: sent_at || null,
      events: events as Array<Record<string, any>>,
      // ★ 2026-10-04 SDK 가 매 전송에 싣는 회원 증명 — 검증은 ingestBrowserEvents 가 토큰으로 한다
      member: member && typeof member.external_id === 'string' && typeof member.member_token === 'string'
        ? { externalId: member.external_id, memberToken: member.member_token }
        : null,
    });

    return res.json({
      success: true,
      accepted: ingestResult.accepted,
      schema_version,
    });
  } catch (err: any) {
    // 월간 호출 한도 초과 — 429 (다른 endpoint와 동일 코드)
    if (err?.code === 'MONTHLY_LIMIT_EXCEEDED') {
      return res.status(429).json({
        success: false,
        error: '이번 달 CDP 호출 한도를 초과했습니다.',
        code: 'MONTHLY_LIMIT_EXCEEDED',
      });
    }
    // ★ db_alter_safety_net 룰 정합 — column / relation does not exist 분기
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({
        success: false,
        error: 'DB 마이그레이션 의무: 운영자에게 cdp_events ALTER 요청',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    if (msg.includes('relation') && msg.includes('does not exist')) {
      return res.status(503).json({
        success: false,
        error: '자사몰 활동 기록을 준비 중입니다. 잠시 후 다시 시도해 주세요.',
        code: 'DB_TABLE_MISSING',
      });
    }
    console.error('[CDP /ingest] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({
      success: false,
      error: '서버 오류. 잠시 후 재시도',
      code: 'INTERNAL_ERROR',
    });
  }
});

// POST /api/cdp/member-token — 회원 토큰 발급(★2026-09-26 한줄로 V2 R1-49 · 서버 간 호출 = 비밀키 인증)
//   몰 서버가 로그인한 회원의 external_id로 받아 페이지에 싣는다(SDK memberToken · body data-hjl-member-token).
//   이 토큰이 있어야 인앱 개인화 값(이름·등급·포인트 등)을 받는다. 유효기간 기본 1시간(최대 24시간).
//   ⛔ router.use(authenticate)(관리자 로그인) **앞**에 둔다 — 몰 서버는 로그인 없이 비밀키로만 부른다.
router.post('/member-token', requireCdpApiKey, async (req: Request, res: Response) => {
  const cdpAuth = req.cdpAuth!;
  const externalId = String(req.body?.external_id || '').trim();
  if (!externalId || externalId.length > 255) {
    return res.status(400).json({ success: false, error: 'external_id는 필수입니다(255자 이하).' });
  }
  try {
    const { token, expiresAt } = issueCdpMemberToken(cdpAuth.companyId, externalId, Number(req.body?.ttl_seconds) || undefined);
    return res.json({ success: true, member_token: token, expires_at: new Date(expiresAt * 1000).toISOString() });
  } catch (err: any) {
    console.error('[CDP /member-token] 발급 실패:', err?.message || err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(503).json({ success: false, error: '회원 토큰을 발급하지 못했습니다. 잠시 후 다시 시도해 주세요.', code: 'MEMBER_TOKEN_UNAVAILABLE' });
  }
});

// POST /api/cdp/plugin/member-token — 워드프레스 플러그인 1.0.3 의 회원 토큰 발급(★ 2026-10-28 자사몰 대비 K8 · D9 · K4 검증 수정 10)
//   키 = 몰 하나의 플러그인 키(전권 CDP 비밀키 아님) · 본문 = { host, user_id, ttl_seconds } · 회원 번호는 서버가 그 몰의 고정 식별자로 만든다
//   (도메인을 옮긴 몰도 서버 회원 연결과 같은 꼴) · 응답의 external_id 를 플러그인이 그대로 identify 에 쓴다(토큰의 회원 = 그 번호).
router.post('/plugin/member-token', requireCdpPluginKey, async (req: Request, res: Response) => {
  const integ = req.pluginIntegration!;
  const externalId = wooPluginMemberExternalId(integ, req.body?.host, req.body?.user_id);
  if (!externalId) {
    return res.status(400).json({ success: false, error: '이 몰 주소의 회원 번호가 아니에요.', code: 'PLUGIN_MEMBER_INVALID' });
  }
  try {
    const { token, expiresAt } = issueCdpMemberToken(integ.companyId, externalId, Number(req.body?.ttl_seconds) || undefined);
    return res.json({ success: true, member_token: token, external_id: externalId, expires_at: new Date(expiresAt * 1000).toISOString() });
  } catch (err: any) {
    console.error('[CDP /plugin/member-token] 발급 실패:', err?.message || err);
    if (respondUserError(res, err)) return;
    return res.status(503).json({ success: false, error: '회원 토큰을 발급하지 못했습니다. 잠시 후 다시 시도해 주세요.', code: 'MEMBER_TOKEN_UNAVAILABLE' });
  }
});

// POST /api/cdp/identify — 회원 식별 / upsert
router.post('/identify', requireCdpApiKey, cdpWriteBurst, async (req: Request, res: Response) => {
  const cdpAuth = req.cdpAuth!;
  try {
    const { external_id, email, phone, name, birth_date, gender, grade, address, custom_fields, sms_opt_in, marketing_consent } = req.body;
    if (!external_id) {
      await recordCdpApiCall(cdpAuth.companyId, 'identify', 400);
      return res.status(400).json({ success: false, error: 'external_id는 필수입니다.' });
    }

    const result = await identifyCustomer(cdpAuth.companyId, {
      serverVerified: true,   // ★ 1028 Codex R1 #5 몰 서버 비밀키 호출 = 브라우저 잇기의 근거
      source: cdpAuth.source,
      externalId: String(external_id),
      email,
      phone,
      name,
      birthDate: birth_date,
      gender,
      grade,
      address,
      customFields: custom_fields || {},
      // 마케팅 수신동의 — 자사몰이 보낸 명시값만 반영 (미전달 시 기존값 유지·신규는 false)
      smsOptIn: parseConsentValue(sms_opt_in ?? marketing_consent),
    });

    await recordCdpApiCall(cdpAuth.companyId, 'identify', 200);
    return res.json({
      success: true,
      customer_id: result.customerId,
      link_id: result.linkId,
      was_created: result.wasCreated,
      was_merged: result.wasMerged,
    });
  } catch (err: any) {
    console.error('[CDP /identify] 오류:', err);
    if (err instanceof UserFacingError) {   // ★ 1026 — 사용자 조건 오류 = 그 상태로 응답 · 기록(옛: 500 으로 셌다)
      await recordCdpApiCall(cdpAuth.companyId, 'identify', err.status);
      if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    }
    await recordCdpApiCall(cdpAuth.companyId, 'identify', 500);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'identify 처리 실패') });
  }
});

// POST /api/cdp/event — 행동 이벤트
router.post('/event', requireCdpApiKey, cdpWriteBurst, async (req: Request, res: Response) => {
  const cdpAuth = req.cdpAuth!;
  try {
    const { event_name, external_id, anonymous_id, properties, occurred_at } = req.body;
    if (!event_name) {
      await recordCdpApiCall(cdpAuth.companyId, 'event', 400);
      return res.status(400).json({ success: false, error: 'event_name은 필수입니다.' });
    }

    const result = await trackEvent(cdpAuth.companyId, {
      source: cdpAuth.source,
      eventName: String(event_name),
      externalId: external_id ? String(external_id) : undefined,
      anonymousId: anonymous_id ? String(anonymous_id) : undefined,
      properties: properties || {},
      occurredAt: occurred_at,
    });

    await recordCdpApiCall(cdpAuth.companyId, 'event', 200);
    return res.json({
      success: true,
      event_id: result.eventId,
      link_id: result.identityLinkId,
      customer_id: result.customerId,
    });
  } catch (err: any) {
    console.error('[CDP /event] 오류:', err);
    const status = err instanceof UserFacingError ? err.status : 500;   // ★ 2026-10-25 R10 — 글자 짐작 0 · 사용자 조건 = 오류 종류
    await recordCdpApiCall(cdpAuth.companyId, 'event', status);
    return res.status(status).json({ success: false, error: publicErrorText(err, 'event 처리 실패') });
  }
});

// POST /api/cdp/order — 주문 sync + RFM 갱신
router.post('/order', requireCdpApiKey, cdpWriteBurst, async (req: Request, res: Response) => {
  const cdpAuth = req.cdpAuth!;
  try {
    const { order_id, external_id, email, phone, name, status, total_amount, item_count, items, ordered_at, currency } = req.body;
    if (!order_id || !external_id || !status || total_amount === undefined || !ordered_at) {
      await recordCdpApiCall(cdpAuth.companyId, 'order', 400);
      return res.status(400).json({
        success: false,
        error: 'order_id, external_id, status, total_amount, ordered_at은 필수입니다.',
      });
    }

    const result = await syncOrder(cdpAuth.companyId, {
      serverVerified: true,   // ★ 1028 Codex R1 #5
      source: cdpAuth.source,
      orderId: String(order_id),
      externalId: String(external_id),
      email,
      phone,
      name,
      status: String(status),
      totalAmount: Number(total_amount),
      itemCount: item_count ? Number(item_count) : undefined,
      items,
      orderedAt: String(ordered_at),
      currency: currency || 'KRW',
    });

    await recordCdpApiCall(cdpAuth.companyId, 'order', 200);
    return res.json({
      success: true,
      customer_id: result.customerId,
      link_id: result.linkId,
      was_customer_created: result.wasCustomerCreated,
      rfm_updated: result.rfmUpdated,
    });
  } catch (err: any) {
    console.error('[CDP /order] 오류:', err);
    const status = err instanceof UserFacingError ? err.status : 500;   // ★ 2026-10-25 R10 — 글자 짐작 0
    await recordCdpApiCall(cdpAuth.companyId, 'order', status);
    return res.status(status).json({ success: false, error: publicErrorText(err, 'order 처리 실패') });
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D189 #4 (2026-05-22): Journey Step A/B/Bandit 트래킹 endpoint (SDK 호출용)
//   - cdpAuth (X-Hanjullo-Key + X-Hanjullo-Secret) 인증
//   - body: { clicked: 0|1, converted: 0|1 }
//   - 회사 격리: variant → step → journey → company_id 검증
//   - 기존 회사 admin 인증 endpoint(/api/ai/operator/journeys/variants/:variantId/track)와 별도
// ════════════════════════════════════════════════════════════════════

router.post('/journey-variants/:variantId/track', requireCdpKeyOrBrowserOrigin, cdpVariantTrackOnce, async (req: Request, res: Response) => {
  const cdpAuth = req.cdpAuth!;
  try {
    const { variantId } = req.params;
    if (!variantId || !/^[a-f0-9-]{36}$/i.test(variantId)) {
      await recordCdpApiCall(cdpAuth.companyId, 'event', 400);
      return res.status(400).json({ success: false, error: 'variantId 형식이 올바르지 않습니다.' });
    }

    // 회사 격리 검증 — variant → step → journey → company_id
    const own = await query(
      `SELECT 1 FROM journey_step_variants v
       JOIN journey_steps s ON v.step_id = s.id
       JOIN journeys j ON s.journey_id = j.id
       WHERE v.id = $1::uuid AND j.company_id = $2::uuid`,
      [variantId, cdpAuth.companyId]
    );
    if (own.rows.length === 0) {
      await recordCdpApiCall(cdpAuth.companyId, 'event', 404);
      return res.status(404).json({ success: false, error: 'variant를 찾을 수 없습니다.' });
    }

    const { clicked, converted } = req.body || {};
    const clickedN = Math.max(0, Math.min(1, Number(clicked) || 0));
    const convertedN = Math.max(0, Math.min(1, Number(converted) || 0));
    if (clickedN === 0 && convertedN === 0) {
      await recordCdpApiCall(cdpAuth.companyId, 'event', 400);
      return res.status(400).json({ success: false, error: 'clicked 또는 converted 중 최소 1건은 필수입니다.' });
    }

    await recordJourneyStepVariantReward(variantId, 0, clickedN, convertedN);
    await recordCdpApiCall(cdpAuth.companyId, 'event', 200);
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[CDP /journey-variants/track] 오류:', err);
    if (err instanceof UserFacingError) {   // ★ 1026 — 사용자 조건 오류 = 그 상태로 응답 · 기록(옛: 500 으로 셌다)
      await recordCdpApiCall(cdpAuth.companyId, 'event', err.status);
      if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    }
    await recordCdpApiCall(cdpAuth.companyId, 'event', 500);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'track 처리 실패') });
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D178 (2026-05-19) — 자체 호스팅 자사몰 Webhook (HMAC-SHA256 서명 인증)
//   Harold 명시 — "카페24보다 자체 호스팅 자사몰 위주". 회사 자체 자사몰이 webhook_secret 발급 후 POST 호출.
//   인증: X-Hanjullo-Company-Id 헤더 + X-Hanjullo-Signature (HMAC-SHA256 hex/base64)
// ════════════════════════════════════════════════════════════════════

router.post(
  '/webhook/custom',
  json({ limit: '1mb', verify: (req: any, _res, buf) => { req.rawBody = buf; } }),
  async (req: Request, res: Response) => {
    try {
      const companyIdHeader = req.headers['x-hanjullo-company-id'];
      const eventHeader = req.headers['x-hanjullo-event'];
      const signatureHeader = req.headers['x-hanjullo-signature'];

      const companyId = Array.isArray(companyIdHeader) ? companyIdHeader[0] : companyIdHeader;
      const event = Array.isArray(eventHeader) ? eventHeader[0] : (eventHeader || req.body?.event);
      const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;

      if (!companyId || !event) {
        return res.status(400).json({ success: false, error: 'X-Hanjullo-Company-Id와 X-Hanjullo-Event 헤더는 필수입니다.' });
      }
      if (!/^[a-f0-9-]{36}$/i.test(String(companyId))) {
        return res.status(400).json({ success: false, error: 'X-Hanjullo-Company-Id 형식이 올바르지 않습니다.' });
      }

      // webhook_secret 조회 + 서명 검증
      const integration = await getCustomIntegrationByCompanyId(String(companyId));
      if (!integration || !integration.webhookSecret) {
        return res.status(401).json({
          success: false,
          error: 'webhook_secret이 발급되지 않은 회사입니다. 한줄로 관리자 → 자사몰 연동(CDP)에서 발급받아주세요.',
        });
      }
      const rawBody = (req as any).rawBody || JSON.stringify(req.body);
      const isValid = customSelfHostedAdapter.verifyWebhookSignature(
        rawBody,
        String(signature || ''),
        integration.webhookSecret
      );
      if (!isValid) {
        console.warn('[Custom Webhook] 서명 검증 실패, company=', companyId, 'event=', event);
        return res.status(401).json({ success: false, error: 'X-Hanjullo-Signature 서명 검증에 실패했습니다.' });
      }

      // idempotency_key
      const resource = req.body?.resource || req.body || {};
      const idempotencyKey = customSelfHostedAdapter.buildIdempotencyKey(String(event), resource, req.body || {});

      // ★ 2026-10-27 자사몰 대비 K2-5 — 기록 · 중복 · 처리는 공용 수신 CT 하나(옛 인라인 기록 합침) · 기록 → 즉시 200 → 처리는 뒤
      const outcome = await deliverWebhookToCompanies({
        source: 'custom',
        companyIds: [String(companyId)],
        event: String(event),
        idempotencyKey,
        payload: req.body || {},
        mallId: 'self',
        logTag: 'Custom',
      });
      if (outcome.recorded === 0) return res.json({ success: true, duplicate: true });
      return res.json({ success: true });
    } catch (err: any) {
      console.error('[Custom Webhook] 오류:', err);
      if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
      return res.status(500).json({ success: false, error: publicErrorText(err, 'webhook 처리 실패') });
    }
  }
);

// ════════════════════════════════════════════════════════════════════
// ★ D175-A — Web Push 외부 API (SDK 호출, requireCdpApiKey 인증)
// ════════════════════════════════════════════════════════════════════

// GET /api/cdp/push/vapid-public-key — SDK가 구독 진행 시 활용 (인증 불요, 공개 키)
router.get('/push/vapid-public-key', (_req: Request, res: Response) => {
  const key = getVapidPublicKey();
  if (!key) return res.status(503).json({ success: false, error: 'VAPID 환경변수가 설정되지 않았습니다.' });
  return res.json({ success: true, vapid_public_key: key });
});

// POST /api/cdp/push/subscribe — SDK가 사용자 구독 등록
router.post('/push/subscribe', requireCdpKeyOrBrowserOrigin, async (req: Request, res: Response) => {
  const cdpAuth = req.cdpAuth!;
  try {
    const { subscription, external_id, anonymous_id, user_agent } = req.body;
    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      await recordCdpApiCall(cdpAuth.companyId, 'event', 400);
      return res.status(400).json({ success: false, error: 'subscription 형식이 올바르지 않습니다.' });
    }

    // customer 식별 (external_id 또는 anonymous_id)
    // ★ 2026-10-04 브라우저 호출은 회원 토큰이 이 회원과 맞을 때만 그 고객에 구독을 잇는다(전수점검 C1 같은 뿌리).
    //   옛: 공개키 + Origin 만으로 남의 회원 id 에 내 브라우저 구독을 붙여 그 고객에게 가는 푸시를 받아 볼 수 있었다.
    //   비밀키 서버 호출(미들웨어가 이미 검증)은 그대로. 토큰이 없으면 익명 구독으로 저장한다(구독 자체는 막지 않는다).
    const identityAllowed = isCdpMemberConfirmed(req.headers, cdpAuth.companyId, external_id, req.body?.member_token);
    let customerId: string | null = null;
    let identityLinkId: string | null = null;
    if (identityAllowed) {
      const linkRow = await query(
        `SELECT id, customer_id FROM cdp_identity_links
         WHERE company_id = $1::uuid AND source = $2 AND external_id = $3 LIMIT 1`,
        [cdpAuth.companyId, cdpAuth.source, String(external_id)]
      );
      if (linkRow.rows.length > 0) {
        identityLinkId = linkRow.rows[0].id;
        customerId = linkRow.rows[0].customer_id;
      }
    }

    const result = await saveSubscription({
      companyId: cdpAuth.companyId,
      customerId,
      identityLinkId,
      subscription,
      userAgent: user_agent,
    });
    await recordCdpApiCall(cdpAuth.companyId, 'event', 200);
    return res.json({ success: true, subscription_id: result.id, is_new: result.isNew });
  } catch (err: any) {
    console.error('[CDP /push/subscribe] 오류:', err);
    if (err instanceof UserFacingError) {   // ★ 1026 — 사용자 조건 오류 = 그 상태로 응답 · 기록(옛: 500 으로 셌다)
      await recordCdpApiCall(cdpAuth.companyId, 'event', err.status);
      if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    }
    await recordCdpApiCall(cdpAuth.companyId, 'event', 500);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'subscribe 처리 실패') });
  }
});

// POST /api/cdp/push/unsubscribe — SDK가 사용자 구독 해제
router.post('/push/unsubscribe', requireCdpKeyOrBrowserOrigin, async (req: Request, res: Response) => {
  const cdpAuth = req.cdpAuth!;
  try {
    const { endpoint } = req.body;
    if (!endpoint) {
      await recordCdpApiCall(cdpAuth.companyId, 'event', 400);
      return res.status(400).json({ success: false, error: 'endpoint는 필수입니다.' });
    }
    await revokeSubscription(cdpAuth.companyId, String(endpoint));
    await recordCdpApiCall(cdpAuth.companyId, 'event', 200);
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[CDP /push/unsubscribe] 오류:', err);
    if (err instanceof UserFacingError) {   // ★ 1026 — 사용자 조건 오류 = 그 상태로 응답 · 기록(옛: 500 으로 셌다)
      await recordCdpApiCall(cdpAuth.companyId, 'event', err.status);
      if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    }
    await recordCdpApiCall(cdpAuth.companyId, 'event', 500);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'unsubscribe 처리 실패') });
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D175-A — In-app Message SDK API (requireCdpApiKey)
// ════════════════════════════════════════════════════════════════════

// GET /api/cdp/inapp/active — SDK가 페이지 로드 시 호출, 현재 사용자에게 표시할 메시지 반환
// ★ D215+ V2 (2026-05-25) — 시간대 + 세그먼트 + variant 통합 검증 (CT-78 + CT-80 + CT-82)
// 인앱 이미지 저장 경로 (공개 서빙 + 인증 업로드 양쪽에서 참조)
const INAPP_IMAGE_BASE = process.env.INAPP_IMAGE_PATH || path.resolve('./uploads/inapp');
const INAPP_IMAGE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/cdp/inapp/image/:companyId/:filename — 인앱 이미지 공개 서빙 (자사몰 방문자 img 직접 GET, 인증 X)
//   ★ /uploads 정적 서빙이 없어 저장 URL이 404로 깨지던 문제 차단. mms-images.ts GET 서빙 패턴.
router.get('/inapp/image/:companyId/:filename', async (req: any, res: any) => {
  const { companyId, filename } = req.params;
  if (!INAPP_IMAGE_UUID.test(companyId)) return res.status(400).json({ success: false, error: '잘못된 요청' });
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(400).json({ success: false, error: '잘못된 파일명' });
  }
  const filePath = path.join(INAPP_IMAGE_BASE, companyId, filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ success: false, error: '이미지를 찾을 수 없습니다.' });
  const ext = path.extname(filename).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  // 자사몰(타 도메인)의 <img>로 로드 — helmet 기본 Cross-Origin-Resource-Policy: same-origin이 cross-origin 이미지를 막으므로 명시 허용
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  // ★ 2026-09-08 표시 기준(1400px) 변환본 서빙 — 원본 보존 + 캐시(utils/image-serve.ts).
  //   이번 접수의 1792×2400 · 2.4MB 이미지가 이 경로로 나가고 있었다. 변환 불필요·실패 시 원본 경로가 온다.
  //   Content-Type은 위에서 확장자로 정하고 변환본도 같은 확장자라 헤더는 그대로 유효하다.
  //   `?fit=1x1&bg=<hex>` = 상품 카드가 요청하는 비율 맞춤(형식 위반·미지원 값은 CT가 무시한다).
  res.sendFile(path.resolve(await getServePath(filePath, parseFitOption(req.query))));
});

// ★ 2026-11-05 §3-9 GET /api/cdp/inapp/example-image/:id/:slide — 예시 갤러리 그림 공개 서빙(인증 앞 · <img> 직접 GET).
//   id · 장 번호는 예시 표로만 검증(경로 조작 0) · 1400px 서빙본 · 주소 꼬리 ?v=수정 시각이라 긴 캐시.
router.get('/inapp/example-image/:id/:slide', async (req: any, res: any) => {
  const id = String(req.params.id || '');
  const slide = Number(req.params.slide);
  const ex = findInAppExample(id);
  if (!ex || !Number.isInteger(slide)) return res.status(404).json({ success: false, error: '예시 그림을 찾을 수 없습니다.' });
  const file = findInAppExampleImage(ex.id, slide);
  if (!file) return res.status(404).json({ success: false, error: '예시 그림을 찾을 수 없습니다.' });
  res.setHeader('Content-Type', file.mime);
  res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  // ★ 2026-11-08 C116 D9 · C116-B 옛 연동 앱 맞춤(?fit=inapp · 정사각 · 가운데 80% · 무대색) — 올린 그림 주소와 같은 CT 규칙(형식 위반 · 미지원 값 = 무시)
  res.sendFile(path.resolve(await getServePath(file.absPath, parseFitOption(req.query))));
});

// ★ 2026-11-08 C114 I-1 GET /api/cdp/inapp/webview — 앱 웹뷰 호스트(계약 v5) 정적 페이지(인증 앞 · 공개 · 데이터 0).
//   앱이 메시지 JSON 을 넣으면 웹 SDK 가 그린다 · 페이지의 API 호출 0(CSP connect-src 'none') · 기록 · 이동 · 닫기 = 다리.
router.get('/inapp/webview', (_req: any, res: any) => {
  const page = buildInAppWebviewPage(randomUUID().replace(/-/g, ''));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Security-Policy', page.csp);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(page.html);
});

router.get('/inapp/active', requireCdpKeyOrBrowserOrigin, async (req: Request, res: Response) => {
  const cdpAuth = req.cdpAuth!;
  try {
    const trigger = String(req.query.trigger || 'page_load');
    const externalId = req.query.external_id ? String(req.query.external_id) : undefined;
    const anonymousId = req.query.anonymous_id ? String(req.query.anonymous_id) : undefined;
    const seenRaw = req.query.seen ? String(req.query.seen) : '';
    const seenMessageIds = seenRaw ? seenRaw.split(',').filter(Boolean) : [];

    const reqChannel = req.query.channel === 'app' ? 'app' : 'web';
    // ★ 2026-11-05 §3-2 서빙 관문 — 클라이언트가 그릴 수 있는 것(없음 = 옛 SDK · 지금 앱 = 통짜 · 띠 메시지를 주지 않는다)
    const clientCaps = parseInAppClientCaps(req.query.caps);
    const messages = await getActiveMessagesForCustomerV2({
      companyId: cdpAuth.companyId,
      triggerEvent: trigger,
      externalId,
      anonymousId,
      // ★ 2026-07-16 (Codex 1R) — opt_out 억제의 identity_link 조회를 source로 한정 (/inapp/track과 동일 축)
      source: cdpAuth.source,
      seenMessageIds,
      channel: reqChannel,
      clientCaps,
    });

    // ★ 2026-07-17 CTA URL 서빙 정규화(전 채널) — 프로토콜 없는 도메인(www.xxx)을 https://로 보정.
    //   빠지면 SDK가 상대경로로 해석해 "몰도메인/www.poppon.co.kr"(404)로 이동 → CTA가 "안 가던" 근본.
    //   기존 메시지도 재저장 없이 즉시 복구(저장 sanitizeActionUrl과 동일 로직 재사용, DB 무변경).
    for (const m of messages as any[]) {
      if (m.actionUrl) m.actionUrl = sanitizeActionUrl(m.actionUrl);
      if (Array.isArray(m.buttons)) m.buttons = sanitizeButtonsActionUrls(m.buttons);
      // ★ 2026-07-21 포스터 캐러셀 슬라이드 CTA URL도 서빙 정규화(프로토콜 없는 도메인→https) — 2026-07-31 슬라이드 link_url 포함
      if (Array.isArray(m.posterSlides)) m.posterSlides = sanitizePosterSlidesActionUrls(m.posterSlides);
      // ★ 2026-07-31 이미지 클릭 링크도 동일 정규화
      if (m.imageLinkUrl) m.imageLinkUrl = sanitizeActionUrl(m.imageLinkUrl);
    }

    // web 채널 허용 형태 — 그 밖 형태(옛 배너 등)는 모달로 보정. 기존 메시지 포함, DB 무변경.
    // ★ 2026-07-18 P1: full_image(포스터형) 등재 — 빠지면 B형이 center_modal로 강제 변환돼 렌더가 어긋난다.
    if (reqChannel === 'web') {
      const WEB_OK = new Set(['center_modal', 'slide_in', 'toast', 'floating_button', 'full_image']);
      for (const m of messages as any[]) {
        const t = m.template || m.position;
        if (t && !WEB_OK.has(t)) m.template = 'center_modal';
      }
    }

    // ★ 2026-07-17 app 채널은 색상 필드를 단색 hex로 보정 — 네이티브 앱(Android/iOS) Color 파서가
    //   CSS 그라데이션(linear-gradient)에서 예외로 앱이 강제종료되던 근본 차단. 웹은 그라데이션 유지(DB 무변경).
    if (reqChannel === 'app') {
      for (const m of messages as any[]) sanitizeAppMessageColors(m);
    }

    // T3 (2026-06-11) — 자동 기동 개인화: 메시지들이 실제 쓰는 변수만 customer로 동봉 (식별 회원 한정)
    // ★ 2026-09-26 한줄로 V2 R1-49 — 개인화 값은 **확인된 회원**만: 서버 간 호출(비밀키 헤더 = 미들웨어가 이미 검증) 또는
    //   우리 서버가 서명한 회원 토큰(member_token)이 이 회사·이 회원과 맞을 때. 그 밖은 비개인화(아래 사전 치환 = "고객").
    //   옛: 공개키만 있으면 임의 external_id로 이름·등급·포인트·구매액을 받아 볼 수 있었다. 노출 대상 판정은 그대로다.
    const personalizationAllowed = isCdpMemberConfirmed(req.headers, cdpAuth.companyId, externalId, req.query.member_token);
    let customer: Record<string, any> | null = null;
    if (personalizationAllowed && externalId && messages.length > 0) {
      const usedVars = extractUsedInAppVariables(messages);
      if (usedVars.length > 0) {
        customer = await getInAppCustomerForBrowser(cdpAuth.companyId, externalId, usedVars).catch(() => null);
      }
    }

    // ★ 2026-07-08 서버 사전 치환 — 익명·미식별 방문자도 변수 공백("님,"/"회원님")이 안 나오게.
    //   이름 없으면 "고객", 빈 변수는 공백 정리. 식별 회원은 실제 값 그대로(회귀 0). SDK는 치환된 텍스트를 그대로 표시.
    if (messages.length > 0) {
      const renderCustomer: Record<string, any> = { ...(customer || {}) };
      if (!renderCustomer.name) renderCustomer.name = '고객';
      for (const m of messages as any[]) {
        if (typeof m.title === 'string') m.title = renderTextForCustomer(m.title, renderCustomer).rendered;
        if (typeof m.body === 'string') m.body = renderTextForCustomer(m.body, renderCustomer).rendered;
        if (Array.isArray(m.buttons)) {
          m.buttons = m.buttons.map((b: any) =>
            b && typeof b.label === 'string' ? { ...b, label: renderTextForCustomer(b.label, renderCustomer).rendered } : b,
          );
        }
        const blocksRaw = m.contentBlocks ?? m.content_blocks;
        if (blocksRaw != null) {
          const rendered = renderBlocksForCustomer(blocksRaw, renderCustomer);
          if ('contentBlocks' in m) m.contentBlocks = rendered;
          if ('content_blocks' in m) m.content_blocks = rendered;
        }
        // ★ 2026-07-21 포스터 캐러셀 슬라이드 개인화 (제목/본문/CTA 라벨) — 익명 폴백·식별 치환 동일 기준
        if (Array.isArray(m.posterSlides)) {
          m.posterSlides = m.posterSlides.map((s: any) => {
            if (!s || typeof s !== 'object') return s;
            const out: any = { ...s };
            if (typeof s.title === 'string') out.title = renderTextForCustomer(s.title, renderCustomer).rendered;
            if (typeof s.body === 'string') out.body = renderTextForCustomer(s.body, renderCustomer).rendered;
            // ★ 2026-09-29 인앱 만들기 개편 — 라벨 · 배너 윗줄도 같은 기준으로 치환(설계서 §1-2)
            if (typeof s.eyebrow === 'string') out.eyebrow = renderTextForCustomer(s.eyebrow, renderCustomer).rendered;
            if (typeof s.subtitle === 'string') out.subtitle = renderTextForCustomer(s.subtitle, renderCustomer).rendered;
            if (s.cta && typeof s.cta === 'object' && typeof s.cta.label === 'string') {
              out.cta = { ...s.cta, label: renderTextForCustomer(s.cta.label, renderCustomer).rendered };
            }
            return out;
          });
        }
      }
    }

    await recordCdpApiCall(cdpAuth.companyId, 'event', 200);
    // ★ 2026-11-05 §3-5 serverNow = 남은 시간 띠의 기준 시각(기기 시계 어긋남 보정 · 옛 SDK 는 모르는 칸이라 무시)
    return res.json({ success: true, messages, serverNow: new Date().toISOString(), ...(customer ? { customer } : {}) });
  } catch (err: any) {
    console.error('[CDP /inapp/active] 오류:', err);
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      await recordCdpApiCall(cdpAuth.companyId, 'event', 503);
      return res.status(503).json({
        success: false,
        error: 'DB 마이그레이션 필요: 운영자에게 cdp_inapp_messages ALTER 실행 요청 의무',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    if (err instanceof UserFacingError) {   // ★ 1026 — 사용자 조건 오류 = 그 상태로 응답 · 기록(옛: 500 으로 셌다)
      await recordCdpApiCall(cdpAuth.companyId, 'event', err.status);
      if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    }
    await recordCdpApiCall(cdpAuth.companyId, 'event', 500);
    return res.status(500).json({ success: false, error: publicErrorText(err, '조회 실패') });
  }
});

// POST /api/cdp/inapp/track — SDK가 impression/click/dismiss/opt_out 기록
// ★ D215+ (2026-05-25) — button_id / dwell_seconds 신규 컬럼 처리 + 503 안전망
// ★ 2026-07-16 — opt_out("다시 보지 않기") 추가: getActiveMessagesForCustomerV2가 영구 억제 근거로 사용
router.post('/inapp/track', requireCdpKeyOrBrowserOrigin, async (req: Request, res: Response) => {
  const cdpAuth = req.cdpAuth!;
  try {
    const { message_id, event_type, external_id, anonymous_id, button_id, dwell_seconds } = req.body;
    if (!message_id || !event_type) {
      await recordCdpApiCall(cdpAuth.companyId, 'event', 400);
      return res.status(400).json({ success: false, error: 'message_id와 event_type은 필수입니다.' });
    }
    let identityLinkId: string | null = null;
    let customerId: string | null = null;
    // ★ 2026-10-24 세 채널 구조체크 ⑨ — 회원에 잇는 것은 회원임을 증명한 요청만(구독 · 표시와 같은 판정). 옛: 공개 키만으로 남의 회원 id 에
    //   노출 · 클릭 · 「다시 보지 않기」를 적어 그 고객의 메시지를 끄거나 통계를 흔들 수 있었다. 증명 없는 요청은 기기 id(anonymous_id)로만 남고,
    //   노출 판정(getActiveMessagesForCustomerV2)이 기기 id 기록도 함께 세서 한 기기에서는 옛 동작 그대로다.
    if (isCdpMemberConfirmed(req.headers, cdpAuth.companyId, external_id, req.body?.member_token)) {
      const linkRow = await query(
        `SELECT id, customer_id FROM cdp_identity_links
         WHERE company_id = $1::uuid AND source = $2 AND external_id = $3 LIMIT 1`,
        [cdpAuth.companyId, cdpAuth.source, String(external_id)]
      );
      if (linkRow.rows.length > 0) {
        identityLinkId = linkRow.rows[0].id;
        customerId = linkRow.rows[0].customer_id;
      }
    }
    await trackImpression({
      companyId: cdpAuth.companyId,
      messageId: String(message_id),
      eventType: event_type,
      customerId,
      identityLinkId,
      anonymousId: anonymous_id || null,
      buttonId: button_id ? String(button_id).slice(0, 50) : null,
      dwellSeconds: typeof dwell_seconds === 'number' && dwell_seconds >= 0 ? Math.floor(dwell_seconds) : null,
    });
    await recordCdpApiCall(cdpAuth.companyId, 'event', 200);
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[CDP /inapp/track] 오류:', err);
    const msg = err?.message || '';
    // ★ P0-3 (2026-07-12) — message 소유 불일치(타사/임의 uuid) = 400 · ★ 2026-10-25 R10 = 오류 종류(trackImpression 이 상태를 든다 · 글자 짐작 0)
    if (err instanceof UserFacingError) {
      await recordCdpApiCall(cdpAuth.companyId, 'event', err.status);
      if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    }
    if (msg.includes('column') && msg.includes('does not exist')) {
      await recordCdpApiCall(cdpAuth.companyId, 'event', 503);
      return res.status(503).json({
        success: false,
        error: 'DB 마이그레이션 필요: 운영자에게 cdp_inapp_impressions ALTER 실행 요청 의무',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    await recordCdpApiCall(cdpAuth.companyId, 'event', 500);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'track 처리 실패') });
  }
});

// POST /api/cdp/bulk-import — 초기 마이그레이션 (최대 1,000건/요청)
router.post('/bulk-import', requireCdpApiKey, async (req: Request, res: Response) => {
  const cdpAuth = req.cdpAuth!;
  try {
    const { customers, orders } = req.body;
    if (!Array.isArray(customers) && !Array.isArray(orders)) {
      await recordCdpApiCall(cdpAuth.companyId, 'bulk-import', 400);
      return res.status(400).json({ success: false, error: 'customers 또는 orders 배열 중 하나는 필수입니다.' });
    }

    const result = await bulkImport(cdpAuth.companyId, {
      source: cdpAuth.source,
      customers: Array.isArray(customers) ? customers.map((c: any) => ({
        serverVerified: true,   // ★ 1028 Codex R1 #5
        source: c.source || cdpAuth.source,
        externalId: String(c.external_id || ''),
        email: c.email,
        phone: c.phone,
        name: c.name,
        birthDate: c.birth_date,
        gender: c.gender,
        grade: c.grade,
        address: c.address,
        customFields: c.custom_fields || {},
        smsOptIn: parseConsentValue(c.sms_opt_in ?? c.marketing_consent),
      })) : undefined,
      orders: Array.isArray(orders) ? orders.map((o: any) => ({
        serverVerified: true,   // ★ 1028 Codex R1 #5
        source: o.source || cdpAuth.source,
        orderId: String(o.order_id || ''),
        externalId: String(o.external_id || ''),
        email: o.email,
        phone: o.phone,
        name: o.name,
        status: String(o.status || ''),
        totalAmount: Number(o.total_amount || 0),
        itemCount: o.item_count,
        items: o.items,
        orderedAt: String(o.ordered_at || ''),
        currency: o.currency || 'KRW',
      })) : undefined,
    });

    const totalCount = result.customersImported + result.ordersImported;
    await recordCdpApiCall(cdpAuth.companyId, 'bulk-import', 200, Math.max(totalCount, 1));
    return res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[CDP /bulk-import] 오류:', err);
    if (err instanceof UserFacingError) {   // ★ 1026 — 사용자 조건 오류 = 그 상태로 응답 · 기록(옛: 500 으로 셌다)
      await recordCdpApiCall(cdpAuth.companyId, 'bulk-import', err.status);
      if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    }
    await recordCdpApiCall(cdpAuth.companyId, 'bulk-import', 500);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'bulk-import 처리 실패') });
  }
});

// ════════════════════════════════════════════════════════════════════
// 운영 모니터링 endpoint (회사 사용자 일반 인증 — authenticate 미들웨어)
// ════════════════════════════════════════════════════════════════════

router.use(authenticate);

// GET /api/cdp/usage — 이번 달 API 호출 누적 + 한도
router.get('/usage', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });

    const result = await query(
      `SELECT
          p.cdp_events_per_month AS monthly_limit,
          COALESCE((
            SELECT SUM(call_count) FROM cdp_api_call_log
            WHERE company_id = c.id
              AND occurred_at >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'
              AND COALESCE(status_code, 200) < 400   -- ★ R319 한도 판정(cdp-auth)과 같은 기준
          ), 0) AS used,
          c.cdp_api_key IS NOT NULL AS has_key,
          c.cdp_api_key AS public_key,
          c.cdp_api_key_issued_at AS issued_at,
          COALESCE(p.cdp_enabled, false) AS cdp_enabled,
          p.plan_code,
          p.plan_name
       FROM companies c
       LEFT JOIN plans p ON c.plan_id = p.id
       WHERE c.id = $1::uuid`,
      [companyId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    }
    const row = result.rows[0];
    // ★ 2026-10-28 자사몰 대비 K7 — 열림 판정 · 사실 수집 마감은 서버 값(화면이 요금제 글자로 다시 판정하지 않는다 · I11)
    const [cdpOpen, fact] = await Promise.all([isCdpEnabledForPlan(companyId), cdpFactCollectGate(companyId)]);
    return res.json({
      success: true,
      cdp_enabled: !!row.cdp_enabled,
      cdp_open: cdpOpen,
      collect_until: cdpOpen ? null : fact.allowed ? fact.collectUntil : null,
      collect_stopped: !cdpOpen && !fact.allowed,
      plan_code: row.plan_code,
      plan_name: row.plan_name,
      has_key: !!row.has_key,
      public_key: row.public_key || null,
      issued_at: row.issued_at,
      monthly_limit: row.monthly_limit,           // NULL = 무제한
      used: parseInt(row.used || '0'),
    });
  } catch (err: any) {
    console.error('[CDP /usage] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '조회 실패') });
  }
});

// GET /api/cdp/install-status — SDK 설치 후 첫 이벤트 수신 진단 (v0.3.5-b)
//   heartbeat 5단계는 SDK 클라이언트 로컬 mark(서버 미전송)라, 서버 관측 신호(수신 이벤트 타입)로 진단한다.
router.get('/install-status', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });

    const keyRow = await query(
      `SELECT cdp_api_key_issued_at FROM companies WHERE id = $1::uuid`,
      [companyId],
    );
    const keyIssuedAt = keyRow.rows[0]?.cdp_api_key_issued_at || null;

    // ★ 2026-08-10 Phase 0 — 자사몰(source)별 분리 집계 추가.
    //   기존 쿼리·응답 키는 그대로 둔다(additive) — 회사 단위 값을 보는 기존 소비처 무파손.
    //   연동 현황판이 몰 카드별 배지를 그리려면 회사 합계가 아니라 source별 실적이 필요하다(설계서 §2-3-1·§6).
    //   source는 trackEvent 필수 인자라 정상 적재분에는 항상 있다. 옛 행 대비 NULL은 'unknown'으로 묶는다.
    const bySourceRows = await query(
      `SELECT
         COALESCE(source, 'unknown') AS source,
         MIN(received_at) AS first_event_at,
         COUNT(*) AS total,
         COUNT(*) FILTER (WHERE received_at >= NOW() - INTERVAL '24 hours') AS count_24h,
         MAX(received_at) AS last_event_at,
         BOOL_OR(event_name = 'page_view') AS has_pageview,
         BOOL_OR(event_name = 'identify')  AS has_identify,
         BOOL_OR(event_name = 'consent')   AS has_consent,
         BOOL_OR(event_name = 'click')     AS has_click
       FROM cdp_events
       WHERE company_id = $1::uuid
       GROUP BY COALESCE(source, 'unknown')`,
      [companyId],
    );
    // ★ 2026-09-28 한줄로 V2 R102 — 회사 합계는 몰별 집계에서 합친다. 옛: 같은 회사 cdp_events 전 기간을 두 번 훑었다
    //   (회사 합계 1번 + 몰별 1번). 값은 같다(최초 = 몰별 최초의 최솟값 · 건수 = 합 · 신호 = 하나라도).
    const row = { first_event_at: null as any, total: 0, count_24h: 0, has_pageview: false, has_identify: false, has_consent: false, has_click: false };
    for (const r of bySourceRows.rows) {
      if (r.first_event_at && (!row.first_event_at || new Date(r.first_event_at) < new Date(row.first_event_at))) row.first_event_at = r.first_event_at;
      row.total += parseInt(r.total || '0');
      row.count_24h += parseInt(r.count_24h || '0');
      row.has_pageview = row.has_pageview || !!r.has_pageview;
      row.has_identify = row.has_identify || !!r.has_identify;
      row.has_consent = row.has_consent || !!r.has_consent;
      row.has_click = row.has_click || !!r.has_click;
    }
    const bySource: Record<string, {
      firstEventAt: string | null; lastEventAt: string | null;
      total: number; count24h: number;
      signals: { pageview: boolean; identify: boolean; consent: boolean; click: boolean };
    }> = {};
    for (const r of bySourceRows.rows) {
      bySource[String(r.source)] = {
        firstEventAt: r.first_event_at || null,
        lastEventAt: r.last_event_at || null,
        total: parseInt(r.total || '0'),
        count24h: parseInt(r.count_24h || '0'),
        signals: {
          pageview: !!r.has_pageview,
          identify: !!r.has_identify,
          consent: !!r.has_consent,
          click: !!r.has_click,
        },
      };
    }

    return res.json({
      success: true,
      keyIssuedAt,
      firstEventAt: row.first_event_at || null,
      // ★ 1028 K14 — 「데이터가 안 들어오나요?」 판정(키 발급 10분 뒤에도 0건) = 서버 값(화면은 시각을 계산하지 않는다 · I11)
      stalled: Number(row.total || 0) === 0 && !!keyIssuedAt && Date.now() - new Date(keyIssuedAt).getTime() > 10 * 60 * 1000,
      total: row.total,
      count24h: row.count_24h,
      signals: {
        pageview: !!row.has_pageview,
        identify: !!row.has_identify,
        consent: !!row.has_consent,
        click: !!row.has_click,
      },
      bySource,
    });
  } catch (err: any) {
    // db_alter_safety_net — cdp_events 신규 컬럼 미마이그레이션 시 503
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: 운영자에게 cdp_events ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /install-status] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '조회 실패' });
  }
});

// GET /api/cdp/allowed-origins — 브라우저 SDK 수집 허용 도메인 목록 (Origin allowlist)
router.get('/allowed-origins', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const r = await query(`SELECT cdp_allowed_origins FROM companies WHERE id = $1::uuid`, [companyId]);
    // ★ 1028 K12 — 몰 연동이 넣은 값(읽기 전용 · 해제하면 함께 빠짐)을 함께 준다
    return res.json({ success: true, origins: r.rows[0]?.cdp_allowed_origins || [], auto: await listMallAutoOrigins(companyId) });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: companies.cdp_allowed_origins ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /allowed-origins GET] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '조회 실패' });
  }
});

// POST /api/cdp/allowed-origins — 도메인 추가 (회사 관리자) body { origin }
router.post('/allowed-origins', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userType = req.user?.userType;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: '도메인 등록은 회사 관리자만 가능합니다.' });
    }
    const origin = String(req.body?.origin || '').trim().toLowerCase().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(origin)) {
      return res.status(400).json({ success: false, error: 'https:// 로 시작하는 주소만 넣을 수 있어요. (예: https://www.example.com)' });
    }
    await query(
      `UPDATE companies
         SET cdp_allowed_origins = ARRAY(SELECT DISTINCT unnest(COALESCE(cdp_allowed_origins, '{}'::text[]) || $2::text[])),
             updated_at = NOW()
       WHERE id = $1::uuid`,
      [companyId, [origin]],
    );
    const r = await query(`SELECT cdp_allowed_origins FROM companies WHERE id = $1::uuid`, [companyId]);
    return res.json({ success: true, origins: r.rows[0]?.cdp_allowed_origins || [] });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: companies.cdp_allowed_origins ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /allowed-origins POST] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '등록 실패' });
  }
});

// DELETE /api/cdp/allowed-origins — 도메인 삭제 (회사 관리자) body { origin }
router.delete('/allowed-origins', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userType = req.user?.userType;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: '도메인 삭제는 회사 관리자만 가능합니다.' });
    }
    const origin = String(req.body?.origin || '').trim().toLowerCase().replace(/\/+$/, '');
    // ★ 1028 K12 — 몰 연동이 넣은 값은 여기서 지우지 않는다(지워도 주기 갱신이 다시 넣는다 · 그 몰을 해제하면 함께 빠진다)
    if ((await listMallAutoOrigins(companyId)).includes(origin)) {
      return res.status(409).json({ success: false, error: '몰 연동이 넣은 도메인이에요. 그 몰 연동을 해제하면 함께 빠져요.', code: 'MALL_AUTO_ORIGIN' });
    }
    await query(
      `UPDATE companies SET cdp_allowed_origins = array_remove(COALESCE(cdp_allowed_origins, '{}'::text[]), $2), updated_at = NOW()
       WHERE id = $1::uuid`,
      [companyId, origin],
    );
    const r = await query(`SELECT cdp_allowed_origins FROM companies WHERE id = $1::uuid`, [companyId]);
    return res.json({ success: true, origins: r.rows[0]?.cdp_allowed_origins || [] });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: companies.cdp_allowed_origins ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /allowed-origins DELETE] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '삭제 실패' });
  }
});

// ═══════════════════════════════════════════════════════════
// 네이티브 앱 등록 (cdp_allowed_app_ids) — allowed-origins의 앱 버전
//   앱은 시크릿·Origin 없이 public key + 등록 번들ID로 인증(requireCdpAppId).
// ═══════════════════════════════════════════════════════════

// GET /api/cdp/allowed-app-ids — 네이티브 앱 키 인증 허용 번들ID 목록
router.get('/allowed-app-ids', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const r = await query(`SELECT cdp_allowed_app_ids FROM companies WHERE id = $1::uuid`, [companyId]);
    return res.json({ success: true, appIds: r.rows[0]?.cdp_allowed_app_ids || [] });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: companies.cdp_allowed_app_ids ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /allowed-app-ids GET] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '조회 실패' });
  }
});

// POST /api/cdp/allowed-app-ids — 번들ID 추가 (회사 관리자) body { appId }
router.post('/allowed-app-ids', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (req.user?.userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: '앱 등록은 회사 관리자만 가능합니다.' });
    }
    const appId = String(req.body?.appId || '').trim().toLowerCase();
    if (!isValidBundleId(appId)) {
      return res.status(400).json({ success: false, error: '앱 번들 ID 형식으로 넣어 주세요. (예: kr.poppon.app)' });
    }
    await query(
      `UPDATE companies
         SET cdp_allowed_app_ids = ARRAY(SELECT DISTINCT unnest(COALESCE(cdp_allowed_app_ids, '{}'::text[]) || $2::text[])),
             updated_at = NOW()
       WHERE id = $1::uuid`,
      [companyId, [appId]],
    );
    const r = await query(`SELECT cdp_allowed_app_ids FROM companies WHERE id = $1::uuid`, [companyId]);
    return res.json({ success: true, appIds: r.rows[0]?.cdp_allowed_app_ids || [] });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: companies.cdp_allowed_app_ids ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /allowed-app-ids POST] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '등록 실패' });
  }
});

// DELETE /api/cdp/allowed-app-ids — 번들ID 삭제 (회사 관리자) body { appId }
router.delete('/allowed-app-ids', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (req.user?.userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: '앱 삭제는 회사 관리자만 가능합니다.' });
    }
    const appId = String(req.body?.appId || '').trim().toLowerCase();
    await query(
      `UPDATE companies SET cdp_allowed_app_ids = array_remove(COALESCE(cdp_allowed_app_ids, '{}'::text[]), $2), updated_at = NOW()
       WHERE id = $1::uuid`,
      [companyId, appId],
    );
    const r = await query(`SELECT cdp_allowed_app_ids FROM companies WHERE id = $1::uuid`, [companyId]);
    return res.json({ success: true, appIds: r.rows[0]?.cdp_allowed_app_ids || [] });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: companies.cdp_allowed_app_ids ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /allowed-app-ids DELETE] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '삭제 실패' });
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D175-A — Web Push 회사 admin 운영 endpoint
// ════════════════════════════════════════════════════════════════════

// GET /api/cdp/push/stats — 구독자 수 + 최근 발송 캠페인 이력
router.get('/push/stats', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const stats = await countActiveSubscriptions(companyId);
    const campaigns = await listPushCampaigns(companyId, 20);
    return res.json({ success: true, stats, campaigns });
  } catch (err: any) {
    console.error('[CDP /push/stats] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '조회 실패') });
  }
});

// POST /api/cdp/push/send — 회사 admin이 Web Push 발송 (BUSINESS+ 자동 게이팅, isCdpEnabledForPlan)
router.post('/push/send', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    // ★ 2026-10-24 세 채널 구조체크 ⑦ — 관리자 판정 = 인앱과 같은 CT(슈퍼관리자 포함) · 발송 = 서버 요금제 문(구독 만료 · 정지 포함 · 옛: 요금제 코드만 봤다)
    if (resolveOwnerScope(req)) {
      return res.status(403).json({ success: false, error: 'Web Push 발송은 회사 관리자만 가능합니다.' });
    }
    if (await aiZonePlanBlocked(req, res)) return;
    const cdpEnabled = await isCdpEnabledForPlan(companyId);
    if (!cdpEnabled) {
      return res.status(403).json({ success: false, error: 'Web Push는 유료 요금제 가입 후 이용 가능합니다.', code: 'PLAN_FEATURE_LOCKED' });
    }

    const { title, body, url, icon, badge } = req.body;
    if (!title || !body) return res.status(400).json({ success: false, error: '제목과 내용을 모두 적어 주세요.' });
    // ★2026-09-22 링크 결함 = 발송 차단. 푸시는 눌렀을 때 이동할 주소가 핵심이라 오타면 기능이 없는 것과 같다.
    const pushLinkDefect = webLinkReason(url, '이동 주소는') || findLinkDefectInText(body, '내용의 링크는');
    if (pushLinkDefect) {
      return res.status(400).json({ success: false, error: pushLinkDefect, code: 'LINK_DEFECT' });
    }
    const result = await sendPushCampaign(
      companyId,
      { title: String(title), body: String(body), url: url ? String(url) : undefined, icon: icon ? String(icon) : undefined, badge: badge ? String(badge) : undefined },
      userId || null
    );
    return res.json({ success: true, ...result });
  } catch (err: any) {
    // ★ 2026-09-27 한줄로 V2 R103 — 중복 발송 거절
    if (err instanceof PushDuplicateError) return res.status(409).json({ success: false, error: err.message, code: 'PUSH_DUPLICATE' });
    console.error('[CDP /push/send] 오류:', err);
    const status = err instanceof UserFacingError ? err.status : 500;   // ★ 2026-10-25 R10 — 글자 짐작 0
    return res.status(status).json({ success: false, error: publicErrorText(err, 'Push 발송 실패') });
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D175-A — In-app Message 회사 admin CRUD
// ════════════════════════════════════════════════════════════════════

router.get('/inapp', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (resolveOwnerScope(req)) return res.status(403).json({ success: false, error: '인앱 메시지는 회사 관리자만 이용할 수 있습니다.' });
    const channelRaw = req.query.channel ? String(req.query.channel) : undefined;
    const channel = channelRaw === 'web' || channelRaw === 'app' ? channelRaw : undefined;
    const messages = await listInAppMessages(companyId, channel, resolveOwnerScope(req));
    // 메시지별 통계 추가 — ★ 2026-09-28 한줄로 V2 R104: 쿼리 한 번(CT getMessageStatsBatch · 옛 N+1)
    const statsById = await getMessageStatsBatch(companyId, messages.map((m) => m.id));
    // ★ 2026-09-29 인앱 만들기 개편(설계서 §1-4) — 게시 과금 이력. 편집기가 초안을 게시할 때 확인 창을 띄울지 이 값으로 정한다
    //   (첫 저장 = 게시였던 옛 흐름과 달리 초안은 id 가 먼저 생기므로 "새 메시지인가"로는 판정할 수 없다).
    const chargedKeys = await chargedKeysAmong(companyId, messages.map((m) => `inapp-publish:${m.id}`));
    const withStats = messages.map((m) => ({
      ...m,
      stats: statsById.get(String(m.id)),
      publish_charged: chargedKeys.has(`inapp-publish:${m.id}`),
    }));
    return res.json({ success: true, messages: withStats });
  } catch (err: any) {
    console.error('[CDP /inapp GET] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '조회 실패') });
  }
});

// ★ 2026-11-05 §3-9 GET /api/cdp/inapp/examples — 예시 갤러리 목록(그림이 준비된 예시만 · 회사 업종 · 편집기 시작 상태 · 스튜디오 재료)
router.get('/inapp/examples', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (resolveOwnerScope(req)) return res.status(403).json({ success: false, error: '인앱 메시지는 회사 관리자만 이용할 수 있습니다.' });
    const out = listInAppExamplesForGallery(await brandIndustryOf(requestBrandScope(req, companyId)));   // ★ 1216 C190 업종 = 요청 계정 범위
    return res.json({ success: true, ...out });
  } catch (err: any) {
    console.error('[CDP /inapp/examples] 오류:', err);
    if (respondUserError(res, err)) return;
    return res.status(500).json({ success: false, error: publicErrorText(err, '예시를 불러오지 못했어요') });
  }
});

// ★ 2026-11-05 §3-6 GET /api/cdp/inapp/dm-links — [내 DM 참여 페이지 연결] 고르기 창(게시된 참여 DM · 경품 · 재고 DM = blocked)
router.get('/inapp/dm-links', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (resolveOwnerScope(req)) return res.status(403).json({ success: false, error: '인앱 메시지는 회사 관리자만 이용할 수 있습니다.' });
    const { listInAppDmLinkCandidates } = await import('../utils/inapp-dm-link-policy');
    return res.json({ success: true, dms: await listInAppDmLinkCandidates(companyId) });
  } catch (err: any) {
    console.error('[CDP /inapp/dm-links] 오류:', err);
    if (respondUserError(res, err)) return;
    return res.status(500).json({ success: false, error: publicErrorText(err, 'DM 목록을 불러오지 못했어요') });
  }
});

// ★ 2026-07-06 인앱 표시 가능성 조회 — 상태 패널 + 프론트 생성 가드 (연동 플랫폼별 지원 + SDK 신호)
router.get('/inapp/display-eligibility', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (resolveOwnerScope(req)) return res.status(403).json({ success: false, error: '인앱 메시지는 회사 관리자만 이용할 수 있습니다.' });
    const eligibility = await getInAppDisplayEligibility(companyId);
    return res.json({ success: true, eligibility });
  } catch (err: any) {
    console.error('[CDP /inapp/display-eligibility] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '조회 실패') });
  }
});

// ★ 2026-11-08 C118 B3 앱 화면 준비 — [반영] 뒤 편집기가 「앱 화면 준비 중 → 준비됨」(서빙과 같은 사본 · 굽기 대상 전부 구운 판 = ready)
router.get('/inapp/:id/app-ready', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const ownerId = resolveOwnerScope(req);
    if (ownerId) return res.status(403).json({ success: false, error: '인앱 메시지는 회사 관리자만 이용할 수 있습니다.' });
    if (!(await isInAppMessageOwned(companyId, req.params.id, ownerId))) {
      return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
    }
    return res.json({ success: true, status: await inAppAppReady(companyId, req.params.id) });
  } catch (err: any) {
    console.error('[CDP /inapp/:id/app-ready] 오류:', err);
    if (respondUserError(res, err)) return;   // R10 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '조회 실패') });
  }
});

// ★ 2026-11-08 C116-B D6 우리 그림으로 인정하는 호스트(서버 CT trustedImageHosts 그대로) — 편집기 「구버전 앱 모습」 거울이 짐작하지 않게(공개 호스트 이름만 · 비밀값 0)
router.get('/inapp/own-image-hosts', (req: Request, res: Response) => {
  if (!req.user?.companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
  return res.json({ success: true, hosts: Array.from(trustedImageHosts()) });
});

router.post('/inapp', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId || !userId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (resolveOwnerScope(req)) return res.status(403).json({ success: false, error: '인앱 메시지는 회사 관리자만 이용할 수 있습니다.' });
    if (await aiZonePlanBlocked(req, res)) return;   // ★ 2026-10-24 R2 — 게시비를 쓰는 주소 = 서버 요금제 문(구독 만료 · 정지 포함)
    const cdpEnabled = await isCdpEnabledForPlan(companyId);
    if (!cdpEnabled) {
      return res.status(403).json({ success: false, error: 'In-app 메시지는 유료 요금제 가입 후 이용 가능합니다.', code: 'PLAN_FEATURE_LOCKED' });
    }

    // ★2026-09-22 링크 결함 = 게시 차단(차감 앞). 인앱 메시지의 버튼·이미지 링크가 오타면
    //   게시는 되고 보는 사람이 눌렀을 때 안 열린다. 키 이름이 제각각이라 값으로 찾는다.
    const inappLinkDefect = findLinkDefectDeep(req.body, '링크는');
    if (inappLinkDefect) {
      return res.status(400).json({ success: false, error: inappLinkDefect, code: 'LINK_DEFECT' });
    }

    // ★ 종량제: 인앱 게시(확정) = 15, status=active 저장 시 최초 1회(멱등 inapp-publish:messageId). paused/archived 저장은 미과금.
    const willPublish = (req.body?.status ?? 'active') === 'active';
    // ★ 2026-07-06 표시 가능성 게이트 — 표시할 곳 없는 웹 인앱 게시 = 크레딧 차감 전 차단 (돈 낭비 방지, Harold 확정)
    //   channel 판정은 createInAppMessage와 동일('app' 외 전부 'web'). 게이트 실패는 격리 — 판정 오류로 게시 자체를 막지 않는다.
    if (willPublish && (req.body?.channel === 'app' ? 'app' : 'web') === 'web') {
      const elig = await getInAppDisplayEligibility(companyId).catch(() => null);
      if (elig && !elig.canCreateWeb) {
        return res.status(400).json({ success: false, error: elig.blockReasonWeb, code: 'INAPP_DISPLAY_UNAVAILABLE' });
      }
    }
    if (willPublish) await checkCredit(companyId, getCreditCost('inapp-publish'));
    const message = await createInAppMessage(companyId, userId, req.body);
    // ★ 2026-10-25 게시비 한 규칙(#92) — 걷지 못하면 게시를 되돌린다(새 메시지 = paused · PUT 과 같은 함수)
    if (message?.status === 'active') await settleInAppPublish(companyId, message.id, userId, 'paused');
    return res.json({ success: true, message });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
    }
    if (respondUserError(res, err)) return;
    const msg = err?.message || '';
    // ★ 2026-10-25 R10 — 혜택 자리 미입력 = 오류 종류(400 · BENEFIT_PLACEHOLDER_UNEDITED)가 위 respondUserError 로 나간다
    // ★ 2026-09-29 게시 조건 미달(설계서 §1-4) — 편집기가 결함 자리(칸 · 장)로 데려간다
    const notPublishable = parseInAppNotPublishable(msg);
    if (notPublishable) {
      return res.status(400).json({ success: false, error: notPublishable.message, code: 'INAPP_NOT_PUBLISHABLE', defect: notPublishable });
    }
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: 운영자에게 cdp_inapp_messages ALTER(badge_text) 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /inapp POST] 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, '생성 실패') });
  }
});

router.put('/inapp/:id', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const ownerId = resolveOwnerScope(req);
    if (ownerId) return res.status(403).json({ success: false, error: '인앱 메시지는 회사 관리자만 이용할 수 있습니다.' });
    // ★ 2026-10-24 R2 — 게시(active · 게시비)로 바꿀 때만 서버 요금제 문 · 멈춤 · 보관 · 내용 고치기는 만료 뒤에도 열어 둔다
    if (req.body?.status === 'active' && (await aiZonePlanBlocked(req, res))) return;
    if (!(await isInAppMessageOwned(companyId, req.params.id, ownerId))) {
      return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
    }
    // ★ 2026-09-26 한줄로 V2 R1-03(Codex 7차 1R·2R 구조 정정) — 게시 과금은 **보상 순서**로, **메시지 단위 한 줄**로 한다.
    //   옛: 먼저 active로 바꾸고 뒤에서 차감을 시도해 실패해도 게시가 유지됐다(무료 게시).
    //   1R "전환 앞 과금"은 과금 뒤 메시지가 사라지면 복구가 없었고(게시 없는 과금), URL id 원문 키는 UUID 표기만 바꾸면 재과금됐다.
    //   인앱 수정 CT는 자체 연결이라 한 트랜잭션으로 못 묶는다 → ①정규 id·이전 상태를 읽고 미과금이면 잔액 확인 ②게시
    //   ③게시로 넘어간 경우에만 정규 id 키로 과금 ④과금 실패면 게시를 이전 상태로 되돌리고 거절. "과금됐는데 게시 안 됨"은 생길 수 없다.
    //   2R: 같은 메시지의 PUT은 공용 잠금 CT로 한 줄로 선다(A 게시 → B 조회 → A 되돌림 → B 재게시 = 무과금 게시가 없게).
    //   상태를 생략한 내용 수정은 게시가 아니다 — 과금·되돌림 없음. 게시 요청인데 이전 상태를 못 읽으면 503(모르는 상태로 진행하지 않는다).
    const wantsActive = req.body?.status === 'active';
    return await withKeyedLock('inapp-publish', uuidLockKey(String(req.params.id)), async () => {
      let prevStatus: string | null = null;
      if (wantsActive) {
        let row: any;
        try {
          const chRes = await query(
            `SELECT id, channel, status FROM cdp_inapp_messages WHERE id = $1::uuid AND company_id = $2::uuid`,
            [req.params.id, companyId],
          );
          row = chRes.rows[0];
        } catch (stateErr: any) {
          console.error('[CDP /inapp PUT] 이전 상태 조회 실패:', stateErr?.message || stateErr);
          if (respondUserError(res, stateErr)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
          return res.status(503).json({ success: false, error: '메시지 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.', code: 'INAPP_STATE_UNKNOWN' });
        }
        if (!row) return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
        const canonicalId = String(row.id);
        prevStatus = String(row.status);
        // ★ 2026-07-06 표시 가능성 게이트 — 웹 메시지를 active로 저장(게시/재개)할 때만.
        //   paused/archived 저장은 통과(중단은 언제나 허용). 판정 오류는 격리(수정 자체를 막지 않음).
        const msgChannel = row.channel === 'app' ? 'app' : 'web';
        if (msgChannel === 'web') {
          const elig = await getInAppDisplayEligibility(companyId).catch(() => null);
          if (elig && !elig.canCreateWeb) {
            return res.status(400).json({ success: false, error: elig.blockReasonWeb, code: 'INAPP_DISPLAY_UNAVAILABLE' });
          }
        }
        // 게시로 넘어가는데 아직 과금 전이면 잔액을 먼저 본다(흔한 잔액 부족을 게시 전에 막는다 · 부족 = InsufficientCreditError → 402).
        if (prevStatus !== 'active') {
          if (!(await isChargedByKey(companyId, `inapp-publish:${canonicalId}`))) {
            await checkCredit(companyId, getCreditCost('inapp-publish'));
          }
        }
      }
      const message = await updateInAppMessage(companyId, req.params.id, req.body, ownerId);
      if (!message) return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
      // ★ 종량제: 게시로 넘어간 경우에만 과금(멱등 inapp-publish:{정규 id} — POST·앞선 게시에서 이미 과금됐으면 duplicate = 0).
      //   이미 active인 메시지의 내용 수정·상태 생략 수정은 게시가 아니라 과금을 시도하지 않는다.
      const publishing = wantsActive && prevStatus !== null && prevStatus !== 'active' && message.status === 'active';
      // ★ 2026-10-25 게시비 한 규칙(#92) — POST 와 같은 함수(걷지 못하면 이전 상태로 되돌리고 402 · 503)
      if (publishing) await settleInAppPublish(companyId, message.id, req.user?.userId, prevStatus as any);
      // ★ 2026-11-08 C118 B3 게시 중 메시지 [반영] = 바로 굽기(앱 화면 준비 · 기다리지 않음 · 대상 = 앱 채널 묶음만 · 게시로 넘어간 건 위 정산 끝이 부른다)
      else if (message.status === 'active') void prebakeInAppMessage(companyId, message.id);
      // ★ 2026-11-05 §3-3 통짜 [반영]이 멈춘 문구 변형 수(편집기가 그대로 알린다)
      return res.json({ success: true, message, variants_paused: message.variantsPaused });
    });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
    }
    if (respondUserError(res, err)) return;
    const msg = err?.message || '';
    // ★ 2026-10-25 R10 — 혜택 자리 미입력 = 오류 종류(400 · BENEFIT_PLACEHOLDER_UNEDITED)가 위 respondUserError 로 나간다
    // ★ 2026-09-29 게시 중 메시지에 도착한 초안 저장 = 거절(게시 · 과금 상태를 되돌리지 않는다)
    if (msg === INAPP_DRAFT_ON_LIVE_ERROR) {
      return res.status(409).json({ success: false, error: '게시 중인 메시지는 자동 저장하지 않습니다. [반영]으로 적용해 주세요.', code: 'INAPP_DRAFT_ON_LIVE' });
    }
    // ★ 2026-09-29 게시 조건 미달 — 수정 CT 가 결과 행으로 판정하고 트랜잭션을 되돌린 뒤 throw(상태·내용 모두 그대로 · 과금 전)
    const notPublishable = parseInAppNotPublishable(msg);
    if (notPublishable) {
      return res.status(400).json({ success: false, error: notPublishable.message, code: 'INAPP_NOT_PUBLISHABLE', defect: notPublishable });
    }
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: 운영자에게 cdp_inapp_messages ALTER(badge_text) 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /inapp PUT] 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, '수정 실패') });
  }
});

// 타겟 추출 filter를 인앱 메시지 표시 대상으로 저장 (P3 — 비-문자 타겟추출)
router.put('/inapp/:id/audience-filter', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const ownerId = resolveOwnerScope(req);
    if (ownerId) return res.status(403).json({ success: false, error: '인앱 메시지는 회사 관리자만 이용할 수 있습니다.' });
    const raw = req.body?.filter;
    const filter = raw && typeof raw === 'object' && Object.keys(raw).length > 0 ? raw : null;
    const ok = await setInAppAudienceFilter(companyId, req.params.id, filter, ownerId);
    if (!ok) return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: 운영자에게 cdp_inapp_messages ALTER(audience_filter) 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /inapp audience-filter] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '저장 실패') });
  }
});

router.delete('/inapp/:id', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const ownerId = resolveOwnerScope(req);
    if (ownerId) return res.status(403).json({ success: false, error: '인앱 메시지는 회사 관리자만 이용할 수 있습니다.' });
    const ok = await deleteInAppMessage(companyId, req.params.id, ownerId);
    if (!ok) return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[CDP /inapp DELETE] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '삭제 실패') });
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D215+ (2026-05-25) 인앱 메시지 압도적 강화 — 신규 endpoint 12건
//   설계서 §5 명시 8건 + Frontend 통합 보조 4건 (overview / top-messages / quick-start-cards / available-variables)
//   모든 endpoint = 회사 admin 권한 + BUSINESS+ 게이팅 + DB ALTER 503 안전망
// ════════════════════════════════════════════════════════════════════

// 인앱 이미지 업로드 multer setup (INAPP_IMAGE_BASE = 상단 공개 서빙 영역에 정의)
const INAPP_UPLOAD_LIMITS = { fileSize: 2 * 1024 * 1024, files: 1 };   // 2MB (인앱 이미지 = MMS 대비 크기 여유)
const inappImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: INAPP_UPLOAD_LIMITS,
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = file.mimetype.toLowerCase();
    const allowedExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
    const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
    if (allowedExts.includes(ext) && allowedMimes.includes(mime)) {
      cb(null, true);
    } else {
      cb(new Error('이미지 파일 (jpg/png/gif/webp)만 업로드 가능합니다.'));
    }
  },
});

// 인앱메시지 접근 = 회사 관리자 전용(공유 화면 특성) + 유료 플랜 게이팅 공통 헬퍼
async function ensureInAppAccess(req: Request, res: Response): Promise<{ companyId: string; userId: string; ownerId: string | null } | null> {
  const companyId = req.user?.companyId;
  const userId = req.user?.userId;
  const userType = req.user?.userType;
  if (!companyId || !userId) {
    res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    return null;
  }
  // ★ 인앱메시지 = 회사 관리자 전용 (담당자 다중 발행 시 공유 화면 겹침 — Harold 확정). 사용자 접근 차단.
  if (userType !== 'company_admin' && userType !== 'super_admin') {
    res.status(403).json({ success: false, error: '인앱 메시지는 회사 관리자만 이용할 수 있습니다.' });
    return null;
  }
  // ★ 2026-09-26 한줄로 V2 R285(같은 뿌리) — Express 4는 async 핸들러의 거절을 받지 않는다. 이 조회가 던지면 응답 없이 매달렸다 → JSON 500.
  let cdpEnabled = false;
  try {
    cdpEnabled = await isCdpEnabledForPlan(companyId);
  } catch (err: any) {
    console.error('[CDP inapp] 자격 확인 조회 실패:', err?.message || err);
    if (respondUserError(res, err)) return null;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    res.status(500).json({ success: false, error: '잠시 후 다시 시도해 주세요.' });
    return null;
  }
  if (!cdpEnabled) {
    res.status(403).json({ success: false, error: '인앱 메시지는 유료 요금제 가입 후 이용 가능합니다.', code: 'PLAN_FEATURE_LOCKED' });
    return null;
  }
  const isAdmin = userType === 'company_admin' || userType === 'super_admin';
  return { companyId, userId, ownerId: isAdmin ? null : userId };
}

// DB ALTER 503 분기 공통 헬퍼 (db_alter_safety_net 룰)
function handleDbMigrationError(err: any, res: Response, tableName: string): boolean {
  const msg = err?.message || '';
  if (msg.includes('column') && msg.includes('does not exist')) {
    res.status(503).json({
      success: false,
      error: `DB 마이그레이션 필요: 운영자에게 ${tableName} ALTER 실행 요청 의무`,
      code: 'DB_MIGRATION_PENDING',
    });
    return true;
  }
  return false;
}

// ★ 2026-10-10 한 줄 묻기(설계서 docs/2026-10-10-oneline-ask-design.md §3-2) — 인앱 한 줄 질문의 답(AI 0 · 차감 0). 문 = ensureInAppAccess(관리자 · CDP).
router.post('/inapp/ask', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  try {
    const { oneLineAskEnabled } = await import('../utils/one-line-facts');
    const { buildInappAsk, parseAskLine, LINE_ASK_DISABLED } = await import('../utils/one-line-ask');
    if (!oneLineAskEnabled(auth.companyId)) return res.status(404).json(LINE_ASK_DISABLED);
    if (!parseAskLine(req.body)) return res.status(400).json({ success: false, error: '물어볼 내용을 한 줄로 적어 주세요.' });
    return res.json({ success: true, answer: await buildInappAsk(auth.companyId, auth.userId) });
  } catch (err: any) {
    console.error('[CDP inapp ask] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '답을 준비하지 못했어요. 잠시 뒤 다시 물어봐 주세요.' });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 1. POST /api/cdp/inapp/ai-generate — 자연어 → 완전 메시지 자동 생성 (CT-77)
// ─────────────────────────────────────────────────────────────────────
router.post('/inapp/ai-generate', singleFlight('inapp-generate', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  // ★ 2026-10-24 R2 — 크레딧을 쓰는 주소 = 서버 요금제 문(구독 만료 · 정지 포함 · 한 줄 CT 구조체크 ②)
  if (await aiZonePlanBlocked(req, res)) return;
  try {
    // ★ 2026-07-06 표시 가능성 게이트 — AI 생성도 크레딧 소모라, 표시할 곳이 전혀 없으면(SDK 신호 0 + 표시 지원 연동 0) 차단.
    //   앱 SDK·자체몰 설치 회사는 SDK 신호로 통과. 판정 오류는 격리(생성을 막지 않음).
    const elig = await getInAppDisplayEligibility(auth.companyId).catch(() => null);
    if (elig && !elig.canCreateWeb) {
      return res.status(400).json({ success: false, error: elig.blockReasonWeb, code: 'INAPP_DISPLAY_UNAVAILABLE' });
    }
    const { objective, templateHint, event_text } = req.body;
    // ★ 2026-10-17 한 줄 단계 모달 — `steps` 칸이 온 한 줄 요청만(스위치 = 한 줄 보강 스위치 안에서만 · 그 밖 요청 = 아래 지금 그대로).
    //   돈 순서: 같은 시도 재요청 판정 → 금액 확정(화면 금액과 다르면 409) → 몰 재조회 → 잔액 확인 → 생성(묶음 · 안쪽 차감 0) → 재료 놓기 → 1회 차감(잔액 부족 = 402 · 결과 안 건넴).
    if (req.body?.one_line === true && req.body?.steps !== undefined) {
      const stepsNow = Date.now();
      const rawLine = typeof objective === 'string' ? objective.trim().slice(0, 2000) : '';
      const stepsOn = true;
      // 사진 글 조각 = 한 줄 지문에서만 뺀다(판정 응답의 line_fp 와 같은 지문 · 원장 접두가 갈리지 않게) · 원문은 그대로 생성기에
      const stepsReads = sanitizeLineReads(req.body?.read_texts);
      const steps = prepareLineStepsRequest(req.body, auth.companyId, rawLine, stepsReads === 'invalid' ? undefined : stepsReads, stepsNow, stepsOn);
      if (isLineStepsReqError(steps)) return res.status(steps.status).json({ success: false, error: steps.error, code: steps.code });
      if (!steps || !rawLine) return res.status(400).json({ success: false, error: '만들 내용을 한 줄로 적어 주세요.', code: 'LINE_STEPS_INVALID' });
      // ★ 2026-10-17 템플릿 캠페인 — 템플릿 칸이 온 단계 요청만(스위치 밖인데 오면 400)
      const tplSel = steps.body.template;
      const tplDef = tplSel ? getLineTemplate(tplSel.id) : null;
      // ★ 2026-10-22 한줄 CT — 구성 5종 id 가 오면 구성 조립(같은 돈 순서 · 인앱 한 장)
      const compDef = tplSel && !tplDef ? getLineComposition(tplSel.id) : null;
      const lineProducts = sanitizeLineProducts(req.body?.products);
      if (lineProducts === 'invalid' || (lineProducts && lineProducts.length > 1)) return res.status(400).json({ success: false, error: '고른 상품을 다시 확인해 주세요.', code: 'LINE_PRODUCTS_INVALID' });
      // 생성 입력 전부를 지문에(직접 상품 전부 · 대표 사진 · 주소 답 · 혜택)
      const stepsPayload = {
        objective: rawLine, templateHint: templateHint || null, products: lineProductsKey(lineProducts || []),
        benefit: steps.body.facts.benefit ?? null, manual: steps.body.manual, hero: steps.hero, ...(steps.heroAsIs ? { heroAsIs: true } : {}), link: steps.body.facts.link ?? null,
        // ★ 템플릿 요청 = 템플릿 · 배치 · 페이지도 지문에(1017 요청 키는 그대로)
        ...(tplSel ? { template: tplSel, page: steps.body.page } : {}),
        ...(compDef ? { rich: steps.body.rich } : {}),
      };
      // ★ 2026-10-23 옛 템플릿 4종 id 는 받지 않는다(화면은 구성 5종만 보낸다 · 열린 옛 탭 = 400 · A3)
      if (tplSel && !compDef) return res.status(400).json({ success: false, error: '고른 모양을 지금은 쓸 수 없어요. 화면을 새로 고친 뒤 구성을 다시 골라 주세요.', code: 'LINE_TEMPLATE_RETIRED' });
      // ★ 2026-10-23 돈 순서 = 한줄 CT 요리 주문 하나(설계서 docs/2026-10-23-oneline-ct-complete-design.md A2) · 여기는 만들기 · 응답만
      const actor = await resolveIntegrationActor(req.user);
      const brandScope = { companyId: auth.companyId, userId: auth.userId ?? null };   // ★ 1216 C190 요청 계정 범위
      const kitRaw = compDef ? (await brandKitRawOf(brandScope)) as Record<string, unknown> | null : null;
      const brand = compDef ? await lineTemplateBrand(brandScope, kitRaw) : null;
      let heroPlaced = false;
      const order = await runLineCookOrder({
        companyId: auth.companyId, userId: auth.userId, channel: 'inapp', steps, payload: stepsPayload,
        attemptLockKey: oneLineInflightKey(auth.companyId, 'inapp', steps.token),   // ★ 1024 세 채널 한 함수(옛: 라우트 안 글자)
        products: lineProducts, actor, pageCheck: !!compDef, nowMs: stepsNow,
        voiceFormRaw: req.body?.voice_form,   // ★ 2026-10-29 목소리 꼴 칸 답(판정 = 주문 한 곳)
        cook: async ({ cards, page }) => {
          const allCards: LineMallCard[] = [...cards, ...steps.manualCards];
          const delivery = await resolveLineStepsDelivery(brandScope, actor, steps, { channel: 'inapp', line: rawLine, cards: allCards });
          heroPlaced = !!delivery.hero;
          if (compDef) {
            // ★ 구성 요청 = 문구 AI 1회(묶음 · 안쪽 차감 0) + center_modal 한 장 조립(상품 · 사진 · 주소 = 구성이 놓는다 · 1017 끼우기 안 함)
            //   근거 글 = 사진 조각은 그대로 쓰기를 켰을 때만 숫자를 살린다(DM · 이메일과 같은 규칙)
            const groundLine = applyLineReads(rawLine, stepsReads === 'invalid' ? undefined : stepsReads, req.body?.read_licensed === true);
            const cm = lineCookManual(steps.body.manual, steps.body.rich.categories);
            const cook = await draftLineCook({
              composition: compDef, channel: 'inapp', companyId: auth.companyId, line: groundLine, ...brand!,
              pinnedPrimary: linePinnedPrimary(kitRaw), cards: [...cards, ...cm.cards].slice(0, 1), cardCategories: [],
              heroUpload: steps.hero, heroAsIs: steps.heroAsIs, proof: [], page,
              benefitAnswer: steps.body.facts.benefit, periodEnd: steps.body.facts.periodEnd ?? null, periodStart: steps.body.facts.periodStart ?? null, link: steps.body.facts.link ?? page?.url ?? delivery.link ?? null, rich: steps.body.rich,
            }, { userId: auth.userId, source: 'inapp-ai-generator' });
            const msg = buildLineCookInapp(cook);
            return {
              message: {
                ...msg,
                content_blocks: filterBlocksForTemplate(msg.template, msg.content_blocks),
                background_color: '#ffffff', text_color: '#111827',
                segment_conditions: {}, trigger_conditions: { event: 'page_load' }, personalization_vars: [],
                display_frequency: 'once_per_session', auto_dismiss_seconds: null, max_displays_per_user: null,
                send_start_hour: null, send_end_hour: null, allowed_weekdays: [0, 1, 2, 3, 4, 5, 6],
                animation: 'fade', is_ad: true, design: sanitizeInAppDesign({ motion: 'rich' }),
              } as unknown as Awaited<ReturnType<typeof generateInAppMessagePackage>>['message'],
              reasoning: '', progress_steps: [],
            } as Awaited<ReturnType<typeof generateInAppMessagePackage>>;
          }
          // 생성기는 바깥 묶음이 차감을 소유하면 안쪽에서 빼지 않는다(inapp-ai-generator isInCreditBundle) — 차감은 주문이 이 키로 1회
          const eventText = buildLineStepsEventText(rawLine, { benefit: steps.body.facts.benefit ?? null, textProducts: steps.textProducts });
          const pkg = await generateInAppMessagePackage({ companyId: auth.companyId, createdBy: auth.userId, objective: rawLine, templateHint, eventText });
          pkg.message = placeInAppLineMaterials(
            pkg.message as unknown as LineInAppMessage,
            { imageUrl: delivery.hero, linkUrl: delivery.link, card: allCards[0] ?? null },
            (template, blockType) => { const set = INAPP_TEMPLATE_ALLOWED_BLOCKS[template]; return !set || set.has(blockType); },
          ) as unknown as typeof pkg.message;
          return pkg;
        },
        adapter: { kind: 'return' },
      });
      if (order.kind === 'refused') return res.status(order.status).json({ success: false, error: order.error, code: order.code, ...(order.extra || {}) });
      if (order.kind !== 'made') return res.status(409).json({ success: false, error: '이 요청은 이미 처리됐어요. 다시 만들려면 [만들기]를 한 번 더 눌러 주세요.', code: 'ALREADY_DONE' });
      // ★ 2026-10-24 ② 결과 안내 = 뺀 상품 · 뺀 효능(서버 문장) · 효능 수는 응답 꾸러미에 싣지 않는다
      const { efficacyDropped: lineEffDropped, ...linePkg } = order.result;
      const lineEffNote = efficacyNote('generate', lineEffDropped || 0);
      const notes = [...order.excluded.map((e) => `상품${e.name ? ` "${e.name}"` : ''} 제외: ${e.reason}`), ...(lineEffNote ? [lineEffNote] : [])];
      console.log(`[one-line steps] inapp company=${auth.companyId} cost=${order.cost} completion=${order.completionDue} shown=${steps.body.meta.shown.join(',')} answered=${steps.body.meta.answered.join(',')} skipped=${steps.body.meta.skipped.join(',')} manual_cards=${steps.manualCards.length} hero=${heroPlaced ? 1 : 0}${compDef ? ` template=${compDef.id} page=${steps.body.page ? 1 : 0}` : ''}`);
      return res.json({ success: true, package: linePkg, one_line: { enabled: true, steps: { cost: order.cost, completion: order.completionDue }, notes, ...(compDef ? { template: { id: compDef.id, layout: 'page' } } : {}) } });
    }
    // ★ 2026-10-24 세 채널 구조체크 ⑧ — 한 줄 요청은 단계(한줄 CT 요리 주문) 한 길이다. 옛 1005 갈래(한 줄을 원문으로 옮겨 바로 만들기)는 지웠다
    //   (그 결과는 구성 · 재료 판 · 질문표 · 효능 판정을 안 지났다). 열린 옛 화면 = 400 · 새로 고치면 단계로 간다.
    if (req.body?.one_line === true) return res.status(400).json({ success: false, error: '화면을 새로 고친 뒤 한 줄을 다시 넣어 주세요.', code: 'LINE_STEPS_REQUIRED' });
    const pkg = await generateInAppMessagePackage({
      companyId: auth.companyId,
      createdBy: auth.userId,
      objective,
      templateHint,
      // ★ 2026-07-07(4) 행사 캠페인 — 행사 원문 기반 생성 (기재 혜택만 원문 그대로 통과)
      eventText: typeof event_text === 'string' ? event_text : undefined,
    });
    // ★ 2026-10-24 ② 결과 안내(서버 문장 · 근거 없는 효능을 뺀 수)
    const { efficacyDropped, ...pkgOut } = pkg;
    const effNote = efficacyNote('generate', efficacyDropped || 0);
    return res.json({ success: true, package: { ...pkgOut, ...(effNote ? { notes: [effNote] } : {}) } });
  } catch (err: any) {
    // ★ 2026-09-27 한줄로 V2 R246 — 크레딧 부족은 402(충전 안내 · 사전 확인과 성공 뒤 차감 확정 둘 다 여기로 온다)
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
    // ★ 2026-10-25 원장 쓰기 실패 = 결과 안 줌(503) · 사용자 조건 오류 = 그 상태
    if (respondUserError(res, err)) return;
    // ★ 2026-10-17 템플릿 생성 실패 = 정해 둔 상태 · 문장(차감 전)
    if (err instanceof LineTemplateError) {
      console.error(`[CDP inapp template] ${err.code} ${err.detail}`);
      return res.status(err.status).json({ success: false, error: err.message, code: err.code, ...(err.missing.length > 0 ? { missing: err.missing } : {}) });
    }
    console.error('[CDP /inapp/ai-generate] 오류:', err);
    if (handleDbMigrationError(err, res, 'cdp_inapp_messages')) return;
    return res.status(500).json({ success: false, error: publicErrorText(err, 'AI 생성 실패') });
  }
}));

// ─────────────────────────────────────────────────────────────────────
// 2. POST /api/cdp/inapp/explain — CTR 영향 요인 + 개선 추천 (CT-81)
// ─────────────────────────────────────────────────────────────────────
router.post('/inapp/explain', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  // ★ 2026-10-24 R2 — 크레딧을 쓰는 주소 = 서버 요금제 문(구독 만료 · 정지 포함 · 한 줄 CT 구조체크 ②)
  if (await aiZonePlanBlocked(req, res)) return;
  try {
    const { message_id } = req.body;
    if (!message_id) return res.status(400).json({ success: false, error: '메시지를 골라 주세요.' });
    if (!(await isInAppMessageOwned(auth.companyId, String(message_id), auth.ownerId))) {
      return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
    }
    const result = await explainInAppMessage(auth.companyId, String(message_id));
    return res.json({ success: true, result });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[CDP /inapp/explain] 오류:', err);
    if (handleDbMigrationError(err, res, 'cdp_inapp_messages')) return;
    return res.status(500).json({ success: false, error: publicErrorText(err, '설명을 만들지 못했어요') });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 3. POST /api/cdp/inapp/quick-action — 1-click 액션 (CT-84)
// ─────────────────────────────────────────────────────────────────────
router.post('/inapp/quick-action', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  // ★ 2026-10-24 R2 — 크레딧을 쓰는 주소 = 서버 요금제 문(구독 만료 · 정지 포함 · 한 줄 CT 구조체크 ②)
  if (await aiZonePlanBlocked(req, res)) return;
  try {
    const { message_id, action_type } = req.body;
    if (!message_id || !action_type) {
      return res.status(400).json({ success: false, error: '메시지와 동작을 골라 주세요.' });
    }
    if (!(await isInAppMessageOwned(auth.companyId, String(message_id), auth.ownerId))) {
      return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
    }
    let result;
    if (action_type === 'ai_refine') {
      result = await quickActionAIRefine(auth.companyId, String(message_id), auth.userId);
    } else if (action_type === 'time_optimize') {
      result = await quickActionTimeOptimize(auth.companyId, String(message_id));
    } else if (action_type === 'segment_refine') {
      result = await quickActionSegmentRefine(auth.companyId, String(message_id));
    } else {
      return res.status(400).json({ success: false, error: '할 수 없는 동작이에요.' });
    }
    return res.json({ success: true, result });
  } catch (err: any) {
    // ★ 2026-09-27 한줄로 V2 R257 — 변형의 변형 = 입력 오류
    if (err instanceof VariantOfVariantError) return res.status(400).json({ success: false, error: err.message, code: 'VARIANT_OF_VARIANT' });
    // ★ 2026-10-25 잔액 부족 402 · 읽지 못함 502 · 원장 쓰기 실패 503(AI 결과 정산 한 곳)
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[CDP /inapp/quick-action] 오류:', err);
    if (handleDbMigrationError(err, res, 'cdp_inapp_messages')) return;
    return res.status(500).json({ success: false, error: publicErrorText(err, '빠른 수정을 하지 못했어요') });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 5. GET /api/cdp/inapp/funnel-stats/:id — funnel + 시간대 + 히트맵 + 디바이스 (CT-83)
// ─────────────────────────────────────────────────────────────────────
router.get('/inapp/funnel-stats/:id', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  try {
    const messageId = req.params.id;
    if (!(await isInAppMessageOwned(auth.companyId, messageId, auth.ownerId))) {
      return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
    }
    const [funnel, hourly, heatmap, device] = await Promise.all([
      buildInAppFunnel(auth.companyId, messageId),
      buildHourlyDistribution(auth.companyId, messageId),
      buildHeatmap(auth.companyId, messageId),
      buildDeviceBreakdown(auth.companyId, messageId),
    ]);
    return res.json({
      success: true,
      funnel,
      hourly,
      heatmap,
      device,
    });
  } catch (err: any) {
    console.error('[CDP /inapp/funnel-stats] 오류:', err);
    if (handleDbMigrationError(err, res, 'cdp_inapp_impressions')) return;
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '단계별 통계를 불러오지 못했어요') });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 5-1. GET /api/cdp/inapp/viewers/:id — ★ 2026-07-06 식별 고객 열람 목록 + 익명 합산 (Harold 확정 절충안)
//   인앱은 익명 다수라 DM식 전 명단 불가 — 식별분만 목록, 나머지는 익명 N명 정직 합산.
// ─────────────────────────────────────────────────────────────────────
router.get('/inapp/viewers/:id', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  try {
    if (!(await isInAppMessageOwned(auth.companyId, req.params.id, auth.ownerId))) {
      return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
    }
    const result = await buildIdentifiedViewers(auth.companyId, req.params.id);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[CDP /inapp/viewers] 오류:', err);
    if (handleDbMigrationError(err, res, 'cdp_inapp_impressions')) return;
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '열람 고객 조회 실패') });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 6. POST /api/cdp/inapp/segment-preview — 세그먼트 매칭 customer 수 (CT-78)
// ─────────────────────────────────────────────────────────────────────
router.post('/inapp/segment-preview', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  try {
    const { segment_conditions } = req.body;
    if (!segment_conditions || typeof segment_conditions !== 'object') {
      return res.status(400).json({ success: false, error: '대상 조건을 골라 주세요.' });
    }
    const count = await countSegment(auth.companyId, segment_conditions);
    const description = describeSegment(segment_conditions);
    return res.json({ success: true, count, description });
  } catch (err: any) {
    console.error('[CDP /inapp/segment-preview] 오류:', err);
    if (handleDbMigrationError(err, res, 'customers')) return;
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '세그먼트 카운트 실패') });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 6-b. POST /api/cdp/inapp/preview-customers — 편집 미리보기 실고객 샘플 (CT-79)
//   2026-07-07(2): 하드코딩 샘플 영구 대체 — 타겟 최상단 실고객 + 등급별 실고객.
//   brand_accent = 회사 brand_kit 실설정 강조색 (미설정 = null) — 신규 메시지 기본 강조색용.
// ─────────────────────────────────────────────────────────────────────
router.post('/inapp/preview-customers', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  try {
    const raw = req.body?.segment_conditions;
    const segment = raw && typeof raw === 'object' ? raw : undefined;
    const customers = await buildEditorPreviewCustomers(auth.companyId, segment);
    const brandKit = await brandKitRawOf({ companyId: auth.companyId, userId: null });   // ★ 1216 C190 강조색 = 회사 공통 시각 칸
    const brandAccent = typeof brandKit?.accent_color === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(brandKit.accent_color.trim())
      ? brandKit.accent_color.trim()
      : null;
    return res.json({ success: true, customers, brand_accent: brandAccent });
  } catch (err: any) {
    console.error('[CDP /inapp/preview-customers] 오류:', err);
    if (handleDbMigrationError(err, res, 'customers')) return;
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '미리보기 샘플 조회 실패') });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 7. POST /api/cdp/inapp/variant — A/B variant 생성 / 목록 / Winner 자동 판정 (CT-80)
// ─────────────────────────────────────────────────────────────────────
router.post('/inapp/variant', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  try {
    const { action, parent_message_id, ...variantData } = req.body;
    // ★ 2026-10-24 세 채널 구조체크 ⑦ — 변형 만들기(켜진 채로 생긴다) · 켜기 = 새로 켜기 → 서버 요금제 문. 목록 · 끄기 · 승자 판정은 만료 뒤에도 연다.
    if ((action === 'create' || (action === 'set_status' && req.body?.status === 'active')) && (await aiZonePlanBlocked(req, res))) return;
    if (parent_message_id && !(await isInAppMessageOwned(auth.companyId, String(parent_message_id), auth.ownerId))) {
      return res.status(404).json({ success: false, error: '메시지를 찾을 수 없습니다.' });
    }
    if (action === 'create') {
      // ★ 2026-11-05 §3-3 — 라우트는 부모 모양을 모른다 → 원본 · 제목만 본다(본문 · 그림 필수 = createVariant 한 곳)
      if (!parent_message_id || !variantData.title) {
        return res.status(400).json({ success: false, error: '원본 메시지 · 제목 · 내용을 모두 넣어 주세요.' });
      }
      const newId = await createVariant(auth.companyId, auth.userId, {
        parentMessageId: String(parent_message_id),
        title: String(variantData.title),
        body: String(variantData.body ?? ''),
        template: variantData.template,
        image_url: variantData.image_url,
        buttons: variantData.buttons,
        background_color: variantData.background_color,
        text_color: variantData.text_color,
        animation: variantData.animation,
        variant_weight: variantData.variant_weight,
      });
      return res.json({ success: true, variantId: newId });
    } else if (action === 'list') {
      if (!parent_message_id) return res.status(400).json({ success: false, error: '원본 메시지를 골라 주세요.' });
      const stats = await listVariantsWithStats(auth.companyId, String(parent_message_id));
      return res.json({ success: true, variants: stats });
    } else if (action === 'set_status') {
      // ★ 2026-09-26 한줄로 V2 R1-45 — 변형 켜기·끄기(검토 뒤 노출 · 변형 행만 · 과금 없음)
      const variantId = String(req.body?.variant_id || '');
      const nextStatus = req.body?.status === 'active' ? 'active' : req.body?.status === 'paused' ? 'paused' : null;
      if (!parent_message_id || !isUuid(variantId) || !nextStatus) {
        return res.status(400).json({ success: false, error: '원본 메시지 · 변형안 · 상태를 다시 골라 주세요.' });
      }
      const changed = await setVariantStatus(auth.companyId, String(parent_message_id), variantId, nextStatus);
      if (!changed) return res.status(404).json({ success: false, error: '변형을 찾을 수 없습니다.' });
      return res.json({ success: true, status: nextStatus });
    } else if (action === 'declare_winner') {
      if (!parent_message_id) return res.status(400).json({ success: false, error: '원본 메시지를 골라 주세요.' });
      const result = await declareWinnerIfReady(auth.companyId, String(parent_message_id));
      return res.json({ success: true, result });
    } else {
      return res.status(400).json({ success: false, error: '할 수 없는 동작이에요.' });
    }
  } catch (err: any) {
    const notPublishable = parseInAppNotPublishable(err?.message || '');
    if (notPublishable) {
      return res.status(400).json({ success: false, error: notPublishable.message, code: 'INAPP_NOT_PUBLISHABLE', defect: notPublishable });
    }
    console.error('[CDP /inapp/variant] 오류:', err);
    if (handleDbMigrationError(err, res, 'cdp_inapp_messages')) return;
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '변형안을 처리하지 못했어요') });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 8. POST /api/cdp/inapp/upload-image — 이미지 업로드 (multer)
// ─────────────────────────────────────────────────────────────────────
router.post('/inapp/upload-image', (req: any, res: any) => {
  const uploadHandler = inappImageUpload.single('image');
  uploadHandler(req, res, async (err: any) => {
    if (err) return res.status(400).json({ success: false, error: uploadErrorText(err, INAPP_UPLOAD_LIMITS) });   // ★ 2026-10-25 Z5
    const auth = await ensureInAppAccess(req, res);
    if (!auth) return;
    const file = req.file as Express.Multer.File | undefined;
    if (!file) return res.status(400).json({ success: false, error: '이미지 파일 필수' });
    try {
      // ★ 2026-07-18 P3 — 플랜별 라이브러리 용량 한도 (테이블 미생성 환경 = 사용량 조회 실패 → 한도 검사 건너뜀, 업로드 무중단)
      try {
        const usage = await getStorageUsage(auth.companyId);
        if (usage.usedBytes + file.size > usage.limitBytes) {
          return res.status(400).json({
            success: false,
            error: `저장 공간이 가득 찼습니다 (${(usage.usedBytes / 1024 / 1024).toFixed(0)}MB / ${(usage.limitBytes / 1024 / 1024).toFixed(0)}MB). 라이브러리에서 안 쓰는 소재를 정리하거나 플랜을 올려주세요.`,
            code: 'ASSET_STORAGE_FULL',
          });
        }
      } catch (usageErr: any) {
        // cdp_assets 미생성 = 조용히 생략. 그 외 실패는 흔적을 남기되 업로드는 계속(무중단 원칙 — Codex A1)
        if (!isAssetsTableMissing(usageErr)) console.warn('[CDP /inapp/upload-image] 용량 확인 실패 — 한도 검사 생략:', usageErr?.message);
      }
      const companyDir = path.join(INAPP_IMAGE_BASE, auth.companyId);
      if (!fs.existsSync(companyDir)) fs.mkdirSync(companyDir, { recursive: true });
      const ext = path.extname(file.originalname).toLowerCase();
      const filename = `${uuidv4()}${ext}`;
      const filepath = path.join(companyDir, filename);
      fs.writeFileSync(filepath, file.buffer);
      const publicUrl = `/api/cdp/inapp/image/${auth.companyId}/${filename}`;
      // ★ 2026-07-18 P3 — 에셋 라이브러리 자동 등재 (부가 흐름 — 실패해도 업로드 성공 유지)
      registerAsset({
        companyId: auth.companyId,
        createdBy: auth.userId,
        kind: 'uploaded',
        origin: 'inapp',
        url: publicUrl,
        filename: restoreUploadFileName(file.originalname),   // ★ 1019 B-1005-4③ 같은 원인
        bytes: file.size,
        format: ext.replace('.', '') || null,
      }).catch(() => {});
      return res.json({ success: true, url: publicUrl, filename, size: file.size });
    } catch (e: any) {
      console.error('[CDP /inapp/upload-image] 오류:', e);
      if (respondUserError(res, e)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
      return res.status(500).json({ success: false, error: publicErrorText(e, '이미지 저장 실패') });
    }
  });
});

// ─────────────────────────────────────────────────────────────────────
// 9. GET /api/cdp/inapp/quick-start-cards — 빠른 시작 7 시나리오 (CT-77)
// ─────────────────────────────────────────────────────────────────────
router.get('/inapp/quick-start-cards', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  try {
    const cards = listQuickStartCards();
    return res.json({ success: true, cards });
  } catch (err: any) {
    console.error('[CDP /inapp/quick-start-cards] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '빠른 시작 카드 조회 실패') });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 10. GET /api/cdp/inapp/available-variables — Liquid 변수 드롭다운 (CT-79)
// ─────────────────────────────────────────────────────────────────────
router.get('/inapp/available-variables', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  try {
    // ★ 2026-07-02 회사 실데이터 필드만 노출 (CT-58 필터)
    const variables = await listAvailableVariables(auth.companyId);
    return res.json({ success: true, variables });
  } catch (err: any) {
    console.error('[CDP /inapp/available-variables] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '변수 목록 조회 실패') });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 11. GET /api/cdp/inapp/overview — 회사 전체 요약 5 metric + 격차 (CT-83)
// ─────────────────────────────────────────────────────────────────────
router.get('/inapp/overview', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  // 회사 전체 개요 집계 = 관리자 조회 영역
  if (auth.ownerId) return res.status(403).json({ success: false, error: '회사 전체 개요는 관리자만 조회할 수 있습니다.' });
  try {
    const ch = req.query.channel === 'web' || req.query.channel === 'app' ? req.query.channel : undefined;
    const overview = await buildInAppOverview(auth.companyId, ch);
    return res.json({ success: true, overview });
  } catch (err: any) {
    console.error('[CDP /inapp/overview] 오류:', err);
    if (handleDbMigrationError(err, res, 'cdp_inapp_messages')) return;
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '요약을 불러오지 못했어요') });
  }
});

// ─────────────────────────────────────────────────────────────────────
// 12. GET /api/cdp/inapp/top-messages — Top CTR 메시지 (CT-83)
// ─────────────────────────────────────────────────────────────────────
router.get('/inapp/top-messages', async (req: Request, res: Response) => {
  const auth = await ensureInAppAccess(req, res);
  if (!auth) return;
  // 회사 전체 상위 메시지 집계 = 관리자 조회 영역
  if (auth.ownerId) return res.status(403).json({ success: false, error: '회사 전체 순위는 관리자만 조회할 수 있습니다.' });
  try {
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 10, maxLimit: 50 }).limit;
    const ch = req.query.channel === 'web' || req.query.channel === 'app' ? req.query.channel : undefined;
    const top = await buildTopMessages(auth.companyId, limit, ch);
    return res.json({ success: true, messages: top });
  } catch (err: any) {
    console.error('[CDP /inapp/top-messages] 오류:', err);
    if (handleDbMigrationError(err, res, 'cdp_inapp_messages')) return;
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '성과 좋은 메시지를 불러오지 못했어요') });
  }
});

// GET /api/cdp/providers — 자사몰 wrapper 등록 목록 (CdpSettingsPage 표시용)
router.get('/providers', async (_req: Request, res: Response) => {
  try {
    const providers = listProvidersForUI();
    return res.json({ success: true, providers });
  } catch (err: any) {
    console.error('[CDP /providers] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '조회 실패') });
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D178 (2026-05-19) — 자체 호스팅 자사몰 webhook_secret 회사 admin endpoint
// ════════════════════════════════════════════════════════════════════

// GET /api/cdp/custom/info — 현재 회사 webhook_secret 발급 상태 (CdpSettingsPage 표시)
router.get('/custom/info', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const info = await getCustomWebhookInfo(companyId);
    return res.json({ success: true, ...info, companyId });
  } catch (err: any) {
    console.error('[CDP /custom/info] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '조회 실패') });
  }
});

// POST /api/cdp/custom/issue-secret — webhook_secret 발급/재발급 (raw secret 1회만 응답)
router.post('/custom/issue-secret', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userType = req.user?.userType;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: '연동 비밀 키는 회사 관리자만 발급할 수 있어요.' });
    }
    const cdpEnabled = await isCdpEnabledForPlan(companyId);
    if (!cdpEnabled) {
      return res.status(403).json({
        success: false,
        error: '자체 호스팅 자사몰 연동은 유료 요금제 가입 후 이용 가능합니다.',
        code: 'PLAN_FEATURE_LOCKED',
      });
    }
    const storeCode = await storeCodeForConnect(req.user, req.body?.store_code);   // ★1028 N6 분류코드 회사 = 매장 고르기(모드 판정 = 저장 CT)
    const result = await issueCustomWebhookSecret(companyId, storeCode);
    return res.json({
      success: true,
      webhook_secret: result.secret,  // ★ raw secret — 본 응답에서만 1회 노출, 재발급 시 옛 secret은 폐기
      webhook_url: result.webhookUrl,
      company_id: companyId,
      issued_at: result.issuedAt,
      message: '이 비밀 키는 지금 한 번만 보여 드려요. 자사몰 서버에 바로 저장해 주세요. 다시 발급하면 지금 키는 바로 못 쓰게 돼요.',
    });
  } catch (err: any) {
    console.error('[CDP /custom/issue-secret] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '연동 비밀 키를 발급하지 못했어요') });
  }
});

// DELETE /api/cdp/custom/revoke — 자체 호스팅 자사몰 연동 해제
router.delete('/custom/revoke', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userType = req.user?.userType;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: '연동 해제는 회사 관리자만 가능합니다.' });
    }
    const ok = await revokeCustomWebhookSecret(companyId);
    return res.json({ success: ok });
  } catch (err: any) {
    console.error('[CDP /custom/revoke] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '연동 해제 실패') });
  }
});

// GET /api/cdp/custom/deliveries — 최근 webhook 수신 로그 (연결 검증 — CdpSettingsPage "최근 수신 확인")
router.get('/custom/deliveries', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 20, maxLimit: 50 }).limit;
    const r = await query(
      `SELECT webhook_event, status, error_message, created_at, processed_at
       FROM cdp_webhook_deliveries
       WHERE company_id = $1::uuid AND source = 'custom'
       ORDER BY created_at DESC
       LIMIT $2`,
      [companyId, limit]
    );
    const deliveries = r.rows.map((row: any) => ({
      event: row.webhook_event,
      status: row.status,
      errorMessage: row.error_message || null,
      receivedAt: row.created_at ? new Date(row.created_at).toISOString() : null,
      processedAt: row.processed_at ? new Date(row.processed_at).toISOString() : null,
    }));
    return res.json({ success: true, deliveries, total: deliveries.length });
  } catch (err: any) {
    console.error('[CDP /custom/deliveries] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '수신 로그 조회 실패') });
  }
});

// POST /api/cdp/issue-key — public/secret key 발급 (raw secret 1회만 응답)
router.post('/issue-key', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userType = req.user?.userType;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: 'CDP 키 발급은 회사 관리자만 가능합니다.' });
    }

    const cdpEnabled = await isCdpEnabledForPlan(companyId);
    if (!cdpEnabled) {
      return res.status(403).json({
        success: false,
        error: '한줄로 CDP는 유료 요금제 가입 후 이용 가능합니다.',
        code: 'PLAN_FEATURE_LOCKED',
      });
    }

    const pair = await issueCdpKeyPair(companyId);
    // ★ 2026-09-26 한줄로 V2 R1-30 — 카페24 몰에 자동 등록한 스크립트태그는 옛 키(?k=)를 싣고 있다 → 지금 키로 다시 맞춘다(격리 · 응답 무영향)
    void resyncCafe24ScriptTagsForCompany(companyId).catch((e: any) =>
      console.log('[CDP /issue-key] 카페24 스크립트태그 재맞춤 실패(무시):', e?.message || e),
    );
    return res.json({
      success: true,
      cdp_api_key: pair.cdpApiKey,
      cdp_api_secret: pair.cdpApiSecret,  // ★ raw secret — 본 응답에서만 1회 노출, 재발급 시 옛 secret은 폐기
      issued_at: pair.issuedAt,
      message: '이 비밀 키는 지금 한 번만 보여 드려요. 자사몰에 바로 저장해 주세요. 다시 발급하면 지금 키는 바로 못 쓰게 돼요.',
    });
  } catch (err: any) {
    console.error('[CDP /issue-key] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '키 발급 실패') });
  }
});

// ============================================================
// ★ D214+ (2026-05-24) 5번 메뉴 자사몰 연동 + 데이터 융합 신규 endpoint 7건
//   - GET  /diagnostics — 자사몰 진단 (매핑률 + 이벤트 + Webhook + multi-source)
//   - GET  /funnel — 자사몰 이벤트 funnel (page_view → cart → checkout → purchase)
//   - GET  /timeline — 24h hourly bucket
//   - GET  /active-customers — 자사몰 활성 customer top N
//   - GET  /channel-distribution — channel별 customer 분포 + 회사 channel capabilities
//   - POST /explain — Opus 4.7 AI 진단
//   - POST /recompute-profile — unified profile 재계산 (회사 전체 batch)
// ============================================================

// 1) GET /cdp/diagnostics
router.get('/diagnostics', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const result = await buildCdpDiagnostics(companyId);
    return res.json({ success: true, diagnostics: result });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: 운영자에게 customers ALTER 10건 (active_sources / preferred_channel / last_cart_add_at 등) 실행 요청 의무', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /diagnostics] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '진단 조회 실패') });
  }
});

// 2) GET /cdp/funnel
router.get('/funnel', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const days = parseQueryInt(req.query.days, { fallback: 30, min: 7, max: 90, clamp: true });
    const result = await buildCdpFunnel(companyId, days);
    return res.json({ success: true, funnel: result });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: customers ALTER 10건 실행 요청 의무', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /funnel] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '단계별 흐름을 불러오지 못했어요') });
  }
});

// 3) GET /cdp/timeline
router.get('/timeline', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const result = await buildCdpTimeline24h(companyId);
    return res.json({ success: true, timeline: result });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: customers ALTER 10건 실행 요청 의무', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /timeline] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '고객 기록을 불러오지 못했어요') });
  }
});

// 4) GET /cdp/active-customers
//   ★ 2026-08-10 권한 점검 — 관리자 전용. 이 응답은 회사 전체 상위 고객의 **이름·전화번호**를 담는다
//   (cdp-active-customers: c.name / c.phone). 같은 데이터를 주는 `/api/customers`는 담당자에게
//   브랜드(store_code) 격리를 걸므로(getStoreScope), 여기만 무필터로 열려 있으면 브랜드 격리를 쓰는 회사에서
//   담당자가 자기 브랜드 밖 고객의 이름·전화를 이 경로로 본다. 0721 교훈(aux 엔드포인트 IDOR)과 같은 부류다.
//   격리를 여기 복제하지 않고 관리자 전용으로 닫는다 — 회사 전체 집계는 관리자 몫이라는 기존 기준 그대로.
router.get('/active-customers', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const userType = req.user?.userType;
    if (userType !== 'company_admin' && userType !== 'super_admin') {
      return res.status(403).json({ success: false, error: '자사몰 활성 고객 목록은 회사 관리자만 조회할 수 있습니다.' });
    }
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 10, maxLimit: 50 }).limit;
    const result = await buildCdpActiveCustomers(companyId, limit);
    return res.json({ success: true, activeCustomers: result });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: customers ALTER 10건 실행 요청 의무', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /active-customers] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '활동 고객을 불러오지 못했어요') });
  }
});

// 5) GET /cdp/channel-distribution
router.get('/channel-distribution', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const [distribution, capabilities] = await Promise.all([
      groupCustomersByChannel(companyId),
      getCompanyChannelCapabilities(companyId),
    ]);
    return res.json({ success: true, distribution, capabilities });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: customers ALTER 10건 실행 요청 의무', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /channel-distribution] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '채널별 분포를 불러오지 못했어요') });
  }
});

// 6) POST /cdp/explain (Opus 4.7 AI 진단)
router.post('/explain', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userType = req.user?.userType;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: 'AI 진단은 회사 관리자만 가능합니다.' });
    }
    if (await aiZonePlanBlocked(req, res)) return;   // ★ 2026-10-25 R2 — AI 진단(크레딧) = AI 존 서버 문 · 옛: 문 없음
    const companyResult = await query(
      `SELECT company_name, business_type FROM companies WHERE id = $1::uuid`,
      [companyId]
    );
    const companyInfo = await withScopedBrandName(companyResult.rows[0], requestBrandScope(req, companyId));   // ★ 1216 C190
    const diagnostics = await buildCdpDiagnostics(companyId);
    const explanation = await explainCdpDiagnostics(companyId, diagnostics, companyInfo);
    return res.json({ success: true, explanation });
  } catch (err: any) {
    // ★ 2026-09-27 한줄로 V2 R183 — 크레딧 부족은 그대로 알린다(옛: 진단 함수가 삼켜 '건강도 50점'을 실제 결과처럼 보였다 · 월 호출 한도는 2026-11-01 삭제)
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: customers ALTER 10건 실행 요청 의무', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[CDP /explain] 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'AI 진단 실패') });
  }
});

export default router;
