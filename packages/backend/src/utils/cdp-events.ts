/**
 * ★ CT-21: 한줄로 CDP 이벤트 ingestion 컨트롤타워 — D172 (2026-05-19)
 *
 * 🎯 목적
 *   자사몰 → 한줄로AI 사용자 행동 이벤트 (view/cart/checkout/purchase/wishlist) 수집.
 *   - cdp_events 테이블에 저장됨
 *   - identity_link 매핑된 이벤트는 customer_id 자동 연결
 *   - 비회원 이벤트도 anonymous link로 저장되어 추후 회원 가입 시 자동 연결
 *
 * 📋 표준 event_name (Braze/Segment 정합)
 *   - page_view: 사용자가 페이지 방문
 *   - cart_add: 장바구니에 상품 담음
 *   - cart_remove: 장바구니에서 상품 제거
 *   - cart_view: 장바구니 페이지 진입
 *   - checkout_start: 결제 페이지 진입
 *   - checkout_complete: 결제 완료 (purchase 이벤트와 분리, Cafe24는 둘 다 기록)
 *   - purchase: 구매 완료 (cdp-orders.ts에서도 기록, 이벤트는 trigger용)
 *   - wishlist_add: 위시리스트 담음
 *   - wishlist_remove: 위시리스트 제거
 *   - product_view: 상품 페이지 진입
 *   - search: 검색 (query string 포함)
 *   - custom_*: 자사몰 자체 정의 (custom_ 접두사 필수)
 *
 * ⛔ 영구 원칙
 *   - properties JSONB는 최대 10KB (대용량 저장 X)
 *   - event_name은 표준 또는 'custom_' 접두사만 허용
 *   - source는 cdp_identity_links.source와 일치 필수
 */

import { UserFacingError } from './http-error';
import { query, pool, type TxRun } from '../config/database';
import { ensureAnonymousLink, linkBrowserMember } from './cdp-identity';
// ★ 2026-06-25 (gap 5): 자사몰 전송 시각 미래 클램프(커서·통계 왜곡 차단)
import { clampOccurredAt } from './cdp-occurred-at';
import { isUuid } from './normalize';
import { eventMallScopeSql } from './store-scope';
import { hasCartLiquidVars } from './liquid-templating';   // ★ 2026-11-02 장바구니 Liquid 판정 = 순수 파일 한 곳(보낼 글 판정 CT-J10 과 같은 함수)
import { maskPII } from './pii-masking';
import { isOverMonthlyCdpLimit, recordCdpApiCall } from './cdp-auth';
// ★ 2026-10-04 브라우저 식별 = 회원 토큰 확인 뒤에만(C1·C2)
import { verifyCdpMemberToken } from './cdp-member-token';
// ★ D214+ (2026-05-24) Unified Customer Profile 정합
import { fuseEventToCustomer } from './customer-cdp-fusion';
// ★ D215+ (2026-05-25) 인앱 메시지 트리거 매칭 fire-and-forget 로깅 (CT-82)
import { listInAppTriggerCandidates } from './inapp-trigger-engine';

// ═══════════════════════════════════════════════════════════
// 타입 + 표준 이벤트
// ═══════════════════════════════════════════════════════════

export const STANDARD_EVENT_NAMES = [
  'page_view',
  'cart_add',
  'cart_remove',
  'cart_view',
  'checkout_start',
  'checkout_complete',
  'purchase',
  'wishlist_add',
  'wishlist_remove',
  'product_view',
  'search',
  // D183 (2026-05-20): SMS/카톡 단축 URL 클릭 트래킹 — accumulateCampaignLearning 정확도 학습
  'message_click',
] as const;

export type StandardEventName = typeof STANDARD_EVENT_NAMES[number];

