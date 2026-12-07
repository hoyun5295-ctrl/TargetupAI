/**
 * ★ CT-23: 카페24 REST API 클라이언트 컨트롤타워 — D172-B (2026-05-19)
 *
 * 🎯 목적
 *   카페24 OAuth + REST API 통신 표준 wrapper.
 *   - OAuth 코드 교환 (authorize code → access_token + refresh_token)
 *   - access_token 자동 갱신 (token_expires_at + 5분 마진)
 *   - 표준 카페24 API 호출 (회원/주문/장바구니 fetch)
 *   - Webhook 서명 검증 (HMAC-SHA256)
 *
 * 📋 카페24 OAuth 표준 (mall_id 기반)
 *   - Authorize URL: https://{mall_id}.cafe24api.com/api/v2/oauth/authorize
 *   - Token URL: https://{mall_id}.cafe24api.com/api/v2/oauth/token
 *   - API base: https://{mall_id}.cafe24api.com/api/v2/admin/...
 *   - Access token TTL: 2시간 / Refresh token TTL: 14일
 *
 * 🔐 인증 정보 보관
 *   - company_integrations 테이블에 access_token/refresh_token 저장 (company_id + provider='cafe24' + mall_id UNIQUE)
 *
 * 📝 환경변수 (Harold .env)
 *   - CAFE24_CLIENT_ID: 한줄로AI 앱의 카페24 client_id
 *   - CAFE24_CLIENT_SECRET: client_secret
 *   - CAFE24_REDIRECT_URI: OAuth callback URL (예: https://app.hanjul.ai/api/cafe24/oauth/callback)
 */

import { query, type TxRun } from '../config/database';
import { saveIntegrationRowGuarded } from './integration-scope';   // ★ 2026-10-27 자사몰 대비 K9 SC1 — 연동 행 저장 = 회사 모드 잠금 → 판정 → 저장(한 트랜잭션)
import { TIMEOUTS } from '../config/defaults';
import { joinInflight } from './inflight-lock';
// ★ 2026-09-26 한줄로 V2 R1-31 — 토큰 요청 실패 판정 CT(제공자 거절일 때만 연동 만료)
import { tokenHttpError, reconnectRequiredError, isDefinitiveTokenRejection } from './integration-token-error';
import { markTokenRejected, receiveEligibleSql, saveRefreshedToken, reReadAfterLostRefresh } from './integration-token';
import { createIntegrationRow } from './integration-row';   // ★ 1028 K9 — 연동 행 INSERT = CT 하나(몰 접두 고정)
import { createHmac, timingSafeEqual } from 'crypto';
import {
  IProviderAdapter,
  ProviderCapabilities,
  ProviderTokenResponse,
  ProviderIntegration,
  registerProvider,
} from './provider-registry';
import { identifyCustomer, parseConsentValue } from './cdp-identity';
import { handleCafe24Order } from './cafe24-order-handle';   // ★ 2026-12-05 C178 주문 갈래 처리 한 곳
import { isCafe24BulkOrderBody } from './cafe24-order-signal';   // ★ 2026-12-05 C178 일괄 원문 판정(멱등키 · 처리 같은 함수)
import { recordRestockInterest } from './cafe24-restock-interest';   // ★ 2026-12-05 C178 관심 고객 재입고(90075 · 90150)
import type { WebhookCtx, WebhookProcessResult } from './cdp-webhook-delivery';
import { mallScopedIds, type MallScope } from './integration-row';
import { registerMallAllowedOrigins, mallPlatformOrigins } from './mall-origins';
import { openSecret } from './secret-box';   // ★1028 K8 자격 읽기 이중(암호문 · 평문)
import { trackEvent } from './cdp-events';
import { cdpEventNameMatchSql } from './cdp-order-revenue';
import { withKeyedLock } from './keyed-lock';
import { buildWebhookIdempotencyKey } from './cdp-idempotency';
import { buildCafe24AuthorizeUrl as buildCafe24Url } from './provider-oauth-url';
import { resolveProviderOAuthCredentials, type ProviderOAuthCredentials } from './provider-credentials';
import { type MallProduct, normalizeCafe24Product } from './mall-product-normalize';
import { sendSystemAlert } from './system-alert';   // ★1028 K10 2단 M36

const CAFE24_CLIENT_ID = process.env.CAFE24_CLIENT_ID || '';
const CAFE24_CLIENT_SECRET = process.env.CAFE24_CLIENT_SECRET || '';
const CAFE24_REDIRECT_URI = process.env.CAFE24_REDIRECT_URI || '';

const DEFAULT_SCOPE = [
  'mall.read_customer',
  'mall.read_order',
  'mall.read_product',
  'mall.read_application',
  // ★ 2026-07-03 B-1: scripttags(SDK 자동삽입 — 행동 수집 개통)는 앱(Application) 쓰기 권한 필요.
  //   개발자센터 앱 권한은 이미 앱 읽기+쓰기 확보 상태 → scope만 추가. 기존 연동 몰은 재동의 필요.
  'mall.write_application',
  // ★ 2026-12-05 C178 §5-9 — 개인정보(가입 알림 90032 · 회원 수신동의 · 관심상품 회원) = 카페24 승인 뒤 ENV CAFE24_PRIVACY_SCOPE=1 일 때만
  //   (승인 전에 넣으면 연결 동의 화면이 권한 없음으로 거절된다) · 기존 연결 몰은 다시 동의.
  ...(process.env.CAFE24_PRIVACY_SCOPE === '1' ? ['mall.read_privacy', 'mall.read_personal'] : []),
].join(',');

/**
 * ★ 2026-12-05 C178 §5-9 개인정보 권한 판정 한 곳 — 연동 행 권한 범위에 read_privacy 가 있는가.
 *   가입 알림 · 회원 가져오기 · 관심상품 회원 조회가 같은 함수를 읽는다.
 */
export function cafe24HasPrivacy(integration: { scope?: string | null }): boolean {
  return String(integration.scope || '').split(/[\s,]+/).some((x) => x.trim() === 'mall.read_privacy');
}

