/**
 * billing-invoice-lines.ts — 청구서 항목 줄 생성 컨트롤타워 (★ 2026-07-26 신설)
 *
 * 신설 사유: 청구서 1페이지 항목표가 `billings` **헤더 컬럼**에서 그려지고 있었다.
 *   헤더에는 SMS/LMS/MMS/카카오/테스트/스팸/AI크레딧 칸만 있고 **에이전트 칸이 없다.**
 *   그런데 공급가액(`subtotal`)에는 에이전트 금액이 더해진다 —
 *   결과적으로 **항목을 세로로 더한 값 ≠ 공급가액**이고, 2페이지 상세 합계와도 갈렸다.
 *   코드 주석은 "1페이지는 billing_items에서 채널별로 집계한다"고 적혀 있는데 PDF는 그렇게 하지 않았다.
 *
 * 그래서 항목 줄을 `billing_items`에서 만들고 PDF·이메일·화면이 **같은 함수**를 쓴다.
 * 복사하면 언젠가 갈라진다 — 이 파일이 생긴 이유가 바로 그 갈라짐이다.
 *
 * ★ 그룹키에 **단가를 넣는다.** 에이전트는 발송ID별로 단가가 다르므로(채널·유형)으로만 묶으면
 *   한 줄에 여러 단가가 섞여 단가 칸이 거짓말을 한다.
 */

import { shiftDayKey } from './plan-proration';
import { BILLING_TYPES, billableQuantity, normalizeExtraQty } from './billing-types';
import { floorToUnit, normalizeLineFloorUnit, vatOfSupply } from './money';

/** 청구서 항목 한 줄 */
export interface InvoiceLine {
  channel: string;
  typeKey: string;
  /** 요금제 줄의 구간 시작일(YYYY-MM-DD). 발송 줄은 없다 — 일자 축으로 합쳐지기 때문이다 */
  itemDate?: string;
  /** 사람이 읽는 항목명 — 채널을 접두로 붙여 웹/에이전트가 구분된다 */
  label: string;
  unitPrice: number;
  /** 청구 수량 = 성공 건수 − 무료 제공 공제분. 요금제 줄은 0(수량 축이 없다) */
  count: number;
  amount: number;
  /**
   * ★ 2026-08-05 이 줄에서 요금제 무료 제공으로 뺀 건수. 0이면 화면·인쇄물에 아무 것도 추가되지 않는다.
   * 조용한 제외를 만들지 않으려고 남긴다 — 고객이 발송결과 건수와 청구 수량을 대조할 때
   * 차이가 설명돼야 한다(설계 §6).
   */
  freeCount?: number;
  /**
   * 수량 칸에 대신 쓸 문구. 요금제는 `9일 / 31일` 형태다 —
   * 없으면 청구서가 `0건 × ₩350,000 = ₩101,613`이라는 거짓 산식을 인쇄한다.
   */
  quantityText?: string;
  /** 요금제 줄의 일할 구간 일수 / 그 달 일수. 화면이 산식을 다시 검산할 때 쓴다 */
  planDays?: number;
  planMonthDays?: number;
}

const CHANNEL_LABEL: Record<string, string> = {
  web: '', agent: '에이전트 ', test: '', spam: '', extra: '',
};

/**
 * 항목명 — 유형 축(`billing-types.ts`)의 표시명을 그대로 쓰고, **이 문서에서만 다른 문구만** 덮어쓴다.
 *
 * ★ 2026-07-29 그 전에는 여기에 유형 목록이 통째로 복제돼 있었다(순서 배열까지 둘째 복제).
 *   유형을 늘릴 때 이 파일을 잊으면 청구서에서 그 줄의 항목명이 비고 정렬이 맨 뒤로 밀린다.
 *   축에서 파생하면 잊을 수가 없다. 스팸 문구만 인쇄물 유지를 위해 예외로 남긴다.
 */
const TYPE_LABEL: Record<string, string> = {
  ...Object.fromEntries(BILLING_TYPES.map((t) => [t.key, t.label])),
  SPAM_SMS: '스팸필터 SMS', SPAM_LMS: '스팸필터 LMS',
  // ★ 2026-07-30 080·부가서비스·최소과금 청구(서수란 접수). 내부 키(EXTRA_*)는 고객에게 보일 값이 아니다.
  EXTRA_080_FEE: '080 번호 이용료', EXTRA_080_SVC: '080 부가서비스', EXTRA_080_CALL: '080 통화료',
  EXTRA_MANUAL: '부가서비스', EXTRA_BASE_FEE: '기본요금',
};

