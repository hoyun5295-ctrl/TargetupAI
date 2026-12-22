/**
 * Target-UP 데이터 정규화 유틸리티
 * 
 * 다양한 고객사 DB의 값을 Target-UP 표준값으로 변환
 * 모든 정규화 로직을 한 곳에서 관리
 * 
 * 사용처: customers.ts, ai.ts, upload.ts, sync agent 등
 */

import { getFieldByKey } from './standard-field-map';
import { KNOWN_TLDS } from './tld-list';
import { UserFacingError } from './http-error';   // ★ C105 H4 숫자 입력 거절 = 사용자 조건 오류(400)

// ============================================================
// 성별 정규화
// 표준값: 'M' (남성), 'F' (여성)
// ============================================================
const GENDER_MAP: Record<string, string> = {
  // 남성 변형
  'm': 'M', 'M': 'M',
  '남': 'M', '남자': 'M', '남성': 'M',
  'male': 'M', 'Male': 'M', 'MALE': 'M',
  '1': 'M', 'man': 'M', 'Man': 'M', 'MAN': 'M',
  // 여성 변형
  'f': 'F', 'F': 'F',
  '여': 'F', '여자': 'F', '여성': 'F',
  'female': 'F', 'Female': 'F', 'FEMALE': 'F',
  '2': 'F', 'woman': 'F', 'Woman': 'F', 'WOMAN': 'F',
};

export function normalizeGender(value: any): string | null {
  if (value == null || value === '') return null;
  const v = String(value).trim();
  return GENDER_MAP[v] || null;
}

/** 필터용: 표준값 → DB에 존재할 수 있는 모든 변형값 배열 */
export function getGenderVariants(standardValue: string): string[] {
  if (standardValue === 'M') return ['M', 'm', '남', '남자', '남성', 'male', 'Male', 'MALE', '1', 'man', 'Man', 'MAN'];
  if (standardValue === 'F') return ['F', 'f', '여', '여자', '여성', 'female', 'Female', 'FEMALE', '2', 'woman', 'Woman', 'WOMAN'];
  return [standardValue];
}

// ============================================================
// uuid 형식 판정
// ★ 2026-07-02: Express '/:id' 라우트가 '/overview' 같은 정적 경로를
//   가로채 PG uuid 캐스트 오류를 내던 결함 차단용. 라우트 가드에서 사용.
// ============================================================
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: any): boolean {
  return typeof value === 'string' && UUID_RE.test(value);
}

// ============================================================
// 등급 정규화
// 표준값: 'VVIP', 'VIP', 'GOLD', 'SILVER', 'BRONZE', 'NORMAL'
// ============================================================
const GRADE_MAP: Record<string, string> = {
  // VVIP
  'VVIP': 'VVIP', 'vvip': 'VVIP', 'Vvip': 'VVIP',
  'VVIP고객': 'VVIP', 'VVIP회원': 'VVIP', 'VV': 'VVIP',
  // VIP
  'VIP': 'VIP', 'vip': 'VIP', 'Vip': 'VIP',
  'VIP고객': 'VIP', 'VIP회원': 'VIP', 'V': 'VIP',
  'vip고객': 'VIP', 'VIP등급': 'VIP',
  // GOLD
  'GOLD': 'GOLD', 'gold': 'GOLD', 'Gold': 'GOLD',
  '골드': 'GOLD', '골드회원': 'GOLD', 'Gold회원': 'GOLD',
  'G': 'GOLD', 'GOLD등급': 'GOLD',
  // SILVER
  'SILVER': 'SILVER', 'silver': 'SILVER', 'Silver': 'SILVER',
  '실버': 'SILVER', '실버회원': 'SILVER', 'Silver회원': 'SILVER',
  'S': 'SILVER', 'SILVER등급': 'SILVER',
  // BRONZE
  'BRONZE': 'BRONZE', 'bronze': 'BRONZE', 'Bronze': 'BRONZE',
  '브론즈': 'BRONZE', '브론즈회원': 'BRONZE', 'Bronze회원': 'BRONZE',
  'B': 'BRONZE', 'BRONZE등급': 'BRONZE',
  // NORMAL
  'NORMAL': 'NORMAL', 'normal': 'NORMAL', 'Normal': 'NORMAL',
  '일반': 'NORMAL', '일반회원': 'NORMAL', '일반고객': 'NORMAL',
  'REGULAR': 'NORMAL', 'regular': 'NORMAL', 'Regular': 'NORMAL',
  'STANDARD': 'NORMAL', 'standard': 'NORMAL',
  '기본': 'NORMAL', '기본회원': 'NORMAL', 'N': 'NORMAL',
};

export function normalizeGrade(value: any): string | null {
  if (value == null || value === '') return null;
  const v = String(value).trim();
  return GRADE_MAP[v] || v.toUpperCase(); // 매핑 없으면 대문자로 반환 (새로운 등급 허용)
}

/** 필터용: 표준값 → DB에 존재할 수 있는 모든 변형값 배열 */
export function getGradeVariants(standardValue: string): string[] {
  const variants: string[] = [];
  for (const [key, val] of Object.entries(GRADE_MAP)) {
    if (val === standardValue) variants.push(key);
  }
  return variants.length > 0 ? variants : [standardValue];
}

// ============================================================
// 지역 정규화
// 표준값: 서울, 부산, 대구, 인천, 광주, 대전, 울산, 세종,
//        경기, 강원, 충북, 충남, 전북, 전남, 경북, 경남, 제주
// ============================================================
const REGION_MAP: Record<string, string> = {
  // 서울
  '서울': '서울', '서울시': '서울', '서울특별시': '서울', 'Seoul': '서울', 'seoul': '서울', 'SEOUL': '서울',
  // 부산
  '부산': '부산', '부산시': '부산', '부산광역시': '부산', 'Busan': '부산', 'busan': '부산', 'BUSAN': '부산',
  // 대구
  '대구': '대구', '대구시': '대구', '대구광역시': '대구', 'Daegu': '대구', 'daegu': '대구', 'DAEGU': '대구',
  // 인천
  '인천': '인천', '인천시': '인천', '인천광역시': '인천', 'Incheon': '인천', 'incheon': '인천', 'INCHEON': '인천',
  // 광주
  '광주': '광주', '광주시': '광주', '광주광역시': '광주', 'Gwangju': '광주', 'gwangju': '광주', 'GWANGJU': '광주',
  // 대전
  '대전': '대전', '대전시': '대전', '대전광역시': '대전', 'Daejeon': '대전', 'daejeon': '대전', 'DAEJEON': '대전',
  // 울산
  '울산': '울산', '울산시': '울산', '울산광역시': '울산', 'Ulsan': '울산', 'ulsan': '울산', 'ULSAN': '울산',
  // 세종
  '세종': '세종', '세종시': '세종', '세종특별자치시': '세종', 'Sejong': '세종', 'sejong': '세종', 'SEJONG': '세종',
  // 경기
  '경기': '경기', '경기도': '경기', 'Gyeonggi': '경기', 'gyeonggi': '경기', 'GYEONGGI': '경기',
  // 강원
  '강원': '강원', '강원도': '강원', '강원특별자치도': '강원', 'Gangwon': '강원', 'gangwon': '강원', 'GANGWON': '강원',
  // 충북
  '충북': '충북', '충청북도': '충북', '충북도': '충북', 'Chungbuk': '충북', 'chungbuk': '충북', 'CHUNGBUK': '충북',
  // 충남
  '충남': '충남', '충청남도': '충남', '충남도': '충남', 'Chungnam': '충남', 'chungnam': '충남', 'CHUNGNAM': '충남',
  // 전북
  '전북': '전북', '전라북도': '전북', '전북도': '전북', '전북특별자치도': '전북', 'Jeonbuk': '전북', 'jeonbuk': '전북', 'JEONBUK': '전북',
  // 전남
  '전남': '전남', '전라남도': '전남', '전남도': '전남', 'Jeonnam': '전남', 'jeonnam': '전남', 'JEONNAM': '전남',
  // 경북
  '경북': '경북', '경상북도': '경북', '경북도': '경북', 'Gyeongbuk': '경북', 'gyeongbuk': '경북', 'GYEONGBUK': '경북',
  // 경남
  '경남': '경남', '경상남도': '경남', '경남도': '경남', 'Gyeongnam': '경남', 'gyeongnam': '경남', 'GYEONGNAM': '경남',
  // 제주
  '제주': '제주', '제주도': '제주', '제주시': '제주', '제주특별자치도': '제주', 'Jeju': '제주', 'jeju': '제주', 'JEJU': '제주',
};

