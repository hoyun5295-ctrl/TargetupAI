/**
 * CT-08: callback-filter.ts — 개별회신번호 필터링 컨트롤타워
 *
 * 역할: 개별회신번호(callback) 사용 시 고객/수신자 필터링의 유일한 진입점
 * - store_phone → callback 폴백
 * - callback 미보유 고객 제외
 * - 미등록 회신번호 고객 제외
 * - 제외 사유 에러 응답 생성
 *
 * 적용 파일: campaigns.ts (AI send, direct-send, 자동발송 등 모든 발송 경로)
 *
 * ★ D75 교훈: 동일 로직이 campaigns.ts 2곳에 인라인 중복 → 컨트롤타워로 통합
 */

import { query } from '../config/database';
import { normalizePhone } from './normalize-phone';
import { checkCallbackSpec } from './callback-spec';

/** 미등록 회신번호별 제외 상세 */
export interface UnregisteredCallbackDetail {
  /** 미등록 회신번호 (정규화된 번호) */
  phone: string;
  /** 해당 회신번호로 인해 제외된 고객 수 */
  excludedCount: number;
}

/** 개별회신번호 필터링 결과 */
export interface CallbackFilterResult {
  /** 필터링 후 남은 고객/수신자 배열 */
  filtered: any[];
  /** callback + store_phone 둘 다 없어서 제외된 건수 */
  callbackMissingCount: number;
  /** 미등록 회신번호로 제외된 건수 */
  callbackUnregisteredCount: number;
  /** 총 제외 건수 */
  callbackSkippedCount: number;
  /** 미등록 회신번호별 제외 상세 (확인 모달용) */
  unregisteredDetails: UnregisteredCallbackDetail[];
}

/**
 * 개별회신번호 필터링 — 모든 발송 경로의 유일한 진입점
 *
 * 1단계: 지정된 컬럼(callbackColumn)에서 회신번호 추출 → callback에 복사
 *        callbackColumn 미지정 시 기존 동작: callback → store_phone 폴백
 * 2단계: callback이 여전히 없는 고객 제외
 * 3단계: callback이 미등록 발신번호인 고객 제외
 * 3단계 추가(D91): assignment_scope='assigned'인 번호는 배정된 사용자만 사용 가능
 *
 * @param customers - 필터링 대상 고객/수신자 배열
 * @param companyId - 회사 ID (등록 발신번호 조회용)
 * @param userId - 발송자 user_id (assignment_scope 필터링용, 선택)
 * @param callbackColumn - 회신번호로 사용할 컬럼명 (선택, 미지정 시 callback→store_phone 폴백)
 * @returns CallbackFilterResult
 */
/**
 * ★ 2026-11-05 C105 H2 — 고객 한 명의 개별회신번호(1단계 · 순수 · 옛 filterByIndividualCallback 1단계를 글자 그대로 옮김).
 *   고른 칸(custom_ 칸 = custom_fields 안) → 비면 매장 전화번호 · 고른 칸 없음 → 고객 회신번호 → 비면(공백뿐 포함) 매장 전화번호.
 *   숫자 없는 값 판정은 부르는 쪽(직접발송 = 2단계 제외 · 여정 = 여정 번호로)이 normalizePhone 으로 한다(옛 순서 그대로).
 *   부르는 곳 = filterByIndividualCallback(직접발송 · 자동발송) · journey-executor(여정 store 모드) · storeCallbackExposure(여정 켜기 확인).
 */
export function individualCallbackOf(c: Record<string, any>, callbackColumn?: string): string {
  if (callbackColumn) {
    // ★ D99: 지정된 컬럼의 값을 callback으로 · custom_fields JSONB 내부 키(custom_1~15)도 지원 · ★ D100: 비면 store_phone 폴백
    let val = c[callbackColumn];
    if (!val && c.custom_fields && callbackColumn.startsWith('custom_')) val = c.custom_fields[callbackColumn];
    const v = val ? String(val).trim() : '';
    if (!v && c.store_phone && String(c.store_phone).trim()) return c.store_phone;
    return v;
  }
  // 기존 동작: callback → 비면 store_phone 폴백
  if ((!c.callback || !String(c.callback).trim()) && c.store_phone && String(c.store_phone).trim()) return c.store_phone;
  return c.callback ?? '';
}