/**
 * ★ 2026-10-16 2쪽 일자별 상세·관리자 정산 모달의 **좁은 유형 칸** 이름(B-1016-1).
 * 축의 짧은 이름(BILLING_TYPES.shortLabel) → 없으면 위 긴 이름. 추가 항목(EXTRA_*)은 축에 없어 여기만 둔다.
 * 옛: PDF 2쪽(`billing-pdf.ts typeLabel`)과 화면(`AdminDashboard billingTypeLabel`)이 각자 라벨표를 들고 있어
 *   유형을 늘리면 1쪽만 바뀌었다(대체발송 「정산서 반영 안 됨」 · PDF 2쪽 브랜드 줄은 내부 키가 그대로 인쇄됐다).
 *   기준 = 고객이 받아 온 PDF 2쪽 표기(화면이 그쪽을 따른다).
 */
const DETAIL_TYPE_LABEL: Record<string, string> = {
  ...TYPE_LABEL,
  ...Object.fromEntries(BILLING_TYPES.flatMap((t) => (t.shortLabel ? [[t.key, t.shortLabel] as const] : []))),
  EXTRA_080_FEE: '080 이용료',
};

/** ★ 2026-10-16 유형키 → 긴 이름(1쪽 항목 · 차단 문구). 모르는 키는 그대로(드러나야 고친다) */
export function billingTypeLabel(typeKey: string): string {
  return TYPE_LABEL[typeKey] || String(typeKey || '');
}

/**
 * ★ 2026-10-16 (순수) 상세 행 → 좁은 유형 칸 문구. PDF 2쪽·정산 상세 응답(`type_label`)이 이 함수 하나를 쓴다.
 * 요금제 = 플랜 코드(`PLAN_` 접두는 내부 키) · 추가 항목 = 입력한 항목명(서수란 0916 접수) · 그 밖 = 짧은 이름.
 */
export function billingDetailTypeLabel(item: { channel?: any; message_type?: any; item_label?: any }): string {
  const key = String(item?.message_type || '');
  if (String(item?.channel || 'web') === 'plan') return key.replace(/^PLAN_/, '');
  const extraLabel = String(item?.item_label ?? '').trim();   // 한 줄 접기는 그리는 쪽(PDF toSingleLine)이 한다
  return extraLabel || DETAIL_TYPE_LABEL[key] || key;
}

const CHANNEL_ORDER = ['plan', 'web', 'agent', 'test', 'spam', 'extra'];
const TYPE_ORDER = BILLING_TYPES.map((t) => t.key);

/**
 * 항목명.
 *
 * ★ 2026-07-26 요금제 줄에는 **적용 구간을 붙인다**(Codex 3차 MEDIUM).
 *   6월분·7월분처럼 같은 플랜이 두 구간으로 나오면(일할 분모가 달마다 달라 반드시 나뉜다)
 *   이름이 같아서 어느 줄이 어느 달인지 알 수 없고, 고객이 일할 금액을 검산할 수 없다.
 */
export function invoiceLineLabel(channel: string, typeKey: string, period?: { from: string; days: number }): string {
  // 요금제 행은 `PLAN_<플랜코드>`로 들어온다.
  if (channel === 'plan') {
    const code = String(typeKey || '').replace(/^PLAN_/, '');
    const base = code ? `요금제 ${code}` : '요금제';
    if (period && period.from && period.days > 0) {
      const to = shiftDayKey(period.from, period.days - 1);
      return `${base} (${period.from.slice(5, 10)}~${to.slice(5, 10)})`;
    }
    return base;
  }
  const ch = CHANNEL_LABEL[channel] ?? `${channel} `;
  const ty = TYPE_LABEL[typeKey] || typeKey;
  return `${ch}${ty}`;
}

/**
 * (순수) `billing_items` 행 → 청구서 항목 줄.
 * 수량 0인 줄은 만들지 않는다 — 청구서에 0건 항목이 늘어서면 읽기 어렵다.
 * ★ 2026-12-11 C184 `unit` = 항목줄 절사 단위(1 · 10 · 기본 1 = 지금 동작). 발행 행이 있으면 `invoiceLinesOfBilling` 으로 부른다.
 */
