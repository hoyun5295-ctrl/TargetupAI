/**
 * audit-action-labels.ts — 감사 로그 액션·상세의 한글 표기 CT (★ 2026-08-24 · Harold "영문 전수 한글화")
 *
 * 백엔드가 `audit_logs.action`에 적는 값 전수를 여기 한 곳이 소유한다(작성 시점 grep 전수 = 아래 목록).
 * 화면(AdminDashboard 감사 로그 탭)은 이 맵으로만 그린다 — 인라인 맵을 다시 만들지 않는다.
 * ⛔ 백엔드에 새 액션을 적기 시작하면 여기에 라벨을 함께 등록한다. 등록을 잊어도 화면은 죽지 않고
 *   원문 코드를 그대로 보여준다(숨기는 것보다 보이는 낡음이 낫다).
 */
import { maskPhoneForDisplay } from '../utils/formatDate';

/** 액션 → 한글 라벨 */
export const AUDIT_ACTION_LABEL: Record<string, string> = {
  // 로그인·세션
  login_success: '로그인 성공',
  login_fail: '로그인 실패',
  login_blocked: '로그인 차단',
  logout: '로그아웃',
  login_session_conflict: '동시 접속 감지',
  login_takeover: '접속 인계',
  // ★ 2026-09-11 서비스 페이지 접속 기록(전송자격인증 4.1)
  page_view: '화면 접속',
  // 2차 인증(MFA·OTP)
  mfa_challenge: '2차 인증 요청',
  mfa_success: '2차 인증 성공',
  mfa_fail: '2차 인증 실패',
  mfa_locked: '2차 인증 잠김',
  mfa_phone_changed: '2차 인증 번호 변경',
  // ★ 2026-09-12 발신 인증(추가 인증 · 전송자격인증 3.5) — 발송 시 발신번호·계정 연계 확인
  sender_auth_challenge: '발신 인증 요청',
  sender_auth_success: '발신 인증 성공',
  // ★ 2026-10-02 담당자 본인인증(전송자격인증 2.1 ①-1 · 3.4 ② · ③) — utils/identity-verify.ts
  identity_verify_start: '본인인증 시작',
  identity_verified: '본인인증 완료',
  identity_verify_fail: '본인인증 실패',
  // ★ 2026-09-12 발신 프로필 사용 중지(슈퍼관리자 · 직원 접수 4번)
  kakao_profile_disabled: '카카오 발신 프로필 사용 중지',
  totp_enroll_start: 'OTP 등록 시작',
  totp_enrolled: 'OTP 등록 완료',
  // ★ 2026-10-03 운영 기록 대장(로그 점검 · 방화벽 변경 · 권한 점검) — utils/ops-records.ts
  ops_record_created: '운영 기록 작성',
  ops_record_confirmed: '운영 기록 확인',
  ops_record_voided: '운영 기록 무효 처리',
  // ★ 2026-12-03 맞춤 제안 주소(routes/admin-pitch.ts 성공 분기 · 열람 = utils/watch-alert.ts handlePitchOpen)
  pitch_issue: '맞춤 제안 주소 발급',
  pitch_close: '맞춤 제안 주소 닫기',
  pitch_reopen: '맞춤 제안 주소 다시 열기',
  pitch_open: '제안 페이지 열람',
  pitch_reply: '제안 페이지 만나기 요청',   // ★1230 C223 utils/watch-alert.ts handlePitchReply
  // ★ 2026-12-16 Team 한줄로 제안 페이지(utils/team-pitch.ts · 열람 = recordTeamPitchOpen · 설정 = 업체 켜기 · 외부 IP 허용)
  team_pitch_open: 'Team 제안 페이지 열람',
  team_pitch_setting: 'Team 제안 페이지 설정',
  team_pitch_blocked: 'Team 제안 페이지 막힌 시도',   // ★1216 다른 IP 에서 주소 사용 · 이미 쓴 주소 · 시간 지난 주소 · 사무실 밖 · 꺼진 업체
  team_pitch_signal: 'Team 제안 페이지 저장 · 복사 시도',   // ★1216 페이지 안 우클릭 · 저장 · 인쇄 · 소스 보기 · 복사 · 끌기 · 개발자 도구 · 캡처 키
  // ★ 2026-09-05 AI 영업 아웃리치(ceo 전용 · routes/sales-outreach.ts 성공 분기)
  'sales_outreach.enqueue': 'AI 영업 업체 등록',
  'sales_outreach.enqueue_bulk': 'AI 영업 일괄 등록',
  'sales_outreach.confirm': 'AI 영업 확정(제작 시작)',
  'sales_outreach.retry': 'AI 영업 재시도',
  'sales_outreach.recrawl': 'AI 영업 다시 읽기',
  'sales_outreach.regenerate': 'AI 영업 산출물 재생성',
  'sales_outreach.send': 'AI 영업 자사 메일 발송',
  'sales_outreach.test_send': 'AI 영업 검수 메일 발송',
  'sales_outreach.mail_confirmed': 'AI 영업 수신 확인',
  'sales_outreach.forwarded': 'AI 영업 업체 전달 표시',
  'sales_outreach.copy_edit': 'AI 영업 문안 수정',
  'sales_outreach.subject_edit': 'AI 영업 제목 수정',
  'sales_outreach.rebuild_email': 'AI 영업 메일 재조립',
  'sales_outreach.dismiss': 'AI 영업 실패 건 숨기기',
  'sales_outreach.material_override': '재료 부족 잠금 해제',
  'sales_outreach.delete': 'AI 영업 건 삭제(링크 닫음)',
  'sales_outreach.delete_bulk': 'AI 영업 선택 삭제',
  'sales_outreach.materials': 'AI 영업 재료 다시 고르기',
  'sales_outreach.sections': 'AI 영업 블록 숨기기',
  // ★ 2026-09-06 v3
  'sales_outreach.reply_line': 'AI 영업 회신 문장 수정',
  'sales_outreach.promote_recipe': 'AI 영업 레시피 승격(학습)',
  // ★ 2026-09-05 베스트 구성 · 실물 예시(AI 영업 학습)
  'best_layout.example_promote': '실물 예시 올리기(AI 영업 학습)',
  'best_layout.example_delete': '실물 예시 삭제(AI 영업 학습)',
  // ★ 2026-09-27 만들기 개편 · 주소 하나로 읽은 재료를 자동제작에 사용
  make_read_url_use: '주소 읽기 재료 사용',
  // 접근 통제(전송자격인증)
  machine_origin_detected: '기계 접속 감지',
  machine_origin_blocked: '기계 접속 차단',
  foreign_access_detected: '국외 접속 감지',
  foreign_access_blocked: '국외 접속 차단',
  pre_auth_effect: '로그인 전 차단 적용',
  geo_cidrs_replaced: '국외 대역 갱신',
  access_origin_exception_granted: '접속 예외 허용',
  access_origin_exception_revoked: '접속 예외 해제',
  // ★ 2026-12-22 C201 이미 나가기 시작한 캠페인의 남은 발송 멈추기
  campaign_stop_remaining: '남은 발송 멈추기',
  // 고객 데이터
  customer_delete: '고객 삭제',
  customer_bulk_delete: '고객 선택삭제',
  customer_delete_all: '고객 전체삭제',
  customer_delete_by_user: '사용자별 고객 삭제',
  privacy_export: '개인정보 내보내기',
  privacy_purge: '개인정보 파기',
  // ★ 2026-09-11 개인정보 조회·수정 이력(전송자격인증 4.2)
  privacy_view: '개인정보 조회',
  privacy_edit: '개인정보 등록·수정',
  // 계정·회사 관리
  user_update: '사용자 수정',
  account_restricted: '계정 제한',
  company_terminated: '회사 해지',
  // ★ 2026-10-02 계정 발급 · 고객사 등록 기록(전송자격인증 4.1 ②) — utils/account-issue.ts
  user_account_created: '고객 계정 발급',
  company_created: '고객사 등록',
  // ★ 2026-10-21 등록 · 변경 · 삭제 이력(전송자격인증 2.1 · 4.2 · 실사 준비 S1 · S2) — 백엔드 utils/change-audit.ts
  user_account_deleted: '고객 계정 삭제',
  company_purged: '시험 회사 영구 삭제',
  company_termination_notice: '해지 안내 문자',
  callback_number_created: '발신번호 등록',
  callback_number_updated: '발신번호 수정',
  callback_number_default_changed: '기본 발신번호 변경',
  callback_number_deleted: '발신번호 삭제',
  callback_assignment_changed: '발신번호 배정 변경',
  unsubscribe_deleted: '수신거부 삭제',
  address_book_deleted: '주소록 삭제',
  // ★ 2026-08-27 직원 계정 등급(전송자격인증 3.2·3.3)
  admin_role_changed: '직원 등급 변경',
  admin_account_created: '직원 계정 생성',
  admin_account_disabled: '직원 계정 비활성',
  admin_account_enabled: '직원 계정 재활성',
  admin_password_changed: '직원 비밀번호 변경',
  // 발송 라인·정책
  line_group_create: '라인그룹 생성',
  line_group_update: '라인그룹 수정',
  line_group_delete: '라인그룹 삭제',
  company_line_group_change: '회사 라인그룹 변경',
  company_unit_price_update: '회사 단가 변경',
  sender_line_policy_update: '발신 라인 정책 변경',
  // 운영
  spam_block_rule_create: '금칙어 규칙 추가',
  spam_block_rule_update: '금칙어 규칙 수정',
  spam_block_rule_mode: '금칙어 규칙 탐지·차단 전환',
  deposit_hold_resolved: '입금 보류 해제',
  diagnosis_manual_grant: '진단 수동 부여',
  diagnosis_status_change: '진단 상태 변경',
  // ★ 2026-08-30 승인 링크 보안 보강 — 무로그인 링크로 실행된 승인의 감사 노출
  charge_link_approved: '충전 링크 승인',
  agency_link_approved: '대행발송 링크 승인',
  // ★ 2026-11-27 C167-C 담당자 링크에서 처음 접수한 문안 그대로 승인(스팸 검사 결과와 관계없이)
  agency_link_spam_override: '대행발송 링크 처음 문안 그대로 승인',
  // ★ 2026-10-18 담당자 링크 조작(대행 취소 · 시각 변경 · 맞춤법 · 자동마케팅 멈춤) — 무로그인 링크로 실행된 일의 감사 노출
  agency_link_cancel: '대행발송 링크 취소',
  agency_link_reschedule: '대행발송 링크 시각 변경',
  agency_link_spell: '대행발송 링크 맞춤법 고침',
  autosend_link_skip: '자동마케팅 링크 회차 건너뛰기',
  autosend_link_pause: '자동마케팅 링크 일시정지',
  // ★ 2026-09-13(3) 싱크에이전트 키 재발급(기존 키 즉시 무효)
  sync_key_regenerate: '싱크 키 재발급',
  // ★ 2026-10-29 고객 보안 공지(B 카드 · C 점검 기록) — backend utils/customer-notice.ts CUSTOMER_NOTICE_ACTIONS
  customer_notice_shown: '보안 공지 카드 표시',
  customer_notice_report: '보안 점검 기록 열람',
  customer_notice_ack: '보안 공지 확인',
  // ★ 2026-11-26 Team 한줄로로 데이터 주기 스위치(C166 · backend routes/team-bridge.ts)
  team_bridge_set: 'Team 데이터 주기 변경',
  // ★ 2026-12-03 Team 대신 작업(묶음 4 · backend utils/team-proxy.ts · routes/team-bridge.ts)
  team_bridge_hanjul_web: '한줄로AI 로그인 허용 변경',
  team_proxy_enter: 'Team 대신 작업 입장',
  team_proxy_request: 'Team 대신 작업 요청',
};

