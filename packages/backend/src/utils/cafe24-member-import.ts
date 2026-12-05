/**
 * ★ 2026-12-05 C178 카페24 기존 회원 가져오기(설계서 docs/2026-12-05-c178-cafe24-order-cs-alimtalk-design.md §5-9 · D5 · C16).
 *
 * 개인정보 권한(cafe24HasPrivacy)이 있고 meta.cafe24_member_import.finished_at 이 없는 연동을 보완 워커(cafe24-webhook-reconcile-worker)가 회차마다 이어 간다.
 * 읽기 = GET /customersprivacy?search_type=member_id&sms=T&limit=1000&since_member_id=… 끝까지 → sms=F 끝까지.
 *   응답에 sms 칸이 없어 수신 · 거부를 두 갈래로 나눠 읽는다(갈래 = 동의 값).
 * 회원마다 = 식별 CT 한 곳(identifyCafe24Member · 회원 웹훅과 같은 매핑) · 동의 시계 = 그 쪽을 읽은 시각 · 적재 = processImportItems(건너뜀 · 연속 실패 상한).
 * 커서 · 진행 = meta.cafe24_member_import { phase, since, started_at, finished_at?, imported, skipped } · 쪽마다 저장(멈춰도 이어 간다).
 * 진행 표시 = meta.first_import_started_at(공용 키 · 시작 시각 유지 · 실패 0 으로 끝나면 지움).
 * 옛 회원 = 가입 72시간 상한 밖이라 가입 여정 0(식별 CT 의 가입 근거 판정 그대로).
 * ⚠ 미검증(U8) — search_type=member_id 와 sms 조건을 함께 받는가 · 앱 API 판(2026-03-01)에서 search_type 을 받는가 = 권한 승인 뒤 시험 몰 호출.
 */
import { query } from '../config/database';
import { processImportItems, newImportGuard, type ImportRunGuard, type ImportTally } from './mall-import';
import { integrationRowScopeOf } from './integration-scope';
import type { Cafe24Integration } from './cafe24-client';

export const MEMBER_IMPORT_PAGE = 1000;
/** 한 회차에 읽는 쪽 수 상한(보완 워커 10분 주기 · 나머지는 다음 회차) */
export const MEMBER_IMPORT_PAGES_PER_ROUND = 3;

export interface Cafe24MemberImportState {
  phase: 'T' | 'F';
  since: string | null;
  started_at: string;
  finished_at?: string;
  imported: number;
  skipped: number;
}

export async function readCafe24MemberImport(integrationId: string): Promise<Cafe24MemberImportState | null> {
  const r = await query(`SELECT meta->'cafe24_member_import' AS s FROM company_integrations WHERE id = $1::uuid`, [integrationId]);
  const s = r.rows[0]?.s;
  return s && typeof s === 'object' ? (s as Cafe24MemberImportState) : null;
}

/** 연동 카드에 보이는 진행(시작 전 = null) */
export async function cafe24MemberImportView(integrationId: string): Promise<{ imported: number; finished: boolean } | null> {
  const st = await readCafe24MemberImport(integrationId);
  return st ? { imported: Number(st.imported) || 0, finished: !!st.finished_at } : null;
}

async function saveState(integrationId: string, state: Cafe24MemberImportState, firstImportMark: 'on' | 'off' | 'keep'): Promise<void> {
  await query(
    `UPDATE company_integrations
        SET meta = CASE
              WHEN $3 = 'off' THEN (COALESCE(meta, '{}'::jsonb) - 'first_import_started_at') || jsonb_build_object('cafe24_member_import', $2::jsonb)
              WHEN $3 = 'on' AND NOT (COALESCE(meta, '{}'::jsonb) ? 'first_import_started_at')
                THEN COALESCE(meta, '{}'::jsonb) || jsonb_build_object('cafe24_member_import', $2::jsonb,
                       'first_import_started_at', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
              ELSE COALESCE(meta, '{}'::jsonb) || jsonb_build_object('cafe24_member_import', $2::jsonb) END,
            updated_at = NOW()
      WHERE id = $1::uuid`,
    [integrationId, JSON.stringify(state), firstImportMark],
  );
}

/**
 * 한 회차 이어 가기. 권한 없음 · 이미 끝남 = 아무것도 안 함. 반환 = 이번 회차에 넣은 수 · 끝났는가.
 * 조회 실패 = 던진다(커서는 마지막으로 끝낸 쪽 그대로 · 다음 회차가 그 자리부터).
 */
export async function continueCafe24MemberImport(integration: Cafe24Integration): Promise<{ imported: number; finished: boolean }> {
  const { cafe24HasPrivacy, cafe24ApiCall, identifyCafe24Member } = await import('./cafe24-client');
  if (!cafe24HasPrivacy(integration)) return { imported: 0, finished: false };
  let state = await readCafe24MemberImport(integration.id);
  if (state?.finished_at) return { imported: 0, finished: true };
  if (!state) {
    state = { phase: 'T', since: null, started_at: new Date().toISOString(), imported: 0, skipped: 0 };
    await saveState(integration.id, state, 'on');
  }
  const scope = await integrationRowScopeOf(integration.companyId, 'cafe24', integration.mallId);
  const idScope = { provider: 'cafe24', mallId: integration.mallId, idPrefix: scope.idPrefix };
  const guard: ImportRunGuard = newImportGuard();
  let importedNow = 0;
  let failedNow = 0;

  for (let page = 0; page < MEMBER_IMPORT_PAGES_PER_ROUND; page++) {
    const readAt = new Date().toISOString();
    const r: { customersprivacy?: any[] } = await cafe24ApiCall<{ customersprivacy?: any[] }>(integration, '/customersprivacy', {
      query: { search_type: 'member_id', sms: state.phase, limit: MEMBER_IMPORT_PAGE, ...(state.since ? { since_member_id: state.since } : {}) },
    });
    const rows: any[] = Array.isArray(r?.customersprivacy) ? r.customersprivacy : [];
    const smsOptIn: boolean = state.phase === 'T';
    const tally: ImportTally<unknown> = await processImportItems<any, unknown>(
      rows,
      (m: any): Promise<unknown> => identifyCafe24Member(integration.companyId, m, { storeCode: scope.storeCode, idScope, smsOptIn, consentAt: readAt }),
      guard,
      (m: any) => `cafe24 mall=${integration.mallId} member=${m?.member_id ?? '-'}`,
    );
    importedNow += tally.results.length;
    failedNow += tally.failed;
    const last = rows.length > 0 ? String(rows[rows.length - 1]?.member_id ?? '').trim() : '';
    const pageFull = rows.length >= MEMBER_IMPORT_PAGE && last !== '';
    state = {
      ...state,
      imported: state.imported + tally.results.length,
      skipped: state.skipped + tally.skipped + tally.failed,
      ...(pageFull ? { since: last } : state.phase === 'T' ? { phase: 'F' as const, since: null } : { finished_at: new Date().toISOString() }),
    };
    // 실패 0 으로 끝났을 때만 진행 표시를 지운다(실패가 있으면 48시간 상한이 지운다 · 가져온 회원은 그대로)
    await saveState(integration.id, state, state.finished_at ? (failedNow === 0 ? 'off' : 'keep') : 'keep');
    if (state.finished_at) return { imported: importedNow, finished: true };
  }
  return { imported: importedNow, finished: false };
}
