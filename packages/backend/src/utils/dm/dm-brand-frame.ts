/**
 * dm-brand-frame.ts — 템플릿 DM 머리 · 꼬리 회사 정보 CT(§26-4 J · 1205 Harold 「무조건 헤더 푸터는 정보 저장을 해놓아야」)
 *
 * 읽기 = brandFrameOf(칸마다 값 · 빠진 꼭 칸) · 저장 = saveBrandFrame(빈 칸 채우기만 · 관리자 칸 판정 · 한 트랜잭션).
 * 저장 자리는 새로 만들지 않는다 — companies 칸(brand-basic-info) · 브랜드 킷(dm-brand-kit) 지금 함수가 소유.
 * 부르는 곳 = routes/dm.ts GET · PUT /brand-frame 처리 함수(마법사 · Team 다리가 같은 함수) · 템플릿 만들기(dm-template-build) · 발행 잠금.
 */
import { BRAND_ADMIN_FIELDS, brandBasicOf, brandKitRawOf, saveBrand, type BrandScope, type BrandSkip } from '../brand-scope';

/** 관리자 칸 = CT 한 목록(BRAND_ADMIN_FIELDS · ★ 2026-12-16 C190 계약 시험 C4) */
const ADMIN_FIELDS = new Set<string>(BRAND_ADMIN_FIELDS);
const row = <I extends string>(id: I, label: string, need: boolean) => ({ id, label, admin: ADMIN_FIELDS.has(id), need });

/** 칸 표(J-1) — 순서 = 꼬리 차례 · admin = 관리자 계정만 넣는 칸 · need = 꼭 칸(J-2) */
export const FRAME_FIELDS = [
  row('logo_url', '로고', true),
  row('brand_name', '브랜드 이름', false),
  row('cs_phone', '고객센터 번호', true),
  row('cs_hours', '운영 시간', false),
  row('company_name', '상호', true),
  row('ceo_name', '대표자', true),
  row('business_number', '사업자등록번호', true),
  row('mail_order_no', '통신판매업 신고번호', false),
  row('address', '주소', true),
  row('email', '이메일', false),
  row('website', '홈페이지', false),
  row('instagram', '인스타그램', false),
  row('youtube', '유튜브', false),
  row('kakao', '카카오', false),
] as const;
export type FrameFieldId = (typeof FRAME_FIELDS)[number]['id'];
export type BrandFrame = Record<FrameFieldId, string>;

const BASIC: readonly FrameFieldId[] = ['brand_name', 'company_name', 'ceo_name', 'business_number', 'address'];
const CONTACT: readonly FrameFieldId[] = ['cs_phone', 'cs_hours', 'mail_order_no', 'email', 'website'];
const SNS: readonly FrameFieldId[] = ['instagram', 'youtube', 'kakao'];
const IDS = new Set<string>(FRAME_FIELDS.map((f) => f.id));

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

/** 빠진 꼭 칸(순수) — 로고는 빠져도 브랜드 이름이 있으면 글자 로고가 같은 자리에 들어간다(J-2) */
export function frameMissing(frame: BrandFrame): FrameFieldId[] {
  return FRAME_FIELDS.filter((f) => f.need && !frame[f.id] && !(f.id === 'logo_url' && frame.brand_name)).map((f) => f.id);
}

export function frameLabel(id: FrameFieldId): string {
  return FRAME_FIELDS.find((f) => f.id === id)?.label ?? id;
}

/** 그 범위의 머리 · 꼬리 칸 값 + 빠진 꼭 칸(★ 2026-12-16 C190 · 범위 = 그 일의 주인 계정 · 사업자 칸 = 그 계정의 사업자 출처) */
export async function brandFrameOf(scope: BrandScope): Promise<{ frame: BrandFrame; missing: FrameFieldId[] }> {
  const [basic, kit] = await Promise.all([brandBasicOf(scope), brandKitRawOf(scope)]);
  const contact = (kit?.contact || {}) as Record<string, unknown>;
  const sns = (kit?.sns || {}) as Record<string, unknown>;
  const frame = {} as BrandFrame;
  for (const f of FRAME_FIELDS) frame[f.id] = '';
  frame.logo_url = str(kit?.logo_url);
  for (const k of BASIC) frame[k] = str((basic as Record<string, unknown>)[k]);
  for (const k of CONTACT) frame[k] = str(contact[k]);
  for (const k of SNS) frame[k] = str(sns[k]);
  return { frame, missing: frameMissing(frame) };
}

/**
 * 머리 · 꼬리 저장(J-1 ①~⑤) — 빈 칸 채우기만 · 쓰기 = CT saveBrand 한 번(회사 줄 잠금 뒤 읽기 · 판정 · 쓰기 한 트랜잭션).
 * ★ 2026-12-16 C190 — 관리자 칸이 남아도 통째 거절하지 않는다(그 칸만 blocked · 나머지 저장).
 * 답 = 쓴 뒤 다시 읽은 값 + 이미 값이 있어 건너뛴 칸(skipped) + 관리자 칸이라 건너뛴 칸(blocked).
 */
export async function saveBrandFrame(
  scope: BrandScope,
  actor: { isAdmin: boolean },
  patch: unknown,
): Promise<{ frame: BrandFrame; missing: FrameFieldId[]; skipped: FrameFieldId[]; blocked: BrandSkip[] }> {
  const raw = patch && typeof patch === 'object' ? (patch as Record<string, unknown>) : {};
  const pick = (ids: readonly FrameFieldId[]) => Object.fromEntries(ids.filter((k) => IDS.has(k) && k in raw).map((k) => [k, raw[k]]));
  const r = await saveBrand(scope, actor, {
    basic: pick(BASIC), contact: pick(CONTACT), sns: pick(SNS), logo_url: str(raw.logo_url) || undefined,
  }, { mode: 'fill' });
  const after = await brandFrameOf(scope);   // ⑤ 쓴 뒤 다시 읽음(6원칙 ②)
  return { ...after, skipped: r.filled.filter((k): k is FrameFieldId => IDS.has(k)), blocked: r.skipped };
}