/**
 * utils/ai-credit-ledger.ts — 크레딧 원장 읽기(★ 2026-11-01 크레딧 컨트롤타워 편입 · 설계서 docs/2026-11-01-credit-control-tower-design.md §16-1)
 *
 * 기능 파일은 원장 표를 직접 묻지 않고 이 함수들을 부른다(뿌리 R39 · credit-ct-contract.test.ts).
 *   - 연결(db) = 호출부의 것을 받는다. 기능 잠금 안 거래에서 세는 값(대행 환불 회차 등)은 그 client 를 그대로 넘긴다.
 *   - 조회 실패는 삼키지 않는다(던진다) — 모르는 납부를 「안 냈다」로 접으면 이미 낸 금액을 다시 청구한다.
 *   - 키 접두 · 꼴은 LIKE 특수문자(% _ \)를 글자로 묻는다(접두가 그 문자를 품어도 다른 키를 잡지 않는다).
 */
import { kstMonthTag } from './ai-credit-calc';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

/** LIKE 특수문자를 글자로(기본 ESCAPE = \) */
export function likeLiteral(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** 이 키 접두들 중 하나로 시작하는 원장 키 전부(이메일 완성 목록 등) */
export async function ledgerKeysWithPrefixes(db: Db, companyId: string, prefixes: readonly string[]): Promise<string[]> {
  if (!companyId || prefixes.length === 0) return [];
  const r = await db.query(
    `SELECT idempotency_key FROM ai_credit_transactions
      WHERE company_id = $1::uuid AND idempotency_key LIKE ANY($2::text[])`,
    [companyId, prefixes.map((p) => `${likeLiteral(p)}%`)],
  );
  return r.rows.map((x: any) => String(x.idempotency_key));
}

/** 키 접두 줄(키 · type · 금액) — 다음 시도 키 · 회차를 기능이 셀 때 */
export async function ledgerRowsByKeyPrefix(
  db: Db,
  companyId: string,
  keyPrefix: string,
): Promise<Array<{ idempotency_key: string; type: string; amount: number }>> {
  if (!companyId || !keyPrefix) return [];
  const r = await db.query(
    `SELECT idempotency_key, type, amount FROM ai_credit_transactions
      WHERE company_id = $1::uuid AND idempotency_key LIKE $2`,
    [companyId, `${likeLiteral(keyPrefix)}%`],
  );
  return r.rows.map((x: any) => ({ idempotency_key: String(x.idempotency_key), type: String(x.type), amount: Number(x.amount) || 0 }));
}

/** 이 type · 원천 · 키 접두의 원장 줄 수 */
export async function countLedgerRows(db: Db, o: { companyId: string; type: string; source: string; keyPrefix: string }): Promise<number> {
  const r = await db.query(
    `SELECT COUNT(*)::int AS cnt FROM ai_credit_transactions
      WHERE company_id = $1::uuid AND type = $2 AND source = $3 AND idempotency_key LIKE $4`,
    [o.companyId, o.type, o.source, `${likeLiteral(o.keyPrefix)}%`],
  );
  return Number(r.rows[0]?.cnt) || 0;
}

/** 이 키 · type · 원천 줄의 금액(없으면 null) */
export async function ledgerAmountByKey(db: Db, o: { companyId: string; key: string; type: string; source: string }): Promise<number | null> {
  const r = await db.query(
    `SELECT amount FROM ai_credit_transactions
      WHERE idempotency_key = $1 AND company_id = $2::uuid AND type = $3 AND source = $4 LIMIT 1`,
    [o.key, o.companyId, o.type, o.source],
  );
  return r.rows.length > 0 ? Number(r.rows[0].amount) || 0 : null;
}

/** 키 꼴(LIKE 꼴 그대로 · 호출부가 % 자리를 정한다) 중 하나라도 맞는 차감 합 */
export async function sumDeductedByKeyLikes(db: Db, companyId: string, likes: readonly string[]): Promise<number> {
  if (!companyId || likes.length === 0) return 0;
  const r = await db.query(
    `SELECT COALESCE(SUM(amount), 0)::int AS paid FROM ai_credit_transactions
      WHERE company_id = $1::uuid AND type = 'deduct' AND idempotency_key LIKE ANY($2::text[])`,
    [companyId, likes],
  );
  return Number(r.rows[0]?.paid) || 0;
}

/** 이 원천 차감을 키 n번째 칸(1부터)으로 묶은 기간 수 · 첫 시각(여정 운영 예상 · 지도) */
export async function deductStatsByKeySegment(
  db: Db,
  o: { companyId: string; source: string; segment: number; windowDays: number; now: Date },
): Promise<Array<{ segment: string; n: number; firstAt: Date | string | null }>> {
  const r = await db.query(
    `SELECT split_part(idempotency_key, ':', $3::int) AS seg,
            COUNT(*) FILTER (WHERE created_at > $4::timestamptz - ($5::int * INTERVAL '1 day'))::int AS n,
            MIN(created_at) AS first_at
       FROM ai_credit_transactions
      WHERE company_id = $1::uuid AND source = $2 AND type = 'deduct'
      GROUP BY 1`,
    [o.companyId, o.source, o.segment, o.now.toISOString(), o.windowDays],
  );
  return r.rows.map((x: any) => ({ segment: String(x.seg || ''), n: Number(x.n) || 0, firstAt: x.first_at || null }));
}

/** ★ 2026-12-29 C218 — 한 달 상한을 세는 하나 = 여정 계보 뿌리 · 자동 마케팅 id / at = 이 차감이 속한 때(그 달로 센다) */
export interface OperationUnit { id: string; at: Date }

/** 원장 키의 n 째 칸을 uuid 로(꼴이 아니면 NULL = 맞는 줄 없음) — uuid 색인을 탄다(글자로 견주면 캠페인 표를 줄마다 훑는다) */
const keyUuid = (n: number) => `(CASE WHEN split_part(t.idempotency_key, ':', ${n}) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN split_part(t.idempotency_key, ':', ${n})::uuid END)`;

/**
 * 자동 마케팅 발송 차감(키 = continuous-operator-send:{제안 id}:{적재 묶음}) 가운데 나가지 않아 돌려줄 줄 — 원장 줄 별칭 t
 *   = 그 묶음으로 만든 캠페인이 없고, 그 묶음으로 보내는 중도 아님. 되돌림 작업자(continuous-operator releaseUnsentSendCharges)와
 *   한 달 상한이 이 판정 하나를 쓴다: 돌려줄 줄은 낸 것으로 세지 않고, 돌려주지 않는 줄은 센다(★ 1229 C218 Codex 1R · 2R).
 */
export const OPERATOR_SEND_UNSENT_SQL = `NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.company_id = t.company_id AND c.staging_id = ${keyUuid(3)})
        AND NOT EXISTS (SELECT 1 FROM operator_proposals op WHERE op.id = ${keyUuid(2)}
                          AND op.status = 'sending' AND op.proposal_json->'meta'->>'sendStagingId' = split_part(t.idempotency_key, ':', 3))`;

/** 원천마다 「이 하나가 이 달에 낸 줄」(자리표 $2 원천 · $3 id · $4 달 YYYYMM · 원장 줄 별칭 t) */
const OPERATION_UNIT_SQL: Readonly<Record<string, string>> = {
  // 키 = journey-operation:{계보 뿌리}:{보낸 날} — 달은 키의 날짜(지난달 몫을 늦게 받아도 그 달)
  'journey-operation': `t.idempotency_key LIKE $2 || ':' || $3 || ':' || $4 || '%'`,
  // 제안의 주인 · 달은 걷은 때 · 돌려줄 줄은 뺀다(묶음 없는 옛 키는 되돌림 대상이 아니라 그대로 센다)
  'continuous-operator-send': `to_char(t.created_at AT TIME ZONE 'Asia/Seoul', 'YYYYMM') = $4
        AND split_part(t.idempotency_key, ':', 2) IN (SELECT p.id::text FROM operator_proposals p WHERE p.operator_id = $3::uuid)
        AND NOT (t.idempotency_key LIKE $2 || ':%:%' AND ${OPERATOR_SEND_UNSENT_SQL})`,
};

/** 이 하나가 그 달에 낸 실행 크레딧(되돌린 줄은 낸 것으로 세지 않는다) */
export async function operationPaidInMonth(db: Db, o: { companyId: string; source: string; unit: OperationUnit }): Promise<number> {
  const mine = OPERATION_UNIT_SQL[o.source];
  if (!mine) throw new Error(`no monthly cap unit: ${o.source}`);
  const r = await db.query(
    `SELECT COALESCE(SUM(t.amount), 0)::int AS paid FROM ai_credit_transactions t
      WHERE t.company_id = $1::uuid AND t.source = $2 AND t.type = 'deduct'
        AND ${mine}
        AND NOT EXISTS (SELECT 1 FROM ai_credit_transactions x WHERE x.idempotency_key = 'release:' || t.idempotency_key)`,
    [o.companyId, o.source, o.unit.id, kstMonthTag(o.unit.at)],
  );
  return Number(r.rows[0]?.paid) || 0;
}