/** 액션 → 뱃지 색(등록 없으면 회색). 성공=초록 · 실패·차단·파기=빨강 · 감지·주의=호박 · 인계·변경=파랑 */
export const AUDIT_ACTION_COLOR: Record<string, string> = {
  login_success: 'bg-green-100 text-green-700',
  mfa_success: 'bg-green-100 text-green-700',
  sender_auth_success: 'bg-green-100 text-green-700',
  totp_enrolled: 'bg-green-100 text-green-700',
  login_fail: 'bg-red-100 text-red-700',
  mfa_fail: 'bg-red-100 text-red-700',
  login_blocked: 'bg-red-200 text-red-800',
  mfa_locked: 'bg-red-200 text-red-800',
  machine_origin_blocked: 'bg-red-100 text-red-700',
  foreign_access_blocked: 'bg-red-100 text-red-700',
  customer_delete: 'bg-orange-100 text-orange-700',
  customer_bulk_delete: 'bg-orange-100 text-orange-700',
  customer_delete_by_user: 'bg-orange-100 text-orange-700',
  customer_delete_all: 'bg-red-100 text-red-700',
  privacy_purge: 'bg-red-100 text-red-700',
  login_session_conflict: 'bg-amber-100 text-amber-700',
  machine_origin_detected: 'bg-amber-100 text-amber-700',
  foreign_access_detected: 'bg-amber-100 text-amber-700',
  login_takeover: 'bg-indigo-100 text-indigo-700',
  account_restricted: 'bg-red-100 text-red-700',
  company_terminated: 'bg-red-100 text-red-700',
  charge_link_approved: 'bg-green-100 text-green-700',
  agency_link_approved: 'bg-green-100 text-green-700',
  agency_link_spam_override: 'bg-amber-100 text-amber-800',
  agency_link_cancel: 'bg-red-100 text-red-700',
  agency_link_reschedule: 'bg-blue-100 text-blue-700',
  agency_link_spell: 'bg-blue-100 text-blue-700',
  autosend_link_skip: 'bg-amber-100 text-amber-700',
  autosend_link_pause: 'bg-red-100 text-red-700',
  sync_key_regenerate: 'bg-blue-100 text-blue-700',
  user_account_deleted: 'bg-orange-100 text-orange-700',
  company_purged: 'bg-red-100 text-red-700',
  callback_number_deleted: 'bg-orange-100 text-orange-700',
  callback_assignment_changed: 'bg-blue-100 text-blue-700',
  callback_number_default_changed: 'bg-blue-100 text-blue-700',
  unsubscribe_deleted: 'bg-orange-100 text-orange-700',
  address_book_deleted: 'bg-orange-100 text-orange-700',
};

