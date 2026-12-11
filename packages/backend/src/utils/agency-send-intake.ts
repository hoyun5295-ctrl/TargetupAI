/**
 * utils/agency-send-intake.ts — 대행발송 접수 코어 CT (★2026-08-26 §18 승격)
 *
 * `routes/agency-send.ts`에 있던 접수 생성 코어(`createRequestCore`)와 원스텝 분석(`analyzeOneStep`)을
 * **원본 복사**로 승격했다(설계서 §18-2 · 회의론자 필수 조건 5 = 라우트 쪽 정의 삭제 + 잔존 0 grep).
 * 입구 = ①화면 접수 ②요청서 원스텝 ③이메일 접수 워커. 입구가 늘어도 검증·트랜잭션은 이 한 곳이다.
 *
 * ⛔ 워커가 라우트를 import하는 방향 금지 — 그래서 이 파일이 있다. 라우트는 이 CT를 import한다.
 * ⛔ 리드타임은 코어가 집행한다(`pre.minLeadMinutes` · 회의론자 필수 조건 1). 어댑터(이메일 워커)에
 *   시각 판정 코드를 두지 않는다 — 입구별 값이 갈라져도(★0826(6) 현재는 40분 통일)
 *   판정 구현은 `validateRequestedAt` 한 벌이다.
 * ⛔ 확정 경로에서 AI를 부르지 마라(§17-6 계약) — `analyzeOneStep(aiSuggest=false)`가 그 게이트다.
 */
import pool, { query } from '../config/database';
import { prepareAgencyText, prepareAgencyCopy, createAgencyRecipientCleaner, mergeAgencyCharNotes, agencyCharNotice, EMPTY_AGENCY_CHAR_NOTES, type AgencyCharNotes } from './agency-send-chars';   // ★ 2026-11-06 C109 D1 대행 글 준비 CT
import { agencyOptOutNotice, loadAgencyOpt080, agencyAdTextApplies, agencyAdTextForSource } from './agency-send-optout';   // ★ 2026-11-13 C130 수신거부 줄 겹침 안내
import { getRegisteredCallbackSet, isCallbackRegistered } from './callback-filter';
import { validateMmsPayload } from './mms-validator';
import { alignMmsImageNames } from './mms-image-util';
import {
  parseAgencyRequestForm, parseAgencyRecipientList, pickPhoneColumn, resolveCallbackPlan, matchHeader,
  hasRecipientSheet, MAX_LIST_ROWS, unreadableAgencyForm, pickStoreCallbackColumn,
  type AgencyFormError, type CallbackPlan,
} from './agency-send-form';
// ★ 2026-09-26 한줄로 V2 S1-H03 — 엑셀 파싱은 별도 프로세스(CT)
import { parseAgencyFilesIsolated, planAgencyWorkbookIsolated } from './agency-send-parse-isolated';
import { normalizePhone, normalizeAgencyPhone } from './normalize-phone';
import { isAcceptablePhoneDigits, pickPhonesWithinWidth } from './column-width';   // ★ C163 번호 칸 폭 판정 한 곳(R108)
import { validateRequestedAt } from './agency-send-state';
import { buildSlotPlan, extractAgencyVars, resolveVarColumns, toStoredVars } from './agency-send-vars';
// ★ 2026-11-25 대행 접수 실수 잡기 · 한 파일 여러 건(설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md)
import {
  findAgencyBlanks, matchBlankColumns, findSuffixDup, countEmptyVarRows, convertBracketVars, applySlotFills,
  agencyBlankIntakeLines, blankLabel, type AgencyBlank, type BlankColumnCandidate, type SlotFill,
} from './agency-send-blanks';

import { findVarTokens } from './var-tokens';
import { agencyUnitLabel } from './agency-send-workbook';
// ★ 2026-09-26 한줄로 V2 R1-08 — SMS/LMS는 실제로 나가는 문장의 바이트로(조립 CT 한 벌)
import { measureAgencyMaxSmsBytes } from './agency-send-preview';
import { likePattern } from './customer-timeline';   // ★ C142 검색어 LIKE escape CT
import { isYmd } from './plan-term-calc';   // ★ C142 날짜 모양 CT
import { buildDateRangeFilter } from './stats-aggregation';   // ★ C142 서울 날짜 범위 CT
import { SMS_MAX_BYTES } from './message-byte';
import { suggestVarColumnsWithAi } from './ai-column-mapper';
import { SEND_HOURS } from '../config/defaults';

// ★2026-09-12 접수 1건 수신자 상한(3만)을 없앴다. 근거는 "엑셀 업로드 권장값"이라는 관례였고,
//   실제로 막던 것은 적재가 앱 메모리를 거치는 구조였다. 그 구조를 DB 안 복사로 바꿔 상한이 필요 없다.
//   남은 실질 상한은 파서의 행 상한(`MAX_LIST_ROWS`) 하나이고, 그것도 다음 단계에서 없앤다.
export const MAX_CONTENT = 2000;
/**
 * 수신자 INSERT 한 문장에 넣을 행 수.
 * ⛔ PostgreSQL 바인드 파라미터 상한은 65535다. 행마다 3~4개를 쓰므로(★2026-09-12 회신번호 컬럼이 있으면 4개)
 *   큰 명단을 한 문장에 넣으면 상한을 넘긴다(적재가 통째로 실패한다).
 *   나눠 넣되 **한 트랜잭션 안**에서 처리해 부분 적재를 만들지 않는다. 2000행 × 4 = 8000으로 상한 안이다.
 */
const RECIPIENT_INSERT_CHUNK = 2000;
/** 테스트 문자를 받을 담당자 수 상한. 그 이상은 실수로 명단을 넣은 것이다 */
export const MAX_MANAGER_PHONES = 10;
/** ★ 2026-11-25 C163(R108) 적은 담당자 번호가 모두 번호 칸(20자)을 넘을 때(테스트 명단으로 넘어가지 않는다) */
export const MANAGER_PHONE_TOO_LONG_ERROR = '담당자 휴대폰 번호가 너무 깁니다. 번호를 확인해 주세요.';
/**
 * 회신번호 종류 상한.
 * ★2026-09-12 근거가 바뀌었다. 종전(20)은 "접수가 그만큼 나뉘어 사람이 승인할 수 없다"였는데,
 * 접수를 나누지 않게 되어 승인 부담이 사라졌다. 지금 남은 목적은 **열을 잘못 지정한 파일 방어** 하나다
 * (고객 전화번호 열을 회신번호로 적으면 종류가 명단 크기만큼 생기며 집계·등록 조회 자원을 태운다).
 * 매장 수가 그 아래인 현실을 감안한 방어선이고, 실질 상한은 회사에 등록된 발신번호다(미등록은 반려).
 */
export const MAX_CALLBACK_GROUPS = 500;

/**
 * 회사 발송 허용 시간(없으면 CT 기본값).
 *
 * ⛔ 광고면 플랫폼 창(`SEND_HOURS`)과 **겹치는 구간**만 쓴다. 회사 설정이 그보다 넓어도 광고는
 *   야간 제한(정보통신망법)에 걸려 예약 단계에서 거절된다. 접수에서 안 막으면 담당자는
 *   발송 2시간 전에야 "나가지 않았다"를 알게 된다(★2026-08-23).
 */
export async function loadSendWindow(companyId: string, isAd: boolean): Promise<{ startHour: number | null; endHour: number | null }> {
  let startHour: number | null = null;
  let endHour: number | null = null;
  try {
    const r = await query(`SELECT send_start_hour, send_end_hour FROM companies WHERE id = $1`, [companyId]);
    const row = r.rows[0] || {};
    startHour = row.send_start_hour != null ? Number(row.send_start_hour) : null;
    endHour = row.send_end_hour != null ? Number(row.send_end_hour) : null;
  } catch {
    startHour = null;
    endHour = null;
  }
  if (!isAd) return { startHour, endHour };
  return {
    startHour: Math.max(startHour ?? SEND_HOURS.start, SEND_HOURS.start),
    endHour: Math.min(endHour ?? SEND_HOURS.end, SEND_HOURS.end),
  };
}

/**
 * 접수의 회신번호 중 **지금** 등록되지 않은 번호(★2026-09-13(3) · 대행 등재분 ③).
 * 발송 직전 재검증(워커)과 시각·문안 변경(라우트)이 같은 판정 한 벌을 쓴다. 판정 함수는 접수 때와 같은
 * `getRegisteredCallbackSet`(같은 회사·같은 접수자)라 등록된 번호가 새로 막히지 않는다.
 * 대표 번호도 함께 본다(고정 번호 방식은 그 번호 하나로 나간다).
 * @returns rowCallbacks = 수신자 행의 고객별 번호(중복 제거 · 저장 컬럼이 없으면 빈 배열) · missing = 미등록 번호
 */
/**
 * ★2026-10-16 수신자 행에 실린 고객별 회신번호(중복 제거). 하나라도 있으면 **수신자별 번호 방식**으로 나간다(워커 적재 판정).
 * 승인의 발신 인증 키(3.5)도 이 판정 하나를 쓴다 — 발송 방식과 다른 번호를 인증하지 않게(설계서 2026-10-16 최종 검증 7).
 */
export async function loadRequestRowCallbacks(requestId: string): Promise<string[]> {
  if (!(await hasAgencyColumn(pool, 'callback', 'agency_send_recipients'))) return [];
  return (await query(
    `SELECT DISTINCT callback FROM agency_send_recipients WHERE request_id = $1::uuid AND callback IS NOT NULL`,
    [requestId],
  )).rows.map((r: any) => String(r.callback));
}

export async function findUnregisteredRequestCallbacks(req: {
  id: string; company_id: string; created_by: string | null; callback_number: string | null;
}): Promise<{ rowCallbacks: string[]; missing: string[] }> {
  const rowCallbacks = await loadRequestRowCallbacks(req.id);
  const primary = normalizePhone(String(req.callback_number || ''));
  const toVerify = [...new Set([...rowCallbacks, ...(primary ? [primary] : [])])];
  if (toVerify.length === 0) return { rowCallbacks, missing: [] };
  const registered = await getRegisteredCallbackSet(req.company_id, req.created_by || undefined);
  return { rowCallbacks, missing: toVerify.filter((cb) => !registered.has(cb)) };
}

/** 미등록 회신번호 안내 문장(접수·시각 변경·문안 수정이 같은 문장 · 번호 20개까지) */
export function unregisteredCallbackError(missing: string[]): string {
  return `등록되지 않은 회신번호가 있습니다: ${missing.slice(0, 20).join(', ')}${missing.length > 20 ? ` 외 ${missing.length - 20}개` : ''}. 발신번호 등록을 먼저 해 주세요.`;
}

/** 실제로 나가는 회신번호 종류(화면 표시 재료) */
export interface AgencyCallbackKinds {
  /** 종류 수(0 = 수신자 없음 또는 모름) */
  callbackKinds: number;
  /** 한 종류일 때 그 번호(대표 번호와 다를 수 있다) */
  callbackSole: string | null;
}

/**
 * 수신자 번호들 → 실제로 나가는 번호 종류(★2026-09-13(3) · 대행 등재분 ②).
 * ⛔ 번호가 빈 행은 **발송과 같은 규칙으로** 대표 번호로 센다(`resolveCustomerCallback` 폴백 · Codex 4R medium).
 * ⛔ 종류가 하나여도 대표 번호와 같다고 가정하지 않는다(재접수에서 대표 번호만 바꾸면 A 한 종류 + 대표 C · 적대검토 2R).
 * 규칙은 아래 `loadAgencyCallbackKinds`의 SQL과 같다(COALESCE(callback, 대표 번호, '')).
 */
