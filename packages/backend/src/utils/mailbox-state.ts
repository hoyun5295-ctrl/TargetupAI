/**
 * ★ 2026-12-07 CT: 메일함 일꾼 상태 원장(agency_send_mail_state · 메일함 한 줄) — 마지막 성공 폴링 · 로그인 실패 · 정지
 *   대행 접수 일꾼(utils/agency-send-mail-worker.ts)과 누리 받은편지함 일꾼(utils/viral-mail.ts)이 같이 쓴다(설계서 team-hanjullo §26-9 D-1 · 몸 그대로 옮김).
 * ⛔ 메모리에 두면 pm2 재기동마다 리셋돼 정체가 영영 30분을 못 채운다(회의론자 11). 재개 = paused_at NULL로.
 */
import { query } from '../config/database';

const isMissingRelation = (err: any) => {
  const msg = String(err?.message || '');
  return (msg.includes('relation') || msg.includes('column')) && msg.includes('does not exist');
};

export async function loadMailState(mailbox: string): Promise<{ lastOkAt: Date | null; loginFailCount: number; pausedAt: Date | null } | null> {
  try {
    const r = await query(
      `SELECT last_ok_at, login_fail_count, paused_at FROM agency_send_mail_state WHERE mailbox = $1`, [mailbox],
    );
    const row = r.rows[0];
    return {
      lastOkAt: row?.last_ok_at ? new Date(row.last_ok_at) : null,
      loginFailCount: Number(row?.login_fail_count) || 0,
      pausedAt: row?.paused_at ? new Date(row.paused_at) : null,
    };
  } catch (err: any) {
    if (isMissingRelation(err)) return null; // 마이그레이션 전 — 상태 없이 진행(경보 축만 약해진다)
    throw err;
  }
}

export async function saveMailStateOk(mailbox: string): Promise<void> {
  try {
    await query(
      `INSERT INTO agency_send_mail_state (mailbox, last_ok_at, login_fail_count, updated_at)
       VALUES ($1, NOW(), 0, NOW())
       ON CONFLICT (mailbox) DO UPDATE SET last_ok_at = NOW(), login_fail_count = 0, updated_at = NOW()`,
      [mailbox],
    );
  } catch (err: any) {
    if (!isMissingRelation(err)) throw err;
  }
}

export async function recordLoginFail(mailbox: string): Promise<number> {
  try {
    const r = await query(
      `INSERT INTO agency_send_mail_state (mailbox, login_fail_count, updated_at)
       VALUES ($1, 1, NOW())
       ON CONFLICT (mailbox) DO UPDATE SET login_fail_count = agency_send_mail_state.login_fail_count + 1, updated_at = NOW()
       RETURNING login_fail_count`,
      [mailbox],
    );
    return Number(r.rows[0]?.login_fail_count) || 1;
  } catch (err: any) {
    if (isMissingRelation(err)) return 1;
    throw err;
  }
}

export async function pauseMailbox(mailbox: string, reason: string): Promise<void> {
  try {
    await query(
      `UPDATE agency_send_mail_state SET paused_at = NOW(), paused_reason = $2, updated_at = NOW() WHERE mailbox = $1`,
      [mailbox, reason.slice(0, 200)],
    );
  } catch (err: any) {
    if (!isMissingRelation(err)) throw err;
  }
}
