/**
 * ★ CT: 지정 계정 감시 알림 (★2026-10-07 Harold 「의심은 해야지」 · 설계 승인)
 *
 * 경위: 기능 소개 링크가 바깥에 돌았고, 감시 대상 계정은 로그인 인증번호를 남에게 불러 주면 그 사람이 통째로 들어올 수 있다.
 *   그때 남는 흔적은 「처음 보는 곳의 IP」와 「두 곳 동시 접속」뿐이다 → 그 두 순간에 대표에게 문자를 보낸다.
 *   외근 시연 · 집 테스트는 정상이라 막지 않는다. 대신 IP 주인(통신사 · 회선을 받은 회사)과 그 IP 를 몇 번째 보는지를 실어
 *   한눈에 「늘 쓰는 곳 / 낯선 곳」을 가르게 한다.
 *
 * 대상 = WATCH_LOGIN_IDS(기본 'psy5868') · 사무실 = WATCH_OFFICE_IPS(기본 '180.226.236.94') · 받는 번호 = 대표 번호만(watchAlertPhones).
 * 알림 ① 사무실 밖 IP 로그인(같은 IP 는 하루 1번) ② 두 곳 동시 접속(인계 · 충돌 · 양쪽 IP).
 * 기록 = audit_logs `watch_alert`(새 칸 · 새 표 0). 화면 = 슈퍼관리자 「감시 기록」(WATCH_VIEWER_IDS 기본 ceo).
 * ⛔ 로그인을 절대 막지 않는다 — 모든 실패는 여기서 삼킨다(본인은 감시 대상인지 알 수 없다).
 *
 * ★ 2026-12-02 임시 공개 페이지 열람 감시(Harold 「페이지를 별도로 만들어서 열어줬다가 · 접속감시 · 임시로 올려서」) = 맨 아래 절.
 *   영업 자료를 긴 주소 하나(/api/pitch/<32자>)로 잠깐 연다 · 열릴 때마다 대표 번호로만 문자 + audit_logs `pitch_open`.
 * ★ 2026-12-03 업종 제안 페이지 발급 · 닫기 · 다시 열기 = 맨 아래 절 끝(설계서 docs/2026-12-03-pitch-template-design.md §3-4).
 */
import crypto from 'crypto';
import net from 'net';
import os from 'os';
import path from 'path';
import { promises as fsp } from 'fs';
import { query } from '../config/database';
import { sendSystemAlert, wasSystemAlertSent } from './system-alert';
import { recordAuditLog, recordAuditLogStrict } from './audit-log';
import { isIntroBot } from './intro-leads'; // ★ 1202 로봇 판정 낱말 한 곳(소개 방문 CT)

export const WATCH_ALERT_ACTION = 'watch_alert';
const WHOIS_TIMEOUT_MS = 4000;
const OWNER_CACHE_MS = 24 * 3600 * 1000;

/** 쉼표로 적은 ENV 목록(소문자) — 감시 대상 · 사무실 IP · ★1216 Team 제안 페이지 제한 계정(utils/team-pitch.ts)이 같이 쓴다 */
export const envIdList = (raw: string | undefined, fallback: string) =>
  String(raw ?? fallback).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const list = envIdList;

export function isWatchedLoginId(loginId: string | null | undefined): boolean {
  if (!loginId) return false;
  return list(process.env.WATCH_LOGIN_IDS, 'psy5868').includes(String(loginId).trim().toLowerCase());
}

export function normalizeIp(raw: unknown): string {
  return String(raw || '').replace(/^::ffff:/, '').trim();
}

/**
 * 감시 알림 받는 번호 = 대표 번호 하나뿐(★2026-10-07 Harold 「오직 내 번호로만 · 서팀장까지 나가면 안 된다」).
 * ⛔ SYSTEM_ALERT_PHONES(운영자 공용)로 절대 넘어가지 않는다 — sendSystemAlert 에 phones 를 언제나 명시해서 넘긴다.
 */
export function watchAlertPhones(): string[] {
  return String(process.env.WATCH_ALERT_PHONES ?? '01052958517').split(',').map((s) => s.replace(/\D/g, '')).filter(Boolean);
}

export function isOfficeIp(ip: string): boolean {
  return list(process.env.WATCH_OFFICE_IPS, '180.226.236.94').includes(normalizeIp(ip));
}

/** 업무 시간(평일 09~19시 · KST) 밖이면 true — 공휴일은 모른다(평일로 본다) */
export function isOffHours(at: Date = new Date()): boolean {
  const kst = new Date(at.getTime() + 9 * 3600 * 1000);
  const day = kst.getUTCDay();
  const h = kst.getUTCHours();
  return day === 0 || day === 6 || h < 9 || h >= 19;
}

