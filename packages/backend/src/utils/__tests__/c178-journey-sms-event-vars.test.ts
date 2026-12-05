/**
 * C178 문자 칸 사건 값 변수(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-4 「이벤트 변수」 · 환불 재구매 · 관심 재입고 = 문자)
 *
 * 기대값 출처 = 설계서 §5-4 표(환불 완료 = 주문번호 · 상품명 · 환불금액 / 관심 재입고 = 상품명 · 상품 주소 · 보내는 칸 = 문자).
 * 지금 문자 렌더는 고객 값만 받아 사건 값이 비었다(journey-executor 문자 갈래) → 진입 사건 값을 장바구니 값({{ cart.* }})과 같은 Liquid 문맥
 * {{ event.* }} 으로 싣는다 · 사건 커서로 들어오지 않는 여정(진입 사건 값 없음)에 그 변수가 있으면 켜기 전 판정이 막는다(빈 값 발송 0).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../config/database', () => ({ query: vi.fn(async () => ({ rows: [] })) }));

import { renderJourneySmsMessage, journeyCopyContext } from '../journey-message-render';
import { journeyCopyIssue } from '../send-placeholder-gate';

const shared = { fieldMappings: {} as any, opt080Number: '0800000000', company: { name: '이스트엔드', brand_name: '이스트엔드' } };

describe('문자 렌더 = 진입 사건 값을 {{ event.* }} 로 채운다', () => {
  it('상품명 · 상품 주소', async () => {
    const r = await renderJourneySmsMessage({
      companyId: 'co', createdBy: null, template: '보셨던 {{ event.product_name }} 다시 들어왔어요 {{ event.product_url }}', subject: '',
      channel: 'sms', isAd: true, customer: { id: 'c1' }, shared, predictionsPreloaded: true,
      eventProps: { product_name: '울 코트', product_url: 'https://eastend.cafe24.com/product/detail.html?product_no=7' },
    });
    expect(r.message).toContain('보셨던 울 코트 다시 들어왔어요 https://eastend.cafe24.com/product/detail.html?product_no=7');
  });
});

describe('켜기 전 판정 = {{ event.* }} 은 사건 커서 여정에서만', () => {
  const ctx = (eventJourney: boolean) => ({ knownVarNames: new Set<string>(), cartJourney: false, eventJourney });
  it('사건 여정 = 통과 · 아님 = EVENT_VARIABLE', () => {
    const body = ['{{ event.product_name }} 다시 들어왔어요'];
    expect(journeyCopyIssue({ bodies: body, subjects: [''] }, ctx(true))).toBeNull();
    expect(journeyCopyIssue({ bodies: body, subjects: [''] }, ctx(false))?.code).toBe('EVENT_VARIABLE');
  });
  it('회사 값 = 관심 재입고 · 환불 완료 = 사건 여정 · 직접(custom) = 아님', async () => {
    expect((await journeyCopyContext('co', 'custom_restock_interest', ['x'])).eventJourney).toBe(true);
    expect((await journeyCopyContext('co', 'custom_order_refunded', ['x'])).eventJourney).toBe(true);
    expect((await journeyCopyContext('co', 'custom', ['x'])).eventJourney).toBe(false);
  });
});
