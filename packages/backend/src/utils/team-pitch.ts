/**
 * ★ CT: Team 한줄로 제안 페이지 열람 통제 (★2026-12-16 Harold 「열어주는 업체만 헤더에 메뉴」 · 「psy5868 이놈만 외부IP 에서 접속하면 그 메뉴가
 *   안보이면 그만이야 · 나머지업체들은 전부 기록만 상세하게」 · 「자동닫힘은 없애야해」)
 *
 * 페이지 = pitchDir()/team-pitch.html(서버에 손으로 올린다 · /api/pitch 공개 읽기는 소문자 16진수 32자 이름만 열어 이 파일은 거기서 안 열린다)
 * 설정 = pitchDir()/team-pitch-settings.json { companies: [회사 id], externalAllow } — DDL 0 · 프로세스 하나(ecosystem fork 1)라 쓰기는 이 파일 안에서 줄 세운다.
 * 판정 = teamPitchAccess 한 곳 — 메뉴 보임 · 주소 발급 · 페이지 내주기가 모두 이 함수를 지난다:
 *   켠 회사 AND (제한 계정이 아님 OR 사무실 IP OR 외부 허용 켬). 외부 허용은 켜면 끌 때까지 그대로다(자동으로 꺼지지 않는다).
 * 주소 = 로그인한 화면이 받는 1분짜리 한 번 쓰는 주소 · 받은 IP 에서만 열린다(주소를 남에게 넘겨도 다른 곳 · 다른 때에는 안 열린다).
 * 기록 = audit_logs `team_pitch_open`(업체 · 계정 · IP · 주인 · 기기 · 사무실 · 외부 허용) + 방문 신호(public_page_visits `team-pitch` · 머문 시간 · 본 칸).
 * 문자 = 제한 계정이 사무실 밖에서 열 때만(대표 번호 · IP 마다 30분 · 다른 업체는 기록만).
 * 페이지 위 워터마크 = 계정 · 시각 · IP(화면 사진이 돌아다니면 누가 언제 띄운 화면인지 남는다 · 캡처 자체는 막지 못한다).
 */
import crypto from 'crypto';
import path from 'path';
import { promises as fsp } from 'fs';
import { query } from '../config/database';
import { sendSystemAlert } from './system-alert';
import { recordAuditLog, recordAuditLogStrict } from './audit-log';
import { VISIT_PERIOD_START_SQL } from './public-visits';
import { UserFacingError } from './http-error';
import {
  pitchDir, writeFileAtomic, envIdList, normalizeIp, isOfficeIp, describeIpOwner, describeDevice, kstText, isOffHours,
  watchAlertPhones, PITCH_ALERT_COOLDOWN_MS,
} from './watch-alert';

export const TEAM_PITCH_FILE = 'team-pitch.html';
const SETTINGS_FILE = 'team-pitch-settings.json';
export const TEAM_PITCH_OPEN_ACTION = 'team_pitch_open';
export const TEAM_PITCH_SETTING_ACTION = 'team_pitch_setting';
export const TEAM_PITCH_TARGET = 'team_pitch';
/** 한 번 쓰는 주소의 수명 — 메뉴를 누른 화면이 곧바로 여는 시간 */
export const TEAM_PITCH_TICKET_MS = 60_000;
/** 페이지의 칸 수(시작 · 맡기는 방식 · 일하는 방식 · 이력 · 영상 · 보고서 · 가격 · 끝) = 열람 기록 「본 칸 n/칸 수」의 분모 · 페이지 신호의 칸 번호와 같은 순서 */
export const TEAM_PITCH_SECTION_COUNT = 8;
/** 메뉴 · 주소 발급 호출 상한(사용자 IP 당 10분) */
export const TEAM_PITCH_RATE = { windowMs: 10 * 60 * 1000, max: 60 } as const;

/** 사무실 밖에서 메뉴가 안 보이는 계정 — ENV TEAM_PITCH_RESTRICTED_IDS(기본 psy5868) · 감시 대상 목록(WATCH_LOGIN_IDS)과 따로 둔다(그 목록엔 시연 계정이 붙은 적이 있다) */
export const teamPitchRestrictedIds = (): string[] => envIdList(process.env.TEAM_PITCH_RESTRICTED_IDS, 'psy5868');
export function isTeamPitchRestricted(loginId: string | null | undefined): boolean {
  if (!loginId) return false;
  return teamPitchRestrictedIds().includes(String(loginId).trim().toLowerCase());
}

