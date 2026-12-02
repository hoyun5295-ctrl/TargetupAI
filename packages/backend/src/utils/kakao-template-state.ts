/**
 * kakao-template-state.ts — 알림톡 템플릿 · 발신프로필 외부 상태(IMC 활성 · 휴면 · 차단) CT(★ 2026-12-01 C170 B · 설계서 docs/2026-12-01-c170-groupware-four-tickets-design.md §3-B)
 *   DB import 0(순수 시험 · 발송 판정 코어가 부른다). DB 는 부르는 쪽이 run 으로 넘긴다.
 *
 * 소유:
 *   - imcTemplateStateOf / imcTemplateStateSet = 쓰기(명세 칸 → 세 칸 · 바뀜 여부 · SET 조각 한 곳)
 *   - withImcStateColumns = 칸 없음(C170-DDL-1 전) 처리 한 곳(실패 기반 기억 · 6시간)
 *   - releaseTemplateDormant = 템플릿 휴면 해제 순서(칸 확인 → IMC → 저장)
 *   - kakaoSendStateView = 판정 · 표시 한 곳(칩 글자 · 색 · 해제 단추 · 발송 막음)
 * 뿌리 R117 = 외부 상태를 담을 칸이 없을 때 쓰기는 조용히 빠지고 판정 · 표시는 「모름 = 정상」으로 흘렀다.
 */

/** 템플릿 외부 상태 세 칸(C170-DDL-1) */
export const IMC_STATE_COLUMNS = ['imc_template_status', 'imc_dormant_yn', 'imc_block_yn'] as const;

export interface ImcTemplateState {
  /** IMC 템플릿 status(A 정상 · R 대기 · S 중지) · 모르면 null */
  active: string | null;
  dormant: 'Y' | 'N' | null;
  block: 'Y' | 'N' | null;
}

const yn = (v: unknown): 'Y' | 'N' | null => (v === true ? 'Y' : v === false ? 'N' : null);

/** IMC 템플릿 응답(단건 · 목록) → 세 칸 */
export function imcTemplateStateOf(item: any): ImcTemplateState {
  const s = item?.status != null && String(item.status).trim() ? String(item.status).trim().toUpperCase() : null;
  return { active: s, dormant: yn(item?.dormant), block: yn(item?.block) };
}

/**
 * 세 칸 SET 조각 한 곳 — params 에 값을 넣고 조각을 돌려준다.
 *   prev 를 주면 바뀜 여부(활성 · 휴면 · 차단 중 하나라도) · 안 주면 늘 바뀜(단건 · 5분 쓰기는 늘 쓴다).
 */
export function imcTemplateStateSet(
  params: any[],
  prev: { imc_template_status?: string | null; imc_dormant_yn?: string | null; imc_block_yn?: string | null } | null,
  state: ImcTemplateState,
): { changed: boolean; sql: string } {
  const changed = !prev
    || (prev.imc_template_status ?? null) !== state.active
    || (prev.imc_dormant_yn ?? null) !== state.dormant
    || (prev.imc_block_yn ?? null) !== state.block;
  params.push(state.active);
  const a = params.length;
  params.push(state.dormant);
  const d = params.length;
  params.push(state.block);
  const b = params.length;
  return { changed, sql: `imc_template_status = $${a}, imc_dormant_yn = $${d}, imc_block_yn = $${b}` };
}

// ── 칸 없음 기억(★2026-10-21 S5 실패 기반 기억을 칸 셋 이름으로 넓힘 · 옛 자리 kakao-template-guard.ts 는 다시 내보낸다) ──
export const IMC_STATUS_COLUMN_MISSING_TTL_MS = 6 * 60 * 60 * 1000;
let _imcColumnMissingUntil = 0;

/** 이 오류가 외부 상태 칸(셋 중 하나) 부재인가 */
export function isImcStatusColumnMissingError(err: any): boolean {
  const msg = String(err?.message || '');
  return msg.includes('does not exist') && IMC_STATE_COLUMNS.some((c) => msg.includes(c));
}

/** 실제 실패를 본 뒤에만 부른다 */
export function markImcStatusColumnMissing(now: number = Date.now()): void {
  _imcColumnMissingUntil = now + IMC_STATUS_COLUMN_MISSING_TTL_MS;
}

/** 최근 실패로 칸 부재를 알고 있는가 — true 면 그 칸을 넣은 SQL 을 보내지 않는다 */
export function isImcStatusColumnKnownMissing(now: number = Date.now()): boolean {
  return now < _imcColumnMissingUntil;
}

/** 시험 격리용 */
export function resetImcStatusColumnMemory(): void {
  _imcColumnMissingUntil = 0;
}

