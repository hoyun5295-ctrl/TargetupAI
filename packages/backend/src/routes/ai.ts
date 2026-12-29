import { voiceFormQuestions } from '../utils/voice-form-slots';
import { CURRENT_BRIEF_DATE_SQL } from '../utils/daily-brief-policy';
import { Request, Response, Router } from 'express';
import { isCopyContentType } from '../utils/copy-content-type';
import { voiceLearned, voiceFormAsksFor } from '../utils/brand-voice-prompt';
import { listRecentHumanSentTexts } from '../utils/human-sent-messages';
import { isDemoCompany } from '../utils/demo-company';   // ★ 2026-10-09 시연 회사 = 여정 활성화 비용 0
import { query, pool } from '../config/database';
import { authenticate } from '../middlewares/auth';
import { checkAPIStatus, extractVarCatalog, filterVarCatalogByData, generateMessages, recommendTarget, countFilteredCustomers, refineDirectMessage, callAIWithFallback } from '../services/ai';
import {
  createOperatorInputFromBody,
  runOperatorPreview, startOperatorFromPreview, updateOperatorPreview, previewOperatorApproval, approveOperatorFromScreen, previewTypedMsgType,
  PREVIEW_EXPIRED_MESSAGE, APPROVAL_EXPIRED_MESSAGE, previewExpiredMessage,
} from '../utils/automarketing-preview';   // ★ 2026-10-05 자동 마케팅 미리보기 · 승인 창
import { operatorGate, operatorError } from '../utils/operator-route';   // ★ 2026-10-24 자동 마케팅 문 · 오류 한 벌
import { translateAudience } from '../utils/audience-translate';   // ★ 2026-10-05 대상 번역(신뢰 설계 §2-2)
import { validateOperatorInput, isOperatorReactivation, HUMAN_APPROVED_PROPOSAL_SQL } from '../utils/continuous-operator';
import { operatorCheck } from '../utils/operator-check';   // ★ 2026-11-02 E7-1 자동마케팅 점검 판
import { isAboutPageViewer } from '../utils/about-page-access';   // ★ 2026-10-07 소개 페이지 숨김(hoyun 전용)
import { getGenderVariants, isUuid, opt080CompanySql } from '../utils/normalize';
import { FIELD_MAP, FIELD_DISPLAY_MAP, reverseDisplayValue } from '../utils/standard-field-map';
import { selectJourneyTargetCustomerIds, findCustomerConditionIssues, describeCustomerConditionIssue } from '../utils/journey-target-extractor';
import { getStoreScope, getOwnerCustomerScopeSql, getJourneyOwnerScopeSql, resolveHubStoreScope } from '../utils/store-scope';
import { mapSampleCustomerRow, SAMPLE_CUSTOMER_COLUMNS } from '../utils/sample-customer';
import { loadHubCompanyContext } from '../utils/hub-company-context';
import { viewerConsentSql, viewerConsentJoin, ownerJourneyConsent, journeyOwnerConsent, viewerBrandConsent } from '../utils/mall-consent';
import { buildFilterWhereClauseCompat } from '../utils/customer-filter';
import { buildSendableRecipientsSql, buildSendableRecipientsTopSql, buildSendableStagingInsertSql, sealServerStaging, buildAudienceCountSql, resolveConditionColumns, SENDABLE_RECIPIENTS_LIMIT } from '../utils/operator-recipients';
import { planIndividualCallbackExclusion, effectiveUnsubFilter, stagingSendSignature, dedupStagingRows } from '../utils/direct-send-core';   // ★ 2026-11-02 E1-4 AI 한줄로 서버 적재
import { callbackAssignmentUserId } from '../utils/callback-filter';
// ★ 2026-07-10 [타겟확인]: 발송 피로도 cap — dispatchProposalSend 준비부와 동일 산출(원칙 2)
// ★ 2026-08-03 타겟팅 재설계 A-1: 자동마케팅 대상 수·명단은 발송과 같은 게이트를 쓰는 단일 문 경유.
import {
  resolveOperatorAudienceGates, compileOperatorAudience, listSegmentAvailability, resolveOperatorStoreScope,
  assertSegmentUsable,
} from '../utils/operator-audience';
// ★ 2026-10-15 B-1015-1 전체 고객 신호 — 빈 조건의 뜻(전체 / 못 옮김)을 한 곳이 가른다
import { isEmptyFilters, isUnresolvedEmptyTarget, HUB_TARGET_EMPTY_MESSAGE } from '../utils/all-customers-signal';
import type { FilterCountResult } from '../services/ai';
// ★ 2026-08-04 변화 축 — 기준선 유무 판정(화면 첫 회차 안내가 서버 답을 쓴다).
import { segmentNeedsCycleBaseline, normalizeSegmentKey, schedulePeriod, readRepeatAck } from '../utils/automarketing-segment';
import { hasCycleBaseline } from '../utils/operator-cycle-snapshot';
import { formatDateValue, getOpt080Number } from '../utils/messageUtils';
import { loadPlanContext, canUseFeature, requirePlanFeature, isAiOperatorAllowed, aiZonePlanBlocked } from '../utils/plan-guard';
import { snsPublishEnabled } from '../utils/sns-constants';   // ★ 2026-09-20 허브 SNS 플래그(§3-11)
import { diagEnabledFor } from '../utils/spam-diag-gate';   // ★ 2026-12-22 C202 허브 「스팸 문안 고치기」 플래그
import { sanitizeLineFacts, pickCopyCVariant, lineBenefitPercents, sanitizeLineReads, oneLineAskEnabled, oneLineIntent, oneLineAskTopic, lineWithoutReads } from '../utils/one-line-facts';   // ★ 2026-10-05 한줄로 시그니처 · ★1010 몰 후보 검색어
// ★ 2026-10-17 한 줄 단계 모달(설계서 docs/2026-10-17-oneline-steps-modal-design.md §4-1) — 판정 응답에 단계 목록(plan) · 버튼 라벨 금액
import { buildLineStepsPlan, isLineStepsChannel, lineStepsFp } from '../utils/one-line-steps';
import { loadLineStepsCompanyFacts, lineStepsFullCost, resolveLineStepsCharge } from '../utils/line-steps-context';
import { buildCompositionPlans, compositionInfos, runLineJudge, LineJudgeBusyError, listenLine, type LineCompositionPlan } from '../utils/one-line-ct';
import { checkRecurringLine } from '../utils/one-line-ct/recurring';
import { renderJourneySmsMessage, pickJourneySampleCustomer } from '../utils/journey-message-render';
import { journeyGate, journeyError, canAccessJourney, journeyOptionsOffOnly } from '../utils/journey-route';
import { applyPassedCandidate, readPassedCandidateForStep } from '../utils/journey-pretest-candidate';   // ★ 2026-11-02 수정안 반영 CT(CT-J12)
import { readJourneyCopyFacts } from '../utils/journey-copy-facts';
import { finishMany, copyResponse } from '../utils/copy-finish';
import { checkJourney } from '../utils/journey-check';
import { accessibleJourneyIds } from '../utils/journey-access';
import type { LineCompositionId } from '../utils/line-compositions';
import { resolveIntegrationActor } from '../utils/integration-scope';
import { getCompanyCosts } from '../config/defaults';
// ★ D209+ (Harold 명시 2026-05-22) Phase D 비용 안전 매트릭스 — 회사별 월 한도 + cache 통계
import { getMonthlyCallCount, getDailyUsage, getModelBreakdown, recordAiCall } from '../utils/ai-rate-limit';
import { getCacheStats } from '../utils/ai-cache';
import { orchestrate, orchestrateWithAI, checkCompliance } from '../services/ai-orchestrator';
import { copyReviewText, rejectCopyReview, respondCopyReview } from '../utils/copy-review';   // ★ C177 검수 주소 입력 · 응답 한 벌
// ★ 크레딧 종량제 — 여정 저장(활성화) 등 endpoint 직접 차감용 (callAIWithFallback 경유 외)
import { checkCredit, deductCreditSafe, InsufficientCreditError, isChargedByKey, settleCreditAfterSuccess, runChargedAi } from '../utils/ai-credit';
// ★ 2026-09-27 한줄로 V2 R079 — 묶음 과금 안의 AI 호출은 따로 차감하지 않는다
import { randomUUID } from 'crypto';
import { getCreditCost, kstDateTag, dailyDbAnalysisCredits } from '../utils/ai-credit-calc';
// ★ D174 (2026-05-19): Step 1 Next Action Advisor — Opus 4.7
import { buildPerformanceSnapshot, buildPerformanceSnapshotV2, type PerformancePeriod } from '../utils/next-action-advisor';
import { explainPerformance } from '../utils/performance-explainer';
import { generateQuickAction, type QuickActionType } from '../utils/performance-quick-action';
import { buildCohortRetention } from '../utils/performance-cohort';
import { buildCampaignAttribution } from '../utils/campaign-response-attribution';
import { resolveAdGateMode, AdGateMode, loadAdGatePolicy, gateStaging, sendSpanOf, adGateSchemaReady } from '../utils/ad-send-gate';
import { globalHoldoutEffect, campaignEffects } from '../utils/effect-measure';   // ★ 2026-11-06 C110 효과 증명   // ★ 2026-11-06 C110 광고 관문
import { branchOfDirect, adGateNotice, AdGateCounts } from '../utils/ad-send-gate-core';
import { buildGradePerformance, buildRecipientAttribution } from '../utils/performance-customer-axis';
import { createJob, getJob } from '../utils/full-analysis-job';
import { stepProgress } from '../utils/full-analysis-steps';
import { runFullAnalysis } from '../utils/full-analysis-runner';
import { buildDataAvailability } from '../utils/performance-data-availability';
// ★ 2026-07-04 스타일 참고(specs/2026-07-04-best-copy-evolution-design.md §4) — 원문의 벽:
//   내 승리 문안(자사 데이터 자사 노출) + 업종 스타일(AI 재창작 예시만, 타사 원문 노출 0)
import { listStyleExamples } from '../utils/best-copy-assets';
import { getTenantRef } from '../utils/training-logger';
import { industryLabel } from '../utils/industry-codes';
import { aggregateSmsCountsByCampaign } from '../utils/stats-aggregation';
// (2026-07-30) 브랜드 SMSQ 합류 — 옛 카카오 IMC 집계 import 폐기
// ★ D176 (2026-05-19): Continuous Agentic Operator (사용자 동의 흐름)
import { registerOperator, listOperators, updateOperator, archiveOperator, adminStopProposal, listProposals, approveProposal, rejectProposal, startProposalSpamRetest, readProposalSpamRetest, proposalTypedMsgType, generateProposalForOperator, explainEmptyRound, readCampaignQueuedPhones, OPERATOR_STATUSES, checkOperatorCallback, checkOperatorCallbackFor } from '../utils/continuous-operator';
// ★ D177 (2026-05-19): Self-Optimizing Bandit (Thompson Sampling)
// ★ D188 Phase 2-B-3 (2026-05-21): journey_step_variants CRUD + reward + 추천 헬퍼 import 추가.
import { listVariantsByProposal, recommendVariantForProposal, listJourneyStepVariants, createJourneyStepVariant, deleteJourneyStepVariant, declareVariantWinner, computeVariantsCI } from '../utils/bandit-optimizer';
// ★ D179 (2026-05-19): Multi-Goal Decisioning (Opus 4.7 충돌 분석)
import { analyzeGoalConflicts, OperatorGoal } from '../utils/multi-goal-decisioning';
// ★ D181 (2026-05-19): 회사별 메모리 누적 (Anthropic Memory 패턴)
import {
  addMemory as addCompanyMemory,
  listMemories as listCompanyMemories,
  deleteMemory as deleteCompanyMemory,
  cleanupDeprecatedMemories,
  MemoryType,
  LEARNING_MEMORY_TYPES,
} from '../utils/company-memory';
// ★ D181 (2026-05-19): Anthropic Batch API (50% 비용 절감)
import { listBatchJobs, pollBatch } from '../utils/batch-ai';
// ★ D190 #3 (2026-05-22): 알림톡 자동 템플릿 매칭 + 변수 자동 매핑 (Opus 4.7)
import { matchAlimtalkTemplate } from '../utils/alimtalk-ai-matcher';
import { purposeOf } from '../utils/campaign-purpose';
// ★ D181 (2026-05-19): Anthropic Citations (AI 응답 근거 박음 — 사용자 신뢰)
import { runCompanyExplain } from '../services/ask-answer';   // ★ C152 수치 질문의 몸통 한 곳
import { listInflowChannels, INFLOW_WINDOW_DAYS, INFLOW_LOOKBACK_DAYS } from '../utils/inflow-channel';   // ★ C152 E 유입 경로
import { companyWideViewer } from '../utils/product-signal';
// ★ D187 (2026-05-20): Journey Builder Lite — 7 표준 여정 + 자연어 진입 (Opus 4.7)
import { createJourneyFromTemplate, pauseJourney, endJourney, archiveJourney, unarchiveJourney, deleteJourney, listJourneys, getJourneyDetail, updateJourneyStep, addJourneyStep, deleteJourneyStep, fillJourneyCopyFacts, JourneyInputError, validateJourneyEntryConfig, JOURNEY_TEMPLATES, JourneyTemplateCode, JourneyStatus } from '../utils/journey-builder';
import { AlimtalkFallbackError } from '../utils/alimtalk-fallback';
// ★ 2026-08-02 §13-5: 구매 문 판정·마지막 도착 시각 — 판정은 CT가 소유하고 라우트는 그대로 전달만 한다.
import { getPurchaseDoorStatus } from '../utils/journey-purchase-ledger';
// ★ 2026-08-02: 등급 서열 — 값 목록·저장·확인 판정은 CT 단일 출처.
import { listCompanyGradeValues, saveGradeRanks, hasUsableGradeOrder, hasGradeOrderConfig } from '../utils/customer-grade-rank';
// ★ D218+ (2026-05-26): 활성화 검증 + 정지 이력 조회
import { journeyStepSpamParams, enqueueStepSpamCheck, readStepSpamCheck } from '../utils/journey-pretest-validator';
import { pretestAndMark } from '../utils/journey-pretest-mark';   // ★ 2026-11-15 C134 — 검증 + 통과 표식 CT(켜기 전 점검 라우트)
import { getPauseLogs } from '../utils/journey-pause-handler';
import { MANUAL_PAUSE_REASON } from '../utils/journey-pause-reason';   // ★ 2026-11-02 CT-J2
// ★ 2026-06-30 여정 일반화 — one_shot 활성 시점 단발 dispatch.
// ★ D187-fix3 (2026-05-21): Journey AI Generator — One-shot 자연어 + 시즌 + 회사 메모리
import { refineStepMessage, generateAnchorJourneyPlan } from '../utils/journey-ai-generator';
// ★ 2026-07-28 알림톡 템플릿 → 트리거 제안 (후보 밖 값 거부는 CT가 담당)
import { suggestJourneyTrigger } from '../utils/journey-trigger-suggest';
// ★ 2026-06-29: 대화형 여정 수정 — 초안 패키지에 자연어 수정 반영
import { editJourneyPackage } from '../utils/journey-ai-editor';
import { brandIndustryOf, requestBrandScope, withScopedBrandName } from '../utils/brand-scope';   // ★ 2026-12-16 C190 브랜드 범위 CT
// ★ 2026-06-29: AI 꾸미기 — 추천 메시지에 선택 컬럼(%변수%) 자연스럽게 녹임
import { decorateOperatorMessages } from '../utils/operator-message-decorator';
import { countJourneyTargetCustomers, selectAnchorAudienceIds, countAnchorAudience, countJourneyTargetsWithGrace, journeyEntryInputs } from '../utils/journey-target-extractor';
import { describeJourneyTrigger } from '../utils/journey-step-format';
import { normalizeStartKind } from '../utils/journey-start-kind';
// ★ D210+ Phase 2-fix1 (Harold 명시 2026-05-23): CT-58 — 회사 customer DB 실측 프로필 조회.
//   /operator/data-profile endpoint = 마케팅 담당자 검토 UI 안내 카드 data source.
import { getCompanyDataProfile, getCompanyJourneyFacts, shippedEventKeys } from '../utils/company-data-profile';
// ★ 2026-08-01 여정 재설계 §2-3 — 회사가 준 데이터로 만들 수 있는 여정만 연다(못 여는 것은 사유와 함께 잠근다).
import { resolveTriggerAvailability, toAvailabilityMap, hasAnyAvailableTrigger, sendTimingLine } from '../utils/journey-trigger-capability';
// ★ D192 (2026-05-22): CT-51 Journey 통계 통합 진입점 — 옛 단순 통계(getJourneyStats/listExecutions)를 완전 진화 — buildJourneyStats (overview + steps + segments + hourly + weekday + variants) + listJourneyEnteredCustomers (회사 격리 + 페이지네이션)
import { buildJourneyStats, listJourneyEnteredCustomers } from '../utils/journey-stats';
// ★ D197 (2026-05-22) Phase B-2: Predictive Suite — 회사 예측 점수 분포 + Top 위험/구매 가능성 + 모델 정확도
// ★ D210+ Phase 3 (2026-05-23 Harold 명시): listCompanyPredictionCustomers — 회사 전체 customer 영역 페이지네이션 + 검색 + 필터 + 정렬
import {
  computeCompanyPredictionsBatch,
  getCompanyPredictionDistribution,
  getCompanyPredictionSummary,
  listCompanyPredictionCustomers,
  type PredictionFilterType,
  type PredictionSortType,
} from '../utils/predictive-suite';
// ★ D205 (2026-05-22) AI 자율 진단 + 자동 추천 — 옛 ContinuousOperator + next-action-advisor 진화
import { diagnoseCompanyHealth } from '../utils/ai-self-diagnosis';
// ★ D211+ Phase 2 (2026-05-23 Harold 명시): CT-59 Journey Step Diagnosis — 여정 단계별 진단 + 다음 단계 추천
import { diagnoseJourneySteps, recommendNextJourneyStep } from '../utils/journey-step-diagnosis';
// ★ D211+ Phase A (2026-05-23 Harold 명시): CT-60/CT-61 시뮬레이션 + variant 자동 생성 + 실시간 위치
import { simulateJourney, parseSimulationCap } from '../utils/journey-simulator';
import { v3Live } from '../utils/v3-stage';   // ★ 2026-11-13 C133 F1 단계 개방
// ★ 2026-06-29: "오늘의 여정 기회" — 회사 실데이터로 여정 빈 지점 산출 (랜딩 1클릭 생성)
import { buildJourneyOpportunities, buildJourneyDiagnosis, recoPlanFor, recoRequestId, normalizeRecoBenefit } from '../utils/journey-opportunities';
// ★ 2026-09-29 여정 V2 1차 — 생애 지도 단일 조회(읽기 전용 · 화면은 그리기만).
import { buildLifecycleMap, computeOverlapPairs } from '../utils/journey-lifecycle-map';
import { activateJourneyGuarded, activateJourneysInOrder, MAX_BATCH_ACTIVATION, unresolvedOverlapPairs, persistOverlapAcks, resumeLineageSiblings, parseActivationCaps } from '../utils/journey-activation';
import { activationCostOf } from '../utils/journey-activation-cost';
import { pauseReasonView } from '../utils/journey-pause-reason';
import { reshapeJourney, ReshapeInputError } from '../utils/journey-reshape';
import { buildAttachCheck } from '../utils/journey-lifecycle-map';
import { isEndChipEnabled } from '../utils/journey-step-limits';
import { lockLineage, pausedClosedSiblings } from '../utils/journey-lineage';
import { parseResumeTiming, resumeStats, resumeAnswer, mergeResumeOutcomes, isSingleShotStartKind, type ResumeTiming } from '../utils/journey-resume';   // ★ 2026-12-16 C189 다시 켤 때 보낼 때
import { prepareInterviewPreset } from '../utils/journey-interview-ai';
import { startGenOf } from '../utils/journey-after-config';
import { attachCandidates, attachJourney, detachJourney, AFTER_OUTCOMES, type AfterOutcome } from '../utils/journey-attach';
import { prepareInterview, designJourneyFromInterview, MAX_INTERVIEW_SENTENCE } from '../utils/journey-interview-ai';
import { listJourneyCallbackNumbers, assertJourneyCallbackRegistered } from '../utils/journey-draft-save';
import { isPurchaseDoor, listObservedProductsByDoor, suggestUsagePeriod, PRODUCT_TRIGGER_EVENT } from '../utils/journey-product';
import { createProductJourneyDraft, dbAcceptsProductTrigger, productJourneyLockReason } from '../utils/journey-product-create';
import { createCafe24OrderSet } from '../utils/journey-cafe24-set';   // ★ 2026-12-05 C178 빠른 시작 카페24 주문 알림 세트
import { normalizeJourneyOptions } from '../utils/journey-options-validator';
import { journeyOptionEditVerdict, JOURNEY_ENTRY_KEYS, STANDING_COUNT_TRIGGERS } from '../utils/journey-step-edit-policy';
import { scheduleOptionEditInLock, scheduleViewPreview } from '../utils/journey-schedule';   // ★ 2026-12-01 C170 A 일정 고치기 판정
import { runAnchorJourneyNow } from '../utils/journey-anchor-scheduler';   // ★ C170 A9 저장 뒤 바로 판정
import { generateVariantsFromMessage } from '../utils/variant-generator';
import { getJourneyLiveSnapshot } from '../utils/journey-stats';
// ★ D211+ Predictive 강화 (2026-05-23 Harold 명시): CT-63 Explainability
import { explainCustomerPrediction } from '../utils/predictive-explainer';
import { singleFlight } from '../utils/inflight-lock';


import { publicErrorText, respondUserError } from '../utils/http-error';
import { parsePageParams, parseQueryInt, QUERY_LIMIT_NO_CAP, QUERY_PAGE_MAX } from '../utils/normalize';   // ★ C105 H4(R59) 주소 · SQL 숫자 값 CT
// ★ D79: 인라인 래퍼 제거 → CT-01 buildFilterWhereClauseCompat 직접 사용

const router = Router();

/** ★ 2026-11-29 라우트 처리 함수에 이름을 붙여 내보낸다(몸은 라우트 자리 그대로) — Team 다리 만들기(utils/team-produce.ts)가 같은 함수를 부른다(utils/reply-capture.ts) */
export const aiHandlers = {} as Record<
  | 'generateMessage'
  // ★ 2026-12-06 Team 다리 §26-3 C · D · J(utils/team-act.ts · team-msg-reads.ts 가 같은 함수를 부른다 · 몸은 라우트 자리 그대로)
  | 'journeyParse' | 'journeyDesign' | 'journeyDetail' | 'journeyActivate' | 'journeyStep' | 'journeyPause'
  | 'autoPreview' | 'autoFromPreview' | 'autoPreviewUpdate' | 'autoApprovalPreview' | 'autoApproveWindow'
  | 'alimtalkMatch'
  // ★ 2026-12-07 Team 다리 §26-10 0-1(utils/team-plan.ts 회의 자료가 같은 함수를 부른다 · 몸은 라우트 자리 그대로)
  | 'operatorSelfDiagnosis',
  (req: any, res: any) => Promise<unknown>
>;

router.use(authenticate);
// ★ 2026-09-28 한줄로 V2 R290 — 아래 라우트에 authenticate 를 또 걸지 않는다(요청마다 세션 조회가 두 번 돌았다).

// GET /api/ai/status - API 상태 확인
router.get('/status', async (req: Request, res: Response) => {
  const status = checkAPIStatus();
  return res.json(status);
});

// POST /api/ai/generate-message - AI 메시지 생성
// ★ 2026-07-04 스타일 참고 갤러리 — AI 문구 추천 모달용.
//   myBest = 자사 발송 이력 성과 상위(자기 데이터 자기 노출 = 오해 소지 0)
//   styles = 업종 스타일 예시(AI 재창작본만 — 타사 실발송 원문은 탈색본이라도 절대 미노출)
router.get('/style-gallery', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다' });

    // 업종 조회 (미설정 시 스타일 예시 없이 myBest만)
    const industryCode = await brandIndustryOf(requestBrandScope(req, companyId));   // ★ 1216 C190 업종 = 요청 계정 범위

    // 내 승리 문안 — 자사 학습 로그 성과 상위 4 (성과 라벨 있는 발송만, 실데이터)
    const tenantRef = getTenantRef(companyId);
    const myR = await query(
      `SELECT final_message, message_type, sent_count, success_count
       FROM ai_training_logs
       WHERE tenant_ref = $1 AND final_message IS NOT NULL AND length(final_message) >= 10
         AND sent_count IS NOT NULL AND sent_count > 0
       ORDER BY (success_count::float / NULLIF(sent_count, 0)) DESC NULLS LAST, sent_count DESC, created_at DESC
       LIMIT 4`,
      [tenantRef],
    );
    const myBest = myR.rows.map((r: any) => ({
      text: r.final_message,
      messageType: r.message_type,
      sentCount: r.sent_count,
      successRate: r.sent_count > 0 ? Math.round(((r.success_count || 0) / r.sent_count) * 100) : null,
    }));

    // 업종 스타일 예시 — best_copy_assets(kind='style_example'). 테이블/데이터 없으면 빈 배열(degrade)
    const styles = industryCode ? await listStyleExamples(industryCode) : [];

    res.json({
      success: true,
      myBest,
      styles,
      industryLabel: industryCode ? industryLabel(industryCode) : null,
    });
  } catch (err: any) {
    console.error('[style-gallery] 조회 실패:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    res.status(500).json({ error: '스타일 참고 조회에 실패했습니다.' });
  }
});

// ★ 2026-10-25 R2 — AI 문안 생성 = 같은 기능의 다듬기 · 대상 추천과 같은 문(ai_messaging) · 옛: 문 없음
router.post('/generate-message', requirePlanFeature('ai_messaging'), aiHandlers.generateMessage = async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId) {
      return res.status(403).json({ error: '회사 권한이 필요합니다' });
    }

    const { prompt, filters, productName, discountRate, eventName, brandName, channel, isAd, usePersonalization, personalizationVars, personalFields } = req.body;

    if (!prompt) {
      return res.status(400).json({ error: '프롬프트를 입력해주세요' });
    }

    // 회사 정보 조회 (브랜드 정보 포함)
    const companyResult = await query(
      `SELECT ${opt080CompanySql()} as reject_number, brand_slogan, brand_description, brand_tone, customer_schema FROM companies WHERE id = $1`,
      [companyId]
    );
    const companyInfo: any = await withScopedBrandName(companyResult.rows[0], requestBrandScope(req, companyId));   // ★ 1216 C190 브랜드명 = 요청 계정 범위
    // ★ D102: getOpt080Number 컨트롤타워 사용 (인라인 조회 제거)
    const userOpt080 = await getOpt080Number(userId || null, companyId);
    if (userOpt080) companyInfo.reject_number = userOpt080;
    const { fieldMappings: varCatalog, availableVars } = extractVarCatalog(companyInfo.customer_schema);

    // ★ D101: 커스텀 필드 라벨을 availableVars에 추가 (generateMessages에서 개인화 변수 매칭용)
    const fieldDefsForVars = await query(
      `SELECT field_key, field_label FROM customer_field_definitions WHERE company_id = $1 AND (is_hidden = false OR is_hidden IS NULL)`,
      [companyId]
    );
    for (const fd of fieldDefsForVars.rows) {
      const label = fd.field_label || fd.field_key;
      if (!availableVars.includes(label)) {
        availableVars.push(label);
        varCatalog[label] = {
          column: fd.field_key,
          type: 'string',
          description: label,
          sample: '',
          storageType: 'custom_fields' as any,
        };
      }
    }

    // ★ D121: 실제 데이터가 있는 필드만 남김 — filterVarCatalogByData 컨트롤타워
    // 데이터 없는 필드를 AI가 사용하면 빈 공간 발생 방지
    await filterVarCatalogByData(varCatalog, availableVars, companyId);

    // 타겟 정보 조회
    const consentU = await viewerConsentSql(companyId, req.user, '', 'customers.id');   // ★ 2026-10-02 수신동의 읽기 = CT(mall-consent)
    let targetQuery = `SELECT COUNT(*) as total FROM customers WHERE company_id = $1 AND is_active = true AND ${consentU.isTrue}`;
    const targetResult = await query(targetQuery, [companyId]);

    const statsResult = await query(
      `SELECT 
        AVG(purchase_count) as avg_purchase_count,
        AVG(total_purchase_amount) as avg_total_spent
       FROM customers WHERE company_id = $1 AND is_active = true`,
      [companyId]
    );

    const targetInfo = {
      total_count: parseInt(targetResult.rows[0].total),
      avg_purchase_count: parseFloat(statsResult.rows[0].avg_purchase_count) || 0,
      avg_total_spent: parseFloat(statsResult.rows[0].avg_total_spent) || 0,
    };

    // 카카오 채널인 경우 sender_key 조회
    let kakaoSenderKey: string | undefined;
    if (channel === '카카오') {
      const kakaoResult = await query(
        'SELECT profile_key FROM kakao_sender_profiles WHERE company_id = $1 AND is_active = true LIMIT 1',
        [companyId]
      );
      kakaoSenderKey = kakaoResult.rows[0]?.profile_key;
    }

    // ★ D120: 고객사 최근 실제 발송 성공 문안 자동 조회 — AI few-shot 학습용
    // spam_filter_tests가 아닌 campaigns(실제 발송 성공)에서 가져와야 검증된 문안만 포함
    // ★ D144: PG success_count 캐시 의존 제거 — status='completed'+sent_at 30일 조건만으로 충분
    // ★ 2026-09-27 한줄로 V2 R291 — 최근 발송 순(같은 문안은 한 번 · 옛: 가나다순이라 '최근' 문안이 아니었다)
    // ★ 2026-10-28 AI 메모리 K8-4 — 「사람이 보낸 발송」 CT 하나(직접 발송 − 허브 3안 그대로 · 여정 · 자동 · AI 문안이 회사 예시로 되먹지 않게)
    const recentMessages: string[] = await listRecentHumanSentTexts(companyId, { days: 30, limit: 10 });

    const extraContext = {
      productName,
      discountRate,
      eventName,
      brandName: companyInfo.brand_name || brandName || '브랜드',
      brandSlogan: companyInfo.brand_slogan,
      brandDescription: companyInfo.brand_description,
      brandTone: companyInfo.brand_tone,
      channel,
      isAd,
      rejectNumber: companyInfo.reject_number,
      usePersonalization,
      personalizationVars: personalizationVars || personalFields,
      availableVarsCatalog: varCatalog,
      availableVars: availableVars,
      recentMessages,
      companyId,  // ★ D225+ Brand Voice Learning — 회사별 가이드라인 자동 주입
      brandUserId: userId || null,   // ★ 1216 C190 요청 계정
    };

    const result = await generateMessages(prompt, targetInfo, extraContext);

    return res.json(result);
  } catch (error) {
    console.error('AI 메시지 생성 오류:', error);
    if (respondUserError(res, error)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류가 발생했습니다.' });
  }
});

// POST /api/ai/recommend-target - AI 타겟 추천
router.post('/recommend-target', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    const userType = req.user?.userType;

    if (!companyId) {
      return res.status(403).json({ error: '회사 권한이 필요합니다' });
    }

    // ★ CT-17: 요금제 게이팅 — ai_messaging (BASIC+)
    {
      const ctx = await loadPlanContext(companyId);
      if (!ctx) return res.status(404).json({ error: '회사 정보를 찾을 수 없습니다.' });
      const check = canUseFeature(ctx, 'ai_messaging');
      if (!check.allowed) {
        return res.status(403).json({ error: check.errorMsg, code: check.errorCode });
      }
    }

    const { objective } = req.body;

    if (!objective) {
      return res.status(400).json({ error: '마케팅 목표를 입력해주세요' });
    }

    // 회사 정보 조회 (스키마 포함)
    const companyResult = await query(
      `SELECT company_name, ${opt080CompanySql()} as reject_number, customer_schema FROM companies WHERE id = $1::uuid`,
      [companyId]
    );
    const companyInfo: any = await withScopedBrandName(companyResult.rows[0], requestBrandScope(req, companyId));   // ★ 1216 C190
    companyInfo.name = companyInfo.company_name;
    // ★ D102: getOpt080Number 컨트롤타워 사용 (인라인 조회 제거)
    const userOpt080 = await getOpt080Number(userId || null, companyId);
    if (userOpt080) companyInfo.reject_number = userOpt080;

    // 카카오 프로필 존재 여부 확인
    const kakaoProfileResult = await query(
      'SELECT COUNT(*) FROM kakao_sender_profiles WHERE company_id = $1 AND is_active = true',
      [companyId]
    );
    const hasKakaoProfile = parseInt(kakaoProfileResult.rows[0].count) > 0;
    (companyInfo as any).has_kakao_profile = hasKakaoProfile;

    // ★ B16-01: 브랜드 격리 — store-scope 컨트롤타워
    let storeFilter = '';
    const baseParams: any[] = [companyId];

    if (userType === 'company_user' && userId) {
      const scope = await getStoreScope(companyId, userId);
      if (scope.type === 'filtered') {
        storeFilter = ' AND id IN (SELECT customer_id FROM customer_stores WHERE company_id = $1 AND store_code = ANY($2::text[]))';
        baseParams.push(scope.storeCodes);
      } else if (scope.type === 'blocked') {
        return res.status(403).json({ error: '소속 브랜드가 지정되지 않았습니다. 관리자에게 문의하세요.' });
      }
    }

    // 고객 통계 조회
    const consentU = await viewerConsentJoin(companyId, req.user, '', 'customers.id');   // ★ 2026-10-02 수신동의 읽기 = CT(mall-consent)
    const statsResult = await query(
      `SELECT
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE ${consentU.isTrue}) as sms_opt_in_count,
        COUNT(*) FILTER (WHERE gender = ANY($${baseParams.length + 1}::text[])) as male_count,
        COUNT(*) FILTER (WHERE gender = ANY($${baseParams.length + 2}::text[])) as female_count,
        AVG(purchase_count) as avg_purchase_count,
        AVG(total_purchase_amount) as avg_total_spent
       FROM customers${consentU.join}
       WHERE company_id = $1 AND is_active = true${storeFilter}`,
      [...baseParams, getGenderVariants('M'), getGenderVariants('F')]
    );

    const result = await recommendTarget(companyId, objective, statsResult.rows[0], companyInfo);

    console.log('AI 필터 결과:', JSON.stringify(result.filters, null, 2));

    // ★ 실제 타겟 수 계산 — countFilteredCustomers 공통 함수 사용
    // ★ 2026-10-15 B-1015-1: 빈 필터({})는 AI 가 전체를 명시했을 때(all_customers)만 전원으로 센다.
    //   옛: "빈 필터도 정상 카운트" 라 조건을 못 옮긴 결과도 전원 수로 보였다(08-18 접수와 같은 모양).
    const filterResult: FilterCountResult = isUnresolvedEmptyTarget(result)
      ? { count: 0, unsubscribeCount: 0 }
      : await countFilteredCustomers(companyId, result.filters, userId!, storeFilter, baseParams);
    const actualCount = filterResult.count;
    const unsubscribeCount = filterResult.unsubscribeCount;
    console.log(`[AI] 필터 카운트 결과: ${actualCount}명 (수신거부: ${unsubscribeCount}명)`);

    // ★ D171 (Harold 명시 영구 원칙): 타겟 매칭 0건 시 자동완화 박지 X — 발송 차단이 정합.
    // AI가 임의로 조건 풀어서 다른 고객에게 발송 = 마케팅 의도 파괴 + 수신자 권리 침해.
    // 0건 응답을 그대로 frontend에 박아 사용자가 조건을 재입력하도록 안내.
    // 메모리: feedback_no_target_auto_relax.md

    // ★ 풀백 감지 — 로그만 남김 (DB 추출 결과는 정확하므로 임의로 0으로 덮어쓰지 않음)
    const totalCustomers = parseInt(statsResult.rows[0].sms_opt_in_count || statsResult.rows[0].total);
    if (Object.keys(result.filters).length > 0 && actualCount >= totalCustomers * 0.95) {
      console.warn(`[AI] ⚠️ 풀백 감지 (로그만): 필터 ${JSON.stringify(result.filters)}, actualCount=${actualCount}, total=${totalCustomers}`);
    }

    result.estimated_count = actualCount;
    (result as any).unsubscribe_count = unsubscribeCount;
    (result as any).has_kakao_profile = hasKakaoProfile;

    // ★ D85: 샘플 고객 1명 조회
    // - sample_customer: displayName 키 (프론트 미리보기용 — %이름%, %등급% 등)
    // - sample_customer_raw: column 키 + custom_fields (백엔드 replaceVariables용)
    // 최신 필터 기준으로 WHERE 재생성 (자동완화 시 result.filters가 변경됨)
    const { sql: sampleFilterWhere, params: sampleFilterParams } = buildFilterWhereClauseCompat(result.filters, baseParams.length + 1, await viewerBrandConsent(companyId, req.user));
    // ★ 2026-10-15 B-1015-1: 전체 선언 없는 빈 조건은 대상이 0 이다 — 샘플도 비운다(옛: {} 로 아무 고객이나 샘플로 나갔다)
    const sampleWhere = isUnresolvedEmptyTarget(result) ? ' AND FALSE' : sampleFilterWhere;
    const sampleUnsubIdx = baseParams.length + sampleFilterParams.length + 1;

    let sampleCustomer: Record<string, string> = {};
    let sampleCustomerRaw: Record<string, any> = {};
    // ★ D142+ (2026-04-29) 0429 PDF B4 — 머지값 max byte 계산용 N명 sample
    //   기존: LIMIT 1 → 자동발송 미리보기 byte ≠ 실발송 byte 차이로 잘림 사고
    //   변경: LIMIT 100 → 프론트 getMaxByteMessage()가 가장 긴 변수값으로 보수적 byte 계산
    let sampleCustomersRaw: Record<string, any>[] = [];
    try {
      const consentC = await viewerConsentSql(companyId, req.user, 'c');   // ★ 2026-10-02 수신동의 읽기 = CT(mall-consent)
      const sampleResult = await query(
        `SELECT name, gender, age, grade, points, email, address,
                recent_purchase_store, registered_store, registration_type,
                store_phone, store_name, store_code, region,
                recent_purchase_amount, total_purchase_amount, purchase_count,
                birth_date, recent_purchase_date, custom_fields
         FROM customers c
         WHERE c.company_id = $1 AND c.is_active = true AND ${consentC.isTrue}${storeFilter} ${sampleWhere}
         AND NOT EXISTS (SELECT 1 FROM unsubscribes u WHERE u.user_id = $${sampleUnsubIdx} AND u.phone = c.phone)
         ORDER BY c.updated_at DESC NULLS LAST LIMIT 100`,
        [...baseParams, ...sampleFilterParams, userId]
      );

      // ★ D142+ B4: 100명 raw 배열 매핑 (column 키 + custom_fields 평면화 + enum 역변환)
      for (const row of sampleResult.rows) {
        const rawRow: Record<string, any> = { ...row };
        for (const fk of Object.keys(FIELD_DISPLAY_MAP)) {
          if (rawRow[fk] != null) rawRow[fk] = reverseDisplayValue(fk, rawRow[fk]);
        }
        // custom_fields JSONB 내부 키를 최상위로 평면화 (getMaxByteMessage가 r.custom_1 직접 접근)
        if (rawRow.custom_fields && typeof rawRow.custom_fields === 'object') {
          for (const [k, v] of Object.entries(rawRow.custom_fields)) {
            if (rawRow[k] === undefined) rawRow[k] = v;
          }
        }
        sampleCustomersRaw.push(rawRow);
      }

      if (sampleResult.rows[0]) {
        const row = sampleResult.rows[0];
        // ★ D85: column 키 raw 데이터 보존 (백엔드 replaceVariables용)
        sampleCustomerRaw = { ...row };
        // ★ B+0407-1: raw에도 enum 필드(gender F→여성) 미리 변환 저장
        //   frontend의 모든 표시 컨트롤타워가 column 키로 접근할 때 이미 정상 표시
        for (const fk of Object.keys(FIELD_DISPLAY_MAP)) {
          if (sampleCustomerRaw[fk] != null) {
            sampleCustomerRaw[fk] = reverseDisplayValue(fk, sampleCustomerRaw[fk]);
          }
        }
        // 표준 필드 → displayName 매핑 (프론트 미리보기용)
        for (const f of FIELD_MAP) {
          if (f.storageType === 'custom_fields' || f.fieldKey === 'phone' || f.fieldKey === 'sms_opt_in') continue;
          const val = row[f.columnName];
          if (val !== null && val !== undefined && val !== '') {
            // ★ B+0407-1: enum 필드는 한글 역변환 우선 (gender 'F' → '여성')
            //   sampleCustomer는 displayName 키(한국어 라벨) 형태이므로
            //   FIELD_DISPLAY_MAP[fieldKey]가 매칭되는 enum은 표시 시점에 이미 변환되어 저장
            if (FIELD_DISPLAY_MAP[f.fieldKey]) {
              sampleCustomer[f.displayName] = reverseDisplayValue(f.fieldKey, val);
            } else if (f.dataType === 'number' && !isNaN(Number(val))) {
              sampleCustomer[f.displayName] = Number(val).toLocaleString();
            } else if (f.dataType === 'date' && val) {
              // ★ D100: 날짜 포맷팅 컨트롤타워 사용 — 순수 YYYY-MM-DD 하루 밀림 방지
              sampleCustomer[f.displayName] = formatDateValue(val);
            } else {
              sampleCustomer[f.displayName] = String(val);
            }
          }
        }
        // 커스텀 필드 → 실제 라벨명 매핑
        // ★ D142 (2026-04-28): Harold님 원칙 — "커스텀 필드는 있는 그대로".
        //   D101에서 field_type 기반 NUMBER/DATE 자동 추론을 넣었으나, 이게 PDF 0428 #5
        //   "한줄로AI 미리보기/스팸필터/메시지추천 모두 콤마" 사고의 핵심 원인.
        //   field_type='NUMBER'여도 사용자가 텍스트(생년월일 14자리 varchar 등)로 올린 경우 콤마 사고.
        //   고정 필드는 단일 진입점(messageUtils.replaceVariables → renderFieldValue)에서 처리되므로
        //   여기서는 String() 원본만 박제. 자동 추론 발동 X.
        if (row.custom_fields && typeof row.custom_fields === 'object') {
          const defResult = await query(
            'SELECT field_key, field_label, field_type FROM customer_field_definitions WHERE company_id = $1',
            [companyId]
          );
          for (const def of defResult.rows) {
            const val = row.custom_fields[def.field_key];
            if (val !== null && val !== undefined && val !== '') {
              sampleCustomer[def.field_label] = String(val);
            }
          }
        }
      }
    } catch (e) {
      console.warn('[AI] 샘플 고객 조회 실패 (무시)', e);
    }
    (result as any).sample_customer = sampleCustomer;
    (result as any).sample_customer_raw = sampleCustomerRaw;
    // ★ D142+ B4: 머지값 max byte 계산용 N명 sample (자동발송 미리보기 byte 정확도 보장)
    (result as any).sample_customers_raw = sampleCustomersRaw;

    return res.json(result);
  } catch (error) {
    // ★ 2026-10-25 잔액 부족 402 · 원장 쓰기 실패 503(AI 결과 정산 한 곳 · 옛: 둘 다 500 「서버 오류」)
    if (error instanceof InsufficientCreditError) return res.status(402).json({ error: 'AI 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, error)) return;
    console.error('AI 타겟 추천 오류:', error);
    return res.status(500).json({ error: '서버 오류가 발생했습니다.' });
  }
});

