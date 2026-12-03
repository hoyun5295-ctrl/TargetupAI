/**
 * ★ 2026-12-03 R118 — 게이트웨이 원본 MsgType 별칭(F = 이미지 없는 친구톡 코드 → G = 브랜드메시지(친구))
 * 설계서 docs/2026-12-03-agent-friendtalk-f-brand-design.md §5 · 접수 = 여미지(B0227) 11월 정산 생성 막힘(서수란 1203)
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { BILLING_TYPES, canonicalAgentMsgType } from '../billing-types';
import { agentTypeLabel, groupStoreRows } from '../pay-stats';
import { agentUsageKey, rollupAgentRowsForBilling, priceBillingRows } from '../send-usage-aggregation';

const SRC = path.resolve(__dirname, '../..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'node_modules') out.push(...sourceFiles(p)); continue; }
    if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

describe('R118 게이트웨이 원본 MsgType 별칭', () => {
  it('T1 계약 — 원본 MsgType 을 읽는 줄은 전부 canonicalAgentMsgType 를 지난다(소스에서 뽑음)', () => {
    const hits: { at: string; line: string }[] = [];
    for (const f of sourceFiles(SRC)) {
      fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
        const t = line.trim();
        if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
        if (/\.MsgType\b/.test(line)) hits.push({ at: `${path.relative(SRC, f)}:${i + 1}`, line: t });
      });
    }
    expect(hits.length).toBeGreaterThanOrEqual(5); // 빈 통과 금지(pay-stats 다섯 곳)
    expect(hits.filter((h) => !h.line.includes('canonicalAgentMsgType('))).toEqual([]);
  });

  it('T2 별칭 표 — 어떤 agentCode 와도 겹치지 않고 서로 겹치지 않는다 · F → G', () => {
    const codes = new Set(BILLING_TYPES.map((t) => t.agentCode).filter(Boolean));
    const aliases = BILLING_TYPES.flatMap((t) => t.agentAliasCodes || []);
    expect(aliases.filter((a) => codes.has(a))).toEqual([]);
    expect(new Set(aliases).size).toBe(aliases.length);
    expect(BILLING_TYPES.find((t) => t.key === 'BRAND')?.agentAliasCodes).toEqual(['F']);
  });

  it('T3 canonicalAgentMsgType — 별칭만 바꾸고 나머지는 다듬기만', () => {
    expect(canonicalAgentMsgType(' f ')).toBe('G');
    expect(canonicalAgentMsgType('F')).toBe('G');
    expect(canonicalAgentMsgType('G')).toBe('G');
    expect(canonicalAgentMsgType('GN')).toBe('GN');
    expect(canonicalAgentMsgType('X')).toBe('X');
    expect(canonicalAgentMsgType('#')).toBe('#');
    expect(canonicalAgentMsgType(' s ')).toBe('S');
    expect(canonicalAgentMsgType('')).toBe('');
    expect(canonicalAgentMsgType(null)).toBe('');
    expect(canonicalAgentMsgType(undefined)).toBe('');
  });

  it('T4 청구 유형키 · 이름 — F 는 BRAND · 「브랜드메시지(친구)」', () => {
    expect(agentUsageKey('F')).toBe('BRAND');
    expect(agentUsageKey(' f')).toBe('BRAND');
    expect(agentTypeLabel(canonicalAgentMsgType('F'))).toBe('브랜드메시지(친구)');
  });

  // 같은 날 · 같은 발송ID · 같은 대상ID 의 F 성공 10 + G 성공 5 (도달 불가 합성 행)
  const yeomijiRows = [
    { DestDt: '20261115', CustId: 'B0227', StoreId: '', MsgType: 'F', tot: 11, ok: 10, fl: 1, rd: 0 },
    { DestDt: '20261115', CustId: 'B0227', StoreId: '', MsgType: 'G', tot: 5, ok: 5, fl: 0, rd: 0 },
  ];

  it('T5 대상ID 행 — F · G 가 한 줄(G)로 합쳐진다', () => {
    const rows = groupStoreRows(yeomijiRows, { scope: 'company', view: 'daily' });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ msg_type: 'G', type_label: '브랜드메시지(친구)', sent: 16, success: 15, fail: 1 });
  });

  it('T6 청구 — BRAND 한 줄 15건 × 20원 = 300원 · 막힘 0', () => {
    const store = groupStoreRows(yeomijiRows, { scope: 'company', view: 'daily' });
    const { rows } = rollupAgentRowsForBilling(store, new Set(['B0227']));
    expect(rows.map((r) => [r.typeKey, r.success])).toEqual([['BRAND', 15]]);
    const priced = priceBillingRows(rows, {}, [{
      id: 'agent-price-1', agent_send_id: 'B0227',
      cost_per_sms: null, cost_per_lms: null, cost_per_mms: null, cost_per_kakao: null,
      cost_per_brand: 20, cost_per_brand_nonfriend: null,
    }], 'vat_excluded');
    expect(priced.items.map((i) => [i.typeKey, i.amount])).toEqual([['BRAND', 300]]);
    expect(priced.unbillableTypes).toEqual([]);
    expect(priced.missingAgentPrices).toEqual([]);
  });
});
