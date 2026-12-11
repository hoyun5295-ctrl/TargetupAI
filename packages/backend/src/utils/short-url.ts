/**
 * ★ CT-40: 단축 URL 생성/조회 컨트롤타워 — D183 (2026-05-20)
 *
 * 🎯 목적
 *   SMS/카톡 본문의 긴 URL을 짧은 hash로 단축 + 클릭 트래킹.
 *   - 단축 URL = {SHORT_URL_BASE}/{hash} (예: https://app.hanjul.ai/c/aB3xY9zQ)
 *   - 클릭 시 cdp_events 'message_click' 기록 + 원본 URL redirect
 *   - accumulateCampaignLearning 영역에서 정확한 click_count 학습 (D182 cron 통합)
 *
 * 📋 hash 매트릭스
 *   - base62 (0-9 a-z A-Z) 8자 = 62^8 = 218조 영역 → 충돌 거의 0
 *   - 충돌 시 재시도 최대 3회
 *
 * ⛔ 영구 원칙
 *   - 단축 실패 시 원본 URL 그대로 반환 (안전 영역)
 *   - 만료된 단축 URL = redirect 차단 + fallback URL
 */

import { UserFacingError } from './http-error';
import { query } from '../config/database';
import { randomBytes } from 'crypto';
import { eucKrByteLength } from './message-byte';   // ★ C143 길이 범위(shortenedLengthBounds)
import { normOrigin } from './mall-origins';
import { companyListAllows } from './sns-constants';

const HASH_LENGTH = 8;
const HASH_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const SHORT_URL_BASE = (process.env.SHORT_URL_BASE || 'https://app.hanjul.ai/c').replace(/\/+$/, '');

/**
 * ★ 2026-10-28 B-1028-1 — 담당자 링크 경로(토큰이 # 뒤 · 문자로 담당자에게만 간다). 단축 주소 클릭이 이 경로면 고객 클릭이 아니다 =
 *   cdp_events 에 기록하지 않는다(토큰이 든 원래 주소가 회사 이벤트 조회로 새지 않게 · 발송 시각 학습 등 고객 클릭 통계에 섞이지 않게).
 *   옛: 이동 처리의 정규식이 승인 링크 둘(충전 · 대행)만 알아 자동마케팅 멈춤 링크는 기록됐다. 새 담당자 링크 = 이 목록에 같은 커밋으로(계약 시험이 원천에서 뽑아 대조).
 */
// ★ 2026-11-02 엔진 재설계 E5-4 — 담당자 상황판(manager-board)도 담당자 링크(토큰이 고객 클릭 기록에 남지 않게)
export const MANAGER_LINK_PATHS = ['charge-approve', 'agency-approve', 'autosend-stop', 'journey-pause', 'planner-confirm', 'planner-recheck', 'manager-board', 'agency-unlock'] as const;
const MANAGER_LINK_RE = new RegExp(`/(?:${MANAGER_LINK_PATHS.join('|')})(?:#|\\?|$)`);
export function isManagerLinkUrl(fullUrl: string): boolean {
  return MANAGER_LINK_RE.test(String(fullUrl || ''));
}

// ── ★ 2026-11-22 C156 문자 링크 유입 표식(설계서 docs/2026-11-22-c156-message-link-inflow-design.md §2 S1) ──
//   추적 링크가 넘겨주는 주소 끝에 우리만 쓰는 쿼리 칸 하나를 붙여, 그 방문을 유입 경로 「한줄로 메시지 링크」로 가린다(읽는 쪽 = inflow-channel).
//   ⛔ 붙이는 것은 판정표를 전부 지난 주소뿐 · 있던 글자는 한 글자도 바꾸지 않는다 · 넘겨주기 길에서 DB 를 읽지 않는다.

