/**
 * ★ 2026-08-24 AI 영업 아웃리치 — 제작 단계 헬퍼 (이미지·재료·DM·브랜드 이메일·제안 메일 조립)
 * 설계 = docs/2026-07-31-ai-sales-outreach-design.md §15-5·§15-6 · ★2026-09-05 개정 = docs/2026-09-05-ai-sales-outreach-refinement-design.md
 * 상태 전이는 sales-outreach-jobs가 소유하고 이 파일은 산출물 하나를 만드는 작업 함수만 둔다(성공 반환 또는 throw — 판정·기록은 호출부).
 *
 * 규율:
 * - 회사 컨텍스트 = OUTREACH_COMPANY_ID/OUTREACH_USER_ID(ENV 고정). 미설정 = 정직 거절(자동 폴백 금지).
 * - DM 발행 = CT 직접 호출(라우트 미경유 = 미차감 · dm.ts:765 주석 확정). 발행 전 회사 자기 확인(H14).
 * - 이미지 fetch도 SSRF 가드(https 강제·DNS 사설 차단·redirect 거부·image/*·10MB) — routes/image-studio.ts
 *   /ingest-product의 가드 규약과 동일(공용 라우트는 고객 축이라 손대지 않고 이 축 CT로 둔다 · 통합 = 별도 과제).
 * - vision 인물 판정 = 보조 신호. 'person' 확정만 제외(Harold 보강 ①), 판정 불능은 사람 선택을 존중.
 * - 메일 본문 = 전달용 완성본 한 벌. 내부 URL·토큰을 이 파일 함수의 인자로 받지 않는다(H2 — 손에 없으면 샐 수 없다).
 * - ★0905 샘플 학습 층: DM·브랜드 이메일 섹션은 직원 실물 예시(few-shot · sales-outreach-exemplars)로 직접 생성한다.
 *   재료(상품·이미지·딥링크·법정 표기)는 코드가 채우고, 면허 밖 혜택 수치는 sanitizeDmCopyBenefits가 기계로 걷어낸다(불변 22).
 * - ★0905 조립 함수 분할(A-2): 순수 조립(buildProposalEmailSections · 한글 리터럴 0 · 문구는 style.emailCopy) ↔ AI 호출(generateSubjectIntro)
 *   ↔ 진입점(assembleProposalEmail = 조립 + 렌더 + 평문 + placeholder 합산).
 */
import { UserFacingError } from './http-error';
import { isPrivateIp } from './outbound-guard';
import { extractJsonFromAiText, aiStr } from './ai-json';   // ★ 2026-09-30 WP4 AI 응답 JSON 파싱 = CT(문자열 안 제어문자 복구) · ★ 2026-10-26 S8 칸 = aiStr
import * as fs from 'fs';
import * as net from 'net';
import * as dns from 'dns';
import * as https from 'https';
import * as path from 'path';
import { AsyncLocalStorage } from 'async_hooks';
import helmet from 'helmet';
import { callAIWithFallback } from '../services/ai';
import { BENEFIT_PLACEHOLDER, claimsInventedEfficacy, dropInventedEfficacy, pairClaimsInventedEfficacy, guardReadingSequence, EFFICACY_PLACEHOLDER, EFFICACY_PROMPT_RULES } from './copy-benefit-detector';
import { stripUnlicensedQuoteBenefits } from './sales-outreach-copy-guard';
import { getActiveStyleGuide, type OutreachStyleGuide } from './sales-outreach-style';
import {
  isStudioReady, writeTempBuffer, allocTempPath, writeTempMeta, findTempFile, moveTempToPermanent,
  removeBackground, composeImage, generatePoster, buildPosterPrompt, resolvePreset,
  companyTempUsageBytes, STUDIO_TEMP_CAP_BYTES, StudioError,
} from './image-studio';
import sharp from 'sharp';
import { STUDIO_TEMPLATES, getTemplate, type StudioTemplate, type TemplateCategory } from './image-studio-templates';
import { SUB_BY_ID } from './image-studio-template-subs';
import { publicImagePath } from './sales-outreach-purge';
import { extractJson, DM_EDITABLE_TEXT_KEYS, DM_READING_ORDERS } from './dm/dm-ai';
import { createDm, updateDm } from './dm/dm-builder';
import { publishDmWithPrizes } from './dm/dm-publish-core';
import { renderEmailSections, EMAIL_FOOTER_SLOT, esc as escHtml } from './email/email-section-renderer';
// ★ 2026-09-23 광고성 이메일 법정 footer 단일 출처(전송자 명칭 · 연락처 · 수신거부 링크 · 이스케이프 소유) — 담당자 직접 발송 조립에 재사용
import { buildEmailAdFooter } from './email-channel';
import { getDefaultProps, createSection, type Section, type SectionType } from './dm/dm-section-registry';
import { firstBenefitPhrase } from './event-brief';
import { AI_AUTO_BUILD_FEATURES } from './ai-auto-build-materials';
import { industryLabel, isIndustryCode, INDUSTRY_CODES, type IndustryCode } from './industry-codes';
import { kstMonth } from './automarketing-segment';   // ★ 2026-10-01 템플릿 자동 선택 = 한국 시간 달(순수 · import 0 파일)
import type { EventCandidate } from './sales-outreach-jobs';
// ★ 2026-09-03 참조 골격(설계서 §6-3) — 아웃리치 파일이 읽고 감산해 구성 힌트로 넘긴다(공용 CT는 아웃리치 사정을 모른다 · 불변 20)
import { getStructureSkeleton, listOutreachRecipeTemplates } from './best-copy-assets';
import { pickVariant, resolveStructure, seedDateKey, type Avail } from './dm/dm-structure-resolve';
import { OUTREACH_SEED_SKELETON_ID, outreachSeedSkeleton } from './sales-outreach-skeleton-seed';
import { pruneEmptyDmSections, rebuildDmPages } from './dm/dm-section-prune';
// ★ 2026-09-05(3) 브레인스토밍 수렴안 — 룩 배정(C1)·검수 축(C4) 순수 CT. 룩은 섹션 최상위에 코드가 입히고, 사람 편집(재료 선택·섹션 숨김)은 override 데이터로 재적용한다.
import { applyOutreachLook, buildOutreachBrandKit, outreachArtDirection, lookStatsOf, accessiblePrimaryOf, heroEligible, LANDSCAPE_RATIO, OUTREACH_DM_LAYOUT_MODE, OUTREACH_NEUTRAL_PRIMARY, type LookImageDims, type OutreachLookStats } from './sales-outreach-look';
/** ★ 0905(5) 헤더 로고 실물 게이트 — 폭 60 이상 · 비율 0.5~8(정사각 아이콘 ~ 가로 워드마크) · 300KB 이하 · 흰 로고 제외 */
const LOGO_MAX_BYTES = 300_000;
import { splitSectionsIntoPages } from './dm/dm-page-split';
// ★ 2026-10-18 템플릿 이식(스위치 OUTREACH_LINE_TEMPLATES · 설계서 docs/2026-10-18-outreach-line-template-design.md)
import {
  outreachLineTemplatesEnabled, outreachLineMaterials, outreachSignalOf, pickOutreachLineTemplate, composeOutreachTemplate, outreachBestOf,
  OUTREACH_PICK_TIMEOUT_MS, type OutreachLineInput, type OutreachLineTemplateRecord, type OutreachBest,
} from './line-template-outreach';
import { outreachToneIndustries, outreachToneOf } from './line-template-outreach-bank';
import { applyOutreachMediaSelection, applySectionOverrides, type OutreachMediaSelection, type SectionOverride } from './sales-outreach-review';
import { kstDateTag } from './ai-credit-calc';
import {
  pickOutreachExemplarsDetail, OUTREACH_GENERATION_RULES,
  OUTREACH_EMAIL_SECTION_CONTRACT, OUTREACH_DM_TYPES, OUTREACH_EMAIL_TYPES,
  // ★ v3 입구별 DM 계약·허용 타입(함수 · 아웃리치 = gallery 0 · 고객 = 현행)
  dmSectionContract, dmAllowedTypes,
} from './sales-outreach-exemplars';
import {
  collectProductsFromLinks, fetchProductPageGuarded, measureAndStoreImage, pickStoredImagesDetail, productKey, readImageSize, pngLooksWhite, pngHasAlpha, parseProductPage,
  OUTREACH_GALLERY_MIN_WIDTH, OUTREACH_PRODUCT_MIN_WIDTH, OUTREACH_CTA_KEYWORDS, OUTREACH_GALLERY_DEADLINE_MS,
  accentTone, toneDistance,
  type OutreachProduct, type StoredImage, type ColorTone,
} from './sales-outreach-media';
// ★ 2026-09-06 S3 — 스튜디오 문구 게이트(hasBenefitPattern) · 합성 타이포 타입 · DM 캡처(렌더 워커)
import { hasBenefitPattern, type ComposeTypography } from './image-studio';
import { renderPageGuarded } from './sales-outreach-render';
// ★ 2026-09-23 이미지 제작 대기열(불변 51)
import { createSlotQueue } from './outreach-slot-queue';
// ★ 2026-09-06 S5 조립 엔진(결정 구간 공용) — 엔진은 이 파일을 모른다(deps 주입 · 순환 0)
import { assembleDmCampaign, type EngineDeps, type EngineGenInput, type EngineMaterials, type EngineChannel, type EngineEntry, type EngineEventCard, type EngineFeaturesResult } from './campaign-engine';
// ★ 2026-09-09 기획전 슬라이스 조립 모드(재료 판정·자격·구성 CT · AI 0)
import {
  sliceModeCard, composeSliceSections, composeOutreachStandard, sliceCtaLabel, selectSliceImages, selectEventSlices, parseImageKinds, normalizeUrlKey,
  OUTREACH_SLICE_MAX, OUTREACH_SLICE_MIN_WIDTH, OUTREACH_SLICE_PROMO_MAX, OUTREACH_SLICE_PRODUCTS_MAX, OUTREACH_STD_PRODUCTS_MAX, OUTREACH_STD_EVENT_SLICES_MAX,
  type EventSliceMaterial, type SliceProduct, type ImageKindJudge, type HeroBanner, type StandardHero, type StandardEvent,
} from './sales-outreach-slices';

/** ★ v4-3 판정에 보낼 이미지 상한(한 호출) · 장당 크기 상한 */
export const OUTREACH_IMAGE_KIND_MAX = 17;
export const OUTREACH_IMAGE_KIND_MAX_BYTES = 1_200_000;

/**
 * ★ v4-3 이미지 종류 판정(모델 1회 · 분류만 · 문안 0) — 슬라이스·홈 배너 사본을 한 호출에 보내 {광고 배너 · 상품 사진 · 문서 · 분위기 사진 · 그 외, 글자 유무}를 받는다.
 * 고르기는 코드(`selectSliceImages`). 실패·형식 불명 = null(선별 없이 폴백 · 산출물은 나온다).
 */
/** ★ 2026-09-09(5) 판정용 축소본 — 긴 변 640px JPEG. 원본이 크면(톤28 홈 배너 1.0~1.8MB) 상한에 걸려 판정 자체가 0건이 되던 것을 막는다. 축소 실패 = 원본이 상한 안이면 원본, 아니면 제외. */
export const OUTREACH_IMAGE_KIND_EDGE = 640;
async function shrinkForJudge(x: { url: string; buffer: Buffer; mime: string }): Promise<{ url: string; buffer: Buffer; mime: string } | null> {
  try {
    const out = await sharp(x.buffer, { failOn: 'none' }).rotate().resize({ width: OUTREACH_IMAGE_KIND_EDGE, height: OUTREACH_IMAGE_KIND_EDGE, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
    if (out.length > 0 && out.length <= OUTREACH_IMAGE_KIND_MAX_BYTES) return { url: x.url, buffer: out, mime: 'image/jpeg' };
  } catch { /* 축소 실패 → 아래 원본 판정 */ }
  return x.buffer.length <= OUTREACH_IMAGE_KIND_MAX_BYTES ? x : null;
}

export async function classifyOutreachImages(items: ReadonlyArray<{ url: string; buffer: Buffer; mime: string }>): Promise<Record<string, ImageKindJudge> | null> {
  const raw0 = items.filter((x) => x && x.url && x.buffer && x.buffer.length > 0).slice(0, OUTREACH_IMAGE_KIND_MAX);
  const list = (await Promise.all(raw0.map(shrinkForJudge))).filter((x): x is { url: string; buffer: Buffer; mime: string } => !!x);
  if (!list.length) { if (raw0.length) console.log('[sales-outreach] 이미지 종류 판정 대상 0(축소 실패 · 상한 초과):', raw0.length); return null; }
  try {
    const raw = await callOutreachAi({
      system: [
        '너는 쇼핑몰 이미지 분류기다. 이미지가 주어진 순서대로 각 장을 다섯 종류 중 하나로만 분류한다.',
        '- banner: 글자·그래픽이 얹힌 광고·기획전·캠페인 배너(디자이너가 만든 홍보물)',
        '- product: 상품 자체가 주인공인 사진(패키지·제품 컷)',
        '- document: 인증서·성분표·표·서류·글 캡처처럼 읽으라고 만든 이미지',
        '- photo: 풍경·농장·인물·공간 같은 분위기 사진(글자 거의 없음)',
        '- other: 위에 없음',
        'text 는 사람이 읽을 만한 글자가 이미지 안에 있으면 true.',
        '출력은 JSON 하나만: {"items":[{"i":0,"kind":"banner","text":true}, ...]} · i 는 0부터 순서 · 설명 금지.',
      ].join('\n'),
      userMessage: `이미지 ${list.length}장을 순서대로 판정해라.`,
      maxTokens: 60 + list.length * 30,
      temperature: 0,
      source: 'sales-outreach-image-kind',
      images: list.map((x) => ({ media_type: x.mime, data: x.buffer.toString('base64') })),
    });
    const judged = parseImageKinds(raw, list.length);
    if (!judged) { console.log('[sales-outreach] 이미지 종류 판정 응답 해석 실패(선별 없이 진행):', String(raw || '').replace(/\s+/g, ' ').slice(0, 160)); return null; }
    const out: Record<string, ImageKindJudge> = {};
    list.forEach((x, i) => { out[x.url] = judged[i]; });
    return out;
  } catch (err: any) {
    console.log('[sales-outreach] 이미지 종류 판정 불가(선별 없이 진행):', err?.message);
    return null;
  }
}

/** ★ v4-2 슬라이스 모드 상품 카드 재료 — 사람이 고른 재료(mediaSelection 적용 뒤) 상위 4 · 사본 URL·링크 있는 것만 */
function sliceProductsOf(products: readonly OutreachProduct[] | null | undefined): SliceProduct[] {
  return (products || []).filter((p) => p && p.image_url && p.link_url).slice(0, OUTREACH_SLICE_PRODUCTS_MAX)
    .map((p) => ({ name: p.name, image_url: p.image_url, link_url: p.link_url, price: p.price, discount_price: p.discount_price }));
}
// ★ 2026-09-05 실물 예시 원천 = DB(베스트 구성에서 올린 실물 · 5분 캐시) + seed. async에서 읽어 순수 프롬프트 빌더에 주입한다(pickOutreachStructure와 같은 형태).
import { loadOutreachExemplarSource } from './sales-outreach-examples';

export type ExemplarSource = Record<string, readonly string[]>;

// ===== ★ 2026-09-06 v3 관측(설계서 §7-9 · 불변 38) — 아웃리치 축 AI 호출을 스스로 센다(companyId 주입 0 · recordAiCall 직접 호출 0 · 토큰은 별건) =====

export interface OutreachAiCost { calls: number; bySource: Record<string, number>; ms: number }
const aiMeterStore = new AsyncLocalStorage<OutreachAiCost>();

/** 잡 실행 구간을 계수기와 함께 돈다(runProduction · runOutreachJob 이 감싼다). 구간 밖의 호출은 세지 않는다(계약: 잡에 속하지 않는 호출은 없다). */
export function withOutreachAiMeter<T>(meter: OutreachAiCost, fn: () => Promise<T>): Promise<T> {
  return aiMeterStore.run(meter, fn);
}
export function newOutreachAiCost(): OutreachAiCost { return { calls: 0, bySource: {}, ms: 0 }; }
/** 두 계수 합(순수) — stage_results.ai_cost 누적 */
export function addOutreachAiCost(a: Partial<OutreachAiCost> | null | undefined, b: OutreachAiCost): OutreachAiCost {
  const out: OutreachAiCost = { calls: (Number(a?.calls) || 0) + b.calls, bySource: { ...(a?.bySource && typeof a.bySource === 'object' ? a.bySource : {}) }, ms: (Number(a?.ms) || 0) + b.ms };
  for (const [k, v] of Object.entries(b.bySource)) out.bySource[k] = (Number(out.bySource[k]) || 0) + v;
  return out;
}
/** 아웃리치 축의 유일한 AI 진입점 — 공용 호출기 그대로(반환 문자열 · 옵션 무변경) + 호출 수·source·소요를 현재 잡 계수기에 더한다. */
export async function callOutreachAi(params: Parameters<typeof callAIWithFallback>[0]): Promise<string> {
  const meter = aiMeterStore.getStore();
  const t0 = Date.now();
  try {
    return await callAIWithFallback(params);
  } finally {
    if (meter) {
      meter.calls++;
      const src = String(params.source || 'unknown');
      meter.bySource[src] = (meter.bySource[src] || 0) + 1;
      meter.ms += Date.now() - t0;
    }
  }
}

// ===== 회사 컨텍스트 (ENV 고정 — §15-6) =====

export function getOutreachContext(): { companyId: string; userId: string } | null {
  const companyId = (process.env.OUTREACH_COMPANY_ID || '').trim();
  const userId = (process.env.OUTREACH_USER_ID || '').trim();
  return companyId && userId ? { companyId, userId } : null;
}

export const PUBLIC_BASE = (process.env.PUBLIC_BASE_URL || 'https://hanjul.ai').replace(/\/+$/, '');

/**
 * ★ 2026-09-09 공개 샘플 페이지 CSP — helmet 기본 directive 는 그대로 두고 img-src 에만 PUBLIC_BASE 를 더한다.
 *   경위: 페이지 HTML 은 호스트 무관인데 이미지는 PUBLIC_BASE 절대 주소라, PUBLIC_BASE 와 다른 호스트
 *   (sys.hanjullo.com 관리자 미리보기)에서 열면 helmet 기본 `img-src 'self'` 가 이미지 9장을 전부 차단했다(아이소이 실측 · curl 은 200).
 *   helmet 앞 마운트(DM 뷰어 방식)를 쓰지 않는 이유: 크롤한 외부 문구를 담는 페이지라 script-src 'self' 방어를 남긴다.
 *   라우터 범위(router.use)에만 붙여 다른 라우트 영향 0. 계약 테스트 = __tests__/outreach-public-csp.test.ts
 */
export function outreachPublicPageCsp() {
  return helmet.contentSecurityPolicy({
    directives: { 'img-src': ["'self'", 'data:', PUBLIC_BASE] },
  });
}

/** 공개 샘플 페이지 수명(일) — 기산점은 메일 발송 성공 시각(H15). 상수 1곳 소유. */
export const OUTREACH_PREVIEW_DAYS = 30;

// ===== 이미지 수급 (SSRF 가드 fetch — H8) =====

// 사설 · 예약 IP 판정 = utils/outbound-guard.ts isPrivateIp 한 곳(★ 2026-10-27 자사몰 대비 K8 · 옛 사본 삭제 · 범위는 두 사본의 합집합)

/** 가드 이미지 다운로드 — 실패는 null(사유 로그만). 리다이렉트는 SSRF 우회 경로라 거부.
 *  검증한 DNS 주소를 **연결에 고정**한다(host=검증 IP · servername/Host=원 호스트) — 검사 때 공인 IP,
 *  연결 때 사설 IP를 돌려주는 DNS 재해석(rebinding) 차단(Codex 2R high · dm-brand-extractor requestPinned와 같은 규약).
 *  타이머·누적 상한은 본문 소비가 끝날 때까지 유지한다(Codex 1R high).
 *  ★ 2026-09-05 referer 옵션: 핫링크를 막는 CDN에 사이트 주소를 Referer로 준다(프로토 실측 · 재료 이미지 수집 경로). */
export async function fetchImageGuarded(rawUrl: string, opts?: { referer?: string }): Promise<{ buffer: Buffer; mime: string; ext: string } | null> {
  let parsed: URL;
  try { parsed = new URL(rawUrl); } catch { return null; }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  let pinnedIp: string;
  try {
    const addrs = net.isIP(host) ? [host] : (await dns.promises.lookup(host, { all: true })).map((a) => a.address);
    if (addrs.length === 0 || addrs.some((ip) => isPrivateIp(ip))) return null;
    pinnedIp = addrs[0];
  } catch (err: any) {
    console.log('[sales-outreach] 이미지 호스트 해석 실패:', err?.message);
    return null;
  }

  const MAX_BYTES = 10 * 1024 * 1024;
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: { buffer: Buffer; mime: string; ext: string } | null) => {
      if (!settled) { settled = true; clearTimeout(wall); resolve(v); }
    };
    const req = https.request({
      host: pinnedIp,               // 연결은 검증된 IP로 고정
      servername: host,             // TLS SNI = 원 호스트(인증서 검증 유지)
      port: parsed.port ? Number(parsed.port) : 443,
      path: parsed.pathname + parsed.search,
      method: 'GET',
      headers: {
        Host: host,
        'User-Agent': 'Mozilla/5.0 (compatible; HanjulBot/1.0)',
        // ★ 2026-09-29 한줄로 V2 차수 5(B-0929-2 범위 밖 ①) — AVIF 는 청하지 않는다. 받으면 아래 확장자 판정이 '.jpeg' 로 붙이고
        //   (서빙 최적화가 JPEG 로 다시 만들어 화면은 보이지만) 메일 입구는 파일 머리로 한 번 더 바꿔야 한다. 우리 파이프라인이 다루는 형식만 청한다.
        Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
        ...(opts?.referer ? { Referer: opts.referer } : {}),
      },
      timeout: 10_000,              // 소켓 유휴 타임아웃
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 || status < 200) { res.resume(); req.destroy(); done(null); return; } // 리다이렉트 포함 거부
      const ctype = String(res.headers['content-type'] || '').toLowerCase();
      if (!ctype.startsWith('image/')) { res.resume(); req.destroy(); done(null); return; }
      const clen = Number(res.headers['content-length'] || 0);
      if (clen && clen > MAX_BYTES) { res.resume(); req.destroy(); done(null); return; }
      const chunks: Buffer[] = [];
      let total = 0;
      res.on('data', (c: Buffer) => {
        total += c.length;
        if (total > MAX_BYTES) { req.destroy(); done(null); return; } // 누적 상한 — 초과 즉시 끊는다
        chunks.push(c);
      });
      res.on('end', () => {
        const mime = ctype.split(';')[0].trim();
        const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'jpeg';
        done({ buffer: Buffer.concat(chunks), mime, ext });
      });
      res.on('error', () => done(null));
    });
    // 벽시계 마감 — 유휴 타임아웃만으로는 느리게 흐르는 응답을 못 끊는다
    const wall = setTimeout(() => { req.destroy(); done(null); }, 20_000);
    req.on('timeout', () => { req.destroy(); done(null); });
    req.on('error', (err) => { console.log('[sales-outreach] 이미지 다운로드 실패:', err?.message); done(null); });
    req.end();
  });
}

// ===== vision 인물 판정 (보조 신호 — 4값 · H6) =====

export type PersonJudge = 'person' | 'none' | 'undetermined' | 'unavailable';

async function judgePersonInImage(base64: string, mime: string): Promise<PersonJudge> {
  try {
    const raw = await callOutreachAi({
      system: '이미지에 실존 인물(사람의 얼굴이나 신체)이 보이는지만 판정한다. 마네킹·일러스트·조각상은 인물이 아니다. 답은 person, none, undetermined 세 단어 중 정확히 하나만 출력한다.',
      userMessage: '판정해라.',
      maxTokens: 10,
      temperature: 0,
      source: 'sales-outreach-person-check',
      images: [{ media_type: mime, data: base64 }],
    });
    const t = raw.trim().toLowerCase();
    if (t.includes('person')) return 'person';
    if (t.includes('none')) return 'none';
    return 'undetermined';
  } catch (err: any) {
    console.log('[sales-outreach] 인물 판정 불가(장애):', err?.message);
    return 'unavailable'; // 장애는 "판정 못함"과 다른 값 — 사람 선택을 존중하고 배지만
  }
}

// ===== 템플릿 선택 (★ A-4 업종 15종 매핑 · 결정적 — 같은 (jobId, seq) = 같은 결과) =====

/** 업종 → {제품(누끼 있음) 카테고리, 행사(누끼 없음) 카테고리}. 초안 표(설계서 A-4 · 시장 판단은 Harold). 이름은 TemplateCategory 유니온과 글자 단위 일치. */
export const INDUSTRY_TEMPLATE_MAP: Record<IndustryCode, { product: TemplateCategory[]; event: TemplateCategory[] }> = {
  fashion: { product: ['패션'], event: ['시즌·명절 행사'] },
  beauty:  { product: ['뷰티'], event: ['멤버십·고객감사'] },
  food:    { product: ['카페·음료', '신메뉴·팝', '외식·메뉴'], event: ['팝업·페스티벌'] },
  health:  { product: ['미니멀'], event: ['멤버십·고객감사'] },
  home:    { product: ['미니멀'], event: ['시즌·명절 행사'] },
  digital: { product: ['세일·이벤트'], event: ['오픈·기념일'] },
  baby:    { product: ['시즌'], event: ['데이·기념일'] },
  pet:     { product: ['세일·이벤트'], event: ['데이·기념일'] },
  edu:     { product: ['미니멀'], event: ['클래스·체험'] },
  travel:  { product: ['시즌'], event: ['시즌·명절 행사'] },
  sports:  { product: ['세일·이벤트'], event: ['팝업·페스티벌'] },
  culture: { product: ['미니멀'], event: ['클래스·체험'] },
  finance: { product: ['미니멀'], event: ['멤버십·고객감사'] },
  service: { product: ['세일·이벤트'], event: ['오픈·기념일'] },
  etc:     { product: ['세일·이벤트'], event: ['팝업·페스티벌'] },
};

/**
 * ★ 2026-10-16 이미지 스튜디오 「우리 업종 먼저」 — 위 표의 product 열을 고객사 업종 셋(뷰티·의류·요식)만 읽는다.
 * 그 밖 12코드 · 미설정 · 모르는 값 = null(추측 추천 0 · 리빙 추천 금지). 이 표를 고치면 스튜디오 순서도 같이 바뀐다(단일 출처).
 * 설계서 = docs/2026-10-16-image-studio-picker-channel-design.md §2-3
 */
const STUDIO_INDUSTRY_CODES: readonly IndustryCode[] = ['beauty', 'fashion', 'food'];
export function studioIndustryCategories(code: string | null | undefined): TemplateCategory[] | null {
  const c = String(code || '') as IndustryCode;
  return STUDIO_INDUSTRY_CODES.includes(c) ? [...INDUSTRY_TEMPLATE_MAP[c].product] : null;
}

/** 모듈 로드 시 1회 파생. 빈 풀 판정은 계약 테스트가 소유한다(import 시점 throw 금지 — app 부팅 체인). */
export const TEMPLATE_POOLS: Record<IndustryCode, { product: StudioTemplate[]; event: StudioTemplate[] }> = Object.fromEntries(
  INDUSTRY_CODES.map((code) => [code, {
    product: STUDIO_TEMPLATES.filter((t) => (t.kind ?? 'product') === 'product' && INDUSTRY_TEMPLATE_MAP[code].product.includes(t.category)),
    event: STUDIO_TEMPLATES.filter((t) => t.kind === 'event' && INDUSTRY_TEMPLATE_MAP[code].event.includes(t.category)),
  }]),
) as Record<IndustryCode, { product: StudioTemplate[]; event: StudioTemplate[] }>;

function hashSeed(seed: string): number {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * ★ 2026-10-01 계절·명절·기념일 템플릿이 어울리는 달(한국 시간 · 1~12) — AI 영업 자동 선택 전용(서수란 접수 · 금강제화 9월 말에
 * 「윈터 홀리데이」 눈 · 「추석 보름달」 송편이 나옴). 옛 pickTemplate 은 잡 번호 해시로만 골라 날짜를 보지 않았다.
 * 표는 여기(호출부)에 둔다 — 템플릿 목록(image-studio-templates.ts)은 이미지 스튜디오와 공용이라 이 접수로 고치지 않는다.
 * 이름 오탈자·새 계절 템플릿 누락은 계약 테스트가 잡는다(표의 id 는 실제 템플릿 · 달력 묶음 템플릿은 표 또는 OUTREACH_TEMPLATE_ANY_MONTH).
 */
export const OUTREACH_TEMPLATE_MONTHS: Readonly<Record<string, readonly number[]>> = {
  // 시즌·명절 행사
  'event-season-gift': [1, 2, 8, 9], 'event-season-summer': [6, 7, 8], 'event-season-winter': [12, 1, 2], 'event-season-autumn': [9, 10, 11],
  'event-season-picnic': [3, 4, 5], 'event-season-yearend': [12], 'event-season-blackweek': [11], 'event-season-wedding': [4, 5, 9, 10],
  'event-season-carechange': [3, 4, 9, 10], 'event-season-chuseok': [9, 10], 'event-season-sunrise': [12, 1], 'event-season-xmaseve': [12],
  'event-season-boknal': [7, 8], 'event-season-seollal': [1, 2], 'event-season-daeboreum': [2, 3], 'event-season-cherryfest': [3, 4],
  'event-season-monsoon': [6, 7], 'event-season-foliage': [10, 11], 'event-season-kimjang': [11, 12], 'event-season-longholiday': [5, 9, 10],
  'event-season-backtoschool': [2, 8], 'event-season-heatwave': [7, 8], 'event-season-firstcold': [10, 11],
  // ★ 2026-10-16 시즌·명절 행사 보강
  'event-season-giftguide': [11, 12], 'event-season-holiday-edition': [11, 12], 'event-season-winter-kids': [12, 1, 2], 'event-season-holiday-hours': [1, 2, 9, 10], 'event-season-yearend-thanks': [12], 'event-season-spring-preview': [2, 3], 'event-season-newyear-reset': [12, 1],
  // ★ 2026-10-31 시즌·명절 행사 보강(의류 · 뷰티 시즌 행사)
  'event-season-layering-week': [3, 4, 9, 10], 'event-season-outer-fair': [10, 11], 'event-season-vacation-look': [6, 7], 'event-season-party-look': [12],
  // 데이·기념일
  'event-day-valentine': [2], 'event-day-whiteday': [3], 'event-day-carnation': [5], 'event-day-children': [5], 'event-day-newsemester': [2, 3],
  'event-day-suneung': [11], 'event-day-halloween': [10], 'event-day-roseday': [5], 'event-day-pepero': [11], 'event-day-teacher': [5],
  'event-day-adult': [5], 'event-day-black': [4], 'event-day-advent': [12], 'event-day-samgyeop': [3], 'event-day-earth': [4], 'event-day-firstsnow': [11, 12],
  // ★ 2026-10-16 데이·기념일 보강
  'event-day-examticket': [11, 12], 'event-day-graduation': [1, 2], 'event-day-ipchun': [2],
  // 시즌(제품 누끼)
  'season-korean-holiday': [1, 2, 8, 9], 'season-yearend-festive': [12], 'season-spring-blossom': [3, 4], 'season-rainy-mood': [6, 7],
  'season-first-snow': [11, 12], 'season-golden-hour': [8, 9], 'season-fresh-green': [5, 6], 'season-summer-night': [6, 7, 8],
  'season-cozy-reading': [9, 10, 11], 'season-winter-healing': [12, 1, 2],
};

/** 달력 묶음 안이지만 특정 달에 묶이지 않는 템플릿(연중) — 계약 테스트가 「표 또는 이 목록」을 강제한다. */
export const OUTREACH_TEMPLATE_ANY_MONTH: readonly string[] = [
  'season-auto', 'event-season-beforeholiday', 'event-day-petday', 'event-day-payday', 'event-day-friendship', 'event-day-founding', 'event-day-weekend', 'event-day-monthend',
];

/**
 * ★ 2026-10-22 업종을 전제한 장면 = 그 업종 자동 선택에서 뺀다(한줄 CT 시연 · 업종 미지정 회사에서 앰플 · 파스타 접시가 택배 상자 위 · 커터칼).
 *   「신상 입고」 = 택배 상자 · 창고 장면 · 업종을 모르면(etc) 상자로 받는 물건이라는 근거가 없다. 이미지 스튜디오 직접 선택은 그대로.
 */
export const OUTREACH_TEMPLATE_SKIP_INDUSTRIES: Readonly<Record<string, readonly IndustryCode[]>> = {
  'sale-new-arrival': ['etc'],
  // ★ 2026-10-31 의류 · 뷰티 행사 보강 — 옷걸이 · 피팅 · 메이크업 장면은 공용 행사 카테고리를 함께 쓰는 다른 업종 자동 선택에서 뺀다.
  //   시즌 룩 4종은 옷 · 가방 자체를 그려서 의류(fashion)에서도 뺀다(영업 행사 배경은 상품 0 · 지어낸 옷이 그 회사 상품처럼 보인다 · Codex 1R)
  'event-pop-trunk-show': ['food', 'sports', 'etc'], 'event-pop-sample-room': ['food', 'sports', 'etc'], 'event-pop-beauty-bar': ['food', 'sports', 'etc'],
  'event-pop-makeover-booth': ['food', 'sports', 'etc'], 'event-pop-fitting-lounge': ['food', 'sports', 'etc'],
  'event-mem-vip-fitting': ['beauty', 'health', 'finance'], 'event-mem-styling-day': ['beauty', 'health', 'finance'], 'event-mem-early-rack': ['beauty', 'health', 'finance'],
  'event-season-layering-week': ['fashion', 'home', 'travel'], 'event-season-outer-fair': ['fashion', 'home', 'travel'],
  'event-season-vacation-look': ['fashion', 'home', 'travel'], 'event-season-party-look': ['fashion', 'home', 'travel'],
  'event-class-personal-color': ['edu', 'culture'], 'event-class-makeup-oneday': ['edu', 'culture'], 'event-class-styling-lesson': ['edu', 'culture'],
  'event-open-beauty-lounge': ['digital', 'service'],
};

/** 이 업종 자동 선택에 써도 되는 템플릿인가(표에 없으면 전 업종). */
export function templateFitsIndustry(templateId: string, code: IndustryCode): boolean {
  return !(OUTREACH_TEMPLATE_SKIP_INDUSTRIES[templateId] || []).includes(code);
}

/** 이 달에 써도 되는 템플릿인가(표에 없으면 연중). */
export function templateFitsMonth(templateId: string, month: number): boolean {
  const months = OUTREACH_TEMPLATE_MONTHS[templateId];
  return !months || months.includes(month);
}

export function pickTemplate(industry: string | null | undefined, seed: string, needProduct: boolean, now: Date = new Date()): StudioTemplate {
  const code: IndustryCode = isIndustryCode(industry) ? industry : 'etc';
  const wantKind = needProduct ? 'product' : 'event';
  // ★ 2026-10-01 이번 달(한국 시간)에 어울리는 것만 · ★ 2026-10-13 행사 장면 필터 — 둘 다 outreachTemplatePool 하나가 소유(비면 원래 풀)
  let pool = outreachTemplatePool(code, wantKind, now);
  if (pool.length === 0) pool = STUDIO_TEMPLATES.filter((t) => (t.kind ?? 'product') === wantKind);
  if (pool.length === 0) pool = STUDIO_TEMPLATES;
  return pool[hashSeed(seed) % pool.length];
}

/** 색감 맞춤 고르기 후보 수 — 가장 가까운 셋 중 seed 로 하나(같은 업체 포스터가 한 틀로 몰리지 않게) */
export const TONE_PICK_TOP = 3;

/**
 * ★1203 제안 페이지 포스터(제품 칸) = 제품 사진 색감에 가까운 대표색의 틀(Harold 「이미지 색감을 고려해서 비슷한 색감의 어울리는 템플릿에 붙였으면」).
 * 풀 = pickTemplate 과 같은 outreachTemplatePool(이번 달 · 업종 제외 규칙 그대로) · 색감을 못 읽었으면(null) pickTemplate 그대로.
 * 거리 = sales-outreach-media.ts toneDistance · 같은 거리는 id 순(결정적).
 */
export function pickTemplateByTone(industry: string | null | undefined, seed: string, tone: ColorTone | null, now: Date = new Date()): StudioTemplate {
  if (!tone) return pickTemplate(industry, seed, true, now);
  const code: IndustryCode = isIndustryCode(industry) ? industry : 'etc';
  const pool = outreachTemplatePool(code, 'product', now);
  if (pool.length === 0) return pickTemplate(industry, seed, true, now);
  const top = pool
    .map((t) => ({ t, d: toneDistance(tone, accentTone(t.accent)) }))
    .sort((a, b) => a.d - b.d || a.t.id.localeCompare(b.t.id))
    .slice(0, TONE_PICK_TOP);
  return top[hashSeed(seed) % top.length].t;
}

// ===== ★ 2026-10-09 템플릿 판단 선택(설계서 docs/2026-10-09-outreach-redesign-design.md R1·R2) =====

/** 잡에 저장하는 순위(stage_results.template_pick) — 같은 잡은 다시 부르지 않는다 */
export interface OutreachTemplatePick { product: string[]; event: string[]; reason: string; source: 'ai' | 'hash'; at: string }
export const OUTREACH_TEMPLATE_RANK = 3;

/** 판단 후보 = 업종 풀(제품·행사) 중 이번 달 맞는 것(순수). 하나도 안 맞으면 그 풀 그대로. */
export function templatePickCandidates(industry: string | null | undefined, now: Date = new Date()): { product: StudioTemplate[]; event: StudioTemplate[] } {
  const code: IndustryCode = isIndustryCode(industry) ? industry : 'etc';
  // ★ 2026-10-13 달 필터 + 행사 장면 필터 = outreachTemplatePool 하나
  return { product: outreachTemplatePool(code, 'product', now), event: outreachTemplatePool(code, 'event', now) };
}

/** 해시 순위(판단 실패·빈 쪽 채우기) — pickTemplate 과 같은 풀에서 seed 만 바꿔 서로 다른 3개(순수) */
export function hashTemplateRank(industry: string | null | undefined, jobId: string, kind: 'product' | 'event', now: Date = new Date()): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < OUTREACH_TEMPLATE_RANK && i < 12; i++) {
    const t = pickTemplate(industry, `${jobId}:rank:${i}`, kind === 'product', now);
    if (!out.includes(t.id)) out.push(t.id);
  }
  return out;
}

