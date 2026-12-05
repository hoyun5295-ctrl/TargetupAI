/**
 * ★ 2026-12-05 C178 관심 고객 재입고 CT(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-8 · D1).
 *
 * 재입고 신청자 알림 = 카페24 기본 그대로. 한줄로가 더하는 것 = 신청은 안 했지만 관심을 보인 고객에게 광고 문자(여정 트리거 custom_restock_interest).
 * 들어오는 것 = 90075 품절 해제 · 90150 sold_out_by_current_shop F(어댑터 product.stock) · 그 밖 · 받은 시각이 3일보다 오래됨 = 아무것도 안 함.
 * 관심 고객 = (가) 관심상품 회원(개인정보 권한이 있을 때) ∪ (나) 이 몰 장바구니 회원(최근 30일 · 그 뒤 주문 시도 · 원장 구매 없음) · 같은 고객 한 번.
 * 기록 = 고객마다 custom_restock_interest · 같은 고객 · 같은 몰 · 같은 상품 7일 안에 있으면 쓰지 않는다 · 발생 시각 = 재입고를 본 때(지금).
 * 재입고 한 번 = 지금 재고(상품 조회 · cafe24ProductAvailability / 90075 품목 = cafe24VariantAvailability) ↔ 지난번에 우리가 본 재고(cafe24_stock_states)
 *   · 원문은 깨우는 신호일 뿐(재전송 · 보완 사본 · 순서가 뒤섞여도 같은 판정 · ★Codex 구현 2R #3 · 3R #1 #2 · 4R #1 #2 = 원문 관측 순서로 판정하던 것을 지움).
 *   단위 = 90150 상품 · 90075 품목(★5R #2). 시각도 원문에서 가져오지 않는다(★6R · 7R): 장바구니 상한 = 그 단위를 재고 없음으로 마지막 본 때 · 발생 시각 = 지금.
 * 동의 · 080 · 광고 시간 = 여정 문자 규칙(발송 시점)이 거른다.
 */
import { query } from '../config/database';
import { trackEvent } from './cdp-events';
import { cdpEventNameMatchSql } from './cdp-order-revenue';
import { withKeyedLock } from './keyed-lock';
import { mallScopedIds } from './integration-row';
import { orderAttemptSql } from './journey-purchase-ledger';
import { LEDGER_PURCHASES_SQL } from './two-door-purchase';
import type { WebhookCtx } from './cdp-webhook-delivery';
import type { Cafe24Integration } from './cafe24-client';
import { cafe24ProductAvailability, cafe24VariantAvailability } from './mall-product-normalize';

export const RESTOCK_INTEREST_EVENT = 'custom_restock_interest';
const SOURCE = 'cafe24';
/** 받은 시각이 이보다 오래면 아무것도 안 함(재고가 이미 바뀌었을 수 있다) */
const RESTOCK_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
/** 장바구니 관심 창 · 같은 상품 다시 쓰지 않는 창(일) */
const CART_WINDOW_DAYS = 30;
const REPEAT_WINDOW_DAYS = 7;
/** 관심상품 회원 조회 한 번 크기(카페24 「요청제한 100건」) */
const WISHLIST_PAGE = 100;

const isFlag = (v: unknown, flag: 'T' | 'F') => String(v ?? '').trim().toUpperCase() === flag;

/**
 * 품절 해제 판정 — 90150 = sold_out_by_current_shop F · 90075 = status_text 가 품절 해제.
 * ⚠ 미검증(U3) — 90075 품절 · 품절 해제를 가르는 status_text 글자 = 첫 품절 해제 원문에서 확인. 「해제」가 든 글자만 해제로 읽는다(모르는 글자 = 해제 아님 = 문자 0 쪽).
 */
export function isCafe24Restock(stock: Record<string, any>): boolean {
  if (stock && Object.prototype.hasOwnProperty.call(stock, 'sold_out_by_current_shop')) return isFlag(stock.sold_out_by_current_shop, 'F');
  const text = String(stock?.status_text ?? '').trim();
  return text !== '' && text.includes('해제');
}

