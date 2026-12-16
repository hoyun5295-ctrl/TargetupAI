// replaces: none
/**
 * C190 브랜드 학습 계정마다 · 계약 시험(★ 2026-12-16 · 설계서 docs/2026-12-16-brand-basic-info-per-user-design.md §7 C1 ~ C7)
 *
 * 손으로 정한 기대(독립 출처 = 설계서 문장 · 대상 = 소스에서 기계로 뽑는다):
 *   C1 companies 의 brand_name · industry_code · brand_kit(통째 · 별칭.*) 을 읽는 SQL = CT 파일 안만 · 면제 = 「회사 단위가 뜻」 자리(자리마다 이유 · 낡은 면제 = 실패)
 *   C2 옛 회사 키 함수를 부르는 곳 = CT 파일 안만(주석 제외)
 *   C3 CT 읽기 · 쓰기 · 머리 꼬리 · 발행 잠금 함수의 첫 인자 = BrandScope
 *   C4 관리자 칸 목록 한 벌(BRAND_ADMIN_FIELDS) · 머리 꼬리 칸 표의 관리자 표시 = 그 목록 ∩ 칸 표
 *   C5 화면 계약(잠금 = 서버 editable · 저장 = 요청 하나 · 바꾼 칸만 · 주소 표)
 *   C6 저장된 일감 · 자동 경로의 범위 사용자 = 그 일감의 주인 칸
 *   C7 한 줄 판단 기억 열쇠 = 회사 · 요청 계정 · 범위 브랜드명 · 업종 · 지문 · 차감 멱등 열쇠 = 회사 · 지문 그대로
 */
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

vi.mock('../../config/database', () => ({ query: vi.fn(async () => ({ rows: [] })), withTransaction: vi.fn(), pool: {} }));

import { BRAND_ADMIN_FIELDS } from '../brand-scope';
import { FRAME_FIELDS } from '../dm/dm-brand-frame';

const BE = path.join(__dirname, '..', '..');
const FE = path.join(BE, '..', '..', 'frontend', 'src');
const read = (p: string) => fs.readFileSync(p, 'utf-8');
const rel = (f: string) => path.relative(BE, f).replace(/\\/g, '/');
function files(dir: string, re: RegExp): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'node_modules') out.push(...files(p, re)); }
    else if (re.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}