/** 붙이는 칸 이름 · 붙이는 글자(읽는 쪽 inflowOwnSql 도 이 상수로 만든다) */
export const INFLOW_MARK_KEY = 'hanjul_link';
export const INFLOW_MARK = `${INFLOW_MARK_KEY}=1`;
/** 켜는 회사 명단(비어 있음 = 닫힘 · `*` = 전 회사 · 회사 id 쉼표 목록) */
export const INFLOW_TAG_ENV = 'SHORT_URL_INFLOW_TAG';
const INFLOW_URL_MAX = 2000;
const INFLOW_PARAMS_MAX = 8;
const INFLOW_NAME_RE = /^[A-Za-z0-9_.\-\[\]]{1,40}$/;
/** 값 = 24자까지 · 영숫자와 몇 기호만(긴 값 · `/` `=` `:` 가 든 값 = 서명 · 토큰 · 인코딩된 덩어리일 수 있다) */
const INFLOW_VALUE_RE = /^[A-Za-z0-9_.\-,%+]{0,24}$/;
/** 서명 · 인증류 칸 이름(소문자) — 같은 이름 · 앞 글자 · 끝 글자 */
const INFLOW_SIGNED_NAMES = new Set([
  'sig', 'sign', 'signature', 'token', 'auth', 'authorization', 'key', 'apikey', 'api_key', 'hmac', 'hash', 'expires', 'expire', 'exp',
  'nonce', 'ticket', 'otp', 'password', 'passwd', 'pw', 'secret', 'session', 'sessionid', 'session_id', 'sid', 'code', 'state', 'policy', 'credential',
]);
const INFLOW_SIGNED_PREFIX = ['x-amz-', 'x-goog-'];
const INFLOW_SIGNED_SUFFIX = ['token', 'signature', 'secret', 'password', '_sig'];

/**
 * (순수) 이 주소가 표식을 붙여도 되는 꼴이면 그 Origin(정규화한 값) · 아니면 null(= 원문 그대로 넘긴다).
 *   위에서부터 하나라도 걸리면 null: ① 길이 · 읽기 실패 · http(s) 아님 · 사용자 정보 ② 담당자 링크 ③ 조각(#) ④ 칸 8개 초과
 *   ⑤ 칸의 이름 · 값이 단순한 꼴이 아님 · `=` 없는 칸 ⑥ 고객이 단 utm_source · 이미 붙은 표식 · 서명 인증류 이름.
 */
export function inflowTagOrigin(fullUrl: string): string | null {
  const raw = String(fullUrl || '');
  if (!raw || raw.length > INFLOW_URL_MAX) return null;
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  if (isManagerLinkUrl(raw)) return null;
  if (raw.includes('#')) return null;
  const q = raw.indexOf('?');
  const queryText = q < 0 ? '' : raw.slice(q + 1);
  const body = queryText.endsWith('&') ? queryText.slice(0, -1) : queryText;   // 끝의 `&` 하나는 빈 칸이 아니다
  const parts = body === '' ? [] : body.split('&');
  if (parts.length > INFLOW_PARAMS_MAX) return null;
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq < 0) return null;
    const name = part.slice(0, eq);
    if (!INFLOW_NAME_RE.test(name) || !INFLOW_VALUE_RE.test(part.slice(eq + 1))) return null;
    const n = name.toLowerCase();
    if (n === 'utm_source' || n === INFLOW_MARK_KEY) return null;
    if (INFLOW_SIGNED_NAMES.has(n) || INFLOW_SIGNED_PREFIX.some((x) => n.startsWith(x)) || INFLOW_SIGNED_SUFFIX.some((x) => n.endsWith(x))) return null;
  }
  return normOrigin(u.origin);
}

/** (순수) 넘겨줄 주소 — 붙여도 되는 꼴이고 Origin 이 등록 목록에 있을 때만 받은 글자 **뒤에** 표식을 붙인다 · 그 밖 = 받은 주소 그대로 */
export function inflowTaggedUrl(fullUrl: string, allowedOrigins: readonly string[]): string {
  const origin = inflowTagOrigin(fullUrl);
  if (!origin || !allowedOrigins.map(normOrigin).includes(origin)) return fullUrl;
  const sep = !fullUrl.includes('?') ? '?' : /[?&]$/.test(fullUrl) ? '' : '&';
  return `${fullUrl}${sep}${INFLOW_MARK}`;
}

/** 등록 Origin 기억을 새로 채우는 간격 · 이보다 오래된 기억은 쓰지 않는다(채우기가 멈췄다 = 원문으로 넘긴다) */
export const INFLOW_ORIGIN_REFRESH_MS = 60_000;
export const INFLOW_ORIGIN_STALE_MS = 300_000;
const originMemo: { at: number; byCompany: Map<string, string[]> } = { at: 0, byCompany: new Map() };
let originRefreshing = false;

