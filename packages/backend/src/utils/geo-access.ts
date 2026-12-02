/**
 * geo-access.ts — 국외 접근 통제 컨트롤타워 (★2026-08-19 전송자격인증 2.2)
 *
 * 인증기준이 요구하는 것
 *   "국외 IP 차단 · 화이트리스트 · VPN/프록시 통제 · 예외 승인 이력 · 모든 접근 경로(웹·관리자·API·모듈)"
 *
 * ⛔ 사람은 국가로, 기계는 등록 출발지로 판정한다
 *   `authenticate`(사람 JWT)와 SDK(`cdp_api_key`)·싱크에이전트(`api_key`)는 코드에서 이미 갈려 있다.
 *   국가 판정을 사람 로그인에만 걸면 **해외 본사를 둔 고객사의 몰 서버·사내 서버는 영향이 0**이다.
 *   기계 경로는 국가가 아니라 회사별 **등록 출발지 대역**(`access_origin_allowlist`)으로 통제하고,
 *   그 등록 행위 자체가 기준이 요구하는 "예외 승인 이력"이 된다.
 *
 * ⛔ 판정 지점은 로그인 하나다
 *   `authenticate`는 손대지 않는다 — 매 API 요청마다 판정하면 비용과 로그가 폭주하고,
 *   세션은 로그인에서 이미 걸러진다. 세션 이후 축은 접속 인계·유휴 30분·MFA가 덮는다.
 *
 * ⛔ 모르는 것을 차단으로 접지 않는다 (이 파일의 존재 이유)
 *   이 게이트는 **전 고객의 로그인을 막을 수 있다.** 대역 데이터가 비었거나, 사설 IP거나,
 *   조회가 실패하면 판정은 `unknown`이고 **통과**다. "모른다"를 차단으로 접는 순간 전 고객이 막힌다.
 *   (LESSONS_BACKEND "두 값으로 세 상태를 답하지 마라")
 *
 * ⛔ 배포만으로는 아무것도 바뀌지 않는다
 *   `GEO_BLOCK_ENFORCE_FROM` 미설정 = 미시행. 국외를 만나도 기록까지다.
 *   먼저 탐지 로그를 보고 "정상인데 걸리는 대역"을 걷어낸 뒤에 그 값을 넣는다. MFA와 같은 형태.
 */

import { query, type TxRun } from '../config/database';

export type OriginCountry = 'domestic' | 'foreign' | 'unknown';
export type OriginDecision = 'allow' | 'record' | 'block';

/**
 * 차단 시 이용자에게 나가는 안내 문구 — **이 상수가 유일한 원본이다.**
 * 로그인 응답(session-manager)과 관리자 화면 현황(geo/status)이 같은 값을 쓴다.
 * 화면에 문구를 복사해 두면 둘이 갈라지고, 심사에 내는 안내 화면이 실제와 달라진다.
 */
export const GEO_BLOCK_NOTICE =
  '국내에서만 접속할 수 있습니다. 해외에서 사용해야 한다면 담당자에게 예외 등록을 요청해주세요.';

/**
 * 시행일 스위치.
 * ⚠ 미설정 = 미시행이 기본값이다. `GEO_BLOCK_ENFORCE_FROM=2026-10-01`을 넣는 순간 시행되고,
 *   되돌리려면 그 값을 지운다. 값이 날짜가 아니면 미시행이다 — 오타로 전 고객을 막지 않는다.
 */
export function isGeoBlockEnforced(now: Date = new Date()): boolean {
  const raw = String(process.env.GEO_BLOCK_ENFORCE_FROM || '').trim();
  if (!raw) return false;
  const from = new Date(raw);
  if (Number.isNaN(from.getTime())) return false;
  return now.getTime() >= from.getTime();
}

