/**
 * 발신번호 → 비토엔진 허용 발신번호 거울(★ 2026-11-24 · B-1124-3 · 설계서 docs/2026-11-24-callback-bito-sync-design.md §3)
 *
 * 한줄로 = 진실 한 곳. 비토 관리 API 가 60초마다 V 발송ID 회사의 등록 번호를 당겨 가 「넣기만」 하고(지우기 · 끄기 0),
 * 번호마다 결과를 돌려준다. 이 파일 = V 판정 · 목록 · 입구 인증 · 결과 저장 · 화면 상태 판정 한 곳(라우트는 부르기만).
 * ⛔ 번호 집합은 다시 만들지 않는다 = 한줄로 회사 단위 판정 getRegisteredCallbackSet(companyId) 그대로(원장 ∪ 발신번호 표 · 저장 원문 규격).
 */
import pool, { query, withTransaction, type TxRun } from '../config/database';
import { getRegisteredCallbackSet, registeredDigits } from './callback-filter';
import { parseAgentLedgerFields } from './pay-stats';
import { recordAuditLogStrict } from './audit-log';
import { parseIpAllowlist, isIpAllowed } from './ip-allowlist';
import { timingSafeEqualUtf8 } from './secret-hash';

/** 비토엔진 업체 = 한줄로 발송ID 가 V 로 시작(2026-08-20 Harold 접두 V 확정 · 비토 발급 규칙 /^V\d{4}$/ 보다 넓게 받아 비토가 거른다) */
export function isBitoAgentSendId(id: unknown): boolean {
  return typeof id === 'string' && /^V[0-9]+$/.test(id);
}

/** 결과가 이 시간보다 오래되면 「확인 지연」(비토 회차 60초 · 결과 POST 실패가 이어지면 여기서 드러난다) */
export const BITO_SYNC_STALE_MS = 5 * 60 * 1000;

/** 비토가 돌려주는 번호 결과(설계 §3 비토 2 · 3 · 4 · 5) · 앞일수록 나쁘다(한 번호 · 여러 V = 가장 나쁜 것) */
export const BITO_SYNC_OUTCOMES = [
  'mapping_conflict', 'sync_error', 'unmapped', 'agent_inactive', 'customer_inactive', 'invalid',
  'manual_blocked', 'blocked_in_bito', 'manual_ok', 'registered',
] as const;
export type BitoSyncOutcome = (typeof BITO_SYNC_OUTCOMES)[number];

export interface BitoSenderCompany { companyId: string; agentSendIds: string[]; numbers: string[] }

/** 회사 → V 발송ID 목록(판정 = isBitoAgentSendId 한 곳) · companyIds 가 있으면 그 회사들만 */
export async function loadBitoAgentIds(companyIds?: string[]): Promise<Map<string, string[]>> {
  const r = companyIds
    ? await query(`SELECT company_id, agent_send_id FROM company_agent_ids WHERE company_id = ANY($1::uuid[]) ORDER BY company_id, agent_send_id`, [companyIds])
    : await query(`SELECT company_id, agent_send_id FROM company_agent_ids ORDER BY company_id, agent_send_id`);
  const out = new Map<string, string[]>();
  for (const row of r.rows as any[]) {
    if (!isBitoAgentSendId(row.agent_send_id)) continue;
    const k = String(row.company_id);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(String(row.agent_send_id));
  }
  return out;
}

export interface BitoBindCandidate { agentSendId: string; custName: string }

/**
 * (순수 · ★ 2026-12-13 설계서 docs/2026-12-13-bito-console-followups-design.md C · 서수란 T1 둘째 문장) 묶기 후보 =
 * 발급명 원장(getAgentCustNameMap · 게이트웨이가 「보고함」 V 를 주기마다 올림)의 V 중 어느 회사에도 묶이지 않은 것(bound = loadBitoAgentIds) ·
 * 번호 큰 것(최근 발급) 먼저. 원장 행은 지우지 않으므로 지운 Agent 의 V 도 남는다(게이트웨이는 지운 번호를 다시 주지 않아 묶어도 새 발송 없음 · 이름으로 가린다).
 */
export function bitoBindCandidates(nameMap: Map<string, string>, bound: Map<string, string[]>): BitoBindCandidate[] {
  const taken = new Set([...bound.values()].flat());
  return [...nameMap]
    .filter(([id]) => isBitoAgentSendId(id) && !taken.has(id))
    .map(([agentSendId, custName]) => ({ agentSendId, custName }))
    .sort((a, b) => Number(b.agentSendId.slice(1)) - Number(a.agentSendId.slice(1)));
}