export function normalizeRegion(value: any): string | null {
  if (value == null || value === '') return null;
  const v = String(value).trim();
  return REGION_MAP[v] || v; // 매핑 없으면 원본 반환 (해외 주소 등)
}

/** 필터용: 표준값 → DB에 존재할 수 있는 모든 변형값 배열 */
export function getRegionVariants(standardValue: string): string[] {
  const variants: string[] = [];
  for (const [key, val] of Object.entries(REGION_MAP)) {
    if (val === standardValue) variants.push(key);
  }
  return variants.length > 0 ? variants : [standardValue];
}

// ============================================================
// 수신동의 정규화
// 표준값: true / false
// ============================================================
const SMS_OPT_IN_TRUE = new Set([
  'true', 'Y', 'y', 'yes', 'YES', 'Yes',
  '동의', '수신동의', '수신 동의', '동의함', '수신동의함',
  '1', 'O', 'o', 'T', 't',
]);
const SMS_OPT_IN_FALSE = new Set([
  'false', 'N', 'n', 'no', 'NO', 'No',
  '거부', '수신거부', '수신 거부',
  '비동의', '불동의', '미동의', '동의안함', '동의 안함', '비동의함',
  '거절', '수신거절', '수신 거절',
  '해지', '탈퇴', '철회',
  '0', 'X', 'x', 'F', 'f',
]);

export function normalizeSmsOptIn(value: any): boolean | null {
  if (value == null || value === '') return null;
  if (typeof value === 'boolean') return value;
  const v = String(value).trim();
  if (SMS_OPT_IN_TRUE.has(v)) return true;
  if (SMS_OPT_IN_FALSE.has(v)) return false;
  return null;
}

/**
 * ★ 2026-10-04 수신동의 칸에 값은 있는데 알아볼 수 없는가('수신안함'·'미수신'·'FALSE' 처럼 낱말표 밖).
 * 「값이 없다」(null · 빈 칸)와 갈라야 한다 — 없는 값은 신규 기본 동의 규칙을 타지만, 못 알아본 값을 같은 null 로 접으면
 * 거부 표기가 동의로 들어간다(2026-10-04 싱크·자사몰 전수점검 S15 · 결정 ②: 신규 고객은 미동의).
 * ⛔ 에이전트 `sync-agent/src/normalize/index.ts` 가 같은 규칙으로 표시(sms_opt_in_unknown)를 실어 보낸다.
 */
export function isUnrecognizedSmsOptIn(value: any): boolean {
  if (value == null || typeof value === 'boolean') return false;
  if (String(value).trim() === '') return false;
  return normalizeSmsOptIn(value) === null;
}

// ============================================================
// 결혼 여부 정규화
// 표준값: true (기혼) / false (미혼)
// ============================================================
const MARRIED_TRUE = new Set(['true', 'Y', 'y', '기혼', 'married', 'Married', 'MARRIED', '1']);
const MARRIED_FALSE = new Set(['false', 'N', 'n', '미혼', 'single', 'Single', 'SINGLE', '0', '비혼']);

export function normalizeMarried(value: any): boolean | null {
  if (value == null || value === '') return null;
  if (typeof value === 'boolean') return value;
  const v = String(value).trim();
  if (MARRIED_TRUE.has(v)) return true;
  if (MARRIED_FALSE.has(v)) return false;
  return null;
}

// ============================================================
// 전화번호 정규화
// 표준값: '01012345678' (숫자만, 하이픈 없이)
// ============================================================
export function normalizePhone(value: any): string | null {
  if (value == null || value === '') return null;
  let v = String(value).trim();
  // 특수문자 제거
  v = v.replace(/[\s\-\(\)\+\.]/g, '');
  // 국가코드 82 → 0. '+'는 바로 위에서 지웠으므로 '+82…'와 '82…'가 여기서 같은 문자열이다(★2026-09-13(3) 도달하지 않던 +82 분기 제거)
  if (v.startsWith('82')) v = '0' + v.slice(2);
  // 숫자만 남기기
  v = v.replace(/\D/g, '');
  // ★ D137 D5: Excel 숫자 저장 등으로 앞 0 빠짐 보정 — 휴대폰 + 서울/지방 지역번호 + 070/050X 전수
  //   프론트 formatDate.ts `normalizePhoneKr` 과 완전 동일 regex (미러)
  // ★ D142 (2026-04-28): regex 정밀화. 옛 `\d{6,10}` 너무 관대 → "1800-8125"(8자리 대표번호)의
  //   "18"이 휴대폰 prefix `1[016789]`에 매치되어 "018008125"로 0 추가되던 PDF 0428 #2 사고.
  //   prefix별 정확한 자릿수 강제 (휴대폰=9~10자리/안심번호=10~11자리/지역번호=8~10자리/070=10자리)
  //   8자리 1XXX 대표번호(1588/1644/1670/1800/1899 등)는 어떤 prefix에도 매치 안 되어 안전.
  if (!v.startsWith('0') && (
    /^2\d{7,8}$/.test(v) ||           // 02 서울 (총 9~10자리, 0 빠짐 = 8~9자리)
    /^1[016789]\d{7,8}$/.test(v) ||   // 휴대폰 010~019 (총 10~11자리, 0 빠짐 = 9~10자리)
    /^3[1-3]\d{7,8}$/.test(v) ||      // 경기/인천/강원
    /^4[1-4]\d{7,8}$/.test(v) ||      // 충남/대전/충북/세종
    /^5[1-5]\d{7,8}$/.test(v) ||      // 부산/울산/대구/경북/경남
    /^50[2-9]\d{6,7}$/.test(v) ||     // 050X 안심번호 (총 11~12자리, 0 빠짐 = 10~11자리)
    /^6[1-4]\d{7,8}$/.test(v) ||      // 전남/광주/전북/제주
    /^70\d{8}$/.test(v)               // 070 (총 11자리, 0 빠짐 = 10자리)
  )) {
    v = '0' + v;
  }
  // 유효성 검사: 한국 휴대폰 번호만 허용
  if (!isValidKoreanPhone(v)) return null;
  return v;
}

