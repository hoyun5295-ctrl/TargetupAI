/**
 * ★ 2026-12-05 C178 카페24 빠진 웹훅 보완 워커(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-10 · C13).
 *
 * 카페24 안내 = 「일부 웹훅이 빠질 수 있어 웹훅 로그 조회 API 로 보완할 것」 · 한 주 실패 100건 초과 + 성공률 10% 미만 = 그 웹훅 자동 미수신.
 * 10분마다 카페24 active 연동마다:
 *   1. GET /webhooks/logs(since_log_id = meta.webhook_log_cursor · 처음 = 최근 3일) → 로그마다 request_body(보낸 원문 · JSON 글자)에
 *      수신 라우트와 같은 규칙(이벤트 번호 표 · 처리 대상 · 멱등키)을 적용 → 그 회사 전달 행이 **없으면** 수신 CT 에 넣는다
 *      (받은 시각 = 로그 requested_time → 원문 _observed_at · 행이 있으면 받음 · 처리 중 · 실패 그대로 = 재처리 워커 · 소진 경보 몫).
 *   2. 카페24 쪽 실패(success F)가 한 회차에 상한 이상이면 운영 경보(자동 미수신 전에 안다).
 *   3. 같은 회차가 기존 회원 가져오기를 이어 간다(§5-9 · cafe24-member-import).
 * 키가 직렬화 차이로 어긋나 이미 처리한 원문을 한 번 더 넣어도 주문 적재 · 신호 · 동의 · 관심 기록이 모두 멱등이라 결과가 같다.
 * ⚠ 미검증(U11) — since_log_id 다음 로그가 오래된 것부터 오는가(마지막 줄 = 다음 커서) · since_log_id 만 줄 때 기본 기간 = 첫 로그 조회 응답으로 확인.
 */
import { query } from '../config/database';
import { sendSystemAlert } from './system-alert';
import { deliverWebhookToCompanies, extractWebhookResource } from './cdp-webhook-delivery';
import { continueCafe24MemberImport } from './cafe24-member-import';
import type { Cafe24Integration } from './cafe24-client';

const RECONCILE_INTERVAL_MS = 10 * 60 * 1000;
export const LOG_PAGE = 1000;
const LOG_PAGES_PER_ROUND = 5;
/** 커서가 없을 때 읽는 깊이 — 이보다 오래된 원문은 여정 진입 창(3일) 밖 */
const FIRST_LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;
/** 한 회차 카페24 쪽 실패가 이 수 이상이면 경보 */
export const CAFE24_FAILED_ALERT_MIN = 10;

interface Cafe24WebhookLog { log_id?: string; event_no?: number; requested_time?: string; request_body?: unknown; success?: string }

function parseBody(raw: unknown): Record<string, any> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