/**
 * 칸 없음 처리 한 곳 — 칸을 쓰는 길(withCols)을 먼저 · 칸 부재 오류면 기억하고 칸 없는 길(withoutCols)로.
 *   최근 부재를 알면 칸 쓰는 SQL 을 보내지 않는다. 다른 칸 부재 오류도 칸 없는 길로(옛 쓰기 셋과 같음) · 그 밖 오류는 그대로 던진다.
 */
export async function withImcStateColumns<T>(withCols: () => Promise<T>, withoutCols: () => Promise<T>): Promise<T> {
  if (isImcStatusColumnKnownMissing()) return withoutCols();
  try {
    return await withCols();
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (!(msg.includes('column') && msg.includes('does not exist'))) throw err;
    if (isImcStatusColumnMissingError(err)) markImcStatusColumnMissing();
    return withoutCols();
  }
}

// ── 판정 · 표시 ─────────────────────────────────────────────────────────────

export type KakaoStateCode =
  | 'normal' | 'pending' | 'stopped' | 'dormant' | 'blocked'
  | 'sender_dormant' | 'sender_blocked' | 'sender_deleted';

export interface KakaoSendStateView {
  code: KakaoStateCode;
  label: string;
  tone: 'ok' | 'warn' | 'danger';
  /** 해제 단추가 부를 곳(템플릿 휴면 = template · 발신프로필 휴면 = sender) · 없으면 null */
  releasable: 'template' | 'sender' | null;
  /** 발송을 막는가(1단계 = 전부 false · M-1 실측 뒤 §8-1 결정으로 이 표의 칸만 바꾼다) */
  blocksSend: boolean;
  /** 막을 때 보여 줄 사유 */
  reason: string;
  /** 고르는 창 정렬(정상 · 모름 0 → 대기 1 → 그 밖 2) */
  rank: number;
}

type Row = Omit<KakaoSendStateView, 'code'>;
const TABLE: Record<KakaoStateCode, Row> = {
  normal: { label: '정상', tone: 'ok', releasable: null, blocksSend: false, reason: '', rank: 0 },
  pending: { label: '대기(발송 전)', tone: 'warn', releasable: null, blocksSend: false, rank: 1,
    reason: '카카오 쪽에서 이 템플릿이 아직 대기(발송 전) 상태예요. 카카오가 발송을 거부할 수 있어요.' },
  stopped: { label: '중지', tone: 'danger', releasable: null, blocksSend: false, rank: 2,
    reason: '카카오 쪽에서 이 템플릿이 중지 상태예요. 다시 쓰려면 템플릿을 새로 등록해 주세요.' },
  dormant: { label: '휴면', tone: 'warn', releasable: 'template', blocksSend: false, rank: 2,
    reason: '오래 쓰지 않아 카카오가 이 템플릿을 휴면으로 바꿨어요. 휴면 해제 뒤 보내 주세요.' },
  blocked: { label: '차단', tone: 'danger', releasable: null, blocksSend: false, rank: 2,
    reason: '카카오가 이 템플릿을 차단했어요. 카카오 고객센터에 문의해 주세요.' },
  sender_dormant: { label: '프로필 휴면', tone: 'warn', releasable: 'sender', blocksSend: false, rank: 2,
    reason: '발신프로필이 휴면이에요. 발신프로필 관리에서 휴면 해제 뒤 보내 주세요.' },
  sender_blocked: { label: '프로필 차단', tone: 'danger', releasable: null, blocksSend: false, rank: 2,
    reason: '카카오가 발신프로필을 차단했어요. 카카오 고객센터에 문의해 주세요.' },
  sender_deleted: { label: '프로필 삭제', tone: 'danger', releasable: null, blocksSend: false, rank: 2,
    reason: '발신프로필이 삭제된 상태예요. 발신프로필을 다시 등록해 주세요.' },
};

export interface TemplateStateInput { imc_template_status?: string | null; imc_dormant_yn?: string | null; imc_block_yn?: string | null }
export interface SenderStateInput { status?: string | null; block_yn?: string | null; dormant_yn?: string | null }

/**
 * 판정 · 표시 한 곳 — 가장 무거운 상태 하나(차단 > 프로필 차단 > 프로필 삭제 > 중지 > 휴면 > 프로필 휴면 > 대기 > 정상).
 *   아무 값도 모르면 null(칩 없음 · 지금 화면 그대로).
 */
export function kakaoSendStateView(template: TemplateStateInput | null | undefined, sender?: SenderStateInput | null): KakaoSendStateView | null {
  const t = template ?? {};
  const s = sender ?? {};
  const active = t.imc_template_status ? String(t.imc_template_status).trim().toUpperCase() : '';
  const pick = (code: KakaoStateCode): KakaoSendStateView => ({ code, ...TABLE[code] });
  if (t.imc_block_yn === 'Y') return pick('blocked');
  if (s.block_yn === 'Y') return pick('sender_blocked');
  if (String(s.status || '').trim().toUpperCase() === 'D') return pick('sender_deleted');
  if (active === 'S') return pick('stopped');
  if (t.imc_dormant_yn === 'Y') return pick('dormant');
  if (s.dormant_yn === 'Y') return pick('sender_dormant');
  if (active === 'R') return pick('pending');
  if (active === 'A') return pick('normal');
  return null;
}

