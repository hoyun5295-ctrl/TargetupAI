/**
 * spam-diag.ts — 스팸 검사가 막혔을 때 「막혔을 수 있는 부분」의 읽기 · 한 줄 요약 CT
 *   (★2026-11-24 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §5 ·
 *    ★2026-12-22 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md — 「바꾼 글」 판을 보내던 부분은 없앴다. 찾기 = utils/spam-fix/*)
 *
 * 순수 판단 = spam-block-hint.ts(조각 · 의심 순서) · 회사 스위치 · 발신번호 권한 = spam-diag-gate.ts.
 * 이 파일 = DB 를 읽어 그 순수 함수에 넣고, 그 검사에서 시작한 찾기(spam_fix_runs)의 끝을 함께 싣는다. 쓰기 0 · 문자 0.
 * 옛 판 기록(출처 spam_diag · 칸 diag_of)은 부모로도 화면으로도 읽지 않는다(지난 기록으로만 남는다).
 */
import { query } from '../config/database';
import { SPAM_DIAG_SOURCE, SPAM_TRIAL_SOURCE, spamCustomerTestSql } from './spam-trial';
import { isRenderedSample } from './spam-test-queue';
import { loadActiveRules, evaluateContent } from './spam-block';
import { KST_TODAY_START_SQL } from './stats-aggregation';
import { isUuid } from './normalize';
import { tokenizeSpamText, rankSuspects, type Suspect } from './spam-block-hint';
import { fixOpenFor } from './spam-diag-gate';
import { fixRunOfTest, trialFixLeft, type FixRun } from './spam-fix/fix-run';
import { fixEndText } from './spam-fix/fix-plan';

const VAR_SLOT_RE = /%[^%\s]+%/;

export interface DiagParent {
  id: string; companyId: string; userId: string; callback: string; source: string | null; diagOf: string | null;
  subject: string | null; status: string; firstRecipient: unknown; messageType: 'SMS' | 'LMS';
  storedText: string; createdAt: string;
  carriers: Array<{ carrier: string; result: string | null }>;
}

/** 부모 검사 한 건 + 결과 행 — diag_of 는 to_jsonb 로만 읽는다(그 칸이 없는 DB 에서도 문장 무결) */
export async function readDiagParent(testId: string): Promise<DiagParent | null> {
  const t = await query(
    `SELECT t.id, t.company_id, t.user_id, t.callback_number, t.source, t.subject, t.status, t.first_recipient,
            t.message_content_sms, t.message_content_lms, t.created_at, (to_jsonb(t) ->> 'diag_of') AS diag_of
       FROM spam_filter_tests t WHERE t.id = $1::uuid`,
    [testId],
  );
  const row = t.rows[0];
  if (!row) return null;
  const r = await query(`SELECT carrier, message_type, result FROM spam_filter_test_results WHERE test_id = $1::uuid ORDER BY carrier`, [testId]);
  const messageType: 'SMS' | 'LMS' = r.rows.some((x: any) => x.message_type === 'LMS' || x.message_type === 'MMS') ? 'LMS' : 'SMS';
  return {
    id: String(row.id), companyId: String(row.company_id), userId: String(row.user_id), callback: String(row.callback_number || ''),
    source: row.source ?? null, diagOf: row.diag_of ? String(row.diag_of) : null, subject: row.subject ?? null, status: String(row.status),
    firstRecipient: row.first_recipient, messageType,
    storedText: String((messageType === 'LMS' ? row.message_content_lms : row.message_content_sms) || ''),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    carriers: r.rows.map((x: any) => ({ carrier: String(x.carrier), result: x.result ?? null })),
  };
}
export const blockedCarriersOfParent = (p: DiagParent): string[] => p.carriers.filter((c) => c.result === 'blocked').map((c) => c.carrier);

/**
 * 보낸 글(§5-1) — 렌더 끝난 검사는 저장 글 · 렌더 안 된 검사는 변수 칸이 없을 때만 저장 원문(치환해도 같은 글).
 *   변수 칸이 있으면 보낸 글을 복원할 수 없다 → sendable = false(의심 부분은 원문으로만).
 */
