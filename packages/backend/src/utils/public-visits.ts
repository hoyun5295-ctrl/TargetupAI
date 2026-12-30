/**
 * public-visits.ts — 공개 페이지 방문 기록 컨트롤타워(★ 2026-11-19 C145 · 설계서 docs/2026-11-19-c145-public-session-visits-design.md §3)
 *
 * 누가(신청 닉네임 · 로그인 흔적 · 그 밖 IP 와 기기) · 어떤 IP 가 · 얼마나(화면이 실제로 보이던 시간) 머물렀는지.
 * 등록된 페이지(PUBLIC_VISIT_PAGES)만 받는다 — 다른 공개 페이지는 여기 한 줄 + 그 화면에 usePublicVisit 한 줄(계약 K7).
 *
 * ⛔ 방문 행의 정체 = (id, browser_key, page) 셋 — 모든 쓰기는 셋이 다 맞는 행만 바꾼다(설계 2R 지적 3).
 * ⛔ 머문 시간은 서버가 본 흐른 시간을 넘지 못한다(신호를 몰아 보내도 · 설계 1R 지적 5).
 * ⛔ 방문 등록(start)과 신청 잇기는 도착 순서와 무관하게 한 행에 모인다(설계 1R 지적 6).
 * 보관 = 90일(처리방침 자동수집항목 IP · 접속 기록 3개월).
 */
import { query } from '../config/database';
import { recordAuditLog } from './audit-log';
import { parseQueryInt } from './normalize';
import { PITCH_EVENT_LABEL_MAX, PITCH_EVENTS_MAX, PITCH_TRY_KINDS } from './pitch-recorder';

export const PUBLIC_VISIT_PAGES = ['jbn'] as const;
/**
 * ★1203 맞춤 제안 주소(설계서 docs/2026-12-03-pitch-template-design.md §10) = 주소마다 한 페이지 `pitch-<주소 앞 8자>`.
 * 신호는 서버가 페이지를 내줄 때 끼우는 스크립트(utils/pitch-recorder.ts)가 보낸다 · 「본 쪽」(max_slide) · 쪽별 초 · 한 일은 이 페이지들과 Team 제안 페이지만 쓴다.
 */
export const PITCH_VISIT_PAGE_RE = /^pitch-[a-f0-9]{8}$/;
export const pitchVisitPage = (page8: string): PublicVisitPage => `pitch-${page8}` as PublicVisitPage;
/**
 * ★1216 Team 한줄로 제안 페이지(utils/team-pitch.ts) = 페이지 하나 · 신호 스크립트 = 맞춤 제안 주소와 같은 것(React 화면이 아니라 K7 등록 목록 밖)
 * 「본 쪽」(max_slide) = 가장 멀리 내려 본 칸(0부터) — 제안 주소와 같은 칸을 쓴다.
 */
export const TEAM_PITCH_VISIT_PAGE = 'team-pitch' as const;
export type PublicVisitPage = typeof PUBLIC_VISIT_PAGES[number] | `pitch-${string}` | typeof TEAM_PITCH_VISIT_PAGE;
/** 쪽 번호 상한(0부터 · 제안 페이지 14쪽 · 남는 몫은 틀이 늘 때) */
export const PUBLIC_VISIT_MAX_SLIDES = 64;

/** IP당 호출 상한(10분) — 남용 막기만(머문 시간 부풀리기는 서버 시간 상한이 막는다) · 같은 IP 동시 방문 100명 · 30초 신호 기준 */
export const PUBLIC_VISIT_RATE = {
  start: { windowMs: 10 * 60 * 1000, max: 300 },
  beat: { windowMs: 10 * 60 * 1000, max: 3000 },
} as const;

export const PUBLIC_VISIT_KEEP_DAYS = 90;
/** 한 방문의 머문 시간 상한(초) = 6시간 · 표 CHECK 와 같다 */
export const PUBLIC_VISIT_MAX_SECONDS = 21600;
/** 한 번의 신호가 더할 수 있는 최대(초) */
export const PUBLIC_VISIT_BEAT_MAX_SECONDS = 60;
/** 서버가 본 흐른 시간에 더해 주는 여유(초) — 신호가 늦게 닿은 몫 */
export const PUBLIC_VISIT_SLACK_SECONDS = 5;
/** 관리자 화면 한 번에 그리는 줄 상한 */
export const PUBLIC_VISIT_READ_LIMIT = 500;
export const PUBLIC_VISIT_DAY_CHOICES = [1, 7, 30, 90] as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);
const isPage = (v: unknown): v is PublicVisitPage =>
  (PUBLIC_VISIT_PAGES as readonly unknown[]).includes(v) || v === TEAM_PITCH_VISIT_PAGE || (typeof v === 'string' && PITCH_VISIT_PAGE_RE.test(v));
