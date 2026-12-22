/**
 * campaign-stop.ts — 이미 나가기 시작한 발송의 남은 건 멈추기 CT (★ 2026-12-22 C201 D1-6 · 슈퍼관리자 전용)
 *
 * 분할 발송이 도중일 때 멈출 화면이 없어 발송 표를 쿼리로 지우던 일(1217)을 대신한다. 지우기 · 정산은 취소 CT(cancelCampaign)가 소유하고
 * 이 파일은 받는 상태의 판정과 **멈춘 명단**만 갖는다.
 *
 * 명단 campaign_stopped_recipients = 후보 → 확인 두 단계.
 *   후보 = 지우기 전에 멈출 수 있는 행을 넣는다(못 넣으면 지우지 않는다).
 *   확인 = 그 행이 발송 표에도 이력 표에도 없을 때만 찍는다. 발송 표를 먼저, 이력 표를 나중에 본다(옮기기 = 복사 뒤 삭제라 이 차례면 옮기는 중인 행을 놓치지 않는다).
 *   아직 있는 행(그 사이 나간 행)은 확인되지 않은 채 남는다. 지운 직후와 내려받을 때마다 다시 부른다 → 언제 불러도 같은 답으로 모인다.
 *   ⛔ 밖으로 내보내는 명단 · 멈춘 수는 확인된 줄만이다(나간 사람에게 또 보내지 않게).
 */
import { mysqlQuery, query } from '../config/database';
import { isLoadingSendPhase } from './load-cancel';
import { isValidSmsTable } from './sms-table-validator';
import { getCampaignQueueTables, getCampaignSmsTables, getCampaignSmsTablesFor, smsCampaignRowCount } from './sms-queue';
import { stoppableWhereByTable } from './queue-stoppable';

const LIST_PAGE = 5000;
const TIME_FMT = '%Y-%m-%d %H:%i:%s';

/** 멈출 수 있는 행을 후보로 적는다 — 하나라도 못 적으면 던진다(부르는 쪽이 지우지 않는다) */
export async function recordStopCandidates(tables: string[], campaignId: string): Promise<number> {
  let n = 0;
  for (const { table, where } of await stoppableWhereByTable(tables)) {
    for (let after = 0; ;) {
      const rows = await mysqlQuery(
        `SELECT seqno, dest_no, DATE_FORMAT(sendreq_time, '${TIME_FMT}') AS due_at FROM ${table} WHERE ${where} AND seqno > ? ORDER BY seqno LIMIT ${LIST_PAGE}`,
        [campaignId, after],
      ) as any[];
      if (rows.length === 0) break;
      await query(
        `INSERT INTO campaign_stopped_recipients (campaign_id, queue_table, seqno, phone, due_at)
         SELECT $1::uuid, $2, x.seqno, x.phone, x.due_at
           FROM unnest($3::bigint[], $4::text[], $5::timestamp[]) AS x(seqno, phone, due_at)
         ON CONFLICT (campaign_id, queue_table, seqno) DO NOTHING`,
        [campaignId, table, rows.map((r) => String(r.seqno)), rows.map((r) => String(r.dest_no)), rows.map((r) => String(r.due_at))],
      );
      n += rows.length;
      after = Number(rows[rows.length - 1].seqno);
      if (rows.length < LIST_PAGE) break;
    }
  }
  return n;
}