/**
 * CIDR 한 토큰 검증 — **PG `cidr` 타입과 같은 엄격함**으로 본다. (★2026-08-27)
 *
 * ⛔ 왜 필요한가 — 정규식만으로 거르면 `115.138.27.202/0` 같은 값이 통과한다.
 *   PG는 `cidr`에 **마스크 오른쪽 비트가 남아 있으면** 거부하는데, 그 거부가 INSERT 시점에 나서
 *   트랜잭션이 롤백되고 화면에는 "등록 실패"만 남는다(어느 값이 문제인지 알 수 없다).
 *   그래서 **DELETE 앞에서**, 값을 지목해 돌려준다.
 *
 * ⚠ IPv6 호스트 비트까지 여기서 계산하지 않는다(자릿수 확장·축약 규칙을 다시 구현하면 그것이 새 결함원이다).
 *   IPv6는 형식·프리픽스 범위만 보고 최종 판정은 PG에 맡기되, 호출부가 PG 메시지를 400으로 흘린다.
 */
export function validateCidrToken(raw: string): { ok: true } | { ok: false; reason: string } {
  const v = String(raw ?? '').trim();
  const slash = v.lastIndexOf('/');
  if (slash < 0) return { ok: false, reason: '/프리픽스가 없습니다(단일 IP는 /32)' };
  const addr = v.slice(0, slash);
  const prefixRaw = v.slice(slash + 1);
  if (!/^\d{1,3}$/.test(prefixRaw)) return { ok: false, reason: '프리픽스가 숫자가 아닙니다' };
  const prefix = Number(prefixRaw);

  const isV4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(addr);
  if (isV4) {
    const octets = addr.split('.').map(Number);
    if (octets.some((o) => o > 255)) return { ok: false, reason: 'IPv4 각 자리는 255를 넘을 수 없습니다' };
    if (prefix > 32) return { ok: false, reason: 'IPv4 프리픽스는 0~32입니다' };
    const ip = ((octets[0] << 24) >>> 0) + (octets[1] << 16) + (octets[2] << 8) + octets[3];
    const mask = prefix === 0 ? 0 : (0xFFFFFFFF << (32 - prefix)) >>> 0;
    if (((ip & mask) >>> 0) !== ip) {
      // 그 주소가 실제로 속한 네트워크를 함께 알려준다 — 고쳐 넣을 값을 사람이 계산하지 않게
      const net = (ip & mask) >>> 0;
      const netStr = [net >>> 24, (net >>> 16) & 255, (net >>> 8) & 255, net & 255].join('.');
      const hint = prefix === 0 ? '0.0.0.0/0' : `${netStr}/${prefix}`;
      return { ok: false, reason: `네트워크 주소가 아닙니다(${hint} 또는 ${addr}/32 로 넣어주세요)` };
    }
    return { ok: true };
  }

  const isV6 = addr.includes(':') && /^[0-9a-fA-F:]+$/.test(addr);
  if (!isV6) return { ok: false, reason: 'IP 주소 형식이 아닙니다' };
  if (prefix > 128) return { ok: false, reason: 'IPv6 프리픽스는 0~128입니다' };
  return { ok: true };
}

/**
 * 예외 허용 만료일 검증 (★2026-10-02 전송자격인증 2.2 ③ — "허용 기간이 시스템에 기록되는가")
 *
 * 화면은 날짜(YYYY-MM-DD)만 보낸다. 비우면 기한 없음(null)이다.
 * 저장값 = 그 날짜의 끝(한국 시각 23:59:59). "10월 31일까지"라고 넣은 예외가 31일 아침에 끊기면 안 된다.
 *
 * ⛔ 왜 필요한가 — 종전 라우트는 받은 값을 검사 없이 DB에 넘겼다. 형식이 틀리면 500으로 터지고,
 *   지난 날짜가 들어가면 **등록되는 순간 이미 만료된 예외**가 대장에 생긴다(승인했는데 통과가 안 된다).
 * ⚠ `2026-02-31` 같은 값은 날짜 객체가 3월로 넘겨 받아 준다. 되돌려 적은 날짜가 입력과 같은지로 거른다.
 */
