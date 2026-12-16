/**
 * agency-send-overlap.ts — 대행발송 같은 날 겹치는 접수 판정 CT (★ 2026-12-16 C191 · 뿌리 R132)
 *
 * 설계 = docs/2026-12-16-agency-overlap-confirm-design.md §5.
 * 접수 = 금강제화 순천점 두 건(같은 3,091명 · 같은 13:00)이 담당자가 앞 건 취소를 잊어 둘 다 나갔다.
 * 겹침(같은 회사 · 보낼 시각의 서울 날짜가 같음 · 받는 분이 작은 명단의 절반 이상)을 찾고 · 고르게 하고 · 앞 접수를 정리하는 곳은 이 파일 하나다.
 *   승인을 쓰는 두 CT(approveAgencyRequestTx · overrideSpamBlockTx)는 관문 · 정리 · 남기기를 부르기만 한다.
 * ⛔ 범위 = 로그인 관리자(ownerUserId null)만 회사 전체 · 그 밖(일반 사용자 · 링크 · 승인 요청 문자)은 그 접수를 낸 계정의 접수만(다른 계정 명단 노출 0).
 * ⛔ 「앞 접수 취소」 = 먼저 접수한 건만 · 로그인만(링크 권한은 그 접수 하나 · 맨 나중 접수는 이 기능으로 취소되지 않는다).
 * ⛔ 다른 행(앞 접수)에 손댄 뒤에는 이 건도 반드시 바뀐 채로 커밋한다(agencyOverlapHoldTx · 설계서 §5-2 3 · 4).
 */
import type { PoolClient } from 'pg';
import { query } from '../config/database';
import { agencyActions } from './agency-send-actions';
import { cancelAgencyRequestTx } from './agency-send-cancel';
import { agencyManagerPhones } from './agency-send-link';
import { formatWhen, shortLabel } from './agency-send-notify';
import { isDeliveredByTime, type AgencySendStatus } from './agency-send-state';

export const AGENCY_OVERLAP_MIN_RATIO = 0.5;

/** (순수) 겹침인가 = 겹친 수 ÷ 작은 쪽 인원 ≥ 0.5 */
export function isAgencyOverlap(overlap: number, a: number, b: number): boolean {
  const min = Math.min(Number(a) || 0, Number(b) || 0);
  return min > 0 && Number(overlap) / min >= AGENCY_OVERLAP_MIN_RATIO;
}

/** 셈에서 빼는 상태 = 끝나 나가지 않는 건(취소 중 cancelling 은 센다 · 큐 정리가 안 끝났다) */
const PAIRS_SQL = `
  WITH a AS (SELECT id, company_id, recipient_count AS an, (requested_at AT TIME ZONE 'Asia/Seoul')::date AS d
               FROM agency_send_requests WHERE id = ANY($1::uuid[])),
       p AS (SELECT a.id AS a_id, o.id AS o_id, a.an, o.recipient_count AS bn
               FROM a JOIN agency_send_requests o
                 ON o.company_id = a.company_id AND o.id <> a.id
                AND (o.requested_at AT TIME ZONE 'Asia/Seoul')::date = a.d
                AND o.status NOT IN ('expired','cancelled')
                AND ($2::uuid IS NULL OR o.created_by = $2::uuid))
  SELECT p.a_id, p.o_id, p.an, p.bn,
         (SELECT count(*)::int FROM agency_send_recipients x
            JOIN agency_send_recipients y ON y.request_id = p.o_id AND y.phone = x.phone
           WHERE x.request_id = p.a_id) AS overlap
    FROM p`;

/** 쌍 읽기(SQL 한 벌) · scope = null(회사 전체) 또는 계정 id(그 계정이 낸 접수만) */
async function loadAgencyOverlapPairs(ids: string[], scope: string | null): Promise<Map<string, Array<{ otherId: string; overlap: number }>>> {
  const out = new Map<string, Array<{ otherId: string; overlap: number }>>();
  if (ids.length === 0) return out;
  const r = await query(PAIRS_SQL, [ids, scope]);
  for (const p of r.rows) {
    if (!isAgencyOverlap(p.overlap, p.an, p.bn)) continue;
    const key = String(p.a_id);
    out.set(key, [...(out.get(key) || []), { otherId: String(p.o_id), overlap: Number(p.overlap) }]);
  }
  return out;
}

export type AgencyOverlapActor =
  | { via: 'screen'; userId: string | null; ownerUserId: string | null | undefined; userType?: string }   // ownerUserId = null = 회사 전체를 보는 계정
  | { via: 'link'; phone: string }   // 이름은 이 번호가 그 접수의 담당자일 때만
  | { via: 'system' };   // 승인 요청 문자(이름 0)