export function countCallbackKinds(callbacks: Array<string | null | undefined>, primary: string | null): AgencyCallbackKinds {
  const kinds = new Set(callbacks.map((cb) => cb || primary || ''));
  return { callbackKinds: kinds.size, callbackSole: kinds.size === 1 ? ([...kinds][0] || null) : null };
}

/**
 * 고객별 회신번호 저장 컬럼이 생긴 날(★2026-09-12 ALTER 실행완료 · SCHEMA.md agency_send_recipients 절).
 * 이 날 이전에 만든 접수는 수신자 행에 번호가 없어 전부 대표 번호로 나갔다 → 수신자 행을 세지 않는다.
 * 경계일 당일은 세는 쪽에 둔다(ALTER 시각 이전 접수를 세어도 결과는 같다).
 */
const RECIPIENT_CALLBACK_SINCE = new Date('2026-09-12T00:00:00+09:00').getTime();

/**
 * 목록·상세·승인 화면이 보일 회신번호 종류(★2026-09-13(3) · 대행 등재분 ②: 승인 링크 화면만 알고 목록·상세는 대표 번호 하나만 보였다).
 * 읽는 순서: ①접수 이력(`received` payload) 스냅숏 = 수신자 행은 접수 뒤 바뀌지 않아 그때 센 값이 곧 사실이다(큰 명단을 매번 세지 않는다)
 * ②스냅숏이 없는 옛 접수 중 컬럼이 생기기 전 접수 = 대표 번호 한 종류 ③그 밖(0912~배포 전 접수) = 수신자 행을 센다.
 * 실패해도 화면을 막지 않는다(그 접수는 결과에 없고 화면은 대표 번호를 보인다).
 */
export async function loadAgencyCallbackKinds(
  requests: Array<{ id: string; callback_number: string | null; created_at: string | Date | null }>,
): Promise<Map<string, AgencyCallbackKinds>> {
  const out = new Map<string, AgencyCallbackKinds>();
  if (requests.length === 0) return out;
  try {
    const snap = await query(
      `SELECT DISTINCT ON (request_id) request_id, payload FROM agency_send_events
        WHERE request_id = ANY($1::uuid[]) AND kind = 'received' AND payload ? 'callbackKinds'
        ORDER BY request_id, created_at ASC`,
      [requests.map((r) => r.id)],
    );
    for (const s of snap.rows) {
      out.set(String(s.request_id), {
        callbackKinds: Number(s.payload?.callbackKinds) || 0,
        callbackSole: s.payload?.callbackSole ? String(s.payload.callbackSole) : null,
      });
    }
    const toCount: string[] = [];
    for (const r of requests) {
      if (out.has(r.id)) continue;
      const createdAt = r.created_at ? new Date(r.created_at).getTime() : NaN;
      if (Number.isFinite(createdAt) && createdAt < RECIPIENT_CALLBACK_SINCE) {
        out.set(r.id, countCallbackKinds([null], r.callback_number));
      } else {
        toCount.push(r.id);
      }
    }
    if (toCount.length > 0 && await hasAgencyColumn(pool, 'callback', 'agency_send_recipients')) {
      const counted = await query(
        `SELECT r.request_id, COUNT(DISTINCT COALESCE(r.callback, q.callback_number, ''))::int AS n,
                MIN(COALESCE(r.callback, q.callback_number, '')) AS sole
           FROM agency_send_recipients r
           JOIN agency_send_requests q ON q.id = r.request_id
          WHERE r.request_id = ANY($1::uuid[])
          GROUP BY r.request_id`,
        [toCount],
      );
      for (const c of counted.rows) {
        const n = Number(c.n) || 0;
        out.set(String(c.request_id), { callbackKinds: n, callbackSole: n === 1 ? (String(c.sole || '') || null) : null });
      }
    }
  } catch (err: any) {
    console.warn('[agency-send] 회신번호 종류 조회 실패(표시 생략):', err?.message);
  }
  return out;
}

/**
 * ★0826(적대 2R) source 컬럼 존재 탐지 — 배포(코드) → DDL 순서에서 기존 입구가 죽지 않으면서도
 * 화면('screen')·원스텝('one_step') 라벨이 살아야 한다. 컬럼이 없으면 INSERT에서 빼고(DEFAULT 없음이므로
 * 그냥 구식 문장), 있으면 싣는다. 음성 결과는 5분 TTL로 재탐지한다(DDL이 재기동 없이 적용되는 창 대비).
 */
const columnCache = new Map<string, { value: boolean; checkedAt: number }>();
/**
 * ★2026-09-05 §21-3 (2) 메일 워커의 중복 대조도 같은 탐지를 쓴다 — 판정 두 벌 금지(인라인 재정의 금지)
 * ★2026-09-12 수신자 테이블(`agency_send_recipients.callback`)도 같은 탐지를 쓰므로 대상 테이블을 받는다.
 *   기본값은 종전 그대로 `agency_send_requests`라 기존 호출부의 동작은 바뀌지 않는다.
 *   ⛔ 캐시 키에 테이블을 넣는다 — 두 테이블에 같은 이름 컬럼이 있으면 한쪽 판정이 다른 쪽을 덮는다.
 */
export async function hasAgencyColumn(
  client: any,
  column: string,
  table: 'agency_send_requests' | 'agency_send_recipients' | 'agency_send_email_intake' | 'spam_filter_tests' | 'email_campaigns' | 'agency_send_mail_holds' | 'agency_send_hold_notices' = 'agency_send_requests',   // ★ 2026-11-13 C130 메일 원장 회신 본문 칸 · ★1124 확인 판 diag_of(spam-diag hasDiagColumn) · ★1203 이메일 발송 기준 시각 send_base_at(email-channel sendEmailCampaign · C172-DDL-2)
): Promise<boolean> {
  const now = Date.now();
  const key = `${table}.${column}`;
  const hit = columnCache.get(key);
  if (hit && (hit.value || now - hit.checkedAt < 5 * 60 * 1000)) return hit.value;
  // ⛔ 조회가 **실패**하면 캐시하지 않고 그대로 던진다(★2026-09-13 Codex 적대 high).
  //   종전에는 실패도 "컬럼 없음"으로 5분 굳혀, 컬럼이 이미 있는데도 그동안 고객별 회신번호를 빼고 접수·적재했다
  //   (A·B 번호 명단이 대표 번호 A 하나로 나간다). 컬럼이 **정말 없을 때만** 없음이다.
  const r = await client.query(
    `SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`,
    [table, column],
  );
  columnCache.set(key, { value: r.rows.length > 0, checkedAt: now });
  return r.rows.length > 0;
}

/**
 * ★ 2026-11-13 C130(Codex 설계 1R #2) — 칸 판정 캐시 한 칸 지우기. 「있음」 캐시는 만료가 없어서, 칸이 없는 스키마로 돌아간 뒤
 *   그 칸을 싣는 문장이 42703 으로 실패하면 부르는 쪽이 이것으로 지우고 종전 문장으로 한 번 더 간다(다음 판정 = 새로 조회).
 */
export function forgetAgencyColumn(
  column: string,
  table: 'agency_send_requests' | 'agency_send_recipients' | 'agency_send_email_intake' | 'agency_send_mail_holds' | 'agency_send_hold_notices' = 'agency_send_requests',
): void {
  columnCache.delete(`${table}.${column}`);
}

/**
 * ★ 2026-11-13 C132 — 접수 행에 넣을 광고 표기 정책(agency_send_requests.ad_text · C132-DDL-2).
 *   칸이 없으면 null = 행이 NULL 로 남는다 = 종전 표기 — 재는 값 · 넣는 값 · 안내가 **같은 값**을 써야 해서(바이트 판정이 발송 글과 갈리지 않게) 한 곳에서 정한다.
 *   run = 그 자리의 연결(트랜잭션 안이면 그 연결 · 밖이면 풀) — 바깥 트랜잭션이 연결을 쥔 채 풀을 다시 기다리지 않게.
 */
export async function agencyAdTextValue(run: any, source: string | null | undefined): Promise<boolean | null> {
  return (await hasAgencyColumn(run, 'ad_text')) ? agencyAdTextForSource(source) : null;
}

/**
 * ★ 2026-11-13 C130(남지현 접수 cmwd365ga1co9jnscho414cx1) — 슈퍼관리자 메일 접수 관제의 「최근 반려 · 오류 20건」(회신 제목 · 본문 포함).
 *   칸(C130-DDL-1) 확인이 던지면 없음 취급 · 칸을 싣는 SELECT 가 42703 이면 캐시를 지우고 종전 SELECT 한 번
 *   (관제 전체가 null 로 사라지지 않게 · Codex 설계 1R #2). 그 밖 오류는 그대로 던진다(호출부 = 관제 묶음의 catch).
 */
export async function readRecentRejectedIntakes(filter?: { q?: string | null; from?: string | null; to?: string | null }): Promise<{ rows: any[]; replyBodyReady: boolean; truncated: boolean }> {
  // ★ 2026-12-10 C183(설계서 docs/2026-12-10-agency-mail-locked-excel-design.md §3-9 · §5) — 보류 표 두 개가 준비됐으면 암호 대기(held) 줄 +
  //   줄 표시 둘(locked = 잠긴 첨부 · notice_lost = 직원 알림 못 감) · 준비 판정 뒤 표가 사라져 42P01 이면 캐시를 지우고 오늘 몸 그대로 한 번.
  let holds = false;
  try { holds = await agencyHoldTablesReady(); } catch { holds = false; }
  if (!holds) return readRejectedIntakesBody(filter, false);
  try {
    return await readRejectedIntakesBody(filter, true);
  } catch (err: any) {
    if (err?.code !== '42P01') throw err;
    forgetAgencyColumn('gen', 'agency_send_mail_holds');
    forgetAgencyColumn('kind', 'agency_send_hold_notices');
    return readRejectedIntakesBody(filter, false);
  }
}

/** ★ 2026-12-10 C183 — 잠긴 첨부 보류 표 두 개 준비(C183-DDL-1 끝 줄 · 캐시) · 봉인 열쇠와 무관(이미 생긴 보류 이력을 읽는 자리가 쓴다) */
export async function agencyHoldTablesReady(): Promise<boolean> {
  return (await hasAgencyColumn(pool, 'gen', 'agency_send_mail_holds')) && (await hasAgencyColumn(pool, 'kind', 'agency_send_hold_notices'));
}

