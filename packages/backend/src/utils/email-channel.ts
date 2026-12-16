/**
 * ★ CT-36: Email 채널 컨트롤타워 — D215+ 전면 재작성 (2026-05-25)
 *
 * 🎯 목적
 *   회사 admin 본인 SMTP relay 활용 Email 캠페인 — campaign 신설 + send + event 트래킹.
 *   D215+ 정정: 옛 SendGrid 한줄로 마스터 흐름 영구 폐기 → CT-85 company-smtp-client 회사별 SMTP relay 활용.
 *
 * 📋 DB 테이블
 *   - email_campaigns: 캠페인 메타 (회사/제목/HTML/발송일자/상태/통계)
 *   - email_events: open/click/bounce/unsubscribe 이벤트 누적
 *
 * ⛔ 영구 원칙
 *   - 발송 시점 안전장치 — 회사 SMTP 미설정 시 차단 + 예약은 미래 1분+ / 즉시 confirm
 *     (야간 시간 제한 없음 — 전자우편은 정보통신망법 §50③ 단서 + 시행령 §61조의2 야간 광고 예외 매체)
 *   - Zero-Count #2 — recipients 0건 시 발송 차단
 *   - 정보통신망법 §50④ — (광고) prefix + 전송자 명칭·연락처 + 수신거부 링크 자동 부착 (광고성 이메일)
 *     수신거부 링크 존재 판정 = 실제 링크(마커/개인 토큰 URL)로만 — 본문 단어('수신거부') 존재로 생략 금지
 *   - 사용자 신뢰 #4 — 모델명 노출 X / 발송 결과 투명 표시
 *   - 발신 도메인 = 회사 admin 본인 도메인 (한줄로 도메인 사용 X — SaaS 핵심)
 */

import { UserFacingError } from './http-error';
import { query, pool } from '../config/database';
import { isPermanentSmtpRejection, sendEmail, isSmtpConfigured, getSmtpConfigPublic } from './company-smtp-client';
import { applyTracking, buildUnsubscribeUrl, UNSUB_URL_MARKER } from './email-tracking';
import { logCampaignTraining, updateTrainingMetrics, getSourceRef } from './training-logger';
import { buildEmailTrainingMessage } from './email-training-message';
// ★ 2026-09-16 `esc` = 렌더러가 소유한 이메일 HTML 이스케이프 CT. 법정 footer의 발신자 값도 같은 규칙을 쓴다.
import { renderEmailSections, extractEmailText, EMAIL_FOOTER_SLOT, esc as escapeEmailText } from './email/email-section-renderer';
import { isTemplateEmail } from './dm/dm-template-blocks';   // ★ 1206 §26-5 A-2 · C-4
import { syncTemplateFrame } from './dm/dm-template-build';
import { dmRecipientLink } from './dm/dm-recipient-link';
import { generateDmToken, recordDmRecipientToken } from './dm/dm-recipient-token';
import { resolveEmailSectionsForCustomer, renderEmailTextKeepingTokens } from './email/email-personalization';
import type { EmailDesign } from './email/email-tokens';
import { brandKitOf } from './brand-scope';
import { buildCustomerFilter } from './customer-filter';
// ★ 2026-09-27 한줄로 V2 S5-04 — 발송 주인 분류코드 범위
import { getOwnerCustomerScopeSql } from './store-scope';
import { hasUneditedPlaceholder } from './email-ai';
import { emailReleaseBlocker } from './email/email-send-gate';
// ★ 2026-07-02 개인화 변수 동적화 — CT-58 회사 실측 프로필(채워진 필드만 노출)
import { getCompanyDataProfile } from './company-data-profile';
import type { Section } from './dm/dm-section-registry';
import { recoOrderOn, markRecoFront } from './dm/dm-reco-order';   // ★ 2026-11-14 C133 F2 ① 받는 분마다 관심 상품을 앞에
import { hasAgencyColumn } from './agency-send-intake';   // ★1203 칸 판정 CT(send_base_at · C172-DDL-2 전에도 발송이 산다)

// ════════════════════════════════════════════════════════════════════
// 타입
// ════════════════════════════════════════════════════════════════════

export type EmailCampaignStatus = 'draft' | 'scheduled' | 'sending' | 'completed' | 'failed';

/** 예약 발송 대상 명세 — scheduled 캠페인의 발송 시점 수신자 해석 기준 (email-send-sweeper 소비) */
export type EmailTargetSpec =
  | { type: 'customers'; grades?: string[] }
  | { type: 'list'; recipients: Array<{ email: string; name?: string }> }
  | { type: 'filter'; filter: Record<string, { operator: string; value: any }> };

export interface EmailCampaign {
  id: string;
  companyId: string;
  name: string;
  subject: string;
  htmlBody: string;
  textBody: string | null;
  hasPlaceholder: boolean;  // AI 미입력 자리([…직접/입력해/작성해…]) 잔존 여부 — 목록 배지·발송 전 인지
  fromName: string;
  fromEmail: string;
  isAd: boolean;
  aiGenerated: boolean;
  targetSpec: EmailTargetSpec | null;
  scheduledAt: Date | null;
  sentAt: Date | null;
  status: EmailCampaignStatus;
  sentCount: number;
  openCount: number;
  clickCount: number;
  bounceCount: number;
  unsubscribeCount: number;
  sections: unknown[] | null; // 비주얼 빌더 Section[] (null = manual HTML)
  design: EmailDesign | null; // ★ 2026-07-13 캠페인 단위 디자인(테마·아트디렉션·서체·프리헤더) — 신규 ALTER 컬럼
  parentCampaignId: string | null; // 재발송 자식이면 원본 campaign id (null = 원본)
  resendGeneration: number;        // 원본=0, 재발송본=1 — 재발송 1회 한도 판정
  createdBy: string | null;
  createdAt: Date;
}

/** 보내는 주소 없음(캠페인 만들기 409) — ★ 1206 §26-5 템플릿 메일 만들기가 차감 앞에서 같은 판정 · 같은 문장으로 멈춘다 */
export const emailFromMissingError = () => new UserFacingError(409, 'EMAIL_FROM_MISSING', '회사 메일 연결에 보내는 주소가 없어요. 메일 연결 설정에서 보내는 주소를 넣어 주세요.');

export interface CreateCampaignInput {
  companyId: string;
  createdBy: string;
  name: string;
  subject: string;
  htmlBody: string;
  textBody?: string;
  fromName?: string;
  fromEmail?: string;
  isAd?: boolean;
  aiGenerated?: boolean;
  sections?: unknown[] | null; // 비주얼 빌더 Section[] — 있으면 html_body는 렌더 산출물
  design?: EmailDesign | null; // ★ 2026-07-13 캠페인 단위 디자인 — 신규 ALTER 컬럼(미실행 시 throw → route 503)
  scheduledAt?: Date;
}

/**
 * customerId = 고객 DB 에서 고른 받는 사람의 고객 번호(★ 2026-11-14 C133 F2 ① · 내부용 — 받는 분마다 고르는 판정이 읽는다).
 *   개인화 값(customer)과 따로 둔다 = 글에 넣는 변수로 나가지 않는다. 직접 입력 · 고객 DB 에 없는 주소 = 없음.
 */
export interface EmailRecipient { email: string; name?: string; substitutions?: Record<string, string>; customer?: Record<string, any>; customerId?: string }

export interface SendCampaignInput {
  campaignId: string;
  recipients: EmailRecipient[];
  immediate?: boolean;
  /** ★ 2026-10-25 원장 #84 · #85 — false = 부르는 쪽이 실패를 자기 통지로 알린다(마케팅 플래너 · 잠금 + 통지) · 기본 = 이 엔진이 담당자에게 알린다 */
  notifyFailure?: boolean;
  /** ★1203 부르기 전에 이 시도를 선점했다(즉시 발송 · 다시 보내기 · 예약 일꾼 = true) — 기준 시각은 선점 때 적었으니 엔진은 건드리지 않는다 · 없으면(플래너) 엔진이 지금으로 적는다 */
  claimed?: boolean;
}

/**
 * ★ 2026-10-25 원장 #83 — 이 캠페인을 이미 받은 주소(소문자) — 발송 엔진의 재시도 멱등 · 보내기 응답의 「새로 나갈 수」가 같은 함수로 센다.
 *   옛: 엔진만 건너뛰고 응답 · 화면은 「N명에게 보내기 시작했어요」(실제 새로 나가는 수 ≠ N · 다 받은 메일이면 0통).
 */
export async function deliveredEmailsOf(campaignId: string): Promise<Set<string>> {
  const dRes = await query(
    `SELECT DISTINCT lower(email) AS email FROM email_events WHERE campaign_id = $1::uuid AND event_type = 'delivered'`,
    [campaignId],
  );
  return new Set<string>(dRes.rows.map((r: any) => String(r.email)));
}

/**
 * ★ 2026-10-25 원장 #88 — 메일 껍데기 조립 한 곳(광고면 제목 (광고) · 수신거부 꼬리 · 꼬리 자리 정리). 실발송 엔진 · 테스트 메일이 같은 함수를 쓴다.
 *   옛: 테스트 메일은 저장값 그대로라 (광고) 제목 · 수신거부 꼬리가 없었다(받아 본 메일 ≠ 고객이 받을 메일).
 *   수신거부 링크 실존 판정 — 마커 또는 개인 토큰 URL이 실제로 있어야 꼬리를 생략한다(본문에 「수신거부」 글자만 있으면 수단 0 = 법 위반).
 *   ★ 2026-07-13 디자인 3.0 — 꼬리는 EMAIL_FOOTER_SLOT(</body> 앞) 치환 · 슬롯 없는 옛 HTML = 말미에 붙인다.
 */
function hasUnsubLink(html: string): boolean { return html.includes(UNSUB_URL_MARKER) || html.includes('/api/email/u/'); }
function injectFooter(html: string, footer: string): string {
  return html.includes(EMAIL_FOOTER_SLOT) ? html.split(EMAIL_FOOTER_SLOT).join(footer) : (footer ? html + footer : html);
}
export function composeCampaignShell(campaign: { subject: string; htmlBody: string; isAd: boolean }, adFooter: string): { subject: string; html: string } {
  let subject = String(campaign.subject || '');
  const base = String(campaign.htmlBody || '');
  if (campaign.isAd) {
    if (!/^\s*[(（]\s*광고\s*[)）]/.test(subject)) subject = `(광고) ${subject}`; // 반각·전각 중복 방지
    return { subject, html: injectFooter(base, hasUnsubLink(base) ? '' : adFooter) };
  }
  return { subject, html: injectFooter(base, '') };
}

/** ★ 2026-10-25 원장 #84 · #85 — 메일 발송이 실패로 끝난 사유(고객 말) · 내부 원문은 message(로그) */
/** ★ 2026-10-25 R10 — 사용자 조건 오류 종류(상태 · 고객 문장 = userReason) · 내부 원문 = internal(로그) · 라우트 catch 의 글자 짐작 0 */
export class EmailSendFailure extends UserFacingError {
  constructor(public readonly userReason: string, public readonly internal: string, status: number = 409) {
    super(status, 'EMAIL_SEND_BLOCKED', userReason);
    this.name = 'EmailSendFailure';
  }
}

/**
 * ★ 2026-10-25 원장 #84 · #85 — 메일 발송이 실패로 끝나면 담당자에게 알린다(옛: 화면 상태 「보내지 못함」뿐 · 로그만 · 사람 0).
 *   받는 사람 = 캠페인을 만든 계정 → 회사 대표 관리자(담당자 통지 공용 함수 하나) · 통지 실패는 삼킨다(발송 상태 판정에 영향 0).
 *   발송 엔진(즉시 · 예약 · 미오픈 재발송)과 예약 워커의 엔진 앞 실패가 이 함수 하나를 부른다.
 */
