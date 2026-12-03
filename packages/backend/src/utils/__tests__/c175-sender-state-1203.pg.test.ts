// replaces: none
/**
 * C175 B 발신프로필 외부 상태 — 실 PostgreSQL 판(★ 2026-12-03 설계서 docs/2026-12-03-c175-alimtalk-four-tickets-design.md §3-B · §5)
 *
 * 운영에는 C175-DDL-1 칸(kakao_sender_profiles.imc_channel_status)이 없다(1203 information_schema 실측 = 4행 · 칸 없음).
 *   앞 묶음 = 칸 없는 DB(배포 직후 · DDL 전) = 쓰기 셋 · 매시 동기화 · 템플릿 칩 오류 0 · 채널만 빔.
 *   뒤 묶음 = ALTER 로 칸을 더한 DB(DDL 뒤) = 같은 문장으로 채널 저장 · RETURNING 에 실림 · 칩 「채널 비활성」.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { randomUUID } from 'crypto';

const getSender = vi.hoisted(() => vi.fn());
vi.mock('../alimtalk-api', () => ({ getSender: (...a: any[]) => getSender(...a) }));

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { syncSenderStatusJob } from '../alimtalk-jobs';
import {
  imcSenderStateOf, imcSenderStateSql, senderChannelColumnReady, resetSenderChannelColumnMemory, withTemplateStateViews,
  senderProfileNormalSql, senderProfileStateView,
} from '../kakao-template-state';

const run = (t: string, p?: any[]) => pool.query(t, p);
const CO = randomUUID();
const PROFILE = randomUUID();
const TPL = randomUUID();
const KEY = 'pk-c175-1203';
const row = async (id: string) => (await run(`SELECT * FROM kakao_sender_profiles WHERE id = $1::uuid`, [id])).rows[0];
const view = async () => (await withTemplateStateViews(run, [{ id: TPL }]))[0].state_view?.code ?? null;

/** 단건 가져오기 · 일괄 이관과 같은 꼴의 INSERT(라우트 문장의 칸 · 조각 순서 그대로) */
async function insertLikeImport(senderKey: string, d: any, withChannel: boolean) {
  const insParams: any[] = [CO, senderKey, '시험', null, null, null, 'N', null, 'N', null, null];
  const st = imcSenderStateSql(insParams, imcSenderStateOf(d), withChannel);
  return (await run(
    `INSERT INTO kakao_sender_profiles
       (company_id, profile_key, profile_name, is_active,
        yellow_id, category_code, category_name_cache,
        top_sender_yn, custom_sender_key,
        brand_message_yn, channel_created_at,
        approval_status, approval_requested_at, approved_at, approved_by,
        registered_at, updated_at, ${st.columns})
     VALUES ($1,$2,$3,true,$4,$5,$6,$7,$8,$9,$10,
             'APPROVED', now(), now(), $11,
             now(), now(), ${st.values})
     RETURNING *`,
    insParams,
  )).rows[0];
}

/**
 * 상태 조합 행렬을 실제 표에 넣고 · 「정상 프로필」 SQL 조각(senderProfileNormalSql) 판정과 JS 판정(senderProfileStateView = normal)을 행마다 대조.
 * 반환 = 정상으로 나온 행 수(기대값은 손으로 센 값 · 정상 글자 셋(A · NORMAL · ' a ') × 차단 N × 휴면 N × 채널 문제 아님(빈 칸 · A)).
 */
async function normalSqlAgreesWithView(withChannel: boolean): Promise<number> {
  const co = randomUUID();
  await insertMinimalRow(pool, 'companies', { id: co });
  const statuses = ['A', 'NORMAL', ' a ', 'S', 'D', 'DELETED', 'PENDING', null];
  const yn = ['Y', 'N'];   // 차단 · 휴면 칸 = 표가 NULL 을 받지 않음(NOT NULL)
  const channels = withChannel ? [null, 'A', 'B', 'C', 'D', 'E'] : [null];
  let i = 0;
  for (const status of statuses) for (const block_yn of yn) for (const dormant_yn of yn) for (const ch of channels) {
    await insertMinimalRow(pool, 'kakao_sender_profiles', {
      id: randomUUID(), company_id: co, profile_key: `pk-c175-m${i++}`, profile_name: '행렬', status, block_yn, dormant_yn,
      ...(withChannel ? { imc_channel_status: ch } : {}),
    });
  }
  const { rows } = await run(
    `SELECT p.*, (${senderProfileNormalSql('p')}) AS sql_normal FROM kakao_sender_profiles p WHERE p.company_id = $1::uuid`, [co],
  );
  expect(rows.length).toBe(i);
  const disagree = rows.filter((r: any) => r.sql_normal !== (senderProfileStateView(r).code === 'normal'))
    .map((r: any) => [r.status, r.block_yn, r.dormant_yn, r.imc_channel_status ?? null, r.sql_normal]);
  expect(disagree).toEqual([]);
  return rows.filter((r: any) => r.sql_normal).length;
}