export async function filterByIndividualCallback(
  customers: any[],
  companyId: string,
  userId?: string,
  callbackColumn?: string
): Promise<CallbackFilterResult> {
  let filtered = [...customers];
  let callbackMissingCount = 0;
  let callbackUnregisteredCount = 0;

  // 1단계: 회신번호 컬럼 결정 = individualCallbackOf(직접발송 · 자동발송 · 여정이 같은 함수 · ★ 2026-11-05 C105 H2)
  for (const c of filtered) c.callback = individualCallbackOf(c, callbackColumn);

  // 2단계: callback 미보유 고객 제외
  // ★ 2026-10-19 B-1005-5⑤ — 숫자가 하나도 없는 값(예: '없음')도 미보유다. 옛: 남은 값이 전부 그런 값이면 3단계(등록 검사)를 통째로 건너뛰어 그대로 적재됐다.
  const beforeMissing = filtered.length;
  filtered = filtered.filter((c: any) => !!normalizePhone(String(c.callback || '')));
  callbackMissingCount = beforeMissing - filtered.length;
  if (callbackMissingCount > 0) {
    console.log(`[개별회신번호] callback+store_phone 없는 고객 ${callbackMissingCount}명 제외 (${filtered.length}명 남음)`);
  }

  // 3단계: 미등록 회신번호 고객 제외 + 번호별 상세 수집
  // D91: assignment_scope='assigned'인 번호는 해당 사용자에게 배정된 경우만 허용
  const unregisteredDetails: UnregisteredCallbackDetail[] = [];
  const callbackPhones = [...new Set(filtered.map((c: any) => normalizePhone(c.callback || '')).filter(Boolean))];
  if (callbackPhones.length > 0) {
    // 등록된 발신번호 집합 (sender_numbers ∪ callback_numbers, assignment_scope 반영) — CT 공유 헬퍼
    const registeredSet = await getRegisteredCallbackSet(companyId, userId);

    // 미등록 회신번호별 제외 인원수 집계
    const unregCountMap = new Map<string, number>();
    const beforeUnreg = filtered.length;
    filtered = filtered.filter((c: any) => {
      const normalized = normalizePhone(c.callback || '');
      if (registeredSet.has(normalized)) return true;
      // 미등록 또는 미배정 — 번호별 카운트 집계
      unregCountMap.set(normalized, (unregCountMap.get(normalized) || 0) + 1);
      return false;
    });
    callbackUnregisteredCount = beforeUnreg - filtered.length;

    // 상세 배열 생성 (제외 인원 많은 순 정렬)
    for (const [phone, count] of unregCountMap.entries()) {
      unregisteredDetails.push({ phone, excludedCount: count });
    }
    unregisteredDetails.sort((a, b) => b.excludedCount - a.excludedCount);

    if (callbackUnregisteredCount > 0) {
      console.log(`[개별회신번호] 미등록 회신번호 고객 ${callbackUnregisteredCount}명 제외 (${filtered.length}명 남음)`,
        unregisteredDetails.map(d => `${d.phone}(${d.excludedCount}명)`).join(', '));
    }
  }

  return {
    filtered,
    callbackMissingCount,
    callbackUnregisteredCount,
    callbackSkippedCount: callbackMissingCount + callbackUnregisteredCount,
    unregisteredDetails,
  };
}

/**
 * ★ 2026-12-22 C201 ② — 알림톡 실패 문자의 수신자별 회신번호. 등록 · 배정된 번호만 남기고 나머지는 비운다(= 공통 번호로 나감 · resolveCustomerCallback).
 *   filterByIndividualCallback 과 달리 사람을 빼지 않는다 — 알림톡은 나가야 하고, 이 번호는 실패했을 때만 쓰인다.
 */