/** 한 연동의 로그 보완 한 회차 — 반환 = 읽은 로그 · 새로 넣은 전달 · 카페24 쪽 실패 수 */
export async function reconcileCafe24WebhookLogs(integration: Cafe24Integration): Promise<{ scanned: number; delivered: number; failedAtCafe24: number }> {
  const { cafe24ApiCall, mapCafe24EventNo, cafe24WebhookIdempotencyKey, cafe24DateTime } = await import('./cafe24-client');
  const cur = await query(`SELECT meta->>'webhook_log_cursor' AS c FROM company_integrations WHERE id = $1::uuid`, [integration.id]);
  let cursor: string | null = cur.rows[0]?.c ? String(cur.rows[0].c) : null;
  const out = { scanned: 0, delivered: 0, failedAtCafe24: 0 };

  for (let page = 0; page < LOG_PAGES_PER_ROUND; page++) {
    const r = await cafe24ApiCall<{ logs?: Cafe24WebhookLog[] }>(integration, '/webhooks/logs', {
      query: cursor
        ? { since_log_id: cursor, limit: LOG_PAGE }
        : { requested_start_date: cafe24DateTime(new Date(Date.now() - FIRST_LOOKBACK_MS)), limit: LOG_PAGE },
    });
    const logs = Array.isArray(r?.logs) ? r.logs : [];
    out.scanned += logs.length;
    out.failedAtCafe24 += logs.filter((l) => String(l?.success ?? '').toUpperCase() === 'F').length;

    const items: Array<{ event: string; key: string; body: Record<string, any>; at: string | undefined }> = [];
    for (const l of logs) {
      const body = parseBody(l?.request_body);
      const event = body ? mapCafe24EventNo(body.event_no) : null;
      if (!body || !event) continue;   // 우리 표에 없는 이벤트 = 라우트도 200 무시
      items.push({ event, key: cafe24WebhookIdempotencyKey(event, extractWebhookResource('cafe24', body), body, l?.requested_time), body, at: l?.requested_time });
    }
    if (items.length > 0) {
      const have = await query(
        `SELECT idempotency_key FROM cdp_webhook_deliveries WHERE company_id = $1::uuid AND source = 'cafe24' AND idempotency_key = ANY($2::text[])`,
        [integration.companyId, Array.from(new Set(items.map((x) => x.key)))],
      );
      const seen = new Set(have.rows.map((x: any) => String(x.idempotency_key)));
      for (const it of items) {
        if (seen.has(it.key)) continue;
        seen.add(it.key);   // 같은 원문의 재발송 로그(log_type R)는 한 번만
        const o = await deliverWebhookToCompanies({
          source: 'cafe24', companyIds: [integration.companyId], event: it.event, idempotencyKey: it.key,
          payload: it.body, mallId: integration.mallId, observedAt: it.at, logTag: 'Cafe24Reconcile',
        });
        out.delivered += o.recorded;
      }
    }
    const last = logs.length > 0 ? String(logs[logs.length - 1]?.log_id ?? '').trim() : '';
    if (last && last !== cursor) {
      cursor = last;
      await query(
        `UPDATE company_integrations SET meta = COALESCE(meta, '{}'::jsonb) || jsonb_build_object('webhook_log_cursor', $2::text), updated_at = NOW() WHERE id = $1::uuid`,
        [integration.id, cursor],
      );
    }
    if (logs.length < LOG_PAGE || !last) break;
  }

  if (out.failedAtCafe24 >= CAFE24_FAILED_ALERT_MIN) {
    void sendSystemAlert({
      companyId: integration.companyId,
      dedupKey: `cafe24-webhook-failed:${integration.companyId}:${integration.mallId}`,
      cooldownMs: 6 * 60 * 60 * 1000,
      title: '카페24 웹훅이 한줄로에 닿지 못한 기록이 쌓였습니다.',
      details: [`몰: ${integration.mallId}`, `이번 회차 실패 ${out.failedAtCafe24}건 · 읽은 로그 ${out.scanned}건 · 보완해 넣은 원문 ${out.delivered}건`],
      action: '수신 주소 응답(서버 · 방화벽)을 확인해 주세요. 한 주 실패 100건 초과 · 성공률 10% 미만이면 카페24가 그 웹훅을 끊습니다.',
    }).catch(() => undefined);
  }
  return out;
}

let running = false;

export async function runCafe24ReconcilePass(): Promise<{ integrations: number; delivered: number; failed: number }> {
  const res = { integrations: 0, delivered: 0, failed: 0 };
  const { getCafe24Integration } = await import('./cafe24-client');
  const rows = await query(
    `SELECT company_id, mall_id FROM company_integrations
      WHERE provider = 'cafe24' AND status = 'active' AND connected_at IS NOT NULL
      ORDER BY connected_at ASC`,
  );
  for (const row of rows.rows) {
    res.integrations++;
    const integ = await getCafe24Integration(String(row.company_id), String(row.mall_id)).catch(() => null);
    if (!integ) continue;
    try {
      res.delivered += (await reconcileCafe24WebhookLogs(integ)).delivered;
    } catch (err: any) {
      res.failed++;
      console.error(`[Cafe24 Reconcile] 로그 보완 실패 mall=${integ.mallId} — ${err?.message || err}`);
    }
    try {
      await continueCafe24MemberImport(integ);
    } catch (err: any) {
      console.error(`[Cafe24 Reconcile] 회원 가져오기 실패(다음 회차가 이어 감) mall=${integ.mallId} — ${err?.message || err}`);
    }
  }
  return res;
}

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const r = await runCafe24ReconcilePass();
    if (r.delivered > 0 || r.failed > 0) console.log(`[Cafe24 Reconcile] 연동 ${r.integrations} · 보완 ${r.delivered}건 · 실패 ${r.failed}`);
  } catch (err) {
    console.error('[Cafe24 Reconcile] 주기 실행 오류:', err);
  } finally {
    running = false;
  }
}

export function startCafe24ReconcileWorker(): void {
  setInterval(tick, RECONCILE_INTERVAL_MS);
  setTimeout(tick, 4 * 60 * 1000);
  console.log(`[Cafe24 Reconcile] 워커 시작 (${RECONCILE_INTERVAL_MS / 60000}분 주기)`);
}
