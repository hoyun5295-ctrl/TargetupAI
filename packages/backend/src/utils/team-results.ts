/**
 * Team 한줄로 결과 읽기 CT(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-1 ⑦ · §25-5 C1 · C3 · §25-6)
 *
 * 다리 문 GET /v1/campaigns(campaignsFor) · POST /v1/results(resultsFor) 의 유일한 판정 — 읽기만 · 쓰기 0.
 *   채널마다 출처 = 문자 · 카카오 getCampaignResultCounts + getCampaignLinkStats / 이메일 getEmailCampaign · listRecentSendEmailCampaigns / DM = 페이지 열람(dm_pages.view_count) + 그 DM 을 실어 보낸 문자 캠페인의 숫자.
 *   기존 CT 로 읽지 못하는 칸만 직접 SELECT(목록 = 아래 TEAM_RESULTS_DIRECT_SQL · 시험이 지킴).
 *   글 해시 = team-proxy.sendTextHash(전체 글) · 「전체 글」 = 캠페인 message_content / 이메일 제목 + 줄바꿈 + 글 본문 / DM 제목 (Team execution.compare 가 같은 규칙).
 *   채널 = Team 시안 채널 말(sms · lms · mms · kakao · email · mobile_dm) — 알림톡 · 브랜드 전용 = kakao · 그 밖 = 문자 유형(소문자).
 *   ★ 2027-01-02 GET /v1/past(pastFor) = Team 을 쓰기 전에 보낸 문자 · 카카오 — 끝난 발송만 · 글 전체 · 찾는 말 · 쪽(누가 볼 수 있는가는 Team ct/past 가 판정 · 여기는 그 회사 것만).
 *   발송 비용 = null — 캠페인 비용 계산이 한줄로AI 결과 화면 앞단(ResultsModal 예상 비용)에만 있다(백엔드 CT 0 · 보고 항목).
 */
import { query } from '../config/database';
import { getCampaignResultCounts } from './stats-aggregation';
import { getCampaignLinkStats } from './short-url';
import { getEmailCampaign, listRecentSendEmailCampaigns, type EmailCampaign } from './email-channel';
import { hasDmTokenCampaignColumn } from './dm/dm-recipient-token';
import { isBrandOnlyChannel } from './billing-types';
import { normalizeSendText, sendTextHash, proxyCampaignSql } from './team-proxy';

export type TeamRefType = 'campaign' | 'email' | 'dm';
export const TEAM_REF_TYPES: readonly TeamRefType[] = ['campaign', 'email', 'dm'];
export const TEAM_RESULTS_SINCE_DAYS = 30;
export const TEAM_RESULT_REFS_MAX = 200;
export const TEAM_PAST_PAGE = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface TeamCampaignItem {
  type: TeamRefType; id: string; head: string; textHash: string; channel: string; sendAt: string | null; recipients: number | null;
  /** 대신 작업 발송(proxyCampaignSql) — Team 이 그 판에 저절로 잇는다 · 손 집행 후보 · 잇기에서 뺀다(★1203 4R #2) · 이메일 · DM = false */
  proxy: boolean;
  /**
   * ★ §26-10 D-1-1 「끝난 발송이고 이 시각보다 먼저 시작하지 않았음」이 보장되는 시각(ISO) · 안 끝났거나 모르면 null.
   *   문자 · 카카오 = 끝(sent · completed) + 예약 = 예약 시각(그 전에 나가지 않음) · 즉시 = 만든 시각(만든 뒤 시작) / 이메일 = 이메일 CT 가 정함 / DM = 늘 null.
   *   Team 자동 잇기(execution.pickAuto)가 「컨펌 뒤 시작」 증명에만 쓴다 · 거름 · 정렬 · 다른 칸 0줄 변화.
   */
  floorAt: string | null;
}
export interface TeamResultItem {
  type: TeamRefType; id: string;
  sent: number | null; success: number | null; fail: number | null; pending: number | null;
  opened: number | null; clicked: number | null; costKrw: number | null; linkCount: number | null; final: boolean;
}

