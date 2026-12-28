/**
 * ★ CT: Team 한줄로 제안 페이지 열람 통제 (★2026-12-16 Harold 「열어주는 업체만 헤더에 메뉴」 · 「psy5868 이놈만 외부IP 에서 접속하면 그 메뉴가
 *   안보이면 그만이야 · 나머지업체들은 전부 기록만 상세하게」 · 「자동닫힘은 없애야해」)
 *
 * 페이지 = pitchDir()/team-pitch.html(서버에 손으로 올린다 · /api/pitch 공개 읽기는 소문자 16진수 32자 이름만 열어 이 파일은 거기서 안 열린다)
 * 설정 = pitchDir()/team-pitch-settings.json { companies: [회사 id], externalAllow } — DDL 0 · 프로세스 하나(ecosystem fork 1)라 쓰기는 이 파일 안에서 줄 세운다.
 * 판정 = teamPitchAccess 한 곳 — 메뉴 보임 · 주소 발급 · 페이지 내주기가 모두 이 함수를 지난다:
 *   켠 회사 AND (제한 계정이 아님 OR 사무실 IP OR 외부 허용 켬). 외부 허용은 켜면 끌 때까지 그대로다(자동으로 꺼지지 않는다).
 * 주소 = 로그인한 화면이 받는 1분짜리 한 번 쓰는 주소 · 받은 IP 에서만 열린다(주소를 남에게 넘겨도 다른 곳 · 다른 때에는 안 열린다).
 * 기록 = audit_logs `team_pitch_open`(업체 · 계정 · IP · 주인 · 기기 · 사무실 · 외부 허용) + 방문 신호(public_page_visits `team-pitch` · 머문 시간 · 본 칸 · ★1224 C209 누른 것)
 *   잇기 = 방문 번호 하나(주소의 jti = details.visit = 방문 행 id · 기록 스크립트 = utils/pitch-recorder.ts) · 읽기 = 슈퍼관리자 「제안 감시」(utils/pitch-watch.ts)
 *   + ★1216 「감시는 완벽해야한다」 `team_pitch_blocked`(막힌 시도 = 다른 IP 에서 주소 사용 · 이미 쓴 주소 · 시간 지난 주소 · 사무실 밖 · 꺼진 업체)
 *   + `team_pitch_signal`(페이지 안 우클릭 · 저장 · 인쇄 · 소스 보기 · 복사 · 끌기 · 개발자 도구 · 화면 캡처 키 시도).
 * 문자 = 제한 계정만(대표 번호 · 같은 사건 · 계정 · IP 마다 30분 · 다른 업체는 기록만): 사무실 밖에서 열람 · 다른 IP 에서 주소 사용 · 사무실 밖에서 열려 함 · 시도를 10분에 3번.
 * 페이지 보호(guardTeamPitchPage) = 워터마크 두 겹(화면 전체 · 화면 사진마다) · 인쇄 = 내용 대신 안내 · 우클릭 · 저장 · 인쇄 · 소스 보기 · 복사 · 끌기 막기 + 시도 신호.
 *   화면 캡처 · 휴대폰 촬영 · 브라우저 메뉴의 「다른 이름으로 저장」은 막지 못한다 — 워터마크(계정 · 시각 · IP)가 남는다.
 */
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import path from 'path';
import { promises as fsp } from 'fs';
import { query } from '../config/database';
import { sendSystemAlert } from './system-alert';
import { recordAuditLog, recordAuditLogStrict } from './audit-log';
import { TEAM_PITCH_VISIT_PAGE } from './public-visits';
import { PITCH_TRY_KINDS, withPitchRecorder } from './pitch-recorder';
import { UserFacingError } from './http-error';
import {
  pitchDir, writeFileAtomic, envIdList, normalizeIp, isOfficeIp, describeIpOwner, describeDevice, kstText, isOffHours,
  watchAlertPhones, PITCH_ALERT_COOLDOWN_MS,
} from './watch-alert';

