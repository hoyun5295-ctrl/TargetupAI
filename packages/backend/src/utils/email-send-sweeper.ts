/**
 * ★ email-send-sweeper — 예약 Email 캠페인 발송 + 정체 캠페인 복구 (2026-06-13 신설)
 *
 * 패턴 기준: utils/cancelled-queue-sweeper.ts setInterval + 중복 진입 방지 플래그.
 *
 * 1회 스캔:
 *   ① scheduled_at 도래한 status='scheduled' → target_spec 해석 → 발송 시작
 *   ② status='sending' 인데 updated_at 30분+ 정체 → 'failed' (엔진은 batch마다 updated_at 갱신 = 살아있음 신호)
 *
 * ⛔ target_spec / ai_generated = 신규 ALTER 컬럼. ALTER 전이면 컬럼 부재로 쿼리 throw →
 *    워커가 죽지 않게 column-does-not-exist 감지 시 silent skip (배포 직후 ALTER 대기 구간 보호).
 */
import { query } from '../config/database';
import {
  sendEmailCampaign,
  emailSendingSet,
  notifyEmailSendFailed,
  resolveCustomerRecipients,
  resolveCustomerRecipientsByFilter,
  excludeOptedOutEmails,
  type EmailTargetSpec,
  type EmailRecipient,
} from './email-channel';
import { emailContentBlocker } from './email/email-send-gate';

const INTERVAL_MS = 60 * 1000;       // 1분 주기
const STUCK_MINUTES = 30;            // sending 정체 판정
let _timer: ReturnType<typeof setInterval> | null = null;
let _running = false;

function isColumnMissing(err: any): boolean {
  const msg = err?.message || '';
  return msg.includes('column') && msg.includes('does not exist');
}

/** target_spec → 발송 수신자 해석 */
// ★ 2026-09-27 한줄로 V2 S5-04 — ownerUserId = 캠페인 작성자(예약 발송에는 요청 사용자가 없다 · 분류코드 범위의 주인)
async function resolveRecipients(companyId: string, spec: EmailTargetSpec | null, ownerUserId: string | null): Promise<EmailRecipient[]> {
  if (!spec) return [];
  if (spec.type === 'list') {
    const list = (spec.recipients || [])
      .map((r) => ({ email: String(r.email || '').trim(), name: r.name ? String(r.name) : undefined }))
      .filter((r) => r.email.includes('@'));
    // ★ 2026-07-12 직접 입력 예약도 발송 시점 수신거부·반송·무효 재대조 — 예약~발송 사이 거부분까지 반영
    const filtered = await excludeOptedOutEmails(companyId, list);
    if (filtered.excludedCount > 0) {
      console.log(`[email-send-sweeper] 직접 입력 대상 중 수신거부·반송 이력 ${filtered.excludedCount}건 제외`);
    }
    return filtered.recipients;
  }
  if (spec.type === 'customers') {
    return resolveCustomerRecipients(companyId, spec.grades, ownerUserId);
  }
  if (spec.type === 'filter') {
    return resolveCustomerRecipientsByFilter(companyId, spec.filter, ownerUserId);
  }
  return [];
}

