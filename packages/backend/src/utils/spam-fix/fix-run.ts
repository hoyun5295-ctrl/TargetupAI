/**
 * fix-run.ts — 스팸 문안 고치기의 일감 CT (★2026-12-22 C202 · ★2026-12-27 새 순서 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §20-1)
 *
 * 표 읽기 · 쓰기 · 새 글 보내기(한 통씩) · 보고 받기 · 확인 등록 · 이어 돌리기. 판단은 전부 fix-plan.ts(순수), 글쓰기는 fix-whole.ts 가 한다.
 *   한 일감 = spam_fix_runs 한 행(상태 = state 칸 · 쓸 때마다 rev + 1) · 새 글 = spam_fix_probes(글 하나 · 폰 하나 = 한 행 · slot = 글 번호).
 *   차례 = 스팸 검사 줄(spam-test-queue processSpamTestQueue)이 준다 → 줄에 서는 문 = registerSpamFixLane(순환 0 · 저쪽은 이 파일을 import 하지 않는다).
 *   확인(원문 3사 · 도착한 글의 나머지 통신사) = 지금 있는 일반 검사(enqueueSpamTest · 자동 무료) 한 번씩.
 *   시작하는 자리 둘(★2026-12-26) = AI 오퍼레이터의 카드(card · 요금제) · 막힌 무료 체험 검사(check · 검사마다 한 번 · 기본 꺼짐). 대행 · 유료 검사 창에서는 뺐다.
 *
 * ⛔ 새 글은 한 통마다 관문을 지난다(일감 열림 · 열린 자리 · 발신번호 권한 · 켜진 단말). 잠금을 쥔 채 MySQL · AI 를 기다리지 않는다.
 * ⛔ 고객이 쓴 글은 로그에 남기지 않는다.
 */
import { createHash, randomBytes } from 'crypto';
import { query, withTransaction, type TxRun } from '../../config/database';
import { insertTestSmsQueue } from '../sms-queue';
import { SUCCESS_CODES, PENDING_CODES, CARRIER_NETS, getCarrierLabel } from '../sms-result-map';
import { sendSystemAlert } from '../system-alert';
import { getCreditCost, kstDateTag } from '../ai-credit-calc';
import { InsufficientCreditError, hasCreditForStrict, isChargedByKey, isCreditEnabledStrict, settleCreditInTx } from '../ai-credit';
import { getOpt080Number } from '../messageUtils';
import { smsRowOverLimit, eucKrByteLength, LMS_MAX_BYTES } from '../message-byte';
import { smsTextPlaces } from '../message-sanitizer';
import { unsupportedSmsCharCodes } from '../sms-charset';
import { isDemoCompany } from '../demo-company';
import { loadActiveRules, evaluateContent } from '../spam-block';
import { KST_TODAY_START_SQL } from '../stats-aggregation';
import { fixOpenFor, diagCallbackAllowed } from '../spam-diag-gate';
import { SPAM_TRIAL_SOURCE, spamCustomerTestSql } from '../spam-trial';
import { computeMessageHash, decideUnconfirmed, enqueueSpamTest, fetchSpamQtmsgRows, registerSpamFixLane, resolveSpamReportTest, spamGatewayRejectionOf, spamReportHash, stripCarrierOriginTag, SPAM_ONE_PHONE_SQL } from '../spam-test-queue';
import { createCustomShortLink, customShortLinkUrl } from '../dm/dm-custom-short-link';
import {
  FIX_MAX_SENT, FIX_NEXT_SECONDS, FIX_ROUND_WAIT_MS, FIX_SOURCE, FIX_STATE_V, assembleFix, bare, canShorten, cutFrom, fixEndText, fixPhase, fixTagOf, hasAdHead, judgeFixCheck, judgeProbe, linkTarget, markOfResult,
  nextFixStep, recordAsk, recordCheck, recordTexts, roundSent, sameAsSent, startFixState, startText, textOf, wordsOf,
  type FixEnv, type FixMark, type FixMarks, type FixOwner, type FixProbeRow, type FixState, type FixStep, type FixText,
} from './fix-plan';
import { fixWhole, type PastText } from './fix-whole';

const LOG = '[spam-fix]';
/** 상한(설계서 §4-4) — 주소 물음 30분 + 검사 줄에서 기다리는 시간까지 */
export const FIX_RUN_MINUTES = 90;
export const FIX_ASK_MINUTES = 30;
export const FIX_CAP_PER_CALLBACK = 5;
export const FIX_CAP_TOTAL = 60;
/** 무료 체험에서 시작하는 고치기의 하루 전체 상한(유료 몫과 따로 센다) */
export const FIX_CAP_TRIAL = 20;
/** 늦은 보고가 답을 고칠 수 있는 때(우리가 보낸 글인지 알아보는 데는 기한이 없다) */
const FIX_LATE_MINUTES = 60;
const FIX_CYCLE_MS = 5_000;
export const FIX_TEXT_MAX = 2000;
export const FIX_LINK_TITLE = '스팸 문안 고치기에서 바꾼 주소';
/** 고쳐 주지 않는 글(설계서 §8 D3) — 다른 말 속 글자(「최대출력」 · 「구성인원」 · 「12/19금요일」)는 걸지 않는다 */
export const FIX_REFUSE_RE = /(?<![최확])대출|도박|카지노|바카라|스포츠\s?토토|(?<![가-힣])토토(?!로)|(?<![가-힣])성인|(?<![\d/.월일])19금(?![액요])/;
const TIMEOUT_TEXT = '시간이 지나 멈췄어요. 다시 시작해 주세요.';

