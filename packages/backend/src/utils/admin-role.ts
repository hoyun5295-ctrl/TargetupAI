/**
 * admin-role.ts — 인비토 직원(슈퍼관리자) 계정 등급 컨트롤타워 (★2026-08-27 전송자격인증 3.2·3.3)
 *
 * 심사 기준 원문 —
 *   3.2 "계정ID·소속·Read/Write/Delete 등 권한 수준을 명시한 권한분류표 · 시스템과 문서의 일치 ·
 *        일부 설정만 가능하도록 제한된 UI"
 *   3.3 "접근권한 변경 이력 및 사유 관리대장 · 계정별 권한 조회 · 계정 생성/삭제 로그"
 *
 * ⛔ 설계 원칙 4개
 *  1. **권한분류표의 원본은 이 파일 하나다.** 화면은 이 매트릭스를 API로 받아 그린다.
 *     문서(docx)에 표를 따로 적어 두면 시스템과 갈라지고, 기준이 요구하는 "시스템과 문서의 일치"가 깨진다.
 *  2. **등급 판정은 실패 시 닫힌다.** 미로그인·미등록·비활성·조회 실패는 「등급 없음」(null)이고 모든 축이 `NONE`이다.
 *     권한 판정이 실패할 때 열리면 통제가 아니다(= utils/audit-log.ts `isSuperAdminAllowed`와 같은 규율).
 *     ★ 2026-11-09 옛: 실패를 최저 등급 `support`로 접었다 — 지원팀원에게 로그인 차단을 열자(Harold) 사용 중지 계정 ·
 *       조회 실패에도 그 축이 열렸다(Codex 1R). 「최저 등급」과 「닫힘」은 다른 값이라 null 로 가른다.
 *  3. **기존 ENV 화이트리스트를 대체하지 않는다.** 등급이 먼저 막고, 통과한 것만 기존 ENV가 한 번 더 본다(AND).
 *     그래야 이 축을 도입하면서 지금 닫혀 있는 것이 열리는 일이 구조적으로 불가능하다.
 *  4. **role 값이 비어 있거나 모르는 값이면 `support`로 본다.** 새 등급을 오타로 적었을 때 전권이 되면 안 된다.
 *     ⚠ 단 현재 운영 데이터는 4계정 전부 `super`다. 등급 배정 전까지는 아무도 좁혀지지 않는다.
 */
import { query } from '../config/database';

/** 등급 — 값은 `super_admins.role` 컬럼에 그대로 들어간다 */
export type AdminRole = 'super' | 'lead' | 'support';

export const ADMIN_ROLES: AdminRole[] = ['super', 'lead', 'support'];

export const ADMIN_ROLE_LABEL: Record<AdminRole, string> = {
  super: '대표',
  lead: '지원팀장',
  support: '지원팀원',
};

// ★ 2026-10-03 보안 · 인증 화면 = 대표 · 지원팀장만(Harold). 지원팀장은 직원 계정을 조회만 한다 · 감사 기록은 대표만.
export const ADMIN_ROLE_DESC: Record<AdminRole, string> = {
  super: '전 영역 조회·변경·삭제. 관리자 계정 변경과 감사 기록은 이 등급만 다룬다.',
  lead: '운영 · 보안 전 영역 조회·변경·삭제. 직원 계정은 조회만. 감사 기록과 학습 데이터는 제외.',
  support: '운영 영역 조회·변경. 삭제 · 시스템 설정 · 보안 화면은 제외(로그인 차단 관리만 조회 · 해제).',
};

/** 권한 수준 — 심사 제출 표기와 같은 어휘를 쓴다 */
export type AccessLevel = 'RWD' | 'RW' | 'R' | 'NONE';

export const ACCESS_LEVEL_LABEL: Record<AccessLevel, string> = {
  RWD: '조회·변경·삭제',
  RW: '조회·변경',
  R: '조회',
  NONE: '접근 불가',
};

export interface PermissionRow {
  /** 화면 탭 key 또는 기능 축 id */
  key: string;
  /** 심사 제출 표기용 영역 이름 */
  area: string;
  /** 그 영역에 속한 화면 이름(심사관이 화면과 표를 대조한다) */
  screens: string;
  levels: Record<AdminRole, AccessLevel>;
}

/**
 * ★ 권한분류표 — 심사에 내는 표가 이것이다.
 * 배정 근거 = 2026-08-27 감사 로그 90일 실측(계정별 실제 수행 action)과 Harold 확정.
 *   · 단가 변경은 지원팀장이 90일 70건 수행 → 요금 영역을 대표 전용으로 두면 실무가 막힌다.
 *   · 지원팀원 2명은 90일간 고객DB 전체 삭제 0건 → 삭제만 빼도 실무 영향이 없다.
 */
