/**
 * fix-run.ts — 스팸 문안 고치기의 일감 CT (★2026-12-22 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §5 · §6)
 *
 * 표 읽기 · 쓰기 · 묶음 보내기 · 보고 받기 · 기억 · 마지막 확인 · 이어 돌리기. 판단은 전부 fix-plan.ts(순수)가 한다.
 *   한 일감 = spam_fix_runs 한 행(상태 = state 칸 · 쓸 때마다 rev + 1) · 시험 글 = spam_fix_probes · 기억 = spam_fix_facts.
 *   차례 = 스팸 검사 줄(spam-test-queue processSpamTestQueue)이 준다 → 줄에 서는 문 = registerSpamFixLane(순환 0 · 저쪽은 이 파일을 import 하지 않는다).
 *   확인(원문 · 한 통씩 좁히기 · 마지막) = 지금 있는 일반 검사(enqueueSpamTest · 자동 무료) 한 번씩 · 찾는 동안은 막힌 통신사에만(★2026-12-26 저녁 · 문자 수).
 *   시작하는 자리 둘(★2026-12-26) = AI 오퍼레이터의 카드(card · 요금제) · 막힌 무료 체험 검사(check · 검사마다 한 번 · 기본 꺼짐). 대행 · 유료 검사 창에서는 뺐다.
 *
 * ⛔ 시험 글은 한 통마다 관문을 지난다(일감 열림 · 열린 자리 · 발신번호 권한 · 켜진 단말). 잠금을 쥔 채 MySQL · AI 를 기다리지 않는다.
 * ⛔ 고객이 쓴 글은 로그에 남기지 않는다.
 */
import { randomInt } from 'crypto';
import { query, withTransaction, type TxRun } from '../../config/database';
import { insertTestSmsQueue } from '../sms-queue';
import { SUCCESS_CODES, PENDING_CODES, CARRIER_NETS, getCarrierLabel } from '../sms-result-map';
import { sendSystemAlert } from '../system-alert';
import { kstDateTag } from '../ai-credit-calc';
import { getOpt080Number } from '../messageUtils';
import { smsRowOverLimit, eucKrByteLength, LMS_MAX_BYTES } from '../message-byte';
import { smsTextPlaces } from '../message-sanitizer';
import { unsupportedSmsCharCodes } from '../sms-charset';
import { isDemoCompany } from '../demo-company';
import { loadActiveRules, evaluateContent } from '../spam-block';
import { KST_TODAY_START_SQL } from '../stats-aggregation';
import { fixOpenFor, diagCallbackAllowed } from '../spam-diag-gate';
import { SPAM_TRIAL_SOURCE } from '../spam-trial';
import { enqueueSpamTest, fetchSpamQtmsgRows, spamGatewayRejectionOf, registerSpamFixLane } from '../spam-test-queue';
import { createCustomShortLink, customShortLinkUrl } from '../dm/dm-custom-short-link';
import {
  FIX_ROUND_WAIT_MS, assembleFix, changedLines, factsOf, fixEndText, fixProgress, fixSeed, fixTagOf, hasAdHead, judgeFixCheck, judgeFixRound, nextFixStep,
  canShorten, linkTarget, recordAsk, recordCheck, recordRecall, recordRound, recordWide, recordWords, roundSent, sameAsSent, startFixState, wordsOf,
  type FixEnv, type FixOwner, type FixRow, type FixState, type FixText,
} from './fix-plan';
import { fixWide, fixWords, keepsWhole } from './fix-words';

const LOG = '[spam-fix]';
/** 상한(설계서 §4-4) — 장문은 확인 한 번에 약 100초(★1227 실측 24번 44분) → 서른 번 + 묶음이 60분에 걸린다 */
export const FIX_RUN_MINUTES = 90;
export const FIX_ASK_MINUTES = 30;
export const FIX_CAP_PER_CALLBACK = 5;
export const FIX_CAP_TOTAL = 60;
/** 무료 체험에서 시작하는 고치기의 하루 전체 상한(유료 몫과 따로 센다) */
export const FIX_CAP_TRIAL = 20;
const FIX_MEMORY_DAYS = 90;
/** 늦은 보고가 답을 고칠 수 있는 때(번호표를 알아보는 데는 기한이 없다) */
const FIX_LATE_MINUTES = 60;
const FIX_CYCLE_MS = 5_000;
export const FIX_TEXT_MAX = 2000;
export const FIX_LINK_TITLE = '스팸 문안 고치기에서 바꾼 주소';
const CONTROL = 'control';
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
  const r = await query(`SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('spam_fix_runs', 'spam_fix_probes', 'spam_fix_facts')`);
  _ready = Number(r.rows[0]?.n || 0) === 3;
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
 * 상태 저장 한 곳 — 내가 읽은 rev 일 때만 · 끝난 일감은 바꾸지 않는다. 다음 할 일이 「끝」이면 끝 칸까지 함께 적는다.
 *   closeRound = 묶음을 닫는다 · status = 물음 · 물음 풀기. 돌려줌 = 저장했는가(그 사이 멈춤 · 다른 손 = 거짓).
 */
