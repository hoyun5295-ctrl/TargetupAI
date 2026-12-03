/**
 * C175 A2 — 청구 셈의 부모 시도(한 행 대체) · 설계서 docs/2026-12-03-c175-alimtalk-four-tickets-design.md §3-A2
 *
 * 비토 라인은 대체 문자를 따로 행으로 남기지 않고 부모(K · F) 행 결과만 바꾼다. 청구 식은 그 행을 대체 문자(KS · KL)로 세어
 * 알림톡 시도가 거래내역서 · 발송통계에서 빠졌다(접수 cmx76d9ew3c5djnscp0i0f65q · 크로커다일 11-17 = 알림톡 1197 · 대체 LMS 104).
 * 시도 셈(캠페인 관리 · tallyKakaoFallback)은 같은 행을 두 사실(알림톡 실패 + 대체 결과)로 센다.
 * 처방 = 청구 SQL 이 부모 유형(parent_type)을 함께 내고, 웹 입구(aggregateBillingSendIds)가 한 행 대체마다 부모 실패 덧줄을 붙인다.
 * 기대값 = 운영 MySQL 실측 분포(SMSQ_SEND_15 · 캠페인 84cc9e51) · 설계서 §5 M-1 기대 행.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  aggregateBillingSendIds, expandInrowFallbackRows, billingMsgTypeSql, billingParentTypeSql, MSG_TYPE_TO_USAGE_KEY,
} from '../send-usage-aggregation';
import { FALLBACK_BILLING_CODE_WHEN_SQL, SUCCESS_CODES, PENDING_CODES, tallyKakaoFallback } from '../sms-result-map';
import { testBillingTypeKey } from '../billing-types';

type Row = Record<string, any>;
const counts = (rows: Row[], keyOf: (r: Row) => string) => {
  const out: Record<string, { total: number; success: number; fail: number; pending: number }> = {};
  for (const r of rows) {
    const k = keyOf(r);
    const b = (out[k] ||= { total: 0, success: 0, fail: 0, pending: 0 });
    b.total += Number(r.total_count || 0);
    b.success += Number(r.success_count || 0);
    b.fail += Number(r.fail_count || 0);
    b.pending += Number(r.pending_count || 0);
  }
  return out;
};
const byUsageKey = (rows: Row[]) => counts(rows, (r) => MSG_TYPE_TO_USAGE_KEY[r.msg_type] || String(r.msg_type));

// §5 M-1 기대 행(84cc9e51 · 2026-11-17) — mysql2 는 SUM 을 문자열로 준다
const M1_ROWS: Row[] = [
  { run_id: 'r1', send_date: '2026-11-17', msg_type: 'KL', parent_type: 'K', total_count: 104, success_count: '34', fail_count: '70', pending_count: '0' },
  { run_id: 'r1', send_date: '2026-11-17', msg_type: 'K', parent_type: 'K', total_count: 1197, success_count: '1196', fail_count: '1', pending_count: '0' },
];

describe('① 실측 분포 → 웹 입구(일자축 · 상세축 · 매장 상세가 모두 지남)', () => {
  it('84cc9e51 = 카카오알림톡 1301 · 1196 · 105 / LMS(대체발송) 104 · 34 · 70', async () => {
    const agg = async () => M1_ROWS.map((r) => ({ ...r }));
    const rows = await aggregateBillingSendIds(['T'], { eventIds: ['r1'], periodCampaignIds: [] }, agg, '2026-11-01', '2026-11-30');
    const c = byUsageKey(rows);
    expect(c.KAKAO).toEqual({ total: 1301, success: 1196, fail: 105, pending: 0 });
    expect(c.LMS_FB).toEqual({ total: 104, success: 34, fail: 70, pending: 0 });
    // 덧줄은 같은 run · 일자에 붙는다(상세축 계정 · 매장 귀속이 run_id 로 간다)
    expect(rows.every((r) => r.run_id === 'r1' && r.send_date === '2026-11-17')).toBe(true);
  });
  it('옛 모양(자식 L 행 · 부모 K 행 따로) = 덧줄 없음', () => {
    const rows = [
      { msg_type: 'KL', parent_type: 'L', total_count: 5, success_count: '5', fail_count: '0', pending_count: '0' },
      { msg_type: 'K', parent_type: 'K', total_count: 10, success_count: '5', fail_count: '5', pending_count: '0' },
    ];
    expect(expandInrowFallbackRows(rows)).toEqual(rows);
  });
  it('브랜드 친구 · 비친구 부모 = 그 브랜드 줄에 실패', () => {
    const c = byUsageKey(expandInrowFallbackRows([
      { msg_type: 'KS', parent_type: 'F', total_count: 3, success_count: '2', fail_count: '1', pending_count: '0' },
      { msg_type: 'KL', parent_type: 'FN', total_count: 4, success_count: '0', fail_count: '4', pending_count: '0' },
    ]));
    expect(c.BRAND).toEqual({ total: 3, success: 0, fail: 3, pending: 0 });
    expect(c.BRAND_NF).toEqual({ total: 4, success: 0, fail: 4, pending: 0 });
    expect(c.SMS_FB).toEqual({ total: 3, success: 2, fail: 1, pending: 0 });
    expect(c.LMS_FB).toEqual({ total: 4, success: 0, fail: 4, pending: 0 });
  });
});

describe('② 성공 불변 = 유형마다 성공 · 대기 같음(금액 · 무료 배분 · 수량 조정 · 두 축 대조가 성공만 본다)', () => {
  it('섞인 행 묶음 300개', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const types = [['K', 'K'], ['KS', 'K'], ['KL', 'K'], ['KS', 'F'], ['KL', 'FN'], ['KL', 'L'], ['KS', 'S'], ['F', 'F'], ['FN', 'FN'], ['S', 'S'], ['L', 'L'], ['M', 'M']];
    const rows = Array.from({ length: 300 }, () => {
      const [msg_type, parent_type] = types[rnd(types.length)];
      const s = rnd(50); const f = rnd(50); const p = msg_type.startsWith('K') && msg_type !== 'K' ? 0 : rnd(5);
      return { msg_type, parent_type, total_count: s + f + p, success_count: String(s), fail_count: String(f), pending_count: String(p) };
    });
    const before = byUsageKey(rows);
    const after = byUsageKey(expandInrowFallbackRows(rows));
    for (const k of Object.keys(after)) {
      expect(after[k].success, k).toBe(before[k]?.success ?? 0);
      expect(after[k].pending, k).toBe(before[k]?.pending ?? 0);
    }
  });
});

describe('③ 소스 계약 — 부모 식 · 입구 하나', () => {
  const src = readFileSync(join(__dirname, '..', 'send-usage-aggregation.ts'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const fnBody = (name: string) => {
    const start = src.indexOf(`export async function ${name}(`);
    expect(start, name).toBeGreaterThan(-1);
    const rest = src.slice(start);
    return rest.slice(0, rest.search(/\r?\n\}\r?\n/));
  };
  it('청구 식 = 대체 갈래 + 부모 식(한 식을 둘로 나눈 것)', () => {
    for (const friend of [true, false]) {
      expect(billingMsgTypeSql(friend)).toBe(billingParentTypeSql(friend).replace(/^CASE /, `CASE ${FALLBACK_BILLING_CODE_WHEN_SQL} `));
      expect(billingParentTypeSql(friend)).not.toContain('k_oriseq');
    }
  });
  it.each(['smsAggByRunDateType', 'smsAggByDateType', 'testSmsAggByUserDateType'])('%s = parent_type SELECT · GROUP BY 식 그대로', (fn) => {
    const body = fnBody(fn);
    expect(body).toContain('const parentType = billingParentTypeSql(friendTables.has(t));');
    expect(body).toContain('${parentType} AS parent_type');
    expect(body).toMatch(/GROUP BY [^`]*\$\{parentType\}/);
    expect(body).not.toMatch(/GROUP BY [^`]*\bparent_type\b/);
  });
  it('웹 입구가 덧줄 CT 를 부르고 · 테스트 축은 부르지 않는다', () => {
    expect(fnBody('aggregateBillingSendIds')).toContain('return expandInrowFallbackRows(out);');
    expect((src.match(/expandInrowFallbackRows\(/g) || []).length).toBe(1);   // 부르는 곳 = 입구 한 곳(정의는 <T 꼴이라 안 잡힘)
  });
});

/** 청구 식 WHEN 갈래를 기계로 뽑아 한 행에 적용(첫 참에서 멈춤) — SQL 과 같은 판정으로 SQL 결과 꼴을 만든다 */
function billingCodeOf(msgType: string, code: number): string | null {
  const re = /WHEN msg_type IN \(([^)]*)\) AND status_code (?:= (\d+)|BETWEEN (\d+) AND (\d+)) THEN '(\w+)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(FALLBACK_BILLING_CODE_WHEN_SQL))) {
    if (!m[1].split(',').map((s) => s.trim().replace(/'/g, '')).includes(msgType)) continue;
    if (m[2] != null ? code === Number(m[2]) : code >= Number(m[3]) && code <= Number(m[4])) return m[5];
  }
  return null;
}
function sqlShape(raw: Array<{ msg_type: string; status_code: number; cnt: number }>): Row[] {
  const g = new Map<string, Row>();
  for (const r of raw) {
    const msg_type = billingCodeOf(r.msg_type, r.status_code) ?? r.msg_type;
    const k = `${msg_type}|${r.msg_type}`;
    const b = g.get(k) ?? { msg_type, parent_type: r.msg_type, total_count: 0, success_count: 0, fail_count: 0, pending_count: 0 };
    b.total_count += r.cnt;
    if (SUCCESS_CODES.includes(r.status_code)) b.success_count += r.cnt;
    else if (PENDING_CODES.includes(r.status_code)) b.pending_count += r.cnt;
    else b.fail_count += r.cnt;
    g.set(k, b);
  }
  return [...g.values()];
}

describe('④ 시도 셈과 청구 셈이 같은 행 묶음에서 같다', () => {
  it('84cc9e51 원 행 + 대체 SMS · 대기 섞음', () => {
    const raw = [
      { msg_type: 'K', status_code: 1800, cnt: 1196 },
      { msg_type: 'K', status_code: 7831, cnt: 34 },
      { msg_type: 'K', status_code: 32008, cnt: 43 },
      { msg_type: 'K', status_code: 33006, cnt: 13 },
      { msg_type: 'K', status_code: 39002, cnt: 12 },
      { msg_type: 'K', status_code: 33000, cnt: 2 },
      { msg_type: 'K', status_code: 9404, cnt: 1 },
      { msg_type: 'K', status_code: 7830, cnt: 6 },
      { msg_type: 'K', status_code: 41001, cnt: 3 },
      { msg_type: 'K', status_code: 100, cnt: 2 },
    ];
    const t = tallyKakaoFallback(raw);
    const c = byUsageKey(expandInrowFallbackRows(sqlShape(raw)));
    expect(c.KAKAO).toEqual({ total: t.total, success: t.success, fail: t.fail, pending: t.pending });
    expect(c.LMS_FB).toEqual(t.fallback.LMS);
    expect(c.SMS_FB).toEqual(t.fallback.SMS);
  });
});

describe('⑤ 테스트 축 = 덧줄 없음 · 대체 판정은 같은 청구 식', () => {
  it('브랜드 테스트 F + 7831 · F + 32008 = 테스트 LMS 2 · 1 · 1 · 테스트 브랜드 0', () => {
    const rows = sqlShape([{ msg_type: 'F', status_code: 7831, cnt: 1 }, { msg_type: 'F', status_code: 32008, cnt: 1 }]);
    const c = counts(rows, (r) => testBillingTypeKey(r.msg_type));
    expect(c.TEST_LMS).toEqual({ total: 2, success: 1, fail: 1, pending: 0 });
    expect(c.TEST_BRAND).toBeUndefined();
  });
});
