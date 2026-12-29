/**
 * C178 「주문마다」 진입 · 트리거 계약 계약 시험(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-4 · §5-6-2 · §8 C9 · C11 · C12)
 *
 * 기대값 출처 = 설계서 §5-6-2 판정 문장(보류는 그 고객에만 · 커서 = 첫 보류 사건 바로 앞 행 · 첫 보류가 첫 행이면 커서 그대로 · opts 없음 = 지금 동작).
 */
import { describe, it, expect } from 'vitest';
import { planCdpCursorBatch, resolveCdpCursorEventName, classifyJourneyTrigger, applyPurchaseBasis } from '../journey-cdp-cursor';
import { getTriggerContract, TRIGGER_CONTRACTS, perEventShapeIssue } from '../journey-trigger-capability';

const winEnd = new Date('2026-12-05T10:00:00Z');
const row = (customerId: string, eventId: string, created: string, properties?: any) => ({
  customerId, eventId, createdAt: new Date(created), occurredAt: new Date(created), createdAtRaw: created, properties,
});
const A1 = row('A', 'a1', '2026-12-05T01:00:00Z', { order_id: 'A1' });
const A2 = row('A', 'a2', '2026-12-05T01:01:00Z', { order_id: 'A2' });
const B1 = row('B', 'b1', '2026-12-05T01:02:00Z', { order_id: 'B1' });
const CUR = { at: '2026-12-05T00:00:00Z', eventId: 'prev' };

describe('C11 한 배치 같은 고객 주문 둘 = 그 고객만 보류 · 다른 고객은 진입', () => {
  it('A1 · A2 · B1 → 이번 회차 A1 · B1 · 커서 = A1(첫 보류 A2 바로 앞)', () => {
    const r = planCdpCursorBatch([A1, A2, B1], 1000, winEnd, 'created_at', { perEvent: true, held: new Set(), currentCursor: CUR });
    expect(r.ids).toEqual(['A', 'B']);
    expect(r.eventIdByCustomer).toEqual({ A: 'a1', B: 'b1' });
    expect(r.propertiesByCustomer).toEqual({ A: { order_id: 'A1' }, B: { order_id: 'B1' } });
    expect(r.newCursor).toEqual({ at: A1.createdAtRaw, eventId: 'a1' });
  });
  it('열린 실행이 있는 고객 C 의 사건이 첫 행 = 커서 그대로 · 뒤 고객 D 는 이번 회차 진입', () => {
    const C1 = row('C', 'c1', '2026-12-05T01:00:00Z');
    const D1 = row('D', 'd1', '2026-12-05T01:01:00Z');
    const r = planCdpCursorBatch([C1, D1], 1000, winEnd, 'created_at', { perEvent: true, held: new Set(['C']), currentCursor: CUR });
    expect(r.ids).toEqual(['D']);
    expect(r.newCursor).toEqual(CUR);
  });
  it('보류된 고객의 뒤 사건도 모두 보류 · 보류가 없으면 마지막 행까지', () => {
    const A3 = row('A', 'a3', '2026-12-05T01:03:00Z');
    const r = planCdpCursorBatch([A1, A2, B1, A3], 1000, winEnd, 'created_at', { perEvent: true, held: new Set(), currentCursor: CUR });
    expect(r.ids).toEqual(['A', 'B']);
    expect(r.newCursor.eventId).toBe('a1');
    const free = planCdpCursorBatch([A1, B1], 1000, winEnd, 'created_at', { perEvent: true, held: new Set(), currentCursor: CUR });
    expect(free.newCursor).toEqual({ at: B1.createdAtRaw, eventId: 'b1' });
  });
  it('opts 없음 = 지금 동작(고객당 첫 사건 · 마지막 행까지 전진)', () => {
    const r = planCdpCursorBatch([A1, A2, B1], 1000, winEnd, 'created_at');
    expect(r.ids).toEqual(['A', 'B']);
    expect(r.newCursor).toEqual({ at: B1.createdAtRaw, eventId: 'b1' });
  });
});

describe('C9 트리거 다섯 = 커서 · 계약', () => {
  const FIVE = ['custom_order_paid', 'custom_order_deposit_pending', 'custom_order_return_requested', 'custom_order_refunded', 'custom_restock_interest'];
  it('다섯 모두 사건 커서(사건 이름 = 시작 사건) · 사건형 · 재진입 필수 · 즉시 발송 · 재진입 최솟값 = 환불 재구매만 7일(설계서 §5-4 「7일 안 광고 한 통」 · 실 PG C12)', () => {
    for (const ev of FIVE) {
      expect(resolveCdpCursorEventName(ev), ev).toBe(ev);
      expect(classifyJourneyTrigger(ev), ev).toBe('event_cursor');
      const c = getTriggerContract(ev)!;
      expect(c, ev).toBeTruthy();
      expect(c).toMatchObject({ cls: 'event', implemented: true, reentryRequired: true, cooldownMinDays: ev === 'custom_order_refunded' ? 7 : 0, sendTiming: 'immediate' });
    }
  });
  it('「사건마다」 = 결제 완료 · 입금 대기 · 반품 신청 + 가입 즉시(★Codex D6 1R #1) · 입금 대기만 결제 · 취소로 무효', () => {
    expect(TRIGGER_CONTRACTS.filter((c) => c.perEvent).map((c) => c.event).sort()).toEqual(['custom_member_joined', 'custom_order_deposit_pending', 'custom_order_paid', 'custom_order_return_requested', 'custom_order_shipped']);   // ★ 1229 C217 배송 시작
    expect(TRIGGER_CONTRACTS.filter((c) => c.supersededBy).map((c) => [c.event, c.supersededBy])).toEqual([['custom_order_deposit_pending', ['custom_order_paid', 'custom_order_cancelled']]]);
  });
  it('화면 key = paid · deposit · return_request · refunded · restock_interest', () => {
    expect(FIVE.map((ev) => getTriggerContract(ev)!.key)).toEqual(['paid', 'deposit', 'return_request', 'refunded', 'restock_interest']);
  });
});