export interface AgencyOverlapItem {
  id: string; revision: number; label: string; status: string;
  gone: boolean; earlier: boolean; createdAt: string; requestedAt: string;
  recipientCount: number; overlap: number;
  /** 「앞 접수 취소」가 취소할 건 */
  target: boolean;
  /** 이 주체가 이 건을 취소할 수 있는가 */
  cancel: { ok: boolean; reason: string | null };
}
export interface AgencyOverlapView {
  items: AgencyOverlapItem[];
  /** 먼저 접수 · 안 나감 · 취소 중 아님 */
  targets: string[];
  /** 로그인 · targets ≥ 1 · 전부 cancel.ok */
  cancelable: boolean;
  /** cancelable 이 거짓인 첫 사유(화면 한 줄 · UNAVAILABLE 응답) */
  cancelReason: string | null;
  /** 취소 처리 중인 건이 있음 */
  waiting: boolean;
  maxOverlap: number;
}

const EMPTY: AgencyOverlapView = { items: [], targets: [], cancelable: false, cancelReason: null, waiting: false, maxOverlap: 0 };
export const AGENCY_OVERLAP_LINK_CANCEL_REASON = '앞 접수는 그 접수 안내 문자의 주소나 한줄로 대행발송 화면에서 취소해 주세요.';
const LATER_REASON = '나중에 접수한 건이에요. 이 건만 보내려면 나중 건을, 나중 건만 보내려면 이 건을 취소해 주세요.';
const EARLIEST_REASON = '나중에 접수한 건만 보내려면 이 건을 취소해 주세요.';

/** 접수 순서(created_at · 같으면 id) — 「먼저 접수」 · 「나중에 접수」가 늘 갈린다 */
function isEarlier(o: any, row: any): boolean {
  const a = new Date(o.created_at).getTime();
  const b = new Date(row.created_at).getTime();
  return a !== b ? a < b : String(o.id) < String(row.id);
}

/** 이 접수와 겹치는 접수(범위 · 순서 · 취소 대상을 여기 한 곳이 정한다) */
export async function findAgencyOverlaps(row: any, actor: AgencyOverlapActor, now: Date = new Date()): Promise<AgencyOverlapView> {
  const scope = actor.via === 'screen' && actor.ownerUserId === null ? null : (row?.created_by ? String(row.created_by) : undefined);
  if (scope === undefined) return EMPTY;
  const pairs = (await loadAgencyOverlapPairs([String(row.id)], scope)).get(String(row.id)) || [];
  if (pairs.length === 0) return EMPTY;
  const others = await query(
    `SELECT * FROM agency_send_requests WHERE id = ANY($1::uuid[]) AND company_id = $2::uuid`,
    [pairs.map((p) => p.otherId), row.company_id],
  );
  const byId = new Map<string, any>(others.rows.map((o: any) => [String(o.id), o]));
  const items: AgencyOverlapItem[] = [];
  for (const p of pairs) {
    const o = byId.get(p.otherId);
    if (!o) continue;
    const status = String(o.status);
    const gone = status === 'sent' || isDeliveredByTime(status as AgencySendStatus, new Date(o.requested_at), now);
    const earlier = isEarlier(o, row);
    const label = actor.via === 'system' ? ''
      : actor.via === 'link' && !agencyManagerPhones(o).includes(actor.phone) ? '같은 계정의 다른 접수'
        : shortLabel(o.file_name || o.original_content, 30);
    const cancel = actor.via !== 'screen' ? { ok: false, reason: actor.via === 'link' ? AGENCY_OVERLAP_LINK_CANCEL_REASON : null }
      : !earlier ? { ok: false, reason: LATER_REASON }
        : gone ? { ok: false, reason: '이미 나간 건이에요.' }
          : agencyActions('user', o, now).cancel;
    items.push({
      id: String(o.id), revision: Number(o.revision), label, status, gone, earlier,
      createdAt: new Date(o.created_at).toISOString(), requestedAt: new Date(o.requested_at).toISOString(),
      recipientCount: Number(o.recipient_count || 0), overlap: p.overlap,
      target: earlier && !gone && status !== 'cancelling', cancel,
    });
  }
  items.sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id));
  const targets = items.filter((i) => i.target);
  const cancelable = actor.via === 'screen' && targets.length > 0 && targets.every((i) => i.cancel.ok);
  const cancelReason = cancelable ? null
    : actor.via === 'link' ? AGENCY_OVERLAP_LINK_CANCEL_REASON
      : targets.length === 0 ? EARLIEST_REASON
        : targets.find((i) => !i.cancel.ok)?.cancel.reason || null;
  return {
    items, targets: targets.map((i) => i.id), cancelable, cancelReason,
    waiting: items.some((i) => i.status === 'cancelling'),
    maxOverlap: items.reduce((m, i) => Math.max(m, i.overlap), 0),
  };
}

