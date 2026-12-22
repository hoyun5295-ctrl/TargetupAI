/**
 * ★ 대량 발송 파이프라인 — 청크 처리 컨트롤타워 (2026-05-30)
 *
 * direct-send 핸들러의 청크 단위 처리 로직을 추출 (no_inline_duplication).
 * worker(direct-send-worker.ts)가 staging 청크(최대 1만건)마다 호출.
 *
 * 본 함수가 담당: 수신거부 필터 + customers 변수매핑 SELECT + 채널별 큐 INSERT + 집계.
 * 본 함수 제외(commit/worker 레벨): 중복제거(worker가 DB 1회) / 개별회신번호 확인 모달 /
 *   잔액 차감 / 캠페인 생성 / 분할·예약 시각 계산(worker가 sendTime 주입).
 */
import { query } from '../config/database';
import { normalizePhone } from './normalize-phone';
import { prepareSendMessage, replaceVariables } from './messageUtils';
import { fillAlimtalkVarMap } from './alimtalk-vars';
import { resolveAlimtalkFallback } from './alimtalk-fallback';
import { bulkInsertSmsQueue, insertBrandQueue, BrandQueueInsertError, type BrandQueueRow, insertAlimtalkQueue, AlimtalkQueueInsertError, toQtmsgType, getEtcJsonCapacity } from './sms-queue';
// ★ 2026-11-10 묶음 트랜잭션(워커가 넘긴 tx · 배치 실패 = QueueTxAbort 를 그대로 던진다 · 부분 수습 안 탐)
import { QueueTxAbort, type QueueTx } from './queue-load-tx';
import { subjectForMsgType } from './qtmsg-type';
import { adTextOn } from './direct-send-spec';   // ★ 2026-11-13 C132 광고 표기 판정 한 곳(광고이고 끔 표식이 아닐 때만)
// ★ 2026-07-30 브랜드 msg_contents 조립·대체발송 매핑 — CT-12 단일 진입점
import { buildBrandQueuePayload, resolveBrandFallback,
         appendAiImageNotice, BUBBLE_TYPES } from './brand-message';
// ★ 2026-09-02 브랜드 이미지의 카카오 콘텐츠 서버 확정(조립기가 우리 서빙 URL을 거절한다)
// (브랜드 이미지의 AI 판정·카카오 URL 확정은 **워커가 캠페인당 한 번** 끝낸다 — 이 파일은
//  청크마다 호출되므로 여기서 하면 청크 수만큼 반복된다. 넘어온 값을 쓰기만 한다)
import { normalizeMmsImagePaths } from './mms-image-util';
import { resolveCustomerCallback } from './callback-filter';
// ★ 2026-07-05: 발송 피로도 카운터 (광고성 발송 기록 — 발송 무영향 fire-and-forget)
import { recordFatigueSends } from './fatigue-guard';
import { buildAlimtalkEtcJson } from './alimtalk-emphasize';

/** 청크 1건 수신자 — worker가 staging row + 계산된 sendTime을 채워 전달 */
export interface ChunkRecipient {
  phone: string;
  name?: string | null;
  extra1?: string | null;
  extra2?: string | null;
  extra3?: string | null;
  callback?: string | null;
  /** worker가 계산: 즉시발송이면 '' (bulkInsertSmsQueue가 NOW()), 예약/분할이면 KST 문자열 */
  sendTime: string;
}

export interface SendChunkParams {
  companyId: string;
  campaignId: string;
  companyTables: string[];
  recipients: ChunkRecipient[];
  /** worker가 prepareFieldMappings로 1회 조회해 주입 (청크마다 재조회 X) */
  directFieldMappings: Record<string, any>;