export interface TeamPitchSettings { companies: string[]; externalAllow: boolean }
const EMPTY: TeamPitchSettings = { companies: [], externalAllow: false };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 설정 파일 그대로 — 파일 없음만 빈 설정 · 그 밖의 읽기 · 해석 실패 = 던진다.
 * 「못 읽으면 닫힌 쪽으로」는 판정(teamPitchAccess) 한 곳에서만 — 바꾸기 · 관리 화면은 실패를 그대로 받는다(빈 설정으로 덮어쓰거나 「꺼짐」으로 그리지 않게 · Codex 1R #4 · 2R #2).
 */
export async function readTeamPitchSettings(): Promise<TeamPitchSettings> {
  let raw: string;
  try { raw = await fsp.readFile(path.join(pitchDir(), SETTINGS_FILE), 'utf8'); } catch (err: any) {
    if (err?.code === 'ENOENT') return { ...EMPTY, companies: [] };
    throw err;
  }
  const j = JSON.parse(raw);
  const companies = Array.isArray(j?.companies) ? j.companies.filter((c: unknown) => typeof c === 'string' && UUID_RE.test(c)).map((c: string) => c.toLowerCase()) : [];
  return { companies: [...new Set<string>(companies)], externalAllow: j?.externalAllow === true };
}

// 쓰기 줄 세우기 — 읽고 고치고 쓰는 사이에 다른 쓰기가 끼면 앞의 변경이 사라진다
let writeChain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeChain.then(fn, fn);
  writeChain = run.catch(() => {});
  return run;
}
async function updateSettings(change: (s: TeamPitchSettings) => void): Promise<TeamPitchSettings> {
  return serial(async () => {
    const s = await readTeamPitchSettings();
    change(s);
    const dir = pitchDir();
    await fsp.mkdir(dir, { recursive: true });
    await writeFileAtomic(dir, SETTINGS_FILE, 'team-pitch-settings', JSON.stringify(s));
    return s;
  });
}

/** 업체 켜기 · 끄기 — 저장된 결과를 돌려준다 · 감사 기록은 바꾼 뒤에만 */
export async function setTeamPitchCompany(companyId: string, enabled: boolean, by: { actorUserId?: string | null; req?: any }): Promise<boolean> {
  if (!UUID_RE.test(companyId)) throw new UserFacingError(400, 'BAD_COMPANY_ID', '회사 id 꼴이 아닙니다.');
  const id = companyId.toLowerCase();
  const s = await updateSettings((x) => { x.companies = enabled ? [...new Set([...x.companies, id])] : x.companies.filter((c) => c !== id); });
  const on = s.companies.includes(id);
  await recordAuditLog({ actorUserId: by.actorUserId, action: TEAM_PITCH_SETTING_ACTION, targetType: 'company', targetId: id, details: { kind: 'company', enabled: on }, req: by.req }).catch(() => {});
  return on;
}

/** 외부 IP 허용 켜기 · 끄기 — 끌 때까지 그대로(자동으로 꺼지지 않는다) */
export async function setTeamPitchExternal(allow: boolean, by: { actorUserId?: string | null; req?: any }): Promise<boolean> {
  const s = await updateSettings((x) => { x.externalAllow = allow; });
  await recordAuditLog({ actorUserId: by.actorUserId, action: TEAM_PITCH_SETTING_ACTION, targetType: TEAM_PITCH_TARGET, details: { kind: 'external', allow: s.externalAllow }, req: by.req }).catch(() => {});
  return s.externalAllow;
}

export interface TeamPitchAccess { ok: boolean; restricted: boolean; office: boolean; externalAllow: boolean }

/** 판정 한 곳 — 메뉴 · 주소 발급 · 페이지 내주기 · 설정을 못 읽으면 아무 회사도 안 켬(닫힌 쪽으로) */
export async function teamPitchAccess(u: { companyId?: string | null; loginId?: string | null; ip: string }): Promise<TeamPitchAccess> {
  const s = await readTeamPitchSettings().catch((err: any): TeamPitchSettings => {
    console.error('[team-pitch] 설정 파일을 읽지 못해 모두 닫힌 것으로 봅니다:', err?.message);
    return { ...EMPTY, companies: [] };
  });
  const restricted = isTeamPitchRestricted(u.loginId);
  const office = isOfficeIp(u.ip);
  const on = !!u.companyId && s.companies.includes(String(u.companyId).toLowerCase());
  return { ok: on && (!restricted || office || s.externalAllow), restricted, office, externalAllow: s.externalAllow };
}