/**
 * 한국 전화번호 유효성 검증
 * - 010: 11자리 (010XXXXXXXX)
 * - 011/016/017/018/019: 10~11자리 (구번호 허용)
 * - 050x: 안심번호 (0502, 0503, 0504, 0505, 0506, 0507, 0508) → 11~12자리
 * - 01/050x 외 → false
 */
export function isValidKoreanPhone(phone: string): boolean {
  if (!phone) return false;
  const cleaned = phone.replace(/\D/g, '');
  // 010 → 반드시 11자리
  if (cleaned.startsWith('010')) return cleaned.length === 11;
  // 011, 016, 017, 018, 019 → 10~11자리 (구번호)
  if (/^01[16789]/.test(cleaned)) return cleaned.length >= 10 && cleaned.length <= 11;
  // 050x 안심번호 (0502~0508) → 11~12자리
  if (/^050[2-8]/.test(cleaned)) return cleaned.length >= 11 && cleaned.length <= 12;
  // 그 외 → 무효
  return false;
}

/**
 * 한국 유선 전화번호 유효성 검증
 * - 02: 서울 (9~10자리: 02XXXXXXX 또는 02XXXXXXXX)
 * - 031~055: 지역번호 (10~11자리)
 * - 070: 인터넷전화 (11자리)
 * - 080: 수신자부담 (11자리)
 * - 1588/1544/1577 등: 대표번호 (8자리)
 */
export function isValidKoreanLandline(phone: string): boolean {
  if (!phone) return false;
  const cleaned = phone.replace(/\D/g, '');
  // ★ D102: 범위 제한 없이 — 0으로 시작 + 휴대폰(01X) 아닌 7자리 이상이면 유선번호로 인정
  if (cleaned.startsWith('0') && !/^01[016789]/.test(cleaned) && cleaned.length >= 7) return true;
  // 1588, 1544, 1577 등 대표번호 → 8자리
  if (/^1[0-9]{3}/.test(cleaned) && cleaned.length === 8) return true;
  return false;
}

/**
 * 전화번호 표시용 하이픈 포맷 (2026-06-13 — frontend formatDate.ts formatPhoneNumber 미러)
 * - 엑셀/CSV 내보내기에서 앞 0 소실(숫자 인식)을 막고 화면 표기와 통일.
 * - 알 수 없는 길이는 원본 그대로 반환 (값 훼손 금지).
 */
