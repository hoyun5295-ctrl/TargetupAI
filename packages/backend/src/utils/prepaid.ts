// utils/prepaid.ts
// ★ 메시징 컨트롤타워 — 선불 잔액 관리의 유일한 진입점
// 포인트 차감/환불은 이 모듈을 통해서만 수행한다.
// 하드코딩 금지. DB 기반 단가 조회.

import { isDemoCompany } from './demo-company';   // ★ 2026-10-09 시연 회사 = 차감 0(설계서 docs/2026-10-09-demo-company-design.md §4)
import type { PoolClient } from 'pg';
import pool, { query } from '../config/database';
import { buildDeductDescription, type AlimtalkSettleUnits, type KakaoSettleLabel } from './deduct-reference';
// ★ 2026-07-26 단가의 부가세 기준(`companies.unit_price_basis`)을 해석하는 유일한 경로.
//   선불 잔액은 고객이 입금한 현금이라 **부가세 포함가**로 깎아야 한다.
//   전환 전 회사는 저장값이 곧 포함가라 이 배선으로 차감액이 바뀌지 않는다.
import { resolveChargeUnitPrice, resolveChargeUnitPriceDetailed, resolveBrandAudience, type BrandPricingInput } from './unit-price';
import { sendSystemAlert, queuePassFailures, flushPassAlerts } from './system-alert';
import { parseDeductDescription, parseFreeCount, ledgerMessageTypeSql } from './deduct-reference';
// ★ 2026-08-05 요금제 무료 메시징 — 소진 길목은 이 파일 하나다(설계 §5-1).
//   호출부 11곳에 흩뿌리면 "발송 5경로 부분 패치"가 그대로 재발한다.
import { isFreeMessagingEligible, consumeFreeQuota, recordFreeAttempt, readFreeMessagingStatus } from './free-messaging';
import { kstDateString } from './journey-step-campaign';   // ★ C129(D10) 단계 캠페인을 고를 때와 같은 시계

/**
 * 이 (유형 × 참조)에 실제로 **차감된 총액과 건수**, 그리고 그 둘로 되살린 **정산 단가**.
 * (★ 2026-07-26 — 환불·회수는 "지금 단가"가 아니라 "차감 당시 단가"로 계산해야 한다.)
 *
 * 왜: `차감 = 성공 + 순환불`이 성립하려면 실패 1건을 되돌리는 금액이 그 1건을 깎은 금액과 같아야 한다.
 *   현재 단가를 곱하면 단가가 바뀐 순간 그 차이만큼 회계가 어긋난다 — 전 업체 단가를 재입력하는
 *   지금은 확실히 발동한다(선불 38사).
 *
 * 되읽을 수 없는 옛 행이 하나라도 섞이면 건수를 신뢰할 수 없으므로 `unitPrice = null`로 돌려주고,
 * 호출부가 현재 단가로 폴백한다(기존 동작). 총액은 어느 경우든 정확하다.
 */
export interface DeductLedger {
  totalDeducted: number;
  deductedCount: number;
  /**
   * ★ 2026-08-05 요금제 무료 제공으로 덮인 건수. 정산 축은 `차감`이 아니라 **`부담 = 차감 + 무료`**다
   * (설계 §5-1-B). 무료가 없던 옛 행은 0이라 부담 = 차감 = 종전 계산과 완전히 같다.
   */
  freeCount: number;
  /** 되살린 정산 단가. `null` = 되읽기 실패(호출부는 **정산하지 않고 멈춘다**) */
  unitPrice: number | null;
  /** 차감 원장은 있는데 설명을 되읽지 못했다 — 추측으로 돈을 움직이면 안 되는 상태 */
  unresolved: boolean;
}

async function loadDeductLedger(
  db: any, companyId: string, referenceType: string, referenceId: string, messageType: string,
): Promise<DeductLedger> {
  const rows = await db.query(
    `SELECT amount, description FROM balance_transactions
      WHERE company_id = $1 AND type = 'deduct' AND reference_type = $4 AND reference_id = $2
        AND ${ledgerMessageTypeSql(messageType, '$3')}`,
    [companyId, referenceId, messageType, referenceType]
  );
  let totalDeducted = 0;
  let deductedCount = 0;
  let freeCount = 0;
  let allParsed = rows.rows.length > 0;
  for (const r of rows.rows as any[]) {
    const amount = Number(r.amount) || 0;
    totalDeducted += amount;
    freeCount += parseFreeCount(r.description);
    // ★ 2026-08-05 금액 0 행 = 전량 무료라 **차감 자체가 없었던** 행이다. 단가 역산에 기여할 것이 없으므로
    //   파싱 대상에서 뺀다. 빼지 않으면 그 행의 문구에 `발송 차감`이 없어 `allParsed`가 거짓이 되고,
    //   같은 (유형, 참조)에 유료 행이 하나라도 있으면 **정산이 통째로 멈춘다**
    //   — 여정은 같은 `journey_id`로 건당 차감 행을 계속 쌓으므로 실제로 섞인다.
    if (amount === 0) continue;
    const parsed = parseDeductDescription(r.description);
    if (parsed) deductedCount += parsed.count;
    else allParsed = false;
  }
  totalDeducted = Math.round(totalDeducted * 100) / 100;
  const unitPrice = allParsed && deductedCount > 0
    ? Math.round((totalDeducted / deductedCount) * 100) / 100
    : null;
  // 차감이 있는데 단가를 못 되살렸다 = 위험 상태. 현재 단가로 폴백하면 단가가 바뀐 뒤엔 틀린 금액이 나간다.
  return { totalDeducted, deductedCount, freeCount, unitPrice, unresolved: totalDeducted > 0 && unitPrice === null };
}

/**
 * ★ 2026-12-22 C201 D1-2 — 이 캠페인 · 유형에 그 원인으로 이미 나간 환불이 몇 건 몫인가(금액 ÷ 차감 당시 단가).
 * 차감 원장을 되읽지 못하면 던진다(추측으로 적재 수 · 돈을 움직이지 않는다 · 호출측 의무가 남아 다시 온다).
 */
export async function refundedCountByKey(companyId: string, messageType: string, campaignId: string, refundKey: string): Promise<number> {
  const r = await query(
    `SELECT COALESCE(SUM(amount), 0) AS amt FROM balance_transactions
      WHERE company_id = $1 AND type = 'refund' AND reference_type = 'campaign' AND reference_id = $2 AND refund_key = $4
        AND ${ledgerMessageTypeSql(messageType, '$3')}`,
    [companyId, campaignId, messageType, refundKey],
  );
  const amount = Number(r.rows[0]?.amt) || 0;
  if (amount <= 0) return 0;
  const { unitPrice } = await loadDeductLedger({ query }, companyId, 'campaign', campaignId, messageType);
  if (!unitPrice || unitPrice <= 0) throw new Error(`차감 단가를 되읽지 못했습니다 campaign=${campaignId} ${messageType}`);
  return Math.round(amount / unitPrice);
}

/**
 * 되읽기 실패를 드러낸다. (★ 2026-07-26 Codex #6 — 현재 단가 폴백 폐기)
 *
 * 정산을 멈추는 쪽이 안전한 이유: 환불 함수는 idempotent하고 sweeper가 30초마다 다시 부르므로,
 * 원인을 고치면 **다음 사이클에 자동으로 밀린 환불이 나간다.** 반대로 틀린 금액이 한 번 나가면
 * 되돌리는 경로(reverse)를 또 태워야 한다.
 */
/**
 * 테스트 발송 차감을 돌려주지 못함 = 수동 환불 대상(캠페인 레코드가 없어 의무 기록 · 자동 재시도가 없다 · 경보가 유일한 흔적).
 * ★ 2026-11-02 설계 §17-4 B1 — 요청 참조:종류마다 한 항목(옛: 회사 · 종류 키 6시간 = 그 안의 다른 요청 환불 실패가 버려졌다) ·
 *   응답 전에 원장에 넣고(못 쓰면 메모리 대기) 보내기는 기다리지 않는다.
 */