export function parseExceptionExpiry(
  raw: any,
  now: Date = new Date(),
): { ok: true; value: string | null } | { ok: false; reason: string } {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: true, value: null };
  const invalid = { ok: false as const, reason: '허용 만료일은 날짜 형식(예: 2026-12-31)으로 입력해주세요.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return invalid;
  const iso = `${s}T23:59:59+09:00`;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return invalid;
  const kstDate = new Date(t + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (kstDate !== s) return invalid;
  if (t <= now.getTime()) return { ok: false, reason: '허용 만료일은 오늘 또는 그 이후 날짜여야 합니다.' };
  return { ok: true, value: iso };
}

/** PG가 cidr 값을 거부했는가 — 호출부가 500 대신 400으로 돌려주기 위한 판정 */
export function isInvalidCidrError(err: any): boolean {
  const msg = String(err?.message || '');
  return msg.includes('invalid cidr value') || msg.includes('invalid input syntax for type cidr');
}

/** DDL 미적용 감지 — 호출부가 503 DB_MIGRATION_PENDING으로 돌려주기 위한 판정 */
export function isGeoSchemaMissing(err: any): boolean {
  const msg = String(err?.message || '');
  return (
    (msg.includes('column') && msg.includes('does not exist')) ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

/** Express가 주는 형태를 실제 IP 하나로 정리한다(`::ffff:1.2.3.4` 접두 포함) */
export function normalizeIp(raw: string | null | undefined): string | null {
  let ip = String(raw ?? '').trim();
  if (!ip) return null;
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  const isV4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every((o) => Number(o) <= 255);
  const isV6 = ip.includes(':') && /^[0-9a-fA-F:]+$/.test(ip);
  return isV4 || isV6 ? ip : null;
}

/** 사설·루프백·링크로컬 — 내부 호출과 프록시를 국외로 오판하지 않기 위한 사전 제외 */
export function isPrivateIp(raw: string | null | undefined): boolean {
  const ip = normalizeIp(raw);
  if (!ip) return false;
  if (ip === '::1' || ip.toLowerCase().startsWith('fe80:') || ip.toLowerCase().startsWith('fc') || ip.toLowerCase().startsWith('fd')) return true;
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => Number.isNaN(n))) return false;
  if (p[0] === 10 || p[0] === 127) return true;
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
  if (p[0] === 192 && p[1] === 168) return true;
  if (p[0] === 169 && p[1] === 254) return true;
  return false;
}

/** IP 글자 → 표준 꼴(IPv4 = 10진 자리 · IPv6 = URL 표준 꼴 · IPv4-mapped = IPv4) · 못 풀면 null */
function canonicalIp(s: string): string | null {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) {
    const p = s.split('.').map(Number);
    return p.every((n) => n <= 255) ? p.join('.') : null;
  }
  if (!/^[0-9a-fA-F:.]+$/.test(s) || !s.includes(':')) return null;   // 대괄호 · 영역 id · 포트 · 사용자 정보 꼴은 URL 에 넘기지 않는다
  let host: string;
  try {
    host = new URL(`http://[${s}]/`).hostname.slice(1, -1);            // hostname = `[::1]` 꼴 → 양끝 대괄호를 벗긴다
  } catch {
    return null;
  }
  const m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (!m) return host;
  const hi = parseInt(m[1], 16);
  const lo = parseInt(m[2], 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
}

/**
 * ★ 2026-10-29 싱크에이전트 키 발급 출발지(설계서 docs/2026-10-29-sync-key-origin-required-design.md §2-2) — 공인 IP 한 개만 → 표준 꼴 + CIDR.
 *
 * ⛔ 뜻으로 풀어 한 꼴로 만든 뒤 판정한다 — `normalizeIp` 는 소문자 `::ffff:` 접두만 걷어, 같은 서버를 IPv6 꼴로 적으면
 *   요청(IPv4 꼴)과 다른 계열로 등록돼 등록 뒤에도 403 이고, 확장형 루프백(`0:0:0:0:0:0:0:1`)은 사설 판정을 지나간다(Codex 설계 1R).
 *   `normalizeIp` · `isPrivateIp` 자체는 바꾸지 않는다(로그인 · 기계 판정이 같이 쓴다).
 */
export function parseAgentOriginIp(raw: unknown): { ok: true; ip: string; cidr: string } | { ok: false; reason: string } {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: false, reason: '설치 서버의 공인 IP를 입력해주세요.' };
  if (s.includes('/')) return { ok: false, reason: 'IP 하나만 입력해주세요. 대역은 국외 접근 통제 화면에서 등록합니다.' };
  const ip = canonicalIp(s);
  if (!ip || ip === '::') return { ok: false, reason: 'IP 주소 형식이 아닙니다.' };
  // ipconfig 의 192.168 · 10 주소를 넣는 실수가 가장 흔하다 — 등록해도 서버가 보는 주소가 아니다
  if (isPrivateIp(ip)) return { ok: false, reason: '사설 주소입니다. 설치 서버가 밖으로 나갈 때 쓰는 공인 IP를 입력해주세요.' };
  return { ok: true, ip, cidr: ip.includes(':') ? `${ip}/128` : `${ip}/32` };
}

