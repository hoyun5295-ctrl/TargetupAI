/**
 * direct-send-core.ts — 직접발송 campaign 생성 핵심 (commit 엔드포인트 + 자동마케팅 자율 발송 공유)
 *
 * /direct-send/commit 본문 중 검증 이후의 "발송 커밋"(staging COUNT · campaign INSERT · 잔액 차감 · worker 트리거)을
 * 함수로 추출. 동작은 원본과 동일(2026-06-04 톤28 504 정정 = 즉시 응답 + COUNT-only 보존).
 * 검증(라인그룹·회신번호 등록·알림톡 게이트)은 호출부(commit/autosend)가 선행한다.
 */
import { assertNotDemoCompany } from './demo-company';   // ★ 2026-10-09 시연 회사 = 발송 0
import { query } from '../config/database';
import { randomUUID } from 'crypto';
import { AdHold, queueEditKey } from './ad-send-gate';   // ★ 2026-11-06 C110 광고 관문 원장 잇기 · ★ C113 D10 주인 해제
import { tryAcquireInflight, releaseInflight } from './inflight-lock';   // ★ C113 8R 큐 편집 잠금
import { prepaidDeduct, prepaidRefund, REFUND_KEYS } from './prepaid';
// ★ 2026-07-30 차감 축 판정 — 환불 축과 같은 CT를 쓴다(갈리면 회계가 어긋난다)
import { resolveRefundAxes, isBrandOnlyChannel } from './billing-types';
import { buildRefundPending } from './refund-pending';
import { sendSystemAlert } from './system-alert';
import { triggerDirectSendWorker } from './direct-send-worker';
import { hasCompanyLineGroup, LINE_GROUP_NOT_SET } from './sms-queue';
import { CAMPAIGN_INSERT_SQL, adTextOn, buildDirectSendCampaignParams, withCampaignId, DirectSendError, type DirectSendSpec } from './direct-send-spec';
import { logCampaignTraining, type TrainingAuthorship } from './training-logger';
import { findSendCopyIssue, knownSendVarNames } from './send-placeholder-gate';
import { composeSpamCheckText, kakaoFallbackSpamItems, prepareFieldMappings, pickCustomVarMappings } from './messageUtils';
import { brandFallbackQueueType } from './brand-message';
import { checkSpamBlockBeforeCharge } from './spam-block';
// ★ 2026-07-12 D-2: 야간 광고 발송 제한 — SEND_HOURS 창 밖 광고 접수 거부(순수 판정 CT 재사용)
import { nightAdRestrictionMessage } from './autosend-policy';
import { SEND_HOURS } from '../config/defaults';
import { parseSplitSetting, splitSpanError, resolveSplitFirstSend } from './send-time-util';
import { filterByIndividualCallback, buildCallbackConfirmResponse, buildCallbackErrorResponse } from './callback-filter';

/**
 * ★ 2026-09-27 한줄로 V2 GATE S5-05(Harold 결정 「광고는 서버가 항상 켬」) — 수신거부 번호를 뺄지 판정.
 * 광고면 사용자 선택(수신거부제거 체크박스)과 무관하게 뺀다(정보통신망법 · 수신 거부자에게 광고 금지). 광고가 아니면 선택대로(기본 켬).
 * 필터가 실제로 도는 자리(건수 CT · 대량 확정 스펙 · 직접발송 동기 · 대량 적재 워커)가 모두 이 판정만 쓴다.
 */
export function effectiveUnsubFilter(adEnabled: boolean, requested: unknown): boolean {
  return adEnabled === true || requested !== false;
}

// ★ 대량 발송 (2026-06-04 톤28 504 정정): 모달 카운트 + commit 차감 공용 헬퍼 — 실제 삭제 없이 COUNT만.
//   중복 = phone당 1건 유지(total - distinct), 수신거부 = distinct phone 중 user_id+phone 매칭.
//   count endpoint / commit / worker가 모두 이 기준이라 모달 숫자 = 실제 발송 정확히 일치.
export async function countStagingFiltered(
  stagingId: string, companyId: string, userId: string,
  dedupEnabled: boolean, unsubFilterEnabled: boolean, adEnabled: boolean,
): Promise<{ total: number; duplicateCount: number; unsubscribeCount: number; sendCount: number }> {
  const totalR = await query(
    `SELECT COUNT(*)::int AS c FROM campaign_send_staging WHERE staging_id = $1 AND company_id = $2`,
    [stagingId, companyId]
  );
  const total = totalR.rows[0]?.c || 0;
  let duplicateCount = 0;
  if (dedupEnabled !== false) {
    const r = await query(
      // ★ 2026-09-27 한줄로 V2 m128 — 회사 조건(총수와 같게). 옛: 남의 stagingId를 알면 그 명단의 중복 수가 보였다.
      `SELECT (COUNT(*) - COUNT(DISTINCT phone))::int AS c FROM campaign_send_staging WHERE staging_id = $1 AND company_id = $2`,
      [stagingId, companyId]
    );
    duplicateCount = r.rows[0]?.c || 0;
  }
  let unsubscribeCount = 0;
  if (effectiveUnsubFilter(adEnabled, unsubFilterEnabled)) {   // ★ 2026-09-27 S5-05 광고면 항상
    // (user_id, phone) 인덱스 사용 — staging × unsubscribes 균등 조인이라 self-join과 달리 대량에서도 빠르다.
    const r = await query(
      // ★ 2026-09-27 한줄로 V2 m125 — 중복제거를 끄면 수신거부 번호의 줄이 여러 개일 수 있고 워커는 그 줄을 전부 지운다 → 줄 수로 센다.
      //   켜면 중복은 duplicateCount가 이미 빼므로 번호 수(DISTINCT)가 맞다.
      `SELECT COUNT(${dedupEnabled !== false ? 'DISTINCT s.phone' : '*'})::int AS c
       FROM campaign_send_staging s
       JOIN unsubscribes u ON u.user_id = $2 AND u.phone = s.phone
       WHERE s.staging_id = $1 AND s.company_id = $3`,
      [stagingId, userId, companyId]
    );
    unsubscribeCount = r.rows[0]?.c || 0;
  }
  const sendCount = Math.max(total - duplicateCount - unsubscribeCount, 0);
  return { total, duplicateCount, unsubscribeCount, sendCount };
}