/** 직접 SELECT 하는 표 · 칸(기존 CT 로 못 읽는 칸만) — 시험이 이 목록과 아래 SQL 이 같은지 본다 */
export const TEAM_RESULTS_DIRECT_SQL = {
  campaignsList: `SELECT id, message_type, message_content, send_channel, scheduled_at, sent_at, target_count, status, created_at, ${proxyCampaignSql('campaigns')} AS proxy
     FROM campaigns
    WHERE company_id = $1::uuid
      AND status IN ('scheduled', 'sending', 'sent', 'completed')
      AND COALESCE(send_phase, '') NOT IN ('preparing', 'failed')
      AND COALESCE(scheduled_at, sent_at, created_at) >= $2::timestamptz
    ORDER BY COALESCE(scheduled_at, sent_at, created_at) DESC
    LIMIT 500`,
  dmList: `SELECT p.id, p.title, MAX(t.created_at) AS last_at, COUNT(DISTINCT t.customer_id)::int AS n
     FROM dm_recipient_tokens t
     JOIN dm_pages p ON p.id = t.dm_id AND p.company_id = t.company_id
    WHERE t.company_id = $1::uuid AND t.created_at >= $2::timestamptz
    GROUP BY p.id, p.title
    ORDER BY MAX(t.created_at) DESC
    LIMIT 200`,
  campaignCounts: `SELECT id, company_id, created_by, result_final, sent_count, success_count, fail_count
     FROM campaigns WHERE company_id = $1::uuid AND id = ANY($2::uuid[])`,
  /** ★1203 묶음 4 — 대리 허가가 기록한 발송 참조(team_proxy_items kind send)의 줄 · 목록과 같은 칸 · 상태 조건 없음(기록된 것은 그대로 보임) */
  campaignItems: `SELECT id, message_type, message_content, send_channel, scheduled_at, sent_at, target_count, status, created_at, ${proxyCampaignSql('campaigns')} AS proxy
     FROM campaigns WHERE company_id = $1::uuid AND id = ANY($2::uuid[])`,
  /** ★ T28 지난 발송 한 쪽 — 끝난 발송만 · $2 앞 · [$3, $4) 기간 · $5 찾는 낱말(모두 든 것 · 띄어쓰기 무시 · 화면에 보이는 제목과 글에서만 · 둘을 잇지 않는다) · 차례 = 보낸 때 · id(같은 때의 줄이 쪽 사이에서 빠지거나 겹치지 않게) */
  pastList: `SELECT id, message_type, message_content, message_subject, subject, send_channel, target_count, at, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_key
     FROM (SELECT *, COALESCE(scheduled_at, sent_at, created_at) AS at FROM campaigns
            WHERE company_id = $1::uuid AND status IN ('sent', 'completed') AND COALESCE(send_phase, '') NOT IN ('preparing', 'failed')) c
    WHERE at < $2::timestamptz AND ($3::timestamptz IS NULL OR at >= $3::timestamptz) AND ($4::timestamptz IS NULL OR at < $4::timestamptz)
      AND NOT EXISTS (SELECT 1 FROM unnest($5::text[]) w WHERE position(w IN lower(regexp_replace(concat_ws(chr(1), COALESCE(NULLIF(message_subject, ''), subject), message_content), '\\s', '', 'g'))) = 0)
      AND ($6::timestamptz IS NULL OR (at, id) < ($6::timestamptz, $7::uuid))
    ORDER BY at DESC, id DESC LIMIT ${TEAM_PAST_PAGE + 1}`,
  dmPages: `SELECT id, view_count FROM dm_pages WHERE company_id = $1::uuid AND id = ANY($2::uuid[])`,
  dmCarriers: `SELECT DISTINCT dm_id, campaign_id FROM dm_recipient_tokens
    WHERE company_id = $1::uuid AND dm_id = ANY($2::uuid[]) AND campaign_id IS NOT NULL`,
} as const;

const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : null);
const headOf = (text: string): string => Array.from(normalizeSendText(text).replace(/\s+/g, ' ')).slice(0, 40).join('');
const intOrNull = (v: unknown): number | null => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.round(Number(v))));

/** 캠페인 행 → Team 시안 채널 말 */
export function teamChannelOf(sendChannel: unknown, messageType: unknown): string {
  if (isBrandOnlyChannel(sendChannel) || String(sendChannel ?? '').trim() === 'alimtalk') return 'kakao';
  const t = String(messageType ?? '').trim().toUpperCase();
  return t === 'LMS' || t === 'MMS' ? t.toLowerCase() : t === 'SMS' || !t ? 'sms' : 'kakao';
}

