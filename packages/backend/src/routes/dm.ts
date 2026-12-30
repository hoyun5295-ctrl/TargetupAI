/**
 * dm.ts — 모바일 DM 빌더 라우트
 *
 * 마운트:
 *   공개: /api/dm/v  (뷰어 + 추적 — helmet 전 마운트)
 *   인증: /api/dm    (CRUD + 이미지 — 한줄로 authenticate)
 *
 * 한줄로 AI 프로 요금제 이상.
 */

import { dmWideOneOverflow, flatSectionsOfBody, dmWideOneError } from '../utils/dm/dm-section-registry';
import { resolveDmAlertMsgType } from '../utils/dm/dm-alert-msg-type';
import { demoBlock } from '../utils/demo-company';   // ★ 2026-10-09 시연 회사 = 사람이 누르는 발송·돈 입구 거절(설계서 docs/2026-10-09-demo-company-design.md §3)
import { Request, Response, Router, json } from 'express';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { randomUUID } from 'crypto';
import { DM_IMAGE_DIR, handleDmImageUpload } from '../utils/dm/dm-image-upload';
import { query } from '../config/database';
import { authenticate } from '../middlewares/auth';
import { createDm, updateDm, deleteDm, getDmList, getDmDetail, getDmByCode, getDmTrackTargetByCode, cloneDm, DmStaleSaveError, planDmRestore, trackDmView, getDmRecipientEngagementRows, getDmSendBatches, saveDmVersion, listDmVersions, restoreDmVersion, buildDmSnapshot, extractFlatSectionsFromDm, extractDmCopyText, pagesFromSectionGroups, stopDm, resumeDm, isDmStopped, isDmStoppedByCode, DM_TRANSITION_BLOCK_MESSAGES, revertFreshPublish } from '../utils/dm/dm-builder';
// ★ 2026-09-16 쪽 템플릿 조립(블록 조립 화면·AI 자동제작 공용) — 자리 정의는 dm-catalog-templates, 합성 실행은 dm-catalog-render
import { renderCatalogTemplatePage } from '../utils/dm/dm-catalog-render';
import { catalogTemplateOf, type CatalogTemplateKey } from '../utils/dm/dm-catalog-templates';
// ★ 2026-08-25 DB 스키마 부재 → 503 안내(CLAUDE.md db_alter_safety_net)
import { isMissingSchemaError, migrationPendingBody } from '../utils/db-errors';
// ★ 2026-09-26 한줄로 V2 R1-18 — 추적 세그먼트 판정 한 벌(화면 버튼 수 = 재발송 대상) · 목록 상한
import { classifyDmRecipientSegments, DM_RESEND_SEGMENTS, DM_TRACK_LIST_CAP, type DmResendSegment } from '../utils/dm/dm-tracking';
// ★ 2026-07-03 DM 문안 학습 코퍼스 적재 (전 채널 학습 통합 Phase 1)
import { logCampaignTraining } from '../utils/training-logger';
// ★ 2026-07-03 Gap5 Layer2: 고객별 발송 카운터 (예측 분모 전용 — 타겟 선정 무관)
import { recordCustomerSends } from '../utils/customer-send-stats';
import { renderDmViewerHtml, renderDmViewerHtmlWithCustomer, renderDmErrorHtml } from '../utils/dm/dm-viewer';
// ★ 2026-07-08 연동 몰 상품 자동 첨부 (생성된 상품 슬라이드 항목명 → 몰 이름매칭 이미지·링크)
import { attachMallImagesToProductCarousels } from '../utils/mall-product-match';
import { improveMessage, oneShotGenerate } from '../utils/dm/dm-ai';
import { checkCredit, InsufficientCreditError, settleCreditAfterSuccess, settleOrUndo } from '../utils/ai-credit';
import { withDmPublishLock } from '../utils/keyed-lock';
import { buildLineEventText, isValidAttemptToken, oneLineInflightKey, sanitizeLineProducts, lineProductsKey, sanitizeLineReads, applyLineReads } from '../utils/one-line-facts';   // ★ 2026-10-05 한줄로 시그니처 · ★1010 몰 상품 확정
import { linePriceNotes, linePinnedPrimary, mergeLineBrandKit, type LineMallCard } from '../utils/line-mall-cards';   // ★ 2026-10-10 한 줄 DM 강화
import { resolveIntegrationActor } from '../utils/integration-scope';
// ★ 2026-10-17 한 줄 단계 모달(설계서 docs/2026-10-17-oneline-steps-modal-design.md §3 · §4-3) — 단계 답 · 직접 상품 · 대표 사진 · 버튼 주소 · 한 줄 완성 금액
import { buildLineStepsEventText } from '../utils/one-line-steps';
import { getLineTemplate } from '../utils/design-core/line-templates';   // ★ 2026-10-17 템플릿 캠페인
import { lineTemplateBrand, LineTemplateError } from '../utils/line-template-run';
import { getLineComposition, draftLineCook, buildLineCookDm, lineCompositionDmMarker, lineCookManual, listenLine } from '../utils/one-line-ct';   // ★ 2026-10-22 한줄 CT 구성 5종
import { runLineCookOrder } from '../utils/one-line-ct/order';   // ★ 2026-10-23 돈 순서 한 곳
import { prepareLineStepsRequest, isLineStepsReqError, resolveLineStepsDelivery } from '../utils/line-steps-context';
// ★ 2026-09-27 만들기 개편 S6 — 첫 발행 잠금·발행비 판정은 CT 가 소유(두 발행 문이 같은 판정)
import { dmPublishStaticBlock, resolveSendPublishFeeGate, quoteDmPublishFee, publishFeeDueStrict } from '../utils/dm/dm-publish-gate';
import { dmPublishBlockOf, publishDmCore, publishDmWithPrizes } from '../utils/dm/dm-publish-core';
import { generateDmAlertCopy } from '../utils/dm/dm-alert-copy';   // ★ 2026-10-24 ② DM 알림 문자 = CT(옛 라우트 인라인 AI)
import { efficacyNote } from '../utils/copy-benefit-detector';
import { getCreditCost } from '../utils/ai-credit-calc';
import { runInCreditBundle } from '../utils/ai-credit-context';
import type { Section } from '../utils/dm/dm-section-registry';
import { selectSampleCustomers, selectSampleCustomerByKey, type SampleCustomerKey } from '../utils/dm/dm-sample-customer';
import { lookupDmRecipientToken, issueDmRecipientTokensBulk, discardDmRecipientTokens, lookupDmShortLink, attachDmTokensToCampaign } from '../utils/dm/dm-recipient-token';
// ★ 2026-07-10 고객사 자체 URL 단축(hlj.kr) — 박성용 신기능(도메인 평판 보호 · 단가 = CREDIT_COST_MAP 'dm-custom-short-link' · 2026-11-17 2크레딧)
import { createCustomShortLink, lookupCustomShortLink, recordCustomShortLinkClick, listCustomShortLinks, setCustomShortLinkActive, ShortLinkSlugTakenError, discardCustomShortLink, upsertDmAliasLink, getDmAliasLink } from '../utils/dm/dm-custom-short-link';
import { validateCustomShortLinkUrl, normalizeCustomLinkTitle, CUSTOM_LINK_DAILY_LIMIT, validateCustomSlug } from '../utils/dm/dm-custom-short-link-core';
import {
  computeDmProgressPct, isDmCompleted, sumSectionClicks,
  sanitizeSectionInteractions, buildDmSectionLabel, dmSectionTypeLabel, summarizeDmResponse,
} from '../utils/dm/dm-tracking';
// ★ CT-08 개별회신번호 — 고객 등록매장 번호(store_phone) 발송 + 미등록 번호 제외(직접발송과 동일 안전망)
import { filterByIndividualCallback, buildCallbackErrorResponse, buildCallbackConfirmResponse } from '../utils/callback-filter';
import { buildCustomerFilter } from '../utils/customer-filter';
import { buildChannelEligibilityWhere } from '../utils/channel-eligibility';
import { createDirectSendCampaign, preFilterRecipientsLikeStaging, countStagingFiltered } from '../utils/direct-send-core';
import { resolveAdGateMode, AdGateMode, gateStaging, sendSpanOf, AdHold } from '../utils/ad-send-gate';   // ★ 2026-11-06 C110 광고 관문 · ★ C113 두 길
import { adGateNotice, AdGateCounts } from '../utils/ad-send-gate-core';
import { DirectSendError } from '../utils/direct-send-spec';
import { getOpt080Number, stripAdPartsDeep } from '../utils/messageUtils';
import { isUuid, OPT080_REQUIRED_TEXT } from '../utils/normalize';
import { canAccessDm, canAccessEveryDm, requireDmAccess, requireAbTestAccess, isDmControlRequest } from '../utils/dm-access';
import { resolveOwnerScope } from '../utils/owner-scope';
// ★ 2026-09-27 한줄로 V2 S5-04 — 고객 범위 SQL CT
import { getOwnerCustomerScopeSql } from '../utils/store-scope';
import { ownerConsentSql, consentWithUnsub } from '../utils/mall-consent';
import { getAvailableVariables } from '../utils/dm/dm-variable-resolver';
import { validateDm } from '../utils/dm/dm-validate';
import { DEFAULT_BRAND_KIT } from '../utils/dm/dm-brand-kit';
import { brandBasicOf, brandFormReload, brandKitOf, brandKitRawOf, brandViewOf, requestBrandActor, requestBrandScope, saveBrand, saveCompanyKitVisual } from '../utils/brand-scope';   // ★ 2026-12-16 C190 브랜드 범위 CT
// ★ 2026-07-21 브랜드 학습 통합 — 회사 기본정보(브랜드명·사업자·업종) CRUD (companies 컬럼, Phase 0 실측)
import { INDUSTRY_CODES, INDUSTRY_LABELS } from '../utils/industry-codes';
import { buildEventPromptBlock, normalizeEventText } from '../utils/event-brief';
// ★ 2026-07-16 M3 — 상품 이미지 후보(네이버 쇼핑 검색 — 원탭 확정 전용) + 행사 URL 본문 수집
import { searchNaverShopCandidates, isNaverShopSearchConfigured } from '../utils/naver-shop-search';
// ★ 2026-09-05 아웃리치 DM noindex(불변 23) — 공개 뷰어가 요청 시각에 회사 id로 판정(저장값 아님 · 기존 발행분 소급)
import { getOutreachContext } from '../utils/sales-outreach-produce';
// ★ 2026-09-06 S5 재료 입구(이미지·행사 텍스트 → 엔진 조립 · 초안 DM)
import { generateFromBuildMaterials, buildGenerateResponse } from '../utils/campaign-quick';
// ★ 2026-09-14 T4 AI 자동제작 v1(materials.version === 1) — 신규 ENV 게이트 · 회사 단위 in-flight 잠금 · 오류 status 매핑
import { isBuildMaterialsV1, aiAutoBuildEnabled, aiAutoBuildErrorResponse, buildInflightKey } from '../utils/ai-auto-build-materials';
import { tryAcquireInflight, releaseInflight, singleFlight, SEND_IN_FLIGHT_MESSAGE } from '../utils/inflight-lock';
import { handleDbMigrationError } from '../utils/db-migration-error';
// ★ 2026-07-14 디자인 4.0 M5 — 행사 → 정예 템플릿 스토리 힌트 (결정적 선택기, design-core)
import { buildEventTemplateHintBlock } from '../utils/design-core/event-package';
// ★ 2026-07-16 자가 호스팅 웹폰트 @font-face 생성 (궁서 폴백 정정)
import { renderSelfHostFontFaceCss } from '../utils/design-core/fonts';
import { insertTestSmsQueue, hasCompanyLineGroup, LINE_GROUP_NOT_SET } from '../utils/sms-queue';
import { getUserTestContacts } from '../utils/test-contact-helper';
import { sanitizeSmsText } from '../utils/auto-notify-message';
import { convertLegacyToSections } from '../utils/dm/dm-legacy-converter';
import { createAbTest, getAbTestByShortCode, listAbTests, updateAbTest, deleteAbTest, startAbTest, pauseAbTest, completeAbTest, aggregateResults, pickVariant, variantToPageId, trackAbTestView, type AbVariantKey } from '../utils/dm/dm-ab-test';
// ★ CT-17: 모바일 DM 빌더는 PRO 이상만 사용 가능
import { requirePlanFeature } from '../utils/plan-guard';
// ★ D216+ 신규 5 AI 모듈 (CT-86 ~ CT-90)
import { applyQuickAction, type QuickActionType } from '../utils/dm/dm-quick-action';
// ★ 2026-06-14 B 인터랙션 엔진 — 제출/추첨/조회/다운로드/사전지정/경품 CT
import {
  submitEventResponse, getResponses, getWinners, getResponseStats, DM_TEST_LINK_MARKER,
  buildResponseExportRows, importPresetWinners,
} from '../utils/dm/dm-interaction';
import { parseWinnerRows } from '../utils/dm/dm-interaction-core';
import { templateOf } from '../utils/dm/dm-template-registry';   // ★ 1206 §26-4
import { templateMaterialsOf, templateQuoteOf, buildTemplateDm, readTemplateCapture, templatePreviewHtml, templateGalleryOf, gallerySetOf, quoteStageOf } from '../utils/dm/dm-template-build';
import { tplRenderOf } from '../utils/dm/dm-template-blocks';
import { dmRecipientLink } from '../utils/dm/dm-recipient-link';   // ★ 1206 §26-5 C-3
import { brandFrameOf, saveBrandFrame, FRAME_FIELDS } from '../utils/dm/dm-brand-frame';
import * as XLSX from 'xlsx';
import { getServePath, parseFitOption } from '../utils/image-serve';

import { publicErrorText, respondUserError } from '../utils/http-error';
import { uploadGuard } from '../utils/http-error';
import { parsePageParams, QUERY_LIMIT_NO_CAP } from '../utils/normalize';   // ★ C105 H4(R59) 주소 · SQL 숫자 값 CT
// ────────────── D216+ 503 안전망 helper (db_alter_safety_net 영구 룰) ──────────────
function isDbMigrationPendingError(err: any): boolean {
  const msg = err?.message || '';
  return msg.includes('column') && msg.includes('does not exist');
}

function send503Migration(res: any, requiredAlter: string) {
  return res.status(503).json({
    success: false,
    error: `DB 마이그레이션 필요: 운영자에게 ${requiredAlter} 실행 요청 의무`,
    code: 'DB_MIGRATION_PENDING',
  });
}


// ============================================================
//  공개 라우터 (인증 불필요 — app.ts에서 helmet 전 마운트)
// ============================================================

export const dmPublicRouter = Router();

// ★ 2026-07-02(5) 본문 파서 — 공개 라우터는 app.ts에서 helmet·전역 express.json() '앞'에 마운트되므로
//   (인라인 스크립트 CSP 때문) 여기 POST(track·event-response·ab track)는 전역 파서를 못 거친다.
//   그 결과 req.body가 비어 비콘의 토큰·anon·scroll·duration이 전부 유실 → 열람 껍데기 행만 쌓이던 결함.
//   라우터 자체 JSON 파서를 붙여 본문을 받게 한다(GET 뷰어는 본문 없어 영향 0).
dmPublicRouter.use(json({ limit: '1mb' }));

// DM 이미지 서빙
dmPublicRouter.get('/images/:companyId/:filename', async (req: Request, res: Response) => {
  const { companyId, filename } = req.params;
  // ★ 2026-09-08 경로 조작 차단 — 인앱 서빙(cdp.ts `/inapp/image/:companyId/:filename`)에는 있고 여기만 없었다.
  //   `.opt`(서빙 변환 캐시) 직접 접근도 이 검사에 함께 걸린다.
  if (!/^[0-9a-f-]{36}$/i.test(companyId)) return res.status(400).send('bad request');
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) return res.status(400).send('bad request');
  const filePath = path.join(DM_IMAGE_DIR, companyId, filename);
  if (!fs.existsSync(filePath)) return res.status(404).send('Not found');
  // ★ 2026-09-08 표시 기준(1400px) 변환본 서빙 — 원본은 그대로 두고 CT가 캐시본을 만든다.
  //   경위 = 2.4MB 원본이 메일에 그대로 실려 나가던 것(utils/image-serve.ts 주석).
  //   변환 불필요·실패 시 CT가 원본 경로를 돌려주므로 이 줄로 이미지가 안 나가는 일은 없다.
  //   `?fit=1x1&bg=<hex>` = 상품 카드가 요청하는 비율 맞춤(형식 위반·미지원 값은 CT가 무시한다).
  // ★ 2026-10-02 하루 캐시(인앱 이미지 서빙 cdp.ts 와 같은 값) — 지시가 없으면 브라우저가 화면을 열 때마다 이미지 전부를 다시 묻는다.
  //   DM 화면 하나가 100장 넘게 한꺼번에 물어 nginx 요청 제한에 걸렸고 고객사 IP 가 차단됐다(B-1002-2).
  //   파일명은 업로드마다 새 UUID 라 같은 주소의 원본이 바뀌지 않는다(`?fit=` 변형은 주소가 다르다). 400·404 응답에는 싣지 않는다.
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(await getServePath(filePath, parseFitOption(req.query)));
});

// ★ 2026-07-16 자가 호스팅 웹폰트 — 발행 뷰어·편집 캔버스·이메일 공용 (구글 CDN 미로드 궁서 폴백 정정).
//   helmet 전 마운트라 CORP/CSP 제약 없음. 편집기(app.hanjul.ai)·이메일 교차 출처 로드 위해 CORS 허용.
const DM_FONT_DIR = path.join(__dirname, '../../assets/dm-fonts');

// @font-face 선언(전 자가호스팅 서체) — url(fonts/…)은 이 CSS(/api/dm/v/fonts.css) 기준 상대 = /api/dm/v/fonts/…
dmPublicRouter.get('/fonts.css', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/css; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(renderSelfHostFontFaceCss('fonts'));
});

// woff2 서빙 — 파일명 화이트리스트(경로 조작 차단) + 장기 캐시(immutable).
dmPublicRouter.get('/fonts/:file', (req: Request, res: Response) => {
  const file = req.params.file;
  if (!/^[a-z0-9-]+\.woff2$/i.test(file)) return res.status(400).send('bad request');
  const filePath = path.join(DM_FONT_DIR, file);
  if (!filePath.startsWith(DM_FONT_DIR) || !fs.existsSync(filePath)) return res.status(404).send('Not found');
  res.setHeader('Content-Type', 'font/woff2');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(filePath);
});

// ★ 2026-07-06 단축링크 리다이렉트 (hlj.kr/<code> → nginx rewrite → /api/dm/v/s/<code>)
//   기존 뷰어 URL로 302만 한다 — 추적·개인화(?r)·발송 로직 무변경(무결 최우선, Harold 확정).
//   만료 토큰 = ?r 없이 공용 렌더로 / 미존재·오류 = 서비스 홈으로. 고객에게 500을 절대 보여주지 않는다.
dmPublicRouter.get('/s/:code', async (req: Request, res: Response) => {
  const base = process.env.HANJUL_BASE_URL || 'https://hanjul.ai';
  try {
    const found = await lookupDmShortLink(req.params.code);
    if (!found) {
      // ★ 2026-07-10 3순위: 고객사 자체 URL 단축(dm_custom_short_links) — 박성용 신기능.
      //   기존 2축(수신자 토큰 → 발행 페이지) miss 후에만 조회 = 기존 링크 동작 무변경.
      //   클릭 집계는 fire-and-forget(실패해도 리다이렉트 무영향). 테이블 미생성/오류 = 홈 폴백(500 노출 0).
      try {
        const custom = await lookupCustomShortLink(req.params.code);
        if (custom) {
          void recordCustomShortLinkClick(custom.id).catch(() => {});
          return res.redirect(302, custom.targetUrl);
        }
      } catch (e: any) {
        console.warn('[DM 커스텀 단축링크] 조회 오류 — 홈으로 폴백:', e?.message);
      }
      return res.redirect(302, base);
    }
    const target = found.expired
      ? `${base}/api/dm/v/dm-${found.dmCode}`
      : `${base}/api/dm/v/dm-${found.dmCode}?r=${found.token}`;
    return res.redirect(302, target);
  } catch (e: any) {
    console.warn('[DM 단축링크] 조회 오류 — 홈으로 폴백:', e?.message);
    return res.redirect(302, base);
  }
});