export async function keepRegisteredCallbacks<T extends { callback?: string | null }>(recipients: T[], companyId: string, userId?: string): Promise<T[]> {
  const registered = await getRegisteredCallbackSet(companyId, userId);
  return recipients.map((r) => (registered.has(normalizePhone(String(r.callback ?? ''))) ? r : { ...r, callback: null }));
}

/**
 * ★ 2026-09-26 한줄로 V2 F19(Codex 4차 1R) — 개별 회신번호 **배정 제한을 걸 사용자**. 관리자는 제한 없이 회사의 전체 등록 번호를 쓴다(D91).
 * 역할 어휘 두 벌을 같은 규칙으로 받는다: JWT `super_admin`·`company_admin` = DB `users.user_type` `admin`
 * (로그인 변환 = login-issue.ts: DB admin → company_admin, 그 밖 user·system → company_user).
 * 동기 직접발송(라우트)과 대량 직접발송(워커)이 이 함수 하나로 판정한다 — 갈라지면 관리자 발송이 워커에서만 전량 제외됐다.
 */
export function callbackAssignmentUserId(role: string | null | undefined, userId: string | null | undefined): string | undefined {
  if (role === 'super_admin' || role === 'company_admin' || role === 'admin') return undefined;
  return userId || undefined;
}

/**
 * ★ 2026-11-13 C132(서수란 접수 cmwd74m3u1d94jnsc397ty8bx) — 발신번호 「전체 사용」 조건 한 곳.
 *   발송 판정(getRegisteredCallbackSet)이 SQL 로 쓰고 · 같은 값 범위의 JS 판 = callbackScopeIsAll(슈퍼관리자 사용 범위 칸 · 계약 시험이 둘을 맞춘다).
 */
export function callbackScopeAllSql(alias: string): string {
  return `(${alias}.assignment_scope = 'all' OR ${alias}.assignment_scope IS NULL)`;
}

/**
 * ★ 2026-11-13 C132 — 「전체 사용」 판정의 JS 판(callbackScopeAllSql 과 같은 값 범위: 'all' · NULL · 칸 없음 = 전체 · 그 밖 = 지정).
 *   칸이 없던 옛 스키마에서는 발송 판정이 범위를 보지 않으므로(아래 try/catch) 화면도 undefined = 전체.
 */
export function callbackScopeIsAll(scope: unknown): boolean {
  return scope === 'all' || scope === null || scope === undefined;
}

/**
 * ★ 2026-11-13 C132(Codex 구현 1R) — 등록 원문 → 쓸 수 있는 번호(숫자) 집합. 규격 위반 원문은 뺀다(B-1005 세칙).
 *   발송 판정(getRegisteredCallbackSet)과 슈퍼관리자 사용 범위 칸(describeCallbackUsage)이 **같은 함수**를 쓴다
 *   (옛 화면 SQL 은 숫자만 비교해 규격 위반 원장 행을 「전체(원장)」로 보였다 = 실제 발송은 거절).
 */
export function registeredDigits(phones: unknown[]): Set<string> {
  const out = new Set<string>();
  for (const p of phones) {
    const v = checkCallbackSpec(p);
    if (v.ok) out.add(v.digits);
  }
  return out;
}

/** ★ C132 — 슈퍼관리자 발신번호 목록 SELECT 에 붙이는 배정 사용자 조각(행 별칭 = cn · 이름 순) */
export const CALLBACK_ASSIGNEES_SQL = `COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'loginId', u.login_id, 'userType', u.user_type) ORDER BY u.name, u.login_id)
              FROM callback_number_assignments cna
              JOIN users u ON u.id = cna.user_id
             WHERE cna.callback_number_id = cn.id), '[]'::json) AS assignees`;

export type CallbackUsage = 'ledger' | 'all' | 'assigned' | 'invalid';

