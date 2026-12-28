import bcrypt from 'bcryptjs';
import { validateElements, matchesRule, invalidateSpamBlockCache, maskSample, parseBlockMode, SPAM_BLOCK_NOTICE } from '../utils/spam-block';
import { withTemplateStateViews } from '../utils/kakao-template-state';   // ★ 2026-12-01 C170 B 템플릿 카카오 쪽 상태
import { composeSpamCheckText } from '../utils/messageUtils';
import { isGeoBlockEnforced, isGeoSchemaMissing, GEO_BLOCK_NOTICE, validateCidrToken, parseExceptionExpiry, resolveExceptionTarget, insertOriginException, isInvalidCidrError } from '../utils/geo-access';
import { issueSyncAgentKeys, listAgentOrigins } from '../utils/sync-key-issue';
import { checkSenderLineLimit, isLineLimitSchemaMissing, getSenderLinePolicy, lineKindOf, parseLineLimitInput } from '../utils/sender-line-limit';
import { logPrivacyExport, logPrivacyPurge } from '../utils/privacy-audit';
import crypto from 'crypto';
// ★2026-09-12 싱크에이전트 시크릿 해시(원문 미저장 · 발급 시 1회 노출)
import { omitCompanySecrets } from '../utils/secret-hash';
import { isMissingSchemaError, migrationPendingBody } from '../utils/db-errors';
import { Request, Response, Router } from 'express';
import { query, pool, withTransaction } from '../config/database';
import { sendTempPasswordSms } from '../utils/sms-notice';
import { parseWonAmount, normalizeOpt080Input, normalize080Number, opt080CompanySql, opt080AppliedSql } from '../utils/normalize';
import type { PoolClient } from 'pg';
import { authenticate, requireSuperAdmin, requireUuidId, requireBestLayoutViewer, requireAdminArea } from '../middlewares/auth';
import { fetchAdminRole, normalizeAdminRole, canRead, canWrite, canDelete, readMapFor, writeMapFor, ADMIN_ROLES, ADMIN_ROLE_LABEL, ADMIN_ROLE_DESC, ACCESS_LEVEL_LABEL, PERMISSION_MATRIX } from '../utils/admin-role';
import { ALL_SMS_TABLES, invalidateLineGroupCache, getCampaignSmsTables, smsCountAll, smsSelectAll, smsSelectPagedAll, smsAggAll, getTestSmsTables, findMissingSmsTables, withFriendYnField } from '../utils/sms-queue';
import { streamCampaignSmsCsv } from '../utils/campaign-sms-export';
import { insertCuratedSeeds, listCuratedSeeds, listCuratedSeedCounts, deleteCuratedSeed, saveCuratedSeedOne, updateCuratedSeed, SeedGateFail } from '../utils/copy-seed-curator';
import { startMiningJob, getMiningJob } from '../utils/best-copy-miner';
import { INDUSTRY_CODES, INDUSTRY_LABELS, isIndustryCode } from '../utils/industry-codes';
import { BRAND_FORM_RELOAD_TEXT } from '../utils/brand-scope';   // ★ 2026-12-24 C207 옛 화면 저장 = 새로 고침
// ★ 2026-07-04 진화: 성과 환류(usage 집계) + 공식 증류/예시(specs/2026-07-04-best-copy-evolution-design.md)
import { getSeedUsageStats, getIndustryFormula, listStyleExamples, listStructureSkeletons, setStructureServing } from '../utils/best-copy-assets';
// ★ 2026-09-03 참조 골격 학습층(docs/2026-09-03-reference-skeleton-learning-design.md §7)
import { SKELETON_INDUSTRY_GENERAL, isSkeletonChannel, isSkeletonIndustry, listPromotionCandidates, promoteReferenceSkeleton } from '../utils/reference-skeleton-promote';
// ★ 2026-09-05 아웃리치 실물 예시 학습(베스트 구성 · ceo 전용) — 설계 = docs/2026-09-05-ai-sales-outreach-refinement-design.md §20
import { parseCodeList, resolveOutreachExampleCodes, promoteOutreachExamples, listOutreachExamplesForAdmin, removeOutreachExample, OUTREACH_EXAMPLE_CODE_MAX } from '../utils/sales-outreach-examples';
import { distillIndustryFormula } from '../utils/industry-formula';
// ★ 2026-06-25: 업로더별 고객 삭제 시 해당 회사 데이터 프로필 캐시 무효화(게이트 즉시 반영)
import { clearCompanyDataProfileCache } from '../utils/company-data-profile';
import { invalidateUserSessions } from '../utils/session-manager';
import { terminateCompany } from '../utils/company-terminate';
import { revokeTakeoverPasses, maskPhone, isMfaSchemaMissing } from '../utils/mfa';
import { restrictAccount, isRestrictedStatus, RestrictionOutcome } from '../utils/account-action';
import { DASHBOARD_CARD_POOL, validateCardIds, getRequiredFields, filterPoolByAvailableData, generateDynamicCards } from '../utils/dashboard-card-pool';
import { detectEnabledFields, clearEnabledFieldsCache } from '../utils/enabled-fields';
import { spamResultRowStatus, SUCCESS_CODES_SQL, PENDING_CODES_SQL, getStatusLabel, getStatusType, getCarrierLabel, isSuccess, isPending, getSendTypeLabel, getCampaignChannelLabel, getQueueRowStatus, getDisplayContents, fallbackOf } from '../utils/sms-result-map';
import { isKakaoSplitChannel, brandBillingKey, billingTypeLabelOf } from '../utils/billing-types';   // ★ C107 카카오 분리 대상 · 브랜드 청구 구분
// ★ 2026-10-16 통계 엑셀 대체 행 이름 = 청구서와 같은 유형 표시명(B-1016-1)
import { billingTypeLabel } from '../utils/billing-invoice-lines';
import { DEFAULT_COSTS, getCompanyCosts } from '../config/defaults';
import { round2 } from '../utils/unit-price';
import { validateSmsTables } from '../utils/sms-table-validator';
// ★ D145 P0: 예약 캠페인 자동 정리 (모든 발송 관련 라우트 정합성)
import { cleanupScheduledCampaigns, cancelCampaign } from '../utils/campaign-lifecycle';
import { getUserUnsubscribes, deleteUserUnsubscribes, exportUserUnsubscribes, CAMPAIGN_OPT080_SELECT_EXPR, CAMPAIGN_OPT080_LEFT_JOIN } from '../utils/unsubscribe-helper';
import { buildDateRangeFilter, aggregateSmsCountsByCampaign, aggregateKakaoFallbackByCampaign, aggregateSmsSendTimesByCampaign, getCampaignResultCounts, loadKakaoFallbackForList, STAT_DATE_EXPR, STAT_STARTED_GUARD } from '../utils/stats-aggregation';
import { listEffectiveStatus, autoCompleteTargetIds, applyListAutoComplete } from '../utils/campaign-list-autocomplete';   // ★ 2026-11-14 C134 — 목록 자동 완료 CT
// ★ 2026-07-23: 슈퍼관리자 발송통계 웹/에이전트 구분 — 에이전트(엔진) 통계 CT 병행 반환
import {
  queryPayAgentStatsAllCompanies, queryPayAgentStoreBreakdown, validateStatsDateRange, isPayStatsConfigured,
  parseAgentCharges, insertAgentCharges, getAgentChargeStatus, listAgentCharges, countAgentCharges, latestAgentChargeAt, findGatewayCharges, matchHealWindow,
  getAgentCustNameMap, queryLedgerBalancesByIds,
} from '../utils/pay-stats';
// ★ 2026-09-27 m013 — 발송 번호 판정 CT(대사 워커와 같은 판정)
import { chargesHaveSeqNo } from '../utils/agent-charge-reconciler';
// ★ 2026-07-27 §5-4: 고객사 충전 요청 접수 원장 (요청 → 직원 1클릭 실행 → 반영 확인 후 완료)
import { parseRejectReason } from '../utils/agent-charge-orders';
import { handleDbMigrationError } from '../utils/db-migration-error';
// ★ 2026-08-11 (서수란 접수): 요금/정산 대기 뱃지 카운트 — 세는 방법은 CT 하나가 소유한다.
import { getPendingBadgeCounts } from '../utils/pending-badges';
import { sendSystemAlert } from '../utils/system-alert';
// ★ 2026-07-24 슈퍼 에이전트 통계 엑셀(CSV) — 기간×고객사×발송ID×유형 (정산 대조)
import { buildAdminAgentStatsXlsx } from '../utils/manage-stats-export';
import { campaignAdTextSelect } from '../utils/direct-send-spec';   // ★ 2026-11-16 C137 저장된 글을 그리는 화면의 표기 칸(통계 상세)
// ★ 2026-07-25 고객 대상 표는 엑셀(.xlsx)로 나간다 — LESSONS_BACKEND "고객 대상 xlsx = exceljs".
import { buildXlsxBuffer, XLSX_CONTENT_TYPE, xlsxContentDisposition } from '../utils/xlsx-writer';
import { normalizePhone } from '../utils/normalize-phone';
import { checkCallbackSpec } from '../utils/callback-spec';
import { normalizeSenderEmail, senderKeyClash } from '../utils/agency-send-email';
// ★ 2026-08-26(3) 대행발송 운영 취소 — 효과는 고객 화면과 같은 CT를 지난다(입구만 다르다)
import { cancelAgencyRequestTx } from '../utils/agency-send-cancel';
import { AGENCY_PREVIEW_LIMIT, buildRenderedSamples } from '../utils/agency-send-preview';
import { approveDepositRequestTx, findPendingHeldDeposit, HELD_DEPOSIT_PENDING_MESSAGE } from '../utils/deposit-approve';
import { executeAgentChargeBatch } from '../utils/agent-charge-core';
import { buildStaffCancelledNotify, formatWhen as agencyFormatWhen, shortLabel } from '../utils/agency-send-notify';
import { notifyManager } from '../utils/agency-send-worker';
import { agencyManagerPhones } from '../utils/agency-send-link';
import { loadAgencyOverlapCounts } from '../utils/agency-send-overlap';   // ★ 2026-12-16 C191 같은 날 겹침 표시
import { normalizeCdpAutoExecuteGate } from '../utils/autosend-policy';
import { grantFreeTrial } from '../utils/basic-trial';
// ★ 2026-07-25 요금제 변경 이력 CT — 청구서 일할계산의 진실의 원천(빠지면 그 구간이 증발)
import { recordPlanChange, alertPlanChangeFailure } from '../utils/plan-change-log';
import { endAdGateIfUnpaid } from '../utils/ad-send-gate';   // ★ C113 D2 요금제 끝 = 대조군 · 우선순위 비움
import { setPlanMonthCredits, setPostpaidOverageLimit, listLowCreditCompanies, isCreditSchemaPending } from '../utils/ai-credit-admin';
// ★ 2026-10-04 선불 요금제 이용 기간 — 승인 판정·차감 CT · 관리 중 게이트(docs/2026-10-04-prepaid-plan-term-design.md §5)
import { applyPlanRequestWithClient, PlanTermError, planTermManagedSql, planTermManagedError } from '../utils/plan-term';
// ★ 2026-06-11: 감사 로그 CT — 라인그룹 지정/해제 책임 추적 (에이치피오 예약취소 사고 후속)
import { loadAgencyCallbackKinds, readRecentRejectedIntakes } from '../utils/agency-send-intake';
import { likePattern } from '../utils/customer-timeline';   // ★ C142 검색어 LIKE escape CT
import { isYmd } from '../utils/plan-term-calc';   // ★ C142 날짜 모양 CT
/** ★ C142 — 대행발송 내역 한 번에 돌려주는 상한(넘으면 truncated = 「기간을 좁혀 주세요」) */
const AGENCY_LEDGER_LIMIT = 200;   // ★ 2026-11-13 C130 최근 반려(회신 본문 포함)
import { agencyOptOutNotice, loadAgencyOpt080, agencyAdTextApplies } from '../utils/agency-send-optout';   // ★ 2026-11-13 C130 수신거부 줄 겹침 안내(직원 상세)
import { CALLBACK_ASSIGNEES_SQL, describeCallbackUsage } from '../utils/callback-filter';   // ★ 2026-11-13 C132 발신번호 사용 범위 칸(발송 판정과 같은 함수)
import { loadBitoSyncViews } from '../utils/bito-sender-sync';   // ★ 2026-11-24 B-1124-3 비토엔진 업체 번호의 비토 등록 상태 칸
import { previewStop, stopRemaining, listStoppedRecipients } from '../utils/campaign-stop';   // ★ 2026-12-22 C201 D1-6 남은 건 멈추기
import { lookupCallbackNumber, parseLookupPhone, parseLookupPage } from '../utils/callback-lookup';   // ★ 2026-11-23 특부가 갱신 1-1 ④ 발신번호 조회
import { switchCompanyBillingType } from '../utils/billing-type-history';
import { recordCallbackNumberCreated, recordCallbackNumberUpdated, recordCallbackNumberDefaultChanged, recordCallbackNumberDeleted, recordUserAccountDeleted, recordUnsubscribeDeleted } from '../utils/change-audit';
import { recordAuditLog, recordAuditLogStrict, isAuditLogViewer, isAiTrainingViewer, isGeoHitsViewer, isHelpQuestionViewer, isLineGroupAdmin, isSettlementOverviewViewer, isBestLayoutViewer, isPrecheckUsageViewer, isFeatureInterestViewer, isIdentityStatusViewer, isIntroLeadsViewer, isWatchLogViewer, isNoticeAckViewer, hiddenAccessOwnerIds, diffFields } from '../utils/audit-log';
import { loadNoticeAck } from '../utils/customer-notice'; // ★ 2026-10-29 공지 확인 현황(ceo · suran)
import { loadWatchIps, loadWatchIpEvents } from '../utils/watch-alert'; // ★ 2026-10-07 감시 기록(ceo 전용)
import { loadIntroLeads, parseIntroLeadsQuery } from '../utils/intro-leads'; // ★ 2026-10-07 소개 방문 · 시연 요청(ceo · suran)
import { changeJbnStatus, deleteJbnApplication, linkJbnCompany, loadJbnOverview, parseJbnOverviewQuery, loadJbnApplicationNames, type JbnWriteResult } from '../utils/jbn'; // ★ 2026-11-18 C144 JBN 회원(ceo · suran)
import { loadPublicVisits, parseVisitDays } from '../utils/public-visits'; // ★ 2026-11-19 C145 JBN 방문 기록
import { loadFeatureInterest, parseFeatureInterestQuery } from '../utils/feature-interest'; // ★ 2026-10-06 기능 관심 업체(ceo 전용)
import { loadIdentityStatus } from '../utils/identity-status'; // ★ 2026-10-07 본인인증 현황(ceo 전용)
import { loadMallIntegrationMonitor } from '../utils/mall-integration-monitor'; // ★ 2026-10-27 자사몰 연동 감시 표 1단(K10)
import { isIdentitySchemaMissing, IDENTITY_MIGRATION_RESPONSE } from '../utils/identity-verify';
// ★ 2026-10-02 계정 발급 기록(전송자격인증 4.1 ②)
import { recordAccountIssued } from '../utils/account-issue';
// ★ 2026-09-26 스팸 검사·맞춤법 사용 현황(ceo 전용 · 읽기 전용 집계 CT)
import { loadPrecheckDetail, loadPrecheckUsage, parsePrecheckDetailQuery, parsePrecheckUsageQuery } from '../utils/precheck-usage';
// ★ 2026-09-12 발신 프로필 사용 중지(직원 접수 4번) — 판정·기록은 CT가 소유한다
import { disableSenderProfile } from '../utils/kakao-sender-profile-admin';
import { classifyHelpDbError, helpQuestionKind, helpReasonLabel, HELP_REQUEST_PHRASES } from '../utils/help-answer';
// ★ 2026-07-01: 예측 일괄 분석·차감 수동 트리거 (9시 대기 없이 검증·복구·시연)
import { runPredictiveBatchNow } from '../utils/predictive-worker';
import { sendTypeLabel } from '../utils/send-type-axis';
// ★2026-09-25 무료 체험 스팸 검사는 비용 집계에서 뺀다(조건 한 벌 = spam-trial CT)
import { spamBillableTestSql, isSpamTestBillable, spamCustomerTestSql } from '../utils/spam-trial';   // ★ 1124 확인 판 제외(상세 · 판정 집계 · 차단 문안 표본)
import { swrCache } from '../utils/swr-cache';
import { parsePageParams, parseQueryInt, QUERY_LIMIT_NO_CAP, QUERY_PAGE_MAX } from '../utils/normalize';   // ★ C105 H4(R59) 주소 · SQL 숫자 값 CT
import { standardFieldColumn } from '../utils/standard-field-map';   // ★ 2026-11-05 C103 F6 칸 데이터 유무 = 표준 필드 칸 CT
import { journeyCreditForecast } from '../utils/journey-credit-forecast';   // ★ 2026-10-20 여정 V.3 §5-5 요금제 신청 목록 숫자

const router = Router();

// ===== 사용자 관리 API =====

// 전체 사용자 목록 조회
router.get('/users', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    // ★ D131 후속(2026-04-21): system_sync_xxx Sync Agent 가상 계정 목록 노출 제외
    // ★ 2026-06-13 첫 로딩 속도: 행당 상관 서브쿼리(사용자 173명 × 2회 = 24만 행 customers 346회 탐침)
    //   → 집계 1회 GROUP BY JOIN. 값 동일(상관 COUNT 0 ↔ 그룹 부재 COALESCE 0).
    const result = await query(`
      SELECT
        u.id, u.login_id, u.name, u.email, u.phone, u.department,
        u.user_type, u.status, u.company_id, u.last_login_at, u.created_at,
        u.store_codes, u.line_group_id,
        u.opt_out_080_number, u.opt_out_auto_sync, ${opt080CompanySql('c')} AS company_opt080,
        u.mfa_phone,
        c.company_name,
        lg.group_name as line_group_name,
        COALESCE(uns.cnt, 0) as unsubscribe_count,
        COALESCE(cust.cnt, 0) as uploaded_customer_count
      FROM users u
      LEFT JOIN companies c ON u.company_id = c.id
      LEFT JOIN sms_line_groups lg ON u.line_group_id = lg.id
      LEFT JOIN (SELECT user_id, COUNT(*) AS cnt FROM unsubscribes GROUP BY user_id) uns
        ON uns.user_id = u.id
      LEFT JOIN (SELECT uploaded_by, COUNT(*) AS cnt FROM customers WHERE is_active = true GROUP BY uploaded_by) cust
        ON cust.uploaded_by = u.id
      WHERE COALESCE(u.is_system, false) = false
      ORDER BY u.created_at DESC
    `);
    
    res.json({ users: result.rows });
  } catch (error) {
    // ★ 2026-08-18 u.mfa_phone을 명시 조회하므로 DDL 미적용이면 여기서 죽는다 — 원인이 보이는 응답으로
    if (isMfaSchemaMissing(error)) {
      return res.status(503).json({
        error: 'DB 마이그레이션 필요: users.mfa_phone ALTER 실행 요청',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    console.error('사용자 목록 조회 실패:', error);
    res.status(500).json({ error: '사용자 목록 조회 실패' });
  }
});

// 사용자 추가 (계정 발급)
router.post('/users', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { companyId, loginId, password, name, email, phone, department, userType, storeCodes } = req.body;
  
  if (!companyId || !loginId || !password || !name) {
    return res.status(400).json({ error: '필수 항목을 입력해주세요.' });
  }
  
  try {
    // 중복 체크
    const existing = await query('SELECT id FROM users WHERE login_id = $1', [loginId]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: '이미 사용중인 로그인 ID입니다.' });
    }

    // max_users 상한 체크
    const companyResult = await query(
      'SELECT max_users FROM companies WHERE id = $1',
      [companyId]
    );
    if (companyResult.rows.length > 0 && companyResult.rows[0].max_users) {
      // ★ D131 후속: max_users 상한 체크에서 system 가상 계정 제외
      const userCountResult = await query(
        'SELECT COUNT(*) FROM users WHERE company_id = $1 AND is_active = true AND COALESCE(is_system, false) = false',
        [companyId]
      );
      const currentUsers = parseInt(userCountResult.rows[0].count);
      if (currentUsers >= companyResult.rows[0].max_users) {
        return res.status(403).json({ 
          error: `최대 사용자 수(${companyResult.rows[0].max_users}명)를 초과할 수 없습니다.`,
          code: 'MAX_USERS_REACHED'
        });
      }
    }
    
    // 비밀번호 해시
    const passwordHash = await bcrypt.hash(password, 10);
    
    const result = await query(`
      INSERT INTO users (company_id, login_id, password_hash, name, email, phone, department, user_type, status, must_change_password, store_codes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', true, $9)
      RETURNING id, login_id, name, email, user_type, status, created_at, store_codes
    `, [companyId, loginId, passwordHash, name, email || null, phone || null, department || null, userType || 'user', storeCodes || null]);

    // ★ 2026-10-02 계정 발급 기록(전송자격인증 4.1 ②) — 실패해도 발급에는 영향 없다
    await recordAccountIssued({
      actorUserId: req.user?.userId,
      userId: result.rows[0].id,
      loginId: result.rows[0].login_id,
      userType: result.rows[0].user_type,
      companyId,
      channel: 'super_admin',
      req,
    });

    res.status(201).json({ user: result.rows[0], message: '사용자가 생성되었습니다.' });
  } catch (error) {
    console.error('사용자 생성 실패:', error);
    res.status(500).json({ error: '사용자 생성 실패' });
  }
});

// 사용자 수정
router.put('/users/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { name, email, phone, department, userType, status, storeCodes, lineGroupId, optOut080Number, optOutAutoSync } = req.body;

  try {
    // ★ 2026-06-11: 변경 전 값 조회 — (1) 감사 로그 before 기록 (2) 미전송 필드 보존
    // ★ 2026-12-22 C201 ④ — 읽기와 저장을 한 트랜잭션에서 줄을 잠그고 한다. 옛: 잠그지 않고 읽어, 그 사이 다른 관리자가 바꾼 080 을 옛 번호로 되쓰고
    //   감사 기록에는 그 변경이 이 관리자 것으로 남았다.
    const saved = await withTransaction(async (run) => {
      const beforeRes = await run(
        `SELECT login_id, name, email, user_type, status, store_codes, line_group_id, opt_out_080_number FROM users WHERE id = $1 FOR UPDATE`,
        [id]
      );
      if (beforeRes.rows.length === 0) return null;
      const before = beforeRes.rows[0];

      // ★ 2026-06-11: 무조건 덮어쓰기 차단 — 요청 body에 명시된 경우에만 변경, 미전송 시 기존 값 보존.
      //   (이전에는 lineGroupId 미전송 수정 한 번에 라인그룹이 소리 없이 해제되던 결함)
      const has = (k: string) => Object.prototype.hasOwnProperty.call(req.body, k);
      const nextStoreCodes = has('storeCodes') ? (storeCodes || null) : before.store_codes;
      const nextLineGroupId = has('lineGroupId') ? (lineGroupId || null) : before.line_group_id;
      const nextOptOut080 = has('optOut080Number') ? (optOut080Number || null) : before.opt_out_080_number;

      const result = await run(`
        UPDATE users
        SET name = COALESCE($1, name),
            email = COALESCE($2, email),
            phone = COALESCE($3, phone),
            department = COALESCE($4, department),
            user_type = COALESCE($5, user_type),
            status = COALESCE($6, status),
            store_codes = $7,
            line_group_id = $8,
            opt_out_080_number = $9,
            opt_out_auto_sync = COALESCE($10, opt_out_auto_sync),
            updated_at = NOW()
        WHERE id = $11
        RETURNING id, login_id, name, email, user_type, status, store_codes, line_group_id, opt_out_080_number, opt_out_auto_sync
      `, [name, email, phone, department, userType, status, nextStoreCodes, nextLineGroupId, nextOptOut080, optOutAutoSync, id]);
      return { before, result };
    });
    if (!saved) {
      return res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
    }
    const { before, result } = saved;

    // ★ 2026-06-11 감사 로그 — 변경된 필드만 before/after 기록 (라인그룹 지정/해제 책임 추적)
    const d = diffFields(before, result.rows[0], ['name', 'email', 'user_type', 'status', 'store_codes', 'line_group_id', 'opt_out_080_number']);
    // ★ 사용자 라인그룹 변경 시 캐시 즉시 무효화 — 변경 직후 옛 라인으로 적재(stale)되는 것 차단
    if (d.changed.includes('line_group_id')) {
      invalidateLineGroupCache();
    }
    if (d.changed.length > 0) {
      await recordAuditLog({
        actorUserId: req.user?.userId,
        action: 'user_update',
        targetType: 'user',
        targetId: id,
        details: { target_login_id: before.login_id, ...d },
        req,
      });
    }

    // ★ 2026-08-18(2) 전송자격인증 5.1 — 제한 상태로 바뀌었으면 조치 한 벌을 함께 실행한다.
    //   상태만 바꾸면 **접속 중인 사람은 그대로 쓰고 이용자는 아무 안내도 못 받는다.**
    //   조치 = 상태 변경 · 세션 끊기 · 이용자 고지 · 이력. 컨트롤타워 = utils/account-action.ts
    let restriction: RestrictionOutcome | null = null;
    if (d.changed.includes('status') && isRestrictedStatus(result.rows[0].status)) {
      restriction = await restrictAccount({
        userId: id,
        status: result.rows[0].status,
        // ★ 2026-09-27 한줄로 V2 R353 — 상태는 위에서 이미 바꿨다 → 감사 기록의 before는 바꾸기 전 값
        previousStatus: before.status,
        reason: 'admin_action',
        actorUserId: req.user?.userId,
        note: req.body?.restrictNote,
        req,
      });
    }

    res.json({
      user: result.rows[0],
      message: '수정되었습니다.',
      ...(restriction ? { restriction } : {}),
    });
  } catch (error) {
    console.error('사용자 수정 실패:', error);
    res.status(500).json({ error: '사용자 수정 실패' });
  }
});

// ================================================================
// 슈퍼관리자 — 사용자별 수신거부 관리 (CT-03 컨트롤타워 활용)
// ================================================================

// 사용자별 수신거부 목록 조회
// ============================================================
// ★ 2026-08-18 MFA 주 인증번호 등록·변경 (전송자격인증 3.4 ③)
//   계정당 **하나**다. 계약서상 담당자 번호를 우리가 등록한다 — 사용자가 스스로 넣으면
//   "등록·확인된 정보와 연계" 요건이 깨진다. 변경하면 기존 신뢰 기기를 전부 해제한다.
// ============================================================
router.put('/users/:id/mfa-phone', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const raw = String(req.body?.mfaPhone ?? '').replace(/\D/g, '');

  try {
    const beforeRes = await query('SELECT login_id, mfa_phone FROM users WHERE id = $1', [id]);
    if (beforeRes.rows.length === 0) {
      return res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
    }
    const before = beforeRes.rows[0];

    // 빈 값 = 해제. 값이 있으면 휴대폰 형식만 받는다(인증 문자가 가야 하는 번호다)
    if (raw && !/^01[016789]\d{7,8}$/.test(raw)) {
      return res.status(400).json({ error: '휴대폰 번호 형식이 아닙니다.' });
    }

    await query('UPDATE users SET mfa_phone = $1, updated_at = NOW() WHERE id = $2', [raw || null, id]);
    // 번호가 바뀌면 옛 번호로 얻은 신뢰는 무효다
    const revoked = await revokeTakeoverPasses(id);

    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, target_id, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'mfa_phone_changed', 'user', $2, $3, $4, $5, NOW())`,
      [
        (req as any).user?.userId || null,
        id,
        JSON.stringify({
          targetLoginId: before.login_id,
          before: before.mfa_phone ? maskPhone(before.mfa_phone) : null,
          after: raw ? maskPhone(raw) : null,
          revokedTrustedDevices: revoked,
        }),
        req.ip,
        req.headers['user-agent'] || '',
      ]
    );

    return res.json({ success: true, maskedPhone: raw ? maskPhone(raw) : null, revokedTrustedDevices: revoked });
  } catch (error: any) {
    if (isMfaSchemaMissing(error)) {
      return res.status(503).json({
        error: 'DB 마이그레이션 필요: users.mfa_phone · mfa_trusted_devices 생성 요청',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    console.error('MFA 인증번호 저장 실패:', error);
    return res.status(500).json({ error: 'MFA 인증번호 저장 실패' });
  }
});

router.get('/users/:id/unsubscribes', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { page, limit } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 50, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59)
    const search = req.query.search as string || '';

    const result = await getUserUnsubscribes(id, { page, limit, search });
    res.json(result);
  } catch (error) {
    console.error('수신거부 목록 조회 실패:', error);
    res.status(500).json({ error: '수신거부 목록 조회 실패' });
  }
});

// 사용자별 수신거부 일괄삭제
router.delete('/users/:id/unsubscribes', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { phones } = req.body || {};

    const deletedCount = await deleteUserUnsubscribes(id, phones);
    // ★2026-10-21 실사 준비 S1(D-24) — 관리자 수신거부 일괄삭제 이력
    await recordUnsubscribeDeleted({
      actorUserId: (req as any).user?.userId || null, req, companyId: null, userId: id, count: deletedCount,
      phones: Array.isArray(phones) ? phones : [], via: 'admin',
    });
    res.json({ deletedCount, message: `${deletedCount}건 삭제되었습니다.` });
  } catch (error) {
    console.error('수신거부 삭제 실패:', error);
    res.status(500).json({ error: '수신거부 삭제 실패' });
  }
});

// 사용자별 수신거부 CSV 다운로드
router.get('/users/:id/unsubscribes/export', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const data = await exportUserUnsubscribes(id);

    // CSV 생성
    const header = '전화번호,출처,등록일시\n';
    const sourceLabel: Record<string, string> = { '080_ars': '080 ARS', manual: '직접입력', upload: '파일업로드', sync: 'Sync연동', api: '080자동', db_upload: 'DB업로드' };
    const rows = data.map(r => `${r.phone},${sourceLabel[r.source] || r.source},${new Date(r.created_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}`).join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    // ★ 2026-08-18 전송자격인증 4.2 — 개인정보 반출 이력
    await logPrivacyExport({ req, kind: 'unsubscribes', count: data.length, targetId: id });
    res.setHeader('Content-Disposition', `attachment; filename=unsubscribes_${id}_${new Date().toISOString().slice(0,10)}.csv`);
    res.send('\uFEFF' + header + rows); // BOM for Excel
  } catch (error) {
    console.error('수신거부 다운로드 실패:', error);
    res.status(500).json({ error: '수신거부 다운로드 실패' });
  }
});

// ================================================================
// 사용자별 업로드 고객 DB 삭제
// uploaded_by = userId 인 고객만 삭제 (연관 데이터 포함)
// ================================================================
router.delete('/users/:id/customers', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const adminUserId = req.user?.userId;

    // 사용자 확인
    const userResult = await query(
      'SELECT u.id, u.name, u.company_id, c.company_name FROM users u JOIN companies c ON c.id = u.company_id WHERE u.id = $1',
      [id]
    );
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
    }
    const user = userResult.rows[0];

    // 삭제 대상 건수 확인
    const countResult = await query(
      'SELECT COUNT(*) FROM customers WHERE uploaded_by = $1 AND is_active = true',
      [id]
    );
    const totalCount = parseInt(countResult.rows[0].count);

    if (totalCount === 0) {
      return res.status(400).json({ error: '이 사용자가 업로드한 고객 데이터가 없습니다.' });
    }

    // 연관 데이터 삭제
    const purchaseResult = await query(
      'DELETE FROM purchases WHERE customer_id IN (SELECT id FROM customers WHERE uploaded_by = $1)',
      [id]
    );
    await query(
      'DELETE FROM consents WHERE customer_id IN (SELECT id FROM customers WHERE uploaded_by = $1)',
      [id]
    );

    // 고객 삭제
    const deleteResult = await query(
      'DELETE FROM customers WHERE uploaded_by = $1',
      [id]
    );

    // ★ 2026-06-25: 고객 수 변동 → 해당 회사 데이터 프로필 캐시 무효화(게이트 즉시 반영)
    if (user.company_id) clearCompanyDataProfileCache(user.company_id);
    // ★ 2026-07-03: 활성 필드 캐시 동반 무효화
    if (user.company_id) clearEnabledFieldsCache(user.company_id);

    // 감사 로그
    await query(
      `INSERT INTO audit_logs (user_id, action, target_type, target_id, details, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        adminUserId,
        'customer_delete_by_user',
        'user',
        id,
        JSON.stringify({
          delete_type: 'by_uploaded_user',
          target_user_name: user.name,
          company_name: user.company_name,
          deleted_customers: deleteResult.rowCount,
          deleted_purchases: purchaseResult.rowCount
        }),
        req.ip,
        req.headers['user-agent'] || ''
      ]
    );

    console.log(`[관리자] 사용자별 고객 삭제: ${user.name} (${user.company_name}) → ${deleteResult.rowCount}명`);

    res.json({
      success: true,
      message: `${deleteResult.rowCount}명의 고객 데이터가 삭제되었습니다.`,
      deletedCount: deleteResult.rowCount,
      deletedPurchases: purchaseResult.rowCount
    });
  } catch (error) {
    console.error('사용자별 고객 삭제 실패:', error);
    res.status(500).json({ error: '삭제 실패' });
  }
});

// 사용자 삭제
router.delete('/users/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  
  try {
    const result = await query('DELETE FROM users WHERE id = $1 RETURNING id, login_id, company_id', [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
    }
    // ★2026-10-21 실사 준비 S1(D-24) — 계정 삭제 이력(2.1 「등록 · 변경 · 삭제 이력」)
    await recordUserAccountDeleted({
      actorUserId: (req as any).user?.userId || null, req,
      userId: result.rows[0].id, loginId: result.rows[0].login_id, companyId: result.rows[0].company_id, via: 'admin',
    });
    
    res.json({ message: '삭제되었습니다.' });
  } catch (error) {
    console.error('사용자 삭제 실패:', error);
    res.status(500).json({ error: '사용자 삭제 실패' });
  }
});

// 비밀번호 초기화
router.post('/users/:id/reset-password', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  
  try {
    // 사용자 정보 조회 (phone 포함)
    const userResult = await query('SELECT id, login_id, name, phone FROM users WHERE id = $1', [id]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
    }
    const user = userResult.rows[0];
    
    // ★ 보안: 암호학적 안전 난수로 임시 비밀번호 생성
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    let tempPassword = '';
    for (let i = 0; i < 8; i++) {
      tempPassword += chars.charAt(crypto.randomInt(chars.length));
    }
    
    const passwordHash = await bcrypt.hash(tempPassword, 10);
    
    await query(`
      UPDATE users 
      SET password_hash = $1, must_change_password = true, updated_at = NOW()
      WHERE id = $2
    `, [passwordHash, id]);
    
    // SMS 발송 (휴대폰 번호가 있는 경우)
    // ★ D182 (2026-05-19): 내부 발송(비밀번호 초기화)이므로 운영 라인 점유 X → 담당자 테스트 라인 사용
    //   Harold 명시 — 패스워드 초기화 SMS는 스팸테스트와 동일한 발송라인(targetai10/SMSQ_SEND_10)으로 분리
    let smsSent = false;
    if (user.phone) {
      try {
        await sendTempPasswordSms(user.phone, tempPassword);   // ★ 2026-12-04 C176 한줄로 문자 CT(발신 = 대표번호 · 테스트 라인 · 관리 화면과 한 벌)
        smsSent = true;
      } catch (smsError) {
        console.error('SMS 발송 실패:', smsError);
      }
    }
    
    res.json({ 
      tempPassword, 
      message: '비밀번호가 초기화되었습니다.',
      user: { id: user.id, login_id: user.login_id, name: user.name },
      smsSent,
      phone: user.phone ? user.phone.replace(/(\d{3})(\d{4})(\d{4})/, '$1-****-$3') : null
    });
  } catch (error) {
    console.error('비밀번호 초기화 실패:', error);
    res.status(500).json({ error: '비밀번호 초기화 실패' });
  }
});

// ===== 회사 상세 수정 API =====

// ★ 2026-07-21 문안 생성 참조 업종 목록 — 고객사 수정 셀렉트용 경량 SSOT(프론트 하드코딩 금지).
//   업종 SSOT = industry-codes.ts. best-copy/list는 시드까지 끌어오는 무거운 쿼리라 이 용도로 재사용 부적합.
router.get('/industry-codes', authenticate, requireSuperAdmin, (_req: Request, res: Response) => {
  res.json({ industries: INDUSTRY_CODES.map((code) => ({ code, label: INDUSTRY_LABELS[code] })) });
});

// 회사 상세 조회
router.get('/companies/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  
  try {
    const result = await query(`
      SELECT c.*, p.plan_name,
        (SELECT COUNT(*) FROM customers WHERE company_id = c.id)::int as total_customers,
        (SELECT COUNT(*) FROM users WHERE company_id = c.id AND COALESCE(is_system, false) = false)::int as total_users,
        ${opt080CompanySql('c')} AS reject_number
      FROM companies c
      LEFT JOIN plans p ON c.plan_id = p.id
      WHERE c.id = $1
    `, [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }
    
    // ★2026-09-13 `c.*`에 실린 비밀값 컬럼(원문·해시)은 응답에서 뺀다(적대검토 등재분 ① · 화면 소비 0)
    // ★ 2026-12-22 C201 ④ — reject_number = 지금 발송에 붙는 회사 번호(같은 이름은 뒤 칸이 c.* 의 원문을 덮는다). 옛: 두 칸이 다른 회사는 발송과 다른 번호가 보였다.
    res.json({ company: omitCompanySecrets(result.rows[0]) });
  } catch (error) {
    console.error('회사 조회 실패:', error);
    res.status(500).json({ error: '회사 조회 실패' });
  }
});

// ★ 2026-12-22 C201 ④ — 회사 080 현황(적용 번호 · 자동연동 · 계정별 번호와 그 출처)과 회사 자동연동 켜고 끄기.
//   옛: 회사 자동연동을 켜는 화면이 없어, 회사 번호만 쓰는 계정은 080 으로 온 수신거부가 등록되지 않을 수 있었다(findUserBy080Number 회사 쪽).
router.get('/companies/:id/opt080', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const co = await query(`SELECT ${opt080CompanySql()} AS number, COALESCE(opt_out_auto_sync, false) AS auto_sync FROM companies WHERE id = $1`, [req.params.id]);
    if (co.rows.length === 0) return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    const accounts = await query(
      `SELECT u.id, u.login_id, u.name, ${opt080AppliedSql('u', 'c')} AS number,
              COALESCE(u.opt_out_080_number, '') <> '' AS own,
              COALESCE(CASE WHEN COALESCE(u.opt_out_080_number, '') <> '' THEN u.opt_out_auto_sync ELSE c.opt_out_auto_sync END, false) AS auto_sync
         FROM users u JOIN companies c ON c.id = u.company_id
        WHERE u.company_id = $1 AND u.is_active = true AND COALESCE(u.is_system, false) = false
        ORDER BY u.login_id`,
      [req.params.id],
    );
    return res.json({ number: co.rows[0].number || '', autoSync: co.rows[0].auto_sync, accounts: accounts.rows });
  } catch (error) {
    console.error('회사 080 현황 조회 실패:', error);
    return res.status(500).json({ error: '080 현황을 불러오지 못했습니다.' });
  }
});

router.put('/companies/:id/opt080', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { autoSync } = req.body || {};
  if (typeof autoSync !== 'boolean') return res.status(400).json({ error: '자동연동은 켬 또는 끔으로만 바꿀 수 있습니다.' });
  try {
    const r = await query(`UPDATE companies SET opt_out_auto_sync = $1, updated_at = NOW() WHERE id = $2 RETURNING opt_out_auto_sync`, [autoSync, req.params.id]);
    if (r.rows.length === 0) return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    return res.json({ autoSync: r.rows[0].opt_out_auto_sync });
  } catch (error) {
    console.error('회사 080 자동연동 저장 실패:', error);
    return res.status(500).json({ error: '자동연동을 저장하지 못했습니다.' });
  }
});

// ============================================================
//  단가 설정 — 쓰기 경로 단일화 (★ 2026-07-26 Harold 확정)
// ============================================================
//
// 신설 사유: 단가가 **부가세 포함**으로 입력돼 있었는데 청구 코드는 그 값을 공급가액으로 놓고
//   10%를 또 더했다(금강제화 7월 실측 +1,339,745원 과청구). 컬럼명에 포함 여부가 안 적혀 있어
//   tsc·테스트·금액 항등식 3중 검사가 전부 통과한다 — 코드로는 절대 안 잡히는 부류다.
//
// 그래서 ①입력을 "부가세 별도(공급가)"로 통일하고 ②그 사실을 `unit_price_basis`에 **같은 문장에서**
//   함께 기록한다. 단가와 기준이 따로 써지면 그 사이가 곧 사고다.
//   기존 3개 쓰기 경로(회사 수정·고객사 설정·관리자 회사 수정)의 단가 쓰기는 전부 걷어냈다.
//
// 값이 없으면(빈 문자열) NULL로 되돌린다 — 미설정은 청구를 막는 신호라 "0원 계약"과 구분해야 한다.
router.put('/companies/:id/unit-prices', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { prices, applyToUnsetAgents } = req.body || {};

  const FIELDS: Array<[string, string]> = [
    ['sms', 'cost_per_sms'], ['lms', 'cost_per_lms'], ['mms', 'cost_per_mms'], ['kakao', 'cost_per_kakao'],
    // ★ 2026-07-29 브랜드메시지. 전체 교체 규칙이라 화면이 이 키를 반드시 담아 보내야 한다
    //   (배포는 프론트 먼저 — 옛 백엔드는 모르는 키를 무시하므로 그 순서가 무중단이다).
    ['brand', 'cost_per_brand'],
    ['testSms', 'cost_per_test_sms'], ['testLms', 'cost_per_test_lms'],
  ];

  // ★ 2026-07-26 이 API는 **전체 교체**다(Codex #2). 키가 빠지면 그 유형이 조용히 NULL이 되고,
  //   선불 회사라면 그 유형이 차감 없이 발송된다. 부분 요청은 받지 않는다 —
  //   "비우려는 의도"는 빈 문자열로 명시해야 한다.
  const missing = FIELDS.filter(([key]) => !(prices && Object.prototype.hasOwnProperty.call(prices, key)))
    .map(([key]) => key);
  if (!prices || typeof prices !== 'object' || missing.length > 0) {
    return res.status(422).json({
      success: false,
      error: `단가는 전체를 한 번에 저장합니다. 빠진 항목이 있습니다: ${missing.join(', ') || 'prices'}. 비우려면 빈 값으로 보내 주세요.`,
      code: 'UNIT_PRICE_INCOMPLETE',
      missing_fields: missing,
    });
  }

  // 형식 검증 — 숫자가 아닌 값이 들어오면 조용히 0원으로 저장되는 일이 없게 여기서 막는다.
  const values: Record<string, number | null> = {};
  const invalid: string[] = [];
  for (const [key, col] of FIELDS) {
    const raw = prices?.[key];
    if (raw === undefined || raw === null || String(raw).trim() === '') { values[col] = null; continue; }
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) { invalid.push(key); continue; }
    values[col] = round2(n);
  }
  // ★ 2026-09-13 비친구 브랜드 단가 — **선택 키**다. 위 전체 교체 목록(FIELDS)에 넣지 않는다.
  //   넣으면 이 키를 모르는 요청이 전부 422가 되고, 받고도 무시하면 저장할 때마다 값이 지워진다(게이트웨이 0906 같은 부류).
  //   키 없음 = 기존 값 유지 · 빈 값 = 미설정(친구 단가 적용) · 숫자 = 그 값(0은 0원 계약이라 지우지 않는다).
  const hasBrandNonfriend = Object.prototype.hasOwnProperty.call(prices, 'brandNonfriend');
  let brandNonfriend: number | null = null;
  if (hasBrandNonfriend) {
    const raw = prices.brandNonfriend;
    if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) invalid.push('brandNonfriend');
      else brandNonfriend = round2(n);
    }
  }
  if (invalid.length > 0) {
    return res.status(422).json({
      success: false,
      error: `단가에 숫자가 아니거나 음수인 값이 있습니다: ${invalid.join(', ')}`,
      code: 'UNIT_PRICE_INVALID',
      invalid_fields: invalid,
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const before = await client.query(
      `SELECT company_name, unit_price_basis, cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao,
              cost_per_brand, cost_per_brand_nonfriend, cost_per_test_sms, cost_per_test_lms
         FROM companies WHERE id = $1::uuid FOR UPDATE`,
      [id]
    );
    if (before.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: '회사를 찾을 수 없습니다.' });
    }

    // 단가 6개와 기준을 **한 문장**으로 쓴다. 기준만 먼저 바뀌면 그 순간 청구 금액이 10% 틀린다.
    const updated = await client.query(
      `UPDATE companies
          SET cost_per_sms = $2, cost_per_lms = $3, cost_per_mms = $4, cost_per_kakao = $5,
              cost_per_test_sms = $6, cost_per_test_lms = $7, cost_per_brand = $8,
              cost_per_brand_nonfriend = CASE WHEN $9::boolean THEN $10::numeric ELSE cost_per_brand_nonfriend END,
              unit_price_basis = 'vat_excluded',
              updated_at = NOW()
        WHERE id = $1::uuid
        RETURNING company_name, unit_price_basis, cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao,
                  cost_per_brand, cost_per_brand_nonfriend, cost_per_test_sms, cost_per_test_lms`,
      [id, values.cost_per_sms, values.cost_per_lms, values.cost_per_mms, values.cost_per_kakao,
       values.cost_per_test_sms, values.cost_per_test_lms, values.cost_per_brand,
       hasBrandNonfriend, brandNonfriend]
    );

    // 발송ID 단가는 **상속시키지 않는다** — 발송ID마다 계약이 다를 수 있고, 암묵 상속은
    // 계약이 다른 발송ID를 조용히 회사 단가로 청구한다(금액 검사가 못 잡는다).
    // 대신 운영자가 명시적으로 누를 때만 **미설정 행에** 복사한다. 이미 값이 있는 행은 건드리지 않는다.
    let agentCopied = 0;
    if (applyToUnsetAgents === true) {
      const copied = await client.query(
        `UPDATE company_agent_ids
            SET cost_per_sms = COALESCE(cost_per_sms, $2),
                cost_per_lms = COALESCE(cost_per_lms, $3),
                cost_per_mms = COALESCE(cost_per_mms, $4),
                cost_per_kakao = COALESCE(cost_per_kakao, $5),
                cost_per_brand = COALESCE(cost_per_brand, $6)
          WHERE company_id = $1::uuid
            AND (cost_per_sms IS NULL OR cost_per_lms IS NULL OR cost_per_mms IS NULL
                 OR cost_per_kakao IS NULL OR cost_per_brand IS NULL)`,
        [id, values.cost_per_sms, values.cost_per_lms, values.cost_per_mms, values.cost_per_kakao,
         values.cost_per_brand]
      );
      agentCopied = copied.rowCount || 0;
    }

    await client.query('COMMIT');

    await recordAuditLog({
      actorUserId: req.user?.userId,
      action: 'company_unit_price_update',
      targetType: 'company',
      targetId: id,
      details: {
        company_name: updated.rows[0].company_name,
        basis: { before: before.rows[0].unit_price_basis, after: 'vat_excluded' },
        before: before.rows[0],
        after: updated.rows[0],
        agent_rows_filled: agentCopied,
      },
      req,
    });

    return res.json({
      success: true,
      company: updated.rows[0],
      agent_rows_filled: agentCopied,
      message: agentCopied > 0
        ? `단가를 저장했습니다. 단가가 비어 있던 발송ID ${agentCopied}건에 함께 적용했습니다.`
        : '단가를 저장했습니다.',
    });
  } catch (error: any) {
    try { await client.query('ROLLBACK'); } catch { /* 이미 종료된 트랜잭션 */ }
    const msg = error?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({
        success: false,
        error: 'DB 마이그레이션 필요: 운영자에게 companies.unit_price_basis·cost_per_brand_nonfriend ALTER 실행 요청',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    console.error('단가 저장 실패:', error);
    return res.status(500).json({ success: false, error: '단가 저장 실패' });
  } finally {
    client.release();
  }
});

// 회사 수정
// ============================================================
// ★ 2026-08-18 발신번호 회선 정책 (전송자격인증 2.1)
//   가입자 유형과 회사별 상한을 원자적으로 쓴다. 단가와 같은 이유로 전용 endpoint다 —
//   위 PUT /companies/:id는 파라미터가 40개 가까워, 거기 끼우면 번호가 밀려 조용한 회귀가 난다.
//
//   ⛔ 상한은 신규 등록에만 걸린다(기존 보유분 불변). 미설정 = 제한 없음 = 현행 유지.
//   ⛔ 개인·외국인은 기준값 고정이라 상한 입력을 받지 않는다(무선 3/2 · 유선 5).
// ============================================================
// ============================================================
// ★ 2026-08-18 금칙어 차단 체계 (전송자격인증 5.2)
//   요소 1~5개(★1022 하한 2 → 1 · 기준 원문 그대로). 하나짜리를 차단으로 둘 때는 오탐 확인을 먼저 본다.
//   ★1003 차단 승격 — 규칙마다 탐지(detect) · 차단(block)을 고른다. 새 규칙은 탐지로 시작하고,
//      오탐 시뮬레이션을 본 뒤 모드 전환 라우트(PATCH …/mode)로만 차단으로 올린다(전환은 감사 기록).
//      차단은 발송 경로마다 차감 앞에서 판정한다(근거 = utils/spam-block.ts 머리).
//   컨트롤타워 = utils/spam-block.ts
// ============================================================
router.get('/spam-block/rules', authenticate, requireSuperAdmin, requireAdminArea('spamBlock'), async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT r.id, r.name, r.elements, r.mode, r.source, r.note, r.is_active,
              r.exempt_company_ids, r.created_at, r.updated_at,
              (SELECT COUNT(*) FROM spam_block_hits h WHERE h.rule_id = r.id) AS hit_count
         FROM spam_block_rules r
        ORDER BY r.is_active DESC, r.created_at DESC`
    );
    // 차단 안내 문구 — 원본은 spam-block.ts 상수 하나(화면에 복사 금지)
    return res.json({ rules: result.rows, blockNotice: SPAM_BLOCK_NOTICE });
  } catch (error: any) {
    if (String(error?.message || '').includes('does not exist')) {
      return res.status(503).json({
        error: 'DB 마이그레이션 필요: spam_block_rules · spam_block_hits 생성 요청',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    console.error('금칙어 규칙 조회 실패:', error);
    return res.status(500).json({ error: '금칙어 규칙 조회 실패' });
  }
});

router.post('/spam-block/rules', authenticate, requireSuperAdmin, requireAdminArea('spamBlock'), async (req: Request, res: Response) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: '규칙 이름을 입력해주세요.' });

    const validated = validateElements(req.body?.elements);
    if (!validated.ok) return res.status(400).json({ error: validated.error });

    const source = String(req.body?.source || 'internal').trim();
    const exempt = Array.isArray(req.body?.exemptCompanyIds) ? req.body.exemptCompanyIds : [];

    // 새 규칙은 언제나 탐지로 시작한다 — 차단은 시뮬레이션을 본 뒤 모드 전환 라우트로만 올린다
    const result = await query(
      `INSERT INTO spam_block_rules
         (id, name, elements, mode, source, note, is_active, exempt_company_ids, created_by, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2::jsonb, 'detect', $3, $4, true, $5::uuid[], $6, NOW(), NOW())
       RETURNING id, name, elements, mode, source, is_active`,
      [name, JSON.stringify(validated.elements), source, String(req.body?.note || '').slice(0, 500) || null, exempt, req.user?.userId || null]
    );
    invalidateSpamBlockCache();

    await recordAuditLog({
      actorUserId: req.user?.userId,
      action: 'spam_block_rule_create',
      targetType: 'spam_block_rule',
      targetId: result.rows[0].id,
      details: { name, elements: validated.elements, source },
      req,
    });

    return res.json({ rule: result.rows[0] });
  } catch (error: any) {
    if (String(error?.message || '').includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: spam_block_rules 생성 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('금칙어 규칙 생성 실패:', error);
    return res.status(500).json({ error: '금칙어 규칙 생성 실패' });
  }
});

router.put('/spam-block/rules/:id', authenticate, requireSuperAdmin, requireAdminArea('spamBlock'), async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const beforeRes = await query('SELECT name, elements, is_active FROM spam_block_rules WHERE id = $1', [id]);
    if (beforeRes.rows.length === 0) return res.status(404).json({ error: '규칙을 찾을 수 없습니다.' });
    const before = beforeRes.rows[0];

    const has = (k: string) => Object.prototype.hasOwnProperty.call(req.body, k);

    let elements = before.elements;
    if (has('elements')) {
      const validated = validateElements(req.body.elements);
      if (!validated.ok) return res.status(400).json({ error: validated.error });
      elements = validated.elements;
    }

    // ⛔ mode는 여기서 바꾸지 않는다 — 전환은 PATCH …/mode 하나로만(전후 값을 감사 기록에 남긴다). 요청에 실려 와도 무시한다.

    // ★ 0818 Codex F9 — 미전송 필드를 구값으로 되쓰면 동시 수정이 서로를 덮는다(lost update).
    //   elements도 요청에 있을 때만 바꾼다.
    await query(
      `UPDATE spam_block_rules
          SET name = COALESCE($1, name),
              elements = COALESCE($2::jsonb, elements),
              note = COALESCE($3, note),
              is_active = COALESCE($4, is_active),
              exempt_company_ids = COALESCE($5::uuid[], exempt_company_ids),
              updated_at = NOW()
        WHERE id = $6`,
      [
        has('name') ? String(req.body.name).trim() : null,
        has('elements') ? JSON.stringify(elements) : null,
        has('note') ? String(req.body.note || '').slice(0, 500) : null,
        has('isActive') ? (req.body.isActive === true || req.body.isActive === 'true') : null,
        has('exemptCompanyIds') && Array.isArray(req.body.exemptCompanyIds) ? req.body.exemptCompanyIds : null,
        id,
      ]
    );
    invalidateSpamBlockCache();

    await recordAuditLog({
      actorUserId: req.user?.userId,
      action: 'spam_block_rule_update',
      targetType: 'spam_block_rule',
      targetId: id,
      // 규칙 활성/비활성은 심사에서 "누가 언제 무엇을 켰나"의 근거가 된다
      details: { before: { isActive: before.is_active }, after: { isActive: has('isActive') ? req.body.isActive : before.is_active } },
      req,
    });

    return res.json({ success: true });
  } catch (error: any) {
    if (String(error?.message || '').includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: spam_block_rules 생성 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('금칙어 규칙 수정 실패:', error);
    return res.status(500).json({ error: '금칙어 규칙 수정 실패' });
  }
});

/**
 * ★1003 차단 승격 — 규칙 하나의 탐지 · 차단 전환. 모드를 바꾸는 길은 이것 하나다.
 *   전후 값은 한 문장으로 잡는다(행 잠금 뒤 갱신) — 동시 전환이 서로의 "전" 값을 덮어 감사 기록이 어긋나지 않게.
 *   차단으로 올린 순간부터 발송 경로의 차감 앞 판정이 이 규칙으로 막는다(규칙 캐시를 바로 비운다).
 */
router.patch('/spam-block/rules/:id/mode', authenticate, requireSuperAdmin, requireAdminArea('spamBlock'), async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    if (!UUID_RE.test(String(id || ''))) return res.status(400).json({ error: '규칙을 찾을 수 없습니다.' });
    const raw = req.body?.mode;
    if (raw !== 'detect' && raw !== 'block') {
      return res.status(400).json({ error: '모드는 탐지(detect) 또는 차단(block)이어야 합니다.' });
    }
    // 차단으로 올릴 때는 지금 기준의 요소 검증을 다시 통과해야 한다(규칙 로드도 같은 검증으로 거른다).
    if (raw === 'block') {
      const current = await query(`SELECT elements FROM spam_block_rules WHERE id = $1::uuid`, [id]);
      if (current.rows.length === 0) return res.status(404).json({ error: '규칙을 찾을 수 없습니다.' });
      const checked = validateElements(current.rows[0].elements);
      if (!checked.ok) {
        return res.status(400).json({ error: `이 규칙은 차단으로 올릴 수 없습니다. ${checked.error} 요소를 고쳐 다시 등록해 주세요.` });
      }
    }
    const updated = await query(
      `WITH prev AS (SELECT id, mode FROM spam_block_rules WHERE id = $2::uuid FOR UPDATE)
       UPDATE spam_block_rules r
          SET mode = $1, updated_at = NOW()
         FROM prev
        WHERE r.id = prev.id
       RETURNING prev.mode AS before_mode, r.mode AS after_mode, r.name, r.is_active`,
      [raw, id]
    );
    if (updated.rows.length === 0) return res.status(404).json({ error: '규칙을 찾을 수 없습니다.' });
    invalidateSpamBlockCache();
    const row = updated.rows[0];

    await recordAuditLog({
      actorUserId: req.user?.userId,
      action: 'spam_block_rule_mode',
      targetType: 'spam_block_rule',
      targetId: id,
      details: { name: row.name, before: { mode: parseBlockMode(row.before_mode) }, after: { mode: parseBlockMode(row.after_mode) }, isActive: row.is_active },
      req,
    });

    return res.json({ success: true, mode: parseBlockMode(row.after_mode) });
  } catch (error: any) {
    if (String(error?.message || '').includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: spam_block_rules 생성 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('금칙어 규칙 모드 전환 실패:', error);
    return res.status(500).json({ error: '금칙어 규칙 모드 전환 실패' });
  }
});

/**
 * ★ 오탐 확인 — 규칙을 실제 발송 문안에 돌려본다(차단하지 않는다).
 *   검증 없이 차단 모드로 올리지 않기 위한 장치다.
 *   ★1003 입력은 차감 앞 차단과 **같은 함수**(composeSpamCheckText)로 만든다 — 제목 · 본문 · (광고) 부착까지 같은 모양.
 */
router.post('/spam-block/simulate', authenticate, requireSuperAdmin, requireAdminArea('spamBlock'), async (req: Request, res: Response) => {
  try {
    const validated = validateElements(req.body?.elements);
    if (!validated.ok) return res.status(400).json({ error: validated.error });

    const days = Math.min(Math.max(Number(req.body?.days) || 7, 1), 30);
    const sampleLimit = 20;

    // 최근 발송 문안 — 캠페인 본문 기준(고객 개인정보가 아니라 문안이다)
    const contents = await query(
      // ★ 0818 Codex F3 — `campaigns.message`는 존재하지 않는다(SCHEMA 실측 = message_content).
      //   그대로 뒀으면 시뮬레이션이 늘 0건을 돌려주고 "오탐 없음"으로 오독됐다.
      `SELECT id, company_id, message_content, subject, message_subject, message_type, is_ad, created_at
         FROM campaigns
        WHERE created_at > NOW() - INTERVAL '1 day' * $1
          AND message_content IS NOT NULL AND message_content <> ''
        ORDER BY created_at DESC
        LIMIT 5000`,
      [days]
    );

    const probe = {
      id: 'simulation', name: 'simulation', elements: validated.elements,
      mode: 'block' as const, source: 'simulation', exemptCompanyIds: [],
    };
    const matched: Array<{ campaignId: string; companyId: string; sample: string }> = [];
    for (const row of contents.rows) {
      // 차단과 같은 입력 — 제목은 발송이 쓰는 subject, 비어 있으면 message_subject(원본 제목)
      const probeContent = composeSpamCheckText({
        message: String(row.message_content ?? ''),
        subject: String(row.subject || row.message_subject || ''),
        msgType: String(row.message_type || ''),
        isAd: row.is_ad === true,
      });
      if (matchesRule(probe, probeContent)) {
        if (matched.length < sampleLimit) {
          matched.push({ campaignId: row.id, companyId: row.company_id, sample: maskSample(probeContent).slice(0, 120) });
        } else {
          matched.push({ campaignId: row.id, companyId: row.company_id, sample: '' });
        }
      }
    }

    return res.json({
      scannedDays: days,
      scanned: contents.rows.length,
      matchedCount: matched.length,
      samples: matched.filter((m) => m.sample).slice(0, sampleLimit),
      note: '실제 발송 문안에 규칙을 돌려본 결과입니다. 정상 문자가 잡히면 조합을 더 좁혀주세요.',
    });
  } catch (error) {
    console.error('금칙어 시뮬레이션 실패:', error);
    return res.status(500).json({ error: '금칙어 시뮬레이션 실패' });
  }
});

router.get('/spam-block/hits', authenticate, requireSuperAdmin, requireAdminArea('spamBlock'), async (req: Request, res: Response) => {
  try {
    // ★ 2026-10-07 쪽 넘김(Harold: 20건씩) — 옛: 최근 100건을 한 번에 내려 목록이 길고 100건 밖은 볼 수 없었다
    const pageSize = 20;
    const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });
    const [result, cnt] = await Promise.all([
      query(
        `SELECT h.id, h.rule_id, r.name AS rule_name, h.company_id, c.company_name,
                h.send_source, h.mode, h.action_taken, h.affected_rows, h.content_sample, h.created_at
           FROM spam_block_hits h
           LEFT JOIN spam_block_rules r ON r.id = h.rule_id
           LEFT JOIN companies c ON c.id = h.company_id
          ORDER BY h.created_at DESC
          LIMIT $1 OFFSET $2`,
        [pageSize, (page - 1) * pageSize]
      ),
      query(`SELECT COUNT(*)::int AS n FROM spam_block_hits`),
    ]);
    return res.json({ hits: result.rows, total: cnt.rows[0]?.n || 0, page, pageSize });
  } catch (error: any) {
    if (String(error?.message || '').includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: spam_block_hits 생성 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('금칙어 탐지 이력 조회 실패:', error);
    return res.status(500).json({ error: '금칙어 탐지 이력 조회 실패' });
  }
});

// ============================================================
// ★ 2026-08-19 국외 접근 통제 (전송자격인증 2.2)
//   ⛔ 이 화면이 만지는 값은 **전 고객의 로그인**을 막을 수 있다.
//      시행은 `GEO_BLOCK_ENFORCE_FROM` env로만 열린다 — 화면에는 켜는 스위치를 두지 않는다.
//   ⛔ 사람만 국가로 판정한다. SDK·싱크에이전트는 회사별 등록 출발지(scope=company_api·company_agent)로만 통제한다.
//   컨트롤타워 = utils/geo-access.ts
// ============================================================
const GEO_MIGRATION_HINT = {
  error: 'DB 마이그레이션 필요: geo_allow_cidrs · access_origin_allowlist 생성 요청',
  code: 'DB_MIGRATION_PENDING',
};
// IPv4 · IPv6 CIDR 모양. 실제 유효성은 PG의 ::cidr 캐스팅이 확정한다(트랜잭션 안이라 실패 시 롤백)

router.get('/geo/status', authenticate, requireSuperAdmin, requireAdminArea('geoAccess'), async (req: Request, res: Response) => {
  try {
    // ★ 2026-10-08 본인 전용 계정(PRIVATE_ACCESS_LOGIN_IDS)의 예외는 본인에게만 센다(목록 · 건수 같은 기준)
    const hidden = await hiddenAccessOwnerIds(req.user?.userId);
    const [cidrs, exceptions] = await Promise.all([
      query(`SELECT COUNT(*)::int AS n, MAX(updated_at) AS updated_at FROM geo_allow_cidrs`),
      query(`SELECT COUNT(*)::int AS n FROM access_origin_allowlist WHERE is_active = true AND (user_id IS NULL OR user_id::text <> ALL($1::text[])) AND NOT (scope = 'global' AND COALESCE(approved_by::text, '') = ANY($1::text[]))`, [hidden]),
    ]);
    return res.json({
      cidrCount: cidrs.rows[0]?.n || 0,
      cidrUpdatedAt: cidrs.rows[0]?.updated_at || null,
      exceptionCount: exceptions.rows[0]?.n || 0,
      // 시행 여부는 env가 소유한다 — 화면은 상태만 보여준다
      enforced: isGeoBlockEnforced(),
      enforceFrom: process.env.GEO_BLOCK_ENFORCE_FROM || null,
      // 차단 시 이용자에게 나가는 안내 — 원본은 geo-access.ts 상수 하나(화면에 복사 금지)
      blockNotice: GEO_BLOCK_NOTICE,
    });
  } catch (error: any) {
    if (isGeoSchemaMissing(error)) return res.status(503).json(GEO_MIGRATION_HINT);
    console.error('국외 통제 현황 조회 실패:', error);
    return res.status(500).json({ error: '국외 통제 현황 조회 실패' });
  }
});

/**
 * ★ 2026-10-07 국내 대역 일괄 교체 · 되돌리기 라우트 삭제(Harold) — 「어디가 한국 IP 인가」 기준표는 직원 화면에서 바꾸는 값이 아니다.
 *   1007 그 칸에 IP 하나가 들어가 기준표가 1개가 되며 국내 로그인이 전부 막혔다. 갱신 = 서버 명령(status/OPS.md §2-2-F) · 직원은 예외 승인만.
 */
/** ★ 2026-11-18 C143 M1(R73) — 접근 예외 목록 상한(최근 · 활성 먼저) · 넘으면 truncated */
const GEO_EXCEPTIONS_LIMIT = 300;
router.get('/geo/exceptions', authenticate, requireSuperAdmin, requireAdminArea('geoAccess'), async (req: Request, res: Response) => {
  try {
    // ★ 2026-10-08 본인 전용 계정의 예외 행은 본인에게만(기록은 남는다 · 화면 조회만 거른다)
    const hidden = await hiddenAccessOwnerIds(req.user?.userId);
    const result = await query(
      `SELECT a.id, a.scope, a.company_id, a.user_id,
              host(a.cidr) || '/' || masklen(a.cidr) AS cidr,
              a.reason, a.approved_by, a.approved_at, a.expires_at, a.is_active,
              (a.expires_at IS NOT NULL AND a.expires_at <= NOW()) AS is_expired,
              c.company_name, u.login_id,
              s.name AS approver_name, s.login_id AS approver_login_id
         FROM access_origin_allowlist a
         LEFT JOIN companies c ON c.id = a.company_id
         LEFT JOIN users u ON u.id = a.user_id
         LEFT JOIN super_admins s ON s.id = a.approved_by
        WHERE (a.user_id IS NULL OR a.user_id::text <> ALL($1::text[]))
          -- ★1008 본인 전용 계정이 직접 승인한 global 예외(출장 IP)도 본인에게만 — 슈퍼관리자는 user_id 칸(→ users)에 못 들어가 global 로 건다
          AND NOT (a.scope = 'global' AND COALESCE(a.approved_by::text, '') = ANY($1::text[]))
        ORDER BY a.is_active DESC, a.approved_at DESC
        LIMIT ${GEO_EXCEPTIONS_LIMIT + 1}`,
      [hidden]
    );
    // ★ 2026-11-18 C143 M1(뿌리 R73) — 상한 + 1 로 읽어 넘으면 자르고 알린다(옛: 300 에서 말없이 잘림)
    const truncated = result.rows.length > GEO_EXCEPTIONS_LIMIT;
    return res.json({ exceptions: truncated ? result.rows.slice(0, GEO_EXCEPTIONS_LIMIT) : result.rows, truncated });
  } catch (error: any) {
    if (isGeoSchemaMissing(error)) return res.status(503).json(GEO_MIGRATION_HINT);
    console.error('접근 예외 조회 실패:', error);
    return res.status(500).json({ error: '접근 예외 조회 실패' });
  }
});

/** 예외 승인 — 사유가 없으면 등록되지 않는다. 이 기록이 기준이 요구하는 "예외 승인 이력"이다 */
router.post('/geo/exceptions', authenticate, requireSuperAdmin, requireAdminArea('geoAccess'), async (req: Request, res: Response) => {
  try {
    const scope = String(req.body?.scope || '');
    if (!['user', 'company_api', 'company_agent', 'company_plugin', 'global'].includes(scope)) {
      return res.status(400).json({ error: '범위는 user · company_api · company_agent · company_plugin · global 중 하나여야 합니다.' });
    }
    const cidr = String(req.body?.cidr || '').trim();
    const cidrCheck = validateCidrToken(cidr);
    if (!cidrCheck.ok) {
      return res.status(400).json({ error: `CIDR 형식(예: 203.0.113.0/24)으로 입력해주세요. 단일 IP는 /32입니다. ${cidrCheck.reason}` });
    }
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ error: '승인 사유를 입력해주세요. 사유 없는 예외는 등록할 수 없습니다.' });

    // ★ 2026-10-07 대상 = UUID · 로그인 아이디 · 회사 이름 모두 받는다(CT 가 UUID 로 바꾼다 · 못 찾으면 400 사유)
    let companyId: string | null = null;
    let userId: string | null = null;
    if (scope === 'user') {
      const t = await resolveExceptionTarget('user', req.body?.userId);
      if (!t.ok) return res.status(400).json({ error: t.reason });
      userId = t.id;
    } else if (scope === 'company_api' || scope === 'company_agent' || scope === 'company_plugin') {
      const t = await resolveExceptionTarget('company', req.body?.companyId);
      if (!t.ok) return res.status(400).json({ error: t.reason });
      companyId = t.id;
    }
    // ★ 2026-10-02 허용 만료일(전송자격인증 2.2 ③) — 검사 없이 DB에 넘기던 값을 CT가 거른다. 비우면 기한 없음
    const expiry = parseExceptionExpiry(req.body?.expiresAt);
    if (!expiry.ok) return res.status(400).json({ error: expiry.reason });

    // ★ 2026-10-29 INSERT = geo-access CT 한 벌(싱크 키 발급 CT 와 같이 쓴다 · 문장 그대로)
    const id = await insertOriginException(query, {
      scope, companyId, userId, cidr, reason, approvedBy: req.user?.userId || null, expiresAt: expiry.value,
    });

    await recordAuditLog({
      actorUserId: req.user?.userId,
      action: 'access_origin_exception_granted',
      targetType: 'access_origin_allowlist',
      targetId: id,
      details: { scope, companyId, userId, cidr, reason, expiresAt: expiry.value },
      req,
    });
    return res.json({ id });
  } catch (error: any) {
    if (isGeoSchemaMissing(error)) return res.status(503).json(GEO_MIGRATION_HINT);
    console.error('접근 예외 등록 실패:', error);
    return res.status(500).json({ error: '접근 예외 등록 실패' });
  }
});

/** 예외 회수 — 지우지 않고 비활성으로 남긴다. 이력이 사라지면 심사에 낼 것이 없다 */
router.delete('/geo/exceptions/:id', authenticate, requireSuperAdmin, requireAdminArea('geoAccess'), async (req: Request, res: Response) => {
  try {
    const r = await query(
      `UPDATE access_origin_allowlist SET is_active = false WHERE id = $1 AND is_active = true RETURNING id`,
      [req.params.id]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: '활성 예외를 찾을 수 없습니다.' });
    await recordAuditLog({
      actorUserId: req.user?.userId,
      action: 'access_origin_exception_revoked',
      targetType: 'access_origin_allowlist',
      targetId: req.params.id,
      details: { reason: String(req.body?.reason || '') || null },
      req,
    });
    return res.json({ success: true });
  } catch (error: any) {
    if (isGeoSchemaMissing(error)) return res.status(503).json(GEO_MIGRATION_HINT);
    console.error('접근 예외 회수 실패:', error);
    return res.status(500).json({ error: '접근 예외 회수 실패' });
  }
});

// ============================================================
// ★ 2026-08-27 직원 계정·권한 (전송자격인증 3.2·3.3)
//   컨트롤타워 = utils/admin-role.ts (권한분류표의 유일한 원본)
//   ⛔ 등급 변경은 `super`만. 이 게이트가 없으면 하위 등급이 스스로를 올릴 수 있다.
//   ⛔ 사유 없는 변경은 받지 않는다 — 기준 3.3이 요구하는 것은 "변경 이력 **및 사유** 관리대장"이다.
// ============================================================

/**
 * ★ 2026-10-03 내 등급으로 열 수 있는 축 — 슈퍼관리자 화면의 메뉴 노출용(보안 · 인증 묶음).
 * 판정은 등급표 CT(`readMapFor`)가 한다. 화면은 이 결과로 숨기기만 하고, 실제 차단은 각 라우트가 같은 등급표로 한다.
 */
router.get('/my-permissions', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const role = await fetchAdminRole(req.user?.userId);
  // ★ 2026-11-09 canWrite = 버튼 숨김용(로그인 차단 수동 차단 = 대표 · 지원팀장 · 지원팀원 숨김) · 판정 = 등급표 CT writeMapFor
  return res.json({ role, canRead: readMapFor(role), canWrite: writeMapFor(role) });
});

/** 계정 목록 + 권한분류표 + 내 등급 — 화면은 표를 스스로 만들지 않고 이 응답을 그린다 */
router.get('/admin-accounts', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const myRole = await fetchAdminRole(req.user?.userId);
    if (!canRead(myRole, 'adminAccounts')) {
      return res.status(403).json({ error: '직원 계정은 대표 · 지원팀장 등급에서만 볼 수 있습니다.' });
    }
    const result = await query(
      `SELECT id, login_id, name, email, role, is_active, created_at, last_login_at
         FROM super_admins
        ORDER BY is_active DESC, created_at`
    );
    return res.json({
      accounts: result.rows.map((r: any) => ({ ...r, role: normalizeAdminRole(r.role) })),
      matrix: PERMISSION_MATRIX,
      roles: ADMIN_ROLES.map((r) => ({ value: r, label: ADMIN_ROLE_LABEL[r], desc: ADMIN_ROLE_DESC[r] })),
      levelLabels: ACCESS_LEVEL_LABEL,
      myRole,
      // ★ 2026-10-03 지원팀장은 조회만 — 화면이 등급 · 생성 · 중지 버튼을 이 값으로 숨긴다(쓰기 라우트는 각자 canWrite 로 막는다)
      canWrite: canWrite(myRole, 'adminAccounts'),
    });
  } catch (error: any) {
    console.error('관리자 계정 조회 실패:', error);
    return res.status(500).json({ error: '관리자 계정 조회 실패' });
  }
});

/** 등급 변경 — 사유 필수. 이 기록이 3.3 「접근권한 변경 이력 및 사유 관리대장」이 된다 */
router.patch('/admin-accounts/:id/role', authenticate, requireSuperAdmin, requireUuidId, async (req: Request, res: Response) => {
  try {
    const myRole = await fetchAdminRole(req.user?.userId);
    if (!canWrite(myRole, 'adminAccounts')) {
      return res.status(403).json({ error: '등급 변경은 대표 등급에서만 가능합니다.' });
    }
    const { id } = req.params;
    const nextRole = String(req.body?.role || '').trim().toLowerCase();
    if (!(ADMIN_ROLES as string[]).includes(nextRole)) {
      return res.status(400).json({ error: '알 수 없는 등급입니다.' });
    }
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ error: '변경 사유를 입력해주세요.' });

    const before = await query('SELECT login_id, name, role FROM super_admins WHERE id = $1', [id]);
    if (before.rows.length === 0) return res.status(404).json({ error: '계정을 찾을 수 없습니다.' });
    const prevRole = normalizeAdminRole(before.rows[0].role);

    // ⛔ 마지막 대표를 강등하면 관리자 계정 화면에 아무도 못 들어간다(복구는 DB 직접 수정뿐)
    if (prevRole === 'super' && nextRole !== 'super') {
      const supers = await query(
        `SELECT COUNT(*)::int AS n FROM super_admins WHERE is_active = true AND LOWER(COALESCE(role,'')) = 'super' AND id <> $1`,
        [id]
      );
      if ((supers.rows[0]?.n || 0) === 0) {
        return res.status(400).json({ error: '마지막 대표 등급 계정은 강등할 수 없습니다.' });
      }
    }

    await query('UPDATE super_admins SET role = $1 WHERE id = $2', [nextRole, id]);
    await recordAuditLog({
      actorUserId: req.user?.userId || null,
      action: 'admin_role_changed',
      targetType: 'super_admin',
      targetId: id,
      details: {
        login_id: before.rows[0].login_id,
        name: before.rows[0].name,
        before: prevRole,
        after: nextRole,
        reason,
      },
      req,
    });
    return res.json({ success: true });
  } catch (error: any) {
    console.error('관리자 등급 변경 실패:', error);
    return res.status(500).json({ error: '관리자 등급 변경 실패' });
  }
});

/**
 * 직원 계정 생성 — 3.2 「계정 목록」·3.3 「계정 생성 로그」의 원천.
 * ⛔ 초기 비밀번호는 **해시만** 저장하고 감사 로그 details에 어떤 형태로도 넣지 않는다(감사 로그는 열람 대상이다).
 * ⛔ `must_change_password = true`로 만든다 — 만든 사람이 아는 비밀번호로 계속 쓰게 두지 않는다.
 */
router.post('/admin-accounts', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const myRole = await fetchAdminRole(req.user?.userId);
    if (!canWrite(myRole, 'adminAccounts')) {
      return res.status(403).json({ error: '계정 생성은 대표 등급에서만 가능합니다.' });
    }
    const loginId = String(req.body?.loginId || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,50}$/.test(loginId)) {
      return res.status(400).json({ error: '아이디는 영문 소문자·숫자·밑줄 3~50자입니다.' });
    }
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: '이름을 입력해주세요.' });
    const email = String(req.body?.email || '').trim() || null;
    const role = String(req.body?.role || '').trim().toLowerCase();
    if (!(ADMIN_ROLES as string[]).includes(role)) {
      return res.status(400).json({ error: '알 수 없는 등급입니다.' });
    }
    const password = String(req.body?.password || '');
    if (password.length < 10) {
      return res.status(400).json({ error: '초기 비밀번호는 10자 이상이어야 합니다.' });
    }

    const dup = await query('SELECT id FROM super_admins WHERE LOWER(login_id) = $1', [loginId]);
    if (dup.rows.length > 0) {
      return res.status(400).json({ error: '이미 있는 아이디입니다.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const created = await query(
      `INSERT INTO super_admins (id, login_id, password_hash, name, email, role, is_active, must_change_password, created_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, true, true, NOW())
       RETURNING id`,
      [loginId, passwordHash, name, email, role]
    );
    await recordAuditLog({
      actorUserId: req.user?.userId || null,
      action: 'admin_account_created',
      targetType: 'super_admin',
      targetId: created.rows[0].id,
      details: { login_id: loginId, name, role, reason: String(req.body?.reason || '').trim() || '신규 직원 계정 발급' },
      req,
    });
    // 최초 로그인에서 OTP 등록 화면이 자동으로 뜬다(totp_enabled 미설정) — 별도 안내가 필요하다
    return res.json({ success: true, id: created.rows[0].id });
  } catch (error: any) {
    const msg = String(error?.message || '');
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({
        error: 'DB 마이그레이션 필요: super_admins ALTER 실행 요청 (must_change_password)',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    console.error('관리자 계정 생성 실패:', error);
    return res.status(500).json({ error: '관리자 계정 생성 실패' });
  }
});

/** 직원 계정 사용 중지·재개 — 3.3 「계정 삭제 로그」. 행을 지우지 않는다(지우면 심사에 낼 이력이 사라진다) */
router.patch('/admin-accounts/:id/active', authenticate, requireSuperAdmin, requireUuidId, async (req: Request, res: Response) => {
  try {
    const myRole = await fetchAdminRole(req.user?.userId);
    if (!canDelete(myRole, 'adminAccounts')) {
      return res.status(403).json({ error: '계정 사용 중지는 대표 등급에서만 가능합니다.' });
    }
    const { id } = req.params;
    const nextActive = req.body?.isActive === true;
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ error: '사유를 입력해주세요.' });
    if (id === req.user?.userId && !nextActive) {
      return res.status(400).json({ error: '자기 계정은 중지할 수 없습니다.' });
    }

    const before = await query('SELECT login_id, name, role, is_active FROM super_admins WHERE id = $1', [id]);
    if (before.rows.length === 0) return res.status(404).json({ error: '계정을 찾을 수 없습니다.' });

    // ⛔ 마지막 활성 대표를 중지하면 관리자 계정 화면에 아무도 못 들어간다(복구는 DB 직접 수정뿐)
    if (!nextActive && normalizeAdminRole(before.rows[0].role) === 'super') {
      const supers = await query(
        `SELECT COUNT(*)::int AS n FROM super_admins WHERE is_active = true AND LOWER(COALESCE(role,'')) = 'super' AND id <> $1`,
        [id]
      );
      if ((supers.rows[0]?.n || 0) === 0) {
        return res.status(400).json({ error: '마지막 대표 등급 계정은 중지할 수 없습니다.' });
      }
    }

    await query('UPDATE super_admins SET is_active = $1 WHERE id = $2', [nextActive, id]);

    // ★2026-10-03 전송자격인증 3.3 — 중지는 **지금 접속 중인 세션까지** 끊는다. 로그인 게이트(is_active)는 새 로그인만 막고,
    //   이미 받은 토큰은 세션 행이 살아 있는 한 그대로 통과한다(인증 미들웨어는 세션 행만 본다).
    //   계정을 먼저 막은 뒤 끊는다 — 순서가 반대면 그 사이 새 로그인이 생긴다. 끊은 뒤 남은 세션을 다시 세어 0 을 확인한다.
    let sessionsEnded = 0;
    if (!nextActive) {
      const countLive = async () => Number((await query(
        'SELECT COUNT(*)::int AS n FROM user_sessions WHERE user_id = $1 AND is_active = true', [id]
      )).rows[0]?.n || 0);
      sessionsEnded = await invalidateUserSessions(id);
      // 끊는 순간 진행 중이던 로그인이 세션을 만들었을 수 있다 — 한 번 더 끊고 다시 센다
      if (await countLive() > 0) sessionsEnded += await invalidateUserSessions(id);
      const remaining = await countLive();
      if (remaining > 0) {
        console.error(`[admin-accounts] 사용 중지 뒤 접속이 남았다 admin=${id} remaining=${remaining}`);
        return res.status(500).json({ error: '계정은 중지했지만 접속 중인 세션을 모두 끊지 못했습니다. 다시 시도해 주세요.' });
      }
    }

    await recordAuditLog({
      actorUserId: req.user?.userId || null,
      action: nextActive ? 'admin_account_enabled' : 'admin_account_disabled',
      targetType: 'super_admin',
      targetId: id,
      details: { login_id: before.rows[0].login_id, name: before.rows[0].name, reason, ...(nextActive ? {} : { sessionsEnded }) },
      req,
    });
    return res.json({ success: true, ...(nextActive ? {} : { sessionsEnded }) });
  } catch (error: any) {
    console.error('관리자 계정 상태 변경 실패:', error);
    return res.status(500).json({ error: '관리자 계정 상태 변경 실패' });
  }
});

/** 등급 변경 이력 — 3.3 관리대장. 원천은 audit_logs(신규 테이블 0) */
router.get('/admin-accounts/history', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const myRole = await fetchAdminRole(req.user?.userId);
    if (!canRead(myRole, 'adminAccounts')) {
      return res.status(403).json({ error: '직원 계정은 대표 · 지원팀장 등급에서만 볼 수 있습니다.' });
    }
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 100, maxLimit: 300 }).limit;
    const result = await query(
      `SELECT l.id, l.action, l.details, l.created_at, host(l.ip_address) AS ip_address,
              a.login_id AS actor_login_id, a.name AS actor_name
         FROM audit_logs l
         LEFT JOIN super_admins a ON a.id = l.user_id
        WHERE l.action IN ('admin_role_changed', 'admin_account_created', 'admin_account_disabled', 'admin_account_enabled')
        ORDER BY l.created_at DESC
        LIMIT $1`,
      [limit]
    );
    return res.json({ history: result.rows });
  } catch (error: any) {
    console.error('관리자 권한 변경 이력 조회 실패:', error);
    return res.status(500).json({ error: '관리자 권한 변경 이력 조회 실패' });
  }
});

/** 국외 접근 이력 — 별도 테이블을 만들지 않고 `audit_logs`를 읽는다 */
router.get('/geo/hits', authenticate, requireSuperAdmin, requireAdminArea('geoHits'), async (req: Request, res: Response) => {
  try {
    // ★ 2026-08-24 이 이력의 원천이 audit_logs라 열람을 잠근다. 단 감사 로그 게이트와 축이 다르다 —
    //   Harold: 감사 로그 = ceo만 · 국외 접근 이력 = suran도(운영 담당). GEO_HITS_VIEWER_IDS 기본 'ceo,suran'.
    if (!(await isGeoHitsViewer(req.user?.userId))) {
      return res.status(403).json({ error: '접근 이력 열람 권한이 없습니다.' });
    }
    // ★ 2026-10-07 쪽 넘김(Harold: 20건씩) — 옛: 최근 200건을 한 번에 내려 목록이 끝없이 길고 200건 밖은 볼 수 없었다
    const pageSize = 20;
    const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });
    // ★ 2026-10-08 본인 전용 계정(PRIVATE_ACCESS_LOGIN_IDS · 기본 ceo)의 해외 접속 행은 본인에게만 — 이미 남은 행도 같이 걸러진다
    const hidden = await hiddenAccessOwnerIds(req.user?.userId);
    const [result, cnt] = await Promise.all([
      query(
        `SELECT l.id, l.action, l.details, host(l.ip_address) AS ip_address, l.created_at,
                u.login_id, c.company_name
           FROM audit_logs l
           LEFT JOIN users u ON u.id = l.user_id
           LEFT JOIN companies c ON c.id = u.company_id
          WHERE l.action IN ('foreign_access_detected', 'foreign_access_blocked')
            AND (l.user_id IS NULL OR l.user_id::text <> ALL($3::text[]))
          ORDER BY l.created_at DESC
          LIMIT $1 OFFSET $2`,
        [pageSize, (page - 1) * pageSize, hidden]
      ),
      query(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE action IN ('foreign_access_detected', 'foreign_access_blocked') AND (user_id IS NULL OR user_id::text <> ALL($1::text[]))`, [hidden]),
    ]);
    return res.json({ hits: result.rows, total: cnt.rows[0]?.n || 0, page, pageSize });
  } catch (error) {
    console.error('국외 접근 이력 조회 실패:', error);
    return res.status(500).json({ error: '국외 접근 이력 조회 실패' });
  }
});


router.get('/companies/:id/sender-line-policy', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    return res.json(await getSenderLinePolicy(req.params.id));
  } catch (error: any) {
    if (isLineLimitSchemaMissing(error)) {
      return res.status(503).json({
        error: 'DB 마이그레이션 필요: companies.subscriber_type · mobile_line_limit · landline_line_limit ALTER 실행 요청',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    console.error('발신번호 회선 정책 조회 실패:', error);
    return res.status(500).json({ error: '발신번호 회선 정책 조회 실패' });
  }
});

router.put('/companies/:id/sender-line-policy', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const rawType = String(req.body?.subscriberType ?? '').trim();
  const ALLOWED_TYPES = ['individual', 'foreigner', 'corporate'];

  try {
    if (rawType && !ALLOWED_TYPES.includes(rawType)) {
      return res.status(400).json({ error: '가입자 유형 값이 올바르지 않습니다.' });
    }

    // ★ 2026-09-27 한줄로 V2 R279 — 비우면 제한 없음 · 0·음수·숫자 아님은 거절(CT). 옛: 오류 없이 null(= 제한 없음)로 저장했다.
    const mobileParsed = parseLineLimitInput(req.body?.mobileLineLimit);
    const landlineParsed = parseLineLimitInput(req.body?.landlineLineLimit);
    if (!mobileParsed.ok || !landlineParsed.ok) {
      return res.status(400).json({ error: '회선 수 상한은 1 이상의 숫자로 입력하거나 비워 두어야 합니다(비우면 제한 없음).' });
    }
    const mobileLimit = mobileParsed.value;
    const landlineLimit = landlineParsed.value;

    const beforeRes = await query(
      'SELECT company_name, subscriber_type, mobile_line_limit, landline_line_limit FROM companies WHERE id = $1',
      [id]
    );
    if (beforeRes.rows.length === 0) {
      return res.status(404).json({ error: '고객사를 찾을 수 없습니다.' });
    }
    const before = beforeRes.rows[0];

    await query(
      `UPDATE companies
          SET subscriber_type = $1, mobile_line_limit = $2, landline_line_limit = $3, updated_at = NOW()
        WHERE id = $4`,
      [rawType || null, mobileLimit, landlineLimit, id]
    );

    await recordAuditLog({
      actorUserId: req.user?.userId,
      action: 'sender_line_policy_update',
      targetType: 'company',
      targetId: id,
      details: {
        companyName: before.company_name,
        before: {
          subscriberType: before.subscriber_type,
          mobileLineLimit: before.mobile_line_limit,
          landlineLineLimit: before.landline_line_limit,
        },
        after: { subscriberType: rawType || null, mobileLineLimit: mobileLimit, landlineLineLimit: landlineLimit },
      },
      req,
    });

    return res.json({
      success: true,
      subscriberType: rawType || null,
      mobileLineLimit: mobileLimit,
      landlineLineLimit: landlineLimit,
    });
  } catch (error: any) {
    if (isLineLimitSchemaMissing(error)) {
      return res.status(503).json({
        error: 'DB 마이그레이션 필요: companies.subscriber_type · mobile_line_limit · landline_line_limit ALTER 실행 요청',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    console.error('발신번호 회선 정책 저장 실패:', error);
    return res.status(500).json({ error: '발신번호 회선 정책 저장 실패' });
  }
});

router.put('/companies/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { 
    companyName, contactName, contactEmail, contactPhone,
    status, planId, rejectNumber, brandName,
    sendHourStart, sendHourEnd, dailyLimit, holidaySend, duplicateDays,
    // ★ 2026-07-26 단가 6종을 이 라우트에서 **받지 않는다.** 식별자를 없애 두면
    //   나중에 누가 다시 바인딩하려 해도 컴파일이 막는다(주석만으로는 못 막는다).
    //   단가는 기준(unit_price_basis)과 원자적으로 써야 해서 전용 엔드포인트 하나로 좁혔다:
    //   PUT /api/admin/companies/:id/unit-prices
    storeCodeList,
    businessNumber, ceoName, businessType, businessCategory, address,   // ★ 2026-12-24 C207 종목 = business_category(세금계산서 · 거래내역서 · 기본정보 탭이 읽는 칸 · 옛 businessItem = 아무도 읽지 않는 칸)
    allowCallbackSelfRegister, maxUsers, sessionTimeoutMinutes,
    approvalRequired, targetStrategy, lineGroupId, kakaoEnabled,
    subscriptionStatus,
    userIsolationEnabled,  // ★ D162-3 (2026-05-15) 수신거부 사용자격리 ON/OFF
    usageType,  // ★ 2026-07-03 사용구분: web / agent / both
    industryCode,  // ★ 2026-07-21 문안 생성 참조 업종(companies.industry_code) — 사업자등록증 업태/종목과 별개
  } = req.body;

  // ★ 2026-12-24 C207 — 옛 화면은 종목을 businessItem 으로 보내고 업태 · 업종도 연 때 값을 통째로 되돌린다 = 쓰기 0 · 409 새로 고침
  if ('businessItem' in (req.body || {})) return res.status(409).json({ error: BRAND_FORM_RELOAD_TEXT, code: 'BRAND_FORM_RELOAD' });
  if (usageType !== undefined && !['web', 'agent', 'both'].includes(usageType)) {
    return res.status(400).json({ error: 'usageType은 web/agent/both 중 하나여야 합니다.' });
  }

  // ★ 2026-07-21 업종 코드 정규화 — undefined=무변(미전송) / ''=미지정으로 클리어(NULL) / 유효코드=저장 / 그 외=거부.
  let industryCodeParam: string | null = null;
  if (industryCode !== undefined) {
    const ic = String(industryCode).trim();
    if (ic === '') {
      industryCodeParam = '';  // 클리어 신호 — SQL CASE에서 NULLIF로 NULL 저장
    } else if (isIndustryCode(ic)) {
      industryCodeParam = ic;
    } else {
      return res.status(400).json({ error: '유효하지 않은 업종 코드입니다.' });
    }
  }

  try {
    // ★ CT-17: planId 변경 시 TRIAL plan이면 'trial' 유지, 그 외 유료 플랜이면 'paid'(정식 구독).
    //   (과거 버그 ①: planId 있으면 무조건 'active'로 덮어써서 grant-trial 직후 재저장 시 체험 상태 파괴)
    //   (네이밍 정리 ②: 'active'는 companies.status(운영 활성)와 네이밍 충돌 → 구독 상태는 'paid'로 통일)
    // ★ 2026-07-28 요금제를 바꿀 때 체험 만료일(trial_expires_at)도 같은 UPDATE에서 정한다.
    //   그 전에는 이 라우트가 만료일을 아예 건드리지 않아, 체험 이력이 있는 회사에 무료체험을
    //   다시 주면 **옛 만료일이 그대로 남아 부여 즉시 만료 상태**가 됐고 다음 04:00에
    //   trial-downgrade-worker가 FREE로 강등했다(= 부여가 안 먹는 것처럼 보인 원인).
    //   체험 이력이 없는 회사는 반대로 만료일이 NULL로 남아 강등 대상에서도 빠지고(워커 조건이
    //   `trial_expires_at IS NOT NULL`), 화면 3곳의 "체험 중 D-n" 표시도 안 뜬다 — 어중간하게 남는다.
    //   상태·만료일 판정은 **요금제가 실제로 바뀐 경우에만** 한다 — 연락처만 고쳐도 planId가
    //   함께 실려 오면 진행 중인 체험이 조용히 'paid'로 덮이던 결함을 같은 자리에서 닫는다.
    let finalSubscriptionStatus: string | null = subscriptionStatus || null;
    let planIsTrial = false;
    let planTrialDays = 0;
    if (planId) {
      const planCodeRes = await query(
        `SELECT plan_code, COALESCE(trial_days, 0) AS trial_days FROM plans WHERE id = $1`,
        [planId],
      );
      planIsTrial = planCodeRes.rows[0]?.plan_code === 'TRIAL';
      planTrialDays = Number(planCodeRes.rows[0]?.trial_days) || 0;
    }

    // ★ 2026-06-11 감사: 회사 라인그룹 변경 추적 — 변경 전 값 확보
    let prevCompanyLineGroupId: string | null = null;
    if (lineGroupId) {
      const prevLg = await query('SELECT line_group_id FROM companies WHERE id = $1', [id]);
      prevCompanyLineGroupId = prevLg.rows[0]?.line_group_id ?? null;
    }

    // ★ 2026-07-25 요금제가 바뀌는 경로라 변경과 이력을 한 트랜잭션으로(Codex 지적 A·C).
    //   이 엔드포인트는 이력 배선이 빠져 있었다 — `SET plan_id` 리터럴 grep이 다중 컬럼 UPDATE의
    //   중간 줄(`plan_id = COALESCE($6, plan_id)`)을 못 잡았다. 전 출현 분류로 재검증해 찾았다.
    const planClient = await pool.connect();
    let result: any;
    try {
      await planClient.query('BEGIN');
      const beforePlan = await planClient.query(
        `SELECT plan_id, status, subscription_status, ${opt080CompanySql()} AS opt080_now, ${planTermManagedSql('companies')} AS plan_term_managed FROM companies WHERE id = $1::uuid FOR UPDATE`, [id]);
      if (beforePlan.rows.length === 0) {
        await planClient.query('ROLLBACK');
        return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
      }
      // ★2026-10-21 실사 준비 S3(D-19) — 이 칸으로 해지하면 상태만 바뀐다(계정 잠금 · 세션 · 사유 · 고지 · 기록 없음).
      //   해지는 해지 버튼(utils/company-terminate.ts) 한 길. 이미 해지인 회사의 저장(같은 값)은 그대로 받는다.
      if (status === 'terminated' && beforePlan.rows[0].status !== 'terminated') {
        await planClient.query('ROLLBACK');
        return res.status(400).json({ error: '해지는 회사 목록의 해지 버튼으로 처리합니다(사유 선택 · 계정 잠금 · 담당자 안내가 함께 됩니다).', code: 'TERMINATE_VIA_BUTTON' });
      }
      // ★ 2026-07-28 잠근 행에서 읽은 직전 플랜으로만 "실제 변경"을 판정한다(이력 기록과 같은 기준).
      //   planChanged=false면 구독 상태·체험 만료일을 건드리지 않는다.
      const planChanged =
        Boolean(planId) && String(beforePlan.rows[0].plan_id || '') !== String(planId);
      // ★ 2026-10-04 선불 이용 기간 중인 회사의 요금제 직접 변경은 막는다(설계 §5-1 · G4) — 돈이 걸린 판정은 신청 승인 CT 한 길.
      if (planChanged && beforePlan.rows[0].plan_term_managed === true) {
        await planClient.query('ROLLBACK');
        const e = planTermManagedError('요금제를 여기서 바꿀 수 없습니다');
        return res.status(e.status).json(e.body);
      }
      // ★ 2026-10-26 무료체험(TRIAL)은 체험 CT(grantFreeTrial) 한 길 — 만료일 · 체험 크레딧 · 이력(trial_start)이 함께 들어간다.
      //   이 UPDATE 는 요금제 칸을 건드리지 않고, 커밋 전에 같은 트랜잭션에서 CT 를 부른다(뿌리 대장 R6).
      const trialViaCt = planChanged && planIsTrial;
      const planChangedHere = planChanged && !trialViaCt;
      if (planChangedHere) finalSubscriptionStatus = 'paid';
      // ★ 2026-10-26 구독 상태 칸을 손으로 'trial' 로 바꾸면 만료일 없는 체험 상태가 생긴다(체험 부여 버튼 = 만료일 · 크레딧 · 이력 한 길).
      //   이미 체험 중인 회사의 저장(같은 값)은 그대로 받는다.
      if (subscriptionStatus === 'trial' && beforePlan.rows[0].subscription_status !== 'trial' && !trialViaCt) {
        await planClient.query('ROLLBACK');
        return res.status(400).json({ error: '체험 상태는 체험 부여 버튼(7일 · 1개월)으로 바꿉니다(만료일과 체험 크레딧이 함께 들어갑니다).', code: 'TRIAL_VIA_BUTTON' });
      }
      // ★ 2026-12-22 C201 ④ — 080 은 지금 적용 번호와 다를 때만 두 칸을 함께 쓴다(빈 값 = 지움). 옛: reject_number 만 써서, 발송이 먼저 읽는
      //   opt_out_080_number 가 옛 번호로 남아 바꾼 번호가 발송에 안 붙었다. 다른 칸만 고친 저장 = 발송 번호 그대로.
      const opt080Changed = rejectNumber != null
        && normalize080Number(rejectNumber) !== normalize080Number(beforePlan.rows[0].opt080_now);
      result = await planClient.query(`
      UPDATE companies
      SET company_name = COALESCE($1, company_name),
          contact_name = COALESCE($2, contact_name),
          contact_email = COALESCE($3, contact_email),
          contact_phone = COALESCE($4, contact_phone),
          status = COALESCE($5, status),
          plan_id = COALESCE($6, plan_id),
          -- ★ 2026-07-28 판정 축을 "planId가 실려 왔는가"($6)에서 "요금제가 실제로 바뀌었는가"($38)로 바꿨다.
          --   전자는 연락처만 고쳐도 planId가 함께 오면 진행 중인 체험을 'paid'로 덮었다.
          subscription_status = CASE WHEN $38::boolean IS TRUE THEN $31::varchar ELSE COALESCE($31, subscription_status) END,
          -- ★ 2026-07-28 체험 만료일도 같은 트랜잭션에서. 유료 요금제로 바뀌면 체험 만료일을 지운다.
          --   요금제가 안 바뀌면 손대지 않는다. 체험(TRIAL) 배정은 이 UPDATE 가 아니라 체험 CT 가 쓴다(★1026).
          trial_expires_at = CASE WHEN $38::boolean IS TRUE THEN NULL ELSE trial_expires_at END,
          reject_number = CASE WHEN $39::boolean THEN $7::varchar ELSE reject_number END,
          opt_out_080_number = CASE WHEN $39::boolean THEN $7::varchar ELSE opt_out_080_number END,
          brand_name = COALESCE($8, brand_name),
          send_start_hour = COALESCE($9, send_start_hour),
          send_end_hour = COALESCE($10, send_end_hour),
          daily_limit_per_customer = COALESCE($11, daily_limit_per_customer),
          holiday_send_allowed = COALESCE($12, holiday_send_allowed),
          duplicate_prevention_days = COALESCE($13, duplicate_prevention_days),
          cost_per_sms = COALESCE($14, cost_per_sms),
          cost_per_lms = COALESCE($15, cost_per_lms),
          cost_per_mms = COALESCE($16, cost_per_mms),
          cost_per_kakao = COALESCE($17, cost_per_kakao),
          -- ★ 2026-07-25 미전송(null)=무변 / ''=미설정으로 되돌림 / 값=저장.
          --   COALESCE만 쓰면 한 번 넣은 단가를 다시 비워 일반 단가 상속으로 되돌릴 수 없다.
          cost_per_test_sms = CASE WHEN $36::text IS NULL THEN cost_per_test_sms ELSE NULLIF($36::text, '')::numeric END,
          cost_per_test_lms = CASE WHEN $37::text IS NULL THEN cost_per_test_lms ELSE NULLIF($37::text, '')::numeric END,
          store_code_list = COALESCE($18, store_code_list),
          business_number = COALESCE($19, business_number),
          ceo_name = COALESCE($20, ceo_name),
          business_type = COALESCE($21, business_type),
          business_category = COALESCE($22, business_category),
          business_item = CASE WHEN $22 IS NULL THEN business_item END,
          address = COALESCE($23, address),
          allow_callback_self_register = COALESCE($24, allow_callback_self_register),
          max_users = COALESCE($25, max_users),
          session_timeout_minutes = COALESCE($26, session_timeout_minutes),
          approval_required = COALESCE($27, approval_required),
          target_strategy = COALESCE($28, target_strategy),
          line_group_id = COALESCE($29, line_group_id),
          kakao_enabled = COALESCE($30, kakao_enabled),
          user_isolation_enabled = COALESCE($33, user_isolation_enabled),
          usage_type = COALESCE($34, usage_type),
          -- ★ 2026-07-21 문안 참조 업종: null=무변 / ''=NULLIF로 미지정 클리어 / 코드=저장
          industry_code = CASE WHEN $35::text IS NULL THEN industry_code ELSE NULLIF($35, '') END,
          -- subscription_status는 위 plan_id CASE문에서 처리
          updated_at = NOW()
      WHERE id = $32
      RETURNING *
    `, [companyName, contactName, contactEmail, contactPhone, status, trialViaCt ? null : planId, normalizeOpt080Input(rejectNumber), brandName, sendHourStart, sendHourEnd, dailyLimit, holidaySend, duplicateDays, null /* ★2026-07-26 단가 쓰기 경로 통합 — 이 라우트는 단가를 더 이상 저장하지 않는다.
             기준(unit_price_basis)과 원자적으로 써야 하는 값이라 쓰기 경로를 하나로 좁혔다:
             PUT /api/admin/companies/:id/unit-prices */, null, null, null, storeCodeList ? JSON.stringify(storeCodeList) : null, businessNumber, ceoName, businessType, businessCategory, address, allowCallbackSelfRegister !== undefined ? allowCallbackSelfRegister : null, maxUsers || null, sessionTimeoutMinutes || null, approvalRequired !== undefined ? approvalRequired : null, targetStrategy || null, lineGroupId || null, kakaoEnabled !== undefined ? kakaoEnabled : null, finalSubscriptionStatus, id, userIsolationEnabled !== undefined ? userIsolationEnabled : null, usageType || null, industryCodeParam, null /* 테스트 단가도 위 전용 엔드포인트에서만 저장한다 */, null, planChangedHere, opt080Changed]);

      // 요금제가 실제로 바뀐 때만 기록한다(COALESCE라 planId가 null이면 미변경).
      const newPlanId = result.rows[0]?.plan_id;
      if (planId && newPlanId && String(newPlanId) !== String(beforePlan.rows[0].plan_id)) {
        await recordPlanChange({
          client: planClient,
          companyId: id,
          toPlanId: String(newPlanId),
          changeType: 'auto',
          changedBy: (req as any).user?.userId || null,
          reason: '회사 수정(요금제 변경·슈퍼관리자)',
          prevPlanIdHint: beforePlan.rows[0]?.plan_id ? String(beforePlan.rows[0].plan_id) : null,
        });
      }
      if (trialViaCt && result.rows.length > 0) {
        const granted = await grantFreeTrial(id, planTrialDays > 0 ? planTrialDays : 30, { client: planClient });
        result.rows[0] = { ...result.rows[0], plan_id: granted.plan_id, subscription_status: granted.subscription_status, trial_expires_at: granted.trial_expires_at };
      }
      if (result.rows.length > 0) await endAdGateIfUnpaid(planClient, id);   // ★ C113 D2 — 요금제 · 구독 상태 쓰기 바로 뒤 같은 트랜잭션
      await planClient.query('COMMIT');
    } catch (err) {
      try { await planClient.query('ROLLBACK'); } catch { /* 아래 알림에 포함 */ }
      await alertPlanChangeFailure(id, err);
      throw err;
    } finally {
      planClient.release();
    }

    if (result.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }

    // ★ 회사 라인그룹 변경 시 캐시 즉시 무효화 — 변경 직후 옛 라인으로 적재(stale)되는 것 차단
    //   (라인그룹 CRUD는 invalidate가 있었으나 회사 라인 '할당' 변경 경로는 누락되어 있었음)
    if (lineGroupId && prevCompanyLineGroupId !== lineGroupId) {
      invalidateLineGroupCache();
      await recordAuditLog({
        actorUserId: req.user?.userId,
        action: 'company_line_group_change',
        targetType: 'company',
        targetId: id,
        details: {
          company_name: result.rows[0].company_name,
          line_group_id: { before: prevCompanyLineGroupId, after: lineGroupId },
        },
        req,
      });
    }

    // ★2026-09-13 `RETURNING *`에 실린 비밀값 컬럼은 응답에서 뺀다(적대검토 등재분 ① · 워크플로 1R)
    res.json({ company: omitCompanySecrets(result.rows[0]), message: '수정되었습니다.' });
  } catch (error: any) {
    console.error('회사 수정 실패:', error);
    // ★ 2026-07-03 db_alter_safety_net: usage_type 컬럼 미마이그레이션 서버 방어
    const msg = error?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({
        success: false,
        error: 'DB 마이그레이션 필요: 운영자에게 companies.usage_type ALTER 실행 요청',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    res.status(500).json({ error: '회사 수정 실패' });
  }
});

// ★ D190 #2 (2026-05-22): orchestrateWithAI 회사별 토글 — 슈퍼관리자 전용
// PATCH /api/admin/companies/:id/ai-orchestrator { enabled: boolean }
//   ENT 1사 한정 활성 → PM2 로그 비교 분석 (Compliance 통과율 + 비용 + latency) → 단계적 확장
router.patch('/companies/:id/ai-orchestrator', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { enabled } = req.body;

  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled는 boolean 필수' });
  }

  try {
    const result = await query(
      `UPDATE companies
       SET use_ai_orchestrator = $1, updated_at = NOW()
       WHERE id = $2::uuid
       RETURNING id, company_name, use_ai_orchestrator`,
      [enabled, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }

    console.log(`[Admin] AI Orchestrator 토글: company=${result.rows[0].company_name} → ${enabled}`);
    res.json({
      company: result.rows[0],
      message: enabled
        ? 'AI Orchestrator (Tool Use) 활성됨. PM2 로그 모니터링 권장'
        : 'AI Orchestrator 비활성됨. 기존 orchestrate 흐름으로 복원',
    });
  } catch (error) {
    console.error('AI Orchestrator 토글 실패:', error);
    res.status(500).json({ error: 'AI Orchestrator 토글 실패' });
  }
});

// ★ 2026-06-06 자동마케팅 자율발송 게이트 — 슈퍼관리자 회사별 ON/임계값(companies.cdp_auto_execute_* 4컬럼).
//   잔액 자동 차감 + 고객 자동 발송 직결이라 운영자(슈퍼관리자)만 제어. 입력은 normalizeCdpAutoExecuteGate로 clamp·화이트리스트.
router.patch('/companies/:id/cdp-auto-execute', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const gate = normalizeCdpAutoExecuteGate(req.body);

  try {
    const result = await query(
      `UPDATE companies
       SET cdp_auto_execute_enabled = $1,
           cdp_auto_execute_max_recipients = $2,
           cdp_auto_execute_max_cost_krw = $3,
           cdp_auto_execute_max_risk = $4,
           updated_at = NOW()
       WHERE id = $5::uuid
       RETURNING id, company_name, cdp_auto_execute_enabled,
                 cdp_auto_execute_max_recipients, cdp_auto_execute_max_cost_krw, cdp_auto_execute_max_risk`,
      [gate.enabled, gate.maxRecipients, gate.maxCostKrw, gate.maxRisk, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }

    console.log(`[Admin] 자율발송 게이트: company=${result.rows[0].company_name} → enabled=${gate.enabled} / max ${gate.maxRecipients}명·${gate.maxCostKrw}원·risk ${gate.maxRisk}`);
    res.json({
      company: result.rows[0],
      message: gate.enabled
        ? `자율발송 ON: 최대 ${gate.maxRecipients.toLocaleString()}명 / 회당 ${gate.maxCostKrw.toLocaleString()}원 / 위험도 ${gate.maxRisk}`
        : '자율발송 OFF: 이후 제안서는 담당자 수동 승인 대기',
    });
  } catch (error: any) {
    const msg = error?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({
        success: false,
        code: 'DB_MIGRATION_PENDING',
        error: 'DB 마이그레이션 필요: companies 자율발송 게이트 컬럼(cdp_auto_execute_*) ALTER 실행 요청',
      });
    }
    console.error('자율발송 게이트 저장 실패:', error);
    res.status(500).json({ error: '자율발송 게이트 저장 실패' });
  }
});

// ★ 2026-08-22 대행발송 스위치 — 슈퍼관리자가 "이 회사에 열어 준다"를 켠다(docs/2026-08-22-agency-send-design.md §4-1).
//   메뉴는 모든 회사에 보이고(미끼), 실제 진입은 이 스위치(★1026 요금제 무관 · 정지 · 만료만 막음) = canUseAgencySend가 판정한다.
//   ⛔ 끈다고 진행 중인 건이 멈추지 않는다(Harold 확정): 새 접수·승인만 막고, 이미 승인된 건은 워커가 끝까지 처리한다.
router.patch('/companies/:id/agency-send', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const enabled = req.body?.enabled === true;

  try {
    const result = await query(
      `UPDATE companies SET agency_send_enabled = $1, updated_at = NOW()
       WHERE id = $2::uuid
       RETURNING id, company_name, agency_send_enabled`,
      [enabled, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }

    console.log(`[Admin] 대행발송 스위치: company=${result.rows[0].company_name} → enabled=${enabled}`);
    res.json({
      success: true,
      company: result.rows[0],
      message: enabled
        ? '대행발송을 열었습니다. 요금제를 쓰는 계정에서 메뉴로 들어갈 수 있습니다.'
        : '대행발송을 닫았습니다. 새 접수만 막히고 이미 승인된 건은 예정대로 나갑니다.',
    });
  } catch (error: any) {
    const msg = error?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({
        success: false,
        code: 'DB_MIGRATION_PENDING',
        error: 'DB 마이그레이션 필요: companies.agency_send_enabled ALTER 실행 요청',
      });
    }
    console.error('대행발송 스위치 저장 실패:', error);
    res.status(500).json({ error: '대행발송 스위치 저장 실패' });
  }
});

// ★ 2026-11-24 스팸 검사 「막힌 부분 다시 확인」(확인 판) 회사 스위치 — 슈퍼관리자가 회사마다 켠다(설계서 docs/2026-11-23-spam-block-cause-hint-design.md §9 ·
//   Harold 「슈퍼관리자에서 선택적으로 회사단위로 키고 끌 수 있도록」). 판정 = spam-diag-gate diagEnabledFor 한 곳(등록 · 두 발송 관문).
//   ⛔ 끈다고 이미 나간 확인 판 결과가 지워지지 않는다 · 끈 뒤 새 판 등록 0 · 대기 중인 판은 발송 관문이 거부로 닫는다.
router.get('/companies/:id/spam-diag', authenticate, requireSuperAdmin, requireUuidId, async (req: Request, res: Response) => {
  try {
    // to_jsonb = 칸이 없어도(DDL 전) 문장이 깨지지 않는다 · ready = 칸이 있는가(화면이 「DB 준비 전」을 보인다)
    const r = await query(
      `SELECT (to_jsonb(c) ->> 'spam_diag_enabled') = 'true' AS enabled, (to_jsonb(c) ? 'spam_diag_enabled') AS ready
         FROM companies c WHERE c.id = $1::uuid`,
      [req.params.id],
    );
    if (r.rows.length === 0) return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    res.json({ success: true, enabled: r.rows[0].enabled === true, ready: r.rows[0].ready === true });
  } catch (error) {
    console.error('확인 판 스위치 조회 실패:', error);
    res.status(500).json({ error: '확인 판 스위치 조회 실패' });
  }
});

router.patch('/companies/:id/spam-diag', authenticate, requireSuperAdmin, requireUuidId, async (req: Request, res: Response) => {
  const enabled = req.body?.enabled;
  if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled는 boolean 필수' });
  try {
    const result = await query(
      `UPDATE companies SET spam_diag_enabled = $1, updated_at = NOW()
        WHERE id = $2::uuid
        RETURNING id, company_name, spam_diag_enabled`,
      [enabled, req.params.id],
    );
    if (result.rows.length === 0) return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    console.log(`[Admin] 확인 판 스위치: company=${result.rows[0].company_name} → enabled=${enabled}`);
    res.json({
      success: true,
      enabled: result.rows[0].spam_diag_enabled === true,
      message: enabled
        ? '막힌 부분 다시 확인을 켰습니다. 이 회사의 막힌 검사에서 확인 판을 보낼 수 있습니다.'
        : '막힌 부분 다시 확인을 껐습니다. 새 확인 판은 나가지 않고, 의심 부분 안내는 그대로 보입니다.',
    });
  } catch (error: any) {
    if (isMissingSchemaError(error)) return res.status(503).json(migrationPendingBody('companies.spam_diag_enabled ALTER'));
    console.error('확인 판 스위치 저장 실패:', error);
    res.status(500).json({ error: '확인 판 스위치 저장 실패' });
  }
});

// ★ 2026-08-26 대행발송 허용 발신 이메일 — 이메일 접수(§18)의 발신자 → 회사·귀속 사용자 매핑 원장.
//   ⛔ 스위치 PATCH에 끼우지 않는다(불리언 하나짜리 계약 유지 · §18-2). 별도 라우트 4개.
//   ⛔ 귀속 사용자 필수 — created_by가 비면 승인까지 끝난 건이 발송 직전에 dispatch_no_owner로 죽는다.
//   활성 주소는 전역 유일(부분 UNIQUE) — 23505는 "이미 다른 곳에 등록"으로 바꾸되 어느 회사인지는 노출하지 않는다.
const agencyEmailMigrationPending = (res: Response) => res.status(503).json({
  success: false,
  code: 'DB_MIGRATION_PENDING',
  error: 'DB 마이그레이션 필요: agency_send_email_senders 테이블 생성 요청',
});
const isAgencyEmailMissingRelation = (err: any) => {
  const msg = String(err?.message || '');
  return (msg.includes('relation') || msg.includes('column')) && msg.includes('does not exist');
};

// 목록 + 귀속 사용자 후보(모달 드롭다운용 · 시스템 가상 계정 제외 관례 = COALESCE(is_system,false)=false)
/** ★ 2026-11-18 C143 M3(R73) — 대행 발신 주소를 맡길 직원 목록 상한 · 넘으면 usersTruncated */
const AGENCY_EMAIL_USERS_LIMIT = 200;
router.get('/companies/:id/agency-send-emails', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const senders = await query(
      `SELECT s.id, s.email_norm, s.user_id, s.label, s.is_active, s.created_at,
              u.name AS user_name, u.login_id AS user_login_id, u.status AS user_status, u.is_active AS user_is_active
         FROM agency_send_email_senders s
         LEFT JOIN users u ON u.id = s.user_id
        WHERE s.company_id = $1::uuid
        ORDER BY s.is_active DESC, s.created_at DESC`,
      [req.params.id],
    );
    const users = await query(
      `SELECT id, name, login_id, status, is_active FROM users
        WHERE company_id = $1::uuid AND COALESCE(is_system, false) = false
        ORDER BY name NULLS LAST, login_id LIMIT ${AGENCY_EMAIL_USERS_LIMIT + 1}`,
      [req.params.id],
    );
    // ★ 2026-11-18 C143 M3(뿌리 R73) — 맡길 직원 목록 = 상한 + 1 로 읽어 넘으면 자르고 알린다(옛: 200 에서 말없이 잘려 뒤 직원은 고를 수 없었다)
    const usersTruncated = users.rows.length > AGENCY_EMAIL_USERS_LIMIT;
    return res.json({ success: true, senders: senders.rows, users: usersTruncated ? users.rows.slice(0, AGENCY_EMAIL_USERS_LIMIT) : users.rows, usersTruncated });
  } catch (err: any) {
    if (isAgencyEmailMissingRelation(err)) return agencyEmailMigrationPending(res);
    console.error('[Admin] 허용 이메일 목록 조회 실패:', err);
    return res.status(500).json({ success: false, error: '허용 이메일 목록을 불러오지 못했습니다.' });
  }
});

// ★0827 Codex 1R medium — 코드 선배포·DDL 후행 창에서 옛 전역 UNIQUE(email_norm 단독) 충돌을
//   "같은 사용자 중복"으로 오안내하지 않는다. constraint 이름으로 옛/새를 가른다(이름이 안 오면 409 유지).
const agencyEmailUniqueConflict = (res: Response, err: any, takenMessage: string) => {
  if (err?.constraint === 'uq_agency_email_sender_active') {
    return res.status(503).json({
      success: false,
      code: 'DB_MIGRATION_PENDING',
      error: 'DB 마이그레이션 필요: agency_send_email_senders 활성 UNIQUE 교체(설계서 §20-4) 실행 요청',
    });
  }
  return res.status(409).json({ success: false, code: 'EMAIL_TAKEN', error: takenMessage });
};

// 추가 — 주소는 정규화(주소만 추출·소문자) 후 저장. 귀속 사용자는 그 회사 소속·활성이어야 한다.
// ★2026-08-27 §18-13 같은 주소를 여러 귀속(청구 계정)에 등록할 수 있다(대행 실무 = 담당자 1명이
//   청구 계정 여러 개를 대신 요청). 다중이 되는 등록은 표시명 필수 — 담당자가 요청서 "청구 계정" 칸에
//   그 이름을 적어 지정한다. 표시명·로그인 ID가 기존 행과 겹치면 지정 판정이 안 되므로 등록에서 막는다.
// ⛔ 검사와 쓰기는 **이메일 단위 advisory lock 한 트랜잭션**(★0827 Codex 1R high) — 조회·INSERT가
//   갈라져 있으면 동시 등록 두 건이 서로를 못 보고 겹치는 키로 함께 들어간다. 겹침 판정 = senderKeyClash
//   한 벌(재활성 PATCH와 공용).
router.post('/companies/:id/agency-send-emails', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const email = normalizeSenderEmail(req.body?.email);
  const userId = String(req.body?.userId || '');
  const label = String(req.body?.label || '').trim().slice(0, 100) || null;
  if (!email || email.length > 320) return res.status(400).json({ success: false, error: '이메일 주소 형식을 확인해 주세요.' });
  if (!userId) return res.status(400).json({ success: false, error: '접수를 귀속할 사용자를 골라 주세요.' });
  // ★0827 Codex 2R — 커넥션 획득도 오류 계약 안에서(풀 고갈·failover가 JSON 오류 없이 새는 것 방지)
  let client: PoolClient | null = null;
  try {
    const c = await pool.connect();
    client = c;
    await c.query('BEGIN');
    await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`agency-email:${email}`]);
    const u = await c.query(
      `SELECT id, login_id FROM users WHERE id = $1::uuid AND company_id = $2::uuid AND is_active = true AND status = 'active'`,
      [userId, req.params.id],
    );
    if (u.rows.length === 0) {
      await c.query('ROLLBACK');
      return res.status(400).json({ success: false, error: '그 회사의 활성 사용자만 귀속할 수 있습니다.' });
    }
    // 같은 활성 주소의 기존 등록(회사 무관 · 전역) — 잠금 안에서 읽어 동시 등록과의 경합을 없앤다
    const existing = await c.query(
      `SELECT s.label, us.login_id FROM agency_send_email_senders s
        LEFT JOIN users us ON us.id = s.user_id
       WHERE s.email_norm = $1 AND s.is_active`,
      [email],
    );
    let warning: string | null = null;
    if (existing.rows.length > 0) {
      if (!label) {
        await c.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: '이 주소는 이미 다른 계정에 등록되어 있습니다. 여러 계정에 등록하려면 표시명(발송 ID)을 적어 주세요. 담당자가 요청서 "내용" 시트 맨 아래 "발송 ID" 칸에 이 이름을 적어 어느 계정으로 나갈지 지정합니다.',
        });
      }
      // 지정 대조 키 충돌 예방 — 겹치면 matchBillingTarget이 ambiguous가 되어 그 주소의 접수가 전부 반려된다
      if (senderKeyClash(
        existing.rows.map((row: any) => ({ label: row.label ?? null, loginId: row.login_id ?? null })),
        { label, loginId: u.rows[0].login_id ?? null },
      )) {
        await c.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: '표시명 또는 귀속 계정의 로그인 아이디가 이 주소의 기존 등록과 겹칩니다. 담당자가 지정할 때 구분되도록 다른 표시명을 적어 주세요.',
        });
      }
      if (existing.rows.some((r: any) => !r.label)) {
        warning = '이 주소의 기존 등록 중 표시명이 없는 행이 있습니다. 담당자는 그 계정을 로그인 아이디로만 지정할 수 있으니, 필요하면 그 행을 삭제하고 표시명을 넣어 다시 등록해 주세요.';
      }
    }
    const inserted = await c.query(
      `INSERT INTO agency_send_email_senders (company_id, email_norm, user_id, label, created_by)
       VALUES ($1::uuid, $2, $3::uuid, $4, $5::uuid)
       RETURNING id, email_norm, user_id, label, is_active, created_at`,
      [req.params.id, email, userId, label, req.user?.userId || null],
    );
    await c.query('COMMIT');
    console.log(`[Admin] 허용 이메일 추가: company=${req.params.id} email=${email}`);
    return res.status(201).json({ success: true, sender: inserted.rows[0], warning });
  } catch (err: any) {
    if (client) await client.query('ROLLBACK').catch(() => { /* noop */ });
    if (err?.code === '23505') {
      return agencyEmailUniqueConflict(res, err, '이 주소는 이미 그 사용자에 등록되어 있습니다.');
    }
    if (isAgencyEmailMissingRelation(err)) return agencyEmailMigrationPending(res);
    console.error('[Admin] 허용 이메일 추가 실패:', err);
    return res.status(500).json({ success: false, error: '허용 이메일을 추가하지 못했습니다.' });
  } finally {
    client?.release();
  }
});

// 주소별 활성 토글 · "전부 비활성"(id 대신 all=true · 긴급 정지, 등록 보존)
// ★0827 Codex 1R high — **재활성도 등록과 같은 키 겹침 검사를 지난다**(senderKeyClash 한 벌 · 이메일 단위
//   잠금). 무검사면 "등록 → 비활성 → 교차 키 등록 → 재활성"으로 전 지정값이 ambiguous인 활성 집합이
//   만들어져 그 주소의 접수가 전부 반려된다. 비활성 방향은 집합을 줄이므로 무검사.
router.patch('/companies/:id/agency-send-emails/:senderId', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const active = req.body?.isActive === true;
  // ★0827 Codex 2R — 커넥션 획득도 오류 계약 안에서(POST와 같은 형태)
  let client: PoolClient | null = null;
  try {
    const c = await pool.connect();
    client = c;
    await c.query('BEGIN');
    if (active) {
      const target = await c.query(
        `SELECT s.id, s.email_norm, s.label, us.login_id FROM agency_send_email_senders s
          LEFT JOIN users us ON us.id = s.user_id
         WHERE s.id = $1::uuid AND s.company_id = $2::uuid`,
        [req.params.senderId, req.params.id],
      );
      if (target.rows.length === 0) {
        await c.query('ROLLBACK');
        return res.status(404).json({ success: false, error: '등록된 주소를 찾을 수 없습니다.' });
      }
      const t = target.rows[0];
      await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`agency-email:${t.email_norm}`]);
      const others = await c.query(
        `SELECT s.label, us.login_id FROM agency_send_email_senders s
          LEFT JOIN users us ON us.id = s.user_id
         WHERE s.email_norm = $1 AND s.is_active AND s.id <> $2::uuid`,
        [t.email_norm, t.id],
      );
      if (others.rows.length > 0 && senderKeyClash(
        others.rows.map((row: any) => ({ label: row.label ?? null, loginId: row.login_id ?? null })),
        { label: t.label ?? null, loginId: t.login_id ?? null },
      )) {
        await c.query('ROLLBACK');
        return res.status(409).json({
          success: false,
          code: 'EMAIL_TAKEN',
          error: '이 주소의 다른 활성 등록과 표시명 또는 로그인 아이디가 겹쳐 다시 켤 수 없습니다. 이 행을 삭제하고 구분되는 표시명으로 다시 등록해 주세요.',
        });
      }
    }
    const updated = await c.query(
      `UPDATE agency_send_email_senders SET is_active = $1, updated_at = NOW()
        WHERE id = $2::uuid AND company_id = $3::uuid
        RETURNING id, email_norm, is_active`,
      [active, req.params.senderId, req.params.id],
    );
    if (updated.rows.length === 0) {
      await c.query('ROLLBACK');
      return res.status(404).json({ success: false, error: '등록된 주소를 찾을 수 없습니다.' });
    }
    await c.query('COMMIT');
    return res.json({ success: true, sender: updated.rows[0] });
  } catch (err: any) {
    if (client) await client.query('ROLLBACK').catch(() => { /* noop */ });
    if (err?.code === '23505') {
      // (email_norm, user_id) 부분 UNIQUE 기준 — 비활성 사이에 같은 주소·같은 귀속의 활성 행이 생긴 경우
      return agencyEmailUniqueConflict(res, err, '같은 주소와 귀속의 활성 등록이 이미 있습니다.');
    }
    if (isAgencyEmailMissingRelation(err)) return agencyEmailMigrationPending(res);
    console.error('[Admin] 허용 이메일 상태 변경 실패:', err);
    return res.status(500).json({ success: false, error: '상태를 바꾸지 못했습니다.' });
  } finally {
    client?.release();
  }
});

router.post('/companies/:id/agency-send-emails/deactivate-all', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const updated = await query(
      `UPDATE agency_send_email_senders SET is_active = false, updated_at = NOW()
        WHERE company_id = $1::uuid AND is_active
        RETURNING id`,
      [req.params.id],
    );
    console.log(`[Admin] 허용 이메일 전부 비활성: company=${req.params.id} ${updated.rows.length}건`);
    return res.json({ success: true, deactivated: updated.rows.length });
  } catch (err: any) {
    if (isAgencyEmailMissingRelation(err)) return agencyEmailMigrationPending(res);
    console.error('[Admin] 허용 이메일 전부 비활성 실패:', err);
    return res.status(500).json({ success: false, error: '전부 비활성으로 바꾸지 못했습니다.' });
  }
});

router.delete('/companies/:id/agency-send-emails/:senderId', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const deleted = await query(
      `DELETE FROM agency_send_email_senders WHERE id = $1::uuid AND company_id = $2::uuid RETURNING id, email_norm`,
      [req.params.senderId, req.params.id],
    );
    if (deleted.rows.length === 0) return res.status(404).json({ success: false, error: '등록된 주소를 찾을 수 없습니다.' });
    console.log(`[Admin] 허용 이메일 삭제: company=${req.params.id} email=${deleted.rows[0].email_norm}`);
    return res.json({ success: true });
  } catch (err: any) {
    if (isAgencyEmailMissingRelation(err)) return agencyEmailMigrationPending(res);
    console.error('[Admin] 허용 이메일 삭제 실패:', err);
    return res.status(500).json({ success: false, error: '삭제하지 못했습니다.' });
  }
});

// 회사 해지 (soft delete)
// ★2026-10-21 실사 준비 S3(D-19) — 해지는 CT 한 길(utils/company-terminate.ts): 사유 필수 · 상태 + 계정 잠금 한 트랜잭션 ·
//   세션 끊기 · 고객사 관리자 사유 안내 문자 · 기록(사유 · 잠근 계정 · 끊은 세션 · 고지 결과)
router.delete('/companies/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;

  try {
    const outcome = await terminateCompany({
      companyId: id, reason: req.body?.reason, note: req.body?.note,
      actorUserId: (req as any).user?.userId || null, req,
    });
    if (!outcome.ok) {
      return res.status(outcome.status).json({ error: outcome.error, ...(outcome.code ? { code: outcome.code } : {}) });
    }
    const noticeLine = outcome.notified > 0
      ? ` 고객사 관리자 ${outcome.notified}명에게 사유 안내 문자를 보냈습니다.`
      : ' 안내 문자를 받을 관리자 번호가 없거나 발송에 실패했습니다(해지는 그대로 · 기록에 남았습니다).';
    res.json({
      message: `${outcome.companyName}이(가) 해지되었습니다.${noticeLine}`,
      lockedUsers: outcome.lockedUsers, killedSessions: outcome.killedSessions,
      notified: outcome.notified, notifyFailed: outcome.notifyFailed,
    });
  } catch (error) {
    console.error('회사 해지 실패:', error);
    res.status(500).json({ error: '회사 해지 실패' });
  }
});

// ===== 대시보드 카드 설정 API (D41) =====

// company_settings UPSERT 헬퍼 (UNIQUE 제약 없이도 안전)
async function upsertCompanySetting(
  companyId: string, settingKey: string, settingValue: string,
  settingType: string = 'string', description: string = ''
): Promise<void> {
  const existing = await query(
    'SELECT id FROM company_settings WHERE company_id = $1 AND setting_key = $2',
    [companyId, settingKey]
  );
  if (existing.rows.length > 0) {
    await query(
      'UPDATE company_settings SET setting_value = $1, updated_at = NOW() WHERE company_id = $2 AND setting_key = $3',
      [settingValue, companyId, settingKey]
    );
  } else {
    await query(
      'INSERT INTO company_settings (company_id, setting_key, setting_value, setting_type, description) VALUES ($1, $2, $3, $4, $5)',
      [companyId, settingKey, settingValue, settingType, description]
    );
  }
}

// GET /api/admin/companies/:id/dashboard-cards — 고객사 카드 설정 조회
router.get('/companies/:id/dashboard-cards', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // 회사 존재 확인
    const companyCheck = await query('SELECT id, company_name FROM companies WHERE id = $1', [id]);
    if (companyCheck.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }

    // 현재 설정 조회
    const settingsResult = await query(
      `SELECT setting_key, setting_value
       FROM company_settings
       WHERE company_id = $1 AND setting_key IN ('dashboard_cards', 'dashboard_card_count')`,
      [id]
    );

    const settings: Record<string, string> = {};
    for (const row of settingsResult.rows as any[]) {
      settings[row.setting_key] = row.setting_value;
    }

    let selectedCards: string[] = [];
    try {
      selectedCards = settings.dashboard_cards ? JSON.parse(settings.dashboard_cards) : [];
    } catch {
      selectedCards = [];
    }

    // ★ 고객사 데이터 유무 동적 체크 (직접 컬럼 + 커스텀 필드 JSONB 양쪽)
    // enabled-fields API와 동일한 방식으로 체크
    const availableColumns = new Set<string>();

    // 1. 직접 컬럼 데이터 유무 — EXISTS 서브쿼리
    const requiredFields = getRequiredFields();
    if (requiredFields.length > 0) {
      const existsClauses = requiredFields.map((field, i) => {
        if (['total_purchase_amount'].includes(field)) {
          return `EXISTS(SELECT 1 FROM customers WHERE company_id = $1 AND ${field} IS NOT NULL AND ${field} > 0) as has_${i}`;
        }
        return `EXISTS(SELECT 1 FROM customers WHERE company_id = $1 AND ${field} IS NOT NULL AND ${field}::text != '') as has_${i}`;
      });
      const checkResult = await query(`SELECT ${existsClauses.join(', ')}`, [id]);
      if (checkResult.rows.length > 0) {
        const row = checkResult.rows[0] as any;
        requiredFields.forEach((field, i) => {
          if (row[`has_${i}`]) availableColumns.add(field);
        });
      }
    }

    // 2. 커스텀 필드 — custom_fields JSONB에 데이터 있는 키의 라벨 조회
    let customFieldLabels: string[] = [];
    try {
      const customResult = await query(`
        SELECT DISTINCT cfd.field_label
        FROM customer_field_definitions cfd
        WHERE cfd.company_id = $1
          AND cfd.field_key LIKE 'custom_%'
          AND EXISTS (
            SELECT 1 FROM customers c
            WHERE c.company_id = $1
              AND c.custom_fields->>cfd.field_key IS NOT NULL
              AND c.custom_fields->>cfd.field_key != ''
            LIMIT 1
          )
      `, [id]);
      customFieldLabels = customResult.rows.map((r: any) => (r.field_label || '').toLowerCase());
    } catch { /* custom_fields 없으면 무시 */ }

    // 3. 직접 컬럼 OR 커스텀 필드 라벨 매칭으로 카드 풀 필터링
    const filteredPool = filterPoolByAvailableData(availableColumns, customFieldLabels);

    // ★ D136 (2026-04-22 PDF #8): 고객사 업로드 커스텀 필드 기반 동적 카드 자동 생성
    //   CT-18 detectEnabledFields로 해당 회사의 실제 활성 필드 탐지 →
    //   커스텀 필드(is_custom=true)마다 data_type 기반 동적 카드 생성 → 풀에 merge.
    //   예: 고객사가 "시리얼" 업로드 → `dyn_custom_1_dist` "시리얼별 분포" 자동 노출.
    let dynamicCards: typeof filteredPool = [];
    try {
      const { fields } = await detectEnabledFields({
        companyId: id,
        scopeWhere: 'company_id = $1 AND is_active = true',
        scopeParams: [id],
      });
      dynamicCards = generateDynamicCards(fields);
    } catch (detectErr) {
      console.warn('[admin/dashboard-cards] 동적 카드 생성 실패 (고정 풀만 노출):', (detectErr as any)?.message);
    }

    const fullPool = [...filteredPool, ...dynamicCards];

    // 기존 selectedCards 중 풀에 없는 카드 제거 (고정+동적 합쳐서 검증)
    const fullPoolIds = new Set(fullPool.map(c => c.cardId));
    const validSelectedCards = selectedCards.filter(cid => fullPoolIds.has(cid));

    res.json({
      companyName: companyCheck.rows[0].company_name,
      pool: fullPool,
      selectedCards: validSelectedCards,
      cardCount: validSelectedCards.length,
    });
  } catch (error) {
    console.error('대시보드 카드 설정 조회 실패:', error);
    res.status(500).json({ error: '대시보드 카드 설정 조회 실패' });
  }
});

// PUT /api/admin/companies/:id/dashboard-cards — 카드 설정 저장
router.put('/companies/:id/dashboard-cards', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { cards, cardCount } = req.body;

    // 입력 검증
    if (!Array.isArray(cards)) {
      return res.status(400).json({ error: 'cards는 배열이어야 합니다.' });
    }
    // cardCount는 더 이상 4/8 제한 없음 — 프론트에서 6개씩 페이징 표시
    // 하위호환: cardCount가 전달되면 cards.length로 자동 설정
    const effectiveCardCount = cards.length;
    // ★ D136 (2026-04-22 PDF #8): 동적 카드 추가로 상한은 고정 풀 17개를 초과할 수 있음 →
    //   단순 상한 17 → 실용 상한 50으로 완화 (고정 17 + 커스텀 15 여유 + 버퍼).
    //   실제 풀에 없는 cardId는 validateCardIds에서 걸러짐 → 과잉 상한 방지.
    // ★ 빈 배열 허용 — 0개 선택 시 고객사 대시보드에 DB현황 미표시
    const MAX_DASHBOARD_CARDS = 50;
    if (cards.length > MAX_DASHBOARD_CARDS) {
      return res.status(400).json({ error: `카드는 최대 ${MAX_DASHBOARD_CARDS}개까지 선택 가능합니다.` });
    }

    // 카드 ID 유효성
    const validation = validateCardIds(cards);
    if (!validation.valid) {
      return res.status(400).json({ error: `유효하지 않은 카드 ID: ${validation.invalid.join(', ')}` });
    }

    // 중복 검사
    if (new Set(cards).size !== cards.length) {
      return res.status(400).json({ error: '중복된 카드가 있습니다.' });
    }

    // 회사 존재 확인
    const companyCheck = await query('SELECT id FROM companies WHERE id = $1', [id]);
    if (companyCheck.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }

    // UPSERT
    await upsertCompanySetting(id, 'dashboard_cards', JSON.stringify(cards), 'json', '대시보드 표시 카드 목록');
    await upsertCompanySetting(id, 'dashboard_card_count', effectiveCardCount.toString(), 'string', '대시보드 카드 수');

    res.json({
      message: '대시보드 카드 설정이 저장되었습니다.',
      cards,
      cardCount: effectiveCardCount,
    });
  } catch (error) {
    console.error('대시보드 카드 설정 저장 실패:', error);
    res.status(500).json({ error: '대시보드 카드 설정 저장 실패' });
  }
});

// ===== 예약 캠페인 관리 API =====

// 예약된 캠페인 목록 조회 (전체 고객사)
router.get('/campaigns/scheduled', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { page, limit } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 20, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59)
    const offset = (page - 1) * limit;
    const search = (req.query.search as string) || '';
    const companyId = (req.query.companyId as string) || '';
    const status = (req.query.status as string) || '';       // scheduled / cancelled / '' (all)
    const startDate = (req.query.startDate as string) || '';
    const endDate = (req.query.endDate as string) || '';
    const loginId = (req.query.loginId as string) || '';     // 사용자 계정 검색

    // ★ D227+ (2026-05-28): cleanupScheduledCampaigns 동기 호출 제거 — 6만건 안 30~40초 사고 정정.
    //   = utils/scheduled-cleanup-worker.ts 안 1분 cron 영역 통합 (app.ts:startScheduledCleanupWorker).

    let where = `WHERE c.status IN ('scheduled', 'cancelled')`;
    const params: any[] = [];
    let paramIdx = 1;

    if (status) {
      where += ` AND c.status = $${paramIdx}`;
      params.push(status);
      paramIdx++;
    }
    if (companyId) {
      where += ` AND c.company_id = $${paramIdx}`;
      params.push(companyId);
      paramIdx++;
    }
    // ★ 발송결과/발송통계와 동일하게 송출일 기준(scheduled 우선)으로 통일
    const dateDr = buildDateRangeFilter(STAT_DATE_EXPR, startDate, endDate, paramIdx);
    where += dateDr.sql;
    params.push(...dateDr.params);
    paramIdx = dateDr.nextIndex;
    if (search) {
      where += ` AND (c.campaign_name ILIKE $${paramIdx} OR co.company_name ILIKE $${paramIdx})`;
      params.push(`%${search}%`);
      paramIdx++;
    }
    if (loginId) {
      where += ` AND u.login_id ILIKE $${paramIdx}`;
      params.push(`%${loginId}%`);
      paramIdx++;
    }

    const countResult = await query(
      `SELECT COUNT(*) FROM campaigns c LEFT JOIN companies co ON c.company_id = co.id LEFT JOIN users u ON c.created_by = u.id ${where}`,
      params
    );
    const total = parseInt(countResult.rows[0].count);

    const result = await query(`
      SELECT 
        c.id, c.campaign_name, c.status, c.scheduled_at, c.target_count,
        c.created_at, c.cancelled_by, c.cancelled_by_type, c.cancel_reason, c.cancelled_at,
        c.message_type, c.send_type, c.send_channel,
        co.company_name, co.company_code,
        u.name as created_by_name, u.login_id as created_by_login
      FROM campaigns c
      LEFT JOIN companies co ON c.company_id = co.id
      LEFT JOIN users u ON c.created_by = u.id
      ${where}
      ORDER BY CASE WHEN c.status = 'scheduled' THEN 0 ELSE 1 END, c.scheduled_at ASC, c.id ASC
      LIMIT $${paramIdx} OFFSET $${paramIdx + 1}
    `, [...params, limit, offset]);
    
    res.json({ campaigns: result.rows, total, page, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    console.error('예약 캠페인 조회 실패:', error);
    res.status(500).json({ error: '예약 캠페인 조회 실패' });
  }
});

// 슈퍼관리자 예약 취소
router.post('/campaigns/:id/cancel', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { reason } = req.body;
  const adminId = (req as any).user?.userId;
  
  if (!reason || reason.trim() === '') {
    return res.status(400).json({ error: '취소 사유를 입력해주세요.' });
  }
  
  try {
    // 캠페인 + 회사 확인 (슈퍼관리자는 cross-company라 company_id를 직접 조회)
    const check = await query('SELECT company_id, status, campaign_name FROM campaigns WHERE id = $1', [id]);

    if (check.rows.length === 0) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    if (check.rows[0].status !== 'scheduled') {
      return res.status(400).json({ error: '예약 상태인 캠페인만 취소할 수 있습니다.' });
    }

    // ★ 2026-06-26: 슈퍼관리자 긴급취소도 사용자 취소와 동일 CT(cancelCampaign) 사용.
    //   기존엔 PG status만 'cancelled'로 바꾸고 MySQL 발송 큐를 즉시 안 지워, 발송 직전 취소 시
    //   안전망 워커(1분 주기)가 못 돌면 그대로 실발송될 수 있었다(0611 에이치피오 패턴).
    //   cancelCampaign = 큐 즉시 DELETE + 잔존0 검증 후에만 'cancelled' 확정 + 선불 환불.
    //   skipTimeCheck=true: 발송 직전 긴급취소도 큐를 비워 실발송을 막는다.
    const result = await cancelCampaign(id, check.rows[0].company_id, {
      reason: reason.trim(),
      cancelledBy: adminId,
      cancelledByType: 'super_admin',
      skipTimeCheck: true,
    });

    if (!result.success) {
      return res.status(400).json({ error: result.error || '예약 취소에 실패했습니다.' });
    }

    res.json({
      // ★ 2026-09-26 한줄로 V2 F35 — 적재 중이던 캠페인은 워커가 적재를 멈춘 뒤 결말을 정한다(이미 나간 발송이 있으면 발송 완료로 정산)
      message: result.deferred
        ? '적재를 멈추고 대기 중인 발송을 지웠습니다. 이미 나간 발송이 있으면 발송 완료로 정산되고, 나머지 금액은 자동으로 환불됩니다.'
        : '예약이 취소되었습니다.',
      campaign: { id, campaign_name: check.rows[0].campaign_name },
      cancelledCount: result.cancelledCount,
      refundedAmount: result.refundedAmount,
    });
  } catch (error) {
    console.error('예약 취소 실패:', error);
    res.status(500).json({ error: '예약 취소 실패' });
  }
});

// ★ 2026-12-22 C201 D1-6 — 이미 나가기 시작한 캠페인의 남은 발송 멈추기(판정 · 멈추기 · 명단 = CT utils/campaign-stop.ts)
//   1217 톤28 긴급 정지 때 화면에 이 기능이 없어 발송 표를 쿼리로 지웠고, 이미 넘어간 행까지 지워져 다음 날 정상 결과가 멈췄다.
function stopListMissing(error: any, res: Response): boolean {
  if (error?.code !== '42P01') return false;
  res.status(503).json({ error: 'DB 마이그레이션 필요: campaign_stopped_recipients 표 만들기 실행 요청', code: 'DB_MIGRATION_PENDING' });
  return true;
}

router.get('/campaigns/:id/stop-preview', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const preview = await previewStop(req.params.id);
    if (!preview) return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    res.json(preview);
  } catch (error) {
    console.error('남은 발송 확인 실패:', error);
    res.status(500).json({ error: '남은 발송을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
});

router.post('/campaigns/:id/stop-remaining', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const reason = String(req.body?.reason ?? '').trim().slice(0, 200);
  if (!reason) return res.status(400).json({ error: '멈추는 까닭을 입력해 주세요.' });
  const adminId = req.user?.userId ?? null;
  const audit = (details: Record<string, unknown>) => recordAuditLog({
    actorUserId: adminId, action: 'campaign_stop_remaining', targetType: 'campaign', targetId: id, details: { reason, ...details }, req,
  });
  try {
    const result = await stopRemaining(id, { adminId, reason });
    await audit(result.ok ? { stopped: result.stopped } : { error: result.error });   // 수 = 센 것만(null · 없음 = 모름)
    if (!result.ok) return res.status(result.status).json({ error: result.error });
    res.json({ stopped: result.stopped, refundPending: result.refundPending });
  } catch (error) {
    if (stopListMissing(error, res)) return;
    console.error('남은 발송 멈추기 실패:', error);
    await audit({ error: '멈추는 중 끊김 · 일부만 멈췄을 수 있음(멈춘 명단에서 확인)' });   // 표 하나를 지우고 끊긴 시도도 누가 · 왜 눌렀는지 남긴다
    res.status(500).json({ error: '남은 발송을 다 멈추지 못했을 수 있습니다. 창을 다시 열어 남은 수를 확인한 뒤 한 번 더 눌러 주세요.' });
  }
});

router.get('/campaigns/:id/stopped.csv', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const rows = await listStoppedRecipients(id);
    await logPrivacyExport({ req, kind: 'stopped_recipients', count: rows.length, targetId: id });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=stopped_${id.slice(0, 8)}.csv`);
    res.send('\uFEFF' + '수신번호,원래 발송 예정 시각\r\n' + rows.map((r) => `${r.phone},${r.dueAt}`).join('\r\n'));
  } catch (error) {
    if (stopListMissing(error, res)) return;
    console.error('멈춘 명단 내려받기 실패:', error);
    res.status(500).json({ error: '멈춘 명단을 내려받지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
});
// ===== 발신번호 관리 API =====

// ★ 2026-11-23 발신번호 조회(특부가 갱신 1-1 ④ 「발신번호로 계정 ID, 이용자명, 발신일 조회」) — 읽기만 · 조회마다 감사 기록(개인정보 접속기록)
//   POST = 조회할 번호가 주소(접속 기록)에 남지 않게 본문으로 받는다.
router.post('/callback-lookup', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const phone = parseLookupPhone(req.body?.phone);
  if (!phone) return res.status(400).json({ success: false, error: '발신번호를 숫자 8 ~ 12자리로 입력해 주세요.' });
  const page = parseLookupPage(req.body?.page);
  try {
    const result = await lookupCallbackNumber(phone, page);
    // 기록이 남지 않으면 결과를 내보내지 않는다(Strict = 실패를 던짐 · Codex 1R)
    await recordAuditLogStrict({
      actorUserId: req.user?.userId,
      action: 'callback_lookup',
      targetType: 'callback_number',
      details: { phone, page, registrations: result.registrations.length, sends: result.total },
      req,
    });
    res.json({ success: true, ...result });
  } catch (error: any) {
    if (isMissingSchemaError(error)) return res.status(503).json(migrationPendingBody('callback_numbers · callback_number_assignments ALTER'));
    console.error('발신번호 조회 실패:', error);
    res.status(500).json({ success: false, error: '발신번호 조회 실패' });
  }
});

// 발신번호 목록 조회
router.get('/callback-numbers', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    // ★ 2026-11-13 C132(서수란 접수 cmwd74m3u1d94jnsc397ty8bx) — 사용 범위 칸(전체 · 발신번호 원장 · 지정 사용자 · 발송 불가) = 발송 판정과 같은 함수(CT callback-filter describeCallbackUsage)
    const listSql = (withScope: boolean) => `
      SELECT
        cn.id, cn.phone, cn.label, cn.is_default, cn.created_at,
        c.company_name, c.company_code, c.id as company_id, cn.company_id AS cn_company_id${withScope ? `,
        cn.assignment_scope, ${CALLBACK_ASSIGNEES_SQL}` : ''}
      FROM callback_numbers cn
      LEFT JOIN companies c ON cn.company_id = c.id
      ORDER BY c.company_name, cn.is_default DESC, cn.created_at DESC
    `;
    let result;
    try {
      result = await query(listSql(true));
    } catch (scopeErr: any) {
      // 사용 범위 칸 · 배정 표가 없는 옛 스키마(D87 전) = 발송 판정도 범위를 보지 않는다(getRegisteredCallbackSet try/catch) → 칸 = 전체(같은 답 · Codex 구현 2R)
      if (scopeErr?.code !== '42703' && scopeErr?.code !== '42P01') throw scopeErr;
      result = await query(listSql(false));
    }
    // 판정의 회사 축 = 발신번호 행의 회사(발송 판정과 같은 칸 · 화면 묶음은 c.id 그대로)
    const usage = await describeCallbackUsage(result.rows.map((r: any) => ({ ...r, company_id: r.cn_company_id })));
    // ★ 2026-11-24 B-1124-3 비토엔진 업체(V 발송ID) 번호만 비토 등록 상태 칸(판정 = CT bito-sender-sync · 표 없음 · 조회 실패 = 칸 없음 = 지금 화면 그대로 · 목록은 막지 않는다)
    const bito = await loadBitoSyncViews(result.rows.map((r: any) => ({ id: r.id, company_id: r.cn_company_id, phone: r.phone })))
      .catch((e: any) => { console.error('[bito-sync] 상태 칸 조회 실패:', e?.message || e); return new Map(); });
    res.json({ callbackNumbers: result.rows.map(({ cn_company_id: _cc, ...r }: any) => ({ ...r, ...(usage.get(r.id) || {}), ...(bito.has(r.id) ? { bitoSync: bito.get(r.id) } : {}) })) });
  } catch (error: any) {
    console.error('발신번호 조회 실패:', error);
    const msg = String(error?.message || '');
    if ((msg.includes('relation') || msg.includes('column')) && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, error: 'DB 마이그레이션 필요: 운영자에게 callback_numbers ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    res.status(500).json({ error: '발신번호 조회 실패' });
  }
});

// 발신번호 등록
router.post('/callback-numbers', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { companyId, phone, label, isDefault } = req.body;

  if (!companyId || !phone) {
    return res.status(400).json({ error: '회사와 발신번호는 필수입니다.' });
  }

  // ★ D142+ (2026-04-29) 0429 PDF B5 — phone 정규화 + 중복 등록 사전 차단
  //   기존: 사용자 입력 그대로 INSERT → '02-3145-2186' / '0231452186' 같은 형식 차이로 중복 등록 가능
  //   변경: normalizePhone으로 통일 저장 + 사전 SELECT로 중복 체크 + DB UNIQUE 제약(별도 마이그레이션)
  // ★1005 발신번호 규격(세칙) — 길이(8~11)만 보던 검사를 세부지침 규격 전체로(utils/callback-spec.ts · 특부가 재등록 증빙 ⑥)
  const phoneSpec = checkCallbackSpec(phone);
  if (!phoneSpec.ok) {
    return res.status(400).json({ error: phoneSpec.message, code: phoneSpec.code });
  }
  const normalizedPhone = phoneSpec.digits;

  try {
    // 사전 중복 체크 (정규화된 phone 기준 — 형식 차이로 인한 우회 차단)
    const dupCheck = await query(
      `SELECT id FROM callback_numbers WHERE company_id = $1 AND regexp_replace(phone, '\\D', '', 'g') = $2`,
      [companyId, normalizedPhone]
    );
    if (dupCheck.rows.length > 0) {
      return res.status(409).json({
        error: '이미 등록된 발신번호입니다. 같은 고객사에 동일한 번호를 중복 등록할 수 없습니다.',
        code: 'DUPLICATE_CALLBACK_NUMBER',
      });
    }

    // ★ 2026-08-18 전송자격인증 2.1 — 회선 수 상한(신규 등록에만 적용, 기존 보유분 불변)
    // ★ 2026-09-27 한줄로 V2 R067 — 상한 검사를 대표번호 해제보다 먼저. 옛: 해제 뒤 거절되면 회사에 대표번호가 0이 됐다.
    const lineVerdict = await checkSenderLineLimit(companyId, phone);
    if (lineVerdict.status === 'exceeded') {
      return res.status(403).json({ error: lineVerdict.message, code: 'LINE_LIMIT_EXCEEDED', ...lineVerdict });
    }

    // 대표번호 해제와 등록은 한 트랜잭션(등록이 중복 등으로 실패하면 해제도 되돌린다)
    // ★ D142+ B5: INSERT는 사용자 입력 phone 그대로 저장 (UI 표시 형식 유지 — '02-3145-2186')
    //   중복 차단은 위 사전 체크(정규화 비교) + DB functional UNIQUE index가 책임
    const client = await pool.connect();
    let result: any;
    try {
      await client.query('BEGIN');
      if (isDefault) {
        await client.query('UPDATE callback_numbers SET is_default = false WHERE company_id = $1', [companyId]);
      }
      result = await client.query(`
        INSERT INTO callback_numbers (company_id, phone, label, is_default)
        VALUES ($1, $2, $3, $4)
        RETURNING id, phone, label, is_default
      `, [companyId, phone, label || null, isDefault || false]);
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }
    // ★2026-10-21 실사 준비 S1(D-03) — 발신번호 등록 이력
    await recordCallbackNumberCreated({
      actorUserId: (req as any).user?.userId || null, req, companyId, callbackId: result.rows[0].id,
      phone: result.rows[0].phone, label: result.rows[0].label, isDefault: result.rows[0].is_default, via: 'admin',
    });

    res.json({
      message: '발신번호가 등록되었습니다.',
      callbackNumber: result.rows[0]
    });
  } catch (error: any) {
    // PostgreSQL UNIQUE 제약 위반(에러코드 23505) 안내 — DB 레벨 중복 차단
    if (error?.code === '23505') {
      return res.status(409).json({
        error: '이미 등록된 발신번호입니다. 같은 고객사에 동일한 번호를 중복 등록할 수 없습니다.',
        code: 'DUPLICATE_CALLBACK_NUMBER',
      });
    }
    console.error('발신번호 등록 실패:', error);
    res.status(500).json({ error: '발신번호 등록 실패' });
  }
});

// 발신번호 수정
router.put('/callback-numbers/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { phone, label } = req.body;
  
  try {
    // ★ 2026-09-27 한줄로 V2 R280 — 번호가 바뀌면 등록(POST)과 같은 검사. 옛: 형식·중복·회선 상한 없이 그대로 저장했다.
    //   빈 번호는 거절(Codex 차수3 1R — COALESCE가 공백을 그대로 저장해 번호가 지워졌다). 생략(null·undefined)만 기존 번호 유지.
    if (phone !== undefined && phone !== null && String(phone).trim() === '') {
      return res.status(400).json({ error: '유효하지 않은 발신번호 형식입니다.' });
    }
    // ★ 2026-10-19 B-1005-5① — 저장할 번호 = 숫자가 바뀌어 검사를 통과한 값만. 숫자가 같으면 저장 원문을 그대로 둔다
    //   (옛: 숫자가 같으면 검사 없이 새 원문을 저장해 '010-1234-5678#' 같은 표기가 들어갔다 · 라벨만 고치는 저장은 그대로 된다).
    let phoneToSave: string | null = null;
    if (phone != null) {
      const curRes = await query('SELECT company_id, phone FROM callback_numbers WHERE id = $1', [id]);
      if (curRes.rows.length === 0) {
        return res.status(404).json({ error: '발신번호를 찾을 수 없습니다.' });
      }
      const cur = curRes.rows[0];
      const nextNormalized = normalizePhone(phone);
      if (nextNormalized !== normalizePhone(String(cur.phone))) {
        // ★1005 발신번호 규격(세칙) — 등록(POST)과 같은 검사
        const nextSpec = checkCallbackSpec(phone);
        if (!nextSpec.ok) {
          return res.status(400).json({ error: nextSpec.message, code: nextSpec.code });
        }
        const dup = await query(
          `SELECT id FROM callback_numbers WHERE company_id = $1 AND regexp_replace(phone, '\\D', '', 'g') = $2 AND id <> $3`,
          [cur.company_id, nextNormalized, id]
        );
        if (dup.rows.length > 0) {
          return res.status(409).json({
            error: '이미 등록된 발신번호입니다. 같은 고객사에 동일한 번호를 중복 등록할 수 없습니다.',
            code: 'DUPLICATE_CALLBACK_NUMBER',
          });
        }
        // 같은 종류(무선↔무선·유선↔유선)로 바꾸면 보유 회선 수가 그대로다 — 종류가 바뀔 때만 상한을 본다.
        if (lineKindOf(phone) !== lineKindOf(cur.phone)) {
          const lineVerdict = await checkSenderLineLimit(cur.company_id, phone);
          if (lineVerdict.status === 'exceeded') {
            return res.status(403).json({ error: lineVerdict.message, code: 'LINE_LIMIT_EXCEEDED', ...lineVerdict });
          }
        }
        phoneToSave = String(phone);
      }
    }

    // ★2026-10-21 실사 준비 S1(D-03) — 수정 이력의 변경 전 값은 같은 문장의 행 잠금 아래에서(동시 수정에도 실제 직전 값 · Codex 1R)
    const result = await query(`
      WITH old AS (SELECT id, company_id, phone, label FROM callback_numbers WHERE id = $3 FOR UPDATE)
      UPDATE callback_numbers c
      SET phone = COALESCE($1, c.phone),
          label = COALESCE($2, c.label)
      FROM old
      WHERE c.id = old.id
      RETURNING c.id, c.phone, c.label, c.is_default, old.company_id AS before_company_id, old.phone AS before_phone, old.label AS before_label
    `, [phoneToSave, label, id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: '발신번호를 찾을 수 없습니다.' });
    }
    const { before_company_id: beforeCompanyId, before_phone: beforePhone, before_label: beforeLabel, ...callbackNumber } = result.rows[0];
    await recordCallbackNumberUpdated({
      actorUserId: (req as any).user?.userId || null, req, companyId: beforeCompanyId ?? null, callbackId: callbackNumber.id,
      phone: callbackNumber.phone, via: 'admin',
      before: { phone: beforePhone ?? null, label: beforeLabel ?? null },
      after: { phone: callbackNumber.phone, label: callbackNumber.label },
    });

    res.json({ message: '수정되었습니다.', callbackNumber });
  } catch (error: any) {
    if (error?.code === '23505') {
      return res.status(409).json({
        error: '이미 등록된 발신번호입니다. 같은 고객사에 동일한 번호를 중복 등록할 수 없습니다.',
        code: 'DUPLICATE_CALLBACK_NUMBER',
      });
    }
    console.error('발신번호 수정 실패:', error);
    res.status(500).json({ error: '발신번호 수정 실패' });
  }
});

// 발신번호 삭제
router.delete('/callback-numbers/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  
  try {
    const result = await query('DELETE FROM callback_numbers WHERE id = $1 RETURNING phone, company_id', [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: '발신번호를 찾을 수 없습니다.' });
    }
    // ★2026-10-21 실사 준비 S1(D-03) — 발신번호 삭제 이력
    await recordCallbackNumberDeleted({
      actorUserId: (req as any).user?.userId || null, req, companyId: result.rows[0].company_id, callbackId: id,
      phone: result.rows[0].phone, via: 'admin',
    });
    
    res.json({ message: '삭제되었습니다.' });
  } catch (error) {
    console.error('발신번호 삭제 실패:', error);
    res.status(500).json({ error: '발신번호 삭제 실패' });
  }
});

// 대표번호 설정
router.put('/callback-numbers/:id/default', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  
  try {
    const check = await query('SELECT company_id, phone FROM callback_numbers WHERE id = $1', [id]);
    if (check.rows.length === 0) {
      return res.status(404).json({ error: '발신번호를 찾을 수 없습니다.' });
    }
    
    const companyId = check.rows[0].company_id;
    
    await query('UPDATE callback_numbers SET is_default = false WHERE company_id = $1', [companyId]);
    await query('UPDATE callback_numbers SET is_default = true WHERE id = $1', [id]);
    // ★2026-10-21 실사 준비 S1(D-03) — 대표번호 변경 이력
    await recordCallbackNumberDefaultChanged({
      actorUserId: (req as any).user?.userId || null, req, companyId, callbackId: id, phone: check.rows[0].phone, via: 'admin',
    });
    
    res.json({ message: '대표번호로 설정되었습니다.' });
  } catch (error) {
    console.error('대표번호 설정 실패:', error);
    res.status(500).json({ error: '대표번호 설정 실패' });
  }
});
// ===== 요금제 관리 API =====

// 요금제 목록 조회
router.get('/plans', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const result = await query(`
      SELECT p.*, 
        (SELECT COUNT(*) FROM companies WHERE plan_id = p.id) as company_count
      FROM plans p
      ORDER BY p.monthly_price ASC
    `);
    
    res.json({ plans: result.rows });
  } catch (error) {
    console.error('요금제 조회 실패:', error);
    res.status(500).json({ error: '요금제 조회 실패' });
  }
});

// 요금제 추가
router.post('/plans', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { planCode, planName, maxCustomers, monthlyPrice, aiCreditsPerMonth } = req.body;
  
  if (!planCode || !planName || maxCustomers === undefined || monthlyPrice === undefined) {
    return res.status(400).json({ error: '모든 항목을 입력해주세요.' });
  }
  // ★ 2026-11-01 크레딧 컨트롤타워 C10(P13) — 월 크레딧 없이 만든 요금제는 그 요금제 회사의 AI 차감이 통째로 꺼졌다(크레딧제 미적용 = 무제한 무료).
  const credits = Number(aiCreditsPerMonth);
  if (aiCreditsPerMonth === undefined || aiCreditsPerMonth === null || aiCreditsPerMonth === '' || !Number.isInteger(credits) || credits < 0) {
    return res.status(400).json({ error: '월 AI 크레딧(0 이상 정수)을 입력해주세요.' });
  }
  
  try {
    const result = await query(`
      INSERT INTO plans (plan_code, plan_name, max_customers, monthly_price, ai_credits_per_month)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [planCode, planName, maxCustomers, monthlyPrice, credits]);
    
    res.json({ 
      message: '요금제가 등록되었습니다.',
      plan: result.rows[0]
    });
  } catch (error: any) {
    if (error.code === '23505') {
      return res.status(400).json({ error: '이미 존재하는 요금제 코드입니다.' });
    }
    console.error('요금제 등록 실패:', error);
    res.status(500).json({ error: '요금제 등록 실패' });
  }
});

// 요금제 수정
router.put('/plans/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { planName, maxCustomers, monthlyPrice, isActive, aiCreditsPerMonth } = req.body;
  const creditsGiven = aiCreditsPerMonth !== undefined && aiCreditsPerMonth !== null && aiCreditsPerMonth !== '';
  const credits = creditsGiven ? Number(aiCreditsPerMonth) : null;
  if (creditsGiven && (!Number.isInteger(credits) || (credits as number) < 0)) {
    return res.status(400).json({ error: '월 AI 크레딧은 0 이상 정수여야 합니다.' });
  }

  // ★ 2026-11-01 크레딧 컨트롤타워 C10(P14 · Codex R3-3) — 월 크레딧은 그 달에 고정한다(바꾸기 전 고정표 스냅숏 · 같은 거래 · 새 값은 다음 달 1일부터).
  //   월 크레딧 바꾸기 = 크레딧 CT `setPlanMonthCredits` 하나(§16-1 F13) · 고정표가 없으면(DDL 전) 월 크레딧 수정은 거절.
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cur = await client.query(`SELECT id FROM plans WHERE id = $1 FOR UPDATE`, [id]);
    if (cur.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: '요금제를 찾을 수 없습니다.' });
    }
    let creditsChanging = false;
    if (creditsGiven) {
      const outcome = await setPlanMonthCredits(client, id, credits as number, new Date());
      if (outcome === 'migration_pending') {
        await client.query('ROLLBACK');
        return res.status(503).json({ code: 'DB_MIGRATION_PENDING', error: 'DB 마이그레이션 필요: plan_month_credits 표 CREATE 실행 요청(그 전에는 월 크레딧을 바꿀 수 없습니다)' });
      }
      creditsChanging = outcome === 'changed';
    }
    const result = await client.query(`
      UPDATE plans
      SET plan_name = COALESCE($1, plan_name),
          max_customers = COALESCE($2, max_customers),
          monthly_price = COALESCE($3, monthly_price),
          is_active = COALESCE($4, is_active)
      WHERE id = $5
      RETURNING *
    `, [planName, maxCustomers, monthlyPrice, isActive, id]);
    await client.query('COMMIT');
    res.json({
      message: creditsChanging ? '수정되었습니다. 월 AI 크레딧은 다음 달 1일부터 적용됩니다.' : '수정되었습니다.',
      plan: result.rows[0],
    });
  } catch (error: any) {
    try { await client.query('ROLLBACK'); } catch { /* 이미 끝난 트랜잭션 */ }
    if (isCreditSchemaPending(error)) {
      return res.status(503).json({ code: 'DB_MIGRATION_PENDING', error: 'DB 마이그레이션 필요: plan_month_credits 표 CREATE 실행 요청' });
    }
    console.error('요금제 수정 실패:', error);
    res.status(500).json({ error: '요금제 수정 실패' });
  } finally {
    client.release();
  }
});

// 요금제 삭제
router.delete('/plans/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  
  try {
    // 사용 중인 회사가 있는지 확인
    const checkResult = await query('SELECT COUNT(*) FROM companies WHERE plan_id = $1', [id]);
    if (parseInt(checkResult.rows[0].count) > 0) {
      return res.status(400).json({ error: '이 요금제를 사용 중인 회사가 있어 삭제할 수 없습니다.' });
    }
    
    const result = await query('DELETE FROM plans WHERE id = $1 RETURNING plan_name', [id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: '요금제를 찾을 수 없습니다.' });
    }
    
    res.json({ message: '삭제되었습니다.' });
  } catch (error) {
    console.error('요금제 삭제 실패:', error);
    res.status(500).json({ error: '요금제 삭제 실패' });
  }
});

// ===== 플랜 변경 신청 관리 API =====

// 플랜 신청 목록 조회
router.get('/plan-requests', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const result = await query(`
      SELECT 
        pr.*,
        c.company_name, c.company_code,
        p_current.plan_name as current_plan_name,
        p_requested.plan_name as requested_plan_name,
        p_requested.monthly_price as requested_plan_price,
        p_requested.ai_credits_per_month as requested_plan_credits,
        u.name as user_name, u.login_id as user_login_id,
        admin.name as processed_by_name
      FROM plan_requests pr
      LEFT JOIN companies c ON pr.company_id = c.id
      LEFT JOIN plans p_current ON c.plan_id = p_current.id
      LEFT JOIN plans p_requested ON pr.requested_plan_id = p_requested.id
      LEFT JOIN users u ON pr.user_id = u.id
      LEFT JOIN users admin ON pr.processed_by = admin.id
      ORDER BY 
        CASE WHEN pr.status = 'pending' THEN 0 ELSE 1 END,
        pr.created_at DESC
    `);

    // ★ 2026-10-20 여정 V.3 §5-5 — 대기 신청마다 고객 신청 창과 같은 예상 숫자(승인은 막지 않는다 · 결정은 사람).
    //   보여 주기만 하는 칸이라 못 세면 null(화면 = 「확인 못 함」) · 목록 전체를 실패시키지 않는다.
    const requests = await Promise.all(result.rows.map(async (r: any) => {
      if (r.status !== 'pending') return r;
      const journeyForecast = await journeyCreditForecast(String(r.company_id)).catch((e: any) => {
        console.warn('[plan-requests] 여정 예상 크레딧 조회 실패(목록은 그대로):', r.company_id, e?.message || e);
        return null;
      });
      return { ...r, journey_forecast: journeyForecast };
    }));
    res.json({ requests });
  } catch (error) {
    console.error('플랜 신청 조회 실패:', error);
    res.status(500).json({ error: '플랜 신청 조회 실패' });
  }
});

// 플랜 신청 승인
router.put('/plan-requests/:id/approve', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { adminNote } = req.body;
  const adminId = (req as any).user?.userId;

  // ★ 2026-09-27 한줄로 V2 R068(Codex 차수3 E 1R) — 승인 전체(신청 행 잠금 · 체험 지급 또는 플랜 변경·이력 · 신청 상태)를 **한 트랜잭션**으로.
  //   옛: pending 확인 뒤 잠금 없이 처리하고 마지막 UPDATE는 id만이라, 같은 신청을 둘이 동시에 승인하면 둘 다 통과했다.
  //   신청 행을 FOR UPDATE로 잠그면 동시 승인·반려는 줄을 서고, 뒤 요청은 이미 처리된 상태를 본다. 어디서 실패해도 ROLLBACK 하나로 전부 되돌아간다.
  // 연결 획득도 오류 처리 안에서(Codex 차수3 E 2R — 밖이면 풀 고갈 때 응답 없이 멈춘다)
  let client: PoolClient | null = null;
  let request: any = null;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const requestResult = await client.query(
      'SELECT company_id, requested_plan_id, status, message FROM plan_requests WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (requestResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: '신청을 찾을 수 없습니다.' });
    }
    request = requestResult.rows[0];
    if (request.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: '이미 처리된 신청입니다.' });
    }

    // ★ 2026-06-08: 무료체험 신청([무료체험] 센티넬)이면 1개월 체험 부여, 그 외는 일반 플랜 변경.
    //   ★ 2026-07-28 배정 플랜 BASIC → TRIAL(월 0원). 기능 권한은 TRIAL 플래그가 BASIC과 동일하게 맞춰져 있다.
    // ★ 2026-10-26 TRIAL 요금제를 직접 고른 신청도 체험으로 처리한다 — 옛 경로는 상태만 trial 로 바꾸고 만료일을 안 넣어 체험이 끝나지 않았다.
    const requestedPlanCode = (await client.query(`SELECT plan_code FROM plans WHERE id = $1`, [request.requested_plan_id])).rows[0]?.plan_code;
    const isTrialReq = (typeof request.message === 'string' && request.message.startsWith('[무료체험]')) || requestedPlanCode === 'TRIAL';
    // ★ 2026-10-04 선불 이용 기간 — 판정·차감·이력은 CT가 먼저 한다(설계 §5-2: 올림 = 차액 즉시 · 내림 = 다음 구매부터 · 잠김 = 다시 열기 ·
    //   미관리 선불의 유료 승인 = 첫 1개월 결제로 시작). 처리되면 아래 기존 UPDATE·이력을 건너뛴다. 후불·DDL 전은 미처리 = 기존 그대로.
    // 이름 조회는 트랜잭션 밖 연결로 — 실패해도 승인 트랜잭션을 중단시키지 않는다(PG는 실패한 문 뒤로 트랜잭션 전체를 막는다)
    const adminLabel = await query(`SELECT COALESCE(NULLIF(name, ''), login_id) AS label FROM super_admins WHERE id = $1::uuid`, [adminId])
      .then((r: any) => r.rows[0]?.label || null).catch(() => null);
    const term = await applyPlanRequestWithClient(client, {
      companyId: request.company_id, targetPlanId: request.requested_plan_id, trialRequest: isTrialReq,
      actor: { type: 'super_admin', id: adminId || null, label: adminLabel, ip: req.ip || null, userAgent: String(req.headers['user-agent'] || '').slice(0, 300) },
    });
    if (term.handled) {
      // 요금제·이용 기간은 CT가 이미 썼다.
    } else if (isTrialReq) {
      // 같은 트랜잭션(client 주입 — 체험 지급 CT는 호출부 트랜잭션을 그대로 탄다)
      await grantFreeTrial(request.company_id, 30, { client });
    } else {
      // ★ CT-17: 요금제 승인 = 'paid'(정식 구독). 체험(TRIAL) 신청은 위 갈래(체험 CT)가 받는다(★1026).
      //   (과거: 무조건 'active'로 덮어써서 ① 체험 상태 파괴 ② companies.status='active'와 네이밍 충돌)
      const approvedStatus = 'paid';
      // ★ 2026-07-25 플랜 변경과 이력을 한 트랜잭션으로(Codex 지적 C).
      //   승급/강등 판정은 recordPlanChange 안에서 INSERT에 쓰는 바로 그 직전 값으로 한다(지적 F) —
      //   호출부가 미리 계산하면 그 사이 다른 변경이 끼어들 때 방향이 뒤집힌다.
      // ★ 2026-11-01 크레딧 컨트롤타워 C4 — 바꾸기 전 요금제(이력 없는 회사의 첫 이력 from_plan 힌트)를 잠금 아래에서 본다.
      const priorPlan = await client.query(`SELECT plan_id FROM companies WHERE id = $1 FOR UPDATE`, [request.company_id]);
      const planUpd = await client.query(
        `UPDATE companies SET plan_id = $1, subscription_status = $2, updated_at = NOW() WHERE id = $3
         RETURNING id`,
        [request.requested_plan_id, approvedStatus, request.company_id]
      );
      if (planUpd.rows.length > 0) {
        await recordPlanChange({
          client,
          companyId: request.company_id,
          toPlanId: request.requested_plan_id,
          changeType: 'auto',
          changedBy: (req as any).user?.userId || null,
          reason: '요금제 신청 승인(슈퍼관리자)',
          prevPlanIdHint: priorPlan.rows[0]?.plan_id ? String(priorPlan.rows[0].plan_id) : null,
        });
        await endAdGateIfUnpaid(client, request.company_id);   // ★ C113 D2 — FREE 로 내리는 승인이면 네 칸을 비움
      }
    }

    // 신청 상태 변경
    const result = await client.query(`
      UPDATE plan_requests
      SET status = 'approved',
          admin_note = $1,
          processed_by = $2,
          processed_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [adminNote || null, adminId, id]);

    await client.query('COMMIT');
    res.json({
      message: term.handled ? term.message : '승인되었습니다. 회사 플랜이 변경되었습니다.',
      request: result.rows[0],
      plan_term: term.handled ? { outcome: term.outcome, charged: term.charged, scheduled_from: term.scheduledFrom ?? null } : null,
    });
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch { /* 아래 알림에 포함 */ } }
    // ★ 2026-10-04 선불 이용 기간 판정 거절(잔액 부족 402 · 관리 중 체험 409 등)은 결함이 아니라 업무 응답이다 — 신청은 pending 그대로.
    if (error instanceof PlanTermError) {
      return res.status(error.status).json(error.body);
    }
    if (request?.company_id) await alertPlanChangeFailure(request.company_id, error).catch(() => {});
    console.error('플랜 신청 승인 실패:', error);
    res.status(500).json({ error: '요금제 승인에 실패했습니다. 다시 시도해주세요.' });
  } finally {
    client?.release();
  }
});

// 플랜 신청 거절
router.put('/plan-requests/:id/reject', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { adminNote } = req.body;
  const adminId = (req as any).user?.userId;
  
  if (!adminNote || adminNote.trim() === '') {
    return res.status(400).json({ error: '거절 사유를 입력해주세요.' });
  }
  
  try {
    const checkResult = await query('SELECT status FROM plan_requests WHERE id = $1', [id]);
    
    if (checkResult.rows.length === 0) {
      return res.status(404).json({ error: '신청을 찾을 수 없습니다.' });
    }
    
    if (checkResult.rows[0].status !== 'pending') {
      return res.status(400).json({ error: '이미 처리된 신청입니다.' });
    }
    
    const result = await query(`
      UPDATE plan_requests 
      SET status = 'rejected',
          admin_note = $1,
          processed_by = $2,
          processed_at = NOW()
      WHERE id = $3 AND status = 'pending'
      RETURNING *
    `, [adminNote.trim(), adminId, id]);
    // ★ 2026-09-27 한줄로 V2 R068 — 조건부 반려(승인이 같은 행을 잠그고 처리 중이면 끝난 뒤 pending이 아님을 본다)
    if (result.rows.length === 0) {
      return res.status(409).json({ error: '이미 처리 중이거나 처리된 신청입니다.' });
    }

    res.json({ 
      message: '거절되었습니다.',
      request: result.rows[0]
    });
  } catch (error) {
    console.error('플랜 신청 거절 실패:', error);
    res.status(500).json({ error: '플랜 신청 거절 실패' });
  }
});
// ===== 발송 통계 API =====

// 전체 발송 통계 (요약 + 페이징된 일별/월별)
router.get('/stats/send', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const view = (req.query.view as string) || 'daily';
    let startDate = (req.query.startDate as string) || '';
    let endDate = (req.query.endDate as string) || '';
    // ★ 2026-07-23 에이전트 CT는 자체 월 확장 → 원본(raw) 날짜 전달(아래 확장분과 이중 적용 방지)
    const rawStartDate = startDate;
    const rawEndDate = endDate;

    // 월별 조회 시 날짜를 월 단위로 자동 확장
    if (view === 'monthly') {
      if (startDate) startDate = startDate.substring(0, 7) + '-01';
      if (endDate) {
        const d = new Date(endDate);
        d.setMonth(d.getMonth() + 1, 0);
        endDate = d.toISOString().split('T')[0];
      }
    }

    const companyId = (req.query.companyId as string) || '';
    const { page, limit } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 10, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59)
    const offset = (page - 1) * limit;

    // ★ D104: 날짜 필터 컨트롤타워 사용
    const dr = buildDateRangeFilter(STAT_DATE_EXPR, startDate, endDate, 1);
    let dateWhere = dr.sql;
    const baseParams: any[] = [...dr.params];
    let paramIdx = dr.nextIndex;

    let companyWhere = '';
    if (companyId) {
      companyWhere = ` AND c.company_id = $${paramIdx}`;
      baseParams.push(companyId);
      paramIdx++;
    }

    // ★ D144: PG sent_count/success_count/fail_count 캐시 의존 제거.
    //   PG에서 캠페인 메타만 SELECT → MySQL 큐 + 카카오에서 직접 카운트 → JS에서 (period, company)별 그룹핑 + summary.
    //   응답 키(summary/rows) 형태는 그대로 유지하여 frontend 변경 0.
    const groupCol = view === 'monthly'
      ? `TO_CHAR(${STAT_DATE_EXPR} AT TIME ZONE 'Asia/Seoul', 'YYYY-MM')`
      : `TO_CHAR(${STAT_DATE_EXPR} AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD')`;
    const groupAlias = view === 'monthly' ? 'month' : 'date';

    // ★ 2026-09-28 한줄로 V2 R281 — 기간 집계를 캐시 CT로(같은 조건의 페이지 넘김 = 다시 집계하지 않는다).
    //   옛: 페이지마다 기간 전체(캠페인 메타 + MySQL 결과 집계)를 다시 돌린 뒤 JS로 잘랐다.
    // ★ 2026-10-03 (Harold) hard 60초 → 600초 — 결과 확정 전 캠페인을 게이트웨이 테이블(SMSQ_SEND_13 · 14 · 15 · 231만 행+)에서
    //   세는 집계가 3.6~3.9초(운영 [SLOW-STAGE] 실측)라, 60초마다 캐시가 사라지면 그때마다 사람이 기다렸다.
    //   30초 안 = 그대로 · 30초~10분 = 직전 값을 바로 주고 뒤에서 한 번 다시 셈(in-flight 1회) · 10분 넘게 아무도 안 열었을 때만 기다린다.
    const aggregated = await swrCache({
      key: `admin:stats-send:${JSON.stringify([view, startDate, endDate, companyId])}`,
      softTtlSec: 30,
      hardTtlSec: 600,
      compute: async () => {
        const metaResult = await query(`
          SELECT
            c.id, c.company_id, c.created_by, c.message_type,
            c.result_final, c.sent_count, c.success_count, c.fail_count,
            jsonb_build_object('sentTables', c.send_config->'sentTables') AS send_config,
            ${groupCol} as period,
            co.company_name,
            lg.group_name as line_group_name
          FROM campaigns c
          JOIN companies co ON c.company_id = co.id
          LEFT JOIN sms_line_groups lg ON co.line_group_id = lg.id
          WHERE ${STAT_DATE_EXPR} IS NOT NULL
            AND ${STAT_STARTED_GUARD}
            AND c.status NOT IN ('cancelled', 'draft') ${dateWhere} ${companyWhere}
        `, baseParams);

        const metaCampaigns = metaResult.rows;
        // ★ result_final 캐시 우선 — 완료 캠페인 MySQL skip, 진행 중만 실시간(라인그룹 합집합 포함).
        const resultCountMap = await getCampaignResultCounts(metaCampaigns);

        // (period, company_id)별 그룹핑 + 전체 summary 합산
        type Bucket = { period: string; company_id: any; company_name: any; line_group_name: any; runs: Set<string>; sent: number; success: number; fail: number; pending: number };
        const byKey = new Map<string, Bucket>();
        let totalSent = 0, totalSuccess = 0, totalFail = 0, totalPending = 0;

        for (const c of metaCampaigns) {
          const counts = resultCountMap.get(c.id) || { sent: 0, success: 0, fail: 0, pending: 0 };
          const sent = counts.sent;
          const success = counts.success;
          const fail = counts.fail;
          const pending = counts.pending;
          totalSent += sent; totalSuccess += success; totalFail += fail; totalPending += pending;

          const key = `${c.period}|${c.company_id}`;
          if (!byKey.has(key)) {
            byKey.set(key, {
              period: c.period, company_id: c.company_id,
              company_name: c.company_name, line_group_name: c.line_group_name,
              runs: new Set<string>(), sent: 0, success: 0, fail: 0, pending: 0,
            });
          }
          const b = byKey.get(key)!;
          b.runs.add(c.id);
          b.sent += sent; b.success += success; b.fail += fail; b.pending += pending;
        }

        const allRows = Array.from(byKey.values())
          .map((v) => ({
            [groupAlias]: v.period,
            company_id: v.company_id,
            company_name: v.company_name,
            line_group_name: v.line_group_name,
            runs: v.runs.size,
            sent: v.sent,
            success: v.success,
            fail: v.fail,
            pending: v.pending,
          }))
          .sort((a: any, b: any) => {
            const pa = a[groupAlias], pb = b[groupAlias];
            if (pa < pb) return 1;
            if (pa > pb) return -1;
            return String(a.company_name || '').localeCompare(String(b.company_name || ''));
          });
        return { allRows, totalSent, totalSuccess, totalFail, totalPending };
      },
    });
    const { allRows, totalSent, totalSuccess, totalFail, totalPending } = aggregated;

    const total = allRows.length;
    const pagedRows = allRows.slice(offset, offset + limit);
    const summaryResult = {
      rows: [{ total_sent: String(totalSent), total_success: String(totalSuccess), total_fail: String(totalFail), total_pending: String(totalPending) }],
    };
    const rowsResult = { rows: pagedRows };

    // ★ 2026-09-28 한줄로 V2 R282 — 테스트 발송 통계(MySQL 집계 + 스팸필터 집계 + 단가) 제거. 슈퍼관리자 화면
    //   (AdminDashboard)은 testSummary 를 쓰지 않는다 — 고객사 관리 화면(StatsTab)은 /manage/stats/send 를 쓴다.

    // ★ 2026-07-23: 슈퍼관리자 웹/에이전트 구분 — 에이전트(agent·both) 회사 엔진 통계를 (기간,회사)별 병행 반환.
    //   웹(campaigns) 축은 불변. env 미설정·실패 = agentRows 빈 배열(조용한 폴백). 별도 DB(pay-ingest) 조회라 발송 기간계 무관.
    let agentSummary: any = null;
    let agentRows: any[] = [];
    if (isPayStatsConfigured()) {
      const agentRes = await queryPayAgentStatsAllCompanies({
        view: view as 'daily' | 'monthly',
        startDate: rawStartDate,
        endDate: rawEndDate,
        companyId: companyId || undefined,
      });
      if (agentRes) { agentSummary = agentRes.summary; agentRows = agentRes.rows; }
    }

    res.json({
      summary: summaryResult.rows[0],
      rows: rowsResult.rows,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      // ★ 2026-07-23 웹/에이전트 구분 (별도 탭)
      agentSummary,
      agentRows,
      agentTotal: agentRows.length,
    });
  } catch (error) {
    console.error('발송 통계 조회 실패:', error);
    res.status(500).json({ error: '발송 통계 조회 실패' });
  }
});

// 발송 통계 상세 (사용자별 분해)
router.get('/stats/send/detail', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const view = (req.query.view as string) || 'daily';
    const dateVal = (req.query.date as string) || '';
    const companyId = (req.query.companyId as string) || '';

    if (!dateVal || !companyId) {
      return res.status(400).json({ error: '날짜와 고객사 ID가 필요합니다.' });
    }

    const groupCol = view === 'monthly'
      ? `TO_CHAR(${STAT_DATE_EXPR} AT TIME ZONE 'Asia/Seoul', 'YYYY-MM')`
      : `TO_CHAR(${STAT_DATE_EXPR} AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD')`;

    // ★ D144: PG sent_count/success_count/fail_count 캐시 의존 제거.
    //   PG에서 캠페인+사용자+opt080 메타만 SELECT → MySQL 큐 + 카카오 직접 카운트 → JS 집계.
    //   응답 키(userStats/campaigns) 형태는 그대로 유지하여 frontend 변경 0.
    const metaResult = await query(`
      SELECT
        c.id, c.company_id, c.created_by, c.campaign_name, c.send_type, c.message_content,
        c.message_type, c.send_channel, c.is_ad, c.callback_number, c.target_count, c.created_at, c.sent_at,
        c.result_final, c.sent_count, c.success_count, c.fail_count,
        jsonb_build_object('sentTables', c.send_config->'sentTables') AS send_config,
        ${CAMPAIGN_OPT080_SELECT_EXPR},
        ${campaignAdTextSelect('c')},
        u.id as user_id, u.name as user_name, u.login_id, u.department, u.store_codes
      FROM campaigns c
      LEFT JOIN users u ON c.created_by = u.id
      ${CAMPAIGN_OPT080_LEFT_JOIN}
      WHERE ${STAT_DATE_EXPR} IS NOT NULL
        AND ${STAT_STARTED_GUARD}
        AND c.status NOT IN ('cancelled', 'draft')
        AND ${groupCol} = $1
        AND c.company_id = $2
      ORDER BY c.sent_at DESC
    `, [dateVal, companyId]);

    const detailMetaRows = metaResult.rows;
    // ★ result_final 캐시 우선(카운트, MySQL skip) + 첫 발송시각(실시간 유지)
    const detailResultMap = await getCampaignResultCounts(detailMetaRows);
    const detailSentTimeMap = await aggregateSmsSendTimesByCampaign(detailMetaRows);

    type DetailUserAgg = { user_id: any; user_name: any; login_id: any; department: any; store_codes: any; runs: Set<string>; sent: number; success: number; fail: number };
    const byUser = new Map<string, DetailUserAgg>();
    const campaignRows: any[] = [];

    for (const c of detailMetaRows) {
      const counts = detailResultMap.get(c.id) || { sent: 0, success: 0, fail: 0 };
      const sent = counts.sent;
      const success = counts.success;
      const fail = counts.fail;

      const uKey = c.user_id || 'null';
      if (!byUser.has(uKey)) {
        byUser.set(uKey, {
          user_id: c.user_id, user_name: c.user_name, login_id: c.login_id,
          department: c.department, store_codes: c.store_codes,
          runs: new Set<string>(), sent: 0, success: 0, fail: 0,
        });
      }
      const u = byUser.get(uKey)!;
      u.runs.add(c.id);
      u.sent += sent; u.success += success; u.fail += fail;

      campaignRows.push({
        campaign_id: c.id,
        campaign_name: c.campaign_name,
        send_type: c.send_type,
        message_content: c.message_content,
        message_type: c.message_type,
        // 카카오·알림톡은 message_type이 전부 LMS다 — 채널 판정은 이 값이 담당한다(화면 CT가 읽는다).
        send_channel: c.send_channel,
        is_ad: c.is_ad,
        // ★ 2026-11-16 C137 표기 칸(이메일 대행 = false · 그 밖 null) · 화면 formatCampaignMessageForDisplay 가 is_ad 와 함께 본다
        ad_text: c.ad_text ?? null,
        callback_number: c.callback_number,
        opt_out_080_number: c.opt_out_080_number ?? null,
        user_name: c.user_name,
        login_id: c.login_id,
        run_id: c.id,
        run_number: 1,
        sent_count: sent,
        success_count: success,
        fail_count: fail,
        target_count: c.target_count,
        created_at: c.created_at,
        sent_at: detailSentTimeMap.get(c.id) ?? c.sent_at,
      });
    }

    const result = {
      rows: Array.from(byUser.values())
        .map((u) => ({
          user_id: u.user_id,
          user_name: u.user_name,
          login_id: u.login_id,
          department: u.department,
          store_codes: u.store_codes,
          runs: u.runs.size,
          sent: u.sent,
          success: u.success,
          fail: u.fail,
        }))
        .sort((a, b) => b.sent - a.sent),
    };
    const campaignsResult = { rows: campaignRows };

    // ===== 테스트 발송 상세 (담당자 + 스팸필터) =====
    let testDetail: any[] = [];
    try {
      // 1) 담당자 테스트 (MySQL) — CT-04 컨트롤타워
      const testTables2 = await getTestSmsTables();
      let mysqlDateWhere2 = '';
      const mysqlParams2: any[] = [companyId];
      if (view === 'monthly') {
        mysqlDateWhere2 = ` AND DATE_FORMAT(msg_instm, '%Y-%m') = ?`;
      } else {
        mysqlDateWhere2 = ` AND DATE_FORMAT(msg_instm, '%Y-%m-%d') = ?`;
      }
      mysqlParams2.push(dateVal);

      const testRows2All = await smsSelectAll(
        testTables2,
        await withFriendYnField(`dest_no as phone, msg_type, status_code, k_oriseq, msg_instm as sent_at, bill_id as sender_id`),   // ★ 2026-11-08 C117 D10 — 줄 필드 = 친구 칸 CT(withFriendYnField · 표마다)
        `app_etc1 = 'test' AND app_etc2 = ? ${mysqlDateWhere2}`,
        mysqlParams2,
        `ORDER BY msg_instm DESC LIMIT 50`
      );
      testRows2All.sort((a: any, b: any) => new Date(b.sent_at).getTime() - new Date(a.sent_at).getTime());
      const testRows2 = testRows2All.slice(0, 50);
      testDetail = (testRows2 as any[]).map(r => ({
        phone: r.phone,
        // ★ 2026-09-26 S1-H06 브랜드 테스트가 들어온다 — 유형 라벨은 표시 CT
        msgType: getSendTypeLabel(r.msg_type, r.k_oriseq, r.status_code, r.friend_yn),   // ★ C107 결과 코드까지 · C117 친구
        status: isSuccess(r.status_code) ? 'success' : isPending(r.status_code) ? 'pending' : 'fail',
        sentAt: r.sent_at,
        testType: 'manager',
      }));

      // 2) 스팸필터 테스트 (PostgreSQL)
      let sfDateCond = '';
      if (view === 'monthly') {
        sfDateCond = `AND TO_CHAR(t.created_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM') = $2`;
      } else {
        sfDateCond = `AND TO_CHAR(t.created_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') = $2`;
      }
      const sfDetail = await query(`
        SELECT r.phone, r.carrier, r.message_type, r.result, t.source,
               t.created_at as sent_at
        FROM spam_filter_test_results r
        JOIN spam_filter_tests t ON r.test_id = t.id
        WHERE t.company_id = $1 ${sfDateCond} AND ${spamCustomerTestSql('t')}
        ORDER BY t.created_at DESC LIMIT 50
      `, [companyId, dateVal]);

      sfDetail.rows.forEach((r: any) => {
        testDetail.push({
          phone: r.phone,
          msgType: r.message_type || 'SMS',
          // ★ 2026-09-29 한줄로 V2 차수 5 — 발송 실패 행은 실패(옛: 결과가 있으면 성공)
          status: spamResultRowStatus(r.result),
          result: r.result || 'pending',
          carrier: r.carrier,
          sentAt: r.sent_at,
          testType: 'spam_filter',
          // ★ 2026-09-27 한줄로 V2 m037 — 과금 여부(무료 체험·무료 자동 검사 = false · 정산 집계와 같은 판정 CT)
          billable: isSpamTestBillable(r.source),
        });
      });
    } catch (err) {
      console.error('테스트 상세 조회 실패:', err);
    }

    res.json({
      userStats: result.rows,
      campaigns: campaignsResult.rows,
      testDetail,
    });
  } catch (error) {
    console.error('발송 통계 상세 조회 실패:', error);
    res.status(500).json({ error: '발송 통계 상세 조회 실패' });
  }
});

// ===== 전체 캠페인 관리 API =====

// 전체 캠페인 목록 (모든 회사 통합)
router.get('/campaigns/all', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { page, limit } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 10, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59)
    const search = (req.query.search as string) || '';
    const status = (req.query.status as string) || '';
    const companyId = (req.query.companyId as string) || '';
    const startDate = (req.query.startDate as string) || '';
    const endDate = (req.query.endDate as string) || '';
    const offset = (page - 1) * limit;

    let where = 'WHERE 1=1';
    const params: any[] = [];
    let paramIdx = 1;

    if (search) {
      where += ` AND (c.campaign_name ILIKE $${paramIdx} OR co.company_name ILIKE $${paramIdx} OR u.login_id ILIKE $${paramIdx})`;
      params.push(`%${search}%`);
      paramIdx++;
    }
    if (status) {
      where += ` AND c.status = $${paramIdx}`;
      params.push(status);
      paramIdx++;
    }
    if (companyId) {
      where += ` AND c.company_id = $${paramIdx}`;
      params.push(companyId);
      paramIdx++;
    }
    // ★ 발송결과/발송통계와 동일하게 송출일 기준(scheduled 우선)으로 통일 — 예약발송 날짜 어긋남 정정
    const dateDr = buildDateRangeFilter(STAT_DATE_EXPR, startDate, endDate, paramIdx);
    where += dateDr.sql;
    params.push(...dateDr.params);
    paramIdx = dateDr.nextIndex;

    const countResult = await query(
      `SELECT COUNT(*) FROM campaigns c LEFT JOIN companies co ON c.company_id = co.id LEFT JOIN users u ON c.created_by = u.id ${where}`,
      params
    );
    const total = parseInt(countResult.rows[0].count);

    // ★ D144: PG campaign_runs sent_count/success_count/fail_count subquery 제거.
    //   PG는 캠페인+회사+사용자 메타만 SELECT → MySQL 큐 + 카카오 직접 카운트 → JS 매핑.
    //   target_count/sent_at은 last_run 메타라 그대로 subquery 유지 (캐시 아님).
    const result = await query(`
      SELECT
        c.id, c.campaign_name as name, c.status, c.send_type, c.send_channel, c.created_at,
        c.company_id, c.created_by, c.message_type, c.send_channel, c.kakao_targeting, c.scheduled_at, c.sent_at,   -- ★ C107 D-11 브랜드 친구/비친구 이름
        c.result_final, c.sent_count, c.success_count, c.fail_count,
        jsonb_build_object('sentTables', c.send_config->'sentTables') AS send_config,
        COALESCE(c.send_config ? 'stopped', false) AS has_stopped_list,   -- ★ C201 남은 건 멈추기를 한 캠페인 = [멈춘 명단]
        co.company_name, co.company_code,
        u.name as created_by_name, u.login_id as created_by_login,
        (SELECT cr.target_count FROM campaign_runs cr WHERE cr.campaign_id = c.id ORDER BY cr.run_number DESC LIMIT 1) as last_target_count,
        (SELECT cr.sent_at FROM campaign_runs cr WHERE cr.campaign_id = c.id ORDER BY cr.run_number DESC LIMIT 1) as last_sent_at
      FROM campaigns c
      LEFT JOIN companies co ON c.company_id = co.id
      LEFT JOIN users u ON c.created_by = u.id
      ${where}
      ORDER BY c.created_at DESC
      LIMIT $${paramIdx} OFFSET $${paramIdx + 1}
    `, [...params, limit, offset]);

    // ★ 2026-06-17: 카운트 단일 진입점(getCampaignResultCounts) — 전송·성공·실패·대기를 전 표면 공통 산식으로.
    //   완료는 PG 캐시(대기 0), 진행 중만 MySQL 실측. result_final 캠페인 reconcile 누락(디버깅1 대기 666·디버깅2 전송 1613) 종결.
    const adminResultMap = await getCampaignResultCounts(result.rows);
    const adminNonFinal = result.rows.filter((c: any) => !c.result_final);
    const adminCampSentTimeMap = await aggregateSmsSendTimesByCampaign(adminNonFinal);
    // ★ 2026-10-07 (박성용 접수) 알림톡 캠페인 = 알림톡 시도 · 대체 문자 분리(거래내역서와 같은 판정)
    const adminAlimtalkMap = await loadKakaoFallbackForList(result.rows);

    // ★ D144 P4/P7 후속 (2026-05-07): status='sending' 자동 정리 — 결과 모두 도착(대기 0 + 성공/실패 > 0)이면 completed.
    // ★ 2026-11-14 C134(B-1114-1 · R96) — 판정 · 닫는 문장 = CT(campaign-list-autocomplete · 사용자 목록과 한 벌).
    //   여정 단계 캠페인은 이 판정의 대상이 아니다(보이는 상태 = 저장된 상태 · 여정이 닫는다). 그 밖은 종전 그대로.
    const adminCountsOf = (id: string) => adminResultMap.get(id) || { sent: 0, success: 0, fail: 0, pending: 0 };
    const autoCompleteIds = autoCompleteTargetIds(result.rows, adminCountsOf);
    const campaigns = result.rows.map((c: any) => {
      const cnt = adminCountsOf(c.id);
      const effectiveStatus = listEffectiveStatus(c.status, cnt, c.send_type);
      return {
        ...c,
        status: effectiveStatus,
        total_sent: cnt.sent,
        total_success: cnt.success,
        total_fail: cnt.fail,
        total_pending: cnt.pending,
        kakao_split: adminAlimtalkMap.get(c.id) ?? null,
        sent_at: c.result_final ? c.sent_at : (adminCampSentTimeMap.get(c.id) ?? c.sent_at),
      };
    });

    // 백그라운드 fire-and-forget으로 PG status 맞춤 (응답 지연 없음 · CT · 여정 단계 캠페인 제외)
    applyListAutoComplete(autoCompleteIds, '[admin][campaigns]');

    res.json({
      campaigns,
      total,
      page,
      totalPages: Math.ceil(total / limit)
    });
  } catch (error: any) {
    // ★ D228+ db_alter_safety_net: result_final 등 신규 컬럼 미마이그레이션 시 500 대신 503 안내.
    const msg = error?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({
        error: 'DB 마이그레이션 필요: 운영자에게 campaigns ALTER(result_final/result_synced_at) 실행 요청 의무',
        code: 'DB_MIGRATION_PENDING',
      });
    }
    console.error('전체 캠페인 조회 실패:', error);
    res.status(500).json({ error: '전체 캠페인 조회 실패' });
  }
});
// ===== SMS/카카오 발송 상세 조회 (MySQL) =====
router.get('/campaigns/:id/sms-detail', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { page, limit } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 50, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59)
    const offset = (page - 1) * limit;
    const statusFilter = (req.query.status as string) || '';   // success / fail / pending / ''
    const searchType = (req.query.searchType as string) || ''; // dest_no / call_back
    const searchValue = (req.query.searchValue as string) || '';
    const channelFilter = (req.query.channel as string) || ''; // sms / kakao / '' (all)

    // 캠페인 기본 정보 (PostgreSQL)
    // ★ D144: PG c.success_count/fail_count 캐시 의존 제거 → 헤더 카운트는 MySQL 직접 집계로 대체
    const campResult = await query(`
      SELECT c.id, c.company_id, c.created_by, c.created_at,
             c.campaign_name, c.message_type, c.send_type, c.status, c.scheduled_at, c.sent_at, c.target_count,
             c.send_channel, c.send_config,
             c.result_final, c.sent_count, c.success_count, c.fail_count,
             co.company_name, co.company_code,
             u.name as created_by_name, u.login_id as created_by_login
      FROM campaigns c
      LEFT JOIN companies co ON c.company_id = co.id
      LEFT JOIN users u ON c.created_by = u.id
      WHERE c.id = $1
    `, [id]);
    if (campResult.rows.length === 0) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }
    const campaign = campResult.rows[0];
    if (campaign.status === 'scheduled') {
      // ★ 2026-06-13 속도: 예약 캠페인은 결과가 아직 없다 — MySQL 헤더 집계·발송시각 보정 스캔 자체가 불필요.
      //   전송건수 = PG 적재 실측(sent_count, 0611부터 워커 기록), 성공/실패 0, 발송시각 = 예약시각.
      //   예약 8만건 [조회] 10초+의 스캔 4회 중 2회를 여기서 제거 (직원 신고 — 에이스하드웨어 47,846건 실측).
      campaign.success_count = 0;
      campaign.fail_count = 0;
      campaign.sent_count = Number(campaign.sent_count || 0) || Number(campaign.target_count || 0);
    } else {
      // ★ D228+ (2026-05-30) 속도: 완료(result_final) 캠페인은 PG 캐시, 진행 중만 MySQL 집계.
      //   sms-detail 헤더가 대형 캠페인 1건이라도 무조건 GROUP BY를 돌던 병목 제거 (상세조회 지연 원인).
      const headerCounts = await getCampaignResultCounts([campaign]);
      const hc = headerCounts.get(campaign.id) || { sent: 0, success: 0, fail: 0 };
      campaign.success_count = hc.success;
      campaign.fail_count = hc.fail;
      campaign.sent_count = hc.sent;
      // 발송시각: 완료는 PG sent_at 그대로, 진행 중만 MySQL MIN(sendreq_time) 보정.
      if (!campaign.result_final) {
        const headerSentTimeMap = await aggregateSmsSendTimesByCampaign([campaign]);
        const hSentTime = headerSentTimeMap.get(campaign.id);
        if (hSentTime) campaign.sent_at = hSentTime;
      }
    }
    const sendChannel = campaign.send_channel || 'sms';
    // ★ 2026-07-30: 브랜드(kakao·kakao_brand)·알림톡도 SMSQ(app_etc1) 합류 — 전 채널이 SMS 경로 하나로 조회된다.
    //   channelFilter 'kakao'도 같은 큐를 보므로 SMS 경로로 수렴(브랜드 행은 msg_type='F' 라벨로 구분).
    const showSms = (!channelFilter || channelFilter === 'sms' || channelFilter === 'kakao');

    let allDetail: any[] = [];
    let totalSms = 0;
    const totalKakao = 0;   // 응답 형태 유지용 — IMC 폐기로 항상 0

    // ===== SMS 내역 조회 =====
    if (showSms) {
      // CT-04: 캠페인 단일 조회 최적화 —
      // 해당 회사 라인그룹 LIVE 테이블(1~2개) + 발송월 LOG 테이블(1개)만 조회
      // 고객사/테이블 수 증가와 무관하게 O(2~3) 유지
      const refDate = new Date(campaign.sent_at || campaign.scheduled_at || campaign.created_at);
      // ★ 2026-06-13 속도: send_config.sentTables(실제 적재 테이블 기록)가 있으면 그 테이블만 조회
      const smsTables = await getCampaignSmsTables(campaign.company_id, refDate, campaign.created_by, campaign.send_config);

      let mysqlWhere = `app_etc1 = ?`;
      const mysqlParams: any[] = [id];

      if (statusFilter === 'success') {
        mysqlWhere += ` AND status_code IN (${SUCCESS_CODES_SQL})`;
      } else if (statusFilter === 'fail') {
        mysqlWhere += ` AND status_code NOT IN (${SUCCESS_CODES_SQL},${PENDING_CODES_SQL})`;
      } else if (statusFilter === 'pending') {
        mysqlWhere += ` AND status_code IN (${PENDING_CODES_SQL})`;
      }

      if (searchValue && searchType === 'dest_no') {
        mysqlWhere += ` AND dest_no LIKE ?`;
        mysqlParams.push(`%${searchValue.replace(/-/g, '')}%`);
      } else if (searchValue && searchType === 'call_back') {
        mysqlWhere += ` AND call_back LIKE ?`;
        mysqlParams.push(`%${searchValue.replace(/-/g, '')}%`);
      }

      // ★ 2026-06-13 속도: 예약 + 필터/검색 없음 = PG 적재 실측으로 총건수 대체 (COUNT 전체 스캔 제거).
      //   필터·검색이 있으면 정확한 COUNT가 필요하므로 기존 경로 유지.
      if (campaign.status === 'scheduled' && !statusFilter && !searchValue) {
        totalSms = Number(campaign.sent_count || 0);
      } else {
        totalSms = await smsCountAll(smsTables, mysqlWhere, mysqlParams);
      }

      // ★ D124: 수신확인(repmsg_recvtm) 전경로 제거 — 등록/발송 2컬럼 통일
      //   sendreq_time: 우리 앱 NOW() → KST (DATE_ADD 불필요)
      //   mobsend_time: QTmsg Agent → UTC → DATE_ADD(+9h) 필요
      // ★ D228+ (2026-05-30) 속도: 페이지네이션을 SQL outer로 내림 (기존 전량 SELECT + JS sort/slice 안티패턴).
      //   2.3만건 캠페인이 msg_contents(LMS 본문)까지 전부 Node로 전송돼 50건 표시에 10초 → SQL이 50건만 반환.
      //   카카오 분기(아래) + campaigns.ts 수신자 조회와 동일 패턴. seqno DESC + dest_no tie-breaker(D150-4 — UNION seqno 중복 시 결정적 페이지네이션).
      //   limit/offset은 상단 parseInt 정수라 SQL 리터럴 안전.
      // ★ 2026-06-13 속도: smsSelectPagedAll — 테이블별 top-(offset+limit) 선잘라내기 후 병합.
      //   기존 smsSelectAll(외부 ORDER/LIMIT)은 일치 행 전체(8만 행 + LMS 본문)를 임시 테이블로
      //   실체화한 뒤 정렬해 페이지당 수 초가 걸렸다 (에이치피오 87,049 예약 상세 10초+ 잔여 병목).
      const rows = await smsSelectPagedAll(
        smsTables,
        await withFriendYnField(`seqno, dest_no, call_back, msg_contents, msg_type, status_code, mob_company,
         sendreq_time, k_oriseq,
         DATE_ADD(mobsend_time, INTERVAL 9 HOUR) AS mobsend_time,
         (sendreq_time > NOW()) AS is_future`),   // ★ 2026-11-08 C117 D10 — 줄 필드 = 친구 칸 CT(withFriendYnField · 표마다)
        mysqlWhere,
        mysqlParams,
        `seqno DESC, dest_no ASC`,
        Number(limit),
        Number(offset)
      );

      (rows as any[]).forEach(r => {
        // ★ 2026-06-13: 발송 요청 시각이 미래인 대기 행 = "발송 예약" (결과 대기와 구분 — Harold 지시)
        const rowStatus = getQueueRowStatus(Number(r.status_code), !!Number(r.is_future));
        allDetail.push({
          seqno: r.seqno,
          destNo: r.dest_no,
          callBack: r.call_back,
          // ★ 2026-07-30: 브랜드 행(msg_type='F')은 msg_contents가 JSON — 본문(MESSAGE)만 풀어 표시.
          msgContents: getDisplayContents(r.msg_type, r.msg_contents),
          msgType: r.msg_type === 'S' ? 'SMS' : r.msg_type === 'L' ? 'LMS' : r.msg_type === 'M' ? 'MMS' : getSendTypeLabel(r.msg_type, r.k_oriseq, r.status_code, r.friend_yn),
          sendType: getSendTypeLabel(r.msg_type, r.k_oriseq, r.status_code, r.friend_yn),
          // ★ 2026-10-07 알림톡 실패 후 문자 대체 행 — 화면이 결과 아래 「알림톡 실패」를 붙인다(글자 말고 판정으로)
          isFallback: fallbackOf(r.msg_type, r.k_oriseq, r.status_code) !== null,   // ★ 2026-10-16 대체 판정 하나(B-1016-1)
          statusCode: r.status_code,
          statusText: rowStatus.label,
          statusType: rowStatus.type,
          carrier: rowStatus.type === 'scheduled' ? '-' : getCarrierLabel(r.mob_company),
          sendreqTime: r.sendreq_time,
          mobsendTime: r.mobsend_time,
          channel: 'sms',
        });
      });
    }

    // (2026-07-30 재구축) 옛 카카오 IMC 내역 조회 폐기 — 브랜드 행은 위 SMS 경로(app_etc1)에 포함되며
    // sendType 라벨은 getSendTypeLabel('F')='브랜드메시지'로 구분된다.

    const total = totalSms + totalKakao;

    res.json({ campaign, detail: allDetail, total, totalSms, totalKakao, page, totalPages: Math.ceil(total / limit) });
  } catch (error) {
    console.error('SMS 상세 조회 실패:', error);
    res.status(500).json({ error: 'SMS 상세 조회 실패' });
  }
});

// ★ 2026-06-15: 슈퍼관리자 캠페인 상세 발송내역 CSV 다운로드 (사용자 export와 동일 CT 공유 — campaign-sms-export.ts).
//   사용자 export는 본인 회사 한정이라, 슈퍼관리자(타 회사 캠페인)용 별도 endpoint. 컬럼·발송일시 기준 100% 동일.
router.get('/campaigns/:id/sms-detail/export', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const camp = await query(
      `SELECT company_id, created_by, send_channel, created_at, send_config, sent_at, scheduled_at FROM campaigns WHERE id = $1`,
      [id],
    );
    if (camp.rows.length === 0) return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    const c = camp.rows[0];
    // ★ 2026-08-18 전송자격인증 4.2 — 수신번호가 나가는 경로다
    await logPrivacyExport({ req, kind: 'send_detail', targetId: String(req.params.id || '') });

    await streamCampaignSmsCsv(res, {
      campaignId: id,
      companyId: c.company_id,
      userId: c.created_by,           // 라인그룹 해석 — 캠페인 작성자 기준 (회사 전 라인 합집합으로 내성)
      sendChannel: c.send_channel || 'sms',
      campaignCreatedAt: c.created_at,
      exportStatus: (req.query.status as string) || '',   // 화면 필터(전체/성공/실패) 그대로
      campaign: c,                    // ★ 2026-09-26 F26 그 캠페인의 테이블(발송월 기준)
    });
  } catch (error) {
    console.error('[admin sms-detail export] 실패:', error);
    if (!res.headersSent) res.status(500).json({ error: 'SMS 상세 다운로드 실패' });
  }
});
// ===== 표준 필드 관리 API =====

// 표준 필드 목록 조회
router.get('/standard-fields', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const result = await query(
      'SELECT id, field_key, display_name, category, data_type, description, sort_order FROM standard_fields WHERE is_active = true ORDER BY sort_order'
    );
    res.json({ fields: result.rows });
  } catch (error) {
    console.error('표준 필드 조회 실패:', error);
    res.status(500).json({ error: '표준 필드 조회 실패' });
  }
});

// 회사별 활성 필드 조회
router.get('/companies/:id/fields', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const result = await query('SELECT enabled_fields FROM companies WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }
    res.json({ enabledFields: result.rows[0].enabled_fields || [] });
  } catch (error) {
    console.error('회사 필드 조회 실패:', error);
    res.status(500).json({ error: '회사 필드 조회 실패' });
  }
});
// 회사별 필드 데이터 유무 체크
router.get('/companies/:id/field-data-check', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  
  try {
    // 활성 필드 목록
    const fieldsResult = await query('SELECT field_key FROM standard_fields WHERE is_active = true');
    const fieldKeys: string[] = fieldsResult.rows.map((r: any) => r.field_key);

    // 한 번의 쿼리로 모든 필드 데이터 유무 체크
    // ★ 2026-11-05 C103 F6 — field_key → 칸 = CT standardFieldColumn(옛 손 매핑 + FIELD_MAP 직접 칸 · 옛 손 매핑은 가입일을 custom_fields 로 셌다)
    const selectParts = fieldKeys.map(key => {
      const col = standardFieldColumn(key);
      if (col) {
        return `COUNT(CASE WHEN ${col} IS NOT NULL AND ${col}::text != '' THEN 1 END) as "${key}"`;
      } else {
        return `COUNT(CASE WHEN custom_fields->>'${key}' IS NOT NULL AND custom_fields->>'${key}' != '' THEN 1 END) as "${key}"`;
      }
    });

    const sql = `SELECT ${selectParts.join(', ')} FROM customers_unified WHERE company_id = $1`;
    const result = await query(sql, [id]);

    const dataCheck: Record<string, { hasData: boolean; count: number }> = {};
    for (const key of fieldKeys) {
      const count = parseInt(result.rows[0]?.[key]) || 0;
      dataCheck[key] = { hasData: count > 0, count };
    }

    res.json({ dataCheck });
  } catch (error) {
    console.error('필드 데이터 체크 실패:', error);
    res.status(500).json({ error: '필드 데이터 체크 실패' });
  }
});
// 회사별 활성 필드 저장
router.put('/companies/:id/fields', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { enabledFields } = req.body;
  
  try {
    const result = await query(
      'UPDATE companies SET enabled_fields = $1, updated_at = NOW() WHERE id = $2 RETURNING id',
      [JSON.stringify(enabledFields || []), id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }
    res.json({ message: '필터항목이 저장되었습니다.', enabledFields });
  } catch (error) {
    console.error('필터항목 저장 실패:', error);
    res.status(500).json({ error: '필터항목 저장 실패' });
  }
});

// ===== 정산서 이메일 발송 =====
// ※ 이 자리에 있던 `POST /billing/:id/send-email`은 삭제했다(2026-07-26).
//   **닿지 않는 라우트였다.** `app.ts:319`가 `/api/admin/billing`에 billing 라우터를 먼저 마운트하므로
//   `POST /api/admin/billing/:id/send-email`은 항상 `routes/billing.ts`에서 잡힌다.
//   여기 있던 구현은 PDF가 stub(`pdfBuffer: null`)이라 첨부 없는 메일을 보내는 코드였고,
//   같은 URL에 두 구현이 있으면 다음 사람이 닿지 않는 쪽을 고친다 — 실제로 이번에 그런 일이 있었다.
//   실경로 = `routes/billing.ts` `/:id/send-email`(항목표를 `billing_items`에서 만들고 정합 검사 후 발송).

// ===== 선불 잔액 관리 API =====

// billing_type 변경 (후불 ↔ 선불)
router.patch('/companies/:id/billing-type', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { billingType } = req.body;

  if (!billingType || !['prepaid', 'postpaid'].includes(billingType)) {
    return res.status(400).json({ error: '올바른 요금제 유형을 선택해주세요. (prepaid 또는 postpaid)' });
  }

  try {
    // 진행 중인 캠페인 확인
    const activeCampaigns = await query(
      "SELECT COUNT(*) FROM campaigns WHERE company_id = $1 AND status IN ('scheduled', 'sending')",
      [id]
    );
    if (parseInt(activeCampaigns.rows[0].count) > 0) {
      return res.status(400).json({ error: '진행 중이거나 예약된 캠페인이 있어 요금제 유형을 변경할 수 없습니다.' });
    }

    // ★ 2026-09-27 한줄로 V2 F34 — 전환은 이력과 한 트랜잭션(전환 CT). 정산 발행이 이 이력으로 「그 기간의」 결제 방식을 판정한다.
    const switched = await switchCompanyBillingType({
      companyId: String(id), to: billingType, actorUserId: (req as any).user?.userId || null,
      ip: req.ip || null, userAgent: String(req.headers['user-agent'] || ''),
    });

    if (!switched.found) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }

    const c = switched.company;
    console.log(`[요금제변경] ${c.company_name} → ${billingType} (잔액: ${c.balance}원)`);

    res.json({
      message: `요금제 유형이 ${billingType === 'prepaid' ? '선불' : '후불'}로 변경되었습니다.`,
      company: { id: c.id, companyName: c.company_name, billingType: c.billing_type, balance: Number(c.balance) }
    });
  } catch (error) {
    // ★ 2026-10-04 선불 이용 기간 게이트(진행 중 · 이미 낸 기간 남음) = 업무 응답
    if (error instanceof PlanTermError) return res.status(error.status).json(error.body);
    console.error('요금제 유형 변경 실패:', error);
    res.status(500).json({ error: '요금제 유형 변경 실패' });
  }
});

// 수동 잔액 조정 (충전 또는 차감)
router.post('/companies/:id/balance-adjust', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { type, reason } = req.body;
  const adminId = (req as any).user?.userId;

  if (!type || !['charge', 'deduct'].includes(type)) {
    return res.status(400).json({ error: '올바른 유형을 선택해주세요. (charge 또는 deduct)' });
  }
  // ★ 2026-09-27 한줄로 V2 m012 — 금액은 숫자로 검사한다(금액 CT · 단가가 소수라 조정도 소수 둘째 자리까지).
  //   옛 코드는 문자열 금액을 그대로 써 balance_before가 문자열 연결이 됐다.
  const amount = parseWonAmount(req.body?.amount, { min: 0.01, max: 100_000_000, decimals: 2 });
  if (amount === null) {
    return res.status(400).json({ error: '금액은 0보다 크고 1억원 이하(소수 둘째 자리까지)여야 합니다.' });
  }
  if (!reason || typeof reason !== 'string' || reason.trim() === '') {
    return res.status(400).json({ error: '사유를 입력해주세요.' });
  }

  // ★ 2026-09-27 한줄로 V2 m012 — 잔액 변경과 원장 기록을 한 트랜잭션으로. 옛 코드는 두 문장이 따로 커밋돼
  //   원장 INSERT가 실패하면 원장 없는 잔액 변동이 남았다.
  let client: PoolClient | null = null;
  try {
    client = await pool.connect();   // 연결 획득 실패도 아래 catch가 500으로 답한다(PAY Codex 1R)
    const txType = type === 'charge' ? 'admin_charge' : 'admin_deduct';
    await client.query('BEGIN');

    if (type === 'deduct') {
      // 차감: 잔액 부족 체크 (atomic)
      const result = await client.query(
        'UPDATE companies SET balance = balance - $1, updated_at = NOW() WHERE id = $2 AND balance >= $1 RETURNING balance, company_name',
        [amount, id]
      );
      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        // 잡은 연결로 조회한다 — pool.query는 두 번째 연결을 기다린다(연결을 쥔 채 · PAY Codex 1R)
        const co = await client.query('SELECT balance, company_name FROM companies WHERE id = $1', [id]);
        if (co.rows.length === 0) return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
        return res.status(400).json({ error: `잔액이 부족합니다. 현재 잔액: ${Number(co.rows[0].balance).toLocaleString()}원` });
      }
      const after = Number(result.rows[0].balance);

      await client.query(
        `INSERT INTO balance_transactions (company_id, type, amount, balance_before, balance_after, description, admin_id, payment_method)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'admin')`,
        [id, txType, amount, Math.round((after + amount) * 100) / 100, after, reason.trim(), adminId]
      );
      await client.query('COMMIT');

      console.log(`[관리자차감] ${result.rows[0].company_name}: -${amount}원 → 잔액 ${after}원 (사유: ${reason})`);
      res.json({
        message: `${amount.toLocaleString()}원이 차감되었습니다.`,
        balance: after,
        transactionType: txType
      });
    } else {
      // 충전
      // ★ 2026-10-05 전송자격인증 2.3 — 명의 확인 대기 입금 신청이 있으면 수동 충전으로 채우지 않는다(소명 없이 충전되는 우회 · 9/18 실례).
      //   보류 건은 충전 관리 승인 대기에서 소명 확인 승인 또는 반려로만 닫는다(utils/deposit-approve.ts).
      if (await findPendingHeldDeposit(client, id)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: HELD_DEPOSIT_PENDING_MESSAGE, code: 'DEPOSIT_HOLD_PENDING' });
      }
      const result = await client.query(
        'UPDATE companies SET balance = balance + $1, updated_at = NOW() WHERE id = $2 RETURNING balance, company_name',
        [amount, id]
      );
      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
      }
      const after = Number(result.rows[0].balance);

      await client.query(
        `INSERT INTO balance_transactions (company_id, type, amount, balance_before, balance_after, description, admin_id, payment_method)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'admin')`,
        [id, txType, amount, Math.round((after - amount) * 100) / 100, after, reason.trim(), adminId]
      );
      await client.query('COMMIT');

      console.log(`[관리자충전] ${result.rows[0].company_name}: +${amount}원 → 잔액 ${after}원 (사유: ${reason})`);
      res.json({
        message: `${amount.toLocaleString()}원이 충전되었습니다.`,
        balance: after,
        transactionType: txType
      });
    }
  } catch (error) {
    if (client) { try { await client.query('ROLLBACK'); } catch { /* 이미 끝난 트랜잭션 */ } }
    // ★ 2026-10-05 보류 대기 판정이 ALTER 로 추가된 칸(deposit_requests.held_reason)을 읽는다 — 칸이 없으면 500 이 아니라 마이그레이션 대기(Codex 1R)
    if (isMissingSchemaError(error)) return res.status(503).json(migrationPendingBody('deposit_requests.held_reason ALTER'));
    console.error('잔액 조정 실패:', error);
    res.status(500).json({ error: '잔액 조정 실패' });
  } finally {
    client?.release();
  }
});

// 회사별 잔액 이력 조회 (슈퍼관리자용)
router.get('/companies/:id/balance-transactions', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { page, limit } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 20, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59)
  const offset = (page - 1) * limit;

  try {
    // 회사 잔액 정보
    const companyResult = await query(
      'SELECT company_name, billing_type, balance FROM companies WHERE id = $1',
      [id]
    );
    if (companyResult.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }

    // 총 건수
    const countResult = await query(
      'SELECT COUNT(*) FROM balance_transactions WHERE company_id = $1',
      [id]
    );
    const total = parseInt(countResult.rows[0].count);

    // 이력 조회
    const result = await query(
      `SELECT bt.id, bt.type, bt.amount, bt.balance_after, bt.description, bt.reference_type, bt.reference_id, bt.admin_id, bt.created_at,
              sa.name as admin_name
       FROM balance_transactions bt
       LEFT JOIN super_admins sa ON bt.admin_id = sa.id
       WHERE bt.company_id = $1
       ORDER BY bt.created_at DESC
       LIMIT $2 OFFSET $3`,
      [id, limit, offset]
    );

    const c = companyResult.rows[0];
    res.json({
      company: { companyName: c.company_name, billingType: c.billing_type, balance: Number(c.balance) },
      transactions: result.rows,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error('잔액 이력 조회 실패:', error);
    res.status(500).json({ error: '잔액 이력 조회 실패' });
  }
});

// ===== AI 크레딧 관리 API (종량제 Phase 4) =====

// 회사별 크레딧 현황 (잔여 + 이번달 사용량 + 최근 이력 5)
router.get('/companies/:id/credit', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const { getCreditState, getMonthlyUsage, getCreditTransactions } = await import('../utils/ai-credit');
    const [state, used, history] = await Promise.all([
      getCreditState(id),
      getMonthlyUsage(id),
      getCreditTransactions(id, 1, 5),
    ]);
    res.json({ ...state, monthlyUsed: used, recent: history.rows });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: ai_credit_transactions.reason 컬럼 ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('크레딧 현황 조회 실패:', err);
    res.status(500).json({ error: '크레딧 현황 조회 실패' });
  }
});

// 수동 크레딧 지급/조정 (grant | admin_deduct)
router.post('/companies/:id/credit-adjust', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { type, amount, reason, idempotencyKey } = req.body;
  const adminId = (req as any).user?.userId;
  if (!type || !['grant', 'admin_deduct'].includes(type)) {
    return res.status(400).json({ error: '올바른 유형을 선택해주세요. (grant 또는 admin_deduct)' });
  }
  const amt = Number(amount);
  if (!amt || amt <= 0) return res.status(400).json({ error: '크레딧은 1 이상이어야 합니다.' });
  if (!reason || String(reason).trim() === '') return res.status(400).json({ error: '사유를 입력해주세요.' });
  try {
    const { adjustCredit } = await import('../utils/ai-credit');
    const r = await adjustCredit({ companyId: id, amount: Math.floor(amt), type, reason: String(reason).trim(), adminId, idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey.slice(0, 100) : undefined });
    console.log(`[관리자크레딧] ${id} ${type} ${amt} → 구매분 ${r.purchasedAfter}`);
    res.json({
      message: type === 'grant' ? `${amt.toLocaleString()} 크레딧을 지급했습니다.` : `${amt.toLocaleString()} 크레딧을 차감했습니다.`,
      purchasedAfter: r.purchasedAfter,
    });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: ai_credit_transactions.reason 컬럼 ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    if (msg.includes('이미 처리')) return res.status(409).json({ error: msg, code: 'DUPLICATE_ADJUST' });
    if (msg.includes('부족') || msg.includes('찾을 수 없')) return res.status(400).json({ error: msg });
    console.error('크레딧 조정 실패:', err);
    res.status(500).json({ error: '크레딧 조정 실패' });
  }
});

// 회사별 크레딧 이력 (페이지네이션)
router.get('/companies/:id/credit-transactions', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });
  try {
    const { getCreditTransactions } = await import('../utils/ai-credit');
    const r = await getCreditTransactions(id, page, 20);
    res.json({ transactions: r.rows, total: r.total, page, totalPages: Math.ceil(r.total / 20) });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('크레딧 이력 조회 실패:', err);
    res.status(500).json({ error: '크레딧 이력 조회 실패' });
  }
});

// 후불 추가 사용 한도 설정 (postpaid_overage_limit)
router.put('/companies/:id/postpaid-overage-limit', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const limit = Number(req.body?.overageLimit);
  if (!Number.isFinite(limit) || limit < 0) {
    return res.status(400).json({ error: '한도는 0 이상 정수여야 합니다.' });
  }
  try {
    const saved = await setPostpaidOverageLimit(id, limit);   // 크레딧 CT(★ 2026-11-01 §16-1 F11)
    if (!saved) return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    console.log(`[후불한도] ${saved.companyName}: ${saved.overageLimit} 크레딧`);
    res.json({ message: '후불 한도가 저장되었습니다.', overageLimit: saved.overageLimit });
  } catch (err: any) {
    console.error('후불 한도 설정 실패:', err);
    res.status(500).json({ error: '후불 한도 설정 실패' });
  }
});

// ===== AI 크레딧 충전 요청 관리 (후불 — 슈퍼관리자 승인) =====

// 크레딧 충전 요청 목록 (status 필터)
router.get('/credit-requests', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });
    const status = (req.query.status as string) || undefined;
    const { getRechargeRequests } = await import('../utils/ai-credit-recharge');
    const r = await getRechargeRequests({ status, page, pageSize: 20 });
    res.json({ requests: r.rows, total: r.total, page, totalPages: Math.ceil(r.total / 20) });
  } catch (err: any) {
    if ((err?.message || '').includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: ai_credit_requests 테이블 생성 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('충전 요청 목록 실패:', err);
    res.status(500).json({ error: '충전 요청 목록 실패' });
  }
});

// 크레딧 충전 요청 승인 (구매분 지급 + 월말 청구 대상)
router.put('/credit-requests/:id/approve', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const adminId = (req as any).user?.userId;
  try {
    const { approveRechargeRequest } = await import('../utils/ai-credit-recharge');
    const r = await approveRechargeRequest({ requestId: id, adminId, adminNote: req.body?.adminNote });
    res.json({ message: `${r.credits.toLocaleString()} 크레딧을 지급했습니다. (월말 청구 대상)`, ...r });
  } catch (err: any) {
    if (err?.name === 'RechargeError') return res.status(400).json({ error: err.message, code: err.code });
    console.error('충전 요청 승인 실패:', err);
    res.status(500).json({ error: '충전 요청 승인 실패' });
  }
});

// 크레딧 충전 요청 거절
router.put('/credit-requests/:id/reject', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const adminId = (req as any).user?.userId;
  const adminNote = (req.body?.adminNote || '').trim();
  if (!adminNote) return res.status(400).json({ error: '거절 사유를 입력해주세요.' });
  try {
    const { rejectRechargeRequest } = await import('../utils/ai-credit-recharge');
    await rejectRechargeRequest({ requestId: id, adminId, adminNote });
    res.json({ message: '충전 요청을 거절했습니다.' });
  } catch (err: any) {
    if (err?.name === 'RechargeError') return res.status(400).json({ error: err.message, code: err.code });
    console.error('충전 요청 거절 실패:', err);
    res.status(500).json({ error: '충전 요청 거절 실패' });
  }
});

// GET /credit-transactions-all — 전체 회사 AI 크레딧 사용 이력 (슈퍼관리자 · 찾기(company = 회사 이름 · 사용자 이름 · 아이디 · 회사 ID)/타입 필터 + 페이지네이션)
router.get('/credit-transactions-all', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });
    const search = req.query.company ? String(req.query.company) : undefined;
    const type = req.query.type ? String(req.query.type) : undefined;
    const { getAllCreditTransactions } = await import('../utils/ai-credit');
    const r = await getAllCreditTransactions({ search, type, page, pageSize: 30 });
    res.json({ transactions: r.rows, total: r.total, page, totalPages: Math.max(1, Math.ceil(r.total / 30)) });
  } catch (err: any) {
    console.error('전체 크레딧 사용 이력 조회 실패:', err);
    res.status(500).json({ error: '크레딧 사용 이력 조회 실패' });
  }
});

// GET /credit-risk-companies — 크레딧 위험 회사 (소진 임박·0·마이너스·상한 근접). 해지방어·업셀 레이더 (크레딧 모델 v2 2026-06-30).
//   ★ 2026-11-01 판정 · 값 = 크레딧 CT(§16-1 F12 · F17 · 표시와 같은 투영 · 여정 담당자 안내와 같은 「월 기본 20% 밑」).
router.get('/credit-risk-companies', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const companies = await listLowCreditCompanies(200);
    res.json({ companies });
  } catch (err: any) {
    console.error('크레딧 위험 회사 조회 실패:', err);
    res.status(500).json({ error: '크레딧 위험 회사 조회 실패' });
  }
});

// POST /predictive/run-now — 예측 일괄 분석·차감 수동 실행 (9시 대기 없이 검증·복구·시연).
//   대상 = 요금제 가입 회사(FREE 제외·구독 만료/정지 제외) + 고객 보유. predictive-worker와 동일 eligibility.
//   멱등키(회사+날짜) 유지 → 같은 날 재실행해도 중복 차감 0. 이미 진행 중이면 ran:false.
router.post('/predictive/run-now', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const result = await runPredictiveBatchNow();
    res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('예측 수동 실행 실패:', err?.message);
    res.status(500).json({ success: false, error: '예측 수동 실행 실패' });
  }
});

// ===== 충전 요청 관리 API =====

// 충전 요청 목록 조회 (필터 + 페이지네이션)
router.get('/deposit-requests', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { page, limit } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 10, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59)
    const offset = (page - 1) * limit;
    const status = req.query.status as string; // pending, confirmed, rejected
    const paymentMethod = req.query.paymentMethod as string; // deposit, card, virtual_account

    let where = 'WHERE 1=1';
    const params: any[] = [];
    let paramIdx = 1;

    if (status && status !== 'all') {
      where += ` AND dr.status = $${paramIdx++}`;
      params.push(status);
    }
    if (paymentMethod && paymentMethod !== 'all') {
      where += ` AND COALESCE(dr.payment_method, 'deposit') = $${paramIdx++}`;
      params.push(paymentMethod);
    }

    const countResult = await query(
      `SELECT COUNT(*) FROM deposit_requests dr ${where}`,
      params
    );
    const total = parseInt(countResult.rows[0].count);

    const result = await query(
      `SELECT dr.id, dr.company_id, dr.amount, dr.depositor_name, dr.status,
              COALESCE(dr.payment_method, 'deposit') as payment_method,
              dr.admin_note, dr.confirmed_by, dr.confirmed_at, dr.created_at,
              dr.held_reason, dr.held_at, dr.explanation_note,
              c.company_name, c.billing_type, c.balance,
              sa.name as confirmed_by_name
       FROM deposit_requests dr
       JOIN companies c ON dr.company_id = c.id
       LEFT JOIN super_admins sa ON dr.confirmed_by = sa.id
       ${where}
       ORDER BY CASE WHEN dr.status = 'pending' THEN 0 ELSE 1 END, dr.created_at DESC
       LIMIT $${paramIdx++} OFFSET $${paramIdx}`,
      [...params, limit, offset]
    );

    res.json({
      requests: result.rows,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error) {
    console.error('충전 요청 목록 조회 실패:', error);
    res.status(500).json({ error: '충전 요청 목록 조회 실패' });
  }
});

// 충전 요청 승인 (잔액 자동 충전)
router.put('/deposit-requests/:id/approve', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const adminId = (req as any).user?.userId;
  const { adminNote } = req.body;

  // ★2026-08-28(3) 승인 효과는 CT 한 벌(utils/deposit-approve.ts)로 이동 — 링크 승인(무로그인)과
  //   이 화면 입구가 같은 트랜잭션(FOR UPDATE·잔액·원장·confirmed)을 지난다. 본문은 원본 복사 이동.
  const outcome = await approveDepositRequestTx({
    depositRequestId: id,
    adminId: adminId || null,
    adminNote: adminNote || null,
    resolveHold: req.body?.resolveHold === true,
    confirmBasis: req.body?.confirmBasis,
    via: 'admin',
  });
  if (!outcome.ok) {
    return res.status(outcome.status).json({
      error: outcome.error,
      ...(outcome.code ? { code: outcome.code } : {}),
      ...(outcome.heldReason !== undefined ? { heldReason: outcome.heldReason } : {}),
      ...(outcome.explanationNote !== undefined ? { explanationNote: outcome.explanationNote } : {}),
    });
  }
  const { newBalance, depositReq } = outcome;

  try {

    // ★ 2026-08-19 전송자격인증 2.3 — 명의 확인 건의 **처리 결과를 계정별로** 남긴다(기준 요구 문구 그대로)
    if (depositReq.held_reason) {
      await recordAuditLog({
        actorUserId: adminId,
        action: 'deposit_hold_resolved',
        targetType: 'deposit_request',
        targetId: id,
        details: {
          companyId: depositReq.company_id,
          depositorName: depositReq.depositor_name,
          heldReason: depositReq.held_reason,
          explanationNote: depositReq.explanation_note || null,
          resolution: 'approved',
          adminNote: adminNote || null,
          confirmBasis: outcome.confirmBasis,
        },
        req,
      });
    }

    console.log(`[입금승인] ${depositReq.company_name}: +${Number(depositReq.amount).toLocaleString()}원 → 잔액 ${newBalance.toLocaleString()}원 (입금자: ${depositReq.depositor_name})`);

    res.json({
      message: `${Number(depositReq.amount).toLocaleString()}원이 충전되었습니다.`,
      balance: newBalance,
    });
  } catch (error: any) {
    const msg = String(error?.message || '');
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: deposit_requests ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('충전 요청 승인 실패:', error);
    res.status(500).json({ error: '충전 요청 승인 실패' });
  }
});

// 충전 요청 거절
router.put('/deposit-requests/:id/reject', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const adminId = (req as any).user?.userId;
  const { adminNote } = req.body;

  try {
    const reqResult = await query(
      'SELECT status, amount, depositor_name, company_id, held_reason, explanation_note FROM deposit_requests WHERE id = $1',
      [id]
    );

    if (reqResult.rows.length === 0) {
      return res.status(404).json({ error: '충전 요청을 찾을 수 없습니다.' });
    }

    if (reqResult.rows[0].status !== 'pending') {
      return res.status(400).json({ error: '이미 처리된 요청입니다.' });
    }

    // ★2026-08-28(3) Codex 1R high 수용 — 위 SELECT와 이 UPDATE 사이에 링크 승인이 커밋되면
    //   잔액은 올라갔는데 상태가 rejected로 덮이는 회계 불일치가 된다. status='pending' CAS로 닫는다.
    const rejected = await query(
      `UPDATE deposit_requests SET status = 'rejected', confirmed_by = $1, confirmed_at = NOW(), admin_note = $2
        WHERE id = $3 AND status = 'pending'`,
      [adminId, adminNote || '거절', id]
    );
    if ((rejected.rowCount ?? 0) === 0) {
      return res.status(400).json({ error: '이미 처리된 요청입니다.' });
    }

    // ★ 2026-08-19 전송자격인증 2.3 — 반려도 "처리 결과"다. 명의 확인 건이면 계정별로 남긴다
    if (reqResult.rows[0].held_reason) {
      await recordAuditLog({
        actorUserId: adminId,
        action: 'deposit_hold_resolved',
        targetType: 'deposit_request',
        targetId: id,
        details: {
          companyId: reqResult.rows[0].company_id,
          depositorName: reqResult.rows[0].depositor_name,
          heldReason: reqResult.rows[0].held_reason,
          explanationNote: reqResult.rows[0].explanation_note || null,
          resolution: 'rejected',
          adminNote: adminNote || null,
        },
        req,
      });
    }

    console.log(`[입금거절] 요청 ${id}: ${Number(reqResult.rows[0].amount).toLocaleString()}원 (입금자: ${reqResult.rows[0].depositor_name})`);

    res.json({ message: '충전 요청이 거절되었습니다.' });
  } catch (error: any) {
    const msg = String(error?.message || '');
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: deposit_requests ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('충전 요청 거절 실패:', error);
    res.status(500).json({ error: '충전 요청 거절 실패' });
  }
});

// 전체 선불 고객사 잔액 현황
router.get('/balance-overview', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const result = await query(`
      SELECT c.id, c.company_name, c.billing_type, c.balance,
        c.cost_per_sms, c.cost_per_lms,
        (SELECT COUNT(*) FROM balance_transactions WHERE company_id = c.id AND created_at >= NOW() - INTERVAL '30 days') as recent_tx_count,
        (SELECT SUM(amount) FROM balance_transactions WHERE company_id = c.id AND type = 'deduct' AND created_at >= NOW() - INTERVAL '30 days'
           AND reference_type IS DISTINCT FROM 'plan_term') as monthly_usage  -- ★ 2026-10-04 요금제 이용료 제외(발송 사용량)
      FROM companies c
      WHERE c.billing_type = 'prepaid' AND c.status = 'active'
      ORDER BY c.balance ASC
    `);

    res.json({ companies: result.rows });
  } catch (error) {
    console.error('잔액 현황 조회 실패:', error);
    res.status(500).json({ error: '잔액 현황 조회 실패' });
  }
});

// ===== ★ 2026-07-24 §5-3 에이전트 충전 실행 (62 pay-ingest-db RSRM_FillAmtHist — 웹 balance와 별개 지갑) =====

// 충전 대상 목록 — usage_type agent/both 회사의 발송ID 전량 (하드코딩 없음, 등록 즉시 자동 편입)
router.get('/agent-charges/targets', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT c.id AS company_id, c.company_name, cai.agent_send_id, cai.billing_type
         FROM company_agent_ids cai
         JOIN companies c ON c.id = cai.company_id
        WHERE c.usage_type IN ('agent','both')
        ORDER BY c.company_name ASC, cai.agent_send_id ASC`
    );
    // ★ 2026-07-27 발급명(게이트웨이 RSRM_SalesMst.CustNm) 동반 — 회사명만 주면 한 회사의 발송ID 여럿이
    //   전부 같은 이름으로 보인다(런소프트 C0130·D0078·D0079). 이 목록이 충전 폼·이력 검색의 이름 소스다.
    const nameMap = await getAgentCustNameMap();
    res.json({
      targets: result.rows.map((r: any) => ({ ...r, cust_name: nameMap.get(String(r.agent_send_id)) || null })),
    });
  } catch (error: any) {
    console.error('에이전트 충전 대상 조회 실패:', error);
    if (handleDbMigrationError(error, res, 'company_agent_ids')) return;
    res.status(500).json({ error: '충전 대상 조회 실패' });
  }
});

/**
 * 발송ID별 현재 잔액 — 충전 폼 표시용. (★ 2026-08-11 접수: 서수란)
 *
 * "충전 시 발송ID를 고르면 그 계정의 현재 잔액을 보고 충전·차감할 수 있으면 좋겠다.
 *  엔진에 반영된 잔액을 볼 수 없어 080 사전 차감·환불 때마다 엔진을 따로 확인해야 한다."
 *
 * 소스는 계정 원장 `RSRM_SalesMst.RemAmt` 실값(저장 없음 — 6원칙 ③ 이중 진실 금지).
 * 폼에서 고른 ID만 그때그때 읽는다 — 잔액은 발송이 나가는 대로 깎이므로 화면 진입 시점 값을
 * 들고 있으면 차감 판단 근거로 낡는다.
 */
router.get('/agent-charges/balances', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const raw = String(req.query.ids || '');
    // 중복 제거 후 상한 — 폼 최대 50행과 같은 수. pickLedgerBalances는 받은 순서·건수를 그대로 돌려주므로
    // 중복을 넘기면 같은 ID가 여러 줄로 돌아온다.
    const ids = Array.from(new Set(raw.split(',').map((v) => v.trim()).filter(Boolean))).slice(0, 50);
    if (ids.length === 0) return res.json({ balances: [] });

    // ⛔ 못 읽은 것을 빈 배열로 내리지 않는다(★ 2026-08-11 Codex 1R-1) — 화면이 "잔액 없음"처럼 읽는다.
    if (!isPayStatsConfigured()) {
      return res.status(503).json({ error: '잔액을 불러오지 못했습니다.', code: 'PAY_LEDGER_UNAVAILABLE' });
    }
    const rows = await queryLedgerBalancesByIds(ids);
    return res.json({
      balances: rows.map((b) => ({
        agentSendId: b.agent_send_id,
        // null = 미확정. 0원으로 합성하면 있는 돈을 없다고 보여줘 불필요한 충전을 부른다(0727 C0130 전례).
        remAmt: b.rem_amt,
        unknownReason: b.unknown_reason,
      })),
    });
  } catch (error: any) {
    console.error('에이전트 잔액 조회 실패:', error);
    return res.status(503).json({ error: '잔액을 불러오지 못했습니다.', code: 'PAY_LEDGER_UNAVAILABLE' });
  }
});

// 충전 등록 (다건 일괄·음수 상계 지원) — ★Codex 7R 정정 반영판
//   멱등: idempotencyKey 필수 + PG agent_charge_requests UNIQUE 예약(재전송/더블클릭/응답 유실 재시도 = 재충전 0)
//   감사: 요청 원장에 requested_by·reason·총액 기록 (게이트웨이 잔액·반영 상태는 여전히 FillAmtHist 단일 진실 — 복제 아님)
//   선불 강제: billing_type='prepaid' + usage_type agent/both 발송ID만 충전 허용
//   성공 응답은 "등록(반영 대기)"일 뿐, 반영 완료 표시는 status의 applied=true만 근거
router.post('/agent-charges', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    // ★2026-08-28(3) 실행 코어는 utils/agent-charge-core.ts로 이동(원본 복사) — 링크 승인 입구와 한 벌.
    //   이 어댑터는 HTTP 매핑만 소유한다(응답 JSON 형태는 이동 전과 문자 동일).
    const outcome = await executeAgentChargeBatch({
      idempotencyKey: String((req.body as any)?.idempotencyKey || '').trim(),
      chargesInput: req.body,
      reason: String((req.body as any)?.reason || '').trim(),
      requestedBy: String((req as any).user?.userId || ''),
      orderIds: Array.isArray((req.body as any)?.orderIds) ? (req.body as any).orderIds : undefined,
    });
    if (outcome.kind === 'ok') {
      return res.status(201).json({ requestId: outcome.requestId, registered: outcome.registered });
    }
    if (outcome.kind === 'duplicated') {
      return res.status(200).json({
        duplicated: true, requestId: outcome.requestId, registered: outcome.registered, message: outcome.message,
      });
    }
    if (outcome.kind === 'uncertain') {
      return res.status(502).json({ uncertain: true, requestId: outcome.requestId, error: outcome.error });
    }
    if (outcome.kind === 'uncertain_pending') {
      return res.status(409).json({ code: outcome.code, error: outcome.error, uncertainRequests: outcome.uncertainRequests });
    }
    return res.status(outcome.status).json({ error: outcome.error });
    } catch (error: any) {
    console.error('에이전트 충전 등록 실패:', error);
    const msg = String(error?.message || '');
    if (msg === 'PAY_STATS_DB_NOT_CONFIGURED') {
      return res.status(503).json({ error: '게이트웨이 통계 DB(env paystats) 미설정. 충전 실행 불가' });
    }
    if (msg.toLowerCase().includes('command denied')) {
      return res.status(503).json({
        error: '충전용 쓰기 권한 없음: 운영자에게 pay-ingest-db 계정 GRANT INSERT(sales.RSRM_FillAmtHist) 실행 요청',
        code: 'DB_GRANT_PENDING',
      });
    }
    if (handleDbMigrationError(error, res, 'agent_charge_requests')) return;
    return res.status(500).json({ error: '충전 등록 실패' });
  }
});

// 반영 불확실 해소 — 슈퍼관리자가 이력 확인 후 확정 (★서버 전역 게이트의 유일한 해제 경로, Codex 10R-1a)
//   confirmed = 실반영 확인됨 → registered(일 한도 계속 집계) / not_applied = 미반영 확인됨 → not_applied(집계 제외)
router.post('/agent-charges/:requestId/resolve', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { requestId } = req.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
      return res.status(400).json({ error: 'requestId(uuid)가 필요합니다.' });
    }
    const outcome = String((req.body as any)?.outcome || '');
    if (!['confirmed', 'not_applied'].includes(outcome)) {
      return res.status(400).json({ error: "outcome은 'confirmed' 또는 'not_applied'만 허용됩니다." });
    }
    // 해소 사유(메모) 필수 — 감사 기록(Codex 11R·12R). 프론트도 항상 전송.
    const note = String((req.body as any)?.note || '').trim().slice(0, 200);
    if (!note) {
      return res.status(400).json({ error: '해소 사유(메모)를 입력하세요.' });
    }

    // 대상 행 로드 — 미확정(uncertain 또는 seqNo 없는 reserved) 중 "요청 후 3분 경과"만(Codex 15R).
    //   ★uncertain에도 reserved와 동일하게 3분 숙성 적용: 데드라인(60s)에 destroy해도 서버측 커밋이 graceful
    //   half-close로 나중에 완료될 수 있으므로, 3분 지나 트랜잭션이 확실히 확정된 뒤에만 게이트웨이 대조·해소한다.
    //   즉 정확성은 destroy의 즉시성이 아니라 "3분 유예 + findGatewayCharges 대조"가 보장한다.
    const rowRes = await query(
      `SELECT id, charges, created_at, status FROM agent_charge_requests
        WHERE id = $1
          AND created_at < now() - interval '3 minutes'
          AND (status = 'uncertain'
               OR (status = 'reserved' AND (charges->0->>'seqNo') IS NULL))`,
      [requestId]
    );
    if (rowRes.rows.length === 0) {
      return res.status(404).json({ error: '해소 대상(3분 경과 미확정) 상태의 요청이 아닙니다. 잠시 후 다시 시도하세요.' });
    }
    const rowCharges: any[] = Array.isArray(rowRes.rows[0].charges) ? rowRes.rows[0].charges : [];

    // ★ not_applied는 게이트웨이 실행 대조 후에만(Codex 11R-2): 요청 시각 ±10분 창에 (발송ID, 금액) 대응 행이
    //   실존하면 거부 — 실반영 충전을 미반영으로 지워 일 한도 회계를 왜곡하는 경로 차단. 대조 불가 = fail-closed 보류.
    if (outcome === 'not_applied') {
      let matches;
      try {
        matches = await findGatewayCharges(
          rowCharges.map((c) => ({ agentSendId: String(c?.agentSendId || '').trim(), amount: Number(c?.amount) })),
          new Date(rowRes.rows[0].created_at),
          10
        );
      } catch (probeErr) {
        console.error('[agent-charges] 게이트웨이 대조 불가(해소 보류):', probeErr);
        return res.status(503).json({ error: '게이트웨이 대조 불가. 미반영 확정을 보류합니다. 잠시 후 다시 시도하세요.' });
      }
      if (matches.length > 0) {
        return res.status(400).json({
          error: `게이트웨이에 대응 충전 행이 실존합니다(SeqNo ${matches.map((m) => m.seqNo).join(',')}). 미반영 처리 불가. "실반영 확인됨"으로 해소하세요.`,
        });
      }
    }

    const next = outcome === 'confirmed' ? 'registered' : 'not_applied';
    // ★ 2026-09-27 한줄로 V2 m013(Codex AGC 1R) — 발송 번호(SeqNo) 없는 실반영 확인은 대사 워커가 판정할 수 없어(그 대상에서 빠진다)
    //   여기서 주문을 완료로 넘긴다. 해소 전이와 **한 트랜잭션**이어야 한다 — 따로 커밋하면 그 사이 장애로 주문이 처리 중에 영영 남는다
    //   (재해소는 registered를 제외하고 워커도 번호 없는 요청을 제외한다). 번호가 있으면 종전대로 대사 워커가 넘긴다.
    const fulfillHere = next === 'registered' && !chargesHaveSeqNo(rowCharges);
    const resolveClient = await pool.connect();
    let r: any;
    try {
      await resolveClient.query('BEGIN');
      // 효과 검증: 해소 대상 상태였던 행만 전이 — RETURNING으로 실제 갱신 확정. 해소 주체·시각·메모 영속(Codex 11R)
      r = await resolveClient.query(
        `UPDATE agent_charge_requests
            SET status = $2, resolved_by = $3, resolved_at = now(), resolve_note = $4
          WHERE id = $1
            AND created_at < now() - interval '3 minutes'
            AND (status = 'uncertain'
                 OR (status = 'reserved' AND (charges->0->>'seqNo') IS NULL))
          RETURNING id`,
        [requestId, next, String((req as any).user?.userId || ''), note]
      );
      if (r.rows.length > 0 && fulfillHere) {
        const done = await resolveClient.query(
          `UPDATE agent_charge_orders
              SET status = 'fulfilled', resolved_at = NOW()
            WHERE charge_request_id = $1::uuid AND status = 'processing'`,
          [requestId]
        );
        if ((done.rowCount ?? 0) > 0) console.log(`[agent-charges] 실반영 확인 해소로 충전 요청 ${done.rowCount}건 완료 (req ${requestId})`);
      }
      await resolveClient.query('COMMIT');
    } catch (txErr) {
      try { await resolveClient.query('ROLLBACK'); } catch { /* 이미 끝난 트랜잭션 */ }
      throw txErr;
    } finally {
      resolveClient.release();
    }
    if (r.rows.length === 0) {
      return res.status(409).json({ error: '이미 다른 세션에서 해소된 요청입니다.' });
    }

    // ★2026-08-29 Codex 2R high — 이 요청에 걸린 **고객사 충전 요청(주문)도 함께 전이**한다.
    //   종전에는 실행 원장만 바꿔, "미반영 확인"으로 해소한 건의 주문이 processing에 남았다.
    //   processing은 접수함(pending 목록)에서 빠지고 중복 검사에서도 빠지므로, 실제로는 충전이 안 됐는데
    //   **아무도 그 건을 다시 처리할 수 없는** 상태가 된다.
    //   not_applied = 충전 0건 확정 → 주문을 pending으로 되돌려 다시 처리할 수 있게 한다.
    //   confirmed  = 실반영 확인 → 그대로 두고 대사 워커(agent-charge-reconciler)가 fulfilled로 넘긴다.
    if (next === 'not_applied') {
      try {
        const back = await query(
          `UPDATE agent_charge_orders
              SET status = 'pending', charge_request_id = NULL, resolved_by = NULL, resolved_at = NULL
            WHERE charge_request_id = $1::uuid AND status = 'processing'`,
          [requestId]
        );
        if ((back.rowCount ?? 0) > 0) {
          console.log(`[agent-charges] 미반영 해소로 충전 요청 ${back.rowCount}건을 접수 대기로 되돌림 (req ${requestId})`);
        }
      } catch (backErr) {
        // 해소 자체는 이미 확정됐다 — 실패를 삼키지 않고 경보로 남긴다(주문이 processing에 갇힌다)
        console.error('[agent-charges] 주문 되돌리기 실패(수동 확인 필요):', backErr);
        sendSystemAlert({
          companyId: null,
          dedupKey: `agent-charge-order-stuck:${requestId}`,
          title: '미반영으로 해소한 충전 요청이 처리 중 상태로 남았습니다.',
          details: ['충전은 실행되지 않았습니다.'],
          action: '충전 관리 접수함에서 해당 요청 상태를 확인해 주세요.',
          cooldownMs: 1000,
        }).catch(() => { /* 미설정·실패는 조용히 */ });
      }
    }

    console.log(`[agent-charges] 불확실 해소 ${requestId} → ${next} by ${(req as any).user?.userId || 'unknown'}${note ? ` — ${note}` : ''}`);
    return res.json({ resolved: true, status: next });
  } catch (error: any) {
    console.error('에이전트 충전 불확실 해소 실패:', error);
    if (handleDbMigrationError(error, res, 'agent_charge_requests')) return;
    return res.status(500).json({ error: '해소 처리 실패' });
  }
});

/**
 * ★ 2026-07-27 §5-4 — 이 실행에 연결된 고객사 충전 요청을 '완료'로 종결한다.
 * **전건 반영(applied=true)일 때만** 부른다 — 등록만으로 완료 표시하면 시스템이 거짓말한다(6원칙 ②).
 * 실패해도 조회 응답을 막지 않는다(다음 폴링이 다시 시도한다).
 */
async function settleLinkedChargeOrders(requestId: string, rows: Array<{ applied?: boolean }>): Promise<void> {
  if (rows.length === 0 || !rows.every((r) => !!r.applied)) return;
  try {
    const r = await query(
      `UPDATE agent_charge_orders
          SET status = 'fulfilled', resolved_at = NOW()
        WHERE charge_request_id = $1 AND status = 'processing'`,
      [requestId]
    );
    if ((r.rowCount ?? 0) > 0) {
      console.log(`[agent-charges] 충전 요청 ${r.rowCount}건 완료 처리 (req ${requestId})`);
    }
  } catch (err) {
    console.error('[agent-charges] 충전 요청 완료 처리 실패(조회는 계속 — 다음 폴링이 재시도):', err);
  }
}

// 반영 상태 폴링 — requestId 기준(우리가 발행한 요청의 SeqNo만 조회 — 임의 SeqNo 탐색 차단, Codex 7R).
// applied=true(RsApplyFlag='Y')만 성공 신호 (6원칙 ②)
router.get('/agent-charges/status', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const requestId = String(req.query.requestId || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
      return res.status(400).json({ error: 'requestId(uuid)가 필요합니다.' });
    }
    const reqRow = await query(`SELECT charges, status, created_at FROM agent_charge_requests WHERE id = $1`, [requestId]);
    if (reqRow.rows.length === 0) {
      return res.status(404).json({ error: '요청을 찾을 수 없습니다.' });
    }
    const charges: any[] = Array.isArray(reqRow.rows[0].charges) ? reqRow.rows[0].charges : [];
    let seqNos = charges.map((c) => Number(c?.seqNo)).filter((n) => Number.isInteger(n) && n > 0);

    // 확정 기록 유실 복구(Codex 9R-1b): 충전은 성공했는데 PG 확정 UPDATE만 실패한 요청(status='reserved'에 seqNo 없음)은
    // 클라이언트가 201 응답으로 보유한 seqNos를 수용해 조회하고, MySQL 실값으로 PG를 자가 복구한다.
    // ★수용 조건(Codex 10R-1b): MySQL 실행의 (발송ID, 금액) 다중집합이 예약 시 저장한 charges와 정확히 일치할 때만 —
    //   다른 충전의 SeqNo를 주입해 요청↔충전 원장 연결을 오염시키는 경로 차단. 복구 UPDATE는 rowCount 확인(레이스 패배 시 이긴 값 재조회).
    if (seqNos.length === 0 && String(reqRow.rows[0].status) === 'reserved') {
      const fallback = String(req.query.seqNos || '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0)
        .slice(0, 50);
      if (fallback.length > 0) {
        const mysqlRows = await getAgentChargeStatus(fallback);
        // 시간창 상관 + 다중집합 일치(Codex 11R-1b·12R): 요청 created_at −2분 ~ +10분 안 입력분만 후보.
        // filledAtMs = mysql2 Date 객체 epoch 정규화(String() 파싱 실버그 제거 — Codex 12R-3).
        const centerMs = new Date(reqRow.rows[0].created_at).getTime();
        const inWindow = matchHealWindow(
          charges.map((c) => ({ agentSendId: String(c?.agentSendId || '').trim(), amount: Number(c?.amount) })),
          mysqlRows, centerMs, 2, 10,
        );
        if (inWindow) {
          try {
            const heal = await query(
              `UPDATE agent_charge_requests SET charges = $2::jsonb, status = 'registered' WHERE id = $1 AND status = 'reserved'`,
              [requestId, JSON.stringify(inWindow.map((r) => ({ seqNo: r.seqNo, agentSendId: r.agentSendId, amount: r.amount, applied: r.applied })))]
            );
            if ((heal.rowCount ?? 0) > 0) {
              console.log(`[agent-charges] 확정 기록 자가 복구 (req ${requestId} · SeqNo ${inWindow.map((r) => r.seqNo).join(',')})`);
              await settleLinkedChargeOrders(requestId, inWindow);
              return res.json({ rows: inWindow });
            }
          } catch (healErr) {
            // 복구 쓰기 실패 — 검증 통과한 행 조회 결과는 그대로 응답(다음 폴링이 재시도)
            console.error('[agent-charges] 자가 복구 실패(조회는 계속):', healErr);
            return res.json({ rows: inWindow });
          }
          // 레이스 패배 — 이긴 쪽이 저장한 seqNos 재조회. 재조회 실패 = fail-closed 빈 rows(Codex 11R-1b)
          try {
            const re = await query(`SELECT charges FROM agent_charge_requests WHERE id = $1`, [requestId]);
            const reCharges: any[] = Array.isArray(re.rows[0]?.charges) ? re.rows[0].charges : [];
            seqNos = reCharges.map((c: any) => Number(c?.seqNo)).filter((n: number) => Number.isInteger(n) && n > 0);
          } catch {
            return res.json({ rows: [] });
          }
        }
        // 불일치 = 수용 거부(빈 rows 경로) — 임의 SeqNo 주입 차단
      }
    }

    if (seqNos.length === 0) {
      return res.json({ rows: [] });
    }
    const rows = await getAgentChargeStatus(seqNos);
    await settleLinkedChargeOrders(requestId, rows);
    return res.json({ rows });
  } catch (error: any) {
    console.error('에이전트 충전 상태 조회 실패:', error);
    if (handleDbMigrationError(error, res, 'agent_charge_requests')) return;
    return res.status(500).json({ error: '상태 조회 실패' });
  }
});

// 최근 충전 이력 (회사명은 PG 매핑으로 라벨링 — 매핑 없는 ID는 고아 표시)
router.get('/agent-charges', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    // ★ 2026-07-26 발송ID·기간 필터 + 페이징 — 이력이 길게 나열돼 읽기 어렵다는 운영 지적.
    const filter = {
      agentSendId: typeof req.query.agentSendId === 'string' ? req.query.agentSendId : undefined,
      startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
      endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
    };
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 10, maxLimit: 200 }).limit;
    const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });
    const [rows, total, latestFilledAt] = await Promise.all([
      listAgentCharges({ ...filter, limit, offset: (page - 1) * limit }),
      countAgentCharges(filter),
      latestAgentChargeAt(),
    ]);
    const ids = Array.from(new Set(rows.map((r) => r.agentSendId).filter(Boolean)));
    const nameMap = new Map<string, string>();
    if (ids.length > 0) {
      const named = await query(
        `SELECT cai.agent_send_id, c.company_name FROM company_agent_ids cai JOIN companies c ON c.id = cai.company_id WHERE cai.agent_send_id = ANY($1)`,
        [ids]
      );
      for (const r of named.rows as any[]) nameMap.set(String(r.agent_send_id), String(r.company_name || ''));
    }
    // ★ 2026-07-27 발급명 동반. 게이트웨이 원장 기준이라 **우리 매핑에 없는 고아 발송ID도 이름이 나온다**
    //   (C0119 = 준네트웍스_미1) — "매핑 없음"만 뜨던 행이 무엇인지 화면에서 바로 읽힌다.
    const custNameMap = await getAgentCustNameMap();
    return res.json({
      rows: rows.map((r: any) => ({
        ...r,
        companyName: nameMap.get(r.agentSendId) || null,
        custName: custNameMap.get(String(r.agentSendId)) || null,
      })),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      // ★ 2026-07-26 원장 유입이 멈췄는지 화면이 알 수 있게 함께 내린다(필터 무관 전체 최신).
      latestFilledAt,
    });
  } catch (error) {
    console.error('에이전트 충전 이력 조회 실패:', error);
    return res.status(500).json({ error: '이력 조회 실패' });
  }
});

// ===== ★ 2026-07-27 §5-4 — 고객사 충전 요청 처리 (슈퍼관리자) =====

// 요청 목록 — 기본 pending. 실행은 이 목록에서 [실행]을 눌러 §5-3 폼이 채워지는 방식이다.
router.get('/agent-charge-orders', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const status = String(req.query.status || 'pending').trim();
    const allowed = ['pending', 'processing', 'fulfilled', 'rejected', 'all'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: '조회할 수 없는 상태입니다.' });
    }
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 20, maxLimit: 200 }).limit;
    const page = parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true });

    const where = status === 'all' ? '' : 'WHERE o.status = $1';
    const params: any[] = status === 'all' ? [] : [status];

    const cnt = await query(`SELECT COUNT(*)::int AS n FROM agent_charge_orders o ${where}`, params);
    const total = Number(cnt.rows[0]?.n || 0);

    const rows = await query(
      `SELECT o.id, o.company_id, o.agent_send_id, o.amount, o.depositor_name, o.expected_at,
              o.memo, o.status, o.reject_reason, o.created_at, o.resolved_at, c.company_name
         FROM agent_charge_orders o
         JOIN companies c ON c.id = o.company_id
         ${where}
        ORDER BY o.created_at DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, (page - 1) * limit]
    );

    // ★ 2026-07-27 접수함도 같은 이름 규칙(발송ID / 발급명) — 직원이 폼에 담기 전에 어느 계정인지 읽어야 한다.
    const custNameMap = await getAgentCustNameMap();
    return res.json({
      rows: rows.rows.map((x: any) => ({
        id: String(x.id),
        companyId: String(x.company_id),
        companyName: x.company_name,
        agentSendId: String(x.agent_send_id),
        custName: custNameMap.get(String(x.agent_send_id)) || null,
        amount: Number(x.amount),
        depositorName: x.depositor_name,
        expectedAt: x.expected_at ? String(x.expected_at).slice(0, 10) : null,
        memo: x.memo,
        status: String(x.status),
        rejectReason: x.reject_reason,
        createdAt: x.created_at,
        resolvedAt: x.resolved_at,
      })),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error: any) {
    console.error('충전 요청 목록 조회 실패:', error);
    if (handleDbMigrationError(error, res, 'agent_charge_orders')) return;
    return res.status(500).json({ error: '충전 요청 목록 조회 실패' });
  }
});

// 요청 반려 — 사유 필수(고객사 화면에 그대로 표시된다). pending만 반려 가능.
router.post('/agent-charge-orders/:id/reject', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return res.status(400).json({ error: '요청 id(uuid)가 올바르지 않습니다.' });
    }
    const parsed = parseRejectReason(req.body);
    if ('error' in parsed) return res.status(400).json({ error: parsed.error });

    // status='pending' 가드 = 이미 실행된(processing) 건을 반려로 덮어 회계가 어긋나는 경로 차단
    const upd = await query(
      `UPDATE agent_charge_orders
          SET status = 'rejected', reject_reason = $2, resolved_by = $3, resolved_at = NOW()
        WHERE id = $1 AND status = 'pending'`,
      [id, parsed.reason, String((req as any).user?.userId || '') || null]
    );
    if ((upd.rowCount ?? 0) === 0) {
      return res.status(409).json({ error: '접수 대기 상태의 요청만 반려할 수 있습니다. (이미 처리됐거나 반려된 건)' });
    }
    console.log(`[agent-charge-orders] 반려 ${id} — ${parsed.reason}`);
    return res.json({ message: '반려 처리되었습니다.' });
  } catch (error: any) {
    console.error('충전 요청 반려 실패:', error);
    if (handleDbMigrationError(error, res, 'agent_charge_orders')) return;
    return res.status(500).json({ error: '반려 처리 실패' });
  }
});

// ===== 충전 관리 통합 API =====
/**
 * GET /api/admin/pending-badges — 요금/정산 대기 뱃지 카운트 (★ 2026-08-11 서수란 접수)
 *
 * 화면이 60초마다 부른다. **목록을 주지 않는다** — 충전 관리 목록 로더는 거래 이력 페이지까지
 * 함께 끌어오므로 뱃지 때문에 그 쿼리를 주기로 돌리면 안 된다.
 * 못 센 축은 `null`로 내려간다(0이 아니다 — 0은 "볼 일 없음"이라 뱃지가 조용히 사라진다).
 */
router.get('/pending-badges', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    return res.json(await getPendingBadgeCounts());
  } catch (error: any) {
    // CT가 축별로 이미 격리하므로 여기까지 오면 예상 밖이다 — 전 축 null로 내려 화면이 직전 값을 지킨다.
    console.error('대기 뱃지 카운트 실패:', error);
    return res.json({ planRequests: null, deposits: null, agentChargeOrders: null, credits: null, senderProfiles: null });
  }
});

router.get('/charge-management', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { page, limit } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 15, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59)
    const offset = (page - 1) * limit;
    const companyId = req.query.companyId as string;
    const type = req.query.type as string;
    const paymentMethod = req.query.paymentMethod as string;
    const startDate = req.query.startDate as string;
    const endDate = req.query.endDate as string;

    // 1. Pending deposit requests (항상 조회)
    // ★ 2026-09-19 (서수란 접수 cmu6llzi206otjnluyg2vxl29) 보류 컬럼 3개를 싣는다. 관리 화면 "한줄로 충전" 탭은
    //   이 목록으로 배지·사유·소명을 그리고 승인 때 resolveHold(= held_reason 유무)를 정한다. 빠져 있어서 보류 건 승인이
    //   "입금자명 확인이 필요한 요청"으로 계속 거절됐다. /deposit-requests 목록과 같은 컬럼(계약 = deposit-hold-list-columns.test.ts).
    const pendingResult = await query(
      `SELECT dr.id, dr.company_id, dr.amount, dr.depositor_name, dr.status,
              COALESCE(dr.payment_method, 'deposit') as payment_method,
              dr.held_reason, dr.held_at, dr.explanation_note,
              dr.created_at, c.company_name, c.balance
       FROM deposit_requests dr
       JOIN companies c ON dr.company_id = c.id
       WHERE dr.status = 'pending'
       ORDER BY dr.created_at DESC`
    );

    // 2. Balance transactions 필터
    let where = 'WHERE 1=1';
    const params: any[] = [];
    let paramIdx = 1;

    if (companyId && companyId !== 'all') {
      where += ` AND bt.company_id = $${paramIdx++}`;
      params.push(companyId);
    }
    if (type && type !== 'all') {
      if (type === 'charge') {
        where += ` AND bt.type IN ('admin_charge', 'charge', 'deposit_charge')`;
      } else if (type === 'deduct') {
        where += ` AND bt.type IN ('admin_deduct', 'deduct')`;
      } else if (type === 'refund') {
        where += ` AND bt.type = 'refund'`;
      }
    }
    if (paymentMethod && paymentMethod !== 'all') {
      where += ` AND COALESCE(bt.payment_method, 'system') = $${paramIdx++}`;
      params.push(paymentMethod);
    }
    if (startDate) {
      where += ` AND bt.created_at >= $${paramIdx++}::date`;
      params.push(startDate);
    }
    if (endDate) {
      where += ` AND bt.created_at < ($${paramIdx++}::date + INTERVAL '1 day')`;
      params.push(endDate);
    }

    const countResult = await query(
      `SELECT COUNT(*) FROM balance_transactions bt ${where}`,
      params
    );
    const total = parseInt(countResult.rows[0].count);

    const txResult = await query(
      `SELECT bt.id, bt.company_id, bt.type, bt.amount, bt.balance_after, bt.description,
              bt.reference_type, bt.reference_id, bt.admin_id,
              COALESCE(bt.payment_method, 'system') as payment_method,
              bt.created_at,
              c.company_name,
              sa.name as admin_name
       FROM balance_transactions bt
       JOIN companies c ON bt.company_id = c.id
       LEFT JOIN super_admins sa ON bt.admin_id = sa.id
       ${where}
       ORDER BY bt.created_at DESC
       LIMIT $${paramIdx++} OFFSET $${paramIdx}`,
      [...params, limit, offset]
    );

    res.json({
      pendingRequests: pendingResult.rows,
      transactions: txResult.rows,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (error: any) {
    // ★ DB ALTER 안전망(held_reason·held_at·explanation_note = 0819 ALTER 컬럼) — 500이 아니라 503으로 정확히 알린다
    const msg = String(error?.message || '');
    if (msg.includes('column') && msg.includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: deposit_requests ALTER 실행 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('충전 관리 조회 실패:', error);
    res.status(500).json({ error: '충전 관리 조회 실패' });
  }
});

// ===== 감사 로그 조회 API =====
// ★ 2026-06-11: 감사 로그 열람 권한 확인 — 메뉴 노출 게이팅용 (AUDIT_LOG_VIEWER_IDS, 기본 'ceo')
router.get('/audit-logs/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isAuditLogViewer(req.user?.userId) });
});

// ★ 2026-06-13: AI 학습 데이터(인비토AI) 열람 — ceo 전용 (AI_TRAINING_VIEWER_IDS, 기본 'ceo')
router.get('/ai-training/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isAiTrainingViewer(req.user?.userId) });
});

// ★ 2026-10-06: 기능 관심 업체 — ceo 전용 (FEATURE_INTEREST_VIEWER_IDS, 기본 'ceo'). 메뉴 노출 게이팅용
router.get('/feature-interest/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isFeatureInterestViewer(req.user?.userId) });
});

/**
 * ★ 2026-10-06 기능 관심 업체 (Harold 명시 · ceo 전용 · 읽기만) — 집계 소유 = utils/feature-interest.ts
 */
router.get('/feature-interest', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isFeatureInterestViewer(req.user?.userId))) {
      return res.status(403).json({ success: false, error: '기능 관심 업체 열람 권한이 없습니다.' });
    }
    const data = await loadFeatureInterest(parseFeatureInterestQuery(req.query));
    return res.json({ success: true, ...data });
  } catch (err: any) {
    console.error('[admin/feature-interest] 조회 실패:', err);
    return res.status(500).json({ success: false, error: '기능 관심 업체를 불러오지 못했습니다.' });
  }
});

// ★ 2026-10-07: 감시 기록 — ceo 전용 (WATCH_VIEWER_IDS, 기본 'ceo'). 메뉴 노출 게이팅용 · 소유 = utils/watch-alert.ts
router.get('/watch-log/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isWatchLogViewer(req.user?.userId) });
});

router.get('/watch-log', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isWatchLogViewer(req.user?.userId))) return res.status(403).json({ success: false, error: '감시 기록 열람 권한이 없습니다.' });
    const data = await loadWatchIps(parseQueryInt(req.query.page, { fallback: 1, min: 1, max: QUERY_PAGE_MAX, clamp: true }));
    return res.json({ success: true, ...data });
  } catch (err: any) {
    console.error('[admin/watch-log] 조회 실패:', err);
    return res.status(500).json({ success: false, error: '감시 기록을 불러오지 못했습니다.' });
  }
});

router.get('/watch-log/events', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isWatchLogViewer(req.user?.userId))) return res.status(403).json({ success: false, error: '감시 기록 열람 권한이 없습니다.' });
    // ★ 2026-11-18 C143 M5(R73) — 최근 상한까지 + 넘었는가(truncated)
    const { events, truncated } = await loadWatchIpEvents(String(req.query.loginId || ''), String(req.query.ip || ''));
    return res.json({ success: true, events, truncated });
  } catch (err: any) {
    console.error('[admin/watch-log/events] 조회 실패:', err);
    return res.status(500).json({ success: false, error: '감시 기록을 불러오지 못했습니다.' });
  }
});

// ★ 2026-10-07: 소개 방문 · 시연 요청 — ceo · suran (INTRO_LEADS_VIEWER_IDS, 기본 'ceo,suran'). 메뉴 노출 게이팅용
router.get('/intro-leads/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isIntroLeadsViewer(req.user?.userId) });
});

/** ★ 2026-10-07 소개 방문 · 시연 요청 (Harold 명시 · 읽기만 · 20건씩) — 집계 소유 = utils/intro-leads.ts */
router.get('/intro-leads', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isIntroLeadsViewer(req.user?.userId))) {
      return res.status(403).json({ success: false, error: '소개 방문 · 시연 요청 열람 권한이 없습니다.' });
    }
    const data = await loadIntroLeads(parseIntroLeadsQuery(req.query));
    return res.json({ success: true, ...data });
  } catch (err: any) {
    console.error('[admin/intro-leads] 조회 실패:', err);
    return res.status(500).json({ success: false, error: '소개 방문 · 시연 요청을 불러오지 못했습니다.' });
  }
});

// ★ 2026-11-18 C144 JBN 회원(신청 · 단톡방 닉네임 회원 확인 · 회사 연결) — 열람 · 조작 = 소개 방문과 같은 관문(ceo · suran · Harold 1118)
//   CT = utils/jbn.ts · 요금제를 실제로 바꾸는 일은 여기서 하지 않는다(회사 수정 경로 한 길 · 설계서 docs/2026-11-18-c144-jbn-special-price-design.md §1)
const jbnActor = (req: Request) => ({ userId: req.user?.userId || null, label: String(req.user?.loginId || '') });
const jbnDenied = (res: Response) => res.status(403).json({ success: false, error: 'JBN 회원 메뉴 권한이 없습니다.' });
const jbnFail = (err: any, res: Response, what: string) => {
  if (handleDbMigrationError(err, res, 'jbn_applications / plans.partner_code')) return;
  console.error(`[admin/jbn] ${what} 실패:`, err?.message);
  res.status(500).json({ success: false, error: `${what}에 실패했습니다.` });
};
const jbnSend = (res: Response, out: JbnWriteResult) =>
  out.ok ? res.json({ success: true, row: out.row }) : res.status(out.status).json({ success: false, code: out.code, error: out.error, row: out.row ?? null });

router.get('/jbn/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isIntroLeadsViewer(req.user?.userId) });
});

router.get('/jbn/overview', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  if (!(await isIntroLeadsViewer(req.user?.userId))) return jbnDenied(res);
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, ...(await loadJbnOverview(parseJbnOverviewQuery(req.query))) });
  } catch (err: any) {
    return jbnFail(err, res, 'JBN 회원 불러오기');
  }
});

// ★ 2026-11-19 C145 JBN 페이지 방문 기록(누가 · 어떤 IP · 얼마나 · 설계서 docs/2026-11-19-c145-public-session-visits-design.md §3-2 · 같은 문)
router.get('/jbn/visits', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  if (!(await isIntroLeadsViewer(req.user?.userId))) return jbnDenied(res);
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ success: true, ...(await loadPublicVisits('jbn', parseVisitDays(req.query?.days), loadJbnApplicationNames)) });
  } catch (err: any) {
    if (handleDbMigrationError(err, res, 'public_page_visits')) return;
    console.error('[admin/jbn] 방문 기록 불러오기 실패:', err?.message);
    return res.status(500).json({ success: false, error: '방문 기록을 불러오지 못했습니다.' });
  }
});

router.post('/jbn/applications/:id/status', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  if (!(await isIntroLeadsViewer(req.user?.userId))) return jbnDenied(res);
  try {
    return jbnSend(res, await changeJbnStatus(req.params.id, req.body, jbnActor(req), req));
  } catch (err: any) {
    return jbnFail(err, res, '회원 확인 저장');
  }
});

router.post('/jbn/applications/:id/link', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  if (!(await isIntroLeadsViewer(req.user?.userId))) return jbnDenied(res);
  try {
    return jbnSend(res, await linkJbnCompany(req.params.id, req.body, jbnActor(req), req));
  } catch (err: any) {
    return jbnFail(err, res, '회사 연결 저장');
  }
});

router.delete('/jbn/applications/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  if (!(await isIntroLeadsViewer(req.user?.userId))) return jbnDenied(res);
  try {
    const done = await deleteJbnApplication(req.params.id, jbnActor(req), req);
    return done ? res.json({ success: true }) : res.status(404).json({ success: false, code: 'NOT_FOUND', error: '신청을 찾을 수 없습니다.' });
  } catch (err: any) {
    return jbnFail(err, res, '신청 지우기');
  }
});

// ★ 2026-10-29: 공지 확인 현황 — ceo · suran (NOTICE_ACK_VIEWER_IDS, 기본 'ceo,suran') AND 등급표. 메뉴 노출 게이팅용
router.get('/customer-notice-ack/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isNoticeAckViewer(req.user?.userId) });
});

/** ★ 2026-10-29 공지 확인 현황 (Harold 명시 · 읽기만) — 집계 소유 = utils/customer-notice.ts */
router.get('/customer-notice-ack', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isNoticeAckViewer(req.user?.userId))) {
      return res.status(403).json({ success: false, error: '공지 확인 현황 열람 권한이 없습니다.' });
    }
    const data = await loadNoticeAck(typeof req.query.noticeId === 'string' ? req.query.noticeId : undefined);
    if (!data) return res.status(404).json({ success: false, error: '공지를 찾을 수 없습니다.' });
    return res.json({ success: true, ...data });
  } catch (err: any) {
    console.error('[admin/customer-notice-ack] 조회 실패:', err);
    return res.status(500).json({ success: false, error: '공지 확인 현황을 불러오지 못했습니다.' });
  }
});

/**
 * ★ 2026-10-27 자사몰 연동 감시 표 1단(자사몰 대비 설계 K10 · 읽기만 · 행 버튼 0) — 조회 소유 = utils/mall-integration-monitor.ts
 *   한 행 = 몰 하나 · 문제(K7 분류) · 마지막 수신 · 평소 간격 대비 · 토큰 만료 · 가져오기 · 모르는 주문 상태 글자. 첫 고객 동행 14일 동안 매일 본다.
 */
router.get('/mall-integrations/monitor', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    return res.json({ success: true, rows: await loadMallIntegrationMonitor() });
  } catch (err: any) {
    console.error('[admin/mall-integrations/monitor] 조회 실패:', err);
    return res.status(500).json({ success: false, error: '자사몰 연동 현황을 불러오지 못했습니다.' });
  }
});

// ★ 2026-10-07: 본인인증 현황 — ceo 전용 (IDENTITY_STATUS_VIEWER_IDS, 기본 'ceo'). 메뉴 노출 게이팅용
router.get('/identity-status/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isIdentityStatusViewer(req.user?.userId) });
});

/**
 * ★ 2026-10-07 본인인증 현황 (Harold 명시 · ceo 전용 · 읽기만 · 이름 · 번호 가림) — 조회 소유 = utils/identity-status.ts
 */
router.get('/identity-status', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isIdentityStatusViewer(req.user?.userId))) {
      return res.status(403).json({ success: false, error: '본인인증 현황 열람 권한이 없습니다.' });
    }
    const data = await loadIdentityStatus();
    return res.json({ success: true, ...data });
  } catch (err: any) {
    if (isIdentitySchemaMissing(err)) return res.status(503).json({ success: false, ...IDENTITY_MIGRATION_RESPONSE });
    console.error('[admin/identity-status] 조회 실패:', err);
    return res.status(500).json({ success: false, error: '본인인증 현황을 불러오지 못했습니다.' });
  }
});

// ★ 2026-09-26: 스팸 검사·맞춤법 사용 현황 — ceo 전용 (PRECHECK_USAGE_VIEWER_IDS, 기본 'ceo'). 메뉴 노출 게이팅용
router.get('/precheck-usage/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isPrecheckUsageViewer(req.user?.userId) });
});

/**
 * ★ 2026-09-26 스팸 검사·맞춤법 사용 현황 (Harold 명시 · ceo 전용 · 읽기만) — 집계 소유 = utils/precheck-usage.ts
 */
router.get('/precheck-usage', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isPrecheckUsageViewer(req.user?.userId))) {
      return res.status(403).json({ success: false, error: '사용 현황 열람 권한이 없습니다.' });
    }
    const data = await loadPrecheckUsage(parsePrecheckUsageQuery(req.query));
    return res.json({ success: true, ...data });
  } catch (err: any) {
    if (isMissingSchemaError(err)) return res.status(503).json(migrationPendingBody('spell_check_uses CREATE TABLE'));
    console.error('[admin/precheck-usage] 조회 실패:', err);
    return res.status(500).json({ success: false, error: '사용 현황을 불러오지 못했습니다.' });
  }
});

/**
 * ★ 2026-09-28 사용 기록 상세 (Harold 지시 · ceo 전용 · 읽기만) — 한 줄의 문안·결과. 조립 소유 = utils/precheck-usage.ts
 */
router.get('/precheck-usage/detail', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isPrecheckUsageViewer(req.user?.userId))) {
      return res.status(403).json({ success: false, error: '사용 현황 열람 권한이 없습니다.' });
    }
    const q = parsePrecheckDetailQuery(req.query);
    if (!q) return res.status(400).json({ success: false, error: '잘못된 요청입니다.' });
    const detail = await loadPrecheckDetail(q);
    if (!detail) return res.status(404).json({ success: false, error: '기록을 찾을 수 없습니다.' });
    return res.json({ success: true, detail });
  } catch (err: any) {
    if (isMissingSchemaError(err)) return res.status(503).json(migrationPendingBody('spell_check_uses ALTER (checked_text · issues)'));
    console.error('[admin/precheck-usage/detail] 조회 실패:', err);
    return res.status(500).json({ success: false, error: '상세를 불러오지 못했습니다.' });
  }
});

// ★ 2026-08-24: 도움말 질문 이력 열람 — ceo 전용 (HELP_QUESTION_VIEWER_IDS, 기본 'ceo'). 메뉴 노출 게이팅용
router.get('/help-questions/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isHelpQuestionViewer(req.user?.userId) });
});

/**
 * ★ 2026-08-24 도움말 질문 이력 (Harold 명시 · ceo 전용) — 어떤 업체가 무엇을 물었고 봇이 답했는가.
 *
 * 원천은 `help_questions` 하나다(봇이 답했든 못 했든 전 질문이 이 원장에 적힌다 — 미답 비율이
 * 카탈로그 2단계 정의의 유일한 실측 입력이라는 그 원장이다). 여기는 읽기만 한다.
 */
router.get('/help-questions', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isHelpQuestionViewer(req.user?.userId))) {
      return res.status(403).json({ error: '질문 이력 열람 권한이 없습니다.' });
    }
    const { answered = 'all', companyId, q } = req.query;
    const { page, limit, offset } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 25, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59) 주소 숫자 값 = CT

    let whereClause = 'WHERE 1=1';
    const params: any[] = [];
    let paramIndex = 1;

    // ★ 2026-08-24 기능 요청 구분 — "이용 요청 남기기" 버튼의 고정 문구는 질문이 아니다(레지스트리 소유 = help-answer.ts).
    //   "못 답함" 필터에서 빼야 미답 비율이 봇의 실제 실패만 센다.
    if (answered === 'yes') whereClause += ' AND h.answered = true';
    else if (answered === 'no') {
      whereClause += ` AND h.answered = false AND NOT (h.question = ANY($${paramIndex++}::text[]))`;
      params.push([...HELP_REQUEST_PHRASES]);
    } else if (answered === 'request') {
      whereClause += ` AND h.question = ANY($${paramIndex++}::text[])`;
      params.push([...HELP_REQUEST_PHRASES]);
    }
    if (companyId && companyId !== 'all') {
      whereClause += ` AND h.company_id = $${paramIndex++}::uuid`;
      params.push(String(companyId));
    }
    if (q && String(q).trim()) {
      whereClause += ` AND h.question ILIKE $${paramIndex++}`;
      params.push(`%${String(q).trim()}%`);
    }

    const countRes = await query(`SELECT COUNT(*) AS total FROM help_questions h ${whereClause}`, params);
    const listRes = await query(
      `SELECT h.id, h.company_id, h.path, h.question, h.matched_ids, h.answered, h.reason, h.created_at,
              c.company_name, u.name AS user_name, u.login_id AS user_login
         FROM help_questions h
         JOIN companies c ON c.id = h.company_id
         LEFT JOIN users u ON u.id = h.user_id
        ${whereClause}
        ORDER BY h.created_at DESC
        LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...params, limit, offset],
    );

    const total = Number(countRes.rows[0]?.total || 0);
    return res.json({
      success: true,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      page,
      // kind = 화면이 "기능 요청"과 "못 답함"을 다르게 그리는 근거. 판정은 서버 레지스트리 하나다.
      // reason_label(★0825) = 못 답함 사유의 한글 라벨 — 변환 소유는 helpReasonLabel CT 하나다
      questions: listRes.rows.map((r: any) => ({
        ...r,
        kind: helpQuestionKind(r.question),
        reason_label: r.answered ? null : helpReasonLabel(r.reason),
      })),
    });
  } catch (err: any) {
    // DDL 대기 창 — 500 대신 마이그레이션 안내(db_alter_safety_net). ⛔ 문자열 순서 판정 금지 — 분류는 CT 하나(Codex 적대 1R)
    const kind = classifyHelpDbError(err);
    if (kind === 'missing-relation') {
      return res.status(503).json({ success: false, code: 'DB_MIGRATION_PENDING', error: 'DB 마이그레이션 필요: help_questions 테이블을 먼저 생성해 주세요.' });
    }
    if (kind === 'missing-column') {
      return res.status(503).json({ success: false, code: 'DB_MIGRATION_PENDING', error: 'DB 마이그레이션 필요: help_questions ALTER 1건(reason) 실행 요청.' });
    }
    console.error('[admin/help-questions] 조회 실패:', err);
    return res.status(500).json({ success: false, error: '질문 이력을 불러오지 못했습니다.' });
  }
});

// ★ 2026-08-05: 총 정산표 열람 — ceo 전용 (SETTLEMENT_OVERVIEW_VIEWER_IDS, 기본 'ceo'). 메뉴 노출 게이팅용
router.get('/billing/overview/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isSettlementOverviewViewer(req.user?.userId) });
});

/**
 * ★ 2026-08-05 총 정산표 (Harold 명시) — 전 고객사의 총 청구금·수금완료·미납을 한 화면에.
 *
 * 원천은 `billings` 하나다(장 = 청구서 1건). 미납 = 수금완료가 아닌 장의 합이고,
 * **기본은 누적**이다 — 월로 끊으면 지난달 못 받은 돈이 화면에서 사라진다.
 * ★ 2026-08-20 기간 필터의 축 = **정산월 라벨**(billing_year·billing_month — 사람이 정하는 값, 기본 종료월).
 *   중간정산 장(예 7/16~8/15 "8월 정산")은 라벨 월로 통째 귀속된다 — 발송일 기준 안분이 아니다(제품 계약).
 *   장 단위 합산이라 어느 달로 귀속되든 누적 총액은 불변이다.
 * 삭제된 장은 행이 없어 자동으로 빠지고, 한 회사가 scope 분할로 여러 장이어도 장 단위 합이라 중복이 아니다.
 * 합계는 회사별 행을 더해 만든다 — 별도 집계 쿼리를 두면 표의 합과 상단 카드가 갈릴 수 있다.
 */
router.get('/billing/overview', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isSettlementOverviewViewer(req.user?.userId))) {
      return res.status(403).json({ error: '총 정산표 열람 권한이 없습니다.' });
    }
    // 기간 필터(선택) — YYYY-MM. 미지정이면 누적 전체.
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const cond: string[] = [];
    const params: any[] = [];
    if (/^\d{4}-\d{2}$/.test(from)) {
      params.push(`${from}-01`);
      cond.push(`make_date(b.billing_year, b.billing_month, 1) >= $${params.length}::date`);
    }
    if (/^\d{4}-\d{2}$/.test(to)) {
      params.push(`${to}-01`);
      cond.push(`make_date(b.billing_year, b.billing_month, 1) <= $${params.length}::date`);
    }
    const where = cond.length > 0 ? `WHERE ${cond.join(' AND ')}` : '';
    const r = await pool.query(
      `SELECT b.company_id,
              c.company_name,
              COUNT(*)::int                                                   AS sheet_count,
              COALESCE(SUM(b.total_amount), 0)                                AS total_amount,
              COALESCE(SUM(b.total_amount) FILTER (WHERE b.status = 'paid'), 0)   AS paid_amount,
              COALESCE(SUM(b.total_amount) FILTER (WHERE b.status <> 'paid'), 0)  AS unpaid_amount,
              COALESCE(SUM(b.subtotal), 0)                                    AS subtotal,
              COALESCE(SUM(b.vat), 0)                                         AS vat,
              MAX(b.billing_year * 100 + b.billing_month)::int                AS last_period,
              COUNT(*) FILTER (WHERE b.status <> 'paid')::int                 AS unpaid_sheets
         FROM billings b
         JOIN companies c ON c.id = b.company_id
        ${where}
        GROUP BY b.company_id, c.company_name
        ORDER BY unpaid_amount DESC, c.company_name`,
      params,
    );
    const rows = r.rows.map((x: any) => ({
      company_id: x.company_id,
      company_name: x.company_name,
      sheet_count: Number(x.sheet_count) || 0,
      unpaid_sheets: Number(x.unpaid_sheets) || 0,
      total_amount: Number(x.total_amount) || 0,
      paid_amount: Number(x.paid_amount) || 0,
      unpaid_amount: Number(x.unpaid_amount) || 0,
      subtotal: Number(x.subtotal) || 0,
      vat: Number(x.vat) || 0,
      last_period: x.last_period ? String(x.last_period) : null,
    }));
    // 상단 카드 = 아래 표의 합. 다른 쿼리로 따로 세면 둘이 갈린다.
    const sum = (k: 'total_amount' | 'paid_amount' | 'unpaid_amount') => rows.reduce((s, x) => s + x[k], 0);
    return res.json({
      success: true,
      range: { from: /^\d{4}-\d{2}$/.test(from) ? from : null, to: /^\d{4}-\d{2}$/.test(to) ? to : null },
      summary: {
        company_count: rows.length,
        sheet_count: rows.reduce((s, x) => s + x.sheet_count, 0),
        total_amount: sum('total_amount'),
        paid_amount: sum('paid_amount'),
        unpaid_amount: sum('unpaid_amount'),
        unpaid_company_count: rows.filter((x) => x.unpaid_amount > 0).length,
      },
      rows,
    });
  } catch (error: any) {
    console.error('총 정산표 조회 오류:', error?.message || error);
    return res.status(500).json({ error: error?.message || '총 정산표 조회 실패' });
  }
});

// ===== 베스트 문안(업종 큐레이션 시드) — 슈퍼관리자 공용(직원 큐레이션) =====
// ★ 2026-07-04 재설계(Harold 명시): 학습 페이지 채굴 모달 폐기 → 별도 메뉴.
//   직원 직접 입력 + AI 전수 채굴(best-copy-miner) 병행. ceo 게이트 없음(학습 overview만 ceo 전용 유지).
//   저장분(sentinel tenant)만 Track B(브랜드보이스 미등록) 생성 참고 원문으로 서빙.

const SEED_GATE_MESSAGES: Record<SeedGateFail, string> = {
  too_short: '저장할 수 없습니다. 연락처·주소 등 자동 제거 후 12자 이상이어야 합니다.',
  leak: '전화번호·URL·이메일 등 개인정보/식별 정보가 남아 있습니다. 제거 후 저장해주세요.',
  spam: '스팸 위험 표현이 많아 시드로 저장할 수 없습니다. 표현을 다듬어주세요.',
  duplicate: '동일한 문안이 이미 저장되어 있습니다.',
  not_found: '대상 문안을 찾을 수 없습니다.',
};

const SEED_CHANNELS = ['SMS', 'LMS', 'MMS', 'KAKAO'];

function parseSeedBody(body: any): { text: string; industryCode: string; messageType: string; isAd: boolean } | null {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  const industryCode = String(body?.industryCode || '').trim();
  const messageType = String(body?.messageType || '').trim().toUpperCase();
  if (!text || !isIndustryCode(industryCode) || !SEED_CHANNELS.includes(messageType)) return null;
  return { text, industryCode, messageType, isAd: body?.isAd === true };
}

router.get('/best-copy/list', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const industryCode = String(req.query.industryCode || '').trim() || undefined;
    const [seeds, counts, stats] = await Promise.all([
      listCuratedSeeds(industryCode),
      listCuratedSeedCounts(),
      getSeedUsageStats(), // 테이블 미생성 시 빈 맵(42P01 degrade)
    ]);
    // 업종 목록 SSOT = industry-codes.ts (프론트 하드코딩 금지)
    const industries = INDUSTRY_CODES.map((code) => ({ code, label: INDUSTRY_LABELS[code], count: counts[code] || 0 }));
    // ★ 2026-07-04 성과 환류: 카드 뱃지용 — 참고 횟수(정확) + 참고 후 7일 발송 성공률(근사)
    const seedsWithStats = seeds.map((s) => ({ ...s, usage: stats[s.id] || null }));
    // 업종 지정 시 공식 + 재창작 예시 동봉(관리자 패널)
    let formula = null; let styleExamples: any[] = [];
    if (industryCode) {
      formula = await getIndustryFormula(industryCode);
      styleExamples = await listStyleExamples(industryCode);
    }
    res.json({ success: true, seeds: seedsWithStats, industries, formula, styleExamples });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '조회 실패' });
  }
});

// ★ 2026-07-04 공식 증류 — 업종 시드 → 승리 공식 + 스타일 예시 재창작(유사도 가드). 직원 1클릭.
router.post('/best-copy/formula/refresh', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const industryCode = String(req.body?.industryCode || '').trim();
    if (!isIndustryCode(industryCode)) return res.status(400).json({ error: '업종을 선택해주세요.' });
    const r = await distillIndustryFormula(industryCode);
    if (!r.ok) {
      const msg = r.reason === 'insufficient_seeds'
        ? '시드가 3건 이상 필요합니다. 먼저 베스트 문안을 채워주세요.'
        : r.reason === 'table_missing'
          ? 'DB 마이그레이션 필요: 운영자에게 best_copy_assets 테이블 생성 요청이 필요합니다.'
          : 'AI 응답 해석에 실패했습니다. 다시 시도해주세요.';
      return res.status(r.reason === 'table_missing' ? 503 : 400).json({ error: msg, code: r.reason === 'table_missing' ? 'DB_MIGRATION_PENDING' : r.reason });
    }
    res.json({ success: true, formula: r.formula, exampleCount: r.exampleCount, discardedBySimilarity: r.discardedBySimilarity });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '공식 갱신 실패' });
  }
});

router.post('/best-copy/save', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const item = parseSeedBody(req.body);
    if (!item) return res.status(400).json({ error: '문안·업종·채널을 확인해주세요.' });
    const r = await saveCuratedSeedOne(item);
    if (!r.ok) return res.status(400).json({ error: SEED_GATE_MESSAGES[r.reason] });
    res.json({ success: true, text: r.text });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '저장 실패' });
  }
});

router.put('/best-copy/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const item = parseSeedBody(req.body);
    if (!item) return res.status(400).json({ error: '문안·업종·채널을 확인해주세요.' });
    const r = await updateCuratedSeed(String(req.params.id), item);
    if (!r.ok) return res.status(400).json({ error: SEED_GATE_MESSAGES[r.reason] });
    res.json({ success: true, text: r.text });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '수정 실패' });
  }
});

router.delete('/best-copy/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const ok = await deleteCuratedSeed(String(req.params.id));
    res.json({ success: ok });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '삭제 실패' });
  }
});

// AI 전수 채굴 — 업종 학습 코퍼스 전건 AI 판정(백그라운드 잡 + 진행률 폴링)
router.post('/best-copy/mine', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const industryCode = String(req.body?.industryCode || '').trim();
    if (!isIndustryCode(industryCode)) return res.status(400).json({ error: '업종을 선택해주세요.' });
    const r = startMiningJob(industryCode);
    res.json({ success: true, already: r.already === true });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '채굴 시작 실패' });
  }
});

router.get('/best-copy/mine/status', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const industryCode = String(req.query.industryCode || '').trim();
    if (!isIndustryCode(industryCode)) return res.status(400).json({ error: '업종을 선택해주세요.' });
    const job = getMiningJob(industryCode);
    if (!job) return res.json({ success: true, status: 'none' });
    res.json({
      success: true,
      status: job.status,
      totalMessages: job.totalMessages,
      totalBatches: job.totalBatches,
      processedBatches: job.processedBatches,
      failedBatches: job.failedBatches,
      candidates: job.status === 'done' ? job.candidates : [],
      error: job.error || null,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '상태 조회 실패' });
  }
});

router.post('/best-copy/mine/approve', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const industryCode = String(req.body?.industryCode || '').trim();
    if (!isIndustryCode(industryCode)) return res.status(400).json({ error: '업종을 선택해주세요.' });
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const items = rawItems
      .filter((it: any) => it && typeof it.text === 'string' && it.text.trim() && SEED_CHANNELS.includes(String(it.messageType || '').toUpperCase()))
      .map((it: any) => ({
        text: String(it.text),
        industryCode,
        messageType: String(it.messageType).toUpperCase(),
        isAd: it.isAd !== false, // 채굴 승인분 기본 = 마케팅(광고성)
      }));
    if (items.length === 0) return res.status(400).json({ error: '승인할 항목이 없습니다.' });
    const inserted = await insertCuratedSeeds(items);
    // ★ 2026-07-04: 승인 저장 직후 공식·예시 자동 갱신(fire-and-forget — 응답 지연 0)
    if (inserted > 0) void distillIndustryFormula(industryCode).catch(() => {});
    res.json({ success: true, inserted });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '저장 실패' });
  }
});

// ═══ ★ 2026-09-03 베스트 구성(참조 골격 학습층) — ceo 전용(BEST_LAYOUT_VIEWER_IDS 기본 ceo) · 신규 DDL 0 · 설계서 §7 ═══
//   베스트 문안(직원 공용)과 메뉴·경로·ENV를 나눈다(Harold 0903). 응답은 안전 문구만(err 원문은 console).
//   테이블 부재 = 503 DB_MIGRATION_PENDING(기존 best-copy 패턴).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 모든 /best-layout 하위 입구를 한 곳에서 덮는다(라우트별 덧대기 금지 · 0829). access는 게이트 앞에 둔다(허용 여부 자체는 누구나 물을 수 있다).
router.get('/best-layout/access', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  res.json({ allowed: await isBestLayoutViewer(req.user?.userId) });
});
router.use('/best-layout', authenticate, requireSuperAdmin, requireBestLayoutViewer);

/** 승격 후보 회사 — 지정 없으면 내부 전용 회사(OUTREACH_COMPANY_ID). 빈 값 = 400(추측 조회 금지). */
function resolveSkeletonCompanyId(raw: unknown): string | null {
  const v = String(raw || '').trim() || String(process.env.OUTREACH_COMPANY_ID || '').trim();
  return UUID_RE.test(v) ? v : null;
}

router.get('/best-layout/skeleton', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const channel = String(req.query.channel || '').trim().toUpperCase();
    const rows = await listStructureSkeletons();
    const filtered = isSkeletonChannel(channel) ? rows.filter((r) => r.channel === channel) : rows;
    res.json({
      success: true,
      general: SKELETON_INDUSTRY_GENERAL,
      industries: INDUSTRY_CODES.map((code) => ({ code, label: INDUSTRY_LABELS[code] })),
      skeletons: filtered.map((r) => ({
        id: r.id,
        industryCode: r.industryCode,
        channel: r.channel,
        content: r.content,
        stats: r.meta.stats,
        serving: r.meta.serving,
        chains: r.meta.chains.map((c) => ({
          seq: c.seq, authorType: c.author_type, authorTypeSource: c.author_type_source, src: c.src,
          refKind: c.ref?.kind || null, refId: c.ref?.id || null, promotedAt: c.ref?.promoted_at || null,
        })),
        createdAt: r.createdAt,
      })),
    });
  } catch (err: any) {
    console.error('[skeleton] 목록 실패:', err?.message);
    res.status(500).json({ error: '참조 골격 목록을 불러오지 못했습니다.' });
  }
});

router.get('/best-layout/skeleton/candidates', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const channel = String(req.query.channel || '').trim().toUpperCase();
    if (!isSkeletonChannel(channel)) return res.status(400).json({ error: '채널(DM·이메일)을 선택해주세요.' });
    const companyId = resolveSkeletonCompanyId(req.query.companyId);
    if (!companyId) return res.status(400).json({ error: '내부 전용 회사(OUTREACH_COMPANY_ID)가 설정되지 않았습니다.' });
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 50, maxLimit: 50 }).limit;
    const r = await listPromotionCandidates({ companyId, channel, limit });
    res.json({ success: true, company: r.company, candidates: r.candidates });
  } catch (err: any) {
    console.error('[skeleton] 후보 조회 실패:', err?.message);
    res.status(500).json({ error: '승격 후보를 불러오지 못했습니다.' });
  }
});

router.post('/best-layout/skeleton/promote', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const channel = String(req.body?.channel || '').trim().toUpperCase();
    if (!isSkeletonChannel(channel)) return res.status(400).json({ error: '채널(DM·이메일)을 선택해주세요.' });
    const industryCode = String(req.body?.industryCode || '').trim() || SKELETON_INDUSTRY_GENERAL;
    if (!isSkeletonIndustry(industryCode)) return res.status(400).json({ error: '업종을 선택해주세요.' });
    const companyId = resolveSkeletonCompanyId(req.body?.companyId);
    if (!companyId) return res.status(400).json({ error: '내부 전용 회사(OUTREACH_COMPANY_ID)가 설정되지 않았습니다.' });
    const rawItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 50) : [];
    const items = rawItems
      .filter((it: any) => it && UUID_RE.test(String(it.id || '')))
      .map((it: any) => ({
        id: String(it.id),
        authorTypeOverride: it.authorTypeOverride === 'media' || it.authorTypeOverride === 'catalog' ? it.authorTypeOverride : null,
      }));
    if (items.length === 0) return res.status(400).json({ error: '올릴 항목을 선택해주세요.' });
    const r = await promoteReferenceSkeleton({
      companyId, channel, industryCode, items,
      promotedBy: req.user?.userId ? String(req.user.userId) : null,
      nowIso: new Date().toISOString(),
    });
    if (!r.ok) {
      if (r.reason === 'table_missing') {
        return res.status(503).json({ error: 'DB 마이그레이션 필요: 운영자에게 best_copy_assets 테이블 생성 요청이 필요합니다.', code: 'DB_MIGRATION_PENDING' });
      }
      if (r.reason === 'nothing_to_promote') {
        return res.status(400).json({ error: '올릴 수 있는 항목이 없습니다.', skipped: r.skipped });
      }
      return res.status(500).json({ error: '참조 골격 저장에 실패했습니다. 다시 시도해주세요.', skipped: r.skipped });
    }
    res.json({ success: true, added: r.added, skippedDuplicate: r.skippedDuplicate, total: r.total, skipped: r.skipped, previews: r.previews });
  } catch (err: any) {
    console.error('[skeleton] 승격 실패:', err?.message);
    res.status(500).json({ error: '참조 골격 승격에 실패했습니다.' });
  }
});

// ═══ ★ 2026-09-05 실물 예시(AI 영업 학습) — /best-layout 하위(ceo 게이트 상속) · 회사 = 내부 전용 회사 고정(요청 값 무시) · 신규 DDL 0 ═══
//   목록 · 코드 해석(마스킹 미리보기 동봉) · 승격(서버가 게이트·위생 재검사) · 삭제. 성공 분기는 감사 로그.
/** 실물 예시 회사 = ENV OUTREACH_COMPANY_ID뿐(골격 후보와 달리 요청 companyId를 받지 않는다 · 다른 회사 실물을 읽지 않는 계약). */
function outreachExampleCompanyId(): string | null {
  const v = String(process.env.OUTREACH_COMPANY_ID || '').trim();
  return UUID_RE.test(v) ? v : null;
}
router.get('/best-layout/examples', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const rows = await listOutreachExamplesForAdmin();
    res.json({
      success: true,
      industries: INDUSTRY_CODES.map((code) => ({ code, label: INDUSTRY_LABELS[code] })),
      examples: rows.map((r) => ({
        id: r.id, channel: r.channel, industryCode: r.industryCode, content: r.content, createdAt: r.createdAt,
        source: { kind: r.meta?.source?.kind || null, title: r.meta?.source?.title || '', shortCode: r.meta?.source?.shortCode || null, createdBy: r.meta?.source?.createdBy || null },
        chars: Number(r.meta?.chars) || r.content.length, promotedAt: r.meta?.promotedAt || null,
      })),
    });
  } catch (err: any) {
    console.error('[examples] 목록 실패:', err?.message);
    res.status(500).json({ error: '실물 예시 목록을 불러오지 못했습니다.' });
  }
});

router.post('/best-layout/examples/resolve', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const companyId = outreachExampleCompanyId();
    if (!companyId) return res.status(400).json({ error: '내부 전용 회사(OUTREACH_COMPANY_ID)가 설정되지 않았습니다.' });
    const parsed = parseCodeList(String(req.body?.codes || ''));
    if (parsed.codes.length === 0) return res.status(400).json({ error: `단축코드를 붙여넣어 주세요(최대 ${OUTREACH_EXAMPLE_CODE_MAX}개).`, invalid: parsed.invalid });
    const r = await resolveOutreachExampleCodes({ companyId, codes: parsed.codes });
    res.json({ success: true, company: r.company, resolved: r.resolved, emails: r.emails, invalid: parsed.invalid });
  } catch (err: any) {
    console.error('[examples] 코드 해석 실패:', err?.message);
    res.status(500).json({ error: '단축코드를 확인하지 못했습니다.' });
  }
});

router.post('/best-layout/examples/promote', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const companyId = outreachExampleCompanyId();
    if (!companyId) return res.status(400).json({ error: '내부 전용 회사(OUTREACH_COMPANY_ID)가 설정되지 않았습니다.' });
    const rawItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, OUTREACH_EXAMPLE_CODE_MAX * 2) : [];
    const items = rawItems
      .filter((it: any) => it && (it.kind === 'dm' || it.kind === 'email') && UUID_RE.test(String(it.id || '')))
      .map((it: any) => ({
        kind: it.kind as 'dm' | 'email',
        id: String(it.id),
        industryCode: String(it.industryCode || '').trim().slice(0, 20),
        aliasesExtra: Array.isArray(it.aliasesExtra) ? it.aliasesExtra.map((a: unknown) => String(a).trim().slice(0, 40)).filter(Boolean).slice(0, 10) : null,
      }));
    if (items.length === 0) return res.status(400).json({ error: '올릴 항목을 선택해주세요.' });
    const r = await promoteOutreachExamples({ companyId, items, promotedBy: req.user?.userId ? String(req.user.userId) : null, nowIso: new Date().toISOString() });
    if (!r.ok) {
      if (r.reason === 'table_missing') {
        return res.status(503).json({ error: 'DB 마이그레이션 필요: 운영자에게 best_copy_assets 테이블 생성 요청이 필요합니다.', code: 'DB_MIGRATION_PENDING' });
      }
      return res.status(400).json({ error: '올릴 수 있는 항목이 없습니다.', skipped: r.skipped });
    }
    await recordAuditLog({ actorUserId: req.user?.userId, action: 'best_layout.example_promote', targetType: 'best_copy_assets', targetId: null, details: { added: r.added, skipped: r.skipped.length, rows: r.previews.map((p) => ({ id: p.rowId, kind: p.kind, title: p.title.slice(0, 40) })) }, req });
    res.json({ success: true, added: r.added, skipped: r.skipped, previews: r.previews });
  } catch (err: any) {
    console.error('[examples] 승격 실패:', err?.message);
    res.status(500).json({ error: '실물 예시 저장에 실패했습니다.' });
  }
});

router.delete('/best-layout/examples/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '');
    if (!UUID_RE.test(id)) return res.status(400).json({ error: '대상이 올바르지 않습니다.' });
    const r = await removeOutreachExample(id);
    if (!r.ok) {
      if (r.reason === 'not_found') return res.status(404).json({ error: '이미 없는 예시입니다.' });
      if (r.reason === 'table_missing') return res.status(503).json({ error: 'DB 마이그레이션 필요: 운영자에게 best_copy_assets 테이블 생성 요청이 필요합니다.', code: 'DB_MIGRATION_PENDING' });
      return res.status(500).json({ error: '실물 예시 삭제에 실패했습니다. 잠시 후 다시 시도해주세요.' });
    }
    await recordAuditLog({ actorUserId: req.user?.userId, action: 'best_layout.example_delete', targetType: 'best_copy_assets', targetId: id, req });
    res.json({ success: true });
  } catch (err: any) {
    console.error('[examples] 삭제 실패:', err?.message);
    res.status(500).json({ error: '실물 예시 삭제에 실패했습니다.' });
  }
});

router.post('/best-layout/skeleton/serving', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const channel = String(req.body?.channel || '').trim().toUpperCase();
    if (!isSkeletonChannel(channel)) return res.status(400).json({ error: '채널(DM·이메일)을 선택해주세요.' });
    const industryCode = String(req.body?.industryCode || '').trim() || SKELETON_INDUSTRY_GENERAL;
    if (!isSkeletonIndustry(industryCode)) return res.status(400).json({ error: '업종을 선택해주세요.' });
    const enabled = req.body?.enabled === true;
    const ok = await setStructureServing(industryCode, channel, enabled, req.user?.userId ? String(req.user.userId) : null, new Date().toISOString());
    if (!ok) return res.status(404).json({ error: '참조 골격이 아직 없습니다. 먼저 실물을 올려주세요.' });
    res.json({ success: true, enabled });
  } catch (err: any) {
    console.error('[skeleton] 서빙 변경 실패:', err?.message);
    res.status(500).json({ error: '서빙 설정을 바꾸지 못했습니다.' });
  }
});

router.get('/ai-training/overview', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    if (!(await isAiTrainingViewer(req.user?.userId))) {
      return res.status(403).json({ error: 'AI 학습 데이터 열람 권한이 없습니다.' });
    }

    // ★ 2026-09-28 한줄로 V2 R283 — 서로 독립인 집계 7개를 함께 기다린다(옛: 하나씩 순차 await).
    const [summaryR, channelR, sourceR, trendR, prefR, spamFilterR, spamSamplesR] = await Promise.all([
      query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(DISTINCT tenant_ref)::int AS companies,
        COUNT(*) FILTER (WHERE sent_count IS NOT NULL)::int AS metrics_filled,
        COUNT(*) FILTER (WHERE send_at > NOW() - INTERVAL '7 days')::int AS last_7d,
        COUNT(*) FILTER (WHERE send_at > NOW() - INTERVAL '30 days')::int AS last_30d,
        COUNT(*) FILTER (WHERE user_prompt IS NOT NULL AND user_prompt <> '')::int AS with_prompt,
        COUNT(*) FILTER (WHERE message_features IS NOT NULL)::int AS with_features
      FROM ai_training_logs
    `),
      query(
      `SELECT COALESCE(NULLIF(message_type, ''), '기타') AS k, COUNT(*)::int AS cnt
       FROM ai_training_logs GROUP BY 1 ORDER BY cnt DESC`,
      ),
      query(
      `SELECT COALESCE(NULLIF(final_source, ''), '기타') AS k, COUNT(*)::int AS cnt
       FROM ai_training_logs GROUP BY 1 ORDER BY cnt DESC`,
      ),
      query(
      `SELECT to_char((send_at AT TIME ZONE 'Asia/Seoul')::date, 'MM-DD') AS day, COUNT(*)::int AS cnt
       FROM ai_training_logs
       WHERE send_at > NOW() - INTERVAL '14 days' AND send_at <= NOW()
       GROUP BY (send_at AT TIME ZONE 'Asia/Seoul')::date
       ORDER BY (send_at AT TIME ZONE 'Asia/Seoul')::date`,
      ),
      query(
      `SELECT COUNT(*) FILTER (WHERE status IN ('approved','auto_executed'))::int AS accepted,
              COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected
       FROM operator_proposals`,
      ),
    // 스팸필터 테스트 — 통신사 판정 집계 (buildSpamFilterExample과 동일: test별 하나라도 blocked → block)
      query(
      `SELECT COUNT(*) FILTER (WHERE has_blocked)::int AS block,
              COUNT(*) FILTER (WHERE NOT has_blocked AND has_pass)::int AS pass
       FROM (
         SELECT t.id,
                bool_or(r.result = 'blocked') AS has_blocked,
                bool_or(r.result = 'pass') AS has_pass
         FROM spam_filter_tests t
         JOIN spam_filter_test_results r ON r.test_id = t.id
         WHERE COALESCE(NULLIF(t.message_content_lms, ''), NULLIF(t.message_content_sms, '')) IS NOT NULL
           AND ${spamCustomerTestSql('t')}
         GROUP BY t.id
       ) x`,
      ),
    // 차단된 문안 샘플 (어떤 문구가 스팸 처리됐는지 — 최근순 12건, 통신사 동봉)
      query(
      `SELECT msg, carriers FROM (
         SELECT COALESCE(NULLIF(t.message_content_lms,''), NULLIF(t.message_content_sms,'')) AS msg,
                array_agg(DISTINCT r.carrier) FILTER (WHERE r.result = 'blocked') AS carriers,
                MAX(t.created_at) AS last_at
         FROM spam_filter_tests t
         JOIN spam_filter_test_results r ON r.test_id = t.id
         WHERE COALESCE(NULLIF(t.message_content_lms,''), NULLIF(t.message_content_sms,'')) IS NOT NULL
           AND ${spamCustomerTestSql('t')}
         GROUP BY t.id, msg
         HAVING bool_or(r.result = 'blocked')
       ) x
       ORDER BY last_at DESC
       LIMIT 12`,
      ),

    ]);

    const s = summaryR.rows[0] || {};
    const pref = prefR.rows[0] || {};
    const sf = spamFilterR.rows[0] || {};
    const target = 100000; // SCALING.md Phase 2 데이터 축적 목표
    const total = Number(s.total) || 0;
    return res.json({
      success: true,
      summary: {
        total,
        companies: Number(s.companies) || 0,
        metricsFilled: Number(s.metrics_filled) || 0,
        last7d: Number(s.last_7d) || 0,
        last30d: Number(s.last_30d) || 0,
        target,
        progressPct: Math.round((total / target) * 1000) / 10,
      },
      channels: channelR.rows.map((r: any) => ({ key: r.k, count: Number(r.cnt) || 0 })),
      sources: sourceR.rows.map((r: any) => ({ key: r.k, count: Number(r.cnt) || 0 })),
      trend: trendR.rows.map((r: any) => ({ day: r.day, count: Number(r.cnt) || 0 })),
      preference: { accepted: Number(pref.accepted) || 0, rejected: Number(pref.rejected) || 0 },
      spamFilter: { block: Number(sf.block) || 0, pass: Number(sf.pass) || 0 },
      spamSamples: spamSamplesR.rows.map((r: any) => ({
        message: String(r.msg || '').slice(0, 140),
        carriers: Array.isArray(r.carriers) ? r.carriers.filter(Boolean) : [],
      })),
      datasets: {
        generation: Number(s.with_prompt) || 0,
        preference: (Number(pref.accepted) || 0) + (Number(pref.rejected) || 0),
        // 스팸 분류 = ai_training_logs(features 있는 발송) + 스팸필터 테스트(block/pass 판정 문안)
        spam: (Number(s.with_features) || 0) + (Number(sf.block) || 0) + (Number(sf.pass) || 0),
      },
    });
  } catch (err: any) {
    console.error('[AI Training overview] 오류:', err);
    return res.status(500).json({ success: false, error: err?.message || '조회 실패' });
  }
});

router.get('/audit-logs', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    // ★ 2026-06-11: 열람 제한 — AUDIT_LOG_VIEWER_IDS(기본 'ceo')에 포함된 계정만 (Harold 명시)
    if (!(await isAuditLogViewer(req.user?.userId))) {
      return res.status(403).json({ error: '감사 로그 열람 권한이 없습니다.' });
    }
    const { action, companyId, fromDate, toDate, userId } = req.query;
    const { page, limit, offset } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 25, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59) 주소 숫자 값 = CT

    let whereClause = 'WHERE 1=1';
    const params: any[] = [];
    let paramIndex = 1;

    // 액션 필터
    if (action && action !== 'all') {
      whereClause += ` AND al.action LIKE $${paramIndex++}`;
      params.push(`%${action}%`);
    }

    // 고객사 필터 (user의 company_id로)
    // ★ 2026-08-21 같은 $N을 uuid 컬럼 비교와 text(->>) 비교에 함께 쓰면 PG가 $N을 text로 추론한 뒤
    //   `u.company_id(uuid) = text`에서 42883 "operator does not exist: text = uuid"로 쿼리를 거부한다
    //   (실측: 고객사 필터만 걸면 500 → 화면은 "총 0건"으로 그렸다). 문맥마다 명시 cast — LESSONS_DB 2026-07-01 같은 뿌리.
    if (companyId && companyId !== 'all') {
      whereClause += ` AND (u.company_id = $${paramIndex}::uuid OR al.details->>'companyId' = $${paramIndex}::text)`;
      params.push(String(companyId));
      paramIndex++;
    }

    // 사용자 필터
    if (userId && userId !== 'all') {
      whereClause += ` AND al.user_id = $${paramIndex++}::uuid`;
      params.push(userId);
    }

    // 날짜 필터
    if (fromDate) {
      whereClause += ` AND al.created_at >= $${paramIndex++}::date`;
      params.push(String(fromDate));
    }
    if (toDate) {
      whereClause += ` AND al.created_at < ($${paramIndex++}::date + interval '1 day')`;
      params.push(String(toDate));
    }

    // 총 건수
    const countResult = await query(
      `SELECT COUNT(*) FROM audit_logs al LEFT JOIN users u ON al.user_id = u.id ${whereClause}`,
      params
    );
    const total = parseInt(countResult.rows[0].count);

    // 데이터 조회
    params.push(limit, offset);
    const result = await query(
      `SELECT 
        al.id, al.user_id, al.action, al.target_type, al.target_id,
        al.details, al.ip_address, al.user_agent, al.created_at,
        COALESCE(u.login_id, sa.login_id, '시스템') as login_id,
        COALESCE(u.name, sa.name, '시스템') as user_name,
        u.company_id,
        c.company_name
       FROM audit_logs al
       LEFT JOIN users u ON al.user_id = u.id
       LEFT JOIN super_admins sa ON al.user_id = sa.id
       LEFT JOIN companies c ON u.company_id = c.id
       ${whereClause}
       ORDER BY al.created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex}`,
      params
    );

    // 액션 유형 목록 (필터용)
    // ★ 2026-09-28 한줄로 V2 R070 — 조회마다 audit_logs 전체 DISTINCT 를 돌았다 → 캐시 CT(10분 · 필터 목록이라 늦게 반영돼도 된다)
    const actionsResult = await swrCache({
      key: 'admin:audit-log-actions',
      softTtlSec: 600,
      hardTtlSec: 3600,
      compute: async () => ({ rows: (await query(`SELECT DISTINCT action FROM audit_logs ORDER BY action`)).rows }),
    });

    res.json({
      logs: result.rows,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      actions: actionsResult.rows.map((r: any) => r.action),
    });
  } catch (error) {
    console.error('감사 로그 조회 실패:', error);
    res.status(500).json({ error: '감사 로그 조회 실패' });
  }
});

// ===== 발송 라인그룹 관리 API =====

// GET /api/admin/line-groups - 라인그룹 목록
// ★ 2026-07-17: 조회는 슈퍼관리자 공용 유지 — 고객사/사용자 편집 모달의 발송 라인 드롭다운이 이 API를 쓴다.
//   쓰기 권한(canManage)만 실어 보내 프론트가 관리 탭 노출을 판정한다(허용 목록 단일 소스 = 백엔드 ENV).
router.get('/line-groups', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const result = await query(`
      SELECT lg.*,
        (SELECT COUNT(*) FROM companies c WHERE c.line_group_id = lg.id) as company_count
      FROM sms_line_groups lg
      ORDER BY lg.sort_order, lg.created_at
    `);
    res.json({ lineGroups: result.rows, canManage: await isLineGroupAdmin(req.user?.userId) });
  } catch (error) {
    console.error('라인그룹 목록 조회 실패:', error);
    res.status(500).json({ error: '조회 실패' });
  }
});

// POST /api/admin/line-groups - 라인그룹 생성
router.post('/line-groups', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    // ★ 2026-07-17: 라인 설정 쓰기 = LINE_GROUP_ADMIN_USERS(기본 ceo,admin)만 (Harold 명시)
    if (!(await isLineGroupAdmin(req.user?.userId))) {
      return res.status(403).json({ error: '발송 라인 설정 권한이 없습니다.' });
    }
    const { groupName, groupType, smsTables, sortOrder } = req.body;
    if (!groupName || !groupType || !smsTables || smsTables.length === 0) {
      return res.status(400).json({ error: '필수 필드를 입력해주세요.' });
    }
    // ★ P0-Q1: SQL Injection 방지 — 테이블명 화이트리스트 검증
    try {
      validateSmsTables(smsTables);
    } catch (err) {
      return res.status(400).json({ error: `잘못된 테이블명: ${err instanceof Error ? err.message : String(err)}` });
    }
    // ★ 2026-07-17: 실존 검증 — 패턴만 맞는 오타 테이블이 라인에 들어가면 그 라인의 적재·집계·정산이 전부 SQL 에러
    const missingTables = await findMissingSmsTables(smsTables);
    if (missingTables.length > 0) {
      return res.status(400).json({ error: `MySQL smsdb에 없는 테이블입니다: ${missingTables.join(', ')}` });
    }
    const result = await query(`
      INSERT INTO sms_line_groups (group_name, group_type, sms_tables, sort_order)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `, [groupName, groupType, smsTables, sortOrder || 0]);

    invalidateLineGroupCache();
    // ★ 2026-06-11 감사 로그 — 라인그룹 생성 추적
    await recordAuditLog({
      actorUserId: req.user?.userId,
      action: 'line_group_create',
      targetType: 'line_group',
      targetId: result.rows[0].id,
      details: { group_name: groupName, group_type: groupType, sms_tables: smsTables, sort_order: sortOrder || 0 },
      req,
    });
    res.json({ lineGroup: result.rows[0], message: '라인그룹이 생성되었습니다.' });
  } catch (error) {
    console.error('라인그룹 생성 실패:', error);
    res.status(500).json({ error: '생성 실패' });
  }
});

// PUT /api/admin/line-groups/:id - 라인그룹 수정
router.put('/line-groups/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    // ★ 2026-07-17: 라인 설정 쓰기 = LINE_GROUP_ADMIN_USERS(기본 ceo,admin)만 (Harold 명시)
    if (!(await isLineGroupAdmin(req.user?.userId))) {
      return res.status(403).json({ error: '발송 라인 설정 권한이 없습니다.' });
    }
    const { id } = req.params;
    const { groupName, groupType, smsTables, sortOrder, isActive } = req.body;
    // ★ P0-Q1: SQL Injection 방지 — 테이블명 화이트리스트 검증
    if (smsTables) {
      try {
        validateSmsTables(smsTables);
      } catch (err) {
        return res.status(400).json({ error: `잘못된 테이블명: ${err instanceof Error ? err.message : String(err)}` });
      }
      // ★ 2026-07-17: 실존 검증 — 패턴만 맞는 오타 테이블이 라인에 들어가면 그 라인의 적재·집계·정산이 전부 SQL 에러
      const missingTables = await findMissingSmsTables(smsTables);
      if (missingTables.length > 0) {
        return res.status(400).json({ error: `MySQL smsdb에 없는 테이블입니다: ${missingTables.join(', ')}` });
      }
    }
    // ★ 2026-06-11: 변경 전 값 조회 — 감사 로그 before 기록
    const lgBeforeRes = await query('SELECT group_name, group_type, sms_tables, sort_order, is_active FROM sms_line_groups WHERE id = $1', [id]);

    const result = await query(`
      UPDATE sms_line_groups
      SET group_name = COALESCE($1, group_name),
          group_type = COALESCE($2, group_type),
          sms_tables = COALESCE($3, sms_tables),
          sort_order = COALESCE($4, sort_order),
          is_active = COALESCE($5, is_active),
          updated_at = NOW()
      WHERE id = $6
      RETURNING *
    `, [groupName || null, groupType || null, smsTables || null, sortOrder !== undefined ? sortOrder : null, isActive !== undefined ? isActive : null, id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: '라인그룹을 찾을 수 없습니다.' });
    }

    invalidateLineGroupCache();
    // ★ 2026-06-11 감사 로그 — 라인그룹 수정 추적 (변경 필드만)
    if (lgBeforeRes.rows.length > 0) {
      const d = diffFields(lgBeforeRes.rows[0], result.rows[0], ['group_name', 'group_type', 'sms_tables', 'sort_order', 'is_active']);
      if (d.changed.length > 0) {
        await recordAuditLog({
          actorUserId: req.user?.userId,
          action: 'line_group_update',
          targetType: 'line_group',
          targetId: id,
          details: { group_name: result.rows[0].group_name, ...d },
          req,
        });
      }
    }
    res.json({ lineGroup: result.rows[0], message: '수정되었습니다.' });
  } catch (error) {
    console.error('라인그룹 수정 실패:', error);
    res.status(500).json({ error: '수정 실패' });
  }
});

// DELETE /api/admin/line-groups/:id - 라인그룹 삭제
router.delete('/line-groups/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    // ★ 2026-07-17: 라인 설정 쓰기 = LINE_GROUP_ADMIN_USERS(기본 ceo,admin)만 (Harold 명시)
    if (!(await isLineGroupAdmin(req.user?.userId))) {
      return res.status(403).json({ error: '발송 라인 설정 권한이 없습니다.' });
    }
    const { id } = req.params;
    // 할당된 회사 있는지 확인
    const assigned = await query('SELECT COUNT(*) FROM companies WHERE line_group_id = $1', [id]);
    if (parseInt(assigned.rows[0].count) > 0) {
      return res.status(400).json({ error: '할당된 고객사가 있어 삭제할 수 없습니다. 먼저 고객사 라인그룹을 변경해주세요.' });
    }
    // ★ 2026-06-11: 삭제 전 값 확보 — 감사 로그 기록용
    const lgDelBefore = await query('SELECT group_name, group_type, sms_tables FROM sms_line_groups WHERE id = $1', [id]);
    await query('DELETE FROM sms_line_groups WHERE id = $1', [id]);
    invalidateLineGroupCache();
    // ★ 2026-06-11 감사 로그 — 라인그룹 삭제 추적
    if (lgDelBefore.rows.length > 0) {
      await recordAuditLog({
        actorUserId: req.user?.userId,
        action: 'line_group_delete',
        targetType: 'line_group',
        targetId: id,
        details: lgDelBefore.rows[0],
        req,
      });
    }
    res.json({ message: '삭제되었습니다.' });
  } catch (error) {
    console.error('라인그룹 삭제 실패:', error);
    res.status(500).json({ error: '삭제 실패' });
  }
});

// ===== SyncAgent API Key 관리 =====

// SyncAgent 키 조회
router.get('/companies/:id/sync-keys', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    // ★2026-09-12 시크릿 원문은 더 이상 돌려주지 않는다(저장도 하지 않는다 · Harold 확정).
    //   발급·재발급 때 **한 번만** 보여 주고, 이후에는 "발급됨"인지만 알린다(자사몰 키와 같은 방식).
    //   `api_secret`(옛 원문 컬럼)은 마이그레이션으로 비워지므로 있으면 있는 대로 "발급됨"으로 친다.
    const result = await query(
      `SELECT api_key, use_db_sync,
              (api_secret_hash IS NOT NULL OR api_secret IS NOT NULL) AS has_secret
         FROM companies WHERE id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }
    res.json({ syncKeys: result.rows[0] });
  } catch (error) {
    if (isMissingSchemaError(error)) return res.status(503).json(migrationPendingBody('companies.api_secret_hash ALTER'));
    console.error('SyncAgent 키 조회 실패:', error);
    res.status(500).json({ error: 'SyncAgent 키 조회 실패' });
  }
});

// ★ 2026-10-29 SyncAgent 접속 허용 IP — 그 회사 company_agent 활성 행 전부 + 발급 · 회수 등급 + 통제 시행 여부(싱크 탭 · 회수 = 국외 접근 통제 회수 라우트)
//   전체 예외 목록(최신 300건)과 무관하게 회사 단위로 다 본다(설계서 docs/2026-10-29-sync-key-origin-required-design.md §2-5)
router.get('/companies/:id/sync-origins', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    return res.json(await listAgentOrigins(req.params.id, req.user?.userId));
  } catch (error: any) {
    if (isGeoSchemaMissing(error)) return res.status(503).json(GEO_MIGRATION_HINT);
    console.error('SyncAgent 접속 허용 IP 조회 실패:', error);
    return res.status(500).json({ error: '접속 허용 IP 조회 실패' });
  }
});

// SyncAgent 키 재발급
// ★ 2026-10-29 발급 = CT 한 곳(utils/sync-key-issue.ts · 설치 서버 공인 IP 필수 · 같은 트랜잭션에 출발지 등록 · 이전 발급 출발지 회수 · 감사 · 뿌리 R29).
//   ★2026-09-12 시크릿은 해시만 저장하고 원문은 이 응답에만 싣는다(Harold 확정 · 자사몰 키와 같은 방식).
router.post('/companies/:id/sync-keys/regenerate', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const r = await issueSyncAgentKeys({ companyId: req.params.id, originIp: req.body?.originIp, actorUserId: req.user?.userId, req });
    if (!r.ok) return res.status(r.status).json({ error: r.error, code: r.code });
    const originLine = r.originAdded
      ? `접속 허용 IP ${r.originIp} 를 국외 접근 통제에 함께 등록했습니다.`
      : `접속 허용 IP ${r.originIp} 는 국외 접근 통제에 이미 허용되어 있습니다.`;
    const revokedLine = r.revokedOrigins.length > 0 ? ` 이전 발급 출발지 ${r.revokedOrigins.length}개는 회수했습니다.` : '';
    res.json({
      // 원문은 지금 이 응답이 유일한 전달 경로다(서버에 남지 않는다)
      syncKeys: { api_key: r.apiKey, use_db_sync: r.useDbSync, api_secret: r.apiSecret, has_secret: true },
      secretShownOnce: true,
      originIp: r.originIp,
      originCidr: r.originCidr,
      originAdded: r.originAdded,
      revokedOrigins: r.revokedOrigins,
      message: `API Key가 재발급되었습니다. 기존 키는 즉시 무효화됩니다. ${originLine}${revokedLine} 시크릿은 지금만 확인할 수 있으니 복사해 두세요.`,
    });
  } catch (error: any) {
    if (isInvalidCidrError(error)) return res.status(400).json({ error: 'IP 주소 형식이 아닙니다.', code: 'ORIGIN_IP_INVALID' });
    if (isMissingSchemaError(error)) {
      return res.status(503).json(String(error?.message || '').includes('access_origin_allowlist') ? GEO_MIGRATION_HINT : migrationPendingBody('companies.api_secret_hash ALTER'));
    }
    console.error('SyncAgent 키 재발급 실패:', error);
    res.status(500).json({ error: 'SyncAgent 키 재발급 실패' });
  }
});

// SyncAgent use_db_sync 토글
router.put('/companies/:id/sync-keys', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { useDbSync } = req.body;

  if (typeof useDbSync !== 'boolean') {
    return res.status(400).json({ error: 'useDbSync는 boolean 값이어야 합니다.' });
  }

  try {
    const result = await query(
      `UPDATE companies
       SET use_db_sync = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING api_key, use_db_sync,
                 (api_secret_hash IS NOT NULL OR api_secret IS NOT NULL) AS has_secret`,
      [useDbSync, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: '회사를 찾을 수 없습니다.' });
    }

    res.json({ syncKeys: result.rows[0], message: useDbSync ? 'SyncAgent가 활성화되었습니다.' : 'SyncAgent가 비활성화되었습니다.' });
  } catch (error) {
    if (isMissingSchemaError(error)) return res.status(503).json(migrationPendingBody('companies.api_secret_hash ALTER'));
    console.error('SyncAgent 설정 변경 실패:', error);
    res.status(500).json({ error: 'SyncAgent 설정 변경 실패' });
  }
});

// ═══════════════════════════════════════════════════════════
// 슈퍼관리자 — 알림톡/RCS 템플릿 관리
// ═══════════════════════════════════════════════════════════

// GET /api/admin/kakao-profiles — 전체 고객사 발신 프로필 목록
router.get('/kakao-profiles', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const companyId = req.query.company_id as string | undefined;
    let sql = `SELECT ksp.*, c.company_name
       FROM kakao_sender_profiles ksp
       LEFT JOIN companies c ON ksp.company_id = c.id
       WHERE 1=1`;
    const params: any[] = [];
    if (companyId) { params.push(companyId); sql += ` AND ksp.company_id = $${params.length}`; }
    sql += ' ORDER BY ksp.created_at DESC';
    const result = await query(sql, params);
    res.json({ success: true, profiles: result.rows });
  } catch (error) {
    console.error('[Admin] 발신 프로필 목록 조회 실패:', error);
    res.status(500).json({ success: false, error: '조회 실패' });
  }
});

// POST /api/admin/kakao-profiles — 슈퍼관리자가 고객사 발신 프로필 등록
router.post('/kakao-profiles', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { companyId, profileName, profileKey } = req.body;
    if (!companyId || !profileName || !profileKey) {
      return res.status(400).json({ success: false, error: '고객사, 프로필명, 프로필키는 필수입니다' });
    }
    const result = await query(
      `INSERT INTO kakao_sender_profiles (company_id, profile_name, profile_key)
       VALUES ($1, $2, $3) RETURNING *`,
      [companyId, profileName, profileKey]
    );
    res.json({ success: true, profile: result.rows[0] });
  } catch (error) {
    console.error('[Admin] 발신 프로필 등록 실패:', error);
    res.status(500).json({ success: false, error: '등록 실패' });
  }
});

// DELETE /api/admin/kakao-profiles/:id — 슈퍼관리자가 발신 프로필 사용 중지
//
// ⛔ 하드 삭제하지 않는다 (2026-09-12 pg_constraint 실측)
//   `campaigns.kakao_profile_id`가 ON DELETE 없이 이 표를 참조해서, 그 프로필로 발송한 캠페인이
//   하나라도 있으면 삭제가 23503으로 막힌다. 뚫으려면 발송·정산 원장인 캠페인을 지워야 한다.
//   `brand_message_templates`는 CASCADE라 경고 없이 함께 사라진다. 그래서 상태만 내린다.
//   판정·기록은 CT가 소유한다 — 여기서 직접 UPDATE하지 않는다.
router.delete('/kakao-profiles/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = await disableSenderProfile({ profileId: id, actorUserId: req.user?.userId || null, req });
    if (!result.ok) {
      const message = result.reason === 'not_found' ? '발신 프로필을 찾을 수 없습니다' : '이미 사용 중지된 발신 프로필입니다';
      return res.status(result.reason === 'not_found' ? 404 : 409).json({ success: false, error: message, code: result.reason });
    }
    return res.json({ success: true, profile: result.profile });
  } catch (error) {
    console.error('[Admin] 발신 프로필 사용 중지 실패:', error);
    res.status(500).json({ success: false, error: '사용 중지 처리에 실패했습니다' });
  }
});

// GET /api/admin/kakao-templates — 전체 고객사 알림톡 템플릿 목록
router.get('/kakao-templates', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const status = req.query.status as string | undefined;
    const companyId = req.query.company_id as string | undefined;

    // ★ 2026-08-04 yellow_id 동반 — 대행사(예: 유에스소프트)는 한 회사 밑에 여러 브랜드 채널을 갖는다.
    //   회사명만 보이면 목록에서 어느 채널 템플릿인지 구분이 안 돼 상세를 열어봐야 했다.
    let sql = `SELECT kt.*, c.company_name, ksp.profile_name, ksp.yellow_id
       FROM kakao_templates kt
       LEFT JOIN companies c ON kt.company_id = c.id
       LEFT JOIN kakao_sender_profiles ksp ON kt.profile_id = ksp.id
       WHERE 1=1`;
    const params: any[] = [];

    if (status) {
      params.push(status);
      sql += ` AND kt.status = $${params.length}`;
    }
    if (companyId) {
      params.push(companyId);
      sql += ` AND kt.company_id = $${params.length}`;
    }

    sql += ' ORDER BY kt.created_at DESC';

    const result = await query(sql, params);
    // ★ 2026-12-01 C170 B — 카카오 쪽 상태 = 상태 CT 한 곳(칸 없음 = null)
    res.json({ success: true, templates: await withTemplateStateViews((t, p) => query(t, p), result.rows) });
  } catch (error) {
    console.error('[Admin] 알림톡 템플릿 조회 실패:', error);
    res.status(500).json({ success: false, error: '조회 실패' });
  }
});

// PUT /api/admin/kakao-templates/:id/approve — 알림톡 템플릿 승인
router.put('/kakao-templates/:id/approve', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const adminId = req.user?.userId ?? null;   // ★ 1019 B-0924-5 토큰 키 = userId(super_admins.id)
    const { templateCode } = req.body;

    // ★ D143 (2026-04-30): kakao_templates_status_check CHECK 대문자 풀네임 8개로 교체됨.
    //   기존 소문자('approved'/'pending'/'rejected')는 위반 → 대문자 + 'REQUESTED'(옛 'pending') 매핑.
    //   ★ 2026-09-27 한줄로 V2 R284 정정 — 이 라우트군(승인·반려·수동 등록)은 AdminDashboard가 쓴다(옛 주석 "frontend 미사용"은 틀렸다).
    //   ★ 2026-10-19 B-0924-5 reviewed_by = 토큰 userId(super_admins.id · 옛 user?.id 는 없는 키라 늘 NULL · FK 없음 · uuid 실측).
    const result = await query(
      `UPDATE kakao_templates SET
        status = 'APPROVED',
        template_code = COALESCE($2, template_code),
        approved_at = NOW(),
        reviewed_at = NOW(),
        reviewed_by = $3,
        updated_at = NOW()
      WHERE id = $1 AND status = 'REQUESTED'
      RETURNING *`,
      [id, templateCode || null, adminId]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ success: false, error: '검수요청 상태의 템플릿만 승인 가능합니다' });
    }

    res.json({ success: true, template: result.rows[0] });
  } catch (error) {
    console.error('[Admin] 알림톡 템플릿 승인 실패:', error);
    res.status(500).json({ success: false, error: '승인 실패' });
  }
});

// PUT /api/admin/kakao-templates/:id/reject — 알림톡 템플릿 반려
router.put('/kakao-templates/:id/reject', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const adminId = req.user?.userId ?? null;   // ★ 1019 B-0924-5 토큰 키 = userId(super_admins.id)
    const { rejectReason } = req.body;

    if (!rejectReason) {
      return res.status(400).json({ success: false, error: '반려 사유는 필수입니다' });
    }

    // ★ D143 (2026-04-30): 'rejected'/'pending' → 'REJECTED'/'REQUESTED' 대문자 풀네임으로 교체 (CHECK 호환).
    const result = await query(
      `UPDATE kakao_templates SET
        status = 'REJECTED',
        reject_reason = $2,
        reviewed_at = NOW(),
        reviewed_by = $3,
        updated_at = NOW()
      WHERE id = $1 AND status = 'REQUESTED'
      RETURNING *`,
      [id, rejectReason, adminId]
    );

    if (result.rows.length === 0) {
      return res.status(400).json({ success: false, error: '검수요청 상태의 템플릿만 반려 가능합니다' });
    }

    res.json({ success: true, template: result.rows[0] });
  } catch (error) {
    console.error('[Admin] 알림톡 템플릿 반려 실패:', error);
    res.status(500).json({ success: false, error: '반려 실패' });
  }
});

// POST /api/admin/kakao-templates/manual — 기존 템플릿 수동 등록 (승인 상태로 직접 저장)
router.post('/kakao-templates/manual', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const adminId = req.user?.userId ?? null;   // ★ 1019 B-0924-5 토큰 키 = userId(super_admins.id)
    const {
      companyId, profileId, templateCode, templateName, category,
      messageType, emphasizeType, emphasizeTitle, content, imageUrl,
      extraContent, adContent, securityFlag, buttons, quickReplies,
    } = req.body;

    if (!companyId || !templateName || !content) {
      return res.status(400).json({ success: false, error: '고객사, 템플릿명, 본문은 필수입니다' });
    }

    const result = await query(
      `INSERT INTO kakao_templates (
        company_id, profile_id, template_code, template_name, category,
        message_type, emphasize_type, emphasize_title, content, image_url,
        extra_content, ad_content, security_flag, buttons, quick_replies,
        status, approved_at, reviewed_at, reviewed_by, requested_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'APPROVED',NOW(),NOW(),$16,NOW())
      -- ★ 2026-09-27 한줄로 V2 R071 — 대문자(D143 CHECK). 옛 소문자 'approved'는 CHECK 위반으로 등록이 늘 실패했다.
      RETURNING *`,
      [
        companyId, profileId || null, templateCode || null, templateName, category || null,
        messageType || 'BA', emphasizeType || 'NONE', emphasizeTitle || null, content, imageUrl || null,
        extraContent || null, adContent || null, securityFlag || false,
        JSON.stringify(buttons || []), JSON.stringify(quickReplies || []), adminId,
      ]
    );

    res.json({ success: true, template: result.rows[0] });
  } catch (error) {
    console.error('[Admin] 알림톡 템플릿 수동 등록 실패:', error);
    res.status(500).json({ success: false, error: '등록 실패' });
  }
});

// GET /api/admin/rcs-templates — 전체 고객사 RCS 템플릿 목록
router.get('/rcs-templates', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const status = req.query.status as string | undefined;
    const companyId = req.query.company_id as string | undefined;

    let sql = `SELECT rt.*, c.company_name
       FROM rcs_templates rt
       LEFT JOIN companies c ON rt.company_id = c.id
       WHERE 1=1`;
    const params: any[] = [];

    if (status) {
      params.push(status);
      sql += ` AND rt.status = $${params.length}`;
    }
    if (companyId) {
      params.push(companyId);
      sql += ` AND rt.company_id = $${params.length}`;
    }

    sql += ' ORDER BY rt.created_at DESC';

    const result = await query(sql, params);
    res.json({ success: true, templates: result.rows });
  } catch (error) {
    console.error('[Admin] RCS 템플릿 조회 실패:', error);
    res.status(500).json({ success: false, error: '조회 실패' });
  }
});

// ★ 2026-08-17 RCS 템플릿 수기 승인·반려 endpoint 폐기.
//   이 두 endpoint는 `rcs_templates.status`를 슈퍼관리자 손으로 바꿨을 뿐,
//   실제 검수 주체(RCS Biz Center)와 아무 연결이 없었다. 그래서 화면에 "승인"이 떠도
//   발송 가능을 뜻하지 않았고, 그 표시를 믿고 예약하면 발송 시점에 통신사가 전건 거절한다.
//   검수 상태는 연동 동기화(RBC)로만 채운다 — 그때까지 우리가 아는 상태는 '검수중'뿐이다(fail-closed).
//   설계 = docs/2026-08-17-rcs-integration-design.md §2-2
//   조회(GET /rcs-templates)는 유지 — 무엇이 등록돼 있는지 보는 것은 상태를 지어내지 않는다.

// ============================================================
// ★ D114 P10: 발송통계 엑셀(CSV) 다운로드
// 필요 데이터: 발송날짜 / 발송계정(사용자) / 문자타입별 총건수·성공·실패·대기
// 계정별 사용 내역 필수 (거래내역서 발행용)
// ============================================================
// ★ 2026-07-24 (서수란) 슈퍼 에이전트(엔진) 발송통계 엑셀(CSV) — 기간×고객사×발송ID×대상ID×유형 (2026-07-25 #2 대상ID 분해).
//   기존 웹 /stats/export(캠페인 축)는 무접촉. 날짜는 검증기가 정규화한 값을 전달(queryPayAgentStoreBreakdown이 월 확장 자체 수행).
router.get('/stats/export/agent', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { startDate, endDate, companyId } = req.query;
    const view = (req.query.view as string) === 'monthly' ? 'monthly' : 'daily';
    // 형식·순서·상한까지 검증 — 잘못된 값이 조용히 무제한 조회로 새는 것 차단(대상ID 그레인은 카디널리티가 높다)
    const dateCheck = validateStatsDateRange(startDate as string, endDate as string);
    if (!dateCheck.ok) {
      return res.status(400).json({ error: dateCheck.error });
    }
    if (!isPayStatsConfigured()) {
      return res.status(503).json({ error: '에이전트 통계 DB가 설정되지 않아 다운로드할 수 없습니다.', code: 'PAY_STATS_NOT_CONFIGURED' });
    }
    // 정규화된 날짜를 조회·파일명 전 경로에 사용(공백 낀 원본이 월 확장에서 깨지는 것 차단)
    const from = dateCheck.startDate;
    const to = dateCheck.endDate;
    // ★ 2026-07-25 (#2) 슈퍼 CSV = 대상ID(StoreId)별 분해(기간×고객사×발송ID×대상ID×유형). 화면 GET은 queryPayAgentStatsAllCompanies(집계) 유지.
    const storeRows = await queryPayAgentStoreBreakdown({
      scope: 'admin',
      view,
      startDate: from,
      endDate: to,
      companyId: companyId ? String(companyId) : undefined,
    });
    // null(조회 실패) ≠ [](정상 0건) — 실패를 빈 CSV로 내면 정산 과소집계로 오인
    if (storeRows === null) {
      return res.status(503).json({ error: '에이전트 통계 조회에 실패했습니다. 잠시 후 다시 시도해주세요.', code: 'PAY_STATS_QUERY_FAILED' });
    }
    // ★ 2026-07-25 CSV → 엑셀(.xlsx). 고객사 발송통계와 같은 행 빌더·같은 서식을 쓴다.
    const buf = await buildAdminAgentStatsXlsx(storeRows, {
      title: `에이전트 발송통계 ${from} ~ ${to}`,
      caption: '기간 × 고객사 × 발송ID × 대상ID × 유형 · 청구 기준 집계(성공 건수가 과금 대상)',
    });
    const filename = `에이전트발송통계_${from}_${to}.xlsx`;
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader('Content-Disposition', xlsxContentDisposition(filename));
    return res.send(buf);
  } catch (error) {
    console.error('에이전트 발송통계 엑셀 export 실패:', error);
    return res.status(500).json({ error: '다운로드에 실패했습니다.' });
  }
});

router.get('/stats/export', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { startDate, endDate, companyId } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ error: '시작일과 종료일을 입력해주세요.' });
    }

    let whereClause = `WHERE ${STAT_DATE_EXPR} >= ($1 || ' 00:00:00+09')::timestamptz
                          AND ${STAT_DATE_EXPR} < ($2 || ' 00:00:00+09')::timestamptz + INTERVAL '1 day'`;
    const params: any[] = [startDate, endDate];
    let paramIdx = 3;

    if (companyId) {
      whereClause += ` AND c.company_id = $${paramIdx++}`;
      params.push(companyId);
    }

    // ★ D144: PG sent_count/success_count/fail_count 캐시 의존 제거.
    //   PG는 캠페인 메타 + 회사+사용자만 SELECT → MySQL 큐 + 카카오 직접 카운트 → JS에서 6-key 그룹핑.
    const exportMetaResult = await query(
      `SELECT
        c.id, c.company_id, c.created_by, c.target_count, c.message_type, c.send_channel, c.send_type, c.kakao_targeting,
        c.result_final, c.sent_count, c.success_count, c.fail_count,
        jsonb_build_object('sentTables', c.send_config->'sentTables') AS send_config,
        TO_CHAR(${STAT_DATE_EXPR} AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') as send_date,
        co.company_name,
        co.company_code,
        u.login_id,
        u.name as user_name
      FROM campaigns c
      JOIN companies co ON c.company_id = co.id
      LEFT JOIN users u ON c.created_by = u.id
      ${whereClause}
        AND ${STAT_STARTED_GUARD}
        AND c.status NOT IN ('draft', 'cancelled')`,
      params
    );

    // 일반 캠페인 — result_final 캐시 우선(완료 MySQL skip). 알림톡은 채널 분리라 실시간 유지.
    // ★ 2026-07-30: 브랜드 행(msg_type='F')이 SMSQ 합류 — getCampaignResultCounts가 전 채널을 담는다.
    const exportResultMap = await getCampaignResultCounts(exportMetaResult.rows);
    // 알림톡 캠페인 = 알림톡 시도 행 + 대체 문자 행. ★ 2026-10-16 캠페인 목록과 같은 집계 하나(B-1016-1 · 서수란 접수).
    //   옛 엑셀 전용 분류(행 1 = 채널 1)는 비토 라인 K행 대체(7830·7831)를 대체로만 세어 「알림톡 0」을 찍었다.
    //   ⛔ 목록용 loadKakaoFallbackForList(4초 상한 · 넘으면 빈 결과)를 쓰지 않는다 — 엑셀 알림톡 행이 조용히 0이 된다.
    // ★ 2026-11-05 C107 — 브랜드 전용 캠페인도 「카카오 시도 + 대체 문자」(분리 대상 판정 = isKakaoSplitChannel 한 곳)
    const splitCampaigns = exportMetaResult.rows.filter((c: any) => isKakaoSplitChannel(c.send_channel));
    const exportSplitMap = await aggregateKakaoFallbackByCampaign(splitCampaigns);

    type ExportBucket = {
      send_date: string; company_name: any; company_code: any; login_id: any; user_name: any;
      message_type: any; send_channel: any; send_type: any; channel_label: string;
      campaign_count: number; total_target: number;
      total_sent: number; total_success: number; total_fail: number; total_pending: number;
    };
    const exportByKey = new Map<string, ExportBucket>();

    const addExportBucket = (c: any, channelKey: string, channelLabel: string,
                             target: number, sent: number, success: number, fail: number, pending: number) => {
      const key = `${c.send_date}|${c.company_id}|${c.created_by || ''}|${channelKey}|${c.send_type || ''}`;
      if (!exportByKey.has(key)) {
        exportByKey.set(key, {
          send_date: c.send_date, company_name: c.company_name, company_code: c.company_code,
          login_id: c.login_id, user_name: c.user_name,
          message_type: c.message_type, send_channel: c.send_channel, send_type: c.send_type,
          channel_label: channelLabel,
          campaign_count: 0, total_target: 0,
          total_sent: 0, total_success: 0, total_fail: 0, total_pending: 0,
        });
      }
      const b = exportByKey.get(key)!;
      b.campaign_count++;
      b.total_target += target;
      b.total_sent += sent; b.total_success += success; b.total_fail += fail; b.total_pending += pending;
    };

    for (const c of exportMetaResult.rows) {
      if (isKakaoSplitChannel(c.send_channel)) {
        const zero = { total: 0, success: 0, fail: 0, pending: 0 };
        const split = exportSplitMap.get(c.id);
        const sLms = split?.fallback.LMS ?? zero;
        const sSms = split?.fallback.SMS ?? zero;
        // 카카오 행 — 시도 전체(대체로 넘어간 건은 카카오 실패로 · 접수 기대 = 전송 1 · 실패 1). 대상건수는 여기에 귀속.
        // ★ 2026-11-05 C107 D-11 — 브랜드 집계 키 = 청구 구분(BRAND · BRAND_NF) · 이름 = 그 청구 유형 이름(이름만 바꾸면 친구 · 비친구가 한 칸에 합쳐진다)
        const kakaoKey = c.send_channel === 'alimtalk' ? 'alimtalk' : brandBillingKey(c.kakao_targeting);
        // ★ 2026-11-08 C117 D9 — 이 칸은 청구 줄 = 이름도 청구 유형 이름(캠페인 이름 getCampaignChannelLabel 은 고른 대상으로 바뀌었다)
        const kakaoLabel = kakaoKey === 'alimtalk' ? '알림톡' : billingTypeLabelOf(kakaoKey);
        // ★ 2026-11-06 C107F ② 뿌리 R65 — 비친구 대상 브랜드에서 카카오가 실제 친구로 보고한 성공은 친구 칸(정산서와 같은 줄 · 청구 식과 같은 규칙)
        const friendOk = kakaoKey === 'BRAND_NF' ? Math.min(split?.friendSuccess ?? 0, split?.success ?? 0) : 0;
        addExportBucket(c, kakaoKey, kakaoLabel, Number(c.target_count || 0),
          (split?.total ?? 0) - friendOk, (split?.success ?? 0) - friendOk, split?.fail ?? 0, split?.pending ?? 0);
        if (friendOk > 0) {
          addExportBucket(c, 'BRAND', billingTypeLabelOf('BRAND'), 0, friendOk, friendOk, 0, 0);
        }
        // 대체 문자 행 — LMS/SMS 각각(0이면 행 생략, 대상건수 중복 방지 0). 이름 = 청구서와 같은 유형 표시명(LMS(대체발송)).
        if (sLms.total > 0) {
          addExportBucket(c, 'fallback_lms', billingTypeLabel('LMS_FB'), 0, sLms.total, sLms.success, sLms.fail, sLms.pending);
        }
        if (sSms.total > 0) {
          addExportBucket(c, 'fallback_sms', billingTypeLabel('SMS_FB'), 0, sSms.total, sSms.success, sSms.fail, sSms.pending);
        }
      } else {
        const counts = exportResultMap.get(c.id) || { sent: 0, success: 0, fail: 0, pending: 0 };
        const pending = counts.pending;
        const channelKey = `${c.message_type || ''}|${c.send_channel || ''}`;
        addExportBucket(c, channelKey, getCampaignChannelLabel(c.send_channel, c.message_type),
          Number(c.target_count || 0),
          counts.sent, counts.success, counts.fail, pending);
      }
    }

    const exportRows = Array.from(exportByKey.values()).sort((a, b) => {
      if (a.send_date !== b.send_date) return a.send_date < b.send_date ? 1 : -1;
      const cn = String(a.company_name || '').localeCompare(String(b.company_name || ''));
      if (cn !== 0) return cn;
      const lg = String(a.login_id || '').localeCompare(String(b.login_id || ''));
      if (lg !== 0) return lg;
      return String(a.message_type || '').localeCompare(String(b.message_type || ''));
    });
    const result = { rows: exportRows };

    // ★ 2026-07-25 CSV → 엑셀(.xlsx). Harold 지시 + LESSONS_BACKEND "고객 대상 xlsx = exceljs".
    //   수량 열이 실제 숫자로 들어가 합계·필터가 바로 먹는다(CSV는 문자로 읽혀 안 됐다).
    const xlsxRows: Array<Array<string | number>> = result.rows.map((r: any) => [
      r.send_date,
      r.company_code || '',
      r.company_name || '',
      r.login_id || '-',
      r.user_name || '-',
      r.channel_label,
      sendTypeLabel(r.send_type),
      Number(r.campaign_count) || 0,
      Number(r.total_target) || 0,
      Number(r.total_sent) || 0,
      Number(r.total_success) || 0,
      Number(r.total_fail) || 0,
      Math.max(0, Number(r.total_pending) || 0),
    ]);

    const buf = await buildXlsxBuffer({
      sheetName: '발송통계',
      title: `발송통계(슈퍼관리자) ${startDate} ~ ${endDate}`,
      // ★ 축을 파일에 명시한다. 이건 계정·캠페인 단위 운영 뷰라 '문자타입'이 캠페인에 선언된 유형이고,
      //   큐 적재 시 SMS→LMS 자동 승격이 반영되지 않는다. 고객사 발송통계(청구 축)와 유형 분해가 다를 수 있어
      //   어느 파일로 대조해야 하는지를 파일 자체가 말하게 한다.
      caption: '캠페인·계정 단위 운영 집계 · 문자타입은 캠페인 선언 유형(큐 자동승격 미반영) · 청구 대조는 고객사 발송통계 또는 청구서를 사용하세요',
      columns: [
        { header: '발송일', width: 14 },
        { header: '회사코드', width: 14 },
        { header: '회사명', width: 24 },
        { header: '계정ID', width: 16 },
        { header: '사용자명', width: 14 },
        { header: '문자타입', width: 18 },
        { header: '발송유형', width: 12 },
        { header: '캠페인수', width: 12, numeric: true },
        { header: '대상건수', width: 12, numeric: true },
        { header: '전송건수', width: 12, numeric: true },
        { header: '성공', width: 12, numeric: true },
        { header: '실패', width: 12, numeric: true },
        { header: '대기', width: 12, numeric: true },
      ],
      rows: xlsxRows,
    });

    const filename = `발송통계_${startDate}_${endDate}.xlsx`;
    res.setHeader('Content-Type', XLSX_CONTENT_TYPE);
    res.setHeader('Content-Disposition', xlsxContentDisposition(filename));
    res.send(buf);
  } catch (error) {
    console.error('[Admin] 발송통계 엑셀 다운로드 실패:', error);
    res.status(500).json({ error: '다운로드에 실패했습니다.' });
  }
});

// ★ 2026-11-17 C142(남지현 접수 「접수 날짜 · 회사 등 상세 검색」) — 메일 접수 반려 · 오류 검색(회사명 · 보낸 주소 · 받은 날짜 · 최대 200 + truncated · 읽기 전용).
//   거르지 않으면 대행발송 현황 응답의 최근 20건(mailIntake.recentRejected)을 그대로 쓴다(같은 CT readRecentRejectedIntakes).
router.get('/agency-send/mail-rejected', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const r = await readRecentRejectedIntakes({
      q: typeof req.query.q === 'string' ? req.query.q : null,
      from: typeof req.query.from === 'string' ? req.query.from : null,
      to: typeof req.query.to === 'string' ? req.query.to : null,
    });
    return res.json({ success: true, rows: r.rows, replyBodyReady: r.replyBodyReady, truncated: r.truncated });
  } catch (error: any) {
    const msg = String(error?.message || '');
    if (msg.includes('does not exist') && (msg.includes('relation') || msg.includes('column'))) {
      return res.status(503).json({ success: false, code: 'DB_MIGRATION_PENDING', error: 'DB 마이그레이션 필요: agency_send_email_intake 테이블 확인 요청' });
    }
    console.error('[Admin] 메일 접수 반려 검색 실패:', error);
    return res.status(500).json({ success: false, error: '반려 목록을 불러오지 못했습니다.' });
  }
});

// ★ 2026-08-22 대행발송 접수 현황 — 직원이 흐름을 보는 자리(읽기 전용).
//   손으로 하던 일을 기계에 넘겼으니, 무엇이 어디서 멈췄는지는 사람이 볼 수 있어야 한다.
router.get('/agency-send', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const status = String(req.query.status || '').trim();
    const params: any[] = [];
    const conds: string[] = [];
    if (status && status !== 'all') {
      params.push(status);
      conds.push(`a.status = $${params.length}`);
    }
    // ★ 2026-11-17 C142(남지현 접수 · 뿌리 R73) — 거르기를 서버로: 옛 = 최근 200건만 받아 화면이 검색어 · 접수구분으로 걸러
    //   그보다 오래된 접수는 검색해도 「없음」이었고 잘렸다는 안내도 없었다. 검색 칸 = 옛 화면 검색 칸 전부(고객사 · 신청자 · 아이디 · 파일명 · 문안).
    //   날짜 = 접수일(created_at) 또는 발송일(requested_at) · 서울 날짜 범위(buildDateRangeFilter) · 정렬 = 고른 날짜 최근 · 201건 읽어 넘으면 truncated.
    const source = String(req.query.source || '').trim();
    if (source && source !== 'all') {
      params.push(source);
      conds.push(`COALESCE(a.source, 'screen') = $${params.length}`);
    }
    const like = likePattern(typeof req.query.q === 'string' ? req.query.q : null);
    if (like) {
      params.push(like);
      const n = params.length;
      conds.push(`(c.company_name ILIKE $${n} OR u.name ILIKE $${n} OR u.login_id ILIKE $${n} OR a.file_name ILIKE $${n} OR a.current_content ILIKE $${n})`);
    }
    const dateCol = req.query.date_by === 'requested' ? 'a.requested_at' : 'a.created_at';
    const from = isYmd(req.query.from) ? String(req.query.from) : undefined;
    const to = isYmd(req.query.to) ? String(req.query.to) : undefined;
    const dr = buildDateRangeFilter(dateCol, from, to, params.length + 1);
    params.push(...dr.params);
    const where = conds.length > 0 || dr.sql ? `WHERE TRUE${conds.map((c) => ` AND ${c}`).join('')}${dr.sql}` : '';
    // ★2026-08-26(2) 대행발송 내역 메뉴(Harold 지시) — 진행 레일·접수구분·고객사명·신청자명까지 이 응답이 재료다.
    //   source 컬럼은 DDL 후행 안전(부재 시 'screen'으로 읽힘)을 위해 to_jsonb 경유가 아니라 명시 컬럼으로 두되,
    //   이 배포 시점에는 이미 실행된 DDL이다(SCHEMA.md 0826 실측).
    const rows = await query(
      `SELECT a.id, a.status, a.source, a.message_type, a.subject, a.is_ad, a.callback_number,
              a.requested_at, a.recipient_count, a.file_name, LEFT(a.current_content, 80) AS content_preview,
              a.test_round, a.reapproval_count, a.created_at, a.approved_at, a.queued_at, a.campaign_id,
              c.company_name, u.name AS user_name, u.login_id AS user_login
         FROM agency_send_requests a
         LEFT JOIN companies c ON c.id = a.company_id
         LEFT JOIN users u ON u.id = a.created_by
         ${where}
        ORDER BY ${dateCol} DESC
        LIMIT ${AGENCY_LEDGER_LIMIT + 1}`,
      params,
    );
    const truncated = rows.rows.length > AGENCY_LEDGER_LIMIT;
    if (truncated) rows.rows.length = AGENCY_LEDGER_LIMIT;
    // ★ 2026-12-16 C191 안 나간 줄마다 같은 날 겹치는 접수 수(회사 전체 · 실패 = 표시 0 · 목록은 그대로)
    const overlapCounts = await loadAgencyOverlapCounts(rows.rows);
    for (const r of rows.rows) r.overlap_count = overlapCounts.get(String(r.id)) || 0;
    const summary = await query(
      `SELECT status, COUNT(*)::int AS c FROM agency_send_requests GROUP BY status`,
    );

    // ★2026-08-26 §18 이메일 접수 관제 — 새 라우트를 만들지 않고 이 응답에 얹는다(소비처 0 화면 재생산 금지).
    //   반려·격리 메일은 접수 원장에 행이 없어 여기가 유일한 노출면이다. 테이블 부재(마이그레이션 전) = null.
    let mailIntake: any = null;
    try {
      const state = await query(
        `SELECT mailbox, last_ok_at, login_fail_count, paused_at, paused_reason FROM agency_send_mail_state ORDER BY mailbox LIMIT 5`,
      );
      const counts = await query(
        `SELECT status, COUNT(*)::int AS c FROM agency_send_email_intake GROUP BY status`,
      );
      const replyFailed = await query(
        `SELECT COUNT(*)::int AS c FROM agency_send_email_intake WHERE status = 'accepted' AND reply_status IN ('rejected', 'unknown', 'skipped')`,
      );
      const unregisteredToday = await query(
        `SELECT COUNT(*)::int AS c FROM agency_send_email_intake WHERE reason = 'unregistered' AND claimed_at > NOW() - interval '24 hours'`,
      );
      // ★ 2026-11-13 C130(남지현 접수 cmwd365ga1co9jnscho414cx1) — 업체가 받은 반려 회신(제목 · 본문)을 행 상세가 그대로 보인다(칸 확인 · 42703 갈래 = CT).
      const recentRejected = await readRecentRejectedIntakes();
      mailIntake = {
        state: state.rows,
        counts: counts.rows,
        replyFailed: replyFailed.rows[0]?.c || 0,
        unregisteredToday: unregisteredToday.rows[0]?.c || 0,
        recentRejected: recentRejected.rows,
        replyBodyReady: recentRejected.replyBodyReady,
      };
    } catch (mailErr: any) {
      const m = String(mailErr?.message || '');
      if (!((m.includes('relation') || m.includes('column')) && m.includes('does not exist'))) {
        console.error('[Admin] 이메일 접수 현황 조회 실패(본 응답은 계속):', mailErr);
      }
    }

    return res.json({ success: true, requests: rows.rows, summary: summary.rows, mailIntake, truncated });
  } catch (error: any) {
    const msg = String(error?.message || '');
    if (msg.includes('relation') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, code: 'DB_MIGRATION_PENDING', error: 'DB 마이그레이션 필요: agency_send_* 테이블 생성 요청' });
    }
    console.error('[Admin] 대행발송 현황 조회 실패:', error);
    return res.status(500).json({ error: '대행발송 현황 조회 실패' });
  }
});

// ★ 2026-08-28(2) 대행발송 상세 + 치환 미리보기 — 서수란 접수 cmtcle8gn04bnjnot641p0fvq.
//   내역 탭이 목록뿐이라 직원이 치환(머지) 결과를 확인할 자리가 없었다. 조립은 고객 상세와 같은 CT
//   (buildRenderedSamples = 검사·테스트 문자·발송과 한 벌)라 여기서도 실물 문장이 그대로 보인다.
//   읽기 전용 · 문안 원문 + 상위 표본만(명단 전체는 고객 소유 화면의 일이다).
router.get('/agency-send/:id/preview', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const r = await query(
      `SELECT a.*, c.name AS company_name, u.name AS user_name, u.login_id AS user_login
         FROM agency_send_requests a
         LEFT JOIN companies c ON c.id = a.company_id
         LEFT JOIN users u ON u.id = a.created_by
        WHERE a.id = $1::uuid`,
      [req.params.id],
    );
    if (r.rows.length === 0) return res.status(404).json({ success: false, error: '접수를 찾을 수 없습니다.' });
    const row = r.rows[0];
    const samples = await buildRenderedSamples(row, AGENCY_PREVIEW_LIMIT);
    // ★2026-09-13(3) 실제로 나가는 회신번호 종류(대행 등재분 ② · 고객 상세·승인 화면과 같은 CT)
    const callbackKinds = (await loadAgencyCallbackKinds([row])).get(row.id);
    // ★2026-08-28(2) 진행 기록 동승(Harold 지적) — 링크 승인은 **어느 담당자 번호가 눌렀는지**가 여기 남는다.
    //   운영 문의의 절반이 "누가 언제 승인했나"라 직원 화면에 이력이 없으면 고객 화면을 대신 열어야 한다.
    //   고객 상세(GET /api/agency-send/:id)와 같은 조회·같은 정렬·같은 상한.
    const events = await query(
      `SELECT kind, payload, created_at FROM agency_send_events WHERE request_id = $1::uuid ORDER BY created_at DESC LIMIT 50`,
      [req.params.id],
    );
    return res.json({
      success: true,
      events: events.rows,
      request: {
        id: row.id, status: row.status, messageType: row.message_type, subject: row.subject,
        isAd: row.is_ad, callbackNumber: row.callback_number, requestedAt: row.requested_at,
        ...(callbackKinds ? { callbackKinds: callbackKinds.callbackKinds, callbackSole: callbackKinds.callbackSole } : {}),
        recipientCount: row.recipient_count, fileName: row.file_name,
        currentContent: row.current_content, originalContent: row.original_content,
        companyName: row.company_name, userName: row.user_name || row.user_login || null,
        mmsImagePaths: row.mms_image_paths || [],
        // ★2026-09-10 이미지 원본 파일명(고객 상세와 같은 값 · a.* 로 실린다 · DDL 전 행은 null)
        mmsImageNames: Array.isArray(row.mms_image_names) ? row.mms_image_names : null,
        // ★ 2026-11-13 C130 — 수신거부 줄 겹침 안내(직원 = 고객에게 고치라고 안내 · 설계서 §2 A6)
        optOutNotice: agencyAdTextApplies({ isAd: row.is_ad, adText: row.ad_text })   // ★ C132 이메일 접수 = 표기 없음 = 안내 0
          ? agencyOptOutNotice({ content: row.current_content, isAd: true, messageType: row.message_type, opt080: await loadAgencyOpt080(row.created_by, row.company_id), how: 'staff' })
          : [],
      },
      samples, shown: samples.length, total: row.recipient_count,
    });
  } catch (error: any) {
    const msg = String(error?.message || '');
    if (msg.includes('relation') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, code: 'DB_MIGRATION_PENDING', error: 'DB 마이그레이션 필요: agency_send_* 테이블 생성 요청' });
    }
    console.error('[Admin] 대행발송 미리보기 조회 실패:', error);
    return res.status(500).json({ success: false, error: '미리보기를 불러오지 못했습니다.' });
  }
});

// ★ 2026-08-26(3) 대행발송 운영 취소 — 고객이 전화로 급히 취소를 요청하는데 직원은 고객 비밀번호를
//   모른다(Harold). 취소 효과는 고객 화면과 **같은 CT**(agency-send-cancel)를 지난다: cancelling 선점 →
//   큐 삭제 확인 → 확정, 실패 시 워커가 마무리. 확정된 때에만 담당자 전원에게 취소 안내 문자가 나간다.
router.post('/agency-send/:id/cancel', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    // 슈퍼관리자는 전 회사를 본다 — 접수의 회사를 행에서 읽는다(회사 스코프는 CT가 그대로 집행)
    const found = await query(
      `SELECT company_id FROM agency_send_requests WHERE id = $1::uuid`,
      [req.params.id],
    );
    if (found.rows.length === 0) return res.status(404).json({ success: false, error: '접수를 찾을 수 없습니다.' });
    const companyId = String(found.rows[0].company_id);

    // 사유 = 운영 취소 + 처리 직원 계정(고객 상세의 취소 사유·이력에서 누가 처리했는지 보인다)
    const memo = String(req.body?.reason || '').trim();
    const reason = `운영 취소(${req.user?.loginId || 'admin'})${memo ? `: ${memo}` : ': 고객 요청'}`;

    const result = await cancelAgencyRequestTx({
      requestId: req.params.id,
      companyId,
      reason,
      ownerUserId: null,
      cancelledBy: req.user?.userId || '',
      cancelledByType: 'super_admin',
    });
    if (!result.ok) {
      return res.status(result.status).json({
        success: false, error: result.error,
        ...(result.code ? { code: result.code } : {}),
        ...(result.tooLate ? { tooLate: true } : {}),
      });
    }

    // 취소가 **확정된** 때에만 안내를 보낸다 — cancelling(취소 중)에 보내면, 발송 15분 전 거절로
    //   되돌아가는 경로에서 "취소됐다"는 거짓 문자가 남는다. 취소 중 건은 워커가 마무리한다(문자 없음).
    if (!result.pending && result.row?.status === 'cancelled') {
      const row = result.row;
      await notifyManager({
        companyId,
        requestId: req.params.id,
        phones: agencyManagerPhones(row),
        title: '[대행발송] 취소 안내',
        text: buildStaffCancelledNotify({
          label: shortLabel(String(row.file_name || row.current_content || '')),
          whenText: row.requested_at ? agencyFormatWhen(new Date(row.requested_at)) : undefined,
        }),
      });
    }
    return res.status(result.pending ? 202 : 200).json({
      success: true,
      ...(result.pending ? { pending: true, code: 'CANCEL_IN_PROGRESS' } : {}),
      status: result.row?.status || null,
    });
  } catch (error: any) {
    const msg = String(error?.message || '');
    if (msg.includes('relation') && msg.includes('does not exist')) {
      return res.status(503).json({ success: false, code: 'DB_MIGRATION_PENDING', error: 'DB 마이그레이션 필요: agency_send_* 테이블 생성 요청' });
    }
    console.error('[Admin] 대행발송 운영 취소 실패:', error);
    return res.status(500).json({ success: false, error: '취소하지 못했습니다.' });
  }
});

export default router;