export function formatPhoneDisplay(value: any): string {
  if (value == null || value === '') return '';
  const digits = String(value).replace(/\D/g, '');
  if (/^01\d{9}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;   // 11자리 휴대폰
  if (/^01\d{8}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;    // 10자리 휴대폰(011 등)
  if (/^02\d{8}$/.test(digits)) return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;    // 서울 10자리
  if (/^02\d{7}$/.test(digits)) return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;    // 서울 9자리
  if (/^0\d{9}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;     // 지역 10자리
  if (/^0\d{10}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;    // 지역 11자리
  return String(value);
}

/**
 * 매장전화번호 정규화 (유선번호 + 휴대폰 모두 허용)
 * - 유선번호: 02, 031~055, 070, 080, 1588 등
 * - 휴대폰: 010, 011~019
 * - 하이픈 포함 형태로 반환
 */
/**
 * ★ 2026-06-23: 080 수신거부번호 입력 정규화.
 *   빈 문자열·공백만·null/undefined = 삭제 의도 → null 반환. 그 외 trim한 값 반환.
 *   회사 설정 저장 시 user 오버라이드(users.opt_out_080_number) 삭제가 반영되도록 사용.
 */
export function normalizeOpt080Input(raw: any): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  return s === '' ? null : s;
}

/**
 * ★ 2026-12-22 C201 ④ — 080 읽는 순서 한 벌(계정 → 회사 opt_out_080_number → 회사 reject_number · 발송이 붙이는 번호 = messageUtils getOpt080Number 와 같다).
 *   옛: 화면 · 문안 · 수신거부 매칭이 저마다 다른 순서 · 다른 칸으로 읽어, 회사 두 칸이 다르면 발송과 다른 번호가 보였다. 새로 읽는 자리도 이 조각만 쓴다.
 */
export function opt080CompanySql(companyAlias = ''): string {
  const c = companyAlias ? `${companyAlias}.` : '';
  return `COALESCE(NULLIF(${c}opt_out_080_number, ''), ${c}reject_number)`;
}
export function opt080AppliedSql(userAlias: string, companyAlias: string): string {
  return `COALESCE(NULLIF(${userAlias}.opt_out_080_number, ''), ${opt080CompanySql(companyAlias)})`;
}
/** ★ 2026-12-22 C201 ④ — 080 이 없어 광고를 못 보낼 때의 안내 한 벌(고객사 화면에는 넣는 칸이 없다 · 화면 쪽 같은 글 = frontend constants/opt080.ts) */
export const OPT080_REQUIRED_TEXT = '광고 문자에는 무료수신거부 번호(080)가 필요해요. 번호 등록은 한줄로 담당자에게 요청해 주세요.';

// ★ 2026-09-20 `utils/billing-080.ts`에서 옮겨 왔다(본문 무변경 · 그쪽은 여기 것을 다시 내보낸다).
//   소비처 = 080 청구(billing-080·routes/billing) + 브랜드메시지 조립기(수신거부 번호 하이픈 형식).
export function normalize080Number(v: any): string {
  return String(v ?? '').replace(/\D/g, '');
}

/** 표시용 080-XXX-XXXX (10자리 기준, 그 외 길이는 원문 유지) */
export function format080Number(digits: string): string {
  const d = normalize080Number(digits);
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  return d;
}

export function normalizeStorePhone(value: any): string | null {
  if (value == null || value === '') return null;
  let v = String(value).trim();
  // 특수문자 제거
  v = v.replace(/[\s\(\)\+\.]/g, '');
  // 하이픈만 남긴 원본 보관 (포맷팅 복원용)
  const withHyphens = v;
  // 숫자만 추출
  const digits = v.replace(/\D/g, '');
  if (!digits || digits.length < 7) return null;

  // 앞 0 빠짐 보정 (Excel 숫자 저장)
  let cleaned = digits;
  if (!cleaned.startsWith('0') && /^[2-9]/.test(cleaned)) {
    cleaned = '0' + cleaned;
  }

  // 휴대폰이면 normalizePhone 위임
  if (/^01[016789]/.test(cleaned)) {
    return normalizePhone(value);
  }

  // 유선번호 유효성
  if (isValidKoreanLandline(cleaned)) {
    // 하이픈 포함 원본이 있으면 사용, 없으면 숫자만 반환
    if (withHyphens.includes('-')) return withHyphens;
    return cleaned;
  }

  // 대표번호 (1588 등)
  if (/^1[0-9]{3}/.test(cleaned) && cleaned.length === 8) {
    return cleaned;
  }

  return null;
}

// ============================================================
// 나이 정규화
// 표준값: 정수 (만 나이)
// birth_date 또는 birth_year에서 계산 가능
// ============================================================
export function normalizeAge(value: any): number | null {
  if (value == null || value === '') return null;
  const num = Number(value);
  if (isNaN(num) || num < 0 || num > 150) return null;
  return Math.floor(num);
}

export function ageFromBirthYear(birthYear: number): number {
  const currentYear = new Date().getFullYear();
  return currentYear - birthYear;
}

export function ageFromBirthDate(birthDate: string | Date): number | null {
  try {
    const bd = new Date(birthDate);
    if (isNaN(bd.getTime())) return null;
    const now = new Date();
    let age = now.getFullYear() - bd.getFullYear();
    const monthDiff = now.getMonth() - bd.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < bd.getDate())) {
      age--;
    }
    return age >= 0 && age <= 150 ? age : null;
  } catch {
    return null;
  }
}

// ============================================================
// 금액 정규화
// 표준값: number (소수점 2자리)
// ============================================================
export function normalizeAmount(value: any): number | null {
  if (value == null || value === '') return null;
  // 통화 기호, 쉼표 제거
  const cleaned = String(value).replace(/[₩$,\s원]/g, '');
  const num = Number(cleaned);
  if (isNaN(num)) return null;
  return Math.round(num * 100) / 100;
}

// ============================================================
// 날짜 정규화
// 표준값: 'YYYY-MM-DD' (ISO 형식)
// ============================================================

/**
 * ★ 2026-08-14: 조립된 (연·월·일)의 **달력 실재까지** 검사하는 normalizeDate의 단일 출구.
 *
 * 이전 구조는 분기마다 범위 검사를 복붙했고, 7개 분기 중 한국식·YYMMDD **둘만** 검사가 있었다.
 * 나머지(ISO 접두·YYYYMMDD·`/`·`.`·미국식)는 무검사라 8자리 쓰레기값 `20144850`이
 * `2014-48-50`으로 통과했고, PostgreSQL이 `date/time field value out of range`로
 * 그 행을 거절했다(2026-08-14 아난티 전량 동기화 — 13행 유실).
 *
 * 새 형식을 추가해도 이 함수를 지나면 검사를 빠뜨릴 수 없다. 개별 분기에 검사를 되살리지 말 것.
 * 범위(1~12월·1~31일)만이 아니라 2월 30일·4월 31일 같은 값도 PG가 거절하므로 왕복 대조로 판정한다.
 */
function toValidDate(y: unknown, m: unknown, d: unknown): string | null {
  const yyyy = Number(y);
  const mm = Number(m);
  const dd = Number(d);
  if (!Number.isInteger(yyyy) || !Number.isInteger(mm) || !Number.isInteger(dd)) return null;
  if (yyyy < 1900 || yyyy > 2099) return null;
  const probe = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (
    probe.getUTCFullYear() !== yyyy ||
    probe.getUTCMonth() !== mm - 1 ||
    probe.getUTCDate() !== dd
  ) return null;
  return `${String(yyyy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/**
 * ★ 2026-08-14: 문자열에서 (연, 월, 일) 후보를 추출하는 단일 파서.
 * normalizeDate의 문자열 분기와 salvageBirthParts가 공유한다 — 형식 추가는 여기 한 곳에만.
 */
function extractDateParts(v: string): { y: number; m: number; d: number } | null {
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return { y: +iso[1], m: +iso[2], d: +iso[3] };
  const compact = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) return { y: +compact[1], m: +compact[2], d: +compact[3] };
  const slash = v.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (slash) return { y: +slash[1], m: +slash[2], d: +slash[3] };
  // ★ D83: YYYY.MM.DD + 한국식 "2025. 12. 17." "2025. 1. 3." (공백+점 조합)
  const ko = v.replace(/\.$/, '').match(/^(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})$/);
  if (ko) return { y: +ko[1], m: +ko[2], d: +ko[3] };
  // ★ D79: YYMMDD 6자리 (250103 → 2025-01-03)
  const short = v.match(/^(\d{2})(\d{2})(\d{2})$/);
  if (short) {
    const yy = parseInt(short[1], 10);
    return { y: yy <= 50 ? 2000 + yy : 1900 + yy, m: +short[2], d: +short[3] };
  }
  // MM/DD/YYYY (미국식)
  const us = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (us) return { y: +us[3], m: +us[1], d: +us[2] };
  return null;
}

/**
 * ★ 2026-08-14: 생일 구제 — 양력 달력에 없지만 버리면 안 되는 값의 연도·월-일 회수.
 *
 * 이새 실측(sync_logs.failures): `1967-02-29` 같은 비윤년 2/29가 반복 거절됐다.
 * 이건 쓰레기가 아니라 **음력 생일**이다(음력엔 2/29·2/30이 실재). date 컬럼에는 못 넣지만
 * 생일 마케팅은 birth_year·birth_month_day면 동작하므로, 월 1~12·일 1~31 범위가 맞으면
 * 연도와 월-일을 살린다. `1900-19-65`(월 19) 같은 진짜 쓰레기는 범위에서 걸려 null.
 *
 * 호출 규약: normalizeDate가 null을 준 뒤에만 부른다(성공 값은 normalizeDate가 정답).
 */
export function salvageBirthParts(value: any): { year: number; monthDay: string } | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) return null; // Date 객체는 달력 유효값만 담는다 — 구제 대상 아님
  const parts = extractDateParts(String(value).trim());
  if (!parts) return null;
  const { y, m, d } = parts;
  if (y < 1900 || y > 2099) return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { year: y, monthDay: `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
}

export function normalizeDate(value: any): string | null {
  if (value == null || value === '') return null;

  // Date 객체 직접 처리 (XLSX cellDates: true)
  // ★ D99: UTC 기준 Math.ceil(올림)으로 가장 가까운 자정으로 올림
  // XLSX cellDates:true → 엑셀 시리얼을 Date 변환 시 부동소수점 오차로 14:59:08 UTC 같은 값 생성
  // 예: 엑셀 3/1/95 → Date("1995-02-28T14:59:08.000Z") → 어떤 TZ든 getDate()=28 → 하루 전
  // 해결: UTC ms를 dayMs로 올림(ceil) → 정확한 자정 UTC → getUTCFullYear/Month/Date
  // D98 로컬TZ 방식 실패 원인: 14:59 UTC + KST 9h = 23:59 → 여전히 28일 (다음날로 안 넘어감)
  if (value instanceof Date && !isNaN(value.getTime())) {
    const dayMs = 86400000;
    const ceiled = new Date(Math.ceil(value.getTime() / dayMs) * dayMs);
    const yyyy = ceiled.getUTCFullYear();
    if (yyyy >= 1900 && yyyy <= 2099) {
      const mm = String(ceiled.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(ceiled.getUTCDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    }
    return null;
  }

  // 엑셀 시리얼넘버 (숫자형 또는 정수형 문자열 — 1~73050 범위)
  // ★ D92: UTC 기반 연산으로 타임존 무관하게 정확한 날짜 변환
  const numVal = typeof value === 'number' ? value : Number(value);
  if (!isNaN(numVal) && Number.isInteger(numVal) && numVal >= 1 && numVal <= 73050) {
    const excelEpochMs = Date.UTC(1899, 11, 30);
    const converted = new Date(excelEpochMs + numVal * 86400000);
    const yyyy = converted.getUTCFullYear();
    if (yyyy >= 1900 && yyyy <= 2099) {
      const mm = String(converted.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(converted.getUTCDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    }
  }

  const v = String(value).trim();

  // 형식별 조립은 extractDateParts 한 곳, 달력 검증은 toValidDate 한 곳 — 분기에 검사를 되살리지 말 것.
  const parts = extractDateParts(v);
  if (parts) return toValidDate(parts.y, parts.m, parts.d);

  // Date 파싱 시도 (엔진이 실제 달력으로 파싱한 결과라 추가 검사 불요)
  try {
    const d = new Date(v);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  } catch {}

  return null;
}

/**
 * ★ D95: 커스텀 필드 값 정규화 — upload.ts / sync.ts에서 호출
 * Date 객체 또는 JS Date.toString() 문자열이면 normalizeDate로 YYYY-MM-DD 변환.
 * 일반 문자열(건성, 매트 등)은 그대로 반환. YYMMDD 6자리 같은 모호한 값은 건드리지 않음.
 */
export function normalizeCustomFieldValue(val: any): string {
  if (val == null || val === '') return '';
  // Date 객체 → normalizeDate
  if (val instanceof Date) {
    return normalizeDate(val) || String(val);
  }
  // JS Date.toString() 형식: "Wed Jan 01 2025 23:59:08 GMT+0900 (...)"
  if (typeof val === 'string' && /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s\w{3}\s\d{2}\s\d{4}/.test(val)) {
    return normalizeDate(val) || val;
  }
  // ISO 타임스탬프 문자열: "2025-01-01T14:59:08.000Z"
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(val)) {
    return normalizeDate(val) || val;
  }
  return String(val);
}

// ============================================================
// 일괄 정규화 (동기화/업로드 시 레코드 한 건 통째로 변환)
// ============================================================
export interface NormalizedCustomer {
  phone: string | null;
  name: string | null;
  gender: string | null;
  birth_date: string | null;
  age: number | null;
  email: string | null;
  grade: string | null;
  region: string | null;
  points: number | null;
  total_purchase_amount: number | null;
  recent_purchase_date: string | null;
  sms_opt_in: boolean | null;
  is_married: boolean | null;
  [key: string]: any; // custom_fields 등 추가 필드
}

export function normalizeCustomerRecord(raw: Record<string, any>): NormalizedCustomer {
  return {
    phone: normalizePhone(raw.phone || raw.mobile || raw.phone_number || raw.tel || raw.cell_phone),
    name: raw.name ? String(raw.name).trim() : null,
    gender: normalizeGender(raw.gender || raw.sex || raw.성별),
    birth_date: normalizeDate(raw.birth_date || raw.birthday || raw.birthdate || raw.생년월일),
    age: normalizeAge(raw.age || raw.나이),
    email: raw.email ? String(raw.email).trim().toLowerCase() : null,
    grade: (raw.grade || raw.등급 || raw.membership || raw.level || raw.회원등급) ? String(raw.grade || raw.등급 || raw.membership || raw.level || raw.회원등급).trim() : null,
    region: normalizeRegion(raw.region || raw.지역 || raw.area || raw.city || raw.도시),
    points: raw.points != null ? Number(raw.points) || null : null,
    total_purchase_amount: normalizeAmount(raw.total_purchase_amount || raw.총구매금액 || raw.total_spent),
    recent_purchase_date: normalizeDate(raw.recent_purchase_date || raw.최근구매일 || raw.last_purchase),
    sms_opt_in: normalizeSmsOptIn(raw.sms_opt_in ?? raw.수신동의 ?? raw.opt_in ?? raw.marketing_agree),
    is_married: normalizeMarried(raw.is_married || raw.결혼여부 || raw.married),
  };
}

// ============================================================
// 표준값 상수 (프론트엔드/AI에서 참조)
// ============================================================
export const STANDARD_VALUES = {
  gender: ['M', 'F'],
  grade: ['VVIP', 'VIP', 'GOLD', 'SILVER', 'BRONZE', 'NORMAL'],
  region: ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'],
  sms_opt_in: [true, false],
  is_married: [true, false],
} as const;

// ============================================================
// 필터 헬퍼: DB에 어떤 형식으로 저장되어 있든 잡아내는 SQL 조건 생성
// ============================================================
export function buildGenderFilter(value: string, paramIndex: number): { sql: string; params: any[]; nextIndex: number } {
  const variants = getGenderVariants(value);
  return {
    sql: ` AND gender = ANY($${paramIndex}::text[])`,
    params: [variants],
    nextIndex: paramIndex + 1,
  };
}

export function buildRegionFilter(value: string, paramIndex: number): { sql: string; params: any[]; nextIndex: number } {
  const variants = getRegionVariants(value);
  return {
    sql: ` AND region = ANY($${paramIndex}::text[])`,
    params: [variants],
    nextIndex: paramIndex + 1,
  };
}

export function buildGradeFilter(value: string | string[], paramIndex: number): { sql: string; params: any[]; nextIndex: number } {
  if (Array.isArray(value)) {
    const allVariants = value.flatMap(v => getGradeVariants(v));
    return {
      sql: ` AND grade = ANY($${paramIndex}::text[])`,
      params: [allVariants],
      nextIndex: paramIndex + 1,
    };
  }
  const variants = getGradeVariants(value);
  return {
    sql: ` AND grade = ANY($${paramIndex}::text[])`,
    params: [variants],
    nextIndex: paramIndex + 1,
  };
}

// ============================================================
// 이메일 정규화
// 표준값: 소문자 trim
// ============================================================
export function normalizeEmail(value: any): string | null {
  if (value == null || value === '') return null;
  return String(value).trim().toLowerCase();
}

// ============================================================
// 한국어 날짜 표시 — ★ 2026-07-02 (Harold 신고: 쿠폰 마감이 "2026-07-30T03:00:00.000Z까지"로 노출)
// ISO/날짜 문자열 → KST 기준 "YYYY. M. D" (+자정/23:59가 아니면 " HH:mm"). 파싱 불가 = 원문 그대로(손입력 보존).
// 소비처: 이메일 쿠폰 렌더러 (DM은 기존 formatKoreanDate 표시 형식 유지)
// ============================================================
export function formatKoreanDateTimeDisplay(value: any): string {
  const s = String(value ?? '').trim();
  if (!s) return '';
  // 날짜만(YYYY-MM-DD) = 시간대 해석 없이 그대로 (UTC 자정 파싱으로 하루 밀리는 함정 회피)
  const dateOnly = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    return `${Number(dateOnly[1])}. ${Number(dateOnly[2])}. ${Number(dateOnly[3])}`;
  }
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  const parts = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const hh = get('hour');
  const mm = get('minute');
  const datePart = `${get('year')}. ${Number(get('month'))}. ${Number(get('day'))}`;
  if (((hh === '00' || hh === '24') && mm === '00') || (hh === '23' && mm === '59')) return datePart;
  return `${datePart} ${hh}:${mm}`;
}

// ============================================================
// 엑셀 날짜 셀 → 벽시계 글자 — ★ 2026-09-13(3) (대행발송 명단·요청서)
// 입력 = 엑셀 일련번호를 달력 산술로 푼 조각(SheetJS `SSF.parse_date_code` 결과 · 시간대를 거치지 않는다).
// ⛔ Date 객체로 받지 않는다. xlsx 0.18.5 `cellDates:true`는 서버 시간대(KST)에서 52초 이른 Date를 만든다
//   (0913 실측: 14:30 셀 → 14:29:08, 날짜만 셀 → 전날 23:59:08). UTC에서는 정확해 시간대마다 결과가 갈린다.
// 규칙: 날짜만 = "YYYY-MM-DD" · 날짜+시각 = "YYYY-MM-DD HH:mm" · 시각만(일련번호 1 미만) = "HH:mm" · 초가 있으면 ":ss"를 붙인다.
// 소비처: agency-send-form.ts(명단 값 · 요청서 보낼 시각)
// ============================================================
export function formatSheetDateCode(code: { D: number; y: number; m: number; d: number; H: number; M: number; S: number }): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const time = `${p(code.H)}:${p(code.M)}${code.S ? `:${p(code.S)}` : ''}`;
  if (code.D === 0) return time;
  const date = `${code.y}-${p(code.m)}-${p(code.d)}`;
  return code.H === 0 && code.M === 0 && code.S === 0 ? date : `${date} ${time}`;
}

// ============================================================
// 웹 URL 정규화 — ★ 2026-07-02 (Harold 신고: www.poppon.co.kr 이메일 링크 이동 안 됨)
// 스킴 없는 도메인형(www.x.y / a.b/path)에 https:// 부착.
// 기존 스킴(http/https/mailto/tel)·앵커(#)·상대경로(/)·개인화 변수({{)는 그대로 보존.
// 소비처: 이메일 섹션 렌더러 · 이메일 클릭 추적 래핑 · DM safeUrl (전수 통합 — 인라인 스킴 검사 대체)
// ============================================================
export function normalizeWebUrl(value: any): string {
  const s = String(value ?? '').trim();
  if (!s) return '';
  if (/^(https?:|mailto:|tel:|#|\/)/i.test(s)) return s;
  if (s.includes('{{')) return s; // Liquid 개인화 변수 URL은 치환 전이라 손대지 않음
  // 도메인형 (www.poppon.co.kr, poppon.co.kr/event?x=1 등) = https:// 부착
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(s)) return `https://${s}`;
  return s;
}

/**
 * 웹 링크 형식 판정 — `http://` 또는 `https://`로 시작하는가. (★ 2026-09-20 브랜드메시지 링크 검사)
 * 변수(`#{...}`)로 시작하는 값은 치환 뒤에 주소가 정해지므로 통과시킨다.
 * ⛔ 위 `normalizeWebUrl`처럼 고쳐 주지 않는다 — 발송 문안의 링크는 고객이 넣은 값 그대로 나가야 하므로 판정만 한다.
 */
export function isHttpLinkOrVariable(value: any): boolean {
  const s = String(value ?? '').trim();
  return /^https?:\/\/\S+$/i.test(s) || s.startsWith('#{');
}

/**
 * 주소 끝의 최상위 도메인이 실존하는가 — 모르는 TLD면 **그 값**을, 판정 대상이 아니면 빈 문자열을 돌려준다.
 *
 * ★2026-09-22 신설(0922 접수 = 버튼·쿠폰 링크를 `invitocorp.cpm`으로 쳐서 발송 3건이 통째로 죽었다).
 * 존재하지 않는 TLD는 100% 오타다 — 네트워크 없이 그 자리에서 판정한다.
 * ⛔ 판정하지 않는 것(전부 빈 문자열 = 통과): 빈 값 · 변수 · 스킴 없는 값(형식 검사가 소유) ·
 *    파싱 불가 · IP 주소 · 점 없는 호스트(사내 호스트명). **막는 쪽이 아니라 모르는 쪽으로 접는다** —
 *    오탐은 멀쩡한 발송을 세우므로, 확실히 틀린 것만 잡는다.
 */
export function unknownTldOf(value: any): string {
  const s = String(value ?? '').trim();
  if (!s || !/^https?:\/\//i.test(s)) return '';
  let host = '';
  try { host = new URL(s).hostname; } catch { return ''; }
  host = host.toLowerCase().replace(/\.$/, '');
  if (!host || /^\[|^[0-9.]+$/.test(host)) return '';   // IPv6 대괄호 · IPv4
  const parts = host.split('.');
  if (parts.length < 2) return '';
  const tld = parts[parts.length - 1];
  return KNOWN_TLDS.has(tld) ? '' : tld;
}

/**
 * 한 번의 실수로 같아지는가 — 치환·삽입·삭제 1회, 그리고 **인접 두 글자 뒤바뀜**(전치) 1회.
 * ⛔ 전치를 빼면 `cmo`(com의 흔한 오타)가 `com` 대신 `co`로 안내된다 — 손가락이 미끄러지는 대표 형태다.
 */
function withinOneEdit(a: string, b: string): boolean {
  if (a.length === b.length) {
    const diff: number[] = [];
    for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) diff.push(k);
    if (diff.length === 2 && diff[1] === diff[0] + 1
        && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]]) return true;
  }
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (a.length === b.length) { i++; j++; }
    else if (a.length > b.length) i++;
    else j++;
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}

/**
 * 오타로 보이는 TLD에 가장 가까운 실존 TLD 하나 — 없으면 빈 문자열.
 * 흔히 쓰는 것부터 본다(`.cpm` 앞에 `.com`이 걸려야지 알파벳 순으로 엉뚱한 것이 걸리면 안내가 해롭다).
 */
export function suggestTld(unknown: string): string {
  const u = String(unknown || '').toLowerCase();
  if (!u) return '';
  for (const t of ['com', 'net', 'org', 'kr', 'co', 'io', 'me', 'biz', 'info']) {
    if (KNOWN_TLDS.has(t) && withinOneEdit(u, t)) return t;
  }
  for (const t of KNOWN_TLDS) {
    if (withinOneEdit(u, t)) return t;
  }
  return '';
}

/**
 * 발송에 실리는 웹 링크의 결함 사유 한 줄 — 통과면 빈 문자열.
 *
 * **링크를 받는 전 채널이 이 판정 하나를 쓴다**(브랜드메시지·알림톡·RCS·DM·이메일·인앱·푸시·SNS).
 * 판정이 여러 벌이면 한쪽이 통과시킨 값을 다른 쪽이 막는다 — 그때 고객은 "화면은 됐는데 발송이 죽는"
 * 상태를 본다. 화면 사본은 `frontend/src/utils/link-check.ts`이고 `tld-parity.test.ts`가 문구까지 고정한다.
 *
 * ⛔ 값을 고쳐 주지 않는다 — 무엇이 틀렸는지만 알려 주고 고객이 고친다.
 * @param at 사유 앞에 붙는 자리 이름(예: `'버튼 링크는'`)
 */
export function webLinkReason(value: any, at = '링크는'): string {
  const s = String(value ?? '').trim();
  if (!s || s.startsWith('#{') || s.includes('{{')) return '';
  if (!/^https?:\/\/\S+$/i.test(s)) {
    return `${at} http:// 또는 https://로 시작해야 합니다 (예: https://www.example.com)`;
  }
  const bad = unknownTldOf(s);
  if (!bad) return '';
  // ⛔ 조사를 붙이지 않는다 — TLD마다 받침이 달라(`.com`=콤 / `.co`=코) 「을/를」이 갈린다.
  const hint = suggestTld(bad);
  return hint
    ? `${at} 주소 끝이 '.${bad}'인데 그런 도메인은 없습니다. 혹시 '.${hint}'인가요?`
    : `${at} 주소 끝이 '.${bad}'인데 그런 도메인은 없습니다. 주소를 다시 확인해 주세요`;
}

/**
 * 객체·배열 트리를 훑어 **링크 결함 첫 하나**를 돌려준다 — 없으면 빈 문자열.
 *
 * ★2026-09-22 신설. 발송 payload의 링크 키 이름이 채널마다 제각각이라(`url` · `urlMobile` ·
 * `link_url` · `cta_url` · `map_url` · `website` · `img_link` …) 키로 찾으면 반드시 빠뜨린다.
 * 그래서 **값으로** 찾는다: `http(s)://`로 시작하는 문자열은 링크다. 키를 몰라도 걸린다.
 *
 * 쓰는 자리 = 화면을 지나지 않는 경로의 최종 방어(API 직호출 · AI 자동 생성 · 저장분 재발송).
 * ⛔ 임시 저장을 막지 마라 — 작업 중인 값까지 거절하면 편집이 불가능해진다. **발송·발행·등록
 *    시점**에만 부른다.
 */
export function findLinkDefectDeep(node: any, at = '주소는', depth = 0): string {
  if (depth > 12 || node == null) return '';
  if (typeof node === 'string') {
    return /^https?:\/\//i.test(node.trim()) ? webLinkReason(node, at) : '';
  }
  if (Array.isArray(node)) {
    for (const v of node) {
      const r = findLinkDefectDeep(v, at, depth + 1);
      if (r) return r;
    }
    return '';
  }
  if (typeof node === 'object') {
    for (const v of Object.values(node)) {
      const r = findLinkDefectDeep(v, at, depth + 1);
      if (r) return r;
    }
  }
  return '';
}

/**
 * **본문 글 속의** 링크를 뽑아 첫 결함 하나를 돌려준다 — 없으면 빈 문자열.
 *
 * ★2026-09-22 신설. 문자(SMS·LMS·MMS)는 링크가 별도 칸이 아니라 본문에 섞여 들어간다.
 * 위 `findLinkDefectDeep`은 값 하나가 통째로 주소일 때를 보므로 이 경우를 못 잡는다.
 *
 * ⛔ 뽑는 범위를 **ASCII URL 문자로 끊는다** — `https://a.com입니다`처럼 뒤에 한글이 붙는 문장이 흔한데,
 *    공백까지 삼키면 `a.com입니다`가 주소가 되고 퓨니코드로 바뀌어 **멀쩡한 주소가 오타로 판정된다.**
 *    한글 도메인은 이 정규식에 안 걸려 검사되지 않지만, 그쪽은 통과시키는 쪽이라 해롭지 않다.
 */
export function findLinkDefectInText(text: any, at = '본문의 링크는'): string {
  const s = String(text ?? '');
  if (!s.includes('http')) return '';
  const found = s.match(/https?:\/\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+/gi) || [];
  for (const raw of found) {
    // 문장 끝 구두점은 주소가 아니다 — `…invitocorp.com, 문의는`에서 쉼표까지 삼키면 멀쩡한 주소가 오타가 된다
    const u = raw.replace(/[.,;:!?)\]'"]+$/, '');
    const r = webLinkReason(u, at);
    if (r) return r;
  }
  return '';
}

// ============================================================
// 필드키 기반 정규화 디스패처
// standard-field-map.ts의 normalizeFunction 값에 따라 호출
// ============================================================
export function normalizeByFieldKey(fieldKey: string, value: any): any {
  if (value == null || value === '') return null;

  const field = getFieldByKey(fieldKey);
  if (!field || !field.normalizeFunction) {
    // ★ D99: Date 객체는 String()하면 영문 날짜 문자열이 되어 후속 normalizeCustomFieldValue에서
    // Math.ceil Date 분기를 못 타고 문자열 파싱 → 하루 밀림. Date 객체는 그대로 반환
    if (value instanceof Date) return value;
    return String(value).trim();
  }

  switch (field.normalizeFunction) {
    case 'trim':
      return String(value).trim();
    case 'normalizePhone':
      return normalizePhone(value);
    case 'normalizeStorePhone':
      return normalizeStorePhone(value);
    case 'normalizeGender':
      return normalizeGender(value);
    case 'parseInt': {
      // D131: 쉼표 포함 숫자("1,800") 파싱 지원 — 서수란 팀장 제보(Agent 동일 이슈 동시 해결)
      const cleaned = String(value).replace(/,/g, '').replace(/\s/g, '').trim();
      const num = parseInt(cleaned, 10);
      return isNaN(num) ? null : num;
    }
    case 'normalizeDate':
      return normalizeDate(value);
    case 'normalizeEmail':
      return normalizeEmail(value);
    case 'normalizeAmount':
      return normalizeAmount(value);
    case 'normalizeGrade':
      return normalizeGrade(value);
    case 'normalizeSmsOptIn':
      return normalizeSmsOptIn(value);
    default:
      return String(value).trim();
  }
}

/**
 * 셀 값(엑셀/JSON)을 안전하게 문자열로 변환.
 * null/undefined/NaN만 빈 문자열, 0 / '0' / false / Date 등은 그대로 보존.
 *
 * ★ D150-3 (2026-05-09) PDF #5 — 직접발송 0 NULL 사고 root cause fix
 *   frontend formatDate.ts cellToString 미러. 모든 backend 셀/주소록 변환을 이 헬퍼로 통합.
 *   인라인 safeStr 정의 금지 — 컨트롤타워 일관 import.
 */
export function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return Number.isNaN(val) ? '' : String(val);
  if (typeof val === 'string') return val;
  if (typeof val === 'boolean') return String(val);
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

/**
 * ★ 2026-07-03 — 자사몰 웹훅 금액 파싱 공용 헬퍼 (CT — cafe24/naver 어댑터 공유).
 * 외부 커머스 API 금액은 "0.00" 같은 문자열로 와서 truthy — `a || b` fallback이 동작하지 않아
 * 미입금 주문 매출이 0으로 적재되던 결함(2026-07-03 카페24 gyunoo83 실주문으로 확인).
 * 양수로 파싱되는 첫 값을 채택. 전부 0/무효면 0.
 */
export function firstPositiveAmount(...vals: unknown[]): number {
  for (const v of vals) {
    const n = Number(v);
    if (isFinite(n) && n > 0) return n;
  }
  return 0;
}

/**
 * ★ 2026-09-27 한줄로 V2 m010·m011·m012 — 돈 금액 입력 검사 CT(원).
 * 숫자 또는 숫자만 있는 문자열만 받는다(쉼표·지수 표기·불린 거절). 기본은 정수 원, decimals를 주면 그 자릿수까지 허용한다.
 * 범위를 벗어나거나 형식이 틀리면 null — 호출부가 400을 돌려준다. 옛 코드는 하한만 봐 소수·문자열 금액이 원장에 들어갈 수 있었다.
 */
export function parseWonAmount(value: unknown, opts: { min: number; max: number; decimals?: number }): number | null {
  const places = opts.decimals ?? 0;
  // 자릿수는 십진 표기로 본다 — 곱셈으로 판정하면 131072.02 × 100 = 13107201.999…처럼 정상 금액을 거절한다(PAY Codex 1R).
  //   숫자는 JS의 최단 십진 표기(String)로, 문자열은 그대로 검사한다. 지수 표기(1e-7 등)는 형식에서 걸러진다.
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '')
    : typeof value === 'string' ? value.trim() : '';
  const pattern = places > 0 ? new RegExp(`^[0-9]+(\\.[0-9]{1,${places}})?$`) : /^[0-9]+$/;
  if (!pattern.test(text)) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n < opts.min || n > opts.max) return null;
  return n;
}