/** 비토가 당겨 가는 목록 = V 회사 전부(번호 0 인 회사도) · 번호 = 한줄로 회사 단위 판정 집합(숫자) */
export async function listBitoSenderCompanies(): Promise<BitoSenderCompany[]> {
  const out: BitoSenderCompany[] = [];
  for (const [companyId, agentSendIds] of await loadBitoAgentIds()) {
    out.push({ companyId, agentSendIds, numbers: [...(await getRegisteredCallbackSet(companyId))].sort() });
  }
  return out;
}

/** 입구 판정 = 토큰 ENV 없음 503(꺼짐이 기본) · 출발지 밖 403 · 토큰 틀림 401(내부 경보 입구와 같은 CT) */
export function checkBitoSyncCaller(token: unknown, ip: string | null | undefined, env: NodeJS.ProcessEnv = process.env): { ok: true } | { ok: false; status: 401 | 403 | 503 } {
  const want = String(env.BITO_SENDER_SYNC_TOKEN || '');
  if (!want) return { ok: false, status: 503 };
  if (!isIpAllowed(ip, parseIpAllowlist(env.BITO_SENDER_SYNC_IPS))) return { ok: false, status: 403 };
  if (typeof token !== 'string' || !timingSafeEqualUtf8(token, want)) return { ok: false, status: 401 };
  return { ok: true };
}