/** 「본 쪽」을 쓰는 페이지 = 맞춤 제안 주소 + Team 제안 페이지 */
const isPitchPage = (page: PublicVisitPage): boolean => page === TEAM_PITCH_VISIT_PAGE || PITCH_VISIT_PAGE_RE.test(page);

/** 주소의 ?src= = 영숫자 · - _ 만(그 밖이면 버림) */
const cleanSrc = (v: unknown): string | null => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(v) ? v : null);
/** 들어온 곳 = 호스트만(경로 · 검색어 버림) */
const cleanHost = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const h = v.trim().toLowerCase();
  return /^[a-z0-9.-]{1,200}$/.test(h) && h.includes('.') ? h : null;
};

export interface VisitStartInput { id: string; page: PublicVisitPage; browserKey: string; src: string | null; referrerHost: string | null }
/**
 * ★1224 C209 한 방문에서 한 일(제안 페이지만 · 만드는 쪽 = utils/pitch-recorder.ts) — a 연 뒤 초 · k s 본 쪽 / c 누름 / t 시도 · i 쪽(0부터) · l 글자 · d 머문 초(s 만)
 * ★1230 C223 k f 틀을 본 %(d) / d 틀 안에서 누름 / v 영상이 돌아간 초(d)
 */
export interface VisitEvent { a: number; k: 's' | 'c' | 't' | 'f' | 'd' | 'v'; i: number; l: string; d?: number }
/** 값(d)을 함께 받는 종류와 그 상한 */
const EVENT_VALUE_MAX = { s: PUBLIC_VISIT_MAX_SECONDS, f: 100, v: PUBLIC_VISIT_MAX_SECONDS } as const;
/**
 * maxSlide = 가장 멀리 간 쪽(0부터) · slides = 쪽마다 머문 초(0쪽부터 · 그 방문의 지금까지 합) · events = 한 일(지금까지 전부)
 *   셋 다 제안 페이지만 · 그 밖 페이지 = null(값을 보내도 버린다)
 */
export interface VisitBeatInput { id: string; page: PublicVisitPage; browserKey: string; seconds: number; maxSlide?: number | null; slides?: number[] | null; events?: VisitEvent[] | null }

export function parseVisitStart(body: any): VisitStartInput | null {
  if (!isUuid(body?.id) || !isUuid(body?.browserKey) || !isPage(body?.page)) return null;
  return { id: body.id.toLowerCase(), page: body.page, browserKey: body.browserKey.toLowerCase(), src: cleanSrc(body.src), referrerHost: cleanHost(body.referrerHost) };
}

export function parseVisitBeat(body: any): VisitBeatInput | null {
  if (!isUuid(body?.id) || !isUuid(body?.browserKey) || !isPage(body?.page)) return null;
  const n = Number(body?.seconds);
  if (!Number.isFinite(n)) return null;
  const seconds = Math.max(0, Math.min(PUBLIC_VISIT_BEAT_MAX_SECONDS, Math.floor(n)));
  const m = body?.maxSlide;
  const maxSlide = isPitchPage(body.page) && Number.isInteger(m) && m >= 0 && m < PUBLIC_VISIT_MAX_SLIDES ? (m as number) : null;
  const sl = body?.slides;
  const slides = maxSlide !== null && Array.isArray(sl) && sl.length > 0 && sl.length <= PUBLIC_VISIT_MAX_SLIDES
    && sl.every((x: unknown) => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= PUBLIC_VISIT_MAX_SECONDS) ? (sl as number[]) : null;
  const events = slides ? parseVisitEvents(body?.events, PITCH_VISIT_PAGE_RE.test(body.page)) : null;
  return { id: body.id.toLowerCase(), page: body.page, browserKey: body.browserKey.toLowerCase(), seconds, maxSlide, slides, events };
}