/** 모델 응답 → 순위(순수) · 후보 밖 id 는 버린다 · 한쪽이 비면 그 쪽은 빈 배열(호출부가 해시로 채운다) */
export function parseTemplatePick(raw: string, allowed: { product: readonly string[]; event: readonly string[] }): { product: string[]; event: string[]; reason: string } | null {
  const m = String(raw || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: any;
  try { j = extractJsonFromAiText(m[0]); } catch { return null; }
  if (!j || typeof j !== 'object') return null;
  const take = (v: unknown, ok: readonly string[]) => (Array.isArray(v) ? v : []).map((x) => aiStr(x).trim())
    .filter((id, i, arr) => ok.includes(id) && arr.indexOf(id) === i).slice(0, OUTREACH_TEMPLATE_RANK);
  const product = take(j.product, allowed.product);
  const event = take(j.event, allowed.event);
  if (!product.length && !event.length) return null;
  return { product, event, reason: aiStr(j.reason).replace(/\s+/g, ' ').trim().slice(0, 80) };
}

export interface TemplateJudgeInput {
  jobId: string;
  companyName: string;
  industry: string | null;
  /** 확정 행사 제목(면허와 무관하게 숫자는 가린다 · 모델이 혜택형으로 오인하지 않게) */
  eventTitles: readonly string[];
  productNames: readonly string[];
  /** 강조 포인트가 원문에서 찾은 구간(R9) · 없으면 null */
  focusQuote: string | null;
  now?: Date;
}

/** 판단 프롬프트(순수) — 테스트가 숫자 가림·후보 줄을 본다 */
export function buildTemplateJudgePrompt(input: TemplateJudgeInput, cands: { product: readonly StudioTemplate[]; event: readonly StudioTemplate[] }): { system: string; user: string } {
  const mask = (s: string) => String(s || '').replace(/[0-9０-９]+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 60);
  const line = (t: StudioTemplate) => `${t.id} | ${SUB_BY_ID[t.id] || t.category} | ${t.name} | ${t.useCase}`;
  const system = [
    '너는 마케팅 포스터 아트 디렉터다. 브랜드의 대표 상품과 지금 내세우는 행사에 가장 잘 맞는 포스터 템플릿을 고른다.',
    '제품 템플릿(PRODUCT)은 제품 사진을 얹는 장면이고, 행사 템플릿(EVENT)은 제품 없이 성립하는 장면이다.',
    '판단 기준: ① 상품군(스킨케어·메이크업·신발 등)과 템플릿 세부가 맞는가 ② 행사 성격(신제품·시즌·멤버십·세일)과 용도가 맞는가 ③ 브랜드 결(고급·밝음·자연)에 어울리는가.',
    '반드시 아래 목록의 id 만 쓴다. 출력은 JSON 하나만: {"product":["id","id","id"],"event":["id","id","id"],"reason":"30자 이내 한 줄"} · 앞이 1순위 · 설명 금지.',
  ].join('\n');
  const user = [
    `[브랜드] ${input.companyName} (업종: ${isIndustryCode(input.industry) ? industryLabel(input.industry) : '기타'})`,
    `[대표 상품] ${input.productNames.map(mask).filter(Boolean).slice(0, 6).join(' / ') || '없음'}`,
    `[지금 내세우는 행사] ${input.eventTitles.map(mask).filter(Boolean).slice(0, 3).join(' / ') || '없음'}`,
    ...(input.focusQuote ? [`[영업 담당이 짚은 강조점(홈페이지 원문)] ${mask(input.focusQuote)}`] : []),
    '',
    '[PRODUCT]',
    ...cands.product.map(line),
    '',
    '[EVENT]',
    ...cands.event.map(line),
  ].join('\n');
  return { system, user };
}

/**
 * 템플릿 판단(텍스트 1회 · 이미지 0) — 실패 = 해시 순위. 대기열(imageSlot) 밖에서 부른다.
 * 빈 쪽은 해시로 채운다(누끼 유무에 따라 어느 쪽이든 쓸 수 있게).
 */
export async function judgeOutreachTemplates(input: TemplateJudgeInput): Promise<OutreachTemplatePick> {
  const now = input.now || new Date();
  const cands = templatePickCandidates(input.industry, now);
  const at = now.toISOString();
  const hashProduct = () => hashTemplateRank(input.industry, input.jobId, 'product', now);
  const hashEvent = () => hashTemplateRank(input.industry, input.jobId, 'event', now);
  try {
    const p = buildTemplateJudgePrompt(input, cands);
    const raw = await callOutreachAi({ system: p.system, userMessage: p.user, maxTokens: 200, temperature: 0, source: 'sales-outreach-template-pick' });
    const parsed = parseTemplatePick(raw, { product: cands.product.map((t) => t.id), event: cands.event.map((t) => t.id) });
    if (parsed) {
      return { product: parsed.product.length ? parsed.product : hashProduct(), event: parsed.event.length ? parsed.event : hashEvent(), reason: parsed.reason, source: 'ai', at };
    }
    console.log('[sales-outreach] 템플릿 판단 응답 해석 실패(해시로):', input.jobId, String(raw || '').replace(/\s+/g, ' ').slice(0, 160));
  } catch (err: any) {
    console.log('[sales-outreach] 템플릿 판단 불가(해시로):', input.jobId, err?.message);
  }
  return { product: hashProduct(), event: hashEvent(), reason: '', source: 'hash', at };
}

/**
 * 순위에서 이번 판의 템플릿(순수) — 순위[regenSeq % 길이] · 순위가 없거나 id 가 사라졌으면 옛 해시
 * ★ 2026-10-13 저장된 순위(stage_results.template_pick)는 이미지를 다시 만들어도 지워지지 않으므로(jobs) 장면 필터를 여기서 한 번 더 건다(회의론자 f). 전부 걸러지면 해시.
 */
export function templateFromRank(rank: Pick<OutreachTemplatePick, 'product' | 'event'> | null | undefined, kind: 'product' | 'event', regenSeq: number, fallback: () => StudioTemplate): StudioTemplate {
  const list = (rank && Array.isArray(rank[kind]) ? rank[kind] : []).map((id) => getTemplate(String(id))).filter((t): t is StudioTemplate => !!t && (t.kind ?? 'product') === kind && outreachSceneAllowed(t));
  if (!list.length) return fallback();
  return list[Math.max(0, regenSeq) % list.length];
}

/**
 * ★ 2026-10-09 R9 강조 포인트 → 원문 구간(순수) — 사람이 적은 낱말은 문안이 아니라 검색어다. 크롤 원문에서 그 낱말이 든 한 토막(줄·문장 경계 · ≤40자)만 돌려준다.
 * 못 찾으면 null(쓰지 않는다). 돌려준 값은 원문의 부분 문자열이라 포스터 제목 게이트(quote.includes)를 그대로 통과·거절한다.
 */
export const OUTREACH_FOCUS_MAX = 40;
export function focusQuoteOf(hint: string | null | undefined, text: string | null | undefined): string | null {
  const h = String(hint || '').replace(/\s+/g, ' ').trim();
  const src = String(text || '');
  if (h.length < 2 || !src) return null;
  const at = src.toLowerCase().indexOf(h.toLowerCase());
  if (at < 0) return null;
  const isStop = (ch: string) => /[\n.!?·|]/.test(ch);
  let a = at; while (a > 0 && !isStop(src[a - 1]) && at - a < OUTREACH_FOCUS_MAX) a--;
  let b = at + h.length; while (b < src.length && !isStop(src[b]) && b - a < OUTREACH_FOCUS_MAX) b++;
  const seg = src.slice(a, b).replace(/\s+/g, ' ').trim();
  if (seg.length <= OUTREACH_FOCUS_MAX) return seg;
  // 너무 길면 낱말을 가운데 둔 40자(원문 부분 문자열 유지)
  const start = Math.max(a, Math.min(at - Math.floor((OUTREACH_FOCUS_MAX - h.length) / 2), b - OUTREACH_FOCUS_MAX));
  return src.slice(start, start + OUTREACH_FOCUS_MAX).trim();
}

/**
 * 템플릿 장면에서 소품·제품 자리 문장만 지운다(순수 · 덮어쓰는 지시 추가 0 · LESSONS_BACKEND 0809) — 서버가 제품을 얹고 배경엔 소품을 두지 않는다
 * ★ 2026-10-13 최소 품질(설계서 F) — "the product standing/centered" · "platform for the product" 3문장(templates 366·375·546)이 안 걸리던 것 보강.
 *   `products?` 가 같은 문장에 있을 때만 지운다(회의론자 d: 느슨한 낱말 추가는 "long-standing" 같은 주문장까지 지워 모델이 빈자리를 채운다).
 */
export function stripScaffoldProps(scaffold: string): string {
  const sentences = String(scaffold || '').split(/(?<=[.!?])\s+/);
  const kept = sentences.filter((s) => !/\bprops?\b|\bproducts?\s+(stands?|standing|sits?|rests?|is placed|placed|centered)\b|\b(platform|stage|ledge|surface|pedestal|podium)\s+for\s+the\s+products?\b/i.test(s));
  return (kept.length ? kept : sentences).join(' ').trim();
}

/**
 * ★ 2026-10-13 최소 품질(설계서 F) — 행사 장면 중 물건·숫자를 직접 그리는 장면은 아웃리치 후보에서 뺀다(순수).
 *   누끼·카드 없이 행사 템플릿으로 갈 때 모델이 상자·병·선물을 브랜드 것처럼 지어냈고(B-0909-3 ⑤), 달력·숫자 조형은 숫자 유출을 스스로 부른다.
 *   스튜디오 목록은 그대로(아웃리치 후보 풀만). 주재자 실측 = 행사 173 중 44 제외 · 풀이 비면 원래 풀.
 */
export const OUTREACH_EVENT_SCENE_EXCLUDE_RE = /\b(bottles?|jars?|box(es)?|gifts?|bags?|perfumes?|tubes?|containers?|packag(es?|ing)|parcels?|number(ed|s)?|numerals?|calendars?)\b/i;
export function outreachSceneAllowed(t: Pick<StudioTemplate, 'kind' | 'scaffold'>): boolean {
  return t.kind !== 'event' || !OUTREACH_EVENT_SCENE_EXCLUDE_RE.test(String(t.scaffold || ''));
}
/** 아웃리치 후보 풀 하나(순수) — 업종 풀 → (행사면 장면 필터 · 비면 원래 풀) → 이번 달 맞는 것(비면 그대로). 판단 후보·해시·순위 재검이 전부 이 함수를 쓴다. */
export function outreachTemplatePool(code: IndustryCode, kind: 'product' | 'event', now: Date = new Date()): StudioTemplate[] {
  let pool: StudioTemplate[] = TEMPLATE_POOLS[code][kind].filter((t) => templateFitsIndustry(t.id, code));
  if (kind === 'event') { const f = pool.filter(outreachSceneAllowed); if (f.length) pool = f; }
  const month = kstMonth(now);
  const fitting = pool.filter((t) => templateFitsMonth(t.id, month));
  return fitting.length ? fitting : pool;
}

// ===== 재료 수집 (★ A-10b 이미지 실측·격상·사본 — 프로토 실측으로 확정된 규칙) =====

export interface OutreachMediaProduct extends OutreachProduct {
  /** 사본 폭·높이(실측) */
  width: number;
  height: number;
  /** 원 출처 이미지 URL(고지·근거) — image_url은 우리 사본 */
  srcImageUrl: string;
}

export interface OutreachMedia {
  /** 폭 ≥ 600 통과 · 문서 순서(홈 첫 배너가 앞) · 최대 8장(우리 사본 URL) */
  gallery: StoredImage[];
  /** ★ 0905(5) 헤더 로고 사본(Harold 결재 · 불변 11 개정) · 못 찾으면 null(브랜드명 글자만) · 옛 기록에는 없다 */
  logo?: StoredImage | null;
  /** 이미지 폭 ≥ 400 통과 상품 · 최대 6개 */
  products: OutreachMediaProduct[];
  /** ★ 2026-09-09 기획전 슬라이스 사본(brand_profile.eventSlices.images 순서 그대로 · 폭 ≥600 · 최대 20) · 갤러리와 분리(AI 경로·재료 선택 화면 무접촉) · 옛 기록에는 없다 */
  slices?: StoredImage[];
  /** ★ v4-3 이미지 종류 판정(사본 URL → 종류·글자 유무 · 슬라이스 + 홈 갤러리 앞 8장 · 모델 1회) · 없으면 판정 없음(선별 폴백) */
  imageKinds?: Record<string, ImageKindJudge>;
  collectedAt: string;
  stats: {
    galleryCandidates: number; galleryPassed: number; productLinks: number; productsFound: number; productsPassed: number;
    /** ★ 0905(3) C3-2 순차 fetch 시도 수 · 벽시계 예산 초과 여부 · 수집 소요(ms) — 옛 기록에는 없다 */
    galleryTried?: number; galleryTimedOut?: boolean; elapsedMs?: number;
    /** ★ 0905(5) 헤더 로고 확보 여부 */
    logoFound?: boolean;
    /** ★ v3 상품 상세 1홉이 벽시계 예산에 걸려 남은 링크를 보지 못했는가 · 카드 배너 사본 시도·통과 수 */
    productsTimedOut?: boolean;
    cardBannersTried?: number; cardBannersPassed?: number;
    /** ★ 2026-09-09 슬라이스 사본 시도·통과·예산 초과 */
    slicesTried?: number; slicesPassed?: number; slicesTimedOut?: boolean;
    /** ★ 2026-09-09 v4 가격 없는 상품의 상세 렌더 가격 채우기 시도·성공 */
    priceRenderTried?: number; priceRenderFilled?: number;
    /** ★ v4-3 이미지 종류 판정 장수(0 = 판정 없음) */
    imageKindsJudged?: number;
  };
}

/** ★ 2026-09-09 v4 상세 렌더 가격 채우기 예산 — 상위 3개 · 총 40초 */
export const OUTREACH_PRICE_RENDER_MAX = 3;
export const OUTREACH_PRICE_RENDER_BUDGET_MS = 40_000;

/**
 * 후보를 서버가 직접 받아 폭·높이를 읽고(갤러리 ≥600 · 상품 ≥400 미만 탈락), 상품은 목록 썸네일 대신 상세 페이지 og:image로 격상하고,
 * 통과분을 우리 저장소에 사본으로 저장한다(핫링크 0 · 파기 시 함께 삭제). 네트워크는 순차(상대 사이트 예의).
 */
export async function collectOutreachMedia(input: {
  companyId: string;
  homepageUrl: string;
  imageCandidates: string[];
  /** ★ 2026-09-06(2) 배너 원 URL → alt(홈페이지 문구) · 사본에 정리본을 붙인다(캡션·설명 카드 원천) */
  imageAlts?: Record<string, string>;
  productLinks: string[];
  listProducts: OutreachProduct[];
  /** ★ 0905(5) 크롤이 뽑은 로고 후보(순수 · extractLogoCandidates) */
  logoCandidates?: string[];
  /** ★ v3 이벤트 카드 배너 원 URL(전용 예산으로 사본 · 폭 ≥400 · 최대 6 · 갤러리 뒤에 붙는다 · srcUrl 로 되찾는다) */
  cardBannerUrls?: string[];
  /** ★ 2026-09-10 사람이 확정한 행사 제목·인용문 — 제목에 나오는 상품을 사본 상한 앞으로 당긴다(orderProductsByPreference) */
  preferTitles?: string[];
  /** ★ 2026-09-09 기획전 슬라이스 원 URL(brand_profile.eventSlices.images 순서 · 전용 예산 · 갤러리에 섞지 않는다 · srcUrl 로 되찾는다) */
  sliceUrls?: string[];
  /** ★ 2026-09-09 v4 가격 없는 상품의 상세를 렌더해 주는 함수(호출부 주입 · 워커) — 없으면 가격 채우기 0 */
  renderHtml?: (url: string) => Promise<string | null>;
}): Promise<OutreachMedia> {
  const referer = input.homepageUrl;
  const fetcher = (u: string) => fetchImageGuarded(u, { referer });
  // ★ v4-3 저장한 사본의 원본 버퍼를 잠시 기억한다(이미지 종류 판정에 재다운로드 0 · 상한 40장 · 함수 끝나면 버려진다)
  const remembered = new Map<string, { buffer: Buffer; mime: string }>();
  const store = (buffer: Buffer, meta: { ext: string; mime: string; width: number; height: number }): string | null => {
    const tempId = writeTempBuffer(input.companyId, buffer, { kind: 'source', ext: meta.ext, mime: meta.mime, width: meta.width, height: meta.height });
    const moved = moveTempToPermanent(input.companyId, tempId);
    const url = moved ? PUBLIC_BASE + moved.url : null;
    // ★ 2026-10-09 40 → 48 — 갤러리 8 + 카드 6 + 슬라이스 20 + 로고 1 뒤에 오는 상품 6장도 판정 대상이라(R3) 기억해야 한다
    if (url && remembered.size < 48) remembered.set(url, { buffer, mime: meta.mime });
    return url;
  };
  let host = '';
  try { host = new URL(input.homepageUrl).hostname; } catch { host = ''; }

  const t0 = Date.now();
  // ★ 0905(3) C3-2 후보가 24개로 늘면 순차 fetch가 최대 24회 → 벽시계 예산 + 시도 수를 함께 기록한다(잡 CT 상한 12→24 정정과 한 커밋)
  const galleryPick = await pickStoredImagesDetail(input.imageCandidates, 8, OUTREACH_GALLERY_MIN_WIDTH, fetcher, store, { deadlineMs: OUTREACH_GALLERY_DEADLINE_MS });
  // ★ 2026-09-06(2) 홈페이지 배너 문구(alt)를 사본에 붙인다 — 정리본만(파일명·"배너"류 잡음·업체명 단독은 버림)
  const homeGallery = galleryPick.images.map((g) => {
    const caption = cleanBannerCaption(input.imageAlts?.[g.srcUrl], input.listProducts.length ? undefined : undefined);
    return caption ? { ...g, alt: caption } : g;
  });
  // ★ v3 카드 배너 전용 예산(리뷰 #2) — 홈 배너가 시도 상한(24)·통과 상한(8)을 다 먹으면 꼬리의 카드 배너는 영영 안 받아진다 → 따로 받아 갤러리 뒤에 붙인다(홈 첫 배너 = galleryAll[0] 규칙 유지)
  const cardUrls = (input.cardBannerUrls || []).filter((u) => u && !homeGallery.some((g) => g.srcUrl === u)).slice(0, OUTREACH_CARD_BANNER_MAX);
  const cardPick = cardUrls.length
    ? await pickStoredImagesDetail(cardUrls, OUTREACH_CARD_BANNER_MAX, OUTREACH_CARD_BANNER_MIN_WIDTH, fetcher, store, { deadlineMs: 20_000, maxTries: cardUrls.length })
    : { images: [] as StoredImage[], tried: 0, timedOut: false };
  const gallery = [...homeGallery, ...cardPick.images];
  // ★ 2026-09-09 기획전 슬라이스 사본 — 전용 예산 · 재료 순서 유지(pickStoredImagesDetail 은 문서 순서를 지킨다) · 폭 ≥600 · 최대 20 · 갤러리에 섞지 않는다.
  //   한 장이 실패하면 그 자리만 빠진다(이야기 흐름은 끊겨도 레이아웃은 안 깨진다 · 자격 판정은 사본 ≥3).
  const sliceUrls = (input.sliceUrls || []).filter(Boolean).slice(0, OUTREACH_SLICE_MAX);
  const slicePick = sliceUrls.length
    ? await pickStoredImagesDetail(sliceUrls, OUTREACH_SLICE_MAX, OUTREACH_SLICE_MIN_WIDTH, fetcher, store, { deadlineMs: OUTREACH_GALLERY_DEADLINE_MS, maxTries: sliceUrls.length })
    : { images: [] as StoredImage[], tried: 0, timedOut: false };
  // ★ 0905(5) 헤더 로고 — 후보 순서대로 받아 크기·비율·흰 로고를 거른 첫 장을 사본으로. 실패 = null(글자 워드마크)
  let logo: StoredImage | null = null;
  for (const u of input.logoCandidates || []) {
    try {
      const img = await fetcher(u);
      if (!img || img.buffer.length > LOGO_MAX_BYTES) continue;
      const size = readImageSize(img.buffer);
      if (!size || size.width < 60 || size.width / size.height < 0.5 || size.width / size.height > 8) continue;
      if (img.ext === 'png' && pngLooksWhite(img.buffer)) continue;
      const stored = store(img.buffer, { ext: img.ext, mime: img.mime, width: size.width, height: size.height });
      if (!stored) continue;
      logo = { url: stored, width: size.width, height: size.height, bytes: img.buffer.length, srcUrl: u };
      break;
    } catch { /* 다음 후보 */ }
  }

  const fromPages = host ? await collectProductsFromLinks(input.productLinks, host, 6, { deadlineMs: PRODUCT_DETAIL_BUDGET_MS }) : { products: [], timedOut: false };
  const pageKeys = new Set(fromPages.products.map(productKey));
  // ★ 2026-09-10 확정 행사 제목에 나오는 상품을 앞으로(상세 상품·목록 상품 각각 안정 정렬 · 상한 6 안에 들게)
  const merged: OutreachProduct[] = orderProductsByPreference(fromPages.products, input.preferTitles);
  // ★ v3 P0(검증 B6) — 상세 1홉 파서는 5키만 돌려주고 상세가 먼저 채워지므로, 목록 카드가 가진 4키(뱃지·평점·리뷰수·할인율)를 같은 productKey 의 상세 상품에 덧입힌다
  const listByKey = new Map<string, OutreachProduct>();
  for (const p of input.listProducts) { const k = productKey(p); if (!listByKey.has(k)) listByKey.set(k, p); }
  for (const p of orderProductsByPreference(input.listProducts, input.preferTitles)) {
    const k = productKey(p);
    if (pageKeys.has(k)) continue;
    pageKeys.add(k);
    merged.push(p);
    if (merged.length >= 10) break;
  }
  if (input.preferTitles?.length) merged.splice(0, merged.length, ...orderProductsByPreference(merged, input.preferTitles));
  const products: OutreachMediaProduct[] = [];
  const fromPageSet = new Set(fromPages.products);
  for (const p of merged) {
    if (products.length >= 6) break;
    let info = await measureAndStoreImage(p.image_url, OUTREACH_PRODUCT_MIN_WIDTH, fetcher, store);
    let name = p.name; let price = p.price; let discount = p.discount_price;
    if (!info && !fromPageSet.has(p) && host) {
      // 목록 썸네일이 저해상 → 상세 og:image로 격상(1홉)
      const pg = await fetchProductPageGuarded(p.link_url, host);
      if (pg && pg.image_url !== p.image_url) {
        info = await measureAndStoreImage(pg.image_url, OUTREACH_PRODUCT_MIN_WIDTH, fetcher, store);
        if (info) { name = pg.name || name; price = pg.price ?? price; discount = pg.discount_price ?? discount; }
      }
    }
    if (!info) continue;
    products.push({
      name, price, discount_price: discount, link_url: p.link_url, image_url: info.url, srcImageUrl: info.srcUrl, width: info.width, height: info.height,
      // 4키 + 어워즈 — 자기 것 → 같은 키의 목록 상품 것(있는 키만 · 없으면 키 자체가 없다)
      ...productFactKeys(listByKey.get(productKey(p))), ...productFactKeys(p),
    });
  }
  // ★ 2026-09-09 v4 가격 채우기 — 렌더 DOM 카드(가격 없음)의 상세를 워커로 그려 증거 규칙(parseProductPage)으로 가격만 받는다. 상위 3 · 벽시계 40초 · 실패 = 가격 없음 유지(렌더러가 가격 줄을 비운다).
  let priceRenderTried = 0; let priceRenderFilled = 0;
  if (input.renderHtml) {
    const deadline = Date.now() + OUTREACH_PRICE_RENDER_BUDGET_MS;
    for (const p of products) {
      if (priceRenderTried >= OUTREACH_PRICE_RENDER_MAX || Date.now() > deadline) break;
      if (p.price !== null || !p.link_url) continue;
      priceRenderTried++;
      try {
        const html = await input.renderHtml(p.link_url);
        const parsed = html ? parseProductPage(html, p.link_url) : null;
        if (parsed && parsed.price !== null) { p.price = parsed.price; p.discount_price = parsed.discount_price; priceRenderFilled++; }
      } catch (err: any) {
        console.log('[sales-outreach] 상세 렌더 가격 채우기 실패(계속):', p.link_url, err?.message);
      }
    }
  }
  // ★ v4-3 이미지 종류 판정(모델 1회) — 슬라이스 전부 + 홈 갤러리 앞 8장(홈 상단 배너 후보). 실패 = 판정 없음(선별 폴백).
  // ★ 2026-10-09 R3 상품 사본 상위 3장을 앞에 더한다(누끼 원천은 product 판정만 · 상한 14 → 17 이라 기존 14장 판정은 그대로)
  const judgeTargets = [...products.slice(0, 3).map((p) => ({ url: p.image_url })), ...slicePick.images, ...homeGallery.slice(0, 8)]
    .filter((s, i, arr) => arr.findIndex((x) => x.url === s.url) === i)
    .map((s) => ({ url: s.url, ...(remembered.get(s.url) || { buffer: Buffer.alloc(0), mime: 'image/jpeg' }) }))
    .filter((x) => x.buffer.length > 0);
  const imageKinds = judgeTargets.length ? await classifyOutreachImages(judgeTargets) : null;
  remembered.clear();
  return {
    gallery,
    logo,
    products,
    slices: slicePick.images,
    ...(imageKinds ? { imageKinds } : {}),
    collectedAt: new Date().toISOString(),
    stats: {
      slicesTried: slicePick.tried,
      slicesPassed: slicePick.images.length,
      slicesTimedOut: slicePick.timedOut,
      priceRenderTried,
      priceRenderFilled,
      imageKindsJudged: imageKinds ? Object.keys(imageKinds).length : 0,
      galleryCandidates: input.imageCandidates.length,
      galleryPassed: gallery.length,
      productLinks: input.productLinks.length,
      productsFound: merged.length,
      productsPassed: products.length,
      galleryTried: galleryPick.tried,
      galleryTimedOut: galleryPick.timedOut,
      elapsedMs: Date.now() - t0,
      logoFound: !!logo,
      productsTimedOut: fromPages.timedOut,
      cardBannersTried: cardPick.tried,
      cardBannersPassed: cardPick.images.length,
    },
  };
}

/** ★ v3 카드 배너 사본 예산 — 카드 ≤6 · 폭 ≥400(목록 카드 썸네일은 홈 배너보다 작다 · 히어로 자격은 비율로 따로 본다) */
export const OUTREACH_CARD_BANNER_MAX = 6;
export const OUTREACH_CARD_BANNER_MIN_WIDTH = 400;

/** ★ v3 상품 상세 1홉 벽시계 예산(홉 상한 6 × 요청 타임아웃 10초의 절반 · 초과 = 수집분 전진 · 미검증 값 = 실측 뒤 조정) */
export const PRODUCT_DETAIL_BUDGET_MS = 30_000;

/** 상품의 사실 키(카드 원문에 문자열로 있던 것만)를 있는 것만 골라 낸다 — 스프레드 한 줄이 undefined 키를 만들지 않게 */
export function productFactKeys(p: Partial<OutreachProduct> | null | undefined): Pick<OutreachProduct, 'badges' | 'rating' | 'review_count' | 'discount_rate' | 'awards'> {
  const out: Pick<OutreachProduct, 'badges' | 'rating' | 'review_count' | 'discount_rate' | 'awards'> = {};
  if (!p) return out;
  if (Array.isArray(p.badges) && p.badges.length) out.badges = p.badges;
  if (typeof p.rating === 'number' && p.rating > 0) out.rating = p.rating;
  if (typeof p.review_count === 'number' && p.review_count > 0) out.review_count = p.review_count;
  if (typeof p.discount_rate === 'number' && p.discount_rate > 0 && p.discount_rate < 100) out.discount_rate = p.discount_rate;
  if (Array.isArray(p.awards) && p.awards.length) out.awards = p.awards;
  return out;
}

// ===== 대표 이미지 제작 (수급→인물 보조판정→누끼→포스터→JPEG 공개 URL) =====

// rembg py 서비스가 단일 워커라 아웃리치는 동시 1건만(고객 스튜디오와 경합 최소화 — 회의 확정)
// ★ 2026-09-23 불변 51 — 겹치면 예외로 떨어지던 것(포스터가 조용히 빠짐)을 대기열로 바꾼다. 대기 상한 초과만 옛 예외.
export const OUTREACH_IMAGE_QUEUE_MAX_WAIT_MS = 120_000;
const imageSlot = createSlotQueue();

export interface OutreachImageResult {
  publicUrl: string;      // 절대 URL(이메일 임베드용)
  usedCutout: boolean;
  personJudge: PersonJudge | null;
  skippedReason: string | null; // 선택 이미지를 못 쓴 사유(있으면 화면 표시)
  width: number;
  height: number;
  /** ★ A-4 근거 패널·실측 수단 */
  templateId: string;
  category: string;
  kind: 'product' | 'event';
  /** ★ 2026-09-06 S3 포스터 문구 3칸(코드가 찍은 것 · 비운 칸은 null) · 누끼 경로 · 유출 검사 · 16:9 배너 */
  posterTexts: OutreachPosterTexts;
  cutoutSource: 'alpha_png' | 'rembg' | null;
  /** ★ 2026-09-09(6) 누끼를 딴 원천 URL(선택 이미지 또는 상품 사본) · 누끼 0 = null */
  cutoutFrom: string | null;
  /** ★ 2026-09-10 제품이 그림에 실린 방식 — server_compose = 서버가 누끼를 픽셀 그대로 얹음(라벨 보존) · null = 누끼 0(배경만) */
  cutoutMode: 'server_compose' | null;
  posterScore: PosterScore | null;
  posterRegenerated: boolean;
  bannerUrl: string | null;
  bannerSize: { width: number; height: number } | null;
  /** ★ 2026-09-15 B-0915-4 실측 근거 — 글자 띠 밝기로 고른 글자색(포스터 · 배너는 만들었을 때만) */
  posterInk: PosterInk;
  bannerInk: PosterInk | null;
  /** ★ 2026-10-13 최소 품질 — 사다리 단 기록(주인공 × 배경 · 사유 · 최소선) · 화면은 label·reasonText 만 그린다 */
  heroRung: HeroRung;
}

// ===== ★ 2026-09-06 S3 포스터 문구 3칸(순수 · 회의 수렴안 D5) =====

export interface OutreachPosterTexts { label: string | null; title: string | null; subtitle: string | null; dropped: string[] }

/** 행사 성격 라벨 — 인용문에 그 낱말이 있을 때만(사실). 없으면 업종 라벨(사실) · 그것도 없으면 null. */
const POSTER_CATEGORY_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/기획전/, '기획전'], [/페스티벌|페스타/, '페스티벌'], [/멤버십/, '멤버십'], [/감사/, '고객 감사'], [/오픈|런칭|출시/, '신규 오픈'],
  [/신상|신제품/, '신상품'], [/선물|기프트/, '선물 기획'], [/세일|특가|할인/, '세일'], [/이벤트/, '이벤트'], [/데이(?![a-z가-힣])|\bday\b/i, '데이'], [/클래스|체험/, '체험'],
];
export function posterCategoryLabel(quote: string | null | undefined, industry: string | null | undefined): string | null {
  const q = String(quote || '');
  for (const [re, label] of POSTER_CATEGORY_WORDS) if (q && re.test(q)) return label;
  return isIndustryCode(industry) ? industryLabel(industry) : null;
}

/** 스튜디오 공용 혜택 패턴이 안 보는 아웃리치 혜택어(면허 없는 판촉 낱말) — 이미지 글자 게이트 전용 */
const POSTER_EXTRA_REJECT_RE = /특가|핫딜/;
/** ★ 0906(3) 포스터 배경 지시 — 브랜드 팔레트 톤 + 깨끗한 스튜디오(히어로 밴드 · 카드 · CTA 와 한 색 체계) · 문구 자리는 비워 둔다(서버 타이포) */
/** ★ 2026-09-09(6) 누끼 유무별 상품 금지 지시 — 모델이 병·튜브·상자를 지어내 브랜드 것처럼 실은 실측(톤28 2차) 차단. 첨부 상품만 상품이다 · 첨부가 없으면 상품 0. */
export const OUTREACH_CUTOUT_TRY_MAX = 3;
/** ★ 2026-09-10 서버 합성 배치(0~1 · 중심 x · 바닥 y · 폭 비율) — 포스터(3:4) 는 아래 가운데 · 문구는 위 · 배너(16:9) 는 오른쪽 · 문구는 아래 가운데 */
export const OUTREACH_POSTER_CUTOUT_LAYOUT: { x: number; y: number; scale: number } = { x: 0.5, y: 0.86, scale: 0.62 };
export const OUTREACH_BANNER_CUTOUT_LAYOUT: { x: number; y: number; scale: number } = { x: 0.78, y: 0.9, scale: 0.3 };
export function posterStyleHint(brandColor: string | null, hasProduct: boolean | null = null, stage = false): string {
  return [
    brandColor ? `brand accent color ${brandColor}, backdrop tinted softly toward this color` : 'neutral soft backdrop in warm off-white',
    'clean studio lighting, no props, no text, keep the top 30% calm and uncluttered for typography',
    // ★ 2026-09-24 품질 A(A5) — 톤28 실측: 읽어 온 상품에 없는 색조 팔레트·메이크업 붓이 배경 소품으로 실렸다 → 화장품·미용 도구·다른 상품 전반 금지 · 중립 재료만
    'do not draw any cosmetics or makeup (palettes, brushes, compacts, lipsticks, powders), beauty tools, mirrors with bulbs, or any other merchandise: only neutral materials such as stone, fabric, paper, plants, water and light',
    ...(hasProduct === true ? ['the attached product is the ONLY product in the scene: do not add, invent or draw any other bottles, jars, tubes, boxes, packaging, containers or labels'] : []),
    ...(hasProduct === false ? ['no products at all: no bottles, jars, tubes, boxes, packaging, containers or labels of any kind, scenery, materials and light only'] : []),
    // ★ 2026-09-10 서버 합성용 무대 — 제품은 서버가 누끼를 픽셀 그대로 얹는다(모델이 라벨을 다시 그려 뭉개던 톤28 실측 차단). 배경은 아래 2/3 가운데에 빈 진열면만 둔다.
    ...(stage ? ['leave an empty, clean, evenly lit display surface (table, podium or floor) centered in the lower two thirds of the frame where a product will be placed later: nothing standing on that surface, no props there, soft even light on it'] : []),
  ].join(' · ');
}

/** 쇼핑몰 옵션·SKU 낱말 — 포스터 subtitle 로 쓰지 않는다 */
const POSTER_SUBTITLE_NOISE_RE = /옵션|선택|택\s*\d|단품|더블|기획세트|리필용|본품|증정/;
/** 숫자 앞 절단 뒤 매달리는 수식어·조사 제거(순수) — 남는 마지막 낱말이 2자 이상일 때만 조사를 뗀다("사과"의 과는 보존) */
export function trimDanglingTail(text: string): string {
  let t = String(text || '').trim();
  for (let i = 0; i < 3; i++) {
    const n = t.replace(/\s*(최대|최소|단|총|무려|오직|단돈|약|평균|까지|부터|및|또는|그리고|에서|대비)$/, '').trim();
    if (n === t) break;
    t = n;
  }
  const m = t.match(/([가-힣]+)$/);
  if (m && m[1].length >= 3 && /[을를은는의와과]$/.test(m[1])) t = t.slice(0, -1).trim();
  return t.replace(/[\s.·!。:,]+$/g, '').trim();
}

/** 이미지 안 글자 게이트 — 혜택 패턴 0 · 숫자 0(발송 잠금이 이미지 글자를 못 보므로 조립기 안에서 거부 · 회의 수렴안 D5) · 2자 이상. ★ 2026-09-15 카탈로그 쪽 캡션도 같은 게이트(export). */
export function posterTextOk(v: string | null | undefined): v is string {
  return !!v && v.trim().length >= 2 && !hasBenefitPattern(v) && !POSTER_EXTRA_REJECT_RE.test(v) && !/\d/.test(v);
}

