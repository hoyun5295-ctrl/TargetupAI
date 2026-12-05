/**
 * ★ 2026-12-05 C178 카페24 주문 처리 한 곳 · 신호 기록 CT(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-2 · §5-3).
 *
 * 주문 갈래 다섯(created · updated · cancelled · refunded · returned)이 모두 여기로 온다:
 *   조회 먼저(일괄 펼치기 · 환불 기록 · 입금 대기 후보의 주문 상세 · 실패 = 던짐 = 아무것도 쓰지 않은 채 그 전달 실패)
 *   → 판정(cafe24OrderSignalOf · 적재 상태 · 원장을 쓰는가 · 신호를 한 함수가) → 주문 적재(syncOrder · 원장 안 씀 = 고객 연결만) → 신호 기록(recordOrderSignal).
 * 일괄 = event_code 없는 원문(주문 한 건이어도 · ★Codex 구현 1R #3 · 설계서 1-2 「일괄은 다른 칸이 없다(event_code 도 없음)」) → 주문 조회 원문으로 판정.
 * 신호는 적재가 옛 스냅숏(stale)이어도 쓴다 — 신호는 전이 기록이고 열쇠로 한 번만 쓰이므로, 적재는 끝났는데 신호 쓰기에서 실패한 전달을
 * 재처리할 때(같은 받은 시각 = stale) 신호가 영영 빠지지 않게.
 */
import { query } from '../config/database';
import { syncOrder, identifyOrderCustomer, type OrderInput } from './cdp-orders';
import { trackEvent } from './cdp-events';
import { cdpEventNameMatchSql } from './cdp-order-revenue';
import { withKeyedLock } from './keyed-lock';
import { mallScopedIds } from './integration-row';
import { getCafe24Integration, type Cafe24Integration } from './cafe24-client';
import type { WebhookCtx } from './cdp-webhook-delivery';
import {
  cafe24OrderSignalOf, cafe24NeedsOrderDetail, cafe24NeedsRefundLookup, cafe24OrderAmountOf, isCafe24BulkOrderBody,
  CAFE24_SIGNAL_EVENT, type Cafe24Signal,
} from './cafe24-order-signal';
import { fetchCafe24Orders, fetchCafe24OrderDetail, fetchCafe24Refunds, splitCafe24OrderIds } from './cafe24-order-fetch';

const SOURCE = 'cafe24';
/** 주문 상세 먼저 읽기가 원문에 덮어쓰는 칸(설계서 §5-2) */
const DETAIL_KEYS = ['paid', 'canceled', 'bank_code_name', 'bank_account_owner_name'] as const;

/** 카페24 주문의 고객 열쇠 · 주문 번호(★ 1028 K9 — 그 연동 행의 몰 접두 · mallScopedIds 반환값) */
export function cafe24OrderIds(ctx: WebhookCtx, resource: Record<string, any>): { orderId: string; externalId: string } {
  const ids = mallScopedIds(ctx.idScope, { memberId: resource.member_id || resource.customer_id, phone: resource.buyer_cellphone || resource.buyer_phone, orderId: resource.order_id });
  return { orderId: ids.orderId, externalId: ids.externalId };
}

export interface Cafe24OrderOutcome {
  /** 모든 주문의 적재가 옛 스냅숏이었다(전달 = superseded) */
  stale: boolean;
  /** 이번에 새로 쓴 신호(즉시 진입이 이 사건 id 로 넣는다) */
  recorded: Array<{ eventName: string; eventId: string }>;
}

function syncInputOf(event: string, r: Record<string, any>, verdict: { status: string; known: boolean }, ctx: WebhookCtx): OrderInput {
  const { orderId, externalId } = cafe24OrderIds(ctx, r);
  const firstOrder = String(r.first_order ?? '').trim().toUpperCase();
  const common = {
    ...(ctx.storeCode ? { storeCode: ctx.storeCode } : {}),   // ★ 1027 K9 — 연동 행 분류코드(소속 행 · 몰 동의)
    source: SOURCE,
    orderId,
    externalId,
    email: r.buyer_email,
    phone: r.buyer_cellphone || r.buyer_phone,
    name: r.buyer_name,
    status: verdict.status,
    totalAmount: cafe24OrderAmountOf(r),
    srcAt: ctx.observedAt,
    currency: 'KRW',
    ...(firstOrder === 'T' || firstOrder === 'F' ? { firstOrder: firstOrder as 'T' | 'F' } : {}),
  };
  if (event === 'order.cancelled' || event === 'order.refunded') {
    // 매출 차감은 syncOrder 가 담당(CT-86 revenue_reversed 멱등 마커 — 반영된 주문만 차감)
    return { ...common, orderedAt: r.cancelled_date || r.order_date || ctx.observedAt };
  }
  // ★ 2026-07-03 실측 정정(gyunoo83 실주문 payload) — 웹훅 상품 목록은 items 가 아니라 extra_info 로 온다(일괄 조회 원문 = items)
  const orderItems = Array.isArray(r.items) ? r.items : (Array.isArray(r.extra_info) ? r.extra_info : undefined);
  return {
    ...common,
    statusKnown: verdict.known,
    itemCount: orderItems ? orderItems.length : undefined,
    items: orderItems ? orderItems.map((it: any) => ({
      productId: it.product_no ? String(it.product_no) : undefined,
      productName: it.product_name,
      price: it.product_price ? Number(it.product_price) : undefined,
      quantity: it.quantity ? Number(it.quantity) : undefined,
    })) : undefined,
    orderedAt: r.order_date || ctx.observedAt,
  };
}

