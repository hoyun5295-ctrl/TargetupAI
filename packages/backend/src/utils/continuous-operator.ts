/**
 * ★ CT-28: Continuous Agentic Operator 컨트롤타워 — D176 (2026-05-19)
 *
 * 🎯 목적
 *   한줄로 BEYOND BRAZE 비전 압축 로드맵 1순위 — "AI가 매일 회고 + 제안서 생성 / 실행은 사용자 동의 후".
 *   - 회사 admin이 자연어 한 줄로 영구 운영 목표 등록 ("VIP 재구매 영구 운영")
 *   - 매일 09:00 KST worker가 활성 Operator의 제안서 생성
 *   - 사용자가 받은 제안서 일괄 승인 / 개별 승인 / 거부
 *   - ENT 자동 실행 옵션 활성 + 임계값 통과 시에만 AI가 자동 실행 (default OFF)
 *
 * ⛔ 영구 원칙 (Harold 명시 100% 정합)
 *   - AI는 의견을 낼 뿐, 실행은 항상 사용자 동의 후
 *   - 자동 실행은 default OFF (ENT 명시 ON + 1,000건/5만원/low risk 임계값 통과 시만)
 *   - 자동 실행 시에도 회사 admin에게 즉시 SMS/이메일 알림 (사후 통지)
 *   - 타겟 매칭 0건이면 제안서 생성 안 함 (Zero-Count 영구 원칙)
 *   - 7일 후 미응답 제안서는 expired 처리 (방치 차단)
 *
 * 📊 사용 흐름
 *   1. 사용자: createOperator(companyId, name, objective) → DB INSERT
 *   2. Worker: 매일 09:00 KST → listActiveOperators() → 각 Operator에 대해 generateProposal()
 *   3. AI: orchestrate() 호출하여 OrchestratorResult 생성 → operator_proposals INSERT
 *   4. Auto-eligible은 'scheduled'(준비+lead 뒤 자율 발송) / 그 외 status='pending'(수동 검토)
 *   5. 사용자: GET /api/ai/operator/proposals → 대기 중인 제안서 목록 조회
 *   6. 사용자: POST /api/ai/operator/proposals/:id/approve → 승인 + 즉시 발송 → status='sent'
 *   7. 사용자: POST /api/ai/operator/proposals/:id/reject → 거부 → status='rejected'
 */

// ★ 2026-09-27 한줄로 V2 R197 — 운영자 일·월 예산 창 = KST(옛 CURRENT_DATE·date_trunc는 UTC 세션 기준)
import { withScopedBrandName, type BrandScope } from './brand-scope';
import { roundKeyOf, roundKeySql, roundState, withRoundLock, replaceRoundCas } from './operator-round';   // ★ 2026-11-02 회차 정체 CT(설계서 3-0 CT-O1)
import { readVoiceFormDecision, type VoiceFormDecision } from './voice-form-slots';
import { UserFacingError } from './http-error';
import { runWithRegenBudget, generationSlotsLeft } from './copy-exit-guards';
import { sendSystemAlert } from './system-alert';
import { isDemoCompany } from './demo-company';   // ★ 2026-10-09 시연 회사 = 발송 엔진 앞 절단
import { pickOwnerContact } from './owner-contact';   // ★ 2026-10-28 B-1028-1 담당자 통지 받는 사람 한 곳
import { aiOperatorAllowedForWorker } from './plan-guard';
import { KST_TODAY_START_SQL, KST_MONTH_START_SQL } from './stats-aggregation';
import { query, pool, withTransaction, type TxRun } from '../config/database';
import { orchestrate, checkCompliance, type AgentContext } from '../services/ai-orchestrator';
import { getCompanyCosts, SEND_HOURS, TIMEOUTS } from '../config/defaults';
import { shouldSkipProposalGeneration } from './operator-proposal-dedup';
// ★ D177 (2026-05-19): Self-Optimizing Bandit — message variants 생성 + Thompson Sampling
import { insertProposalVariants, recommendVariantForProposal, recordVariantReward } from './bandit-optimizer';
// ★ D212+ 정책 (2026-05-23 Harold 명시): CT-64 영역 통합 — 검증 영역 + 담당자 학습
// ★ D227+ 스팸 안전망 격상 — decideSpamOutcome(실제 테스트 결과 → 상태) + buildSpamRegeneratePrompt(AI 재작성)
import { recordAdminStopLearning, decideSpamOutcome, buildSpamRegeneratePrompt, spamCheckPassedIndex, AUTO_SEND_SPAM_VERIFIED_SQL, PROPOSAL_SPAM_RETEST_LIMIT, operatorCharsReason, operatorRejectedReason, heldRejectedNotice, operatorFinalSpamResult, refreshHeldResults } from './continuous-operator-policy';
import { buildAutosendStopUrl } from './autosend-stop-link';
import { operatorCapPolicy, operatorCapPathOf, autoSendLeadMinutesSql, type OperatorCapPath } from './autosend-policy';
import { NOTICE_MAX_ATTEMPTS } from './journey-notice-once';   // ★ 2026-11-02 안내 시도 상한(한 정책 · 회차 안내도 같은 값)   // ★ 2026-11-02 상한 갈래 CT(설계서 3-0 CT-O2)
import { resolveAutoSendLeadMinutes, computeScheduledSendAt, decideSendOutcome, decideStuckSendingRecovery, decideBudgetGuard, decideBudgetAlert, isSendableHourKst, validateScheduleTimeSendable, buildAutoSendPrepInfoBody, buildPendingReviewNoticeBody, computeNextOccurrence, computeNextGenerationRun, normalizeSendTimeMode, SendTimeMode, normalizeCopyStyle, buildCopyStylePromptBlock, CopyStyle, wrapOperatorNoticeBody, normalizeTargetHint, TargetHint, applyBenefitToBody, hasUneditedBenefitPlaceholder, detectMissedOperatorRound , computeApprovalWindow, buildRenewalNoticeBody, countEmptyRounds, isWithinApprovalWindow, approvalSummarySince } from './autosend-policy';
import { stableJson } from './agent-protocol';
import { operatorFinalCopy, operatorFinalCopyAt, operatorTypedMsgType, proposalSendIndex, finalCopyCleared, copyFingerprint, type OperatorFinalCopy, type OperatorCopyContext } from './operator-final-copy';
import { objectiveForRounds } from './automarketing-interview';
import { buildLineEventText } from './one-line-facts';
import { getOpt080Number, buildAdMessage } from './messageUtils';
// ★ D227+ 검증된 스팸 자산 재사용 (auto-campaign-worker와 동일 패턴) — 실제 테스트폰 발송 + AI 재생성 + 재테스트
import { autoSpamTestWithRegenerate, spamVerdictOf, spamVerdictWithRetry, isSpamHold, readSpamTestOutcome, spamRejectionOf, spamRejectionPlaces, isCharsRejection, spamSendRejectionReason, spamGatewayRejectionOf, toSpamCheckRecord, SPAM_LATE_REPORT_MINUTES, type SpamCheckRecord } from './spam-test-queue';
import { assertSmsTextSendable, smsTextBlockReason } from './message-sanitizer';   // ★ 2026-11-06 C109 D6 사람 글 저장 관문(위치)
import { generateMessages, stripIncompatibleEmojis } from '../services/ai';
// ★ D227+ 종량제: AI 사이클 크레딧 부족 감지 + 담당자 무과금 알림(인증 라인 재사용)
import { InsufficientCreditError, deductCreditSafe, deductCreditOutcome, hasCreditForStrict, operationCapReached } from './ai-credit';
import { releaseUnsentSendCharges as releaseUnsentSendChargesCt } from './ai-credit-release';
import { OPERATOR_SEND_UNSENT_SQL } from './ai-credit-ledger';
import { _deductWithClient } from './ai-credit-tx';
import { markCalendarRegistrationWith, isMissingTable as isMissingTableError } from './marketing-calendar-store';
import { getCreditCost, resultSettled } from './ai-credit-calc';
import { runInCreditBundle } from './ai-credit-context';
// ★ 2026-08-04 변화 축 settle — 캠페인 종결 후 실수신 번호를 발송 큐에서 되읽는다(보호 영역은 읽기만).
import { getCampaignSmsTables, hasCompanyLineGroup, LINE_GROUP_NOT_SET, smsSelectAll } from './sms-queue';
import { sendPlatformNotice } from './sms-notice';   // ★ 2026-12-04 C176 한줄로 문자 CT(발신 = 대표번호 · 본문 · 제목 정리 · 인증 라인)
// ★ 2026-08-04 리마인드 코호트 — 성공 코드 판정은 결과값 CT 하나만 소유한다.
import { SUCCESS_CODES } from './sms-result-map';
import { randomUUID } from 'crypto';
import { buildSendableStagingInsertSql } from './operator-recipients';
// ★ 2026-08-03 타겟팅 재설계 A-1: 대상 수는 발송과 같은 게이트를 쓰는 단일 문으로만 센다.
import { resolveOperatorAudienceGates, compileOperatorAudience, resolveOperatorStoreScope, assertSegmentUsable, countOperatorAudienceFor } from './operator-audience';
import { conditionsToFilters, describeConditions, type AudienceCondition } from './audience-translate';   // ★ 2026-10-05 신뢰 설계
import { AudienceGates } from './operator-recipients';
import { resolveConsentScope, consentJoinSql } from './mall-consent';
import { normalizeSegmentKey, normalizeSegmentParams, segmentNeedsCycleBaseline, schedulePeriod, contractCriteriaText, checkSchedulePairing, repeatAckKey, readRepeatAck, pairFingerprint } from './automarketing-segment';
// ★ 2026-09-26 한줄로 V2 m104 — 회복 패스의 적재 묶음 id 검증
import { isUuid, opt080CompanySql, OPT080_REQUIRED_TEXT } from './normalize';
// ★ 2026-08-04 변화 축 — 회차 스냅샷(자동마케팅 고유 어휘의 유일한 근거).
//   기준선 보충(DO NOTHING)과 발송분 갱신(DO UPDATE) 두 문뿐 — 전체 교체는 폐기(Codex R3).
import { hasCycleBaseline, ensureCycleBaselineRows, advanceCycleSnapshotForPhones } from './operator-cycle-snapshot';
import { createDirectSendCampaign, planIndividualCallbackExclusion } from './direct-send-core';
import { resolveAdGateMode, gateStaging, sendSpanOf, AdHold } from './ad-send-gate';   // ★ 2026-11-06 C110 광고 관문 · ★ C113 두 길
import { adGateNotice, totalExcluded } from './ad-send-gate-core';
import { getRegisteredCallbackSet, callbackAssignmentUserId } from './callback-filter';   // ★ 2026-10-07 자동 마케팅 회신번호
import { DirectSendError } from './direct-send-spec';
// ★ 2026-07-30 (Codex 2R): MMS 이미지 필수 가드 CT(D131) — 자율발송 경로 배선
import { validateMmsPayload } from './mms-validator';
// ★ 2026-07-03 Gap5 Layer2: 고객별 발송 카운터 (예측 분모 전용 — 타겟 선정 무관)
import { recordCustomerSendsByFilter } from './customer-send-stats';
// ★ 2026-07-05: 발송 피로도 보호 — staging 추출 anti-join용 cap 조회
import { getFatigueCap } from './fatigue-guard';
import { FatigueCap } from './fatigue-guard-core';
// ★ Phase2 A (2026-06-26): 발송 본문 URL 단축 + 변이 추적(클릭→operator 변이 보상). journey-executor와 동일 패턴.
import { shortenUrlsInText } from './short-url';
import { eucKrByteLength } from './message-byte';
// ★ Phase3 B (2026-06-26): 자율 발송 시각을 회사 클릭 반응 시간대로 개인화(데이터 부족 시 현행 폴백).
// ★ Phase3 C (2026-06-26): 리마인드 발송 시각을 발송 가능 시간대로 정렬(shiftToSendableHour).
import { pickBestSendHour, computeOptimalSendAt, shiftToSendableHour } from './send-time-util';
import { buildSeasonPromptBlock, getSeasonContext } from './season-context';
import { runCompanyLanes } from './concurrency';
import { checkOperatorLag, OPERATOR_GENERATE_STATUS_SQL } from './operator-lag';   // ★ 2026-11-02 §16 G3
import { createScanCursor } from './scan-cursor';
import { sendNoticeOnce } from './journey-notice-once';

// ════════════════════════════════════════════════════════════════════
// 타입
// ════════════════════════════════════════════════════════════════════

// ★ 2026-07-05: 'yearly' 신설 — 마케팅 캘린더 시즌 캠페인(연 1회, schedule_month 월 + schedule_day_of_month 일).
export type OperatorSchedule = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type OperatorStatus = 'active' | 'paused' | 'paused_no_credit' | 'archived';
/** ★ 2026-09-27 한줄로 V2 R080 — 저장할 수 있는 상태값(라우트가 이 목록 밖 값을 무시한다 · 옛: 타입 선언만이라 아무 문자열이나 저장됐다) */
export const OPERATOR_STATUSES: readonly OperatorStatus[] = ['active', 'paused', 'paused_no_credit', 'archived'];

/**
 * ★ 2026-10-24 (DB) 이 고치기 요청이 꺼진 자동 마케팅을 다시 켜는가 — 저장된 상태가 active 가 아니고 요청 상태가 active(뿌리 대장 R2 · Codex 1R).
 *   다시 켜기만 요금제 문을 지난다(끄기 · 이미 켜진 것의 이름 · 일정 고치기는 만료 뒤에도 연다). 행이 없으면 거짓(주소 문이 404 를 낸다).
 */
export async function isOperatorReactivation(companyId: string, operatorId: string, requestedStatus: unknown): Promise<boolean> {
  if (requestedStatus !== 'active') return false;
  const r = await query(`SELECT status FROM continuous_operators WHERE id = $1::uuid AND company_id = $2::uuid`, [operatorId, companyId]);
  return r.rows.length > 0 && String(r.rows[0].status) !== 'active';
}
export type ProposalStatus = 'pending' | 'approved' | 'rejected' | 'auto_executed' | 'expired' | 'admin_review' | 'admin_stopped' | 'scheduled' | 'sending' | 'sent' | 'skipped';

/**
 * ★ 2026-10-25 원장 #34 — 「사람이 승인한 제안」 판정 한 곳(SQL 조각 · 표 별칭 없이).
 *   지금 승인 = approveProposal 이 reviewed_by 를 찍고 sending → sent(야간이면 scheduled) · 옛 행 = 'approved'.
 *   옛: 승인률이 status = 'approved' 만 세어, 지금 승인은 하나도 안 잡혀 늘 0% 였다.
 */
export const HUMAN_APPROVED_PROPOSAL_SQL = `(status = 'approved' OR (reviewed_by IS NOT NULL AND status IN ('scheduled', 'sending', 'sent')))`;

export interface CreateOperatorInput {
  companyId: string;
  createdBy: string;
  name: string;
  objective: string;
  schedule?: OperatorSchedule;
  scheduleTime?: string;  // HH:mm KST, default 09:00
  scheduleDayOfWeek?: number | null;   // 0(일)~6(토) — weekly 전용 (미지정 시 생성일 요일)
  scheduleDayOfMonth?: number | null;  // 1~31 — monthly·yearly 전용 (말일 초과 시 그 달 말일로 클램프)
  scheduleMonth?: number | null;       // 1~12 — yearly 전용 대상 월 (2026-07-05)
  // ★ 2026-06-26: 생성 시에도 저장(기존 누락 → #1 채널·#3 담당자·#4 혜택·예산 드롭 사고 fix)
  channel?: string;                    // 'sms' | 'lms' | 'mms' — 발송 채널 (default 'lms')
  benefitContent?: string | null;      // 관리자 직접 입력 혜택 (placeholder 치환)
  /** ★ 2026-10-29 목소리 꼴 칸 결정(질문 답 · voice-form-slots) — 회차마다 생성이 읽는다 */
  voiceForm?: VoiceFormDecision | null;
  adminPhoneNumbers?: string[];        // 담당자 연락처 (1~3)
  backupAdminPhone?: string | null;    // 백업 담당자
  adminAlertChannel?: 'sms' | 'kakao' | 'email';  // 담당자 알림 채널 (default 'sms')
  autoSendLeadMinutes?: number | null; // 자율 발송 준비 시간(분)
  // ★ 2026-07-02 1단계 B: 발송 시각 모드 — 'fixed'(기본, 희망 시각 정각) | 'ai_optimal'(클릭 피크 개인화)
  sendTimeMode?: 'fixed' | 'ai_optimal';
  // ★ 2026-07-02 2단계: 문안 스타일 4종 — 미지정(null) = 브랜드 톤 자동
  copyStyle?: string | null;
  budgetMonthly?: number | null;
  budgetDaily?: number | null;
  budgetAlertThreshold?: number;
  deliveryPolicy?: 'daily' | 'weekly' | 'monthly';
  // ★ Phase3 C (2026-06-26): 다단계 시퀀스 — 1차 발송 후 N일 미반응자에 관리자 입력 리마인드.
  sequenceEnabled?: boolean;
  sequenceDelayDays?: number | null;       // 1~30일
  sequenceReminderContent?: string | null; // 관리자 직접 입력 (AI 임의 생성 금지)
  // ★ 2026-07-07 마케팅 캘린더 완비: 발송 대상 축(TARGET_HINTS 화이트리스트) — 제안 생성 때 타겟 AI에 고정 지시.
  targetHint?: string | null;
  // ★ 2026-08-03 타겟팅 재설계 A-7: 세그먼트 계약(축 + 파라미터). 지정 시 회차마다 AI가 다시 해석하지 않는다.
  segmentKey?: string | null;
  segmentParams?: Record<string, number> | null;
  // ★ 2026-07-30 (임은지 접수): 채널 mms 전용 첨부 이미지(serverPath, 최대 3) — 매 자율 발송에 첨부.
  mmsImagePaths?: string[] | null;
  // ★ 2026-10-05 신뢰 설계 — 칸 조건 계약(축이 아닌 목표 · 대상 번역 결과) · 문안 분기(직접 쓴 문안)
  audienceConditions?: AudienceCondition[] | null;
  copyMode?: 'ai' | 'fixed' | null;
  fixedCopy?: { subject?: string; body: string } | null;
  // ★ 2026-10-07 회신번호 — 라우트가 checkOperatorCallback 으로 검사한 값 · 없으면 칸을 참조하지 않는다(DDL 전 등록 그대로)
  callback?: { callbackNumber: string | null; useIndividualCallback: boolean } | null;
  /** ★ 2026-11-17 C142 — 담당자가 경고를 보고 직접 고른 반복 짝의 지문(짝 판정 = 지금 짝 지문과 같을 때만 통과 · approval_meta.repeatAck 로 남긴다) */
  repeatAck?: string | null;
}

/** ★ 2026-10-05 직접 쓴 문안 — spam = 같은 문안 1회 검사 결과(지문) */
export interface FixedCopy { subject: string; body: string; spam?: { hash: string; status: string; checkedAt: string } | null }
/** ★ 2026-10-05 회차 기록 한 줄 — 0명인 날 · 멈춤도 남는다(승인 기간 요약 · 화면) */
export interface RoundLogEntry { at: string; outcome: 'scheduled' | 'pending' | 'held' | 'empty' | 'blocked'; count?: number; reason?: string }

/** ★ 2026-10-05 대상 계약 없는 등록(옛 자유 해석) 거절 — 대상은 축 또는 칸 조건으로만 */
export class AudienceRequiredError extends Error {
  code = 'AUDIENCE_REQUIRED';
  constructor() { super('누구에게 보낼지 조건이 정해지지 않았어요. 발송 대상을 골라 주세요.'); }
}

export interface ContinuousOperator {
  id: string;
  companyId: string;
  createdBy: string | null;
  name: string;
  objective: string;
  schedule: OperatorSchedule;
  scheduleTime: string;
  scheduleDayOfWeek: number | null;   // 0(일)~6(토) — weekly 전용
  scheduleDayOfMonth: number | null;  // 1~31 — monthly·yearly 전용
  scheduleMonth: number | null;       // 1~12 — yearly 전용 대상 월 (2026-07-05)
  status: OperatorStatus;
  lastRunAt: Date | null;
  nextRunAt: Date | null;
  /** ★ 2026-11-02 설계서 3-2 C — 다음 발송 시각(고정 = 다음 제안 준비 + 준비 시간 · AI 최적 = null = 「AI 최적 시각」) */
  nextSendAt: Date | null;
  totalProposals: number;
  totalApproved: number;
  totalRejected: number;
  totalAutoExecuted: number;
  createdAt: Date;
  // ★ D212+ 5번 (2026-05-23 Harold 명시): 비용 제어 강화 — 월 예산 + 일별 한도 + 알림 임계값
  budgetMonthly: number | null;       // 월 예산 (원) — null = 무제한
  budgetDaily: number | null;          // 일별 한도 (원) — null = 무제한
  budgetAlertThreshold: number;        // 알림 임계값 % (default 80)
  budgetSpentMonth: number;            // 이번 달 누적 사용 (원) — auto-computed
  budgetSpentToday: number;            // 오늘 누적 사용 (원) — auto-computed
  // ★ D212+ 정책 (2026-05-23 Harold 명시): 발송 정책 + 검증 + 담당자 옵트아웃 + 스팸 임계값
  deliveryPolicy: 'daily' | 'weekly' | 'monthly';   // default 'daily'
  verificationRequiredDays: number;                 // default 7 (daily 영역 검증 의무 일수)
  verificationPassedDays: number;                   // 검증 통과 누적 일수
  adminPhoneNumbers: string[];                      // 담당자 영역 (1~3명)
  backupAdminPhone: string | null;                  // 백업 담당자 (휴가 영역)
  adminAlertChannel: 'sms' | 'kakao' | 'email';     // default 'sms'
  optOutMinutes: number;                            // default 5 (담당자 옵트아웃)
  spamScoreThreshold: number;                       // default 30
  maxSpamRetries: number;                           // default 3
  autoSendLeadMinutes: number | null;               // 자율 발송 준비·정지 창(분) — null→120
  // ★ 2026-07-02 1단계 B: 발송 시각 모드 — schedule_time = 발송 희망 시각, 생성 = 희망 − lead
  sendTimeMode: SendTimeMode;                       // 'fixed'(기본) | 'ai_optimal'(클릭 피크)
  // ★ 2026-07-02 2단계: 문안 스타일 4종 (null = 브랜드 톤 자동)
  copyStyle: CopyStyle | null;
  // ★ 2026-06-26: 발송 채널 + 관리자 입력 혜택
  channel: 'sms' | 'lms' | 'mms';                   // 발송 채널 (default 'lms')
  benefitContent: string | null;                    // 관리자 직접 입력 혜택 (placeholder 치환)
  /** ★ 2026-10-29 목소리 꼴 칸 결정(칸 미생성 · NULL = 빈 결정 = 회사 값 · 값 없는 칸 줄 없이) */
  voiceForm: VoiceFormDecision;
  // ★ Phase3 C (2026-06-26): 다단계 시퀀스 (1차 → N일 후 미반응자 리마인드)
  sequenceEnabled: boolean;                         // default false
  sequenceDelayDays: number | null;                 // 1~30일 (리마인드 대기)
  sequenceReminderContent: string | null;           // 관리자 직접 입력 리마인드 문안
  // ★ 2026-07-07 마케팅 캘린더 완비: 발송 대상 축 — null = 축 미지정(objective 자유 해석)
  targetHint: TargetHint | null;
  /**
   * ★ 2026-08-03 A-7: 세그먼트 계약 축. null = 계약 없음(옛 방식 — 저장된 filters를 그대로 쓴다).
   * 계약이 있으면 대상 조건은 회차마다 같은 SQL로 컴파일된다(결정성).
   * ⛔ 2R 정정: DB 원문 그대로다(화이트리스트 밖 값도 보존). 유효성 판정은 compileOperatorAudience가 한다 —
   *   여기서 깎으면 미지의 축이 "계약 없음"으로 둔갑해 전체 고객 경로로 흐른다.
   */
  segmentKey: string | null;
  segmentParams: Record<string, number> | null;
  // ★ 2026-07-30 (임은지 접수): 채널 mms 첨부 이미지(serverPath) — 컬럼 미생성/NULL = []
  mmsImagePaths: string[];
  // ★ 2026-10-05 신뢰 설계(설계서 §3 · DDL 전 = 비어 있음)
  audienceConditions: AudienceCondition[] | null;
  copyMode: 'ai' | 'fixed';
  fixedCopy: FixedCopy | null;
  approvedUntil: Date | null;
  approvalMeta: Record<string, any> | null;
  roundLog: RoundLogEntry[];
  // ★ 2026-10-07 회신번호(임은지 접수 · DDL 전 = 기본 번호 · 개별 회신 꺼짐)
  callbackNumber: string | null;
  useIndividualCallback: boolean;
}

export interface OperatorProposal {
  id: string;
  operatorId: string;
  companyId: string;
  proposalJson: Record<string, unknown>;
  recipientCount: number;
  costEstimate: number;
  status: ProposalStatus;
  autoExecuted: boolean;
  autoExecuteReason: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  campaignId: string | null;
  // ★ 2026-07-07: 발송 예정 시각 — pending에도 저장(표시·경과 승인 경고용). 자율 발송 트리거는 status='scheduled'만.
  scheduledSendAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  operatorName?: string;
  operatorObjective?: string;
  /** ★ 2026-10-08 광고 무료거부 번호(080) — 화면이 문안을 실제 발송 모양으로 보여 줄 때 쓴다(listProposals 만 채움) */
  adOptOut?: string;
  /** ★ 2026-10-24 안마다 나가는 문안 · 보낼 안 번호 · 검사 상태(listProposals 만 채움 · 화면은 이것만 보여 준다) */
  finalCopies?: Array<OperatorFinalCopy | null>;
  finalIndex?: number;
  copyCheck?: 'passed' | 'rechecking' | 'blocked' | 'rejected' | 'unchecked' | 'stale' | 'none';
  /** ★ 2026-11-06 C109 E6 — copyCheck = rejected 일 때 위치 문장 */
  copyCheckReason?: string | null;
}

// ════════════════════════════════════════════════════════════════════
// CRUD — Operator
// ════════════════════════════════════════════════════════════════════

/**
 * 등록 입력 검증(★ 2026-10-05 등록 · 미리보기 공용 — 미리보기가 돈을 쓰기 전에 등록이 거절할 입력을 먼저 거른다).
 *   createOperator 첫머리를 그대로 옮겼다(동작 동일).
 */
export function validateOperatorInput(input: CreateOperatorInput): { schedule: OperatorSchedule; scheduleTime: string; scheduleMonth: number | null } {
  if (!input.name || !input.objective) {
    throw new UserFacingError(400, 'OPERATOR_INPUT', '자동 마케팅 이름과 목표를 적어 주세요.');
  }
  if (input.objective.trim().length < 5) {
    throw new UserFacingError(400, 'OPERATOR_INPUT', '목표를 5자 이상 적어 주세요.');
  }
  const schedule: OperatorSchedule = ['daily', 'weekly', 'monthly', 'yearly'].includes(input.schedule || '') ? input.schedule! : 'daily';
  const scheduleTime = input.scheduleTime || '09:00';
  // ★ 2026-07-12 C-1: 야간 광고 발송 제한 — 자동마케팅은 광고 강제라 발송 희망 시각을 발송 가능 창 안으로만 저장.
  const timeGate = validateScheduleTimeSendable(scheduleTime, SEND_HOURS.start, SEND_HOURS.end);
  if (!timeGate.ok) throw new Error(timeGate.reason);
  // ★ 2026-07-05 yearly: 대상 월(1~12) 필수 — 시즌 캠페인 연 1회 (없으면 매월 반복으로 오등록되므로 차단)
  const scheduleMonth = (schedule === 'yearly' && input.scheduleMonth != null && Number(input.scheduleMonth) >= 1 && Number(input.scheduleMonth) <= 12)
    ? Math.floor(Number(input.scheduleMonth)) : null;
  if (schedule === 'yearly' && scheduleMonth === null) {
    throw new UserFacingError(400, 'OPERATOR_INPUT', '연 1회 일정은 보낼 달(1~12월)을 골라 주세요.');
  }
  return { schedule, scheduleTime, scheduleMonth };
}

/** 등록 축 정규화(★ 2026-10-05 등록 · 미리보기 공용 · createOperator 에서 그대로 옮김) — 모르는 축은 던진다 */
export function normalizeOperatorSegment(input: Pick<CreateOperatorInput, 'segmentKey' | 'segmentParams'>): { segKey: ReturnType<typeof normalizeSegmentKey>; segParams: ReturnType<typeof normalizeSegmentParams> | null } {
  const wantsSegment = typeof input.segmentKey === 'string' && input.segmentKey.trim() !== '';
  const segKey = wantsSegment ? normalizeSegmentKey(input.segmentKey) : null;
  if (wantsSegment && !segKey) throw new UserFacingError(400, 'SEGMENT_UNKNOWN', '알 수 없는 발송 대상이에요. 화면을 새로 고친 뒤 대상을 다시 골라 주세요.');
  const segParams = segKey ? normalizeSegmentParams(segKey, input.segmentParams) : null;
  return { segKey, segParams };
}

/** ★ 2026-10-24 등록 요청 키(행 id)가 다른 회사 · 다른 사람의 행에 이미 쓰였다(409 · 내용 0) */
export class OperatorRegisterConflictError extends Error {
  code = 'OPERATOR_KEY_CONFLICT';
  constructor() { super('이미 처리한 요청이에요. 화면을 새로 고친 뒤 다시 시도해 주세요.'); }
}
/**
 * ★ 2026-10-24 주기 · 대상 짝이 같은 고객 반복(매일 · 매주 + 상태 조건) — 등록하지 않는다(400 · 차감 0)
 *   ★ 2026-11-17 C142 — ackKey = 막힌 짝의 지문. 화면이 「지금 대상에게 매일 보내기」로 이 값을 그대로 되돌려 보낸다(화면은 지문을 만들지 않는다).
 */
export class OperatorPairingError extends Error {
  code = 'AUDIENCE_PAIRING';
  constructor(message: string, public ackKey: string | null = null) { super(message); }
}

/** ★ 2026-10-24 승인 창을 연 뒤 일정이 바뀌었다 — 창이 보여 준 회차 ≠ 지금 일정이라 저장하지 않는다(409 · Codex 3R) */
export class OperatorScheduleChangedError extends Error {
  code = 'SCHEDULE_CHANGED';
  constructor() { super('창을 연 뒤 이 자동 마케팅의 일정이 바뀌었어요. 창을 다시 열어 확인해 주세요.'); }
}

/** 일정 다섯 칸(주기 · 시각 · 요일 · 날짜 · 달) — 승인 창이 본 일정과 잠근 행의 일정을 이것으로 비교한다 */
export type OperatorScheduleShape = Pick<ContinuousOperator, 'schedule' | 'scheduleTime' | 'scheduleDayOfWeek' | 'scheduleDayOfMonth' | 'scheduleMonth'>;
export function operatorScheduleShape(op: OperatorScheduleShape): OperatorScheduleShape {
  return {
    schedule: op.schedule, scheduleTime: op.scheduleTime,
    scheduleDayOfWeek: op.scheduleDayOfWeek ?? null, scheduleDayOfMonth: op.scheduleDayOfMonth ?? null, scheduleMonth: op.scheduleMonth ?? null,
  };
}

/**
 * ★ 2026-10-24 짝(같은 고객 반복) 마지막 문(저장 경로) — 저장과 같은 트랜잭션에서 행을 잠그고(FOR UPDATE) 저장 뒤의 주기 · 대상으로 판정한다.
 *   Codex 2R — 잠그지 않은 조회 뒤 저장하면 동시 편집 둘(주기만 · 대상만)이 각각 통과해 금지 조합(매일 + 전체)이 남았다.
 *   next = 이 저장이 바꾸는 값(undefined = 그대로) · when 'changed' = 주기나 대상이 실제로 바뀔 때만(편집 · 이름만 고치는 옛 행 보존)
 *   · 'always' = 늘(승인 · 승인 창 질문표가 같은 판정으로 묻는다). 계약 · 칸 조건 없는 옛 행(자유 해석)은 판정 대상이 아니다. 행 없음 = null.
 *   seen = 저장하는 쪽이 본 일정(승인 창) — 잠근 직후 · 짝 판정 **앞**에서 비교한다(Codex 4R: 뒤에 두면 바뀐 일정이 짝 오류 400 으로 가려져 옛 창이 남았다).
 */
async function lockAndCheckPairing(
  run: TxRun, companyId: string, operatorId: string,
  next: { schedule?: string | null; segmentKey?: string | null; segmentParams?: Record<string, number> | null; conditions?: AudienceCondition[] | null },
  when: 'changed' | 'always',
  seen?: OperatorScheduleShape | null,
  /** ★ C142 — 이 요청을 낸 사람이 본 짝의 지문(직접 고른 반복) · 있으면 저장된 동의보다 먼저 · 최종 짝 지문과 다르면 400(Codex 설계 2R) */
  requestAck?: string | null,
): Promise<{ op: ContinuousOperator; repeatAck: string | null; metaColumn: boolean } | null> {
  const r = await run(`SELECT * FROM continuous_operators WHERE id = $1::uuid AND company_id = $2::uuid FOR UPDATE`, [operatorId, companyId]);
  if (r.rows.length === 0) return null;
  const now = mapRowToOperator(r.rows[0]);
  if (seen && JSON.stringify(operatorScheduleShape(now)) !== JSON.stringify(operatorScheduleShape(seen))) throw new OperatorScheduleChangedError();
  const nowKey = now.segmentKey ?? null;
  const schedule = next.schedule || now.schedule;
  const key = next.segmentKey !== undefined ? next.segmentKey : nowKey;
  // ★ C142 — 기준 숫자도 최종 짝에 넣는다(축을 그대로 두고 기준만 바꿔도 지문이 바뀐다 · Codex 설계 1R #1)
  const params = key ? (next.segmentParams !== undefined ? next.segmentParams : (key === nowKey ? now.segmentParams : null)) : null;
  const conditions = key ? null : (next.conditions !== undefined ? next.conditions : now.audienceConditions);
  const target = { segmentKey: key, segmentParams: params, conditions };
  const finalKey = repeatAckKey(schedule, target);
  const stored = readRepeatAck(now.approvalMeta?.repeatAck);
  const ack = readRepeatAck(requestAck);
  // 바뀜 = 짝의 정체(주기 단위 · 축 · 기준 숫자 · 칸 조건)가 앞뒤로 다름(옛: 주기 · 축 키만)
  const changed = pairFingerprint(schedule, target)
    !== pairFingerprint(now.schedule, { segmentKey: nowKey, segmentParams: now.segmentParams, conditions: nowKey ? null : now.audienceConditions });
  let accepted: string | null = null;
  if (key || conditions?.length) {
    if (ack) {
      // ① 요청 ack = 그 사람이 본 짝에만 · 바뀜 판정보다 먼저 · 다르면 저장된 동의와 무관하게 막는다(반복이 아니게 됐으면 짝 판정 자체가 통과 · ack 는 버린다)
      if (finalKey && ack !== finalKey) throw new OperatorPairingError(pairingReason(schedule, target), finalKey);
      accepted = finalKey ? ack : null;
    } else if (when === 'always' || changed) {
      // ② 요청 ack 가 없을 때만 저장된 동의 · ③ 둘 다 아니면 짝 막힘
      if (finalKey && stored !== finalKey) throw new OperatorPairingError(pairingReason(schedule, target), finalKey);
      accepted = finalKey ? stored : null;
    } else {
      // 바뀌지 않은 저장(이름만 등) = 판정 밖 · 저장된 동의는 지금 짝과 같을 때만 이어 간다
      accepted = finalKey && stored === finalKey ? stored : null;
    }
  }
  return { op: now, repeatAck: accepted, metaColumn: Object.prototype.hasOwnProperty.call(r.rows[0], 'approval_meta') };
}

/** ★ C142 — 승인 기록의 반복 동의 칸만 고친다(같은 트랜잭션 · 지문 = 쓰기 · null = 키 지움 · 갱신 안내 선점 등 다른 키 무접촉) */
async function writeRepeatAck(run: TxRun, operatorId: string, repeatAck: string | null): Promise<void> {
  await run(
    `UPDATE continuous_operators
        SET approval_meta = CASE WHEN $2::text IS NULL THEN approval_meta - 'repeatAck'
                                 ELSE jsonb_set(COALESCE(approval_meta, '{}'::jsonb), '{repeatAck}', to_jsonb($2::text), true) END
      WHERE id = $1::uuid AND (approval_meta IS NOT NULL OR $2::text IS NOT NULL)`,
    [operatorId, repeatAck],
  );
}

/** 짝 막힘 사유(저장 경로 · 제안 축 가용을 모르는 자리 = 일반 문장) */
function pairingReason(schedule: string | null | undefined, target: Parameters<typeof checkSchedulePairing>[1]): string {
  const pair = checkSchedulePairing(schedule, target);
  return pair.ok ? '' : pair.reason;
}
/** ★ 2026-10-24 등록 차감이 원장에 남지 않았다(잔액 부족이 아닌 실패 · 503 · 등록도 없다) */
export class OperatorChargeError extends Error {
  code = 'OPERATOR_CHARGE_FAILED';
  constructor() { super('크레딧 차감을 확인하지 못해 시작하지 않았어요. 잠시 뒤 다시 눌러 주세요.'); }
}

/**
 * ★ 2026-10-24 자동 마케팅 등록 한 함수(설계서 docs/2026-10-24-automarketing-oneline-design.md §4 · 결함 6 · 7 · N6).
 *   행 id = 요청 키(미리보기 id · 캘린더 화면 키). 한 트랜잭션: 차감(키 `continuous-operator:{id}`) → INSERT(승인 기간 · 회신번호 칸 한 문장)
 *   ON CONFLICT (id) DO NOTHING → 차감이 확정(deducted · duplicate · 차감 대상 아님)일 때만 COMMIT.
 *   ⛔ 차감이 첫 문장이다(회의론자 §9-2) — INSERT 가 회사 행에 키 공유 잠금을 먼저 잡으면 같은 회사 두 등록이 서로의 잠금을 기다려 교착한다.
 *   0행 = 같은 키 재전송 → ROLLBACK(이번 차감도 사라진다 · 앞선 차감은 duplicate) + 같은 회사 · 같은 사람 행을 돌려준다.
 *   옛: INSERT(active) 뒤 차감 · 결과 무시(잔액 부족이어도 등록) · 승인 기간은 따로 저장(실패하면 조용히 회차마다 승인).
 */
export async function registerOperator(
  input: CreateOperatorInput,
  opts: {
    id: string;
    /** 화면이 확인한 승인 기간(미리보기 시작) — 같은 INSERT 에 싣는다 */
    window?: { startAt: Date; until: Date } | null;
    /** 마케팅 캘린더 등록 — 같은 트랜잭션에 등록 기록을 남긴다 */
    calendarMonth?: number | null;
  },
): Promise<{ operator: ContinuousOperator; existed: boolean }> {
  if (!isUuid(opts.id)) throw new UserFacingError(400, 'REQUEST_KEY_INVALID', '화면을 새로 고친 뒤 다시 저장해 주세요.');
  const { schedule, scheduleTime, scheduleMonth } = validateOperatorInput(input);   // ★ 2026-10-05 미리보기와 같은 검증
  const scheduleDayOfWeek = (schedule === 'weekly' && input.scheduleDayOfWeek != null) ? input.scheduleDayOfWeek : null;
  const scheduleDayOfMonth = ((schedule === 'monthly' || schedule === 'yearly') && input.scheduleDayOfMonth != null) ? input.scheduleDayOfMonth : null;
  // ★ 2026-07-02 1단계 B: schedule_time = 발송 희망 시각 — 생성(next_run_at)은 희망 시각 − 준비시간(lead)
  const sendTimeMode = normalizeSendTimeMode(input.sendTimeMode);
  // ★ 2026-07-02 2단계: 문안 스타일 (화이트리스트 밖/미지정 = null → 브랜드 톤 자동)
  const copyStyle = normalizeCopyStyle(input.copyStyle);
  const { nextRunAt } = computeNextGenerationRun(
    schedule, scheduleTime, scheduleDayOfWeek, scheduleDayOfMonth, scheduleMonth,
    resolveAutoSendLeadMinutes(input.autoSendLeadMinutes),
  );

  // ★ 2026-06-26: 생성 시 채널·혜택·담당자·예산도 저장 (기존엔 누락 → 담당자 연락처 드롭·2시간 알림 불가 #3 + 채널 #1 + 혜택 #4 fix)
  const channel = normalizeOperatorChannel(input.channel);   // ★ 2026-10-05 미리보기와 같은 정규화
  let adminPhones = Array.isArray(input.adminPhoneNumbers) ? input.adminPhoneNumbers.filter((p) => typeof p === 'string' && p.trim()).slice(0, 3) : [];
  // ★ 2026-07-07 마케팅 캘린더 완비: 담당자 미입력 = 등록 계정(users.phone) 자동 기본값.
  //   담당자 번호가 비면 notifyOperatorAdmins가 조용히 통지를 생략해 "발송 2시간 전 문안 안내"·승인 대기·D-2
  //   문자가 전부 죽던 구멍의 등록 시점 차단(발송 시점 폴백은 notifyOperatorAdmins에 별도 유지).
  if (adminPhones.length === 0 && input.createdBy) {
    try {
      const creatorRes = await query(`SELECT phone FROM users WHERE id = $1::uuid`, [input.createdBy]);
      const creatorPhone = String(creatorRes.rows[0]?.phone || '').replace(/\D/g, '');
      if (/^01\d{8,9}$/.test(creatorPhone)) adminPhones = [creatorPhone];
    } catch (e: any) {
      console.log('[ContinuousOperator] 등록 계정 연락처 기본값 조회 실패(담당자 없이 생성):', e?.message || e);
    }
  }
  const adminAlertChannel = ['sms', 'kakao', 'email'].includes(input.adminAlertChannel || '') ? input.adminAlertChannel! : 'sms';
  const deliveryPolicy = ['daily', 'weekly', 'monthly'].includes(input.deliveryPolicy || '') ? input.deliveryPolicy! : 'daily';
  const benefitContent = normalizeOperatorBenefit(input.benefitContent);   // ★ 2026-10-05 미리보기와 같은 정규화
  const backupAdminPhone = typeof input.backupAdminPhone === 'string' && input.backupAdminPhone.trim() ? input.backupAdminPhone.trim() : null;
  // ★ Phase3 C: 다단계 시퀀스 — delay 1~30일 클램프, 리마인드 문안 관리자 입력(슬라이스).
  // ★ 2026-08-04 되살림 — 1차 수신자 코호트를 발송결과(MySQL `app_etc1`=캠페인 id)에서 얻을 수 있게 되어
  //   보류 사유(수신자 원장 없음)가 사라졌다. 대상 = 1차 실수신 ∩ 안전필터 ∩ 미클릭 ∩ 피로도(기능 문서 §5).
  const sequenceEnabled = input.sequenceEnabled === true;
  const sequenceDelayDays = typeof input.sequenceDelayDays === 'number' && input.sequenceDelayDays > 0 ? Math.min(30, Math.floor(input.sequenceDelayDays)) : null;
  // 2R(#13): EUC-KR 안전화는 저장 문에서 — 예약 시점에만 걸면 저장·수정 경로가 우회 문이 된다.
  // ★ 2026-11-06 C109 D6(구조체크 S9) — 사람이 쓴 리마인드 · 혜택 = 저장 전에 막고 위치 안내(옛: 정리가 조용히 지웠다 · 혜택은 발송 때 9401)
  assertSmsTextSendable([{ label: '리마인드 문안', text: input.sequenceReminderContent }, { label: '혜택', text: benefitContent }]);
  const sequenceReminderContent = typeof input.sequenceReminderContent === 'string' && input.sequenceReminderContent.trim()
    ? stripIncompatibleEmojis(input.sequenceReminderContent).trim().slice(0, 2000) || null : null;
  // ★ 2026-07-07: 타겟 축 — 화이트리스트 정규화(이상값·미지정 = null → 기존 자유 해석).
  const targetHint = normalizeTargetHint(input.targetHint);
  // ★ 2026-07-30 (임은지 접수): MMS 이미지 — 채널 mms일 때만 저장(최대 3장·serverPath 문자열).
  //   컬럼(mms_image_paths text[])은 2026-07-30 운영 ALTER 완료(Harold 실행·코드 배포보다 선행) — 42703 분기 불요.
  const mmsImagePaths = channel === 'mms' && Array.isArray(input.mmsImagePaths)
    ? input.mmsImagePaths.filter((p) => typeof p === 'string' && p.trim()).slice(0, 3)
    : [];

  // ★ 2026-06-02 종량제: 자동마케팅 저장(활성화) = 200 1회 · ★ 2026-10-24 등록과 같은 트랜잭션(아래 · 사전 확인 0 · 차감이 판정)
  // ★ 2026-07-07 DDL 의존: target_hint 컬럼 미생성 시 42703 → 라우트 catch가 503 DB_MIGRATION_PENDING(배포 블록에 ALTER 선행 명시).
  const saveCost = getCreditCost('continuous-operator');

  // ★ 2026-08-03 A-7 / ⛔ 2R 정정: 계약을 INSERT 본문에 함께 넣는다.
  //   1R에서는 INSERT 뒤 별도 UPDATE + 실패 시 DELETE 보상이었는데, 그 보상 자체가 결함을 만들었다 —
  //   계약을 안 고른 등록도 UPDATE를 거쳐 일시적 DB 오류에 정상 등록이 지워지고, DELETE가 실패하면
  //   계약 없는 active 행이 남아 워커가 집었다. 한 문장에 넣으면 원자성은 DB가 보장하고 보상 코드는 사라진다.
  //   컬럼 미생성(42703)이면 계약을 고른 등록만 실패한다 — 행도 크레딧도 남지 않는다(라우트가 503).
  const { segKey, segParams } = normalizeOperatorSegment(input);   // ★ 2026-10-05 미리보기와 같은 함수
  // ★ 2026-10-05 대상 = 계약만(신뢰 설계 §2-1) — 축도 칸 조건도 없는 등록은 받지 않는다.
  //   옛: 회차마다 AI 가 목표를 자유 해석했고, 조건을 칸으로 못 옮기면 빼고 넓혀 전체 고객이 됐다(생일 쿠폰 접수).
  const audienceConditions = !segKey && Array.isArray(input.audienceConditions) && input.audienceConditions.length > 0 ? input.audienceConditions : null;
  if (!segKey && !audienceConditions) throw new AudienceRequiredError();
  const copyMode: 'fixed' | null = input.copyMode === 'fixed' ? 'fixed' : null;
  const fixedCopy = copyMode ? normalizeFixedCopyInput(input.fixedCopy) : null;
  if (copyMode && !fixedCopy) throw new UserFacingError(400, 'FIXED_COPY_EMPTY', '직접 쓴 문안이 비어 있어요. 문안을 넣어 주세요.');
  // ⛔ 5R 정정: 화이트리스트만 보고 저장하면 그 회사에서 쓸 수 없는 축도 active로 남고 크레딧까지 나간다
  //   (생일 데이터가 없는 회사가 API로 birthday를 보내는 경우). 화면이 잠그는 것과 같은 판정을 서버에서 한 번 더.
  // ⛔ 2026-08-04(R1): 검증은 근거 판정만 — 컴파일로 검증하면 변화 축이 "지난 회차 없음"에 걸려
  //   등록 자체가 안 된다(등록 시점엔 오퍼레이터가 아직 없다). 잠긴 축 사유는 그대로 라우트로 올라간다.
  if (segKey) {
    await assertSegmentUsable(input.companyId, segKey);
  }
  // ★ 2026-10-24 짝(같은 고객 반복) = 등록 직전 마지막 문 — 질문 표시와 별개의 안전 검증(Codex 1R · 화면 우회 · 편집은 updateOperator 의 같은 판정)
  //   ★ 2026-11-17 C142 — 반복 짝은 담당자가 경고를 보고 직접 고른 지문(input.repeatAck)이 지금 짝 지문과 같을 때만 · 그 지문을 승인 기록에 남긴다
  const pairTarget = { segmentKey: segKey, segmentParams: segParams, conditions: audienceConditions };
  const pair = checkSchedulePairing(schedule, pairTarget, readRepeatAck(input.repeatAck));
  if (!pair.ok) throw new OperatorPairingError(pair.reason, pair.ackKey);
  const acceptedRepeatAck = pair.repeatNotice ? repeatAckKey(schedule, pairTarget) : null;

  const insertParams: any[] = [
    input.companyId, input.createdBy, input.name, input.objective.trim(),
    schedule, scheduleTime, nextRunAt, scheduleDayOfWeek, scheduleDayOfMonth,
    channel, benefitContent, adminPhones, backupAdminPhone, adminAlertChannel,
    input.autoSendLeadMinutes != null ? input.autoSendLeadMinutes : null,
    input.budgetMonthly != null ? input.budgetMonthly : null,
    input.budgetDaily != null ? input.budgetDaily : null,
    input.budgetAlertThreshold != null ? input.budgetAlertThreshold : 80,
    deliveryPolicy,
    sequenceEnabled, sequenceDelayDays, sequenceReminderContent, sendTimeMode, copyStyle,
    // ⛔ 4R 정정: 대상 모드 상호배타 — 계약을 고른 등록에는 옛 힌트를 남기지 않는다(공존하면 무엇이 조건인지 모른다).
    scheduleMonth, segKey ? null : targetHint,
    mmsImagePaths.length > 0 ? mmsImagePaths : null,
  ];
  // 계약 미지정이면 컬럼을 아예 참조하지 않는다 — 마이그레이션 전에도 옛 등록은 그대로 된다.
  // 계약을 고른 등록은 컬럼이 준비된 뒤에만 받는다(없으면 라우트가 503으로 안내).
  if (segKey && !(await hasSegmentColumns())) {
    throw new Error('DB 마이그레이션 필요: continuous_operators segment column does not exist');
  }
  let segCols = '';
  let segVals = '';
  if (segKey) {
    insertParams.push(segKey, JSON.stringify(segParams));
    segCols = ', segment_key, segment_params';
    segVals = `, $${insertParams.length - 1}, $${insertParams.length}::jsonb`;
  }
  // ★ 2026-10-05 칸 조건 · 직접 쓴 문안 — 칸이 준비되기 전(DDL 전)이면 이 등록만 503(축 계약 등록은 그대로)
  const wantsV2 = !!audienceConditions || !!copyMode;
  if (wantsV2 && !(await hasOperatorV2Columns())) {
    throw new Error('DB 마이그레이션 필요: continuous_operators audience_filters column does not exist');
  }
  let v2Cols = '';
  let v2Vals = '';
  // ★ 2026-10-07 회신번호 — 같은 INSERT 한 문장(Codex 1R high: 등록 · 차감 뒤 따로 저장하면 실패해도 등록 · 차감이 남는다)
  let cbCols = '';
  let cbVals = '';
  if (input.callback) {
    insertParams.push(input.callback.callbackNumber, input.callback.useIndividualCallback);
    cbCols = ', callback_number, use_individual_callback';
    cbVals = `, $${insertParams.length - 1}, $${insertParams.length}`;
  }
  if (wantsV2) {
    insertParams.push(
      audienceConditions ? JSON.stringify({ conditions: audienceConditions, confirmedAt: new Date().toISOString() }) : null,
      copyMode,
      fixedCopy ? JSON.stringify(fixedCopy) : null,
    );
    v2Cols = ', audience_filters, copy_mode, fixed_copy';
    v2Vals = `, $${insertParams.length - 2}::jsonb, $${insertParams.length - 1}, $${insertParams.length}::jsonb`;
  }
  // ★ 2026-10-24 승인 기간 = 같은 INSERT 한 문장(N6 · 옛: 차감 뒤 따로 저장 · 실패하면 조용히 회차마다 승인)
  let winCols = '';
  let winVals = '';
  if (opts.window) {
    if (!(await hasOperatorV2Columns())) throw new Error('DB 마이그레이션 필요: continuous_operators approved_until column does not exist');
    insertParams.push(opts.window.until, JSON.stringify({
      approvedAt: new Date().toISOString(), approvedBy: input.createdBy, windowStart: opts.window.startAt.toISOString(), renewalNoticeFor: null,
      ...(acceptedRepeatAck ? { repeatAck: acceptedRepeatAck } : {}),   // ★ C142 직접 고른 반복 짝
    }));
    winCols = ', approved_until, approval_meta';
    winVals = `, $${insertParams.length - 1}, $${insertParams.length}::jsonb`;
  }
  // ★ 2026-10-29 목소리 꼴 칸 결정 — 결정이 있을 때만 칸을 참조(DDL 전 옛 등록 그대로 · 결정이 있는데 칸이 없으면 마이그레이션 안내)
  let vfCols = '';
  let vfVals = '';
  const vf = readVoiceFormDecision(input.voiceForm);
  if (Object.keys(vf).length > 0) {
    if (!(await hasVoiceFormColumn())) throw new Error('DB 마이그레이션 필요: continuous_operators voice_form column does not exist');
    insertParams.push(JSON.stringify(vf));
    vfCols = ', voice_form';
    vfVals = `, $${insertParams.length}::jsonb`;
  }
  insertParams.push(opts.id);
  const idParam = `$${insertParams.length}::uuid`;
  const insertSql =
    `INSERT INTO continuous_operators (
      id, company_id, created_by, name, objective,
      schedule, schedule_time, schedule_day_of_week, schedule_day_of_month, status, next_run_at,
      channel, benefit_content, admin_phone_numbers, backup_admin_phone, admin_alert_channel,
      auto_send_lead_minutes, budget_monthly, budget_daily, budget_alert_threshold, delivery_policy,
      sequence_enabled, sequence_delay_days, sequence_reminder_content, send_time_mode, copy_style,
      schedule_month, target_hint, mms_image_paths${segCols}${cbCols}${v2Cols}${winCols}${vfCols},
      created_at, updated_at
    ) VALUES (
      ${idParam}, $1::uuid, $2::uuid, $3, $4,
      $5, $6, $8, $9, 'active', $7,
      $10, $11, $12, $13, $14,
      $15, $16, $17, $18, $19,
      $20, $21, $22, $23, $24,
      $25, $26, $27::text[]${segVals}${cbVals}${v2Vals}${winVals}${vfVals},
      NOW(), NOW()
    ) ON CONFLICT (id) DO NOTHING RETURNING *`;

  // 같은 키 재전송 = 이미 있는 행(같은 회사 · 같은 사람만 · 그 밖 = 409 · 내용 0)
  const existing = async (): Promise<{ operator: ContinuousOperator; existed: boolean }> => {
    const r = await query(`SELECT * FROM continuous_operators WHERE id = $1::uuid`, [opts.id]);
    const row = r.rows[0];
    if (!row || String(row.company_id) !== input.companyId || String(row.created_by || '') !== String(input.createdBy || '')) {
      throw new OperatorRegisterConflictError();
    }
    return { operator: mapRowToOperator(row), existed: true };
  };
  // ⛔ 시연 회사 = 차감 대상 아님(deductCredit 과 같은 판정 · 트랜잭션 밖에서 먼저 · 회의론자 §9-2)
  const demo = await isDemoCompany(input.companyId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let charged = true;
    if (!demo) {
      const d = await _deductWithClient(client, {
        companyId: input.companyId, cost: saveCost, source: 'continuous-operator',
        createdBy: input.createdBy, idempotencyKey: `continuous-operator:${opts.id}`,
      }, new Date(), { manageTx: false });
      charged = resultSettled(d);   // 걷힘 판정 = 크레딧 CT 한 벌(§16-1 F19)
    }
    const ins = await client.query(insertSql, insertParams);
    if (ins.rows.length === 0) {
      await client.query('ROLLBACK');
      return await existing();
    }
    if (!charged) {
      await client.query('ROLLBACK');
      throw new OperatorChargeError();
    }
    if (opts.calendarMonth != null) {
      // 등록 기록도 같은 트랜잭션(회의론자 §9-4 · 옛: 등록 뒤 따로 쓰고 실패 무시 → 새로 고치면 같은 달 200 이 한 번 더)
      await client.query('SAVEPOINT cal_mark');
      try {
        await markCalendarRegistrationWith(client, input.companyId, opts.calendarMonth, opts.id);
      } catch (e: any) {
        if (!isMissingTableError(e)) throw e;
        await client.query('ROLLBACK TO SAVEPOINT cal_mark');   // 표 미생성 = 기록만 생략(기존 동작)
      }
    }
    await client.query('COMMIT');
    return { operator: mapRowToOperator(ins.rows[0]), existed: false };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * ★ 2026-10-24 결함 5 — 운영자 예산 사용액 한 곳(목록 · 회차 생성 · 발송 직전 두 곳 · 알림 공용 · 옛: 다섯 곳이 상태 · 기준이 제각각).
 *   상태 = 승인 · 자동 실행 · 보냄 · 보내는 중(돈이 나가기로 정해진 것) · 기준 = 보낸 시각(없으면 만든 시각) · 금액 = 발송 직전 실측으로 고친 cost_estimate.
 *   exceptParam = 이 제안은 빼고(발송 직전 검사 · 알림의 「이전 소진」).
 */
export function operatorSpendSql(opAlias: string, since: 'month' | 'today', exceptParam?: string): string {
  const start = since === 'month' ? KST_MONTH_START_SQL : KST_TODAY_START_SQL;
  return `COALESCE((SELECT SUM(sp.cost_estimate) FROM operator_proposals sp
         WHERE sp.operator_id = ${opAlias}.id AND COALESCE(sp.auto_sent_at, sp.created_at) >= ${start}
           AND sp.status IN ('approved', 'auto_executed', 'sent', 'sending')${exceptParam ? ` AND sp.id <> ${exceptParam}` : ''}), 0)`;
}

export async function listOperators(companyId: string, scopeUserId?: string | null): Promise<ContinuousOperator[]> {
  // ★ D212+ 5번 (2026-05-23 Harold 명시): budget_spent_month + budget_spent_today 영역 sub-query
  // ★ 2026-07-09 노출 범위: scopeUserId 지정(비관리자)=본인이 만든 자동마케팅만 / null(관리자)=회사 전체.
  const params: any[] = [companyId];
  let ownerFilter = '';
  if (scopeUserId) { params.push(scopeUserId); ownerFilter = `AND o.created_by = $${params.length}::uuid`; }
  const result = await query(
    `SELECT o.*,
       ${operatorSpendSql('o', 'month')} AS budget_spent_month,
       ${operatorSpendSql('o', 'today')} AS budget_spent_today
     FROM continuous_operators o
     WHERE o.company_id = $1::uuid AND o.status != 'archived' ${ownerFilter}
     ORDER BY o.status DESC, o.created_at DESC`,
    params
  );
  return result.rows.map(mapRowToOperator);
}

export async function updateOperator(
  companyId: string,
  operatorId: string,
  patch: {
    name?: string;
    objective?: string;
    schedule?: OperatorSchedule;
    scheduleTime?: string;
    scheduleDayOfWeek?: number | null;
    scheduleDayOfMonth?: number | null;
    scheduleMonth?: number | null;  // ★ 2026-07-05 yearly 전용 대상 월(1~12)
    status?: OperatorStatus;
    // ★ D212+ 5번 (2026-05-23 Harold 명시): 비용 제어 강화 patch
    budgetMonthly?: number | null;
    budgetDaily?: number | null;
    budgetAlertThreshold?: number;
    // ★ 2026-07-12 C-2 죽은 설정 정리 — deliveryPolicy·verificationRequiredDays·optOutMinutes·
    //   spamScoreThreshold·maxSpamRetries patch 제거(소비 로직 0 — DB 컬럼은 보존, 코드 참조만 정리).
    adminPhoneNumbers?: string[];
    backupAdminPhone?: string | null;
    adminAlertChannel?: 'sms' | 'kakao' | 'email';
    autoSendLeadMinutes?: number | null;
    // ★ 2026-07-12 C-4: 타겟 축 — undefined = 유지, null/화이트리스트 밖 = 해제(자유 해석).
    targetHint?: string | null;
    // ★ 2026-08-03 A-7: 세그먼트 계약 — undefined = 유지, null/화이트리스트 밖 = 해제(옛 방식).
    segmentKey?: string | null;
    segmentParams?: Record<string, number> | null;
    // ★ 2026-06-26: 발송 채널 + 관리자 입력 혜택
    channel?: 'sms' | 'lms' | 'mms';
    benefitContent?: string | null;
    // ★ Phase3 C (2026-06-26): 다단계 시퀀스
    sequenceEnabled?: boolean;
    sequenceDelayDays?: number | null;
    sequenceReminderContent?: string | null;
    // ★ 2026-07-02 1단계 B: 발송 시각 모드
    sendTimeMode?: 'fixed' | 'ai_optimal';
    // ★ 2026-07-02 2단계: 문안 스타일 (undefined = 변경 없음, null/화이트리스트 밖 = 해제 → 브랜드 톤 자동)
    copyStyle?: string | null;
    // ★ 2026-07-30 (임은지 접수): MMS 이미지 — undefined = 유지, null/[] = 해제, 배열 = 교체(최대 3)
    mmsImagePaths?: string[] | null;
    // ★ 2026-11-17 C142 — 반복 짝 확인 창에서 누른 지문(400 AUDIENCE_PAIRING 이 준 ackKey 그대로)
    repeatAck?: string | null;
    // ★ 2026-10-07 회신번호 — 검사된 값(checkOperatorCallback) · undefined = 유지
    callback?: { callbackNumber: string | null; useIndividualCallback: boolean };
    // ★ 2026-10-24 꺼진 것을 다시 켜도 되는가(요금제 문을 지난 요청만 true) — 아니면 status 'active' 요청이 와도 꺼진 행은 그대로 둔다(★ Codex 2R)
    allowReactivate?: boolean;
  }
): Promise<ContinuousOperator | null> {
  // ★ 2026-11-06 C109 D6(구조체크 S9 · Codex 1R #2) — 사람이 쓴 리마인드 · 혜택 = 저장 전에 막고 위치 안내
  assertSmsTextSendable([
    { label: '리마인드 문안', text: typeof patch.sequenceReminderContent === 'string' ? patch.sequenceReminderContent : null },
    { label: '혜택', text: typeof patch.benefitContent === 'string' ? patch.benefitContent : null },
  ]);
  // ★ 2026-07-12 C-1: 야간 광고 발송 제한 — 발송 희망 시각 변경도 발송 가능 창 안만 허용.
  if (patch.scheduleTime) {
    const timeGate = validateScheduleTimeSendable(patch.scheduleTime, SEND_HOURS.start, SEND_HOURS.end);
    if (!timeGate.ok) throw new Error(timeGate.reason);
  }
  // schedule/scheduleTime/요일/날짜/준비시간 변경 시 next_run_at 재계산 (생성 = 발송 희망 시각 − lead)
  let nextRunAt: Date | null = null;
  let nextDow: number | null = null;
  let nextDom: number | null = null;
  let nextMonth: number | null = null;
  if (patch.schedule || patch.scheduleTime || patch.scheduleDayOfWeek !== undefined || patch.scheduleDayOfMonth !== undefined || patch.scheduleMonth !== undefined || patch.autoSendLeadMinutes !== undefined) {
    const current = await query(
      `SELECT schedule, schedule_time, schedule_day_of_week, schedule_day_of_month, schedule_month, auto_send_lead_minutes FROM continuous_operators WHERE id = $1::uuid AND company_id = $2::uuid`,
      [operatorId, companyId]
    );
    if (current.rows.length === 0) return null;
    const sched = (patch.schedule || current.rows[0].schedule) as OperatorSchedule;
    const time = patch.scheduleTime || current.rows[0].schedule_time;
    nextDow = sched === 'weekly' ? (patch.scheduleDayOfWeek !== undefined ? patch.scheduleDayOfWeek : current.rows[0].schedule_day_of_week) : null;
    nextDom = (sched === 'monthly' || sched === 'yearly') ? (patch.scheduleDayOfMonth !== undefined ? patch.scheduleDayOfMonth : current.rows[0].schedule_day_of_month) : null;
    // ★ 2026-07-05 yearly: 대상 월 — patch 우선, 없으면 기존 값
    nextMonth = sched === 'yearly' ? (patch.scheduleMonth !== undefined ? patch.scheduleMonth : current.rows[0].schedule_month) : null;
    const lead = resolveAutoSendLeadMinutes(
      patch.autoSendLeadMinutes !== undefined ? patch.autoSendLeadMinutes : current.rows[0].auto_send_lead_minutes,
    );
    nextRunAt = computeNextGenerationRun(sched, time, nextDow, nextDom, nextMonth, lead).nextRunAt;
  }

  // ★ 2026-07-12 Codex 정정: 부분 patch가 예산·백업 담당자를 NULL로 덮던 함정 봉합 —
  //   직접 대입 3컬럼(budget_monthly·budget_daily·backup_admin_phone)은 undefined = 현재값 유지, null = 명시 해제(무제한/제거).
  // ★ 2026-10-25 원장 #25 — 「유지」는 UPDATE 안에서 지금 값을 읽는다(유지 표식 '__keep__' · MMS 칸과 같은 꼴).
  //   옛: 잠금 없이 미리 읽어 되써서, 동시 편집 둘이면 앞 편집 값을 옛 값으로 되돌렸다.
  // ★ 2026-07-30 (임은지 접수·Codex 2R·3R 정정): MMS 이미지 — 본 UPDATE 단문에 포함(부분 커밋 0) + "유지" 판정도
  //   SQL CASE로 같은 시점에(선조회 되쓰기 금지 — 0710 read-modify-write 교훈). undefined = 유지, null/[] = 해제(NULL), 배열 = 교체(최대 3).
  const mmsImagesProvided = patch.mmsImagePaths !== undefined;
  const nextMmsImages = (() => {
    if (!mmsImagesProvided) return null;
    const cleaned = Array.isArray(patch.mmsImagePaths)
      ? patch.mmsImagePaths.filter((p) => typeof p === 'string' && p.trim()).slice(0, 3)
      : [];
    return cleaned.length > 0 ? cleaned : null;
  })();

  // ★ 2026-07-12 C-2: 죽은 설정 SET 제거(delivery_policy·verification_required_days·opt_out_minutes·
  //   spam_score_threshold·max_spam_retries) — 소비 로직 0. DB 컬럼은 보존, 이 UPDATE만 참조 정리.
  // ⛔ 3R 정정: 계약을 본 UPDATE 안에 넣는다. 종전엔 일반 필드를 먼저 커밋하고 계약을 별도 UPDATE했는데,
  //   계약 저장이 실패하면 이름·목표·스케줄만 바뀐 채 대상 계약은 옛것으로 남아(부분 커밋) 다음 회차가
  //   바뀐 목표와 어긋난 대상에 나갈 수 있었다. createOperator와 같은 형태 — 원자성은 DB 한 문장이 보장한다.
  const segTouched = patch.segmentKey !== undefined;
  const segRaw = typeof patch.segmentKey === 'string' ? patch.segmentKey.trim() : '';
  const segSetKey = segRaw ? normalizeSegmentKey(segRaw) : null;
  if (segRaw && !segSetKey) throw new UserFacingError(400, 'SEGMENT_UNKNOWN', '알 수 없는 발송 대상이에요. 화면을 새로 고친 뒤 대상을 다시 골라 주세요.');
  const segSetParams = segSetKey ? normalizeSegmentParams(segSetKey, patch.segmentParams) : null;

  // ⛔ 4R 정정: 대상 모드는 하나여야 한다. 종전엔 target_hint가 본 UPDATE 밖 별도 문이라 부분 커밋됐고,
  //   계약을 골라도 옛 힌트가 남아 공존했다(화면엔 계약만 보이는데 다음 회차는 힌트대로 해석). 계약을 해제하면
  //   프런트가 그 힌트를 다시 보내 되살아나기까지 했다. 한 문장에서 상호배타로 확정한다 —
  //   계약을 설정하면 힌트는 무조건 해제, 계약을 안 건드리면 힌트 패치만 반영.
  const hintTouched = patch.targetHint !== undefined;
  const hintValue = hintTouched ? normalizeTargetHint(patch.targetHint) : null;
  // ⛔ 5R 정정: target_hint 대입은 정확히 한 번이어야 한다. 4R에서 계약 절의 CASE와 힌트 SET이 함께 나가
  //   같은 컬럼 이중 대입으로 저장이 전부 실패했다(현 UI는 계약과 힌트를 늘 함께 보낸다).
  //   최종 대상 모드를 먼저 정하고, 그 결정에서 대입을 하나만 만든다.
  //   계약 설정 = 힌트 강제 해제 / 힌트 설정 = 계약 해제 / 계약 해제만 = 힌트 불변.
  // ⛔ 7R 정정: 두 값이 함께 오면 4R 로직이 서로를 지워 **둘 다 사라졌다**(구버전 클라이언트가 보내면 조용히
  //   자유 해석으로 되돌아간다). 계약 우선으로 원자 적용한다 — 계약이 있으면 계약이 이기고 힌트는 해제.
  const segFinalKey = segSetKey;
  const segFinalParams = segFinalKey ? segSetParams : null;
  const hintAssign: 'none' | 'null' | 'param' =
    segFinalKey ? 'null'          // 계약이 이긴다 — 힌트는 해제
    : hintTouched ? 'param'       // 계약이 없을 때만 힌트 패치를 반영(해제 요청 포함)
    : 'none';
  const withHintParam = hintAssign === 'param';
  // 힌트를 세우는 요청이면 계약도 같은 문장에서 해제한다 — 두 축이 공존할 수 없게.
  const withSegmentSet = segTouched || !!hintValue;
  // ⛔ 5R 정정: 수정으로 계약을 세울 때도 근거 판정을 거친다(등록과 같은 우회를 막는다).
  // ⛔ 2026-08-04(R1): 등록과 같은 이유로 컴파일이 아니라 근거 판정만.
  if (segFinalKey) {
    await assertSegmentUsable(companyId, segFinalKey);
  }
  const runUpdate = (withSegment: boolean, run: TxRun) => run(
    `UPDATE continuous_operators SET
      name = COALESCE($3, name),
      objective = COALESCE($4, objective),
      schedule = COALESCE($5, schedule),
      schedule_time = COALESCE($6, schedule_time),
      ${patch.allowReactivate
        ? 'status = COALESCE($7, status),'
        // 판정(isOperatorReactivation)과 저장 사이에 정지가 끼어도 이 한 문장이 다시 켜지 않는다 — 정지가 이긴다
        : "status = CASE WHEN status <> 'active' AND $7::text = 'active' THEN status ELSE COALESCE($7::text, status) END,"}
      next_run_at = COALESCE($8, next_run_at),
      budget_monthly = CASE WHEN $9::text = '__keep__' THEN budget_monthly ELSE $9::text::numeric END,
      budget_daily = CASE WHEN $10::text = '__keep__' THEN budget_daily ELSE $10::text::numeric END,
      budget_alert_threshold = COALESCE($11, budget_alert_threshold),
      admin_phone_numbers = COALESCE($12, admin_phone_numbers),
      backup_admin_phone = CASE WHEN $13::text = '__keep__' THEN backup_admin_phone ELSE $13::text END,
      admin_alert_channel = COALESCE($14, admin_alert_channel),
      auto_send_lead_minutes = COALESCE($15, auto_send_lead_minutes),
      schedule_day_of_week = COALESCE($16, schedule_day_of_week),
      schedule_day_of_month = COALESCE($17, schedule_day_of_month),
      channel = COALESCE($18, channel),
      benefit_content = CASE WHEN $19::text = '__keep__' THEN benefit_content ELSE NULLIF($19::text, '') END,
      sequence_enabled = COALESCE($20, sequence_enabled),
      sequence_delay_days = COALESCE($21, sequence_delay_days),
      sequence_reminder_content = CASE WHEN $22::text = '__keep__' THEN sequence_reminder_content ELSE NULLIF($22::text, '') END,
      send_time_mode = COALESCE($23, send_time_mode),
      copy_style = CASE WHEN $24::text = '__keep__' THEN copy_style ELSE NULLIF($24::text, '') END,
      schedule_month = COALESCE($25, schedule_month),
      mms_image_paths = CASE WHEN $26::boolean THEN $27::text[] ELSE mms_image_paths END,
      ${withSegment ? 'segment_key = $28, segment_params = $29::jsonb,' : ''}
      ${hintAssign === 'null' ? 'target_hint = NULL,' : ''}
      ${withHintParam ? `target_hint = $${withSegment ? 30 : 28},` : ''}
      ${patch.callback ? `callback_number = $${28 + (withSegment ? 2 : 0) + (withHintParam ? 1 : 0)}, use_individual_callback = $${29 + (withSegment ? 2 : 0) + (withHintParam ? 1 : 0)},` : ''}
      updated_at = NOW()
     WHERE id = $1::uuid AND company_id = $2::uuid
     RETURNING *`,
    [
      operatorId, companyId,
      patch.name ?? null,
      patch.objective ?? null,
      patch.schedule ?? null,
      patch.scheduleTime ?? null,
      patch.status ?? null,
      nextRunAt,
      patch.budgetMonthly === undefined ? '__keep__' : patch.budgetMonthly === null ? null : String(patch.budgetMonthly),
      patch.budgetDaily === undefined ? '__keep__' : patch.budgetDaily === null ? null : String(patch.budgetDaily),
      patch.budgetAlertThreshold ?? null,
      patch.adminPhoneNumbers ?? null,
      patch.backupAdminPhone === undefined ? '__keep__' : patch.backupAdminPhone,
      patch.adminAlertChannel ?? null,
      patch.autoSendLeadMinutes ?? null,
      nextDow,
      nextDom,
      patch.channel ?? null,
      // ★ 2026-09-26 한줄로 V2 R1-25 — 안 보냄(undefined)만 유지 · 빈 값은 해제(옛: ''→null→COALESCE로 옛 혜택이 남아 계속 발송).
      //   비면 발송 쪽이 안전하게 멈춘다([혜택…] 자리 잔존 = 발송 출구 가드). copy_style과 같은 유지 표식.
      patch.benefitContent === undefined ? '__keep__' : (typeof patch.benefitContent === 'string' ? patch.benefitContent.trim() : ''),
      // ★ 2026-08-04 되살림 — 코호트 확보(발송결과)로 보류 해제. 켜기·끄기 모두 받는다.
      patch.sequenceEnabled ?? null,
      typeof patch.sequenceDelayDays === 'number' && patch.sequenceDelayDays > 0 ? Math.min(30, Math.floor(patch.sequenceDelayDays)) : null,
      // 2R(#13): 수정 경로도 저장 시 EUC-KR 안전화(등록과 같은 문).
      // ★ 2026-09-26 R1-25 — 리마인더 문안도 같은 규칙(비면 리마인드를 예약하지 않고 관리자에게 알린다).
      patch.sequenceReminderContent === undefined ? '__keep__'
        : ((typeof patch.sequenceReminderContent === 'string' && patch.sequenceReminderContent.trim())
          ? stripIncompatibleEmojis(patch.sequenceReminderContent).trim().slice(0, 2000) : ''),
      patch.sendTimeMode !== undefined ? normalizeSendTimeMode(patch.sendTimeMode) : null,
      // copy_style: undefined = 유지('__keep__'), 그 외 = 정규화 값 or ''(해제 → SQL NULLIF로 null)
      patch.copyStyle === undefined ? '__keep__' : (normalizeCopyStyle(patch.copyStyle) ?? ''),
      nextMonth,
      mmsImagesProvided,
      nextMmsImages,
      ...(withSegment ? [segFinalKey, segFinalParams ? JSON.stringify(segFinalParams) : null] : []),
      ...(withHintParam ? [hintValue] : []),
      // ★ 2026-10-07 회신번호 — 같은 UPDATE 한 문장(Codex 1R high: 따로 저장하면 수정 실패 때 회신번호만 바뀐다) · 값은 라우트가 checkOperatorCallback 으로 검사한 것
      ...(patch.callback ? [patch.callback.callbackNumber, patch.callback.useIndividualCallback] : []),
    ]
  );

  // ⛔ 8R 정정 + 재검토: 42703 눈감기 폴백은 없앴다(부분 스키마에서 계약이 남은 채 힌트만 기록됐다).
  //   대신 스키마를 실제로 보고 가른다 — 준비됐으면 쓰고, 아직이면 계약을 **세우는** 요청만 막는다.
  //   폴백을 통째로 지우면 배포~DDL 구간에 일반 수정까지 전부 막혀 기능이 멈춘다(그건 처방이 아니라 사고다).
  const segColumnsReady = withSegmentSet ? await hasSegmentColumns() : false;
  if (segFinalKey && !segColumnsReady) {
    throw new Error('DB 마이그레이션 필요: continuous_operators segment column does not exist');
  }
  // ★ 2026-10-24 짝(같은 고객 반복) — 편집도 등록과 같은 마지막 문 · 판정과 저장 = 한 트랜잭션 · 행 잠금(Codex 1R · 2R)
  //   주기나 대상을 건드리는 저장만 트랜잭션으로 연다(상태만 바꾸는 정지 링크 · 이름 편집은 종전 한 문장 그대로).
  //   ★ 2026-11-17 C142 — 기준 숫자도 최종 짝에 · 요청 동의(repeatAck = 400 이 준 지문)가 있으면 그 짝에만 · 통과한 반복 짝의 지문을 같은 트랜잭션에서 승인 기록에 남긴다(아니면 지움)
  const result = patch.schedule || withSegmentSet
    ? await withTransaction(async (run) => {
      const checked = await lockAndCheckPairing(run, companyId, operatorId, {
        schedule: patch.schedule,
        segmentKey: withSegmentSet ? segFinalKey : undefined,
        segmentParams: withSegmentSet ? segFinalParams : undefined,
      }, 'changed', null, patch.repeatAck ?? null);
      if (!checked) return null;
      const saved = await runUpdate(withSegmentSet && segColumnsReady, run);
      if (saved.rows.length > 0 && checked.metaColumn) await writeRepeatAck(run, operatorId, checked.repeatAck);
      return saved;
    })
    : await runUpdate(false, query);
  if (!result || result.rows.length === 0) return null;
  const updated = mapRowToOperator(result.rows[0]);

  // ★ 2026-08-04(Codex M7): 리마인드를 끄면 아직 안 나간 예약분도 함께 멈춘다 — 설정 OFF가 미래 발송에
  //   즉시 반영돼야 한다("껐는데 나갔다"는 과다 발송 클레임이다). 이미 나간 것·발송 진행 중(sending)은 그대로.
  //   2R(#10): 실패를 삼키지 않는다 — 1회 재시도 후에도 실패면 담당자 통지(예약이 살아 있을 수 있다는 사실).
  if (patch.sequenceEnabled === false) {
    const cancelSql = `UPDATE operator_proposals SET status = 'admin_stopped', scheduled_send_at = NULL, reviewed_at = NOW(),
          auto_execute_reason = '리마인드 사용 해제로 예약 취소'
        WHERE operator_id = $1::uuid AND company_id = $2::uuid
          AND status IN ('scheduled', 'admin_review', 'pending')
          AND COALESCE((proposal_json -> 'meta' ->> 'is_reminder')::boolean, false) = true`;
    let cancelOk = false;
    for (let attempt = 0; attempt < 2 && !cancelOk; attempt++) {
      try { await query(cancelSql, [operatorId, companyId]); cancelOk = true; }
      catch (e: any) { console.warn(`[ContinuousOperator] 리마인드 예약 취소 ${attempt + 1}차 실패:`, e?.message); }
    }
    if (!cancelOk) {
      await notifyOperatorAdmins(
        {
          adminPhoneNumbers: updated.adminPhoneNumbers || [], backupAdminPhone: updated.backupAdminPhone || null,
          companyId, createdBy: updated.createdBy || null,
        },
        '[AI 자동마케팅] 확인 필요',
        `'${updated.name || ''}' 리마인드를 껐지만 기존 예약 취소가 실패했습니다. 자동마케팅 화면에서 예약 발송을 확인해 주세요.`,
      ).catch((e: any) => console.warn('[ContinuousOperator] 취소 실패 통지 경고:', e?.message));
    }
  }

  // ★ 2026-07-12 C-1: 일시 중지·보관 전환 시 예약된 자율 발송(scheduled) 동반 취소 — "중지했는데 발송" 차단.
  // ★ 2026-10-24 결함 8 — 승인 대기 · 검토 제안도 함께 닫는다(옛: 예약만 닫아 멈춘 자동 마케팅의 대기 제안을 [승인]하면 나갔다).
  if (patch.status === 'paused' || patch.status === 'archived') {
    await closeOpenProposalsOrNotify({
      id: operatorId, name: updated.name || '', adminPhoneNumbers: updated.adminPhoneNumbers || [],
      backupAdminPhone: updated.backupAdminPhone || null, companyId, createdBy: updated.createdBy || null,
    }, '자동마케팅 중지로 열린 제안 닫음');
  }
  // ★ 2026-10-24 Q6 — 혜택 · 회신번호를 고치면 열린 제안의 지금 문안을 시스템이 다시 검사한다(통과 지문 = 발송 관문)
  if (patch.benefitContent !== undefined || patch.callback !== undefined) {
    void recheckOpenProposals(operatorId, companyId).catch((e: any) => console.warn('[ContinuousOperator] 재검사 시작 경고:', e?.message));
  }
  return updated;
}

/**
 * ★ 2026-10-24 결함 8 — 중지 · 보관 = 열린 제안 전부 닫기(예약 · 승인 대기 · 검토 · 리마인드 포함). 옛 cancelScheduledProposalsForOperator 는 예약만 닫았다.
 *   승인 선점(approveProposal)에도 「운영자 보관 아님」을 함께 건다(닫기와 승인이 엇갈려도 보관된 운영자의 제안은 나가지 않는다).
 */
export async function closeOpenProposals(operatorId: string, reason: string): Promise<number> {
  const r = await query(
    `UPDATE operator_proposals SET status = 'admin_stopped', scheduled_send_at = NULL, auto_execute_reason = $2, reviewed_at = NOW()
      WHERE operator_id = $1::uuid AND status IN ('scheduled', 'pending', 'admin_review') RETURNING id`,
    [operatorId, reason],
  );
  return r.rows.length;
}

/**
 * ★ 2026-10-25 원장 #23 — 중지 · 보관 때 열린 제안 닫기 = 1회 재시도 · 그래도 실패면 담당자 통지 + 운영 경보
 *   (같은 파일 리마인드 예약 취소와 같은 꼴 · 옛: 로그만 남기고 성공 응답 → 멈춘 자동마케팅의 승인 대기 제안이 남았다).
 */
async function closeOpenProposalsOrNotify(
  op: { id: string; name: string; adminPhoneNumbers: string[]; backupAdminPhone: string | null; companyId: string; createdBy?: string | null },
  reason: string,
): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { await closeOpenProposals(op.id, reason); return; }
    catch (e: any) { console.warn(`[ContinuousOperator] 열린 제안 닫기 ${attempt + 1}차 실패:`, e?.message); }
  }
  await notifyOperatorAdmins(op, '[AI 자동마케팅] 확인 필요',
    `'${op.name}' 자동마케팅을 멈췄지만 남은 제안(예약 · 승인 대기)을 닫지 못했어요. 자동마케팅 화면에서 남은 제안을 확인해 주세요.`)
    .catch((e: any) => console.warn('[ContinuousOperator] 제안 닫기 실패 통지 경고:', e?.message));
  void sendSystemAlert({
    companyId: op.companyId,
    dedupKey: `operator-close-proposals:${op.id}`,
    message: `자동마케팅 '${op.name}'(${op.id}) 중지 · 보관 뒤 열린 제안 닫기 실패 — 남은 예약 · 승인 대기 제안 확인 필요`,
  });
}

export async function archiveOperator(companyId: string, operatorId: string): Promise<boolean> {
  const result = await query(
    `UPDATE continuous_operators SET status = 'archived', updated_at = NOW()
     WHERE id = $1::uuid AND company_id = $2::uuid
     RETURNING id, name, admin_phone_numbers, backup_admin_phone, created_by`,
    [operatorId, companyId]
  );
  if (result.rows.length === 0) return false;
  // ★ 2026-07-12 C-1 · ★ 1024 결함 8: 보관(중지) 시 열린 제안 전부 닫기 — "중지했는데 발송" 차단 · ★ 1025 #23 실패 = 재시도 + 통지
  const row = result.rows[0];
  await closeOpenProposalsOrNotify({
    id: operatorId, name: String(row.name || ''), adminPhoneNumbers: Array.isArray(row.admin_phone_numbers) ? row.admin_phone_numbers : [],
    backupAdminPhone: row.backup_admin_phone || null, companyId, createdBy: row.created_by || null,
  }, '자동마케팅 중지(보관)로 열린 제안 닫음');
  return true;
}

// ════════════════════════════════════════════════════════════════════
// 제안서 — 매일 worker가 생성
// ════════════════════════════════════════════════════════════════════

interface CompanyContextRow {
  company_name: string;
  industry_text: string | null;
  brand_name: string | null;
  brand_slogan: string | null;
  brand_description: string | null;
  brand_tone: string | null;
  customer_schema: any;
  reject_number: string | null;
  // ★ 2026-07-02 1단계: 회사별 메시지 단가 — 예상 비용을 실제 회사 단가로 계산 (미설정 시 getCompanyCosts가 기본 단가 폴백)
  cost_per_sms: string | number | null;
  cost_per_lms: string | number | null;
  cost_per_mms: string | number | null;
  cost_per_kakao: string | number | null;
  cdp_auto_execute_enabled: boolean;
  cdp_auto_execute_max_recipients: number;
  cdp_auto_execute_max_cost_krw: number;
  // ★ D210+ Phase 3 B-1 (2026-05-23 Harold 명시): 회사별 risk 임계값 영역 (default 'low' — 옛 hardcoded 정합)
  cdp_auto_execute_max_risk: 'low' | 'medium' | 'high';
  plan_code: string;
  // ★ 2026-07-28: 상위 등급 전용 자격(자율 발송). plans.advanced_access_enabled가 진실의 원천이고,
  //   컬럼 신설 전에는 옛 하드코딩 규칙(ENTERPRISE|BUSINESS)으로 폴백한다.
  advanced_access_enabled: boolean;
}

/** ★ 2026-09-26 R1-24 — 회차 건너뜀 알림을 보낸 (운영자, 희망 시각). 같은 회차 반복 알림 방지(프로세스 안) */
const missedRoundNoticed = new Set<string>();

// ============================================================
// ★ 2026-10-05 자동 마케팅 미리보기(설계서 docs/2026-10-05-automarketing-preview-design.md §2-1)
//   회차 생성(generateProposalForOperator)과 미리보기가 **같은 함수**로 회사 문맥을 읽고 오케스트레이터 문맥을 만든다.
//   그래야 미리보기에서 본 제안 = 첫 회차가 된다(두 곳에 사본을 두면 언젠가 갈라진다). 원본 코드를 그대로 옮겼다(동작 동일).
// ============================================================
export interface OperatorCompanyContext {
  ctx: CompanyContextRow;
  companyInfo: any;
  customerStats: any;
}

/** ★ 2026-12-16 C190 scope = 자동 마케팅 주인(continuous_operators.created_by · 미리보기 = 만드는 계정) · 브랜드명 = 그 계정 범위 */
export async function loadOperatorCompanyContext(scope: BrandScope): Promise<OperatorCompanyContext | null> {
  const { companyId } = scope;
  // 2. 회사 컨텍스트 + 자동 실행 옵션 조회
  const ctxRes = await query(
    `SELECT c.company_name, c.brand_slogan,
            c.brand_description, c.brand_tone, c.customer_schema,
            ${opt080CompanySql('c')} AS reject_number,
            c.cost_per_sms, c.cost_per_lms, c.cost_per_mms, c.cost_per_kakao, c.unit_price_basis,
            COALESCE(c.cdp_auto_execute_enabled, false) AS cdp_auto_execute_enabled,
            COALESCE(c.cdp_auto_execute_max_recipients, 1000) AS cdp_auto_execute_max_recipients,
            COALESCE(c.cdp_auto_execute_max_cost_krw, 50000) AS cdp_auto_execute_max_cost_krw,
            COALESCE(c.cdp_auto_execute_max_risk, 'low') AS cdp_auto_execute_max_risk,
            COALESCE(p.plan_code, 'FREE') AS plan_code,
            -- ★ 2026-07-28 자율 발송 자격을 plans 플래그로. ALTER 전에는 옛 규칙으로 폴백(to_jsonb는 없는 키를 NULL로 준다).
            COALESCE(
              (to_jsonb(p) ->> 'advanced_access_enabled')::boolean,
              p.plan_code IN ('ENTERPRISE', 'BUSINESS'),
              false
            ) AS advanced_access_enabled
     FROM companies c
     LEFT JOIN plans p ON c.plan_id = p.id
     WHERE c.id = $1::uuid`,
    [companyId]
  );
  if (ctxRes.rows.length === 0) return null;
  const ctx = (await withScopedBrandName(ctxRes.rows[0], scope)) as CompanyContextRow;

  // 3. 고객 통계 조회
  const statsConsent = consentJoinSql(await resolveConsentScope(companyId, null), '', 'customers.id');   // ★ 2026-10-02 수신동의 읽기 = CT
  const statsRes = await query(
    `SELECT
       COUNT(*) AS total,
       COUNT(*) FILTER (WHERE ${statsConsent.isTrue}) AS sms_opt_in_count,
       AVG(purchase_count) AS avg_purchase_count,
       AVG(total_purchase_amount) AS avg_total_spent
     FROM customers${statsConsent.join}
     WHERE company_id = $1::uuid AND is_active = true`,
    [companyId]
  );
  const customerStats = statsRes.rows[0];

  // 오케스트레이터에 넘길 회사 정보
  const companyInfo: any = {
    company_name: ctx.company_name,
    industry_text: ctx.industry_text,
    brand_name: ctx.brand_name,
    brand_slogan: ctx.brand_slogan,
    brand_description: ctx.brand_description,
    brand_tone: ctx.brand_tone,
    customer_schema: ctx.customer_schema,
    reject_number: ctx.reject_number,
    // ★ 2026-07-02 1단계: 회사별 단가 반영 — 빈 객체 전달로 항상 기본 단가만 쓰이던 것을 교정.
    //   raw cost_per_*도 함께 전달해 orchestrate 내부 getCompanyCosts(ctx.companyInfo)가 회사 단가를 해석하게 한다.
    cost_per_sms: ctx.cost_per_sms,
    cost_per_lms: ctx.cost_per_lms,
    cost_per_mms: ctx.cost_per_mms,
    cost_per_kakao: ctx.cost_per_kakao,
    ...getCompanyCosts(ctx as any),
  };

  return { ctx, companyInfo, customerStats };
}

/** 오케스트레이터 문맥에 쓰는 오퍼레이터 값(등록 전 미리보기는 id = null — 상태 축은 id 를 쓰지 않는다 · 변화 축은 미리보기를 하지 않는다) */
export type OperatorOrchestrateInput = Pick<ContinuousOperator, 'companyId' | 'objective' | 'copyStyle' | 'channel' | 'benefitContent' | 'targetHint' | 'segmentKey' | 'segmentParams'> & {
  voiceForm?: VoiceFormDecision | null;
  id: string | null;
  createdBy: string | null;
  /** ★ 2026-10-05 칸 조건 계약 · 주기(회차 기간) · 회차 기준 시각 */
  audienceConditions?: AudienceCondition[] | null;
  schedule?: string | null;
  anchorAt?: Date | null;
};

export function buildOperatorOrchestrateContext(op: OperatorOrchestrateInput, loaded: OperatorCompanyContext): AgentContext {
  return {
    companyId: op.companyId,
    userId: op.createdBy,
    // ★ 2026-10-24 날짜를 가리키는 말은 회차마다 지나간 날짜가 된다 — 생성 입력에서만 뺀다(원문 = 운영자 목표 그대로 · 설계서 §1-1)
    objective: objectiveForRounds(op.objective, op.schedule),
    companyInfo: loaded.companyInfo,
    customerStats: loaded.customerStats,
    // ★ 계절 문안 주입 — objective는 불변, 그 달 시즌을 메시지 톤·소재로만(§6-8).
    //   2026-07-02 2단계: 관리자 선택 문안 스타일 지시를 같은 힌트 채널로 함께 주입(미선택 = 계절만).
    seasonHint: [
      buildSeasonPromptBlock(getSeasonContext(op.anchorAt || new Date()).month, loaded.ctx.industry_text),
      buildCopyStylePromptBlock(op.copyStyle),
    ].filter(Boolean).join('\n'),
    // ★ 2026-06-26: 폼에서 고정한 채널(#1) + 관리자 입력 혜택(#4) 주입 → 제안·테스트·발송 일관
    voiceForm: op.voiceForm ?? null,
    forcedChannel: op.channel,
    benefitContent: op.benefitContent,
    // ★ 2026-07-02 (Harold 명시): 자동마케팅 = 마케팅 = 무조건 광고 — (광고)+무료거부 080 자동 합성 전제.
    forcedIsAd: true,
    // ★ 2026-07-07: 타겟 축 고정(마케팅 캘린더 완비) — 발송 당일 타겟 해석이 등록 때 고른 축에 앵커.
    targetHint: op.targetHint,
    // ★ 2026-08-03 A-7: 계약이 있으면 대상 조건은 계약이 만든다 — 타겟 AI 해석 결과를 쓰지 않는다(결정성).
    segmentKey: op.segmentKey,
    segmentParams: op.segmentParams,
    // ★ 2026-08-04: 변화 축이 비교할 지난 회차 스냅샷의 주인. 상태 축은 이 값을 쓰지 않는다.
    operatorId: op.id,
    // ⛔ 1R 정정: 자동마케팅 회차임을 명시. 이 플래그가 있어야 발송 게이트가 붙은 대상 수를 쓴다.
    audienceScope: 'operator',
    // ★ 2026-10-05 신뢰 설계 — 칸 조건 계약은 고정 조건이다(대상 AI 조건을 쓰지 않는다) · 회차 기간 · 기준 시각
    audienceFilters: op.audienceConditions && op.audienceConditions.length > 0 ? conditionsToFilters(op.audienceConditions) : null,
    audienceCriteria: op.audienceConditions && op.audienceConditions.length > 0 ? describeConditions(op.audienceConditions) : null,
    period: schedulePeriod(op.schedule),
    anchorAt: op.anchorAt ?? null,
    // ★ 2026-10-05 핵심 혜택 = 사용자 글자만 근거(Q19 · 허브와 같은 엔진) — 회사 메모리 · 계절 블록이 혜택 근거가 되지 않는다(B-1005-1 ①)
    lineFacts: { benefit: op.benefitContent || null },
    // ★ 2026-10-24 혜택 근거 = 사람 칸 하나(회의론자 §9-15) — AI 가 쓴 목표(오늘의 추천 · 캘린더)의 숫자 · 낱말은 근거가 아니다.
    //   한 줄 입구는 사람이 쓴 혜택을 이 칸으로 옮긴다(automarketing-preview 질문 ④ · 미리 채움).
    benefitLicense: buildLineEventText('', { benefit: op.benefitContent || null }),
  };
}

/** 등록 채널 정규화(등록 · 미리보기 공용 · 밖이면 lms) */
export function normalizeOperatorChannel(raw: unknown): 'sms' | 'lms' | 'mms' {
  const c = typeof raw === 'string' ? raw.toLowerCase() : '';
  return c === 'sms' || c === 'lms' || c === 'mms' ? c : 'lms';
}

/** 관리자 입력 혜택 정규화(등록 · 미리보기 공용 · 빈 글 = null) */
export function normalizeOperatorBenefit(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

/**
 * 등록 입력 → 오케스트레이터 문맥 값(★ 2026-10-05 미리보기). createOperator 가 저장하는 값과 같은 정규화를 같은 함수로 탄다 —
 *   저장 뒤 mapRowToOperator 로 읽힌 값과 같다(축 · 옛 힌트 상호배타 포함). 그래서 미리보기 = 첫 회차.
 */
export function operatorContextFields(input: CreateOperatorInput): Omit<OperatorOrchestrateInput, 'id'> {
  const { segKey, segParams } = normalizeOperatorSegment(input);
  return {
    companyId: input.companyId,
    createdBy: input.createdBy,
    objective: input.objective.trim(),
    copyStyle: normalizeCopyStyle(input.copyStyle),
    channel: normalizeOperatorChannel(input.channel),
    benefitContent: normalizeOperatorBenefit(input.benefitContent),
    voiceForm: readVoiceFormDecision(input.voiceForm),
    targetHint: segKey ? null : normalizeTargetHint(input.targetHint),
    segmentKey: segKey,
    segmentParams: segParams,
    audienceConditions: !segKey && Array.isArray(input.audienceConditions) && input.audienceConditions.length > 0 ? input.audienceConditions : null,
    schedule: input.schedule || 'daily',
  };
}

/**
 * 회차 생성이 제안을 돌려주지 않았을 때 그 사유(★ 2026-10-05 run-now 라우트에서 그대로 옮김 · run-now · 미리보기 시작 공용).
 *   반환값 null 은 사유를 담지 않는다 — 저장 상태(예약 · 기준선)로 판정한다.
 */
export async function explainEmptyRound(operatorId: string, companyId: string): Promise<string> {
  // ★ 2026-08-05(Codex 1R): 예약 확인이 **기준선 안내보다 먼저**다. 변화 축은 첫 회차 뒤 기준선이 계속
  //   존재하므로, 순서가 반대면 이미 예약된 회차가 있어도 "비교 기준을 잡았습니다"가 나가 담당자가
  //   실제 예약을 못 본다. 생성 skip(shouldSkipProposalGeneration)과 동시 실행 차단이 이 안내로 모인다.
  //   ⛔ 조용한 0건 금지(자동마케팅 §2 불변 원칙 3) — "0건 매칭"과 "이미 예약됨"은 다른 사실이다.
  try {
    const openRes = await query(
      `SELECT 1 FROM operator_proposals
        WHERE operator_id = $1::uuid AND company_id = $2::uuid AND status = 'scheduled'
          AND COALESCE(proposal_json->'meta'->>'is_reminder', 'false') <> 'true'
        LIMIT 1`,
      [operatorId, companyId],
    );
    if (openRes.rows.length > 0) {
      return '이미 이번 회차 발송이 예약되어 있습니다. 예약을 취소하거나 발송이 끝난 뒤 다시 실행해 주세요.';
    }
  } catch { /* 안내 실패 = 아래 판정으로 */ }
  // ★ 2026-08-04: 변화 축 첫 회차는 실패가 아니라 기준을 잡은 정상 동작 — 일반 0건과 섞으면 고장으로 읽힌다.
  try {
    // 2R(#12): 회사 결합 — 소유 검증은 위에서 끝났지만 조회 축은 항상 테넌트 경계를 함께 진다.
    const opRow = await query(
      `SELECT segment_key FROM continuous_operators WHERE id = $1::uuid AND company_id = $2::uuid`,
      [operatorId, companyId],
    );
    const segKey = String(opRow.rows[0]?.segment_key || '');
    if (segKey && segmentNeedsCycleBaseline(normalizeSegmentKey(segKey)) && (await hasCycleBaseline(operatorId, companyId))) {
      return '비교 기준을 잡았습니다. 지난번과 달라진 고객이 생기면 다음 회차부터 대상으로 잡힙니다.';
    }
  } catch { /* 안내 실패 = 일반 메시지로 */ }
  return '0건 매칭 또는 생성 실패. 제안서가 생성되지 않았습니다.';
}

/**
 * 이 오퍼레이터의 열린 회차(승인 대기 · 검토 · 예약 · 리마인드 제외) 최신 1건(★ 2026-10-05 미리보기 시작).
 *   회차 생성은 제안 INSERT 뒤 후속 단계에서 던질 수 있다 — 반환값 대신 저장 상태로 「저장됐는가」를 판정한다.
 */
export async function findOpenProposalForOperator(operatorId: string, companyId: string): Promise<OperatorProposal | null> {
  const r = await query(
    `SELECT * FROM operator_proposals
      WHERE operator_id = $1::uuid AND company_id = $2::uuid AND status IN ('pending', 'admin_review', 'scheduled')
        AND COALESCE(proposal_json->'meta'->>'is_reminder', 'false') <> 'true'
      ORDER BY created_at DESC LIMIT 1`,
    [operatorId, companyId],
  );
  return r.rows[0] ? mapRowToProposal(r.rows[0]) : null;
}

/**
 * 회차 1건 생성. `opts.precomputed` = 미리보기에서 이미 만든 오케스트레이터 결과(★ 2026-10-05 · 설계서 §2-5) —
 *   오케스트레이터 호출만 건너뛰고 그 뒤 판정(0명 · 자율 자격 · 예약 중복 · 스팸 · 통지 · 통계)은 그대로 탄다.
 */
export async function generateProposalForOperator(operatorId: string, opts?: { precomputed?: any; variantIndex?: number | null; manual?: boolean }): Promise<OperatorProposal | null> {
  // ★ 2026-11-02 엔진 재설계 E2-3(설계 1R D1-3) — 생성 중 표식(생성이 검사 전 scheduled 를 저장하고 안내를 보내기까지 발송 패스가 그 제안을 집지 않는다)
  generatingOperators.set(operatorId, (generatingOperators.get(operatorId) || 0) + 1);
  try {
    // ★ 2026-10-28 AI 메모리 설계 K12-2 — 한 회차 = 생성 호출 상한 하나(첫 생성 · 안쪽 품질 재생성 · 스팸 재생성이 함께 쓴다)
    return await runWithRegenBudget(() => generateProposalForOperatorRound(operatorId, opts));
  } finally {
    const n = (generatingOperators.get(operatorId) || 1) - 1;
    if (n <= 0) generatingOperators.delete(operatorId);
    else generatingOperators.set(operatorId, n);
  }
}

/**
 * ★ 2026-11-02 E2-3 — 지금 제안을 만드는 중인 운영자(프로세스 메모리 · 한 프로세스 전제 = PM2 fork 1 · 프로세스 분리 때 다시 본다 · 설계서 §9).
 *   재시작으로 비면 지금과 같은 동작(통과 기록 없는 예약 = 발송 패스가 검토로 내림).
 */
const generatingOperators = new Map<string, number>();
/** 회사 줄 동시 수(제안 생성 · 회사 안 = 차례) */
export const OPERATOR_GENERATE_CONCURRENCY = 3;

async function generateProposalForOperatorRound(operatorId: string, opts?: { precomputed?: any; variantIndex?: number | null; manual?: boolean }): Promise<OperatorProposal | null> {
  // 1. Operator 조회 — ★ D212+ 5번 (2026-05-23 Harold 명시): budget_spent 영역 sub-query 통합
  const operRes = await query(
    `SELECT o.*, c.id AS c_id,
       ${operatorSpendSql('o', 'month')} AS budget_spent_month,
       ${operatorSpendSql('o', 'today')} AS budget_spent_today
     FROM continuous_operators o
     JOIN companies c ON o.company_id = c.id
     WHERE o.id = $1::uuid AND o.status IN ('active', 'paused_no_credit')`,
    [operatorId]
  );
  // ★ 2026-09-27 한줄로 V2 R192 — 크레딧 부족 정지(paused_no_credit)도 읽는다. 워커는 이 상태를 매 주기 고르는데
  //   옛 로더가 active만 읽어 null로 끝났다 → 아래 자동 재개(크레딧 충분 = active 복귀)에 영영 못 닿고 next_run_at도 안 밀려 매분 재선택됐다.
  if (operRes.rows.length === 0) return null;
  const operator = mapRowToOperator(operRes.rows[0]);
  //   ⛔ 재개 조건 = 발송 크레딧이 있을 때만. 제안 생성은 무과금(cost 0 · 잔액 확인 없음)이라 이 확인이 없으면
  //   충전 없이도 살아나 부족한 잔액으로 발송이 돈다. 부족하면 정지 그대로 다음 회차로 넘긴다(재통지 없음).
  //   (Codex 차수3 1R) 확인은 실제 발송 차감과 같은 허용 한도 · 조회 실패는 던진다(워커가 다음 분에 재시도 · 정지 유지).
  //   ★ 1229 C218 — 이 달 최대를 이미 낸 자동 마케팅은 걷을 것이 없으므로 잔액이 없어도 재개한다.
  if (operator.status === 'paused_no_credit'
      && !(await operationCapReached(operator.companyId, 'continuous-operator-send', { id: operator.id, at: new Date() }))
      && !(await hasCreditForStrict(operator.companyId, getCreditCost('continuous-operator-send'), 'continuous-operator-send'))) {
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
    return null;
  }

  // ★ 2026-09-26 한줄로 V2 R1-24 — 이번 회차의 발송 희망 시각이 이미 지났으면(서버 재시작·지연) 아래 계산이 다음 회차로 넘어간다.
  //   늦게 보내지는 않는다(종전 동작 유지). 옛: 그 사실이 어디에도 남지 않아 담당자는 "왜 이번엔 안 갔지"를 알 수 없었다 → 알린다.
  const missedAt = detectMissedOperatorRound({
    nextRunAt: operator.nextRunAt,
    leadMinutes: operator.autoSendLeadMinutes,
    sendTimeMode: operator.sendTimeMode,
  });
  const missedKey = missedAt ? `${operator.id}:${missedAt.toISOString()}` : '';
  if (missedAt && !missedRoundNoticed.has(missedKey)) {
    // 같은 회차는 한 번만(생성이 예외로 끝나면 워커가 1분마다 다시 집는다 · 프로세스 안 기억 · 재시작 뒤 한 번 더는 허용)
    if (missedRoundNoticed.size > 5000) missedRoundNoticed.clear();
    missedRoundNoticed.add(missedKey);
    const missedLabel = missedAt.toLocaleString('ko-KR', {
      timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    });
    console.warn(`[ContinuousOperator] ${operator.name} ${missedLabel} 회차 건너뜀(준비가 희망 시각 뒤에 시작됨)`);
    void notifyOperatorAdmins(
      operator,
      '[AI 오퍼레이션 회차 건너뜀]',
      `'${operator.name}' ${missedLabel} 회차는 준비가 늦어져 보내지 않았습니다. 예정보다 늦은 시각에 보내지 않도록 이번 회차는 건너뛰고 다음 회차를 정상 준비합니다.`,
    ).catch((e: any) => console.error('[ContinuousOperator] 회차 건너뜀 알림 실패:', e?.message || e));
  }

  // ★ D212+ 5번 (2026-05-23 Harold 명시): 예산 초과 차단 — 회사 admin 신뢰
  if (operator.budgetMonthly !== null && operator.budgetSpentMonth >= operator.budgetMonthly) {
    console.log(`[ContinuousOperator] ${operator.name} 월 예산 초과 (${operator.budgetSpentMonth.toLocaleString()}원 / ${operator.budgetMonthly.toLocaleString()}원) → 제안서 생성 차단`);
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
    return null;
  }
  if (operator.budgetDaily !== null && operator.budgetSpentToday >= operator.budgetDaily) {
    console.log(`[ContinuousOperator] ${operator.name} 일별 예산 초과 (${operator.budgetSpentToday.toLocaleString()}원 / ${operator.budgetDaily.toLocaleString()}원) → 제안서 생성 차단`);
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
    return null;
  }

  // ★ 2026-06-30: operator당 미처리 추천 1건 원칙 — 이미 발송 예약된 추천(scheduled, 리마인드 제외)이
  //   있으면 이중 예약 방지로 신규 생성 skip. 다단계 시퀀스 리마인드(meta.is_reminder=true)는 별개 발송이라 제외.
  const openProps = await query(
    `SELECT status, COALESCE(proposal_json->'meta'->>'is_reminder', 'false') = 'true' AS is_reminder
       FROM operator_proposals
      WHERE operator_id = $1::uuid AND status IN ('pending', 'admin_review', 'scheduled')`,
    [operator.id],
  );
  if (shouldSkipProposalGeneration(
    openProps.rows.map((r: any) => ({ status: r.status, isReminder: r.is_reminder === true })),
  )) {
    console.log(`[ContinuousOperator] ${operator.name} 이미 발송 예약된 추천 존재 → 신규 생성 skip (이중 예약 방지)`);
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
    return null;
  }

  // ★ 2026-11-02 설계서 3-1 · CT-O1 — 회차 키 = 일정의 그 회차 시각. 끝을 낸 회차(예약 · 보냄 · 승인 · 거부 · 생략 · 멈춤) = 만들지 않고 다음 회차로 ·
  //   담당자 손에 있는 회차(대기 · 검토) = 워커는 만들지 않는다(지금 실행 = 아래 회차 잠금 안 교체 · AI 앞 빠른 길 · 잠금 안에서 다시 본다)
  const roundKey = roundKeyOf(operator);
  const roundAt = new Date(roundKey);
  const preRound = await roundState((t, p) => query(t, p), operator.id, roundKey);
  if (preRound.done || (!opts?.manual && preRound.openIds.length > 0)) {
    console.log(`[ContinuousOperator] ${operator.name} ${roundKey} 회차 = ${preRound.done ? '이미 끝을 냄' : '담당자 확인 중'} → 만들지 않고 다음 회차로`);
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0, false, roundAt);
    return null;
  }

  // ★ 2026-08-04 변화 축 — 첫 회차는 기준을 잡는 회차다.
  //   "지난 회차와 지금 사이에 무엇이 달라졌나"는 비교할 과거가 있어야 성립한다. 과거가 없는데
  //   조건을 만들면 아무도 못 맞히는 술어가 되어 조용한 0건이 된다 — 우리가 고치려는 병 그 자체다.
  //   그래서 이 회차는 제안을 만들지 않고 기준선만 심고, 무슨 일이 일어났는지 담당자에게 알린다.
  //   ⛔ 기준선 기록이 실패하면 제안도 만들지 않는다(다음 회차 재시도). 과거 없이 발송하는 쪽이 훨씬 나쁘다.
  if (segmentNeedsCycleBaseline(operator.segmentKey)) {
    if (!(await hasCycleBaseline(operator.id, operator.companyId))) {
      try {
        const snap = await ensureCycleBaselineRows(operator.id, operator.companyId);
        console.log(`[ContinuousOperator] ${operator.name} 변화 축 기준선 ${snap.inserted}건 기록 → 이번 회차 제안 없음`);
        // 통지 0건(연락처 없음·큐 적재 실패)은 false로 돌아온다 — 조용히 성공으로 두지 않는다(Codex 조용한0건3).
        const notified = await notifyOperatorAdmins(
          operator,
          '[AI 자동마케팅] 기준을 잡았습니다',
          `'${operator.name}'은(는) 지난번과 달라진 점을 찾아 보내는 조건입니다. 이번 회차는 비교 기준을 잡았고, 다음 회차부터 대상이 잡힙니다.`,
        ).catch(() => false);
        if (!notified) console.warn(`[ContinuousOperator] ${operator.name} 기준선 통지 미발송(담당자 연락처·큐 확인 필요)`);
      } catch (e: any) {
        console.warn(`[ContinuousOperator] ${operator.name} 기준선 기록 실패 → 이번 회차 생성 없음:`, e?.message);
        // 실패를 정상 "제안 없음"과 섞지 않는다 — 담당자에게 사유를 알린다(다음 회차 자동 재시도).
        // 2R(F8): 통지 함수는 연락처 없음·큐 0건이면 false를 돌려준다 — reject만 잡으면 그 침묵이 조용하다.
        const failNotified = await notifyOperatorAdmins(
          operator,
          '[AI 자동마케팅] 기준 잡기 실패',
          `'${operator.name}' 발송 대상의 비교 기준을 잡지 못했습니다. 다음 회차에 다시 시도합니다. 반복되면 담당자 확인이 필요합니다.`,
        ).catch((e2: any) => { console.warn('[ContinuousOperator] 기준선 실패 통지 경고:', e2?.message); return false; });
        if (!failNotified) console.warn(`[ContinuousOperator] ${operator.name} 기준선 실패 통지 미발송(담당자 연락처·큐 확인 필요)`);
      }
      await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
      return null;
    }
    // 기준선 있음 — 그 뒤 들어온 신규 고객만 지금 모습으로 보충한다(DO NOTHING — 기존 행 무접촉, Codex R3 문①).
    //   이게 없으면 기준선 이후 등록된 고객은 스냅샷 행이 없어 변화 축에서 영구 제외된다.
    //   실패해도 회차는 진행한다 — 새 고객이 이번 회차에 안 잡힐 뿐이고(fail-closed), 다음 회차가 다시 보충한다.
    await ensureCycleBaselineRows(operator.id, operator.companyId)
      .then((s) => { if (s.inserted > 0) console.log(`[ContinuousOperator] ${operator.name} 신규 고객 기준선 보충 ${s.inserted}건`); })
      .catch((e: any) => console.warn(`[ContinuousOperator] ${operator.name} 기준선 보충 경고:`, e?.message));
  }

  // ★ 2026-10-05 회차 기준 시각 = 이번 회차 발송 시각(신뢰 설계 §2-5) — 옛 자리(제안 INSERT 직전)에서 그대로 옮겼다.
  //   생일처럼 날짜로 정해지는 축은 이 시각의 날짜로 세고, 제안에 적어 발송 재추출 · 명단 화면이 같은 회차를 센다.
  //    ★ 2026-07-07: scheduled_send_at은 pending에도 저장(발송 희망 시각 표시 + 예정일 경과 승인 경고).
  //      자율 발송 트리거(runAutoSendPass)는 status='scheduled' 게이트라 pending 값 저장은 발송에 영향 0 — 소비처 17곳 전수 확인.
  const leadMinutes = resolveAutoSendLeadMinutes(operator.autoSendLeadMinutes);
  // ★ 2026-07-02 1단계 B (Harold 스펙): schedule_time = 발송 희망 시각.
  //   fixed(기본) = 희망 시각 정각 발송 — 생성 워커가 희망 − lead에 돌므로 다음 occurrence가 이번 주기 희망 시각.
  //   ai_optimal(명시 선택) = Phase3 B 클릭 피크 개인화(준비 창 보존·데이터 부족 시 now+lead 폴백) 유지.
  // ★ 2026-07-12 C-1: fixed 모드도 발송 가능 창 클램프 — 신규 저장은 시각 가드로 차단되지만 기존 야간 설정 행 방어.
  //   (ai_optimal은 computeOptimalSendAt이 자체 클램프, 리마인드는 shiftToSendableHour 기적용 — 3경로 전부 봉합)
  const scheduledSendAt = operator.sendTimeMode === 'ai_optimal'
    ? await resolveOptimalScheduledSendAt(operator.companyId, leadMinutes)
    : shiftToSendableHour(computeNextOccurrence(operator.schedule, operator.scheduleTime, operator.scheduleDayOfWeek, operator.scheduleDayOfMonth, operator.scheduleMonth));
  const period = schedulePeriod(operator.schedule);

  // ★ 2026-10-05 대상 = 계약만 · AI 를 부르기 전에 먼저 센다(신뢰 설계 §2-1 · §2-5).
  //   옛 축 힌트(target_hint)는 같은 이름의 축이다(AI 지시 갈래 삭제). 계약이 없으면(옛 자유 해석) 조건 확인 전까지 멈춘다.
  const contract = operatorContract(operator);
  const contractKey = contract?.key ?? null;
  const contractConditions = contract?.conditions ?? null;
  if (!contract) {
    console.warn(`[ContinuousOperator] ${operator.name} 대상 계약 없음(옛 자유 해석) → 조건 확인 전 회차 멈춤`);
    await notifyZeroTargetOnce(operator, '대상 조건 확인이 필요해요. 자동 마케팅 실행 중 목록에서 [조건 확인]을 눌러 주세요');
    await appendRoundLog(operator.id, { outcome: 'blocked', reason: '대상 조건 확인 필요' });
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
    return null;
  }
  let measuredCount = 0;
  try {
    const scope = await resolveOperatorStoreScope(operator.companyId, operator.createdBy || null);
    if (scope.blocked) throw new UserFacingError(409, 'STORE_SCOPE_MISSING', '담당 매장이 지정되지 않아 발송 대상을 정할 수 없어요. 관리자에게 매장 권한을 받아 주세요.');
    const m = await countOperatorAudienceFor({
      companyId: operator.companyId,
      segmentKey: contractKey,
      segmentParams: operator.segmentParams,
      legacyFilters: contractConditions ? conditionsToFilters(contractConditions) : null,
      storeFilter: scope.storeFilter,
      baseParams: scope.baseParams,
      ownerUserId: operator.createdBy || null,
      operatorId: operator.id,
      period,
      now: scheduledSendAt,
    });
    measuredCount = m.count;
  } catch (e: any) {
    // 판정 불가(데이터 없음 · 조건 비어 있음 · 매장 미배정 등) = 멈추고 알린다(조용한 0건 금지)
    const reason = String(e?.message || '발송 대상을 세지 못했습니다');
    console.warn(`[ContinuousOperator] ${operator.name} 대상 판정 불가 → 회차 멈춤:`, reason);
    await notifyZeroTargetOnce(operator, reason);
    await appendRoundLog(operator.id, { outcome: 'blocked', reason: reason.slice(0, 120) });
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
    return null;
  }
  if (measuredCount === 0) {
    // 0명인 날 = 정상(생일자가 없는 날 등 · Harold Q8) — 조용히 넘긴다. 발송 0 · 차감 0 · AI 0. 기록만 남겨 승인 기간 요약에 센다.
    console.log(`[ContinuousOperator] ${operator.name} 이번 회차 대상 0명 → 조용히 넘김(기록만)`);
    await appendRoundLog(operator.id, { outcome: 'empty', count: 0 });
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
    return null;
  }

  // 2~3. 회사 컨텍스트 + 자동 실행 옵션 + 고객 통계 — ★ 2026-10-05 미리보기와 같은 함수(loadOperatorCompanyContext)
  const loaded = await loadOperatorCompanyContext({ companyId: operator.companyId, userId: operator.createdBy ?? null });
  if (!loaded) {
    // ★ 2026-10-25 원장 #26 — 회사 문맥을 못 읽었다 = 다음 시각을 밀고 알리고 기록한다(옛: 그대로 끝 → 워커가 1분마다 다시 집었다 · 사람 0)
    const ctxReason = '회사 정보를 읽지 못했어요';
    await notifyZeroTargetOnce(operator, ctxReason, {
      title: '[AI 자동마케팅] 이번 회차 멈춤',
      body: `'${operator.name}' 회사 정보를 읽지 못해 이번 회차 문자를 만들지 않았어요. 다음 회차에 다시 시도해요. 계속되면 고객센터로 알려 주세요.`,
    }).catch((e: any) => console.warn('[ContinuousOperator] 회사 문맥 없음 통지 경고:', e?.message));
    await appendRoundLog(operator.id, { outcome: 'blocked', reason: ctxReason });
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
    return null;
  }
  const { ctx, companyInfo } = loaded;

  // 4. AI Operator 호출 (orchestrate) — 제안서 생성
  console.log(`[ContinuousOperator] ${operator.name} 제안서 생성 시작 (objective: ${operator.objective.slice(0, 50)})`);

  let orchestratorResult: any;
  try {
    // ★ 2026-10-05 미리보기에서 이미 만든 결과(precomputed)가 오면 오케스트레이터를 다시 부르지 않는다 — 본 제안 = 첫 회차.
    //   없으면 지금과 같다(같은 문맥 · 같은 무과금).
    // ★ 2026-10-05 문안 분기(Q15) — 직접 쓴 문안 = AI 0 · 미리보기 결과 = 대상 수 · 비용만 방금 센 값으로 · 그 밖 = 오케스트레이터
    if (operator.copyMode === 'fixed' && operator.fixedCopy?.body) {
      orchestratorResult = await buildFixedCopyRoundResult(operator, loaded, measuredCount);
    } else if (opts?.precomputed) {
      orchestratorResult = withMeasuredCount(opts.precomputed, measuredCount);
    } else {
      orchestratorResult = await orchestrate(
        buildOperatorOrchestrateContext({ ...operator, id: operator.id, segmentKey: contractKey, anchorAt: scheduledSendAt }, loaded),
        { source: 'continuous-operator', cost: 0 },  // ★ 2026-06-02: 제안서 생성(매일)은 무과금 — 200은 저장 1회, 발송 시 문안 3로 재배치. source는 이력용 유지.
      );
    }
    // 이 회차를 센 기준(회차 기간 · 기준 시각) — 발송 재추출 · 명단 화면이 같은 값으로 센다(보여준 수 = 나가는 수)
    // ★ Codex 1R: 대상 칸(축 · 조건 · 기준 설명)은 저장된 계약에서만 — 미리보기 결과(창에서 대상을 바꾼 뒤일 수 있다) · AI 결과의 대상 칸을 믿지 않는다
    orchestratorResult = {
      ...orchestratorResult,
      target: { ...(orchestratorResult?.target || {}), ...contractTarget(operator, contractKey, contractConditions), period, anchorAt: scheduledSendAt.toISOString() },
    };
    // ★ D227+ 종량제: 크레딧 충분해 정상 실행 — paused_no_credit였으면 자동 재개
    await query(
      `UPDATE continuous_operators SET status = 'active', updated_at = NOW()
       WHERE id = $1::uuid AND status = 'paused_no_credit'`,
      [operator.id],
    );
  } catch (err: any) {
    // ★ D227+ 종량제: AI 크레딧 부족 → paused_no_credit(가시성) + 담당자 무과금 알림(전환 시 1회) + 다음 주기 재확인
    if (err instanceof InsufficientCreditError) {
      const transit = await query(
        `UPDATE continuous_operators SET status = 'paused_no_credit', updated_at = NOW()
         WHERE id = $1::uuid AND status <> 'paused_no_credit' RETURNING id`,
        [operator.id],
      );
      if (transit.rows.length > 0) {
        await notifyOperatorAdmins(
          operator,
          '[AI 오퍼레이션 일시 중지]',
          `AI 크레딧이 부족하여 '${operator.name}' 자동 운영이 일시 중지됐습니다. 크레딧 충전 시 다음 주기에 자동 재개됩니다.`,
        ).catch((e: any) => console.error('[ContinuousOperator] 크레딧 알림 발송 실패:', e?.message || e));
      }
      await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
      console.warn(`[ContinuousOperator] ${operator.name} 크레딧 부족 → paused_no_credit (다음 주기 재확인)`);
      return null;
    }
    console.error(`[ContinuousOperator] orchestrate 실패 ${operator.name}:`, err?.message || err);
    // ★ 2026-10-25 원장 #21 — 문안 생성 실패 회차 = 판정 불가와 같은 길(담당자 통지 + 회차 기록 · 옛: 다음 시각만 밀고 사람 0 · 기록 0)
    const genReason = '문안을 만들지 못했어요';
    await notifyZeroTargetOnce(operator, genReason, {
      title: '[AI 자동마케팅] 이번 회차 멈춤',
      body: `'${operator.name}' 이번 회차 문안을 만들지 못해 문자를 보내지 않았어요. 다음 회차에 다시 만들어요. 계속되면 화면에서 목표 · 대상을 확인해 주세요.`,
    }).catch((e: any) => console.warn('[ContinuousOperator] 문안 실패 통지 경고:', e?.message));
    await appendRoundLog(operator.id, { outcome: 'blocked', reason: genReason });
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
    return null;
  }

  // 5. Zero-Count 영구 원칙 — 0건 매칭 시 제안서 생성 안 함
  const recipientCount = orchestratorResult.target?.count || 0;
  if (recipientCount === 0) {
    console.log(`[ContinuousOperator] ${operator.name} 0건 매칭 → 제안서 생성 안 함 (Zero-Count 영구 원칙)`);
    // ★ 2026-08-03 A-5: 조용한 0건 제거. 오발송은 종전에도 막았지만 사유가 담당자에게 가지 않아
    //   "왜 이번 달은 아무것도 안 왔지"를 알 길이 없었다. 반복 0건은 7일 쿨다운으로 수렴시킨다.
    // ★ 2026-10-05 0명 = 정상(조용히 기록) · 판정 불가(countError)만 알린다(신뢰 설계 §2-5)
    const countError = orchestratorResult.meta?.countError || null;
    if (countError) await notifyZeroTargetOnce(operator, countError);
    await appendRoundLog(operator.id, countError ? { outcome: 'blocked', reason: String(countError).slice(0, 120) } : { outcome: 'empty', count: 0 });
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0);
    return null;
  }
  // 대상이 다시 잡히면 0건 통지 쿨다운 해제 — 다음 0건에 즉시 알린다(수렴 형태).
  await clearZeroTargetNotice(operator.id);

  // 6. 자동 발송 자격 체크 (ENT 옵션)
  let costEstimate = orchestratorResult.cost?.estimated || 0;
  // ★ 2026-12-04 C177(R122) 빈 칸 = 불통과(통과를 지어내지 않는다 · 세 갈래 모두 검수 결과를 채우므로 닿는 값 0)
  const compliance = orchestratorResult.compliance || { passed: false, riskLevel: 'medium', warnings: [], suggestions: [], text: '', channel: '', isAd: false, completed: false };
  // ★ 2026-07-02 (Harold 명시): 자동마케팅 = 무조건 광고. orchestrate에 forcedIsAd로 고정했지만
  //   이 파일 안 판정도 상수로 고정(이중 안전) — 스팸테스트·080 가드·발송 전부 광고 기준.
  const isAd = true;

  // ★ 2026-10-24 결함 9 — 미리보기에서 보던 안 = 첫 회차가 보내는 안(사람이 고른 안 · 회의론자 §9-9). 그 안만 검사하고 재생성하지 않는다.
  const chosenFirst = typeof opts?.variantIndex === 'number' && Number.isInteger(opts.variantIndex)
    && Array.isArray(orchestratorResult?.messages) && orchestratorResult.messages[opts.variantIndex]
    ? opts.variantIndex : null;
  if (chosenFirst != null) orchestratorResult = { ...orchestratorResult, userSelection: { variantIndex: chosenFirst } };

  // 자율 발송 가능 조건(발신번호 + 문안 + SMS/LMS) — 스팸테스트·실발송에 필수. 미충족이면 수동 검토(pending)로.
  const channelForSpam = (orchestratorResult.channel?.recommended || 'SMS').toUpperCase();
  const callbackForSpam = String(companyInfo.callback || companyInfo.callback_number || ctx.reject_number || '').trim();

  // ★ 2026-06-06 광고 가드: 광고면 무료거부 번호(080) 해석 결과가 있어야 자율 발송 자격(정보통신망법). 발송 직전 dispatchProposalSend에서도 재확인.
  const adOpt080 = isAd ? await getOpt080Number(operator.createdBy, operator.companyId) : '';
  const adRejectOk = !isAd || !!adOpt080;
  // ★ 2026-10-06 검사 발신번호 = 실제 발송과 같은 기본 발신번호(dispatchProposalSend · 검사 조건 = 발송 조건) · ★ 1007 고른 회신번호면 그 번호.
  //   기본 발신번호가 없으면 종전 값 — 그 회사는 발송 단계에서 「발신번호 미설정」으로 보류된다. 자격 판정(canAutoSend)은 그대로.
  // ★ 2026-10-24 지문 문맥의 회신번호 = 발송이 쓰는 값(dispatchProposalSend · proposalCopyContext 와 같은 함수 · 대체 번호 0 · Codex 1R)
  //   검사 운반 번호만 대체 값을 쓴다(기본 번호가 없는 회사 = 발송 단계에서 「발신번호 미설정」으로 보류된다).
  const sendCallback = (await loadOperatorCallback(operator.companyId, operator.useIndividualCallback ? null : operator.callbackNumber)) || '';
  const spamCallback = sendCallback || callbackForSpam;
  // ★ 2026-10-24 결함 1 — 검사 · 담당자 문자 · 화면 · 발송 = 같은 함수(operatorFinalCopy · 혜택 치환 · 이모지 안전화 · LMS 승격 · (광고) · 080).
  //   옛: 혜택은 발송 때만 치환돼 검사한 글 · 알린 글 ≠ 나간 글이었다. 담당자 문자의 「실제 발송될 문안」도 이 sent(남지현 1008 접수의 같은 CT).
  const copyCtx = { benefit: operator.benefitContent, opt080: adOpt080, callback: sendCallback };
  const firstFinal = operatorFinalCopy(orchestratorResult, copyCtx);
  // ★ 2026-11-18 C143 W4(Codex 구현 1R #1) — 확정 함수가 SMS 안을 LMS 로 올렸으면 예상 비용 = LMS 단가(발송 차감 = 나가는 유형 · 옛: 승인 금액 SMS · 차감 LMS).
  //   추천 유형(channel.recommended)은 그대로 둔다(다른 안의 판정 · 지문 기준) · 상한 판정 · 담당자 알림 · 저장 금액이 이 값을 쓴다.
  if (channelForSpam === 'SMS' && firstFinal?.msgType === 'LMS') {
    const unit = Number((getCompanyCosts(companyInfo) as Record<string, number>).lms);
    if (Number.isFinite(unit)) {
      costEstimate = Math.round(unit * recipientCount);
      orchestratorResult = { ...orchestratorResult, cost: { ...(orchestratorResult.cost || {}), estimated: costEstimate, unitCost: unit, breakdown: `${recipientCount.toLocaleString()}건 × ${unit.toLocaleString()}원` } };
    }
  }
  const bestMessage = firstFinal?.body || '';
  const bestSubject = firstFinal?.subject || '';
  // ★ 2026-07-02: 담당자에게 안내할 "실제 발송될 문안" — 스팸 검사 뒤 저장된 제안으로 다시 정한다
  let finalNoticeCopy = firstFinal?.sent || '';
  const canAutoSend = !!bestMessage && !!callbackForSpam && channelForSpam !== '카카오' && channelForSpam !== 'KAKAO';

  // ★ D210+ Phase 3 B-1: risk 회사별 max_risk 비교 (low<medium<high — 회사 max 초과 차단)
  const riskRank: Record<string, number> = { low: 1, medium: 2, high: 3 };
  const proposalRiskRank = riskRank[compliance.riskLevel] || 1;
  const maxRiskRank = riskRank[ctx.cdp_auto_execute_max_risk] || 1;
  const riskWithinThreshold = proposalRiskRank <= maxRiskRank;

  // ★ 2026-10-05 자율 자격 = 회사 자율 옵션(슈퍼관리자 · Q5 그대로) **또는** 담당자가 승인한 기간 안의 회차(주간 승인 · Q3).
  //   대상 수 · 비용은 방금 계약으로 센 값이다(미리보기 결과도 덮었다) — 묵은 값으로 자동 예약하지 않는다.
  //   ★ 2026-07-28 요금제 코드 직접 비교 → plans 플래그. 회사별 옵션(cdp_auto_execute_enabled)이
  //   여전히 앞단에 있으므로, 요금제만으로 자율 발송이 켜지지는 않는다.
  const companyAuto = !!(ctx.cdp_auto_execute_enabled && ctx.advanced_access_enabled);
  //   승인 기간 = 첫 승인 회차의 날부터 끝까지(시작 경계 포함 · Codex 1R — 끝만 보면 승인 전 회차가 통과한다)
  const approvalActive = isWithinApprovalWindow(operator.approvedUntil, operator.approvalMeta?.windowStart, scheduledSendAt);
  // ★ 2026-11-02 설계서 3-2 A · CT-O2 — 상한 갈래 = 판정 함수 하나(회사 자율 = 상한 + 예산 · 승인 기간 = 예산만)
  // ★ Codex 구현 1R — 승인 기간이 유효하면 회사 자율보다 먼저(사람이 이 기간 회차를 미리 승인했다 · 회사 상한으로 다시 막지 않는다 · 3-2 A)
  const capPath: OperatorCapPath | null = approvalActive ? 'approval_window' : companyAuto ? 'company_auto' : null;
  const capRule = capPath ? operatorCapPolicy(capPath, { recipients: recipientCount, cost: costEstimate, maxRecipients: ctx.cdp_auto_execute_max_recipients, maxCost: ctx.cdp_auto_execute_max_cost_krw }) : null;
  const autoExecuteEligible =
    !!capRule && !capRule.overReason &&
    riskWithinThreshold &&
    compliance.passed &&
    canAutoSend &&
    adRejectOk;

  const autoExecuteReason = autoExecuteEligible
    ? `자동 실행 임계값 통과(${companyAuto ? '회사 자율' : '승인 기간'}): ${recipientCount}명 / ${costEstimate.toLocaleString()}원 / ${compliance.riskLevel} risk (회사 max ${ctx.cdp_auto_execute_max_risk}) / 광고`
    : `자동 실행 미통과: ${[
        !capPath && '승인 기간 아님(회차마다 승인)',
        capRule?.overReason,
        !riskWithinThreshold && `compliance ${compliance.riskLevel} > 회사 max ${ctx.cdp_auto_execute_max_risk}`,
        !compliance.passed && 'compliance fail',
        !canAutoSend && '발신번호·문안·채널(SMS/LMS) 미충족',
        !adRejectOk && '광고 무료거부 번호(080) 미설정',
      ].filter(Boolean).join(', ')}`;

  // 7. 제안서 INSERT — auto-eligible은 'scheduled'(T에 자율 발송), 아니면 'pending'(수동 검토).
  // ★ 2026-11-02 설계서 3-1 ③ · CT-O1 — 확인 · 교체 · 넣기 = (운영자 · 회차 키) 잠금 안 한 트랜잭션(AI 호출은 잠금 밖 · 위 빠른 길을 잠금 안에서 다시 본다)
  const proposalRes = await withRoundLock(operator.id, roundKey, async (run) => {
    const st = await roundState(run, operator.id, roundKey);
    if (st.done || (!opts?.manual && st.openIds.length > 0)) return { rows: [] as any[] };
    // 지금 실행 = 본 대기 · 검토 회차만 만료(그 상태일 때만 · 돌아온 수 = 본 수일 때만 넣는다 · 그사이 승인 = 롤백 · 새 회차 0)
    if (!(await replaceRoundCas(run, st.openIds))) {
      throw new UserFacingError(409, 'ROUND_APPROVED_MEANWHILE', '그사이 이 회차를 승인하셨어요. 새로 만들지 않았어요.');
    }
    // 지난 회차의 대기 · 검토 = 만료(운영자당 미처리 추천 1건 · 리마인드 제외 · 옛 규칙 그대로 · 넣기 앞)
    await run(
      `UPDATE operator_proposals SET status = 'expired'
        WHERE operator_id = $1::uuid AND status IN ('pending', 'admin_review')
          AND COALESCE(proposal_json->'meta'->>'is_reminder', 'false') <> 'true'
          AND ${roundKeySql('operator_proposals')} IS DISTINCT FROM $2`,
      [operator.id, roundKey],
    );
    return run(
    `INSERT INTO operator_proposals (
      id, operator_id, company_id, proposal_json, recipient_count, cost_estimate,
      status, auto_executed, auto_execute_reason, scheduled_send_at, expires_at, created_at
    )
    -- ★ 2026-08-05: "리마인드가 아닌 scheduled는 오퍼레이터당 1건" 계약을 **문장 안에서** 지킨다.
    --   종전엔 위 openProps 확인(잠금 없음)과 이 INSERT 사이에 수십 초짜리 AI 호출이 있어, 동시 run-now
    --   두 건이 둘 다 "예약 없음"을 읽고 둘 다 INSERT → 같은 회차 2회 발송·2회 과금이 가능했다.
    --   VALUES를 SELECT ... WHERE NOT EXISTS로 바꿔 확인과 삽입을 한 문장으로 묶는다(창이 수십 초 → 문장 내부).
    --   ⛔ 부분 UNIQUE 인덱스는 최종 방어로 남는다 — 완전 동시 실행은 스냅샷이 갈려 이 WHERE를 둘 다 통과할 수 있다.
    --   Codex 1R high 반영: 인덱스가 아직 없는 창(배포~DDL)에서도 이 WHERE가 실질 방어를 한다.
    --   캐스팅은 information_schema 실측 타입(2026-08-05 확인)으로만 — 짐작 캐스팅 금지.
    SELECT gen_random_uuid(), $1::uuid, $2::uuid, $3::jsonb, $4::integer, $5::integer,
           $6::varchar, $7::boolean, $8::text, $9::timestamptz, NOW() + INTERVAL '7 days', NOW()
     WHERE $6::varchar <> 'scheduled'
        OR NOT EXISTS (
             SELECT 1 FROM operator_proposals
              WHERE operator_id = $1::uuid AND status = 'scheduled'
                AND COALESCE(proposal_json->'meta'->>'is_reminder', 'false') <> 'true'
           )
    ON CONFLICT DO NOTHING
    RETURNING *`,
    [
      operator.id,
      operator.companyId,
      JSON.stringify({ ...orchestratorResult, meta: { ...(orchestratorResult?.meta || {}), roundKey, ...(capPath ? { capPath } : {}) } }),
      recipientCount,
      costEstimate,
      autoExecuteEligible ? 'scheduled' : 'pending',
      autoExecuteEligible,
      autoExecuteReason,
      scheduledSendAt,
    ]
    );
  });

  // 0행 = 위 WHERE(또는 부분 UNIQUE 인덱스)가 막았다 = 이 오퍼레이터에 이미 예약된 회차가 있다(동시 실행).
  //   발송·과금 중복보다 이번 회차 제안 하나를 포기하는 쪽이 싸다(AI 비용 1회 손실 < 2회 발송·2회 과금).
  //   run-now는 라우트가 "0건 매칭"과 구분해 안내한다(routes/ai.ts — 기준선 안내보다 먼저 판정).
  if (proposalRes.rows.length === 0) {
    console.log(`[ContinuousOperator] ${operator.name} 동시 생성 감지 — 이 회차가 이미 있거나 예약된 회차가 있어 신규 제안 미생성`);
    await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 0, false, roundAt);
    return null;
  }

  // ★ 2026-06-30: operator당 미처리 추천 1건 원칙 — 방금 만든 것 외 직전 미처리(pending/admin_review)는
  //   만료시켜 "오늘의 추천" 중복 누적을 차단(테스트계정2 = 한 operator에 제안 다수 쌓임 정정).
  //   'scheduled'(자율발송·리마인드)는 발송 확정분이라 건드리지 않음. operator_proposals엔 updated_at 컬럼 없음 → status만 set.
  //   ★ 2026-09-27 한줄로 V2 R194 — 리마인드(meta.is_reminder)는 회차 추천이 아니라 별개 발송이다. 스팸 검증 대기(admin_review)
  //   리마인드가 다음 회차 생성에 알림 없이 만료되던 것을 막는다(위 이중 예약 가드와 같은 제외 조건).
  // ★ 2026-11-02 설계서 3-1 — 만료는 넣기 앞(회차 잠금 안 · 같은 회차 = 본 id 조건 · 지난 회차 = 운영자당 1건)으로 옮겼다(「방금 만든 것 제외」 조건 불필요)

  // 8. D177 Self-Optimizing — message variants 생성 (Bandit 학습 기반)
  const messages: any[] = (orchestratorResult.messages as any[]) || [];
  if (messages.length > 0) {
    try {
      await insertProposalVariants(
        messages.slice(0, 3).map((m: any, idx: number) => ({
          proposalId: proposalRes.rows[0].id,
          variantIndex: idx,
          messageBody: String(m.body || m.message || ''),
          byteCount: Number(m.byteCount || m.byte_count || 0),
        }))
      );
    } catch (err: any) {
      console.warn(`[ContinuousOperator] variant 생성 실패 (proposal=${proposalRes.rows[0].id}):`, err?.message || err);
    }
    // ★ 2026-10-24 결함 9 — 추천 안을 만들 때 한 번 정해 저장한다(발송 = 사람이 고른 안 → 통과 안 → 이 안 → 0 · 발송 자리 무작위 표집 0).
    //   옛: 발송 순간 밴딧 표집 = 목록이 보여 준 추천 안과 다른 안이 나갈 수 있었다. 실패해도 회차는 진행(0번이 기본).
    try {
      const rec = await recommendVariantForProposal(proposalRes.rows[0].id, { operatorId: operator.id, useAccumulated: true });
      const recIdx = rec && Number.isInteger(rec.variantIndex) && messages[rec.variantIndex] ? rec.variantIndex : 0;
      await query(
        `UPDATE operator_proposals SET proposal_json = jsonb_set(proposal_json, '{recommendedIndex}', to_jsonb($2::int), true) WHERE id = $1::uuid`,
        [proposalRes.rows[0].id, recIdx],
      );
    } catch (err: any) {
      console.warn(`[ContinuousOperator] 추천 안 저장 경고 (proposal=${proposalRes.rows[0].id}):`, err?.message || err);
    }
  }

  // 9. ★ D227+ 스팸 안전망 — 실제 테스트폰 발송 → 차단 시 AI 재생성(2회) → 재테스트 → 끝내 실패 시 담당자 검토.
  //    auto-campaign-worker와 동일한 검증된 자산(autoSpamTestWithRegenerate + generateMessages) 재사용.
  //    ★ 2026-10-24 검사 글 = 나가는 글(operatorFinalCopyAt) · 통과하면 그 글의 지문(spamCheck.fp)을 남긴다 — 발송 관문이 지금 지문과 비교한다(Q6).
  const isFixedCopy = orchestratorResult?.meta?.copyMode === 'fixed';
  if (canAutoSend) {
    try {
      // ★ 2026-10-03 추천 3안을 차례로 검사하고 첫 통과에서 멈춘다 · 모두 막히면 그때 1안을 재생성(임은지 접수).
      //   안 번호 = 글자(A·B·C) 순서. 빈 문안은 검사하지 않는다(번호는 그대로 둔다). 사람이 고른 첫 회차 안 = 그 안만.
      const testIdx = chosenFirst != null ? [chosenFirst] : [0, 1, 2];
      const finals = testIdx
        .map((i) => operatorFinalCopyAt(orchestratorResult, i, copyCtx))
        .filter((f): f is OperatorFinalCopy => !!f && !!f.body);
      // 검사는 한 채널로 한다 — 나갈 채널이 다른 안(혜택이 길어 LMS 로 바뀐 안)은 이번 검사에서 빼 통과로 치지 않는다(발송 관문이 막는다)
      const testType: 'SMS' | 'LMS' | 'MMS' = finals[0]?.msgType || (channelForSpam === 'LMS' || channelForSpam === 'MMS' ? channelForSpam : 'SMS');
      const spamVariants = finals.filter((f) => f.msgType === testType).map((f) => ({
        variantId: String.fromCharCode(65 + f.variantIndex),
        messageText: f.body,
        subject: f.subject || undefined,
      }));
      // ★ 2026-10-05 직접 쓴 문안(Q17) — 같은 문안(지문)이 이미 통과했으면 다시 검사하지 않는다 · 재생성 0(사람 문안을 AI 가 바꾸지 않는다).
      //   ★ 2026-10-06 지문에 검사 발신번호를 넣는다 — 080 으로 검사한 옛 통과 기록이 실제 번호 검사를 건너뛰지 않게(번호가 바뀌어도 다시 검사).
      //   ★ 2026-10-24 기록 키 = 검사한 모양의 지문 한 함수(검사 번호 · 080 · 채널 · 제목 · 본문 · Codex 2R: 080 만 바뀌어도 다시 검사).
      //     옛 짧은 해시 기록은 이 키와 맞지 않아 한 번 다시 검사한다.
      const fixedHash = isFixedCopy ? copyFingerprint({ callback: spamCallback, opt080: adOpt080, msgType: testType, subject: bestSubject, body: bestMessage }) : '';
      const cachedPass = isFixedCopy && operator.fixedCopy?.spam?.hash === fixedHash && operator.fixedCopy?.spam?.status === 'pass';
      // 재생성 글 — 검사는 나가는 모양(혜택 치환)으로, 저장은 원래 글로(혜택이 바뀌면 다시 치환되도록 · 지문은 저장 글의 치환 결과와 같다)
      const regenRaw = new Map<string, string>();
      const noRegen = isFixedCopy || chosenFirst != null;
      const spamResult = cachedPass
        ? ({ passedVariantId: 'A', totalTestCount: 0, variants: [{ variantId: 'A', messageText: bestMessage, subject: bestSubject || undefined, spamResult: 'pass', carrierResults: [], regenerateCount: 0, regenerated: false }] } as any)
        : await autoSpamTestWithRegenerate({
        companyId: operator.companyId,
        userId: operator.createdBy || operator.companyId,
        callbackNumber: spamCallback,
        messageType: testType,
        subject: spamVariants[0]?.subject || bestSubject || undefined,
        variants: spamVariants.length > 0 ? spamVariants : [{ variantId: 'A', messageText: bestMessage, subject: bestSubject || undefined }],
        isAd: !!isAd,
        // ★ 2026-10-08 검사 080 = 실제 발송과 같은 값(getOpt080Number · 담당자 본인 080 먼저). 옛: 회사 번호라 담당자 080 이 다르면 검사 문안 ≠ 발송 문안
        rejectNumber: adOpt080 || ctx.reject_number || undefined,
        maxRetries: noRegen ? 0 : 2,  // ★ Harold 2026-05-31: AI 재생성 2회 · ★ 2026-10-05 직접 쓴 문안 = 0 · ★ 1024 사람이 고른 첫 회차 안 = 0
        stopOnFirstPass: true,
        budgetMs: TIMEOUTS.operatorSpamVariantsBudget,
        // 차단 시 AI 재작성 (Opus) — buildSpamRegeneratePrompt: 목표 유지 + 구체 혜택 생성 금지
        regenerateCallback: noRegen ? (async () => null) : async () => {
          try {
            if (generationSlotsLeft() <= 0) return null;   // ★ 2026-10-28 K12-2 회차 예산 소진
            // 스팸 재생성은 자동마케팅 사이클 안전망(품질 보증) → 묶음으로 차감 0 (사이클 1회 200에 포함).
            // ★ 2026-10-03 대상 정보 형식(total_count) — 옛 { count } 는 generateMessages 가 total_count 를 읽다 던져
            //   catch 가 null 로 삼켰다(재생성이 늘 0회 · 화면 「AI 재생성 0회 후에도」의 원인).
            const regen = await runInCreditBundle(() => generateMessages(
              buildSpamRegeneratePrompt(operator.objective, buildCopyStylePromptBlock(operator.copyStyle)),
              { total_count: recipientCount },
              { brandUserId: operator.createdBy ?? null, channel: channelForSpam, isAd: !!isAd, rejectNumber: adOpt080 || ctx.reject_number || undefined, model: 'opus', companyId: operator.companyId, voiceForm: operator.voiceForm, purpose: { operatorTargetHint: operator.targetHint } },
            ));
            const nv = regen.variants?.[0] as any;
            if (!nv) return null;
            const raw = String(nv.message_text || nv.sms_text || nv.lms_text || nv.body || '');
            const shown = operatorFinalCopyAt({ ...orchestratorResult, userSelection: null, messages: [{ body: raw, subject: nv.subject }] }, 0, copyCtx);
            // 검사 채널과 다른 채널로 나갈 글은 이 검사로 통과시키지 않는다(Codex 1R · 검사한 모양 = 나가는 모양)
            if (!shown?.body || shown.msgType !== testType) return null;
            regenRaw.set(shown.body, raw);
            return { messageText: shown.body, subject: nv.subject };
          } catch (e: any) {
            console.warn('[ContinuousOperator] 스팸 재생성 실패:', e?.message);
            return null;
          }
        },
      });

      const tested: Array<{ variantId: string; spamResult: string; regenerateCount?: number; regenerated?: boolean; messageText?: string; subject?: string }> = spamResult.variants || [];
      const letterIndex = (id: string) => String(id || 'A').charCodeAt(0) - 65;
      // ★ 2026-10-24 통과 안 = 공용 판정이 통과인 안만(뿌리 대장 R7 · 검사 장애는 통과도 차단도 아니다)
      const passedTestedRaw = spamResult.passedVariantId ? tested.find((v) => v.variantId === spamResult.passedVariantId) : undefined;
      const passedIndex = passedTestedRaw && spamVerdictOf(passedTestedRaw as any, Number(spamResult.totalTestCount ?? 1)) === 'pass' ? letterIndex(spamResult.passedVariantId) : null;
      const firstTested = tested[0];
      // 최종 판정 = 순수 함수 한 곳(★ 2026-11-20 C148 T1 · 통과 > 확인 중 · 검사 중 > 시간 초과 안 하나라도 > 차단 > 반려 > 1안 원값)
      //   ★ 1101 Codex 구현 1R #3 확인 중 · 검사 중 = 보류 · ★ 1106 C109 E5 반려 = 차단 다음 · ★ 1120 C148 시간 초과 = 늦은 보고로 통과할 수 있어 보류
      const finalResult = operatorFinalSpamResult(tested, passedIndex, Number(spamResult.totalTestCount ?? 1));
      const rejectedTested = finalResult === 'rejected' ? tested.find((v) => v.spamResult === 'rejected') : undefined;
      const rejection = rejectedTested ? spamRejectionOf(rejectedTested as any) : null;
      const regenCount = firstTested?.regenerateCount || 0;
      if (isFixedCopy && !cachedPass) {
        await recordFixedCopySpam(operator.id, fixedHash, toSpamCheckRecord(rejectedTested ?? finalResult))
          .catch((e: any) => console.warn('[ContinuousOperator] 직접 쓴 문안 검사 기록 경고:', e?.message));
      }

      // 제안에 안별 결과와 통과 안 번호 · 통과 지문을 남긴다 — 화면 기본 미리보기 · 발송 문안 · 발송 관문이 이것을 따른다.
      //   ★ Codex 1R high — 검사는 수 분이 걸리고 그동안 제안은 화면에 있어 사람이 승인·선택·중지할 수 있다.
      //   ⛔ 메모리의 옛 제안 JSON 으로 DB 를 덮지 않는다(그 사이 저장된 userSelection·meta 가 지워져 사람이 고른 안 대신 다른 안이 나간다).
      //      DB 의 지금 값에 spamCheck 칸만 붙이고, 재생성된 1안 문안은 사람이 손대지 않은 제안(선택 없음)에만 바꿔 넣는다.
      //   ⛔ 저장 실패를 삼키지 않는다 — 통과 안 번호 없이 자동 발송이 남으면 막힌 안·검사 안 한 안이 나갈 수 있다(바깥 catch = 담당자 검토).
      const regenIdx = firstTested?.regenerated && firstTested.messageText ? letterIndex(firstTested.variantId) : null;
      const regenPatch = regenIdx != null
        ? { body: regenRaw.get(firstTested!.messageText!) ?? firstTested!.messageText, ...(firstTested!.subject ? { subject: firstTested!.subject } : {}) }
        : null;
      const testedPj = regenPatch && regenIdx != null
        ? { ...orchestratorResult, messages: ((orchestratorResult.messages as any[]) || []).map((m: any, i: number) => (i === regenIdx ? { ...m, ...regenPatch } : m)) }
        : orchestratorResult;
      // 통과 지문 = 실제로 검사한 모양(검사 채널 · 검사 제목 · 검사 본문)으로 찍는다 — 나갈 모양이 다르면(채널 · 혜택 · 번호) 관문이 멈춘다
      const passedTested = passedIndex != null ? tested.find((v) => letterIndex(v.variantId) === passedIndex && spamVerdictOf(v as any, Number(spamResult.totalTestCount ?? 1)) === 'pass') : undefined;   // ★ 1025 R7 — 원값 0
      const passedFinal = passedIndex != null ? operatorFinalCopyAt(testedPj, passedIndex, copyCtx) : null;
      const spamCheck = {
        passedIndex,
        // ★ 2026-11-02 E3-6 — 안마다 검사 id · 검사한 모양 지문(확인 중 · 검사 중으로 검토에 둔 회차를 결과가 나온 뒤 회복이 다시 읽는다)
        results: tested.map((v) => {
          const idx = letterIndex(v.variantId);
          const f = operatorFinalCopyAt(testedPj, idx, copyCtx);
          return {
            index: idx, ...toSpamCheckRecord(v as any), regenerated: !!v.regenerated,   // ★ 2026-11-06 C109 — 판정 + 반려 사유 = 한 값
            testId: spamResult.testIds?.[v.variantId] ?? null,
            fp: copyFingerprint({ callback: copyCtx.callback, opt080: copyCtx.opt080, msgType: testType, subject: String(v.subject ?? f?.subject ?? ''), body: String(v.messageText ?? f?.body ?? '') }),
          };
        }),
        fp: passedFinal && passedTested
          ? copyFingerprint({ callback: copyCtx.callback, opt080: copyCtx.opt080, msgType: testType, subject: String(passedTested.subject ?? passedFinal.subject ?? ''), body: String(passedTested.messageText ?? passedFinal.body) })
          : null,
      };
      const saved = await query(
        `UPDATE operator_proposals
            SET proposal_json = jsonb_set(
                  CASE WHEN $3::jsonb IS NOT NULL
                         AND status IN ('pending', 'scheduled') AND reviewed_at IS NULL
                         AND NOT (proposal_json ? 'userSelection')
                         AND jsonb_typeof(proposal_json->'messages'->($4::int)) = 'object'
                       THEN jsonb_set(proposal_json, ARRAY['messages', $5::text], (proposal_json->'messages'->($4::int)) || $3::jsonb)
                       ELSE proposal_json END,
                  '{spamCheck}', $2::jsonb, true)
          WHERE id = $1::uuid
          RETURNING status, (status IN ('pending', 'scheduled') AND reviewed_at IS NULL) AS untouched, proposal_json`,
        [proposalRes.rows[0].id, JSON.stringify(spamCheck), regenPatch ? JSON.stringify(regenPatch) : null, regenIdx ?? 0, String(regenIdx ?? 0)],
      );
      if (saved.rows.length === 0) throw new Error('스팸 검사 결과를 저장할 제안 행이 없습니다');
      const liveStatus = String(saved.rows[0].status || '');
      const untouched = saved.rows[0].untouched === true;
      finalNoticeCopy = operatorFinalCopy(saved.rows[0].proposal_json, copyCtx)?.sent || finalNoticeCopy;

      // 스팸 결과 저장 + 상태 결정 (decideSpamOutcome 순수 정책)
      const outcome = decideSpamOutcome(finalResult, regenCount, spamRejectionPlaces(rejection), rejection);   // ★ C159 접수 거절이면 사유를 말한다
      await query(
        `UPDATE operator_proposals SET
           spam_test_status = $2, spam_test_retry_count = $3, spam_test_reasoning = $4
         WHERE id = $1::uuid`,
        [proposalRes.rows[0].id, finalResult, regenCount, outcome.reason],
      );

      if (outcome.hold) {
        // ★ 2026-11-01 B1-4 — 확인 중 · 검사 중 = 자동 발송만 보류(담당자 검토) · 운영자 정지 · 정지 알림 없음(차단 아님)
        // ★ 2026-11-02 E3-6 — 보류 전 발송 시각을 남긴다(결과가 나오면 회복이 그 시각 · 지났으면 다음 발송 창으로 되돌린다)
        await query(
          `UPDATE operator_proposals SET status = 'admin_review', auto_executed = false, scheduled_send_at = NULL, auto_execute_reason = $2,
                  proposal_json = jsonb_set(proposal_json, '{spamCheck,heldSendAt}', to_jsonb(scheduled_send_at), true)
           WHERE id = $1::uuid AND status = 'scheduled' AND reviewed_at IS NULL`,
          [proposalRes.rows[0].id, outcome.reason],
        );
        console.log(`[ContinuousOperator] ${operator.name} 스팸 검사 ${finalResult === 'pending' ? '진행 중' : finalResult === 'timeout' ? '결과 늦음(시간 초과)' : '확인 중'} → 자동 발송 보류(정지 없음 · 결과가 나오면 회복)`);
      } else if (outcome.status === 'admin_review') {
        // 끝내 통과 X → 담당자 검토 대기 (자동 발송 차단 + scheduled 해제, 자동 폐기 X)
        //   ★ Codex 1R — 검사 중 사람이 승인·중지했으면(reviewed_at · 상태 변경) 그 판단을 덮지 않고 정지·통지도 하지 않는다.
        const downgraded = await query(
          `UPDATE operator_proposals SET status = 'admin_review', auto_executed = false, scheduled_send_at = NULL, auto_execute_reason = $2
           WHERE id = $1::uuid AND status IN ('pending', 'scheduled') AND reviewed_at IS NULL
           RETURNING id`,
          [proposalRes.rows[0].id, outcome.reason],
        );
        if (downgraded.rows.length > 0 && finalResult === 'rejected') {
          // ★ 2026-11-06 C109 E5 — 보낼 수 없는 글자 = 그 회차만 멈추고 위치를 알린다(「스팸에 걸림」 아님 · 다시 검사로 안 풀린다)
          console.warn(`[ContinuousOperator] ${operator.name} 보낼 수 없는 글자 → 그 회차만 담당자 검토(운영자 멈춤 0)`);
          await notifyOperatorAdmins(operator, '[AI 자동마케팅] 이번 회차 검토 필요',
            `'${operator.name}' 자동마케팅 이번 회차를 보내지 않고 담당자 검토로 두었어요. ${outcome.reason}. 고친 뒤 제안 상세에서 승인해 주세요.`)
            .catch((e: any) => console.warn('[ContinuousOperator] 회차 검토 알림 경고:', e?.message));
        } else if (downgraded.rows.length > 0 && chosenFirst != null) {
          // ★ 1024 사람이 고른 첫 회차 안이 막혔다 — 그 회차만 멈추고 알린다(운영자는 그대로 · 다음 회차는 새 문안 3안을 검사한다)
          console.warn(`[ContinuousOperator] ${operator.name} 고른 첫 회차 안 스팸 미통과 → 그 회차만 담당자 검토`);
          await notifyOperatorAdmins(operator, '[AI 자동마케팅] 첫 회차 멈춤',
            `'${operator.name}' 보여 드린 문안이 스팸 검사에 걸려 첫 회차를 멈췄어요. 한줄로 자동마케팅 제안 상세에서 다른 안을 고르거나 고친 뒤 스팸 검사를 하고 승인해 주세요.`)
            .catch((e: any) => console.warn('[ContinuousOperator] 첫 회차 멈춤 알림 경고:', e?.message));
        } else if (downgraded.rows.length > 0) {
          console.warn(`[ContinuousOperator] ${operator.name} 스팸 미통과 (재생성 ${regenCount}회) → 그 회차만 담당자 검토(운영자 멈춤 0)`);
          // ★ 2026-11-02 엔진 재설계 E3-6 ② — 운영자 멈춤 0(옛: 스팸 미통과 = 자동마케팅 일시정지 · 검사 오탐 한 번이 운영을 세웠다) ·
          //   그 회차만 담당자 검토 + 안내 · 다음 회차는 새 글로 다시 검사한다.
          await notifyOperatorAdmins(operator, '[AI 자동마케팅] 이번 회차 검토 필요', isFixedCopy
            ? `'${operator.name}' 자동마케팅의 직접 쓰신 문안이 스팸필터를 통과하지 못해 이번 회차만 보내지 않고 담당자 검토로 두었어요. 문안을 고친 뒤 제안 상세에서 스팸 검사를 하고 승인해 주세요. 자동마케팅은 그대로 돌아가요.`
            : `'${operator.name}' 자동마케팅의 추천 문안 ${tested.length}안이 모두 스팸필터를 통과하지 못해 이번 회차만 보내지 않고 담당자 검토로 두었어요. 제안 상세에서 다른 안을 고르거나 고친 뒤 스팸 검사를 하고 승인할 수 있어요. 다음 회차는 새 문안으로 다시 검사해요.`).catch((e: any) => console.warn('[ContinuousOperator] 회차 검토 알림 경고:', e?.message));
        } else {
          console.warn(`[ContinuousOperator] ${operator.name} 스팸 미통과 — 검사 중 담당자가 이미 처리한 제안이라 상태·정지·통지를 바꾸지 않음`);
        }
      } else {
        console.log(`[ContinuousOperator] ${operator.name} 스팸 통과 (재생성 ${regenCount}회)`);
        // 자율 발송 예정(scheduled) → 담당자에 실문안 + 발송 정보(일시·타겟·비용)·정지 안내 (준비 시점 알림, 무과금 인증 라인)
        //   ★ Codex 1R — 아직 자동 발송 예정이고 사람이 손대지 않은 제안일 때만(검사 중 승인·중지됐으면 알림이 사실과 다르다)
        if (autoExecuteEligible && untouched && liveStatus === 'scheduled') {
          await sendAutoSendPrepNotice(operator, proposalRes.rows[0].id, finalNoticeCopy, scheduledSendAt, {
            recipientCount,
            costEstimate,
            channelLabel: channelForSpam,
            unitCost: Number(orchestratorResult.cost?.unitCost) || 0,
          }).catch((e: any) => console.warn('[ContinuousOperator] 준비 알림 경고:', e?.message));
        }
      }
    } catch (err: any) {
      console.warn(`[ContinuousOperator] 스팸테스트 오류:`, err?.message);
      // 스팸 검증 실패 = 자동 발송 금지. scheduled였으면 담당자 검토로 내림(미검증 발송 차단).
      if (autoExecuteEligible) {
        // ★ Codex 1R — 검사 결과 저장 실패도 여기로 온다(통과 안 번호 없이 자동 발송이 남지 않게). 사람이 손댄 제안은 덮지 않는다.
        await query(
          `UPDATE operator_proposals SET status = 'admin_review', auto_executed = false, scheduled_send_at = NULL,
             auto_execute_reason = '스팸 검증 오류. 담당자 검토 필요' WHERE id = $1::uuid AND status IN ('pending', 'scheduled') AND reviewed_at IS NULL`,
          [proposalRes.rows[0].id],
        ).catch(() => {});
      }
    }
  }

  // (검증 7일 게이팅 제거 — verification_* 컬럼은 보존하되 자율 발송 흐름에서 미사용. 스팸 통과만으로 'scheduled'.)

  // 10. ★ 2026-07-02 1단계: pending(수동 검토)으로 남은 새 추천 — 담당자 통지 문자 2건.
  //    자율 발송 자격 미달이면 그동안 아무 통지가 없어 담당자가 새 추천을 몰랐음. 통지 실패는 생성 흐름에 영향 X.
  //    Harold 2026-07-02: 승인 대기도 ①실제 발송될 문안 ②승인 안내(대상·비용) 2건으로 — 자율발송 예고와 같은 짜임.
  try {
    const curRes = await query(`SELECT status FROM operator_proposals WHERE id = $1::uuid`, [proposalRes.rows[0].id]);
    if (curRes.rows[0]?.status === 'pending') {
      if (finalNoticeCopy.trim()) {
        await notifyOperatorAdmins(operator, '[AI 자동마케팅] 추천 문안', finalNoticeCopy);
      }
      await notifyOperatorAdmins(
        operator,
        '[AI 자동마케팅] 승인 대기',
        buildPendingReviewNoticeBody({ operatorName: operator.name, recipientCount, costEstimate }),
      );
    }
  } catch (e: any) {
    console.warn('[ContinuousOperator] 승인 대기 통지 경고:', e?.message);
  }

  // ★ 2026-10-05 회차 기록 — 이 회차가 어떻게 끝났나(예약 · 승인 대기 · 보류)
  try {
    const st = await query(`SELECT status FROM operator_proposals WHERE id = $1::uuid`, [proposalRes.rows[0].id]);
    const s = String(st.rows[0]?.status || '');
    await appendRoundLog(operator.id, { outcome: s === 'scheduled' ? 'scheduled' : s === 'admin_review' ? 'held' : 'pending', count: recipientCount });
  } catch { /* 기록은 부가 정보 */ }

  // 11. Operator 통계 갱신
  await updateOperatorAfterRun(operator.id, operator.schedule, operator.scheduleTime, 1, autoExecuteEligible, roundAt);   // ★ 2026-11-02 다음 생성 = 이 회차 다음 회차(3-1 ①)

  console.log(`[ContinuousOperator] ${operator.name} 제안서 생성 완료 (${recipientCount}명 / ${costEstimate}원 / ${autoExecuteEligible ? '자동 실행' : 'pending'} / variants ${messages.length}건 / 정책 ${operator.deliveryPolicy})`);

  // 자율 발송 크레딧(continuous-operator-send)은 실제 발송 성공 시점에 1회 차감(멱등키 proposalId) — runAutoSendPass에서 처리.
  return mapRowToProposal(proposalRes.rows[0]);
}

// ★ D212+ 정책 (2026-05-23 Harold 명시): 담당자 정지 — AI 학습 통합
export async function adminStopProposal(
  companyId: string,
  proposalId: string,
  stopReason: { reason: 'spam_suspicion' | 'content_correction' | 'no_send' | 'other'; detail?: string },
): Promise<boolean> {
  // 회사 격리 + proposal 조회 (scheduled = 자율 발송 대기분도 정지 가능 — 정지 창)
  const r = await query(
    `SELECT id, proposal_json FROM operator_proposals
     WHERE id = $1::uuid AND company_id = $2::uuid AND status IN ('pending', 'admin_review', 'scheduled')`,
    [proposalId, companyId],
  );
  if (r.rows.length === 0) return false;

  // ★ 2026-10-25 원장 #28 — 학습 기록 = 실제로 나갈 안(보낼 안 · 혜택 치환 뒤 · 옛: 1안 원문) · 읽지 못하면 옛 값
  const proposal = r.rows[0];
  const finalForStop = await loadProposalFinalCopy(companyId, proposalId).catch(() => null);
  const messageBody = finalForStop?.body || proposal.proposal_json?.messages?.[0]?.body || proposal.proposal_json?.messages?.[0]?.message || '';

  // 정지 처리 — scheduled_send_at 해제로 발송 패스에서 제외
  // ★ 2026-09-27 한줄로 V2 R081 — 정지 가능한 상태일 때만 바꾼다(조건부 · 건수 확인). 옛: 확인 뒤 id만으로 덮어, 그 사이 발송 패스가
  //   'sending'으로 선점하면 화면은 '정지됨'인데 실제로는 발송됐다. 못 바꿨으면 정지 실패(학습도 남기지 않는다).
  const stopped = await query(
    `UPDATE operator_proposals SET
       status = 'admin_stopped',
       admin_response = 'stopped',
       admin_stop_reason = $2,
       scheduled_send_at = NULL,
       reviewed_at = NOW()
     WHERE id = $1::uuid AND company_id = $3::uuid AND status IN ('pending', 'admin_review', 'scheduled')
     RETURNING id`,
    [proposalId, JSON.stringify(stopReason), companyId],
  );
  if (stopped.rows.length === 0) return false;

  // 담당자 정지 사유 → ai_company_memory 학습 (다음 생성에 반영)
  await recordAdminStopLearning(companyId, proposalId, stopReason, messageBody);

  return true;
}

// (adminConfirmProposal 제거 — 2026-07-12 C-2: 프론트 호출 0건의 죽은 라우트 전용 함수였고,
//  검증 7일 게이팅 폐기로 verification_passed_days 누적도 죽은 카운터였다. 컬럼은 보존.)

async function updateOperatorAfterRun(
  operatorId: string,
  schedule: OperatorSchedule,
  scheduleTime: string,
  proposalIncrement: number,
  autoExecuted: boolean = false,
  /** ★ 2026-11-02 설계서 3-1 ① — 이 회차(시각)를 만들었거나 끝을 냈으면 그 다음 회차로(기준 = max(지금, 회차 + 1분)) · 없음 = 지금 기준(다시 시도) */
  afterRoundAt: Date | null = null,
): Promise<void> {
  // 지정 요일/날짜 반영 — 컬럼 미존재(ALTER 전) 환경에서도 안전하게 fallback
  let dow: number | null = null;
  let dom: number | null = null;
  let mon: number | null = null;
  let lead: number | null = null;
  try {
    const dayRes = await query(
      `SELECT schedule_day_of_week, schedule_day_of_month, schedule_month, auto_send_lead_minutes FROM continuous_operators WHERE id = $1::uuid`,
      [operatorId]
    );
    dow = dayRes.rows[0]?.schedule_day_of_week ?? null;
    dom = dayRes.rows[0]?.schedule_day_of_month ?? null;
    mon = dayRes.rows[0]?.schedule_month ?? null;
    lead = dayRes.rows[0]?.auto_send_lead_minutes ?? null;
  } catch { /* 컬럼 미존재 시 기존 동작 유지 */ }
  // ★ 2026-07-02 1단계 B: 다음 생성 = 다음 발송 희망 시각 − 준비시간 (같은 주기 재선정 없음 — computeNextGenerationRun이 보장)
  const ref = afterRoundAt ? new Date(Math.max(Date.now(), afterRoundAt.getTime() + 60_000)) : new Date();
  const nextRunAt = computeNextGenerationRun(schedule, scheduleTime, dow, dom, mon, resolveAutoSendLeadMinutes(lead), ref).nextRunAt;
  await query(
    `UPDATE continuous_operators SET
       last_run_at = NOW(),
       next_run_at = $2,
       total_proposals = total_proposals + $3,
       total_auto_executed = total_auto_executed + $4,
       updated_at = NOW()
     WHERE id = $1::uuid`,
    [operatorId, nextRunAt, proposalIncrement, autoExecuted ? 1 : 0]
  );
}

// ════════════════════════════════════════════════════════════════════
// 제안서 — 사용자 승인/거부
// ════════════════════════════════════════════════════════════════════

export async function listProposals(
  companyId: string,
  status: ProposalStatus | 'all' = 'pending',
  limit: number = 50,
  scopeUserId?: string | null,
): Promise<OperatorProposal[]> {
  // 만료 자동 처리 (조회 시점에 한 번 실행) · ★ 2026-10-25 원장 #20 검토 대기 · 리마인드도 같은 7일(승인 선점과 같은 판정)
  await query(
    `UPDATE operator_proposals SET status = 'expired'
     WHERE company_id = $1::uuid AND status IN ('pending', 'admin_review') AND expires_at < NOW()`,
    [companyId]
  );

  // ★ D227+ pending 조회 시 admin_review(스팸 미통과 담당자 검토 대기)도 함께 노출 — 담당자가 한 탭에서 처리
  const params: any[] = [companyId];
  let statusFilter = '';
  if (status !== 'all') {
    if (status === 'pending') {
      statusFilter = `AND p.status IN ('pending', 'admin_review', 'scheduled')`;
    } else {
      params.push(status);
      statusFilter = `AND p.status = $${params.length}`;
    }
  }
  // ★ 2026-07-09 노출 범위: scopeUserId 지정(비관리자)=본인이 만든 operator의 제안만 / null(관리자)=회사 전체.
  let ownerFilter = '';
  if (scopeUserId) { params.push(scopeUserId); ownerFilter = `AND o.created_by = $${params.length}::uuid`; }
  params.push(Math.min(limit, 200));
  const result = await query(
    `SELECT p.*, o.name AS operator_name, o.objective AS operator_objective, o.created_by AS operator_created_by,
            ${PROPOSAL_COPY_ROW_SQL}
     FROM operator_proposals p
     LEFT JOIN continuous_operators o ON p.operator_id = o.id
     WHERE p.company_id = $1::uuid ${statusFilter} ${ownerFilter}
     ORDER BY p.created_at DESC
     LIMIT $${params.length}`,
    params
  );
  // ★ 2026-10-08 (남지현 접수) 승인 화면 문안도 고객이 받는 모양으로 · ★ 2026-10-24 결함 1 — 화면이 흉내 내지 않는다:
  //   서버가 안마다 나가는 문안(operatorFinalCopy · 혜택 · 080 · 회신번호)과 보낼 안 번호 · 검사 상태를 싣는다.
  const ctxBy = new Map<string, Promise<OperatorCopyContext>>();
  // ★ 2026-11-18 C143 W4(Codex 구현 1R #1) — 안마다 예상 비용 = 그 안이 나가는 유형(LMS 로 올린 SMS 안 포함)의 회사 단가 × 대상 수(발송 차감과 같은 유형 · 화면은 계산하지 않는다)
  //   단가를 못 읽으면 싣지 않는다(화면 = 저장 금액 그대로 · 목록은 막지 않는다).
  //   단가 읽기 = 회차 예상 비용과 같은 칸(회차 companyInfo 의 cost_per_* · 부가세 기준 칸 없이) = 저장 금액 · 담당자 알림과 같은 기준.
  //   발송 직전 기록은 부가세 기준 칸까지 읽는다 = 이 카드 밖의 기존 차이(C143 범위 밖 기록 · 1118 실 PG 50 대 55).
  const unitCosts = await query(
    `SELECT cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao FROM companies WHERE id = $1::uuid`,
    [companyId],
  ).then((r) => (r.rows[0] ? getCompanyCosts(r.rows[0]) as Record<string, number> : null)).catch(() => null);
  return Promise.all(result.rows.map(async (row: any) => {
    const opKey = String(row.operator_id || '');
    if (!ctxBy.has(opKey)) ctxBy.set(opKey, proposalCopyContext(companyId, row).catch(() => ({ benefit: row.benefit_content ?? null, opt080: '', callback: '' })));
    const ctx = await ctxBy.get(opKey)!;
    const pj = row.proposal_json || {};
    const finalCopies = finalCopiesOf(pj, ctx);
    const finalIndex = proposalSendIndex(pj);
    const send = operatorFinalCopy(pj, ctx);
    const recheck = pj?.systemRecheck;
    // ★ 2026-11-06 C109 E6(Codex 설계 2R #2) — 나가는 글에 보낼 수 없는 글자 = 지문(통과 · 승인)보다 먼저 'rejected' + 위치(옛 승인 예약이 「통과」로 보이지 않게)
    const copyCheck: 'passed' | 'rechecking' | 'blocked' | 'rejected' | 'unchecked' | 'stale' | 'none' = !send ? 'none'
      : send.charIssue ? 'rejected'
        : (pj?.spamCheck?.fp === send.fingerprint || pj?.approvedFp === send.fingerprint) ? 'passed'
          : recheck && recheck.fp === send.fingerprint ? (recheck.result === 'blocked' ? 'blocked' : recheck.result === 'rejected' ? 'rejected' : recheck.result === 'unchecked' ? 'unchecked' : 'rechecking')
            : pj?.spamCheck?.fp ? 'stale' : 'none';
    // ★ C159 — 나가는 글의 글자 문제(charIssue)가 먼저 · 그 밖 = 다시 검사의 반려 문장(글자 반려 = 위치 · 접수 거절 = 사유)
    const copyCheckReason = copyCheck !== 'rejected' ? null
      : send?.charIssue ? operatorCharsReason(send.charIssue)
        : operatorRejectedReason(typeof recheck?.rejection === 'string' ? recheck.rejection : null);
    const mapped = mapRowToProposal(row);
    const finalCosts = unitCosts
      ? finalCopies.map((f) => { const u = f ? Number(unitCosts[f.msgType.toLowerCase()]) : NaN; return Number.isFinite(u) ? Math.round(u * mapped.recipientCount) : null; })
      : null;
    return { ...mapped, adOptOut: ctx.opt080, finalCopies, finalIndex, finalCosts, copyCheck, copyCheckReason };
  }));
}

/** ★ 2026-10-24 제안의 문안 문맥(혜택 · 080 · 실제 회신번호) — 회차 검사 · 발송과 같은 함수로 읽는다 */
async function proposalCopyContext(companyId: string, row: { created_by?: string | null; benefit_content?: string | null; cb_number?: string | null; cb_individual?: boolean | null }): Promise<OperatorCopyContext> {
  const opt080 = await getOpt080Number(row.created_by || null, companyId);
  const callback = await loadOperatorCallback(companyId, row.cb_individual ? null : String(row.cb_number || '').replace(/\D/g, ''));
  return { benefit: row.benefit_content ?? null, opt080, callback };
}
const PROPOSAL_COPY_ROW_SQL = `o.created_by, o.benefit_content, to_jsonb(o) ->> 'callback_number' AS cb_number,
       COALESCE((to_jsonb(o) ->> 'use_individual_callback')::boolean, false) AS cb_individual`;

/**
 * ★ 2026-10-25 원장 #28 — 이 제안의 「나가는 문안」(보낼 안 · 사람 편집 · 혜택 치환 · LMS 승격 · (광고) · 080 = 발송과 같은 함수).
 *   멈춤 링크 화면 · 담당자 정지 학습 기록이 쓴다(옛: 둘 다 1안 원문 · 혜택 치환 전).
 */
export async function loadProposalFinalCopy(companyId: string, proposalId: string): Promise<OperatorFinalCopy | null> {
  const c = await loadProposalCopy(companyId, proposalId);
  return c ? operatorFinalCopy(c.pj, c.ctx) : null;
}

/** ★ 2026-12-04 C177(R122 · 구현 1R #1) 이 제안에서 사람이 고친 글의 나가는 종류(카드 문안 검수 조건) — 회차 · 승인과 같은 문맥 · 같은 확정 함수 · 없음 = null */
export async function proposalTypedMsgType(companyId: string, proposalId: string, body: string): Promise<'SMS' | 'LMS' | 'MMS' | null> {
  const c = await loadProposalCopy(companyId, proposalId);
  return c ? operatorTypedMsgType(body, c.pj?.channel?.recommended, c.ctx) : null;
}

/** 제안 하나의 문안 재료(proposal_json · 문맥) — 회사 범위 · 없음 = null */
async function loadProposalCopy(companyId: string, proposalId: string): Promise<{ pj: any; ctx: OperatorCopyContext } | null> {
  const r = await query(
    `SELECT p.proposal_json, ${PROPOSAL_COPY_ROW_SQL}
       FROM operator_proposals p JOIN continuous_operators o ON o.id = p.operator_id
      WHERE p.id = $1::uuid AND p.company_id = $2::uuid`,
    [proposalId, companyId],
  );
  const row = r.rows[0];
  if (!row) return null;
  const pj = typeof row.proposal_json === 'string' ? JSON.parse(row.proposal_json) : row.proposal_json;
  return { pj, ctx: await proposalCopyContext(companyId, row) };
}

/** ★ 2026-10-24 안마다 나가는 문안(화면 · 목록 응답 · 승인 지문) */
export function finalCopiesOf(pj: any, ctx: OperatorCopyContext): Array<OperatorFinalCopy | null> {
  const msgs = Array.isArray(pj?.messages) ? pj.messages : [];
  return msgs.map((_: any, i: number) => operatorFinalCopyAt({ ...pj, userSelection: null }, i, ctx));
}

export async function approveProposal(
  companyId: string,
  proposalId: string,
  userId: string,
  // ★ 2026-07-09 문안 3안: 사용자가 고른 변형 index + (편집 시) 본문/제목.
  // ★ 2026-10-24 결함 9 — 고른 안은 필수(옛: 없으면 발송 때 무작위 표집) · fingerprint = 화면이 본 그 안의 나가는 문안 지문
  selection: { variantIndex: number; body?: string; subject?: string } | null,
  fingerprint?: string | null,
): Promise<{ ok: boolean; reason?: string; code?: string; finals?: Array<OperatorFinalCopy | null>; action?: 'sent' | 'skipped'; campaignId?: string; sentCount?: number }> {
  if (!selection || !Number.isInteger(selection.variantIndex) || selection.variantIndex < 0) {
    return { ok: false, reason: '보낼 안을 골라 주세요.' };
  }
  const cur = await query(
    `SELECT p.proposal_json, ${PROPOSAL_COPY_ROW_SQL}
       FROM operator_proposals p JOIN continuous_operators o ON o.id = p.operator_id
      WHERE p.id = $1::uuid AND p.company_id = $2::uuid`,
    [proposalId, companyId],
  );
  if (cur.rows.length === 0) return { ok: false, reason: '승인 가능한 상태가 아니거나 권한이 없는 제안서입니다.' };
  const pj = cur.rows[0].proposal_json || {};
  const ctx = await proposalCopyContext(companyId, cur.rows[0]);
  const finals = finalCopiesOf(pj, ctx);
  const shownFinal = finals[selection.variantIndex];
  if (!shownFinal) return { ok: false, reason: '보낼 안을 찾을 수 없어요. 목록을 새로 고쳐 주세요.' };
  // 화면이 본 뒤 혜택 · 080 · 회신번호가 바뀌었다 = 본 글 ≠ 나갈 글 → 승인하지 않고 지금 문안을 돌려준다(409)
  if (fingerprint !== shownFinal.fingerprint) {
    return { ok: false, code: 'FINAL_CHANGED', reason: '보여 드린 뒤 혜택이나 번호가 바뀌었어요. 바뀐 문안을 확인하고 다시 승인해 주세요.', finals };
  }
  const sel = {
    variantIndex: selection.variantIndex,
    ...(typeof selection.body === 'string' && selection.body.trim() ? { body: selection.body } : {}),
    ...(typeof selection.subject === 'string' ? { subject: selection.subject } : {}),
  };
  // 사람이 승인한 글의 지문 — 발송 관문이 「검사 통과 지문」 대신 이것을 본다(사람 판단 · 새 상태 0 · approveProposal 만 쓰는 칸)
  // ★ 2026-11-06 C109 D6(구조체크 S9) — 사람이 고친 본문 · 제목 = 막고 위치 안내(옛: 나가는 글 안전화가 조용히 지웠다)
  const editBlock = smsTextBlockReason([{ label: '본문', text: (sel as any).body ?? null }, { label: '제목', text: (sel as any).subject ?? null }]);
  if (editBlock) return { ok: false, code: 'UNSUPPORTED_CHARS', reason: editBlock };
  const approvedFinal = operatorFinalCopyAt({ ...pj, userSelection: sel }, sel.variantIndex, ctx);
  if (!approvedFinal || approvedFinal.placeholderLeft) {
    return { ok: false, reason: '문안에 혜택 자리가 남아 있어요. 혜택을 넣은 뒤 승인해 주세요.' };
  }
  // ★ 2026-11-06 C109 E5(P6) — 혜택 · 조립 뒤 글자 = 승인 지문을 남기기 전에 막는다(발송 관문 finalCopyCleared 와 같은 말)
  if (approvedFinal.charIssue) return { ok: false, code: 'UNSUPPORTED_CHARS', reason: operatorCharsReason(approvedFinal.charIssue) };
  // claim: pending/admin_review → sending. 백엔드에서 바로 발송(자동 경로와 동일)해 크레딧↔발송 원자성 확보.
  //   ★ 1024 결함 8 — 보관된 운영자의 제안은 선점하지 않는다(닫기와 승인이 엇갈려도 · 같은 문장)
  const claim = await query(
    `UPDATE operator_proposals SET
       status = 'sending',
       reviewed_by = $3::uuid,
       reviewed_at = NOW(),
       proposal_json = jsonb_set(jsonb_set(proposal_json, '{userSelection}', $4::jsonb, true), '{approvedFp}', to_jsonb($5::text), true)
     WHERE id = $1::uuid AND company_id = $2::uuid AND status IN ('pending', 'admin_review')
       AND EXISTS (SELECT 1 FROM continuous_operators o WHERE o.id = operator_proposals.operator_id AND o.status <> 'archived')
       -- ★ 2026-10-25 원장 #20 — 만료 판정을 선점 문장 안에(검토 · 리마인드 포함 · 옛: 만료 = 승인 대기만 · 조회 때만 → 몇 주 지난 검토 제안을 [승인]하면 나갔다)
       AND (expires_at IS NULL OR expires_at > NOW())
     RETURNING *`,
    [proposalId, companyId, userId, JSON.stringify(sel), approvedFinal.fingerprint]
  );
  if (claim.rows.length === 0) {
    const expired = await query(
      `UPDATE operator_proposals SET status = 'expired'
        WHERE id = $1::uuid AND company_id = $2::uuid AND status IN ('pending', 'admin_review') AND expires_at <= NOW()
        RETURNING id`,
      [proposalId, companyId],
    ).catch(() => ({ rows: [] as any[] }));
    if (expired.rows.length > 0) return { ok: false, reason: '만든 지 7일이 지나 만료된 제안이에요. 다음 회차 제안을 기다리거나 새로 받아 주세요.' };
    return { ok: false, reason: '승인 가능한 상태가 아니거나 권한이 없는 제안서입니다.' };
  }

  // 통계 갱신
  await query(
    `UPDATE continuous_operators SET total_approved = total_approved + 1, updated_at = NOW()
     WHERE id = $1::uuid`,
    [claim.rows[0].operator_id]
  );

  // ★ 2026-07-12 C-1: 야간 승인 = 즉시 발송 대신 다음 발송 가능 시각(오전 9시) 자율 발송 예약(광고 야간 전송 제한).
  //   userSelection · 사람 승인 지문은 이미 proposal_json에 병합돼 있어 예약 발송에도 그대로 반영된다.
  const nowApprove = new Date();
  // ★ 2026-11-02 설계서 3-2 B — 회차 승인 = 정한 시각(T)에 보낸다: 아직이면 T 예약 · 지났으면(화면이 확인 창으로 물었다) 지금 · 야간이면 다음 발송 창
  const roundTime = claim.rows[0].scheduled_send_at ? new Date(claim.rows[0].scheduled_send_at) : null;
  const atRound = roundTime && roundTime.getTime() > nowApprove.getTime() ? shiftToSendableHour(roundTime) : null;
  if (atRound || !isSendableHourKst(nowApprove, SEND_HOURS.start, SEND_HOURS.end)) {
    const sendAt = atRound ?? shiftToSendableHour(nowApprove);
    try {
      await query(
        `UPDATE operator_proposals SET status = 'scheduled', scheduled_send_at = $2
         WHERE id = $1::uuid AND status = 'sending'`,
        [proposalId, sendAt],
      );
    } catch (e: any) {
      // ★ 2026-08-05: "리마인드 아닌 scheduled는 오퍼레이터당 1건" 부분 UNIQUE 인덱스 위반(23505).
      //   INSERT만 막으면 이 경로가 남는다 — 야간 승인은 sending을 scheduled로 되돌리므로 같은 계약에 걸린다.
      //   이미 예약된 회차가 있는데 두 번째를 만들면 같은 회차에 두 번 나간다 → 승인을 거절한다.
      //   claim으로 이미 'sending'이 됐으므로 담당자 검토로 되돌린다(발송은 아직 없었다).
      const dup = e?.code === '23505' || String(e?.message || '').includes('ux_operator_proposals_one_scheduled');
      if (!dup) throw e;
      await query(
        `UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL,
           auto_execute_reason = '이미 예약된 발송이 있어 승인하지 않았습니다. 기존 예약 처리 후 다시 승인해 주세요'
         WHERE id = $1::uuid AND status = 'sending'`,
        [proposalId],
      ).catch((err: any) => console.warn('[ContinuousOperator] 승인 되돌리기 경고:', err?.message));
      // 위에서 올린 승인 카운트를 되돌린다 — 승인되지 않았으므로 통계가 그대로면 거짓이다.
      await query(
        `UPDATE continuous_operators SET total_approved = GREATEST(total_approved - 1, 0) WHERE id = $1::uuid`,
        [claim.rows[0].operator_id],
      ).catch(() => {});
      return { ok: false, reason: '이미 이번 회차 발송이 예약되어 있습니다. 기존 예약이 끝나거나 취소된 뒤 승인해 주세요.' };
    }
    const label = sendAt.toLocaleString('ko-KR', {
      timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    });
    return { ok: true, action: 'skipped', reason: atRound
      ? `승인했어요. 정한 시각(${label})에 보내요. 보내기 전에 안내 문자를 드려요. 그 전까지 「승인할 제안」의 회차 카드에서 [자동 발송 정지]로 멈출 수 있어요.`
      : `야간에는 광고 발송이 제한되어 지금은 발송하지 않습니다. ${label}에 자동 발송되도록 예약했습니다. 발송 전까지 「승인할 제안」의 회차 카드에서 [자동 발송 정지]로 멈출 수 있습니다.` };
  }

  // 발송 — dispatchProposalSend 공유. 발송 크레딧은 보내기 직전 1회(키 = 제안 · 적재 묶음).
  const r = await dispatchProposalSend(claim.rows[0]);
  return { ok: true, ...r };
}

/**
 * ★ 2026-10-24 Q6 — 혜택 · 회신번호를 고친 뒤 열린 제안(예약 · 승인 대기 · 검토)의 지금 문안을 시스템이 다시 검사한다.
 *   무료 · 화면 5회에 세지 않음 · 재생성 0 · 지금 지문이 이미 통과 지문이면 하지 않는다. 같은 토큰일 때만(CAS) 통과 지문을 쓴다 —
 *   발송 관문이 이 값을 본다. 막히면 그대로 둔다(관문이 그 회차를 멈추고 알린다 · 화면 칩 「검사한 뒤 혜택이 바뀌어 멈춤」).
 */
export async function recheckOpenProposals(operatorId: string, companyId: string): Promise<void> {
  const rows = await query(
    `SELECT p.id, p.proposal_json, ${PROPOSAL_COPY_ROW_SQL}
       FROM operator_proposals p JOIN continuous_operators o ON o.id = p.operator_id
      WHERE p.operator_id = $1::uuid AND p.company_id = $2::uuid AND p.status IN ('scheduled', 'pending', 'admin_review')`,
    [operatorId, companyId],
  );
  for (const row of rows.rows) {
    const pj = row.proposal_json || {};
    const ctx = await proposalCopyContext(companyId, row);
    const final = operatorFinalCopy(pj, ctx);
    // 관문을 이미 지나는 글(통과 지문 · 사람 승인 지문 · 혜택 자리 없는 옛 행)은 다시 검사하지 않는다 — 고친 값이 그 글을 바꾸지 않았다
    // ★ 2026-11-06 C109 E6 — 보낼 수 없는 글자가 있는 글 = 다시 검사해도 같은 반려(검사 0 · 목록 응답이 charIssue 로 rejected 를 보인다)
    if (!final || !final.body.trim() || final.placeholderLeft || final.charIssue || finalCopyCleared(pj, final).ok) continue;
    const token = randomUUID();
    const claimed = await query(
      `UPDATE operator_proposals
          SET proposal_json = jsonb_set(proposal_json, '{systemRecheck}', jsonb_build_object('token', $2::text, 'fp', $3::text, 'at', NOW()), true)
        WHERE id = $1::uuid AND status IN ('scheduled', 'pending', 'admin_review')
          AND (proposal_json->'systemRecheck' IS NULL
               OR proposal_json->'systemRecheck'->>'fp' IS DISTINCT FROM $3::text
               OR (proposal_json->'systemRecheck'->>'at')::timestamptz < NOW() - INTERVAL '10 minutes')
        RETURNING id`,
      [row.id, token, final.fingerprint],
    );
    if (claimed.rows.length === 0) continue;
    void (async () => {
      // ★ 2026-10-25 원장 #18 — 판정 셋(공용) · 검사 장애 = 다시 검사(상한) → 끝까지 장애면 「검사를 못 함」(unchecked) · 차단으로 적지 않는다
      const check = await spamVerdictWithRetry(() => autoSpamTestWithRegenerate({
        companyId, userId: row.created_by || companyId,
        callbackNumber: ctx.callback,
        messageType: final.msgType,
        subject: final.subject || undefined,
        variants: [{ variantId: String.fromCharCode(65 + final.variantIndex), messageText: final.body, subject: final.subject || undefined }],
        isAd: true,
        rejectNumber: ctx.opt080 || undefined,
        maxRetries: 0,
        stopOnFirstPass: true,
        budgetMs: TIMEOUTS.operatorSpamVariantsBudget,
        regenerateCallback: async () => null,
      }), { label: `ContinuousOperator Recheck ${row.id}` });
      const passed = check.verdict === 'pass';
      await query(
        passed
          ? `UPDATE operator_proposals
                SET proposal_json = jsonb_set(proposal_json, '{spamCheck}',
                      COALESCE(proposal_json->'spamCheck', '{}'::jsonb) || jsonb_build_object('fp', $3::text, 'passedIndex', $4::int), true) #- '{systemRecheck}'
              WHERE id = $1::uuid AND proposal_json->'systemRecheck'->>'token' = $2`
          : `UPDATE operator_proposals
                SET proposal_json = jsonb_set(proposal_json, '{systemRecheck}', (proposal_json->'systemRecheck') || $3::jsonb, true)
              WHERE id = $1::uuid AND proposal_json->'systemRecheck'->>'token' = $2`,
        // ★ 2026-11-01 B1-4 — 확인 중 · 검사 중 = 'checking'(화면 = 다시 검사 중 · 10분 뒤 다시 잡을 수 있다) · 장애만 'unchecked'
        // ★ 2026-11-06 C109 — 보낼 수 없는 글자 = 'rejected' + 사유(한 값 · 다시 검사 0)
        passed ? [row.id, token, final.fingerprint, final.variantIndex]
          : [row.id, token, JSON.stringify(check.verdict === 'rejected'
            ? { result: 'rejected', rejection: spamRejectionOf(check.variant) }
            : { result: check.verdict === 'blocked' ? 'blocked' : isSpamHold(check.verdict) ? 'checking' : 'unchecked' })],
      ).catch((e: any) => console.warn(`[ContinuousOperator Recheck] ${row.id} 결과 기록 경고:`, e?.message));
    })();
  }
}

export async function rejectProposal(
  companyId: string,
  proposalId: string,
  userId: string
): Promise<boolean> {
  const result = await query(
    `UPDATE operator_proposals SET
       status = 'rejected',
       reviewed_by = $3::uuid,
       reviewed_at = NOW()
     WHERE id = $1::uuid AND company_id = $2::uuid AND status IN ('pending', 'admin_review')
     RETURNING id, operator_id`,
    [proposalId, companyId, userId]
  );
  if (result.rows.length === 0) return false;

  await query(
    `UPDATE continuous_operators SET total_rejected = total_rejected + 1, updated_at = NOW()
     WHERE id = $1::uuid`,
    [result.rows[0].operator_id]
  );
  return true;
}

// ════════════════════════════════════════════════════════════════════
// ★ 2026-10-06 화면 스팸 검사(임은지 재오픈 `cmuqcxfib0b5bjnn409ij7ncl`)
//   「통과한 1안 말고 다른 추천 안이나 고친 문안도 스팸 검사를 할 수 있어야」. 자동 검사와 같은 검사(3사 테스트폰 실수신 · 무료)를
//   한 안만 · 재생성 없이 돌린다. 결과는 검사한 문안 글자와 함께 proposal_json.spamRetest.results 에 쌓고, 화면은 지금 문안과
//   글자까지 같은 결과만 붙인다. 승인 · 발송 규칙은 바꾸지 않는다(사람이 승인하면 지금처럼 나간다).
//   발신번호 · 080 = 실제 발송과 같은 값(기본 발신번호 · getOpt080Number). 제안마다 5회 · 동시에 하나(시작 표식 + 토큰).
//   시작 표식이 10분 넘게 남으면(검사 중 재기동) 다음 검사가 이어받는다 · 끝 기록은 자기 토큰일 때만 쓴다.
// ════════════════════════════════════════════════════════════════════
export async function startProposalSpamRetest(
  companyId: string,
  proposalId: string,
  userId: string,
  sel: { variantIndex: number; body?: string; subject?: string },
): Promise<{ ok: true; spamRetest: any } | { ok: false; reason: string; code?: string }> {
  const notTestable = '승인 전 제안에서만 스팸 검사를 할 수 있습니다.';
  const pRes = await query(
    `SELECT p.status, p.proposal_json, o.created_by, o.benefit_content,
            CASE WHEN COALESCE((to_jsonb(o) ->> 'use_individual_callback')::boolean, false) THEN NULL ELSE to_jsonb(o) ->> 'callback_number' END AS cb_number
       FROM operator_proposals p JOIN continuous_operators o ON o.id = p.operator_id
      WHERE p.id = $1::uuid AND p.company_id = $2::uuid`,
    [proposalId, companyId],
  );
  const row = pRes.rows[0];
  if (!row) return { ok: false, reason: '제안서를 찾을 수 없습니다.' };
  if (!['pending', 'admin_review'].includes(String(row.status))) return { ok: false, reason: notTestable };
  // ★ 2026-10-25 원장 #29 — 검사할 글 = 발송 CT(operatorFinalCopyAt · 고른 안 · 사람 편집 · 이모지 안전화 · 혜택 치환 · 90바이트 넘으면 장문).
  //   옛: resolveRetestCopy 가 따로 만들어(「발송 쪽을 바꾸면 여기도」) 장문 승격이 고쳤을 때만이라 안 고친 긴 단문 = 단문으로 검사 · 장문으로 나갔다.
  //   혜택 자리가 남은 입력은 그대로 거절한다(입력에 자리가 없으면 혜택 치환이 글을 바꾸지 않아, 화면이 입력 글자로 결과를 붙일 수 있다).
  const pj0 = row.proposal_json;
  const msg0 = Array.isArray(pj0?.messages) ? pj0.messages[sel.variantIndex] : null;
  if (!Number.isInteger(sel.variantIndex) || sel.variantIndex < 0 || !msg0) return { ok: false, reason: '검사할 문안을 찾을 수 없습니다.' };
  const rawBody = typeof sel.body === 'string' && sel.body.trim() !== '' ? String(sel.body) : String(msg0.body || msg0.message || '');
  const rawSubject = typeof sel.subject === 'string' ? sel.subject : String(msg0.subject || '');
  if (!rawBody.trim()) return { ok: false, reason: '문안이 비어 있어 검사할 수 없습니다.' };
  if (hasUneditedBenefitPlaceholder(rawBody) || hasUneditedBenefitPlaceholder(rawSubject)) {
    return { ok: false, reason: '혜택 자리가 남은 문안은 검사하지 않습니다. 문안 편집에서 혜택을 직접 넣은 뒤 검사해 주세요.' };
  }
  const callback = await loadOperatorCallback(companyId, row.cb_number);   // ★ 2026-10-07 고른 회신번호 · 없으면 기본 번호
  if (!callback) return { ok: false, reason: '기본 발신번호가 없어 검사할 수 없습니다. 발신번호를 등록해 주세요.' };
  const opt080 = await getOpt080Number(row.created_by || null, companyId);
  if (!opt080) return { ok: false, reason: OPT080_REQUIRED_TEXT };
  const final = operatorFinalCopyAt(
    { ...pj0, userSelection: { variantIndex: sel.variantIndex, body: sel.body, subject: sel.subject } },
    sel.variantIndex, { benefit: row.benefit_content ?? null, opt080, callback },
  );
  if (!final || !final.body.trim()) return { ok: false, reason: '문안이 비어 있어 검사할 수 없습니다.' };
  // ★ 2026-11-06 C109 D6(구조체크 S11) · E7 — 사람이 고친 글 = 막고 위치 안내 · 혜택 · 조립 뒤 글자 = 검사해도 같은 반려(검사 0 · 횟수 0)
  const editBlock = smsTextBlockReason([{ label: '본문', text: typeof sel.body === 'string' ? sel.body : null }, { label: '제목', text: typeof sel.subject === 'string' ? sel.subject : null }]);
  if (editBlock) return { ok: false, code: 'UNSUPPORTED_CHARS', reason: editBlock };
  if (final.charIssue) return { ok: false, code: 'UNSUPPORTED_CHARS', reason: operatorCharsReason(final.charIssue) };
  const copy = { body: final.body, subject: final.subject, msgType: final.msgType, srcBody: rawBody, srcSubject: rawSubject };

  // 횟수 · 동시 하나를 한 문장으로 잡는다(두 번 눌러도 하나만 선다)
  const token = randomUUID();
  const claim = await query(
    `UPDATE operator_proposals
        SET proposal_json = jsonb_set(proposal_json, '{spamRetest}',
              COALESCE(proposal_json->'spamRetest', '{}'::jsonb) || jsonb_build_object(
                'count', COALESCE((proposal_json #>> '{spamRetest,count}')::int, 0) + 1,
                'running', jsonb_build_object('token', $3::text, 'variantIndex', $4::int, 'startedAt', NOW())), true)
      WHERE id = $1::uuid AND company_id = $2::uuid AND status IN ('pending', 'admin_review')
        AND COALESCE((proposal_json #>> '{spamRetest,count}')::int, 0) < $5::int
        AND (proposal_json #> '{spamRetest,running}' IS NULL
             OR (proposal_json #>> '{spamRetest,running,startedAt}')::timestamptz < NOW() - INTERVAL '10 minutes')
      RETURNING proposal_json->'spamRetest' AS retest`,
    [proposalId, companyId, token, sel.variantIndex, PROPOSAL_SPAM_RETEST_LIMIT],
  );
  if (claim.rows.length === 0) {
    const now = await query(
      `SELECT status, proposal_json->'spamRetest' AS retest FROM operator_proposals WHERE id = $1::uuid AND company_id = $2::uuid`,
      [proposalId, companyId],
    );
    const cur = now.rows[0];
    if (!cur || !['pending', 'admin_review'].includes(String(cur.status))) return { ok: false, reason: notTestable };
    if (Number(cur.retest?.count || 0) >= PROPOSAL_SPAM_RETEST_LIMIT) {
      return { ok: false, code: 'SPAM_RETEST_LIMIT', reason: `이 제안의 스팸 검사 ${PROPOSAL_SPAM_RETEST_LIMIT}회를 모두 썼습니다.` };
    }
    return { ok: false, code: 'SPAM_RETEST_RUNNING', reason: '다른 문안을 검사하고 있습니다. 끝난 뒤 다시 눌러 주세요.' };
  }

  // 검사는 1~2분 걸린다 — 응답은 바로 하고 화면이 결과를 다시 읽는다
  void runProposalSpamRetest({
    proposalId, token, companyId, userId: row.created_by || userId, callback, opt080,
    variantIndex: sel.variantIndex, copy,
  }).catch((e: any) => console.warn('[ContinuousOperator] 화면 스팸 검사 예외:', e?.message));
  return { ok: true, spamRetest: claim.rows[0].retest };
}

async function runProposalSpamRetest(a: {
  proposalId: string; token: string; companyId: string; userId: string; callback: string; opt080: string;
  variantIndex: number; copy: { body: string; subject: string; msgType: 'SMS' | 'LMS' | 'MMS'; srcBody: string; srcSubject: string };
}): Promise<void> {
  let result = 'failed';
  let rejection: string | null = null;   // ★ 2026-11-06 C109 E7 — 반려 사유(판정과 한 값으로 쌓는다)
  let carriers: Array<{ carrier: string; result: string }> = [];
  try {
    // ★ 2026-10-25 원장 #19 — 결과 = 공용 판정(통과는 판정이 통과일 때만 · 검사 장애는 통과로 접지 않는다) · 사람이 누른 검사라 다시 검사는 하지 않는다
    const r = await autoSpamTestWithRegenerate({
      companyId: a.companyId,
      userId: a.userId,
      callbackNumber: a.callback,
      messageType: a.copy.msgType,
      subject: a.copy.subject || undefined,
      variants: [{ variantId: String.fromCharCode(65 + a.variantIndex), messageText: a.copy.body, subject: a.copy.subject || undefined }],
      isAd: true,
      rejectNumber: a.opt080,
      maxRetries: 0,
      stopOnFirstPass: true,
    });
    const v = r.variants?.[0];
    const verdict = spamVerdictOf(v as any, Number(r.totalTestCount ?? 1));
    result = verdict === 'pass' ? 'pass' : verdict === 'blocked' ? 'blocked' : verdict === 'rejected' ? 'rejected' : (v?.spamResult && v.spamResult !== 'pass' ? v.spamResult : 'failed');
    if (verdict === 'rejected') rejection = spamRejectionOf(v);
    carriers = (v?.carrierResults || []).map((c) => ({ carrier: c.carrier, result: c.result }));
  } catch (e: any) {
    console.warn('[ContinuousOperator] 화면 스팸 검사 오류:', e?.message);
  }
  // 검사한 글(나가는 글) + 화면이 보낸 입력 글(화면이 입력 글자로도 결과를 붙인다 · 이모지 안전화로 글자가 달라져도)
  const entry = {
    variantIndex: a.variantIndex, body: a.copy.body, subject: a.copy.subject, srcBody: a.copy.srcBody, srcSubject: a.copy.srcSubject,
    ...toSpamCheckRecord(result === 'rejected' ? { spamResult: 'rejected', rejection } : result), carriers, at: new Date().toISOString(),
  };
  await query(
    `UPDATE operator_proposals
        SET proposal_json = jsonb_set(proposal_json #- '{spamRetest,running}', '{spamRetest,results}',
              COALESCE(proposal_json #> '{spamRetest,results}', '[]'::jsonb) || jsonb_build_array($3::jsonb), true)
      WHERE id = $1::uuid AND proposal_json #>> '{spamRetest,running,token}' = $2`,
    [a.proposalId, a.token, JSON.stringify(entry)],
  ).catch((e: any) => console.warn('[ContinuousOperator] 화면 스팸 검사 기록 경고:', e?.message));
}

/** 기본 발신번호(발송 dispatchProposalSend 와 같은 조건 = is_default) · 없으면 '' — 스팸 검사가 실제 발송 번호로 검사하게 */
async function loadDefaultCallback(companyId: string): Promise<string> {
  const r = await query(
    `SELECT regexp_replace(phone, '[^0-9]', '', 'g') AS phone FROM callback_numbers WHERE company_id = $1 AND is_default = true LIMIT 1`,
    [companyId],
  );
  return String(r.rows[0]?.phone || '');
}

/** ★ 2026-10-07 자동 마케팅 회신번호 = 고른 번호(없으면 회사 기본 번호) — 스팸 검사 · 발송이 같은 번호를 쓴다 */
async function loadOperatorCallback(companyId: string, chosen: string | null | undefined): Promise<string> {
  const c = String(chosen || '').replace(/\D/g, '');
  return c || loadDefaultCallback(companyId);
}

/** ★ 2026-10-07 회신번호 칸 2개(callback_number · use_individual_callback)가 준비됐는가 — DDL 전이면 저장만 503 */
let operatorCallbackColumnsReady = false;
async function hasOperatorCallbackColumns(): Promise<boolean> {
  if (operatorCallbackColumnsReady) return true;
  const r = await query(
    `SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_name = 'continuous_operators' AND column_name IN ('callback_number', 'use_individual_callback')`,
  );
  operatorCallbackColumnsReady = (Number(r.rows[0]?.n) || 0) === 2;
  return operatorCallbackColumnsReady;
}

/**
 * ★ 2026-10-07 (임은지 접수) 자동 마케팅 회신번호 검사 — callbackNumber null = 회사 기본 번호.
 *   등록 번호만 받는다(만든 사람 기준 배정 판정 = 발송 워커와 같은 CT). 개별 회신이면 번호 칸은 비운다.
 *   등록 전에 부른다 — 칸이 없거나 번호가 틀리면 등록(차감) 전에 멈춘다.
 */
export async function checkOperatorCallback(
  companyId: string, creatorId: string | null, input: { callbackNumber?: unknown; useIndividualCallback?: unknown },
): Promise<{ callbackNumber: string | null; useIndividualCallback: boolean }> {
  if (!(await hasOperatorCallbackColumns())) {
    throw new Error('DB 마이그레이션 필요: continuous_operators callback_number column does not exist');
  }
  const individual = input.useIndividualCallback === true;
  const cb = individual ? '' : String(input.callbackNumber || '').replace(/\D/g, '');
  // ★ 2026-10-20 시연 회사 = 등록 검사 건너뜀(발송 경로 `chosenCb && !demo` 와 같은 판정) — 시드 회신번호가 010-0 대역(callback-spec 규격 위반)이라 등록 집합에서 빠진다 · 발송 0 은 적재 최후 방어가 지킨다
  if (cb && !(await isDemoCompany(companyId))) {
    const u = creatorId ? await query(`SELECT user_type FROM users WHERE id = $1::uuid`, [creatorId]) : { rows: [] as any[] };
    const registered = await getRegisteredCallbackSet(companyId, callbackAssignmentUserId(u.rows[0]?.user_type, creatorId) || undefined);
    if (!registered.has(cb)) throw new OperatorCallbackError('등록된 발신번호만 회신번호로 고를 수 있어요. 발신번호 관리에서 등록해 주세요.');
  }
  return { callbackNumber: cb || null, useIndividualCallback: individual };
}

export class OperatorCallbackError extends Error {}

/**
 * ★ 2026-10-24 한 줄 질문 ⑤의 사실 — 기본 번호 · 이 사람이 쓸 수 있는 등록 번호(검사 · 발송이 보는 함수 그대로).
 *   기본 번호가 있으면 후보는 보지 않는다(발송이 기본 번호를 쓴다). 후보는 숫자만 · 중복 0.
 */
export async function listOperatorCallbackChoices(companyId: string, creatorId: string | null): Promise<{ defaultNumber: string | null; candidates: string[] }> {
  const def = await loadDefaultCallback(companyId);
  if (def) return { defaultNumber: def, candidates: [] };
  const u = creatorId ? await query(`SELECT user_type FROM users WHERE id = $1::uuid`, [creatorId]) : { rows: [] as any[] };
  const set = await getRegisteredCallbackSet(companyId, callbackAssignmentUserId(u.rows[0]?.user_type, creatorId) || undefined);
  const candidates = [...new Set([...set].map((x) => String(x).replace(/\D/g, '')).filter(Boolean))].sort();
  return { defaultNumber: null, candidates };
}

/** 수정용 — 그 오퍼레이터를 만든 사람 기준으로 검사한다(발송 때 배정 판정과 같은 사람) · 없는 오퍼레이터 = null */
export async function checkOperatorCallbackFor(
  companyId: string, operatorId: string, input: { callbackNumber?: unknown; useIndividualCallback?: unknown },
): Promise<{ callbackNumber: string | null; useIndividualCallback: boolean } | null> {
  const own = await query(`SELECT created_by FROM continuous_operators WHERE id = $1::uuid AND company_id = $2::uuid`, [operatorId, companyId]);
  if (own.rows.length === 0) return null;
  return checkOperatorCallback(companyId, own.rows[0].created_by || null, input);
}

/** 화면이 검사 진행 · 결과를 다시 읽는다(회사 범위) */
export async function readProposalSpamRetest(companyId: string, proposalId: string): Promise<any | undefined> {
  const r = await query(
    `SELECT proposal_json->'spamRetest' AS retest FROM operator_proposals WHERE id = $1::uuid AND company_id = $2::uuid`,
    [proposalId, companyId],
  );
  return r.rows.length === 0 ? undefined : (r.rows[0].retest || null);
}

// ════════════════════════════════════════════════════════════════════
// Worker — 매일 09:00 KST에 활성 Operator 처리
// ════════════════════════════════════════════════════════════════════

let workerRunning = false;

export async function runOperatorWorker(): Promise<{ processed: number; failed: number }> {
  if (workerRunning) {
    console.log('[ContinuousOperator Worker] 이미 실행 중 — skip');
    return { processed: 0, failed: 0 };
  }
  workerRunning = true;

  let processed = 0;
  let failed = 0;

  try {
    // ★ 2026-11-02 엔진 재설계 E2-3 — 발송 패스는 자기 주기 · 자기 가드(runAutoSendPassTick · 1분)로 뺐다(옛 m107: 이 함수 앞에서 돌아
    //   제안 생성이 길어지면 다음 분 발송까지 건너뛰었다). 제안 생성 = 회사 줄 · 줄끼리 동시(회사 안 차례).
    const dueRes = await query(
      `SELECT id, company_id FROM continuous_operators
       WHERE ${OPERATOR_GENERATE_STATUS_SQL}
         AND (next_run_at IS NULL OR next_run_at <= NOW())
       ORDER BY next_run_at NULLS FIRST
       LIMIT 100`
    );

    await runCompanyLanes(dueRes.rows as Array<{ id: string; company_id: string }>, (r) => String(r.company_id), OPERATOR_GENERATE_CONCURRENCY, async (row) => {
      try {
        await generateProposalForOperator(row.id);
        processed++;
      } catch (err: any) {
        failed++;
        console.error(`[ContinuousOperator Worker] ${row.id} 처리 실패:`, err?.message || err);
        // ★ 2026-10-25 R8 — 함수 밖으로 던져진 실패도 다음 시각을 민다(옛: 그대로 두어 1분마다 다시 집었다 · AI · 스팸 검사 반복)
        await query(
          `UPDATE continuous_operators SET next_run_at = NOW() + INTERVAL '30 minutes', updated_at = NOW()
            WHERE id = $1::uuid AND (next_run_at IS NULL OR next_run_at <= NOW())`,
          [row.id],
        ).catch((e2: any) => console.warn(`[ContinuousOperator Worker] ${row.id} 다음 시각 밀기 경고:`, e2?.message));
      }
    });

    if (dueRes.rows.length > 0) {
      console.log(`[ContinuousOperator Worker] 처리 완료 — ${processed} 성공 / ${failed} 실패`);
    }
    // ★ 2026-10-05 승인 기간 끝나기 하루 전 = 요약 + 다음 승인 요청 1통(신뢰 설계 §2-6)
    await runApprovalRenewalNotices().catch((e: any) => console.error('[ContinuousOperator Approval] 갱신 안내 예외:', e?.message || e));

  } finally {
    workerRunning = false;
  }

  return { processed, failed };
}

/** ★ 2026-11-02 E2-3 — 보낼 때가 된 예약 제안 · 생성 중인 운영자의 제안은 LIMIT 앞에서 뺀다(검사 · 안내 전에 선점 · 검토로 내리기 0) */
/**
 * ★ 2026-11-02 설계서 §16 G5 — 발송 패스 고르기 = 회사마다 가장 이른 회차 하나(대표) · 작은 회차(받는 분 1만 이하) 먼저 · 그다음 이른 순.
 *   옛: 오래된 순 LIMIT 20 을 차례로 = 한 회사의 큰 회차(대상 적재 한 문장)가 끝날 때까지 다른 회사 회차가 모두 기다렸다.
 *   이번 패스에서 이미 집은 회차 · 지금 보내는 회사는 LIMIT 앞에서 뺀다(같은 회사 회차 둘을 동시에 보내지 않는다 = 예산 · 선점 회사 안 차례).
 */
export const OPERATOR_SEND_SMALL_MAX = 10000;
export async function dueScheduledProposals(
  limit: number, excludeOperators: string[], excludeIds: string[] = [], excludeCompanies: string[] = [],
): Promise<{ rows: Array<{ id: string; company_id: string }> }> {
  return query(
    `SELECT r.id, r.company_id FROM (
       SELECT DISTINCT ON (company_id) id, company_id, scheduled_send_at, COALESCE(recipient_count, 0) AS rc
         FROM operator_proposals
        WHERE status = 'scheduled' AND scheduled_send_at IS NOT NULL AND scheduled_send_at <= NOW()
          AND operator_id <> ALL($2::uuid[])
          AND NOT (id = ANY($3::uuid[]))
          AND NOT (company_id = ANY($4::uuid[]))
        ORDER BY company_id, scheduled_send_at ASC, id
     ) r
     ORDER BY (r.rc <= ${OPERATOR_SEND_SMALL_MAX}) DESC, r.scheduled_send_at ASC, r.id
     LIMIT $1`,
    [limit, excludeOperators, excludeIds, excludeCompanies],
  );
}

/** ★ §16 G5 — 발송 패스 줄 수(회사끼리 동시 · 회사 안 차례 · PG 풀 20 을 엔진 줄 전체가 나눠 쓴다) · 패스 예산 */
export const OPERATOR_SEND_CONCURRENCY = 2;
export const OPERATOR_SEND_PASS_BUDGET_MS = 50_000;

/** ★ 2026-11-02 E2-3 — 발송 패스 자기 가드(제안 생성과 따로 · 1분 주기) */
let sendPassRunning = false;
export async function runAutoSendPassTick(): Promise<void> {
  if (sendPassRunning) return;
  sendPassRunning = true;
  try {
    await recoverHeldProposals().catch((e: any) => console.error('[ContinuousOperator Recover] 보류 회차 회복 예외:', e?.message || e));
    await deliverRecoveryNotices().catch((e: any) => console.error('[ContinuousOperator Recover] 회복 안내 예외:', e?.message || e));
    await runAutoSendPass();
    // ★ 2026-11-02 설계서 3-2 D — 회차 안내(사람이 승인해 예약된 회차 = 발송 전 안내 · 승인 대기 회차 = 「승인하지 않으면 보내지 않아요」 · 회차마다 한 통)
    await deliverRoundNotices().catch((e: any) => console.error('[ContinuousOperator Notice] 회차 안내 예외:', e?.message || e));
    // ★ 2026-11-02 §16 G3 — 자동마케팅 밀림 경보(발송 패스 · 제안 생성 · 원인 하나 한 통)
    await checkOperatorLag().catch((e: any) => console.error('[ContinuousOperator Lag] 밀림 감시 예외:', e?.message || e));
  } catch (e: any) {
    console.error('[ContinuousOperator AutoSend] 패스 예외:', e?.message || e);
  } finally {
    sendPassRunning = false;
  }
}

/** ★ 2026-11-02 E3-6 — 확인 중 · 검사 중으로 검토에 둔 회차를 이 시간까지 결과를 기다린다(넘으면 사람 판단 · 안내 한 번) */
export const HELD_RECOVERY_GIVEUP_HOURS = 6;
const COMPANY_AUTO_SQL = `COALESCE(c.cdp_auto_execute_enabled, false) AND COALESCE((to_jsonb(pl) ->> 'advanced_access_enabled')::boolean, pl.plan_code IN ('ENTERPRISE', 'BUSINESS'), false)`;

/** 회복 회차의 발송 시각 = 보류 전 시각(아직 오지 않았으면) · 지났으면 다음 발송 창 */
export function restoredSendAt(heldSendAt: Date | null, now: Date): Date {
  if (heldSendAt && heldSendAt.getTime() > now.getTime() + 60_000) return heldSendAt;
  const soon = new Date(now.getTime() + 60_000);
  return isSendableHourKst(soon, SEND_HOURS.start, SEND_HOURS.end) ? soon : shiftToSendableHour(soon);
}

/**
 * ★ 2026-11-02 엔진 재설계 E3-6 ① — 확인 중 · 검사 중으로 담당자 검토에 둔 회차 = 그 회차가 기다린 검사(spamCheck.results[].testId)를 다시 읽는다.
 *   생성 중인 운영자(E2-3)의 회차 · 사람이 손댄 회차(reviewed_at)는 건드리지 않는다.
 *   통과 = 그 안의 검사 지문으로 자율 자격을 지금 다시 판정(운영자 행 FOR UPDATE · 회사 행 FOR SHARE · 같은 판정 isWithinApprovalWindow + 회사 자율)
 *     → 자격 있음 = 예약으로 되돌림(restoredAt) · 없음 = 검토 그대로 / 막힘 · 장애 · 6시간 넘게 결과 없음 = 검토 그대로.
 *   ★ Codex 구현 1R — 후보 = 제안 id 순 회전 커서(R12 · 결과를 기다리는 앞 50건이 뒤에서 통과한 회차를 막지 않는다) ·
 *     담당자 안내 = 결말과 같은 문장에 안내 원장(recovery.notice)으로 남기고 보내기는 deliverRecoveryNotices(실패 = 다음 패스 · 3번 · R14).
 */
const _heldRecoveryCursor = createScanCursor();
export const HELD_RECOVERY_BATCH = 50;
/** 시험 전용. */
export function resetHeldRecoveryCursor(): void { _heldRecoveryCursor.reset(); }
export async function recoverHeldProposals(): Promise<{ restored: number; settled: number }> {
  const out = { restored: 0, settled: 0 };
  const rows = await query(
    `SELECT p.id, p.operator_id, p.company_id, p.created_at, p.proposal_json->'spamCheck' AS sc
       FROM operator_proposals p
      WHERE p.status = 'admin_review' AND p.reviewed_at IS NULL
        AND (p.spam_test_status IN ('pending', 'unconfirmed')
             -- ★ 2026-11-20 C148 T1 — 시간 초과 보류 = 보류 갈래가 heldSendAt 을 남긴 회차만(배포 전 timeout 회차 = 미통과 갈래 · heldSendAt 없음 · 이미 안내됨 = 손대지 않는다)
             OR (p.spam_test_status = 'timeout' AND p.proposal_json->'spamCheck' ? 'heldSendAt'))
        AND p.proposal_json->'spamCheck'->'recovery' IS NULL
        AND p.operator_id <> ALL($1::uuid[])
        AND ($2::uuid IS NULL OR p.id > $2::uuid)
      ORDER BY p.id
      LIMIT ${HELD_RECOVERY_BATCH}`,
    [[...generatingOperators.keys()], _heldRecoveryCursor.after],
  );
  _heldRecoveryCursor.advance(rows.rows.map((r: any) => String(r.id)), HELD_RECOVERY_BATCH);
  for (const row of rows.rows as Array<{ id: string; operator_id: string; company_id: string; created_at: Date; sc: any }>) {
    try {
      const tested = (Array.isArray(row.sc?.results) ? row.sc.results : []).filter((r: any) => r?.testId && r?.fp);
      // 옛 회차(검사 id 를 남기기 전) = 사람 판단 그대로 · 안내 0
      if (tested.length === 0) { await markRecovery(row.id, 'legacy', null); continue; }
      const read = await Promise.all(tested.map(async (r: any) => {
        const o = await readSpamTestOutcome(String(r.testId));
        return { index: Number(r.index), fp: String(r.fp), testId: String(r.testId), outcome: o.outcome, lateOpen: o.lateOpen };
      }));
      // ★ 2026-11-20 C148 §7 A — 결말마다 안별 결과도 다시 읽은 값으로(카드 칩 = 지금 결과)
      const refreshed = refreshHeldResults(row.sc?.results, read);
      const pass = read.filter((x) => x.outcome === 'pass').sort((a, b) => a.index - b.index)[0];
      if (pass) {
        const r = await restoreHeldProposal(row, pass, refreshed);
        out.settled++;
        if (r === 'restored') out.restored++;
        continue;
      }
      // ★ 2026-11-20 C148 T1 — 닫힌 지 10분 안의 장애(시간 초과 줄) · 막힘 = 늦은 보고가 아직 통과로 고칠 수 있다 → 기다림(1120 실측 = 1 ~ 2분 뒤 통과)
      const waiting = read.some((x) => isSpamHold(x.outcome) || ((x.outcome === 'error' || x.outcome === 'blocked') && x.lateOpen));
      const old = Date.now() - new Date(row.created_at).getTime() >= HELD_RECOVERY_GIVEUP_HOURS * 60 * 60 * 1000;
      if (waiting && !old) continue;
      // ★ 2026-11-22 C159(D3-2 · 설계 Codex 2R) — 종결할 때 **안마다** 본다: 장애로 닫힌 검사가 접수 거절이면 그 안 = 반려 + 사유.
      //   회차 결말을 합친 뒤에 보면 다른 안이 차단인 회차에서 사유가 사라지고 그 안이 「검사 중」으로 남는다. 결말의 차례는 그대로(통과 > 기다림 > 차단 > 그 밖).
      //   기다리는 회차는 여기 오지 않는다(매 분 큐 표를 읽지 않는다).
      const settledRead = await Promise.all(read.map(async (x) => ({ ...x, rejection: x.outcome === 'error' ? await spamGatewayRejectionOf(x.testId) : null })));
      const settledResults = refreshHeldResults(row.sc?.results, settledRead);
      const heldRejection = settledRead.find((x) => x.rejection)?.rejection ?? null;
      const result = waiting ? 'late' : read.some((x) => x.outcome === 'blocked') ? 'blocked' : 'error';
      const name = await operatorNameOf(row.operator_id);
      if (await markRecovery(row.id, result, {
        title: '[AI 자동마케팅] 이번 회차 검토 필요',
        body: result === 'late'
          ? `'${name}' 이번 회차 스팸 검사 결과가 ${HELD_RECOVERY_GIVEUP_HOURS}시간 넘게 나오지 않아 담당자 검토로 두었어요. 제안 상세에서 다시 검사하거나 승인해 주세요.`
          : result === 'error' && heldRejection
            ? heldRejectedNotice(name, heldRejection)   // ★ C159 — 접수 거절 안이 있으면 사유를 말한다(「결과를 받지 못해」가 아니다)
          : result === 'error'
            // ★ 2026-11-20 C148 T1 — 막힌 안 없이 결과를 못 받음 = 「통과하지 못해」라고 쓰지 않는다(옛 문자가 직원에게 차단으로 읽혔다)
            ? `'${name}' 이번 회차 스팸 검사 결과를 받지 못해 담당자 검토로 두었어요. 제안 상세에서 다시 검사하거나 승인해 주세요. 자동마케팅은 그대로 돌아가요.`
            : `'${name}' 이번 회차 문안이 스팸필터를 통과하지 못해 담당자 검토로 두었어요. 제안 상세에서 다른 안을 고르거나 고친 뒤 스팸 검사를 하고 승인해 주세요. 자동마케팅은 그대로 돌아가요.`,
      }, query, settledResults)) out.settled++;
    } catch (err: any) {
      // R8 — 예상 밖 실패 = 종결 표식(매 분 다시 집지 않는다 · 회차는 이미 담당자 검토라 사람 길이 남아 있다)
      console.error(`[ContinuousOperator Recover] ${row.id} 회복 실패 → 담당자 검토 그대로:`, err?.message || err);
      await markRecovery(row.id, 'error', null).catch(() => false);
    }
  }
  return out;
}

type RecoveryNotice = { title: string; body: string } | null;
/** 안내 원장 값(보낼 것 = sentAt null · attempts 0 · 없으면 null) */
const noticeJson = (n: RecoveryNotice) => (n ? JSON.stringify({ title: n.title, body: n.body, attempts: 0, sentAt: null }) : null);

/** 회복 결말 표식(한 번만 · 표식이 있으면 회복이 다시 보지 않는다) + 안내 원장(같은 문장) */
async function markRecovery(
  proposalId: string, result: string, notice: RecoveryNotice,
  run: (sql: string, params?: any[]) => Promise<{ rows: any[] }> = query,
  /** ★ 2026-11-20 C148 §7 A — 다시 읽은 안별 결과(refreshHeldResults · null = 그대로) */
  results: any[] | null = null,
): Promise<boolean> {
  const r = await run(
    `UPDATE operator_proposals
        SET proposal_json = jsonb_set(proposal_json, '{spamCheck}',
              COALESCE(proposal_json->'spamCheck', '{}'::jsonb) || ${heldResultsPatch(4)} || jsonb_build_object('recovery',
                jsonb_strip_nulls(jsonb_build_object('at', NOW(), 'result', $2::text, 'notice', $3::jsonb))), true)
      WHERE id = $1::uuid AND status = 'admin_review' AND reviewed_at IS NULL AND proposal_json->'spamCheck'->'recovery' IS NULL
      RETURNING id`,
    [proposalId, result, noticeJson(notice), results ? JSON.stringify(results) : null],
  );
  return r.rows.length > 0;
}

/** ★ 2026-11-20 C148 §7 A — spamCheck 에 안별 결과를 덮는 조각($n = 결과 배열 JSON · NULL = 덮지 않음) */
const heldResultsPatch = (n: number) => `(CASE WHEN $${n}::jsonb IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('results', $${n}::jsonb) END)`;

async function operatorNameOf(operatorId: string): Promise<string> {
  const r = await query(`SELECT name FROM continuous_operators WHERE id = $1::uuid`, [operatorId]);
  return String(r.rows[0]?.name || '자동마케팅');
}

async function loadOperatorForNotice(operatorId: string): Promise<ContinuousOperator | null> {
  const r = await query(`SELECT * FROM continuous_operators WHERE id = $1::uuid`, [operatorId]);
  return r.rows[0] ? mapRowToOperator(r.rows[0]) : null;
}

/**
 * 통과한 보류 회차 되돌리기 — 한 트랜잭션: 운영자 행 FOR UPDATE · 회사 행 FOR SHARE → 자격 판정(운영자 켜짐 + (회사 자율 또는 승인 기간)) →
 *   자격 있음 = 예약 + 통과 안 · 지문 · restoredAt(운영자당 예약 1건 계약 안에서) / 없음 = 통과 안 · 지문만 남기고 검토 그대로.
 *   결말과 담당자 안내 원장을 같은 문장에 쓴다(보내기 = deliverRecoveryNotices).
 */
async function restoreHeldProposal(
  row: { id: string; operator_id: string; company_id: string; sc: any },
  pass: { index: number; fp: string },
  /** ★ 2026-11-20 C148 §7 A — 다시 읽은 안별 결과(refreshHeldResults · null = 그대로) */
  results: any[] | null = null,
): Promise<'restored' | 'review'> {
  const resultsJson = results ? JSON.stringify(results) : null;
  return withTransaction(async (run) => {
    const op = (await run(`SELECT status, approved_until, approval_meta, name FROM continuous_operators WHERE id = $1::uuid FOR UPDATE`, [row.operator_id])).rows[0];
    const co = (await run(
      `SELECT (${COMPANY_AUTO_SQL}) AS company_auto FROM companies c LEFT JOIN plans pl ON pl.id = c.plan_id WHERE c.id = $1::uuid FOR SHARE OF c`,
      [row.company_id],
    )).rows[0];
    const name = String(op?.name || '자동마케팅');
    const sendAt = restoredSendAt(row.sc?.heldSendAt ? new Date(row.sc.heldSendAt) : null, new Date());
    const meta = typeof op?.approval_meta === 'string' ? JSON.parse(op.approval_meta) : op?.approval_meta;
    const eligible = String(op?.status || '') === 'active'
      && (co?.company_auto === true || isWithinApprovalWindow(op?.approved_until ? new Date(op.approved_until) : null, meta?.windowStart ?? null, sendAt));
    const keepPass = (n: number) => `COALESCE(proposal_json->'spamCheck', '{}'::jsonb) || ${heldResultsPatch(n)} || jsonb_build_object('passedIndex', $2::int, 'fp', $3::text`;
    if (eligible) {
      const label = sendAt.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
      const up = await run(
        `UPDATE operator_proposals
            SET status = 'scheduled', scheduled_send_at = $4::timestamptz, auto_executed = true, spam_test_status = 'pass',
                auto_execute_reason = '스팸 검사 결과가 늦게 나와 통과 · 자동 발송 다시 예약',
                proposal_json = jsonb_set(proposal_json, '{spamCheck}', ${keepPass(6)},
                  'restoredAt', NOW(), 'recovery', jsonb_build_object('at', NOW(), 'result', 'restored', 'notice', $5::jsonb)), true)
          WHERE id = $1::uuid AND status = 'admin_review' AND reviewed_at IS NULL AND proposal_json->'spamCheck'->'recovery' IS NULL
            AND NOT EXISTS (SELECT 1 FROM operator_proposals o2
                             WHERE o2.operator_id = operator_proposals.operator_id AND o2.status = 'scheduled'
                               AND COALESCE(o2.proposal_json->'meta'->>'is_reminder', 'false') <> 'true')
          RETURNING id`,
        [row.id, pass.index, pass.fp, sendAt, noticeJson({
          title: '[AI 자동마케팅] 자동 발송 다시 예약',
          body: `'${name}' 이번 회차 스팸 검사 결과가 늦게 나와 통과했어요. ${label}에 자동으로 보내요. 보내기 전까지 「승인할 제안」의 회차 카드에서 [자동 발송 정지]로 멈출 수 있어요.`,
        }), resultsJson],
      );
      if (up.rows.length > 0) return 'restored' as const;
    }
    const why = eligible ? '이미 다음 회차가 예약돼 있어 이 회차는 자동으로 보내지 않았어요' : '자동 발송 승인 기간이 아니라 자동으로 보내지 않았어요';
    await run(
      `UPDATE operator_proposals
          SET spam_test_status = 'pass',
              proposal_json = jsonb_set(proposal_json, '{spamCheck}', ${keepPass(5)},
                'recovery', jsonb_build_object('at', NOW(), 'result', 'pass_review', 'notice', $4::jsonb)), true)
        WHERE id = $1::uuid AND status = 'admin_review' AND reviewed_at IS NULL AND proposal_json->'spamCheck'->'recovery' IS NULL`,
      [row.id, pass.index, pass.fp, noticeJson({
        title: '[AI 자동마케팅] 검사 통과 · 승인 필요',
        body: `'${name}' 이번 회차 스팸 검사는 통과했지만 ${why}. 제안 상세에서 확인하고 승인해 주세요.`,
      }), resultsJson],
    );
    return 'review' as const;
  });
}

/** 회복 안내 보내기 한 회차 수 · 시도 상한(안내 한 통 꼴) */
export const RECOVERY_NOTICE_BATCH = 50;
export const RECOVERY_NOTICE_MAX_ATTEMPTS = 3;
/**
 * ★ Codex 구현 1R(R14) — 회복 결말의 담당자 안내 원장(spamCheck.recovery.notice)을 보낸다: 시도 잡기(attempts + 1) → 적재 → 성공 기록(sentAt).
 *   실패 = 다음 패스(3번) · 3번 다 실패 = 운영 경보(그 운영자 · 원인 하나). 원장은 결말과 같은 문장에서 생겼다(결말만 남고 안내가 사라지는 갈래 0).
 */
export async function deliverRecoveryNotices(): Promise<number> {
  const rows = await query(
    `SELECT p.id, p.operator_id, p.company_id, p.proposal_json->'spamCheck'->'recovery'->'notice' AS n
       FROM operator_proposals p
      WHERE p.proposal_json->'spamCheck'->'recovery'->'notice' IS NOT NULL
        AND p.proposal_json->'spamCheck'->'recovery'->'notice'->>'sentAt' IS NULL
        AND COALESCE((p.proposal_json->'spamCheck'->'recovery'->'notice'->>'attempts')::int, 0) < ${RECOVERY_NOTICE_MAX_ATTEMPTS}
      ORDER BY p.id
      LIMIT ${RECOVERY_NOTICE_BATCH}`,
  );
  let sent = 0;
  for (const row of rows.rows as Array<{ id: string; operator_id: string; company_id: string; n: any }>) {
    const path = `'{spamCheck,recovery,notice}'`;
    const result = await sendNoticeOnce({
      claim: async () => (await query(
        `UPDATE operator_proposals
            SET proposal_json = jsonb_set(proposal_json, ${path},
                  (proposal_json #> ${path}) || jsonb_build_object('attempts', COALESCE((proposal_json #>> '{spamCheck,recovery,notice,attempts}')::int, 0) + 1), true)
          WHERE id = $1::uuid AND proposal_json #>> '{spamCheck,recovery,notice,sentAt}' IS NULL
            AND COALESCE((proposal_json #>> '{spamCheck,recovery,notice,attempts}')::int, 0) < $2
          RETURNING id`,
        [row.id, RECOVERY_NOTICE_MAX_ATTEMPTS],
      )).rows.length > 0,
      enqueue: async () => {
        const op = await loadOperatorForNotice(row.operator_id);
        if (!op) return true;   // 운영자가 없다 = 보낼 곳 없음(마감)
        return notifyOperatorAdmins(op, String(row.n?.title || '[AI 자동마케팅] 안내'), String(row.n?.body || ''));
      },
      finalize: async () => (await query(
        `UPDATE operator_proposals
            SET proposal_json = jsonb_set(proposal_json, '{spamCheck,recovery,notice,sentAt}', to_jsonb(NOW()), true)
          WHERE id = $1::uuid AND proposal_json #>> '{spamCheck,recovery,notice,sentAt}' IS NULL
          RETURNING id`,
        [row.id],
      )).rows.length > 0,
    });
    if (result === 'sent') { sent++; continue; }
    if (result === 'enqueue_failed' && Number(row.n?.attempts || 0) + 1 >= RECOVERY_NOTICE_MAX_ATTEMPTS) {
      void sendSystemAlert({
        companyId: row.company_id,
        dedupKey: `operator-recovery-notice-giveup:${row.operator_id}`,
        message: `자동마케팅 회차 회복 안내를 ${RECOVERY_NOTICE_MAX_ATTEMPTS}번 보내지 못했습니다(담당자 번호 · 문자 큐 확인 · 회차 상태는 화면에 있습니다). operator=${row.operator_id}`,
      }).catch(() => undefined);
    }
  }
  return sent;
}

// ════════════════════════════════════════════════════════════════════
// 자율 발송 패스 — scheduled_send_at(준비+lead) 도달 제안서를 직접발송 파이프라인으로 발송
// ════════════════════════════════════════════════════════════════════

export async function runAutoSendPass(limit: number = 20): Promise<{ sent: number; skipped: number }> {
  let sent = 0;
  let skipped = 0;
  // ★ 2026-08-04 리마인드 되살림 — 보류기의 격리 장치 3종(매 패스 admin_stopped 수렴 · due 제외 ·
  //   sendScheduledProposal 차단)을 전부 제거했다. 보류 사유(1차 수신자 원장 없음)가 해소됐는데 장치가
  //   하나라도 남으면 "예약은 되는데 다음 패스가 전부 정지시키는" 반쪽 되살림이 된다(Codex 1R-b).
  //   옛 형식(코호트 정보 없는 배포 전 예약분)은 dispatch 코호트 분기가 primary_campaign_id 부재로
  //   취소+통지하므로 1차 미수신자에게 나갈 길은 그대로 닫혀 있다 — fail-closed는 그 한 곳이 소유한다.
  // ★ 2026-11-02 §16 G5 — 줄 풀(기다림 없음): 빈 줄마다 회사 대표 하나를 골라 바로 보내고, 한 줄이 끝나면 그 자리에 다음을 넣는다.
  //   큰 회차 하나가 대상 적재로 오래 걸려도 다른 줄은 계속 돈다(옛: 차례 처리 = 큰 회차 하나 뒤에 전 회사가 줄을 섰다).
  //   이번 패스에서 집은 회차는 다시 집지 않는다(고른 회차는 모든 갈래에서 상태가 바뀐다 · 굶김 0 · 예산 = 새로 집기만 멈춤).
  const passStartedAt = Date.now();
  const tried: string[] = [];
  const inFlight = new Map<string, Promise<void>>();
  let picked = 0;
  const sendOne = async (id: string): Promise<void> => {
    try {
      const r = await sendScheduledProposal(id);
      if (r === 'sent') sent++; else skipped++;
    } catch (err: any) {
      skipped++;
      console.error(`[ContinuousOperator AutoSend] ${id} 발송 실패:`, err?.message || err);
      // ★ 2026-10-25 R8 — 예상 밖 실패 = 담당자 검토로 옮긴다(옛: 예약 그대로 두어 1분마다 다시 집었다) · 보내는 중으로 넘어간 행은 멈춘 발송 마감이 받는다
      await query(
        `UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = '발송 준비 오류. 담당자 검토'
          WHERE id = $1::uuid AND status = 'scheduled'`,
        [id],
      ).catch((e2: any) => console.warn(`[ContinuousOperator AutoSend] ${id} 검토 옮기기 경고:`, e2?.message));
    }
  };
  // ★ §16 G5 Codex 구현 1R #2 — 고르기가 던져도 보내는 중인 줄이 다 끝난 뒤에 패스를 놓는다(줄 표 = 이 패스 안에만 있다 · tick 가드가 먼저 풀리면 다음 패스가 같은 회사를 또 집는다)
  try {
    while (picked < limit * 10 && Date.now() - passStartedAt < OPERATOR_SEND_PASS_BUDGET_MS) {
      if (inFlight.size >= OPERATOR_SEND_CONCURRENCY) { await Promise.race(inFlight.values()); continue; }
      const due = await dueScheduledProposals(1, [...generatingOperators.keys()], tried, [...inFlight.keys()]);
      const row = due.rows[0];
      if (!row) {
        if (inFlight.size === 0) break;
        await Promise.race(inFlight.values());
        continue;
      }
      tried.push(String(row.id));
      picked++;
      const co = String(row.company_id);
      inFlight.set(co, sendOne(String(row.id)).finally(() => { inFlight.delete(co); }));
    }
  } finally {
    await Promise.allSettled(inFlight.values());
  }
  // 'sending' 정지 복구 — 매 패스 점검: campaign_id 있으면 'sent' 마감, 없고 claim 후 노후면 'admin_review'(자동 재발송 X).
  await reconcileStuckSending().catch((e: any) => console.error('[ContinuousOperator AutoSend] 정지 복구 예외:', e?.message || e));
  // ★ 2026-08-04(R4): 변화 축 회차 마감 대조 — 캠페인 종결을 확인한 뒤에만 스냅샷을 전진시킨다.
  //   크래시로 마커만 남아도 이 패스가 매번 다시 본다(마커가 durable이라 수렴).
  await settlePendingCycleSnapshots().catch((e: any) => console.error('[ContinuousOperator Settle] 마감 대조 예외:', e?.message || e));
  // ★ 2026-08-05: 정산 대조 — 발송은 나갔는데 차감이 확정되지 않은 제안을 상태와 무관하게 다시 본다.
  //   마커가 durable이라 크래시로도 잃지 않는다(회차 스냅샷 대조와 같은 형태).
  await settlePendingCharges().catch((e: any) => console.error('[ContinuousOperator Charge] 정산 대조 예외:', e?.message || e));
  await releaseUnsentSendCharges().catch((e: any) => console.error('[ContinuousOperator Charge] 되돌림 예외:', e?.message || e));
  // ★ 2026-08-04 2R(#3·c): 크래시로 '스팸 검증 중'에 잔존한 리마인드 대조 — 자동 발송으로는 못 넘어가지만
  //   (admin_review = due 밖) 사유가 영원히 "검증 중"이면 화면이 거짓말이다. 10분 넘은 행을 확인 요청으로 전환+통지.
  await sweepStaleSpamPendingReminders().catch((e: any) => console.error('[ContinuousOperator Sequence] 검증 잔존 대조 예외:', e?.message || e));

  if (picked > 0) {
    console.log(`[ContinuousOperator AutoSend] ${sent} 발송 / ${skipped} 스킵 · 회차 ${picked} · ${Date.now() - passStartedAt}ms`);
  }
  return { sent, skipped };
}

/**
 * ★ 2026-08-04 — 캠페인 실수신 번호 단일 문. settle(변화 축 회차 마감)과 리마인드 코호트가 같은 문을 쓴다.
 *
 * 원천 = 발송 큐(MySQL) `dest_no`, `app_etc1` = campaigns.id(직접발송 경로 실측 — direct-send-worker).
 * LOG 월 경계: 발송월과 지금월 두 기준으로 테이블을 합쳐 본다 — 리마인드 창(최대 30일)이 월을 넘으면
 * 행이 발송월 LOG에 있는데 지금월만 보면 통째로 놓친다(리마인드 확인 5의 함정).
 * `dest_no` 하이픈 정규화 후 PG 쪽(regexp_replace 숫자만)과 같은 기준으로 다시 숫자만 남긴다.
 * ⛔ 보호 영역 파일은 읽기만 — 테이블 해석은 sms-queue CT(getCampaignSmsTables) 재사용.
 */
export async function readCampaignQueuedPhones(
  companyId: string,
  campaignId: string,
  camp: { send_config?: any; created_by?: string | null; ref_date?: any },
  // ★ 리마인드 전용 — 성공 코드(SUCCESS_CODES)만. "1차를 받은 분"이 계약이라 실패·대기 번호에 리마인드가
  //   가면 받은 적 없는 리마인드다(이 기능의 금기 — Codex 1R). settle은 미지정(큐 적재 = 발송 경계 유지).
  //   export 소비처 = routes/ai.ts 리마인드 명단 화면(발송과 같은 코호트 — 보여준 수 = 나가는 수).
  opts?: { successOnly?: boolean },
): Promise<string[]> {
  const refDates = [camp.ref_date ? new Date(camp.ref_date) : new Date(), new Date()];
  const tableSet = new Set<string>();
  for (const rd of refDates) {
    for (const t of await getCampaignSmsTables(companyId, rd, camp.created_by || undefined, camp.send_config)) {
      tableSet.add(t);
    }
  }
  // ⛔ selectFields에 DISTINCT 금지 — smsSelectAll이 앞에 `_sms_table` 리터럴 컬럼을 붙여
  //   `SELECT 'T' AS _sms_table, DISTINCT ...`가 되면 MySQL 문법 오류다(Codex 1R 적발). 중복은 아래 Set이 제거.
  const where = opts?.successOnly
    ? `app_etc1 = ? AND status_code IN (${SUCCESS_CODES.join(', ')})`
    : 'app_etc1 = ?';
  const rows = await smsSelectAll(
    Array.from(tableSet), `REPLACE(dest_no, '-', '') AS phone`, where, [campaignId],
  );
  return Array.from(new Set(
    rows.map((x: any) => String(x.phone || '').replace(/\D/g, '')).filter((p: string) => p.length > 0),
  ));
}

/**
 * ★ 2026-08-04(R4) — 변화 축 회차 마감 대조 패스.
 *
 * "발송이 실제로 나갔는가"를 캠페인 종결로 확인한 뒤에만 스냅샷을 전진시킨다. 큐 수락 시점에
 * 전진시키면 발송 큐 장애로 전량 실패해도 변화가 소진돼 다음 회차에 조용히 사라진다(Codex).
 * 스냅샷 상태 ↔ 캠페인 결과는 두 진실이라 대조 워커가 잇는다(6원칙 ③).
 *
 * 마커 = proposal_json.meta.cycleSnapshotPending (발송 커밋 마커 campaign_id와 같은 UPDATE에서 심는다).
 * 판정:
 *  - 'completed' → 발송 큐 실수신 번호(dest_no, app_etc1 = 캠페인 id)로 **그 사람들만** 갱신 → 마커 해제.
 *    부분 실패는 자동으로 정확하다 — 큐에 실린 번호만 갱신되고 못 받은 사람의 변화는 남는다.
 *  - 'failed' · 'cancelled' → 갱신 없이 마커 해제 — 안 알린 변화는 다음 회차에 그대로 남는다.
 *  - 그 외(진행 중) → 대기(다음 패스 재확인).
 * 처리 실패는 마커가 남아 다음 패스가 재시도한다(수렴) — 조용히 잃지 않는다.
 * 보호 영역 파일(direct-send-*)은 **읽기만** 한다 — 쓰기는 스냅샷 표와 제안 마커뿐.
 */
async function settlePendingCycleSnapshots(): Promise<void> {
  let rows: any[] = [];
  try {
    // ⛔ 2026-08-04 2R(F4): 종결 상태만 집는다. 상태 무관 LIMIT이면 진행 중 20건이 자리를 차지해
    //   뒤의 종결 캠페인이 영구 미처리된다(기아) — 종결 전 행은 아예 안 뽑으면 기아 자체가 불가능하다.
    const r = await query(
      `SELECT p.id, p.company_id, p.operator_id, p.campaign_id,
              c.status AS campaign_status, c.send_config, c.created_by,
              COALESCE(c.sent_at, c.scheduled_at, c.created_at) AS ref_date
         FROM operator_proposals p
         JOIN campaigns c ON c.id = p.campaign_id
        WHERE p.campaign_id IS NOT NULL
          AND COALESCE(p.proposal_json->'meta'->>'cycleSnapshotPending', 'false') = 'true'
          AND c.status IN ('completed', 'failed', 'cancelled')
          -- ★ 2026-10-25 원장 #2 — 마지막 시도 10분 뒤에 다시 본다 · 미시도 우선 → 오래 안 해본 순(정산 패스와 같은 꼴 ·
          --   옛: 순서 없는 LIMIT 20 + 「완료인데 수신번호 0건」 행이 표식을 영구 유지해 20건이 쌓이면 뒤 행 영영 미처리)
          AND (p.proposal_json->'meta'->>'cycleSnapshotAttemptAt' IS NULL
               OR p.proposal_json->'meta'->>'cycleSnapshotAttemptAt' < to_char((NOW() AT TIME ZONE 'UTC') - INTERVAL '10 minutes', 'YYYY-MM-DD"T"HH24:MI:SS'))
        ORDER BY p.proposal_json->'meta'->>'cycleSnapshotAttemptAt' ASC NULLS FIRST, p.id
        LIMIT 20`,
    );
    rows = r.rows;
  } catch (e: any) {
    console.warn('[ContinuousOperator Settle] 대기 제안 조회 경고:', e?.message);
    return;
  }
  for (const row of rows) {
    await stampMetaAttempt(row.id, 'cycleSnapshotAttemptAt').catch((e: any) =>
      console.warn(`[ContinuousOperator Settle] ${row.id} 시도 시각 기록 경고:`, e?.message));
    try {
      const st = String(row.campaign_status || '');
      if (st === 'completed') {
        // 실수신 번호 — 리마인드 코호트와 같은 단일 문(readCampaignQueuedPhones).
        const phones = await readCampaignQueuedPhones(row.company_id, row.campaign_id, row);
        if (phones.length === 0) {
          // ⛔ 2R(F5): completed인데 큐에 행이 없다 = 실패가 증명된 게 아니라 조회 축이 어긋난 불확정 상태다.
          //   마커를 지우면 재시도 근거가 사라진다 — 유지하고 매 패스 경고한다(잔존이 남는 한 재경보 = 수렴,
          //   LESSONS 감시 원칙). LOG 이동 지연이면 다음 패스에 잡히고, 축 결함이면 경고가 사람을 부른다.
          console.warn(`[ContinuousOperator Settle] ${row.id} completed인데 큐 수신번호 0건 — 마커 유지·재시도(조회 축 확인 필요)`);
          // ★ 1025 #2 — 로그만이 아니라 사람에게(조회 축이 어긋나면 다음 회차에 같은 분들이 다시 잡힌다)
          void sendSystemAlert({ companyId: row.company_id, dedupKey: `cycle-snapshot-zero:${row.id}`, message: `자동마케팅 제안 ${row.id} 캠페인 ${row.campaign_id} 완료인데 큐 수신번호 0건 — 회차 마감 보류(조회 축 확인 필요 · 다음 회차 중복 대상 가능)` });
          continue;
        }
        const adv = await advanceCycleSnapshotForPhones(row.operator_id, row.company_id, phones);
        console.log(`[ContinuousOperator Settle] ${row.id} 회차 마감 — 수신 ${phones.length}명 · 스냅샷 갱신 ${adv.updated}건`);
      } else if (st === 'failed' || st === 'cancelled') {
        console.log(`[ContinuousOperator Settle] ${row.id} 캠페인 ${st} — 스냅샷 미전진(변화가 다음 회차에 남는다)`);
      } else {
        continue;   // queued·sending·scheduled — 아직 종결 전
      }
      await query(
        `UPDATE operator_proposals SET proposal_json = (proposal_json #- '{meta,cycleSnapshotPending}') #- '{meta,cycleSnapshotAttemptAt}'
          WHERE id = $1::uuid`,
        [row.id],
      );
    } catch (e: any) {
      console.warn(`[ContinuousOperator Settle] ${row.id} 마감 경고(다음 패스 재시도):`, e?.message);
    }
  }
}

/**
 * ★ 2026-08-05 — 정산 대기 마커 해제. **차감이 확정된 순간에만** 부른다(해제 지점은 이 함수 하나뿐).
 * 회차 스냅샷 마커 해제와 같은 idiom(#- 경로 삭제).
 */
async function clearChargePendingMarker(proposalId: string): Promise<void> {
  await query(
    `UPDATE operator_proposals
        SET proposal_json = (proposal_json #- '{meta,chargePending}') #- '{meta,chargeAttemptAt}'
      WHERE id = $1::uuid`,
    [proposalId],
  );
}

/**
 * ★ 2026-08-05(Codex 2R high) — 정산 시도 시각 기록. **시도 직전에** 남긴다.
 * 대조 패스가 정렬 없이 LIMIT만 걸면, 영구 실패한 행 20건이 앞자리를 계속 차지해 뒤에 쌓인
 * 미정산 발송은 한 번도 시도되지 않는다(기아). 시도한 행을 뒤로 밀어 차례가 돌게 한다.
 * 실패·크래시로 갱신이 끊겨도 마커 자체는 남아 의무가 사라지지 않는다.
 * ⛔ UTC로 고정해 저장한다 — 세션 시간대에 따라 오프셋이 달라지면 문자열 정렬이 시간순과 어긋난다.
 */
async function stampMetaAttempt(proposalId: string, key: 'chargeAttemptAt' | 'cycleSnapshotAttemptAt'): Promise<void> {
  // ★ 2026-10-25 원장 #2 — 정산 패스 · 회차 마감 패스가 같은 시도 시각 표식을 쓴다(키만 다르다 · 두 벌 0)
  await query(
    `UPDATE operator_proposals
        SET proposal_json = jsonb_set(
              jsonb_set(COALESCE(proposal_json, '{}'::jsonb), '{meta}', COALESCE(proposal_json->'meta', '{}'::jsonb)),
              ARRAY['meta', $2::text], to_jsonb(NOW() AT TIME ZONE 'UTC'))
      WHERE id = $1::uuid`,
    [proposalId, key],
  );
}

/**
 * ★ 2026-08-05 — 정산 대조 패스(Codex 1R high). 발송은 나갔는데 차감이 확정되지 않은 제안을
 * **상태와 무관하게** 다시 본다. 종전 구조는 정산을 발송 상태에 얹어, 복구 패스가 상태를 먼저
 * 바꾸는 순간(sending → sent) 회수 근거가 사라졌다 — 그 사이 실패·중단이면 무과금이 영구 확정됐다.
 *
 * 마커 = proposal_json.meta.chargePending (발송 커밋 마커 campaign_id와 같은 UPDATE에서 심는다).
 * 같은 멱등키로 재시도하므로 이미 빠진 건은 duplicate로 즉시 확정되고 **중복 차감은 0**이다.
 * 확정되면 마커를 지우고, 확정되지 않으면 마커가 남아 다음 패스가 또 본다(수렴 — 조용히 잃지 않는다).
 */
async function settlePendingCharges(): Promise<void> {
  let rows: any[] = [];
  try {
    const r = await query(
      `SELECT p.id, p.company_id, p.operator_id, o.created_by
         FROM operator_proposals p
         LEFT JOIN continuous_operators o ON o.id = p.operator_id
        WHERE p.campaign_id IS NOT NULL
          AND COALESCE(p.proposal_json->'meta'->>'chargePending', 'false') = 'true'
          -- ★ 2026-09-27 한줄로 V2 R196 — 마지막 시도 10분 뒤에 다시 본다(옛: 매 패스 같은 행의 proposal_json을 다시 썼다 · 크레딧 부족 회사).
          --   UTC ISO 문자열 비교(아래 정렬과 같은 형식) — 미시도(NULL)는 바로 본다.
          AND (p.proposal_json->'meta'->>'chargeAttemptAt' IS NULL
               OR p.proposal_json->'meta'->>'chargeAttemptAt' < to_char((NOW() AT TIME ZONE 'UTC') - INTERVAL '10 minutes', 'YYYY-MM-DD"T"HH24:MI:SS'))
        -- ⛔ 정렬 없이 LIMIT만 걸면 영구 실패 20건이 앞자리를 계속 차지해 뒤에 쌓인 미정산 발송이
        --   한 번도 시도되지 않는다(Codex 2R high · 기아). 미시도 우선 → 오래 안 해본 순.
        --   UTC ISO 고정 문자열이라 사전순 = 시간순이고, 캐스팅이 없어 형식 오류로 패스가 죽지 않는다.
        ORDER BY p.proposal_json->'meta'->>'chargeAttemptAt' ASC NULLS FIRST
        LIMIT 20`,
    );
    rows = r.rows;
  } catch (e: any) {
    console.warn('[ContinuousOperator Charge] 정산 대기 조회 경고:', e?.message);
    return;
  }
  for (const row of rows) {
    // 시도 시각을 **먼저** 남긴다 — 실패하든 이 자리에서 프로세스가 죽든 그 행은 뒤로 밀리고
    //   다음 행이 차례를 얻는다. 마커 자체는 그대로라 의무는 사라지지 않는다.
    await stampMetaAttempt(row.id, 'chargeAttemptAt').catch((e: any) =>
      console.warn(`[ContinuousOperator Charge] ${row.id} 시도 시각 기록 경고:`, e?.message));
    try {
      const settled = await deductCreditSafe({
        companyId: row.company_id,
        cost: getCreditCost('continuous-operator-send'),
        source: 'continuous-operator-send',
        createdBy: row.created_by || row.company_id,
        idempotencyKey: `continuous-operator-send:${row.id}`,
        capUnit: { id: row.operator_id, at: new Date() },   // ★ 1229 C218 한 달 최대
      });
      if (settled) {
        await clearChargePendingMarker(row.id);
        console.log(`[ContinuousOperator Charge] ${row.id} 정산 확정 — 마커 해제`);
      } else {
        console.warn(`[ContinuousOperator Charge] ${row.id} 정산 미확정 — 마커 유지·다음 패스 재시도([CREDIT] 로그 확인)`);
      }
    } catch (e: any) {
      console.warn(`[ContinuousOperator Charge] ${row.id} 정산 경고(다음 패스 재시도):`, e?.message);
    }
  }
}

/**
 * ★ 2026-10-24 X2 되돌림 — 보내기 직전에 걷은 회차 발송 크레딧 중, 그 시도의 적재 묶음으로 만든 캠페인이 없고
 *   제안이 그 묶음으로 발송 중도 아닌 것만 30분 뒤 돌려준다(`release:` 키 · 같은 키 두 번 환불 0).
 *   캠페인이 있으면 전량 실패여도 남긴다(알려진 천장 · 발송 결과는 캠페인 마감이 정한다).
 *   ★ Codex 1R — 거르는 조건은 모두 SQL 안(LIMIT 앞)이다: 정상 차감이 20칸을 차지해 못 보낸 시도가 밀려나지 않는다.
 *   ponytail: 한 번에 20건 · 7일 안 차감만 본다(못 보낸 시도는 30분 뒤 첫 패스에 잡힌다 · 7일 = 쌓이는 정상 차감을 매번 훑지 않는 상한).
 *   ★ 2026-11-01 원장 쪽(후보 줄 · 30분 · 7일 · 이미 돌려준 키 · 되돌림 줄 · 실패 경보 한 주기 1통)은 크레딧 CT 하나(§16-1 F5 · §16-6) —
 *     여기는 「캠페인 없음 · 그 묶음으로 보내는 중 아님」 사실과 키 모양만 넘긴다(옛: 실패 경보가 회사마다).
 */
let lastReleaseAt = 0;
async function releaseUnsentSendCharges(): Promise<void> {
  if (Date.now() - lastReleaseAt < 10 * 60 * 1000) return;   // 10분에 한 번(발송 패스는 1분마다 돈다)
  lastReleaseAt = Date.now();
  await releaseUnsentSendChargesCt({
    source: 'continuous-operator-send', pass: 'operator-send', keyLike: 'continuous-operator-send:%:%', minAgeMinutes: 30, lookbackDays: 7, limit: 20,
    // 보내지 못한 시도만(Codex 1R) — 그 묶음으로 만든 캠페인이 있거나 아직 그 묶음으로 보내는 중이면 고르지 않는다(정상 차감이 자리를 차지하지 않게)
    notSentSql: OPERATOR_SEND_UNSENT_SQL,   // ★ 1229 C218 한 달 상한과 같은 판정 하나
    reason: '자동 마케팅 회차를 보내지 못해 발송 크레딧을 돌려드림',
    acceptKey: (key) => {
      const [, proposalId, stagingId] = key.split(':');
      return isUuid(proposalId) && isUuid(stagingId);
    },
  });
}

/** 'sending'에 정지된 제안 복구(decideStuckSendingRecovery 순수 정책). campaign 'sending' 자동정리 패턴 미러. */
async function reconcileStuckSending(staleMinutes: number = 30): Promise<void> {
  const stuck = await query(
    `SELECT id, company_id, operator_id, campaign_id, reviewed_at,
            proposal_json->'meta'->>'sendStagingId' AS send_staging_id,
            proposal_json->'target'->>'segmentKey' AS segment_key,
            proposal_json->'meta'->>'is_reminder' AS is_reminder
     FROM operator_proposals
    WHERE status = 'sending'
      -- ★ 2026-10-25 원장 #3 — 늦음 판정을 SQL 에(LIMIT 앞) · 오래된 순(옛: 순서 없는 LIMIT 100 · 아직 안 늦은 진행 중 행이 자리를 차지했다)
      --   캠페인이 붙은 행은 늘 마감 대상 · 안 붙은 행은 늦었을 때만(늦기 전 진행 중 행은 발송 패스가 끝낸다)
      AND (campaign_id IS NOT NULL OR reviewed_at < NOW() - ($1 || ' minutes')::interval)
    ORDER BY reviewed_at ASC NULLS FIRST, id
    LIMIT 100`,
    [String(staleMinutes)],
  );
  for (const row of stuck.rows) {
    // ★ 2026-09-26 한줄로 V2 m104 — 표식이 없으면 이 시도의 적재 묶음으로 만들어진 캠페인을 찾는다(캠페인이 생성과 함께 staging_id를 갖는다).
    let linkedCampaignId: string | null = null;
    if (!row.campaign_id && row.send_staging_id && isUuid(String(row.send_staging_id))) {
      // ★ Codex 1R ③ — 조회 실패는 "캠페인 없음"이 아니다(불확정). 없음으로 읽으면 이미 보낸 제안을 검토로 내려 재승인 때 두 번 나간다.
      //   실패하면 이 제안은 sending 그대로 두고 다음 회복 패스가 다시 본다.
      let found: any;
      try {
        found = await query(
          // 활성화된 캠페인만 잇는다 — preparing(차감·활성화 전 중단)·failed는 나간 적이 없다(대행 선례 agency-send-campaign.ts:71).
          //   그런 캠페인은 종전대로 검토로 내리고, 멈춘 차감은 정산 스위퍼(적재 0 고착)가 돌려준다.
          `SELECT id FROM campaigns WHERE staging_id = $1::uuid AND company_id = $2::uuid
              AND send_phase IN ('queued', 'processing', 'sent') LIMIT 1`,
          [row.send_staging_id, row.company_id],
        );
      } catch (lookupErr: any) {
        console.warn(`[ContinuousOperator AutoSend] ${row.id} 발송 시도 캠페인 조회 실패 — 판정 보류(다음 패스):`, lookupErr?.message || lookupErr);
        continue;
      }
      linkedCampaignId = found.rows[0]?.id || null;
    }
    const action = decideStuckSendingRecovery(
      { campaignId: row.campaign_id || null, reviewedAt: row.reviewed_at ? new Date(row.reviewed_at) : null, linkedCampaignId },
      new Date(),
      staleMinutes,
    );
    if (action === 'link_and_mark_sent') {
      // 캠페인은 만들어졌다 — 발송 경로와 같은 표식(정산 대기 포함)을 채운 뒤 보냄으로 마감한다. 재발송 X.
      const needsSnapshotSettle = segmentNeedsCycleBaseline(row.segment_key || null) && row.is_reminder !== 'true';
      await query(buildProposalSendMarkerSql(needsSnapshotSettle, true), [row.id, linkedCampaignId]).catch(() => undefined);
      await query(
        `UPDATE operator_proposals SET status = 'sent', auto_sent_at = COALESCE(auto_sent_at, NOW())
         WHERE id = $1::uuid AND status = 'sending' AND campaign_id IS NOT NULL`,
        [row.id],
      ).catch(() => undefined);
      console.warn(`[ContinuousOperator AutoSend] ${row.id} 표식 전 중단 → 적재 묶음으로 캠페인 ${linkedCampaignId} 연결 · 보냄 마감(재발송 없음)`);
    } else if (action === 'mark_sent') {
      // 발송 커밋됨(마커 있음) → 최종 상태만 마감 + 크래시로 누락됐을 수 있는 크레딧 멱등 보강.
      const upd = await query(
        `UPDATE operator_proposals SET status = 'sent', auto_sent_at = COALESCE(auto_sent_at, NOW())
         WHERE id = $1::uuid AND status = 'sending' AND campaign_id IS NOT NULL RETURNING id`,
        [row.id],
      ).catch(() => ({ rows: [] as any[] }));
      // ★ 2026-08-05: 여기서 크레딧을 보강하지 않는다. 상태를 먼저 바꾼 뒤 차감을 시도하는 구조가
      //   바로 회수 근거를 지우는 원인이었다(Codex 1R high). 정산은 chargePending 마커와
      //   settlePendingCharges가 상태와 무관하게 소유한다 — 이 함수는 상태 마감만 한다.
    } else if (action === 'demote_admin_review') {
      // 커밋 전 중단(마커 없음) + 노후 → 담당자 검토(절대 자동 재발송 X).
      const upd = await query(
        `UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL,
           auto_execute_reason = '발송 준비 중단. 담당자 검토 (자동 복구)'
         WHERE id = $1::uuid AND status = 'sending' AND campaign_id IS NULL RETURNING id`,
        [row.id],
      ).catch(() => ({ rows: [] as any[] }));
      if (upd.rows.length > 0) {
        const opRes = await query(
          `SELECT name, admin_phone_numbers, backup_admin_phone FROM continuous_operators WHERE id = $1::uuid`,
          [row.operator_id],
        ).catch(() => ({ rows: [] as any[] }));
        const op = opRes.rows[0] || {};
        await notifyOperatorAdmins(
          { adminPhoneNumbers: Array.isArray(op.admin_phone_numbers) ? op.admin_phone_numbers : [], backupAdminPhone: op.backup_admin_phone || null, companyId: row.company_id },
          '[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 발송 준비가 중단되어 담당자 검토로 전환했습니다.`,
        ).catch(() => {});
      }
    }
  }
}

async function sendScheduledProposal(proposalId: string): Promise<'sent' | 'skipped'> {
  // ★ 2026-07-12 C-1: 발송 직전 오퍼레이터 상태 게이트 — 중지·보관 오퍼레이터의 잔여 예약 발송 최종 차단
  //   (중지 시점 일괄 취소와 2중 안전망). paused_no_credit은 생성 크레딧 문제라 기예약 발송은 기존대로 진행.
  const gateRes = await query(
    `SELECT o.status AS operator_status
       FROM operator_proposals p JOIN continuous_operators o ON o.id = p.operator_id
      WHERE p.id = $1::uuid`,
    [proposalId],
  );
  // ★ 2026-08-04: 리마인드 차단 게이트 제거(되살림 — runAutoSendPass 주석 참조). 코호트 판정은 dispatch가 소유.
  const opStatus = String(gateRes.rows[0]?.operator_status || '');
  if (opStatus !== 'active' && opStatus !== 'paused_no_credit') {
    await query(
      `UPDATE operator_proposals SET status = 'admin_stopped', scheduled_send_at = NULL,
         auto_execute_reason = '오퍼레이터 중지 상태로 자동 발송 취소', reviewed_at = NOW()
       WHERE id = $1::uuid AND status = 'scheduled'`,
      [proposalId],
    );
    return 'skipped';
  }
  // ★ 2026-07-12 C-1: 야간 게이트 — 발송 가능 창 밖이면 다음 발송 가능 시각(오전 9시)으로 밀고 이번 패스는 skip.
  //   신규 저장은 시각 가드로 차단되지만 기존 야간 예약 행·경계 드리프트 방어.
  const nowGate = new Date();
  if (!isSendableHourKst(nowGate, SEND_HOURS.start, SEND_HOURS.end)) {
    await query(
      `UPDATE operator_proposals SET scheduled_send_at = $2 WHERE id = $1::uuid AND status = 'scheduled'`,
      [proposalId, shiftToSendableHour(nowGate)],
    );
    return 'skipped';
  }

  // ★ 2026-10-03 Codex 2R high — 자동 발송은 스팸 검사 통과가 저장된 제안만(AUTO_SEND_SPAM_VERIFIED_SQL).
  //   생성 때 검사 결과 저장과 담당자 검토 전환이 둘 다 실패하면(DB 장애) 'scheduled' 가 남는다 — 보상 쓰기에 기대지 않고
  //   효과가 만들어지는 이 자리에서 막는다. 통과 기록이 없으면 보내지 않고 담당자 검토로 내린다(사람이 판단).
  const unverified = await query(
    `UPDATE operator_proposals SET status = 'admin_review', auto_executed = false, scheduled_send_at = NULL,
       auto_execute_reason = '스팸 검사 통과 기록이 없어 자동 발송하지 않았습니다. 담당자 검토 필요'
     WHERE id = $1::uuid AND status = 'scheduled' AND NOT ${AUTO_SEND_SPAM_VERIFIED_SQL}
     RETURNING id`,
    [proposalId],
  );
  if (unverified.rows.length > 0) {
    console.warn(`[ContinuousOperator AutoSend] ${proposalId} 스팸 검사 통과 기록 없음 → 자동 발송 안 함(담당자 검토)`);
    return 'skipped';
  }

  // claim (scheduled → sending) — 동시 발송/중복 방지 · 검증 조건을 같은 문장에도 건다(두 문장 사이 변화 대비)
  // ★ 2026-11-02 E3-6(설계 3R D3-2) — 회복으로 되돌린 회차 = 운영자 행 FOR UPDATE · 회사 행 FOR SHARE → 지금 자격 판정 → 선점이 한 트랜잭션
  //   (승인 철회 · 회사 자율 끄기가 같은 행을 바꾸므로 판정과 선점 사이에 끼어들 수 없다 · 자격 없음 = 검토로 내림).
  const claim = await withTransaction(async (run) => {
    const pre = await run(
      `SELECT operator_id, company_id, scheduled_send_at, proposal_json->'spamCheck'->>'restoredAt' AS restored, (reviewed_by IS NOT NULL) AS human FROM operator_proposals WHERE id = $1::uuid AND status = 'scheduled'`,
      [proposalId],
    );
    const pr = pre.rows[0];
    if (pr?.restored) {
      const op = (await run(`SELECT status, approved_until, approval_meta FROM continuous_operators WHERE id = $1::uuid FOR UPDATE`, [pr.operator_id])).rows[0];
      const co = (await run(`SELECT (${COMPANY_AUTO_SQL}) AS company_auto FROM companies c LEFT JOIN plans pl ON pl.id = c.plan_id WHERE c.id = $1::uuid FOR SHARE OF c`, [pr.company_id])).rows[0];
      const meta = typeof op?.approval_meta === 'string' ? JSON.parse(op.approval_meta) : op?.approval_meta;
      const at = pr.scheduled_send_at ? new Date(pr.scheduled_send_at) : new Date();
      const ok = String(op?.status || '') === 'active'
        && (pr.human === true || co?.company_auto === true || isWithinApprovalWindow(op?.approved_until ? new Date(op.approved_until) : null, meta?.windowStart ?? null, at));   // ★ 2026-11-02 사람 승인 회차 = 자격 다시 안 봄(3-2 A)
      if (!ok) {
        await run(
          `UPDATE operator_proposals SET status = 'admin_review', auto_executed = false, scheduled_send_at = NULL,
             auto_execute_reason = '자동 발송 자격(승인 기간 · 회사 자율)이 바뀌어 보내지 않았습니다. 담당자 검토 필요'
           WHERE id = $1::uuid AND status = 'scheduled'`,
          [proposalId],
        );
        return { rows: [] as any[] };
      }
    }
    return run(
      `UPDATE operator_proposals SET status = 'sending', reviewed_at = NOW()
       WHERE id = $1::uuid AND status = 'scheduled' AND ${AUTO_SEND_SPAM_VERIFIED_SQL} RETURNING *`,
      [proposalId],
    );
  });
  if (claim.rows.length === 0) return 'skipped'; // 다른 패스가 선점했거나 담당자가 정지함
  const p = claim.rows[0];

  // ★ Phase2 D — 자율 발송 직전 예산 재검증. 제안 생성~lead 대기 사이 같은 오퍼레이터의 다른 발송이
  //   예산을 소진했을 수 있어 발송 직전 1회 더 확인. 월/일 = 당월/당일 로그 SUM(누적 컬럼 X — 여정 J2),
  //   status 집합은 listOperators 예산 sub-query와 동일 유지. 초과 또는 검증 불가 시 admin_review 보류(돈 보호 fail-safe, 자동 발송 X).
  //   수동 승인 경로(approveProposal→dispatchProposalSend)는 사람이 이미 검토했으므로 가드 대상 아님 — 자율 발송 전용.
  // ★ 2026-11-02 설계서 3-2 A — 사람이 승인해 예약된 회차 = 예산 · 상한을 다시 보지 않는다(정한 시각에 나간다 · CT-O2)
  const sendPath = operatorCapPathOf(p);
  if (operatorCapPolicy(sendPath, { recipients: 0, cost: 0, maxRecipients: 0, maxCost: 0 }).checksBudget) try {
    const budRes = await query(
      `SELECT o.budget_monthly, o.budget_daily, o.name, o.admin_phone_numbers, o.backup_admin_phone,
         ${operatorSpendSql('o', 'month', '$2::uuid')} AS spent_month,
         ${operatorSpendSql('o', 'today', '$2::uuid')} AS spent_today
       FROM continuous_operators o WHERE o.id = $1::uuid`,
      [p.operator_id, proposalId],
    );
    const bud = budRes.rows[0];
    if (bud) {
      const guard = decideBudgetGuard({
        budgetMonthly: bud.budget_monthly != null ? Number(bud.budget_monthly) : null,
        budgetDaily: bud.budget_daily != null ? Number(bud.budget_daily) : null,
        spentMonth: Number(bud.spent_month) || 0,
        spentToday: Number(bud.spent_today) || 0,
        pendingCost: Number(p.cost_estimate) || 0,
      });
      if (guard.over) {
        await query(
          `UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = $2
           WHERE id = $1::uuid AND status = 'sending'`,
          [proposalId, guard.reason],
        );
        await notifyOperatorAdmins(
          { adminPhoneNumbers: Array.isArray(bud.admin_phone_numbers) ? bud.admin_phone_numbers : [], backupAdminPhone: bud.backup_admin_phone || null, companyId: p.company_id },
          '[AI 자동마케팅] 발송 보류', `'${bud.name || ''}' ${guard.reason}. 담당자 검토가 필요합니다.`,
        ).catch(() => {});
        console.log(`[ContinuousOperator AutoSend] ${proposalId} ${guard.reason} → admin_review 보류`);
        return 'skipped';
      }
    }
  } catch (budErr: any) {
    // 예산 검증 실패 = 발송하지 않음(돈 보호). 'sending' 정지 방지 위해 admin_review로 내림.
    await query(
      `UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = '예산 검증 오류. 담당자 검토'
       WHERE id = $1::uuid AND status = 'sending'`,
      [proposalId],
    ).catch(() => {});
    console.error(`[ContinuousOperator AutoSend] ${proposalId} 예산 검증 오류:`, budErr?.message || budErr);
    return 'skipped';
  }

  // 예약 발송 — 발송 직전 실측 건수로 그 갈래의 상한 · 예산을 한 번 더 본다(7R · ★ 2026-11-02 갈래 = CT-O2)
  const r = await dispatchProposalSend(p, sendPath);
  return r.action;
}

/** 제안의 안 번호 → 변형 행 id(클릭 보상 추적 정합) · 실패 시 null(추적만 생략, 발송 정상) */
async function lookupProposalVariantId(proposalId: string, variantIndex: number): Promise<string | null> {
  try {
    const vrow = await query(
      `SELECT id FROM operator_proposal_variants WHERE proposal_id = $1::uuid AND variant_index = $2 LIMIT 1`,
      [proposalId, variantIndex],
    );
    return vrow.rows[0]?.id || null;
  } catch (e: any) {
    console.warn('[ContinuousOperator AutoSend] 선택 변형 id 조회 실패:', e?.message);
    return null;
  }
}

/**
 * claim된('sending') 제안을 직접발송 파이프라인으로 발송 — 자동(scheduled)·수동(승인) 공유.
 * 크레딧은 발송 성공 시점 1회(멱등). 0건/잔액/발신번호 미설정은 skip + 통지.
 */
async function dispatchProposalSend(
  p: any,
  // ⛔ 7R: 예약 발송 경로에서만 발송 직전 재검사(★ 2026-11-02 무엇을 보나 = 갈래 판정 CT-O2 · null = 지금 승인 발송 = 사람이 검토했다)
  capPath: OperatorCapPath | null = null,
): Promise<{ action: 'sent' | 'skipped'; campaignId?: string; sentCount?: number; reason?: string }> {
  // ★ C113 D10 · 구현 1R 구조 — 관문 길 예약 소유 = 본문의 모든 출구(던짐 포함)를 이 finally 가 끝정리 · 공용 입구에 넘긴 뒤 = 해제 0
  const coHold = new AdHold(String(p.company_id));
  try {
    return await dispatchProposalSendBody(p, capPath, coHold);
  } finally {
    if (coHold.holding) await coHold.settle();
  }
}

async function dispatchProposalSendBody(
  p: any,
  capPath: OperatorCapPath | null,
  coHold: AdHold,
): Promise<{ action: 'sent' | 'skipped'; campaignId?: string; sentCount?: number; reason?: string }> {
  const proposalId: string = p.id;
  const companyId: string = p.company_id;
  const pj: any = p.proposal_json || {};
  // ★ 2026-10-09 시연 회사 — 실발송 전용 검사(080 · 등록 발신번호)는 건너뛰고, 대상 계산·문안 검증 뒤 캠페인 생성 앞에서 시연 기록으로 마감한다(Codex 1R medium)
  const demo = await isDemoCompany(companyId);

  // ★ 2026-08-04 리마인드 되살림 — 하드 차단(2026-08-03 6R) 제거. 보류 사유였던 "1차 수신자를 모른다"가
  //   발송 큐 원장(readCampaignQueuedPhones)으로 해소됐다. 대상 추출은 아래 코호트 분기가 소유하고,
  //   이 함수를 자동·수동이 공유하므로 두 경로 모두 같은 코호트를 쓴다.

  // 통지/발신자 컨텍스트 — 커밋 전 예외는 아래 try가 'sending'을 admin_review로 내려 정지 방지.
  let op: any = {};
  let userId: string = companyId;
  const notify = (title: string, body: string) =>
    notifyOperatorAdmins(
      { adminPhoneNumbers: Array.isArray(op.admin_phone_numbers) ? op.admin_phone_numbers : [], backupAdminPhone: op.backup_admin_phone || null, companyId, createdBy: op.created_by || null },
      title, body,
    ).catch((e: any) => console.warn('[ContinuousOperator AutoSend] 통지 경고:', e?.message));

  // ★ 2026-10-24 결함 9 — 보낼 안 = 사람이 고른 안 → 스팸 검사 통과 안 → 만들 때 정한 추천 안 → 0(proposalSendIndex 한 함수).
  //   옛: 통과 안이 없으면 발송 순간 밴딧을 다시 표집해 목록이 보여 준 추천 안과 다른 안이 나갈 수 있었다. 발송 변이 실측 기록(sent_count)은 그대로.
  const chosenIndex = proposalSendIndex(pj);
  const chosenVariantId: string | null = await lookupProposalVariantId(proposalId, chosenIndex);
  // 문안 · 채널은 운영자 혜택 · 080 · 회신번호를 읽은 뒤 operatorFinalCopy 가 정한다(검사 · 알림 · 화면과 같은 함수 · 결함 1).
  let resolvedBody = '';
  let resolvedSubject = '';
  const channel = String(pj.channel?.recommended || 'SMS').toUpperCase();
  let msgType: 'SMS' | 'LMS' | 'MMS' = (channel === 'LMS' || channel === 'MMS') ? channel : 'SMS';
  // ★ 2026-07-02 (Harold 명시): 자동마케팅 = 무조건 광고 — 과거 저장분(pj.channel.isAd=false)도 광고로 발송.
  //   (광고)·무료거부 080 자동 합성(direct-send-worker) + 080 미설정 시 발송 보류 가드가 전 건 적용된다.
  const isAd = true;
  let opt080Now = '';

  let stagingId = '';
  let recipientTotal = 0;
  // ★ 2026-10-25 원장 #27 — 이 함수가 발송 직전에 다시 잰 실측 금액(예산 알림이 쓴다 · 옛: 선점 때 옛 추정 p.cost_estimate)
  let measuredCost: number | null = null;
  let callback: string | null = null;
  // ★ 2026-10-07 개별 회신(고객별 매장번호) · 회신번호 배정 판정 사용자(발송 워커와 같은 값을 spec 에 싣는다)
  let useIndividualCb = false;
  let cbFilterUserId: string | null = null;
  // 발송 타겟 필터 — try 밖(발송 후 예측 분모 적재)에서도 참조하므로 함수 스코프에 둔다.
  // ★ Phase3 C — 리마인드면 미클릭가드(excludeClickedSince)로 1차 클릭 고객 제외.
  const filters = pj.target?.filters || {};
  const excludeClickedSince = pj.meta?.excludeClickedSince ? new Date(pj.meta.excludeClickedSince) : null;
  // filterWhere 컴파일은 try 안에서(throw 시 admin_review 정리 보존) — 값은 발송 후 예측 카운터에서도 쓰므로 스코프 선언.
  let filterWhere = '';
  let filterParams: any[] = [];
  // ★ 2026-08-03 A-1: 게이트도 발송 후 예측 분모 적재가 같은 것을 쓰도록 함수 스코프로 올린다
  //   (종전엔 try 안 지역 변수라 분모 적재만 피로도를 못 보고 실제 발송보다 많은 고객을 세었다).
  let sendGates: AudienceGates = {};
  let sendFatigueCap: FatigueCap | null = null;
  let adGateMarked = false;   // ★ 1106 — 원장을 쓴 판정일 때만 잇는다(광고 관문 · 미가입 회사 = 잇기 0)
  // ★ 2026-11-07 C113 D10 — 관문 길이 원장을 쓰고 아직 공용 입구에 넘기지 않은 동안 = 이 시도가 예약을 쥔다(버리는 출구 = 해제 · 소유 CT = 싸개가 만들어 넘김 · 끝정리 = 싸개 finally)
  const abandonStaging = async () => {
    if (coHold.holding) await coHold.settle();
    await cleanupOrphanStaging(stagingId);
  };
  // ⛔ 5R: 매장 범위도 발송 후 분모 적재가 같은 것을 쓰도록 함수 스코프.
  let sendBaseParams: any[] = [companyId];
  let sendStoreFilter = '';
  // ★ 2026-07-30 (임은지 접수): MMS 첨부 이미지 — try 안 게이트에서 확정, 아래 createDirectSendCampaign에 전달.
  let mmsImagePaths: string[] | null = null;
  try {
    // operator(통지 대상 · created_by · Phase3 C 시퀀스 설정 · 2026-07-07 혜택 재치환용 benefit_content)
    const opRes = await query(
      `SELECT created_by, name, admin_phone_numbers, backup_admin_phone,
              sequence_enabled, sequence_delay_days, sequence_reminder_content, benefit_content,
              budget_monthly, budget_daily, budget_alert_threshold,
              -- ★ 2026-10-07 회신번호 — to_jsonb 로 읽어 DDL 전에도 이 문이 깨지지 않는다(없음 = 기본 번호 · 개별 회신 꺼짐)
              to_jsonb(o) ->> 'callback_number' AS cb_number,
              COALESCE((to_jsonb(o) ->> 'use_individual_callback')::boolean, false) AS cb_individual,
              (SELECT u.user_type FROM users u WHERE u.id = o.created_by) AS creator_type
       FROM continuous_operators o WHERE o.id = $1::uuid`,
      [p.operator_id],
    );
    op = opRes.rows[0] || {};
    userId = op.created_by || companyId;

    // ★ 2026-10-19 B-1004-2① — 요금제가 잠기면(FREE · 구독 만료) 발송을 보류한다(켜는 입구와 같은 판정 · 옛: 실행 때 다시 보지 않아 계속 나갔다)
    if (!demo && !(await aiOperatorAllowedForWorker(companyId, op.created_by || null))) {
      await query(`UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = '요금제 잠김. 발송 보류' WHERE id = $1::uuid`, [proposalId]);
      await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 요금제가 잠겨 발송을 보류했습니다. 요금제를 다시 이용하시면 승인해 진행할 수 있어요.`);
      return { action: 'skipped', reason: '요금제 잠김' };
    }

    // 광고 가드 — 광고면 무료거부 번호(080) 해석 결과 필수(정보통신망법). 없으면 발송 보류(담당자 검토).
    //   ★ 2026-10-09 시연 회사는 실제로 보내지 않으므로 080 등록을 요구하지 않는다(등록 입구도 막혀 있다)
    if (isAd && !demo) {
      const opt080 = await getOpt080Number(op.created_by || null, companyId);
      opt080Now = opt080;
      if (!opt080) {
        await query(`UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = '광고 무료거부 번호(080) 미설정. 발송 보류' WHERE id = $1::uuid`, [proposalId]);
        await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 발송을 보류했습니다. ${OPT080_REQUIRED_TEXT}`);
        return { action: 'skipped', reason: '광고 무료거부 번호(080) 미설정' };
      }
    }

    // ★ 2026-07-30 (임은지 접수·Codex 2R 정정) MMS 이미지 게이트 — 발송 라우트 공통 CT(validateMmsPayload·D131)를
    //   자율발송에도 배선(종전엔 이 경로만 우회 → 무이미지 MMS = 통신사 9007 실패 부류가 차감까지 하고 죽는 구조).
    //   staging 적재·캠페인 생성·차감 전에 보류(혜택 미입력 게이트와 동일 패턴). 조회 = company_id 동스코프(테넌트 경계) — 행 없음도 보류.
    if (msgType === 'MMS') {
      const imgRes = await query(
        `SELECT mms_image_paths FROM continuous_operators WHERE id = $1::uuid AND company_id = $2::uuid`,
        [p.operator_id, companyId],
      );
      const arr = imgRes.rows[0]?.mms_image_paths;
      const cleaned = Array.isArray(arr) ? arr.filter((x: any) => typeof x === 'string' && x.trim()).slice(0, 3) : [];
      if (imgRes.rows.length === 0 || !validateMmsPayload(msgType, cleaned, companyId).ok) {
        await query(`UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = 'MMS 이미지 미첨부. 발송 보류' WHERE id = $1::uuid`, [proposalId]);
        await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' MMS 이미지가 없어 발송을 보류했습니다. 자동마케팅 수정에서 이미지를 첨부한 뒤 승인해 주세요.`);
        return { action: 'skipped', reason: 'MMS 이미지 미첨부. 발송 보류' };
      }
      mmsImagePaths = cleaned;
    }

    // 발송 발신번호 먼저 확인 (없으면 staging 적재 자체가 무의미 — 매 사이클 대량 적재+삭제 낭비 차단).
    // ★ 2026-10-07 (임은지 접수) 회신번호 = 고른 등록 번호 · 없으면 회사 기본 번호 · 개별 회신 = 고객별 매장번호(기본 번호는 판정용 폴백).
    //   고른 번호가 그 사이 등록에서 빠졌으면 보내지 않는다(검토로 내린다 · 미등록 번호 발송 = 통신사 반려).
    useIndividualCb = op.cb_individual === true;
    cbFilterUserId = callbackAssignmentUserId(op.creator_type, op.created_by || null) ?? null;
    const chosenCb = useIndividualCb ? '' : String(op.cb_number || '').replace(/\D/g, '');
    if (chosenCb && !demo) {
      const registered = await getRegisteredCallbackSet(companyId, cbFilterUserId || undefined);
      if (!registered.has(chosenCb)) {
        await query(`UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = '고른 회신번호가 등록 목록에 없음. 발송 보류' WHERE id = $1::uuid`, [proposalId]);
        await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 고른 회신번호가 등록 목록에 없어 발송을 보류했습니다. 자동마케팅 수정에서 회신번호를 다시 골라 주세요.`);
        return { action: 'skipped', reason: '고른 회신번호 미등록' };
      }
    }
    // ★ 2026-10-09 시연 회사도 같은 함수 — 고른 번호를 그대로 돌려준다(등록 여부 검사는 위 chosenCb && !demo 에서 건너뛰었다)
    callback = await loadOperatorCallback(companyId, chosenCb) || null;
    if (!callback && !useIndividualCb) {
      await query(`UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = '발신번호 미설정. 발송 보류' WHERE id = $1::uuid`, [proposalId]);
      await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 등록된 발신번호가 없어 발송을 보류했습니다.`);
      return { action: 'skipped', reason: '발신번호 미설정' };
    }

    // ★ 2026-10-24 결함 1 — 나가는 글 = operatorFinalCopy(안 번호 → 사람 편집 → 이모지 안전화 → 혜택 치환 → LMS 승격). 검사 · 알림 · 화면과 같은 함수.
    //   ★ 2026-07-07 혜택이 비면 자리가 남는다 → 실고객 노출 차단(이메일 · 인앱 · 여정과 같은 출구 가드). 자동 · 수동 승인 · 리마인드 3경로 공용.
    const final = operatorFinalCopy(pj, { benefit: op.benefit_content, opt080: opt080Now, callback: callback || '' });
    if (!final || !final.body.trim() || final.placeholderLeft) {
      await query(
        `UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL,
           auto_execute_reason = '혜택 미입력(문안에 입력 안내 문구 잔존). 발송 보류' WHERE id = $1::uuid`,
        [proposalId],
      );
      await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 문안에 혜택이 입력되지 않아 발송을 보류했습니다. 한줄로 > 자동마케팅에서 혜택 입력 후 승인해 주세요.`);
      return { action: 'skipped', reason: '혜택 미입력. 발송 보류' };
    }
    // ★ 2026-10-24 Q6 관문 — 검사 통과 지문 또는 사람 승인 지문 = 지금 지문일 때만 나간다(검사 뒤 혜택 · 080 · 회신번호가 바뀌면 멈춘다 · 새 상태 0).
    //   시연 회사는 실제로 보내지 않는다(아래 절단점).
    if (!demo) {
      const clear = finalCopyCleared(pj, final);
      if (!clear.ok) {
        await query(
          `UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_executed = false,
             auto_execute_reason = $2 WHERE id = $1::uuid`,
          [proposalId, `${clear.reason}. 담당자 검토`],
        );
        await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' ${clear.reason}. 한줄로 자동마케팅 제안 상세에서 스팸 검사를 하거나 그 문안으로 승인해 주세요.`);
        return { action: 'skipped', reason: clear.reason };
      }
    }
    resolvedBody = final.body;
    resolvedSubject = final.subject;
    msgType = final.msgType;

    // 발송 시점 타겟 재추출 → campaign_send_staging 서버사이드 직접 적재(상한 없음 · Node 왕복 없음).
    //   옛 결함: preview 표본용 buildSendableRecipientsSql(LIMIT 10000)을 발송이 공유 → 1만 초과 조용한 누락.
    //   통제선은 고객 예산·선불 잔액뿐. 정지 창 동안 새 수신거부는 공통 안전필터가 발송 시점에 반영.
    // ⛔ 5R 정정: 매장 제한 계정이 만든 오퍼레이터는 그 범위 안에서만 보낸다. 종전엔 미리보기만 범위를 적용하고
    //   실발송은 회사 전체였다(화면 1명 · 실발송 2명 · 차감 2건). 미할당 계정은 아예 보내지 않는다.
    const scope = await resolveOperatorStoreScope(companyId, op.created_by || null);
    if (scope.blocked) {
      await query(
        `UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL,
           auto_execute_reason = '담당 매장이 지정되지 않아 발송 대상을 정할 수 없습니다. 발송 보류'
         WHERE id = $1::uuid`,
        [proposalId],
      );
      await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 담당 매장이 지정되지 않아 발송을 보류했습니다. 매장 권한 확인 후 다시 진행해주세요.`);
      return { action: 'skipped', reason: '담당 매장 미지정. 발송 보류' };
    }
    sendBaseParams = scope.baseParams;
    sendStoreFilter = scope.storeFilter;

    if (pj.meta?.is_reminder === true) {
      // ★ 2026-08-04 리마인드 코호트 — 조건을 다시 컴파일하지 않는다(1차 이후 조건 안으로 들어온 사람에게
      //   1차 없이 리마인드가 나가는 것이 보류의 원인이었다). 대상 = **1차 실수신 번호** 그 자체이고,
      //   안전필터·미클릭(1차 발송 시각 이후)·피로도·매장 범위는 아래 공통 게이트가 그대로 얹힌다(교집합 = 좁게).
      const primaryCampaignId = String(pj.meta?.primary_campaign_id || '').trim();
      const halt = async (reason: string, notice: string) => {
        await query(
          `UPDATE operator_proposals SET status = 'admin_stopped', scheduled_send_at = NULL, reviewed_at = NOW(),
             auto_execute_reason = $2 WHERE id = $1::uuid`,
          [proposalId, reason],
        ).catch((e: any) => console.warn('[ContinuousOperator] 리마인드 종결 경고:', e?.message));
        await notify('[AI 자동마케팅] 리마인드 취소', notice);
        return { action: 'skipped' as const, reason };
      };
      if (!primaryCampaignId) {
        return await halt('리마인드 취소: 1차 캠페인 정보 없음(옛 형식 예약)',
          `'${op.name || ''}' 리마인드에 1차 발송 정보가 없어 취소했습니다.`);
      }
      const camp = await query(
        `SELECT status, send_config, created_by, COALESCE(sent_at, scheduled_at, created_at) AS ref_date
           FROM campaigns WHERE id = $1::uuid AND company_id = $2::uuid`,
        [primaryCampaignId, companyId],
      );
      const crow = camp.rows[0];
      // 1차가 정상 종결(completed)하지 않았으면 리마인드도 없다 — 받은 적 없는 리마인드가 이 기능의 금기다.
      if (!crow || String(crow.status) !== 'completed') {
        return await halt('리마인드 취소: 1차 발송이 정상 종결되지 않음',
          `'${op.name || ''}' 1차 발송이 정상 완료되지 않아 리마인드를 취소했습니다.`);
      }
      // 성공 코드만 — "1차를 받은 분"이 계약이다. 실패(결번·꺼짐)·대기 번호에 또 보내면 받은 적 없는 리마인드.
      const cohort = await readCampaignQueuedPhones(companyId, primaryCampaignId, crow, { successOnly: true });
      if (cohort.length === 0) {
        return await halt('리마인드 취소: 1차 수신 성공 명단이 없음',
          `'${op.name || ''}' 1차를 실제로 받은 고객이 확인되지 않아 리마인드를 취소했습니다.`);
      }
      filterWhere = `AND regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g') = ANY($${sendBaseParams.length + 1}::text[])`;
      filterParams = [cohort];
    } else {
      // ★ 2026-08-03 A-7: 계약이 있으면 축으로 컴파일한다(저장된 filters 재해석 없음). 없으면 종전대로 filters.
      //   잠긴 축이면 throw → 아래 catch가 admin_review로 내리고 사유를 담당자에게 알린다(조용한 발송 금지).
      const compiled = await compileOperatorAudience({
        companyId,
        segmentKey: pj.target?.segmentKey || null,
        segmentParams: pj.target?.segmentParams || null,
        legacyFilters: filters,
        baseParams: sendBaseParams,
        ownerUserId: op.created_by || null,   // ★ 2026-10-18 브랜드 조건 동의 = 주인 기준(범위 판정과 같은 사람)
        // ★ 2026-08-04: 발송 직전 재추출도 제안 생성 때와 **같은 지난 회차**와 비교한다.
        //   스냅샷 갱신을 발송 뒤로 미루는 이유가 여기 있다 — 제안 시점에 갈아 끼우면 이 재추출이
        //   방금 심은 자기 스냅샷과 비교해 변화 0이 되고, "보여준 수 = 나가는 수"가 깨진다.
        operatorId: p.operator_id || null,
        // ★ 2026-10-05 제안이 센 회차(기간 · 기준 시각) 그대로 — 생일 축이 늦은 승인 날의 생일자로 바뀌지 않는다(옛 제안 = 없음 = 옛 동작)
        period: pj.target?.period || null,
        now: pj.target?.anchorAt ? new Date(pj.target.anchorAt) : undefined,
      });
      filterWhere = compiled.filterWhere;
      filterParams = compiled.filterParams;
    }
    stagingId = randomUUID();
    // ★ 2026-07-05 발송 피로도 보호 — 자동마케팅은 광고 강제(0705 라벨 정정)라 cap 설정 회사면 추출 단계에서 제외(차감 전).
    // ⛔ 2026-08-03 1R 정정: 게이트를 손으로 조립하지 않는다 — 리마인드 코호트 경계가 여기 안 오면
    //   1차를 안 받은 신규 유입에게 리마인드가 나간다. 게이트 해석은 단일 문(resolveOperatorAudienceGates)뿐.
    sendGates = await resolveOperatorAudienceGates(companyId, pj, op.created_by || null);
    sendFatigueCap = sendGates.fatigueCap ?? null;
    // ⛔ 4R: 추출 시각 경계(CTE)는 폐기했다 — 리마인드를 보류하기로 하면서 그 값을 쓸 곳이 없어졌다.
    //   구조를 고치면 덧댔던 장치도 함께 사라지는 게 정상이다.
    const { sql: insSql, params: insParams } = buildSendableStagingInsertSql(stagingId, sendBaseParams, filterWhere, filterParams, sendStoreFilter, sendGates, { callbackFromStorePhone: useIndividualCb });
    if (pj.meta?.is_reminder === true) {
      // 리마인드 = 1차 수신자 코호트(대상 칸은 표시용) — 계약 비교 밖
      recipientTotal = (await query(insSql, insParams)).rowCount || 0;
    } else {
      // ★ 2026-10-05 신뢰 설계 Q12(Codex 1R~3R) — 수신자 확정은 이 회차의 대상 칸이 운영자의 **지금 계약**과 같을 때만.
      //   계약이 없거나(옛 자유 해석) 조건 확인 · 다음 승인으로 바뀌었으면 승인된 대상이 아니다 → 보류 · 다시 확인(자동 · 수동 승인 공통).
      const staged = await stageIfContractMatches(p.operator_id, pj.target, insSql, insParams);
      if (staged == null) {
        await query(
          `UPDATE operator_proposals SET status = 'admin_review', auto_executed = false, scheduled_send_at = NULL,
             auto_execute_reason = '대상 조건이 확인 전이거나 바뀌어 발송을 보류했습니다. 지금 조건으로 다시 확인해 주세요' WHERE id = $1::uuid`,
          [proposalId],
        );
        await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 대상 조건이 확인 전이거나 바뀌어 발송을 보류했습니다. 자동 마케팅에서 조건을 확인한 뒤 다시 승인해 주세요.`);
        return { action: 'skipped', reason: '대상 조건 확인 전 · 변경. 발송 보류' };
      }
      recipientTotal = staged;
    }

    // ★ 2026-10-07 개별 회신 — 매장번호가 없거나 등록 안 된 번호인 고객은 차감 · 상한 검사 **전에** 뺀다(직접발송 확정 입구와 같은 판정 CT).
    //   사람이 확인할 창이 없는 발송이라 묻지 않고 빼고 보낸다(자동발송 auto-campaign-worker 와 같은 정책) · 뺀 수는 로그와 담당자 안내에 남긴다.
    //   이 묶음(stagingId)은 이 시도 전용이라 행을 지워도 다른 발송에 영향이 없다.
    if (useIndividualCb && recipientTotal > 0) {
      const plan = await planIndividualCallbackExclusion(stagingId, companyId, cbFilterUserId || undefined, true);
      if (plan.moveIds.length > 0) {
        await query(`DELETE FROM campaign_send_staging WHERE staging_id = $1::uuid AND id = ANY($2::bigint[])`, [stagingId, plan.moveIds]);
        recipientTotal = Math.max(0, recipientTotal - plan.moveIds.length);
        console.log(`[ContinuousOperator AutoSend] 개별 회신 제외 ${plan.removed}명(미보유 ${plan.callbackMissingCount} · 미등록 ${plan.callbackUnregisteredCount}) — proposal=${proposalId}`);
      }
      if (plan.remaining === 0) {
        await cleanupOrphanStaging(stagingId);
        await query(`UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = '고객별 매장번호가 모두 없거나 미등록. 발송 보류' WHERE id = $1::uuid`, [proposalId]);
        await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 대상 고객의 매장번호가 없거나 등록되지 않은 번호라 발송을 보류했습니다. 회신번호를 기본 번호로 바꾸거나 매장번호를 등록해 주세요.`);
        return { action: 'skipped', reason: '개별 회신번호 전원 제외. 발송 보류' };
      }
    }

    // ★ 2026-11-06 C110 광고 관문(설계서 §4 automarketing 연속 운영자 · 1차 · 리마인드 둘 다) — 적재 SQL 안 피로도는 그대로 두고
    //   개별 회신 제외 뒤 · 상한 · 예산 검사 앞에 전체 대조군 · 우선순위 · 발송별 대조군을 건다 · 묶음 = stagingId ·
    //   뺀 수만큼 recipientTotal 을 줄인다 · 전원 빠지면 「발송 보류」 갈래(개별 회신 전원 제외와 같은 꼴).
    // ★ 2026-11-07 C113 D23 두 길 — 옛 길 = HEAD 그대로(관문 0 · 적재 SQL 피로도 그대로) · 관문 길(요금제 씀 + 새 기능)만 적재 표 관문(새 기능 셋)
    const coGateMode = isAd && recipientTotal > 0 ? await resolveAdGateMode(companyId) : { mode: 'legacy' as const };
    if (coGateMode.mode === 'gate') {
      const adGate = await gateStaging(coGateMode.policy, {
        branch: 'automarketing', stagingId, unsubUserId: userId, mode: 'commit', span: sendSpanOf(null),
      });
      adGateMarked = adGate.marked;
      coHold.take(adGate.marked, stagingId);
      if (totalExcluded(adGate.counts) > 0) {
        const left = await query(`SELECT COUNT(*)::int AS n FROM campaign_send_staging WHERE staging_id = $1::uuid AND company_id = $2::uuid`, [stagingId, companyId]);
        recipientTotal = Number(left.rows[0]?.n || 0);
        console.log(`[ContinuousOperator AutoSend] 광고 관문 ${adGateNotice(adGate.counts)} — proposal=${proposalId} 남은 ${recipientTotal}`);
      }
      if (recipientTotal === 0) {
        await abandonStaging();
        await query(`UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = $2 WHERE id = $1::uuid`,
          [proposalId, `대조군과 우선순위 설정으로 받는 사람이 모두 빠져 발송을 보류했습니다. ${adGateNotice(adGate.counts)}`]);
        await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 대상 고객이 모두 대조군과 우선순위 설정으로 빠져 발송을 보류했습니다.`);
        return { action: 'skipped', reason: '광고 관문 전원 제외. 발송 보류' };
      }
    }

    // ⛔ 7R 정정: 재추출된 **실제 건수**로 상한·예산을 다시 본다. 종전엔 제안 시점 수로 통과한 뒤
    //   발송 직전 추출에서 대상이 늘어도 검사가 없어, 설정한 자율 발송 상한과 예산을 넘겨 실발송·실차감했다.
    //   (자율 경로 전용 — 수동 승인은 사람이 이미 검토했다는 기존 계약을 유지한다.)
    const sendRule = capPath ? operatorCapPolicy(capPath, { recipients: 0, cost: 0, maxRecipients: 0, maxCost: 0 }) : null;
    if (sendRule && (sendRule.checksCap || sendRule.checksBudget) && recipientTotal > 0) {
      // ⛔ 8R 정정: 제안서에 적힌 옛 단가로 검사하면 그 사이 단가가 바뀐 회사에서 검사와 실차감이 갈린다
      //   (9.9원으로 통과시키고 20원으로 차감). 확정된 채널과 **지금 회사 단가**로 계산한다.
      // ⛔ 8R 정정(원자성): 검사와 예약을 한 트랜잭션에서 한다. 종전엔 SUM 조회와 발송 사이에 잠금이 없고
      //   claim된 'sending' 금액이 합계에서 빠져, 잔여 100원에 60원짜리 두 제안이 동시에 통과할 수 있었다.
      //   오퍼레이터 행을 FOR UPDATE로 잡고, 'sending'(자기 자신 제외)까지 합산한 뒤 실측 수치를 같은 트랜잭션에 남긴다.
      const budgetClient = await pool.connect();
      let L: any = null;
      let overReason = '';
      let actualCost = 0;
      try {
        await budgetClient.query('BEGIN');
        await budgetClient.query(`SELECT id FROM continuous_operators WHERE id = $1::uuid FOR UPDATE`, [p.operator_id]);
        const lim = await budgetClient.query(
          `SELECT COALESCE(c.cdp_auto_execute_max_recipients, 1000) AS max_recipients,
                  COALESCE(c.cdp_auto_execute_max_cost_krw, 50000) AS max_cost,
                  c.cost_per_sms, c.cost_per_lms, c.cost_per_mms, c.cost_per_kakao, c.unit_price_basis,
                  o.budget_monthly, o.budget_daily,
                  ${operatorSpendSql('o', 'month', '$2::uuid')} AS spent_month,
                  ${operatorSpendSql('o', 'today', '$2::uuid')} AS spent_today
             FROM continuous_operators o JOIN companies c ON c.id = o.company_id
            WHERE o.id = $1::uuid`,
          [p.operator_id, proposalId],
        );
        L = lim.rows[0] || null;

        if (!L) {
          // 회사·오퍼레이터 행을 못 읽었다 = 검사 불가. 검사 없이 보내지 않는다(돈 보호 fail-closed).
          overReason = '발송 직전 한도·단가를 확인하지 못했습니다';
        } else {
          const costs = getCompanyCosts(L as any);
          const unit = msgType === 'MMS' ? Number(costs.mms) : msgType === 'LMS' ? Number(costs.lms) : Number(costs.sms);
          if (!Number.isFinite(unit)) {
            overReason = '발송 단가를 확인하지 못했습니다';
          } else {
            actualCost = Math.round(unit * recipientTotal);
            const capOver = operatorCapPolicy(capPath!, { recipients: recipientTotal, cost: actualCost, maxRecipients: Number(L.max_recipients), maxCost: Number(L.max_cost) }).overReason;
            if (capOver) {
              overReason = `발송 직전 ${capOver}`;
            } else if (sendRule.checksBudget) {
              const g = decideBudgetGuard({
                budgetMonthly: L.budget_monthly != null ? Number(L.budget_monthly) : null,
                budgetDaily: L.budget_daily != null ? Number(L.budget_daily) : null,
                spentMonth: Number(L.spent_month) || 0,
                spentToday: Number(L.spent_today) || 0,
                pendingCost: actualCost,
              });
              if (g.over) overReason = g.reason;
            }
          }
        }

        // 통과든 보류든 실측 수량·비용을 **같은 트랜잭션에서** 남긴다 — 이 값이 다음 제안의 예산 합계가 된다.
        //   종전엔 보류 분기에서만 갱신해, 실제로 나간 금액이 제안에 남지 않아 예산이 계속 과소 집계됐다.
        if (overReason) {
          await budgetClient.query(
            `UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL,
               recipient_count = $2, cost_estimate = $3, auto_execute_reason = $4
             WHERE id = $1::uuid`,
            [proposalId, recipientTotal, actualCost, `${overReason}. 발송 보류`],
          );
        } else {
          await budgetClient.query(
            `UPDATE operator_proposals SET recipient_count = $2, cost_estimate = $3 WHERE id = $1::uuid`,
            [proposalId, recipientTotal, actualCost],
          );
        }
        await budgetClient.query('COMMIT');
        measuredCost = actualCost;
      } catch (budErr: any) {
        await budgetClient.query('ROLLBACK').catch(() => {});
        throw budErr;   // 바깥 catch가 admin_review로 내리고 통지한다(검사 실패 = 발송 금지)
      } finally {
        budgetClient.release();
      }

      if (overReason) {
        // 커밋 후 정리 — 적재분을 치우고 담당자에게 사유를 알린다.
        await abandonStaging();
        await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' ${overReason}. 담당자 검토가 필요합니다.`);
        return { action: 'skipped', reason: overReason };
      }
    } else if (recipientTotal > 0) {
      // ★ 2026-09-27 한줄로 V2 R198 — 수동 승인 발송도 재추출한 실제 수량 · 지금 회사 단가로 기록한다(검사는 자율 경로만 · 기록은 둘 다).
      //   옛: 기록이 자율 분기 안에만 있어 수동 승인분은 제안 시점 추정치가 남아 운영자 일·월 예산 합계가 실제와 어긋났다.
      //   기록 실패는 발송을 막지 않는다(사람이 이미 승인한 발송 · 예산 합계 표시만 추정치로 남는다).
      try {
        const cr = await query(
          `SELECT cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao, unit_price_basis FROM companies WHERE id = $1::uuid`,
          [companyId],
        );
        const costs = getCompanyCosts((cr.rows[0] || {}) as any);
        const unit = msgType === 'MMS' ? Number(costs.mms) : msgType === 'LMS' ? Number(costs.lms) : Number(costs.sms);
        if (Number.isFinite(unit)) {
          await query(
            `UPDATE operator_proposals SET recipient_count = $2, cost_estimate = $3 WHERE id = $1::uuid`,
            [proposalId, recipientTotal, Math.round(unit * recipientTotal)],
          );
          measuredCost = Math.round(unit * recipientTotal);
        }
      } catch (recErr: any) {
        console.error(`[ContinuousOperator] 수동 승인 실측 기록 실패 proposal=${proposalId}:`, recErr?.message || recErr);
      }
    }

    // 0건 → 스킵 + 통지 (operator는 다음 주기 정상). staging 0행이라 잔여 없음.
    const outcome = decideSendOutcome({ recipientCount: recipientTotal, balanceOk: true });
    if (outcome.action === 'skip') {
      await query(`UPDATE operator_proposals SET status = 'skipped', auto_execute_reason = $2 WHERE id = $1::uuid`, [proposalId, outcome.reason]);
      if (outcome.notify) await notify('[AI 자동마케팅] 발송 생략', `'${op.name || ''}' 이번 사이클은 ${outcome.reason}.`);
      return { action: 'skipped', reason: outcome.reason };
    }
  } catch (preErr: any) {
    // 발송 커밋 전 예외 → 'sending' 정지 방지: 담당자 검토로 내리고(자동 재발송 X) 통지 후 재던짐.
    // ⛔ 8R 정정: 적재해 둔 수신자 행도 함께 치운다. 캠페인이 소유권을 가져가기 전에 빠져나가면
    //   전화번호·이름이 담긴 staging이 주인 없이 남고 정리 워커도 없다.
    await abandonStaging();
    await query(`UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = '발송 준비 오류. 담당자 검토' WHERE id = $1::uuid AND status = 'sending'`, [proposalId]).catch(() => {});
    await notify('[AI 자동마케팅] 발송 보류', `'${op.name || ''}' 발송 준비 중 오류로 보류했습니다. 담당자 검토가 필요합니다.`);
    throw preErr;
  }

  // ★ Phase2 A — 발송 변이 추적: 본문 URL을 변이 id로 단축 → 클릭 시 operator 변이에 보상 자동 누적.
  //   journey-executor와 동일하게 검증(스팸테스트) 이후 발송 시점 단축. 단축 실패 시 원본 보존(안전).
  //   ★ 2026-07-07: 혜택 재치환 완료본(resolvedBody) 기준 — placeholder 출구 가드 통과분만 여기 도달.
  const trackedBody = chosenVariantId
    ? await shortenUrlsInText(resolvedBody, { companyId, variantId: chosenVariantId }).catch(() => resolvedBody)
    : resolvedBody;

  // ★ 2026-10-09 시연 회사 절단점(설계서 docs/2026-10-09-demo-company-design.md §2) — 적재 표식·캠페인 생성·크레딧 앞.
  //   대상 계산·문안·단축 URL 까지는 진짜로 돌고, 캠페인·큐·크레딧·통지·밴딧에는 닿지 않는다. 제안은 'sent' 로 마감(meta.demo).
  if (demo) {
    await abandonStaging();
    await query(
      `UPDATE operator_proposals
          SET status = 'sent', auto_sent_at = NOW(),
              proposal_json = jsonb_set(${PROPOSAL_META_BASE_SQL}, '{meta,demo}', jsonb_build_object('simulated', true, 'recipients', $2::int, 'at', NOW()))
        WHERE id = $1::uuid AND status = 'sending'`,
      [proposalId, recipientTotal],
    );
    return { action: 'sent', sentCount: recipientTotal };
  }

  // 발송 (직접발송 파이프라인 공유) — 잔액 부족이면 skip+통지
  //   MMS면 위 게이트에서 확정한 mmsImagePaths가 spec → campaigns.mms_image_paths/send_config → file_name 1~3로 흐른다(기존 계약).
  let campaignId: string;
  // ★ 2026-08-04 2R(#4): 리마인드 미클릭 기준 시각 — 캠페인 **커밋 직후**에 캡처한다.
  //   리마인드 예약 호출 시점(마커·크레딧·통지 뒤, 수 초 후)에 캡처하면 그 사이 클릭이 "미반응"으로 남는다.
  let primarySentAt: Date | null = null;
  try {
    // ★ 2026-12-31 C225(R143) — 보낼 라인이 없으면 회차 크레딧을 걷기 전에 멈춘다(아래 catch = 검토로 · 사유 그대로)
    if (!(await hasCompanyLineGroup(companyId, userId))) throw new DirectSendError(LINE_GROUP_NOT_SET.code, LINE_GROUP_NOT_SET.message);
    // ★ 2026-09-26 한줄로 V2 m104 — 캠페인을 만들기 **전에** 이 시도의 적재 묶음 id를 제안에 적는다.
    //   캠페인 행은 생성과 함께 staging_id를 갖는다(원자). 생성 커밋 뒤 아래 campaign_id 표식 전에 멈춰도
    //   회복 패스(reconcileStuckSending)가 이 id로 캠페인을 찾아 표식을 채운다 — 검토로 내려 재승인 때 두 번 나가지 않는다.
    //   이 기록이 실패하면 캠페인을 만들지 않는다(아래 catch = 검토로 · staging 정리).
    const linkMark = await query(
      `UPDATE operator_proposals
          SET proposal_json = jsonb_set(${PROPOSAL_META_BASE_SQL}, '{meta,sendStagingId}', to_jsonb($2::text))
        WHERE id = $1::uuid AND status = 'sending'`,
      [proposalId, stagingId],
    );
    // 0행 = 그 사이 이 제안이 sending이 아니게 됐다(회복 패스가 검토로 내렸다 등) — 이 시도는 보내지 않는다.
    if ((linkMark.rowCount || 0) !== 1) throw new Error('발송 시도 표식 실패(제안 상태 변경)');
    // ★ 2026-10-24 X2 — 발송 크레딧은 보내기 직전 엄격 차감(키 = 제안 · 이 시도 적재 묶음 · 마이너스 0 · 설계서 §5).
    //   옛: 캠페인을 만든 뒤 차감하고 결과를 무시(잔액이 모자라도 나가고 chargePending 으로 뒤에 걷었다 · 운영 원천 마이너스 허용).
    //   잔액 부족 = 아래 catch(보내지 않음 · 운영자 크레딧 정지 · 문자). 원장 오류 = 보내지 않고 검토.
    //   캠페인이 만들어지지 못한 시도의 차감은 되돌림 작업자(releaseUnsentSendCharges)가 30분 뒤 돌려준다.
    const sendCharge = await deductCreditOutcome({
      companyId, cost: getCreditCost('continuous-operator-send'), source: 'continuous-operator-send',
      createdBy: userId, idempotencyKey: `continuous-operator-send:${proposalId}:${stagingId}`, throwOnInsufficient: true,
      capUnit: { id: p.operator_id, at: new Date() },   // ★ 1229 C218 한 달 최대(채웠으면 걷지 않고 보낸다)
    });
    if (sendCharge === 'failed') throw new Error('발송 크레딧 차감을 확인하지 못함');
    coHold.pass();   // ★ C113 D10 — 넘김(공용 입구가 활성화 문장 직전까지 쥐고 그 전 실패면 스스로 해제)
    const res = await createDirectSendCampaign(
      {
        stagingId,
        campaignName: `AI 자동마케팅 ${op.name || ''} ${new Date().toLocaleDateString('ko-KR')}`,
        msgType, message: trackedBody, subject: resolvedSubject || null, callback, sendChannel: 'sms',
        adEnabled: isAd, total: recipientTotal, dedupEnabled: true, unsubFilterEnabled: true,
        adGateBatchId: adGateMarked ? stagingId : null,   // ★ 2026-11-06 C110 광고 관문 원장 잇기(차감 앞)
        mmsImagePaths,
        // ★ 2026-10-07 개별 회신 — 워커가 staging callback 을 행마다 싣는다 · 배정 판정은 위 제외와 같은 사용자
        ...(useIndividualCb ? { useIndividualCallback: true, callbackFilterUserId: cbFilterUserId } : {}),
      },
      { companyId, userId },
      { finalSource: 'selected_as_is', aiMessages: [trackedBody], authorship: 'path_ai' },
    );
    campaignId = res.campaignId;
    primarySentAt = new Date();
  } catch (e: any) {
    // ⛔ 8R 정정: 캠페인이 만들어지지 못했으면 staging의 주인이 없다 — 잔액 부족·발송 오류 모두에서 치운다.
    //   ★ C113 D10 — 공용 입구에 넘기기 전 실패(표식 · 크레딧)면 쥔 예약도 해제(넘긴 뒤 = 공용 입구가 판정 · 여기 해제 0)
    await abandonStaging();
    if (e instanceof InsufficientCreditError) {
      // ★ 2026-10-24 X2 — 발송 크레딧이 모자란다 = 보내지 않는다(마이너스 0). 운영자는 크레딧 정지 · 제안은 검토(충전 뒤 [승인]하면 보낸다)
      await query(`UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_executed = false, auto_execute_reason = '크레딧 부족으로 이번 회차를 보내지 않음' WHERE id = $1::uuid`, [proposalId]);
      await query(`UPDATE continuous_operators SET status = 'paused_no_credit', updated_at = NOW() WHERE id = $1::uuid AND status = 'active'`, [p.operator_id]).catch(() => {});
      await notify('[AI 자동마케팅] 발송 멈춤', `'${op.name || ''}' 크레딧이 모자라 이번 회차를 보내지 않았어요. 충전한 뒤 승인할 제안에서 [승인]하면 보내요.`);
      return { action: 'skipped', reason: '크레딧 부족' };
    }
    if (e instanceof DirectSendError && e.code === 'INSUFFICIENT_BALANCE') {
      await query(`UPDATE operator_proposals SET status = 'skipped', auto_execute_reason = '잔액 부족으로 발송 생략' WHERE id = $1::uuid`, [proposalId]);
      await notify('[AI 자동마케팅] 발송 생략', `'${op.name || ''}' 잔액 부족으로 이번 사이클 발송을 생략했습니다.`);
      return { action: 'skipped', reason: '잔액 부족' };
    }
    // ★ 2026-11-22 C160 S2 — 없는 변수로 막힌 것은 그 문장을 사유로(카드가 뒤에 「. 문안을 확인하고 …」를 붙이므로 끝 마침표만 뺀다) · 그 밖 = 종전 그대로
    const reviewReason = e instanceof DirectSendError && (e.code === 'UNKNOWN_VARIABLE' || e.code === LINE_GROUP_NOT_SET.code) ? String(e.message || '').replace(/[.\s]+$/, '') : '발송 오류. 담당자 검토';
    await query(`UPDATE operator_proposals SET status = 'admin_review', scheduled_send_at = NULL, auto_execute_reason = $2 WHERE id = $1::uuid`, [proposalId, reviewReason]).catch(() => {});
    throw e;
  }

  // 발송 커밋 마커 — campaign_id 즉시 기록. 이후 최종 UPDATE가 실패해도 정리 패스가 'sent'로 마감(정지 방지·재발송 X).
  // ★ 2026-08-04(R4): 변화 축이면 스냅샷 마감 대기 마커를 **같은 UPDATE**에서 심는다. 스냅샷 전진은
  //   여기서 하지 않는다 — 큐 수락은 발송 성공이 아니다(전량 실패 시 변화가 소진된다). 캠페인 종결을
  //   확인한 settlePendingCycleSnapshots 패스가 전진·해제를 소유한다. jsonb_set은 중간 키를 안 만들어
  //   meta가 없으면 조용히 무시되므로 meta부터 세운다(read-modify-write 아님 — 단문 원자).
  // ⛔ 리마인드는 마커를 심지 않는다 — 리마인드는 같은 코호트 재접촉이지 새 회차가 아니다.
  //   전진시키면 1차와 리마인드 사이에 생긴 새 변화가 안 알려진 채 소진된다(다음 회차에서 사라진다).
  // ★ 2026-08-05: **정산 대기 마커도 같은 UPDATE에서** 심는다. 발송은 나갔는데 차감이 확정되지 않는 경우가
  //   있고(잔액 부족·DB 장애), 그것을 발송 상태(sent/sending)로 표현하면 상태와 정산이 한 축에 묶여
  //   "복구 패스가 상태를 먼저 바꾸는 순간 회수 근거가 사라지는" 구조가 된다(Codex 1R high).
  //   회차 스냅샷과 같은 형태로 정산 축을 분리한다 — 상태는 정상 마감하고, 정산은 이 마커가 들고 있다가
  //   settlePendingCharges가 같은 멱등키로 확정될 때 푼다(중복 차감은 멱등키가 막는다).
  const needsSnapshotSettle = segmentNeedsCycleBaseline(pj.target?.segmentKey || null) && pj.meta?.is_reminder !== true;
  // ⛔ 2026-08-04 2R(F2): 이 UPDATE 실패를 조용히 넘기면 변화 축은 settle 근거가 없어져 다음 회차에
  //   같은 사람들에게 다시 나간다. 발송은 이미 커밋됐으니 되돌릴 수 없다 — 1회 재시도하고, 그래도
  //   실패면 담당자에게 중복 가능성을 알린다(두 시스템 사이라 완전 원자화는 불가, 최소한 조용하지 않게).
  const markerSql = buildProposalSendMarkerSql(needsSnapshotSettle);
  let markerOk = false;
  for (let attempt = 0; attempt < 2 && !markerOk; attempt++) {
    try {
      await query(markerSql, [proposalId, campaignId]);
      markerOk = true;
    } catch (e: any) {
      console.warn(`[ContinuousOperator AutoSend] campaign_id 기록 ${attempt + 1}차 실패:`, e?.message);
    }
  }
  if (!markerOk) {
    // 마커가 못 심겼다 = 회차 마감·정산 대조의 근거가 없다. 발송은 이미 커밋돼 되돌릴 수 없으니 알린다.
    await notify(
      '[AI 자동마케팅] 확인 필요',
      `'${op.name || ''}' 발송은 나갔지만 마감 기록이 실패했습니다. ${needsSnapshotSettle ? '다음 회차에 같은 분들이 다시 잡힐 수 있고, ' : ''}크레딧 정산이 자동으로 확인되지 않을 수 있어 담당자 확인이 필요합니다.`,
    );
  }

  // ★ 2026-07-03 Gap5 Layer2: 고객별 발송 카운터 (예측 분모 전용, fire-and-forget — 발송·돈 무영향, campaignRef 멱등)
  //   서버사이드 필터 적재라 id를 Node로 안 들고온다(대량 상한 제거와 정합). 발송 추출과 동일 where.
  void recordCustomerSendsByFilter({
    companyId,
    campaignRef: `op:${campaignId}`,
    filterWhere, filterParams, storeFilter: sendStoreFilter, baseParams: sendBaseParams,
    // ⛔ 2R 정정: 발송 뒤 재조회에 피로도를 다시 걸지 않는다. 같은 발송 경로의 recordFatigueSends가 먼저 끝나면
    //   방금 보낸 고객이 cap에 걸려 분모에서 빠진다(cap=1이면 전원 누락). 실행 순서에 따라 결과가 달라지는 축을 뺀다.
    //   ⚠ 이 경로는 재설계 이전부터 피로도를 안 봤다(회귀 아님). 실제 수신자 원장 연결은 별건.
    gates: { excludeClickedSince: sendGates.excludeClickedSince, consentTrue: sendGates.consentTrue },
  });

  // ★ 2026-10-24 X2 — 발송 크레딧은 캠페인을 만들기 전에 이미 걷었다(위 · 마이너스 0). 옛 「발송 뒤 차감 + 정산 표식」 갈래 삭제.

  // 완료 표시 + 통지 — 큐에 넣은 것은 「발송 시작」이다(결과는 캠페인 마감이 정한다 · 결함 10).
  await query(
    `UPDATE operator_proposals SET status = 'sent', auto_sent_at = NOW() WHERE id = $1::uuid AND status = 'sending'`,
    [proposalId],
  );
  await notify('[AI 자동마케팅] 발송 시작', `'${op.name || ''}' 발송을 시작했어요(${recipientTotal.toLocaleString('ko-KR')}명). 결과는 발송이 끝나면 발송 결과에서 볼 수 있어요.`);

  // ★ 2026-07-12 C-2: 예산 사용 임계 알림 — 이번 발송으로 임계 비율 선을 처음 넘는 순간 1회(교차 판정 = 멱등).
  //   소진 집계는 예산 가드와 동일 기준(cost_estimate·동일 status 집합), 이번 제안은 id 제외로 "이전 소진"을 만든다.
  try {
    const spentRes = await query(
      `SELECT ${operatorSpendSql('o', 'month', '$2::uuid')} AS spent_month,
              ${operatorSpendSql('o', 'today', '$2::uuid')} AS spent_today
         FROM continuous_operators o WHERE o.id = $1::uuid`,
      [p.operator_id, proposalId],
    );
    const budgetAlert = decideBudgetAlert({
      budgetMonthly: op.budget_monthly != null ? Number(op.budget_monthly) : null,
      budgetDaily: op.budget_daily != null ? Number(op.budget_daily) : null,
      thresholdPct: Number(op.budget_alert_threshold),
      spentMonthBefore: Number(spentRes.rows[0]?.spent_month) || 0,
      spentTodayBefore: Number(spentRes.rows[0]?.spent_today) || 0,
      addedCost: measuredCost ?? (Number(p.cost_estimate) || 0),   // 실측을 못 남긴 경우만 제안 행 값(그 행에 남은 값과 같다)
    });
    if (budgetAlert.alert) {
      await notify('[AI 자동마케팅] 예산 사용 알림', `'${op.name || ''}' ${budgetAlert.message}`);
    }
  } catch (alertErr: any) {
    console.warn('[ContinuousOperator AutoSend] 예산 알림 경고:', alertErr?.message);
  }

  // ★ Phase2 A — 발송된 변이에 실측 trial(sent_count) 누적 → 다음 제안 Bandit 추천 정교화(클릭/전환은 추적 경로에서 별도 누적).
  if (chosenVariantId) {
    await recordVariantReward({ variantId: chosenVariantId, sent: recipientTotal, clicked: 0, converted: 0 })
      .catch((e: any) => console.warn('[ContinuousOperator AutoSend] Bandit trial 기록 경고:', e?.message));
  }

  // ★ Phase3 C — 다단계 시퀀스: 1차 발송 성공 시 설정돼 있으면 N일 후 미반응자 리마인드 예약(리마인드의 리마인드는 막음).
  //   2026-08-04 되살림 — 코호트(1차 캠페인 id)·발신번호·채널·1차 발송 시각을 넘겨 예약이 자체 완결되게 한다.
  //   미클릭 기준은 **1차 발송 커밋 직후 시각** — 여기까지 오는 사이(크레딧·마커 처리)의 클릭도 반응이다.
  //   예약 실패는 통지한다 — 켜 놨는데 조용히 안 나가는 상태가 이 기능의 원죄였다.
  if (op.sequence_enabled === true && pj.meta?.is_reminder !== true) {
    // 2R(#4·#6): 기준 시각은 캠페인 커밋 직후 캡처값, 수신 수는 claim 시점 값이 아니라 **실발송 실측**.
    await scheduleSequenceReminder(
      op, p, pj, companyId, campaignId, callback, msgType,
      primarySentAt || new Date(), recipientTotal,
      capPath ?? 'human_approved',   // ★ 2026-11-02 설계서 3-2 A — 리마인드 = 1차가 따른 갈래(null = 지금 승인 발송 = 사람 승인)
    ).catch(async (e: any) => {
      console.warn('[ContinuousOperator Sequence] 리마인드 예약 경고:', e?.message);
      await notify('[AI 자동마케팅] 리마인드 예약 실패',
        `'${op.name || ''}' 리마인드 예약 중 오류가 발생했습니다. 자동마케팅 화면에서 확인해 주세요.`);
    });
  }

  // ★ 2026-08-04(R4): 스냅샷 전진은 여기서 하지 않는다 — 위 발송 커밋 마커가 심은
  //   cycleSnapshotPending을 settlePendingCycleSnapshots 패스가 캠페인 종결 확인 후 처리한다.
  return { action: 'sent', campaignId, sentCount: recipientTotal };
}

/**
 * ⛔ 2026-08-03 — 세그먼트 계약 컬럼이 운영에 있는지 판정.
 *
 * 왜 이렇게까지 하나: 8R에서 "부분 마이그레이션(한 컬럼만 존재)에 폴백이 계약을 남긴다"는 지적을 받고
 * 폴백을 통째로 지웠는데, 그러면 **배포와 DDL 사이 구간에서 자동마케팅 수정 저장이 전부 503**이 된다.
 * 화면은 계약 필드를 항상 함께 보내기 때문이다. 지적은 맞았지만 그 처방은 기능을 멈춘다.
 * 스키마를 실제로 보고 셋으로 가른다 — 둘 다 있으면 쓰고, 둘 다 없으면 옛 방식으로 저장되고,
 * 하나만 있으면(진짜 위험한 상태) 그때만 막는다.
 *
 * 캐시는 "준비됨"만 기억한다. 아직이면 매번 다시 본다 — DDL은 배포 뒤에 돌고, 그때 재기동 없이 자동 활성돼야 한다.
 */
/**
 * ★ 2026-10-05 신뢰 설계 칸(설계서 §3) 준비 여부 — 옛 hasSegmentColumns 와 같은 형태(준비됨만 캐시 · DDL 뒤 재기동 없이 활성).
 *   준비 전 = 칸 조건 · 직접 쓴 문안 · 승인 기간만 503, 축 계약 · 회차 · 발송은 그대로. 회차 기록 쓰기는 건너뛴다.
 */
let operatorV2ColumnsReadyCache = false;
/** ★ 2026-10-29 목소리 꼴 칸 결정 칸 준비 여부(준비됨만 캐시 · DDL 뒤 재기동 없이 활성) */
let voiceFormColumnReadyCache = false;
export async function hasVoiceFormColumn(): Promise<boolean> {
  if (voiceFormColumnReadyCache) return true;
  const r = await query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'continuous_operators' AND column_name = 'voice_form'`);
  voiceFormColumnReadyCache = r.rows.length > 0;
  return voiceFormColumnReadyCache;
}

export async function hasOperatorV2Columns(): Promise<boolean> {
  if (operatorV2ColumnsReadyCache) return true;
  const r = await query(
    `SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_name = 'continuous_operators'
        AND column_name IN ('audience_filters', 'copy_mode', 'fixed_copy', 'approved_until', 'approval_meta', 'round_log')`,
  );
  operatorV2ColumnsReadyCache = (Number(r.rows[0]?.n) || 0) === 6;
  return operatorV2ColumnsReadyCache;
}

/** 회차 기록 한 줄 추가(최근 60) — 실패해도 회차 흐름에 영향 없음 */
async function appendRoundLog(operatorId: string, entry: Omit<RoundLogEntry, 'at'>): Promise<void> {
  try {
    if (!(await hasOperatorV2Columns())) return;
    const row = JSON.stringify([{ at: new Date().toISOString(), ...entry }]);
    await query(
      `UPDATE continuous_operators
          SET round_log = (
            SELECT COALESCE(jsonb_agg(e ORDER BY i), '[]'::jsonb) FROM (
              SELECT e, i FROM jsonb_array_elements(COALESCE(round_log, '[]'::jsonb) || $2::jsonb) WITH ORDINALITY AS t(e, i)
               ORDER BY i DESC LIMIT 60
            ) s
          )
        WHERE id = $1::uuid`,
      [operatorId, row],
    );
  } catch (e: any) {
    console.warn('[ContinuousOperator] 회차 기록 경고:', e?.message);
  }
}

/** 직접 쓴 문안의 스팸 검사 결과를 지문과 함께 저장 — 같은 문안이면 다음 회차는 검사하지 않는다(Q17) */
async function recordFixedCopySpam(operatorId: string, hash: string, record: SpamCheckRecord): Promise<void> {
  if (!(await hasOperatorV2Columns())) return;
  await query(
    `UPDATE continuous_operators
        SET fixed_copy = jsonb_set(fixed_copy, '{spam}', $2::jsonb, true)
      WHERE id = $1::uuid AND copy_mode = 'fixed' AND jsonb_typeof(fixed_copy) = 'object'`,
    // ★ 2026-11-06 C109 — 판정 + 반려 사유 = 한 값(SpamCheckRecord · 칸 이름 status 는 옛 그대로)
    [operatorId, JSON.stringify({ hash, status: record.result, rejection: record.rejection ?? null, checkedAt: new Date().toISOString() })],
  );
}

/** 직접 쓴 문안 입력 정규화(EUC-KR 안전화 · 길이) — 비면 null */
export function normalizeFixedCopyInput(raw: { subject?: string; body?: string } | null | undefined): FixedCopy | null {
  // ★ 2026-11-06 C109 D6(구조체크 S11) — 사람이 쓴 글 = 막고 위치 안내(400 UNSUPPORTED_CHARS · 옛: 안전화가 조용히 지웠다)
  assertSmsTextSendable([{ label: '본문', text: typeof raw?.body === 'string' ? raw.body : null }, { label: '제목', text: typeof raw?.subject === 'string' ? raw.subject : null }]);
  const body = typeof raw?.body === 'string' ? stripIncompatibleEmojis(raw.body).trim().slice(0, 2000) : '';
  if (!body) return null;
  const subject = typeof raw?.subject === 'string' ? stripIncompatibleEmojis(raw.subject).trim().slice(0, 40) : '';
  return { subject, body };
}

/** 미리보기 결과를 첫 회차로 쓸 때 대상 수 · 비용만 방금 센 값으로(문안은 그대로) */
/** 대상 계약(축 · 옛 축 힌트 · 고정 칸 조건) — 없으면 null = 옛 자유 해석(조건 확인 전 자동 발송 0 · Q12). 회차 · 발송 직전 · 승인 창 공용 */
export function operatorContract(
  op: Pick<ContinuousOperator, 'segmentKey' | 'targetHint' | 'audienceConditions'>,
): { key: string | null; conditions: AudienceCondition[] | null } | null {
  const key = op.segmentKey || op.targetHint || null;
  if (key) return { key, conditions: null };
  return op.audienceConditions && op.audienceConditions.length > 0 ? { key: null, conditions: op.audienceConditions } : null;
}

/** 회차 결과의 대상 칸 = 저장된 계약(발송 재추출 · 명단 · 화면 기준이 이것을 읽는다) */
function contractTarget(operator: ContinuousOperator, contractKey: string | null, conditions: AudienceCondition[] | null): Record<string, any> {
  if (contractKey) {
    const key = normalizeSegmentKey(contractKey);
    if (!key) throw new UserFacingError(400, 'SEGMENT_UNKNOWN', '알 수 없는 발송 대상이에요. 화면을 새로 고친 뒤 대상을 다시 골라 주세요.');
    const params = normalizeSegmentParams(key, operator.segmentParams);
    return { segmentKey: key, segmentParams: params, filters: {}, criteria: contractCriteriaText(key, params, null) };
  }
  const list = conditions || [];
  return { segmentKey: null, segmentParams: null, filters: conditionsToFilters(list), criteria: contractCriteriaText(null, null, list.length ? describeConditions(list) : null) };
}

/** 예약된 회차의 대상 칸 = 운영자의 지금 계약인가(축 · 파라미터 · 칸 조건 · 키 순서 무관) — 발송 직전 게이트 */
export function proposalMatchesContract(target: any, op: ContinuousOperator): boolean {
  const c = operatorContract(op);
  if (!c || !target || typeof target !== 'object') return false;
  let want: Record<string, any>;
  try { want = contractTarget(op, c.key, c.conditions); } catch { return false; }
  const key = target.segmentKey ? normalizeSegmentKey(target.segmentKey) : null;
  if (key !== want.segmentKey) return false;
  if (key && stableJson(normalizeSegmentParams(key, target.segmentParams)) !== stableJson(want.segmentParams)) return false;
  return stableJson(target.filters || {}) === stableJson(want.filters);
}

/**
 * 수신자 적재 = 회차의 대상 칸이 운영자의 지금 계약과 같을 때만 — 운영자 행 공유 잠금 + 비교 + 적재를 한 트랜잭션에서(Codex 3R).
 *   계약 저장(approveOperatorWindow UPDATE)은 이 적재가 끝난 뒤에 된다 = 「적재가 먼저면 옛 계약 회차 · 저장이 먼저면 보류」 둘 중 하나.
 *   null = 달라서 적재하지 않았다.
 */
export async function stageIfContractMatches(operatorId: string, target: any, insSql: string, insParams: any[]): Promise<number | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(`SELECT to_jsonb(o) AS op_row FROM continuous_operators o WHERE o.id = $1::uuid FOR SHARE`, [operatorId]);
    if (!r.rows[0]?.op_row || !proposalMatchesContract(target, mapRowToOperator(r.rows[0].op_row))) {
      await client.query('ROLLBACK');
      return null;
    }
    const n = (await client.query(insSql, insParams)).rowCount || 0;
    await client.query('COMMIT');
    return n;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

function withMeasuredCount(precomputed: any, count: number): any {
  const unit = Number(precomputed?.cost?.unitCost);
  return {
    ...precomputed,
    target: { ...(precomputed?.target || {}), count },
    cost: Number.isFinite(unit)
      ? { ...(precomputed?.cost || {}), estimated: Math.round(unit * count), breakdown: `${count.toLocaleString()}건 × ${unit.toLocaleString()}원` }
      : precomputed?.cost,
  };
}

/**
 * 직접 쓴 문안 회차 결과 — 문안 생성 AI 없이 오케스트레이터 결과와 같은 모양(제안 저장 · 화면 · 발송이 그대로 읽는다)
 * ★ 2026-12-04 C177(B-1202-1 · R122) 검수 = 실제 판정(옛: 통과 고정) · AI 회차와 같은 기준으로 자동 실행 판정에 들어간다
 */
async function buildFixedCopyRoundResult(operator: ContinuousOperator, loaded: OperatorCompanyContext, count: number): Promise<any> {
  const channel = operator.channel.toUpperCase();
  const costs = getCompanyCosts(loaded.companyInfo as any) as Record<string, number>;
  const unitCost = Number(costs[operator.channel]) || Number(costs.sms) || 0;
  const body = operator.fixedCopy?.body || '';
  const subject = operator.fixedCopy?.subject || '';
  return {
    target: {
      count,
      totalCount: Number(loaded.customerStats?.total) || 0,
      suggestedName: operator.name,   // 대상 칸(축 · 조건 · 기준 설명) = 회차의 계약 스탬프(contractTarget)
    },
    messages: [{ variantId: 'A', variantName: '직접 쓴 문안', concept: '', body, subject, byteCount: eucKrByteLength(body), byteWarning: false, score: 0 }],
    recommendation: 'A',
    recommendationReason: '직접 쓰신 문안을 그대로 보냅니다.',
    channel: { recommended: channel, reason: '직접 쓴 문안', isAd: true },
    compliance: await checkCompliance(body, channel, true, operator.companyId),
    cost: { estimated: Math.round(unitCost * count), unitCost, breakdown: `${count.toLocaleString()}건 × ${unitCost.toLocaleString()}원` },
    meta: { copyMode: 'fixed' },
  };
}

/**
 * ★ 2026-10-05 승인(첫 주 · 다음 주 · 조건 확인) — 승인 기간과 (있으면) 대상 계약 · 문안 분기를 **한 문장**에서 저장한다.
 *   계약을 바꾸면 옛 축 힌트는 해제한다(대상 모드는 하나). 칸이 준비되기 전이면 던진다(라우트 503).
 */
export async function approveOperatorWindow(input: {
  companyId: string;
  operatorId: string;
  userId: string;
  contract?: { segmentKey: string | null; segmentParams: Record<string, number> | null; conditions: AudienceCondition[] | null } | null;
  copy?: { mode: 'ai' | 'fixed'; fixedCopy: FixedCopy | null } | null;
  benefitContent?: string | null;
  /** ★ 2026-10-29 이 창에서 다시 답한 목소리 꼴 칸 결정(없으면 그대로) */
  voiceForm?: VoiceFormDecision | null;
  /** 화면이 확인한 승인 기간 — 있으면 그대로 저장(지금 시각으로 다시 계산하면 본 것과 다른 기간이 된다 · Codex 3R) */
  window?: { startAt: Date; until: Date; rounds: Date[] } | null;
  /** ★ 1024 승인 창에서 답한 주기(③ · ② 「매월로」) — 있으면 주기 · 날짜 · 다음 생성 시각을 함께 저장한다(창이 보여 준 회차 = 저장한 일정 · Codex 2R · 3R) */
  schedule?: { schedule: OperatorSchedule; scheduleDayOfWeek: number | null; scheduleDayOfMonth: number | null } | null;
  /** ★ 1024 승인 창을 열 때의 일정 — 잠근 행의 일정과 다르면(창을 연 뒤 편집) 저장하지 않는다(409 · Codex 3R) */
  seenSchedule?: OperatorScheduleShape | null;
  /** ★ 2026-11-17 C142 — 승인 창이 본 반복 짝의 지문(창에서 고름 또는 승인 기록에서 이어받음) · 최종 짝 지문과 다르면 400 */
  repeatAck?: string | null;
  now?: Date;
}): Promise<{ until: Date; startAt: Date; rounds: Date[] } | null> {
  if (!(await hasOperatorV2Columns())) {
    throw new Error('DB 마이그레이션 필요: continuous_operators approved_until column does not exist');
  }
  const contract = input.contract || null;
  if (contract) {
    if (contract.segmentKey) {
      const k = normalizeSegmentKey(contract.segmentKey);
      if (!k) throw new UserFacingError(400, 'SEGMENT_UNKNOWN', '알 수 없는 발송 대상이에요. 화면을 새로 고친 뒤 대상을 다시 골라 주세요.');
      await assertSegmentUsable(input.companyId, k);
    } else if (!contract.conditions || contract.conditions.length === 0) {
      throw new AudienceRequiredError();
    }
  }
  const copy = input.copy || null;
  if (copy?.mode === 'fixed' && !copy.fixedCopy?.body) throw new UserFacingError(400, 'FIXED_COPY_EMPTY', '직접 쓴 문안이 비어 있어요. 문안을 넣어 주세요.');
  const contractKey = contract ? (contract.segmentKey ? normalizeSegmentKey(contract.segmentKey) : null) : undefined;
  // ★ 2026-10-24 짝 판정 · 저장 = 한 트랜잭션 · 행 잠금(편집과 같은 함수 · Codex 2R)
  const win = await withTransaction(async (run) => {
    const checked = await lockAndCheckPairing(run, input.companyId, input.operatorId, {
      schedule: input.schedule?.schedule,
      segmentKey: contractKey,
      segmentParams: contract && contractKey ? (contract.segmentParams ?? null) : undefined,
      conditions: contract ? (contractKey ? null : contract.conditions) : undefined,
    }, 'always', input.seenSchedule, input.repeatAck ?? null);
    if (!checked) return null;
    const op = checked.op;
    const win = input.window || computeApprovalWindow(op, input.now);
    const params: any[] = [
      input.operatorId, input.companyId, win.until,
      JSON.stringify({
        approvedAt: new Date().toISOString(), approvedBy: input.userId, windowStart: win.startAt.toISOString(), renewalNoticeFor: null,
        ...(checked.repeatAck ? { repeatAck: checked.repeatAck } : {}),   // ★ C142 승인 = 그 짝의 반복 동의를 다시 적는다(반복 아님 = 남기지 않음)
      }),
    ];
    const sets: string[] = ['approved_until = $3', 'approval_meta = $4::jsonb', 'updated_at = NOW()'];
    if (contract) {
      const segKey = contractKey ?? null;
      params.push(segKey, segKey ? JSON.stringify(normalizeSegmentParams(segKey, contract.segmentParams)) : null,
        !segKey && contract.conditions ? JSON.stringify({ conditions: contract.conditions, confirmedAt: new Date().toISOString() }) : null);
      sets.push(`segment_key = $${params.length - 2}`, `segment_params = $${params.length - 1}::jsonb`, `audience_filters = $${params.length}::jsonb`, 'target_hint = NULL');
    }
    if (copy) {
      params.push(copy.mode === 'fixed' ? 'fixed' : null, copy.mode === 'fixed' && copy.fixedCopy ? JSON.stringify(copy.fixedCopy) : null);
      sets.push(`copy_mode = $${params.length - 1}`, `fixed_copy = $${params.length}::jsonb`);
    }
    if (input.benefitContent !== undefined) {
      params.push(normalizeOperatorBenefit(input.benefitContent));
      sets.push(`benefit_content = $${params.length}`);
    }
    if (input.voiceForm) {
      if (!(await hasVoiceFormColumn())) throw new Error('DB 마이그레이션 필요: continuous_operators voice_form column does not exist');
      params.push(JSON.stringify(readVoiceFormDecision(input.voiceForm)));
      sets.push(`voice_form = $${params.length}::jsonb`);
    }
    // ★ 2026-10-24 승인 창 ③ 「매월로」 = 그 주기 · 날짜로 저장(다음 생성 시각도 같은 함수로 · 편집과 같은 계산 · 주기가 같아도 날짜는 창의 값)
    if (input.schedule) {
      const s = input.schedule;
      const dow = s.schedule === 'weekly' ? s.scheduleDayOfWeek : null;
      const dom = s.schedule === 'monthly' || s.schedule === 'yearly' ? s.scheduleDayOfMonth : null;
      const month = s.schedule === 'yearly' ? op.scheduleMonth : null;
      const nextRunAt = computeNextGenerationRun(s.schedule, op.scheduleTime, dow, dom, month, resolveAutoSendLeadMinutes(op.autoSendLeadMinutes)).nextRunAt;
      params.push(s.schedule, dow, dom, nextRunAt);
      sets.push(`schedule = $${params.length - 3}`, `schedule_day_of_week = $${params.length - 2}`, `schedule_day_of_month = $${params.length - 1}`, `next_run_at = $${params.length}`);
    }
    const r = await run(
      `UPDATE continuous_operators SET ${sets.join(', ')} WHERE id = $1::uuid AND company_id = $2::uuid AND status <> 'archived' RETURNING id`,
      params,
    );
    return r.rows.length === 0 ? null : win;
  });
  if (!win) return null;
  // ★ 2026-10-24 Q6 — 혜택을 다시 정했으면 열린 제안의 지금 문안을 다시 검사한다(발송 관문 = 통과 지문)
  if (input.benefitContent !== undefined) {
    void recheckOpenProposals(input.operatorId, input.companyId).catch((e: any) => console.warn('[ContinuousOperator] 재검사 시작 경고:', e?.message));
  }
  return win;
}

/** 승인 기간 끝나기 24시간 안 = 요약 + 다음 승인 요청 1통(기간마다 1회 · 선점 뒤 발송) */
async function runApprovalRenewalNotices(): Promise<void> {
  if (!(await hasOperatorV2Columns())) return;
  const rows = await query(
    `SELECT * FROM continuous_operators
      WHERE status = 'active' AND approved_until IS NOT NULL
        AND approved_until > NOW() AND approved_until <= NOW() + INTERVAL '24 hours'
        AND (approval_meta->>'renewalNoticeFor') IS NULL
      ORDER BY approved_until`,   // LIMIT 없음 — 실패해 다시 고르는 행이 뒤 행을 막지 않게(Codex 2R · 24시간 안 만료분만이라 적다)
  );
  for (const row of rows.rows) {
    const op = mapRowToOperator(row);
    if (!op.approvedUntil) continue;
    const key = op.approvedUntil.toISOString();
    if (op.approvalMeta?.renewalNoticeFor === key) continue;
    const claim = await query(
      `UPDATE continuous_operators
          SET approval_meta = jsonb_set(COALESCE(approval_meta, '{}'::jsonb), '{renewalNoticeFor}', to_jsonb($2::text), true)
        WHERE id = $1::uuid AND approved_until = $3::timestamptz
          AND (approval_meta->>'renewalNoticeFor') IS DISTINCT FROM $2::text
        RETURNING id`,
      [op.id, key, op.approvedUntil],
    );
    if (claim.rows.length === 0) continue;
    const since = approvalSummarySince(op.approvalMeta?.windowStart, op.autoSendLeadMinutes, new Date(op.approvedUntil.getTime() - 7 * 24 * 60 * 60 * 1000));
    let sentRounds = 0;
    let people = 0;
    let held = 0;
    try {
      ({ sentRounds, people, held } = await approvalWindowSummary(op.id, since));
    } catch (e: any) {
      console.warn('[ContinuousOperator Approval] 요약 집계 경고:', e?.message);
    }
    const untilLabel = op.approvedUntil.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' });
    const sent = await notifyOperatorAdmins(op, '[AI 자동마케팅] 다음 승인 요청', buildRenewalNoticeBody({
      name: op.name, untilLabel, sentRounds, people, emptyDays: countEmptyRounds(op.roundLog, since), held,
    })).catch((e: any) => { console.warn('[ContinuousOperator Approval] 갱신 안내 발송 경고:', e?.message); return false; });
    if (!sent) {
      // 적재 실패 = 선점을 풀어 다음 워커 주기에 다시 보낸다(같은 기간일 때만 · Codex 1R)
      // ponytail: 선점과 적재 사이에 프로세스가 죽으면 그 기간 안내는 빠진다 — 필요해지면 안내 작업 표(멱등키)로
      await query(
        `UPDATE continuous_operators SET approval_meta = approval_meta - 'renewalNoticeFor'
          WHERE id = $1::uuid AND approved_until = $2::timestamptz AND (approval_meta->>'renewalNoticeFor') = $3::text`,
        [op.id, op.approvedUntil, key],
      ).catch((e: any) => console.warn('[ContinuousOperator Approval] 선점 해제 경고:', e?.message));
    }
  }
}

let segmentColumnsReadyCache = false;
async function hasSegmentColumns(): Promise<boolean> {
  if (segmentColumnsReadyCache) return true;
  const r = await query(
    `SELECT COUNT(*)::int AS n FROM information_schema.columns
      WHERE table_name = 'continuous_operators' AND column_name IN ('segment_key', 'segment_params')`,
  );
  const n = Number(r.rows[0]?.n) || 0;
  if (n === 1) {
    throw new Error('DB 마이그레이션 필요: continuous_operators segment column 하나만 존재합니다(두 컬럼 동시 추가 필요)');
  }
  segmentColumnsReadyCache = n === 2;
  return segmentColumnsReadyCache;
}

/**
 * ⛔ 2026-08-03 8R — 주인 없는 staging 정리. 캠페인이 소유권을 가져가기 전에 빠져나가는 모든 경로에서 부른다.
 *   전화번호·이름이 담긴 행이라 남겨 두면 안 되고, 이 테이블을 청소하는 워커도 따로 없다.
 *   삭제 실패는 삼키지 않고 남긴다(정리 대상이 남았다는 사실이 로그에 보여야 사람이 치울 수 있다).
 */
/** proposal_json.meta가 없으면 세운다(jsonb_set은 중간 키를 만들지 않는다) — 표식 문장의 공통 바탕 */
const PROPOSAL_META_BASE_SQL = `jsonb_set(COALESCE(proposal_json, '{}'::jsonb), '{meta}', COALESCE(proposal_json->'meta', '{}'::jsonb))`;

/**
 * 발송 커밋 표식 문장 — campaign_id + 정산 대기(chargePending) + (변화 축이면) 회차 스냅샷 대기.
 * ★ 2026-09-26 한줄로 V2 m104 — 발송 경로와 회복 경로(reconcileStuckSending)가 같은 문장을 쓴다(한쪽만 바뀌면 회복이 정산을 빠뜨린다).
 * `onlyIfUnmarked` = 회복 경로: 아직 표식이 없는 행만(발송 경로가 늦게라도 적었으면 덮지 않는다).
 */
function buildProposalSendMarkerSql(needsSnapshotSettle: boolean, onlyIfUnmarked: boolean = false): string {
  // ★ 2026-10-24 X2 — 발송 크레딧은 보내기 직전에 걷는다 → 정산 대기 표식(chargePending)을 심지 않는다(옛 표식은 settlePendingCharges 가 마저 푼다)
  const json = needsSnapshotSettle ? `jsonb_set(${PROPOSAL_META_BASE_SQL}, '{meta,cycleSnapshotPending}', 'true'::jsonb)` : PROPOSAL_META_BASE_SQL;
  return `UPDATE operator_proposals SET campaign_id = $2::uuid, proposal_json = ${json}
       WHERE id = $1::uuid${onlyIfUnmarked ? ' AND campaign_id IS NULL' : ''}`;
}

async function cleanupOrphanStaging(stagingId: string): Promise<void> {
  if (!stagingId) return;
  try {
    await query(`DELETE FROM campaign_send_staging WHERE staging_id = $1::uuid`, [stagingId]);
  } catch (e: any) {
    console.error(`[ContinuousOperator AutoSend] staging 정리 실패 — 수동 삭제 필요 staging_id=${stagingId}:`, e?.message || e);
  }
}

/**
 * ★ Phase3 C — 다단계 시퀀스 리마인드. 1차 발송 성공 직후 호출.
 *
 * ⛔ 2026-08-03 4R — 지금은 만들지 않는다. 대상을 보장할 수 없기 때문이다.
 *   리마인드의 정의는 "1차를 받고 반응하지 않은 사람"인데 우리는 1차 수신자 집합을 갖고 있지 않다.
 *   조건을 발송 시점에 다시 컴파일하므로 1차 때 조건 밖이었다가 나중에 들어온 고객(등급 승급 등)이 대상에 들어온다.
 *   등록 시각 경계를 덧대 봤지만 신규 유입만 막고 조건 변동 진입은 못 막는 부분 방어였다.
 *   campaign_send_staging은 워커가 수신거부·중복을 지우고 처리 후 삭제하므로 사후 조인으로도 복원할 수 없다
 *   (스키마 실측: customer_id 없음 / direct-send-worker.ts 삭제 3곳).
 *   → 수신자 원장을 세우기 전까지 보류하고 사유를 담당자에게 알린다. 잘못된 대상에 보내느니 안 보낸다.
 */
/** 스팸 검증 대기 중 리마인드의 사유 문구 — 승격 CAS가 이 값으로만 올린다(사람 조작과 경합 금지). */
const REMINDER_SPAM_PENDING_REASON = '리마인드 문안 스팸 검증 중. 통과하면 자동 예약됩니다';

/**
 * ★ 2026-08-04 2R(#3·c) — '검증 중' 좀비 대조. 분리 실행이 크래시하면 승격도 실패 표기도 없이
 * admin_review('검증 중')로 남는다. 자동 발송은 안 되지만(fail-closed) 화면 사유가 영원히 거짓이 된다.
 * 10분(검증 상한 5분의 2배) 넘은 행을 "확인 필요"로 전환하고 담당자에게 1회 통지한다 —
 * 사유 전환이 곧 재통지 차단(CAS)이라 별도 마커가 필요 없다(수렴).
 */
async function sweepStaleSpamPendingReminders(): Promise<void> {
  const stale = await query(
    `UPDATE operator_proposals p SET auto_execute_reason = '리마인드 문안 검증이 완료되지 않았습니다. 문안 확인 후 승인해 주세요'
      WHERE p.status = 'admin_review' AND p.auto_execute_reason = $1
        AND p.created_at < NOW() - INTERVAL '10 minutes'
      RETURNING p.id, p.company_id, p.operator_id`,
    [REMINDER_SPAM_PENDING_REASON],
  );
  for (const row of stale.rows as any[]) {
    const opRes = await query(
      `SELECT name, admin_phone_numbers, backup_admin_phone, created_by FROM continuous_operators WHERE id = $1::uuid`,
      [row.operator_id],
    ).catch(() => ({ rows: [] as any[] }));
    const op = opRes.rows[0] || {};
    await notifyOperatorAdmins(
      {
        adminPhoneNumbers: Array.isArray(op.admin_phone_numbers) ? op.admin_phone_numbers : [],
        backupAdminPhone: op.backup_admin_phone || null,
        companyId: row.company_id,
        createdBy: op.created_by || null,
      },
      '[AI 자동마케팅] 리마인드 확인 필요',
      `'${op.name || ''}' 리마인드 문안 검증이 완료되지 않았습니다. 자동마케팅 화면에서 문안 확인 후 승인해 주세요.`,
    ).catch((e: any) => console.warn('[ContinuousOperator Sequence] 검증 잔존 통지 경고:', e?.message));
  }
}

/**
 * ★ 2026-08-04 리마인드 되살림 — 1차 발송 성공 직후 미반응자 리마인드를 예약한다.
 *
 * 2026-08-03에 보류한 이유는 "1차 수신자 집합을 모른다"였다. 이제 안다 — 발송 큐가 그 원장이다
 * (`app_etc1` = 1차 캠페인 id, readCampaignQueuedPhones successOnly — 성공 코드만). 새 표는 만들지 않았다.
 * 발송 대상 = 1차 실수신 ∩ 지금 안전필터 ∩ 미클릭(1차 발송 시각 이후) ∩ 피로도 — dispatch의 코호트 분기가 소유.
 *
 * ⛔ 스팸 검증을 이 함수 안에서 기다리지 않는다(Codex 1R-c) — 검증 큐는 전역 직렬 FIFO에 건당 25~90초라
 *   동기로 기다리면 발송 워커·수동 승인 HTTP가 그만큼 멈추고, 완료 조회가 계속 실패하면 영구 대기다.
 *   대신 **admin_review('검증 중')로 먼저 durable하게 넣고**, 검증을 분리 실행으로 돌려 통과 시 CAS로
 *   scheduled 승격, 실패·시간초과 시 그대로 두고 통지한다. 크래시 = admin_review 잔존(사람 눈에 보이는
 *   fail-closed — 검증 없이 자동 발송되는 방향으로는 절대 안 넘어간다).
 * ⛔ 문안은 관리자 작성이라 AI 재생성 없이 1회만 검사한다(maxRetries 0 · regenerateCallback 없음).
 * 예약 실패류는 전부 통지한다 — 켜 놨는데 조용히 안 나가는 상태가 이 기능의 원죄였다.
 */
async function scheduleSequenceReminder(
  op: any, p: any, pj: any, companyId: string,
  primaryCampaignId: string, callback: string | null, primaryMsgType: string,
  /** 미클릭 판정 기준 = 1차 발송 커밋 직후 시각(호출부가 캡처) — 이 함수 진입 시각이 아니다. */
  primarySentAt: Date,
  /** 1차 실발송 실측 수(staging 적재 rowCount) — claim 시점 recipient_count가 아니다(2R #6). */
  actualRecipients: number,
  /** ★ 2026-11-02 설계서 3-2 A — 1차가 따른 상한 갈래(리마인드 발송 때 operatorCapPathOf 가 읽는다) */
  parentCapPath: OperatorCapPath,
): Promise<void> {
  const notifyCtx = {
    adminPhoneNumbers: Array.isArray(op.admin_phone_numbers) ? op.admin_phone_numbers : [],
    backupAdminPhone: op.backup_admin_phone || null,
    companyId,
    createdBy: op.created_by || null,
  };
  const tell = (title: string, body: string) =>
    notifyOperatorAdmins(notifyCtx, title, body)
      .catch((e: any) => { console.warn('[ContinuousOperator Sequence] 통지 경고:', e?.message); return false; });

  // EUC-KR 안전화(Codex 1R) — 관리자 문안도 AI 생성물과 같은 픽토그램 제거를 지난다. 내용어는 그대로,
  //   발송이 깨뜨릴 문자만 걷어낸다(SMS/LMS는 EUC-KR — 이모지는 게이트웨이에서 ?로 변형·전문 손상).
  const content = stripIncompatibleEmojis(
    typeof op.sequence_reminder_content === 'string' ? op.sequence_reminder_content : '',
  ).trim();
  const delayDays = typeof op.sequence_delay_days === 'number' && op.sequence_delay_days > 0
    ? Math.min(30, Math.floor(op.sequence_delay_days)) : null;
  if (!content || !delayDays) {
    await tell('[AI 자동마케팅] 리마인드 예약 안 함',
      `'${op.name || ''}' 리마인드 ${!content ? '문안이 입력되지 않아' : '대기 일수가 설정되지 않아'} 예약하지 않았습니다. 자동마케팅 수정에서 입력해 주세요.`);
    return;
  }

  // 채널 — 1차와 같게, 단 나가는 글이 SMS 한도를 넘으면 LMS 승격(잘림 방지 — 수동 편집 경로와 같은 규칙).
  // ★ 2026-11-18 C143 W4(Codex 설계 1R #2) — 유형 · 제목 · 예상 비용 = **확정 함수(operatorFinalCopy) 하나**의 결과로.
  //   옛: 혜택 치환 전 본문(광고 표기 없이)으로 따로 재 저장 → 아래 확정(치환 · 080 · 광고 표기)이 다른 유형을 내면 저장 SMS · 비용 SMS · 나가는 LMS · 제목 빈 글.
  //   080 조회가 실패하면 빈 값으로 판정하고(아래 검사 블록이 다시 읽는다) 예약은 막지 않는다(옛 갈래 = 이 함수는 080 을 읽지 않았다).
  let reminderOpt080 = '';
  try { reminderOpt080 = await getOpt080Number(op.created_by || null, companyId); } catch (e: any) { console.warn('[ContinuousOperator Sequence] 리마인드 080 조회 경고(빈 값으로 판정):', e?.message); }
  const baseType = (primaryMsgType === 'LMS' || primaryMsgType === 'MMS') ? primaryMsgType : 'SMS';
  const baseSubject = String(pj.messages?.[0]?.subject || op.name || '');
  const draftFinal = operatorFinalCopy({
    channel: { recommended: baseType, isAd: true },
    messages: [{ variantId: 'reminder', body: content, subject: baseSubject }],
  }, { benefit: op.benefit_content, opt080: reminderOpt080, callback: callback || '' });
  const reminderType = draftFinal?.msgType || baseType;
  const reminderSubject = reminderType === 'SMS' ? '' : baseSubject;

  // 예상 비용 — 1차 값 복사 금지(Codex 1R-e): SMS→LMS 승격이면 단가가 달라 표시 ≠ 실차감이 된다.
  //   리마인드 채널 단가 × 1차 수신 수(상한)로 다시 센다. 조회 실패 = 0(표시 전용 — 실차감은 발송 시 실측).
  let costEstimate = 0;
  try {
    const cRes = await query(
      `SELECT cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao, unit_price_basis FROM companies WHERE id = $1::uuid`,
      [companyId],
    );
    const costs = getCompanyCosts(cRes.rows[0] || {});
    const unit = reminderType === 'MMS' ? costs.mms : reminderType === 'LMS' ? costs.lms : costs.sms;
    costEstimate = Math.round((Number(actualRecipients) || 0) * (Number(unit) || 0));
  } catch (e: any) {
    console.warn('[ContinuousOperator Sequence] 리마인드 비용 추정 경고:', e?.message);
  }

  const scheduledAt = shiftToSendableHour(new Date(Date.now() + delayDays * 24 * 60 * 60 * 1000));
  const reminderPj = {
    // 표시용 — 실제 대상은 코호트(dispatch is_reminder 분기)라 target 조건은 발송에 안 쓰인다.
    target: pj.target || {},
    channel: { recommended: reminderType, isAd: true },
    messages: [{ variantId: 'reminder', variantName: '미반응자 리마인드', body: content, subject: reminderSubject }],
    meta: {
      is_reminder: true,
      capPath: parentCapPath,
      primary_campaign_id: primaryCampaignId,
      // 미클릭 판정 기준 시각 = 1차 발송 커밋 직후 — 이 함수까지 오는 사이의 클릭도 반응으로 인정된다.
      excludeClickedSince: primarySentAt.toISOString(),
    },
  };
  const ins = await query(
    `INSERT INTO operator_proposals (
      id, operator_id, company_id, proposal_json, recipient_count, cost_estimate,
      status, auto_executed, auto_execute_reason, scheduled_send_at, expires_at, created_at
    ) VALUES (
      gen_random_uuid(), $1::uuid, $2::uuid, $3::jsonb, $4, $5,
      'admin_review', false, $6, $7, $7::timestamptz + INTERVAL '7 days', NOW()
    ) RETURNING id`,
    [
      p.operator_id, companyId, JSON.stringify(reminderPj),
      // 상한 표시 — 1차 **실발송** 수(2R #6). 리마인드는 미반응자만 재추출이라 이보다 적다(사유에 명시).
      Number(actualRecipients) || 0,
      costEstimate,
      REMINDER_SPAM_PENDING_REASON,
      scheduledAt,
    ],
  );
  const reminderId = ins.rows[0]?.id;
  console.log(`[ContinuousOperator Sequence] ${op.name || ''} 리마인드 등록 ${reminderId} (D+${delayDays} · 스팸 검증 대기)`);

  // 분리 실행 — 발송 경로를 막지 않는다. 5분 상한(검증 큐 행 대비 — 초과 = 통과 아님, 안 보내는 방향).
  void (async () => {
    let spamPassed = false;
    let spamNote = 'error';
    let spamUnchecked = true;
    let spamRejection: string | null = null;   // ★ 2026-11-06 C109 E8 — 보낼 수 없는 글자 반려 문장(장애 갈래와 다른 안내)
    let reminderFp: string | null = null;
    try {
      const opt080 = await getOpt080Number(op.created_by || null, companyId);
      // ★ 2026-10-24 검사 글 = 나가는 글(operatorFinalCopy · 혜택 치환 · 080 · 회신번호) · 통과 지문을 발송 관문이 본다
      const rFinal = operatorFinalCopy(reminderPj, { benefit: op.benefit_content, opt080, callback: callback || '' });
      reminderFp = rFinal?.fingerprint ?? null;
      // ★ 2026-10-25 원장 #19 — 판정 셋(공용) · 검사 장애 = 다시 검사(상한 · 한 번마다 5분 상한) · 끝까지 장애 = 「검사를 못 함」 사유(차단과 가른다)
      const check = await spamVerdictWithRetry(() => Promise.race([
        autoSpamTestWithRegenerate({
          companyId,
          userId: op.created_by || companyId,
          callbackNumber: callback || '',
          messageType: (rFinal?.msgType || reminderType) as 'SMS' | 'LMS' | 'MMS',
          subject: rFinal?.subject || reminderSubject || undefined,
          variants: [{ variantId: 'reminder', messageText: rFinal?.body || content, subject: rFinal?.subject || reminderSubject || undefined }],
          isAd: true,
          rejectNumber: opt080 || undefined,
          maxRetries: 0,
        }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('spam-verify-timeout')), 5 * 60 * 1000)),
      ]), { label: `ContinuousOperator Sequence ${reminderId}` });
      spamPassed = check.verdict === 'pass';
      // ★ 2026-11-01 B1-4 — 확인 중 · 검사 중 = 「검사를 마치지 못함」 갈래(미통과로 적지 않는다 · 사람이 검사 · 승인)
      spamUnchecked = check.verdict === 'error' || isSpamHold(check.verdict);
      if (check.verdict === 'rejected') spamRejection = spamRejectionOf(check.variant);
      spamNote = check.raw;
    } catch (e: any) {
      console.warn('[ContinuousOperator Sequence] 리마인드 스팸 검증 예외:', e?.message);
    }
    // ★ C159 — 접수 거절 반려의 사유(글자 반려면 null = 옛 문장 그대로)
    const sendWhy = spamRejection != null && !isCharsRejection(spamRejection) ? (spamSendRejectionReason(spamRejection) || spamRejection) : null;
    if (spamPassed) {
      // CAS — '검증 중' 그대로일 때만 승격. 그 사이 사람이 승인·중지했으면 그 판단을 덮지 않는다.
      const up = await query(
        `UPDATE operator_proposals SET status = 'scheduled', auto_executed = true,
            auto_execute_reason = $2,
            proposal_json = jsonb_set(proposal_json, '{spamCheck}', jsonb_build_object('passedIndex', 0, 'fp', $4::text), true)
          WHERE id = $1::uuid AND status = 'admin_review' AND auto_execute_reason = $3
          RETURNING id`,
        [reminderId, `미반응자 리마인드: 1차 수신자 중 미클릭만 발송 시점 재추출 (D+${delayDays})`, REMINDER_SPAM_PENDING_REASON, reminderFp],
      ).catch((e: any) => { console.warn('[ContinuousOperator Sequence] 리마인드 승격 경고:', e?.message); return { rows: [] as any[] }; });
      if (up.rows.length > 0) console.log(`[ContinuousOperator Sequence] 리마인드 ${reminderId} 스팸 통과 — 예약 확정`);
    } else {
      // 2R(#3·b): 사유 갱신도 CAS — 0행이면 사람이 이미 승인·정지한 것이라 "미통과·승인 필요" 통지가 모순이 된다.
      const marked = await query(
        `UPDATE operator_proposals SET auto_execute_reason = $2
          WHERE id = $1::uuid AND status = 'admin_review' AND auto_execute_reason = $3
          RETURNING id`,
        [reminderId, sendWhy != null
          // ★ C159 — 접수 거절(차단된 주소 등) = 사유를 말한다(글자 반려 문장은 아래 그대로)
          ? `리마인드 문안의 검사 문자를 보내지 못해 자동 예약을 보류했어요: ${sendWhy}. 문안을 고친 뒤 승인해 주세요`
          : spamRejection != null
          ? `리마인드 문안에 문자로 보낼 수 없는 글자가 있어 자동 예약을 보류했어요: ${spamRejectionPlaces(spamRejection) || '위치를 확인해 주세요'}. 문안을 고친 뒤 승인해 주세요`
          : spamUnchecked ? '리마인드 문안 스팸 검사를 마치지 못했어요. 검사하거나 그대로 승인해 주세요' :`리마인드 문안 스팸 검증 미통과(${spamNote}). 문안 수정 후 승인 필요`, REMINDER_SPAM_PENDING_REASON],
      ).catch((e: any) => { console.warn('[ContinuousOperator Sequence] 리마인드 사유 갱신 경고:', e?.message); return { rows: [] as any[] }; });
      if (marked.rows.length > 0) {
        await tell('[AI 자동마케팅] 리마인드 검토 필요', sendWhy != null
          ? `'${op.name || ''}' 리마인드 문안의 검사 문자를 보내지 못해 자동 예약을 보류했습니다: ${sendWhy}. 문안을 고친 뒤 승인해 주세요.`
          : spamRejection != null
          ? `'${op.name || ''}' 리마인드 문안에 문자로 보낼 수 없는 글자가 있어 자동 예약을 보류했습니다: ${spamRejectionPlaces(spamRejection) || '위치를 확인해 주세요'}. 문안을 고친 뒤 승인해 주세요.`
          : spamUnchecked
          ? `'${op.name || ''}' 리마인드 문안의 스팸 검사를 마치지 못해 자동 예약을 보류했습니다. 제안 상세에서 검사하거나 그대로 승인해 주세요.`
          : `'${op.name || ''}' 리마인드 문안이 스팸 검증을 통과하지 못해 자동 예약을 보류했습니다. 문안 수정 후 승인해 주세요.`);
      }
    }
  })();
}

export function startContinuousOperatorScheduler(): void {
  const intervalMs = 60 * 1000; // ★ 2026-06-26: 1분마다 due 체크 (5분→1분) — 지정 시각 ±1분 내 생성(#5 생성 시각 지연 fix). next_run_at 인덱스 + LIMIT 100이라 부하 영향 낮음.
  setInterval(() => {
    runOperatorWorker().catch((err) => {
      console.error('[ContinuousOperator Worker] 예외:', err);
    });
    void runAutoSendPassTick();   // ★ 2026-11-02 E2-3 — 발송 패스 = 자기 가드 · 제안 생성이 길어도 매 분
  }, intervalMs);
  // boot 60초 후 1회 실행
  setTimeout(() => {
    runOperatorWorker().catch((err) => {
      console.error('[ContinuousOperator Worker] 초기 실행 예외:', err);
    });
  }, 60 * 1000);
  console.log('[ContinuousOperator Worker] 스케줄러 시작 (1분 주기)');
}

// ════════════════════════════════════════════════════════════════════
// 헬퍼
// ════════════════════════════════════════════════════════════════════

/**
 * ★ D227+ 종량제: AI 오퍼레이션 담당자 알림 — 무과금(회사 발송비 차감 X, 인증 라인 사용 = 우리 서비스 부담).
 * 현재 = 문자(LMS). 알림톡 템플릿 등록 후 = 1순위 알림톡 → 2순위 문자 fallback으로 교체 예정(아래 TODO seam).
 */
// ★ 2026-07-02 2차: 성과 회고(operator-daily-recap)와 공유 — export (담당자 안내 발송 단일 경로 유지)
// ★ 2026-10-28 B-1028-1 — 담당자 통지 폴백 연락처(누가 받는가) = `utils/owner-contact.ts` `pickOwnerContact` 한 곳(여정 안내 두 종도 같은 함수)

export async function notifyOperatorAdmins(
  // ★ 2026-07-07: createdBy 옵셔널 — ContinuousOperator 전체를 넘기는 호출부는 자동 포함(구조 서브셋), 인라인 조립 호출부는 미지정 가능.
  operator: { adminPhoneNumbers: string[]; backupAdminPhone: string | null; companyId: string; createdBy?: string | null },
  title: string,
  body: string,
  // ⛔ 2026-08-03 1R 정정: 실제로 적재했는지 돌려준다. 호출부가 "보냈다"를 기록하려면 그 사실을 알아야 한다
  //   (수신 번호 0건도 실패다 — 종전엔 조용히 아무것도 안 보내고 성공처럼 끝났다). 기존 호출부는 반환값을 안 봐도 무해하다.
  // ★ 2026-08-13: noticeHeader 옵셔널 — 미지정이면 자동마케팅 머리말 그대로(기존 호출부 전부 무변경).
  //   마케팅 플래너처럼 축이 다른 담당자 통지가 자기 머리말을 준다. 발송 경로(무과금 인증 라인·대표 발신번호·폴백)는 이 함수 하나로 유지한다.
  opts?: { noticeHeader?: string },
): Promise<boolean> {
  // ★ 2026-10-09 시연 회사 = 담당자 통지 0(폴백이 실제 사람 번호로 갈 수 있다 · 설계서 §2)
  if (await isDemoCompany(operator.companyId)) return false;
  const phones = [...(operator.adminPhoneNumbers || []), operator.backupAdminPhone || '']
    .map((p) => String(p || '').replace(/\D/g, ''))
    .filter((p) => /^01\d{8,9}$/.test(p));
  let unique = Array.from(new Set(phones));
  // ★ 2026-07-07 폴백 (마케팅 캘린더 완비): 담당자 번호가 비면 통지가 조용히 전멸하던 구멍 차단.
  //   ① 오퍼레이터 등록 계정(users.phone) ② 회사 대표 관리자.
  // ⛔ 2026-08-03 7R 정정: 종전 조건은 user_type='company_admin'이었는데 그 값은 **DB에 없다**(JWT 변환값).
  //   실측 = admin 126 / user 101 / system 75. 그래서 담당자 번호가 비면 폴백이 늘 0건이었고,
  //   0건 통지·발송 보류 안내가 한 통도 안 나간 채 조용히 끝났다. DB 원시값으로 고친다.
  //   기존 등록분(담당자 미입력)과 인라인 조립 호출부까지 CT 1곳에서 일괄 수혜. 조회 실패 = 기존 동작(무통지) 유지.
  if (unique.length === 0) {
    try {
      const fallback = await pickOwnerContact(operator.companyId, operator.createdBy || null);
      if (fallback) unique = [fallback.phone];
    } catch (e: any) {
      console.log('[ContinuousOperator] 담당자 폴백 연락처 조회 실패(통지 생략):', e?.message || e);
    }
  }
  if (unique.length === 0) return false;

  // TODO(알림톡 템플릿 등록 후): 1순위 알림톡(insertAlimtalkQueue) → 실패 시 아래 문자(2순위)로 fallback.
  // ★ Harold 2026-07-02: 모든 담당자 안내 문자 첫 줄 = [한줄로 AI 자동마케팅 안내문자] (중앙 1곳 부착)
  const wrappedBody = wrapOperatorNoticeBody(body, opts?.noticeHeader);
  // ★ 2026-07-09 발신번호 = 한줄로 대표번호(★ 2026-12-04 C176 = 한줄로 문자 CT 가 정한다). 옛: 수신자 본인 번호 → 번호도용차단 가입 담당자 미수신.
  // ⛔ 2R 정정: 적재 함수는 적재 건수를 돌려주고 내부 오류를 삼켜 0을 낼 수 있다.
  //   반환값을 버리고 true를 주면 "한 통도 안 나갔는데 보냈다"가 된다. 실제 적재 건수로만 판정한다.
  const inserted = await sendPlatformNotice(
    unique.map((phone) => ({ to: phone, text: wrappedBody, title: title.slice(0, 40), companyId: operator.companyId })),
  );
  return Number(inserted) > 0;
}

/**
 * ★ 2026-08-03 A-5 — 조용한 0건 제거. 대상 0으로 이번 회차 제안을 만들지 않았다는 사실과 사유를 담당자에게 알린다.
 *
 * 쿨다운 7일: 매일 도는 오퍼레이터가 계속 0건이면 매일 문자가 가서 그 자체가 사고다.
 *   기록 컬럼(zero_target_notified_at) CAS로 창당 1회만 보내고, 대상이 다시 잡히면 clearZeroTargetNotice가 창을 연다.
 * 컬럼 미생성(마이그레이션 전) = 통지 생략(종전 동작) — ALTER 후 다음 회차부터 자동 활성.
 *   catch는 42703(undefined_column)만 삼킨다. 다른 오류를 삼키면 통지 실패가 조용해진다.
 */
async function notifyZeroTargetOnce(
  operator: { id: string; name: string; adminPhoneNumbers: string[]; backupAdminPhone: string | null; companyId: string; createdBy?: string | null },
  countError: string | null,
  // ★ 2026-10-25 원장 #21 — 회차가 멈춘 다른 사유(문안 생성 실패)도 같은 창(7일 1회 · 성공 회차가 창을 연다)으로 알린다
  copy?: { title: string; body: string },
): Promise<void> {
  // 창을 먼저 잡아 같은 주기의 중복 발송을 막되, 직전 값을 들고 있다가 실패하면 그대로 되돌린다.
  //   ⛔ 1R 정정: 종전엔 잡기만 하고 적재 실패를 삼켜, 큐 장애나 담당자 번호 부재로 한 통도 못 보낸 채
  //   7일 동안 "통지함"으로 남았다. 기록은 효과가 끝난 뒤에만 확정한다.
  let prev: Date | null = null;
  let claimed: Date | null = null;
  try {
    const claim = await query(
      `UPDATE continuous_operators c
          SET zero_target_notified_at = NOW()
         FROM continuous_operators old
        WHERE c.id = old.id AND c.id = $1::uuid
          AND (c.zero_target_notified_at IS NULL OR c.zero_target_notified_at < NOW() - INTERVAL '7 days')
        RETURNING old.zero_target_notified_at AS prev, c.zero_target_notified_at AS claimed`,
      [operator.id],
    );
    if (claim.rows.length === 0) return;
    prev = claim.rows[0].prev ? new Date(claim.rows[0].prev) : null;
    claimed = claim.rows[0].claimed ? new Date(claim.rows[0].claimed) : null;
  } catch (e: any) {
    if (e?.code === '42703') return;   // 컬럼 미생성 = 통지 생략(안전)
    throw e;
  }
  const body = copy ? copy.body : countError
    ? `'${operator.name}' 이번 회차 발송 대상을 확인하지 못해 문자를 만들지 않았습니다. 사유: ${countError}. 조건을 확인해 주세요.`
    : `'${operator.name}' 이번 회차 발송 대상이 0명이라 문자를 만들지 않았습니다. 조건에 해당하는 고객이 없습니다.`;
  let sent = false;
  try {
    sent = await notifyOperatorAdmins(operator, copy ? copy.title : '[AI 자동마케팅] 발송 대상 없음', body);
  } catch (e: any) {
    console.warn('[ContinuousOperator] 0건 통지 실패:', e?.message);
  }
  if (!sent) {
    // 한 통도 못 보냈다 — 창을 되돌려 다음 주기에 다시 시도한다(번호를 채우거나 큐가 살아나면 즉시 나간다).
    // ⛔ 2R 정정: 내 claim이 그대로 남아 있을 때만 되돌린다(CAS). 조건이 없으면 느리게 실패한 실행이
    //   그 사이 성공한 다른 실행의 최신 창을 지워 같은 통지가 두 번 나간다.
    await query(
      `UPDATE continuous_operators SET zero_target_notified_at = $2
        WHERE id = $1::uuid AND zero_target_notified_at IS NOT DISTINCT FROM $3`,
      [operator.id, prev, claimed],
    ).catch((e: any) => console.warn('[ContinuousOperator] 0건 통지 창 복원 경고:', e?.message));
  }
}

/**
 * ★ 2026-10-25 원장 #45 — 승인 기간 요약(보낸 회차 · 사람 수 · 보류) 한 함수. 갱신 안내 문자 · 승인 창 미리보기가 같은 SQL 을 쓴다(옛: 같은 글 두 벌).
 *   리마인드는 회차가 아니라 빼고 센다.
 */
export async function approvalWindowSummary(operatorId: string, since: Date): Promise<{ sentRounds: number; people: number; held: number }> {
  const s = await query(
    `SELECT COUNT(*) FILTER (WHERE status IN ('sent', 'auto_executed'))::int AS sent_rounds,
            COALESCE(SUM(recipient_count) FILTER (WHERE status IN ('sent', 'auto_executed')), 0)::int AS people,
            COUNT(*) FILTER (WHERE status IN ('admin_review', 'admin_stopped', 'skipped'))::int AS held
       FROM operator_proposals
      WHERE operator_id = $1::uuid AND created_at >= $2
        AND COALESCE(proposal_json->'meta'->>'is_reminder', 'false') <> 'true'`,
    [operatorId, since],
  );
  return { sentRounds: Number(s.rows[0]?.sent_rounds) || 0, people: Number(s.rows[0]?.people) || 0, held: Number(s.rows[0]?.held) || 0 };
}

/** 대상이 다시 잡히면 0건 통지 창을 연다(수렴). 컬럼 미생성·오류는 흐름에 영향 주지 않는다. */
async function clearZeroTargetNotice(operatorId: string): Promise<void> {
  await query(
    `UPDATE continuous_operators SET zero_target_notified_at = NULL
      WHERE id = $1::uuid AND zero_target_notified_at IS NOT NULL`,
    [operatorId],
  ).catch((e: any) => {
    if (e?.code !== '42703') console.warn('[ContinuousOperator] 0건 통지 창 해제 경고:', e?.message);
  });
}

/** 준비 시점 담당자 알림 — 실문안 1건 + 발송 정보(일시·타겟·비용)와 정지 안내 1건(무과금 인증 라인). admin_notified_at 기록. */
async function sendAutoSendPrepNotice(
  operator: { id: string; adminPhoneNumbers: string[]; backupAdminPhone: string | null; companyId: string; name: string },
  proposalId: string,
  messageBody: string,
  scheduledSendAt: Date,
  // ★ 2026-07-02 1단계 (Harold 스펙): 통지 2번 = 발송 일시 + 추출 타겟 수 + 예상 비용(단가 × 수량) + 정지 안내
  info: { recipientCount: number; costEstimate: number; channelLabel: string; unitCost: number },
): Promise<void> {
  const when = scheduledSendAt.toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  // 1. 실문안 (고객이 받을 본문 그대로)
  await notifyOperatorAdmins(operator, '[AI 자동마케팅] 발송 예정 문안', messageBody);
  // 2. 발송 정보 + 정지 안내 (순수 빌더 — autosend-policy.test.ts로 고정)
  // ★2026-10-18 멈춤 링크([이번 회차 건너뛰기] · [일시정지] · 서명 실패 = 링크 없이 옛 문장 · 설계서 docs/2026-10-18-planner-v2-design.md §3-8)
  const stopUrl = await buildAutosendStopUrl({ proposalId, operatorId: operator.id, companyId: operator.companyId, sendAt: scheduledSendAt }).catch(() => null);
  const infoSent = await notifyOperatorAdmins(
    operator,
    '[AI 자동마케팅] 발송 예정 안내',
    buildAutoSendPrepInfoBody({ sendAtLabel: when, ...info, stopUrl }),
  ).catch(() => false);
  // ★ 2026-10-25 원장 #22 — 「안내함」 기록은 멈춤 링크가 든 안내가 실제로 적재된 뒤에만(옛: 결과를 보지 않고 기록 → 못 받아도 자동 발송)
  if (infoSent) {
    await query(`UPDATE operator_proposals SET admin_notified_at = NOW() WHERE id = $1::uuid`, [proposalId]);
    return;
  }
  if (await isDemoCompany(operator.companyId)) return;   // 시연 회사 = 담당자 통지 0 이 정상(발송 엔진 앞에서 따로 끊긴다)
  // 멈출 기회(멈춤 링크)를 담당자에게 주지 못한 자동 발송은 내보내지 않는다 — 그 회차만 담당자 검토로 내리고 운영에 알린다(사람이 손댄 제안은 덮지 않는다)
  const held = await query(
    `UPDATE operator_proposals SET status = 'admin_review', auto_executed = false, scheduled_send_at = NULL,
       auto_execute_reason = '발송 예정 안내를 담당자에게 보내지 못해 자동 발송을 멈췄어요. 담당자 검토 필요'
     WHERE id = $1::uuid AND status = 'scheduled' AND reviewed_at IS NULL RETURNING id`,
    [proposalId],
  );
  if (held.rows.length > 0) {
    void sendSystemAlert({
      companyId: operator.companyId,
      dedupKey: `operator-prep-notice:${operator.id}`,
      message: `자동마케팅 '${operator.name}' 발송 예정 안내 문자를 담당자에게 보내지 못해 이번 회차 자동 발송을 멈췄습니다(제안 ${proposalId}). 담당자 번호 · 인증 라인 큐를 확인해 주세요.`,
    });
  }
}

// ★ Phase3 B — 회사 클릭 반응 시간대 기반 발송 시각 개인화.
const SEND_TIME_LOOKBACK_DAYS = 90;       // 클릭 시각 학습 lookback(실데이터 윈도우)
const SEND_TIME_MIN_CLICK_SAMPLE = 20;    // 통계 신뢰 최소 표본(데이터 충분성 가드 — 사업 지표 아님)

/**
 * 발송 예정 시각 = 회사 message_click 시각 히스토그램(KST 시) 피크로 정렬(준비 창 보존).
 * 데이터 부족(표본 부족·시간대 내 클릭 없음)·조회 오류 시 현행 now+lead 폴백(insufficient_data 정직 처리).
 */
async function resolveOptimalScheduledSendAt(companyId: string, leadMinutes: number): Promise<Date> {
  const now = new Date();
  try {
    const hist = await query(
      `SELECT EXTRACT(HOUR FROM occurred_at AT TIME ZONE 'Asia/Seoul')::int AS hour, COUNT(*)::int AS count
         FROM cdp_events
        WHERE company_id = $1::uuid AND event_name = 'message_click'
          AND occurred_at >= NOW() - make_interval(days => $2::int)
        GROUP BY 1`,
      [companyId, SEND_TIME_LOOKBACK_DAYS],
    );
    const best = pickBestSendHour(
      hist.rows.map((r: any) => ({ hour: r.hour, count: r.count })),
      SEND_TIME_MIN_CLICK_SAMPLE,
    );
    if (best.hour !== null) {
      console.log(`[ContinuousOperator] 발송 시각 개인화 — ${best.reason}`);
    }
    return computeOptimalSendAt(now, leadMinutes, best.hour);
  } catch (e: any) {
    console.warn('[ContinuousOperator] 발송 시각 개인화 실패, 현행 폴백:', e?.message);
    return computeScheduledSendAt(now, leadMinutes);
  }
}

// (computeNextRun은 autosend-policy.ts computeNextOccurrence로 이동 — 2026-07-02 1단계 B, now 주입형 순수 CT)

export function mapRowToOperator(row: any): ContinuousOperator {
  return {
    id: row.id,
    companyId: row.company_id,
    createdBy: row.created_by,
    name: row.name,
    objective: row.objective,
    schedule: row.schedule,
    scheduleTime: row.schedule_time,
    scheduleDayOfWeek: row.schedule_day_of_week ?? null,
    scheduleDayOfMonth: row.schedule_day_of_month ?? null,
    scheduleMonth: row.schedule_month ?? null,  // ★ 2026-07-05 yearly (컬럼 미존재/ALTER 전 = null 안전)
    status: row.status,
    lastRunAt: row.last_run_at ? new Date(row.last_run_at) : null,
    nextRunAt: row.next_run_at ? new Date(row.next_run_at) : null,
    nextSendAt: row.next_run_at && normalizeSendTimeMode(row.send_time_mode) !== 'ai_optimal'
      ? new Date(new Date(row.next_run_at).getTime() + resolveAutoSendLeadMinutes(row.auto_send_lead_minutes) * 60_000) : null,
    totalProposals: row.total_proposals || 0,
    totalApproved: row.total_approved || 0,
    totalRejected: row.total_rejected || 0,
    totalAutoExecuted: row.total_auto_executed || 0,
    createdAt: new Date(row.created_at),
    // ★ D212+ 5번 (2026-05-23 Harold 명시): 비용 제어 강화 영역 매핑
    budgetMonthly: row.budget_monthly !== null && row.budget_monthly !== undefined ? Number(row.budget_monthly) : null,
    budgetDaily: row.budget_daily !== null && row.budget_daily !== undefined ? Number(row.budget_daily) : null,
    budgetAlertThreshold: Number(row.budget_alert_threshold) || 80,
    budgetSpentMonth: Number(row.budget_spent_month) || 0,
    budgetSpentToday: Number(row.budget_spent_today) || 0,
    // ★ D212+ 정책 (2026-05-23 Harold 명시): 발송 정책 + 검증 + 담당자 영역 매핑
    deliveryPolicy: (row.delivery_policy || 'daily') as 'daily' | 'weekly' | 'monthly',
    verificationRequiredDays: Number(row.verification_required_days) || 7,
    verificationPassedDays: Number(row.verification_passed_days) || 0,
    adminPhoneNumbers: Array.isArray(row.admin_phone_numbers) ? row.admin_phone_numbers : [],
    backupAdminPhone: row.backup_admin_phone || null,
    adminAlertChannel: (row.admin_alert_channel || 'sms') as 'sms' | 'kakao' | 'email',
    optOutMinutes: Number(row.opt_out_minutes) || 5,
    spamScoreThreshold: Number(row.spam_score_threshold) || 30,
    maxSpamRetries: Number(row.max_spam_retries) || 3,
    autoSendLeadMinutes: row.auto_send_lead_minutes !== null && row.auto_send_lead_minutes !== undefined ? Number(row.auto_send_lead_minutes) : null,
    // ★ 2026-07-02 1단계 B: 발송 시각 모드 (컬럼 미존재/ALTER 전 = undefined → 'fixed' 안전 기본)
    sendTimeMode: normalizeSendTimeMode(row.send_time_mode),
    // ★ 2026-07-02 2단계: 문안 스타일 (미존재/NULL = 브랜드 톤 자동)
    copyStyle: normalizeCopyStyle(row.copy_style),
    // ★ 2026-06-26: 발송 채널 + 관리자 입력 혜택
    channel: (['sms', 'lms', 'mms'].includes(row.channel) ? row.channel : 'lms') as 'sms' | 'lms' | 'mms',
    benefitContent: row.benefit_content || null,
    voiceForm: readVoiceFormDecision(row.voice_form),
    // ★ Phase3 C (2026-06-26): 다단계 시퀀스
    sequenceEnabled: row.sequence_enabled === true,
    sequenceDelayDays: row.sequence_delay_days !== null && row.sequence_delay_days !== undefined ? Number(row.sequence_delay_days) : null,
    sequenceReminderContent: row.sequence_reminder_content || null,
    // ★ 2026-07-07: 타겟 축 (컬럼 미생성/NULL = null → 기존 자유 해석)
    targetHint: normalizeTargetHint(row.target_hint),
    // ★ 2026-08-03 A-7: 세그먼트 계약 (컬럼 미생성/NULL = null → 옛 방식 유지)
    // ⛔ 2R 정정: 저장값을 여기서 화이트리스트로 깎지 않는다. 깎으면 우리가 모르는 축이 null이 되어
    //   "계약 없음"으로 둔갑하고, 컴파일 단계의 fail-closed 검사에 도달하지 못한 채 옛 경로로 흐른다.
    //   원문을 그대로 들고 가서 판정은 compileOperatorAudience 한 곳에서만 한다.
    segmentKey: typeof row.segment_key === 'string' && row.segment_key.trim() ? row.segment_key.trim() : null,
    segmentParams: row.segment_params && typeof row.segment_params === 'object' && !Array.isArray(row.segment_params)
      ? (row.segment_params as Record<string, number>)
      : null,
    // ★ 2026-07-30 (임은지 접수): MMS 이미지 (컬럼 미생성/NULL = [])
    mmsImagePaths: Array.isArray(row.mms_image_paths) ? row.mms_image_paths.filter((p: any) => typeof p === 'string' && p.trim()) : [],
    // ★ 2026-10-05 신뢰 설계 — 칸 미생성(DDL 전) · NULL = 비어 있음(옛 동작)
    audienceConditions: Array.isArray(row.audience_filters?.conditions) && row.audience_filters.conditions.length > 0 ? row.audience_filters.conditions : null,
    // ★ 2026-10-07 회신번호 — 칸 미생성(DDL 전) · NULL = 회사 기본 번호 · 개별 회신 꺼짐(옛 동작)
    callbackNumber: row.callback_number ? String(row.callback_number) : null,
    useIndividualCallback: row.use_individual_callback === true,
    copyMode: row.copy_mode === 'fixed' && row.fixed_copy && typeof row.fixed_copy.body === 'string' && row.fixed_copy.body.trim() ? 'fixed' : 'ai',
    fixedCopy: row.fixed_copy && typeof row.fixed_copy.body === 'string'
      ? { subject: String(row.fixed_copy.subject || ''), body: row.fixed_copy.body, spam: row.fixed_copy.spam || null }
      : null,
    approvedUntil: row.approved_until ? new Date(row.approved_until) : null,
    approvalMeta: row.approval_meta && typeof row.approval_meta === 'object' ? row.approval_meta : null,
    roundLog: Array.isArray(row.round_log) ? row.round_log : [],
  };
}

function mapRowToProposal(row: any): OperatorProposal {
  return {
    id: row.id,
    operatorId: row.operator_id,
    companyId: row.company_id,
    proposalJson: row.proposal_json || {},
    recipientCount: row.recipient_count || 0,
    costEstimate: row.cost_estimate || 0,
    status: row.status,
    autoExecuted: !!row.auto_executed,
    autoExecuteReason: row.auto_execute_reason,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at) : null,
    campaignId: row.campaign_id,
    // ★ 2026-07-07: pending에도 발송 예정 시각 저장 — 승인 화면 "예정일 경과" 경고용(발송 패스는 status='scheduled' 게이트라 무영향)
    scheduledSendAt: row.scheduled_send_at ? new Date(row.scheduled_send_at) : null,
    expiresAt: new Date(row.expires_at),
    createdAt: new Date(row.created_at),
    operatorName: row.operator_name,
    operatorObjective: row.operator_objective,
  };
}


/** ★ 2026-11-02 설계서 3-2 D — 한 패스에 보내는 회차 안내 수(발송 시각 이른 순 · 남은 것 = 다음 분) */
export const ROUND_NOTICE_BATCH = 20;

/**
 * ★ 2026-11-02 설계서 3-2 D — 회차 안내(상태에서 고르는 패스 · 발송 패스 1분 안 · 회차마다 한 통).
 *   ① 사람이 승인해 예약된 회차 = 발송 시각 − 준비 시간에 「발송 예정 안내(멈춤 링크)」(원장 = admin_notified_at · 자동 예약 회차는 만들 때 이미 보낸다).
 *   ② 승인 대기 회차 = 같은 시각에 「승인하지 않으면 ○시 회차는 보내지 않아요」(원장 = proposal_json.meta.unapprovedNoticeAt).
 *   기록 = 보낸 뒤에만(못 보내면 다음 분 · 발송 시각이 지나면 고르지 않는다).
 */
export async function deliverRoundNotices(): Promise<void> {
  const rows = (await query(
    `SELECT p.id, p.status, p.scheduled_send_at, p.recipient_count, p.cost_estimate, o.id AS operator_id, o.name, o.company_id, o.auto_send_lead_minutes,
            o.admin_phone_numbers, o.backup_admin_phone
       FROM operator_proposals p JOIN continuous_operators o ON o.id = p.operator_id
      WHERE p.scheduled_send_at IS NOT NULL AND p.scheduled_send_at > NOW()
        AND p.scheduled_send_at <= NOW() + INTERVAL '24 hours'
        AND COALESCE(p.proposal_json->'meta'->>'is_reminder', 'false') <> 'true'
        AND ((p.status = 'scheduled' AND p.reviewed_by IS NOT NULL AND p.admin_notified_at IS NULL)
          OR (p.status = 'pending' AND p.proposal_json->'meta'->>'unapprovedNoticeAt' IS NULL))
        -- 안내 시각 = 발송 시각 − 준비 시간(운영자 값 · 규칙 = resolveAutoSendLeadMinutes 의 SQL 판) · 거름 · 순서 = LIMIT 앞(R12 · 안내 때가 안 된 회차가 앞자리를 차지하지 않게)
        AND p.scheduled_send_at - (${autoSendLeadMinutesSql('o.auto_send_lead_minutes')} * INTERVAL '1 minute') <= NOW()
        -- 못 보낸 시도 = 상한(받을 번호 없음 · 큐 장애가 앞자리를 영영 차지하지 않게 · 상한 = 운영 경보 · R8 · R12)
        AND COALESCE((p.proposal_json->'meta'->>'roundNoticeAttempts')::int, 0) < ${NOTICE_MAX_ATTEMPTS}
      ORDER BY p.scheduled_send_at ASC, p.id ASC
      LIMIT ${ROUND_NOTICE_BATCH}`,
  )).rows as any[];
  for (const r of rows) {
    const op = { id: String(r.operator_id), name: String(r.name || ''), companyId: String(r.company_id), adminPhoneNumbers: Array.isArray(r.admin_phone_numbers) ? r.admin_phone_numbers : [], backupAdminPhone: r.backup_admin_phone || null };
    const at = new Date(r.scheduled_send_at);
    const when = at.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
    if (r.status === 'scheduled') {
      const stopUrl = await buildAutosendStopUrl({ proposalId: String(r.id), operatorId: op.id, companyId: op.companyId, sendAt: at }).catch(() => null);
      const ok = await notifyOperatorAdmins(op, '[AI 자동마케팅] 발송 예정 안내', buildAutoSendPrepInfoBody({
        sendAtLabel: when, recipientCount: Number(r.recipient_count) || 0, costEstimate: Number(r.cost_estimate) || 0, channelLabel: '', unitCost: 0, stopUrl, approved: true,
      })).catch(() => false);
      if (ok) await query(`UPDATE operator_proposals SET admin_notified_at = NOW() WHERE id = $1::uuid AND admin_notified_at IS NULL`, [r.id]);
      else await countRoundNoticeFailure(String(r.id), op);
    } else {
      const ok = await notifyOperatorAdmins(op, '[AI 자동마케팅] 승인 대기 안내',
        `'${op.name}' ${when} 회차가 아직 승인 전이에요. 승인하지 않으면 이 회차는 보내지 않아요. 한줄로 자동마케팅 화면에서 확인해 주세요.`,
      ).catch(() => false);
      if (ok) await query(
        // meta 가 없는 옛 행도 기록이 남게(jsonb_set 은 중간 열쇠가 없으면 아무것도 바꾸지 않는다 → 매분 다시 보냄)
        `UPDATE operator_proposals SET proposal_json = jsonb_set(proposal_json, '{meta}',
              (CASE WHEN jsonb_typeof(proposal_json->'meta') = 'object' THEN proposal_json->'meta' ELSE '{}'::jsonb END) || jsonb_build_object('unapprovedNoticeAt', NOW()::text), true)
          WHERE id = $1::uuid AND status = 'pending' AND proposal_json->'meta'->>'unapprovedNoticeAt' IS NULL`,
        [r.id],
      );
      else await countRoundNoticeFailure(String(r.id), op);
    }
  }
}

/** 회차 안내를 못 보냈다 = 시도 수 하나 더(제안 meta · 상한이면 고르기에서 빠진다 · 그때 운영 경보 한 통) */
async function countRoundNoticeFailure(proposalId: string, op: { companyId: string; name: string }): Promise<void> {
  const up = await query(
    `UPDATE operator_proposals SET proposal_json = jsonb_set(proposal_json, '{meta}',
          (CASE WHEN jsonb_typeof(proposal_json->'meta') = 'object' THEN proposal_json->'meta' ELSE '{}'::jsonb END)
            || jsonb_build_object('roundNoticeAttempts', COALESCE((proposal_json->'meta'->>'roundNoticeAttempts')::int, 0) + 1), true)
      WHERE id = $1::uuid
      RETURNING (proposal_json->'meta'->>'roundNoticeAttempts')::int AS n`,
    [proposalId],
  ).catch(() => ({ rows: [] as any[] }));
  if (Number(up.rows[0]?.n) >= NOTICE_MAX_ATTEMPTS) {
    void sendSystemAlert({
      companyId: op.companyId, dedupKey: `operator-round-notice:${proposalId}`,
      message: `자동마케팅 '${op.name}' 회차 안내 문자를 ${NOTICE_MAX_ATTEMPTS}번 보내지 못했습니다(담당자 번호 · 인증 라인 큐 확인 · 회차는 정한 대로 진행 · 제안 ${proposalId}).`,
    }).catch(() => undefined);
  }
}