export async function reportTestRefundMiss(o: { companyId: string; ref: string; type: string; count: number; kind: string }): Promise<void> {
  const spec = {
    pass: 'test-refund-miss',
    title: '테스트 발송 차감을 돌려주지 못했습니다(캠페인 기록이 없어 자동으로 다시 시도하지 않습니다).',
    action: '서버 로그 [테스트발송] 줄의 회사 · 종류 · 건수로 수동 환불해 주세요.',
    failures: [{ companyId: o.companyId, key: `${o.ref}:${o.type}`, error: `${o.kind} · ${o.type} ${o.count}건` }],
  };
  await queuePassFailures(spec).catch(() => undefined);
  void flushPassAlerts(spec.pass).catch(() => undefined);
}

async function warnUnresolvedLedger(companyId: string, referenceId: string, messageType: string, where: string) {
  const msg = `[선불정산중단] ${where}: 차감 원장 설명을 되읽지 못해 정산을 멈췄다. company=${companyId} ref=${referenceId} ${messageType}`;
  console.error(msg);
  await sendSystemAlert({
    companyId: companyId,
    dedupKey: `prepaid-ledger-unresolved:${referenceId}:${messageType}`,
    message: `선불 정산 중단 — 차감 원장 설명을 되읽지 못했습니다(환불/회수 보류). company=${companyId} ref=${referenceId} ${messageType}`,
  }).catch(() => { /* 경보 실패가 정산을 막지는 않는다 */ });
}

/**
 * ★ 2026-09-26 한줄로 V2 F01·F04 — 알림톡 결과별 정산 단가(차감 잠금 행에서 읽는다).
 * 셋 중 하나라도 미설정·미지 유형이면 `null` — 차감 행에 싣지 않고, 정산은 결과별 차액 없이 종전(차감 단가)대로 간다.
 * 미설정 단가를 0원으로 보면 그 결과의 차액이 차감 단가 전부가 되어 **공짜 발송**이 된다. 발송 자체는 막지 않는다(종전 동작).
 */
function resolveAlimtalkSettleUnits(companyRow: any, companyId: string): AlimtalkSettleUnits | null {
  const kakao = resolveChargeUnitPriceDetailed(companyRow, 'KAKAO');
  const sms = resolveChargeUnitPriceDetailed(companyRow, 'SMS');
  const lms = resolveChargeUnitPriceDetailed(companyRow, 'LMS');
  if ([kakao, sms, lms].some((r) => r.unset || r.unknownType)) {
    console.warn(`[선불차감] company=${companyId} 알림톡 결과별 단가 미설정(알림톡·SMS·LMS 중) — 결과별 정산 없이 차감 단가로 정산한다`);
    return null;
  }
  return { KAKAO: kakao.price, SMS: sms.price, LMS: lms.price };
}

/**
 * ★ 2026-11-11 C129(D10 · R1) — 카카오 시도(알림톡 · 브랜드) + 고른 문자 대체의 차감 꼴 한 곳(순수).
 *   차감 단가 = max(카카오, 고른 대체) · 결과별 단가 = 카카오 성공 · 고른 대체 유형은 그 단가 · 고르지 않은 유형 칸은 차감 단가(그 결과는 차액 0).
 */
export function resolveFallbackCharge(kakaoPrice: number, fbType: 'SMS' | 'LMS', fbPrice: number): { unitPrice: number; settleUnits: AlimtalkSettleUnits } {
  const unitPrice = Math.max(kakaoPrice, fbPrice);
  return { unitPrice, settleUnits: { KAKAO: kakaoPrice, SMS: fbType === 'SMS' ? fbPrice : unitPrice, LMS: fbType === 'LMS' ? fbPrice : unitPrice } };
}

/** 여정 알림톡 칸의 차감 꼴 — 미설정(유형 이름) 또는 차감 단가 · 결과별 단가(대체 없음 = null) · 꼴 글자 */
export type KakaoCharge =
  | { unset: 'KAKAO' | 'SMS' | 'LMS' }
  | { unset: null; unitPrice: number; settleUnits: AlimtalkSettleUnits | null; shape: string };

/**
 * ★ 2026-11-11 C129(D10) — 여정 알림톡 칸의 차감 꼴. **실행기(잠금 없이 읽은 회사 행)와 prepaidDeduct(잠근 회사 행)가 같은 함수**로 낸다.
 *   shape = 차감 단가와 결과별 단가 전부를 적은 글자 → 대체 유형이든 회사 단가든 하나라도 바뀌면 다른 글자(단계 캠페인을 가르고 · 차감이 확인한다).
 */
export function resolveKakaoCharge(companyRow: any, fallback: 'SMS' | 'LMS' | null): KakaoCharge {
  const kakao = resolveChargeUnitPriceDetailed(companyRow, 'KAKAO');
  if (kakao.unset) return { unset: 'KAKAO' };
  if (!fallback) return { unset: null, unitPrice: kakao.price, settleUnits: null, shape: `KAKAO|N|${kakao.price}|-` };
  const fb = resolveChargeUnitPriceDetailed(companyRow, fallback);
  if (fb.unset || fb.unknownType) return { unset: fallback };
  const fc = resolveFallbackCharge(kakao.price, fallback, fb.price);
  return { unset: null, ...fc, shape: `KAKAO|${fallback}|${fc.unitPrice}|${fc.settleUnits.KAKAO}/${fc.settleUnits.SMS}/${fc.settleUnits.LMS}` };
}

/** 원장 열쇠(과금 방식 · 차감 꼴 · 발송 날)가 준비 때와 달라 차감하지 않았다 — 호출부는 멈추지 않고 다음 회차에 새로 읽는다 */
const KAKAO_CHARGE_CHANGED = '과금 방식 · 단가 · 발송 날이 방금 바뀌어 이번 회차는 차감하지 않았습니다(다음 회차에 다시)';

/**
 * ★ 2026-12-14 C187(설계서 docs/2026-12-14-c187-agency-dispatch-reject-reason-design.md §3 D4) — 선불 차감 금액 식(유일한 주인).
 *   prepaidDeduct 와 대행 승인 요청의 잔액 줄이 같은 식 = 같은 소수 둘째 자리(원 단위로 셈하면 차감은 되는데 「부족」이라 쓰는 잔액이 생긴다 · 설계 1R #3).
 */
export function prepaidChargeAmount(unitPrice: number, chargeCount: number): number {
  return Math.round(unitPrice * chargeCount * 100) / 100; // 부동소수점 보정
}

/**
 * ★ C187 — 발송 전 비용 추정 재료(읽기 전용 · 잠금 없음). 옛 campaign-split.ts estimateSplitCost 의 조회를 옮겼다(같은 SELECT + MMS 단가 칸 · 같은 단가 함수 · 같은 무료 잔량).
 *   무료 잔량을 읽지 못하면 0 으로 셈하고(= 비용을 크게 셈 · 나눠 보내기 옛 그대로) freeUnknown 으로 알린다(대행 잔액 줄은 싣지 않는다 · 구현 1R #2).
 *   단가 미설정이면 unset(나눠 보내기는 막고 · 대행 잔액 줄은 싣지 않는다).
 *   금액은 부르는 쪽이 정한다 — 대행 = prepaidChargeAmount(차감과 같은 금액) · 나눠 보내기 = 지금 식(원 단위).
 */
export async function estimatePrepaidSendCost(companyId: string, msgType: string, count: number): Promise<{
  prepaid: boolean; balance: number; unitPrice: number; chargeCount: number; unset: boolean; freeUnknown: boolean;
}> {
  const co = await query(
    `SELECT billing_type, balance, unit_price_basis, cost_per_sms, cost_per_lms, cost_per_mms FROM companies WHERE id = $1::uuid`, [companyId]);
  const row = co.rows[0] || {};
  const price = resolveChargeUnitPriceDetailed(row, msgType);
  const prepaid = row.billing_type === 'prepaid';
  let free = 0;
  let freeUnknown = false;
  if (prepaid && !price.unset && isFreeMessagingEligible(msgType, 'campaign')) {
    free = await readFreeMessagingStatus(companyId)
      .then((s) => Number(s.lines.find((l) => String(l.type) === msgType)?.remaining) || 0)
      .catch(() => { freeUnknown = true; return 0; });
  }
  return { prepaid, balance: Number(row.balance) || 0, unitPrice: price.price, chargeCount: Math.max(0, count - free), unset: !!price.unset, freeUnknown };
}

