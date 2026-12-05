/**
 * ★ 2026-12-05 C178 카페24 주문 · 환불 조회 CT(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-2).
 *
 * 일괄 웹훅(90071 · 90072 · 90073)은 쉼표로 묶은 주문 번호뿐이라 주문 조회로 원문 모양을 만든다.
 * 환불 신호는 카페24 환불 기록 한 건 단위(refund_code · refund_date) — 판정 CT(cafe24-order-signal.ts)가 _refunds 로 읽는다.
 * 조회 실패 = 그 전달 실패(던짐 · 재처리 워커가 처음부터 다시 · 이미 쓴 신호는 기록 CT 가 거른다).
 */
import { cafe24ApiCall, type Cafe24Integration } from './cafe24-client';
import type { Cafe24Refund } from './cafe24-order-signal';
import { kstDateKey } from './agency-send-state';

/** 주문 번호 묶음 크기 = 카페24 「요청제한 100건」(환불정보 목록 · 설계서 1-2) */
const ORDER_ID_CHUNK = 100;
/** 환불정보 목록 한 페이지(limit ≤ 500) · offset 상한 15000 */
const REFUND_PAGE = 500;
const REFUND_MAX_OFFSET = 15000;
/** 시작 바닥 = max(연동 connected_at, 받은 시각 - 72시간) · 끝 = 받은 시각 + 10분(설계서 §5-2) */
const REFUND_LOOKBACK_MS = 72 * 60 * 60 * 1000;
const REFUND_LOOKAHEAD_MS = 10 * 60 * 1000;

/** 웹훅 order_id(단건 · 쉼표 묶음) → 주문 번호 목록(공백 · 빈 칸 · 중복 제거) */
export function splitCafe24OrderIds(raw: unknown): string[] {
  return Array.from(new Set(String(raw ?? '').split(',').map((s) => s.trim()).filter(Boolean)));
}

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * 일괄 주문 → 주문 조회 결과(원문 모양 · 품목 포함 · 요청한 번호 순서).
 * 요청하지 않은 번호는 버리고, 요청한 번호가 하나라도 응답에 없으면 던진다(그 전달 실패 · 재처리 · 소진 경보 = 조용히 빠지지 않게).
 */
export async function fetchCafe24Orders(integration: Cafe24Integration, orderIds: readonly string[]): Promise<Record<string, any>[]> {
  const byId = new Map<string, Record<string, any>>();
  for (const part of chunks(orderIds, ORDER_ID_CHUNK)) {
    // ⚠ 미검증(U1 묶음) — order_id 묶음만으로 기간 조건 없이 조회되는가 = 첫 일괄 웹훅에서 확인 · 거절되면 그 전달 실패로 남는다(재처리 · 소진 경보)
    const r = await cafe24ApiCall<{ orders?: any[] }>(integration, '/orders', { query: { order_id: part.join(','), embed: 'items', limit: part.length } });
    for (const o of Array.isArray(r?.orders) ? r.orders : []) {
      const id = String(o?.order_id ?? '').trim();
      if (id && part.includes(id)) byId.set(id, { ...o, order_id: id });
    }
  }
  const missing = orderIds.filter((id) => !byId.has(id));
  if (missing.length > 0) throw new Error(`카페24 일괄 주문 조회에서 ${orderIds.length}건 중 ${missing.length}건을 받지 못했습니다 (${missing.slice(0, 5).join(',')})`);
  return orderIds.map((id) => byId.get(id)!);
}

/** 주문 상세 한 건(입금 대기 후보 · 늦게 처리된 접수 원문의 paid 를 지금 값으로 덮어쓰기 위해) */
export async function fetchCafe24OrderDetail(integration: Cafe24Integration, orderId: string): Promise<Record<string, any>> {
  const r = await cafe24ApiCall<{ order?: Record<string, any> }>(integration, `/orders/${encodeURIComponent(orderId)}`);
  if (!r?.order || typeof r.order !== 'object') throw new Error(`카페24 주문 상세 응답에 주문이 없습니다 (${orderId})`);
  return r.order;
}

/**
 * 주문들의 환불완료 기록(주문 번호 → 기록 목록). 바닥 · 끝은 날짜 조건으로 넓게 받고(카페24 날짜 칸 = 날짜) 기록의 refund_date 로 다시 자른다.
 * 연동 전에 끝난 환불 = 바닥 밖 = 없음. 한 페이지라도 실패하면 던진다.
 */
export async function fetchCafe24Refunds(
  integration: Cafe24Integration,
  orderIds: readonly string[],
  observedAt: string,
): Promise<Map<string, Cafe24Refund[]>> {
  const received = new Date(observedAt).getTime();
  const connected = integration.connectedAt ? integration.connectedAt.getTime() : NaN;
  const floor = Math.max(received - REFUND_LOOKBACK_MS, Number.isFinite(connected) ? connected : -Infinity);
  const ceil = received + REFUND_LOOKAHEAD_MS;
  const byOrder = new Map<string, Cafe24Refund[]>();
  const seen = new Set<string>();
  for (const part of chunks(orderIds, ORDER_ID_CHUNK)) {
    for (let offset = 0; ; offset += REFUND_PAGE) {
      if (offset > REFUND_MAX_OFFSET) throw new Error(`카페24 환불 기록이 조회 상한(${REFUND_MAX_OFFSET}건)을 넘었습니다`);
      const r = await cafe24ApiCall<{ refunds?: any[] }>(integration, '/refunds', {
        query: {
          order_id: part.join(','),
          refund_status: 'T',
          date_type: 'refund_date',
          start_date: kstDateKey(new Date(floor)),
          end_date: kstDateKey(new Date(ceil)),
          limit: REFUND_PAGE,
          offset,
        },
      });
      const page = Array.isArray(r?.refunds) ? r.refunds : [];
      for (const x of page) {
        const code = String(x?.refund_code ?? '').trim();
        const orderId = String(x?.order_id ?? '').trim();
        const at = Date.parse(String(x?.refund_date ?? ''));
        if (!code || !orderId || !Number.isFinite(at)) continue;
        if (String(x?.status ?? 'T').trim().toUpperCase() !== 'T') continue;
        if (at < floor || at > ceil) continue;
        if (seen.has(code)) continue;   // 페이지 경계에 같은 기록이 두 번 실려도 한 번
        seen.add(code);
        const list = byOrder.get(orderId) ?? [];
        list.push({ refund_code: code, order_id: orderId, refund_date: String(x.refund_date), actual_refund_amount: x.actual_refund_amount });
        byOrder.set(orderId, list);
      }
      if (page.length < REFUND_PAGE) break;
    }
  }
  return byOrder;
}