export function kstText(at: Date = new Date()): string {
  const k = new Date(at.getTime() + 9 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}

/**
 * KISA 조회 응답에서 「누구에게 할당된 IP 인가」만 뽑는다 — 마지막(가장 좁은) 할당 블록의 기관명 · 구분 · 주소.
 * 통신사가 회사에 따로 내준 회선이면 그 회사 이름이 나온다(예: (주)한화63시티 · (주)플랜티넷).
 */
export function parseKisaWhois(text: string): { org: string; kind: string; address: string } | null {
  const blocks: Array<Record<string, string>> = [];
  let cur: Record<string, string> = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^(IPv4주소|기관명|네트워크 구분|주소)\s*:\s*(.*)$/);
    if (!m) continue;
    if (m[1] === 'IPv4주소' && Object.keys(cur).length > 0) { blocks.push(cur); cur = {}; }
    if (!(m[1] in cur)) cur[m[1]] = m[2].trim();
  }
  if (Object.keys(cur).length > 0) blocks.push(cur);
  const last = blocks.filter((b) => b['기관명']).pop();
  if (!last) return null;
  return { org: last['기관명'] || '', kind: last['네트워크 구분'] || '', address: last['주소'] || '' };
}

/**
 * ★ 2026-10-07 통신사 본사 주소는 위치가 아니다(Harold 실측: 거여동 집 회선이 「용산구 한강대로 32」 = LG U+ 본사로 나옴).
 *   통신사가 고객 위치를 따로 신고하지 않은 회선은 본사 주소가 찍힌다 → 「위치 모름」으로 그린다.
 */
const CARRIER_HQ_ADDRESS = ['불정로 90', '정자동 KT본사', '한강대로 32', '을지로 65', '을지로65', '퇴계로 24'];

export function formatIpOwner(p: { org: string; kind: string; address: string }): string {
  const compact = p.address.replace(/\s+/g, ' ');
  const hq = CARRIER_HQ_ADDRESS.some((a) => compact.includes(a));
  if (p.kind === 'INFRA') return `${p.org} · 휴대폰 등 통신사 공용 · 위치 모름`;
  if (hq) return `${p.org} · 통신사 본사 주소만 등록 · 위치 모름`;
  return `${p.org} · 회선 등록 주소 ${p.address}`;
}

/**
 * ★1223 C205 해외 주소 = KISA 가 해외 원장(ARIN · RIPE · APNIC) 글을 영문 그대로 돌려준다 → 기관 이름과 나라만 뽑는다.
 * (옛: 한글 칸만 읽어 아마존 서버 같은 해외 회선이 전부 「주인 조회 실패」)
 */
export function parseOverseasWhois(text: string): { org: string; country: string } | null {
  const pick = (key: string) => (new RegExp(`^${key}:[ \\t]*(\\S.*)$`, 'im').exec(String(text || ''))?.[1] ?? '').trim();
  const org = ['OrgName', 'org-name', 'descr', 'owner', 'netname'].map(pick).find(Boolean);
  return org ? { org: org.slice(0, 80), country: pick('country').slice(0, 2).toUpperCase() } : null;
}

const OWNER_FAIL = '주인 조회 실패';
const ownerCache = new Map<string, { at: number; text: string }>();
const cachedOwner = (key: string): string | null => {
  const hit = ownerCache.get(key);
  return hit && Date.now() - hit.at < OWNER_CACHE_MS ? hit.text : null;
};

/** IP 주인 한 줄(예: 「LG유플러스 · 기업 회선 · 경기도 안양시 만안구 덕천로 37」) — 실패하면 「주인 조회 실패」 */
export async function describeIpOwner(ip: string): Promise<string> {
  const key = normalizeIp(ip);
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(key)) return key ? '주인 조회 안 함(IPv4 아님)' : '알 수 없음';
  const hit = cachedOwner(key);
  if (hit) return hit;
  const text = await new Promise<string>((resolve) => {
    const chunks: Buffer[] = [];
    const sock = net.createConnection({ host: 'whois.kisa.or.kr', port: 43 });
    const done = (v: string) => { sock.destroy(); resolve(v); };
    sock.setTimeout(WHOIS_TIMEOUT_MS, () => done(''));
    sock.on('connect', () => sock.write(`${key}\r\n`));
    sock.on('data', (c) => chunks.push(c));
    sock.on('error', () => done(''));
    sock.on('end', () => {
      const buf = Buffer.concat(chunks);
      let s = '';
      try { s = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch {
        try { s = new TextDecoder('euc-kr').decode(buf); } catch { s = buf.toString('latin1'); }
      }
      done(s);
    });
  });
  const parsed = parseKisaWhois(text);
  const abroad = parsed ? null : parseOverseasWhois(text);
  const out = parsed ? formatIpOwner(parsed) : abroad ? `${abroad.org} · 해외 회선${abroad.country ? `(${abroad.country})` : ''}` : OWNER_FAIL;
  if (parsed || abroad) ownerCache.set(key, { at: Date.now(), text: out });
  return out;
}

/** 이 계정이 이 IP 로 로그인한 횟수(이번 포함) · 직전 로그인 시각 */
async function ipHistory(userId: string, ip: string): Promise<{ count: number; prevAt: Date | null }> {
  const r = await query(
    `SELECT COUNT(*)::int AS n,
            (SELECT created_at FROM audit_logs WHERE user_id = $1 AND action = 'login_success' AND host(ip_address) = $2
              ORDER BY created_at DESC OFFSET 1 LIMIT 1) AS prev_at
       FROM audit_logs WHERE user_id = $1 AND action = 'login_success' AND host(ip_address) = $2`,
    [userId, ip],
  );
  return { count: Number(r.rows[0]?.n) || 0, prevAt: r.rows[0]?.prev_at ? new Date(r.rows[0].prev_at) : null };
}