type SqlRun = (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;

export interface FixRun {
  id: string; rev: number; companyId: string; userId: string; owner: FixOwner; parentTestId: string | null;
  callback: string; status: 'running' | 'asking' | 'done'; state: FixState; rounds: number; openedAtMs: number | null; askExpiresAt: string | null;
  resultSubject: string | null; resultText: string | null; endKind: string | null; endText: string | null; createdAt: string;
}
const RUN_COLS = `id, rev, company_id, user_id, owner, parent_test_id, callback, status, state, rounds, round_opened_at, ask_expires_at,
  result_subject, result_text, end_kind, end_text, created_at`;
const iso = (v: any): string | null => (v ? new Date(v).toISOString() : null);
const runOf = (x: any): FixRun => ({
  id: String(x.id), rev: Number(x.rev), companyId: String(x.company_id), userId: String(x.user_id), owner: x.owner, parentTestId: x.parent_test_id ? String(x.parent_test_id) : null,
  callback: String(x.callback), status: x.status, state: x.state as FixState, rounds: Number(x.rounds), openedAtMs: x.round_opened_at ? new Date(x.round_opened_at).getTime() : null,
  askExpiresAt: iso(x.ask_expires_at), resultSubject: x.result_subject ?? null, resultText: x.result_text ?? null, endKind: x.end_kind ?? null, endText: x.end_text ?? null, createdAt: iso(x.created_at)!,
});

// ─────────────── 표 유무(DDL 전 = 이 길을 건너뛴다 · 참은 기억 · 거짓은 5분 뒤 다시) ───────────────
let _ready = false;
let _absentUntil = 0;
export async function fixSchemaReady(): Promise<boolean> {
  if (_ready || Date.now() < _absentUntil) return _ready;
  const r = await query(`SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('spam_fix_runs', 'spam_fix_probes')`);
  _ready = Number(r.rows[0]?.n || 0) === 2;
  if (!_ready) _absentUntil = Date.now() + 5 * 60_000;
  return _ready;
}
/** 시험 전용 */
export function resetFixSchemaCache(): void { _ready = false; _absentUntil = 0; }

// ─────────────── 읽기 · 저장 ───────────────

/** 일감 하나 — lock = 행을 잠근다(트랜잭션 안) */
export async function readFixRun(id: string, run: SqlRun = query, lock = false): Promise<FixRun | null> {
  const r = await run(`SELECT ${RUN_COLS} FROM spam_fix_runs WHERE id = $1::uuid${lock ? ' FOR UPDATE' : ''}`, [id]);
  return r.rows[0] ? runOf(r.rows[0]) : null;
}

/**
 * 보낸 글의 답(글 · 통신사마다) — 확인(일반 검사)과 새 글을 표에서 읽는다. 늦게 온 도착 · 확인 문자의 답도 여기로 들어온다.
 *   통신사 하나에 폰이 여럿이면 하나라도 받으면 도착 · 같은 글을 다시 확인했으면 뒤의 답(못 받은 답은 앞의 답을 지우지 않는다).
 */
async function marksOf(r: Pick<FixRun, 'id' | 'companyId' | 'createdAt'>, s: FixState, run: SqlRun = query): Promise<FixMarks> {
  const got: Record<string, FixMark> = {};
  const put = (text: number, rows: Array<{ carrier: string; mark: FixMark }>) => {
    for (const c of new Set(rows.map((x) => x.carrier))) {
      const all = rows.filter((x) => x.carrier === c).map((x) => x.mark);
      const mark = (['pass', 'wait', 'slow', 'blocked', 'doubt'] as const).find((m) => all.includes(m)) ?? 'lost';
      if (mark !== 'lost' || !got[`${text}|${c}`]) got[`${text}|${c}`] = mark;
    }
  };
  if (s.rounds.length > 0) {
    const p = (await run(`SELECT slot, carrier, result, ok_at IS NOT NULL AND decided_at < NOW() - INTERVAL '${FIX_NEXT_SECONDS} seconds' AS slow FROM spam_fix_probes WHERE run_id = $1::uuid`, [r.id])).rows as any[];
    for (const i of new Set(p.map((x) => Number(x.slot)))) put(i, p.filter((x) => Number(x.slot) === i).map((x) => ({ carrier: String(x.carrier), mark: x.result === null && x.slow ? 'slow' : markOfResult(x.result === 'failed' || x.result === 'unknown' ? 'error' : x.result) })));
  }
  if (s.checks.length > 0) {
    const t = (await run(
      `SELECT t.variant_id, x.carrier, x.result FROM spam_filter_tests t JOIN spam_filter_test_results x ON x.test_id = t.id
        WHERE t.company_id = $2::uuid AND t.created_at >= $3::timestamptz AND t.batch_id = $1::uuid`, [r.id, r.companyId, r.createdAt])).rows as any[];
    s.checks.forEach((c, n) => put(c.text, t.filter((x) => x.variant_id === variantOf(s, n)).map((x) => ({ carrier: String(x.carrier), mark: markOfResult(x.result ?? 'error') }))));
  }
  return got;
}
/** 확인의 이름표 = FIX번호 · 체험에서 시작했으면 TFX번호(검사 줄에서 유료 뒤 차례 · spam-test-queue spamQueueHeads) */
const variantOf = (s: Pick<FixState, 'owner'>, n: number) => `${s.owner === 'check' ? 'TFX' : 'FIX'}${n + 1}`;
const nextOf = async (r: FixRun, run: SqlRun = query) => nextFixStep(r.state, r.state.end ? {} : await marksOf(r, r.state, run));

/**
 * 상태 저장 한 곳 — 내가 읽은 rev 일 때만 · 끝난 일감은 바꾸지 않는다. 다음 할 일이 「끝」이면 끝 칸까지 함께 적는다.
 *   ★ 1228 값이 붙은 일감(접수할 때 알린 값 = state.fee)이 찾았으면 크레딧을 걷는 것과 한 트랜잭션이다(둘 다 되거나 둘 다 없던 일) · 모자라면 글을 보관한 채 끝낸다(unpaid).
 *   ★ 1231 짧게 줄인 글로 찾았으면 걷지 않고 보관한다 → 고객이 짧아진 것을 보고 열 때 걷는다(openFixRun = 이미 끝난 일감 · §26).
 *   closeRound = 묶음을 닫는다 · status = 물음 · 물음 풀기. 돌려줌 = 저장했는가(그 사이 멈춤 · 다른 손 = 거짓).
 */
async function saveState(r: FixRun, next: FixState, opts: { closeRound?: boolean; status?: 'running' | 'asking' } = {}, run: SqlRun = query): Promise<boolean> {
  const { state } = await nextOf({ ...r, state: next }, run);
  if (state.end?.kind !== 'found' || !state.fee) return writeState(r, state, opts, run);
  if (r.status !== 'done' && textOf(state, state.end.text!).short !== undefined) return writeState(r, { ...state, end: { ...state.end, kind: 'unpaid', short: true } }, opts, run);
  const settle = async (tx: SqlRun) => {
    if ((await tx(`SELECT 1 FROM spam_fix_runs WHERE id = $1::uuid AND rev = $2 AND ${OPEN_SQL} FOR UPDATE`, [r.id, r.rev])).rows.length === 0) return false;
    const charged = await chargeFound(r, tx);
    return writeState(r, charged === null ? { ...state, end: { ...state.end!, kind: 'unpaid' } } : { ...state, charged }, opts, tx);
  };
  return run === query ? withTransaction(settle) : settle(run);
}
/** 아직 바꿀 수 있는 일감 — 도는 중 · 찾았지만 값을 내지 않아 보관한 것 */
const OPEN_SQL = `(status <> 'done' OR end_kind = 'unpaid')`;
async function writeState(r: FixRun, state: FixState, opts: { closeRound?: boolean; status?: 'running' | 'asking' }, run: SqlRun): Promise<boolean> {
  const end = state.end;
  const won = end && (end.kind === 'found' || end.kind === 'as_is') ? textOf(state, end.text ?? FIX_SOURCE) : null;
  const upd = await run(
    `UPDATE spam_fix_runs SET state = $3::jsonb, rev = rev + 1, updated_at = NOW(),
            status = $4::text, ask_expires_at = CASE WHEN $4::text = 'asking' THEN NOW() + INTERVAL '${FIX_ASK_MINUTES} minutes' END,
            round_opened_at = CASE WHEN $5 THEN NULL ELSE round_opened_at END, last_round_at = CASE WHEN $5 THEN NOW() ELSE last_round_at END,
            result_subject = $6, result_text = $7, end_kind = $8, end_text = $9, finished_at = CASE WHEN $4::text = 'done' THEN NOW() END
      WHERE id = $1::uuid AND rev = $2 AND ${OPEN_SQL}`,
    [r.id, r.rev, JSON.stringify(state), end ? 'done' : opts.status ?? 'running', !!opts.closeRound || !!end, won?.subject ?? null, won?.body ?? null, end?.kind ?? null, end ? fixEndText(end) : null],
  );
  return (upd.rowCount ?? 0) > 0;
}

// ─────────────── 크레딧(설계서 §24) ───────────────

const FIX_CREDIT_SOURCE = 'spam-fix';
/** 멱등키 = 회사 · 시작한 날(KST) · 글(유형 · 제목 · 본문 글자 그대로) → 같은 날 같은 글은 한 번만 걷는다 */
const chargeKey = (companyId: string, at: Date, t: FixText, lms: boolean) =>
  `${FIX_CREDIT_SOURCE}:${companyId}:${kstDateTag(at)}:${createHash('sha256').update(JSON.stringify([lms, t.subject, t.body])).digest('hex').slice(0, 32)}`;
const keyOf = (r: FixRun) => chargeKey(r.companyId, new Date(r.createdAt), r.state.source, r.state.env.lms);
/** 찾은 글의 값을 걷는다(결과를 저장하는 그 트랜잭션) — 돌려줌 = 이번에 걷은 크레딧(이미 냄 · 크레딧제 없음 = 0) · null = 모자람 · 원장에 못 적으면 던진다(저장도 없던 일 → 다음 주기) */
async function chargeFound(r: FixRun, run: SqlRun): Promise<number | null> {
  const cost = r.state.fee!;
  // 회사 행은 2초만 기다린다 — 그 회사의 다른 트랜잭션이 길어져도 모든 회사의 고치기가 함께 서지 않게(넘으면 던진다 → 저장도 없던 일 · 다음 주기)
  await run(`SELECT set_config('lock_timeout', '2s', true)`);
  await run(`SELECT 1 FROM companies WHERE id = $1::uuid FOR UPDATE`, [r.companyId]);
  await run('SAVEPOINT fix_charge');
  try {
    const o = await settleCreditInTx({ query: run }, { companyId: r.companyId, cost, source: FIX_CREDIT_SOURCE, createdBy: r.userId, idempotencyKey: keyOf(r) });
    return o === 'deducted' ? cost : 0;
  } catch (e) {
    if (!(e instanceof InsufficientCreditError)) throw e;
    await run('ROLLBACK TO SAVEPOINT fix_charge');
    return null;
  }
}
/** 보관한 결과 열기(충전한 뒤 · 짧아진 것을 본 뒤) — 같은 키로 걷고 연다 · 문자 0 · ok = 열렸다(이미 연 것도) · short = 아직 모자람 · gone = 보관한 결과가 아니다 */
export async function openFixRun(id: string): Promise<'ok' | 'short' | 'gone'> {
  return withTransaction(async (run) => {
    const r = await readFixRun(id, run, true);
    if (r?.endKind === 'found') return 'ok';
    if (r?.endKind !== 'unpaid') return 'gone';
    await saveState(r, { ...r.state, end: { ...r.state.end!, kind: 'found' } }, {}, run);
    return (await readFixRun(id, run))!.endKind === 'found' ? 'ok' : 'short';
  });
}

/** 일감 멈추기(그만하기 · 스위치 · 기한) — 잠근 행을 닫고 아직 줄에 있는 3사 확인도 닫는다 */
async function closeRun(r: FixRun, reason: string | undefined, run: SqlRun): Promise<void> {
  await saveState(r, { ...r.state, end: { kind: 'stopped', carriers: [], ...(reason ? { reason } : {}) } }, {}, run);
  await closeQueuedChecks(r.id, run);
}
const closeQueuedChecks = (runId: string, run: SqlRun) => run(
  `UPDATE spam_filter_tests SET status = 'completed', completed_at = NOW() WHERE batch_id = $1::uuid AND status = 'queued' AND variant_id ~ '^(FIX|TFX|AFX)[0-9]+$'`, [runId],
);
async function stopById(id: string, reason?: string, when: (r: FixRun) => boolean = () => true): Promise<boolean> {
  return withTransaction(async (run) => {
    const r = await readFixRun(id, run, true);
    if (!r || r.status === 'done' || !when(r)) return false;
    await closeRun(r, reason, run);
    return true;
  });
}
/** 그 검사에서 시작한 가장 최근 일감(의심 부분 한 줄 · 검사 창을 다시 열 때) */
export async function fixRunOfTest(parentTestId: string, run: SqlRun = query): Promise<FixRun | null> {
  if (!(await fixSchemaReady())) return null;
  const r = await run(`SELECT ${RUN_COLS} FROM spam_fix_runs WHERE parent_test_id = $1::uuid ORDER BY created_at DESC LIMIT 1`, [parentTestId]);
  return r.rows[0] ? runOf(r.rows[0]) : null;
}

const digits = (v: string) => String(v || '').replace(/\D/g, '');

// ─────────────── 시작 ───────────────

export type FixStartCode = 'schema' | 'demo' | 'off' | 'empty' | 'long' | 'subject' | 'chars' | 'callback' | 'refused' | 'device' | 'busy' | 'cap' | 'used' | 'differs' | 'price' | 'credit';
/** 그 체험 검사에서 고치기를 새로 시작할 수 있는가(막힌 체험 검사마다 한 번) — 답 없음 · 접수 거절 · 멈춤은 쓴 것으로 치지 않는다 */
export const trialFixLeft = (r: Pick<FixRun, 'endKind'> | null): boolean => !['found', 'as_is', 'not_found'].includes(r?.endKind ?? '');
export type FixStart = { ok: true; id: string } | { ok: false; code: FixStartCode; error: string; runId?: string };
const no = (code: FixStartCode, error: string, runId?: string): FixStart => ({ ok: false, code, error, ...(runId ? { runId } : {}) });

/**
 * 오늘 같은 번호로 같은 글을 세 통신사에 검사해 막힌 기록 → 그 통신사들(원문을 다시 보내지 않는다). 없으면 빈 목록.
 *   가장 최근의 온전한 검사(세 통신사 모두 통과 · 막힘) 하나만 본다 — 그 검사가 모두 통과면 다시 확인한다.
 *   제목은 보지 않는다 — 스팸 검사 창은 제목을 저장하지 않고, 본문이 같고 제목만 다른 글의 답은 늘 같았다(1227 기록 16개 모두).
 */
async function blockedToday(companyId: string, callback: string, type: 'SMS' | 'LMS', body: string, all: readonly string[]): Promise<string[]> {
  const rows = (await query(
    `SELECT t.id, x.carrier, x.result FROM spam_filter_tests t JOIN spam_filter_test_results x ON x.test_id = t.id
      WHERE t.company_id = $1::uuid AND REPLACE(t.callback_number, '-', '') = $2 AND t.message_hash = $3 AND t.status = 'completed' AND x.message_type = $4 AND t.created_at >= ${KST_TODAY_START_SQL}
      ORDER BY t.created_at DESC, t.id`, [companyId, digits(callback), computeMessageHash(body), type])).rows as any[];
  for (const id of new Set(rows.map((x) => String(x.id)))) {
    const own = rows.filter((x) => String(x.id) === id);
    const of = (c: string) => own.filter((x) => x.carrier === c).map((x) => x.result);
    if (!all.every((c) => of(c).length > 0 && of(c).every((v) => v === 'pass' || v === 'blocked'))) continue;
    return all.filter((c) => !of(c).includes('pass'));
  }
  return [];
}

/**
 * 고치기 시작(카드 · 체험 검사 창) — 자격을 보고 일감 한 행을 만든다(문자 0). 그 뒤는 일꾼이 이어 돌린다. 요금제는 라우트가 본다.
 *   carriers = 막힌 통신사(검사 창 = 부모 검사가 가렸다 · 카드 = 오늘 막힌 같은 글의 검사 · 없으면 원문 확인이 가린다) · lms = 부모 검사의 유형(없으면 글 길이로).
 */
export async function startFixRun(i: {
  companyId: string; userId: string; owner: FixOwner; body: string; subject?: string | null; callback: string; isAd: boolean; lms?: boolean; carriers?: string[];
  /** 부모 체험 검사 — sent = 그 검사가 보낸 글 · sample = 화면이 그 글을 만들 때 쓴 칸 이름 → 넣은 값 */
  parentTestId?: string | null; sent?: string; sample?: Record<string, string>;
  /** 남의 단축 URL 을 한줄로 짧은 주소로 먼저 바꾼다(카드의 선택) — 안 주면 찾기 전에 화면이 묻는다 */
  swapLinks?: boolean;
  /** 화면이 보여 준 값(카드) — 단가표와 같을 때만 시작한다 · 고객이 본 값 = 걷는 값 */
  fee?: number;
}): Promise<FixStart> {
  if (!(await fixSchemaReady())) return no('schema', '지금은 고칠 수 없어요. 잠시 뒤 다시 해 주세요.');
  if (await isDemoCompany(i.companyId)) return no('demo', '시연 계정에서는 문자를 보내지 않아요.');
  if (!(await fixOpenFor(i.owner, i.companyId))) return no('off', '아직 이 회사에는 열리지 않은 기능이에요.');
  const body = String(i.body || '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  const isAd = i.isAd || hasAdHead(body);
  const opt080 = isAd ? await getOpt080Number(i.userId, i.companyId) : '';
  const env0: FixEnv = { ad: isAd, lms: false, opt080, sample: i.sample ?? null };
  const subject = String(i.subject || '').replace(/\s+/g, ' ').trim();
  const lms = i.lms ?? (!!subject || smsRowOverLimit('S', assembleFix({ body, subject: '' }, env0).body));
  const source: FixText = { body, subject: lms ? subject : '' };
  const env: FixEnv = { ...env0, lms };
  if (!wordsOf(source, env).some((w) => w.f === 'b')) return no('empty', '고칠 문안을 넣어 주세요.');
  // 검사 창 = 그 검사가 실제로 보낸 글 그대로 확인한다(고친 글을 다시 검사하지 않고 넣으므로 확인한 글이 곧 그 글이어야 한다)
  if (i.sent !== undefined && !sameAsSent(source, env, i.sent)) return no('differs', '검사한 글과 지금 글이 달라 찾을 수 없어요.');
  const sent = assembleFix(source, env);
  if (body.length > FIX_TEXT_MAX || (lms && eucKrByteLength(sent.body) > LMS_MAX_BYTES)) return no('long', '문안이 너무 길어요. 문자로 보낼 수 있는 길이까지 줄여 주세요.');
  if (!lms && smsRowOverLimit('S', sent.body)) return no('long', '문안이 SMS 길이를 넘어요. 조금 줄여 주세요.');
  if (lms && !source.subject) return no('subject', '긴 문자는 제목이 있어야 보낼 수 있어요. 제목을 넣어 주세요.');
  if (unsupportedSmsCharCodes(sent.body, sent.subject).length > 0) {
    const where = smsTextPlaces([{ label: '문안', text: body }, { label: '제목', text: source.subject }]);
    return no('chars', `문자로 보낼 수 없는 글자가 있어요${where ? `: ${where}` : ''}.`);
  }
  if (!(await diagCallbackAllowed(i.companyId, i.userId, i.callback))) return no('callback', '등록된 발신번호를 골라 주세요.');
  if (FIX_REFUSE_RE.test(`${source.subject}\n${body}`) || evaluateContent(`${sent.subject}\n${sent.body}`, await loadActiveRules(), i.companyId).hits.some((h) => h.mode === 'block')) {
    return no('refused', fixEndText({ kind: 'refused', carriers: [] }));
  }
  const all = [...CARRIER_NETS];
  const dev = await query(`SELECT DISTINCT carrier FROM spam_filter_devices WHERE is_active = true`);
  if (!all.every((c) => dev.rows.some((d: any) => d.carrier === c))) return no('device', '지금은 검사할 수 없어요. 잠시 뒤 다시 해 주세요.');
  const fee = i.owner === 'card' ? getCreditCost(FIX_CREDIT_SOURCE) : 0;
  if (fee && i.fee !== fee) return no('price', '크레딧 안내가 바뀌었어요. 화면을 새로 고침한 뒤 다시 눌러 주세요.');   // 값을 보여 주지 않던 옛 화면 · 단가가 바뀐 화면
  if (fee && !(await hasCreditForStrict(i.companyId, fee, FIX_CREDIT_SOURCE)) && !(await isChargedByKey(i.companyId, chargeKey(i.companyId, new Date(), source, lms)))) {
    return no('credit', '크레딧이 부족합니다. 충전 후 다시 시도해주세요.');
  }
  const stopped = i.carriers ?? await blockedToday(i.companyId, i.callback, lms ? 'LMS' : 'SMS', sent.body, all);
  const carriers = all.filter((c) => stopped.includes(c));
  const cap = i.owner === 'check' ? FIX_CAP_TRIAL : FIX_CAP_TOTAL;

  const out = await withTransaction(async (run): Promise<FixStart | 'total'> => {
    // 시작은 한 줄로 선다(회사당 한 건 · 하루 상한이 모두 이 잠금 아래)
    await run(`SELECT pg_advisory_xact_lock(hashtext('spam_fix_start'))`);
    const open = await run(
      `SELECT id, user_id, callback, subject, source_text FROM spam_fix_runs WHERE company_id = $1::uuid AND status <> 'done' AND owner <> 'agency' LIMIT 1`, [i.companyId],
    );
    const o = open.rows[0];
    if (o) {
      const same = String(o.user_id) === i.userId && o.source_text === body && String(o.subject || '') === source.subject && o.callback === digits(i.callback);
      return same ? { ok: true, id: String(o.id) } : no('busy', '지금 고치는 글이 끝나면 시작할 수 있어요.', String(o.user_id) === i.userId ? String(o.id) : undefined);
    }
    if (i.owner === 'check' && !trialFixLeft(await fixRunOfTest(i.parentTestId!, run))) return no('used', '이 검사는 이미 고쳐 봤어요. 막힌 무료 검사마다 한 번씩 고쳐 볼 수 있어요.');
    const cnt = await run(
      `SELECT COUNT(*) FILTER (WHERE callback = $1)::int AS cb, COUNT(*) FILTER (WHERE (owner = 'check') = $2)::int AS total FROM spam_fix_runs WHERE created_at >= ${KST_TODAY_START_SQL}`, [digits(i.callback), i.owner === 'check'],
    );
    if (Number(cnt.rows[0]?.total || 0) >= cap) return 'total';
    if (Number(cnt.rows[0]?.cb || 0) >= FIX_CAP_PER_CALLBACK) return no('cap', '이 번호로 오늘 고칠 수 있는 횟수를 다 썼어요. 내일 다시 해 주세요.');
    const state: FixState = { ...startFixState({ owner: i.owner, all, carriers, source, env, links: i.swapLinks === undefined ? 'ask' : i.swapLinks ? 'yes' : undefined }), ...(fee ? { fee } : {}) };
    for (let n = 0; n < 20; n++) {
      const seed = randomBytes(2).toString('hex');   // 표의 유일 칸(글에는 붙지 않는다)
      const ins = await run(
        `INSERT INTO spam_fix_runs (seed, company_id, user_id, owner, parent_test_id, callback, message_type, is_ad, subject, source_text, state)
         VALUES ($1, $2::uuid, $3::uuid, $4, $5::uuid, $6, $7, $8, $9, $10, $11::jsonb) ON CONFLICT (seed) DO NOTHING RETURNING id`,
        [seed, i.companyId, i.userId, i.owner, i.parentTestId ?? null, digits(i.callback), lms ? 'LMS' : 'SMS', isAd, source.subject || null, body, JSON.stringify(state)],
      );
      if (ins.rows[0]) return { ok: true, id: String(ins.rows[0].id) };
    }
    throw new Error('일감 번호를 고르지 못했습니다');
  });
  if (out !== 'total') return out;
  void sendSystemAlert({ companyId: null, dedupKey: `spam-fix-cap:${i.owner}:${kstDateTag(new Date())}`, cooldownMs: 24 * 60 * 60 * 1000, message: `스팸 문안 고치기${i.owner === 'check' ? '(무료 체험)' : ''}가 오늘 전체 상한(${cap}건)에 닿았습니다. 새 고치기는 내일 열립니다.` }).catch(() => undefined);
  return no('cap', '오늘은 더 고칠 수 없어요. 내일 다시 해 주세요.');
}

// ─────────────── 묶음 보내기(차례를 받은 뒤) ───────────────

/** 관문의 조건(passGate 가 잠근 행 아래에서만 부른다) — 그 자리가 이 회사에 열려 있는가 · 발신번호 권한 · 조회가 던지면 저장점으로 되돌리고 닫힘으로 본다 */
async function gateOpen(r: FixRun, run: TxRun): Promise<boolean> {
  await run('SAVEPOINT fix_gate');
  try {
    return (await fixOpenFor(r.owner, r.companyId, run)) && (await diagCallbackAllowed(r.companyId, r.userId, r.callback, run));
  } catch (e: any) {
    await run('ROLLBACK TO SAVEPOINT fix_gate');
    console.warn(`${LOG} 관문 조회 실패 · 보내지 않고 멈춘다 run=${r.id}:`, e?.message || e);
    return false;
  }
}

/**
 * 발송 관문 하나 — 새 글 묶음 · 한 통 · 확인 등록이 모두 이것을 지난다. 일감 행을 잠그고 본다:
 *   [그만하기]가 먼저면 그 뒤로 0통 · 이쪽이 먼저면 저쪽이 이 저장을 기다린다.
 *   mine = 내가 하려던 그 일감 · 그 차례인가(아니면 아무것도 안 함) · 조건이 닫혔으면 일감을 닫는다 · 돌려줌 = 지났으면 그 일감.
 */
async function passGate(id: string, run: TxRun, mine: (r: FixRun) => boolean | Promise<boolean>): Promise<FixRun | null> {
  const r = await readFixRun(id, run, true);
  if (!r || r.status !== 'running' || !(await mine(r))) return null;
  if (await gateOpen(r, run)) return r;
  await closeRun(r, undefined, run);
  return null;
}

interface Shot { id: string; phone: string; type: 'SMS' | 'LMS'; subject: string; body: string }

/** 차례가 온 일감의 새 글 묶음을 연다 — 행을 먼저 모두 적고(커밋) 한 통마다 관문을 지나 보낸다 · 글은 실제로 나갈 그 글자 그대로 */
export async function openFixRound(id: string): Promise<boolean> {
  const got = await withTransaction(async (run): Promise<{ round: number; shots: Shot[]; callback: string } | null> => {
    let plan: { state: FixState; step: FixStep } | null = null;
    const r = await passGate(id, run, async (x) => { plan = x.openedAtMs === null ? await nextOf(x, run) : null; return plan?.step.do === 'send'; });
    const now = plan as { state: FixState; step: FixStep } | null; const go = now?.step;
    if (!r || !now || go?.do !== 'send') return null;
    const phones = ((await run(SPAM_ONE_PHONE_SQL)).rows as any[]).filter((d) => go.to.includes(String(d.carrier)));   // 통신사마다 한 대 = 글 하나 · 통신사 하나에 한 통
    const next = roundSent(now.state, go); const round = next.rounds.length; const type = next.env.lms ? 'LMS' as const : 'SMS' as const;
    const shots: Shot[] = [];
    for (const i of go.at) {
      const t = assembleFix(next.texts[i], next.env);
      for (const d of phones) {
        const ins = await run(
          `INSERT INTO spam_fix_probes (run_id, round, slot, kind, carrier, phone, message_type, tag, subject, body) VALUES ($1::uuid, $2, $3, 'text', $4, $5, $6, $7, $8, $9) RETURNING id`,
          [r.id, round, i, d.carrier, d.phone, type, fixTagOf(t.body), t.subject, t.body],
        );
        shots.push({ id: String(ins.rows[0].id), phone: String(d.phone), type, subject: t.subject, body: t.body });
      }
    }
    await run(`UPDATE spam_fix_runs SET state = $2::jsonb, rounds = $3, round_opened_at = NOW(), rev = rev + 1, updated_at = NOW() WHERE id = $1::uuid`, [r.id, JSON.stringify(next), round]);
    return { round, shots, callback: r.callback };
  });
  if (!got) return false;
  console.log(`${LOG} 묶음 시작 run=${id} round=${got.round} 문자=${got.shots.length}`);
  const deadline = Date.now() + FIX_ROUND_WAIT_MS / 2;
  for (const s of got.shots) {
    const go = await withTransaction(async (run) => {
      if (!(await passGate(id, run, (x) => x.openedAtMs !== null && x.rounds === got.round))) return 'gone';
      const on = await run(`SELECT 1 FROM spam_filter_devices WHERE phone = $1 AND is_active = true LIMIT 1`, [s.phone]);
      if (on.rows.length === 0) return 'skip';
      await run(`UPDATE spam_fix_probes SET decided_at = NOW() WHERE id = $1::uuid`, [s.id]);
      return 'go';
    });
    if (go === 'gone') return true;
    if (go === 'skip') continue;
    try {
      await insertTestSmsQueue(s.phone, got.callback, s.body, s.type, s.id, s.subject, undefined, { mysqlDeadline: deadline });
      await query(`UPDATE spam_fix_probes SET queued_at = NOW() WHERE id = $1::uuid`, [s.id]);
    } catch (e: any) {
      console.warn(`${LOG} 적재 실패(답 없음으로 닫힌다) probe=${s.id}:`, e?.message || e);
    }
  }
  return true;
}

// ─────────────── 답 ───────────────

const PROBE_COLS = `id, phone, created_at, decided_at, ok_at, fail_code, phone_at, result`;
/** 문자를 받은 때(모르면 = 앱 1.1 · 지금) */
const RECEIVED_SQL = (p: string) => `COALESCE(to_timestamp(${p}::double precision / 1000.0), NOW())`;
const ms = (v: any): number | null => (v ? new Date(v).getTime() : null);
const rowOf = (x: any): FixProbeRow => ({ id: String(x.id), phone: String(x.phone), sentAtMs: ms(x.decided_at) ?? ms(x.created_at)!, okAtMs: ms(x.ok_at), failed: x.fail_code !== null, phoneAtMs: ms(x.phone_at) });

/**
 * 보낸 새 글의 답을 본다 — 통신사 결과를 옮겨 적고, 가려진 글마다 결과를 적는다.
 *   열린 묶음은 다 가렸거나 다음 할 일이 이미 섰으면(막힌 통신사에 모두 도착한 글이 있다) 닫는다 → 남은 글은 닫힌 뒤에도 계속 가린다.
 */
async function settleProbes(id: string): Promise<void> {
  const r0 = await readFixRun(id);
  if (!r0 || r0.status !== 'running' || r0.rounds === 0) return;
  const wait = (await query(`SELECT id, decided_at, ok_at, fail_code FROM spam_fix_probes WHERE run_id = $1::uuid AND result IS NULL`, [id])).rows as any[];
  if (wait.length === 0 && r0.openedAtMs === null) return;
  for (const x of wait.filter((p) => p.decided_at && !p.ok_at && p.fail_code === null)) {
    const code = Number((await fetchSpamQtmsgRows(String(x.id)))[0]?.status_code);
    if (!Number.isFinite(code) || PENDING_CODES.includes(code)) continue;
    const ok = SUCCESS_CODES.includes(code);
    await query(ok ? `UPDATE spam_fix_probes SET ok_at = NOW() WHERE id = $1::uuid AND ok_at IS NULL` : `UPDATE spam_fix_probes SET fail_code = $2 WHERE id = $1::uuid`, ok ? [x.id] : [x.id, code]);
  }
  await withTransaction(async (run) => {
    const r = await readFixRun(id, run, true);
    if (!r || r.status !== 'running') return;
    // 행을 잠근다 — 이 사이에 온 보고는 이 저장이 끝난 뒤 「가린 글의 늦은 도착」으로 고친다(matchFixReport)
    const raw = (await run(`SELECT ${PROBE_COLS} FROM spam_fix_probes WHERE run_id = $1::uuid ORDER BY id FOR UPDATE`, [id])).rows as any[];
    const all = raw.map(rowOf); let left = 0;
    for (const x of raw.filter((p) => p.result === null)) {
      const j = judgeProbe(rowOf(x), all, Date.now());
      if (j) await run(`UPDATE spam_fix_probes SET result = $2 WHERE id = $1::uuid`, [x.id, j]); else left += 1;
    }
    if (r.openedAtMs !== null && (left === 0 || (await nextOf(r, run)).step.do !== 'wait')) await saveState(r, r.state, { closeRound: true }, run);
  });
}

/**
 * 폰 보고가 우리가 보낸 새 글의 것인가(보고 라우트 · 확인 문자 다음 · 일반 검사 앞) — 참 = 우리 글이다(일반 검사로 넘기지 않는다).
 *   근거 = 일반 검사와 같다(resolveSpamReportTest): 발신번호 · 유형 · 폰 · 글자 · 그 문자를 받기 전에 보낸 것 가운데 가장 최근(기한 없음 · 하루 뒤에 와도 우리 글) · 답을 고치는 것은 보낸 지 FIX_LATE_MINUTES 안만.
 *   ⛔ 그 뒤(받기 전)에 같은 글을 일반 검사로 보냈으면 그 검사의 보고다(찾은 글을 고객이 스팸 검사에 다시 넣는 길) → 넘긴다.
 *   옛 시험 글(★1227 앞 · 글 속 「[검사 ABCD01]」 · 「[한줄로 검사 확인] ABCD99」) = 표의 tag 가 그 번호표다 → 늦게 와도 우리 글로 받는다.
 */
export async function matchFixReport(o: Parameters<typeof resolveSpamReportTest>[0]): Promise<boolean> {
  const text = stripCarrierOriginTag(o.messageContent);
  if (!bare(text) || !(await fixSchemaReady())) return false;
  const sent = await query(
    `SELECT p.id, p.run_id, p.body, p.decided_at, p.decided_at > NOW() - INTERVAL '${FIX_LATE_MINUTES} minutes' AS fresh FROM spam_fix_probes p JOIN spam_fix_runs r ON r.id = p.run_id
      WHERE p.tag = ANY($1::text[]) AND p.phone = $2 AND p.carrier = $3 AND p.message_type = $4 AND r.callback = $5 AND p.decided_at <= ${RECEIVED_SQL('$6')} ORDER BY p.decided_at DESC`,
    [[fixTagOf(text), /검사(?:\s*확인\s*\])?\s*([GHJKLMNPQRSTVWXZ]{4}\d{2})(?![0-9A-Z])/.exec(text)?.[1]].filter(Boolean), o.devicePhone, o.carrier, o.messageType, o.senderClean, o.receivedAtMs]);
  const p = (sent.rows as any[]).find((x) => bare(x.body) === bare(text));
  if (!p) return false;
  const after = await query(
    `SELECT 1 FROM spam_filter_tests t JOIN spam_filter_test_results x ON x.test_id = t.id
      WHERE t.message_hash = $1 AND x.phone = $2 AND x.carrier = $3 AND x.message_type = $4 AND REPLACE(t.callback_number, '-', '') = $5 AND t.status IN ('active', 'completed')
        AND t.created_at > $7::timestamptz AND t.created_at <= ${RECEIVED_SQL('$6')} LIMIT 1`, [spamReportHash(text), o.devicePhone, o.carrier, o.messageType, o.senderClean, o.receivedAtMs, p.decided_at]);
  if (after.rows.length > 0) return false;
  if (!p.fresh) return true;
  await query(`UPDATE spam_fix_probes SET phone_at = COALESCE(phone_at, NOW()), result = CASE WHEN result IS NOT NULL THEN 'pass' END WHERE id = $1::uuid`, [p.id]);
  // 뒤에 보낸 글이 왔다 = 그 폰은 받고 있다 → 앞서 보낸 글이 안 온 것은 막힘이다(확인 문자를 더 보내지 않는다 · 확인 문자의 답과 같은 근거)
  const doubt = await query(
    `SELECT x.id FROM spam_filter_test_results x JOIN spam_filter_tests t ON t.id = x.test_id
      WHERE t.batch_id = $1::uuid AND x.phone = $2 AND x.carrier = $3 AND x.result = 'unconfirmed' AND t.completed_at < $4::timestamptz`, [p.run_id, o.devicePhone, o.carrier, p.decided_at]);
  for (const x of doubt.rows as any[]) await decideUnconfirmed(String(x.id), 'blocked');
  return true;
}

// ─────────────── 이어 돌리기 ───────────────

/**
 * 이 회사가 보내 본 글(90일 · 최근 것부터) — 새 글의 바탕과 피할 글(fix-whole). ⛔ 회사 하나 안에서만 읽는다.
 *   도착 = 세 통신사 모두 통과한 검사 · 찾기가 내놓은 글 / 막힘 = 하나라도 막은 검사 · 막힌 새 글. 확인 판(한 통신사만 물은 것)과 못 가린 검사는 넣지 않는다.
 */
async function pastTexts(r: FixRun): Promise<PastText[]> {
  const type = r.state.env.lms ? 'LMS' : 'SMS';
  const rows = (await query(
    `SELECT subject, body, ok FROM (
       SELECT t.subject, CASE WHEN $2 = 'LMS' THEN t.message_content_lms ELSE t.message_content_sms END AS body, bool_and(COALESCE(x.result, '') = 'pass') AS ok, t.created_at AS at
         FROM spam_filter_tests t JOIN spam_filter_test_results x ON x.test_id = t.id
        WHERE t.company_id = $1::uuid AND x.message_type = $2 AND t.status = 'completed' AND t.created_at > NOW() - INTERVAL '90 days' AND ${spamCustomerTestSql('t')}
        GROUP BY t.id HAVING bool_or(x.result = 'blocked') OR (bool_and(COALESCE(x.result, '') = 'pass') AND COUNT(DISTINCT x.carrier) = $3)
       UNION ALL SELECT result_subject, result_text, true, finished_at FROM spam_fix_runs
        WHERE company_id = $1::uuid AND message_type = $2 AND end_kind = 'found' AND created_at > NOW() - INTERVAL '90 days'
       UNION ALL SELECT p.subject, p.body, false, p.decided_at FROM spam_fix_probes p JOIN spam_fix_runs f ON f.id = p.run_id
        WHERE f.company_id = $1::uuid AND p.message_type = $2 AND p.kind = 'text' AND p.result = 'blocked' AND f.created_at > NOW() - INTERVAL '90 days'
     ) z WHERE COALESCE(body, '') <> '' ORDER BY at DESC LIMIT 1000`, [r.companyId, type, r.state.all.length])).rows as any[];
  return rows.map((x) => ({ subject: String(x.subject ?? ''), body: String(x.body), ok: x.ok === true }));
}

/** 새 글을 쓰는 중인 일감(이 프로세스 · 재시작 = 다시 부른다) — 원문 확인과 함께 돈다 → 다 쓰면 그때의 최신 상태에 넣는다 */
const _writing = new Set<string>();
function write(id: string): void {
  if (_writing.has(id)) return;
  _writing.add(id);
  void writeNow(id).catch((e: any) => console.error(`${LOG} 새로 쓴 글 저장 오류 run=${id}:`, e?.message || e)).finally(() => _writing.delete(id));
}
/** 자리를 잡은 뒤 다시 읽는다 — 부른 쪽이 읽고 나서 앞 쓰기가 글을 저장했으면 같은 글을 또 쓰지 않는다(Codex 짧은 글 1R #4) */
async function writeNow(id: string): Promise<void> {
  const r = await readFixRun(id);
  if (!r || r.status !== 'running' || !(await nextOf(r)).write) return;
  await pastTexts(r).catch((e: any) => { console.error(`${LOG} 보내 본 글 읽기 실패(바탕 없이 쓴다) run=${r.id}:`, e?.message || e); return [] as PastText[]; })
    .then((past) => fixWhole({ companyId: r.companyId, userId: r.userId }, { text: startText(r.state), source: r.state.source, env: r.state.env, spent: r.state.texts, past }))
    .catch((e: any) => { console.error(`${LOG} 새로 쓰기 실패 run=${r.id}:`, e?.message || e); return null; })   // 답 없음으로 센다(세 번이면 멈춘다)
    .then((got) => withTransaction(async (run) => {
      const now = await readFixRun(r.id, run, true);
      if (now?.status === 'running') await saveState(now, recordTexts(now.state, got && got.texts), {}, run);
    }));
}

/** 주소들을 한줄로 짧은 주소로(하나라도 못 만들면 null · http 없이 적은 주소는 그 꼴 그대로) — 부르는 쪽 트랜잭션 안에서 만든다(되돌리면 링크도 사라진다) */
async function shortLinks(r: FixRun, urls: readonly string[], run: TxRun): Promise<Record<string, string> | null> {
  const out: Record<string, string> = {};
  await run('SAVEPOINT fix_links');
  for (const u of urls) {
    const link = canShorten(u, r.state.env) ? await createCustomShortLink({ companyId: r.companyId, userId: r.userId, targetUrl: linkTarget(u), title: FIX_LINK_TITLE, run }) : null;
    const full = link ? customShortLinkUrl(link.code) : null; const to = full && linkTarget(u) !== u ? full.replace(/^https:\/\//, '') : full;
    if (!to) { await run('ROLLBACK TO SAVEPOINT fix_links'); return null; }
    out[u] = to;
  }
  return out;
}
/** 주소 물음을 닫는다(고객의 답 · 시작할 때 고른 것) — 잠근 일감에서만 부른다 · 만들었지만 글에 넣지 못한 링크(단문 90바이트)는 되돌린다 */
async function settleUrls(r: FixRun, state: FixState, urls: readonly string[] | null, run: TxRun): Promise<boolean> {
  const links = urls && await shortLinks(r, urls, run); const next = recordAsk(state, links, (t) => state.env.lms || !smsRowOverLimit('S', assembleFix(t, state.env).body));
  if (links && !next.linked) await run('ROLLBACK TO SAVEPOINT fix_links');
  return saveState(r, next, {}, run);
}

/**
 * 확인 = 지금 있는 일반 검사 한 번 · 물을 통신사 = step.carriers — 이 차례의 검사가 있으면 본다 · 없으면 건다.
 *   등록 = 검사 행을 넣는 그 트랜잭션에서 관문을 지난다(admit = passGate) → [그만하기]가 먼저면 등록 0 · 등록이 먼저면 닫는 쪽이 그 검사를 본다.
 */
async function stepCheck(r: FixRun, step: Extract<FixStep, { do: 'check' }>): Promise<void> {
  const { state } = r; const variantId = variantOf(state, state.checks.length);
  const had = (await query(`SELECT id, status FROM spam_filter_tests WHERE batch_id = $1::uuid AND variant_id = $2 ORDER BY created_at LIMIT 1`, [r.id, variantId])).rows[0];
  if (!had) {
    const { body } = step;
    const q = await enqueueSpamTest({
      companyId: r.companyId, userId: r.userId, callbackNumber: r.callback, messageType: state.env.lms ? 'LMS' : 'SMS', ...(state.env.lms ? { messageContentLms: body, subject: step.subject } : { messageContentSms: body }),
      source: 'auto_ai', skipPrepaid: true, rendered: true, onePhone: true, variantId, batchId: r.id, ...(step.carriers.length < state.all.length ? { onlyCarriers: step.carriers } : {}),
      admit: async (run) => !!(await passGate(r.id, run, (x) => x.rev === r.rev))
        && (await run(`SELECT 1 FROM spam_filter_tests WHERE batch_id = $1::uuid AND variant_id = $2 LIMIT 1`, [r.id, variantId])).rows.length === 0,
    });
    // 등록을 되돌리면 관문의 닫기도 함께 되돌아간다 → 한 번 더 지나 닫는다(닫힌 것이 아니면 = 다른 손이 먼저 걸었다 · 다음 주기가 본다)
    if (q.errorCode === 'NOT_ADMITTED') { await withTransaction((run) => passGate(r.id, run, () => true)); return; }
    if (!q.ok) {
      const rejected = q.errorCode === 'SMS_UNSUPPORTED_CHARS' || q.errorCode === 'SMS_TOO_LONG';
      await saveState(r, recordCheck(state, step, rejected ? { error: 'failed', reason: q.error } : { error: 'no_reply' }));
    }
    return;
  }
  const rows = (await query(`SELECT carrier, result FROM spam_filter_test_results WHERE test_id = $1::uuid`, [had.id])).rows.map((x: any) => ({ carrier: String(x.carrier), result: x.result ?? null }));
  const j = judgeFixCheck(String(had.status), rows, step.carriers);
  if (!j) return;
  const reason = j.error ? await spamGatewayRejectionOf(String(had.id)) : null;
  await saveState(r, recordCheck(state, step, reason ? { error: 'failed', reason } : j));
}

/** 묶음이 열려 있지 않은 일감의 다음 한 걸음(보내기는 줄이 차례를 준다) · 새 글은 원문 확인 · 보낸 글의 답을 기다리는 동안에도 쓴다 */
async function stepRun(id: string): Promise<void> {
  let r = await readFixRun(id);
  if (!r || r.status !== 'running') return;
  const { state, step, write: now } = await nextOf(r);
  if (r.openedAtMs !== null) { if (now) write(id); return; }
  if (step.do === 'check' && !state.now) {   // 어느 글을 어느 통신사에 확인하는지 먼저 적는다
    if (!(await saveState(r, { ...state, now: { text: step.text, to: step.carriers } }))) return;
    r = await readFixRun(id);
    if (!r || r.status !== 'running') return;
  }
  if (step.do === 'end') { await saveState(r, state); return; }
  if (step.do === 'check') await stepCheck(r, step);   // 쓰기보다 먼저 — 등록은 읽은 상태가 그대로일 때만 된다(쓰기가 먼저 끝나면 한 주기 늦는다)
  if (now) write(id);
  if (step.do !== 'ask') return;
  if (!step.auto) { await saveState(r, state, { status: 'asking' }); return; }
  await withTransaction(async (run) => { const x = await readFixRun(id, run, true); if (x?.status === 'running' && x.rev === r.rev) await settleUrls(x, state, step.urls, run); });
}

let _running = false;
/** 한 주기(5초) — 기한 지난 일감 닫기 → 보낸 글의 답 → 다음 한 걸음 */
export async function runSpamFixCycle(): Promise<void> {
  if (_running || !(await fixSchemaReady())) return;
  _running = true;
  try {
    const late = await query(
      `SELECT id FROM spam_fix_runs WHERE status <> 'done' AND owner <> 'agency' AND (created_at < NOW() - INTERVAL '${FIX_RUN_MINUTES} minutes' OR (status = 'asking' AND ask_expires_at < NOW()))`,
    );
    for (const x of late.rows as any[]) await stopById(String(x.id), TIMEOUT_TEXT, (r) => Date.now() - Date.parse(r.createdAt) >= FIX_RUN_MINUTES * 60_000 || (r.status === 'asking' && Date.parse(r.askExpiresAt!) <= Date.now()));
    // 없앤 자리(대행 · 유료 검사 창)에서 시작한 옛 일감(★2026-12-26) · 옛 순서의 일감(★2026-12-27 · 상태 꼴과 문자 수 상한이 다르다) — 이어 돌릴 수 없으니 닫는다
    const old = await query(
      `SELECT r.id FROM spam_fix_runs r WHERE r.status <> 'done' AND (r.state->>'v' IS DISTINCT FROM '${FIX_STATE_V}'
          OR (r.owner <> 'card' AND NOT EXISTS (SELECT 1 FROM spam_filter_tests t WHERE t.id = r.parent_test_id AND t.source = $1)))`, [SPAM_TRIAL_SOURCE],
    );
    for (const x of old.rows as any[]) await stopById(String(x.id));
    const open = await query(`SELECT id FROM spam_fix_runs WHERE status = 'running' ORDER BY created_at`);
    for (const x of open.rows as any[]) {
      await settleProbes(String(x.id)).then(() => stepRun(String(x.id))).catch((e: any) => console.error(`${LOG} 일감 오류 run=${x.id}:`, e?.message || e));
    }
  } finally {
    _running = false;
  }
}

/** 줄에 선 일감(다음 할 일 = 새 글 보내기) — 카드 = 사람 줄 · 체험 = 그 뒤(자동 줄) */
export async function fixQueueHeads(): Promise<Array<{ id: string; companyId: string; lane: 0 | 1; atMs: number }>> {
  if (!(await fixSchemaReady())) return [];
  const rows = (await query(`SELECT ${RUN_COLS}, COALESCE(last_round_at, created_at) AS at FROM spam_fix_runs WHERE status = 'running' AND round_opened_at IS NULL AND state->>'v' = '${FIX_STATE_V}'`)).rows as any[];
  const out: Array<{ id: string; companyId: string; lane: 0 | 1; atMs: number }> = [];
  for (const x of rows) {
    const r = runOf(x);
    const step = await nextOf(r).then((n) => n.step.do, (e: any) => { console.error(`${LOG} 상태 읽기 오류 run=${r.id}:`, e?.message || e); return null; });
    if (step === 'send') out.push({ id: r.id, companyId: r.companyId, lane: r.owner === 'card' ? 0 : 1, atMs: ms(x.at)! });
  }
  return out;
}
/** 도는 묶음이 있는가 — 3분이 넘은 묶음은 세지 않는다(닫지 못한 일감 하나가 모든 스팸 검사를 세우지 않게 · 정상 = 2분 안팎에 닫힌다) */
async function fixRoundOpen(): Promise<boolean> {
  return (await fixSchemaReady()) && (await query(`SELECT 1 FROM spam_fix_runs WHERE round_opened_at > NOW() - INTERVAL '3 minutes' LIMIT 1`)).rows.length > 0;
}

let _timer: ReturnType<typeof setInterval> | null = null;
/** 일꾼(app.ts) — 검사 줄에 자리를 등록하고 5초마다 이어 돌린다 */
export function startSpamFixWorker(): void {
  if (_timer) return;
  registerSpamFixLane({ heads: fixQueueHeads, busy: fixRoundOpen, open: openFixRound });
  _timer = setInterval(() => { void runSpamFixCycle().catch((e: any) => console.error(`${LOG} 주기 오류:`, e?.message || e)); }, FIX_CYCLE_MS);
}

// ─────────────── 화면 ───────────────

/** 화면이 읽는 일감 한 건 — 결과 글은 고객이 넣은 꼴 그대로(우리가 붙인 광고 표기 0) */
export async function fixRunView(r: FixRun) {
  const done = r.status === 'done';
  const got = done ? {} : await marksOf(r, r.state); const { step, state: seen } = done ? { step: null, state: r.state } : nextFixStep(r.state, got);
  const won = r.state.texts?.[r.state.end?.text ?? FIX_SOURCE];   // 옛 꼴(v 1)로 끝난 기록에는 texts 가 없다
  const cut = won?.short === undefined ? null : cutFrom(r.state.source, won);
  const waiting = r.status === 'running' && r.openedAtMs === null && step?.do === 'send'
    ? Number((await query(`SELECT COUNT(*)::int AS n FROM spam_filter_tests WHERE status IN ('queued', 'active')`)).rows[0]?.n || 0) + ((await fixRoundOpen()) ? 1 : 0) : 0;
  // 이 글에 보낸 시험 문자 = 새 글(발송 줄에 실린 것) + 확인(줄에서 닫혀 나가지 않은 확인은 빼고)
  const sent = Number((await query(
    `SELECT (SELECT COUNT(*) FROM spam_fix_probes WHERE run_id = $1::uuid AND queued_at IS NOT NULL)
          + (SELECT COUNT(*) FROM spam_filter_tests t JOIN spam_filter_test_results x ON x.test_id = t.id
              WHERE t.company_id = $2::uuid AND t.created_at >= $3::timestamptz AND t.batch_id = $1::uuid AND (t.status = 'active' OR x.result IS NOT NULL)) AS n`, [r.id, r.companyId, r.createdAt])).rows[0].n);
  return {
    id: r.id, status: r.status, owner: r.owner, phase: done ? null : fixPhase(r.state, got), waiting, sent, max: FIX_MAX_SENT, /** 걷은 크레딧 */ charged: r.state.charged ?? 0,
    /** 보관한 결과를 여는 값(그 밖 = null) — 같은 날 같은 글을 다른 일감에서 이미 냈거나 크레딧제가 없는 회사면 0(걷는 쪽과 같다) */
    due: r.endKind === 'unpaid' ? (!(await isCreditEnabledStrict(r.companyId)) || await isChargedByKey(r.companyId, keyOf(r)) ? 0 : r.state.fee ?? 0) : null, callback: r.callback, isAd: r.state.env.ad, createdAt: r.createdAt,
    blocked: done ? [] : seen.carriers.map(getCarrierLabel),
    source: { subject: r.state.source.subject, body: r.state.source.body },
    /** 찾은 글이 짧게 줄인 글이면 = 글자 수(넣은 글 → 찾은 글) · 빠진 내용. 보관한 글도 이것만은 보여 준다(보고 열지 정한다) */
    short: cut && { ...cut, gone: won!.short! },
    ask: r.status === 'asking' && step?.do === 'ask' ? { urls: step.urls, expiresAt: r.askExpiresAt } : null,
    end: done ? { kind: r.endKind, text: r.endText, body: r.resultText, subject: r.resultSubject, carriers: r.state.all.map(getCarrierLabel), retry: trialFixLeft(r) } : null,
  };
}

/** 볼 수 있는 일감(그 회사 · 담당자 = 자기 것 · 옛 대행 일감은 화면에 없다) */
export async function readFixRunFor(id: string, companyId: string, ownerId: string | null): Promise<FixRun | null> {
  const r = await readFixRun(id);
  return r && r.companyId === companyId && (r.owner === 'card' || r.owner === 'check') && (ownerId === null || r.userId === ownerId) ? r : null;
}
export async function listFixRuns(companyId: string, ownerId: string | null): Promise<Array<{ id: string; status: string; endKind: string | null; title: string; callback: string; createdAt: string }>> {
  const r = await query(
    `SELECT id, status, end_kind, source_text, callback, created_at FROM spam_fix_runs
      WHERE company_id = $1::uuid AND owner <> 'agency' AND ($2::uuid IS NULL OR user_id = $2::uuid) ORDER BY created_at DESC LIMIT 20`,
    [companyId, ownerId],
  );
  return (r.rows as any[]).map((x) => ({
    id: String(x.id), status: String(x.status), endKind: x.end_kind ?? null, callback: String(x.callback), createdAt: iso(x.created_at)!,
    title: String(x.source_text).split('\n').map((l: string) => l.trim()).find((l: string) => l && !/^[(（]\s*광고\s*[)）]$/.test(l))?.slice(0, 60) ?? '',
  }));
}
/** [그만하기] — 닫고 커밋한 뒤 돌려준다(그 뒤 새로 관문을 지나는 글 0) */
export const stopFixRun = (id: string): Promise<boolean> => stopById(id, '그만했어요.');
/** 주소 물음의 답 — 물음이 열려 있고 기한 안이고 고객이 본 그 주소들일 때만(한 일감에 두 번 물을 수 있다 · 열어 둔 다른 창의 앞 물음) · 거짓 = 늦었다 */
export async function answerFixUrl(id: string, swap: boolean, urls: readonly unknown[]): Promise<boolean> {
  return withTransaction(async (run) => {
    const r = await readFixRun(id, run, true);
    if (!r || r.status !== 'asking' || Date.parse(r.askExpiresAt!) <= Date.now()) return false;
    const { state, step } = await nextOf(r, run);
    if (step.do !== 'ask' || JSON.stringify(step.urls) !== JSON.stringify(urls)) return false;
    return settleUrls(r, state, swap ? step.urls : null, run);
  });
}