export interface TrackEventInput {
  source: string;                          // 'cafe24' / 'shopify' / 'custom_sdk' 등
  eventName: string;                       // 표준 또는 'custom_*'
  // 회원 식별 (둘 중 하나 필수, 둘 다 전달되면 externalId 우선)
  externalId?: string;                     // 자사몰 회원 ID (회원 이벤트)
  anonymousId?: string;                    // 비회원 추적 ID (브라우저 cookie 등)
  // ★ 2026-09-26 한줄로 V2 R1-15 — 우리가 발급한 링크가 이미 아는 수신 고객(단축 URL 원장).
  //   회원 연결이 고객을 못 채운 경우에만 쓴다(그 회사 고객일 때만 · 외부 입력 경로에서는 넘기지 않는다).
  knownCustomerId?: string;
  // 이벤트 데이터
  properties?: Record<string, any>;        // 최대 10KB
  occurredAt?: string;                     // ISO datetime (미설정 시 NOW)
}

export interface TrackEventResult {
  eventId: string;
  identityLinkId: string | null;
  customerId: string | null;
}

const MAX_PROPERTIES_BYTES = 10 * 1024; // 10KB

// ═══════════════════════════════════════════════════════════
// 검증 헬퍼
// ═══════════════════════════════════════════════════════════

export function validateEventName(eventName: string): { ok: boolean; error?: string } {
  if (!eventName || typeof eventName !== 'string') {
    return { ok: false, error: 'event_name은 필수 문자열입니다.' };
  }
  if (eventName.length > 50) {
    return { ok: false, error: 'event_name은 50자 이하만 허용됩니다.' };
  }
  if ((STANDARD_EVENT_NAMES as readonly string[]).includes(eventName)) {
    return { ok: true };
  }
  if (eventName.startsWith('custom_') && /^custom_[a-z0-9_]+$/.test(eventName)) {
    return { ok: true };
  }
  return {
    ok: false,
    error: `허용되지 않는 event_name: ${eventName}. 표준 이벤트 또는 'custom_' 접두사를 사용하세요.`,
  };
}

export function validateProperties(properties: any): { ok: boolean; error?: string } {
  if (properties === null || properties === undefined) return { ok: true };
  if (typeof properties !== 'object' || Array.isArray(properties)) {
    return { ok: false, error: 'properties는 객체여야 합니다.' };
  }
  try {
    const json = JSON.stringify(properties);
    if (Buffer.byteLength(json, 'utf8') > MAX_PROPERTIES_BYTES) {
      return { ok: false, error: `properties가 최대 ${MAX_PROPERTIES_BYTES} bytes를 초과했습니다.` };
    }
  } catch {
    return { ok: false, error: 'properties JSON 직렬화에 실패했습니다.' };
  }
  return { ok: true };
}

// ═══════════════════════════════════════════════════════════
// ★ 2026-10-27 자사몰 대비 K1-7 — 주문 사건 쓰기(주문 CT 전용 · import = cdp-orders.ts 하나 · R22)
// ═══════════════════════════════════════════════════════════

/** 주문 사건 이름 — purchase = 결제된 적 있는 주문 · order_placed = 결제 전 · 결제 실패 · 취소가 먼저 온 주문(I1 · 표준 목록 밖) */
export type OrderEventName = 'purchase' | 'order_placed';

/**
 * 주문 사건 1행 INSERT — 주문 CT 의 트랜잭션 연결(run)로 쓴다(표식 · 고객 요약과 한 트랜잭션 · K1-2).
 * 예약 이름 바꾸기 · 표준 이름 검사를 지나지 않는 내부 길이라 밖에서 부르지 않는다(R22 계약). 고객 · 연결은 syncOrder 의 식별이 이미 만들었다.
 */
export async function trackOrderEvent(
  run: TxRun,
  companyId: string,
  input: { name: OrderEventName; source: string; identityLinkId: string; customerId: string; properties: Record<string, unknown>; occurredAt: string },
): Promise<{ eventId: string }> {
  if (input.name !== 'purchase' && input.name !== 'order_placed') throw new Error(`not an order event name: ${input.name}`);   // 내부 길 계약 위반(고객 문장 아님)
  const propsCheck = validateProperties(input.properties);
  if (!propsCheck.ok) throw new Error(propsCheck.error);
  const r = await run(
    `INSERT INTO cdp_events (
      id, company_id, identity_link_id, customer_id, event_name, properties, source, occurred_at, created_at
    ) VALUES (
      gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb, $6, $7, NOW()
    )
    RETURNING id`,
    [companyId, input.identityLinkId, input.customerId, input.name, JSON.stringify(input.properties || {}), input.source, clampOccurredAt(input.occurredAt, new Date())],
  );
  return { eventId: String(r.rows[0].id) };
}

