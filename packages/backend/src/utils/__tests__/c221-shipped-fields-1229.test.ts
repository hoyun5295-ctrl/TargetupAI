// replaces: none
/**
 * C221 — 배송 시작 알림톡의 값. 우커머스 몰은 「배송 중」이 될 때 송장번호가 없다(운영 실측 1229 · 이에스 네 몰 14일 · 송장번호는 54 ~ 126시간 뒤).
 *   고를 수 있는 값 = 그 회사 배송 사건이 실제로 싣는 것 · 템플릿을 먼저 고르고 시작 시점을 바꿔도 그 시점의 칸에 잇는다.
 */
import { describe, it, expect } from 'vitest';
import { TRIGGER_EVENTS, resolveTriggerCompat, eventFieldsOf, bindEventVars } from '../../../../frontend/src/utils/journey-trigger-catalog';

const def = (key: string) => TRIGGER_EVENTS.find((t) => t.key === key)!;
const shipped = def('shipped');
const WOO = ['order_id', 'product_name', 'order_amount', 'order_key', 'signal_key'];
const labels = (seen: string[] | null) => eventFieldsOf(shipped, seen).map((f) => f.label);
const ok = (content: string, seen: string[] | null) => resolveTriggerCompat(content, true, seen).allowed.map((t) => t.key);

describe('배송 시작 = 그 회사 사건이 싣는 값만', () => {
  it('송장번호가 없는 몰 = 주문번호 · 상품명 · 주문금액', () => {
    expect(labels(WOO)).toEqual(['주문번호', '상품명', '주문금액']);
  });
  it('송장번호가 들어오는 회사 · 아직 못 읽었을 때 = 운송장번호 · 택배사를 그대로 고른다', () => {
    expect(labels(['tracking_no', 'carrier'])).toEqual(['운송장번호', '택배사']);
    for (const seen of [null, []]) expect(labels(seen)).toEqual(['운송장번호', '택배사']);
  });
  it('다른 시작 시점의 값은 배송 사건과 상관없다', () => {
    for (const t of TRIGGER_EVENTS.filter((x) => x.key !== 'shipped')) expect(eventFieldsOf(t, WOO), t.key).toEqual(t.eventFields);
  });

  it('운송장번호가 든 템플릿 = 송장번호가 없는 몰에서는 까닭과 함께 막는다', () => {
    const c = '#{이름}님 배송이 시작됐어요. 송장 #{운송장번호}';
    expect(ok(c, WOO)).toEqual([]);
    const r = resolveTriggerCompat(c, true, WOO);
    expect(r.eventVarsFound).toEqual(['운송장번호']);
    expect(r.blocked.find((b) => b.trigger.key === 'shipped')!.reason).toBe('배송이 시작될 때 운송장번호 값이 아직 들어오지 않아 빈칸으로 나가요');
    expect(ok(c, ['tracking_no', 'carrier'])).toEqual(['shipped']);
    expect(ok(c, null)).toEqual(['shipped']);
  });
  it('주문번호 · 상품명 템플릿 = 배송 시작에 쓸 수 있다 · 송장만 싣는 회사는 지금처럼 못 쓴다', () => {
    const c = '#{이름}님 주문 #{주문번호} #{상품명} 배송이 시작됐어요';
    expect(ok(c, WOO)).toContain('shipped');
    expect(ok(c, ['tracking_no', 'carrier'])).not.toContain('shipped');
    expect(ok(c, null)).not.toContain('shipped');
  });
  it('변수 이름이 칸 열쇠(order_no · product_name)여도 같은 값으로 본다 · 고객 칸이 있는 store_name 은 고객 값', () => {
    expect(ok('#{상품명} #{order_no}', WOO)).toEqual(expect.arrayContaining(['shipped', 'purchase', 'paid']));
    expect(ok('#{order_no}', null)).not.toContain('shipped');
    expect(ok('#{order_no}', null)).not.toContain('signup');
    expect(ok('#{store_name}', null)).toContain('signup');
    expect(ok('#{order_amount}', null)).toEqual(expect.arrayContaining(['unpaid', 'paid', 'deposit']));
  });
  it('몰을 연동하지 않은 회사 = 지금과 같다(운송장번호 템플릿은 어디에도 못 붙는다)', () => {
    expect(resolveTriggerCompat('#{운송장번호}', false, null).allowed).toEqual([]);
  });
});

describe('템플릿 변수 = 고른 시작 시점의 칸에 잇는다', () => {
  it('주문 완료로 고른 템플릿을 배송 시작 · 결제 완료로 옮겨도 그 시점의 주문번호 칸', () => {
    const map = { '#{이름}': '@@name@@', '#{주문번호}': '@@order_no@@', '#{상품명}': '@@product_name@@' };
    const want = { '#{이름}': '@@name@@', '#{주문번호}': '@@order_id@@', '#{상품명}': '@@product_name@@' };
    expect(bindEventVars(map, eventFieldsOf(shipped, WOO))).toEqual(want);
    expect(bindEventVars(map, def('paid').eventFields)).toEqual(want);
    expect(bindEventVars(want, def('purchase').eventFields)).toEqual(map);
  });
  it('변수 이름이 칸 열쇠여도 그 시점의 칸', () => {
    expect(bindEventVars({ '#{order_no}': '@@order_no@@' }, eventFieldsOf(shipped, WOO))).toEqual({ '#{order_no}': '@@order_id@@' });
    expect(bindEventVars({ '#{order_amount}': '' }, def('paid').eventFields)).toEqual({ '#{order_amount}': '@@order_amount@@' });
  });
  it('비어 있던 변수를 채운다(주문 완료에 없는 운송장번호)', () => {
    expect(bindEventVars({ '#{운송장번호}': '' }, eventFieldsOf(shipped, ['tracking_no', 'carrier']))).toEqual({ '#{운송장번호}': '@@tracking_no@@' });
  });
  it('고객 칸 · 직접 적은 값 · 그 시점에 없는 변수는 건드리지 않는다', () => {
    const map = { '#{상품명}': '@@custom_1@@', '#{주문번호}': '직접 적음', '#{매장명}': '@@store_name@@', '#{쿠폰}': '' };
    expect(bindEventVars(map, eventFieldsOf(shipped, WOO))).toEqual(map);
    expect(bindEventVars(map, [])).toEqual(map);
  });
});