/**
 * 선불 차감
 * @param createdBy - ★ D98: 차감 실행 사용자 ID (user_id 기반 사용금액 격리용)
 * @param referenceType - ★ 2026-07-07: 차감 유형(campaign/test/spam/journey/brand). 기본 'campaign'(하위호환).
 *   차감이력에서 스팸/테스트 차감이 일반 발송으로 위장되던 결함 수정 — 차감↔환불은 (reference_type,reference_id)
 *   쌍으로 매칭되므로 짝이 되는 prepaidRefund 호출도 같은 referenceType을 넘겨야 한다.
 *
 * ★ 2026-08-05 요금제 무료 메시징 — `count`건 중 당월 무료 잔량으로 덮인 만큼은 **차감하지 않는다**.
 *   소진 판정·기록이 이 함수 안에서 끝나므로 호출부 11곳은 한 줄도 바뀌지 않는다(설계 §5-1).
 *   반환의 `freeUsed`는 정보용이고, 기존 소비처는 이 필드를 읽지 않아도 동작이 같다.
 */
export async function prepaidDeduct(
  companyId: string, count: number, messageType: string, referenceId: string, createdBy?: string,
  referenceType: string = 'campaign',
  // ★ 2026-09-13 브랜드메시지 대상(친구·비친구)·형태. BRAND일 때만 단가에 쓰인다.
  //   원장 키(message_type)는 그대로 BRAND 하나다 — 환불·sweeper·취소가 이 키로 묶여 있고,
  //   환불 단가는 차감 설명의 "건당 X원"을 되읽으므로 여기서 고른 단가를 그대로 따라간다.
  //   안 넘기면 비친구로 해석된다(싸게 깎이지 않는 쪽).
  brand?: BrandPricingInput | null,
  // ★ 2026-09-26 한줄로 V2 F01·F04 — 알림톡 발송이면 차감 행에 **이 순간의 결과별 정산 단가**(알림톡·SMS·LMS)를 싣는다.
  //   차감은 대체 문자까지 덮는 문자 단가로 하고, 정산(mysql-refund-sweeper)이 결과별 차액을 이 단가로 돌려준다.
  //   세 단가를 차감과 **같은 잠금 행**에서 읽어야 단가를 바꾼 뒤에도 차감과 짝이 맞는다.
  // ★ 2026-09-26 한줄로 V2 SQ(Codex 2R ①) — client를 넘기면 **호출자 트랜잭션 안에서** 차감한다.
  //   차감과 호출자의 행(스팸 검사 행 등)이 한 번에 커밋되어, 둘 사이에 멈춰도 차감만 남지 않는다.
  //   세이브포인트로 감싸 실패는 차감분만 되돌리고, 호출자 트랜잭션의 커밋·롤백·연결 반납은 호출자가 한다.
  // ★ 2026-11-05 C107 D-12 — brandFallback = 브랜드 전용 발송의 문자 대체 큐 유형(A = SMS · B = LMS · 대체 끔이면 넘기지 않는다).
  //   차감 단가 = max(브랜드, 고른 대체 문자) · 차감 행에 결과별 단가(브랜드메시지 · SMS 대체 · LMS 대체)를 실어 정산이 결과로 차액을 돌려준다.
  // ★ 2026-11-11 C129(D10) — kakaoCharge = 여정 알림톡 칸(유형 KAKAO · 참조 journey)의 **원장 열쇠**(과금 방식 · 차감 꼴 · 발송 날).
  //   실행기가 준비 때 낸 꼴(expectShape) · 고른 단계 캠페인의 발송 날(sendDay)을 넘기면 잠근 회사 행으로 다시 내 본다.
  //   하나라도 다르면(선불이 아님 · 날이 바뀜 · 단가 · 대체 유형이 바뀜) 차감하지 않고 chargeChanged — 한 단계 캠페인의 차감 행이 섞이지 않는다.
  //   같으면 차감 단가 = max(알림톡, 고른 대체) · 결과별 단가를 싣는다(브랜드 대체와 같은 꼴 · 대체 없음 = 알림톡 단가 · 단가 미기재 = 종전).
  opts?: { alimtalk?: boolean; client?: PoolClient; brandFallback?: 'A' | 'B' | null; kakaoCharge?: { fallback: 'SMS' | 'LMS' | null; expectShape: string; sendDay: string } | null },
): Promise<{ ok: boolean; error?: string; amount?: number; balance?: number; insufficientBalance?: boolean; freeUsed?: number; chargeChanged?: boolean }> {
  // ★ 2026-10-09 시연 회사 최후 방어 — 경로 층이 차감 앞에서 끊으므로 여기 도달 = 누락 사고. 원장 0 · 실패로 돌려 발송을 멈춘다.
  if (await isDemoCompany(companyId)) {
    console.error(`[DEMO-LEAK] prepaidDeduct 에 시연 회사가 도달했다 — 경로 층 누락 · 차감·발송 차단 company=${companyId} ref=${referenceType}:${referenceId}`);
    return { ok: false, error: '시연 회사는 차감하지 않습니다(DEMO_LEAK)' };
  }
  const callerClient = opts?.client;
  const tx = callerClient
    ? { begin: 'SAVEPOINT prepaid_deduct', commit: 'RELEASE SAVEPOINT prepaid_deduct', rollback: 'ROLLBACK TO SAVEPOINT prepaid_deduct' }
    : { begin: 'BEGIN', commit: 'COMMIT', rollback: 'ROLLBACK' };
  const run = (sql: string, params?: any[]) => (callerClient ? callerClient.query(sql, params) : query(sql, params));
  // 후불은 트랜잭션을 열지 않는다 — 발송마다 부르는 경로라 103사(후불)의 비용을 늘리지 않는다.
  const pre = await run('SELECT billing_type FROM companies WHERE id = $1', [companyId]);
  if (pre.rows.length === 0) return { ok: false, error: '회사 정보를 찾을 수 없습니다' };
  // ★ 2026-08-05 후불은 여기서 무료를 소진하지 **않는다**(Codex 1R로 구조 정정).
  //   `used_qty`는 **발송 시도** 기준이라 실패해도 남는데, 후불 청구는 **성공** 기준이다.
  //   둘을 한 값으로 묶었더니 무료가 전량 실패해 소멸한 뒤 유료분이 성공하면 그 성공분을
  //   0원 청구하는 과소청구가 났다. 후불의 무료 적용은 정산이 성공 행에 한도를 배분해 확정한다
  //   (`readFreeDeductibleForBilling` — 설계 §5-2·§6). 여기에 소진을 두지 않는 것이 그 축 분리다.
  // ★ C129(D10) 선불 꼴로 준비한 발송인데 회사가 선불이 아니다 = 차감 · 발송 0(꼴 있는 단계 캠페인에 원장 없는 발송이 붙지 않는다)
  if (pre.rows[0].billing_type !== 'prepaid' && opts?.kakaoCharge) return { ok: false, chargeChanged: true, error: KAKAO_CHARGE_CHANGED };
  if (pre.rows[0].billing_type !== 'prepaid') {
    // 청구 축은 그대로 두고 **표시용 시도 카운터만** 올린다 — 안 올리면 후불 고객 화면이 영원히 0이다.
    if (isFreeMessagingEligible(messageType, referenceType)) {
      await recordFreeAttempt({ query: run }, companyId, messageType, count, { inTransaction: !!callerClient });
    }
    return { ok: true, amount: 0 };
  }

  // ★ 2026-07-26 잔액 갱신과 원장 INSERT를 **한 트랜잭션**으로 묶는다(Codex #3).
  //   전에는 `query`(=pool.query) 두 문장이라 각각 즉시 커밋됐다 — INSERT가 실패하면
  //   **잔액만 깎이고 차감 이력이 없는** 상태가 남고, 그러면 환불·sweep이 근거를 잃는다.
  //   회사 행을 `FOR UPDATE`로 잠가 같은 회사의 차감·환불이 서로를 덮지 않게 직렬화한다.
  const client = callerClient || await pool.connect();
  try {
    await client.query(tx.begin);
    const co = await client.query(
      `SELECT billing_type, balance, unit_price_basis, cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao, cost_per_brand, cost_per_brand_nonfriend
         FROM companies WHERE id = $1 FOR UPDATE`,
      [companyId]
    );
    if (co.rows.length === 0) {
      await client.query(tx.rollback);
      return { ok: false, error: '회사 정보를 찾을 수 없습니다' };
    }
    const c = co.rows[0];
    if (c.billing_type !== 'prepaid') {
      await client.query(tx.rollback);
      if (opts?.kakaoCharge) return { ok: false, chargeChanged: true, error: KAKAO_CHARGE_CHANGED };   // ★ C129(D10) 위와 같은 판정(잠근 행)
      return { ok: true, amount: 0 };
    }

    // ★ 2026-07-26 단가 미설정이면 **발송을 막는다**(Codex #2). 전에는 0원으로 통과시켜
    //   단가가 비어 있는 선불 회사가 공짜로 발송했다. 명시적 0원 계약은 그대로 통과시킨다.
    const resolved = resolveChargeUnitPriceDetailed(c, messageType, brand);
    if (resolved.unset) {
      await client.query(tx.rollback);
      console.error(`[선불차감차단] company=${companyId} ${messageType} 단가 미설정 — 차감 없이 발송되는 것을 막았다`);
      return {
        ok: false,
        error: `${messageType} 단가가 설정되지 않아 발송할 수 없습니다. 슈퍼관리자 단가설정에서 단가를 입력해 주세요.`,
        amount: 0,
      };
    }
    if (resolved.unknownType) {
      console.warn(`[선불차감] company=${companyId} 알 수 없는 발송 유형 '${messageType}' — 단가 축이 없어 0원 처리한다`);
    }
    let unitPrice = resolved.price;
    let settleUnits: AlimtalkSettleUnits | null = opts?.alimtalk ? resolveAlimtalkSettleUnits(c, companyId) : null;
    let settleLabel: KakaoSettleLabel = '알림톡';
    // ★ 2026-11-05 C107 D-12 — 브랜드 전용 + 문자 대체 켬: 필수 단가 = 브랜드 + 고른 대체 유형 두 개(Codex 설계 1R #1).
    //   고른 대체 단가가 미설정이면 막는다(공짜 대체 0 · 브랜드 미설정 차단과 같은 계약). 고르지 않은 유형 칸 = 차감 단가(그 결과는 차액 0).
    const brandFb = messageType === 'BRAND' && (opts?.brandFallback === 'A' || opts?.brandFallback === 'B') ? opts.brandFallback : null;
    if (brandFb) {
      const fbType = brandFb === 'A' ? 'SMS' : 'LMS';
      const fb = resolveChargeUnitPriceDetailed(c, fbType);
      if (fb.unset || fb.unknownType) {
        await client.query(tx.rollback);
        console.error(`[선불차감차단] company=${companyId} 브랜드 ${fbType} 대체 단가 미설정 — 대체 문자가 차감 없이 나가는 것을 막았다`);
        return {
          ok: false,
          error: `${fbType} 단가가 설정되지 않아 문자 대체발송을 할 수 없습니다. 슈퍼관리자 단가설정에서 ${fbType} 단가를 입력하거나 대체발송을 끄세요.`,
          amount: 0,
        };
      }
      const fc = resolveFallbackCharge(resolved.price, fbType, fb.price);   // ★ C129 — 알림톡 칸과 같은 함수(값 종전)
      unitPrice = fc.unitPrice;
      settleUnits = fc.settleUnits;
      settleLabel = '브랜드메시지';
    }
    // ★ 2026-11-11 C129(D10) — 여정 알림톡 칸의 원장 열쇠 확인(위 opts 주석). 선불 여정 알림톡인데 열쇠가 없다 = 준비 때는 후불이었다 → 차감 0.
    if (messageType === 'KAKAO' && referenceType === 'journey' && !opts?.kakaoCharge) {
      await client.query(tx.rollback);
      return { ok: false, chargeChanged: true, error: KAKAO_CHARGE_CHANGED };
    }
    if (messageType === 'KAKAO' && opts?.kakaoCharge) {
      const kc = resolveKakaoCharge(c, opts.kakaoCharge.fallback);
      if (kc.unset !== null) {
        // 알림톡 단가 미설정은 위(resolved.unset)가 먼저 막는다 → 여기는 고른 대체 단가(브랜드 대체와 같은 계약 · 공짜 대체 0)
        await client.query(tx.rollback);
        console.error(`[선불차감차단] company=${companyId} 알림톡 ${kc.unset} 대체 단가 미설정 — 대체 문자가 차감 없이 나가는 것을 막았다`);
        return {
          ok: false,
          error: `${kc.unset} 단가가 설정되지 않아 문자 대체발송을 할 수 없습니다. 슈퍼관리자 단가설정에서 ${kc.unset} 단가를 입력하거나 대체발송을 끄세요.`,
          amount: 0,
        };
      }
      if (kstDateString() !== opts.kakaoCharge.sendDay || kc.shape !== opts.kakaoCharge.expectShape) {
        await client.query(tx.rollback);
        return { ok: false, chargeChanged: true, error: KAKAO_CHARGE_CHANGED };
      }
      unitPrice = kc.unitPrice;
      settleUnits = kc.settleUnits;
    }
    // ★ 2026-11-06 C107F ② 뿌리 R65 — 대상값이 친구가 아닌 브랜드 차감 = 같은 잠금 행에서 읽은 **친구 단가**를 결과별 정산에 싣는다.
    //   카카오가 실제 친구로 보고한 성공(SMSQ k_friend_yn = 'Y')은 스위퍼가 이 단가로 차액을 돌려준다(올려 받지 않는다).
    //   친구 단가가 더 쌀 때만 싣는다(비친구 칸이 비어 친구 단가를 따르는 회사 = 문구 종전). 대체 끔 = 문자 칸은 차감 단가(차액 0).
    if (messageType === 'BRAND' && resolveBrandAudience(brand?.targeting) === 'nonfriend') {
      const friend = resolveChargeUnitPriceDetailed(c, 'BRAND', { ...(brand || {}), targeting: 'I' });
      if (!friend.unset && !friend.unknownType && friend.price < resolved.price) {
        settleUnits = settleUnits
          ? { ...settleUnits, FRIEND: friend.price }
          : { KAKAO: unitPrice, SMS: unitPrice, LMS: unitPrice, FRIEND: friend.price };
        settleLabel = '브랜드메시지';
      }
    }

    // ★ 2026-08-05 요금제 무료 메시징 — 과금 **전에** 덮는다(설계 §5-1).
    //   단가 미설정 차단(위)을 지난 뒤에 둔다: 무료 초과분은 결국 과금해야 하므로
    //   단가가 없는 회사는 무료분만 보낼 수 있게 열어 주면 안 된다(0726 차단 계약 유지).
    //   이 소진은 같은 트랜잭션 안이라, 아래에서 잔액 부족으로 롤백되면 무료 소진도 함께 되돌아간다.
    //   ⚠ 반대로 커밋된 뒤에는 **어떤 경로로도 복원하지 않는다**(설계 §5-1-A).
    const freeEligible = isFreeMessagingEligible(messageType, referenceType);
    const freeUsed = freeEligible
      ? await consumeFreeQuota(client, companyId, messageType, count, { inTransaction: true })
      : 0;
    // 표시 축도 함께 올린다 — 선불·후불 화면이 같은 뜻("보낸 만큼 줄어든다")을 갖게 한다.
    if (freeUsed > 0) await recordFreeAttempt(client, companyId, messageType, freeUsed, { inTransaction: true });
    const chargeCount = Math.max(0, count - freeUsed);

    const totalAmount = prepaidChargeAmount(unitPrice, chargeCount);   // ★ C187 같은 식을 꺼냄(값 그대로)
    if (totalAmount === 0) {
      if (freeUsed <= 0) {
        await client.query(tx.rollback);
        return { ok: true, amount: 0 };
      }
      // ★ 전량 무료 — 잔액은 그대로지만 **원장 행은 반드시 남긴다.**
      //   남기지 않으면 sweeper가 이 발송을 "차감 0"으로 보고, 성공 건수만 커져
      //   정당 환불 한도가 음수로 계산된다(설계 §5-1-B). 금액 0 행은 단가 역산에서 제외되므로
      //   같은 참조에 섞인 유료 행의 정산을 방해하지 않는다(loadDeductLedger).
      await client.query(
        `INSERT INTO balance_transactions (company_id, type, amount, balance_after, description, reference_type, reference_id, payment_method, created_by, message_type)
         VALUES ($1, 'deduct', 0, $2, $3, $4, $5, 'system', $6, $7)`,
        [
          companyId, Number(c.balance),
          buildDeductDescription(referenceType, messageType, 0, unitPrice, freeUsed),
          referenceType, referenceId, createdBy || null, messageType,
        ],
      );
      await client.query(tx.commit);
      console.log(`[선불차감] company=${companyId} ${messageType}×${count} 전량 무료 제공 소진 — 과금 0원`);
      return { ok: true, amount: 0, balance: Number(c.balance), freeUsed };
    }

    // Atomic 차감: balance >= totalAmount 일 때만 성공
    const result = await client.query(
      'UPDATE companies SET balance = balance - $1, updated_at = NOW() WHERE id = $2 AND balance >= $1 RETURNING balance',
      [totalAmount, companyId]
    );
    if (result.rows.length === 0) {
      await client.query(tx.rollback);
      return {
        ok: false,
        error: `잔액이 부족합니다. 필요: ${totalAmount.toLocaleString()}원 / 현재: ${Number(c.balance).toLocaleString()}원`,
        amount: totalAmount,
        balance: Number(c.balance),
        insufficientBalance: true,
      };
    }

    // 거래 기록 — ★ D98: created_by 추가 (사용자별 사용금액 격리)
    // ★ D145 PDF 후속 (2026-05-07): message_type 컬럼 추가 — both 채널 발송 시 messageType별 환불 분리
    // ★ 2026-07-07: reference_type를 유형별로 기록 + 설명에 유형 라벨(스팸/테스트 위장 해소)
    // ★ 설명에 담기는 건수·단가는 환불·회수·sweep이 되읽는 **정산의 근거**다(parseDeductDescription).
    // ★ 2026-08-05 설명이 싣는 건수는 **실제 차감 건수(chargeCount)**이고, 무료분은 별도 조각으로 붙는다.
    //   `parseDeductDescription`은 종전과 똑같이 차감 건수를 되읽고(단가 역산 무손상),
    //   `parseFreeCount`가 무료분을 따로 읽어 부담 축을 만든다.
    await client.query(
      `INSERT INTO balance_transactions (company_id, type, amount, balance_after, description, reference_type, reference_id, payment_method, created_by, message_type)
       VALUES ($1, 'deduct', $2, $3, $4, $5, $6, 'system', $7, $8)`,
      [companyId, totalAmount, result.rows[0].balance, buildDeductDescription(referenceType, messageType, chargeCount, unitPrice, freeUsed, settleUnits, settleLabel), referenceType, referenceId, createdBy || null, messageType]
    );
    await client.query(tx.commit);

    const freeNote = freeUsed > 0 ? ` (무료 ${freeUsed}건 제외)` : '';
    console.log(`[선불차감] company=${companyId} ${messageType}×${chargeCount}${freeNote} = ${totalAmount}원 차감 → 잔액 ${result.rows[0].balance}원`);
    return { ok: true, amount: totalAmount, balance: Number(result.rows[0].balance), freeUsed };
  } catch (e: any) {
    try { await client.query(tx.rollback); } catch { /* 이미 종료된 트랜잭션 */ }
    console.error('[선불차감] 롤백:', e?.message || e);
    return { ok: false, error: '차감 처리 중 오류가 발생했습니다' };
  } finally {
    if (!callerClient) client.release();
  }
}