/**
 * ★ 2026-10-29 출발지 예외 행 하나 — 국외 접근 통제 등록 라우트와 싱크 키 발급 CT 가 같이 쓴다(INSERT 한 벌 · 뿌리 R1 · R29).
 * 문장 = 옛 `routes/admin.ts` 예외 등록 INSERT 그대로. 실행자(`run`)를 받아 트랜잭션 안에서도 쓴다. 돌려주는 값 = 새 행 id.
 */
export async function insertOriginException(
  run: TxRun,
  row: { scope: string; companyId: string | null; userId: string | null; cidr: string; reason: string; approvedBy: string | null; expiresAt: string | null },
): Promise<string> {
  const r = await run(
    `INSERT INTO access_origin_allowlist
       (id, scope, company_id, user_id, cidr, reason, approved_by, approved_at, expires_at, is_active, created_at)
     VALUES (gen_random_uuid(), $1, $2::uuid, $3::uuid, $4::cidr, $5, $6::uuid, NOW(), $7, true, NOW())
     RETURNING id`,
    [row.scope, row.companyId, row.userId, row.cidr, row.reason.slice(0, 500), row.approvedBy, row.expiresAt]
  );
  return String(r.rows[0].id);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ★ 2026-10-07 예외 승인 대상 해석 — UUID 그대로 · 아니면 계정은 로그인 아이디, 고객사는 회사 이름(정확히 일치)으로 찾는다.
 *   0건 · 여러 건이면 무엇이 문제인지 돌려준다(옛: 글자를 그대로 uuid 로 넣다가 500 「접근 예외 등록 실패」).
 */
export async function resolveExceptionTarget(
  kind: 'user' | 'company', raw: unknown,
): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const v = String(raw || '').trim();
  if (!v) return { ok: false, reason: kind === 'user' ? '대상 계정을 입력해주세요.' : '대상 고객사를 입력해주세요.' };
  const r = UUID_RE.test(v)
    ? await query(kind === 'user' ? `SELECT id FROM users WHERE id = $1::uuid` : `SELECT id FROM companies WHERE id = $1::uuid`, [v])
    : await query(kind === 'user' ? `SELECT id FROM users WHERE login_id = $1 LIMIT 2` : `SELECT id FROM companies WHERE company_name = $1 LIMIT 2`, [v]);
  if (r.rows.length === 0) return { ok: false, reason: kind === 'user' ? `「${v}」 계정을 찾지 못했습니다.` : `「${v}」 고객사를 찾지 못했습니다.` };
  if (r.rows.length > 1) return { ok: false, reason: `「${v}」와 같은 ${kind === 'user' ? '아이디' : '이름'}가 여러 개입니다. UUID로 입력해주세요.` };
  return { ok: true, id: String(r.rows[0].id) };
}

