// replaces: none
/**
 * C207 꼬리 회사 정보 · 종목 · 업종 — 실 PostgreSQL 판(★ 2026-12-24 · 설계서 docs/2026-12-24-c207-footer-company-info-design.md §5)
 *   Q1 임은지 접수 그대로(사업장 주소 · 대표자 빔 · 탭 주소만 있음) → 막힘 글 · 대표자만 넣으면 풀리고 꼬리에 대표자 · 적어 둔 주소
 *   Q2 [보내기] 로 바로 보내는 첫 발행도 같은 잠금 · Q3 정산 등록 사업자 = 다른 주소를 섞지 않음 · Q4 템플릿 메일 받아 보기 = 지금 회사 정보
 *   Q5 AI 재료 업종 글 = 업종 칸 이름 → 업태 글 → 없음 · Q6 슈퍼관리자 저장 = 종목 칸 하나 · 옛 화면 409
 */
import { describe, it, expect, vi } from 'vitest';

vi.hoisted(() => { process.env.JWT_SECRET = process.env.JWT_SECRET || 'c207-test-only-jwt-secret-000000000000'; });
vi.mock('../../middlewares/auth', async (orig) => { const pass = (_q: any, _s: any, n: any) => n(); return { ...(await orig<any>()), authenticate: pass, requireSuperAdmin: pass }; });
vi.mock('../../config/database', async (orig) => ({ ...(await orig<any>()), mysqlQuery: vi.fn(async () => []) }));
vi.mock('../../config/defaults', async (orig) => {
  const real: any = await orig();
  return { ...real, redis: { set: vi.fn(async () => 'OK'), get: vi.fn(async () => null), del: vi.fn(async () => 1) } };
});

import { randomUUID } from 'crypto';
import { pool, query } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { dmRouter } from '../../routes/dm';
import adminRouter from '../../routes/admin';
import { saveBrand, withScopedBrandName } from '../brand-scope';
import { brandFrameOf } from '../dm/dm-brand-frame';
import { dmPublishBlockOf } from '../dm/dm-publish-core';
import { getDmDetail } from '../dm/dm-builder';
import { templateEmailNow, templateReleaseBlock } from '../dm/dm-template-build';
import { templatesFor } from '../dm/dm-template-registry';
import { renderDmViewerHtml } from '../dm/dm-viewer';

const TPL = templatesFor('dm')[0].key;
const ADMIN = { isAdmin: true };
/** 접수 때 인비토와 같은 꼴 — 대표자 · 사업장 주소 빔 · 탭에 적은 주소는 킷 연락처에 */
async function newCompany(extra: Record<string, unknown> = {}, contact: Record<string, string> = {}): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'companies', { id, company_name: '시험 상호', brand_name: '시험 브랜드', business_number: '000-00-00001', business_type: '도소매', business_category: '화장품', ceo_name: null, address: null, industry_code: null, ...extra });
  await query(`UPDATE companies SET brand_kit = $1::jsonb WHERE id = $2`, [JSON.stringify({ contact: { cs_phone: '010-0000-0001', address: '서울 탭에적은로 7', ...contact } }), id]);
  return id;
}
const tplBlock = (block: string, fields: Record<string, unknown> = {}) => ({ id: randomUUID(), type: 'tpl', order: 0, visible: true, props: { block, fields } });
async function newUser(co: string): Promise<string> {
  const id = randomUUID();
  await insertMinimalRow(pool, 'users', { id, company_id: co, user_type: 'user', is_active: true, phone: '010-0000-3101', login_id: `t-1224-c207-${id.slice(0, 8)}` });
  return id;
}
async function newDm(co: string, author?: string): Promise<string> {
  const id = randomUUID(); const by = author || await newUser(co);
  await insertMinimalRow(pool, 'dm_pages', { id, company_id: co, title: '시험 템플릿 DM', status: 'draft', layout_mode: 'scroll', template_id: TPL, created_by: by, short_code: null });
  await query(`UPDATE dm_pages SET sections = $1::jsonb WHERE id = $2`, [JSON.stringify([tplBlock('head', { brand_name: '시험 브랜드' }), tplBlock('frame')]), id]);
  return id;
}
const footer = async (dm: string) => (await query(`SELECT sections FROM dm_pages WHERE id = $1`, [dm])).rows[0].sections.find((s: any) => s.props.block === 'frame').props.fields;
function handle(router: any, method: string, path: string) {
  const layer = router.stack.find((l: any) => l.route?.path === path && l.route.methods?.[method]);
  return layer.route.stack[layer.route.stack.length - 1].handle;
}
async function call(router: any, method: string, path: string, req: any) {
  const out: { status: number; body: any } = { status: 200, body: null };
  const res: any = { status(c: number) { out.status = c; return res; }, json(b: any) { out.body = b; return res; }, on() { return res; }, once() { return res; } };
  await handle(router, method, path)({ params: {}, query: {}, body: {}, headers: {}, ip: '127.0.0.1', get: () => undefined, ...req }, res);
  return out;
}

