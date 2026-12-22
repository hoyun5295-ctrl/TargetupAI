// replaces: none
/**
 * 사라진 숫자 — 대행 다듬기 루프의 검사(C164 · ★ 2026-11-26 · ★ 2026-12-22 C202 확인 판 부분은 없앴다 → spam-fix-1222.test.ts)
 */
import { describe, it, expect } from 'vitest';
import { findLostNumbers } from '../copy-benefit-detector';
import { checkRefined } from '../agency-send-refine';

describe('findLostNumbers — 사라진 숫자(설계서 §6-2 ⑤)', () => {
  it('혜택 줄을 지우면 그 숫자가 사라진 것으로 나온다', () => {
    expect(findLostNumbers('겨울 행사\n전 품목 35% OFF\n매장에서 만나요', '겨울 행사\n매장에서 만나요')).toEqual(['35']);
  });

  it('이번 달 「N월」도 예외가 아니다(새 숫자 판정과 다르다)', () => {
    expect(findLostNumbers('11월 회원 한정 5천원 할인', '회원 한정 5천원 할인')).toEqual(['11']);
    expect(findLostNumbers('1월 회원 한정', '회원 한정')).toEqual(['1']);
    expect(findLostNumbers('12월 회원 한정', '회원 한정')).toEqual(['12']);
  });

  it('같은 숫자가 두 번 나왔으면 두 번 남아야 한다', () => {
    expect(findLostNumbers('A 상품 20% 할인, B 상품 20% 할인', 'A, B 상품 20% 할인')).toEqual(['20']);
    expect(findLostNumbers('A 상품 20% 할인, B 상품 20% 할인', 'B 상품 20% 할인이고 A 상품도 20% 할인')).toEqual([]);
  });

  it('표기만 바뀐 값은 같은 값이다', () => {
    expect(findLostNumbers('전 품목 35% 할인', '전 품목 35퍼센트 할인')).toEqual([]);
    expect(findLostNumbers('1만원 쿠폰', '10,000원 쿠폰')).toEqual([]);
  });

  it('숫자가 늘어난 것은 여기서 보지 않는다(새 숫자 판정의 몫)', () => {
    expect(findLostNumbers('20% 할인', '20% 할인, 3일 한정')).toEqual([]);
  });

  it('변수 칸 안의 숫자는 세지 않는다', () => {
    expect(findLostNumbers('%등급2% 고객님 10% 할인', '%등급2% 고객님께 10% 할인')).toEqual([]);
    expect(findLostNumbers('%등급2% 고객님 10% 할인', '고객님께 10% 할인')).toEqual([]);
  });
});

describe('checkRefined ⑤ 사라진 숫자', () => {
  it('혜택 숫자 · 이번 달 조건을 지운 다듬기는 버린다', () => {
    expect(checkRefined('겨울 행사\n전 품목 35% OFF', '겨울 행사\n전 품목 세일')).toEqual({ ok: false, reason: 'number-lost:35' });
    expect(checkRefined('11월 회원 한정 행사', '회원 한정 행사')).toEqual({ ok: false, reason: 'number-lost:11' });
  });

  it('표기만 바뀐 숫자는 통과', () => {
    expect(checkRefined('겨울 행사\n전 품목 35% OFF', '겨울 행사\n전 품목 35퍼센트 OFF')).toEqual({ ok: true });
  });
});