/** 반려 · 오류 목록 몸(withHolds = 거짓이면 C183 앞 SQL 글자 그대로) */
async function readRejectedIntakesBody(filter: { q?: string | null; from?: string | null; to?: string | null } | undefined, withHolds: boolean): Promise<{ rows: any[]; replyBodyReady: boolean; truncated: boolean }> {
  // ★ 2026-11-17 C142(남지현 접수 「접수 날짜 · 회사 등 상세 검색」) — 거르기 = 회사명 · 보낸 주소(검색어) · 받은 날짜(서울 날짜 범위) · 상한 200 + 넘으면 truncated
  //   거르기 없음 = 종전 그대로(최근 20 · 관제 응답) · 검색어 LIKE 는 % _ \ 를 escape(likePattern) · 날짜 = buildDateRangeFilter(서울 자정 경계)
  const like = likePattern(filter?.q);
  const from = filter && isYmd(filter.from) ? filter.from : undefined;
  const to = filter && isYmd(filter.to) ? filter.to : undefined;
  const filtered = Boolean(like || from || to);
  const params: any[] = [];
  let where = withHolds ? `i.status IN ('rejected', 'failed', 'held')` : `i.status IN ('rejected', 'failed')`;
  if (like) { params.push(like); where += ` AND (c.company_name ILIKE $${params.length} OR i.from_email ILIKE $${params.length})`; }
  const dr = buildDateRangeFilter('i.claimed_at', from, to, params.length + 1);
  where += dr.sql;
  params.push(...dr.params);
  const limit = filtered ? REJECTED_FILTER_LIMIT + 1 : 20;
  const holdCols = withHolds
    ? `, i.status, EXISTS (SELECT 1 FROM agency_send_mail_holds h WHERE h.intake_id = i.id) AS locked`
      + `, EXISTS (SELECT 1 FROM agency_send_hold_notices n WHERE n.intake_id = i.id AND n.status IN ('alerting', 'gave_up')) AS notice_lost`
    : '';
  const sql = (withBody: boolean) => `SELECT i.uidl, i.from_email, i.reason, i.reply_status, i.claimed_at, i.decided_at, c.company_name${withBody ? ', i.reply_subject, i.reply_text' : ''}${holdCols}
       FROM agency_send_email_intake i
       LEFT JOIN companies c ON c.id = i.company_id
      WHERE ${where}
      ORDER BY i.claimed_at DESC LIMIT ${limit}`;
  const cut = (rows: any[]) => ({ rows: filtered ? rows.slice(0, REJECTED_FILTER_LIMIT) : rows, truncated: filtered && rows.length > REJECTED_FILTER_LIMIT });
  let ready = false;
  try { ready = await hasAgencyColumn(pool, 'reply_text', 'agency_send_email_intake'); } catch { ready = false; }
  try {
    return { ...cut((await query(sql(ready), params)).rows), replyBodyReady: ready };
  } catch (err: any) {
    if (!(ready && err?.code === '42703')) throw err;
    forgetAgencyColumn('reply_text', 'agency_send_email_intake');
    return { ...cut((await query(sql(false), params)).rows), replyBodyReady: false };
  }
}
/** ★ C142 — 거른 반려 목록 상한(관리자 화면이 쪽으로 나눈다 · 넘으면 「기간을 좁혀 주세요」) */
export const REJECTED_FILTER_LIMIT = 200;

/**
 * ★ 2026-11-06 C109 D1(Codex 설계 2R #3) — 트랜잭션 안 이력 쓰기(실패를 삼키지 않는다 = 접수 · 문안 수정째 롤백).
 *   쓰는 곳 = 글자 정리 이력(content_cleaned · recipients_cleaned)만 · 그 밖 이력은 logEvent(실패해도 본 흐름 계속) 그대로.
 */
export async function logEventTx(run: { query: (sql: string, params?: any[]) => Promise<any> }, requestId: string, kind: string, payload: Record<string, any> = {}): Promise<void> {
  await run.query(`INSERT INTO agency_send_events (request_id, kind, payload) VALUES ($1::uuid, $2, $3::jsonb)`,
    [requestId, kind, JSON.stringify(payload)]);
}

/** 글자 정리 이력 두 종류(접수 · 문안 수정이 같은 트랜잭션에서 부른다 · 줄이 없으면 쓰지 않는다 · 수정은 force 로 빈 줄도 남긴다) */
export async function logCharCleanedTx(
  run: { query: (sql: string, params?: any[]) => Promise<any> }, requestId: string, notes: AgencyCharNotes, opts: { forceContent?: boolean; contentOnly?: boolean } = {},
): Promise<void> {
  if (opts.forceContent || notes.content.length > 0) await logEventTx(run, requestId, 'content_cleaned', { lines: notes.content });
  if (!opts.contentOnly && notes.recipients.count > 0) await logEventTx(run, requestId, 'recipients_cleaned', { count: notes.recipients.count, lines: notes.recipients.examples });
}

export async function logEvent(requestId: string, kind: string, payload: Record<string, any> = {}): Promise<void> {
  try {
    await query(`INSERT INTO agency_send_events (request_id, kind, payload) VALUES ($1::uuid, $2, $3::jsonb)`,
      [requestId, kind, JSON.stringify(payload)]);
  } catch (err: any) {
    console.warn('[agency-send] 이력 기록 실패(본 흐름은 계속):', err?.message);
  }
}

// ════════════════════════════════════════════════════════════
// 접수 생성 코어 — 검증·트랜잭션·이력이 전부 여기 있다 (★2026-08-25(3) 추출 · 0826 승격)
//   입구 = ①화면 접수(POST /) ②요청서 원스텝(POST /one-step, 회신번호 열 방식이면 여러 번)
//   ③이메일 접수 워커. 입구가 늘어도 검증은 이 한 곳이다.
// ════════════════════════════════════════════════════════════
export type CreateCoreResult =
  // ★2026-09-13(3) callbackKinds = 이 접수가 실제로 나갈 회신번호 종류(외부 트랜잭션 입구는 received 이력에 싣는다)
  // ★ 2026-11-06 C109 D1 — notice = 보낼 수 없는 글자를 빼거나 바꾼 알림 줄(없으면 [] · 화면 · 원스텝 · 메일 회신이 보인다)
  | { ok: true; request: any; callbackKinds: AgencyCallbackKinds; notice: string[] }
  | { ok: false; status: number; error: string; code?: string };

