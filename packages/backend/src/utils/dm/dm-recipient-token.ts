/**
 * dm-recipient-token.ts — 모바일DM 수신자별 개인화 토큰 (sub-project A · P4)
 *
 *   발행 URL이 공용 1개라 접속자를 알 수 없던 빈틈을 메운다.
 *   발송 시 수신자별 난수 토큰을 발급하고, 링크를 `/api/dm/v/dm-<code>?r=<token>`로 만든다.
 *   뷰어가 ?r=<token>을 받으면 토큰→customer를 조회해 그 사람 데이터로 개인화 렌더한다.
 *   토큰 없음/만료 = 공용 렌더(PII 노출 0).
 *
 *   ⛔ 신규 테이블 dm_recipient_tokens — 미마이그레이션 시 호출부 endpoint에서 503 처리(db_alter_safety_net).
 */

import { randomBytes } from 'crypto';
import { query, type TxRun } from '../../config/database';

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** 추측 불가 난수 토큰 (base62, 기본 24자). crypto.randomBytes 기반. */
export function generateDmToken(len = 24): string {
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += BASE62[bytes[i] % 62];
  return out;
}

/**
 * ★ 2026-07-06 단축 코드 (hlj.kr/<code>) — 수신자 토큰과 1:1, base62 8자(62^8 ≈ 218조 — 충돌 사실상 0).
 * SMS 바이트 절감용. UNIQUE 인덱스가 최종 방어(충돌 시 INSERT 실패 → 호출부 폴백).
 */
export function generateDmShortCode(len = 8): string {
  return generateDmToken(len);
}

export interface DmTokenLookup {
  dmId: string;
  customerId: string;
  companyId: string;
}

/**
 * 수신자별 DM 토큰 발급 (발송 staging 시점). 만료 = N일 후.
 * 같은 (dm, customer)라도 매 발송 새 토큰 — 추적/만료 독립.
 */
export async function issueDmRecipientToken(
  dmId: string,
  customerId: string,
  companyId: string,
  expiresDays = 30,
): Promise<string> {
  const token = generateDmToken(24);
  await query(
    `INSERT INTO dm_recipient_tokens (token, dm_id, customer_id, company_id, created_at, expires_at)
     VALUES ($1, $2::uuid, $3::uuid, $4::uuid, NOW(), NOW() + ($5 || ' days')::interval)`,
    [token, dmId, customerId, companyId, String(Math.max(1, Math.floor(expiresDays)))],
  );
  return token;
}

/**
 * ★ 1206 §26-5 C-5 메일 개인 링크 토큰 줄 — SMTP 가 받은 분만 · 받은 분 기록(delivered)과 한 트랜잭션(연결 = 호출부 트랜잭션).
 * 30일 · campaign_id 비움(메일 캠페인은 DM 문자 캠페인이 아님) · 짧은 코드 0(메일 = 긴 링크).
 */
export async function recordDmRecipientToken(
  conn: { query: (text: string, params?: any[]) => Promise<unknown> },
  dmId: string,
  companyId: string,
  customerId: string,
  token: string,
): Promise<void> {
  await conn.query(
    `INSERT INTO dm_recipient_tokens (token, dm_id, customer_id, company_id, created_at, expires_at)
     VALUES ($1, $2::uuid, $3::uuid, $4::uuid, NOW(), NOW() + interval '30 days')`,
    [token, dmId, customerId, companyId],
  );
}

/**
 * 토큰 조회 — 만료 전이면 { dmId, customerId, companyId }, 아니면 null.
 * 뷰어가 ?r=<token>으로 호출. 만료/미존재 = null → 공용 fallback 렌더.
 */
/** 「살아 있는 토큰」 조건 한 곳(§26-4 C-3) — 조회 · 즉석 놀이 지정 몫 세기가 같은 식을 쓴다 · alias = 토큰 표 별칭(없으면 맨 칸 이름) */
export function liveDmTokenSql(alias = ''): string {
  const a = alias ? `${alias}.` : '';
  return `(${a}expires_at IS NULL OR ${a}expires_at > NOW())`;
}

export async function lookupDmRecipientToken(token: string): Promise<DmTokenLookup | null> {
  if (!token || token.length < 8 || token.length > 32) return null;
  const r = await query(
    `SELECT dm_id, customer_id, company_id
       FROM dm_recipient_tokens
      WHERE token = $1 AND ${liveDmTokenSql()}
      LIMIT 1`,
    [token],
  );
  if (r.rows.length === 0) return null;
  const row = r.rows[0];
  return {
    dmId: String(row.dm_id),
    customerId: String(row.customer_id),
    companyId: String(row.company_id),
  };
}