export type AgencyOverlapDecision =
  | { ok: true; choice: 'none' | 'both' | 'cancel_others'; toCancel: Array<{ id: string; revision: number }> }
  | { ok: false; status: 409; code: 'OVERLAP_ACK_REQUIRED' | 'OVERLAP_CANCEL_PENDING' | 'OVERLAP_CANCEL_UNAVAILABLE'; error: string };

/** (순수) 관문 판정 · 확인값 = { choice: 'both' | 'cancel_others', items: [{ id, revision }] } */
export function decideAgencyOverlap(view: AgencyOverlapView, ack: unknown): AgencyOverlapDecision {
  if (view.items.length === 0) return { ok: true, choice: 'none', toCancel: [] };
  // 취소 CT 는 잡는 순간 revision 을 올린다 → revision 대조보다 먼저 본다
  if (view.waiting) return { ok: false, status: 409, code: 'OVERLAP_CANCEL_PENDING', error: '앞 접수 취소를 처리하고 있어요. 끝난 뒤 다시 승인해 주세요.' };
  const a = ack as any;
  const choice = a?.choice === 'both' || a?.choice === 'cancel_others' ? a.choice : null;
  const seen = new Map<string, number>(
    (Array.isArray(a?.items) ? a.items : []).map((i: any) => [String(i?.id), Number(i?.revision)] as [string, number]),
  );
  if (!choice || view.items.some((i) => seen.get(i.id) !== i.revision)) {
    return { ok: false, status: 409, code: 'OVERLAP_ACK_REQUIRED', error: '같은 날 같은 분들께 나갈 다른 접수가 있어요. 내용을 확인한 뒤 다시 승인해 주세요.' };
  }
  if (choice === 'both') return { ok: true, choice: 'both', toCancel: [] };
  if (!view.cancelable) {
    return { ok: false, status: 409, code: 'OVERLAP_CANCEL_UNAVAILABLE', error: view.cancelReason || '앞 접수를 여기서 취소할 수 없어요.' };
  }
  return { ok: true, choice: 'cancel_others', toCancel: view.items.filter((i) => i.target).map((i) => ({ id: i.id, revision: i.revision })) };
}

/** 관문 = 찾기 + 판정(승인 CT 두 곳이 부른다 · 찾기 실패 = 던짐 = 승인 0) */
export async function agencyOverlapGate(row: any, actor: AgencyOverlapActor, ack: unknown, now: Date = new Date()): Promise<AgencyOverlapDecision & { view: AgencyOverlapView }> {
  const view = await findAgencyOverlaps(row, actor, now);
  return { ...decideAgencyOverlap(view, ack), view };
}

/**
 * 승인 사건 payload 의 overlap 칸(겹침 있을 때만 · 고른 것과 건수만).
 *   다른 접수 id 는 남기지 않는다: 관리자가 회사 전체 범위로 승인하면 다른 계정 접수가 섞이고, 이 사건은 이 건 주인의 상세 이력에 그대로 나간다(Codex 구현 1R #3).
 *   취소된 건 쪽은 자기 취소 사건 · 사유가 남는다.
 */
export function agencyOverlapEventOf(gate: { choice?: string; view: AgencyOverlapView } | null, cancelled: string[]): Record<string, unknown> {
  if (!gate || gate.view.items.length === 0) return {};
  return { overlap: { choice: gate.choice, items: gate.view.items.length, cancelled: cancelled.length } };
}

const SETTLE_SAVEPOINT = 'agency_overlap_settle';

/** 다른 행에 손댄 뒤 이 건을 바뀐 채로 남기기(ROLLBACK TO SAVEPOINT → revision +1 · 상태 · 문안 · 승인 마감 그대로 · 커밋은 부른 쪽) */
export async function agencyOverlapHoldTx(client: PoolClient, requestId: string): Promise<void> {
  await client.query(`ROLLBACK TO SAVEPOINT ${SETTLE_SAVEPOINT}`);
  await client.query(`UPDATE agency_send_requests SET revision = revision + 1, updated_at = NOW() WHERE id = $1::uuid`, [requestId]);
}