export async function createRequestCore(
  auth: { companyId: string; userId: string },
  input: any,
  /** 외부 트랜잭션(원스텝 다건 생성). 주어지면 BEGIN·COMMIT·이력은 호출부가 소유한다 */
  extClient?: any,
  /**
   * 사전 조회 컨텍스트(★Codex 적대 2R) — 외부 트랜잭션이 연결을 쥔 채 코어가 전역 풀을 다시 기다리면
   * 동시 요청이 풀을 서로 기다리다 말라붙는다. 원스텝은 트랜잭션을 열기 **전에** 같은 함수로 조회해
   * 여기로 넘긴다. 검증 규칙 자체는 그대로 코어가 집행한다.
   * `minLeadMinutes`(★0826 §18) = 입구별 최소 리드타임. 비우면 화면 기본(180). 이메일 워커는 240을 넘긴다.
   */
  pre?: {
    registeredSet?: Set<string>; window?: { startHour: number | null; endHour: number | null }; minLeadMinutes?: number;
    /** ★ 2026-09-26 R1-08 — 트랜잭션 밖에서 미리 잰 SMS 최장 바이트(원스텝·메일). 없으면 코어가 잰다(자체 트랜잭션 전이라 풀 대기 안전) */
    maxSmsBytes?: number | null;
    /**
     * ★ 2026-11-06 C109 — 분석 단계(원스텝 · 메일)가 이미 정리한 글자 알림(서버가 만든 값만 · 화면 요청 본문의 값은 받지 않는다 =
     *   담당자 승인 요청 문자 줄에 실리는 이력이라 바깥 글이 들어오면 안 된다)
     */
    charNotes?: AgencyCharNotes;
    /**
     * ★ 2026-11-13 C130 — 수신거부 줄 겹침 안내에 쓸 080(loadAgencyOpt080 · 바깥 트랜잭션을 열기 **전에** 읽어 넘긴다).
     *   없으면 = 자체 트랜잭션 입구(화면 접수)는 커밋 뒤 코어가 읽고 · 바깥 트랜잭션 입구는 '' (풀을 다시 기다리지 않는다).
     */
    opt080?: string;
  },
): Promise<CreateCoreResult> {
  // ★ 2026-11-06 C109 D1 · D5(뿌리 R68) — 쓰는 자리 판정(모든 검사 앞): 뺌 · 바꿈 = 적용 + 알림 · 막음 · 토큰 안 글자 · 정리 후 빈 값 = 반려 · 명단 값 같은 규칙.
  //   분석 단계(원스텝 · 메일)가 이미 정리했으면 여기서는 찾는 것 0(알림은 input.charNotes 로 와서 합친다 · 덮지 않는다) · 빈 문안 = 아래 빈 값 판정 그대로.
  const prep = prepareAgencyText({
    content: input?.content == null ? '' : String(input.content),
    subject: input?.subject == null ? null : String(input.subject),
    recipients: Array.isArray(input?.recipients) ? input.recipients : [],
  });
  if (!prep.ok) return { ok: false, status: prep.status, error: prep.error, code: prep.code };
  const charNotes = mergeAgencyCharNotes(pre?.charNotes, prep.notes);
  input = {
    ...(input || {}), content: prep.content,
    ...(input?.subject == null ? {} : { subject: prep.subject }),
    ...(Array.isArray(input?.recipients) ? { recipients: prep.recipients } : {}),
  };
  const {
    messageType = 'SMS', subject, content, isAd = false, callbackNumber,
    managerPhone, managerPhones, requestedAt, mmsImagePaths, fileName, phoneColumn, varMapping,
    recipients,
    /**
     * ★2026-09-10 이미지 원본 파일명(경로와 같은 순서 · 표시 전용 · 임은지 접수). 상세 미리보기가 이 이름을 보인다.
     * ⛔ 경로 배열(mmsImagePaths)은 문자열 그대로 둔다 — 발송 배관이 그것을 읽는다(불변 23).
     */
    mmsImageNames,
    /**
     * 접수 출처(★0826 §18 · 'screen' | 'one_step' | 'email'). ⛔ 배포 순서 안전 규약(회의론자 필수 8 · 적대 2R 정정):
     * 컬럼 존재를 탐지(hasSourceColumn)해 **있을 때만** INSERT에 싣는다 — DDL 전에 코드가 떠도 전 입구가 안 죽고,
     * DDL 후에는 화면·원스텝·이메일 전부 제 라벨을 갖는다(비우면 원스텝이 '직접 입력'으로 남는 결함이 있었다).
     */
    source = 'screen',
  } = input || {};

  // ── 문안
  const body = String(content || '').trim();
  if (!body) return { ok: false, status: 400, error: '보낼 문안을 입력해 주세요.' };
  if (body.length > MAX_CONTENT) return { ok: false, status: 400, error: `문안은 ${MAX_CONTENT}자까지 넣을 수 있습니다.` };

  // 문안 변수는 직접발송과 같은 주소록 슬롯 네 칸에 얹는다(치환 CT가 하나여야 하므로).
  // ⛔ 발송 직전에 조용히 잘리면 안 되므로 접수에서 막는다.
  const plan = buildSlotPlan(body);
  if (!plan.ok) return { ok: false, status: 400, error: plan.error || '문안 항목이 너무 많습니다.', code: 'TOO_MANY_VARS' };

  // ★ 2026-09-26 한줄로 V2 R1-08(Codex 8차 2R 구조 정정) — 'AUTO' = 화면이 유형을 확정하지 않고 코어에 맡긴다.
  //   이미지 = MMS · 제목 = LMS(SMS에는 제목이 실리지 않는다 · 사용자 선택) · 그 밖은 아래에서 **실제로 넣을 수신자로** 잰 바이트로 정한다.
  //   화면 추정값이 유형을 굳히면(응답 전·실패) SMS 안인 문안이 LMS로 접수·과금됐다(1R·2R high 같은 뿌리).
  let type = String(messageType).toUpperCase();
  if (!['SMS', 'LMS', 'MMS', 'AUTO'].includes(type)) {
    return { ok: false, status: 400, error: '보낼 수 있는 형식이 아닙니다.' };
  }
  if (type === 'AUTO') {
    if (Array.isArray(mmsImagePaths) && mmsImagePaths.length > 0) type = 'MMS';
    else if (String(subject || '').trim()) type = 'LMS';
  }
  if ((type === 'LMS' || type === 'MMS') && !String(subject || '').trim()) {
    return { ok: false, status: 400, error: '제목을 입력해 주세요.' };
  }
  const subjectVars = extractAgencyVars(String(subject || ''));
  if (subjectVars.length > 0) {
    return {
      ok: false, status: 400, code: 'SUBJECT_VARS',
      error: `제목에는 항목을 넣을 수 없습니다: ${subjectVars.map((v) => `%${v}%`).join(' ')}. 제목은 모든 수신자에게 같은 문장으로 나갑니다.`,
    };
  }
  // MMS는 이미지가 본체다. 0장이면 통신사가 파일 오류로 버린다(2026-04-21 9007 선례)
  const images = Array.isArray(mmsImagePaths) ? mmsImagePaths : [];
  const mmsCheck = validateMmsPayload(type === 'AUTO' ? 'SMS' : type, images, auth.companyId);
  if (!mmsCheck.ok) return { ok: false, status: 400, error: mmsCheck.error || '이미지 구성을 확인해 주세요.', code: mmsCheck.code };

  // ── 발신번호(회사에 등록된 것만)
  const callback = normalizePhone(String(callbackNumber || ''));
  if (!callback) return { ok: false, status: 400, error: '보내는 번호를 골라 주세요.' };
  const callbackOk = pre?.registeredSet ? pre.registeredSet.has(callback) : await isCallbackRegistered(auth.companyId, callback, auth.userId);
  if (!callbackOk) {
    return { ok: false, status: 400, error: '등록되지 않은 보내는 번호입니다. 발신번호 등록을 먼저 해 주세요.' };
  }

  // ── 담당자 번호(테스트 문자를 받을 곳). **여러 명일 수 있다**(Harold 2026-08-23)
  const managerRaw: any[] = Array.isArray(managerPhones) ? managerPhones : [managerPhone];
  // 0 유실 복원 포함(★0826 §18-4 · 엑셀 숫자 셀 대비)
  // ★ 2026-11-25 C163(R108 · Codex 설계 2R #2) — 고르기 = 번호 칸 폭 CT(순서 · 10명 자르기 · 중복 그대로 · 폭 넘는 번호는 자리 차지하고 빠짐)
  const managerPick = pickPhonesWithinWidth(managerRaw.map((raw) => normalizeAgencyPhone(raw)), { max: MAX_MANAGER_PHONES, dedupe: true });
  const managerList = managerPick.phones;
  if (managerList.length === 0) {
    if (managerPick.tooLong > 0) return { ok: false, status: 400, error: MANAGER_PHONE_TOO_LONG_ERROR };
    return { ok: false, status: 400, error: '테스트 문자를 받을 담당자 휴대폰 번호를 넣어 주세요.' };
  }

  // ── 요청 시각(리드타임 + 회사 발송 허용 시간) — 리드타임 집행 지점은 여기 하나다(★0826 §18)
  const when = validateRequestedAt(
    requestedAt, new Date(), pre?.window ?? await loadSendWindow(auth.companyId, !!isAd), pre?.minLeadMinutes,
  );
  if (!when.valid) return { ok: false, status: 400, error: when.error || '보낼 시각을 확인해 주세요.' };

  // ── 수신자
  // ★2026-09-12 `callback` = 고객별 회신번호(명단 열 방식). 없으면 접수의 대표 번호로 나간다.
  const rows: Array<{ phone: string; vars: Record<string, any>; callback: string | null }> = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(recipients) ? recipients : []) {
    // 0 유실 복원 포함(★0826 §18-4) — 명단 값이 엑셀 숫자 셀이면 앞 0이 떨어져 온다
    const phone = normalizeAgencyPhone(raw?.phone ?? raw ?? '');
    if (!isAcceptablePhoneDigits(phone) || seen.has(phone)) continue;   // ★ C163(R108) — 10자 미만 · 번호 칸 폭(20) 초과 = 같은 무효
    seen.add(phone);
    const cb = normalizePhone(String(raw?.callback ?? ''));
    rows.push({
      phone,
      // ★2026-09-13 저장형(문자열)으로 넣는다. 발송 적재(`vars->>`)와 미리보기(`toSlotValues`)가 같은 글자를 만든다(등재분 ⑤)
      vars: toStoredVars(raw?.vars),
      callback: cb.length >= 8 ? cb : null,
    });
    // ★2026-09-12 종전에는 여기서 3만 번째에 `break` 했다 — 넘긴 명단이 **아무 말 없이 잘려**
    //   사용자는 전체를 접수한 줄 알고 일부만 나갔다(화면 접수에는 앞단 검사도 없었다).
    //   적재가 앱 메모리를 거치지 않게 되어 건수로 끊을 이유가 사라졌으므로 자르지 않는다.
  }
  if (rows.length === 0) {
    return { ok: false, status: 400, error: '보낼 번호가 없습니다. 명단을 확인해 주세요.' };
  }

  // ★2026-09-13 고객별 회신번호도 **접수 때** 등록을 확인한다(적대검토 2R medium). 원스텝·메일은 분석이 이미 봤지만
  //   화면 접수(재접수 포함)는 대표 번호만 봐서, 등록되지 않았거나 이 접수자에게 배정되지 않은 번호가 스팸 검사·승인을
  //   다 돈 뒤 발송 직전에야 멈췄다. 판정 함수는 대표 번호·발송 직전 재검증과 같은 한 벌이다.
  const rowCallbacks = [...new Set(rows.map((r) => r.callback).filter((cb): cb is string => !!cb))];
  if (rowCallbacks.length > 0) {
    if (rowCallbacks.length > MAX_CALLBACK_GROUPS) {
      return { ok: false, status: 400, error: `회신번호가 ${MAX_CALLBACK_GROUPS}종을 넘습니다. 회신번호 열이 맞는지 확인해 주세요.` };
    }
    const regSet = pre?.registeredSet ?? await getRegisteredCallbackSet(auth.companyId, auth.userId);
    const unregisteredRows = rowCallbacks.filter((cb) => !regSet.has(cb));
    if (unregisteredRows.length > 0) {
      return { ok: false, status: 400, error: unregisteredCallbackError(unregisteredRows) };
    }
  }

  // ★ 2026-09-26 한줄로 V2 R1-08 — SMS는 **가장 긴 수신자 문장**(광고 표기·무료거부 줄·변수 값 포함)이 90바이트 안이어야 한다.
  //   옛: 화면 접수는 길이를 보지 않았고 원스텝·메일은 글자 45로 갈랐다 → 규격을 넘는 SMS가 접수돼 SMS 단가로 차감되고 LMS로 나갔다.
  //   모든 입구(화면·원스텝·메일)가 지나는 여기서 막는다. 사전값(트랜잭션 밖에서 잰 값)이 있으면 그것을 쓴다.
  //   ⛔ DB가 필요 없는 검사(번호·회신번호 등록)보다 **뒤**에 둔다 — 그 반려는 DB에 닿기 전에 나가야 한다(기존 계약).
  if (type === 'SMS' || type === 'AUTO') {
    const smsBytes = typeof pre?.maxSmsBytes === 'number'
      ? pre.maxSmsBytes
      : await measureAgencyMaxSmsBytes({ companyId: auth.companyId, userId: auth.userId, content: body, isAd: !!isAd, adText: await agencyAdTextValue(pool, source), recipients: rows });
    if (type === 'AUTO') {
      // 여기 온 AUTO = 이미지·제목 없음. 한도 안이면 SMS, 넘으면 장문이라 제목이 있어야 한다(없으면 반려 = 사용자가 제목을 넣는다).
      if (smsBytes <= SMS_MAX_BYTES) {
        type = 'SMS';
      } else {
        return {
          ok: false, status: 400, code: 'SUBJECT_REQUIRED_LONG',
          error: `문안이 SMS 한도(${SMS_MAX_BYTES}바이트)를 넘어(가장 긴 문장 ${smsBytes}바이트) LMS로 보냅니다. 제목을 입력해 주세요.`,
        };
      }
    } else if (smsBytes > SMS_MAX_BYTES) {
      return {
        ok: false, status: 400, code: 'SMS_TOO_LONG',
        error: `SMS는 ${SMS_MAX_BYTES}바이트까지 보낼 수 있습니다. 광고 표기와 무료거부 문구를 넣으면 가장 긴 문장이 ${smsBytes}바이트라 LMS로 접수해 주세요.`,
      };
    }
  }

  // ⛔ 접수 행과 수신자는 **한 트랜잭션**이다. 나뉘면 수신자 0건짜리 접수가 남고,
  //   워커가 그것을 집어 "보낼 사람이 없는 발송"을 만든다.
  //   원스텝(extClient)은 **여러 접수가 한 트랜잭션**이다 — 부분 생성 자체가 없다(★Codex 적대 1R).
  const client = extClient || await pool.connect();
  const own = !extClient;
  let request: any;
  let adTextValue: boolean | null = null;   // ★ C132 넣은 표기 정책(안내도 이 값)
  try {
    if (own) await client.query('BEGIN');
    // 컬럼이 있을 때만 싣는다(위 주석 · DDL 후행 안전 + 라벨 보존).
    // ⛔ 컬럼과 값을 **같은 배열에서** 만든다(★0826(6)) — 컬럼 존재 여부와 값 유무를 따로 판정하면
    //   "컬럼은 있는데 값이 없는" 조합에서 자리표시자와 인자 수가 어긋난다(옛 source 분기의 잠재 결함).
    const base: any[] = [
      auth.companyId, auth.userId, callback, type, subject || null,
      images.length > 0 ? JSON.stringify(images) : null, !!isAd,
      body, when.at, managerList[0], managerList,
      fileName || null, String(phoneColumn || '전화번호'),
      JSON.stringify(varMapping && typeof varMapping === 'object' ? varMapping : {}),
      rows.length,
    ];
    const extraCols: string[] = [];
    const extraVals: any[] = [];
    if (source && await hasAgencyColumn(client, 'source')) {
      extraCols.push('source');
      extraVals.push(String(source));
    }
    // ★ 2026-11-13 C132 — 광고 표기 정책을 행에 고정(이메일 = false · 칸이 없으면 싣지 않음 = NULL = 종전 · Codex 설계 1R #2)
    adTextValue = await agencyAdTextValue(client, source);
    if (adTextValue !== null) {
      extraCols.push('ad_text');
      extraVals.push(adTextValue);
    }
    // ★0826(6) 자동 조정된 건은 사용자가 적은 원래 시각을 남긴다 — 담당자 문자 분기와 화면 표시의 근거다
    if (when.shifted && when.originalAt && await hasAgencyColumn(client, 'requested_at_original')) {
      extraCols.push('requested_at_original');
      extraVals.push(when.originalAt);
    }
    // ★2026-09-10 이미지 원본 파일명(표시 전용) — 컬럼이 있을 때만 싣는다(DDL 후행 안전 · 없으면 지금처럼 UUID로 보인다)
    if (images.length > 0 && await hasAgencyColumn(client, 'mms_image_names')) {
      extraCols.push('mms_image_names');
      extraVals.push(JSON.stringify(alignMmsImageNames(mmsImageNames, images.length)));
    }
    const colSql = extraCols.length > 0 ? `, ${extraCols.join(', ')}` : '';
    const valSql = extraCols.map((_, i) => `, $${base.length + 1 + i}`).join('');
    const inserted = await client.query(
      `INSERT INTO agency_send_requests (
         company_id, created_by, status, callback_number, message_type, subject, mms_image_paths, is_ad,
         original_content, current_content, content_version, requested_at, manager_phone, manager_phones,
         file_name, phone_column, var_mapping, recipient_count${colSql}
       ) VALUES ($1::uuid, $2::uuid, 'received', $3, $4, $5, $6::jsonb, $7, $8, $8, 1, $9, $10, $11::text[], $12, $13, $14::jsonb, $15${valSql})
       RETURNING *`,
      [...base, ...extraVals],
    );
    request = inserted.rows[0];

    // ★2026-09-12 고객별 회신번호는 컬럼이 있을 때만 싣는다(DDL 후행 안전 — 없으면 종전 문장 그대로).
    //   ⛔ 행마다 쓰는 파라미터 수가 달라지므로 자리표시자도 같은 분기에서 만든다.
    const hasRecipientCallback = await hasAgencyColumn(client, 'callback', 'agency_send_recipients');
    // ★2026-09-13 ⛔ 고객별 번호가 있는데 저장할 컬럼이 없으면 **조용히 버리지 않는다**(Codex 2R high).
    //   버리면 대표 번호 하나로 나가는데 확인 화면·회신 메일은 고객별로 나간다고 안내한다.
    //   던져서 접수 자체를 되돌린다(화면 = 503 마이그레이션 대기 · 메일 워커 = 스키마 부재로 보고 그 tick을 멈추며
    //   반려 메일은 가지 않고, 선점 만료(10분) 뒤 다시 집는다 · 운영은 0912에 컬럼이 추가돼 이 분기에 닿지 않는다).
    if (!hasRecipientCallback && rows.some((r) => r.callback)) {
      // PG가 없는 컬럼에 던지는 것과 같은 모양으로 던진다(Codex 3R medium) — 라우트의 스키마 부재 분기가 503
      //   `DB_MIGRATION_PENDING`으로 답하고, 메일 워커는 기존 스키마 부재 분기(마이그레이션 전 멈춤)를 탄다.
      const schemaErr: any = new Error('column "callback" of relation "agency_send_recipients" does not exist (고객별 회신번호를 저장할 수 없다 · DB 마이그레이션 필요)');
      schemaErr.code = '42703';
      throw schemaErr;
    }
    const perRow = hasRecipientCallback ? 4 : 3;
    for (let offset = 0; offset < rows.length; offset += RECIPIENT_INSERT_CHUNK) {
      const slice = rows.slice(offset, offset + RECIPIENT_INSERT_CHUNK);
      const values: any[] = [];
      const chunks: string[] = [];
      slice.forEach((r, i) => {
        const base = i * perRow;
        if (hasRecipientCallback) {
          chunks.push(`($1::uuid, $${base + 2}, $${base + 3}, $${base + 4}::jsonb, $${base + 5})`);
          values.push(offset + i + 1, r.phone, JSON.stringify(r.vars), r.callback);
        } else {
          chunks.push(`($1::uuid, $${base + 2}, $${base + 3}, $${base + 4}::jsonb)`);
          values.push(offset + i + 1, r.phone, JSON.stringify(r.vars));
        }
      });
      await client.query(
        `INSERT INTO agency_send_recipients (request_id, row_no, phone, vars${hasRecipientCallback ? ', callback' : ''}) VALUES ${chunks.join(',')}`,
        [request.id, ...values],
      );
    }

    // 적재 효과 검증 — 넣었다고 믿지 않고 센다(6원칙 ②). 어긋나면 접수 자체를 되돌린다
    const counted = await client.query(
      `SELECT COUNT(*)::int AS c FROM agency_send_recipients WHERE request_id = $1::uuid`, [request.id],
    );
    if ((counted.rows[0]?.c || 0) !== rows.length) {
      throw new Error(`수신자 적재 불일치: 기대 ${rows.length} 실제 ${counted.rows[0]?.c}`);
    }
    // ★ 2026-11-06 C109 D1(Codex 설계 2R #3) — 글자 정리 이력 = 접수와 같은 트랜잭션(외부 트랜잭션이면 그 연결 · 실패 = 접수째 롤백)
    await logCharCleanedTx(client, request.id, charNotes);
    if (own) await client.query('COMMIT');
  } catch (txErr) {
    if (own) await client.query('ROLLBACK').catch(() => {});
    throw txErr;
  } finally {
    if (own) client.release();
  }

  // ★2026-09-13(3) 실제로 나갈 회신번호 종류를 접수 이력에 스냅숏으로 남긴다(목록·상세·승인 화면이 큰 명단을 매번 세지 않게 ·
  //   수신자 행은 접수 뒤 바뀌지 않는다). 규칙은 발송과 같다(빈 번호 = 대표 번호 · countCallbackKinds).
  const callbackKinds = countCallbackKinds(rows.map((r) => r.callback), callback);
  if (own) {
    await logEvent(request.id, 'received', {
      recipientCount: rows.length, messageType: type,
      ...(when.shifted ? { timeShifted: true, originalAt: when.originalAt?.toISOString() } : {}),
      ...callbackKinds,
    });
    console.log(`[agency-send] 접수 company=${auth.companyId} id=${request.id} ${type} ${rows.length}건${when.shifted ? ' (시각 자동 조정)' : ''}`);
    // ★0826(6) 커밋 뒤에 1차 검사를 즉시 깨운다(리드타임 40분 체계 — 워커 주기 5분이 곧 승인 시간이다).
    //   ⛔ 커밋 전에 부르면 워커가 아직 없는 행을 찾는다. 외부 트랜잭션(원스텝 다건)은 호출부가 커밋 뒤에 부른다.
    kickFirstTest(request.id);
  }
  // ★ 2026-11-13 C130 — 수신거부 줄 겹침 안내(접수한 글 · 확정 유형 · 광고 여부 그대로 · 발송 글은 무변경 · 설계서 §2 A2).
  //   080 = 입구가 넘긴 값 → 없으면 자체 트랜잭션 입구만 여기서(연결을 돌려준 뒤) 읽는다 · 바깥 트랜잭션 입구는 '' (낱말만 붙는 꼬리 글).
  const opt080 = pre?.opt080 !== undefined ? pre.opt080 : (own ? await loadAgencyOpt080(auth.userId, auth.companyId) : '');
  const optOut = agencyOptOutNotice({ content: body, isAd: agencyAdTextApplies({ isAd, adText: adTextValue }), messageType: type, opt080, how: source === 'email' ? 'mail' : 'edit' });
  // ★ 2026-11-25 빈 자리 · 점점 · 빈 값 행 알림(세 입구 공통 · 접수한 글 · 명단 값 그대로 · 설계서 §4-5)
  const recVars = rows.map((r: any) => r.vars);
  const blankLines = agencyBlankIntakeLines({ blanks: findAgencyBlanks(body), suffixDups: findSuffixDup(body, recVars), emptyRows: countEmptyVarRows(body, recVars) });
  return { ok: true, request, callbackKinds, notice: [...blankLines, ...agencyCharNotice(charNotes), ...optOut] };
}