// DM 뷰어 — 공개 페이지
dmPublicRouter.get('/:code', async (req: Request, res: Response) => {
  try {
    const dm = await getDmByCode(req.params.code);
    if (dm && dm.company_id === getOutreachContext()?.companyId) res.setHeader('X-Robots-Tag', 'noindex, nofollow'); // 아웃리치 DM = noindex(불변 23)
    if (!dm) {
      // ★ 2026-08-06 없는 코드와 **내린 코드**는 고객에게 다른 말을 해야 한다(서수란 접수 — 행사 종료).
      //   이 조회는 404 경로에서만 돈다(정상 열람에는 쿼리가 늘지 않는다).
      //   조회가 실패하면 기존 문구로 떨어진다 — 문구 하나 때문에 뷰어를 죽이지 않는다.
      let stopped = false;
      try { stopped = await isDmStoppedByCode(req.params.code); } catch { /* 기존 문구로 폴백 */ }
      return res
        .status(404)
        .send(renderDmErrorHtml(stopped ? '종료된 페이지입니다.' : '존재하지 않는 DM입니다.'));
    }

    // ★ 2026-07-02 서버측 이중 기록 제거 — 열람 기록은 뷰어 진입 비콘(init) 1곳으로 통일.
    //   (구: 익명 1행 + 토큰 phone 1행 + 클라 비콘 1행 = 열람 1회에 3행·view_count 3배 부풀림)

    // ?r=<token> 수신자별 개인화 (토큰 없음/만료/미마이그레이션 = 공용 fallback, PII 노출 0)
    const rToken = (req.query.r as string) || null;
    if (rToken) {
      try {
        const lookup = await lookupDmRecipientToken(rToken);
        if (lookup && lookup.dmId === dm.id && lookup.companyId === dm.company_id) {
          const custR = await query(
            `SELECT * FROM customers WHERE id = $1::uuid AND company_id = $2::uuid LIMIT 1`,
            [lookup.customerId, dm.company_id],
          );
          if (custR.rows.length > 0) {
            const personalizedHtml = await renderDmViewerHtmlWithCustomer(dm, '/api/dm/v', custR.rows[0], dm.company_id);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.send(personalizedHtml);
          }
        }
      } catch {
        // 토큰 조회 실패(예: 테이블 미마이그레이션) = 공용 렌더로 안전 폴백
      }
    }

    // ★ 2026-07-02(2) 공용 링크(토큰 없음/만료)도 치환 경로(customer=null) — %고객명% 원문 노출 대신 fallback("고객님").
    //   치환 실패(DB 등)면 원문 렌더로 폴백해 뷰어 자체는 살린다.
    let html: string;
    try {
      html = await renderDmViewerHtmlWithCustomer(dm, '/api/dm/v', null, dm.company_id);
    } catch {
      html = renderDmViewerHtml(dm, '/api/dm/v');
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err: any) {
    console.error('[DM뷰어] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    res.status(500).send(renderDmErrorHtml('일시적 오류가 발생했습니다.'));
  }
});

// 열람 추적 API — ★ 2026-07-02 토큰(r) = 추적 1급 키. 서버가 토큰→고객 phone 확정(클라 phone 불신뢰).
dmPublicRouter.post('/:code/track', async (req: Request, res: Response) => {
  try {
    const dm = await getDmTrackTargetByCode(req.params.code); // ★ R115 id·회사만
    if (!dm) return res.status(404).json({ error: 'Not found' });

    const b = req.body || {};
    // ★ 2026-09-06 S4 아웃리치(영업 샘플) DM 열람은 담당자 개인 신호라 ip·user_agent 를 남기지 않는다(횟수·시각·체류만 · 식별자 0)
    const isOutreachDm = !!getOutreachContext() && getOutreachContext()!.companyId === String(dm.company_id);
    const ip = isOutreachDm ? null : (req.ip || req.socket?.remoteAddress || null);
    const ua = isOutreachDm ? null : (req.headers['user-agent'] || null);

    let token: string | null = typeof b.r === 'string' && b.r ? String(b.r).slice(0, 32) : null;
    let phone: string | null = null;
    if (token) {
      try {
        const lookup = await lookupDmRecipientToken(token);
        if (lookup && lookup.dmId === dm.id && lookup.companyId === dm.company_id) {
          const custR = await query(
            `SELECT phone FROM customers WHERE id = $1::uuid AND company_id = $2::uuid LIMIT 1`,
            [lookup.customerId, dm.company_id],
          );
          phone = custR.rows[0]?.phone || null;
        } else {
          token = null; // 다른 DM 토큰/만료 = 익명 취급
        }
      } catch {
        token = null; // 토큰 테이블 미마이그레이션 등 = 익명 폴백 (열람 기록 자체는 유지)
      }
    }
    // 구 링크(?p=phone) 하위호환 — 토큰 확정 실패 시에만 클라 값 사용
    if (!phone && typeof b.phone === 'string' && b.phone) phone = String(b.phone).slice(0, 20);
    // ★ 2026-10-19 B-1014-3② — 테스트 발송 링크(?p=test)는 열람 수에 넣지 않는다(직원 테스트가 열람 · 체류를 쓰던 구멍)
    if (!token && phone === DM_TEST_LINK_MARKER) return res.json({ ok: true, test: true });

    await trackDmView({
      dmId: dm.id,
      companyId: dm.company_id,
      phone,
      recipientToken: token,
      anonymousId: typeof b.anon === 'string' && b.anon ? b.anon : null,
      pageReached: b.page_reached,
      totalPages: b.total_pages,
      durationDelta: b.duration,
      maxScrollPct: b.max_scroll_pct,
      sectionDelta: b.section_interactions,
      isInit: b.init === 1 || b.init === true,
      // ★ 2026-07-15 유입원(공용 링크 slug) — 뷰어 ?src= 비콘 동봉값. 정규화·격리는 trackDmView가 담당
      entrySource: typeof b.src === 'string' && b.src ? b.src : null,
      ip,
      userAgent: ua,
    });
    res.json({ ok: true });
  } catch (err: any) {
    if (isDbMigrationPendingError(err)) {
      return send503Migration(res, 'dm_views ALTER(recipient_token/anonymous_id/max_scroll_pct)');
    }
    console.error('[DM추적] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    res.status(500).json({ error: 'Internal error' });
  }
});

// ============================================================
//  인증 라우터 (한줄로 authenticate)
// ============================================================

export const dmRouter = Router();

/** ★ 2026-11-29 라우트 처리 함수에 이름을 붙여 내보낸다(몸은 라우트 자리 그대로) — Team 다리 만들기(utils/team-produce.ts)가 같은 함수를 부른다(utils/reply-capture.ts) */
export const dmHandlers = {} as Record<
  'oneShotGenerate' | 'winnersImport' | 'tplRender' | 'templates' | 'templateQuote' | 'templateBuild' | 'templateCapture' | 'templatePreview' | 'brandFrameGet' | 'brandFramePut',
  (req: any, res: any) => Promise<unknown>
>;
dmRouter.use(authenticate);
// ★ CT-17: mobile_dm 요금제 게이팅 (PRO+) — 인증 직후 전 라우트 적용
// ★ 2026-10-24 ③ 끄기(중지 · 삭제 · A/B 멈춤 · 종료 · 단축 링크 끄기)는 연다 — 만료 뒤에도 발행한 행사를 멈출 수 있게
dmRouter.use(requirePlanFeature('mobile_dm', { except: isDmControlRequest }));

// 이미지 업로드 (5MB, JPG/PNG/WebP) — ★ 2026-10-19 B-1017-1④ 처리기 = utils/dm/dm-image-upload(이메일 입구와 공용 · 동작 그대로)
// POST /api/dm/upload-image
dmRouter.post('/upload-image', (req: any, res: any) => handleDmImageUpload(req, res));

// GET /api/dm — 목록
dmRouter.get('/', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    // ★ 2026-07-14 사용자별 노출(서수란 신고): 관리자=회사 전체, 일반 사용자=본인 생성분만.
    const isDmAdmin = req.user?.userType === 'company_admin' || req.user?.userType === 'super_admin';
    // ★ 2026-10-01 AI 영업 회사(mobile 계정)만 — 삭제·만료로 파기된 영업 건이 만든 DM(이미지 깨진 「중지」 카드)을 목록에서 뺀다.
    //   다른 고객사는 false 라 목록 SQL 이 글자 그대로다(판정 = utils/sales-outreach-dm-ownership.ts).
    const hidePurgedOutreach = String(companyId) === getOutreachContext()?.companyId;
    const list = await getDmList(companyId, isDmAdmin ? null : req.user?.userId, { hidePurgedOutreach });
    return res.json(list);
  } catch (err: any) {
    console.error('[DM목록] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// POST /api/dm — 생성
dmRouter.post('/', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId || !userId) return res.status(403).json({ error: '권한이 필요합니다.' });
    if (!req.body.title?.trim()) return res.status(400).json({ error: '제목을 입력해주세요.' });
    const dm = await createDm(companyId, userId, req.body);
    return res.json(dm);
  } catch (err: any) {
    console.error('[DM생성] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// ============================================================
// ★ 2026-07-10 고객사 자체 URL 단축 (hlj.kr) — 박성용 신기능
//   외부 MDM 등 고객사 URL → hlj.kr/<code> 발급 + 클릭 집계. AI 호출 0 — 가치 과금(인프라 서빙+추적).
//   ★ 2026-09-16 한글 주소 지정 + 20크레딧(박성용 접수 · Harold 확정) — 주소를 비우면 종전 난수다.
//   도메인 평판 보호 = dm-custom-short-link-core 검증(오픈 리다이렉터 차단) + 일일 상한 + 비활성 토글.
//   ('/:id'보다 먼저 등록 — 경로 캡처 방지)
// ============================================================

// GET /api/dm/short-links — 내 단축 링크 목록
dmRouter.get('/short-links', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const links = await listCustomShortLinks(companyId, resolveOwnerScope(req));   // ★ 2026-10-24 ⑫ 담당자 = 본인 것만
    const base = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');
    return res.json({
      success: true,
      links: links.map((l) => ({ ...l, shortUrl: base ? `${base}/${l.code}` : null })),
      dailyLimit: CUSTOM_LINK_DAILY_LIMIT,
    });
  } catch (err: any) {
    const msg = err?.message || '';
    if (msg.includes('does not exist') && (msg.includes('relation') || msg.includes('column'))) {
      return res.status(503).json({ success: false, error: '단축 URL 기능을 준비 중입니다. 잠시 후 다시 시도해 주세요.', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[커스텀 단축링크 목록] 오류:', msg);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// POST /api/dm/short-links — 단축 링크 생성 (단가는 CREDIT_COST_MAP 원장 — 발급 성공 후 멱등 차감)
dmRouter.post('/short-links', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId || !userId) return res.status(403).json({ error: '권한이 필요합니다.' });

    const base = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');
    if (!base) return res.status(400).json({ error: '단축 도메인이 설정되지 않았습니다. 운영자에게 문의해주세요.' });

    // 도메인 평판 보호 — 검증 실패 = 사용자 문구 그대로 400 (크레딧 차감 전)
    const v = validateCustomShortLinkUrl(req.body?.url);
    if (!v.ok || !v.url) return res.status(400).json({ error: v.reason || '올바른 URL이 아닙니다.' });
    const title = normalizeCustomLinkTitle(req.body?.title);

    // ★ 2026-09-16 한글 주소(사용자 지정 slug) — 박성용 접수. 비우면 종전 난수다.
    //   검증은 **발행 DM 별칭과 같은 함수**(validateCustomSlug) — 두 입구가 다른 규칙을 갖게 두지 않는다.
    //   실패도 크레딧 차감 전이라 과금 0.
    const rawSlug = typeof req.body?.slug === 'string' ? req.body.slug.trim() : '';
    let slug: string | null = null;
    if (rawSlug) {
      const s = validateCustomSlug(rawSlug);
      if (!s.ok || !s.slug) return res.status(400).json({ error: s.reason || '주소로 쓸 수 없는 문구입니다.' });
      slug = s.slug;
    }

    // 크레딧 — 사전 확인 → 발급 성공 → 멱등 차감(키=링크 id). 발급 실패/상한 초과 시 미차감.
    //   일일 상한 판정은 CT의 INSERT 단문에 결합(선-카운트 TOCTOU 정정 — Codex 지적).
    //   ★ 2026-10-25 성공 뒤 차감 한 규칙(D1 A) — 동시 소진 402 · 원장 쓰기 실패 503 = 만든 링크를 거둔다(무과금 링크 0).
    const cost = getCreditCost('dm-custom-short-link');
    await checkCredit(companyId, cost);
    const link = await createCustomShortLink({ companyId, userId, targetUrl: v.url, title, slug });
    if (!link) {
      return res.status(429).json({ error: `단축 링크는 하루 ${CUSTOM_LINK_DAILY_LIMIT}건까지 생성할 수 있습니다.` });
    }
    // ★ 2026-10-25 성공 뒤 차감 한 규칙(D1 A) — 동시 소진(402) · 원장 쓰기 실패(503) = 방금 만든 링크를 거두고 결과를 건네지 않는다
    await settleOrUndo({
      settle: {
        companyId, cost, source: 'dm-custom-short-link', createdBy: userId,
        idempotencyKey: `dm-custom-short-link:${link.id}`,
      },
      undo: async () => { await discardCustomShortLink(companyId, link.id); },
      what: '단축 링크',
    });

    return res.json({ success: true, link: { ...link, shortUrl: `${base}/${link.code}` } });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ error: err.message, code: 'INSUFFICIENT_CREDIT' });
    }
    if (respondUserError(res, err)) return;
    // ★ 2026-09-16 지정 주소 선점 — 차감 전에 던져지므로 과금 0. 화면이 그 칸만 다시 받게 코드를 함께 준다.
    if (err instanceof ShortLinkSlugTakenError) {
      return res.status(409).json({ error: err.message, code: 'SHORT_LINK_SLUG_TAKEN' });
    }
    const msg = err?.message || '';
    if (msg.includes('does not exist') && (msg.includes('relation') || msg.includes('column'))) {
      return res.status(503).json({ success: false, error: '단축 URL 기능을 준비 중입니다. 잠시 후 다시 시도해 주세요.', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[커스텀 단축링크 생성] 오류:', msg);
    return res.status(500).json({ error: publicErrorText(err, '서버 오류') });
  }
});

// PATCH /api/dm/short-links/:linkId — 활성/비활성 토글 (비활성 = 즉시 홈 폴백, 오염/오발급 대응)
dmRouter.patch('/short-links/:linkId', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!isUuid(req.params.linkId)) return res.status(400).json({ error: '올바르지 않은 링크 ID입니다.' });
    const isActive = req.body?.isActive === true;
    const link = await setCustomShortLinkActive(companyId, req.params.linkId, isActive, resolveOwnerScope(req));   // ★ 2026-10-24 ⑫
    if (!link) return res.status(404).json({ error: '링크를 찾을 수 없습니다.' });
    const base = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');
    return res.json({ success: true, link: { ...link, shortUrl: base ? `${base}/${link.code}` : null } });
  } catch (err: any) {
    console.error('[커스텀 단축링크 토글] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// DM 소유 가드 = utils/dm-access.ts(canAccessDm · requireDmAccess) — ★ 2026-09-27 한줄로 V2 R117 CT로 옮겼다(라우트 인라인 정의 0).

// ============================================================
// ★ 2026-07-15 발행 DM 한글 주소 별칭 (Harold 확정 — 이새 vo.la/반짝이새_07 사례)
//   발행 공용 링크에 한글 slug 별칭(hlj.kr/반짝세일_07) — 무료·DM당 1개(기존 랜덤 코드는 그대로 유효).
//   target에 ?src=<slug>를 저장해 리다이렉트 무변경으로 유입원이 뷰어 비콘까지 흐른다.
// ============================================================

const ALIAS_MIGRATION_MSG = 'DB 마이그레이션 필요: 운영자에게 dm_custom_short_links(dm_page_id)/dm_views(entry_source) ALTER 실행을 요청해주세요.';

function isMissingDbObject(err: any): boolean {
  const msg = String(err?.message || '');
  return msg.includes('does not exist') && (msg.includes('relation') || msg.includes('column'));
}

// GET /api/dm/:id/alias — 현재 한글 주소(없으면 alias:null)
dmRouter.get('/:id/alias', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!isUuid(req.params.id)) return res.status(400).json({ error: '올바르지 않은 DM ID입니다.' });
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '본인이 생성한 DM만 접근할 수 있습니다.' });
    }
    const base = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');
    const alias = await getDmAliasLink(req.params.id, companyId);
    return res.json({
      success: true,
      alias: alias ? { ...alias, shortUrl: base ? `${base}/${alias.code}` : null } : null,
    });
  } catch (err: any) {
    if (isMissingDbObject(err)) {
      return res.status(503).json({ success: false, error: ALIAS_MIGRATION_MSG, code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[DM 한글주소 조회] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// POST /api/dm/:id/alias — 한글 주소 생성/변경 { slug } (무료 — 발행된 DM만)
dmRouter.post('/:id/alias', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId || !userId) return res.status(403).json({ error: '권한이 필요합니다.' });
    if (!isUuid(req.params.id)) return res.status(400).json({ error: '올바르지 않은 DM ID입니다.' });
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '본인이 생성한 DM만 접근할 수 있습니다.' });
    }
    const base = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');
    if (!base) return res.status(400).json({ error: '단축 도메인이 설정되지 않았습니다. 운영자에게 문의해주세요.' });

    const v = validateCustomSlug(req.body?.slug);
    if (!v.ok || !v.slug) return res.status(400).json({ error: v.reason || '올바른 주소가 아닙니다.' });

    const d = await query(`SELECT short_code, title FROM dm_pages WHERE id = $1::uuid AND company_id = $2::uuid LIMIT 1`, [req.params.id, companyId]);
    if (d.rows.length === 0) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    const dmShortCode = d.rows[0].short_code ? String(d.rows[0].short_code) : '';
    if (!dmShortCode) return res.status(400).json({ error: '발행된 DM만 한글 주소를 만들 수 있습니다. 먼저 발행해주세요.' });

    // 뷰어 직링크(리다이렉트 1홉) + 유입원 태그 — 비콘이 ?src를 실어 링크별 추적
    const viewerBase = String(process.env.HANJUL_BASE_URL || 'https://hanjul.ai').replace(/\/+$/, '');
    const targetUrl = `${viewerBase}/api/dm/v/dm-${dmShortCode}?src=${encodeURIComponent(v.slug)}`;

    const alias = await upsertDmAliasLink({
      companyId, userId, dmPageId: req.params.id, slug: v.slug, targetUrl,
      title: normalizeCustomLinkTitle(d.rows[0].title),
    });
    if (!alias) {
      return res.status(409).json({ error: '이미 사용 중인 주소입니다. 다른 문구를 입력해주세요.' });
    }
    return res.json({ success: true, alias: { ...alias, shortUrl: `${base}/${alias.code}` } });
  } catch (err: any) {
    if (isMissingDbObject(err)) {
      return res.status(503).json({ success: false, error: ALIAS_MIGRATION_MSG, code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[DM 한글주소 생성] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// GET /api/dm/:id/public-link-stats — 기본형(공용 링크) 추적: 클릭 → 열람 → 유니크 → 스크롤·체류 + 일별 추이
//   개인화 발송 추적(recipients-tracking)과 분리된 두 번째 축 (Harold 확정 2026-07-15).
dmRouter.get('/:id/public-link-stats', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!isUuid(req.params.id)) return res.status(400).json({ error: '올바르지 않은 DM ID입니다.' });
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '본인이 생성한 DM만 접근할 수 있습니다.' });
    }
    const base = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');

    const d = await query(`SELECT short_code FROM dm_pages WHERE id = $1::uuid AND company_id = $2::uuid LIMIT 1`, [req.params.id, companyId]);
    if (d.rows.length === 0) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    const dmShortCode = d.rows[0].short_code ? String(d.rows[0].short_code) : '';

    const alias = await getDmAliasLink(req.params.id, companyId);

    // 공용(비개인화 = 익명) 열람 전체 — 수신자 토큰/phone 매칭이 없는 행
    const totals = await query(
      `SELECT COUNT(*)::int AS views,
              COUNT(DISTINCT anonymous_id) FILTER (WHERE anonymous_id IS NOT NULL)::int AS unique_visitors,
              COALESCE(SUM(open_count), 0)::int AS opens,
              AVG(max_scroll_pct)::numeric(5,1) AS avg_scroll_pct,
              AVG(duration_seconds)::numeric(10,0) AS avg_duration_seconds
         FROM dm_views
        WHERE dm_id = $1::uuid AND company_id = $2::uuid
          AND recipient_token IS NULL AND phone IS NULL`,
      [req.params.id, companyId],
    );

    // 유입 링크별 분해 (entry_source = 공용 링크 slug)
    const bySource = await query(
      `SELECT entry_source,
              COUNT(*)::int AS views,
              COUNT(DISTINCT anonymous_id) FILTER (WHERE anonymous_id IS NOT NULL)::int AS unique_visitors,
              COALESCE(SUM(open_count), 0)::int AS opens,
              AVG(max_scroll_pct)::numeric(5,1) AS avg_scroll_pct,
              AVG(duration_seconds)::numeric(10,0) AS avg_duration_seconds
         FROM dm_views
        WHERE dm_id = $1::uuid AND company_id = $2::uuid AND entry_source IS NOT NULL
        GROUP BY entry_source
        ORDER BY views DESC`,
      [req.params.id, companyId],
    );

    // 최근 14일 일별 추이 (공용 열람)
    const daily = await query(
      `SELECT to_char((viewed_at AT TIME ZONE 'Asia/Seoul')::date, 'MM-DD') AS day,
              COUNT(*)::int AS views
         FROM dm_views
        WHERE dm_id = $1::uuid AND company_id = $2::uuid
          AND recipient_token IS NULL AND phone IS NULL
          AND viewed_at >= NOW() - INTERVAL '14 days'
        GROUP BY (viewed_at AT TIME ZONE 'Asia/Seoul')::date
        ORDER BY (viewed_at AT TIME ZONE 'Asia/Seoul')::date`,
      [req.params.id, companyId],
    );

    return res.json({
      success: true,
      alias: alias ? { ...alias, shortUrl: base ? `${base}/${alias.code}` : null } : null,
      publicUrl: dmShortCode && base ? `${base}/${dmShortCode}` : null,
      totals: totals.rows[0] || null,
      bySource: bySource.rows,
      daily: daily.rows,
    });
  } catch (err: any) {
    if (isMissingDbObject(err)) {
      return res.status(503).json({ success: false, error: ALIAS_MIGRATION_MSG, code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[DM 공용링크 추적] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// GET /api/dm/:id — 상세
dmRouter.get('/:id', async (req: any, res: any, next: any) => {
  // ★ 2026-07-02: uuid 아닌 경로('/overview'·'/brand-kit' 등 뒤에 등록된 정적 GET)가
  //   '/:id'에 가로채여 500 나던 결함 — uuid 형식이 아니면 다음 라우트로 넘긴다.
  if (!isUuid(req.params.id)) return next();
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '본인이 생성한 DM만 접근할 수 있습니다.' });
    }
    const dm = await getDmDetail(req.params.id, companyId);
    if (!dm) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    return res.json(dm);
  } catch (err: any) {
    console.error('[DM상세] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// PUT /api/dm/:id — 수정
dmRouter.put('/:id', async (req: any, res: any, next: any) => {
  if (!isUuid(req.params.id)) return next(); // '/brand-kit' 등 정적 PUT 가로채기 차단
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '본인이 생성한 DM만 수정할 수 있습니다.' });
    }
    // ★ 2026-10-19 B-1014-3⑤ — 발행 중(라이브) DM 저장 = 첫 발행 관문 앞 두 칸(링크 결함 · 채울 자리)을 저장될 모습으로 본다
    //   (옛: 게이트 없이 라이브 주소에 바로 썼다 · 발행은 막는 결함이 저장으로는 받는 사람에게 나갔다). 관문 판정 = 발행과 같은 CT.
    const curDm = await getDmDetail(req.params.id, companyId);
    if (!curDm) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    // ★ 2026-10-25 원장 #69 — 저장될 모습에 추첨 블록이 둘 이상이면 저장하지 않는다(발행 · 편집기와 같은 판정)
    {
      const pickBody = (k: string) => (req.body && req.body[k] !== undefined ? req.body[k] : curDm[k]);
      const wide = dmWideOneOverflow(flatSectionsOfBody({ pages: pickBody('pages'), sections: pickBody('sections') }));
      if (wide) return res.status(400).json({ error: dmWideOneError(wide), code: 'DM_WIDE_ONE' });
    }
    if (curDm.status === 'published') {
      const pick = (k: string) => (req.body && req.body[k] !== undefined ? req.body[k] : curDm[k]);
      // ★ 2026-10-24 ⑮ 관문이 고객 화면도 그려 보므로 지금 DM 전체(제목 · 꼴 · 브랜드)에 바뀔 칸만 얹어 넘긴다
      const block = dmPublishStaticBlock({ ...curDm, sections: pick('sections'), pages: pick('pages'), header_data: pick('header_data'), footer_data: pick('footer_data') } as any);
      if (block) return res.status(409).json({ error: `보내진 DM 이라 바로 반영하지 않았어요. ${block.error}`, code: block.code });
    }
    const baseVersion = typeof req.body?.base_version === 'string' && /^[0-9a-f]{32}$/.test(req.body.base_version) ? req.body.base_version : undefined;
    const updated = await updateDm(req.params.id, companyId, req.body, { baseVersion });
    if (!updated) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    return res.json(updated);
  } catch (err: any) {
    // ★ 2026-10-19 B-1014-3⑨ — 늦게 닿은 옛 저장(판 다름) = 409 · 지금 판을 돌려준다(화면이 마지막 내용으로 한 번 다시 보낸다)
    if (err instanceof DmStaleSaveError) return res.status(409).json({ error: '더 새로 저장된 내용이 있어요.', code: 'STALE_SAVE', current_version: err.currentVersion });
    console.error('[DM수정] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// DELETE /api/dm/:id — 삭제
dmRouter.delete('/:id', async (req: any, res: any, next: any) => {
  if (!isUuid(req.params.id)) return next(); // 정적 DELETE 경로 가로채기 차단
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '본인이 생성한 DM만 삭제할 수 있습니다.' });
    }
    const ok = await deleteDm(req.params.id, companyId);
    if (!ok) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[DM삭제] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// POST /api/dm/:id/clone — 복제 (AI 호출 0 = 크레딧 차감 없음)
dmRouter.post('/:id/clone', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId || !userId) return res.status(403).json({ error: '권한이 필요합니다.' });
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, userId))) {
      return res.status(403).json({ error: '본인이 생성한 DM만 복제할 수 있습니다.' });
    }
    const cloned = await cloneDm(req.params.id, companyId, userId);
    if (!cloned) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    return res.json({ success: true, dm: cloned });
  } catch (err: any) {
    console.error('[DM복제] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// ★ 2026-09-27 만들기 개편 S9 — GET /api/dm/:id/publish-quote?via=send|publish — 발행비 선견적(표시용).
//   누르는 순간의 판정은 각 라우트가 다시 한다(값이 다르면 화면이 다시 확인받는다 · 설계서 불변 5). 차감 0.
dmRouter.get('/:id/publish-quote', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const via = req.query?.via === 'publish' ? 'publish' : 'send';
    const q = await quoteDmPublishFee(companyId, req.params.id, via);
    return res.json({ success: true, via, ...q });
  } catch (err: any) {
    console.error('[DM 발행 선견적] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '발행비를 계산하지 못했어요.' });
  }
});

// ★ 2026-09-27 만들기 개편 S10 — POST /api/dm/:id/render-preview — 무저장 미리보기(수정 화면 가운데 휴대폰·PC).
//   소유를 확인한 행 위에 요청 본문(sections·pages·layout_mode·settings·brand_kit·title)을 **메모리에서만** 덮어
//   기존 렌더 함수(`renderDmViewerHtmlWithCustomer` = 공개 뷰어와 같은 함수)에 넘긴다. 렌더러·DB 무변경(설계서 불변 1).
//   발행된 DM 을 고치는 중에도 라이브 주소를 덮지 않고 미리 본다(자동 저장은 발행분을 덮지 않는다).
dmRouter.post('/:id/render-preview', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const dm = await getDmDetail(req.params.id, companyId);
    if (!dm) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    const b = req.body || {};
    const merged: any = { ...dm };
    if (Array.isArray(b.sections)) merged.sections = b.sections;
    if (Array.isArray(b.pages)) merged.pages = b.pages;
    if (b.layout_mode === 'scroll' || b.layout_mode === 'slides') merged.layout_mode = b.layout_mode;
    if (b.settings && typeof b.settings === 'object' && !Array.isArray(b.settings)) merged.settings = b.settings;
    if (b.brand_kit && typeof b.brand_kit === 'object' && !Array.isArray(b.brand_kit)) merged.brand_kit = b.brand_kit;
    if (typeof b.title === 'string') merged.title = b.title.slice(0, 200);
    const sampleKey: SampleCustomerKey = (b.sample_key || 'vip') as SampleCustomerKey;
    const sample = await selectSampleCustomerByKey(companyId, sampleKey, req.user?.userId);
    const html = await renderDmViewerHtmlWithCustomer(merged, '/api/dm/v', sample.data, companyId);
    return res.json({ success: true, html });
  } catch (err: any) {
    console.error('[DM 무저장 미리보기] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '미리보기를 그리지 못했어요.' });
  }
});

// POST /api/dm/:id/publish — 발행
// ★ 2026-09-27 한줄로 V2 R117 — 아래 `requireDmAccess` = 소유 가드(담당자는 본인 DM만 · 관리자 = 회사 전체). 옛: 이 20개 라우트는 회사 조건만.
dmRouter.post('/:id/publish', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    // ★ 2026-10-04 플래너 보강 B4 — 본문은 발행 코어 CT(utils/dm/dm-publish-core.ts)로 옮겼다(동작 무변경).
    //   발행의 문이 둘(편집기 발행 · 플래너 행사 승인)이라 차단 판정 · 단가 분기 · 경품 동기화 · 차감을 한 함수가 소유한다.
    const r = await publishDmCore({
      companyId,
      dmId: req.params.id,
      userId: req.user?.userId || null,
      expectedFee: typeof req.body?.expected_fee === 'number' ? req.body.expected_fee : undefined,
      validationOverride: req.body?.validation_override || null,
    });
    if (!r.ok) {
      if (r.code === 'PUBLISH_FEE_REQUIRED') return res.status(r.status).json({ error: r.error, code: r.code, ...(r.extra || {}) });
      return res.status(r.status).json(r.code ? { error: r.error, code: r.code, ...(r.items ? { items: r.items } : {}) } : { error: r.error });
    }
    return res.json({ short_code: r.shortCode, short_url: r.shortUrl });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) {
      return res.status(402).json({ error: err.message, code: 'INSUFFICIENT_CREDIT' });
    }
    if (respondUserError(res, err)) return;
    console.error('[DM발행] 오류:', err.message);
    return res.status(500).json({ error: '서버 오류' });
  }
});

