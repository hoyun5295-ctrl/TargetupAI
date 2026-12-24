/**
 * brand-scope.ts — 브랜드 읽기 · 쓰기 한 곳(★ 2026-12-16 C190 · 설계서 docs/2026-12-16-brand-basic-info-per-user-design.md §5-2)
 *
 * 범위 = 회사 + 그 일의 주인 계정(BrandScope). 일반 사용자 계정(users.user_type = 'user')이면 사용자 범위 · 그 밖(관리자 · 다른 회사 · 없는 id · null)은 회사 범위.
 *   - 브랜드명 · 업종 · 킷 연락처 · SNS = 사용자 범위면 그 계정 값(user_brand_profiles) · 빈 칸은 회사 값을 물려받는다.
 *   - 사업자 여섯 칸 = 그 계정의 정산 계정 사업자(billing_contacts user_id)가 있으면 그 묶음 통째 · 없으면 회사 칸(pickTaxbillParty 계정 단계 판정 그대로 · 회사 단계 정산은 읽지 않는다).
 *   - 로고 · 색 · 서체 · 말투 등 킷의 나머지 = 회사 공통 그대로.
 * 옛 회사 키 함수(brand-basic-info · dm-brand-kit)는 이 파일 안에서만 부른다(계약 시험 brand-scope-1216 C2).
 */
import { query, withTransaction, type TxRun } from '../config/database';
import { pickTaxbillParty } from './billing-settings';
import { pickBasicInfoFields, sameLegalValue, updateBrandBasicInfo, type BrandBasicInfo } from './brand-basic-info';
import { DEFAULT_BRAND_KIT, mergeBrandKitContact, normalizeBrandKit, setBrandKitLogoIfEmpty, updateCompanyBrandKit } from './dm/dm-brand-kit';
import type { DmBrandKit } from './dm/dm-tokens';
import { INDUSTRY_CODES, INDUSTRY_LABELS, isIndustryCode } from './industry-codes';
import { isMissingSchemaError } from './db-errors';
import { UserFacingError } from './http-error';

