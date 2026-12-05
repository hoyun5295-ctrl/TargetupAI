/**
 * C178 빠른 시작 「카페24 주문 알림 세트」 계약 시험(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-12 · D4 · C21)
 *
 * 기대값 출처 = 설계서 §5-12: 여섯 여정을 꺼진 채로 — 가입 확인(가입 · 알림톡) · 입금 안내(입금 대기 · 알림톡) · 결제 완료(결제 완료 · 알림톡)
 *   · 교환 절차 안내(반품 신청 · 알림톡) · 환불 재구매(환불 완료 · 7일 대기 · 문자) · 관심 고객 재입고(관심 재입고 · 문자) · 카페24 미연동 = 잠금.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const q = vi.fn();
vi.mock('../../config/database', () => ({ query: (...a: any[]) => q(...a) }));
const create = vi.fn(async (..._a: any[]) => ({ journeyId: `j${create.mock.calls.length}` }));
vi.mock('../journey-builder', () => ({ createJourneyFromTemplate: (...a: any[]) => create(...a) }));
let FACTS: any = { hasCafe24Mall: true };
vi.mock('../company-data-profile', () => ({ getCompanyJourneyFacts: async () => FACTS }));
let ACCEPT = true;
vi.mock('../journey-trigger-db', async () => ({ ...(await vi.importActual<any>('../journey-trigger-db')), dbAcceptsTriggerEvent: async () => ACCEPT }));
vi.mock('../journey-draft-save', () => ({ listJourneyCallbackNumbers: async () => [{ phone: '0212345678', is_default: true }], defaultCallbackOf: () => '0212345678' }));

import { createCafe24OrderSet, CAFE24_ORDER_SET } from '../journey-cafe24-set';
import { CAFE24_MALL_LOCK_REASON, perEventShapeIssue, reentryFloorDays } from '../journey-trigger-capability';
import { journeyCopyIssue } from '../send-placeholder-gate';
import { JourneyMigrationPendingError } from '../journey-trigger-db';

let HAVE: any[] = [];
beforeEach(() => {
  q.mockReset(); create.mockClear(); FACTS = { hasCafe24Mall: true }; ACCEPT = true; HAVE = [];
  q.mockImplementation(async (sql: string) => (/FROM journeys/.test(sql) ? { rows: HAVE } : { rows: [] }));
});

describe('C21 잠금 · DB 준비 전', () => {
  it('카페24 연동 없음 = 트리거 잠금과 같은 사유 · 만들기 0', async () => {
    FACTS = { hasCafe24Mall: false };
    await expect(createCafe24OrderSet('co', 'u')).rejects.toThrow(CAFE24_MALL_LOCK_REASON);
    expect(create).not.toHaveBeenCalled();
  });
  it('시작 사건 목록이 새 트리거를 받기 전 = 503 오류 · 만들기 0', async () => {
    ACCEPT = false;
    await expect(createCafe24OrderSet('co', 'u')).rejects.toBeInstanceOf(JourneyMigrationPendingError);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('여섯 여정 = 설계서 §5-12 그대로 · 같은 이름은 건너뜀', () => {
  it('트리거 · 칸 · 대기 · 광고', async () => {
    const r = await createCafe24OrderSet('co', 'u');
    expect(r.created).toHaveLength(6);
    const by = Object.fromEntries(create.mock.calls.map((c) => [c[0].triggerEvent, c[0]]));
    expect(Object.keys(by).sort()).toEqual(['custom_member_joined', 'custom_order_deposit_pending', 'custom_order_paid', 'custom_order_refunded', 'custom_order_return_requested', 'custom_restock_interest']);   // ★ D6 가입 확인 = 카페24 가입 즉시
    for (const t of ['custom_member_joined', 'custom_order_deposit_pending', 'custom_order_paid', 'custom_order_return_requested']) {
      expect(by[t].steps).toHaveLength(1);
      expect(by[t].steps[0]).toMatchObject({ channel: 'kakao', delayHours: 0, isAd: false });
      expect(by[t].steps[0].alimtalkTemplateCode).toBeUndefined();   // 카카오 승인 전 = 켜기 관문이 템플릿을 고를 때까지 막음
    }
    expect(by.custom_order_refunded.steps[0]).toMatchObject({ channel: 'lms', delayHours: 168, isAd: true });
    expect(by.custom_restock_interest.steps[0]).toMatchObject({ channel: 'lms', delayHours: 0, isAd: true });
    expect(create.mock.calls.every((c) => c[0].callbackNumber === '0212345678' && c[0].allowReentry === true)).toBe(true);
  });
  it('이미 있는 같은 이름 · 같은 시작 사건 = 건너뜀(두 번 눌러도 여섯)', async () => {
    HAVE = [{ name: '카페24 입금 안내', trigger_event: 'custom_order_deposit_pending' }, { name: '카페24 입금 안내', trigger_event: 'custom' }];
    const r = await createCafe24OrderSet('co', 'u');
    expect(r.skipped).toEqual(['deposit']);
    expect(r.created).toHaveLength(5);
  });
});

describe('초안이 켜기 관문과 맞는다', () => {
  it('주문마다 셋 = 즉시 한 칸(모양 관문 통과)', () => {
    for (const it of CAFE24_ORDER_SET) {
      expect(perEventShapeIssue(it.triggerEvent, [{ type: 'message', delay: it.delayHours, delayMode: 'relative' }]), it.key).toBeNull();
    }
  });
  it('환불 재구매 = 재진입 최솟값 7일(설계서 §5-4 「7일 안 광고 한 통」 · 대기 중 같은 고객 다른 환불 빼기 = 실 PG C12) · 주문 안내 · 관심 재입고 = 0', () => {
    expect(reentryFloorDays('custom_order_refunded')).toBe(7);
    for (const t of ['custom_order_paid', 'custom_order_deposit_pending', 'custom_order_return_requested', 'custom_restock_interest', 'custom_member_joined']) expect(reentryFloorDays(t), t).toBe(0);
  });
  it('문자 둘 = 환불 재구매는 채울 자리(고칠 때까지 막음) · 관심 재입고는 사건 값만(사건 여정에서 통과)', () => {
    const ctx = { knownVarNames: new Set(['고객명']), cartJourney: false, eventJourney: true };
    const text = (k: string) => CAFE24_ORDER_SET.find((x) => x.key === k)!;
    expect(journeyCopyIssue({ bodies: [text('refunded').message], subjects: [text('refunded').subject!] }, ctx)?.code).toBe('PLACEHOLDER_UNEDITED');
    expect(journeyCopyIssue({ bodies: [text('restock_interest').message], subjects: [text('restock_interest').subject!] }, ctx)).toBeNull();
  });
});