// ============================================================
// ★ 2026-08-06 발행 중지 / 재개 (서수란 접수 "모바일DM 관리에 대한 정지 버튼 생성 요청")
//   업체 사정(행사 종료 등)으로 발행한 DM에 고객이 접속하지 못하게 막는다.
//   **삭제가 아닌 이유는 접수 그대로다** — 삭제하면 열람·발송 이력이 CASCADE로 함께 사라진다.
//   뷰어는 손대지 않는다: `getDmByCode`가 이미 `status='published'`만 열기 때문에
//   상태를 옮기는 것만으로 즉시 차단된다. 전이 자체는 `dm-builder` CT의 조건부 UPDATE 한 문장.
// ============================================================

// POST /api/dm/:id/stop — 발행 중지
dmRouter.post('/:id/stop', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    }
    // ★ 2026-08-06 판정은 UPDATE 한 문장이 한다(Codex 3R high). ★ 2026-08-08 사유도 그 문장의
    //   같은 스냅샷이 돌려준다(4R medium) — 따로 조회하면 경합 시 엉뚱한 원인을 지목한다.
    const { row, block } = await stopDm(req.params.id, companyId);
    // 0행 = 바뀐 것이 없다 — 성공이라 답하지 않고, 전이 문장이 판정한 사유를 그대로 알린다.
    if (!row) {
      return res.status(block === 'not_found' ? 404 : 409).json({
        error: DM_TRANSITION_BLOCK_MESSAGES[block || 'race'],
        code: block === 'ab_running' ? 'DM_STOP_BLOCKED' : 'DM_NOT_PUBLISHED',
      });
    }
    return res.json({ success: true, status: row.status, short_code: row.short_code });
  } catch (err: any) {
    console.error('[DM중지] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// POST /api/dm/:id/resume — 재개
dmRouter.post('/:id/resume', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    }
    // ★ 2026-08-06 이미 추첨이 끝난 행사는 재개하지 않는다(Codex 2R high) — 응모 폼이 다시 열리는데
    //   그 응모는 **당첨될 수 없다**(추첨은 1회뿐이고 `dm_draw_runs`가 있으면 재추첨 대상에서 영구 제외된다).
    //   판정은 UPDATE 안에 있다(3R high — 밖에 두면 조회와 UPDATE 사이에 워커가 추첨을 claim한다).
    const { row, block } = await resumeDm(req.params.id, companyId);
    if (!row) {
      // 사유는 전이 문장의 같은 스냅샷이 판정했다(2026-08-08, 4R medium) — 별도 조회 없음.
      return res.status(block === 'not_found' ? 404 : 409).json({
        error: DM_TRANSITION_BLOCK_MESSAGES[block || 'race'],
        code: block === 'drawn' ? 'DM_RESUME_BLOCKED' : 'DM_NOT_STOPPED',
      });
    }
    // 재개는 발행비를 다시 받지 않는다 — 이미 발행된 문서의 상태를 되돌리는 것이라
    //   `publishDm`(단축코드 발급·과금 멱등)을 지나지 않는다. 주소도 그대로다.
    return res.json({ success: true, status: row.status, short_code: row.short_code });
  } catch (err: any) {
    console.error('[DM재개] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '서버 오류' });
  }
});

// ============================================================
//  AI 엔진 5종 (D125 §9)
// ============================================================

// ★ D216+ POST /api/dm/ai/one-shot-generate — 자연어 OR 시나리오 → 완성된 sections[] 통합 생성
// ★ 2026-10-10 한 줄 묻기(설계서 docs/2026-10-10-oneline-ask-design.md §3-2) — DM 한 줄 질문의 답(AI 0 · 차감 0). 문 = dmRouter(모바일 DM 요금제).
dmRouter.post('/one-line/ask', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const { oneLineAskEnabled } = await import('../utils/one-line-facts');
    const { buildContentAsk, parseAskLine, LINE_ASK_DISABLED } = await import('../utils/one-line-ask');
    const { resolveOwnerScope } = await import('../utils/owner-scope');
    if (!oneLineAskEnabled(companyId)) return res.status(404).json(LINE_ASK_DISABLED);
    if (!parseAskLine(req.body)) return res.status(400).json({ success: false, error: '물어볼 내용을 한 줄로 적어 주세요.' });
    return res.json({ success: true, answer: await buildContentAsk(companyId, req.user?.userId, 'dm', resolveOwnerScope(req)) });
  } catch (err: any) {
    console.error('[DM one-line ask] 오류:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '답을 준비하지 못했어요. 잠시 뒤 다시 물어봐 주세요.' });
  }
});

dmRouter.post('/ai/one-shot-generate', singleFlight('dm-generate', dmHandlers.oneShotGenerate = async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    let prompt: string = (req.body?.prompt || '').toString().trim();
    const scenario: string | undefined = req.body?.scenario;
    const brandName: string | undefined = req.body?.brand_name;
    // ★ 2026-07-07(4) 행사 캠페인 — 행사 원문 단독 입력도 생성 가능. 브리프 블록을 프롬프트에 합성
    //   (parsePrompt가 원문 기재 혜택을 spec.benefit으로 추출 → 기재 혜택만 카피에 반영되는 기존 경로 그대로).
    let eventText = req.body?.event_text ? normalizeEventText(req.body.event_text) : '';

    // ★ 2026-09-14 T4 AI 자동제작 v1(materials.version === 1 · 설계서 §6-5 · §6-7) — 신규 ENV(AI_AUTO_BUILD_COMPANY_IDS · 비면 403) AND · 회사 단위 in-flight 409 ·
    //   판정(정규화·게이트·몰 재조회·견적 결박) → checkCredit 순서는 오케스트레이터가 소유 · 오류는 AiAutoBuildError.status 그대로 → 402 잔액 → 503 마이그레이션 → 500 · 몰 자동 첨부 0.
    if (req.body?.materials && isBuildMaterialsV1(req.body.materials)) {
      if (!aiAutoBuildEnabled(companyId)) return res.status(403).json({ success: false, error: '이 기능은 아직 열리지 않았습니다.', code: 'FEATURE_DISABLED' });
      const lockKey = buildInflightKey(companyId);
      if (!tryAcquireInflight(lockKey)) return res.status(409).json({ success: false, error: '지금 만드는 중이에요. 완성되면 이어서 진행해 주세요.', code: 'IN_FLIGHT' });
      try {
        const r = await generateFromBuildMaterials({ companyId, userId: req.user?.userId, materials: req.body.materials, industry: typeof req.body?.industry === 'string' ? req.body.industry : null, channel: 'dm' });
        return res.json({ success: true, data: buildGenerateResponse(r) });
      } catch (err: any) {
        const mapped = aiAutoBuildErrorResponse(err);
        if (mapped) return res.status(mapped.status).json(mapped.body);
        if (respondUserError(res, err)) return;   // ★ 2026-10-25 원장 쓰기 실패 = 503(성공 뒤 차감 한 규칙)
        if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
        if (handleDbMigrationError(err, res, 'dm_pages')) return;
        console.error('[DM AI one-shot-generate build-v1] 오류:', err?.message);
        return res.status(500).json({ success: false, error: '재료로 시안을 만들지 못했습니다. 잠시 후 다시 시도해주세요.' });
      } finally { releaseInflight(lockKey); }
    }

    // ★ 2026-10-25 원장 #104 — 재료로 만들기 = v1 한 길(만들기 화면 · 편집기 패널은 그 화면으로 간다). 옛 v0 갈래(영업용 채우기 · 견적 결박 0)는 지웠다 · 열린 옛 화면 = 400
    if (req.body?.materials) return res.status(400).json({ success: false, error: '화면을 새로 고친 뒤 다시 만들어 주세요.', code: 'MATERIALS_INVALID' });

    // ★ 2026-10-05 한줄로 시그니처(설계서 §5) — 한 줄 입구(one_line:true)만 해당한다. 빠른 시작 · 행사 원문 · 편집기 요청은 지금 그대로.
    //   스위치 켠 회사면 한 줄을 **사용자 원문(event_text)** 으로 옮긴다 — 출구 가드 근거가 parsePrompt 요약(자기 참조 · dm-ai.ts:480)이 아니라
    //   사용자 글자가 된다. 칸에 적은 답(facts)은 [혜택] 줄로 붙인다(원스텝 원문 직렬화와 같은 라벨). 스위치 밖인데 답이 오면 400(조용히 버리지 않는다).
    const oneLineReq = req.body?.one_line === true;
    const lineOn = oneLineReq;
    // ★ 2026-10-17 한 줄 단계 모달 — `steps` 칸이 온 요청만(스위치 = 한 줄 보강 스위치 안에서만) · 답 칸 모양이 달라 혜택은 단계 답에서 읽는다
    const rawLine = prompt;
    const stepsNow = Date.now();
    const stepsReads = oneLineReq ? sanitizeLineReads(req.body?.read_texts) : undefined;
    const steps = oneLineReq
      ? prepareLineStepsRequest(req.body, companyId, rawLine, stepsReads === 'invalid' ? undefined : stepsReads, stepsNow, lineOn)
      : undefined;
    if (isLineStepsReqError(steps)) return res.status(steps.status).json({ success: false, error: steps.error, code: steps.code });
    // 단계 요청은 결과 화면 착지 경로만(서버 초안 → 차감 → 낸 것만 건넨다 · 미과금 결과 0 · 10-10 계약 그대로)
    if (steps && req.body?.land !== 'result') return res.status(400).json({ success: false, error: '단계에서 받은 답을 다시 확인해 주세요.', code: 'LINE_STEPS_INVALID' });
    // ★ 2026-10-24 세 채널 구조체크 ⑧ — 한 줄 요청은 단계(한줄 CT 요리 주문 runLineCookOrder) 한 길이다. 옛 1005 · 1010 갈래(묻는 창 · 시도 토큰 돈 순서)는 지웠다
    //   (그 갈래 결과는 구성 · 재료 판 · 질문표 · 효능 판정을 안 지났고 돈 순서가 요리 주문 밖에 한 벌 더 있었다). 열린 옛 화면 = 400 · 새로 고치면 단계로 간다.
    if (oneLineReq && !steps) return res.status(400).json({ success: false, error: '화면을 새로 고친 뒤 한 줄을 다시 넣어 주세요.', code: 'LINE_STEPS_REQUIRED' });
    // ★ 2026-10-17 템플릿 캠페인 — 템플릿 칸이 온 단계 요청만(스위치 = 한 줄 단계 스위치 안에서만 · 밖인데 오면 400 · 조용히 버리지 않는다)
    const tplSel = steps && steps.body.template ? steps.body.template : null;
    const tplDef = tplSel ? getLineTemplate(tplSel.id) : null;
    // ★ 2026-10-22 한줄 CT — 구성 5종 id 가 오면 구성 조립(돈 순서 · 착지는 템플릿과 같다)
    const compDef = tplSel && !tplDef ? getLineComposition(tplSel.id) : null;
    const lineFacts = steps && steps.body.facts.benefit !== undefined ? { benefit: steps.body.facts.benefit } : undefined;
    // ★ 2026-10-10 한 줄 DM 강화(설계서 docs/2026-10-10-oneline-dm-email-design.md §3) — 사람이 고른 몰 상품(provider + 상품번호만) ·
    //   결과 화면 착지(새 화면만 land:'result' 를 보낸다 · 옛 화면 = 지금 그대로). 스위치 밖인데 오면 400(조용히 버리지 않는다).
    const lineProducts = oneLineReq ? sanitizeLineProducts(req.body?.products) : undefined;
    if (lineProducts === 'invalid') {
      return res.status(400).json({ success: false, error: '고른 상품을 다시 확인해 주세요.', code: 'LINE_PRODUCTS_INVALID' });
    }
    // ★ 2026-10-10 Harold 결정 H3 — 「이미지로 불러오기」로 한 줄 칸에 붙은 글 조각(그대로의 글자). 담당자가 「사진에서 읽은 숫자도 그대로 쓰기」를 켜지 않으면 그 조각의 숫자 값을 지우고 쓴다.
    const lineReads = oneLineReq ? sanitizeLineReads(req.body?.read_texts) : undefined;
    if (lineReads === 'invalid') {
      return res.status(400).json({ success: false, error: '사진에서 읽은 글을 다시 확인해 주세요.', code: 'LINE_READS_INVALID' });
    }
    if ((lineFacts !== undefined || lineProducts !== undefined || lineReads !== undefined) && !lineOn) {
      return res.status(400).json({ success: false, error: '이 기능은 아직 열리지 않았습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.', code: 'FEATURE_DISABLED' });
    }
    if (lineOn) prompt = applyLineReads(prompt, lineReads, req.body?.read_licensed === true);
    const typedLine = prompt;
    if (steps && prompt && !eventText && !scenario) {
      // ★ 2026-10-17 단계 답 = [혜택] · [기간](날짜를 친 것과 같게) · [상품](글로만 소개할 직접 상품) 줄
      eventText = normalizeEventText(buildLineStepsEventText(prompt, { benefit: lineFacts ? lineFacts.benefit : null, periodEnd: steps.body.facts.periodEnd ?? null, periodStart: steps.body.facts.periodStart ?? null, textProducts: steps.textProducts }));
      prompt = '';
    }
    if (!prompt && !scenario && !eventText) {
      return res.status(400).json({ error: '만들 내용을 한 줄로 적어 주세요.' });
    }
    if (prompt.length > 2000) {
      return res.status(400).json({ error: '프롬프트는 2000자 이내로 입력해주세요.' });
    }
    // ★ 2026-07-14 디자인 4.0 M5 — 행사 성격 → 정예 템플릿 스토리 힌트(결정적 매칭, 빈 행사문 = '' 우회)
    const effectivePrompt = eventText
      ? `${buildEventPromptBlock(eventText)}${(() => { const h = buildEventTemplateHintBlock(eventText); return h ? `\n\n${h}` : ''; })()}${prompt ? `\n\n[추가 요청]\n${prompt}` : ''}`
      : prompt;

    // ★ 2026-10-05 한줄로 시그니처 §3-7 — 시도 토큰이 온 한 줄 요청(스위치 켠 회사)만 멱등. 토큰 없는 요청 = 지금 동작 그대로.
    //   키 = 시도 토큰 + 생성 입력 지문(내용을 바꿔 보내면 새 차감) · 같은 토큰 동시 요청 = 409 · 이미 차감된 키 = 생성하지 않고 409 · 원장 조회 실패 = 503.
    const attemptToken = lineOn && isValidAttemptToken(req.body?.attempt_token) ? String(req.body.attempt_token) : null;
    // ★ 2026-10-17 단계 요청 = 한 줄 완성 원장 키(회사 · 채널 · KST 날짜 · 한 줄 지문 · 시도 지문) · 생성 입력 전부를 지문에(직접 상품 전부 · 대표 사진 · 주소 답)
    // ★ 템플릿 요청 = 템플릿 · 배치 · 페이지(주소 + 그대로 쓰기 지문)도 지문에(바꾸면 새 시도 · 1017 요청 키는 그대로)
    const stepsPayload = steps
      ? { prompt, eventText, scenario: scenario || null, products: lineProductsKey(lineProducts || []), manual: steps.body.manual, hero: steps.hero, ...(steps.heroAsIs ? { heroAsIs: true } : {}), ...(steps.body.proof.length > 0 ? { proof: steps.body.proof } : {}), link: steps.body.facts.link ?? null, ...(tplSel ? { template: tplSel, page: steps.body.page } : {}), ...(compDef ? { rich: steps.body.rich } : {}) }
      : null;

    // ★ 2026-10-23 단계 요청 = 한줄 CT 요리 주문 하나(설계서 docs/2026-10-23-oneline-ct-complete-design.md A2 · A3).
    //   돈 순서(잠금 → 같은 시도 → 금액 확정 → 몰 · 페이지 → 잔액 → 만들기 → 초안 저장 → 차감 → 결말)는 runLineCookOrder 가 소유한다 · 여기는 만들기 · 응답만.
    //   옛 템플릿 4종 id 는 받지 않는다(화면은 구성 5종만 보낸다 · 열린 옛 탭 = 400).
    if (steps) {
      if (!stepsPayload || !attemptToken) return res.status(400).json({ success: false, error: '단계에서 받은 답을 다시 확인해 주세요.', code: 'LINE_STEPS_INVALID' });
      if (tplSel && !compDef) return res.status(400).json({ success: false, error: '고른 모양을 지금은 쓸 수 없어요. 화면을 새로 고친 뒤 구성을 다시 골라 주세요.', code: 'LINE_TEMPLATE_RETIRED' });
      const lineActor = await resolveIntegrationActor(req.user);
      // ★ 2026-10-10 회사가 저장한 주색(읽히게 보정한 값만)을 생성기 팔레트에 고정하고, 결과 킷 = 회사 킷 + AI 아트디렉션(회사 저장값이 이긴다).
      const brandScope = requestBrandScope(req, companyId);   // ★ 2026-12-16 C190 연락처 · 브랜드명 = 요청 계정 범위
      const companyKitRaw = (await brandKitRawOf(brandScope)) as Record<string, unknown> | null;
      const pinPrimary = linePinnedPrimary(companyKitRaw);
      const tplBrand = compDef ? await lineTemplateBrand(brandScope, companyKitRaw) : null;
      // 구성 직접 상품 = 사진 있는 것만 카드 + 넣은 순서의 종류
      const compManual = compDef ? lineCookManual(steps.body.manual, steps.body.rich.categories) : null;
      const order = await runLineCookOrder({
        companyId, userId: req.user?.userId, channel: 'dm', steps, payload: stepsPayload,
        attemptLockKey: oneLineInflightKey(companyId, 'dm', attemptToken),
        products: lineProducts, actor: lineActor, pageCheck: !!compDef, nowMs: stepsNow,
        voiceFormRaw: req.body?.voice_form,   // ★ 2026-10-29 목소리 꼴 칸 답(판정 = 주문 한 곳)
        cook: async ({ cards, page }) => {
          // ★ 2026-10-17 확정 카드 = 몰 상품(재조회 ok) + 직접 넣은 상품(사진 + 가격) · 대표 사진 · 버튼 주소는 서버가 정해 생성기가 놓는다
          const allCards: LineMallCard[] = [...cards, ...steps.manualCards];
          const delivery = await resolveLineStepsDelivery(brandScope, lineActor, steps, { channel: 'dm', line: typedLine, cards: allCards, companyKitRaw });
          if (compDef) {
            const cook = await draftLineCook({
              composition: compDef, channel: 'dm', companyId, line: typedLine, ...tplBrand!, brandName: tplBrand!.brandName || brandName || '',
              pinnedPrimary: pinPrimary, cards: [...cards, ...compManual!.cards], cardCategories: [...cards.map(() => null), ...compManual!.categories],
              heroUpload: steps.hero, heroAsIs: steps.heroAsIs, proof: steps.body.proof, page,
              benefitAnswer: steps.body.facts.benefit, periodEnd: steps.body.facts.periodEnd ?? null, periodStart: steps.body.facts.periodStart ?? null,
              link: steps.body.facts.link ?? page?.url ?? delivery.link ?? null, rich: steps.body.rich,
            }, { userId: req.user?.userId, source: 'dm-ai-generate' });
            const dmC = buildLineCookDm(cook);
            // 슬라이드는 사람이 고를 때만 · 장이 3장 미만이면 한 페이지
            const slides = tplSel!.layout === 'slides' && dmC.pages.length >= 3;
            return {
              sections: dmC.sections, pages: slides ? dmC.pages : [dmC.sections], layoutMode: slides ? 'slides' : 'scroll',
              brandKit: mergeLineBrandKit(companyKitRaw, { ...dmC.brandKitPatch }, pinPrimary),
              spec: null, scenario: null, brief: null, coverage: null, layout: slides ? 'slides' as const : 'page' as const,
            } as unknown as Awaited<ReturnType<typeof oneShotGenerate>> & { layout: 'slides' | 'page' | null };
          }
          const r = await oneShotGenerate({
            prompt: effectivePrompt, scenario, brandName, companyId, userId: brandScope.userId, eventText,
            ...(allCards.length > 0 ? { confirmedCards: allCards } : {}),
            ...(pinPrimary ? { pinPrimary } : {}),
            lineMaterials: { heroImageUrl: delivery.hero, linkUrl: delivery.link },
          });
          r.brandKit = mergeLineBrandKit(companyKitRaw, r.brandKit as Record<string, unknown>, pinPrimary) as typeof r.brandKit;
          // 후보를 보여 주지 못한 요청(products 칸 없음)은 이름 첨부를 저장 **전에** 한다(제자리 변형 = 장 묶음에도 반영 · 저장본 = 응답)
          if (lineProducts === undefined) {
            try { await attachMallImagesToProductCarousels(companyId, r.sections, lineActor); } catch { /* best-effort */ }
          }
          return { ...r, layout: null } as Awaited<ReturnType<typeof oneShotGenerate>> & { layout: 'slides' | 'page' | null };
        },
        adapter: {
          kind: 'draft', label: 'dm',
          // ★ 2026-10-10 결과 화면 착지 = 서버가 초안 행을 먼저 만들고 차감한다(응답이 유실돼도 낸 돈의 결과가 남는다)
          persist: async (r) => String((await createDm(companyId, req.user?.userId, {
            title: (typedLine || '모바일 DM').slice(0, 30),
            sections: r.sections,
            pages: pagesFromSectionGroups(r.pages),
            layout_mode: r.layoutMode,
            brand_kit: r.brandKit,
            ai_prompt: typedLine.slice(0, 2000),
            approval_status: 'draft',
            // 구성 DM 표식(편집 화면 = 장 키로 다시 묶기)
            ...(compDef ? { template_id: lineCompositionDmMarker(compDef.id) } : {}),
          } as any)).id),
          discard: (id) => deleteDm(id, companyId),
        },
      });
      if (order.kind === 'refused') return res.status(order.status).json({ success: false, error: order.error, code: order.code, ...(order.extra || {}) });
      if (order.kind === 'reused') {
        return res.json({
          success: true,
          data: { draft_id: order.draftId, reused: true, one_line: { enabled: true, gaps: listenLine(typedLine).gaps, asked: lineFacts !== undefined, benefit: lineFacts ? lineFacts.benefit : null, notes: [], mall_cards: 0 } },
        });
      }
      const made = order.result;
      // ★ 2026-10-17 단계 요청 기록(판정에 쓰지 않는다 · 「규칙이 놓친 질문」 측정용 · stdout)
      console.log(`[one-line steps] dm company=${companyId} cost=${order.cost} completion=${order.completionDue} shown=${steps.body.meta.shown.join(',')} answered=${steps.body.meta.answered.join(',')} skipped=${steps.body.meta.skipped.join(',')} manual_cards=${steps.manualCards.length} hero=${steps.hero ? 1 : 0}${tplSel ? ` template=${tplSel.id} layout=${made.layout} page=${steps.body.page ? 1 : 0}` : ''}`);
      return res.json({
        success: true,
        data: {
          sections: made.sections, pages: made.pages, layout_mode: made.layoutMode, brand_kit: made.brandKit,
          spec: made.spec, scenario: made.scenario, brief: made.brief ?? null, coverage: made.coverage ?? null,
          one_line: {
            enabled: true, gaps: listenLine(typedLine).gaps, asked: lineFacts !== undefined, benefit: lineFacts ? lineFacts.benefit : null,
            notes: [...order.excluded.map((e) => `상품${e.name ? ` "${e.name}"` : ''} 제외: ${e.reason}`), ...linePriceNotes(buildLineEventText(typedLine, lineFacts), order.cards),
              ...(efficacyNote('generate', (made as any).efficacyDropped || 0) ? [efficacyNote('generate', (made as any).efficacyDropped || 0)!] : [])],
            mall_cards: order.cards.length,
            steps: { cost: order.cost, completion: order.completionDue },
            ...(tplSel ? { template: { id: tplSel.id, layout: made.layout } } : {}),
          },
          ...(order.draftId ? { draft_id: order.draftId } : {}),
        },
      });
    }

    // ─── 아래 = 한 줄이 아닌 일반 생성(빠른 시작 · 행사 원문 · 편집기 요청) ───
    // ★ 2026-10-24 ⑧ — 옛 한 줄 갈래(시도 토큰 멱등 · 착지 초안 · 고른 몰 상품 재조회)는 위에서 400 으로 닫혀 여기 오지 않는다 → 그 코드를 지웠다.
    //   돈 순서는 지금 그대로(잔액 확인 → 만들기 → 차감 · 묶음 안 parse/copy/tone 은 집계만).
    // ★ 종량제: DM 생성(돌려보기) = 3크레딧 묶음 (내부 parse/copy/tone은 집계만, 차감 0). 발행 시 30 별도.
    const genCost = getCreditCost('dm-ai-generate');
    const genSource = 'dm-ai-generate';
    await checkCredit(companyId, genCost);
    const result = await runInCreditBundle(async () => {
      // ★ 2026-10-24 ② 효능 근거 = 감싸기 전 사람 글(행사 원문 + 요청) · effectivePrompt 는 우리 규칙 문장으로 감싼 글이라 근거가 아니다
      const r = await oneShotGenerate({ prompt: effectivePrompt, scenario, brandName, companyId, userId: req.user?.userId ? String(req.user.userId) : null, eventText, groundText: [eventText, prompt].filter(Boolean).join('\n') });   // ★ 1216 C190 요청 계정
      // ★ 2026-10-25 성공 뒤 차감 한 규칙(D1 A) — 동시 소진 402 · 원장 쓰기 실패 503 · 결과 안 줌
      await settleCreditAfterSuccess({ companyId, cost: genCost, source: genSource, createdBy: req.user?.userId, idempotencyKey: `${genSource}:${randomUUID()}` });
      return r;
    });
    // ★ 2026-07-21 연락처 시드는 oneShotGenerate 내부(페이지 분할 전)에서 실제 회사 brand_kit로 수행 — sections·pages 모두 반영(편집=발송). 여기 재시드 불필요.
    // ★ 2026-07-08 연동 몰 상품 자동 첨부 — 상품 슬라이드 항목명 이름매칭 → 이미지·링크·정가·할인가 채움(빈 값만, 몰 실패 skip). 발송 코어 무관(생성 결과 후처리).
    try { await attachMallImagesToProductCarousels(companyId, result.sections, await resolveIntegrationActor(req.user)); } catch { /* best-effort */ }
    return res.json({
      success: true,
      data: {
        sections: result.sections,
        pages: result.pages,
        layout_mode: result.layoutMode,
        brand_kit: result.brandKit,
        spec: result.spec,
        scenario: result.scenario,
        // ★ 2026-07-16 M1 — 행사 브리프 + 반영 커버리지(미반영 항목 정직 표시 — 숨기지 않는다)
        brief: result.brief ?? null,
        coverage: result.coverage ?? null,
        one_line: null,
        // ★ 2026-10-24 ② 결과 안내(서버 문장 · 근거 없는 효능을 뺀 수)
        ...(efficacyNote('generate', result.efficacyDropped || 0) ? { notes: [efficacyNote('generate', result.efficacyDropped || 0)] } : {}),
      },
    });
  } catch (err: any) {
    // ★ 2026-10-10 잔액 부족은 402(옛: 500) — 화면은 같은 문구를 보인다
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    // ★ 2026-10-17 템플릿 생성 실패 = 정해 둔 상태 · 문장(차감 전 · 초안 0)
    if (err instanceof LineTemplateError) {
      console.error(`[DM template] ${err.code} ${err.detail}`);
      return res.status(err.status).json({ success: false, error: err.message, code: err.code, ...(err.missing.length > 0 ? { missing: err.missing } : {}) });
    }
    console.error('[DM AI one-shot-generate] 오류:', err.message);
    return res.status(500).json({ success: false, error: publicErrorText(err, 'AI 통합 생성 실패') });
  }
}));

