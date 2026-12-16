/**
 * brand-form.ts — 브랜드 저장 화면 공용(★ 2026-12-16 C190 · 설계서 docs/2026-12-16-brand-basic-info-per-user-design.md §5-5)
 * 기본정보 탭(BrandBasicInfoTab) · 회사 설정(Settings) 두 화면이 같이 쓴다:
 *   pickChanged = 불러온 값에서 바꾼 칸만(바꿀 수 있는 칸 안 · 비운 칸 = 빈 값) · skippedNotice = 서버가 거른 칸 알림 문장 · brandFailText = 읽기 · 저장 실패 문장.
 */

export type BrandSkip = { field: string; reason: 'admin_only' | 'billing_owned' };

/** 브랜드 기본정보 범위 주소(읽기 · 저장 · 탭과 학습 카드가 같은 글자) */
export const BRAND_BASIC_INFO_URL = '/api/dm/brand-basic-info/v2';

/** 불러온 값(before)과 지금 값(now)이 다른 칸만 · allow 가 거짓인 칸은 보내지 않는다 · 비운 칸 = '' */
export function pickChanged(
  before: Record<string, unknown>,
  now: Record<string, unknown>,
  allow: (key: string) => boolean,
): Record<string, string> {
  const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
  const out: Record<string, string> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(now)])) {
    if (!allow(k)) continue;
    if (text(before[k]) !== text(now[k])) out[k] = text(now[k]);
  }
  return out;
}

const SKIP_LABEL: Record<string, string> = {
  company_name: '상호',
  business_number: '사업자등록번호',
  business_type: '업태',
  business_category: '종목',
  ceo_name: '대표자',
  address: '사업자 주소',
  mail_order_no: '통신판매업 신고번호',
};
const SKIP_WHY: Record<BrandSkip['reason'], string> = {
  admin_only: '관리자만 바꿀 수 있어요',
  billing_owned: '정산에 등록된 이 계정의 사업자예요',
};
/** 받침이 있으면 「은」 · 없으면 「는」(한글이 아닌 끝 글자 = 「는」) */
const topic = (word: string) => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c >= 0 && c <= 11171 && c % 28 !== 0 ? '은' : '는';
};

/** 서버가 거른 칸(skipped) 알림 · 거른 칸이 없으면 null(부르는 쪽이 평소 성공 문장을 쓴다) */
export function skippedNotice(skipped: BrandSkip[] | undefined | null): string | null {
  if (!Array.isArray(skipped) || skipped.length === 0) return null;
  const parts = (Object.keys(SKIP_WHY) as BrandSkip['reason'][])
    .map((reason) => {
      const names = Array.from(new Set(skipped.filter((s) => s.reason === reason).map((s) => SKIP_LABEL[s.field] || s.field)));
      if (!names.length) return '';
      const last = names[names.length - 1];
      return `${names.join(' · ')}${topic(last)} 바뀌지 않았어요(${SKIP_WHY[reason]}).`;
    })
    .filter(Boolean);
  return `저장했어요. ${parts.join(' ')}`;
}

/** 읽기 · 저장 실패 문장 — 404 = 새 화면이 옛 서버에 닿음(배포 중) · 그 밖 = 서버 글 · 없으면 기본 문장 */
export function brandFailText(status: number, body: unknown): string {
  if (status === 404) return '화면이 새로 바뀌는 중이에요. 잠시 뒤 새로 고침해 주세요.';
  const err = body && typeof body === 'object' ? (body as { error?: unknown }).error : null;
  return typeof err === 'string' && err.trim() ? err : '저장하지 못했어요.';
}
