/**
 * dm-brand-frame.ts — 템플릿 DM 머리 · 꼬리 회사 정보 CT(§26-4 J · 1205 Harold 「무조건 헤더 푸터는 정보 저장을 해놓아야」)
 *
 * 읽기 = brandFrameOf(칸마다 값 · 빠진 꼭 칸) · 저장 = saveBrandFrame(빈 칸 채우기만 · 관리자 칸 판정 · 한 트랜잭션).
 * 저장 자리는 새로 만들지 않는다 — companies 칸(brand-basic-info) · 브랜드 킷(dm-brand-kit) 지금 함수가 소유.
 * 부르는 곳 = routes/dm.ts GET · PUT /brand-frame 처리 함수(마법사 · Team 다리가 같은 함수) · 템플릿 만들기(dm-template-build) · 발행 잠금.
 */
import { withTransaction } from '../../config/database';
import { getBrandBasicInfo, updateBrandBasicInfo } from '../brand-basic-info';
import { getCompanyBrandKitRaw, mergeBrandKitContact, setBrandKitLogoIfEmpty } from './dm-brand-kit';
import { UserFacingError } from '../http-error';

/** 칸 표(J-1) — 순서 = 꼬리 차례 · admin = 관리자 계정만 넣는 칸 · need = 꼭 칸(J-2) */
export const FRAME_FIELDS = [
  { id: 'logo_url', label: '로고', admin: false, need: true },
  { id: 'brand_name', label: '브랜드 이름', admin: false, need: false },
  { id: 'cs_phone', label: '고객센터 번호', admin: false, need: true },
  { id: 'cs_hours', label: '운영 시간', admin: false, need: false },
  { id: 'company_name', label: '상호', admin: true, need: true },
  { id: 'ceo_name', label: '대표자', admin: true, need: true },
  { id: 'business_number', label: '사업자등록번호', admin: true, need: true },
  { id: 'mail_order_no', label: '통신판매업 신고번호', admin: true, need: false },
  { id: 'address', label: '주소', admin: true, need: true },
  { id: 'email', label: '이메일', admin: false, need: false },
  { id: 'website', label: '홈페이지', admin: false, need: false },
  { id: 'instagram', label: '인스타그램', admin: false, need: false },
  { id: 'youtube', label: '유튜브', admin: false, need: false },
  { id: 'kakao', label: '카카오', admin: false, need: false },
] as const;
export type FrameFieldId = (typeof FRAME_FIELDS)[number]['id'];
export type BrandFrame = Record<FrameFieldId, string>;

const BASIC: readonly FrameFieldId[] = ['brand_name', 'company_name', 'ceo_name', 'business_number', 'address'];
const CONTACT: readonly FrameFieldId[] = ['cs_phone', 'cs_hours', 'mail_order_no', 'email', 'website'];
const SNS: readonly FrameFieldId[] = ['instagram', 'youtube', 'kakao'];
const ADMIN = new Set<string>(FRAME_FIELDS.filter((f) => f.admin).map((f) => f.id));
const IDS = new Set<string>(FRAME_FIELDS.map((f) => f.id));

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

/** 빠진 꼭 칸(순수) — 로고는 빠져도 브랜드 이름이 있으면 글자 로고가 같은 자리에 들어간다(J-2) */
export function frameMissing(frame: BrandFrame): FrameFieldId[] {
  return FRAME_FIELDS.filter((f) => f.need && !frame[f.id] && !(f.id === 'logo_url' && frame.brand_name)).map((f) => f.id);
}

export function frameLabel(id: FrameFieldId): string {
  return FRAME_FIELDS.find((f) => f.id === id)?.label ?? id;
}

/** 회사 머리 · 꼬리 칸 값 + 빠진 꼭 칸 */
export async function brandFrameOf(companyId: string): Promise<{ frame: BrandFrame; missing: FrameFieldId[] }> {
  const [basic, kit] = await Promise.all([getBrandBasicInfo(companyId), getCompanyBrandKitRaw(companyId)]);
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
 * 머리 · 꼬리 저장(J-1 ①~⑤) — 빈 칸 채우기만 · 관리자 칸이 남으면 관리자 계정만 · 쓰기 셋(회사 칸 · 연락처 · 로고) 한 트랜잭션.
 * 답 = 쓴 뒤 다시 읽은 값 + 이미 값이 있어 건너뛴 칸.
 */
export async function saveBrandFrame(
  companyId: string,
  actor: { isAdmin: boolean },
  patch: unknown,
): Promise<{ frame: BrandFrame; missing: FrameFieldId[]; skipped: FrameFieldId[] }> {
  const raw = patch && typeof patch === 'object' ? (patch as Record<string, unknown>) : {};
  const { frame: now } = await brandFrameOf(companyId);
  const fill: Partial<Record<FrameFieldId, string>> = {};
  const skipped: FrameFieldId[] = [];
  for (const [k, v] of Object.entries(raw)) {
    if (!IDS.has(k)) continue; // ① 칸 표 밖 버림
    const id = k as FrameFieldId;
    const val = str(v);
    if (!val) continue;
    if (id === 'logo_url' && !/^(https:\/\/|\/)/.test(val)) continue; // 로고 = 소재함 주소(https · 우리 경로)만
    if (now[id]) { skipped.push(id); continue; } // ② 값이 있는 칸 = 건너뜀(바꾸기 = 브랜드 학습 · 관리 화면)
    fill[id] = val;
  }
  // ③ 관리자 칸이 남았으면 쓰기 전에 계정을 본다 · 아니면 통째 거절(아무것도 안 씀)
  if (!actor.isAdmin && Object.keys(fill).some((k) => ADMIN.has(k))) {
    throw new UserFacingError(403, 'LEGAL_FIELDS_ADMIN_ONLY', '상호 · 대표자 · 사업자등록번호 · 주소 · 통신판매업 신고번호는 관리자 계정에서 넣어 주세요.');
  }
  const basic: Record<string, string> = {};
  for (const k of BASIC) if (fill[k]) basic[k] = fill[k]!;
  const contact: Record<string, string> = {};
  for (const k of CONTACT) if (fill[k]) contact[k] = fill[k]!;
  const sns: Record<string, string> = {};
  for (const k of SNS) if (fill[k]) sns[k] = fill[k]!;
  if (Object.keys(basic).length || Object.keys(contact).length || Object.keys(sns).length || fill.logo_url) {
    // ④ 한 트랜잭션 — 사업자번호 형식 오류 등 어느 하나가 던지면 셋 다 되돌림
    await withTransaction(async (run) => {
      if (Object.keys(basic).length) await updateBrandBasicInfo(companyId, basic, run);
      await mergeBrandKitContact(companyId, { contact, sns }, run);
      if (fill.logo_url) await setBrandKitLogoIfEmpty(companyId, fill.logo_url, run);
    });
  }
  const after = await brandFrameOf(companyId); // ⑤ 쓴 뒤 다시 읽음(6원칙 ②)
  return { ...after, skipped };
}