export interface BitoSyncResult { companyId: string; phone: string; agentSendId: string; customerId: number | null; outcome: BitoSyncOutcome; reason: string | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** (순수) 결과 POST 몸통 검사 · 틀린 꼴 = null(400) */
export function parseBitoSyncResults(body: any): { roundAt: Date; results: BitoSyncResult[] } | null {
  const roundAt = new Date(String(body?.roundAt ?? ''));
  if (!Number.isFinite(roundAt.getTime())) return null;
  if (roundAt.getTime() > Date.now() + 5 * 60 * 1000) return null;   // 앞날 회차 = 저장 기준을 밀어 올려 뒤 회차를 막는다
  if (!Array.isArray(body?.results) || body.results.length > 100_000) return null;
  const results: BitoSyncResult[] = [];
  for (const r of body.results) {
    const outcome = String(r?.outcome ?? '') as BitoSyncOutcome;
    if (!UUID.test(String(r?.companyId ?? '')) || !/^[0-9]{8,20}$/.test(String(r?.phone ?? ''))
      || !isBitoAgentSendId(r?.agentSendId) || !BITO_SYNC_OUTCOMES.includes(outcome)) return null;
    const customerId = r?.customerId == null ? null : Number(r.customerId);
    if (customerId !== null && !Number.isInteger(customerId)) return null;
    results.push({ companyId: String(r.companyId), phone: String(r.phone), agentSendId: String(r.agentSendId), customerId, outcome, reason: r?.reason == null ? null : String(r.reason).slice(0, 500) });
  }
  return { roundAt, results };
}

/**
 * 결과 저장 = 한 트랜잭션 · 마지막으로 받은 회차 한 행을 잠그고 그보다 새 회차만(빈 회차도 회차 시각은 올린다 · 같은 회차 재전송 = stale)
 *   늦게 닿은 옛 회차 = 저장 0(설계 5R #2) · 지우기 0(넣기만 · 옛 번호 결과는 화면이 찾지 않는다).
 */
export async function saveBitoSyncResults(roundAt: Date, results: BitoSyncResult[]): Promise<'saved' | 'stale'> {
  const client = await pool.connect();
  let done = false;
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO bito_sender_sync_round (id, round_at) VALUES (1, '-infinity') ON CONFLICT (id) DO NOTHING`);
    // 비교 · 올림 = UPDATE 한 문장(행 잠금 · 동시 POST 는 뒤 쪽이 앞 쪽 커밋 뒤 조건을 다시 본다)
    const up = await client.query(`UPDATE bito_sender_sync_round SET round_at = $1 WHERE id = 1 AND round_at < $1`, [roundAt]);
    if ((up.rowCount || 0) === 0) {
      await client.query('ROLLBACK'); done = true;
      return 'stale';
    }
    if (results.length > 0) {
      await client.query(
        `INSERT INTO bito_sender_sync (company_id, phone, agent_send_id, customer_id, outcome, reason, round_at)
         SELECT c, p, a, cu, o, r, $7 FROM unnest($1::uuid[], $2::text[], $3::text[], $4::int[], $5::text[], $6::text[]) AS x(c, p, a, cu, o, r)
         ON CONFLICT (company_id, phone, agent_send_id) DO UPDATE
           SET customer_id = EXCLUDED.customer_id, outcome = EXCLUDED.outcome, reason = EXCLUDED.reason,
               round_at = EXCLUDED.round_at, saved_at = NOW()`,
        [results.map((x) => x.companyId), results.map((x) => x.phone), results.map((x) => x.agentSendId),
          results.map((x) => x.customerId), results.map((x) => x.outcome), results.map((x) => x.reason), roundAt],
      );
    }
    await client.query('COMMIT'); done = true;
    return 'saved';
  } finally {
    if (!done) await client.query('ROLLBACK').catch(() => { /* 원 오류 우선 */ });
    client.release();
  }
}

export type BitoSyncStatus = BitoSyncOutcome | 'checking' | 'delayed';
export interface BitoSyncView {
  status: BitoSyncStatus;
  /** 상태를 정한 V 결과 중 가장 오래된 확인 시각(없으면 null) */
  checkedAt: string | null;
  perV: Array<{ agentSendId: string; outcome: BitoSyncOutcome | null; reason: string | null; roundAt: string | null }>;
  /** 이 번호에 대해 말할 수 없어 상태에서 뺀 V 발송ID(배지 아래 따로 보인다) */
  aside: string[];
}

/** V 자체의 문제(비토에 없음 · 그 Agent 만 꺼짐) = 번호가 등록됐는지는 말하지 못한다. 번호는 비토에서 고객사 단위로 등록된다. */
const V_ONLY_OUTCOMES: ReadonlySet<BitoSyncOutcome | null> = new Set<BitoSyncOutcome | null>(['unmapped', 'agent_inactive']);

/**
 * (순수) 한 번호의 화면 상태 = **지금 이어진 V(connectedV) 결과만**(끊긴 V 의 옛 행은 쓰지 않는다 · 설계 6R #1)
 *   결과 빠진 V 있음 = checking · 하나라도 5분 넘음 = delayed · 아니면 가장 나쁜 결과(BITO_SYNC_OUTCOMES 순서).
 *   ★ 2026-12-24 C208(브이패스 = V0022 등록됨 · V0027 비토에 없음 → 「비토 연결 없음」으로 보임): 번호 결과를 말하는 V 가 하나라도 있으면
 *   V 자체의 문제(V_ONLY_OUTCOMES)는 상태에서 빼고 aside 로 따로 알린다. 전부 그런 V 뿐이면 그 상태 그대로.
 */
export function bitoSyncStatusOf(rows: Array<{ agent_send_id: string; outcome: string; reason: string | null; round_at: Date | string }>, connectedV: string[], now: Date = new Date()): BitoSyncView {
  const perV = connectedV.map((v) => {
    const r = rows.find((x) => x.agent_send_id === v);
    return { agentSendId: v, outcome: (r?.outcome as BitoSyncOutcome) ?? null, reason: r?.reason ?? null, roundAt: r ? new Date(r.round_at).toISOString() : null };
  });
  const answering = perV.filter((p) => !V_ONLY_OUTCOMES.has(p.outcome));
  const judged = answering.some((p) => p.outcome) ? answering : perV;
  const aside = perV.filter((p) => !judged.includes(p)).map((p) => p.agentSendId);
  const times = judged.filter((p) => p.roundAt).map((p) => new Date(p.roundAt!).getTime());
  const checkedAt = times.length ? new Date(Math.min(...times)).toISOString() : null;
  if (judged.length === 0 || judged.some((p) => !p.outcome)) return { status: 'checking', checkedAt, perV, aside };
  if (times.some((t) => now.getTime() - t > BITO_SYNC_STALE_MS)) return { status: 'delayed', checkedAt, perV, aside };
  const rank = (o: BitoSyncOutcome | null) => (o ? BITO_SYNC_OUTCOMES.indexOf(o) : -1);
  const worst = judged.reduce((a, b) => (rank(b.outcome) < rank(a.outcome) ? b : a));
  return { status: worst.outcome as BitoSyncOutcome, checkedAt, perV, aside };
}

/**
 * 화면용 = 번호 행마다 비토 상태(V 회사 번호만 · 표가 없으면 빈 지도 = 지금 화면 그대로 · 목록을 막지 않는다).
 *   번호 찾기 = 지금 번호의 숫자(규격 판정 CT registeredDigits 와 같은 숫자) · 규격 위반 번호 = 한줄로가 보내지 않으니 invalid.
 */
export async function loadBitoSyncViews(rows: Array<{ id: string; company_id: string | null; phone: string }>, now: Date = new Date()): Promise<Map<string, BitoSyncView>> {
  const out = new Map<string, BitoSyncView>();
  const companyIds = [...new Set(rows.map((r) => r.company_id).filter((v): v is string => !!v))];
  if (companyIds.length === 0) return out;
  const vMap = await loadBitoAgentIds(companyIds);
  if (vMap.size === 0) return out;
  let saved: any[];
  try {
    saved = (await query(
      `SELECT company_id, phone, agent_send_id, outcome, reason, round_at FROM bito_sender_sync WHERE company_id = ANY($1::uuid[])`,
      [[...vMap.keys()]],
    )).rows;
  } catch (err: any) {
    if (err?.code === '42P01') return out;   // DDL-1 전 = 칸 없음(지금 화면 그대로)
    throw err;
  }
  const byKey = new Map<string, any[]>();
  for (const s of saved) {
    const k = `${s.company_id}|${s.phone}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(s);
  }
  for (const r of rows) {
    const vs = r.company_id ? vMap.get(r.company_id) : undefined;
    if (!vs) continue;
    const digits = [...registeredDigits([r.phone])][0];
    if (!digits) {
      out.set(r.id, { status: 'invalid', checkedAt: null, perV: vs.map((v) => ({ agentSendId: v, outcome: 'invalid', reason: '한줄로 발신번호 규격 위반', roundAt: null })), aside: [] });
      continue;
    }
    out.set(r.id, bitoSyncStatusOf(byKey.get(`${r.company_id}|${digits}`) || [], vs, now));
  }
  return out;
}