// ═══════════════════════════════════════════════════════════
// 메인 — trackEvent
// ═══════════════════════════════════════════════════════════

/**
 * CDP 이벤트 1건 INSERT.
 * - externalId 전달: 기존 link 매칭 → customer_id 매핑
 * - anonymousId 전달 + externalId 미전달: anonymous link 생성 (customer_id NULL)
 * - 둘 다 미전달: 오류
 */
export async function trackEvent(
  companyId: string,
  input: TrackEventInput
): Promise<TrackEventResult> {
  // ★ 2026-10-27 자사몰 대비 K1-7 — 구매 사건 이름은 주문 CT(trackOrderEvent) 만 쓴다. 서버 /event 로 온 purchase 도 브라우저와 같이 바꿔 적는다.
  const reserved = RESERVED_EVENT_RENAME[input.eventName];
  if (reserved) {
    console.log(`[CDP Events] 예약 이름을 바꿔 적습니다 company=${companyId} ${input.eventName} → ${reserved}`);
    input = { ...input, eventName: reserved };
  }
  const eventNameCheck = validateEventName(input.eventName);
  if (!eventNameCheck.ok) {
    throw new Error(eventNameCheck.error);
  }
  const propsCheck = validateProperties(input.properties);
  if (!propsCheck.ok) {
    throw new Error(propsCheck.error);
  }
  if (!input.source) {
    throw new UserFacingError(400, 'CDP_INPUT', 'source는 필수입니다.');
  }

  let identityLinkId: string | null = null;
  let customerId: string | null = null;

  // externalId 우선 (회원 이벤트)
  if (input.externalId) {
    const linkRow = await query(
      `SELECT id, customer_id FROM cdp_identity_links
       WHERE company_id = $1::uuid AND source = $2 AND external_id = $3
       LIMIT 1`,
      [companyId, input.source, input.externalId]
    );
    if (linkRow.rows.length > 0) {
      identityLinkId = linkRow.rows[0].id;
      customerId = linkRow.rows[0].customer_id || null;
      // last_seen 갱신 (fire-and-forget)
      void query(
        `UPDATE cdp_identity_links SET last_seen_at = NOW(), updated_at = NOW() WHERE id = $1::uuid`,
        [identityLinkId]
      );
    } else {
      // 비식별된 externalId — anonymous link 생성 (회원가입 트래킹 흐름 일치)
      identityLinkId = await ensureAnonymousLink(companyId, input.source, input.externalId);
    }
  } else if (input.anonymousId) {
    // 비회원 추적 — anonymous_<id> 형식으로 link 생성
    const anonExtId = `anon_${input.anonymousId}`;
    identityLinkId = await ensureAnonymousLink(companyId, input.source, anonExtId);
  } else {
    throw new UserFacingError(400, 'CDP_INPUT', 'externalId 또는 anonymousId 중 하나는 필수입니다.');
  }

  // 이벤트 INSERT — occurred_at은 미래 클램프(파싱 실패/미전달 → now, 과거는 그대로)
  const occurredAt = clampOccurredAt(input.occurredAt, new Date());
  // ★ 2026-09-26 한줄로 V2 R1-15 — 회원 연결이 못 채우면 발급 원장이 아는 수신 고객으로(그 회사 고객 한정 · INSERT 안 하위 조회).
  //   지워진·다른 회사 고객이면 NULL → FK 위반으로 이벤트를 잃지 않는다. 회원 연결이 찾은 고객은 그대로(기존 동작 불변).
  const knownCustomerId = input.knownCustomerId && isUuid(String(input.knownCustomerId)) ? String(input.knownCustomerId) : null;

  const result = await query(
    `INSERT INTO cdp_events (
      id, company_id, identity_link_id, customer_id,
      event_name, properties, source, occurred_at, created_at
    ) VALUES (
      gen_random_uuid(), $1::uuid, $2::uuid,
      COALESCE($3::uuid, (SELECT c.id FROM customers c WHERE c.id = $8::uuid AND c.company_id = $1::uuid)),
      $4, $5::jsonb, $6, $7, NOW()
    )
    RETURNING id, customer_id`,
    [
      companyId,
      identityLinkId,
      customerId,
      input.eventName,
      JSON.stringify(input.properties || {}),
      input.source,
      occurredAt,
      knownCustomerId,
    ]
  );
  customerId = result.rows[0]?.customer_id || null;

  // ★ D214+ (2026-05-24) customer-level union 통합 (CT-72 + CT-71)
  //   cart_add / wishlist_add / page_view 영역 → customers 컬럼 union (fuseEventToCustomer)
  //   ★ 2026-09-27 한줄로 V2 R181 — unified profile 재계산은 5분 증분 워커(cdp-profile-recompute-worker)가 한다.
  //   옛: 이벤트마다 즉시 재계산 + 워커가 같은 고객을 또 재계산(이중 작업).
  if (customerId) {
    await fuseEventToCustomer(companyId, customerId, input.eventName, occurredAt).catch((err) => {
      console.warn('[CDP Events] fuseEventToCustomer 실패 (이벤트 INSERT 성공):', err);
    });
  }

  // ★ D215+ (2026-05-25) 인앱 메시지 트리거 매칭 후보 fire-and-forget 로깅 (CT-82)
  //   실제 인앱 표시는 SDK가 GET /inapp/active 호출 시 수행. 본 영역은 매칭 후보 수 로깅만.
  //   대상 이벤트: cart_add / cart_view / page_view / checkout_start 4종 (인앱 트리거 표준).
  const INAPP_TRIGGER_EVENTS = new Set([
    'cart_add', 'cart.add',
    'cart_view', 'cart.view',
    'page_view', 'page.view',
    'checkout_start', 'checkout.start',
  ]);
  if (INAPP_TRIGGER_EVENTS.has(input.eventName)) {
    void listInAppTriggerCandidates(companyId, input.eventName).then((candidateIds) => {
      if (candidateIds.length > 0) {
        console.log(`[CDP Events] 인앱 트리거 매칭 후보 ${candidateIds.length}건 (event=${input.eventName}, companyId=${companyId})`);
      }
    }).catch((err) => {
      console.warn('[CDP Events] listInAppTriggerCandidates 실패:', err);
    });
  }

  return {
    eventId: result.rows[0].id,
    identityLinkId,
    customerId,
  };
}

