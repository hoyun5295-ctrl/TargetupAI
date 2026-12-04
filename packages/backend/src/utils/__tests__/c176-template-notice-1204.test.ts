/**
 * C176 접수 본체 — 알림톡 검수 결과 안내(설계서 docs/2026-12-04-c176-platform-sms-callback-ct-design.md §2 D1 · D7 · D7-2 · §4 K7 · K7-2)
 *   D1 = 발신 = 한줄로 대표번호(옛 = 발신프로필 관리자 번호 → 승인 발신번호 최신 → 알림 수신자 · 이새 = 매장 번호로 나감)
 *   D7 = 반환 = 적재 건수(옛 = 만든 행 수 → 적재 0 이어도 「알림 보냄」이 찍혀 다시 시도 0)
 *   D7-2 = 「이번 종결의 안내가 아직 안 갔다(NULL)」를 상태 저장과 같은 UPDATE 에서 만든다(재검수 = 이전 표시 REJECTED 가 남아 재시도에서 빠지던 것)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const imcGet = vi.hoisted(() => vi.fn());
const queryMock = vi.hoisted(() => vi.fn());
const bulkInsert = vi.hoisted(() => vi.fn(async (_t: string[], rows: any[][]) => rows.length));

vi.mock('../../config/database', () => ({ query: (...a: any[]) => (queryMock as any)(...a) }));
vi.mock('../alimtalk-api', () => ({ getAlimtalkTemplate: (...a: any[]) => (imcGet as any)(...a) }));
vi.mock('../sms-queue', () => ({
  getAuthSmsTable: async () => 'SMSQ_SEND_AUTH',
  bulkInsertSmsQueue: (...a: any[]) => (bulkInsert as any)(...a),
}));
vi.mock('../kakao-template-sync', () => ({ syncSingleTemplateCode: async () => undefined }));

import { syncPendingTemplatesJob } from '../alimtalk-jobs';
import { markImcStatusColumnMissing, resetImcStatusColumnMemory } from '../kakao-template-state';

const base = {
  id: 't-1', company_id: 'c-1', profile_key: 'pk-1', profile_name: '이새', template_code: 'B_1', template_key: 'k1',
  template_name: '가을 할인', reject_reason: null,
};
type Route = { match: (sql: string) => boolean; rows?: any[]; throws?: string };
function routeQueries(routes: Route[]) {
  queryMock.mockImplementation(async (sql: string) => {
    const r = routes.find((x) => x.match(sql));
    if (r?.throws) throw new Error(r.throws);
    return { rows: r?.rows ?? [], rowCount: r?.rows ? r.rows.length : 1 };
  });
}
const isInProgressSelect = (s: string) => s.includes('FROM kakao_templates t') && s.includes("'KREQ'");
const isTerminalSelect = (s: string) => s.includes('FROM kakao_templates t') && s.includes("t.status IN ('APPROVED','REJECTED','KREJ')") && !s.includes("'KREQ'");
const isUsers = (s: string) => s.includes('SELECT name, phone_number') && s.includes('FROM kakao_alarm_users');
const sqls = () => queryMock.mock.calls.map((c) => String(c[0]));
const statusSave = () => queryMock.mock.calls.find((c) => /UPDATE kakao_templates\s+SET status\s+= \$1/.test(String(c[0])));
const markCalls = () => queryMock.mock.calls.filter((c) => String(c[0]).includes('SET alarm_notified_status = $1'));
/** 상태 저장 문장의 「새 종결이면 NULL」 식이 가리키는 매개 값(식이 없으면 undefined) */
function unnotifiedParam(call: any[] | undefined): any {
  const m = /alarm_notified_status = CASE WHEN \$(\d+)::text IS NOT NULL AND alarm_notified_status IS DISTINCT FROM \$\1::text THEN NULL ELSE alarm_notified_status END/.exec(String(call?.[0] ?? ''));
  return m ? call![1][Number(m[1]) - 1] : undefined;
}

