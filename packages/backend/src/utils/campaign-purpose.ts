/**
 * ★ 2026-12-06 CT: 캠페인 목적 사전(Team 한줄로 설계서 team-hanjullo docs/design.md §26-3 J-1 · 한줄로AI 한 곳).
 *
 * 목적 하나 = 키 · 이름 · 꼴(정보성 · 광고성 기본값 · 최종 광고 판정은 엔진) · 카카오 템플릿 카테고리(새 코드 + 통합된 옛 코드) ·
 *   필요 데이터(표준 필드 키 = standard-field-map.ts FIELD_MAP 의 fieldKey · 회사 칸 = 「company:칸 이름」) · 여정 틀(JourneyTemplateCode).
 * 카카오 공식 카테고리 42칸(1205 실측 kakao_template_categories 활성)이 전부 목적 · 목적 아님 · 넓은 칸 · 옛 코드 중 하나에 속한다(계약 시험).
 * 알림톡 매칭(CT-48 alimtalk-ai-matcher.ts)이 이 사전으로 후보를 두 겹으로 거른다.
 */
import type { JourneyTemplateCode } from './journey-builder';

export type PurposeKind = 'info' | 'ad';

export interface CampaignPurpose {
  key: string;
  name: string;
  group: string;
  kind: PurposeKind;
  /** 알림톡 카테고리 새 코드(광고성 = 빈 배열 · 알림톡 아님) */
  codes: string[];
  /** 통합된 옛 코드(포함 기준 글 「… 로 통합됩니다」 · 아직 승인 템플릿이 있다) · 등록은 새 코드로만 */
  old?: string[];
  /** 필요 데이터 = 표준 필드 키 또는 「company:칸 이름」 */
  data?: string[];
  journey?: JourneyTemplateCode;
}

const P = (group: string, kind: PurposeKind, key: string, name: string, codes: string[], more: Partial<CampaignPurpose> = {}): CampaignPurpose =>
  ({ key, name, group, kind, codes, ...more });