// ★ 2026-07-16 M3 — POST /api/dm/products/image-candidates — 상품명 → 네이버 쇼핑 후보 이미지 (최대 5)
//   자동 삽입 아님: 편집기가 후보를 띄우고 사용자가 탭 1번으로 확정한다 (오매칭 구조적 0 — 설계서 §2-5).
dmRouter.post('/products/image-candidates', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ success: false, error: '상품명이 필요합니다.' });
    // ★ 2026-07-19 (Harold): 브랜드+제품명 조합 검색 — 기획전 스샷 조립(캐러셀 title=브랜드)의 적중률 향상
    const brand = String(req.body?.brand || '').trim().slice(0, 60);
    if (!isNaverShopSearchConfigured()) {
      // 미설정 = 정직 안내 (후보 기능만 비활성 — 직접 업로드 경로는 항상 있음)
      return res.json({ success: true, configured: false, candidates: [] });
    }
    const candidates = await searchNaverShopCandidates([brand, name].filter(Boolean).join(' '), 5);
    return res.json({ success: true, configured: true, candidates });
  } catch (err: any) {
    console.error('[DM products/image-candidates] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err, '후보 검색 실패') });
  }
});

// ============================================================
//  개인화 변수 + 샘플 렌더링 (D125 §11)
// ============================================================

// GET /api/dm/variables — 회사별 사용 가능 변수 목록
dmRouter.get('/variables', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const variables = await getAvailableVariables(companyId);
    return res.json({ variables });
  } catch (err: any) {
    console.error('[DM 변수목록] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err, '변수 목록 로드 실패') });
  }
});