// ═══════════════════════════════════════════════════════════
// 최근 이벤트 조회 (CdpSettingsPage 디버깅 + 운영 모니터링)
// ═══════════════════════════════════════════════════════════

export interface RecentEventsResult {
  events: Array<{
    id: string;
    eventName: string;
    properties: Record<string, any>;
    source: string;
    customerId: string | null;
    externalId: string | null;
    occurredAt: string;
  }>;
  total: number;
}

// ═══════════════════════════════════════════════════════════
// 장바구니 리커버리 — 발송 메시지에 담은 상품 노출 (Liquid {{ cart.* }})
//   journey-executor가 cart 여정 발송 직전 호출. connected-content와 동일 패턴:
//   템플릿이 {{ cart.* }} 참조할 때만 조회(불요 쿼리 0) + 실패 시 빈 객체(발송 차단 X).
// ═══════════════════════════════════════════════════════════

/** 본문에 {{ cart.* }} Liquid 변수가 있는지 (게이팅) — ★ 2026-11-02 판정 = liquid-templating 한 곳(보낼 글 판정과 같은 함수) */
export { hasCartLiquidVars };

/**
 * 고객의 가장 최근 cart_add 이벤트 properties를 Liquid 컨텍스트 { cart: {...} }로 반환.
 * - 템플릿이 {{ cart.* }} 미참조 시 빈 객체 (쿼리 skip)
 * - 이벤트 없거나 오류 시 빈 객체 (발송 차단 X)
 * - 사용 예: {{ cart.product_name }} / {{ cart.price }} / {{ cart.product_url }}
 */