/**
 * ★ 2026-09-27 한줄로 V2 m112·m113·m140 — 목록 쿼리의 페이지·건수 보정(숫자 아님 · 음수 · 상한 초과).
 * 옛 목록들은 `Number(limit)`를 그대로 LIMIT에 넣어 숫자가 아니면 `LIMIT NaN`(SQL 오류)이었고 상한이 없었다.
 * offset = (page − 1) × limit.
 */
export function parsePageParams(
  pageRaw: unknown, limitRaw: unknown, opts: { defaultLimit: number; maxLimit: number; pageBase?: 0 | 1 },
): { page: number; limit: number; offset: number } {
  const lim = Math.floor(Number(limitRaw));
  const limit = Number.isFinite(lim) && lim >= 1 ? Math.min(lim, opts.maxLimit) : opts.defaultLimit;
  // ★ 2026-11-05 C105 H4(R59) — 시작 기준(0 기반 주소 = page ≥ 0 · offset = page × limit · Codex 설계 1R) · page 상한(offset 이 PG bigint 를 넘지 않게)
  const base = opts.pageBase ?? 1;
  const pg = Math.floor(Number(pageRaw));
  const page = Number.isFinite(pg) && pg >= base ? Math.min(pg, QUERY_PAGE_MAX) : base;
  return { page, limit, offset: (page - base) * limit };
}