/** 대역 보유 여부 캐시 — 비어 있으면 판정 자체를 하지 않는다(매 로그인 COUNT를 피한다) */
const HAS_DATA_TTL_MS = 300_000;
let hasDataCache: { value: boolean; expires: number } | null = null;

export function invalidateGeoCache(): void {
  hasDataCache = null;
}

async function hasCidrData(): Promise<boolean> {
  if (hasDataCache && hasDataCache.expires > Date.now()) return hasDataCache.value;
  const r = await query(`SELECT COUNT(*)::int AS n FROM geo_allow_cidrs`);
  const value = Number(r.rows[0]?.n || 0) > 0;
  hasDataCache = { value, expires: Date.now() + HAS_DATA_TTL_MS };
  return value;
}

/**
 * 이 IP가 국내인가.
 * ⚠ 실패·미적재·사설 IP는 전부 `unknown`이다 — 통과시킨다.
 */
export async function classifyOrigin(ip: string | null | undefined): Promise<OriginCountry> {
  const addr = normalizeIp(ip);
  if (!addr) return 'unknown';
  if (isPrivateIp(addr)) return 'unknown';

  try {
    // 대역이 하나도 없으면 판정 근거가 없다 — 이때 foreign으로 단정하면 전 고객이 막힌다
    if (!(await hasCidrData())) return 'unknown';
    const r = await query(
      `SELECT 1 AS ok FROM geo_allow_cidrs WHERE $1::inet <<= cidr LIMIT 1`,
      [addr]
    );
    return r.rows.length > 0 ? 'domestic' : 'foreign';
  } catch (err: any) {
    console.error('[geo-access] 대역 조회 실패 — 판정을 포기하고 통과시킨다:', err?.message || err);
    return 'unknown';
  }
}

/**
 * 예외 승인 조회 — 세 값이다.
 *
 * ⛔ ★0819 Codex 정정 — 조회 실패를 `true`로 접으면 **승인 행이 없는데도 `exempted=true`로 기록**된다.
 *   감사 기록이 거짓이 되면 심사에 낼 근거가 무너진다. 실패는 `indeterminate`로 구분한다
 *   (통과는 시키되 "예외로 통과했다"고 적지 않는다).
 *
 * ⛔ scope와 대상 ID를 **함께** 건다 — 종전에는 OR로 흩어져 있어, `scope='user'` 행에 `company_id`가
 *   실려 있으면 그 회사 전원이 한 사람의 예외를 공유했다.
 */
export type ExceptionLookup = 'exempt' | 'none' | 'indeterminate';

export async function hasOriginException(params: {
  ip: string;
  userId?: string | null;
  companyId?: string | null;
  scopes?: string[];
}): Promise<ExceptionLookup> {
  const addr = normalizeIp(params.ip);
  if (!addr) return 'none';
  const scopes = params.scopes && params.scopes.length > 0 ? params.scopes : ['user', 'global'];
  try {
    const r = await query(
      `SELECT 1 AS ok
         FROM access_origin_allowlist
        WHERE is_active = true
          AND (expires_at IS NULL OR expires_at > NOW())
          AND scope = ANY($1::text[])
          AND $2::inet <<= cidr
          AND (
                (scope = 'global'      AND user_id IS NULL AND company_id IS NULL)
             OR (scope = 'user'        AND user_id    = $3::uuid)
             OR (scope IN ('company_api','company_agent','company_plugin') AND company_id = $4::uuid)
          )
        LIMIT 1`,
      [scopes, addr, params.userId || null, params.companyId || null]
    );
    return r.rows.length > 0 ? 'exempt' : 'none';
  } catch (err: any) {
    // 통과는 시키되 예외로 기록하지 않는다
    console.error('[geo-access] 예외 조회 실패 — 통과시키되 예외로 기록하지 않는다:', err?.message || err);
    return 'indeterminate';
  }
}