/**
 * 환불 원인(항아리) 키 — ★ 2026-07-27 (B-0727-2).
 * 같은 캠페인의 환불이라도 원인이 다르면 서로 독립적으로 정산돼야 한다.
 * 문자열을 호출부에 흩뿌리지 않는다(오타 하나가 항아리를 갈라 이중 환불이 된다).
 *  - NOT_LOADED: 차감했는데 큐에 안 들어간 분. 워커 종결과 sweeper가 **같은 키로 만나 수렴**한다.
 *  - FAIL      : 게이트웨이가 실패로 확정한 분(결과 도착에 따라 커진다).
 *  - CANCEL    : 예약 취소로 큐에서 지운 분.
 *  - TEST      : 테스트 발송 실패분(전 건이 고정 reference를 공유하는 별개 경로).
 */
export const REFUND_KEYS = {
  NOT_LOADED: 'notloaded',
  FAIL: 'fail',
  CANCEL: 'cancel',
  TEST: 'test',
  // ★ 2026-09-26 알림톡 결과별 단가 차액(성공분이 차감 단가보다 싼 결과로 나간 몫). 금액 목표(targetAmount)로만 쓴다.
  KAKAO_DIFF: 'kakao_diff',
} as const;


/**
 * 선불 환불 (실패건 또는 취소) — 중복 환불 방지 포함
 * @param referenceType - ★ 2026-07-07: 차감과 같은 유형이어야 매칭됨(차감↔환불 쌍 = reference_type+reference_id).
 *   기본 'campaign'(캠페인 발송 환불 대부분). 테스트 발송 실패 환불은 차감이 'test'이므로 'test'를 넘긴다.
 */