/** ★ 2026-11-05 C105 H4(R59) — page 상한(정상 화면은 닿지 않는다 · 터무니없는 값의 OFFSET bigint 초과만 막는다) */
export const QUERY_PAGE_MAX = 1_000_000;
/** ★ 2026-11-05 C105 H4(R59) — 옛 상한이 없던 목록 주소의 limit 자리(옛 동작 그대로 · 화면이 보내는 가장 큰 값 2000 보다 크게 · 터무니없는 값만 막는다) */
export const QUERY_LIMIT_NO_CAP = 100_000;

/**
 * ★ 2026-11-05 C105 H4(R59) — 주소(쿼리) 숫자 값 하나(일수 · 개월 · 연도 · 나이 · 개수 등 · 설계서 docs/2026-11-05-c105-out-of-scope-five-design.md §4 H4).
 *   숫자 아님 · 0 · 빈 값 = fallback(옛 「parseInt(x) || 기본」 과 같은 뜻) · 범위 밖 = clamp 면 경계로(옛 Math.min/max) 아니면 fallback · 소수 = 내림 · fallback 에 null = 「없으면 안 넘김」 자리.
 */
export function parseQueryInt<F extends number | null>(v: unknown, opts: { fallback: F; min: number; max: number; clamp?: boolean }): number | F {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) return opts.fallback;
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n === 0) return opts.fallback;   // 옛 「parseInt(x) || 기본」 과 같은 뜻(숫자 아님 · 0 = 기본)
  if (n < opts.min || n > opts.max) return opts.clamp ? Math.min(Math.max(n, opts.min), opts.max) : opts.fallback;
  return n;
}