/** 이메일 「전체 글」 = 제목 + 줄바꿈 + 글 본문(없으면 빈 글) */
export const emailFullText = (e: Pick<EmailCampaign, 'subject' | 'textBody'>): string => `${e.subject ?? ''}\n${e.textBody ?? ''}`;

/** ★ §26-10 D-1-2 캠페인 줄의 시작 하한 — 끝난 발송만(sent · completed) · 예약 = 예약 시각 · 즉시 = 만든 시각 · 그 밖 = null */
export function campaignFloorAt(r: { status?: unknown; scheduled_at?: unknown; created_at?: unknown }): string | null {
  if (r.status !== 'sent' && r.status !== 'completed') return null;
  return iso(r.scheduled_at ?? r.created_at);
}

/** 캠페인 행 → 다리 목록 한 줄(목록 · 대리 발송 참조가 같은 식) */
const campaignItemOf = (r: any): TeamCampaignItem => {
  const text = String(r.message_content ?? '');
  return { type: 'campaign', id: String(r.id), head: headOf(text), textHash: sendTextHash(text), channel: teamChannelOf(r.send_channel, r.message_type), sendAt: iso(r.scheduled_at ?? r.sent_at), recipients: intOrNull(r.target_count), proxy: r.proxy === true, floorAt: campaignFloorAt(r) };
};

/** 그 회사의 최근 발송(since 부터 · 30일 안) — 문자 · 카카오 캠페인 · 이메일 · DM */
export async function campaignsFor(companyId: string, since: Date): Promise<TeamCampaignItem[]> {
  const out: TeamCampaignItem[] = [];
  const c = await query(TEAM_RESULTS_DIRECT_SQL.campaignsList, [companyId, since.toISOString()]);
  for (const r of c.rows) out.push(campaignItemOf(r));
  // 이메일 = 발송 기준 시각으로 거른 최근 발송 · 보낸 시각도 그 기준 시각(이메일 CT 가 정함)
  for (const e of await listRecentSendEmailCampaigns(companyId, since)) {
    out.push({ type: 'email', id: e.id, head: headOf(e.subject ?? ''), textHash: sendTextHash(emailFullText(e)), channel: 'email', sendAt: iso(e.sendBaseAt), recipients: e.sentCount > 0 ? e.sentCount : null, proxy: false, floorAt: iso(e.floorAt) });
  }
  const d = await query(TEAM_RESULTS_DIRECT_SQL.dmList, [companyId, since.toISOString()]);
  for (const r of d.rows) {
    const title = String(r.title ?? '');
    out.push({ type: 'dm', id: String(r.id), head: headOf(title), textHash: sendTextHash(title), channel: 'mobile_dm', sendAt: iso(r.last_at), recipients: intOrNull(r.n), proxy: false, floorAt: null });
  }
  return out;
}

/** 대리 허가가 기록한 캠페인 참조의 목록 줄 — 그 회사 것만 · 꼴이 아닌 id 는 버림 · 순서 = 넘긴 순서 */
export async function campaignItemsFor(companyId: string, ids: readonly string[]): Promise<TeamCampaignItem[]> {
  const want = [...new Set(ids.map((x) => x.toLowerCase()).filter((x) => UUID_RE.test(x)))];
  if (!want.length) return [];
  const rows = (await query(TEAM_RESULTS_DIRECT_SQL.campaignItems, [companyId, want])).rows;
  const byId = new Map(rows.map((r: any) => [String(r.id), campaignItemOf(r)]));
  return want.map((id) => byId.get(id)).filter((x): x is TeamCampaignItem => !!x);
}

export interface TeamPastItem { id: string; channel: string; subject: string | null; text: string; sentAt: string; recipients: number | null; success: number | null; clicked: number | null }
export interface TeamPastQuery { before: Date; from: Date | null; to: Date | null; words: string[]; cursor: { at: string; id: string } | null }