// ── 한 번 쓰는 주소 ──
// ponytail: 프로세스 메모리(fork 1) — 재시작하면 발급한 주소가 사라진다(1분짜리라 메뉴를 다시 누르면 된다). 여러 프로세스로 늘리면 저장소로 옮긴다.
export interface TeamPitchTicket { userId: string; companyId: string; loginId: string; ip: string; exp: number }
const tickets = new Map<string, TeamPitchTicket>();
const TICKET_MAX = 1000;
const TOKEN_RE = /^[a-f0-9]{32}$/;

export function issueTeamPitchTicket(t: Omit<TeamPitchTicket, 'exp' | 'ip'> & { ip: string }, now: number = Date.now()): string {
  for (const [k, v] of tickets) if (v.exp <= now) tickets.delete(k);
  if (tickets.size >= TICKET_MAX) tickets.delete(tickets.keys().next().value as string);
  const token = crypto.randomBytes(16).toString('hex');
  tickets.set(token, { ...t, ip: normalizeIp(t.ip), exp: now + TEAM_PITCH_TICKET_MS });
  return token;
}

/** 주소 쓰기 — 꼴 · 시간 · 받은 IP 가 맞을 때만 한 번(맞으면 지운다) · 다른 IP 의 시도는 주소를 지우지 않는다(본인이 열 수 있게) */
export function takeTeamPitchTicket(token: unknown, ip: string, now: number = Date.now()): TeamPitchTicket | null {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
  const t = tickets.get(token);
  if (!t) return null;
  if (t.exp <= now) { tickets.delete(token); return null; }
  if (t.ip !== normalizeIp(ip)) return null;
  tickets.delete(token);
  return t;
}

/** 올려 둔 페이지(없으면 null) */
export async function readTeamPitchPage(): Promise<string | null> {
  try { return await fsp.readFile(path.join(pitchDir(), TEAM_PITCH_FILE), 'utf8'); } catch { return null; }
}

/** 올려 둔 페이지의 수정 시각(없으면 null) — 관리 화면 「올린 때」 */
export async function teamPitchPageUpdatedAt(): Promise<string | null> {
  try { const st = await fsp.stat(path.join(pitchDir(), TEAM_PITCH_FILE)); return st.isFile() ? st.mtime.toISOString() : null; } catch { return null; }
}

const xmlEsc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] as string));

