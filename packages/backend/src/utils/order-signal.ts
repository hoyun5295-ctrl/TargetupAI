/**
 * ★ CT: 주문 신호 기록 — 한 주문의 한 전이(배송 시작 · 결제 완료 · 환불 …)를 사건 한 행으로(★ 2026-12-29 C217 · cafe24-order-handle 의 기록 본문을 옮겨 몰이 같이 쓴다).
 *   주문 적재와 같은 주문 잠금 안에서 같은 회사 · 출처 · 이름 · 전이 열쇠가 있으면 쓰지 않는다(웹훅 · 주기 수집이 같은 상태를 몇 번 읽어도 1행).
 *   속성 order_key = 몰 접두 주문 번호(syncOrder 주문 번호와 같은 값) = 같은 주문의 다른 신호 · 그 주문이 온 몰(store-scope eventMallScopeSql)을 찾는 열쇠.
 */
import { query } from '../config/database';
import { trackEvent } from './cdp-events';
import { cdpEventNameMatchSql } from './cdp-order-revenue';
import { withKeyedLock } from './keyed-lock';

export interface OrderSignalInput {
  source: string;
  eventName: string;
  orderKey: string;
  signalKey: string;
  externalId: string;
  props: Record<string, unknown>;
  occurredAt: string;
}

/** 반환 = 새로 쓴 사건 id · 이미 있으면 null */
export async function recordOrderSignalOnce(companyId: string, s: OrderSignalInput): Promise<string | null> {
  return withKeyedLock('cdp-order', `${companyId}:${s.source}:${s.orderKey}`, async () => {
    const hit = await query(
      `SELECT 1 AS one FROM cdp_events
        WHERE company_id = $1::uuid AND source = $2 AND ${cdpEventNameMatchSql('cdp_events', '$3')} AND properties->>'signal_key' = $4
        LIMIT 1`,
      [companyId, s.source, s.eventName, s.signalKey],
    );
    if (hit.rows.length > 0) return null;
    const r = await trackEvent(companyId, {
      source: s.source,
      eventName: s.eventName,
      externalId: s.externalId,
      properties: { ...s.props, order_key: s.orderKey, signal_key: s.signalKey },
      occurredAt: s.occurredAt,
    });
    return r.eventId;
  });
}