export const CAMPAIGN_PURPOSES: readonly CampaignPurpose[] = Object.freeze([
  P('회원', 'info', 'member_welcome', '회원가입 환영', ['001001'], { data: ['name'], journey: 'onboarding' }),
  P('회원', 'info', 'member_grade', '등급 · 혜택 안내', ['001003'], { data: ['name', 'grade'] }),
  P('회원', 'info', 'member_birthday', '생일 · 기념일 축하', ['001003'], { data: ['name'], journey: 'birthday' }),
  P('구매', 'info', 'order_complete', '주문 · 구매 완료', ['002001'], { old: ['002003'] }),
  P('구매', 'info', 'subscription', '정기결제 · 상품 가입', ['002002']),
  P('구매', 'info', 'order_cancel', '구매 취소 · 환불 · 해지', ['002004']),
  P('구매', 'info', 'restock', '입고 알림 · 사전 구매', ['002005']),
  P('예약', 'info', 'reservation_done', '예약 완료 · 변경 · 확정', ['003001'], { old: ['003002'], journey: 'reservation' }),
  P('예약', 'info', 'reservation_cancel', '예약 취소', ['003003']),
  P('서비스이용', 'info', 'service_notice', '이용 안내 · 공지', ['004001']),
  P('서비스이용', 'info', 'apply_received', '신청 접수 · 이벤트 응모', ['004002']),
  P('서비스이용', 'info', 'process_done', '처리 완료', ['004003']),
  P('서비스이용', 'info', 'ticket', '이용권 · 티켓 · QR', ['004004']),
  P('서비스이용', 'info', 'visit_scheduled', '방문 서비스 예정', ['004005']),
  P('서비스이용', 'info', 'review_request', '리뷰 · 설문 요청', ['004006']),
  P('서비스이용', 'info', 'purchase_thanks', '구매 감사 · 이용 확인', ['004007']),
  P('서비스이용', 'info', 'reminder', '일자 도래 · 예약 리마인드', ['004008'], { old: ['003004'] }),
  P('리포팅', 'info', 'inquiry_answer', '문의 답변 · 당첨 결과', ['005001']),
  P('리포팅', 'info', 'billing', '청구 · 결제 예정 · 영수증', ['005002']),
  P('리포팅', 'info', 'contract', '계약 · 견적', ['005003']),
  P('리포팅', 'info', 'safety', '안전 · 피해 예방', ['005004']),
  P('리포팅', 'info', 'newsletter', '뉴스레터', ['005005']),
  P('배송', 'info', 'shipping_status', '배송 상태', ['006001'], { old: ['006002', '006004'] }),
  P('배송', 'info', 'shipping_done', '배송 완료', ['006003']),
  P('법적고지', 'info', 'consent_check', '수신 동의 확인', ['007001']),
  P('법적고지', 'info', 'privacy_notice', '개인정보 안내', ['007002']),
  P('법적고지', 'info', 'terms_change', '약관 변경', ['007003']),
  P('법적고지', 'info', 'dormant_notice', '휴면 전환 예정 고지', ['007004']),
  P('쿠폰/포인트', 'info', 'coupon_issued', '쿠폰 발급', ['009001']),
  P('쿠폰/포인트', 'info', 'coupon_used', '쿠폰 사용 완료', ['009002']),
  P('쿠폰/포인트', 'info', 'points_earned', '포인트 적립', ['009003'], { data: ['name', 'points'] }),
  P('쿠폰/포인트', 'info', 'points_used', '포인트 사용', ['009004'], { data: ['name', 'points'] }),
  P('쿠폰/포인트', 'info', 'points_expiring', '쿠폰 · 포인트 소멸 예정 · 이용 기한 안내', ['009005'],
    { data: ['name', 'points', 'company:소멸예정포인트', 'company:소멸일'], journey: 'points_expiring' }),
  P('광고성', 'ad', 'ad_sale', '행사 · 세일', []),
  P('광고성', 'ad', 'ad_new_product', '신상품', []),
  P('광고성', 'ad', 'ad_repurchase', '재구매 유도', [], { journey: 'repeat' }),
  P('광고성', 'ad', 'ad_winback', '휴면 고객 깨우기', [], { journey: 'dormant' }),
  P('광고성', 'ad', 'ad_cart', '장바구니 회수', [], { journey: 'cart' }),
  P('광고성', 'ad', 'ad_points_use', '포인트 · 쿠폰 사용 독려(혜택 포함)', []),
]);

/** 목적 아님(마케팅 캠페인 밖) = 인증 · OTP · 금융 거래알림 · 사업장 인입 주문 · 내부 업무 알림 */
export const KAKAO_NON_PURPOSE_CODES: readonly string[] = Object.freeze(['001002', '005006', '008001', '008002']);
/** 넓은 칸 = 모든 정보성 목적의 둘째 후보(기타 · 이용안내/공지) */
export const KAKAO_BROAD_CODES: readonly string[] = Object.freeze(['999999', '004001']);

export function purposeOf(key: unknown): CampaignPurpose | null {
  return typeof key === 'string' ? CAMPAIGN_PURPOSES.find((p) => p.key === key) ?? null : null;
}

/** 그 목적의 1순위 카테고리(새 코드 + 옛 코드) */
export function purposeCodes(p: CampaignPurpose): string[] {
  return [...p.codes, ...(p.old ?? [])];
}

/** 새 템플릿 등록에 쓸 수 있는 새 코드인가(옛 코드 · 목적 아님 · 사전 밖 = 아님) */
export function isNewKakaoCode(code: unknown): boolean {
  return typeof code === 'string' && (CAMPAIGN_PURPOSES.some((p) => p.codes.includes(code)) || code === '999999');
}

/** 사전이 아는 카테고리 코드인가(카테고리 동기화 경보용 · 목적 · 옛 코드 · 목적 아님 · 넓은 칸) */
export function isKnownKakaoCode(code: string): boolean {
  return KAKAO_NON_PURPOSE_CODES.includes(code) || KAKAO_BROAD_CODES.includes(code)
    || CAMPAIGN_PURPOSES.some((p) => purposeCodes(p).includes(code));
}
