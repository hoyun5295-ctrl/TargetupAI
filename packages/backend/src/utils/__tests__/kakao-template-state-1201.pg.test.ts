// replaces: none
/**
 * C170 B 알림톡 템플릿 휴면 · 차단 — 실 PostgreSQL 판(★ 2026-12-01 설계서 docs/2026-12-01-c170-groupware-four-tickets-design.md §3-B)
 *
 * 운영 덤프에는 C170-DDL-1 칸 셋(kakao_templates.imc_template_status · imc_dormant_yn · imc_block_yn)이 없다.
 *   앞 묶음 = 칸 없는 DB(배포 직후 · DDL 전) = 검수 동기화 계속 · 목록 오류 0 · 해제는 IMC 부르기 전 503.
 *   뒤 묶음 = ALTER 로 칸을 더한 DB(DDL 뒤) = 휴면만 바뀐 줄도 저장 · 칩 · 해제 뒤 N.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { syncTemplateStatuses } from '../kakao-template-sync';
import { withTemplateStateViews, releaseTemplateDormant, resetImcStatusColumnMemory } from '../kakao-template-state';

const run = (t: string, p?: any[]) => pool.query(t, p);
const CO = randomUUID();
const PROFILE = randomUUID();
const T1 = randomUUID();   // 검수 중(REQUESTED)
const T2 = randomUUID();   // 승인(APPROVED)

beforeAll(async () => {
  await insertMinimalRow(pool, 'companies', { id: CO });
  await insertMinimalRow(pool, 'kakao_sender_profiles', { id: PROFILE, company_id: CO, profile_key: 'pk-c170-1201', profile_name: 'C170 시험' });
  await insertMinimalRow(pool, 'kakao_templates', {
    id: T1, company_id: CO, profile_id: PROFILE, template_code: 'tc-c170-a', template_name: '시험 A', content: '안내', status: 'REQUESTED', template_key: 'tk-c170-a',
  });
  await insertMinimalRow(pool, 'kakao_templates', {
    id: T2, company_id: CO, profile_id: PROFILE, template_code: 'tc-c170-b', template_name: '시험 B', content: '안내', status: 'APPROVED', template_key: 'tk-c170-b',
  });
});

const row = async (id: string) => (await run(`SELECT * FROM kakao_templates WHERE id = $1::uuid`, [id])).rows[0];
const views = async () => Object.fromEntries((await withTemplateStateViews(run, [{ id: T1 }, { id: T2 }])).map((x) => [x.id, x.state_view?.code ?? null]));

describe('C170 B · 칸 없는 DB(DDL-1 전)', () => {
  beforeAll(() => resetImcStatusColumnMemory());

  it('동기화 = 검수 상태 · 반려 사유는 계속 저장 · 세 칸은 건너뜀(오류 0)', async () => {
    const imc = new Map<string, any>([
      ['tk-c170-a', { inspectionStatus: 'KREJ', rejectReason: '문구를 고쳐 주세요', status: 'R', dormant: false, block: false }],
      ['tk-c170-b', { inspectionStatus: 'APR', status: 'A', dormant: true, block: false }],
    ]);
    expect(await syncTemplateStatuses(async () => imc)).toEqual({ scanned: 2, updated: 1, skipped: false });
    const a = await row(T1);
    expect(a.status).toBe('KREJ');
    expect(a.reject_reason).toBe('문구를 고쳐 주세요');
    expect('imc_dormant_yn' in a).toBe(false);
    expect((await row(T2)).status).toBe('APPROVED');
  });

  it('목록 state_view = 템플릿 칸 모름(칩 없음) · 프로필 휴면은 같은 조회로 칩', async () => {
    expect(await views()).toEqual({ [T1]: null, [T2]: null });
    await run(`UPDATE kakao_sender_profiles SET dormant_yn = 'Y' WHERE id = $1::uuid`, [PROFILE]);
    try {
      expect(await views()).toEqual({ [T1]: 'sender_dormant', [T2]: 'sender_dormant' });
    } finally {
      await run(`UPDATE kakao_sender_profiles SET dormant_yn = 'N' WHERE id = $1::uuid`, [PROFILE]);
    }
  });

  it('휴면 해제 = IMC 부르기 전 503(DB_MIGRATION_PENDING)', async () => {
    const imc = vi.fn(async () => ({ code: '0000' }));
    const r = await releaseTemplateDormant({ templateId: T2, run }, imc);
    expect(r.status).toBe(503);
    expect((r.body as any).code).toBe('DB_MIGRATION_PENDING');
    expect(imc).not.toHaveBeenCalled();
  });
});

describe('C170 B · 칸 있는 DB(DDL-1 뒤)', () => {
  beforeAll(async () => {
    await run(`ALTER TABLE kakao_templates ADD COLUMN IF NOT EXISTS imc_template_status varchar(10), ADD COLUMN IF NOT EXISTS imc_dormant_yn char(1), ADD COLUMN IF NOT EXISTS imc_block_yn char(1)`);
    resetImcStatusColumnMemory();
  });

  it('동기화 = 휴면만 바뀐 줄도 세 칸 저장(옛: 활성만 비교해 건너뜀) · 같은 값 다시 = 쓰기 0', async () => {
    await run(`UPDATE kakao_templates SET imc_template_status = 'A', imc_dormant_yn = 'N', imc_block_yn = 'N' WHERE id = $1::uuid`, [T2]);
    const imc = new Map<string, any>([['tk-c170-b', { inspectionStatus: 'APR', status: 'A', dormant: true, block: false }]]);
    expect(await syncTemplateStatuses(async () => imc)).toEqual({ scanned: 2, updated: 1, skipped: false });
    const b = await row(T2);
    expect([b.imc_template_status, b.imc_dormant_yn, b.imc_block_yn]).toEqual(['A', 'Y', 'N']);
    expect(b.status).toBe('APPROVED');
    expect(await syncTemplateStatuses(async () => imc)).toEqual({ scanned: 2, updated: 0, skipped: false });
  });

  it('목록 state_view = 템플릿 휴면 칩 · 차단이 휴면보다 앞', async () => {
    expect((await views())[T2]).toBe('dormant');
    await run(`UPDATE kakao_templates SET imc_block_yn = 'Y' WHERE id = $1::uuid`, [T1]);
    expect((await views())[T1]).toBe('blocked');
  });

  it('휴면 해제 = IMC 0000 뒤에만 휴면 N 저장 · 실패 응답 = 저장 0 · 검수 상태는 그대로', async () => {
    const fail = vi.fn(async () => ({ code: '4011', message: '실패' }));
    expect(await releaseTemplateDormant({ templateId: T2, run }, fail)).toEqual({ status: 200, body: { success: false, imc: { code: '4011', message: '실패' } } });
    expect((await row(T2)).imc_dormant_yn).toBe('Y');
    const ok = vi.fn(async () => ({ code: '0000' }));
    expect(await releaseTemplateDormant({ templateId: T2, run }, ok)).toEqual({ status: 200, body: { success: true, stateSaved: true, imc: { code: '0000' } } });
    const b = await row(T2);
    expect(b.imc_dormant_yn).toBe('N');
    expect(b.status).toBe('APPROVED');
    expect((await views())[T2]).toBe('normal');
  });
});