/**
 * ★ 2026-12-07 카페24 API date-time 칸에 보내는 시각 한 곳 — KST `YYYY-MM-DDTHH:MM:SS+09:00`(카페24 GET API 사용 가이드 날짜 형식).
 *   toISOString(밀리초 · Z)을 그대로 보내면 422 「Invalid date format」(1207 웹훅 로그 보완 실측).
 */
export function cafe24DateTime(at: Date): string {
  return `${new Date(at.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 19)}+09:00`;
}

/**
 * ★ 2026-12-05 C178 §5-9 카페24 회원 원문 → 식별 CT 한 곳 — 회원 웹훅(customer.*)과 회원 가져오기(customersprivacy 한 줄)가 같은 칸 매핑을 쓴다.
 *   동의 = 부르는 쪽이 정한다(웹훅 = 원문 sms 해석 · 가져오기 = 읽은 갈래 sms=T/F) · 동의 시계 = 받은 시각 · 읽은 시각.
 */
export async function identifyCafe24Member(
  companyId: string,
  member: Record<string, any>,
  at: { storeCode: string | null; idScope: MallScope; smsOptIn: boolean | undefined; consentAt: string },
) {
  return identifyCustomer(companyId, {
    ...(at.storeCode ? { storeCode: at.storeCode } : {}),   // ★ 1027 K9 — 연동 행 분류코드(소속 행 · 몰 동의)
    source: 'cafe24',
    externalId: mallScopedIds(at.idScope, { memberId: member.member_id || member.customer_id }).memberExternalId,
    email: member.email,
    phone: member.cellphone || member.phone,
    name: member.name,
    birthDate: member.birthday,
    gender: member.gender,
    grade: member.group_no ? `group_${member.group_no}` : undefined,
    address: [member.address1, member.address2].filter(Boolean).join(' '),
    joinedAt: member.created_date || null,   // ★ 2026-11-02 몰 회원 가입 시각 = 가입 근거(설계서 3-6 · CT-J6)
    smsOptIn: at.smsOptIn,
    consentAt: at.consentAt,
    customFields: {
      cafe24_group_no: member.group_no,
      cafe24_member_grade: member.member_grade,
      cafe24_join_date: member.created_date,
    },
  });
}

/** ★ 2026-12-05 C178 D6 가입 즉시 사건 이름(여정 트리거 = 같은 이름 · 몰 종류와 무관) */
export const MEMBER_JOINED_EVENT = 'custom_member_joined';

/**
 * ★ 2026-12-05 C178 D6 가입 즉시(Harold 「카페24 가입만 즉시」) — 90032 가입 원문 하나 = 회원(몰 범위 회원 키)마다 가입 사건 한 번.
 *   고객 행이 새로 생겼는지와 무관(비회원 주문 · 명단으로 같은 번호가 먼저 있던 고객의 가입도 한 번) · 재전송 · 보완 사본 = 같은 회원 키가 있으면 쓰지 않는다.
 *   발생 시각 = 원문 가입 시각(없으면 받은 시각) → 보완으로 늦게 온 옛 가입은 사건 커서 3일 창이 뺀다. 반환 = 새로 쓴 사건 id · 이미 있으면 null.
 */
export async function recordCafe24MemberJoined(
  companyId: string,
  input: { memberKey: string; mallId: string | null; occurredAt: string },
): Promise<string | null> {
  return withKeyedLock('cdp-member-joined', `${companyId}:${input.memberKey}`, async () => {
    const hit = await query(
      `SELECT 1 AS one FROM cdp_events
        WHERE company_id = $1::uuid AND source = 'cafe24' AND ${cdpEventNameMatchSql('cdp_events', '$2')} AND properties->>'member_key' = $3
        LIMIT 1`,
      [companyId, MEMBER_JOINED_EVENT, input.memberKey],
    );
    if (hit.rows.length > 0) return null;
    const r = await trackEvent(companyId, {
      source: 'cafe24',
      eventName: MEMBER_JOINED_EVENT,
      externalId: input.memberKey,
      properties: { member_key: input.memberKey, ...(input.mallId ? { mall_id: input.mallId } : {}) },
      occurredAt: input.occurredAt,
    });
    return r.eventId;
  });
}

const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000; // 만료 5분 전 갱신

// ════════════════════════════════════════════════════════════════════
// 타입
// ════════════════════════════════════════════════════════════════════

export interface Cafe24TokenResponse {
  access_token: string;
  expires_at: string;          // ISO datetime
  refresh_token: string;
  refresh_token_expires_at: string;
  client_id: string;
  mall_id: string;
  user_id?: string;
  scopes: string[];
  shop_no?: number;
  issued_at: string;
}

export interface Cafe24Integration {
  id: string;
  companyId: string;
  mallId: string;
  accessToken: string;
  refreshToken: string;
  tokenExpiresAt: Date;
  /** ★ 1028 K6 — token_expires_at DB 원문(만료 표시 CAS · markTokenRejected) */
  tokenExpiresAtRaw: string | null;
  scope: string;
  webhookSecret: string | null;
  status: string;
  /** ★ 2026-12-05 C178 — 연결 시각(환불 기록 조회 시작 바닥 · 연동 전에 끝난 환불 = 신호 0 · cafe24-order-fetch) */
  connectedAt?: Date | null;
}

// ════════════════════════════════════════════════════════════════════
// OAuth — authorize URL + code 교환
// ════════════════════════════════════════════════════════════════════

/** env(한줄로 자체 앱) 카페24 자격 — 회사 자격 미입력 시 fallback. 셋 다 있어야 유효. */
function envCafe24Creds(): ProviderOAuthCredentials | null {
  if (!CAFE24_CLIENT_ID || !CAFE24_CLIENT_SECRET || !CAFE24_REDIRECT_URI) return null;
  return { clientId: CAFE24_CLIENT_ID, clientSecret: CAFE24_CLIENT_SECRET, redirectUri: CAFE24_REDIRECT_URI };
}