/**
 * 신호 기록 CT — 한 전이 한 번. 주문 적재와 같은 주문 잠금 안에서 같은 회사 · 출처 · 이름 · 전이 열쇠가 있으면 쓰지 않는다.
 * 전이 열쇠 = 몰 범위 주문 번호(orderKey · syncOrder 주문 번호와 같은 값) · 환불은 거기에 그 기록의 refund_code.
 * 속성 order_key = 같은 주문의 다른 신호를 찾는 열쇠(입금 대기 진입 무효 관문 · journey-goal-purchase ENTRY_EVENT_SUPERSEDED_SQL).
 * 반환 = 새로 쓴 사건 id · 이미 있으면 null.
 */
export async function recordOrderSignal(
  companyId: string,
  input: { orderKey: string; externalId: string; signal: Cafe24Signal },
): Promise<string | null> {
  const name = CAFE24_SIGNAL_EVENT[input.signal.kind];
  const signalKey = input.signal.kind === 'refunded' ? `${input.orderKey}:${input.signal.key}` : input.orderKey;
  return withKeyedLock('cdp-order', `${companyId}:${SOURCE}:${input.orderKey}`, async () => {
    const hit = await query(
      `SELECT 1 AS one FROM cdp_events
        WHERE company_id = $1::uuid AND source = $2 AND ${cdpEventNameMatchSql('cdp_events', '$3')} AND properties->>'signal_key' = $4
        LIMIT 1`,
      [companyId, SOURCE, name, signalKey],
    );
    if (hit.rows.length > 0) return null;
    const r = await trackEvent(companyId, {
      source: SOURCE,
      eventName: name,
      externalId: input.externalId,
      properties: { ...input.signal.props, order_key: input.orderKey, signal_key: signalKey },
      occurredAt: input.signal.occurredAt,
    });
    return r.eventId;
  });
}

/** 주문 갈래 다섯의 처리 한 곳(어댑터 processWebhookEvent 가 부른다) */
export async function handleCafe24Order(
  companyId: string,
  event: string,
  resource: Record<string, any>,
  ctx: WebhookCtx,
): Promise<Cafe24OrderOutcome> {
  let integ: Cafe24Integration | null = null;
  const integration = async (): Promise<Cafe24Integration> => {
    integ ??= await getCafe24Integration(companyId, ctx.idScope.mallId || undefined);
    if (!integ) throw new Error(`카페24 연동 행이 없어 주문을 조회할 수 없습니다 (mall ${ctx.idScope.mallId})`);
    return integ;
  };

  // 1. 조회 먼저 — 실패하면 던진다(아무것도 쓰지 않은 그 전달 실패 · 재처리 워커가 처음부터 다시)
  const ids = splitCafe24OrderIds(resource?.order_id);
  const bulk = isCafe24BulkOrderBody(resource);   // 판정 한 곳(멱등키와 같은 함수)
  let resources: Record<string, any>[] = bulk
    ? await fetchCafe24Orders(await integration(), ids)   // 일괄 = 주문 번호뿐(다른 칸 없음) → 조회 원문
    : [{ ...(resource || {}) }];
  if (cafe24NeedsRefundLookup(event, resource || {})) {
    const byOrder = await fetchCafe24Refunds(await integration(), resources.map((r) => String(r.order_id ?? '').trim()).filter(Boolean), ctx.observedAt);
    resources = resources.map((r) => ({ ...r, _refunds: byOrder.get(String(r.order_id ?? '').trim()) ?? [] }));
  }
  for (const r of resources) {
    if (!cafe24NeedsOrderDetail(event, r) || !String(r.order_id ?? '').trim()) continue;
    const detail = await fetchCafe24OrderDetail(await integration(), String(r.order_id).trim());
    for (const k of DETAIL_KEYS) if (detail[k] !== undefined && detail[k] !== null) r[k] = detail[k];
  }

  // 2. 주문마다 판정 → 적재 → 신호
  const out: Cafe24OrderOutcome = { stale: false, recorded: [] };
  let staleCount = 0;
  for (const r of resources) {
    const verdict = cafe24OrderSignalOf(event, r, ctx.observedAt);
    const input = syncInputOf(event, r, verdict, ctx);
    if (verdict.ledger) {
      const placed = await syncOrder(companyId, input);
      if (placed.stale) staleCount += 1;
    } else if (verdict.signals.length > 0) {
      await identifyOrderCustomer(companyId, input, ctx.observedAt);   // 원장 안 씀(반품) = 신호가 붙을 고객만 적재와 같은 규칙으로
    }
    for (const signal of verdict.signals) {
      const eventId = await recordOrderSignal(companyId, { orderKey: input.orderId, externalId: input.externalId, signal });
      if (eventId) out.recorded.push({ eventName: CAFE24_SIGNAL_EVENT[signal.kind], eventId });
    }
  }
  out.stale = resources.length > 0 && staleCount === resources.length;
  return out;
}