const BACKEND = files(BE, /\.ts$/);
const CT_FILES = ['utils/brand-scope.ts', 'utils/brand-basic-info.ts', 'utils/dm/dm-brand-kit.ts'];
/** 줄의 이 위치가 주석 안인가(줄 머리 * · // · /* 또는 같은 줄 앞쪽 //) */
const inComment = (src: string, at: number) => {
  const head = src.slice(src.lastIndexOf('\n', at - 1) + 1, at);
  return /^\s*(\*|\/\/|\/\*)/.test(head) || /(^|[^:'"`])\/\//.test(head);
};

// ── C1 ──
const STR_RE = /`(?:\\[\s\S]|\$\{(?:[^{}]|\{[^{}]*\})*\}|[^`\\])*`|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g;
const SQL_KW = new Set(['where', 'left', 'right', 'inner', 'join', 'on', 'set', 'group', 'order', 'limit', 'for', 'union', 'cross', 'full']);
/** companies 를 읽는 SQL 중 브랜드 칸을 읽는 것(칸 이름 · 회사 별칭.* · SELECT *) */
function brandSqlSites(): { file: string; line: number; sql: string }[] {
  const out: { file: string; line: number; sql: string }[] = [];
  for (const f of BACKEND) {
    const src = read(f);
    for (const m of src.matchAll(STR_RE)) {
      const s = m[0];
      if (!/\b(SELECT|UPDATE|INSERT)\b/i.test(s) || !/\bcompanies\b/.test(s)) continue;
      const named = /\b(brand_name|industry_code)\b|brand_kit/.test(s);
      const from = s.match(/\b(?:FROM|JOIN)\s+companies(?:\s+(?:AS\s+)?([a-z_]\w*))?/i);
      const alias = from?.[1] && !SQL_KW.has(from[1].toLowerCase()) ? from[1] : null;
      const star = !!from && (/SELECT\s+\*/i.test(s) || (alias !== null && new RegExp(`\\b${alias}\\.\\*`).test(s)));
      if (!named && !star) continue;
      if (/information_schema\.columns/.test(s)) continue;   // 칸 있음 확인(값 읽기 아님)
      out.push({ file: rel(f), line: src.slice(0, m.index).split('\n').length, sql: s.replace(/\s+/g, ' ') });
    }
  }
  return out;
}
/** 면제 = 「회사 단위가 뜻」(설계서 §5-3 마지막 줄) · 자리마다 이유 */
const C1_EXEMPT: { file: string; has: string; why: string }[] = [
  { file: 'routes/admin.ts', has: 'UPDATE companies SET company_name = COALESCE', why: '슈퍼관리자 회사 편집 = 회사 칸 자체를 고친다' },
  { file: 'routes/admin.ts', has: 'SELECT c.*, p.plan_name, (SELECT COUNT(*) FROM customers', why: '슈퍼관리자 회사 상세 = 회사 칸 그대로 보인다' },
  { file: 'routes/companies.ts', has: 'SELECT c.*, p.plan_name, p.plan_code, -- ', why: '슈퍼관리자 고객사 목록 = 회사 칸 그대로' },
  { file: 'routes/companies.ts', has: 'SELECT c.*, p.plan_name, p.plan_code, p.max_customers', why: '슈퍼관리자 고객사 상세(requireSuperAdmin) = 회사 칸 그대로' },
  { file: 'utils/performance-benchmark.ts', has: 'INSERT INTO benchmark_company_daily', why: '회사 업종별 성과 비교 = 회사 단위 통계' },
  { file: 'utils/training-logger.ts', has: 'SELECT name, brand_tone, industry_code FROM companies', why: '학습 기록의 회사 업종 = 회사 단위' },
  { file: 'utils/sns-tag-set.ts', has: 'brand_kit', why: '킷 중 회사 공통 태그(sns_tag_set) · 채널 말투(sns_channel_voice) 키만 읽고 쓴다(연락처 · SNS 칸 0)' },
];

describe('C1 브랜드 칸 SQL = CT 파일 안만', () => {
  const sites = brandSqlSites();
  it('CT 밖 자리는 전부 면제 표에 있다(회사 단위가 뜻)', () => {
    const outside = sites.filter((s) => !CT_FILES.includes(s.file));
    const bad = outside.filter((s) => !C1_EXEMPT.some((e) => e.file === s.file && s.sql.includes(e.has)));
    expect(bad.map((s) => `${s.file}:${s.line} ${s.sql.slice(0, 120)}`)).toEqual([]);
  });
  it('낡은 면제 0 · 면제마다 이유', () => {
    for (const e of C1_EXEMPT) {
      expect(e.why.length, e.has).toBeGreaterThan(5);
      expect(sites.some((s) => s.file === e.file && s.sql.includes(e.has)), `낡은 면제: ${e.file} ${e.has}`).toBe(true);
    }
  });
  it('CT 가 실제로 읽는다(뽑기가 살아 있다)', () => {
    expect(sites.some((s) => s.file === 'utils/brand-scope.ts' && /c\.brand_name, c\.industry_code/.test(s.sql))).toBe(true);
  });
});

// ── C2 ──
const OLD_FNS = ['getBrandBasicInfo', 'updateBrandBasicInfo', 'getCompanyBrandKitRaw', 'getCompanyBrandKit', 'updateCompanyBrandKit', 'mergeBrandKitContact', 'setBrandKitLogoIfEmpty', 'resolveCompanyIndustry'];
describe('C2 옛 회사 키 함수 = CT 파일 안만', () => {
  it('backend src 호출 · import 전수(주석 제외)', () => {
    const bad: string[] = [];
    const re = new RegExp(`\\b(${OLD_FNS.join('|')})\\b`, 'g');
    for (const f of BACKEND) {
      if (CT_FILES.includes(rel(f))) continue;
      const src = read(f);
      for (const m of src.matchAll(re)) {
        if (inComment(src, m.index!)) continue;
        bad.push(`${rel(f)}:${src.slice(0, m.index).split('\n').length} ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