/**
 * 접수 직후 1차 검사 즉시 기동(★0826(6)). 워커 모듈을 **동적 import**로 부르는 이유는
 * 워커가 이 파일(logEvent·코어)을 정적 import하고 있어 정적 참조를 되걸면 순환이 되기 때문이다.
 * fire and forget — 실패해도 정기 tick의 A단계가 다시 맡는다.
 */
export function kickFirstTest(requestId: string): void {
  void import('./agency-send-worker')
    .then((m) => m.triggerAgencySendFirstTest(requestId))
    .catch((err: any) => console.warn('[agency-send] 접수 직후 검사 기동 실패(정기 tick이 맡는다):', err?.message));
}

// ════════════════════════════════════════════════════════════
// 요청서 원스텝 분석 (★2026-08-25(3) · 0826 승격)
// ════════════════════════════════════════════════════════════
// ★ 2026-09-28 한줄로 V2 R149 — 그룹은 건수만 든다(옛: 수신자 객체를 allRecipients 와 두 벌 만들었는데 그룹 쪽은 읽는 곳이 없었다 · 큰 명단 메모리 두 배)
export interface OneStepGroup { callback: string; count: number; registered: boolean }

/** 접수에 실제로 넘기는 수신자 한 명. `callback`은 고객별 회신번호(열 방식일 때만 채워진다) */
export interface OneStepRecipient { phone: string; vars: Record<string, any>; callback: string | null }

/** ★ 2026-11-25 확인 화면에 그리는 빈 자리(위치 = baseContent 기준 · slotFills 가 이 위치로 온다) */
export interface OneStepBlankView extends AgencyBlank { label: string; candidates: BlankColumnCandidate[] }

export interface OneStepAnalysis {
  subject: string;
  content: string;
  /** ★ 2026-11-25 채우기 전 글(문자 정리 · 괄호 변수 바꾸기 뒤) = slotFills 위치 기준(설계서 §4-1) */
  baseContent: string;
  /** ★ 2026-11-25 baseContent 의 빈 자리 + 명단 후보 열(점 세기 = 명단 전체 행) */
  blanks: OneStepBlankView[];
  /** ★ 2026-11-25 접수 알림 줄(빈 자리 · 점점 · 빈 값 행 · 괄호 변수 바꿈 · 매장번호 열 고름) — 확인 화면 · 메일 회신 */
  intakeNotes: string[];
  /** ★ 2026-11-25 서버가 스스로 한 일 알림(괄호 변수 바꿈 · 매장번호 열 고름) — 접수 성공 알림 · 메일 회신에 코어 notice 와 함께 싣는다 */
  autoNotes: string[];
  /** ★ 2026-11-25 조정값 채우기를 받지 못한 사유(없으면 null) — 화면은 이 응답으로 상태를 바꾸지 않고 사유만 보인다(Codex 구현 2R) */
  fillError: string | null;
  /** ★ 2026-11-25 한 파일 여러 건(짝이 2 이상일 때만 · 화면 칩) */
  pairs: Array<{ index: number; label: string }>;
  pairIndex: number | null;
  isAd: boolean;
  requestedAtIso: string | null;
  /**
   * ★0826(6) 촉박한 요청이라 자동 조정될 예정인가. true면 `shiftedAtIso`가 실제로 접수될 시각이고
   * `requestedAtIso`는 사용자가 적은 원본이다. **확인 화면이 이 사실을 반드시 보여준다**(조용한 조정 금지).
   */
  timeShifted?: boolean;
  shiftedAtIso?: string | null;
  managerPhones: string[];
  callback: CallbackPlan;
  headers: string[];
  phoneColumn: string | null;
  varsMatched: Array<{ name: string; column: string | null; via: 'same' | 'override' | 'ai' | null }>;
  counts: { total: number; valid: number; dup: number; invalid: number; callbackMissing: number };
  groups: OneStepGroup[];
  /**
   * ★2026-09-12 접수에 넘기는 **전체 수신자**(명단 순서 그대로 · 고객별 회신번호 포함).
   *   종전에는 `groups`를 그대로 접수 단위로 썼기 때문에 회신번호 종류만큼 접수가 쪼개졌다.
   *   이제 접수는 하나이고, `groups`는 화면에 종류·건수를 보여 주는 집계로만 쓴다.
   */
  allRecipients: OneStepRecipient[];
  /**
   * 접수 대표 회신번호. 열 방식이면 **명단 첫 행의 번호**다(접수자 요청 · 담당자 테스트 문자와 스팸 검사가
   * 이 번호로 한 번 나간다). 고정 번호 방식이면 그 번호다.
   */
  primaryCallback: string;
  sample: Array<{ phone: string; callback?: string }>;
  /**
   * 명단 미리보기용 **파일 순서 그대로**의 상위 50행 전체 열 값(★2026-08-25(5) · Harold "엑셀 형식 뷰").
   * 열 상한 100 × 50행이라 응답이 유계다 — "전 행 전송 금지"(§17) 계약은 그대로다.
   * 제외(중복·형식) 전의 원본 행이다: 집계 카드가 제외 사유를 숫자로 설명한다.
   */
  sampleRows: Array<Array<string | number | null>>;
  messageType: 'SMS' | 'LMS' | 'MMS';
  /** ★ 2026-09-26 R1-08 — SMS로 보냈을 때 가장 긴 수신자 문장의 바이트(이미지·제목이 있으면 null = 판정 불필요). 접수 코어 사전값 */
  maxSmsBytes: number | null;
  fileName: string | null;
  errors: AgencyFormError[];
  /** ★ 2026-11-06 C109 D1 — 보낼 수 없는 글자 정리 알림(접수 코어가 이력으로 남긴다 · 확인 화면 · 회신 메일이 보인다) */
  charNotes: AgencyCharNotes;
}