/**
 * ★ 2026-11-02 엔진 재설계 E1-4(설계 1R D1-5 · 2R D2-4) — 명단 서명 = 실제 발송 집합(중복 제거 · 수신거부 거름 = countStagingFiltered 와 같은 기준)의
 *   번호마다 md5 앞 63비트를 numeric 으로 더한 정확한 합 + 수. 순서 무관 · 정렬 0 · 500만 행도 한 번 훑기.
 *   「보여 준 명단 = 나가는 명단」 — 적재 응답이 이 값을 주고 commit 이 자기 제외를 마친 뒤 같은 값으로 대조한다(수가 같아도 사람이 바뀌면 잡는다).
 */
export async function stagingSendSignature(
  stagingId: string, companyId: string, unsubUserId: string, dedupEnabled: boolean, applyUnsub: boolean,
): Promise<string> {
  const r = await query(
    `SELECT COUNT(*)::bigint AS n,
            COALESCE(SUM((('x' || substr(md5(x.phone), 1, 16))::bit(64)::bigint & 9223372036854775807)::numeric), 0)::text AS sig
       FROM (SELECT ${dedupEnabled ? 'DISTINCT ' : ''}s.phone FROM campaign_send_staging s
              WHERE s.staging_id = $1 AND s.company_id = $2
                ${applyUnsub ? 'AND NOT EXISTS (SELECT 1 FROM unsubscribes u WHERE u.user_id = $3 AND u.phone = s.phone)' : ''}) x`,
    applyUnsub ? [stagingId, companyId, unsubUserId] : [stagingId, companyId],
  );
  return `${r.rows[0]?.n ?? 0}:${r.rows[0]?.sig ?? '0'}`;
}

/** ★ 2026-11-02 E1-4 — 적재 표에서 번호당 첫 행만 남긴다(명단 고정 · 지운 행 수) */
export async function dedupStagingRows(stagingId: string, companyId: string): Promise<number> {
  const r = await query(
    `DELETE FROM campaign_send_staging s USING campaign_send_staging t
      WHERE s.staging_id = $1::uuid AND t.staging_id = $1::uuid AND s.company_id = $2::uuid AND t.company_id = $2::uuid
        AND s.phone = t.phone AND s.id > t.id`,
    [stagingId, companyId],
  );
  return r.rowCount || 0;
}

/**
 * ★ 2026-09-29 한줄로 V2 R112 — 직접 타겟 발송이 옛 동기 경로(/direct-send)에서 받던 확인 두 가지를 적재 경로에서도 준다(더하기만).
 *   ① 이름 빈 행 수(%이름% 경고 · 옛 화면 판정 `!r.name || 공백` 과 같다)
 *   ② 수신자별 회신번호 제외 판정 — callback-filter CT 그대로(없음·미등록·배정) · 응답 모양도 동기 경로와 같다.
 *      발송 워커가 같은 CT로 같은 행을 빼므로 여기 숫자 = 실제 제외. 중복제거를 켜면 번호당 첫 행만 본다(동기 경로 순서와 같다).
 *      sendCountAfterCallback = 회신번호 제외 뒤 수신거부까지 뺀 실제 발송 인원(발송 확인 창 숫자 · 워커 결과와 같은 집합:
 *      워커 = 중복·수신거부 삭제 → 청크마다 회신번호 제외. 거르는 순서만 다르고 남는 집합은 같다).
 *   요청한 것만 센다 — 직접발송 창은 이 칸을 요청하지 않아 동작·비용 무변경.
 */