export function diagSentText(p: Pick<DiagParent, 'storedText' | 'firstRecipient'>): { sentText: string; sendable: boolean } {
  if (isRenderedSample(p.firstRecipient)) return { sentText: p.storedText, sendable: true };
  return { sentText: p.storedText, sendable: !VAR_SLOT_RE.test(p.storedText) };
}

/** 그 통신사의 의심 조각 */
export interface DiagCarrierHint { carrier: string; suspects: Suspect[]; baseline: { at: string } | null }
export interface SpamBlockHints {
  parent: DiagParent; sentText: string; sendable: boolean; carriers: DiagCarrierHint[];
  /** 이 검사에서 시작한 가장 최근 찾기(없으면 null) */
  fix: FixRun | null;
}

/**
 * 의심 부분을 그 부모 검사에 대해 조립(설계서 §5) — 막힌 통신사마다. 막힌 통신사가 없거나 옛 판이면 null.
 *   templateText = 원문(대행 = 그 문안 버전의 글) · 없으면 저장 글.
 */
export async function buildSpamBlockHints(testId: string, opts: { templateText?: string } = {}): Promise<SpamBlockHints | null> {
  const parent = await readDiagParent(testId);
  if (!parent || parent.source === SPAM_DIAG_SOURCE || parent.diagOf) return null;
  const blocked = blockedCarriersOfParent(parent);
  if (blocked.length === 0) return null;
  const { sentText, sendable } = diagSentText(parent);
  const templateText = opts.templateText ?? parent.storedText;
  const cb = parent.callback.replace(/\D/g, '');
  const textCol = parent.messageType === 'LMS' ? 't.message_content_lms' : 't.message_content_sms';
  const near = await query(
    `SELECT r.carrier, r.result, ${textCol} AS body, t.created_at, (t.created_at >= ${KST_TODAY_START_SQL}) AS today
       FROM spam_filter_tests t JOIN spam_filter_test_results r ON r.test_id = t.id
      WHERE t.company_id = $1::uuid AND REPLACE(t.callback_number, '-', '') = $2 AND r.carrier = ANY($3::text[])
        AND r.message_type = $4 AND t.subject IS NOT DISTINCT FROM $5 AND t.id <> $6::uuid
        AND r.result IN ('pass', 'blocked') AND t.created_at > NOW() - INTERVAL '90 days'
        AND COALESCE(${textCol}, '') <> '' AND ${spamCustomerTestSql('t')}
      ORDER BY t.created_at DESC LIMIT 200`,
    [parent.companyId, cb, blocked, parent.messageType, parent.subject, parent.id],
  );
  let ruleTokens: string[] = [];
  try {
    const rules = await loadActiveRules();
    const hitIds = new Set(evaluateContent(sentText, rules, parent.companyId).hits.map((h) => h.ruleId));
    ruleTokens = rules.filter((r) => hitIds.has(r.id)).flatMap((r) => r.elements.filter((e) => e.type !== 'phone').map((e) => e.value));
  } catch { ruleTokens = []; }
  const carriers: DiagCarrierHint[] = blocked.map((carrier) => {
    const rows = (near.rows as any[]).filter((x) => String(x.carrier) === carrier);
    const ranked = rankSuspects({
      sentText, templateText,
      passedTexts: rows.filter((x) => x.result === 'pass').map((x) => ({ text: String(x.body), at: x.created_at instanceof Date ? x.created_at.toISOString() : String(x.created_at) })),
      blockedSiblings: rows.filter((x) => x.result === 'blocked' && x.today).map((x) => String(x.body)),
      ruleTokens,
    });
    return { carrier, suspects: ranked.suspects, baseline: ranked.baseline };
  });
  return { parent, sentText, sendable, carriers, fix: await fixRunOfTest(parent.id) };
}

