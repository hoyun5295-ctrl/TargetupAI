import dotenv from 'dotenv';
// ★ 보안: dotenv를 최우선 로딩 — 이후 모듈들이 환경변수에 의존하므로 반드시 첫 줄
dotenv.config();

import { startDemoDataWorker } from './utils/demo-data';   // ★ 2026-10-09 시연 회사 합성 데이터 워커
import aiRoutes from './routes/ai';
import aiLineRoutes from './routes/ai-line';   // ★ 2026-10-18 AI 한줄로(설계서 docs/2026-10-18-ai-line-design.md)
import aiMemoryRoutes from './routes/ai-memory';
import aiUsageRoutes from './routes/ai-usage';
import express from 'express';
import { getCreditEvent } from './utils/request-context';
import { uploadErrorText } from './utils/http-error';   // ★ 2026-10-26 S6 전역 처리기 안전망
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import syncRoutes from './routes/sync';

// 라우트 import
import authRoutes from './routes/auth';
import identityReturnRoutes from './routes/identity-return';   // ★ 2026-10-03 본인확인 인증 창 복귀
import { IDENTITY_RETURN_PATH } from './utils/identity-return';
import companiesRoutes from './routes/companies';
// ★ 2026-10-04 선불 요금제 이용 기간(docs/2026-10-04-prepaid-plan-term-design.md) — 고객·슈퍼관리자 라우터
import { customerRouter as planTermCustomerRoutes, adminRouter as planTermAdminRoutes } from './routes/plan-term';
// ★ D219+ Part 2 (2026-05-27): Onboarding Wizard 7 step endpoints
import onboardingRoutes from './routes/onboarding';
import helpRoutes from './routes/help';
import agencySendRoutes from './routes/agency-send';
import agencyApproveRoutes from './routes/agency-approve';  // ★ 2026-08-25 링크 승인 (무인증)
import agencyUnlockRoutes from './routes/agency-unlock';  // ★ 2026-12-10 C183 잠긴 첨부 암호 넣기 링크(무인증 · 직원 메일)
import chargeApproveRoutes from './routes/charge-approve';  // ★ 2026-08-28(3) 충전 승인 링크 (무인증)
import { startAgentChargeReconciler } from './utils/agent-charge-reconciler';  // ★ 2026-08-29 충전 주문 대사 워커
import { startAgentFillBalanceWorker } from './utils/agent-fill-balance';  // ★ 2026-11-20 C147 충전 내역 반영 뒤 잔액 기록
import salesOutreachRoutes from './routes/sales-outreach'; // ★ 2026-08-24 AI 영업 아웃리치 (슈퍼관리자 ceo 전용 · docs/2026-07-31-ai-sales-outreach-design.md §15)
import outreachPublicRoutes from './routes/outreach-public'; // ★ 2026-08-24 아웃리치 공개 샘플 페이지(무인증 · noindex · 만료)
import { unsubscribeRouter as outreachUnsubscribeRoutes } from './routes/outreach-public'; // ★ 2026-09-23 담당자 직접 발송 수신거부(무인증 · GET 확인 · POST 기록)
import { startAgencySendWorker } from './utils/agency-send-worker';
import { startSnsTokenWorker } from './utils/sns-token-worker';   // ★ 2026-09-20 SNS 토큰 갱신(S1)
import { startSnsPublishWorker } from './utils/sns-publish-worker';       // ★ 2026-09-21 SNS 발행(S3)
import { startSnsReconcileWorker } from './utils/sns-reconcile-worker';   // ★ 2026-09-21 SNS 대조(S3)
import { startAgencySendMailWorker } from './utils/agency-send-mail-worker';
import { startSalesOutreachSweeper } from './utils/sales-outreach-sweeper'; // ★ 2026-08-24 아웃리치 sweeper
// ★ D219+ Part 2 후속 (2026-05-27): 일일 인사이트 API (Performance 카드 + 메일 양쪽 활용)
import insightRoutes from './routes/insight';
import benchmarkRoutes from './routes/benchmark';   // ★ 2026-11-13 C133 F3 업종 평균 비교
import { startBenchmarkWorker } from './utils/performance-benchmark';   // ★ 2026-11-13 C133 F3 업종 평균 야간 스냅숏
import { startInflowOriginRefresher } from './utils/short-url';   // ★ 2026-11-22 C156 문자 링크 유입 표식의 등록 도메인 기억
import { startSendLedgerRollupWorker } from './utils/send-ledger-rollup';   // ★ 2026-11-22 C154 발송 원장 굴리기(통신사별 성공률 · 묶음별 성과)
import productInsightRoutes from './routes/product-insight';   // ★ 2026-11-13 C133 F2 성과리포트 「상품 · 검색어」
import { startProductSignalWorker } from './utils/product-signal';   // ★ 2026-11-13 C133 F2 상품 신호 야간 계산
import campaignSplitRoutes from './routes/campaign-split';   // ★ 2026-11-14 C133 F4 나눠 보내기
import { startCampaignSplitWorker } from './utils/campaign-split-worker';   // ★ 2026-11-14 C133 F4 나눠 보내기 워커(1분)
import inboundSmsRoutes from './routes/inbound-sms';   // ★ 2026-11-14 C133 F5 답장 상담 수신 입구(머리 열쇠 · ENV 가 비면 404)
import inboxRoutes from './routes/inbox';   // ★ 2026-11-14 C133 F5 답장 상담 고객사 상담함
import adminInboundRoutes from './routes/admin-inbound';   // ★ 2026-11-14 C133 F5 답장 상담 운영자(번호 · 미배정함)
import { startInboundWorker } from './utils/inbound-worker';   // ★ 2026-11-14 C133 F5 답장 상담 워커(1분)
import plansRoutes from './routes/plans';
import proposalRoutes from './routes/proposal'; // ★ 2026-11-16 C136 제안 페이지 · 제작 대행 체험
import customersRoutes from './routes/customers';
import campaignsRoutes from './routes/campaigns';
import resultsRoutes from './routes/results';
import uploadRoutes from './routes/upload'
import unsubscribesRoutes from './routes/unsubscribes';
import addressBooksRoutes from './routes/address-books';
import balanceRoutes from './routes/balance';
// ★ 2026-07-27 §5-4: 에이전트 충전 요청(고객사 창구) — 잔액 증액은 §5-3 슈퍼관리자 경로에서만
import agentChargeOrdersRoutes from './routes/agent-charge-orders';
// ★ 2026-08-12 마케팅 플래너 Phase 1 (설계서 = docs/2026-08-12-ax-marketing-planner-design.md)
import marketingPlannerRoutes from './routes/marketing-planner';
import marketingDiagnosisRoutes from './routes/marketing-diagnosis';
import marketingDiagnosisPublicRoutes from './routes/marketing-diagnosis-public';
import introPublicRoutes from './routes/intro-public'; // ★ 2026-10-07 공개 소개 페이지 방문 · 시연 요청(무인증)
import jbnPublicRoutes from './routes/jbn-public'; // ★ 2026-11-18 C144 JBN 전용 페이지 요금 · 신청(무인증)
import { startJbnRetentionWorker } from './utils/jbn'; // ★ 2026-11-18 C144 신청 보관 기한(90일 IP · 1년 삭제)
import publicVisitsRoutes from './routes/public-visits'; // ★ 2026-11-19 C145 공개 페이지 방문 기록(무인증 · 등록된 페이지만)
import { startPublicVisitRetentionWorker } from './utils/public-visits'; // ★ 2026-11-19 C145 방문 기록 보관 기한(90일)
import marketingDiagnosisAdminRoutes from './routes/marketing-diagnosis-admin';
// ★ D184 (2026-05-20): 이니시스 표준결제 라우트 (레거시 invitobiz.com → 한줄로 이전)
import paymentsRoutes from './routes/payments';
import testContactsRoutes from './routes/test-contacts';
import billingRoutes from './routes/billing';
// ★ 2026-07-28 거래내역서 공개 확인 페이지 (토큰 인증 — 컨펌·이의신청)
import invoicePublicRoutes from './routes/invoice-public';
import pitchPublicRoutes from './routes/pitch-public'; // ★ 2026-12-02 임시 공개 페이지(영업 자료 · 열람 감시 · 무인증)
import adminPitchRoutes from './routes/admin-pitch'; // ★ 2026-12-03 맞춤 제안 주소 만들기(슈퍼관리자 · AI 영업 허용 계정)
import { teamPitchViewRoutes, teamPitchUserRoutes, teamPitchAdminRoutes } from './routes/team-pitch'; // ★ 2026-12-16 Team 한줄로 제안 페이지(업체별 메뉴 · 열람 통제)
import adminSyncRoutes from './routes/admin-sync';
import adminRoutes from './routes/admin';
import smsTemplatesRoutes from './routes/sms-templates';
import internalAlertRoutes from './routes/internal-alert'; // ★ D145 (2026-05-07): 시스템 알림 SMS (localhost 전용)
import { teamProxyAuthRoutes, teamProxyItemRoutes, teamHandoffRoutes } from './routes/team-proxy'; // ★ 2026-12-03 Team 대리 접속(설계서 team-hanjullo §25-5)
import { teamBridgeInternalRoutes, teamBridgeAdminRoutes } from './routes/team-bridge'; // ★ 2026-11-26 Team 한줄로 다리(같은 서버 Team 서버 전용 · 슈퍼관리자 스위치)
import bitoSyncRoutes from './routes/bito-sync'; // ★ 2026-11-24 B-1124-3 비토엔진 발신번호 거울 입구(토큰 + 출발지 · ENV 없으면 503)
import mmsImagesRoutes from './routes/mms-images';
import spamFilterRoutes from './routes/spam-filter';
import sendChecksRoutes from './routes/send-checks'; // ★ 2026-09-25 직접발송 보내기 전 점검(맞춤법 월 5회 · 스팸 체험 현황)
import analysisRoutes from './routes/analysis';
import autoCampaignsRoutes from './routes/auto-campaigns';
import savedSegmentsRoutes from './routes/saved-segments';
import targetsRoutes from './routes/targets';
import campaignAgencyRoutes from './routes/campaign-agency'; // ★ 2026-07-09 CRM 캠페인 대행 (비즈니스+ 전용)
// ★ D130: IMC 알림톡/브랜드메시지 관리
import alimtalkRoutes from './routes/alimtalk';
// ★ 2026-07-20 Track C M2: 게이트웨이 알림톡 매핑 관리 (super_admin 전용)
import gatewayTemplatesRoutes from './routes/gateway-templates';
// ★ 2026-07-20 Track D 접점: PAY(엔진) 고객 ↔ 회사 매핑 시드 (super_admin 전용)
import payMappingsRoutes from './routes/pay-mappings';
// ★ D172 (2026-05-19): 한줄로 CDP — 자사몰 sync API (identify/event/order/bulk-import)
import cdpRoutes from './routes/cdp';
import { serveSdkFile, SDK_FILE_PATHS } from './utils/sdk-serve';
// ★ D172-B (2026-05-19): 카페24 OAuth + Webhook receiver
import cafe24Routes, { cafe24CallbackRouter } from './routes/cafe24';
// ★ D178 (2026-05-19): 네이버 스마트스토어 (커머스 API) OAuth + Webhook
import naverCommerceRoutes from './routes/naver-commerce';
import imwebRoutes, { imwebCallbackRouter } from './routes/imweb';
// ★ 2026-06-18: 고도몰(NHN커머스) BYO-키 폴링 커넥터
import godoRoutes from './routes/godo';
// ★ 2026-09-14 우커머스(워드프레스) — REST 키 주기 수집 + 기본 웹훅 수신(몰별 행)
import woocommerceRoutes from './routes/woocommerce';
import snsRoutes, { snsPublicRouter } from './routes/sns';   // ★ 2026-09-20 SNS 게시(S1)
import makeshopRoutes from './routes/makeshop';
// ★ 2026-06-25 (gap 7): CDP Provider 등록 단일 출처 — routes import 부수효과 의존 제거
import { registerAllProviders } from './utils/register-providers';
// ★ D180 (2026-05-19): Email 채널 (SendGrid Web API v3)
import emailRoutes from './routes/email';
import shortUrlRoutes from './routes/short-url';  // D183: 단축 URL redirect (/c/:hash) — 공개 endpoint
import journeyPausePublicRouter from './routes/journey-pause-public';
import managerBoardPublicRouter from './routes/manager-board-public';  // ★ 2026-11-02 엔진 재설계 E5 — 담당자 상황판(무인증 · 읽기 전용 · /api/manager-board/*)
import { startWeeklyDigestWorker } from './utils/manager-weekly-digest';  // ★ 2026-11-02 E4-2 월요일 주간 요약  // ★ D218+ · 2026-10-18 여정 즉시 정지 링크 — 공개 endpoint (/api/journey-pause/*)
import autosendStopPublicRouter from './routes/autosend-stop-public';  // ★ 2026-10-18 자동마케팅 예고 문자 멈춤 링크 — 공개 endpoint
import sendPolicyRouter from './routes/send-policy';   // ★ 2026-10-25 원장 #40 서버 발송 규칙 값(무인증 · 화면이 숫자를 박지 않게)
import plannerRecheckPublicRouter from './routes/planner-recheck-public';  // ★ 2026-10-18 플래너 당일 재확인 링크 — 공개 endpoint
import { startAutoCampaignScheduler } from './utils/auto-campaign-worker';
import { ensureMonthlyLogTables } from './utils/sms-queue';
import { startSpamTestQueueWorker } from './utils/spam-test-queue';
import { startSpamProbeWorker } from './utils/spam-probe';
import { startSpamFixWorker } from './utils/spam-fix/fix-run';   // ★ 2026-12-22 C202 스팸 문안 고치기(시험 글 묶음 · 이어 돌리기)
import spamFixRoutes from './routes/spam-fix';
import { startAlimtalkScheduler } from './utils/alimtalk-jobs';
// ★ D218+ (2026-05-26) 여정 발송 2시간 전 담당자 알림 + 7일 KPI 학습 worker
import { startJourneyPretestNotifierWorker } from './utils/journey-pretest-notifier-worker';
import { startWeeklyStepCheckWorker } from './utils/journey-weekly-check';   // ★ 2026-11-02 주간 회사 묶음 스팸 검사(설계서 3-9)
import { startAiMemoryAccumulatorWorker } from './utils/ai-memory-accumulator-worker';
import { startCopyLabelSweeperWorker } from './utils/copy-label-sweeper';
import { startPayIngestMonitor } from './utils/pay-ingest-monitor';
// ★ CT-17: 30일 PRO 무료체험 자동 강등 Cron (2026-04-22)
import { startTrialDowngradeWorker } from './utils/trial-downgrade-worker';
import { startFreeMessagingGrantWorker } from './utils/free-messaging-grant-worker';
import { startPlanTermWorker } from './utils/plan-term';
// ★ 2026-07-28 세금계산서 상태 전이 워커 (pending→due, confirmed·due→ready. 팝빌 연동 전 = ready 정지)
import { startTaxbillWorker } from './utils/taxbill-worker';
// ★ 2026-07-30: 팝빌 세금계산서 웹훅 (공개 — 팝빌 서버 POST 수신)
import popbillWebhookRouter from './routes/popbill-webhook';
// ★ D219+ Part 2 (2026-05-27): AI 오퍼레이션 30일 무료체험 자동 만료 Cron (매일 04:00 KST 로그)
import { startAiOperatorTrialExpireWorker } from './utils/ai-operator-trial-expire-worker';
// ★ D219+ Part 2 (2026-05-27): Wizard 종결 회사 매일 9시 인사이트 메일 (1시간 cron)
import { startDailyInsightMailer } from './utils/daily-insight-mailer';
// ★ D151 (2026-05-11): 캠페인 결과 자동 sync 워커 (5분 주기, 환불 누락 영구 차단)
import { startCampaignSyncWorker } from './utils/campaign-sync-worker';
// ★ D153 (2026-05-13): MySQL 진실 원천 환불 sweep 워커 (5분 주기, PG fail_count 의존 X 뿌리뽑기)
import { startMysqlRefundSweeper } from './utils/mysql-refund-sweeper';
// ★ D176 (2026-05-19): Continuous Agentic Operator — 매일 09:00 KST 활성 Operator 제안서 박는 worker (5분 주기 due check)
import { startContinuousOperatorScheduler } from './utils/continuous-operator';
// ★ D187 (2026-05-20): Journey Builder Lite — 5분 주기 due execution 처리 + 5분 주기 trigger 매칭
import { startJourneyExecutor } from './utils/journey-executor';
import { startJourneyTriggerWatcher } from './utils/journey-trigger-watcher';
import { startTwoDoorTransitionWorker } from './utils/two-door-transition';   // ★ 2026-11-04 C99
import { startJourneyAnchorScheduler } from './utils/journey-anchor-scheduler';
// ★ D197 (2026-05-22) Phase B-2: Predictive Suite — 1시간 주기 cron + 회사 customer 예측 점수 자동 갱신
import { startPredictiveWorker } from './utils/predictive-worker';
// ★ D210+ Phase 3 (2026-05-23 Harold 명시): 자동 재진입 worker — 6시간 주기 + 회사 admin 명시 활성 정합 (default OFF)
import { startJourneyReentryWorker } from './utils/journey-reentry-worker';
// ★ D217+ (2026-05-26 Harold 명시 진단 정정): 카카오 templateCode 동기화 worker — 30분 주기
//   옛 D147 영역 = 검수 통과 후 진정 카카오 templateCode 영역 = 한줄로 안 동기화 누락 사고 (8건 100%) 영구 정정
import { startKakaoTemplateSyncWorker } from './utils/kakao-template-sync-worker';
// ★ 2026-07-20 Track C M2: 게이트웨이 매핑 동기화 워커 — 적재 5분·푸시 1분·대조 6h.
//   이중 env 게이트(GATEWAY_TMPL_SYNC_ENABLED·GATEWAY_TMPL_54_ENABLED 기본 false) — 배포≠가동
import { startGatewayTemplateMappingWorker } from './utils/gateway-template-mapping-worker';
// ★ D227+ (2026-05-28 영업팀장 박성용 신고 fix): 예약 캠페인 자동 정리 worker — 1분 cron
//   옛 흐름 = 응답 영역 직전 동기 호출 → 6만건 안 30~40초 사고 → 백그라운드 영역 분리
import { startScheduledCleanupWorker } from './utils/scheduled-cleanup-worker';
// ★ 대량 발송 파이프라인 (2026-05-30): direct-send-worker — staging 청크 발송 + 진행률 (5초 주기)
import { startDirectSendWorker } from './utils/direct-send-worker';
import { failOrphanedJobsOnBoot } from './utils/full-analysis-job';
// ★ 2026-06-11: 취소 잔존 큐 안전망 — 취소됐는데 발송 큐에 남은 행 자동 삭제 (에이치피오 사고 재발 차단)
import { startCancelledQueueSweeper } from './utils/cancelled-queue-sweeper';
// ★ 2026-06-17: 만료 발송요청 안전망 — rsv1=3(서버전송요청완료) 2일+ 결과없음 미발송 발송 차단 (시세이도 늦은 발송 사고 차단)
import { startExpiredPendingSweeper } from './utils/expired-pending-sweeper';
import { startEmailSendSweeper } from './utils/email-send-sweeper';
import { startAiUsageThresholdAlertWorker } from './utils/ai-usage-threshold-alert';
// ★ 2026-06-14: DM 마감 추첨 워커 (1분 주기) — lucky_draw draw_at 도래 시 등급별 랜덤 추첨
import { startDmDrawWorker } from './utils/dm/dm-draw-worker';
// ★ 2026-06-10: CDP webhook 실패 재처리 + unified profile 자동 재계산
import { startCdpWebhookRetryWorker } from './utils/cdp-webhook-retry-worker';
import { startCdpProfileRecomputeWorker } from './utils/cdp-profile-recompute-worker';
// ★ 2026-08-10: 고도몰 주기 수집 (30분) — 웹훅이 없는 몰이라 당겨오지 않으면 연결 후 신규 주문이 영영 안 들어온다
import { startGodoSyncWorker } from './utils/godo-sync-worker';
import { startCafe24ReconcileWorker } from './utils/cafe24-webhook-reconcile-worker';   // ★ 2026-12-05 C178 빠진 웹훅 보완 · 회원 가져오기(10분)
import { startTokenKeepaliveWorker } from './utils/integration-token-worker';
import { warnIfSecretBoxKeyMissing } from './utils/secret-box';
import { startMallWatchWorker } from './utils/mall-watch-worker';
import { startWoocommerceSyncWorker } from './utils/woocommerce-sync-worker';
import { logMallConsentGate } from './utils/mall-consent';
// ★ 2026-06-13: 시스템 크리티컬 감지 워커 (발송 큐 지연 정체 + 싱크에이전트 중단 → 운영자 문자 통지)
import { startSystemMonitorWorker } from './utils/system-monitor-worker';
import { startPassAlertFlusher } from './utils/system-alert';
import { startAlertDigest } from './utils/alert-digest';
// ★ 2026-07-05: 발송 피로도 보호 — send_fatigue_daily 45일 초과 버킷 프루닝 (6시간 주기)
import { startFatiguePruneWorker } from './utils/fatigue-guard';
// ★ 2026-09-28 한줄로 V2 차수 4 — 보관 기한 정리(로그 13개월 · 임시·작성 중 · 파일) 하루 1번
import { startRetentionSweeper } from './utils/retention-sweeper';
// ★ 2026-08-13 마케팅 플래너 실행·대조 워커 (Phase 3·4)
import { startPlannerExecutor } from './utils/planner-executor';
import { startPlannerReconcileWorker } from './utils/planner-reconcile';
// ★ 2026-07-19: P4 이미지 스튜디오 temp 산출물 7일 스윕 (1일 주기)
import { startStudioTempSweeper } from './utils/studio-temp-sweeper';
// ★ 2026-09-26 전수점검 S1-H08: 발송 스테이징 미연결 적재분 정리 (1시간 주기 · KST 01~03시만 · 03시 백업 전 · 24시간 지난 것)
import { startStagingSweeper } from './utils/staging-sweeper';