const USER_TYPE_LABEL: Record<string, string> = {
  admin: '관리자', user: '사용자', super_admin: '슈퍼관리자', company_admin: '고객사관리자', company_user: '사용자',
};

/**
 * ★ 2026-10-02 계정 발급 기록의 값 → 한글(전송자격인증 4.1 ②).
 * ⛔ 원본은 백엔드 `utils/account-issue.ts`의 `AccountIssueChannel`이다. 경로를 늘리면 여기에도 넣는다.
 *   발급 기록의 계정 유형은 DB 저장값(admin · user · system)이라 로그인 기록의 표기와 뜻이 다르다(admin = 고객사 관리자).
 */
const ISSUE_CHANNEL_LABEL: Record<string, string> = {
  super_admin: '운영자 개별 발급',
  manage_page: '운영자 발급(관리 화면)',
  bulk_gateway: '일괄 발급(발송 전용 고객사)',
  bulk_pay: '일괄 발급(결제 매핑)',
  system: '연동 전용 계정 자동 생성',
  script: '서버 관리 스크립트',
};
/** ★ 2026-10-21 변경 이력의 경로 → 한글. 원본은 백엔드 `utils/change-audit.ts`의 `ChangeVia` */
const CHANGE_VIA_LABEL: Record<string, string> = {
  admin: '운영자 화면', company: '고객사 관리 화면', registration: '발신번호 신청 승인', sync: '동기화 자동 처리',
};
const viaName = (v: any) => (v ? CHANGE_VIA_LABEL[String(v)] || String(v) : '');
/** 서버 스크립트로 한 일이면 「스크립트 이름 · 실행 계정」 */
const scriptBy = (d: any) => (d.script ? `${d.script} (서버 계정 ${d.osUser || '-'})` : '');
const ISSUED_USER_TYPE_LABEL: Record<string, string> = {
  admin: '고객사 관리자', user: '고객사 사용자', system: '연동 전용 계정',
};
const USAGE_TYPE_LABEL: Record<string, string> = {
  web: '웹 발송', agent: '발송 전용', both: '웹 발송 + 발송 전용',
};
/** ★ 2026-10-02 본인인증 기록의 값 → 한글. 원본은 백엔드 `utils/identity-verify.ts`(IdentityPurpose · IdentityCompletion) */
const IDENTITY_PURPOSE_LABEL: Record<string, string> = { first_login: '최초 등록', change: '담당자 변경' };
const IDENTITY_FAIL_LABEL: Record<string, string> = {
  provider: '인증기관 확인 실패', invalid_identity: '이름·번호 확인 불가', expired: '시간 초과', unavailable: '인증기관 준비 안 됨',
};