const intIn = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
/** 글자 = 제어 문자 · 짝 없는 반쪽 글자를 걷는다(jsonb 가 받지 않는 값) · 상한 글자 */
const cleanLabel = (v: unknown): string | null =>
  (typeof v === 'string' ? [...Buffer.from(v.slice(0, 400), 'utf8').toString('utf8').replace(/[\u0000-\u001f\u007f]/g, ' ')].slice(0, PITCH_EVENT_LABEL_MAX).join('') : null);

/**
 * 한 일 목록 — 하나라도 꼴이 틀리면 통째로 버린다(머문 시간 · 쪽별 초는 그대로 받는다)
 * 시도(t) = 맞춤 제안 주소만(tries) · Team 제안 페이지의 시도는 서명된 신호(audit_logs team_pitch_signal)만 사실이라 여기로 오면 받지 않는다
 */
function parseVisitEvents(v: unknown, tries: boolean): VisitEvent[] | null {
  if (!Array.isArray(v) || v.length > PITCH_EVENTS_MAX) return null;
  const out: VisitEvent[] = [];
  for (const x of v) {
    const l = cleanLabel(x?.l);
    if (l === null || !intIn(x.a, 86400) || !intIn(x.i, PUBLIC_VISIT_MAX_SLIDES - 1)) return null;
    if ((x.k === 's' || x.k === 'f' || x.k === 'v') && intIn(x.d, EVENT_VALUE_MAX[x.k as 's' | 'f' | 'v'])) out.push({ a: x.a, k: x.k, i: x.i, l, d: x.d });
    else if (x.k === 'c' || x.k === 'd') out.push({ a: x.a, k: x.k, i: x.i, l });
    else if (x.k === 't' && tries && (PITCH_TRY_KINDS as readonly string[]).includes(l)) out.push({ a: x.a, k: 't', i: x.i, l });
    else return null;
  }
  return out;
}

const clipUa = (ua: unknown): string | null => (typeof ua === 'string' && ua ? ua.slice(0, 400) : null);

/** 방문 등록 — 비어 있는 칸만 채운다(신청 잇기가 먼저 만든 행 포함) · 셋이 다른 행은 그대로 */
export async function recordVisitStart(
  v: VisitStartInput,
  ctx: { ip: string | null; userAgent: unknown; loginId: string | null; userType: string | null },
): Promise<void> {
  await query(
    `INSERT INTO public_page_visits AS t (id, page, browser_key, ip_address, user_agent, referrer_host, src, login_id, user_type)
     VALUES ($1, $2, $3, $4::inet, $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO UPDATE SET
       ip_address = COALESCE(t.ip_address, EXCLUDED.ip_address),
       user_agent = COALESCE(t.user_agent, EXCLUDED.user_agent),
       referrer_host = COALESCE(t.referrer_host, EXCLUDED.referrer_host),
       src = COALESCE(t.src, EXCLUDED.src),
       login_id = COALESCE(t.login_id, EXCLUDED.login_id),
       user_type = COALESCE(t.user_type, EXCLUDED.user_type)
     WHERE t.browser_key = EXCLUDED.browser_key AND t.page = EXCLUDED.page`,
    [v.id, v.page, v.browserKey, ipOrNull(ctx.ip), clipUa(ctx.userAgent), v.referrerHost, v.src,
      ctx.loginId ? String(ctx.loginId).slice(0, 100) : null, ctx.userType ? String(ctx.userType).slice(0, 20) : null],
  );
}

/**
 * 머문 시간 신호 — 더하는 양 ≤ 지난 신호 뒤 흐른 시간 + 여유 · 합 ≤ 연 뒤 흐른 시간 + 여유 · 6시간.
 * 하루 지난 방문은 받지 않는다 · 셋이 다른 행은 그대로.
 */