/**
 * 카페24 OAuth authorize URL 생성.
 * - mall_id는 사용자가 CdpSettingsPage에서 입력
 * - state는 CSRF 방지 + company_id 식별용 (서버 측 검증)
 * - creds 미전달 시 env(한줄로 자체 앱) 자격 fallback. 회사 BYO 자격은 호출부가 전달.
 */
export function buildCafe24AuthorizeUrl(
  mallId: string,
  state: string,
  scope: string = DEFAULT_SCOPE,
  creds?: ProviderOAuthCredentials,
): string {
  const c = creds ?? envCafe24Creds();
  if (!c) {
    throw new Error('CAFE24_CLIENT_ID / CAFE24_REDIRECT_URI 환경변수가 설정되지 않았습니다.');
  }
  return buildCafe24Url(c, mallId, state, scope);
}

/**
 * authorize code → access_token + refresh_token 교환.
 */
export async function exchangeCafe24Code(
  mallId: string,
  code: string,
  creds?: ProviderOAuthCredentials,
): Promise<Cafe24TokenResponse> {
  const c = creds ?? envCafe24Creds();
  if (!c) {
    throw new Error('카페24 OAuth 환경변수가 설정되지 않았습니다.');
  }
  const url = `https://${mallId}.cafe24api.com/api/v2/oauth/token`;
  const basicAuth = Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: c.redirectUri,
  });

  const res = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUTS.integrationApi),
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basicAuth}`,
    },
    body: body.toString(),
  });

  if (!res.ok) {
    const errBody = await safeJsonText(res);
    throw new Error(`카페24 토큰 교환 실패 (${res.status}): ${errBody}`);
  }

  return (await res.json()) as Cafe24TokenResponse;
}

/**
 * refresh_token으로 access_token 갱신.
 */
export async function refreshCafe24Token(
  mallId: string,
  refreshToken: string,
  creds?: ProviderOAuthCredentials,
): Promise<Cafe24TokenResponse> {
  const c = creds ?? envCafe24Creds();
  if (!c) {
    throw new Error('카페24 OAuth 환경변수가 설정되지 않았습니다.');
  }
  const url = `https://${mallId}.cafe24api.com/api/v2/oauth/token`;
  const basicAuth = Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const res = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUTS.integrationApi),
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basicAuth}`,
    },
    body: body.toString(),
  });

  if (!res.ok) {
    const errBody = await safeJsonText(res);
    throw tokenHttpError(`카페24 토큰 갱신 실패 (${res.status}): ${errBody}`, res.status);
  }

  return (await res.json()) as Cafe24TokenResponse;
}

// ════════════════════════════════════════════════════════════════════
// company_integrations 저장 / 조회 / 갱신
// ════════════════════════════════════════════════════════════════════

export async function saveCafe24Integration(
  companyId: string,
  mallId: string,
  tokenRes: Cafe24TokenResponse,
  webhookSecret: string | null = null,
  /** ★1028 N6 연결 때 고른 분류코드(토큰 갱신 = 없음 · 그대로) */
  storeCode: string | null = null,
  /** ★1028 Codex R2 #1 바깥 트랜잭션(승인 확정) — 주면 허용 도메인 등록은 호출부가 커밋 뒤에 한다(같은 행 잠금 교착 방지) */
  outer?: TxRun,
): Promise<void> {
  await saveIntegrationRowGuarded(companyId, 'cafe24', mallId, storeCode, (run) => createIntegrationRow(run, {
    companyId, provider: 'cafe24', mallId,
    accessToken: { v: tokenRes.access_token },
    refreshToken: { v: tokenRes.refresh_token },
    tokenExpiresAt: { v: new Date(tokenRes.expires_at) },
    scope: { v: Array.isArray(tokenRes.scopes) ? tokenRes.scopes.join(',') : DEFAULT_SCOPE },
    meta: {
      user_id: tokenRes.user_id,
      shop_no: tokenRes.shop_no,
      issued_at: tokenRes.issued_at,
      refresh_token_expires_at: tokenRes.refresh_token_expires_at,
      ...(storeCode ? { store_code: storeCode } : {}),
    },
    webhookSecret: { v: webhookSecret },
    connectedAt: { sql: 'NOW()' },
    status: { sql: "'active'" },
    onConflict: [
      'access_token = EXCLUDED.access_token',
      'refresh_token = EXCLUDED.refresh_token',
      'token_expires_at = EXCLUDED.token_expires_at',
      'scope = EXCLUDED.scope',
      'webhook_secret = COALESCE(EXCLUDED.webhook_secret, company_integrations.webhook_secret)',
      "status = 'active'",
      'connected_at = COALESCE(company_integrations.connected_at, NOW())',
    ],
  }), outer);
  // ★ 1028 K12 · M28 — 1클릭 연동이 SDK 를 몰에 넣으므로 그 몰 도메인을 수집 허용 도메인에(옛: 등록 0 → 방문 · 클릭 전부 403) · 실패는 연결을 막지 않는다(토큰 유지 워커가 다시 넣는다)
  if (!outer) await registerCafe24AllowedOrigins(companyId, mallId);
}

/** 카페24 몰의 플랫폼 도메인({몰}.cafe24.com · m.{몰}.cafe24.com)을 그 행의 값으로 수집 허용 도메인에(대표 도메인 칸 = 리허설 뒤) */
export async function registerCafe24AllowedOrigins(companyId: string, mallId: string): Promise<void> {
  await registerMallAllowedOrigins(companyId, 'cafe24', mallId, mallPlatformOrigins('cafe24', mallId))
    .catch((e: any) => console.warn(`[Cafe24] 수집 허용 도메인 등록 실패(연결은 그대로) mall=${mallId}: ${e?.message || e}`));
}

export async function getCafe24Integration(companyId: string, mallId?: string): Promise<Cafe24Integration | null> {
  const result = mallId
    ? await query(
        `SELECT id, company_id, mall_id, access_token, refresh_token, token_expires_at, token_expires_at::text AS token_expires_at_raw, scope, webhook_secret, status, connected_at
         FROM company_integrations
         WHERE company_id = $1::uuid AND provider = 'cafe24' AND mall_id = $2
         LIMIT 1`,
        [companyId, mallId]
      )
    : await query(
        `SELECT id, company_id, mall_id, access_token, refresh_token, token_expires_at, token_expires_at::text AS token_expires_at_raw, scope, webhook_secret, status, connected_at
         FROM company_integrations
         WHERE company_id = $1::uuid AND provider = 'cafe24'
         ORDER BY connected_at DESC NULLS LAST
         LIMIT 1`,
        [companyId]
      );
  if (result.rows.length === 0) return null;
  const r = result.rows[0];
  return {
    id: r.id,
    companyId: r.company_id,
    mallId: r.mall_id,
    accessToken: openSecret(r.access_token),
    refreshToken: openSecret(r.refresh_token),
    tokenExpiresAt: new Date(r.token_expires_at),
    tokenExpiresAtRaw: r.token_expires_at_raw ?? null,
    scope: r.scope || '',
    webhookSecret: openSecret(r.webhook_secret),
    status: r.status,
    connectedAt: r.connected_at ? new Date(r.connected_at) : null,
  };
}

/**
 * mall_id로 회사 식별 (Webhook receiver용).
 * ★ 2026-09-27 한줄로 V2 R098 — 같은 몰이 여러 회사에 연동돼 있으면 **전부** 돌려준다(웹훅은 회사마다 전달 · cdp-webhook-delivery).
 *   옛: LIMIT 1(정렬 없음)이라 임의 한 회사로만 갔다.
 */
export async function getCafe24IntegrationsByMallId(mallId: string): Promise<Cafe24Integration[]> {
  const result = await query(
    `SELECT id, company_id, mall_id, access_token, refresh_token, token_expires_at, token_expires_at::text AS token_expires_at_raw, scope, webhook_secret, status, connected_at
     FROM company_integrations
     WHERE provider = 'cafe24' AND mall_id = $1 AND ${receiveEligibleSql('cafe24')}
     ORDER BY connected_at DESC NULLS LAST`,
    [mallId]
  );
  return result.rows.map((r: any) => ({
    id: r.id,
    companyId: r.company_id,
    mallId: r.mall_id,
    accessToken: openSecret(r.access_token),
    refreshToken: openSecret(r.refresh_token),
    tokenExpiresAt: new Date(r.token_expires_at),
    tokenExpiresAtRaw: r.token_expires_at_raw ?? null,
    scope: r.scope || '',
    webhookSecret: openSecret(r.webhook_secret),
    status: r.status,
    connectedAt: r.connected_at ? new Date(r.connected_at) : null,
  }));
}

// ════════════════════════════════════════════════════════════════════
// BYO(회사 self-app) 자격 저장 / 조회 — model B (고객이 자기 키 직접 입력)
// ════════════════════════════════════════════════════════════════════

const CAFE24_CALLBACK_REDIRECT = process.env.CAFE24_REDIRECT_URI || 'https://app.hanjul.ai/api/cafe24/oauth/callback';

/**
 * 회사가 입력한 self-app 자격(client_id/secret)을 company_integrations.meta에 저장.
 * OAuth 전이라 토큰 없음(status='pending_oauth'). 이후 callback이 토큰을 채우고 active로 전환.
 */
export async function saveCafe24ByoCredentials(companyId: string, mallId: string, clientId: string, clientSecret: string, storeCode: string | null = null): Promise<void> {
  await saveIntegrationRowGuarded(companyId, 'cafe24', mallId, storeCode, (run) => createIntegrationRow(run, {
    companyId, provider: 'cafe24', mallId,
    meta: { app_client_id: clientId, app_client_secret: clientSecret, ...(storeCode ? { store_code: storeCode } : {}) },
    status: { sql: "'pending_oauth'" },
    onConflict: [],
  }));
}

/**
 * 저장된 회사 self-app 자격을 반환(없으면 undefined → 호출부가 env로 fallback).
 * redirect_uri는 우리 콜백 고정(고객 self-app에 이 주소를 등록).
 */
export async function getCafe24ByoCredentials(companyId: string, mallId: string): Promise<ProviderOAuthCredentials | undefined> {
  const r = await query(
    `SELECT meta FROM company_integrations WHERE company_id = $1::uuid AND provider = 'cafe24' AND mall_id = $2 LIMIT 1`,
    [companyId, mallId]
  );
  if (r.rows.length === 0) return undefined;
  const meta = (r.rows[0].meta || {}) as { app_client_id?: string; app_client_secret?: string };
  const resolved = resolveProviderOAuthCredentials(
    { app_client_id: meta.app_client_id, app_client_secret: openSecret(meta.app_client_secret), app_redirect_uri: CAFE24_CALLBACK_REDIRECT },
    null,
  );
  return resolved.ok ? resolved.credentials : undefined;
}

/**
 * access_token이 만료 임박이면 자동 갱신.
 * - 만료 5분 전 + 만료 후 모두 갱신
 */
export async function ensureFreshCafe24Token(integration: Cafe24Integration, creds?: ProviderOAuthCredentials): Promise<Cafe24Integration> {
  const now = Date.now();
  const expiresAt = integration.tokenExpiresAt.getTime();
  if (expiresAt > now + TOKEN_REFRESH_MARGIN_MS) {
    return integration;
  }
  // ★ 2026-10-19 B-1010-5 — 같은 연동의 갱신은 한 번만(동시 호출은 같은 결과). refresh_token 은 쓰면 바뀐다 —
  //   옛: 만료 5분 전 구간의 요청마다 같은 옛 토큰으로 재발급해 뒤 요청이 거절되고 연동이 「만료」로 표시될 수 있었다.
  return joinInflight(`cafe24-token:${integration.id}`, () => refreshCafe24Once(integration, creds));
}

/** 갱신 한 번 — 앞 차례가 이미 바꿔 두었으면 DB 의 새 값을 쓴다(호출부가 든 행이 옛 값일 수 있다 · 옛 refresh_token 을 다시 쓰지 않는다) */
async function refreshCafe24Once(held: Cafe24Integration, creds?: ProviderOAuthCredentials): Promise<Cafe24Integration> {
  const latest = await getCafe24Integration(held.companyId, held.mallId).catch(() => null);
  const integration = latest && latest.id === held.id ? latest : held;
  if (integration.tokenExpiresAt.getTime() > Date.now() + TOKEN_REFRESH_MARGIN_MS) return integration;

  try {
    const refreshed = await refreshCafe24Token(integration.mallId, integration.refreshToken, creds);
    // ★ 1028 Codex R1 #2 — 갱신 저장 = 그 토큰판 · 해제 아닌 행일 때만(재연결 upsert 를 쓰지 않는다 · 도는 사이 해제한 연동을 되살리지 않는다)
    const saved = await saveRefreshedToken({
      id: integration.id, tokenExpiresAtRaw: integration.tokenExpiresAtRaw,
      accessToken: refreshed.access_token, refreshToken: refreshed.refresh_token, tokenExpiresAt: new Date(refreshed.expires_at),
      meta: { issued_at: refreshed.issued_at, refresh_token_expires_at: refreshed.refresh_token_expires_at },
    });
    if (!saved) return reReadAfterLostRefresh(await getCafe24Integration(integration.companyId, integration.mallId).catch(() => null), integration.id);
    return {
      ...integration,
      accessToken: refreshed.access_token,
      refreshToken: refreshed.refresh_token,
      tokenExpiresAt: new Date(refreshed.expires_at),
      tokenExpiresAtRaw: new Date(refreshed.expires_at).toISOString(),
    };
  } catch (err) {
    // ★ 2026-09-26 R1-31 — 제공자가 거절했을 때만 만료로 표시한다(일시 장애 한 번에 연동이 끊겨 웹훅이 유실됐다)
    // ★ 1028 K6 — 그 요청에 쓴 토큰판일 때만(늦게 온 옛 거절이 새 승인 · 다른 갱신의 토큰을 덮지 않게) · 유예 시계 같은 문장
    if (isDefinitiveTokenRejection(err)) await markTokenRejected(integration);
    throw err;
  }
}

// ════════════════════════════════════════════════════════════════════
// REST API 호출
// ════════════════════════════════════════════════════════════════════

/**
 * 카페24 admin API 호출.
 * - 자동 토큰 갱신 (만료 임박 시)
 * - 5xx 시 1회 retry
 */
/** 앱 API 버전(개발자센터 설정과 같은 값 · 막히면 경보 · M36) */
const CAFE24_API_VERSION = '2026-03-01';

export async function cafe24ApiCall<T = unknown>(
  integration: Cafe24Integration,
  path: string,
  options: { method?: string; query?: Record<string, string | number | boolean | undefined>; body?: unknown } = {},
  creds?: ProviderOAuthCredentials,
): Promise<T> {
  const fresh = await ensureFreshCafe24Token(integration, creds);

  const baseUrl = `https://${fresh.mallId}.cafe24api.com/api/v2/admin`;
  const qs = options.query
    ? '?' + new URLSearchParams(
        Object.fromEntries(
          Object.entries(options.query)
            .filter(([_, v]) => v !== undefined && v !== null)
            .map(([k, v]) => [k, String(v)])
        )
      ).toString()
    : '';
  const url = `${baseUrl}${path.startsWith('/') ? path : `/${path}`}${qs}`;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${fresh.accessToken}`,
    'Content-Type': 'application/json',
    // ★ 2026-07-03 실측 정정 — 앱 API 버전(개발자센터 설정)이 2026-03-01. 옛 2024-09-01은 이 앱에서 미제공(400).
    //   (gyunoo83 scripttags GET raw 응답: "2024-09-01 version ... not available. default ... 2026-03-01")
    'X-Cafe24-Api-Version': CAFE24_API_VERSION,
  };

  const fetchOpts: RequestInit = {
    method: options.method || 'GET',
    headers,
  };
  if (options.body !== undefined) {
    fetchOpts.body = JSON.stringify(options.body);
  }

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { ...fetchOpts, signal: AbortSignal.timeout(TIMEOUTS.integrationApi) });
    if (res.ok) {
      return (await res.json()) as T;
    }
    if (res.status >= 500 && attempt === 0) {
      lastErr = new Error(`카페24 API 5xx (${res.status}), retry`);
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    const errBody = await safeJsonText(res);
    // ★ 1028 K10 2단 · M36 — 고정한 API 버전이 막히면(0703 실측 원문 「… version … not available」 · 400) 상품 고르기 · 스크립트 등록이 일제히 실패한다 → 그 자리에서 경보
    if (res.status === 400 && /version/i.test(errBody) && /not available/i.test(errBody)) {
      void sendSystemAlert({
        companyId: null,
        dedupKey: 'cafe24-api-version-rejected',
        cooldownMs: 24 * 60 * 60 * 1000,
        title: '카페24 API 버전을 카페24가 받지 않습니다.',
        details: [`고정한 판: ${CAFE24_API_VERSION}`, `몰: ${fresh.mallId}`],
        action: '카페24 개발자센터의 앱 API 버전을 확인하고 X-Cafe24-Api-Version 값을 올려 주세요.',
      }).catch(() => undefined);
    }
    throw new Error(`카페24 API 호출 실패 (${res.status}): ${errBody}`);
  }
  throw lastErr || new Error('카페24 API 호출 실패');
}

// ════════════════════════════════════════════════════════════════════
// 상품 조회 (DM 상품 슬라이드 자동 채우기 소스) — ★ 2026-07-08 신설
//   ⛔ 응답 스키마 추측 금지(영구 룰) — raw를 그대로 반환. /mall-products/preview 실측으로 구조 확정 후
//   정규화 매핑(이미지·정가·할인가·링크)은 후속. GET /products = product_no·product_code·product_name·
//   price(판매가)·retail_price(정가)·list_image/detail_image/small_image. scope=mall.read_product.
// ════════════════════════════════════════════════════════════════════

/** 상품 목록 raw — 스키마 실측용(매핑 전 raw 그대로). limit 1~100. */
export async function fetchCafe24ProductsRaw(
  integration: Cafe24Integration,
  opts: { limit?: number; offset?: number; productName?: string; productNo?: string } = {},
  creds?: ProviderOAuthCredentials,
): Promise<unknown> {
  return cafe24ApiCall<unknown>(
    integration,
    '/products',
    {
      method: 'GET',
      query: {
        limit: Math.min(Math.max(opts.limit ?? 5, 1), 100),
        offset: Math.max(opts.offset ?? 0, 0),
        product_name: opts.productName,
        // ★ 2026-09-14 T3 상품번호 목록(콤마) 검색 — ⚠ 미검증 파라미터(실측 = AI 자동제작 설계서 T0 ③ · 카페24 재인증 뒤). 실패는 호출부가 "가격 확인 못함"으로 접는다(502 금지).
        product_no: opts.productNo,
      },
    },
    creds,
  );
}

/**
 * ★ 2026-09-14 T3 상품번호 목록 → raw 상품 배열(AI 자동제작 몰 재조회 · 불변 3 "몰 값은 믿지 않고 다시 읽는다").
 * 숫자 상품번호만 · 100개 상한 · 분류(품절·미전시)는 호출부가 cafe24ProductAvailability 로 한다(raw 그대로 = 응답 스키마 추측 0).
 */
export async function fetchCafe24ProductsByNoRaw(
  integration: Cafe24Integration,
  productNos: readonly string[],
  creds?: ProviderOAuthCredentials,
): Promise<any[]> {
  const nos = Array.from(new Set(productNos.map((n) => String(n).trim()).filter((n) => /^\d+$/.test(n)))).slice(0, 100);
  if (nos.length === 0) return [];
  const raw = (await fetchCafe24ProductsRaw(integration, { limit: nos.length, productNo: nos.join(',') }, creds)) as { products?: any[] };
  return Array.isArray(raw?.products) ? raw.products : [];
}

/**
 * ★ 2026-12-05 C178 상품 품목 하나 raw(관심 재입고 품목 판정 · 분류 = mall-product-normalize cafe24VariantAvailability · scope = mall.read_product).
 * ⚠ 미검증(U13) — 응답 꼴 { variant: {...} } = 첫 90075 처리 때 원문 대조.
 */
export async function fetchCafe24VariantRaw(
  integration: Cafe24Integration,
  productNo: string,
  variantCode: string,
  creds?: ProviderOAuthCredentials,
): Promise<any | null> {
  const raw = await cafe24ApiCall<{ variant?: any }>(
    integration,
    `/products/${encodeURIComponent(productNo)}/variants/${encodeURIComponent(variantCode)}`,
    { method: 'GET' },
    creds,
  );
  return raw?.variant ?? null;
}

/** 상품 목록 → 정규화 MallProduct[] (판매·전시중 + 품절 아님만). DM 상품 피커 소스. */
export async function fetchCafe24Products(
  integration: Cafe24Integration,
  opts: { q?: string; limit?: number; offset?: number } = {},
  creds?: ProviderOAuthCredentials,
): Promise<MallProduct[]> {
  const raw = (await fetchCafe24ProductsRaw(
    integration,
    { limit: opts.limit ?? 50, offset: opts.offset, productName: opts.q },
    creds,
  )) as { products?: any[] };
  const list = Array.isArray(raw?.products) ? raw.products : [];
  return list
    .map((p) => normalizeCafe24Product(p, integration.mallId))
    .filter((x): x is MallProduct => x !== null);
}

// ════════════════════════════════════════════════════════════════════
// Webhook 서명 검증 (HMAC-SHA256)
// ════════════════════════════════════════════════════════════════════

/**
 * 카페24 webhook 서명 검증.
 * - X-Cafe24-Hmac-Sha256 헤더 vs HMAC-SHA256(webhook_secret, raw_body) base64
 * - webhook_secret 미설정이면 검증 skip (Phase 2 강화 예정이던 부분)
 */
export function verifyCafe24WebhookSignature(rawBody: Buffer | string, signature: string, secret: string | null): boolean {
  // 2026-06-10 정정: secret 미설정 시 무조건 통과시키던 분기 제거.
  // mall_id는 공개 서브도메인이라 무검증이면 위조 POST로 고객 데이터 오염이 가능했다.
  // secret 미설정 = 검증 불가 = 거부. (카페24 연동 회사는 webhook 검증 키 저장 후 수신 시작)
  if (!secret) return false;
  if (!signature) return false;
  try {
    const body = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
    const computed = createHmac('sha256', secret).update(body).digest('base64');
    // ★ 2026-09-27 한줄로 V2 R372 — 상수 시간 비교(옛 === 는 앞에서부터 다른 글자에서 멈춰 비교 시간이 새었다)
    const a = Buffer.from(computed);
    const b = Buffer.from(String(signature));
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * ★ 2026-07-03 실측 정정 — 카페24 WebHook 실제 인증 = X-API-Key 헤더 (공식 WebHook 안내 문서).
 * 개발자센터 [개발정보 관리]의 WebHook 인증정보 값이 X-API-Key로 그대로 전송된다.
 * 서버 .env CAFE24_WEBHOOK_API_KEY와 timing-safe 비교. env 미설정 = 검증 불가 = false.
 */
export function verifyCafe24WebhookApiKey(headerKey: string | undefined | null): boolean {
  const expected = process.env.CAFE24_WEBHOOK_API_KEY || '';
  if (!expected || !headerKey) return false;
  try {
    const a = Buffer.from(String(headerKey), 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * ★ 2026-07-03 실측 정정 — 카페24 WebHook 본문은 { event_no, resource } 형식 (X-Cafe24-Event 헤더 없음).
 * 공식 "수신 가능 이벤트 및 필요 권한" 표의 이벤트 번호 → 내부 이벤트 문자열 매핑.
 * 등록 이벤트(2026-07-03): 90023/90025/90026/90029/90084 (주문·장바구니). 회원(90032/90080/90144)은
 * 개인정보(Privacy) 권한 확보 후 등록 예정 — 매핑은 미리 준비.
 */
const CAFE24_EVENT_NO_MAP: Record<number, string> = {
  // 회원
  90032: 'customer.created',   // 신규 회원 가입
  90080: 'customer.updated',   // 회원정보 변경
  90144: 'customer.updated',   // 회원 등급 변경
  // 주문
  90023: 'order.created',      // 주문 접수
  90024: 'order.updated',      // 배송상태 변경
  90071: 'order.updated',      // 배송상태 변경(일괄)
  90025: 'order.updated',      // 입금상태 변경
  90026: 'order.cancelled',    // 취소상태 변경
  90072: 'order.cancelled',    // 취소상태 변경(일괄)
  90029: 'order.refunded',     // 환불상태 변경
  90073: 'order.refunded',     // 환불상태 변경(일괄)
  90027: 'order.returned',     // ★ 2026-12-05 C178 반품상태 변경(반품 신청 · 반품 완료 환불 · 일괄 90074 는 관리자 처리 단계라 받지 않음)
  // 상품(★ 2026-12-05 C178 관심 고객 재입고)
  90075: 'product.stock',      // 품목 재고 품절 · 품절 해제
  90150: 'product.stock',      // 상품 품절상태 변경
  // 장바구니
  90084: 'cart.added',         // 상품이 장바구니에 담긴 경우
};

/**
 * 카페24 웹훅 멱등키 한 곳 — 수신 라우트(어댑터 buildIdempotencyKey · 받은 시각 = 지금) · 빠진 웹훅 보완 워커(로그 requested_time)가 같은 함수.
 * 전이 식별이 없는 원문(재고 product.stock · 일괄 주문 isCafe24BulkOrderBody)은 같은 글자가 다른 전이일 수 있다
 *   (품절 → 해제가 다시 옴 · 같은 묶음의 취소 접수 → 취소 완료 · ★1205 C178 Codex 구현 1R #6 · 2R #1 #3) → 받은 시각(밀리초)을 붙여 전달마다 다른 키.
 *   같은 전이 한 번 = 처리 쪽(일괄 주문 = 지금 주문 조회 원문 · 신호 열쇠 · 원장 같은 상태 / 재고 = cafe24-restock-interest 재입고 한 번 판정).
 * 그 밖 = CT-85 그대로.
 * ponytail: 수신 라우트가 받은 원문을 보완 워커가 한 번 더 넣는다(받은 시각 ↔ 로그 requested_time 이 달라 키가 갈림) · 처리 쪽 판정이 거른다(조회 · 쿼리 한 번 더) ·
 *   줄이려면 수신 라우트가 로그 log_id 같은 전달 식별값을 받을 때.
 */
export function cafe24WebhookIdempotencyKey(event: string, resource: Record<string, any>, body: Record<string, any>, observedAt?: string): string {
  const key = buildWebhookIdempotencyKey(event, resource, body);
  const noTransitionId = event === 'product.stock' || (event.startsWith('order.') && isCafe24BulkOrderBody(resource));
  if (!noTransitionId) return key;
  const t = Date.parse(String(observedAt ?? ''));
  return `${key}:${new Date(Number.isFinite(t) ? t : Date.now()).toISOString()}`;
}

export function mapCafe24EventNo(eventNo: unknown): string | null {
  const n = Number(eventNo);
  if (!isFinite(n)) return null;
  return CAFE24_EVENT_NO_MAP[n] || null;
}

// ★ 2026-12-05 C178 — 주문 상태 코드표 · 판정은 판정 CT(cafe24-order-signal.ts)로 옮겼다(옛 import 자리 그대로 쓰게 다시 내보냄).
export { cafe24OrderStatusOf, mapCafe24OrderStatus } from './cafe24-order-signal';

// 금액 파싱 = 판정 CT cafe24OrderAmountOf(cafe24-order-signal.ts · 공용 normalize.firstPositiveAmount · 순서 그대로)

// ════════════════════════════════════════════════════════════════════
// 헬퍼
// ════════════════════════════════════════════════════════════════════

async function safeJsonText(res: Response): Promise<string> {
  try {
    return JSON.stringify(await res.json());
  } catch {
    try {
      return await res.text();
    } catch {
      return '<응답 본문 파싱 실패>';
    }
  }
}

// ════════════════════════════════════════════════════════════════════
// IProviderAdapter 구현체 (D173) — Provider Registry에 자동 등록
// ════════════════════════════════════════════════════════════════════

const cafe24Capabilities: ProviderCapabilities = {
  oauth: true,
  webhook: true,
  webhookSignatureVerification: true,
  adminApi: true,
};

function toProviderTokenResponse(tokenRes: Cafe24TokenResponse): ProviderTokenResponse {
  return {
    accessToken: tokenRes.access_token,
    refreshToken: tokenRes.refresh_token,
    expiresAt: new Date(tokenRes.expires_at),
    scope: Array.isArray(tokenRes.scopes) ? tokenRes.scopes.join(',') : '',
    metadata: {
      user_id: tokenRes.user_id,
      shop_no: tokenRes.shop_no,
      issued_at: tokenRes.issued_at,
      refresh_token_expires_at: tokenRes.refresh_token_expires_at,
    },
  };
}

export const cafe24Adapter: IProviderAdapter = {
  provider: 'cafe24',
  displayName: '카페24',
  capabilities: cafe24Capabilities,
  connectMethod: 'oauth',
  available: true,

  buildAuthorizeUrl(mallId: string, state: string, scope?: string): string {
    return buildCafe24AuthorizeUrl(mallId, state, scope);
  },

  async exchangeCode(mallId: string, code: string): Promise<ProviderTokenResponse> {
    const tokenRes = await exchangeCafe24Code(mallId, code);
    return toProviderTokenResponse(tokenRes);
  },

  async refreshToken(integration: ProviderIntegration): Promise<ProviderTokenResponse> {
    const tokenRes = await refreshCafe24Token(integration.mallId, integration.refreshToken);
    return toProviderTokenResponse(tokenRes);
  },

  verifyWebhookSignature(rawBody: Buffer | string, signature: string, secret: string | null): boolean {
    return verifyCafe24WebhookSignature(rawBody, signature, secret);
  },

  async processWebhookEvent(companyId: string, event: string, resource: Record<string, any>, ctx: WebhookCtx): Promise<WebhookProcessResult> {
    // 수신 CT(cdp-webhook-delivery)가 부른다 — 단일 진실. ★ 1027 K1-3 · K1-6 — 원천 시각이 없으면 받은 시각(ctx.observedAt) · 옛 스냅숏 = 'stale'
    switch (event) {
      case 'customer.created':
      case 'customer.updated': {
        // ★ 2026-12-05 C178 F6 — 회원 원문의 sms(T · F) = 광고 수신동의 · 칸 없음 · 모르는 글자 = undefined(기존 값 유지 · 판정 = 식별 CT) · 동의 시계 = 받은 시각
        const who = await identifyCafe24Member(companyId, resource, { storeCode: ctx.storeCode, idScope: ctx.idScope, smsOptIn: parseConsentValue(resource.sms), consentAt: ctx.observedAt });
        // ★ 2026-12-05 C178 즉시 진입(설계서 §5-6-1) — 고객이 새로 생긴 가입이면 가입 여정 감시 한 회차(응답을 기다리지 않음 · 실패 = 정기 회차)
        if (who.wasCreated) void import('./journey-trigger-watcher').then((m) => m.enterSignupNow(companyId)).catch(() => undefined);
        // ★ 2026-12-05 C178 D6 가입 즉시 — 가입 원문(90032)만 · 회원마다 사건 한 번 → 즉시 진입(응답을 기다리지 않음 · 실패 = 정기 회차)
        const memberKey = mallScopedIds(ctx.idScope, { memberId: resource.member_id || resource.customer_id }).memberExternalId;
        if (event === 'customer.created' && memberKey) {
          const eventId = await recordCafe24MemberJoined(companyId, { memberKey, mallId: ctx.idScope.mallId || null, occurredAt: resource.created_date || ctx.observedAt });
          if (eventId) void import('./journey-trigger-watcher').then((m) => m.enterSignalsNow(companyId, [{ eventName: MEMBER_JOINED_EVENT, eventId }])).catch(() => undefined);
        }
        break;
      }

      // ★ 2026-12-05 C178 — 주문 갈래 다섯 = 처리 한 곳(조회 → 판정 CT → 주문 적재 → 신호 기록 · cafe24-order-handle.ts)
      //   옛: 결제 판정이 원문에 없는 order_status 만 봄(F1) · 일괄 원문 400(F2) · 취소 · 환불이 한 신호 이름(F3)
      case 'order.created':
      case 'order.updated':
      case 'order.cancelled':
      case 'order.refunded':
      case 'order.returned': {
        const out = await handleCafe24Order(companyId, event, resource, ctx);
        // ★ 2026-12-05 C178 즉시 진입(설계서 §5-6-1) — 방금 쓴 신호(커밋 뒤) · 응답을 기다리지 않음 · 실패 = 정기 회차가 줍는다
        if (out.recorded.length > 0) void import('./journey-trigger-watcher').then((m) => m.enterSignalsNow(companyId, out.recorded)).catch(() => undefined);
        if (out.stale) return 'stale';
        break;
      }

      // ★ 2026-12-05 C178 관심 고객 재입고(설계서 §5-8) — 품절 해제만 · 기록 뒤 즉시 진입(응답을 기다리지 않음)
      case 'product.stock': {
        const recorded = await recordRestockInterest(companyId, resource, ctx);
        if (recorded.length > 0) void import('./journey-trigger-watcher').then((m) => m.enterSignalsNow(companyId, recorded)).catch(() => undefined);
        break;
      }

      case 'cart.added':
        // ★ 2026-07-03 — 장바구니 웹훅(90084). SDK 미설치 몰에서도 cart_add 신호 확보 (성과리포트 퍼널 축과 동일 이벤트명).
        // 비회원 장바구니(member_id 없음)는 고객 매칭 불가 — 기록 생략 (deliveries 원문은 이미 저장됨).
        {
          const cartExternalId = mallScopedIds(ctx.idScope, { memberId: resource.member_id || resource.customer_id }).memberExternalId;
          if (!cartExternalId) {
            console.log('[Cafe24 Adapter] cart.added 비회원 — 고객 매칭 생략');
            break;
          }
          await trackEvent(companyId, {
            source: 'cafe24',
            eventName: 'cart_add',
            externalId: cartExternalId,
            properties: {
              product_no: resource.product_no,
              product_name: resource.product_name,
              quantity: resource.quantity,
              // ★ 2026-12-05 C178 — 어느 몰의 장바구니인가(관심 고객 재입고가 이 몰의 상품 번호만 고른다 · cafe24-restock-interest)
              ...(ctx.idScope.mallId ? { mall_id: ctx.idScope.mallId } : {}),
            },
            occurredAt: resource.created_date || ctx.observedAt,
          });
        }
        break;

      default:
        console.log(`[Cafe24 Adapter] 처리하지 않는 event: ${event}`);
    }
  },

  extractMallIdFromWebhook(headers, body): string | null {
    const fromHeader = headers['x-cafe24-mall-id'] || headers['X-Cafe24-Mall-Id'];
    if (fromHeader) return Array.isArray(fromHeader) ? fromHeader[0] : fromHeader;
    return body?.resource?.mall_id || null;
  },

  extractEventFromWebhook(headers, body): string | null {
    // 구형(가정) 헤더 하위 호환 → 실제 형식(body.event_no) 순서로 식별 (2026-07-03 공식 문서 실측 정정)
    const fromHeader = headers['x-cafe24-event'] || headers['X-Cafe24-Event'];
    if (fromHeader) return Array.isArray(fromHeader) ? fromHeader[0] : fromHeader;
    return mapCafe24EventNo(body?.event_no);
  },

  buildIdempotencyKey(event: string, resource: Record<string, any>, body: Record<string, any>): string {
    // CT-85 — 엔티티(order_id·member_id) + 본문 해시. event_no는 이벤트 종류 번호라 전송 고유값으로 쓰지 않는다(★0925 C-12).
    return cafe24WebhookIdempotencyKey(event, resource, body);   // 수신 = 받은 시각 = 지금
  },
};

registerProvider(cafe24Adapter);