// POST /api/dm/:id/send-to-target — 타겟 추출 대상에게 수신자별 개인화 DM 링크 문자 발송 (P4)
//   직접발송 파이프라인(createDirectSendCampaign) 재사용 = 크레딧·수신거부/무효·(광고)/080·취소 스위퍼 안전망 보존.
//   수신자별 고유 링크(?r=<token>) = staging extra1 → 템플릿 %기타1% 치환(direct-send-worker).
// ★ 2026-10-24 세 채널 구조체크 ⑬ — 같은 사람이 같은 발송을 겹쳐 누르면(더블클릭 · 응답 전 재클릭) 둘째는 409(잠금 CT singleFlight · 핸들러가 끝날 때 놓는다).
//   옛: 요청마다 새 적재분 · 새 캠페인이라 겹친 두 요청이 같은 대상에게 두 번 나갔다.
dmRouter.post('/:id/send-to-target', requireDmAccess, demoBlock, singleFlight('dm-send-to-target', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId || companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });

    const { filter, messageText, subject: subjectReq, isAd, scheduledAt, allCustomers, callback: callbackReq, useIndividualCallback, confirmCallbackExclusion, resendCustomerIds, resendSegment, preferSms } = req.body as {
      filter?: Record<string, { operator: string; value: any }>;
      messageText?: string;
      /** ★ 2026-10-25 원장 #66 — 발송 창에서 「짧게(단문)」를 골랐다(90바이트 안일 때만 단문 · resolveDmAlertMsgType) */
      preferSms?: boolean;
      /**
       * ★ 2026-09-12 (접수 `cmtwbdljp00a7jnlu4508oiik`) 발송 화면에서 입력한 문자 제목.
       *   종전에는 DM 템플릿 제목(dm.title)을 서버가 고정해, 수신함에 DM 제목이 그대로 찍혔다.
       *   미전달·공백이면 종전과 같이 dm.title로 폴백한다(구 화면·외부 호출 동작 보존).
       */
      subject?: string;
      isAd?: boolean;
      scheduledAt?: string | null;
      allCustomers?: boolean;
      /** ★ 2026-07-02(3) 발신번호 선택 — 회사 등록 번호만 허용, 미전달 = 기본 번호 */
      callback?: string;
      /** ★ 2026-07-02(3) 고객별 등록매장 번호(store_phone)로 개별 회신 — CT-08 필터(미등록 번호 제외) 적용 */
      useIndividualCallback?: boolean;
      /** 미등록/미보유 제외 안내 확인 후 재호출 플래그 */
      confirmCallbackExclusion?: boolean;
      /** ★ 2026-07-06 미열람자 재발송 — 지정 고객 id만 발송(자격·수신거부·차감 게이트는 동일 경로 전부 적용) */
      resendCustomerIds?: string[];
      /**
       * ★ 2026-09-26 한줄로 V2 R1-18 — 후속 발송 세그먼트 키(미열람·열람무반응·클릭·응모). 화면이 1천 명 목록의 id를 싣던 방식을 대신한다 —
       *   서버가 **발송 시점에** 이 DM 수신자 전체에서 같은 판정 CT로 다시 뽑는다(1천 명 밖 수신자 누락 · 그 사이 바뀐 반응 반영).
       *   id 지정(resendCustomerIds)은 옛 화면 번들 호환으로 남긴다.
       */
      resendSegment?: string;
    };
    // ★ 2026-07-06 재발송 모드 — 서버가 회사 격리 + DM 채널 자격을 재적용하므로 filter 불요
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const segmentKey: DmResendSegment | null = typeof resendSegment === 'string' && (DM_RESEND_SEGMENTS as readonly string[]).includes(resendSegment)
      ? (resendSegment as DmResendSegment) : null;
    const resendIds = segmentKey
      ? classifyDmRecipientSegments(await getDmRecipientEngagementRows(req.params.id, companyId))[segmentKey]
      : Array.isArray(resendCustomerIds)
        ? resendCustomerIds.map((x) => String(x)).filter((x) => UUID_RE.test(x))
        : [];
    // ★ 2026-10-25 원장 #80 — 옛 화면 번들의 id 지정 재발송 = 1만 명까지 · 넘으면 조용히 자르지 않고 알린다(옛: .slice(0, 10000) 로 뒤 명단이 말없이 빠졌다)
    if (!segmentKey && resendIds.length > 10000) {
      return res.status(400).json({ error: '한 번에 1만 명까지 다시 보낼 수 있어요. 받는 사람 기준(미열람 · 클릭 등)으로 다시 보내기를 눌러 주세요.', code: 'RESEND_TOO_MANY' });
    }
    // 세그먼트 재발송인데 대상이 0이면 아래 대상 조회가 0명(ZERO_MATCH)으로 반려한다 — 전체 발송으로 새지 않게 재발송 모드는 유지
    const isResend = resendIds.length > 0 || !!segmentKey;
    // ★ 2026-07-02(3) 전체 고객 발송 지원 — 타겟 추출 "전체 고객"(isAll) 확정분은 빈 filter 허용(= 조건 없음 = 전체 + DM 자격)
    if (!isResend && !allCustomers && (!filter || typeof filter !== 'object' || Object.keys(filter).length === 0)) {
      return res.status(400).json({ error: '발송 대상 조건이 필요합니다. 전체 발송은 타겟 추출에서 "전체 고객"으로 확정해주세요.' });
    }
    const effectiveFilter = (isResend || allCustomers) ? {} : (filter as Record<string, { operator: string; value: any }>);
    if (!messageText?.trim()) return res.status(400).json({ error: '문자 본문을 입력해주세요.' });
    const scheduled = !!scheduledAt;
    if (scheduled) {
      const when = new Date(scheduledAt as string);
      if (isNaN(when.getTime()) || when.getTime() < Date.now() + 60 * 1000) {
        return res.status(400).json({ error: '예약 시각은 현재보다 1분 이상 이후여야 합니다.' });
      }
    }

    const dm = await getDmDetail(req.params.id, companyId);
    if (!dm) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });

    // ★ 2026-08-06 중지된 DM은 실발송하지 않는다(Codex 적대검증 high).
    //   **발행비 처리·수신자 적재보다 앞이다** — 뒤에 두면 잔액이 먼저 나가고,
    //   고객에게는 종료된 404 링크가 실제로 전송된다. 중지의 목적과 정면으로 어긋난다.
    //   여기서는 방금 읽은 행(`getDmDetail` = SELECT *)의 상태를 그대로 본다 — 같은 축이라 재조회가 낭비다.
    //   행이 손에 없는 길목(publish·test-send)은 CT `isDmStopped`를 부른다.
    if (dm.status === 'stopped') {
      return res.status(409).json({
        error: '중지된 DM입니다. 발송하려면 먼저 [재개]를 눌러주세요.',
        code: 'DM_STOPPED',
      });
    }

    // ★ 2026-12-31 C225(R143) — 보낼 라인이 없으면 발행 확인 창 · 발행 · 발행 크레딧보다 먼저 멈춘다(공용 접수의 같은 검사는 그 뒤라 크레딧이 남았다)
    if (!(await hasCompanyLineGroup(companyId, userId))) {
      return res.status(400).json({ error: LINE_GROUP_NOT_SET.message, code: LINE_GROUP_NOT_SET.code });
    }

    // ★ 2026-09-27 만들기 개편 S8 — 미발행 DM 은 이 경로 안에서 첫 발행된다(아래 publishDm) → `/publish` 와 같은 잠금을
    //   **발행비 판정·차감보다 앞**에서 건다. 이미 발행된 DM 의 재발송은 옛 동작 그대로.
    // ★ 2026-10-24 세 채널 구조체크 ⑮ — 이미 발행된 DM 을 새로 보낼 때도 링크 결함 · 채울 자리 · 고객 화면 빈 자리를 본다(새 고객에게 나가는 순간이다).
    //   검수 치명(지난 카운트다운 등 발행 뒤 사정)은 첫 발행에만 — 옛 동작 그대로.
    {
      // ★ 2026-12-24 C207 D8 — 첫 발행 판정 = /publish 와 같은 함수 하나(템플릿 꼬리 · 지정 명단까지 · 옛: 꼬리가 빈 DM 이 [보내기]로 그대로 나갔다)
      const block = dm.short_code ? dmPublishStaticBlock(dm) : await dmPublishBlockOf(companyId, req.params.id);
      if (block) return res.status(block.status).json({ error: block.error, code: block.code, items: block.items || [] });
    }

    // ★ 2026-07-12 D-1 발행비 정합 — 발행비(멱등키 dm-publish:dmId) 미납 + 실고객 발송 이력 없음이면
    //   402 PUBLISH_FEE_REQUIRED → 프론트 발행 확인 모달 → confirmPublishFee=true 재요청 시 이 자리에서
    //   발행비 확정(멱등키 = /publish와 동일) 후 발송 진행. 테스트 발행(무과금)·API 직행 우회 차단.
    //   (/publish 왕복 재시도는 차감 swallow 시 402 루프 가능 — Codex 지적으로 인라인 확정 설계.)
    //   예외: ①과거 실발송 이력(dm_recipient_tokens) = 구 정책 통과분 소급 금지 ②크레딧제 미적용 회사.
    //   판정 조회 실패 = 기존 동작(발송 우선 — 발송 무결 최우선). 차감 영구 실패 = [CREDIT][MISS] 수동 재차감(전사 정책).
    //   ★ 2026-09-27 만들기 개편 S6 — 판정은 CT `resolveSendPublishFeeGate`(옛 인라인과 같은 식 · 조회 실패 = null = 발송 우선).
    //   선견적(`GET /:id/publish-quote`)도 같은 함수를 부른다 — 화면이 먼저 보여 준 금액과 누른 뒤의 판정이 한 식이다.
    const publishFeeGate: { source: string; cost: number } | null = await resolveSendPublishFeeGate(companyId, req.params.id);
    if (publishFeeGate) {
      if (req.body?.confirmPublishFee !== true) {
        return res.status(402).json({
          error: '이 DM은 아직 발행 크레딧이 확정되지 않았습니다. 발행 확인 후 발송해주세요.',
          code: 'PUBLISH_FEE_REQUIRED',
          costSource: publishFeeGate.source,
        });
      }
      try {
        await checkCredit(companyId, publishFeeGate.cost);
      } catch (e: any) {
        if (e instanceof InsufficientCreditError) {
          return res.status(402).json({ error: '발행 크레딧이 부족합니다. 충전 후 다시 시도해주세요.', code: 'INSUFFICIENT_CREDIT' });
        }
        throw e;
      }
      // (차감은 아래 싼 검사 뒤 — ★ 2026-09-27 R327)
    }

    // 광고 가드 — 광고성이면 무료수신거부(080) 필수 (정보통신망법)
    if (isAd) {
      const opt080 = await getOpt080Number(userId || null, companyId);
      if (!opt080) return res.status(400).json({ error: OPT080_REQUIRED_TEXT, code: 'NO_OPT080' });
    }

    // 발신번호 — 선택값(회사 등록 번호인지 검증) 우선, 미전달 시 기본 등록 번호.
    // 개별 회신(useIndividualCallback) 모드는 고객별 번호가 우선이라 기본 번호가 없어도 통과(폴백용으로만 사용).
    let callback: string | null = null;
    const wantedCb = !useIndividualCallback && callbackReq ? String(callbackReq).replace(/\D/g, '') : '';
    if (wantedCb) {
      const cbSel = await query(
        `SELECT regexp_replace(phone, '[^0-9]', '', 'g') AS phone FROM callback_numbers WHERE company_id = $1 AND regexp_replace(phone, '[^0-9]', '', 'g') = $2 LIMIT 1`,
        [companyId, wantedCb],
      );
      callback = cbSel.rows[0]?.phone || null;
      if (!callback) return res.status(400).json({ error: '등록되지 않은 발신번호입니다. 발신번호 관리에서 확인해주세요.', code: 'INVALID_CALLBACK' });
    } else {
      const cbRes = await query(
        `SELECT regexp_replace(phone, '[^0-9]', '', 'g') AS phone FROM callback_numbers WHERE company_id = $1 AND is_default = true LIMIT 1`,
        [companyId],
      );
      callback = cbRes.rows[0]?.phone || null;
    }
    if (!callback && !useIndividualCallback) return res.status(400).json({ error: '등록된 발신번호가 없습니다. 발신번호 등록 후 발송해주세요.', code: 'NO_CALLBACK' });

    // 발송 대상 resolve — DM 채널 자격(전화 유효·수신거부/무효 아님·활성) + filter. phone 중복 제거.
    //   전체 고객(allCustomers)이면 filter 조건 없이 DM 자격만 적용.
    //   ★ 2026-07-06 재발송(resendIds)이면 지정 고객 한정 — 자격 필터는 동일하게 재적용(그 사이 수신거부한 고객 자동 제외).
    // ★ 2026-10-02 수신동의 읽기 = CT(범위와 같은 주인 · 몰 동의 회사는 수신거부도 여기서 뺀다 — 뒤의 스테이징 정제와 같은 기준)
    const dmConsent = consentWithUnsub(await ownerConsentSql(companyId, req.user?.userId, 'c'), req.user?.userId, 'c.phone');
    const { sql: filterSql, params: filterParams } = buildCustomerFilter(effectiveFilter, {
      tableAlias: 'c', startParamIndex: 2, storeCodeMode: 'skip', consent: dmConsent, inputFormat: 'structured',
    });
    const dmWhere = buildChannelEligibilityWhere('dm', 'c', dmConsent.isTrue);
    // ★ 2026-09-27 한줄로 V2 S5-04 — 분류코드 범위(담당자 = 자기 분류 고객만 · 관리자·분류 체계 없는 회사 = 빈 조각)
    const scopeSql = await getOwnerCustomerScopeSql(companyId, req.user?.userId);
    const recRes = isResend
      ? await query(
          `SELECT DISTINCT ON (c.phone) c.id, c.phone, c.name, c.store_phone
             FROM customers c
            WHERE c.company_id = $1::uuid AND c.id = ANY($2::uuid[]) AND (${dmWhere})${scopeSql}
            ORDER BY c.phone, c.id`,
          [companyId, resendIds],
        )
      : await query(
          `SELECT DISTINCT ON (c.phone) c.id, c.phone, c.name, c.store_phone
             FROM customers c
            WHERE c.company_id = $1::uuid AND (${dmWhere})${filterSql}${scopeSql}
            ORDER BY c.phone, c.id`,
          [companyId, ...filterParams],
        );
    let recipients = recRes.rows;
    if (recipients.length === 0) return res.status(400).json({ error: '발송 대상이 0명입니다. 조건을 조정해주세요.', code: 'ZERO_MATCH' });

    // ★ 2026-07-02(3) 고객별 등록매장 번호(개별 회신) — CT-08: store_phone→callback 세팅 + 미보유/미등록 번호 제외
    if (useIndividualCallback) {
      const cbResult = await filterByIndividualCallback(recipients, companyId, userId || undefined);
      if (cbResult.filtered.length === 0) {
        return res.status(400).json(buildCallbackErrorResponse(cbResult.callbackMissingCount, cbResult.callbackUnregisteredCount));
      }
      // 제외 대상이 있으면 사용자 확인 후 재호출 (직접발송과 동일 UX)
      if (cbResult.callbackSkippedCount > 0 && !confirmCallbackExclusion) {
        return res.json(buildCallbackConfirmResponse(cbResult, cbResult.filtered.length));
      }
      recipients = cbResult.filtered;
    }

    // ★ 2026-09-27 한줄로 V2 R119 — 수신자별 열람 토큰은 스테이징 정제(중복·수신거부)와 같은 기준으로 거른 **뒤** 발급한다.
    //   옛: 정제 전에 전원 발급해 실제로 안 나간 사람도 추적에서 '발송'으로 잡혔다.
    recipients = await preFilterRecipientsLikeStaging(recipients, userId, isAd === true);
    if (recipients.length === 0) return res.status(400).json({ error: '수신 가능한 대상이 0명입니다(수신거부 제외 후).', code: 'ZERO_MATCH' });

    // ★ 2026-09-27 한줄로 V2 R327 — 발행비 차감·발행을 싼 검사(080·발신번호·대상 0명·개별 회신) **뒤**로 옮겼다.
    //   옛: 차감·발행을 먼저 해 검사에 걸리면 발송은 안 되는데 발행과 과금은 됐다. 발행 확인(402)·잔액 확인은 위에서 이미 했다.
    // 발행(short_code) 보장 + 경품 동기화(★ 2026-10-24 ⑭ · 발행 문과 같은 함수 — 옛 publishDm 직접 호출은 추첨 · 룰렛 경품을 비웠다)
    //   ★ Codex 1R — 발행비 차감 **앞**이다. 경품 준비 · 발행이 실패하면 돈을 걷지 않고 멈춘다(옛: 차감 뒤 발행이라 실패해도 발행비만 나갔다).
    // ★ 2026-10-26 Codex 2R — 발행비 판정 → 발행 → 정산 = DM 단위 잠금(편집기 발행 문과 같은 잠금) · 잠금 안에서 판정을 다시 본다
    //   (옛: 다른 요청이 첫 발행을 정산하는 동안 그 주소를 「이미 발행」으로 보고 면제받았다가, 그 정산이 실패해 주소가 거둬지면 새 주소를 무료로 받았다)
    const pubOut = await withDmPublishLock(req.params.id, async () => {
      // ★ 1026 Codex 3R — 잠금 안 = 엄격 판정(조회 실패 = 멈춤 503 · 너그러운 판정의 「실패 = null」 이 면제로 읽히지 않게)
      let gateNow: Awaited<ReturnType<typeof publishFeeDueStrict>>;
      try { gateNow = await publishFeeDueStrict(companyId, req.params.id); } catch { return { unknown: true as const }; }
      if ((gateNow?.cost ?? null) !== (publishFeeGate?.cost ?? null)) return { changed: true as const };
      const prevStatus = publishFeeGate ? String(dm.status || 'draft') : '';
      const pub = await publishDmWithPrizes(req.params.id, companyId);
      const code = pub?.short_code || null;
      if (!code) return { failed: true as const };
      if (publishFeeGate) {
        // ★ 2026-10-25 성공 뒤 차감 한 규칙(D1 A) — 동시 소진(402) · 원장 쓰기 실패(503) = 방금 만든 첫 발행을 되돌리고 보내지 않는다
        //   ★ 1026 Codex 1R — 되돌리기마저 실패 = [CREDIT][ORPHAN] 경보(발행 문과 같은 함수)
        await settleOrUndo({
          settle: {
            companyId, cost: publishFeeGate.cost, source: publishFeeGate.source,
            createdBy: req.user?.userId, idempotencyKey: `dm-publish:${req.params.id}`,
          },
          undo: () => revertFreshPublish(req.params.id, companyId, code, prevStatus),
          what: 'DM 보내기 첫 발행',
        });
      }
      return { shortCode: code };
    });
    if ('unknown' in pubOut) return res.status(503).json({ error: '발행 상태를 확인하지 못했어요. 잠시 후 다시 보내 주세요.', code: 'PUBLISH_STATE_UNKNOWN' });
    if ('changed' in pubOut) return res.status(409).json({ error: '그 사이 발행 상태가 바뀌었어요. 다시 보내 주세요.', code: 'PUBLISH_STATE_CHANGED' });
    if ('failed' in pubOut) return res.status(500).json({ error: 'DM 발행에 실패했습니다.' });
    const shortCode = pubOut.shortCode;

    // 수신자별 토큰 발급(벌크) + 링크 구성
    let tokenPairs: Array<{ customerId: string; token: string; shortCode?: string }>;
    try {
      tokenPairs = await issueDmRecipientTokensBulk(dm.id, companyId, recipients.map((r: any) => String(r.id)), 30);
    } catch (e: any) {
      const msg = e?.message || '';
      if (msg.includes('relation') && msg.includes('does not exist')) {
        return res.status(503).json({ error: '수신자별 열람 기록을 준비 중입니다. 잠시 후 다시 시도해 주세요.', code: 'DB_MIGRATION_PENDING' });
      }
      throw e;
    }

    // ★ 2026-10-24 세 채널 구조체크 ⑤ — 토큰은 링크 재료라 발송 생성보다 먼저 만든다. 그래서 발송이 접수되지 않은 시도
    //   (대상 0명 · 문안 검사 · 잔액 · 적재 실패)의 토큰은 여기서 지운다 — 남으면 캠페인 없는 토큰이 추적에서 「발송」으로 잡혔다(DM_TOKEN_SEND_STATE_SQL).
    let campaignId: string;
    let sendCount = 0;
    let dmAdGate: AdGateCounts | null = null;   // ★ 2026-11-06 C110 광고 관문 뺀 수 · ★ C113 관문 길만
    let dmAdGateMarked = false;   // ★ 1106 — 원장을 쓴 판정일 때만 잇는다
    const dmHold = new AdHold(companyId);   // ★ C113 D10 — 공용 입구에 넘기기 전 출구 = 쥔 예약 해제(finally · 소유 CT)
    let accepted = false;
    let msgType: 'SMS' | 'LMS' = 'LMS';
    try {
      const tokenByCust: Record<string, string> = {};
      const shortByCust: Record<string, string> = {};
      for (const p of tokenPairs) {
        tokenByCust[p.customerId] = p.token;
        if (p.shortCode) shortByCust[p.customerId] = p.shortCode;
      }
      // ★ 2026-07-06 단축링크(hlj.kr) — env 설정 + short_code 발급 성공 수신자만 짧은 링크(SMS 바이트 절감).
      //   env 미설정/발급 폴백 = 기존 긴 링크 그대로(발송·추적 무결 최우선).
      // ★ 1206 §26-5 C-3 — 링크 식 한 곳 = dmRecipientLink(메일 개인 링크가 같이 부른다 · 옛 식 글자 그대로 옮김)

      // staging 적재 — phone + name(%고객명%) + extra1(수신자별 DM 링크 %기타1%) + callback(개별 회신 시 수신자별 매장번호)
      const stagingId = uuidv4();
      const phones = recipients.map((r: any) => String(r.phone || '').replace(/\D/g, ''));
      const names = recipients.map((r: any) => (r.name ?? null));
      const links = recipients.map((r: any) => dmRecipientLink(shortCode, { token: tokenByCust[String(r.id)] || '', shortCode: shortByCust[String(r.id)] }));
      const cbs = recipients.map((r: any) => (useIndividualCallback && r.callback ? String(r.callback).replace(/\D/g, '') : null));
      await query(
        `INSERT INTO campaign_send_staging (staging_id, company_id, phone, name, extra1, callback)
         SELECT $1::uuid, $2::uuid, u.phone, u.name, u.extra1, u.callback
           FROM UNNEST($3::text[], $4::text[], $5::text[], $6::text[]) AS u(phone, name, extra1, callback)`,
        [stagingId, companyId, phones, names, links, cbs],
      );

      // ★ 2026-11-06 C110 광고 관문(설계서 §4 dm) — 광고만 · 건수 확정 · 차감 앞 · 묶음 = stagingId
      // ★ 2026-11-07 C113 D23 두 길 — 옛 길 = HEAD 흐름 · 문장 · 응답 그대로(관문 0) · 관문 길(요금제 씀 + 새 기능)만
      const dmGateMode: AdGateMode = isAd === true ? await resolveAdGateMode(companyId) : { mode: 'legacy' };
      if (dmGateMode.mode === 'gate') {
        const dmGate = await gateStaging(dmGateMode.policy, {
          branch: 'dm', stagingId, unsubUserId: userId, mode: 'commit', span: sendSpanOf(scheduled ? scheduledAt : null),
        });
        dmAdGate = dmGate.counts;
        dmAdGateMarked = dmGate.marked;   // 관문 장애 = AdGateUnavailableError(공용 사용자 오류 503) → 바깥 catch 의 respondUserError · 남은 적재 = 정리 워커
        dmHold.take(dmGate.marked, stagingId);
      }
      // 정제 후 실제 발송 수(중복·수신거부 제외) — 커밋과 동일 기준으로 과금 정확
      ({ sendCount } = await countStagingFiltered(stagingId, companyId, userId, true, true, isAd === true));
      if (sendCount === 0) {
        await query(`DELETE FROM campaign_send_staging WHERE staging_id = $1`, [stagingId]);
        const dmGateLine = dmAdGate ? adGateNotice(dmAdGate) : '';
        if (dmGateLine) return res.status(400).json({ error: `수신 가능한 대상이 0명입니다. ${dmGateLine}`, code: 'ZERO_MATCH' });   // ★ C113 관문 길만
        return res.status(400).json({ error: '수신 가능한 대상이 0명입니다(수신거부 제외 후).', code: 'ZERO_MATCH' });
      }

      // 본문 = 사용자 문구 + 수신자별 링크. %DM링크% 위치에 링크(없으면 끝에 첨부). 수신자별 = %기타1%.
      // ★ 2026-07-02: 광고 발송은 문안 속 (광고)/무료수신거부 문구를 먼저 걷어낸다 — 남아 있으면
      //   buildAdMessage가 이미 붙은 것으로 판단해 설정된 080 합성을 건너뛰어 임의 번호가 그대로 발송됨.
      const bodyText = isAd ? stripAdPartsDeep(messageText.trim()) : messageText.trim();
      if (!bodyText) return res.status(400).json({ error: '문자 본문을 입력해주세요.' });
      // ★ 2026-09-12 문자 제목 = 발송 화면 입력값(미전달·공백이면 DM 제목 폴백 = 종전 동작). 자르는 길이도 종전 그대로.
      //   (광고) 접두는 여기서 붙이지 않는다 — 발송 직전 CT(buildAdSubject)가 중복 없이 합성한다.
      const subjectText = (String(subjectReq ?? '').trim() || dm.title || 'DM').slice(0, 40);
      // 제목은 수신자별 치환을 하지 않는다(prepareSendMessage 규약). %항목%을 그대로 두면 모든 수신자에게 변수 문자열이 나간다.
      //   변수 이름 형태만 본다 — "30%~50%" 같은 할인 표기까지 막지 않도록 글자 종류를 좁혔다(화면 검사와 같은 식).
      if (/%[0-9A-Za-z가-힣_]{1,30}%/.test(subjectText)) {
        return res.status(400).json({
          error: '제목에는 %항목%을 넣을 수 없습니다. 제목은 모든 수신자에게 같은 문장으로 나갑니다.',
          code: 'SUBJECT_VARS',
        });
      }
      const finalMessage = bodyText.includes('%DM링크%')
        ? bodyText.split('%DM링크%').join('%기타1%')
        : `${bodyText}\n%기타1%`;
      // ★ 2026-10-25 원장 #66 — 문자 종류 = 실제 나갈 문장의 바이트(옛: 늘 LMS · 화면은 「SMS 짧게 · 저단가」)
      msgType = await resolveDmAlertMsgType({
        preferSms: preferSms === true, template: finalMessage, names, links, isAd: isAd === true, companyId, userId: userId || null,
      });

      try {
        dmHold.pass();   // ★ C113 D10 — 넘김(공용 입구가 활성화 문장 직전까지 쥐고 그 전 실패면 스스로 해제)
        const result = await createDirectSendCampaign(
          {
            stagingId,
            campaignName: `DM 발송 · ${dm.title || ''} · ${new Date().toLocaleDateString('ko-KR')}`,
            msgType,
            message: finalMessage,
            subject: subjectText,
            callback: callback || '',
            useIndividualCallback: !!useIndividualCallback,
            sendChannel: 'sms',
            adEnabled: isAd === true,
            adGateBatchId: dmAdGateMarked ? stagingId : null,   // ★ 2026-11-06 C110 광고 관문 원장 잇기(차감 앞)
            total: sendCount,
            scheduled,
            scheduledAt: scheduled ? (scheduledAt as string) : null,
            dedupEnabled: true,
            unsubFilterEnabled: true,
          },
          { companyId, userId },
          { finalSource: 'manual' },
        );
        campaignId = result.campaignId;
        accepted = true;
      } catch (e: any) {
        await query(`DELETE FROM campaign_send_staging WHERE staging_id = $1`, [stagingId]).catch(() => {});
        if (e instanceof DirectSendError && e.code === 'INSUFFICIENT_BALANCE') {
          return res.status(402).json({ error: '잔액이 부족합니다.', code: 'INSUFFICIENT_BALANCE' });
        }
        // ★ 2026-07-02 그 외 DirectSendError(링크 placeholder 가드 등) = 정의된 상태코드 + 사용자 친화 메시지
        if (e instanceof DirectSendError) {
          return res.status(e.httpStatus || 400).json({ error: e.message, code: e.code, ...(e.extra || {}) });
        }
        throw e;
      }
    } finally {
      if (!accepted) {
        await discardDmRecipientTokens(dm.id, companyId, tokenPairs.map((p) => p.token))
          .catch((e: any) => console.error('[DM 타겟 발송] 접수 안 된 토큰 정리 실패:', e?.message));
      }
      if (dmHold.holding) await dmHold.settle();   // ★ C113 D10 — 공용 입구에 넘기기 전 출구 = 쥔 예약 해제(옛 길 = 실행 0)
    }

    // ★ 2026-10-03 이번 토큰을 발송 캠페인에 잇는다 — DM 상세·목록이 예약·취소·실제 발송 시각을 안다(남지현 접수).
    //   발송은 이미 접수됐으므로 연결 실패는 던지지 않는다(종전 표시로 남음) · 토큰 칸이 없으면(DDL 전) 아무것도 안 한다.
    await attachDmTokensToCampaign(dm.id, companyId, tokenPairs.map((p) => p.token), campaignId);

    // ★ 2026-07-03 Gap5 Layer2: 고객별 발송 카운터 (예측 분모 전용, fire-and-forget — 발송·돈 무영향, campaignRef 멱등)
    void recordCustomerSends({
      companyId,
      campaignRef: `dm:${campaignId}`,
      customerIds: recipients.map((r: any) => String(r.id || '')).filter(Boolean),
    });

    // ★ 2026-07-03 DM 문안 학습 코퍼스 적재 (fire-and-forget, 발송·응답 무영향).
    //   DM 카드 창작 문안 + isAd + 대상 수 → ai_training_logs(messageType='DM'). source_ref=dm.id 멱등(재발송 중복 0).
    //   문안두뇌 RAG 검색·미래 학습 모델의 DM 원천. 열람 결과 라벨은 Phase 1d에서 환류.
    const dmCopyText = extractDmCopyText(dm);
    if (dmCopyText) {
      logCampaignTraining({
        campaignId: dm.id,
        companyId,
        messageType: 'DM',
        isAd: isAd === true,
        targetCount: sendCount,
        finalMessage: dmCopyText,
        finalSource: 'manual',
      }).catch(() => { /* 학습 적재 실패는 발송에 영향 없음 */ });
    }

    if (!dmAdGate) return res.json({ success: true, campaignId, sent: sendCount, msgType });
    return res.json({ success: true, campaignId, sent: sendCount, msgType, adGate: dmAdGate, adGateNotice: adGateNotice(dmAdGate) });   // ★ C113 관문 길만
  } catch (err: any) {
    // ★ 2026-10-25 발행비 성공 뒤 차감(동시 소진 402 · 원장 쓰기 실패 503 · 첫 발행은 되돌림)
    if (err instanceof InsufficientCreditError) return res.status(402).json({ error: '발행 크레딧이 부족합니다. 충전 후 다시 시도해주세요.', code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[DM 타겟 발송] 오류:', err?.message);
    return res.status(500).json({ error: publicErrorText(err, 'DM 발송 실패') });
  }
}, SEND_IN_FLIGHT_MESSAGE));