/**
 * ★ 2026-11-13 C132(서수란 접수 cmwd74m3u1d94jnsc397ty8bx · Codex 구현 1R) — 발신번호 행마다 「누가 이 번호로 보낼 수 있나」.
 *   규칙 = 발송 판정(getRegisteredCallbackSet)과 같다 · 같은 부품(registeredDigits · callbackScopeIsAll):
 *     번호 d(행 원문의 숫자) ∈ 원장(sender_numbers 활성 · 규격 통과)      → 'ledger'   누구나
 *     d ∈ 전체 사용 행(callback_numbers · 범위 전체 · 규격 통과)          → 'all'      누구나
 *     d ∈ 지정 행(규격 통과)                                              → 'assigned' 그 행들에 배정된 사람(합집합) · 관리자 역할은 언제나(callbackAssignmentUserId)
 *     그 밖(이 번호를 내는 규격 통과 등록이 없다)                          → 'invalid'  아무도 못 쓴다(규격 위반 표기 · 관리자 포함)
 *   행 원문이 규격 위반이어도 같은 숫자의 정상 등록이 있으면 그 등록의 판정을 따른다(발송 판정이 숫자 집합으로 합치므로).
 */
export async function describeCallbackUsage(
  rows: Array<{ id: string; company_id: string | null; phone: string; assignment_scope?: string | null; assignees?: any[] }>,
): Promise<Map<string, { usage_scope: CallbackUsage; assignees: any[] }>> {
  const companyIds = [...new Set(rows.map((r) => r.company_id).filter((v): v is string => !!v))];
  const ledgerByCompany = new Map<string, unknown[]>();
  if (companyIds.length > 0) {
    const ledger = await query(
      `SELECT company_id, phone_number FROM sender_numbers WHERE is_active = true AND company_id = ANY($1::uuid[])`,
      [companyIds],
    );
    for (const l of ledger.rows as any[]) {
      const k = String(l.company_id);
      if (!ledgerByCompany.has(k)) ledgerByCompany.set(k, []);
      ledgerByCompany.get(k)!.push(l.phone_number);
    }
  }
  const byCompany = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = String(r.company_id || '');
    if (!byCompany.has(k)) byCompany.set(k, []);
    byCompany.get(k)!.push(r);
  }
  const out = new Map<string, { usage_scope: CallbackUsage; assignees: any[] }>();
  for (const [companyId, list] of byCompany) {
    const ledgerSet = registeredDigits(ledgerByCompany.get(companyId) || []);
    const allSet = registeredDigits(list.filter((r) => callbackScopeIsAll(r.assignment_scope)).map((r) => r.phone));
    const assignedByDigits = new Map<string, Map<string, any>>();
    for (const r of list) {
      if (callbackScopeIsAll(r.assignment_scope)) continue;
      const v = checkCallbackSpec(r.phone);
      if (!v.ok) continue;
      if (!assignedByDigits.has(v.digits)) assignedByDigits.set(v.digits, new Map());
      const users = assignedByDigits.get(v.digits)!;
      for (const u of Array.isArray(r.assignees) ? r.assignees : []) users.set(String(u?.id ?? `${u?.loginId}|${u?.name}`), u);
    }
    for (const r of list) {
      const d = String(r.phone ?? '').replace(/\D/g, '');
      if (ledgerSet.has(d)) out.set(r.id, { usage_scope: 'ledger', assignees: [] });
      else if (allSet.has(d)) out.set(r.id, { usage_scope: 'all', assignees: [] });
      else if (assignedByDigits.has(d)) {
        const users = [...assignedByDigits.get(d)!.values()]
          .sort((a, b) => String(a?.name ?? '').localeCompare(String(b?.name ?? '')) || String(a?.loginId ?? '').localeCompare(String(b?.loginId ?? '')));
        out.set(r.id, { usage_scope: 'assigned', assignees: users });
      } else out.set(r.id, { usage_scope: 'invalid', assignees: [] });
    }
  }
  return out;
}

/**
 * 회사의 등록 발신번호 집합 (sender_numbers 활성 ∪ callback_numbers, assignment_scope 반영).
 * 정규화(하이픈 제거) 전화번호 Set. filterByIndividualCallback(리스트)·isCallbackRegistered(단건)이 공유.
 */
