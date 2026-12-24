/**
 * C207 꼬리 회사 정보 · 종목 · 업종 = 넣는 칸과 읽는 칸(★ 2026-12-24 · 설계서 docs/2026-12-24-c207-footer-company-info-design.md §5)
 *   T1 꼬리 칸(FRAME_FIELDS 를 그대로 읽음) = 고객사가 넣는 화면이 있다 · T2 막힘 글 · T3 막힘 답을 받는 화면 = 그 자리에서 창을 연다
 *   T4 슈퍼관리자가 쓰는 사업자 칸 = 서류가 읽는 칸 · T5 업태 칸은 사업자 서류 · 브랜드 CT 만 읽는다
 */
import { readFileSync, readdirSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { FRAME_FIELDS, frameMissingText } from '../dm/dm-brand-frame';

const BE = path.join(__dirname, '../..');
const FE = path.join(__dirname, '../../../../frontend/src');
const read = (root: string, f: string) => readFileSync(path.join(root, f), 'utf8');
const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!['node_modules', '__tests__', 'uploads'].includes(e.name)) walk(path.join(dir, e.name), out); }
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(path.join(dir, e.name));
  }
  return out;
};

describe('T1 꼬리 칸 = 넣는 화면이 있다', () => {
  const tab = read(FE, 'components/AiMemory/BrandBasicInfoTab.tsx');
  const kit = read(FE, 'components/AiMemory/BrandKitTab.tsx');
  it.each(FRAME_FIELDS.map((f) => [f.id, f.label] as const))('%s(%s)', (id) => {
    if (id === 'logo_url') { expect(kit).toContain('logo_url'); return; }
    // 입력 칸의 onChange 가 그 칸을 바꾼다
    expect(tab).toMatch(new RegExp(`onChange=\\{\\(e\\) => set(Info|Contact|Sns)\\(\\(s\\) => \\(\\{ \\.\\.\\.s, ${id}: e\\.target\\.value`));
  });
});

describe('T2 막힘 글', () => {
  it('조사 · 관리자 칸 안내', () => {
    expect(frameMissingText(['ceo_name', 'address'], 'companies', 'dm'))
      .toBe('꼬리에 대표자 · 주소가 비어 있어요. 회사 정보를 한 번 넣으면 모든 DM에 들어가요. 대표자 · 주소는 회사 관리자 계정에서 넣을 수 있어요.');
    expect(frameMissingText(['business_number'], 'companies', 'email')).toContain('사업자등록번호가 비어 있어요');
    expect(frameMissingText(['cs_phone'], 'companies', 'email')).toBe('꼬리에 고객센터 번호가 비어 있어요. 회사 정보를 한 번 넣으면 모든 메일에 들어가요.');
  });
  it('로고 = 브랜드 이름으로도 풀린다 · 정산 등록 사업자 = 고객센터', () => {
    expect(frameMissingText(['logo_url'], 'companies', 'dm')).toContain('꼬리에 로고나 브랜드 이름이 비어 있어요');
    expect(frameMissingText(['ceo_name'], 'account', 'dm')).toMatch(/대표자는 정산에 등록된 사업자 정보라 고객센터\([\d-]+\)에서 채워 드려요\.$/);
  });
});

