/**
 * journey-goal-purchase.ts — 「이 여정에 들어온 뒤 구매했나」 판정 한 곳
 *   (★ 2026-10-25 여정 구조체크 2차 #13 · 뿌리 대장 R1 「같은 판정 두 벌」)
 *
 * 왜 있나
 *   같은 판정을 실행기 목표(구매 목표 종료) · 조건 칸(purchase_since_entry) · 지도 「곧 마칠 예정」 숫자가 따로 적었다.
 *   1019 B-1009-4(가입 여정 = 가입 묶음으로 같이 들어온 구매도 목표)를 실행기 목표에만 넣어, 조건 칸과 지도 숫자는 옛 세 신호였고
 *   지도 카드 문장은 매장 문 회사에 「환영 문자와 첫 구매 문자를 둘 다 받아요」(고치기 전 동작)라고 말했다.
 *
 * 신호(SQL 원문 = 0710 ~ 0929 목표 판정 · 1019 가입 묶음 그대로 · 한 문장으로 모음)
 *   ① 프로필 최근 구매일 > 진입일(KST · 엄격) ② 자사몰 구매 사건 > 진입 시각 ③ 매장 원장 구매일 > 진입 시각(KST naive)
 *   ④ 가입 여정만: 고객 행이 들어온 뒤(도착 축) 들어온 원장 구매(싱크가 가입 고객과 그 구매를 한 묶음으로 보낸다)
 */
import { unpaidOrderSql } from './journey-purchase-ledger';   // ★ 1229 C217 결제 대기 주문 판정 한 곳
import { netPurchaseSql } from './cdp-order-revenue';   // ★ 2026-11-02 결제된 구매 CT(CT-J3)
import { kstNotFutureSql, purchaseAfterSql, LEDGER_PURCHASES_SQL } from './two-door-purchase';   // ★ 2026-11-04 C99 CT-D4 구매 있었나

/**
 * 판정 SQL 조각. e = 실행 행 별칭(customer_id · entered_at 칸) · companyParam = 회사 id 자리($n) · signupExpr = 가입 여정인가(SQL 불리언).
 * 별칭은 이 조각 안에서만 쓰는 이름(pc · pe · pp · pb · cb)이라 호출부 별칭과 겹치지 않는다.
 */
export function purchasedSinceEntrySql(e: string, companyParam: string, signupExpr: string): string {
  return `(
    EXISTS (SELECT 1 FROM customers pc
             WHERE pc.id = ${e}.customer_id AND pc.company_id = ${companyParam}
               AND pc.recent_purchase_date IS NOT NULL
               AND pc.recent_purchase_date > (${e}.entered_at AT TIME ZONE 'Asia/Seoul')::date
               AND ${kstNotFutureSql('pc.recent_purchase_date')})   -- ★ C102 Codex 4R 미래 최근일 = 아직 안 산 것
    OR ${purchaseAfterSql(`${e}.customer_id`, companyParam, `${e}.entered_at`)}   -- ★ 2026-11-04 C99 몰 · 원장 갈래 = CT-D4 한 벌(기다리기 · 조건 칸과 같은 규칙)
    OR ((${signupExpr}) AND EXISTS (SELECT 1 FROM ${LEDGER_PURCHASES_SQL} pb   -- ★ 2026-11-04 C102 G1(CT-D6)
                                     JOIN customers cb ON cb.id = pb.customer_id AND cb.company_id = pb.company_id
                                    WHERE pb.company_id = ${companyParam} AND pb.customer_id = ${e}.customer_id
                                      AND pb.created_at >= cb.created_at
                                      -- ★ C102 Codex 4R — 도착 시각만으로 가입 묶음을 정하지 않는다(G7 고객 잇기가 오래된 구매의 도착을 지금으로 바꾼다)
                                      AND (pb.purchase_date IS NULL OR pb.purchase_date >= ((cb.created_at AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE 'Asia/Seoul')::date)))
  )`;
}

/** 실행 한 건 판정 문장 — $1 회사 · $2 고객 · $3 진입 시각 · $4 가입 여정인가. */
export const PURCHASED_SINCE_ENTRY_ONE_SQL =
  `SELECT ${purchasedSinceEntrySql('e', '$1::uuid', '$4::boolean')} AS hit
     FROM (SELECT $2::uuid AS customer_id, $3::timestamptz AS entered_at) e`;