/** 실패·차단 사유 → 한글 */
const REASON_LABEL: Record<string, string> = {
  invalid_password: '비밀번호 불일치',
  user_not_found: '계정 없음',
  inactive: '비활성 계정',
  locked: '잠금 계정',
  dormant: '휴면 계정',
  not_allowed: '접근 차단',
  agent_only_company: '발송 전용 회사(웹 로그인 없음)',
  not_company_admin: '관리자 계정 아님',
  system_account: '시스템 계정',
  account_disabled: '사용 중지 계정',
  account_restricted: '제한된 계정',
  company_terminated: '해지된 회사',
  invalid_totp: 'OTP 번호 불일치',
  machine_origin_blocked: '기계 접속 차단',
  foreign_access_blocked: '국외 접속 차단',
  // ★ 2026-10-21 해지 · 계정 조치 사유(원본 = 백엔드 utils/account-action.ts 문구표 · company-terminate.ts TERMINATE_REASONS)
  contract_end: '계약 종료',
  spam_report: '불법스팸 신고',
  admin_action: '관리자 조치',
};

/**
 * ★ 2026-09-11 개인정보 이력의 화면·경로 이름 → 한글(전송자격인증 4.2).
 * ⛔ 원본은 백엔드 `utils/privacy-audit.ts`의 종류 목록(PrivacyExportKind·PrivacyViewKind·PrivacyEditKind)이다.
 *   새 종류를 백엔드에 넣으면 여기에도 넣는다 — 빠지면 화면이 영문 코드를 그대로 보여준다.
 */