/** 이 사용자가 볼 수 있는, 막힌 무료 체험 검사(찾기의 시작점 · ★2026-12-26 유료 회사의 검사 창에서는 뺐다) — 아니면 null */
export async function readFixParent(testId: string, companyId: string, ownerId: string | null): Promise<{ id: string; callback: string; messageType: 'SMS' | 'LMS'; blocked: string[]; sent: string } | null> {
  if (!isUuid(testId)) return null;
  const own = await query(
    `SELECT t.id FROM spam_filter_tests t WHERE t.id = $1::uuid AND t.company_id = $2::uuid AND ($3::uuid IS NULL OR t.user_id = $3::uuid) AND t.source = $4`,
    [testId, companyId, ownerId, SPAM_TRIAL_SOURCE],
  );
  const p = own.rows[0] ? await readDiagParent(String(own.rows[0].id)) : null;
  const blocked = p && p.status === 'completed' ? blockedCarriersOfParent(p) : [];
  return p && blocked.length > 0 ? { id: p.id, callback: p.callback, messageType: p.messageType, blocked, sent: p.storedText } : null;
}

/**
 * 한 줄 요약(보내기 전 경고 창 · 담당자 문자 · 회신 메일) — 찾기가 끝났으면 그 끝 문장 · 아니면 의심 부분(주소가 앞이면 「글 속 주소」).
 *   formal = 문자 · 메일(합니다체 · 막힌 건을 알리는 글이라 「찾았다」는 싣지 않는다) · 멈춘 찾기는 근거가 아니다.
 */
export function spamHintLine(h: SpamBlockHints, formal = false): string {
  const end = h.fix?.state.end;
  if (end && (formal ? ['not_found', 'no_reply', 'failed'] : ['not_found', 'no_reply', 'failed', 'found', 'as_is']).includes(end.kind)) return fixEndText(end, formal);
  const top = h.carriers[0]?.suspects.find((s) => !s.demoted);
  return top?.kind === 'url' ? '막혔을 수 있는 부분: 글 속 주소' : '';
}

/** 화면 응답(GET /tests/:id 의 hints) — 의심 부분 + 이 창에서 찾기를 새로 할 수 있는가(막힌 체험 검사 · 열린 회사 · 검사마다 한 번) · 이 검사에서 시작한 찾기 */
export async function spamHintsResponse(h: SpamBlockHints, ownerId: string | null): Promise<{ sendable: boolean; carriers: DiagCarrierHint[]; fix: { can: boolean; runId: string | null } }> {
  const trial = h.parent.source === SPAM_TRIAL_SOURCE;
  const mine = trial && h.fix && (ownerId === null || h.fix.userId === ownerId) ? h.fix.id : null;
  return { sendable: h.sendable, carriers: h.carriers, fix: { can: trial && trialFixLeft(h.fix) && await fixOpenFor('check', h.parent.companyId), runId: mine } };
}

/** 글에 주소가 있는가(지난 검사 줄 · 순수) */
export function textHasUrl(text: string): boolean {
  return tokenizeSpamText(text).tokens.some((t) => t.url && !t.legal);
}

/** 회신 메일의 원문 줄(찾기가 가려낸 부분 · 없으면 의심 조각이 든 줄 앞 「▶」 · 원문 = 고객이 쓴 글 · 변수 값 0 · 앞 설계서 §8-2 M3) */
export function markedTemplateLines(templateText: string, h: SpamBlockHints | null): string[] {
  const exprs = h?.fix?.state.end?.exprs ?? [];
  const lines = String(templateText || '').split('\n');
  if (exprs.length > 0) return lines.map((l) => (exprs.some((x) => l.includes(x)) ? `▶ ${l}` : l));
  const marks = new Set((h?.carriers || []).flatMap((c) => c.suspects.filter((s) => !s.demoted && s.kind !== 'other').map((s) => s.token)));
  const { tokens } = tokenizeSpamText(templateText);
  const marked = new Set(tokens.filter((t) => marks.has(t.token)).map((t) => t.line));
  return lines.map((l, i) => (marked.has(i) ? `▶ ${l}` : l));
}