/**
 * POST /api/ai/target-recipients — targetFilters(compat) 기준 추출 대상 리스트 페이징 조회 (2026-07-09)
 *   { targetFilters, page, pageSize } → { success, recipients, total, page, pageSize }
 *   - recount-target과 동일한 WHERE(company·is_active·sms_opt_in·store-scope·user_id 수신거부 제외) + buildFilterWhereClauseCompat.
 *   - 컬럼은 targets/extract 샘플 SQL과 동일(운영 중 검증됨). SELECT 전용.
 *   - 맞춤한줄(AiCustomSendFlow) 등 compat targetFilters 발송툴이 "추출 대상 리스트 보기" 공용 모달에서 소비.
 */
router.post('/target-recipients', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    const userType = req.user?.userType;
    if (!companyId) {
      return res.status(403).json({ success: false, error: '회사 권한이 필요합니다' });
    }

    const { targetFilters, page, pageSize } = req.body as {
      targetFilters?: Record<string, unknown>;
      page?: number;
      pageSize?: number;
    };
    const safeFilters = targetFilters && typeof targetFilters === 'object' ? targetFilters : {};
    const p = Math.max(1, Math.floor(Number(page) || 1));
    const size = Math.min(100, Math.max(1, Math.floor(Number(pageSize) || 15)));
    const offset = (p - 1) * size;

    // ★ B16-01 브랜드 격리 (recount-target 미러)
    let storeFilter = '';
    const baseParams: any[] = [companyId];
    if (userType === 'company_user' && userId) {
      const scope = await getStoreScope(companyId, userId);
      if (scope.type === 'filtered') {
        storeFilter = ' AND id IN (SELECT customer_id FROM customer_stores WHERE company_id = $1 AND store_code = ANY($2::text[]))';
        baseParams.push(scope.storeCodes);
      } else if (scope.type === 'blocked') {
        return res.json({ success: true, recipients: [], total: 0, page: p, pageSize: size });
      }
    }

    const { sql: filterSql, params: filterParams } = buildFilterWhereClauseCompat(safeFilters, baseParams.length + 1, await viewerBrandConsent(companyId, req.user));
    const unsubIdx = baseParams.length + filterParams.length + 1; // user_id
    const consentC = await viewerConsentSql(companyId, req.user, 'c');   // ★ 2026-10-02 수신동의 읽기 = CT(mall-consent)
    const whereCommon = `c.company_id = $1 AND c.is_active = true AND ${consentC.isTrue}${storeFilter} ${filterSql}
       AND NOT EXISTS (SELECT 1 FROM unsubscribes u WHERE u.user_id = $${unsubIdx} AND u.phone = c.phone)`;

    const countResult = await query(
      `SELECT COUNT(*)::int AS cnt FROM customers c WHERE ${whereCommon}`,
      [...baseParams, ...filterParams, userId]
    );
    const listResult = await query(
      `SELECT c.id, c.phone, c.name, c.gender, c.grade, c.region, c.last_purchase_date, c.total_purchase_amount
         FROM customers c
        WHERE ${whereCommon}
        ORDER BY c.id ASC
        LIMIT $${unsubIdx + 1} OFFSET $${unsubIdx + 2}`,
      [...baseParams, ...filterParams, userId, size, offset]
    );

    const total = Number(countResult.rows[0]?.cnt ?? 0);
    const recipients = listResult.rows.map((r: any) => ({
      phone: r.phone,
      name: r.name,
      gender: r.gender,
      grade: r.grade,
      region: r.region,
      last_purchase_date: r.last_purchase_date,
      total_purchase_amount: r.total_purchase_amount != null ? Number(r.total_purchase_amount) : null,
    }));

    return res.json({ success: true, recipients, total, page: p, pageSize: size });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({
        success: false,
        code: 'DB_MIGRATION_PENDING',
        error: 'DB 마이그레이션 필요: 운영자에게 customers 컬럼 확인을 요청해주세요.',
      });
    }
    console.error('[ai/target-recipients] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '대상 리스트 조회 실패' });
  }
});

// ★ 2026-10-19 B-1005-1④ — 맞춤한줄 백엔드(/parse-briefing · /generate-custom) 삭제 · 부르는 화면 0(열리지 않던 창을 지운 뒤) · 직접 부르면 크레딧만 빠지는 입구였다.

// ============================================================
// POST /api/ai/refine-message — AI 인라인 다듬기 (D152+ PDF 0511 funnel fix)
// ============================================================
//
// 직접발송 화면에서 작성 중인 메시지를 톤·길이·이모지·스팸회피 다듬기 적용한 안 4개 반환.
// 요금제 게이팅: requirePlanFeature('ai_messaging') (BASIC+ / TRIAL 자동).
// 5/11 67사 무료체험 funnel(고객DB 업로드 2/67=3%) 절대 병목 해소 — AI 가치를 DB 없이 즉시 체감.
router.post('/refine-message', requirePlanFeature('ai_messaging'), async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId) {
      return res.status(403).json({ success: false, error: '회사 권한이 필요합니다' });
    }
    const { message, tone, companyName: bodyCompanyName } = req.body || {};
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ success: false, error: '다듬을 메시지를 입력해주세요' });
    }
    if (message.length > 4000) {
      return res.status(400).json({ success: false, error: '메시지가 너무 깁니다 (최대 4000자)' });
    }
    // ★ D152+ Harold님 지시 재정정 (2026-05-12): 8→2 컨셉 축소.
    //   ① seasonal — 시즌/월별 감성 자연 반영
    //   ② trendy   — 최신 트렌드 감성 카피
    //   톤 분류 자체는 의미 X — 풍성화 본질이 핵심.
    const VALID_TONES = ['seasonal', 'trendy'] as const;
    type ValidTone = typeof VALID_TONES[number];
    const safeTone: ValidTone = (VALID_TONES as readonly string[]).includes(tone) ? (tone as ValidTone) : 'seasonal';

    // 회사 브랜드명 + 무료수신거부 번호 조회 (body 우선, 미전달 시 DB)
    let companyName: string | undefined = typeof bodyCompanyName === 'string' && bodyCompanyName.trim()
      ? bodyCompanyName.trim()
      : undefined;
    const companyResult = await query(
      `SELECT company_name, ${opt080CompanySql()} AS reject_number FROM companies WHERE id = $1`,
      [companyId],
    );
    const row: any = await withScopedBrandName(companyResult.rows[0], requestBrandScope(req, companyId));   // ★ 1216 C190
    if (!companyName) {
      companyName = row.brand_name || row.company_name || undefined;
    }
    // CT-02 (getOpt080Number) — user 단위 080 우선
    const userOpt080 = await getOpt080Number(userId || null, companyId);
    const rejectNumber: string | undefined = userOpt080 || row.reject_number || undefined;

    // D120 패턴 미러 — 회사별 최근 발송 문안 10개 (campaigns.message_content, 30일, status='completed', LENGTH > 30)
    //   AI few-shot 학습용 — 각 회사 톤/스타일 자동 반영해서 다듬기 품질 향상.
    // ★ 2026-09-27 한줄로 V2 R291 — 최근 발송 순(같은 문안은 한 번) · ★ 2026-10-28 K8-4 — 「사람이 보낸 발송」 CT 하나
    const recentMessages: string[] = await listRecentHumanSentTexts(companyId, { days: 30, limit: 10 });

    // ★ 2026-10-25 AI 결과 정산 한 곳(원장 Z4 · D1 A) — 잔액 확인 → 다듬기 → 안이 나올 때만 1크레딧(잔액 부족 402 · 원장 실패 503 · 결과 안 줌)
    const { result } = await runChargedAi({
      companyId, cost: getCreditCost('refine-direct'), source: 'refine-direct', createdBy: req.user?.userId || null,
      run: () => refineDirectMessage({
        message,
        brandUserId: req.user?.userId ? String(req.user.userId) : null,   // ★ 1216 C190 요청 계정
        tone: safeTone,
        companyName,
        recentMessages,
        rejectNumber,
        companyId,  // ★ D225+ Brand Voice Learning — 회사별 가이드라인 자동 주입
      }),
      accept: (r) => r.candidates.length > 0,
    });

    if (result.candidates.length === 0) {
      return res.status(200).json({
        success: false,
        error: 'AI가 다듬은 안을 생성하지 못했습니다. 메시지를 조금 더 구체적으로 작성하거나 다시 시도해 주세요.',
        candidates: [],
      });
    }
    return res.json({ success: true, candidates: result.candidates });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: 'AI 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[ai/refine-message] 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'AI 다듬기 실패') });
  }
});

// ★ 2026-10-07 (Harold) 소개 페이지 열람 가능 여부 — 허용 계정(기본 hoyun)만 · 화면은 이 값으로만 그린다(utils/about-page-access.ts)
router.get('/about-page/access', (req: Request, res: Response) => {
  res.json({ success: true, allowed: isAboutPageViewer(req.user) });
});

// ============================================================
// ★ D178 (2026-05-19) — AI Operator 진입 가능 여부 (Harold 박힘 검증 단계 hoyun 박음)
//   ★ 2026-09-15 허브 진입은 요금제와 무관. 화면(허브 카드·[생성]·기능 화면 입구 PlanGate)이 이 값으로 기능 사용 가부를 가르고, false면 요금제 공통 안내 창을 연다
// ============================================================
router.get('/operator/access', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.json({ success: true, allowed: false });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.json({ success: true, allowed: false });
    const allowed = isAiOperatorAllowed(planCtx, req.user);
    // ★ D209+ (Harold 명시 2026-05-23): 응답 확장 — planCode·legacyGrandfathered 동봉
    return res.json({
      success: true,
      allowed,
      planCode: planCtx.planCode,
      legacyGrandfathered: planCtx.legacyGrandfathered,
      // ★ 2026-09-20 SNS 게시 개방 플래그(설계서 §3-11). **타일보다 먼저 배포한다** —
      //   화면은 ENV 를 다시 계산하지 않고 이 값 하나만 본다(플래그가 없으면 타일이 아예 안 뜬다).
      features: { sns: snsPublishEnabled(companyId), 'spam-fix': await diagEnabledFor(companyId) },   // ★ 1222 C202 스팸 문안 고치기 = 회사 스위치
    });
  } catch (err: any) {
    console.error('[AI Operator /access] 오류:', err);
    return res.json({ success: true, allowed: false });
  }
});

// ★ 2026-10-05 한줄로 시그니처(설계서 docs/2026-10-05-hanjul-signature-design.md §3) — 한 줄 판정.
//   AI 0 · DB 0 · 무과금. 화면은 이 응답으로만 칸을 그린다(판정 규칙을 화면에 다시 두지 않는다).
//   스위치 밖 회사 = enabled:false · 묻는 칸 0 → 지금 화면 그대로.
router.post('/one-line/gaps', async (req: Request, res: Response) => {
  const companyId = req.user?.companyId;
  const line = typeof req.body?.line === 'string' ? req.body.line.slice(0, 2000) : '';
  const enabled = !!companyId;
  // ★ 2026-10-10 H3 — 혜택 판정은 사진에서 읽은 조각의 숫자를 지운 글로(사진에만 혜택이 있으면 묻는다) · 검색어는 원래 글로
  const reads = sanitizeLineReads(req.body?.read_texts);
  const readList = reads === 'invalid' ? undefined : reads;
  const menu = typeof req.body?.menu === 'string' ? req.body.menu : '';
  // ★ 2026-10-23 ① 듣기 한 곳(설계서 docs/2026-10-23-oneline-ct-complete-design.md A4) — 혜택 · 기간 · 상품 낱말 · 주소 · 구성 순위.
  //   구성 순위 = 업종 반영(판단 대체와 같은 순위 · 업종 읽기 실패 = 업종 없이)
  const compositionMenu = !!companyId && isLineStepsChannel(menu) && !!line.trim();
  const industry = compositionMenu ? await brandIndustryOf(requestBrandScope(req, companyId)) : null;   // ★ 1216 C190 업종 = 요청 계정 범위
  const heard = listenLine(line, { reads: readList, industry, nowMs: Date.now() });
  const typed = heard.typed;
  // ★ 2026-10-10 한 줄 묻기(설계서 docs/2026-10-10-oneline-ask-design.md §3-1) — 질문인가 만들기인가(AI 0 · DB 0 · 별도 스위치).
  //   사용자가 친 글만 본다(사진 조각 제외) · 내용 채널(DM · 이메일 · SNS)은 무엇을 보낼지 묻는 말이 있어야 질문 · 스위치 밖 = 늘 make.
  const askEnabled = oneLineAskEnabled(companyId);
  const intent = askEnabled ? oneLineIntent(typed, { contentChannel: menu === 'dm' || menu === 'email' || menu === 'sns' }) : 'make';
  // ★ 2026-10-17 한 줄 단계 모달 — menu ∈ dm · email · inapp 이면 단계 목록을 계산한다.
  //   판정 자체는 순수 CT(AI 0) · 회사 사실은 칸마다 따로 시도(실패 = 그 칸만 기본값) · 그 밖 메뉴 = 칸이 없다(지금 그대로).
  let stepsEnabled = false;
  let stepsCost: number | null = null;
  let plan: ReturnType<typeof buildLineStepsPlan> | null = null;
  const templatesEnabled = !!companyId && isLineStepsChannel(menu);
  // ★ 2026-10-22 한줄 CT 구성 5종(설계서 docs/2026-10-22-oneline-ct-design.md §11) — 재료 판(구성마다 칸 · 규칙 · AI 0 · 0원) · 판단(AI · 2)은 /one-line/judge
  //   ★ 2026-10-23 옛 템플릿 4종 추천 · 재료 판 계산 삭제(화면은 구성이 오면 구성만 탔다 · A3)
  let compositions: { infos: ReturnType<typeof compositionInfos>; ranks: typeof heard.rank; plans: Record<LineCompositionId, LineCompositionPlan> } | null = null;
  if (companyId && isLineStepsChannel(menu)) {
    stepsEnabled = true;
    stepsCost = lineStepsFullCost(menu).total;
    if (line.trim()) {
      try {
        const lineFp = lineStepsFp(line, readList);
        const facts = await loadLineStepsCompanyFacts(requestBrandScope(req, companyId), await resolveIntegrationActor(req.user), menu, lineFp, Date.now());
        const planInput = {
          judged: heard.judged, line, typed, channel: menu, lineFp,
          mall: facts.mall, inappBlocked: facts.inappBlocked, upload: facts.upload,
          website: facts.website, mallHome: facts.mallHome, cost: facts.cost,
        };
        plan = buildLineStepsPlan(planInput);
        compositions = { infos: compositionInfos(), ranks: heard.rank, plans: buildCompositionPlans(planInput, heard) };
        // ★ 2026-10-29 목소리 꼴 칸 질문 = 기본 판 · 구성 판 같은 질문(한 번 계산 · 묶음 B)
        const voiceQs = voiceFormQuestions((await voiceFormAsksFor(companyId, { kinds: ['marketing', 'notice'], scope: 'tone', brandUserId: req.user?.userId ? String(req.user.userId) : null })).asks);
        if (voiceQs.length > 0) {
          plan = { ...plan, voice: voiceQs };
          for (const k of Object.keys(compositions.plans) as Array<keyof typeof compositions.plans>) compositions.plans[k] = { ...compositions.plans[k], voice: voiceQs } as any;
        }
      } catch (err: any) {
        // 단계 판정이 실패해도 판정 응답 자체는 지킨다(plan 없음 = 화면은 지금 흐름) · 원인은 남긴다
        console.log(`[one-line steps] plan 실패 company=${companyId} menu=${menu} err=${err?.message}`);
        plan = null;
        compositions = null;
      }
    }
  }
  // ★ 2026-10-23 한 번 만들면 계속 나가는 입구 = 반복 발송 점검 문장(막지 않음 · C1). 여정은 한 줄 여정 한 길의 질문표(prepareInterview)가 소유한다
  //   (옛: 여기서 여정 몫도 실었지만 화면이 검토 화면에서만 읽어 한 줄 기본 흐름에선 안 보였다 · 여정 결함 0).
  const recurring = enabled && menu === 'auto-send' ? checkRecurringLine(heard, menu) : [];
  // ★ 2026-10-10 한 줄 DM 강화 — 몰 후보 검색어 · 혜택 % 값(여전히 AI 0 · DB 0 · 판정이 아니라 찾기 입력). 스위치 밖 = 빈 값.
  return res.json({
    success: true, enabled,
    gaps: enabled ? heard.gaps : { benefit: false },
    product_terms: enabled ? heard.productTerms : [],
    benefit_percents: enabled ? lineBenefitPercents(line) : [],
    ask_enabled: askEnabled,
    intent,
    ask_topic: intent === 'ask' ? oneLineAskTopic(typed) : null,
    steps_enabled: stepsEnabled,
    steps_cost: stepsCost,
    plan,
    templates_enabled: templatesEnabled,
    compositions,
    recurring,
  });
});

/**
 * ★ 2026-10-22 한줄 CT ② 판단(설계서 docs/2026-10-22-oneline-ct-design.md §11-3 · §11-4) — 구성 고르기 + 구성별 초안(AI 1회 · 기본 모델).
 *   2크레딧 = 한 줄당 오늘 · 어제 한 번(키 = AI 한줄로 대상 찾기와 같은 aio-base) · AI 성공 뒤에만 · 실패 · 하루 상한 · 잔액 부족 = 규칙 판단 0원.
 *   응답 = 고른 구성 · 이유 · 초안 · 이번에 냈는가 · 이 한 줄 다음 결과물 금액(판단을 냈으면 13).
 */
router.post('/one-line/judge', async (req: Request, res: Response) => {
  const companyId = req.user?.companyId;
  if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
  // ★ 2026-10-24 R2 — 크레딧을 쓰는 주소 = 서버 요금제 문(구독 만료 · 정지 포함 · 한 줄 CT 구조체크 ②)
  if (await aiZonePlanBlocked(req, res)) return;
  const menu = typeof req.body?.menu === 'string' ? req.body.menu : '';
  if (!isLineStepsChannel(menu)) return res.status(400).json({ success: false, error: '메뉴를 다시 확인해 주세요.', code: 'LINE_JUDGE_INVALID' });
  const line = typeof req.body?.line === 'string' ? req.body.line.slice(0, 2000) : '';
  const reads = sanitizeLineReads(req.body?.read_texts);
  if (reads === 'invalid') return res.status(400).json({ success: false, error: '사진에서 읽은 글을 다시 확인해 주세요.', code: 'LINE_READS_INVALID' });
  const typed = lineWithoutReads(line, reads).trim();
  if (!typed) return res.status(400).json({ success: false, error: '한 줄을 적어 주세요.', code: 'LINE_JUDGE_INVALID' });
  const names = Array.isArray(req.body?.product_names) ? (req.body.product_names as unknown[]).filter((x) => typeof x === 'string').slice(0, 8).map((x) => String(x).slice(0, 60)) : [];
  const lineFp = lineStepsFp(line, reads);
  const nowMs = Date.now();
  try {
    const r = await runLineJudge({ companyId, userId: req.user?.userId, line: typed, lineFp, productNames: names, nowMs });
    let cost: Awaited<ReturnType<typeof resolveLineStepsCharge>>['breakdown'] | null = null;
    try { cost = (await resolveLineStepsCharge(companyId, menu, lineFp, Date.now())).breakdown; } catch { cost = null; }
    console.log(`[one-line judge] company=${companyId} menu=${menu} pick=${r.pick} source=${r.source} charged=${r.charged} note=${r.note || '-'}`);
    return res.json({ success: true, ...r, cost });
  } catch (err: any) {
    if (err instanceof LineJudgeBusyError) return res.status(409).json({ success: false, error: '같은 한 줄을 지금 판단하는 중이에요. 잠시만 기다려 주세요.', code: 'IN_FLIGHT' });
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: '크레딧이 부족해요. 충전한 뒤 다시 시도해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    console.error('[one-line judge] 실패:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(503).json({ success: false, error: '크레딧 내역을 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.', code: 'CREDIT_STATE_UNKNOWN' });
  }
});

// ============================================================
// ★ D210+ Phase 2-fix1 (Harold 명시 2026-05-23) — 회사 customer DB 실측 프로필 조회
//   본질 = 마케팅 담당자 검토 UI 안내 카드 (CompanyDataProfileCard) data source.
//   "AI가 우리 회사 데이터 이만큼 정확히 활용했네" 시각 확인 + 신뢰감.
//   CT-58 company-data-profile 활용 (1시간 캐시 자동).
// ============================================================
router.get('/operator/data-profile', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) {
      return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    }
    const profile = await getCompanyDataProfile(companyId);
    return res.json({
      success: true,
      totalCustomers: profile.totalCustomers,
      safeFields: profile.safeFields.map((f) => ({
        field: f.field,
        label: f.label,
        percentVar: f.percentVar,
        fillRate: f.fillRate,
      })),
      conditionalFields: profile.conditionalFields.map((f) => ({
        field: f.field,
        label: f.label,
        percentVar: f.percentVar,
        fillRate: f.fillRate,
      })),
      blockedFields: profile.blockedFields.map((f) => ({
        field: f.field,
        label: f.label,
        fillRate: f.fillRate,
      })),
      analyzedAt: profile.analyzedAt,
    });
  } catch (err: any) {
    console.error('[AI Operator /data-profile] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '회사 데이터 프로필 조회 실패' });
  }
});

// ============================================================
// ★ D210+ Phase 2-fix5 (Harold 명시 2026-05-23) — 추출된 타겟 영역 안 상위 1건 고객 조회
//   본질 = 추천 메시지 본문 안 %변수% → 추출 타겟 안 상위 고객 데이터 치환 미리보기 (원본/적용 토글 머지 영역).
//   옛 fix4 사고 = 전체 customer 안 상위 1건 (filters X) → 정정 = proposal.target.filters 매칭 영역 안 상위.
//   응답 = displayName 키 매트릭스 ({ "고객명": "김민수", "등급": "VIP", ... }) — mergeAndHighlightVars 영역 정합.
// ============================================================
// ★ 2026-10-18 1위 고객 매핑 · 열 목록 = utils/sample-customer.ts(원형 이동 · AI 한줄로 intake 와 같이 쓴다)

router.post('/operator/sample-customer', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    const userType = req.user?.userType;
    if (!companyId) {
      return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    }

    const { triggerEvent, triggerFilters, filters } = req.body || {};

    // ★ 2026-06-29 fix: AI Operator 제안 경로 — filters(고객 필드 조건)로 상위 고객 1명 추출 (triggerEvent 없을 때).
    //   기존 버그: AiOperatorPage가 { filters }를 보내는데 엔드포인트는 triggerEvent만 읽어 항상 sampleCustomer=null → 원본/적용 치환 토글이 한 번도 안 떴음.
    if ((!triggerEvent || typeof triggerEvent !== 'string') && filters && typeof filters === 'object' && !Array.isArray(filters)) {
      // ★ 2026-10-18 허브 범위 CT(resolveHubStoreScope · 이 블록의 원형 이동)
      const fScope = await resolveHubStoreScope(companyId, userId, userType);
      if (fScope.blocked) return res.json({ success: true, sampleCustomer: null });
      const fStoreFilter = fScope.storeFilter;
      const fBaseParams: any[] = fScope.baseParams;
      // CT-01 customer-filter (unqualified 컬럼 · leading AND · companyId=$1 전제) — preview-recipients와 동일.
      const { sql: filterWhere, params: filterParams } = buildFilterWhereClauseCompat(filters, fBaseParams.length + 1, await viewerBrandConsent(companyId, req.user));
      const fParams = [...fBaseParams, ...filterParams];
      const consentU = await viewerConsentSql(companyId, req.user, '', 'customers.id');   // ★ 2026-10-02 수신동의 읽기 = CT(mall-consent)
      const fSql = `
        SELECT ${SAMPLE_CUSTOMER_COLUMNS}
        FROM customers
        WHERE company_id = $1::uuid AND is_active = true AND ${consentU.isTrue}
          ${fStoreFilter}
          ${filterWhere}
        ORDER BY COALESCE(ltv_score, 0) DESC, COALESCE(total_purchase_amount, 0) DESC
        LIMIT 1
      `;
      const fr = await query(fSql, fParams);
      const frow = fr.rows[0] || null;
      if (!frow) return res.json({ success: true, sampleCustomer: null });
      const fmapped = mapSampleCustomerRow(frow);
      return res.json({ success: true, sampleCustomer: fmapped.sampleCustomer, sampleCustomerFields: fmapped.sampleCustomerFields });
    }

    if (!triggerEvent || typeof triggerEvent !== 'string') {
      return res.json({ success: true, sampleCustomer: null });
    }

    // 여정 trigger 기준 후보 추출 (발송과 동일 컨트롤타워). 상위 30명 추출 후 store-scope 통과 첫 1명.
    // ★ 2026-09-27 한줄로 V2 S5-04 — 저장 전 여정 미리보기 = 요청자 분류코드 범위
    const targetIds = await selectJourneyTargetCustomerIds(companyId, triggerEvent, triggerFilters || {}, 30, undefined, undefined, await getOwnerCustomerScopeSql(companyId, req.user?.userId), await ownerJourneyConsent(companyId, req.user?.userId));
    if (targetIds.length === 0) {
      return res.json({ success: true, sampleCustomer: null });
    }

    // ★ B16-01: 브랜드 격리 — store-scope 컨트롤타워 (preview-recipients 정합)
    let storeFilter = '';
    const allParams: any[] = [companyId, targetIds];
    if (userType === 'company_user' && userId) {
      const scope = await getStoreScope(companyId, userId);
      if (scope.type === 'filtered') {
        storeFilter = ' AND id IN (SELECT customer_id FROM customer_stores WHERE company_id = $1 AND store_code = ANY($3::text[]))';
        allParams.push(scope.storeCodes);
      } else if (scope.type === 'blocked') {
        return res.json({ success: true, sampleCustomer: null });
      }
    }

    // 추출 순서(trigger ORDER BY — 신규가입=created_at DESC 등) 유지 = array_position
    const consentU = await viewerConsentSql(companyId, req.user, '', 'customers.id');   // ★ 2026-10-02 수신동의 읽기 = CT(mall-consent)
    const sql = `
      SELECT ${SAMPLE_CUSTOMER_COLUMNS}
      FROM customers
      WHERE company_id = $1::uuid
        AND id = ANY($2::uuid[])
        AND is_active = true
        AND ${consentU.isTrue}
        ${storeFilter}
      ORDER BY array_position($2::uuid[], id)
      LIMIT 1
    `;

    const r = await query(sql, allParams);
    const row = r.rows[0] || null;
    if (!row) {
      return res.json({ success: true, sampleCustomer: null });
    }
    const mapped = mapSampleCustomerRow(row);
    return res.json({ success: true, sampleCustomer: mapped.sampleCustomer, sampleCustomerFields: mapped.sampleCustomerFields });
  } catch (err: any) {
    console.error('[AI Operator /sample-customer] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '샘플 고객 조회 실패' });
  }
});

// ============================================================
// ★ D164 (2026-05-19) Braze급 SaaS Step 0 — AI Operator 통합 제안서
// ★ D170 (2026-05-19) Multi-Agent Orchestrator로 교체 — services/ai-orchestrator.ts에서 6 Sub-agent 협업
// ★ D178 (2026-05-19) — isAiOperatorAllowed 박음 (ENV AI_OPERATOR_ALLOWED_USERS 박힘 시 본 list만, 박지 X 시 ENT/BUS)
// ============================================================
router.post('/operator/propose', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;

    if (!companyId) {
      return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    }

    // ★ CT-17 D163 / D178 박힘 검증 단계 — isAiOperatorAllowed (ENV AI_OPERATOR_ALLOWED_USERS 박힘 시 본 list만, 박지 X 시 기존 ENT/BUS 게이팅)
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;

    const { objective } = req.body;
    if (!objective || typeof objective !== 'string' || objective.trim().length < 5) {
      return res.status(400).json({ success: false, error: '마케팅 목표를 한 줄로 입력해주세요 (5자 이상).' });
    }

    // ★ 2026-10-05 한줄로 시그니처 §3-4 — 허브 문자는 확인 창이 없고 생성기가 혜택 자리를 남기지 않는다(시즌감으로 채운다).
    //   그래서 판정이 걸리면 **생성 전에 한 번만** 묻는다(생성 0 · 차감 0 응답). 답이 오면(null = 없음 포함) 묻지 않고 만든다.
    //   스위치 밖 회사 = 지금 그대로. 스위치 밖인데 답이 오면 조용히 버리지 않고 400(사용자가 적은 값이 사라지지 않게).
    const lineOn = !!companyId;
    const lineFacts = sanitizeLineFacts(req.body?.facts);
    if (lineFacts === 'invalid') {
      return res.status(400).json({ success: false, error: '혜택은 300자 이내로 적어 주세요.', code: 'LINE_FACTS_INVALID' });
    }
    if (lineFacts !== undefined && !lineOn) {
      return res.status(400).json({ success: false, error: '이 기능은 아직 열리지 않았습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.', code: 'FEATURE_DISABLED' });
    }
    if (lineOn && lineFacts === undefined && listenLine(objective).gaps.benefit) {
      return res.json({ success: true, needsFacts: { benefit: true } });
    }
    // ★ 2026-10-05 C안 시험(COPY_C_TEST_COMPANY_IDS) — 제안마다 반반. 시험 밖 = undefined = 지금 그대로.
    // ★ 2026-10-28 AI 메모리 설계 K3-4 — 목소리 회사는 C안 시험 대상이 아니다(C = 「짧게」 · 원장에 voiceMode)
    const voiceMode = await voiceLearned(companyId);
    const copyCVariant = voiceMode ? undefined : pickCopyCVariant(companyId);

    // 회사 정보 + 통계 조회 (Orchestrator에 전달) — ★ 2026-10-18 utils/hub-company-context.ts 원형 이동(AI 한줄로 문안 생성과 같은 값)
    const { companyInfo, customerStats } = await loadHubCompanyContext(companyId, userId || null, req.user);

    // ★ D170: Multi-Agent Orchestrator 호출 — 6 Sub-agent (Target/Verify/Message/Compliance/Cost-ROI) 통합
    // ★ D171-D (2026-05-19): env flag AI_OPERATOR_USE_AI_DECISION=true 시 진정 Orchestrator AI (Opus 4.7 Tool Use) 진입
    //   default false (기존 orchestrate 순차 호출). 실패 시 자동 fallback to orchestrate().
    // ★ D190 #2 (2026-05-22): 회사별 토글 우선 (companies.use_ai_orchestrator) + env flag fallback.
    //   ENT 1사 한정 활성 → 단계적 확장 (1사 → 5사 → ENT 전체 → default true).
    const companyOrchestratorRes = await query(
      `SELECT use_ai_orchestrator FROM companies WHERE id = $1::uuid`,
      [companyId]
    );
    const companyUseAI = companyOrchestratorRes.rows[0]?.use_ai_orchestrator === true;
    const envUseAI = process.env.AI_OPERATOR_USE_AI_DECISION === 'true';
    const useAIDecision = companyUseAI || envUseAI;
    const orchestratorFn = useAIDecision ? orchestrateWithAI : orchestrate;
    // 한줄 입력(propose) = 문안·분석 5. 풀분석(300)은 성과 리포트 전용으로 분리.
    const result = await orchestratorFn({
      companyId,
      userId: userId || null,
      userType: req.user?.userType ?? null,   // ★ 2026-10-18 대상 수 = 승인 발송과 같은 매장 범위
      objective: objective.trim(),
      companyInfo,
      customerStats,
      // ★ 2026-10-05 한줄로 시그니처 — 스위치 켠 회사는 늘 원문 한정(답이 없어도 { benefit: null }) → 메모리 · 계절 · 대상 블록이 혜택 근거가 되지 않는다
      ...(lineOn ? { lineFacts: lineFacts ?? { benefit: null } } : {}),
      ...(copyCVariant ? { cVariant: copyCVariant } : {}),
    }, { source: 'ai-operator-propose', cost: getCreditCost('ai-operator-propose'), chargeOnlyWithTarget: true });   // ★ 2026-10-18 대상 0명 = 문안이 나와도 0(결함 0-1) · ★ 1025 단가 = 단가표(숫자 박기 0 · Z2)

    return res.json({ success: true, ...result, copyCVariant: copyCVariant ?? null, voiceMode });
  } catch (err: any) {
    // ★ 2026-10-25 잔액 부족 = 402(옛: 500) · 원장 쓰기 실패 = 503(성공 뒤 차감 한 규칙)
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: 'AI 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[AI Operator] propose 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, '제안서를 만들지 못했어요') });
  }
});