// GET /api/dm/:id/recipients-tracking — DM 타겟 발송 수신자별 열람/액션 현황 (P4 추적)
//   dm_recipient_tokens(발송 대상) × dm_views(열람, phone 매칭) → 누가 열었고 어디까지 봤는지.
dmRouter.get('/:id/recipients-tracking', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });

    // ★ 2026-07-02 토큰 우선 매칭(신규 비콘) + phone 매칭(구 데이터 하위호환) + 깊이/클릭 동봉
    //   2026-07-02(5) CT 이관 — 상세 endpoint·AI 학습 워커와 공용 (getDmRecipientEngagementRows)
    const rows = await getDmRecipientEngagementRows(req.params.id, companyId);

    // ★ 2026-07-06 구매 전환 — 발송(토큰 발급) 후 7일 내 purchases 실측 (고객별 건수·금액).
    //   purchases.purchase_date = timezone 없는 timestamp(KST 적재) ↔ t.created_at timestamptz → KST 변환 명시.
    //   조회 실패는 격리(전환 없이 응답) — 기존 추적 표시 무결.
    const purchaseByCust: Record<string, { count: number; amount: number }> = {};
    try {
      const pRes = await query(
        `SELECT t.customer_id, COUNT(*)::int AS cnt, COALESCE(SUM(p.total_amount), 0)::numeric AS amt
           FROM dm_recipient_tokens t
           JOIN purchases p ON p.company_id = t.company_id AND p.customer_id = t.customer_id
            AND p.purchase_date >= (t.created_at AT TIME ZONE 'Asia/Seoul')
            AND p.purchase_date <= (t.created_at AT TIME ZONE 'Asia/Seoul') + INTERVAL '7 days'
          WHERE t.dm_id = $1::uuid AND t.company_id = $2::uuid
          GROUP BY t.customer_id`,
        [req.params.id, companyId],
      );
      for (const r of pRes.rows) purchaseByCust[String(r.customer_id)] = { count: Number(r.cnt) || 0, amount: Number(r.amt) || 0 };
    } catch (e: any) {
      console.warn('[DM 발송 추적] 구매 전환 조회 실패(전환 없이 응답):', e?.message);
    }

    const recipients = rows.map((row: any) => {
      const viewed = !!row.viewed_at;
      const totalPages = Number(row.total_pages || 0);
      const pageReached = Number(row.page_reached || 0);
      const maxScrollPct = row.max_scroll_pct === null || row.max_scroll_pct === undefined ? null : Number(row.max_scroll_pct);
      const progressPct = viewed ? computeDmProgressPct(pageReached, totalPages, maxScrollPct) : 0;
      const purchase = purchaseByCust[String(row.customer_id)] || null;
      return {
        customerId: row.customer_id,
        name: row.name || null,
        phone: row.phone || null,
        // ★ 2026-10-03 예약·취소·실패와 실제 발송을 가른다(dm-recipient-token DM_TOKEN_SEND_STATE_SQL) · sentAt = 예약 시각 → 실제 발송 시각 → 발급 시각
        sendState: row.send_state || 'sent',
        sentAt: row.sent_at,
        viewed,
        pageReached,
        totalPages,
        maxScrollPct,
        progressPct,
        completed: viewed && isDmCompleted(pageReached, totalPages, maxScrollPct),
        clicks: sumSectionClicks(row.section_interactions),
        // ★ 2026-07-02(3) 고객 액션(응모/투표/쿠폰 수령/설문 등 dm_event_responses) 여부
        responded: !!row.responded,
        durationSeconds: Number(row.duration_seconds || 0),
        lastActiveAt: row.last_active_at || null,
        // ★ 2026-07-06 재열람·기기(공유 신호)·구매 전환
        openCount: viewed ? Math.max(1, Number(row.open_count) || 1) : 0,
        deviceCount: Array.isArray(row.seen_anon_ids) ? row.seen_anon_ids.length : (viewed ? 1 : 0),
        purchaseCount: purchase?.count || 0,
        purchaseAmount: purchase?.amount || 0,
      };
    });

    // 깔때기 요약: 발송 → 열람 → 50% 도달 → 완독 → 클릭 → 응모(액션) → 구매 전환
    // ★ 2026-09-26 한줄로 V2 R1-18 — 요약·세그먼트 수는 **전체 수신자**(옛: CT 1천 명 상한 안에서만). 화면 목록만 아래에서 자른다.
    const segmentIds = classifyDmRecipientSegments(rows);
    const segments = {
      unviewed: segmentIds.unviewed.length,
      viewed_no_action: segmentIds.viewed_no_action.length,
      clicked: segmentIds.clicked.length,
      responded: segmentIds.responded.length,
    };
    const wantFull = String(req.query.full || '') === '1';
    const listTruncated = !wantFull && recipients.length > DM_TRACK_LIST_CAP;
    const summary = {
      // ★ 2026-10-03 보냄 = 실제로 받은 사람(예약 대기·취소·실패 제외) · 예약 = 아직 안 나간 사람(남지현 접수 「예약인데 보냄 167」)
      sent: recipients.filter((x) => x.sendState === 'sent').length,
      scheduled: recipients.filter((x) => x.sendState === 'scheduled').length,
      viewed: recipients.filter((x) => x.viewed).length,
      reached50: recipients.filter((x) => x.viewed && x.progressPct >= 50).length,
      completed: recipients.filter((x) => x.completed).length,
      clicked: recipients.filter((x) => x.clicks > 0).length,
      responded: recipients.filter((x) => x.responded).length,
      purchased: recipients.filter((x) => x.purchaseCount > 0).length,
      purchaseAmount: recipients.reduce((acc, x) => acc + (x.purchaseAmount || 0), 0),
      reViewed: recipients.filter((x) => x.openCount > 1).length,
      multiDevice: recipients.filter((x) => x.deviceCount > 1).length,
    };

    // ★ 2026-07-06 열람 시간대 분포(KST) — 다음 발송 시간 참고. 실패 격리.
    let hourDistribution: Array<{ hour: number; cnt: number }> = [];
    try {
      const hRes = await query(
        `SELECT EXTRACT(HOUR FROM viewed_at AT TIME ZONE 'Asia/Seoul')::int AS hour, COUNT(*)::int AS cnt
           FROM dm_views WHERE dm_id = $1::uuid AND company_id = $2::uuid
          GROUP BY 1 ORDER BY 2 DESC`,
        [req.params.id, companyId],
      );
      hourDistribution = hRes.rows.map((r: any) => ({ hour: Number(r.hour), cnt: Number(r.cnt) }));
    } catch (e: any) {
      console.warn('[DM 발송 추적] 시간대 분포 조회 실패:', e?.message);
    }

    // ★ 2026-07-06 섹션 이탈 집계 — 열람자별 "마지막으로 본 섹션"(발행물 순서 기준)을 세어 이탈 지점 top 산출.
    //   완독자는 이탈로 세지 않는다. 실패 격리.
    let sectionExits: Array<{ id: string; label: string; count: number }> = [];
    try {
      const dm = await getDmDetail(req.params.id, companyId);
      if (dm) {
        const ordered = extractFlatSectionsFromDm(dm).map((s: any) => ({
          id: String(s?.id || ''),
          label: buildDmSectionLabel(String(s?.type || ''), s?.props),
        }));
        const orderIdx = new Map(ordered.map((s, i) => [s.id, i]));
        const exitCount = new Map<string, number>();
        for (const r of rows) {
          if (!r.viewed_at) continue;
          const completed = isDmCompleted(r.page_reached, r.total_pages, r.max_scroll_pct);
          if (completed) continue;
          const si = sanitizeSectionInteractions(r.section_interactions);
          let lastIdx = -1;
          for (const id of Object.keys(si)) {
            if (si[id].views <= 0) continue;
            const idx = orderIdx.get(id);
            if (idx !== undefined && idx > lastIdx) lastIdx = idx;
          }
          if (lastIdx >= 0) {
            const id = ordered[lastIdx].id;
            exitCount.set(id, (exitCount.get(id) || 0) + 1);
          }
        }
        sectionExits = [...exitCount.entries()]
          .map(([id, count]) => ({ id, label: ordered[orderIdx.get(id)!].label, count }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 5);
      }
    } catch (e: any) {
      console.warn('[DM 발송 추적] 섹션 이탈 집계 실패:', e?.message);
    }

    // ★ 2026-10-03 보낸 기록 = 발송(캠페인)마다 한 줄(시각·상태·사람 수) — 화면이 수신자 목록 시각을 잘라 묶던 것을 대신한다. 실패 격리.
    let batches: Array<{ at: string; state: string; count: number }> = [];
    let batchesTruncated = false;
    try {
      ({ rows: batches, truncated: batchesTruncated } = await getDmSendBatches(req.params.id, companyId));
    } catch (e: any) {
      console.warn('[DM 발송 추적] 보낸 기록 묶음 조회 실패:', e?.message);
    }

    return res.json({
      success: true, summary,
      // 목록은 상한까지(full=1 = CSV 등 전체) · 전체 수와 잘림 여부를 함께 준다
      recipients: listTruncated ? recipients.slice(0, DM_TRACK_LIST_CAP) : recipients,
      recipientsTotal: recipients.length, listTruncated, segments,
      hourDistribution, sectionExits, batches, batchesTruncated,
    });
  } catch (err: any) {
    const msg = err?.message || '';
    if ((msg.includes('relation') || msg.includes('column')) && msg.includes('does not exist')) {
      return res.status(503).json({ error: '수신자별 열람 기록을 준비 중입니다. 잠시 후 다시 시도해 주세요.', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[DM 발송 추적] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err, '추적 조회 실패') });
  }
});

// GET /api/dm/:id/recipient-detail?customerId= — 수신자 1명 상세 (섹션 여정 + 요소 클릭 + 응답 이력)
//   ★ 2026-07-02(5) Harold 지시 — "어떤 섹션을 보고 어떤 버튼을 눌렀고 무슨 액션을 했는지" 행 단위 상세.
dmRouter.get('/:id/recipient-detail', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const customerId = String(req.query.customerId || '');
    if (!isUuid(req.params.id) || !isUuid(customerId)) return res.status(400).json({ error: '잘못된 요청입니다.' });

    const dm = await getDmDetail(req.params.id, companyId);
    if (!dm) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });

    const rows = await getDmRecipientEngagementRows(req.params.id, companyId, customerId);
    const row: any = rows[0] || null;
    const si = sanitizeSectionInteractions(row?.section_interactions);

    // 발행물 섹션 순서대로 여정 구성 (조회/클릭 0인 섹션도 포함 = 어디서 멈췄는지 보이게)
    const seen = new Set<string>();
    const propsOf = new Map<string, any>();
    const sections = extractFlatSectionsFromDm(dm).map((s: any) => {
      const id = String(s?.id || '');
      seen.add(id);
      propsOf.set(id, s?.props);
      const c = si[id];
      return {
        id,
        type: String(s?.type || ''),
        label: buildDmSectionLabel(String(s?.type || ''), s?.props),
        views: c?.views || 0,
        clicks: c?.clicks || 0,
        elements: c?.elements || null,
      };
    });
    // 편집에서 삭제됐지만 기록은 남은 섹션 — 뒤에 덧붙여 데이터 유실 없이 표시
    for (const [id, c] of Object.entries(si)) {
      if (seen.has(id)) continue;
      sections.push({ id, type: '', label: '(삭제된 섹션)', views: c.views, clicks: c.clicks, elements: c.elements || null });
    }

    const rres = await query(
      `SELECT section_id, section_type, response_data, occurred_at
         FROM dm_event_responses
        WHERE company_id = $1::uuid AND campaign_id = $2::uuid AND customer_id = $3::uuid
        ORDER BY occurred_at ASC
        LIMIT 200`,
      [companyId, req.params.id, customerId],
    );
    const responses = rres.rows.map((r: any) => ({
      sectionId: r.section_id,
      sectionType: r.section_type,
      typeLabel: dmSectionTypeLabel(String(r.section_type || '')),
      summary: summarizeDmResponse(String(r.section_type || ''), r.response_data, propsOf.get(String(r.section_id))),
      occurredAt: r.occurred_at,
    }));

    const viewed = !!row?.viewed_at;
    return res.json({
      success: true,
      view: viewed ? {
        viewedAt: row.viewed_at,
        lastActiveAt: row.last_active_at || null,
        durationSeconds: Number(row.duration_seconds || 0),
        maxScrollPct: row.max_scroll_pct === null || row.max_scroll_pct === undefined ? null : Number(row.max_scroll_pct),
        pageReached: Number(row.page_reached || 0),
        totalPages: Number(row.total_pages || 0),
        progressPct: computeDmProgressPct(row.page_reached, row.total_pages, row.max_scroll_pct),
        completed: isDmCompleted(row.page_reached, row.total_pages, row.max_scroll_pct),
      } : null,
      sections,
      responses,
    });
  } catch (err: any) {
    const msg = err?.message || '';
    if ((msg.includes('relation') || msg.includes('column')) && msg.includes('does not exist')) {
      return res.status(503).json({ error: 'DB 마이그레이션 필요: dm_recipient_tokens/dm_views/dm_event_responses 확인 요청', code: 'DB_MIGRATION_PENDING' });
    }
    console.error('[DM 수신자 상세] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err, '수신자 상세 조회 실패') });
  }
});

// POST /api/dm/:id/generate-copy — DM 발송용 문안 1개 생성 (브랜드보이스 주입, %DM링크% 포함) — P4 편집기
//   경량 단일 생성(캠페인 다변형 generate-message와 별개). 종량제 3크레딧(금액 = 크레딧 CT aiCallCost · 원천 단가).
//   ★ 2026-07-02(3) Harold 지시 — 문안은 "DM 편집 내용"에 근거해 생성(섹션 요약 주입) + JSON 응답 방어 파싱.
dmRouter.post('/:id/generate-copy', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    // ★ 2026-07-02(3) Harold 지시 — 프롬프트는 선택. 비워두면 편집된 DM 내용만으로 자동 생성.
    const { prompt } = req.body as { prompt?: string };
    const userPrompt = prompt?.trim() || '';
    // ★ 2026-07-07(4) SMS 우선 옵션 — hlj.kr 단축링크(22자) 도입으로 90바이트 SMS가 가능해짐. 기본은 기존 LMS.
    const lengthMode: 'sms' | 'lms' = req.body?.length_mode === 'sms' ? 'sms' : 'lms';

    // DM 편집 내용 요약 — 문자는 이 DM 페이지를 알리는 것이므로 실제 편집된 내용이 문안의 근거
    const dm = await getDmDetail(req.params.id, companyId);
    if (!dm) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });
    const { message: alertMsg, efficacyDropped } = await generateDmAlertCopy({ dm, userPrompt, lengthMode, companyId, userId });
    let msg = alertMsg;
    if (!msg) return res.status(500).json({ error: '문안 생성 결과가 비어 있습니다. 다시 시도해주세요.' });
    if (!msg.includes('%DM링크%')) msg = `${msg}\n%DM링크%`;
    const note = efficacyNote('generate', efficacyDropped);
    return res.json({ success: true, message: msg, ...(note ? { notes: [note] } : {}) });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) return res.status(402).json({ error: '크레딧이 부족합니다. 충전 후 이용해주세요.', code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 원장 쓰기 실패 = 503(AI 결과 정산 한 곳)
    console.error('[DM 문안 생성] 오류:', err?.message);
    return res.status(500).json({ error: publicErrorText(err, '문안 생성 실패') });
  }
});

// ★ 2026-10-25 R15 — POST /:id/render-sample(샘플 고객 기준 뷰어 HTML)은 부르던 옛 만들기 화면을 지워 부르는 곳 0 → 삭제

// ============================================================
//  레거시 → 섹션 변환 (D125 §15)
// ============================================================

// POST /api/dm/:id/convert-to-scroll — slides 모드 DM을 sections 모드로 변환
dmRouter.post('/:id/convert-to-scroll', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const dm = await getDmDetail(req.params.id, companyId);
    if (!dm) return res.status(404).json({ error: 'DM을 찾을 수 없어요.' });
    if (dm.layout_mode === 'scroll') return res.status(400).json({ error: '이미 섹션 모드예요.' });

    const { sections } = convertLegacyToSections({
      title: dm.title,
      header_template: dm.header_template,
      footer_template: dm.footer_template,
      header_data: dm.header_data,
      footer_data: dm.footer_data,
      pages: dm.pages,
    });

    // D128: 변환 결과를 단일 페이지로 감싸서 저장 (향후 페이지 분할 편집 가능)
    const convertedPages = [{ id: 'p-converted', sections }];
    const updated = await updateDm(req.params.id, companyId, {
      layout_mode: 'scroll',
      sections,
      pages: convertedPages,
      approval_status: 'draft',
    } as any);

    return res.json({ dm: updated, converted_sections: sections.length });
  } catch (err: any) {
    console.error('[DM 레거시변환] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err, '변환 실패') });
  }
});

// ============================================================
//  테스트 발송 (D125 §14)
// ============================================================

// POST /api/dm/:id/test-send — 담당자 번호로 테스트 SMS + DM 링크
dmRouter.post('/:id/test-send', requireDmAccess, demoBlock, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });

    // 담당자 번호: frontend가 body로 보내면 그것, 없으면 회사 담당자(test_contacts) CT-11 자동 조회 (campaigns/test-send와 동일 — 사용자별 격리)
    let phones: string[] = Array.isArray(req.body?.manager_phones) ? req.body.manager_phones : [];
    if (phones.length === 0 && userId) {
      const contacts = await getUserTestContacts(companyId, userId);
      phones = contacts.map((c) => c.phone);
    }
    const cleanPhones = phones.map((p) => String(p).replace(/[^0-9]/g, '')).filter((p) => p.length >= 10 && p.length <= 11);
    if (cleanPhones.length === 0) return res.status(400).json({ error: '등록된 담당자 번호가 없어요. 설정 > 담당자 번호에서 추가해주세요.' });
    if (cleanPhones.length > 5) return res.status(400).json({ error: '테스트 발송은 최대 5명까지예요.' });

    const dm = await getDmDetail(req.params.id, companyId);
    if (!dm) return res.status(404).json({ error: 'DM을 찾을 수 없어요.' });

    // ★ 2026-07-24(Harold 확정): 미발행 DM 테스트 발송 시 자동발행(publishDm) 금지 — 크레딧 없이 short_code(발행 URL)가
    //   영구 발급돼 목록 복사·실사용으로 발행 과금을 우회하던 결함(서수란 접수). 발행(과금) 후에만 테스트 발송 허용.
    //   발행 전 확인은 편집기 캔버스 미리보기로. (발송 경로 1096은 발행비 게이트로 차감 후 발행 — 무게이트는 여기뿐이었음)
    if (!dm.short_code) {
      return res.status(400).json({ error: '발행 후 테스트 발송이 가능해요. 발행 전에는 편집기 미리보기로 확인해주세요.', code: 'DM_NOT_PUBLISHED' });
    }
    // ★ 2026-08-06 중지분은 테스트 발송도 막는다(Codex 적대검증 high).
    //   `short_code`는 중지돼도 남아 있으므로 위 가드를 그대로 통과한다 —
    //   담당자 번호로 종료된 404 링크가 나가 "중지가 안 먹었다"는 오진으로 이어진다.
    if (dm.status === 'stopped') {
      return res.status(409).json({ error: '중지된 DM입니다. 먼저 [재개]를 눌러주세요.', code: 'DM_STOPPED' });
    }

    // ★ 2026-10-25 원장 #72 — 테스트 링크 = 공용 화면(?p=test = 기록 · 재고 · 1인 1회에 닿지 않는 표식).
    //   옛: 「- 샘플: VIP 샘플」 · &s=vip 를 붙였지만 뷰어는 읽지 않아 「고객님」 화면이 열렸다(문장 ≠ 화면).
    //   ⛔ 공개 주소가 샘플 값을 읽게 하지 않는다 — 샘플 = 실제 대표 고객이라 주소에 ?p=test&s=vip 만 붙이면 누구나 실고객 정보를 보게 된다.
    const url = dmRecipientLink(dm.short_code, 'test');   // ★ 1206 §26-5 C-3 링크 식 한 곳
    const body = sanitizeSmsText(
      `[DM 테스트 발송]\n${dm.title || '(제목 없음)'}\n\n미리보기: ${url}\n\n- 받는 분 이름 등 고객 값은 실제 발송 때 채워져요\n- 발송 시각: ${new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}`
    );

    // ★ 2026-06-24: app_etc1은 SMSQ_SEND_10에서 varchar(50). 옛 `dm-test-${UUID}-${Date.now()}`(58자)가
    //   넘쳐 INSERT가 'Data too long'으로 던져지고 아래 per-phone catch에 삼켜져, 화면엔 "요청을 보냈어요"인데
    //   큐 0건(미발송)이던 버그. 캠페인 테스트(campaigns.ts:350)와 동일하게 'test'로 통일 — 50자 안에 들어가고
    //   테스트 내역·정산·통계(app_etc1='test' AND app_etc2=회사ID 조회)에도 자동 포함된다.
    //   어느 DM인지는 본문(`[DM 테스트 발송]\n제목\n미리보기:URL`)에 이미 있어 식별 손실 없음.
    const testId = 'test';
    const subject = `[DM 테스트] ${dm.title || ''}`.slice(0, 40);

    // ★ 2026-06-22: 빈 callBack은 발신번호가 없어 실제 발송이 안 됨(테스트 "보냈어요"인데 문자 안옴) → 회사 기본 발신번호 조회(campaigns 테스트발송과 동일 경로).
    const cbRow = await query(`SELECT phone FROM callback_numbers WHERE company_id = $1 AND is_default = true LIMIT 1`, [companyId]);
    const testCallback = cbRow.rows[0]?.phone || '';

    const results: Array<{ phone: string; ok: boolean; error?: string }> = [];
    for (const phone of cleanPhones) {
      try {
        await insertTestSmsQueue(
          phone,
          testCallback,  // 회사 기본 발신번호 (campaigns 테스트발송과 동일; 없으면 Agent fallback)
          body,
          'LMS',       // LMS (본문 + URL 링크) — ★ toQtmsgType는 풀네임을 받음. 옛 'L'은 MMS로 떨궈져 "이미지 필수" 실패.
          testId,
          subject,
          { companyId, billId: userId },
        );
        results.push({ phone, ok: true });
      } catch (e: any) {
        // ★ 2026-10-24 세 채널 구조체크 ⑩ — 받는 사람별 실패 사유도 고객 글로(원문은 로그 · 응답 results 와 첫 사유 문장이 이 값을 싣는다)
        results.push({ phone, ok: false, error: publicErrorText(e, '적재하지 못했어요', 'DM 테스트발송') });
      }
    }

    const sentCount = results.filter((r) => r.ok).length;
    const failedCount = results.filter((r) => !r.ok).length;
    // ★ 2026-06-24: 전건 적재 실패면 200으로 거짓 성공을 주지 않는다(효과 검증 후 성공 표시 — 0611 6원칙).
    //   옛 코드는 per-phone INSERT 오류를 results에 담고도 항상 ok:true/200을 반환해 화면이
    //   "요청을 보냈어요"라고 거짓말했다(이번 버그의 표면 증상). 적재 0건이면 실패 사유를 그대로 노출.
    if (sentCount === 0) {
      const firstErr = results.find((r) => !r.ok)?.error;
      return res.status(500).json({
        ok: false,
        sent: 0,
        failed: failedCount,
        error: firstErr ? `테스트 발송 적재 실패: ${firstErr}` : '테스트 발송에 실패했어요.',
        results,
      });
    }
    return res.json({
      ok: true,
      sent: sentCount,
      failed: failedCount,
      preview_url: url,
      results,
    });
  } catch (err: any) {
    console.error('[DM 테스트발송] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err, '테스트 발송 실패') });
  }
});

// ============================================================
//  버전 관리 + 승인 (D125 §13)
// ============================================================

// GET /api/dm/:id/versions — 버전 목록
dmRouter.get('/:id/versions', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    // ⛔ 버전 API 셋(목록·저장·복원)이 **같은 소유 가드**를 지난다. 둘만 막으면 남은 하나로 같은 내용이 샌다
    //   (목록이 `sections`·`brand_kit`을 그대로 돌려준다). 정책 원천 = 0714 서수란 신고 · `canAccessDm`.
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '이 DM에 접근할 권한이 없어요.' });
    }
    const { rows: versions, truncated } = await listDmVersions(req.params.id, companyId);
    return res.json({ versions, truncated });
  } catch (err: any) {
    console.error('[dm/versions] 목록 조회 실패:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '버전 목록을 불러오지 못했습니다.' });
  }
});