  sendChannel: string; // 'sms' | 'kakao' | 'both' | 'alimtalk'
  msgType: string;     // SMS | LMS | MMS
  message: string;
  subject: string;
  callback: string;
  useIndividualCallback: boolean;
  /** ★ 2026-12-22 C201 ② — 알림톡 실패 문자를 수신자별 번호로(워커가 등록 안 된 번호를 비워 넘긴다 · 비면 공통 번호) */
  fallbackIndividualCallback?: boolean;
  finalIsAd: boolean;
  /** ★ 2026-11-13 C132 — 표기 끔 표식(false = 광고여도 (광고) · 무료수신거부를 붙이지 않음 · 비우면 종전) · 판정 = adTextOn(finalIsAd, adText) · 피로도 · 브랜드 광고 표식은 finalIsAd */
  adText?: boolean;
  /** worker가 getOpt080Number로 1회 조회해 주입 */
  opt080: string;
  mmsImagePaths: any[];
  /** 즉시발송 여부 — bulkInsertSmsQueue NOW() 사용 분기 */
  useNow: boolean;
  /**
   * ★ 2026-08-18 **예약 발송인가**(캠페인 수준 사실). 브랜드 발송 가능 시간의 마감 여유 적용을 가른다.
   * ⛔ 행의 `sendTime` 유무로 추론하면 안 된다 — 즉시 **분할** 발송도 worker가 시각을 채우므로
   *    예약으로 오인되어 여유 없이 통과한다(동기 경로 campaigns.ts는 `!isScheduledSend`를 쓴다).
   */
  scheduled: boolean;

  // 카카오 브랜드메시지
  kakaoBubbleType?: string;
  kakaoSenderKey?: string;
  kakaoTargeting?: string;
  kakaoAttachmentJson?: string;
  /**
   * ★2026-09-02 워커가 **캠페인당 한 번** 판정한 AI 생성 이미지 여부.
   * 이 함수는 청크마다 호출되므로 판정·업로드를 여기서 하면 청크 수만큼 반복된다.
   * `kakaoAttachmentJson`은 이미 카카오 URL로 확정된 값이 넘어온다(워커가 preflight를 마쳤다).
   */
  kakaoImageAiGenerated?: boolean;
  kakaoCarouselJson?: string;
  kakaoResendType?: string;

  // 알림톡 (commit이 gate 검증 후 send_config에 저장 → worker 주입)
  alimtalkTemplateCode?: string;
  alimtalkVariableMap?: Record<string, string>;
  alimtalkButtonJson?: string | null;
  alimtalkNextType?: string;
  alimtalkNextContents?: string;
  alimtalkNextSubject?: string;
  alimtalkEtcJson?: string | null;
  /** ★ 2026-11-10 묶음 트랜잭션(직접발송 워커 · 끊김 이어 싣기) — 있으면 세 큐 CT 가 이 연결로 싣고 실패를 던진다 · 피로도 = 커밋 뒤 */
  tx?: QueueTx;
}

export interface SendChunkResult {
  sentCount: number;
  failedCount: number;
  /**
   * ★ 2026-07-30 브랜드 축 적재수(kakao/both에서만 의미) — both는 차감이 두 원장(message_type+BRAND)이라
   * worker가 축별 미적재 환불을 계산하려면 브랜드 적재수를 따로 알아야 한다(적대검증 수용).
   * kakao 단독은 sentCount와 동일 값이 들어간다.
   */
  brandSentCount: number;
  /** ★ 2026-11-18 C143 — 90바이트를 넘어 적재 CT 가 싣지 않은 SMS 줄 수(미적재에 이미 들어 있다 · 워커 제외 기록의 진단 칸) */
  smsTooLong?: number;
}

/**
 * 청크 1건 처리. 수신거부 필터 → customers 변수매핑 → 채널별 큐 INSERT → 집계.
 * 환불은 worker가 전체 청크 누적 후 1회 처리.
 */
