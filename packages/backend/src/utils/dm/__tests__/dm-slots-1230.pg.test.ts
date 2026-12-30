// replaces: none
/**
 * ★ 1230 C220 1차 — 희망 시간 남기기 저장 길(실 PostgreSQL) · 받은 링크만 · 지난 시간 거절 = 참여 줄 0 · 두 번째 = 이미 참여 · 테스트 링크 기록 0 ·
 *   entry 없는 설문 = 지금 그대로 · 목록에 답
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
import { pool } from '../../../config/database';
import { insertMinimalRow } from '../../__tests__/pg/fixtures';
import { submitEventResponse, getResponses, DM_TEST_LINK_MARKER } from '../dm-interaction';
import { issueDmRecipientToken } from '../dm-recipient-token';

const id = (n: string) => `c7220000-0000-4000-8000-0000000000${n}`;
const CO = id('01'), USER = id('b1'), DM = id('d1'), CUST = id('c1'), CUST2 = id('c2'), SLOT = id('a1'), PLAIN = id('a2'), LQ = id('a3'), CODE = 'c220slot';
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const slots = { skin: { look: 'slots' }, entry: 'token_only', questions: [
  { id: 'date', type: 'single', required: true, question: '날짜', options: [day(-1), day(3)] },
  { id: 'time', type: 'single', required: true, question: '시간', options: ['14:00'] },
] };
const sections = [
  { id: SLOT, type: 'survey', props: slots },
  { id: PLAIN, type: 'survey', props: { questions: [{ id: 'q1', type: 'text', question: '의견' }] } },
  { id: LQ, type: 'limited_quantity', props: { total_quantity: 5, entry: 'token_only' } },
];
const send = (sectionId: string, data: any, o: { token?: string; phone?: string; anon?: string } = {}) =>
  submitEventResponse({ code: CODE, sectionId, data, token: o.token || null, phone: o.phone || null, anonymousId: o.anon || 'anon-1', ip: null, ua: null } as any);
const rowsOf = async (s: string) => (await pool.query('SELECT count(*)::int n FROM dm_event_responses WHERE campaign_id = $1 AND section_id = $2', [DM, s])).rows[0].n;

describe('희망 시간 남기기 — 실 PG', () => {
  let token = '', token2 = '';
  beforeAll(async () => {
    await insertMinimalRow(pool, 'companies', { id: CO, company_name: '가나 상사', status: 'active' });
    await insertMinimalRow(pool, 'users', { id: USER, company_id: CO, login_id: 't-dm-slots', phone: '010-0000-0000', user_type: 'user' });
    await insertMinimalRow(pool, 'dm_pages', { id: DM, company_id: CO, created_by: USER, title: '시험 예약', status: 'published', short_code: CODE, sections: JSON.stringify(sections) });
    for (const [c, p] of [[CUST, '01000000001'], [CUST2, '01000000002']]) await insertMinimalRow(pool, 'customers', { id: c, company_id: CO, name: '견본 고객', phone: p });
    token = await issueDmRecipientToken(DM, CUST, CO); token2 = await issueDmRecipientToken(DM, CUST2, CO);
  });
  it('직접 연 링크 = 409 · 전화번호를 적어도 409 · 참여 줄 0', async () => {
    const ok = { q_date: day(3), q_time: '14:00' };
    expect(await send(SLOT, ok)).toMatchObject({ ok: false, status: 409 });
    expect(await send(SLOT, ok, { phone: '01000000001' })).toMatchObject({ ok: false, status: 409 });
    expect(await send(LQ, {})).toMatchObject({ ok: false, status: 409 });
    expect(await rowsOf(SLOT)).toBe(0); expect(await rowsOf(LQ)).toBe(0);
  });
  it('지난 날짜 · 목록에 없는 시간 = 거절 · 기회를 쓰지 않음', async () => {
    for (const d of [{ q_date: day(-1), q_time: '14:00' }, { q_date: day(3), q_time: '09:00' }]) {
      expect(await send(SLOT, d, { token })).toMatchObject({ ok: false, status: 409, error: '지난 시간이에요. 다른 시간을 골라 주세요.' });
    }
    expect(await rowsOf(SLOT)).toBe(0);
  });
  it('테스트 링크 = 기록 0', async () => {
    expect(await send(SLOT, { q_date: day(3), q_time: '14:00' }, { phone: DM_TEST_LINK_MARKER })).toMatchObject({ ok: true, test: true });
    expect(await rowsOf(SLOT)).toBe(0);
  });
  it('받은 링크 = 저장 한 줄 · 두 번째 = 이미 참여', async () => {
    expect(await send(SLOT, { q_date: day(3), q_time: '14:00' }, { token })).toEqual({ ok: true });
    expect(await send(SLOT, { q_date: day(3), q_time: '14:00' }, { token })).toMatchObject({ ok: true, already: true });
    expect(await rowsOf(SLOT)).toBe(1);
    expect(await send(LQ, {}, { token: token2 })).toEqual({ ok: true });
  });
  it('entry 없는 설문 = 지금 그대로(누구나) · 목록에 답이 나옴', async () => {
    expect(await send(PLAIN, { q_q1: '따뜻해요' }, { anon: 'anon-9' })).toEqual({ ok: true });
    const r = await getResponses(CO, DM);
    expect(r.total).toBe(3);
    const by = Object.fromEntries(r.rows.map((x: any) => [x.section_id, x.answer]));
    expect(by[SLOT]).toMatch(/^\d{1,2}\/\d{1,2} [일월화수목금토] 14:00$/);
    expect(by[PLAIN]).toBe('따뜻해요');
    expect(by[LQ]).toBe('');
  });
});
