// replaces: none
/**
 * ★ 2026-12-21 C199 행사 페이지 표 — 실 PostgreSQL 판(설계서 docs/2026-12-21-c199-event-page-studio-design.md §10)
 *   표 = 운영 schema-only 덤프 사본 + 배포 앞 DDL C199-DDL-1 · SQL = ep-store.ts 그대로(라우트 · Team 다리가 같은 함수).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import crypto from 'crypto';
import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { makeEpDoc } from '../event-page/ep-doc';
import { insertEpPage, readEpPage, listEpPages, saveEpDoc, markEpExported, epReceived, lastEpOut, publishedDmRows } from '../event-page/ep-store';

const clone2 = <T>(v: T): any => JSON.parse(JSON.stringify(v));
const CO = crypto.randomUUID();
const CO2 = crypto.randomUUID();
const PAY = crypto.randomUUID();   // 크레딧제 회사(차감까지 잰다)
const U1 = crypto.randomUUID();
const U2 = crypto.randomUUID();

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C90-DDL-1'));
  await pool.query(ledgerBlockSql('C199-DDL-1'));
  const planId = crypto.randomUUID();
  await insertMinimalRow(pool, 'plans', { id: planId, plan_code: 'PRO', plan_name: 'PRO', monthly_price: 1000000, ai_credits_per_month: 2400, is_active: true });
  await insertMinimalRow(pool, 'companies', { id: PAY, company_name: '다 상사', status: 'active', plan_id: planId, billing_type: 'prepaid', ai_credits_base_remaining: 0, ai_credits_purchased: 1000, ai_credits_reset_at: new Date(Date.now() + 86_400_000 * 20).toISOString() });
  for (const [id, name] of [[CO, '가 상사'], [CO2, '나 상사']]) await insertMinimalRow(pool, 'companies', { id, company_name: name, status: 'active' });
  for (const [id, login] of [[U1, 'evp_u1'], [U2, 'evp_u2']]) await insertMinimalRow(pool, 'users', { id, company_id: CO, user_type: 'user', login_id: `t-evp-${login}-${id.slice(0, 8)}` });
});

describe('event_pages — 실 PG', () => {
  it('넣기 · 읽기 · 회사 격리 · 담당자 목록 · 저장', async () => {
    const doc = makeEpDoc('bigsale', { companyId: CO });
    const a = await insertEpPage(CO, U1, 'bigsale', '한빛 겨울 세일', doc);
    const b = await insertEpPage(CO, U2, 'launch', '신상품', makeEpDoc('launch', { companyId: CO }));
    expect(a.id).toMatch(/^[0-9a-f-]{36}$/);
    expect((await readEpPage(CO, a.id))!.doc.tpl).toBe('bigsale');
    expect(await readEpPage(CO2, a.id)).toBeNull();
    expect((await listEpPages(CO, null, 12)).pages.map((r) => r.id).sort()).toEqual([a.id, b.id].sort());
    expect(await listEpPages(CO, U1, 12)).toMatchObject({ pages: [{ id: a.id }], more: false });
    // 처음부터 n개 · 13번째도 받음 · 겹침 0 · 빠짐 0
    const extra: string[] = [];
    for (let i = 0; i < 12; i++) extra.push((await insertEpPage(CO, U1, a.tpl, `묶음 ${i}`, a.doc)).id);
    const p1 = await listEpPages(CO, U1, 12);
    const p2 = await listEpPages(CO, U1, 24);
    expect([p1.pages.length, p1.more, p2.pages.length, p2.more]).toEqual([12, true, 13, false]);
    expect(p2.pages.slice(0, 12)).toEqual(p1.pages);
    expect(p2.pages.map((r) => r.id).sort()).toEqual([a.id, ...extra].sort());
    // DB 가 받지 않는 글자(반쪽 이모지 · NUL)가 섞여도 저장된다 · 온전한 이모지는 그대로(구현 6R)
    const odd = clone2(doc);
    odd.slots.head[0].d.kicker = 'a\ud83d b\u0000😀';
    const o = await insertEpPage(CO2, null, 'bigsale', '이름\ud83d\u0000😀', odd);
    expect([o.title, o.doc.slots.head[0].d.kicker]).toEqual(['이름😀', 'a b😀']);
    expect((await saveEpDoc(CO2, o.id, odd, 0))!.doc.slots.head[0].d.kicker).toBe('a b😀');
    const next = { ...doc, discount: 30 };
    expect(a.rev).toBe(0);
    const s1 = (await saveEpDoc(CO, a.id, next, 0))!;
    expect(s1.doc.discount).toBe(30);
    expect(s1.rev).toBe(1);
    // 옛 판(0)으로 저장 = 다른 창이 먼저 고침 → 덮어쓰지 않음(구현 1R #4)
    expect(await saveEpDoc(CO, a.id, { ...doc, discount: 50 }, 0)).toBeNull();
    expect((await readEpPage(CO, a.id))!.doc.discount).toBe(30);
    expect(await saveEpDoc(CO2, a.id, next, 1)).toBeNull();
  });

  it('첫 받기 시각 = 처음 한 번 · 지문 = 매번 · 지난 몰 값 = 그 사람 것만', async () => {
    const doc = { ...makeEpDoc('bigsale', { companyId: CO }), out: { mall: { kind: 'other' as const }, mallUrl: 'https://myshop.example.com', prefix: 'https://myshop.example.com/evp' } };
    const p = await insertEpPage(CO, U1, 'bigsale', '받은 페이지', doc);
    expect(await lastEpOut(CO, U2)).toBeNull();
    expect(await markEpExported(CO, p, 'a'.repeat(64))).toBe(0);
    const first = (await readEpPage(CO, p.id))!.exported_at;
    await markEpExported(CO, p, 'b'.repeat(64));
    const row = (await readEpPage(CO, p.id))!;
    expect(row.exported_at).toEqual(first);
    expect(row.export_hash).toBe('b'.repeat(64));
    expect(await lastEpOut(CO, U1)).toEqual(doc.out);
    expect(await lastEpOut(CO, U2)).toBeNull();
  });

  it('차감 = 행사 기간마다 한 번 · 같은 기간 다시 받기 · 되돌린 기간 = 0 · 끝나는 시각만 바꾸면 같은 행사(Harold 1222)', async () => {
    const at = (from: string, to: string, toTime = '23:59') => ({ ...makeEpDoc('bigsale', { companyId: PAY }), period: { from, to, toTime } });
    let row = await insertEpPage(PAY, null, 'bigsale', '기간마다', at('2027-01-01', '2027-01-07'));
    expect(epReceived(row)).toBe(false);
    // 라우트와 같은 순서: 받음 판정 → 차감과 기록 → 다시 읽기
    const receive = async () => {
      const got = await markEpExported(PAY, row, 'c'.repeat(64), epReceived(row) ? null : { cost: 200, source: 'event-page-export', createdBy: null });
      row = (await readEpPage(PAY, row.id))!;
      expect(epReceived(row)).toBe(true);
      return got;
    };
    const move = async (doc: ReturnType<typeof at>) => { row = (await saveEpDoc(PAY, row.id, doc, row.rev))!; return epReceived(row); };
    expect(await receive()).toBe(200);
    expect(await receive()).toBe(0);
    expect(await move(at('2027-01-01', '2027-01-07', '18:00'))).toBe(true);
    expect(await move(at('2027-02-01', '2027-02-07'))).toBe(false);
    expect(await receive()).toBe(200);
    expect(await move(at('2027-01-01', '2027-01-07'))).toBe(true);
    expect(await receive()).toBe(0);
    expect(row.exported_periods).toEqual(['2027-01-01~2027-01-07', '2027-02-01~2027-02-07']);
    // 같은 기간을 겹쳐 확정해도(두 요청) 원장이 한 번만 받는다
    expect(await markEpExported(PAY, row, 'c'.repeat(64), { cost: 200, source: 'event-page-export', createdBy: null })).toBe(0);
    const tx = await pool.query(`SELECT idempotency_key FROM ai_credit_transactions WHERE company_id = $1 AND source = 'event-page-export' ORDER BY seq`, [PAY]);
    expect(tx.rows.map((r) => r.idempotency_key)).toEqual([`event-page-export:${row.id}:2027-01-01~2027-01-07`, `event-page-export:${row.id}:2027-02-01~2027-02-07`]);
  });

  it('이어질 이벤트 = 이 회사 · 발행 · 단축 코드 있는 DM 만', async () => {
    const pub = crypto.randomUUID();
    const draft = crypto.randomUUID();
    const other = crypto.randomUUID();
    await insertMinimalRow(pool, 'dm_pages', { id: pub, company_id: CO, created_by: U1, title: '발행', status: 'published', short_code: `e${pub.slice(0, 8)}` });
    await insertMinimalRow(pool, 'dm_pages', { id: draft, company_id: CO, created_by: U1, title: '초안', status: 'draft' });
    await insertMinimalRow(pool, 'dm_pages', { id: other, company_id: CO2, created_by: U2, title: '남의 것', status: 'published', short_code: `e${other.slice(0, 8)}` });
    const rows = await publishedDmRows(CO, [pub, draft, other]);
    expect(rows.map((r) => r.id)).toEqual([pub]);
    expect(rows[0].created_by).toBe(U1);
    expect(await publishedDmRows(CO, [])).toEqual([]);
  });
});