/** ★ T28 지난 발송(새것부터 한 쪽) + 그 결과(결과 문과 같은 판정) · next = 다음 쪽 자리(없으면 null) */
export async function pastFor(companyId: string, q: TeamPastQuery): Promise<{ items: TeamPastItem[]; next: string | null }> {
  const words = q.words.map((w) => w.toLowerCase().replace(/\s/g, '')).filter(Boolean);
  const rows = (await query(TEAM_RESULTS_DIRECT_SQL.pastList, [companyId, q.before.toISOString(), q.from?.toISOString() ?? null, q.to?.toISOString() ?? null, words, q.cursor?.at ?? null, q.cursor?.id ?? null])).rows;
  const page = rows.slice(0, TEAM_PAST_PAGE);
  const res = new Map((await resultsFor(companyId, page.map((r: any) => ({ type: 'campaign' as const, id: String(r.id) })))).map((r) => [r.id, r]));
  const last = page[page.length - 1];
  return {
    items: page.map((r: any) => ({
      id: String(r.id), channel: teamChannelOf(r.send_channel, r.message_type), subject: String(r.message_subject || r.subject || '').trim() || null, text: String(r.message_content ?? ''),
      sentAt: iso(r.at)!, recipients: intOrNull(r.target_count), success: res.get(String(r.id))?.success ?? null, clicked: res.get(String(r.id))?.clicked ?? null,
    })),
    next: rows.length > page.length && last ? `${last.at_key}|${last.id}` : null,
  };
}

/** 물은 참조의 결과 — 그 회사 것만(다른 회사 · 없는 참조 = 답에 없음 = Team 이 missing) · 같은 참조 = 한 줄 */
export async function resultsFor(companyId: string, refs: ReadonlyArray<{ type: TeamRefType; id: string }>): Promise<TeamResultItem[]> {
  const ids = (t: TeamRefType) => [...new Set(refs.filter((r) => r.type === t).map((r) => r.id.toLowerCase()).filter((id) => UUID_RE.test(id)))];
  const out: TeamResultItem[] = [];

  const campaignIds = ids('campaign');
  if (campaignIds.length) {
    const rows = (await query(TEAM_RESULTS_DIRECT_SQL.campaignCounts, [companyId, campaignIds])).rows;
    const counts = await getCampaignResultCounts(rows);
    for (const r of rows) {
      const n = counts.get(r.id);
      const link = await getCampaignLinkStats(r.id);
      out.push({ type: 'campaign', id: String(r.id), sent: n?.sent ?? null, success: n?.success ?? null, fail: n?.fail ?? null, pending: n?.pending ?? null, opened: null, clicked: link.links > 0 ? link.clicks : null, costKrw: null, linkCount: link.links, final: r.result_final === true });
    }
  }

  for (const id of ids('email')) {
    const e = await getEmailCampaign(companyId, id);
    if (!e) continue;
    out.push({ type: 'email', id: e.id, sent: e.sentCount, success: null, fail: e.bounceCount, pending: null, opened: e.openCount, clicked: e.clickCount, costKrw: null, linkCount: null, final: e.status === 'completed' || e.status === 'failed' });
  }

  const dmIds = ids('dm');
  if (dmIds.length) {
    const pages = (await query(TEAM_RESULTS_DIRECT_SQL.dmPages, [companyId, dmIds])).rows;
    const carriers = new Map<string, string[]>();
    if (pages.length && (await hasDmTokenCampaignColumn())) {
      for (const x of (await query(TEAM_RESULTS_DIRECT_SQL.dmCarriers, [companyId, pages.map((p: any) => p.id)])).rows) {
        carriers.set(String(x.dm_id), [...(carriers.get(String(x.dm_id)) ?? []), String(x.campaign_id)]);
      }
    }
    const allCarrier = [...new Set([...carriers.values()].flat())];
    const carrierRows = allCarrier.length ? (await query(TEAM_RESULTS_DIRECT_SQL.campaignCounts, [companyId, allCarrier])).rows : [];
    const carrierCounts = await getCampaignResultCounts(carrierRows);
    const finalOf = new Map(carrierRows.map((r: any) => [String(r.id), r.result_final === true]));
    for (const p of pages) {
      const cs = (carriers.get(String(p.id)) ?? []).filter((id) => carrierCounts.has(id));
      const sum = (k: 'sent' | 'success' | 'fail' | 'pending') => (cs.length ? cs.reduce((a, id) => a + carrierCounts.get(id)![k], 0) : null);
      out.push({ type: 'dm', id: String(p.id), sent: sum('sent'), success: sum('success'), fail: sum('fail'), pending: sum('pending'), opened: intOrNull(p.view_count), clicked: null, costKrw: null, linkCount: null, final: cs.length > 0 && cs.every((id) => finalOf.get(id) === true) });
    }
  }
  return out;
}