/**
 * ★ 2026-11-02 설계서 3-4 ② — 구매로 들어온 실행 중 그 진입 구매가 지금 결제된 구매가 아닌 것(취소 · 환불 · 결제 되돌림) · $1 실행 id 들 · $2 회사.
 *   진입 표식(__entry = { src: 'trigger', key: 사건 id } · 트리거 진입 반복문이 남긴다)만 본다 · 넘겨받은 진입(src = 'after') · 표식 없는 옛 행 = 판정 안 함(계속).
 *   결제된 구매 판정 = netPurchaseSql 한 곳(CT-J3 · 진입 커서가 같은 조각으로 들였다 → 지금 거짓 = 들어온 뒤 취소 · 환불).
 */
export const ENTRY_PURCHASE_VOIDED_SQL =
  `SELECT e.id FROM journey_executions e
     JOIN cdp_events ev ON ev.company_id = $2::uuid
      AND ev.id = CASE WHEN e.entry_event_properties->'__entry'->>'key' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                       THEN (e.entry_event_properties->'__entry'->>'key')::uuid END
    WHERE e.id = ANY($1::uuid[]) AND e.status = 'active'
      AND e.entry_event_properties->'__entry'->>'src' = 'trigger'
      AND ev.event_name = 'purchase' AND NOT ${netPurchaseSql('ev')}`;

/**
 * ★ 2026-12-05 C178 진입 무효(설계서 §5-4 · 트리거 계약 supersededBy) — 진입 사건과 같은 주문(같은 회사 · 출처 · 속성 order_key)에
 *   무효로 만드는 사건(입금 대기 → 결제 완료 · 취소)이 이미 저장된 실행 · $1 실행 id 들 · $2 회사 · $3 무효 사건 이름들.
 *   order_key = 몰 범위 주문 번호(신호 기록 CT cafe24-order-handle.recordOrderSignal 이 싣는다 · 한 회사 두 몰의 같은 주문 번호가 섞이지 않게).
 *   진입 표식(src = 'trigger')만 본다 · 판정 실패 = 던진다(부르는 쪽 = 다음 회차 · 보내지 않는 쪽).
 */
export const ENTRY_EVENT_SUPERSEDED_SQL =
  `SELECT e.id FROM journey_executions e
     JOIN cdp_events ev ON ev.company_id = $2::uuid
      AND ev.id = CASE WHEN e.entry_event_properties->'__entry'->>'key' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                       THEN (e.entry_event_properties->'__entry'->>'key')::uuid END
    WHERE e.id = ANY($1::uuid[]) AND e.status = 'active'
      AND e.entry_event_properties->'__entry'->>'src' = 'trigger'
      AND COALESCE(ev.properties->>'order_key', '') <> ''
      AND EXISTS (SELECT 1 FROM cdp_events sx
                   WHERE sx.company_id = $2::uuid AND sx.source = ev.source AND sx.event_name = ANY($3::text[])
                     AND sx.properties->>'order_key' = ev.properties->>'order_key')`;

/**
 * ★ 2026-12-29 C217 진입 무효(트리거 계약 voidWhenOrderSettled) — 「결제 안 한 주문」으로 들어온 실행 중 그 주문이 지금 결제를 기다리지 않는 것
 *   (결제 · 취소 · 지움) · $1 실행 id 들 · $2 회사. 주문 = 진입 값 order_key(몰 접두 주문 번호 · journey-target-extractor 가 싣는다).
 *   ★ Codex 1R — 주문 값이 없는 실행도 끝낸다(뽑은 직후 결제 · 취소돼 진입 값을 못 찾은 것 = 낸 고객에게 재촉 0).
 */
export const ENTRY_ORDER_SETTLED_SQL =
  `SELECT e.id FROM journey_executions e
    WHERE e.id = ANY($1::uuid[]) AND e.status = 'active'
      AND NOT EXISTS (SELECT 1 FROM cdp_events o
                       WHERE o.company_id = $2::uuid AND o.customer_id = e.customer_id AND ${unpaidOrderSql('o')}
                         AND o.properties->>'order_id' = e.entry_event_properties->>'order_key')`;

/** 여정 시작 사건이 가입인가(가입 묶음 신호를 켜는 조건 · 실행기 · 조건 칸 · 지도가 같은 규칙). */
export const isSignupTrigger = (triggerEvent: string | null | undefined): boolean => String(triggerEvent || '') === 'customer.created';