export const TEAM_PITCH_FILE = 'team-pitch.html';
const SETTINGS_FILE = 'team-pitch-settings.json';
export const TEAM_PITCH_OPEN_ACTION = 'team_pitch_open';
export const TEAM_PITCH_SETTING_ACTION = 'team_pitch_setting';
export const TEAM_PITCH_BLOCKED_ACTION = 'team_pitch_blocked';
export const TEAM_PITCH_SIGNAL_ACTION = 'team_pitch_signal';
export const TEAM_PITCH_TARGET = 'team_pitch';
/** 막힌 시도 — other_ip = 받은 IP 가 아닌 곳에서 주소를 씀(주소 넘김) · reused = 이미 쓴 주소 · expired = 1분 지남 · outside = 제한 계정이 사무실 밖 · closed = 꺼진 업체 */
export type TeamPitchBlockKind = 'other_ip' | 'reused' | 'expired' | 'outside' | 'closed';
/** 페이지 안 시도(guardTeamPitchPage 스크립트가 보내는 값 · 이 밖의 값 = 400) */
export const TEAM_PITCH_SIGNAL_KINDS = PITCH_TRY_KINDS;
export type TeamPitchSignalKind = typeof TEAM_PITCH_SIGNAL_KINDS[number];
export const isTeamPitchSignalKind = (v: unknown): v is TeamPitchSignalKind => (TEAM_PITCH_SIGNAL_KINDS as readonly unknown[]).includes(v);
/** 제한 계정의 시도가 이 창 안에서 이만큼 쌓이면 대표 문자 */
export const TEAM_PITCH_SIGNAL_ALERT = { windowMs: 10 * 60 * 1000, count: 3 } as const;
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

/** enabled = 그 회사를 켰는가(막힌 사유 「사무실 밖 · 꺼진 업체」를 가른다) */
export interface TeamPitchAccess { ok: boolean; enabled: boolean; restricted: boolean; office: boolean; externalAllow: boolean }

/** 판정 한 곳 — 메뉴 · 주소 발급 · 페이지 내주기 · 설정을 못 읽으면 아무 회사도 안 켬(닫힌 쪽으로) */
export async function teamPitchAccess(u: { companyId?: string | null; loginId?: string | null; ip: string }): Promise<TeamPitchAccess> {
  const s = await readTeamPitchSettings().catch((err: any): TeamPitchSettings => {
    console.error('[team-pitch] 설정 파일을 읽지 못해 모두 닫힌 것으로 봅니다:', err?.message);
    return { ...EMPTY, companies: [] };
  });
  const restricted = isTeamPitchRestricted(u.loginId);
  const office = isOfficeIp(u.ip);
  const on = !!u.companyId && s.companies.includes(String(u.companyId).toLowerCase());
  return { ok: on && (!restricted || office || s.externalAllow), enabled: on, restricted, office, externalAllow: s.externalAllow };
}

/** 판정이 막은 사유(사무실 밖 = 켠 업체의 제한 계정 · 그 밖 = 꺼진 업체) */
export const teamPitchRefusal = (a: TeamPitchAccess): TeamPitchBlockKind => (a.enabled && a.restricted && !a.office ? 'outside' : 'closed');