const PRIVACY_KIND_LABEL: Record<string, string> = {
  // 내보내기
  send_results: '발송 결과',
  send_detail: '발송 상세',
  stopped_recipients: '남은 건 멈추기 명단',
  unsubscribes: '수신거부 목록',
  address_book: '주소록',
  agent_stats: '에이전트 발송통계',
  // 조회
  customers: '고객 DB 목록',
  customer_extract: '발송 대상 추출',
  customer_detail: '고객 상세',
  customer_purchases: '고객 구매 이력',
  customer_timeline: '고객 활동 기록',
  purchases_overview: '구매 통합조회',
  // 등록·수정
  customer_single: '고객 1명 등록·수정',
  customer_bulk: '고객 일괄 등록·수정',
  customer_upload: '고객 파일 업로드',
  // ★ 2026-11-19 C145 파기(보관 기한)
  public_page_visits: '공개 페이지 방문 기록',
};

/** 상세 JSON의 값 몇 가지 → 한글 */
const SCOPE_LABEL: Record<string, string> = {
  company_agent: '발송 에이전트',
  web: '웹 접속',
};

/** 상세 키 → 한글(문장 조립이 없는 액션의 폴백 나열용) */
const DETAIL_KEY_LABEL: Record<string, string> = {
  loginId: '아이디', companyName: '고객사', company_name: '고객사', userType: '구분', reason: '사유',
  scope: '범위', registered: '등록 여부', country: '국가', ip: 'IP', phone: '번호',
  deleted_customers: '삭제 수', deleted_count: '삭제 수', count: '건수',
};

/**
 * 직원 계정 등급 → 한글. (★2026-08-27 전송자격인증 3.2·3.3)
 * ⛔ **원본은 백엔드 `utils/admin-role.ts` `ADMIN_ROLE_LABEL`이다.** 여기는 감사 로그 상세를 그리기 위한 사본이고,
 *   갈라지지 않도록 백엔드 계약 테스트(`admin-role-label-parity`)가 두 파일을 대조한다. 한쪽만 고치면 테스트가 깨진다.
 */
export const ADMIN_ROLE_LABEL: Record<string, string> = {
  super: '대표',
  lead: '지원팀장',
  support: '지원팀원',
};

const roleName = (v: any) => ADMIN_ROLE_LABEL[String(v ?? '')] || String(v ?? '') || '-';

const yn = (v: any) => (v === true ? '예' : v === false ? '아니오' : String(v));

/**
 * 상세(JSON)를 사람이 읽는 한 줄로. 액션별 문장이 있으면 그것을, 없으면 키·값을 한글로 나열한다.
 * ⛔ raw JSON을 그대로 내보내지 않는다 — 그게 이 파일이 생긴 이유다(Harold 0824 "영문으로 모르는 것들").
 */
