/**
 * ★ 2026-12-06 CT: Team 한줄로 메시징 다리 읽기 문(설계서 team-hanjullo docs/design.md §26-2 ④ · §26-3 A · C · D · J) — 토큰 없음 · 차감 0.
 *
 *   agencyPreview  = 대행 한 번에 미리보기 처리 함수(자격 → 받기 → 미리보기 · 화면 차례) · 답에서 표본(sample · sampleRows) 뺌
 *   agencyList     = 그 회사의 메일 접수 원장(보낸 사람 메일 뺌) + 대행 요청(화면 공개 꼴) · 커서(updated_at · id) 뒤 + 끝나지 않은 id
 *   journeyParse   = 여정 문장 읽기 처리 함수(차감 0)
 *   journeyRead    = 여정 판 읽기 처리 함수 + 여정 지문(같은 지문 함수 · 읽기 앞뒤 지문이 같을 때만 = 판과 지문이 같은 때)
 *   autoApproval   = 승인 창 열기 처리 함수(heldPreviewTurn · 새 미리보기 id 를 보관)
 *   kakaoTemplates = 알림톡 템플릿 목록 처리 함수(회사 전체) · 고른 칸
 */
import { query } from '../config/database';
import { callHandler } from './team-produce';
import { runChain, type BridgeUser, type CapturedReply } from './reply-capture';
import { agencyHandlers, agencyPublicRow } from '../routes/agency-send';
import { aiHandlers } from '../routes/ai';
import { alimtalkHandlers } from '../routes/alimtalk';
import { heldPreviewTurn } from './automarketing-preview';
import { journeyFingerprint } from './journey-builder';

/** 읽기 답 = 처리 함수 상태 · 몸 그대로(다리 문이 그 상태로 Team 에) */
export interface ReadReply { status: number; body: any }

/** 표본 칸(sample · sampleRows)을 어느 깊이에 있든 뺀다 */
export function withoutSamples(v: any): any {
  if (Array.isArray(v)) return v.map(withoutSamples);
  if (!v || typeof v !== 'object' || v instanceof Date) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) if (k !== 'sample' && k !== 'sampleRows') out[k] = withoutSamples(x);
  return out;
}

const replyOf = (r: CapturedReply): ReadReply => ({ status: r.status, body: r.body ?? { success: false, error: '한줄로AI 에서 처리하지 못했어요.' } });

export async function agencyPreview(user: BridgeUser, req: any): Promise<ReadReply> {
  req.user = user;
  const r = await runChain([agencyHandlers.eligible, agencyHandlers.upload, agencyHandlers.oneStepPreview] as any, req);
  return { status: r.status, body: withoutSamples(r.body ?? { success: false, error: '한줄로AI 에서 처리하지 못했어요.' }) };
}

/** 한 번에 돌려주는 줄 상한(요청 · 메일 각각) · 끝나지 않은 id 상한 */
export const AGENCY_LIST_MAX = 200;
export const AGENCY_IDS_MAX = 500;