export const PERMISSION_MATRIX: PermissionRow[] = [
  {
    key: 'customers',
    area: '고객사·사용자',
    screens: '고객사 관리 · 사용자 관리',
    levels: { super: 'RWD', lead: 'RWD', support: 'RW' },
  },
  {
    key: 'sending',
    area: '발송·발신번호',
    screens: '발신번호 관리 · 예약 관리 · 캠페인 관리 · 템플릿 관리 · 대행발송',
    levels: { super: 'RWD', lead: 'RWD', support: 'RW' },
  },
  {
    key: 'billing',
    area: '요금·정산',
    screens: '요금제 관리 · 플랜 신청 · 충전 관리 · 크레딧 관리 · 정산 관리',
    levels: { super: 'RWD', lead: 'RWD', support: 'RW' },
  },
  {
    key: 'customerDataDelete',
    area: '고객DB 전체 삭제',
    screens: '고객사 편집 · 고객DB 탭',
    levels: { super: 'RWD', lead: 'RWD', support: 'NONE' },
  },
  {
    key: 'settlementOverview',
    area: '정산 총괄',
    screens: '정산 총괄 현황',
    levels: { super: 'R', lead: 'R', support: 'NONE' },
  },
  {
    key: 'salesOutreach',
    area: 'AI 영업',
    screens: 'AI 영업',
    levels: { super: 'RWD', lead: 'RWD', support: 'NONE' },
  },
  {
    key: 'marketingDiagnosis',
    area: '신규마케팅진단',
    screens: '신규마케팅진단',
    levels: { super: 'RW', lead: 'RW', support: 'NONE' },
  },
  {
    key: 'lineGroups',
    area: '발송 라인 설정',
    screens: '발송 라인 설정',
    levels: { super: 'RWD', lead: 'RWD', support: 'NONE' },
  },
  {
    // ★ 2026-10-03 보안 · 인증 묶음(Harold) — 차단 정책 · 국내 대역 · 예외 대장. 그전에는 등급을 보지 않아 지원팀원도 바꿀 수 있었다.
    key: 'geoAccess',
    area: '국외 접근 통제',
    screens: '국외 접근 통제(차단 정책 · 국내 대역 · 예외 대장)',
    levels: { super: 'RWD', lead: 'RWD', support: 'NONE' },
  },
  {
    key: 'geoHits',
    area: '국외 접근 이력',
    screens: '국외 접근 통제 · 탐지 · 차단 기록',
    levels: { super: 'R', lead: 'R', support: 'NONE' },
  },
  {
    // ★ 2026-10-03 보안 · 인증 묶음 — 금칙어 규칙 · 시험 · 탐지 기록
    key: 'spamBlock',
    area: '금칙어 차단',
    screens: '금칙어 차단(규칙 · 시험 · 탐지 기록)',
    levels: { super: 'RWD', lead: 'RWD', support: 'NONE' },
  },
  {
    // ★ 2026-10-03 보안 · 인증 묶음 — 로그인 차단 목록 · 이력 · 수동 차단 · 해제
    // ★ 2026-11-09 Harold — 지원팀원도 이 메뉴 하나만 연다(직원이 비밀번호를 잊어 차단되면 대표 · 지원팀장 없이도 풀 수 있게).
    //   지원팀원 = 조회 + 해제(아래 loginUnblock)만 · 수동 차단은 대표 · 지원팀장(Harold 2-A · 지원팀원이 대표 계정을 막는 길 차단 · Codex 1R).
    //   보안 · 인증의 나머지 축은 지원팀원 「없음」 그대로.
    key: 'loginBlocks',
    area: '로그인 차단',
    screens: '로그인 차단 관리(목록 · 이력 · 수동 차단)',
    levels: { super: 'RWD', lead: 'RWD', support: 'R' },
  },
  {
    // ★ 2026-11-09 해제(DELETE /api/admin/login-blocks/:id)만 따로 — 요청 방식 판정이 DELETE = 삭제라 RWD 로 둔다.
    key: 'loginUnblock',
    area: '로그인 차단 해제',
    screens: '로그인 차단 관리(즉시 해제)',
    levels: { super: 'RWD', lead: 'RWD', support: 'RWD' },
  },
  {
    key: 'auditLogs',
    area: '감사 로그',
    screens: '감사 로그',
    levels: { super: 'R', lead: 'NONE', support: 'NONE' },
  },
  {
    key: 'aiTraining',
    area: 'AI 학습 데이터',
    screens: 'AI 학습 데이터',
    levels: { super: 'R', lead: 'NONE', support: 'NONE' },
  },
  {
    key: 'helpQuestions',
    area: '도움말 질문 이력',
    screens: '도움말 질문 이력',
    levels: { super: 'R', lead: 'NONE', support: 'NONE' },
  },
  {
    // ★ 2026-09-26 스팸 검사·맞춤법 사용 현황 — ENV 허용 목록(기본 ceo)과 AND
    key: 'precheckUsage',
    area: '점검 사용 현황',
    screens: '스팸 검사·맞춤법 사용 현황',
    levels: { super: 'R', lead: 'NONE', support: 'NONE' },
  },
  {
    // ★ 2026-10-06 기능 관심 업체 — ENV 허용 목록(기본 ceo)과 AND(Harold 「나만 볼 수 있는 메뉴」)
    key: 'featureInterest',
    area: '기능 관심 업체',
    screens: '기능 관심 업체(기능 안내 창 열람 · 요금제 보기)',
    levels: { super: 'R', lead: 'NONE', support: 'NONE' },
  },
  {
    // ★ 2026-10-07 감시 기록 — ENV 허용 목록(기본 ceo)과 AND(Harold 「감시는 대표만」)
    key: 'watchLog',
    area: '감시 기록',
    screens: '감시 기록(지정 계정 접속 IP · 동시 접속 · 연 화면)',
    levels: { super: 'R', lead: 'NONE', support: 'NONE' },
  },
  {
    // ★ 2026-12-29 C217 Team 제안 메뉴 켜기 · 끄기 — ENV 허용 목록(기본 ceo,suran)과 AND(Harold 「suran 관리자에서 켜고 끌 수 있게」)
    key: 'teamPitchSwitch',
    area: 'Team 제안 메뉴 켜기 · 끄기',
    screens: '고객사 목록의 제안 메뉴 켜기 · 끄기(열람 기록 · 외부 IP 허용은 감시 기록 권한)',
    levels: { super: 'RW', lead: 'RW', support: 'NONE' },
  },
  {
    // ★ 2026-10-07 공개 소개 페이지 방문 · 시연 요청 — ENV 허용 목록(기본 ceo,suran)과 AND(Harold 「나랑 suran 만」)
    key: 'introLeads',
    area: '소개 방문 · 시연 요청',
    screens: '소개 방문 · 시연 요청(공개 소개 페이지 방문 기록 · 시연 요청 · 같은 IP 로그인 계정)',
    levels: { super: 'R', lead: 'R', support: 'NONE' },
  },
  {
    // ★ 2026-10-29 공지 확인 현황 — ENV 허용 목록(기본 ceo,suran)과 AND(Harold 「확인한 업체가 누군지 보안인증 메뉴에서 체크」 · 보안 · 인증 묶음 = 대표 · 지원팀장)
    key: 'noticeAck',
    area: '공지 확인 현황',
    screens: '공지 확인 현황(고객 보안 공지 열람 · 확인 업체)',
    levels: { super: 'R', lead: 'R', support: 'NONE' },
  },
  {
    // ★ 2026-10-07 본인인증 현황 — ENV 허용 목록(기본 ceo)과 AND(Harold 「슈퍼관리자에 나만 볼 수 있게」 · 이름 · 번호는 가린 값)
    key: 'identityStatus',
    area: '본인인증 현황',
    screens: '본인인증 현황(시행 상태 · 인증 이력 · 실패 기록)',
    levels: { super: 'R', lead: 'NONE', support: 'NONE' },
  },
  {
    // ★ 2026-10-03 운영 기록 대장(로그 점검 · 방화벽 정책 변경 · 접근권한 점검 · 전송자격인증 3.1 ④ · 3.3 · 4.3).
    //   작성 · 확인은 대표 · 지원팀장. 고치기 · 지우기는 없다(정정은 새 기록).
    //   ★ 같은 날 저녁 보안 · 인증 묶음(Harold) — 지원팀원 조회도 닫는다.
    key: 'opsRecords',
    area: '운영 기록 대장',
    screens: '운영 기록 대장(로그 점검 · 방화벽 변경 · 권한 점검)',
    levels: { super: 'RW', lead: 'RW', support: 'NONE' },
  },
  {
    // ★ 2026-10-03 보안 · 인증 묶음(Harold) — 지원팀장 조회 추가. 등급 변경 · 계정 생성 · 중지는 대표만(승인자 = 대표이사).
    key: 'adminAccounts',
    area: '관리자 계정 관리',
    screens: '직원 계정·권한',
    levels: { super: 'RWD', lead: 'R', support: 'NONE' },
  },
  {
    // ★ 2026-09-03 베스트 구성(참조 골격 학습층) — ENV 허용 목록(기본 ceo)과 AND. 등급표 미등록이면 전원 NONE이라 함께 등재한다.
    key: 'bestLayout',
    area: '베스트 구성',
    screens: '베스트 구성(참조 골격 승격·자동 생성 적용)',
    levels: { super: 'RWD', lead: 'NONE', support: 'NONE' },
  },
];