export interface OriginVerdict {
  country: OriginCountry;
  decision: OriginDecision;
  /** 예외 승인으로 통과했는가 — 감사 기록에 남긴다. 조회 실패는 여기 false다 */
  exempted: boolean;
  /** 예외 조회가 실패해 판정하지 못했는가 — 감사 기록에 구분해 남긴다 */
  exceptionUnknown: boolean;
  ip: string | null;
}

/**
 * 로그인 시 접근 출발지 판정.
 *
 * `block`은 **국외로 확정** + **예외 없음** + **시행일 이후**, 셋이 모두 참일 때만 나온다.
 * 그 밖은 전부 통과이고, 국외였다면 `record`로 흔적만 남긴다.
 */
export async function evaluateLoginOrigin(params: {
  ip: string | null | undefined;
  userId?: string | null;
  companyId?: string | null;
  now?: Date;
}): Promise<OriginVerdict> {
  const addr = normalizeIp(params.ip);
  const country = await classifyOrigin(addr);
  if (country !== 'foreign') {
    return { country, decision: 'allow', exempted: false, exceptionUnknown: false, ip: addr };
  }

  const lookup = await hasOriginException({
    ip: addr as string,
    userId: params.userId,
    companyId: params.companyId,
    scopes: ['user', 'global'],
  });
  if (lookup === 'exempt') {
    return { country, decision: 'allow', exempted: true, exceptionUnknown: false, ip: addr };
  }
  if (lookup === 'indeterminate') {
    // 판정하지 못한 것을 차단 근거로 쓰지 않는다. 다만 예외로 통과했다고 적지도 않는다
    return { country, decision: 'record', exempted: false, exceptionUnknown: true, ip: addr };
  }

  // 시행 전에는 기록까지다 — 먼저 무엇이 걸리는지 보고 대역을 다듬는다
  return {
    country,
    decision: isGeoBlockEnforced(params.now) ? 'block' : 'record',
    exempted: false,
    exceptionUnknown: false,
    ip: addr,
  };
}

/**
 * ★ 2026-12-02 사람 로그인 출발지 관문 — 판정 + 국외 감사 줄 한 벌(`session-manager.ts` rotateUserSession 424 ~ 450줄을 글자 그대로 옮김).
 *   세션을 만드는 함수(rotateUserSession)와 Team 다리 로그인의 「통과」 자리(`utils/team-login.ts` finishForTeam)가 같은 함수를 부른다
 *   (team-hanjullo docs/design.md §24-2 의 10). 감사 줄 실패는 삼킨다(옛 자리 그대로).
 */
