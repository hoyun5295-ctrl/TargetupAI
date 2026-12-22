/**
 * spam-block-hint.ts — 스팸 검사가 막혔을 때 「어느 부분이 걸린 것 같은지」의 순수 핵심 CT
 *   (★2026-11-24 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §5 · §6-1 · §7)
 *
 * 통신사는 막은 이유를 주지 않는다. 그래서 둘로 좁힌다.
 *   A = 기록으로 의심 조각 고르기(rankSuspects · 보내기 0 · 저장 0)
 *   B = 목적(주소 · 혜택)을 지킨 채 바꾼 글을 막힌 통신사로 보내 보기 — 고칠 줄(editableLines) · 판 상태와 다음(classifyRewrite) · 바꿈 목록(plateFixes) · 받기(applySpamFixes)
 *       (★ 2026-11-26 C164 · 옛 「의심 부분을 뺀 글」 판은 없앴다 = 주소 · 혜택을 빼면 문자를 보낼 이유가 없다)
 * 이 파일은 DB 를 보지 않는다(순수). 읽기 · 등록 · 화면 응답은 이 함수들을 부르는 쪽이 한다.
 *
 * ponytail: 조각 = 낱말 단위라 「두 낱말이 함께 있어야 막힘」 같은 조합 차단은 가르지 못한다(B 가 글을 통째로 바꿔 보내 받친다).
 */

/** 닮은 글 문턱(자카드) — 시작값 · 구현 0단계에서 실제 차단 41행과 앞선 통과 글로 로컬에서 맞춘다(설계서 §5-2) */
export const DIAG_BASELINE_MIN_SIMILARITY = 0.5;

export type SuspectKind = 'url' | 'new_vs_passed' | 'rule' | 'other';
export interface SpamToken { token: string; line: number; legal: boolean; url: boolean }
export interface SpamLine { text: string; legal: boolean }
export interface Suspect { token: string; kind: SuspectKind; line: number; demoted?: boolean }

const URL_RE = /(?:https?:\/\/|www\.)[^\s]+|(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s]*/gi;
/** 조각 앞뒤에서 떼는 기호(꾸밈 · 괄호 · 문장 부호) — % 는 남긴다(20% 는 한 조각) */
const EDGE_RE = /^[\s■□●○◆◇▶▷►▲△▼▽>＞<※*·•\-—–[\](){}「」『』【】,.!?:;"'`~…]+|[\s■□●○◆◇▶▷►▲△▼▽>＞<※*·•\-—–[\](){}「」『』【】,.!?:;"'`~…]+$/g;
const AD_MARK = '(광고)';
const PHONE_080_RE = /^080-?\d{3,4}-?\d{4}$/;
const HAS_WORD_RE = /[0-9A-Za-z가-힣]/;
/** 보존 값(AI 다듬기가 바꾸지 않는 꼴) — 주소 · 숫자 든 조각 · 변수 칸 */

function normToken(raw: string): string {
  const t = raw.replace(EDGE_RE, '');
  return /[A-Za-z]/.test(t) ? t.toLowerCase() : t;
}

/**
 * 글을 줄 · 조각으로.
 *   줄의 legal = 확인 판이 지키는 줄(B · §6-1) = (광고)가 든 첫 줄 · 「수신거부」가 든 줄.
 *   조각의 legal = 의심 후보에서 빼는 법정 조각(A · §5-1) = (광고) 그 조각 · 「수신거부」 줄의 조각 · 080 번호(어디서든).
 *   (광고) 첫 줄의 나머지 낱말은 후보다(첫 줄 문장도 걸릴 수 있다 · 판은 그 줄을 빼지 않을 뿐).
 */
export function tokenizeSpamText(text: string): { lines: SpamLine[]; tokens: SpamToken[] } {
  const rawLines = String(text || '').split('\n');
  let adLineSeen = false;
  const optOut: boolean[] = [];
  const lines: SpamLine[] = rawLines.map((l, i) => {
    let legal = false;
    if (!adLineSeen && l.includes(AD_MARK)) { legal = true; adLineSeen = true; }
    optOut[i] = l.includes('수신거부');
    if (optOut[i]) legal = true;
    return { text: l, legal };
  });
  const tokens: SpamToken[] = [];
  lines.forEach((ln, i) => {
    let rest = ln.text;
    for (const m of ln.text.matchAll(URL_RE)) {
      const u = m[0].replace(/[),.!?]+$/, '');
      tokens.push({ token: u.toLowerCase(), line: i, legal: optOut[i], url: true });
      rest = rest.replace(m[0], ' ');
    }
    for (const w of rest.split(/\s+/)) {
      if (!w) continue;
      if (w === AD_MARK) { tokens.push({ token: AD_MARK, line: i, legal: true, url: false }); continue; }
      const t = normToken(w);
      if (!t || !HAS_WORD_RE.test(t)) continue;
      tokens.push({ token: t, line: i, legal: optOut[i] || PHONE_080_RE.test(t), url: false });
    }
  });
  return { lines, tokens };
}