/** 확인 안 된 후보 중 어디에도 없는 행을 「멈춤」으로 확정한다 · 돌려주는 수 = 지금까지 확인된 전체 */
export async function confirmStopped(campaignId: string): Promise<number> {
  const groups = await query(
    `SELECT s.queue_table, c.company_id, to_char(min(s.due_at), 'YYYY-MM-DD') AS first_day, to_char(max(s.due_at), 'YYYY-MM-DD') AS last_day
       FROM campaign_stopped_recipients s JOIN campaigns c ON c.id = s.campaign_id
      WHERE s.campaign_id = $1 AND s.confirmed_at IS NULL
      GROUP BY 1, 2`,
    [campaignId],
  );
  for (const g of groups.rows) {
    const live = String(g.queue_table);
    if (!isValidSmsTable(live)) continue;
    // 이력 표의 달 = 보낸 달 → 예정일(첫 · 끝) 앞뒤 한 달
    const sets = await Promise.all([g.first_day, g.last_day].map((d: string) =>
      getCampaignSmsTables(g.company_id, new Date(`${d}T12:00:00`), undefined, { sentTables: [live] })));
    const logs = [...new Set(sets.flat())].filter((t) => t !== live);
    for (let after = '0'; ;) {
      const page = await query(
        // 숫자 순서(s.) — 출력 별칭 seqno 는 글자라 ORDER BY seqno 면 9999999 가 10000000 뒤로 가 다음 쪽에서 빠진다
        `SELECT s.seqno::text AS seqno FROM campaign_stopped_recipients s
          WHERE s.campaign_id = $1 AND s.queue_table = $2 AND s.confirmed_at IS NULL AND s.seqno > $3::bigint
          ORDER BY s.seqno LIMIT ${LIST_PAGE}`,
        [campaignId, live, after],
      );
      if (page.rows.length === 0) break;
      const seqs: string[] = page.rows.map((r: any) => r.seqno);
      after = seqs[seqs.length - 1];
      const alive = new Set<string>();
      for (const t of [live, ...logs]) {   // ⛔ 차례 = 발송 표 먼저 · 이력 표 나중(동시에 묻지 않는다)
        const found = await mysqlQuery(`SELECT seqno FROM ${t} WHERE app_etc1 = ? AND seqno IN (?)`, [campaignId, seqs.map(Number)]) as any[];
        for (const f of found) alive.add(String(f.seqno));
      }
      const gone = seqs.filter((s) => !alive.has(s));
      if (gone.length > 0) {
        await query(
          `UPDATE campaign_stopped_recipients SET confirmed_at = NOW()
            WHERE campaign_id = $1 AND queue_table = $2 AND seqno = ANY($3::bigint[]) AND confirmed_at IS NULL`,
          [campaignId, live, gone],
        );
      }
    }
  }
  const total = await query('SELECT count(*)::int AS n FROM campaign_stopped_recipients WHERE campaign_id = $1 AND confirmed_at IS NOT NULL', [campaignId]);
  return Number(total.rows[0]?.n || 0);
}

/** 멈춘 명단(확인된 줄만) — 부르기 전에 확인 안 된 줄을 한 번 더 확인한다 */
export async function listStoppedRecipients(campaignId: string): Promise<Array<{ phone: string; dueAt: string }>> {
  await confirmStopped(campaignId);
  const r = await query(
    `SELECT phone, to_char(due_at, 'YYYY-MM-DD HH24:MI:SS') AS due_at FROM campaign_stopped_recipients
      WHERE campaign_id = $1 AND confirmed_at IS NOT NULL ORDER BY due_at, id`,
    [campaignId],
  );
  return r.rows.map((x: any) => ({ phone: x.phone, dueAt: x.due_at }));
}

export interface StopPreview {
  companyId: string;
  campaignName: string;
  /** 이미 나감(나가는 중 · 60초 안에 나갈 행 포함) */
  gone: number;
  /** 지금 멈출 수 있음 */
  stoppable: number;
  /** 멈출 수 있는 행의 첫 · 마지막 예정 시각(KST 'YYYY-MM-DD HH:MM:SS') */
  nextAt: string | null;
  lastAt: string | null;
  /** 멈출 수 없는 까닭(멈출 수 있으면 null) */
  blocked: string | null;
}