export async function getRegisteredCallbackSet(
  companyId: string, userId?: string,
  opts: { strict?: boolean; run?: (sql: string, params?: any[]) => Promise<{ rows: any[] }> } = {},
): Promise<Set<string>> {
  // ★ 2026-11-24 strict(확인 판 권한 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §6-2 5) — 배정 칸 확인이 실패하면
  //   회사 전체 목록으로 내려가지 않고 던진다(배정 안 된 번호가 섞이면 안 되는 자리 전용). 기본값 = 지금 동작 그대로.
  //   run = 확인 판 관문이 잠금을 쥔 트랜잭션 연결로 읽을 때(같은 풀의 다른 연결을 기다리지 않게) · 기본 = 전역 query.
  const q = opts.run ?? query;
  // D91: userId가 있으면 assignment_scope 필터 적용 — 'all' 또는 본인 배정된 'assigned'만 허용
  // ★ 2026-10-19 B-1005-5② — 저장 원문을 그대로 읽는다(옛: 하이픈만 빼서 괄호 · 점 · 공백 표기로 등록한 정상 번호가 입력 쪽 숫자와 안 맞아 미등록으로 거절됐다).
  let registeredSql = `
    SELECT phone_number as phone FROM sender_numbers WHERE company_id = $1 AND is_active = true
    UNION SELECT cn.phone as phone FROM callback_numbers cn WHERE cn.company_id = $1
  `;
  const registeredParams: any[] = [companyId];

  if (userId) {
    // assignment_scope 컬럼 존재 시에만 필터 적용 (하위호환)
    try {
      await q(`SELECT assignment_scope FROM callback_numbers LIMIT 0`);
      registeredSql = `
        SELECT phone_number as phone FROM sender_numbers WHERE company_id = $1 AND is_active = true
        UNION SELECT cn.phone as phone FROM callback_numbers cn
        WHERE cn.company_id = $1
          AND (
            ${callbackScopeAllSql('cn')}
            OR EXISTS (
              SELECT 1 FROM callback_number_assignments cna
              WHERE cna.callback_number_id = cn.id AND cna.user_id = $2
            )
          )
      `;
      registeredParams.push(userId);
    } catch (err) {
      // assignment_scope 컬럼 미존재 — 기존 쿼리 유지(strict 면 던진다)
      if (opts.strict) throw err;
    }
  }

  const registeredResult = await q(registeredSql, registeredParams);
  // ★1005 발신번호 규격(세칙) — 규격 이전에 등록된 위반 번호는 등록 번호로 치지 않는다(Codex 1R high · 개별 회신번호가 차감 · 적재까지 가던 구멍).
  //   이 집합을 쓰는 길목(개별 회신번호 필터 · 단건 판정 · 대행 · 스팸 검사)이 전부 여기서 같이 막힌다.
  //   ★ 1019 B-1005-5② — 규격은 저장 원문으로 보고(허용 문자 밖 = 위반 · 종전과 같다) 집합 값은 숫자만(normalizePhone 과 같은 표기).
  return registeredDigits((registeredResult.rows as any[]).map((r) => r.phone));   // ★ C132 화면 사용 범위 칸과 같은 함수
}

/**
 * ★ 2026-10-19 B-1005-5④ — 고정 회신번호 하나를 적재 직전에 다시 판정한다(규격 + 회사 등록).
 *   접수 · 등록 때만 보던 번호를 발송 때도 본다(그 사이 등록이 지워졌거나 규격 이전 위반 번호면 적재 0 · 차감 전).
 *   통과 = null · 아니면 회차 · 캠페인에 남길 사유. 배정 제한은 보지 않는다(동기 고정번호 검사와 같다).
 */