describe('T3 막힘 답을 받는 화면', () => {
  /** 템플릿 발행 · 발송 잠금이 걸리는 주소(쓰기)를 부르는 화면 = 기계 추출 */
  const CALL = /\/dm\/\$\{[^}]+\}\/(publish|send-to-target)`|\/email\/campaigns\/\$\{[^}]+\}\/(complete|send|resend-non-openers)`|marketing-planner\/events\/\$\{[^`]+\}\/approve`/g;
  const pages = walk(FE).map((p) => ({ f: path.relative(FE, p).replace(/\\/g, '/'), s: readFileSync(p, 'utf8') })).filter((x) => x.s.search(CALL) >= 0);
  it('찾은 화면이 있다', () => expect(pages.map((p) => p.f)).toEqual(expect.arrayContaining(['components/make/MakeSendModal.tsx', 'pages/DmBuilderPage.tsx', 'pages/EmailCampaignsPage.tsx'])));
  it.each(pages.map((p) => [p.f, p.s] as const))('%s = askBrandInfo', (_f, s) => expect(/askBrandInfo\(\w/.test(s)).toBe(true));
  it('창 = App 에 하나 · 막다른 관리 화면 안내 0', () => {
    expect(read(FE, 'App.tsx').match(/<BrandInfoGate \/>/g)).toHaveLength(1);
    expect(read(FE, 'components/dm/template/DmTemplateWizard.tsx')).not.toContain('/manage');
  });
});

describe('T4 슈퍼관리자가 쓰는 사업자 칸 = 서류가 읽는 칸', () => {
  it('쓰는 칸마다 서류가 읽는다 · 아무도 읽지 않는 business_item 0', () => {
    const party = read(BE, 'utils/billing-settings.ts');
    const docs = ['company_name', 'business_number', 'ceo_name', 'address', 'business_type', 'business_category'];
    for (const k of docs) expect(party).toContain(`row?.${k}`);
    const admin = read(BE, 'routes/admin.ts');
    for (const k of docs) expect(admin).toMatch(new RegExp(`${k} = COALESCE\\(\\$\\d+, ${k}\\)`));
    // 옛 종목 칸(business_item)에는 값을 쓰지 않는다 · 새 칸에 쓰는 두 곳이 같은 문장에서 비운다(지운 종목이 옛 값으로 되살아나지 않게)
    const old = walk(BE).flatMap((p) => [...readFileSync(p, 'utf8').matchAll(/\bbusiness_item\s*=\s*[^\n]{0,48}/g)].map((m) => m[0]));
    expect(old).toHaveLength(2);
    for (const w of old) expect(w).toMatch(/^business_item = (NULL'|CASE WHEN \$\d+ IS NULL THEN business_item END)/);
    expect(read(FE, 'components/admin/tabs/CompaniesTab.tsx')).toContain('c.business_category');
  });
});

describe('T5 업태 칸은 사업자 서류 · 브랜드 CT 만 읽는다', () => {
  it('그 밖 백엔드 코드 0(주석 제외)', () => {
    const own = new Set(['routes/admin.ts', 'routes/companies.ts', 'utils/brand-scope.ts', 'utils/brand-basic-info.ts', 'utils/billing-pdf.ts', 'utils/billing-settings.ts', 'utils/taxbill-popbill.ts']);
    const hit = walk(BE).filter((p) => /\bbusiness_type\b/.test(readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')))
      .map((p) => path.relative(BE, p).replace(/\\/g, '/'));
    expect(hit.filter((f) => !own.has(f))).toEqual([]);
  });
  it('회사 설정 = 업종 칸 · 옛 화면이 보낸 업태 = 저장 0(새로 고침)', () => {
    const co = read(BE, 'routes/companies.ts');
    expect(co).toContain("if (brandChanges && 'business_type' in brandChanges) throw brandFormReload();");
    const st = read(FE, 'pages/Settings.tsx');
    expect(st).not.toContain('business_type');
    expect(st).toContain('pickChanged(brandBase, { brand_name, industry_code }');
  });
});

describe('T6 회사 정보가 바뀐 뒤 열려 있는 화면', () => {
  it('DM 편집 = 보내기 창 · 자세히 설정 창이 닫힌 뒤 · 발행을 누른 뒤 서버 값을 다시 읽는다(안 읽으면 다음 저장이 409 · 나간 DM 에 자동 저장)', () => {
    const page = read(FE, 'pages/DmBuilderPage.tsx');
    expect(page).toContain('useEffect(() => { if (!makeSendOpen) void useDmBuilderStore.getState().syncAfterRelease(); }, [makeSendOpen]);');
    expect(page).toContain('show={sendModalOpen} onClose={() => { setSendModalOpen(false); void useDmBuilderStore.getState().syncAfterRelease(); }}');
    const pub = page.slice(page.indexOf('const handlePublish = async ('), page.indexOf('const startPublish = async'));
    expect(pub).toMatch(/finally \{\s*void useDmBuilderStore\.getState\(\)\.syncAfterRelease\(\);/);
  });
  it('서버가 그리는 메일 미리보기를 부르는 곳 전부 = 저장 알림을 받는다', () => {
    const callers = walk(FE).filter((p) => /\/api\/email\/render-preview'/.test(readFileSync(p, 'utf8'))).map((p) => path.relative(FE, p).replace(/\\/g, '/')).sort();
    expect(callers).toEqual(['components/email/EmailVisualEditor.tsx', 'hooks/useRenderedHtml.ts']);
    for (const f of callers) expect(read(FE, f), f).toMatch(/, brandTick\]\);/);
    expect(read(FE, 'components/AiMemory/BrandBasicInfoTab.tsx')).toContain('brandInfoSaved();');
  });
  it('슈퍼관리자 회사 창 = 사업자 · 업종 칸은 창에서 바꿨을 때만 보낸다', () => {
    const m = read(FE, 'components/admin/company-detail/CompanyDetailModal.tsx');
    for (const k of ['companyName', 'businessNumber', 'ceoName', 'businessType', 'businessCategory', 'address', 'industryCode']) expect(m).toContain(`${k}: changed('${k}')`);
  });
});