export const WATCH_PAGE_SIZE = 20;

export interface WatchIpRow {
  loginId: string;
  ip: string;
  owner: string;
  office: boolean;
  logins: number;
  firstAt: string;
  lastAt: string;
  /** 이 IP 가 낀 동시 접속(인계 · 충돌) 횟수 */
  concurrent: number;
  offHoursLogins: number;
}

/** 감시 기록 — 감시 대상 계정이 쓴 IP 목록(최근 순 · 20건씩) · 주인은 그 쪽에 나온 IP 만 조회 */
export async function loadWatchIps(page: number): Promise<{ watched: string[]; total: number; page: number; rows: WatchIpRow[] }> {
  const watched = list(process.env.WATCH_LOGIN_IDS, 'psy5868');
  const p = Math.max(1, Math.min(10000, Math.floor(page) || 1));
  const base = `FROM audit_logs al
     WHERE al.action IN ('login_success', 'login_takeover', 'login_session_conflict')
       AND LOWER(al.details->>'loginId') = ANY($1::text[]) AND al.ip_address IS NOT NULL`;
  const [rows, count] = await Promise.all([
    query(
      `SELECT LOWER(al.details->>'loginId') AS login_id, host(al.ip_address) AS ip,
              COUNT(*) FILTER (WHERE al.action = 'login_success')::int AS logins,
              COUNT(*) FILTER (WHERE al.action <> 'login_success')::int AS concurrent,
              COUNT(*) FILTER (WHERE al.action = 'login_success' AND (
                EXTRACT(ISODOW FROM al.created_at AT TIME ZONE 'Asia/Seoul') >= 6
                OR EXTRACT(HOUR FROM al.created_at AT TIME ZONE 'Asia/Seoul') NOT BETWEEN 9 AND 18))::int AS off_hours,
              MIN(al.created_at) AS first_at, MAX(al.created_at) AS last_at
         ${base}
        GROUP BY 1, 2 ORDER BY MAX(al.created_at) DESC
        LIMIT $2 OFFSET $3`,
      [watched, WATCH_PAGE_SIZE, (p - 1) * WATCH_PAGE_SIZE],
    ),
    query(`SELECT COUNT(*)::int AS n FROM (SELECT 1 ${base} GROUP BY LOWER(al.details->>'loginId'), host(al.ip_address)) t`, [watched]),
  ]);
  const owners = await Promise.all(rows.rows.map((r: any) => describeIpOwner(String(r.ip))));
  return {
    watched,
    total: Number(count.rows[0]?.n) || 0,
    page: p,
    rows: rows.rows.map((r: any, i: number) => ({
      loginId: String(r.login_id), ip: String(r.ip), owner: owners[i], office: isOfficeIp(String(r.ip)),
      logins: Number(r.logins) || 0, concurrent: Number(r.concurrent) || 0, offHoursLogins: Number(r.off_hours) || 0,
      firstAt: new Date(r.first_at).toISOString(), lastAt: new Date(r.last_at).toISOString(),
    })),
  };
}

/** ★ 2026-11-18 C143 M5(뿌리 R73) — 한 IP 기록 상한(최근) · 넘으면 truncated(옛: 100 에서 말없이 잘림) */
export const WATCH_IP_EVENTS_LIMIT = 100;

/** 한 IP 에서 감시 대상이 한 일(최근 100건 · 로그인 · 동시 접속 · 연 화면) */
export async function loadWatchIpEvents(loginId: string, ip: string): Promise<{ events: Array<{ at: string; action: string; path: string; otherIp: string }>; truncated: boolean }> {
  if (!isWatchedLoginId(loginId)) return { events: [], truncated: false };
  const r = await query(
    `SELECT al.created_at, al.action, COALESCE(al.details->>'path', '') AS path,
            COALESCE(al.details->>'takenOverIp', al.details->>'liveIp', '') AS other_ip
       FROM audit_logs al
      WHERE host(al.ip_address) = $2
        AND (LOWER(al.details->>'loginId') = $1
             OR al.user_id IN (SELECT id FROM users WHERE LOWER(login_id) = $1))
        AND al.action IN ('login_success', 'login_takeover', 'login_session_conflict', 'page_view', 'logout', 'privacy_view')
      ORDER BY al.created_at DESC LIMIT ${WATCH_IP_EVENTS_LIMIT + 1}`,
    [String(loginId).toLowerCase(), normalizeIp(ip)],
  );
  const truncated = r.rows.length > WATCH_IP_EVENTS_LIMIT;
  const rows = truncated ? r.rows.slice(0, WATCH_IP_EVENTS_LIMIT) : r.rows;
  return { events: rows.map((x: any) => ({ at: new Date(x.created_at).toISOString(), action: String(x.action), path: String(x.path), otherIp: String(x.other_ip) })), truncated };
}

export type WatchEventKind = 'login' | 'takeover' | 'conflict';

export interface WatchEventInput {
  kind: WatchEventKind;
  userId: string;
  loginId: string;
  /** 이번 요청 IP */
  ip: string;
  /** 밀려난(또는 지금 쓰고 있는) 쪽 세션 IP — 동시 접속일 때만 */
  otherIp?: string | null;
  userAgent?: string;
  req?: any;
}