/** 확인 화면에서 바꿀 수 있는 것: 시각 · 회신번호 선택 · 담당자 · 이미지 · 문안 항목의 열. 문안·제목은 요청서가 진실이다 */
export function parseOneStepOverrides(raw: any): {
  requestedAt?: string; callback?: { mode: string; number?: string; column?: string };
  managerPhones?: string[]; mmsImagePaths?: string[]; phoneColumn?: string;
  varMapping?: Record<string, string>;
  /** ★2026-09-10 이미지 원본 파일명(표시 전용 · 코어가 경로 수에 맞춘다) */
  mmsImageNames?: string[];
  /** ★ 2026-11-25 빈 자리 채우기(위치 = 미리보기 응답 baseContent · 설계서 §4-1) */
  slotFills?: SlotFill[];
  /** ★ 2026-11-25 한 파일 여러 건의 짝 차례(0부터 · 짝이 2 이상이면 확정에 필수 · 설계서 §6-3) */
  pairIndex?: number;
} {
  try {
    const o = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
    if (!o || typeof o !== 'object') return {};
    // 문안 항목 매핑은 문자열 값만 남긴다(객체·배열이 끼면 열 이름 비교가 조용히 어긋난다)
    if (o.varMapping && typeof o.varMapping === 'object' && !Array.isArray(o.varMapping)) {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(o.varMapping)) {
        if (typeof v === 'string') clean[k] = v;
      }
      o.varMapping = clean;
    } else if (o.varMapping !== undefined) {
      delete o.varMapping;
    }
    // ★ 2026-11-25 채우기 = 모양이 맞는 것만 남긴다(위치 정수 · before 문자열 · column 또는 text 문자열 · 최대 20개)
    if (Array.isArray(o.slotFills)) {
      o.slotFills = o.slotFills.filter((f: any) => f && typeof f === 'object'
        && Number.isInteger(f.start) && Number.isInteger(f.end) && typeof f.before === 'string'
        && (f.column === undefined || typeof f.column === 'string') && (f.text === undefined || typeof f.text === 'string'))
        .slice(0, 20)
        .map((f: any) => ({ start: f.start, end: f.end, before: f.before, ...(f.column !== undefined ? { column: f.column } : {}), ...(f.text !== undefined ? { text: f.text } : {}) }));
    } else if (o.slotFills !== undefined) {
      delete o.slotFills;
    }
    if (o.pairIndex !== undefined && !(Number.isInteger(o.pairIndex) && o.pairIndex >= 0)) delete o.pairIndex;
    return o;
  } catch {
    return {};
  }
}

