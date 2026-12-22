/**
 * direct-send-spec.ts — 직접발송 campaign INSERT 스펙(순수)
 *
 * /direct-send/commit과 자동마케팅 자율 발송이 공유하는 campaign 생성 파라미터를 합성한다.
 * DB 미import(순수) — 컬럼 순서/기본값 회귀를 테스트로 고정.
 * 실제 INSERT/차감/트리거는 direct-send-core.ts createDirectSendCampaign가 수행.
 */
import { isDirectPipelineSendType } from './send-type-axis';
import type { MmsImageItem } from './mms-image-util';

export class DirectSendError extends Error {
  constructor(
    public code: string,
    message: string,
    public httpStatus: number = 400,
    public extra?: any,
  ) {
    super(message);
    this.name = 'DirectSendError';
  }
}

export interface DirectSendSpec {
  stagingId: string;
  /** ★ 2026-11-06 C110 — 광고 관문 원장 묶음(= stagingId · 관문을 지난 광고만) · 캠페인 INSERT 뒤 · 차감 앞에 잇는다(확정 표식) */
  adGateBatchId?: string | null;
  campaignName: string;
  msgType: string;
  total: number;                 // countStagingFiltered.sendCount (정제 후 발송 예정)
  message?: string | null;
  subject?: string | null;
  callback?: string | null;
  sendChannel?: string;          // 'sms' | 'kakao' | 'alimtalk' ...
  adEnabled?: boolean;
  /**
   * ★ 2026-11-13 C132 — 광고여도 (광고) 머리 · 무료수신거부 꼬리를 **붙이지 않는다**(false · 대행 이메일 접수 = 고객 문안 그대로).
   *   비우면 종전(adEnabled 대로 붙임). 광고 여부의 다른 쓰임(야간 창 · 080 명단 · 관문 · 피로도)은 adEnabled 그대로다.
   *   ⛔ 대행 발송 워커만 넘긴다(계약 시험 C132 T4-5) — 다른 입구가 넘기면 광고 표기가 빠진 광고가 나간다.
   */
  adTextApplies?: boolean;
  scheduled?: boolean;
  scheduledAt?: string | null;
  splitEnabled?: boolean;
  splitCount?: number;
  /** ★ 0928 묶음 간격(분) — 없으면 1분(send-time-util readStoredSplit) */
  splitIntervalMinutes?: number;
  useIndividualCallback?: boolean;
  individualCallbackColumn?: string | null;
  /**
   * ★ 2026-09-29 한줄로 V2 차수 5(R112 Codex 2R 범위 밖) — 수신자별 회신번호 배정 제한을 걸 사용자(callbackAssignmentUserId 결과 · null = 제한 없음).
   * 확정 입구가 차감 전에 판정한 값을 그대로 싣는다 → 워커가 같은 기준으로 거른다(옛: 워커는 users.user_type 을 다시 읽어 users 에 없는
   * 슈퍼관리자를 일반 사용자로 판정 · 확정 입구는 JWT 로 관리자 판정 → 인원이 갈려 차감분 일부가 미적재 환불로 돌았다).
   * 안 밝히면(undefined) 싣지 않는다 → 워커가 종전처럼 DB 로 판정(다른 호출부 무변경).
   */
  callbackFilterUserId?: string | null;
  /**
   * ★ 2026-12-22 C201 ② — 알림톡 실패 문자를 수신자별 회신번호로 보낸다(준비분 callback 칸). 번호가 비었거나 등록 안 된 사람도 빼지 않고
   *   공통 번호(callback)로 보낸다 = useIndividualCallback(문자 · 그런 사람을 뺌)과 다른 축. 켜면 callbackFilterUserId 도 함께 싣는다.
   */
  fallbackIndividualCallback?: boolean;
  /**
   * ★ 2026-11-22 C160 S4 — 확정 순간의 커스텀 칼럼 매핑 가운데 글에 든 이름(messageUtils pickCustomVarMappings) · **공용 길(createDirectSendCampaign)이 채운다**
   *   (호출자가 넘긴 값은 덮인다) · 일꾼이 그때 읽은 매핑 위에 덮는다(mergeStoredVarMappings) · 없으면 싣지 않는다(다른 캠페인 send_config 무변).
   */
  varMappings?: Record<string, import('../services/ai').VarCatalogEntry>;
  /** 경로 문자열 또는 {path, originalName}(표시 이름) · 발송 배관은 normalizeMmsImagePaths 로 경로만 읽는다(★2026-10-03 대행발송 원본명) */
  mmsImagePaths?: MmsImageItem[] | null;
  dedupEnabled?: boolean;
  unsubFilterEnabled?: boolean;
  // kakao
  kakaoBubbleType?: string | null;
  kakaoSenderKey?: string | null;
  kakaoTargeting?: string | null;
  kakaoAttachmentJson?: string | null;
  kakaoCarouselJson?: string | null;
  kakaoResendType?: string | null;
  /**
   * (선택) campaigns.send_type — 이 발송의 출처. 값 정의는 send-type-axis.ts CT가 소유한다.
   * 안 밝히면 'direct'. 자동마케팅·플래너처럼 직접발송이 아닌 호출부는 자기 값을 밝혀야
   * 발송결과 화면과 결과 동기화·환불·청구 집합이 그 발송을 제대로 가른다.
   */
  sendType?: string | null;
  // alimtalk
  alimtalkTemplateCode?: string | null;
  alimtalkVariableMap?: any;
  alimtalkButtonJson?: string | null;
  alimtalkNextType?: string | null;
  alimtalkNextContents?: string | null;
  alimtalkNextSubject?: string | null;
  alimtalkEtcJson?: string | null;
  alimtalkTemplateUuid?: string | null;   // campaigns.kakao_template_id FK
}