// ── C3 ──
const SCOPE_FIRST: { file: string; fns: string[] }[] = [
  { file: 'utils/brand-scope.ts', fns: ['brandIdentityOf', 'brandLegalOf', 'brandProtectedWordsOf', 'brandDisplayNameOf', 'brandBasicOf', 'brandIndustryOf', 'brandKitRawOf', 'brandKitOf', 'brandViewOf', 'saveBrand'] },
  { file: 'utils/dm/dm-brand-frame.ts', fns: ['brandFrameOf', 'saveBrandFrame'] },
  { file: 'utils/dm/dm-template-build.ts', fns: ['syncTemplateFrame', 'templateReleaseBlock', 'templateGalleryOf'] },
  { file: 'utils/email/email-send-gate.ts', fns: ['emailReleaseBlocker'] },
];
describe('C3 첫 인자 = BrandScope', () => {
  it('내보내기 서명', () => {
    for (const { file, fns } of SCOPE_FIRST) {
      const src = read(path.join(BE, file));
      for (const fn of fns) {
        const m = src.match(new RegExp(`export (?:async )?function ${fn}\\(\\s*(\\w+)\\s*:\\s*([\\w.]+)`));
        expect(m, `${file} ${fn} 서명을 못 찾음`).not.toBeNull();
        expect(m![2], `${file} ${fn}`).toBe('BrandScope');
      }
    }
  });
  it('회사 줄에 범위 브랜드명을 얹는 함수 = 둘째 인자가 BrandScope', () => {
    expect(read(path.join(BE, 'utils/brand-scope.ts'))).toMatch(/export async function withScopedBrandName<T extends object>\(row: T \| undefined \| null, scope: BrandScope/);
  });
});

// ── C4 ──
const LEGAL = ['company_name', 'business_number', 'business_type', 'business_category', 'ceo_name', 'address', 'mail_order_no'];
describe('C4 관리자 칸 목록 한 벌', () => {
  it('머리 꼬리 칸 표의 관리자 표시 = BRAND_ADMIN_FIELDS ∩ 칸 표', () => {
    const admin = new Set<string>(BRAND_ADMIN_FIELDS);
    for (const f of FRAME_FIELDS) expect(f.admin, f.id).toBe(admin.has(f.id));
    expect(FRAME_FIELDS.find((f) => f.id === 'mail_order_no')?.admin).toBe(true);
    expect(read(path.join(BE, 'utils/dm/dm-brand-frame.ts'))).not.toMatch(/admin:\s*(true|false)/);
  });
  it('관리자 · 법정 칸 배열은 CT 한 곳(이름에 ADMIN · LEGAL 이 든 배열 · 법정 칸 둘 이상)', () => {
    const bad: string[] = [];
    for (const f of BACKEND) {
      if (rel(f) === 'utils/brand-scope.ts') continue;
      const src = read(f);
      for (const m of src.matchAll(/\b(\w*(?:ADMIN|LEGAL|Admin|Legal)\w*)\s*(?::[^=\n]+)?=\s*(?:new Set(?:<[^>]*>)?\()?\[([^\]]*)\]/g)) {
        const n = LEGAL.filter((k) => m[2].includes(`'${k}'`)).length;
        if (n >= 2) bad.push(`${rel(f)}:${src.slice(0, m.index).split('\n').length} ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

// ── C5 ──
const FRONT = files(FE, /\.(ts|tsx)$/);
const frel = (f: string) => path.relative(FE, f).replace(/\\/g, '/');
/** 화면 소스의 주소 글자(주석 제외) = [파일, 주소] */
function addressSites(word: string): { file: string; url: string }[] {
  const out: { file: string; url: string }[] = [];
  const re = new RegExp(`/api/(?:dm|email|companies)/${word}(/v2)?\\b`, 'g');
  for (const f of FRONT) {
    const src = read(f);
    for (const m of src.matchAll(re)) {
      if (inComment(src, m.index!)) continue;
      out.push({ file: frel(f), url: m[0] });
    }
  }
  return out;
}
describe('C5 화면 계약', () => {
  const tab = read(path.join(FE, 'components/AiMemory/BrandBasicInfoTab.tsx'));
  const settings = read(path.join(FE, 'pages/Settings.tsx'));
  it('기본정보 탭 — 사업자 네 칸 잠금 = 서버 editable · 저장 = 요청 하나(몸 { changes }) · 킷 주소 저장 0', () => {
    for (const k of ['company_name', 'business_number', 'business_type', 'business_category', 'brand_name', 'industry_code']) {
      expect(tab, k).toContain(`disabled={!can('${k}')}`);
    }
    expect(tab).toContain("const can = (key: string) => editable.includes(key);");
    expect(tab).toContain('const changes: Record<string, unknown> = pickChanged(base.info, info, can);');
    expect(tab).toContain('body: JSON.stringify({ changes })');
    expect(tab.match(/method: 'PUT'/g)?.length).toBe(1);
    expect(tab).not.toMatch(/\/api\/dm\/brand-kit[`'"]/);
    expect(tab).not.toMatch(/\/api\/dm\/brand-basic-info[`'"]/);
  });
  it('회사 설정 — 업종 잠금 = 서버 brand_editable(isAdmin 0) · 잠긴 업종 = 읽기 전용 글자 · 브랜드 두 칸 = brand_changes 안에만', () => {
    expect(settings).toContain("{brandEditable.includes('business_type') ? (");
    expect(settings).toContain('BUSINESS_TYPE_OPTIONS.find((o) => o.value === settings.business_type)?.label || settings.business_type');
    const lockAt = settings.indexOf("{brandEditable.includes('business_type') ? (");
    expect(settings.slice(lockAt - 200, lockAt + 800)).not.toContain('isAdmin');
    expect(settings).toContain('send_priority_order, brand_name, business_type, ...rest } = settings;');
    expect(settings).toContain("const brandChanges = pickChanged(brandBase, { brand_name, business_type }, (k) => brandEditable.includes(k));");
    expect(settings).toContain('if (Object.keys(brandChanges).length) body.brand_changes = brandChanges;');
  });
  it('주소 표 — 기본정보 · 머리 꼬리 = 전부 /v2 · 회사 설정 = Settings 만 /v2 · 킷 = 범위 셋 /v2 · 시각 둘 옛 주소', () => {
    const basic = addressSites('brand-basic-info');
    expect(basic.length).toBeGreaterThan(0);
    expect(basic.filter((s) => !s.url.endsWith('/v2'))).toEqual([]);
    const frame = addressSites('brand-frame');
    expect(frame.map((s) => `${s.file} ${s.url}`).sort()).toEqual(['components/dm/tpl-api.ts /api/dm/brand-frame/v2', 'components/dm/tpl-api.ts /api/email/brand-frame/v2']);
    const set = addressSites('settings');
    expect(set.filter((s) => s.url.endsWith('/v2')).map((s) => s.file)).toEqual(['pages/Settings.tsx', 'pages/Settings.tsx']);
    expect(set.filter((s) => !s.url.endsWith('/v2')).map((s) => s.file).sort()).toEqual([
      'components/AutoSendFormModal.tsx', 'components/DmSendAndTrackModal.tsx', 'components/make/MakeSendModal.tsx',
      'pages/AiLinePage.tsx', 'pages/Dashboard.tsx', 'pages/Dashboard.tsx', 'pages/Dashboard.tsx',
    ]);
    const kit = addressSites('brand-kit');
    expect(kit.filter((s) => s.url.endsWith('/v2')).map((s) => s.file).sort()).toEqual([
      'components/AiMemory/BrandBasicInfoTab.tsx', 'components/AiMemory/BrandLearningCard.tsx', 'components/make/DmEditScreen.tsx',
    ]);
    expect(kit.filter((s) => !s.url.endsWith('/v2')).map((s) => s.file).sort()).toEqual([
      'components/AiMemory/BrandKitTab.tsx', 'components/AiMemory/BrandKitTab.tsx', 'pages/QuickCampaignPage.tsx',
    ]);
  });
  it('(구현 1R #2 · #7) 회사 설정 = 서버 값을 채우기 전 저장 0(단추 잠금 · 저장 함수 첫 줄) · 기본정보 탭 = 저장 중 칸 잠금', () => {
    expect(settings).toContain('const [loaded, setLoaded] = useState(false);');
    const load = settings.slice(settings.indexOf('const loadSettings = async'), settings.indexOf('const loadIdentityInfo = async'));
    expect(load.indexOf('setLoaded(true)')).toBeGreaterThan(load.indexOf('if (res.ok) {'));
    expect(settings.slice(settings.indexOf('const handleSave = async () => {')).split('\n')[1].trim()).toMatch(/^if \(!loaded\) return;/);
    expect(settings).toContain('<button onClick={handleSave} disabled={saving || !loaded}');
    expect(tab).toContain('<fieldset disabled={saving} className="min-w-0 space-y-5">');
    expect(tab.indexOf('<fieldset disabled={saving}')).toBeLessThan(tab.indexOf("disabled={!can('brand_name')}"));
    expect(tab.lastIndexOf('</fieldset>')).toBeGreaterThan(tab.indexOf('기본정보 저장'));
  });
  it('(구현 2R #2 · 3R) 브랜드 화면 상태(값 · 기준 · 잠금 · 출처) = 서버 보기 하나 · 불러오기와 저장 답이 같은 함수로 반영 · 저장 중 브랜드 칸 잠금 · 저장 답 = 같은 트랜잭션의 저장 뒤 보기', () => {
    // 회사 설정 — 네 상태를 바꾸는 곳 = applyBrandView 하나 · 부르는 곳 = 불러오기 성공 갈래 · 저장 성공 답 둘
    const apply = settings.slice(settings.indexOf('const applyBrandView = ('), settings.indexOf('const loadSettings = async'));
    for (const s of ['setSettings((prev) => ({ ...prev, ...two }));', 'setBrandBase(two);', 'setBrandEditable(', 'setBrandLegalSource(']) expect(apply, s).toContain(s);
    for (const re of [/setBrandBase\(/g, /setBrandEditable\(/g, /setBrandLegalSource\(/g]) expect(settings.match(re)?.length, String(re)).toBe(1);
    expect(settings.match(/applyBrandView\(/g)?.length).toBe(2);
    const load = settings.slice(settings.indexOf('const loadSettings = async'), settings.indexOf('const loadIdentityInfo = async'));
    expect(load.indexOf('applyBrandView({ brand_name: rest.brand_name, business_type: rest.business_type, brand_editable, brand_legal_source });')).toBeGreaterThan(load.indexOf('if (res.ok) {'));
    const save = settings.slice(settings.indexOf('const handleSave = async () => {'), settings.indexOf('const formatPhone = '));
    expect(save.indexOf('if (data?.brand) applyBrandView(data.brand);')).toBeGreaterThan(save.indexOf('if (!res.ok) {'));
    // 구현 4R · 5R — 광고 관문 회사의 저장 뒤 다시 읽기(종전 그대로 · 서버가 고쳐 저장한 값을 화면에) = 저장 잠금 안에서 기다린다(잠금이 풀린 뒤 덮는 길 0)
    expect(settings.match(/loadSettings\(\)/g)?.length).toBe(2);
    expect(settings).not.toContain('void loadSettings()');
    const reload = save.indexOf('if (settings.ad_gate_ready && settings.ad_gate_allowed) await loadSettings();');
    expect(reload).toBeGreaterThan(save.indexOf('if (data?.brand) applyBrandView(data.brand);'));
    expect(reload).toBeLessThan(save.indexOf('} finally {\n      setSaving(false);'));
    expect(settings).toContain("disabled={saving || !brandEditable.includes('brand_name')}");
    expect(settings).toContain("<select value={settings.business_type || ''} disabled={saving}");
    // 기본정보 탭 — 잠금 · 출처 · 범위 = applyRules 하나 · 불러오기 · 저장 답 둘(저장 중 = fieldset 잠금 · 1R #7)
    expect(tab.match(/(?<!function )applyRules\(d\);/g)?.length).toBe(2);
    for (const re of [/setEditable\(/g, /setLegalSource\(/g, /setScope\(/g]) expect(tab.match(re)?.length, String(re)).toBe(1);
    expect(tab.indexOf('applyRules(d);', tab.indexOf('const save = async'))).toBeGreaterThan(tab.indexOf("if (!r.ok) {"));
    // 서버 — 저장 답 = 불러오기와 같은 보기(CT 한 곳)
    const ct = read(path.join(BE, 'utils/brand-scope.ts'));
    expect(ct).toContain('return viewOf(await loadBrand(scope, run), actor.isAdmin);');
    expect(ct).toContain('return { ...viewOf(after, actor.isAdmin), contact: obj(k.contact), sns: obj(k.sns), skipped, filled };');
    const co = read(path.join(BE, 'routes/companies.ts'));
    expect(co).toContain('Object.assign(row, brandSettingsFieldsOf(await brandViewOf(requestBrandScope(req, companyId), requestBrandActor(req))));');
    expect(co).toContain('...(brandSaved ? { brand: brandSettingsFieldsOf(brandSaved) } : {})');

    const dm = read(path.join(BE, 'routes/dm.ts'));
    expect(dm).toContain('return res.json({ basic_info: r.basic_info, editable: r.editable, legal_source: r.legal_source, scope: r.scope, contact: r.contact, sns: r.sns, skipped: r.skipped });');
  });
  it('옛 킷 PUT = BrandKitTab 하나 · 몸에 contact · sns 0', () => {
    const k = read(path.join(FE, 'components/AiMemory/BrandKitTab.tsx'));
    const at = k.indexOf('const patch = {');
    const body = k.slice(at, k.indexOf('};', at));
    expect(body).not.toMatch(/\bcontact\b|\bsns\b/);
  });
});

// ── C6 ──
const OWNER_SITES: { file: string; has: string }[] = [
  { file: 'routes/email.ts', has: 'emailReleaseBlocker({ companyId: auth.companyId, userId: campaign.createdBy ?? null }, campaign)' },
  { file: 'routes/email.ts', has: 'emailReleaseBlocker({ companyId: auth.companyId, userId: parent.createdBy ?? null }, {' },
  { file: 'routes/email.ts', has: 'return createResendChildCampaign(parent, subjectOverride);' },   // ★ 구현 1R #1 자식 주인 = 원본 작성자(위 잠금과 엔진이 같은 범위)
  { file: 'utils/email-channel.ts', has: '      parent.companyId,\n      parent.createdBy,\n      childName,' },
  { file: 'routes/email.ts', has: 'brandKitOf({ companyId: auth.companyId, userId: existing ? existing.createdBy ?? null : auth.userId })' },
  { file: 'routes/ai.ts', has: 'ownerUserId: own.rows[0].created_by ?? null,' },
  { file: 'utils/variant-generator.ts', has: 'withScopedBrandName(companyRes.rows[0], { companyId, userId: input.ownerUserId })' },
  { file: 'utils/journey-step-diagnosis.ts', has: 'withScopedBrandName(companyRes.rows[0], { companyId, userId: journey.created_by ?? null })' },
  { file: 'utils/planner-confirm.ts', has: 'loadCompanyName({ companyId: ev.companyId, userId: ev.createdBy || null })' },
  { file: 'utils/planner-recheck.ts', has: 'loadCompanyName({ companyId: p.ev.companyId, userId: p.ev.createdBy || null })' },
  { file: 'utils/planner-copy.ts', has: 'brandUserId: tp.createdBy || null' },
  { file: 'utils/planner-build.ts', has: 'const brandScope = { companyId: ev.companyId, userId: ev.createdBy || null };' },
  { file: 'utils/dm/dm-publish-core.ts', has: 'templateReleaseBlock({ companyId, userId: dmBodyRow.created_by ?? null }, \'dm\', dmBodyRow)' },
  { file: 'utils/dm/dm-quick-action.ts', has: 'refineSectionsCopy(companyId, result.rows[0]?.created_by ?? null, sections)' },
  { file: 'utils/auto-campaign-worker.ts', has: 'withScopedBrandName(companyResult.rows[0], { companyId: ac.company_id, userId: ac.user_id ?? null })' },
  { file: 'utils/auto-campaign-worker.ts', has: 'brandUserId: ac.user_id ?? null' },
  { file: 'utils/journey-message-render.ts', has: 'brandIdentityOf({ companyId, userId: createdBy || null })' },
  { file: 'utils/email-channel.ts', has: 'emailReleaseBlocker({ companyId: campaign.companyId, userId: campaign.createdBy ?? null }' },
  { file: 'utils/email-channel.ts', has: 'syncTemplateFrame({ companyId: campaign.companyId, userId: campaign.createdBy ?? null }' },
  { file: 'utils/email-channel.ts', has: 'brandKitOf({ companyId: campaign.companyId, userId: campaign.createdBy ?? null })' },
  { file: 'utils/email/email-complete-core.ts', has: 'emailReleaseBlocker({ companyId, userId: campaign.createdBy ?? null }, campaign)' },
  { file: 'utils/continuous-operator.ts', has: 'loadOperatorCompanyContext({ companyId: operator.companyId, userId: operator.createdBy ?? null })' },
  { file: 'utils/continuous-operator.ts', has: 'brandUserId: operator.createdBy ?? null' },
  { file: 'utils/automarketing-preview.ts', has: 'loadOperatorCompanyContext({ companyId: e.companyId, userId: e.input.createdBy || e.userId || null })' },
  { file: 'utils/full-analysis-runner.ts', has: 'withScopedBrandName(companyMeta.rows[0], { companyId, userId: createdBy })' },
  { file: 'utils/agency-send-worker.ts', has: 'brandUserId: row.created_by ?? null' },
];
describe('C6 저장된 일감 · 자동 경로 = 주인 칸', () => {
  it('자리마다 범위 사용자 = 그 일감의 주인 칸', () => {
    for (const s of OWNER_SITES) expect(read(path.join(BE, s.file)), `${s.file}: ${s.has}`).toContain(s.has);
  });
  it('여정 렌더 = 실행기가 여정 머리의 created_by 를 넘긴다 · 전체 분석 = 그 실행의 created_by', () => {
    expect(read(path.join(BE, 'utils/journey-executor.ts'))).toContain('loadJourneyRenderShared(head.company_id, head.created_by)');
    expect(read(path.join(BE, 'utils/full-analysis-runner.ts'))).toMatch(/created_by/);
  });
});

// ── C7 ──
describe('C7 한 줄 판단 기억 열쇠', () => {
  const src = read(path.join(BE, 'utils/one-line-ct/index.ts'));
  it('기억 열쇠 = 회사 · 요청 계정 · 범위 브랜드명 · 업종 · 지문', () => {
    expect(src).toContain('const brand = await brandIdentityOf({ companyId: input.companyId, userId: input.userId ?? null }).catch(() => null);');
    expect(src).toContain('const memKey = JSON.stringify([input.companyId, input.userId ?? null, brand?.brand_name ?? null, industry, input.lineFp]);');
  });
  it('차감 멱등 열쇠 = 회사 · 지문 그대로', () => {
    expect(src).toContain('idempotencyKey: aiLineBaseKeyOfFp(input.companyId, input.lineFp, new Date())');
  });
});