function tokenSet(text: string): Set<string> {
  return new Set(tokenizeSpamText(text).tokens.filter((t) => !t.legal).map((t) => t.token));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

const hasAdMark = (t: string) => String(t || '').includes(AD_MARK);

/** 닮은 지난 통과 글 하나 — 광고 표기 유무가 같고 조각 겹침이 문턱 이상인 것 중 가장 닮은 것 · 없으면 null */
export function pickBaseline(blockedText: string, passed: ReadonlyArray<{ text: string; at: string }>): { text: string; at: string; similarity: number } | null {
  const mine = tokenSet(blockedText);
  let best: { text: string; at: string; similarity: number } | null = null;
  for (const p of passed) {
    if (hasAdMark(p.text) !== hasAdMark(blockedText)) continue;
    const s = jaccard(mine, tokenSet(p.text));
    if (s >= DIAG_BASELINE_MIN_SIMILARITY && (!best || s > best.similarity)) best = { text: p.text, at: p.at, similarity: s };
  }
  return best;
}

const KIND_RANK: Record<SuspectKind, number> = { url: 0, new_vs_passed: 1, rule: 2, other: 3 };

/**
 * A — 의심 조각 순서(설계서 §5-2).
 *   후보 = 보낸 글의 조각 중 원문(고객이 쓴 글)에도 있는 것(변수 값 · 개인정보 0) · 법정 조각 제외.
 *   주소 → 닮은 지난 통과 글에 없던 조각 → 우리 차단정보 규칙 조각 → 그 밖. 같은 글의 고친 판(겹침 문턱 이상)이 그 조각 없이도 막혔으면 뒤로 민다(지우지 않음).
 */
export function rankSuspects(i: {
  sentText: string; templateText: string;
  passedTexts: ReadonlyArray<{ text: string; at: string }>;
  blockedSiblings: ReadonlyArray<string>;
  ruleTokens: ReadonlyArray<string>;
}): { suspects: Suspect[]; baseline: { at: string } | null } {
  const template = tokenSet(i.templateText);
  const sent = tokenizeSpamText(i.sentText).tokens.filter((t) => !t.legal && template.has(t.token));
  const baseline = pickBaseline(i.sentText, i.passedTexts);
  const baseSet = baseline ? tokenSet(baseline.text) : null;
  const mine = tokenSet(i.sentText);
  const siblings = i.blockedSiblings.map(tokenSet).filter((s) => jaccard(mine, s) >= DIAG_BASELINE_MIN_SIMILARITY);
  const rules = new Set(i.ruleTokens.map((t) => normToken(t)));
  const seen = new Set<string>();
  const suspects: Suspect[] = [];
  for (const t of sent) {
    if (seen.has(t.token)) continue;
    seen.add(t.token);
    const kind: SuspectKind = t.url ? 'url' : baseSet && !baseSet.has(t.token) ? 'new_vs_passed' : rules.has(t.token) ? 'rule' : 'other';
    const s: Suspect = { token: t.token, kind, line: t.line };
    if (siblings.some((sib) => !sib.has(t.token))) s.demoted = true;
    suspects.push(s);
  }
  suspects.sort((a, b) => (Number(!!a.demoted) - Number(!!b.demoted)) || (KIND_RANK[a.kind] - KIND_RANK[b.kind]) || (a.line - b.line));
  return { suspects, baseline: baseline ? { at: baseline.at } : null };
}