export function cafe24ProductUrl(mallId: string, productNo: string): string {
  // ⚠ 미검증(U9) — 대표 도메인 상품 화면으로 열리는가 = 이스트엔드 상품 1개로 확인
  return `https://${encodeURIComponent(mallId)}.cafe24.com/product/detail.html?product_no=${encodeURIComponent(productNo)}`;
}

interface Candidate { customerId: string; externalId: string }

/** (나) 이 몰 장바구니 회원 — 고객 = 그 사건 연결 행이 지금 가리키는 고객 · 열쇠 = 그 연결 행 external_id */
async function cartCandidates(companyId: string, mallId: string, productNo: string, soleMall: boolean, at: string, until: string): Promise<Candidate[]> {
  const r = await query(
    `WITH carts AS (
       SELECT DISTINCT ON (il.customer_id) il.customer_id, il.external_id, e.occurred_at AS cart_add_at
         FROM cdp_events e
         JOIN cdp_identity_links il ON il.id = e.identity_link_id AND il.company_id = $1::uuid AND il.source = $5
        WHERE e.company_id = $1::uuid AND e.source = $5 AND e.event_name = 'cart_add'
          AND e.properties->>'product_no' = $3
          AND (e.properties->>'mall_id' = $2 OR ($4::boolean AND COALESCE(e.properties->>'mall_id', '') = ''))
          AND e.occurred_at >= $7::timestamptz - INTERVAL '${CART_WINDOW_DAYS} days'   -- 최근 30일 = 재입고를 본 때 기준
          AND e.occurred_at <= $6::timestamptz   -- 장바구니 상한(★Codex 구현 1R #7 · 6R · 7R) = 그 단위를 재고 없음으로 마지막 본 때 · 재입고 뒤에 담은 장바구니 = 관심 아님
          AND il.customer_id IS NOT NULL
        ORDER BY il.customer_id, e.occurred_at DESC
     )
     SELECT a.customer_id::text AS customer_id, a.external_id
       FROM carts a
       JOIN customers c ON c.id = a.customer_id AND c.company_id = $1::uuid
      WHERE NOT EXISTS (
              SELECT 1 FROM cdp_events e2
               WHERE e2.company_id = $1::uuid AND e2.customer_id = a.customer_id
                 AND ${orderAttemptSql('e2')} AND e2.occurred_at > a.cart_add_at)
        AND NOT EXISTS (
              SELECT 1 FROM ${LEDGER_PURCHASES_SQL} p2
               WHERE p2.company_id = $1::uuid AND p2.customer_id = a.customer_id
                 AND p2.purchase_date IS NOT NULL
                 AND p2.purchase_date > (a.cart_add_at AT TIME ZONE 'Asia/Seoul'))`,
    [companyId, mallId, productNo, soleMall, SOURCE, until, at],
  );
  return r.rows.map((x: any) => ({ customerId: String(x.customer_id), externalId: String(x.external_id) }));
}

/** (가) 관심상품 회원 → 그 연동 몰 범위 회원 열쇠 → 고객이 붙은 연결 행 */
async function wishlistCandidates(companyId: string, ctx: WebhookCtx, integration: Cafe24Integration, productNo: string): Promise<Candidate[]> {
  const { cafe24ApiCall } = await import('./cafe24-client');
  const keys: string[] = [];
  for (let offset = 0; ; offset += WISHLIST_PAGE) {
    // ⚠ 미검증 — offset 으로 다음 묶음을 읽는가(관심 회원이 100명을 넘는 상품) · 거절되면 그 전달 실패(재처리 · 소진 경보)
    const r = await cafe24ApiCall<{ customers?: any[] }>(integration, `/products/${encodeURIComponent(productNo)}/wishlist/customers`, { query: { limit: WISHLIST_PAGE, offset } });
    const page = Array.isArray(r?.customers) ? r.customers : [];
    for (const c of page) {
      const key = mallScopedIds(ctx.idScope, { memberId: c?.member_id }).memberExternalId;
      if (key) keys.push(key);
    }
    if (page.length < WISHLIST_PAGE) break;
  }
  if (keys.length === 0) return [];
  const r = await query(
    `SELECT il.customer_id::text AS customer_id, il.external_id
       FROM cdp_identity_links il JOIN customers c ON c.id = il.customer_id AND c.company_id = $1::uuid
      WHERE il.company_id = $1::uuid AND il.source = $2 AND il.external_id = ANY($3::text[]) AND il.customer_id IS NOT NULL`,
    [companyId, SOURCE, Array.from(new Set(keys))],
  );
  return r.rows.map((x: any) => ({ customerId: String(x.customer_id), externalId: String(x.external_id) }));
}