export async function checkLoginOrigin(params: {
  ip: string | null | undefined;
  userAgent: string;
  userId: string;
  companyId: string | null;
  appSource: string;
}): Promise<{ status: 'ok' } | { status: 'geo_blocked'; message: string }> {
  const origin = await evaluateLoginOrigin({
    ip: params.ip,
    userId: params.userId,
    companyId: params.companyId ?? null,
  });
  if (origin.country === 'foreign') {
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, target_id, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, $2, 'user', $1, $3, $4, $5, NOW())`,
      [
        params.userId,
        origin.decision === 'block' ? 'foreign_access_blocked' : 'foreign_access_detected',
        JSON.stringify({
          appSource: params.appSource,
          exempted: origin.exempted,
          exceptionUnknown: origin.exceptionUnknown,
        }),
        params.ip, params.userAgent,
      ]
    ).catch(() => {});
    if (origin.decision === 'block') {
      return {
        status: 'geo_blocked',
        message: GEO_BLOCK_NOTICE,
      };
    }
  }
  return { status: 'ok' };
}

/**
 * 기계 경로(SDK · 싱크에이전트) 출발지 판정.
 *
 * ⛔ 국가로 막지 않는다 — 해외에 본사를 둔 고객사의 연동 서버가 정상 업무다.
 *   회사별로 **등록된 출발지 대역**에 드는지만 본다.
 * ⛔ 시행 스위치가 사람 경로와 **다르다**(`ORIGIN_ALLOWLIST_ENFORCE_FROM`).
 *   같은 날 켜면 수집·발송이 함께 멈춘다. 등록 대역을 다 걷은 뒤에 따로 연다.
 */
export function isOriginAllowlistEnforced(now: Date = new Date()): boolean {
  const raw = String(process.env.ORIGIN_ALLOWLIST_ENFORCE_FROM || '').trim();
  if (!raw) return false;
  const from = new Date(raw);
  if (Number.isNaN(from.getTime())) return false;
  return now.getTime() >= from.getTime();
}

/** 기계 경로 출발지 범위 — 회사 API(전권 키) · 사내 에이전트 · 플러그인 키(★1028 K8 · 몰 하나 · 회원 토큰 발급만) */
export type MachineOriginScope = 'company_api' | 'company_agent' | 'company_plugin';

/** 그 회사가 플러그인 키 범위 출발지를 등록했는가(조회 실패 = 거짓 = 기록만 · 통제 장치 오류로 회원 식별을 끊지 않는다) */
async function hasCompanyPluginOrigins(companyId: string): Promise<boolean> {
  try {
    const r = await query(
      `SELECT 1 FROM access_origin_allowlist
        WHERE is_active = true AND (expires_at IS NULL OR expires_at > NOW()) AND scope = 'company_plugin' AND company_id = $1::uuid
        LIMIT 1`,
      [companyId],
    );
    return r.rows.length > 0;
  } catch {
    return false;
  }
}

export async function evaluateMachineOrigin(params: {
  ip: string | null | undefined;
  companyId: string;
  scope: MachineOriginScope;
  now?: Date;
}): Promise<{ decision: OriginDecision; registered: boolean; ip: string | null }> {
  const addr = normalizeIp(params.ip);
  // 판정할 수 없으면 통과 — 사설 IP·프록시 뒤 호출을 막지 않는다
  if (!addr || isPrivateIp(addr)) return { decision: 'allow', registered: false, ip: addr };

  const lookup = await hasOriginException({
    ip: addr,
    companyId: params.companyId,
    scopes: [params.scope, 'global'],
  });
  if (lookup === 'exempt') return { decision: 'allow', registered: true, ip: addr };
  if (lookup === 'indeterminate') return { decision: 'record', registered: false, ip: addr };
  // ★ 2026-10-28 자사몰 대비 K8 — 플러그인 키 범위는 기본 「기록만」 · 고객사가 그 범위 출발지를 하나라도 등록하면 그 회사만 차단(시행 스위치와 따로)
  if (params.scope === 'company_plugin') {
    return { decision: (await hasCompanyPluginOrigins(params.companyId)) ? 'block' : 'record', registered: false, ip: addr };
  }

  return {
    decision: isOriginAllowlistEnforced(params.now) ? 'block' : 'record',
    registered: false,
    ip: addr,
  };
}

/**
 * 기계 경로 출발지 통제 (전송자격인증 2.2) — SDK · 싱크에이전트 공통.
 *
 * ⛔ 국가로 막지 않는다. 회사별로 **등록된 출발지 대역**에 드는지만 본다 —
 *   해외에 본사를 둔 고객사의 연동 서버가 정상 업무이기 때문이다.
 * ⛔ 시행 스위치가 사람 경로와 다르다(`ORIGIN_ALLOWLIST_ENFORCE_FROM`).
 *   미설정이면 **기록만** 한다. 사람 로그인과 같은 날 켜면 수집·발송이 함께 멈춘다.
 */
/**
 * 미시행(record) 상태의 기록 축약 — 같은 (회사, 범위, IP)는 1시간에 한 번만 남긴다.
 *
 * ⛔ 이게 없으면 배포 즉시 감사 로그가 폭주한다 — 예외 테이블이 비어 있는 동안
 *   CDP 13경로·싱크에이전트 13경로의 **모든 호출**이 `record`로 떨어지고, 하트비트는 주기적이다.
 *   등록할 대역을 걷어내는 데는 조합당 1건이면 충분하다.
 */
const RECORD_DEDUPE_MS = 3_600_000;
const recordSeen = new Map<string, number>();
function shouldRecordOnce(key: string): boolean {
  const now = Date.now();
  const prev = recordSeen.get(key);
  if (prev && now - prev < RECORD_DEDUPE_MS) return false;
  if (recordSeen.size > 5000) recordSeen.clear();   // 무한 증식 방지
  recordSeen.set(key, now);
  return true;
}

export async function guardMachineOrigin(
  req: any, res: any, companyId: string, scope: MachineOriginScope,
): Promise<boolean> {
  try {
    const v = await evaluateMachineOrigin({ ip: req.ip, companyId, scope });
    if (v.decision === 'allow') return true;
    // 차단은 매번 남긴다. 기록만 하는 단계는 조합당 1시간에 한 번
    if (v.decision === 'record' && !shouldRecordOnce(`${companyId}|${scope}|${v.ip}`)) return true;
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, target_id, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), NULL, $1, 'company', $2::uuid, $3, $4, $5, NOW())`,
      [
        v.decision === 'block' ? 'machine_origin_blocked' : 'machine_origin_detected',
        companyId,
        JSON.stringify({ scope, registered: v.registered }),
        req.ip, req.headers['user-agent'] || '',
      ]
    ).catch(() => {});
    if (v.decision === 'block') {
      res.status(403).json({
        error: '등록되지 않은 출발지입니다. 담당자에게 접근 출발지 등록을 요청해주세요.',
        code: 'ORIGIN_NOT_ALLOWED',
      });
      return false;
    }
    return true;
  } catch (err: any) {
    // 통제 장치 오류로 연동을 끊지 않는다
    console.error('[geo-access] 기계 경로 판정 실패 — 통과시킨다:', err?.message || err);
    return true;
  }
}