// 공용 관리 라우트 (슈퍼관리자 + 고객사관리자)
import manageUsersRoutes from './routes/manage-users';
import manageCallbacksRoutes from './routes/manage-callbacks';
import manageScheduledRoutes from './routes/manage-scheduled';
import manageStatsRoutes from './routes/manage-stats';
import senderRegistrationRoutes from './routes/sender-registration';

// ★ 모바일 DM 빌더 (한줄로 AI 프로 기능 — hanjulDM 분리 후 한줄AI 본진 자체 유지)
import { dmPublicRouter, dmRouter } from './routes/dm';

// ★ 2026-07-08 행사 캠페인 — 이미지 판독(vision) + 3채널 생성 초안 DB 임시 보관(소멸 방지)
import { eventCampaignRouter } from './routes/event-campaigns';

// ★ 2026-07-14 디자인 4.0 — 정예 골든 템플릿 조회 (design-core 컴파일, 읽기 전용)
import { designTemplatesRouter } from './routes/design-templates';
import { lineTemplatesRouter } from './routes/line-templates';   // ★ 2026-10-17 한 줄 템플릿 캠페인

// ★ 2026-07-08 연동 몰 상품 조회 (DM 상품 슬라이드 자동 채우기 — 카페24·네이버 raw preview 실측부터)
import { mallProductsRouter } from './routes/mall-products';

