/**
 * kakao-template-state.ts — 알림톡 템플릿 · 발신프로필 외부 상태(IMC 활성 · 휴면 · 차단) CT(★ 2026-12-01 C170 B · 설계서 docs/2026-12-01-c170-groupware-four-tickets-design.md §3-B)
 *   DB import 0(순수 시험 · 발송 판정 코어가 부른다). DB 는 부르는 쪽이 run 으로 넘긴다.
 *
 * 소유:
 *   - imcTemplateStateOf / imcTemplateStateSet = 쓰기(명세 칸 → 세 칸 · 바뀜 여부 · SET 조각 한 곳)
 *   - withImcStateColumns = 칸 없음(C170-DDL-1 전) 처리 한 곳(실패 기반 기억 · 6시간)
 *   - releaseTemplateDormant = 템플릿 휴면 해제 순서(칸 확인 → IMC → 저장)
 *   - kakaoSendStateView = 판정 · 표시 한 곳(칩 글자 · 색 · 해제 단추 · 발송 막음)
 *   - (★ 2026-12-03 C175 B) 발신프로필 = imcSenderStateOf(IMC 응답 읽기) · imcSenderStateSql(쓰기 조각) · senderChannelColumnReady(새 칸 준비) ·
 *     senderProfileStateView(저장 글자 접기 · 판정 · 표시) · 설계서 docs/2026-12-03-c175-alimtalk-four-tickets-design.md §3-B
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

// ── 발신프로필 외부 상태(★ 2026-12-03 C175 B · 뿌리 R118 = 같은 뜻 다른 글자를 접는 자리 · R117 = 채널 상태 칸) ──

/** 사용 중지 상태 값(★ 2026-09-12 kakao-sender-profile-admin 에서 옮김 · 그 파일은 다시 내보낸다) — 문서 집합의 DELETED(DDL 0) */
export const SENDER_PROFILE_DISABLED_STATUS = 'DELETED';

/** 채널 상태 칸(C175-DDL-1) — 이 이름은 이 파일에서만 쓴다(쓰기 조각 · 준비 판정 · 읽기 to_jsonb) */
export const SENDER_CHANNEL_COLUMN = 'imc_channel_status';

export interface ImcSenderState {
  /** IMC 프로필 status(명세 A 정상 · S 중지 · D 삭제) · 그 밖 · 없음 = null(모름) */
  status: 'A' | 'S' | 'D' | null;
  block: 'Y' | 'N';
  dormant: 'Y' | 'N';
  /** 채널 상태 profileStatus(A 활성 · C 비활성 · B 차단 · E 삭제 중 · D 삭제) · 그 밖 · 없음 = null */
  channel: 'A' | 'C' | 'B' | 'E' | 'D' | null;
}

const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | null => {
  const s = v != null ? String(v).trim().toUpperCase() : '';
  return (allowed as readonly string[]).includes(s) ? (s as T) : null;
};

/** IMC 발신프로필 응답(getSender · createSender) → 쓰기 값. 참 거짓이 없으면 N(옛 쓰기와 같음) */
export function imcSenderStateOf(d: any): ImcSenderState {
  return {
    status: oneOf(d?.status, ['A', 'S', 'D'] as const),
    block: d?.block === true ? 'Y' : 'N',
    dormant: d?.dormant === true ? 'Y' : 'N',
    channel: oneOf(d?.profileStatus, ['A', 'C', 'B', 'E', 'D'] as const),
  };
}

/**
 * 쓰기 조각 한 곳 — params 에 값을 넣고 UPDATE SET · INSERT 칸 · 값을 돌려준다(부르는 쪽은 하나만 쓴다).
 *   status 모름 = UPDATE 는 지금 값 그대로 · INSERT 는 PENDING(확인 전 · 매시 동기화가 채움 · 옛 기본값 NORMAL 은 「정상」 단정이었다).
 *   withChannel = 채널 칸을 같은 문장으로 쓸지(IMC getSender 응답을 쓰는 셋 = senderChannelColumnReady() 값 · 새 등록 = false).
 *   칸이 없으면 채널 칸만 빠지고 나머지 글자는 같다 = 새 칸 이름이 없는 칸으로 SQL 에 나가는 길 0.
 */