/** (동기 · DB 0) 그 회사의 등록 Origin 목록 — 기억이 없거나 오래됐으면 null · 등록이 없는 회사 = 빈 목록 */
export function allowedOriginsNow(companyId: string, now: number = Date.now()): string[] | null {
  if (originMemo.at === 0 || now - originMemo.at > INFLOW_ORIGIN_STALE_MS) return null;
  return originMemo.byCompany.get(String(companyId)) || [];
}

async function loadInflowOrigins(all: boolean, ids: string[]): Promise<Array<{ id: string; origins: string[] }>> {
  const r = await query(
    `SELECT id, cdp_allowed_origins FROM companies
      WHERE COALESCE(array_length(cdp_allowed_origins, 1), 0) > 0 AND ($1::boolean OR id = ANY($2::uuid[]))`,
    [all, ids],
  );
  return r.rows.map((x: any) => ({ id: String(x.id), origins: Array.isArray(x.cdp_allowed_origins) ? x.cdp_allowed_origins.map(String) : [] }));
}

/**
 * 등록 Origin 기억을 통째로 새로 채운다 — 명단이 비면 기억을 비우고 끝(DB 0) · 앞 채우기가 끝나지 않았으면 이번 차례를 건너뛴다
 *   (동시에 도는 조회 = 언제나 하나 이하) · 실패 = 옛 기억 유지(기한이 지나면 allowedOriginsNow 가 null).
 */