type Run = (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;

/** 그 일의 주인(설계서 §5-3) — userId = 요청한 계정 · 저장된 일감의 작성자 · 자동 발송 일감의 주인 칸 · 관리자여도 된다 */
export type BrandScope = { companyId: string; userId: string | null };
export type BrandRange = 'user' | 'company';
export type LegalSource = 'account' | 'companies';
export type BrandSkip = { field: string; reason: 'admin_only' | 'billing_owned' };

/** 요청 계정 범위(라우트 · Team 다리) — 로그인 토큰의 회사 · 계정 */
export function requestBrandScope(req: any, companyId?: string | null): BrandScope {
  return { companyId: String(companyId ?? req?.user?.companyId ?? ''), userId: req?.user?.userId ? String(req.user.userId) : null };
}
/** 요청 계정이 관리자 칸을 바꿀 수 있는 역할인가(회사 관리자 · 슈퍼관리자) — 기본정보 · 머리 꼬리 · 회사 설정 세 입구가 같은 판정 */
export function requestBrandActor(req: any): { isAdmin: boolean } {
  const t = req?.user?.userType;
  return { isAdmin: t === 'company_admin' || t === 'super_admin' };
}

/** 옛 주소 저장 = 쓰기 0 · 409(설계서 §5-4 · 뜻이 바뀐 칸을 옛 화면 · 옛 서버와 섞지 않는다) */
export const BRAND_FORM_RELOAD_TEXT = '화면이 새로 바뀌었어요. 새로 고침한 뒤 다시 저장해 주세요.';
export function brandFormReload(): UserFacingError {
  return new UserFacingError(409, 'BRAND_FORM_RELOAD', BRAND_FORM_RELOAD_TEXT);
}

/** 관리자 칸 한 목록(C4) — 사업자 여섯 칸 + 통신판매업 신고번호(킷 연락처 안) */
export const BRAND_ADMIN_FIELDS = ['company_name', 'business_number', 'business_type', 'business_category', 'ceo_name', 'address', 'mail_order_no'] as const;
const LEGAL_SIX = ['company_name', 'business_number', 'business_type', 'business_category', 'ceo_name', 'address'] as const;
type LegalField = (typeof LEGAL_SIX)[number];
/** 사용자가 자기 값으로 둘 수 있는 연락처 · SNS 키(통신판매업 신고번호 = 관리자 칸이라 뺌) */
export const BRAND_CONTACT_KEYS = ['phone', 'cs_phone', 'cs_hours', 'email', 'website', 'address'] as const;
export const BRAND_SNS_KEYS = ['instagram', 'youtube', 'kakao', 'naver', 'facebook', 'x'] as const;

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const obj = (v: unknown): Record<string, any> => {
  if (!v) return {};
  if (typeof v === 'string') { try { const o = JSON.parse(v); return o && typeof o === 'object' ? o : {}; } catch { return {}; } }
  return typeof v === 'object' ? (v as Record<string, any>) : {};
};

/** 옛 getCompanyBrandKitRaw 와 같은 풀기(옛 문자열 저장본 = 풀어서 · 풀 수 없거나 객체가 아니면 null) */
function parseKit(raw: unknown): Record<string, any> | null {
  if (!raw) return null;
  try {
    const k = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return k && typeof k === 'object' ? (k as Record<string, any>) : null;
  } catch { return null; }
}

// ────────────── 새 표 준비 여부(있음만 기억 · 없음은 다음 호출이 다시 본다) ──────────────
let profilesTable = false;
async function profilesReady(run: Run): Promise<boolean> {
  if (profilesTable) return true;
  const r = await run(`SELECT to_regclass('public.user_brand_profiles') IS NOT NULL AS ok`);
  profilesTable = r.rows[0]?.ok === true;
  return profilesTable;
}
const PROFILE_MISSING = 'DB 마이그레이션 필요: user_brand_profiles 생성 요청';

// ────────────── 읽기 한 문장 ──────────────
type Loaded = {
  range: BrandRange;
  company: Record<'brand_name' | 'industry_code' | LegalField, string | null>;
  kitRaw: Record<string, any> | null;
  user: { brand_name: string | null; industry_code: string | null; contact: Record<string, string>; sns: Record<string, string> } | null;
  legalSource: LegalSource;
  party: ReturnType<typeof pickTaxbillParty>;
};

async function loadBrand(scope: BrandScope, run: Run = query): Promise<Loaded> {
  // 범위 대신 회사 id 글자를 넘기면(라우트의 any 인자 = tsc 가 못 잡음) 회사 없는 조회로 조용히 빈 브랜드가 되므로 바로 던진다
  if (!scope || typeof scope !== 'object' || !scope.companyId) throw new TypeError('brand-scope: BrandScope { companyId, userId } 가 필요합니다');
  const ready = await profilesReady(run);
  const profileJoin = ready
    ? `LEFT JOIN user_brand_profiles p ON p.user_id = u.id AND p.company_id = u.company_id`
    : `LEFT JOIN (SELECT NULL::uuid AS user_id, NULL::varchar AS brand_name, NULL::varchar AS industry_code, NULL::jsonb AS contact, NULL::jsonb AS sns) p ON false`;
  const res = await run(
    `SELECT c.brand_name, c.industry_code, c.company_name, c.business_number, c.business_type, c.business_category, c.ceo_name, c.address,
            c.brand_kit, u.id AS scoped_user,
            p.brand_name AS u_brand_name, p.industry_code AS u_industry_code, p.contact AS u_contact, p.sns AS u_sns,
            bca.taxbill_company_name AS acct_taxbill_company_name, bca.taxbill_biz_number AS acct_taxbill_biz_number,
            bca.taxbill_ceo_name AS acct_taxbill_ceo_name, bca.taxbill_address AS acct_taxbill_address,
            bca.taxbill_biz_type AS acct_taxbill_biz_type, bca.taxbill_biz_item AS acct_taxbill_biz_item
       FROM companies c
       LEFT JOIN users u ON u.id = $2::uuid AND u.company_id = c.id AND u.user_type = 'user'
       ${profileJoin}
       LEFT JOIN billing_contacts bca ON bca.company_id = c.id AND bca.user_id = $2::uuid
      WHERE c.id = $1::uuid`,
    [scope.companyId, scope.userId],
  );
  const r = res.rows[0] || {};
  const company = {} as Loaded['company'];
  for (const k of ['brand_name', 'industry_code', ...LEGAL_SIX] as const) company[k] = (r[k] ?? null) as string | null;
  const kit = parseKit(r.brand_kit);
  // 단계 판정 = 계정 사업자번호가 있으면 그 묶음 통째 · 없으면 회사 칸(회사 단계 정산 co_ 칸은 넘기지 않는다 = 지금 그대로)
  const party = pickTaxbillParty({ ...r });
  return {
    range: r.scoped_user ? 'user' : 'company',
    company,
    kitRaw: kit,
    user: r.scoped_user
      ? { brand_name: r.u_brand_name ?? null, industry_code: r.u_industry_code ?? null, contact: obj(r.u_contact), sns: obj(r.u_sns) }
      : null,
    legalSource: party.source === 'account' ? 'account' : 'companies',
    party,
  };
}

// ────────────── 읽기(순수 조립) ──────────────
function identityOf(l: Loaded) {
  const brand_name = str(l.user?.brand_name) ? l.user!.brand_name : l.company.brand_name;
  const industry_code = str(l.user?.industry_code) ? l.user!.industry_code : l.company.industry_code;
  // ★ 2026-12-24 C207 AI 재료의 「업종」 글 = 업종 칸 이름 · 비었으면 지금처럼 업태 글(업태 칸 = 사업자 서류 몫 · AI 재료가 직접 읽지 않는다)
  const industry_text = isIndustryCode(industry_code) ? INDUSTRY_LABELS[industry_code] : (str(l.company.business_type) || null);
  return { brand_name, industry_code, industry_text, company_name: (l.company.company_name ?? null) as string | null, display_name: (brand_name || l.company.company_name || '') as string, scope: l.range };
}
function legalOf(l: Loaded) {
  const out = {} as Record<LegalField, string | null> & { mail_order_no: string; source: LegalSource };
  if (l.legalSource === 'account') {
    const p = l.party;
    Object.assign(out, { company_name: p.companyName, business_number: p.bizNumber, business_type: p.bizType, business_category: p.bizItem, ceo_name: p.ceoName, address: p.address });
    out.mail_order_no = '';   // 다른 사업자의 번호를 붙이지 않는다(계정 칸 = 추가 과제 B4)
  } else {
    for (const k of LEGAL_SIX) out[k] = l.company[k];
    out.mail_order_no = str(obj(l.kitRaw?.contact).mail_order_no);
  }
  out.source = l.legalSource;
  return out;
}
/** 킷 원본 + 연락처 · SNS 만 키마다 사용자 값으로 덮음 · 통신판매업 신고번호 = 사업자 출처 값 · 덮을 것이 없으면 회사 원본 그대로 */
function kitRawOf(l: Loaded): Record<string, any> | null {
  const uc = l.user?.contact || {};
  const us = l.user?.sns || {};
  const account = l.legalSource === 'account';
  if (!Object.keys(uc).length && !Object.keys(us).length && !account) return l.kitRaw;
  const base = l.kitRaw ? { ...l.kitRaw } : {};
  const contact = { ...obj(base.contact), ...uc };
  if (account) contact.mail_order_no = '';
  base.contact = contact;
  if (Object.keys(us).length || base.sns) base.sns = { ...obj(base.sns), ...us };
  return base;
}
function basicOf(l: Loaded): BrandBasicInfo {
  const id = identityOf(l);
  const lg = legalOf(l);
  return { brand_name: id.brand_name, company_name: lg.company_name, business_number: lg.business_number, business_type: lg.business_type,
    business_category: lg.business_category, industry_code: id.industry_code, ceo_name: lg.ceo_name, address: lg.address };
}

export async function brandIdentityOf(scope: BrandScope, run?: Run) { return identityOf(await loadBrand(scope, run)); }
export async function brandLegalOf(scope: BrandScope, run?: Run) { return legalOf(await loadBrand(scope, run)); }
/**
 * 회사 줄(브랜드 칸을 읽지 않은 SQL 결과)에 범위 브랜드명 · 업종 글(★ 2026-12-24 C207)을 얹는다 — 문안 · 진단 · 제안 프롬프트 자리(계약 시험 C1 · 브랜드 칸 SQL = 이 파일만).
 * row 가 없으면 브랜드명만 든 객체(옛: 빈 객체 · 브랜드명 없음과 같다).
 */
export async function withScopedBrandName<T extends object>(row: T | undefined | null, scope: BrandScope, run?: Run): Promise<T & { brand_name: string | null; industry_text: string | null }> {
  const id = await brandIdentityOf(scope, run);
  return { ...((row || {}) as T), brand_name: id.brand_name, industry_text: id.industry_text };
}
/** 맞춤법 지킴말(문자 · SNS 검사 같은 한 벌) = 회사 상호 · 회사 브랜드명 그대로 + 사용자 브랜드명(있을 때만 더함 · 설계서 §1) */
export async function brandProtectedWordsOf(scope: BrandScope): Promise<string[]> {
  const l = await loadBrand(scope);
  return Array.from(new Set([l.company.company_name, l.company.brand_name, l.user?.brand_name].map(str).filter(Boolean)));
}
/** 문안에 넣을 이름 = 범위 브랜드명 · 없으면 상호(옛 COALESCE(NULLIF(brand_name, ''), company_name) 자리) */
export async function brandDisplayNameOf(scope: BrandScope, run?: Run): Promise<string> {
  return (await brandIdentityOf(scope, run)).display_name;
}
/** 기본정보 탭 여덟 칸(브랜드명 · 업종 = 범위 값 · 사업자 여섯 칸 = 출처 값) */
export async function brandBasicOf(scope: BrandScope, run?: Run): Promise<BrandBasicInfo> { return basicOf(await loadBrand(scope, run)); }
/** 업종 코드(비면 null) — 옛 resolveCompanyIndustry 자리 */
export async function brandIndustryOf(scope: BrandScope): Promise<string | null> {
  try {
    const code = str((await brandIdentityOf(scope)).industry_code);
    return code || null;
  } catch (err) {
    console.warn('[brand-scope] 업종 조회 실패 — null로 진행:', (err as Error)?.message);
    return null;
  }
}
/** 회사가 실제 저장한 킷(기본값 병합 X · 미설정 = null) + 범위 연락처 · SNS */
export async function brandKitRawOf(scope: BrandScope): Promise<Partial<DmBrandKit> | null> {
  try { return kitRawOf(await loadBrand(scope)) as Partial<DmBrandKit> | null; } catch { return null; }
}
/** 기본값을 합친 킷 + 범위 연락처 · SNS(옛 getCompanyBrandKit 자리) */
export async function brandKitOf(scope: BrandScope): Promise<DmBrandKit> {
  try {
    const raw = kitRawOf(await loadBrand(scope));
    if (!raw) return { ...DEFAULT_BRAND_KIT };
    return normalizeBrandKit({ ...DEFAULT_BRAND_KIT, ...raw });
  } catch {
    return { ...DEFAULT_BRAND_KIT };
  }
}

// ────────────── 바꿀 수 있는 칸 ──────────────
/** range = loadBrand 가 정한 범위 · 관리자 칸 = 회사 범위 · 관리자 · 회사 칸 출처일 때만(계정 사업자 = 정산에서만 바뀐다) */
export function brandEditableFields(range: BrandRange, legalSource: LegalSource, isAdmin: boolean): string[] {
  const out: string[] = ['brand_name', 'industry_code', ...BRAND_CONTACT_KEYS.map((k) => `contact.${k}`), ...BRAND_SNS_KEYS.map((k) => `sns.${k}`)];
  if (range === 'company' && isAdmin && legalSource === 'companies') out.push(...BRAND_ADMIN_FIELDS);
  return out;
}
const skipReason = (legalSource: LegalSource): BrandSkip['reason'] => (legalSource === 'account' ? 'billing_owned' : 'admin_only');

/** 화면 보기 = 범위 값 + 바꿀 수 있는 칸 + 사업자 출처 + 범위 · ★ 1216 C190 구현 3R = 불러오기(GET /v2)와 저장 답(saveBrand)이 이 하나를 쓴다(저장 뒤 잠금 · 출처도 서버 값) */
function viewOf(l: Loaded, isAdmin: boolean) {
  return { basic_info: basicOf(l), editable: brandEditableFields(l.range, l.legalSource, isAdmin), legal_source: l.legalSource, scope: l.range };
}
export type BrandView = ReturnType<typeof viewOf>;
/** 새 화면 읽기(GET /v2) */
export async function brandViewOf(scope: BrandScope, actor: { isAdmin: boolean }, run?: Run): Promise<BrandView> {
  return viewOf(await loadBrand(scope, run), actor.isAdmin);
}
/** 회사 설정 화면의 브랜드 칸(불러오기 · 저장 답 같은 꼴 · 구현 3R) · ★ 2026-12-24 C207 업종 = industry_code(옛: 업태 칸에 업종 코드를 써 세금계산서 업태가 「fashion」이 됐다) */
export function brandSettingsFieldsOf(v: BrandView) {
  return { brand_name: v.basic_info.brand_name, industry_code: v.basic_info.industry_code, brand_editable: v.editable,
    industry_options: INDUSTRY_CODES.map((code) => ({ code, label: INDUSTRY_LABELS[code] })) };
}

// ────────────── 쓰기 하나 ──────────────
export type BrandPatch = { basic?: unknown; contact?: unknown; sns?: unknown; logo_url?: string };
export type BrandSaveResult = BrandView & { contact: Record<string, any>; sns: Record<string, any>; skipped: BrandSkip[]; filled: string[] };

/**
 * 바꿀 수 있는 칸만 쓰고 나머지는 skipped(요청 전체 거절 0) · 한 트랜잭션 · 첫 문장 = 회사 줄 잠금 · 보낸 칸 · 키만.
 *   mode 'fill' = 머리 · 꼬리(빈 칸 채우기만 · 값이 있는 칸 = filled 목록에 담아 건너뜀).
 *   run = 부르는 쪽 트랜잭션(회사 설정 저장) · 없으면 스스로 연다.
 */
export async function saveBrand(scope: BrandScope, actor: { isAdmin: boolean }, patch: BrandPatch, opts: { run?: TxRun; mode?: 'set' | 'fill' } = {}): Promise<BrandSaveResult> {
  const work = async (run: Run): Promise<BrandSaveResult> => {
    await run(`SELECT 1 FROM companies WHERE id = $1::uuid FOR UPDATE`, [scope.companyId]);
    const l = await loadBrand(scope, run);
    const fill = opts.mode === 'fill';
    const editable = new Set(brandEditableFields(l.range, l.legalSource, actor.isAdmin));
    const reason = skipReason(l.legalSource);
    const id = identityOf(l);
    const lg = legalOf(l);
    const kitNow = kitRawOf(l) || {};
    const contactNow = obj(kitNow.contact);
    const snsNow = obj(kitNow.sns);
    const skipped: BrandSkip[] = [];
    const filled: string[] = [];
    const companyBasic: Record<string, string | null> = {};
    const companyContact: Record<string, string> = {};
    const companySns: Record<string, string> = {};
    const userSet: { brand_name?: string | null; industry_code?: string | null; contact: Record<string, string>; contactDel: string[]; sns: Record<string, string>; snsDel: string[] } = { contact: {}, contactDel: [], sns: {}, snsDel: [] };
    /** 빈 칸 채우기(머리 · 꼬리) = 빈 값은 안 쓰고 · 값이 있는 칸은 filled 로 건너뛴다(관리자 칸 판정보다 먼저 = 옛 saveBrandFrame 차례 ② → ③) */
    const fillSkip = (field: string, now: unknown, val: string) => {
      if (!fill) return false;
      if (!val) return true;
      if (str(now)) { filled.push(field); return true; }
      return false;
    };

    // 기본 칸(브랜드명 · 업종 · 사업자 여섯 칸)
    const basic = pickBasicInfoFields(patch.basic);   // 칸 표 밖 · 틀린 업종 코드 = 버림(지금 규칙 그대로)
    for (const [f, raw] of Object.entries(basic)) {
      const val = str(raw);
      if (f === 'brand_name' || f === 'industry_code') {
        if (fillSkip(f, id[f], val)) continue;
        if (l.range === 'user') userSet[f] = !val || val === str(l.company[f]) ? null : val;   // 물려받음 = 비었거나 회사 값과 같으면 지움
        else companyBasic[f] = raw ?? null;
        continue;
      }
      const lf = f as LegalField;
      if (fillSkip(lf, lg[lf], val)) continue;
      if (sameLegalValue(lf, raw, lg[lf])) continue;   // 불러온 값 그대로 = 쓰기 0 · skipped 0
      if (!editable.has(lf)) { skipped.push({ field: lf, reason }); continue; }
      companyBasic[lf] = raw ?? null;
    }

    // 연락처 · SNS(키마다 · 보낸 키만)
    const keyed = (src: unknown, keys: readonly string[], now: Record<string, any>, companyNow: Record<string, any>, kind: 'contact' | 'sns') => {
      for (const [k, raw] of Object.entries(obj(src))) {
        const val = str(raw);
        if (kind === 'contact' && k === 'mail_order_no') {
          if (fillSkip(k, lg.mail_order_no, val)) continue;
          if (val === str(lg.mail_order_no)) continue;
          if (!editable.has(k)) { skipped.push({ field: k, reason }); continue; }
          companyContact[k] = val;
          continue;
        }
        if (!keys.includes(k)) continue;
        if (fillSkip(k, now[k], val)) continue;
        if (l.range === 'user') {
          if (!val || val === str(companyNow[k])) (kind === 'contact' ? userSet.contactDel : userSet.snsDel).push(k);
          else (kind === 'contact' ? userSet.contact : userSet.sns)[k] = val;
        } else (kind === 'contact' ? companyContact : companySns)[k] = val;
      }
    };
    keyed(patch.contact, BRAND_CONTACT_KEYS, contactNow, obj(l.kitRaw?.contact), 'contact');
    keyed(patch.sns, BRAND_SNS_KEYS, snsNow, obj(l.kitRaw?.sns), 'sns');

    // 쓰기
    if (Object.keys(companyBasic).length) await updateBrandBasicInfo(scope.companyId, companyBasic, run);
    if (Object.keys(companyContact).length || Object.keys(companySns).length) await mergeBrandKitContact(scope.companyId, { contact: companyContact, sns: companySns }, run);
    if (patch.logo_url && /^(https:\/\/|\/)/.test(str(patch.logo_url))) {
      if (str(kitNow.logo_url)) filled.push('logo_url');
      else await setBrandKitLogoIfEmpty(scope.companyId, str(patch.logo_url), run);
    }
    const userTouched = userSet.brand_name !== undefined || userSet.industry_code !== undefined
      || Object.keys(userSet.contact).length || userSet.contactDel.length || Object.keys(userSet.sns).length || userSet.snsDel.length;
    if (l.range === 'user' && userTouched) {
      if (!(await profilesReady(run))) throw new UserFacingError(503, 'DB_MIGRATION_PENDING', PROFILE_MISSING);
      try {
        await run(
          `INSERT INTO user_brand_profiles (user_id, company_id, brand_name, industry_code, contact, sns, updated_at)
           SELECT u.id, u.company_id, $3, $4, $5::jsonb, $6::jsonb, NOW()
             FROM users u WHERE u.id = $1::uuid AND u.company_id = $2::uuid AND u.user_type = 'user'
           ON CONFLICT (user_id, company_id) DO UPDATE SET
             brand_name = CASE WHEN $7 THEN EXCLUDED.brand_name ELSE user_brand_profiles.brand_name END,
             industry_code = CASE WHEN $8 THEN EXCLUDED.industry_code ELSE user_brand_profiles.industry_code END,
             contact = (COALESCE(user_brand_profiles.contact, '{}'::jsonb) || $5::jsonb) - $9::text[],
             sns = (COALESCE(user_brand_profiles.sns, '{}'::jsonb) || $6::jsonb) - $10::text[],
             updated_at = NOW()`,
          [scope.userId, scope.companyId, userSet.brand_name ?? null, userSet.industry_code ?? null,
            JSON.stringify(userSet.contact), JSON.stringify(userSet.sns),
            userSet.brand_name !== undefined, userSet.industry_code !== undefined, userSet.contactDel, userSet.snsDel],
        );
      } catch (err) {
        if (isMissingSchemaError(err)) throw new UserFacingError(503, 'DB_MIGRATION_PENDING', PROFILE_MISSING);
        throw err;
      }
    }
    // 끝나면 다시 읽어 답(6원칙 ②)
    const after = await loadBrand(scope, run);
    const k = kitRawOf(after) || {};
    return { ...viewOf(after, actor.isAdmin), contact: obj(k.contact), sns: obj(k.sns), skipped, filled };
  };
  return opts.run ? work(opts.run) : withTransaction(work);
}

// ────────────── 회사 공통 킷(시각 칸) ──────────────
/** 옛 킷 저장 주소(PUT /api/dm/brand-kit) — 회사 공통 시각 칸(로고 · 색 · 서체 · 말투 등)만 · 연락처 · SNS 는 부르는 쪽이 409 로 먼저 막는다 */
export function saveCompanyKitVisual(companyId: string, patch: Partial<DmBrandKit>): Promise<DmBrandKit> {
  return updateCompanyBrandKit(companyId, patch);
}
/** 로고가 비어 있을 때만 채움(이미지 스튜디오 · 회사 공통 킷) */
export function fillCompanyKitLogo(companyId: string, logoUrl: string): Promise<boolean> {
  return setBrandKitLogoIfEmpty(companyId, logoUrl);
}