export function buildInvoiceLines(items: any[], unit: unknown = 1): InvoiceLine[] {
  const acc = new Map<string, InvoiceLine>();
  for (const it of items || []) {
    const channel = String(it?.channel || 'web');
    const typeKey = String(it?.message_type || '');
    const unitPrice = Number(it?.unit_price) || 0;
    // ★ 2026-08-05 청구 수량은 **성공 − 무료 공제**다. `success_count`는 실제 성공 건수 그대로 저장돼
    //   2페이지 상세가 발송결과와 대조되고, 여기서만 청구분으로 좁힌다.
    //   `amount`도 이미 같은 수량으로 계산돼 있어(priceBillingRows) `수량 × 단가 = 금액`이 참으로 유지된다.
    const freeCount = Math.max(0, Number(it?.free_count) || 0);
    // ★ 2026-08-05 청구 수량 정의는 CT 하나(`billableQuantity`)가 소유한다 — 하한·부호 규약 포함.
    const count = billableQuantity(it);
    const amount = Number(it?.amount) || 0;
    // 건너뛰기 조건은 종전 계약 그대로 둔다(수량 0 이하 **그리고** 금액 0). 무료만 있는 줄은 남긴다.
    if (count <= 0 && amount === 0 && freeCount <= 0) continue;

    // ★ 2026-07-26 요금제 줄은 **구간마다 한 줄**이다(Codex 3차 MEDIUM 수용).
    //   그 전에는 (채널·유형·단가)만으로 묶어서, 같은 플랜의 6월분 22일치와 7월분 9일치가 한 줄로 합쳐졌고
    //   수량 문구는 **먼저 온 구간 것만** 남았다. 금액은 두 구간 합인데 문구는 한 구간이라
    //   "22일 / 30일"이라고 적힌 줄에 다음 달 요금이 함께 들어가는 거짓 산식이 된다.
    //   일할 분모가 달마다 달라서 애초에 합칠 수 있는 줄이 아니다.
    //   발송 줄은 일자 축으로 합치는 게 맞으므로 이 조각이 빈 문자열이다.
    const planKeyPart = channel === 'plan' ? String(it?.item_date ?? '').slice(0, 10) : '';
    // ★ 2026-09-16 추가 항목의 **이름도 그룹 축**이다(서수란 접수 — 수기 부가서비스 항목명).
    //   같은 단가의 "단축 URL 제작"과 "디자인 작업"을 (채널·유형·단가)로만 묶으면 한 줄이 되고
    //   이름은 먼저 온 것만 남는다 — 요금제 구간을 합쳤다가 수량 문구가 거짓이 된 것과 같은 함정이다.
    //   이름이 없는 행(080·옛 발행분)은 빈 문자열이라 종전 그룹과 정확히 같다.
    const itemLabel = channel === 'extra' ? String(it?.item_label ?? '').trim() : '';
    const key = `${channel}\u0000${typeKey}\u0000${unitPrice}\u0000${planKeyPart}\u0000${itemLabel}`;
    if (!acc.has(key)) {
      // 항목명이 있으면 그것이 이 줄의 이름이다 -- 유형키 표시명('부가서비스')은 무엇을 청구하는지 못 말한다.
      const seed: InvoiceLine = { channel, typeKey, label: itemLabel || invoiceLineLabel(channel, typeKey), unitPrice, count: 0, amount: 0 };
      if (channel === 'plan') {
        // ★ 2026-07-26 일수를 **전용 컬럼**에서 읽는다(`billing_items.plan_days`·`plan_month_days`).
        //   그 전에는 발송 수량 컬럼(total_count·fail_count)에 실려서, 같은 컬럼이 채널에 따라 다른 뜻이 되고
        //   PDF 2페이지 '전송'·'실패' 열과 상세 모달 합계에 9·31이 발송 건수처럼 더해졌다(Codex 3차 HIGH).
        const days = Number(it?.plan_days) || 0;
        const monthDays = Number(it?.plan_month_days) || 0;
        seed.itemDate = planKeyPart;
        seed.planDays = days;
        seed.planMonthDays = monthDays;
        seed.label = invoiceLineLabel(channel, typeKey, { from: planKeyPart, days });
        seed.quantityText = monthDays > 0 ? `${days}일 / ${monthDays}일` : `${days}일`;
      }
      acc.set(key, seed);
    }
    const line = acc.get(key)!;
    if (freeCount > 0) line.freeCount = (line.freeCount || 0) + freeCount;
    // ★ 2026-07-30 extra(080 등 월별 항목)는 발송 수량 축이 없어 success_count가 0이다(2페이지 오염 차단 —
    //   요금제와 같은 이유). 0으로 두면 "0건 × ₩9,000 = ₩18,000" 거짓 산식이 인쇄된다.
    // ★ 2026-09-16 수량은 **행이 싣고 온다**(`item_qty`). 그전에는 행 수를 셌는데, 그러려면 원장이
    //   수량만큼 행을 만들어야 해서 반영 현황·상세·PDF가 전부 N줄이었다(서수란 접수).
    //   옛 행·080은 NULL이고 CT가 1로 읽으므로 **기존 발행분의 인쇄 수량이 그대로다.**
    line.count += channel === 'extra' ? normalizeExtraQty(it?.item_qty) : count;
    line.amount += amount;
  }

  const chOrder = (c: string) => {
    const i = CHANNEL_ORDER.indexOf(c);
    return i === -1 ? 99 : i;
  };
  const tyOrder = (t: string) => {
    const i = TYPE_ORDER.indexOf(t);
    return i === -1 ? 99 : i;
  };

  return Array.from(acc.values()).sort((a, b) => {
    if (a.channel !== b.channel) return chOrder(a.channel) - chOrder(b.channel);
    const t = tyOrder(a.typeKey) - tyOrder(b.typeKey);
    if (t !== 0) return t;
    if (a.typeKey !== b.typeKey) return a.typeKey.localeCompare(b.typeKey);
    if (a.unitPrice !== b.unitPrice) return a.unitPrice - b.unitPrice;
    // 요금제는 같은 플랜·같은 단가로 여러 구간이 나온다 — 구간 시작일로 순서를 고정한다(D150-4 계열).
    return String(a.itemDate || '').localeCompare(String(b.itemDate || ''));
  }).map((line) => ({
    // ★ 2026-07-30 원 미만 절사는 **여기, 항목줄에서 1회**다(Harold 정정 — 0726 지시의 원뜻은
    //   "최종 청구 금액의 소수점만 버려라"였는데 일자행마다 절사해 항목표가 수량×단가와 수십 원씩
    //   어긋났다. 서수란 0729 접수). 일자행(billing_items.amount)은 정확값이고, 같은 단가 그룹은
    //   Σ(일자수량×단가) = 총수량×단가라 이 절사값이 정확히 floor(수량×단가)다.
    //   요금제 줄은 구간 단위로 이미 정수라 여기 절사는 무해(멱등)하다.
    // ★ 2026-12-11 C184 같은 자리에서 단위(10)까지 버린다 — 새 절사 지점을 만들지 않는다(설계서 §2).
    ...line,
    amount: floorToUnit(line.amount, unit),
  }));
}