/**
 * 감시 대상 로그인 사건 처리 — 판정 · 문자 · 기록. 호출부는 await 하지 않는다(`void handleWatchEvent(...)`).
 * 로그인 응답을 늦추거나 막지 않는다. 모든 오류를 삼킨다.
 */
export async function handleWatchEvent(e: WatchEventInput): Promise<void> {
  try {
    if (!isWatchedLoginId(e.loginId)) return;
    const ip = normalizeIp(e.ip);
    const otherIp = normalizeIp(e.otherIp);
    const at = new Date();
    const offHours = isOffHours(at);
    const concurrent = e.kind === 'takeover' || e.kind === 'conflict';
    // ① 사무실 밖 로그인만 · ② 동시 접속은 IP 와 상관없이(같은 사무실 안 두 자리도 계정 공유다)
    if (e.kind === 'login' && isOfficeIp(ip)) return;

    const [owner, otherOwner, hist] = await Promise.all([
      describeIpOwner(ip),
      otherIp ? describeIpOwner(otherIp) : Promise.resolve(''),
      e.kind === 'login' ? ipHistory(e.userId, ip) : Promise.resolve({ count: 0, prevAt: null as Date | null }),
    ]);
    const seen = e.kind !== 'login' ? ''
      : hist.count <= 1 ? '처음 보는 IP'
      : `이 IP ${hist.count}번째 · 지난 로그인 ${hist.prevAt ? kstText(hist.prevAt) : '-'}`;

    const head = `${offHours ? '[시간 외] ' : ''}${e.loginId} `;
    const title = e.kind === 'login' ? `${head}계정이 사무실 밖에서 로그인했습니다.`
      : e.kind === 'takeover' ? `${head}계정이 두 곳에서 쓰였습니다. 새 접속이 기존 접속을 밀어냈습니다.`
      : `${head}계정이 쓰이는 중에 다른 곳에서 로그인을 시도했습니다.`;
    const details = [
      `시각: ${kstText(at)}`,
      concurrent ? `새 접속: ${ip || '-'} (${owner}${isOfficeIp(ip) ? ' · 사무실' : ''})` : `IP: ${ip || '-'}`,
      ...(concurrent ? [`기존 접속: ${otherIp || '-'} (${otherOwner || '알 수 없음'}${otherIp && isOfficeIp(otherIp) ? ' · 사무실' : ''})`] : [`주인: ${owner}`, seen]),
    ];

    const phones = watchAlertPhones();
    const day = kstText(at).slice(0, 5);
    const sent = await sendSystemAlert({
      companyId: null,
      dedupKey: concurrent ? `watch:${e.loginId}:${e.kind}:${ip}:${otherIp}` : `watch:${e.loginId}:login:${ip}:${day}`,
      title,
      details,
      action: '슈퍼관리자 「감시 기록」에서 이 IP 가 연 화면을 볼 수 있습니다.',
      cooldownMs: concurrent ? 30 * 60 * 1000 : 24 * 3600 * 1000,
      phones,
    });
    await recordAuditLog({
      actorUserId: e.userId,
      action: WATCH_ALERT_ACTION,
      targetType: 'user',
      targetId: e.userId,
      details: { kind: e.kind, loginId: e.loginId, ip, otherIp: otherIp || null, owner, otherOwner: otherOwner || null, seenCount: hist.count, offHours, smsSent: sent > 0 },
      req: e.req,
    });
  } catch (err: any) {
    console.error('[watch-alert] 처리 실패(로그인 영향 없음):', err?.message || err);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ★ 2026-12-02 임시 공개 페이지 열람 감시 (Harold 「페이지를 별도로 만들어서 열어줬다가 · 접속감시 · 임시로 올려서」 · 설계 승인 「가 안으로 진행해」)
//
// 경위: 대표가 못 가는 미팅에 영업 자료(스크롤 발표 HTML)를 들려 보낸다. 파일을 건네면 누가 어디서 여는지 알 수 없고 거둘 수도 없다
//   → 서버의 긴 주소 하나로만 열게 하고, 열릴 때마다 대표에게 문자 + 기록을 남긴다.
// 페이지 = 저장소 밖 서버 폴더(pitchDir)의 `<32자>.html`. 파일을 두면 열리고 지우면 그 즉시 닫힌다(재시작 0 · DB 0).
//   올린 지 48시간이 지나면 스스로 닫힌다(잊어도 닫힌다 · 더 열어 두려면 파일 시각을 새로 찍는다).
// 문자 = 대표 번호만(watchAlertPhones) · 같은 IP 는 30분에 한 번 · 기록(audit_logs `pitch_open`)은 열릴 때마다.
// ⛔ 화면 캡처 · 저장은 막지 못한다. 잡는 것은 「그 주소가 언제 어느 회선 · 어떤 기기에서 열렸는가」까지다.
// ─────────────────────────────────────────────────────────────────────────────
export const PITCH_OPEN_ACTION = 'pitch_open';
export const PITCH_TARGET = 'pitch_page';
export const PITCH_TTL_MS = 48 * 3600 * 1000;
export const PITCH_ALERT_COOLDOWN_MS = 30 * 60 * 1000;
/** 공개 경로 호출 상한(IP당) — 사람이 발표 자료를 여는 속도 */
export const PITCH_RATE = { windowMs: 10 * 60 * 1000, max: 30 } as const;
/**
 * 응답 정책 — 이 경로는 helmet 앞에 마운트돼(페이지가 인라인 스크립트를 쓴다) 정책을 직접 건다.
 * 저장 안 함 · 검색 로봇 금지 · 주소가 다른 사이트로 새지 않음 · 다른 사이트에 끼워 넣지 못함 · 페이지가 밖으로 통신하지 못함(글꼴 · 그림은 파일 안에 넣은 것만).
 * ★1203 connect-src 'self' = 같은 주소(한줄로 서버)로만 통신 — 제안 페이지 열람 상세이력 신호(/api/public/visits) · 다른 곳으로는 여전히 0.
 * ★1209 media-src data: = 파일 안에 넣은 영상(예시 CF)만 재생 — 그림 · 글꼴과 같은 규칙(바깥 주소 영상 0).
 */
export const PITCH_RESPONSE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

/** 페이지 파일을 두는 서버 폴더 — 저장소 밖(깃에 안 들어간다 · nginx 가 정적으로 내주는 자리가 아니다) */
export function pitchDir(): string {
  return process.env.PITCH_DIR || path.join(os.homedir(), 'pitch-pages');
}

/**
 * 주소의 32자 → 열어도 되는 페이지 내용. 꼴이 다르거나 · 그 이름의 파일이 없거나 · 올린 지 48시간이 지났으면 null.
 * 셋을 가르지 않는다(주소를 추측하는 쪽에 단서를 주지 않는다). 꼴 검사가 폴더 밖 경로를 막는다(소문자 16진수 32자만).
 */
export async function readPitchPage(token: unknown, now: number = Date.now()): Promise<Buffer | null> {
  if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token)) return null;
  const file = path.join(pitchDir(), `${token}.html`);
  try {
    const st = await fsp.stat(file);
    if (!st.isFile() || now - st.mtimeMs > PITCH_TTL_MS) return null;
    return await fsp.readFile(file);
  } catch {
    return null;
  }
}