/**
 * ★ 2026-11-05 C105 H4(R59) — SQL 매개변수 숫자(옛 `Number(v)` 자리) · 원칙 = 넘기는 값은 옛 값 그대로 · 거절만 더한다(설계서 §4 H4 (B)).
 *   옛 `Number(v)` 가 유한수가 아니면(NaN · Infinity) = 정수 칸은 PG 오류 · numeric 칸은 대상이 넓어졌다 → 400 으로 멈춘다(조건을 빼지 않는다).
 *   넘기는 값 = `Number(v)`(옛 값 · '' = 0 · null = 0 · '30.0' = 30 그대로).
 */
export function sqlNumberParam(v: unknown, label = '숫자 값'): number {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new UserFacingError(400, 'INVALID_NUMBER_INPUT', `숫자로 넣어야 하는 값이 숫자가 아니에요(${label}).`);
  return n;
}

/**
 * ★ 2026-11-05 C105 H4(R59) — SQL 숫자(옛 `parseInt(v)` 자리) · 넘기는 값 = 옛 `parseInt(v)` 그대로(진수 인자 없음 = 옛과 같다) · 거절만 더한다(NaN = 400).
 */
export function sqlParseIntParam(v: unknown, label = '숫자 값'): number {
  const n = parseInt(v as any);
  if (!Number.isFinite(n)) throw new UserFacingError(400, 'INVALID_NUMBER_INPUT', `숫자로 넣어야 하는 값이 숫자가 아니에요(${label}).`);
  return n;
}