describe('C207 실 PG', () => {
  it('Q1 접수 재현 → 대표자만 넣으면 풀리고 적어 둔 주소가 꼬리에 들어간다', async () => {
    const co = await newCompany();
    const dm = await newDm(co);
    const block = await dmPublishBlockOf(co, dm);
    expect([block?.code, block?.error]).toEqual(['TEMPLATE_FRAME_MISSING', '꼬리에 대표자가 비어 있어요. 회사 정보를 한 번 넣으면 모든 DM에 들어가요. 대표자는 회사 관리자 계정에서 넣을 수 있어요.']);
    await saveBrand({ companyId: co, userId: null }, ADMIN, { basic: { ceo_name: '김대표' } });
    expect(await dmPublishBlockOf(co, dm)).toBeNull();
    expect(await footer(dm)).toMatchObject({ ceo_name: '김대표', address: '서울 탭에적은로 7' });
    // 사업장 주소를 넣으면 그 값이 이긴다
    await saveBrand({ companyId: co, userId: null }, ADMIN, { basic: { address: '서울 사업장로 1' } });
    expect((await brandFrameOf({ companyId: co, userId: null })).frame.address).toBe('서울 사업장로 1');
  });

  it('Q1b 편집기에서 저장한 DM(pages) = 고객 화면이 읽는 자리도 맞춘다 · 다른 블록 · 쪽 이름 그대로', async () => {
    const co = await newCompany();
    const dm = await newDm(co);
    const [head, frame] = [tplBlock('head', { brand_name: '시험 브랜드' }), tplBlock('frame')];
    const text = { id: 't1', type: 'text_card', order: 1, visible: true, props: { body: '본문' } };
    await query(`UPDATE dm_pages SET pages = $1::jsonb, sections = $2::jsonb WHERE id = $3`, [JSON.stringify([{ id: 'p1', name: '첫 쪽', sections: [head, text] }, { id: 'p2', name: '둘째 쪽', sections: [frame] }]), JSON.stringify([head, text, frame]), dm]);
    await saveBrand({ companyId: co, userId: null }, ADMIN, { basic: { ceo_name: '김대표' } });
    expect(await dmPublishBlockOf(co, dm)).toBeNull();
    const row = (await query(`SELECT pages, sections FROM dm_pages WHERE id = $1`, [dm])).rows[0];
    expect(row.pages.map((p: any) => [p.id, p.name, p.sections.length])).toEqual([['p1', '첫 쪽', 2], ['p2', '둘째 쪽', 1]]);
    expect(row.pages[0].sections[1]).toEqual(text);
    expect(row.pages[1].sections[0].props.fields).toMatchObject({ ceo_name: '김대표', address: '서울 탭에적은로 7' });
    expect(row.sections).toEqual(row.pages.flatMap((p: any) => p.sections));
    const html = renderDmViewerHtml({ id: dm, title: '시험', layout_mode: 'scroll', pages: row.pages, sections: row.sections } as any);
    expect(html).toContain('김대표');
  });

  it('Q1c 읽은 뒤 다른 창이 저장했으면 덮지 않고 멈춘다 · 다시 누르면 새 본문으로 처음부터 판정하고 꼬리를 맞춘다', async () => {
    const co = await newCompany({ ceo_name: '김대표' });
    const dm = await newDm(co);
    const stale = await getDmDetail(dm, co);   // 발행 창이 읽은 값
    const text = { id: 't1', type: 'text_card', order: 1, visible: true, props: { body: '다른 창이 고친 문구' } };
    const other = [...stale.sections, text];
    await query(`UPDATE dm_pages SET sections = $1::jsonb, pages = $2::jsonb WHERE id = $3`, [JSON.stringify(other), JSON.stringify([{ id: 'p1', sections: other }]), dm]);
    const read = async () => (await query(`SELECT pages, sections FROM dm_pages WHERE id = $1`, [dm])).rows[0];
    expect((await templateReleaseBlock({ companyId: co, userId: null }, 'dm', stale))?.code).toBe('DM_SAVING');
    expect((await read()).sections).toEqual(other);
    expect(await dmPublishBlockOf(co, dm)).toBeNull();
    const row = await read();
    for (const list of [row.sections, row.pages[0].sections]) {
      expect(list.find((s: any) => s.id === 't1')).toEqual(text);
      expect(list.find((s: any) => s.props.block === 'frame').props.fields.ceo_name).toBe('김대표');
    }
  });

  it('Q2 [보내기] 첫 발행 = 같은 잠금(발행 · 주소 0)', async () => {
    // ★ 2026-12-31 C225 — 발송 라인이 없으면 이 잠금보다 먼저 멈춘다 → 실제 회사처럼 라인을 준다
    const line = randomUUID();
    await insertMinimalRow(pool, 'sms_line_groups', { id: line, group_name: `c207-${line.slice(0, 8)}`, group_type: 'bito', sms_tables: ['SMSQ_SEND_13'], is_active: true });
    const co = await newCompany({ line_group_id: line });
    const dm = await newDm(co);
    const r = await call(dmRouter, 'post', '/:id/send-to-target', { params: { id: dm }, user: { companyId: co, userId: randomUUID(), userType: 'company_admin' }, body: { allCustomers: true, messageText: '시험 문자' } });
    expect([r.status, r.body.code]).toEqual([400, 'TEMPLATE_FRAME_MISSING']);
    expect((await query(`SELECT status, short_code FROM dm_pages WHERE id = $1`, [dm])).rows[0]).toEqual({ status: 'draft', short_code: null });
  });

  it('Q3 정산에 등록된 계정 사업자 = 회사 · 탭 주소를 섞지 않고 고객센터 안내', async () => {
    const co = await newCompany({ ceo_name: '회사대표', address: '서울 회사로 1' });
    const u = await newUser(co);
    await insertMinimalRow(pool, 'billing_contacts', { company_id: co, user_id: u, taxbill_biz_number: '000-00-00077', taxbill_company_name: '계정 상호' });
    const f = await brandFrameOf({ companyId: co, userId: u });
    expect([f.legal_source, f.frame.address, f.missing]).toEqual(['account', '', ['ceo_name', 'address']]);
    expect((await dmPublishBlockOf(co, await newDm(co, u)))?.error).toContain('정산에 등록된 사업자 정보라 고객센터(');
  });

  it('Q4 템플릿 메일 받아 보기 · HTML 저장 = 지금 회사 정보(HTML · 평문) · 템플릿이 아니면 그대로', async () => {
    const co = await newCompany({ ceo_name: '이영희' });
    const saved = { sections: [tplBlock('head'), tplBlock('frame', { ceo_name: '김철수' })], htmlBody: '<p>김철수</p>', textBody: '김철수', design: null, createdBy: null };
    const now = await templateEmailNow(co, saved);
    for (const body of [now.htmlBody, String(now.textBody)]) { expect(body).toContain('이영희'); expect(body).not.toContain('김철수'); }
    const plain = { ...saved, sections: [] };
    expect(await templateEmailNow(co, plain)).toBe(plain);
  });

  it('Q5 AI 재료 업종 글 = 업종 칸 이름 → 업태 글 → 없음', async () => {
    const text = async (extra: Record<string, unknown>) => (await withScopedBrandName({}, { companyId: await newCompany(extra), userId: null })).industry_text;
    expect(await text({ industry_code: 'beauty', business_type: '도소매' })).toBe('뷰티/화장품');
    expect(await text({ industry_code: null, business_type: '도소매' })).toBe('도소매');
    expect(await text({ industry_code: null, business_type: null })).toBeNull();
  });

  it('Q6 슈퍼관리자 저장 = 종목은 서류가 읽는 칸 · 안 보낸 칸 그대로 · 옛 화면(businessItem) = 409 쓰기 0', async () => {
    const co = await newCompany();
    const put = (body: any) => call(adminRouter, 'put', '/companies/:id', { params: { id: co }, user: { userId: randomUUID(), userType: 'super_admin' }, body });
    const row = async () => (await query(`SELECT company_name, business_type, business_category, industry_code FROM companies WHERE id = $1`, [co])).rows[0];
    expect((await put({ businessCategory: '화장품 및 잡화' })).status).toBe(200);
    expect(await row()).toEqual({ company_name: '시험 상호', business_type: '도소매', business_category: '화장품 및 잡화', industry_code: null });
    // 옛 종목 칸만 있던 회사 — 다른 칸 저장 = 옛 값 그대로 · 종목을 지우면 옛 칸도 빔(되살아나지 않음) · 회사 관리자가 써도 같음
    const two = async () => { const r = (await query(`SELECT business_item, business_category FROM companies WHERE id = $1`, [co])).rows[0]; return [r.business_item, r.business_category]; };
    const back = () => query(`UPDATE companies SET business_item = '화장품', business_category = NULL WHERE id = $1`, [co]);
    await back(); expect((await put({ contactName: '담당' })).status).toBe(200); expect(await two()).toEqual(['화장품', null]);
    expect((await put({ businessCategory: '' })).status).toBe(200); expect(await two()).toEqual([null, '']);
    await back(); await saveBrand({ companyId: co, userId: null }, ADMIN, { basic: { business_category: '잡화' } }); expect(await two()).toEqual([null, '잡화']);
    await put({ businessCategory: '화장품 및 잡화' });
    const old = await put({ companyName: '옛 화면', businessItem: '', businessType: 'cosmetics', industryCode: '' });
    expect([old.status, old.body.code]).toEqual([409, 'BRAND_FORM_RELOAD']);
    expect(await row()).toEqual({ company_name: '시험 상호', business_type: '도소매', business_category: '화장품 및 잡화', industry_code: null });
  });
});