// ============================================================
// ★ D166 (2026-05-19) Braze급 SaaS Step 0 — AI Operator 발송 수신자 조회
// AI 추천 filters → customers 조회 → frontend가 /direct-send에 recipients 전달
// 2-step 분리 = 검증된 /direct-send 흐름 재사용 (라인그룹/중복제거/회신번호/MMS 가드 자동)
// ============================================================
router.post('/operator/preview-recipients', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    const userType = req.user?.userType;
    if (!companyId) {
      return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    }

    // ★ CT-17 D163 / D178 박힘 검증 단계 — isAiOperatorAllowed
    const ctx = await loadPlanContext(companyId);
    if (!ctx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, ctx)) return;

    const { filters, allCustomers } = req.body;
    if (!filters || typeof filters !== 'object') {
      return res.status(400).json({ success: false, error: '대상 조건을 골라 주세요.' });
    }

    // ★ B16-01: 브랜드 격리 — ★ 2026-10-18 허브 범위 CT(resolveHubStoreScope · 이 블록의 원형 이동 · 허브 대상 수와 같은 범위)
    const hubScope = await resolveHubStoreScope(companyId, userId, userType);
    if (hubScope.blocked) {
      return res.json({ success: true, recipients: [], total: 0, defaultCallback: null });
    }
    const storeFilter = hubScope.storeFilter;
    const baseParams: any[] = hubScope.baseParams;

    // ★ CT-01 + 공통 안전필터(buildJourneySafetyFilter) — is_opt_out·is_invalid·수신거부(회사+전화) 통일.
    const { sql: filterWhere, params: filterParams } = buildFilterWhereClauseCompat(filters, baseParams.length + 1, await viewerBrandConsent(companyId, req.user));

    // ★ 2026-08-18 조건이 하나도 안 만들어졌으면 **전원이 아니라 거절**이다 (Harold 접수:
    //   "유호윤 고객에게만 30% 할인" → AI가 이름 필터가 없어 못 만들겠다고 답했는데도 전체 6명이 잡혔다).
    //   빈 필터를 "전체 의도"로 읽던 해석이 원인이다 — 그 둘은 같은 신호로 표현될 수 없다.
    //   판정은 **만들어진 WHERE가 비었는가**로 한다. 키 개수로 세면 `{grade: null}`처럼
    //   키는 있는데 조건이 안 붙는 형태가 그대로 통과한다.
    //   ★ 2026-10-15 B-1015-1: 그 신호가 `allCustomers`(제안 target.allCustomers · AI 가 전체를 명시한 제안만 true)다.
    //   플래그 없는 빈 조건은 종전대로 거절 — 08-18 접수(조건 못 옮김 = 전체 6명) 재발 방지.
    if (!filterWhere.trim() && allCustomers !== true) {
      console.warn(`[AI Operator] 빈 조건 발송 차단 — company=${companyId} filters=${JSON.stringify(filters).slice(0, 200)}`);
      return res.status(400).json({
        success: false,
        code: 'TARGET_FILTER_EMPTY',
        error: HUB_TARGET_EMPTY_MESSAGE,
      });
    }

    // ★ 2026-10-02 수신동의 읽기 = CT(요청 사용자 기준 · 몰 동의 회사가 아니면 옛 글자)
    const recipientGates = { consentTrue: (await viewerConsentSql(companyId, req.user, 'c')).isTrue };

    // ★ 2026-11-02 엔진 재설계 E1-4 — stage = 같은 조건 · 같은 게이트로 전원을 서버 적재(1만 자르기 없음 · 자동마케팅 실발송과 같은 SQL) ·
    //   명단 고정(중복 · 회신번호 제외를 적재 표에서 실제로 뺀다 · 판정 = 자동마케팅 · commit 과 같은 CT) · 응답 = 최종 수 · 표본 · 제외 수 · 명단 서명.
    //   확정 = /api/campaigns/direct-send/commit(stagingId + 서명 · 서명이 다르면 차감 전에 409).
    if (req.body?.stage === true) {
      const individual = req.body?.individualCallback === true;
      const stagingId = randomUUID();
      const ins = buildSendableStagingInsertSql(stagingId, baseParams, filterWhere, filterParams, storeFilter, recipientGates, { callbackFromStorePhone: individual });
      await query(ins.sql, ins.params);
      // ★ 2026-11-22 C157 — 마감(중복 제거 → 회신번호 제외 → 광고 관문 → 서명 → 표본)은 CT 한 곳(한 줄로 묻기의 서버 적재와 같이 쓴다 · 옮긴 순서 그대로)
      //   관문 장애 = AdGateUnavailableError(공용 사용자 오류 503) → 바깥 catch 의 respondUserError
      const sealed = await sealServerStaging({
        stagingId, companyId, userId, userType, adEnabled: req.body?.adEnabled === true, individualCallback: individual,
        sendPlan: { scheduled: req.body?.scheduled, scheduledAt: req.body?.scheduledAt }, branch: branchOfDirect('operator'),
      });
      return res.json({
        success: true, staged: true, stagingId, signature: sealed.signature,
        total: sealed.total,
        excluded: sealed.excluded,
        ...(sealed.adGateNotice !== undefined ? { adGateNotice: sealed.adGateNotice } : {}),   // ★ C113 관문 길만
        sample: sealed.sample, defaultCallback: sealed.defaultCallback,
      });
    }

    const { sql, params } = buildSendableRecipientsSql(filterWhere, filterParams, baseParams, storeFilter, recipientGates);

    const result = await query(sql, params);

    // recipients 빌드 — /direct-send body 구조 정합 ({phone, name, extra1~3})
    const recipients = result.rows.map((r: any) => {
      const custom = r.custom_fields || {};
      return {
        phone: r.phone,
        name: r.name || '',
        gender: r.gender || '',
        region: r.region || '',
        birth_date: r.birth_date,
        age: r.age,
        grade: r.grade,
        ...custom,
        store_phone: r.store_phone || '',   // ★ 2026-10-07 개별 회신용 · custom 뒤에 둬서 같은 이름 사용자 칸이 덮지 못하게
      };
    });

    // 회사 default callback 조회 (frontend가 별 호출 X)
    const cbResult = await query(
      `SELECT regexp_replace(phone, '[^0-9]', '', 'g') AS phone FROM callback_numbers WHERE company_id = $1 AND is_default = true LIMIT 1`,
      [companyId]
    );
    const defaultCallback = cbResult.rows[0]?.phone || null;

    // ★ 2026-09-25 한줄로 전수점검 C-07: recipients는 buildSendableRecipientsSql의 상한(SENDABLE_RECIPIENTS_LIMIT)까지만 담긴다.
    //   total을 recipients.length로 주면 화면이 잘린 사실을 알 수 없어 일부만 조용히 발송됐다.
    //   같은 WHERE(buildAudienceWhere · 같은 게이트)로 실제 대상 수를 세어 준다 — 화면이 초과면 발송하지 않는다.
    let total = recipients.length;
    if (recipients.length >= SENDABLE_RECIPIENTS_LIMIT) {
      const { sql: cntSql, params: cntParams } = buildAudienceCountSql(filterWhere, filterParams, baseParams, storeFilter, recipientGates);
      const cnt = await query(cntSql, cntParams);
      total = Math.max(recipients.length, Number(cnt.rows[0]?.count) || 0);
    }

    return res.json({
      success: true,
      recipients,
      total,
      defaultCallback,
    });
  } catch (err: any) {
    console.error('[AI Operator] preview-recipients 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '수신자 조회 실패') });
  }
});

// ★ 2026-07-10 [타겟확인] 오퍼레이터판 — 추천 타겟 조건 리스트 (상한 100 + 조건 필드 동적 컬럼, Harold 지시).
//   자동마케팅 /operator/proposals/:id/recipients와 동일 계약(SoT: docs/superpowers/specs/2026-07-10-send-target-list-three-phase-design.md §3-1).
//   필터 원천만 요청 body(제안 미저장 단계 — proposal row 없음). 발송 경로(preview-recipients → /direct-send)는 무변경, 열람 전용.
//   소유자 scope 없음(의도) — proposals/:id/recipients의 소유 검증은 영속 proposal 자원 대상이고, 여기는 요청자 본인의
//   propose 결과 필터라 소유 대상이 없다. 접근 정책 = 같은 데이터를 전량 반환하는 preview-recipients와 동일(게이트+storeScope).
//   WHERE = preview-recipients(실발송 대상 조회)와 동일 합성(안전필터+storeScope+filters). 피로도·클릭제외는 이 발송
//   경로가 추출 단계에서 적용하지 않으므로 동봉하지 않는다(보여준 명단 = 나가는 명단 — 원칙 2, campaigns.ts 1589 실측).
/**
 * ★ 2026-08-03 A-6 — 이 회사에서 지금 쓸 수 있는 발송 대상 축과 사유.
 *   화면은 이 결과만 보여준다. 우리가 "이 회사는 이게 된다"를 미리 정하지 않고, 근거가 있는 축만 열린다.
 *   잠긴 축도 숨기지 않고 사유와 함께 보여준다 — 숨기면 담당자는 왜 없는지 알 수 없다.
 */
router.get('/operator/segments', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const ctx = await loadPlanContext(companyId);
    if (!ctx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, ctx)) return;
    return res.json({ success: true, segments: await listSegmentAvailability(companyId) });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: 운영자에게 컬럼 확인을 요청해주세요.', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[AI Operator] segments 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '발송 대상 축 조회 실패') });
  }
});

router.post('/operator/target-recipients', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    const userType = req.user?.userType;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });

    const ctx = await loadPlanContext(companyId);
    if (!ctx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, ctx)) return;

    // ★ 2026-08-03 A-7: 계약 축(segment_key)이 오면 그 축으로, 아니면 종전대로 filters로.
    const { filters, segment_key, segment_params, operator_id, allCustomers } = req.body;
    const hasSegment = typeof segment_key === 'string' && segment_key.trim();
    if (!hasSegment && (!filters || typeof filters !== 'object')) {
      return res.status(400).json({ success: false, error: '대상 조건을 골라 주세요.' });
    }

    // ⛔ 2026-08-03 7R 정정: 화면과 실발송이 같은 해석기를 쓴다. 종전엔 화면은 JWT 역할, 발송은 DB 역할이라
    //   같은 사용자에게 두 판정이 갈렸다(역할 승격 후 옛 토큰이면 화면은 매장 제한·실발송은 전사).
    // ⛔ 8R 정정: 기존 오퍼레이터를 편집 중이면 **그 오퍼레이터 소유자** 기준으로 센다. 관리자가 직원 것을 열면
    //   화면은 전사 수를 보여주고 실발송은 직원 매장으로 나가 서로 달랐다. 신규 등록이면 지금 계정 기준.
    let scopeOwner: string | null = userId || null;
    if (typeof operator_id === 'string' && operator_id.trim()) {
      const own = await query(
        `SELECT created_by FROM continuous_operators WHERE id = $1::uuid AND company_id = $2::uuid`,
        [operator_id.trim(), companyId],
      );
      if (own.rows.length === 0) return res.status(404).json({ success: false, error: '자동마케팅을 찾을 수 없습니다.' });
      // 열람 권한 — 비관리자는 본인 것만(listProposals·approve와 같은 기준).
      if (userType !== 'company_admin' && own.rows[0].created_by !== userId) {
        return res.status(403).json({ success: false, error: '본인이 만든 자동마케팅만 확인할 수 있습니다.' });
      }
      scopeOwner = own.rows[0].created_by || null;
    }
    const scope = await resolveOperatorStoreScope(companyId, scopeOwner);
    if (scope.blocked) {
      return res.json({
        success: true, recipients: [], total: 0, conditionColumns: [],
        blockedReason: '담당 매장이 지정되지 않아 발송 대상을 정할 수 없습니다.',
      });
    }
    const storeFilter = scope.storeFilter;
    const baseParams: any[] = scope.baseParams;

    // ★ 2026-08-04 변화 축 — 비교할 지난 회차가 없으면 세지 않고 "기준 대기"로 답한다.
    //   count 0으로 답하면 담당자는 "대상 없음"으로 오독한다(Codex 조용한0건4 — 오퍼레이터가 있어도
    //   기준선이 아직이면 같은 상태다). 기준선 유무는 서버만 안다 — 화면의 짐작(!operatorId)을 대체한다.
    const opIdForBaseline = typeof operator_id === 'string' && operator_id.trim() ? operator_id.trim() : null;
    if (hasSegment && segmentNeedsCycleBaseline(normalizeSegmentKey(String(segment_key).trim()))) {
      // ⛔ 2R(F7a): 기준선 판정보다 근거 판정이 먼저다. 이 순서가 뒤집히면 잠긴 축·표 미생성까지
      //   "기준 대기" 200으로 포장된다 — 잠긴 사유·503이 먼저 나가야 담당자가 진짜 상태를 본다.
      await assertSegmentUsable(companyId, String(segment_key).trim());
      if (!opIdForBaseline || !(await hasCycleBaseline(opIdForBaseline, companyId))) {
        return res.json({
          success: true, awaitingBaseline: true, recipients: [], total: 0,
          basis: 'segment', segmentKey: String(segment_key).trim(), conditionColumns: [],
        });
      }
    }

    // ★ 2026-10-15 B-1015-1 허브 전체 고객: 제안이 전체를 명시(allCustomers)한 빈 조건은 컴파일을 거치지 않고 조건 없는 WHERE 로 연다
    //   (preview-recipients 와 같은 판정). 계약 축 · 플래그 없는 빈 조건은 종전대로 컴파일이 판정한다(빈 조건 = 거절).
    const compiled = (!hasSegment && allCustomers === true && isEmptyFilters(filters))
      ? { filterWhere: '', filterParams: [] as any[], segmentKey: null as string | null, basis: 'legacy_filters' as const }
      : await compileOperatorAudience({
      companyId,
      segmentKey: hasSegment ? String(segment_key) : null,
      segmentParams: segment_params,
      legacyFilters: filters || {},
      baseParams,
      ownerUserId: scopeOwner,   // ★ 2026-10-18 브랜드 조건 동의 = 주인 기준(범위 판정과 같은 사람)
      // ★ 2026-08-04 변화 축 — 비교할 지난 회차의 주인(위 기준선 게이트를 지난 뒤라 항상 존재).
      operatorId: opIdForBaseline,
      // ★ 2026-10-05 생일 축 = 회차 기간(주기를 보내면 그 기간 · 없으면 이번 달)
      period: typeof req.body?.schedule === 'string' ? schedulePeriod(req.body.schedule) : null,
    });
    // ★ 2026-08-18 → 2026-10-05: 계약 축이 아닌데 조건이 비면 전원이 아니라 거절 — 판정은 컴파일(AudienceEmptyError)이 소유한다.
    //   대상 수 · 제안 명단 · 실발송이 같은 판정을 쓰게 됐다(옛: 이 화면만 거절하고 회차는 전원을 셌다). 응답은 아래 catch.
    // 조건 필드 동적 컬럼 — FIELD_MAP 화이트리스트 + displayName 라벨 단일 소스.
    //   계약 축은 조건 컬럼을 계약이 정하므로 filters 기반 동적 컬럼을 붙이지 않는다.
    const conditionColumns = compiled.basis === 'segment' ? [] : resolveConditionColumns(filters || {}, FIELD_MAP);
    // ★ 2026-08-03 A-1: 발송 게이트(피로도·미클릭)를 명단에도 적용. 종전 null·null이라 이 화면만 실발송보다 넓었다.
    const gates = await resolveOperatorAudienceGates(companyId, null, scopeOwner);
    const { sql, params } = buildSendableRecipientsTopSql(
      compiled.filterWhere, compiled.filterParams, baseParams, storeFilter, gates, conditionColumns,
    );
    const countSql = buildAudienceCountSql(compiled.filterWhere, compiled.filterParams, baseParams, storeFilter, gates);
    const [result, totalRes] = await Promise.all([
      query(sql, params),
      // 총 수도 같은 조건·같은 게이트로 실측 — 명단(상한 100)과 수의 기준이 갈리지 않게.
      query(countSql.sql, countSql.params),
    ]);

    return res.json({
      success: true,
      recipients: result.rows,
      total: Number(totalRes.rows[0]?.count) || 0,
      basis: compiled.basis,
      segmentKey: compiled.segmentKey,
      conditionColumns: conditionColumns.map((c) => ({ key: c.key, label: c.label })),
    });
  } catch (err: any) {
    const msg = err?.message || '';
    // ★ 2026-08-04 변화 축 — 회차 스냅샷 표 미생성. 컴파일 단계가 코드를 붙여 던진다(500 노출 금지).
    if (err?.code === 'DB_MIGRATION_PENDING' || err?.code === '42P01') {
      return res.status(503).json({ success: false, error: '지난번과 달라진 점을 찾는 조건은 준비 중입니다. 잠시 후 다시 시도해 주세요.', code: 'DB_MIGRATION_PENDING' });
    }
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: 운영자에게 customers 컬럼 확인을 요청해주세요.', code: 'DB_MIGRATION_PENDING' });
    }
    if (err?.code === 'TARGET_FILTER_EMPTY') {
      return res.status(400).json({
        success: false,
        code: 'TARGET_FILTER_EMPTY',
        error: HUB_TARGET_EMPTY_MESSAGE,
      });
    }
    console.error('[AI Operator] target-recipients 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '추출 대상 조회 실패') });
  }
});

// ============================================================
// ★ D213+ (2026-05-24) 4번 메뉴 성과리포트 (/performance) 신규 endpoint 8건
//   - GET  /operator/performance/snapshot-v2 (기간 매트릭스 + D144 정합)
//   - POST /operator/performance/explain (Opus 4.7 Explainability)
//   - POST /operator/performance/quick-action (Opus 4.7 1-click 액션)
//   - GET  /operator/performance/campaigns (드릴다운 페이지네이션)
//   - GET  /operator/performance/cohort (가입월별 retention)
//   - GET  /operator/performance/attribution (캠페인 진행 후 반응)
//   - GET  /operator/performance/data-availability (데이터 부족 진단)
// ============================================================

// 1) GET /operator/performance/snapshot-v2?period=7d/14d/30d/90d
router.get('/operator/performance/snapshot-v2', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;

    const periodParam = String(req.query.period || '30d');
    const period: PerformancePeriod = (['7d', '14d', '30d', '90d'] as const).includes(periodParam as any)
      ? (periodParam as PerformancePeriod)
      : '30d';

    const snapshot = await buildPerformanceSnapshotV2(companyId, period);
    return res.json({ success: true, snapshot });
  } catch (err: any) {
    console.error('[Performance] snapshot-v2 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '성과 매트릭스 조회 실패') });
  }
});

// ★ 2026-09-28 한줄로 V2 R293 — POST /operator/performance/report-pdf 제거(화면 호출 0 · 풀분석 크레딧을 깎는 닿지 않는 경로).
//   기간 성과 PDF는 풀분석 job(아래 start·status·download)이 소유한다.

// === 풀분석(Full Analysis) 비동기 job — start/status/download (spec 2026-06-08) ===
router.post('/operator/performance/full-analysis/start', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId; const userId = req.user?.userId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const periodParam = String(req.body?.period || '30d');
    const period: PerformancePeriod = (['7d', '14d', '30d', '90d'] as const).includes(periodParam as any) ? (periodParam as PerformancePeriod) : '30d';
    const purposeParam = String(req.body?.purpose || 'overall');
    const purpose = ['overall', 'revenue', 'retention', 'channel'].includes(purposeParam) ? purposeParam : 'overall';
    const cost = getCreditCost('orchestrate'); // 300
    try { await checkCredit(companyId, cost); }
    catch (e: any) {
      if (e instanceof InsufficientCreditError) return res.status(402).json({ success: false, code: 'INSUFFICIENT_CREDIT', error: '풀분석에 필요한 크레딧이 부족합니다. 크레딧을 충전해 주세요.' });
      throw e;
    }
    const job = await createJob({ companyId, createdBy: userId ?? null, period, purpose, reportTitle: req.body?.reportTitle ?? null });
    // 차감은 러너가 분석·PDF 성공 직후 수행(멱등 키=jobId). 어느 단계든 실패 시 차감 0 → 환불 불요.
    setImmediate(() => { runFullAnalysis(job.id, companyId, period, userId ?? null).catch((e) => console.log('[full-analysis] runner throw', e?.message)); });
    return res.json({ success: true, jobId: job.id, totalSteps: job.total_steps });
  } catch (err: any) {
    console.error('[full-analysis] start 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '풀분석 시작 실패') });
  }
});

router.get('/operator/performance/full-analysis/status/:id', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const job = await getJob(req.params.id, companyId);
    if (!job) return res.status(404).json({ success: false, error: '진행 중인 작업을 찾을 수 없어요. 처음부터 다시 해 주세요.' });
    return res.json({ success: true, status: job.status, currentStep: job.current_step, totalSteps: job.total_steps, stepLabel: job.step_label, progress: stepProgress(job.current_step), error: job.error });
  } catch (err: any) {
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '상태 조회 실패') });
  }
});

router.get('/operator/performance/full-analysis/download/:id', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const job = await getJob(req.params.id, companyId);
    if (!job || job.status !== 'done') return res.status(409).json({ success: false, error: '아직 준비되지 않았습니다.' });
    const fsmod = require('fs');
    // ★ 2026-09-28 한줄로 V2 차수 4 — 보관 기한 정리(retention-sweeper)가 90일 지난 PDF 를 지우고 경로를 비운다
    //   파일을 먼저 연다 — 확인과 읽기 사이에 정리가 지워도 열린 파일은 끝까지 읽힌다. 열기 실패 = 보관 기간 지남(Codex 1R).
    let fd: number | null = null;
    try { if (job.pdf_path) fd = fsmod.openSync(job.pdf_path, 'r'); } catch { fd = null; }
    if (fd === null) {
      return res.status(410).json({ success: false, code: 'PDF_EXPIRED', error: '보관 기간(90일)이 지나 보고서 파일을 지웠어요. 분석을 다시 실행하면 새로 만들어요.' });
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="full_analysis_${job.period}.pdf"`);
    // pipeline = 응답이 중간에 끊기거나 읽기 오류가 나도 읽기 스트림(열린 파일)을 닫는다(Codex 2R · 옛 pipe 는 끊김에 파일을 남겼다)
    const stream = fsmod.createReadStream('', { fd });
    require('stream').pipeline(stream, res, (e: any) => {
      if (e && e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('[full-analysis download] 전송 오류:', e?.message || e);
    });
  } catch (err: any) {
    if (!res.headersSent && respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    if (!res.headersSent) return res.status(500).json({ success: false, error: publicErrorText(err, 'PDF 다운로드 실패') });
  }
});

// 2) POST /operator/performance/explain (Opus 4.7 Explainability)
router.post('/operator/performance/explain', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;

    const companyResult = await query(
      `SELECT company_name, brand_tone FROM companies WHERE id = $1::uuid`,
      [companyId]
    );
    const companyInfo = await withScopedBrandName(companyResult.rows[0], requestBrandScope(req, companyId));   // ★ 1216 C190
    const snapshot = await buildPerformanceSnapshot(companyId);
    // ★ 2026-07-03 고객 축 — 등급 실측 상위 라인을 AI 진단 입력에 주입 (실패 시 skip, 진단은 계속)
    let extraLines: string[] | undefined;
    try {
      const grades = await buildGradePerformance(companyId, 30);
      extraLines = grades.slice(0, 4).map((g) =>
        `${g.grade} 등급: 여정 발송 ${g.journeySent.toLocaleString()}건 · DM 수신 ${g.dmSent.toLocaleString()}명(열람 ${g.dmViewers.toLocaleString()}명) · 이메일 클릭 ${g.emailClickers.toLocaleString()}명 · 구매 ${g.buyers.toLocaleString()}명 · 매출 ${Math.round(g.revenue).toLocaleString()}원`);
      if (extraLines.length === 0) extraLines = undefined;
    } catch (e: any) {
      console.log('[Performance] explain 고객 축 주입 skip:', e?.message || e);
    }
    const explanation = await explainPerformance(companyId, snapshot, companyInfo, extraLines);
    return res.json({ success: true, explanation });
  } catch (err: any) {
    // ★ 2026-10-25 잔액 부족 402 · 원장 쓰기 실패 503(AI 결과 정산 한 곳 · 옛: 500)
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: 'AI 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[Performance] explain 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'AI 진단 생성 실패') });
  }
});

// 3) POST /operator/performance/quick-action (Opus 4.7 1-click 액션)
router.post('/operator/performance/quick-action', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;

    const actionTypeParam = String(req.body.actionType || '');
    const validActions: QuickActionType[] = ['channel_recovery', 'time_optimization', 'top_performer_replication'];
    if (!validActions.includes(actionTypeParam as QuickActionType)) {
      return res.status(400).json({ success: false, error: '할 수 없는 동작이에요.' });
    }
    const actionType = actionTypeParam as QuickActionType;

    const companyResult = await query(
      `SELECT company_name, brand_tone FROM companies WHERE id = $1::uuid`,
      [companyId]
    );
    const companyInfo = await withScopedBrandName(companyResult.rows[0], requestBrandScope(req, companyId));   // ★ 1216 C190
    const snapshot = await buildPerformanceSnapshot(companyId);
    const result = await generateQuickAction(companyId, actionType, snapshot, companyInfo);
    return res.json({ success: true, result });
  } catch (err: any) {
    // ★ 2026-10-25 잔액 부족 402 · 원장 쓰기 실패 503(AI 결과 정산 한 곳 · 옛: 500)
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: 'AI 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[Performance] quick-action 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, '바로 실행 안을 만들지 못했어요') });
  }
});

// 4) GET /operator/performance/campaigns (드릴다운 페이지네이션 + 검색 + 필터 + 정렬)
router.get('/operator/performance/campaigns', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;

    const periodParam = String(req.query.period || '30d');
    const periodValid: PerformancePeriod = (['7d', '14d', '30d', '90d'] as const).includes(periodParam as any)
      ? (periodParam as PerformancePeriod)
      : '30d';
    const days = { '7d': 7, '14d': 14, '30d': 30, '90d': 90 }[periodValid];
    const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 10, maxLimit: 50 }).limit;
    const search = String(req.query.search || '').trim();
    const filterChannel = String(req.query.filterChannel || 'all').toLowerCase();
    const filterAd = String(req.query.filterAd || 'all').toLowerCase();
    const sort = String(req.query.sort || 'sent_desc').toLowerCase();

    let where = `c.company_id = $1::uuid AND c.status = 'completed' AND c.sent_at IS NOT NULL AND c.sent_at > NOW() - ($2 || ' days')::interval`;
    const params: any[] = [companyId, days];
    let idx = 3;
    if (search) {
      where += ` AND c.campaign_name ILIKE $${idx}`;
      params.push(`%${search}%`);
      idx++;
    }
    if (filterChannel !== 'all') {
      where += ` AND UPPER(c.message_type) = $${idx}`;
      params.push(filterChannel.toUpperCase());
      idx++;
    }
    if (filterAd === 'ad') where += ` AND c.is_ad = true`;
    else if (filterAd === 'info') where += ` AND c.is_ad = false`;

    const countResult = await query(`SELECT COUNT(*)::int AS cnt FROM campaigns c WHERE ${where}`, params);
    const totalCount = Number(countResult.rows[0]?.cnt) || 0;

    const orderBy =
      sort === 'success_rate_desc' ? `(CASE WHEN c.sent_count > 0 THEN c.success_count::float / c.sent_count ELSE 0 END) DESC` :
      sort === 'sent_at_asc' ? `c.sent_at ASC` :
      sort === 'sent_at_desc' ? `c.sent_at DESC` :
      `c.sent_count DESC NULLS LAST`;
    const offset = (page - 1) * limit;

    const metaResult = await query(
      `SELECT c.id, c.company_id, c.created_by, c.campaign_name, c.message_type, c.is_ad, c.sent_at
         FROM campaigns c
        WHERE ${where}
        ORDER BY ${orderBy}
        LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    const metaRows = metaResult.rows;
    // ★ 2026-07-30: 브랜드 행(msg_type='F')이 SMSQ 합류 — SMS 집계 하나가 전 채널을 담는다.
    const smsCountMap = await aggregateSmsCountsByCampaign(metaRows as any);

    const costResult = await query(
      `SELECT cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao, unit_price_basis FROM companies WHERE id = $1::uuid`,
      [companyId]
    );
    // ★ 2026-07-26 인라인 폴백 상수 폐기 — 부가세 기준 해석과 기본 단가를 CT 하나로 통일한다.
    const costs = getCompanyCosts(costResult.rows[0] || {});

    const campaigns = metaRows.map((c: any) => {
      const sms = smsCountMap.get(c.id) || { total_count: 0, success_count: 0, fail_count: 0 };
      const sent = Number(sms.total_count || 0);
      const success = Number(sms.success_count || 0);
      const channelRaw = String(c.message_type || 'SMS').toUpperCase();
      const channel =
        channelRaw === 'S' ? 'SMS' :
        channelRaw === 'L' ? 'LMS' :
        channelRaw === 'M' ? 'MMS' :
        channelRaw === 'K' ? 'KAKAO' :
        channelRaw;
      let unitCost = costs.sms;
      if (channel === 'LMS') unitCost = costs.lms;
      else if (channel === 'MMS') unitCost = costs.mms;
      else if (channel === 'KAKAO') unitCost = costs.kakao;
      return {
        id: c.id,
        name: c.campaign_name,
        messageType: channel,
        isAd: Boolean(c.is_ad),
        sent,
        success,
        successRate: sent > 0 ? success / sent : 0,
        cost: success * unitCost,
        sentAt: c.sent_at,
      };
    });

    return res.json({
      success: true,
      campaigns,
      totalCount,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit),
      source: 'campaigns + MySQL 큐 직접 집계 (D144 정합)',
    });
  } catch (err: any) {
    console.error('[Performance] campaigns 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '캠페인 드릴다운 조회 실패') });
  }
});

// 5) GET /operator/performance/cohort
router.get('/operator/performance/cohort', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const months = parseQueryInt(req.query.months, { fallback: 12, min: 1, max: 24, clamp: true });
    const result = await buildCohortRetention(companyId, months);
    return res.json({ success: true, cohort: result });
  } catch (err: any) {
    console.error('[Performance] cohort 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '코호트 조회 실패') });
  }
});

// 6) (제거) GET /operator/performance/benchmark — ★ 2026-09-28 한줄로 V2 R293: 화면 호출 0
// 7) GET /operator/performance/attribution
router.get('/operator/performance/attribution', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const days = parseQueryInt(req.query.days, { fallback: 30, min: 7, max: 90, clamp: true });
    const result = await buildCampaignAttribution(companyId, days);
    return res.json({ success: true, attribution: result });
  } catch (err: any) {
    console.error('[Performance] attribution 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '전환 성과를 불러오지 못했어요') });
  }
});

// 7-2) GET /operator/performance/customer-axis — ★ 2026-07-03 고객 축(등급 성과 + 수신 고객 정밀 기여)
//   설계: docs/superpowers/specs/2026-07-03-performance-customer-axis-design.md
//   snapshot-v2에 얹지 않고 모달 lazy load 전용 (D231 요청 경로 성능 원칙)
router.get('/operator/performance/customer-axis', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const days = parseQueryInt(req.query.days, { fallback: 30, min: 7, max: 90, clamp: true });
    const [gradePerformance, recipientAttribution] = await Promise.all([
      buildGradePerformance(companyId, days),
      buildRecipientAttribution(companyId, days),
    ]);
    return res.json({ success: true, gradePerformance, recipientAttribution });
  } catch (err: any) {
    console.error('[Performance] customer-axis 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '고객 축 조회 실패') });
  }
});

// 7-1) GET /operator/performance/automarketing-roi — ★ 2026-07-02 3차: 자동마케팅 매출 귀속(ROI)
router.get('/operator/performance/automarketing-roi', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const days = parseQueryInt(req.query.days, { fallback: 30, min: 7, max: 90, clamp: true });
    const { buildAutoMarketingRoi } = await import('../utils/automarketing-roi');
    const roi = await buildAutoMarketingRoi(companyId, days);
    return res.json({ success: true, roi });
  } catch (err: any) {
    console.error('[Performance] automarketing-roi 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, 'ROI 조회 실패') });
  }
});

// ★ 2026-11-06 C110 효과 증명(설계서 §5 · §6-2) — 전체 대조군 + 발송별(최근 days · 원장 ITT) · 같은 문 · 같은 오류 처리 · DDL 전 = 빈 결과(ready 거짓)
router.get('/operator/performance/effect-proof', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const days = parseQueryInt(req.query.days, { fallback: 30, min: 7, max: 90, clamp: true });
    // ★ 2026-11-07 C113 D4 — 요금제를 안 쓰면(미가입 · FREE · 만료 · 정지) 카드 없음(정책 읽기 한 곳 = 스키마 준비 + 요금제)
    const ready = (await loadAdGatePolicy(companyId)).ready;
    if (!ready) return res.json({ success: true, ready: false, global: null, campaigns: [], measuring: 0 });
    const [global, list] = await Promise.all([globalHoldoutEffect(companyId), campaignEffects(companyId, days)]);
    return res.json({ success: true, ready: true, global, campaigns: list.items, measuring: list.measuring });
  } catch (err: any) {
    console.error('[Performance] effect-proof 오류:', err);
    if (respondUserError(res, err)) return;
    return res.status(500).json({ success: false, error: publicErrorText(err, '효과 증명 조회 실패') });
  }
});

// ★ 2026-11-21 C152 E — GET /operator/performance/inflow-channels · 유입 경로별 방문 · 구매 · 매출(설계서 docs/2026-11-21-c152-snap-gap-upgrade-design.md §2-E)
//   관문 = 효과 증명 주소와 같다(AI 존 요금제) · 회사 전체 값 = 분류코드로 나뉜 담당자에게는 빈 줄(화면은 카드를 그리지 않는다)
router.get('/operator/performance/inflow-channels', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const rows = (await companyWideViewer(req.user as any)) ? await listInflowChannels(companyId) : [];
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, windowDays: INFLOW_WINDOW_DAYS, lookbackDays: INFLOW_LOOKBACK_DAYS, rows });
  } catch (err: any) {
    console.error('[Performance] inflow-channels 오류:', err?.message || err);
    if (respondUserError(res, err)) return;
    return res.status(500).json({ success: false, error: '유입 경로를 불러오지 못했어요.' });
  }
});

// 8) GET /operator/performance/data-availability
router.get('/operator/performance/data-availability', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const result = await buildDataAvailability(companyId);
    return res.json({ success: true, availability: result });
  } catch (err: any) {
    console.error('[Performance] data-availability 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '데이터 진단 실패') });
  }
});

// ============================================================
// ★ D176 (2026-05-19) Continuous Agentic Operator — 사용자 동의 흐름
//   AI는 매일 회고 + 제안서 박음 / 실행은 항상 사용자 동의 후
//   ENT 자동 실행 옵션 default OFF + 1,000건/5만원/low risk 임계값
// ============================================================

// Operator CRUD
// ★ 2026-10-24 마케팅 캘린더 전용 등록(설계서 docs/2026-10-24-automarketing-oneline-design.md §2 · §3) — 다른 입구는 미리보기 창 하나로 간다.
//   request_key = 화면 키(달마다 · 결과 받을 때만 지움) = 운영자 행 id. 같은 키 재전송 = 그 행(차감 0) · 등록 기록은 등록과 같은 트랜잭션.
router.post('/operator/continuous', singleFlight('auto-marketing-create', async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    const { companyId, userId } = gate;
    const requestKey = typeof req.body?.request_key === 'string' ? req.body.request_key : '';
    if (!isUuid(requestKey)) return res.status(400).json({ success: false, error: '화면을 새로 고친 뒤 다시 시도해 주세요.', code: 'REQUEST_KEY_REQUIRED' });

    const { calendar_month } = req.body;
    const calendarMonth = calendar_month != null && Number(calendar_month) >= 1 && Number(calendar_month) <= 12
      ? Math.floor(Number(calendar_month)) : null;
    if (calendarMonth == null) return res.status(400).json({ success: false, error: '이 입구는 마케팅 캘린더 등록 전용이에요. 자동 마케팅 화면에서 한 줄로 시작해 주세요.' });

    // ★ 2026-07-05 마케팅 캘린더 경유 등록 — 같은 달에 살아있는 등록이 있으면 409(200크레딧 중복 차감 차단) · 같은 키 재전송은 아래 등록이 그 행을 돌려준다
    const { getActiveRegistration } = await import('../utils/marketing-calendar-store');
    const existing = await getActiveRegistration(companyId, calendarMonth);
    if (existing && existing !== requestKey) {
      return res.status(409).json({
        success: false,
        error: `${calendarMonth}월 캠페인은 이미 자동마케팅으로 등록되어 있습니다. 자동 마케팅 화면에서 확인해주세요.`,
        code: 'CALENDAR_MONTH_ALREADY_REGISTERED',
      });
    }

    // ★ 2026-10-05 대상 번역(신뢰 설계 §2-2) — 축 · 칸 조건으로 한 번 고정한다. 막힘 · 칸 고르기 필요 = 등록하지 않는다(400 · 차감 0).
    const baseInput = createOperatorInputFromBody(companyId, userId, req.body);   // ★ 2026-10-05 미리보기와 같은 조립
    try { validateOperatorInput(baseInput as any); } catch (e: any) { return res.status(400).json({ success: false, error: publicErrorText(e, '입력을 확인해 주세요.') }); }
    const tr = await translateAudience({
      companyId, userId, objective: baseInput.objective, schedule: baseInput.schedule || 'daily',
      segmentKey: req.body?.segment_key, segmentParams: req.body?.segment_params, targetHint: req.body?.target_hint,
      conditions: Array.isArray(req.body?.audience_conditions) ? req.body.audience_conditions : null,
    });
    if (tr.kind === 'blocked') {
      return res.status(400).json({ success: false, code: `AUDIENCE_${tr.code}`, error: tr.reason, suggestKey: tr.suggestKey ?? null });
    }
    if (tr.kind === 'needs_choice') {
      return res.status(400).json({
        success: false, code: 'AUDIENCE_NEEDS_CHOICE',
        error: `${tr.unresolved.map((u) => `「${u.term}」`).join(' · ')}을(를) 어느 칸으로 판단할지 정해야 해요. 자동 마케팅 첫 화면의 한 줄 입력으로 시작하면 칸을 고를 수 있어요.`,
      });
    }
    // ★ 2026-10-07 회신번호 — 화면이 바꿨을 때만 온다(안 오면 기본 번호). 등록(차감) 전에 검사한다.
    const cbInput = req.body?.callback_number !== undefined || req.body?.use_individual_callback !== undefined
      ? await checkOperatorCallback(companyId, userId, { callbackNumber: req.body.callback_number, useIndividualCallback: req.body.use_individual_callback })
      : null;
    const { operator } = await registerOperator({
      ...baseInput,
      segmentKey: tr.kind === 'axis' ? tr.segmentKey : null,
      segmentParams: tr.kind === 'axis' ? tr.segmentParams : null,
      audienceConditions: tr.kind === 'filters' ? tr.conditions : null,
      callback: cbInput,   // 같은 INSERT 한 문장(차감과 같은 트랜잭션)
    }, { id: requestKey, calendarMonth });
    const appliedSegment = tr.kind === 'axis' && tr.mapped ? { key: tr.segmentKey, label: tr.label } : null;
    // appliedSegment — AI 매핑으로 고정된 축. 화면이 즉시 알린다(사용자 몰래 고정되는 상태 금지).
    return res.json({ success: true, operator, appliedSegment });
  } catch (err: any) {
    return operatorError(res, err, 'continuous POST', '자동 마케팅을 등록하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
}));