/**
 * ★ 2026-12-11 C184 (순수) 발행 행 → 항목 줄. 행에 적힌 절사 단위(`billings.line_floor_unit`)로 줄을 다시 만든다 —
 * PDF · 메일 · 상세 · 컨펌 메일 · 수량 조정이 이 함수만 부른다(행이 단위를 기억 · 설정을 나중에 바꿔도 낸 문서는 그대로).
 * 칸이 없는 행(ALTER 전 · undefined) = 1.
 */
export function invoiceLinesOfBilling(bil: { line_floor_unit?: unknown } | null | undefined, items: any[]): InvoiceLine[] {
  return buildInvoiceLines(items, normalizeLineFloorUnit(bil?.line_floor_unit));
}

/**
 * ★ 2026-12-11 C184 (순수) PDF 2페이지 조정 행 금액 — 단위 10 일 때만(그 밖 = null · 조정 행 없음).
 * 일자 행은 정확값이라 세로합과 합계(줄 합)가 줄당 10원 미만씩 벌어진다. 그 차이를 한 행으로 적어
 * 「일자 행 + 조정 행 = 합계」 세로합을 지킨다(FEATURE-BILLING §2-2 · Codex 설계 1R #3). 소수 둘째 자리 반올림.
 */
export function lineFloorAdjustment(unit: unknown, totalShown: number, detailSum: number): number | null {
  if (normalizeLineFloorUnit(unit) !== 10) return null;
  return Math.round((Number(totalShown) - Number(detailSum)) * 100) / 100;
}

/** ★ 2026-12-11 C184 (순수) PDF 1페이지 안내 한 줄 — 단위 10 일 때만. */
export function lineFloorNote(unit: unknown): string | null {
  return normalizeLineFloorUnit(unit) === 10 ? '항목 금액은 10원 미만을 절사했습니다.' : null;
}

/**
 * (순수) 발행 시점의 메모리 항목(PricedBillingItem 모양) → `buildInvoiceLines` 입력 행.
 * 발행(billing-issue)과 표시(PDF·메일·화면)가 **같은 그룹핑·같은 절사**를 쓰게 하는 어댑터다 —
 * 헤더 공급가액이 항목줄 절사 합에서 파생되므로, 그룹핑 코드가 둘이면 언젠가 1원이 갈라진다.
 */
