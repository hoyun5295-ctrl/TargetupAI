/**
 * agency-spam-diag.ts — 대행발송 스팸 검사가 막혔을 때 담당자에게 알리는 근거(★2026-11-24 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §7 · §8)
 *   막힌 통신사 · 막혔을 수 있는 부분 한 줄(담당자 문자) · 검사 결과 회신 메일 · 「처음 문안 그대로 승인」 표식.
 *   ★ 2026-12-26 — 스팸 문안 고치기(AI 오퍼레이터 전용)와의 연결을 뺐다. 막힌 글은 대행의 다듬기(agency-send-refine)가 고친다. 여기서 문자를 보내지 않는다.
 */
import { query } from '../config/database';
import { buildSpamBlockHints, spamHintLine, markedTemplateLines } from './spam-diag';
import { getCarrierLabel } from './sms-result-map';
import { spamOverrideOf } from './agency-send-actions';   // ★ 2026-11-27 C167-C 결과 메일의 「그대로 승인」 줄 = 화면 · 링크와 같은 판정

const LOG = '[agency-send][spam-diag]';
/** 이 문안 버전에서 처음 막힌 검사(문안 버전당 한 번 · 옛 기록에는 찾기의 갈래 · 4a 확정도 들어 있다) */
export const SPAM_HINT_EVENT = 'spam_hint';

/** 처음 막힌 검사를 적어 둔다 — 담당자 문자 · 회신 메일의 「막혔을 수 있는 부분」 근거(그 버전 첫 막힘만) · 기록 실패는 검사를 멈추지 않는다 */
export async function noteAgencySpamHint(requestId: string, version: number, parentTestId: string): Promise<void> {
  await query(
    `INSERT INTO agency_send_events (request_id, kind, payload)
     SELECT $1::uuid, '${SPAM_HINT_EVENT}', $3::jsonb
      WHERE NOT EXISTS (SELECT 1 FROM agency_send_events WHERE request_id = $1::uuid AND kind = '${SPAM_HINT_EVENT}' AND COALESCE(payload->>'version', '') = $2)`,
    [requestId, String(version), JSON.stringify({ version, parentTestId })],
  ).catch((err: any) => console.warn(`${LOG} 막힌 검사 기록 실패 request=${requestId}:`, err?.message || err));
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

/** 담당자 문자 · 회신 메일의 한 줄 — 막힌 통신사 표시명 · 이 버전에서 처음 막힌 검사의 의심 부분 · 던지면 빈 줄 */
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
 *   통신사 결과 = 이 버전 마지막 막힘 사건(spam_blocked.carriers) · 확인한 내용 = 이 버전에서 처음 막힌 검사의 의심 부분.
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