/**
 * ★ 2026-09-24 품질 A(A1·A6) — 같은 게이트를 업체명을 가린 뒤 본다(순수). 업체명의 숫자("톤28")는 혜택 수치가 아니다.
 *   혜택어·다른 숫자는 여전히 거절 · 업체명만 남으면 거절(제목이 아니다).
 */
export function posterTextOkFor(v: string | null | undefined, companyName: string | null | undefined): v is string {
  if (!v || v.trim().length < 2 || hasBenefitPattern(v) || POSTER_EXTRA_REJECT_RE.test(v)) return false;
  const name = String(companyName || '').trim();
  const masked = name ? v.split(name).join(' ') : v;
  return !/\d/.test(masked) && masked.replace(/\s+/g, '').length >= 2;
}

/**
 * ★ 2026-09-24 품질 A(A1·A6) — 상품명 → 이미지 글자(포스터 부제 · 카탈로그 캡션)(순수).
 *   괄호·대괄호 안 제거 + 숫자로 시작하는 낱말(용량·수량·판번호 "50g"·"2.0"·"1+1") 제거 → posterTextOkFor. 못 쓰면 null.
 */
export function productNameForImage(name: string | null | undefined, companyName: string | null | undefined): string | null {
  const t = String(name || '').replace(/\(.*?\)/g, ' ').replace(/\[.*?\]/g, ' ')
    .split(/\s+/).filter((w) => w && !/^\d/.test(w)).join(' ').trim();
  return posterTextOkFor(t, companyName) ? t : null;
}

/**
 * 포스터 3칸 = label(행사 성격/업종 라벨) · title(면허 행사명의 부분 문자열 · 첫 구분자 앞 · 숫자 앞까지 · 40자) · subtitle(상품군 이름 또는 사이트 제목).
 * 세 칸 모두 원문 대조본만 · 근거를 못 찾은 칸은 null(채우려고 지어내지 않는다) · title 이 비면 업체명(사실).
 */