export async function enrichLiquidContextWithCart(
  template: string,
  companyId: string,
  customerId: string | null,
  /** ★ 1229 C217 — 여정 주인의 범위 조각(담당자 = 자기 몰에서 담은 것만 · 빈 글자 = 지금 그대로) */
  scopeSql = '',
): Promise<Record<string, any>> {
  if (!customerId || !hasCartLiquidVars(template)) return {};
  try {
    const r = await query(
      `SELECT properties FROM cdp_events
       WHERE company_id = $1::uuid AND customer_id = $2::uuid AND event_name = 'cart_add'${eventMallScopeSql(scopeSql, 'properties', '$1::uuid')}
       ORDER BY occurred_at DESC LIMIT 1`,
      [companyId, customerId]
    );
    if (r.rows.length === 0) return {};
    const props = r.rows[0].properties;
    if (!props || typeof props !== 'object') return {};
    return { cart: props };
  } catch (err: any) {
    console.log('[CDP cart context] skip:', err?.message || err);
    return {};
  }
}

// ═══════════════════════════════════════════════════════════
// 브라우저 SDK 배치 ingestion (v0.3.5) — POST /api/cdp/ingest 전용
//   SDK type → 표준 event_name 정규화 + identify 식별 + 익명→회원 소급(stitching).
//   옛 inline INSERT는 없는 event_type/payload 컬럼 참조로 항상 503 → 본 함수로 교체.
//   장바구니 리커버리 엔진(matchCartAbandon)이 customer_id IS NOT NULL만 잡으므로,
//   로그인 전 담은 카트도 식별 시점에 소급 연결되어야 발송 대상이 된다.
// ═══════════════════════════════════════════════════════════

// SDK 이벤트 type → cdp_events.event_name 정규화 매핑 (track은 e.event 직접 사용)
const BROWSER_TYPE_TO_EVENT_NAME: Record<string, string> = {
  pageview: 'page_view',
  click: 'click',
  identify: 'identify',
  consent: 'consent',
};

// 정규화 시 properties에서 제외할 control 키 (식별 정보 + 구조 키)
// ★ 2026-10-04 member_token 추가 — 회원 토큰(1시간 유효 서명값)이 이벤트 기록·최근 이벤트 화면에 남지 않게.
const BROWSER_CONTROL_KEYS = new Set([
  'type', 'trust_level', 'external_id', 'email', 'phone', 'name', 'event', 'properties', 'member_token',
]);

/**
 * ★ 2026-10-04 브라우저가 보낸 'purchase' 는 결제 사실이 아니라 「결제 완료 화면을 봤다」는 신호다 → checkout_complete 로 적는다.
 * 주문의 진실은 서버 쪽 한 곳(몰 웹훅·폴링 · 비밀키 /order)이 갖는다. 옛: GA4 dataLayer 의 purchase 가 그대로 'purchase' 로 들어가
 * 같은 주문이 몰 웹훅 purchase 와 두 건이 됐다(성과·여정 이중 계상) · 공개키만으로 구매 이벤트를 지어낼 수 있었다
 * (2026-10-04 싱크·자사몰 전수점검 SDK2 · C2). SDK 만 단 몰의 구매는 비밀키 /api/cdp/order 로 받는다.
 */
// ★ 2026-10-27 자사몰 대비 K1-7 — 이름만 바꿔 서버 /event(trackEvent)도 같은 표를 쓴다(구매 사건 = 주문 CT 의 결제 확정만 · I1).
const RESERVED_EVENT_RENAME: Record<string, string> = { purchase: 'checkout_complete' };

export interface BrowserIngestBatch {
  anonymousId: string | null;
  sessionId: string | null;
  schemaVersion: string;
  sentAt: string | null;
  events: Array<Record<string, any>>;
  /** ★ 2026-10-04 SDK 가 그 페이지에서 받은 회원 증명(identify 없는 배치의 고객 연결 근거 · 토큰 검증 뒤에만 쓴다) */
  member?: { externalId: string; memberToken: string } | null;
}