/** PG numeric 이 유한수가 아닌 값으로 읽는 글자(NaN · Infinity · inf · 부호 · 앞뒤 공백 · 대소문자 무관) */
const PG_NON_FINITE_NUMERIC = /^\s*[+-]?(nan|inf|infinity)\s*$/i;

/**
 * ★ 2026-11-05 C105 H4(R59) — SQL 매개변수 숫자(옛 원값 자리 = customer-filter mixed 사용자 칸 numeric 비교).
 *   넘기는 값 = v 그대로(PG 가 읽던 그대로 · 정밀도 · 지수 표기 · '1e 3' 옛 결과 보존) · 거절 = PG 가 비유한으로 읽어 대상을 넓히는 특수 글자만(Codex 설계 8R · 9R approve).
 */
export function sqlNumericRawParam<T>(v: T, label = '숫자 값'): T {
  if (typeof v === 'string' && PG_NON_FINITE_NUMERIC.test(v)) {
    throw new UserFacingError(400, 'INVALID_NUMBER_INPUT', `숫자로 넣어야 하는 값이 숫자가 아니에요(${label}).`);
  }
  return v;
}

/** offset을 직접 받는 목록용 — 숫자 아님·음수 = 0(음수 OFFSET은 SQL 오류다). */
export function parseOffsetParam(v: unknown): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