// ── 한 번 쓰는 주소 ──
// 주소 = 서명한 값(누구 · 받은 IP · 1분 끝) — 언제 · 어디서 쓰여도(재시작 뒤 · 며칠 뒤) 누구 주소인지 안다(Codex 1R #2 · #3).
// 서명 키 = JWT_SECRET 에서 이 용도로 파생(다른 토큰과 키가 갈림 · 미설정 = 발급 throw · 검증 null) · 다른 서명 링크(agency-send-link)와 같은 꼴.
// 두 가지 서명 값(같은 칸 · scope 만 다름):
//   view   = 메뉴가 주는 1분짜리 열람 주소(한 번 · 받은 IP · 이 프로세스에서만 열림)
//   signal = 열람이 성공하고 기록까지 끝난 페이지에만 넣는 신호 신분(열지 못한 사람은 갖지 못함 · Codex 2R #1)
/** jti = 이 주소의 번호(uuid) = 방문 번호(열람 · 시도 기록의 details.visit · 방문 행의 id) */
export interface TeamPitchTicket { userId: string; companyId: string; loginId: string; ip: string; exp: number; jti: string; boot: string }
const SCOPES = { view: 'team_pitch_view', signal: 'team_pitch_signal' } as const;
export const TEAM_PITCH_VIEW_PATH = '/api/team-pitch/view/';
/** 프로세스 시작마다 바뀌는 값 — 재시작 전에 받은 열람 주소는 재시작 뒤 안 열린다(쓴 주소 기억이 메모리라 · Codex 2R #2) · 누구 주소인지는 계속 읽힌다 */
const BOOT = crypto.randomBytes(8).toString('hex');
function ticketKey(): string {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET 미설정: Team 제안 페이지 주소를 서명 · 검증할 수 없습니다.');
  return `team-pitch-view:${s}`;
}
const signTicket = (scope: string, t: Omit<TeamPitchTicket, 'boot'> & { boot?: string }) => jwt.sign(
  { scope, u: t.userId, c: t.companyId, l: t.loginId, ip: t.ip, e: t.exp, jti: t.jti, b: t.boot ?? BOOT },
  ticketKey(),
  { algorithm: 'HS256', noTimestamp: true },
);

export function issueTeamPitchTicket(t: { userId: string; companyId: string; loginId: string; ip: string }, now: number = Date.now()): string {
  return signTicket(SCOPES.view, { ...t, ip: normalizeIp(t.ip), exp: now + TEAM_PITCH_TICKET_MS, jti: crypto.randomUUID() });
}

/** 열람이 성공한 주소의 신호 신분(openTeamPitchView 만 부른다 · 그 페이지 안에만 들어간다) */
export const issueTeamPitchSignalToken = (t: TeamPitchTicket): string => signTicket(SCOPES.signal, t);

/** 서명이 맞는 값의 주인(시간 · IP 는 보지 않음) · 꼴 밖 · 서명 틀림 · 다른 scope = null */
export function readTeamPitchTicket(token: unknown, kind: keyof typeof SCOPES = 'view'): TeamPitchTicket | null {
  if (typeof token !== 'string' || token.length > 1000) return null;
  try {
    const d = jwt.verify(token, ticketKey(), { algorithms: ['HS256'] }) as any;
    if (d?.scope !== SCOPES[kind] || typeof d.l !== 'string' || typeof d.jti !== 'string' || !Number.isFinite(d.e)) return null;
    return { userId: String(d.u ?? ''), companyId: String(d.c ?? ''), loginId: d.l, ip: String(d.ip ?? ''), exp: Number(d.e), jti: d.jti, boot: String(d.b ?? '') };
  } catch {
    return null;
  }
}

// ponytail: 쓴 주소 = 1분 안에서만 기억(프로세스 메모리 · fork 1 · 재시작 = BOOT 가 바뀌어 옛 주소는 「시간 지난 주소」). 여러 프로세스로 늘리면 저장소로.
const usedTickets = new Map<string, number>();

/** 주소 쓰기 결과 — null = 모르는 주소(꼴 밖 · 서명 틀림) · ok false = 누구 주소인지 아는 막힌 시도 */
export type TeamPitchTake = { ok: true; ticket: TeamPitchTicket } | { ok: false; why: 'other_ip' | 'reused' | 'expired'; ticket: TeamPitchTicket };

/**
 * 주소 쓰기 — 받은 IP · 처음 · 1분 안일 때만 한 번.
 * 막는 차례 = 다른 IP(주소 넘김 · 쓴 뒤 · 지난 뒤에도 같은 사유) → 이미 씀 → 시간 지남. 다른 IP 의 시도는 주소를 쓰지 않는다(본인이 열 수 있게).
 */