async function saveState(r: FixRun, next: FixState, opts: { closeRound?: boolean; status?: 'running' | 'asking' } = {}, run: SqlRun = query): Promise<boolean> {
  const { state } = nextFixStep(next);
  const end = state.end;
  const won = end && (end.kind === 'found' || end.kind === 'as_is');
  const upd = await run(
    `UPDATE spam_fix_runs SET state = $3::jsonb, rev = rev + 1, updated_at = NOW(),
            status = $4::text, ask_expires_at = CASE WHEN $4::text = 'asking' THEN NOW() + INTERVAL '${FIX_ASK_MINUTES} minutes' END,
            round_opened_at = CASE WHEN $5 THEN NULL ELSE round_opened_at END, last_round_at = CASE WHEN $5 THEN NOW() ELSE last_round_at END,
            result_subject = $6, result_text = $7, fixes = $8::jsonb, end_kind = $9, end_text = $10, finished_at = CASE WHEN $4::text = 'done' THEN NOW() END
      WHERE id = $1::uuid AND rev = $2 AND status <> 'done'`,
    [r.id, r.rev, JSON.stringify(state), end ? 'done' : opts.status ?? 'running', !!opts.closeRound || !!end,
      won ? state.text.subject : null, won ? state.text.body : null, won ? JSON.stringify(changedLines(state.source, state.text)) : null, end?.kind ?? null, end ? fixEndText(end) : null],
  );
  return (upd.rowCount ?? 0) > 0;
}