export async function countStagingChecks(
  stagingId: string, companyId: string,
  opts: {
    nameEmpty: boolean; individualCallback: boolean; callbackUserId?: string; dedupEnabled: boolean;
    /** 수신거부를 빼는가(effectiveUnsubFilter 결과)와 수신거부 원장 사용자 — 회신번호 제외 뒤 실제 발송 인원 계산용 */
    applyUnsub?: boolean; unsubUserId?: string;
  },
): Promise<{
  nameEmptyCount?: number;
  callbackConfirm?: ReturnType<typeof buildCallbackConfirmResponse>;
  callbackError?: ReturnType<typeof buildCallbackErrorResponse>;
  sendCountAfterCallback?: number;
}> {
  const out: {
    nameEmptyCount?: number;
    callbackConfirm?: ReturnType<typeof buildCallbackConfirmResponse>;
    callbackError?: ReturnType<typeof buildCallbackErrorResponse>;
    sendCountAfterCallback?: number;
  } = {};
  if (opts.nameEmpty) {
    const r = await query(
      `SELECT COUNT(*)::int AS c FROM campaign_send_staging
        WHERE staging_id = $1 AND company_id = $2 AND COALESCE(btrim(name), '') = ''`,
      [stagingId, companyId],
    );
    out.nameEmptyCount = r.rows[0]?.c || 0;
  }
  if (opts.individualCallback) {
    const r = await query(
      `SELECT phone, callback FROM campaign_send_staging WHERE staging_id = $1 AND company_id = $2 ORDER BY id`,
      [stagingId, companyId],
    );
    let rows: any[] = r.rows;
    if (opts.dedupEnabled !== false) {
      const seen = new Set<string>();
      rows = rows.filter((x: any) => (seen.has(x.phone) ? false : (seen.add(x.phone), true)));
    }
    const cb = await filterByIndividualCallback(rows, companyId, opts.callbackUserId);
    if (cb.filtered.length === 0) out.callbackError = buildCallbackErrorResponse(cb.callbackMissingCount, cb.callbackUnregisteredCount);
    else if (cb.callbackSkippedCount > 0) {
      out.callbackConfirm = buildCallbackConfirmResponse(cb, cb.filtered.length);
      let unsub = new Set<string>();
      if (opts.applyUnsub && opts.unsubUserId) {
        const phones = [...new Set(cb.filtered.map((x: any) => String(x.phone)))];
        const u = await query(`SELECT DISTINCT phone FROM unsubscribes WHERE user_id = $1 AND phone = ANY($2::text[])`, [opts.unsubUserId, phones]);
        unsub = new Set(u.rows.map((x: any) => String(x.phone)));
      }
      out.sendCountAfterCallback = cb.filtered.filter((x: any) => !unsub.has(String(x.phone))).length;
    }
  }
  return out;
}

/**
 * ★ 2026-09-29 한줄로 V2 R112 (Codex 1R·2R·3R high) — 수신자별 회신번호 제외를 **차감·분할 계산 전에** 확정한다.
 *   옛: /direct-send/commit 은 제외 전 인원으로 차감하고 워커가 청크마다 빼며 미적재(total − sent)로 현금 환불했다 →
 *   ①차감에 쓰인 무료 문자량은 현금 환불로 돌아오지 않았고(prepaid) ②잔액이 실제 발송분만큼만 있으면 402
 *   ③분할 회차 순번을 제외될 행이 차지해 실제 발송 시각이 밀렸다. 옛 동기 경로(/direct-send)는 차감 전에 뺐다.
 *   이 함수는 **판정만** 한다(읽기) — 뺄 행은 확정 입구가 원본에서 정해지는 보관 칸으로 옮기고(staging-sweeper parkStagingRows)
 *   접수되면 칸을 지우고 실패하면 되돌린다. 캠페인은 원본 id 하나만 가리킨다(중복 접수 409 판정과 같은 식별자).
 *   판정 = callback-filter CT(동기 경로 · 워커 · countStagingChecks 와 같은 판정). 중복제거를 켜면 번호당 첫 행(id 순)으로 판정하고
 *   제외된 번호는 그 번호의 행을 모두 옮긴다(워커 중복제거가 첫 행을 남기는 것과 같은 집합 · countStagingChecks 가 보여 준 집합과 같다).
 */
export async function planIndividualCallbackExclusion(
  stagingId: string, companyId: string, callbackUserId: string | undefined, dedupEnabled: boolean,
): Promise<{ moveIds: string[]; removed: number; remaining: number; callbackMissingCount: number; callbackUnregisteredCount: number }> {
  const r = await query(
    `SELECT id, phone, callback FROM campaign_send_staging WHERE staging_id = $1 AND company_id = $2 ORDER BY id`,
    [stagingId, companyId],
  );
  const rows: Array<{ id: string; phone: string; callback: string | null }> = r.rows.map((x: any) => ({ id: String(x.id), phone: String(x.phone), callback: x.callback }));
  let judged = rows;
  if (dedupEnabled) {
    const seen = new Set<string>();
    judged = rows.filter((x) => (seen.has(x.phone) ? false : (seen.add(x.phone), true)));
  }
  // CT 가 행을 고치므로(회신번호 폴백 복사) 사본으로 판정한다
  const cb = await filterByIndividualCallback(judged.map((x) => ({ ...x })), companyId, callbackUserId);
  const kept = new Set(cb.filtered.map((x: any) => String(x.id)));
  let moveIds: string[];
  if (dedupEnabled) {
    const badPhones = new Set(judged.filter((x) => !kept.has(x.id)).map((x) => x.phone));
    moveIds = rows.filter((x) => badPhones.has(x.phone)).map((x) => x.id);
  } else {
    moveIds = rows.filter((x) => !kept.has(x.id)).map((x) => x.id);
  }
  return {
    moveIds,
    removed: judged.length - kept.size,
    remaining: kept.size,
    callbackMissingCount: cb.callbackMissingCount,
    callbackUnregisteredCount: cb.callbackUnregisteredCount,
  };
}

/**
 * ★ 2026-09-27 한줄로 V2 R119 — 스테이징 정제(중복·수신거부 · countStagingFiltered)와 **같은 기준**으로 수신자 목록을 먼저 거른다.
 *   수신자별 산출물(DM 열람 토큰 등)을 정제 전에 만들면 실제로 안 나간 사람도 '발송'으로 잡힌다.
 *   중복 = 번호당 첫 행만(목록 순서 유지) · 수신거부 = 광고면 항상(effectiveUnsubFilter) · 번호 없는 행은 뺀다.
 */