export async function prepaidRefund(
  companyId: string, count: number, messageType: string, campaignId: string, reason: string,
  referenceType: string = 'campaign',
  // ★ 2026-07-27 (B-0727-1): count 해석 방식.
  //   'cumulative'(기본) = count가 이 캠페인·유형의 **누적 총 환불 목표**. 기존 전 호출부 계약 그대로.
  //   'additional'      = count가 **이번에 추가로 환불할 건수**. 잠금 안에서 읽은 기존 환불액에 더해 목표를 만든다.
  //   취소처럼 "원인이 다른 환불"이 뒤이어 올 때 누적으로 넘기면, 앞 환불이 더 크면 뒤 환불이 통째로 삼켜진다
  //   (워커가 미적재 6,000건을 환불한 뒤 사용자가 대기 4,000건을 취소하면 두 번째 호출이 0원).
  //   ★ 2026-07-27 (B-0727-2) refundKey = **환불 원인**. 같은 캠페인이라도 원인이 다르면 별도 항아리로 센다.
  //     'notloaded'(차감했는데 큐에 안 들어감) / 'fail'(게이트웨이 실패) / 'cancel'(예약 취소) / 'test'(테스트 발송).
  //     키를 주면 그 원인의 총액만 목표로 삼으므로, 원인이 다른 환불끼리 서로를 삼키지 않고 재호출도 안전하다.
  //     키 없이 쌓인 옛 환불이 그 캠페인에 하나라도 있으면 자동으로 옛 단일 항아리 계산으로 되돌아간다.
  //   ★ forceKeyedPot — 키 이전 환불(unkeyed)이 있어도 그 키 항아리로 계산한다.
  //     취소처럼 "이 원인의 환불은 캠페인당 한 번뿐이라 그 항아리가 반드시 비어 있음"이 보장되는 경우에만 쓴다.
  //     레거시 폴백으로 떨어지면 목표를 전역 누적과 비교하게 되어, 재시도가 이중 환불되거나(additional)
  //     기존 환불에 삼켜져 미환불로 굳는다(cumulative). 항아리를 강제하면 둘 다 사라진다.
  //   ★ 2026-09-25 (한줄로 전수점검 C-05·C-10·C-11 · Codex 1R) keepCount = **캠페인 전체 기준 목표**.
  //     "이 캠페인·유형에서 남아서 나갈(과금이 유지될) 건수"를 주면 목표 = 차감 − 그 건수(refund-calc와 같은 무료 규칙)이고,
  //     원인별 항아리가 아니라 **모든 원인의 누적 환불액**과 비교해 차이만 돌려준다. 이때 count 인자는 쓰지 않는다.
  //     취소·개별 삭제처럼 한 사건이 여러 원인 항아리(NOT_LOADED·CANCEL)에 걸쳐 나뉘어 지급되는 자리에서
  //     중단·재시도·순서가 뒤바뀌어도 합이 "차감 − 남는 건"으로 수렴한다(항아리별 목표로는 서로를 못 봐 이중 지급·누락이 났다).
  //   ★ 2026-09-26 (한줄로 V2 F01·F04) targetAmount = 원인 항아리 하나의 **금액 목표(원)**. 알림톡 결과별 단가 차액처럼
  //     건수 × 단가로 표현되지 않는 환불에 쓴다. 그 키의 기존 환불액과만 비교하고(옛 단일 항아리로 떨어지지 않는다),
  //     차감 총액 − 전체 환불 한도는 그대로 지킨다. count 인자는 쓰지 않는다. 키 없이 넘기면 거절한다.
  //   ★ 2026-09-26 (한줄로 V2 F05·F06·F11 · Codex 3R high) netTargetCount = 캠페인 전체 환불 목표 건수를 **순환불**(환불 − 회수)과 비교한다.
  //     여정처럼 하루 종일 쌓이는 캠페인은 "실패 환불 → 회수(대체 성공) → 새 정당 환불"이 생기는데, 지급 누계와 비교하면 회수된 몫이
  //     새 환불을 막는다. 목표 = min(차감, 건수 × 차감 단가) · 지급 = 목표 − 순환불(차액 제외) · 상한 = 차감 − 순환불(전체). 키 필수.
  opts: { mode?: 'cumulative' | 'additional'; refundKey?: string; forceKeyedPot?: boolean; keepCount?: number; targetAmount?: number; netTargetCount?: number } = {}
): Promise<{ refunded: number; ok: boolean }> {
  // ★ 2026-10-09 시연 회사 = 차감 행이 없으므로 환불도 없다 · throw 하지 않는다(정산 스위퍼의 회사 루프를 멈추지 않게)
  if (await isDemoCompany(companyId)) {
    console.error(`[DEMO-LEAK] prepaidRefund 에 시연 회사가 도달했다 — 환불 0 company=${companyId} ref=${referenceType}:${campaignId}`);
    return { refunded: 0, ok: true };
  }
  const keepMode = typeof opts.keepCount === 'number' && Number.isFinite(opts.keepCount);
  const amountMode = !keepMode && typeof opts.targetAmount === 'number' && Number.isFinite(opts.targetAmount);
  const netMode = !keepMode && !amountMode && typeof opts.netTargetCount === 'number' && Number.isFinite(opts.netTargetCount);
  if (amountMode || netMode) {
    if (!opts.refundKey) return { refunded: 0, ok: false };
    if (Number(amountMode ? opts.targetAmount : opts.netTargetCount) <= 0) return { refunded: 0, ok: true };
  } else if (!keepMode && count <= 0) return { refunded: 0, ok: true };
  // 후불은 트랜잭션을 열지 않는다(차감과 같은 이유).
  const pre = await query('SELECT billing_type FROM companies WHERE id = $1', [companyId]);
  if (pre.rows.length === 0) return { refunded: 0, ok: false };
  if (pre.rows[0].billing_type !== 'prepaid') return { refunded: 0, ok: true };

  // ★ 2026-07-26 환불 전 과정을 **한 트랜잭션·행 잠금** 안에서 한다(Codex #3).
  //   전에는 누적 환불액을 잠금 없이 읽고 잔액 UPDATE와 원장 INSERT를 따로 커밋했다:
  //   ① 동시 호출 둘이 같은 `alreadyRefunded=0`을 보고 각자 전액을 환불(D145 폴라초이스 113,559원 계열)
  //   ② INSERT가 실패하면 잔액만 늘고 환불 이력이 없어 다음 호출이 또 환불한다.
  //   회사 행을 잠그면 그 회사의 차감·환불·회수가 한 줄로 선다.
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const co = await client.query(
      `SELECT billing_type, balance, unit_price_basis, cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao, cost_per_brand, cost_per_brand_nonfriend
         FROM companies WHERE id = $1 FOR UPDATE`,
      [companyId]
    );
    if (co.rows.length === 0) {
      await client.query('ROLLBACK');
      return { refunded: 0, ok: false };
    }
    if (co.rows[0].billing_type !== 'prepaid') {
      await client.query('ROLLBACK');
      return { refunded: 0, ok: true };
    }
    const c = co.rows[0];

    // ★ 2026-07-26 환불 단가 = **차감 당시 단가**. 현재 단가를 곱하면 단가가 바뀐 뒤의 환불이
    //   차감과 짝이 안 맞아 `차감 = 성공 + 순환불`이 깨진다.
    //   되읽지 못하면 **현재 단가로 폴백하지 않고 멈춘다**(Codex #6) — 추측으로 돈을 움직이지 않는다.
    //   환불은 idempotent하고 sweeper가 30초마다 다시 부르므로, 원인을 고치면 다음 사이클에 자동으로 나간다.
    const ledger = await loadDeductLedger(client, companyId, referenceType, campaignId, messageType);
    if (ledger.unresolved) {
      await client.query('ROLLBACK');
      await warnUnresolvedLedger(companyId, campaignId, messageType, 'prepaidRefund');
      return { refunded: 0, ok: false };   // 단가 미상 = 처리 못 함 → 호출측이 재시도해야 한다
    }
    const unitPrice = ledger.unitPrice ?? resolveChargeUnitPrice(c, messageType);
    if (unitPrice <= 0) {
      await client.query('ROLLBACK');
      // ★ 2026-07-27 (B-0727-1): 단가 0을 무조건 실패로 보면 안 된다.
      //   차감 원장이 아예 없으면(0원 계약 등) 돌려줄 돈 자체가 없으므로 처리 완료다.
      //   ok=false로 두면 호출측 재시도 큐에 영원히 남아 다른 환불 의무까지 밀어낸다.
      //   차감액은 있는데 단가만 복원 못 한 경우에만 실패로 본다(재시도해야 할 진짜 채무).
      return { refunded: 0, ok: ledger.totalDeducted <= 0 };
    }

    // 이미 환불된 금액 — **잠근 뒤에** 읽어야 동시 호출이 같은 값을 보고 이중 환불하지 않는다.
    // ★ D145 PDF 후속 (2026-05-07): messageType 필터 — both 채널 발송 시 SMS/카카오 환불 분리
    //   기존 row(message_type=NULL) 호환 — NULL은 옛 패턴이므로 함께 합산
    // ★ 2026-07-27 (B-0727-2): 원인별 항아리 분리 — 같은 캠페인이라도 미적재·실패·취소는 서로 다른 채무다.
    //   한 항아리에 합치면 먼저 나간 큰 환불이 뒤에 오는 다른 원인의 환불을 통째로 삼킨다.
    //   `unkeyed` = 키 도입 이전에 쌓인 환불액. 하나라도 있으면 그 캠페인은 옛 방식(단일 항아리)으로 계속 계산한다
    //   — 키별 합계가 0으로 보여 이미 돌려준 돈을 또 돌려주는 것을 막는 안전장치다.
    const existing = await client.query(
      `SELECT COALESCE(SUM(amount), 0) AS total,
              COALESCE(SUM(amount) FILTER (WHERE refund_key IS NULL), 0) AS unkeyed,
              COALESCE(SUM(amount) FILTER (WHERE refund_key = $5), 0) AS for_key,
              COALESCE(SUM(amount) FILTER (WHERE refund_key IS DISTINCT FROM '${REFUND_KEYS.KAKAO_DIFF}'), 0) AS counted
         FROM balance_transactions
        WHERE company_id = $1 AND type = 'refund' AND reference_type = $4 AND reference_id = $2
          AND ${ledgerMessageTypeSql(messageType, '$3')}`,
      [companyId, campaignId, messageType, referenceType, opts.refundKey ?? null]
    );
    const alreadyRefunded = Number(existing.rows[0].total);
    const unkeyedRefunded = Number(existing.rows[0].unkeyed);
    const refundedForKey = Number(existing.rows[0].for_key);
    // ★ 2026-09-26 (Codex 1R high) 건수 × 단가 목표와 비교할 누적 = 알림톡 결과별 차액(금액 항아리)을 **뺀** 환불액.
    //   차액은 성공한 건의 값을 깎아 준 몫이라 실패·미적재·취소 건수와 겹치지 않는다. 한 합계로 비교하면
    //   옛 단일 항아리(키 없는 환불이 있는 캠페인)·캠페인 전체 기준(keepCount)에서 차액이 실패 환불을 삼킨다.
    //   차감 총액 상한(아래 totalDeducted − alreadyRefunded)은 차액까지 전부 포함한 그대로다.
    const countedRefunded = Number(existing.rows[0].counted);
    const totalDeducted = ledger.totalDeducted;
    // 키 계산 적용 조건 = 키를 넘겼고, 이 캠페인에 키 없는 옛 환불이 없을 것.
    // ★ 2026-12-22 C201 D1-2 — keepCount 와 forceKeyedPot 을 **함께** 넘기면 목표는 「차감 + 무료 − 남는 건」 그대로, 비교는 그 키 항아리와 한다
    //   (나간 행이 있는 취소의 멈춘 몫 = 미적재 항아리 · 앞서 나간 실패 환불에 먹히지 않게). keepCount 만 넘기면 종전 그대로 모든 원인과 비교.
    const useKeyedPot = keepMode
      ? !!opts.refundKey && opts.forceKeyedPot === true
      : !netMode && !!opts.refundKey && (amountMode || opts.forceKeyedPot === true || unkeyedRefunded <= 0);
    // ★ 2026-09-26 순환불 비교 모드 — 회수('환불 reverse' admin_deduct)를 뺀 값으로 비교·상한을 잡는다(잠근 뒤에 읽는다).
    let netCounted = 0;
    let netAll = 0;
    if (netMode) {
      const net = await client.query(
        `SELECT COALESCE(SUM(amount) FILTER (WHERE type = 'refund' AND refund_key IS DISTINCT FROM '${REFUND_KEYS.KAKAO_DIFF}'), 0) AS refunded_counted,
                COALESCE(SUM(amount) FILTER (WHERE type = 'refund'), 0) AS refunded_all,
                COALESCE(SUM(-amount) FILTER (WHERE type = 'admin_deduct' AND description LIKE '%환불 reverse%'), 0) AS reversed
           FROM balance_transactions
          WHERE company_id = $1 AND reference_type = $4 AND reference_id = $2
            AND ${ledgerMessageTypeSql(messageType, '$3')}`,
        [companyId, campaignId, messageType, referenceType]
      );
      const reversed = Number(net.rows[0].reversed);
      netCounted = Math.round((Number(net.rows[0].refunded_counted) - reversed) * 100) / 100;
      netAll = Math.round((Number(net.rows[0].refunded_all) - reversed) * 100) / 100;
    }
    const potAlready = netMode ? netCounted : useKeyedPot ? refundedForKey : countedRefunded;

    // ★ D145 P0+ (2026-05-07): idempotent 환불 패턴 — 호출측 누적값 + 함수측 차이 계산
    //   count = "이 캠페인의 총 실패 건수"(누적). 함수가 alreadyRefunded와 비교해 차이만 환불한다.
    //   차감 한도 안전망(totalDeducted − alreadyRefunded)으로 무한환불 0%.
    // ★ 2026-07-27: 'additional'은 잠금 안에서 읽은 기존 환불액 위에 이번 몫을 얹어 목표를 만든다.
    //   같은 트랜잭션·행 잠금 안이라 두 호출이 같은 기존값을 보고 각자 더하는 경합이 생기지 않는다.
    //   키 항아리를 쓰면 목표는 그 원인 하나의 총액이라 'additional'과 'cumulative'가 같아진다
    //   (같은 키로 다시 불려도 그 키의 기존액과 비교하므로 반복 호출이 안전하다).
    // keepCount 모드: 환불 건수 = min(차감, 차감 + 무료 − 남는 건) (refund-calc calcRefundParts와 같은 규칙 — 무료분은 돈이 나간 적이 없어
    //   돌려줄 것이 없고, 상한은 차감 건수). 비교 대상은 potAlready = 모든 원인의 누적 환불(useKeyedPot=false).
    const keepRefundCount = keepMode
      ? Math.min(ledger.deductedCount, Math.max(0, ledger.deductedCount + ledger.freeCount - Math.max(0, Math.floor(Number(opts.keepCount)))))
      : 0;
    const requestedRefund = keepMode
      ? Math.min(ledger.totalDeducted, Math.round(unitPrice * keepRefundCount * 100) / 100)
      : amountMode
        ? Math.min(ledger.totalDeducted, Math.round(Number(opts.targetAmount) * 100) / 100)
        : netMode
          ? Math.min(ledger.totalDeducted, Math.round(unitPrice * Math.max(0, Math.floor(Number(opts.netTargetCount))) * 100) / 100)
          : Math.round(unitPrice * count * 100) / 100;
    const targetTotalRefund = (!keepMode && !useKeyedPot && opts.mode === 'additional')
      ? Math.round((potAlready + requestedRefund) * 100) / 100
      : requestedRefund;
    const additionalRefund = Math.round((targetTotalRefund - potAlready) * 100) / 100;
    if (additionalRefund <= 0) {
      await client.query('ROLLBACK');
      return { refunded: 0, ok: true };   // 이미 충분히 환불됨 (idempotency)
    }

    // 상한 = 차감 − 이미 나간 환불. 순환불 모드는 회수를 반영한다(회수된 몫은 다시 돌려줄 수 있어야 한다).
    const refundAmount = Math.round(Math.min(additionalRefund, totalDeducted - (netMode ? netAll : alreadyRefunded)) * 100) / 100;
    if (refundAmount <= 0) {
      await client.query('ROLLBACK');
      return { refunded: 0, ok: true };   // 차감 한도 도달 — 더 돌려줄 것이 없다(정상)
    }

    const result = await client.query(
      'UPDATE companies SET balance = balance + $1, updated_at = NOW() WHERE id = $2 RETURNING balance',
      [refundAmount, companyId]
    );
    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      return { refunded: 0, ok: false };
    }

    // ★ D150-2 (2026-05-09) — description 행 단위 일치: 신규 환불 건수 표시 + 누적 보존
    // ★ 2026-07-27: 누적 표기는 **실제 원장에 남은 금액** 기준(목표가 아니라). 차감 한도에 잘렸을 때
    //   목표 건수를 적으면 감사 문구가 실제보다 크게 남는다.
    const newRefundCount = Math.round(refundAmount / unitPrice);
    const cumulativeCount = Math.round((potAlready + refundAmount) / unitPrice);
    // ★ 2026-09-26 금액 목표 환불은 건수 × 단가로 나눠지지 않는다 — 금액을 그대로 남긴다.
    const cumulativeAmount = Math.round((potAlready + refundAmount) * 100) / 100;
    const desc = amountMode
      ? (potAlready > 0
        ? `${reason} (${messageType} 추가 ${refundAmount}원, 누적 ${cumulativeAmount}원)`
        : `${reason} (${messageType} ${refundAmount}원)`)
      : potAlready > 0
        ? `${reason} (${messageType} 추가 ${newRefundCount}건 × ${unitPrice}원, 누적 ${cumulativeCount}건)`
        : `${reason} (${messageType} ${cumulativeCount}건 × ${unitPrice}원)`;
    await client.query(
      `INSERT INTO balance_transactions (company_id, type, amount, balance_after, description, reference_type, reference_id, payment_method, message_type, refund_key)
       VALUES ($1, 'refund', $2, $3, $4, $7, $5, 'system', $6, $8)`,
      [companyId, refundAmount, result.rows[0].balance, desc, campaignId, messageType, referenceType, opts.refundKey ?? null]
    );
    await client.query('COMMIT');

    console.log(`[선불환불] company=${companyId} ${refundAmount}원 환불 → 잔액 ${result.rows[0].balance}원`);
    return { refunded: refundAmount, ok: true };
  } catch (e: any) {
    try { await client.query('ROLLBACK'); } catch { /* 이미 종료된 트랜잭션 */ }
    console.error('[선불환불] 롤백:', e?.message || e);
    // ★ 2026-07-27 (B-0727-1): 옛 반환은 `{refunded:0}`뿐이라 "이미 충분히 환불됨"과 "환불 실패"가
    //   구분되지 않았다. 호출측이 실패를 못 보고 캠페인을 종결해 영구 미환불이 됐다.
    return { refunded: 0, ok: false };
  } finally {
    client.release();
  }
}