/**
 * 사람 경로 **선차단** — 인증 부작용(문자 발송·잠금·세션 폐기)이 일어나기 전에 막는다.
 *
 * ⛔ 왜 세션 게이트만으로 부족한가 (★0819 Codex 2R)
 *   비밀번호가 맞는 국외 호출자는 세션 게이트에 닿기 전에 이미 **MFA 문자를 받고**,
 *   오답 5회로 **계정을 잠그고 남의 세션을 무효화**할 수 있었다. 차단은 그 앞이어야 한다.
 *
 * ⛔ 막을 때만 기록한다 — 통과시키면 뒤의 세션 게이트가 기록하므로 여기서 적으면 두 줄이 된다.
 *
 * @returns 계속 진행해도 되면 true. false면 이미 403을 썼다.
 */
export async function guardHumanOriginEarly(
  req: any, res: any, userId: string, companyId?: string | null,
): Promise<boolean> {
  try {
    const v = await evaluateLoginOrigin({ ip: req.ip, userId, companyId: companyId ?? null });
    if (v.decision !== 'block') return true;
    await query(
      `INSERT INTO audit_logs (id, user_id, action, target_type, target_id, details, ip_address, user_agent, created_at)
       VALUES (gen_random_uuid(), $1, 'foreign_access_blocked', 'user', $1, $2, $3, $4, NOW())`,
      [userId, JSON.stringify({ stage: 'pre_auth_effect' }), req.ip, req.headers['user-agent'] || '']
    ).catch(() => {});
    res.status(403).json({ error: GEO_BLOCK_NOTICE });
    return false;
  } catch (err: any) {
    console.error('[geo-access] 선차단 판정 실패 — 통과시킨다:', err?.message || err);
    return true;
  }
}