// ★ 2026-10-05 자동 마케팅 [제안 받기] = 미리보기(설계서 docs/2026-10-05-automarketing-preview-design.md §2)
//   ★ 2026-10-24 한 줄 → 모자란 것만 묻는다(질문이 있으면 0 · 없으면 첫 문안 5 · 대상 0명 0) · request_key = 화면 키.
router.post('/operator/continuous/preview', aiHandlers.autoPreview = async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    const out = await runOperatorPreview(gate.companyId, gate.userId, req.body);
    return res.json({ success: true, ...out });
  } catch (err: any) {
    return operatorError(res, err, 'continuous preview', '제안을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// ★ 2026-10-05 미리보기 → 시작. 본문 = preview_id(= 운영자 행 id) + 지금 탭의 variant_index(화면이 본 안 = 첫 회차가 보내는 안).
//   만료 · 남의 것 = 410(차감 0). 같은 시작의 재전송 = 409(처리 중) · 등록된 뒤의 재전송 = 그 행(차감 0).
router.post('/operator/continuous/from-preview', aiHandlers.autoFromPreview = async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    const previewId = typeof req.body?.preview_id === 'string' ? req.body.preview_id : '';
    const out = previewId ? await startOperatorFromPreview(previewId, gate.companyId, gate.userId, req.body?.revision, req.body?.variant_index) : null;
    if (!out) {
      return res.status(410).json({ success: false, error: PREVIEW_EXPIRED_MESSAGE, code: 'PREVIEW_EXPIRED' });
    }
    return res.json({ success: true, ...out });
  } catch (err: any) {
    return operatorError(res, err, 'continuous from-preview', '자동 마케팅을 시작하지 못했습니다. 잠시 뒤 [시작됐는지 확인하기]를 눌러 주세요.');
  }
});

// ★ 2026-10-05 미리보기 창 편집(신뢰 설계 §5) · ★ 2026-10-24 질문 답(answers) · 다시 만들기(regenerate) · 주기 · 번호.
//   문안은 답 · 다시 만들기에서만 만든다(5 · 대상 0명 0) · 그 밖은 다시 세기만(0).
router.post('/operator/continuous/preview/update', aiHandlers.autoPreviewUpdate = async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    const previewId = typeof req.body?.preview_id === 'string' ? req.body.preview_id : '';
    const out = previewId ? await updateOperatorPreview(previewId, gate.companyId, gate.userId, req.body) : null;
    if (!out) return res.status(410).json({ success: false, error: previewExpiredMessage(req.body?.window), code: 'PREVIEW_EXPIRED' });   // 처음 시작 · 다음 승인 창이 함께 쓴다
    return res.json({ success: true, ...out });
  } catch (err: any) {
    return operatorError(res, err, 'continuous preview update', '미리보기를 고치지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// ★ 2026-12-04 C177(R122 · 구현 1R #1) 미리보기 창 직접 쓴 문안의 문안 검수 = 나가는 종류로(창 보관본 문맥 · 90바이트 장문 승격 = 나가는 문안 확정 함수) · 차감 0 · 판정 못함 = 503
router.post('/operator/continuous/preview/review', async function reviewPreviewCopy(req: Request, res: Response) {
  try {
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    const body = copyReviewText(req.body?.body);
    if (body == null) return rejectCopyReview(res);
    const previewId = typeof req.body?.preview_id === 'string' ? req.body.preview_id : '';
    const msgType = previewId ? await previewTypedMsgType(previewId, gate.companyId, gate.userId, body) : null;
    if (!msgType) return res.status(410).json({ success: false, error: previewExpiredMessage(req.body?.window), code: 'PREVIEW_EXPIRED' });
    return respondCopyReview(res, await checkCompliance(body, msgType, true, gate.companyId));
  } catch (err: any) {
    return operatorError(res, err, 'continuous preview review', '문안을 검수하지 못했어요. 잠시 뒤 다시 검수해 주세요.');
  }
});

// ★ 2026-10-05 실행 중 자동 마케팅의 승인 창(다음 승인 · 조건 확인) — 지난 기간 요약 · 다음 7일 · 지금 계약의 근거(AI 문안 0 · 차감 0)
router.post('/operator/continuous/:id/approval-preview', aiHandlers.autoApprovalPreview = async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    // 창을 열 때만 — 편집은 preview/update(보관본) · 승인은 approve-window(보관본 + 판 번호)
    const out = await previewOperatorApproval(gate.companyId, req.params.id, gate.userId);
    if (!out) return res.status(404).json({ success: false, error: '자동 마케팅을 찾을 수 없습니다.' });
    return res.json({ success: true, ...out });
  } catch (err: any) {
    return operatorError(res, err, 'approval-preview', '승인 창을 열지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// ★ 2026-10-05 [다음 승인] · [조건 확인] — 계약 · 문안 분기 · 핵심 혜택을 서버가 다시 검증하고 승인 기간과 함께 한 문장에 저장(차감 0)
router.post('/operator/continuous/:id/approve-window', aiHandlers.autoApproveWindow = async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    const out = await approveOperatorFromScreen(gate.companyId, req.params.id, gate.userId, req.body);
    if (!out) return res.status(410).json({ success: false, error: APPROVAL_EXPIRED_MESSAGE, code: 'PREVIEW_EXPIRED' });
    return res.json({ success: true, approvedUntil: out.until });
  } catch (err: any) {
    return operatorError(res, err, 'approve-window', '승인을 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

router.get('/operator/continuous', async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: false });
    if (!gate) return;
    // ★ 2026-07-09 노출 범위: 담당자 = 본인이 만든 자동마케팅만 · 관리자 = 회사 전체(★ 1024 주인 판정 한 함수)
    const operators = await listOperators(gate.companyId, gate.ownOnly ? gate.userId : null);
    return res.json({ success: true, operators });
  } catch (err: any) {
    return operatorError(res, err, 'continuous GET', '자동 마케팅 목록을 불러오지 못했습니다.');
  }
});

// ★ 2026-07-02 4차: 마케팅 캘린더 — 1년치 시즌 캠페인 AI 설계 (등록은 기존 POST /operator/continuous 재사용 = 등록당 200 별도).
//   설계 생성 = 매회 50 차감(재생성 포함 — Harold 명시). CREDIT_COST_MAP 'marketing-calendar'가 진실,
//   callAIWithFallback이 사전 잔액 확인 + 성공 후 차감을 담당.
router.post('/operator/marketing-calendar/generate', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const [infoRes, cntRes] = await Promise.all([
      query(`SELECT brand_tone FROM companies WHERE id = $1::uuid`, [companyId]),
      query(`SELECT COUNT(*)::int AS n FROM customers WHERE company_id = $1::uuid AND is_active = true`, [companyId]),
    ]);
    const info: any = await withScopedBrandName(infoRes.rows[0], requestBrandScope(req, companyId));   // ★ 1216 C190
    const { buildCalendarSystemPrompt, buildCalendarUserMessage, buildCalendarRepairMessage, missingCalendarMonths, sanitizeCalendarEntries } = await import('../utils/marketing-calendar-policy');
    const { extractJsonObject } = await import('../utils/daily-brief-policy');
    const kstMonth = new Date(Date.now() + 9 * 60 * 60 * 1000).getUTCMonth() + 1;
    // ★ 2026-07-05 P2-6: 회사 실데이터 컨텍스트(월별 구매 실측·학습 메모리·기존 캠페인) — best-effort, 실패 축은 생략
    const { buildCompanyCalendarContext } = await import('../utils/marketing-calendar-store');
    const companyCtx = await buildCompanyCalendarContext(companyId);
    const calendarInput = {
      businessType: info.industry_text || null,
      brandName: info.brand_name || null,
      brandTone: info.brand_tone || null,
      customerCount: Number(cntRes.rows[0]?.n) || 0,
      currentMonth: kstMonth,
      ...companyCtx,
    };

    // ★ 2026-07-05 차감 구조 정정 — 옛 구조는 AI 응답 시점에 50 차감 → sanitize가 혜택 포함 달을 버려
    //   0건이면 차감 후 502(빈손), 일부 걸러지면 결손 캘린더였다.
    //   사전 잔액 확인 → 무과금 호출(charge settled-by = 이 라우트가 성공 뒤 걷는다) → 결손 달 1회 보정 재호출(무과금) →
    //   반환할 결과가 있을 때만 50 차감(멱등키). 매회 차감 정책(Harold 명시)은 "성공 반환당 1회"로 유지.
    const cost = getCreditCost('marketing-calendar');
    await checkCredit(companyId, cost);
    const userId = req.user?.userId ? String(req.user.userId) : undefined;
    const callOnce = async (userMessage: string) => callAIWithFallback({
      system: buildCalendarSystemPrompt(),
      userMessage,
      maxTokens: 2400,
      temperature: 0.5,
      model: 'opus',
      companyId,
      userId,
      source: 'marketing-calendar',
      charge: { kind: 'settled-by', by: 'marketing-calendar' },   // ★ 1101 §16-3 P2 — 아래 settleCreditAfterSuccess 가 성공 뒤 한 번 걷는다
    });

    let entries = sanitizeCalendarEntries(extractJsonObject(await callOnce(buildCalendarUserMessage(calendarInput)))?.entries);
    const missing = missingCalendarMonths(entries);
    if (missing.length > 0 && missing.length < 12) {
      // 일부 달만 결손 — 그 달만 보정 재요청 후 병합(전부 결손이면 보정도 무의미 → 아래 502)
      try {
        const repaired = sanitizeCalendarEntries(extractJsonObject(await callOnce(buildCalendarRepairMessage(calendarInput, missing)))?.entries);
        entries = [...entries, ...repaired.filter((e) => missing.includes(e.month))].sort((a, b) => a.month - b.month);
      } catch (repairErr: any) {
        console.log('[MarketingCalendar] 결손 달 보정 재호출 실패(1차 결과로 진행):', repairErr?.message || repairErr);
      }
    }

    if (entries.length === 0) {
      return res.status(502).json({ success: false, error: '캘린더 설계 생성에 실패했습니다. 크레딧은 차감되지 않았습니다. 잠시 후 다시 시도해주세요.' });
    }
    // ★ 2026-10-25 성공 뒤 차감 한 규칙(D1 A) — 동시 소진 402 · 원장 실패 503 · 결과 안 줌(저장도 안 함)
    await settleCreditAfterSuccess({
      companyId,
      cost,
      source: 'marketing-calendar',
      createdBy: userId ?? null,
      idempotencyKey: `marketing-calendar:${companyId}:${randomUUID()}`,
    });
    // ★ 2026-07-05: 설계 저장 — 새로고침·이탈에도 유지(50크레딧 증발 방지). 실패해도 응답은 성공.
    try {
      const { saveCalendarEntries } = await import('../utils/marketing-calendar-store');
      await saveCalendarEntries(companyId, entries);
    } catch (saveErr: any) {
      console.log('[MarketingCalendar] 설계 저장 실패(생성은 성공):', saveErr?.message || saveErr);
    }
    return res.json({ success: true, entries });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ success: false, error: 'AI 크레딧이 부족합니다.', code: 'INSUFFICIENT_CREDIT' });
    }
    console.error('[MarketingCalendar] 생성 오류:', err);
    return operatorError(res, err, 'marketing-calendar generate', '캘린더를 설계하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// ★ 2026-07-05 P3: 한 달만 다시 설계 — 10크레딧(12×10 > 전체 50이라 부분 재생성으로 전체 우회 불가).
//   20 미만이라 사전 모달 비대상(버튼에 비용 명시 + 차감 후 토스트). 성공 반환 시에만 차감(멱등키).
router.post('/operator/marketing-calendar/regenerate-month', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const month = Math.floor(Number(req.body?.month));
    if (!(month >= 1 && month <= 12)) {
      return res.status(400).json({ success: false, error: '달은 1월부터 12월 사이로 골라 주세요.' });
    }

    const { getSavedCalendar, saveCalendarEntries, getActiveRegistration, buildCompanyCalendarContext } = await import('../utils/marketing-calendar-store');
    const saved = await getSavedCalendar(companyId);
    if (!saved || saved.entries.length === 0) {
      return res.status(404).json({ success: false, error: '저장된 설계가 없습니다. 먼저 1년 설계를 생성해주세요.' });
    }
    const registered = await getActiveRegistration(companyId, month);
    if (registered) {
      return res.status(409).json({ success: false, error: `${month}월은 이미 자동마케팅으로 등록되어 있어 다시 설계할 수 없습니다.`, code: 'CALENDAR_MONTH_ALREADY_REGISTERED' });
    }

    const cost = getCreditCost('marketing-calendar-month');
    await checkCredit(companyId, cost);
    const userId = req.user?.userId ? String(req.user.userId) : undefined;

    const [infoRes, cntRes] = await Promise.all([
      query(`SELECT brand_tone FROM companies WHERE id = $1::uuid`, [companyId]),
      query(`SELECT COUNT(*)::int AS n FROM customers WHERE company_id = $1::uuid AND is_active = true`, [companyId]),
    ]);
    const info: any = await withScopedBrandName(infoRes.rows[0], requestBrandScope(req, companyId));   // ★ 1216 C190
    const { buildCalendarSystemPrompt, buildCalendarRepairMessage, sanitizeCalendarEntries } = await import('../utils/marketing-calendar-policy');
    const { extractJsonObject } = await import('../utils/daily-brief-policy');
    const kstMonth = new Date(Date.now() + 9 * 60 * 60 * 1000).getUTCMonth() + 1;
    const companyCtx = await buildCompanyCalendarContext(companyId);
    const calendarInput = {
      businessType: info.industry_text || null,
      brandName: info.brand_name || null,
      brandTone: info.brand_tone || null,
      customerCount: Number(cntRes.rows[0]?.n) || 0,
      currentMonth: kstMonth,
      ...companyCtx,
    };

    // 보정 요청 빌더 재사용 — 대상 달 하나만 다시 설계
    const text = await callAIWithFallback({
      system: buildCalendarSystemPrompt(),
      userMessage: buildCalendarRepairMessage(calendarInput, [month]),
      maxTokens: 1200,
      temperature: 0.5,
      model: 'opus',
      companyId,
      userId,
      source: 'marketing-calendar-month',
      charge: { kind: 'settled-by', by: 'marketing-calendar-month' },   // ★ 1101 §16-3 P2 — 아래 settleCreditAfterSuccess 가 성공 뒤 한 번 걷는다
    });
    const regenerated = sanitizeCalendarEntries(extractJsonObject(text)?.entries);
    const entry = regenerated.find((e) => e.month === month);
    if (!entry) {
      return res.status(502).json({ success: false, error: '해당 달 재설계에 실패했습니다. 크레딧은 차감되지 않았습니다. 잠시 후 다시 시도해주세요.' });
    }

    // ★ 2026-10-25 성공 뒤 차감 한 규칙(D1 A) — 동시 소진 402 · 원장 실패 503 · 결과 안 줌(저장도 안 함)
    await settleCreditAfterSuccess({
      companyId,
      cost,
      source: 'marketing-calendar-month',
      createdBy: userId ?? null,
      idempotencyKey: `marketing-calendar-month:${companyId}:${randomUUID()}`,
    });
    const merged = [...saved.entries.filter((e) => e.month !== month), entry].sort((a, b) => a.month - b.month);
    try {
      await saveCalendarEntries(companyId, merged);
    } catch (saveErr: any) {
      console.log('[MarketingCalendar] 한 달 재설계 저장 실패(재설계는 성공):', saveErr?.message || saveErr);
    }
    return res.json({ success: true, entry, entries: merged });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ success: false, error: 'AI 크레딧이 부족합니다.', code: 'INSUFFICIENT_CREDIT' });
    }
    console.error('[MarketingCalendar] 한 달 재설계 오류:', err);
    return operatorError(res, err, 'marketing-calendar regenerate', '그 달을 다시 설계하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// ★ 2026-07-05: 저장된 마케팅 캘린더 조회 — 진입 시 로드(재생성 50크레딧 없이 이어보기) + 등록 상태.
//   registrations는 살아있는(보관 아님) 오퍼레이터만 반환 — 보관했으면 재등록 가능하도록 정직 표기.
router.get('/operator/marketing-calendar', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const { getSavedCalendar } = await import('../utils/marketing-calendar-store');
    const calendar = await getSavedCalendar(companyId);
    if (!calendar) return res.json({ success: true, calendar: null });
    const ids = Object.values(calendar.registrations);
    if (ids.length > 0) {
      const alive = await query(
        `SELECT id FROM continuous_operators WHERE company_id = $1::uuid AND id = ANY($2::uuid[]) AND status != 'archived'`,
        [companyId, ids],
      );
      const aliveSet = new Set(alive.rows.map((r: any) => String(r.id)));
      calendar.registrations = Object.fromEntries(
        Object.entries(calendar.registrations).filter(([, oid]) => aliveSet.has(String(oid))),
      );
    }
    return res.json({ success: true, calendar });
  } catch (err: any) {
    console.error('[MarketingCalendar] 조회 오류:', err);
    return operatorError(res, err, 'marketing-calendar GET', '캘린더를 불러오지 못했습니다.');
  }
});

// ★ 2026-07-02 3단계: 오늘의 추천 브리핑 — 매일 9시 일일 분석이 저장한 최신 브리핑(회사 격리, 읽기 전용).
/** ★ 2026-10-10 오늘의 추천 숫자를 볼 수 있는 사람 = 고객사 관리자 · 슈퍼관리자(담당자는 회사 전체 숫자를 보지 않는다) */
function isBriefAdmin(req: Request): boolean {
  const t = req.user?.userType;
  return t === 'company_admin' || t === 'super_admin';
}

router.get('/operator/daily-brief', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    // ★ 2026-10-24 결함 12 — 오늘 · 어제 것만(오늘 것이 아직 안 만들어진 아침 포함) · 옛: 날짜를 보지 않아 몇 주 지난 브리핑이 「오늘의 추천」으로 남았다
    const r = await query(
      `SELECT brief_date, headline, recommendations, created_at, signals
         FROM company_daily_briefs
        WHERE company_id = $1::uuid AND ${CURRENT_BRIEF_DATE_SQL}
        ORDER BY brief_date DESC
        LIMIT 1`,
      [companyId],
    );
    // ★ 2026-10-10 한 줄 묻기 0단계 — 보는 사람에 맞춰 내보낸다(담당자 = 숫자 · 이유 숨김 · 관리자 = 지어낸 숫자 검산 · CT 하나)
    const { briefForViewer } = await import('../utils/daily-brief-policy');
    const { findNewNumbers } = await import('../utils/copy-benefit-detector');
    return res.json({ success: true, brief: briefForViewer(r.rows[0], { isAdmin: isBriefAdmin(req) }, findNewNumbers) });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('does not exist')) {
      return res.status(503).json({
        success: false,
        error: '일일 브리핑을 준비 중입니다. 잠시 후 다시 시도해 주세요.',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    return operatorError(res, err, 'daily-brief GET', '오늘의 추천을 불러오지 못했습니다.');
  }
});

router.put('/operator/continuous/:id', async (req: Request, res: Response) => {
  try {
    // ★ 2026-10-24 결함 3 — 담당자는 자기가 만든 자동 마케팅만 고친다(옛: 회사 범위만 · 남의 것도 고쳤다) · 정지는 요금제가 잠겨도 된다
    //   ★ 1024 R2 — 꺼진 것을 다시 켜는 요청만 요금제 문(저장된 상태와 대조 · 이미 켜진 것의 고치기 · 끄기는 만료 뒤에도 연다 · 상태를 모르면 문)
    const reactivating = req.user?.companyId
      ? await isOperatorReactivation(req.user.companyId, String(req.params.id), req.body?.status).catch(() => true)
      : false;
    const gate = await operatorGate(req, res, { plan: reactivating });
    if (!gate) return;
    const { companyId } = gate;
    const {
      name, objective, schedule, schedule_time, status,
      schedule_day_of_week, schedule_day_of_month, schedule_month,
      budget_monthly, budget_daily, budget_alert_threshold,
      admin_phone_numbers, backup_admin_phone, admin_alert_channel,
      auto_send_lead_minutes,
      channel, benefit_content, mms_image_paths,
      sequence_enabled, sequence_delay_days, sequence_reminder_content, send_time_mode, copy_style,
      target_hint, segment_key, segment_params,
    } = req.body;
    // ★ 2026-07-12 C-2: 죽은 설정 수신 제거(delivery_policy·verification_required_days·opt_out_minutes·
    //   spam_score_threshold·max_spam_retries) — 소비 로직 0. 구클라이언트가 보내도 무시(에러 없음).
    // ★ 2026-10-07 회신번호 — 화면이 바꿨을 때만 온다. 검사만 먼저 하고 저장은 아래 UPDATE 한 문장(Codex 1R: 따로 저장하면 수정 실패 때 회신번호만 바뀐다)
    const cbPatch = req.body?.callback_number !== undefined || req.body?.use_individual_callback !== undefined
      ? await checkOperatorCallbackFor(companyId, req.params.id, { callbackNumber: req.body.callback_number, useIndividualCallback: req.body.use_individual_callback })
      : undefined;
    const operator = await updateOperator(companyId, req.params.id, {
      ...(cbPatch ? { callback: cbPatch } : {}),
      allowReactivate: reactivating, // ★ 1024 Codex 2R — 요금제 문을 지난 요청만 꺼진 것을 켠다(판정 뒤 정지가 끼면 저장 문장이 막는다)
      name, objective, schedule, scheduleTime: schedule_time,
      // ★ 2026-09-27 한줄로 V2 R080 — 선언된 상태값만(목록 밖 = 변경 없음 · 화면은 편집 때 현재 상태를 그대로 보낸다)
      status: (OPERATOR_STATUSES as readonly string[]).includes(status) ? status : undefined,
      scheduleDayOfWeek: schedule_day_of_week === undefined ? undefined : (schedule_day_of_week === null ? null : Number(schedule_day_of_week)),
      scheduleDayOfMonth: schedule_day_of_month === undefined ? undefined : (schedule_day_of_month === null ? null : Number(schedule_day_of_month)),
      scheduleMonth: schedule_month === undefined ? undefined : (schedule_month === null ? null : Number(schedule_month)),  // ★ 2026-07-05 yearly
      budgetMonthly: budget_monthly === undefined ? undefined : (budget_monthly === null ? null : Number(budget_monthly)),
      budgetDaily: budget_daily === undefined ? undefined : (budget_daily === null ? null : Number(budget_daily)),
      budgetAlertThreshold: budget_alert_threshold !== undefined ? Number(budget_alert_threshold) : undefined,
      adminPhoneNumbers: Array.isArray(admin_phone_numbers) ? admin_phone_numbers.filter((p: any) => typeof p === 'string' && p.trim()) : undefined,
      backupAdminPhone: backup_admin_phone === undefined ? undefined : (backup_admin_phone === null ? null : String(backup_admin_phone)),
      adminAlertChannel: ['sms', 'kakao', 'email'].includes(admin_alert_channel) ? admin_alert_channel : undefined,
      autoSendLeadMinutes: auto_send_lead_minutes !== undefined ? Number(auto_send_lead_minutes) : undefined,
      // ★ 2026-07-12 C-4: 타겟 축 — undefined = 유지, null/그 외 = 해제(CT가 화이트리스트 정규화)
      targetHint: target_hint === undefined ? undefined : (typeof target_hint === 'string' ? target_hint : null),
      // ★ 2026-08-03 A-7: 계약 — 미전송 = 유지, null/화이트리스트 밖 = 해제(옛 방식으로 되돌림)
      segmentKey: segment_key === undefined ? undefined : (typeof segment_key === 'string' ? segment_key : null),
      segmentParams: segment_params && typeof segment_params === 'object' && !Array.isArray(segment_params)
        ? (segment_params as Record<string, number>) : null,
      // ★ 2026-06-26: 발송 채널 + 관리자 입력 혜택
      channel: ['sms', 'lms', 'mms'].includes(channel) ? channel : undefined,
      // ★ 2026-07-30 (임은지 접수): MMS 이미지 — 미전송 = 유지, null = 해제, 배열 = 교체(CT가 최대 3장 정규화)
      mmsImagePaths: mms_image_paths === undefined ? undefined : (Array.isArray(mms_image_paths) ? mms_image_paths : null),
      benefitContent: typeof benefit_content === 'string' ? benefit_content : undefined,
      // ★ Phase3 C: 다단계 시퀀스
      sequenceEnabled: sequence_enabled === undefined ? undefined : (sequence_enabled === true),
      sequenceDelayDays: sequence_delay_days === undefined ? undefined : (sequence_delay_days === null ? null : Number(sequence_delay_days)),
      sequenceReminderContent: sequence_reminder_content === undefined ? undefined : (typeof sequence_reminder_content === 'string' ? sequence_reminder_content : null),
      // ★ 2026-07-02 1단계 B: 발송 시각 모드 (미전송 = 변경 없음)
      sendTimeMode: send_time_mode === undefined ? undefined : (send_time_mode === 'ai_optimal' ? 'ai_optimal' : 'fixed'),
      // ★ 2026-07-02 2단계: 문안 스타일 (미전송 = 변경 없음, null/그 외 = 해제)
      copyStyle: copy_style === undefined ? undefined : (typeof copy_style === 'string' ? copy_style : null),
      // ★ 2026-11-17 C142 — 반복 짝 확인 창의 [지금 대상에게 매일 보내기] = 400 이 준 지문 그대로(모양 밖 = 없음 · CT 가 최종 짝 지문과 대조)
      repeatAck: readRepeatAck(req.body?.repeat_ack),
    });
    if (!operator) return res.status(404).json({ success: false, error: '자동 마케팅을 찾을 수 없습니다.' });
    return res.json({ success: true, operator });
  } catch (err: any) {
    return operatorError(res, err, 'continuous PUT', '자동 마케팅을 고치지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// GET /api/ai/operator/continuous/:id/check — ★ 2026-11-02 엔진 재설계 E7-1 자동마케팅 점검 판(읽기 · 기존 판정 함수만 · 여정 점검과 같은 꼴)
router.get('/operator/continuous/:id/check', async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: true });   // 크레딧 확인을 부른다 = 요금제 문 먼저(R2)
    if (!gate) return;
    const check = await operatorCheck(gate.companyId, String(req.params.id), gate.ownOnly ? gate.userId : null);
    if (!check) return res.status(404).json({ success: false, error: '자동 마케팅을 찾을 수 없습니다.' });
    return res.json({ success: true, ...check });
  } catch (err: any) {
    return operatorError(res, err, 'continuous check', '점검을 불러오지 못했습니다.');
  }
});

router.delete('/operator/continuous/:id', async (req: Request, res: Response) => {
  try {
    // ★ 2026-10-24 결함 3 — 자기가 만든 자동 마케팅만 보관(관리자 = 회사 전체) · 보관 = 열린 제안 전부 닫기(결함 8)
    const gate = await operatorGate(req, res, { plan: false });
    if (!gate) return;
    const ok = await archiveOperator(gate.companyId, req.params.id);
    if (!ok) return res.status(404).json({ success: false, error: '자동 마케팅을 찾을 수 없습니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    return operatorError(res, err, 'continuous DELETE', '자동 마케팅을 멈추지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// 수동 제안서 생성 (테스트/즉시 실행)
// ★ D212+ (2026-05-23 Harold 명시): AI 자동 마케팅 학습 영역 요약 endpoint
//   1번 + 2번 + 3번 통합 — ai_company_memory 누적 영역 + variant 자동 영역 + 어제 성과 영역 요약
router.get('/operator/continuous/learning-summary', async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: false });
    if (!gate) return;
    const { companyId } = gate;

    // 1. ai_company_memory 누적 + 5 타입 분포 — ★ 2026-07-12 학습 5종 한정
    //    (전 타입 집계는 브랜드 자산 등록 회사에서 total·avg가 과대되던 혼입 결함)
    const memoryRes = await query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE memory_type = 'success_pattern')::int AS success_count,
         COUNT(*) FILTER (WHERE memory_type = 'customer_insight')::int AS insight_count,
         COUNT(*) FILTER (WHERE memory_type = 'brand_tone_evolution')::int AS tone_count,
         COUNT(*) FILTER (WHERE memory_type = 'channel_performance')::int AS channel_count,
         COUNT(*) FILTER (WHERE memory_type = 'compliance_learning')::int AS compliance_count,
         MAX(updated_at) AS last_learned_at,
         AVG(importance) AS avg_importance
       FROM ai_company_memory
       WHERE company_id = $1::uuid
         AND memory_type = ANY($2::text[])`,
      [companyId, LEARNING_MEMORY_TYPES],
    );
    const mem = memoryRes.rows[0] || {};

    // 2. 최근 최고 성과 패턴 5건 — ★ 2026-07-12 학습 5종 한정
    //    (무필터면 brand_guideline JSON 원문(중요도 10)이 "패턴 요약"으로 그대로 노출되던 결함)
    const topPatternsRes = await query(
      `SELECT memory_type, memory_value AS summary, importance, usage_count, updated_at
       FROM ai_company_memory
       WHERE company_id = $1::uuid AND importance >= 5
         AND memory_type = ANY($2::text[])
       ORDER BY importance DESC, usage_count DESC NULLS LAST
       LIMIT 5`,
      [companyId, LEARNING_MEMORY_TYPES],
    );

    // 3. 옛 30일 영역 안 자동 마케팅 영역 성과 영역
    const performanceRes = await query(
      `SELECT
         COUNT(*)::int AS total_proposals,
         COUNT(*) FILTER (WHERE ${HUMAN_APPROVED_PROPOSAL_SQL})::int AS approved_count,
         COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected_count,
         COUNT(*) FILTER (WHERE auto_executed = true)::int AS auto_executed_count,
         AVG(recipient_count) AS avg_recipients,
         AVG(cost_estimate) AS avg_cost
       FROM operator_proposals
       WHERE company_id = $1::uuid
         AND created_at >= NOW() - INTERVAL '30 days'`,
      [companyId],
    );
    const perf = performanceRes.rows[0] || {};

    // 4. 지난 14일 클릭률이 가장 높은 문안 한 개(한 제안의 한 안 · 표본 30건 이상)
    //   ★ 2026-10-25 원장 #37 — 옛: 서로 다른 제안의 같은 자리 번호(B안끼리)를 합쳐 「변형 B」라 했다(다른 글끼리의 합).
    const variantRes = await query(
      `SELECT v.variant_index, v.message_body, v.sent_count AS sent, v.click_count AS clicks,
              v.click_count::float / v.sent_count AS ctr
         FROM operator_proposal_variants v
         INNER JOIN operator_proposals p ON p.id = v.proposal_id
        WHERE p.company_id = $1::uuid
          AND p.created_at >= NOW() - INTERVAL '14 days'
          AND v.sent_count >= 30
        ORDER BY v.click_count::float / v.sent_count DESC, v.sent_count DESC
        LIMIT 1`,
      [companyId],
    );

    return res.json({
      success: true,
      summary: {
        memory: {
          total: Number(mem.total) || 0,
          successPatterns: Number(mem.success_count) || 0,
          customerInsights: Number(mem.insight_count) || 0,
          brandToneEvolution: Number(mem.tone_count) || 0,
          channelPerformance: Number(mem.channel_count) || 0,
          complianceLearning: Number(mem.compliance_count) || 0,
          lastLearnedAt: mem.last_learned_at,
          avgImportance: Number(mem.avg_importance) || 0,
        },
        topPatterns: topPatternsRes.rows.map((r: any) => ({
          memoryType: r.memory_type,
          summary: r.summary,
          importance: Number(r.importance) || 0,
          usageCount: Number(r.usage_count) || 0,
          updatedAt: r.updated_at,
        })),
        performance: {
          totalProposals30d: Number(perf.total_proposals) || 0,
          approvedCount: Number(perf.approved_count) || 0,
          rejectedCount: Number(perf.rejected_count) || 0,
          autoExecutedCount: Number(perf.auto_executed_count) || 0,
          avgRecipients: Math.round(Number(perf.avg_recipients) || 0),
          avgCost: Math.round(Number(perf.avg_cost) || 0),
        },
        variantWinner: variantRes.rows.length > 0 ? {
          variantLabel: ['A', 'B', 'C'][variantRes.rows[0].variant_index] || 'A',
          snippet: String(variantRes.rows[0].message_body || '').replace(/\s+/g, ' ').trim().slice(0, 24),
          ctr: Number(variantRes.rows[0].ctr) || 0,
          sent: Number(variantRes.rows[0].sent) || 0,
          clicks: Number(variantRes.rows[0].clicks) || 0,
        } : null,
      },
    });
  } catch (err: any) {
    return operatorError(res, err, 'learning-summary', '학습 요약을 불러오지 못했습니다.');
  }
});

router.post('/operator/continuous/:id/run-now', async (req: Request, res: Response) => {
  try {
    // ★ 2026-07-09 권한: 회사 관리자 OR 본인이 만든 operator만 실행 · ★ 1024 주인 판정 한 함수(operatorGate)
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    const proposal = await generateProposalForOperator(req.params.id, { manual: true });   // ★ 2026-11-02 지금 실행 = 대기 회차 교체(3-1 ②)
    if (!proposal) {
      // ★ 2026-10-05 사유 판정은 CT(explainEmptyRound)로 옮겼다 — 미리보기 시작과 같은 함수(동작 동일).
      return res.json({ success: true, proposal: null, message: await explainEmptyRound(req.params.id, gate.companyId) });
    }
    return res.json({ success: true, proposal });
  } catch (err: any) {
    return operatorError(res, err, 'run-now', '제안을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// Proposals — 사용자 검토/승인/거부
router.get('/operator/proposals', async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: false });
    if (!gate) return;
    const status = (req.query.status as string) || 'pending';
    const validStatuses = ['pending', 'approved', 'rejected', 'auto_executed', 'expired', 'scheduled', 'sending', 'sent', 'skipped', 'admin_review', 'admin_stopped', 'all'];
    const proposals = await listProposals(
      gate.companyId,
      validStatuses.includes(status) ? (status as any) : 'pending',
      parsePageParams(undefined, req.query.limit, { defaultLimit: 50, maxLimit: QUERY_LIMIT_NO_CAP }).limit,
      // ★ 2026-07-09 노출 범위: 담당자 = 본인이 만든 operator의 제안만 · 관리자 = 회사 전체
      gate.ownOnly ? gate.userId : null,
    );
    return res.json({ success: true, proposals });
  } catch (err: any) {
    return operatorError(res, err, 'proposals GET', '제안을 불러오지 못했습니다.');
  }
});

// ★ 2026-07-10 [타겟확인] — 추천 카드 발송 대상 명단 (SoT: docs/superpowers/specs/2026-07-10-send-target-list-three-phase-design.md §3-1②)
//   발송 추출(dispatchProposalSend 준비부)과 동일 WHERE(안전필터+미클릭+피로도) + 동일 정렬 기준 LIMIT 100 단일 쿼리.
//   COUNT·OFFSET 없음(부하 상수화·Harold 상한 확정) — displayTotal은 proposal.recipient_count(카드 "대상 N명") 재사용.
//   SELECT 전용·크레딧 차감 없음.
router.post('/operator/proposals/:id/recipients', async (req: Request, res: Response) => {
  try {
    // ★ 2026-10-24 문 한 벌(회사 · 요금제 · 주인 · 남의 것 404)
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    const { companyId } = gate;

    // 소유자 scope — listProposals/approve와 동일 기준(비관리자=본인 operator 제안만). 빠지면 타 담당자 고객 명단 노출.
    // ★ 2026-08-04(R1): p.operator_id를 함께 — 변화 축 컴파일이 지난 회차의 주인을 요구한다(없으면 이 화면만 500이었다).
    const pRes = await query(
      `SELECT p.proposal_json, p.recipient_count, p.status, p.operator_id, o.created_by, o.name AS operator_name
         FROM operator_proposals p
         JOIN continuous_operators o ON o.id = p.operator_id
        WHERE p.id = $1::uuid AND p.company_id = $2::uuid`,
      [req.params.id, companyId]
    );
    if (pRes.rows.length === 0) return res.status(404).json({ success: false, error: '제안서를 찾을 수 없습니다.' });
    const prow = pRes.rows[0];

    const pj = prow.proposal_json || {};
    // dispatchProposalSend 준비부(utils/continuous-operator.ts 1380행대)와 동일 해석 — 값이 갈리면 원칙 2 위반.
    const filters = pj.target?.filters || {};
    // ⛔ 2026-08-03 1R 정정: 게이트를 손으로 조립하지 않는다 — 발송이 쓰는 해석기 하나만 쓴다
    //   (리마인드 코호트 경계가 여기 빠지면 화면 명단이 실발송보다 넓어진다).
    const gates = await resolveOperatorAudienceGates(companyId, pj, prow.created_by || null);

    // ★ 2026-08-04 리마인드 명단 = 발송과 같은 코호트(Codex 1R-a — target 재컴파일이면 화면 ≠ 실발송).
    //   1차 캠페인의 실수신 성공 번호 ∩ 게이트. 1차가 종결 전이거나 명단이 비면 그 상태를 그대로 말한다.
    let reminderCohort: string[] | null = null;
    if (pj.meta?.is_reminder === true) {
      const primaryCampaignId = String(pj.meta?.primary_campaign_id || '').trim();
      const emptyReminder = (label: string) => res.json({
        success: true, recipients: [], displayTotal: 0, proposedTotal: Number(prow.recipient_count) || 0,
        criteria: pj.target?.criteria || null, segmentName: pj.target?.suggestedName || prow.operator_name || null,
        basisLabel: label, conditionColumns: [],
      });
      if (!primaryCampaignId) return emptyReminder('1차 발송 정보가 없어 대상을 확인할 수 없습니다');
      const camp = await query(
        `SELECT status, send_config, created_by, COALESCE(sent_at, scheduled_at, created_at) AS ref_date
           FROM campaigns WHERE id = $1::uuid AND company_id = $2::uuid`,
        [primaryCampaignId, companyId],
      );
      const crow = camp.rows[0];
      if (!crow || String(crow.status) !== 'completed') {
        return emptyReminder('1차 발송이 아직 완료되지 않아 리마인드 대상을 셀 수 없습니다 (완료 후 다시 확인해 주세요)');
      }
      reminderCohort = await readCampaignQueuedPhones(companyId, primaryCampaignId, crow, { successOnly: true });
      if (reminderCohort.length === 0) return emptyReminder('1차를 실제로 받은 고객이 확인되지 않았습니다');
    }

    // ⛔ 2026-08-03 7R 정정: 이 화면이 답해야 하는 것은 "이 제안이 실제로 누구에게 나가는가"다.
    //   열람자 기준이 아니라 **오퍼레이터 소유자 기준** 범위를 쓴다 — 관리자가 직원 제안을 열면 종전엔
    //   화면은 전사, 실발송은 직원 매장이라 서로 달랐다. 열람 권한은 위 소유자 검증이 이미 담당한다.
    const scope = await resolveOperatorStoreScope(companyId, prow.created_by || null);
    if (scope.blocked) {
      return res.json({
        success: true, recipients: [], displayTotal: 0, proposedTotal: Number(prow.recipient_count) || 0,
        criteria: pj.target?.criteria || null, segmentName: null,
        basisLabel: '담당 매장이 지정되지 않아 발송 대상을 정할 수 없습니다 (발송 보류)',
        conditionColumns: [],
      });
    }
    const storeFilter = scope.storeFilter;
    const baseParams: any[] = scope.baseParams;

    // ★ 2026-08-03 A-7: 발송이 쓰는 컴파일과 같은 문 — 계약 제안이면 축으로, 옛 제안이면 filters로.
    //   리마인드는 조건 컴파일이 아니라 코호트 semi-join(발송 dispatch와 같은 형태).
    let filterWhere: string;
    let filterParams: any[];
    if (reminderCohort) {
      filterWhere = `AND regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g') = ANY($${baseParams.length + 1}::text[])`;
      filterParams = [reminderCohort];
    } else {
      const compiled = await compileOperatorAudience({
        companyId,
        segmentKey: pj.target?.segmentKey || null,
        segmentParams: pj.target?.segmentParams || null,
        legacyFilters: filters,
        baseParams,
        ownerUserId: prow.created_by || null,   // ★ 2026-10-18 브랜드 조건 동의 = 주인 기준
        // ★ 2026-08-04(R1): 변화 축은 이 제안의 오퍼레이터 스냅샷과 비교한다 — 발송 경로와 같은 축.
        operatorId: prow.operator_id || null,
        // ★ 2026-10-05 제안이 센 회차(기간 · 기준 시각) 그대로 — 발송 재추출과 같은 값(옛 제안 = 없음 = 옛 동작)
        period: pj.target?.period || null,
        now: pj.target?.anchorAt ? new Date(pj.target.anchorAt) : undefined,
      });
      filterWhere = compiled.filterWhere;
      filterParams = compiled.filterParams;
    }
    // 조건 필드 동적 컬럼 — FIELD_MAP 화이트리스트 + displayName 라벨 단일 소스(0709 개인화 라벨 통일 교훈).
    const conditionColumns = resolveConditionColumns(filters, FIELD_MAP);
    const { sql, params } = buildSendableRecipientsTopSql(
      filterWhere, filterParams, baseParams, storeFilter, gates, conditionColumns,
    );
    // ★ 2026-08-03 A-1: 총 수도 명단과 같은 게이트로 실측. 종전엔 제안 생성 시점 recipient_count를 그대로 보여
    //   같은 화면에서 "명단 기준 ≠ 총 수 기준"이었다(명단은 피로도 반영, 수는 미반영).
    const liveCountSql = buildAudienceCountSql(filterWhere, filterParams, baseParams, storeFilter, gates);
    const [result, liveTotalRes] = await Promise.all([
      query(sql, params),
      query(liveCountSql.sql, liveCountSql.params),
    ]);
    const liveTotal = Number(liveTotalRes.rows[0]?.count) || 0;

    // 시점 정직 라벨(원칙 1) — 승인 대기/예약(리스트화 이후)=확정 기준. 발송 직전 수신거부·피로도는 발송 시점에 또 걸러진다.
    const basisLabel = reminderCohort
      ? '1차를 받은 고객 중 클릭하지 않은 분 (지금 기준 실측 · 발송 시점 재추출)'
      : ['pending', 'scheduled', 'admin_review'].includes(String(prow.status))
        ? '발송 확정 기준 명단 (지금 기준 실측 · 발송 시점 안전필터 재반영)'
        : '예상 대상 (지금 기준 실측 · 발송 시점 재추출)';

    return res.json({
      success: true,
      recipients: result.rows,
      displayTotal: liveTotal,
      // 제안 생성 시점 수 — 지금 수와 다르면 화면이 그 차이를 그대로 보여준다(감추면 담당자가 판단을 잘못한다).
      proposedTotal: Number(prow.recipient_count) || 0,
      criteria: pj.target?.criteria || null,
      segmentName: pj.target?.suggestedName || prow.operator_name || null,
      basisLabel,
      conditionColumns: conditionColumns.map((c) => ({ key: c.key, label: c.label })),
    });
  } catch (err: any) {
    const msg = err?.message || '';
    // ★ 2026-08-04 2R(F7b): 변화 축 스냅샷 표 미생성 — 컴파일이 코드를 붙여 던진다(500 노출 금지).
    if (err?.code === 'DB_MIGRATION_PENDING' || err?.code === '42P01') {
      return res.status(503).json({ success: false, error: '지난번과 달라진 점을 찾는 조건은 준비 중입니다. 잠시 후 다시 시도해 주세요.', code: 'DB_MIGRATION_PENDING' });
    }
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: 운영자에게 customers/operator_proposals 컬럼 확인을 요청해주세요.', code: 'DB_MIGRATION_PENDING' });
    }
    if (err?.code === 'TARGET_FILTER_EMPTY') {
      return res.status(400).json({ success: false, code: 'TARGET_FILTER_EMPTY', error: '이 제안은 대상 조건이 비어 있어 보낼 수 없어요. 자동 마케팅에서 대상 조건을 확인해 주세요.' });
    }
    return operatorError(res, err, 'proposals recipients', '발송 대상을 불러오지 못했습니다.');
  }
});