export async function notifyEmailSendFailed(campaignId: string, userReason: string): Promise<void> {
  try {
    const r = await query(`SELECT company_id, created_by, name, subject FROM email_campaigns WHERE id = $1::uuid`, [campaignId]);
    const row = r.rows[0];
    if (!row) return;
    const { notifyOperatorAdmins } = await import('./continuous-operator');
    const label = String(row.name || row.subject || '이메일').slice(0, 40);
    await notifyOperatorAdmins(
      { adminPhoneNumbers: [], backupAdminPhone: null, companyId: row.company_id, createdBy: row.created_by || null },
      '[이메일] 발송하지 못함',
      `'${label}' 메일을 보내지 못했어요. ${userReason} 한줄로 이메일 화면에서 확인해 주세요.`,
      { noticeHeader: '[한줄로 이메일 안내문자]' },
    );
  } catch (e: any) {
    console.warn(`[Email] 발송 실패 통지 경고 (campaign ${campaignId}):`, e?.message);
  }
}

// ════════════════════════════════════════════════════════════════════
// Campaign CRUD
// ════════════════════════════════════════════════════════════════════

// ★ 2026-07-13 (Codex 지적 정정) — design 쓰기는 INSERT/UPDATE "이전"에 컬럼 실재를 확인한다.
//   후행 UPDATE가 컬럼 부재로 죽으면 캠페인 행만 생기거나(재시도 중복) 렌더된 html_body만 남고
//   테마가 유실되는 부분 상태가 된다 → 선확인으로 아무것도 안 쓰고 503(부분 상태 0).
//   캐시는 dm-brand-kit ensureColumn 패턴 미러(ALTER→reload 배포 순서 전제, 조회 오류는 미캐시 재시도).
let designColumnExists: boolean | null = null;
async function ensureDesignColumnOrThrow(): Promise<void> {
  // 양성만 캐시 — 음성 캐시는 ALTER 적용 후에도 재기동 전까지 503을 고정시킨다(자가 치유 불가, Codex 4R).
  //   ALTER 전 창에서만 design 쓰기당 1회 조회가 추가될 뿐이라 부하 무시 가능.
  if (designColumnExists !== true) {
    const res = await query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'email_campaigns' AND column_name = 'design'`,
    );
    if (res.rows.length === 0) {
      // 'column' + 'does not exist' 포함 — route handleDbMigrationError가 503 DB_MIGRATION_PENDING으로 변환
      throw new Error('email_campaigns.design column does not exist (ALTER 실행 필요)');
    }
    designColumnExists = true;
  }
}

/**
 * 신규 캠페인 생성 — fromEmail/fromName 기본값 = 회사 SMTP 설정 안 from_email/from_name 활용.
 */
export async function createEmailCampaign(input: CreateCampaignInput): Promise<EmailCampaign> {
  // ★ 2026-07-13 — design 동봉 생성은 INSERT 전에 컬럼 확인(부분 생성 차단 — Codex 지적)
  if (input.design && typeof input.design === 'object') await ensureDesignColumnOrThrow();
  // ★ 2026-07-14 (Codex 5R) — 후행 쓰기(sections/design/ai_generated)가 있는 예약 생성은 INSERT를 draft로
  //   시작하고 전 쓰기 성공 후에만 'scheduled'로 승격 — "scheduled 표시 = 콘텐츠 쓰기 완료" 불변식
  //   (후행 쓰기 실패 시 scheduled 행 잔존 → 스위퍼 오발송 클래스 구조 차단, 6원칙 ② 정신).
  const hasFollowUps = !!input.aiGenerated
    || (Array.isArray(input.sections) && input.sections.length > 0)
    || !!(input.design && typeof input.design === 'object');
  const deferSchedule = !!input.scheduledAt && hasFollowUps;
  // 회사 SMTP 설정 안 from_email/from_name 기본값 사용
  const smtpConfig = await getSmtpConfigPublic(input.companyId);
  const defaultFromEmail = input.fromEmail || smtpConfig?.fromEmail || '';
  // ★ 2026-09-27 R223 — 이름이 모두 비면 회사 이름(옛 '한줄로AI'는 보내는 회사가 아니다 · 발신자 CT와 같은 순서)
  const defaultFromName = input.fromName || (await resolveEmailSender(input.companyId, null)).name;

  if (!defaultFromEmail) {
    throw emailFromMissingError();
  }

  const result = await query(
    `INSERT INTO email_campaigns (
      id, company_id, created_by, name, subject, html_body, text_body,
      from_name, from_email, is_ad, scheduled_at, status,
      sent_count, open_count, click_count, bounce_count, unsubscribe_count,
      created_at, updated_at
    ) VALUES (
      gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5, $6,
      $7, $8, $9, $10, $11,
      0, 0, 0, 0, 0,
      NOW(), NOW()
    ) RETURNING *`,
    [
      input.companyId,
      input.createdBy,
      input.name.slice(0, 200),
      input.subject.slice(0, 200),
      input.htmlBody,
      input.textBody || null,
      defaultFromName.slice(0, 100),
      defaultFromEmail,
      !!input.isAd,
      input.scheduledAt || null,
      input.scheduledAt && !deferSchedule ? 'scheduled' : 'draft',
    ]
  );
  const campaign = mapRow(result.rows[0]);

  // ai_generated 마킹은 신규 컬럼(별도 ALTER) 참조 — 기존 INSERT 경로 무손상 위해 분리.
  // 컬럼 미존재(ALTER 전) 시 throw → 호출 route의 503 분기가 처리 (db_alter_safety_net).
  if (input.aiGenerated) {
    await query(`UPDATE email_campaigns SET ai_generated = true WHERE id = $1::uuid`, [campaign.id]);
    campaign.aiGenerated = true;
  }
  // 비주얼 빌더 sections + design — 신규 ALTER 컬럼이라 메인 INSERT 밖 별도 저장(기존 raw HTML 흐름 보존).
  //   ★ 2026-07-13 (Codex 2R) — 둘 다 있으면 단문 결합(부분 상태 창 최소화). design 컬럼 실재는
  //   함수 초입 ensureDesignColumnOrThrow가 선확인 — 여기 도달 = 컬럼 존재.
  //   잔여: INSERT↔이 UPDATE 사이 일시 DB 오류 시 테마 없는 draft 행 1개 가능 — 기존 sections/ai_generated와
  //   동일 클래스(무과금 draft — 사용자가 목록에서 재편집), 트랜잭션 도입은 별도 과제.
  const wantSections = Array.isArray(input.sections) && input.sections.length > 0;
  const wantDesign = !!(input.design && typeof input.design === 'object');
  if (wantSections && wantDesign) {
    await query(
      `UPDATE email_campaigns SET sections = $1::jsonb, design = $2::jsonb WHERE id = $3::uuid`,
      [JSON.stringify(input.sections), JSON.stringify(input.design), campaign.id],
    );
    campaign.sections = input.sections!;
    campaign.design = input.design!;
  } else if (wantSections) {
    await query(`UPDATE email_campaigns SET sections = $1::jsonb WHERE id = $2::uuid`, [JSON.stringify(input.sections), campaign.id]);
    campaign.sections = input.sections!;
  } else if (wantDesign) {
    await query(`UPDATE email_campaigns SET design = $1::jsonb WHERE id = $2::uuid`, [JSON.stringify(input.design), campaign.id]);
    campaign.design = input.design!;
  }
  // ★ 2026-07-14 (Codex 5R) — 전 후행 쓰기 성공 후에만 scheduled 승격(위 deferSchedule 주석 참조).
  if (deferSchedule) {
    await query(`UPDATE email_campaigns SET status = 'scheduled', updated_at = NOW() WHERE id = $1::uuid`, [campaign.id]);
    campaign.status = 'scheduled';
  }
  return campaign;
}

/**
 * ★ 2026-10-25 원장 #86 — 목록 = 최근순 한 쪽 + 다음 쪽 표지(옛: 최근 50개만 · 51번째부터 화면에서 사라졌다).
 *   다음 쪽 표지 = 마지막 행의 만든 시각 원문(::text · µs 보존) + id. 같은 시각이면 id 로 가른다.
 */
export async function listEmailCampaigns(
  companyId: string, limit: number = 50, ownerId?: string | null,
  cursor?: { before: string; beforeId: string } | null,
): Promise<{ rows: EmailCampaign[]; hasMore: boolean; next: { before: string; beforeId: string } | null }> {
  const cap = Math.min(Math.max(1, limit), 200);
  const params: any[] = [companyId, cap + 1];
  let where = 'company_id = $1::uuid';
  if (ownerId) { params.push(ownerId); where += ` AND created_by = $${params.length}::uuid`; }
  if (cursor) {
    params.push(cursor.before, cursor.beforeId);
    where += ` AND (created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
  }
  const result = await query(
    `SELECT *, created_at::text AS created_at_text FROM email_campaigns WHERE ${where}
     ORDER BY created_at DESC, id DESC LIMIT $2`,
    params
  );
  const page = result.rows.slice(0, cap);
  const last = page[page.length - 1];
  const hasMore = result.rows.length > cap;
  return { rows: page.map(mapRow), hasMore, next: hasMore && last ? { before: String(last.created_at_text), beforeId: String(last.id) } : null };
}

/**
 * ★1203 Team 다리 — 최근 발송(예약 · 보내는 중 · 끝) · 그 메일의 발송 기준 시각(sendBaseAt)을 정하는 유일한 곳.
 *   기준 시각 = 예약 → 예약 시각 / 보내는 중 · 끝 → 이번 시도의 기준 시각(send_base_at · 보내는 중으로 바뀌는 순간 emailSendingSet 이 한 번 적음
 *   = 예약 도래면 예약 시각 · 그 밖은 선점한 때) / 그 칸이 빈 옛 줄 → 끝 = 보낸 시각(sent_at) · 보내는 중 = updated_at / 다 없으면 만든 시각.
 *   거름 · 정렬 · 돌려주는 값이 같은 식 하나(옛: 예약 시각 먼저 = 실패한 예약을 나중에 즉시 다시 보낸 메일이 빠짐 · 보내는 중 updated_at = 배치마다 바뀜).
 *   칸 없음(C172-DDL-2 전) = 42703 → 다리 문이 503 DB_MIGRATION_PENDING(email_campaigns).
 *   ★ §26-10 D-1-2 floorAt = 끝난 메일(completed)이고 이번 시도의 기준 시각(send_base_at)이 있을 때 그 값(예약 도래 = 예약 시각 · 그 밖 = 선점한 때 = 둘 다 실제 시작보다 늦지 않음) · 그 밖 · 옛 줄 대체값 = null(거름 · 정렬 · base_at 0줄 변화).
 */
export async function listRecentSendEmailCampaigns(companyId: string, since: Date, limit = 500): Promise<Array<EmailCampaign & { sendBaseAt: Date; floorAt: Date | null }>> {
  const r = await query(
    `SELECT e.*, b.base_at FROM email_campaigns e
      CROSS JOIN LATERAL (SELECT COALESCE(CASE e.status WHEN 'scheduled' THEN e.scheduled_at
                                                       WHEN 'completed' THEN COALESCE(e.send_base_at, e.sent_at, e.updated_at)
                                                       ELSE COALESCE(e.send_base_at, e.updated_at) END, e.created_at) AS base_at) b
      WHERE e.company_id = $1::uuid AND e.status IN ('scheduled', 'sending', 'completed')
        AND b.base_at >= $2::timestamptz
      ORDER BY b.base_at DESC, e.id DESC
      LIMIT $3`,
    [companyId, since.toISOString(), limit],
  );
  return r.rows.map((row: any) => ({ ...mapRow(row), sendBaseAt: new Date(row.base_at), floorAt: row.status === 'completed' && row.send_base_at ? new Date(row.send_base_at) : null }));
}

/** ★ 2026-10-25 원장 #86 — 목록 머리 지표(전체 · 보낸 메일 · 오픈 · 클릭 · 반송)는 서버가 전체로 센다(옛: 화면이 불러온 50개로 셈) */
export async function emailCampaignTotals(companyId: string, ownerId?: string | null): Promise<{ total: number; sentCampaigns: number; sent: number; opens: number; clicks: number; bounces: number }> {
  const params: any[] = [companyId];
  const ownerClause = ownerId ? (params.push(ownerId), ' AND created_by = $2::uuid') : '';
  const r = await query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE sent_count > 0)::int AS sent_campaigns,
            COALESCE(SUM(sent_count), 0)::bigint AS sent, COALESCE(SUM(open_count), 0)::bigint AS opens,
            COALESCE(SUM(click_count), 0)::bigint AS clicks, COALESCE(SUM(bounce_count), 0)::bigint AS bounces
       FROM email_campaigns WHERE company_id = $1::uuid${ownerClause}`,
    params,
  );
  const x = r.rows[0] || {};
  return { total: Number(x.total) || 0, sentCampaigns: Number(x.sent_campaigns) || 0, sent: Number(x.sent) || 0, opens: Number(x.opens) || 0, clicks: Number(x.clicks) || 0, bounces: Number(x.bounces) || 0 };
}

export async function getEmailCampaign(companyId: string, campaignId: string, ownerId?: string | null): Promise<EmailCampaign | null> {
  const ownerClause = ownerId ? ' AND created_by = $3::uuid' : '';
  const params: any[] = [campaignId, companyId];
  if (ownerId) params.push(ownerId);
  const result = await query(
    `SELECT * FROM email_campaigns WHERE id = $1::uuid AND company_id = $2::uuid${ownerClause}`,
    params
  );
  return result.rows.length > 0 ? mapRow(result.rows[0]) : null;
}

export async function updateEmailCampaign(
  companyId: string,
  campaignId: string,
  patch: Partial<CreateCampaignInput>,
  ownerId?: string | null,
): Promise<EmailCampaign | null> {
  // 데이터 격리 — 담당자(ownerId 지정)는 본인 생성분만 수정. 아니면 null(라우트 404).
  if (ownerId) {
    const own = await query(
      `SELECT 1 FROM email_campaigns WHERE id = $1::uuid AND company_id = $2::uuid AND created_by = $3::uuid`,
      [campaignId, companyId, ownerId],
    );
    if (own.rows.length === 0) return null;
  }
  // ★ 2026-07-13 (Codex 2R) — design 동봉 수정은 컬럼 선확인 후 "메인 UPDATE 단문에 동승"
  //   (html_body·sections만 저장되고 테마가 유실되는 부분 갱신 자체가 불가능한 구조).
  //   design 미동봉 patch는 design 컬럼을 참조하지 않아 컬럼 부재(ALTER 전)여도 정상 동작.
  const hasDesign = patch.design !== undefined;
  if (hasDesign) await ensureDesignColumnOrThrow();
  const result = await query(
    `UPDATE email_campaigns SET
       name = COALESCE($3, name),
       subject = COALESCE($4, subject),
       html_body = COALESCE($5, html_body),
       text_body = COALESCE($6, text_body),
       from_name = COALESCE($7, from_name),
       from_email = COALESCE($8, from_email),
       is_ad = COALESCE($9, is_ad),
       scheduled_at = COALESCE($10, scheduled_at),
       sections = COALESCE($11::jsonb, sections),
       ${hasDesign ? 'design = $12::jsonb,' : ''}
       updated_at = NOW()
     WHERE id = $1::uuid AND company_id = $2::uuid
     RETURNING *`,
    [
      campaignId,
      companyId,
      patch.name ?? null,
      patch.subject ?? null,
      patch.htmlBody ?? null,
      patch.textBody ?? null,
      patch.fromName ?? null,
      patch.fromEmail ?? null,
      patch.isAd === undefined ? null : patch.isAd,
      patch.scheduledAt ?? null,
      Array.isArray(patch.sections) && patch.sections.length > 0 ? JSON.stringify(patch.sections) : null,
      // design: null = 명시 초기화(기본 룩 복귀) — jsonb null 저장
      ...(hasDesign ? [patch.design ? JSON.stringify(patch.design) : null] : []),
    ]
  );
  return result.rows.length > 0 ? mapRow(result.rows[0]) : null;
}

export async function deleteEmailCampaign(companyId: string, campaignId: string, ownerId?: string | null): Promise<boolean> {
  const ownerClause = ownerId ? ' AND created_by = $3::uuid' : '';
  const params: any[] = [campaignId, companyId];
  if (ownerId) params.push(ownerId);
  const result = await query(
    `DELETE FROM email_campaigns WHERE id = $1::uuid AND company_id = $2::uuid${ownerClause} RETURNING id`,
    params
  );
  return result.rows.length > 0;
}

// ════════════════════════════════════════════════════════════════════
// 발송 — 회사 SMTP relay 활용 (CT-85 sendEmail 호출)
// ════════════════════════════════════════════════════════════════════

/**
 * 광고성 이메일 법정 footer (정보통신망법 §50④ — 전송자 명칭 + 연락처 + 수신거부 방법).
 *
 * ★ 2026-09-16 (임은지 접수 `cmu3m2hey03nsjnludt2b1zv6`) 문구를 함수로 뽑은 이유:
 *   편집기의 "수신거부 링크 표시" 토글이 이메일에서는 한 번도 반영되지 않았다는 접수였고,
 *   그 처방이 **편집 미리보기에 실제로 붙을 문구를 보여주는 것**이라 발송 엔진 밖에서도 같은 문장이 필요해졌다.
 *   문장을 두 곳에 적으면 한쪽만 고쳐져 "미리보기와 실제 메일이 다르다"가 된다 — 여기가 유일한 출처다.
 *
 * ⛔ `unsubHref`는 호출부가 정한다. 발송은 `UNSUB_URL_MARKER`(수신자별 개인 토큰 URL로 치환됨),
 *   미리보기는 누를 데가 없는 자리 표시다. **미리보기 경로에 마커를 넘기지 마라** — 저장 HTML에 섞이면
 *   `hasUnsubLink` 판정이 참이 되어 진짜 법정 footer가 통째로 생략된다(전송자 명칭·연락처까지 사라진다).
 *
 * ⛔ 발신자 이름·주소는 **여기서 이스케이프한다**(Codex 1R `high`). 둘 다 사람이 적는 값이고
 *   SMTP 설정·캠페인 어디에도 HTML 제한이 없다. 옛 인라인 문자열도 이스케이프가 없었는데,
 *   문구를 이 함수로 모은 김에 **발송·미리보기 두 경로를 한 자리에서 닫는다** — 호출부마다 이스케이프를
 *   덧대면 새 호출부가 생길 때 또 빠진다. 편집 미리보기는 `srcDoc` 으로 그려지므로 그쪽이 더 위험했다.
 */
export function buildEmailAdFooter(fromName: string, fromEmail: string, unsubHref: string): string {
  return `\n\n<hr><p style="font-size:11px;color:#999;text-align:center">본 메일은 ${escapeEmailText(fromName)}(${escapeEmailText(fromEmail)})의 광고 정보입니다. 수신을 원하지 않으시면 <a href="${unsubHref}">수신거부</a>를 눌러주세요.</p>`;
}

/**
 * ★ 2026-09-27 한줄로 V2 R227 — 텍스트 본문(text/plain)용 광고 표기. 문장은 HTML footer와 같다(한 곳에서 바꾼다).
 * 텍스트로 여는 수신자에게도 전송자 명칭·연락처·수신거부 방법이 보여야 한다(정보통신망법 §50④).
 */
export function buildEmailAdFooterText(fromName: string, fromEmail: string, unsubUrl: string): string {
  return `\n\n----\n본 메일은 ${fromName}(${fromEmail})의 광고 정보입니다. 수신을 원하지 않으시면 다음 주소에서 수신거부할 수 있습니다: ${unsubUrl}`;
}

/**
 * ★ 2026-09-27 한줄로 V2 R223·R226 — 이 메일이 **실제로** 찍힐 발신자(From = 법정 footer = 미리보기).
 *   이름 = 캠페인 발신자 이름 → 회사 SMTP 설정 이름 → 회사 이름(옛 기본값 '한줄로AI'는 보내는 회사가 아니라 법정 명칭으로 틀렸다).
 *   주소 = 실제로 보내는 회사 SMTP 설정 주소(sendEmail이 늘 이 주소로 보낸다 · 캠페인 주소가 달라도 From은 설정 주소였다).
 * 옛 코드는 footer를 캠페인 값으로, From을 SMTP 값으로 찍어 둘이 갈릴 수 있었다(R226).
 */
export async function resolveEmailSender(
  companyId: string,
  campaign: { fromName?: string | null; fromEmail?: string | null } | null,
): Promise<{ name: string; email: string }> {
  const smtp = await getSmtpConfigPublic(companyId);
  let name = String(campaign?.fromName || '').trim() || String(smtp?.fromName || '').trim();
  if (!name) {
    const co = await query('SELECT company_name FROM companies WHERE id = $1', [companyId]);
    name = String(co.rows[0]?.company_name || '').trim();
  }
  return { name, email: String(smtp?.fromEmail || '').trim() };
}

/** 미리보기 수신거부 자리 표시 — 누를 곳이 없다는 뜻. ⛔ 마커(UNSUB_URL_MARKER)를 쓰지 않는다(위 주석). */
export const EMAIL_PREVIEW_UNSUB_HREF = '#';

/**
 * 편집 미리보기 HTML에 **실제로 붙을** 광고 footer를 채워 돌려준다(응답 전용 — 저장·발송 HTML 무관).
 *
 * 발신자는 **그 캠페인이 실제로 쓸 값**이어야 한다. 순서가 곧 발송 규칙이다:
 *   ① 이미 저장된 캠페인이면 그 행의 `from_name`·`from_email`(발송이 쓰는 값 · `sendEmailCampaign`)
 *   ② 신규 작성 중이면 `createEmailCampaign`과 같은 기본값 규칙(회사 SMTP 설정 → 없으면 한줄로AI)
 * ⛔ ①을 빼면 안 된다(Codex 1R `medium`). 캠페인별 발신자 지정이 실재하고(목록 화면의 "발신자 이름" 칸),
 *   SMTP 설정을 나중에 바꾼 회사도 있다. 그때 미리보기만 새 설정을 보여주면 **사용자가 확인한 전송자와
 *   수신함에 찍히는 전송자가 갈린다** — 법정 문구에서 그 불일치는 그냥 틀린 표기다.
 * 광고성이 아니면 슬롯만 지운다 — 그 경우 실제 발송에도 footer가 붙지 않기 때문이다.
 */
export async function withEmailPreviewAdFooter(
  html: string,
  companyId: string,
  isAd: boolean,
  campaign?: { fromName?: string | null; fromEmail?: string | null } | null,
): Promise<string> {
  if (!html.includes(EMAIL_FOOTER_SLOT)) return html;
  if (!isAd) return html.split(EMAIL_FOOTER_SLOT).join('');
  // ⛔ 캠페인이 있으면 **그 두 값을 묶어서 그대로** 쓴다. 이름만 폴백을 태우면 발송에는 없는
  //   조합(캠페인 주소 + 회사 설정 이름)이 미리보기에만 생긴다 — 발송은 `sendEmailCampaign`이
  //   campaign.fromName·fromEmail을 폴백 없이 쓰기 때문이다. 미리보기가 실물보다 친절해지면 그것도 거짓이다.
  //   (생성 시 두 값은 회사 SMTP 설정으로 이미 채워지고, fromEmail 없이는 캠페인이 만들어지지 않는다.)
  // ★ 2026-09-27 R226 — 발송과 같은 CT(resolveEmailSender)로 정한다. 신규 작성 중(campaign 없음)이면 저장 뒤 붙을 값과 같다.
  const sender = await resolveEmailSender(companyId, campaign || null);
  return html.split(EMAIL_FOOTER_SLOT)
    .join(buildEmailAdFooter(sender.name, sender.email, EMAIL_PREVIEW_UNSUB_HREF));
}

/**
 * ★1203 발송 시도 시작 = email_campaigns 를 status 'sending' 으로 바꾸는 UPDATE 의 SET 조각(소유 한 곳 · Team 캠페인 목록의 보낸 시각 · 설계서 Team §25-5 C1)
 *   쓰는 곳 넷 = 즉시 발송 선점 · 다시 보내기 선점(routes/email.ts) · 예약 도래 선점(email-send-sweeper) · 발송 엔진
 *   이번 시도의 기준 시각 send_base_at = 예약 도래(scheduledRun) → 예약 시각 · 그 밖 → 지금 · 선점 뒤 엔진(claimed) = 적지 않음(선점 때 적은 값 그대로)
 *   시도를 누가 시작했는지는 상태로 짐작하지 않고 부르는 쪽이 넘긴다(앞선 시도가 보내는 중에 멈춘 줄을 다시 보내도 새 시도 = 새 값).
 *   배치 진행(updated_at)과 따로 둬서 보내는 중 · 끝난 뒤에도 값이 그대로다. 칸이 없으면(C172-DDL-2 전) 종전 SET 그대로.
 *   칸 판정 = 이미 읽은 줄(SELECT *)이 있으면 그 줄(조회 0) · 없으면 칸 판정 CT(조회 실패 = 던진다 = 이번 시도를 시작하지 않는다 · 기준 시각 없이 보내는 길 0)
 */
export async function emailSendingSet(opts: { scheduledRun?: boolean; claimed?: boolean; row?: Record<string, unknown> } = {}): Promise<string> {
  const has = !opts.claimed && (opts.row ? 'send_base_at' in opts.row : await hasAgencyColumn({ query }, 'send_base_at', 'email_campaigns'));
  const base = has ? `send_base_at = ${opts.scheduledRun ? 'COALESCE(scheduled_at, NOW())' : 'NOW()'}, ` : '';
  return `${base}status = 'sending', updated_at = NOW()`;
}

/**
 * 캠페인 발송 — 회사 admin SMTP relay 활용. 옛 SendGrid 흐름 영구 폐기.
 * 흐름:
 *   1. 회사 SMTP 설정 완료 검증 (미완료 시 차단)
 *   2. recipients 0건 검증 (Zero-Count 영구 룰)
 *   3. status = 'sending' 갱신
 *   4. 광고성 prefix + 무료거부 자동 합성 (is_ad = true 시)
 *   5. recipients batch 100건 단위 — 회사 SMTP 한도 보호 (Google Workspace 2,000건/일 등 회사별 한도 다양)
 *   6. 발송 완료 후 status = 'completed' 갱신
 *   7. 발송 실패 시 status = 'failed' 갱신 + 에러 throw
 */
export async function sendEmailCampaign(input: SendCampaignInput): Promise<{ messageId: string; sentCount: number }> {
  try {
    return await sendEmailCampaignInner(input);
  } catch (err: any) {
    if (input.notifyFailure !== false) {
      await notifyEmailSendFailed(input.campaignId, err instanceof EmailSendFailure ? err.userReason : '발송 중 문제가 생겼어요.');
    }
    throw err;
  }
}

async function sendEmailCampaignInner(input: SendCampaignInput): Promise<{ messageId: string; sentCount: number }> {
  // 캠페인 조회
  const campaignRes = await query(
    `SELECT * FROM email_campaigns WHERE id = $1::uuid`,
    [input.campaignId]
  );
  if (campaignRes.rows.length === 0) {
    throw new UserFacingError(404, 'CAMPAIGN_NOT_FOUND', '캠페인을 찾을 수 없어요.');
  }
  const campaign = mapRow(campaignRes.rows[0]);

  // 회사 SMTP 설정 검증
  const smtpReady = await isSmtpConfigured(campaign.companyId);
  if (!smtpReady) {
    throw new EmailSendFailure('회사 메일 연결이 끝나지 않았어요. 관리 메뉴에서 회사 메일을 연결해 주세요.', '회사 SMTP 설정 미완료. 회사 admin이 SMTP 정보 등록 후 발송 진입 의무');
  }

  // ★ 2026-07-12 발송 엔진 단일 길목 placeholder 가드 (Codex HIGH 정정) —
  //   라우트/스위퍼 개별 검사만으론 엔진 직접 호출 경로(재발송 자식·subjectOverride)가 빠진다.
  //   미입력 자리 잔존 = 어떤 경로로도 발송 불가(AI 임의 혜택 영구 룰의 마지막 방어선).
  // ★ 2026-10-24 세 채널 구조체크 ⑥ — 판정 = 즉시 발송 · 완성과 같은 CT(채울 자리 + 링크 결함). 옛: 채울 자리만 봐서
  //   예약 뒤 고친(PATCH) 본문의 깨진 링크가 예약 · 재발송 · 플래너 길로 그대로 나갔다.
  // ★ 1206 §26-5 D-2 — 관문 하나(본문 잠금 + 템플릿 메일 잠금) · 즉시 · 예약 일꾼 · 플래너 · 다시 보내기가 모두 지나는 길목
  const contentBlock = await emailReleaseBlocker({ companyId: campaign.companyId, userId: campaign.createdBy ?? null }, { subject: campaign.subject, htmlBody: campaign.htmlBody, textBody: campaign.textBody, sections: campaign.sections });
  if (contentBlock) {
    await query(
      `UPDATE email_campaigns SET status = 'failed', updated_at = NOW() WHERE id = $1::uuid`,
      [campaign.id],
    );
    throw new EmailSendFailure(contentBlock.error, contentBlock.error);
  }

  // Zero-Count 영구 원칙
  if (input.recipients.length === 0) {
    throw new EmailSendFailure('받을 사람이 0명이라 보내지 않았어요.', '수신자 0건. Zero-Count 영구 원칙 발송 차단.');
  }
  // ★ 2026-10-24 세 채널 구조체크 ① — 거부 신호를 남긴 주소는 어떤 경로로 와도 보내지 않는다(이 엔진이 단일 길목 · 조회 실패 = 던진다 = 발송 안 함)
  const allowed = await filterEmailSuppressed(campaign.companyId, input.recipients);
  if (allowed.excludedCount > 0) {
    console.log(`[Email] 거부 신호 주소 ${allowed.excludedCount}건 제외 (campaign ${campaign.id})`);
  }
  // 거른 뒤 0건도 Zero-Count(0명 「발송 완료」를 만들지 않는다 · 호출부 = 예약 워커 · 재발송 · 플래너가 실패로 처리)
  if (allowed.recipients.length === 0) {
    throw new EmailSendFailure('보낼 수 있는 주소가 0건이에요(수신거부 · 반송 · 스팸 신고 주소 제외).', '보낼 수 있는 주소가 0건입니다(수신거부 · 반송 · 스팸 신고 주소 제외).');
  }

  // ★ 2026-07-12 재시도 멱등 (Codex MEDIUM 정정) — 부분 실패 후 같은 캠페인을 다시 발송할 때
  //   이미 delivered 기록된 수신자는 스킵(중복 발송 차단). 첫 발송은 delivered 0건이라 무영향.
  //   totalAccepted를 과거 발송분에서 시작해 sent_count 누적이 재시도에도 정확하게 유지된다.
  let alreadyDelivered = new Set<string>();
  try {
    alreadyDelivered = await deliveredEmailsOf(campaign.id);
  } catch { /* 조회 실패 = 스킵 없이 기존 동작(발송 우선) */ }
  const sendTargets = alreadyDelivered.size > 0
    ? allowed.recipients.filter((r) => !alreadyDelivered.has(r.email.toLowerCase()))
    : allowed.recipients;
  if (alreadyDelivered.size > 0) {
    console.log(`[Email] 재시도 멱등 — 기발송(delivered) ${allowed.recipients.length - sendTargets.length}건 스킵 (campaign ${campaign.id})`);
  }

  // 발송 직전 status 갱신 · ★1203 시도 시작 조각(emailSendingSet) — 선점한 길(claimed) = 선점 때 적은 기준 시각 그대로 · 선점 없이 온 길(플래너) = 지금
  //   칸 판정 = 위에서 읽은 줄(따로 조회하지 않는다)
  await query(
    `UPDATE email_campaigns SET ${await emailSendingSet({ claimed: input.claimed, row: campaignRes.rows[0] })} WHERE id = $1::uuid`,
    [campaign.id]
  );

  // 섹션 캠페인이면 수신자별로 Section[]을 렌더(변수 치환 + 조건부 표시). 섹션 없으면 기존 html_body 경로(무회귀).
  // ★ 1206 §26-5 — 템플릿 메일 머리 · 꼬리 = 보낼 때의 회사 정보(만든 뒤 저장한 회사 정보가 들어가게 · DM 발행 맞춤과 같은 함수 · 읽기만)
  const savedSections = Array.isArray(campaign.sections) ? (campaign.sections as Section[]) : [];
  const campaignSections = isTemplateEmail(savedSections) ? ((await syncTemplateFrame({ companyId: campaign.companyId, userId: campaign.createdBy ?? null }, savedSections, undefined, null)) as Section[]) : savedSections;
  const hasSections = campaignSections.length > 0;
  // ★ 2026-11-14 C133 F2 ① — 「받는 분마다 관심 상품을 앞에」 판정은 발송 한 번에 한 번(켠 묶음이 있고 추천 상품이 열린 회사)
  const recoOrder = hasSections && await recoOrderOn(campaignSections, campaign.companyId);
  const brandKit = hasSections ? await brandKitOf({ companyId: campaign.companyId, userId: campaign.createdBy ?? null }) : null;   // ★ 1216 C190 범위 = 캠페인 작성자
  // ★ 1206 §26-5 C-4 · C-5 템플릿 메일 = 받는 분마다 평문 · 이벤트 알림 = 받는 분마다 링크(고객 기록 = 그 이벤트 DM 토큰 · 없음 = 공개)
  //   템플릿 메일이 아니면 토큰 · ctx 0 · 평문 = 저장값(지금 그대로)
  const tplEmail = isTemplateEmail(campaignSections);
  const noticeDmIds = new Set(campaignSections.flatMap((s: any) => (s?.type === 'tpl' && s.props?.block === 'event_notice' && s.props?.fields?.event_dm_id ? [String(s.props.fields.event_dm_id)] : [])));
  // 정보통신망법 §50④ — 전송자 명칭 + 연락처(발신 이메일) + 수신거부 방법 명시
  // ★ 2026-09-27 R226 — 실제 From과 같은 발신자(CT) · From 이름도 이 값으로 보낸다(아래 sendEmail fromName)
  const sender = await resolveEmailSender(campaign.companyId, campaign);
  const adFooter = buildEmailAdFooter(sender.name, sender.email, UNSUB_URL_MARKER);
  // 광고성 prefix + 무료거부 자동 합성 — 수신거부는 마커로 두고 발송 시 수신자별 개인 토큰 URL로 치환(applyTracking)
  const shell = composeCampaignShell(campaign, adFooter);
  const finalSubject = shell.subject;
  let finalHtml = shell.html;

  let lastMessageId = '';
  let totalAccepted = alreadyDelivered.size; // 재시도 시 과거 발송분 유지 — sent_count 정확
  let totalRejected = 0;

  try {
    // SMTP relay batch 100건 단위 — 회사 SMTP 한도 보호
    const BATCH_SIZE = 100;
    for (let i = 0; i < sendTargets.length; i += BATCH_SIZE) {
      const batch = sendTargets.slice(i, i + BATCH_SIZE);
      for (const recipient of batch) {
        try {
          // 섹션 캠페인 = 수신자별 개인화 렌더(변수+조건부). 섹션 없으면 기존 html_body 경로(무회귀).
          let personalizedHtml: string;
          let personalizedSubject: string;
          // ★ 2026-09-27 한줄로 V2 R404(Codex 차수3 2R) — 고객 변수 렌더는 값 삽입({{이름}}·substitutions)보다 먼저.
          //   남길 토큰 = {{이름}}·substitutions 키·수신거부 마커(아래에서 값·URL을 넣는다 · 넣은 값은 다시 파싱하지 않는다).
          const keepKeys = ['이름', UNSUB_URL_MARKER.slice(2, -2), ...Object.keys(recipient.substitutions || {})];
          // 토큰 글자 = 이 받는 분의 렌더가 그 이벤트 링크를 실제로 그릴 때만 만든다(표시 조건으로 빠진 알림 = 토큰 0 · HTML · 평문 = 같은 토큰 하나)
          //   줄은 SMTP 가 받은 뒤 delivered 와 한 트랜잭션(C-5) = 그린 링크의 토큰만 남는다
          const dmTokenOf = new Map<string, string>();
          const dmLink = noticeDmIds.size > 0
            ? (id: string, code: string) => {
                if (!recipient.customerId || !noticeDmIds.has(id)) return dmRecipientLink(code, 'public');
                let token = dmTokenOf.get(id);
                if (!token) { token = generateDmToken(24); dmTokenOf.set(id, token); }
                return dmRecipientLink(code, { token });
              }
            : undefined;
          let tplText: string | undefined;
          if (hasSections) {
            const cust = recipient.customer || { name: recipient.name || '고객' };
            const resolved = resolveEmailSectionsForCustomer(campaignSections, cust);
            const ordered = await markRecoFront(resolved, recipient.customerId ?? null, campaign.companyId, recoOrder);
            let body = renderEmailSections(ordered, { brandKit, design: campaign.design, publicBase: process.env.PUBLIC_BASE_URL, ...(dmLink ? { dmLink } : {}) });
            // 템플릿 메일 평문 = 같은 섹션 · 같은 링크로 받는 분마다(저장값 아님 · HTML 과 같은 주소)
            if (tplEmail) tplText = extractEmailText(ordered, dmLink ? { dmLink } : {});
            body = injectFooter(body, campaign.isAd && !hasUnsubLink(body) ? adFooter : '');
            personalizedHtml = body;
            personalizedSubject = renderEmailTextKeepingTokens(finalSubject, cust, keepKeys);
          } else if (recipient.customer) {
            // 섹션 없는 직접 HTML — HTML에는 이스케이프한 고객 사본(값이 <!-- 이면 뒤의 수신거부 안내가 주석으로 숨는다) · 제목은 원문.
            personalizedHtml = renderEmailTextKeepingTokens(finalHtml, escapeCustomerForHtml(recipient.customer), keepKeys);
            personalizedSubject = renderEmailTextKeepingTokens(finalSubject, recipient.customer, keepKeys);
          } else {
            personalizedHtml = finalHtml;
            personalizedSubject = finalSubject;
          }
          // ★ 2026-09-27 R227 — 텍스트 본문도 수신자별로 만든다(옛 코드는 원문 그대로 붙여 {{변수}}가 보이고 광고 표기가 빠졌다).
          const textCust = hasSections ? (recipient.customer || { name: recipient.name || '고객' }) : recipient.customer;
          let personalizedText: string | undefined = tplText !== undefined
            ? tplText
            : campaign.textBody
              ? (textCust ? renderEmailTextKeepingTokens(campaign.textBody, textCust, keepKeys) : campaign.textBody)
              : undefined;
          // 개인화 변수 치환 (substitutions {{변수}} 패턴 — 수동 HTML backward compat)
          if (recipient.substitutions) {
            for (const [key, value] of Object.entries(recipient.substitutions)) {
              const pattern = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'g');
              personalizedHtml = personalizedHtml.replace(pattern, value);
              personalizedSubject = personalizedSubject.replace(pattern, value);
              if (personalizedText) personalizedText = personalizedText.replace(pattern, value);
            }
          }
          // {{이름}} 기본 개인화 — 이름 없는 수신자도 토큰 원문이 남지 않게 '고객' fallback
          const nameForToken = recipient.name || '고객';
          // ★ 2026-09-27 한줄로 V2 R404(Codex 차수3 1R) — HTML에 들어가는 고객 값은 이스케이프(값이 <!-- 이면 뒤의 수신거부 안내가 주석으로 숨는다).
          //   제목·텍스트 본문은 HTML이 아니라 원문 그대로.
          personalizedHtml = personalizedHtml.replace(/\{\{\s*이름\s*\}\}/g, escapeEmailText(nameForToken));
          personalizedSubject = personalizedSubject.replace(/\{\{\s*이름\s*\}\}/g, nameForToken);
          if (personalizedText) personalizedText = personalizedText.replace(/\{\{\s*이름\s*\}\}/g, nameForToken);

          // 오픈 픽셀 + 클릭 래핑 + 개인 토큰 수신거부 URL 치환 (수신자별)
          personalizedHtml = applyTracking(personalizedHtml, campaign.id, recipient.email);

          // ★ 2026-07-12 최종 방어선 (Codex MEDIUM 정정) — 미해결 {{...}} 토큰 잔존 제거.
          //   수동 HTML의 substitutions 밖 변수({{ customer.grade }} 등)가 원문 그대로 수신자에게
          //   노출되는 것을 차단. 수신거부 마커는 applyTracking이 이미 URL로 치환한 뒤라 안전.
          personalizedHtml = personalizedHtml.replace(/\{\{[^{}]*\}\}/g, '');
          personalizedSubject = personalizedSubject.replace(/\{\{[^{}]*\}\}/g, '');
          if (personalizedText) {
            personalizedText = personalizedText.replace(/\{\{[^{}]*\}\}/g, '');
            // 광고면 텍스트에도 (광고)·전송자·수신거부 주소(정보통신망법 §50④ · HTML과 같은 문장)
            if (campaign.isAd) {
              if (!/^\s*[(（]\s*광고\s*[)）]/.test(personalizedText)) personalizedText = `(광고) ${personalizedText}`;
              personalizedText += buildEmailAdFooterText(sender.name, sender.email, buildUnsubscribeUrl(campaign.id, recipient.email));
            }
          }

          const result = await sendEmail({
            companyId: campaign.companyId,
            to: recipient.name ? { email: recipient.email, name: recipient.name } : recipient.email,
            subject: personalizedSubject,
            htmlBody: personalizedHtml,
            textBody: personalizedText,
            fromName: sender.name,
            // 광고 메일 = List-Unsubscribe + One-Click(RFC 8058) — Gmail/Yahoo 대량 발송 요건 + 원클릭 수신거부.
            //   POST /api/email/u/:token이 본문 없이 수신거부를 처리하므로 One-Click 규격과 그대로 호환.
            headers: campaign.isAd
              ? {
                  'List-Unsubscribe': `<${buildUnsubscribeUrl(campaign.id, recipient.email)}>`,
                  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                }
              : undefined,
          });
          lastMessageId = result.messageId || lastMessageId;
          const acceptedN = result.accepted.length;
          totalAccepted += acceptedN;
          totalRejected += result.rejected.length;
          // 발송 성공 수신자 = delivered 이벤트 적재 (수신자별 이력/미오픈자 추출 토대). 실패해도 발송 흐름 유지.
          if (acceptedN > 0) {
            try {
              await recordEmailEvent({
                campaignId: campaign.id,
                email: recipient.email,
                eventType: 'delivered',
                occurredAt: new Date(),
                ...(dmTokenOf.size > 0 && recipient.customerId
                  ? { dmTokens: [...dmTokenOf].map(([dmId, token]) => ({ dmId, companyId: campaign.companyId, customerId: recipient.customerId!, token })) }
                  : {}),
              });
            } catch (evErr: any) {
              console.warn(`[Email] delivered 기록 실패 (${recipient.email}): ${evErr?.message}`);
            }
          }
        } catch (sendErr: any) {
          totalRejected += 1;
          console.warn(`[Email] 개별 발송 실패 (${recipient.email}): ${sendErr?.message}`);
          // ★ 2026-09-27 한줄로 V2 R228 — 수신 서버가 주소를 영구 거부(받는 사람 단계 5xx)하면 반송으로 기록한다
          //   (반송률·무효 주소 발송 중단의 근거 · 반송 자동 처리는 recordEmailEvent가 소유). 일시 오류·인증 오류는 기록하지 않는다.
          if (isPermanentSmtpRejection(sendErr)) {
            await recordEmailEvent({
              campaignId: campaign.id,
              email: recipient.email,
              eventType: 'bounce',
              reason: String(sendErr?.response || sendErr?.message || 'SMTP 거부').slice(0, 300),
              occurredAt: new Date(),
            }).catch((bErr: any) => console.warn(`[Email] 반송 기록 실패 (${recipient.email}): ${bErr?.message}`));
          }
        }
      }
      // batch 완료마다 sent_count + updated_at 갱신 — 진행 폴링 + sweeper 정체 감지(살아있음 신호)
      await query(
        `UPDATE email_campaigns SET sent_count = $2, updated_at = NOW() WHERE id = $1::uuid`,
        [campaign.id, totalAccepted]
      );
      // batch 간 1초 sleep — 회사 SMTP rate-limit 차단
      if (i + BATCH_SIZE < sendTargets.length) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }

    // ★ 2026-10-25 원장 #84 — 한 통도 못 나갔으면(회사 메일 인증 오류 등 수신자마다 실패) 완료가 아니라 실패다(옛: completed · 보낸 수 0 · 사람 0)
    if (sendTargets.length > 0 && totalAccepted === 0) {
      throw new EmailSendFailure('회사 메일 서버가 한 통도 받지 않았어요. 회사 메일 연결 정보(계정 · 비밀번호 · 발송 한도)를 확인해 주세요.', `전원 실패 ${totalRejected}건`, 502);   // 메일 서버가 거절 = 502
    }
    await query(
      `UPDATE email_campaigns SET
         status = 'completed',
         sent_at = NOW(),
         sent_count = $2,
         updated_at = NOW()
       WHERE id = $1::uuid`,
      [campaign.id, totalAccepted]
    );

    // 인비토AI 학습 적재 — 이메일 발송 단일 길목(즉시·예약 공통). fire-and-forget, source_ref(campaignId) 멱등, 발송·돈 영향 0.
    //   finalMessage = 원본 제목+본문(광고 footer 합성 전). 마스킹은 logTrainingData가 별도. metrics = 발송 실측(시도/성공/실패).
    //   ★ 재발송 자식(parentCampaignId)은 부모와 같은 카피라 문안 학습 코퍼스 이중 계상 방지 — 학습 적재 skip.
    //     (반응·채널 성과는 ai-memory-accumulator가 email_campaigns에서 별도 반영하므로 여기서 막는 건 카피 코퍼스뿐)
    if (!campaign.parentCampaignId) {
      void logCampaignTraining({
        campaignId: campaign.id,
        companyId: campaign.companyId,
        messageType: 'EMAIL',
        isAd: campaign.isAd,
        targetCount: input.recipients.length,
        finalMessage: buildEmailTrainingMessage(campaign.subject, campaign.textBody, campaign.htmlBody),
        finalSource: campaign.aiGenerated ? 'selected_as_is' : 'manual',
        authorship: campaign.aiGenerated ? 'path_ai' : 'path_manual',
        sendAt: new Date(),
      })
        .then(() => updateTrainingMetrics({
          sourceRef: getSourceRef(campaign.id),
          sentCount: totalAccepted + totalRejected,
          successCount: totalAccepted,
          failCount: totalRejected,
        }))
        .catch(() => {});
    }

    return { messageId: lastMessageId, sentCount: totalAccepted };
  } catch (err: any) {
    await query(
      `UPDATE email_campaigns SET status = 'failed', updated_at = NOW() WHERE id = $1::uuid`,
      [campaign.id]
    );
    throw err;
  }
}

// ════════════════════════════════════════════════════════════════════
// Event 트래킹 (외부 호출 — SMTP relay 안 자체 webhook 활용 X)
//   D215+ 정정: 옛 SendGrid Event Webhook 호출 흐름 영구 폐기.
//   회사 admin 본인 SMTP relay 활용 = open/click 트래킹 영역 = 자체 픽셀/링크 추적 imported 흐름.
// ════════════════════════════════════════════════════════════════════

export interface EmailEventInput {
  campaignId: string;
  email: string;
  eventType: 'open' | 'click' | 'bounce' | 'unsubscribe' | 'spam_report' | 'dropped' | 'delivered';
  url?: string;
  reason?: string;
  occurredAt: Date;
  /** ★ 1206 §26-5 C-5 템플릿 메일 이벤트 링크 토큰 — delivered 일 때만 · 받은 분 기록과 한 트랜잭션(둘 다 있거나 둘 다 없음) */
  dmTokens?: Array<{ dmId: string; companyId: string; customerId: string; token: string }>;
}

export async function recordEmailEvent(input: EmailEventInput): Promise<void> {
  const { campaignId, email, eventType, url, reason, occurredAt } = input;
  const dmTokens = eventType === 'delivered' ? (input.dmTokens || []) : [];

  // 캠페인 통계 갱신 — 고유 수신자 1회만 카운트 (같은 사람 반복 오픈/클릭에 카운터 부풀림 차단 → 오픈율 100% 초과 방지).
  //   delivered = 카운터 없음. open/click/unsubscribe/bounce = 해당 email 첫 이벤트일 때만 +1.
  const column = {
    open: 'open_count',
    click: 'click_count',
    bounce: 'bounce_count',
    unsubscribe: 'unsubscribe_count',
    spam_report: 'bounce_count',
    dropped: 'bounce_count',
    delivered: null,
  }[eventType];

  // ★ 2026-09-27 한줄로 V2 R121 — 첫 발생 판정과 적재·카운터를 (캠페인·주소·유형) 잠금 안에서 한 번에 한다.
  //   옛: 적재 뒤 캠페인 전체를 COUNT(캠페인 선두 인덱스라 전체 스캔)하고 잠금 없이 +1이라, 동시 오픈이면 고유 오픈이 빠지거나 두 번 셌다.
  //   이제: 있는지 1행만 확인(LIMIT 1) · 같은 키의 동시 요청은 잠금에서 줄을 선다.
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`email-evt:${campaignId}:${String(email).toLowerCase()}:${eventType}`]);
    let firstOccurrence = false;
    if (column) {
      const seen = await client.query(
        // ★ 2026-11-02 엔진 재설계 E8-2 — 첫 발생 확인도 잠금 키와 같은 소문자 비교(대소문자만 다른 같은 사람이 두 번 세지 않게)
        `SELECT 1 FROM email_events WHERE campaign_id = $1::uuid AND lower(email) = lower($2) AND event_type = $3 LIMIT 1`,
        [campaignId, email, eventType]
      );
      firstOccurrence = seen.rows.length === 0;
    }
    await client.query(
      `INSERT INTO email_events (
        id, campaign_id, email, event_type, url, reason, occurred_at, auto_processed, created_at
      ) VALUES (
        gen_random_uuid(), $1::uuid, $2, $3, $4, $5, $6, false, NOW()
      )`,
      [campaignId, email, eventType, url || null, reason || null, occurredAt]
    );
    for (const t of dmTokens) await recordDmRecipientToken(client, t.dmId, t.companyId, t.customerId, t.token);
    if (column && firstOccurrence) {
      await client.query(
        `UPDATE email_campaigns SET ${column} = ${column} + 1, updated_at = NOW() WHERE id = $1::uuid`,
        [campaignId]
      );
    }
    await client.query('COMMIT');
  } catch (txErr) {
    await client.query('ROLLBACK').catch(() => {});
    throw txErr;
  } finally {
    client.release();
  }

  // ★ D210+ Phase 3 B-5 (Harold 명시 2026-05-23): bounce / spam / unsubscribe 자동 처리
  //   bounce / spam_report / unsubscribe 이벤트 수신 시 customers 자동 unsubscribe.
  //   email_opt_in = false 갱신 + email_events.auto_processed = true
  if ((EMAIL_SUPPRESS_EVENTS as readonly string[]).includes(eventType)) {
    try {
      // 회사 ID = email_campaigns → company_id 매핑
      const cmp = await query(
        `SELECT company_id FROM email_campaigns WHERE id = $1::uuid LIMIT 1`,
        [campaignId]
      );
      const companyId = cmp.rows[0]?.company_id;
      if (companyId) {
        // customers 자동 처리 — email 매칭 + email_opt_in false
        // ★ 2026-09-26 한줄로 V2 R1-40 — 대소문자만 다른 같은 주소 행까지(옛: 정확히 같은 행만 → 다른 표기 행은 계속 받았다).
        //   읽기(직접 명단 excludeOptedOutEmails)와 같은 판정 = lower 비교.
        // ★ 2026-10-24 세 채널 구조체크 ① — 값이 빈(NULL) 행도 거부로 바꾼다(읽기 RECIPIENT_SAFETY_WHERE 는 NULL 을 「받음」으로 본다 · 옛 `= true` 는
        //   업로드 · 싱크가 true 를 쓰지 않아 거의 0행을 바꿨다). 갱신이 빠진 옛 행 · 고객 DB 밖 주소는 발송 엔진이 filterEmailSuppressed 로 막는다.
        await query(
          `UPDATE customers SET
             email_opt_in = false,
             updated_at = NOW()
           WHERE company_id = $1::uuid
             AND lower(email) = lower($2)
             AND email_opt_in IS DISTINCT FROM false`,
          [companyId, email]
        );
        // email_events.auto_processed = true 갱신
        await query(
          `UPDATE email_events SET auto_processed = true
           WHERE campaign_id = $1::uuid AND email = $2 AND event_type = $3
             AND occurred_at = $4`,
          [campaignId, email, eventType, occurredAt]
        );
      }
    } catch (err: any) {
      console.warn('[Email] 자동 unsubscribe 처리 오류 (silent skip):', err?.message);
    }
  }
}

// ════════════════════════════════════════════════════════════════════
// 수신자 해석 — 고객DB(customers) 연동
//   안전 필터(보수적): email 유효 + 수신거부/무효 신호 전부 제외.
//   email_opt_in = false(이메일 바운스·수신거부) / is_opt_out = true(전체 마케팅 거부) / is_invalid = true(무효 연락처)
// ════════════════════════════════════════════════════════════════════

const RECIPIENT_SAFETY_WHERE = `
  email IS NOT NULL AND email LIKE '%@%'
  AND email_opt_in IS DISTINCT FROM false
  AND is_opt_out IS DISTINCT FROM true
  AND is_invalid IS DISTINCT FROM true`;

// ★ 2026-07-02 개인화 변수 동적화 (Harold 지시 — 하드코딩 금지, 회사 실데이터 필드만)
//   수신자 SELECT·개인화 customer 객체·에디터 칩이 전부 이 목록 하나를 공유한다.
//   전부 CT-58(company-data-profile)이 운영에서 실측 COUNT하는 customers 표준 컬럼.
//   날짜형(생일·최근 구매일·결혼기념일)은 Date 객체가 영문 그대로 찍히는 문제로 이메일 치환에서 제외, email 자신도 제외.
const RECIPIENT_PERSONALIZATION_COLS = [
  'name', 'grade', 'gender', 'age', 'region', 'address', 'store_name', 'registered_store',
  'points', 'recent_purchase_amount', 'recent_purchase_store',
  'total_purchase_amount', 'purchase_count', 'avg_order_value', 'ltv_score',
] as const;
const RECIPIENT_NUMERIC_COLS = new Set([
  'age', 'points', 'recent_purchase_amount', 'total_purchase_amount', 'purchase_count', 'avg_order_value', 'ltv_score',
]);
/**
 * 받는 사람 SELECT 열 = 고객 번호(customer_id · 내부용) + 개인화 열 — 고객 DB 에서 받는 사람을 고르는 네 조회가 모두 이 조각을 쓴다
 *   (★ 2026-11-14 C133 Codex 구현 C-2 1R: 번호를 싣지 않아 「받는 분마다 관심 상품을 앞에」가 이메일에서 한 번도 고르지 않았다 ·
 *    조회 하나가 번호를 빠뜨리면 그 길만 조용히 꺼지므로 열 목록을 한 곳에 둔다). alias = 표 별칭(끝의 점까지 · 예 'c.').
 */
const recipientColsSql = (alias = ''): string =>
  [`${alias}id AS customer_id`, ...RECIPIENT_PERSONALIZATION_COLS.map((col) => `${alias}${col}`)].join(', ');

export interface EmailPersonalizationVar {
  field: string;
  token: string;   // {{ customer.X }}
  label: string;
}

/**
 * 회사 실측 기반 개인화 변수 목록 — 에디터 칩/조건부 표시 필드용.
 * CT-58 safeFields(70%+ 채워짐)만 노출 = 빈 값 치환으로 문장이 깨지는 수신자 최소화.
 */
export async function listEmailPersonalizationVars(companyId: string): Promise<EmailPersonalizationVar[]> {
  const profile = await getCompanyDataProfile(companyId);
  const allowed = new Set<string>(RECIPIENT_PERSONALIZATION_COLS);
  return profile.safeFields
    .filter((f) => allowed.has(f.field))
    .map((f) => ({ field: f.field, token: `{{ ${f.liquidVar} }}`, label: f.label }));
}

/**
 * ★ 2026-09-27 한줄로 V2 R404(Codex 차수3 1R) — 직접 HTML 개인화용 고객 사본: 문자열 값을 HTML 이스케이프한다
 *   (custom_fields 한 단계 안까지 — flattenCustomerForLiquid가 펴는 범위). 섹션 경로는 렌더러가 esc로 같은 일을 한다.
 */
function escapeCustomerForHtml(customer: Record<string, any>): Record<string, any> {
  const escValue = (v: any) => (typeof v === 'string' ? escapeEmailText(v) : v);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(customer || {})) {
    if (k === 'custom_fields' && v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = Object.fromEntries(Object.entries(v).map(([ck, cv]) => [ck, escValue(cv)]));
    } else {
      out[k] = escValue(v);
    }
  }
  return out;
}

/** customers row → EmailRecipient(+개인화 customer). 등급/필터 해석 공용 매핑. */
function mapEmailRecipientRow(r: any): EmailRecipient {
  const customer: Record<string, any> = {};
  for (const col of RECIPIENT_PERSONALIZATION_COLS) {
    customer[col] = RECIPIENT_NUMERIC_COLS.has(col) ? Number(r[col] || 0) : (r[col] || '');
  }
  customer.name = r.name || '고객';
  return {
    email: String(r.email).trim(),
    name: r.name ? String(r.name) : undefined,
    customer,
    customerId: r.customer_id ? String(r.customer_id) : undefined,
  };
}

/** 발송 대상 고객 해석 — 회사 격리 + 안전 필터 + 선택 등급. 발송 엔진/스위퍼가 소비. */
export async function resolveCustomerRecipients(
  companyId: string,
  grades?: string[],
  ownerUserId?: string | null,
): Promise<EmailRecipient[]> {
  // ★ 2026-09-27 한줄로 V2 S5-04 — 발송 주인(즉시 = 요청 담당자 · 예약 = 캠페인 작성자)의 분류코드 범위. 관리자·주인 없음 = 빈 조각(종전).
  const scopeSql = await getOwnerCustomerScopeSql(companyId, ownerUserId, '');
  const params: any[] = [companyId];
  let gradeClause = '';
  if (grades && grades.length > 0) {
    params.push(grades);
    gradeClause = ` AND grade = ANY($${params.length})`;
  }
  const result = await query(
    `SELECT DISTINCT ON (lower(email)) email, ${recipientColsSql()}
     FROM customers
     WHERE company_id = $1::uuid AND ${RECIPIENT_SAFETY_WHERE}${gradeClause}${scopeSql}
     ORDER BY lower(email)`,
    params,
  );
  return result.rows.map(mapEmailRecipientRow);
}

/**
 * 발송 대상 고객 해석 — 회사 격리 + 안전 필터 + CT-01 structured filter.
 * 타겟 추출(/api/targets/extract)로 확정한 filter를 이메일 발송 대상으로 결합.
 * 안전 필터(RECIPIENT_SAFETY_WHERE)는 등급 경로와 동일 — 추출 미리보기 인원수와 실발송 일치.
 */
export async function resolveCustomerRecipientsByFilter(
  companyId: string,
  filter: Record<string, { operator: string; value: any }>,
  ownerUserId?: string | null,
): Promise<EmailRecipient[]> {
  // ★ 2026-09-27 한줄로 V2 S5-04 — 발송 주인 분류코드 범위(등급 경로와 같은 규칙)
  const scopeSql = await getOwnerCustomerScopeSql(companyId, ownerUserId, 'c');
  const { sql: filterSql, params: filterParams } = buildCustomerFilter(filter, {
    tableAlias: 'c',
    startParamIndex: 2,
    storeCodeMode: 'skip',
    inputFormat: 'structured',
  });
  const result = await query(
    `SELECT DISTINCT ON (lower(c.email)) c.email, ${recipientColsSql('c.')}
     FROM customers c
     WHERE c.company_id = $1::uuid AND ${RECIPIENT_SAFETY_WHERE}${filterSql}${scopeSql}
     ORDER BY lower(c.email)`,
    [companyId, ...filterParams],
  );
  return result.rows.map(mapEmailRecipientRow);
}

/**
 * ★ 2026-08-13 (마케팅 플래너 Phase 2) 이메일 수신 가능 고객 수만 — 안전 필터는 위 발송 경로와 같은 단일 소스.
 *   previewCustomerRecipients는 등급 분포·표본까지 3쿼리를 도는데, 브리핑은 수 하나만 쓴다.
 *   그래서 같은 WHERE로 COUNT 1쿼리만 돌리는 문을 이 파일(이메일 수신자 축의 주인)에 둔다 — 호출부 인라인 복제 금지.
 */
export async function countCustomerEmailRecipients(companyId: string): Promise<number> {
  const r = await query(
    `SELECT COUNT(DISTINCT lower(email))::int AS total
     FROM customers WHERE company_id = $1::uuid AND ${RECIPIENT_SAFETY_WHERE}`,
    [companyId],
  );
  return Number(r.rows[0]?.total) || 0;
}

/**
 * ★ 2026-10-18 마케팅 플래너 v2(설계서 docs/2026-10-18-planner-v2-design.md §3-6 · I3) — 범위 · 대상 조각을 호출부가 정한 메일 받는 사람.
 *   안전 필터 · 개인화 열 · 매핑은 위 발송 경로와 같은 단일 소스. 기존 함수(등급 · 필터 경로)는 그대로 둔다.
 *   `params[0]` = 회사 id · `scopeWhere` · `extraWhere` = customers(알리아스 c) 기준 조각(번호는 params 순서 · planner-audience 가 만든다).
 */
export async function resolveCustomerRecipientsWhere(params: any[], scopeWhere: string, extraWhere: string): Promise<EmailRecipient[]> {
  const result = await query(
    `SELECT DISTINCT ON (lower(c.email)) c.email, ${recipientColsSql('c.')}
     FROM customers c
     WHERE c.company_id = $1::uuid AND ${RECIPIENT_SAFETY_WHERE}${scopeWhere} ${extraWhere}
     ORDER BY lower(c.email)`,
    params,
  );
  return result.rows.map(mapEmailRecipientRow);
}

/** 위와 같은 WHERE 의 수(메일 주소 단위 · 발송 경로 DISTINCT ON(lower(email)) 과 같은 단위) */
export async function countCustomerRecipientsWhere(params: any[], scopeWhere: string, extraWhere: string): Promise<number> {
  const r = await query(
    `SELECT COUNT(DISTINCT lower(c.email))::int AS total
     FROM customers c
     WHERE c.company_id = $1::uuid AND ${RECIPIENT_SAFETY_WHERE}${scopeWhere} ${extraWhere}`,
    params,
  );
  return Number(r.rows[0]?.total) || 0;
}

/** 발송 전 미리보기 — 대상 인원 + 등급 분포 + 표본 (RecipientsModal 고객DB 탭). */
export async function previewCustomerRecipients(
  companyId: string,
  grades?: string[],
  ownerUserId?: string | null,
): Promise<{ total: number; gradeBreakdown: Array<{ grade: string; count: number }>; sample: string[] }> {
  // ★ 2026-10-24 세 채널 구조체크 ④ — 발송(resolveCustomerRecipients)과 같은 담당자 범위(옛: 회사 전체를 세 「보인 수 ≠ 나간 수」 · 남의 주소 표본 노출)
  const scopeSql = await getOwnerCustomerScopeSql(companyId, ownerUserId, '');
  const params: any[] = [companyId];
  let gradeClause = '';
  if (grades && grades.length > 0) {
    params.push(grades);
    gradeClause = ` AND grade = ANY($${params.length})`;
  }
  const totalRes = await query(
    `SELECT COUNT(DISTINCT lower(email))::int AS total
     FROM customers WHERE company_id = $1::uuid AND ${RECIPIENT_SAFETY_WHERE}${gradeClause}${scopeSql}`,
    params,
  );
  const breakdownRes = await query(
    `SELECT COALESCE(NULLIF(grade, ''), '미지정') AS grade, COUNT(DISTINCT lower(email))::int AS count
     FROM customers WHERE company_id = $1::uuid AND ${RECIPIENT_SAFETY_WHERE}${gradeClause}${scopeSql}
     GROUP BY COALESCE(NULLIF(grade, ''), '미지정') ORDER BY count DESC`,
    params,
  );
  const sampleRes = await query(
    `SELECT DISTINCT ON (lower(email)) email
     FROM customers WHERE company_id = $1::uuid AND ${RECIPIENT_SAFETY_WHERE}${gradeClause}${scopeSql}
     ORDER BY lower(email) LIMIT 5`,
    params,
  );
  return {
    total: totalRes.rows[0]?.total || 0,
    gradeBreakdown: breakdownRes.rows.map((r: any) => ({ grade: r.grade, count: Number(r.count) || 0 })),
    sample: sampleRes.rows.map((r: any) => String(r.email)),
  };
}

/** ★ 2026-10-24 이메일 거부 신호 = 이 이벤트 셋(수신거부 · 영구 반송 · 스팸 신고) — 고객 표 갱신(recordEmailEvent)과 발송 거름이 같은 셋을 본다 */
export const EMAIL_SUPPRESS_EVENTS = ['unsubscribe', 'bounce', 'spam_report'] as const;

/**
 * ★ 2026-10-24 (DB) 이 회사의 메일에 거부 신호를 남긴 주소는 뺀다(대소문자 무시) — 세 채널 구조체크 ①.
 *   고객 표 갱신이 빠진 옛 행(값이 빈 고객) · 고객 DB 에 없는 직접 입력 주소까지 막는 판정 하나다.
 *   소비처 = 발송 엔진 sendEmailCampaign(즉시 · 예약 워커 · 미오픈 재발송 · 플래너 실행이 모두 지나는 단일 길목) · 즉시 발송 라우트(화면에 보일 수).
 */
export async function filterEmailSuppressed<T extends { email: string }>(
  companyId: string,
  recipients: T[],
): Promise<{ recipients: T[]; excludedCount: number }> {
  if (recipients.length === 0) return { recipients, excludedCount: 0 };
  const emails = [...new Set(recipients.map((r) => String(r.email || '').toLowerCase()))];
  const res = await query(
    `SELECT DISTINCT lower(e.email) AS email
       FROM email_events e
       JOIN email_campaigns c ON c.id = e.campaign_id
      WHERE c.company_id = $1::uuid
        AND e.event_type = ANY($2::text[])
        AND lower(e.email) = ANY($3::text[])`,
    [companyId, [...EMAIL_SUPPRESS_EVENTS], emails],
  );
  const blocked = new Set<string>(res.rows.map((r: any) => String(r.email)));
  if (blocked.size === 0) return { recipients, excludedCount: 0 };
  const kept = recipients.filter((r) => !blocked.has(String(r.email || '').toLowerCase()));
  return { recipients: kept, excludedCount: recipients.length - kept.length };
}

/**
 * 직접 입력(list) 수신자에서 수신거부·반송·무효 이력 이메일 제외 — 즉시/예약(list targetSpec) 공용.
 * 고객DB 경로(RECIPIENT_SAFETY_WHERE)와 달리 직접 입력은 필터가 없어, 과거 수신거부(자동 opt-out 포함)
 * 이메일에 재발송되는 구멍을 막는다. 고객DB에 없는 이메일(비고객)은 거부 신호가 없으므로 그대로 발송.
 * 같은 이메일이 여러 고객 행에 걸릴 땐 하나라도 거부 신호면 제외(보수 판정).
 */
export async function excludeOptedOutEmails(
  companyId: string,
  recipients: EmailRecipient[],
): Promise<{ recipients: EmailRecipient[]; excludedCount: number }> {
  if (recipients.length === 0) return { recipients, excludedCount: 0 };
  const emails = [...new Set(recipients.map((r) => r.email.toLowerCase()))];
  const res = await query(
    `SELECT DISTINCT lower(email) AS email FROM customers
     WHERE company_id = $1::uuid AND lower(email) = ANY($2)
       AND (email_opt_in = false OR is_opt_out = true OR is_invalid = true)`,
    [companyId, emails],
  );
  const blocked = new Set<string>(res.rows.map((r: any) => String(r.email)));
  if (blocked.size === 0) return { recipients, excludedCount: 0 };
  const kept = recipients.filter((r) => !blocked.has(r.email.toLowerCase()));
  return { recipients: kept, excludedCount: recipients.length - kept.length };
}

/** 등급 목록 (고객DB 탭 등급 선택지) · ★ 2026-10-24 ④ 담당자 = 자기 분류 고객만(발송과 같은 범위) */
export async function listCustomerGrades(companyId: string, ownerUserId?: string | null): Promise<Array<{ grade: string; count: number }>> {
  const scopeSql = await getOwnerCustomerScopeSql(companyId, ownerUserId, '');
  const result = await query(
    `SELECT COALESCE(NULLIF(grade, ''), '미지정') AS grade, COUNT(*)::int AS count
     FROM customers WHERE company_id = $1::uuid AND ${RECIPIENT_SAFETY_WHERE}${scopeSql}
     GROUP BY COALESCE(NULLIF(grade, ''), '미지정') ORDER BY count DESC`,
    [companyId],
  );
  return result.rows.map((r: any) => ({ grade: r.grade, count: Number(r.count) || 0 }));
}

// ════════════════════════════════════════════════════════════════════
// 예약 발송 — target_spec 저장 (신규 ALTER 컬럼 — 503 분기 보호 대상)
// ════════════════════════════════════════════════════════════════════

/** 예약 발송 설정 — target_spec + scheduled_at 저장 + status='scheduled'. sweeper가 도래 시 발송. */
export async function scheduleCampaign(
  companyId: string,
  campaignId: string,
  targetSpec: EmailTargetSpec,
  scheduledAt: Date,
): Promise<EmailCampaign | null> {
  const result = await query(
    `UPDATE email_campaigns
       SET target_spec = $3::jsonb, scheduled_at = $4, status = 'scheduled', updated_at = NOW()
     WHERE id = $1::uuid AND company_id = $2::uuid
     RETURNING *`,
    [campaignId, companyId, JSON.stringify(targetSpec), scheduledAt],
  );
  return result.rows.length > 0 ? mapRow(result.rows[0]) : null;
}

// ════════════════════════════════════════════════════════════════════
// 성과 집계 — 실측만 (추정치 0). email-ai insight / send-time / non-openers 소비.
// ════════════════════════════════════════════════════════════════════

/** 캠페인 실측 성과 — 고유 오픈/클릭 + 오픈 시간대(KST) 분포. */
export async function getCampaignPerformanceStats(campaignId: string): Promise<{
  sentCount: number;
  uniqueOpeners: number;
  uniqueClickers: number;
  bounceCount: number;
  unsubscribeCount: number;
  openRatePct: number | null;
  clickRatePct: number | null;
  topOpenHours: Array<{ hour: number; cnt: number }>;
}> {
  const campRes = await query(
    `SELECT sent_count, bounce_count, unsubscribe_count FROM email_campaigns WHERE id = $1::uuid`,
    [campaignId],
  );
  const sentCount = Number(campRes.rows[0]?.sent_count) || 0;
  const bounceCount = Number(campRes.rows[0]?.bounce_count) || 0;
  const unsubscribeCount = Number(campRes.rows[0]?.unsubscribe_count) || 0;

  const uniqRes = await query(
    `SELECT
       COUNT(DISTINCT email) FILTER (WHERE event_type = 'open')::int AS openers,
       COUNT(DISTINCT email) FILTER (WHERE event_type = 'click')::int AS clickers
     FROM email_events WHERE campaign_id = $1::uuid`,
    [campaignId],
  );
  const uniqueOpeners = Number(uniqRes.rows[0]?.openers) || 0;
  const uniqueClickers = Number(uniqRes.rows[0]?.clickers) || 0;

  const hourRes = await query(
    `SELECT EXTRACT(HOUR FROM occurred_at AT TIME ZONE 'Asia/Seoul')::int AS hour, COUNT(*)::int AS cnt
     FROM email_events WHERE campaign_id = $1::uuid AND event_type = 'open'
     GROUP BY 1 ORDER BY 2 DESC`,
    [campaignId],
  );

  return {
    sentCount,
    uniqueOpeners,
    uniqueClickers,
    bounceCount,
    unsubscribeCount,
    openRatePct: sentCount > 0 ? Math.round((uniqueOpeners / sentCount) * 1000) / 10 : null,
    clickRatePct: sentCount > 0 ? Math.round((uniqueClickers / sentCount) * 1000) / 10 : null,
    topOpenHours: hourRes.rows.map((r: any) => ({ hour: Number(r.hour), cnt: Number(r.cnt) })),
  };
}

/** 미오픈자 — delivered 있고 open 없는 수신 이메일 → customers phone 매칭 (SMS 크로스 채널). */
export async function getCampaignNonOpeners(companyId: string, campaignId: string): Promise<{
  matched: Array<{ phone: string; name: string | null }>;
  unmatchedCount: number;
  totalNonOpeners: number;
}> {
  const nonOpenRes = await query(
    `SELECT DISTINCT d.email
     FROM email_events d
     WHERE d.campaign_id = $1::uuid AND d.event_type = 'delivered'
       AND NOT EXISTS (
         SELECT 1 FROM email_events o
         WHERE o.campaign_id = $1::uuid AND o.event_type = 'open' AND lower(o.email) = lower(d.email)
       )`,
    [campaignId],
  );
  const emails = nonOpenRes.rows.map((r: any) => String(r.email));
  const totalNonOpeners = emails.length;
  if (emails.length === 0) return { matched: [], unmatchedCount: 0, totalNonOpeners: 0 };

  const matchRes = await query(
    `SELECT DISTINCT ON (lower(email)) phone, name
     FROM customers
     WHERE company_id = $1::uuid AND lower(email) = ANY($2)
       AND phone IS NOT NULL AND phone <> ''
       AND is_opt_out IS DISTINCT FROM true AND is_invalid IS DISTINCT FROM true
     ORDER BY lower(email)`,
    [companyId, emails.map((e) => e.toLowerCase())],
  );
  const matched = matchRes.rows.map((r: any) => ({ phone: String(r.phone), name: r.name ? String(r.name) : null }));
  return { matched, unmatchedCount: Math.max(0, totalNonOpeners - matched.length), totalNonOpeners };
}

// ════════════════════════════════════════════════════════════════════
// 미수신자 재발송 (이메일 무료) — 미오픈자에게 같은 콘텐츠 재발송 (자식 캠페인)
//   대상 = delivered 있고 open 없으며 unsubscribe/bounce/spam_report/dropped 없는 수신 이메일.
//   고객DB 매칭 시 안전 필터(email_opt_in·is_opt_out·is_invalid) 통과분만, 미매칭 이메일은 원발송 대상이라 그대로 포함.
// ════════════════════════════════════════════════════════════════════

/** 재발송 대상 수신자 — 미오픈(수신거부·반송·스팸 제외) 이메일 → 개인화 customer 매칭. sendEmailCampaign 직접 소비. */
export async function getCampaignResendRecipients(companyId: string, campaignId: string): Promise<EmailRecipient[]> {
  const nonOpenRes = await query(
    `SELECT DISTINCT lower(d.email) AS email
     FROM email_events d
     WHERE d.campaign_id = $1::uuid AND d.event_type = 'delivered'
       AND NOT EXISTS (
         SELECT 1 FROM email_events x
         WHERE x.campaign_id = $1::uuid AND lower(x.email) = lower(d.email)
           AND x.event_type IN ('open', 'unsubscribe', 'bounce', 'spam_report', 'dropped')
       )`,
    [campaignId],
  );
  const emails = nonOpenRes.rows.map((r: any) => String(r.email));
  if (emails.length === 0) return [];

  // 고객DB 매칭 — 안전 필터 통과분(개인화 customer 포함). RECIPIENT_SAFETY_WHERE = 등급/필터 발송 경로와 동일.
  const safeRes = await query(
    `SELECT DISTINCT ON (lower(email)) lower(email) AS email, ${recipientColsSql()}
     FROM customers
     WHERE company_id = $1::uuid AND lower(email) = ANY($2) AND ${RECIPIENT_SAFETY_WHERE}
     ORDER BY lower(email)`,
    [companyId, emails],
  );
  const safeRecipients = safeRes.rows.map(mapEmailRecipientRow);

  // 고객DB에 존재하는 모든 이메일(안전 필터 무관). 미매칭(비고객·원발송 리스트분)만 그대로 포함하기 위한 차집합 —
  //   수신거부 고객은 customers에 is_opt_out=true 행으로 남아 present에 잡히므로 unmatched에서 자동 배제된다.
  const presentRes = await query(
    `SELECT DISTINCT lower(email) AS email FROM customers
     WHERE company_id = $1::uuid AND lower(email) = ANY($2)`,
    [companyId, emails],
  );
  const presentSet = new Set<string>(presentRes.rows.map((r: any) => String(r.email)));
  const unmatched: EmailRecipient[] = emails.filter((e) => !presentSet.has(e)).map((email) => ({ email }));

  return [...safeRecipients, ...unmatched];
}

/** 재발송 자식 수 — 재발송 1회 한도 판정 (parent_campaign_id = 원본 id). 신규 ALTER 컬럼 — 미실행 시 throw → 라우트 503 분기. */
export async function countResendChildren(companyId: string, campaignId: string): Promise<number> {
  const res = await query(
    `SELECT COUNT(*)::int AS cnt FROM email_campaigns
     WHERE company_id = $1::uuid AND parent_campaign_id = $2::uuid`,
    [companyId, campaignId],
  );
  return Number(res.rows[0]?.cnt) || 0;
}

/**
 * 재발송 자식 캠페인 생성 — 원본 콘텐츠 복사 + parent_campaign_id + resend_generation. 완성 크레딧 재부과 없음(콘텐츠 재사용=무료).
 *   ★ 1216 C190 구현 1R #1 — 만든 사람 = 원본 작성자(같은 메일을 다시 보내는 것 · 브랜드 범위 · 목록 · 실패 알림이 원본과 한 주인 · 관리자가 눌러도 그 작성자 브랜드).
 */
export async function createResendChildCampaign(
  parent: EmailCampaign,
  subjectOverride?: string,
): Promise<EmailCampaign> {
  const childName = `${parent.name} (재발송)`.slice(0, 200);
  const childSubject = ((subjectOverride && subjectOverride.trim()) ? subjectOverride.trim() : parent.subject).slice(0, 200);
  // ★ 2026-07-13 (Codex 3R) — design 복사는 INSERT 단문에 동승(원자성). 후행 UPDATE 분리는 실패 시
  //   자식 행만 남아 "재발송 1회 한도"를 발송 없이 소진시킨다. parent.design이 있다는 것 =
  //   design 컬럼이 이미 존재한다는 뜻(SELECT *로 읽힘)이라 컬럼 참조가 안전하고,
  //   parent.design이 없으면(ALTER 전 포함) design을 참조하지 않는 기존 INSERT를 쓴다.
  const designCol = parent.design ? ', design' : '';
  const designVal = parent.design ? ', $14::jsonb' : '';
  const result = await query(
    `INSERT INTO email_campaigns (
       id, company_id, created_by, name, subject, html_body, text_body,
       from_name, from_email, is_ad, status,
       sent_count, open_count, click_count, bounce_count, unsubscribe_count,
       ai_generated, sections, parent_campaign_id, resend_generation${designCol},
       created_at, updated_at
     ) VALUES (
       gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5, $6,
       $7, $8, $9, 'draft',
       0, 0, 0, 0, 0,
       $10, $11::jsonb, $12::uuid, $13${designVal},
       NOW(), NOW()
     ) RETURNING *`,
    [
      parent.companyId,
      parent.createdBy,
      childName,
      childSubject,
      parent.htmlBody,
      parent.textBody,
      parent.fromName,
      parent.fromEmail,
      parent.isAd,
      parent.aiGenerated,
      parent.sections ? JSON.stringify(parent.sections) : null,
      parent.id,
      parent.resendGeneration + 1,
      ...(parent.design ? [JSON.stringify(parent.design)] : []),
    ],
  );
  return mapRow(result.rows[0]);
}

// ════════════════════════════════════════════════════════════════════
// 헬퍼
// ════════════════════════════════════════════════════════════════════

/** design JSONB 안전 파싱 — 문자열/객체 양쪽 수용, 불량 = null(렌더는 기존 기본 룩). */
function parseDesign(raw: unknown): EmailDesign | null {
  if (!raw) return null;
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as EmailDesign) : null;
  } catch { return null; }
}

function mapRow(row: any): EmailCampaign {
  // ai_generated / target_spec = 신규 ALTER 컬럼. SELECT * 결과에 없으면(ALTER 전) undefined → 기본값.
  let targetSpec: EmailTargetSpec | null = null;
  if (row.target_spec) {
    try {
      targetSpec = typeof row.target_spec === 'string' ? JSON.parse(row.target_spec) : row.target_spec;
    } catch { targetSpec = null; }
  }
  return {
    id: row.id,
    companyId: row.company_id,
    name: row.name,
    subject: row.subject,
    htmlBody: row.html_body,
    textBody: row.text_body,
    hasPlaceholder: hasUneditedPlaceholder(row.subject, row.html_body, row.text_body),
    fromName: row.from_name,
    fromEmail: row.from_email,
    isAd: !!row.is_ad,
    aiGenerated: !!row.ai_generated,
    targetSpec,
    scheduledAt: row.scheduled_at ? new Date(row.scheduled_at) : null,
    sentAt: row.sent_at ? new Date(row.sent_at) : null,
    status: row.status,
    sentCount: row.sent_count || 0,
    openCount: row.open_count || 0,
    clickCount: row.click_count || 0,
    bounceCount: row.bounce_count || 0,
    unsubscribeCount: row.unsubscribe_count || 0,
    sections: Array.isArray(row.sections) ? row.sections : (row.sections ?? null),
    // ★ 2026-07-13 design = 신규 ALTER 컬럼. SELECT * 결과에 없으면(ALTER 전) null — 렌더는 기존 기본 룩.
    design: parseDesign(row.design),
    // parent_campaign_id / resend_generation = 신규 ALTER 컬럼. SELECT * 결과에 없으면(ALTER 전) 기본값.
    parentCampaignId: row.parent_campaign_id ?? null,
    resendGeneration: Number(row.resend_generation) || 0,
    createdBy: row.created_by,
    createdAt: new Date(row.created_at),
  };
}