// ★ 2026-07-18 P3 에셋 라이브러리 — 회사별 이미지 소재 저장소 (cdp_assets)
import { assetsRouter } from './routes/assets';

// ★ 2026-07-19 P4 AI 이미지 스튜디오 — 상품 누끼 → AI 배경 → 서버 합성 → 라이브러리
import imageStudioRouter from './routes/image-studio';
import videoCfRouter from './routes/video-cf';   // ★ 2026-12-07 §26-8 숏츠 CF
import eventPagesRouter from './routes/event-pages';   // ★ 2026-12-21 C199 행사 페이지 스튜디오
import { startVideoCfWorker } from './utils/video-cf-jobs';
import audioStudioRouter from './routes/audio-studio';   // ★ 2026-12-28 C214 음원 스튜디오
import { startAudioStudioWorker } from './utils/audio-studio';
import { viralRouter, viralAdminRouter } from './routes/viral';   // ★ 2026-12-07 §26-9 바이럴 작업지시서 · 업체 원장
import { startViralMailWorker } from './utils/viral-mail';

// ★ D145 P0 (2026-05-07): 슈퍼관리자 로그인 차단 관리
import loginBlocksRoutes from './routes/admin/login-blocks';
import adminOpsRecordsRoutes from './routes/admin-ops-records';   // ★ 2026-10-03 운영 기록 대장(전송자격인증 3.1 ④ · 3.3 · 4.3)

// ★ D152 (2026-05-12): 전단AI(hanjulDM) 완전 분리 — flyer 관련 라우트/유틸/미들웨어 모두 hanjulDM/으로 이전됨.
//    여기서는 import/마운트/워커 시작 라인 모두 제거. 한줄AI는 hanjulDM 코드 의존 0건.

// DB 연결
import './config/database';
import { LIMITS } from './config/defaults';

const app = express();
// ★ trust proxy: 'loopback'(127.0.0.1)만 신뢰 → Nginx가 앞단에 있어 여기만 허용
//   이전 true 설정은 모든 프록시 신뢰로 X-Forwarded-For 헤더 위조 시 rate limit 우회 가능
app.set('trust proxy', 'loopback');
const PORT = process.env.PORT || 3000;

// ★ 모바일 DM 공개 뷰어 — helmet 전에 마운트 (인라인 스크립트 필요)
app.use('/api/dm/v', dmPublicRouter);

// ★ 2026-07-28 거래내역서 공개 확인 페이지 — DM 뷰어와 같은 이유로 helmet 전에 마운트.
//   (Codex 1R HIGH 수용: helmet 뒤에 두면 CSP script-src가 페이지 인라인 스크립트를 막아
//    컨펌·이의신청 버튼이 동작하지 않는다.) 전역 json 파서보다도 앞이라 라우터가 자체 파서를 쓴다.
app.use('/api/invoice-view', invoicePublicRoutes);

// ★ 2026-12-02 임시 공개 페이지(영업 자료 · 열람 감시) — 위와 같은 이유로 helmet 전에 마운트.
//   발표 페이지가 인라인 스크립트(넘기기)와 파일 안에 넣은 글꼴 · 그림을 쓴다. 응답 정책은 라우터가 직접 건다(utils/watch-alert.ts PITCH_RESPONSE_HEADERS).
app.use('/api/pitch', pitchPublicRoutes);
// ★ 2026-12-16 Team 한줄로 제안 페이지 내주기(1분짜리 한 번 쓰는 주소 · 같은 응답 정책 · GET 뿐) — 위와 같은 이유로 helmet 전
app.use('/api/team-pitch/view', teamPitchViewRoutes);

// ★ 2026-09-20 SNS 승인 복귀·권한 회수 콜백 — 위 둘과 같은 이유로 helmet 전에 마운트.
//   복귀 HTML 이 인라인 스크립트로 부모 창에 신호를 보내므로 CSP 뒤에 두면 창이 안 닫힌다.
//   여기서 안 잡히는 경로는 next() 로 흘러 아래 인증 라우터가 받는다.
app.use('/api/sns', snsPublicRouter);

// ★ 2026-10-03 본인확인 인증 창 복귀 — helmet 전에 마운트.
//   인증기관 창이 팝업에서 이 주소로 돌아와 부모 창에 결과를 넘긴다. helmet 의 창 격리 정책(COOP)이 붙으면
//   부모 창과의 연결이 끊겨 결과를 넘길 수 없다. 이 응답은 자기 정책(nonce 스크립트 하나만 허용)을 직접 건다.
//   이 경로만 받는다 — 나머지 /api/auth 는 아래 인증 라우터가 받는다.
app.use(IDENTITY_RETURN_PATH, identityReturnRoutes);

// 미들웨어
app.use(helmet());

// ★ 2026-07-08 SDK 서빙(공개) — 몰 스토어프론트가 교차출처로 로드한다. ★ 2026-12-29 B-1229-2 출처 검사(아래 cors)보다 앞 · 주소와 까닭 = utils/sdk-serve.ts
app.get(SDK_FILE_PATHS, serveSdkFile);