/**
 * 수신자 목록에 토큰 벌크 발급 (발송 staging 시점, UNNEST 1회 INSERT).
 * 반환 = [{ customerId, token, shortCode? }] — 호출부가 수신자별 링크 구성에 사용.
 * ★ 2026-07-06 short_code 동반 발급 — 컬럼 미마이그레이션/충돌 등 어떤 실패에도
 *   기존 방식(short_code 없이) INSERT로 폴백해 발송은 절대 죽지 않는다(무결 최우선, Harold 확정).
 */
export async function issueDmRecipientTokensBulk(
  dmId: string,
  companyId: string,
  customerIds: string[],
  expiresDays = 30,
): Promise<Array<{ customerId: string; token: string; shortCode?: string }>> {
  if (!customerIds || customerIds.length === 0) return [];
  const pairs = customerIds.map((cid) => ({
    customerId: String(cid),
    token: generateDmToken(24),
    shortCode: generateDmShortCode(8) as string | undefined,
  }));
  const tokens = pairs.map((p) => p.token);
  const custs = pairs.map((p) => p.customerId);
  const codes = pairs.map((p) => p.shortCode as string);
  const days = String(Math.max(1, Math.floor(expiresDays)));
  try {
    await query(
      `INSERT INTO dm_recipient_tokens (token, dm_id, customer_id, company_id, short_code, created_at, expires_at)
       SELECT u.token, $2::uuid, u.customer_id::uuid, $3::uuid, u.short_code, NOW(), NOW() + ($4 || ' days')::interval
         FROM UNNEST($1::text[], $5::text[], $6::text[]) AS u(token, customer_id, short_code)`,
      [tokens, dmId, companyId, days, custs, codes],
    );
    return pairs;
  } catch (e: any) {
    // 컬럼 미존재(42703)·UNIQUE 충돌(23505) 등 → 기존 경로 폴백(단축 없이 긴 링크). 발송 무결이 단축보다 우선.
    console.warn('[dm-recipient-token] short_code 발급 폴백(긴 링크 사용):', e?.message);
    await query(
      `INSERT INTO dm_recipient_tokens (token, dm_id, customer_id, company_id, created_at, expires_at)
       SELECT u.token, $2::uuid, u.customer_id::uuid, $3::uuid, NOW(), NOW() + ($4 || ' days')::interval
         FROM UNNEST($1::text[], $5::text[]) AS u(token, customer_id)`,
      [tokens, dmId, companyId, days, custs],
    );
    return pairs.map((p) => ({ customerId: p.customerId, token: p.token }));
  }
}

/**
 * ★ 2026-10-24 세 채널 구조체크 ⑤ — 발송이 접수되지 않은 시도의 토큰을 지운다. 발급은 늘 새 토큰이라(재사용 0) 이번 시도 것만 지워진다.
 *   남으면 캠페인 없는 토큰이 DM_TOKEN_SEND_STATE_SQL 에서 'sent' 로 읽혀 안 나간 사람이 「발송」으로 잡혔다.
 */
export async function discardDmRecipientTokens(dmId: string, companyId: string, tokens: string[]): Promise<void> {
  if (tokens.length === 0) return;
  await query(
    `DELETE FROM dm_recipient_tokens WHERE dm_id = $1::uuid AND company_id = $2::uuid AND token = ANY($3::text[])`,
    [dmId, companyId, tokens],
  );
}

/**
 * ★ 2026-07-06 단축 코드 조회 (공개 리다이렉트 전용) — hlj.kr/<code> → 원 뷰어 URL 재료.
 * 만료 토큰도 dmCode는 반환(?r 없이 공용 렌더로 리다이렉트 — 링크가 죽지 않게).
 */
export async function lookupDmShortLink(code: string, run: TxRun = query): Promise<{ token: string; dmCode: string; expired: boolean } | null> {
  const c = String(code || '').trim();
  if (!/^[0-9A-Za-z]{6,12}$/.test(c)) return null;
  // ★ 2026-11-05 인앱 DM 연결 판정 — run = 부르는 쪽 트랜잭션 연결(없으면 지금처럼 풀 · 뿌리 R41)
  const r = await run(
    `SELECT t.token, t.expires_at, d.short_code AS dm_code
       FROM dm_recipient_tokens t
       JOIN dm_pages d ON d.id = t.dm_id
      WHERE t.short_code = $1
      LIMIT 1`,
    [c],
  );
  if (r.rows.length === 0 || !r.rows[0].dm_code) {
    // ★ 2026-07-08 발행(공용) 단축링크 폴백 — hlj.kr/<dm_pages.short_code> 진입 시 토큰 없이 공용 렌더로.
    //   (발행 모달 복사 URL용. 수신자 개인화 코드가 항상 우선 매치 — 기존 발송 링크 동작 무변경)
    const d = await run(
      `SELECT short_code FROM dm_pages WHERE short_code = $1 LIMIT 1`,
      [c],
    );
    if (d.rows.length === 0 || !d.rows[0].short_code) return null;
    return { token: '', dmCode: String(d.rows[0].short_code), expired: true };
  }
  const row = r.rows[0];
  const expired = !!row.expires_at && new Date(row.expires_at).getTime() <= Date.now();
  return { token: String(row.token), dmCode: String(row.dm_code), expired };
}