/** 확인 창 = 멈추기와 같은 판정. 캠페인이 없으면 null */
export async function previewStop(campaignId: string): Promise<StopPreview | null> {
  const r = await query(
    `SELECT c.id, c.company_id, c.created_by, c.campaign_name, c.status, c.send_type, c.send_phase, c.scheduled_at, c.sent_at, c.created_at, c.send_config,
            (c.scheduled_at IS NOT NULL AND c.scheduled_at > NOW()) AS before_time,
            EXISTS (SELECT 1 FROM agency_send_requests a WHERE a.campaign_id = c.id OR a.dispatch_key = c.staging_id) AS is_agency
       FROM campaigns c WHERE c.id = $1`,
    [campaignId],
  );
  const c = r.rows[0];
  if (!c) return null;
  const queueTables = await getCampaignQueueTables(c.company_id, c.created_by || undefined, c.send_config);
  let stoppable = 0;
  let nextAt: string | null = null;
  let lastAt: string | null = null;
  for (const { table, where } of await stoppableWhereByTable(queueTables)) {
    const [x] = await mysqlQuery(
      `SELECT COUNT(*) AS n, DATE_FORMAT(MIN(sendreq_time), '${TIME_FMT}') AS a, DATE_FORMAT(MAX(sendreq_time), '${TIME_FMT}') AS b FROM ${table} WHERE ${where}`,
      [campaignId],
    ) as any[];
    if (!Number(x?.n)) continue;
    stoppable += Number(x.n);
    if (!nextAt || x.a < nextAt) nextAt = x.a;
    if (!lastAt || x.b > lastAt) lastAt = x.b;
  }
  const allTables = [...new Set([...queueTables, ...await getCampaignSmsTablesFor(c.company_id, c)])];
  const gone = Math.max(0, await smsCampaignRowCount(allTables, campaignId) - stoppable);
  return {
    companyId: c.company_id, campaignName: c.campaign_name, gone, stoppable, nextAt, lastAt,
    blocked: stopBlockedReason({ ...c, gone, stoppable }),
  };
}

function stopBlockedReason(c: {
  status: string; send_type: string | null; send_phase: string | null; before_time: boolean; is_agency: boolean; gone: number; stoppable: number;
}): string | null {
  if (c.send_type === 'journey') return '여정 발송은 여정 화면에서 멈춰 주세요.';
  if (c.status === 'sending' || isLoadingSendPhase(c.send_phase)) return '아직 대기열에 넣는 중입니다. 잠시 뒤 다시 눌러 주세요.';
  if (c.status === 'scheduled' && c.before_time) return '아직 예약 시각 전입니다. [취소]를 눌러 주세요.';
  if (c.status !== 'completed' && c.status !== 'scheduled') return '멈출 수 있는 상태가 아닙니다.';
  if (c.stoppable === 0) return '남은 발송이 없습니다.';
  if (c.is_agency && c.gone === 0) return '아직 한 통도 나가지 않은 대행발송입니다. 대행발송 내역에서 취소해 주세요.';
  return null;
}

export type StopResult =
  /** stopped = 멈춘 명단에서 확인된 전체(앞 시도가 표 하나를 지우고 끊겼으면 그 몫까지) · null = 멈췄지만 지금 세지 못함(명단을 받을 때 다시 센다) */
  | { ok: true; stopped: number | null; refundPending: boolean }
  | { ok: false; status: number; error: string };

/** 남은 건 멈추기 — 두 번 눌러도 같은 답(두 번째는 「남은 발송이 없습니다」) */
export async function stopRemaining(campaignId: string, by: { adminId: string | null; reason: string }): Promise<StopResult> {
  const pre = await previewStop(campaignId);
  if (!pre) return { ok: false, status: 404, error: '캠페인을 찾을 수 없습니다.' };
  if (pre.blocked) return { ok: false, status: 409, error: pre.blocked };
  const { cancelCampaign } = await import('./campaign-lifecycle');
  const r = await cancelCampaign(campaignId, pre.companyId, {
    queueOnly: true, skipTimeCheck: true, recordStopped: true,
    reason: by.reason, cancelledBy: by.adminId || undefined, cancelledByType: 'super_admin',
  });
  if (!r.success) return { ok: false, status: 409, error: r.error || '남은 발송을 멈추지 못했습니다. 잠시 후 다시 시도해 주세요.' };
  if (r.cancelledCount === 0) return { ok: false, status: 409, error: '남은 발송이 없습니다.' };
  // 멈춘 수를 정하는 곳은 명단 하나다. 이번에 지운 수(cancelledCount)로 대신하지 않는다 — 앞 시도 몫이 빠진 수가 된다.
  const stopped = await confirmStopped(campaignId).catch((e: any) => {
    console.error(`[남은 건 멈추기] ${campaignId} 멈춘 명단 확인 실패(내려받을 때 다시 확인):`, e?.message || e);
    return null;
  });
  return { ok: true, stopped, refundPending: r.refundPending === true };
}
