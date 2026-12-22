/**
 * ep-store.ts — 행사 페이지 표 event_pages 읽기 · 쓰기 CT(★ 2026-12-21 C199 · 설계서 §7-1 · DDL = 원장 C199-DDL-1)
 *   event_pages 를 쓰는 SQL = 이 파일 하나(라우트 · Team 다리 · 실 PG 시험이 같은 함수).
 */
import { query, withTransaction } from '../../config/database';
import { settleCreditInTx } from '../ai-credit';
import { epPeriodKey, type EpDoc, type EpOut } from './ep-doc';

export interface EpPageRow { id: string; company_id: string; created_by: string | null; tpl: string; title: string; doc: EpDoc; rev: number; exported_at: Date | null; export_hash: string | null; exported_periods: string[]; created_at: Date; updated_at: Date }

/** 지금 문서의 행사 기간으로 이미 받았나 — 다시 받기 무료 · 코드 보기 · 화면의 받음 표시가 모두 이 답 하나 */
export const epReceived = (row: Pick<EpPageRow, 'doc' | 'exported_periods'>): boolean => row.exported_periods.includes(epPeriodKey(row.doc));

/** DB 가 받지 않는 글자(반쪽만 남은 이모지 · NUL)를 뺀다 = 표에 들어가는 글은 모두 여기를 지난다 */
const storable = (s: string) => s.replace(/[\p{Cs}\0]/gu, '');
const docJson = (doc: EpDoc) => JSON.stringify(doc, (_k, v) => (typeof v === 'string' ? storable(v) : v));

export async function insertEpPage(companyId: string, createdBy: string | null, tpl: string, title: string, doc: EpDoc): Promise<EpPageRow> {
  const r = await query(`INSERT INTO event_pages (company_id, created_by, tpl, title, doc) VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING *`, [companyId, createdBy, tpl, storable(title), docJson(doc)]);
  return r.rows[0];
}

export async function readEpPage(companyId: string, id: string): Promise<EpPageRow | null> {
  const r = await query(`SELECT * FROM event_pages WHERE id = $1 AND company_id = $2`, [id, companyId]);
  return r.rows[0] || null;
}

/** 고친 차례대로 처음부터 n개 · more = 뒤에 더 있음(화면 「더 보기」) · ownerId = null 이면 회사 전체(관리자) · 아니면 그 사람 것 */
export async function listEpPages(companyId: string, ownerId: string | null, n: number): Promise<{ pages: Array<Pick<EpPageRow, 'id' | 'tpl' | 'title' | 'exported_at' | 'updated_at'>>; more: boolean }> {
  const r = await query(
    `SELECT id, tpl, title, exported_at, updated_at FROM event_pages WHERE company_id = $1 AND ($2::uuid IS NULL OR created_by = $2::uuid) ORDER BY updated_at DESC, id LIMIT $3`,
    [companyId, ownerId, n + 1],
  );
  return { pages: r.rows.slice(0, n), more: r.rows.length > n };
}

/** 저장 = 화면이 읽은 판(rev)일 때만 · 다른 창이 먼저 고쳤으면 null(덮어쓰지 않음) */
export async function saveEpDoc(companyId: string, id: string, doc: EpDoc, rev: number): Promise<EpPageRow | null> {
  const r = await query(`UPDATE event_pages SET doc = $1::jsonb, rev = rev + 1, updated_at = now() WHERE id = $2 AND company_id = $3 AND rev = $4 RETURNING *`, [docJson(doc), id, companyId, rev]);
  return r.rows[0] || null;
}

/**
 * 받기 확정 = 그 행사 기간의 첫 받기 차감과 받기 기록(첫 시각은 처음 한 번만 · 받은 기간 · 지문은 매번)을 한 트랜잭션에 — 차감만 남거나 기록만 남지 않는다.
 * row = 압축을 그린 그 문서 · charge = 그 기간 첫 받기일 때 걷을 값 · 답 = 실제로 걷은 크레딧(시연 회사 · 크레딧제 미적용 · 같은 키 = 0).
 */
export async function markEpExported(companyId: string, row: Pick<EpPageRow, 'id' | 'doc'>, hash: string, charge: { cost: number; source: string; createdBy: string | null } | null = null): Promise<number> {
  const period = epPeriodKey(row.doc);
  return withTransaction(async (run) => {
    let charged = 0;
    if (charge && charge.cost > 0) {
      const o = await settleCreditInTx({ query: run }, { companyId, cost: charge.cost, source: charge.source, createdBy: charge.createdBy, idempotencyKey: `${charge.source}:${row.id}:${period}` });
      charged = o === 'deducted' ? charge.cost : 0;
    }
    await run(
      `UPDATE event_pages SET exported_at = COALESCE(exported_at, now()), export_hash = $1,
         exported_periods = CASE WHEN $4::text = ANY(exported_periods) THEN exported_periods ELSE array_append(exported_periods, $4::text) END
       WHERE id = $2 AND company_id = $3`,
      [hash, row.id, companyId, period],
    );
    return charged;
  });
}

/** 그 사람이 마지막으로 받은 페이지의 몰 값(새 페이지가 그대로 이어받음 · 회사 공용 칸 0) */
export async function lastEpOut(companyId: string, userId: string): Promise<EpOut | null> {
  const r = await query(
    `SELECT doc->'out' AS out FROM event_pages WHERE company_id = $1 AND created_by = $2 AND exported_at IS NOT NULL ORDER BY exported_at DESC LIMIT 1`,
    [companyId, userId],
  );
  return r.rows[0]?.out || null;
}

/** 이어질 이벤트로 고를 수 있는 DM = 뷰어(getDmByCode)가 여는 것(status 'published' · 단축 코드 있음 · dm-ab-test.ts 274 와 같은 조건) */
export async function publishedDmRows(companyId: string, ids: string[]): Promise<Array<{ id: string; short_code: string; created_by: string | null }>> {
  if (!ids.length) return [];
  const r = await query(
    `SELECT id, short_code, created_by FROM dm_pages WHERE company_id = $1 AND id = ANY($2::uuid[]) AND short_code IS NOT NULL AND status = 'published'`,
    [companyId, ids],
  );
  return r.rows;
}