// ★ CORS 화이트리스트 — CORS_ORIGIN 환경변수의 도메인만 허용 (운영)
// 안전장치: CORS_ORIGIN 미설정이면 기존 동작(전면 허용) 유지 → 서비스 무중단 보장
//   운영 배포 후 .env에 운영 도메인을 명시적으로 추가하면 자동으로 strict 모드 전환
const corsAllowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
if (corsAllowedOrigins.length === 0) {
  console.warn('[CORS] CORS_ORIGIN 미설정 — 전 origin 허용 중. 운영 배포 시 .env에 운영 도메인 추가 필수');
}
// ★ 브라우저 SDK가 고객사 도메인에서 직접 호출하는 CDP 경로 (Origin reflect 허용)
//   2026-06-10 확장: /ingest 단독 → 인앱/웹푸시/여정 변이 트래킹 포함.
//   이전에는 /ingest 외 경로가 CORS 화이트리스트에 막혀 인앱 메시지 표시가 고객 사이트에서 불가능했다.
//   실 보안 경계는 각 endpoint 인증(public key + 등록 도메인 검증)이며 CORS는 통로만 연다.
const CDP_BROWSER_CORS_RE = /^\/api\/cdp\/(ingest|inapp\/active|inapp\/track|push\/vapid-public-key|push\/subscribe|push\/unsubscribe|journey-variants\/[^/]+\/track)$/;

// ★2026-09-02 PG 결제창 callback — 이니시스 결제창(stdpay.inicis.com 등)이 카드 인증을 마친 뒤
//   사용자 브라우저의 form POST navigation으로 되돌아오는 자리다. 그 요청에는 Origin 헤더가 붙는데
//   화이트리스트에 없어 아래 분기가 예외를 던졌고, 전역 에러 핸들러가 500 JSON을 반환해
//   카드결제가 리턴 단계에서 끊겼다(2026-09-02 3건 연속 실패 · BUGS B-0902-2).
//   CORS_ORIGIN이 비어 있던 동안은 전면 허용으로 통과하다가 값이 채워져 strict로 전환되며 막혔다.
//   여기서 origin false = 허용 헤더를 붙이지 않고 요청만 통과시킨다(cors lib: originCallback null → next()).
//   응답을 읽지 않고 그 페이지로 이동하는 navigation이라 헤더가 필요 없고, urlencoded simple request라
//   preflight도 없다. ⛔ CORS_ORIGIN에 PG 도메인을 넣는 방식으로 바꾸지 말 것 — PG 도메인은 PC·모바일·
//   카드사 인증 흐름마다 갈려 목록이 언제든 다시 새고, 그때마다 결제가 죽는다.
//   ⛔ 이 통과를 경로 없이 전역으로 넓히지도 말 것 — 무인증 공개 라우트까지 외부 사이트의 form POST에
//   열린다(Codex 1R high). 통과는 이 두 경로로만 한정한다.
//   [정규식 집합 = 라우팅 집합] 이 상수의 계약은 "Express가 결제 핸들러로 보내는 경로 집합과 정확히
//   같을 것"이다. 한쪽만 좁으면 그 형태가 예외를 놓쳐 다시 500이 나고, PG나 프록시가 경로 표기를
//   바꾸는 순간 이번 장애가 그대로 재현된다(Codex 2R·3R medium).
//   payments 라우터는 Router()를 옵션 없이 만들고 app에도 strict·case sensitive routing 설정이 없어
//   /inicis/return/ 과 /inicis/Return 도 같은 핸들러로 간다 → i 플래그와 \/? 로 받는다.
//   \/{1,2} = 마운트 경계 슬래시. express 4.22.1 실측 — app.use('/api/payments')가 end:false라
//   /api/payments//inicis/return 은 마운트가 슬래시 하나를 소비해 핸들러까지 가지만 req.path에는
//   중복 슬래시가 그대로 남는다. 삼중 이상과 다른 자리의 중복(/api//payments · /inicis//return)은
//   핸들러에 도달하지 않으므로 여기서도 받지 않는다.
const PG_CALLBACK_CORS_RE = /^\/api\/payments\/{1,2}inicis\/(?:return|close)\/?$/i;

app.use(cors((req, cb) => {
  if (CDP_BROWSER_CORS_RE.test(req.path)) {
    cb(null, {
      origin: true,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-Hanjullo-Key', 'X-Hanjullo-Schema-Version', 'X-Hanjullo-SDK-Version'],
      credentials: false,
      maxAge: 86400,
    });
    return;
  }
  if (PG_CALLBACK_CORS_RE.test(req.path)) {
    cb(null, { origin: false });
    return;
  }
  const origin = req.headers.origin as string | undefined;
  if (corsAllowedOrigins.length === 0) return cb(null, { origin: true, credentials: true }); // fallback: 전면 허용
  if (process.env.NODE_ENV !== 'production') return cb(null, { origin: true, credentials: true });
  if (!origin) return cb(null, { origin: true, credentials: true }); // curl / same-origin / server-to-server
  if (corsAllowedOrigins.includes(origin)) return cb(null, { origin: true, credentials: true });
  cb(new Error(`CORS blocked: ${origin}`));
}));

app.use(morgan('dev'));

// ★ 2026-06-10: CDP/자사몰 공개 endpoint 과다 호출 차단 (IP당 분 600회 — webhook 폭주/무차별 시도 완화)
const cdpPublicLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: '요청이 너무 잦습니다. 잠시 후 다시 시도해주세요.', code: 'RATE_LIMITED' },
});
app.use(['/api/cdp/ingest', '/api/cdp/webhook', '/api/cafe24/webhook', '/api/naver-commerce/webhook', '/api/imweb/webhook', '/api/woocommerce/webhook'], cdpPublicLimiter);

// ★2026-08-30 보안 보강 C5 — 무로그인 승인류(충전·대행발송)와 단축 URL 리다이렉트에 IP당 리미터.
//   토큰은 서명이라 추측이 안 되고 단축 해시도 62^8이지만, 무제한 시도 자체를 두지 않는 방어 깊이다.
//   승인류 = 사람이 문자에서 열어 버튼 몇 번이면 끝(분 30이면 넉넉) / 단축 클릭 = 통신사 공유 IP(CGNAT)
//   뒤에 실사용자가 여럿이라 cdp 공개 축과 같은 분 600(마케팅 클릭을 막으면 안 된다 — 좁히려면 실측 후).
//   ⛔ 두 승인류는 버킷을 **따로** 둔다(Codex 지적 수용) — 한 인스턴스를 공유하면 공유 IP(사무실 NAT)에서
//   한쪽의 소나기가 다른 쪽의 급한 승인까지 막는다. 같은 설정·다른 인스턴스 = 다른 버킷.
const approveLimiterOpts = {
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: '요청이 너무 잦습니다. 잠시 후 다시 시도해주세요.', code: 'RATE_LIMITED' },
} as const;
app.use('/api/agency-approve', rateLimit({ ...approveLimiterOpts }));
app.use('/api/agency-unlock', rateLimit({ ...approveLimiterOpts })); // ★ 2026-12-10 C183 암호 넣기 링크(무인증 · 버킷 따로)
app.use('/api/charge-approve', rateLimit({ ...approveLimiterOpts }));
app.use('/api/journey-pause', rateLimit({ ...approveLimiterOpts }));
app.use('/api/manager-board', rateLimit({ ...approveLimiterOpts })); // ★ 2026-11-02 담당자 상황판(무인증 · 버킷 따로) // ★ 2026-10-18 여정 정지 링크(무인증 · 버킷 따로)
app.use('/api/planner-recheck', rateLimit({ ...approveLimiterOpts })); // ★ 2026-10-18 플래너 당일 재확인 링크(무인증 · 버킷 따로)
app.use('/api/autosend-stop', rateLimit({ ...approveLimiterOpts })); // ★ 2026-10-18 자동마케팅 예고 문자 멈춤 링크(무인증 · 버킷 따로)
const shortUrlLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: '요청이 너무 잦습니다. 잠시 후 다시 시도해주세요.',
});
app.use('/c', shortUrlLimiter);
// ★ 2026-09-05 아웃리치 공개 샘플 페이지(무인증 · 사람이 브라우저로 여는 경로라 응답은 HTML) — IP당 분 60(C-4 · 별도 버킷)
const outreachPublicLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>안내</title></head><body style="font-family:sans-serif;padding:40px;text-align:center;color:#333"><p>요청이 너무 잦습니다. 잠시 후 다시 열어주세요.</p></body></html>',
});
// ★ 2026-11-14 C133 F5 답장 상담 수신 입구(무로그인 · 머리 열쇠) — IP당 분 600(공개 축과 같은 수 · 버킷 따로)
app.use('/api/inbound-sms', rateLimit({ windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false, message: { success: false, error: '요청이 너무 잦습니다. 잠시 후 다시 시도해주세요.', code: 'RATE_LIMITED' } }));
app.use('/api/outreach/v', outreachPublicLimiter);
app.use('/api/outreach/u', outreachPublicLimiter); // ★ 2026-09-23 수신거부 경로도 같은 버킷(IP당 분 60)