export interface BrowserIngestResult {
  accepted: number;
  customerId: string | null;
  backfilled: number;
}

interface NormalizedBrowserEvent {
  eventName: string;
  properties: Record<string, any>;
  trustLevel: string;
}

/**
 * SDK 원본 이벤트 1건 → (event_name, properties, trust_level) 정규화.
 * - track: e.event = event_name (validateEventName 통과 시), e.properties = properties
 * - pageview/click/identify/consent: 매핑 테이블 + 잔여 필드 properties
 * 미지원 type 또는 미허용 track event = null (skip).
 */
function normalizeBrowserEvent(e: Record<string, any>): NormalizedBrowserEvent | null {
  const type = String(e?.type || '');
  const trustLevel = String(e?.trust_level || 'observed');

  if (type === 'track') {
    const rawName = String(e?.event || '');
    if (!validateEventName(rawName).ok) return null;
    const eventName = RESERVED_EVENT_RENAME[rawName] || rawName;
    const props = e?.properties && typeof e.properties === 'object' && !Array.isArray(e.properties)
      ? e.properties
      : {};
    return { eventName, properties: maskPII(props) as Record<string, any>, trustLevel };
  }

  const mapped = BROWSER_TYPE_TO_EVENT_NAME[type];
  if (!mapped) return null;

  const rest: Record<string, any> = {};
  for (const [k, v] of Object.entries(e)) {
    if (!BROWSER_CONTROL_KEYS.has(k)) rest[k] = v;
  }
  return { eventName: mapped, properties: maskPII(rest) as Record<string, any>, trustLevel };
}

/** 회원 번호가 몰 접두 꼴(`{몰}:{번호}`)이면 그대로 · 접두 없는 번호(회원 아이디일 수 있다)는 남기지 않는다 */
const mallMemberRef = (externalId: unknown): string | null => {
  const s = String(externalId ?? '');
  return s.includes(':') ? s.slice(0, 200) : null;
};

/**
 * 브라우저 SDK 배치 1건을 cdp_events에 정규화 적재.
 * 1) 배치 식별 해소: 회원 토큰이 맞는 identify(또는 회원 증명) → 서버 연결의 고객에 잇기만(linkBrowserMember · ★1028 K4)
 * 2) 트랜잭션 INSERT (정규화된 모든 이벤트)
 * 3) identify로 신규 식별 시 같은 anonymous_id의 옛 익명 이벤트에 customer_id 소급(stitching)
 */