export async function preFilterRecipientsLikeStaging<T extends { phone?: any }>(
  recipients: T[], userId: string, adEnabled: boolean, unsubFilterEnabled: unknown = true,
): Promise<T[]> {
  const seen = new Set<string>();
  const deduped: T[] = [];
  for (const r of recipients) {
    const p = String(r.phone || '').replace(/\D/g, '');
    if (!p || seen.has(p)) continue;
    seen.add(p);
    deduped.push(r);
  }
  if (!effectiveUnsubFilter(adEnabled, unsubFilterEnabled) || deduped.length === 0) return deduped;
  const phones = deduped.map((r) => String(r.phone || '').replace(/\D/g, ''));
  const u = await query(
    `SELECT DISTINCT phone FROM unsubscribes WHERE user_id = $1 AND phone = ANY($2::text[])`,
    [userId, phones],
  );
  const blocked = new Set(u.rows.map((x: any) => String(x.phone)));
  return deduped.filter((r) => !blocked.has(String(r.phone || '').replace(/\D/g, '')));
}

/** ★ 2026-11-07 C113 8R — 캠페인 INSERT(관문 길 = 미리 만든 id 칸만 덧붙임 · 옛 길 presetId 없음 = 그 자리 문장 그대로) */
export function queryCampaignInsert(sql: string, params: any[], presetId: string | null) {
  if (!presetId) return query(sql, params);
  const ins = withCampaignId(sql, params, presetId);
  return query(ins.sql, ins.params);
}

type DirectSendCtx = Parameters<typeof createDirectSendCampaign>[1];
type DirectSendTraining = Parameters<typeof createDirectSendCampaign>[2];
/** ★ C113 D10 · 8R — 관문 길이 쥔 것(미리 만든 캠페인 id · 예약 주인 표식) · undefined = 입구가 부름(길 판정 전) · null = 옛 길 */
type GateHold = { presetId: string; hold: AdHold };

/**
 * ★ 2026-11-07 C113 D10 · 8R — 관문 길 싸개(입구가 광고 관문 원장 묶음 spec.adGateBatchId 를 넘긴 때만 · 원장을 쓴 판정):
 *   ① 캠페인 id 를 INSERT 전에 만들어 큐 편집 잠금 `queue-edit:<id>` 를 먼저 잡고 그 id 로 넣는다(행이 보이는 첫 순간에 이미 잠김 ·
 *      예약 변경 · 수신자 삭제가 맨 앞에서 본다) ② 활성화 문장 직전까지 예약을 쥐고 그 전 출구 = 이어지지 않은 예약 해제(활성화 뒤 실패 = 해제 0)
 *   ③ 잇기 = 활성화 성공 뒤 ④ 잠금 = 잇기가 끝난 뒤 놓는다.
 */
async function createDirectSendCampaignGated(spec: DirectSendSpec, ctx: DirectSendCtx, training: DirectSendTraining): Promise<{ campaignId: string; accepted: number }> {
  const gateBatch = String(spec.adGateBatchId);
  const presetId = randomUUID();
  const editLock = queueEditKey(presetId);
  tryAcquireInflight(editLock);   // 새 id = 늘 잡힘
  const hold = new AdHold(ctx.companyId);
  hold.take(true, gateBatch);   // 입구가 넘긴 소유를 이어받음(입구는 pass 로 내려놓았다)
  try {
    const out = await createDirectSendCampaign(spec, ctx, training, { presetId, hold });
    await hold.handoff(out.campaignId);   // 잇기 = 활성화 성공 뒤(소유는 활성화 문장 앞에서 이미 내려놓음 · 실패 = 장애 줄 · 발송 계속 1107 Harold)
    return out;
  } finally {
    await hold.settle();   // 활성화 문장 앞에서 끝난 출구 = 쥔 예약 해제(그 뒤 = 해제 0)
    releaseInflight(editLock);
  }
}

/**
 * campaign 1건 생성(send_phase='queued') + 잔액 차감 + worker 트리거.
 * 검증·정제 건수(total)는 호출부가 선행. 잔액 부족이면 campaign 롤백 후 DirectSendError(402) throw.
 * ★ C113 D23 — 몸 = HEAD 그대로(옛 길) · 입구가 원장 묶음을 넘기면 맨 앞에서 관문 길 싸개로 돌아 들어온다(gate = 쥔 것).
 */