beforeAll(async () => {
  process.env.IMC_ENV = 'PRD';
  process.env.IMC_API_KEY = 'test-key';
  process.env.IMC_BASE_URL_PRD = 'https://imc.invalid';
  getSender.mockImplementation(async (k: string) => (k === KEY
    ? { code: '0000', data: { senderKey: KEY, uuid: '@c175', status: 'S', block: false, dormant: true, profileStatus: 'C', brandMessage: false } }
    : { code: '4011', data: null }));
  await insertMinimalRow(pool, 'companies', { id: CO });
  await insertMinimalRow(pool, 'kakao_sender_profiles', { id: PROFILE, company_id: CO, profile_key: KEY, profile_name: 'C175 시험', status: 'A' });
  await insertMinimalRow(pool, 'kakao_templates', {
    id: TPL, company_id: CO, profile_id: PROFILE, template_code: 'tc-c175', template_name: '시험', content: '안내', status: 'APPROVED', template_key: 'tk-c175',
  });
});

describe('C175 B · 채널 칸 없는 DB(DDL-1 전)', () => {
  beforeAll(() => resetSenderChannelColumnMemory());

  it('준비 판정 = 없음', async () => {
    expect(await senderChannelColumnReady(run)).toBe(false);
  });

  it('가져오기 꼴 INSERT = 채널만 빠지고 status · 차단 · 휴면 저장 · status 모름 = PENDING', async () => {
    const a = await insertLikeImport('pk-c175-a', { status: 'A', block: true, profileStatus: 'C' }, await senderChannelColumnReady(run));
    expect([a.status, a.block_yn, a.dormant_yn, 'imc_channel_status' in a]).toEqual(['A', 'Y', 'N', false]);
    const b = await insertLikeImport('pk-c175-b', {}, false);
    expect(b.status).toBe('PENDING');
  });

  it('정상 프로필 SQL 조각 = JS 판정과 행마다 같음 · 칸 없어도 오류 0(정상 3 × 1 × 1 = 3)', async () => {
    expect(await normalSqlAgreesWithView(false)).toBe(3);
  });

  it('매시 동기화 = 상태 · 휴면 저장(오류 0) · 템플릿 칩 = 프로필 중지', async () => {
    await syncSenderStatusJob();
    const p = await row(PROFILE);
    expect([p.status, p.block_yn, p.dormant_yn, p.yellow_id, 'imc_channel_status' in p]).toEqual(['S', 'N', 'Y', '@c175', false]);
    expect(await view()).toBe('sender_stopped');
  });
});

describe('C175 B · 채널 칸 있는 DB(DDL-1 뒤)', () => {
  beforeAll(async () => {
    await run(`ALTER TABLE kakao_sender_profiles ADD COLUMN IF NOT EXISTS imc_channel_status varchar(10)`);
    resetSenderChannelColumnMemory();
  });

  it('준비 판정 = 있음', async () => {
    expect(await senderChannelColumnReady(run)).toBe(true);
  });

  it('가져오기 꼴 INSERT = 같은 문장으로 채널 저장 · RETURNING 에 실림', async () => {
    const a = await insertLikeImport('pk-c175-c', { status: 'A', profileStatus: 'B' }, await senderChannelColumnReady(run));
    expect([a.status, a.imc_channel_status]).toEqual(['A', 'B']);
  });

  it('매시 동기화 = 채널 C 저장 · 템플릿 칩 = 채널 비활성(중지보다 무거움)', async () => {
    await syncSenderStatusJob();
    expect((await row(PROFILE)).imc_channel_status).toBe('C');
    expect(await view()).toBe('sender_channel_inactive');
  });

  it('정상 프로필 SQL 조각 = JS 판정과 행마다 같음 · 채널 A · 빈 칸만 정상(3 × 2 = 6)', async () => {
    expect(await normalSqlAgreesWithView(true)).toBe(6);
  });

  it('휴면 해제 문장 = 휴면 칸만 N · status 그대로', async () => {
    await run(`UPDATE kakao_sender_profiles SET dormant_yn = 'N', updated_at = now() WHERE id = $1`, [PROFILE]);
    const p = await row(PROFILE);
    expect([p.status, p.dormant_yn]).toEqual(['S', 'N']);
  });
});