export async function ingestBrowserEvents(
  companyId: string,
  batch: BrowserIngestBatch
): Promise<BrowserIngestResult> {
  const anonymousId = batch.anonymousId || null;
  // occurred_at은 미래 클램프(파싱 실패/미전달 → now, 과거는 그대로)
  const occurred = clampOccurredAt(batch.sentAt, new Date());

  // ── 0. 월간 호출 한도 게이팅 (요금제별) — 다른 endpoint와 동일 안전장치 ──
  if (await isOverMonthlyCdpLimit(companyId)) {
    void recordCdpApiCall(companyId, 'event', 429, 0);
    const err: any = new Error('이번 달 CDP 호출 한도를 초과했습니다.');
    err.code = 'MONTHLY_LIMIT_EXCEEDED';
    throw err;
  }

  // ── 1. 배치 식별 해소 ──
  let customerId: string | null = null;
  let identityLinkId: string | null = null;
  let didIdentify = false;
  let memberRef: string | null = null;   // ★ 1229 C217 — 증명된 회원 번호(몰 접두 꼴만) = 이 행동이 일어난 몰(store-scope eventMallScopeSql)

  // ★ 2026-10-04 브라우저 배치를 고객에 잇는 근거는 몰 서버가 비밀키로 받은 회원 토큰이 **이 회사·이 회원**과 맞는 것 하나뿐이다.
  //   이 입구는 공개키 + Origin 헤더 글자 비교뿐이라(Origin 은 브라우저 밖에서 바꿔 보낼 수 있다) 누구나 부를 수 있다.
  //   옛: 피해자 이메일만 알면 identify 가 그 고객의 이름·이메일을 덮고 휴대폰을 공격자 번호로 바꿨다(점유자 없으면 자동 갱신)
  //   + 그 고객 이름으로 장바구니·구매 이벤트를 지어내 여정 발송을 일으켰다(2026-10-04 전수점검 C1·C2).
  //   ① 배치의 **마지막** identify 하나 — 토큰이 맞으면 식별, 틀리면 익명(앞의 다른 identify 로 물러나지 않는다 · Codex 1004 R2 high:
  //      정상 A 뒤 로그아웃·다른 회원이 같은 배치에 오면 A 로 물러나 뒤 행동까지 A 에게 붙었다). 토큰 없는 A 뒤 토큰 있는 A 는 잡힌다(R1 medium).
  //      SDK 는 회원이 바뀌면 큐를 먼저 보내 한 배치에 한 사람만 담는다(transport.ts identityKey).
  //   ② identify 가 없으면 배치에 실린 회원 증명(`member` · SDK 가 그 페이지에서 받은 토큰을 매 전송에 싣는다) — 고객 정보는 고치지 않고 연결만 찾는다
  //   ③ 그 밖은 익명. 옛: anonymous_id 로 예전 연결 고객을 다시 썼다 → 공용 PC 에서 로그아웃 뒤 다른 사람의 행동이 앞사람에게 붙었고
  //      토큰이 틀린 배치도 그 고객 것으로 들어갔다(Codex 1004 R1 high). 인앱 개인화 읽기와 같은 토큰(R1-49).
  // 종류만으로 마지막 identify 를 고른 뒤 아이디·토큰을 검사한다 — 아이디가 빈 identify 를 먼저 걸러 내면 앞 회원으로 물러났다(Codex 1004 R3 high)
  const identifyEvts = batch.events.filter((e) => e?.type === 'identify');
  const lastIdentify = identifyEvts[identifyEvts.length - 1];
  const identifyEvt = lastIdentify && lastIdentify.external_id
    && verifyCdpMemberToken(lastIdentify.member_token, companyId, String(lastIdentify.external_id))
    ? lastIdentify
    : undefined;
  if (identifyEvts.length > 0 && !identifyEvt) {
    console.log('[CDP ingestBrowser] 회원 토큰 없음·불일치 — 식별 없이 익명 적재');
  }
  // ★ 2026-10-28 자사몰 대비 K4(I5 · R23) — 브라우저는 고객을 **잇기만** 한다. 페이지가 보낸 이메일 · 전화 · 이름은 쓰지 않는다
  //   (옛: identifyCustomer 로 회원 프로필 · 전화를 덮었다 · M5). 근거 = 그 회원 번호의 서버 연결이 가리키는 고객 하나(CT linkBrowserMember).
  if (identifyEvt) {
    const r = await linkBrowserMember(companyId, String(identifyEvt.external_id));
    if (r) {
      customerId = r.customerId;
      identityLinkId = r.linkId;
      didIdentify = true;
      memberRef = mallMemberRef(identifyEvt.external_id);
    } else {
      console.log('[CDP ingestBrowser] 서버 연결이 없거나 고객이 둘 이상 — 익명 적재');
    }
  }

  // ② identify 가 없는 배치 = 배치에 실린 회원 증명으로만 잇는다(없거나 틀리면 익명 · 같은 CT)
  if (!customerId && identifyEvts.length === 0 && batch.member?.externalId
    && verifyCdpMemberToken(batch.member.memberToken, companyId, batch.member.externalId)) {
    customerId = (await linkBrowserMember(companyId, batch.member.externalId))?.customerId ?? null;
    if (customerId) memberRef = mallMemberRef(batch.member.externalId);
  }

  // 익명 이벤트라도 anonymous link 1건 보장 (추후 회원 가입 시 추적 흐름 일치)
  if (!identityLinkId && anonymousId) {
    try {
      identityLinkId = await ensureAnonymousLink(companyId, 'sdk', `anon_${anonymousId}`);
    } catch (err: any) {
      console.log('[CDP ingestBrowser] anonymous link skip:', err?.message || err);
    }
  }

  // ── 2. 정규화 + 트랜잭션 INSERT ──
  const client = await pool.connect();
  let accepted = 0;
  const fusedEventNames: string[] = [];
  try {
    await client.query('BEGIN');
    for (const e of batch.events) {
      const norm = normalizeBrowserEvent(e);
      if (!norm) continue;
      // properties 10KB 한도 — 초과 이벤트만 skip (다른 이벤트 적재는 계속, trackEvent와 동일 규칙)
      if (!validateProperties(norm.properties).ok) {
        console.log(`[CDP ingestBrowser] properties 한도 초과 skip — event=${norm.eventName}`);
        continue;
      }
      await client.query(
        `INSERT INTO cdp_events (
           id, company_id, identity_link_id, customer_id,
           event_name, properties, source,
           anonymous_id, session_id, trust_level, schema_version,
           occurred_at, sent_at, received_at, created_at
         ) VALUES (
           gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid,
           $4, $5::jsonb, 'sdk',
           $6, $7, $8, $9,
           $10, $11, NOW(), NOW()
         )`,
        [
          companyId,
          identityLinkId,
          customerId,
          norm.eventName,
          JSON.stringify({ ...(norm.properties || {}), ...(memberRef ? { member_ref: memberRef } : {}) }),
          anonymousId,
          batch.sessionId || null,
          norm.trustLevel,
          batch.schemaVersion,
          occurred,
          batch.sentAt || occurred.toISOString(),
        ]
      );
      accepted++;
      fusedEventNames.push(norm.eventName);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  // ── 3. 익명→회원 소급 (stitching) ──
  //   ★ 2026-08-02 §11-5(§9-N5 종결) — created_at(도착 축)도 지금으로 갱신한다.
  //     여정 커서는 도착 순서로 도는데, customer_id만 소급하면 그 행의 도착 시각이 커서 뒤라
  //     식별된 구매·행동이 영영 여정에 못 들어간다(§11-B가 남긴 구멍). 여정에게 이 행은
  //     "지금 도착"한 것이 맞다 — 익명이던 동안에는 커서가 소비할 수 없었으므로(customer_id IS NULL
  //     필터) 재소비·중복 진입이 없다. occurred_at(발생 시각)은 그대로라 통계·귀속은 안 움직인다.
  let backfilled = 0;
  if (customerId && anonymousId && didIdentify) {
    const upd = await query(
      `UPDATE cdp_events SET customer_id = $1::uuid, created_at = NOW()
              ${memberRef ? `, properties = properties || jsonb_build_object('member_ref', $4::text)` : ''}
       WHERE company_id = $2::uuid AND anonymous_id = $3
         AND customer_id IS NULL
         AND received_at >= NOW() - INTERVAL '30 days'`,
      [customerId, companyId, anonymousId, ...(memberRef ? [memberRef] : [])]
    );
    backfilled = upd.rowCount || 0;
  }

  // ── 3-1. 고객 행 신호 반영 — ★ 2026-09-27 한줄로 V2 R182: 서버 trackEvent와 같은 CT(fuseEventToCustomer).
  //   옛: 브라우저 SDK 적재는 cdp_events에만 넣어 장바구니·위시·페이지 조회가 고객 행에 안 쌓였다(여정 기회·추천 신호 누락).
  //   프로필 재계산은 5분 증분 워커가 한다(R181 — 이벤트마다 즉시 재계산하지 않는다).
  if (customerId && fusedEventNames.length > 0) {
    for (const name of fusedEventNames) {
      await fuseEventToCustomer(companyId, customerId, name, occurred).catch((err) => {
        console.warn('[CDP ingestBrowser] fuseEventToCustomer 실패 (이벤트 INSERT 성공):', err);
      });
    }
  }

  // ── 4. 호출 한도 집계 (fire-and-forget) — accepted 건수만큼 누적 ──
  if (accepted > 0) {
    void recordCdpApiCall(companyId, 'event', 200, accepted);
  }

  return { accepted, customerId, backfilled };
}