export async function recordVisitBeat(v: VisitBeatInput): Promise<void> {
  // 본 쪽(max_slide) 은 제안 페이지 신호에만 SET 에 들어간다 — JBN 신호의 SQL 은 옛 글자 그대로(칸 추가 DDL 과 배포 순서가 어긋나도 JBN 기록은 그대로)
  // 숫자일 때만(없음 · null = 옛 SQL · 직접 부르는 쪽이 maxSlide 를 빼도 JBN SQL 그대로)
  const hasSlide = typeof v.maxSlide === 'number';
  const slide = hasSlide ? `,
            max_slide = GREATEST(COALESCE(max_slide, 0), $7::int)` : '';
  // ★1223 C205 쪽별 = 페이지가 보내는 합을 그대로 둔다 — 합이 줄지 않을 때만(늦게 닿은 옛 신호가 덮지 않게) · 연 뒤 흐른 시간 + 여유를 넘으면 버린다
  const slides = hasSlide && v.slides?.length ? v.slides : null;
  const newer = `$9::int >= COALESCE((SELECT SUM(x) FROM unnest(slide_seconds) x), 0)
                                  AND $9::int <= FLOOR(GREATEST(0, EXTRACT(EPOCH FROM (now() - started_at)))) + $5::int`;
  const perSlide = slides ? `,
            slide_seconds = CASE WHEN ${newer}
                                 THEN $8::int[] ELSE slide_seconds END` : '';
  // ★1224 C209 한 일 = 쪽별 초와 같은 판정(늦게 닿은 옛 신호 · 흐른 시간을 넘는 값은 버림) + 개수가 줄지 않을 때만
  const events = slides && v.events ? v.events : null;
  const what = events ? `,
            events = CASE WHEN ${newer}
                                  AND $11::int >= COALESCE(jsonb_array_length(events), 0)
                                 THEN $10::jsonb ELSE events END` : '';
  await query(
    `UPDATE public_page_visits
        SET visible_seconds = LEAST(
              visible_seconds + LEAST($4::int, FLOOR(GREATEST(0, EXTRACT(EPOCH FROM (now() - last_seen_at)))) + $5::int),
              FLOOR(GREATEST(0, EXTRACT(EPOCH FROM (now() - started_at)))) + $5::int,
              $6::int
            )::int,
            last_seen_at = now()${slide}${perSlide}${what}
      WHERE id = $1 AND page = $2 AND browser_key = $3 AND started_at > now() - interval '1 day'`,
    [v.id, v.page, v.browserKey, v.seconds, PUBLIC_VISIT_SLACK_SECONDS, PUBLIC_VISIT_MAX_SECONDS, ...(hasSlide ? [v.maxSlide] : []),
      ...(slides ? [slides, slides.reduce((a, b) => a + b, 0)] : []), ...(events ? [JSON.stringify(events), events.length] : [])],
  );
}

/**
 * 신청 잇기 — 신청을 받은 뒤 그 방문 행에 신청 id 를 적는다(행이 없으면 만든다 = start 보다 먼저 와도 한 행에 모인다).
 * 이미 이어진 신청은 바꾸지 않는다 · 셋이 다른 행은 그대로 · 값이 틀리면 아무것도 안 한다.
 */
export async function linkVisitApplication(input: {
  visitId: unknown; browserKey: unknown; applicationId: string; page: PublicVisitPage; ip: string | null; userAgent: unknown;
}): Promise<void> {
  if (!isUuid(input.visitId) || !isUuid(input.browserKey) || !isUuid(input.applicationId)) return;
  await query(
    `INSERT INTO public_page_visits AS t (id, page, browser_key, application_id, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5::inet, $6)
     ON CONFLICT (id) DO UPDATE SET
       application_id = COALESCE(t.application_id, EXCLUDED.application_id),
       ip_address = COALESCE(t.ip_address, EXCLUDED.ip_address),
       user_agent = COALESCE(t.user_agent, EXCLUDED.user_agent)
     WHERE t.browser_key = EXCLUDED.browser_key AND t.page = EXCLUDED.page`,
    [input.visitId.toLowerCase(), input.page, input.browserKey.toLowerCase(), input.applicationId.toLowerCase(),
      ipOrNull(input.ip), clipUa(input.userAgent)],
  );
}

function ipOrNull(ip: string | null): string | null {
  if (!ip) return null;
  const v = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  return /^[0-9a-fA-F:.]{3,45}$/.test(v) ? v : null;
}

// ─────────────────────────────────────────────
// 기기 · 앱 판별(관리자 화면 · 순수)
// ─────────────────────────────────────────────

export interface VisitorAgent { device: '휴대폰' | '태블릿' | 'PC' | '알 수 없음'; app: string }