// ★ D130: IMC 웹훅은 HMAC 검증을 위해 raw body 필요
//    express.json()이 먼저 파싱하면 rawBody 손실되므로 이 경로만 선처리
app.use('/api/alimtalk/webhook', express.raw({ type: '*/*', limit: '10mb' }));
// ★ 2026-06-10: 자사몰 webhook 3경로도 동일 — 전역 json이 먼저 파싱하면 라우트 verify가 실행되지 않아
//    HMAC을 재직렬화 문자열(JSON.stringify)로 계산하던 결함 정정. 서명은 원본 바이트(rawBody) 기준이 정답.
app.use(
  ['/api/cdp/webhook/custom', '/api/cafe24/webhook', '/api/naver-commerce/webhook', '/api/woocommerce/webhook'],
  express.json({ limit: '1mb', verify: (req: any, _res, buf) => { req.rawBody = buf; } })
);
// ★ 2026-08-16 마케팅 진단 공개 축 — 미인증 입력이라 본문 상한 32kb(전역 상한보다 좁게). 라우터 자체는
//   아래 정상 mount 블록에 있다(여기 두면 공통 미들웨어를 건너뛴다 — 설계서 §4-4). 413은 400으로 변환.
app.use('/api/public/marketing-diagnosis', express.json({ limit: '32kb' }));
app.use('/api/public/marketing-diagnosis', (err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && (err.type === 'entity.too.large' || err.status === 413)) {
    return res.status(400).json({ success: false, error: '요청이 너무 큽니다.' });
  }
  return next(err);
});
app.use(express.json({ limit: LIMITS.requestBodySize }));
// ★2026-09-13(3) 대행발송 화면 접수의 본문 상한을 숨기지 않는다(대행 등재분 ④). 명단을 JSON으로 싣는 화면 접수·재접수는
//   본문 상한(50mb · 6열 약 32만 명 실측 계산)에서 막히는데, 종전에는 기본 오류 페이지가 나가 화면이 "접수하지 못했습니다"만 보였다.
//   ⛔ 상한을 올리지 않는다: API 프로세스 힙이 2048MB이고 1700M에서 재시작된다(ecosystem.config.js). 수백 MB 본문을 파싱하면
//   발송 워커가 같은 프로세스에서 멈추거나 재시작된다. 큰 명단은 서버가 파일을 한 번 파싱하는 원스텝·이메일 입구로 받는다.
app.use('/api/agency-send', (err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && (err.type === 'entity.too.large' || err.status === 413)) {
    return res.status(413).json({
      success: false,
      code: 'BODY_TOO_LARGE',
      error: '명단이 커서 화면에서 한 번에 보낼 수 없습니다. 요청서 파일 접수(원스텝)나 이메일 접수로 보내 주세요.',
    });
  }
  return next(err);
});

// ★ 2026-07-17 느린 요청 상시 계측 — 500ms 초과 API 요청을 로깅(경로·소요·회사·상태).
//   이새(13.7만 고객) 대시보드 지연 진단 + 대형 연동사 증가 대비: "무엇이 느린지"를 추측이 아니라
//   PM2 로그로 본다. 쿼리스트링은 남기지 않음(개인정보 URL 파라미터 금지 원칙). 응답 무변경.
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - t0;
    if (ms >= 500 && req.originalUrl.startsWith('/api/')) {
      const path = req.originalUrl.split('?')[0];
      const companyId = (req as any).user?.companyId || '-';
      console.log(`[SLOW ${ms}ms] ${req.method} ${path} company=${companyId} status=${res.statusCode}`);
    }
  });
  next();
});

// 사후 토스트용 — 크레딧 차감이 일어난 요청의 JSON 응답에 _credit 자동 첨부(호출처 무수정).
app.use((_req, res, next) => {
  const orig = res.json.bind(res);
  res.json = ((body: any) => {
    try {
      const ev = getCreditEvent();
      if (ev && !res.headersSent) {
        res.setHeader('X-Credit-Used', String(ev.used));
        res.setHeader('X-Credit-Balance', String(ev.balance));
        res.setHeader('X-Credit-Source', ev.source);
        res.setHeader('Access-Control-Expose-Headers', 'X-Credit-Used, X-Credit-Balance, X-Credit-Source');
      }
    } catch { /* 헤더 첨부 실패는 무시 */ }
    return orig(body);
  }) as any;
  next();
});

app.use('/api/upload/team-handoff', teamHandoffRoutes); // ★ 2026-12-03 Team 대리 접속 넘어온 명단 — /api/upload 보다 앞
app.use('/api/upload', uploadRoutes);
app.use('/api/sync', syncRoutes);
app.use('/api/spam-filter', spamFilterRoutes);
app.use('/api/send-checks', sendChecksRoutes);
// D183 (2026-05-20): 단축 URL redirect — 공개 endpoint (/c/:hash) — SMS/카톡 수신자 클릭 트래킹
app.use('/', shortUrlRoutes);

// 헬스체크
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API 라우트
app.get('/api', (req, res) => {
  res.json({
    message: 'Target-UP API Server',
    version: '1.0.0',
    endpoints: {
      ai: '/api/ai',
      auth: '/api/auth',
      companies: '/api/companies',
      plans: '/api/plans',
      customers: '/api/customers',
      campaigns: '/api/campaigns',
    }
  });
});