/**
 * 목록 응답의 state_view 한 곳(설계서 §3-B 3) — 템플릿 칸 셋 = 안전 조회(withImcStateColumns · 조회 칸 캐시와 별개 · 칸 없음 = 템플릿 상태 모름) ·
 *   발신프로필 휴면 · 차단 · 삭제 = 같은 조회의 프로필 칸. 행마다 state_view(모르면 null = 화면이 안 그림 · 「정상」 단정 0).
 *   목록 셋(/api/alimtalk/templates · /api/companies/kakao-templates · /api/admin/kakao-templates)이 이 함수만 부른다.
 */
export async function withTemplateStateViews<T extends { id?: unknown }>(
  run: (text: string, params?: any[]) => Promise<{ rows: any[] }>, rows: T[],
): Promise<Array<T & { state_view: KakaoSendStateView | null }>> {
  const ids = [...new Set(rows.map((r) => (r.id != null ? String(r.id) : '')).filter(Boolean))];
  const states = new Map<string, any>();
  if (ids.length > 0) {
    const sql = (withCols: boolean) =>
      `SELECT t.id::text AS id${withCols ? ', t.imc_template_status, t.imc_dormant_yn, t.imc_block_yn' : ''},
              p.status AS sender_status, p.block_yn AS sender_block_yn, p.dormant_yn AS sender_dormant_yn
         FROM kakao_templates t LEFT JOIN kakao_sender_profiles p ON p.id = t.profile_id
        WHERE t.id = ANY($1::uuid[])`;
    const r = await withImcStateColumns(() => run(sql(true), [ids]), () => run(sql(false), [ids]));
    for (const s of r.rows) states.set(String(s.id), s);
  }
  return rows.map((row) => {
    const s = row.id != null ? states.get(String(row.id)) : undefined;
    return {
      ...row,
      state_view: s ? kakaoSendStateView(s, { status: s.sender_status, block_yn: s.sender_block_yn, dormant_yn: s.sender_dormant_yn }) : null,
    };
  });
}

/** 고르는 창 정렬 열쇠(정상 · 모름 먼저 · 대기 다음 · 그 밖 뒤) */
export function kakaoStateRank(view: Pick<KakaoSendStateView, 'rank'> | null | undefined): number {
  return view ? view.rank : 0;
}

// ── 휴면 해제 ───────────────────────────────────────────────────────────────

type SqlRun = (text: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;

export type ReleaseResult =
  | { status: 200; body: { success: boolean; stateSaved?: boolean; imc: any } }
  | { status: 503; body: { success: false; code: 'DB_MIGRATION_PENDING'; error: string } };

const MIGRATION_PENDING = 'DB 마이그레이션 필요: kakao_templates ALTER 실행 요청';

/**
 * 템플릿 휴면 해제 순서 한 곳(설계서 §3-B · 1R #6):
 *   ① 휴면 칸 읽기(칸 없음 = IMC 부르기 전 503) ② IMC ③ 0000 이면 같은 CT 로 휴면 = N 저장(실패 = 외부는 이미 풀림 · stateSaved false · 다음 30분 동기화가 채움).
 *   검수 상태(status)는 해제와 무관 = 건드리지 않는다.
 */
export async function releaseTemplateDormant(
  ctx: { templateId: string; run: SqlRun },
  callImc: () => Promise<{ code?: string } & Record<string, any>>,
): Promise<ReleaseResult> {
  const ready = await withImcStateColumns(
    async () => { await ctx.run(`SELECT imc_dormant_yn FROM kakao_templates WHERE id = $1::uuid`, [ctx.templateId]); return true; },
    async () => false,
  );
  if (!ready) return { status: 503, body: { success: false, code: 'DB_MIGRATION_PENDING', error: MIGRATION_PENDING } };
  const r = await callImc();
  if (r?.code !== '0000') return { status: 200, body: { success: false, imc: r } };
  let stateSaved = true;
  try {
    await ctx.run(`UPDATE kakao_templates SET imc_dormant_yn = 'N', updated_at = now() WHERE id = $1::uuid`, [ctx.templateId]);
  } catch (err: any) {
    stateSaved = false;
    console.log(`[kakao-template-state] 휴면 해제 저장 실패(IMC 는 풀림 · 다음 동기화가 채움) id=${ctx.templateId}: ${err?.message || err}`);
  }
  return { status: 200, body: { success: true, stateSaved, imc: r } };
}