/** 워터마크 — 계정 · 시각 · IP 를 비스듬히 화면 전체에 옅게 깐다(누름 · 선택을 막지 않음 · 인쇄에도 남음) */
export function watermarkTeamPitch(html: string, w: { loginId: string; ip: string; at?: Date }): string {
  const text = xmlEsc(`${w.loginId}   ${kstText(w.at ?? new Date())}   ${normalizeIp(w.ip)}`);
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='460' height='260'><text x='230' y='130' text-anchor='middle' transform='rotate(-24 230 130)' font-family='sans-serif' font-size='15' fill='#808080' fill-opacity='0.16'>${text}</text></svg>`;
  const layer = `<div aria-hidden="true" style="position:fixed;inset:0;z-index:2147483647;pointer-events:none;background:url(&quot;data:image/svg+xml,${encodeURIComponent(svg)}&quot;) repeat"></div>`;
  const at = html.lastIndexOf('</body>');
  return at < 0 ? html + layer : html.slice(0, at) + layer + html.slice(at);
}

/**
 * 한 번 쓰는 주소로 페이지를 연다 — 내줄 HTML(워터마크 포함) · 못 열면 null · 기록을 못 남기면 던진다(호출부 = 503 · 페이지를 내주지 않는다 · Codex 1R #2).
 * 순서 = 주인 조회(처음 보는 IP 최대 4초 · WHOIS_TIMEOUT_MS · 그 뒤 캐시) → 판정 → 페이지 → 기록 → 내주기.
 *   느린 조회를 판정 앞에 둬 판정과 내주기 사이에는 파일 읽기 · DB 두 줄만 남는다(Codex 2R #1).
 *   계약 = 판정 순간에 허용된 요청은 연다 · 끈 뒤에 판정되는 요청부터 막는다. 판정과 전송 사이 몇 ms 는 판정을 몇 번 더 해도 남는 틈이라 막지 않는다(Codex 3R #1 불수용 근거).
 */
export async function openTeamPitchView(e: { ticket: TeamPitchTicket; ip: string; userAgent?: string; req?: any }): Promise<string | null> {
  const ip = normalizeIp(e.ip);
  const owner = await describeIpOwner(ip);
  const access = await teamPitchAccess({ companyId: e.ticket.companyId, loginId: e.ticket.loginId, ip });
  const page = access.ok ? await readTeamPitchPage() : null;
  if (!page) return null;
  await recordTeamPitchOpen({ ...e, access, owner });
  return watermarkTeamPitch(page, { loginId: e.ticket.loginId, ip });
}

/** 열람 기록(회사 이름 읽기 + 감사 기록 · 실패 = 던짐) · 문자(제한 계정이 사무실 밖에서 열 때만)는 기록 뒤 따로 · 실패해도 페이지 · 기록 영향 0 */
export async function recordTeamPitchOpen(e: { ticket: TeamPitchTicket; access: TeamPitchAccess; ip: string; owner: string; userAgent?: string; req?: any }): Promise<void> {
  const ip = normalizeIp(e.ip);
  const at = new Date();
  const offHours = isOffHours(at);
  const owner = e.owner;
  const device = describeDevice(e.userAgent);
  const r = await query('SELECT company_name FROM companies WHERE id = $1', [e.ticket.companyId]);
  const company = String(r.rows[0]?.company_name ?? '');
  const alert = e.access.restricted && !e.access.office;
  await recordAuditLogStrict({
    actorUserId: e.ticket.userId,
    action: TEAM_PITCH_OPEN_ACTION,
    targetType: TEAM_PITCH_TARGET,
    details: {
      companyId: e.ticket.companyId, company, loginId: e.ticket.loginId, ip, owner, device,
      office: e.access.office, restricted: e.access.restricted, externalAllow: e.access.externalAllow, offHours, alerted: alert,
    },
    req: e.req,
  });
  if (!alert) return;
  void sendSystemAlert({
    companyId: null,
    dedupKey: `watch:team-pitch:${e.ticket.loginId}:${ip}`,
    title: `${offHours ? '[시간 외] ' : ''}Team 제안 페이지가 사무실 밖에서 열렸습니다.`,
    details: [`계정: ${e.ticket.loginId}`, `시각: ${kstText(at)}`, `IP: ${ip || '-'}`, `주인: ${owner}`, `기기: ${device}`],
    action: '외근이 아니면 슈퍼관리자 「감시 기록」에서 외부 IP 허용을 끄세요.',
    cooldownMs: PITCH_ALERT_COOLDOWN_MS,
    phones: watchAlertPhones(),
  }).catch((err: any) => console.error('[team-pitch] 문자 실패(기록 · 페이지 영향 없음):', err?.message || err));
}

export interface TeamPitchOpenRow {
  at: string; company: string; loginId: string; ip: string; owner: string; device: string;
  /** alerted = 대표 문자 대상이었는가(제한 계정 · 사무실 밖) */
  office: boolean; restricted: boolean; externalAllow: boolean; offHours: boolean; alerted: boolean;
}
export const TEAM_PITCH_OPENS_LIMIT = 300;

/** 열린 기록(최근부터 · 고른 기간 · 상한) — 시작점 = 방문 기록과 같은 한국 날짜 기준(VISIT_PERIOD_START_SQL · $2 = 일 수) */
export async function loadTeamPitchOpens(days: number): Promise<{ rows: TeamPitchOpenRow[]; truncated: boolean }> {
  const r = await query(
    `SELECT created_at, details FROM audit_logs
      WHERE action = $1 AND created_at >= ${VISIT_PERIOD_START_SQL}
      ORDER BY created_at DESC LIMIT $3`,
    [TEAM_PITCH_OPEN_ACTION, days, TEAM_PITCH_OPENS_LIMIT + 1],
  );
  const rows = r.rows.slice(0, TEAM_PITCH_OPENS_LIMIT).map((x: any) => {
    const d = x.details || {};
    return {
      at: new Date(x.created_at).toISOString(), company: String(d.company ?? ''), loginId: String(d.loginId ?? ''), ip: String(d.ip ?? ''),
      owner: String(d.owner ?? ''), device: String(d.device ?? ''), office: d.office === true, restricted: d.restricted === true,
      externalAllow: d.externalAllow === true, offHours: d.offHours === true, alerted: d.alerted === true,
    };
  });
  return { rows, truncated: r.rows.length > TEAM_PITCH_OPENS_LIMIT };
}

/** 켠 회사 id → 이름(관리 화면) */
export async function teamPitchCompanyNames(ids: string[]): Promise<Array<{ id: string; name: string }>> {
  if (!ids.length) return [];
  const r = await query('SELECT id, company_name FROM companies WHERE id = ANY($1::uuid[]) ORDER BY company_name', [ids]);
  return r.rows.map((x: any) => ({ id: String(x.id), name: String(x.company_name ?? '') }));
}