// POST /api/dm/:id/versions — 새 버전 저장
dmRouter.post('/:id/versions', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    const userId = req.user?.userId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    // ⛔ 사용자별 소유 가드(0714 서수란 신고 정책)를 이 라우트만 빠뜨리고 있었다(★Codex 적대 1R high).
    //   회사 격리는 "같은 회사 남의 DM"을 막지 못한다. 저장 응답에 화면 상태가 실리므로 열람 경로이기도 하다.
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, userId))) {
      return res.status(403).json({ error: '이 DM에 접근할 권한이 없어요.' });
    }
    const dm = await getDmDetail(req.params.id, companyId);
    if (!dm) return res.status(404).json({ error: 'DM을 찾을 수 없어요.' });
    const label = (req.body?.label || `수동저장 ${new Date().toLocaleString('ko-KR')}`) as string;
    const note = (req.body?.note || null) as string | null;
    const sections = extractFlatSectionsFromDm(dm);
    const brandKit = typeof dm.brand_kit === 'string' ? JSON.parse(dm.brand_kit) : (dm.brand_kit || {});
    // ⛔ 화면 상태 전부를 담는다(★2026-08-25 재오픈) — `sections`만 담으면 복원해도 화면이 안 바뀐다.
    //   평탄화한 `sections`는 옛 소비처(diff 표시·옛 번들)를 위해 함께 남긴다.
    const snapshot = buildDmSnapshot(dm);
    const version = await saveDmVersion(req.params.id, label, sections, brandKit, note, userId, snapshot);
    // ⛔ 스냅샷 본문(화면 상태 전부)은 응답에 싣지 않는다 — 화면은 저장 뒤 목록을 다시 불러온다.
    //   `RETURNING *`을 그대로 돌려주면 필요 없는 전체 상태가 매 저장마다 흘러나간다.
    const { snapshot: _omit, sections: _omitSections, brand_kit: _omitBrandKit, ...meta } = version || {};
    return res.json({ version: meta });
  } catch (err: any) {
    if (isMissingSchemaError(err)) {
      console.error('[dm/versions] snapshot 컬럼 부재:', err?.message);
      return res.status(503).json(migrationPendingBody('dm_versions.snapshot 컬럼 추가'));
    }
    console.error('[dm/versions] 스냅샷 저장 실패:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '스냅샷을 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
  }
});

// POST /api/dm/:id/versions/:vid/restore — 버전 복원
dmRouter.post('/:id/versions/:vid/restore', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    // ⛔ 복원은 화면 상태를 통째로 덮는 파괴적 동작이다 — 소유 가드를 반드시 지난다(★Codex 적대 1R high).
    if (!(await canAccessDm(req.params.id, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '이 DM에 접근할 권한이 없어요.' });
    }
    // ★ 2026-10-19 B-1014-3⑤ — 발행 중 DM 복원 = 되돌릴 모습으로 같은 관문(링크 결함 · 채울 자리)을 본다(옛: 게이트 없이 라이브 주소를 덮었다)
    const curDm = await getDmDetail(req.params.id, companyId);
    if (curDm?.status === 'published') {
      const ver = await query(`SELECT sections, brand_kit, snapshot FROM dm_versions WHERE id = $1 AND dm_id = $2`, [req.params.vid, req.params.id]);
      if (ver.rows.length === 0) return res.status(404).json({ error: '버전을 찾을 수 없어요.' });
      const plan = planDmRestore(ver.rows[0]);
      const pick = (k: string) => (k in plan.values ? (plan.values as any)[k] : curDm[k]);
      // ★ 2026-10-24 ⑮ 관문이 고객 화면도 그려 보므로 지금 DM 전체(제목 · 꼴 · 브랜드)에 바뀔 칸만 얹어 넘긴다
      const block = dmPublishStaticBlock({ ...curDm, sections: pick('sections'), pages: pick('pages'), header_data: pick('header_data'), footer_data: pick('footer_data') } as any);
      if (block) return res.status(409).json({ error: `보내진 DM 이라 이 버전으로 되돌리지 않았어요. ${block.error}`, code: block.code });
    }
    const restored = await restoreDmVersion(req.params.id, req.params.vid, companyId);
    if (!restored) return res.status(404).json({ error: '버전을 찾을 수 없어요.' });
    // mergedPages = 페이지 경계가 없던 옛 스냅샷이라 한 페이지로 합쳐 되돌렸다(화면이 그대로 알린다)
    return res.json({ dm: restored.dm, mergedPages: restored.mergedPages });
  } catch (err: any) {
    if (isMissingSchemaError(err)) {
      console.error('[dm/versions/restore] snapshot 컬럼 부재:', err?.message);
      return res.status(503).json(migrationPendingBody('dm_versions.snapshot 컬럼 추가'));
    }
    // ⛔ 드라이버·DB 원문을 사용자에게 돌려주지 않는다(★2026-08-24 접수 cmt6qug4s00v1jnotsqeaf12g).
    //   화면에 `invalid input syntax for type json`이 그대로 떴다. 원인은 로그로 남기고 고객에게는 할 일을 준다.
    console.error('[dm/versions/restore] 복원 실패:', err);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: '이 버전으로 되돌리지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
  }
});

// ============================================================
//  브랜드 킷 + 템플릿 (D125 §12)
// ============================================================

// ★ 2026-12-16 C190 브랜드 범위(설계서 docs/2026-12-16-brand-basic-info-per-user-design.md §5-4) — 읽기 · 쓰기 = CT utils/brand-scope.ts
//   옛 주소 = 옛 계약 그대로(읽기 = 회사 값 · 뜻이 바뀐 칸의 저장 = 409 BRAND_FORM_RELOAD · 쓰기 0) · 새 주소 /v2 = 범위(요청 계정) 값
const brandRouteFail = (res: any, err: any, label: string) => {
  console.error(`[DM ${label}] 오류:`, err?.message);
  if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로(409 BRAND_FORM_RELOAD · 503 DB_MIGRATION_PENDING 포함)
  return res.status(500).json({ error: publicErrorText(err) });
};

// GET /api/dm/brand-kit — 회사 브랜드 킷(옛 주소 = 회사 킷 그대로 · BrandKitTab · QuickCampaignPage)
dmRouter.get('/brand-kit', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const kit = await brandKitOf({ companyId, userId: null });
    return res.json({ brand_kit: kit, default: DEFAULT_BRAND_KIT });
  } catch (err: any) {
    return brandRouteFail(res, err, 'BrandKit GET');
  }
});

// GET /api/dm/brand-kit/v2 — 범위 킷(연락처 · SNS = 요청 계정 값 · 나머지 = 회사 공통)
dmRouter.get('/brand-kit/v2', async (req: any, res: any) => {
  try {
    if (!req.user?.companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const kit = await brandKitOf(requestBrandScope(req));
    return res.json({ brand_kit: kit, default: DEFAULT_BRAND_KIT });
  } catch (err: any) {
    return brandRouteFail(res, err, 'BrandKit v2 GET');
  }
});

// PUT /api/dm/brand-kit — 회사 공통 시각 칸(로고 · 색 · 서체 · 말투 등)만 · 연락처 · SNS 가 몸에 있으면 쓰기 0 · 409(그 칸 = brand-basic-info/v2)
dmRouter.put('/brand-kit', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const patch = req.body && typeof req.body === 'object' ? req.body : {};
    if ('contact' in patch || 'sns' in patch) throw brandFormReload();
    const kit = await saveCompanyKitVisual(companyId, patch);
    return res.json({ brand_kit: kit });
  } catch (err: any) {
    return brandRouteFail(res, err, 'BrandKit PUT');
  }
});
// GET /api/dm/industry-codes — 문안 참조 업종 목록 (회사 접근 가능·기본정보 탭 셀렉트용, SSOT=industry-codes.ts)
dmRouter.get('/industry-codes', async (req: any, res: any) => {
  try {
    if (!req.user?.companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    return res.json({ industries: INDUSTRY_CODES.map((code) => ({ code, label: INDUSTRY_LABELS[code] })) });
  } catch (err: any) {
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err) });
  }
});

// GET /api/dm/brand-basic-info — 옛 주소 = 회사 값 그대로(사용자 없이 CT)
dmRouter.get('/brand-basic-info', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const info = await brandBasicOf({ companyId, userId: null });
    return res.json({ basic_info: info });
  } catch (err: any) {
    return brandRouteFail(res, err, 'BrandBasicInfo GET');
  }
});

// PUT /api/dm/brand-basic-info — 옛 주소 = 쓰기 0 · 409(옛 화면은 불러온 값을 통째로 되돌려 보낸다)
dmRouter.put('/brand-basic-info', async (_req: any, res: any) => {
  return brandRouteFail(res, brandFormReload(), 'BrandBasicInfo PUT');
});

// GET /api/dm/brand-basic-info/v2 — 범위 값 + 바꿀 수 있는 칸 + 사업자 출처 + 범위(브랜드 학습 ①기본정보 탭)
dmRouter.get('/brand-basic-info/v2', async (req: any, res: any) => {
  try {
    if (!req.user?.companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    return res.json(await brandViewOf(requestBrandScope(req), requestBrandActor(req)));
  } catch (err: any) {
    return brandRouteFail(res, err, 'BrandBasicInfo v2 GET');
  }
});

// PUT /api/dm/brand-basic-info/v2 — 몸 { changes: 바꾼 칸 · 키만(기본 칸 + contact · sns) } → CT 저장 한 번(한 트랜잭션) · 못 바꾸는 칸 = skipped(요청 전체 거절 0)
dmRouter.put('/brand-basic-info/v2', async (req: any, res: any) => {
  try {
    if (!req.user?.companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const changes = req.body?.changes && typeof req.body.changes === 'object' ? req.body.changes : {};
    const r = await saveBrand(requestBrandScope(req), requestBrandActor(req), { basic: changes, contact: changes.contact, sns: changes.sns });
    // ★ 1216 C190 구현 3R — 답 = 불러오기(GET /v2)와 같은 보기(바꿀 수 있는 칸 · 사업자 출처 · 범위 포함) + 연락처 · SNS + skipped
    return res.json({ basic_info: r.basic_info, editable: r.editable, legal_source: r.legal_source, scope: r.scope, contact: r.contact, sns: r.sns, skipped: r.skipped });
  } catch (err: any) {
    // 사업자등록번호 형식(normalizeBizNumber CT) = 400 BIZ_NO_INVALID · 새 표 없음 = 503 DB_MIGRATION_PENDING(UserFacingError)
    return brandRouteFail(res, err, 'BrandBasicInfo v2 PUT');
  }
});
// ============================================================
//  검수 엔진 (D125 §10)
// ============================================================

// POST /api/dm/:id/validate — 10영역 자동 검수
dmRouter.post('/:id/validate', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const dm = await getDmDetail(req.params.id, companyId);
    if (!dm) return res.status(404).json({ error: 'DM을 찾을 수 없습니다.' });

    const samples = await selectSampleCustomers(companyId, req.user?.userId);
    const result = await validateDm(
      {
        sections: extractFlatSectionsFromDm(dm),
        brand_kit: dm.brand_kit,
        scheduled_at: dm.scheduled_at || null,
        publish_mode: (req.body?.publish_mode as 'now' | 'scheduled' | 'approval_required') || 'now',
      },
      { sampleCustomers: samples.map((s) => ({ key: s.key, data: s.data })) },
    );

    // validation_result 컬럼에 저장
    try {
      await query(
        `UPDATE dm_pages SET validation_result = $1, updated_at = NOW() WHERE id = $2 AND company_id = $3`,
        [JSON.stringify(result), req.params.id, companyId],
      );
    } catch (e) {
      console.warn('[DM 검수결과 저장] 실패:', (e as any)?.message);
    }

    // ★ 2026-10-05 한줄로 시그니처 — 첫 발행 관문의 앞 두 칸(링크 결함 · 채울 자리)을 함께 싣는다(필드 추가만 · 기존 필드 무변경).
    //   화면 완성도 줄이 "보내기 전에 N곳"을 관문이 막는 것과 같은 기준으로 센다. 저장(validation_result)은 검수 결과 그대로.
    //   이 판정이 실패해도 기존 검수 응답은 그대로 나간다(검수를 쓰는 기존 화면이 500을 받지 않게 · 값만 null).
    let staticBlock: ReturnType<typeof dmPublishStaticBlock> = null;
    try { staticBlock = dmPublishStaticBlock(dm); } catch (e) { console.warn('[DM 검수] 첫 발행 관문 앞 판정 실패:', (e as any)?.message); }
    return res.json({ ...result, publish_static_block: staticBlock ? { code: staticBlock.code, error: staticBlock.error } : null });
  } catch (err: any) {
    console.error('[DM 검수] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err, '검수 실패') });
  }
});

// POST /api/dm/ai/improve — 전체 섹션 카피 개선 제안
dmRouter.post('/ai/improve', async (req: any, res: any) => {
  try {
    const sections = req.body?.sections as Section[] | undefined;
    const brandKit = req.body?.brand_kit;
    if (!Array.isArray(sections)) return res.status(400).json({ error: '블록이 하나 이상 있어야 해요.' });
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    // ★ 2026-10-10 Harold 결정 H4 — 0크레딧 다듬기는 회사당 동시 1건(블록마다 버튼이 생겨 무료 AI 호출이 겹쳐 쌓이지 않게).
    const improveLock = `dm-improve:${companyId}`;
    if (!tryAcquireInflight(improveLock)) return res.status(409).json({ error: '다른 다듬기가 진행 중이에요. 잠시 뒤 다시 눌러 주세요.', code: 'IN_FLIGHT' });
    let improved: Awaited<ReturnType<typeof improveMessage>>;
    try {
      improved = await improveMessage(sections, brandKit, companyId, req.user?.userId ? String(req.user.userId) : null);   // ★ 1216 C190 요청 계정
    } finally {
      releaseInflight(improveLock);
    }
    // ★ 2026-10-24 ② 버린 제안 수 = 서버 문장(화면은 「카피가 이미 좋아요」 대신 이 문장을 그린다)
    const note = efficacyNote('rewrite', improved.rejected);
    return res.json({ suggestions: improved.suggestions, ...(note ? { notes: [note] } : {}) });
  } catch (err: any) {
    console.error('[DM AI improve] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err, 'AI 개선 제안 실패') });
  }
});

// ============================================================
//  A/B 테스트 CRUD (D126 V2)
// ============================================================

// GET /api/dm/ab-tests — 목록
dmRouter.get('/ab-tests', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const { rows: tests, truncated } = await listAbTests(companyId, resolveOwnerScope(req));   // ★ 2026-10-24 ⑫ 담당자 = 본인 것만
    return res.json({ tests, truncated });
  } catch (err: any) {
    console.error('[AB목록] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err) });
  }
});

// POST /api/dm/ab-tests — 신규 생성
dmRouter.post('/ab-tests', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });

    const body = req.body || {};
    if (!body.name || !body.variant_a_page_id || !body.variant_b_page_id) {
      return res.status(400).json({ error: '비교 이름과 비교할 DM 두 개를 골라 주세요.' });
    }
    // ★ 2026-10-24 ⑫ — 비교할 DM 도 본인이 볼 수 있는 것만(DM 소유 가드 CT · 옛: 같은 회사 남의 DM 으로 테스트를 만들 수 있었다)
    if (!(await canAccessEveryDm([body.variant_a_page_id, body.variant_b_page_id, body.variant_c_page_id], companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '본인이 생성한 DM만 비교할 수 있습니다.' });
    }
    const test = await createAbTest(companyId, req.user?.userId || null, {
      name: body.name,
      description: body.description,
      variant_a_page_id: body.variant_a_page_id,
      variant_b_page_id: body.variant_b_page_id,
      variant_c_page_id: body.variant_c_page_id || null,
      variant_a_weight: body.variant_a_weight,
      variant_b_weight: body.variant_b_weight,
      variant_c_weight: body.variant_c_weight,
      primary_metric: body.primary_metric,
    });
    return res.json({ test });
  } catch (err: any) {
    console.error('[AB생성] 오류:', err.message);
    return res.status(400).json({ error: publicErrorText(err, '생성 실패') });   // ★ 2026-10-24 ⑩ 4xx 도 원문 0
  }
});

// GET /api/dm/ab-tests/:id — 상세 + 최신 집계
dmRouter.get('/ab-tests/:id', requireAbTestAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const summary = await aggregateResults(req.params.id, companyId);
    if (!summary) return res.status(404).json({ error: '찾을 수 없습니다.' });
    return res.json(summary);
  } catch (err: any) {
    console.error('[AB상세] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err) });
  }
});

// PUT /api/dm/ab-tests/:id — 수정
dmRouter.put('/ab-tests/:id', requireAbTestAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const ub = req.body || {};
    // ★ 2026-10-24 ⑫ — 바꿀 비교 대상도 본인이 볼 수 있는 DM 만(만들기와 같은 판정)
    if (!(await canAccessEveryDm([ub.variant_a_page_id, ub.variant_b_page_id, ub.variant_c_page_id], companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '본인이 생성한 DM만 비교할 수 있습니다.' });
    }
    const updated = await updateAbTest(req.params.id, companyId, ub);
    if (!updated) return res.status(404).json({ error: '찾을 수 없습니다.' });
    return res.json({ test: updated });
  } catch (err: any) {
    console.error('[AB수정] 오류:', err.message);
    return res.status(400).json({ error: publicErrorText(err, '수정 실패') });   // ★ 2026-10-24 ⑩ 4xx 도 원문 0
  }
});

// POST /api/dm/ab-tests/:id/start — 시작 (short_code 발급 + status='running')
dmRouter.post('/ab-tests/:id/start', requireAbTestAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const test = await startAbTest(req.params.id, companyId);
    if (!test) return res.status(404).json({ error: '찾을 수 없습니다.' });
    return res.json({ test });
  } catch (err: any) {
    console.error('[AB시작] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err) });
  }
});

// POST /api/dm/ab-tests/:id/pause — 일시정지
dmRouter.post('/ab-tests/:id/pause', requireAbTestAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const test = await pauseAbTest(req.params.id, companyId);
    if (!test) return res.status(404).json({ error: '실행 중인 테스트가 아닙니다.' });
    return res.json({ test });
  } catch (err: any) {
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err) });
  }
});

// POST /api/dm/ab-tests/:id/complete — 종료 + result_summary 고정
dmRouter.post('/ab-tests/:id/complete', requireAbTestAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const test = await completeAbTest(req.params.id, companyId);
    if (!test) return res.status(404).json({ error: '찾을 수 없습니다.' });
    return res.json({ test });
  } catch (err: any) {
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err) });
  }
});

// DELETE /api/dm/ab-tests/:id
dmRouter.delete('/ab-tests/:id', requireAbTestAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const ok = await deleteAbTest(req.params.id, companyId);
    if (!ok) return res.status(404).json({ error: '찾을 수 없습니다.' });
    return res.json({ success: true });
  } catch (err: any) {
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: publicErrorText(err) });
  }
});

// ============================================================
//  A/B 테스트 공개 뷰어 (인증 불필요 — dmPublicRouter에 등록)
// ============================================================

// GET /api/dm/v/ab/:code — variant 선택 + 해당 DM 렌더
dmPublicRouter.get('/ab/:code', async (req: Request, res: Response) => {
  try {
    const test = await getAbTestByShortCode(req.params.code);
    if (!test) return res.status(404).send(renderDmErrorHtml('A/B 테스트를 찾을 수 없어요.'));

    // 쿠키 스티키
    const cookieName = `dm_ab_${test.id.replace(/-/g, '')}`;
    const raw = req.headers.cookie || '';
    const match = raw.match(new RegExp(`${cookieName}=(a|b|c)`));
    const existing = match ? (match[1] as AbVariantKey) : undefined;
    const variant = pickVariant(test, existing);

    const pageId = variantToPageId(test, variant);
    if (!pageId) return res.status(404).send(renderDmErrorHtml('보여 드릴 비교 DM이 없어요.'));

    // ★ 2026-08-06 A/B 공개 URL도 발행 상태를 본다(Codex 적대검증 high).
    //   그 전에는 id로만 읽어, 중지한 variant가 이 주소로 계속 노출됐다 — 일반 뷰어만 막고 옆문을 열어 둔 셈이다.
    //   fail-closed: `published`가 아니면 렌더하지 않고, 중지분에만 종료 문구를 준다(없는 문서와 다른 말).
    // ★ 2026-08-06 **회사 조건도 함께 건다**(Codex 2R critical) — 테스트 행의 회사는 이미 손에 있는데
    //   page를 id로만 읽고 있었다. variant에 타사 UUID가 들어가면 이 공개 주소가 그 회사 DM을 그대로 렌더한다.
    //   UUID를 알아야 한다는 조건은 권한 경계가 아니다.
    const dmRes = await query(
      `SELECT * FROM dm_pages WHERE id = $1 AND company_id = $2 AND status = 'published'`,
      [pageId, test.company_id],
    );
    const dm = dmRes.rows[0];
    if (dm && dm.company_id === getOutreachContext()?.companyId) res.setHeader('X-Robots-Tag', 'noindex, nofollow'); // 아웃리치 DM = noindex(불변 23)
    if (!dm) {
      let stopped = false;
      try { stopped = await isDmStopped(pageId, test.company_id); } catch { /* 기존 문구로 폴백 */ }
      return res.status(404).send(renderDmErrorHtml(stopped ? '종료된 페이지입니다.' : 'DM을 찾을 수 없어요.'));
    }

    // ★ 2026-09-27 한줄로 V2 R120 — 열람 기록은 뷰어 진입 비콘(init) 1곳(일반 DM과 같은 원칙 · 아래 비콘 주소를 A/B 기록으로 바꾼다).
    //   옛: 여기서 첫 조회 1행을 남기고 비콘은 일반 DM 주소로 가서 A/B 기록엔 체류·완독이 쌓이지 않았다.

    // 쿠키 발급 (30일)
    if (!existing) {
      res.setHeader(
        'Set-Cookie',
        `${cookieName}=${variant}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax`,
      );
    }

    // ★ 2026-07-02(2) A/B 뷰어도 치환 경로(customer=null) — %고객명% 원문 노출 차단 (동일 패턴 전수 적용)
    let html: string;
    try {
      html = await renderDmViewerHtmlWithCustomer(dm, '/api/dm/v', null, dm.company_id);
    } catch {
      html = renderDmViewerHtml(dm, '/api/dm/v');
    }
    // 열람 진행 비콘(진입·체류·이탈)만 A/B 기록 주소로 — 설문·이벤트 응답은 원래 DM 주소 그대로(뷰어의 추적 식 하나만 바꾼다)
    const abCode = String(req.params.code).replace(/[^0-9A-Za-z_-]/g, '');
    html = html.split("TRACK_URL + '/' + CODE + '/track'").join(`'/api/dm/v/ab/${abCode}/track'`);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err: any) {
    console.error('[AB뷰어] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    res.status(500).send(renderDmErrorHtml('일시적 오류가 발생했습니다.'));
  }
});

// POST /api/dm/v/ab/:code/track — A/B 열람 진행 추적
dmPublicRouter.post('/ab/:code/track', async (req: Request, res: Response) => {
  try {
    const test = await getAbTestByShortCode(req.params.code);
    if (!test) return res.status(404).json({ error: 'Not found' });

    const cookieName = `dm_ab_${test.id.replace(/-/g, '')}`;
    const raw = req.headers.cookie || '';
    const match = raw.match(new RegExp(`${cookieName}=(a|b|c)`));
    const variant: AbVariantKey = match ? (match[1] as AbVariantKey) : 'a';
    const pageId = variantToPageId(test, variant);
    if (!pageId) return res.status(404).json({ error: 'variant page not found' });

    const b = req.body || {};
    const ip = req.ip || req.socket?.remoteAddress || null;
    const ua = req.headers['user-agent'] || null;

    await trackAbTestView({
      abTestId: test.id, variant, dmPageId: pageId, companyId: test.company_id,
      phone: typeof b.phone === 'string' && b.phone ? b.phone : null,
      anonymousId: typeof b.anon === 'string' && b.anon ? b.anon : null,
      pageReached: b.page_reached,
      totalPages: b.total_pages,
      durationDelta: b.duration,
      sectionDelta: b.section_interactions,
      maxScrollPct: b.max_scroll_pct,   // ★ 1025 #64 일반 DM 비콘과 같은 칸(완독 판정)
      isInit: b.init === 1 || b.init === true,
      ip, userAgent: ua,
    });
    return res.json({ ok: true, variant });
  } catch (err: any) {
    console.error('[AB추적] 오류:', err.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ error: 'Internal error' });
  }
});

