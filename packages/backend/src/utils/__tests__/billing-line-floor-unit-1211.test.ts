// replaces: none
/**
 * C184 거래내역서 원단위 절사(항목줄 10원 단위) — 순수 계약
 * 설계서 docs/2026-12-11-billing-line-floor-unit-design.md §2 · §3 · §7. 기대값 = 설계서 §1 서버 실측(한라 11월) · §2 증명.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { floorWon, floorToUnit, normalizeLineFloorUnit, vatOfSupply } from '../money';
import {
  buildInvoiceLines, sumFlooredInvoiceLines, invoiceLinesOfBilling, sheetAmountsOf,
  lineFloorNote, lineFloorAdjustment,
} from '../billing-invoice-lines';
import { splitBillingSheets } from '../send-usage-aggregation';
import { upsertCompanyBillingSettings } from '../billing-settings';
import { renderBillingStatementPdf } from '../billing-pdf';

// 설계서 §1 = 한라 11월 발행분 e1660da3 의 항목줄(에이전트 SMS · LMS · 알림톡)
const HALLA_NOV = [
  { channel: 'agent', message_type: 'SMS', unit_price: 8.5, success_count: 102, amount: 867 },
  { channel: 'agent', message_type: 'LMS', unit_price: 26, success_count: 8619, amount: 224094 },
  { channel: 'agent', message_type: 'KAKAO', unit_price: 5, success_count: 86442, amount: 432210 },
];
const perLineVat = (amounts: number[]) => amounts.reduce((s, a) => s + floorWon(a * 0.1), 0);

describe('C184 단위 값 · 버리기', () => {
  it('정규화 = 숫자 10 · 문자열 10 만 10 · 그 밖 1(to_jsonb ->> 는 문자열을 준다 · Codex 설계 1R #1)', () => {
    expect([10, '10', 1, '1', null, undefined, 5, 100, 'x', NaN].map(normalizeLineFloorUnit))
      .toEqual([10, 10, 1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it('단위 1 = floorWon 과 같은 값(지금 동작)', () => {
    for (const v of [0, -0.4, 53816.4, 5039.9999999, 867, 224094.7, '1011.5', null, undefined, 1e9 + 0.99]) {
      expect(floorToUnit(v as any, 1)).toBe(floorWon(v as any));
    }
  });

  it('단위 10 = 원 미만 버린 뒤 10원 미만 버림 · 음수 0', () => {
    expect(floorToUnit(867, 10)).toBe(860);
    expect(floorToUnit(224094, 10)).toBe(224090);
    expect(floorToUnit(432210, 10)).toBe(432210);
    expect(floorToUnit(5039.9999999, 10)).toBe(5040);
    expect(floorToUnit(9.99, 10)).toBe(0);
    expect(floorToUnit(-15, 10)).toBe(0);
  });
});

describe('C184 한라 11월 재현(설계서 §1 · §2)', () => {
  it('단위 1 = 지금 인쇄 657,171 / 65,717 · 줄마다 부가세 합 65,716 → 1원 차이(접수 그대로)', () => {
    const lines = buildInvoiceLines(HALLA_NOV);
    const amounts = lines.map((l) => l.amount);
    expect(amounts).toEqual([867, 224094, 432210]);
    const supply = amounts.reduce((s, a) => s + a, 0);
    expect([supply, vatOfSupply(supply), perLineVat(amounts)]).toEqual([657171, 65717, 65716]);
  });

  it('단위 10 = 860 · 224,090 · 432,210 → 657,160 / 65,716 / 722,876 · 줄마다 부가세 합도 65,716', () => {
    const amounts = buildInvoiceLines(HALLA_NOV, 10).map((l) => l.amount);
    expect(amounts).toEqual([860, 224090, 432210]);
    const supply = amounts.reduce((s, a) => s + a, 0);
    expect([supply, vatOfSupply(supply), supply + vatOfSupply(supply), perLineVat(amounts)]).toEqual([657160, 65716, 722876, 65716]);
  });

  it('성질 = 장마다 10의 배수 줄 + 많아야 한 줄(AI 크레딧) → 줄마다 부가세 합 = 공급가액 부가세(1,000벌)', () => {
    let seed = 12_11;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let k = 0; k < 1000; k++) {
      const n = 1 + Math.floor(rnd() * 12);
      const raw = Array.from({ length: n }, () => ({
        channel: 'web', message_type: `T${Math.floor(rnd() * 1000)}`, unit_price: Math.round(rnd() * 3000) / 100,
        success_count: Math.floor(rnd() * 100000), amount: 0,
      })).map((r) => ({ ...r, amount: r.success_count * r.unit_price }));
      const amounts = buildInvoiceLines(raw, 10).map((l) => l.amount);
      if (rnd() < 0.5) amounts.push(Math.floor(rnd() * 5_000_000));   // AI 크레딧 줄(항목줄 밖 · 단위 미적용)
      const supply = amounts.reduce((s, a) => s + a, 0);
      expect(perLineVat(amounts)).toBe(vatOfSupply(supply));
    }
  });
});

describe('C184 발행 행 → 줄 · 장별 공급가 · PDF 문구', () => {
  it('invoiceLinesOfBilling = 행에 적힌 단위(칸 없음 · NULL = 1)', () => {
    const sum = (bil: any) => invoiceLinesOfBilling(bil, HALLA_NOV).reduce((s, l) => s + l.amount, 0);
    expect([sum({ line_floor_unit: 10 }), sum({ line_floor_unit: '10' }), sum({ line_floor_unit: 1 }), sum({}), sum(null), sum({ line_floor_unit: 5 })])
      .toEqual([657160, 657160, 657171, 657171, 657171, 657171]);
  });

  it('계정별 미리보기 = 발행 장 금액 합(Codex 설계 1R #2 공급가 · 구현 1R #2 부가세 · 8.5원 × 14 · 88 건 두 계정)', () => {
    const it8 = (userId: string, success: number) => ({ channel: 'web', typeKey: 'SMS', unitPrice: 8.5, success, amount: success * 8.5, userId }) as any;
    const items = [it8('00000000-0000-0000-0000-0000000000a1', 14), it8('00000000-0000-0000-0000-0000000000a2', 88)];
    const sum = (rows: Array<{ supply: number; vat: number }>) => rows.reduce((s, r) => [s[0] + r.supply, s[1] + r.vat], [0, 0]);
    // 단위 1 = 장 119 / 11 · 748 / 74 · 공통 0 → 867 / 85(합계 한 번이면 86 · 실제 발행 장 합은 85)
    expect(sheetAmountsOf(splitBillingSheets(items, 'by_user') as any, 1, 0)).toEqual([{ supply: 119, vat: 11 }, { supply: 748, vat: 74 }, { supply: 0, vat: 0 }]);
    expect(sum(sheetAmountsOf(splitBillingSheets(items, 'by_user') as any, 1, 0))).toEqual([867, 85]);
    // 단위 10 = 110 / 11 · 740 / 74
    expect(sum(sheetAmountsOf(splitBillingSheets(items, 'by_user') as any, 10, 0))).toEqual([850, 85]);
    // AI 크레딧 = 공통 장에만 · 그 장 부가세에 포함
    expect(sheetAmountsOf(splitBillingSheets(items, 'by_user') as any, 10, 1005)[2]).toEqual({ supply: 1005, vat: 100 });
    expect(sheetAmountsOf(splitBillingSheets(items, 'combined') as any, 10, 1005)).toEqual([{ supply: 860 + 1005, vat: 186 }]);
    // 단위 1 · combined = 종전 미리보기 식(sumFlooredInvoiceLines 한 번 + 크레딧 · 부가세 한 번)과 같은 값
    const old = sumFlooredInvoiceLines(items) + 1005;
    expect(sheetAmountsOf(splitBillingSheets(items, 'combined') as any, 1, 1005)).toEqual([{ supply: old, vat: vatOfSupply(old) }]);
  });

  it('PDF 2페이지 조정 행 = 단위 10 일 때만 · 일자 행 + 조정 = 합계(한라 11월 −11)', () => {
    expect(lineFloorAdjustment(10, 657160, 657171)).toBe(-11);
    expect(lineFloorAdjustment('10', 1000, 1009.25)).toBe(-9.25);
    expect(lineFloorAdjustment(1, 657171, 657171.4)).toBeNull();
    expect(lineFloorAdjustment(undefined, 1, 2)).toBeNull();
  });

  it('PDF 그리기 = 단위 10(안내 줄 · 조정 행) · 단위 1 둘 다 끝까지 그려진다', async () => {
    for (const unit of [10, 1]) {
      const bil = {
        id: '11111111-1111-1111-1111-111111111184', company_name: '절사 시험', billing_year: 2026, billing_month: 11,
        billing_start: '2026-10-31', billing_end: '2026-11-29', ai_credit_supply: 0, user_name: null, line_floor_unit: unit,
        subtotal: unit === 10 ? 657160 : 657171, vat: unit === 10 ? 65716 : 65717, total_amount: unit === 10 ? 722876 : 722888,
      };
      const items = HALLA_NOV.map((r) => ({ ...r, item_date: '2026-11-01', count: r.success_count, agent_send_id: null, user_id: null }));
      const { pdfPath } = await renderBillingStatementPdf(bil, items);
      expect(readFileSync(pdfPath).subarray(0, 4).toString('latin1')).toBe('%PDF');
      unlinkSync(pdfPath);
    }
  });

  it('PDF 1페이지 안내 = 단위 10 일 때만', () => {
    expect(lineFloorNote(10)).toBe('항목 금액은 10원 미만을 절사했습니다.');
    expect(lineFloorNote(1)).toBeNull();
    expect(lineFloorNote(null)).toBeNull();
  });
});

describe('C184 설정 CT 쓰기', () => {
  const fakeDb = () => { const calls: any[] = []; return { calls, query: async (sql: string, params: any[]) => { calls.push({ sql, params }); return { rows: [] }; } }; };
  const base = { issueScope: 'combined', taxbillDayPolicy: 'last_day' };

  it('미전송 = 보존(CASE 플래그 false) · 1 · 10 = 그 값 저장', async () => {
    const db = fakeDb();
    await upsertCompanyBillingSettings(db, '00000000-0000-0000-0000-0000000000c1', { ...base });
    await upsertCompanyBillingSettings(db, '00000000-0000-0000-0000-0000000000c1', { ...base, lineFloorUnit: 10 });
    await upsertCompanyBillingSettings(db, '00000000-0000-0000-0000-0000000000c1', { ...base, lineFloorUnit: 1 });
    expect(db.calls.map((c) => c.params.slice(8))).toEqual([[1, false], [10, true], [1, true]]);
    expect(db.calls[0].sql).toContain('line_floor_unit        = CASE WHEN $10 THEN EXCLUDED.line_floor_unit ELSE company_billing_settings.line_floor_unit END');
  });

  it('1 · 10 밖 = 400(쿼리 0)', async () => {
    const db = fakeDb();
    for (const bad of [5, 0, NaN, 100]) {
      await expect(upsertCompanyBillingSettings(db, '00000000-0000-0000-0000-0000000000c1', { ...base, lineFloorUnit: bad }))
        .rejects.toMatchObject({ status: 400, code: 'BILLING_SETTING_INVALID' });
    }
    expect(db.calls).toHaveLength(0);
  });
});

describe('C184 소비처 계약 — 발행 행으로 줄을 다시 만드는 곳은 전부 invoiceLinesOfBilling', () => {
  const SRC = resolve(__dirname, '..', '..');
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === '__tests__' || f === 'node_modules' ? [] : walk(p);
    return /\.ts$/.test(f) && !/\.test\.ts$/.test(f) ? [p] : [];
  });

  it('운영 코드의 buildInvoiceLines( 직접 호출 = billing-invoice-lines.ts 안뿐', () => {
    const hits = walk(SRC).filter((p) => !p.endsWith('billing-invoice-lines.ts'))
      .filter((p) => /buildInvoiceLines\(/.test(readFileSync(p, 'utf8')))
      .map((p) => relative(SRC, p).replace(/\\/g, '/'));
    expect(hits).toEqual([]);
  });

  it('발행 코어 · 미리보기 = 같은 장별 공급가 CT · 발행 행에 단위 기록', () => {
    const issue = readFileSync(join(SRC, 'utils', 'billing-issue.ts'), 'utf8');
    const route = readFileSync(join(SRC, 'routes', 'billing.ts'), 'utf8');
    expect(issue).toContain('sheetAmountsOf(sheets as any, lineFloorUnit, aiCreditSupply)');
    expect(issue).toMatch(/batch_id, line_floor_unit\n\s*\) VALUES/);
    expect(route).toContain('sheetAmountsOf(splitBillingSheets(previewItems as any, previewScope) as any, lineFloorUnit, aiCreditSupply)');
    expect(route).not.toContain('sumFlooredInvoiceLines(');
  });
});
