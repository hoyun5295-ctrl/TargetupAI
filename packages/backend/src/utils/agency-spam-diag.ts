/**
 * agency-spam-diag.ts — 대행발송 스팸 검사 루프의 「도착하는 글 찾기」(★2026-11-24 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §7 ·
 *   ★2026-12-22 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §7-2 — 찾기 = 스팸 문안 고치기 엔진(spam-fix/fix-run) 하나)
 *
 * 문안 버전에서 처음 막힌 글(T)로 고치기 일감을 시작하고, 루프 안에서 기다리지 않고 접수를 받기 전 상태로 돌려 둔다(진단 대기 · last_test_result.diagHold).
 * 다음 주기에 T 의 지금 결과를 먼저 보고, 그다음 일감의 끝으로 갈래를 정한다: 대기 / 찾음(도착하는 글이 있다 = 그 글로 지금 길의 3사 일반 검사 · last_test_result.diagFix) /
 *   4c(그 밖의 끝 · 30분 넘음 = 지금처럼 다듬기) / 통과(대기 사이 늦은 보고로 T 통과).
 * 어느 갈래든 진단 대기를 지우고 일감을 닫은 뒤(한 트랜잭션 · 찾음이면 같은 트랜잭션에 diagFix) 루프가 이어 간다.
 * ⛔ 고치기는 부가 동작이다(fail-open) — 던지면 4c 와 같다. 일반 검사의 판정 · 장애 셈 · 보류는 건드리지 않는다.
 * ⛔ 승인 문자는 3사 일반 검사를 통과한 글로만 나간다. 같은 날이면 그 검사는 엔진의 마지막 확인을 이어 본다(지금 규칙 reuseSameDay · 새 문자 0).
 */
import { query, withTransaction } from '../config/database';
import { readSpamTestOutcome } from './spam-test-queue';
import { buildSpamBlockHints, readDiagParent, blockedCarriersOfParent, spamHintLine, markedTemplateLines } from './spam-diag';
import { startFixRun, agencyFixRun, closeAgencyFix } from './spam-fix/fix-run';
import { customShortLinkUrl } from './dm/dm-custom-short-link';
import { sampleRendererOf } from './agency-send-preview';
import { findVarTokens } from './var-tokens';
import { agencyAdTextApplies } from './agency-send-optout';
import { getCarrierLabel } from './sms-result-map';
import { spamOverrideOf } from './agency-send-actions';   // ★ 2026-11-27 C167-C 결과 메일의 「그대로 승인」 줄 = 화면 · 링크와 같은 판정

