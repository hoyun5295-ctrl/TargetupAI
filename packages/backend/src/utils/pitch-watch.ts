/**
 * ★ CT: 제안 감시 읽기 (★2026-12-24 C209 Harold 「어떤 IP 에서 어디까지 뭘 봤고 뭘 눌렀는지」 · 「내 계정(ceo)만 볼 수 있는 메뉴」)
 *
 * 맞춤 제안 주소 + Team 제안 페이지의 열람을 한 줄씩 = 연 기록(audit_logs · IP · 회선 주인 · 기기) + 본 기록(public_page_visits · 머문 초 · 본 쪽 · 한 일).
 *   쓰는 곳 = 슈퍼관리자 「제안 감시」(routes/team-pitch.ts /watch) · 「맞춤 제안 주소」 상세이력(routes/admin-pitch.ts /pages/:page/visits). 문 = 둘 다 isWatchLogViewer.
 * 잇기 = 서버가 만든 방문 번호(details.visit = public_page_visits.id · utils/pitch-recorder.ts).
 *   ponytail: 번호가 없던 때(1224 배포 전)의 열람은 같은 페이지 · 같은 IP · 앞뒤 3분에서 가장 가까운 방문과 잇는다. 방문 보관이 90일이라 그 뒤에는 이 갈래를 지운다.
 * 못 이은 것도 숨기지 않는다: 연 기록만 = 「화면 기록 없음」(미리보기 로봇 · 바로 닫음) · 본 기록만 = 「연 기록 없음」.
 */
import { query } from '../config/database';
import { PUBLIC_VISIT_READ_LIMIT, TEAM_PITCH_VISIT_PAGE, VISIT_PERIOD_START_SQL, type VisitEvent } from './public-visits';
import { PITCH_EVENTS_MAX } from './pitch-recorder';
import {
  PITCH_OPEN_ACTION, PITCH_REPLY_ACTION, describeDevice, describePitchReply, fillIpOwners, isOfficeIp, isOffHours, listPitchPages, normalizeIp,
} from './watch-alert';
import {
  TEAM_PITCH_BLOCKED_ACTION, TEAM_PITCH_OPEN_ACTION, TEAM_PITCH_SECTION_COUNT, TEAM_PITCH_SETTING_ACTION, TEAM_PITCH_SIGNAL_ACTION,
  TEAM_PITCH_SIGNAL_LABEL, isTeamPitchReopen, isTeamPitchRestricted, teamPitchWhat, type TeamPitchSignalKind,
} from './team-pitch';
import { pitchSlideCountOf } from './pitch-template';

