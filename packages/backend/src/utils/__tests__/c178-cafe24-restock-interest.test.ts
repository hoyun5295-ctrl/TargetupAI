/**
 * C178 관심 고객 재입고 CT 계약 시험(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-8 · §8 C17 · C18)
 *
 * 기대값 출처 = 설계서 §5-8(품절 해제만 · 3일 지난 받은 시각 = 0 · 같은 고객 · 몰 · 상품 7일 안 = 0 · 관심상품 회원 = 개인정보 권한 있을 때만
 * · 재입고 한 번 = 지금 재고(상품 조회 · 판매 · 전시 · 품절 = cafe24ProductAvailability) ↔ 지난번에 우리가 본 재고(cafe24_stock_states))
 * · 카페24 90150 `sold_out_by_current_shop`(T/F) · 상품 주소 꼴 `https://{mall_id}.cafe24.com/product/detail.html?product_no=N`.
 * SQL 자체(장바구니 30일 · 그 뒤 주문 · 다른 몰 · mall_id 없는 옛 행)는 실 PG 시험 C17 이 본다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const q = vi.fn();
vi.mock('../../config/database', () => ({ query: (...a: any[]) => q(...a) }));
const trackEvent = vi.fn();
vi.mock('../cdp-events', () => ({ trackEvent: (...a: any[]) => trackEvent(...a) }));
const api = vi.fn();
let SCOPE = 'mall.read_order';
vi.mock('../cafe24-client', () => ({
  getCafe24Integration: async () => ({ id: 'i1', mallId: 'eastend', scope: SCOPE }),
  cafe24HasPrivacy: (i: any) => String(i.scope).includes('mall.read_privacy'),
  cafe24ApiCall: (...a: any[]) => api(...a),
  fetchCafe24ProductsByNoRaw: async (i: any, nos: string[]) => ((await api(i, '/products', { query: { product_no: nos.join(',') } })) ?? {}).products ?? [],
  fetchCafe24VariantRaw: async (i: any, no: string, vc: string) => ((await api(i, `/products/${no}/variants/${vc}`)) ?? {}).variant ?? null,
}));

import { recordRestockInterest, isCafe24Restock, cafe24ProductUrl } from '../cafe24-restock-interest';

const CO = '00000000-0000-0000-0000-0000000000c1';
const ctx = (observedAt = new Date().toISOString()) => ({ observedAt, storeCode: null, idScope: { provider: 'cafe24', mallId: 'eastend', idPrefix: 'p1:' } }) as any;
let recentRows: any[] = [];
let linkRows: any[] = [];
let stateRows: any[] = [];   // cafe24_stock_states 지난번 상태
const P = (over: Record<string, string> = {}) => ({ products: [{ product_no: 7, selling: 'T', display: 'T', sold_out: 'F', ...over }] });
const stateWrites = () => q.mock.calls.filter((c) => /INSERT INTO cafe24_stock_states/.test(c[0])).map((c) => c[1][4]);
const stateKeys = () => q.mock.calls.filter((c) => /INSERT INTO cafe24_stock_states/.test(c[0])).map((c) => c[1][3]);
const V = (over: Record<string, any> = {}) => ({ variant: { variant_code: 'P0007B', display: 'T', selling: 'T', use_inventory: 'T', quantity: 3, ...over } });
const cartCutoff = () => q.mock.calls.find((c) => /WITH carts AS/.test(c[0]))?.[1]?.[5];
beforeEach(() => {
  q.mockReset(); trackEvent.mockReset(); api.mockReset();
  SCOPE = 'mall.read_order';
  recentRows = []; linkRows = []; stateRows = [];
  trackEvent.mockImplementation(async () => ({ eventId: `ev-${trackEvent.mock.calls.length}` }));
  api.mockImplementation(async (_i: any, path: string) => (path === '/products' ? P() : path.startsWith('/products/7/variants/') ? V({ variant_code: path.split('/').pop() }) : {}));
  q.mockImplementation(async (sql: string) => {
    if (/FROM cafe24_stock_states/.test(sql)) return { rows: stateRows };
    if (/FROM company_integrations/.test(sql)) return { rows: [{ n: 1 }] };
    if (/WITH carts AS/.test(sql)) return { rows: [{ customer_id: 'c1', external_id: 'p1:m1' }] };
    if (/FROM cdp_identity_links il JOIN customers/.test(sql)) return { rows: linkRows };
    if (/AND customer_id = ANY\(\$4::uuid\[\]\)/.test(sql)) return { rows: recentRows };   // 7일 안 같은 고객 · 몰 · 상품 기록(사건 이름 = cdpEventNameMatchSql)
    return { rows: [] };
  });
});

describe('품절 해제 판정', () => {
  it('90150 = sold_out_by_current_shop F 만 · 90075 = status_text 에 「해제」 · 칸 없음 = 아님', () => {
    expect(isCafe24Restock({ product_no: 1, sold_out_by_current_shop: 'F' })).toBe(true);
    expect(isCafe24Restock({ product_no: 1, sold_out_by_current_shop: 'T' })).toBe(false);
    expect(isCafe24Restock({ product_no: 1, status_text: '품절해제' })).toBe(true);
    expect(isCafe24Restock({ product_no: 1, status_text: '품절' })).toBe(false);
    expect(isCafe24Restock({ product_no: 1 })).toBe(false);
  });
});

describe('C18 품절 · 3일 지난 받은 시각 = 문자 0', () => {
  it('품절 원문 = 기록 0 · 지금 품절이면 상태 = 품절 / 3일 지난 원문 = 조회 0', async () => {
    api.mockImplementation(async () => P({ sold_out: 'T' }));
    expect(await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'T' }, ctx())).toEqual([]);
    expect(stateWrites()).toEqual([false]);
    q.mockClear(); api.mockClear();
    const old = new Date(Date.now() - 4 * 24 * 3600 * 1000).toISOString();
    expect(await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'F' }, ctx(old))).toEqual([]);
    expect(q).not.toHaveBeenCalled();
    expect(api).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();
  });
});

describe('★Codex 구현 4R 재입고 한 번 = 지금 재고 ↔ 지난번에 본 재고(원문 = 깨우는 신호 · 재전송 · 보완 사본 · 순서와 무관)', () => {
  it('해제 원문 · 지난번 재고 있음 = 같은 재입고(후보 조회 · 기록 0 · 상태 그대로)', async () => {
    stateRows = [{ available: true }];
    expect(await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'F' }, ctx())).toEqual([]);
    expect(q.mock.calls.some((c) => /WITH carts AS/.test(c[0]))).toBe(false);
    expect(trackEvent).not.toHaveBeenCalled();
  });
  it('해제 원문 · 지금 품절(옛 해제가 다시 옴) = 기록 0 · 상태 = 품절', async () => {
    stateRows = [{ available: true }];
    api.mockImplementation(async () => P({ sold_out: 'T' }));
    expect(await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'F' }, ctx())).toEqual([]);
    expect(stateWrites()).toEqual([false]);
    expect(trackEvent).not.toHaveBeenCalled();
  });
  it('해제 원문 · 지난번 품절 · 지금 재고 있음 = 재입고 · 기록 뒤 상태 = 재고 있음', async () => {
    stateRows = [{ available: false, seen_at: new Date(Date.now() - 60_000) }];
    const out = await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'F', product_name: 'x' }, ctx());
    expect(out).toHaveLength(1);
    expect(stateWrites()).toEqual([true]);
    const writeAt = q.mock.calls.findIndex((c) => /INSERT INTO cafe24_stock_states/.test(c[0]));
    expect(trackEvent.mock.invocationCallOrder[0]).toBeLessThan(q.mock.invocationCallOrder[writeAt]);   // 다 쓴 뒤에 상태
  });
  it('품절 원문 · 지금 재고 있음(늦게 온 사본) = 상태를 재고 있음으로 바꾸지 않는다(재입고 판정은 해제 원문만)', async () => {
    stateRows = [{ available: false }];
    expect(await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'T' }, ctx())).toEqual([]);
    expect(stateWrites()).toEqual([]);
    expect(trackEvent).not.toHaveBeenCalled();
  });
  it('미전시 · 판매 중지 · 조회에 없는 상품 = 재고 없음(문자 0)', async () => {
    for (const p of [P({ display: 'F' }), P({ selling: 'F' }), { products: [] }]) {
      q.mockClear(); stateRows = [];
      api.mockImplementation(async () => p);
      expect(await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'F' }, ctx())).toEqual([]);
      expect(stateWrites()).toEqual([false]);
    }
    expect(trackEvent).not.toHaveBeenCalled();
  });
  it('★6R 장바구니 상한 = 그 단위를 재고 없음으로 처음 본 때(원문 받은 시각 무관 = 옛 사본 · 새 시각 재전송 · 원본 같은 값) · 7일 창 · 발생 시각 = 지금(재입고를 본 때)', async () => {
    const seenAt = new Date(Date.now() - 10 * 60_000);
    for (const agoMin of [15, 9, 0]) {
      q.mockClear(); trackEvent.mockClear(); stateRows = [{ available: false, seen_at: seenAt }];
      const before = Date.now();
      expect(await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'F', product_name: 'x' }, ctx(new Date(Date.now() - agoMin * 60_000).toISOString()))).toHaveLength(1);
      expect(cartCutoff()).toBe(seenAt.toISOString());
      const occurredAt = trackEvent.mock.calls[0][1].occurredAt;
      expect(Date.parse(occurredAt)).toBeGreaterThanOrEqual(before);
      expect(q.mock.calls.find((c) => /AND customer_id = ANY\(\$4::uuid\[\]\)/.test(c[0]))![1][6]).toBe(occurredAt);   // 7일 창 기준 = 발생 시각
      expect(q.mock.calls.find((c) => /WITH carts AS/.test(c[0]))![1][6]).toBe(occurredAt);   // 장바구니 최근 30일 기준 = 재입고를 본 때
    }
  });
  it('★7R 재고 없음을 볼 때마다(이미 품절 상태여도) seen_at = 그 조회 직전 시각으로 갱신 = 장바구니 상한 = 재고 없음을 마지막 본 때', async () => {
    let lookedUp = 0;
    api.mockImplementation(async (_i: any, path: string) => { if (path === '/products') lookedUp = Date.now(); return P({ sold_out: 'T' }); });
    for (const body of [{ product_no: '7', sold_out_by_current_shop: 'T' }, { product_no: '7', sold_out_by_current_shop: 'F' }]) {
      q.mockClear(); stateRows = [{ available: false, seen_at: new Date(Date.now() - 20 * 60_000) }];
      const before = Date.now();
      expect(await recordRestockInterest(CO, body, ctx())).toEqual([]);
      const w = q.mock.calls.filter((c) => /INSERT INTO cafe24_stock_states/.test(c[0]));
      expect(w.map((c) => c[1][4])).toEqual([false]);
      const at = new Date(w[0][1][5]).getTime();
      expect(at).toBeGreaterThanOrEqual(before);
      expect(at).toBeLessThanOrEqual(lookedUp);   // 저장한 때가 아니라 조회 직전
    }
  });
  it('★8R 품목 = 상품이 판매 가능하면 품목 조회가 판정 = seen_at 은 품목 조회 직전(상품 조회 뒤) · 상품이 판매 불가면 상품 조회 직전 · 품목 조회 0', async () => {
    let productDone = 0; let variantAt = 0;
    api.mockImplementation(async (_i: any, path: string) => {
      if (path === '/products') { await new Promise((r) => setTimeout(r, 5)); productDone = Date.now(); return P(); }
      variantAt = Date.now(); return V({ quantity: 0 });
    });
    const body = { product_no: '7', variant_code: 'P0007B', status_text: '품절', product_name: 'x' };
    expect(await recordRestockInterest(CO, body, ctx())).toEqual([]);
    let at = new Date(q.mock.calls.find((c) => /INSERT INTO cafe24_stock_states/.test(c[0]))![1][5]).getTime();
    expect(at).toBeGreaterThanOrEqual(productDone);
    expect(at).toBeLessThanOrEqual(variantAt);
    q.mockClear(); api.mockClear();
    let productAt = 0;
    api.mockImplementation(async (_i: any, path: string) => { if (path === '/products') { productAt = Date.now(); return P({ sold_out: 'T' }); } return V(); });
    const before = Date.now();
    expect(await recordRestockInterest(CO, body, ctx())).toEqual([]);
    at = new Date(q.mock.calls.find((c) => /INSERT INTO cafe24_stock_states/.test(c[0]))![1][5]).getTime();
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(productAt);
    expect(api.mock.calls.map((c) => c[1])).toEqual(['/products']);
  });
  it('★6R 상태 행 없음(첫 관측) = 장바구니 상한 = 원문 받은 시각(★1R #7 늦게 보완된 재입고 · 재입고 뒤 담은 장바구니 0)', async () => {
    const late = new Date(Date.now() - 20 * 60_000).toISOString();
    await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'F', product_name: 'x' }, ctx(late));
    expect(cartCutoff()).toBe(late);
  });
  it('★5R #2 90075 품목 = 품목 단위 상태 · 지금 재고 = 품목(재고 사용이면 수량 1 이상) · 상품 단위 상태와 따로', async () => {
    const released = { product_no: '7', variant_code: 'P0007B', status_text: '품절해제', product_name: 'x' };
    api.mockImplementation(async (_i: any, path: string) => (path === '/products' ? P() : path === '/products/7/variants/P0007B' ? V({ quantity: 0 }) : {}));
    expect(await recordRestockInterest(CO, { ...released, status_text: '품절' }, ctx())).toEqual([]);
    expect(stateKeys()).toEqual(['P0007B']);
    expect(stateWrites()).toEqual([false]);                                       // 상품은 판매 가능 · 그 품목만 품절
    q.mockClear(); stateRows = [{ available: false, seen_at: new Date(Date.now() - 60_000) }];
    api.mockImplementation(async (_i: any, path: string) => (path === '/products' ? P() : path === '/products/7/variants/P0007B' ? V() : {}));
    expect(await recordRestockInterest(CO, released, ctx())).toHaveLength(1);
    expect(stateKeys()).toEqual(['P0007B']);
    expect(stateWrites()).toEqual([true]);
    const sel = q.mock.calls.find((c) => /FROM cafe24_stock_states/.test(c[0]))!;
    expect(sel[1][3]).toBe('P0007B');
  });
  it('★5R #2 품목 = 미전시 · 판매 중지 · 조회에 없음 · 재고 미사용(수량 무관 = 있음)', async () => {
    const released = { product_no: '7', variant_code: 'P0007B', status_text: '품절해제', product_name: 'x' };
    for (const [v, want] of [[V({ display: 'F' }), false], [V({ selling: 'F' }), false], [{}, false], [V({ use_inventory: 'F', quantity: 0 }), true]] as const) {
      q.mockClear(); trackEvent.mockClear(); stateRows = [{ available: false, seen_at: new Date(Date.now() - 60_000) }];
      api.mockImplementation(async (_i: any, path: string) => (path === '/products' ? P() : path === '/products/7/variants/P0007B' ? v : {}));
      await recordRestockInterest(CO, released, ctx());
      expect(stateWrites()).toEqual(want ? [true] : [false]);   // 재고 없음 = 이미 품절이어도 본 시각 갱신(★7R)
      expect(trackEvent.mock.calls.length > 0).toBe(want);
    }
  });
  it('기록 도중 실패 = 던지고 상태를 바꾸지 않는다(재처리가 다시 재입고로 읽음 · 이미 쓴 고객은 7일 창이 거른다)', async () => {
    stateRows = [{ available: false, seen_at: new Date(Date.now() - 60_000) }];
    trackEvent.mockRejectedValueOnce(new Error('db down'));
    await expect(recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'F', product_name: 'x' }, ctx())).rejects.toThrow('db down');
    expect(stateWrites()).toEqual([]);
  });
});

describe('C17 장바구니 회원 = 고객마다 한 건 · 7일 안 두 번째 = 0 · 관심상품 회원 = 권한 있을 때만', () => {
  it('권한 없음 = 관심상품 조회 0 · 장바구니 고객 c1 에 속성(몰 · 상품 번호 · 품목 · 이름 · 주소)', async () => {
    const out = await recordRestockInterest(CO, { product_no: '7', variant_code: 'P0007A', product_name: '울 코트', status_text: '품절해제' }, ctx());
    expect(api.mock.calls.map((c) => c[1])).toEqual(['/products', '/products/7/variants/P0007A']);   // 재고 확인 = 상품 · 그 품목(90075) 한 번씩(이름은 원문) · 관심상품 조회 0
    expect(out).toHaveLength(1);
    expect(stateWrites()).toEqual([true]);   // 처음 본 상품 = 해제 원문 + 지금 재고 있음 = 재입고
    expect(trackEvent).toHaveBeenCalledTimes(1);
    const [, input] = trackEvent.mock.calls[0];
    expect(input).toMatchObject({ source: 'cafe24', eventName: 'custom_restock_interest', externalId: 'p1:m1' });
    expect(input.properties).toEqual({ mall_id: 'eastend', product_no: '7', variant_code: 'P0007A', product_name: '울 코트', product_url: 'https://eastend.cafe24.com/product/detail.html?product_no=7' });
  });
  it('7일 안에 같은 고객 · 몰 · 상품 기록이 있으면 쓰지 않는다', async () => {
    recentRows = [{ customer_id: 'c1' }];
    expect(await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'F', product_name: 'x' }, ctx())).toEqual([]);
    expect(trackEvent).not.toHaveBeenCalled();
  });
  it('권한 있음 = 관심상품 회원(몰 범위 열쇠) ∪ 장바구니 · 같은 고객 한 번', async () => {
    SCOPE = 'mall.read_order,mall.read_privacy';
    api.mockImplementation(async (_i: any, path: string) => (path === '/products' ? P() : { customers: [{ shop_no: 1, member_id: 'm1' }, { shop_no: 1, member_id: 'm2' }] }));
    linkRows = [{ customer_id: 'c1', external_id: 'p1:m1' }, { customer_id: 'c2', external_id: 'p1:m2' }];
    const out = await recordRestockInterest(CO, { product_no: '7', sold_out_by_current_shop: 'F', product_name: 'x' }, ctx());
    expect(api.mock.calls.map((c) => c[1])).toEqual(['/products', '/products/7/wishlist/customers']);
    const linkCall = q.mock.calls.find((c) => /FROM cdp_identity_links il JOIN customers/.test(c[0]))!;
    expect(linkCall[1][2]).toEqual(['p1:m1', 'p1:m2']);
    expect(out).toHaveLength(2);
    expect(trackEvent.mock.calls.map((c) => c[1].externalId).sort()).toEqual(['p1:m1', 'p1:m2']);
  });
});

describe('상품 주소', () => {
  it('몰 · 상품 번호', () => expect(cafe24ProductUrl('eastend', '12')).toBe('https://eastend.cafe24.com/product/detail.html?product_no=12'));
});

describe('개인정보 권한 판정 한 곳(§5-9) · 연결 권한 = ENV CAFE24_PRIVACY_SCOPE=1 일 때만', () => {
  it('cafe24HasPrivacy = 연동 행 scope 에 mall.read_privacy 가 있을 때만', async () => {
    const real = await vi.importActual<typeof import('../cafe24-client')>('../cafe24-client');
    expect(real.cafe24HasPrivacy({ scope: 'mall.read_order,mall.read_privacy' })).toBe(true);
    expect(real.cafe24HasPrivacy({ scope: 'mall.read_order mall.read_privacy' })).toBe(true);
    expect(real.cafe24HasPrivacy({ scope: 'mall.read_order,mall.read_privacy_x' })).toBe(false);
    expect(real.cafe24HasPrivacy({ scope: null })).toBe(false);
  });
  it('연결 주소 권한 = ENV 없으면 지금 그대로 · 1 이면 read_privacy · read_personal 추가', async () => {
    const creds = { clientId: 'cid', clientSecret: 's', redirectUri: 'https://x.test/cb' } as any;
    const scopeOf = async () => {
      vi.resetModules();
      const m = await vi.importActual<typeof import('../cafe24-client')>('../cafe24-client');
      return new URL(m.buildCafe24AuthorizeUrl('eastend', 'st', undefined, creds)).searchParams.get('scope') || '';
    };
    const prev = process.env.CAFE24_PRIVACY_SCOPE;
    try {
      delete process.env.CAFE24_PRIVACY_SCOPE;
      const off = await scopeOf();
      expect(off).toBe('mall.read_customer,mall.read_order,mall.read_product,mall.read_application,mall.write_application');
      process.env.CAFE24_PRIVACY_SCOPE = '1';
      expect(await scopeOf()).toBe(`${off},mall.read_privacy,mall.read_personal`);
    } finally {
      if (prev === undefined) delete process.env.CAFE24_PRIVACY_SCOPE; else process.env.CAFE24_PRIVACY_SCOPE = prev;
    }
  });
});