type SqlRun = (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
const LOG = '[agency-send][spam-diag]';

/** 진단 대기 상한(분) — 넘으면 4c(설계서 §7 표) */
export const DIAG_HOLD_MAX_MINUTES = 30;
/** 발송 시각까지 이만큼 남아야 찾기를 시작한다(당일 재검사 창 밖 · 설계서 §7 조건) */
export const DIAG_MIN_LEAD_MINUTES = 120;
/** 진단 사건(문안 버전당 한 번 · 시작 · 갈래) */
export const SPAM_HINT_EVENT = 'spam_hint';

export interface DiagHold { parentTestId: string; version: number; content: string; rounds: number; startedAt: string }
/** 찾은 글(이 문안 버전의 글에 바꿈을 넣은 글) — 그 버전 첫 3사 일반 검사의 시작 글 · 장애로 돌아가도 이어받는다(§9-2) */
export interface DiagFix { version: number; content: string; rounds: number }
export type DiagStep =
  | { kind: 'wait' }
  | { kind: 'pass' }
  | { kind: 'found'; content: string }
  | { kind: '4c' };

/** (순수) 지금 문안 버전의 진단 대기 표시 · 다른 버전이면 없음 */
export function diagHoldOf(row: { last_test_result?: any; content_version?: any }): DiagHold | null {
  const h = row.last_test_result && typeof row.last_test_result === 'object' ? row.last_test_result.diagHold : null;
  if (!h || Number(h.version) !== Number(row.content_version || 0) || typeof h.parentTestId !== 'string' || typeof h.content !== 'string') return null;
  return { parentTestId: h.parentTestId, version: Number(h.version), content: h.content, rounds: Number(h.rounds) || 1, startedAt: String(h.startedAt || '') };
}

/** (순수) 지금 문안 버전의 찾은 글 · 다른 버전이면 없음(취소 · 만료 · 문안 수정 뒤 남은 값은 아무 길에서도 쓰이지 않는다) */
export function diagFixOf(row: { last_test_result?: any; content_version?: any }): DiagFix | null {
  const f = row.last_test_result && typeof row.last_test_result === 'object' ? row.last_test_result.diagFix : null;
  if (!f || Number(f.version) !== Number(row.content_version || 0) || typeof f.content !== 'string' || !f.content.trim()) return null;
  return { version: Number(f.version), content: f.content, rounds: Number(f.rounds) || 1 };
}

/**
 * (순수) 결과 칸에 진단 대기를 얹거나(hold) 지운 값(null) · 남는 것이 없으면 null — heldResultJson 과 같은 꼴(대기를 얹으면 검사 중 후보는 지운다).
 *   fix = 찾은 글을 함께 얹는다(진단을 닫는 같은 저장). 그 밖의 키(이미 있는 diagFix 포함)는 그대로 둔다.
 */
export function diagHoldJson(row: { last_test_result?: any }, hold: DiagHold | null, fix?: DiagFix | null): string | null {
  const prev: Record<string, any> = row.last_test_result && typeof row.last_test_result === 'object' && !Array.isArray(row.last_test_result) ? { ...row.last_test_result } : {};
  delete prev.diagHold;
  if (hold) delete prev.heldCandidate;
  const next = { ...prev, ...(hold ? { diagHold: hold } : {}), ...(fix ? { diagFix: fix } : {}) };
  return Object.keys(next).length > 0 ? JSON.stringify(next) : null;
}

/** 이 문안 버전에 진단을 이미 시작했는가(spam_hint 사건 · 문안 버전당 한 번) */
export async function diagStartedFor(requestId: string, version: number): Promise<boolean> {
  const r = await query(
    `SELECT 1 FROM agency_send_events WHERE request_id = $1::uuid AND kind = '${SPAM_HINT_EVENT}' AND COALESCE(payload->>'version', '') = $2 LIMIT 1`,
    [requestId, String(version)],
  );
  return r.rows.length > 0;
}

async function hintEvent(requestId: string, payload: Record<string, any>, run: SqlRun = query): Promise<void> {
  await run(`INSERT INTO agency_send_events (request_id, kind, payload) VALUES ($1::uuid, $2, $3::jsonb)`, [requestId, SPAM_HINT_EVENT, JSON.stringify(payload)]);
}

/** 문안의 자리(%이름%)마다 첫 수신자의 실물 값 — 그 접수의 조립으로 뽑는다(시험 글에 넣는다) */
async function sampleOf(row: any, content: string): Promise<Record<string, string>> {
  const render = await sampleRendererOf(row);
  return Object.fromEntries([...new Set(findVarTokens(content).map((t) => content.slice(t.start, t.end)))].map((m) => [m, /⟦([\s\S]*)⟧/.exec(render(`⟦${m}⟧`))?.[1].replace(/\s+/g, ' ') ?? '']));
}

/**
 * T 가 막혔다 — 이 버전 첫 막힘이고 발송까지 2시간 이상이면 고치기 일감을 시작한다(막힌 통신사로 좁힘).
 *   시작했으면 진단 대기(hold)를 돌려준다(부르는 쪽 = 다듬지 않고 접수를 받기 전 상태로) · 없으면 null(지금처럼 다듬기).
 *   일감 행에 접수 · 버전을 싣는다(대기 저장 전에 죽어도 되찾는다 = recoverAgencyHold) · 사건 spam_hint 는 시작하지 못해도 남긴다(문안 버전당 한 번).
 */
export async function startAgencyDiag(row: any, parentTestId: string, content: string, rounds: number, now = new Date()): Promise<DiagHold | null> {
  const version = Number(row.content_version || 0);
  const id = String(row.id);
  try {
    if (await diagStartedFor(id, version)) return null;
    const leadMin = (new Date(row.requested_at).getTime() - now.getTime()) / 60_000;
    if (!(leadMin >= DIAG_MIN_LEAD_MINUTES)) {
      await hintEvent(id, { version, parentTestId, started: false, skipped: 'lead' });
      return null;
    }
    const parent = await readDiagParent(parentTestId);
    const carriers = parent ? blockedCarriersOfParent(parent) : [];
    const r = parent && carriers.length > 0 && row.created_by ? await startFixRun({
      companyId: String(row.company_id), userId: String(row.created_by), owner: 'agency', body: content, subject: parent.subject, callback: String(row.callback_number || ''),
      isAd: agencyAdTextApplies({ isAd: row.is_ad, adText: row.ad_text }), lms: parent.messageType === 'LMS', carriers, parentTestId: parent.id, agency: { requestId: id, version }, sample: await sampleOf(row, content),
    }) : null;
    await hintEvent(id, { version, parentTestId, started: !!r?.ok, ...(r && !r.ok ? { skipped: r.code } : {}) });
    return r?.ok ? { parentTestId, version, content, rounds, startedAt: now.toISOString() } : null;
  } catch (err: any) {
    console.warn(`${LOG} 고치기 시작 실패(지금처럼 다듬기) request=${id}:`, err?.message || err);
    await hintEvent(id, { version, parentTestId, started: false, skipped: 'error' }).catch(() => undefined);
    return null;
  }
}

/**
 * 진단 대기 되찾기 — 일감을 시작한 뒤 대기를 저장하기 전에 죽었으면 접수의 결과 칸에는 대기가 없고 일감만 있다.
 *   그 접수 · 지금 문안 버전의 일감이 있고 아직 답을 가져가지 않았으면(released 아님) 그 일감으로 대기를 되살린다(시작 시각 = 일감을 만든 때 → 30분 상한이 그대로 걸린다). 읽기만.
 */
export async function recoverAgencyHold(row: any): Promise<DiagHold | null> {
  const version = Number(row.content_version || 0);
  const r = await agencyFixRun(String(row.id), version);
  if (!r || r.released || !r.parentTestId) return null;
  return { parentTestId: r.parentTestId, version, content: r.state.source.body, rounds: 1, startedAt: r.createdAt };
}

const clipLine = (l: string) => { const t = l.trim(); return t.length > 40 ? `${t.slice(0, 40)}…` : t; };
/** 승인 문자에 줄마다 싣는 바꿈 수 상한(그 밖은 한 줄로 수만) */
const FIX_LINES_MAX = 5;

/**
 * (순수) 승인 문자의 「바꾼 곳」 줄(설계서 §9-2 · §10-2 정본 문구 · 합니다체) — 고객이 낸 글과 통과해 저장한 글의 줄 대조.
 *   바꿈 목록이 아니라 실제 승인 대상 글로 만든다(찾은 글이 다시 막혀 다듬은 글이 통과해도 줄 = 나갈 글). 줄 수가 같을 때만 줄마다 「원래 → 바꾼」.
 *   글이 같으면 빈 목록(줄 없음).
 */
export function agencyFixLines(original: string, final: string): string[] {
  if (original === final) return [];
  const a = String(original || '').split('\n');
  const b = String(final || '').split('\n');
  const out = ['스팸 검사에 걸려 아래처럼 바꿨습니다. 승인하시면 바꾼 글로 보냅니다.'];
  if (a.length === b.length) {
    const pairs = a.map((l, i) => [l, b[i]] as const).filter(([x, y]) => x !== y);
    for (const [x, y] of pairs.slice(0, FIX_LINES_MAX)) out.push(`${clipLine(x)} → ${clipLine(y)}`);
    if (pairs.length > FIX_LINES_MAX) out.push(`그 밖에 ${pairs.length - FIX_LINES_MAX}곳을 더 바꿨습니다.`);
  }
  const shortBase = customShortLinkUrl('');
  if (shortBase && final.includes(shortBase) && !original.includes(shortBase)) out.push('글 속 주소는 같은 곳으로 가는 한줄로 짧은 주소로 바꿨습니다.');
  return out;
}

/** 진단 대기 이어 보기(다음 주기 · 읽기만) — T 를 먼저 보고(통과 · 막힘 아님) 그다음 일감의 끝(설계서 §7-2 표) · 30분 넘으면 4c · 던지면 4c(fail-open) */
export async function stepAgencyDiag(row: any, hold: DiagHold, now = new Date()): Promise<DiagStep> {
  try {
    const { outcome } = await readSpamTestOutcome(hold.parentTestId);
    if (outcome === 'pass') return { kind: 'pass' };
    const r = outcome === 'blocked' ? await agencyFixRun(String(row.id), hold.version) : null;
    if (!r) return { kind: '4c' };
    if (r.status !== 'done') return now.getTime() - Date.parse(hold.startedAt) > DIAG_HOLD_MAX_MINUTES * 60_000 ? { kind: '4c' } : { kind: 'wait' };
    if (r.endKind === 'as_is') return { kind: 'found', content: hold.content };
    return r.endKind === 'found' && r.resultText ? { kind: 'found', content: r.resultText } : { kind: '4c' };
  } catch (err: any) {
    console.warn(`${LOG} 진단 대기 읽기 실패(4c) request=${row.id}:`, err?.message || err);
    return { kind: '4c' };
  }
}

/**
 * ★ 2026-11-24 「그대로 보낼 수 있음」 표식 — 당일 근거 = 보낼 글을 본 검사 행의 시각(spam_filter_tests.created_at · 큐가 같은 날 같은 키를 이어 봤으면 그 검사의 시각).
 *   보낼 글이 첫 회차 글이 아니거나(다듬은 글만 막힘) 검사 행 시각이 없으면 submittedTested = false(당일 검사 끝으로 세지 않는다).
 *   (순수 · 읽기 0) 시각은 부르는 쪽이 이미 읽은 행에서 넘긴다 = 따로 읽기가 막힘 처리를 멈추는 길 0(Codex 구현 5R ~ 8R).
 */
export function spamOverrideMarker(version: number, submitted: string, firstTest: { content: string; createdAt?: string | Date | null } | null | undefined) {
  const raw = firstTest && firstTest.content === submitted ? firstTest.createdAt : null;
  const at = raw ? new Date(raw) : null;
  const ok = !!at && Number.isFinite(at.getTime());
  return { version, submitted, checkedAt: (ok ? at! : new Date()).toISOString(), submittedTested: ok };
}

/**
 * ★ 2026-11-27 C167-C(R113 · 설계서 docs/2026-11-27-c167-agency-spam-choice-design.md §5-1) — 고친 글로 통과해 승인을 물을 때의 표식.
 *   통과한 글(finalContent)이 바꾸기 전 글(submitted)과 다르면 = 바꾸기 전 글이 막혀 한줄로가 고친 것 → 그 글로 승인할 길을 남긴다(spamOverrideMarker 그대로) · 같으면 null(고를 것 없음 = 지움).
 *   승인 대기 · 재승인으로 바꾸는 모든 부름이 이 값을 넘긴다(계약 시험 R113).
 */
export function rewriteChoiceMarker(version: number, submitted: string, finalContent: string, firstTest: { content: string; createdAt?: string | Date | null } | null | undefined) {
  return finalContent !== submitted ? spamOverrideMarker(version, submitted, firstTest) : null;
}

/** 갈래를 정한 뒤(통과 · 찾음 · 4c) — 진단 대기를 지우고 일감을 닫는다(한 트랜잭션 · 접수 행 → 일감 행 순 · 찾음이면 lastTestResult 에 찾은 글이 함께 실린다) · 소유권을 잃었으면 false */
export async function releaseAgencyDiag(row: any, token: string, hold: DiagHold, lastTestResult: string | null): Promise<boolean> {
  return withTransaction(async (run) => {
    const upd = await run(
      `UPDATE agency_send_requests SET last_test_result = $3::jsonb, revision = revision + 1, updated_at = NOW()
        WHERE id = $1::uuid AND lock_token = $2::uuid AND content_version = $4`,
      [row.id, token, lastTestResult, hold.version],
    );
    if ((upd.rowCount ?? 0) === 0) return false;
    await closeAgencyFix(String(row.id), hold.version, run);
    return true;
  });
}

/** 담당자 문자 · 회신 메일의 한 줄 — 막힌 통신사 표시명 · 이 버전에서 처음 막힌 검사(T)의 고치기 결과(없으면 의심 부분) · 던지면 빈 줄 */
export async function agencyBlockSummary(row: any, lastTestId: string | null, lastBlockedCarriers: ReadonlyArray<string>): Promise<{ carriers: string[]; resultLine: string }> {
  const carriers = [...new Set(lastBlockedCarriers)].map(getCarrierLabel);
  try {
    const ev = await query(
      `SELECT payload->>'parentTestId' AS t FROM agency_send_events WHERE request_id = $1::uuid AND kind = '${SPAM_HINT_EVENT}'
         AND COALESCE(payload->>'version', '') = $2 AND payload ? 'parentTestId' ORDER BY id DESC LIMIT 1`,
      [row.id, String(Number(row.content_version || 0))],
    );
    const testId = ev.rows[0]?.t || lastTestId;
    if (!testId) return { carriers, resultLine: '' };
    const hint = await buildSpamBlockHints(String(testId), { templateText: String(row.current_content || '') });
    return { carriers, resultLine: hint ? spamHintLine(hint, true) : '' };
  } catch {
    return { carriers, resultLine: '' };
  }
}

/**
 * 검사 결과 회신 메일 본문(설계서 §8-2 M3 · 평문 · 합니다체) — 막힌 통신사 · 도착한 통신사 · 확인한 내용 · 원문(확인한 줄 앞 ▶) · 고치는 길.
 *   통신사 결과 = 이 버전 마지막 막힘 사건(spam_blocked.carriers) · 확인한 내용 = 이 버전에서 처음 막힌 검사(T)의 고치기 결과(없으면 의심 부분).
 *   ⛔ 「다시 접수하면 새 접수로 받는다」는 넣지 않는다(중복 판정이 막힌 접수를 어떻게 세는지 확인 전 · 설계서 §8-2 미검증).
 */
export async function buildSpamResultMail(row: any): Promise<{ subject: string; text: string } | null> {
  const version = String(Number(row.content_version || 0));
  const blockedEv = await query(
    `SELECT payload FROM agency_send_events WHERE request_id = $1::uuid AND kind = 'spam_blocked' ORDER BY id DESC LIMIT 1`,
    [row.id],
  );
  const cr: Array<{ carrier: string; result: string | null }> = Array.isArray(blockedEv.rows[0]?.payload?.carriers) ? blockedEv.rows[0].payload.carriers : [];
  const ev = await query(
    `SELECT payload FROM agency_send_events WHERE request_id = $1::uuid AND kind = '${SPAM_HINT_EVENT}'
       AND COALESCE(payload->>'version', '') = $2 AND payload ? 'parentTestId' ORDER BY id DESC LIMIT 1`,
    [row.id, version],
  );
  const hintEv = ev.rows[0]?.payload || null;
  // ★ 배포 2 Codex 2R — 4a 로 멈춘 건 = 그 확정 사건의 통신사(잠근 판정) · 그 밖 = 마지막 막힘 사건
  const fixed4a = hintEv?.branch === '4a' && Array.isArray(hintEv.carriers) ? (hintEv.carriers as unknown[]).map(String) : null;
  const blocked = fixed4a ?? [...new Set(cr.filter((c) => c.result === 'blocked').map((c) => String(c.carrier)))];
  if (blocked.length === 0) return null;
  // ★ 배포 2 Codex 3R — 도착 = 실제로 통과한 통신사만(4a = 확정 사건의 arrived · 그 밖 = 마지막 막힘 사건의 pass)
  const arrived = fixed4a
    ? (Array.isArray(hintEv.arrived) ? (hintEv.arrived as unknown[]).map(String).filter((c) => !fixed4a.includes(c)) : [])
    : [...new Set(cr.filter((c) => c.result === 'pass').map((c) => String(c.carrier)))].filter((c) => !blocked.includes(c));
  const templateText = String(row.current_content || '');
  // ★ 2026-11-27 C167-C(R113 · 서수란 접수 재오픈 3) — 「보내 주신 문안」 = 고객이 낸 글(original_content) · 한줄로가 고친 글은 따로 이름을 달아 보인다(옛: 고친 글을 「보내 주신 글」로 보였다)
  const submittedText = String(row.original_content ?? templateText);
  const rewritten = templateText !== submittedText;
  const hint = hintEv?.parentTestId ? await buildSpamBlockHints(String(hintEv.parentTestId), { templateText }).catch(() => null) : null;
  const names = blocked.map(getCarrierLabel).join(', ');
  const status = [...blocked.map((c) => `${getCarrierLabel(c)} 막힘`), ...arrived.map((c) => `${getCarrierLabel(c)} 도착`)].join('   ');
  const line = fixed4a && typeof hintEv?.sentence === 'string' && hintEv.sentence ? hintEv.sentence : hint ? spamHintLine(hint, true) : '';
  const label = String(row.file_name || row.original_content || '').replace(/\s+/g, ' ').trim().slice(0, 40) || '접수 건';
  const base = String(process.env.HANJUL_BASE_URL || 'https://hanjul.ai').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const text = [
    '안녕하세요, 한줄로입니다.',
    `보내 주신 대행발송 건이 ${names} 스팸 검사에 걸려 예약하지 않았습니다.`,
    '',
    `건: ${label}`,
    status,
    '',
    '확인한 내용',
    line || '통신사는 막은 이유를 알려 주지 않아 고칠 곳을 좁히지 못했습니다.',
    '',
    // ▶ 표시는 확인 근거 글(= 지금 버전의 글 = current_content)에만 그린다
    `보내 주신 문안${hint && !rewritten ? ' (▶ 표시가 확인한 부분입니다)' : ''}`,
    ...(rewritten ? submittedText.split('\n') : markedTemplateLines(templateText, hint)),
    ...(rewritten ? ['', `한줄로가 고쳐 본 문안 (이 문안도 스팸 검사에 걸렸습니다${hint ? ' · ▶ 표시가 확인한 부분입니다' : ''})`, ...markedTemplateLines(templateText, hint)] : []),
    '',
    '통신사는 막은 이유를 알려 주지 않습니다. 「확인한 내용」은 한줄로가 다시 보내 본 결과로 좁힌 것입니다.',
    // 고를 수 있을 때만(판정 = 화면 · 링크와 같은 spamOverrideOf)
    ...(spamOverrideOf(row).ok ? [`담당자 휴대폰으로 보낸 문자의 주소에서 로그인 없이 ${spamOverrideOf(row).shown?.label || '보내 주신 문안'} 그대로 승인할 수 있습니다.`] : []),
    `로그인하여 고치기: ${base}/agency-send`,
  ].join('\n');
  return { subject: `[한줄로] 문안이 ${names} 스팸 검사에 걸렸습니다`, text };
}