/**
 * 브라우저 원문 → 문자에 실을 기기 한 줄. 메신저 · 게시판에 주소를 붙이면 그 서비스의 미리보기 로봇이 먼저 연다
 * (예: kakaotalk-scrap) — 주소가 바깥에 붙었다는 가장 빠른 신호라 원문 앞머리를 그대로 싣는다.
 * 로봇 판정 낱말 = 소개 방문 CT 와 같은 것(isIntroBot) + 미리보기 로봇이 스스로 밝히는 이름(scrap · preview · externalhit).
 * 앱 안 표시(카카오톡 · 네이버웍스)는 슈퍼관리자 「소개 방문」 화면(IntroLeadsTab uaShort)과 같은 낱말로 가른다.
 */
export function describeDevice(userAgent: string | null | undefined): string {
  const ua = String(userAgent || '').trim();
  if (!ua) return '알 수 없음';
  if (isIntroBot(ua) || /scrap|preview|externalhit/i.test(ua)) return `로봇(메신저 · 게시판에 붙은 주소를 따라옴) ${ua.slice(0, 50)}`;
  const device = /iPhone/.test(ua) ? '아이폰' : /iPad/.test(ua) ? '아이패드' : /Android/.test(ua) ? '안드로이드'
    : /Windows/.test(ua) ? '윈도우 PC' : /Macintosh/.test(ua) ? '맥' : '';
  const app = /KAKAOTALK/i.test(ua) ? '카카오톡 안' : /NaverWorks|WorksMobile/i.test(ua) ? '네이버웍스 안' : '';
  if (!device) return app || ua.slice(0, 50);
  return app ? `${device} · ${app}` : device;
}

export interface PitchOpenInput {
  /** 주소의 32자 — 문자 · 기록에는 앞 8자만 남긴다(통째로 남기면 기록을 본 사람이 페이지를 열 수 있다) */
  token: string;
  ip: string;
  userAgent?: string;
  /** ★1224 C209 방문 번호 — 내준 페이지의 기록 스크립트가 쓰는 번호(본 기록과 잇기 · utils/pitch-recorder.ts) */
  visit?: string;
  req?: any;
}

/**
 * 임시 공개 페이지가 열렸다 — 문자 · 기록. 호출부는 await 하지 않는다(`void handlePitchOpen(...)`).
 * 페이지 응답을 늦추거나 막지 않는다. 모든 오류를 삼킨다.
 * ponytail: 문자는 IP 마다 한 통(30분) — 여러 회선에서 한꺼번에 열리면 그만큼 온다(그게 알아야 할 일이다). 넘치면 페이지 단위 상한을 둔다.
 */