/**
 * 선불 초과 환불 되돌림 — 누적 환불이 정당 한도(차감 − 성공 − 대기)를 넘은 초과분만 회수(차감).
 * ★ 2026-06-29 신설 — sweep/부분실패 등 어떤 경로의 환불이든 정당 한도를 넘으면 자동 보정.
 *   배경: sent_count 과소 기록·과거 ratchet 고착으로 누적 환불이 (차감−성공)을 넘은 초과 환불 51,722원 실측.
 *   prepaidRefund는 한 방향(올림)만이라 한 번 부풀면 영구히 굳음 → 양방향 수렴을 위해 reverse 신설.
 *
 * @param maxLegitRefundCount 정당 환불 상한 건수 = 차감 − 성공 − 대기 (MySQL 실측, 호출측 계산)
 *
 * 호출 전제(호출측 settle 가드 의무): 적재·정산 끝난 캠페인(대기 0 + 경과 + 집계 유효)에서만. 발송 중 호출 금지.
 *
 * idempotent: 이미 한도에 맞춰졌으면 0. 같은 maxLegitRefundCount 반복 호출 시 추가 차감 0.
 * 안전:
 *   - net 환불 = SUM(refund) − SUM(모든 '환불 reverse' admin_deduct) → 타임아웃 reverse와 이중 차감 X
 *   - '타임아웃 실패 환불' row가 있는 캠페인은 기존 타임아웃 reverse가 소유 → skip (이중 차감 차단)
 *   - 트랜잭션(BEGIN/COMMIT/ROLLBACK) 잔액 차감 + INSERT 원자성
 */