// ────────────── ★ 2026-10-03 토큰 ↔ 발송 캠페인 연결 ──────────────
// 남지현 접수 「예약 발송인데 목록·상세가 '보냄' · 보낸 기록 시각이 예약 시각과 다르다」.
// 토큰은 발송 요청 순간에 발급되는데 어느 발송 캠페인의 토큰인지 남기지 않아, DM 쪽은 예약 여부·예약 시각·취소를 몰랐다.
// dm_recipient_tokens.campaign_id(uuid NULL) 로 잇는다. ⛔ DDL 은 배포 뒤에 실행한다 — 칸이 없으면 종전 동작(전부 「보냄」 · 발급 시각).

let campaignColumn: boolean | null = null;
let campaignColumnCheckedAt = 0;
/** 없다고 본 판정은 1분만 믿는다 — 배포 뒤 DDL 을 실행하면 재기동 없이 1분 안에 켜진다. 있다고 본 판정은 계속 믿는다. */
const CAMPAIGN_COLUMN_RECHECK_MS = 60_000;

export async function hasDmTokenCampaignColumn(): Promise<boolean> {
  if (campaignColumn === true) return true;
  if (campaignColumn === false && Date.now() - campaignColumnCheckedAt < CAMPAIGN_COLUMN_RECHECK_MS) return false;
  try {
    const r = await query(
      `SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'dm_recipient_tokens' AND column_name = 'campaign_id'`,
    );
    campaignColumn = r.rows.length > 0;
    campaignColumnCheckedAt = Date.now();
    return campaignColumn;
  } catch {
    return false; // 확인 실패는 캐시하지 않는다(다음 호출이 다시 확인)
  }
}

/** 테스트 전용 — 칸 판정 캐시를 비운다 */
export function resetDmTokenCampaignColumnCacheForTest(): void {
  campaignColumn = null;
  campaignColumnCheckedAt = 0;
}

/**
 * 이번 발송 요청에서 발급한 토큰을 그 발송 캠페인에 잇는다(아직 비어 있는 행만 · 같은 DM·회사만).
 * 발송은 이미 접수됐으므로 실패해도 던지지 않는다 — 그 토큰은 종전처럼 「보냄」·발급 시각으로 보일 뿐이다.
 */
export async function attachDmTokensToCampaign(dmId: string, companyId: string, tokens: string[], campaignId: string): Promise<number> {
  if (!Array.isArray(tokens) || tokens.length === 0 || !campaignId) return 0;
  if (!(await hasDmTokenCampaignColumn())) return 0;
  try {
    const r = await query(
      `UPDATE dm_recipient_tokens SET campaign_id = $4::uuid
        WHERE dm_id = $1::uuid AND company_id = $2::uuid AND token = ANY($3::text[]) AND campaign_id IS NULL`,
      [dmId, companyId, tokens, campaignId],
    );
    return r.rowCount || 0;
  } catch (e: any) {
    console.warn('[DM 토큰] 발송 캠페인 연결 실패(종전 표시로 남음):', e?.message);
    return 0;
  }
}

/** SQL 조각: 토큰 한 줄을 그 발송 캠페인에 붙인다(별칭 t = dm_recipient_tokens · cp = campaigns) */
export const DM_TOKEN_CAMPAIGN_JOIN_SQL = 'LEFT JOIN campaigns cp ON cp.id = t.campaign_id AND cp.company_id = t.company_id';
/**
 * SQL 조각: 토큰 한 줄의 발송 상태 — 발송결과 「예약내역」(results.ts status = 'scheduled')과 같은 기준.
 * 캠페인을 모르면(옛 토큰 · 칸 없음 · 정리된 캠페인) 종전대로 보낸 것으로 본다.
 */
export const DM_TOKEN_SEND_STATE_SQL = "CASE WHEN cp.status = 'scheduled' THEN 'scheduled' WHEN cp.status = 'cancelled' THEN 'cancelled' WHEN cp.status = 'failed' THEN 'failed' ELSE 'sent' END";
/** SQL 조각: 토큰 한 줄의 보낸 시각 — 예약이면 예약 시각 · 아니면 실제 발송 시각 · 캠페인을 모르면 발급 시각 */
export const DM_TOKEN_SENT_AT_SQL = 'COALESCE(cp.scheduled_at, cp.sent_at, t.created_at)';