// campaigns INSERT — 컬럼 순서 고정(/direct-send/commit 원본과 동일). processed_count=0, created_at=NOW().
// ★ 2026-07-30 (3R): 초기 send_phase='preparing' — 워커 due 쿼리는 'queued'만 집는다.
//   차감이 전부 성공한 뒤에만 createDirectSendCampaign이 'queued'로 전환하므로,
//   차감 도중·보상 도중 어떤 실패가 나도 미차감(또는 부분 차감) 캠페인이 발송될 수 없다(fail-closed).
//
// ★ 2026-08-18 `send_type`이 리터럴 'direct'였다 — 이 배관을 쓰는 곳이 직접발송만이 아닌데도
//   **자동마케팅·마케팅 플래너·모바일 DM 발송이 전부 '직접발송'으로 적재**됐다(호출부 4곳 실측).
//   호출부가 자기 출처를 밝힐 수 있게 파라미터로 뺀다. 안 밝히면 'direct'라 기존 동작은 그대로다.
//   ⚠ 번호는 뒤에 덧붙였다($19) — 중간에 끼우면 아래 18개가 전부 밀려 컬럼이 어긋난다.
export const CAMPAIGN_INSERT_SQL =
  `INSERT INTO campaigns (company_id, campaign_name, message_type, message_content, subject, callback_number, target_count, send_type, status, scheduled_at, message_template, message_subject, created_by, is_ad, send_channel, staging_id, send_phase, processed_count, send_config, kakao_template_id, mms_image_paths, created_at)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $19, $8, $9, $10, $11, $12, $13, $14, $15, 'preparing', 0, $16, $17, $18, NOW()) RETURNING id`;

/**
 * ★ 2026-11-07 C113 8R — 광고 관문 길은 캠페인 id 를 INSERT 전에 만들어 큐 편집 잠금을 먼저 잡고 그 id 로 넣는다
 *   (INSERT 응답 직후 잠금은 다른 연결이 커밋된 행을 먼저 볼 수 있어 늦다). 그 자리의 옛 INSERT 문장에 id 칸만 덧붙인다
 *   = 맨 앞 칸 · 값 = 맨 뒤 번호 하나 더. 옛 길은 이 함수를 부르지 않는다(옛 문장 그대로).
 */
export function withCampaignId(sql: string, params: any[], id: string): { sql: string; params: any[] } {
  const head = 'INSERT INTO campaigns (';
  const values = 'VALUES (';
  if (sql.split(head).length !== 2 || sql.split(values).length !== 2) {
    throw new Error('withCampaignId: expects exactly one "INSERT INTO campaigns (" and one "VALUES ("');
  }
  return { sql: sql.replace(head, `${head}id, `).replace(values, `${values}$${params.length + 1}::uuid, `), params: [...params, id] };
}

/**
 * ★ 2026-11-13 C132 — 광고 표기를 붙이는가 한 곳(spec · 저장된 send_config · 예약 문안 고치기가 같은 식).
 *   adText = 표기 끔 표식(false 일 때만 끈다 · 키 없음 = 종전).
 */
export function adTextOn(adEnabled: unknown, adText: unknown): boolean {
  return adEnabled === true && adText !== false;
}

/**
 * ★ 2026-11-16 C137 — 저장된 캠페인을 화면이 다시 그릴 때 내보내는 표기 칸 한 곳(재오픈 cmwd36hnr1corjnscq7xlnim1).
 *   C132 는 글을 조립하는 자리만 표기 칸을 봤고, 저장된 글을 다시 그리는 화면은 is_ad 하나로 (광고) · 080 을 그렸다.
 *   값 = send_config.adText 가 false 일 때만 false(대행 이메일 접수) · 그 밖 = NULL(키 없음 = 종전 = is_ad 를 따름).
 *   화면 판정 = 프론트 `adTextOnFront(is_ad, ad_text)`(utils/formatDate.ts) · send_config 통째는 내부 값이라 내지 않는다.
 */