export function takeTeamPitchTicket(token: unknown, ip: string, now: number = Date.now()): TeamPitchTake | null {
  const t = readTeamPitchTicket(token);
  if (!t) return null;
  for (const [k, exp] of usedTickets) if (exp <= now) usedTickets.delete(k);
  if (t.ip !== normalizeIp(ip)) return { ok: false, why: 'other_ip', ticket: t };
  if (usedTickets.has(t.jti)) return { ok: false, why: 'reused', ticket: t };
  if (t.exp <= now || t.boot !== BOOT) return { ok: false, why: 'expired', ticket: t };
  usedTickets.set(t.jti, t.exp);
  return { ok: true, ticket: t };
}

/** 받은 IP 에서 다시 연 주소(새로고침 · 닫은 창 다시 열기) = 새 주소를 받아 저절로 다시 열 수 있는 막힘 */
export const isTeamPitchReopen = (kind: unknown): boolean => kind === 'expired' || kind === 'reused';

/**
 * 다시 여는 화면(★1228 금강제화 = 본 지 15분 뒤 다시 열다가 막힘) — 로그인한 브라우저면 메뉴를 누른 것과 같은 길(POST /open)로 새 주소를 받아 바꿔 연다.
 *   판정 · 기록은 그대로 서버가 다시 한다(로그인 없음 · 꺼진 업체 · 사무실 밖 = 안내만). 되풀이 = 20초에 다섯 번까지(열자마자 다시 막히는 곳에서 끝없이 돌지 않게).
 */
export const TEAM_PITCH_REOPEN_PAGE = `<!doctype html><html lang="ko"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Team 한줄로</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.6 sans-serif;color:#1c1c1e;background:#fff}p{margin:0;padding:24px;text-align:center;word-break:keep-all}</style></head><body><p id="m" role="status">페이지를 다시 여는 중이에요.</p><script>(function(){
var K='hj_team_pitch_reopen',n=Date.now(),t=null,a=[];function say(x){document.getElementById('m').textContent=x||'한줄로에 로그인한 뒤 「Team 한줄로」 메뉴를 다시 눌러 주세요.'}
try{t=localStorage.getItem('token');a=(sessionStorage.getItem(K)||'').split(',').filter(function(x){return n-x<20000})}catch(e){}
if(!t||a.length>4)return say();
try{sessionStorage.setItem(K,a.concat(n).join(','))}catch(e){return say()}
fetch('/api/team-pitch/open',{method:'POST',headers:{Authorization:'Bearer '+t}}).then(function(r){return r.json().then(function(b){if(r.ok&&typeof b.url==='string'&&b.url.indexOf(${JSON.stringify(TEAM_PITCH_VIEW_PATH)})===0)location.replace(b.url);else say(r.status===401?'':b.error)})}).catch(function(){say('페이지를 열지 못했습니다. 잠시 뒤 새로고침해 주세요.')})})();</script></body></html>`;

/** 올려 둔 페이지(없으면 null) */
export async function readTeamPitchPage(): Promise<string | null> {
  try { return await fsp.readFile(path.join(pitchDir(), TEAM_PITCH_FILE), 'utf8'); } catch { return null; }
}

/** 올려 둔 페이지의 수정 시각(없으면 null) — 관리 화면 「올린 때」 */
export async function teamPitchPageUpdatedAt(): Promise<string | null> {
  try { const st = await fsp.stat(path.join(pitchDir(), TEAM_PITCH_FILE)); return st.isFile() ? st.mtime.toISOString() : null; } catch { return null; }
}

const xmlEsc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] as string));

/**
 * 페이지 보호 스크립트 — 막은 동작마다 시도 신호(같은 종류는 3초에 한 번) · 값 = TEAM_PITCH_SIGNAL_KINDS.
 * 신호 주소 = 서버가 넣는 signalUrl + 종류 — 열람이 성공한 페이지에만 있는 신호 신분이라 로그인 상태(다른 계정 · 로그아웃)와 무관하게 연 사람에게 붙는다(Codex 1R #2 · 2R #1).
 */