export async function analyzeOneStep(
  auth: { companyId: string; userId: string },
  formBuf: Buffer | null, listBuf: Buffer | null, listName: string | null,
  overrides: ReturnType<typeof parseOneStepOverrides>,
  /** AI 항목 추천 허용 여부. **미리보기만 true** — 확정 경로에 AI 비결정성이 들어오면 안 된다(★Codex 1R) */
  aiSuggest: boolean,
  /** 입구별 최소 리드타임(비우면 `MIN_LEAD_MINUTES` · ★0826(6) 현재 40분 통일). 판정 구현은 `validateRequestedAt` 한 벌이다 */
  minLeadMinutes?: number,
  /**
   * ★2026-09-13 호출부가 **같은 버퍼로** 이미 읽은 요청서·명단. 이메일 워커는 사전 게이트에서 둘 다 읽는데
   *   여기서 다시 읽으면 큰 명단을 두 번 파싱한다(적대검토 medium · 워커가 API와 같은 프로세스라 그동안 전부 멈춘다).
   */
  pre?: {
    form?: ReturnType<typeof parseAgencyRequestForm>; list?: ReturnType<typeof parseAgencyRecipientList>;
    /** ★ 2026-11-13 C132 — 접수될 행의 표기 정책(메일 = agencyAdTextValue(pool, 'email') · 비우면 표기 = 화면 · 원스텝) · SMS 바이트를 발송 글과 같은 글로 잰다 */
    adText?: boolean | null;
  },
): Promise<OneStepAnalysis> {
  const errors: AgencyFormError[] = [];
  const empty: OneStepAnalysis = {
    subject: '', content: '', isAd: true, requestedAtIso: null, managerPhones: [],
    callback: { mode: 'none' }, headers: [], phoneColumn: null, varsMatched: [],
    counts: { total: 0, valid: 0, dup: 0, invalid: 0, callbackMissing: 0 },
    groups: [], allRecipients: [], primaryCallback: '',
    sample: [], sampleRows: [], messageType: 'SMS', maxSmsBytes: null, fileName: listName, errors, charNotes: EMPTY_AGENCY_CHAR_NOTES,
    baseContent: '', blanks: [], intakeNotes: [], autoNotes: [], pairs: [], pairIndex: null, fillError: null,
  };
  if (!formBuf) { errors.push({ field: '요청서', error: '요청서 파일을 올려 주세요.' }); return empty; }
  // ★ 2026-11-25 한 파일 여러 건(설계서 §6-1 · §6-3) — 명단 파일이 따로 없고 분석 전 해석값도 없는 입구(원스텝 화면)만 여기서 가른다.
  //   메일은 단위마다 짝 시트로 이미 읽어 pre 로 넘긴다. single = 오늘 경로 그대로(시트 이름 없음).
  let sheetPick: { formSheet?: string; listSheet?: string } = {};
  let pairs: Array<{ index: number; label: string }> = [];
  let pairIndex: number | null = null;
  let prePair: { form: ReturnType<typeof parseAgencyRequestForm>; list: ReturnType<typeof parseAgencyRecipientList> | null } | null = null;
  if (!listBuf && !pre?.form && !pre?.list) {
    // 판정도 자식 프로세스에서(큰 파일을 이 프로세스에서 읽지 않는다 · Codex 설계 6R)
    // ★(2) 짝 파일이면 판정이 고른 건의 요청서 · 명단까지 같은 읽기에서 해석해 준다(아래에서 다시 읽지 않는다)
    const iso = await planAgencyWorkbookIsolated(formBuf, { onlyPair: overrides.pairIndex ?? 0 });
    const plan = iso.plan;
    if (plan.kind === 'invalid') {
      errors.push(...plan.reasons.map((error) => ({ field: '요청서', error })));
      return empty;
    }
    if (plan.kind === 'pairs') {
      if (plan.pairs.length > 1) {
        pairs = plan.pairs.map((pr, i) => ({ index: i, label: pr.formSheet }));
        // ⛔ 확정은 짝 차례가 꼭 있어야 한다(옛 화면이 첫 건만 접수하고 성공으로 끝나지 않게 · Codex 설계 1R)
        if (overrides.pairIndex === undefined && !aiSuggest) {
          errors.push({ field: '요청서', error: `이 파일에는 요청서가 ${plan.pairs.length}건 들어 있습니다. 접수할 건을 골라 주세요.` });
          return { ...empty, pairs };
        }
        pairIndex = overrides.pairIndex ?? 0;
        if (pairIndex >= plan.pairs.length) {
          errors.push({ field: '요청서', error: '고르신 건이 파일에 없습니다. 파일을 다시 확인해 주세요.' });
          return { ...empty, pairs };
        }
      }
      sheetPick = plan.pairs[pairIndex ?? 0];
      prePair = iso.parsed?.[pairIndex ?? 0] ?? null;
    }
  }
  // ★2026-08-26(2) 통일 양식 = 한 파일(시트1 내용 + 시트2 고객리스트). 명단 파일이 따로 없으면
  //   요청서 파일의 고객리스트 시트를 명단으로 쓴다(parseAgencyRecipientList가 시트 이름으로 골라 읽는다).
  //   별도 명단 파일이 오면 그 파일이 우선이다(구양식·두 파일 하위호환).
  const effectiveListBuf = listBuf || (sheetPick.listSheet || hasRecipientSheet(formBuf) ? formBuf : null);
  if (!effectiveListBuf) {
    errors.push({ field: '명단', error: '고객리스트 시트를 찾지 못했습니다. 새 요청서 양식(고객리스트 시트 포함)에 명단을 채우거나, 명단 파일을 함께 올려 주세요.' });
    return empty;
  }

  // ★ 2026-09-26 한줄로 V2 S1-H03 — 넘겨받지 않은 파일은 **별도 프로세스에서** 읽는다(CT parseAgencyFilesIsolated).
  //   이 프로세스에서 읽으면 큰 명단(0913 실측 20만 행 4초) 동안 발송 잠금·sweeper·다른 요청이 전부 멈췄다.
  const needForm = !pre?.form;
  const needList = !pre?.list;
  const parsed = needForm || needList
    ? (prePair ?? await parseAgencyFilesIsolated(needForm ? formBuf : null, needList ? effectiveListBuf : null, sheetPick))
    : null;
  const form = pre?.form ?? parsed?.form ?? unreadableAgencyForm();
  errors.push(...form.errors);
  // ★ 2026-11-06 C109 D1(Codex 설계 1R #1 · #3 · #5) — 읽은 직후 · 모든 분석 앞: 문안 · 제목 정리(뒤의 변수 이름 · 유형 · 바이트 · 메일 중복 판단 = 정리된 글)
  const copyPrep = prepareAgencyCopy({ content: form.content, subject: form.subject });
  if (!copyPrep.ok) errors.push({ field: '문안', error: copyPrep.error });
  const formContent = copyPrep.ok ? copyPrep.content : form.content;
  const formSubject = copyPrep.ok ? copyPrep.subject : form.subject;
  const recipientCleaner = createAgencyRecipientCleaner();

  let headers: string[] = [];
  let rows: Record<string, any>[] = [];
  const list = pre?.list ?? parsed?.list ?? null;
  if (list) {
    headers = list.headers;
    rows = list.rows;
    // ⛔ 같은 이름의 열·상한 초과는 조용히 못 넘어간다(★Codex 적대 1R — 열이 밀리거나 잘리면 다른 사람에게 간다)
    for (const d of list.duplicates) errors.push({ field: '명단', error: `명단에 "${d}" 열이 두 개 있습니다. 하나만 남겨 주세요.` });
    // ★2026-09-12 행 상한은 없앴다(`MAX_LIST_ROWS = 0`). 실질 방어선은 파일·메일 크기다.
    //   상한을 다시 켜는 날을 대비해 분기는 남겨 두되, 꺼져 있으면 이 줄은 돌지 않는다.
    if (list.truncated && MAX_LIST_ROWS > 0) {
      errors.push({ field: '명단', error: `명단이 너무 큽니다. 한 번에 ${MAX_LIST_ROWS.toLocaleString()}명까지 읽을 수 있으니 나눠 주세요.` });
    }
    if (list.columnsOverflow) errors.push({ field: '명단', error: '명단의 열이 100개를 넘습니다. 발송에 쓸 열만 남겨 주세요.' });
  } else {
    errors.push({ field: '명단', error: '명단 파일을 읽지 못했습니다. 엑셀 또는 CSV인지 확인해 주세요.' });
  }
  if (headers.length > 0 && rows.length === 0) errors.push({ field: '명단', error: '명단에 데이터 행이 없습니다.' });

  // ★ 2026-11-25 괄호 변수 · 빈 자리 채우기(설계서 §4-1 · §8-3) — 명단 열 이름을 안 뒤 · 항목 뽑기 앞.
  //   글 차례 = 문자 정리 → 괄호 변수 = baseContent(채우기 위치 기준) → 채우기 → 문자 정리 한 번 더 = 분석 글(미리보기 · 확정 같은 글).
  const bracket = convertBracketVars(formContent, headers, rows);
  const baseContent = bracket.content;
  let analysisContent = baseContent;
  let varMappingIn = overrides.varMapping;
  let fillCharLines: string[] = [];
  let fillError: string | null = null;
  if (overrides.slotFills && overrides.slotFills.length > 0) {
    const filled = applySlotFills(baseContent, overrides.slotFills, headers);
    if (!filled.ok) {
      fillError = filled.error;
      errors.push({ field: '문안', error: filled.error });
    } else {
      // 이름 충돌 대조(Codex 설계 2R · 3R): 조정값이 그 이름을 다른 열에 잇거나 · 채우기 전 글에 이미 있던 같은 이름 변수의 연결 열이 다르면 반려
      const baseVarNames = new Set(findVarTokens(baseContent).map((t) => t.name));
      let conflict: string | null = null;
      for (const [name, col] of Object.entries(filled.mapping)) {
        const pickedOverride = overrides.varMapping?.[name];
        const linked = baseVarNames.has(name) ? resolveVarColumns([name], headers, overrides.varMapping, rows).resolved[0]?.column : null;
        if ((pickedOverride && pickedOverride !== col) || (linked && linked !== col)) {
          conflict = `%${name}% 항목은 이미 「${pickedOverride || linked}」 열에 이어져 있어 「${col}」 열로 채울 수 없습니다. 한 열만 골라 주세요.`;
          break;
        }
      }
      if (conflict) {
        fillError = conflict;
        errors.push({ field: '문안 항목', error: conflict });
      } else {
        const reprep = prepareAgencyCopy({ content: filled.content, subject: formSubject });
        if (!reprep.ok) {
          fillError = reprep.error;
          errors.push({ field: '문안', error: reprep.error });
        } else {
          analysisContent = reprep.content;
          fillCharLines = reprep.lines;
          varMappingIn = { ...(overrides.varMapping || {}), ...filled.mapping };
        }
      }
    }
  }

  // 수신자 열: 확인 화면에서 직접 고를 수 있다(값 비율 자동 선정이 애매한 파일 대비).
  // ⛔ 지정했는데 명단에 없으면 자동 선정으로 **폴백하지 않는다**(★2R — 사용자가 본 것과 다른 열 금지)
  // ★0826 §18-4: 요청서의 "수신자 열 이름" 칸이 채워져 있으면 그것이 진실이다(추정 제거).
  //   그 이름이 명단에 없어도 자동 선정으로 폴백하지 않는다 — 적은 것과 다른 열은 다른 사람이다.
  let phoneColumn: string | null = null;
  if (overrides.phoneColumn !== undefined) {
    if (headers.includes(String(overrides.phoneColumn))) phoneColumn = String(overrides.phoneColumn);
    else errors.push({ field: '명단', error: '고르신 수신자 열이 명단에 없습니다. 다시 골라 주세요.' });
  } else if (form.phoneColumnName) {
    const hit = matchHeader(form.phoneColumnName, headers);
    if (hit) phoneColumn = hit;
    else errors.push({ field: '수신자 열 이름', error: `요청서에 적으신 수신자 열 "${form.phoneColumnName}"이 명단에 없습니다. 명단의 열 이름과 같게 적어 주세요.` });
  } else {
    phoneColumn = pickPhoneColumn(headers, rows);
    if (rows.length > 0 && !phoneColumn) {
      errors.push({ field: '명단', error: '휴대폰 번호 열을 찾지 못했습니다. 확인 화면에서 수신자 열을 직접 골라 주세요.' });
    }
  }

  // 확인 화면 조정값 반영(시각·회신번호·담당자).
  // ⛔ 값이 "있으면" 그것이 전부다 — 빈 문자열·빈 배열도 의도다(★Codex 적대 1R: 화면에서 지웠는데
  //   요청서 원값으로 조용히 복귀하면, 보이는 것과 다른 값으로 접수된다). fail-closed = 반려.
  const hasRequestedAtOverride = Object.prototype.hasOwnProperty.call(overrides, 'requestedAt');
  const requestedAt = hasRequestedAtOverride
    ? (overrides.requestedAt ? new Date(overrides.requestedAt) : null)
    : form.requestedAt;
  const requestedAtIso = requestedAt && !Number.isNaN(requestedAt.getTime()) ? requestedAt.toISOString() : null;
  if (hasRequestedAtOverride && !requestedAtIso) errors.push({ field: '보낼 시각', error: '보낼 시각을 정해 주세요.' });
  const hasManagerOverride = Array.isArray(overrides.managerPhones);
  // ★ 2026-11-25 C163(R108) — 고르기 = 번호 칸 폭 CT(덮어쓰기 = 지금처럼 중복 그대로 · 순서 · 10명 자르기 · 폭 넘는 번호는 자리 차지하고 빠짐)
  const managerPick = pickPhonesWithinWidth(
    (hasManagerOverride ? overrides.managerPhones! : form.managerPhones).map((p) => normalizeAgencyPhone(p)),
    { max: MAX_MANAGER_PHONES, dedupe: false },
  );
  const managerPhones = managerPick.phones;
  //   적은 번호가 모두 폭을 넘으면 반려 · 화면 덮어쓰기가 있으면 그 목록으로 다시 판정(고치면 풀린다 · Codex 설계 3R #2) · 없으면 요청서 칸 판정
  const managerTooLong = hasManagerOverride ? managerPick.tooLong : (form.managerTooLong ?? 0);
  if (managerPhones.length === 0 && managerTooLong > 0) {
    errors.push({ field: '담당자 번호', error: MANAGER_PHONE_TOO_LONG_ERROR });
  } else if (managerPhones.length === 0 && !form.errors.find((e) => e.field === '담당자 번호')) {
    errors.push({ field: '담당자 번호', error: '테스트 문자를 받을 담당자 번호가 없습니다.' });
  }

  // ⛔ 회신번호 조정값도 유효하지 않으면 요청서 값으로 **폴백하지 않는다**(★2R)
  let callback: CallbackPlan;
  if (overrides.callback !== undefined) {
    if (overrides.callback?.mode === 'fixed' && overrides.callback.number) {
      callback = { mode: 'fixed', number: normalizePhone(String(overrides.callback.number)) };
    } else if (overrides.callback?.mode === 'column' && overrides.callback.column && headers.includes(overrides.callback.column)) {
      callback = { mode: 'column', column: overrides.callback.column };
    } else {
      callback = { mode: 'none' };
      errors.push({ field: '회신번호', error: '고르신 회신번호가 올바르지 않습니다. 다시 골라 주세요.' });
    }
  } else {
    callback = resolveCallbackPlan(form.callbackRaw, headers);
  }
  if (callback.mode === 'none' && form.callbackRaw) {
    errors.push({ field: '회신번호', error: `회신번호 칸의 "${form.callbackRaw}"를 번호로도 명단의 열 이름으로도 읽지 못했습니다.` });
  }
  // ★ 2026-11-25 빈 발신번호 = 명단 매장번호 열(Harold 「매장번호 있잖아? 거기 항상 채워서 줘」 · 설계서 §8-2) — 조정값이 없을 때만
  let storeCallbackNote: string | null = null;
  if (overrides.callback === undefined && !form.callbackRaw) {
    const store = pickStoreCallbackColumn(headers, rows, phoneColumn);
    if (store.column) {
      callback = { mode: 'column', column: store.column };
      storeCallbackNote = `발신번호 칸이 비어 있어 명단의 「${store.column}」 열 번호로 고객마다 보냅니다.`;
    } else {
      errors.push({
        field: '회신번호',
        error: store.candidates.length > 0
          ? `회신번호 칸이 비어 있습니다. 명단의 ${store.candidates.map((c) => `「${c}」`).join(', ')} 가운데 발신번호로 쓸 열 이름이나 번호를 적어 주세요.`
          : '회신번호 칸이 비어 있습니다. 번호 또는 명단의 열 이름을 적어 주세요.',
      });
    }
  }

  // 문안 항목 ↔ 명단 열: 확인 화면 조정값 > 같은 이름(화면 접수와 같은 규칙 · CT 소유)
  const usedVars = extractAgencyVars(analysisContent);
  const varResolution = resolveVarColumns(usedVars, headers, varMappingIn, rows);
  let varsMatched: OneStepAnalysis['varsMatched'] = varResolution.resolved;
  // 이름이 다른 항목은 **미리보기 초회 분석에서만** AI가 열을 추천해 미리 골라 둔다(★2026-08-25 §17-6).
  //   추천은 확정이 아니다 — 화면이 이 매핑을 조정값으로 다시 보내야 접수된다. 확정 경로는
  //   aiSuggest=false로 이 분기 자체가 닫혀 있다(옛 번들이 varMapping 없이 확정해도 재추론 불가).
  //   실패하면 추천 없이 진행한다(항목 반려가 남고 사용자가 직접 고른다 · 조용한 성공 위장 금지).
  if (aiSuggest && overrides.varMapping === undefined && rows.length > 0) {
    const unmatched = varsMatched.filter((v) => !v.column).map((v) => v.name);
    if (unmatched.length > 0) {
      try {
        const suggestions = await suggestVarColumnsWithAi({
          companyId: auth.companyId,
          vars: unmatched,
          columnNames: headers,
          sampleRows: rows.slice(0, 5).map((r) => headers.map((h) => r[h] ?? null)),
        });
        varsMatched = varsMatched.map((v) => {
          if (v.column) return v;
          const s = suggestions.find((x) => x.name === v.name);
          return s?.column ? { ...v, column: s.column, via: 'ai' as const } : v;
        });
      } catch (aiErr: any) {
        console.warn('[agency-send] 원스텝 문안 항목 AI 추천 실패(직접 선택으로 진행):', aiErr?.message || aiErr);
      }
    }
  }
  for (const vm of varsMatched) {
    // 조정값이 틀린 항목은 아래에서 그 사유로만 알린다(한 항목에 반려 두 줄 금지)
    if (!vm.column && !varResolution.badOverrides.includes(vm.name)) {
      errors.push({ field: '문안 항목', error: `문안의 %${vm.name}%에 맞는 열을 명단에서 찾지 못했습니다. 문안 항목 칸에서 골라 주세요.` });
    }
  }
  for (const name of varResolution.badOverrides) {
    errors.push({ field: '문안 항목', error: `%${name}%에 고르신 열이 명단에 없습니다. 다시 골라 주세요.` });
  }
  const varMappingColumns = varsMatched.filter((v) => v.column);

  // 수신자 정리 + 집계(서버가 다 세고, 화면에는 숫자와 상위 50만 보낸다)
  const seen = new Set<string>();
  let dup = 0; let invalid = 0; let callbackMissing = 0;
  const groupMap = new Map<string, number>();
  let groupsOverflow = false;
  // ★2026-09-12 접수는 하나다 — 명단 순서 그대로의 전체 수신자와, 첫 행의 회신번호(대표 번호)를 함께 모은다.
  const allRecipients: OneStepRecipient[] = [];
  let firstCallback = '';
  const sample: Array<{ phone: string; callback?: string }> = [];
  const ONLY_DIGITS = (s: any) => String(s ?? '').replace(/[^0-9]/g, '');
  if (phoneColumn) {
    for (const [rowIdx, r] of rows.entries()) {
      // 0 유실 복원 포함(★0826 §18-4)
      const phone = normalizeAgencyPhone(r[phoneColumn]);
      if (!isAcceptablePhoneDigits(phone)) { invalid++; continue; }   // ★ C163(R108) — 번호 칸 폭(20) 초과도 「번호 오류」
      if (seen.has(phone)) { dup++; continue; }
      let groupKey = callback.mode === 'fixed' ? callback.number : '';
      if (callback.mode === 'column') {
        const cb = normalizeAgencyPhone(r[callback.column]);
        if (!cb || cb.length < 8) { callbackMissing++; continue; }
        groupKey = cb;
        // ⛔ 21종째가 나타나는 즉시 멈춘다(★2R) — 잘못 매핑된 열 하나가 수만 그룹을 만들며
        //   자원(그룹 축적·등록 조회)을 태우는 것을 그룹 생성 단계에서 끊는다
        if (!groupMap.has(groupKey) && groupMap.size >= MAX_CALLBACK_GROUPS + 1) { groupsOverflow = true; continue; }
      }
      seen.add(phone);
      const vars: Record<string, any> = {};
      for (const vm of varMappingColumns) {
        if (r[vm.column!] !== undefined && r[vm.column!] !== null) vars[vm.name] = r[vm.column!];
      }
      groupMap.set(groupKey, (groupMap.get(groupKey) || 0) + 1);
      // 열 방식일 때만 고객별 번호를 싣는다. 고정 번호면 접수 대표 번호로 나가므로 비워 둔다(종전 동작).
      // ★ 2026-11-06 C109 D5 — 명단 값(문안 항목에 쓰는 열만) 같은 규칙 · 행 = 명단 순서(1부터)
      allRecipients.push({ phone, vars: recipientCleaner.clean(vars, rowIdx + 1), callback: callback.mode === 'column' ? groupKey : null });
      if (!firstCallback) firstCallback = groupKey;
      if (sample.length < 50) sample.push({ phone, ...(callback.mode === 'column' ? { callback: groupKey } : {}) });
    }
  }
  const recipientPrep = recipientCleaner.done();
  if (!recipientPrep.ok) errors.push({ field: '명단', error: recipientPrep.error });
  const valid = [...groupMap.values()].reduce((a, n) => a + n, 0);
  if (rows.length > 0 && valid === 0 && errors.length === 0) {
    errors.push({ field: '명단', error: '보낼 수 있는 번호가 없습니다.' });
  }

  // 회신번호 그룹 = **화면에 종류와 건수를 보여 주는 집계**다(★2026-09-12부터 접수를 가르지 않는다) + 등록 여부.
  //   등록 검증은 **집합 1회 조회**로 한다(★2R — 그룹마다 조회하면 열 오지정 한 번에 수만 조회가 된다)
  //   ⛔ 건수 상한은 여기서 보지 않는다 — 종전에는 그룹마다 3만을 넘으면 반려했는데, 접수가 하나가 되고
  //      적재도 앱 메모리를 거치지 않게 되어 나눌 이유가 없다(2026-09-11 접수 `cmtwlz0sf00kkjnlusipmsof8`).
  const groups: OneStepGroup[] = [];
  const overLimit = groupsOverflow || groupMap.size > MAX_CALLBACK_GROUPS;
  const registeredSet = overLimit ? new Set<string>() : await getRegisteredCallbackSet(auth.companyId, auth.userId);
  for (const [cb, count] of groupMap) {
    if (!cb) continue;
    groups.push({ callback: cb, count, registered: overLimit ? false : registeredSet.has(cb) });
  }
  groups.sort((a, b) => b.count - a.count);
  if (overLimit) {
    errors.push({ field: '회신번호', error: `회신번호가 ${MAX_CALLBACK_GROUPS}종을 넘습니다. 회신번호 열이 맞는지 확인해 주세요.` });
  }
  const unregistered = overLimit ? [] : groups.filter((g) => !g.registered);
  if (unregistered.length > 0) {
    errors.push({
      field: '회신번호',
      error: `등록되지 않은 회신번호가 있습니다: ${unregistered.map((g) => g.callback).join(', ')}. 발신번호 등록을 먼저 해 주세요.`,
    });
  }
  if (callback.mode === 'fixed' && groups.length === 0 && valid > 0) {
    // fixed인데 그룹이 안 만들어진 경우는 없다(키 = 번호). 방어적 분기일 뿐이다.
    errors.push({ field: '회신번호', error: '회신번호를 확인해 주세요.' });
  }

  // 발송 시각(리드타임 + 발송 허용 시간) 사전 검증 — 확정에서 또 검증되지만 확인 화면에서 먼저 알린다
  // ★0826(6) 촉박해서 자동 조정될 건은 **확인 화면에 그 사실을 미리 보여준다**(접수 뒤에 알면 늦다)
  let timeShifted = false;
  let shiftedAtIso: string | null = null;
  if (requestedAtIso) {
    const when = validateRequestedAt(requestedAtIso, new Date(), await loadSendWindow(auth.companyId, form.isAd), minLeadMinutes);
    if (!when.valid) errors.push({ field: '보낼 시각', error: when.error || '보낼 시각을 확인해 주세요.' });
    else if (when.shifted && when.at) {
      timeShifted = true;
      shiftedAtIso = when.at.toISOString();
    }
  }

  const images = Array.isArray(overrides.mmsImagePaths) ? overrides.mmsImagePaths : [];
  // ★ 2026-09-26 한줄로 V2 R1-08 — 글자 45가 아니라 **실제 문장의 바이트**(광고 표기·무료거부 줄·가장 긴 변수 값 포함)로 가른다.
  //   이미지 = MMS · 제목이 있으면 LMS(종전 그대로) · 그 밖은 SMS로 조립해 90바이트를 넘으면 LMS.
  const maxSmsBytes = images.length > 0 || formSubject.trim()
    ? null
    : await measureAgencyMaxSmsBytes({ companyId: auth.companyId, userId: auth.userId, content: analysisContent.trim(), isAd: form.isAd, adText: pre?.adText, recipients: allRecipients });
  const messageType: 'SMS' | 'LMS' | 'MMS' = images.length > 0
    ? 'MMS' : (formSubject.trim() || (maxSmsBytes !== null && maxSmsBytes > SMS_MAX_BYTES) ? 'LMS' : 'SMS');

  // ★(2) 알림 줄 규칙(열은 언제나 **최종 연결값** · 확인 화면에서 바꾸면 바꾼 열 · 최종 연결이 없으면 적지 않는다 = 그 항목은 오류 줄이 알린다):
  //   ① 괄호 자리를 변수로 바꾼 항목은 전부 적는다(이름이 같은 열이어도 = 문안의 괄호가 바뀌었다는 안내 · 괄호 표기로).
  //   ② 그 밖의 항목은 **항목 이름과 다른 이름의 열**로 채울 때 적는다(%항목% 표기 · 저절로 이은 것과 화면에서 고른 것을 가르지 않는다 —
  //      가르면 고른 열이 알림에서 빠진다 · Codex 같은 뜻 1R ~ 3R).
  const nkv = (v: unknown) => String(v || '').replace(/\s+/g, '');
  const finalColumn = (name: string) => varsMatched.find((v) => nkv(v.name) === nkv(name))?.column || null;
  const bracketNames = new Set(bracket.converted.map((c) => nkv(c.from.slice(1, -1))));
  const synonymNotes = varsMatched
    .filter((v) => !!v.column && nkv(v.column) !== nkv(v.name) && !bracketNames.has(nkv(v.name)))
    .map((v) => `문안의 %${v.name}% 자리는 명단 「${v.column}」 열 값으로 고객마다 채웁니다.`);
  const autoNotes = [
    ...bracket.converted
      .map((c) => ({ from: c.from, col: finalColumn(c.from.slice(1, -1)) }))
      .filter((x) => !!x.col)
      .map((x) => `문안의 ${x.from} 자리는 명단 「${x.col}」 열 값으로 고객마다 채웁니다.`),
    ...synonymNotes,
    ...(storeCallbackNote ? [storeCallbackNote] : []),
  ];
  return {
    subject: formSubject, content: analysisContent, isAd: form.isAd, requestedAtIso,
    baseContent,
    // ★ 2026-11-25 빈 자리(채우기 위치 = baseContent) · 후보 열(점 세기 = 명단 전체 행) · 접수 알림 줄
    blanks: findAgencyBlanks(baseContent).map((b) => ({ ...b, label: blankLabel(b), candidates: matchBlankColumns(b, headers, rows) })),
    autoNotes,
    intakeNotes: [
      ...autoNotes,
      ...agencyBlankIntakeLines({
        blanks: findAgencyBlanks(analysisContent),
        suffixDups: findSuffixDup(analysisContent, allRecipients.map((r) => r.vars)),
        emptyRows: countEmptyVarRows(analysisContent, allRecipients.map((r) => r.vars)),
      }),
    ],
    pairs, pairIndex, fillError,
    timeShifted, shiftedAtIso,
    managerPhones, callback, headers, phoneColumn, varsMatched,
    counts: { total: rows.length, valid, dup, invalid, callbackMissing },
    groups,
    allRecipients,
    // 열 방식이면 명단 첫 행의 번호, 고정 번호 방식이면 그 번호(그룹 키가 곧 번호라 같은 값이다)
    primaryCallback: callback.mode === 'fixed' ? callback.number : firstCallback,
    sample,
    sampleRows: rows.slice(0, 50).map((r) => headers.map((h) => r[h] ?? null)),
    // ★ 2026-11-25 한 파일 여러 건 = 건마다 요청서 시트 이름을 붙여 다섯 건이 목록에서 갈린다(file_name 200자)
    messageType, maxSmsBytes, fileName: sheetPick.formSheet ? agencyUnitLabel(listName || '요청서', sheetPick.formSheet) : listName, errors,
    charNotes: { content: copyPrep.ok ? [...new Set([...copyPrep.lines, ...fillCharLines])] : [], recipients: recipientPrep.ok ? recipientPrep.recipients : { count: 0, examples: [] } },
  };
}