export function campaignAdTextSelect(alias = 'c'): string {
  return `CASE WHEN ${alias}.send_config->>'adText' = 'false' THEN false END AS ad_text`;
}

/** campaigns INSERT 파라미터($1~$18)를 합성. /direct-send/commit 원본 매핑과 동일. */
export function buildDirectSendCampaignParams(
  spec: DirectSendSpec,
  ctx: { companyId: string; userId: string },
): any[] {
  const finalIsAd = spec.adEnabled === true;
  const directChannel = spec.sendChannel || 'sms';
  const sendConfig = {
    msgType: spec.msgType, sendChannel: directChannel, message: spec.message, subject: spec.subject,
    callback: spec.callback, useIndividualCallback: spec.useIndividualCallback, individualCallbackColumn: spec.individualCallbackColumn,
    ...(spec.callbackFilterUserId !== undefined ? { callbackFilter: { userId: spec.callbackFilterUserId } } : {}),
    ...(spec.fallbackIndividualCallback ? { fallbackIndividualCallback: true } : {}),
    adEnabled: finalIsAd, scheduled: spec.scheduled, scheduledAt: spec.scheduledAt,
    // ★ C132 표기 끔 표식은 끌 때만 싣는다 — 다른 모든 캠페인의 send_config 는 글자 하나 안 바뀐다
    ...(finalIsAd && spec.adTextApplies === false ? { adText: false } : {}),
    splitEnabled: spec.splitEnabled, splitCount: spec.splitCount, splitIntervalMinutes: spec.splitIntervalMinutes, mmsImagePaths: spec.mmsImagePaths,
    kakaoBubbleType: spec.kakaoBubbleType, kakaoSenderKey: spec.kakaoSenderKey, kakaoTargeting: spec.kakaoTargeting,
    kakaoAttachmentJson: spec.kakaoAttachmentJson, kakaoCarouselJson: spec.kakaoCarouselJson, kakaoResendType: spec.kakaoResendType,
    alimtalkTemplateCode: spec.alimtalkTemplateCode, alimtalkVariableMap: spec.alimtalkVariableMap, alimtalkButtonJson: spec.alimtalkButtonJson,
    alimtalkNextType: spec.alimtalkNextType, alimtalkNextContents: spec.alimtalkNextContents, alimtalkNextSubject: spec.alimtalkNextSubject,
    alimtalkEtcJson: spec.alimtalkEtcJson,
    dedupEnabled: spec.dedupEnabled, unsubFilterEnabled: spec.unsubFilterEnabled,
    ...(spec.varMappings ? { varMappings: spec.varMappings } : {}),   // ★ C160 S4 실을 것이 있을 때만
  };
  return [
    ctx.companyId,
    spec.campaignName,
    spec.msgType,
    spec.message || '',
    spec.subject || null,
    spec.callback || null,
    spec.total,
    spec.scheduled ? 'scheduled' : 'sending',
    spec.scheduled && spec.scheduledAt ? new Date(spec.scheduledAt) : null,
    spec.message || '',
    spec.subject || null,
    ctx.userId,
    finalIsAd,
    directChannel,
    spec.stagingId,
    JSON.stringify(sendConfig),
    spec.alimtalkTemplateUuid ?? null,
    spec.mmsImagePaths && spec.mmsImagePaths.length > 0 ? JSON.stringify(spec.mmsImagePaths) : null,
    // $19 send_type — **이 배관이 만들어도 되는 값만** 통과시킨다(direct·operator).
    //   ★ 2026-08-18 (Codex 적대 검토 high #1) 처음엔 화면 필터 함수 isSendTypeFilter를 썼는데,
    //   그건 ai·auto·journey까지 통과시켜 다른 배관 값으로 위장한 행을 만들 수 있었다.
    //   던지지 않고 'direct'로 떨어뜨린다 — 축이 틀리는 것보다 발송이 멎는 쪽이 크다.
    isDirectPipelineSendType(spec.sendType) ? spec.sendType : 'direct',
  ];
}

/**
 * ★ 2026-09-26 한줄로 V2 F09 — 적재가 (일부라도) 끝난 뒤 예외가 난 발송의 안내. AI 발송·동기 직접발송 catch 공용.
 * 옛 안내 "차감된 금액은 자동 환불됩니다"는 적재된 몫이 실제로 나가는데도 전액 환불처럼 읽혔다. 환불은 올라가지 못한 몫뿐이다.
 */
export function loadedSendFailureMessage(scheduled: boolean): string {
  return scheduled
    ? '발송 처리 중 오류가 발생했습니다. 이미 발송 대기에 올라간 문자는 예약 시각에 발송되며, 예약 목록에서 취소할 수 있습니다. 올라가지 못한 몫은 자동으로 환불됩니다.'
    : '발송 처리 중 오류가 발생했습니다. 이미 발송 대기에 올라간 문자는 발송됩니다. 올라가지 못한 몫은 자동으로 환불됩니다.';
}