/** 이 회사가 비토엔진 업체인가(승인 창 · 승인 완료 안내 한 줄) */
export async function isBitoCompany(companyId: string | null | undefined): Promise<boolean> {
  if (!companyId) return false;
  return (await loadBitoAgentIds([companyId])).size > 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// ★ 2026-12-14 C188 같은 게이트웨이 고객사 V 자동 묶음(서수란 「매핑 ID 자동 증가」 재오픈 ·
//   설계서 docs/2026-12-14-bito-console-reopen-design.md §2 B3 · B4).
//   게이트웨이 발신번호 거울 일꾼이 회차 끝에 「V 가 둘 이상인 고객사마다 V 목록」을 보낸다.
//   묶을지 정하는 곳 = planBitoAutoBind 하나 · 쓰기 = autoBindBitoAgentGroups 하나 · 손 해제 = unbindCompanyAgentId(기록이 결정 원장).
// ─────────────────────────────────────────────────────────────────────────────

export interface BitoAgentGroup { customer: string; agentSendIds: string[] }

/** (순수) 묶음 POST 몸통 · 틀린 꼴 = null(400) · 고객사 코드 1 ~ 32자 · V 2 ~ 1000개(그룹 안 중복 0 · 두 그룹에 같은 V 0) */
export function parseBitoAgentGroups(body: any): BitoAgentGroup[] | null {
  if (!Array.isArray(body?.groups) || body.groups.length > 10_000) return null;
  const seen = new Set<string>();
  const out: BitoAgentGroup[] = [];
  for (const g of body.groups) {
    const customer = g?.customer;
    if (typeof customer !== 'string' || customer.length < 1 || customer.length > 32 || /[\u0000-\u001f\u007f]/.test(customer)) return null;
    const vs = g?.agentSendIds;
    if (!Array.isArray(vs) || vs.length < 2 || vs.length > 1000) return null;
    for (const v of vs) {
      if (!isBitoAgentSendId(v) || seen.has(v)) return null;
      seen.add(v);
    }
    out.push({ customer, agentSendIds: [...vs] });
  }
  return out;
}

export type BitoAutoBindPlan =
  | { action: 'none' }
  | { action: 'skip'; reason: 'unbound_by_staff' | 'first_v_manual' | 'companies_differ'; candidates: string[] }
  | { action: 'bind'; companyId: string; candidates: string[] };

/**
 * (순수) 한 고객사 그룹에서 묶을지 정하는 곳 하나.
 *   후보 = 안 묶인 V 전부 · 후보 0 = 할 일 0
 *   후보에 사람이 푼 V 가 하나라도 있으면 그 그룹은 사람이 다룬다 = unbound_by_staff(그룹 전체 · 손으로 푼 V 는 다시 자동으로 묶지 않는다).
 *     그 V 만 빼고 묶으면 사람이 그 V 를 다른 회사에 다시 넣는 순간을 자동 트랜잭션이 못 본다(★Codex 구현 1R #1) —
 *     자동 넣기는 그룹의 묶인 V(FOR UPDATE) · 안 묶인 V(전부 넣기 · 유일 키) 를 다 쥘 때만 한다.
 *   묶인 V 의 회사 0 = first_v_manual(첫 V 는 사람이 고른다) · 둘 이상 = companies_differ · 하나 = 후보 전부 그 회사에.
 */
export function planBitoAutoBind(groupVs: string[], boundRows: Array<{ agent_send_id: string; company_id: string }>, unboundByStaff: Set<string>): BitoAutoBindPlan {
  const bound = new Set(boundRows.map((r) => String(r.agent_send_id)));
  const candidates = groupVs.filter((v) => !bound.has(v));
  if (candidates.length === 0) return { action: 'none' };
  if (candidates.some((v) => unboundByStaff.has(v))) return { action: 'skip', reason: 'unbound_by_staff', candidates };
  const companies = [...new Set(boundRows.map((r) => String(r.company_id)))];
  if (companies.length === 0) return { action: 'skip', reason: 'first_v_manual', candidates };
  if (companies.length > 1) return { action: 'skip', reason: 'companies_differ', candidates };
  return { action: 'bind', companyId: companies[0], candidates };
}

/** 자동 묶음 메모(손 「추가」에서 아무것도 안 고른 것과 같은 돈 칸 · 사람이 정할 것을 메모로 남긴다) */
export function bitoAutoBindMemo(customer: string): string {
  return `비토엔진 자동 묶음(같은 고객사 ${customer}) · 선불/후불 · 단가 확인 필요`;
}

export const AGENT_ID_UNBIND_ACTION = 'agent_id_unbind';

// 손 해제 기록은 지우지 않으므로 한 번 찾은 V 는 영원히 「사람이 푼 V」다 → 찾은 것만 담아 둔다(회차마다 감사 표를 다시 훑지 않게).
// ponytail: 프로세스 메모리 · 재기동 뒤 첫 회차에 한 번 다시 읽는다.
const knownStaffUnbound = new Set<string>();

async function readStaffUnbinds(run: TxRun, vs: string[], useCache: boolean): Promise<Set<string>> {
  const ask = useCache ? vs.filter((v) => !knownStaffUnbound.has(v)) : vs;
  const out = new Set(useCache ? vs.filter((v) => knownStaffUnbound.has(v)) : []);
  if (ask.length === 0) return out;
  const r = await run(
    `SELECT DISTINCT details->>'agentSendId' AS v FROM audit_logs
      WHERE action = $1 AND target_type = 'company' AND details->>'agentSendId' = ANY($2::text[])`,
    [AGENT_ID_UNBIND_ACTION, ask],
  );
  for (const row of r.rows as any[]) { out.add(String(row.v)); knownStaffUnbound.add(String(row.v)); }
  return out;
}

export type BitoAutoBindOutcome = 'bound' | 'already_bound' | 'unbound_by_staff' | 'first_v_manual' | 'companies_differ' | 'retry_next_round' | 'error';
export interface BitoAutoBindResult { customer: string; agentSendId: string; outcome: BitoAutoBindOutcome; companyId?: string }

class GroupRolledBack extends Error {}

/**
 * 그룹마다 트랜잭션 하나. 묶인 행 FOR UPDATE → 손 해제 기록 → plan → 넣기(안 묶인 V 전부 · ON CONFLICT DO NOTHING) =
 * 그룹 V 를 전부 쥔다(사람의 추가 · 해제 · 회사 바꾸기는 묶인 행 잠금 또는 유일 키에서 이 트랜잭션과 만난다) →
 * 하나라도 못 넣었으면(그 사이 사람이 묶음) 그 그룹 전부 되돌림 → 넣은 V 의 해제 기록을 새 문장으로 다시 읽어 하나라도 있으면 전부 되돌림 → COMMIT.
 * 그룹 V 가 전부 묶였으면 트랜잭션 없이 끝(회차마다 잠금 0).
 */
export async function autoBindBitoAgentGroups(groups: BitoAgentGroup[]): Promise<BitoAutoBindResult[]> {
  const results: BitoAutoBindResult[] = [];
  const ledger = parseAgentLedgerFields({});
  if ('error' in ledger) throw new Error(ledger.error);
  for (const g of groups) {
    const each = (vs: string[], outcome: BitoAutoBindOutcome, companyId?: string) =>
      vs.forEach((v) => results.push({ customer: g.customer, agentSendId: v, outcome, ...(companyId ? { companyId } : {}) }));
    try {
      const pre = await query(`SELECT agent_send_id FROM company_agent_ids WHERE agent_send_id = ANY($1::text[])`, [g.agentSendIds]);
      if (pre.rows.length === g.agentSendIds.length) { each(g.agentSendIds, 'already_bound'); continue; }
      const decided = await withTransaction(async (run) => {
        await run(`SET LOCAL lock_timeout = '2s'`);
        const bound = (await run(
          `SELECT agent_send_id, company_id FROM company_agent_ids WHERE agent_send_id = ANY($1::text[]) ORDER BY agent_send_id FOR UPDATE`,
          [g.agentSendIds],
        )).rows as Array<{ agent_send_id: string; company_id: string }>;
        const boundVs = new Set(bound.map((r) => String(r.agent_send_id)));
        const staff = await readStaffUnbinds(run, g.agentSendIds.filter((v) => !boundVs.has(v)), true);
        const plan = planBitoAutoBind(g.agentSendIds, bound, staff);
        if (plan.action !== 'bind') return { plan, boundVs };
        const ins = await run(
          `INSERT INTO company_agent_ids (company_id, agent_send_id, memo, billing_type, cost_per_sms, cost_per_lms, cost_per_mms, cost_per_kakao, cost_per_brand, cost_per_brand_nonfriend)
           SELECT $1, v, $2, $3, $4, $5, $6, $7, $8, $9 FROM unnest($10::text[]) AS v
           ON CONFLICT (agent_send_id) DO NOTHING RETURNING agent_send_id`,
          [plan.companyId, bitoAutoBindMemo(g.customer), ledger.billingType, ledger.costPerSms, ledger.costPerLms, ledger.costPerMms,
            ledger.costPerKakao, ledger.costPerBrand, ledger.costPerBrandNonfriend, plan.candidates],
        );
        if (ins.rows.length !== plan.candidates.length) throw new GroupRolledBack('그 사이 사람이 묶음');
        if ((await readStaffUnbinds(run, plan.candidates, false)).size > 0) throw new GroupRolledBack('그 사이 사람이 묶고 풂');
        return { plan, boundVs };
      });
      const { plan, boundVs } = decided;
      each(g.agentSendIds.filter((v) => boundVs.has(v)), 'already_bound');
      if (plan.action === 'bind') each(plan.candidates, 'bound', plan.companyId);
      if (plan.action === 'skip') each(plan.candidates, plan.reason);
    } catch (err: any) {
      if (err instanceof GroupRolledBack || err?.code === '55P03') { each(g.agentSendIds, 'retry_next_round'); continue; }
      console.error(`[bito-sync] 자동 묶음 실패 고객사=${g.customer}:`, err?.message || err);
      each(g.agentSendIds, 'error');
    }
  }
  return results;
}

/**
 * 손 해제 = 지우기 + 해제 기록(결정 원장)을 한 트랜잭션에 · 둘 다 되거나 둘 다 안 된다.
 * 돌려줌 = 지운 발송ID · 없으면 null(404).
 */
export async function unbindCompanyAgentId(companyId: string, rowId: string, req: any): Promise<string | null> {
  return withTransaction(async (run) => {
    const del = await run(`DELETE FROM company_agent_ids WHERE id = $1 AND company_id = $2 RETURNING agent_send_id`, [rowId, companyId]);
    if (del.rows.length === 0) return null;
    const agentSendId = String((del.rows[0] as any).agent_send_id);
    await recordAuditLogStrict({
      actorUserId: req?.user?.userId, action: AGENT_ID_UNBIND_ACTION, targetType: 'company', targetId: companyId,
      details: { agentSendId }, req,
    }, run);
    return agentSendId;
  });
}