/** 상품 이름 = 원문(90075) → 이 몰 그 상품 최근 cart_add(장바구니 후보와 같은 몰 조건 · ★Codex 구현 1R #8) → 이 연동 상품 조회(read_product · 재고 확인과 같은 한 번) */
async function productNameOf(companyId: string, stock: Record<string, any>, productNo: string, mallId: string, soleMall: boolean, product: () => Promise<Record<string, any> | null>): Promise<string | undefined> {
  const raw = String(stock?.product_name ?? '').trim();
  if (raw) return raw;
  const fromCart = await query(
    `SELECT properties->>'product_name' AS name FROM cdp_events
      WHERE company_id = $1::uuid AND source = $2 AND event_name = 'cart_add' AND properties->>'product_no' = $3
        AND (properties->>'mall_id' = $4 OR ($5::boolean AND COALESCE(properties->>'mall_id', '') = ''))
        AND COALESCE(properties->>'product_name', '') <> ''
      ORDER BY occurred_at DESC LIMIT 1`,
    [companyId, SOURCE, productNo, mallId, soleMall],
  );
  if (fromCart.rows[0]?.name) return String(fromCart.rows[0].name);
  const name = String((await product())?.product_name ?? '').trim();
  return name || undefined;
}

/** 재고 단위 — 90150(sold_out_by_current_shop) = 상품('') · 90075 = 그 품목(variant_code) · 품목 없는 원문 = 상품 */
function stockUnitOf(stock: Record<string, any>): string {
  if (stock && Object.prototype.hasOwnProperty.call(stock, 'sold_out_by_current_shop')) return '';
  return String(stock?.variant_code ?? '').trim();
}

/** 지난번에 우리가 본 이 몰 · 이 상품(품목) 재고와 그때(조회 직전 시각 · 행 없음 = 처음 봄) */
async function lastSeen(companyId: string, mallId: string, productNo: string, unit: string): Promise<{ available: boolean; seenAt: Date } | null> {
  const r = await query(
    `SELECT available, seen_at FROM cafe24_stock_states WHERE company_id = $1::uuid AND mall_id = $2 AND product_no = $3 AND variant_code = $4`,
    [companyId, mallId, productNo, unit],
  );
  return r.rows.length === 0 ? null : { available: r.rows[0].available === true, seenAt: new Date(r.rows[0].seen_at) };
}

async function saveSeen(companyId: string, mallId: string, productNo: string, unit: string, available: boolean, lookedAt: Date): Promise<void> {
  await query(
    `INSERT INTO cafe24_stock_states (company_id, mall_id, product_no, variant_code, available, seen_at) VALUES ($1::uuid, $2, $3, $4, $5, $6)
     ON CONFLICT (company_id, mall_id, product_no, variant_code) DO UPDATE SET available = EXCLUDED.available, seen_at = EXCLUDED.seen_at`,
    [companyId, mallId, productNo, unit, available, lookedAt],
  );
}