/** 일감 멈추기(그만하기 · 스위치 · 기한) — 잠근 행을 닫고 아직 줄에 있는 3사 확인도 닫는다 */
async function closeRun(r: FixRun, reason: string | undefined, run: SqlRun): Promise<void> {
  await saveState(r, { ...r.state, round: null, end: { kind: 'stopped', carriers: [], exprs: [], ...(reason ? { reason } : {}) } }, {}, run);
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

// ─────────────── 기억(§5) ───────────────

const digits = (v: string) => String(v || '').replace(/\D/g, '');
/** 이 회사 · 이 발신번호의 기억 — 혼자 막힌 말 · 통한 바꿈(막힌 적 있는 바꿈은 뺀다) · 막힌 바꿈 */
export async function readFixFacts(companyId: string, callback: string): Promise<{ blocked: string[]; swaps: Array<{ expr: string; to: string }>; dead: Set<string> }> {
  const r = await query(
    `SELECT f.kind, f.expr, f.replaced_to, BOOL_OR(f.verdict = 'blocked') AS blocked, BOOL_OR(f.verdict = 'pass' AND r.end_kind = 'found') AS passed
       FROM spam_fix_facts f LEFT JOIN spam_fix_runs r ON r.id = f.probe_run_id
      WHERE f.company_id = $1::uuid AND f.callback = $2 AND f.last_at > NOW() - INTERVAL '${FIX_MEMORY_DAYS} days'
      GROUP BY f.kind, f.expr, f.replaced_to ORDER BY SUM(f.seen) DESC, MAX(f.last_at) DESC, MIN(f.probe_slot)`,
    [companyId, digits(callback)],
  );
  const swaps: Array<{ expr: string; to: string }> = []; const dead = new Set<string>(); const blocked: string[] = [];
  for (const x of r.rows as any[]) {
    if (x.kind === 'alone') { if (x.blocked) blocked.push(String(x.expr)); continue; }
    if (x.blocked) dead.add(`${x.expr}|${x.replaced_to}`);
    else if (x.passed && !swaps.some((s) => s.expr === x.expr)) swaps.push({ expr: String(x.expr), to: String(x.replaced_to) });
  }
  return { blocked, swaps, dead };
}
async function noteFixFacts(r: FixRun, round: number, facts: ReturnType<typeof factsOf>, run: SqlRun): Promise<void> {
  for (const f of facts) {
    await run(
      `INSERT INTO spam_fix_facts (company_id, callback, carrier, kind, expr, replaced_to, verdict, probe_run_id, probe_round, probe_slot)
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::uuid, $9, $10)
       ON CONFLICT (company_id, callback, carrier, kind, expr, replaced_to) DO UPDATE
          SET verdict = EXCLUDED.verdict, seen = spam_fix_facts.seen + 1, probe_run_id = EXCLUDED.probe_run_id, probe_round = EXCLUDED.probe_round, probe_slot = EXCLUDED.probe_slot, last_at = NOW()`,
      [r.companyId, digits(r.callback), f.carrier, f.kind, f.expr.slice(0, 200), f.to.slice(0, 200), f.verdict, r.id, round, f.probe],
    );
  }
}

// ─────────────── 시작 ───────────────

export type FixStartCode = 'schema' | 'demo' | 'off' | 'empty' | 'long' | 'chars' | 'callback' | 'refused' | 'device' | 'busy' | 'cap' | 'used' | 'differs';
/** 그 체험 검사에서 고치기를 새로 시작할 수 있는가(막힌 체험 검사마다 한 번) — 답 없음 · 접수 거절 · 멈춤은 쓴 것으로 치지 않는다 */
export const trialFixLeft = (r: Pick<FixRun, 'endKind'> | null): boolean => !['found', 'as_is', 'not_found'].includes(r?.endKind ?? '');
export type FixStart = { ok: true; id: string } | { ok: false; code: FixStartCode; error: string; runId?: string };
const no = (code: FixStartCode, error: string, runId?: string): FixStart => ({ ok: false, code, error, ...(runId ? { runId } : {}) });

/**
 * 고치기 시작(카드 · 체험 검사 창) — 자격을 보고 일감 한 행을 만든다(문자 0). 그 뒤는 일꾼이 이어 돌린다. 요금제는 라우트가 본다.
 *   carriers = ①부터 볼 통신사(카드 = 셋 다 · 검사 창 = 막힌 통신사) · lms = 부모 검사의 유형(없으면 글 길이로).
 */
export async function startFixRun(i: {
  companyId: string; userId: string; owner: FixOwner; body: string; subject?: string | null; callback: string; isAd: boolean; lms?: boolean; carriers?: string[];
  /** 부모 체험 검사 — sent = 그 검사가 보낸 글 · sample = 화면이 그 글을 만들 때 쓴 칸 이름 → 넣은 값 */
  parentTestId?: string | null; sent?: string; sample?: Record<string, string>;
  /** 남의 단축 URL 을 한줄로 짧은 주소로 먼저 바꾼다(카드의 선택) — 안 주면 찾기 전에 화면이 묻는다 */
  swapLinks?: boolean;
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
  const sent = assembleFix(source, env, 'GGGG01');   // 번호표까지 붙인 가장 긴 꼴
  if (body.length > FIX_TEXT_MAX || (lms && eucKrByteLength(sent.body) > LMS_MAX_BYTES)) return no('long', '문안이 너무 길어요. 문자로 보낼 수 있는 길이까지 줄여 주세요.');
  if (!lms && smsRowOverLimit('S', assembleFix(source, env).body)) return no('long', '문안이 SMS 길이를 넘어요. 조금 줄여 주세요.');
  if (unsupportedSmsCharCodes(sent.body, sent.subject).length > 0) {
    const where = smsTextPlaces([{ label: '문안', text: body }, { label: '제목', text: source.subject }]);
    return no('chars', `문자로 보낼 수 없는 글자가 있어요${where ? `: ${where}` : ''}.`);
  }
  if (!(await diagCallbackAllowed(i.companyId, i.userId, i.callback))) return no('callback', '등록된 발신번호를 골라 주세요.');
  if (FIX_REFUSE_RE.test(`${source.subject}\n${body}`) || evaluateContent(`${sent.subject}\n${sent.body}`, await loadActiveRules(), i.companyId).hits.some((h) => h.mode === 'block')) {
    return no('refused', fixEndText({ kind: 'refused', carriers: [], exprs: [] }));
  }
  const all = [...CARRIER_NETS];
  const dev = await query(`SELECT DISTINCT carrier FROM spam_filter_devices WHERE is_active = true`);
  if (!all.every((c) => dev.rows.some((d: any) => d.carrier === c))) return no('device', '지금은 검사할 수 없어요. 잠시 뒤 다시 해 주세요.');
  const facts = await readFixFacts(i.companyId, i.callback);
  const carriers = i.carriers?.length ? all.filter((c) => i.carriers!.includes(c)) : all;
  const cap = i.owner === 'check' ? FIX_CAP_TRIAL : FIX_CAP_TOTAL;

  const out = await withTransaction(async (run): Promise<FixStart | 'total'> => {
    // 시작은 한 줄로 선다(회사당 한 건 · 하루 상한 · 번호표 앞 글자가 모두 이 잠금 아래)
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
    for (let n = 0; n < 20; n++) {
      const seed = fixSeed(randomInt);
      const state = startFixState({ owner: i.owner, all, carriers, source, env, known: { blocked: facts.blocked, swaps: facts.swaps }, seed, links: i.swapLinks === undefined ? 'ask' : i.swapLinks ? 'yes' : undefined });
      const ins = await run(
        `INSERT INTO spam_fix_runs (seed, company_id, user_id, owner, parent_test_id, callback, message_type, is_ad, subject, source_text, state)
         VALUES ($1, $2::uuid, $3::uuid, $4, $5::uuid, $6, $7, $8, $9, $10, $11::jsonb) ON CONFLICT (seed) DO NOTHING RETURNING id`,
        [seed, i.companyId, i.userId, i.owner, i.parentTestId ?? null, digits(i.callback), lms ? 'LMS' : 'SMS', isAd, source.subject || null, body, JSON.stringify(state)],
      );
      if (ins.rows[0]) return { ok: true, id: String(ins.rows[0].id) };
    }
    throw new Error('번호표 앞 글자를 고르지 못했습니다');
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
 * 발송 관문 하나 — 시험 글 묶음 · 한 통 · 3사 확인 등록이 모두 이것을 지난다. 일감 행을 잠그고 본다:
 *   [그만하기]가 먼저면 그 뒤로 0통 · 이쪽이 먼저면 저쪽이 이 저장을 기다린다.
 *   mine = 내가 하려던 그 일감 · 그 차례인가(아니면 아무것도 안 함) · 조건이 닫혔으면 일감을 닫는다 · 돌려줌 = 지났으면 그 일감.
 */
async function passGate(id: string, run: TxRun, mine: (r: FixRun) => boolean): Promise<FixRun | null> {
  const r = await readFixRun(id, run, true);
  if (!r || r.status !== 'running' || !mine(r)) return null;
  if (await gateOpen(r, run)) return r;
  await closeRun(r, undefined, run);
  return null;
}

interface Shot { id: string; phone: string; type: 'SMS' | 'LMS'; subject: string; body: string }

/** 차례가 온 일감의 묶음을 연다 — 행을 먼저 모두 적고(커밋) 한 통마다 관문을 지나 보낸다 · 확인 글이 마지막 */
export async function openFixRound(id: string): Promise<boolean> {
  const got = await withTransaction(async (run): Promise<{ round: number; shots: Shot[]; callback: string } | null> => {
    const r = await passGate(id, run, (x) => x.openedAtMs === null && nextFixStep(x.state).step.do === 'send');
    if (!r) return null;
    const { state, step } = nextFixStep(r.state);
    if (step.do !== 'send') return null;
    const cs = [...new Set(step.probes.flatMap((p) => p.carriers))];
    const dev = await run(`SELECT carrier, phone FROM spam_filter_devices WHERE is_active = true AND carrier = ANY($1::text[]) ORDER BY carrier, phone`, [cs]);
    const next = roundSent(state);
    const list = [
      ...step.probes.flatMap((p) => dev.rows.filter((d: any) => p.carriers.includes(d.carrier)).map((d: any) => ({ slot: p.probe, kind: p.kind as string, d, tag: p.tag, type: p.lms ? 'LMS' as const : 'SMS' as const, subject: p.subject, body: p.body }))),
      ...dev.rows.map((d: any) => ({ slot: 99, kind: CONTROL, d, tag: step.control.tag, type: 'SMS' as const, subject: '', body: step.control.body })),
    ];
    const shots: Shot[] = [];
    for (const x of list) {
      const ins = await run(
        `INSERT INTO spam_fix_probes (run_id, round, slot, kind, carrier, phone, message_type, tag, subject, body) VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [r.id, next.rounds, x.slot, x.kind, x.d.carrier, x.d.phone, x.type, x.tag, x.subject, x.body],
      );
      shots.push({ id: String(ins.rows[0].id), phone: String(x.d.phone), type: x.type, subject: x.subject, body: x.body });
    }
    await run(`UPDATE spam_fix_runs SET state = $2::jsonb, rounds = $3, round_opened_at = NOW(), rev = rev + 1, updated_at = NOW() WHERE id = $1::uuid`, [r.id, JSON.stringify(next), next.rounds]);
    return { round: next.rounds, shots, callback: r.callback };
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

// ─────────────── 묶음 닫기 ───────────────

const PROBE_COLS = `id, slot, kind, carrier, phone, decided_at, ok_at, fail_code, phone_at`;
const rowOf = (x: any): FixRow => ({
  id: String(x.id), probe: Number(x.slot), control: x.kind === CONTROL, carrier: String(x.carrier), phone: String(x.phone),
  okAtMs: x.ok_at ? new Date(x.ok_at).getTime() : null, failed: x.fail_code !== null, phoneAtMs: x.phone_at ? new Date(x.phone_at).getTime() : null,
});

/** 열린 묶음을 본다 — 통신사 결과를 옮겨 적고, 판정이 섰으면 결과 · 기억 · 다음 상태를 한 트랜잭션에 */
async function settleRound(id: string): Promise<void> {
  const r0 = await readFixRun(id);
  if (!r0 || r0.status !== 'running' || r0.openedAtMs === null) return;
  const rows = (await query(`SELECT ${PROBE_COLS} FROM spam_fix_probes WHERE run_id = $1::uuid AND round = $2`, [id, r0.rounds])).rows as any[];
  for (const x of rows.filter((p) => p.decided_at && !p.ok_at && p.fail_code === null)) {
    const code = Number((await fetchSpamQtmsgRows(String(x.id)))[0]?.status_code);
    if (!Number.isFinite(code) || PENDING_CODES.includes(code)) continue;
    const ok = SUCCESS_CODES.includes(code);
    await query(ok ? `UPDATE spam_fix_probes SET ok_at = NOW() WHERE id = $1::uuid AND ok_at IS NULL` : `UPDATE spam_fix_probes SET fail_code = $2 WHERE id = $1::uuid`, ok ? [x.id] : [x.id, code]);
  }
  const silent = await withTransaction(async (run) => {
    const r = await readFixRun(id, run, true);
    if (!r || r.status !== 'running' || r.openedAtMs === null || r.rounds !== r0.rounds) return [];
    // 시험 글 행을 잠근다 — 이 사이에 온 보고는 이 저장이 끝난 뒤 「닫힌 묶음의 늦은 도착」으로 고친다(matchFixReport)
    const now = (await run(`SELECT ${PROBE_COLS} FROM spam_fix_probes WHERE run_id = $1::uuid AND round = $2 ORDER BY id FOR UPDATE`, [id, r.rounds])).rows.map(rowOf);
    const j = judgeFixRound(now, r.openedAtMs, Date.now());
    if (!j) return [];
    await run(
      `UPDATE spam_fix_probes p SET result = v.result FROM UNNEST($1::uuid[], $2::text[]) AS v(id, result) WHERE p.id = v.id`, [j.results.map((x) => x.id), j.results.map((x) => x.result)],
    );
    const s = recordRound(r.state, j.answers, j.failed);
    await noteFixFacts(r, r.rounds, factsOf(s).filter((f) => j.answers.some((a) => a.probe === f.probe && a.carrier === f.carrier)), run);
    await saveState(r, s, { closeRound: true }, run);
    return j.silent;
  });
  for (const x of silent) {
    void sendSystemAlert({
      companyId: null, dedupKey: `spam-probe-device:${x.carrier}:${x.phone}`,
      message: `스팸 검사 단말 확인 필요(${x.carrier} ${x.phone}). 스팸 문안 고치기의 확인 문자를 ${Math.round(FIX_ROUND_WAIT_MS / 1000)}초 안에 보고하지 않았습니다(발신번호가 막혔을 수도 있습니다).`,
    }).catch(() => undefined);
  }
}

/**
 * 폰 보고가 시험 글의 것인가(보고 라우트 · 확인 문자 다음 · 일반 검사 앞) — 참 = 우리가 낸 번호표다(일반 검사로 넘기지 않는다).
 *   알아보는 데 기한은 없다(하루 뒤에 와도 시험 글) · 답을 고치는 것은 보낸 지 FIX_LATE_MINUTES 안만. 닫힌 묶음이면 결과 · 기억을 통과로 고친다.
 */
export async function matchFixReport(o: { devicePhone: string; carrier: string; messageContent: string }): Promise<boolean> {
  const tag = fixTagOf(o.messageContent);
  if (!tag || !(await fixSchemaReady())) return false;
  const known = await query(`SELECT 1 FROM spam_fix_probes WHERE tag = $1 AND phone = $2 AND carrier = $3 LIMIT 1`, [tag, o.devicePhone, o.carrier]);
  if (known.rows.length === 0) return false;
  const got = await query(
    `UPDATE spam_fix_probes SET phone_at = COALESCE(phone_at, NOW()), result = CASE WHEN result IS NOT NULL THEN 'pass' END
      WHERE tag = $1 AND phone = $2 AND carrier = $3 AND decided_at > NOW() - INTERVAL '${FIX_LATE_MINUTES} minutes' RETURNING run_id, round, slot, result`,
    [tag, o.devicePhone, o.carrier],
  );
  for (const x of got.rows as any[]) {
    if (x.result) await query(`UPDATE spam_fix_facts SET verdict = 'pass', last_at = NOW() WHERE probe_run_id = $1::uuid AND probe_round = $2 AND probe_slot = $3 AND carrier = $4 AND verdict = 'blocked'`, [x.run_id, x.round, x.slot, o.carrier]);
  }
  return true;
}

// ─────────────── 이어 돌리기 ───────────────

/** 바꿀 말을 찾는 중인 일감(이 프로세스 · 재시작 = 다시 부른다 · 답은 rev 가 그대로일 때만 저장) */
const _thinking = new Set<string>();
function think(r: FixRun, work: () => Promise<FixState>): void {
  if (_thinking.has(r.id)) return;
  _thinking.add(r.id);
  void work().then((next) => saveState(r, next)).catch((e: any) => console.error(`${LOG} 바꿀 말 오류 run=${r.id}:`, e?.message || e)).finally(() => _thinking.delete(r.id));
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
  const links = urls && await shortLinks(r, urls, run); const next = recordAsk(state, links);
  if (links && state.linkFirst && !next.linked) await run('ROLLBACK TO SAVEPOINT fix_links');
  return saveState(r, next, {}, run);
}

/**
 * 확인 = 지금 있는 일반 검사 한 번(§6-5) · 물을 통신사 = step.carriers — 이 차례의 검사가 있으면 본다 · 없으면 건다.
 *   이름표 = FIX번호 · 체험에서 시작했으면 TFX번호(검사 줄에서 유료 뒤 차례 · spam-test-queue spamQueueHeads).
 *   등록 = 검사 행을 넣는 그 트랜잭션에서 관문을 지난다(admit = passGate) → [그만하기]가 먼저면 등록 0 · 등록이 먼저면 닫는 쪽이 그 검사를 본다.
 */
async function stepCheck(r: FixRun, state: FixState, step: { body: string; subject: string; carriers: string[] }): Promise<void> {
  const variantId = `${r.owner === 'check' ? 'TFX' : 'FIX'}${state.finals + state.checkErrors + 1}`;
  const had = (await query(`SELECT id, status FROM spam_filter_tests WHERE batch_id = $1::uuid AND variant_id = $2 ORDER BY created_at LIMIT 1`, [r.id, variantId])).rows[0];
  if (!had) {
    const { body } = step;
    const q = await enqueueSpamTest({
      companyId: r.companyId, userId: r.userId, callbackNumber: r.callback, messageType: state.env.lms ? 'LMS' : 'SMS', ...(state.env.lms ? { messageContentLms: body, subject: step.subject } : { messageContentSms: body }),
      source: 'auto_ai', skipPrepaid: true, rendered: true, variantId, batchId: r.id, ...(step.carriers.length < state.all.length ? { onlyCarriers: step.carriers } : {}),
      admit: async (run) => !!(await passGate(r.id, run, (x) => x.rev === r.rev))
        && (await run(`SELECT 1 FROM spam_filter_tests WHERE batch_id = $1::uuid AND variant_id = $2 LIMIT 1`, [r.id, variantId])).rows.length === 0,
    });
    // 등록을 되돌리면 관문의 닫기도 함께 되돌아간다 → 한 번 더 지나 닫는다(닫힌 것이 아니면 = 다른 손이 먼저 걸었다 · 다음 주기가 본다)
    if (q.errorCode === 'NOT_ADMITTED') { await withTransaction((run) => passGate(r.id, run, () => true)); return; }
    if (!q.ok) {
      const rejected = q.errorCode === 'SMS_UNSUPPORTED_CHARS' || q.errorCode === 'SMS_TOO_LONG';
      await saveState(r, recordCheck(state, rejected ? { error: 'failed', carriers: step.carriers, reason: q.error } : { error: 'no_reply', carriers: step.carriers }));
    }
    return;
  }
  const rows = (await query(`SELECT carrier, result FROM spam_filter_test_results WHERE test_id = $1::uuid`, [had.id])).rows.map((x: any) => ({ carrier: String(x.carrier), result: x.result ?? null }));
  const j = judgeFixCheck(String(had.status), rows, step.carriers);
  if (!j) return;
  const reason = 'error' in j ? await spamGatewayRejectionOf(String(had.id)) : null;
  await saveState(r, recordCheck(state, reason && 'error' in j ? { error: 'failed', carriers: j.carriers, reason } : j));
}

/** 묶음이 열려 있지 않은 일감의 다음 한 걸음(보내기는 줄이 차례를 준다) */
async function stepRun(id: string): Promise<void> {
  const r = await readFixRun(id);
  if (!r || r.status !== 'running' || r.openedAtMs !== null) return;
  const { state, step } = nextFixStep(r.state);
  const who = { companyId: r.companyId, userId: r.userId };
  if (step.do === 'end') { await saveState(r, state); return; }
  if (step.do === 'recall') { think(r, async () => recordRecall(state, await keepsWhole(who, step.from, step.text, state.env))); return; }
  if (step.do === 'words') {
    think(r, async () => { const f = await readFixFacts(r.companyId, r.callback); const i = { env: state.env, asks: step.asks, ...f };
      return step.wide ? recordWide(state, await fixWide(who, { ...i, wide: step.wide })) : recordWords(state, await fixWords(who, { ...i, text: state.text })); });
    return;
  }
  if (step.do === 'check') { await stepCheck(r, state, step); return; }
  if (step.do !== 'ask') return;
  if (!step.auto) { await saveState(r, state, { status: 'asking' }); return; }
  await withTransaction(async (run) => { const now = await readFixRun(id, run, true); if (now?.status === 'running' && now.rev === r.rev) await settleUrls(now, state, step.urls, run); });
}

let _running = false;
/** 한 주기(5초) — 기한 지난 일감 닫기 → 열린 묶음 판정 → 나머지 일감 한 걸음 */
export async function runSpamFixCycle(): Promise<void> {
  if (_running || !(await fixSchemaReady())) return;
  _running = true;
  try {
    const late = await query(
      `SELECT id FROM spam_fix_runs WHERE status <> 'done' AND owner <> 'agency' AND (created_at < NOW() - INTERVAL '${FIX_RUN_MINUTES} minutes' OR (status = 'asking' AND ask_expires_at < NOW()))`,
    );
    for (const x of late.rows as any[]) await stopById(String(x.id), TIMEOUT_TEXT, (r) => Date.now() - Date.parse(r.createdAt) >= FIX_RUN_MINUTES * 60_000 || (r.status === 'asking' && Date.parse(r.askExpiresAt!) <= Date.now()));
    // 없앤 자리(대행 · 유료 검사 창)에서 시작한 옛 일감(★2026-12-26) — 받을 곳이 없으니 닫는다
    const old = await query(
      `SELECT r.id FROM spam_fix_runs r WHERE r.status <> 'done' AND r.owner <> 'card' AND NOT EXISTS (SELECT 1 FROM spam_filter_tests t WHERE t.id = r.parent_test_id AND t.source = $1)`, [SPAM_TRIAL_SOURCE],
    );
    for (const x of old.rows as any[]) await stopById(String(x.id));
    const open = await query(`SELECT id, round_opened_at IS NOT NULL AS opened FROM spam_fix_runs WHERE status = 'running' ORDER BY created_at`);
    for (const x of open.rows as any[]) {
      await (x.opened ? settleRound(String(x.id)) : stepRun(String(x.id))).catch((e: any) => console.error(`${LOG} 일감 오류 run=${x.id}:`, e?.message || e));
    }
  } finally {
    _running = false;
  }
}

/** 줄에 선 일감(다음 할 일 = 묶음 보내기) — 카드 = 사람 줄 · 체험 = 그 뒤(자동 줄) */
export async function fixQueueHeads(): Promise<Array<{ id: string; companyId: string; lane: 0 | 1; atMs: number }>> {
  if (!(await fixSchemaReady())) return [];
  const r = await query(`SELECT id, company_id, owner, state, COALESCE(last_round_at, created_at) AS at FROM spam_fix_runs WHERE status = 'running' AND round_opened_at IS NULL`);
  const wantsSend = (x: any) => { try { return nextFixStep(x.state as FixState).step.do === 'send'; } catch (e: any) { console.error(`${LOG} 상태 읽기 오류 run=${x.id}:`, e?.message || e); return false; } };
  return (r.rows as any[]).filter(wantsSend).map((x) => ({ id: String(x.id), companyId: String(x.company_id), lane: x.owner === 'card' ? 0 : 1, atMs: new Date(x.at).getTime() }));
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

/** 화면이 읽는 일감 한 건 — 바꾼 곳 · 결과 글은 고객이 넣은 꼴 그대로(광고 표기 · 번호표 0) */
export async function fixRunView(r: FixRun) {
  const p = fixProgress(r.state);
  const waiting = r.status === 'running' && r.openedAtMs === null && nextFixStep(r.state).step.do === 'send'
    ? Number((await query(`SELECT COUNT(*)::int AS n FROM spam_filter_tests WHERE status IN ('queued', 'active')`)).rows[0]?.n || 0) + ((await fixRoundOpen()) ? 1 : 0) : 0;
  // 이 글에 보낸 시험 문자 = 묶음(발송 줄에 실린 것) + 확인(줄에서 닫혀 나가지 않은 확인은 빼고)
  const sent = Number((await query(
    `SELECT (SELECT COUNT(*) FROM spam_fix_probes WHERE run_id = $1::uuid AND queued_at IS NOT NULL)
          + (SELECT COUNT(*) FROM spam_filter_tests t JOIN spam_filter_test_results x ON x.test_id = t.id
              WHERE t.company_id = $2::uuid AND t.created_at >= $3::timestamptz AND t.batch_id = $1::uuid AND (t.status = 'active' OR x.result IS NOT NULL)) AS n`, [r.id, r.companyId, r.createdAt])).rows[0].n);
  const label = (cs: readonly string[]) => cs.map(getCarrierLabel);
  const done = r.status === 'done';
  return {
    id: r.id, status: r.status, owner: r.owner, phase: p.phase, note: p.note, waiting, sent, known: p.known, callback: r.callback, isAd: r.state.env.ad, createdAt: r.createdAt,
    source: { subject: r.state.source.subject, body: r.state.source.body },
    found: p.found.map((x) => ({ carriers: label(x.carriers), text: x.text })),
    // first = 찾기 전에 묻는다(아직 어느 통신사가 그 주소를 막는지 모른다)
    ask: r.status === 'asking' ? { first: !!r.state.linkFirst, urls: p.urls, carriers: label([...new Set(r.state.causes.filter((c) => c.url && c.to === null).flatMap((c) => Object.keys(c.by)))]), expiresAt: r.askExpiresAt } : null,
    end: done ? { kind: r.endKind, text: r.endText, body: r.resultText, subject: r.resultSubject, fixes: r.resultText === null ? [] : changedLines(r.state.source, { body: r.resultText, subject: r.resultSubject ?? '' }), carriers: label(r.state.all), retry: trialFixLeft(r), without: r.state.end?.without ?? null } : null,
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
    const { state, step } = nextFixStep(r.state);
    if (step.do !== 'ask' || JSON.stringify(step.urls) !== JSON.stringify(urls)) return false;
    return settleUrls(r, state, swap ? step.urls : null, run);
  });
}