const guardScript = (signalUrl: string) => `(function(){var last={},U=${JSON.stringify(signalUrl).replace(/</g, '\\u003c')};function sig(k){var n=Date.now();if(last[k]&&n-last[k]<3000)return;last[k]=n;try{fetch(U+k,{method:'POST',keepalive:true}).catch(function(){})}catch(e){}}
function stop(k){return function(e){e.preventDefault();sig(k)}}
document.addEventListener('contextmenu',stop('contextmenu'),true);document.addEventListener('copy',stop('copy'),true);document.addEventListener('cut',stop('copy'),true);document.addEventListener('dragstart',stop('drag'),true);
document.addEventListener('keydown',function(e){var c=e.code||'',m=e.ctrlKey||e.metaKey,k=null;if(m&&c==='KeyS')k='save';else if(m&&c==='KeyP')k='print';else if(m&&c==='KeyU')k='source';else if(e.key==='F12'||(m&&(e.shiftKey||e.altKey)&&(c==='KeyI'||c==='KeyJ'||c==='KeyC')))k='devtools';else if(m&&e.shiftKey&&(c==='Digit3'||c==='Digit4'||c==='Digit5'))k='capture';if(k){e.preventDefault();sig(k)}},true);
document.addEventListener('keyup',function(e){if(e.key==='PrintScreen')sig('capture')},true);addEventListener('beforeprint',function(){sig('print')})})();`;

/**
 * 페이지 보호 — 내주는 HTML 에 끼운다(올린 파일은 그대로 · 판이 바뀌어도 같은 보호).
 * 워터마크 두 겹 = 화면 전체 덮개(div) + 화면 사진 틀(.scr) · 휴대폰 틀(.vph)마다 따로(한 겹을 지워도 남고 사진만 잘라 가도 남는다) · 누름은 막지 않는다.
 * 인쇄 = 내용 대신 「인쇄할 수 없는 페이지」 안내 + 계정 · 시각 · IP · 글 선택 · 그림 끌기 막기 · 우클릭 · 저장 · 인쇄 · 소스 보기 · 복사 · 개발자 도구 키 = 막고 시도 신호.
 * 자리 = 글자 · 스크립트는 <head> 바로 뒤 · 덮개는 <body> 바로 뒤 — 18MB 가 내려오는 동안 먼저 보이는 부분부터 보호(Codex 1R #4).
 */