// 라우트 등록
app.use('/api/auth/team-proxy', teamProxyAuthRoutes); // ★ 2026-12-03 Team 대리 접속 입장 · 상태 · 끝내기 — /api/auth 보다 앞
app.use('/api/team-proxy', teamProxyItemRoutes);
app.use('/api/team-pitch', teamPitchUserRoutes); // ★ 2026-12-16 Team 제안 페이지 헤더 메뉴 · 한 번 쓰는 주소(로그인 사용자)
app.use('/api/auth', authRoutes);
// ★ 2026-10-04 선불 이용 기간 — /api/companies 보다 먼저(같은 접두어의 구체 경로)
app.use('/api/companies/plan-term', planTermCustomerRoutes);
app.use('/api/companies', companiesRoutes);
app.use('/api/onboarding', onboardingRoutes);
app.use('/api/help', helpRoutes); // ★ 2026-08-22 도움말 봇 · 기능 카탈로그(docs/FEATURE-HELP-CATALOG.md)
app.use('/api/agency-send', agencySendRoutes); // ★ 2026-08-22 대행발송 셀프 접수(docs/2026-08-22-agency-send-design.md)
app.use('/api/agency-unlock', agencyUnlockRoutes); // ★ 2026-12-10 C183 잠긴 첨부 암호 넣기(무인증 · 토큰 = 직원 메일 안 주소)
app.use('/api/agency-approve', agencyApproveRoutes); // ★ 2026-08-25 대행발송 담당자 링크 승인(무인증 · 토큰 = 문자 안 주소)
app.use('/api/charge-approve', chargeApproveRoutes); // ★ 2026-08-28(3) 충전 승인 링크(무인증 · 토큰 = 문자 안 주소)
app.use('/api/manager-board', managerBoardPublicRouter); // ★ 2026-11-02 담당자 상황판(무인증 · 토큰 = 헤더 · 읽기 전용)
app.use('/api/journey-pause', journeyPausePublicRouter); // ★ 2026-10-18 여정 정지 링크(무인증 · 토큰 = 헤더 · 옛 루트 마운트 /journey-pause/:token 폐기 = 화면 라우트와 겹침)
app.use('/api/planner-recheck', plannerRecheckPublicRouter);
app.use('/api/send-policy', sendPolicyRouter);
app.use('/api/autosend-stop', autosendStopPublicRouter); // ★ 2026-10-18 자동마케팅 예고 문자 멈춤 링크(무인증 · 토큰 = 헤더 · 멈추는 일만) // ★ 2026-10-18 플래너 당일 재확인 링크(무인증 · 토큰 = 헤더 · 설계서 2026-10-18 §3-2-4)
app.use('/api/sales-outreach', salesOutreachRoutes); // ★ 2026-08-24 AI 영업 아웃리치(슈퍼관리자 ceo 전용)
app.use('/api/outreach/v', outreachPublicRoutes); // ★ 2026-08-24 아웃리치 공개 샘플 페이지(무인증)
app.use('/api/outreach/u', outreachUnsubscribeRoutes); // ★ 2026-09-23 담당자 직접 발송 수신거부(무인증)
app.use('/api/insight', insightRoutes);
app.use('/api/product-insight', productInsightRoutes);   // ★ 2026-11-13 C133 F2
app.use('/api/inbound-sms', inboundSmsRoutes);   // ★ 2026-11-14 C133 F5 답장 상담 수신 입구(ENV INBOUND_SMS_KEY 가 비면 404)
app.use('/api/inbox', inboxRoutes);   // ★ 2026-11-14 C133 F5 답장 상담 상담함(단계 개방 V3_STAGE_INBOX · 회사 관리자 · 닫힌 회사 = 403)
app.use('/api/campaign-split', campaignSplitRoutes);   // ★ 2026-11-14 C133 F4 나눠 보내기(단계 개방 V3_STAGE_SPLIT · 닫힌 회사 = 403)
app.use('/api/benchmark', benchmarkRoutes);   // ★ 2026-11-13 C133 F3
app.use('/api/plans/proposal', proposalRoutes); // ★ 2026-11-16 C136 — 요금제 라우터보다 먼저(같은 머리 주소 아래의 제안 페이지 주소)
app.use('/api/plans', plansRoutes);
app.use('/api/customers', customersRoutes);
app.use('/api/campaigns', campaignsRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/ai-line', aiLineRoutes);
app.use('/api/ai-memory', aiMemoryRoutes);
app.use('/api/ai-usage', aiUsageRoutes);
app.use('/api/analysis', analysisRoutes);
app.use('/api/v1/results', resultsRoutes);
app.use('/api/unsubscribes', unsubscribesRoutes);
app.use('/api/address-books', addressBooksRoutes);
app.use('/api/balance', balanceRoutes);
// ★ 2026-07-27 §5-4: 에이전트 충전 요청 (고객사 접수 — 요청만, 잔액 무접촉)
app.use('/api/agent-charge-orders', agentChargeOrdersRoutes);
// ★ 2026-08-12 마케팅 플래너 Phase 1 — CRUD·가용성만(승인·차감·발송 없음). 테이블 미생성 시 503 DB_MIGRATION_PENDING
app.use('/api/marketing-planner', marketingPlannerRoutes);
// ★ 2026-08-13 원스텝 AI 컨텐츠 생성(인터뷰형) — 세션·견적·생성 확정. 테이블 미생성 시 503 DB_MIGRATION_PENDING
// ★ 2026-08-16 AI 마케팅 진단(퍼널 A — 인증) — FREE 진단→TRIAL 7일 자동 지급. 테이블 미생성 시 503 DB_MIGRATION_PENDING
app.use('/api/marketing-diagnosis', marketingDiagnosisRoutes);
// ★ 2026-08-16 AI 마케팅 진단(퍼널 B — 미인증 리드). 본문 파서 32kb 한정은 전역 파서 앞에 선배치됨
app.use('/api/public/marketing-diagnosis', marketingDiagnosisPublicRoutes);
// ★ 2026-10-07 공개 소개 페이지(/intro) — 방문 기록 · 시연 요청(무인증 · IP당 한도는 라우터 안)
app.use('/api/public/intro', introPublicRoutes);
app.use('/api/public/jbn', jbnPublicRoutes);
app.use('/api/public/visits', publicVisitsRoutes);
// ★ D184: 이니시스 표준결제 (prepare/return/close/list/detail)
app.use('/api/payments', paymentsRoutes);
app.use('/api/admin/billing', billingRoutes);
app.use('/api/admin/sync', adminSyncRoutes);
// ★ D145 P0: 더 구체적 경로 먼저 등록 (/api/admin 와일드카드 위에)
app.use('/api/admin/login-blocks', loginBlocksRoutes);
app.use('/api/admin/ops-records', adminOpsRecordsRoutes);
// ★ 2026-08-16 신규마케팅진단(ceo 전용 — MARKETING_DIAGNOSIS_VIEWER_IDS) — /api/admin 와일드카드 위
app.use('/api/admin/marketing-diagnosis', marketingDiagnosisAdminRoutes);
// ★ 2026-10-04 선불 이용 기간 슈퍼관리자 — /api/admin 와일드카드 위
app.use('/api/admin/companies/:id/plan-term', planTermAdminRoutes);
app.use('/api/admin/team-bridge', teamBridgeAdminRoutes); // ★ 2026-11-26 Team 한줄로 데이터 주기 스위치 — /api/admin 보다 앞
app.use('/api/admin/team-pitch', teamPitchAdminRoutes); // ★ 2026-12-16 Team 제안 페이지 업체 켜기 · 외부 IP 허용 · 열람 기록(감시 기록 권한) — /api/admin 보다 앞
app.use('/api/admin/pitch', adminPitchRoutes); // ★ 2026-12-03 맞춤 제안 주소(업종 틀 + 업체 이미지 · AI 영업 허용 계정) — /api/admin 보다 앞
app.use('/api/admin/viral', viralAdminRouter);   // ★ 2026-12-07 §26-9 바이럴 업체 원장(슈퍼관리자) — /api/admin 보다 앞
app.use('/api/admin/inbound', adminInboundRoutes);   // ★ 2026-11-14 C133 F5 답장 상담 운영자(슈퍼관리자) — /api/admin 보다 앞
app.use('/api/admin', adminRoutes);
app.use('/api/test-contacts', testContactsRoutes);
app.use('/api/sms-templates', smsTemplatesRoutes);
app.use('/api/internal', internalAlertRoutes); // ★ D145: localhost 전용 시스템 알림
app.use('/internal/team-bridge', teamBridgeInternalRoutes); // ★ 2026-11-26 Team 한줄로 다리 문(루프백 + 서비스 키 · /api 밖)
app.use('/api/bito-sync', bitoSyncRoutes); // ★ 2026-11-24 B-1124-3 비토 동기화 작업자 전용
app.use('/api/mms-images', mmsImagesRoutes);
app.use('/api/auto-campaigns', autoCampaignsRoutes);
app.use('/api/saved-segments', savedSegmentsRoutes);
app.use('/api/targets', targetsRoutes);
app.use('/api/campaign-agency', campaignAgencyRoutes); // ★ 2026-07-09 CRM 캠페인 대행 — 전역 json 파서 뒤 마운트
app.use('/api/cdp', cdpRoutes); // ★ D172: 한줄로 CDP — 자사몰 → 한줄로 sync
// ★ D172-B: 카페24 OAuth callback (authenticate 우회 — 카페24가 브라우저 redirect로 호출) → cafe24Routes보다 먼저 등록
app.use('/api/cafe24', cafe24CallbackRouter);
app.use('/api/cafe24', cafe24Routes);
// ★ D178 / 2026-07-06 재작성: 네이버 커머스 = client_credentials(자격 입력형) — OAuth callback 라우터 폐기
app.use('/api/naver-commerce', naverCommerceRoutes);
// ★ 2026-07-04: 아임웹 OAuth callback (authenticate 우회) → imwebRoutes보다 먼저 등록
app.use('/api/imweb', imwebCallbackRouter);
app.use('/api/imweb', imwebRoutes);
// ★ 2026-07-30: 팝빌 세금계산서 웹훅 (인증 우회 — 팝빌 서버가 POST. 항상 200 "OK" 계약, X-Api-Key 옵션)
app.use('/api/popbill', popbillWebhookRouter);
// ★ 2026-06-18: 고도몰(NHN커머스) BYO-키 폴링 커넥터 (OAuth/Webhook 없음 — callback 라우터 불필요)
app.use('/api/godo', godoRoutes);
// ★ 2026-09-14: 우커머스(워드프레스) — /webhook/:mallId 공개(rawBody 선처리 위 블록) + 관리자 라우트
app.use('/api/woocommerce', woocommerceRoutes);
app.use('/api/sns', snsRoutes);   // ★ 2026-09-20 SNS 게시 — 인증 → 요금제 → ENV 순(설계서 §2-16)
// ★ 2026-07-06: 메이크샵 커머스 API 폴링 커넥터 (client_credentials 자격 입력 — OAuth/webhook 없음)
app.use('/api/makeshop', makeshopRoutes);
// ★ D180: Email 채널 (SendGrid Event Webhook + 회사 admin 캠페인 CRUD/발송)
app.use('/api/email', emailRoutes);
// ★ D130: 알림톡/브랜드메시지 IMC 연동 (발신프로필/템플릿/검수/웹훅/이미지/알림수신자)
app.use('/api/alimtalk', alimtalkRoutes);
// ★ 2026-07-20 Track C M2: 게이트웨이 알림톡 매핑 관리 (super_admin 전용)
app.use('/api/gateway-templates', gatewayTemplatesRoutes);
// ★ 2026-07-20 Track D 접점: PAY 매핑 시드 (super_admin 전용)
app.use('/api/pay-mappings', payMappingsRoutes);
app.use('/api/dm', dmRouter);
// ★ 2026-07-08 행사 캠페인 (이미지 판독 + 생성 초안 임시 보관)
app.use('/api/event-campaigns', eventCampaignRouter);
// ★ 2026-07-14 디자인 4.0 — 정예 골든 템플릿 (3채널 컴파일 조회 전용)
app.use('/api/design', designTemplatesRouter);
app.use('/api/line-templates', lineTemplatesRouter);   // ★ 2026-10-17 템플릿 목록 · 예시(스위치 켠 회사만 · AI 0)
// ★ 2026-07-08 연동 몰 상품 조회 (DM 상품 자동 채우기 — preview 실측)
app.use('/api/mall-products', mallProductsRouter);
app.use('/api/assets', assetsRouter); // ★ 2026-07-18 P3 에셋 라이브러리
app.use('/api/image-studio', imageStudioRouter); // ★ 2026-07-19 P4 AI 이미지 스튜디오
app.use('/api/viral', viralRouter); // ★ 2026-12-07 §26-9 바이럴 작업지시서(AI 존 문 · PDF 내려받기)
app.use('/api/video-cf', videoCfRouter); // ★ 2026-12-07 §26-8 숏츠 CF(엔진 꺼짐 = 준비 중 · 일꾼은 살아 있는 줄만)
app.use('/api/audio-studio', audioStudioRouter); // ★ 2026-12-28 C214 음원 스튜디오(엔진 ENV 없음 = 준비 중)
app.use('/api/spam-fix', spamFixRoutes);   // ★ 2026-12-22 C202 스팸 문안 고치기
app.use('/api/event-pages', eventPagesRouter); // ★ 2026-12-21 C199 행사 페이지(자산 · 내 영상 서명 주소 = 인증 앞 · 그 밖 = 인증 · 요금제 mobile_dm)

// 공용 관리 라우트 (슈퍼관리자 + 고객사관리자)
app.use('/api/manage/users', manageUsersRoutes);
app.use('/api/manage/callbacks', manageCallbacksRoutes);
app.use('/api/manage/scheduled', manageScheduledRoutes);
app.use('/api/manage/stats', manageStatsRoutes);
app.use('/api/sender-registration', senderRegistrationRoutes);

// 404 처리
app.use((req, res) => {
  res.status(404).json({ error: '요청한 리소스를 찾을 수 없습니다.' });
});

// 에러 핸들러
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  // ★ 2026-10-26 S6 — 안전망: 미들웨어 단계의 업로드 · 본문 오류는 그 상태 + 사람 문장(옛: 전부 500 「서버 오류」).
  //   라우트는 uploadGuard 로 그 상한 문장을 낸다 · 여기는 빠진 자리를 받는 바닥이다.
  if (err?.name === 'MulterError') return res.status(400).json({ success: false, error: uploadErrorText(err) });
  if (err?.type === 'entity.too.large') return res.status(413).json({ success: false, error: '보낸 내용이 너무 커요. 더 작게 나눠 다시 시도해 주세요.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ success: false, error: '요청을 읽지 못했어요. 화면을 새로 고친 뒤 다시 시도해 주세요.' });
  console.error('서버 에러:', err);
  res.status(500).json({ error: '서버 오류가 발생했습니다.' });
});

// ============================================================
// 프로세스 레벨 에러 핸들러 (PM2 자동 재시작 연계)
// ============================================================
process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ [unhandledRejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('❌ [uncaughtException]', err);
  // PM2가 자동 재시작하므로 로깅 후 프로세스 종료
  process.exit(1);
});