export function imcSenderStateSql(
  params: any[], state: ImcSenderState, withChannel: boolean,
): { set: string; columns: string; values: string } {
  params.push(state.status);
  const s = params.length;
  params.push(state.block);
  const b = params.length;
  params.push(state.dormant);
  const d = params.length;
  const columns = ['status', 'block_yn', 'dormant_yn'];
  const values = [`COALESCE($${s}::varchar, 'PENDING')`, `$${b}`, `$${d}`];
  const set = [`status = COALESCE($${s}::varchar, status)`, `block_yn = $${b}`, `dormant_yn = $${d}`];
  if (withChannel) {
    params.push(state.channel);
    const c = params.length;
    columns.push(SENDER_CHANNEL_COLUMN);
    values.push(`$${c}`);
    set.push(`${SENDER_CHANNEL_COLUMN} = $${c}`);
  }
  return { set: set.join(', '), columns: columns.join(', '), values: values.join(', ') };
}

let _senderChannelReady = false;
let _senderChannelWarned = false;

/**
 * 채널 상태 칸 준비 판정 한 곳(db_alter_safety_net) — 있음 = 프로세스 동안 기억 · 없음 = 다음 부름에 다시 본다 ·
 *   없음을 처음 본 때 경보 한 번. 쓰는 셋은 문장을 만들기 전에 이 값을 받아 조각에 넘긴다.
 */
