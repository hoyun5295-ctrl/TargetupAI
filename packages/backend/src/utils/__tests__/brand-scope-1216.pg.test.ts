// replaces: none
/**
 * C190 브랜드 학습 계정마다 · 실 PostgreSQL 판(★ 2026-12-16 · 설계서 docs/2026-12-16-brand-basic-info-per-user-design.md §7 P1 ~ P12)
 *   기대값 = 설계서 §5 문장(손으로 적음) · 라우터 손잡이를 직접 부른다(phone-width-1125 와 같은 꼴) · 번호 = 도달 불가 합성 010-0000-xxxx.
 *   P9(표 없음) 먼저 · 그 뒤 원장 C190-DDL-1 을 이 사본에 얹는다.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';

vi.mock('../../middlewares/auth', () => ({ authenticate: (_q: any, _s: any, n: any) => n(), requireSuperAdmin: (_q: any, _s: any, n: any) => n(), requireUuidId: (_q: any, _s: any, n: any) => n() }));
vi.mock('../../config/database', async (orig) => ({ ...(await orig<any>()), mysqlQuery: vi.fn(async () => []) }));
vi.mock('../../config/defaults', async (orig) => {
  const real: any = await orig();
  return { ...real, redis: { set: vi.fn(async () => 'OK'), get: vi.fn(async () => null), del: vi.fn(async () => 1) } };
});
vi.mock('../cdp-auth', async (orig) => ({ ...(await orig<any>()), isCdpEnabledForPlan: vi.fn(async () => true) }));
vi.mock('../plan-guard', async (orig) => ({ ...(await orig<any>()), aiZonePlanBlocked: vi.fn(async () => false) }));
// P8 판단 대역 — AI · 크레딧 원장만 대역(브랜드 읽기 = 실 PG)
vi.mock('../one-line-ct/ai', async (orig) => ({ ...(await orig<any>()), judgeLineWithAi: vi.fn(async () => ({ pick: 'spotlight', reason: '대역 판단', drafts: {} })) }));
vi.mock('../line-steps-context', async (orig) => ({ ...(await orig<any>()), lineJudgeCovered: vi.fn(async () => true) }));

import { randomUUID } from 'crypto';
import { pool, query } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { dmRouter } from '../../routes/dm';
import companiesRouter from '../../routes/companies';
import emailRouter from '../../routes/email';
import { brandViewOf, brandLegalOf, brandKitRawOf, brandIdentityOf, saveBrand, withScopedBrandName } from '../brand-scope';
import { brandFrameOf, saveBrandFrame } from '../dm/dm-brand-frame';
import { syncTemplateFrame } from '../dm/dm-template-build';
import { loadJourneyRenderShared } from '../journey-message-render';
import { pickTaxbillParty } from '../billing-settings';
import { runLineJudge, _resetLineJudgeMemory } from '../one-line-ct/index';
import { judgeLineWithAi } from '../one-line-ct/ai';
import { resetAdGateSchemaCache } from '../ad-send-gate';
import { getEmailCampaign, createResendChildCampaign } from '../email-channel';

// ── 손잡이 ──
type U = { companyId: string; userId: string; userType: 'company_admin' | 'company_user' };
function handle(router: any, method: string, path: string) {
  const layer = router.stack.find((l: any) => l.route?.path === path && l.route.methods?.[method]);
  if (!layer) throw new Error(`라우트 없음 ${method} ${path}`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}
async function call(router: any, method: 'get' | 'put', path: string, user: U, body: any = {}) {
  const out: { status: number; body: any } = { status: 200, body: null };
  const res: any = { status(c: number) { out.status = c; return res; }, json(b: any) { out.body = b; return res; } };
  await handle(router, method, path)({ params: {}, query: {}, body, user, headers: {}, ip: '127.0.0.1' }, res);
  return out;
}

// ── 고정 자료(값 = 설계서 예시 꼴 · 손으로 적음) ──
const CO_VALUES = {
  company_name: '시험 상호', brand_name: '회사 브랜드', industry_code: 'beauty', business_number: '000-00-00001',
  business_type: '도소매', business_category: '화장품', ceo_name: '김대표', address: '서울 시험로 1',
};
const CO_KIT = { primary_color: '#111111', contact: { cs_phone: '010-0000-0001', phone: '010-0000-0002', mail_order_no: '2026-시험-0001' }, sns: { instagram: 'co_insta' } };
let seq = 0;
async function newCompany(extra: Record<string, unknown> = {}): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'companies', { id, ...CO_VALUES, ...extra });
  await query(`UPDATE companies SET brand_kit = $1::jsonb WHERE id = $2`, [JSON.stringify(CO_KIT), id]);
  return id;
}
async function newUser(co: string, kind: 'user' | 'admin'): Promise<U> {
  const id = randomUUID();
  seq += 1;
  await insertMinimalRow(pool, 'users', { id, company_id: co, user_type: kind, is_active: true, phone: `010-0000-${String(3000 + seq)}`, login_id: `t-1216-c190-${seq}-${id.slice(0, 6)}` });
  return { companyId: co, userId: id, userType: kind === 'admin' ? 'company_admin' : 'company_user' };
}
async function accountParty(u: U, v: Record<string, string | null>) {
  await insertMinimalRow(pool, 'billing_contacts', { company_id: u.companyId, user_id: u.userId, ...v });
}
const ACCOUNT = { taxbill_biz_number: '000-00-00077', taxbill_company_name: '계정 상호', taxbill_ceo_name: '이계정', taxbill_address: '부산 시험로 7', taxbill_biz_type: '소프트웨어', taxbill_biz_item: '문자' };
const companyRow = async (co: string) => (await query(
  `SELECT company_name, brand_name, industry_code, business_number, business_type, business_category, ceo_name, address, brand_kit,
          send_start_hour, send_end_hour, daily_limit_per_customer, reject_number FROM companies WHERE id = $1`, [co])).rows[0];
const profileRow = async (u: U) => (await query(`SELECT brand_name, industry_code, contact, sns FROM user_brand_profiles WHERE user_id = $1 ORDER BY company_id`, [u.userId])).rows;
const PUT_V2 = (u: U, changes: any) => call(dmRouter, 'put', '/brand-basic-info/v2', u, { changes });
const GET_V2 = (u: U) => call(dmRouter, 'get', '/brand-basic-info/v2', u);
const KIT_V2 = (u: U) => call(dmRouter, 'get', '/brand-kit/v2', u);
const scopeOf = (u: U) => ({ companyId: u.companyId, userId: u.userId });

beforeAll(async () => {
  expect((await query(`SELECT to_regclass('public.user_brand_profiles') AS t`)).rows[0].t).toBeNull();   // 사본 = 원장 §2 까지(표 없음)
});

describe('P9 표가 없을 때', () => {
  it('읽기 = 회사 값 · 사용자 쓰기 = 503 DB_MIGRATION_PENDING · 회사 칸 바뀜 0', async () => {
    const co = await newCompany();
    const a = await newUser(co, 'user');
    const v = await GET_V2(a);
    expect(v.status).toBe(200);
    expect(v.body.basic_info.brand_name).toBe('회사 브랜드');
    expect(v.body.scope).toBe('user');
    const before = await companyRow(co);
    const w = await PUT_V2(a, { brand_name: 'A 브랜드' });
    expect(w.status).toBe(503);
    expect(w.body.code).toBe('DB_MIGRATION_PENDING');
    expect(await companyRow(co)).toEqual(before);
  });
});

describe('표 있음(C190-DDL-1)', () => {
  beforeAll(async () => {
    await pool.query(ledgerBlockSql('C190-DDL-1'));
    await pool.query(ledgerBlockSql('C190-DDL-1'));   // 두 번 = 그대로(IF NOT EXISTS)
  });

  it('P1 사용자 A 저장 → A = A 값 · 같은 회사 B · 관리자 = 회사 값 · 회사 칸 · 회사 킷 바뀜 0', async () => {
    const co = await newCompany();
    const [a, b, adm] = [await newUser(co, 'user'), await newUser(co, 'user'), await newUser(co, 'admin')];
    const before = await companyRow(co);
    const w = await PUT_V2(a, { brand_name: 'A 브랜드', industry_code: 'food', contact: { cs_phone: '010-0000-1001' } });
    expect(w.status).toBe(200);
    expect(w.body.skipped).toEqual([]);
    expect(w.body.basic_info.brand_name).toBe('A 브랜드');
    const va = await GET_V2(a);
    expect([va.body.basic_info.brand_name, va.body.basic_info.industry_code]).toEqual(['A 브랜드', 'food']);
    const ka = (await KIT_V2(a)).body.brand_kit;
    expect([ka.contact.cs_phone, ka.contact.phone, ka.primary_color]).toEqual(['010-0000-1001', '010-0000-0002', '#111111']);
    for (const other of [b, adm]) {
      const v = (await GET_V2(other)).body.basic_info;
      expect([v.brand_name, v.industry_code]).toEqual(['회사 브랜드', 'beauty']);
      expect((await KIT_V2(other)).body.brand_kit.contact.cs_phone).toBe('010-0000-0001');
    }
    expect(await companyRow(co)).toEqual(before);
  });

  it('P2 사용자가 여섯 칸을 바꾼 저장 = 브랜드명 · 업종 저장 + skipped 에 바꾼 칸만 · 불러온 값 그대로 = skipped 0', async () => {
    const co = await newCompany();
    const c = await newUser(co, 'user');
    const before = await companyRow(co);
    const w = await PUT_V2(c, {
      brand_name: 'C 브랜드', industry_code: 'food', company_name: '바꾼 상호', business_number: '000-00-00009',
      business_type: '제조', business_category: '문자', ceo_name: '김대표', address: '서울 시험로 1',
    });
    expect(w.status).toBe(200);
    expect(w.body.skipped.map((s: any) => `${s.field}:${s.reason}`).sort()).toEqual(
      ['business_category:admin_only', 'business_number:admin_only', 'business_type:admin_only', 'company_name:admin_only']);
    expect([w.body.basic_info.brand_name, w.body.basic_info.industry_code]).toEqual(['C 브랜드', 'food']);
    const same = await PUT_V2(c, { ...CO_VALUES, business_number: '0000000001', brand_name: 'C 브랜드', industry_code: 'food' });
    expect(same.status).toBe(200);
    expect(same.body.skipped).toEqual([]);
    expect(await companyRow(co)).toEqual(before);
  });

  it('P3 계정 사업자 = 그 묶음 통째(pickTaxbillParty 계정 단계) · 통신판매업 번호 빈 값 · B = 회사 칸 · 회사 단계 정산만 = 회사 칸', async () => {
    const co = await newCompany();
    const [d, d2, b] = [await newUser(co, 'user'), await newUser(co, 'user'), await newUser(co, 'user')];
    await accountParty(d, ACCOUNT);
    await accountParty(d2, { taxbill_biz_number: '000-00-00066', taxbill_company_name: '반쪽 상호' });   // 대표자 · 주소 빈 계정
    const vd = (await GET_V2(d)).body;
    expect(vd.legal_source).toBe('account');
    const want = pickTaxbillParty(Object.fromEntries(Object.entries(ACCOUNT).map(([k, v]) => [`acct_${k}`, v])));
    expect(want.source).toBe('account');
    expect(vd.basic_info).toMatchObject({
      company_name: want.companyName, business_number: want.bizNumber, ceo_name: want.ceoName, address: want.address,
      business_type: want.bizType, business_category: want.bizItem,
    });
    expect(vd.basic_info.company_name).toBe('계정 상호');
    expect((await brandLegalOf(scopeOf(d))).mail_order_no).toBe('');
    expect(((await brandKitRawOf(scopeOf(d))) as any).contact.mail_order_no).toBe('');
    const v2 = (await GET_V2(d2)).body.basic_info;
    expect([v2.company_name, v2.ceo_name, v2.address]).toEqual(['반쪽 상호', null, null]);   // 단계 섞기 0(회사 대표자 · 주소 안 붙음)
    const vb = (await GET_V2(b)).body;
    expect([vb.legal_source, vb.basic_info.company_name, vb.basic_info.business_number]).toEqual(['companies', '시험 상호', '000-00-00001']);
    expect((await brandLegalOf(scopeOf(b))).mail_order_no).toBe('2026-시험-0001');
    // 회사 단계 정산(user_id NULL)만 있는 회사 = 회사 칸(지금 그대로)
    const co3 = await newCompany({ business_number: '000-00-00044' });
    await insertMinimalRow(pool, 'billing_contacts', { company_id: co3, taxbill_biz_number: '000-00-00055', taxbill_company_name: '회사 단계 상호' });
    const u3 = await newUser(co3, 'user');
    const v3 = (await GET_V2(u3)).body;
    expect([v3.legal_source, v3.basic_info.business_number, v3.basic_info.company_name]).toEqual(['companies', '000-00-00044', '시험 상호']);
  });

  it('P4 관리자 · 계정 사업자 있음 = 여섯 칸 skipped(billing_owned) · 없음 = 회사 칸에 씀', async () => {
    const co = await newCompany();
    const [owned, adm] = [await newUser(co, 'admin'), await newUser(co, 'admin')];
    await accountParty(owned, ACCOUNT);
    const before = await companyRow(co);
    const w = await PUT_V2(owned, { business_type: '제조', company_name: '관리 상호' });
    expect(w.status).toBe(200);
    expect(w.body.skipped.map((s: any) => `${s.field}:${s.reason}`).sort()).toEqual(['business_type:billing_owned', 'company_name:billing_owned']);
    expect(await companyRow(co)).toEqual(before);
    const w2 = await PUT_V2(adm, { business_type: '제조' });
    expect(w2.status).toBe(200);
    expect(w2.body.skipped).toEqual([]);
    expect((await companyRow(co)).business_type).toBe('제조');
  });

  it('P5 물려받음 · 보낸 키만 · 옛 주소 저장 409 · 옛 읽기 = 회사 값', async () => {
    const co = await newCompany();
    const [a, adm] = [await newUser(co, 'user'), await newUser(co, 'admin')];
    expect((await PUT_V2(a, { brand_name: 'A 브랜드', contact: { phone: '010-0000-2001' } })).status).toBe(200);
    expect((await PUT_V2(a, { contact: { cs_phone: '010-0000-2002' } })).status).toBe(200);
    expect((await profileRow(a))[0].contact).toEqual({ phone: '010-0000-2001', cs_phone: '010-0000-2002' });
    expect((await PUT_V2(adm, { contact: { cs_phone: '010-0000-2003' } })).status).toBe(200);
    expect((await KIT_V2(a)).body.brand_kit.contact.cs_phone).toBe('010-0000-2002');   // 사용자 값 그대로
    expect((await PUT_V2(a, { contact: { cs_phone: '' } })).status).toBe(200);
    expect((await profileRow(a))[0].contact).toEqual({ phone: '010-0000-2001' });
    expect((await KIT_V2(a)).body.brand_kit.contact.cs_phone).toBe('010-0000-2003');
    expect((await PUT_V2(adm, { contact: { cs_phone: '010-0000-2004' } })).status).toBe(200);
    const ka = (await KIT_V2(a)).body.brand_kit.contact;
    expect([ka.cs_phone, ka.phone]).toEqual(['010-0000-2004', '010-0000-2001']);   // 물려받음 · 안 보낸 키 그대로

    // 옛 주소 저장 = 409 · 쓰기 0
    const snap = async () => ({ c: await companyRow(co), p: await profileRow(a) });
    const before = await snap();
    const olds: Array<[any, string, any]> = [
      [dmRouter, '/brand-basic-info', { ...CO_VALUES, brand_name: '옛 화면 값' }],
      [dmRouter, '/brand-basic-info', { changes: { brand_name: '옛 화면 값' } }],
      [companiesRouter, '/settings', { brand_name: '옛 화면 값', business_type: '제조', send_start_hour: 7 }],
      [dmRouter, '/brand-frame', { cs_phone: '010-0000-2099' }],
      [emailRouter, '/brand-frame', { cs_phone: '010-0000-2099' }],
      [dmRouter, '/brand-kit', { contact: { cs_phone: '010-0000-2099' } }],
      [dmRouter, '/brand-kit', { primary_color: '#222222', sns: { instagram: 'old' } }],
    ];
    for (const u of [a, adm]) {
      for (const [router, path, body] of olds) {
        const r = await call(router, 'put', path, u, body);
        expect([path, r.status, r.body?.code]).toEqual([path, 409, 'BRAND_FORM_RELOAD']);
      }
    }
    expect(await snap()).toEqual(before);
    // 시각 칸만 = 회사 킷(지금 그대로)
    expect((await call(dmRouter, 'put', '/brand-kit', adm, { primary_color: '#222222' })).status).toBe(200);
    expect((await companyRow(co)).brand_kit.primary_color).toBe('#222222');
    expect((await profileRow(a))[0].contact).toEqual({ phone: '010-0000-2001' });

    // 옛 읽기 = A 로 불러도 회사 값
    expect((await call(dmRouter, 'get', '/brand-basic-info', a)).body.basic_info.brand_name).toBe('회사 브랜드');
    expect((await call(dmRouter, 'get', '/brand-kit', a)).body.brand_kit.contact.phone).toBe('010-0000-0002');
    expect((await call(companiesRouter, 'get', '/settings', a)).body.brand_name).toBe('회사 브랜드');
    for (const router of [dmRouter, emailRouter]) {
      const f = (await call(router, 'get', '/brand-frame', a)).body.frame;
      expect([f.brand_name, f.cs_phone]).toEqual(['회사 브랜드', '010-0000-2004']);
    }
    // 새 머리 꼬리 = A 값
    expect((await call(dmRouter, 'get', '/brand-frame/v2', a)).body.frame.brand_name).toBe('A 브랜드');
  });

  it('P6 회사 설정 — 사용자 · 계정 사업자 관리자 · 열어 둔 뒤 등록된 계정 사업자 · 그 밖 관리자', async () => {
    const co = await newCompany();
    const [u, owned, late, adm] = [await newUser(co, 'user'), await newUser(co, 'admin'), await newUser(co, 'admin'), await newUser(co, 'admin')];
    const SET = (x: U, brand_changes: any) => call(companiesRouter, 'put', '/settings/v2', x, { brand_changes });
    const GETS = (x: U) => call(companiesRouter, 'get', '/settings/v2', x);
    const two = async () => { const r = await companyRow(co); return [r.brand_name, r.business_type]; };
    // 구현 2R #2 · 3R — 저장 답의 brand = 그 뒤 불러오기의 브랜드 네 칸(값 · 바꿀 수 있는 칸 · 사업자 출처 · 같은 범위 · 같은 판정)
    const four = (b: any) => ({ brand_name: b.brand_name, business_type: b.business_type, brand_editable: b.brand_editable, brand_legal_source: b.brand_legal_source });

    const wu = await SET(u, { brand_name: 'U 브랜드', business_type: '제조' });
    expect(wu.status).toBe(200);
    expect(wu.body.skipped).toEqual([{ field: 'business_type', reason: 'admin_only' }]);
    const gu = (await GETS(u)).body;
    expect(wu.body.brand).toEqual(four(gu));
    expect(wu.body.brand.business_type).toBe('도소매');   // 거른 칸 = 서버 값
    expect(gu.brand_name).toBe('U 브랜드');
    expect(gu.brand_editable).not.toContain('business_type');
    expect(await two()).toEqual(['회사 브랜드', '도소매']);

    await accountParty(owned, ACCOUNT);
    const go = (await GETS(owned)).body;
    expect(go.brand_editable).not.toContain('business_type');
    expect(go.business_type).toBe('소프트웨어');
    expect(go.brand_legal_source).toBe('account');
    const wo = await SET(owned, { business_type: '제조' });
    expect(wo.body.skipped).toEqual([{ field: 'business_type', reason: 'billing_owned' }]);
    expect(wo.body.brand).toEqual(four(go));
    expect(await two()).toEqual(['회사 브랜드', '도소매']);

    expect((await GETS(late)).body.brand_editable).toContain('business_type');   // 화면을 연 때
    await accountParty(late, { ...ACCOUNT, taxbill_biz_number: '000-00-00078' });   // 그 사이 계정 사업자 등록
    const wl = await SET(late, { business_type: '제조' });
    expect(wl.body.skipped).toEqual([{ field: 'business_type', reason: 'billing_owned' }]);
    expect(await two()).toEqual(['회사 브랜드', '도소매']);
    const gl = (await GETS(late)).body;
    expect(gl.brand_editable).not.toContain('business_type');
    // 구현 3R — 저장 답이 바로 잠금 · 출처를 바꾼다(다시 읽기 없이 화면이 읽기 전용 「소프트웨어」로)
    expect(wl.body.brand).toEqual(four(gl));
    expect([wl.body.brand.business_type, wl.body.brand.brand_legal_source, wl.body.brand.brand_editable.includes('business_type')]).toEqual(['소프트웨어', 'account', false]);

    const wa = await SET(adm, { brand_name: '관리 브랜드', business_type: '제조' });
    expect(wa.body.skipped).toEqual([]);
    const ga = (await GETS(adm)).body;
    expect([ga.brand_name, ga.business_type]).toEqual(['관리 브랜드', '제조']);
    expect(wa.body.brand).toEqual(four(ga));
    expect((await call(companiesRouter, 'put', '/settings/v2', adm, { send_start_hour: 8 })).body).not.toHaveProperty('brand');   // 브랜드를 안 보냄 = 답에 없음(화면 기준 그대로)
    expect(await two()).toEqual(['관리 브랜드', '제조']);
  });

  it('P6b 기본정보 탭(구현 3R) — 저장 답의 보기 = 그 뒤 불러오기 보기 · 열어 둔 뒤 등록된 계정 사업자 = 답이 바로 잠금 · 출처를 바꿈', async () => {
    const co = await newCompany();
    const [a, late] = [await newUser(co, 'user'), await newUser(co, 'admin')];
    const view = (b: any) => ({ basic_info: b.basic_info, editable: b.editable, legal_source: b.legal_source, scope: b.scope });
    const wa = await PUT_V2(a, { brand_name: 'A 브랜드' });
    expect(wa.status).toBe(200);
    expect(view(wa.body)).toEqual(view((await GET_V2(a)).body));
    expect(wa.body.scope).toBe('user');
    expect((await GET_V2(late)).body.editable).toContain('business_type');   // 탭을 연 때
    await accountParty(late, { ...ACCOUNT, taxbill_biz_number: '000-00-00079' });   // 그 사이 계정 사업자 등록
    const wl = await PUT_V2(late, { business_type: '제조' });
    expect(wl.body.skipped).toEqual([{ field: 'business_type', reason: 'billing_owned' }]);
    expect(view(wl.body)).toEqual(view((await GET_V2(late)).body));
    expect([wl.body.basic_info.business_type, wl.body.legal_source, wl.body.editable.includes('business_type')]).toEqual(['소프트웨어', 'account', false]);
  });

  it('P7 최종 렌더 — 머리 꼬리 · 템플릿 맞춤 · 여정 렌더 · 회사 줄 얹기 = 그 일의 주인 값', async () => {
    const co = await newCompany();
    const [a, b, adm] = [await newUser(co, 'user'), await newUser(co, 'user'), await newUser(co, 'admin')];
    await accountParty(a, ACCOUNT);
    await saveBrand(scopeOf(a), { isAdmin: false }, { basic: { brand_name: 'A 브랜드' } });
    const fa = (await brandFrameOf(scopeOf(a))).frame;
    const fb = (await brandFrameOf(scopeOf(b))).frame;
    expect([fa.brand_name, fa.company_name, fa.business_number, fa.mail_order_no]).toEqual(['A 브랜드', '계정 상호', '000-00-00077', '']);
    expect([fb.brand_name, fb.company_name, fb.business_number, fb.mail_order_no]).toEqual(['회사 브랜드', '시험 상호', '000-00-00001', '2026-시험-0001']);
    const sections = [{ type: 'tpl', props: { block: 'head', fields: {} } }, { type: 'tpl', props: { block: 'frame', fields: {} } }];
    const sa = await syncTemplateFrame(scopeOf(a), sections);
    const sb = await syncTemplateFrame(scopeOf(b), sections);
    expect([sa[0].props.fields.brand_name, sa[1].props.fields.company_name]).toEqual(['A 브랜드', '계정 상호']);
    expect([sb[0].props.fields.brand_name, sb[1].props.fields.company_name]).toEqual(['회사 브랜드', '시험 상호']);
    // 관리자가 대신 발행해도 범위 = DM 주인(부르는 쪽이 created_by 를 넘긴다 · 계약 시험 C6) → 주인 범위 값
    expect((await brandFrameOf({ companyId: co, userId: a.userId })).frame.brand_name).not.toBe((await brandFrameOf(scopeOf(adm))).frame.brand_name);
    expect((await loadJourneyRenderShared(co, a.userId)).company).toEqual({ name: '시험 상호', brand_name: 'A 브랜드' });
    expect((await loadJourneyRenderShared(co, b.userId)).company).toEqual({ name: '시험 상호', brand_name: '회사 브랜드' });
    expect((await withScopedBrandName({ id: co }, { companyId: co, userId: a.userId })).brand_name).toBe('A 브랜드');
    expect((await withScopedBrandName({ id: co }, { companyId: co, userId: null })).brand_name).toBe('회사 브랜드');
  });

  it('P8 한 줄 판단 — 계정이 다르면 기억 0 · 같은 계정 두 번 = 기억 · 브랜드를 바꾸면 다시', async () => {
    _resetLineJudgeMemory();
    const co = await newCompany();
    const [a, b] = [await newUser(co, 'user'), await newUser(co, 'user')];
    const judge = vi.mocked(judgeLineWithAi);
    judge.mockClear();
    const run = (u: U) => runLineJudge({ companyId: co, userId: u.userId, line: '봄 신상 20% 할인', lineFp: 'fp-c190-1216', productNames: [] });
    await run(a);
    await run(b);
    expect(judge).toHaveBeenCalledTimes(2);   // 둘 다 회사 브랜드를 물려받았어도 계정이 다르면 기억을 나누지 않는다
    await run(a);
    expect(judge).toHaveBeenCalledTimes(2);   // 같은 계정 · 같은 브랜드 = 기억
    await saveBrand(scopeOf(a), { isAdmin: false }, { basic: { brand_name: 'A 새 브랜드' } });
    await run(a);
    expect(judge).toHaveBeenCalledTimes(3);
    expect((await brandIdentityOf(scopeOf(a))).brand_name).toBe('A 새 브랜드');
  });

  it('P10 동시 저장 — 머리 꼬리 빈 칸 두 저장 = 앞 값이 남고 뒤는 건너뜀 · 같은 사용자 줄 두 저장 = 두 키 모두', async () => {
    const co = await newCompany();
    await query(`UPDATE companies SET brand_kit = brand_kit #- '{contact,cs_hours}' WHERE id = $1`, [co]);
    const [adm1, adm2, a] = [await newUser(co, 'admin'), await newUser(co, 'admin'), await newUser(co, 'user')];
    const [r1, r2] = await Promise.all([
      saveBrandFrame(scopeOf(adm1), { isAdmin: true }, { cs_hours: '평일 9시' }),
      saveBrandFrame(scopeOf(adm2), { isAdmin: true }, { cs_hours: '평일 10시' }),
    ]);
    const kept = (await companyRow(co)).brand_kit.contact.cs_hours;
    expect(['평일 9시', '평일 10시']).toContain(kept);
    expect([r1.skipped.includes('cs_hours'), r2.skipped.includes('cs_hours')].sort()).toEqual([false, true]);
    await Promise.all([
      saveBrand(scopeOf(a), { isAdmin: false }, { contact: { phone: '010-0000-4001' } }),
      saveBrand(scopeOf(a), { isAdmin: false }, { contact: { email: 'a@example.invalid' } }),
    ]);
    expect((await profileRow(a))[0].contact).toEqual({ phone: '010-0000-4001', email: 'a@example.invalid' });
  });

  it('P11 회사 경계 — 다른 회사 열쇠로 넣어 둔 줄 = 안 읽힘 · 저장이 그 줄을 만들거나 고치지 않음', async () => {
    const co = await newCompany();
    const other = await newCompany();
    const a = await newUser(co, 'user');
    await query(`INSERT INTO user_brand_profiles (user_id, company_id, brand_name, contact) VALUES ($1, $2, '다른 회사 줄', '{"cs_phone":"010-0000-5001"}')`, [a.userId, other]);
    expect((await brandIdentityOf(scopeOf(a))).brand_name).toBe('회사 브랜드');
    expect(((await brandKitRawOf(scopeOf(a))) as any).contact.cs_phone).toBe('010-0000-0001');
    await PUT_V2(a, { brand_name: 'A 브랜드' });
    const rows = (await query(`SELECT company_id, brand_name, contact FROM user_brand_profiles WHERE user_id = $1`, [a.userId])).rows;
    expect(rows.find((r: any) => r.company_id === other)).toEqual({ company_id: other, brand_name: '다른 회사 줄', contact: { cs_phone: '010-0000-5001' } });
    expect(rows.find((r: any) => r.company_id === co)?.brand_name).toBe('A 브랜드');
    expect(rows.length).toBe(2);
    // 다른 회사 범위로 부르면 그 회사 계정이 아니라 회사 범위(그 회사 값)
    expect((await brandIdentityOf({ companyId: other, userId: a.userId })).scope).toBe('company');
  });

  it('P12 한 동작 한 트랜잭션 — 킷 쓰기 실패 = 브랜드명도 그대로 · 회사 설정 브랜드 저장 실패 = 나머지 설정 칸도 그대로', async () => {
    const co = await newCompany();
    const adm = await newUser(co, 'admin');
    await query(`CREATE OR REPLACE FUNCTION t_c190_block() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN
        IF NEW.id = TG_ARGV[0]::uuid AND TG_ARGV[1] = 'kit' AND NEW.brand_kit IS DISTINCT FROM OLD.brand_kit THEN RAISE EXCEPTION 't_c190 kit'; END IF;
        IF NEW.id = TG_ARGV[0]::uuid AND TG_ARGV[1] = 'brand' AND NEW.brand_name IS DISTINCT FROM OLD.brand_name THEN RAISE EXCEPTION 't_c190 brand'; END IF;
        RETURN NEW;
      END $f$`);
    const before = await companyRow(co);
    await query(`CREATE TRIGGER t_c190_kit BEFORE UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION t_c190_block('${co}', 'kit')`);
    try {
      const r = await PUT_V2(adm, { brand_name: '관리 브랜드', contact: { cs_phone: '010-0000-6001' } });
      expect(r.status).toBe(500);
    } finally { await query(`DROP TRIGGER t_c190_kit ON companies`); }
    expect(await companyRow(co)).toEqual(before);
    await query(`CREATE TRIGGER t_c190_brand BEFORE UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION t_c190_block('${co}', 'brand')`);
    try {
      const r = await call(companiesRouter, 'put', '/settings/v2', adm, { send_start_hour: 7, daily_limit_per_customer: 3, brand_changes: { brand_name: '관리 브랜드' } });
      expect(r.status).toBe(500);
    } finally { await query(`DROP TRIGGER t_c190_brand ON companies`); }
    expect(await companyRow(co)).toEqual(before);
  });
  it('P12b 회사 설정 한 판(구현 1R #3) — 브랜드 저장 실패 = 광고 관문 · 피로도 · 여정 제외 칸도 그대로 · 막힘 없으면 같은 몸이 전부 저장', async () => {
    await pool.query(ledgerBlockSql('C110-DDL-1'));   // 이 사본에만 광고 관문 칸(원장 §1 대기 블록 그대로)
    resetAdGateSchemaCache();
    const plan = randomUUID();
    await insertMinimalRow(pool, 'plans', { id: plan, plan_code: `C190-${plan.slice(0, 8)}`, plan_name: 'paid', is_active: true });
    const co = await newCompany({ plan_id: plan });
    const adm = await newUser(co, 'admin');
    const snap = async () => (await query(
      `SELECT global_holdout_pct, fatigue_cap_days, fatigue_cap_max, automarketing_exclude_journey, brand_name, send_start_hour FROM companies WHERE id = $1`, [co])).rows[0];
    const body = { send_start_hour: 7, global_holdout_pct: 5, fatigue_cap_days: 7, fatigue_cap_max: 3, automarketing_exclude_journey: true, brand_changes: { brand_name: '관리 브랜드' } };
    const before = await snap();
    await query(`CREATE TRIGGER t_c190_brand2 BEFORE UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION t_c190_block('${co}', 'brand')`);
    try {
      const r = await call(companiesRouter, 'put', '/settings/v2', adm, body);
      expect(r.status).toBe(500);
    } finally { await query(`DROP TRIGGER t_c190_brand2 ON companies`); }
    expect(await snap()).toEqual(before);
    const ok = await call(companiesRouter, 'put', '/settings/v2', adm, body);
    expect(ok.status).toBe(200);
    const after = await snap();
    expect({ ...after, global_holdout_pct: Number(after.global_holdout_pct) }).toEqual({ global_holdout_pct: 5, fatigue_cap_days: 7, fatigue_cap_max: 3, automarketing_exclude_journey: true, brand_name: '관리 브랜드', send_start_hour: 7 });

  });
});

describe('P13 메일 다시 보내기(구현 1R #1)', () => {
  it('관리자 범위로 읽어 만들어도 자식 캠페인의 주인 = 원본 작성자(잠금 확인 · 발송 엔진 · 목록이 같은 주인)', async () => {
    const co = await newCompany();
    const u = await newUser(co, 'user');
    const pid = randomUUID();
    await insertMinimalRow(pool, 'email_campaigns', { id: pid, company_id: co, created_by: u.userId, name: '원본 메일', subject: '원본 제목', html_body: '<p>본문</p>', status: 'completed', sent_count: 1 });
    const parent = await getEmailCampaign(co, pid, null);   // 관리자 범위(ownerId 없음)
    expect(parent?.createdBy).toBe(u.userId);
    const child = await createResendChildCampaign(parent!);
    expect(child.createdBy).toBe(u.userId);
    expect((await query(`SELECT created_by, parent_campaign_id FROM email_campaigns WHERE id = $1`, [child.id])).rows[0]).toEqual({ created_by: u.userId, parent_campaign_id: pid });
  });
});