export async function fixedCallbackRejectReason(companyId: string, callback: string): Promise<string | null> {
  const spec = checkCallbackSpec(callback);
  if (!spec.ok) return `회신번호 규격 위반: ${spec.message}`;
  return (await isCallbackRegistered(companyId, spec.digits)) ? null : '회신번호가 등록된 발신번호가 아닙니다(발신번호 관리에서 확인해 주세요)';
}

/**
 * 단건 회신번호가 등록 발신번호인지 판정 — 여정 실행기 등 1건씩 발송하는 경로용.
 * (campaigns/자동발송은 filterByIndividualCallback 리스트 필터 사용.)
 */
export async function isCallbackRegistered(companyId: string, phone: string, userId?: string): Promise<boolean> {
  const norm = normalizePhone(phone || '');
  if (!norm) return false;
  const set = await getRegisteredCallbackSet(companyId, userId);
  return set.has(norm);
}

/**
 * 개별회신번호 제외 사유 에러 응답 생성 — 모든 발송 경로 공통
 *
 * @param callbackMissingCount - callback 미보유 제외 건수
 * @param callbackUnregisteredCount - 미등록 회신번호 제외 건수
 * @returns 에러 응답 객체 (res.json()으로 전달)
 */
export function buildCallbackErrorResponse(
  callbackMissingCount: number,
  callbackUnregisteredCount: number
): {
  error: string;
  callbackMissingCount: number;
  callbackUnregisteredCount: number;
  isCallbackIssue: boolean;
} {
  const reasons: string[] = [];
  if (callbackMissingCount > 0) reasons.push(`회신번호 미보유 ${callbackMissingCount}명`);
  if (callbackUnregisteredCount > 0) reasons.push(`미등록 회신번호 ${callbackUnregisteredCount}명`);
  const reasonText = reasons.length > 0 ? reasons.join(', ') + ' 제외' : '모두 제외됨';

  return {
    error: `발송 대상이 없습니다. (${reasonText})`,
    callbackMissingCount,
    callbackUnregisteredCount,
    isCallbackIssue: callbackMissingCount > 0 || callbackUnregisteredCount > 0,
  };
}

/**
 * ★ D103: 개별회신번호 resolve 컨트롤타워
 * 발송 루프에서 "이 고객/수신자의 회신번호"를 결정하는 유일한 진입점.
 * campaigns.ts AI발송(793), 직접발송(1524,1568), auto-campaign-worker(609)에서
 * 인라인으로 각각 다르게 처리하던 로직을 통합.
 *
 * CT-08 filterByIndividualCallback이 사전 필터링 + customer.callback 세팅 완료한 상태에서,
 * 발송 루프에서 최종 회신번호를 결정.
 *
 * @param customer - 고객/수신자 객체 (callback이 CT-08에서 세팅됨)
 * @param useIndividualCallback - 개별회신번호 사용 여부
 * @param defaultCallback - 기본 회신번호 (캠페인 설정 또는 대표번호)
 * @returns normalizePhone 적용된 최종 회신번호
 */
export function resolveCustomerCallback(
  customer: Record<string, any>,
  useIndividualCallback: boolean,
  defaultCallback: string
): string {
  if (useIndividualCallback && customer.callback) {
    return normalizePhone(customer.callback);
  }
  return normalizePhone(defaultCallback);
}

/**
 * ★ D103: 전화번호 형태 값 판별
 * 숫자+하이픈만으로 구성된 7자리 이상 문자열이 한국 전화번호 패턴에 맞는지 판별.
 * 개별회신번호 드롭다운에서 전화번호 필드만 동적으로 표시하기 위한 컨트롤타워.
 */
export function isPhoneLikeValue(value: any): boolean {
  if (value == null || value === '') return false;
  const str = String(value).trim();
  // 숫자+하이픈+공백+괄호+점만 허용
  const cleaned = str.replace(/[\s\-\(\)\.]/g, '');
  if (!/^\d+$/.test(cleaned)) return false;
  if (cleaned.length < 7 || cleaned.length > 15) return false;
  // ★ D106: 날짜 패턴 제외 (19950301, 20260403 등이 1xxx 대표번호 패턴에 오매칭 방지)
  if (/^(19|20)\d{6}$/.test(cleaned)) return false;
  // 한국 전화번호 패턴: 01X(휴대폰), 02(서울), 03X-06X(지역), 050X(안심), 070(인터넷), 080(수신거부), 1XXX(대표)
  return /^(01[016789]|02|0[3-6]\d|050\d|070|080|1[0-9]{3})/.test(cleaned);
}