export interface AgencyCursor { at: string; id: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const at = (v: any) => (v instanceof Date ? v.toISOString() : v ?? null);

/**
 * 한 원장 = 커서 뒤 줄(원장 시각 · id 차례 · 상한) + 끝나지 않은 id 다시 읽기 → id 하나에 한 줄 · 다음 커서 = 커서 뒤 줄의 마지막.
 * (updated_at 이 모든 바뀜에 오르지 않는 원장이라 끝나지 않은 줄은 id 로 다시 읽는다)
 */
async function ledgerRows(table: 'agency_send_requests' | 'agency_send_email_intake', cols: string, idType: 'uuid' | 'bigint', companyId: string, after: AgencyCursor | null | undefined, openIds: string[]) {
  const t = `COALESCE(updated_at, created_at)`;
  // 커서 시각 = 마이크로초 글자(JS Date 는 밀리초라 왕복하면 같은 줄을 다시 집는다)
  const key = `to_char(${t} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ledger_at`;
  const head = await query(
    `SELECT ${cols}, ${key} FROM ${table} i
      WHERE company_id = $1::uuid AND ($2::timestamptz IS NULL OR (${t}, id) > ($2::timestamptz, $3::${idType}))
      ORDER BY ${t}, id LIMIT ${AGENCY_LIST_MAX + 1}`,
    [companyId, after?.at ?? null, after?.at ? after.id : null],
  );
  const more = head.rows.length > AGENCY_LIST_MAX;
  const rows = head.rows.slice(0, AGENCY_LIST_MAX);
  const last = rows[rows.length - 1];
  const cursor: AgencyCursor | null = last ? { at: last.ledger_at, id: String(last.id) } : (after ?? null);
  const ids = openIds.slice(0, AGENCY_IDS_MAX);
  const open = ids.length
    ? (await query(`SELECT ${cols}, ${key} FROM ${table} i WHERE company_id = $1::uuid AND id = ANY($2::${idType}[])`, [companyId, ids])).rows
    : [];
  const seen = new Set(rows.map((r: any) => String(r.id)));
  return { rows: [...rows, ...open.filter((r: any) => !seen.has(String(r.id)))], cursor, more };
}

export async function agencyList(companyId: string, opts: { requestsAfter?: AgencyCursor | null; mailsAfter?: AgencyCursor | null; openRequestIds?: string[]; openMailIds?: string[] }) {
  const okCursor = (c: AgencyCursor | null | undefined, idOk: (s: string) => boolean) =>
    c && typeof c.at === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/.test(c.at) && typeof c.id === 'string' && idOk(c.id) ? c : null;
  const isBig = (s: string) => /^\d{1,18}$/.test(s);
  const req = await ledgerRows('agency_send_requests', '*', 'uuid', companyId, okCursor(opts.requestsAfter, (s) => UUID_RE.test(s)),
    (opts.openRequestIds ?? []).filter((s) => typeof s === 'string' && UUID_RE.test(s)));
  const mail = await ledgerRows('agency_send_email_intake',
    `id, status, reason, request_ids, created_at, decided_at, to_jsonb(i) ->> 'reply_subject' AS reply_subject, to_jsonb(i) ->> 'reply_text' AS reply_text`,
    'bigint', companyId, okCursor(opts.mailsAfter, isBig), (opts.openMailIds ?? []).filter((s) => typeof s === 'string' && isBig(s)));
  return {
    requests: req.rows.map((r: any) => ({ ...agencyPublicRow(r), ledgerAt: r.ledger_at, createdAt: at(r.created_at) })),
    requestsCursor: req.cursor, requestsMore: req.more,
    mails: mail.rows.map((m: any) => ({
      id: String(m.id), status: m.status, reason: m.reason ?? null, replySubject: m.reply_subject ?? null, replyText: m.reply_text ?? null,
      requestIds: Array.isArray(m.request_ids) ? m.request_ids.map(String) : [],
      receivedAt: at(m.created_at), decidedAt: at(m.decided_at), ledgerAt: m.ledger_at,
    })),
    mailsCursor: mail.cursor, mailsMore: mail.more,
  };
}

export async function journeyParse(user: BridgeUser, sentence: unknown): Promise<ReadReply> {
  return replyOf(await callHandler(aiHandlers.journeyParse, user, { sentence }));
}

/** 판 읽기 앞뒤 지문이 같을 때까지(최대 3번) — 판과 지문이 같은 여정에서 나온 것만 돌려준다 */
export async function journeyRead(user: BridgeUser, journeyId: string): Promise<ReadReply> {
  for (let i = 0; i < 3; i++) {
    const before = await journeyFingerprint(query, user.companyId, journeyId);
    const r = await callHandler(aiHandlers.journeyDetail, user, {}, { params: { id: journeyId } });
    if (r.status >= 400 || r.body?.success === false) return replyOf(r);
    const after = await journeyFingerprint(query, user.companyId, journeyId);
    if (before && before === after) return { status: 200, body: { ...r.body, fingerprint: after } };
  }
  return { status: 409, body: { success: false, code: 'JOURNEY_BUSY', error: '여정이 고쳐지는 중이에요. 잠시 뒤 다시 열어 주세요.' } };
}

export async function autoApproval(user: BridgeUser, operatorId: string): Promise<ReadReply> {
  return replyOf(await heldPreviewTurn(null, user.companyId, user.userId, () => callHandler(aiHandlers.autoApprovalPreview, user, {}, { params: { id: operatorId } })));
}

export async function kakaoTemplates(user: BridgeUser): Promise<ReadReply> {
  const r = await callHandler(alimtalkHandlers.templates, user, {});
  if (r.status >= 400 || r.body?.success === false) return replyOf(r);
  return {
    status: 200,
    body: {
      success: true,
      templates: (Array.isArray(r.body?.templates) ? r.body.templates : []).map((t: any) => ({
        id: t.id, templateCode: t.template_code, name: t.template_name, category: t.category ?? null, status: t.status,
        content: t.content ?? '', rejectReason: t.reject_reason ?? null, stateView: t.state_view ?? null,
        createdAt: t.created_at ?? null, updatedAt: t.updated_at ?? null,
      })),
    },
  };
}