// 서버 시작
app.listen(PORT, () => {
  console.log('');
  console.log('🚀 ================================');
  console.log(`🚀  Target-UP API Server`);
  console.log(`🚀  Port: ${PORT}`);
  console.log(`🚀  http://localhost:${PORT}`);
  console.log('🚀 ================================');
  console.log('');

  // ★ 2026-06-25 (gap 7): CDP Provider registry 부팅 등록 (cafe24·naver·makeshop·godo·imweb·custom)
  registerAllProviders();

  // ★ D106: 로그 테이블 자동 생성 (당월+다음달 — 202604 미생성 사고 재발 방지)
  ensureMonthlyLogTables().catch(err => console.error('[QTmsg] 로그 테이블 자동 생성 실패:', err));

  // ★ D69: 자동발송 워커 시작 (매 1시간 체크)
  startAutoCampaignScheduler();

  // ★ D78: 스팸테스트 큐 워커 시작 (3초 간격)
  startSpamTestQueueWorker();
  startSpamProbeWorker();   // ★ 2026-11-01 B1-4 — 확인 문자 주기 + 하루 측정(R36)
  startSpamFixWorker();   // ★ 2026-12-22 C202 — 스팸 문안 고치기 일감 이어 돌리기(5초 · 묶음의 차례 = 스팸 검사 줄)

  // ★ D130: 알림톡 배치 스케줄러 (카테고리=매일 03:00 KST, 템플릿상태=5분, 발신프로필=1시간)
  startAlimtalkScheduler();

  // ★ CT-17: 30일 PRO 무료체험 자동 강등 (매일 04:00 KST)
  startTrialDowngradeWorker();

  // ★ 2026-08-05 요금제 무료 메시징 월 지급 (기동 즉시 1회 + 10분 주기 — 지급이 멱등이라 주기가 곧 복구 경로)
  startFreeMessagingGrantWorker();

  // ★ 2026-10-04 선불 요금제 이용 기간 — 만료 정산(자동 결제·잠금)·요금제 정렬(기동 즉시 + 10분 · DDL 전 건너뜀)
  startPlanTermWorker();

  // ★ 2026-11-18 C144 JBN 신청 보관 기한(90일 IP · 1년 행 삭제 · 기동 1분 뒤 + 24시간 · DDL 전 건너뜀)
  startJbnRetentionWorker();

  // ★ 2026-11-19 C145 공개 페이지 방문 기록 보관 기한(90일 · 기동 1분 뒤 + 24시간 · DDL 전 건너뜀)
  startPublicVisitRetentionWorker();

  // ★ 2026-07-28 세금계산서 상태 전이 (5분 주기 — 팝빌 연동 전에는 ready에서 정지)
  startTaxbillWorker();

  // ★ D219+ Part 2 (2026-05-27): AI 오퍼레이션 30일 무료체험 자동 만료 로그 (매일 04:00 KST)
  startAiOperatorTrialExpireWorker();

  // ★ D219+ Part 2 (2026-05-27): Wizard 종결 회사 매일 9시 인사이트 메일 (1시간 cron, 9시 정각만 발송)
  startDailyInsightMailer();

  // ★ D151 (2026-05-11): 캠페인 결과 자동 sync (5분 주기) — fire-and-forget 사용자 진입 의존 → 백그라운드 자동
  startCampaignSyncWorker();

  // ★ 2026-09-28 한줄로 V2 R294: 재시작으로 끊긴 풀분석 작업을 실패로 닫는다(화면 영구 "진행 중" 방지 · 차감은 성공 뒤라 돈 영향 없음)
  void failOrphanedJobsOnBoot().then((n) => { if (n > 0) console.log(`[full-analysis] 끊긴 작업 ${n}건 실패 처리`); });

  // ★ D153 (2026-05-13): MySQL 진실 원천 환불 sweep (5분 주기) — PG fail_count 의존 X
  //   balance_transactions 회계 진실 + MySQL status_code 직접 카운트로 차액 환불 보정
  //   기존 syncCampaignResults가 `target > success+fail` 조건으로 SELECT 누락된 캠페인까지 sweep
  startMysqlRefundSweeper();

  // ★ D218+ (2026-05-26): 여정 발송 2시간 전 담당자 LMS 자동 발송 (5분 cron)
  startJourneyPretestNotifierWorker();
  startWeeklyStepCheckWorker();

  // ★ 2026-08-22 대행발송 셀프 접수 워커 (5분 cron) — 1차 검사·당일 재검사·만료·대조·복구
  //   docs/2026-08-22-agency-send-design.md §4-4. 테이블이 없으면 조용히 넘어간다(마이그레이션 전 안전).
  startAgencySendWorker();

  // ★ 2026-09-20 SNS 토큰 갱신 워커 (6시간 cron) — 설계서 §3-4.
  //   ENV(SNS_COMPANY_IDS)가 비면 시작하지 않는다. 테이블이 없으면 조용히 넘어간다.
  startSnsTokenWorker();

  // ★ 2026-09-21 SNS 발행 워커 (30초 cron) — 설계서 §3-4.
  //   ⛔ 첫 tick 은 대기 건수만 세고 **게시하지 않는다**(배포 직후 밀린 예약이 한꺼번에 나가는 것을 막는 소급 가드 · §2-15).
  startSnsPublishWorker();

  // ★ 2026-09-21 SNS 대조 워커 (30분 cron) — 좌초 회수 · 접수분 확인 · 삭제 감지.
  //   진실이 두 곳(우리 원장 ↔ 플랫폼)이라 안전망 워커를 함께 둔다(6원칙 ③).
  startSnsReconcileWorker();

  // ★ 2026-08-26 대행발송 이메일 접수 워커 (1분 폴링 · POP3S) — 설계서 §18.
  //   AGENCY_MAIL_ENABLED + 계정 ENV가 없으면 부팅 로그 1회만 남기고 시작하지 않는다(회신 없는 접수 금지).
  startAgencySendMailWorker();
  // ★ 2026-12-07 §26-9 누리 받은편지함(1분 POP3S · NURI_MAIL_ENABLED + 계정이 없으면 시작 0 · 업체 원장 주소만 받음)
  startViralMailWorker();
  startAgentChargeReconciler(); // ★ 2026-08-29 링크 승인 건의 fulfilled 수렴을 서버가 소유(화면 폴링 의존 폐기)
  startAgentFillBalanceWorker(); // ★ 2026-11-20 C147 30초 · 62 읽기만 · 표 없음(DDL 전) · 62 미설정 = 조용히 건너뜀

  // ★ 2026-08-24 AI 영업 아웃리치 sweeper (10분 cron) — 좀비 잡 정직 종결 + 만료 산출물 파기.
  //   자동 재시도·발송·재생성 0(설계 §15-6). 테이블 미생성이면 각 순회가 로그만 남기고 넘어간다.
  startSalesOutreachSweeper();

  // ★ D218+ (2026-05-26): 7일 KPI 누적 + ai_company_memory 자동 학습 (1시간 cron)
  startAiMemoryAccumulatorWorker();

  // ★ 2026-10-09 시연 회사 합성 데이터(매일 07:00 KST 이후 1회 · 싱크 수집 경로 루프백) — ENV DEMO_SYNC_API_KEY·DEMO_SYNC_SECRET 이 없으면 시작하지 않는다.
  //   키가 시연 회사 것이 아니면 넣지 않는다(demo-data.ts). 설계서 docs/2026-10-09-demo-company-design.md §8.
  startDemoDataWorker();

  // ★ D176 (2026-05-19): Continuous Operator — 5분 주기 due Operator 체크 + 매일 09:00 KST 제안서 박음
  //   AI 단독 실행 X 영구 원칙 — 제안서만 박고 사용자 승인 대기. ENT 자동 실행 옵션은 default OFF + 임계값 통과 시만
  startContinuousOperatorScheduler();

  // ★ D187 (2026-05-20): Journey Builder Lite — 5분 주기 due execution 발송 + 5분 주기 trigger 매칭
  //   7 표준 여정 (가입/재구매/휴면/장바구니/생일/예약/Custom) + 회사 자유 임계값 + 광고 자동 검증 4건
  //   AI_OPERATOR_ALLOWED_USERS=hoyun 게이팅 (routes/ai.ts 영역)
  startJourneyExecutor();
  startJourneyTriggerWatcher();
  // ★ 2026-11-04 C99 — 두 문(자사몰 + 매장) 회사 고객 구매 요약 전환 패스(5분 · d2 없는 고객을 CT-D3 로 한 번씩)
  startTwoDoorTransitionWorker();
  // ★ 2026-06-30 여정 일반화 — 날짜축 여정(date_anchor) 스케줄러: 지정일 D-N 묶음 발송 + D-0 후 정지/반복.
  startJourneyAnchorScheduler();
  startWeeklyDigestWorker();

  // ★ D217+ (2026-05-26 Harold 명시 진단 정정): 카카오 templateCode 동기화 (30분 주기)
  //   옛 D147 영역 = 검수 통과 후 IMC 안 진정 카카오 templateCode 영역 = 한줄로 안 동기화 누락 사고 정정
  //   운영 환경 8건 100% 사고 (template_code = Tmp_xxx 자체 코드 영구 유지) 영구 안전망
  //   Phase 1 백필 endpoint (POST /api/alimtalk/jobs/sync-template-codes) + Phase 2 getAlimtalkTemplate 영역 분기 정합
  startKakaoTemplateSyncWorker();

  // ★ 2026-07-20 Track C M2: 게이트웨이 매핑 동기화 워커 (desired state 수렴 — 적재 5분·푸시 1분·대조 6h)
  //   GATEWAY_TMPL_SYNC_ENABLED=false(기본)면 자동 주기 전부 무동작(배포≠가동). 테이블 부재 시 조용히 skip.
  startGatewayTemplateMappingWorker();

  // ★ D197 (2026-05-22) Phase B-2: Predictive Suite worker — 1시간 주기 customer 예측 점수 자동 갱신
  //   클릭률 + 이탈 위험 + 구매 가능성 (Logistic Regression + cold start fallback)
  //   24h TTL — 발송 시점 cache 우선 + 없으면 즉시 계산
  startPredictiveWorker();

  // ★ 2026-11-13 C133 F2: 상품 신호 야간 계산 — 매일 KST 3시대 · 단계 개방(V3_STAGE_PRODUCT_INSIGHT · V3_STAGE_RECO)이 열린 회사만.
  //   ENV 명단이 비면 아무 회사도 계산하지 않는다(부하 0). 발송 · 과금 무접촉 · 실패는 그 회사만 건너뛴다.
  startProductSignalWorker();
  startInboundWorker();   // ★ 2026-11-14 C133 F5 — 표가 없거나 행이 없으면 조회 둘뿐(발송 · 차감 0)
  startCampaignSplitWorker();   // ★ 2026-11-14 C133 F4 — 표가 없거나 행이 없으면 조회 한 번뿐(발송 · 차감 0)

  // ★ 2026-11-13 C133 F3: 업종 평균 스냅숏 — 매일 KST 4시대 · V3_STAGE_BENCHMARK 가 열렸을 때만(닫혀 있으면 쿼리 0). PG 만 읽는다 · 발송 · 과금 무접촉.
  startBenchmarkWorker();

  // ★ 2026-11-22 C154: 발송 원장 굴리기 — 10분마다. 귀속 닫기 · 보관 정리는 PG 만 · MySQL 낱행 읽기(읽기 전용)는 V3_STAGE_ROLLUP 이 열린 회사만. 발송 · 과금 무접촉 · 표가 없으면(DDL 전) 로그 한 줄.
  startSendLedgerRollupWorker();

  // ★ 2026-11-22 C156: 문자 링크 유입 표식 — 등록 도메인 기억 채우기(60초마다 조회 하나 · SHORT_URL_INFLOW_TAG 명단이 비면 조회 0 = 닫힘). 넘겨주기 길은 이 기억만 본다.
  startInflowOriginRefresher();

  // ★ 2026-07-04: 여정·브랜드 KAKAO 학습 라벨 스윕 — 30분 주기(환불·상태·큐 무접촉, 라벨 전용). 발견1(라벨 누수) fix.
  startCopyLabelSweeperWorker();

  // ★ 2026-07-25: 통계DB(pay-ingest-db) 트립와이어 — 10분 주기. 인증실패 급증(스캔) + 적재 정체(게이트웨이 push 중단) 감지.
  //   포트 23388이 0.0.0.0으로 게시돼 외부 TCP 접속이 되는 상태(실측)라 감시를 둔다.
  //   읽기 전용·기존 pay-stats 풀 공유·실패 무해 — 강문희 적재에 영향 0.
  startPayIngestMonitor();

  // ★ D210+ Phase 3 (2026-05-23 Harold 명시): 자동 재진입 worker — 6시간 주기 + 회사 admin 명시 활성 정합
  //   journeys.auto_reentry_enabled = true 영역만 진입 (default OFF — feedback_no_target_auto_relax 정합)
  //   completed 영역 + cooldown 경과 + customer 활성 영역 → 신규 execution INSERT
  startJourneyReentryWorker();

  // ★ D227+ (2026-05-28 영업팀장 박성용 신고 fix): 예약 캠페인 자동 정리 worker — 1분 cron
  //   옛 흐름 = manage-scheduled/admin/campaigns 안 응답 영역 직전 동기 cleanupScheduledCampaigns 호출 → 6만건 안 30~40초 사고
  //   = 백그라운드 1분 cron 영역 분리 → 응답 영역 즉시 + 정리 영역 보장
  startScheduledCleanupWorker();

  // ★ 대량 발송 (2026-05-30): staging 청크 발송 worker — 5초 주기 queued 처리 + commit 즉시 트리거
  startDirectSendWorker();

  // ★ 2026-06-11: 취소 잔존 큐 안전망 (1분 주기) — 취소 경로가 못 지운 발송 대기 행 자동 삭제
  startCancelledQueueSweeper();

  // ★ 2026-06-17: 만료 발송요청 안전망 (1분 주기) — rsv1=3(서버전송요청완료) 2일+ 결과없음 미발송 발송 차단
  startExpiredPendingSweeper();

  // ★ 2026-06-10: CDP webhook 실패 재처리 (5분 주기, 최대 3회) — 일시 오류 데이터 유실 차단
  startCdpWebhookRetryWorker();

  // ★ 2026-06-10: CDP unified profile 자동 재계산 (5분 증분 + 매일 04시 30일 카운터)
  startCdpProfileRecomputeWorker();

  // ★ 2026-08-10: 고도몰 주기 수집 (30분) — 연결 시 백필 1회가 전부였던 것을 정정.
  //   소급분이 발송이 되지 않는 근거 = 여정 발생 시각 창(journey-target-extractor).
  startGodoSyncWorker();
  // ★ 2026-12-05 C178: 카페24 빠진 웹훅 보완(웹훅 로그 API) · 기존 회원 가져오기 이어 가기(10분)
  startCafe24ReconcileWorker();

  // ★ 2026-10-28 자사몰 대비 K6: 카페24 · 아임웹 토큰 유지(1시간) — 웹훅만 받는 몰의 갱신 토큰이 끊기기 전에 살린다
  startTokenKeepaliveWorker();
  warnIfSecretBoxKeyMissing();   // ★1028 K8 자격 암호화 키 없음 = 평문 유지 경고
  startMallWatchWorker();   // ★1028 K10 2단 자사몰 연동 경보

  // ★ 2026-09-14: 우커머스 주기 수집 (30분 · modified_after) — 웹훅은 가속일 뿐, 이 워커가 유일한 보장 경로.
  startWoocommerceSyncWorker();
  logMallConsentGate(); // ★0922 몰별 수신동의 읽기 강제(ENV) 상태 — 꺼져 있어도 남긴다

  // ★ 2026-06-13: 시스템 크리티컬 감지 (5분 주기) — 발송 큐 지연 정체 + 싱크에이전트 중단을
  //   운영자 문자(SYSTEM_ALERT_PHONES)로 직접 통지. 톤28 지연 실발송·인비토 동기화 중단 실측 후속.
  startSystemMonitorWorker();
  // ★ 2026-11-02 설계 §17-3 — 경보 원장(system_alert_pending)에 남은 항목 = 10분마다 다시 · 부팅 때 바로 한 번(재기동 전에 못 보낸 한 번뿐인 사건)
  startPassAlertFlusher();
  // ★ 2026-12-17 경보 정리 A안 — 정보성 경보 아침 묶음(KST 09:10 이후 하루 한 통 · 메일만 · 10분 타이머)
  startAlertDigest();

  // ★ 2026-07-05: 발송 피로도 보호 — 일일 버킷 프루닝 (6시간 주기, 42P01 무해)
  startFatiguePruneWorker();
  startRetentionSweeper();

  // ★ 2026-06-13: 예약 Email 발송 + 정체 캠페인 복구 (1분 주기) — scheduled 도래 발송 + sending 30분+ 정체 failed
  startEmailSendSweeper();

  // ★ 2026-09-27 한줄로 V2 R075: AI 사용량 한도 알림 (10분 주기) — 설정만 저장되고 발송이 없던 것을 붙였다
  startAiUsageThresholdAlertWorker();

  // ★ 2026-06-14: DM 마감 추첨 (1분 주기) — lucky_draw draw_at 도래 시 응모자 풀 등급별 랜덤 추첨
  startDmDrawWorker();

  // ★ 2026-12-07 §26-8 숏츠 CF 일꾼(15초 · 살아 있는 줄 · 보관 기한 지운다)
  startVideoCfWorker();
  startAudioStudioWorker();   // ★ 2026-12-28 C214 음원 스튜디오 일꾼(15초 · 만드는 중인 줄만)

  // ★ 2026-07-19: P4 이미지 스튜디오 temp 산출물 7일 스윕 (1일 주기)
  startStudioTempSweeper();

  // ★ 2026-09-26 전수점검 S1-H08: 확인 창 취소·재클릭으로 남은 발송 스테이징 정리 (캠페인이 가리키는 적재분은 제외)
  startStagingSweeper();

  // ★ 2026-08-13 마케팅 플래너 Phase 3·4 (docs/FEATURE-MARKETING-PLANNER.md)
  //   실행(10분) = 오늘 예정 터치포인트를 당일 문안 생성 → 스팸 게이트 → 발송/게시.
  //   대조(1시간) = 놓친 실행·producing 고아·취소 잔존·참여 클릭 수집 + 월말 결과 통지.
  //   ⛔ 선언이 아니라 이 호출이 가동의 근거다(계약 테스트가 이 등재를 고정한다).
  //   ⛔ planner_touchpoints.exec_meta ALTER 전에는 두 워커가 통째로 쉰다(부분 실행 금지).
  startPlannerExecutor();
  startPlannerReconcileWorker();
});

export default app;