export async function refreshInflowOrigins(
  env: Record<string, string | undefined> = process.env,
  load: (all: boolean, ids: string[]) => Promise<Array<{ id: string; origins: string[] }>> = loadInflowOrigins,
  now: () => number = Date.now,
): Promise<'empty' | 'skipped' | 'filled' | 'failed'> {
  const list = String(env[INFLOW_TAG_ENV] || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (list.length === 0) {
    originMemo.at = 0;
    originMemo.byCompany = new Map();
    return 'empty';
  }
  if (originRefreshing) return 'skipped';
  originRefreshing = true;
  try {
    const rows = await load(list.includes('*'), list.filter((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)));
    originMemo.byCompany = new Map(rows.map((r) => [r.id, r.origins]));
    originMemo.at = now();
    return 'filled';
  } catch (err: any) {
    console.error('[short-url] 등록 도메인 기억 채우기 실패(옛 기억 유지 · 기한이 지나면 표식을 붙이지 않는다):', err?.message);
    return 'failed';
  } finally {
    originRefreshing = false;
  }
}

/**
 * (동기 · 더해지는 대기 0) 추적 링크가 넘겨줄 주소 — 차례 = 명단 → 붙여도 되는 꼴 → 기억의 등록 Origin → 붙이기.
 *   어느 단계에서든 아니면 · 무엇이 던져지든 받은 주소 그대로(넘겨주기가 이 기능 때문에 실패하지 않는다).
 */
export function inflowRedirectUrl(r: { companyId: string; fullUrl: string }, env: Record<string, string | undefined> = process.env): string {
  try {
    if (!companyListAllows(r.companyId, String(env[INFLOW_TAG_ENV] || ''))) return r.fullUrl;
    if (!inflowTagOrigin(r.fullUrl)) return r.fullUrl;
    const allowed = allowedOriginsNow(r.companyId);
    if (!allowed) return r.fullUrl;
    return inflowTaggedUrl(r.fullUrl, allowed);
  } catch {
    return r.fullUrl;
  }
}

let originTimer: ReturnType<typeof setInterval> | null = null;
/** 등록 Origin 기억 채우기 — 기동 직후 한 번 + 60초마다(명단이 비면 조회 0) */
export function startInflowOriginRefresher(): void {
  if (originTimer) return;
  void refreshInflowOrigins();
  originTimer = setInterval(() => { void refreshInflowOrigins(); }, INFLOW_ORIGIN_REFRESH_MS);
  originTimer.unref?.();
}

function generateHash(): string {
  const bytes = randomBytes(HASH_LENGTH);
  let hash = '';
  for (let i = 0; i < HASH_LENGTH; i++) {
    hash += HASH_ALPHABET[bytes[i] % HASH_ALPHABET.length];
  }
  return hash;
}

export interface CreateShortUrlInput {
  companyId: string;
  fullUrl: string;
  campaignId?: string;
  expiresAt?: Date;
  // ★ D190 #1 (2026-05-22): Journey/Variant/Customer 추적 컨텍스트 — Bandit reward 자동 누적 + CDP 매칭
  journeyId?: string;
  stepId?: string;
  variantId?: string;
  customerId?: string;
  externalId?: string;
}

export interface ShortUrlResolution {
  fullUrl: string;
  companyId: string;
  campaignId: string | null;
  // ★ D190 #1: 추적 컨텍스트 (handleTrackedClick에서 Bandit reward + CDP 매칭에 사용)
  journeyId: string | null;
  stepId: string | null;
  variantId: string | null;
  customerId: string | null;
  externalId: string | null;
}

/**
 * 단축 URL 생성 — hash 충돌 시 3회 재시도
 */
export async function createShortUrl(input: CreateShortUrlInput): Promise<{ hash: string; shortUrl: string }> {
  if (!input.fullUrl || !/^https?:\/\//.test(input.fullUrl)) {
    throw new UserFacingError(400, 'URL_INVALID', '주소는 http:// 또는 https:// 로 시작해야 해요.');
  }
  if (!input.companyId) {
    throw new Error('companyId는 필수입니다.');
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const hash = generateHash();
    try {
      await query(
        // D183 정정: short_urls 영역 = 한줄전단(hanjulDM) 전단지 미리보기 영역 → 한줄로 캠페인 영역 별 테이블 분리
        // ★ D190 #1 (2026-05-22): journey_id/step_id/variant_id/customer_id/external_id 추적 컨텍스트 추가
        `INSERT INTO message_short_urls (
          hash, full_url, company_id, campaign_id, expires_at,
          journey_id, step_id, variant_id, customer_id, external_id
        ) VALUES ($1, $2, $3::uuid, $4, $5, $6, $7, $8, $9, $10)`,
        [
          hash,
          input.fullUrl,
          input.companyId,
          input.campaignId || null,
          input.expiresAt || null,
          input.journeyId || null,
          input.stepId || null,
          input.variantId || null,
          input.customerId || null,
          input.externalId || null,
        ],
      );
      return { hash, shortUrl: `${SHORT_URL_BASE}/${hash}` };
    } catch (err: any) {
      if (err?.code === '23505' && attempt < 2) continue;
      throw err;
    }
  }
  throw new Error('단축 URL 생성 실패 (hash 충돌 3회)');
}

/**
 * ★ 2026-11-02 묶음 발송(설계서 3-3 ④) — 여러 글자의 URL 을 한 문장으로 단축(shortenUrlsInText 의 묶음 판 · 같은 건너뛰기 규칙 · 같은 추적 칸).
 *   한 문장 INSERT(해시 충돌 = ON CONFLICT DO NOTHING 으로 빠진 것만 한 건 판으로 다시) · 묶음 문장이 던지면 글자마다 한 건 판(원본 보존 규칙 그대로).
 */
export async function shortenUrlsInTexts(items: Array<{ text: string; ctx: ShortenUrlsContext }>): Promise<string[]> {
  const out = items.map((it) => it.text);
  const dmShortBase = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');
  const jobs: Array<{ i: number; url: string; hash: string }> = [];
  items.forEach((it, i) => {
    if (!it.text) return;
    const urls = it.text.match(URL_REGEX);
    if (!urls) return;
    for (const url of Array.from(new Set(urls))) {
      if (url.startsWith(`${SHORT_URL_BASE}/`)) continue;
      if (dmShortBase && url.startsWith(`${dmShortBase}/`)) continue;
      jobs.push({ i, url, hash: generateHash() });
    }
  });
  if (jobs.length === 0) return out;
  let inserted = new Set<string>();
  try {
    const r = await query(
      `INSERT INTO message_short_urls (hash, full_url, company_id, campaign_id, expires_at, journey_id, step_id, variant_id, customer_id, external_id)
       SELECT x.hash, x.full_url, x.company_id, x.campaign_id, NULL, x.journey_id, x.step_id, x.variant_id, x.customer_id, x.external_id
         FROM unnest($1::text[], $2::text[], $3::uuid[], $4::uuid[], $5::uuid[], $6::uuid[], $7::uuid[], $8::uuid[], $9::text[])
              AS x(hash, full_url, company_id, campaign_id, journey_id, step_id, variant_id, customer_id, external_id)
       ON CONFLICT DO NOTHING
       RETURNING hash`,
      [
        jobs.map((j) => j.hash), jobs.map((j) => j.url), jobs.map((j) => items[j.i].ctx.companyId),
        jobs.map((j) => items[j.i].ctx.campaignId || null), jobs.map((j) => items[j.i].ctx.journeyId || null),
        jobs.map((j) => items[j.i].ctx.stepId || null), jobs.map((j) => items[j.i].ctx.variantId || null),
        jobs.map((j) => items[j.i].ctx.customerId || null), jobs.map((j) => items[j.i].ctx.externalId || null),
      ],
    );
    inserted = new Set(r.rows.map((x: any) => String(x.hash)));
  } catch (err: any) {
    console.warn('[short-url] 묶음 단축 실패 — 글자마다 다시:', err?.message);
    // 차례로(묶음 5천을 한꺼번에 풀에 올리면 다른 요청의 연결이 마른다)
    for (let i = 0; i < items.length; i++) out[i] = await shortenUrlsInText(items[i].text, items[i].ctx).catch(() => items[i].text);
    return out;
  }
  for (const j of jobs) {
    let short: string | null = inserted.has(j.hash) ? `${SHORT_URL_BASE}/${j.hash}` : null;
    if (!short) {
      try { short = (await createShortUrl({ ...items[j.i].ctx, fullUrl: j.url })).shortUrl; }
      catch (err: any) { console.warn('[short-url] 단축 실패, 원본 보존:', err?.message); }
    }
    if (short) out[j.i] = out[j.i].split(j.url).join(short);
  }
  return out;
}

/**
 * hash로 단축 URL 조회 — 만료 시 null 반환
 */
export async function resolveShortUrl(hash: string): Promise<ShortUrlResolution | null> {
  const result = await query(
    // D183 정정: 한줄로 캠페인 단축 URL 전용 테이블 (한줄전단 short_urls와 분리)
    // ★ D190 #1 (2026-05-22): 추적 컨텍스트 SELECT 확장
    `SELECT full_url, company_id, campaign_id, expires_at,
            journey_id, step_id, variant_id, customer_id, external_id
     FROM message_short_urls
     WHERE hash = $1
     LIMIT 1`,
    [hash],
  );
  if (result.rows.length === 0) return null;

  const row = result.rows[0];
  if (row.expires_at && new Date(row.expires_at) < new Date()) return null;

  return {
    fullUrl: row.full_url,
    companyId: row.company_id,
    campaignId: row.campaign_id || null,
    journeyId: row.journey_id || null,
    stepId: row.step_id || null,
    variantId: row.variant_id || null,
    customerId: row.customer_id || null,
    externalId: row.external_id || null,
  };
}

const URL_REGEX = /https?:\/\/[^\s<>"]+/g;

/**
 * ★ D190 #1 (2026-05-22): 단축 URL 변환 컨텍스트 — Journey/Variant/Customer 추적 정합
 *   journey_id/step_id/variant_id → Bandit reward 자동 누적 + Journey 단계별 통계
 *   customer_id/external_id → CDP 자동 매칭 + customer 단위 클릭 이력
 */
export interface ShortenUrlsContext {
  companyId: string;
  campaignId?: string;
  journeyId?: string;
  stepId?: string;
  variantId?: string;
  customerId?: string;
  externalId?: string;
}

/**
 * 텍스트 안의 모든 URL을 단축 URL로 치환
 * - 이미 SHORT_URL_BASE로 시작하는 URL은 skip
 * - 단축 실패 시 원본 URL 그대로 보존 (안전 영역)
 * - ★ D190 #1: 컨텍스트(journey/step/variant/customer) 전달 → message_short_urls에 저장 → 클릭 시 Bandit reward + CDP 매칭 자동
 */
export async function shortenUrlsInText(
  text: string,
  ctxOrCompanyId: ShortenUrlsContext | string,
  legacyCampaignId?: string,
): Promise<string> {
  if (!text) return text;
  const urls = text.match(URL_REGEX);
  if (!urls || urls.length === 0) return text;

  // 하위 호환 — D183 시그니처 (companyId: string, campaignId?: string) 보존
  const ctx: ShortenUrlsContext = typeof ctxOrCompanyId === 'string'
    ? { companyId: ctxOrCompanyId, campaignId: legacyCampaignId }
    : ctxOrCompanyId;

  let result = text;
  // 중복 URL 제거 (동일 URL 다중 등장 시 한 번만 단축)
  const uniqueUrls = Array.from(new Set(urls));

  // ★ 2026-07-15 hlj.kr(DM 단축 도메인) 재단축 금지 — 한글 주소(hlj.kr/반짝세일_07)를 본문에 넣으면
  //   app.hanjul.ai/c/랜덤으로 도로 감싸져 한글 주소의 의미가 사라지던 경로 차단.
  const dmShortBase = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');

  for (const url of uniqueUrls) {
    if (url.startsWith(`${SHORT_URL_BASE}/`)) continue;
    if (dmShortBase && url.startsWith(`${dmShortBase}/`)) continue;
    try {
      const { shortUrl } = await createShortUrl({
        companyId: ctx.companyId,
        fullUrl: url,
        campaignId: ctx.campaignId,
        journeyId: ctx.journeyId,
        stepId: ctx.stepId,
        variantId: ctx.variantId,
        customerId: ctx.customerId,
        externalId: ctx.externalId,
      });
      // 정규식 대신 split/join으로 안전 치환 (특수문자 escape 불요)
      result = result.split(url).join(shortUrl);
    } catch (err) {
      console.warn('[short-url] 단축 실패, 원본 보존:', (err as any)?.message);
    }
  }
  return result;
}

/**
 * 캠페인 1건의 문자 클릭 합계 — 문안 학습 원장(`ai_training_logs.click_count`)에 넣을 반응 신호. (★ 2026-08-11)
 *
 * 자기 개선 루프 Phase 0: 그동안 문자 클릭은 `message_short_urls.click_count`와 변이 테이블에만 쌓이고
 * **문안 학습 원장에는 안 들어갔다.** 받는 쪽(`copy-rag-retriever`)은 `click_count`가 있으면 클릭률로
 * 정렬하게 이미 만들어져 있었는데 값이 없어 최신순으로 떨어지고 있었다 — 즉 "쓸수록 문안이 좋아진다"가
 * 문자 채널에서만 멈춰 있었다(DM·이메일은 이미 환류 중).
 *
 * 한 캠페인이 링크를 여럿 담을 수 있어 **합계**다. 캠페인에 단축 URL이 없으면 0이 아니라 `null`을 돌려준다 —
 * 0은 "클릭이 없었다"는 뜻이고, 링크가 없어 셀 수 없는 것과 다르다. 링크 없는 문안을 클릭률 0으로 학습하면
 * 그 문안이 영원히 하위로 밀린다.
 */
export async function getCampaignClickTotal(campaignId: string): Promise<number | null> {
  if (!campaignId) return null;
  const { links, clicks } = await getCampaignLinkStats(campaignId);
  if (links === 0) return null; // 셀 수 없음 — 0으로 합성하지 않는다
  return clicks;
}

/** 캠페인 1건의 단축 링크 수 · 클릭 합계(★ 2026-12-03 Team 한줄로 결과 문 · 링크 수 0 = 「링크 없음」) — 위 합계와 같은 SQL 한 곳 */
export async function getCampaignLinkStats(campaignId: string): Promise<{ links: number; clicks: number }> {
  const r = await query(
    `SELECT COUNT(*)::int AS links, COALESCE(SUM(click_count), 0)::int AS clicks
       FROM message_short_urls
      WHERE campaign_id = $1::uuid`,
    [campaignId],
  );
  return { links: Number(r.rows[0]?.links) || 0, clicks: Number(r.rows[0]?.clicks) || 0 };
}

/**
 * 글 안의 주소 · 자리 · 종류(★ 2026-11-14 C133 F4 나눠 보내기) — 주소 판정 정규식과 「이미 줄인 주소」 규칙의 주인은 이 파일이다.
 *   plain = 새로 줄일 수 있다 · short = 한줄로 짧은 주소 · dm_short = 모바일 DM 짧은 주소(둘 다 shortenUrlsInText 가 건너뛰는 것).
 */
export interface UrlSpot { url: string; start: number; end: number; kind: 'plain' | 'short' | 'dm_short' }
export function listUrlsForTracking(text: string): UrlSpot[] {
  const out: UrlSpot[] = [];
  if (!text) return out;
  const dmShortBase = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');
  for (const m of text.matchAll(URL_REGEX)) {
    const url = m[0];
    const start = m.index ?? 0;
    const kind = url.startsWith(`${SHORT_URL_BASE}/`) ? 'short' : dmShortBase && url.startsWith(`${dmShortBase}/`) ? 'dm_short' : 'plain';
    out.push({ url, start, end: start + url.length, kind });
  }
  return out;
}

/**
 * 글의 **모든** 주소를 새로 줄인다(★ 2026-11-14 C133 F4) — 하나라도 못 줄이면 던진다(조용히 원문 주소를 남기지 않는다).
 *   shortenUrlsInText 와 다른 점: 이미 줄인 주소가 있으면 실패 · 한 건 실패 = 전체 실패 · 만든 해시를 돌려준다 ·
 *   자리로 바꾼다(한 주소가 다른 주소의 앞부분이어도 섞이지 않는다). 같은 주소가 여러 번 나오면 해시 하나를 같이 쓴다.
 *   그 글의 누름을 다른 글과 따로 세려는 호출부(나눠 보내기)가 쓴다 — 주소가 없으면 글 그대로 · 해시 0(판정은 호출부).
 */
/**
 * 줄인 뒤의 글과 **길이가 같은** 글(★ C133 F4 미리 보기의 바이트 판정) — 새로 줄일 주소마다 짧은 주소와 같은 길이의 대역을 넣는다(DB 0).
 *   짧은 주소 = 짧은 주소 머리 + 해시 HASH_LENGTH 글자(전부 ASCII)라 실제로 줄인 글과 바이트 수가 같다.
 */
export function shortenedLengthPreview(text: string): string {
  const stand = `${SHORT_URL_BASE}/${'0'.repeat(HASH_LENGTH)}`;
  let out = text || '';
  for (const s of listUrlsForTracking(out).filter((x) => x.kind === 'plain').sort((a, b) => b.start - a.start)) out = out.slice(0, s.start) + stand + out.slice(s.end);
  return out;
}

/**
 * ★ 2026-11-18 C143(뿌리 R68 길이 축 · Codex 구현 1R #2) — 줄이기가 성공하든 실패하든(실패 = 원문 그대로 · shortenUrlsInText) 나갈 글의 **길이 범위**.
 *   새로 줄일 주소마다 원문과 짧은 주소(같은 길이의 대역 = shortenedLengthPreview) 가운데 EUC-KR 바이트가 짧은 쪽 = min · 긴 쪽 = max(DB 0).
 *   쓰는 쪽: 「이 글은 어느 갈래로 나가도 적어도 이만큼」 = min(여정 렌더 판정 · 켜기 하한) · 「어느 갈래로 나가도 들어간다」 = max(자동마케팅 SMS 고르기).
 */
export function shortenedLengthBounds(text: string): { min: string; max: string } {
  const stand = `${SHORT_URL_BASE}/${'0'.repeat(HASH_LENGTH)}`;
  let min = text || '';
  let max = text || '';
  for (const s of listUrlsForTracking(text || '').filter((x) => x.kind === 'plain').sort((a, b) => b.start - a.start)) {
    const shortFirst = eucKrByteLength(stand) <= eucKrByteLength(s.url);
    min = min.slice(0, s.start) + (shortFirst ? stand : s.url) + min.slice(s.end);
    max = max.slice(0, s.start) + (shortFirst ? s.url : stand) + max.slice(s.end);
  }
  return { min, max };
}

export async function shortenUrlsStrict(text: string, companyId: string): Promise<{ text: string; hashes: string[] }> {
  const spots = listUrlsForTracking(text);
  if (spots.some((s) => s.kind !== 'plain')) throw new UserFacingError(400, 'SHORT_LINK_ALREADY', '이미 줄인 주소는 새로 줄일 수 없어요. 원래 주소를 넣어 주세요.');
  const made = new Map<string, { hash: string; shortUrl: string }>();
  for (const s of spots) {
    if (!made.has(s.url)) made.set(s.url, await createShortUrl({ companyId, fullUrl: s.url }));
  }
  let out = text;
  for (const s of [...spots].sort((a, b) => b.start - a.start)) out = out.slice(0, s.start) + made.get(s.url)!.shortUrl + out.slice(s.end);
  return { text: out, hashes: [...made.values()].map((m) => m.hash) };
}

export { SHORT_URL_BASE };