export function buildOutreachPosterTexts(input: {
  companyName: string; industry: string | null; eventQuote: string | null; products: ReadonlyArray<Pick<OutreachProduct, 'name'>>; siteTitle: string | null;
  /** ★ 2026-09-24 품질 A(A1) — 제목 출처 여러 개(확정 행사 전부 · 누른 순서 · 조각 제목 → 원문) · 없으면 eventQuote 하나 */
  eventQuotes?: ReadonlyArray<string | null | undefined>;
}): OutreachPosterTexts {
  const dropped: string[] = [];
  const sources = (input.eventQuotes && input.eventQuotes.length ? input.eventQuotes : [input.eventQuote])
    .map((q) => String(q || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  let title: string | null = null;
  let titleSource: string | null = null;
  for (const quote of sources) {
    const seg = quote.split(/[~·|,/\n]|\s-\s|\s–\s/)[0].replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
    // ★ 2026-09-06(2) 숫자 앞에서 잘랐으면 매달린 수식어("혜택 최대")와 조사를 걷는다(아이소이 실측 "풍성한 한가위 보름달 혜택 최대")
    // ★ 2026-09-24 업체명의 숫자("톤28")는 절단 기준이 아니다 — 가린 채로 자를 자리를 찾는다
    const name = String(input.companyName || '').trim();
    const maskedSeg = name ? seg.split(name).join('\u0000'.repeat(name.length)) : seg;
    const cutAt = maskedSeg.search(/\s*\d/);
    const cutRaw = (cutAt >= 0 ? seg.slice(0, cutAt) : seg).trim();
    const cut = cutRaw !== seg ? trimDanglingTail(cutRaw) : cutRaw;
    const cand = posterTextOkFor(cut, name) ? cut : (posterTextOkFor(seg, name) ? seg : null);
    if (cand && cand.length <= 40 && quote.includes(cand)) { title = cand; titleSource = quote; break; }
  }
  if (sources.length && !title) dropped.push('title');
  if (!title) title = input.companyName;
  const quote = titleSource || sources[0] || '';
  let label = posterCategoryLabel(quote || null, input.industry);
  if (label && !posterTextOk(label)) { dropped.push('label'); label = null; }
  // ★ 2026-09-06(2) subtitle 후보에서 쇼핑몰 옵션 낱말(옵션·선택·택1·단품·더블)을 거르고 짧은 이름을 앞세운다(실측 "올세라 탄력 옵션 선택")
  // ★ 2026-09-24 품질 A — 용량·판번호 낱말을 떼고 업체명은 숫자 게이트 밖(productNameForImage · 카탈로그 캡션과 같은 규칙)
  const prodNames = (input.products || []).map((p) => productNameForImage(p.name, input.companyName))
    .filter((n): n is string => !!n && n.length <= 30 && !POSTER_SUBTITLE_NOISE_RE.test(n));
  const prod = prodNames.slice().sort((a, b) => a.length - b.length).find((n) => n.length <= 14) || prodNames[0] || null;
  const site = input.siteTitle ? String(input.siteTitle).replace(/\s+/g, ' ').trim() : '';
  let subtitle: string | null = prod || (posterTextOk(site) && site !== input.companyName && site.length <= 40 ? site : null);
  if (subtitle && subtitle === title) subtitle = null;
  if (!subtitle) dropped.push('subtitle');
  return { label, title, subtitle, dropped };
}

// ===== ★ 2026-09-15 B-0915-4 글자색 = 배경 밝기 실측(시세이도 실측 : 진갈색 배경 위 #111111 브랜드명 소실) =====

export type PosterInk = 'dark' | 'light';
/** 이 값 미만(0~255 평균 밝기)이면 흰 글자. 근거 = 검은 글자(#111111)와 흰 글자의 WCAG 대비가 뒤집히는 배경 상대휘도 0.19 ≈ sRGB 118. */
export const POSTER_INK_LIGHT_BELOW = 120;
/** 글자 띠(높이 비율) — 타이포 y 와 같은 구역: 포스터(top) 상단 30%(배경 지시 "top 30% calm" 과 일치) · 배너(bottom) 하단 45%(y 0.60~0.86). */
export const POSTER_INK_ZONE: Record<'top' | 'bottom', { from: number; to: number }> = { top: { from: 0, to: 0.3 }, bottom: { from: 0.55, to: 1 } };

/** 평균 밝기 → 글자색(순수). 측정 실패(null·NaN)는 현행(dark). */
export function posterInkFor(meanLuma: number | null | undefined): PosterInk {
  return typeof meanLuma === 'number' && Number.isFinite(meanLuma) && meanLuma < POSTER_INK_LIGHT_BELOW ? 'light' : 'dark';
}

/** 배경 파일의 글자 띠 평균 밝기(0~255 · greyscale 평균). 파일 부재·디코드 실패 = null(던지지 않는다 · 호출부는 현행 색). */
export async function measurePosterInkZone(bgPath: string, zone: 'top' | 'bottom'): Promise<number | null> {
  const s = await measurePosterInkStats(bgPath, zone);
  return s ? s.mean : null;
}

/**
 * ★ 2026-10-13 최소 품질(설계서 H) — 같은 띠의 평균 + 표준편차(어수선함 실측값 · heroRung.inkStd 기록 전용 · 판정에는 아직 쓰지 않는다 · 실측 뒤 scrim 결정).
 * 기존 소비처(measurePosterInkZone)는 평균만 받는다(반환 형식 불변).
 */
export async function measurePosterInkStats(bgPath: string, zone: 'top' | 'bottom'): Promise<{ mean: number; std: number } | null> {
  try {
    const img = sharp(bgPath, { failOn: 'none' });
    const meta = await img.metadata();
    const w = Number(meta.width) || 0;
    const h = Number(meta.height) || 0;
    if (!w || !h) return null;
    const z = POSTER_INK_ZONE[zone];
    const top = Math.min(h - 1, Math.floor(h * z.from));
    const height = Math.max(1, Math.min(h - top, Math.floor(h * z.to) - top));
    // sharp stats() 는 입력 원본을 보므로(extract 미적용) 띠를 잘라 회색 raw 로 실체화한 뒤 평균을 낸다 · 폭 128 로 줄여 비용 고정
    const band = await img.extract({ left: 0, top, width: w, height }).removeAlpha().greyscale().resize({ width: Math.min(128, w) }).raw().toBuffer();
    if (!band.length) return null;
    let sum = 0;
    let sq = 0;
    for (let i = 0; i < band.length; i++) { sum += band[i]; sq += band[i] * band[i]; }
    const mean = sum / band.length;
    return { mean, std: Math.sqrt(Math.max(0, sq / band.length - mean * mean)) };
  } catch (err: any) {
    console.log('[sales-outreach] 포스터 글자 띠 밝기 측정 실패(현행 색으로):', err?.message);
    return null;
  }
}

/**
 * 서버 합성 타이포(순수) — 문구는 코드가 찍는다(모델 한글 렌더 실패·오철자 0). 위치 = zone(top 포스터 · bottom 16:9 배너) · 크기는 높이 비율.
 * ★ 2026-09-15 ink: light = 제목 흰색 · 부제 밝은 회색 + 그림자(파이썬 합성기 effect 'shadow') · dark(기본) = 현행 그대로(출력 동일). 배지는 브랜드색 바탕 흰 글자라 불변.
 */
export function buildPosterTypography(texts: OutreachPosterTexts, opts: { brandColor: string | null; zone: 'top' | 'bottom'; fontPath: string | null; ink?: PosterInk }): ComposeTypography[] {
  const out: Array<ComposeTypography & { role?: string; badgeColor?: string; weight?: string; effect?: 'shadow' }> = [];
  const top = opts.zone === 'top';
  const title = texts.title || '';
  const light = opts.ink === 'light';
  const titleColor = light ? '#ffffff' : '#111111';
  const subColor = light ? '#f1f5f9' : '#333333';
  const effect = light ? { effect: 'shadow' as const } : {};
  // ★ 2026-09-06(2) 폭 맞춤 — 한글 한 글자 폭 ≈ size×H 이므로 글자수×size×H ≤ 0.9×W 가 되게 상한(포스터 3:4 · 배너 16:9). 실측 17자가 포스터 양끝을 넘었다.
  const wh = top ? 1792 / 2400 : 16 / 9;
  const fit = (base: number, len: number) => Math.max(0.02, Math.min(base, (0.9 * wh) / Math.max(1, len)));
  const titleSize = fit(top ? (title.length > 14 ? 0.052 : title.length > 9 ? 0.062 : 0.072) : (title.length > 14 ? 0.09 : 0.12), title.length);
  // ★2026-10-22 꼬리표 바탕 = 흰 글자 대비 보정 색(DM · 메일과 같은 CT) — 원본 브랜드색이 흰색이면 흰 바탕에 흰 글자였다(토니모리 · 서수란 접수)
  if (texts.label) out.push({ text: texts.label, fontPath: opts.fontPath, size: top ? 0.022 : 0.045, color: '#ffffff', align: 'center', x: 0.5, y: top ? 0.065 : 0.60, role: 'badge', badgeColor: accessiblePrimaryOf(opts.brandColor) || OUTREACH_NEUTRAL_PRIMARY, weight: 'bold' });
  if (title) out.push({ text: title, fontPath: opts.fontPath, size: titleSize, color: titleColor, align: 'center', x: 0.5, y: top ? 0.115 : 0.69, weight: 'bold', ...effect });
  if (texts.subtitle) out.push({ text: texts.subtitle, fontPath: opts.fontPath, size: fit(top ? 0.03 : 0.055, texts.subtitle.length), color: subColor, align: 'center', x: 0.5, y: top ? (0.115 + titleSize + 0.035) : 0.86, weight: 'bold', ...effect });
  return out as ComposeTypography[];
}

/** 합성 폰트 — 저장소 fonts/malgunbd.ttf(굵은 한글) 우선 · STUDIO_FONT_DIR · 없으면 null(py 기본 폴백) */
export function outreachPosterFontPath(): string | null {
  const cands = [
    path.resolve('./fonts/malgunbd.ttf'),
    path.resolve(__dirname, '../../fonts/malgunbd.ttf'),
    path.join(process.env.STUDIO_FONT_DIR || path.resolve('./uploads/fonts'), 'malgunbd.ttf'),
  ];
  for (const c of cands) { try { if (fs.existsSync(c)) return c; } catch { /* 다음 */ } }
  return null;
}

// ===== ★ 2026-09-06 S3 vision 채점 (보조 신호 · 잠금 아님 · 장애 = unavailable) =====

export interface PosterScore { outcome: 'ok' | 'undetermined' | 'unavailable'; digits: boolean | null; headlineVisible: boolean | null }

/** 포스터 유출 검사 1순위 = 요청하지 않은 숫자·퍼센트·원 표기(모델 배경이 지어낸 글자) · 2순위 = 헤드라인 문자 존재(폰트 부재 검출). */
export async function scoreOutreachPoster(base64: string, mime: string): Promise<PosterScore> {
  try {
    const raw = await callOutreachAi({
      system: '마케팅 포스터 이미지를 검사한다. JSON 하나만 출력: {"digits": true|false, "headline": true|false}. digits = 이미지 안에 숫자·퍼센트(%)·원(₩) 표기가 하나라도 보이면 true. headline = 큰 한글 헤드라인 글자가 또렷하게 읽히면 true. 설명 금지.',
      userMessage: '검사해라.',
      maxTokens: 40,
      temperature: 0,
      source: 'sales-outreach-poster-check',
      images: [{ media_type: mime, data: base64 }],
    });
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return { outcome: 'undetermined', digits: null, headlineVisible: null };
    const j = extractJsonFromAiText(m[0]);
    const digits = typeof j.digits === 'boolean' ? j.digits : null;
    const headline = typeof j.headline === 'boolean' ? j.headline : null;
    return { outcome: digits === null && headline === null ? 'undetermined' : 'ok', digits, headlineVisible: headline };
  } catch (err: any) {
    console.log('[sales-outreach] 포스터 채점 불가(장애):', err?.message);
    return { outcome: 'unavailable', digits: null, headlineVisible: null };
  }
}

export type DmVisionItem = 'hero_image_full' | 'price_pair_visible' | 'cta_bar_visible' | 'no_duplicate_image' | 'text_readable' | 'gray_box_zero' | 'number_leak_zero' | 'sections_enough'
  /** ★ v3 채점 12항목(설계서 §7-7 · 불변 36) — 설명 없는 이미지 0 · 첫 화면 헤드라인 · 브랜드 색 일관 · 글자 잘림 0 */
  | 'uncaptioned_image_zero' | 'first_screen_has_headline' | 'brand_color_consistent' | 'text_clipping_zero';
export interface DmVisionScore { outcome: 'ok' | 'undetermined' | 'unavailable'; items: Partial<Record<DmVisionItem, boolean>> | null; at: string }

/** 채점 항목 12(★ v3) — review.ts VISION_WARNING_OF 키 · 프론트 QUALITY_LABEL 과 파리티 테스트로 결속 */
export const DM_VISION_ITEMS: readonly DmVisionItem[] = [
  'hero_image_full', 'price_pair_visible', 'cta_bar_visible', 'no_duplicate_image', 'text_readable', 'gray_box_zero', 'number_leak_zero', 'sections_enough',
  'uncaptioned_image_zero', 'first_screen_has_headline', 'brand_color_consistent', 'text_clipping_zero',
];
/** 자동 재조립(1회) 트리거 항목 — false 면 조립만 다시(설계서 §7-8) */
export const DM_VISION_RETRY_ITEMS: readonly DmVisionItem[] = ['uncaptioned_image_zero', 'first_screen_has_headline', 'text_clipping_zero'];

/**
 * 발행된 DM 을 렌더 워커가 375폭으로 캡처해 디자이너 8항목을 2값으로 채점한다(회의 수렴안 D5 · 실물 기준값). 워커 부재·장애 = null(채점 없음 · 발송 무영향).
 * 자동 재생성은 하지 않는다(사람 [다시 만들기] · 품질 경고로만).
 */
export async function captureAndScoreDm(viewerUrl: string, opts: { companyId?: string | null } = {}): Promise<{ score: DmVisionScore | null; captureUrl: string | null }> {
  const shot = await renderPageGuarded(viewerUrl, { screenshot: true, screenshotViewport: true, viewportWidth: 375, deadlineMs: 20_000, requestTimeoutMs: 40_000 });
  if (!shot.ok) return { score: null, captureUrl: null };
  // ★ 0906(3) 첫 화면 캡처(375×900)를 공개 사본으로 저장 — 제안 메일이 "자동으로 만든 모바일 DM" 을 실물 그대로 보여준다
  const companyId = opts.companyId || getOutreachContext()?.companyId || null;
  const captureUrl = shot.result.screenshotViewportBase64 ? await storeViewportCapture(shot.result.screenshotViewportBase64, companyId) : null;
  if (!shot.result.screenshotBase64) return { score: null, captureUrl };
  const score = await scoreDmCapture(shot.result.screenshotBase64);
  return { score, captureUrl };
}

/**
 * ★ 2026-10-01 불러온 지원팀 DM 의 첫 화면 캡처만(채점 AI 호출 0 · 서수란 접수 「미리 만든 DM 불러오기」).
 * 제안 메일·직접 발송 메일의 DM 첫 화면 칸(dm asset captureUrl)이 읽는다. 워커 부재·장애 = null(메일은 캡처 칸 없이 계속).
 */
export async function captureOutreachDmFirstScreen(viewerUrl: string, companyId: string | null): Promise<string | null> {
  const shot = await renderPageGuarded(viewerUrl, { screenshot: false, screenshotViewport: true, viewportWidth: 375, deadlineMs: 20_000, requestTimeoutMs: 40_000 });
  if (!shot.ok || !shot.result.screenshotViewportBase64) return null;
  return storeViewportCapture(shot.result.screenshotViewportBase64, companyId);
}

/** ★ v3 뷰포트 캡처(JPEG base64) → 공개 사본 URL(우리 저장소 · 파기 시 함께 삭제) · 회사 컨텍스트 없음·실패 = null(계속) — DM 캡처·홈 첫 화면 캡처가 같은 함수 */
export async function storeViewportCapture(base64: string, companyId: string | null | undefined): Promise<string | null> {
  if (!base64 || !companyId) return null;
  try {
    const buf = Buffer.from(base64, 'base64');
    const size = readImageSize(buf);
    const tempId = writeTempBuffer(companyId, buf, { kind: 'source', ext: 'jpeg', mime: 'image/jpeg', width: size?.width || 375, height: size?.height || 900 });
    const moved = moveTempToPermanent(companyId, tempId);
    return moved ? PUBLIC_BASE + moved.url : null;
  } catch (err: any) {
    console.log('[sales-outreach] 캡처 저장 실패(계속):', err?.message);
    return null;
  }
}

/**
 * ★ 2026-10-09 R7 DM 첫 화면 캡처 → 휴대폰 틀 안 JPEG(메일 첫 화면용 · AI 0 · sharp). 600폭 흰 바탕 가운데 틀(화면 300×620 · 테두리 12 · 모서리 34).
 * JPEG 인 이유 = 메일에 알파 PNG 직삽 금지(다크 클라이언트 흰 프린지 · 기존 규칙).
 */
export const OUTREACH_PHONE_FRAME = { width: 600, screenW: 300, screenH: 620, bezel: 12, radius: 34, pad: 20 } as const;
export async function framePhoneCapture(capture: Buffer): Promise<Buffer> {
  const F = OUTREACH_PHONE_FRAME;
  const inner = F.radius - F.bezel;
  const screen = await sharp(capture, { failOn: 'none' }).resize({ width: F.screenW, height: F.screenH, fit: 'cover', position: 'top' }).png().toBuffer();
  const mask = Buffer.from(`<svg width="${F.screenW}" height="${F.screenH}"><rect width="${F.screenW}" height="${F.screenH}" rx="${inner}" ry="${inner}"/></svg>`);
  const rounded = await sharp(screen).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const fw = F.screenW + F.bezel * 2;
  const fh = F.screenH + F.bezel * 2;
  const h = fh + F.pad * 2;
  const left = Math.round((F.width - fw) / 2);
  const body = Buffer.from(`<svg width="${F.width}" height="${h}"><rect x="${left}" y="${F.pad}" width="${fw}" height="${fh}" rx="${F.radius}" ry="${F.radius}" fill="#1f2937"/></svg>`);
  return sharp({ create: { width: F.width, height: h, channels: 3, background: '#ffffff' } })
    .composite([{ input: body, top: 0, left: 0 }, { input: rounded, top: F.pad + F.bezel, left: left + F.bezel }])
    .jpeg({ quality: 86 }).toBuffer();
}

/** 캡처 사본(우리 저장소) → 틀 끼운 사본 URL · 파일 없음·실패 = null(메일은 틀 칸 없이 계속) */
export async function storeFramedDmCapture(captureUrl: string | null | undefined, companyId: string | null | undefined): Promise<string | null> {
  if (!captureUrl || !companyId) return null;
  try {
    const file = publicImagePath(String(captureUrl));
    if (!file || !fs.existsSync(file)) return null;
    const framed = await framePhoneCapture(fs.readFileSync(file));
    return await storeViewportCapture(framed.toString('base64'), companyId);
  } catch (err: any) {
    console.log('[sales-outreach] 휴대폰 틀 캡처 실패(틀 없이 계속):', err?.message);
    return null;
  }
}

async function scoreDmCapture(screenshotBase64: string): Promise<DmVisionScore> {
  try {
    const raw = await callOutreachAi({
      system: [
        '모바일 마케팅 페이지 전체 캡처를 검사한다. 각 항목을 true/false 로만 답하고 JSON 하나만 출력한다(설명 금지).',
        '{"hero_image_full": 첫 화면(머리말 다음 1~2번째 블록)에 폭 100% 이미지가 있다,',
        ' "price_pair_visible": 상품 카드에 취소선 정가와 판매가 쌍이 보인다(상품 카드가 없으면 false),',
        ' "cta_bar_visible": 브랜드 색 풀폭 버튼이 하나 이상 보인다,',
        ' "no_duplicate_image": 같은 이미지가 두 번 이상 나오지 않는다,',
        ' "text_readable": 이미지 위 글자가 배경과 대비되어 읽힌다,',
        ' "gray_box_zero": 회색 빈 상자(이미지 자리 비움)가 하나도 없다,',
        ' "number_leak_zero": 생성 이미지 안에 숫자·퍼센트·원 표기가 없다(상품 카드의 가격 텍스트는 제외),',
        ' "sections_enough": 구획(섹션)이 9개 이상 13개 이하다,',
        ' "uncaptioned_image_zero": 설명 글자(제목 또는 한 줄 문구)가 하나도 붙지 않은 이미지 블록이 없다(상품 카드·첫 화면 이미지는 제외),',
        ' "first_screen_has_headline": 첫 화면(스크롤 전)에 읽을 수 있는 헤드라인 글자가 있다,',
        ' "brand_color_consistent": 버튼·밴드·태그에 쓰인 강조색이 한 계열이다(서로 다른 강조색이 섞이지 않는다),',
        ' "text_clipping_zero": 잘리거나 겹쳐서 끝이 보이지 않는 글자가 없다}',
      ].join('\n'),
      userMessage: '검사해라.',
      maxTokens: 300,
      temperature: 0,
      source: 'sales-outreach-dm-vision',
      images: [{ media_type: 'image/jpeg', data: screenshotBase64 }],
    });
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return { outcome: 'undetermined', items: null, at: new Date().toISOString() };
    const j = extractJsonFromAiText(m[0]);
    const items: Partial<Record<DmVisionItem, boolean>> = {};
    for (const k of DM_VISION_ITEMS) if (typeof j[k] === 'boolean') items[k] = j[k];
    return { outcome: Object.keys(items).length ? 'ok' : 'undetermined', items: Object.keys(items).length ? items : null, at: new Date().toISOString() };
  } catch (err: any) {
    console.log('[sales-outreach] DM 채점 불가(장애):', err?.message);
    return { outcome: 'unavailable', items: null, at: new Date().toISOString() };
  }
}

/** ★ 2026-09-09(5) 스튜디오 일시 장애(모델 과부하 503 · 한도 429 · 게이트웨이 502)만 재시도 대상. 세이프티 거부·미준비·저장 실패는 즉시 포기. (톤28 실측: 503 1회에 포스터를 접어 히어로가 글자 없는 정물 배너로 떨어졌다) */
export const OUTREACH_POSTER_RETRY_DELAYS_MS: readonly number[] = [4_000, 10_000];
export function isTransientStudioError(err: unknown): boolean {
  return err instanceof StudioError && (err.httpStatus === 503 || err.httpStatus === 429 || err.httpStatus === 502) && err.code !== 'STUDIO_NOT_READY';
}
async function generatePosterWithRetry<T>(run: () => Promise<T>, jobId: string, delays: readonly number[] = OUTREACH_POSTER_RETRY_DELAYS_MS): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (err: any) {
      if (attempt >= delays.length || !isTransientStudioError(err)) throw err;
      console.log(`[sales-outreach] 포스터 생성 일시 장애 → ${delays[attempt] / 1000}초 뒤 재시도(${attempt + 1}/${delays.length}):`, jobId, err?.message);
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
}

/** 대표 이미지 제작 진입점 — 아웃리치 이미지 제작은 대기열 한 자리를 지난다(불변 51). */
export async function produceOutreachImage(input: OutreachImageInput): Promise<OutreachImageResult> {
  const r = await imageSlot.run(() => produceOutreachImageExclusive(input), OUTREACH_IMAGE_QUEUE_MAX_WAIT_MS);
  if (!r.ok) throw new UserFacingError(409, 'IN_FLIGHT', '다른 이미지 제작이 진행 중입니다. 잠시 후 재시도해주세요.');
  return r.value;
}

export interface OutreachImageInput {
  jobId: string;
  companyName: string;
  industry: string | null;
  selectedImageUrl: string | null;
  /** ★ B-3 재생성 순번(최초 0) — 같은 (jobId, seq) = 같은 템플릿 · 다시 만들면 다른 템플릿 */
  regenSeq?: number;
  /** ★ A-3(5) 브랜드 색 힌트(미검증 · 실측 1건 뒤 유지 결정) */
  brandColor?: string | null;
  /** ★ 2026-09-06 S3 문구 3칸 재료 — 선택 행사 인용(면허 무관 · 숫자·혜택어는 칸에서 거부) · 상품명 · 사이트 제목 */
  eventQuote?: string | null;
  /** ★ 2026-09-24 품질 A — 포스터 제목 출처(확정 행사 전부 · 누른 순서 · 조각 제목 → 원문) · 없으면 eventQuote 하나 */
  eventQuotes?: readonly string[];
  products?: ReadonlyArray<Pick<OutreachProduct, 'name'>>;
  siteTitle?: string | null;
  /** ★ S3 실측 배너가 0장일 때만 16:9 배너 1장을 더 만든다(회의 수렴안 · 원가 = 그때만) */
  wantBanner?: boolean;
  /** ★ 2026-09-09(6) 누끼 후보(순서 · 선택 이미지 뒤) — 상품 사본 상위 3. 선택 이미지가 배너·사진이면 호출부가 상품을 앞에 둔다 */
  cutoutCandidates?: readonly string[];
  /**
   * ★ 2026-09-23 자동 확정 건(사람이 이미지를 고르지 않았다) — 누끼 원천은 인물 판정이 **확실히 없음(none)** 인 것만(fail-closed).
   *   사람이 고른 건은 옛 규칙(person 확정만 제외)을 그대로 쓴다. 설계서 §7.
   */
  strictPerson?: boolean;
  /** ★ 2026-10-09 R1 템플릿 판단 순위(stage_results.template_pick) · 없으면 옛 해시 */
  templateRank?: Pick<OutreachTemplatePick, 'product' | 'event'> | null;
  /** ★ 2026-10-13 최소 품질 — 누끼 후보 URL → 이미지 종류 판정(사본 키를 호출부가 후보 URL 로 매핑) · 없는 후보는 제작 자리에서 1회 판정 */
  cardKinds?: Record<string, ImageKindJudge> | null;
  /** ★ 2026-10-13 사람이 정한 원천(대표 이미지 · 사람 선택) — 사진 카드로 통과하면 그 자리에서 멈춘다(확정한 것이 산출물에서 사라지지 않게) */
  designatedUrls?: readonly string[];
}

/** ★ 2026-10-09 R3 누끼 해상도 하한(짧은 변) — 포스터에 폭 0.62배로 얹는다 → 3:4 기준 약 670px 필요 · 옛 300 은 2배 넘게 확대돼 뭉갰다(서수란 접수 1) · 시작값 · 실측으로 조정 */
export const OUTREACH_CUTOUT_MIN_SIDE = 600;

// ===== ★ 2026-10-13 최소 품질 장치(설계서 docs/2026-10-13-outreach-minimum-quality-design.md · 브레인스토밍 수렴안) =====
// 사다리 = 주인공(누끼 → 사진 카드 → 없음) × 배경(AI → 코드). 재료가 적어도 포스터가 비거나 버려지지 않는다.

export type HeroSubject = 'cutout' | 'photo_card' | 'none';
export type HeroBg = 'ai' | 'code';
export type HeroFloorMiss = 'subject' | 'title' | 'digits' | 'font';
/** 한 판(포스터 또는 배너)의 단 기록 — 화면은 label·reasonText 문자열만 그린다(판정 복제 0) */
export interface HeroRungPart {
  subject: HeroSubject;
  bg: HeroBg;
  /** 주인공 원천 URL(누끼·카드) · 없음 = null */
  from: string | null;
  /** 카드 확대 배율 · 카드 짧은 변(실측 캔버스 px) */
  scale: number | null;
  shortPx: number | null;
  /** 마지막 누끼 시도의 불투명 비율(시작값 보정용) */
  alpha: number | null;
  /** 단이 내려간 사유 코드(예: low_res:480 · person · banner · text · no_judge · card_small:650 · digits_twice · bg_failed) */
  reason: string | null;
  reasonText: string | null;
  label: string;
  bytes: number | null;
  inkStd: number | null;
}
export interface HeroRung { poster: HeroRungPart; banner: HeroRungPart | null; floor: { ok: boolean; miss: HeroFloorMiss[] } }

/** 프리셋 명목 캔버스 — 카드 통과 판정은 생성 **전**(템플릿 분기·진열면 지시가 결과를 쓴다)에 이 크기로 하고, 실측 캔버스에서는 크기만 다시 잰다(회의론자 c). */
export const OUTREACH_CANVAS_NOMINAL: Record<'top' | 'bottom', { width: number; height: number }> = { top: { width: 1792, height: 2400 }, bottom: { width: 1920, height: 1080 } };
/** 누끼 성공 판정 = 알파 ≥128 픽셀 비율. rembg 는 0.08~0.85(배경째 돌아온 것 = 접수 ④ 차단) · 몰 알파 PNG 는 하한만(꽉 찬 상자형 패키지 보존). 시작값. */
export const OUTREACH_CUTOUT_ALPHA = { min: 0.08, maxRembg: 0.85 } as const;
/**
 * 사진 카드 산식(캔버스 짧은 변 S 기준 비율 · 3:4·16:9 공용). 자리 = 글자 띠 밖(3:4 는 POSTER_INK_ZONE.top.to 아래 · 16:9 는 bottom 띠 위).
 * trim → contain → 확대 상한 1.5 → 통과 = 사진 짧은 변 ≥ 0.40·S(3:4 = 717px · 16:9 = 432px). 모양 = 흰 매트 · 둥근 모서리 · 그림자 한 가지.
 */
export const OUTREACH_PHOTO_CARD = {
  box: { top: { x0: 0.08, x1: 0.92, y0: 0.30, y1: 0.92 }, bottom: { x0: 0.20, x1: 0.80, y0: 0.06, y1: 0.52 } },
  upscaleMax: 1.5,
  minShort: 0.40,
  mat: 0.02,
  radius: 0.035,
  shadow: { alpha: 0.30, dy: 0.012, blur: 0.02 },
} as const;

export interface PhotoCardRect { left: number; top: number; width: number; height: number; scale: number; shortPx: number }
/** 카드 자리 계산(순수) — 사진(매트 안쪽) 크기·위치 · 게이트 미달 = null. `gate:false` = 실측 캔버스에서 크기만 다시 잰다(생성 전 명목 캔버스로 이미 통과한 카드 · 탈락 없음). */
export function photoCardRect(canvasW: number, canvasH: number, zone: 'top' | 'bottom', srcW: number, srcH: number, opts: { gate?: boolean } = {}): PhotoCardRect | null {
  if (!(canvasW > 0 && canvasH > 0 && srcW > 0 && srcH > 0)) return null;
  const S = Math.min(canvasW, canvasH);
  const b = OUTREACH_PHOTO_CARD.box[zone];
  const mat = OUTREACH_PHOTO_CARD.mat * S;
  const boxW = (b.x1 - b.x0) * canvasW - mat * 2;
  const boxH = (b.y1 - b.y0) * canvasH - mat * 2;
  if (boxW <= 0 || boxH <= 0) return null;
  const scale = Math.min(boxW / srcW, boxH / srcH, OUTREACH_PHOTO_CARD.upscaleMax);
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  const shortPx = Math.min(width, height);
  if (opts.gate !== false && shortPx < OUTREACH_PHOTO_CARD.minShort * S) return null;
  const left = Math.round((canvasW * (b.x0 + b.x1)) / 2 - width / 2);
  const top = Math.round((canvasH * (b.y0 + b.y1)) / 2 - height / 2);
  return { left, top, width, height, scale, shortPx };
}

/** 카드 원천 입장(순수 · 회의론자 기준) — product 통과 · photo·other 는 글자 없을 때만 · banner·document·판정 없음 금지 · 인물은 none 만(strictPerson 무관 · 사진 전체가 보인다) */
export function photoCardAdmit(judge: ImageKindJudge | null | undefined, person: PersonJudge | null | undefined): { ok: boolean; reason: string | null } {
  if (person !== 'none') return { ok: false, reason: person === 'person' ? 'person' : 'person_unsure' };
  if (!judge) return { ok: false, reason: 'no_judge' };
  if (judge.kind === 'product') return { ok: true, reason: null };
  if (judge.kind === 'banner' || judge.kind === 'document') return { ok: false, reason: judge.kind };
  return judge.text === false ? { ok: true, reason: null } : { ok: false, reason: 'text' };
}

/**
 * 카드 원천 정규화(sharp · AI 0) — EXIF 회전 적용 + 균일 여백 trim(threshold 12 · 카탈로그 선례 · 8px 미만이면 원본). 게이트·실측·합성이 **같은 버퍼·치수**를 쓴다.
 * (Codex 1R: 회전 전 치수로 게이트를 통과한 사진이 합성에서 늘어났고, 여백째 잰 치수가 최소 크기를 대신 채웠다.) 실패 = null.
 */
export async function normalizePhotoForCard(buf: Buffer): Promise<{ buffer: Buffer; width: number; height: number } | null> {
  try {
    const rotated = await sharp(buf, { failOn: 'none' }).rotate().png().toBuffer();
    let out = rotated;
    try {
      const t = await sharp(rotated).trim({ threshold: 12 }).toBuffer({ resolveWithObject: true });
      if (t.info.width >= 8 && t.info.height >= 8) out = t.data;
    } catch { out = rotated; }
    const meta = await sharp(out).metadata();
    const width = Number(meta.width) || 0;
    const height = Number(meta.height) || 0;
    if (!width || !height) return null;
    return { buffer: out, width, height };
  } catch { return null; }
}

/** 누끼 PNG 의 불투명 비율(0~1 · 알파 ≥128). 디코드 실패 = null(호출부는 현행 = 통과). sharp · AI 0. */
export async function cutoutOpaqueRatio(png: Buffer): Promise<number | null> {
  try {
    const { data, info } = await sharp(png, { failOn: 'none' }).ensureAlpha().resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
    const n = info.width * info.height;
    if (!n || info.channels < 4) return null;
    let opaque = 0;
    for (let i = 3; i < data.length; i += info.channels) if (data[i] >= 128) opaque++;
    return opaque / n;
  } catch { return null; }
}
/** 비율 → 누끼 성공(순수). 측정 실패(null) = 현행(통과). */
export function cutoutAlphaOk(ratio: number | null, source: 'alpha_png' | 'rembg'): boolean {
  if (ratio === null) return true;
  if (ratio < OUTREACH_CUTOUT_ALPHA.min) return false;
  return source === 'alpha_png' ? true : ratio <= OUTREACH_CUTOUT_ALPHA.maxRembg;
}

/** 오버레이를 캔버스 안으로 잘라 넣는다(sharp 는 캔버스 밖으로 나가는 composite 를 거부한다). 전부 밖이면 null. */
async function fitOverlay(buf: Buffer, left: number, top: number, canvasW: number, canvasH: number): Promise<{ input: Buffer; left: number; top: number } | null> {
  const meta = await sharp(buf).metadata();
  const w = Number(meta.width) || 0;
  const h = Number(meta.height) || 0;
  const x0 = Math.max(0, left);
  const y0 = Math.max(0, top);
  const x1 = Math.min(canvasW, left + w);
  const y1 = Math.min(canvasH, top + h);
  if (x1 <= x0 || y1 <= y0) return null;
  if (x0 === left && y0 === top && x1 === left + w && y1 === top + h) return { input: buf, left, top };
  const cut = await sharp(buf).extract({ left: x0 - left, top: y0 - top, width: x1 - x0, height: y1 - y0 }).png().toBuffer();
  return { input: cut, left: x0, top: y0 };
}

/**
 * 사진 카드 합성(sharp · AI 0) — 배경 위에 흰 매트 + 둥근 모서리(svg rect dest-in · framePhoneCapture 방식) + 그림자. PNG 반환(중간본 · JPEG 두 번 압축 안 함).
 * 글자는 여기서 찍지 않는다(호출부가 composeImage typography · 한글 폰트 보증 · 카탈로그 카드와 같은 조합).
 */
export async function framePhotoCard(bg: Buffer, photo: Buffer, rect: PhotoCardRect, canvasW: number, canvasH: number): Promise<Buffer> {
  const C = OUTREACH_PHOTO_CARD;
  const S = Math.min(canvasW, canvasH);
  const mat = Math.max(1, Math.round(C.mat * S));
  const radius = Math.max(1, Math.round(C.radius * S));
  const cardW = rect.width + mat * 2;
  const cardH = rect.height + mat * 2;
  const photoPng = await sharp(photo, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' }).resize({ width: rect.width, height: rect.height, fit: 'fill' }).png().toBuffer();
  const card = await sharp({ create: { width: cardW, height: cardH, channels: 4, background: '#ffffff' } })
    .composite([{ input: photoPng, left: mat, top: mat }]).png().toBuffer();
  const mask = Buffer.from(`<svg width="${cardW}" height="${cardH}"><rect width="${cardW}" height="${cardH}" rx="${radius}" ry="${radius}"/></svg>`);
  const rounded = await sharp(card).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const dy = Math.round(C.shadow.dy * S);
  const blur = Math.max(0.3, C.shadow.blur * S);
  const pad = Math.ceil(blur * 2.5);
  const shadowSvg = Buffer.from(`<svg width="${cardW + pad * 2}" height="${cardH + pad * 2}"><rect x="${pad}" y="${pad}" width="${cardW}" height="${cardH}" rx="${radius}" ry="${radius}" fill="rgba(0,0,0,${C.shadow.alpha})"/></svg>`);
  const shadow = await sharp(shadowSvg).png().blur(blur).png().toBuffer();
  const left = rect.left - mat;
  const top = rect.top - mat;
  const layers = (await Promise.all([fitOverlay(shadow, left - pad, top - pad + dy, canvasW, canvasH), fitOverlay(rounded, left, top, canvasW, canvasH)]))
    .filter((l): l is { input: Buffer; left: number; top: number } => !!l);
  return sharp(bg, { failOn: 'none' }).rotate().resize({ width: canvasW, height: canvasH, fit: 'fill' }).composite(layers).png().toBuffer();
}

/** 6자리 hex → rgb(순수) · 아니면 null */
export function hexRgb(color: string | null | undefined): { r: number; g: number; b: number } | null {
  const m = String(color || '').trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
/** 코드 배경 색(순수) — 브랜드 색 → 템플릿 accent → 중립. 위 = 흰색 55% 섞음 · 아래 = 그 색. */
export function codeBackdropColors(brandColor: string | null | undefined, accent: string | null | undefined): { top: string; bottom: string } {
  const base = hexRgb(brandColor) || hexRgb(accent) || { r: 107, g: 114, b: 128 };
  const mix = (c: number) => Math.round(c + (255 - c) * 0.55);
  const hex = (c: { r: number; g: number; b: number }) => `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return { top: hex({ r: mix(base.r), g: mix(base.g), b: mix(base.b) }), bottom: hex(base) };
}
/** 코드 배경(sharp · AI 0 · 숫자가 생길 수 없다) — 세로 그라데이션 PNG */
export async function codeBackdrop(width: number, height: number, colors: { top: string; bottom: string }): Promise<Buffer> {
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${colors.top}"/><stop offset="1" stop-color="${colors.bottom}"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#g)"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** 단 이름(순수 · 화면 문장) */
export function heroRungLabel(subject: HeroSubject, bg: HeroBg): string {
  const s = subject === 'cutout' ? '누끼' : subject === 'photo_card' ? '사진 카드' : '글자 포스터';
  return bg === 'code' ? `${s} · 코드 배경` : s;
}
/** 사유 코드 → 사람 문장(순수 · 서버 완성 · 화면은 그대로 그린다) */
export function heroRungReasonText(subject: HeroSubject, bg: HeroBg, reason: string | null): string | null {
  const parts: string[] = [];
  const r = String(reason || '');
  const why = (code: string): string | null => {
    const [k, v] = code.split(':');
    switch (k) {
      case 'no_source': return '쓸 이미지가 없어';
      case 'download': return '이미지를 내려받지 못해';
      case 'person': return '인물이 있어';
      case 'person_unsure': return '인물 여부가 확실하지 않아';
      case 'low_res': return `해상도가 낮아(짧은 변 ${v}px)`;
      case 'alpha': return `누끼가 배경째 나와(불투명 ${Math.round(Number(v) * 100)}%)`;
      case 'banner': return '글자가 든 배너라';
      case 'document': return '문서 이미지라';
      case 'text': return '사진에 글자가 있어';
      case 'no_judge': return '이미지 종류를 판정하지 못해';
      case 'photo': return '제품컷이 아닌 사진이라';
      case 'card_small': return `사진이 작아(카드 짧은 변 ${v}px)`;
      default: return null;
    }
  };
  const w = r ? why(r.split('|')[0]) : null;
  if (subject === 'photo_card') parts.push(w ? `${w} 누끼 대신 사진 카드로 만들었습니다.` : '사진 카드로 만들었습니다.');
  else if (subject === 'none') parts.push(w ? `${w} 사진 없이 글자 포스터로 만들었습니다.` : '사진 없이 글자 포스터로 만들었습니다.');
  if (bg === 'code') parts.push(r.includes('digits_twice') ? '생성 배경에 숫자가 두 번 나와 코드 배경으로 바꿨습니다.' : '배경 생성에 실패해 코드 배경으로 바꿨습니다.');
  return parts.length ? parts.join(' ') : null;
}
/** 최소선 판정(순수 · 경고만 · 발송 잠금 0 · 불변 27) — subject 없음 · 제목이 업체명 대체 · AI 배경 숫자 잔존 · 폰트 없음 */
export function posterFloorOf(input: { subject: HeroSubject; bg: HeroBg; title: string | null; companyName: string; digits: boolean | null; fontPath: string | null }): { ok: boolean; miss: HeroFloorMiss[] } {
  const miss: HeroFloorMiss[] = [];
  if (input.subject === 'none') miss.push('subject');
  if (!input.title || input.title.trim() === String(input.companyName || '').trim()) miss.push('title');
  if (input.bg === 'ai' && input.digits === true) miss.push('digits');
  if (!input.fontPath) miss.push('font');
  return { ok: miss.length === 0, miss };
}
/** 최소선 첫 미달 → 사람 문장(순수) */
export function floorMissText(miss: readonly HeroFloorMiss[]): string | null {
  switch (miss[0]) {
    case 'subject': return '제품 사진이 한 장도 들어가지 않았습니다.';
    case 'title': return '행사 제목을 찾지 못해 업체명으로 대신했습니다.';
    case 'digits': return '생성 배경에 숫자가 남아 있습니다.';
    case 'font': return '한글 폰트를 찾지 못했습니다.';
    default: return null;
  }
}
/** payload → 단 기록(순수) — 새 행은 저장값 그대로 · 옛 행(heroRung 없음)은 usedCutout 으로 추정(label 만 · 사유 없음) · 이미지 없는 행 = null */
export function heroRungOf(payload: Record<string, any> | null | undefined): HeroRung | null {
  if (!payload || typeof payload !== 'object') return null;
  const hr = payload.heroRung;
  if (hr && typeof hr === 'object' && hr.poster && typeof hr.poster.subject === 'string') return hr as HeroRung;
  if (!payload.url) return null;
  const subject: HeroSubject = payload.usedCutout ? 'cutout' : 'none';
  const part: HeroRungPart = { subject, bg: 'ai', from: payload.cutoutFrom ? String(payload.cutoutFrom) : null, scale: null, shortPx: null, alpha: null, reason: null, reasonText: null, label: heroRungLabel(subject, 'ai'), bytes: null, inkStd: null };
  return { poster: part, banner: null, floor: { ok: true, miss: [] } };
}

async function produceOutreachImageExclusive(input: OutreachImageInput): Promise<OutreachImageResult> {
  const ctx = getOutreachContext();
  if (!ctx) throw new Error('OUTREACH_COMPANY_ID·OUTREACH_USER_ID가 설정되지 않았습니다.');
  if (!isStudioReady()) throw new Error('이미지 생성 서비스가 준비되지 않았습니다.');
  // ★ C-7 임시 저장 용량 게이트 — 락 교체는 하지 않는다
  if (companyTempUsageBytes(ctx.companyId) > STUDIO_TEMP_CAP_BYTES) {
    throw new UserFacingError(409, 'TEMP_FULL', '이미지 임시 저장 용량이 가득 찼습니다. 잠시 후 다시 시도해주세요.');
  }
  // 동시 1건은 진입점(produceOutreachImage)의 대기열이 보장한다 — 자리 반납도 대기열이 한다
  {
    let cutout: { base64: string; mime: string } | null = null;
    let cutoutPath: string | null = null;
    let cutoutSource: 'alpha_png' | 'rembg' | null = null;
    let personJudge: PersonJudge | null = null;
    let skippedReason: string | null = null;
    // ★ 2026-10-13 최소 품질(설계서 B·C) — 누끼 실패 원본을 사진 카드 원천으로 기억한다(추가 다운로드 0) · 단 하락 사유 · 알파 비율
    let card: { buffer: Buffer; from: string; width: number; height: number; reason: string | null } | null = null;
    let firstFail: string | null = null;   // 첫 후보가 누끼에서 떨어진 사유 코드
    let cardFail: string | null = null;    // 첫 카드 입장 실패 사유 코드
    let lastAlpha: number | null = null;
    let judgedExtra = 0;
    const designated = new Set((input.designatedUrls || []).filter(Boolean));
    const cardKinds: Record<string, ImageKindJudge> = { ...(input.cardKinds || {}) };

    // ★ 2026-09-09(6) 누끼 원천 = 순서 있는 후보 목록(사람이 고른 이미지 → 상품 사본 상위 3 · 최대 3번 시도). 첫 후보가 배너·사진이라 누끼가 안 나오면
    //   상품 사진에서 딴다(톤28 2차 실측: 누끼 없이 '이벤트' 템플릿으로 가 모델이 지어낸 병·패키지가 히어로에 실렸다). 누끼가 나오면 멈춘다.
    let cutoutFrom: string | null = null;
    const cutoutSources = [input.selectedImageUrl, ...(input.cutoutCandidates || [])].filter((u, i, arr): u is string => !!u && arr.indexOf(u) === i).slice(0, OUTREACH_CUTOUT_TRY_MAX);
    if (!cutoutSources.length) firstFail = 'no_source';
    for (const srcUrl of cutoutSources) {
      let fail: string | null = null;
      const img = await fetchImageGuarded(srcUrl);
      let isAlphaPng = false;
      if (!img) {
        // ★ 2026-10-19 B-1013-2③ — 원천별 문구(옛: 대표 이미지 · 상품 사본 실패에도 「선택한 이미지」 고정)
        skippedReason = srcUrl === input.selectedImageUrl
          ? (input.strictPerson ? '대표 이미지를 내려받지 못해 생성 이미지로만 제작했습니다.' : '선택한 이미지를 내려받지 못해 생성 이미지로만 제작했습니다.')
          : '상품 이미지를 내려받지 못해 생성 이미지로만 제작했습니다.';
        fail = 'download';
      } else {
        personJudge = await judgePersonInImage(img.buffer.toString('base64'), img.mime);
        isAlphaPng = img.ext === 'png' && pngHasAlpha(img.buffer);
        // ★ 2026-10-13 판정 없는 후보(대표 이미지 · 홈 판정 대상 밖 선택)는 rembg **앞에서** 같은 판정기로 1장만 판정한다(회의론자 a · 최대 2회). 알파 PNG 는 누끼 그 자체라 판정하지 않는다.
        if (!isAlphaPng && !cardKinds[srcUrl] && judgedExtra < 2 && personJudge !== 'person') {
          judgedExtra++;
          const judged = await classifyOutreachImages([{ url: srcUrl, buffer: img.buffer, mime: img.mime }]);
          if (judged && judged[srcUrl]) cardKinds[srcUrl] = judged[srcUrl];
        }
        const kind = cardKinds[srcUrl]?.kind || null;
        if (personJudge === 'person') {
          // Harold 보강 ① — 인물 확정만 기계가 제외한다(마네킹·일러스트 오탐은 none으로 통과)
          skippedReason = '인물이 포함된 것으로 판정되어 해당 이미지는 사용하지 않았습니다.';
          fail = 'person';
        } else if (input.strictPerson && personJudge !== 'none') {
          // ★ 2026-09-23 자동 확정 건은 판정이 확실하지 않으면(undetermined·unavailable) 쓰지 않는다(fail-closed)
          skippedReason = '인물 포함 여부가 확실하지 않아 해당 이미지는 사용하지 않았습니다(자동 확정 건).';
          fail = 'person_unsure';
        } else if (kind === 'banner' || kind === 'document') {
          // ★ 2026-10-13 배너·문서는 누끼도 카드도 아니다(배너에서 누끼를 따면 배경이 따라온다 · 접수 ④) · 알파 PNG 여도 기존 판정이 앞선다(Codex 1R)
          skippedReason = kind === 'banner' ? '글자가 든 배너라 해당 이미지는 사용하지 않았습니다.' : '문서 이미지라 해당 이미지는 사용하지 않았습니다.';
          fail = kind;
        } else if (!isAlphaPng && (kind === 'photo' || kind === 'other')) {
          // ★ 2026-10-13 분위기 사진은 딸 제품이 없다 → rembg 건너뛰고 아래 카드 입장으로
          skippedReason = '제품컷이 아닌 사진이라 누끼를 따지 않았습니다.';
          fail = 'photo';
        } else if (isAlphaPng) {
          // ★ S3 몰이 준 누끼 PNG — rembg(단일 워커) 우회 · 해상도 게이트 + ★ 2026-10-13 알파 비율 하한
          const size = readImageSize(img.buffer);
          lastAlpha = await cutoutOpaqueRatio(img.buffer);
          if (!size || Math.min(size.width, size.height) < OUTREACH_CUTOUT_MIN_SIDE) {
            skippedReason = '이미지 해상도가 낮아 생성 이미지로만 제작했습니다.';
            fail = `low_res:${size ? Math.min(size.width, size.height) : 0}`;
          } else if (!cutoutAlphaOk(lastAlpha, 'alpha_png')) {
            skippedReason = '누끼 PNG 에 제품이 거의 없어 해당 이미지는 사용하지 않았습니다.';
            fail = `alpha:${(lastAlpha ?? 0).toFixed(2)}`;
          } else {
            const cut = allocTempPath(ctx.companyId, 'png');
            fs.writeFileSync(cut.absPath, img.buffer);
            writeTempMeta(ctx.companyId, cut.tempId, { kind: 'cutout', ext: 'png', mime: 'image/png', width: size.width, height: size.height });
            cutout = { base64: img.buffer.toString('base64'), mime: 'image/png' };
            cutoutPath = cut.absPath;
            cutoutSource = 'alpha_png';
          }
        } else {
          const srcTempId = writeTempBuffer(ctx.companyId, img.buffer, { kind: 'source', ext: img.ext, mime: img.mime, width: null, height: null });
          const src = findTempFile(ctx.companyId, srcTempId);
          if (!src) throw new Error('임시 저장소 기록에 실패했습니다.');
          const cut = allocTempPath(ctx.companyId, 'png');
          const { width, height } = await removeBackground(src.absPath, cut.absPath);
          if (Math.min(width, height) < OUTREACH_CUTOUT_MIN_SIDE) {
            // 해상도 게이트 — 저해상 누끼를 포스터 히어로로 쓰면 뭉갠다(디자이너 R9)
            skippedReason = '이미지 해상도가 낮아 생성 이미지로만 제작했습니다.';
            fail = `low_res:${Math.min(width, height)}`;
          } else {
            // ★ 2026-10-13 알파 비율 — 배경째 돌아온 누끼(0.85 초과)·제품이 거의 없는 누끼(0.08 미만)는 실패(접수 ④)
            lastAlpha = await cutoutOpaqueRatio(fs.readFileSync(cut.absPath));
            if (!cutoutAlphaOk(lastAlpha, 'rembg')) {
              skippedReason = '누끼가 배경째 나와 해당 이미지는 누끼로 쓰지 않았습니다.';
              fail = `alpha:${(lastAlpha ?? 0).toFixed(2)}`;
            } else {
              writeTempMeta(ctx.companyId, cut.tempId, { kind: 'cutout', ext: 'png', mime: 'image/png', width, height });
              cutout = { base64: fs.readFileSync(cut.absPath).toString('base64'), mime: 'image/png' };
              cutoutPath = cut.absPath;
              cutoutSource = 'rembg';
            }
          }
        }
      }
      if (cutout) { cutoutFrom = srcUrl; skippedReason = null; break; }
      if (!firstFail) firstFail = fail;
      console.log('[sales-outreach] 누끼 후보 건너뜀(다음 후보):', input.jobId, srcUrl.slice(0, 120), skippedReason);
      // ★ 2026-10-13 누끼는 못 땄지만 사진은 있다 → 사진 카드 입장(설계서 C · 명목 캔버스로 생성 전에 판정 · 회의론자 c).
      //   첫 통과분만 기억하고 상품 사본은 누끼를 계속 찾는다. 사람이 정한 원천이 통과하면 그 자리에서 멈춘다(회의론자 b).
      if (img && !card && fail && fail !== 'download' && !fail.startsWith('person')) {
        // 기존 종류 판정이 알파 여부보다 앞선다(판정 없는 알파 PNG 만 제품으로 본다) · 입장 전 회전·trim 정규화 → 게이트·합성이 같은 버퍼·치수(Codex 1R)
        const judge = cardKinds[srcUrl] || (isAlphaPng ? { kind: 'product' as const, text: false } : null);
        const admit = photoCardAdmit(judge, personJudge);
        const norm = admit.ok ? await normalizePhotoForCard(img.buffer) : null;
        const nominal = OUTREACH_CANVAS_NOMINAL.top;
        const rect = norm ? photoCardRect(nominal.width, nominal.height, 'top', norm.width, norm.height) : null;
        if (admit.ok && norm && rect) {
          card = { buffer: norm.buffer, from: srcUrl, width: norm.width, height: norm.height, reason: fail };
          if (designated.has(srcUrl)) break;
        } else if (!cardFail) {
          cardFail = admit.ok ? `card_small:${norm ? Math.min(norm.width, norm.height) : 0}` : admit.reason;
        }
      }
    }

    // ★ S3 문구 3칸(원문 대조본만 · 숫자·혜택어 0) — 프롬프트에는 문구를 넘기지 않고(배경만 생성 · 상단 문구 구역 확보) 서버 합성이 코드로 찍는다(오철자 0 · 잠금이 못 보는 면에 글자를 코드가 보증)
    const posterTexts = buildOutreachPosterTexts({
      companyName: input.companyName, industry: input.industry, eventQuote: input.eventQuote || null, eventQuotes: input.eventQuotes, products: input.products || [], siteTitle: input.siteTitle || null,
    });
    const fontPath = outreachPosterFontPath();
    // ★ 2026-10-13 최소 품질 — 주인공 확정(생성 전 · 템플릿 분기와 진열면 지시가 이 값을 쓴다). 카드는 명목 캔버스로 이미 통과했다.
    const subject: HeroSubject = cutout ? 'cutout' : card ? 'photo_card' : 'none';
    const hasSubject = subject !== 'none';
    if (subject === 'photo_card') skippedReason = null;   // 사진은 썼다(카드) — 사유는 heroRung.reasonText 가 말한다
    // ★ 2026-10-09 R1·R2 템플릿 = 판단 순위[regenSeq] 하나(재시도·배너도 같은 것 · 옛 seedSuffix 로 다른 템플릿을 뽑던 경로 제거)
    // ★ 2026-10-13 사진 카드도 제품 순위(세부 카테고리 유지 · 카드가 제품 자리를 맡는다 · 설계서 E)
    const template = templateFromRank(input.templateRank, hasSubject ? 'product' : 'event', input.regenSeq || 0,
      () => pickTemplate(input.industry, `${input.jobId}:${input.regenSeq || 0}`, hasSubject));
    // ★ R5 장면의 소품·제품 자리 문장을 지운 판(우리 "no props" 지시와 부딪히지 않게)
    const scaffold = stripScaffoldProps(template.scaffold);
    const preset = resolvePreset('poster');
    const buildPrompt = () => buildPosterPrompt({
      template,
      scaffold,
      preset,
      texts: {},
      // 배경만 생성 — 제품은 서버 합성(누끼·카드가 있으면 빈 진열면을 요구하고, 없으면 상품 0)
      hasProduct: false,
      userHint: posterStyleHint(input.brandColor || null, false, hasSubject),
      textPosition: 'top',
    });
    const backdropColors = codeBackdropColors(input.brandColor || null, template.accent || null);
    const lastAiDims: Record<'top' | 'bottom', { width: number; height: number } | null> = { top: null, bottom: null };
    /** 이 판(zone)에 카드를 얹는가 — 명목 캔버스 게이트(생성 전 · 실측 캔버스에서는 크기만 다시 잰다) */
    const cardFor = (zone: 'top' | 'bottom') => (card && !cutoutPath && photoCardRect(OUTREACH_CANVAS_NOMINAL[zone].width, OUTREACH_CANVAS_NOMINAL[zone].height, zone, card.width, card.height) ? card : null);

    // ★ 2026-09-10 제품은 모델에게 맡기지 않는다 — 배경만 생성(누끼 미첨부 · 빈 진열면 요구)하고 서버가 누끼 PNG 를 픽셀 그대로 얹는다(라벨 글자 보존 · 지어낸 제품 0).
    //   유출 검사(숫자)는 배경에만 한다(제품 라벨의 "50ml" 는 사실이지 유출이 아니다).
    // ★ 2026-10-13 포스터·배너가 같은 합성 함수를 쓴다(설계서 D·G). bg='code' 면 sharp 그라데이션(AI 0). 카드는 sharp 가 배경에 먼저 얹고 글자만 compose 가 찍는다.
    //   돌려주는 bgPath 는 언제나 생성(또는 코드) 배경 원본이다 — 유출 검사는 그 파일만 본다(sharp 중간본 아님).
    type Made = { absPath: string; tempId: string; composed: { width: number; height: number; bytes: number }; bgPath: string; ink: PosterInk; bg: HeroBg; inkStd: number | null; cardRect: PhotoCardRect | null };
    const renderComposite = async (zone: 'top' | 'bottom', zonePreset: ReturnType<typeof resolvePreset>, prompt: string, bgSource: HeroBg): Promise<Made> => {
      let bgPath: string;
      if (bgSource === 'ai') {
        const poster = await generatePosterWithRetry(() => generatePoster(prompt, zonePreset, null), input.jobId);
        const posterExt = poster.mime.includes('png') ? 'png' : 'jpeg';
        const posterTempId = writeTempBuffer(ctx.companyId, Buffer.from(poster.base64, 'base64'),
          { kind: 'poster', ext: posterExt, mime: poster.mime, prompt, presetKey: zone === 'top' ? 'poster' : 'email-hero', channelSpec: zone === 'top' ? 'poster' : 'email', width: null, height: null });
        const posterFile = findTempFile(ctx.companyId, posterTempId);
        if (!posterFile) throw new Error('포스터 임시 저장에 실패했습니다.');
        bgPath = posterFile.absPath;
        const dims = readImageSize(fs.readFileSync(bgPath));
        if (dims) lastAiDims[zone] = dims;
      } else {
        const dims = lastAiDims[zone] || OUTREACH_CANVAS_NOMINAL[zone];
        const png = await codeBackdrop(dims.width, dims.height, backdropColors);
        const bgTempId = writeTempBuffer(ctx.companyId, png, { kind: 'background', ext: 'png', mime: 'image/png', width: dims.width, height: dims.height });
        const bgFile = findTempFile(ctx.companyId, bgTempId);
        if (!bgFile) throw new Error('포스터 임시 저장에 실패했습니다.');
        bgPath = bgFile.absPath;
      }
      // ★ 2026-09-15 B-0915-4 글자 띠 밝기 실측 → 어두우면 흰 글자 + 그림자(측정 실패 = 현행) · 카드는 띠 밖이라 배경 원본에 잰다
      const stats = await measurePosterInkStats(bgPath, zone);
      const ink = posterInkFor(stats ? stats.mean : null);
      let composeBg = bgPath;
      let cardRect: PhotoCardRect | null = null;
      const zoneCard = cardFor(zone);
      if (zoneCard) {
        const dims = readImageSize(fs.readFileSync(bgPath)) || OUTREACH_CANVAS_NOMINAL[zone];
        cardRect = photoCardRect(dims.width, dims.height, zone, zoneCard.width, zoneCard.height, { gate: false });
        if (cardRect) {
          const framed = await framePhotoCard(fs.readFileSync(bgPath), zoneCard.buffer, cardRect, dims.width, dims.height);
          const framedId = writeTempBuffer(ctx.companyId, framed, { kind: 'composite', ext: 'png', mime: 'image/png', width: dims.width, height: dims.height });
          const framedFile = findTempFile(ctx.companyId, framedId);
          if (!framedFile) throw new Error('포스터 임시 저장에 실패했습니다.');
          composeBg = framedFile.absPath;
        }
      }
      // 이메일 삽입은 JPEG만(알파 PNG 직삽 금지 — 다크 클라이언트 흰 프린지·용량) · 문구는 서버 타이포(코드 보증)
      const out = allocTempPath(ctx.companyId, 'jpeg');
      const composed = await composeImage({
        bgPath: composeBg, cutoutPath: cutoutPath, layout: cutoutPath ? (zone === 'top' ? OUTREACH_POSTER_CUTOUT_LAYOUT : OUTREACH_BANNER_CUTOUT_LAYOUT) : null, outPath: out.absPath, format: 'jpeg',
        typography: buildPosterTypography(posterTexts, { brandColor: input.brandColor || null, zone, fontPath, ink }),
      });
      writeTempMeta(ctx.companyId, out.tempId, { kind: 'composite', ext: 'jpeg', mime: 'image/jpeg', width: composed.width, height: composed.height });
      return { absPath: out.absPath, tempId: out.tempId, composed, bgPath, ink, bg: bgSource, inkStd: stats ? stats.std : null, cardRect };
    };
    /** 생성 실패를 코드 배경으로 받는가 — 스튜디오 미준비만 그대로 던진다(코드 배경도 compose 가 필요하다) */
    const codeFallbackFor = (err: unknown): boolean => err instanceof StudioError && err.code !== 'STUDIO_NOT_READY';

    let posterBgReason: string | null = null;
    let made: Made;
    try {
      made = await renderComposite('top', preset, buildPrompt(), 'ai');
    } catch (err: any) {
      if (!codeFallbackFor(err)) throw err;
      // ★ 2026-10-13 배경 생성 최종 실패(세이프티 거부 · 재시도 소진)도 포스터를 버리지 않는다 → 코드 배경(옛 = studio_error → 히어로 홈 배너)
      console.log('[sales-outreach] 포스터 배경 생성 실패 → 코드 배경으로:', input.jobId, err?.message);
      posterBgReason = 'bg_failed';
      made = await renderComposite('top', preset, '', 'code');
    }
    // ★ S3 유출 검사(1순위 숫자·%·원) — 배경에 걸리면 배경만 1회 다시 만든다(기존 재생성 상한과 별개 · 자동 1회) · 코드 배경은 숫자가 생길 수 없어 검사하지 않는다
    let posterScore: PosterScore | null = null;
    let posterRegenerated = false;
    // 검사 자체의 장애(파일 읽기 · 채점 불가)만 삼킨다 — 합성·저장 오류는 전파한다(Codex 1R: 숫자가 검출된 포스터가 코드 배경 실패 뒤 그대로 발행되던 구멍)
    const scoreBg = async (p: string): Promise<PosterScore | null> => {
      try { return await scoreOutreachPoster(fs.readFileSync(p).toString('base64'), 'image/jpeg'); } catch (err: any) { console.log('[sales-outreach] 포스터 유출 검사 건너뜀:', err?.message); return null; }
    };
    if (made.bg === 'ai') {
      posterScore = await scoreBg(made.bgPath);
      if (posterScore?.digits === true) {
        posterRegenerated = true;
        let retry: Made | null = null;
        try {
          retry = await renderComposite('top', preset, buildPrompt(), 'ai');
        } catch (err: any) {
          if (!codeFallbackFor(err)) throw err;
          console.log('[sales-outreach] 포스터 배경 재생성 실패 → 코드 배경으로:', input.jobId, err?.message);
        }
        const again = retry ? await scoreBg(retry.bgPath) : null;
        if (retry && again && again.digits !== true) {
          made = retry;
          posterScore = again;
        } else {
          // ★ 2026-10-13 다시 그려도 숫자가 남으면(또는 다시 그리지 못하면) 포스터를 버리지 않고 코드 배경으로(옛 R2 = throw → url null → 히어로 홈 배너 사본 · 숫자 검사 없는 배너가 실렸다)
          //   코드 배경 합성이 실패하면 그대로 던진다(url null) — 숫자가 검출된 포스터는 발행하지 않는다.
          console.log('[sales-outreach] 포스터 배경 숫자 2회 → 코드 배경으로:', input.jobId);
          if (again) posterScore = again;
          posterBgReason = retry ? 'digits_twice' : 'bg_failed';
          made = await renderComposite('top', preset, '', 'code');
        }
      }
    }
    const moved = moveTempToPermanent(ctx.companyId, made.tempId);
    if (!moved) throw new Error('이미지 저장에 실패했습니다.');

    // ★ S3 16:9 배너 — 실측 배너 0장일 때만(첫 화면 폴백 · 이메일 히어로) · 실패는 격리(포스터 결과에 영향 0)
    let bannerUrl: string | null = null;
    let bannerSize: { width: number; height: number } | null = null;
    let bannerInk: PosterInk | null = null;
    let bannerMade: Made | null = null;
    let bannerBgReason: string | null = null;
    if (input.wantBanner) {
      try {
        const bPreset = resolvePreset('email-hero');
        // ★ 2026-09-10 배너도 배경만 생성 + 서버 합성(제품 오른쪽 · 문구 아래) · ★ 2026-10-09 R2 포스터와 같은 템플릿
        const bPrompt = buildPosterPrompt({ template, scaffold, preset: bPreset, texts: {}, hasProduct: false, userHint: posterStyleHint(input.brandColor || null, false, hasSubject), textPosition: 'bottom' });
        let b: Made;
        try {
          b = await renderComposite('bottom', bPreset, bPrompt, 'ai');
        } catch (err: any) {
          if (!codeFallbackFor(err)) throw err;
          bannerBgReason = 'bg_failed';
          b = await renderComposite('bottom', bPreset, '', 'code');
        }
        const bMoved = moveTempToPermanent(ctx.companyId, b.tempId);
        if (bMoved) { bannerUrl = PUBLIC_BASE + bMoved.url; bannerSize = { width: b.composed.width, height: b.composed.height }; bannerInk = b.ink; bannerMade = b; }
      } catch (err: any) {
        console.log('[sales-outreach] 16:9 배너 생성 실패(격리):', err?.message);
      }
    }

    // ★ 2026-10-13 단 기록(설계서 H) — 사유 = 카드 입장 실패 사유 → 첫 후보 누끼 실패 사유 · 배경 사유는 뒤에 붙인다
    const rungPart = (m: Made, zone: 'top' | 'bottom', bgReason: string | null): HeroRungPart => {
      const zoneSubject: HeroSubject = cutout ? 'cutout' : (cardFor(zone) ? 'photo_card' : 'none');
      const subjectReason = zoneSubject === 'cutout' ? null
        : zoneSubject === 'photo_card' ? (card ? card.reason : null)
          : (card ? `card_small:${Math.min(card.width, card.height)}` : (cardFail || firstFail));
      const reason = [subjectReason, bgReason].filter(Boolean).join('|') || null;
      return {
        subject: zoneSubject, bg: m.bg,
        from: zoneSubject === 'cutout' ? cutoutFrom : zoneSubject === 'photo_card' && card ? card.from : null,
        scale: m.cardRect ? Number(m.cardRect.scale.toFixed(3)) : null,
        shortPx: m.cardRect ? m.cardRect.shortPx : null,
        alpha: lastAlpha === null ? null : Number(lastAlpha.toFixed(3)),
        reason,
        reasonText: heroRungReasonText(zoneSubject, m.bg, reason),
        label: heroRungLabel(zoneSubject, m.bg),
        bytes: Number.isFinite(m.composed.bytes) ? m.composed.bytes : null,
        inkStd: m.inkStd === null ? null : Number(m.inkStd.toFixed(1)),
      };
    };
    const posterPart = rungPart(made, 'top', posterBgReason);
    const heroRung: HeroRung = {
      poster: posterPart,
      banner: bannerMade ? rungPart(bannerMade, 'bottom', bannerBgReason) : null,
      floor: posterFloorOf({ subject: posterPart.subject, bg: made.bg, title: posterTexts.title, companyName: input.companyName, digits: posterScore?.digits ?? null, fontPath }),
    };

    return {
      publicUrl: PUBLIC_BASE + moved.url,
      usedCutout: !!cutout,
      personJudge,
      skippedReason,
      width: made.composed.width,
      height: made.composed.height,
      templateId: template.id,
      category: template.category,
      kind: template.kind === 'event' ? 'event' : 'product',
      posterTexts,
      cutoutSource,
      cutoutFrom,
      cutoutMode: cutoutPath ? 'server_compose' : null,
      posterScore,
      posterRegenerated,
      bannerUrl,
      bannerSize,
      posterInk: made.ink,
      bannerInk,
      heroRung,
    };
  }
}

// ===== placeholder 계수 (★ A-7 세는 곳은 이 함수 하나 — 게이트·화면은 숫자만 읽는다) =====

export function countBenefitPlaceholders(text: string | null | undefined): number {
  const s = String(text || '');
  if (!s) return 0;
  return s.split(BENEFIT_PLACEHOLDER).length - 1;
}

// ===== DM·브랜드 이메일 섹션 생성 (★0905 샘플 few-shot · 재료 용량 · 규칙) =====

export interface OutreachGenInput {
  companyName: string;
  industry: string | null;
  homepageUrl: string;
  siteTitle: string | null;
  /** 프롬프트 재료(면허 밖 혜택 자리를 지운 본문 · 최대 6000) */
  material: string;
  /** 담당자 추가 정보(사람이 쓴 사실 · 인용 면허 없음) */
  extraNotes?: string | null;
  products: Array<Pick<OutreachProduct, 'name' | 'price' | 'discount_price'>>;
  /** 실측 통과 갤러리 이미지 수 */
  galleryCount: number;
  /** 참조 골격이 준 구성 순서 힌트(없으면 예시 리듬) */
  skeletonTypes?: readonly string[] | null;
  /** ★ 2026-09-06(2) 홈페이지 배너 문구(정리본) — 갤러리 앞 설명 카드는 이 목록 안에서만 */
  bannerCaptions?: readonly string[] | null;
  /** ★ v3 입구(필수 · 설계서 §7-2) — 아웃리치 = gallery 0 계약 · 고객 = 현행 계약. 옛 테스트 호출(값 없음)은 customer 로 읽힌다. */
  entry: EngineEntry;
  /** ★ v3 행사 카드(제목·기간 원문 · ≤3) — 프롬프트 [진행 중 행사] 블록(이 안의 말만) */
  eventCards?: readonly EngineEventCard[] | null;
}

// ===== ★ 2026-09-06(2) 배너 문구(alt) 정리 — 갤러리 캡션·설명 카드의 사실 원천(순수) =====

const BANNER_ALT_NOISE_RE = /^(main|top|sub|pc|mobile|mo|banner|bnr|slide|img|image|visual|kv|배너|메인|비주얼|슬라이드|이미지|사진)?[\s_\-\d.]*$|\.(jpe?g|png|webp|gif|svg)$|^(banner|bnr|slide|img|kv|main)[\s_\-\d]*$/i;

/** alt 원문 → 캡션 정리본. 4자 미만 · 파일명 · "배너1"류 · 업체명 단독 · 글자(한글·영문) 없음 = null. 60자 상한. */
export function cleanBannerCaption(raw: string | null | undefined, companyName?: string): string | null {
  const t = String(raw || '').replace(/\s+/g, ' ').replace(/[\u200b\u00a0]/g, ' ').trim();
  if (!t || t.length < 4 || t.length > 200) return null;
  if (BANNER_ALT_NOISE_RE.test(t)) return null;
  // 잡음 낱말·숫자만으로 이뤄진 문구("메인 비주얼 2")도 버린다
  if (t.split(/[\s_\-.]+/).filter(Boolean).every((w) => /^(main|top|sub|pc|mobile|mo|banner|bnr|slide|img|image|visual|kv|배너|메인|비주얼|슬라이드|이미지|사진|\d+)$/i.test(w))) return null;
  if (!/[가-힣A-Za-z]{2,}/.test(t)) return null;
  if (companyName && t.replace(/\s+/g, '') === String(companyName).replace(/\s+/g, '')) return null;
  return t.slice(0, 60).replace(/[\s.·!。:]+$/g, '').trim() || null;
}

/** 크롤 재료 v2(materials.banners[{url, alt}]) → url → alt 사전(수집 단계 입력) */
export function bannerAltMapOf(materials: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const banners = (materials as any)?.banners;
  if (!Array.isArray(banners)) return out;
  for (const b of banners) {
    const url = String(b?.url || '').trim();
    const alt = String(b?.alt || '').trim();
    if (url && alt && !out[url]) out[url] = alt;
  }
  return out;
}

/** 사용자 메시지(순수) — 재료 블록 + 재료 용량. */
export function buildOutreachMaterialBlock(i: OutreachGenInput, want: string, channel: 'DM' | 'EMAIL'): string {
  // 상품 묶음 = 한 묶음에 최대 6개(직원 실물 = 6개 카드 스와이프) · 8개 이상일 때만 2묶음 · 갤러리 = 배너 2장씩(히어로 1장 제외)
  // ★ v3 아웃리치 DM 은 gallery 0(이미지 블록은 코드가 행사 카드로 세운다) · 상품 6개 = 2+4 두 묶음(설계서 §5-3)
  const isOutreachDm = i.entry === 'outreach' && channel === 'DM';
  const carousels = isOutreachDm
    ? (i.products.length >= 6 ? 2 : i.products.length >= 2 ? 1 : 0)
    : (i.products.length >= 8 ? 2 : i.products.length >= 2 ? 1 : 0);
  const perGallery = channel === 'DM' ? 2 : 2;
  const galleries = isOutreachDm ? 0 : Math.min(2, Math.floor(Math.max(0, i.galleryCount - 1) / perGallery));
  const hasDiscount = i.products.some((p) => p.discount_price);
  const fmt = (n: number | null) => (n === null || n === undefined ? '' : `${Number(n).toLocaleString()}원`);
  const cards = (i.eventCards || []).filter((c) => c && String(c.title || '').trim());
  return [
    `[대상 업체] ${i.companyName} (업종: ${industryLabel(i.industry)}) · 홈페이지: ${i.homepageUrl}${i.siteTitle ? ` · 사이트 제목: ${i.siteTitle}` : ''}`,
    cards.length
      ? `[진행 중 행사 ${cards.length}건 · 홈페이지 이벤트 목록의 제목·기간 원문 · hero 와 text_card 는 이 안의 말만 · 순서 = 이 순서]\n${cards.map((c, n) => `${n + 1}. ${c.title}${c.periodRaw ? ` (기간: ${c.periodRaw})` : ''}`).join('\n')}`
      : '',
    `[홈페이지에서 읽은 내용]\n${(i.material || '').slice(0, 6000)}`,
    i.extraNotes ? `[담당자 추가 정보]\n${i.extraNotes.slice(0, 2000)}` : '',
    i.products.length
      ? `[수집한 상품 ${i.products.length}개 · 이름은 이 목록에서만]\n${i.products.map((p, n) => `${n + 1}. ${p.name} (${p.discount_price ? `${fmt(p.discount_price)} · 정가 ${fmt(p.price)}` : fmt(p.price)})`).join('\n')}`
      : '[수집한 상품] 없음(product_carousel은 넣지 마라)',
    isOutreachDm
      ? `[재료 용량] 이미지 블록(gallery)은 넣지 마라: 행사 배너·상품 사진은 코드가 채운다 · 상품 ${i.products.length}개 → product_carousel 최대 ${carousels}개(2개 이상일 때 · 첫 묶음 2개 · 둘째 묶음 4개) · cta는 2~3개(첫 상품 묶음 뒤 1개 · 마지막 1개) · ${hasDiscount ? '상품에 혜택가가 있다' : '상품 혜택가를 확보하지 못했다: 할인율·최대혜택 같은 표현을 헤드라인에 쓰지 마라'}`
      : `[재료 용량] 실측 통과 이미지 ${i.galleryCount}장 → gallery 최대 ${galleries}개 · 상품 ${i.products.length}개 → product_carousel 최대 ${carousels}개(각 2개 이상 · 한 묶음 최대 6개) · cta는 2~3개(첫 상품 묶음 뒤 1개 · 마지막 1개) · ${hasDiscount ? '상품에 혜택가가 있다' : '상품 혜택가를 확보하지 못했다: 할인율·최대혜택 같은 표현을 헤드라인에 쓰지 마라'}`,
    i.bannerCaptions && i.bannerCaptions.length
      ? `[배너 문구 · 홈페이지 배너에 적힌 글 그대로 · gallery 바로 앞 text_card 의 headline·body 는 이 안의 말과 홈페이지 본문에서만]\n${i.bannerCaptions.map((c, n) => `${n + 1}. ${c}`).join('\n')}`
      : '',
    i.skeletonTypes && i.skeletonTypes.length ? `[참고 구성 순서] ${i.skeletonTypes.join(' → ')} (재료가 없는 섹션은 빼도 된다)` : '',
    want,
  ].filter(Boolean).join('\n\n');
}

export interface SectionsPrompt { system: string; user: string; exemplars: { picked: number; total: number } }

/** DM 프롬프트(순수). source 미지정 = seed. exemplars.picked = 실제로 실린 예시 수(근거 문구는 이 값). */
export function buildDmSectionsPrompt(i: OutreachGenInput, source?: ExemplarSource): SectionsPrompt {
  const ex = pickOutreachExemplarsDetail('DM', i.industry, source ? { source } : undefined);
  const system = [
    '너는 국내 브랜드의 모바일 DM(모바일 랜딩 페이지) 기획자다. 아래 예시는 실제 마케터가 만든 실물의 구성과 문구다(브랜드·상품·혜택·링크는 〔〕로 가려져 있다).',
    // ★ v3 입구별 계약 — 아웃리치 = gallery 0(코드가 행사 카드로 이미지 블록을 세운다) · 고객 = 현행
    dmSectionContract(i.entry),
    OUTREACH_GENERATION_RULES,
    '[출력] {"sections":[{"type":"header","props":{...}}, ...]} · 섹션 7~11개 · 순서는 예시의 리듬을 따르되 재료가 없는 섹션은 넣지 않는다.',
    ex.text ? `[예시]\n${ex.text}` : '',
  ].filter(Boolean).join('\n\n');
  return { system, user: buildOutreachMaterialBlock(i, '위 업체의 모바일 DM 섹션 구성을 JSON으로 설계하라.', 'DM'), exemplars: { picked: ex.picked, total: ex.total } };
}

/** 브랜드 이메일 프롬프트(순수). source 미지정 = seed. */
export function buildEmailSectionsPrompt(i: OutreachGenInput, source?: ExemplarSource): SectionsPrompt {
  const ex = pickOutreachExemplarsDetail('EMAIL', i.industry, source ? { source } : undefined);
  const system = [
    '너는 국내 브랜드의 비주얼 이메일 기획자다. 아래 예시는 실제 마케터가 만든 실물의 블록 구성·제목·문구다(브랜드·상품·혜택·링크는 〔〕로 가려져 있다).',
    OUTREACH_EMAIL_SECTION_CONTRACT,
    OUTREACH_GENERATION_RULES,
    '[출력] {"subject":"제목(30자 이내)","preheader":"수신함 미리보기(40자 이내)","sections":[{"type":"header","props":{...}}, ...]} · 블록 6~10개 · header로 시작.',
    ex.text ? `[예시]\n${ex.text}` : '',
  ].filter(Boolean).join('\n\n');
  return { system, user: buildOutreachMaterialBlock(i, '위 업체의 이메일 블록 구성과 제목을 JSON으로 설계하라.', 'EMAIL'), exemplars: { picked: ex.picked, total: ex.total } };
}

function mkSection(type: string, props: Record<string, unknown>, order: number, idPrefix: string): Section {
  return {
    id: `${idPrefix}-${order}-${type}`,
    type,
    order,
    visible: true,
    props: { ...((getDefaultProps(type as SectionType) as unknown as Record<string, unknown>) || {}), ...props },
  } as unknown as Section;
}

/** AI 응답 JSON → 허용 타입만 남긴 Section[] (순수). */
export function sectionsFromAiJson(json: unknown, allowedTypes: readonly string[], idPrefix: string): Section[] {
  const list = Array.isArray((json as any)?.sections) ? (json as any).sections : [];
  return list
    .filter((s: any) => s && typeof s === 'object' && allowedTypes.includes(String(s.type)))
    .map((s: any, i: number) => mkSection(String(s.type), (s.props && typeof s.props === 'object') ? s.props : {}, i, idPrefix));
}

export async function generateSections(prompt: { system: string; user: string }, allowedTypes: readonly string[], source: string, idPrefix: string): Promise<{ sections: Section[]; raw: any }> {
  const text = await callOutreachAi({
    system: prompt.system,
    userMessage: prompt.user,
    maxTokens: 3500,
    temperature: 0.6,
    source,
  });
  const raw = extractJson<any>(text);
  const sections = sectionsFromAiJson(raw, allowedTypes, idPrefix);
  if (sections.length === 0) throw new Error('AI가 섹션을 돌려주지 않았습니다.');
  return { sections, raw };
}

// ===== 재료 채우기 (순수) =====

export interface OutreachFillImage { url: string; width?: number; height?: number; /** 배너 문구 정리본(캡션) */ alt?: string; /** ★ v3 고객 재료 카드 묶음(행사별 이미지) */ group?: string }

export interface OutreachFillMedia {
  posterUrl: string | null;
  /** ★ 2026-09-06 S3 실측 배너가 0장일 때만 만든 16:9 생성 배너(히어로 폴백 · 갤러리가 있으면 쓰지 않는다) */
  bannerUrl?: string | null;
  bannerSize?: { width: number; height: number } | null;
  /** 포스터 실측 크기(갤러리 두 번째 비주얼 · 비율 표) */
  posterSize?: { width: number; height: number } | null;
  /** ★ 2026-09-06(2) 포스터 캡션(3칸 title · 숫자 0) · 면허 인용(캡션 혜택 차단 기준 · 없으면 '') */
  posterCaption?: string | null;
  licensedQuote?: string;
  /** ★ 0905(5) 헤더 로고 사본 URL(없으면 브랜드명 글자만) */
  logoUrl?: string | null;
  /** ★ v3 행사 카드(선택 순서 · ≤3 · bannerUrl 은 사본) — 아웃리치 entry 에서 hero·text_card+cta 의 원천 */
  eventCards?: EngineEventCard[] | null;
  /** 실측 통과 사본(폭·높이 동승 — 비율 군 분류·룩 배정에 쓴다). 문자열 배열도 받는다(비율 미상 = square 취급). */
  gallery: Array<OutreachFillImage | string>;
  products: OutreachProduct[];
  ctaLinks: Record<string, string>;
  homepageUrl: string;
  legal: { legal: string | null; csPhone: string | null } | null;
  companyName: string;
}

const toFillImage = (x: OutreachFillImage | string): OutreachFillImage => (typeof x === 'string' ? { url: x } : x);

/** 갤러리 이미지 링크(수렴안 C2-1) — 코너 딥링크(기획전·이벤트·컬렉션·신상·베스트·룩북·세일 순) 없으면 홈. 두 렌더러가 link_url을 이미 읽는다. */
const GALLERY_LINK_KEYS: readonly string[] = ['기획전', '이벤트', '컬렉션', '신상', '베스트', '룩북', '세일'];
export function galleryLinkOf(media: Pick<OutreachFillMedia, 'ctaLinks' | 'homepageUrl'>): string {
  for (const k of GALLERY_LINK_KEYS) if (media.ctaLinks[k]) return media.ctaLinks[k];
  return media.homepageUrl;
}

/**
 * CTA 채우기 — 라벨 키워드 → 딥링크, 없으면 홈. ★ 0905(3) C2-2 같은 URL 재바인딩: 앞 CTA(또는 같은 CTA의 앞 버튼)가 이미 쓴 URL이면
 * 남은 딥링크로 바꾸고, 남은 것이 없으면 그 버튼을 뺀다(섹션은 남긴다 · cta는 ALWAYS_KEEP). 첫 버튼은 중복이어도 남긴다(빈 CTA 금지).
 */
function fillCta(buttons: unknown, media: OutreachFillMedia, maxLabel: number, used: Set<string>): Array<{ label: string; url: string; style: string }> {
  const list = Array.isArray(buttons) && buttons.length ? buttons : [{ label: '자세히 보기' }];
  const out: Array<{ label: string; url: string; style: string }> = [];
  for (const b of list.slice(0, 2)) {
    const label = String((b as any)?.label || '자세히 보기').slice(0, maxLabel);
    const kw = OUTREACH_CTA_KEYWORDS.find((k) => label.includes(k));
    const deep = kw ? media.ctaLinks[kw] || null : null;
    let url = deep || media.homepageUrl;
    let finalLabel = deep || !kw ? label : `${media.companyName} 바로가기`.slice(0, maxLabel);
    if (used.has(url)) {
      const alt = Object.entries(media.ctaLinks).find(([, u]) => !!u && !used.has(u));
      if (alt) { url = alt[1]; finalLabel = `${alt[0]} 보기`.slice(0, maxLabel); }
      else if (!used.has(media.homepageUrl)) { url = media.homepageUrl; finalLabel = `${media.companyName} 바로가기`.slice(0, maxLabel); }
      else if (out.length > 0) continue;
    }
    used.add(url);
    out.push({ label: finalLabel, url, style: 'primary' });
  }
  return out;
}

export function toProductItems(ps: OutreachProduct[]) {
  return ps.map((x) => ({
    image_url: x.image_url, name: x.name, price: x.price || 0,
    // 할인가는 정가보다 낮을 때만(같으면 같은 가격이 두 번 찍힌다 · 이니스프리 첫 실측)
    ...(x.discount_price && x.price && x.discount_price < x.price ? { discount_price: x.discount_price } : {}),
    // ★ 2026-09-06 S2 카드 원문에 있던 할인율(문자열)만 — 렌더러 computeDmDiscountRate 가 수동값 우선 · 없으면 가격 쌍으로 계산(공용 규칙 그대로)
    // ★ v3 정정(이니스프리 첫 실측 "28% 19,200원 19,200원"): 할인가 쌍이 없는 상품에 목록 할인율만 덧입히면 같은 가격이 두 번 찍힌다 → 할인가가 있을 때만
    ...(x.discount_price && x.price && x.discount_price < x.price && typeof x.discount_rate === 'number' && x.discount_rate > 0 && x.discount_rate < 100 ? { discount_rate: x.discount_rate } : {}),
    link_url: x.link_url,
  }));
}

/**
 * ★ 2026-09-05 DM·이메일 재료 채우기(순수) — header 업체명 · hero 이미지(DM = 포스터 → 가로형 갤러리 → 첫 장 · EMAIL = 가로형 갤러리 → 첫 장 → 포스터) ·
 * 갤러리(같은 비율 군끼리 · 묶음마다 다른 사진 · link_url · 2장 미만이면 비움) · 상품 묶음(3개씩 · 2개 미만이면 비움) · CTA 딥링크(같은 URL 재바인딩) ·
 * countdown 날짜 형식 검증 · footer 법정 표기. 비운 자리는 prune이 지운다.
 * 이미지 원천 = 우리 생성 이미지 + 실측 통과 사본(불변 11 개정 A-10b · 인물 판정은 선택 이미지에만).
 */
export function fillOutreachDmMedia(
  sections: readonly Section[],
  media: OutreachFillMedia,
  channel: 'DM' | 'EMAIL',
  /** ★ v3 입구(마지막 인자 · 기본 customer = 옛 3인자 호출 무변경) — outreach 는 gallery 0 · 행사 카드 → hero/text_card+cta */
  entry: EngineEntry = 'customer',
): { sections: Section[]; filled: number } {
  if (entry === 'outreach') return fillOutreachDmMediaV3(sections, media, channel);
  // ★ v3 고객 입구에 행사 카드가 있으면(설계서 §10) 같은 표준으로 짜고, 카드에 묶인 나머지 이미지는 카드 제목을 캡션으로 단 갤러리로 뒤따른다(고객 계약은 gallery 허용)
  if (Array.isArray(media.eventCards) && media.eventCards.length > 0) return fillOutreachDmMediaV3(sections, media, channel, { groupGallery: true });
  const galleryAll = (media.gallery || []).map(toFillImage);
  // ★ S3 실측 배너 0장 → 생성 배너(16:9)가 첫 화면(히어로)을 맡는다 · 배너가 있으면 생성물은 뒤로(불변 26 히어로 = 실물 우선)
  if (galleryAll.length === 0 && media.bannerUrl) galleryAll.push({ url: media.bannerUrl, ...(media.bannerSize || {}) });
  // ★ 0905(5) 히어로 = 홈 첫 배너(그 브랜드 디자이너의 실물 · 문서 순서 첫 장) → 없으면 포스터 → 상품. 포스터는 두 번째 비주얼(첫 갤러리 첫 장).
  const heroImage = galleryAll[0]?.url || media.posterUrl || media.products[0]?.image_url || '';
  const remaining: OutreachFillImage[] = galleryAll.filter((g) => g.url !== heroImage);
  // ★ 2026-09-06(2) 포스터(3:4)는 16:9 배너 갤러리에 섞지 않는다 — hero 가 있으면 그 다음 자기 블록(캡션 1줄)으로 코드가 넣는다(아래 posterBlock) · hero 가 없는 조각이면 옛 자리(첫 갤러리 첫 장)
  const posterAsBlock = !!media.posterUrl && heroImage !== media.posterUrl && sections.some((s) => s && typeof s === 'object' && s.type === 'hero');
  if (media.posterUrl && heroImage !== media.posterUrl && !posterAsBlock) remaining.unshift({ url: media.posterUrl, ...(media.posterSize || {}) });
  const quoteForCaption = media.licensedQuote || '';
  const captionOf = (alt: string | null | undefined): string | null => {
    const c = cleanBannerCaption(alt, media.companyName);
    if (!c) return null;
    const t = stripUnlicensedQuoteBenefits(c, quoteForCaption);
    // ★ 2026-10-24 ② 효능 캡션도 버린다(혜택과 같은 근거 · 캡션 없음 = 지금 대체값)
    return t.includes(BENEFIT_PLACEHOLDER) || claimsInventedEfficacy(t, quoteForCaption) ? null : t.trim() || null;
  };
  // 갤러리 = 배너 통째 목록(list_1xN)이라 비율 군 분류가 필요 없다 — 문서 순서대로 잘라 넣는다(2장 미만이면 비움)
  const takeGallery = (n: number): OutreachFillImage[] => (remaining.length >= 2 ? remaining.splice(0, n) : []);
  const galleryLink = galleryLinkOf(media);
  // ★ 0905(3) 이미지 잘림 정정(Harold 접수 · 공개 샘플 4dbf85c91c) — 렌더러의 고정 높이 박스는 cover가 기본이라 세로형(0.86) 상품 사진이 37~47% 잘렸다.
  //   상품 캐러셀은 항상 contain(상품이 통째로 보여야 한다 · 두 렌더러가 image_fit을 읽는다) · 히어로는 세로형(비율 < 1)일 때만 contain. 공용 렌더러 무변경(불변 20).
  const heroDims = galleryAll.find((g) => g.url === heroImage) || (media.posterUrl && heroImage === media.posterUrl && media.posterSize ? { url: heroImage, ...media.posterSize } : null);
  const heroRatio = heroDims && heroDims.width && heroDims.height ? heroDims.width / heroDims.height : null;
  const heroPortrait = heroRatio !== null && heroRatio < 1;
  const heroLandscape = heroRatio !== null && heroRatio >= LANDSCAPE_RATIO;
  const heroIsPoster = !!media.posterUrl && heroImage === media.posterUrl;
  const usedCta = new Set<string>();
  let prodCursor = 0;
  // ★ 0905(4) 갤러리 = 홈페이지 배너를 통째로(1열 · 원본 비율 · 2장씩) — 격자 썸네일은 배너 속 글씨가 읽히지 않아 "썸네일 덤프"가 된다(직원 실물은 배너를 섹션처럼 쓴다)
  const perGallery = 2;
  const perCarousel = 6;
  // ★ 2026-09-06 S2 CTA 라벨 = 목적지 이름형(직원 실물 15개 중 8자 이하 1개 · 평균 13자) · DM 16자 · EMAIL 8자 유지(VML 버튼 폭)
  const maxLabel = channel === 'DM' ? 16 : 8;
  const stripTrailingPunct = (t: unknown) => String(t || '').replace(/[\s.·!。:]+$/g, '').trim();
  let filled = 0;
  let heroDone = false;
  const out = sections.flatMap((s): Section[] => {
    if (!s || typeof s !== 'object') return [s];
    const p: any = { ...((s.props as any) || {}) };
    switch (s.type) {
      case 'header':
        p.brand_name = media.companyName;
        // ★ 0905(5) 헤더 로고 사본(Harold 결재 · 불변 11 개정) — 있으면 로고 + 브랜드명, 없으면 워드마크 글자 크게
        if (channel === 'EMAIL') { p.variant = 'logo'; p.align = 'left'; } else { p.variant = 'logo'; p.align = 'center'; p.brand_size = 'lg'; }
        if (media.logoUrl) { p.logo_url = media.logoUrl; p.logo_size = 'md'; }
        return [{ ...s, props: p } as Section];
      case 'hero':
        if (!heroDone && heroImage) {
          p.image_url = heroImage; heroDone = true; filled++;
          // DM = 룩이 split(브랜드 색 밴드 + 이미지 전체 · 고정 박스 없음)이라 맞춤 불필요 · EMAIL = 고정 박스라 항상 contain(배너 속 글씨를 자르지 않는다) · 가로형은 낮은 박스(md)+classic
          if (channel === 'EMAIL') { p.image_fit = 'contain'; }
          else if (!heroIsPoster && heroPortrait) p.image_fit = 'contain';
        }
        if (channel === 'EMAIL') { p.height = heroLandscape ? 'md' : 'lg'; p.align = 'center'; }
        return [{ ...s, props: p } as Section];
      case 'gallery': {
        const g = takeGallery(perGallery);
        // ★ 2026-09-06(2) 이미지별 캡션 = 홈페이지 배너 문구(사실 · 면허 밖 혜택 수치는 차단) — 렌더러가 caption 을 그린다
        p.images = g.length >= 2 ? g.map((img) => { const caption = captionOf(img.alt); return { url: img.url, alt: caption || `${media.companyName} 이미지`, link_url: galleryLink, ...(caption ? { caption } : {}) }; }) : [];
        p.layout = 'list_1xN';
        p.title = ''; // 모델은 이미지를 못 본다 — 지어낸 갤러리 제목("제품 사용 컷")이 배너와 어긋난다
        if (g.length >= 2) filled++;
        return [{ ...s, props: p } as Section];
      }
      case 'product_carousel': {
        const ps = media.products.slice(prodCursor, prodCursor + perCarousel);
        prodCursor += ps.length;
        p.products = ps.length >= 2 ? toProductItems(ps) : [];
        p.image_fit = 'contain';
        p.title = stripTrailingPunct(p.title);
        if (ps.length >= 2) filled++;
        return [{ ...s, props: p } as Section];
      }
      case 'cta':
        p.buttons = fillCta(p.buttons, media, maxLabel, usedCta);
        return [{ ...s, props: p } as Section];
      case 'countdown': {
        // 실재하는 미래 종료일이 없으면 섹션째 뺀다 — 빈 값은 00:00으로 렌더된다(0905 이니스프리 실측 결함)
        const raw = String(p.end_datetime || '');
        const ok = /^\d{4}-\d{2}-\d{2}/.test(raw) && new Date(raw).getTime() > Date.now();
        return ok ? [{ ...s, props: p } as Section] : [];
      }
      case 'footer':
        p.notes = p.notes || '';
        // 모델이 notes에 법정 표기를 옮겨 적으면 legal_text·cs_phone과 같은 줄이 세 번 찍힌다(이니스프리 육안) → 겹치면 비운다
        if (media.legal?.legal && /사업자|대표|통신판매|고객센터|d{2,4}-d{3,4}-d{4}/.test(String(p.notes))) p.notes = '';
        if (media.legal?.legal) p.legal_text = media.legal.legal;
        if (media.legal?.csPhone) p.cs_phone = media.legal.csPhone;
        p.show_unsubscribe_link = channel === 'DM';
        return [{ ...s, props: p } as Section];
      default:
        return [s];
    }
  });
  // ★ 2026-09-06(2) 포스터 블록 — 히어로 다음 두 번째 비주얼(히어로가 포스터면 없음) · 캡션 = 포스터 title(숫자 0)
  if (posterAsBlock && media.posterUrl) {
    const heroIdx = out.findIndex((s) => s.type === 'hero');
    const headerIdx = out.findIndex((s) => s.type === 'header');
    const at = heroIdx >= 0 ? heroIdx + 1 : headerIdx >= 0 ? headerIdx + 1 : 0;
    const caption = media.posterCaption ? captionOf(media.posterCaption) : null;
    const posterBlock = {
      id: `so-poster-${out.length}-gallery`, type: 'gallery', order: 0, visible: true,
      props: { ...((getDefaultProps('gallery' as SectionType) as unknown as Record<string, unknown>) || {}), images: [{ url: media.posterUrl, alt: caption || media.companyName, link_url: galleryLink, ...(caption ? { caption } : {}) }], layout: 'list_1xN', title: '' },
    } as unknown as Section;
    out.splice(at, 0, posterBlock);
    filled++;
  }
  // ★ 2026-09-06(2) 갤러리 앞 설명 카드 — 모델이 안 넣었고 캡션(사실)이 있으면 코드가 배너 문구로 채운다(실물 DM = 비주얼 블록 앞에 한 줄 헤드라인)
  for (let i = 0; i < out.length; i++) {
    const s = out[i];
    if (s.type !== 'gallery' || String((s as any).id || '').startsWith('so-poster-')) continue;
    const caps = (Array.isArray((s.props as any)?.images) ? (s.props as any).images : []).map((im: any) => String(im?.caption || '').trim()).filter(Boolean);
    if (caps.length === 0) continue;
    const prev = out[i - 1];
    if (prev && prev.type === 'text_card') continue;
    const lead = {
      id: `so-lead-${i}-text_card`, type: 'text_card', order: 0, visible: true,
      props: { ...((getDefaultProps('text_card' as SectionType) as unknown as Record<string, unknown>) || {}), tag: posterCategoryLabel(caps.join(' '), null) || '', headline: caps[0].slice(0, 28), body: caps.slice(1).join(' · ') },
    } as unknown as Section;
    out.splice(i, 0, lead);
    i++;
    filled++;
  }
  // ★ 0905(4) CTA 2개 보장 — 모델이 1개만 내면 첫 상품 묶음(없으면 첫 갤러리) 뒤에 코드가 1개 끼운다(직원 실물 = CTA 2~3회)
  const ctaCount = out.filter((s) => s.type === 'cta').length;
  if (ctaCount < 2) {
    const anchorIdx = out.findIndex((s) => s.type === 'product_carousel' && Array.isArray((s.props as any)?.products) && (s.props as any).products.length > 0);
    const galleryIdx = out.findIndex((s) => s.type === 'gallery' && !String((s as any).id || '').startsWith('so-poster-') && Array.isArray((s.props as any)?.images) && (s.props as any).images.length > 0);
    const at = anchorIdx >= 0 ? anchorIdx : galleryIdx;
    if (at >= 0) {
      // 코너(기획전·이벤트·컬렉션…) 링크를 쿠폰류보다 먼저 — 삽입 CTA는 "둘러보기" 성격
      const kw = [...GALLERY_LINK_KEYS, ...OUTREACH_CTA_KEYWORDS].find((k) => media.ctaLinks[k] && !usedCta.has(media.ctaLinks[k]));
      const url = kw ? media.ctaLinks[kw] : media.homepageUrl;
      const label = (kw ? `${kw} 보기` : '전체 상품 보기').slice(0, maxLabel);
      usedCta.add(url);
      const inserted = { id: `so-auto-${out.length}-cta`, type: 'cta', order: 0, visible: true, props: { ...((getDefaultProps('cta' as SectionType) as unknown as Record<string, unknown>) || {}), buttons: [{ label, url, style: 'primary' }] } } as unknown as Section;
      out.splice(at + 1, 0, inserted);
      filled++;
    }
  }
  return { sections: out.map((s, i) => ({ ...s, order: i })), filled };
}

/** 상품 가격 줄(순수) · 할인가가 정가보다 낮을 때만 "할인가 · 정가 …" · 가격은 코드가 싣는다(AI 미경유) · 아웃리치 채우기와 고객 채우기가 같이 쓴다 */
export function productPriceLine(p: { price: number | null; discount_price: number | null }): string {
  const fmt = (n: number | null | undefined) => (typeof n === 'number' && n > 0 ? `${Math.round(n).toLocaleString('ko-KR')}원` : '');
  return p.discount_price && p.price && p.discount_price < p.price ? `${fmt(p.discount_price)} · 정가 ${fmt(p.price)}` : fmt(p.price);
}

// ===== ★ 2026-09-06 v3 아웃리치 DM 채우기(entry outreach · 설계서 §7 블록 표준 13행 · 불변 35) =====

/** 섹션 상한(증거 카드 포함) · 절단 순서 = 증거 카드(insertProofCard 가 스스로 건너뛴다) → 둘째 상품 묶음 → 둘째 행사 카드(+cta) → 모델 text_card */
export const OUTREACH_SECTION_MAX = 13;
export const OUTREACH_TRIM_ORDER = ['proof', 'carousel#2', 'event#2', 'model_text'] as const;
/** 상품 6개 = 2 + 4(첫 묶음 focus · 둘째 묶음 classic 2열) · 홀수 금지 */
export const OUTREACH_CAROUSEL_FOCUS = 2;
export const OUTREACH_CAROUSEL_CLASSIC = 4;

/** 면허 없는 카드 제목에서 걷어낼 수치와 수치 수식어(차단기가 prop 째 비우기 전에 코드가 먼저 정리한다 · 검증 B7). "세일·할인" 같은 낱말은 수치가 아니라 남긴다(차단기도 걷지 않는다). */
const CARD_BENEFIT_TOKEN_RE = /~?\s*\d[\d,.]*\s*(?:%|원|만원|천원|퍼센트)\s*~?|\d\s*\+\s*\d|(?:^|\s)(?:최대|단돈|무려|최저|OFF|off|~)(?=\s|$)/g;

/**
 * 행사 카드 → 헤드라인(순수). 면허 있음 = 제목 원문 18자 · 없음 = 수치·판촉 낱말을 뺀 앞머리 18자 · 6자 미만이면 강등(demoted · 호출자가 hero 대신 text_card 로 내리거나 카드를 생략).
 * 면허 없는 "최대 50% 기획전" 을 원문으로 실으면 차단기가 headline 을 prop 째 비워 업체명이 대체된다(HERO_FALLBACK 상시) — 그 자리를 막는다.
 */
/** 연도 없는 날짜·기간 조각("9.1(화) ~ 9.6(일)" · "~ 9/30") — 제목·라벨에서 걷는다(이니스프리 첫 실측: 카드 첫 줄이 날짜라 헤드라인·버튼이 날짜가 됐다) */
// ★2026-10-22 Codex 1R·2R — 금액·퍼센트 표기(범위 포함 「9.3~9.9%」 · 「129.5만원」 · 「1,299.9원」)는 날짜를 걷기 **전에** 통째로 보호하고 걷은 뒤 되돌린다.
//   옛: 날짜 정규식이 숫자 안쪽(「129.5」의 「29.5」)과 범위의 앞 끝(「9.3~」)을 날짜로 걷어 면허 있는 제목에 틀린 가격이 실렸다.
//   경계를 정규식에 덧대면(1R) 쉼표 뒤 진짜 날짜를 놓치고 범위가 깨졌다(2R) — 같은 뿌리라 보호 → 걷기 → 되돌리기로 나눈다.
// 단위는 두 종류(Codex 3R·4R 같은 뿌리): 모호하지 않은 단위(% · 퍼센트 · 만원 · 천원) = 띄어 쓰든 뒤에 조사가 오든 늘 금액(「1.5 만원에」)
//   · 모호한 맨 「원」 = 낱말 머리일 수 있다(「9.6 원피스」 「10/5 원데이」) → 숫자에 붙었거나(「2,026원」 「1천원에」는 앞 갈래) 띄어 썼으면 뒤에 글자가 없을 때만
//   ⚠ 알려진 한계(Codex 5R · Harold 1022 「닫기」): 「9.1~9.6 천원의 행복」처럼 날짜 뒤 띄어 쓴 천원/만원으로 시작하는 행사명은 「1.5 만원에」(가격)와
//     글자 모양이 같아 가격 쪽으로 본다 → 면허 있으면 날짜가 남고, 없으면 그 줄이 강등된다. 틀린 가격은 나가지 않는다(모호하면 가격을 지킨다).
const CARD_QTY_RE = /\d[\d,.]*\s*(?:[~\-–]\s*\d[\d,.]*\s*)?(?:%|퍼센트|만원|천원)|\d[\d,.]*(?:\s*[~\-–]\s*\d[\d,.]*)?(?:원|\s+원(?![가-힣A-Za-z0-9]))/g;
// 날짜 정규식은 종전 그대로 · 숫자에 붙은 자리(앞이 숫자 · 숫자+소수점/쉼표)만 날짜로 보지 않는다(문장 쉼표 뒤 「기획전,9.1~9.6」은 걷는다)
const CARD_DATE_TOKEN_RE = /(?<!\d|\d[.,])(?:\d{1,2}\s*[./]\s*\d{1,2}|\d{1,2}월\s*\d{1,2}일)(?:\s*\([월화수목금토일]\))?(?:\s*[~\-–]\s*(?:\d{1,2}\s*[./]\s*\d{1,2}|\d{1,2}월\s*\d{1,2}일)(?:\s*\([월화수목금토일]\))?)?|\([월화수목금토일]\)/g;

/** 제목에서 날짜 조각만 걷는다(순수) — 금액·퍼센트 표기는 보호했다가 되돌린다 */
function stripCardDates(title: string): string {
  const kept: string[] = [];
  const masked = String(title || '').replace(CARD_QTY_RE, (m) => { kept.push(m); return `\u0000${kept.length - 1}\u0000`; });
  return masked.replace(CARD_DATE_TOKEN_RE, ' ').replace(/\u0000(\d+)\u0000/g, (_m, i) => kept[Number(i)] ?? '');
}

/** 낱말 경계에서 자른다(n자 안에서 마지막 공백 · 공백이 앞 절반 안에 없으면 그냥 자른다) */
export function cutAtWord(s: string, n: number): string {
  const t = String(s || '').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  // ★ 2026-10-19 B-0924-1 — n 번째 글자가 공백이면 낱말이 딱 n 에서 끝난 것 = 그 낱말까지 쓴다(종전엔 버려 「추석 맞이 톤28 윷놀이」가 「추석 맞이 톤28」로 짧아졌다)
  if (/\s/.test(t[n] || '')) return cut.replace(/[\s~·\-–:,]+$/g, '').trim();
  const sp = cut.lastIndexOf(' ');
  return (sp >= Math.floor(n / 2) ? cut.slice(0, sp) : cut).replace(/[\s~·\-–:,]+$/g, '').trim();
}

export function headlineFromCard(card: { title: string } | null | undefined, licensed: boolean, minLen = 6, maxLen = 18): { headline: string; demoted: boolean } {
  // 날짜 조각은 면허와 무관하게 제목이 아니다(기간은 sub_copy·body 가 따로 든다)
  // ★ 2026-09-24 품질 A — maxLen 인자(기본 18 = 포스터·제목·고객 입구 종전 · DM 행사 카드만 30)
  const raw = stripCardDates(String(card?.title || '')).replace(/^[\s~·\-–:,]+|[\s~·\-–:,]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!raw || !/[가-힣A-Za-z]{2,}/.test(raw)) return { headline: '', demoted: true };
  if (licensed) return { headline: cutAtWord(raw, maxLen), demoted: false };
  // ★ 2026-09-09(6) 수치를 걷어낸 뒤 비어 버린 괄호("<3+1>" → "< >")는 찌꺼기다 → 통째로 뺀다(톤28 실측 "오늘핫딜 < > 지성두피")
  // ★2026-10-22 범위 금액(「9.3~9.9%」)은 통째로 먼저 걷는다 — 날짜 걷기가 범위 앞 끝을 더는 걷지 않으므로 「9.3」만 남지 않게
  const base = raw.replace(CARD_QTY_RE, ' ').replace(CARD_BENEFIT_TOKEN_RE, ' ').replace(/[<(\[［（【]\s*[>)\]］）】]/g, ' ').replace(/^[\s~·\-–:,]+|[\s~·\-–:,]+$/g, '').replace(/\s+/g, ' ').trim();
  const head = cutAtWord(base, maxLen);
  if (head.length < minLen || !/[가-힣A-Za-z]{2,}/.test(head)) return { headline: '', demoted: true };
  return { headline: head, demoted: false };
}

/** 행사 CTA 라벨(목적지 이름형 · ≤maxLabel) — 날짜·수치를 뺀 제목 앞머리(낱말 경계) + " 보기" · 못 만들면 "행사 보기" */
export function eventCtaLabel(card: { title: string }, maxLabel = 16): string {
  // 수치가 든 라벨은 차단기가 '자세히 보기' 로 바꾼다 — 처음부터 수치 없는 제목만 쓴다
  const base = headlineFromCard(card, false).headline;
  const head = cutAtWord(base, Math.max(4, maxLabel - 3));
  return (head && /[가-힣A-Za-z]{2,}/.test(head) ? `${head} 보기` : '행사 보기').slice(0, maxLabel);
}

/** 기간 줄 — "기간 " + 원문 · 원문이 이미 "기간 :"·"일정 :" 으로 시작하면 접두를 겹치지 않는다(토니모리 실측 "기간 기간 : …") */
export function periodLineOf(periodRaw: string | null | undefined): string {
  const raw = String(periodRaw || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const body = raw.replace(/^(?:기간|일정)\s*[:：]?\s*/, '');
  return body ? `기간 ${body}`.slice(0, 60) : '';
}

/** 상품 CTA 라벨 — 앞머리 대괄호 꼬리표("[대용량]")를 떼고 낱말 경계 12자 + " 보기" */
export function productCtaLabel(name: string, maxLabel = 16): string {
  const base = String(name || '').replace(/^\s*(?:\[[^\]]{1,12}\]\s*)+/, '').replace(/\s+/g, ' ').trim();
  const head = cutAtWord(base, Math.max(4, maxLabel - 3));
  return (head ? `${head} 보기` : '상품 보기').slice(0, maxLabel);
}

/** 블록 최소 요건(경고만 · 삭제 0 · 설계서 §7-6) — 임계는 미검증이라 상수 1곳 · 375폭 캡처 3건 뒤 조정 */
export const OUTREACH_BLOCK_MINIMA: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  hero: { headline: 6 },
  text_card: { headline: 4 },
  cta: { label: 4 },
  product_carousel: { products: 2 },
};
export interface BlockMinimaResult { short: Array<{ type: string; field: string; len: number }>; kept: number }

/** 블록 최소 요건 검사(순수 · 삭제 0). short = 미달 목록 · kept = 검사한 섹션 수 */
export function assertBlockMinima(sections: readonly Section[], minima: Readonly<Record<string, Readonly<Record<string, number>>>> = OUTREACH_BLOCK_MINIMA): BlockMinimaResult {
  const short: BlockMinimaResult['short'] = [];
  let kept = 0;
  for (const s of Array.isArray(sections) ? sections : []) {
    if (!s || typeof s !== 'object') continue;
    const rule = minima[String(s.type)];
    if (!rule) continue;
    kept++;
    const p: any = s.props || {};
    for (const [field, min] of Object.entries(rule)) {
      if (field === 'label') {
        const labels: string[] = Array.isArray(p.buttons) ? p.buttons.map((b: any) => String(b?.label || '')) : [];
        for (const l of labels) if (l.trim().length < min) short.push({ type: String(s.type), field, len: l.trim().length });
      } else if (field === 'products') {
        const n = Array.isArray(p.products) ? p.products.length : 0;
        if (n < min) short.push({ type: String(s.type), field, len: n });
      } else {
        const len = String(p[field] || '').trim().length;
        if (len < min) short.push({ type: String(s.type), field, len });
      }
    }
  }
  return { short, kept };
}

/**
 * ★ v3 아웃리치 채우기 — 모델 조각(header · hero 문구 · text_card 0~2 · coupon · countdown 문구 · cta 라벨 · footer)을 재료로 받아 표준 순서(설계서 §7-1)를 코드가 짠다.
 *  1 header · 2 hero(카드1 배너 · 제목 · 기간) · [카드1 강등 text_card] · [포스터 text_card] · 3 cta(카드1) · [모델 text_card#1] · 4·5 스포트라이트+cta · 6 carousel focus(2) ·
 *  (증거 카드는 엔진이 뒤에 넣는다) · 8 carousel classic(4) · 9·10 카드2 text_card+cta · [모델 text_card#2] · coupon · 11 countdown · 12 cta(대표 목적지) · 13 footer.
 *  gallery 0 · 설명 없는 이미지 0 · 이미지 있는 text_card 는 classic(룩) · 상한 13(절단 순서 OUTREACH_TRIM_ORDER).
 */
function fillOutreachDmMediaV3(sections: readonly Section[], media: OutreachFillMedia, channel: 'DM' | 'EMAIL', v3opts: { groupGallery?: boolean } = {}): { sections: Section[]; filled: number } {
  const galleryAll = (media.gallery || []).map(toFillImage);
  if (galleryAll.length === 0 && media.bannerUrl) galleryAll.push({ url: media.bannerUrl, ...(media.bannerSize || {}) });
  const cards: EngineEventCard[] = (media.eventCards || []).filter((c) => c && String(c.title || '').trim()).slice(0, 3);
  const dims: LookImageDims = {};
  for (const g of galleryAll) if (g.width && g.height) dims[g.url] = { width: g.width, height: g.height };
  for (const c of cards) if (c.bannerUrl && c.bannerSize && c.bannerSize.width > 0 && c.bannerSize.height > 0) dims[c.bannerUrl] = { width: c.bannerSize.width, height: c.bannerSize.height };
  if (media.posterUrl && media.posterSize && media.posterSize.width > 0) dims[media.posterUrl] = { ...media.posterSize };
  for (const p of media.products) if ((p as OutreachMediaProduct).width && (p as OutreachMediaProduct).height) dims[p.image_url] = { width: (p as OutreachMediaProduct).width, height: (p as OutreachMediaProduct).height };
  const quoteForCaption = media.licensedQuote || '';
  const captionOf = (alt: string | null | undefined): string | null => {
    const c = cleanBannerCaption(alt, media.companyName);
    if (!c) return null;
    const t = stripUnlicensedQuoteBenefits(c, quoteForCaption);
    // ★ 2026-10-24 ② 효능 캡션도 버린다(혜택과 같은 근거 · 캡션 없음 = 지금 대체값)
    return t.includes(BENEFIT_PLACEHOLDER) || claimsInventedEfficacy(t, quoteForCaption) ? null : t.trim() || null;
  };
  const maxLabel = channel === 'DM' ? 16 : 8;
  const stripTrailingPunct = (t: unknown) => String(t || '').replace(/[\s.·!。:]+$/g, '').trim();
  const galleryLink = galleryLinkOf(media);
  const usedCta = new Set<string>();

  // --- 모델 조각 수거(순서는 코드가 정한다) ---
  const model: { header: Section | null; hero: Section | null; textCards: Section[]; carousels: Section[]; coupon: Section | null; countdown: Section | null; ctas: Section[]; footer: Section | null } =
    { header: null, hero: null, textCards: [], carousels: [], coupon: null, countdown: null, ctas: [], footer: null };
  for (const s of sections) {
    if (!s || typeof s !== 'object') continue;
    switch (s.type) {
      case 'header': if (!model.header) model.header = s; break;
      case 'hero': if (!model.hero) model.hero = s; break;
      case 'text_card': if (model.textCards.length < 2 && !(s.props as any)?.image_url) model.textCards.push(s); break;
      case 'product_carousel': model.carousels.push(s); break;
      case 'coupon': if (!model.coupon) model.coupon = s; break;
      case 'countdown': if (!model.countdown) model.countdown = s; break;
      case 'cta': model.ctas.push(s); break;
      case 'footer': if (!model.footer) model.footer = s; break;
      default: break; // gallery 등 계약 밖 = 버린다(설명 없는 이미지 블록 0)
    }
  }

  const out: Section[] = [];
  let filled = 0;
  const mk = (type: string, props: Record<string, unknown>, tagId: string): Section => ({
    id: `so-v3-${tagId}-${type}`, type, order: 0, visible: true,
    props: { ...((getDefaultProps(type as SectionType) as unknown as Record<string, unknown>) || {}), ...props },
  } as unknown as Section);
  const ctaOf = (label: string, url: string, tagId: string): Section => {
    usedCta.add(url);
    return mk('cta', { buttons: [{ label: label.slice(0, maxLabel), url, style: 'primary' }] }, tagId);
  };
  const priceLine = (p: OutreachProduct): string => productPriceLine(p);
  /** 행사 카드 → text_card(이미지 위 · 제목 · 기간) · 제목을 못 만들면 null(설명 없는 이미지 0) */
  const eventCardSection = (card: EngineEventCard, tagId: string): Section | null => {
    const h = headlineFromCard(card, card.licensed);
    if (h.demoted) return null;
    // 기간 원문은 면허와 무관하게 싣는다(목록 페이지의 진행 중 카드 원문 · 날짜는 혜택 수치가 아니다) · 면허(종료일 검증)는 countdown 만 가른다
    const period = periodLineOf(card.periodRaw);
    return mk('text_card', {
      tag: posterCategoryLabel(card.title, null) || '이벤트',
      headline: h.headline,
      // 고객 입구 카드 본문(사용자가 쓴 행사 내용 · 200자) · 아웃리치 = 기간
      body: [period, card.text ? String(card.text).replace(/\s+/g, ' ').trim().slice(0, 200) : ''].filter(Boolean).join('\n'),
      align: 'left',
      ...(card.bannerUrl ? { image_url: card.bannerUrl, image_position: 'top' } : {}),
    }, tagId);
  };
  /** ★ 고객 입구 — 카드에 묶인 나머지 이미지(배너 제외 · ≤2)를 카드 제목 캡션의 갤러리로(설명 없는 이미지 0 · 고객 계약은 gallery 허용) */
  const groupGalleryOf = (card: EngineEventCard, tagId: string): Section | null => {
    if (!v3opts.groupGallery || !card.group) return null;
    const rest = galleryAll.filter((g) => g.group === card.group && g.url !== card.bannerUrl).slice(0, 2);
    if (rest.length === 0) return null;
    const caption = headlineFromCard(card, card.licensed).headline || media.companyName;
    return mk('gallery', { images: rest.map((g) => ({ url: g.url, alt: caption, caption, link_url: card.detailUrl || galleryLink })), layout: 'list_1xN', title: '' }, tagId);
  };

  // 1 header — 업체명 · 로고 사본(있으면)
  {
    const p: any = { ...((model.header?.props as any) || {}) };
    p.brand_name = media.companyName;
    if (channel === 'EMAIL') { p.variant = 'logo'; p.align = 'left'; } else { p.variant = 'logo'; p.align = 'center'; p.brand_size = 'lg'; }
    if (media.logoUrl) { p.logo_url = media.logoUrl; p.logo_size = 'md'; }
    out.push(model.header ? ({ ...model.header, props: p } as Section) : mk('header', p, 'header'));
  }

  // 2 hero — 이미지 = 카드1 배너(비율 ≥ 0.8) → 홈 첫 배너 → 포스터 → 상품 · 헤드라인 = 카드1 제목(면허 없으면 수치 제거) · 부제 = 기간
  const card1 = cards[0] || null;
  const card1Hero = !!(card1 && card1.bannerUrl && heroEligible(card1.bannerUrl, dims));
  // 폴백 히어로는 카드가 이미 가진 배너를 피한다(같은 이미지가 히어로와 카드에 두 번 = 채점 no_duplicate_image false · 리뷰 #9)
  const cardBannerSet = new Set(cards.map((c) => c.bannerUrl).filter((u): u is string => !!u));
  // ★ 2026-10-19 B-1013-2② — 아웃리치 입구에 재료가 하나도 없으면(상품 0 · 행사 0 = 표준 조립을 건너뛴 골격) 숫자 검사를 지난 사다리 포스터를 첫 화면에.
  //   옛: 이 경우 홈 첫 배너(숫자 검사 없음)가 첫 화면에 올랐다. 재료가 있으면 지금 그대로(실물 배너 우선 · 불변 26) · 고객 입구(행사 카드 묶음)도 그대로.
  const zeroMaterials = !v3opts.groupGallery && cards.length === 0 && media.products.length === 0 && !!media.posterUrl;
  const heroImage = card1Hero ? String(card1!.bannerUrl) : zeroMaterials ? String(media.posterUrl) : (galleryAll.find((g) => !cardBannerSet.has(g.url))?.url || media.posterUrl || media.products[0]?.image_url || '');
  const heroDims = heroImage ? dims[heroImage] : undefined;
  const heroRatio = heroDims && heroDims.width && heroDims.height ? heroDims.width / heroDims.height : null;
  const heroIsPoster = !!media.posterUrl && heroImage === media.posterUrl;
  {
    const p: any = { ...((model.hero?.props as any) || {}) };
    if (card1) {
      const h = headlineFromCard(card1, card1.licensed);
      if (!h.demoted) p.headline = h.headline;
      if (card1.periodRaw) p.sub_copy = periodLineOf(card1.periodRaw);
    }
    if (heroImage) {
      p.image_url = heroImage; filled++;
      if (channel === 'EMAIL') p.image_fit = 'contain';
      else if (!heroIsPoster && heroRatio !== null && heroRatio < 1) p.image_fit = 'contain';
    }
    if (channel === 'EMAIL') { p.height = heroRatio !== null && heroRatio >= LANDSCAPE_RATIO ? 'md' : 'lg'; p.align = 'center'; }
    out.push(model.hero ? ({ ...model.hero, props: p } as Section) : mk('hero', p, 'hero'));
  }
  // 2b 카드1 강등 — 배너가 있는데 히어로 비율 미달(세로형) → 이미지 위 text_card · (고객) 카드1 본문이 있으면 히어로 아래 글자 카드로
  if (card1 && ((card1.bannerUrl && !card1Hero) || (card1Hero && card1.text))) {
    const s = eventCardSection(card1, 'event1');
    if (s) {
      if (card1Hero) { const p: any = { ...(s.props as any) }; delete p.image_url; delete p.image_position; out.push({ ...s, props: p } as Section); }
      else out.push(s);
      filled++;
    }
  }
  { const g1 = card1 ? groupGalleryOf(card1, 'group1') : null; if (g1) { out.push(g1); filled++; } }
  // 2c 포스터 — 히어로가 포스터가 아니면 이미지 위 text_card(캡션 = 포스터 title · 숫자 0)
  if (media.posterUrl && !heroIsPoster) {
    const caption = media.posterCaption ? captionOf(media.posterCaption) : null;
    out.push(mk('text_card', { tag: posterCategoryLabel(caption || '', null) || '', headline: caption || media.companyName, body: '', align: 'left', image_url: media.posterUrl, image_position: 'top' }, 'poster'));
    filled++;
  }
  // 3 cta(카드1 상세 링크)
  if (card1) out.push(ctaOf(eventCtaLabel(card1, maxLabel), card1.detailUrl || galleryLink, 'cta-event1'));
  // 4 모델 text_card #1(이미지 없음 · lead)
  if (model.textCards[0]) out.push(model.textCards[0]);
  // 5 스포트라이트 — 수상·순위 문구가 잡힌 상품 1개(캐러셀 풀에서 뺀다 · 같은 이미지 2회 방지)
  const spot = media.products.find((p) => Array.isArray(p.awards) && p.awards.length > 0) || null;
  const pool = media.products.filter((p) => p !== spot);
  if (spot) {
    out.push(mk('text_card', { tag: String(spot.awards![0]).slice(0, 20), headline: cutAtWord(String(spot.name || ''), 28), body: priceLine(spot), align: 'left', image_url: spot.image_url, image_position: 'left' }, 'spot'));
    out.push(ctaOf(productCtaLabel(String(spot.name || ''), maxLabel), spot.link_url || galleryLink, 'cta-spot'));
    filled++;
  }
  // 6 carousel focus(2 · 정확히 3개 남으면 3) · 8 carousel classic(4 · 아니면 2 · 홀수 금지)
  const first = pool.length === 3 ? pool.slice(0, 3) : pool.slice(0, OUTREACH_CAROUSEL_FOCUS);
  const rest = pool.slice(first.length);
  const second = rest.length >= OUTREACH_CAROUSEL_CLASSIC ? rest.slice(0, OUTREACH_CAROUSEL_CLASSIC) : rest.length >= 2 ? rest.slice(0, 2) : [];
  const carouselOf = (ps: OutreachProduct[], n: number): Section => {
    const base = model.carousels[n];
    const p: any = { ...((base?.props as any) || {}) };
    p.products = toProductItems(ps);
    p.image_fit = 'contain';
    p.title = stripTrailingPunct(p.title) || (n === 0 ? '추천 상품' : '더 많은 상품');
    filled++;
    return base ? ({ ...base, props: p } as Section) : mk('product_carousel', p, `carousel${n + 1}`);
  };
  let carousel2: Section | null = null;
  if (first.length >= 2) out.push(carouselOf(first, 0));
  if (second.length >= 2) { carousel2 = carouselOf(second, 1); out.push(carousel2); }
  // CTA 2개 보장(행사·스포트라이트 CTA 가 하나도 없으면 첫 상품 묶음 뒤 코너 링크 1개)
  if (usedCta.size === 0 && first.length >= 2) {
    const kw = [...GALLERY_LINK_KEYS, ...OUTREACH_CTA_KEYWORDS].find((k) => media.ctaLinks[k]);
    const url = kw ? media.ctaLinks[kw] : media.homepageUrl;
    const idx = out.findIndex((s) => s.type === 'product_carousel');
    out.splice(idx + 1, 0, ctaOf((kw ? `${kw} 보기` : '전체 상품 보기'), url, 'cta-auto'));
  }
  // 9·10 카드2(이미지 위 text_card + cta)
  let event2: Section[] = [];
  if (cards[1]) {
    const s = eventCardSection(cards[1], 'event2');
    if (s) {
      const g2 = groupGalleryOf(cards[1], 'group2');
      event2 = [s, ...(g2 ? [g2] : []), ctaOf(eventCtaLabel(cards[1], maxLabel), cards[1].detailUrl || galleryLink, 'cta-event2')];
      out.push(...event2); filled++;
    }
  }
  // 모델 text_card #2
  if (model.textCards[1]) out.push(model.textCards[1]);
  // coupon(모델 · 면허 밖 수치는 차단기가 걷는다)
  if (model.coupon) out.push(model.coupon);
  // 11 countdown — 카드1 면허 종료일이 채운다(모델 문구는 유지) · 실재하는 미래 날짜가 없으면 없음
  {
    const p: any = { ...((model.countdown?.props as any) || {}) };
    const fromCard = card1 && card1.licensed && card1.endDate && /^\d{4}-\d{2}-\d{2}$/.test(card1.endDate) ? `${card1.endDate}T23:59:59` : '';
    const raw = fromCard || String(p.end_datetime || '');
    if (/^\d{4}-\d{2}-\d{2}/.test(raw) && new Date(raw).getTime() > Date.now()) {
      p.end_datetime = raw;
      p.urgency_text = String(p.urgency_text || '').trim() || '행사 마감까지';
      out.push(model.countdown ? ({ ...model.countdown, props: p } as Section) : mk('countdown', p, 'countdown'));
    }
  }
  // 12 대표 목적지 CTA — 3번째 행사 링크 → 코너 딥링크 → 홈(이미 쓴 URL 은 건너뛴다)
  {
    const card3 = cards[2] || null;
    const corner = [...GALLERY_LINK_KEYS, ...OUTREACH_CTA_KEYWORDS].map((k) => [k, media.ctaLinks[k]] as const).find(([, u]) => !!u && !usedCta.has(u)) || null;
    let url: string; let label: string;
    if (card3 && card3.detailUrl && !usedCta.has(card3.detailUrl)) { url = card3.detailUrl; label = eventCtaLabel(card3, maxLabel); }
    else if (corner) { url = corner[1]; label = `${corner[0]} 보기`; }
    else { url = media.homepageUrl; label = `${media.companyName} 바로가기`; }
    const modelLast = model.ctas.length ? model.ctas[model.ctas.length - 1] : null;
    const modelLabel = modelLast ? String(((modelLast.props as any)?.buttons || [])[0]?.label || '').trim() : '';
    // 목적지가 홈이면 모델의 목적지 이름형 라벨을 살린다(코드 라벨은 목적지가 정해졌을 때만)
    if (url === media.homepageUrl && modelLabel) label = modelLabel;
    out.push(ctaOf(label, url, 'cta-final'));
  }
  // 13 footer
  {
    const p: any = { ...((model.footer?.props as any) || {}) };
    p.notes = p.notes || '';
    if (media.legal?.legal && /사업자|대표|통신판매|고객센터|d{2,4}-d{3,4}-d{4}/.test(String(p.notes))) p.notes = '';
    if (media.legal?.legal) p.legal_text = media.legal.legal;
    if (media.legal?.csPhone) p.cs_phone = media.legal.csPhone;
    p.show_unsubscribe_link = channel === 'DM';
    out.push(model.footer ? ({ ...model.footer, props: p } as Section) : mk('footer', p, 'footer'));
  }

  // 상한 13(증거 카드 자리 1 포함 = 채우기 결과는 12까지) · 절단 순서 = 둘째 상품 묶음 → 둘째 행사 카드(+cta) → 모델 text_card
  const cap = OUTREACH_SECTION_MAX - 1;
  const drop = (s: Section | null) => { if (!s) return; const i = out.indexOf(s); if (i >= 0) out.splice(i, 1); };
  if (out.length > cap) drop(carousel2);
  if (out.length > cap) for (const s of event2) drop(s);
  if (out.length > cap) drop(model.textCards[1] || null);
  if (out.length > cap) drop(model.textCards[0] || null);
  return { sections: out.map((s, i) => ({ ...s, order: i })), filled };
}

// ===== ★ 2026-09-06 v3 배너 전사 폴백(카드 0건일 때만 · 설계서 §5-2 · 불변 34) =====

/** 전사 줄 게이트(순수) — 숫자 없는 줄 통과 · 숫자 있는 줄은 크롤 원문에 정규화 포함될 때만(재대조) · 아니면 폐기 */
export function licensedLineOf(line: string, crawlText: string): string | null {
  const t = String(line || '').replace(/\s+/g, ' ').trim();
  if (!t || t.length < 2 || t.length > 60) return null;
  if (!/\d/.test(t)) return t;
  const normalize = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  return normalize(crawlText || '').includes(normalize(t)) ? t : null;
}

/**
 * 면허 인용의 **출처** 가드(불변 34) — 전사 줄(수치)이 licensedQuote 안에 있는데 정당한 출처(선택 후보 인용문 · 사실 수치)에는 없으면 throw.
 * 단순 겹침은 정상이다(전사 줄은 크롤 원문 재대조를 통과한 것이라 면허 인용과 겹치는 게 보통 · 리뷰 #1). 출처를 안 넘기면 겹침 = 위반(테스트 형태).
 */
export function assertLicensedQuoteSources(licensedQuote: string, bannerLines: readonly string[], sources: readonly string[] = []): void {
  const normalize = (s: unknown) => String(s || '').replace(/\s+/g, '');
  const q = normalize(licensedQuote);
  if (!q) return;
  const src = sources.map(normalize).filter(Boolean);
  for (const l of bannerLines) {
    const n = normalize(l);
    if (!n || !/\d/.test(n) || !q.includes(n)) continue;
    if (!src.some((s) => s.includes(n))) throw new Error(`면허 인용에 출처 없는 배너 전사문이 섞였습니다: ${String(l).slice(0, 40)}`);
  }
}

/**
 * 배너 1장 → 글줄(vision · companyId 0 · 레이트리밋·크레딧 결합 0 · 공용 판독기 extractEventsFromImages 는 고객 입구 전용). 실패 = [].
 * 인물이 보이면 'person' 표식 한 줄만 돌려준다(호출자가 그 배너를 버린다).
 */
export async function transcribeBannerLines(image: { base64: string; mime: string }): Promise<{ lines: string[]; person: boolean }> {
  try {
    const raw = await callOutreachAi({
      system: [
        '광고 배너 이미지에 적힌 글자를 줄 단위로 그대로 옮긴다(요약·의역·창작 금지 · 이미지에 없는 말 금지).',
        '실존 인물(얼굴·신체)이 보이면 첫 줄에 PERSON 만 쓴다.',
        '출력은 JSON 하나만: {"lines":["...","..."]} · 최대 6줄 · 글자가 없으면 {"lines":[]}',
      ].join('\n'),
      userMessage: '옮겨라.',
      maxTokens: 300,
      temperature: 0,
      source: 'sales-outreach-banner-read',
      images: [{ media_type: image.mime, data: image.base64 }],
    });
    const m = raw.match(/\{[\s\S]*\}/);
    const j = m ? extractJsonFromAiText(m[0]) : {};
    const lines: string[] = Array.isArray(j.lines) ? j.lines.map((x: unknown) => String(x || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 6) : [];
    const person = lines.some((l) => /^person$/i.test(l));
    return { lines: lines.filter((l) => !/^person$/i.test(l)), person };
  } catch (err: any) {
    console.log('[sales-outreach] 배너 전사 불가(계속):', err?.message);
    return { lines: [], person: false };
  }
}

/**
 * 실측 배너 상위 n장을 전사해 폴백 행사 카드로 만든다(카드 0건일 때만 호출) — 제목 = 게이트 통과 첫 줄 · 부제 = 나머지 통과 줄 ' · ' · 면허 0 · 링크 = 코너 딥링크.
 * 전사 0줄·인물 = 그 배너를 싣지 않는다. 반환 bannerLines 는 그 회차 지역 변수(저장 0 · 가드 assertLicensedQuoteSources 의 입력).
 */
export async function bannerCardsFromTranscripts(
  gallery: ReadonlyArray<{ url: string; width: number; height: number }>, crawlText: string, linkUrl: string,
  opts: { max?: number; fetcher?: (url: string) => Promise<{ buffer: Buffer; mime: string } | null> } = {},
): Promise<{ cards: EngineEventCard[]; bannerLines: string[] }> {
  const fetcher = opts.fetcher || ((u: string) => fetchImageGuarded(u));
  const cards: EngineEventCard[] = [];
  const bannerLines: string[] = [];
  for (const g of gallery.slice(0, opts.max ?? 2)) {
    const img = await fetcher(g.url).catch(() => null);
    if (!img) continue;
    const r = await transcribeBannerLines({ base64: img.buffer.toString('base64'), mime: img.mime });
    if (r.person) continue;
    const passed = r.lines.map((l) => licensedLineOf(l, crawlText)).filter((l): l is string => !!l);
    if (passed.length === 0) continue;
    bannerLines.push(...passed);
    cards.push({
      title: passed[0].slice(0, 80),
      periodRaw: passed.length > 1 ? passed.slice(1).join(' · ').slice(0, 60) : null,
      endDate: null,
      bannerUrl: g.url,
      bannerSize: g.width > 0 && g.height > 0 ? { width: g.width, height: g.height } : null,
      detailUrl: linkUrl,
      licensed: false,
    });
  }
  return { cards, bannerLines };
}

// ===== DM 카피 혜택 기계 차단 (★ A-8 · 불변 22) =====

const LONG_TEXT_PROPS: ReadonlySet<string> = new Set(['body', 'description', 'instructions', 'conditions', 'usage_instructions', 'notes', 'content', 'question']);

export function dropPlaceholderSentences(text: string): string {
  const parts = text.split(/(?<=[.!?。])\s+|\n/);
  const kept = parts.filter((x) => !x.includes(BENEFIT_PLACEHOLDER)).map((x) => x.trim()).filter(Boolean);
  return kept.join(' ').trim();
}

/**
 * 면허(재대조 통과 + 미래 종료일) 인용 밖의 혜택 수치를 문장째(짧은 prop은 prop째) 제거한다. 대상 prop = DM_EDITABLE_TEXT_KEYS(손목록 금지).
 * ★ 2026-10-24 세 채널 구조체크 ② — 같은 칸 · 같은 근거(licensedQuote)로 근거 없는 효능 문장도 뺀다(긴 칸 = 문장 빼기 · 짧은 칸 = 비움 · 버튼 = 「자세히 보기」 ·
 *   헤드라인 + 부제 · 본문 짝은 이어 읽어 걸리면 뒤 칸을 같은 규칙으로). 이 생산자의 기존 대체값을 그대로 쓴다(자리표시 0 · 엔진 deps.sanitize · 브랜드 이메일 공용).
 * 후처리: hero.headline이 비면 업체명 · text_card 세 prop이 전부 비면 섹션 제거(ALWAYS_KEEP이라 prune이 못 지운다).
 */
export function sanitizeDmCopyBenefits(
  sections: readonly Section[],
  licensedQuote: string,
  companyName: string,
): { sections: Section[]; stripped: number; removed: SectionType[]; heroFallback: boolean; efficacyStripped: number } {
  let stripped = 0;
  let efficacyStripped = 0;
  // 효능 = 긴 칸은 걸린 문장만 · 짧은 칸은 칸째(혜택과 같은 대체값)
  const dropEff = (k: string, v: string): string => {
    const r = dropInventedEfficacy(v, licensedQuote);
    if (r.dropped.length === 0) return v;
    efficacyStripped += r.dropped.length;
    return LONG_TEXT_PROPS.has(k) && r.text !== EFFICACY_PLACEHOLDER ? r.text : '';
  };
  let heroFallback = false;
  const removed: SectionType[] = [];
  const out: Section[] = [];
  for (const s of sections) {
    if (!s || typeof s !== 'object') continue;
    const keys = DM_EDITABLE_TEXT_KEYS[s.type as SectionType] || [];
    const p: any = { ...((s.props as any) || {}) };
    for (const k of keys) {
      if (k === 'buttons') {
        if (Array.isArray(p.buttons)) {
          p.buttons = p.buttons.map((b: any) => {
            const label = String(b?.label || '');
            const t = stripUnlicensedQuoteBenefits(label, licensedQuote);
            if (t !== label) stripped++;
            if (!t.includes(BENEFIT_PLACEHOLDER) && claimsInventedEfficacy(t, licensedQuote)) { efficacyStripped++; return { ...b, label: '자세히 보기' }; }
            return { ...b, label: t.includes(BENEFIT_PLACEHOLDER) ? '자세히 보기' : t };
          });
        }
        continue;
      }
      if (typeof p[k] !== 'string' || !p[k]) continue;
      const t = stripUnlicensedQuoteBenefits(p[k], licensedQuote);
      if (t !== p[k]) stripped++;
      if (t.includes(BENEFIT_PLACEHOLDER)) {
        p[k] = LONG_TEXT_PROPS.has(k) ? dropPlaceholderSentences(t) : '';
      } else {
        p[k] = t;
      }
      if (typeof p[k] === 'string' && p[k]) p[k] = dropEff(k, p[k]);
    }
    // ★ Codex 5R — 이어 읽기 = DM 화면 표시 순서(DM_READING_ORDERS · 변형마다의 순서 전부 · DM 개선과 같은 표) · 걸린 칸 = 비움(이 생산자의 대체값)
    for (const order of DM_READING_ORDERS[s.type] || []) {
      const keys = order.filter((k) => typeof p[k] === 'string');
      const lost: string[] = [];
      const out = guardReadingSequence(keys.map((k) => ({ text: p[k], fallback: '', optional: k === 'tag' || k === 'sub_copy' })), licensedQuote, lost);
      keys.forEach((k, i) => { p[k] = out[i]; });
      efficacyStripped += lost.length;
    }
    // ★ 2026-09-06 S2 대체는 유지하되 사실을 남긴다(HERO_FALLBACK 품질 경고 · 실물 표본에 업체명 단독 헤드라인 0건)
    if (s.type === 'hero' && !String(p.headline || '').trim()) { p.headline = companyName; heroFallback = true; }
    if (s.type === 'text_card' && !String(p.tag || '').trim() && !String(p.headline || '').trim() && !String(p.body || '').trim()) {
      removed.push('text_card');
      continue;
    }
    out.push({ ...s, props: p } as Section);
  }
  return { sections: out, stripped, removed, heroFallback, efficacyStripped };
}

/** 프리헤더(비워도 되는 칸) — 면허 밖 혜택 수치 · 근거 없는 효능이 들면 비운다(★ 2026-10-24 ② 브랜드 이메일 출구 한 곳 · 옛 campaign-customer-fill 에서 옮김) */
export function licensedPreheaderOf(preheader: string | null | undefined, licensedQuote: string): string {
  const raw = String(preheader || '').trim();
  if (!raw) return '';
  const t = stripUnlicensedQuoteBenefits(raw, licensedQuote);
  return t.includes(BENEFIT_PLACEHOLDER) || claimsInventedEfficacy(t, licensedQuote) ? '' : t.trim().slice(0, 90);
}

// ===== ★ 2026-09-06 S2 코드가 채우는 블록 2종(순수) — 사회적 증거 카드 · 카운트다운 위치 =====

export interface OutreachProofInput { reviewTotal?: number | null; rating?: number | null; rankLabel?: string | null; collectedAt?: string | null }

function kstDateOf(iso: string | null | undefined): string {
  const d = iso ? new Date(iso) : new Date();
  const t = Number.isNaN(d.getTime()) ? new Date() : d;
  const parts = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(t);
  const get = (k: string) => parts.find((p) => p.type === k)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * 사회적 증거 카드 1장(회의 수렴안 D4) — reviews 타입은 허용하지 않는다(렌더러가 후기 본문 없으면 placeholder · 발송 잠금). 코드가 채우는 text_card 로 낸다.
 * 값은 재료 원문 문자열(리뷰 총수·평점·1위 표기)만 · 수집 시각 병기 · 프롬프트 계약에 노출하지 않는다(모델이 채울 칸이 없다).
 * **applySectionOverrides 뒤**에 넣는다(사람이 숨긴 `type#n` 순번이 밀리지 않게) · treatment 는 섹션 최상위(룩 뒤라 코드가 직접 싣는다).
 * 위치 = 첫 상품 묶음(상품 있는 것) 직후 → 없으면 hero 직후 → 없으면 header 직후.
 */
export function insertProofCard(sections: readonly Section[], proof: OutreachProofInput | null | undefined, companyName: string): { sections: Section[]; inserted: boolean } {
  const list = (Array.isArray(sections) ? sections : []).filter((s) => s && typeof s === 'object');
  const total = typeof proof?.reviewTotal === 'number' && proof.reviewTotal >= 100 ? Math.round(proof.reviewTotal) : null;
  const rating = typeof proof?.rating === 'number' && proof.rating >= 1 && proof.rating <= 5 ? proof.rating : null;
  const rank = proof?.rankLabel ? String(proof.rankLabel).trim().slice(0, 40) : '';
  if (!total && !rating) return { sections: list.slice(), inserted: false };
  if (list.some((s) => String((s as any).id || '') === 'so-proof-card')) return { sections: list.slice(), inserted: false };
  // ★ v3 섹션 상한 — 증거 카드는 절단 순서 1순위(OUTREACH_TRIM_ORDER[0]) · 이미 상한이면 넣지 않는다
  if (list.length >= OUTREACH_SECTION_MAX) return { sections: list.slice(), inserted: false };
  // ★ 0906(3) 모델이 같은 사실(리뷰 수·평점·순위)로 만든 text_card 는 뺀다 — 증거 카드 하나가 그 자리다(아이소이 실측: "455,093개의 리얼 리뷰" 카드가 증거 카드 아래 또 섰다)
  const dupIdx = new Set<number>();
  list.forEach((s, i) => {
    if (s.type !== 'text_card' || String((s as any).id || '') === 'so-proof-card') return;
    const p: any = s.props || {};
    const text = [p.tag, p.headline, p.body].map((v) => String(v || '')).join(' ');
    if (/리뷰|후기|평점|누적\s*판매|판매\s*1위|review/i.test(text) && /\d/.test(text)) dupIdx.add(i);
  });
  const base = dupIdx.size ? list.filter((_, i) => !dupIdx.has(i)) : list;
  // ★ 2026-09-06(2) 숫자만 나열하지 않고 한 문장으로(실측 "리뷰 455,089건 / 평점 4.9 / 기준일" 이 설명 없이 섰다)
  const facts = [total ? `리뷰 ${total.toLocaleString('ko-KR')}건` : '', rating ? `평점 ${rating}` : ''].filter(Boolean);
  const tag = rank || '고객 후기';
  const headline = facts.join(' · ');
  const body = `고객이 남긴 리뷰와 평점입니다 · ${kstDateOf(proof?.collectedAt)} ${companyName} 홈페이지 기준`;
  const card = {
    id: 'so-proof-card', type: 'text_card', order: 0, visible: true, treatment: 'framed',
    props: { ...((getDefaultProps('text_card' as SectionType) as unknown as Record<string, unknown>) || {}), tag, headline, body },
  } as unknown as Section;
  const carIdx = base.findIndex((s) => s.type === 'product_carousel' && Array.isArray((s.props as any)?.products) && (s.props as any).products.length > 0);
  const heroIdx = base.findIndex((s) => s.type === 'hero');
  const headerIdx = base.findIndex((s) => s.type === 'header');
  const at = carIdx >= 0 ? carIdx + 1 : heroIdx >= 0 ? heroIdx + 1 : headerIdx >= 0 ? headerIdx + 1 : 0;
  const out = base.slice();
  out.splice(at, 0, card);
  return { sections: out.map((s, i) => ({ ...s, order: i })), inserted: true };
}

/** 카운트다운은 마지막 CTA 직전(실물 6건 중 끝에서 두 번째 2 · 중간 3 · 앞 1 → 은닉 없이 위치만 보정). cta 가 없으면 그대로. */
export function moveCountdownBeforeLastCta(sections: readonly Section[]): Section[] {
  const list = (Array.isArray(sections) ? sections : []).filter((s) => s && typeof s === 'object');
  const cd = list.findIndex((s) => s.type === 'countdown');
  const lastCta = list.reduce((acc, s, i) => (s.type === 'cta' ? i : acc), -1);
  if (cd < 0 || lastCta < 0 || lastCta === cd + 1) return list.slice();
  const out = list.slice();
  const [item] = out.splice(cd, 1);
  const target = out.reduce((acc, s, i) => (s.type === 'cta' ? i : acc), -1);
  out.splice(target, 0, item);
  return out.map((s, i) => ({ ...s, order: i }));
}

// ===== ★ 2026-09-14 T2 기능 칩 후처리(순수) — AI 자동제작 설계서 §6-2 · 엔진 deps.applyFeatures 구현 =====

export interface DmFeaturesResult { sections: Section[]; applied: string[]; removed: string[]; skipped: Array<{ type: string; reason: string }> }

/** ON 인데 채우기가 만들지 못한 타입의 사유(화면 노출 문구 · 고객 언어 · 내부 용어 0) */
const FEATURE_SKIP_REASON: Record<string, string> = {
  product_carousel: '이미지가 있는 상품이 있어야 상품 카드를 넣을 수 있어요.',
  gallery: '첫 화면 사진 외에 사진이 더 있어야 갤러리를 넣을 수 있어요.',
  countdown: '행사 종료일이 있어야 카운트다운을 넣을 수 있어요.',
};

/**
 * 기능 칩 후처리 — 채우기(fill) **뒤**, 차단(sanitize) **앞**에서 돈다(엔진 순서). 사용자가 고른 값을 프롬프트 힌트가 아니라 코드가 지킨다.
 *  - features === null/undefined → 입력 그대로(아웃리치·옛 호출 회귀 0).
 *  - OFF(허용 4종 중 목록에 없는 타입) → 그 타입 섹션 전부 제거.
 *  - ON → 이미 있으면 유지(채우기가 상품·카드 잔여 이미지·미래 종료일을 데이터로 이미 만든다 · 고객 채우기는 상품 1개부터 슬라이드). 없으면 **쿠폰만** 삽입:
 *    discount_label = 면허 문구(licensedQuote)에서 혜택 토큰이 든 첫 구절 원문(카피 생성 0 · 차단기 통과) · 자리 = 마지막 CTA 앞(없으면 footer 앞) · 상한 OUTREACH_SECTION_MAX.
 *    캐러셀·갤러리·카운트다운은 채우기 규칙 밖에서 만들지 않는다(같은 섹션을 두 곳이 만들면 규칙이 둘이 된다) → skipped 에 사유(화면 "미반영" 목록).
 *  - 허용 4종 밖 타입(header·roulette 등)은 무시한다(죽은 컨트롤 금지 · 칩은 4종뿐).
 */
export function applyDmFeatures(sections: readonly Section[], features: readonly string[] | null | undefined, m: Pick<EngineMaterials, 'licensedQuote'>, channel: 'DM' | 'EMAIL' = 'DM'): DmFeaturesResult {
  const list = (Array.isArray(sections) ? sections : []).filter((s) => s && typeof s === 'object');
  if (features === null || features === undefined) return { sections: list.slice(), applied: [], removed: [], skipped: [] };
  const on = new Set(features.map((f) => String(f)).filter((f) => AI_AUTO_BUILD_FEATURES.includes(f)));
  const removed: string[] = [];
  const out: Section[] = list.filter((s) => {
    const t = String(s.type);
    if (!AI_AUTO_BUILD_FEATURES.includes(t) || on.has(t)) return true;
    if (!removed.includes(t)) removed.push(t);
    return false;
  });
  const applied: string[] = [];
  const skipped: Array<{ type: string; reason: string }> = [];
  for (const type of AI_AUTO_BUILD_FEATURES) {
    if (!on.has(type)) continue;
    // ★ T3 이메일 허용 타입(OUTREACH_EMAIL_TYPES)에 countdown 이 없다 — 이메일 ON 은 데이터와 무관하게 사유만
    if (channel === 'EMAIL' && type === 'countdown') { skipped.push({ type, reason: '이메일에는 카운트다운을 넣을 수 없어요.' }); continue; }
    if (out.some((s) => String(s.type) === type)) { applied.push(type); continue; }
    if (type === 'coupon') {
      const label = firstBenefitPhrase(m.licensedQuote);
      if (!label) { skipped.push({ type, reason: '그대로 쓸 혜택 문구가 없어요. 행사 카드에 할인·증정 내용을 적고 "그대로 씁니다"를 체크해 주세요.' }); continue; }
      if (out.length >= OUTREACH_SECTION_MAX) { skipped.push({ type, reason: '구성이 이미 가득 차서 쿠폰을 더 넣지 못했어요.' }); continue; }
      const card = createSection('coupon', 'so-feature-coupon', 0, { discount_label: label });
      const lastCta = out.reduce((acc, s, i) => (String(s.type) === 'cta' ? i : acc), -1);
      const footerIdx = out.findIndex((s) => String(s.type) === 'footer');
      const at = lastCta >= 0 ? lastCta : footerIdx >= 0 ? footerIdx : out.length;
      out.splice(at, 0, card);
      applied.push(type);
      continue;
    }
    skipped.push({ type, reason: FEATURE_SKIP_REASON[type] || '재료가 부족해 넣지 못했어요.' });
  }
  return { sections: out.map((s, i) => ({ ...s, order: i })), applied, removed, skipped };
}

// ===== 모바일 DM 제작·발행 (CT 직접 = 미차감 · H14 자기 확인) =====

/** asset payload에 남기는 참조 골격 기록 — 근거 패널이 문구를 지어내지 않게(설계서 §6-3). 내부 id·타입명뿐, 문구 0. */
export interface OutreachStructureRef {
  skeletonId: string;
  chainIdx: number;
  variant: 'media' | 'catalog';
  /** 면허·임베드 규칙으로 뺀 섹션 타입(중복 제거) */
  removed: string[];
  /** 참조한 골격의 표본 수(화면 문구 "참조 골격 n건") */
  sampleCount: number;
  /** 정규화 전 전달 구성(계약: 공용 CT는 이 배열을 human 축으로 받는다) */
  sectionTypes: SectionType[];
  /** 골격 출처 — db = 베스트 구성에서 서빙 중인 골격 · builtin = 코드 내장 실물 10건 */
  source: 'db' | 'builtin';
  /** 생성 뒤 데이터가 비어 지운 섹션 타입(중복 제거) */
  pruned?: SectionType[];
}

/**
 * 아웃리치 골격 선택 — 베스트 구성에서 서빙 중인 general DM 골격이 있으면 그것, 없으면 코드 내장 실물 10건(seed).
 * avail: 상품은 unknown(감산 0 · 빈 상품 섹션은 생성 뒤 prune이 지운다) · 혜택은 면허 · 임베드·sns는 상시 absent.
 */
async function pickOutreachStructure(input: { companyName: string; eventText: string; benefitLicensed: boolean }): Promise<OutreachStructureRef | null> {
  const fromDb = await getStructureSkeleton('general', 'DM');
  const skeleton = fromDb
    ? { id: fromDb.id, meta: fromDb.meta, source: 'db' as const }
    : { id: OUTREACH_SEED_SKELETON_ID, meta: outreachSeedSkeleton(), source: 'builtin' as const };
  const avail: Avail = {
    products: 'unknown',
    benefit: input.benefitLicensed ? 'present' : 'absent',
    embeds: 'absent',
    social: 'absent',
  };
  const seed = `outreach:${input.companyName}:${input.eventText.slice(0, 40)}:${seedDateKey(new Date())}`;
  const variant = pickVariant(avail, seed);
  const picked = resolveStructure({ learned: skeleton.meta, variant, seed, avail });
  if (!picked.types || picked.chainIdx === null) return null;
  return {
    skeletonId: skeleton.id,
    chainIdx: picked.chainIdx,
    variant,
    removed: picked.removed,
    sampleCount: skeleton.meta.stats.n,
    sectionTypes: picked.types,
    source: skeleton.source,
  };
}

export interface ProduceDmInput {
  companyName: string;
  industry: string | null;
  homepageUrl: string;
  siteTitle: string | null;
  /** 프롬프트 재료(면허 밖 혜택 자리 제거본) */
  material: string;
  extraNotes?: string | null;
  /** H14 게이트 — 호출부가 명시적으로 넘긴 값이 내부 전용 회사(ENV)와 일치할 때만 발행한다.
   *  함수가 스스로 ENV를 읽어 ENV와 비교하면 항상 참인 공허 게이트가 된다(Codex 1R high). */
  companyId: string;
  userId: string;
  /** 혜택 수치 면허(재대조 통과 + 미래 종료일) — 없으면 참조 골격에서 countdown·coupon류를 뺀다(불변 3·4·5). */
  benefitLicensed: boolean;
  /** 면허 인용 원문(면허 없으면 '') — 카피 혜택 차단의 기준. eventText 전문을 넘기지 않는다(불변 5). */
  licensedQuote: string;
  posterUrl: string | null;
  media: OutreachMedia | null;
  ctaLinks: Record<string, string>;
  legal: { legal: string | null; csPhone: string | null } | null;
  /** 6자리 hex(정규화 통과값) · 접근성 통과 시에만 brand_kit에 싣는다 */
  brandColor?: string | null;
  /** ★ 0905(3) 포스터 실측 크기(studio_image asset) — 히어로 비율 판정(룩) */
  posterSize?: { width: number; height: number } | null;
  /** ★ 0905(3) C4-2 사람이 검토에서 고른 재료(brand_profile.mediaSelection) · 없으면 전량 */
  mediaSelection?: OutreachMediaSelection | null;
  /** ★ 0905(3) C4-3 섹션 숨김 override(stage_results.section_overrides.dm) · 재생성 뒤에도 재적용 */
  sectionOverride?: SectionOverride | null;
  /** ★ 0905(3) C4-3 저장된 최종 섹션(override 적용 전)으로 재발행 — AI 0 · 재료 채우기 0(섹션 숨김 재실행 전용) */
  presetSections?: Section[] | null;
  /** ★ 2026-09-06 S2 사회적 증거(재료 v2 proof · 원문 문자열) · 없으면 카드 없음 */
  proof?: OutreachProofInput | null;
  /** ★ 2026-09-06 S3 생성 배너(실측 배너 0장일 때만 존재) */
  bannerUrl?: string | null;
  bannerSize?: { width: number; height: number } | null;
  /** ★ 2026-09-06(2) 포스터 캡션(studio_image.posterTexts.title · 숫자 0) */
  posterCaption?: string | null;
  /** ★ v3 입구(필수 · 기본값 0 = tsc 가 누락을 잡는다) — jobs 'outreach' · campaign-quick 'customer' */
  entry: EngineEntry;
  /** ★ v3 행사 카드(선택 순서 · ≤3 · bannerUrl 은 사본으로 되찾은 값) */
  eventCards?: EngineEventCard[] | null;
  /** ★ 2026-09-14 T3 AI 자동제작 기능 칩(이메일 경로 · applyDmFeatures EMAIL) · 없음/null = 현행 */
  features?: readonly string[] | null;
  /** ★ 2026-09-09 기획전 슬라이스 재료(brand_profile.eventSlices · 원 URL) — 사본은 media.slices · 자격은 sliceModeCard 가 판정 */
  eventSlices?: EventSliceMaterial | null;
  /** ★ v4-3 홈 상단 배너(brand_profile.heroBanners · 원 URL) — 사본은 갤러리에서 srcUrl 로 되찾아 프로모션 슬라이스 앞자리에 둔다 */
  heroBanners?: HeroBanner[] | null;
  /** ★ 2026-10-18 브랜드 이메일 = DM 단계가 고른 템플릿 · 문구 번호(이메일 단계 AI 0 · 없으면 표준 조립) */
  lineTemplate?: OutreachLineTemplateRecord | null;
}

/** ★ 2026-10-18 템플릿 adapter 입력(재료 · 주색 = 표준 조립과 같은 규칙) */
function outreachLineInputOf(input: Pick<ProduceDmInput, 'companyName' | 'siteTitle' | 'industry' | 'legal' | 'eventCards' | 'brandColor' | 'ctaLinks' | 'homepageUrl'>, media: OutreachMedia | null): OutreachLineInput {
  return {
    companyName: input.companyName, siteTitle: input.siteTitle, industry: input.industry,
    logoUrl: media?.logo?.url || null, legal: input.legal,
    // 조건 글(text)은 면허 카드만(표준 재료와 같은 규칙 · 원문 그대로)
    eventCards: (input.eventCards || []).map((c) => ({ title: c.title, endDate: c.endDate, licensed: c.licensed, text: c.licensed ? c.text || null : null })),
    primary: accessiblePrimaryOf(input.brandColor) || OUTREACH_NEUTRAL_PRIMARY,
    shopUrl: galleryLinkOf({ ctaLinks: input.ctaLinks, homepageUrl: input.homepageUrl }),
  };
}

/** ★ 2026-10-18 업종 결의 학습 베스트 = 승격 레시피의 템플릿 선택 집계(문구 결 단위 · 조회 실패 = null = 힌트 없이) */
async function outreachBestOfIndustry(industry: string | null): Promise<OutreachBest | null> {
  const rows = await listOutreachRecipeTemplates(outreachToneIndustries(outreachToneOf(industry)));
  return rows ? outreachBestOf(rows) : null;
}

/**
 * ★ 2026-10-18 템플릿 조립(스위치 켠 때 · 표준 재료가 있을 때) — DM 단계 = AI 추천(페이지 글 · 업종 → 템플릿 · 칸별 문구 번호 · 계측 호출기)
 *   · 이메일 단계 = DM 기록 그대로(AI 0). 조립 + 관문. 고를 템플릿 없음 · 관문 실패 · 예외 = null → 호출부는 지금 표준 조립(산출물은 늘 나온다 · 사유는 로그).
 */
async function outreachTemplateOf(
  input: Omit<ProduceDmInput, 'companyId' | 'userId' | 'sectionOverride' | 'presetSections'>, media: OutreachMedia | null,
  std: NonNullable<ReturnType<typeof standardMaterialsOf>>, channel: 'DM' | 'EMAIL', record: OutreachLineTemplateRecord | null,
): Promise<{ sections: Section[]; preheader: string; record: OutreachLineTemplateRecord } | null> {
  try {
    const lin = outreachLineInputOf(input, media);
    const m = outreachLineMaterials(lin, std, Date.now());
    const signal = outreachSignalOf(lin, std);
    const rec = record || await pickOutreachLineTemplate(
      { companyName: input.companyName, industry: input.industry, pageText: input.material || '', siteTitle: input.siteTitle }, m, signal, callOutreachAi,
      OUTREACH_PICK_TIMEOUT_MS, () => outreachBestOfIndustry(input.industry),
    );
    if (!rec) return null;
    const r = composeOutreachTemplate(rec, lin, m, signal, channel, std.hero?.kind ?? null);
    if (!r.ok) {
      console.log(`[sales-outreach] 템플릿 관문 실패 → 표준 조립 channel=${channel} company=${input.companyName} template=${rec.id} bad=${r.bad.join(',')}`);
      return null;
    }
    return { sections: r.sections, preheader: r.preheader, record: rec };
  } catch (err: any) {
    console.log(`[sales-outreach] 템플릿 조립 예외 → 표준 조립 channel=${channel} company=${input.companyName} err=${err?.message}`);
    return null;
  }
}

/** ★ v4-3 슬라이스 모드에 쓸 슬라이스 = 판정 선별(문서 제외 · 프로모션은 홈 배너 앞자리) · DM·이메일 공용 */
function selectedSlicesOf(input: Pick<ProduceDmInput, 'eventSlices' | 'heroBanners'>, media: OutreachMedia | null, slices: readonly StoredImage[]): StoredImage[] {
  const heroUrls = new Set((input.heroBanners || []).map((b) => b.url));
  const heroCopies = (media?.gallery || []).filter((g) => heroUrls.has(g.srcUrl));
  const source = input.eventSlices?.source;
  return selectSliceImages(slices, media?.imageKinds || null, { source, heroBanners: heroCopies, maxSlices: source === 'promo_page' ? OUTREACH_SLICE_PROMO_MAX : OUTREACH_SLICE_MAX });
}

/** ★ v5 홈 캠페인 배너 사본(판정이 배너/글자 있음 우선 · 판정 없으면 첫 장) */
function heroBannerCopyOf(input: Pick<ProduceDmInput, 'heroBanners'>, media: OutreachMedia | null): StoredImage | null {
  const heroUrls = new Set((input.heroBanners || []).map((b) => b.url));
  const copies = (media?.gallery || []).filter((g) => heroUrls.has(g.srcUrl));
  if (!copies.length) return null;
  const kinds = media?.imageKinds || null;
  if (!kinds) return copies[0];
  const ok = copies.filter((c) => { const k = kinds[c.url]; return !k || k.kind === 'banner' || k.kind === 'product'; });
  return ok.sort((a, b) => Number(kinds[b.url]?.text === true) - Number(kinds[a.url]?.text === true))[0] || null;
}

/**
 * ★ 2026-09-09 v5 표준 조립 재료(직원 DM 공식 · Harold "스튜디오 히어로 → 상품 큐레이션 → 행사 나열") — DM·이메일 공용 · AI 0.
 * 히어로 = 스튜디오 포스터(행사 문구를 얹어 생성 · input.posterUrl) → 홈 캠페인 배너 사본 → 카드1 배너 사본. 상품 = 사람이 고른 재료 상위 6.
 * 행사 = 선택 카드(≤3 · 제목·기간 줄·배너 사본·링크) + 그 카드의 슬라이스(판정 선별 · ≤3). 상품·행사가 둘 다 없으면 null(옛 AI 골격으로).
 */
/** ★ 2026-09-09(6) 제목·상품명 대조 키 — 공백·괄호·구두점을 뺀 소문자 */
const squashForMatch = (s: string) => String(s || '').toLowerCase().replace(/[\s\[\]()<>【】（）［］·,.\-_/:|+]+/g, '');
/** 제목에 상품명(괄호 꼬리표 제외 · 4자 이상)이 그대로 들어 있는가(순수) */
export function titleMentionsProduct(title: string, productName: string): boolean {
  const t = squashForMatch(title);
  const key = squashForMatch(String(productName || '').replace(/\(.*?\)/g, '').replace(/\[.*?\]/g, ''));
  return t.length >= 4 && key.length >= 4 && t.includes(key);
}
/** ★ 2026-09-10 사람이 확정한 행사 제목에 나오는 상품을 앞으로(순수 · 안정 정렬) — 사본 상한(6)에 걸려 빠지던 것을 막는다(톤28 "오늘핫딜 글로우 크림" = 사진 0) */
export function orderProductsByPreference<T extends Pick<OutreachProduct, 'name'>>(products: readonly T[], preferTitles: readonly string[] | null | undefined): T[] {
  const titles = (preferTitles || []).map((t) => String(t || '')).filter((t) => t.trim());
  if (!titles.length) return [...products];
  const hit = (p: T) => titles.some((t) => titleMentionsProduct(t, String(p?.name || '')));
  return [...products.filter(hit), ...products.filter((p) => !hit(p))];
}
/** ★ 2026-09-09(6) 제목 안 상품명 대조(순수) — 4자 이상 상품명이 제목에 그대로 들어 있으면 그 상품(사본 URL·링크 있는 것만 · 가장 긴 이름 우선) */
export function matchProductInTitle(title: string, products: ReadonlyArray<Pick<OutreachProduct, 'name' | 'image_url' | 'link_url'>>): { image_url: string; link_url: string; name: string } | null {
  const hits = (products || [])
    .filter((p) => p && p.image_url && p.link_url && titleMentionsProduct(title, String(p.name || '')))
    .map((p) => ({ p, len: squashForMatch(String(p.name || '').replace(/\(.*?\)/g, '').replace(/\[.*?\]/g, '')).length }))
    .sort((a, b) => b.len - a.len);
  return hits.length ? { image_url: String(hits[0].p.image_url), link_url: String(hits[0].p.link_url), name: String(hits[0].p.name) } : null;
}
/** ★ 2026-09-10 제목 ↔ 홈 상단 배너 alt 대조(순수) — 글자 카드에 그 배너 사본을 붙인다(출시 티저처럼 상품도 상세도 없는 소식 · alt 4자 이상 · 어느 쪽이 다른 쪽을 품어도 됨) */
export function matchHeroBannerInTitle(title: string, banners: ReadonlyArray<{ url: string; alt?: string | null; href?: string | null }> | null | undefined, gallery: ReadonlyArray<Pick<StoredImage, 'url' | 'srcUrl'>> | null | undefined): { url: string; href: string | null } | null {
  const t = squashForMatch(title);
  if (t.length < 4) return null;
  for (const b of banners || []) {
    const a = squashForMatch(String(b?.alt || ''));
    if (a.length < 4) continue;
    if (!(t.includes(a) || (t.length >= 6 && a.includes(t)))) continue;
    const copy = (gallery || []).find((g) => g && g.srcUrl === b.url);
    if (copy) return { url: copy.url, href: b.href && /^https?:\/\//i.test(String(b.href)) ? String(b.href) : null };
  }
  return null;
}

/** ★ 2026-09-24 품질 A(A2) — DM·메일 행사 카드 제목 한도(낱말 경계) */
export const OUTREACH_STD_EVENT_TITLE_MAX = 30;

export function standardMaterialsOf(input: ProduceDmInput | Omit<ProduceDmInput, 'companyId' | 'userId' | 'sectionOverride' | 'presetSections'>, media: OutreachMedia | null): { hero: StandardHero | null; products: SliceProduct[]; events: StandardEvent[]; ctaLabel: string; ctaUrl: string } | null {
  const cards = (input.eventCards || []).filter((c) => c && String(c.title || '').trim());
  const products = sliceProductsOf(media?.products || []).slice(0, OUTREACH_STD_PRODUCTS_MAX);
  if (!products.length && !cards.length) return null;
  const card1 = cards[0] || null;
  const homeUrl = input.homepageUrl;
  const galleryLink = galleryLinkOf({ ctaLinks: input.ctaLinks, homepageUrl: homeUrl });
  const heroLink = card1?.detailUrl || galleryLink;
  const bannerCopy = heroBannerCopyOf(input, media);
  const hero: StandardHero | null = input.posterUrl
    ? { url: input.posterUrl, kind: 'poster', linkUrl: heroLink }
    : bannerCopy
      ? { url: bannerCopy.url, kind: 'banner', linkUrl: heroLink }
      : card1?.bannerUrl
        ? { url: card1.bannerUrl, kind: 'card', linkUrl: heroLink }
        : null;
  const sliceKey = normalizeUrlKey(input.eventSlices?.detailUrl || '');
  // ★ 2026-10-09 기획전 슬라이스는 주소가 맞는 첫 카드 한 건만 갖는다 — 홈 인용문 행사처럼 상세 주소가 같은(홈) 카드가 여럿이면 같은 슬라이스가 카드마다 반복됐다(헤라 실측 · 서수란 접수)
  const sliceOwner = sliceKey ? cards.findIndex((c) => !!c.detailUrl && normalizeUrlKey(c.detailUrl) === sliceKey) : -1;
  const events: StandardEvent[] = cards.map((c, i) => {
    // ★ 2026-09-24 품질 A(A2) — 행사 카드 제목 = 괄호 설명("(3만원 이상 구매)")을 뺀 뒤 30자 낱말 경계(포스터·제목 계열 18 은 그대로)
    const h = headlineFromCard({ title: String(c.title || '').replace(/\s*[(（][^)）]*[)）]/g, ' ') }, c.licensed, 6, OUTREACH_STD_EVENT_TITLE_MAX);
    const isSliceCard = i === sliceOwner;
    // ★ v5 행사 블록 슬라이스 = 판정 선별(문서 제외 · 배너·상품 → 분위기 ≤2 · 홈 배너 제외 · 문서만이면 0장)
    const slices = isSliceCard ? selectEventSlices(media?.slices || [], media?.imageKinds || null, OUTREACH_STD_EVENT_SLICES_MAX) : [];
    // ★ 코덱스 자문(0909) 수용 — 정제에서 탈락(demoted)한 제목을 원문으로 되살리면 면허 없는 수치가 preset 경로(차단기 0)로 나간다 → 정제본이 짧으면 중립 문구
    const title = h.demoted ? (h.headline.length >= 2 ? h.headline : '진행 중인 행사') : h.headline;
    // ★ 2026-09-09(6) 슬라이스가 있으면 카드 이미지 = 첫 슬라이스(카드 배너 사본과 같은 원본이 두 번 실리던 실측 차단 · 갤러리는 나머지)
    let imageUrl: string | null = slices[0]?.url || c.bannerUrl || null;
    let linkUrl = String(c.detailUrl || homeUrl);
    // ★ 2026-09-09(6) 글자 카드(인용문 후보)에 상품명이 들어 있으면 그 상품의 사진·링크를 붙인다(톤28 "오늘핫딜 … 다시마 샴푸바" = 사진 0 · 링크 홈)
    if (!imageUrl) {
      const matched = matchProductInTitle(c.title, media?.products || []);
      if (matched) { imageUrl = matched.image_url; if (!c.detailUrl || normalizeUrlKey(c.detailUrl) === normalizeUrlKey(homeUrl)) linkUrl = matched.link_url; }
    }
    // ★ 2026-09-10 상품도 없으면 홈 상단 배너 alt 대조(출시 티저 같은 소식 · 링크는 배너가 가리키는 곳 · 카드 링크가 홈일 때만)
    if (!imageUrl) {
      const hb = matchHeroBannerInTitle(c.title, input.heroBanners || null, media?.gallery || []);
      if (hb) { imageUrl = hb.url; if (hb.href && (!c.detailUrl || normalizeUrlKey(c.detailUrl) === normalizeUrlKey(homeUrl))) linkUrl = hb.href; }
    }
    // ★ 2026-09-24 품질 A(A2) — 본문 한 줄 = 카드 text(인용문 혜택 조각 · eventCardsOf 가 면허 있을 때만 싣는다) · 여기서도 면허를 다시 본다(preset 경로 = 숫자 차단기 0)
    const text = c.licensed && c.text ? String(c.text).replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    return {
      title, periodLine: periodLineOf(c.periodRaw), imageUrl, linkUrl,
      // ★ 2026-09-24 품질 A — 슬라이스 없는 행사 카드의 대체 버튼 = 행사형(슬라이스 카드 = 기획·상품 페이지라 종전 상품형)
      ctaLabel: sliceCtaLabel(c.title, input.companyName, eventCtaLabel(c), isSliceCard ? 'product' : 'event'), slices,
      ...(text ? { text } : {}),
    };
  });
  const ctaUrl = cards.length ? String(cards[cards.length - 1].detailUrl || galleryLink) : galleryLink;
  const lastCard = cards.length ? cards[cards.length - 1] : null;
  const lastIsSlice = !!lastCard && sliceOwner === cards.length - 1;
  const ctaLabel = lastCard ? sliceCtaLabel(lastCard.title, input.companyName, eventCtaLabel(lastCard), lastIsSlice ? 'product' : 'event') : `${input.companyName} 바로가기`.slice(0, 16);
  return { hero, products, events, ctaLabel, ctaUrl };
}

export interface ProduceDmResult {
  dmId: string;
  dmUrl: string;
  structureRef: OutreachStructureRef | null;
  benefitStripped: number;
  sectionTypes: string[];
  /** 프롬프트에 실제로 실린 예시 수(근거 문구) · exemplarTotal = 그 채널 원천 전량(DB+seed) */
  exemplarCount: number;
  exemplarTotal: number;
  /** ★ 0905(3) 최종 섹션(override 적용 후 · 발행본) · sectionsBase = override 적용 전(다음 숨김의 기준) */
  sections: Section[];
  sectionsBase: Section[];
  /** 정규 공개 뷰어 URL(단축 도메인이 아니라 우리 호스트 · 검토 화면 iframe이 이것을 연다) */
  viewerUrl: string;
  look: OutreachLookStats;
  hiddenApplied: number;
  hiddenMissed: string[];
  /** 재적용 바닥(최소 잔존·cta 보존)에 걸려 저장된 숨김을 전부 건너뛰었는가 */
  hiddenSkipped: boolean;
  /** ★ 2026-09-06 S2 헤드라인이 비어 업체명으로 대체됐는가(품질 경고 원천) */
  heroFallback: boolean;
  /** ★ 2026-09-06 S2 사회적 증거 카드가 실렸는가 */
  proofInserted: boolean;
  /** ★ v3 블록 최소 요건 검사(경고만 · 발행본 기준) */
  blockGate: BlockMinimaResult;
}

/** 룩 배정·비율 판정에 쓰는 이미지 크기 표(우리 사본 URL → 폭·높이). */
function buildLookDims(gallery: readonly OutreachFillImage[], products: readonly OutreachMediaProduct[], posterUrl: string | null, posterSize?: { width: number; height: number } | null): LookImageDims {
  const dims: LookImageDims = {};
  for (const g of gallery) if (g.width && g.height) dims[g.url] = { width: g.width, height: g.height };
  for (const p of products) if (p.width && p.height) dims[p.image_url] = { width: p.width, height: p.height };
  if (posterUrl && posterSize && posterSize.width > 0 && posterSize.height > 0) dims[posterUrl] = { width: posterSize.width, height: posterSize.height };
  return dims;
}

/**
 * ★ 2026-09-06 S5 엔진 의존 묶음(아웃리치 구현) — 생성기(few-shot · 예시 원천 DB+seed) · 채우기 · 차단 · 정리 · 룩 · 숨김 · 증거 카드 · 페이지.
 * 고객 재료 입구(campaign-quick.ts)도 이 묶음을 그대로 쓴다(규칙이 갈라지지 않는다 · entry 는 생성기 힌트로만 전달).
 */
export function outreachEngineDeps(): EngineDeps<OutreachLookStats, LookImageDims, SectionOverride> {
  return {
    async generate(engineInput: EngineGenInput) {
      const genInput: OutreachGenInput = {
        companyName: engineInput.companyName, industry: engineInput.industry, homepageUrl: engineInput.homepageUrl, siteTitle: engineInput.siteTitle,
        material: engineInput.material, extraNotes: engineInput.extraNotes, products: engineInput.products, galleryCount: engineInput.galleryCount, skeletonTypes: engineInput.skeletonTypes,
        bannerCaptions: engineInput.bannerCaptions, entry: engineInput.entry, eventCards: engineInput.eventCards || null,
      };
      const exemplarSource = await loadOutreachExemplarSource();
      const dmPrompt = buildDmSectionsPrompt(genInput, exemplarSource);
      const exemplars = dmPrompt.exemplars;
      // ★ v3 허용 타입도 입구별(아웃리치 = gallery 제외 · 계약 문자열과 한 쌍)
      const gen = await generateSections(dmPrompt, dmAllowedTypes(engineInput.entry), engineInput.entry === 'customer' ? 'campaign-materials-dm-sections' : 'sales-outreach-dm-sections', engineInput.entry === 'customer' ? 'qc-dm' : 'so-dm');
      return { sections: gen.sections, exemplars };
    },
    buildDims: (gallery, products, posterUrl, posterSize) => buildLookDims(gallery, products as unknown as readonly OutreachMediaProduct[], posterUrl, posterSize),
    fill: (sections, m, channel: EngineChannel, entry: EngineEntry) => fillOutreachDmMedia(sections, {
      posterUrl: m.posterUrl, posterSize: m.posterSize, bannerUrl: m.bannerUrl, bannerSize: m.bannerSize, logoUrl: m.logoUrl, gallery: m.gallery,
      products: m.products as unknown as OutreachMediaProduct[], ctaLinks: m.ctaLinks, homepageUrl: m.homepageUrl, legal: m.legal, companyName: m.companyName,
      posterCaption: m.posterCaption || null, licensedQuote: m.licensedQuote, eventCards: m.eventCards || null,
    }, channel, entry),
    applyFeatures: (sections, features, m) => applyDmFeatures(sections, features, m),
    sanitize: (sections, licensedQuote, companyName) => sanitizeDmCopyBenefits(sections, licensedQuote, companyName),
    prune: (sections) => pruneEmptyDmSections([...sections]),
    orderCountdown: (sections) => moveCountdownBeforeLastCta([...sections]),
    applyLook: (sections, channel, dims) => applyOutreachLook(sections, channel, dims),
    lookStats: (sections) => lookStatsOf([...sections]),
    applyOverride: (sections, override) => applySectionOverrides([...sections], override),
    insertProof: (sections, proof, companyName) => insertProofCard([...sections], (proof as OutreachProofInput | null) || null, companyName),
    rebuild: (sections) => rebuildDmPages([...sections]),
    splitPages: (sections, layoutMode) => splitSectionsIntoPages([...sections], layoutMode as typeof OUTREACH_DM_LAYOUT_MODE),
  };
}

/** ★ v3 조립 결과(DB 0 · 발행 0) — publishOutreachDm / updateOutreachDm 의 입력 · 자동 재조립은 이것을 2회 만들고 발행은 1회(설계서 §7-8 · 불변 37) */
export interface AssembledDm {
  structureRef: OutreachStructureRef | null;
  sections: Section[];
  sectionsBase: Section[];
  pages: unknown[];
  look: OutreachLookStats;
  benefitStripped: number;
  heroFallback: boolean;
  proofInserted: boolean;
  exemplars: { picked: number; total: number };
  hidden: { applied: number; missed: string[]; skipped: boolean };
  blockGate: BlockMinimaResult;
  /** brand_kit(주색 = 접근성 보정본 · 없으면 무채색) */
  brandKit: ReturnType<typeof buildOutreachBrandKit>;
  /** ★ 2026-09-09 코드 조립(v5 표준 · AI 0 · 골격 0 · 자동 재조립 0)으로 조립했는가 · 실린 슬라이스 수 · 히어로 종류 · 상품·행사 수 */
  sliceMode: boolean;
  sliceCount: number;
  /** ★ 2026-10-18 템플릿으로 조립했으면 그 기록(템플릿 · 이유 · 추천 주체 · 칸별 문구 번호) — 이메일 단계가 같은 것으로 이메일을 만든다 · 표준 조립 = null */
  lineTemplate: OutreachLineTemplateRecord | null;
  stdHero: 'poster' | 'banner' | 'card' | null;
  stdProducts: number;
  stdEvents: number;
}

export function assertOutreachPublisher(input: Pick<ProduceDmInput, 'companyId' | 'userId'>): void {
  const envCompanyId = (process.env.OUTREACH_COMPANY_ID || '').trim();
  const envUserId = (process.env.OUTREACH_USER_ID || '').trim();
  if (!envCompanyId || !envUserId) throw new Error('OUTREACH_COMPANY_ID·OUTREACH_USER_ID가 설정되지 않았습니다.');
  if (String(input.companyId) !== envCompanyId || String(input.userId) !== envUserId) {
    throw new Error('내부 발행은 내부 전용 회사 계정으로만 가능합니다.');
  }
}

/** ★ v3 조립만(AI 생성 + 결정 구간 · DB 0) — 발행과 분리(검증 B7: createDm·publishDm 재호출 = 공개 주소 2개) */
export async function assembleOutreachDm(input: ProduceDmInput): Promise<AssembledDm> {
  assertOutreachPublisher(input);
  // ★ C4-2 사람이 고른 재료만(선택이 없거나 재수집으로 전부 무효면 전량)
  const media = applyOutreachMediaSelection(input.media, input.mediaSelection || null);
  const products = media?.products || [];
  const gallery: OutreachFillImage[] = (media?.gallery || []).map((g) => ({ url: g.url, width: g.width, height: g.height, ...(g.alt ? { alt: g.alt } : {}) }));

  // ★ 2026-09-09 기획전 슬라이스 모드(설계서 §18 · 불변 40) — 사람이 고른 면허 카드의 상세 슬라이스 사본이 ≥3 이면 AI 생성 0 · 참조 골격 0:
  //   슬라이스를 그대로 이어 붙인 4블록(header · gallery · cta · footer)을 preset 으로 엔진에 넘긴다(숨김 override · 재구성 · 페이지만 탄다).
  //   증거 카드는 넣지 않는다(이음새 사이에 글 카드가 서면 슬라이스가 끊긴다) · 숨김 재실행(preset 입력)은 그대로 preset 이 이긴다.
  const hasPreset = !!(input.presetSections && input.presetSections.length > 0);
  // ★ 2026-09-09 v5 표준 조립(직원 DM 공식 · Harold) — 아웃리치 입구는 재료(상품 또는 행사)가 있으면 AI 골격 대신 코드가 표준 순서로 짠다:
  //   스튜디오 히어로(행사 문구 포스터) → 상품 큐레이션(≤6) → 행사 나열(카드 + 슬라이스 ≤3 + 버튼) → 대표 버튼 → 푸터. preset 으로 엔진에 넘긴다(숨김 override · 페이지만).
  const std = input.entry === 'outreach' && !hasPreset ? standardMaterialsOf(input, media) : null;
  // ★ 2026-10-18 템플릿 이식 — 스위치를 켜면 같은 자리(preset)에 템플릿 조립을 먼저 · 안 되면 표준 조립 그대로
  const tpl = std && outreachLineTemplatesEnabled() ? await outreachTemplateOf(input, media, std, 'DM', null) : null;
  const sliceSections = tpl
    ? tpl.sections
    : std
      ? composeOutreachStandard({ companyName: input.companyName, logoUrl: media?.logo?.url || null, channel: 'DM', hero: std.hero, products: std.products, events: std.events, ctaLabel: std.ctaLabel, ctaUrl: std.ctaUrl, legal: input.legal })
      : null;

  // 아웃리치 전용 = 참조 골격(베스트 구성 서빙 · seed) · 엔진에는 순서 힌트만 넘긴다
  let structureRef: OutreachStructureRef | null = null;
  if (!hasPreset && !sliceSections) {
    structureRef = await pickOutreachStructure({
      companyName: input.companyName,
      eventText: input.material,
      benefitLicensed: input.benefitLicensed,
    });
  }
  // ★ 2026-09-06 S5 결정 구간(채우기 → 차단 → 정리 → 카운트다운 → 룩 → 숨김 → 증거 카드 → 페이지)은 공용 엔진 1곳 — 고객 재료 입구와 같은 순서(campaign-engine.ts)
  const engineMaterials: EngineMaterials = {
    companyName: input.companyName, industry: input.industry, homepageUrl: input.homepageUrl, siteTitle: input.siteTitle, material: input.material, extraNotes: input.extraNotes || null,
    products, gallery, logoUrl: media?.logo?.url || null,
    posterUrl: input.posterUrl, posterSize: input.posterSize || null, bannerUrl: input.bannerUrl || null, bannerSize: input.bannerSize || null,
    ctaLinks: input.ctaLinks, legal: input.legal, licensedQuote: input.licensedQuote, proof: sliceSections ? null : (input.proof || null),
    posterCaption: input.posterCaption || null,
    eventCards: input.eventCards || undefined,
  };
  const engine = await assembleDmCampaign(engineMaterials, {
    entry: input.entry, channel: 'DM',
    skeletonTypes: structureRef ? structureRef.sectionTypes.filter((t) => dmAllowedTypes(input.entry).includes(t)) : null,
    sectionOverride: input.sectionOverride || null,
    presetSections: sliceSections || input.presetSections || null,
    // ★ 아웃리치 DM = 세로 한 페이지(OUTREACH_DM_LAYOUT_MODE) — slides 확장이 갤러리 구도·링크를 버리고 sandbox 미리보기가 첫 장에서 멈춘다
    layoutMode: OUTREACH_DM_LAYOUT_MODE,
  }, outreachEngineDeps());
  if (structureRef && engine.generated) structureRef.pruned = engine.removed as SectionType[];
  // ★ 0905(4) 브랜드 색 = 접근성 보정본(대비 미달이면 명도만 낮춰 통과시킨다 · 실패 시 null = 기본 토큰)
  // ★ 0906(3) 브랜드 색을 못 뽑았으면 기본 보라 토큰이 아니라 무채색 주색(어느 브랜드에도 "남의 색"이 아니다)
  const primary = accessiblePrimaryOf(input.brandColor) || OUTREACH_NEUTRAL_PRIMARY;
  return {
    structureRef,
    sections: engine.sections,
    sectionsBase: engine.sectionsBase,
    pages: engine.pages,
    look: engine.look,
    benefitStripped: engine.benefitStripped,
    heroFallback: engine.heroFallback,
    proofInserted: engine.proofInserted,
    exemplars: engine.exemplars,
    hidden: engine.hidden,
    blockGate: assertBlockMinima(engine.sections),
    // ★ C1-3 brand_kit은 항상(art_direction 그릇) · 대비 미달이면 색만 뺀다 · logo_url은 어떤 경우에도 없다(불변 11)
    brandKit: buildOutreachBrandKit(primary, input.industry),
    sliceMode: !!sliceSections,
    sliceCount: sliceSections ? sliceSections.filter((s) => String(s.id).startsWith('so-std-slices') || String(s.id).startsWith('so-tpl-slices')).reduce((n, s) => n + (((s.props as unknown as { images?: unknown[] }).images || []).length), 0) : 0,
    lineTemplate: tpl ? tpl.record : null,
    stdHero: std?.hero?.kind || null,
    stdProducts: std ? std.products.length : 0,
    stdEvents: std ? std.events.length : 0,
  };
}

export interface PublishedDmRef { dmId: string; dmUrl: string; viewerUrl: string }

/** ★ v3 발행(createDm + publishDm · 1회) — H14 자기 확인 · CT 직접 호출(라우트 미경유 = 미차감) */
export async function publishOutreachDm(a: AssembledDm, input: Pick<ProduceDmInput, 'companyId' | 'userId' | 'companyName' | 'material'>): Promise<PublishedDmRef> {
  assertOutreachPublisher(input);
  const dm = await createDm(input.companyId, input.userId, {
    // ★ 2026-09-24 품질 A(A3) — 받는 사람 브라우저 탭·링크 미리보기에 보이는 제목 = 업체명만(내부 표식 "[영업]" 노출 0).
    //   학습 후보 제외는 원장 연결(sales_outreach_assets payload dmId·catalogDmId)로 판정한다(sales-outreach-examples · reference-skeleton-promote).
    title: String(input.companyName).slice(0, 200),
    sections: a.sections,
    pages: a.pages,
    layout_mode: OUTREACH_DM_LAYOUT_MODE,
    brand_kit: a.brandKit,
    ai_prompt: input.material.slice(0, 2000),
    approval_status: 'draft',
  } as any);
  const published = await publishDmWithPrizes(String(dm.id), input.companyId);
  if (!published?.short_code) throw new Error('모바일 DM 발행 주소를 만들지 못했습니다.');
  return { dmId: String(dm.id), ...outreachDmUrlsOf(published.short_code) };
}

/** 발행 DM 주소 한 벌 — dmUrl = 단축 도메인(DM_SHORT_LINK_BASE · 없으면 정규) · viewerUrl = 정규 공개 뷰어(검토 화면 iframe). ★ 2026-09-15 카탈로그 DM 과 공용(코드 이동). */
export function outreachDmUrlsOf(shortCode: string): { dmUrl: string; viewerUrl: string } {
  const shortBase = String(process.env.DM_SHORT_LINK_BASE || '').trim().replace(/\/+$/, '');
  const dmUrl = shortBase ? `${shortBase}/${shortCode}` : `${PUBLIC_BASE}/api/dm/v/dm-${shortCode}`;
  return { dmUrl, viewerUrl: `${PUBLIC_BASE}/api/dm/v/dm-${shortCode}` };
}

/** ★ v3 자동 재조립 2회차 — 같은 dmId 의 섹션·페이지만 갈아끼운다(createDm·publishDm 재호출 0 · short_code 유지 · updateDm 은 status 를 건드리지 않는다) */
export async function updateOutreachDm(dmId: string, a: AssembledDm, input: Pick<ProduceDmInput, 'companyId' | 'userId'>): Promise<boolean> {
  assertOutreachPublisher(input);
  const row = await updateDm(dmId, input.companyId, { sections: a.sections, pages: a.pages as any, brand_kit: a.brandKit } as any);
  return !!row;
}

/** 조립 + 발행(옛 계약 유지 · 호출부 = 테스트·외부) */
export async function produceOutreachDm(input: ProduceDmInput): Promise<ProduceDmResult> {
  const a = await assembleOutreachDm(input);
  const pub = await publishOutreachDm(a, input);
  return produceResultOf(a, pub);
}

/** 조립 결과 + 발행 참조 → 옛 결과 모양(asset payload 가 읽는 키 무변경) */
export function produceResultOf(a: AssembledDm, pub: PublishedDmRef): ProduceDmResult {
  return {
    dmId: pub.dmId,
    dmUrl: pub.dmUrl,
    structureRef: a.structureRef,
    benefitStripped: a.benefitStripped,
    sectionTypes: a.sections.map((s) => String(s.type)),
    exemplarCount: a.exemplars.picked,
    exemplarTotal: a.exemplars.total,
    sections: a.sections,
    sectionsBase: a.sectionsBase,
    viewerUrl: pub.viewerUrl,
    look: a.look,
    hiddenApplied: a.hidden.applied,
    hiddenMissed: a.hidden.missed,
    hiddenSkipped: a.hidden.skipped === true,
    heroFallback: a.heroFallback,
    proofInserted: a.proofInserted,
    blockGate: a.blockGate,
  };
}

/** ★ v3 자동 재조립 트리거(순수) — 채점 항목 중 DM_VISION_RETRY_ITEMS 가 false 인 것 · 채점 없음 = [] */
export function autoRetryReasons(score: DmVisionScore | null | undefined): DmVisionItem[] {
  const items = score?.items || null;
  if (!items) return [];
  return DM_VISION_RETRY_ITEMS.filter((k) => items[k] === false);
}

// ===== 브랜드 이메일 시안 (★0905 — 제안 메일 안에 쇼케이스로 실린다) =====

export interface BrandEmailResult {
  /** 룩까지 실린 시안 섹션(override 적용 전 · 호출부가 stage_results.section_overrides.email을 재적용한다) */
  sections: Section[];
  subject: string;
  preheader: string;
  benefitStripped: number;
  exemplarCount: number;
  exemplarTotal: number;
  look: OutreachLookStats;
  /** ★ 2026-09-09 기획전 슬라이스 모드(DM 과 같은 기준 · AI 0) · 실린 슬라이스 수 */
  sliceMode: boolean;
  sliceCount: number;
  /** ★ 2026-09-14 T3 기능 칩 후처리 결과(features 없음·슬라이스 모드 = 빈 값) */
  features: EngineFeaturesResult;
}

/** ★ 2026-09-15 고객 입구(AI 자동제작) 채우기 주입 · 없으면 현행 채우기 그대로(아웃리치·옛 재료 경로 무변경) */
export interface BrandEmailImpl { fill?: (sections: readonly Section[], channel: 'EMAIL') => { sections: Section[]; filled: number } }

export async function produceOutreachBrandEmail(input: Omit<ProduceDmInput, 'companyId' | 'userId' | 'sectionOverride' | 'presetSections'>, impl?: BrandEmailImpl): Promise<BrandEmailResult> {
  const media = applyOutreachMediaSelection(input.media, input.mediaSelection || null);
  const products = media?.products || [];
  const gallery: OutreachFillImage[] = (media?.gallery || []).map((g) => ({ url: g.url, width: g.width, height: g.height, ...(g.alt ? { alt: g.alt } : {}) }));
  // ★ 2026-09-09 v5 표준 조립 — DM 과 같은 재료·같은 순서(헤더 정렬만 다르다) · AI 0 · 룩 0 · 제목 = 첫 행사 제목(없으면 브랜드 소식)
  const std = input.entry === 'outreach' ? standardMaterialsOf(input, media) : null;
  // ★ 2026-10-18 템플릿 이식 — DM 단계가 템플릿으로 만들었으면 같은 템플릿 · 같은 문구 번호로 이메일(AI 0) · 제목 = 표준 조립과 같은 규칙 · 관문 실패 = 표준 조립
  const tpl = std && input.lineTemplate && outreachLineTemplatesEnabled() ? await outreachTemplateOf(input, media, std, 'EMAIL', input.lineTemplate) : null;
  if (std && tpl) {
    return {
      sections: tpl.sections,
      subject: (std.events[0]?.title || `${input.companyName} 소식`).slice(0, 40),
      preheader: tpl.preheader.slice(0, 60),
      benefitStripped: 0,
      exemplarCount: 0,
      exemplarTotal: 0,
      look: lookStatsOf(tpl.sections),
      sliceMode: true,
      sliceCount: tpl.sections.filter((s) => String(s.id).startsWith('so-tpl-slices')).reduce((n, s) => n + (((s.props as unknown as { images?: unknown[] }).images || []).length), 0),
      features: { applied: [], removed: [], skipped: [] },
    };
  }
  if (std) {
    const sections = composeOutreachStandard({ companyName: input.companyName, logoUrl: media?.logo?.url || null, channel: 'EMAIL', hero: std.hero, products: std.products, events: std.events, ctaLabel: std.ctaLabel, ctaUrl: std.ctaUrl, legal: input.legal });
    return {
      sections,
      subject: (std.events[0]?.title || `${input.companyName} 소식`).slice(0, 40),
      preheader: '',
      benefitStripped: 0,
      exemplarCount: 0,
      exemplarTotal: 0,
      look: lookStatsOf(sections),
      sliceMode: true,
      sliceCount: std.events.reduce((n, e) => n + (e.slices?.length || 0), 0),
      features: { applied: [], removed: [], skipped: [] },
    };
  }
  const dims = buildLookDims(gallery, products, input.posterUrl, input.posterSize);
  const genInput: OutreachGenInput = {
    companyName: input.companyName,
    industry: input.industry,
    homepageUrl: input.homepageUrl,
    siteTitle: input.siteTitle,
    material: input.material,
    extraNotes: input.extraNotes || null,
    products,
    galleryCount: gallery.length,
    skeletonTypes: null,
    bannerCaptions: gallery.map((g) => g.alt || '').filter(Boolean),
    entry: input.entry,
    eventCards: input.eventCards || null,
  };
  const exemplarSource = await loadOutreachExemplarSource();
  const emailPrompt = buildEmailSectionsPrompt(genInput, exemplarSource);
  // ★ v3 아웃리치 브랜드 이메일도 gallery 0(설명 없는 이미지 블록 0 · 불변 35) · 고객 입구 이메일은 현행 유지
  const gen = await generateSections(emailPrompt, input.entry === 'outreach' ? OUTREACH_EMAIL_TYPES.filter((t) => t !== 'gallery') : OUTREACH_EMAIL_TYPES, 'sales-outreach-email-sections', 'so-brand');
  const filled = impl?.fill ? impl.fill(gen.sections, 'EMAIL') : fillOutreachDmMedia(gen.sections, {
    posterUrl: input.posterUrl, posterSize: input.posterSize || null, bannerUrl: input.bannerUrl || null, bannerSize: input.bannerSize || null, logoUrl: media?.logo?.url || null, gallery, products, ctaLinks: input.ctaLinks, homepageUrl: input.homepageUrl, legal: input.legal, companyName: input.companyName,
    posterCaption: input.posterCaption || null, licensedQuote: input.licensedQuote, eventCards: input.eventCards || null,
  }, 'EMAIL', input.entry);
  // ★ T3 기능 칩(AI 자동제작 이메일) — DM 엔진과 같은 자리(채우기 뒤 · 차단 앞) · features 없으면 입력 그대로
  const featured = applyDmFeatures(filled.sections, input.features ?? null, { licensedQuote: input.licensedQuote }, 'EMAIL');
  const sanitized = sanitizeDmCopyBenefits(featured.sections, input.licensedQuote, input.companyName);
  const pruned = pruneEmptyDmSections(sanitized.sections);
  const looked = applyOutreachLook(pruned.sections, 'EMAIL', dims);
  const subjectRaw = String(gen.raw?.subject || '').trim();
  const subjectStripped = stripUnlicensedQuoteBenefits(subjectRaw, input.licensedQuote).split(BENEFIT_PLACEHOLDER).join('').trim().slice(0, 40);
  // ★ 2026-10-24 ② 제목 · 프리헤더도 같은 근거로 효능을 거른다(빈 제목 = 소비처가 이름으로 대체 · 프리헤더 = 비워도 되는 칸)
  //   프리헤더는 옛: 소비처 한 곳(campaign-quick 템플릿 갈래)만 혜택을 걸렀다 → 출구 한 곳으로.
  const subject = claimsInventedEfficacy(subjectStripped, input.licensedQuote) ? '' : subjectStripped;
  // 수신함에서 제목 뒤에 이어 읽힌다(★ Codex 1R) — 이어 읽어 단정이면 프리헤더(비워도 되는 칸)를 비운다
  const preheaderLicensed = licensedPreheaderOf(String(gen.raw?.preheader || ''), input.licensedQuote).slice(0, 60);
  const preheader = subject && preheaderLicensed && pairClaimsInventedEfficacy(subject, preheaderLicensed, input.licensedQuote) ? '' : preheaderLicensed;
  return {
    sections: looked.sections,
    subject,
    preheader,
    benefitStripped: sanitized.stripped,
    exemplarCount: emailPrompt.exemplars.picked,
    exemplarTotal: emailPrompt.exemplars.total,
    look: looked.stats,
    sliceMode: false,
    sliceCount: 0,
    features: { applied: featured.applied, removed: featured.removed, skipped: featured.skipped },
  };
}

// ===== 제안 메일 (★ A-2 분할: 제목·서두 AI → 순수 조립 → 진입점) =====

/** 이메일 버튼 라벨 — VML 버튼 폭 230px 하드코딩 대응, 8자 상한을 서버가 강제(디자이너 R5) */
function assertButtonLabel(label: string): string {
  if (label.length > 8) throw new Error(`이메일 버튼 라벨은 8자 이내여야 합니다: ${label}`);
  return label;
}

export interface SubjectIntroInput {
  companyName: string;
  industry: string | null;
  selectedEvent: EventCandidate | null;
  /** 면허 밖 혜택 자리를 지운 재료(2000자) */
  promptMaterial: string;
}

/** 제목·서두 프롬프트(순수). */
export function buildEmailIntroPrompt(guide: OutreachStyleGuide, input: SubjectIntroInput): { system: string; user: string } {
  const system = [
    '너는 B2B 제안 메일의 제목과 서두를 쓰는 카피라이터다.',
    `구성: ${guide.email.structure.join(' → ')}`,
    `톤: ${guide.email.tone}`,
    ...guide.prohibitions.map((p) => `금지: ${p}`),
    '서두는 그 업체 홈페이지에서 실제로 본 것 1~2가지를 구체적으로 언급한다(없는 것을 지어내지 않는다).',
    EFFICACY_PROMPT_RULES,
    '출력은 JSON 하나만: {"subject":"...","intro":"..."} (subject 40자 이내 · intro 2~3문장)',
  ].join('\n');
  const user = [
    `업체: ${input.companyName} (업종: ${industryLabel(input.industry)})`,
    input.selectedEvent
      ? `그 업체 홈페이지에서 확인한 행사(원문 인용 · 이 안의 사실만 언급 가능):\n"${input.selectedEvent.quote}"`
      : '확인된 행사 없음: 브랜드 일반형 서두.',
    input.promptMaterial ? `[홈페이지에서 읽은 내용]\n${input.promptMaterial.slice(0, 2000)}` : '',
  ].filter(Boolean).join('\n');
  return { system, user };
}

/** 제목·서두 생성 — strip → 40자 규칙(placeholder 포함 또는 40자 초과면 기본 제목 · 절단 금지) → catch 기본값. */
export async function generateSubjectIntro(guide: OutreachStyleGuide, input: SubjectIntroInput): Promise<{ subject: string; intro: string; subjectPlaceholders: number; introPlaceholders: number; generated: boolean }> {
  const licensedQuote = input.selectedEvent && input.selectedEvent.benefitLicensed ? input.selectedEvent.quote : '';
  let subject = guide.emailCopy.subjectDefault(input.companyName);
  let intro = '';
  let generated = false;
  try {
    const prompt = buildEmailIntroPrompt(guide, input);
    const raw = await callOutreachAi({
      system: prompt.system, userMessage: prompt.user, maxTokens: 500, temperature: 0.7, source: 'sales-outreach-email-intro',
    });
    const block = raw.match(/\{[\s\S]*\}/);
    const parsed = block ? extractJsonFromAiText(block[0]) : {};
    if (typeof parsed.subject === 'string' && parsed.subject.trim()) {
      const s = stripUnlicensedQuoteBenefits(parsed.subject.trim(), licensedQuote);
      // ★ 2026-10-24 ② 효능 제목 = 기본 제목(혜택 자리와 같은 대체값)
      if (!s.includes(BENEFIT_PLACEHOLDER) && s.length <= 40 && !claimsInventedEfficacy(s, licensedQuote)) subject = s;
    }
    if (typeof parsed.intro === 'string' && parsed.intro.trim()) {
      // ★ 2026-10-24 ② 효능 문장은 뺀다 · 다 빠지면 기본 서두
      const eff = dropInventedEfficacy(stripUnlicensedQuoteBenefits(parsed.intro.trim().slice(0, 500), licensedQuote), licensedQuote);
      intro = eff.text === EFFICACY_PLACEHOLDER ? '' : eff.text;
      generated = !!intro;
    }
  } catch (err: any) {
    console.log('[sales-outreach] 제목·서두 생성 실패(기본값 사용):', err?.message);
  }
  if (!intro) intro = guide.emailCopy.introDefault(input.companyName);
  return { subject, intro, subjectPlaceholders: countBenefitPlaceholders(subject), introPlaceholders: countBenefitPlaceholders(intro), generated };
}

export interface ProposalEmailInput {
  companyName: string;
  industry: string | null;
  selectedEvent: EventCandidate | null;
  copyBody: string;        // {{DM_LINK}} 치환 전 문안
  posterUrl: string | null; // 절대 URL
  dmUrl: string;            // hlj.kr (업체에 도달 가능한 유일한 링크 축 L1)
  previewUrl: string;       // 공개 샘플 페이지(L2 — 만료·noindex 있는 공개 URL, Harold 0824 "외부 공개 가능 주소")
  /** 수신거부 문구(§10 확정 전 = 빈 값) — 빈 값이면 발송 게이트가 잠긴다(H19). 조립 자체는 슬롯을 실재시킨다. */
  unsubscribeNotice: string;
  /** 브랜드 이메일 시안 블록(생성·재료·차단 완료본) */
  brandSections: Section[];
  /** 6자리 hex(정규화 통과값) · 접근성 통과 시에만 palette.primary */
  brandColor?: string | null;
  /** 제목·서두(호출부가 넘긴다 = 재조립이 사람 편집분을 지우지 않는다 · B-2) */
  subject: string;
  intro: string;
  /** 푸터 기준일(테스트 주입용 · 기본 = 지금) */
  now?: Date;
  /** ★ v3 회신 유도 문장(검토 화면 편집분 · 없으면 emailCopy.reply) */
  replyLine?: string | null;
  /** ★ 2026-09-15 아웃리치 카탈로그 DM 주소(hlj.kr) · 없으면 버튼 2개 현행 그대로 */
  catalogUrl?: string | null;
  /** ★ 2026-09-23 담당자명(사람이 넣은 값 · 있으면 서두 첫 줄 호칭) */
  contactName?: string | null;
  /** ★ 2026-09-23 시안에 담은 확정 행사(제목 · 기간 원문 · 누른 순서 · ≤3) — 원문 인용 덤프 대신 요약 카드 */
  confirmedEvents?: Array<{ title: string; periodRaw?: string | null; licensed?: boolean; benefit?: string | null }> | null;
  /**
   * ★ 2026-09-23 담당자 직접 발송 법정 footer(불변 47) — 있으면 조립 시점에 EMAIL_FOOTER_SLOT 에 buildEmailAdFooter 를 넣는다
   *   (전송자 명칭 · 발신 주소 · 수신거부 링크). 발송 html = 이 asset html 이다(발송 시점 변형은 제목 접두 1개뿐).
   */
  adFooter?: { fromName: string; fromEmail: string; unsubscribeUrl: string } | null;
  /** ★ 2026-10-09 R7 휴대폰 틀 안 DM 첫 화면(storeFramedDmCapture) · 없으면 그 칸 생략 */
  dmFrameUrl?: string | null;
}

function kstDateDash(d: Date): string {
  const t = kstDateTag(d);
  return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
}

/** ★ v3 회신 문장 — 편집분(60자 · 공백 정리) 우선 · 비면 기본 문구 */
export const OUTREACH_REPLY_LINE_MAX = 60;
export function replyLineOf(input: Pick<ProposalEmailInput, 'replyLine'>, c: OutreachStyleGuide['emailCopy']): string {
  const t = String(input.replyLine || '').replace(/\s+/g, ' ').trim().slice(0, OUTREACH_REPLY_LINE_MAX);
  return t || c.reply;
}

/** 결정 제목 한도(외부 발송 때 코드가 붙이는 "(광고) " 5자를 빼고 40자 안) */
export const OUTREACH_SUBJECT_EVENT_MAX = 35;

/**
 * ★ 2026-09-23 결정 제목(순수 · 설계서 §11) — `{업체} {확정 행사명} 모바일 DM 시안`.
 *   행사명은 면허와 무관하게 날짜·혜택 수치를 걷고(headlineFromCard · 불리한 쪽) 남은 숫자도 뺀다(제목은 행사가 끝난 뒤에도 받은편지함에 남는다).
 *   6자 미만이 되거나 35자를 넘으면 행사명을 통째로 빼고 generic(중간 절단 0).
 */
export function buildOutreachSubject(guide: OutreachStyleGuide, companyName: string, eventTitle: string | null | undefined): string {
  const c = guide.emailCopy;
  const cleaned = headlineFromCard(eventTitle ? { title: String(eventTitle) } : null, false).headline
    .replace(/[0-9０-９]+/g, ' ').replace(/[<>()[\]［］（）【】]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length >= 6 && /[가-힣A-Za-z]{2,}/.test(cleaned)) {
    const s = c.subjectEvent(companyName, cleaned);
    if (s.length <= OUTREACH_SUBJECT_EVENT_MAX) return s;
  }
  return c.subjectGeneric(companyName);
}

/**
 * 확정 행사 요약 줄(순수) — 제목 + (면허 있으면) 혜택 + 기간 줄 · 없으면 빈 배열.
 * ★2026-10-22 면허를 따른다 — 면허 있음 = 제목 원문(30자 · DM 행사 카드와 같은 상한) + 혜택 조각 · 없음 = 종전(날짜·수치 걷은 제목).
 *   옛: 면허를 받지 않아 늘 걷었다(제시뉴욕 「아울렛 시즌오프 30%+40%」 → 「아울렛 시즌오프」).
 */
export function confirmedEventLines(events: ProposalEmailInput['confirmedEvents']): string[] {
  return (Array.isArray(events) ? events : []).slice(0, 3).map((e) => {
    const licensed = e?.licensed === true;
    const title = headlineFromCard({ title: String(e?.title || '') }, licensed, 6, licensed ? 30 : 18).headline;
    if (!title) return '';
    const benefitRaw = licensed ? String(e?.benefit || '').replace(/\s+/g, ' ').trim() : '';
    const benefit = benefitRaw && !title.includes(benefitRaw) ? cutAtWord(benefitRaw, 30) : '';
    const head = benefit ? `${title} ${benefit}` : title;
    const period = e?.periodRaw ? periodLineOf(e.periodRaw) : '';
    return period ? `${head} · ${period}` : head;
  }).filter(Boolean);
}

/**
 * 순수 섹션 조립 — 한글 리터럴 0(문구 전부 guide.emailCopy). 렌더는 호출부.
 * ★ 2026-09-23 재구성(설계서 §11 · Harold 결재): 모바일 첫 화면 = 발신 헤더 → 헤드라인·서두 → [DM 열어보기] → 그 브랜드 시안 머리.
 *   원문 인용 덤프 · 캡처 카드 · 3막 스토리 카드 · 기능 3칸은 없앴다(요약 카드 1장 · 확정 행사 요약 1장).
 */
export function buildProposalEmailSections(guide: OutreachStyleGuide, input: ProposalEmailInput): Section[] {
  const c = guide.emailCopy;
  // ★ 0906(3) 자리표시자 노출 0 — 면허가 안 난 혜택 문장은 메일·공개 페이지에서 빼고 조립한다(검토 화면의 문안 원본은 그대로 · 편집용)
  const copyForEmail = dropPlaceholderSentences(input.copyBody.replace(/\{\{DM_LINK\}\}/g, input.dmUrl));
  const copyOk = copyForEmail.length >= 20 && !copyForEmail.includes(BENEFIT_PLACEHOLDER);
  const introClean = dropPlaceholderSentences(input.intro) || c.introDefault(input.companyName);
  const name = String(input.contactName || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  let order = 0;
  const sec = (type: string, props: Record<string, unknown>, extra?: Record<string, unknown>): Section => ({
    id: `so-${order}-${type}`,
    type,
    order: order++,
    visible: true,
    props,
    ...(extra || {}),
  } as unknown as Section);

  // ★ 2026-10-09 R7 첫 화면 재구성(설계서 docs/2026-10-09-outreach-redesign-design.md §3) — 옛 첫 화면은 우리 머리·글뿐이고 그 브랜드 시안은 스크롤 아래였다(서수란 접수 5 "메일로 받으면 눈에 안 들어옴").
  //   새 순서 = 한줄로 머리 → 글 한 줄(이 메일이 무엇인지 · 이미지 차단에도 남는다) → 그 브랜드 머리 + 히어로 → 휴대폰 틀 안 DM 첫 화면 → [DM 열어보기] → 서두.
  //   시안의 나머지(상품·행사·슬라이스)는 메일에서 빼고 DM 안에서 본다(메일 ≠ DM). 확정 행사 요약 카드는 그래서 늘 나온다.
  const brandHeader = input.brandSections.find((s) => (s as any)?.type === 'header');
  // 히어로 = 표준 조립은 첫 gallery(풀폭 1장) · AI 골격은 hero 블록 — 둘 중 먼저 나오는 것 하나
  const brandHero = input.brandSections.find((s) => (s as any)?.type === 'gallery' || (s as any)?.type === 'hero');
  // 순번(order)은 화면 순서대로 매긴다 — 브랜드 머리는 발신 머리·헤드라인 뒤에 만든다
  const brandHeadOf = (): Section[] => {
    const brandHead: Section[] = [];
    if (brandHeader) brandHead.push({ ...(brandHeader as any), id: `so-${order}-header`, order: order++ } as Section);
    // ★ 2026-10-19 B-1013-2① — 휴대폰 틀 안 DM 첫 화면이 같은 히어로를 보여 준다 → 메일 히어로 칸 생략(옛: 같은 포스터가 두 번 · 서수란 접수 ②와 같은 인상)
    if (input.dmFrameUrl) return brandHead;
    if (brandHero && (brandHero as any).type === 'hero') {
      brandHead.push({ ...(brandHero as any), id: `so-${order}-hero`, order: order++ } as Section);
    } else if (brandHero) {
      const hp: any = (brandHero as any).props || {};
      const imgs = (Array.isArray(hp.images) ? hp.images : []).slice(0, 1).map((im: any) => ({ ...im, caption: c.alt.hero(input.companyName) }));
      if (imgs.length) brandHead.push({ ...(brandHero as any), id: `so-${order}-gallery`, order: order++, props: { ...hp, images: imgs } } as Section);
    }
    return brandHead;
  };
  const head: Section[] = [
    sec('header', { variant: 'logo', align: 'left', brand_name: c.senderBrandName, brand_size: 'sm', show_brand_name: true }),
    sec('text_card', {
      headline: c.opener.headline(input.companyName),
      body: name ? c.greeting(name) : '',
      align: 'left', image_position: 'top',
    }),
    ...brandHeadOf(),
    ...(input.dmFrameUrl ? [sec('gallery', {
      title: '', images: [{ url: input.dmFrameUrl, link_url: input.dmUrl, caption: c.alt.dmFrame(input.companyName) }],
      layout: 'list_1xN', full_bleed: true, enable_zoom: false, enable_fullscreen: false,
    })] : []),
    // 첫 화면 안의 버튼 — 담당자가 가장 먼저 누를 실물(모바일 DM)
    sec('cta', {
      layout: 'stack',
      buttons: [{ label: assertButtonLabel(c.cta.secondary), url: input.dmUrl, style: 'primary' }],
    }, { treatment: 'bar' }),
    sec('text_card', { body: introClean, align: 'left', image_position: 'top' }),
  ];

  const eventLines = confirmedEventLines(input.confirmedEvents);
  const tail: Section[] = [
    ...(eventLines.length ? [sec('text_card', {
      tag: c.events.tag,
      headline: c.events.headline,
      body: eventLines.join('\n'),
      align: 'left', image_position: 'top',
    }, { background: 'soft' })] : []),
    ...(copyOk ? [sec('text_card', {
      tag: c.showcase.tag,
      headline: c.showcase.headline,
      body: copyForEmail,
      align: 'left', image_position: 'top',
    })] : []),
    sec('text_card', {
      tag: c.more.tag,
      headline: c.more.headline,
      body: c.more.lines(input.companyName).join('\n\n'),
      align: 'left', image_position: 'top',
    }, { background: 'soft' }),
    sec('cta', {
      layout: 'stack',
      buttons: [
        { label: assertButtonLabel(c.cta.primary), url: input.previewUrl, style: 'primary' },
        // ★ 2026-09-15 카탈로그 DM 이 만들어진 건에만(없으면 버튼 2개)
        ...(input.catalogUrl ? [{ label: assertButtonLabel(c.cta.catalog), url: input.catalogUrl, style: 'outline' }] : []),
        { label: assertButtonLabel(c.cta.secondary), url: input.dmUrl, style: 'outline' },
      ],
    }, { treatment: 'bar' }),
    sec('text_card', {
      headline: c.service.headline,
      // ★ v3 회신 유도 1문장 = 마지막 카드 body 마지막 줄(검토 화면 편집분 우선)
      body: `${c.service.body}\n\n${replyLineOf(input, c)}`,
      align: 'left', image_position: 'top',
    }, { background: 'dark' }),
    sec('footer', {
      notes: [
        ...c.footer.notes,
        c.footer.basisLine(kstDateDash(input.now || new Date())),
        input.unsubscribeNotice, // §10 확정 전 빈 슬롯 — 발송 게이트(H19)는 호출부가 본다
      ].filter(Boolean).join('\n'),
      cs_phone: undefined,
      legal_text: c.footer.legal,
      show_unsubscribe_link: false,
    }),
  ];
  return [...head, ...tail];
}

/** 평문 대체본(★ C-1 · 공용 extractEmailText는 cta·footer를 못 읽는다) — ★ 2026-09-23 html 과 같은 순서 */
export function buildOutreachPlainText(guide: OutreachStyleGuide, input: ProposalEmailInput): string {
  const c = guide.emailCopy;
  const copyForEmail = dropPlaceholderSentences(input.copyBody.replace(/\{\{DM_LINK\}\}/g, input.dmUrl));
  const copyOk = copyForEmail.length >= 20 && !copyForEmail.includes(BENEFIT_PLACEHOLDER);
  const name = String(input.contactName || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const eventLines = confirmedEventLines(input.confirmedEvents);
  return [
    input.subject,
    '',
    c.opener.headline(input.companyName),
    name ? c.greeting(name) : '',
    `${c.cta.secondary}: ${input.dmUrl}`,
    '',
    dropPlaceholderSentences(input.intro) || c.introDefault(input.companyName),
    '',
    ...(eventLines.length ? [`${c.events.tag}:`, ...eventLines, ''] : []),
    ...(copyOk ? [`${c.showcase.tag}:`, copyForEmail, ''] : []),
    `${c.more.tag}: ${c.more.headline}`,
    ...c.more.lines(input.companyName),
    '',
    `${c.cta.primary}: ${input.previewUrl}`,
    ...(input.catalogUrl ? [`${c.cta.catalog}: ${input.catalogUrl}`] : []),
    '',
    c.service.body,
    replyLineOf(input, c),
    '',
    ...c.footer.notes,
    c.footer.basisLine(kstDateDash(input.now || new Date())),
    input.unsubscribeNotice,
    c.footer.legal,
    input.adFooter ? c.plainUnsubscribe(`${input.adFooter.fromName}(${input.adFooter.fromEmail})`, input.adFooter.unsubscribeUrl) : '',
  ].filter((l) => l !== undefined && l !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * ★ 2026-09-15 B-0915-5 공개 웹 보기 자기 링크 제거(순수) — 웹 보기는 저장된 메일 HTML 을 그대로 내므로 메일용 1순위 버튼(previewUrl)이
 *   그 페이지 안에서는 자기 자신을 가리킨다(시세이도 실측). 응답 직전 그 href 를 가진 버튼 행(renderCta 의 `<tr><td align="center" style="padding:…">`
 *   + VML + 표 + `<!--<![endif]--></td></tr>`)만 뺀다 · 나머지 바이트 동일 · 저장본 무수정(기존 발송 건에도 즉시).
 *   href 대조는 렌더러와 같은 이스케이프(esc)로 맞춘다(`&` → `&amp;`).
 */
export function stripSelfLinkButtons(html: string, selfUrl: string): string {
  const src = String(html || '');
  const self = String(selfUrl || '').trim();
  if (!src || !self) return src;
  const needle = `href="${escHtml(self)}"`;
  if (!src.includes(needle)) return src;
  // 버튼 행 = `<tr><td align="center" style="padding:…">` 에서 시작해 `<!--<![endif]--></td></tr>` 로 끝난다. 안에 다른 버튼 행이 시작되면 그 매치는 버린다(겹침 방지).
  const rowRe = /<tr><td align="center" style="padding:[^"]*">(?:(?!<tr><td align="center")[\s\S])*?<!--<!\[endif\]--><\/td><\/tr>/g;
  return src.replace(rowRe, (row) => (row.includes(needle) ? '' : row));
}

/** 진입점 — 조립 + 렌더 + 평문 + placeholder 합산. producing_email이 부르는 유일한 함수. */
export function assembleProposalEmail(input: ProposalEmailInput): { subject: string; intro: string; html: string; text: string; placeholderCount: number } {
  const guide = getActiveStyleGuide();
  const sections = buildProposalEmailSections(guide, input);
  const primary = accessiblePrimaryOf(input.brandColor) || OUTREACH_NEUTRAL_PRIMARY;
  const html = renderEmailSections(sections, {
    design: {
      // ★ 0905(3) C1-4 업종군 표(DM brand_kit과 같은 원천) — 업체와 무관하게 같은 옷을 입던 하드코딩 한 벌 제거
      art_direction: outreachArtDirection(input.industry),
      preheader: guide.emailCopy.preheader(input.companyName),
      ...(primary ? { palette: { primary } } : {}),
    } as any,
    publicBase: PUBLIC_BASE,
  }).split(EMAIL_FOOTER_SLOT).join(input.adFooter
    // ★ 2026-09-23 담당자 직접 발송 법정 footer(불변 47) — 공용 CT(email-channel buildEmailAdFooter · 이스케이프 소유) · 조립 시점에 asset 안으로
    ? buildEmailAdFooter(input.adFooter.fromName, input.adFooter.fromEmail, input.adFooter.unsubscribeUrl)
    : '');
  const text = buildOutreachPlainText(guide, input);
  return {
    subject: input.subject,
    intro: input.intro,
    html,
    text,
    placeholderCount: countBenefitPlaceholders(input.subject) + countBenefitPlaceholders(html),
  };
}