export async function senderChannelColumnReady(run: SqlRun): Promise<boolean> {
  if (_senderChannelReady) return true;
  const r = await run(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'kakao_sender_profiles' AND column_name = $1`,
    [SENDER_CHANNEL_COLUMN],
  );
  _senderChannelReady = r.rows.length > 0;
  if (!_senderChannelReady && !_senderChannelWarned) {
    _senderChannelWarned = true;
    console.warn(`[kakao-template-state] DB_MIGRATION_PENDING — kakao_sender_profiles ALTER 실행 요청(C175-DDL-1 · ${SENDER_CHANNEL_COLUMN} 칸 없음 · 채널 상태만 비워 두고 나머지는 그대로 쓴다)`);
  }
  return _senderChannelReady;
}

/** 시험 격리용 */
export function resetSenderChannelColumnMemory(): void {
  _senderChannelReady = false;
  _senderChannelWarned = false;
}

export type SenderProfileStateCode =
  | 'blocked' | 'deleted' | 'channel_blocked' | 'channel_deleted' | 'channel_inactive' | 'stopped' | 'dormant' | 'normal' | 'unknown';

export interface SenderProfileStateView {
  code: SenderProfileStateCode;
  label: string;
  tone: 'ok' | 'warn' | 'danger' | 'muted';
  /** 휴면 해제 단추(발신프로필 휴면만) */
  releasable: 'sender' | null;
}

const SENDER_TABLE: Record<SenderProfileStateCode, Omit<SenderProfileStateView, 'code'>> = {
  blocked: { label: '차단', tone: 'danger', releasable: null },
  deleted: { label: '삭제', tone: 'danger', releasable: null },
  channel_blocked: { label: '채널 차단', tone: 'danger', releasable: null },
  channel_deleted: { label: '채널 삭제', tone: 'danger', releasable: null },
  channel_inactive: { label: '채널 비활성', tone: 'warn', releasable: null },
  stopped: { label: '중지', tone: 'danger', releasable: null },
  dormant: { label: '휴면', tone: 'warn', releasable: 'sender' },
  normal: { label: '정상', tone: 'ok', releasable: null },
  unknown: { label: '확인 전', tone: 'muted', releasable: null },
};

export interface SenderStateInput { status?: string | null; block_yn?: string | null; dormant_yn?: string | null; imc_channel_status?: string | null }

/**
 * 발신프로필 판정 · 표시 한 곳 — 저장 글자 접기(A · NORMAL = 정상 · S = 중지 · D · DELETED = 삭제 · PENDING · 빈 값 = 확인 전) +
 *   차단 · 휴면 · 채널. 무거운 순 = 차단 > 삭제 > 채널 차단 > 채널 삭제(E · D) > 채널 비활성 > 중지 > 휴면 > 정상 > 확인 전.
 *   고객사 · 슈퍼 발신프로필 표(GET /senders state_view)와 템플릿 칩의 프로필 갈래(kakaoSendStateView)가 이 함수만 부른다.
 */
export function senderProfileStateView(row: SenderStateInput | null | undefined): SenderProfileStateView {
  const r = row ?? {};
  const status = String(r.status ?? '').trim().toUpperCase();
  const channel = oneOf(r.imc_channel_status, ['A', 'C', 'B', 'E', 'D'] as const);
  const code: SenderProfileStateCode =
    r.block_yn === 'Y' ? 'blocked'
      : status === 'D' || status === SENDER_PROFILE_DISABLED_STATUS ? 'deleted'
        : channel === 'B' ? 'channel_blocked'
          : channel === 'E' || channel === 'D' ? 'channel_deleted'
            : channel === 'C' ? 'channel_inactive'
              : status === 'S' ? 'stopped'
                : r.dormant_yn === 'Y' ? 'dormant'
                  : status === 'A' || status === 'NORMAL' ? 'normal'
                    : 'unknown';
  return { code, ...SENDER_TABLE[code] };
}

/** IMC 발신프로필 응답(getSender · listSenders 항목) → 판정 · 표시(저장 전 화면 = 가져오기 창 · 쓰기와 같은 읽기 imcSenderStateOf) */
export function imcSenderStateView(d: any): SenderProfileStateView {
  const s = imcSenderStateOf(d);
  return senderProfileStateView({ status: s.status, block_yn: s.block, dormant_yn: s.dormant, imc_channel_status: s.channel });
}

/**
 * SQL용: 발신프로필 「정상」 = senderProfileStateView 가 normal 을 내는 행과 같은 판정(★ 2026-12-03 C175 Codex 구현 1R #1).
 *   옛 = 채널 능력 · 고객 선호 채널 · 플래너 알림톡이 각자 `status = 'NORMAL'` 만 봐서 매시 동기화가 쓰는 정상 글자 A 를 놓쳤다.
 *   채널 칸은 DDL(C175-DDL-1) 전 DB 에도 돌도록 to_jsonb 로 읽는다(withTemplateStateViews 와 같은 꼴) · 사용 여부(is_active)는 부르는 쪽 조건.
 */
export function senderProfileNormalSql(alias: string): string {
  return `UPPER(TRIM(COALESCE(${alias}.status, ''))) IN ('A', 'NORMAL')`
    + ` AND ${alias}.block_yn IS DISTINCT FROM 'Y' AND ${alias}.dormant_yn IS DISTINCT FROM 'Y'`
    + ` AND COALESCE(UPPER(TRIM(to_jsonb(${alias}) ->> '${SENDER_CHANNEL_COLUMN}')), '') NOT IN ('B', 'C', 'D', 'E')`;
}

// ── 판정 · 표시 ─────────────────────────────────────────────────────────────

export type KakaoStateCode =
  | 'normal' | 'pending' | 'stopped' | 'dormant' | 'blocked'
  | 'sender_dormant' | 'sender_blocked' | 'sender_deleted'
  // ★ 2026-12-03 C175 B — 프로필 중지 · 채널 상태(발신프로필 판정 senderProfileStateView 의 무거운 상태 그대로)
  | 'sender_stopped' | 'sender_channel_blocked' | 'sender_channel_deleted' | 'sender_channel_inactive';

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
  sender_channel_blocked: { label: '채널 차단', tone: 'danger', releasable: null, blocksSend: false, rank: 2,
    reason: '카카오가 이 발신프로필의 카카오톡 채널을 차단했어요. 카카오 고객센터에 문의해 주세요.' },
  sender_channel_deleted: { label: '채널 삭제', tone: 'danger', releasable: null, blocksSend: false, rank: 2,
    reason: '이 발신프로필의 카카오톡 채널이 삭제됐거나 삭제 중이에요. 채널을 확인한 뒤 발신프로필을 다시 등록해 주세요.' },
  sender_channel_inactive: { label: '채널 비활성', tone: 'warn', releasable: null, blocksSend: false, rank: 2,
    reason: '이 발신프로필의 카카오톡 채널이 비활성 상태예요. 카카오톡 채널 관리자센터에서 채널을 확인해 주세요.' },
  sender_stopped: { label: '프로필 중지', tone: 'danger', releasable: null, blocksSend: false, rank: 2,
    reason: '카카오 쪽에서 발신프로필이 중지 상태예요. 발신프로필 관리에서 상태를 확인해 주세요.' },
};

export interface TemplateStateInput { imc_template_status?: string | null; imc_dormant_yn?: string | null; imc_block_yn?: string | null }

/** 발신프로필 판정 → 템플릿 칩 코드(휴면 · 정상 · 확인 전은 템플릿 상태 뒤에 본다 = null) */
const SENDER_HEAVY: Partial<Record<SenderProfileStateCode, KakaoStateCode>> = {
  blocked: 'sender_blocked', deleted: 'sender_deleted', channel_blocked: 'sender_channel_blocked',
  channel_deleted: 'sender_channel_deleted', channel_inactive: 'sender_channel_inactive', stopped: 'sender_stopped',
};

/**
 * 판정 · 표시 한 곳 — 가장 무거운 상태 하나(차단 > 프로필(차단 > 삭제 > 채널 차단 > 채널 삭제 > 채널 비활성 > 중지) > 중지 > 휴면 > 프로필 휴면 > 대기 > 정상).
 *   프로필 갈래 = senderProfileStateView 그대로(★ C175 B · 옛 'D' 만 보던 삭제 · 중지 · 채널 상태를 같은 접기로).
 *   아무 값도 모르면 null(칩 없음 · 지금 화면 그대로).
 */
export function kakaoSendStateView(template: TemplateStateInput | null | undefined, sender?: SenderStateInput | null): KakaoSendStateView | null {
  const t = template ?? {};
  const active = t.imc_template_status ? String(t.imc_template_status).trim().toUpperCase() : '';
  const pick = (code: KakaoStateCode): KakaoSendStateView => ({ code, ...TABLE[code] });
  const sv = senderProfileStateView(sender);
  if (t.imc_block_yn === 'Y') return pick('blocked');
  const heavy = SENDER_HEAVY[sv.code];
  if (heavy) return pick(heavy);
  if (active === 'S') return pick('stopped');
  if (t.imc_dormant_yn === 'Y') return pick('dormant');
  if (sv.code === 'dormant') return pick('sender_dormant');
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
              p.status AS sender_status, p.block_yn AS sender_block_yn, p.dormant_yn AS sender_dormant_yn,
              to_jsonb(p) ->> '${SENDER_CHANNEL_COLUMN}' AS sender_channel_status
         FROM kakao_templates t LEFT JOIN kakao_sender_profiles p ON p.id = t.profile_id
        WHERE t.id = ANY($1::uuid[])`;
    const r = await withImcStateColumns(() => run(sql(true), [ids]), () => run(sql(false), [ids]));
    for (const s of r.rows) states.set(String(s.id), s);
  }
  return rows.map((row) => {
    const s = row.id != null ? states.get(String(row.id)) : undefined;
    return {
      ...row,
      state_view: s ? kakaoSendStateView(s, {
        status: s.sender_status, block_yn: s.sender_block_yn, dormant_yn: s.sender_dormant_yn, imc_channel_status: s.sender_channel_status,
      }) : null,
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