/**
 * ★2026-10-18 축 4 — 승인 요청 시각 컬럼(`approval_requested_at` · DDL 1 · 배포 뒤). 탐지 실패 = 없는 것으로(24시간 규칙만 쉰다 · 흐름은 막지 않는다).
 * 워커(찍기 · 만료)와 조작 CT(문안 수정 NULL · 시각 변경 NOW)가 같은 함수를 부른다.
 */
export async function hasApprovalRequestedColumn(): Promise<boolean> {
  try {
    return await hasAgencyColumn(pool, 'approval_requested_at');
  } catch (err: any) {
    console.warn('[agency-send] approval_requested_at 탐지 실패(24시간 규칙 쉼):', err?.message);
    return false;
  }
}

/**
 * ★ 2026-11-25 지금 문안 항목(≤4)마다 값이 빈 수신자 수(승인 링크 · 상세 화면이 읽을 때 셈 · 설계서 §5-3).
 *   판정 = 발송 적재와 같은 키(vars->>이름) · 공백만 = 빈 값. 확인 조건에는 쓰지 않는다(잠금 쥔 채 전체 행 읽기 0).
 */
export async function loadAgencyEmptyVarRows(row: { id: string; current_content?: string | null }): Promise<Array<{ name: string; count: number }>> {
  const names = extractAgencyVars(String(row.current_content || '')).slice(0, 4);
  if (names.length === 0) return [];
  const cols = names.map((_, i) => `COUNT(*) FILTER (WHERE COALESCE(btrim(vars->>$${i + 2}), '') = '')::int AS c${i}`).join(', ');
  const r = await query(`SELECT ${cols} FROM agency_send_recipients WHERE request_id = $1::uuid`, [row.id, ...names]);
  return names.map((name, i) => ({ name, count: Number(r.rows[0]?.[`c${i}`] || 0) })).filter((x) => x.count > 0);
}