describe('C22 「주문마다」 여정 모양 = 발생 즉시 알림 칸 하나(대기 · 다음 칸 · 지연 = 켜기 거절)', () => {
  const msg = (o: any = {}) => ({ order: 1, type: 'message', delay: 0, delayMode: 'relative', ...o });
  it('결제 완료 · 입금 대기 · 반품 신청 = 즉시 칸 하나만 통과 · 끝 칸은 있어도 된다', () => {
    for (const ev of ['custom_order_paid', 'custom_order_deposit_pending', 'custom_order_return_requested', 'custom_member_joined']) {
      expect(perEventShapeIssue(ev, [msg()]), ev).toBeNull();
      expect(perEventShapeIssue(ev, [msg(), { order: 2, type: 'end', delay: 0 }]), ev).toBeNull();
      expect(perEventShapeIssue(ev, [{ order: 1, type: 'wait', delay: 24 }, msg({ order: 2 })]), ev).toBeTruthy();
      expect(perEventShapeIssue(ev, [msg(), msg({ order: 2 })]), ev).toBeTruthy();
      expect(perEventShapeIssue(ev, [msg({ delay: 2 })]), ev).toBeTruthy();
      expect(perEventShapeIssue(ev, [msg({ delayMode: 'specific_hour', targetHourKst: 10 })]), ev).toBeTruthy();
      expect(perEventShapeIssue(ev, [{ order: 1, type: 'condition', delay: 0 }, msg({ order: 2 })]), ev).toBeTruthy();
    }
  });
  it('그 밖 트리거 = 검사 안 함(환불 재구매 7일 대기 · 기존 여정 그대로)', () => {
    expect(perEventShapeIssue('custom_order_refunded', [{ order: 1, type: 'wait', delay: 168 }, msg({ order: 2 })])).toBeNull();
    expect(perEventShapeIssue('cdp.purchase', [msg({ delay: 24 }), msg({ order: 2 })])).toBeNull();
  });
});

describe('C20 첫 구매 판정 기준 행 = 그 고객 배치 행 중 가장 이른 발생 행 · 진입 값도 그 행(설계서 §5-11)', () => {
  const ev = (id: string, occurred: string, created: string, props: any, day: string) => ({
    customerId: 'A', eventId: id, createdAt: new Date(created), occurredAt: new Date(occurred), createdAtRaw: created, properties: props, entryDay: day,
  });
  it('T(먼저 발생) · F(나중 발생) · 도착은 F 먼저 = 기준 T · 이전 구매 표시 없음 · 진입 사건 id · 속성 · 날짜 = T', () => {
    const F = ev('f1', '2026-12-05T03:00:00Z', '2026-12-05T03:01:00Z', { order_id: 'O2', first_order: 'F' }, '2026-12-05');
    const T = ev('t1', '2026-12-04T10:00:00Z', '2026-12-05T03:02:00Z', { order_id: 'O1', first_order: 'T' }, '2026-12-04');
    const batch = planCdpCursorBatch([F, T], 1000, winEnd, 'created_at');
    expect(batch.eventIdByCustomer!.A).toBe('f1');   // 플래너 = 첫 등장 행(지금 동작)
    const basis = applyPurchaseBasis(batch, [F, T]);
    expect(batch.eventIdByCustomer!.A).toBe('t1');
    expect(batch.propertiesByCustomer.A).toEqual({ order_id: 'O1', first_order: 'T' });
    expect(batch.dayByCustomer!.A).toBe('2026-12-04');
    expect(basis.firstOrderF.has('A')).toBe(false);
    expect(new Date(basis.enteredAt.get('A')!).toISOString()).toBe('2026-12-04T10:00:00.000Z');
  });
  it('카페24 first_order F 한 건 = 이전 구매 있음 표시 · 칸 없음(다른 몰 · 매장) = 표시 없음', () => {
    const F = ev('f1', '2026-12-05T03:00:00Z', '2026-12-05T03:01:00Z', { order_id: 'O2', first_order: 'F' }, '2026-12-05');
    expect(applyPurchaseBasis(planCdpCursorBatch([F], 1000, winEnd), [F]).firstOrderF.has('A')).toBe(true);
    const plain = ev('p1', '2026-12-05T03:00:00Z', '2026-12-05T03:01:00Z', { order_no: 'X' }, '2026-12-05');
    expect(applyPurchaseBasis(planCdpCursorBatch([plain], 1000, winEnd), [plain]).firstOrderF.size).toBe(0);
  });
});