export interface PitchWatchStep {
  /** view = 틀을 본 % · 영상을 본 초(★1230 C223) · reply = 만나기 요청 */
  at: string; kind: 'see' | 'click' | 'try' | 'view' | 'reply';
  /** 본 쪽 = 그 쪽 제목 · 누름 = 단추 글자 · 시도 = 우클릭 · 저장 … · 그 밖 = 다 쓴 글 */
  label: string;
  /** 그때 보고 있던 쪽(1부터 · 서명된 시도 신호 = 모름) */
  slide: number | null;
  seconds?: number;
  /** 페이지를 연 IP 와 다른 곳에서 온 시도 */
  otherIp?: string;
}
export interface PitchWatchVisit {
  seconds: number;
  /** 가장 멀리 본 쪽(1부터) / 전체 쪽 수(모르면 null) */
  far: number | null; total: number | null;
  slides: number[] | null;
  steps: PitchWatchStep[]; clicks: number;
  /** false = 누른 것을 남기기 전(1224 배포 전)의 방문 */
  detailed: boolean;
  /** 한 일이 상한까지 차서 뒤의 것은 남지 않았다 */
  full: boolean;
  /** 같은 브라우저로 연 횟수(보관 90일 안 · 이번 포함) */
  again: number;
  referrerHost: string | null;
  /** 들어온 링크(주소의 ?p= · 'one' = 윗분용 한 장) */
  src: string | null;
  /** 연 지 2분이 지나도 화면이 보인 시간 0초 · 로그인 흔적 없음(미리보기 로봇 · 링크 검사로 보임) */
  autoSuspect: boolean;
}
export interface PitchWatchRow {
  key: string; at: string;
  type: 'open' | 'blocked' | 'signal' | 'reply'; what: string;
  /** team = Team 제안 페이지 · 그 밖 = 맞춤 제안 주소 앞 8자 */
  page: string; pageName: string;
  company: string; loginId: string;
  /** 사람이 화면을 본 서로 다른 곳 수(사무실 · 슈퍼관리자 흔적 빼고 · 휴대폰 공용 회선은 통신사마다 하나) · 맞춤 제안 주소만 */
  places: number | null;
  ip: string; issuedIp: string; owner: string; device: string;
  office: boolean; restricted: boolean; externalAllow: boolean; offHours: boolean; alerted: boolean; robot: boolean;
  visit: PitchWatchVisit | null;
  /** 만나기 요청(여러 번이면 마지막 것 · 본 기록이 있으면 한 일에도 들어 있다) */
  reply: PitchWatchStep | null;
  /** 연 기록이 없는 방문(감사 기록 실패 · 보관 밖) */
  openMissing: boolean;
}
export interface PitchWatchHistoryRow { at: string; loginId: string; what: string; target: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OLD_LINK_MS = 3 * 60 * 1000;
const CARRIER_SHARED = '통신사 공용';
/** 새로고침으로 막힌 뒤 새 주소로 다시 열리기까지(주인 조회 4초 포함) */
const REOPEN_MS = 15 * 1000;

interface AuditRow { action: string; created_at: Date | string; details: any }
interface VisitRow {
  id: string; page: string; started_at: Date | string; visible_seconds: number; max_slide: number | null; slide_seconds: number[] | null;
  events: VisitEvent[] | null; src: string | null; user_agent: string | null; login_id: string | null; user_type: string | null; referrer_host: string | null; ip: string | null; again: number;
}
const ms = (v: Date | string) => new Date(v).getTime();
const iso = (n: number) => new Date(n).toISOString();
const visitPageOf = (a: AuditRow) => (a.action === PITCH_OPEN_ACTION || a.action === PITCH_REPLY_ACTION ? `pitch-${a.details?.page ?? ''}` : TEAM_PITCH_VISIT_PAGE);
const isOpen = (a: AuditRow) => a.action === PITCH_OPEN_ACTION || a.action === TEAM_PITCH_OPEN_ACTION;

/**
 * 연 기록 ↔ 방문 — 늘 같은 페이지끼리만(방문의 번호 · 페이지는 공개 입력이라 번호만 같다고 믿지 않는다)
 * 번호가 있으면 번호로만 · 번호가 없는 옛 열람만 같은 IP · 앞뒤 3분에서 가장 가까운 것(방문 하나는 한 번만)
 */
export function linkPitchVisits(opens: AuditRow[], visits: VisitRow[]): Map<AuditRow, VisitRow> {
  const out = new Map<AuditRow, VisitRow>();
  const left = new Map(visits.map((v) => [v.id, v]));
  const take = (a: AuditRow, v: VisitRow) => { out.set(a, v); left.delete(v.id); };
  const samePage = (a: AuditRow, v: VisitRow) => v.page === visitPageOf(a);
  for (const a of opens) { const v = a.details?.visit && left.get(String(a.details.visit)); if (v && samePage(a, v)) take(a, v); }
  const pairs = opens.filter((a) => !a.details?.visit).flatMap((a) => [...left.values()]
    .filter((v) => samePage(a, v) && normalizeIp(v.ip) === normalizeIp(a.details?.ip))
    .map((v) => ({ a, v, gap: Math.abs(ms(v.started_at) - ms(a.created_at)) })).filter((p) => p.gap <= OLD_LINK_MS));
  for (const p of pairs.sort((x, y) => x.gap - y.gap)) if (!out.has(p.a) && left.has(p.v.id)) take(p.a, p.v);
  return out;
}

const clickLabel = (l: string) => (l === '#video' ? '영상' : l || '이름 없는 단추');

/** 한 일 한 줄 → 화면 글(종류마다 한 자리) */
function eventView(e: VisitEvent): Pick<PitchWatchStep, 'kind' | 'label' | 'seconds'> {
  switch (e.k) {
    case 's': return { kind: 'see', label: e.l, seconds: e.d ?? 0 };
    case 'c': return { kind: 'click', label: clickLabel(e.l) };
    case 'd': return { kind: 'click', label: `화면 안 · ${clickLabel(e.l)}` };
    case 'f': return { kind: 'view', label: `${e.l || '예시 화면'} ${e.d ?? 0}%까지 봄` };
    case 'v': return { kind: 'view', label: `영상${e.l ? ` · ${e.l}` : ''} ${e.d ?? 0}초 봄` };
    default: return { kind: 'try', label: TEAM_PITCH_SIGNAL_LABEL[e.l as TeamPitchSignalKind] ?? e.l };
  }
}
function replyStep(a: AuditRow): PitchWatchStep {
  const r = describePitchReply(a.details ?? {});
  return { at: iso(ms(a.created_at)), kind: 'reply', slide: null, label: [r.fix && `고칠 곳 ${r.fix}`, r.when].filter(Boolean).join(' · ') || '고른 것 없음' };
}
/** 상한 100 이던 때(1230 배포 전)에 가득 찬 방문 — ponytail: 새 방문이 꼭 100개에서 끝나도 「앞의 100개까지만」이 붙는다. 방문 보관이 90일이라 2027-04 에 지운다. */
const OLD_EVENTS_MAX = 100;

function visitView(v: VisitRow, signals: AuditRow[], replies: PitchWatchStep[], ip: string, metaTotal: number | null): PitchWatchVisit {
  const start = ms(v.started_at);
  const events = Array.isArray(v.events) ? v.events : [];
  const steps: PitchWatchStep[] = [
    ...events.map((e): PitchWatchStep => ({ at: iso(start + e.a * 1000), slide: e.i + 1, ...eventView(e) })),
    ...replies,
    ...signals.map((s): PitchWatchStep => ({
      at: iso(ms(s.created_at)), kind: 'try', slide: null, label: TEAM_PITCH_SIGNAL_LABEL[s.details?.kind as TeamPitchSignalKind] ?? String(s.details?.kind ?? ''),
      ...(normalizeIp(s.details?.ip) !== ip ? { otherIp: normalizeIp(s.details?.ip) } : {}),
    })),
  ].sort((a, b) => a.at.localeCompare(b.at) || Number(b.kind === 'see') - Number(a.kind === 'see'));
  const slides = Array.isArray(v.slide_seconds) ? v.slide_seconds.map(Number) : null;
  const seconds = Number(v.visible_seconds || 0);
  return {
    seconds, slides, steps, clicks: events.filter((e) => e.k === 'c' || e.k === 'd').length,
    far: v.max_slide === null || v.max_slide === undefined ? null : Number(v.max_slide) + 1,
    total: v.events ? slides?.length ?? metaTotal : metaTotal,   // 새 기록 = 페이지가 센 쪽 수 그대로(손으로 만든 페이지도 맞다)
    detailed: Array.isArray(v.events), full: events.length >= PITCH_EVENTS_MAX || events.length === OLD_EVENTS_MAX,
    again: Number(v.again || 1), referrerHost: v.referrer_host ?? null, src: v.src ?? null,
    autoSuspect: seconds === 0 && !v.login_id && Date.now() - start > 2 * 60 * 1000,
  };
}

interface PlaceRow { page: string; ip: string; owner: string | null }
/** 그 주소들을 화면으로 실제 본 IP(미리보기 로봇 · 링크 검사 0) + 열 때 적어 둔 회선 주인 · 기간과 무관하게 그 주소 전체 */
async function readPlaces(pages: string[]): Promise<PlaceRow[]> {
  if (!pages.length) return [];
  const r = await query(
    `SELECT p.page, p.ip, o.owner
       FROM (SELECT DISTINCT page, host(ip_address) AS ip FROM public_page_visits
              WHERE page = ANY($1::text[]) AND ip_address IS NOT NULL AND visible_seconds > 0 AND user_type IS DISTINCT FROM 'super_admin') p
       LEFT JOIN LATERAL (
         SELECT al.details->>'owner' AS owner FROM audit_logs al
          WHERE al.action = '${PITCH_OPEN_ACTION}' AND 'pitch-' || (al.details->>'page') = p.page AND al.details->>'ip' = p.ip
          ORDER BY al.created_at DESC LIMIT 1) o ON true`,
    [pages.map((p) => `pitch-${p}`)],
  );
  return r.rows.map((x: any) => ({ page: String(x.page).slice('pitch-'.length), ip: normalizeIp(x.ip), owner: x.owner ?? null }));
}
/** 서로 다른 곳 수 — 사무실 빼고 · 휴대폰 공용 회선은 통신사마다 하나 · owners = 표에 그리는 회선 주인과 같은 값 */
function countPlaces(rows: PlaceRow[], owners: ReadonlyMap<string, string>): Map<string, number> {
  const sets = new Map<string, Set<string>>();
  for (const x of rows) {
    if (isOfficeIp(x.ip)) continue;
    const owner = owners.get(x.ip) ?? '';
    sets.set(x.page, (sets.get(x.page) ?? new Set()).add(owner.includes(CARRIER_SHARED) ? owner : x.ip));
  }
  return new Map([...sets].map(([page, s]) => [page, s.size]));
}

/** 열람 · 막힘 · 시도(최근부터 · 고른 기간 · 상한) — page = 맞춤 제안 주소 하나만(앞 8자) */
export async function loadPitchWatch(days: number, page: string | null = null): Promise<{ rows: PitchWatchRow[]; truncated: boolean }> {
  const audits: AuditRow[] = (await query(
    `SELECT action, created_at, details FROM audit_logs
      WHERE action = ANY($1::text[]) AND created_at >= ${VISIT_PERIOD_START_SQL} AND ($4::text IS NULL OR details->>'page' = $4)
      ORDER BY created_at DESC LIMIT $3`,
    [page ? [PITCH_OPEN_ACTION, PITCH_REPLY_ACTION] : [PITCH_OPEN_ACTION, PITCH_REPLY_ACTION, TEAM_PITCH_OPEN_ACTION, TEAM_PITCH_BLOCKED_ACTION, TEAM_PITCH_SIGNAL_ACTION], days, PUBLIC_VISIT_READ_LIMIT + 1, page],
  )).rows;
  const truncated = audits.length > PUBLIC_VISIT_READ_LIMIT;
  if (truncated) audits.length = PUBLIC_VISIT_READ_LIMIT;
  const opens = audits.filter(isOpen);
  // 번호로 가져오는 것 = 이 기간에 연 것만(어제 연 페이지에서 오늘 온 시도가 어제 열람을 오늘 줄로 끌어오지 않게)
  const ids = opens.map((a) => String(a.details?.visit ?? '')).filter((v) => UUID_RE.test(v));
  const visits: VisitRow[] = (await query(
    `SELECT v.id, v.page, v.started_at, v.visible_seconds, v.max_slide, v.slide_seconds, v.events, v.src, v.user_agent, v.login_id, v.user_type, v.referrer_host,
            host(v.ip_address) AS ip, (SELECT COUNT(*)::int FROM public_page_visits b WHERE b.page = v.page AND b.browser_key = v.browser_key) AS again
       FROM public_page_visits v
      WHERE (v.id = ANY($1::uuid[]) OR v.started_at >= ${VISIT_PERIOD_START_SQL})
        AND CASE WHEN $4::text IS NULL THEN v.page = '${TEAM_PITCH_VISIT_PAGE}' OR v.page LIKE 'pitch-%' ELSE v.page = $4 END
      ORDER BY v.started_at DESC LIMIT $3`,
    [ids, days, PUBLIC_VISIT_READ_LIMIT * 2, page ? `pitch-${page}` : null],
  )).rows;

  const linked = linkPitchVisits(opens, visits);
  const signalsOf = (id: unknown) => (id ? audits.filter((a) => a.action === TEAM_PITCH_SIGNAL_ACTION && a.details?.visit === id) : []);
  const used = new Set([...linked.values()].map((v) => v.id));
  // 연 기록이 없는 방문 — 상한에서 잘렸으면 잘린 시각보다 앞의 것은 「없음」이 아니라 「안 불러옴」이라 뺀다
  const from = truncated ? ms(audits[audits.length - 1].created_at) : 0;
  const lone = visits.filter((v) => !used.has(v.id) && ms(v.started_at) >= from);
  // 만나기 요청 = 같은 주소의 같은 방문 번호에만 잇는다(번호는 공개 입력) · 이을 줄이 없으면(어제 열어 둔 화면에서 오늘 누름) 따로 한 줄 — 숨기지 않는다
  const replyKey = (visitPage: string, id: unknown) => `${visitPage}|${String(id ?? '')}`;
  const replies = audits.filter((a) => a.action === PITCH_REPLY_ACTION);
  const repliesOf = (visitPage: string, id: unknown) => replies.filter((a) => replyKey(visitPageOf(a), a.details?.visit) === replyKey(visitPage, id));
  const joined = new Set([...opens.map((a) => replyKey(visitPageOf(a), a.details?.visit)), ...lone.map((v) => replyKey(v.page, v.id))]);

  const issued = new Map((await listPitchPages()).map((p) => [p.token.slice(0, 8), p.meta]));
  const keyOf = (visitPage: string) => (visitPage === TEAM_PITCH_VISIT_PAGE ? 'team' : visitPage.slice('pitch-'.length));
  const seenAt = await readPlaces([...new Set([...opens.map(visitPageOf), ...lone.map((v) => v.page)].map(keyOf))].filter((k) => k !== 'team'));

  const known = new Map<string, string>();
  for (const x of [...audits.map((a) => ({ ip: normalizeIp(a.details?.ip), owner: a.details?.owner })), ...seenAt]) if (x.ip && x.owner && !known.has(x.ip)) known.set(x.ip, String(x.owner));
  const owners = await fillIpOwners(known, [...known.keys(), ...lone.map((v) => normalizeIp(v.ip)), ...replies.map((a) => normalizeIp(a.details?.ip)), ...seenAt.map((x) => x.ip)]);
  const places = countPlaces(seenAt, owners);

  const row = (x: { at: number; visitPage: string; ip: string; d: any; visit: VisitRow | null; signals: AuditRow[]; replies: AuditRow[] } & Pick<PitchWatchRow, 'key' | 'type' | 'what' | 'openMissing'>): PitchWatchRow => {
    const key = keyOf(x.visitPage), meta = issued.get(key), team = key === 'team';
    const device = String(x.d.device ?? '') || describeDevice(x.visit?.user_agent);
    const loginId = String(x.d.loginId ?? x.visit?.login_id ?? '');
    const replySteps = x.replies.map(replyStep);   // audits 와 같은 차례(최근부터)
    return {
      key: x.key, at: iso(x.at), type: x.type, what: x.what, openMissing: x.openMissing,
      page: key, pageName: team ? 'Team 제안 페이지' : meta ? `${meta.company} 맞춤 제안` : `맞춤 제안 ${key}`,
      company: String(x.d.company ?? ''), loginId, places: team ? null : places.get(key) ?? 0,
      ip: x.ip, issuedIp: String(x.d.issuedIp ?? ''), owner: owners.get(x.ip) ?? String(x.d.owner ?? ''), device,
      office: isOfficeIp(x.ip), restricted: team && isTeamPitchRestricted(loginId), externalAllow: x.d.externalAllow === true,
      offHours: isOffHours(new Date(x.at)), alerted: x.d.alerted === true || x.signals.some((s) => s.details?.alerted === true), robot: device.startsWith('로봇'),
      reply: replySteps[0] ?? null,
      visit: x.visit ? visitView(x.visit, x.signals, replySteps, x.ip, team ? TEAM_PITCH_SECTION_COUNT : meta ? pitchSlideCountOf(meta) : null) : null,
    };
  };

  // 새로고침 · 닫은 창 다시 열기로 막혔다가 곧바로 새 주소로 열린 것 = 열람 줄 하나로(막힘 줄은 뺀다 · 감사 기록에는 그대로 남음)
  // 열람 하나 = 바로 앞 막힘 하나만(다시 못 연 막힘은 남긴다 · audits 는 최근부터라 find = 가장 가까운 앞의 것)
  const reopened = new Set<AuditRow>();
  const again = audits.filter((a) => a.action === TEAM_PITCH_BLOCKED_ACTION && isTeamPitchReopen(a.details?.kind));
  for (const o of opens.filter((x) => x.action === TEAM_PITCH_OPEN_ACTION).reverse()) {
    const b = again.find((a) => {
      const gap = ms(o.created_at) - ms(a.created_at);
      return gap >= 0 && gap <= REOPEN_MS && !reopened.has(a) && o.details?.loginId === a.details?.loginId && normalizeIp(o.details?.ip) === normalizeIp(a.details?.ip);
    });
    if (b) reopened.add(b);
  }

  const rows: PitchWatchRow[] = [];
  audits.forEach((a, i) => {
    const d = a.details || {};
    if (reopened.has(a)) return;
    // 시도는 본 기록이 이어진 열람 줄의 한 일에 들어간다 · 그런 줄이 없으면(방문 등록 실패 · 기간 밖에 연 페이지) 따로 한 줄
    if (a.action === TEAM_PITCH_SIGNAL_ACTION && used.has(d.visit)) return;
    if (a.action === PITCH_REPLY_ACTION) {
      if (!joined.has(replyKey(visitPageOf(a), d.visit))) {
        rows.push(row({ key: `a${i}`, at: ms(a.created_at), type: 'reply', what: '만나기 요청', openMissing: false, visitPage: visitPageOf(a), ip: normalizeIp(d.ip), d, visit: null, signals: [], replies: [a] }));
      }
      return;
    }
    const visit = linked.get(a) ?? null;
    const type = isOpen(a) ? 'open' : a.action === TEAM_PITCH_BLOCKED_ACTION ? 'blocked' : 'signal';
    rows.push(row({
      key: `a${i}`, at: visit ? ms(visit.started_at) : ms(a.created_at), type, what: teamPitchWhat(type, String(d.kind ?? '')), openMissing: false,
      visitPage: visitPageOf(a), ip: normalizeIp(d.ip), d, visit, signals: visit ? signalsOf(d.visit) : [],
      replies: isOpen(a) && d.visit ? repliesOf(visitPageOf(a), d.visit) : [],
    }));
  });
  for (const v of lone) {
    rows.push(row({ key: v.id, at: ms(v.started_at), type: 'open', what: teamPitchWhat('open', ''), openMissing: true, visitPage: v.page, ip: normalizeIp(v.ip), d: {}, visit: v, signals: [], replies: repliesOf(v.page, v.id) }));
  }
  rows.sort((a, b) => b.at.localeCompare(a.at));
  return { rows, truncated };
}

/** 제안 메뉴 켜고 끔 · 외부 IP 허용 · 맞춤 제안 주소 만들기 · 닫기 · 다시 열기(누가 · 언제 · 최근 30건) */
export async function loadPitchWatchHistory(days: number): Promise<PitchWatchHistoryRow[]> {
  const r = await query(
    `SELECT al.action, al.created_at, al.details, sa.login_id, c.company_name
       FROM audit_logs al
       LEFT JOIN super_admins sa ON sa.id = al.user_id
       LEFT JOIN companies c ON c.id = al.target_id
      WHERE al.action = ANY($1::text[]) AND al.created_at >= ${VISIT_PERIOD_START_SQL}
      ORDER BY al.created_at DESC LIMIT 30`,
    [[TEAM_PITCH_SETTING_ACTION, 'pitch_issue', 'pitch_close', 'pitch_reopen'], days],
  );
  const issued = new Map((await listPitchPages()).map((p) => [p.token.slice(0, 8), p.meta.company]));
  const PITCH_WHAT: Record<string, string> = { pitch_issue: '맞춤 제안 주소 만듦', pitch_close: '맞춤 제안 주소 닫음', pitch_reopen: '맞춤 제안 주소 다시 엶' };
  return r.rows.map((x: any): PitchWatchHistoryRow => {
    const d = x.details || {};
    const external = d.kind === 'external';
    return {
      at: new Date(x.created_at).toISOString(), loginId: String(x.login_id ?? ''),
      what: PITCH_WHAT[x.action] ?? (external ? `외부 IP 허용 ${d.allow ? '켬' : '끔'}` : `제안 메뉴 ${d.enabled ? '켬' : '끔'}`),
      target: x.action === TEAM_PITCH_SETTING_ACTION ? (external ? '' : String(x.company_name ?? '')) : String(d.company ?? issued.get(String(d.page)) ?? d.page ?? ''),
    };
  });
}