export async function processSendChunk(p: SendChunkParams): Promise<SendChunkResult> {
  // null → undefined 변환 (prepareSendMessage/replaceVariables는 null 미허용)
  const toAddressBookFields = (r: ChunkRecipient) => ({
    name: r.name ?? undefined,
    extra1: r.extra1 ?? undefined,
    extra2: r.extra2 ?? undefined,
    extra3: r.extra3 ?? undefined,
    callback: r.callback ?? undefined,
  });

  // 수신거부·중복제거·금액필터는 commit에서 staging 전체 대상 1회 처리 (청크별 X — 청크 간 중복 누락 방지)
  const recipients = p.recipients;
  if (recipients.length === 0) return { sentCount: 0, failedCount: 0, brandSentCount: 0 };

  // 2. customers 변수매핑 SELECT (storageType 동적 컬럼 — D72)
  const mappingCols = Object.values(p.directFieldMappings)
    .filter((m: any) => m.storageType !== 'custom_fields')
    .map((m: any) => m.column);
  const selectCols = [...new Set(['phone', 'custom_fields', ...mappingCols])].join(', ');
  const phoneList = recipients.map((r) => normalizePhone(r.phone));
  const custResult = await query(
    `SELECT ${selectCols} FROM customers WHERE company_id = $1 AND phone = ANY($2)`,
    [p.companyId, phoneList]
  );
  const custMap = new Map<string, Record<string, any>>();
  custResult.rows.forEach((c: any) => custMap.set(normalizePhone(c.phone), c));

  let sentCount = 0;
  let brandSentCount = 0;   // ★ 2026-07-30 브랜드 축 적재수 — both 환불 분리용
  let smsTooLong = 0;       // ★ 2026-11-18 C143 — 적재 CT 가 길이 초과로 뺀 SMS 줄(진단 칸)

  // 3-A. SMS (sms 또는 both)
  if (p.sendChannel === 'sms' || p.sendChannel === 'both') {
    const smsRows: any[][] = [];
    for (const r of recipients) {
      const cleanPhone = normalizePhone(r.phone);
      const dbCustomer = custMap.get(cleanPhone) || null;
      const { message: finalMessage, subject: finalSubject } = prepareSendMessage(
        p.message, dbCustomer, p.directFieldMappings,
        {
          msgType: p.msgType, isAd: adTextOn(p.finalIsAd, p.adText), opt080Number: p.opt080,
          addressBookFields: toAddressBookFields(r),
          // ★2026-09-22 단문 제목: 단문이면 제목을 싣지 않는다(판정 = subjectForMsgType · 행 msg_type 과 같은 축)
          subject: subjectForMsgType(p.msgType, p.subject), skipNumberFormatting: true,
        }
      );
      const recipientCallback = resolveCustomerCallback(r, p.useIndividualCallback, p.callback);
      const mms = normalizeMmsImagePaths(p.mmsImagePaths);
      smsRows.push([
        cleanPhone, recipientCallback, finalMessage,
        toQtmsgType(p.msgType), finalSubject, r.sendTime,
        p.campaignId, p.companyId, mms[0] || '', mms[1] || '', mms[2] || '',
      ]);
    }
    sentCount = await bulkInsertSmsQueue(p.companyTables, smsRows, p.useNow, { companyId: p.companyId, source: 'direct_scheduled' }, {
      ...(p.tx ? { tx: p.tx } : {}),
      onSmsTooLong: (n) => { smsTooLong += n; },
    });
  }

  // 3-B. 브랜드메시지 (kakao 또는 both) — 2026-07-30 재구축: SMSQ 배치(msg_type='F')
  if (p.sendChannel === 'kakao' || p.sendChannel === 'both') {
    let kakaoSent = 0;
    try {
      // ★ 2026-09-02 이미지를 카카오 URL로 확정 — **수신자 map 밖에서 한 번**이다.
      //   안에서 부르면 같은 이미지를 수신자 수만큼 올린다(그리고 map은 동기라 애초에 못 부른다).
      //   여기서 throw하면 청크 전체 미적재로 잡혀 worker 환불이 되돌린다(위 주석과 같은 계약).
      // ★2026-09-02(2) Codex 2R high3 수용 — **여기서 preflight를 돌리지 않는다.**
      //   이 함수는 청크마다 호출되므로(worker의 CHUNK 루프) 여기서 올리면 같은 이미지를
      //   청크 수만큼 올린다. 캠페인당 한 번 올린 결과를 워커가 넘겨준다.
      //   ⛔ 넘어온 값이 없으면(옛 호출부) 그대로 조립기로 보내고, 우리 서빙 URL이면 조립기가 거절한다.
      const resolvedAttachmentJson = p.kakaoAttachmentJson || null;
      const brandSpec = BUBBLE_TYPES[String(p.kakaoBubbleType || 'TEXT').toUpperCase()];
      // ★ 2026-09-27 한줄로 V2 m049 — 조립 폭 = 적재 테이블(insertBrandQueue가 쓰는 첫 테이블)의 실제 폭(/brand-send와 같은 규칙).
      //   옛: 넘기지 않아 비토 라인(8192)에서도 1024로 판정 → 캐러셀(최소 1,190자대)·큰 첨부가 조립에서 던져 청크 전체 미적재.
      const etcJsonMax = await getEtcJsonCapacity(p.companyTables[0]);
      const brandRows: BrandQueueRow[] = recipients.map((r) => {
        const cleanPhone = normalizePhone(r.phone);
        const dbCustomer = custMap.get(cleanPhone) || null;
        const finalMessage = replaceVariables(
          p.message, dbCustomer, p.directFieldMappings,
          toAddressBookFields(r),
          { skipNumberFormatting: true }
        );
        const recipientCallback = resolveCustomerCallback(r, p.useIndividualCallback, p.callback);
        // 조립·대체발송 결함은 throw — 청크 전체 미적재로 처리되어 worker 환불이 되돌린다(fail-closed).
        const brandFallback = resolveBrandFallback({
          resendType: p.sendChannel === 'both' ? 'NO' : (p.kakaoResendType || 'SM'),
          originalMessage: finalMessage,   // replaceVariables 결과 = 광고 표기 전(★ C107 D-14 · 고른 유형으로 표기 한 번)
          isAd: adTextOn(p.finalIsAd, p.adText),
          opt080Number: p.opt080 || '',
        });
        // ★2026-09-02 AI 생성 이미지 안내 — 판정은 워커가 캠페인당 한 번 했고(p.kakaoImageAiGenerated),
        //   부착만 개인화 본문에 한다.
        const brandMessage = p.kakaoImageAiGenerated && brandSpec
          ? appendAiImageNotice(finalMessage, brandSpec)
          : finalMessage;
        const brandPayload = buildBrandQueuePayload({
          typeDef: 'FREE',
          senderKey: p.kakaoSenderKey || '',
          targeting: p.kakaoTargeting || 'I',
          bubbleType: p.kakaoBubbleType || 'TEXT',
          isAd: p.finalIsAd,
          message: brandMessage,
          // worker가 계산해 넘긴 발송 시각(즉시면 '') — 발송 가능 시간 판정 기준
          sendAt: r.sendTime || undefined,
          immediate: !p.scheduled,
          attachmentJson: resolvedAttachmentJson || undefined,
          carouselJson: p.kakaoCarouselJson || undefined,
          etcJsonMax,
        });
        return {
          phone: cleanPhone,
          callback: recipientCallback,
          msgContents: brandPayload.msgContents,
          etcJson: brandPayload.etcJson,
          nextType: brandFallback.nextType,
          nextContents: brandFallback.nextContents,
          titleStr: brandFallback.titleStr,
          reservedDate: p.useNow ? undefined : r.sendTime,
          companyId: p.companyId,
        };
      });
      kakaoSent = await insertBrandQueue(p.companyTables, brandRows, p.campaignId, undefined, p.tx);
    } catch (brandErr) {
      if (brandErr instanceof QueueTxAbort) throw brandErr;   // ★ 2026-11-10 묶음 트랜잭션 = 부분 수습 0(워커가 되돌리고 보류)
      if (brandErr instanceof BrandQueueInsertError) {
        kakaoSent = brandErr.inserted; // 앞선 배치는 커밋됨(B-0727-1 계약)
        console.error(`[direct-send-processor] 브랜드 큐 INSERT 부분 실패 (적재 ${kakaoSent}건):`, brandErr.message);
      } else {
        console.error('[direct-send-processor] 브랜드 큐 INSERT 실패:', brandErr);
      }
    }
    // both이면 SMS 성공수 유지, kakao 단독이면 kakao 성공수. 브랜드 축 적재수는 별도 반환.
    brandSentCount = kakaoSent;
    if (p.sendChannel === 'kakao') sentCount = kakaoSent;
  }

  // 3-C. 알림톡
  if (p.sendChannel === 'alimtalk') {
    const toExtraFromVarMap = (recipient: ChunkRecipient, dbCustomer: any): Record<string, string> => {
      const out: Record<string, string> = {};
      if (!p.alimtalkVariableMap || typeof p.alimtalkVariableMap !== 'object') return out;
      for (const [rawKey, rawVal] of Object.entries(p.alimtalkVariableMap)) {
        const cleanKey = String(rawKey).replace(/^#\{|\}$/g, '').trim();
        const v = String(rawVal || '');
        if (v.startsWith('@@') && v.endsWith('@@')) {
          const fieldKey = v.slice(2, -2);
          const source = dbCustomer?.[fieldKey] ?? (recipient as any)?.[fieldKey] ?? '';
          out[cleanKey] = String(source ?? '');
        } else {
          out[cleanKey] = v;
        }
      }
      return out;
    };

    // ★ QTmsg 매뉴얼: 알림톡 강조 k_etc_json = {title}만 (senderkey는 표준 라인=중계서버 자동 / 비토 라인=CT-04 insertAlimtalkQueue 주입). commit이 {title} 저장 → row별 #{변수} 치환 재생성.
    let alimEmphasizeTitleRaw: string | undefined;
    let alimAttachmentLink: Record<string, string> | null = null;  // ★ commit이 저장한 대표링크(snake attachment_link) — 고정링크라 row별 재생성 시 그대로 보존.
    if (p.alimtalkEtcJson) {
      try {
        const parsedEtc = JSON.parse(p.alimtalkEtcJson) as { title?: string; attachment_link?: Record<string, string> };
        alimEmphasizeTitleRaw = parsedEtc?.title;
        if (parsedEtc?.attachment_link && Object.keys(parsedEtc.attachment_link).length > 0) alimAttachmentLink = parsedEtc.attachment_link;
      } catch { /* 형식 오류 → title 없음 취급 */ }
    }
    // ★ 2026-07-27: 전환재발송 설정 검증은 행을 만들기 전에 1회. 청크가 순차라 행 중간에서 죽으면
    //   앞 청크는 이미 큐에 들어간 뒤라 부분 발송이 된다 — 설정 결함은 첫 INSERT 전에 걸러낸다.
    resolveAlimtalkFallback({
      nextType: p.alimtalkNextType,
      nextContents: p.alimtalkNextContents,
      nextSubject: p.alimtalkNextSubject,
    });
    // 강등은 행마다 찍지 않고 청크당 1줄로 센다 — 대량 캠페인에서 수십만 줄 + 전화번호 원문이 로그에 쌓인다.
    let alimDowngradedCount = 0;
    const alimtalkRows = recipients.map((recipient) => {
      const cleanPhone = normalizePhone(recipient.phone);
      const dbCustomer = custMap.get(cleanPhone) || null;
      const extraVars = toExtraFromVarMap(recipient, dbCustomer);
      let finalMessage = replaceVariables(
        p.message, dbCustomer, p.directFieldMappings,
        toAddressBookFields(recipient),
        { skipNumberFormatting: true }
      );
      for (const [k, v] of Object.entries(extraVars)) {
        finalMessage = finalMessage.replace(
          new RegExp(`#\\{${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`, 'g'), v
        );
      }
      // ★ 대체문구(k_next_contents)도 본문과 동일 치환 — raw 발송 시 #{변수} 노출 차단.
      let filledNextContents: string | undefined;
      if (p.alimtalkNextContents) {
        const ncBase = replaceVariables(
          p.alimtalkNextContents, dbCustomer, p.directFieldMappings,
          toAddressBookFields(recipient), { skipNumberFormatting: true }
        );
        filledNextContents = fillAlimtalkVarMap(ncBase, p.alimtalkVariableMap, dbCustomer, recipient as Record<string, any>);
      }
      // ★ 2026-07-27: 전환재발송 규칙 CT 단일 진입점(alimtalk-fallback) — 4경로 공통.
      //   설정은 위에서 이미 통과했다. 여기서 비는 경우는 이 수신자의 변수가 전부 빈 값이라
      //   치환 후 문안이 사라진 행뿐이므로, 그 행만 전환 없음으로 내리고 본 발송은 그대로 보낸다.
      const alimFallback = resolveAlimtalkFallback(
        {
          nextType: p.alimtalkNextType,
          nextContents: filledNextContents,
          nextSubject: p.alimtalkNextSubject,
        },
        { emptyContentsPolicy: 'disableFallback' },
      );
      if (alimFallback.downgradedToNone) alimDowngradedCount++;
      return {
        phone: cleanPhone,
        callback: resolveCustomerCallback(recipient, p.fallbackIndividualCallback === true, p.callback),
        message: finalMessage,
        templateCode: p.alimtalkTemplateCode as string,
        nextType: alimFallback.nextType,
        nextContents: alimFallback.nextContents,
        titleStr: alimFallback.titleStr,
        buttonJson: p.alimtalkButtonJson || undefined,
        // ★ QTmsg 매뉴얼: 알림톡 강조 k_etc_json = {title}만(senderkey는 CT-04가 비토 라인만 주입) — #{변수} 본문과 동일 치환.
        etcJson: buildAlimtalkEtcJson({
          emphasizeTitle: alimEmphasizeTitleRaw,
          attachmentLink: alimAttachmentLink,
          substitute: (raw) => {
            const base = replaceVariables(raw, dbCustomer, p.directFieldMappings, toAddressBookFields(recipient), { skipNumberFormatting: true });
            return fillAlimtalkVarMap(base, p.alimtalkVariableMap, dbCustomer, recipient as Record<string, any>);
          },
        }),
        companyId: p.companyId,
        // ★ 2026-09-14 알림톡 예약·분할(박성용 접수): 워커가 계산한 수신자별 시각을 싣는다(브랜드 행과 같은 기준).
        //   즉시 발송이면 싣지 않아 큐가 NOW()를 쓴다.
        reservedDate: p.useNow ? undefined : (recipient.sendTime || undefined),
      };
    });
    if (alimDowngradedCount > 0) {
      console.log(`[direct-send-processor] 대체문안 치환 결과 공백 ${alimDowngradedCount}건 — 해당 수신자만 전환 없이 알림톡 발송 campaign=${p.campaignId}`);
    }
    try {
      // 강조표기형 7300 진단 로그(ALIMTALK-DEBUG2)는 원인 확정으로 제거(2026-06-10).
      // 근본 = 에이전트 qtmsg.xml select_sql의 sendercode 합성에서 sender_code NULL → k_etc_json 전체 NULL.
      // 한줄로 측 etcJson은 {"title":치환값}만 — IMC 메일(2026-06-10)로 확정.
      sentCount = await insertAlimtalkQueue(p.companyTables, alimtalkRows, p.campaignId, p.tx);
    } catch (alimtalkErr) {
      if (alimtalkErr instanceof QueueTxAbort) throw alimtalkErr;   // ★ 2026-11-10 묶음 트랜잭션 = 부분 수습 0
      console.error('[direct-send-processor] 알림톡 INSERT 실패:', alimtalkErr);
      // ★ 2026-07-27 (B-0727-1): 실패해도 앞 배치는 커밋되어 발송된다. 0으로 지우면 워커가
      //   그만큼을 미적재로 보고 환불한 뒤 실제로는 나가버린다(환불 후 실발송).
      sentCount = alimtalkErr instanceof AlimtalkQueueInsertError ? alimtalkErr.inserted : 0;
    }
  }

  // ★ 2026-07-05 발송 피로도 카운터 — 광고성만, 큐 커밋 후 fire-and-forget (staging 대량·자동마케팅 발송 공용 지점)
  // ★ 2026-09-28 한줄로 V2 m076·m106 — 수신자마다 나가는 날(워커가 채운 sendTime 'YYYY-MM-DD HH:mm:ss' · 즉시면 비어 있어 오늘)로 센다.
  if (p.finalIsAd && sentCount > 0) {
    const fatigue = () => { void recordFatigueSends(p.companyId, recipients.map((r) => String(r.phone || '')), recipients.map((r) => (r.sendTime ? String(r.sendTime).slice(0, 10) : null))); };
    // ★ 2026-11-10 묶음 트랜잭션이면 커밋 뒤(되돌린 묶음이 피로도에 세이지 않게)
    if (p.tx) p.tx.afterCommit(fatigue); else fatigue();
  }

  return { sentCount, failedCount: recipients.length - sentCount, brandSentCount, ...(smsTooLong > 0 ? { smsTooLong } : {}) };
}