router.post('/operator/proposals/:id/approve', async (req: Request, res: Response) => {
  try {
    // ★ 발송 개시 경로 — 생성/propose와 동일 요금제 게이트 · 주인(회사 관리자 OR 본인이 만든 operator) · ★ 1024 문 한 벌
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    // ★ 2026-10-24 결함 9 — 승인 = 늘 {안 번호 · 지문}(화면이 본 그 안의 나가는 문안 지문) · 다르면 409 + 지금 문안
    const sel = req.body && Number.isInteger(req.body.variantIndex)
      ? {
          variantIndex: Number(req.body.variantIndex),
          body: typeof req.body.body === 'string' ? req.body.body : undefined,
          subject: typeof req.body.subject === 'string' ? req.body.subject : undefined,
        }
      : null;
    const fingerprint = typeof req.body?.fingerprint === 'string' ? req.body.fingerprint : null;
    const result = await approveProposal(gate.companyId, req.params.id, gate.userId, sel, fingerprint);
    if (!result.ok) {
      if (result.code === 'FINAL_CHANGED') return res.status(409).json({ success: false, error: result.reason, code: result.code, finalCopies: result.finals });
      return res.status(400).json({ success: false, error: result.reason });
    }
    // 승인 = 백엔드 즉시 발송(자동 경로와 동일). 큐에 넣은 것은 「발송 시작」이다(결함 10).
    const message = result.action === 'sent'
      ? `발송을 시작했어요(${(result.sentCount ?? 0).toLocaleString('ko-KR')}명).`
      : (result.reason || '발송 대상이 없어 발송하지 않았습니다.');
    return res.json({ success: true, action: result.action, campaignId: result.campaignId, sentCount: result.sentCount, message });
  } catch (err: any) {
    return operatorError(res, err, 'proposals approve', '승인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// ★ 2026-10-06 화면 스팸 검사(임은지 재오픈) — 고른 안 · 고친 문안을 자동 검사와 같은 검사로 확인한다(무료 · 제안마다 5회).
//   권한 · 요금제 게이트 = 승인과 같다(테스트폰으로 실제 문자가 나가는 입구다). 검사는 백그라운드 · 화면은 GET 으로 다시 읽는다.
router.post('/operator/proposals/:id/spam-test', async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    if (!req.body || !Number.isInteger(req.body.variantIndex)) {
      return res.status(400).json({ success: false, error: '검사할 문안을 골라 주세요.' });
    }
    const r = await startProposalSpamRetest(gate.companyId, req.params.id, gate.userId, {
      variantIndex: Number(req.body.variantIndex),
      body: typeof req.body.body === 'string' ? req.body.body : undefined,
      subject: typeof req.body.subject === 'string' ? req.body.subject : undefined,
    });
    if (!r.ok) return res.status(r.code ? 409 : 400).json({ success: false, error: r.reason, code: r.code });
    return res.json({ success: true, spamRetest: r.spamRetest });
  } catch (err: any) {
    return operatorError(res, err, 'proposals spam-test', '스팸 검사를 시작하지 못했습니다.');
  }
});

// ★ 2026-12-04 C177(R122 · 구현 1R #1) 카드에서 고친 글의 문안 검수 = 나가는 종류로(회차 · 승인과 같은 문맥 · 90바이트 장문 승격 = 나가는 문안 확정 함수) · 차감 0 · 판정 못함 = 503
router.post('/operator/proposals/:id/review', async function reviewProposalCopy(req: Request, res: Response) {
  try {
    const gate = await operatorGate(req, res, { plan: true });
    if (!gate) return;
    const body = copyReviewText(req.body?.body);
    if (body == null) return rejectCopyReview(res);
    const msgType = await proposalTypedMsgType(gate.companyId, req.params.id, body);
    if (!msgType) return res.status(404).json({ success: false, error: '제안서를 찾을 수 없습니다.' });
    return respondCopyReview(res, await checkCompliance(body, msgType, true, gate.companyId));
  } catch (err: any) {
    return operatorError(res, err, 'proposals review', '문안을 검수하지 못했어요. 잠시 뒤 다시 검수해 주세요.');
  }
});

router.get('/operator/proposals/:id/spam-test', async (req: Request, res: Response) => {
  try {
    // ★ 2026-10-24 결함 3 — 자기 제안의 검사 결과만(옛: 회사 범위만)
    const gate = await operatorGate(req, res, { plan: false });
    if (!gate) return;
    const retest = await readProposalSpamRetest(gate.companyId, req.params.id);
    if (retest === undefined) return res.status(404).json({ success: false, error: '제안서를 찾을 수 없습니다.' });
    return res.json({ success: true, spamRetest: retest });
  } catch (err: any) {
    return operatorError(res, err, 'proposals spam-test GET', '검사 결과를 불러오지 못했습니다.');
  }
});

router.post('/operator/proposals/:id/reject', async (req: Request, res: Response) => {
  try {
    // ★ 2026-07-09 권한: 회사 관리자 OR 본인이 만든 operator의 제안만 거부 · ★ 1024 문 한 벌(요금제가 잠겨도 거부는 된다)
    const gate = await operatorGate(req, res, { plan: false });
    if (!gate) return;
    const ok = await rejectProposal(gate.companyId, req.params.id, gate.userId);
    if (!ok) return res.status(400).json({ success: false, error: '거부할 수 있는 상태가 아닌 제안입니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    return operatorError(res, err, 'proposals reject', '거부하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// ★ D212+ 정책 (2026-05-23 Harold 명시): 담당자 정지 endpoint — AI 학습 통합
//   payload = { reason: 'spam_suspicion' | 'content_correction' | 'no_send' | 'other', detail?: string }
//   ★ 2026-10-24 결함 3 — 자기가 만든 자동 마케팅의 제안만 정지(옛: 회사 범위만 · 남의 예약을 멈췄다)
router.post('/operator/proposals/:id/admin-stop', async (req: Request, res: Response) => {
  try {
    const gate = await operatorGate(req, res, { plan: false });
    if (!gate) return;
    const { reason, detail } = req.body || {};
    const validReasons = ['spam_suspicion', 'content_correction', 'no_send', 'other'];
    if (!validReasons.includes(reason)) {
      return res.status(400).json({ success: false, error: '정지 사유를 골라 주세요.' });
    }
    const ok = await adminStopProposal(gate.companyId, req.params.id, { reason, detail });
    if (!ok) return res.status(404).json({ success: false, error: '제안을 찾을 수 없습니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    return operatorError(res, err, 'proposals admin-stop', '정지하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
});

// (admin-confirm 라우트 제거 — 2026-07-12 C-2: 프론트 호출 0건 죽은 라우트, 검증 7일 게이팅 폐기분 잔재)

// ============================================================
// ★ D177 (2026-05-19) Self-Optimizing Bandit — variant 추천 + reward 박음
//   사용자 승인 흐름 정합: Bandit은 추천만 박음, 사용자가 발송 박음.
// ============================================================

router.get('/operator/proposals/:id/variants', async (req: Request, res: Response) => {
  try {
    // ★ 2026-10-24 결함 3 — 자기 제안만(문 한 벌)
    const gate = await operatorGate(req, res, { plan: false });
    if (!gate) return;
    const companyId = gate.companyId;
    const owner = await query(
      `SELECT operator_id FROM operator_proposals WHERE id = $1::uuid AND company_id = $2::uuid`,
      [req.params.id, companyId]
    );
    if (owner.rows.length === 0) return res.status(404).json({ success: false, error: '제안서를 찾을 수 없습니다.' });

    const variants = await listVariantsByProposal(req.params.id);
    const operatorId = owner.rows[0].operator_id;
    const recommendation = await recommendVariantForProposal(req.params.id, {
      operatorId,
      useAccumulated: true,
    });
    return res.json({ success: true, variants, recommendation });
  } catch (err: any) {
    return operatorError(res, err, 'proposals variants', '안 목록을 불러오지 못했습니다.');
  }
});

// ============================================================
// ★ D179 (2026-05-19) Multi-Goal Decisioning — 다중 목표 충돌 분석 (Opus 4.7)
//   영구 원칙 정합: AI 단독 실행 X — 분석 결과는 사용자 검토 후 박음
// ============================================================

router.post('/operator/multi-goal/analyze', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });

    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;

    const { goals } = req.body;
    if (!Array.isArray(goals) || goals.length === 0) {
      return res.status(400).json({ success: false, error: '목표를 1개 이상 골라 주세요.' });
    }
    if (goals.length > 5) {
      return res.status(400).json({ success: false, error: '목표는 5개까지 고를 수 있어요.' });
    }

    // 가중치 합 정규화 (0.0~1.0 박지 X 시 자동 정규화)
    const totalWeight = goals.reduce((sum: number, g: any) => sum + (Number(g.weight) || 0), 0);
    const normalizedGoals: OperatorGoal[] = goals.map((g: any) => ({
      name: String(g.name || '').slice(0, 100),
      description: g.description ? String(g.description).slice(0, 500) : undefined,
      weight: totalWeight > 0 ? (Number(g.weight) || 0) / totalWeight : 1.0 / goals.length,
    }));

    // 회사 정보 + 고객 통계
    // ★ 2026-09-26 한줄로 V2 R1-20 — id를 함께 읽는다. 빠지면 analyzeGoalConflicts가 AI 관문에 회사 id를 못 넘겨
    //   회사별 월 AI 호출 한도·캐시·통계가 전부 꺼졌다(고급 모델 호출이 한도 밖).
    const companyRes = await query(
      `SELECT id, company_name, brand_tone FROM companies WHERE id = $1::uuid`,
      [companyId]
    );
    const consentU = await viewerConsentJoin(companyId, req.user, '', 'customers.id');   // ★ 2026-10-02 수신동의 읽기 = CT(mall-consent)
    const statsRes = await query(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE ${consentU.isTrue}) AS sms_opt_in_count,
              AVG(purchase_count) AS avg_purchase_count,
              AVG(total_purchase_amount) AS avg_total_spent
       FROM customers${consentU.join} WHERE company_id = $1::uuid AND is_active = true`,
      [companyId]
    );

    const analysis = await analyzeGoalConflicts({
      goals: normalizedGoals,
      companyInfo: await withScopedBrandName(companyRes.rows[0], requestBrandScope(req, companyId)),   // ★ 1216 C190
      customerStats: statsRes.rows[0] || {},
    });

    return res.json({ success: true, analysis });
  } catch (err: any) {
    // ★ 2026-10-25 잔액 부족 402 · 원장 쓰기 실패 503(AI 결과 정산 한 곳 · 옛: 500)
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: 'AI 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[AI Operator multi-goal] 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, '충돌 분석 실패') });
  }
});

// ============================================================
// ★ D181 (2026-05-19) 회사별 메모리 (Anthropic Memory 패턴) — 회사 admin endpoint
//   영구 원칙 #4 사용자 신뢰 — 회사 admin이 메모리 박은 영역 검토 + 삭제 박을 수 있음
// ============================================================

router.get('/operator/memory', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const memoryType = req.query.type ? (String(req.query.type) as MemoryType) : undefined;
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 100, maxLimit: 500 }).limit;
    // ★ 2026-07-12 — type 미지정 시 학습 5종 한정 (비학습 타입 혼입으로 화면 "자세히 분석" 집계가 오염되던 결함).
    //   소비처 = AiMemoryPage 1곳 실측(학습 화면 전용). 특정 타입 조회는 기존 type 파라미터 그대로.
    const memories = await listCompanyMemories(
      companyId,
      memoryType ? { memoryType, limit } : { memoryTypes: LEARNING_MEMORY_TYPES, limit },
    );
    return res.json({ success: true, memories });
  } catch (err: any) {
    console.error('[AI Operator memory GET] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '조회 실패') });
  }
});

router.post('/operator/memory', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userType = req.user?.userType;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: '메모리 추가는 회사 관리자만 가능합니다.' });
    }
    const { memory_type, memory_key, memory_value, importance, source, metadata } = req.body;
    if (!memory_type || !memory_key || !memory_value) {
      return res.status(400).json({ success: false, error: '기억할 종류 · 이름 · 내용을 모두 적어 주세요.' });
    }
    // ★ 2026-07-12 — 학습 5종만 허용. representative_message·brand_guideline은 구조 JSON이라 전용
    //   endpoint(/api/ai-memory/brand-voice/*)로만 저장 — 본 자유 텍스트 경로로 upsert되면 구조가 파손돼
    //   브랜드보이스 주입 전체가 조용히 소멸하는 우회 벡터였다(UI는 원래 5종만 노출).
    const validTypes: MemoryType[] = LEARNING_MEMORY_TYPES;
    if (!validTypes.includes(memory_type)) {
      return res.status(400).json({ success: false, error: '기억할 종류를 다시 골라 주세요.' });
    }
    // ★ 2026-07-12 — 서버 길이 가드(UI 2000자와 동일 기준). 무제한 저장 = 매 AI 호출 프롬프트 토큰 폭증.
    if (String(memory_value).length > 2000) {
      return res.status(400).json({ success: false, error: '상세 내용은 2000자 이내로 입력해주세요.' });
    }
    // ★ Codex 1R (2026-07-12) — source는 서버가 강제. 클라이언트가 'ai_auto'로 위장하면 워커의
    //   자동 생성분 정리(stale grade DELETE 등) 대상이 되는 신뢰 경계 구멍이었다.
    void source;
    const entry = await addCompanyMemory({
      companyId,
      memoryType: memory_type,
      memoryKey: String(memory_key),
      memoryValue: String(memory_value),
      importance: importance ? Number(importance) : undefined,
      source: 'admin_input',
      metadata: metadata || {},
    });
    return res.json({ success: true, memory: entry });
  } catch (err: any) {
    console.error('[AI Operator memory POST] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '메모리 등록 실패') });
  }
});

router.delete('/operator/memory/:id', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userType = req.user?.userType;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: '메모리 삭제는 회사 관리자만 가능합니다.' });
    }
    const ok = await deleteCompanyMemory(companyId, req.params.id);
    if (!ok) return res.status(404).json({ success: false, error: '메모리를 찾을 수 없습니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[AI Operator memory DELETE] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '삭제 실패') });
  }
});

// ★ D210+ Phase 3 B-7 (2026-05-23 Harold 명시): 자동 갱신 cleanup endpoint (회사 admin 명시 호출 의무)
//   POST /api/ai/operator/memory/cleanup?olderThanDays=90&minImportance=3
//   importance < minImportance + olderThanDays 영역 안 미사용 영역 DELETE
router.post('/operator/memory/cleanup', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userType = req.user?.userType;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    if (userType !== 'company_admin') {
      return res.status(403).json({ success: false, error: '메모리 정리는 회사 관리자만 가능합니다.' });
    }
    const olderThanDays = Math.max(7, Math.min(365, Number(req.body?.olderThanDays) || 90));
    const minImportance = Math.max(1, Math.min(10, Number(req.body?.minImportance) || 3));
    const result = await cleanupDeprecatedMemories(companyId, { olderThanDays, minImportance });
    return res.json({ success: true, ...result, olderThanDays, minImportance });
  } catch (err: any) {
    console.error('[AI Operator memory cleanup] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '메모리 정리 실패') });
  }
});

// ============================================================
// ★ D181 (2026-05-19) Anthropic Batch API — 회사 admin 운영 모니터링 endpoint
//   대량 발송 박은 영역 50% 비용 절감 — Continuous Operator 박은 영역에서 박음
// ============================================================

router.get('/operator/batches', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 50, maxLimit: 200 }).limit;
    const batches = await listBatchJobs(companyId, limit);
    return res.json({ success: true, batches });
  } catch (err: any) {
    console.error('[AI Operator batches GET] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '조회 실패') });
  }
});

router.post('/operator/batches/:batchId/poll', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    // 권한 검증 — 본 회사 소유 batch
    const owner = await query(
      `SELECT id FROM ai_batch_jobs WHERE batch_id = $1 AND company_id = $2::uuid`,
      [req.params.batchId, companyId]
    );
    if (owner.rows.length === 0) return res.status(404).json({ success: false, error: '진행 중인 작업을 찾을 수 없어요.' });
    const job = await pollBatch(req.params.batchId);
    return res.json({ success: true, job });
  } catch (err: any) {
    console.error('[AI Operator batches poll] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '진행 상태를 불러오지 못했어요') });
  }
});

// ============================================================
// ★ D181 (2026-05-19) Anthropic Citations — AI 응답 근거 박음 (사용자 신뢰)
//   사용자 박은 질문 → 회사 데이터 documents 박음 → Opus 4.7 응답 + citations 박음
//   영구 원칙 #4 사용자 신뢰 — "AI가 박은 근거 박음"
// ============================================================

router.post('/operator/explain', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });

    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;

    const { question } = req.body;
    if (!question || typeof question !== 'string' || question.trim().length < 5) {
      return res.status(400).json({ success: false, error: '질문을 입력해주세요 (5자 이상).' });
    }

    // ★ 2026-11-21 C152 B — 몸통(근거 문서 → 잔액 확인 → AI → 호출 기록 → 차감 확정)은 services/ask-answer runCompanyExplain 한 곳
    //   (한 줄로 묻기의 답 주소와 같이 쓴다 · 회사 전체 값 판정 = 그 함수 첫 줄 · 분류코드로 나뉜 담당자 = 403).
    const out = await runCompanyExplain({ user: req.user as any, question, idempotencyKey: `ai-explain:${randomUUID()}` });
    return res.json({ success: true, text: out.text, citations: out.citations, document_titles: out.document_titles });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, code: 'INSUFFICIENT_CREDIT', error: 'AI 크레딧이 부족합니다. 크레딧을 충전해 주세요.' });
    if (respondUserError(res, err)) return;
    console.error('[AI Operator explain] 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, '분석 실패') });
  }
});

// ★ 2026-10-24 결함 13 — POST /operator/proposals/:id/variants/:vid/record 삭제(화면 호출 0 · 보상 숫자를 상한 없이 받던 죽은 주소 ·
//   발송 변이 실측은 dispatchProposalSend 가 기록한다).

// ════════════════════════════════════════════════════════════════════
// D187 Journey Builder Lite — 7 표준 여정 (가입/재구매/휴면/장바구니/생일/예약/Custom)
//   영구 룰 정합: AI_OPERATOR_ALLOWED_USERS 게이팅 + BUSINESS+ + 회사 격리
// ════════════════════════════════════════════════════════════════════

// GET /api/ai/operator/journeys — 회사 활성/대기 여정 목록 + 7 템플릿 카탈로그
router.get('/operator/journeys', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;

    const status = (req.query.status as JourneyStatus | 'all') || 'all';
    // ★ 2026-10-20 여정 V.3 §5-1 — 처음 켜기 크레딧은 서버가 정한다(화면이 상태로 200 을 매기지 않는다 · 새 판 초안 = 0).
    // ★ V.3 §6-6 — 멈춘 이유는 사람 말(pause_view)로만 그린다(원문 pause_reason 은 화면에 내보내지 않는다 · 목록 카드가 원문을 그리던 자리).
    const journeys = (await listJourneys(companyId, status, gate)).map((j: any) => ({
      ...j, activation_cost: activationCostOf(j), pause_view: j.status === 'paused' ? pauseReasonView(j.pause_reason) : null,
    }));

    const templates = Object.values(JOURNEY_TEMPLATES).map((t) => ({
      templateCode: t.templateCode,
      name: t.name,
      description: t.description,
      triggerEvent: t.triggerEvent,
      allowReentry: t.allowReentry,
      reentryCooldownDays: t.reentryCooldownDays,
      stepCount: t.steps.length,
      steps: t.steps,
    }));

    // ★ V.3 §6-7 — 다시 켜기 한 줄의 운영 크레딧 숫자(단가표 한 곳 · 화면이 적지 않는다).
    return res.json({ success: true, journeys, templates, costs: { operation: getCreditCost('journey-operation') } });
  } catch (err: any) {
    return journeyError(res, err, 'list', '여정 조회 실패');
  }
});

// GET /api/ai/operator/journeys-opportunities — "오늘의 여정 기회" (회사 실데이터 집계, AI 호출 없음)
// GET /api/ai/operator/journeys/lifecycle-map — ★ 2026-09-29 여정 V2 1차: 생애 지도(레인 · 여정 · 칸 · 선 상태 · 선 숫자 · 겹침 · 잠금)
//   읽기 전용. 선 상태 · 칸 출구 · 잠금의 의미는 서버 CT(journey-lifecycle-map · journey-graph)가 정하고 화면은 그리기만 한다.
router.get('/operator/journeys/lifecycle-map', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const map = await buildLifecycleMap(companyId, req.user?.userId);   // ★ 1019 B-1010-13 숫자 = 보는 사람 범위
    return res.json({ success: true, map });
  } catch (err: any) {
    return journeyError(res, err, 'lifecycle-map', '여정 지도를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
});
// ★ 2026-09-30 여정 V2 2차 — 문장으로 여정 만들기(설계서 §5)
//   ①해석(AI 1회 · 차감 0) → 질문(코드 질문표 · 추천 답 미리 선택) → ②여정마다 설계 요청 1회(AI 생성 단가 · 초안 저장) → ③이어붙이기 점검.
//   설계는 여정 하나씩 요청한다(여러 개를 한 요청에 묶으면 응답 시간이 프록시 제한을 넘는다).
router.post('/operator/journeys-interview/parse', aiHandlers.journeyParse = async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const sentence = String((req.body || {}).sentence || '').trim();
    if (sentence.length < 4) return res.status(400).json({ success: false, error: '만들고 싶은 여정을 한 문장으로 적어 주세요.' });
    if (sentence.length > MAX_INTERVIEW_SENTENCE) return res.status(400).json({ success: false, error: `${MAX_INTERVIEW_SENTENCE}자 안으로 적어 주세요.` });
    const out = await prepareInterview(companyId, sentence, req.user?.userId ? String(req.user.userId) : null);   // ★ 1216 C190 요청 계정
    if (out.plans.length === 0) {
      return res.status(422).json({ success: false, code: 'NO_PLAN', error: '문장에서 만들 여정을 찾지 못했어요. 예: "가입한 고객이 첫 구매까지 오게 해 줘"' });
    }
    return res.json({ success: true, ...out });
  } catch (err: any) {
    return journeyError(res, err, 'interview parse', '문장을 읽지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// ★ 2026-10-23 여정 결함 0 — 한 줄 여정 한 길: 시작 사건이 정해진 입구(빠른 시작 · 기회 카드 · 다음 수 · 한 줄 답 카드 · 지도 [만들기])도
//   문장과 같은 질문표 · 같은 설계(초안마다 차감 · 멱등) · 같은 작업 화면으로 간다(옛: 화면이 패키지를 들고 있다 저장 · 돌려보기마다 차감).
router.post('/operator/journeys-interview/preset', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const b = req.body || {};
    const out = await prepareInterviewPreset(companyId, {
      triggerEvent: b.triggerEvent ? String(b.triggerEvent) : null,
      templateCode: b.templateCode ? String(b.templateCode) : null,
      objective: b.objective ? String(b.objective) : null,
    }, req.user?.userId ? String(req.user.userId) : null);   // ★ 1216 C190 요청 계정
    return res.json({ success: true, ...out });
  } catch (err: any) {
    return journeyError(res, err, 'interview preset', '질문을 준비하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

router.post('/operator/journeys-interview/design', aiHandlers.journeyDesign = singleFlight('journey-generate', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const userId = gate.userId;
    if (!userId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const { interviewId, plan, answers, callbackNumber } = req.body || {};
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRe.test(String(interviewId || ''))) return res.status(400).json({ success: false, error: '질문을 다시 받아 주세요.' });
    if (!plan || typeof plan !== 'object' || !/^p[1-4]$/.test(String(plan.key || ''))) {
      return res.status(400).json({ success: false, error: '만들 여정 정보가 없습니다. 질문을 다시 받아 주세요.' });
    }
    const out = await designJourneyFromInterview({
      companyId,
      userId,
      interviewId: String(interviewId),
      plan: { key: String(plan.key), triggerEvent: String(plan.triggerEvent || ''), title: String(plan.title || ''), objective: String(plan.objective || ''), sentence: String(plan.sentence || '') },
      answers: answers && typeof answers === 'object' ? answers : {},
      callbackNumber: callbackNumber ? String(callbackNumber) : null,
    });
    return res.json({ success: true, ...out });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ success: false, error: '여정 초안을 만드는 데 필요한 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    }
    return journeyError(res, err, 'interview design', '여정을 설계하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
}));

// ★ 2026-09-30 여정 V2 3차 — 상품 재구매 여정(설계서 §6). 상품은 그 회사 현역 문에서 관측된 목록에서만 고른다.
//   목록 · 사용 기간 제안 = DB 실측(AI 0 · 차감 0) · 만들기 = AI 설계 1회(여정 AI 생성 단가) + 서버 초안 저장.
router.get('/operator/journeys-product/catalog', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    // ★ 2026-11-04 C99 ⑨-3 — 두 묶음(자사몰 상품 · 매장 상품 · 관측 있는 문만) · 고른 상품의 문을 저장한다(옛: 현역 문 하나)
    const [doors, ready, lockedReason] = await Promise.all([listObservedProductsByDoor(companyId), dbAcceptsProductTrigger(), productJourneyLockReason(companyId)]);
    return res.json({ success: true, doors, ready, lockedReason, costPerJourney: getCreditCost('journey-ai-generate') });
  } catch (err: any) {
    return journeyError(res, err, 'product catalog', '상품 목록을 불러오지 못했어요.');
  }
});

router.post('/operator/journeys-product/period', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const keys: string[] = Array.isArray((req.body || {}).keys) ? req.body.keys.map(String) : [];
    if (keys.length === 0) return res.status(400).json({ success: false, error: '상품을 골라 주세요.' });
    const door = (req.body || {}).door;   // ★ 2026-11-04 C99 — 고른 상품의 문(자사몰 · 매장)
    if (!isPurchaseDoor(door)) return res.status(400).json({ success: false, error: '상품 목록을 다시 열어 골라 주세요.' });
    const out = await suggestUsagePeriod(companyId, door, keys);
    return res.json({ success: true, ...out });
  } catch (err: any) {
    return journeyError(res, err, 'product period', '사용 기간을 계산하지 못했어요.');
  }
});

router.post('/operator/journeys-product/create', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const userId = gate.userId;
    if (!userId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const { requestId, keys, door, periodDays, benefitText, callbackNumber } = req.body || {};
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRe.test(String(requestId || ''))) return res.status(400).json({ success: false, error: '상품 고르기 창을 다시 열어 주세요.' });
    const out = await createProductJourneyDraft({
      companyId,
      userId,
      requestId: String(requestId),
      keys: Array.isArray(keys) ? keys.map(String) : [],
      door: isPurchaseDoor(door) ? door : null,   // ★ 2026-11-04 C99 고른 상품의 문
      periodDays: Number(periodDays),
      benefitText: benefitText ? String(benefitText) : null,
      callbackNumber: callbackNumber ? String(callbackNumber) : null,
    });
    return res.json({ success: true, ...out, triggerEvent: PRODUCT_TRIGGER_EVENT });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ success: false, error: '여정 초안을 만드는 데 필요한 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    }
    return journeyError(res, err, 'product create', '여정을 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// POST /api/ai/operator/journeys-cafe24-set — ★ 2026-12-05 C178 §5-12 빠른 시작 「카페24 주문 알림 세트」 = 여섯 여정을 꺼진 채로(AI 0 · 차감 0)
router.post('/operator/journeys-cafe24-set', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    if (!gate.userId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const out = await createCafe24OrderSet(gate.companyId, gate.userId);
    return res.json({ success: true, ...out });
  } catch (err: any) {
    return journeyError(res, err, 'cafe24 set', '카페24 주문 알림 세트를 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// POST /api/ai/operator/journeys/:id/reshape — ★ 2026-10-20 여정 V.3 §4-2 「새 모양」 한 흐름(복제 → 바꾼 내용 → 사전검사 → 켜기 · 실패 = 복제본 삭제)
//   켜진 여정의 칸 모양 · 목표 끄기 · 회신번호처럼 진행 중 고객에게 바로 닿는 변경을 새로 들어오는 고객부터 적용한다(진행 중 고객은 옛 모양으로 끝까지 · 0크레딧).
//   사전검사(통신사 스팸 검사 포함)를 서버가 끝까지 기다리므로 수 초 걸린다 → 화면은 로딩 창을 띄운다.
router.post('/operator/journeys/:id/reshape', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const userId = gate.userId;
    if (!userId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const b = req.body || {};
    const arr = (v: unknown) => (Array.isArray(v) ? v : []);
    const r = await reshapeJourney(companyId, String(req.params.id), userId, {
      stepPatches: arr(b.stepPatches).filter((x: any) => x && Number.isFinite(Number(x.order)) && x.patch && typeof x.patch === 'object')
        .map((x: any) => ({ order: Number(x.order), patch: x.patch })),
      deleteOrders: arr(b.deleteOrders).map(Number).filter((n: number) => Number.isFinite(n)),
      addSteps: arr(b.addSteps).filter((x: any) => x && typeof x === 'object'),
      options: b.options && typeof b.options === 'object' ? b.options : undefined,
      confirmCallbackExclusion: b.confirmCallbackExclusion === true,
    });
    if (r.ok) return res.json({ success: true, journeyId: r.journeyId });
    switch (r.code) {
      case 'NOT_FOUND': return res.status(404).json({ success: false, error: r.message, code: r.code });
      case 'NO_CHANGE': return res.status(400).json({ success: false, error: r.message, code: r.code });
      case 'PRETEST_FAILED': return res.status(400).json({ success: false, error: r.message, code: r.code, result: r.result });
      case 'CALLBACK_CONFIRM_REQUIRED':
        return res.json({ success: false, callbackConfirmRequired: true, callbackUnregisteredCount: r.callbackUnregisteredCount, unregisteredDetails: r.unregisteredDetails, message: r.message });
      case 'ACTIVATE_FAILED': return res.status(400).json({ success: false, error: r.message, code: r.code });
      default: return res.status(409).json({ success: false, error: r.message, code: r.code, ...('draftId' in r && r.draftId ? { draftId: r.draftId } : {}) });
    }
  } catch (err: any) {
    if (err instanceof ReshapeInputError || err instanceof JourneyInputError) return res.status(400).json({ success: false, error: err.message });
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
    return journeyError(res, err, 'reshape', '바뀐 모양으로 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// GET /api/ai/operator/journeys-attach-check?ids=a,b — ★ 2026-09-30 여정 V2 2차 이어붙이기 점검(지도 응답만 읽는다)
router.get('/operator/journeys-attach-check', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const mine = await accessibleJourneyIds(gate);
    const ids = String(req.query.ids || '').split(',').map((x) => x.trim()).filter(Boolean).filter((x) => !mine || mine.has(x)).slice(0, 10);
    if (ids.length === 0) return res.status(400).json({ success: false, error: '점검할 여정을 골라 주세요.' });
    const map = await buildLifecycleMap(companyId, gate.userId);   // 담당자 = 자기 여정 지도(남의 이름 · id 0)
    return res.json({ success: true, rows: buildAttachCheck(map, ids) });
  } catch (err: any) {
    return journeyError(res, err, 'attach-check', '이어붙이기 점검을 하지 못했어요.');
  }
});


router.get('/operator/journeys-opportunities', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;

    // ★ 2026-10-10 한 줄 묻기 0단계 — 담당자는 자기 분류코드 고객만 센다(관리자 = 회사 전체 · 한 줄 답과 같은 숫자)
    const opportunities = await buildJourneyOpportunities(companyId, req.user?.userId);
    return res.json({ success: true, opportunities });
  } catch (err: any) {
    // DB 마이그레이션 미실행(신규 CDP 컬럼 부재) 케이스 — 503 + 친화 안내 (db_alter_safety_net)
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: '데이터 준비 중입니다. 잠시 후 다시 시도해주세요.', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[Journeys opportunities] 오류:', err);
    // 기회 카드는 보조 기능 — 실패해도 빈 배열로 페이지 정상 동작
    return res.json({ success: true, opportunities: [] });
  }
});

// ★ 2026-10-10 한 줄 묻기(설계서 docs/2026-10-10-oneline-ask-design.md §3-2) — 질문이면 회사 데이터로 답한다(AI 0 · 차감 0 · 아무것도 만들지 않음).
//   문 = 이 메뉴와 같은 isAiOperatorAllowed · 판정(질문인가)은 /one-line/gaps 가 하고, 화면은 질문일 때만 여기를 부른다.
router.post('/operator/journeys-ask', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const { oneLineAskEnabled } = await import('../utils/one-line-facts');
    const { buildJourneyAsk, parseAskLine, LINE_ASK_DISABLED } = await import('../utils/one-line-ask');
    if (!oneLineAskEnabled(companyId)) return res.status(404).json(LINE_ASK_DISABLED);
    if (!parseAskLine(req.body)) return res.status(400).json({ success: false, error: '물어볼 내용을 한 줄로 적어 주세요.' });
    return res.json({ success: true, answer: await buildJourneyAsk(companyId, req.user?.userId) });
  } catch (err: any) {
    return journeyError(res, err, 'ask', '답을 준비하지 못했어요. 잠시 뒤 다시 물어봐 주세요.');
  }
});

router.post('/operator/continuous-ask', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const { oneLineAskEnabled } = await import('../utils/one-line-facts');
    const { buildAutoAsk, parseAskLine, LINE_ASK_DISABLED } = await import('../utils/one-line-ask');
    if (!oneLineAskEnabled(companyId)) return res.status(404).json(LINE_ASK_DISABLED);
    if (!parseAskLine(req.body)) return res.status(400).json({ success: false, error: '물어볼 내용을 한 줄로 적어 주세요.' });
    return res.json({ success: true, answer: await buildAutoAsk(companyId, isBriefAdmin(req)) });
  } catch (err: any) {
    console.error('[Continuous ask] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '답을 준비하지 못했어요. 잠시 뒤 다시 물어봐 주세요.' });
  }
});

// ★ 2026-10-09 고객 관계 지도 — AI 진단(설계서 docs/2026-10-09-journey-crm-map-design.md §5).
//   사실 · 간격 = 구매 원장 실측(SQL · AI 0 · 차감 0) · 창을 열 때만 부른다(지도 60초 갱신에 묶지 않는다 · 리듬 사실은 24시간 캐시).
router.get('/operator/journeys-diagnosis', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    // ★ 2026-10-25 #9(D1 = A) — 판정 = 보는 사람 여정 + 관리자가 켠 여정
    const diagnosis = await buildJourneyDiagnosis(companyId, gate.userId);
    return res.json({ success: true, diagnosis });
  } catch (err: any) {
    return journeyError(res, err, 'diagnosis', '진단을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// ★ 2026-10-09 — 추천 계획으로 초안 만들기. 계획은 서버가 다시 계산한다(화면이 보낸 간격 · 칸 수는 받지 않는다).
//   차감 · 멱등 · 저장 = 문장으로 만들기와 같은 경로(designJourneyFromInterview · 요청 키 = 회사 · 보는 사람 · 계획 내용에서 결정적 = recoRequestId).
router.post('/operator/journeys-reco/design', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const userId = gate.userId;
    if (!userId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const { triggerEvent, callbackNumber, shownDays, benefit } = req.body || {};
    // ★ 2026-11-13 C133 F1 — 창에 적은 혜택(비우면 종전 그대로 = 혜택 자리를 표시해 두고 켜기 전에 채우게 한다) · AI 는 적힌 혜택만 쓴다
    const benefitText = (await v3Live('journey-pack', companyId)) ? normalizeRecoBenefit(benefit) : null;   // 단계가 닫힌 회사 = 종전 그대로(혜택 답 없음)
    const plan = await recoPlanFor(companyId, userId, String(triggerEvent || ''));
    if (!plan) return res.status(400).json({ success: false, error: '추천에 없는 시작 사건이에요. 진단을 다시 열어 주세요.' });
    if (plan.status === 'locked') return res.status(409).json({ success: false, error: plan.reason || '지금 데이터로는 만들 수 없어요.', code: 'TRIGGER_LOCKED' });
    const out = await designJourneyFromInterview({
      companyId,
      userId,
      // 요청 키 = 계획 내용에서 결정적(화면 키 · 날짜를 쓰지 않는다 · 다시 열거나 새로고침 · 자정을 넘겨도 같은 요청 = 중복 생성 · 차감 0)
      interviewId: recoRequestId(companyId, userId, plan, benefitText),
      plan: { key: `reco-${plan.key}`, triggerEvent: plan.triggerEvent, title: plan.title, objective: plan.objective },
      // 시작 사건을 명시한다 — 추천 답(같은 레인 첫 열린 사건)에 맡기면 잠긴 사건이 다른 사건으로 바뀌어 만들어진다(명시 + 잠김 = 거절).
      answers: {
        [`reco-${plan.key}:trigger`]: plan.triggerEvent,
        [`reco-${plan.key}:messages`]: String(plan.daysFromStart.length),
        ...(benefitText ? { [`reco-${plan.key}:benefit`]: benefitText } : {}),
      },
      callbackNumber: callbackNumber ? String(callbackNumber) : null,
      timing: { daysFromStart: plan.daysFromStart, dormantDays: plan.dormantDays },
    });
    // 창에서 본 시점과 다시 계산한 시점이 다르면 알린다(리듬 캐시가 그 사이 갱신된 경우 · 회의론자 D8).
    const shown = Array.isArray(shownDays) ? shownDays.map(Number) : null;
    const recalculated = !!shown && (shown.length !== plan.daysFromStart.length || shown.some((d, i) => d !== plan.daysFromStart[i]));
    return res.json({ success: true, ...out, daysFromStart: plan.daysFromStart, recalculated });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ success: false, error: '여정 초안을 만드는 데 필요한 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    }
    return journeyError(res, err, 'reco design', '추천 여정을 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// POST /api/ai/operator/journeys — 신규 여정 생성 (템플릿 또는 자연어)
router.post('/operator/journeys', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const userId = gate.userId;
    if (!userId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });

    const {
      templateCode,
      name,
      customObjective,
      callbackNumber,
      callbackMode,
      steps,
      thresholdRecipients,
      thresholdCost,
      thresholdRiskLevel,
      budgetMonthly,
      allowReentry,
      reentryCooldownDays,
      goalExitEnabled,
      // ★ 2026-06-30 여정 일반화 — 시작 방식(start_kind) + 트리거/대상 + 날짜축/one_shot.
      startKind,
      triggerEvent,
      triggerFilters,
      anchorDate,
      anchorRecurrence,
      anchorRecurrenceDay,
      anchorHourKst,
      oneShotScheduledAt,
      // ★ 2026-11-01 여정 재발 방지 B1-3 — 생성 화면이 받은 패키지의 혜택 · 링크(질문표 · 서버가 돌려준 값) → 사람 값 원장
      copyFacts,
    } = req.body || {};

    if (!templateCode || !JOURNEY_TEMPLATES[templateCode as JourneyTemplateCode]) {
      return res.status(400).json({ success: false, error: '템플릿 코드가 유효하지 않습니다.' });
    }
    if (!callbackNumber || !String(callbackNumber).trim()) {
      return res.status(400).json({ success: false, error: '회신번호 선택은 필수입니다.' });
    }

    const { journeyId } = await createJourneyFromTemplate({
      companyId,
      createdBy: userId,
      templateCode: templateCode as JourneyTemplateCode,
      name,
      customObjective,
      callbackNumber: String(callbackNumber),
      callbackMode: callbackMode === 'store' ? 'store' : 'fixed',
      steps: Array.isArray(steps) ? steps : undefined,
      thresholdRecipients: thresholdRecipients ?? null,
      thresholdCost: thresholdCost ?? null,
      thresholdRiskLevel: thresholdRiskLevel || 'low',
      budgetMonthly: budgetMonthly ?? null,
      allowReentry,
      reentryCooldownDays,
      // ★ 2026-09-29 여정 V2 0차 ⑪ — 값을 주지 않으면 서버가 트리거 계약에서 파생한다(undefined 그대로 넘긴다).
      goalExitEnabled: typeof goalExitEnabled === 'boolean' ? goalExitEnabled : undefined,
      startKind,
      triggerEvent,
      triggerFilters,
      anchorDate,
      anchorRecurrence,
      anchorRecurrenceDay,
      anchorHourKst,
      oneShotScheduledAt,
      // ★ 1101 Codex 구현 1R B #4 — 세 갈래 그대로(정함 · 없음 [] · 안 정함 null / 정함 · 뺌 'omit' · 안 정함 null) · 모양이 다르면 안 정함
      copyFacts: copyFacts && typeof copyFacts === 'object'
        ? {
          // ★ Codex 구현 2R B #3 — 원소가 하나라도 글이 아니면(빈 글 포함) 안 정함(null) · 빈 배열만 「혜택 없음」(형식 오류를 사람 결정으로 바꾸지 않는다)
          benefits: Array.isArray(copyFacts.benefits) && copyFacts.benefits.every((t: unknown) => typeof t === 'string' && t.trim() !== '')
            ? copyFacts.benefits.slice(0, 5) : null,
          link: typeof copyFacts.link === 'string' ? copyFacts.link : null,
        }
        : undefined,
    });

    const detail = await getJourneyDetail(companyId, journeyId);
    return res.status(201).json({ success: true, journeyId, detail });
  } catch (err: any) {
    // ★ db_alter_safety_net — start_kind/anchor_* 등 신규 컬럼 미마이그레이션 시 503 + 운영자 안내(500 노출 X).
    return journeyError(res, err, 'create', '여정 생성 실패');
  }
});

// GET /api/ai/operator/journeys/:id — 상세 (steps + 통계)
router.get('/operator/journeys/:id', aiHandlers.journeyDetail = async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;

    const detail = await getJourneyDetail(companyId, req.params.id);
    if (!detail) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    return res.json({ success: true, ...detail });
  } catch (err: any) {
    return journeyError(res, err, 'detail', '여정 상세 조회 실패');
  }
});

// POST /api/ai/operator/journeys/schedule-preview — 만들기 전 칸별 발송일 · 다 지남 잠금(★ 2026-12-01 C170 A · 저장 0 · 같은 일정 CT)
router.post('/operator/journeys/schedule-preview', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    return res.json({ success: true, schedule: scheduleViewPreview(req.body || {}) });
  } catch (err: any) {
    return journeyError(res, err, 'schedule preview', '일정 미리보기 실패');
  }
});

// POST /api/ai/operator/journeys/preview-message — 받는 모습(실발송과 같은 글)
// ★ 2026-10-23 여정 결함 0 — 글 = journey-message-render 한 곳(실행기 · 켜기 검사 · 발송 2시간 전 재검사와 같은 함수 · 표본 = 이 여정 대상 1명).
//   옛: 라우트가 따로 조립해 미리보기에만 빈 칸 대체값이 들어가고 고객사 고유 칸 · Liquid 회사 · 예측 점수 · 날씨 · 장바구니가 빠졌다.
//   화면(PhoneComposer)은 문자 칸(SMS · LMS · MMS)만 부른다 — 알림톡은 승인 템플릿이 본문이라 여기 대상이 아니다.
router.post('/operator/journeys/preview-message', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const { journeyId, message, subject, isAd, channel, recoIndex } = req.body as { journeyId?: string; message?: string; subject?: string; isAd?: boolean; channel?: string; recoIndex?: unknown };
    if (!message) return res.json({ success: true, previewMessage: '', previewSubject: '', hasSample: false, sampleName: null });
    // ★ 2026-11-13 C133 F2 ① — 추천 자리의 판(0부터 · 후보 수 = 대체 문장)을 강제해 본다. 정수가 아니면 표본 고객으로 고른 글(실발송과 같은 고르기).
    const recoAt = typeof recoIndex === 'number' && Number.isInteger(recoIndex) && recoIndex >= 0 ? recoIndex : undefined;
    const ch = String(channel || 'lms').toLowerCase();
    if (!['sms', 'lms', 'mms'].includes(ch)) return res.status(400).json({ success: false, error: '문자 칸만 받는 모습을 볼 수 있어요.' });
    const jid = journeyId && isUuid(String(journeyId)) ? String(journeyId) : null;
    // 본문으로 온 여정도 주인 확인(담당자 = 자기 여정만 · 남의 여정 대상 고객 이름이 표본으로 보이지 않게)
    if (jid && !(await canAccessJourney(gate, jid))) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    // 작성자(080 번호 기준) = 여정을 만든 사람 · 여정이 없으면 보는 사람(발송과 같은 기준)
    const owner = jid ? await query('SELECT created_by FROM journeys WHERE id = $1::uuid AND company_id = $2::uuid', [jid, companyId]) : null;
    const sample = await pickJourneySampleCustomer(companyId, jid);
    const r = await renderJourneySmsMessage({
      companyId,
      createdBy: owner?.rows[0]?.created_by || req.user?.userId || null,
      template: String(message),
      subject: subject ? String(subject) : '',
      channel: ch,
      isAd,
      customer: sample,
      recoIndex: recoAt,
    });
    return res.json({
      success: true,
      previewMessage: r.message,
      previewSubject: r.subject,
      sampleName: sample?.name ? String(sample.name) : null,
      hasSample: !!sample,
    });
  } catch (err: any) {
    return journeyError(res, err, 'preview-message', '받는 모습을 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// GET /api/ai/operator/journeys/:id/resume-preview — ★ 2026-12-16 C189 다시 켜기 창 안내(누르기 전 · 켜기 판정에는 쓰지 않는다 · 본판 + 함께 켜지는 옛 판 한 집합)
//   choice = 멈춘 여정이고 단발(날짜 기준 · 한 번 보내기)이 아님 · 셈 = 켜기 'ask' 와 같은 함수(resumeStats) · 기준 = DB 지금
router.get('/operator/journeys/:id/resume-preview', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const journeyId = String(req.params.id);
    const j = await query(`SELECT status, start_kind FROM journeys WHERE id = $1::uuid AND company_id = $2::uuid`, [journeyId, companyId]);
    if (j.rows.length === 0) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    // 멈춘 여정이 아니면 다시 켜기 보정이 없다(켜기 = 판정 안 함) → 셈 0
    const startKind = j.rows[0].start_kind ?? null;   // 창 문장 갈래(날짜 기준 · 한 번 보내기)
    if (String(j.rows[0].status) !== 'paused') return res.json({ success: true, startKind, choice: false, overdue: 0, staleEnd: 0, eventWait: 0, firstSendAt: null });
    const stats = await resumeStats(pool, [journeyId, ...(await pausedClosedSiblings(companyId, journeyId))], 'now');
    return res.json({ success: true, startKind, choice: !isSingleShotStartKind(startKind), ...stats });
  } catch (err: any) {
    return journeyError(res, err, 'resume preview', '보낼 때 안내를 불러오지 못했어요.');
  }
});

// POST /api/ai/operator/journeys/:id/activate — 활성화
// ★ 2026-12-16 C189 구현 1R #5 — 보낼 때(resumeTiming)는 /v2 만 읽는다. 옛 주소 · Team 다리(aiHandlers) = 몸에 무엇이 와도 now(배포본 그대로).
//   새 화면 = /v2 → 옛 서버(배포 사이 · 되돌림)엔 그 주소가 없어 404 = 「정한 시각」을 고른 켜기가 버려진 채 지금 켜지는 일 0.
const journeyActivateWith = (timingOf: (req: Request) => ResumeTiming) => async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const userId = gate.userId;
    if (!userId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });

    // ★ 2026-09-30 여정 V2 2차 — 켜기 게이트(검증 마커 · 매장번호 확인 · 최초 활성화 크레딧 확인/차감 · 1회 발송 적재)를
    //   CT(journey-activation.ts activateJourneyGuarded)로 옮겼다. [모두 켜기]와 같은 게이트를 쓴다. 응답은 옛 그대로 매핑한다.
    //   (크레딧: 최초 활성화(draft→active)만 차감 · 멱등키 journey-activate:${journeyId} 고정 · paused→active 재개는 0)
    // ★ 2026-10-20 여정 V.3 §6-4 — 하나씩 켜기에도 겹침 확인(묶음 켜기와 같은 판정 · 고른 쌍은 저장 · 다시 켤 때는 새 쌍만 묻는다).
    const journeyId = String(req.params.id);
    const requestAcks: string[] = Array.isArray((req.body as any)?.acknowledgedOverlaps) ? (req.body as any).acknowledgedOverlaps.map(String) : [];
    const unresolved = await unresolvedOverlapPairs(companyId, [journeyId], requestAcks);
    if (unresolved.length > 0) {
      return res.status(409).json({ success: false, code: 'OVERLAP_UNRESOLVED', pairs: unresolved, error: `같은 구매로 함께 시작되는 여정 ${unresolved.length}쌍을 어떻게 할지 골라 주세요.` });
    }
    // ★ 2026-12-06 Team 다리 §26-3 C-6 — 기대 지문(컨펌한 시안 판의 여정 · 화면은 안 보냄 = 종전)
    const expectedFingerprint = typeof (req.body as any)?.expectedFingerprint === 'string' ? String((req.body as any).expectedFingerprint) : undefined;
    // ★ 2026-12-16 C189 — 보낼 때(옛 주소 = now · /v2 = 몸 값 · 그 밖 값 = 400(journeyError))
    const resumeTiming = timingOf(req);
    const r = await activateJourneyGuarded(companyId, journeyId, userId, {
      confirmCallbackExclusion: !!(req.body && (req.body as any).confirmCallbackExclusion),
      ...(expectedFingerprint !== undefined ? { expectFingerprint: expectedFingerprint } : {}),
      resumeTiming,
    });
    if (r.ok) {
      await persistOverlapAcks(companyId, [journeyId], requestAcks).catch((e: any) => console.warn('[Journeys activate] 고른 겹침 저장 실패(켜기는 유지):', e?.message));
      // ★ V.3 §6-5 — 같은 계보의 멈춘 옛 판(진행 중 고객 마무리분)도 다시 켠다(사람 멈춤이 계보 전체를 멈췄다).
      //   ★ C189 — 옛 판은 본판이 실제로 쓴 값으로 · 보정 결과는 본판 + 옛 판 합(날짜는 resumeAnswer 한 번)
      const siblings = r.firstActivation ? { resumed: [], failed: [], resume: null } : await resumeLineageSiblings(companyId, journeyId, userId, r.resume?.timing ?? 'now');
      // ★ 2026-11-02 E1-2 — dispatchPending = 켜짐 · 받는 분 넣기는 회복이 이어 감(화면 안내 한 줄)
      return res.json({
        success: true, charged: r.charged, dispatchPending: r.dispatchPending === true, olderResumed: siblings.resumed.length, olderFailed: siblings.failed.length,
        resume: resumeAnswer(mergeResumeOutcomes([r.resume, siblings.resume]), siblings.failed.length),
      });
    }
    switch (r.code) {
      case 'RESUME_TIMING_REQUIRED': return res.status(409).json({ success: false, error: r.message, code: r.code, resumeChoice: r.resumeChoice });   // ★ C189 켜지 않음(되돌림) · 고를 셈
      case 'NOT_FOUND': return res.status(404).json({ success: false, error: r.message });
      case 'DB_MIGRATION_PENDING': return res.status(503).json({ success: false, error: r.message, code: 'DB_MIGRATION_PENDING' });
      case 'PRETEST_REQUIRED': return res.status(400).json({ success: false, error: r.message, code: 'PRETEST_REQUIRED' });
      case 'CALLBACK_CONFIRM_REQUIRED':
        return res.json({
          success: false,
          callbackConfirmRequired: true,
          callbackUnregisteredCount: r.callbackUnregisteredCount,
          unregisteredDetails: r.unregisteredDetails,
          message: r.message,
        });
      case 'INSUFFICIENT_CREDIT': return res.status(402).json({ success: false, error: r.message, code: 'INSUFFICIENT_CREDIT' });
      case 'CREDIT_SETTLE_FAILED': return res.status(503).json({ success: false, error: r.message, code: r.code });
      case 'DISPATCH_FAILED': return res.status(503).json({ success: false, error: r.message, code: r.code });   // ★ 2026-11-01 Codex C92 3R — 한 번 보내기 적재 실패 = 멈춤 · 다시 켜면 다시 넣는다
      case 'CHANGED': return res.status(409).json({ success: false, error: r.message, code: r.code });   // ★ 2026-12-06 §26-3 C-6 기대 지문 다름(상태 · 차감 0)
      default: return res.status(400).json({ success: false, error: r.message });
    }
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ success: false, error: '여정 저장에 필요한 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    }
    return journeyError(res, err, 'activate', '활성화 실패');
  }
};
router.post('/operator/journeys/:id/activate', aiHandlers.journeyActivate = journeyActivateWith(() => 'now'));
router.post('/operator/journeys/:id/activate/v2', journeyActivateWith((req) => parseResumeTiming((req.body as any)?.resumeTiming)));

// POST /api/ai/operator/journeys-activate-batch — ★ 2026-09-30 여정 V2 2차 [모두 켜기]
//   받는 여정 먼저 · 시작 전 최초 활성화 합계 잔액 확인 · 여정마다 단건과 같은 게이트(activateJourneyGuarded) · 카드별 결과.
//   ★ C189 구현 1R #5 — 보낼 때 = /v2 만(하나씩 켜기와 같은 까닭)
const journeysActivateBatchWith = (timingOf: (req: Request) => ResumeTiming) => async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const userId = gate.userId;
    if (!userId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const { journeyIds, confirmCallbackExclusionIds, acknowledgedOverlaps, caps: rawCaps } = req.body || {};
    // ★ 2026-11-13 C133 — 켜기 창이 보여 준 최대 인원(여정마다). 켜는 문장이 그 값을 함께 쓴다(따로 저장하는 요청 없음 · 안 보내면 최대 인원 그대로 = 종전).
    const caps = parseActivationCaps(rawCaps);
    if (!caps) return res.status(400).json({ success: false, error: '최대 인원은 1 이상의 숫자로 넣거나 비워 주세요.' });
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ids: string[] = Array.isArray(journeyIds) ? journeyIds.map(String).filter((x: string) => uuidRe.test(x)) : [];
    if (ids.length === 0) return res.status(400).json({ success: false, error: '켤 여정을 골라 주세요.' });
    if (ids.length > MAX_BATCH_ACTIVATION) return res.status(400).json({ success: false, error: `한 번에 ${MAX_BATCH_ACTIVATION}개까지 켤 수 있어요.` });
    // ★ 2026-10-23 여정 결함 0 — 묶음 켜기도 주인 확인(담당자 = 자기 여정만 · 하나씩 켜기와 같은 문)
    const mine = await accessibleJourneyIds(gate);
    if (mine && ids.some((x) => !mine.has(x))) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    const out = await activateJourneysInOrder(companyId, userId, ids, {
      confirmCallbackExclusionIds: Array.isArray(confirmCallbackExclusionIds) ? confirmCallbackExclusionIds.map(String) : [],
      acknowledgedOverlaps: Array.isArray(acknowledgedOverlaps) ? acknowledgedOverlaps.map(String) : [],
      caps,
      resumeTiming: timingOf(req),   // ★ C189 묶음 하나에 하나(옛 주소 = now)
    });
    if (!out.ok && out.code === 'OVERLAP_UNRESOLVED') return res.status(409).json({ success: false, error: out.message, code: out.code, pairs: out.pairs });   // ★ 1019 B-1009-5
    if (!out.ok) return res.status(402).json({ success: false, error: out.message, code: out.code, needed: out.needed });
    // ★ C189 — 항목 resume = 본판 + 옛 판 합 → 화면이 읽는 값(첫 문자 시각은 여기서 한 번)
    return res.json({ success: true, items: out.items.map(({ resume, ...it }) => (resume ? { ...it, resume: resumeAnswer(resume.outcome, resume.olderFailed) } : it)) });
  } catch (err: any) {
    return journeyError(res, err, 'activate-batch', '여정을 켜지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
};
router.post('/operator/journeys-activate-batch', journeysActivateBatchWith(() => 'now'));
router.post('/operator/journeys-activate-batch/v2', journeysActivateBatchWith((req) => parseResumeTiming((req.body || {}).resumeTiming)));

// PATCH /api/ai/operator/journeys/:id/steps/:stepId — step 본문 갱신 (활성화 전 회사 admin 편집)
router.patch('/operator/journeys/:id/steps/:stepId', aiHandlers.journeyStep = async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    // ★ D188 Phase 2-B-1+2 (2026-05-21): stepType + conditionJsonb + 알림톡 + MMS 영역 patch 확장.
    // ★ D218+ (2026-05-26): notifyManagerOnPretest 추가 — step별 담당자 알림 ON/OFF/default 3 상태
    const {
      messageTemplate, subject, channel, delayHours, isAd,
      stepType, conditionJsonb,
      alimtalkProfileId, alimtalkTemplateCode, alimtalkVariableMap,
      alimtalkNextType, alimtalkNextContents, alimtalkNextSubject,
      mmsImagePaths,
      notifyManagerOnPretest,
      allowActiveMessageEdit,
      delayMode, targetHourKst,
      anchorOffsetDays, confirmResend,
    } = req.body || {};
    // ★ 2026-07-27: 알림톡 전환재발송 검증은 updateJourneyStep 안에서 기존값과 병합한 최종 상태로 한다.
    //   여기서 요청값만 보고 판정하면, 제목만 ''로 보내는 요청은 검증을 건너뛰고 타입만 보내는 요청은
    //   멀쩡한 저장값이 있어도 거부된다(Codex 3R 지적). 위반은 AlimtalkFallbackError로 올라와 아래 catch가 400으로 돌린다.
    const ok = await updateJourneyStep(companyId, req.params.id, req.params.stepId, {
      allowActiveMessageEdit: allowActiveMessageEdit === true,
      messageTemplate,
      subject,
      channel,
      delayHours: delayHours != null ? Number(delayHours) : undefined,
      isAd,
      stepType,
      conditionJsonb,
      alimtalkProfileId,
      alimtalkTemplateCode,
      alimtalkVariableMap,
      alimtalkNextType,
      alimtalkNextContents,
      alimtalkNextSubject,
      mmsImagePaths,
      notifyManagerOnPretest,
      // ★ 2026-10-09 고객 관계 지도 — 편집 창의 "보내는 시각" 이 저장되도록(옛: 라우트가 버려 눌러도 안 바뀌었다).
      delayMode: delayMode !== undefined ? delayMode : undefined,
      targetHourKst: targetHourKst !== undefined && targetHourKst !== null && Number.isFinite(Number(targetHourKst)) ? Number(targetHourKst) : undefined,
      // ★ 2026-12-01 C170 A3 — 날짜축 칸 며칠 전(검증 = 일정 CT · 숫자 아님 = 400) · 다시 나감 확인
      anchorOffsetDays: anchorOffsetDays !== undefined && anchorOffsetDays !== null && anchorOffsetDays !== '' ? Number(anchorOffsetDays) : undefined,
      confirmResend,   // 해석 = 일정 CT resendConfirmKeys(열쇠 목록만 · 구현 1R #2)
    });
    if (!ok) return res.status(404).json({ success: false, error: '단계를 찾을 수 없거나 고칠 권한이 없어요.' });
    // ★ 2026-11-05 C103 F2 — 칸 저장 뒤 자동 유료 스팸 검사 0(1104 접수 2 · 검사 = 「지금 스팸 검사」 누를 때 · 켤 때 · 보내기 전)
    return res.json({ success: true });
  } catch (err: any) {
    // ★ 2026-07-27: 전환재발송 규칙 위반은 입력 오류라 400으로 돌린다(500 = 서버 결함으로 오인).
    if (err instanceof AlimtalkFallbackError) {
      return res.status(400).json({ success: false, error: err.message });
    }
    return journeyError(res, err, 'update step', 'step 수정 실패');
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ 2026-08-02 §13-1 — 저장 후 스텝 추가·삭제
//   스텝을 늘려 가며 쓰는 화면(설계서 §6-3)의 선행. 크레딧 0 — 200은 최초 활성화 1회다(§7).
//   판정·재번호는 전부 CT(journey-builder)가 소유한다. 여기서 SQL을 쓰지 않는다.
// ════════════════════════════════════════════════════════════════════

// POST /api/ai/operator/journeys/:id/steps — step 추가 (맨 뒤)
router.post('/operator/journeys/:id/steps', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const {
      stepType, delayHours, channel, messageTemplate, subject, isAd, conditionJsonb,
      alimtalkProfileId, alimtalkTemplateCode, alimtalkVariableMap,
      alimtalkNextType, alimtalkNextContents, alimtalkNextSubject,
      mmsImagePaths, delayMode, targetHourKst, anchorOffsetDays,
      notMetGoto, waitEventName, waitTimeoutHours, clientStepId,
    } = req.body || {};

    const result = await addJourneyStep(companyId, req.params.id, {
      stepType: stepType || 'message',
      delayHours: delayHours != null ? Number(delayHours) : 0,
      channel,
      messageTemplate,
      subject,
      isAd,
      conditionJsonb,
      alimtalkProfileId,
      alimtalkTemplateCode,
      alimtalkVariableMap,
      alimtalkNextType,
      alimtalkNextContents,
      alimtalkNextSubject,
      mmsImagePaths,
      delayMode,
      targetHourKst: targetHourKst != null ? Number(targetHourKst) : undefined,
      anchorOffsetDays: anchorOffsetDays != null ? Number(anchorOffsetDays) : undefined,
      notMetGoto,
      waitEventName,
      waitTimeoutHours: waitTimeoutHours != null ? Number(waitTimeoutHours) : undefined,
    }, { clientStepId: clientStepId != null ? String(clientStepId) : undefined });
    if (!result) return res.status(404).json({ success: false, error: '여정을 찾을 수 없거나 수정 권한이 없습니다.' });
    return res.json({ success: true, stepId: result.stepId, stepOrder: result.stepOrder, existed: result.existed === true });
  } catch (err: any) {
    return journeyError(res, err, 'add step', 'step 추가 실패');
  }
});

// ★ 2026-10-20 여정 V.3 §18 — 기존 여정 뒤에 붙이기 · 붙기 전 점검 · 떼기(점검 = journey-attach judgeAttach 한 함수).
const parseOutcome = (v: unknown): AfterOutcome => (AFTER_OUTCOMES.includes(String(v) as AfterOutcome) ? (String(v) as AfterOutcome) : 'any');

// GET /api/ai/operator/journeys/:id/attach-candidates?outcome= — 이 여정(앞) 뒤에 붙일 수 있는 여정 · 결과별 가능 여부
router.get('/operator/journeys/:id/attach-candidates', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const out = await attachCandidates(companyId, String(req.params.id), parseOutcome(req.query.outcome));
    if (!out) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    const mine = await accessibleJourneyIds(gate);   // 담당자 = 자기 여정만 후보(판정은 회사 전체 고리 · 계보로 그대로)
    return res.json({ success: true, ...out, candidates: mine ? out.candidates.filter((c) => mine.has(c.id)) : out.candidates });
  } catch (err: any) {
    return journeyError(res, err, 'attach-candidates', '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// POST /api/ai/operator/journeys/:id/attach { afterJourneyId, outcome } — 이 여정(뒤)을 앞 여정 뒤에 붙인다(잠금 안 다시 점검)
router.post('/operator/journeys/:id/attach', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const afterId = String(req.body?.afterJourneyId || '');
    if (!isUuid(afterId)) return res.status(400).json({ success: false, error: '앞 여정을 골라 주세요.' });
    if (!(await canAccessJourney(gate, afterId))) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    const outcome = String(req.body?.outcome || '') as AfterOutcome;
    if (!AFTER_OUTCOMES.includes(outcome)) return res.status(400).json({ success: false, error: '어떤 고객을 넘길지 골라 주세요.' });
    const out = await attachJourney(companyId, String(req.params.id), afterId, outcome);
    return res.json({ success: true, warns: out.warns });
  } catch (err: any) {
    return journeyError(res, err, 'attach', '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// POST /api/ai/operator/journeys/:id/detach — 앞 여정에서 떼고 붙이기 전 시작으로 되돌린다
router.post('/operator/journeys/:id/detach', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res, { plan: false });
    if (!gate) return;
    const { companyId } = gate;
    const out = await detachJourney(companyId, String(req.params.id));
    return res.json({ success: true, triggerEvent: out.triggerEvent });
  } catch (err: any) {
    return journeyError(res, err, 'detach', '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// POST /api/ai/operator/journeys/:id/copy-facts — 「혜택 넣기 · 링크 넣기」 한 번에 그 여정 모든 문자 칸을 채운다
//   ★ 2026-11-01 여정 재발 방지 설계 B1-2 · B1-3 — 사람 값 원장(journeys.copy_facts · by=fill) + 칸 자리표시 → 값(한 트랜잭션 · 칸 갱신 길 그대로).
//   칸이 없으면(DDL-A 전) 503 DB_MIGRATION_PENDING(journeyError) · 못 고치는 상태 = 409(칸 관문과 같은 판정).
router.post('/operator/journeys/:id/copy-facts', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const { benefit, url } = req.body || {};
    const out = await fillJourneyCopyFacts(companyId, String(req.params.id), {
      ...(typeof benefit === 'string' && benefit.trim() ? { benefit } : {}),
      ...(typeof url === 'string' && url.trim() ? { url } : {}),
    });
    if (!out) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    // ★ 2026-11-05 C103 F2 — 혜택 · 링크 넣기 뒤 자동 유료 스팸 검사 0(검사 = 「지금 스팸 검사」 · 켤 때 · 보내기 전)
    return res.json({ success: true, steps: out.steps, variantsLeft: out.variantsLeft });   // ★ C104 G2 켜진 여정 = 채우지 않은 A/B 판 수
  } catch (err: any) {
    return journeyError(res, err, 'copy-facts', '넣지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// GET /api/ai/operator/journeys/:id/check — ★ 2026-11-01 배포 2 C5 점검 응답(켜기와 같은 판정을 칸별로 · 차감 0 · 검사 등록 0)
router.get('/operator/journeys/:id/check', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    if (!gate.userId) return res.status(403).json({ success: false, error: '회사/사용자 권한이 필요합니다.' });
    if (!(await canAccessJourney(gate, String(req.params.id)))) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    const check = await checkJourney(gate.companyId, String(req.params.id), gate.userId);
    return res.json({ success: true, ...check });
  } catch (err: any) {
    return journeyError(res, err, 'check', '점검 결과를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
});

// DELETE /api/ai/operator/journeys/:id/steps/:stepId — step 삭제 + 재번호
// ★ 2026-11-02 설계서 3-9 · 3-0 CT-J12 — 검사를 통과한 수정안 보기 · [이 글로 바꾸기](원문은 사람이 누를 때만 · 상황판 [이 글로 보내기]가 이 화면으로 온다)
router.get('/operator/journeys/:id/steps/:stepId/candidate', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    return res.json({ success: true, candidate: await readPassedCandidateForStep(gate.companyId, req.params.id, req.params.stepId) });
  } catch (err: any) {
    return journeyError(res, err, 'read candidate', '수정안을 읽지 못했어요');
  }
});
router.post('/operator/journeys/:id/steps/:stepId/apply-candidate', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const snapshotId = String(req.body?.snapshotId || '');
    if (!isUuid(snapshotId)) return res.status(400).json({ success: false, error: '화면을 새로 연 뒤 다시 눌러 주세요.', code: 'CANDIDATE_REQUIRED' });
    const r = await applyPassedCandidate(gate.companyId, req.params.id, req.params.stepId, snapshotId);
    if (r !== 'applied') return res.status(409).json({ success: false, error: '그사이 문안이 바뀌어 이 수정안은 쓸 수 없어요. 화면을 새로 열어 주세요.', code: 'CANDIDATE_STALE' });
    return res.json({ success: true });
  } catch (err: any) {
    return journeyError(res, err, 'apply candidate', '수정안으로 바꾸지 못했어요');
  }
});

router.delete('/operator/journeys/:id/steps/:stepId', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res, { plan: false });
    if (!gate) return;
    const { companyId } = gate;
    const result = await deleteJourneyStep(companyId, req.params.id, req.params.stepId);
    if (!result) return res.status(404).json({ success: false, error: '단계를 찾을 수 없거나 고칠 권한이 없어요.' });
    return res.json({ success: true, deletedOrder: result.deletedOrder, renumbered: result.renumbered });
  } catch (err: any) {
    // 게이트(마지막 스텝·발송 이력·진행 중 고객)는 상태 문제라 409 — 사유가 화면에 그대로 나간다.
    return journeyError(res, err, 'delete step', 'step 삭제 실패');
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D188 Phase 2-B-3 (2026-05-21): journey_step_variants A/B + Bandit endpoint
// ════════════════════════════════════════════════════════════════════

// GET /api/ai/operator/journeys/:journeyId/steps/:stepId/variants — variants 조회
router.get('/operator/journeys/:journeyId/steps/:stepId/variants', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    // ⛔ 2026-08-02 — 여정만 회사로 검증하고 stepId는 안 보던 구멍(쓰기와 같은 부류의 읽기 판).
    //   URL의 journeyId가 내 것이어도 stepId가 남의 것이면 **다른 회사 변이 본문이 읽힌다.**
    //   대상 자원 자체를 소유 사슬(step → journey → company)로 확인한다.
    const j = await query(
      `SELECT 1 FROM journey_steps s
         INNER JOIN journeys j ON j.id = s.journey_id
        WHERE s.id = $1::uuid AND j.id = $2::uuid AND j.company_id = $3::uuid`,
      [req.params.stepId, req.params.journeyId, companyId]
    );
    if (j.rows.length === 0) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    const variants = await listJourneyStepVariants(req.params.stepId);
    // ★ D210+ Phase 3 (2026-05-23 Harold 명시): winner 자동 선언 매트릭스 응답 통합 (회사 admin 안내 영역만 — 자동 적용 X)
    const winnerDeclaration = declareVariantWinner(variants);
    // ★ D211+ Phase 1 (2026-05-23 Harold 명시): Beta-Bernoulli 95% 신뢰 구간 응답 통합 — 회사 admin 입장 winner 자동 선언 신뢰 본질
    const variantsCI = computeVariantsCI(variants);
    return res.json({ success: true, variants, winnerDeclaration, variantsCI });
  } catch (err: any) {
    return journeyError(res, err, 'variants list', 'variants 조회 실패');
  }
});

// POST /api/ai/operator/journeys/:journeyId/steps/:stepId/variants — variant 신규/UPSERT
router.post('/operator/journeys/:journeyId/steps/:stepId/variants', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    // 회사 격리 + 활성 여정 차단 (active 시 variant 신규 X)
    const j = await query(`SELECT status FROM journeys WHERE id = $1::uuid AND company_id = $2::uuid`, [req.params.journeyId, companyId]);
    if (j.rows.length === 0) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    // ★ 2026-11-02 설계서 3-9 — 켜진 여정 = 그 칸이 지금 보류일 때만(판정 = createJourneyStepVariant 잠금 안 · 아니면 409)
    const { variantId, messageTemplate, subject, channel, alimtalkTemplateCode, alimtalkVariableMap, trafficWeight } = req.body || {};
    if (!variantId || typeof variantId !== 'string' || !variantId.trim()) {
      return res.status(400).json({ success: false, error: '문안 이름(A · B · C)을 골라 주세요.' });
    }
    const id = await createJourneyStepVariant({
      companyId,
      journeyId: req.params.journeyId,
      stepId: req.params.stepId,
      variantId: variantId.trim(),
      messageTemplate,
      subject,
      channel,
      alimtalkTemplateCode,
      alimtalkVariableMap,
      trafficWeight: trafficWeight != null ? Number(trafficWeight) : undefined,
    });
    return res.json({ success: true, id });
  } catch (err: any) {
    return journeyError(res, err, 'variants create', 'variant 신규 실패');
  }
});

// DELETE /api/ai/operator/journeys/variants/:variantId — variant 삭제
router.delete('/operator/journeys/variants/:variantId', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res, { plan: false });
    if (!gate) return;
    const { companyId } = gate;
    // 회사 격리 — variant → step → journey 추적
    const own = await query(
      `SELECT 1 FROM journey_step_variants v
       JOIN journey_steps s ON v.step_id = s.id
       JOIN journeys j ON s.journey_id = j.id
       WHERE v.id = $1::uuid AND j.company_id = $2::uuid`,
      [req.params.variantId, companyId]
    );
    if (own.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'A/B 문안을 찾을 수 없어요. 화면을 새로 열어 주세요.' });
    }
    // ★ 2026-11-02 설계서 3-9 — 켜진 여정 = 그 칸이 지금 보류일 때만(판정 = deleteJourneyStepVariant 잠금 안 · 아니면 409)
    const ok = await deleteJourneyStepVariant(req.params.variantId);
    return res.json({ success: ok });
  } catch (err: any) {
    return journeyError(res, err, 'variants delete', 'variant 삭제 실패');
  }
});

// ★ 2026-07-11 여정 [타겟확인] — 발송 추출과 동일 함수로 "지금 조건 매칭 표본" LIMIT 100 명단.
//   (0710 자동마케팅 [타겟확인]과 동일 계약: 1회 로드 → 클라 페이징, 시점 정직 라벨.)
//   기존 검증 컬럼만 사용(journeys.trigger_event/trigger_filters/start_kind · customers 표시 필드) — 신규 컬럼 0.
router.post('/operator/journeys/:id/target-recipients', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;

    const jr = await query(
      `SELECT name, trigger_event, trigger_filters, start_kind FROM journeys WHERE id = $1::uuid AND company_id = $2::uuid`,
      [req.params.id, companyId]
    );
    if (jr.rows.length === 0) return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' });
    const journeyRow = jr.rows[0];
    const triggerEvent = String(journeyRow.trigger_event || '');
    const triggerFilters = journeyRow.trigger_filters || {};
    const startKind = normalizeStartKind(journeyRow.start_kind);
    // ★ 2026-09-27 한줄로 V2 S5-04 — [타겟확인]도 발송과 같은 범위(여정 작성자)
    // ★ 2026-11-05 C104 G5 — 입력 = 진입 입력 CT(실제 진입과 같은 범위 · 동의 · 재진입 · 계보)
    const entry = await journeyEntryInputs(companyId, req.params.id);
    const targetScopeSql = entry.scopeSql;
    const targetConsent = entry.consent;   // ★ 2026-10-02 수신동의 읽기 = CT(발송과 같은 조각)

    // 추출 — 발송과 동일 함수(자동완화 X). date_anchor는 앵커 대상 함수, 그 외는 트리거 추출.
    let ids: string[] = [];
    let displayTotal = 0;
    let capped = false;
    if (startKind === 'date_anchor') {
      ids = await selectAnchorAudienceIds(companyId, triggerFilters, 100, targetScopeSql, targetConsent);
      // ★ 2026-11-02 §16 G2 — 전원 수 = 넣기와 같은 대상 SQL 한 벌(옛: 1만 + 1 목록으로 세어 넘으면 「1만+」)
      displayTotal = await countAnchorAudience(companyId, triggerFilters, targetScopeSql, targetConsent);
      capped = false;
    } else {
      ids = await selectJourneyTargetCustomerIds(companyId, triggerEvent, triggerFilters, 100, req.params.id, entry.reentry, targetScopeSql, targetConsent);
      const cnt = await countJourneyTargetCustomers(companyId, triggerEvent, triggerFilters, req.params.id, targetScopeSql, targetConsent, entry.reentry);
      displayTotal = cnt.total;
      capped = cnt.capped;
    }

    let recipients: any[] = [];
    if (ids.length > 0) {
      const rowsRes = await query(
        `SELECT name, phone, grade, gender, region, age, points, recent_purchase_date::text AS recent_purchase_date
           FROM customers
          WHERE company_id = $1::uuid AND id = ANY($2::uuid[])
          ORDER BY array_position($2::uuid[], id)`,
        [companyId, ids]
      );
      recipients = rowsRes.rows.map((r: any) => ({
        name: r.name || null,
        phone: r.phone || null,
        grade: r.grade || null,
        gender: r.gender || null,
        region: r.region || null,
        age: r.age != null ? Number(r.age) : null,
        points: r.points != null ? Number(r.points).toLocaleString() : null,
        // ★ 2026-10-31 R16 — date 칸 = 글자 그대로(옛: new Date(..).toLocaleDateString = 서버 시간대에 기대는 꼴)
        recent_purchase: r.recent_purchase_date || null,
      }));
    }

    return res.json({
      success: true,
      recipients,
      displayTotal,
      capped,
      criteria: describeJourneyTrigger(triggerEvent, triggerFilters),
      journeyName: journeyRow.name || null,
      basisLabel: '발송 추출과 동일 함수 실측. 실제 진입·발송은 트리거 발생/스케줄 시점 기준',
      conditionColumns: [
        { key: 'points', label: '포인트' },
        { key: 'recent_purchase', label: '최근구매일' },
      ],
    });
  } catch (err: any) {
    return journeyError(res, err, 'target-recipients', '발송 대상 조회 실패');
  }
});

// PATCH /api/ai/operator/journeys/:id/options — 여정별 운영 옵션 · 시작 조건 편집 (Phase 9 · ★2026-10-20 여정 V.3 설계서 §4 · §7)
//   부분 갱신: req.body에 있는 키만 UPDATE(미전달 옵션을 기본값으로 덮어쓰지 않음).
//   값은 normalizeJourneyOptions로 안전 범위 클램프. 컬럼명은 코드 고정(주입 무관, 전부 information_schema 확인).
//   ★ V.3 — 켜진 여정도 시작 조건 · 한도 · 재진입 · 홀드아웃 · 예산 · 개인 발송 시각 · 목표 종료 켜기는 그 자리에서(다음 진입 · 다음 칸부터).
//     목표 끄기 · 목표 종류 · 회신번호 · 회신 모드 = 새 모양(409 JOURNEY_NEEDS_NEW_SHAPE) · 판정 = journeyOptionEditVerdict 한 곳.
//     켜진 여정 저장은 켜기 관문과 같은 검사(validateJourneyEntryConfig)를 잠금 안에서 본다 · dryRun = 같은 검사 · 같은 셈 · 저장 안 함.
router.patch('/operator/journeys/:id/options', async (req: Request, res: Response) => {
  let client: any = null;
  let began = false;
  const rollback = async () => { if (client && began) { began = false; await client.query('ROLLBACK').catch(() => {}); } };
  try {
    // ★ 2026-10-24 R2 — 자동 재진입 끄기만 담은 요청은 만료 뒤에도 연다(나머지 옵션 = 요금제 문 · Codex 1024 2R)
    const gate = await journeyGate(req, res, { plan: !journeyOptionsOffOnly(req.body) });
    if (!gate) return;
    const { companyId } = gate;
    const body = req.body || {};
    const dryRun = body.dryRun === true;
    const journeyId = String(req.params.id);

    client = await pool.connect();
    await client.query('BEGIN');
    began = true;
    // ★ 2026-10-23 여정 결함 0 — 계보 잠금을 먼저(진입 감시 · 붙이기 · 떼기와 같은 줄 · 아래 세대 올림이 감시의 옛 조건 넣기와 엇갈리지 않게)
    await lockLineage(client, journeyId);
    // 잠근 상태로 읽고 판정한다(옛: 트랜잭션 밖에서 읽고 status 만 쓰기 조건 · 켜진 여정 그 자리 수정이 생겨 병합 결과를 검사해야 한다)
    const curRes = await client.query(
      `SELECT status, start_kind, trigger_filters, trigger_event, allow_reentry, reentry_cooldown_days, auto_reentry_enabled, threshold_recipients_per_step
         FROM journeys WHERE id = $1::uuid AND company_id = $2::uuid FOR UPDATE`,
      [journeyId, companyId],
    );
    if (curRes.rows.length === 0) { await rollback(); return res.status(404).json({ success: false, error: '여정을 찾을 수 없습니다.' }); }
    const cur = curRes.rows[0];
    const status = String(cur.status || '');
    // ★ 2026-09-30 여정 V2 3차 — "같은 상품 재구매" 목표는 상품 재구매 여정에서만 뜻이 있다(다른 여정은 상품이 없어 영영 안 끝난다).
    if (body.goalKind === 'product' && cur.trigger_event !== PRODUCT_TRIGGER_EVENT) {
      await rollback();
      return res.status(400).json({ success: false, error: '같은 상품 재구매 목표는 상품 재구매 여정에서만 쓸 수 있어요.' });
    }
    const verdict = journeyOptionEditVerdict(status, body);
    if (!verdict.ok) {
      await rollback();
      return res.status(verdict.code === 'JOURNEY_NEEDS_NEW_SHAPE' ? 409 : 400).json({ success: false, error: verdict.message, code: verdict.code });
    }
    // ★ 2026-12-01 C170 A — 일정 키(기준일 · 시각 · 반복 · 단발 예약) = 값 검증 + 고치기 판정(잠금 안 · 거절 = journeyError 가 400 · 409 · dryRun 도 같은 판정)
    const scheduleSets = await scheduleOptionEditInLock((t: string, p?: any[]) => client.query(t, p), journeyId, body);

    // 고객 조건 · 묶는 방식 — 원문 그대로 검사한다(모양이 틀린 값을 빈 조건으로 접으면 전 고객이 된다).
    const curFilters: Record<string, any> = cur.trigger_filters || {};
    if ('customer_conditions' in body || 'logic' in body) {
      const issues = findCustomerConditionIssues(
        'customer_conditions' in body ? body.customer_conditions : curFilters.customer_conditions,
        'logic' in body ? body.logic : curFilters.logic,
      );
      if (issues.length > 0) {
        await rollback();
        return res.status(400).json({ success: false, error: describeCustomerConditionIssue(issues[0]), code: 'CUSTOMER_CONDITION_INVALID' });
      }
    }
    const norm = normalizeJourneyOptions(body);
    const mergedFilters: Record<string, any> = { ...curFilters, ...norm.triggerFilters };
    // 고른 고객에게(상시)는 조건 0개 = 전체 고객 → 명시 신호(all_customers)가 있을 때만(D100 · 빈 조건 = 전체가 아니다).
    // ★ Codex 적대 A4 — 조건만이 아니라 「전체 고객」 해제 요청도 같은 병합 결과로 본다(조건 0개에서 all_customers 만 끄면 통과하던 틈).
    if (('customer_conditions' in body || 'all_customers' in body) && cur.trigger_event === 'custom'
      && (!Array.isArray(mergedFilters.customer_conditions) || mergedFilters.customer_conditions.length === 0) && mergedFilters.all_customers !== true) {
      await rollback();
      return res.status(400).json({ success: false, error: '조건이 없으면 전체 고객에게 보내요. 전체 고객으로 보내려면 「전체 고객」을 골라 주세요.', code: 'ALL_CUSTOMERS_REQUIRED' });
    }
    const reentryTouched = ('allowReentry' in body && norm.options.allowReentry === true) || 'reentryCooldownDays' in body
      || ('autoReentryEnabled' in body && norm.options.autoReentryEnabled === true);
    const reentryOff = 'allowReentry' in body && norm.options.allowReentry === false;
    const merged = {
      trigger_event: String(cur.trigger_event || ''),
      allow_reentry: 'allowReentry' in body ? norm.options.allowReentry : cur.allow_reentry === true,
      reentry_cooldown_days: 'reentryCooldownDays' in body ? norm.options.reentryCooldownDays : cur.reentry_cooldown_days,
      trigger_filters: mergedFilters,
      threshold_recipients_per_step: 'thresholdRecipients' in body ? norm.options.thresholdRecipients : cur.threshold_recipients_per_step,
      // ★ 2026-11-10 C123(뿌리 R87) — 자동으로 다시 받기 병합값 · 최솟값 검사는 이번 요청이 재진입 값을 정할 때만(끄기 · 무관 옵션 저장은 저장된 미달 값으로 막지 않는다 · Codex 설계 1R #3)
      auto_reentry_enabled: reentryOff ? false : ('autoReentryEnabled' in body ? norm.options.autoReentryEnabled : cur.auto_reentry_enabled === true),
      reentry_touched: reentryTouched,
    };
    // 켜진 여정은 다음 켜기가 없다 → 켜기 관문과 같은 검사를 저장 때 본다(상한 비우기 · 쿨다운 · 조건 · 포인트 기준).
    if (status === 'active') {
      const issue = validateJourneyEntryConfig(merged);
      if (issue) { await rollback(); return res.status(400).json({ success: false, error: issue, code: 'ENTRY_CONFIG_INVALID' }); }
    }

    // 지금 맞는 인원 — 실발송과 같은 추출 함수(selectJourneyTargetCustomerIds). 시작 조건을 건드렸거나 dryRun 일 때.
    const touchesEntry = Object.keys(body).some((k) => JOURNEY_ENTRY_KEYS.has(k));
    let matched: number | null = null;
    let grace: { total: number; graceHeld: number; graceDays: number } | null = null;
    const cap = merged.threshold_recipients_per_step;
    if (dryRun || (status === 'active' && touchesEntry)) {
      // ★ 2026-11-02 §16 G2 — 상한이 있으면 상한 + 1 까지(넘음 판정) · 없으면 전원 수(옛: 10만에서 잘린 수를 보였다) · 같은 대상 SQL 한 벌
      // ★ 2026-11-05 C104 G5 — 입력 = 진입 입력 CT + 저장 전 재진입 값(옛: 계보 없이 세서 실제 진입과 달랐다) · G6 유예로 빠진 수 = 같은 SQL
      const entry = await journeyEntryInputs(companyId, journeyId, { allowReentry: merged.allow_reentry === true, cooldownDays: Number(merged.reentry_cooldown_days || 0) });
      grace = (dryRun || cap == null) ? await countJourneyTargetsWithGrace(companyId, merged.trigger_event, mergedFilters, journeyId, entry) : null;
      matched = cap != null
        ? (await selectJourneyTargetCustomerIds(
          companyId, merged.trigger_event, mergedFilters, Number(cap) + 1, journeyId, entry.reentry, entry.scopeSql, entry.consent,
        )).length
        : grace!.total;
      // 켜진 상시 · 휴면 여정에서 넓힌 결과가 상한을 넘으면 저장하지 않는다(다음 회차에 여정 전체가 자동 멈춘다 · 진입 감시 대량 차단).
      //   하루 몫(backfill_per_day)이 있으면 나눠 받으므로 막지 않는다.
      if (!dryRun && status === 'active' && STANDING_COUNT_TRIGGERS.has(merged.trigger_event) && cap != null && matched > Number(cap)
        && !(Number(mergedFilters.backfill_per_day) > 0)) {
        await rollback();
        return res.status(400).json({
          success: false,
          code: 'ENTRY_OVER_CAP',
          matched,
          cap: Number(cap),
          error: `지금 조건에 맞는 고객이 한 번에 보낼 최대 인원(${Number(cap).toLocaleString()}명)보다 많아요. 최대 인원을 늘리거나 조건을 좁혀 주세요.`,
        });
      }
    }
    if (dryRun) {
      await rollback();
      return res.json({ success: true, dryRun: true, matched, cap: cap != null ? Number(cap) : null, approximate: !STANDING_COUNT_TRIGGERS.has(merged.trigger_event),
        graceHeld: grace?.graceHeld ?? 0, graceDays: grace?.graceDays ?? 0 });
    }

    // 켜진 여정에서 겹침 해소 옵션을 끄면 같은 구매에 두 통이 다시 생길 수 있다 → 켜기와 같은 겹침 판정 · 고른 쌍만 통과(고른 쌍은 저장).
    if (verdict.overlapCheck) {
      const map = await buildLifecycleMap(companyId);
      const fr = await query(`SELECT id, trigger_filters FROM journeys WHERE company_id = $1::uuid AND archived_at IS NULL`, [companyId]);
      const filtersById = new Map<string, Record<string, any>>(fr.rows.map((r: any) => [String(r.id), (r.trigger_filters || {}) as Record<string, any>]));
      filtersById.set(journeyId, mergedFilters);
      const marketing = map.journeys.filter((j) => j.band === 'flow' || j.band === 'moment').map((j) => ({ id: j.id, triggerEvent: j.triggerEvent }));
      const ack = new Set<string>([
        ...(Array.isArray(mergedFilters.overlap_ack) ? mergedFilters.overlap_ack.map(String) : []),
        ...(Array.isArray(body.acknowledgedOverlaps) ? body.acknowledgedOverlaps.map(String) : []),
      ]);
      const pairs = computeOverlapPairs(marketing, filtersById)
        .filter((p) => p.a === journeyId || p.b === journeyId)
        .map((p) => [p.a, p.b].sort().join('|'))
        .filter((k) => !ack.has(k));
      if (pairs.length > 0) {
        await rollback();
        return res.status(409).json({ success: false, code: 'OVERLAP_UNRESOLVED', pairs, error: `같은 구매로 함께 시작되는 여정 ${pairs.length}쌍을 어떻게 할지 골라 주세요.` });
      }
      if (Array.isArray(body.acknowledgedOverlaps) && body.acknowledgedOverlaps.length > 0) {
        norm.triggerFilters.overlap_ack = [...ack].slice(0, 50);
      }
    }

    const params: any[] = [journeyId, companyId];
    const sets: string[] = [];
    const add = (col: string, val: any) => { params.push(val); sets.push(`${col} = $${params.length}`); };

    // trigger_filters는 기존 jsonb에 병합(customer_conditions/logic 등 보존, 정규화된 키만 덮어씀).
    // ⛔ 2026-08-02 Codex 5R — **DB 안에서 병합**하고, 필터 키가 온 요청에서만 건드린다.
    //   옛 코드는 트랜잭션 밖에서 읽은 JSON을 통째로 다시 썼다. 상한만 저장하는 요청과 다른 탭의
    //   휴면일수·포인트 임계 편집이 겹치면 둘 다 같은 옛 JSON을 읽고 **나중 요청이 앞 요청의 필터를 되돌린다**
    //   (그 뒤 모달이 되돌아간 필터로 재검증·활성화해 의도보다 넓은 고객군에 나간다). ★V.3 — 행 잠금 안이라 검사한 병합 결과가 곧 저장값이다.
    // ★ 2026-10-23 여정 결함 0(B-1020-3) — 켜진 여정의 시작 조건을 그 자리에서 바꾸면 시작 설정 세대를 올린다(같은 병합 한 번).
    //   감시가 옛 조건으로 뽑은 후보 · 커서 전진은 세대가 달라 쓰이지 않는다(붙이기 · 떼기와 같은 장치 · startSameSql).
    if (status === 'active' && touchesEntry) norm.triggerFilters = { ...(norm.triggerFilters || {}), start_gen: startGenOf(curFilters) + 1 };
    if (Object.keys(norm.triggerFilters || {}).length > 0) {
      params.push(JSON.stringify(norm.triggerFilters));
      sets.push(`trigger_filters = COALESCE(trigger_filters, '{}'::jsonb) || $${params.length}::jsonb`);
    }

    // 옵션 컬럼 — body에 실제로 온 키만(부분 갱신 안전).
    if ('thresholdRecipients' in body) add('threshold_recipients_per_step', norm.options.thresholdRecipients);
    if ('thresholdCost' in body) add('threshold_cost_per_step', norm.options.thresholdCost);
    if ('thresholdRiskLevel' in body) add('threshold_risk_level', norm.options.thresholdRiskLevel);
    if ('budgetMonthly' in body) add('budget_monthly', norm.options.budgetMonthly);
    if ('allowReentry' in body) add('allow_reentry', norm.options.allowReentry);
    if ('reentryCooldownDays' in body) add('reentry_cooldown_days', norm.options.reentryCooldownDays);
    // ★ 2026-11-10 C123 — 재진입을 끄면 자동으로 다시 받기도 같이 끈다(화면이 숨기는 스위치가 켜진 채 남지 않게 · 워커 조건과 두 겹 · 같은 칸을 두 번 쓰지 않는다)
    if (reentryOff) add('auto_reentry_enabled', false);
    else if ('autoReentryEnabled' in body) add('auto_reentry_enabled', norm.options.autoReentryEnabled);
    // ★ 2026-11-05 C103 F3 · SC-1 — 회신번호 = 회사 등록 번호만(판정 = journey-callback 한 곳 · 옛: 아무 번호나 받았다) · 빈 값 = 지우지 않음(옛 규칙)
    if ('callbackNumber' in body && norm.options.callbackNumber) add('callback_number', await assertJourneyCallbackRegistered(companyId, norm.options.callbackNumber));
    if ('callbackMode' in body) add('callback_mode', norm.options.callbackMode);
    if ('goalExitEnabled' in body) add('goal_exit_enabled', norm.options.goalExitEnabled);  // 실측 컬럼(2026-07-10 DDL 실행 확인)
    // ★ 2026-07-11 신규 컬럼(goal_kind·holdout_pct·personal_send_time) — DDL 실행 전이면 UPDATE가 42703 → catch의 DB_MIGRATION_PENDING 503 (기존 가드)
    if ('goalKind' in body) add('goal_kind', norm.options.goalKind);
    if ('holdoutPct' in body) add('holdout_pct', norm.options.holdoutPct);
    if ('personalSendTime' in body) add('personal_send_time', norm.options.personalSendTime);
    // ★ V.3 D2 — 새 고객 받는 마지막 날(칸 = DDL 뒤 · 없으면 UPDATE 가 42703 → 아래 catch 의 DB_MIGRATION_PENDING 503).
    if ('entryEndsOn' in body) add('entry_ends_on', norm.options.entryEndsOn);
    for (const [col, val] of scheduleSets) add(col, val);

    // ⛔ 2026-08-02 Codex 3R — **검증 입력을 바꾸는 옵션 변경은 사전검사 통과를 무효로 만든다.**
    //   ★ V.3 §4-4 — 「건드린 키가 전부 유지 목록(시작 조건 · 한도 · 재진입 · 대조군 · 예산 · 목표)」일 때만 표식을 지킨다(새 키 = 기본 비움 · 회신번호 = 비움).
    if (!verdict.keepMarker) sets.push('last_pretest_passed_at = NULL');
    sets.push('updated_at = NOW()');

    if (sets.length === 1) { await rollback(); return res.json({ success: true, matched }); }
    params.push(status);
    const r = await client.query(
      `UPDATE journeys SET ${sets.join(', ')}
        WHERE id = $1::uuid AND company_id = $2::uuid AND status = $${params.length}
        RETURNING id`,
      params
    );
    if (r.rows.length === 0) {
      await rollback();
      return res.status(409).json({ success: false, error: '여정 상태가 방금 바뀌었습니다. 새로고침 후 다시 시도해 주세요.', code: 'JOURNEY_STATE_CHANGED' });
    }
    await client.query('COMMIT');
    began = false;
    // ★ 2026-12-01 C170 A9 — 켜진 날짜축 여정 = 저장 뒤 그 여정을 바로 한 번 판정(그날 마지막 판정이 늘 마지막 고치기 뒤 · 기다리지 않음 · 실패 = 로그)
    if (status === 'active' && String(cur.start_kind || '') === 'date_anchor') runAnchorJourneyNow(journeyId);
    return res.json({ success: true, matched });
  } catch (err: any) {
    await rollback();
    return journeyError(res, err, 'update options', '여정 옵션 수정 실패');
  } finally {
    client?.release?.();
  }
});

// GET /api/ai/operator/journeys-data-capability — 이 회사가 지금 만들 수 있는 여정 (2026-08-01, 설계서 §2-3)
//   우리는 정답표를 갖지 않는다. 고객사가 준 데이터로 판정하고, 못 만드는 트리거는 숨기지 않고 사유와 함께 잠근다.
//   지금은 만들어지고 켜지고 0건으로 도는데, 고객사는 켜 뒀다고 믿고 우리는 아무것도 안 보낸다 — 그게 제일 나쁘다.
router.get('/operator/journeys-data-capability', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const list = resolveTriggerAvailability(await getCompanyJourneyFacts(companyId));
    // ★ 2026-08-02 §13-5 — 매장 구매 정책을 화면이 말하려면 어느 문이 진실인지와 마지막 도착 시각이 필요하다.
    //   조회가 실패해도 가능 여부 판정까지 막지 않는다(문구가 빠질 뿐이다).
    const purchaseDoor = await getPurchaseDoorStatus(companyId).catch(() => null);
    // ★ 2026-12-29 C221 — 배송 시작 알림톡에 넣을 수 있는 값(못 읽으면 null = 화면은 지금 목록 그대로)
    const shippedKeys = await shippedEventKeys(companyId).catch(() => null);
    // ★ 2026-09-30 여정 V2 4차 — 끝 칸 쓰기 스위치(JOURNEY_END_CHIP_ENABLED · 운영 한 주기 뒤 켠다). 화면은 켜졌을 때만 끝 칸 · 갈림 만들기를 보인다.
    return res.json({ success: true, triggers: toAvailabilityMap(list), anyAvailable: hasAnyAvailableTrigger(list), purchaseDoor, shippedKeys, features: { endChip: isEndChipEnabled() } });
  } catch (err: any) {
    return journeyError(res, err, 'data capability', '여정 가능 여부 조회 실패');
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ 2026-08-02 등급 서열 — 회사가 한 번 확인하는 설정. 확인 전에는 등급 트리거가 잠긴다.
//   ⛔ 값 목록은 그 회사 고객 데이터에서 뽑는다. 우리가 등급 사전을 갖지 않는다.
// ════════════════════════════════════════════════════════════════════

// GET /api/ai/operator/grade-ranks — 이 회사 등급 값 + 저장된 순서
router.get('/operator/grade-ranks', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const values = await listCompanyGradeValues(companyId);
    // configured = 저장한 적이 있는가 / confirmed = 상승 판정이 가능한가.
    // ⛔ 둘은 다르다 — "전부 순서 없음"으로 저장한 회사는 configured이지만 confirmed는 아니다.
    //   화면이 이 둘을 구분하지 못하면 저장한 상태를 못 복원하고 매번 초안으로 되돌아간다.
    const [configured, confirmed] = await Promise.all([
      hasGradeOrderConfig(companyId),
      hasUsableGradeOrder(companyId),
    ]);
    return res.json({ success: true, values, configured, confirmed });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: 운영자에게 customer_grade_ranks 생성 요청', code: 'DB_MIGRATION_PENDING' });
    }
    return journeyError(res, err, 'get', '등급 순서 조회 실패');
  }
});

// PUT /api/ai/operator/grade-ranks — 순서 저장(사람이 확인한 것만 믿는다)
router.put('/operator/grade-ranks', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const userId = gate.userId;
    const rows = Array.isArray(req.body?.ranks) ? req.body.ranks : null;
    if (!rows) return res.status(400).json({ success: false, error: '등급 순서를 보내주세요.' });

    // ⛔ 그 회사에 실제로 있는 값만 저장한다 — 없는 값을 넣으면 판정 표가 데이터와 어긋난다.
    const actual = new Set((await listCompanyGradeValues(companyId)).map((v) => v.gradeValue));
    const filtered = rows
      .map((x: any) => ({
        gradeValue: String(x?.gradeValue || '').trim(),
        rankOrder: x?.rankOrder == null ? null : Number(x.rankOrder),
      }))
      .filter((x: any) => actual.has(x.gradeValue));

    const { saved } = await saveGradeRanks(companyId, userId || null, filtered);
    return res.json({ success: true, saved, confirmed: await hasUsableGradeOrder(companyId) });
  } catch (err: any) {
    const msg = err?.message || '';
    return journeyError(res, err, 'put', '등급 순서 저장 실패');
  }
});

// GET /api/ai/operator/journeys-callback-numbers — 회사 발신번호 합집합 (드롭다운)
router.get('/operator/journeys-callback-numbers', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const userId = gate.userId;
    // ★ 2026-09-30 여정 V2 2차 — 목록 SQL 은 CT 한 곳(서버 초안 저장 · 인터뷰가 같이 쓴다 · journey-draft-save.ts).
    const numbers = await listJourneyCallbackNumbers(companyId);
    const opt080 = await getOpt080Number(userId || null, companyId).catch(() => '');
    return res.json({ success: true, numbers, opt080Number: opt080 });
  } catch (err: any) {
    return journeyError(res, err, 'callback-numbers', '회신번호 조회 실패');
  }
});

// POST /api/ai/operator/journeys-refine-step — AI 문안 다듬기
//   D187-fix3: refineDirectMessage → refineStepMessage (시즌 + 회사 메모리 + 톤 다양성)
//   ★ 2026-08-08: 후보 수는 호출부가 정한다 — `variants: 1`(스튜디오 = 비포/애프터 한 쌍) / 미지정 = 3안(날짜축 등 옛 흐름)
router.post('/operator/journeys-refine-step', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    // ★ 2026-08-02 §13-3: 본문이 비어도 **여정 맥락이 있으면** 생성 모드로 간다.
    //   옛 흐름은 사람이 먼저 열 글자를 써야 AI를 부를 수 있었다(추가 입력 요구 = 1클릭 원칙 위반).
    //   맥락도 본문도 없을 때만 거절한다 — 지어낼 근거가 없기 때문이다.
    const { message, channel, isAd, stepIntent, journey, variants, contentType, journeyId } = req.body || {};
    const body = message != null ? String(message) : '';
    const jc = journey && typeof journey === 'object' ? journey : undefined;
    const hasContext = !!jc && (!!jc.triggerLabel || !!jc.objective || (Array.isArray(jc.previousMessages) && jc.previousMessages.length > 0));
    if (!body.trim() && !hasContext) {
      return res.status(400).json({ success: false, error: '메시지 본문이 비어있습니다.' });
    }
    const ch = ['sms', 'lms', 'mms'].includes(channel) ? channel : 'lms';
    // ★ 2026-11-01 여정 재발 방지 B1-3 — 저장된 여정이면 사람 값 원장(혜택 · 링크)으로 근거를 잡는다(남의 여정 = 원장 없음 = 옛 근거)
    const savedJid = typeof journeyId === 'string' && /^[0-9a-f-]{36}$/i.test(journeyId) && (await canAccessJourney(gate, journeyId)) ? journeyId : null;
    const copyFacts = savedJid ? await readJourneyCopyFacts(companyId, savedJid) : null;
    // ★ 1216 C190 브랜드 주인 = 저장된 여정이면 그 작성자(보낼 때와 같은 브랜드) · 아니면 요청 계정
    const refineOwner = savedJid ? await query('SELECT created_by FROM journeys WHERE id = $1::uuid AND company_id = $2::uuid', [savedJid, companyId]) : null;
    const { candidates } = await refineStepMessage({
      companyId,
      userId: (refineOwner?.rows[0]?.created_by ?? (savedJid ? null : req.user?.userId)) || null,
      copyFacts,
      currentMessage: body,
      channel: ch,
      isAd: isAd !== false,
      stepIntent: stepIntent ? String(stepIntent) : undefined,
      // ★ 2026-10-28 AI 메모리 설계 K11-4 — 그 단계 종류(생성 때 정한 값 · 허용값 밖 = 없음 = 광고 여부로 성격)
      contentType: isCopyContentType(contentType) ? contentType : null,
      // ★ 2026-08-08 — 화면이 비포/애프터 한 쌍으로 보여 주면 안은 하나면 된다. 미지정이면 옛 흐름(3안).
      variants: Number(variants) === 1 ? 1 : 3,
      journey: jc
        ? {
            triggerLabel: jc.triggerLabel ? String(jc.triggerLabel).slice(0, 100) : undefined,
            objective: jc.objective ? String(jc.objective).slice(0, 300) : undefined,
            stepOrder: jc.stepOrder != null ? Number(jc.stepOrder) : undefined,
            hoursFromTrigger: jc.hoursFromTrigger != null ? Number(jc.hoursFromTrigger) : undefined,
            previousMessages: Array.isArray(jc.previousMessages)
              ? jc.previousMessages.slice(0, 6).map((p: any) => ({
                  stepOrder: Number(p?.stepOrder) || 0,
                  hoursFromTrigger: Number(p?.hoursFromTrigger) || 0,
                  message: String(p?.message || '').slice(0, 400),
                }))
              : undefined,
          }
        : undefined,
    });
    // ★ 2026-11-01 배포 2 C2(Codex 구현 1R #1) — 출구 = 생산자 정산 안(refineStepMessage) · 후보마다 check 가 붙어 온다(출구를 못 지난 안 = 쓸 결과 아님 = 0원)
    return res.json({ success: true, candidates, mode: body.trim() ? 'refine' : 'create' });
  } catch (err: any) {
    return journeyError(res, err, 'refine step', 'AI 다듬기 실패');
  }
});

// POST /api/ai/operator/journeys-suggest-trigger — 알림톡 템플릿 → 트리거 제안 (2026-07-28)
//   알림톡은 승인 템플릿이 본체라 AI가 문안을 지을 수 없다. 방향을 뒤집어, 고른 템플릿 본문을 읽고
//   "언제 보낼지"만 고르게 한다. 후보는 프론트가 템플릿 변수 호환으로 이미 걸러 보낸 목록이고,
//   그 목록 밖 값은 CT가 버린다(트리거 = 발송 대상이라 지어낸 값이 채택되면 안 된다).
//   제안일 뿐 저장이 아니다 — 사용자가 검토 화면에서 확인한 뒤에야 여정이 만들어진다.
router.post('/operator/journeys-suggest-trigger', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const { templateName, templateContent, candidates } = req.body || {};
    if (!templateContent || !String(templateContent).trim()) {
      return res.status(400).json({ success: false, error: '템플릿을 먼저 선택해주세요.' });
    }
    if (!Array.isArray(candidates) || candidates.length === 0) {
      return res.status(400).json({ success: false, error: '고를 수 있는 트리거가 없습니다.' });
    }
    const suggestion = await suggestJourneyTrigger({
      companyId,
      templateName: String(templateName || ''),
      templateContent: String(templateContent),
      candidates: candidates
        .filter((c: any) => c && c.key)
        .map((c: any) => ({ key: String(c.key), label: String(c.label || ''), desc: String(c.desc || '') })),
    });
    // 판단이 안 서면 제안하지 않는다 — 억지로 고른 트리거가 발송 대상이 되는 것보다 낫다.
    return res.json({ success: true, suggestion });
  } catch (err: any) {
    return journeyError(res, err, 'suggest trigger', '트리거 제안 실패');
  }
});

// ★ 2026-06-30 여정 일반화 SP-B — 자연어 목표 → 날짜축 여정 자동 생성(스텝 일괄).
//   "7일전 3일전 당일"을 파싱해 D-7/D-3/D-0 스텝 + 각 LMS 문안을 자동 작성. 문안 1건당 1크레딧(생성 스텝 수만큼).
router.post('/operator/journeys/anchor-generate-plan', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const { objective } = req.body || {};
    if (!objective || String(objective).trim().length < 3) {
      return res.status(400).json({ success: false, error: '무엇을 알릴지 목표를 입력해주세요.' });
    }
    const requestId = isUuid(String(req.body?.requestId || '')) ? String(req.body.requestId) : null;
    const { steps } = await generateAnchorJourneyPlan({ companyId, userId: req.user?.userId ? String(req.user.userId) : null, objective: String(objective), requestId });   // ★ 1216 C190 요청 계정
    if (steps.length === 0) {
      return res.status(502).json({ success: false, error: 'AI 자동 생성에 실패했습니다. 잠시 후 다시 시도해주세요.' });
    }
    // ★ 배포 2 C2 — 출구(검사 + 표식 · 글은 그대로 · 사실 판정 = 생산자) · 칸마다 즉시 검사
    const fin = await finishMany((steps as any[]).map((s) => ({ text: String(s?.message || ''), subject: typeof s?.subject === 'string' ? s.subject : null })),
      { companyId, producer: 'journey-anchor-plan', mode: 'write', channel: 'lms', isAd: true });
    const finished = (steps as any[]).map((s, i) => ({ ...s, ...copyResponse(fin[i]) }));
    return res.json({ success: true, steps: finished });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ success: false, error: '자동 생성에 필요한 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    }
    return journeyError(res, err, 'anchor plan', 'AI 자동 생성 실패');
  }
});

// POST /api/ai/operator/journeys-ai-edit — 대화형 여정 수정 (초안 패키지에 자연어 수정 반영)
router.post('/operator/journeys-ai-edit', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const { package: currentPackage, instruction } = req.body || {};
    if (!currentPackage || !Array.isArray(currentPackage.steps)) {
      return res.status(400).json({ success: false, error: '수정할 여정 패키지가 없습니다.' });
    }
    if (!instruction || String(instruction).trim().length < 2) {
      return res.status(400).json({ success: false, error: '수정 요청 문구를 입력해주세요.' });
    }
    const pkg = await editJourneyPackage({ companyId, userId: req.user?.userId ? String(req.user.userId) : null, currentPackage, instruction: String(instruction) });   // ★ 1216 C190 저장 전 패키지 = 요청 계정
    // ★ 배포 2 C2 — 문자 칸 글 = 출구(검사 + 표식 · 글은 그대로 · 사실 판정 = 편집기) · 칸마다 즉시 검사(check)
    const msgSteps = (Array.isArray(pkg?.steps) ? pkg.steps : []).filter((s: any) => s?.stepType === 'message' && s?.channel !== 'kakao');
    const fin = await finishMany(msgSteps.map((s: any) => ({ text: String(s.messageTemplate || ''), subject: typeof s.subject === 'string' ? s.subject : null })),
      { companyId, producer: 'journey-ai-edit', mode: 'write', channel: 'lms', isAd: true });
    msgSteps.forEach((s: any, i: number) => { const r = copyResponse(fin[i]); s.messageTemplate = r.message; s.subject = r.subject ?? s.subject; s.check = r.check; });
    return res.json({ success: true, package: pkg });
  } catch (err: any) {
    return journeyError(res, err, 'AI edit', 'AI 수정 실패');
  }
});

// POST /api/ai/operator/decorate-message — AI 꾸미기 (추천 메시지에 선택 컬럼 %변수% 녹임)
router.post('/operator/decorate-message', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const { message, messages, selectedVars, channel, isAd } = req.body || {};
    const list: string[] = Array.isArray(messages)
      ? messages.map((m: any) => String(m || ''))
      : (message ? [String(message)] : []);
    if (list.length === 0 || list.some((m) => m.trim().length < 5)) {
      return res.status(400).json({ success: false, error: '꾸밀 메시지가 너무 짧습니다.' });
    }
    if (!Array.isArray(selectedVars) || selectedVars.length === 0) {
      return res.status(400).json({ success: false, error: '활용할 고객 정보를 1개 이상 골라 주세요.' });
    }
    // 꾸미기 1회(여러 변형 일괄) = 단일 AI 호출 = 3크레딧(액션 단위, 변형당 차감 X) · ★ 1025 #39 바뀐 안이 있을 때만 · 원문으로 둔 안은 알린다
    const d = await decorateOperatorMessages({
      companyId,
      messages: list,
      selectedVars: selectedVars.map((v: any) => String(v)),
      channel: ['sms', 'lms', 'mms'].includes(channel) ? channel : 'lms',
      isAd: !!isAd,
      userId: userId || undefined,
    });
    const keptNote = d.kept.length === 0 ? null
      : d.kept.length === list.length ? '칼럼을 넣지 못해 원문 그대로 두었어요. 크레딧은 빠지지 않았어요.'
      : `${d.kept.length}개 문안은 원문 그대로 두었어요(원문에 없는 말이 생겨서).`;
    // ★ 배포 2 C2(Codex 구현 1R #1) — 출구 = 생산자 정산 안(decorateOperatorMessages) · 안마다 즉시 검사(checks · 원문으로 둔 안 = 원문 검사)
    return res.json({ success: true, messages: d.messages, message: d.messages[0], checks: d.checks, check: d.checks[0], kept: d.kept, charged: d.charged, ...(keptNote ? { notes: [keptNote] } : {}) });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: 'AI 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[Operator decorate] 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'AI 꾸미기 실패') });
  }
});

// POST /api/ai/operator/journeys/:id/pause — 일시정지
router.post('/operator/journeys/:id/pause', aiHandlers.journeyPause = async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res, { plan: false });
    if (!gate) return;
    const { companyId } = gate;

    // ★ 2026-11-02 사람 멈춤 사유 = 서버 상수(화면이 보낸 글자를 쓰지 않는다 · 설계서 3-5 · 3-0 CT-J2)
    const ok = await pauseJourney(companyId, req.params.id, MANUAL_PAUSE_REASON);
    if (!ok) return res.status(404).json({ success: false, error: '켜져 있는 여정만 잠시 멈출 수 있어요.' });
    return res.json({ success: true });
  } catch (err: any) {
    return journeyError(res, err, 'pause', '일시정지 실패');
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D218+ (2026-05-26): 활성화 검증 + 재활성화 + 정지 이력 조회 endpoint 3건
// ════════════════════════════════════════════════════════════════════

// POST /api/ai/operator/journeys/:id/pretest-validate — 활성화 직전 자동 검증
// ============================================================
// ★ 2026-11-05 C103 F1 — 여정 칸 「지금 스팸 검사」(1104 접수 2 · 검사 글 = 켜기 검사와 같은 stepSpamInput · 저장된 글만)
//   POST = 오늘 같은 글 검사가 있으면 이어 보기(차감 0) · 없으면 수동 검사 수락 규칙 + 단가표 차감 · GET = 엿보기(등록 0)
//   응답 = 공용 안전 보기(spamCheckView)와 검사 글만 · 검사 행 원본 · 검사 번호 · 받는 사람 0(Codex 설계 1R H2)
// ============================================================
router.post('/operator/journeys/:id/steps/:stepId/spam-check', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    if (!gate.userId) return res.status(403).json({ success: false, error: '회사/사용자 권한이 필요합니다.' });
    const variantId = typeof req.body?.variantId === 'string' && req.body.variantId ? req.body.variantId : null;
    const params = await journeyStepSpamParams(gate.companyId, gate.userId, req.params.id, req.params.stepId, variantId);
    const out = await enqueueStepSpamCheck(params);
    const r = out.result;
    if (!r.ok) {
      if (r.insufficientBalance) return res.status(402).json({ success: false, error: r.error || '잔액이 부족해 검사하지 못했어요. 충전한 뒤 다시 눌러 주세요.', code: 'INSUFFICIENT_BALANCE' });
      return res.status(r.errorCode === 'MANUAL_IN_PROGRESS' ? 409 : 400).json({ success: false, error: r.error || '스팸 검사를 시작하지 못했어요. 잠시 뒤 다시 눌러 주세요.', code: r.errorCode || 'SPAM_CHECK_FAILED' });
    }
    return res.json({ success: true, reused: !!r.reused, view: out.view, message: out.message, subject: out.subject });
  } catch (err: any) {
    return journeyError(res, err, 'step-spam-check', '스팸 검사를 시작하지 못했어요.');
  }
});

router.get('/operator/journeys/:id/steps/:stepId/spam-check', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    if (!gate.userId) return res.status(403).json({ success: false, error: '회사/사용자 권한이 필요합니다.' });
    const variantId = typeof req.query.variantId === 'string' && req.query.variantId ? req.query.variantId : null;
    const params = await journeyStepSpamParams(gate.companyId, gate.userId, req.params.id, req.params.stepId, variantId);
    const out = await readStepSpamCheck(params);
    return res.json({ success: true, view: out.view, message: out.message, subject: out.subject });
  } catch (err: any) {
    return journeyError(res, err, 'step-spam-check-read', '스팸 검사 결과를 읽지 못했어요.');
  }
});

router.post('/operator/journeys/:id/pretest-validate', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const userId = gate.userId;
    if (!userId) return res.status(403).json({ success: false, error: '회사/사용자 권한이 필요합니다.' });

    // ★ 2026-10-09 시연 회사 = 발송 비용 0(차감이 생기지 않는다) — 화면의 잔액 잠금이 저절로 풀린다(설계서 docs/2026-10-09-demo-company-design.md §6)
    //   표식 앞에서 읽는다 — 이 읽기가 실패한 요청은 표식을 남기지 않는다(옮기기 전과 같다).
    const demo = await isDemoCompany(companyId);
    // ★ 2026-11-15 C134 — 「검사 시작 판 잡기 → 검증 → 같은 판일 때만 통과 표식」 = CT 한 곳(utils/journey-pretest-mark.ts).
    //   규약(판은 `::text` 원문 · 검증 도중 여정이 바뀌면 표식을 찍지 않는다)은 그 파일 머리 주석 · /activate 가 이 표식으로 미검증 켜기를 막는다(Fix #4 · 2026-06-05).
    const { result: validated, marked } = await pretestAndMark(companyId, req.params.id, userId);
    const result = demo ? { ...validated, totalCost: 0 } : validated;
    // ★ 2026-11-02 발송 갈래 한 줄(켜기 확인 창 · 계약 sendTiming · 설계서 3-6 · SC-40) — 표식 뒤에 읽는다:
    //   검증 앞에서 읽으면, 그 읽기와 CT 의 판 잡기 사이에 시작 조건이 바뀐 여정이 옛 갈래 문장을 단 채 통과로 답한다.
    const timingRow = await query(
      `SELECT trigger_event, start_kind FROM journeys WHERE id = $1::uuid AND company_id = $2::uuid`,
      [req.params.id, companyId]
    );
    const timingLine = timingRow.rows[0] ? sendTimingLine(timingRow.rows[0].trigger_event, timingRow.rows[0].start_kind) : null;
    if (result.ok && !marked) {
      // 검사 도중 스텝·옵션이 바뀌었다 — 통과로 기록하지 않는다(안 켜지는 방향이 안전하다).
      return res.json({
        success: true,
        ...result,
        sendTimingLine: timingLine,
        ok: false,
        staleRevision: true,
        error: '검증하는 사이에 여정이 바뀌었습니다. 한 번 더 검증해 주세요.',
      });
    }
    return res.json({ success: true, ...result, sendTimingLine: timingLine });
  } catch (err: any) {
    // ★ D214+ db_alter_safety_net 정합 — DB 마이그레이션 미실행 시 503 + 사용자 친화 안내
    return journeyError(res, err, 'pretest-validate', '검증 실패');
  }
});

// GET /api/ai/operator/journeys/:id/pause-logs — 정지 이력 조회 (admin UI 활용)
router.get('/operator/journeys/:id/pause-logs', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;

    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 50, maxLimit: QUERY_LIMIT_NO_CAP }).limit;
    const logs = await getPauseLogs(companyId, req.params.id, limit);
    return res.json({ success: true, logs });
  } catch (err: any) {
    return journeyError(res, err, 'pause-logs', '조회 실패');
  }
});

// POST /api/ai/operator/journeys/:id/end — 종료
router.post('/operator/journeys/:id/end', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res, { plan: false });
    if (!gate) return;
    const { companyId } = gate;

    const ok = await endJourney(companyId, req.params.id);
    if (!ok) return res.status(404).json({ success: false, error: '이미 종료된 여정입니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    return journeyError(res, err, 'end', '종료 실패');
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D211+ Phase 3 (2026-05-23 Harold 명시): Archive (soft delete) + Hard Delete endpoint 3건
//   - PATCH /operator/journeys/:id/archive — 보관함 이동
//   - PATCH /operator/journeys/:id/unarchive — 보관함 복원
//   - DELETE /operator/journeys/:id — 영구 삭제 (FK CASCADE)
// ════════════════════════════════════════════════════════════════════

// PATCH /api/ai/operator/journeys/:id/archive — 보관함 이동 (soft delete)
router.patch('/operator/journeys/:id/archive', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res, { plan: false });
    if (!gate) return;
    const { companyId } = gate;
    const ok = await archiveJourney(companyId, req.params.id);
    if (!ok) return res.status(409).json({ success: false, error: '보관할 수 없습니다. 실행 중인 여정이거나 이미 보관함에 있습니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    return journeyError(res, err, 'archive', '보관 이동 실패');
  }
});

// PATCH /api/ai/operator/journeys/:id/unarchive — 보관함 복원
router.patch('/operator/journeys/:id/unarchive', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const ok = await unarchiveJourney(companyId, req.params.id);
    if (!ok) return res.status(404).json({ success: false, error: '보관함에서 찾을 수 없습니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    return journeyError(res, err, 'unarchive', '복원 실패');
  }
});

// DELETE /api/ai/operator/journeys/:id — 영구 삭제 (회사 admin 강력 confirm 후)
router.delete('/operator/journeys/:id', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res, { plan: false });
    if (!gate) return;
    const { companyId } = gate;
    const result = await deleteJourney(companyId, req.params.id);
    if (!result.ok) return res.status(409).json({ success: false, error: result.reason || '영구 삭제 실패' });
    return res.json({ success: true });
  } catch (err: any) {
    return journeyError(res, err, 'delete', '영구 삭제 실패');
  }
});

// GET /api/ai/operator/journeys/:id/executions — 진입 사용자 리스트 (페이지네이션 + 상태 필터)
// ★ D192 (2026-05-22): CT-51 listJourneyEnteredCustomers 통합 — 회사 격리 + 등급/지역 컬럼 추가
router.get('/operator/journeys/:id/executions', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;

    // ★ D210+ Phase 3 (2026-05-23 Harold 명시): page + search + filter + sort 영역 강화
    const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 10, maxLimit: 200 }).limit;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const validStatuses = ['all', 'active', 'completed', 'paused', 'ended', 'failed', 'goal_met'];  // ★ 2026-07-10 목표 달성 종료
    const statusRaw = String(req.query.status || 'all');
    const status = validStatuses.includes(statusRaw) ? (statusRaw as any) : 'all';

    const validSorts = ['entered_at_desc', 'entered_at_asc', 'current_step_desc', 'total_cost_desc', 'completed_at_desc'];
    const sortRaw = String(req.query.sort || 'entered_at_desc');
    const sort = validSorts.includes(sortRaw) ? (sortRaw as any) : 'entered_at_desc';

    const result = await listJourneyEnteredCustomers(req.params.id, companyId, { page, limit, search, status, sort });
    return res.json({
      success: true,
      executions: result.rows,
      total: result.total,
      filteredCount: result.filteredCount,
      page: result.page,
      totalPages: result.totalPages,
      limit: result.limit,
    });
  } catch (err: any) {
    return journeyError(res, err, 'executions', 'execution 조회 실패');
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D197 (2026-05-22) Phase B-2 Predictive Suite endpoint 2건
// ════════════════════════════════════════════════════════════════════

// GET /api/ai/operator/predictive/distribution — 회사 예측 점수 분포 + Top 위험 50명 + Top 구매 가능성 50명 + 모델 정확도
router.get('/operator/predictive/distribution', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const distribution = await getCompanyPredictionDistribution(companyId);
    return res.json({ success: true, distribution });
  } catch (err: any) {
    console.error('[Predictive distribution] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '예측 분포 조회 실패') });
  }
});

// GET /api/ai/operator/predictive/settings — 예측 자동 ON/OFF 조회 (연동 회사 매일 자동 분석)
router.get('/operator/predictive/settings', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const r = await query(`SELECT COALESCE(predictive_enabled, true) AS enabled FROM companies WHERE id = $1::uuid`, [companyId]);
    return res.json({ success: true, predictiveEnabled: r.rows[0]?.enabled !== false });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: companies.predictive_enabled 컬럼 추가 요청 의무', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[Predictive settings GET] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '예측 설정 조회 실패') });
  }
});

// PATCH /api/ai/operator/predictive/settings — 예측 자동 ON/OFF 변경 (OFF 시 매일 갱신·차감 0)
router.patch('/operator/predictive/settings', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const enabled = !!req.body?.enabled;
    await query(`UPDATE companies SET predictive_enabled = $2 WHERE id = $1::uuid`, [companyId, enabled]);
    return res.json({ success: true, predictiveEnabled: enabled });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: companies.predictive_enabled 컬럼 추가 요청 의무', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[Predictive settings PATCH] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '예측 설정 변경 실패') });
  }
});

// GET /api/ai/operator/self-diagnosis — AI 자율 진단 + 자동 추천 3건 (회사 admin dashboard 진입 시 호출)
router.get('/operator/self-diagnosis', aiHandlers.operatorSelfDiagnosis = async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const diagnosis = await diagnoseCompanyHealth(companyId, { userId: req.user?.userId, userType: req.user?.userType });   // ★ 1019 B-1010-13 보는 사람 범위
    // ★ 2026-07-02 1차(좌측 진단 패널 개편): 일일 브리핑 + 자동마케팅 현황을 같은 응답에 동봉 — 추가 fetch 0.
    //   브리핑이 있으면 화면이 룰 기반 추천 대신 브리핑(실데이터·학습 반영)을 단일 소스로 쓴다.
    let brief: any = null;
    try {
      const br = await query(
        `SELECT brief_date, headline, recommendations, signals FROM company_daily_briefs
          WHERE company_id = $1::uuid ORDER BY brief_date DESC LIMIT 1`,
        [companyId],
      );
      // ★ 2026-10-10 한 줄 묻기 0단계 — GET daily-brief 와 같은 CT(담당자 숨김 · 관리자 검산)
      const { briefForViewer } = await import('../utils/daily-brief-policy');
      const { findNewNumbers } = await import('../utils/copy-benefit-detector');
      brief = briefForViewer(br.rows[0], { isAdmin: isBriefAdmin(req) }, findNewNumbers);
    } catch (e: any) {
      // 테이블 미생성(마이그레이션 전) = 브리핑 없음으로 처리 — 진단 응답은 정상 유지.
      if (!(e?.message || '').includes('does not exist')) console.warn('[SelfDiagnosis] 브리핑 조회 경고:', e?.message);
    }
    let autoMarketing = { active: 0, pendingProposals: 0 };
    try {
      const [a, p] = await Promise.all([
        query(`SELECT COUNT(*)::int AS n FROM continuous_operators WHERE company_id = $1::uuid AND status = 'active'`, [companyId]),
        query(`SELECT COUNT(*)::int AS n FROM operator_proposals WHERE company_id = $1::uuid AND status IN ('pending', 'admin_review')`, [companyId]),
      ]);
      autoMarketing = { active: Number(a.rows[0]?.n) || 0, pendingProposals: Number(p.rows[0]?.n) || 0 };
    } catch (e: any) {
      console.warn('[SelfDiagnosis] 자동마케팅 현황 조회 경고:', e?.message);
    }
    return res.json({ success: true, diagnosis, brief, autoMarketing });
  } catch (err: any) {
    console.error('[SelfDiagnosis] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '자율 진단 조회 실패') });
  }
});

// GET /api/ai/operator/predictive/summary — 회사 예측 요약 (AI 자율 추천 통합용)
router.get('/operator/predictive/summary', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const summary = await getCompanyPredictionSummary(companyId, await getOwnerCustomerScopeSql(companyId, req.user?.userId, 'sc'));   // ★ 1019 B-1010-13
    return res.json({ success: true, summary });
  } catch (err: any) {
    console.error('[Predictive summary] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '예측 요약 조회 실패') });
  }
});

// ★ D210+ Phase 3 (2026-05-23 Harold 명시): 회사 전체 customer 영역 페이지네이션 + 검색 + 필터 + 정렬
//    옛 Top 50명 영역 폐기 → 회사 admin 자유 탐색 본질 정합
//    Query: ?page=1&limit=10&search=홍&filter=high_risk&sort=churn_risk_desc
router.get('/operator/predictive/customers', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;

    const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 10, maxLimit: 100 }).limit;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const validFilters: PredictionFilterType[] = ['all', 'high_risk', 'high_potential', 'high_click', 'high_ltv', 'first_purchase', 'repurchase', 'cold_start'];
    const filterRaw = String(req.query.filter || 'all');
    const filter: PredictionFilterType = (validFilters as string[]).includes(filterRaw)
      ? (filterRaw as PredictionFilterType)
      : 'all';

    const validSorts: PredictionSortType[] = [
      'churn_risk_desc', 'purchase_likelihood_desc', 'click_score_desc', 'ltv_365d_desc',
      'last_activity_asc', 'last_activity_desc',
    ];
    const sortRaw = String(req.query.sort || 'churn_risk_desc');
    const sort: PredictionSortType = (validSorts as string[]).includes(sortRaw)
      ? (sortRaw as PredictionSortType)
      : 'churn_risk_desc';

    const result = await listCompanyPredictionCustomers(companyId, { page, limit, search, filter, sort });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[Predictive customers] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '예측 고객 조회 실패') });
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D211+ Predictive 강화 (2026-05-23 Harold 명시): Explainability + 1-click 액션 prefill endpoint 2건
// ════════════════════════════════════════════════════════════════════

// GET /api/ai/operator/predictive/customers/:id/explain — 단일 customer 영역 예측 안내 (SHAP-like + 자연어)
router.get('/operator/predictive/customers/:id/explain', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const explanation = await explainCustomerPrediction(req.params.id, companyId);
    return res.json({ success: true, explanation });
  } catch (err: any) {
    console.error('[Predictive explain] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 없는 고객 = 404(옛: 문장 글자 '회사 격리' 판정 · 문장이 바뀌자 500)
    return res.status(500).json({ success: false, error: publicErrorText(err, '예측 근거 조회 오류') });
  }
});

// POST /api/ai/operator/predictive/quick-action — 1-click 액션 prefill (회사 admin 명시 AI Operator 진입)
//   payload = { actionType: 'churn_recovery' | 'purchase_push' | 'vip_engagement' }
//   응답 = { objective: 자연어 한 줄, targetFilters: { ... }, suggestedChannel, suggestedTone }
router.post('/operator/predictive/quick-action', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    const { actionType } = req.body || {};
    const validTypes = ['churn_recovery', 'purchase_push', 'vip_engagement', 'first_purchase', 'high_engagement', 'repurchase_imminent'];
    if (!validTypes.includes(actionType)) {
      return res.status(400).json({ success: false, error: '할 수 없는 동작이에요.' });
    }

    // 영역별 매칭 customer 카운트 + AI Operator orchestrate 영역 prefill 안내
    let targetCount = 0;
    // ★ 2026-09-27 한줄로 V2 R084 — 목표 문장에 인원수를 넣지 않는다. 예측은 대상 선정에 쓰지 않는다(만든 자동마케팅의 실제 대상은
    //   그 설정이 정한다) — "N명에게"라고 약속하면 실제 대상과 어긋난다. 예측 규모는 targetCount로만 따로 돌려준다(참고 표시).
    let objective = '';
    let targetFilters: Record<string, any> = {};
    let suggestedChannel = 'sms';
    let suggestedTone = '감성적';

    if (actionType === 'churn_recovery') {
      const r = await query(
        `SELECT COUNT(*)::int AS cnt FROM cdp_customer_predictions
         WHERE company_id = $1::uuid AND churn_risk > 0.7`,
        [companyId]
      );
      targetCount = Number(r.rows[0]?.cnt) || 0;
      objective = `이탈 위험 70% 이상 고객에게 회복 캠페인. 자주 반응한 채널과 감성적인 메시지로 다시 찾게 만듭니다.`;
      targetFilters = { predictive_churn_risk_min: 0.7 };
      suggestedChannel = 'lms';
      suggestedTone = '감성적';
    } else if (actionType === 'purchase_push') {
      const r = await query(
        `SELECT COUNT(*)::int AS cnt FROM cdp_customer_predictions
         WHERE company_id = $1::uuid AND purchase_likelihood > 0.6`,
        [companyId]
      );
      targetCount = Number(r.rows[0]?.cnt) || 0;
      objective = `구매 가능성 60% 이상 고객에게 추천 상품 캠페인. 다음 구매 예측 시점 직전에 발송하면 효과적입니다.`;
      targetFilters = { predictive_purchase_likelihood_min: 0.6 };
      suggestedChannel = 'sms';
      suggestedTone = '실용적';
    } else if (actionType === 'vip_engagement') {
      // 평균 365일 LTV 영역 × 2 영역 = 고 LTV 영역
      const avgRes = await query(
        `SELECT AVG(ltv_365d) AS avg_ltv FROM cdp_customer_predictions WHERE company_id = $1::uuid`,
        [companyId]
      );
      const avgLtv = Number(avgRes.rows[0]?.avg_ltv) || 0;
      const r = await query(
        `SELECT COUNT(*)::int AS cnt FROM cdp_customer_predictions
         WHERE company_id = $1::uuid AND ltv_365d > $2::numeric`,
        [companyId, avgLtv * 2]
      );
      targetCount = Number(r.rows[0]?.cnt) || 0;
      objective = `예측 LTV 상위 고객에게 VIP 전용 혜택과 감사 인사 캠페인. 평균의 두 배가 넘는 핵심 고객층입니다.`;
      targetFilters = { predictive_ltv_365d_min: avgLtv * 2 };
      suggestedChannel = 'kakao';
      suggestedTone = '감성적';
    } else if (actionType === 'first_purchase') {
      const r = await query(
        `SELECT COUNT(*)::int AS cnt FROM cdp_customer_predictions p
         INNER JOIN customers c ON c.id = p.customer_id
         WHERE p.company_id = $1::uuid AND COALESCE(c.purchase_count, 0) = 0`,
        [companyId]
      );
      targetCount = Number(r.rows[0]?.cnt) || 0;
      objective = `아직 첫 구매를 하지 않은 고객에게 환영·첫 거래 유도 캠페인. 부담 없는 첫 메시지로 거래를 트는 데 집중합니다.`;
      targetFilters = { purchase_count_max: 0 };
      suggestedChannel = 'sms';
      suggestedTone = '친근한';
    } else if (actionType === 'high_engagement') {
      const r = await query(
        `SELECT COUNT(*)::int AS cnt FROM cdp_customer_predictions
         WHERE company_id = $1::uuid AND click_score > 0.5`,
        [companyId]
      );
      targetCount = Number(r.rows[0]?.cnt) || 0;
      objective = `메시지에 잘 반응하는 고객에게 신상품·이벤트 우선 알림. 클릭 가능성이 높아 반응을 빠르게 끌어낼 수 있습니다.`;
      targetFilters = { predictive_click_score_min: 0.5 };
      suggestedChannel = 'sms';
      suggestedTone = '활기찬';
    } else if (actionType === 'repurchase_imminent') {
      const r = await query(
        `SELECT COUNT(*)::int AS cnt FROM cdp_customer_predictions
         WHERE company_id = $1::uuid AND next_purchase_days BETWEEN 0 AND 14`,
        [companyId]
      );
      targetCount = Number(r.rows[0]?.cnt) || 0;
      objective = `2주 안에 다시 살 것으로 예측되는 고객에게 적시 추천 캠페인. 구매 직전 타이밍에 추천 상품을 보냅니다.`;
      targetFilters = { predictive_next_purchase_days_max: 14 };
      suggestedChannel = 'sms';
      suggestedTone = '실용적';
    }

    return res.json({
      success: true,
      actionType,
      targetCount,
      objective,
      targetFilters,
      suggestedChannel,
      suggestedTone,
    });
  } catch (err: any) {
    console.error('[Predictive quick-action] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '바로 실행을 처리하지 못했어요') });
  }
});

// POST /api/ai/operator/predictive/recompute — 지금 전체 재계산 (연동 무관·회사 전체 즉시)
//   매일 워커는 연동 회사(싱크/SDK)만 돌려 비연동 회사는 갱신이 안 된다. 운영자가 직접 전체 갱신.
//   크레딧 = 매일 자동과 동일 멱등키(회사+날짜) — 그날 이미 차감됐으면 0.
router.post('/operator/predictive/recompute', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;
    // DB 규모 기준 일일 분석 차감 (v2). 워커와 같은 멱등키(회사+날짜) → 오늘 이미 차감됐으면 no-op.
    // ★ 2026-09-27 한줄로 V2 R299 — 무거운 전체 재계산 **전에** 잔액을 본다(옛: 계산을 다 끝낸 뒤 차감만). 오늘 이미 낸 날이면 무료라 보지 않는다(원장 CT).
    const cntRes = await query(`SELECT COUNT(*)::int AS n FROM customers WHERE company_id = $1::uuid`, [companyId]);
    const cost = dailyDbAnalysisCredits(Number(cntRes.rows[0]?.n) || 0);
    const dailyKey = `predictive-daily:${companyId}:${kstDateTag(new Date())}`;
    if (!(await isChargedByKey(companyId, dailyKey))) {
      try {
        await checkCredit(companyId, cost);
      } catch (e: any) {
        if (e instanceof InsufficientCreditError) {
          return res.status(402).json({ success: false, error: '전체 재계산에 필요한 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
        }
        throw e;
      }
    }
    const result = await computeCompanyPredictionsBatch(companyId);
    await deductCreditSafe({
      companyId,
      cost,
      source: 'predictive-daily',
      createdBy: req.user?.userId || null,
      idempotencyKey: dailyKey,
    });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[Predictive recompute] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '전체 재계산 오류') });
  }
});

// GET /api/ai/operator/journeys/:id/stats — 완전 통계 (overview + steps + segments + hourly + weekday + variants)
// ★ D192 (2026-05-22): CT-51 buildJourneyStats 통합 — 옛 단순 통계 진화
router.get('/operator/journeys/:id/stats', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;

    const stats = await buildJourneyStats(req.params.id, companyId);
    return res.json({ success: true, stats });
  } catch (err: any) {
    return journeyError(res, err, 'stats', '통계 조회 실패');
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D211+ Phase 2 (2026-05-23 Harold 명시): Journey Step Diagnosis endpoint 2건
//   - GET /operator/journeys/:id/step-diagnosis — 여정 단계별 진단 (buildJourneyStats + 분류)
//   - GET /operator/journeys/:id/recommend-next-step — 다음 단계 추천 (Sonnet 4.6)
// ════════════════════════════════════════════════════════════════════

// GET /api/ai/operator/journeys/:id/step-diagnosis — 여정 단계별 진단
router.get('/operator/journeys/:id/step-diagnosis', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const diagnosis = await diagnoseJourneySteps(req.params.id, companyId);
    return res.json({ success: true, diagnosis });
  } catch (err: any) {
    return journeyError(res, err, 'step-diagnosis', '진단 중 오류가 발생했습니다.');
  }
});

// GET /api/ai/operator/journeys/:id/recommend-next-step — 다음 단계 자동 추천
router.get('/operator/journeys/:id/recommend-next-step', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const recommendation = await recommendNextJourneyStep(req.params.id, companyId);
    return res.json({ success: true, recommendation });
  } catch (err: any) {
    return journeyError(res, err, 'recommend-next-step', '추천 중 오류가 발생했습니다.');
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D211+ Phase A (2026-05-23 Harold 명시): 시뮬레이션 + 실시간 위치 + variant 자동 생성 endpoint 3건
// ════════════════════════════════════════════════════════════════════

// GET /api/ai/operator/journeys/:id/simulate — 활성화 직전 가상 실행 시뮬레이션
router.get('/operator/journeys/:id/simulate', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    // ★ 2026-11-13 C133 F1 — 켜기 창이 저장 전 최대 인원으로 물을 수 있다(?cap=숫자 · ?cap=none · 없으면 저장된 값 = 종전)
    const capQ = parseSimulationCap(req.query.cap);
    if (!capQ.ok) return res.status(400).json({ success: false, error: '최대 인원은 1 이상의 숫자로 넣거나 비워 주세요.' });
    const simulation = await simulateJourney(req.params.id, companyId, capQ.cap === undefined ? {} : { cap: capQ.cap });
    return res.json({ success: true, simulation });
  } catch (err: any) {
    return journeyError(res, err, 'simulate', '시뮬레이션 중 오류가 발생했습니다.');
  }
});

// GET /api/ai/operator/journeys/:id/live-positions — 실시간 customer 진행 위치
router.get('/operator/journeys/:id/live-positions', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    const snapshot = await getJourneyLiveSnapshot(req.params.id, companyId);
    return res.json({ success: true, snapshot });
  } catch (err: any) {
    return journeyError(res, err, 'live-positions', '실시간 위치 조회 중 오류가 발생했습니다.');
  }
});

// POST /api/ai/operator/journeys/steps/:stepId/variants/auto-generate — AI A/B variant 자동 생성
router.post('/operator/journeys/steps/:stepId/variants/auto-generate', async (req: Request, res: Response) => {
  try {
    const gate = await journeyGate(req, res);
    if (!gate) return;
    const { companyId } = gate;
    // 회사 격리 검증 — step → journey → 회사 영역
    const own = await query(
      `SELECT s.channel, j.created_by FROM journey_steps s
       INNER JOIN journeys j ON j.id = s.journey_id
       WHERE s.id = $1::uuid AND j.company_id = $2::uuid`,
      [req.params.stepId, companyId]
    );
    if (own.rows.length === 0) {
      return res.status(404).json({ success: false, error: '단계를 찾을 수 없습니다.' });
    }
    const { baseMessage, subject, isAd } = req.body || {};
    if (typeof baseMessage !== 'string' || baseMessage.trim().length < 10) {
      return res.status(400).json({ success: false, error: '기준 메시지는 10자 이상이어야 합니다.' });
    }
    // ★ 2026-10-25 #1 — 변이 채널 = 칸 채널(화면이 보낸 채널은 받지 않는다) · 알림톡 칸은 A/B 문안이 없다(승인 템플릿이 본문)
    const channel = String(own.rows[0].channel || '');
    if (!['sms', 'lms', 'mms'].includes(channel)) {
      return res.status(409).json({ success: false, error: '알림톡 칸은 승인된 템플릿이 본문이라 A/B 문안을 만들 수 없어요.', code: 'VARIANT_KAKAO' });
    }
    const result = await generateVariantsFromMessage({
      stepId: req.params.stepId,
      companyId,
      baseMessage: baseMessage.trim(),
      channel: channel as 'sms' | 'lms' | 'mms',
      subject: typeof subject === 'string' ? subject : null,
      isAd: !!isAd,
      ownerUserId: own.rows[0].created_by ?? null,   // ★ 1216 C190 브랜드 = 그 여정 작성자
    });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return journeyError(res, err, 'variants auto-generate', '변형 자동 생성 중 오류가 발생했습니다.');
  }
});

// ════════════════════════════════════════════════════════════════════
// ★ D190 #3 (2026-05-22): 알림톡 자동 템플릿 매칭 + 변수 자동 매핑 endpoint
//   - 캠페인 의도(자연어) → Opus 4.7 매칭 → 정합 1건 추천 + 차선 2~3건 + 변수 자동 매핑
//   - AI 추천만 — 회사 admin 검토 + 승인 후 발송 (영구 원칙 #1)
//   - 정합 0건 시 회사 admin 안내 (자동완화 절대 금지)
// ════════════════════════════════════════════════════════════════════
router.post('/operator/alimtalk/match', aiHandlers.alimtalkMatch = async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });

    const planCtx = await loadPlanContext(companyId);
    if (!planCtx) return res.status(404).json({ success: false, error: '회사 정보를 찾을 수 없습니다.' });
    if (await aiZonePlanBlocked(req, res, planCtx)) return;

    const { campaignObjective, campaignType, purposeKey } = req.body || {};
    if (!campaignObjective || typeof campaignObjective !== 'string' || campaignObjective.trim().length < 3) {
      return res.status(400).json({ success: false, error: '캠페인 의도(자연어)를 입력해주세요 (3자 이상).' });
    }
    // ★ 2026-12-06 Team 다리 §26-3 J-2 — 목적 키(사전 CT · 화면은 안 보냄 = 문장 고르기) · 사전 밖 = 400
    if (purposeKey !== undefined && purposeKey !== null && !purposeOf(purposeKey)) {
      return res.status(400).json({ success: false, error: '캠페인 목적을 목록에서 다시 골라 주세요.', code: 'BAD_PURPOSE' });
    }

    const result = await matchAlimtalkTemplate({
      companyId,
      campaignObjective: campaignObjective.trim(),
      campaignType: typeof campaignType === 'string' ? campaignType : undefined,
      ...(purposeKey ? { purposeKey: String(purposeKey) } : {}),
    });

    return res.json({ success: true, ...result });
  } catch (err: any) {
    // ★ 2026-10-25 잔액 부족 402 · 원장 쓰기 실패 503(AI 결과 정산 한 곳)
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: 'AI 크레딧이 부족합니다. 크레딧을 충전해 주세요.', code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[AI Operator alimtalk match] 오류:', err);
    return res.status(500).json({ success: false, error: publicErrorText(err, '알림톡 매칭 실패') });
  }
});

// ★ D209+ Phase D 비용 안전 매트릭스 — 회사별 AI 사용량 진단 endpoint
//   회사 admin 진입 시 월 호출 수 + 30일 일별 통계 + cache 통계 반환(★ 2026-11-01 월 호출 한도 없음 · limit = null)
router.get('/usage', async (req: Request, res: Response) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(401).json({ success: false, error: '회사 권한이 필요합니다.' });

    // ★ D210+ Phase 3 B-8 (2026-05-23 Harold 명시): 모델별 분포 영역 매트릭스 추가
    const [monthly, daily, breakdown] = await Promise.all([
      getMonthlyCallCount(companyId).then((used) => ({ used, limit: null })),
      getDailyUsage(companyId, 30),
      getModelBreakdown(companyId, 30),
    ]);
    const cache = getCacheStats(companyId);   // ★ 2026-09-27 R300 — 그 회사 몫만(옛: 전 회사 합산 적중 수와 그로 계산한 절감액)

    // ★ D210+ Phase 3 B-8 (2026-05-23 Harold 명시): cache 비용 절감 영역 계산 (hit rate × 평균 호출 비용)
    const avgCostWon = daily.length > 0
      ? daily.reduce((sum, d) => sum + (d.cost || 0), 0) / Math.max(1, daily.reduce((sum, d) => sum + (d.count || 0), 0))
      : 0;
    const cacheSavingsWon = cache.hit > 0 ? Math.round(cache.hit * avgCostWon) : 0;

    return res.json({
      success: true,
      monthly,
      daily,
      cache,
      breakdown,
      cacheSavingsWon,
    });
  } catch (err: any) {
    console.error('[AI Usage] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '사용량 조회 실패') });
  }
});

export default router;