export function describeVisitorAgent(ua: unknown): VisitorAgent {
  const s = typeof ua === 'string' ? ua : '';
  const app = /KAKAOTALK/i.test(s) ? '카카오톡'
    : /NAVER\(inapp|NAVER\//.test(s) ? '네이버 앱'
      : /Instagram/i.test(s) ? '인스타그램'
        : /FBAN|FBAV|FB_IAB/.test(s) ? '페이스북'
          : /\bBAND\//.test(s) ? '밴드'
            : /\bLine\//.test(s) ? '라인'
              : s ? '브라우저' : '알 수 없음';
  const device = /iPad|Tablet/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s)) ? '태블릿'
    : /iPhone|iPod|Android|Mobile/i.test(s) ? '휴대폰'
      : /Windows|Macintosh|X11|CrOS|Linux/i.test(s) ? 'PC'
        : '알 수 없음';
  return { device, app };
}

// ─────────────────────────────────────────────
// 관리자 읽기
// ─────────────────────────────────────────────

export type VisitWho =
  | { kind: 'application'; applicationId: string; nickname: string | null; companyName: string | null }
  | { kind: 'login'; loginId: string; userType: string | null }
  | { kind: 'unknown' };

export interface PublicVisitRow {
  id: string; startedAt: string; seconds: number; ip: string | null; device: VisitorAgent['device']; app: string;
  who: VisitWho; browserVisits: number; referrerHost: string | null; src: string | null;
}
export interface PublicVisitOverview {
  days: number;
  summary: { visits: number; browsers: number; avgSeconds: number; appliedBrowsers: number };
  rows: PublicVisitRow[];
  truncated: boolean;
}

/** 기간 시작 = 한국 시간 오늘 0시에서 (days - 1)일 앞($2 = days) */
export const VISIT_PERIOD_START_SQL = `((date_trunc('day', now() AT TIME ZONE 'Asia/Seoul') - make_interval(days => $2 - 1)) AT TIME ZONE 'Asia/Seoul')`;

/** 관리자 화면 기간(주소 ?days=) — 주소 숫자 값은 CT(parseQueryInt · R59)로 읽고 고를 수 있는 값만 */
export function parseVisitDays(v: unknown): number {
  const n = parseQueryInt(v, { fallback: 7, min: 1, max: 90 });
  return (PUBLIC_VISIT_DAY_CHOICES as readonly number[]).includes(n) ? n : 7;
}

/**
 * 방문 목록 · 요약(공개 페이지 = JBN · 제안 페이지의 읽기는 utils/pitch-watch.ts). 누구 = 같은 브라우저의 어느 방문에서든 이어진 신청 → 로그인 흔적 → 알 수 없음.
 * 신청 이름은 페이지 주인이 준다(JBN = utils/jbn.ts loadJbnApplicationNames) — 이 파일은 신청 표를 모른다.
 */