export function invoiceRowFromPricedItem(it: {
  channel: string;
  typeKey: string;
  itemDate?: string | null;
  unitPrice: number;
  success?: number;
  amount: number;
  planDays?: number | null;
  planMonthDays?: number | null;
  /** ★ 2026-08-05 무료 제공 공제분 — 발행 시점 계산과 저장 후 표시가 같은 수량을 보게 한다 */
  freeCount?: number;
  /** ★ 2026-09-16 추가 항목의 청구 수량·항목명 — 이것이 빠지면 발행 시점 금액과 저장 후 인쇄가 갈린다 */
  itemQty?: number | null;
  itemLabel?: string | null;
}): any {
  return {
    channel: it.channel,
    message_type: it.typeKey,
    item_date: it.itemDate ?? null,
    unit_price: it.unitPrice,
    success_count: Number(it.success) || 0,
    amount: it.amount,
    plan_days: it.planDays ?? null,
    plan_month_days: it.planMonthDays ?? null,
    free_count: Number(it.freeCount) || 0,
    item_qty: it.itemQty ?? null,
    item_label: it.itemLabel ?? null,
  };
}

/**
 * (순수) 항목줄 텍스트를 **HTML 메일 본문에 넣을 수 있는 형태**로 만든다. (★ 2026-09-16)
 *
 * 그전에는 항목명이 전부 코드가 만든 고정 문자열(`SMS`·`080 번호 이용료`)이라 그냥 끼워 넣어도 됐다.
 * 수기 부가서비스가 생기면서 **사람이 적은 값**(`item_label`)이 이 자리에 들어온다 —
 * `A & B 제작`의 `&`나 `<`가 그대로 나가면 메일 본문이 깨지거나 태그로 먹힌다.
 * 값을 바꾸지 않고(입력에서 지우면 청구 항목명이 조용히 달라진다) **넣는 쪽에서** 막는다.
 */
export function escapeInvoiceHtml(value: any): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** (순수) 항목 묶음의 청구 합 = 절사된 항목줄들의 정수 합. 헤더·장 공급가액이 이 값에서 파생된다. */
export function sumFlooredInvoiceLines(items: Array<Parameters<typeof invoiceRowFromPricedItem>[0]>, unit: unknown = 1): number {
  return buildInvoiceLines(items.map(invoiceRowFromPricedItem), unit).reduce((s, l) => s + (Number(l.amount) || 0), 0);
}

/**
 * ★ 2026-12-11 C184 (순수) 장별 금액 — 발행 코어가 장마다 저장하는 값과 미리보기 합이 **이 한 함수**에서 나온다.
 * 공급가 = 그 장의 절사 항목줄 합(회사 설정 단위) + 공통 장(carriesCompanyItems)이면 AI 크레딧 · 부가세 = 장마다 vatOfSupply.
 * 장은 둘 다 `splitBillingSheets` 가 나눈다. 미리보기가 공급가 · 부가세를 따로 셈해 계정별 발행과 두 번 갈렸다
 * (Codex 설계 1R #2 공급가 · 구현 1R #2 부가세) — 금액 계산을 여기 하나로 모은다.
 */
export function sheetAmountsOf(
  sheets: Array<{ items: Array<Parameters<typeof invoiceRowFromPricedItem>[0]>; carriesCompanyItems: boolean }>,
  unit: unknown,
  aiCreditSupply: number,
): Array<{ supply: number; vat: number }> {
  return sheets.map((sh) => {
    const supply = sumFlooredInvoiceLines(sh.items, unit) + (sh.carriesCompanyItems ? (Number(aiCreditSupply) || 0) : 0);
    return { supply, vat: vatOfSupply(supply) };
  });
}

export interface InvoiceLineCheck {
  ok: boolean;
  linesSum: number;
  aiCreditSupply: number;
  subtotal: number;
  diff: number;
}

/**
 * (순수) 항목 줄 합 + AI 크레딧 = 헤더 공급가액.
 *
 * PDF·이메일이 고객에게 나가기 **전에** 검사한다. 이메일은 회수가 안 된다.
 * 기존 발행분도 통과해야 하므로 AI 크레딧은 반드시 더한다 —
 * 크레딧은 발송이 아니라 `billing_items` 행이 없다.
 */
export function checkInvoiceLinesAgainstHeader(
  lines: InvoiceLine[],
  aiCreditSupply: number,
  subtotal: number,
): InvoiceLineCheck {
  const linesSum = (lines || []).reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const credit = Number(aiCreditSupply) || 0;
  const sub = Number(subtotal) || 0;
  const diff = linesSum + credit - sub;
  return { ok: Math.abs(diff) < 0.005, linesSum, aiCreditSupply: credit, subtotal: sub, diff };
}