export function guardTeamPitchPage(html: string, w: { loginId: string; ip: string; signalUrl: string; at?: Date }): string {
  const script = `<script>${guardScript(w.signalUrl)}</script>`;
  const plain = `${w.loginId}   ${kstText(w.at ?? new Date())}   ${normalizeIp(w.ip)}`;
  const tile = (opacity: number) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='460' height='260'><text x='230' y='130' text-anchor='middle' transform='rotate(-24 230 130)' font-family='sans-serif' font-size='15' fill='#808080' fill-opacity='${opacity}'>${xmlEsc(plain)}</text></svg>`)}") repeat`;
  const cssText = (s: string) => `"${s.replace(/[\\"]/g, '\\$&').replace(/[\n\r<>]/g, ' ')}"`;
  const style = `<style>html,body{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}img,video{-webkit-user-drag:none}`
    + `.scr::after,.vph::after{content:"";position:absolute;inset:0;z-index:4;pointer-events:none;border-radius:inherit;background:${tile(0.12)}}`
    + `@media print{body>*{display:none!important}body::before{content:${cssText(`이 페이지는 인쇄할 수 없습니다.   ${plain}`)};display:block;padding:48px;font:16px/1.6 sans-serif;color:#111}}</style>`;
  const layer = `<div aria-hidden="true" style="position:fixed;inset:0;z-index:2147483647;pointer-events:none;background:${tile(0.16).replace(/"/g, '&quot;')}"></div>`;
  const head = /<head\b[^>]*>/i.exec(html);
  const withHead = head
    ? html.slice(0, head.index + head[0].length) + style + script + html.slice(head.index + head[0].length)
    : `${style}${script}${html}`;
  const body = /<body\b[^>]*>/i.exec(withHead);
  return body ? withHead.slice(0, body.index + body[0].length) + layer + withHead.slice(body.index + body[0].length) : withHead + layer;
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
  if (!access.ok) {
    // 주소를 받은 뒤 업체를 껐거나 외부 허용을 껐다 = 막힌 시도(기록 · 제한 계정이 밖이면 문자 · 페이지는 안 내준다)
    await recordTeamPitchBlocked({ kind: teamPitchRefusal(access), who: e.ticket, ip, owner, access, userAgent: e.userAgent, req: e.req });
    return null;
  }
  const page = await readTeamPitchPage();
  if (!page) return null;
  await recordTeamPitchOpen({ ...e, access, owner });
  // 신호 신분은 여기서만 발급 — 열람이 성공하고 기록까지 끝난 페이지에만 들어간다(Codex 2R #1)
  const guarded = guardTeamPitchPage(page, { loginId: e.ticket.loginId, ip, signalUrl: `${TEAM_PITCH_VIEW_PATH}${issueTeamPitchSignalToken(e.ticket)}/signal/` });
  return withPitchRecorder(guarded, { page: TEAM_PITCH_VISIT_PAGE, id: e.ticket.jti, tries: false });
}

/** 기록 · 문자의 주인 — 주소(티켓)든 로그인 사용자든 같은 칸 */
export interface TeamPitchWho { userId?: string | null; companyId?: string | null; loginId: string }

interface TeamPitchEventDetails {
  companyId: string | null; company: string; loginId: string; ip: string; owner: string; device: string;
  office: boolean; restricted: boolean; externalAllow: boolean; offHours: boolean;
}

/** 기록 한 줄의 칸 — 열람 · 막힘 · 시도가 같은 칸(제안 감시 표 한 벌) · 회사 이름은 덧붙이는 값이라 못 읽어도 빈 이름으로 기록 · 문자는 그대로(Codex 1R #1) */
async function eventDetails(who: TeamPitchWho, ip: string, owner: string, userAgent: string | undefined, access: TeamPitchAccess, at: Date): Promise<TeamPitchEventDetails> {
  let company = '';
  if (who.companyId) {
    try { company = String((await query('SELECT company_name FROM companies WHERE id = $1', [who.companyId])).rows[0]?.company_name ?? ''); }
    catch (err: any) { console.error('[team-pitch] 회사 이름 읽기 실패(빈 이름으로 기록):', err?.message); }
  }
  return {
    companyId: who.companyId ?? null, company, loginId: who.loginId, ip, owner, device: describeDevice(userAgent),
    office: access.office, restricted: access.restricted, externalAllow: access.externalAllow, offHours: isOffHours(at),
  };
}

