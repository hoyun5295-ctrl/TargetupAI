// replaces: none
/**
 * C225 라인 없는 회사 = 어느 길에서도 접수하지 않는다 · 단위 판(★ 2026-12-31 · 설계서 docs/2026-12-31-c225-agent-fallback-line-gate-design.md §4-4)
 *   뿌리 R143 = 라인이 없는데 꺼진 QT 표 1 ~ 9 를 대신 돌려줘, 막는 자리(표 0개면 멈춤)가 한 번도 돌지 못했다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { sendRejectReason } from '../planner-reasons';
import { agencyDispatchRejectOf } from '../agency-send-notify';
import { rollupAgentRowsForBilling, priceBillingRows } from '../send-usage-aggregation';

const h = vi.hoisted(() => {
  process.env.SMS_TABLES = 'SMSQ_SEND_1,SMSQ_SEND_2,SMSQ_SEND_3,SMSQ_SEND_4,SMSQ_SEND_5,SMSQ_SEND_6,SMSQ_SEND_7,SMSQ_SEND_8,SMSQ_SEND_9,SMSQ_SEND_10,SMSQ_SEND_11';
  return { user: null as string[] | null, company: null as string[] | null, bulk: [] as string[][], bito: [['SMSQ_SEND_13']] as string[][], off: [] as string[][] };
});
vi.mock('../../config/database', () => ({
  // 꺼진 그룹의 표가 MySQL 에 있는지 묻는 조회 = 물은 이름이 모두 있다
  mysqlQuery: vi.fn(async (_sql: string, params?: any[]) => (Array.isArray(params?.[0]) ? params![0] : params || []).map((t: string) => ({ TABLE_NAME: t, table_name: t, name: t }))),
  query: vi.fn(async (raw: string) => {
    const sql = String(raw);
    const rows = (list: string[][]) => ({ rows: list.map((sms_tables) => ({ sms_tables })) });
    if (sql.includes('JOIN users u ON u.line_group_id = lg.id') && sql.includes('u.id = $1')) return rows(h.user ? [h.user] : []);
    if (sql.includes('JOIN companies c ON c.line_group_id')) return rows(h.company ? [h.company] : []);
    if (sql.includes('is_active = false') || sql.includes('is_active IS NOT TRUE') || sql.includes('NOT is_active')) return rows(h.off);
    if (sql.includes("group_type = 'bito'")) return rows(h.bito);
    if (sql.includes("group_type = 'bulk'")) return rows(h.bulk);
    return { rows: [] };
  }),
  pool: { connect: vi.fn() },
  default: { connect: vi.fn(), query: vi.fn() },
}));
const fresh = async () => { vi.resetModules(); return import('../sms-queue'); };
beforeEach(() => { Object.assign(h, { user: null, company: null, bulk: [], bito: [['SMSQ_SEND_13']], off: [] }); });

const SRC = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf-8').replace(/\r\n/g, '\n');

describe('L1 라인 → 보낼 표', () => {
  it('라인이 없거나 이름이 전부 잘못됐으면 빈 목록 · 라인 없음', async () => {
    for (const company of [null, [], ['DROP TABLE x']] as Array<string[] | null>) {
      h.company = company;
      const q = await fresh();
      expect(await q.getCompanySmsTables('co', 'u')).toEqual([]);
      expect(await q.hasCompanyLineGroup('co')).toBe(false);
      expect(await q.hasCompanyLineGroup('co', 'u')).toBe(false);
    }
  });
  it('회사 라인 = 적힌 차례 그대로 · 사용자 라인이 있으면 그것이 먼저', async () => {
    h.company = ['SMSQ_SEND_13', 'SMSQ_SEND_14'];
    let q = await fresh();
    expect(await q.getCompanySmsTables('co', 'u')).toEqual(['SMSQ_SEND_13', 'SMSQ_SEND_14']);
    expect(await q.hasCompanyLineGroup('co')).toBe(true);
    h.user = ['SMSQ_SEND_15'];
    q = await fresh();
    expect(await q.getCompanySmsTables('co', 'u')).toEqual(['SMSQ_SEND_15']);
    expect(await q.getCompanySmsTables('co')).toEqual(['SMSQ_SEND_13', 'SMSQ_SEND_14']);
  });
  it('회사는 비고 사용자만 라인이 있으면 = 그 사용자는 보낼 수 있다 · 회사만 보는 옛 검사의 답은 그대로 「없음」', async () => {
    h.user = ['SMSQ_SEND_15'];
    const q = await fresh();
    expect([await q.hasCompanyLineGroup('co', 'u'), await q.hasCompanyLineGroup('co')]).toEqual([true, false]);
  });
});

describe('L7 지난 결과를 찾는 목록은 줄지 않는다', () => {
  it('라인이 없는 회사 · 대량발송 셋을 모두 끔 → QT 1 ~ 9 와 켜진 비토 표가 그대로', async () => {
    h.off = [['SMSQ_SEND_1', 'SMSQ_SEND_2', 'SMSQ_SEND_3'], ['SMSQ_SEND_4', 'SMSQ_SEND_5', 'SMSQ_SEND_6'], ['SMSQ_SEND_7', 'SMSQ_SEND_8', 'SMSQ_SEND_9']];
    const q = await fresh();
    const all = await q.getCompanyAllLiveSmsTables('co', 'u');
    for (let i = 1; i <= 9; i++) expect(all).toContain(`SMSQ_SEND_${i}`);
    expect(all).toContain('SMSQ_SEND_13');
  });
});

describe('L4 공용 접수를 부르는 길 전부(기계 추출)', () => {
  const callers = ['routes', 'utils'].flatMap((d) => readdirSync(join(SRC, d)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => `${d}/${f}`))
    .filter((p) => p !== 'utils/direct-send-core.ts' && /await createDirectSendCampaign\(/.test(read(p)));
  it('부르는 파일 = 일곱(늘면 여기서 걸려 크레딧 차례와 사유를 정한다)', () => {
    expect(callers.sort()).toEqual(['routes/campaigns.ts', 'routes/dm.ts', 'utils/agency-send-worker.ts', 'utils/campaign-split.ts', 'utils/continuous-operator.ts', 'utils/inbound-sms.ts', 'utils/planner-executor.ts']);
  });
  it('공용 접수 = 캠페인 INSERT · 차감보다 먼저 라인을 본다', () => {
    const s = read('utils/direct-send-core.ts');
    const body = s.slice(s.indexOf('export async function createDirectSendCampaign('));
    const gate = body.indexOf('hasCompanyLineGroup(ctx.companyId, ctx.userId)');
    expect(gate).toBeGreaterThan(0);
    expect(gate).toBeLessThan(body.indexOf('CAMPAIGN_INSERT_SQL'));
    expect(gate).toBeLessThan(body.indexOf('prepaidDeduct('));
  });
  it('먼저 크레딧을 걷는 셋 = 걷기 전에 라인을 보거나(DM · 자동마케팅) 그 자리에서 되돌린다(플래너)', () => {
    const dm = read('routes/dm.ts');
    const send = dm.slice(dm.indexOf("dmRouter.post('/:id/send-to-target'"));
    const gate = send.indexOf('hasCompanyLineGroup(companyId, userId)');
    expect(gate).toBeGreaterThan(0);
    for (const later of ['resolveSendPublishFeeGate(', 'publishDmWithPrizes(', 'settleOrUndo(']) expect(gate).toBeLessThan(send.indexOf(later));
    const op = read('utils/continuous-operator.ts');
    const co = op.slice(op.indexOf('async function dispatchProposalSendBody('));
    expect(co.indexOf('hasCompanyLineGroup(companyId, userId)')).toBeGreaterThan(co.indexOf('if (demo) {'));
    expect(co.indexOf('hasCompanyLineGroup(companyId, userId)')).toBeLessThan(co.indexOf('deductCreditOutcome({'));
    // 플래너 = 접수 함수가 캠페인을 만들기 시작했다고 알리기 전의 실패는 까닭과 상관없이 접수 안 됨 → 표식을 걷고 문안비를 돌려준다(라인 조회가 DB 오류여도)
    const core = read('utils/direct-send-core.ts');
    expect(core).toMatch(/ctx\.onInsert\?\.\(\);\n  const campaignResult = gate\n/);
    const pl = read('utils/planner-executor.ts');
    const pc = pl.slice(pl.indexOf('async function executeMessagingCore('));
    expect(pc.indexOf('beforeInsert = true;')).toBeGreaterThan(pc.indexOf('deductCreditOutcome({'));
    expect(pc).toMatch(/beforeInsert = true;\n    const res = await createDirectSendCampaign\(/);
    expect(pc).toContain('onInsert: () => { beforeInsert = false; }');
    const caught = pc.slice(pc.indexOf('if (beforeInsert || DEFINITE_NO_COMMIT.has(code)) {'));
    expect(caught.indexOf('await clearSendAttempt(')).toBeLessThan(caught.indexOf('await releaseOneSendCharge('));
    expect(caught.indexOf('await releaseOneSendCharge(')).toBeLessThan(caught.indexOf('PLANNER_REASON.sendUnknown'));
    // 모듈을 부르지 않고 글자로 본다 — planner-executor 는 서버 코드 거의 전부를 끌어와, 바쁜 PC 에서 시험 제한 60초를 넘겼다(1231 push 때) · 실제 동작 = 실 PG 판 L2-3
    expect(pl).toMatch(/DEFINITE_NO_COMMIT = new Set\(\[[^\]]*'LINE_GROUP_NOT_SET'/);
  });
  it('막힌 까닭을 사람 말로 = 플래너 · 대행(일반 문장 · 조용한 재시도로 떨어지지 않는다)', () => {
    expect(sendRejectReason('LINE_GROUP_NOT_SET')).toBe('발송 라인이 정해지지 않아 보낼 수 없습니다. 1800-8125로 연락해 주세요.');
    expect(agencyDispatchRejectOf('LINE_GROUP_NOT_SET')).toEqual({ reason: '발송 라인이 정해지지 않아 예약하지 못했습니다. 1800-8125로 연락해 주세요.', followUp: '' });
  });
});

describe('L5 브랜드메시지 둘 = 차감 앞에서 멈춘다', () => {
  it('표 0개 판정이 차감보다 먼저다', () => {
    const s = read('utils/brand-message.ts');
    for (const fn of ['export async function sendBrandMessage(', 'export async function sendBrandMessageTemplate(']) {
      const at = s.indexOf(fn); expect(at).toBeGreaterThan(0);
      const end = s.indexOf('\nexport ', at + 10);
      const body = s.slice(at, end < 0 ? undefined : end);
      const gate = body.search(/tables\.length === 0/);
      expect(gate).toBeGreaterThan(0);
      expect(gate).toBeLessThan(body.indexOf('prepaidDeduct('));
    }
  });
});

describe('L6 라인 지우기는 없다 · 화면 글자는 사실대로', () => {
  it('서버 주소 · 화면 단추 0', () => {
    expect(read('routes/admin.ts')).not.toMatch(/router\.delete\('\/line-groups/);
    const tab = readFileSync(join(SRC, '../../frontend/src/components/admin/tabs/LineGroupsTab.tsx'), 'utf-8');
    expect(tab).not.toMatch(/DELETE|삭제/);
    expect(tab).toContain('안 쓰는 라인은 [수정]에서 활성을 꺼 주세요.');
    const basic = readFileSync(join(SRC, '../../frontend/src/components/admin/company-detail/tabs/CompanyBasicTab.tsx'), 'utf-8');
    expect(basic).toContain('<option value="" disabled>미할당 (발송 안 됨)</option>');
    expect(basic).not.toContain('전체 라인');
  });
});

describe('H1 에이전트 알림톡 실패가 늘어도 청구는 그대로(게이트웨이 셈 바뀜)', () => {
  it('K 170/170/0 → 176/170/6 = 금액 · 단가 막기 · 무료 공제까지 같음 · 전송 · 실패만 늘어남', () => {
    const bill = (k: [number, number, number], prices: Record<string, unknown>, free: Record<string, number> = {}) => {
      const row = (msg_type: string, [sent, success, fail]: [number, number, number]) => ({ period: '2026-12-23', agent_send_id: 'V0035', msg_type, sent, success, fail, pending: 0 });
      const { rows } = rollupAgentRowsForBilling([row('K', k), row('KL', [6, 5, 1])] as any, new Set(['V0035']));
      const r = priceBillingRows(rows, {}, [{ id: 'a', agent_send_id: 'V0035', ...prices }] as any, 'vat_excluded', free);
      const kakao = rows.find((x) => x.typeKey === 'KAKAO')!;
      return { amounts: r.items.map((x: any) => [x.typeKey, x.success, x.unitPrice, x.amount]), missing: JSON.stringify(r.missingAgentPrices), kakao: [kakao.total, kakao.success, kakao.fail] };
    };
    const P = { cost_per_kakao: 4.4, cost_per_sms: 8, cost_per_lms: 25 };
    for (const [prices, free] of [[P, {}], [P, { KAKAO: 100 }], [{ ...P, cost_per_kakao: null }, {}]] as Array<[Record<string, unknown>, Record<string, number>]>) {
      const before = bill([170, 170, 0], prices, free);
      const after = bill([176, 170, 6], prices, free);
      expect(after.amounts).toEqual(before.amounts);
      expect(after.missing).toBe(before.missing);
      expect([before.kakao, after.kakao]).toEqual([[170, 170, 0], [176, 170, 6]]);
    }
  });
});