export async function loadPublicVisits(
  page: typeof PUBLIC_VISIT_PAGES[number],
  days: number,
  applicationNames: (ids: string[]) => Promise<Map<string, { nickname: string; companyName: string }>>,
): Promise<PublicVisitOverview> {
  // 기간 = 한국 시간 날짜 기준(오늘 = 오늘 0시부터 · 7일 = 오늘 포함 7일) · 요약과 목록이 같은 시작점(Codex 구현 1R)
  const sum = await query(
    `WITH w AS (
       SELECT browser_key, visible_seconds FROM public_page_visits
        WHERE page = $1 AND started_at >= ${VISIT_PERIOD_START_SQL}
     )
     SELECT COUNT(*)::int AS visits,
            COUNT(DISTINCT browser_key)::int AS browsers,
            COALESCE(ROUND(AVG(visible_seconds)), 0)::int AS avg_seconds,
            (SELECT COUNT(DISTINCT p.browser_key)::int FROM public_page_visits p
              WHERE p.page = $1 AND p.application_id IS NOT NULL AND p.browser_key IN (SELECT browser_key FROM w)) AS applied_browsers
       FROM w`,
    [page, days],
  );
  const rowsRes = await query(
    `WITH w AS (
       SELECT * FROM public_page_visits
        WHERE page = $1 AND started_at >= ${VISIT_PERIOD_START_SQL}
        ORDER BY started_at DESC
        LIMIT $3
     ), b AS (
       SELECT browser_key,
              COUNT(*)::int AS visits,
              (array_agg(application_id::text ORDER BY started_at DESC) FILTER (WHERE application_id IS NOT NULL))[1] AS app_id,
              (array_agg(login_id ORDER BY started_at DESC) FILTER (WHERE login_id IS NOT NULL))[1] AS login_id,
              (array_agg(user_type ORDER BY started_at DESC) FILTER (WHERE login_id IS NOT NULL))[1] AS user_type
         FROM public_page_visits
        WHERE page = $1 AND browser_key IN (SELECT browser_key FROM w)
        GROUP BY browser_key
     )
     SELECT w.id, w.started_at, w.visible_seconds, host(w.ip_address) AS ip, w.user_agent, w.referrer_host, w.src,
            b.visits AS browser_visits, b.app_id, b.login_id, b.user_type
       FROM w JOIN b ON b.browser_key = w.browser_key
      ORDER BY w.started_at DESC`,
    [page, days, PUBLIC_VISIT_READ_LIMIT + 1],
  );
  const all = rowsRes.rows;
  const truncated = all.length > PUBLIC_VISIT_READ_LIMIT;
  const list = truncated ? all.slice(0, PUBLIC_VISIT_READ_LIMIT) : all;
  const appIds = [...new Set(list.map((x: any) => x.app_id).filter(Boolean))] as string[];
  const names = appIds.length ? await applicationNames(appIds) : new Map<string, { nickname: string; companyName: string }>();
  const s = sum.rows[0] || {};
  return {
    days,
    summary: {
      visits: Number(s.visits || 0), browsers: Number(s.browsers || 0),
      avgSeconds: Number(s.avg_seconds || 0), appliedBrowsers: Number(s.applied_browsers || 0),
    },
    rows: list.map((x: any): PublicVisitRow => {
      const agent = describeVisitorAgent(x.user_agent);
      const name = x.app_id ? names.get(x.app_id) : undefined;
      const who: VisitWho = x.app_id
        ? { kind: 'application', applicationId: x.app_id, nickname: name?.nickname ?? null, companyName: name?.companyName ?? null }
        : x.login_id ? { kind: 'login', loginId: x.login_id, userType: x.user_type ?? null } : { kind: 'unknown' };
      return {
        id: x.id, startedAt: new Date(x.started_at).toISOString(), seconds: Number(x.visible_seconds || 0),
        ip: x.ip ?? null, device: agent.device, app: agent.app, who,
        browserVisits: Number(x.browser_visits || 1), referrerHost: x.referrer_host ?? null, src: x.src ?? null,
      };
    }),
    truncated,
  };
}

// ─────────────────────────────────────────────
// 보관 기한
// ─────────────────────────────────────────────

/** 90일 지난 방문을 지운다 · 지운 수가 있으면 개인정보 파기 기록 한 줄 */
export async function purgePublicVisits(): Promise<number> {
  const r = await query(`DELETE FROM public_page_visits WHERE started_at < now() - make_interval(days => $1)`, [PUBLIC_VISIT_KEEP_DAYS]);
  const n = r.rowCount ?? 0;
  if (n > 0) await recordAuditLog({ action: 'privacy_purge', targetType: 'public_page_visits', details: { kind: 'public_page_visits', count: n } });
  return n;
}

const isSchemaMissing = (err: any): boolean => err?.code === '42P01' || err?.code === '42703';

let _retentionTimer: NodeJS.Timeout | null = null;
/** 기동 1분 뒤 + 24시간마다(표가 없으면 = DDL 전 = 조용히 넘김) */
export function startPublicVisitRetentionWorker(): void {
  if (_retentionTimer) return;
  const tick = () => {
    purgePublicVisits().catch((err) => {
      if (!isSchemaMissing(err)) console.error('[public-visits] 보관 기한 정리 실패', err?.message || err);
    });
  };
  setTimeout(tick, 60 * 1000).unref();
  _retentionTimer = setInterval(tick, 24 * 60 * 60 * 1000);
  _retentionTimer.unref();
  console.log('[public-visits] 보관 기한 워커 시작(1분 뒤 + 24시간)');
}