/** 대표 문자 네 가지 — 모두 제한 계정만(다른 업체는 기록만 · Harold 1216) · 같은 사건 · 계정 · IP 는 30분에 한 번 */
type TeamPitchAlertKind = 'open' | 'other_ip' | 'outside' | 'signal';
const ALERT_TEXT: Record<TeamPitchAlertKind, { title: string; action: string }> = {
  open: { title: 'Team 제안 페이지가 사무실 밖에서 열렸습니다.', action: '외근이 아니면 슈퍼관리자 「제안 감시」에서 외부 IP 허용을 끄세요.' },
  other_ip: { title: 'Team 제안 페이지 주소가 받은 곳이 아닌 다른 IP 에서 열리려 했습니다.', action: '열리지 않았습니다. 주소를 다른 사람에게 넘겼을 수 있으니 슈퍼관리자 「제안 감시」에서 받은 IP 와 연 IP 를 확인하세요.' },
  outside: { title: '제한 계정이 사무실 밖에서 Team 제안 페이지를 열려 했습니다.', action: '열리지 않았습니다. 외근이면 슈퍼관리자 「제안 감시」에서 외부 IP 허용을 켜세요.' },
  signal: { title: 'Team 제안 페이지에서 저장, 복사, 인쇄 시도가 되풀이됐습니다.', action: '막았습니다. 슈퍼관리자 「제안 감시」에서 어떤 시도였는지 확인하세요.' },
};
function alertTeamPitch(kind: TeamPitchAlertKind, d: TeamPitchEventDetails, at: Date, extra: string[] = []): void {
  const t = ALERT_TEXT[kind];
  void sendSystemAlert({
    companyId: null,
    dedupKey: `watch:team-pitch:${kind}:${d.loginId}:${d.ip}`,
    title: `${d.offHours ? '[시간 외] ' : ''}${t.title}`,
    details: [`계정: ${d.loginId}`, `시각: ${kstText(at)}`, ...extra, `IP: ${d.ip || '-'}`, `주인: ${d.owner}`, `기기: ${d.device}`],
    action: t.action,
    cooldownMs: PITCH_ALERT_COOLDOWN_MS,
    phones: watchAlertPhones(),
  }).catch((err: any) => console.error('[team-pitch] 문자 실패(기록 · 페이지 영향 없음):', err?.message || err));
}

/** 열람 기록(회사 이름 읽기 + 감사 기록 · 실패 = 던짐) · 문자(제한 계정이 사무실 밖에서 열 때만)는 기록 뒤 따로 · 실패해도 페이지 · 기록 영향 0 */
export async function recordTeamPitchOpen(e: { ticket: TeamPitchTicket; access: TeamPitchAccess; ip: string; owner: string; userAgent?: string; req?: any }): Promise<void> {
  const at = new Date();
  const d = await eventDetails(e.ticket, normalizeIp(e.ip), e.owner, e.userAgent, e.access, at);
  const alert = d.restricted && !d.office;
  await recordAuditLogStrict({ actorUserId: e.ticket.userId, action: TEAM_PITCH_OPEN_ACTION, targetType: TEAM_PITCH_TARGET, details: { ...d, alerted: alert, visit: e.ticket.jti }, req: e.req });
  if (alert) alertTeamPitch('open', d, at);
}

/**
 * 막힌 시도 기록(던지지 않는다 · 막는 응답은 이미 정해졌다) — 문자 = 제한 계정의 다른 IP 사용 · 사무실 밖 시도.
 * issuedIp = 주소를 받은 IP(다른 IP 사용일 때 「받은 곳 · 연 곳」을 같이 남긴다).
 */
export async function recordTeamPitchBlocked(e: {
  kind: TeamPitchBlockKind; who: TeamPitchWho; ip: string; issuedIp?: string; owner?: string; access?: TeamPitchAccess; userAgent?: string; req?: any;
}): Promise<void> {
  try {
    const ip = normalizeIp(e.ip);
    const at = new Date();
    const owner = e.owner ?? await describeIpOwner(ip);
    const access = e.access ?? await teamPitchAccess({ companyId: e.who.companyId, loginId: e.who.loginId, ip });
    const d = await eventDetails(e.who, ip, owner, e.userAgent, access, at);
    const issuedIp = e.issuedIp ? normalizeIp(e.issuedIp) : '';
    const alert = d.restricted && (e.kind === 'other_ip' || e.kind === 'outside') ? e.kind : null;
    await recordAuditLog({ actorUserId: e.who.userId ?? null, action: TEAM_PITCH_BLOCKED_ACTION, targetType: TEAM_PITCH_TARGET, details: { kind: e.kind, ...d, issuedIp, alerted: !!alert }, req: e.req });
    if (alert) alertTeamPitch(alert, d, at, issuedIp ? [`받은 IP: ${issuedIp}`] : []);
  } catch (err: any) {
    console.error('[team-pitch] 막힌 시도 기록 실패:', err?.message);
  }
}