export async function createDirectSendCampaign(
  spec: DirectSendSpec,
  ctx: {
    companyId: string; userId: string;
    /**
     * ★2026-09-13(3) 활성화 조건(선택). `preparing → queued` 전환 UPDATE에 AND로 붙는다(파라미터 번호는 $2부터).
     * 조건이 거짓이면 전환이 0행 → 아래 실패 분기가 preparing 캠페인을 중화하고 차감을 환불 의무로 남긴다(한 통도 안 나간다).
     * 대행발송은 "이 시도가 아직 접수를 소유하는가"를 접수 행 FOR SHARE로 건다(멈춘 시도 인수와 직렬화 · agency-send-worker).
     * 비우면 종전 문장 그대로다(다른 호출부 무변경).
     */
    activationGuard?: { sql: string; params: any[] };
    /** ★ 2026-12-31 C225 — 캠페인 INSERT 바로 앞에서 한 번 부른다. 불리기 전에 던졌으면 만든 캠페인도 걷은 돈도 없다(까닭과 상관없이 접수 안 됨이 확실). */
    onInsert?: () => void;
  },
  training?: { finalSource?: 'manual' | 'selected_as_is' | 'edited'; userPrompt?: string; aiMessages?: string[]; authorship?: TrainingAuthorship },
  gate?: GateHold | null,
): Promise<{ campaignId: string; accepted: number }> {
  if (gate === undefined && spec.adGateBatchId) return createDirectSendCampaignGated(spec, ctx, training);   // ★ C113 관문 길(원장 묶음을 넘긴 입구만)
  // ★ 2026-10-09 시연 회사 = 발송 0 — 사람 직접 발송 · DM 대상 발송 · 플래너 · 대행의 공통 길목(자동마케팅은 이보다 앞에서 끊는다)
  await assertNotDemoCompany(ctx.companyId);
  // ★ 2026-12-31 C225(R143) — 라인이 없으면 어느 길로 와도 접수하지 않는다(캠페인 INSERT · 차감 앞). 이보다 먼저 크레딧을 걷는 호출부
  //   (DM 첫 발행 · 자동마케팅 회차)는 걷기 전에 같은 함수를 부른다 · 플래너 문안비는 onInsert 경계로 그 자리에서 되돌린다.
  if (!(await hasCompanyLineGroup(ctx.companyId, ctx.userId))) throw new DirectSendError(LINE_GROUP_NOT_SET.code, LINE_GROUP_NOT_SET.message);
  // ★ 2026-07-02 링크 placeholder 발송 가드 — [링크를 입력해주세요]/{{LINK: 잔존 시 실발송 차단.
  //   직접발송 commit + 자율발송 + DM 공통 길목 (혜택 placeholder 차단과 동일 철학 — 미완성 문안 고객 발송 0).
  // ★ 2026-09-30 AI 혜택 자리까지 · 제목도(발송 길목 CT send-placeholder-gate · 링크 문구 · 코드는 종전 그대로).
  //   알림톡 실패 대체문안 · 대체 제목도 고객에게 나가는 글이다(Codex 0930 1R — 이 길목만 본문 · 제목만 보고 있었다).
  // ★ 2026-11-22 C160 S2 — 없는 변수도 같은 길목(주소록 줄을 넘기는 길 = 매핑 이름 + 주소록 칸 · 캠페인 INSERT · 차감 앞 = DEFINITE_NO_COMMIT)
  //   S4 — 판정에 쓴 같은 매핑에서 글에 든 커스텀 칼럼만 발송 자료에 싣는다(일꾼이 양보 · 재개 때 다시 읽어도 확정 때의 칸으로 채운다 · 호출자 값은 덮는다)
  const coreBodies = [spec.message, spec.alimtalkNextContents];
  const coreMappings = coreBodies.some((t) => String(t || '').includes('%')) ? await prepareFieldMappings(ctx.companyId) : {};
  const sendPh = findSendCopyIssue({ bodies: coreBodies, others: [spec.subject, spec.alimtalkNextSubject] }, knownSendVarNames(Object.keys(coreMappings), true));
  if (sendPh) throw new DirectSendError(sendPh.code, sendPh.error, 400);
  spec = { ...spec, varMappings: pickCustomVarMappings(coreMappings, coreBodies) };

  // ★ 2026-07-12 D-2: 야간 광고 발송 제한(정보통신망법) — 광고(adEnabled)는 발송 시각(즉시=지금,
  //   예약=예약 시각 KST)이 발송 가능 창 밖이면 접수 거부. 직접발송·DM 발송·자율발송 공통 길목(1곳 = 전 경로).
  //   정보성(adEnabled=false)은 무영향. 자동마케팅은 상류 클램프로 주간에만 도달(이중 안전).
  //   ★ 2026-09-26 판정·문장은 CT(autosend-policy nightAdRestrictionMessage) 하나 — 동기 /direct-send도 같은 함수를 쓴다.
  const nightAdMsg = nightAdRestrictionMessage(spec.adEnabled, spec.scheduled, spec.scheduledAt, SEND_HOURS.start, SEND_HOURS.end);
  if (nightAdMsg) {
    throw new DirectSendError('NIGHT_AD_RESTRICTED', nightAdMsg, 400);
  }

  // ★ 2026-10-03 전송자격인증 5.2 — 금칙어 **차단**(캠페인 생성 · 차감 앞 · 원문 판정). 문자로 나가는 문안만 본다.
  //   직접발송 commit · DM · 자율발송 · 플래너 · 대행발송이 모두 이 길목을 지난다 — 소비처는 코드 SPAM_BLOCKED 로 갈래를 탄다.
  //   CT = utils/spam-block.ts(판정 · 기록 · 실패 시 통과) · 입력 = messageUtils composeSpamCheckText
  const spamChannel = spec.sendChannel || 'sms';
  if (spamChannel === 'sms' || spamChannel === 'both') {
    const spamVerdict = await checkSpamBlockBeforeCharge({
      items: [{
        text: composeSpamCheckText({ message: spec.message || '', subject: spec.subject || '', msgType: spec.msgType, isAd: adTextOn(spec.adEnabled, spec.adTextApplies) }),
        recipients: spec.total,
      }],
      companyId: ctx.companyId, userId: ctx.userId, source: spec.sendType || 'direct_core',
    });
    if (spamVerdict.blocked) throw new DirectSendError(spamVerdict.code, spamVerdict.notice, 400);
  }
  // ★ 2026-11-05 C107 D-17 · 뿌리 R63 — 카카오(브랜드 · 알림톡)가 실패해 문자로 나가는 대체 문구도 같은 판정(원문 한 번 · 차감 앞).
  //   브랜드 = 본문을 대체 문구로 쓴다(processor 와 같은 기본 'SM') · 알림톡 = 대체 유형(L · S = 본문 그대로 · A · B = 대체문안).
  const fbSpamItems = isBrandOnlyChannel(spamChannel)
    ? kakaoFallbackSpamItems({ nextType: brandFallbackQueueType(spec.kakaoResendType || 'SM'), nextContents: spec.message || '', isAd: adTextOn(spec.adEnabled, spec.adTextApplies), recipients: spec.total })
    : spamChannel === 'alimtalk'
      ? kakaoFallbackSpamItems({ nextType: spec.alimtalkNextType, nextContents: spec.alimtalkNextContents, titleStr: spec.alimtalkNextSubject, originalText: spec.message, isAd: false, recipients: spec.total })
      : [];
  if (fbSpamItems.length > 0) {
    const fbSpam = await checkSpamBlockBeforeCharge({ items: fbSpamItems, companyId: ctx.companyId, userId: ctx.userId, source: spec.sendType || 'direct_core' });
    if (fbSpam.blocked) throw new DirectSendError(fbSpam.code, fbSpam.notice, 400);
  }

  // ★ 2026-09-28 분할 값 검사 + 끝나는 날 한도(CT send-time-util) — 직접발송 commit·자율 발송 공통 길목. 캠페인 생성·차감 전에 막는다.
  //   저장 설정(send_config)에는 검사를 통과한 값(정수 건수·간격)을 싣는다 — 워커는 readStoredSplit로 읽는다.
  const splitParsed = parseSplitSetting(spec.splitEnabled, spec.splitCount, spec.splitIntervalMinutes);
  if (!splitParsed.ok) throw new DirectSendError(splitParsed.code, splitParsed.error, 400);
  if (splitParsed.split) {
    const splitBase = spec.scheduled && spec.scheduledAt ? new Date(spec.scheduledAt) : new Date();
    const spanErr = splitSpanError(splitBase, spec.total, splitParsed.split);
    if (spanErr) throw new DirectSendError('SPLIT_SPAN_TOO_LONG', spanErr, 400);
    // ★ 2026-10-13 B-1013-1 — 분할 첫 회차가 접수 시각보다 뒤면(발송 창 밖 접수 = 다음 날 08:00) 그 시각의 예약으로
    //   기록한다. 아래 INSERT(상태 · scheduled_at) · 워커 시각 계산(send_config) · 종결 상태 · 응답 문구가 이 값을 따른다.
    //   야간 광고 차단(위)은 접수 값으로 이미 판정했다 — 광고를 이 정규화로 통과시키지 않는다.
    const firstSend = resolveSplitFirstSend({ scheduled: spec.scheduled, scheduledAt: spec.scheduledAt, split: splitParsed.split });
    spec = {
      ...spec,
      splitEnabled: true, splitCount: splitParsed.split.count, splitIntervalMinutes: splitParsed.split.intervalMinutes,
      scheduled: firstSend.scheduled, scheduledAt: firstSend.scheduledAt,
    };
  }

  // ★ C113 8R — 관문 길 = 미리 만든 id 로 넣는다(잠금이 행 공개보다 먼저) · 옛 길 = HEAD 문장 그대로
  ctx.onInsert?.();
  const campaignResult = gate
    ? await queryCampaignInsert(CAMPAIGN_INSERT_SQL, buildDirectSendCampaignParams(spec, ctx), gate.presetId)
    : await query(CAMPAIGN_INSERT_SQL, buildDirectSendCampaignParams(spec, ctx));
  const campaignId = campaignResult.rows[0].id;

  // 잔액 차감 (정제 후 total) — 실패 시 campaign 롤백 (원본 commit과 동일).
  // ★ 2026-07-30 적대검증 critical 수용 — 채널 리터럴('kakao'→KAKAO)이 브랜드 발송을 알림톡 단가로
  //   깎고 both의 브랜드분을 무료로 내보내던 축 오류. 차감 축은 환불 축과 같은 CT(resolveRefundAxes)로:
  //   kakao/kakao_brand=BRAND 단일, both=message_type+BRAND 이중(campaigns.ts 라우트와 동일 계약),
  //   alimtalk/sms=message_type. 뒤 축 실패 시 앞 축을 회수하고 롤백한다(한쪽만 깎인 채 남기지 않는다).
  const directChannel = spec.sendChannel || 'sms';
  const deductAxes = resolveRefundAxes(directChannel, spec.msgType);
  const deductedTypes: string[] = [];
  for (const axis of deductAxes) {
    // ★ 2026-09-13 브랜드 축 단가는 대상(친구·비친구)으로 갈린다 — 적재(direct-send-processor)와 같은 기본값 'I'.
    // ★ 2026-09-26 한줄로 V2 F01·F04 알림톡(알림톡 창·마케팅 플래너)이면 차감 행에 결과별 정산 단가를 싣는다.
    // ★ 2026-11-05 C107 D-12 — 브랜드 전용 + 문자 대체 = 결과별 단가(processor 와 같은 기본 'SM' · both = 대체 끔)
    const coreBrandFb = isBrandOnlyChannel(directChannel) ? brandFallbackQueueType(spec.kakaoResendType || 'SM') : 'N';
    const deduct = await prepaidDeduct(ctx.companyId, spec.total, axis.type, campaignId, ctx.userId, 'campaign', { targeting: spec.kakaoTargeting || 'I', form: 'FREE' }, { alimtalk: directChannel === 'alimtalk', brandFallback: axis.type === 'BRAND' && coreBrandFb !== 'N' ? coreBrandFb : null });
    if (!deduct.ok) {
      // ★ 2026-07-30 (2R): 보상은 ok까지 확인한다 — prepaidRefund는 실패해도 throw 없이 ok=false로 돌아온다.
      //   회수가 하나라도 미완이면 캠페인을 지우지 않는다(지우면 durable 의무를 붙일 곳이 사라져 영구 미환불).
      //   대신 발송만 못 하게 중화(send_phase='failed' — 워커는 'queued'만 집는다)하고 refundPending을 남겨
      //   워커 재시도가 소진하게 한다. 회수 키는 재시도 워커와 같은 NOT_LOADED — 항아리가 갈리면
      //   초기 부분 회수 위에 재시도가 겹쳐 이중 환불이 된다(같은 항아리 = 누적 목표 멱등).
      const revertFailedTypes: string[] = [];
      for (const doneType of deductedTypes) {
        try {
          const rev = await prepaidRefund(
            ctx.companyId, spec.total, doneType, campaignId,
            `${axis.type} 차감 실패로 ${doneType} 차감분 회수`, 'campaign', { refundKey: REFUND_KEYS.NOT_LOADED },
          );
          if (!rev.ok) revertFailedTypes.push(doneType);
        } catch (revertErr) {
          revertFailedTypes.push(doneType);
          console.error(`[direct-send-core][보상실패] campaign=${campaignId} ${doneType} ${spec.total}건 회수 실패:`, revertErr);
        }
      }
      if (revertFailedTypes.length > 0) {
        // ★ 2026-07-30 (3R): 중화 + 의무 기록을 **단일 원자 UPDATE**로 — 두 쓰기 사이가 곧 유실 창이다.
        // ★ 2026-07-31 (4R): WHERE에 send_phase='preparing' 가드 — 이 시점의 캠페인은 preparing뿐이지만,
        //   가드 없는 상태 덮어쓰기는 이 부류 사고의 씨앗이라 전 지점 동일 계약으로 좁힌다.
        //   실패·0행이면 캠페인은 preparing 그대로 = 워커가 절대 안 집는다(발송 fail-closed) — 경보로 사람 호출.
        //   deductedTypes는 최대 1개(뒤 축이 실패하면 루프가 끝난다) — 단일 슬롯으로 충분.
        try {
          const neutralized = await query(
            `UPDATE campaigns
                SET send_phase = 'failed', status = 'failed',
                    send_config = jsonb_set(COALESCE(send_config, '{}'::jsonb), '{refundPending}', $2::jsonb),
                    updated_at = NOW()
              WHERE id = $1 AND send_phase = 'preparing'`,
            [campaignId, JSON.stringify(buildRefundPending(spec.total, revertFailedTypes[0]))],
          );
          if (neutralized.rowCount !== 1) throw new Error(`중화 UPDATE rowCount=${neutralized.rowCount}`);
        } catch (neutralizeErr: any) {
          console.error(`[direct-send-core][CRITICAL] campaign=${campaignId} 중화·의무 기록 실패 — ${revertFailedTypes[0]} ${spec.total}건 수동 환불 필요:`, neutralizeErr?.message || neutralizeErr);
          void sendSystemAlert({
            companyId: ctx.companyId,
            dedupKey: `direct-deduct-orphan:${campaignId}`,
            message: `직접발송 차감 보상 미완 — campaign=${campaignId} ${revertFailedTypes[0]} ${spec.total}건 수동 환불 확인 필요(캠페인은 preparing으로 발송 차단됨)`,
          });
        }
      } else {
        await query('DELETE FROM campaigns WHERE id = $1', [campaignId]);
      }
      throw new DirectSendError('INSUFFICIENT_BALANCE', deduct.error || '잔액이 부족합니다.', 402, {
        insufficientBalance: true, balance: deduct.balance, requiredAmount: deduct.amount,
      });
    }
    deductedTypes.push(axis.type);
  }

  // ★ 2026-07-30 (3R): 차감이 전부 성공한 뒤에야 발송 가능 상태로 전환 — INSERT 시점은 'preparing'이라
  //   워커 due 쿼리('queued')에 걸리지 않는다.
  // ★ 2026-07-31 (4R): 전환 UPDATE는 커밋됐는데 클라이언트만 오류를 받을 수 있다(연결 단절 등).
  //   그때 무조건 중화하면 이미 워커가 집어 발송 중인 캠페인을 failed로 덮고 전액 환불 의무까지 남긴다
  //   (발송+환불 이중 이득). 그래서 실패 시 **실제 phase를 재확인**하고:
  //   - queued/processing/sent = 전환이 실제로 됐다 → 정상 흐름 계속(환불·throw 없음)
  //   - preparing = 진짜 실패 → preparing 가드 원자 중화+의무 기록 후 COMMIT_FAILED
  //   - 재확인 불능/그 외 = 미확정 → 경보로 사람 호출 후 COMMIT_FAILED(자동 환불 기록 금지)
  if (gate) gate.hold.pass();   // ★ C113 D10 — 활성화 문장부터는 나갈 수 있다 = 그 뒤 실패에 예약 해제 0
  try {
    const guard = ctx.activationGuard;
    const activated = await query(
      `UPDATE campaigns SET send_phase = 'queued', updated_at = NOW() WHERE id = $1 AND send_phase = 'preparing'${guard ? ` AND ${guard.sql}` : ''}`,
      [campaignId, ...(guard ? guard.params : [])],
    );
    if (activated.rowCount !== 1) throw new Error(`queued 전환 rowCount=${activated.rowCount}`);
  } catch (activateErr: any) {
    let phaseAfter: string | null = null;
    try {
      const reread = await query(`SELECT send_phase FROM campaigns WHERE id = $1`, [campaignId]);
      phaseAfter = reread.rows[0]?.send_phase ?? null;
    } catch { /* 재확인 자체가 실패 — 아래 미확정 분기 */ }

    if (phaseAfter === 'queued' || phaseAfter === 'processing' || phaseAfter === 'sent') {
      // 전환은 커밋돼 있었다 — 발송은 정상 진행 중이므로 아무것도 되돌리지 않는다.
      console.warn(`[direct-send-core] campaign=${campaignId} queued 전환 오류 후 재확인 — phase=${phaseAfter}, 정상 흐름 계속:`, activateErr?.message || activateErr);
    } else if (phaseAfter === 'preparing') {
      console.error(`[direct-send-core][CRITICAL] campaign=${campaignId} queued 전환 실패 — 차감 ${deductedTypes.join('/')} ${spec.total}건 환불 의무 기록:`, activateErr?.message || activateErr);
      const pendingRecord: any = buildRefundPending(spec.total, deductedTypes[0] || spec.msgType);
      if (deductedTypes.length > 1) pendingRecord.brand = { count: spec.total, messageType: deductedTypes[1] };
      try {
        const neutralized = await query(
          `UPDATE campaigns
              SET send_phase = 'failed', status = 'failed',
                  send_config = jsonb_set(COALESCE(send_config, '{}'::jsonb), '{refundPending}', $2::jsonb),
                  updated_at = NOW()
            WHERE id = $1 AND send_phase = 'preparing'`,
          [campaignId, JSON.stringify(pendingRecord)],
        );
        if (neutralized.rowCount !== 1) throw new Error(`중화 UPDATE rowCount=${neutralized.rowCount}`);
      } catch (neutralizeErr: any) {
        console.error(`[direct-send-core][CRITICAL] campaign=${campaignId} 활성화 실패 중화 미완:`, neutralizeErr?.message || neutralizeErr);
        void sendSystemAlert({
          companyId: ctx.companyId,
          dedupKey: `direct-deduct-orphan:${campaignId}`,
          message: `직접발송 활성화 실패 + 중화 미완 — campaign=${campaignId} ${deductedTypes.join('/')} ${spec.total}건 수동 확인 필요(preparing 발송 차단 상태)`,
        });
      }
      throw new DirectSendError('COMMIT_FAILED', '발송 접수에 실패했습니다. 차감분은 자동 환불됩니다. 잠시 후 다시 시도해주세요.', 500);
    } else {
      // 미확정(재확인 실패·행 없음 등) — 자동 환불을 기록하면 실제 발송과 겹칠 수 있다. 사람이 판정한다.
      void sendSystemAlert({
        companyId: ctx.companyId,
        dedupKey: `direct-deduct-orphan:${campaignId}`,
        message: `직접발송 활성화 결과 미확정 — campaign=${campaignId} ${deductedTypes.join('/')} ${spec.total}건, 발송·차감 상태 수동 확인 필요`,
      });
      throw new DirectSendError('COMMIT_FAILED', '발송 접수 상태를 확인하지 못했습니다. 발송 내역을 확인한 뒤 다시 시도해주세요.', 500);
    }
  }

  // AI 학습 데이터 적재 — 직접발송·자율발송 공통 길목(fire-and-forget, 발송·돈 영향 0, source_ref 멱등).
  const trainingMsgType: 'SMS' | 'LMS' | 'MMS' | 'KAKAO' =
    (directChannel === 'kakao' || directChannel === 'alimtalk')
      ? 'KAKAO'
      : (String(spec.msgType || 'LMS').toUpperCase() as 'SMS' | 'LMS' | 'MMS');
  void logCampaignTraining({
    campaignId,
    companyId: ctx.companyId,
    messageType: trainingMsgType,
    isAd: spec.adEnabled === true,
    targetCount: spec.total,
    finalMessage: spec.message || '',
    finalSource: training?.finalSource || 'manual',
    userPrompt: training?.userPrompt,
    aiMessages: training?.aiMessages,
    sendAt: spec.scheduled && spec.scheduledAt ? new Date(spec.scheduledAt) : undefined,
    authorship: training?.authorship,
  });

  // worker 즉시 트리거 (5초 대기 없이)
  triggerDirectSendWorker(campaignId);
  return { campaignId, accepted: spec.total };
}