/** 모르는 값·빈 값은 최저 등급으로 접는다 — 오타가 전권이 되면 안 된다 */
export function normalizeAdminRole(raw: string | null | undefined): AdminRole {
  const v = String(raw ?? '').trim().toLowerCase();
  return (ADMIN_ROLES as string[]).includes(v) ? (v as AdminRole) : 'support';
}

/**
 * 계정 등급 조회. 미로그인 · 미등록 · 비활성 · 조회 실패 = null(등급 없음 · 모든 축 NONE · 원칙 2).
 * ⚠ 여기서 `super`를 기본값으로 두면 DB 장애가 곧 전권 개방이 된다. `support`로 접어도 지원팀원에게 열린 축(로그인 차단 해제)이 열린다.
 */
export async function fetchAdminRole(superAdminId: string | null | undefined): Promise<AdminRole | null> {
  if (!superAdminId) return null;
  try {
    const r = await query('SELECT role FROM super_admins WHERE id = $1 AND is_active = true', [superAdminId]);
    if (r.rows.length === 0) return null;
    return normalizeAdminRole(r.rows[0].role);
  } catch (err: any) {
    console.log('[admin-role] 등급 조회 실패 — 등급 없음(닫힘)으로 본다:', err?.message);
    return null;
  }
}

/** 해당 축에 대한 등급의 권한 수준 · 등급 없음(null) = NONE */
export function levelFor(role: AdminRole | null, key: string): AccessLevel {
  if (!role) return 'NONE';
  const row = PERMISSION_MATRIX.find((r) => r.key === key);
  if (!row) return 'NONE';
  return row.levels[role];
}