export function formatAuditDetail(action: string, details: any): string {
  const d = details || {};
  const who = () => [d.loginId, d.companyName && `· ${d.companyName}`].filter(Boolean).join(' ');
  switch (action) {
    case 'login_success':
      return `${d.loginId || ''} (${USER_TYPE_LABEL[d.userType] || d.userType || ''}) · ${d.companyName || ''}`;
    case 'login_fail':
    case 'login_blocked':
      return `${d.loginId || ''} · ${REASON_LABEL[d.reason] || d.reason || ''}`;
    case 'logout':
      return `${d.loginId || ''} 로그아웃`;
    case 'login_session_conflict':
      return `${who()} 계정이 이미 다른 곳에서 접속 중이었습니다`;
    case 'login_takeover':
      return `${who()} 기존 접속을 끊고 새로 로그인했습니다`;
    case 'machine_origin_detected':
    case 'machine_origin_blocked':
      return `${SCOPE_LABEL[d.scope] || d.scope || ''} 접속 · ${d.registered === false ? '미등록 출처' : d.registered === true ? '등록된 출처' : ''}`.trim();
    case 'foreign_access_detected':
    case 'foreign_access_blocked':
      return [d.loginId, d.country && `국가: ${d.country}`].filter(Boolean).join(' · ');
    case 'campaign_stop_remaining':
      // 센 수가 있을 때만 수를 적는다(실패 · 끊김 = 까닭만 · 세지 못함 = 명단에서 확인)
      return [typeof d.stopped === 'number' ? `${d.stopped.toLocaleString()}건 멈춤` : !d.error && '멈춤(멈춘 수는 멈춘 명단에서 확인)', d.reason && `사유 ${d.reason}`, d.error].filter(Boolean).join(' · ');
    case 'customer_delete':
      // ★ 2026-09-11 번호는 가려서 보여준다 — 새 기록은 가린 값(phone_masked), 옛 기록(원문 phone)은 화면에서 가린다
      return `${d.company_name || ''} · ${d.phone_masked || (d.phone ? maskPhoneForDisplay(d.phone) : '')} 삭제`;
    // ★ 2026-09-12 발신 프로필 사용 중지 — 어느 고객사의 어느 채널을, 템플릿 몇 건을 달고 내렸는지
    case 'kakao_profile_disabled':
      return [
        d.company_name, d.profile_name, d.yellow_id,
        typeof d.template_count === 'number' && `템플릿 ${d.template_count}건`,
      ].filter(Boolean).join(' · ');
    // ★ 2026-09-12 발신 인증(전송자격인증 3.5) — 어느 발신번호로, 어느 담당자 번호에 물었는지
    case 'sender_auth_challenge':
    case 'sender_auth_success':
      return [d.callback_number && `발신번호 ${d.callback_number}`, d.phone_masked].filter(Boolean).join(' · ');
    // ★ 2026-09-11 서비스 페이지 접속 기록(전송자격인증 4.1)
    case 'page_view':
      return [d.path, d.userType && (USER_TYPE_LABEL[d.userType] || d.userType)].filter(Boolean).join(' · ');
    // ★ 2026-09-11 개인정보 이력(전송자격인증 4.2) — 어느 화면·경로에서 몇 건
    case 'privacy_export':
    case 'privacy_purge':
    case 'privacy_view':
    case 'privacy_edit':
      return [
        PRIVACY_KIND_LABEL[d.kind] || d.kind,
        typeof d.count === 'number' && `${d.count.toLocaleString()}건`,
        d.userType && (USER_TYPE_LABEL[d.userType] || d.userType),
      ].filter(Boolean).join(' · ');
    case 'customer_bulk_delete':
      return `${d.company_name || ''} · ${Number(d.deleted_count || d.count || 0).toLocaleString()}명 선택삭제`;
    case 'customer_delete_all':
      return `${d.company_name || ''} · ${Number(d.deleted_customers || 0).toLocaleString()}명 전체삭제`;
    // ★ 2026-08-27 직원 계정 등급(전송자격인증 3.2·3.3) — 등급 코드를 그대로 내보내지 않는다
    case 'admin_role_changed':
      return [
        `${d.name || d.login_id || ''}(${d.login_id || ''})`,
        `등급 ${roleName(d.before)} → ${roleName(d.after)}`,
        d.reason && `사유: ${d.reason}`,
      ].filter(Boolean).join(' · ');
    case 'admin_account_created':
      return [
        `${d.name || ''}(${d.login_id || ''}) 계정 생성`,
        `등급 ${roleName(d.role)}`,
        d.reason && `사유: ${d.reason}`,
      ].filter(Boolean).join(' · ');
    case 'admin_account_disabled':
    case 'admin_account_enabled':
      return [
        `${d.name || ''}(${d.login_id || ''}) ${action === 'admin_account_enabled' ? '사용 재개' : '사용 중지'}`,
        d.reason && `사유: ${d.reason}`,
      ].filter(Boolean).join(' · ');
    case 'admin_password_changed':
      return `${d.login_id || ''} 비밀번호 변경${d.reason === 'initial_password' ? ' (초기 비밀번호 교체)' : ''}`;
    // ★ 2026-10-02 담당자 본인인증 — 최초 등록인지 담당자 변경인지, 누구로 등록됐는지(번호는 가린 값)
    case 'identity_verify_start':
      return [d.loginId, IDENTITY_PURPOSE_LABEL[d.purpose] || d.purpose].filter(Boolean).join(' · ');
    case 'identity_verified':
      return [
        d.loginId,
        IDENTITY_PURPOSE_LABEL[d.purpose] || d.purpose,
        d.name && `담당자 ${d.name}`,
        d.phoneMasked,
        d.before?.maskedMfaPhone && d.before.maskedMfaPhone !== d.phoneMasked && `종전 번호 ${d.before.maskedMfaPhone}`,
      ].filter(Boolean).join(' · ');
    case 'identity_verify_fail':
      return [
        d.loginId,
        IDENTITY_PURPOSE_LABEL[d.purpose] || d.purpose,
        IDENTITY_FAIL_LABEL[d.reason || d.result] || d.reason || d.result,
      ].filter(Boolean).join(' · ');
    // ★ 2026-10-02 계정 발급 · 고객사 등록(전송자격인증 4.1 ②) — 누구 계정을, 어느 고객사에, 어떤 경로로
    case 'user_account_created':
      return [
        `${d.loginId || ''} 계정 발급`,
        d.userType && (ISSUED_USER_TYPE_LABEL[d.userType] || USER_TYPE_LABEL[d.userType] || d.userType),
        d.companyName,
        d.channel && (ISSUE_CHANNEL_LABEL[d.channel] || d.channel),
        scriptBy(d),
      ].filter(Boolean).join(' · ');
    case 'company_created':
      return [
        `${d.companyName || ''}(${d.companyCode || ''}) 등록`,
        d.usageType && (USAGE_TYPE_LABEL[d.usageType] || d.usageType),
        d.channel && (ISSUE_CHANNEL_LABEL[d.channel] || d.channel),
        scriptBy(d),
      ].filter(Boolean).join(' · ');
    // ★ 2026-10-21 실사 준비 S3 — 해지 사유 · 잠근 계정 · 끊은 접속 · 안내 문자(옛 기록은 사유 · 고지 칸이 없다)
    case 'company_terminated':
      return [
        `${d.companyName || ''} 해지`,
        d.reason && `사유: ${REASON_LABEL[d.reason] || d.reason}`,
        d.note && `메모: ${d.note}`,
        typeof d.lockedUsers === 'number' && `잠근 계정 ${d.lockedUsers}개`,
        typeof d.killedSessions === 'number' && `끊은 접속 ${d.killedSessions}건`,
        typeof d.notified === 'number' && (d.notified > 0 ? `안내 문자 ${d.notified}명` : '안내 문자 못 보냄'),
      ].filter(Boolean).join(' · ');
    case 'company_termination_notice':
      return [
        d.companyName,
        d.reason && `사유: ${REASON_LABEL[d.reason] || d.reason}`,
        Number(d.notified) > 0 ? `${d.notified}명에게 보냄` : '보내지 못함',
        Number(d.notifyFailed) > 0 && `실패 ${d.notifyFailed}명`,
        Array.isArray(d.notifyErrors) && d.notifyErrors.includes('no_phone') && '관리자 번호 없음',
      ].filter(Boolean).join(' · ');
    // ★ 2026-10-21 등록 · 변경 · 삭제 이력(실사 준비 S1 · S2) — 무엇을 · 어떻게 · 어느 경로로
    case 'user_account_deleted':
      return [`${d.loginId || ''} 계정 삭제`, viaName(d.via)].filter(Boolean).join(' · ');
    case 'company_purged':
      return [
        `${d.companyName || ''}(${d.companyCode || ''}) 영구 삭제`,
        typeof d.totalRows === 'number' && `${d.totalRows.toLocaleString()}행`,
        d.backupFile && `백업 ${d.backupFile}`,
        scriptBy(d),
      ].filter(Boolean).join(' · ');
    case 'callback_number_created':
      return [
        `${d.phone || ''} 등록`, d.label, d.isDefault && '기본 번호', viaName(d.via),
      ].filter(Boolean).join(' · ');
    case 'callback_number_updated': {
      const b = d.before || {}, a = d.after || {};
      return [
        d.phone,
        b.phone !== undefined && b.phone !== a.phone && `번호 ${b.phone || '-'} → ${a.phone || '-'}`,
        b.label !== undefined && b.label !== a.label && `이름 ${b.label || '-'} → ${a.label || '-'}`,
        viaName(d.via),
      ].filter(Boolean).join(' · ');
    }
    case 'callback_number_default_changed':
      return [`${d.phone || ''} 기본 번호로 지정`, viaName(d.via)].filter(Boolean).join(' · ');
    case 'callback_number_deleted':
      return [`${d.phone || ''} 삭제`, viaName(d.via)].filter(Boolean).join(' · ');
    case 'callback_assignment_changed': {
      const scopeName = (v: any) => (v === 'all' ? '전체 사용' : v === 'assigned' ? '사용자 지정' : String(v ?? '-'));
      const what = d.kind === 'scope' ? `사용 범위 ${scopeName(d.before)} → ${scopeName(d.after)}`
        : d.kind === 'replace' ? `배정 사용자 ${Array.isArray(d.before) ? d.before.length : 0}명 → ${Array.isArray(d.after) ? d.after.length : 0}명`
        : d.kind === 'unassign' ? '사용자 1명 배정 해제' : '';
      return [d.phone, what, viaName(d.via)].filter(Boolean).join(' · ');
    }
    case 'unsubscribe_deleted':
      return [
        `${Number(d.count || 0).toLocaleString()}건 삭제`,
        Array.isArray(d.phonesMasked) && d.phonesMasked.length > 0 && d.phonesMasked.join(', ') + (d.count > d.phonesMasked.length ? ' 외' : ''),
        viaName(d.via),
      ].filter(Boolean).join(' · ');
    case 'address_book_deleted':
      return [`주소록 「${d.groupName || ''}」`, `${Number(d.count || 0).toLocaleString()}건 ${d.partial ? '개별 삭제' : '삭제'}`].join(' · ');
    // ★ 2026-10-21 실사 준비 S4 — 명의 확인 보류 건의 처리 결과 · 소명 · 확인 근거
    case 'deposit_hold_resolved':
      return [
        d.depositorName && `입금자 ${d.depositorName}`,
        d.resolution === 'approved' ? '승인' : d.resolution === 'rejected' ? '반려' : d.resolution,
        d.heldReason && `보류 사유: ${d.heldReason}`,
        d.explanationNote ? `소명: ${d.explanationNote}` : '소명 없음',
        d.confirmBasis && `확인 근거: ${d.confirmBasis}`,
        d.adminNote && `메모: ${d.adminNote}`,
      ].filter(Boolean).join(' · ');
    // ★ 2026-08-30 승인 링크 보안 보강
    case 'charge_link_approved':
      return [d.companyName, d.amount != null && `${Number(d.amount).toLocaleString()}원`, d.phone && `승인 번호 ${d.phone}`]
        .filter(Boolean).join(' · ');
    case 'agency_link_approved':
    case 'agency_link_spam_override':
      return [d.label, d.phone && `승인 번호 ${d.phone}`].filter(Boolean).join(' · ');
    case 'agency_link_cancel':
    case 'agency_link_reschedule':
    case 'agency_link_spell':
      return [d.label, d.phone && `링크 번호 ${d.phone}`].filter(Boolean).join(' · ');
    case 'sync_key_regenerate':
      return d.apiKeyTail ? `새 키 끝자리 ${d.apiKeyTail}` : '';
    default: {
      const parts = Object.entries(d)
        .filter(([, v]) => v != null && v !== '' && typeof v !== 'object')
        .slice(0, 5)
        .map(([k, v]) => `${DETAIL_KEY_LABEL[k] || k}: ${typeof v === 'boolean' ? yn(v) : REASON_LABEL[String(v)] || String(v)}`);
      return parts.join(' · ');
    }
  }
}