/**
 * 재고 원문 하나(품절 · 품절 해제) → 재입고면 관심 고객마다 custom_restock_interest. 반환 = 새로 쓴 사건(즉시 진입이 이 id 로 넣는다).
 * 재입고 = 품절 해제 원문 · 그 단위(상품 · 품목) 지금 재고 있음 · 지난번에 본 재고가 없음(품절 · 미전시)이거나 처음 봄. 상태는 다 쓴 뒤에 재고 있음으로.
 * 장바구니 상한(★1R #7 재입고 뒤에 담은 장바구니 = 관심 아님 · ★6R · 7R) = 그 단위를 재고 없음으로 마지막 본 때(재고 없음을 볼 때마다 그 조회 직전 시각으로 갱신 =
 *   재입고 전임이 보장되는 가장 늦은 때 · 원문 받은 시각 · 재전송 · 보완 사본 · 90075 와 90150 중 어느 쪽이 깨웠든 같은 값) · 상태 행이 없는 첫 관측(배포 뒤 처음 보는 단위)만 원문 받은 시각.
 *   장바구니 = 상품 단위(장바구니 원문에 품목 없음) · 품목 재입고면 그 품목 품절을 마지막 본 때까지 같은 상품을 담은 고객.
 *   7일 창 기준 · 발생 시각 = 지금(재입고를 본 때).
 * 지금 재고 없음 = 상태만 재고 없음으로(그 조회 시각 갱신). 품절 원문은 재고 있음으로 바꾸지 않는다(늦게 온 품절 사본이 아직 처리 안 한 해제를 지우지 않게).
 * 조회 실패 = 던진다(그 전달 실패 · 재처리 · 상태 그대로 = 다시 재입고로 읽음 · 이미 쓴 고객은 7일 창이 거른다).
 * ponytail: 품절 웹훅이 수신 · 보완 둘 다에서 품절 동안 처리되지 못하면(서버가 멈춘 사이 품절 → 재입고) 그 재입고를 못 본다 — 지금 재고만 믿는 판정의 한계.
 */
export async function recordRestockInterest(
  companyId: string,
  stock: Record<string, any>,
  ctx: WebhookCtx,
): Promise<Array<{ eventName: string; eventId: string }>> {
  const productNo = String(stock?.product_no ?? '').trim();
  const mallId = String(ctx.idScope.mallId || '').trim();
  if (!productNo || !mallId) return [];
  if (Date.now() - Date.parse(ctx.observedAt) > RESTOCK_MAX_AGE_MS) return [];
  const released = isCafe24Restock(stock || {});
  const unit = stockUnitOf(stock);

  let integ: Cafe24Integration | null = null;
  const integration = async (): Promise<Cafe24Integration> => {
    if (!integ) {
      const { getCafe24Integration } = await import('./cafe24-client');
      integ = await getCafe24Integration(companyId, mallId);
    }
    if (!integ) throw new Error(`카페24 연동 행이 없어 관심 고객을 조회할 수 없습니다 (mall ${mallId})`);
    return integ;
  };
  // 지금 상품 = 몰 재조회 CT(AI 자동제작과 같은 조회 · 분류 = cafe24ProductAvailability) · 한 번만(이름 조회도 이 값)
  let productP: Promise<Record<string, any> | null> | null = null;
  const product = (): Promise<Record<string, any> | null> => (productP ??= (async () => {
    const { fetchCafe24ProductsByNoRaw } = await import('./cafe24-client');
    const list = await fetchCafe24ProductsByNoRaw(await integration(), [productNo]);
    return list.find((p) => String(p?.product_no ?? '') === productNo) ?? null;
  })());
  const variant = async (): Promise<any | null> => {
    const { fetchCafe24VariantRaw } = await import('./cafe24-client');
    return fetchCafe24VariantRaw(await integration(), productNo, unit);
  };

  return withKeyedLock('cafe24-restock', `${companyId}:${mallId}:${productNo}`, async () => {
    // 품절 · 미전시 · 판매 중지 · 조회에 없음 = 재고 없음(품목 = 상품이 판매 가능할 때 품목 조회가 정한다)
    // lookedAt = 판정을 정한 조회의 직전 — 여기서 재고 없음을 보면 이 시각은 다음 재입고 전이다(저장한 때는 아님 · ★7R #2 · 8R)
    let lookedAt = new Date();
    const p = await product();
    let available = cafe24ProductAvailability(p) === 'ok';
    if (available && unit) {
      lookedAt = new Date();
      available = cafe24VariantAvailability(p, await variant()) === 'ok';
    }
    const seen = await lastSeen(companyId, mallId, productNo, unit);
    if (!available) {
      await saveSeen(companyId, mallId, productNo, unit, false, lookedAt);   // 이미 품절이어도 갱신 = 재고 없음을 마지막 본 때(★7R #1)
      return [];
    }
    if (!released || seen?.available === true) return [];   // 품절 원문(재고 있음으로 바꾸지 않음) · 이미 본 재입고(다시 온 해제 · 보완 사본)
    const cartUntil = seen ? seen.seenAt.toISOString() : ctx.observedAt;   // 여기 오는 seen = 재고 없음 · null(처음 봄)
    const recorded = await recordFor(companyId, stock, { ...ctx, observedAt: new Date().toISOString() }, productNo, mallId, integration, product, cartUntil);
    await saveSeen(companyId, mallId, productNo, unit, true, lookedAt);
    return recorded;
  });
}