// ============================================================
//  D216+ 신규 endpoint 8건 — 5 AI 모듈 (CT-86 ~ CT-90) + 통계 + 이벤트 응답
// ============================================================

/** 한 번에 만들 수 있는 쪽 수 상한 — 합성은 쪽마다 sharp + 글자 합성 1회다 */
const CATALOG_RENDER_MAX_PAGES = 30;

// POST /api/dm/catalog/render-pages — 쪽 정의 N개 → 쪽 이미지 N장(1200×1600). AI 호출 0 · 크레딧 0(사용자가 자리에 직접 넣는 편집 행위)
//   사진은 우리 저장본만 읽는다(dm-catalog-render readLocalImage) · 숫자는 새기지 않는다(상품 정보 = 쪽 밖 칩)
dmRouter.post('/catalog/render-pages', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ success: false, error: '회사 권한이 필요합니다.' });
    const raw = Array.isArray(req.body?.pages) ? req.body.pages : [];
    if (raw.length === 0) return res.status(400).json({ success: false, error: '만들 쪽이 없습니다.' });
    if (raw.length > CATALOG_RENDER_MAX_PAGES) {
      return res.status(400).json({ success: false, error: `쪽은 한 번에 ${CATALOG_RENDER_MAX_PAGES}장까지 만들 수 있어요.` });
    }
    const brandColor = typeof req.body?.brand_color === 'string' ? req.body.brand_color : null;
    const pages: Array<{ template: CatalogTemplateKey; url: string | null }> = [];
    for (const p of raw) {
      const template = catalogTemplateOf(String(p?.template || 'one') as CatalogTemplateKey).key;
      const url = await renderCatalogTemplatePage({
        companyId,
        template,
        photos: Array.isArray(p?.photos) ? p.photos.map((x: any) => String(x || '')) : [],
        texts: (p?.texts && typeof p.texts === 'object') ? p.texts : {},
        brandColor,
      });
      pages.push({ template, url });
    }
    const made = pages.filter((p) => p.url).length;
    if (made === 0) return res.status(422).json({ success: false, error: '쪽을 만들지 못했습니다. 사진을 다시 올려 주세요.' });
    return res.json({ success: true, data: { pages, made, failed: pages.length - made } });
  } catch (err: any) {
    console.error('[DM catalog/render-pages] 오류:', err?.message);
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: '쪽을 만들지 못했습니다. 잠시 후 다시 시도해주세요.' });
  }
});

// POST /api/dm/:id/quick-action — CT-87 1-click 3 액션
dmRouter.post('/:id/quick-action', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const campaignId = req.params.id;
    // ★ 2026-09-25 한줄로 전수점검 C-06: id만 받아 다른 회사·다른 사용자의 DM을 읽고 고치던 자리 — 다른 DM 라우트와 같은 소유 가드.
    if (!isUuid(campaignId)) return res.status(400).json({ error: '올바르지 않은 DM ID입니다.' });
    if (!(await canAccessDm(campaignId, companyId, req.user?.userType, req.user?.userId))) {
      return res.status(403).json({ error: '본인이 생성한 DM만 접근할 수 있습니다.' });
    }
    const action = req.body?.action as QuickActionType;
    if (!['ai_refine', 'design_align', 'variable_consistency'].includes(action)) {
      return res.status(400).json({ success: false, error: '알 수 없는 액션' });
    }
    const result = await applyQuickAction(companyId, campaignId, action);
    return res.json({ success: true, data: result });
  } catch (err: any) {
    if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
    if (respondUserError(res, err)) return;
    console.error('[DM quick-action] 오류:', err.message);
    if (isDbMigrationPendingError(err)) {
      return send503Migration(res, 'dm_pages ALTER 4 + dm_event_responses CREATE');
    }
    return res.status(500).json({ success: false, error: publicErrorText(err) });
  }
});

// GET /api/dm/overview — 회사 전체 5 metric 요약
dmRouter.get('/overview', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });

    // ★ 2026-07-14 "내 DM 현황" 사용자 스코프(서수란 신고): 일반 사용자=본인 생성분만, 관리자=회사 전체.
    const isDmAdmin = req.user?.userType === 'company_admin' || req.user?.userType === 'super_admin';
    const ownerId = isDmAdmin ? null : req.user?.userId;
    const ownerAnd = ownerId ? ' AND created_by = $2' : '';
    const ownerParams: any[] = ownerId ? [companyId, ownerId] : [companyId];
    // dm_views/dm_event_responses는 created_by가 없으므로 본인 DM id 하위질의로 스코프.
    const ownDmSubqView = ownerId ? ` AND dm_id IN (SELECT id FROM dm_pages WHERE company_id = $1 AND created_by = $2)` : '';
    const ownDmSubqResp = ownerId ? ` AND campaign_id IN (SELECT id FROM dm_pages WHERE company_id = $1 AND created_by = $2)` : '';

    // dm_pages 집계 = 핵심(목록과 같은 테이블 — 항상 존재). 실패 시에만 전체 오류.
    const totals = await query(
      `SELECT
        COUNT(*) AS total_dm,
        COUNT(*) FILTER (WHERE status = 'published') AS published_dm
      FROM dm_pages
      WHERE company_id = $1${ownerAnd}`,
      ownerParams,
    );

    // dm_views / dm_event_responses = 부분 실패(테이블 미생성 등) 시 0으로 degrade.
    //   한 테이블이 없어도 전체 endpoint를 500 내지 않고 dm_pages 집계는 살려 화면이 비지 않게 한다.
    let totalViews = 0;
    let uniqueViewers = 0;
    let totalResponses = 0;
    try {
      const views30d = await query(
        `SELECT
          COUNT(*) AS total_views,
          COUNT(DISTINCT phone) FILTER (WHERE phone IS NOT NULL) AS unique_viewers
        FROM dm_views
        WHERE company_id = $1 AND viewed_at >= NOW() - INTERVAL '30 days'${ownDmSubqView}`,
        ownerParams,
      );
      totalViews = Number(views30d.rows[0]?.total_views || 0);
      uniqueViewers = Number(views30d.rows[0]?.unique_viewers || 0);
    } catch (e: any) {
      console.warn('[DM overview] dm_views 집계 skip:', e?.message);
    }
    try {
      const responses30d = await query(
        `SELECT COUNT(*) AS total_responses
        FROM dm_event_responses
        WHERE company_id = $1 AND occurred_at >= NOW() - INTERVAL '30 days'${ownDmSubqResp}`,
        ownerParams,
      );
      totalResponses = Number(responses30d.rows[0]?.total_responses || 0);
    } catch (e: any) {
      console.warn('[DM overview] dm_event_responses 집계 skip:', e?.message);
    }

    // ★ 2026-10-25 원장 #73 — 이 값은 응답(응모 · 설문) ÷ 열람이다(클릭이 아니다) · 이름 = 「평균 응답률」(옛: 「평균 클릭률」)
    const avgResponseRate = totalViews > 0 ? (totalResponses / totalViews) * 100 : 0;

    return res.json({
      success: true,
      data: {
        total_dm: Number(totals.rows[0]?.total_dm || 0),
        published_dm: Number(totals.rows[0]?.published_dm || 0),
        total_views_30d: totalViews,
        unique_viewers_30d: uniqueViewers,
        total_responses_30d: totalResponses,
        avg_response_rate_30d: Number(avgResponseRate.toFixed(2)),
      },
    });
  } catch (err: any) {
    console.error('[DM overview] 오류:', err.message);
    if (isDbMigrationPendingError(err)) {
      return send503Migration(res, 'dm_pages ALTER');
    }
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err) });
  }
});

// POST /api/dm/v/:code/event-response — 인터랙션 참여 제출(공개): 동의·식별·중복·룰렛 즉시 추첨
dmPublicRouter.post('/:code/event-response', async (req: Request, res: Response) => {
  try {
    const { code } = req.params;
    const body = req.body || {};
    const sectionId = body.section_id;
    const sectionType = body.section_type;
    if (!sectionId || !sectionType) {
      return res.status(400).json({ success: false, error: '참여 정보가 빠졌어요. 화면을 새로 고친 뒤 다시 해 주세요.' });
    }
    // 식별 우선순위: 토큰(body.r — 발송 링크, 서버 권위) > phone(?p= 쿼리/body — 구 링크 하위호환).
    // customer_id는 클라 신뢰 X.
    const phone = (req.query.p as string) || body.phone || null;
    const result = await submitEventResponse({
      code,
      sectionId,
      sectionType,
      data: body.data ?? body.response_data ?? {},
      anonymousId: body.anonymous_id || null,
      token: typeof body.r === 'string' && body.r ? String(body.r).slice(0, 32) : null,
      phone,
      ip: req.ip || null,
      ua: (req.headers['user-agent'] as string) || null,
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({ success: false, error: result.error });
    }
    return res.json({ success: true, already: result.already || false, result: result.result ?? null, ...(result.test ? { test: true } : {}) });
  } catch (err: any) {
    console.error('[DM event-response] 오류:', err.message);
    if (isDbMigrationPendingError(err)) {
      return send503Migration(res, 'dm_prizes / dm_winners / dm_draw_runs CREATE');
    }
    if (respondUserError(res, err)) return;   // ★ 2026-10-25 R10 — 사용자 조건 오류 = 그 상태 · 문장 그대로
    return res.status(500).json({ success: false, error: publicErrorText(err) });
  }
});

// ════════════════════════════════════════════════════════════
//  인터랙션 결과 — 회사 admin 조회·다운로드·사전지정·경품 (B / 2026-06-14)
// ════════════════════════════════════════════════════════════

const DM_XLSX_LIMITS = { fileSize: 5 * 1024 * 1024, files: 1 };
const dmXlsxUpload = multer({
  storage: multer.memoryStorage(),
  limits: DM_XLSX_LIMITS,
});

/** dm 소유 검증 (companyId 격리) */
async function assertDmOwner(dmId: string, companyId: string): Promise<boolean> {
  const r = await query(`SELECT 1 FROM dm_pages WHERE id = $1 AND company_id = $2`, [dmId, companyId]);
  return r.rows.length > 0;
}

function handleInteractionError(res: any, err: any): void {
  console.error('[DM interaction] 오류:', err.message);
  if (respondUserError(res, err)) return;   // ★ 1206 §26-4 C-3 즉석 지정 명단 통째 거절(400 · 그 문장 그대로)
  if (isDbMigrationPendingError(err)) {
    send503Migration(res, 'dm_prizes / dm_winners / dm_draw_runs CREATE');
    return;
  }
  res.status(500).json({ error: publicErrorText(err) });
}

// GET /api/dm/:id/responses?page=&limit= — 응모자 명단
dmRouter.get('/:id/responses', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!(await assertDmOwner(req.params.id, companyId))) return res.status(404).json({ error: 'DM 미발견' });
    const { page, limit } = parsePageParams(req.query.page, req.query.limit, { defaultLimit: 50, maxLimit: QUERY_LIMIT_NO_CAP });   // ★ C105 H4(R59)
    return res.json(await getResponses(companyId, req.params.id, page, limit));
  } catch (err: any) {
    return handleInteractionError(res, err);
  }
});

// GET /api/dm/:id/winners — 당첨자 명단
dmRouter.get('/:id/winners', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!(await assertDmOwner(req.params.id, companyId))) return res.status(404).json({ error: 'DM 미발견' });
    return res.json(await getWinners(companyId, req.params.id));
  } catch (err: any) {
    return handleInteractionError(res, err);
  }
});

// GET /api/dm/:id/event-stats — 응모·당첨·열람 집계 (옛 열람 통계 /:id/stats 는 1025 R15 삭제)
dmRouter.get('/:id/event-stats', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!(await assertDmOwner(req.params.id, companyId))) return res.status(404).json({ error: 'DM 미발견' });
    return res.json(await getResponseStats(companyId, req.params.id));
  } catch (err: any) {
    return handleInteractionError(res, err);
  }
});

// GET /api/dm/:id/responses/export — 응모자 xlsx 다운로드 (전체, 페이지 루프 — 무 silent 절단)
dmRouter.get('/:id/responses/export', requireDmAccess, async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!(await assertDmOwner(req.params.id, companyId))) return res.status(404).json({ error: 'DM 미발견' });
    const out: any[] = [];
    let page = 1;
    for (;;) {
      const chunk = await getResponses(companyId, req.params.id, page, 500);
      out.push(...chunk.rows);
      if (out.length >= chunk.total || chunk.rows.length === 0) break;
      page++;
    }
    const winners = await getWinners(companyId, req.params.id);
    const rows = buildResponseExportRows(out, winners);
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '응모자');
    const buffer: Buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="dm-responses-${req.params.id}.xlsx"`);
    return res.send(buffer);
  } catch (err: any) {
    return handleInteractionError(res, err);
  }
});

// POST /api/dm/:id/winners/import — 엑셀 사전 지정 당첨자 업로드
// ★ 1206 §26-4 0-2 이름 붙인 처리 함수(Team 다리 kind dm_winners 가 같은 함수) · 파싱 오류 목록을 같이 넘긴다(즉석 지정 갈래만 읽음)
async function dmWinnersImport(req: any, res: any) {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    if (!(await assertDmOwner(req.params.id, companyId))) return res.status(404).json({ error: 'DM 미발견' });
    if (!req.file) return res.status(400).json({ error: '엑셀 파일이 필요합니다.' });
    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const json = XLSX.utils.sheet_to_json(sheet) as any[];
    const { winners, errors } = parseWinnerRows(json);
    const sectionId = (req.body?.section_id as string) || null;
    const { inserted, linked, skipped } = await importPresetWinners(companyId, req.params.id, sectionId, winners, errors);
    return res.json({ success: true, inserted, linked, parse_errors: errors, ...(skipped !== undefined ? { skipped } : {}) });
  } catch (err: any) {
    return handleInteractionError(res, err);
  }
}
/** ★ 1206 §26-4 0-2 명단 올리기 줄(접근 → 파일 받기 → 처리 함수) — 화면 라우트와 Team 다리 kind dm_winners 가 같은 줄을 지난다 */
export const dmWinnersChain = [requireDmAccess, uploadGuard(dmXlsxUpload.single('file'), DM_XLSX_LIMITS), dmHandlers.winnersImport = dmWinnersImport] as const;
dmRouter.post('/:id/winners/import', ...dmWinnersChain);   // ★ 2026-10-26 S6

// ── ★ 1206 §26-4 템플릿 갤러리 · 마법사 · 머리 · 꼬리(처리 = utils/dm/dm-template-build · 등록부 · dm-brand-frame · 라우트 인라인 0) ──
const templateFail = (res: any, err: any, what: string) => {
  if (respondUserError(res, err)) return;
  if (err instanceof InsufficientCreditError) return res.status(402).json({ success: false, error: err.message, code: 'INSUFFICIENT_CREDIT' });
  if (handleDbMigrationError(err, res, 'dm_pages')) return;
  console.error(`[DM 템플릿] ${what} 오류:`, err?.message);
  return res.status(500).json({ success: false, error: `${what}을 하지 못했어요. 잠시 후 다시 시도해 주세요.` });
};

// POST /api/dm/tpl-render — 템플릿 블록 서버 렌더(편집 캔버스 · 갤러리 미리보기) + 그 블록 칸 표
dmRouter.post('/tpl-render', dmHandlers.tplRender = async (req: any, res: any) => {
  return res.json({ success: true, ...tplRenderOf(req.body) });
});

// GET /api/dm/templates — 등록부 + 회사 업종 + 진행 중 이벤트(이벤트 섹션이 있는 발행 DM)
dmRouter.get('/templates', dmHandlers.templates = async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    // ★ 1206 §26-5 갤러리 한 판 = CT(메일 갤러리 · Team 다리 문이 같은 함수)
    return res.json({ success: true, ...(await templateGalleryOf(requestBrandScope(req, companyId), 'dm', gallerySetOf(req.query?.set))) });
  } catch (err: any) {
    return templateFail(res, err, '템플릿 목록 불러오기');
  }
});

// GET /api/dm/templates/preview?key=&age= — 갤러리 카드 · 휴대폰 틀 미리보기(만들기와 같은 섹션 조립 + 공개 뷰어 렌더 · 견본 칸 · 차감 0)
dmRouter.get('/templates/preview', dmHandlers.templatePreview = async (req: any, res: any) => {
  const tpl = templateOf(req.query?.key);
  if (!tpl) return res.status(400).json({ success: false, error: '템플릿을 다시 골라 주세요.', code: 'TEMPLATE_UNKNOWN' });
  try {
    return res.json({ success: true, html: templatePreviewHtml(tpl, req.query?.age === 'senior' ? 'senior' : 'base') });
  } catch (err: any) {
    return templateFail(res, err, '미리보기');
  }
});

// POST /api/dm/templates/quote — 재료 판정(만들기와 같은 함수) + 견적 · 차감 0
dmRouter.post('/templates/quote', dmHandlers.templateQuote = async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const tpl = templateOf(req.body?.key);
    if (!tpl) return res.status(400).json({ success: false, error: '템플릿을 다시 골라 주세요.', code: 'TEMPLATE_UNKNOWN' });
    const m = await templateMaterialsOf(companyId, tpl, req.body?.input, quoteStageOf(req.body?.stage));
    return res.json({ success: true, quote: templateQuoteOf(tpl, 'dm', m), product: m.product ? { name: m.product.name, photo_url: m.product.photoUrl } : null, products: m.products?.length || 0 });
  } catch (err: any) {
    return templateFail(res, err, '견적');
  }
});

// POST /api/dm/templates/build — 만들기(재료 판정 → buildTemplateDm · 견적대로 차감 · 같은 attempt_token = 한 번 차감)
dmRouter.post('/templates/build', singleFlight('dm-template', dmHandlers.templateBuild = async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const tpl = templateOf(req.body?.key);
    if (!tpl) return res.status(400).json({ success: false, error: '템플릿을 다시 골라 주세요.', code: 'TEMPLATE_UNKNOWN' });
    // ★ 1230 C220 재료 판정 → 견적(고른 재료에 따라 만들 그림 수가 다르다) → 화면이 본 값과 견줌
    const materials = await templateMaterialsOf(companyId, tpl, req.body?.input);
    const quote = templateQuoteOf(tpl, 'dm', materials);
    if (typeof req.body?.expected_cost === 'number' && quote.total > req.body.expected_cost) {
      return res.status(402).json({ success: false, error: '비용이 바뀌었어요. 견적을 다시 확인해 주세요.', code: 'QUOTE_CHANGED', quote });
    }
    const token = isValidAttemptToken(req.body?.attempt_token) ? String(req.body.attempt_token) : undefined;
    const r = await buildTemplateDm({ companyId, userId: req.user?.userId, tpl, materials, age: req.body?.age === 'senior' ? 'senior' : req.body?.age === 'base' ? 'base' : undefined, idempotencyToken: token });
    return res.json({ success: true, dm: { id: r.dm.id, title: r.dm.title }, charged: r.charged, poster_fallback: r.posterFallback, copy_flags: r.copyFlags, preset_section_id: r.presetSectionId, images: r.images, charged_total: r.chargedTotal });
  } catch (err: any) {
    return templateFail(res, err, 'DM 만들기');
  }
}));

// POST /api/dm/templates/capture — 주소를 못 읽을 때 캡처 읽기(A-1-1 · 누를 때만 그 함수 단가로 차감) · 캡처 = 먼저 /upload-image 로 올린 이 회사 사진
dmRouter.post('/templates/capture', singleFlight('dm-template-capture', dmHandlers.templateCapture = async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const r = await readTemplateCapture(companyId, req.user?.userId, req.body?.image_url);
    return res.json({ success: true, ...r });
  } catch (err: any) {
    return templateFail(res, err, '캡처 읽기');
  }
}));

// GET · PUT /api/dm/brand-frame — 머리 · 꼬리 회사 정보(J · 저장 = 빈 칸 채우기만)
//   ★ 2026-12-16 C190 옛 주소 = 회사 값 · 저장 409 · 새 주소 /v2 = 범위(요청 계정 · Team 다리 = 처리 함수를 바로 부르고 범위 = Team 이 넘기는 사용자)
dmRouter.get('/brand-frame', async (req: any, res: any) => {
  try {
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const { frame, missing } = await brandFrameOf({ companyId, userId: null });
    return res.json({ success: true, frame, missing, fields: FRAME_FIELDS, is_admin: requestBrandActor(req).isAdmin });
  } catch (err: any) {
    return templateFail(res, err, '회사 정보 불러오기');
  }
});
dmRouter.put('/brand-frame', async (_req: any, res: any) => templateFail(res, brandFormReload(), '회사 정보 저장'));
dmRouter.get('/brand-frame/v2', dmHandlers.brandFrameGet = async (req: any, res: any) => {
  try {
    if (!req.user?.companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const scope = requestBrandScope(req);
    const [{ frame, missing }, view] = await Promise.all([brandFrameOf(scope), brandViewOf(scope, requestBrandActor(req))]);
    // is_admin = 이 범위에서 관리자 칸을 넣을 수 있는가(마법사 = is_admin · 칸 admin 으로 잠금 · 계정 사업자 · 일반 사용자 = 잠김)
    return res.json({ success: true, frame, missing, fields: FRAME_FIELDS, is_admin: view.editable.includes('business_number'), legal_source: view.legal_source });
  } catch (err: any) {
    return templateFail(res, err, '회사 정보 불러오기');
  }
});
dmRouter.put('/brand-frame/v2', dmHandlers.brandFramePut = async (req: any, res: any) => {
  try {
    if (!req.user?.companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });
    const r = await saveBrandFrame(requestBrandScope(req), requestBrandActor(req), req.body);
    return res.json({ success: true, ...r });
  } catch (err: any) {
    return templateFail(res, err, '회사 정보 저장');
  }
});