describe('C176 검수 결과 안내', () => {
  const saved = process.env.SYSTEM_SMS_CALLBACK;
  beforeEach(() => {
    process.env.IMC_ENV = 'PRD';
    process.env.IMC_API_KEY = 'test-key';
    process.env.IMC_BASE_URL_PRD = 'https://imc.invalid';
    delete process.env.SYSTEM_SMS_CALLBACK;
    imcGet.mockReset();
    queryMock.mockReset();
    bulkInsert.mockReset();
    bulkInsert.mockImplementation(async (_t: string[], rows: any[][]) => rows.length);
    resetImcStatusColumnMemory();
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.SYSTEM_SMS_CALLBACK; else process.env.SYSTEM_SMS_CALLBACK = saved;
    resetImcStatusColumnMemory();
  });

  it('K7 D1 · 발신 = 18008125 · 고객 번호 조회 0(발신프로필 관리자 번호 · 승인 발신번호)', async () => {
    routeQueries([
      { match: isTerminalSelect, rows: [{ ...base, status: 'KREJ', reject_reason: '광고 문구 포함', alarm_notified_status: null }] },
      { match: isUsers, rows: [{ name: '김', phone_number: '010-0000-0000' }] },
    ]);
    await syncPendingTemplatesJob();
    expect(bulkInsert).toHaveBeenCalledTimes(1);
    const rows = bulkInsert.mock.calls[0][1] as any[][];
    expect(rows[0][0]).toBe('01000000000');
    expect(rows[0][1]).toBe('18008125');
    expect(rows[0][7]).toBe('c-1');
    expect(sqls().some((s) => s.includes('admin_phone_number') || s.includes('FROM sender_registrations'))).toBe(false);
    expect(markCalls().map((c) => c[1])).toEqual([['REJECTED', 't-1']]);
  });

  it('K7 D7 · 종결 재시도 = 적재 0 이면 「보냄」을 찍지 않고 6시간 뒤로', async () => {
    bulkInsert.mockImplementation(async () => 0);
    routeQueries([
      { match: isTerminalSelect, rows: [{ ...base, status: 'APPROVED', alarm_notified_status: null }] },
      { match: isUsers, rows: [{ name: '김', phone_number: '01000000000' }] },
    ]);
    await syncPendingTemplatesJob();
    expect(bulkInsert).toHaveBeenCalledTimes(1);
    expect(markCalls()).toEqual([]);
    expect(sqls().some((s) => s.includes('SET last_synced_at = now() WHERE id = $1'))).toBe(true);
  });

  for (const withoutCols of [false, true]) {
    const label = withoutCols ? 'IMC 칸 없음 갈래' : 'IMC 칸 있음 갈래';
    describe(`K7-2 재검수(이전 표시 REJECTED → 새 결과 APPROVED) · ${label}`, () => {
      beforeEach(() => { if (withoutCols) markImcStatusColumnMissing(); });
      const prev = { ...base, status: 'KREQ', alarm_notified_status: 'REJECTED' };

      it('상태 저장 문장 = 새 종결 APPROVED 를 매개로 「아직 안 감(NULL)」 식', async () => {
        routeQueries([{ match: isInProgressSelect, rows: [prev] }, { match: isUsers, rows: [] }]);
        imcGet.mockResolvedValue({ code: '0000', data: { inspectionStatus: 'APR' } });
        await syncPendingTemplatesJob();
        const save = statusSave();
        expect(save).toBeDefined();
        expect(String(save![0]).includes('imc_template_status')).toBe(!withoutCols);
        expect(unnotifiedParam(save)).toBe('APPROVED');
      });

      it('(가) 수신자 조회 예외 → 그 뒤 「보냄」 쓰기 0(저장 문장이 이미 NULL)', async () => {
        routeQueries([{ match: isInProgressSelect, rows: [prev] }, { match: isUsers, throws: 'pg down' }]);
        imcGet.mockResolvedValue({ code: '0000', data: { inspectionStatus: 'APR' } });
        await syncPendingTemplatesJob();
        expect(unnotifiedParam(statusSave())).toBe('APPROVED');
        expect(markCalls()).toEqual([]);
      });

      it('(나) 적재 0 → 「보냄」 쓰기 0', async () => {
        bulkInsert.mockImplementation(async () => 0);
        routeQueries([{ match: isInProgressSelect, rows: [prev] }, { match: isUsers, rows: [{ name: '김', phone_number: '01000000000' }] }]);
        imcGet.mockResolvedValue({ code: '0000', data: { inspectionStatus: 'APR' } });
        await syncPendingTemplatesJob();
        expect(bulkInsert).toHaveBeenCalledTimes(1);
        expect(markCalls()).toEqual([]);
      });

      it('(다) 적재 1 → APPROVED 를 「보냄」으로 · 발신 = 18008125', async () => {
        routeQueries([{ match: isInProgressSelect, rows: [prev] }, { match: isUsers, rows: [{ name: '김', phone_number: '01000000000' }] }]);
        imcGet.mockResolvedValue({ code: '0000', data: { inspectionStatus: 'APR' } });
        await syncPendingTemplatesJob();
        expect((bulkInsert.mock.calls[0][1] as any[][])[0][1]).toBe('18008125');
        expect(markCalls().map((c) => c[1])).toEqual([['APPROVED', 't-1']]);
      });

      it('진행 중 응답(KREQ) → 매개 종결 = null(표시 그대로)', async () => {
        routeQueries([{ match: isInProgressSelect, rows: [prev] }]);
        imcGet.mockResolvedValue({ code: '0000', data: { inspectionStatus: 'KREQ' } });
        await syncPendingTemplatesJob();
        expect(unnotifiedParam(statusSave())).toBeNull();
        expect(bulkInsert).not.toHaveBeenCalled();
      });
    });
  }
});