/** 재입고 한 번의 관심 고객 기록(잠금 안 · 재입고로 판정한 뒤만 · ctx.observedAt = 재입고를 본 때 · cartUntil = 장바구니 상한) */
async function recordFor(
  companyId: string,
  stock: Record<string, any>,
  ctx: WebhookCtx,
  productNo: string,
  mallId: string,
  integration: () => Promise<Cafe24Integration>,
  product: () => Promise<Record<string, any> | null>,
  cartUntil: string,
): Promise<Array<{ eventName: string; eventId: string }>> {
  // mall_id 가 없는 옛 장바구니 행 = 그 회사의 카페24 연동 행이 이 하나뿐일 때만 이 몰 것으로 읽는다
  const malls = await query(`SELECT COUNT(*)::int AS n FROM company_integrations WHERE company_id = $1::uuid AND provider = 'cafe24'`, [companyId]);
  const soleMall = Number(malls.rows[0]?.n || 0) === 1;
  const { cafe24HasPrivacy } = await import('./cafe24-client');
  const fromWish = cafe24HasPrivacy(await integration()) ? await wishlistCandidates(companyId, ctx, await integration(), productNo) : [];
  const fromCart = await cartCandidates(companyId, mallId, productNo, soleMall, ctx.observedAt, cartUntil);
  const byCustomer = new Map<string, Candidate>();
  for (const c of [...fromWish, ...fromCart]) if (!byCustomer.has(c.customerId)) byCustomer.set(c.customerId, c);
  if (byCustomer.size === 0) return [];

  const recent = await query(
    `SELECT DISTINCT customer_id::text AS customer_id FROM cdp_events
      WHERE company_id = $1::uuid AND source = $2 AND ${cdpEventNameMatchSql('cdp_events', '$3')} AND customer_id = ANY($4::uuid[])
        AND properties->>'mall_id' = $5 AND properties->>'product_no' = $6
        AND occurred_at > $7::timestamptz - INTERVAL '${REPEAT_WINDOW_DAYS} days'`,
    [companyId, SOURCE, RESTOCK_INTEREST_EVENT, Array.from(byCustomer.keys()), mallId, productNo, ctx.observedAt],
  );
  for (const x of recent.rows) byCustomer.delete(String(x.customer_id));
  if (byCustomer.size === 0) return [];

  const productName = await productNameOf(companyId, stock, productNo, mallId, soleMall, product);
  const variant = String(stock?.variant_code ?? '').trim();
  const props: Record<string, unknown> = {
    mall_id: mallId,
    product_no: productNo,
    ...(variant ? { variant_code: variant } : {}),
    ...(productName ? { product_name: productName } : {}),
    product_url: cafe24ProductUrl(mallId, productNo),
  };
  const recorded: Array<{ eventName: string; eventId: string }> = [];
  for (const c of byCustomer.values()) {
    const r = await trackEvent(companyId, { source: SOURCE, eventName: RESTOCK_INTEREST_EVENT, externalId: c.externalId, properties: props, occurredAt: ctx.observedAt });
    recorded.push({ eventName: RESTOCK_INTEREST_EVENT, eventId: r.eventId });
  }
  return recorded;
}