/**
 * 「앞 접수 취소」 정리 = 이 건 잠금을 쥔 client 로(설계서 §5-2) · 취소 CT 를 건마다 본 revision 으로(새 취소 로직 0 · 로그인만)
 *   → 관문 2(같은 확인값을 both 로) → 실패면 이 건 revision +1(되돌리지 않는다 · 부른 쪽은 COMMIT 뒤 409).
 * ponytail: 취소 CT 는 풀의 다른 연결(승인 하나당 연결 둘) · 겹침 취소 승인이 풀 크기만큼 동시에 몰리면 막힌다 · 그때 취소 CT 에 client 를 넘긴다.
 */
export async function settleAgencyOverlapCancel(
  client: PoolClient, row: any, actor: Extract<AgencyOverlapActor, { via: 'screen' }>, ack: unknown,
  toCancel: Array<{ id: string; revision: number }>,
): Promise<{ ok: true; cancelled: string[] } | { ok: false; status: 409; code: 'OVERLAP_CANCEL_FAILED' | 'OVERLAP_CANCEL_PENDING' | 'OVERLAP_ACK_REQUIRED' | 'OVERLAP_CANCEL_UNAVAILABLE'; error: string }> {
  await client.query(`SAVEPOINT ${SETTLE_SAVEPOINT}`);
  const cancelled: string[] = [];
  for (const t of toCancel) {
    const r = await cancelAgencyRequestTx({
      requestId: t.id, companyId: String(row.company_id), reason: '같은 분들께 나갈 다른 접수를 승인하며 취소',
      ownerUserId: actor.ownerUserId === null ? null : (actor.ownerUserId ?? String(row.created_by)), cancelledBy: actor.userId, cancelledByType: actor.userType, revision: t.revision,
    });
    if (!r.ok) {
      await agencyOverlapHoldTx(client, String(row.id));
      const cur = (await query(`SELECT file_name, original_content, created_at FROM agency_send_requests WHERE id = $1::uuid`, [t.id])).rows[0];
      const what = cur ? `${shortLabel(cur.file_name || cur.original_content, 30)} · ${formatWhen(new Date(cur.created_at)).slice(-5)} 접수` : '앞 접수';
      return { ok: false, status: 409, code: 'OVERLAP_CANCEL_FAILED', error: `앞 접수(${what})를 취소하지 못해 승인하지 않았어요. ${r.error}` };
    }
    cancelled.push(t.id);
  }
  const again = decideAgencyOverlap(await findAgencyOverlaps(row, actor), { ...(ack as any), choice: 'both' });
  if (!again.ok) {
    await agencyOverlapHoldTx(client, String(row.id));
    return again;
  }
  return { ok: true, cancelled };
}

/** 승인 요청 문자 한 줄(같은 계정 범위 · 이름 0 · 실패 = '' · 승인 요청을 막지 않는다) */
export async function agencyOverlapNoticeLine(row: any): Promise<string> {
  try {
    const v = await findAgencyOverlaps(row, { via: 'system' });
    if (v.items.length === 0) return '';
    if (v.items.length === 1) {
      const i = v.items[0];
      return `같은 날 ${formatWhen(new Date(i.requestedAt)).slice(-5)}에 ${i.gone ? '나간' : '보낼'} 다른 접수와 받는 분 ${i.overlap.toLocaleString()}명이 겹칩니다. 승인할 때 둘 다 보낼지 고르게 됩니다.`;
    }
    return `같은 날 보낼 다른 접수 ${v.items.length}건과 받는 분이 겹칩니다(가장 많이 겹친 건 ${v.maxOverlap.toLocaleString()}명). 승인할 때 둘 다 보낼지 고르게 됩니다.`;
  } catch (err) {
    console.warn('[agency-overlap] 승인 요청 문자 겹침 줄 실패:', (err as Error)?.message);
    return '';
  }
}

/** 운영 대행 내역 = 안 나간 살아 있는 줄마다 겹친 건수(회사 전체 · 실패 = 빈 표) */
export async function loadAgencyOverlapCounts(rows: any[], now: Date = new Date()): Promise<Map<string, number>> {
  const live = rows.filter((r) => {
    const s = String(r.status) as AgencySendStatus;
    return !['expired', 'cancelled', 'sent'].includes(s) && !isDeliveredByTime(s, new Date(r.requested_at), now);
  }).map((r) => String(r.id));
  try {
    const pairs = await loadAgencyOverlapPairs(live, null);
    return new Map([...pairs].map(([id, list]) => [id, list.length]));
  } catch (err) {
    console.warn('[agency-overlap] 운영 대행 내역 겹침 건수 실패:', (err as Error)?.message);
    return new Map();
  }
}