/**
 * ★ D103: 전화번호 형태 필드 자동 감지
 * 샘플 데이터에서 각 필드의 값을 검사하여 전화번호 형태인 필드만 반환.
 * enabled-fields API, 직접발송 파일 업로드 등에서 회신번호 드롭다운 필터링에 사용.
 *
 * @param samples - 샘플 데이터 배열 (최대 10건)
 * @param fields - 검사 대상 필드 목록 [{field_key, display_name}]
 * @param excludeKeys - 제외할 필드 키 (기본: ['phone'] — 수신자 번호이므로 회신번호 불가)
 * @returns 전화번호 형태 데이터가 있는 필드 목록
 */
export function detectPhoneFields(
  samples: Record<string, any>[],
  fields: { field_key: string; display_name: string; data_type?: string }[],
  excludeKeys: string[] = ['phone', 'sms_opt_in']
): { field_key: string; display_name: string }[] {
  if (!samples.length || !fields.length) return [];

  return fields.filter(f => {
    if (excludeKeys.includes(f.field_key)) return false;

    // ★ D106: data_type 기반 비-문자열 필드 즉시 제외 (date/number/boolean은 회신번호 불가)
    if ((f as any).data_type && ['date', 'number', 'boolean'].includes(String((f as any).data_type).toLowerCase())) {
      return false;
    }

    // 값이 있는 샘플만 검사
    const values = samples
      .map(s => {
        // custom_fields JSONB 내부 키 지원
        let val = s[f.field_key];
        if (val == null && s.custom_fields && f.field_key.startsWith('custom_')) {
          val = s.custom_fields[f.field_key];
        }
        return val;
      })
      .filter(v => v != null && String(v).trim() !== '');

    if (values.length === 0) return false;

    // 50% 이상이 전화번호 형태면 전화번호 필드로 판정
    const phoneCount = values.filter(v => isPhoneLikeValue(v)).length;
    return phoneCount / values.length >= 0.5;
  });
}

/**
 * 미등록 회신번호 확인 요청 응답 생성 — 발송 전 사용자 확인용
 *
 * 제외 대상이 있지만 발송 가능한 수신자가 남아있을 때,
 * confirmCallbackExclusion 없이 호출하면 이 응답을 반환하여
 * 프론트에서 확인 모달을 띄운 후 재호출하도록 유도한다.
 *
 * @param cbResult - filterByIndividualCallback 결과
 * @param remainingCount - 필터링 후 남은 발송 대상 수
 * @returns 확인 요청 응답 객체
 */
export function buildCallbackConfirmResponse(
  cbResult: CallbackFilterResult,
  remainingCount: number
): {
  callbackConfirmRequired: boolean;
  callbackMissingCount: number;
  callbackUnregisteredCount: number;
  unregisteredDetails: UnregisteredCallbackDetail[];
  remainingCount: number;
  message: string;
} {
  const reasons: string[] = [];
  if (cbResult.callbackMissingCount > 0) reasons.push(`회신번호 미보유 ${cbResult.callbackMissingCount}명`);
  if (cbResult.callbackUnregisteredCount > 0) reasons.push(`미등록 회신번호 ${cbResult.callbackUnregisteredCount}명`);

  return {
    callbackConfirmRequired: true,
    callbackMissingCount: cbResult.callbackMissingCount,
    callbackUnregisteredCount: cbResult.callbackUnregisteredCount,
    unregisteredDetails: cbResult.unregisteredDetails,
    remainingCount,
    message: `${reasons.join(', ')} 제외 후 ${remainingCount}명에게 발송됩니다.`,
  };
}
