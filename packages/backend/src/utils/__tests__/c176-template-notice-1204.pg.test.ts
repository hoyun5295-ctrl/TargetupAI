// replaces: none
/**
 * C176 D7-2 · K7-2 실 PostgreSQL 판(★ 2026-12-04 설계서 docs/2026-12-04-c176-platform-sms-callback-ct-design.md §2 D7-2 · §4 K7-2)
 *
 * 「이번 종결의 안내가 아직 안 갔다」 = alarm_notified_status NULL 을 상태 저장 UPDATE 가 같은 문장에서 만든다.
 *   옛: 재검수(이전 표시 REJECTED)가 승인되고 안내 적재가 0 이면 REJECTED 가 남아 종결 재시도(IS NULL)에서 영영 빠졌다.
 * 두 갈래 = IMC 칸(imc_template_status 등)이 있는 문장 · 칸 없음 기억 뒤 문장(markImcStatusColumnMissing).
 *   시험 덤프(1027)에는 IMC 칸이 없다 → 운영과 같은 ALTER(C170-DDL · 1202 운영 실행)를 시험 DB 에 걸고 돈다(kakao-template-state-1201 과 같은 문장).
 * 적재(MySQL) = 흉내(건수만 돌려줌) · IMC = 흉내(템플릿 코드별 응답).
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { randomUUID } from 'crypto';

const imcGet = vi.hoisted(() => vi.fn());
const bulkInsert = vi.hoisted(() => vi.fn());
vi.mock('../alimtalk-api', () => ({ getAlimtalkTemplate: (...a: any[]) => (imcGet as any)(...a) }));
vi.mock('../sms-queue', () => ({
  getAuthSmsTable: async () => 'SMSQ_SEND_AUTH',
  bulkInsertSmsQueue: (...a: any[]) => (bulkInsert as any)(...a),
}));
vi.mock('../kakao-template-sync', () => ({ syncSingleTemplateCode: async () => undefined }));

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { syncPendingTemplatesJob } from '../alimtalk-jobs';
import { markImcStatusColumnMissing, resetImcStatusColumnMemory } from '../kakao-template-state';

const run = (t: string, p?: any[]) => pool.query(t, p);
const tpl = async (id: string) => (await run(`SELECT status, alarm_notified_status FROM kakao_templates WHERE id = $1::uuid`, [id])).rows[0];
const imcActive = async (id: string) => (await run(`SELECT imc_template_status FROM kakao_templates WHERE id = $1::uuid`, [id])).rows[0].imc_template_status;

describe('C176 재검수 안내 표시 · 실 PG', () => {
  beforeAll(async () => {
    process.env.IMC_ENV = 'PRD';
    process.env.IMC_API_KEY = 'test-key';
    process.env.IMC_BASE_URL_PRD = 'https://imc.invalid';
    delete process.env.SYSTEM_SMS_CALLBACK;
    await run(`ALTER TABLE kakao_templates ADD COLUMN IF NOT EXISTS imc_template_status varchar(10), ADD COLUMN IF NOT EXISTS imc_dormant_yn char(1), ADD COLUMN IF NOT EXISTS imc_block_yn char(1)`);
  });
  afterEach(() => resetImcStatusColumnMemory());

  for (const withoutCols of [false, true]) {
    it(`${withoutCols ? 'IMC 칸 없음 갈래' : 'IMC 칸 있음 갈래'} — 새 종결 = NULL · 같은 종결 = 그대로 · 진행 중 = 그대로 · 적재 뒤 재시도가 찍는다`, async () => {
      if (withoutCols) markImcStatusColumnMissing();
      const co = randomUUID();
      const profile = randomUUID();
      const tag = randomUUID().slice(0, 8);
      await insertMinimalRow(pool, 'companies', { id: co });
      await insertMinimalRow(pool, 'kakao_sender_profiles', { id: profile, company_id: co, profile_key: `pk-c176-${tag}`, profile_name: '이새' });
      await insertMinimalRow(pool, 'kakao_alarm_users', { company_id: co, name: '담당', phone_number: '01000000000', active_yn: 'Y' });
      const mk = async (code: string, mark: string | null) => {
        const id = randomUUID();
        await insertMinimalRow(pool, 'kakao_templates', {
          id, company_id: co, profile_id: profile, template_code: `${code}_${tag}`, template_name: `C176 ${code}`, content: 'x',
          status: 'KREQ', alarm_notified_status: mark,
        });
        return id;
      };
      const A = await mk('A', 'REJECTED');   // 재검수 → 승인 · 적재 0
      const B = await mk('B', 'APPROVED');   // 같은 종결 다시(두 번째 안내 없음 = 설계서 기록)
      const C = await mk('C', null);         // 첫 종결 · 적재 0
      const D = await mk('D', 'REJECTED');   // 아직 진행 중 응답
      imcGet.mockReset();
      imcGet.mockImplementation(async (_pk: string, code: string) => {
        if (code === `D_${tag}`) return { code: '0000', data: { inspectionStatus: 'KREQ' } };
        if ([`A_${tag}`, `B_${tag}`, `C_${tag}`].includes(code)) return { code: '0000', data: { inspectionStatus: 'APR', status: 'A' } };
        return { code: '4013' };
      });
      bulkInsert.mockReset();
      bulkInsert.mockImplementation(async () => 0);   // 적재 0(MySQL 실패 · 막힘)

      await syncPendingTemplatesJob();

      expect(await tpl(A)).toEqual({ status: 'APPROVED', alarm_notified_status: null });
      expect(await tpl(B)).toEqual({ status: 'APPROVED', alarm_notified_status: 'APPROVED' });
      expect(await tpl(C)).toEqual({ status: 'APPROVED', alarm_notified_status: null });
      expect(await tpl(D)).toEqual({ status: 'KREQ', alarm_notified_status: 'REJECTED' });
      // 어느 문장이 돌았는가 = IMC 칸 쓰기 여부(칸 있는 문장만 imc_template_status 를 쓴다)
      expect(await imcActive(A)).toBe(withoutCols ? null : 'A');

      // 6시간 뒤 종결 재시도 = NULL 인 A · C 를 다시 잡고, 적재되면 「보냄」을 찍는다(발신 = 대표번호)
      await run(`UPDATE kakao_templates SET last_synced_at = now() - INTERVAL '7 hours' WHERE id = ANY($1::uuid[])`, [[A, C]]);
      bulkInsert.mockReset();
      bulkInsert.mockImplementation(async (_t: string[], rows: any[][]) => rows.length);

      await syncPendingTemplatesJob();

      expect(await tpl(A)).toEqual({ status: 'APPROVED', alarm_notified_status: 'APPROVED' });
      expect(await tpl(C)).toEqual({ status: 'APPROVED', alarm_notified_status: 'APPROVED' });
      const mine = bulkInsert.mock.calls.flatMap((c) => c[1] as any[][]).filter((r) => r[7] === co);
      expect(mine).toHaveLength(2);
      for (const r of mine) expect([r[0], r[1]]).toEqual(['01000000000', '18008125']);
    });
  }
});