/** 조회 이상 가능한가 */
export function canRead(role: AdminRole | null, key: string): boolean {
  return levelFor(role, key) !== 'NONE';
}

/** 변경 가능한가 */
export function canWrite(role: AdminRole | null, key: string): boolean {
  const lv = levelFor(role, key);
  return lv === 'RW' || lv === 'RWD';
}

/** 삭제 가능한가 */
export function canDelete(role: AdminRole | null, key: string): boolean {
  return levelFor(role, key) === 'RWD';
}

/**
 * ★ 2026-10-03 요청 방식으로 필요한 수준을 정한다 — 조회(GET · HEAD) = 조회, DELETE = 삭제, 그 밖(POST · PUT · PATCH) = 변경.
 * 라우트 묶음 하나를 같은 축으로 막을 때 방식마다 판정을 따로 적지 않게 한다(`middlewares/auth.ts` `requireAdminArea`).
 */
export function canForMethod(role: AdminRole | null, key: string, method: string): boolean {
  const m = String(method || '').toUpperCase();
  if (m === 'GET' || m === 'HEAD') return canRead(role, key);
  if (m === 'DELETE') return canDelete(role, key);
  return canWrite(role, key);
}

/**
 * ★ 2026-10-03 등급표의 축마다 「조회 가능」 여부 — 슈퍼관리자 화면이 메뉴를 숨길 때 쓴다(`GET /api/admin/my-permissions`).
 * 화면이 등급 · 수준을 다시 계산하지 않게 판정 결과만 내려 보낸다. 실제 차단은 각 라우트가 같은 함수로 한다.
 */
export function readMapFor(role: AdminRole | null): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const row of PERMISSION_MATRIX) out[row.key] = canRead(role, row.key);
  return out;
}

/** ★ 2026-11-09 축마다 「변경 가능」 — 화면이 버튼을 숨길 때 쓴다(로그인 차단 수동 차단 = 대표 · 지원팀장). 실제 차단은 라우트가 같은 함수로. */
export function writeMapFor(role: AdminRole | null): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const row of PERMISSION_MATRIX) out[row.key] = canWrite(role, row.key);
  return out;
}