export async function handlePitchOpen(e: PitchOpenInput): Promise<void> {
  try {
    const ip = normalizeIp(e.ip);
    const at = new Date();
    const offHours = isOffHours(at);
    const office = isOfficeIp(ip);
    const owner = await describeIpOwner(ip);
    const device = describeDevice(e.userAgent);
    const page = String(e.token).slice(0, 8);
    const company = await pitchCompanyOf(e.token);
    const sent = await sendSystemAlert({
      companyId: null,
      dedupKey: `watch:pitch:${page}:${ip}`,
      title: `${offHours ? '[시간 외] ' : ''}${company ? `${company} 제안` : '임시 공개'} 페이지가 열렸습니다.`,
      details: [`시각: ${kstText(at)}`, `IP: ${ip || '-'}${office ? ' (사무실)' : ''}`, `주인: ${owner}`, `기기: ${device}`],
      action: '낯선 곳이면 서버 폴더에서 그 페이지 파일을 지우면 바로 닫힙니다.',
      cooldownMs: PITCH_ALERT_COOLDOWN_MS,
      phones: watchAlertPhones(),
    });
    await recordAuditLog({
      action: PITCH_OPEN_ACTION,
      targetType: PITCH_TARGET,
      details: { page, ip, owner, device, office, offHours, smsSent: sent > 0, visit: e.visit },
      req: e.req,
    });
  } catch (err: any) {
    console.error('[watch-alert] 페이지 열람 처리 실패(응답 영향 없음):', err?.message || err);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ★ 2026-12-30 C223 만나기 요청(설계서 docs/2026-12-30-c223-dedicated-pitch-page-design.md §3)
//   전용 제안 페이지 마지막 쪽의 단추 하나 — 고칠 곳 · 만날 때만 고르고 누른다. 이름 · 번호 · 글자는 받지 않는다(정한 값만).
//   성공 = 저장(감사 기록)과 문자 접수가 둘 다 된 때만. 받는 곳 = 대표 + 약속을 잡을 영업 담당(PITCH_REPLY_PHONES · 없으면 대표만).
//   ⛔ 이 문자에는 IP · 기기 · 회선 주인을 싣지 않는다(열람 감시는 대표만 본다).
// ─────────────────────────────────────────────────────────────────────────────
export const PITCH_REPLY_ACTION = 'pitch_reply';
export const PITCH_REPLY_RATE = { windowMs: 10 * 60 * 1000, max: 10 } as const;
export const PITCH_FIX_LABEL = { text: '글', photo: '사진', color: '색', button: '단추' } as const;
export const PITCH_WHEN_LABEL = { next_am: '다음 주 오전', next_pm: '다음 주 오후', later: '그다음 주' } as const;
type PitchFix = keyof typeof PITCH_FIX_LABEL;
type PitchWhen = keyof typeof PITCH_WHEN_LABEL;
export interface PitchReply { visit: string; fix: PitchFix[]; when: PitchWhen | null }

const VISIT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const own = (o: object, k: unknown): boolean => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

/** 단추가 보낸 값 — 정한 값만(그 밖 · 겹친 값 = null) */
export function parsePitchReply(body: any): PitchReply | null {
  const { visit, fix, when = null } = body ?? {};
  if (typeof visit !== 'string' || !VISIT_ID_RE.test(visit)) return null;
  if (!Array.isArray(fix) || new Set(fix).size !== fix.length || !fix.every((k) => own(PITCH_FIX_LABEL, k))) return null;
  if (when !== null && !own(PITCH_WHEN_LABEL, when)) return null;
  return { visit, fix, when };
}

/** 고른 것 → 글(문자 · 제안 감시 공용 · 기록에 모르는 값이 있으면 건너뛴다) */
export function describePitchReply(r: { fix?: unknown; when?: unknown }): { fix: string; when: string } {
  const fix = (Array.isArray(r.fix) ? r.fix : []).filter((k) => own(PITCH_FIX_LABEL, k)).map((k) => PITCH_FIX_LABEL[k as PitchFix]).join(', ');
  return { fix, when: own(PITCH_WHEN_LABEL, r.when) ? PITCH_WHEN_LABEL[r.when as PitchWhen] : '' };
}

// 같은 요청이 겹쳐 오면(두 번 누름) 앞의 처리를 함께 기다린다 — ponytail: 프로세스 하나(pm2 fork 1)라 메모리로 충분하다. 여럿으로 늘리면 표의 잠금으로 바꾼다.
const replying = new Map<string, Promise<boolean>>();

/** 저장 → 문자 · 돌려주는 값 = 둘 다 됐는가. 이미 문자까지 나간 방문의 요청은 다시 보내지 않고 성공(답만 끊긴 뒤 다시 누름) */
export function handlePitchReply(e: { token: string; reply: PitchReply; ip: string; req?: any }): Promise<boolean> {
  const page = e.token.slice(0, 8);
  const key = `pitch-reply:${page}:${e.reply.visit}`;
  const run = async (): Promise<boolean> => {
    try {
      if (await wasSystemAlertSent(key)) return true;
      const at = new Date();
      const { fix, when } = describePitchReply(e.reply);
      await recordAuditLogStrict({ action: PITCH_REPLY_ACTION, targetType: PITCH_TARGET, details: { page, ip: normalizeIp(e.ip), ...e.reply }, req: e.req });
      const sent = await sendSystemAlert({
        companyId: null,
        dedupKey: key,
        title: `${await pitchCompanyOf(e.token) || `제안 페이지(${page})`}에서 만나기를 요청했습니다.`,
        details: [`고칠 곳: ${fix || '고르지 않음'}`, `만날 때: ${when || '고르지 않음'}`, `누른 때: ${kstText(at)}`],
        action: '담당자에게 메일로 시간을 정해 주세요.',
        phones: [...watchAlertPhones(), ...String(process.env.PITCH_REPLY_PHONES ?? '').split(',').map((s) => s.replace(/\D/g, '')).filter(Boolean)],
        adminHint: false,
      });
      return sent > 0;
    } catch (err: any) {
      console.error('[watch-alert] 만나기 요청 처리 실패:', err?.message || err);
      return false;
    }
  };
  const running = replying.get(key) ?? run().finally(() => replying.delete(key));
  replying.set(key, running);
  return running;
}

// ─────────────────────────────────────────────────────────────────────────────
// ★ 2026-12-03 업종 제안 페이지 발급 · 닫기 · 다시 열기(설계서 docs/2026-12-03-pitch-template-design.md §3-4 · Codex 설계 8R)
//
// 페이지 = 파일 하나 `<32자>.html` · 상태 = 그 파일의 수정 시각 하나. 위 readPitchPage 의 48시간 판정을 그대로 쓴다:
//   닫기 = 수정 시각을 2000-01-01 로(공개 읽기 = 만료와 같은 null) · 다시 열기 = 수정 시각을 지금으로(새 48시간).
//   전이 = utimes 한 번 · 관찰 = stat 한 번 → 엇갈린 요청에도 상태가 한 시점의 값이다(이름 두 개로 적던 판이 4라운드 연속 겹침 결함을 냈다).
// 곁 파일 `<32자>.meta.json` = 목록용(틀 · 업체 · 초안 · 발급자) · 공개 읽기는 `[a-f0-9]{32}` + `.html` 만이라 곁 파일 · 임시 파일은 안 열린다.
// ─────────────────────────────────────────────────────────────────────────────
export const PITCH_CLOSED_MTIME = new Date('2000-01-01T00:00:00.000Z');
/** 이 시각 앞의 수정 시각 = 닫힘(파일 시스템 시각 해상도 여유) */
const PITCH_CLOSED_BEFORE_MS = Date.parse('2001-01-01T00:00:00.000Z');
/**
 * ★1211 기한 없음 = 수정 시각 2100-01-01(바깥에 두고 쓰는 한줄로 소개 자료 · Harold 「시간제한 걸지 말자」).
 *   판정은 readPitchPage · pitchPageState 의 48시간 식 그대로다(지금 − 수정 시각 < 0 = 열림) · 닫기는 다른 페이지와 같다.
 *   화면 · 발급은 이 값을 쓰지 않는다 = 서버에서 손으로만 찍는다(운영 명령 = docs/FEATURE-PITCH-PAGE.md §10).
 */
export const PITCH_NO_EXPIRY_MTIME = new Date('2100-01-01T00:00:00.000Z');
const PITCH_TOKEN_RE = /^[a-f0-9]{32}$/;

export interface PitchPageMeta {
  template: string;
  company: string;
  draftId: string;
  draftVersion: string;
  issuedBy: string | null;
  issuedAt: string;
  /** 발급한 판의 쪽 수(★1209 영상 쪽으로 14 → 15 · 열람 기록 「본 쪽 n/쪽 수」의 분모 · 옛 발급 = 없음 → pitchSlideCountOf) */
  slideCount?: number;
}
export type PitchPageState = 'open' | 'expired' | 'closed' | 'missing';

/** 곁 파일의 회사 이름(문자 제목) — 없음 · 빈칸 · 깨짐 = 빈 글자 */
async function pitchCompanyOf(token: string): Promise<string> {
  if (!PITCH_TOKEN_RE.test(token)) return '';
  try {
    return String(JSON.parse(await fsp.readFile(path.join(pitchDir(), `${token}.meta.json`), 'utf8'))?.company ?? '').trim();
  } catch {
    return '';
  }
}

/** 임시 파일 → 이름 바꾸기(그 호출만의 임시 이름 · 실패 = 임시 파일 지움) · ★1216 Team 제안 페이지 설정 파일도 이것으로 쓴다 */
export async function writeFileAtomic(dir: string, name: string, token: string, data: string | Buffer): Promise<void> {
  const tmp = path.join(dir, `.${token}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    await fsp.writeFile(tmp, data, { flag: 'wx' });
    await fsp.rename(tmp, path.join(dir, name));
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * 첫 발급 — ① 곁 파일 ② HTML(공개 = 이 이름 바꾸기 한 번 · 마지막). 실패하면 던진다 · 곁 파일만 남은 주소 = 「발급 실패」(목록 제외 · 다시 열기 0).
 * 주소 32자는 여기서만 만든다(돌려준 값을 화면에 한 번 보인다).
 */
export async function publishPitchPage(input: { html: string | Buffer; meta: PitchPageMeta }): Promise<string> {
  const dir = pitchDir();
  await fsp.mkdir(dir, { recursive: true });
  const token = crypto.randomBytes(16).toString('hex');
  await writeFileAtomic(dir, `${token}.meta.json`, token, JSON.stringify(input.meta));
  await writeFileAtomic(dir, `${token}.html`, token, input.html);
  return token;
}

/** 지금 상태 — `.html` 의 stat 한 번(없음 = 발급 실패 · 2001 앞 = 닫힘 · 48시간 안 = 열림 · 그 밖 = 만료) */
export async function pitchPageState(token: string, now: number = Date.now()): Promise<PitchPageState> {
  if (!PITCH_TOKEN_RE.test(token)) return 'missing';
  try {
    const st = await fsp.stat(path.join(pitchDir(), `${token}.html`));
    if (!st.isFile()) return 'missing';
    if (st.mtimeMs < PITCH_CLOSED_BEFORE_MS) return 'closed';
    return now - st.mtimeMs > PITCH_TTL_MS ? 'expired' : 'open';
  } catch {
    return 'missing';
  }
}

/** 닫기 · 다시 열기 — utimes 한 번 · 돌려주는 값 = 호출이 끝난 뒤의 실제 상태(단계 성공 · 실패로 추측하지 않는다) · `.html` 이 없으면 아무것도 하지 않는다 */
export async function setPitchPageOpen(token: string, open: boolean): Promise<PitchPageState> {
  if (!PITCH_TOKEN_RE.test(token)) return 'missing';
  const at = open ? new Date() : PITCH_CLOSED_MTIME;   // utimes 는 파일을 만들지 않는다(없음 = 실패 → 그대로 missing)
  await fsp.utimes(path.join(pitchDir(), `${token}.html`), at, at).catch((err) => {
    console.error('[watch-alert] 제안 페이지 상태 바꾸기 실패:', err?.message || err);
  });
  return pitchPageState(token);
}

export interface PitchPageEntry { token: string; meta: PitchPageMeta; state: Exclude<PitchPageState, 'missing'>; mtimeMs: number }

/** 발급 목록 — 곁 파일 기준 · 상태 = pitchPageState · 발급 실패(HTML 없음) · 깨진 곁 파일 = 빼고 · 새 발급 먼저 */
export async function listPitchPages(now: number = Date.now()): Promise<PitchPageEntry[]> {
  const dir = pitchDir();
  let names: string[];
  try { names = await fsp.readdir(dir); } catch { return []; }
  const out: PitchPageEntry[] = [];
  for (const name of names) {
    const m = /^([a-f0-9]{32})\.meta\.json$/.exec(name);
    if (!m) continue;
    const token = m[1];
    const state = await pitchPageState(token, now);
    if (state === 'missing') continue;
    try {
      const meta = JSON.parse(await fsp.readFile(path.join(dir, name), 'utf8')) as PitchPageMeta;
      const st = await fsp.stat(path.join(dir, `${token}.html`));
      out.push({ token, meta, state, mtimeMs: st.mtimeMs });
    } catch { /* 깨진 곁 파일 = 목록 제외 */ }
  }
  return out.sort((a, b) => String(b.meta.issuedAt).localeCompare(String(a.meta.issuedAt)));
}

/** 주소 앞 8자(화면 · 기록이 쓰는 이름) → 주소 32자. 꼴이 다르거나 · 없거나 · 둘 이상 맞으면 null */
export async function pitchTokenOf(page: string): Promise<string | null> {
  if (!/^[a-f0-9]{8}$/.test(String(page))) return null;
  const hits = (await listPitchPages()).filter((p) => p.token.startsWith(page));
  return hits.length === 1 ? hits[0].token : null;
}

/** 상세이력을 한 번 열 때 새로 조회하는 IP 상한(하나에 최대 4초 · 나란히) */
const PITCH_OWNER_LOOKUP_MAX = 10;
const ownerAskedAt = new Map<string, number>();
/**
 * ★1223 C205 회선 주인 채우기 — 페이지가 열릴 때 적어 둔 주인(known)이 없거나 실패로 적힌 IP 만 다시 조회한다(읽기 = utils/pitch-watch.ts).
 * ponytail: 다시 조회 = 한 번에 10개까지 · 물어본 지 가장 오래된 것부터(계속 실패하는 IP 가 뒤 IP 의 차례를 막지 않는다) · 넘친 IP 는 적힌 값 그대로 두고 다음에 열 때
 */
export async function fillIpOwners(known: ReadonlyMap<string, string>, ips: string[]): Promise<Map<string, string>> {
  const out = new Map(known);
  const want = [...new Set(ips.map(normalizeIp).filter(Boolean))];
  const left = want.filter((ip) => !out.has(ip) || out.get(ip) === OWNER_FAIL);
  for (const ip of left) { const hit = cachedOwner(ip); if (hit) out.set(ip, hit); }   // 앞서 알아낸 것은 상한을 쓰지 않는다
  const lastAsked = (ip: string) => ownerAskedAt.get(ip) ?? 0;
  const again = left.filter((ip) => !cachedOwner(ip)).sort((a, b) => lastAsked(a) - lastAsked(b)).slice(0, PITCH_OWNER_LOOKUP_MAX);
  await Promise.all(again.map(async (ip) => { ownerAskedAt.set(ip, Date.now()); out.set(ip, await describeIpOwner(ip)); }));
  return out;
}

/** 열람 수 — audit_logs pitch_open 의 details.page(앞 8자)별 건수 */
export async function countPitchOpens(pages: string[]): Promise<Map<string, number>> {
  const valid = pages.filter((p) => /^[a-f0-9]{8}$/.test(p));
  const out = new Map<string, number>();
  if (!valid.length) return out;
  const r = await query(
    `SELECT details->>'page' AS page, COUNT(*)::int AS n FROM audit_logs
      WHERE action = 'pitch_open' AND details->>'page' = ANY($1::text[]) GROUP BY 1`,
    [valid],
  );
  for (const row of r.rows) out.set(String(row.page), Number(row.n) || 0);
  return out;
}