// ponytail: 제한 계정의 시도 시각(프로세스 메모리 · fork 1) — 재시작하면 세던 것이 0 부터. 여러 프로세스로 늘리면 감사 기록에서 센다.
const signalTimes = new Map<string, number[]>();

/** 페이지 안 시도 기록(던지지 않는다 · who = 그 페이지 주소의 주인 · issuedIp = 주소를 받은 IP · visit = 그 페이지의 방문 번호) — 제한 계정이 10분에 3번 이상이면 문자 */
export async function recordTeamPitchSignal(e: { kind: TeamPitchSignalKind; who: TeamPitchWho; ip: string; issuedIp?: string; visit?: string; userAgent?: string; req?: any }): Promise<void> {
  try {
    const ip = normalizeIp(e.ip);
    const at = new Date();
    const [owner, access] = await Promise.all([describeIpOwner(ip), teamPitchAccess({ companyId: e.who.companyId, loginId: e.who.loginId, ip })]);
    const d = await eventDetails(e.who, ip, owner, e.userAgent, access, at);
    let burst = 0;
    if (d.restricted) {
      const key = d.loginId.toLowerCase();
      const recent = (signalTimes.get(key) ?? []).filter((t) => at.getTime() - t < TEAM_PITCH_SIGNAL_ALERT.windowMs);
      recent.push(at.getTime());
      signalTimes.set(key, recent);
      burst = recent.length;
    }
    const alert = burst >= TEAM_PITCH_SIGNAL_ALERT.count;
    const issuedIp = e.issuedIp ? normalizeIp(e.issuedIp) : '';
    await recordAuditLog({ actorUserId: e.who.userId ?? null, action: TEAM_PITCH_SIGNAL_ACTION, targetType: TEAM_PITCH_TARGET, details: { kind: e.kind, ...d, issuedIp, alerted: alert, visit: e.visit }, req: e.req });
    if (alert) alertTeamPitch('signal', d, at, [`시도: ${TEAM_PITCH_SIGNAL_LABEL[e.kind]} 등 10분에 ${burst}번`]);
  } catch (err: any) {
    console.error('[team-pitch] 시도 기록 실패:', err?.message);
  }
}

/** 제안 감시 표의 「무엇」 글자(서버 한 곳 · 화면은 그대로 그린다) */
export const TEAM_PITCH_SIGNAL_LABEL: Record<TeamPitchSignalKind, string> = {
  contextmenu: '우클릭', save: '저장', print: '인쇄', source: '소스 보기', copy: '복사', drag: '그림 끌기', devtools: '개발자 도구', capture: '화면 캡처 키',
};
const BLOCK_LABEL: Record<TeamPitchBlockKind, string> = {
  other_ip: '다른 IP 에서 주소 사용', reused: '이미 쓴 주소', expired: '시간 지난 주소', outside: '사무실 밖', closed: '꺼진 업체',
};

export type TeamPitchEventType = 'open' | 'blocked' | 'signal';
export function teamPitchWhat(type: TeamPitchEventType, kind: string): string {
  if (type === 'open') return '열람';
  if (type === 'blocked') return `막힘 · ${BLOCK_LABEL[kind as TeamPitchBlockKind] ?? kind}`;
  return `시도 · ${TEAM_PITCH_SIGNAL_LABEL[kind as TeamPitchSignalKind] ?? kind}`;
}

/** 켠 회사 id → 이름(관리 화면) */
export async function teamPitchCompanyNames(ids: string[]): Promise<Array<{ id: string; name: string }>> {
  if (!ids.length) return [];
  const r = await query('SELECT id, company_name FROM companies WHERE id = ANY($1::uuid[]) ORDER BY company_name', [ids]);
  return r.rows.map((x: any) => ({ id: String(x.id), name: String(x.company_name ?? '') }));
}