export async function prepaidReverseOverRefund(
  companyId: string, maxLegitRefundCount: number, messageType: string, campaignId: string,
  // ★ 2026-09-26 (한줄로 V2 F01·F04) 건수 × 단가로 표현되지 않는 정당 환불액(원) — 알림톡 결과별 단가 차액.
  //   정당 한도 = maxLegitRefundCount × 차감 단가 + 이 금액. 안 넘기면 0 = 종전과 같다.
  //   빠뜨리면 정당하게 돌려준 차액을 "초과 환불"로 보고 30분 뒤 다시 빼간다.
  extraLegitAmount: number = 0,
  // ★ 2026-09-26 (한줄로 V2 F05·F06·F11) 차감·환불과 같은 참조 유형 — 여정 단계 캠페인은 'journey'. 기본 'campaign' = 종전과 같다.
  referenceType: string = 'campaign',
): Promise<{ reversed: number; netRefundedAmt: number; skipped: boolean }> {
  // 후불은 트랜잭션을 열지 않는다.
  const pre = await query('SELECT billing_type FROM companies WHERE id = $1', [companyId]);
  if (pre.rows.length === 0 || pre.rows[0].billing_type !== 'prepaid') return { reversed: 0, netRefundedAmt: 0, skipped: true };

  // ★ 2026-07-26 판정과 회수를 **한 트랜잭션·행 잠금** 안에서 한다(Codex #3).
  //   전에는 환불 집계를 트랜잭션 밖에서 읽고 나서 커넥션을 잡아, 두 사이클이 같은 초과분을
  //   각자 회수해 고객에게서 두 번 빼갈 수 있었다.
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const co = await client.query(
      `SELECT billing_type, unit_price_basis, cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao, cost_per_brand, cost_per_brand_nonfriend
         FROM companies WHERE id = $1 FOR UPDATE`,
      [companyId]
    );
    if (co.rows.length === 0 || co.rows[0].billing_type !== 'prepaid') {
      await client.query('ROLLBACK');
      return { reversed: 0, netRefundedAmt: 0, skipped: true };
    }
    const c = co.rows[0];

    // ★ 회수도 **차감 당시 단가**로 한다. 정당 한도(`maxLegitRefundCount × 단가`)를 현재 단가로 재면,
    //   단가를 올린 뒤엔 한도가 부풀어 초과 환불을 못 잡고(회사 손해), 내린 뒤엔 정상 환불을
    //   초과로 오인해 회수한다(고객 손해). 되읽지 못하면 회수하지 않고 멈춘다(Codex #6).
    const ledger = await loadDeductLedger(client, companyId, referenceType, campaignId, messageType);
    if (ledger.unresolved) {
      await client.query('ROLLBACK');
      await warnUnresolvedLedger(companyId, campaignId, messageType, 'prepaidReverseOverRefund');
      return { reversed: 0, netRefundedAmt: 0, skipped: true };
    }
    const unitPrice = ledger.unitPrice ?? resolveChargeUnitPrice(c, messageType);
    if (unitPrice <= 0) {
      await client.query('ROLLBACK');
      return { reversed: 0, netRefundedAmt: 0, skipped: true };
    }

    // 누적 환불 / 이미 되돌린 분 / 타임아웃 환불 존재 여부 — 잠근 뒤 한 번에 집계
    const agg = await client.query(
      `SELECT
         COALESCE(SUM(amount) FILTER (WHERE type = 'refund'), 0) AS refunded,
         COALESCE(SUM(-amount) FILTER (WHERE type = 'admin_deduct' AND description LIKE '%환불 reverse%'), 0) AS reversed,
         COALESCE(SUM(CASE WHEN type = 'refund' AND description LIKE '%타임아웃 실패 환불%' THEN 1 ELSE 0 END), 0) AS timeout_refunds
       FROM balance_transactions
       WHERE company_id = $1 AND reference_type = $4 AND reference_id = $2
         AND ${ledgerMessageTypeSql(messageType, '$3')}`,
      [companyId, campaignId, messageType, referenceType]
    );
    const refunded = Number(agg.rows[0].refunded);
  const alreadyReversed = Number(agg.rows[0].reversed); // 양수
  const netRefunded = Math.round((refunded - alreadyReversed) * 100) / 100;

    // 타임아웃 환불이 있는 캠페인은 기존 타임아웃 reverse가 소유 — 이중 차감 차단 + 불변식 검증도 위임(skipped)
    if (Number(agg.rows[0].timeout_refunds) > 0) {
      await client.query('ROLLBACK');
      return { reversed: 0, netRefundedAmt: netRefunded, skipped: true };
    }

    const extraLegit = Math.max(0, Number(extraLegitAmount) || 0);
    const maxLegit = Math.round((unitPrice * Math.max(0, Math.floor(maxLegitRefundCount)) + extraLegit) * 100) / 100;
    const excess = Math.round((netRefunded - maxLegit) * 100) / 100;
    if (excess <= 0) {
      await client.query('ROLLBACK');
      return { reversed: 0, netRefundedAmt: netRefunded, skipped: false }; // 정당 한도 이내 (idempotency)
    }

    const bal = await client.query(
      'UPDATE companies SET balance = balance - $1, updated_at = NOW() WHERE id = $2 RETURNING balance',
      [excess, companyId]
    );
    if (bal.rows.length === 0) throw new Error(`company_id=${companyId} 잔액 갱신 실패`);
    const newBalance = Number(bal.rows[0].balance);
    await client.query(
      `INSERT INTO balance_transactions (company_id, type, amount, balance_after, description, reference_type, reference_id, payment_method, message_type)
       VALUES ($1, 'admin_deduct', $2, $3, $4, $7, $5, 'system', $6)`,
      [companyId, -excess, newBalance, `초과 환불 reverse (정당 한도 ${Math.max(0, Math.floor(maxLegitRefundCount))}건 초과분 자동 회수, ${messageType})`, campaignId, messageType, referenceType]
    );
    await client.query('COMMIT');
    console.log(`[초과환불reverse] company=${companyId} ${messageType} campaign=${campaignId} ${excess}원 회수 → 잔액 ${newBalance}원`);
    return { reversed: excess, netRefundedAmt: Math.round((netRefunded - excess) * 100) / 100, skipped: false };
  } catch (e: any) {
    try { await client.query('ROLLBACK'); } catch (rb: any) {
      console.error('[초과환불reverse] 롤백 실패:', rb?.message || rb);
    }
    console.error('[초과환불reverse] 롤백:', e?.message || e);
    return { reversed: 0, netRefundedAmt: 0, skipped: false };
  } finally {
    client.release();
  }
}

/**
 * ★ 2026-09-27 한줄로 V2 m075 — 차감 실패 응답. **잔액 부족만** 402 + insufficientBalance(화면이 충전 안내를 연다) ·
 * 그 밖(차감 처리 오류 · 회사 없음)은 500. 옛: 라우트가 모든 실패를 402 잔액 부족으로 응답해 DB 오류에도 충전 안내가 떴다.
 */
export function deductFailureHttp(d: { error?: string; insufficientBalance?: boolean; balance?: number; amount?: number }): {
  status: number;
  body: { error?: string; insufficientBalance: boolean; balance?: number; requiredAmount?: number };
} {
  const insufficient = d.insufficientBalance === true;
  return {
    status: insufficient ? 402 : 500,
    body: { error: d.error, insufficientBalance: insufficient, balance: d.balance, requiredAmount: d.amount },
  };
}