export async function sweepScheduledEmailsOnce(): Promise<{ dispatched: number; failedStuck: number }> {
  let dispatched = 0;
  let failedStuck = 0;

  // ① 도래한 예약 발송 — 한 사이클 최대 5건(동시 SMTP 부하 보호). 발송은 비동기 시작.
  let dueRows: any[] = [];
  try {
    const res = await query(
      `SELECT id, company_id, created_by, target_spec, subject, html_body, text_body
       FROM email_campaigns
       WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= NOW()
       ORDER BY COALESCE(updated_at > scheduled_at AND updated_at > NOW() - INTERVAL '2 minutes', false) ASC, scheduled_at ASC LIMIT 5`,
    );
    dueRows = res.rows;
  } catch (err: any) {
    if (isColumnMissing(err)) return { dispatched: 0, failedStuck: 0 }; // ALTER 전 — 조용히 대기
    throw err;
  }

  // ★1203 선점 = 발송 시도 시작 조각(이번 시도의 기준 시각 = 예약 시각 · 칸 판정 조회 실패 = 이 주기를 멈추고 다음 주기에 다시)
  const sendingSet = dueRows.length > 0 ? await emailSendingSet({ scheduledRun: true }) : '';
  for (const row of dueRows) {
    const campaignId = row.id;
    const companyId = row.company_id;
    let spec: EmailTargetSpec | null = null;
    if (row.target_spec) {
      try { spec = typeof row.target_spec === 'string' ? JSON.parse(row.target_spec) : row.target_spec; }
      catch { spec = null; }
    }

    // 이중 발송 가드 — 즉시 'sending' 선점(같은 행 재선택 차단)
    const claim = await query(
      `UPDATE email_campaigns SET ${sendingSet}
       WHERE id = $1::uuid AND status = 'scheduled' RETURNING id`,
      [campaignId],
    );
    if (claim.rows.length === 0) continue; // 다른 사이클이 선점

    // ★ 2026-07-12 발송 직전 placeholder 재검사 — 예약 후 편집으로 미입력 자리가 되살아난 캠페인 차단
    //   (즉시 발송은 /send가 검사하지만 예약은 예약 시점 검사뿐이었음 — AI 임의 혜택 영구 룰의 예약 구멍 봉합)
    // ★ 2026-10-24 세 채널 구조체크 ⑥ — 판정 = 즉시 발송과 같은 CT(채울 자리 + 링크 결함 · 예약 뒤 PATCH 로 고친 본문도 여기서 다시 본다)
    const contentBlock = emailContentBlocker({ subject: row.subject, htmlBody: row.html_body, textBody: row.text_body });
    if (contentBlock) {
      await query(
        `UPDATE email_campaigns SET status = 'failed', updated_at = NOW() WHERE id = $1::uuid`,
        [campaignId],
      );
      console.warn(`[email-send-sweeper] 발송 잠금(${contentBlock.code}) — 발송하지 않고 failed 처리 (campaign ${campaignId})`);
      await notifyEmailSendFailed(campaignId, contentBlock.error);   // ★ 1025 #85 담당자에게
      continue;
    }

    // ★ 2026-09-27 한줄로 V2 R231 — 선점 뒤 수신자 해석이 예외면 예약으로 되돌려 다음 주기에 다시 시도한다.
    //   되돌린 행은 2분 동안만 위 정렬에서 뒤로 간다 — 가장 오래된 5칸을 차지해 정상 예약을 막지 않고(Codex 1R),
    //   2분 뒤엔 오래된 순으로 다시 앞에 서서 새 예약에 밀려 무기한 대기하지 않는다(Codex 2R). 1시간이 지나면 아래가 failed로 끝낸다.
    //   옛: 예외가 사이클 전체를 끊고 이 행은 sending에 30분 멈췄다가 failed(재시도 없음). 예약 시각 1시간이 지나면 failed.
    let recipients: EmailRecipient[] = [];
    try {
      recipients = await resolveRecipients(companyId, spec, row.created_by || null);
    } catch (e: any) {
      console.error(`[email-send-sweeper] 수신자 해석 실패 — 다음 주기 재시도 (campaign ${campaignId}):`, e?.message);
      const back = await query(
        `UPDATE email_campaigns
            SET status = CASE WHEN scheduled_at < NOW() - INTERVAL '1 hour' THEN 'failed' ELSE 'scheduled' END, updated_at = NOW()
          WHERE id = $1::uuid AND status = 'sending' RETURNING status`,
        [campaignId],
      ).catch(() => null);   // 정체 복구(②)가 후위 안전망
      // ★ 1025 #85 — 1시간 동안 받는 사람을 못 정해 실패로 끝났으면 담당자에게
      if (back?.rows?.[0]?.status === 'failed') await notifyEmailSendFailed(campaignId, '받는 사람을 정하지 못했어요(예약 시각 1시간 동안 다시 시도했어요).');
      continue;
    }
    if (recipients.length === 0) {
      // Zero-Count — 발송 대상 0건이면 발송하지 않고 failed (자동 완화 금지 원칙)
      await query(
        `UPDATE email_campaigns SET status = 'failed', updated_at = NOW() WHERE id = $1::uuid`,
        [campaignId],
      );
      console.warn(`[email-send-sweeper] 예약 발송 대상 0건 — failed 처리 (campaign ${campaignId})`);
      await notifyEmailSendFailed(campaignId, '예약 시각에 받을 사람이 0명이라 보내지 않았어요.');   // ★ 1025 #85
      continue;
    }

    // 비동기 발송 — sweeper 사이클을 막지 않음. 엔진이 status/sent_count 자체 갱신.
    sendEmailCampaign({ campaignId, recipients, immediate: true, claimed: true })   // ★1203 위에서 선점함(기준 시각 = 예약 시각 그대로)
      .catch(async (e: any) => {
        console.error(`[email-send-sweeper] 예약 발송 실패 (campaign ${campaignId}):`, e?.message);
        // 엔진 초입 throw(SMTP 미설정 등)는 status를 못 바꾸므로 즉시 failed — 30분 정체 대기 제거
        try {
          await query(
            `UPDATE email_campaigns SET status = 'failed', updated_at = NOW() WHERE id = $1::uuid AND status = 'sending'`,
            [campaignId],
          );
        } catch { /* 정체 복구(②)가 후위 안전망 */ }
      });
    dispatched += 1;
  }

  // ② 정체 sending 복구
  try {
    const stuckRes = await query(
      `UPDATE email_campaigns SET status = 'failed', updated_at = NOW()
       WHERE status = 'sending' AND updated_at < NOW() - INTERVAL '${STUCK_MINUTES} minutes'
       RETURNING id`,
    );
    failedStuck = stuckRes.rows.length;
    if (failedStuck > 0) {
      console.warn(`[email-send-sweeper] 정체 발송 ${failedStuck}건 failed 복구`);
      // ★ 1025 #85 — 발송 중 멈춰 실패로 끝난 메일도 담당자에게(받은 사람은 이력에 남는다 · 다시 보내면 남은 사람에게만 간다)
      for (const r of stuckRes.rows) await notifyEmailSendFailed(String(r.id), `발송 중 ${STUCK_MINUTES}분 넘게 멈춰 실패로 끝냈어요. 이미 받은 분은 이력에 남아 있어요.`);
    }
  } catch (err: any) {
    if (!isColumnMissing(err)) throw err;
  }

  return { dispatched, failedStuck };
}

/** app.ts 등록 — 1분 주기 */
export function startEmailSendSweeper(): void {
  if (_timer) return;
  _timer = setInterval(() => {
    if (_running) return;
    _running = true;
    sweepScheduledEmailsOnce()
      .catch((e: any) => console.error('[email-send-sweeper] 스캔 오류:', e?.message))
      .finally(() => { _running = false; });
  }, INTERVAL_MS);
  console.log('[email-send-sweeper] 시작 — 1분 주기 예약 Email 발송 + 정체 복구');
}
