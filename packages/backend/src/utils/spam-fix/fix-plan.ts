/**
 * fix-plan.ts — 스팸 문안 고치기의 순수 판단 CT (★2026-12-22 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §4 · §6-3)
 *
 * 막힌 글을 나눠 시험폰으로 보내 어느 말이 막는지 찾고, 그 말만 바꾼 글이 통신 3사에 모두 도착하는지 확인하는 순서를 정한다.
 *   nextFixStep = 다음 할 일(§4-3 상태표) · recordRound / recordWords / recordAsk / recordRecall / recordCheck = 답을 상태에 넣는다 ·
 *   judgeFixRound = 한 묶음의 판정(§4-1) · fixTagOf = 폰 보고가 시험 글의 것인가(§6-3 번호표) · factsOf = 기억할 사실(§5-1) · fixEndText = 끝 문장(§2-3).
 * DB · 문자 · AI 0. 그 일은 fix-run.ts(표 · 보내기 · 기억) · fix-words.ts(바꿀 말)가 한다.
 *
 * ⛔ 시험 글에는 늘 번호표 한 줄이 붙는다(보고의 주인을 글 내용으로 추측하지 않는다). 번호표 없는 글을 보내는 것은 마지막 확인 하나이고, 그것은 지금 있는 3사 일반 검사가 한다.
 * ⛔ 확인하지 않은 것을 「막힘」으로 적지 않는다(답 없음은 답 없음 · 뿌리 R36). 확인한 답은 다음 판단에 쓴다.
 */
import { buildAdMessage, buildAdSubject, AD_REJECT_FOOTER_RE } from '../messageUtils';
import { smsRowOverLimit } from '../message-byte';
import { getCarrierLabel } from '../sms-result-map';
import { findVarTokens, replaceVarTokens } from '../var-tokens';
import { validateCustomShortLinkUrl } from '../dm/dm-custom-short-link-core';
import { lineUrls, trimLinkTail } from '../link-segments';

/** 한 묶음의 시험 글 수(확인 글 빼고) · 한 일감의 묶음 수(다시 보내기 포함) · 함께 좁히는 조각 수 — 폰 시험(설계서 §9) 뒤 고친다 */
export const FIX_SLOTS = 8;
export const FIX_MAX_ROUNDS = 8;
const FIX_HUNTS_PER_ROUND = 4;
/** 막힘 확정까지 기다림(통신사 전달 성공 · 그 폰의 마지막 도착 중 늦은 때부터) · 답 없음으로 닫는 때(묶음을 연 때부터) — 폰은 장문을 한 통씩 받는다(1222 폰 시험 = 통신사 성공 10초 · 도착 81초) */
export const FIX_GRACE_MS = 30_000;
export const FIX_ROUND_WAIT_MS = 120_000;
/** 바꿀 말을 찾는 횟수(막는 부분마다) */
const FIX_WORD_TRIES = 2;
/** 마지막 확인이 막혀도 다시 좁혀 보는 횟수 */
const FIX_FINAL_TRIES = 2;

const FRAME_LINE = '안내드립니다.';
const FRAME_SUBJECT = '안내';
const AD_HEAD_RE = /^\s*[(（]\s*광고\s*[)）]\s*/;
const EDGE = '\\s■□●○◆◇▶▷►▲△▼▽★☆♥♡>＞<※*·•\\-–[\\](){}「」『』【】,.!?:;"\'`~…';
const HEAD_EDGE_RE = new RegExp(`^[${EDGE}]+`);
const TAIL_EDGE_RE = new RegExp(`[${EDGE}]+$`);
/**
 * 글 속 주소(엔진의 주소 판정은 이것뿐 · fix-words 의 가림도 이것) — 넓게 본다(잘못 봐도 그 글자를 그대로 둘 뿐이다).
 *   http · www 로 시작 · 도메인 뒤에 길 · 물음표 값이 붙음 = 글자 종류와 끝이 무엇이든(값은 거기에만 실린다) · 도메인만 = 끝이 영문 소문자거나 한글 최상위 도메인 넷(「있습니다.VIP」는 주소가 아니다).
 */
export const FIX_URL_RE = /(?:[Hh][Tt]{2}[Pp][Ss]?:\/\/|[Ww]{3}\.)\S+|(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?[/?#]\S*|(?:[\p{L}\p{N}_-]+\.)+(?:(?:[Xx][Nn]--[\w-]+|[^\P{L}가-힣]{2,}|한국|삼성|닷컴|닷넷)(?::\d+)?[/?#]\S*|(?:xn--[a-z0-9-]+|[a-z]{2,}(?![A-Za-z]|:\/\/)|(?:한국|삼성|닷컴|닷넷)(?![가-힣]))(?::\d+)?)/u;
/** 말 하나 속 주소 글자(막는 부분) — 끝 = link-segments 한 곳 · 뒤에 글자가 더 붙어 끝을 모르거나 http 로 시작하지 않으면 넓은 판정 그대로(짧은 주소로는 못 바꾼다) */
export function urlOfWord(word: string): string | null {
  const wide = FIX_URL_RE.exec(word)?.[0];
  if (!wide) return null;
  const u = lineUrls(wide)[0];
  return u && wide.startsWith(u) && !/[\p{L}\p{N}]/u.test(wide.slice(u.length)) ? u : trimLinkTail(wide);
}
/**
 * 짧은 주소로 바꿔도 되는 주소(묻는 자리와 만드는 자리가 함께 쓴다) — http 로 시작 · 괄호 · 쉼표처럼 글의 구분자로도 읽히는 글자가 하나도 없고 영문 · 숫자 · 밑줄 · 빗금 · 등호로 끝남(어디까지가 주소인지 확실하다) ·
 *   받는 사람마다 같음 · 실제로 만들 수 있음. 그 밖은 묻지 않고 못 찾음으로 끝낸다(다른 곳으로 가는 주소를 고객 글에 넣지 않는다).
 */
export function canShorten(u: string): boolean {
  return /^https?:\/\/[\w.-]+(?::\d+)?(?:[/?#][\w./?#&=+%@-]*)?(?<=[\w/=])$/i.test(u) && findVarTokens(u).length === 0 && validateCustomShortLinkUrl(u).ok;
}
const HARD_RE = /\d|%/;

export type FixOwner = 'card' | 'check' | 'agency';
export type FixEndKind = 'as_is' | 'found' | 'not_found' | 'no_reply' | 'failed' | 'refused' | 'stopped';
export type FixAnswer = 'pass' | 'blocked';
export type FixProbeKind = 'whole' | 'memory' | 'frame' | 'part' | 'drop' | 'swap';

/** 글 한 벌(고객이 넣은 꼴 그대로) + 시험 글을 만드는 데 드는 값 */
export interface FixText { body: string; subject: string }
export interface FixEnv { ad: boolean; lms: boolean; opt080: string; sample: Record<string, string> }
/** 말 하나 = 제목(s) · 본문(b)의 한 줄 속 자리 · 조각 = 말 번호 목록 */
interface Word { f: 's' | 'b'; line: number; from: number; to: number }
type Piece = number[];
/** 막힌 글 = 원래 글(whole) 또는 뼈대(frame)에 남긴 말들 */
interface Ctx { base: 'whole' | 'frame'; keep: Piece }
interface Hunt { c: string; mode: 'split' | 'drop'; piece: Piece; ctx: Ctx }
interface Group { mode: 'split' | 'drop'; piece: Piece; ctx: Ctx; cs: string[]; kids: Piece[] }
interface Edit { piece: Piece; to: string; url?: string | null }
/** 막는 부분 = 한 줄 속 이웃한 말 + 통신사마다 그것이 막혔던 글 */
export interface FixCause {
  piece: Piece; by: Record<string, Ctx>; url: string | null;
  /** 지금 시험할 후보 · 막힌 후보 · 찾아 본 횟수 · 고른 말 */
  cands: string[]; tried: string[]; asks: number; to: string | null;
}
interface PlanProbe { kind: FixProbeKind; carriers: string[]; tag: string; lms: boolean; body: string; subject: string }
/** 시험 글을 만든 까닭 — 글자가 같아 합쳐진 시험 글도 까닭마다 한 줄 */
interface Ref { probe: number; kind: FixProbeKind; carriers: string[]; g?: number; k?: number; cause?: number; cand?: number; word?: number }
interface RoundPlan { probes: PlanProbe[]; refs: Ref[]; groups: Group[]; got: Record<string, FixAnswer>; tries: number; failed: boolean }

export interface FixState {
  v: 1; owner: FixOwner; all: string[]; carriers: string[];
  source: FixText; text: FixText; env: FixEnv;
  stage: 'recall' | 'first' | 'narrow' | 'ask' | 'words' | 'swap' | 'final';
  /** 이 번호의 기억 — 혼자 막힌 적 있는 말 · 통한 바꿈 */
  known: { blocked: string[]; swaps: Array<{ expr: string; to: string }> };
  memory: FixText | null; usedMemory: boolean;
  frameBlocked: string[]; hunts: Hunt[]; causes: FixCause[];
  round: RoundPlan | null; rounds: number;
  /** 마지막 확인이 막힌 횟수 · 장애로 끝난 횟수 */
  finals: number; checkErrors: number;
  /** 번호표 = 일감 글자 넷 + 두 자리(시험 글마다 하나) */
  seed: string; tags: number;
  /** 번호표 없이 나간 본문(부모 검사 · 앞선 마지막 확인) — 제목만 바꿔 다시 보내면 어느 글이 도착했는지 가를 수 없다 */
  plain: string[];
  end: { kind: FixEndKind; carriers: string[]; exprs: string[]; reason?: string } | null;
}

export interface FixSend { probe: number; kind: FixProbeKind; tag: string; lms: boolean; body: string; subject: string; carriers: string[] }
export interface FixWordAsk { cause: number; field: 's' | 'b'; row: number; line: string; from: number; to: number; target: string; tried: string[] }
export type FixStep =
  | { do: 'recall'; text: FixText }
  | { do: 'send'; probes: FixSend[]; control: { tag: string; body: string } }
  | { do: 'words'; asks: FixWordAsk[]; per: number }
  | { do: 'ask'; urls: string[] }
  /** 마지막 확인 = 고친 글 그대로 3사 일반 검사 한 번 */
  | { do: 'check'; body: string; subject: string }
  | { do: 'end' };

// ─────────────── 번호표 ───────────────

/** 16진 글자(A ~ F)를 뺀 닿소리 — 지금 확인 문자(「[한줄로 검사 확인] 16진 여섯 자리」)와 글이 같아질 수 없다 */
const TAG_LETTERS = 'GHJKLMNPQRSTVWXZ';
/** 일감 글자 넷(번호표 앞 · 일감마다 유일 = 표가 지킨다) — pick = 0 이상 n 미만의 수를 주는 함수 */
export const fixSeed = (pick: (n: number) => number): string => Array.from({ length: 4 }, () => TAG_LETTERS[pick(TAG_LETTERS.length)]).join('');
const tagOf = (seed: string, n: number) => `${seed}${String(n).padStart(2, '0')}`;
const TAG_RE = /검사(?:\s*확인\s*\])?\s*([GHJKLMNPQRSTVWXZ]{4}\d{2})(?![0-9A-Z])/;
/** 폰 보고에 든 번호표(없으면 null = 시험 글이 아니다 → 일반 검사 길) */
export const fixTagOf = (report: string): string | null => TAG_RE.exec(String(report || ''))?.[1] ?? null;

// ─────────────── 글 ───────────────

const adHeadOf = (body: string): string => (AD_HEAD_RE.exec(body)?.[0] ?? '');
const isLegalLine = (l: string) => AD_REJECT_FOOTER_RE.test(l);
const linesOf = (t: FixText, f: 's' | 'b'): string[] => (f === 's' ? [t.subject] : t.body.split('\n'));
const sameText = (a: FixText, b: FixText) => a.body === b.body && a.subject === b.subject;
/** 고객이 넣은 글에 광고 표기가 있는가(켬 · 끔과 무관하게 광고로 시험한다) */
export const hasAdHead = (body: string): boolean => AD_HEAD_RE.test(body);

/** 조각이 될 말들 — 법정 표기(광고 머리말 · 수신거부 줄)는 뺀다 */
export function wordsOf(t: FixText): Word[] {
  const out: Word[] = [];
  const add = (f: 's' | 'b', line: number, text: string, skip: number) => {
    for (const m of text.slice(skip).matchAll(/\S+/g)) out.push({ f, line, from: skip + m.index!, to: skip + m.index! + m[0].length });
  };
  add('s', 0, t.subject, adHeadOf(t.subject).length);
  t.body.split('\n').forEach((l, i) => { if (!isLegalLine(l)) add('b', i, l, i === 0 ? adHeadOf(l).length : 0); });
  return out;
}
const wordText = (t: FixText, w: Word) => linesOf(t, w.f)[w.line].slice(w.from, w.to);
const sameLine = (a: Word, b: Word) => a.f === b.f && a.line === b.line;
const oneLine = (words: Word[], p: Piece) => p.every((i) => sameLine(words[i], words[p[0]]));

/** 막는 부분의 글자 범위 — 앞뒤 기호는 남긴다 · 주소면 주소 글자만 */
function rangeOf(t: FixText, words: Word[], e: { piece: Piece; url?: string | null }): { f: 's' | 'b'; line: number; from: number; to: number; target: string } {
  const a = words[e.piece[0]]; const b = words[e.piece[e.piece.length - 1]];
  const src = linesOf(t, a.f)[a.line];
  const at = e.url ? src.indexOf(e.url, a.from) : -1;
  const raw = src.slice(a.from, b.to);
  const h = (HEAD_EDGE_RE.exec(raw)?.[0] ?? '').length;
  const tail = h < raw.length ? (TAIL_EDGE_RE.exec(raw)?.[0] ?? '').length : 0;
  const from = at >= 0 ? at : a.from + h; const to = at >= 0 ? at + e.url!.length : b.to - tail;
  return { f: a.f, line: a.line, from, to, target: src.slice(from, to) };
}

/** 막는 부분 자리에 새 글자를 넣는다(그 밖의 글자는 그대로 · 한 줄 안에서는 뒤에서부터) */
function applyEdits(t: FixText, words: Word[], edits: ReadonlyArray<Edit>): FixText {
  const body = t.body.split('\n'); let subject = t.subject;
  for (const x of edits.map((e) => ({ ...rangeOf(t, words, e), put: e.to })).sort((a, b) => b.from - a.from)) {
    if (x.f === 's') subject = subject.slice(0, x.from) + x.put + subject.slice(x.to);
    else body[x.line] = body[x.line].slice(0, x.from) + x.put + body[x.line].slice(x.to);
  }
  return { body: body.join('\n'), subject };
}

/**
 * 남긴 말로 글을 다시 짠다 — 줄의 말이 다 남으면 그 줄 글자 그대로 · 일부면 남은 말을 빈칸으로 잇는다 · edits = 그 자리에 새 글자.
 *   법정 표기는 늘 남는다.
 */
function layout(t: FixText, words: Word[], ctx: Ctx, edits: ReadonlyArray<Edit> = []): FixText {
  const keep = new Set(ctx.keep);
  const edited = applyEdits(t, words, edits);
  const editAt = new Map(edits.flatMap((e) => e.piece.map((i) => [i, e] as const)));
  /** null = 말이 없던 줄 · 빈 글자 = 남은 말이 없는 줄 */
  const row = (f: 's' | 'b', line: number): string | null => {
    const all = words.map((w, i) => ({ w, i })).filter((x) => x.w.f === f && x.w.line === line);
    if (all.length === 0) return null;
    const left = all.filter((x) => keep.has(x.i));
    if (left.length === all.length) return linesOf(edited, f)[line].slice(all[0].w.from);
    const src = linesOf(t, f)[line];
    return left.flatMap(({ w, i }) => {
      const e = editAt.get(i);
      if (!e) return [src.slice(w.from, w.to)];
      if (e.piece[0] !== i) return [];
      const r = rangeOf(t, words, e);
      return [src.slice(w.from, r.from) + e.to + src.slice(r.to, words[e.piece[e.piece.length - 1]].to)];
    }).join(' ');
  };
  const src = t.body.split('\n');
  const subject = row('s', 0) || (t.subject.trim() ? FRAME_SUBJECT : '');
  if (ctx.base === 'frame') {
    return { subject, body: [FRAME_LINE, ...src.map((_l, i) => row('b', i)).filter((x): x is string => !!x), ...src.filter(isLegalLine)].join('\n') };
  }
  const head = adHeadOf(t.body);
  const rows = src.flatMap((l, i): string[] => {
    const r = isLegalLine(l) ? l : row('b', i);
    if (r === null) return [l];                                   // 말이 없던 줄(빈 줄 · 광고 머리말뿐인 첫 줄)
    if (isLegalLine(l)) return [l];
    return r === '' && !(i === 0 && head) ? [] : [`${i === 0 ? head : ''}${r}`];
  });
  return { subject, body: rows.join('\n') };
}

/** 폰으로 나갈 글 — 자리(%이름%)에 값을 넣고 광고 표기를 붙인다(발송과 같은 조립) · tag = 시험 글의 번호표 한 줄((광고) 바로 뒤 첫 줄) */
export function assembleFix(t: FixText, env: FixEnv, tag = ''): FixText {
  const fill = (x: string) => replaceVarTokens(x, (name) => env.sample[`%${name}%`] ?? '고객');   // 자리 판정 = 발송과 같은 함수(「10%~30%」 · 주소의 %EC%9D%B4 는 자리가 아니다)
  const type = env.lms ? 'LMS' : 'SMS';
  const body = fill(t.body); const head = adHeadOf(body);
  return { body: buildAdMessage(tag ? `${head}[검사 ${tag}]\n${body.slice(head.length)}` : body, type, env.ad, env.opt080), subject: env.lms ? buildAdSubject(fill(t.subject), type, env.ad) : '' };
}

/** 막는 부분 자리에 후보를 넣은 글(뜻 검사용) */
export function putWord(t: FixText, a: FixWordAsk, to: string): FixText {
  const line = a.line.slice(0, a.from) + to + a.line.slice(a.to);
  return a.field === 's' ? { ...t, subject: line } : { ...t, body: t.body.split('\n').map((l, i) => (i === a.row ? line : l)).join('\n') };
}
/** 두 글에서 달라진 줄(엔진은 줄 수를 바꾸지 않는다) */
export function changedLines(a: FixText, b: FixText): Array<{ field: 'subject' | 'body'; before: string; after: string }> {
  const x = a.body.split('\n'); const y = b.body.split('\n');
  return [
    ...(a.subject !== b.subject ? [{ field: 'subject' as const, before: a.subject, after: b.subject }] : []),
    ...x.flatMap((l, i) => (l !== (y[i] ?? '') ? [{ field: 'body' as const, before: l, after: y[i] ?? '' }] : [])),
  ];
}

// ─────────────── 말 비교 꼴 ───────────────

const JOSA_RE = /^(.{2,}?)(으로|에서|까지|부터|에게|을|를|이|가|은|는|의|에|로|과|와|도|만)$/;
const PAIRS: Record<string, [string, string]> = { 을: ['을', '를'], 를: ['을', '를'], 이: ['이', '가'], 가: ['이', '가'], 은: ['은', '는'], 는: ['은', '는'], 과: ['과', '와'], 와: ['과', '와'], 으로: ['으로', '로'], 로: ['으로', '로'] };
const core = (raw: string) => raw.replace(HEAD_EDGE_RE, '').replace(TAIL_EDGE_RE, '');

/** 기억에 쓰는 말 — 앞뒤 기호 · 붙은 조사를 뗀다(「혜택을」 = 「혜택」) · 숫자 · 자리가 든 말 = 빈 글자(기억하지 않는다) · 주소 = 도메인 */
export function fixExpr(raw: string): string {
  const u = FIX_URL_RE.exec(raw);
  if (u) return (u[0].replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/)[0] || '').toLowerCase();
  const t = core(raw);
  if (!t || HARD_RE.test(t)) return '';
  return (JOSA_RE.exec(t)?.[1] ?? t).toLowerCase();
}
/** 원래 말의 조사를 새 말에 맞춰 붙인다(「혜택을」 + 「우대」 → 「우대를」) */
export function withJosa(raw: string, to: string): string {
  const josa = JOSA_RE.exec(core(raw))?.[2] ?? '';
  const last = to.charCodeAt(to.length - 1) - 0xac00;
  const pair = PAIRS[josa];
  if (!pair || last < 0 || last > 11171) return to + josa;
  const jong = last % 28;
  return to + (josa === '으로' || josa === '로' ? (jong === 0 || jong === 8 ? '로' : '으로') : pair[jong === 0 ? 1 : 0]);
}

// ─────────────── 나누기 ───────────────

export function splitInto<T>(list: readonly T[], n: number): T[][] {
  const k = Math.min(Math.max(1, n), list.length);
  const out: T[][] = [];
  for (let i = 0, at = 0; i < k; i++) { const size = Math.ceil((list.length - at) / (k - i)); out.push(list.slice(at, at + size)); at += size; }
  return out;
}
/** 여러 줄이면 줄로 · 한 줄이면 말로 나눈다 · 혼자 막힌 적 있는 말은 따로 한 자리 */
function kidsOf(piece: Piece, words: Word[], t: FixText, n: number, hot: ReadonlySet<string>): Piece[] {
  const rows: Piece[] = [];
  for (const i of piece) { const last = rows[rows.length - 1]; if (last && sameLine(words[last[0]], words[i])) last.push(i); else rows.push([i]); }
  if (rows.length > 1) return splitInto(rows, n).map((g) => g.flat());
  const alone = piece.filter((i) => hot.has(fixExpr(wordText(t, words[i])))).slice(0, Math.max(0, n - 1));
  const rest = piece.filter((i) => !alone.includes(i));
  // 떼어 낸 말 때문에 끊긴 자리에서 나눠도 조각은 이웃한 말이어야 한다(막는 부분 = 이웃한 글자 범위)
  const runs: Piece[] = [];
  for (const i of rest) { const last = runs[runs.length - 1]; if (last && last[last.length - 1] === i - 1) last.push(i); else runs.push([i]); }
  const room = n - alone.length;
  if (runs.length > room) return splitInto(piece, n);
  const kids = [...runs];
  while (kids.length < room) { const big = kids.reduce((a, b) => (b.length > a.length ? b : a), [] as Piece); if (big.length < 2) break; kids.splice(kids.indexOf(big), 1, ...splitInto(big, 2)); }
  return [...alone.map((i) => [i]), ...kids];
}

// ─────────────── 시작 · 기억 ───────────────

export function startFixState(i: { owner: FixOwner; all: string[]; carriers: string[]; source: FixText; env: FixEnv; known: FixState['known']; seed: string }): FixState {
  const s: FixState = {
    v: 1, owner: i.owner, all: i.all, carriers: i.carriers, source: i.source, text: i.source, env: i.env, stage: 'first',
    known: i.known, memory: null, usedMemory: false, frameBlocked: [], hunts: [], causes: [], round: null, rounds: 0, finals: 0, checkErrors: 0, seed: i.seed, tags: 0,
    plain: i.owner === 'card' ? [] : [i.source.body], end: null,
  };
  return recallText(s) ? { ...s, stage: 'recall' } : s;
}
/** 지난번에 통한 바꿈을 이 글에 넣은 글(대행 = 제목은 그대로) · 넣을 것이 없으면 null */
function recallText(s: FixState): FixText | null {
  const map = new Map(s.known.swaps.map((x) => [x.expr, x.to]));
  const words = wordsOf(s.source);
  const edits = words.flatMap((w, i) => { if (s.owner === 'agency' && w.f === 's') return []; const raw = wordText(s.source, w); const to = map.get(fixExpr(raw)); return to ? [{ piece: [i], to: withJosa(raw, to) }] : []; });
  const text = applyEdits(s.source, words, edits);
  return sameText(text, s.source) || titleOnly(s, text) ? null : text;
}
/** 제목만 바뀐 글인데 그 본문이 번호표 없이 이미 나갔다 — 늦은 보고가 어느 제목의 것인지 가를 수 없어 확인하지 않는다 */
const titleOnly = (s: FixState, next: FixText) => next.body === s.text.body && s.plain.includes(next.body);

/** 이 묶음의 답에서 기억할 사실(§5-1) — 혼자 = 뼈대가 통과한 통신사에서 말 하나만 든 조각 글 · 바꿈 = 말 하나를 바꾼 줄. 여러 말 조각 · 빼기 = 쌓지 않는다 */
export function factsOf(s: FixState): Array<{ kind: 'alone' | 'swap'; carrier: string; expr: string; to: string; verdict: FixAnswer; probe: number }> {
  const r = s.round;
  if (!r) return [];
  const words = wordsOf(s.text);
  const frame = r.refs.find((x) => x.kind === 'frame');
  const out: ReturnType<typeof factsOf> = [];
  for (const x of r.refs) {
    for (const carrier of x.carriers) {
      const verdict = r.got[`${x.probe}|${carrier}`];
      if (!verdict) continue;
      if (x.kind === 'part' && x.word !== undefined) {
        const frameOk = frame ? r.got[`${frame.probe}|${carrier}`] === 'pass' : !s.frameBlocked.includes(carrier);
        const expr = fixExpr(wordText(s.text, words[x.word]));
        if (frameOk && expr) out.push({ kind: 'alone', carrier, expr, to: '', verdict, probe: x.probe });
      }
      if (x.kind === 'swap') {
        const c = s.causes[x.cause!];
        const expr = c.piece.length === 1 && !c.url ? fixExpr(wordText(s.text, words[c.piece[0]])) : '';
        const to = fixExpr(c.cands[x.cand!]);
        if (expr && to && to !== expr) out.push({ kind: 'swap', carrier, expr, to, verdict, probe: x.probe });
      }
    }
  }
  return out;
}

// ─────────────── 답 넣기 ───────────────

const finish = (s: FixState, kind: FixEndKind, carriers: string[] = [], reason?: string): FixState => ({
  ...s, round: null, end: { kind, carriers, exprs: [...new Set(s.causes.filter((c) => c.to === null).map((c) => rangeOf(s.text, wordsOf(s.text), c).target))], ...(reason ? { reason } : {}) },
});
/** 못 찾음 문장의 통신사 — 아직 풀지 못한 통신사 */
const stuckOf = (s: FixState): string[] => [...new Set([...s.hunts.map((h) => h.c), ...s.causes.filter((c) => c.to === null).flatMap((c) => Object.keys(c.by))])];

/** 묶음을 보냈다(묶음 수 · 시도 수) */
export function roundSent(s: FixState): FixState {
  return s.round ? { ...s, rounds: s.rounds + 1, round: { ...s.round, tries: s.round.tries + 1 } } : s;
}
/** 묶음의 답(시험 글 번호 · 통신사) — 답 없음은 넣지 않는다 · failed = 답 없음 가운데 통신사 실패가 있었는가 */
export function recordRound(s: FixState, answers: ReadonlyArray<{ probe: number; carrier: string; answer: FixAnswer }>, failed: boolean): FixState {
  if (!s.round) return s;
  const got = { ...s.round.got };
  for (const a of answers) got[`${a.probe}|${a.carrier}`] = a.answer;
  return { ...s, round: { ...s.round, got, failed } };
}
/** 지난번 바꿈을 넣은 글이 뜻을 지키는가(fix-words 의 답) */
export function recordRecall(s: FixState, ok: boolean): FixState {
  return { ...s, stage: 'first', memory: ok ? recallText(s) : null };
}
/** 바꿀 말 — cause 번호 → 후보(뜻 검사를 지난 것만) */
export function recordWords(s: FixState, found: Record<number, string[]>): FixState {
  return { ...s, stage: 'swap', causes: s.causes.map((c, i) => (i in found ? { ...c, asks: c.asks + 1, cands: found[i].filter((x) => !c.tried.includes(x)) } : c)) };
}
/** 주소 물음의 답 — links = 원래 주소 → 짧은 주소 · null = 그대로 두기 · 하나라도 못 바꾸면 못 찾음 */
export function recordAsk(s: FixState, links: Record<string, string> | null): FixState {
  const causes = s.causes.map((c) => (c.url && links?.[c.url] ? { ...c, cands: [links[c.url]], asks: FIX_WORD_TRIES } : c));
  const n = { ...s, causes };
  return causes.some((c) => c.url && c.cands.length === 0 && c.to === null) ? finish(n, 'not_found', stuckOf(n)) : { ...n, stage: 'words' };
}
/** 마지막 확인(3사 일반 검사)의 답 — 막은 통신사(없으면 통과) · 장애 = 한 번 더, 두 번째면 끝 · 접수 거절(failed) = 바로 끝 */
export function recordCheck(s: FixState, r: { blocked: string[] } | { error: 'no_reply' | 'failed'; carriers: string[]; reason?: string }): FixState {
  if ('error' in r) return r.error === 'failed' || s.checkErrors >= 1 ? finish(s, r.error, r.carriers, r.reason) : { ...s, checkErrors: s.checkErrors + 1 };
  if (r.blocked.length === 0) return finish(s, sameText(s.text, s.source) ? 'as_is' : 'found');
  s = { ...s, plain: [...s.plain, s.text.body] };
  if (s.finals >= FIX_FINAL_TRIES) return finish(s, 'not_found', r.blocked);
  return { ...s, finals: s.finals + 1, stage: 'narrow', hunts: r.blocked.map((c) => wholeHunt(s, c)) };
}
/** 막힌 글 전체에서 하나씩 빼 보기 */
const wholeHunt = (s: FixState, c: string): Hunt => { const all = wordsOf(s.text).map((_w, i) => i); return { c, mode: 'drop', piece: all, ctx: { base: 'whole', keep: all } }; };

// ─────────────── 다음 할 일(§4-3) ───────────────

/** 지금 상태에서 다음 할 일 하나 — 보내지 않고 나아갈 수 있는 데까지 나아간 상태를 함께 돌려준다 */
export function nextFixStep(s0: FixState): { state: FixState; step: FixStep } {
  let s = s0;
  for (let guard = 0; guard < 200; guard++) {
    if (s.end) return { state: s, step: { do: 'end' } };
    if (s.round) {
      const r = s.round;
      const miss = r.probes.map((p, i) => ({ p, i, cs: p.carriers.filter((c) => !r.got[`${i}|${c}`]) })).filter((x) => x.cs.length > 0);
      if (miss.length === 0) { s = absorb(s); continue; }
      if (r.tries >= 2) { s = finish(s, r.failed ? 'failed' : 'no_reply', [...new Set(miss.flatMap((m) => m.cs))]); continue; }
      if (s.rounds >= FIX_MAX_ROUNDS) { s = finish(s, 'not_found', stuckOf(s)); continue; }
      // 확인 글의 번호표 = 위에서부터(시험 글은 아래에서부터 · 묶음 8번 × 글 8개라 만나지 않는다)
      const tag = tagOf(s.seed, 99 - s.rounds);
      return { state: s, step: { do: 'send', probes: miss.map((m) => ({ probe: m.i, kind: m.p.kind, tag: m.p.tag, lms: m.p.lms, body: m.p.body, subject: m.p.subject, carriers: m.cs })), control: { tag, body: `[한줄로 검사 확인] ${tag}` } } };
    }
    if (s.stage === 'recall') { const t = recallText(s); if (t) return { state: s, step: { do: 'recall', text: t } }; s = { ...s, stage: 'first' }; continue; }
    if (s.stage === 'first') { s = openFirst(s); continue; }
    if (s.stage === 'narrow') { s = openNarrow(s); continue; }
    if (s.stage === 'ask') {
      // 대행은 제목을 바꾸지 않는다(지금과 같음) · 막는 부분이 제목뿐이고 그 본문이 번호표 없이 이미 나갔으면 바꿔도 확인할 수 없다
      const inTitle = s.causes.map((c) => wordsOf(s.text)[c.piece[0]].f === 's');
      if (inTitle.length > 0 && (s.owner === 'agency' ? inTitle.includes(true) : !inTitle.includes(false) && titleOnly(s, s.text))) { s = finish(s, 'not_found', stuckOf(s)); continue; }
      const urls = [...new Set(s.causes.filter((c) => c.url && c.to === null && c.cands.length === 0).map((c) => c.url!))];
      // 짧은 주소로 바꿀 수 없는 주소가 섞이면 묻지 않고 못 찾음(받는 사람마다 달라지는 주소는 하나로 바꾸면 그 값이 사라진다)
      if (!urls.every(canShorten)) { s = finish(s, 'not_found', stuckOf(s)); continue; }
      if (urls.length > 0) return { state: s, step: { do: 'ask', urls } };
      s = { ...s, stage: 'words' }; continue;
    }
    if (s.stage === 'words') {
      const words = wordsOf(s.text);
      const open = s.causes.filter((c) => c.to === null).length;
      const need = s.causes.map((c, i) => ({ c, i })).filter((x) => x.c.to === null && x.c.cands.length === 0);
      if (need.length === 0) { s = { ...s, stage: 'swap' }; continue; }
      if (need.some((x) => x.c.asks >= FIX_WORD_TRIES)) { s = finish(s, 'not_found', stuckOf(s)); continue; }
      const asks = need.map(({ c, i }) => { const r = rangeOf(s.text, words, c); return { cause: i, field: r.f, row: r.line, line: linesOf(s.text, r.f)[r.line], from: r.from, to: r.to, target: r.target, tried: c.tried }; });
      return { state: s, step: { do: 'words', asks, per: perCause(open) } };
    }
    if (s.stage === 'swap') { s = openSwap(s); continue; }
    // ⑤ 마지막 확인 — 고른 말을 글에 넣고, 고객이 복사할 글 그대로 3사 일반 검사 한 번
    if (s.causes.length > 0) { s = { ...s, text: applyEdits(s.text, wordsOf(s.text), s.causes.map((c) => ({ piece: c.piece, to: c.to!, url: c.url }))), causes: [] }; continue; }
    return { state: s, step: { do: 'check', ...assembleFix(s.text, s.env) } };
  }
  throw new Error('fix-plan: 상태가 나아가지 않습니다');
}
/** 막는 부분 하나에 줄 후보 수(하나뿐이면 일곱) */
const perCause = (open: number) => (open <= 1 ? FIX_SLOTS - 1 : Math.max(1, Math.floor(FIX_SLOTS / open)));

/** 시험 글 목록 → 글자가 같은 글은 하나로(통신사 합침) · 글마다 번호표 하나 · SMS 글이 번호표 때문에 90바이트를 넘으면 그 시험 글만 LMS */
function openRound(s: FixState, list: ReadonlyArray<Omit<Ref, 'probe'> & { text: FixText }>, groups: Group[] = []): FixState {
  const probes: PlanProbe[] = []; const refs: Ref[] = []; const keys: string[] = []; let tags = s.tags;
  for (const { text, ...x } of list) {
    const plain = assembleFix(text, s.env); const key = `${plain.subject}\n${plain.body}`;
    let at = keys.indexOf(key);
    if (at < 0) {
      const tag = tagOf(s.seed, ++tags); const t = assembleFix(text, s.env, tag);
      at = keys.push(key) - 1;
      probes.push({ kind: x.kind, carriers: [], tag, lms: s.env.lms || smsRowOverLimit('S', t.body), body: t.body, subject: t.subject });
    }
    probes[at].carriers = [...new Set([...probes[at].carriers, ...x.carriers])];
    refs.push({ ...x, probe: at });
  }
  return { ...s, tags, round: { probes, refs, groups, got: {}, tries: 0, failed: false } };
}

/** ① 처음 — 원래 글 · 뼈대 · (기억) · 조각 글 */
function openFirst(s: FixState): FixState {
  const words = wordsOf(s.text);
  const all = words.map((_w, i) => i);
  const kids = kidsOf(all, words, s.text, FIX_SLOTS - 2 - (s.memory ? 1 : 0), new Set(s.known.blocked));
  return openRound(s, [
    { kind: 'whole', carriers: s.carriers, text: s.text },
    { kind: 'frame', carriers: s.carriers, text: layout(s.text, words, { base: 'frame', keep: [] }) },
    ...(s.memory ? [{ kind: 'memory' as const, carriers: s.carriers, text: s.memory }] : []),
    ...kids.map((k, i) => ({ kind: 'part' as const, carriers: s.carriers, text: layout(s.text, words, { base: 'frame', keep: k }), k: i, ...(k.length === 1 ? { word: k[0] } : {}) })),
  ], [{ mode: 'split', piece: all, ctx: { base: 'whole', keep: all }, cs: s.carriers, kids }]);
}

const huntKey = (h: { mode: string; piece: Piece; ctx: Ctx }) => `${h.mode}|${h.piece.join()}|${h.ctx.base}|${h.ctx.keep.join()}`;

/** ② 나누기 · ③ 빼기 — 말 하나로 좁혀진 것은 보내지 않고 막는 부분으로 */
function openNarrow(s: FixState): FixState {
  const words = wordsOf(s.text);
  const sure = s.hunts.filter((h) => h.piece.length === 1);
  if (sure.length > 0) return sure.reduce((n, h) => addCause(n, words, h.piece, h.c, h.ctx), { ...s, hunts: s.hunts.filter((h) => h.piece.length > 1) });
  if (s.hunts.length === 0) return { ...s, stage: 'ask' };
  const groups = new Map<string, Group>();
  for (const h of s.hunts) {
    const g = groups.get(huntKey(h));
    if (g) g.cs.push(h.c); else groups.set(huntKey(h), { mode: h.mode, piece: h.piece, ctx: h.ctx, cs: [h.c], kids: [] });
  }
  const now = [...groups.entries()].slice(0, FIX_HUNTS_PER_ROUND);
  const hot = new Set(s.known.blocked);
  const picked = now.map(([, g]) => ({ ...g, kids: kidsOf(g.piece, words, s.text, Math.floor(FIX_SLOTS / now.length), hot) }));
  const taken = new Set(now.map(([k]) => k));
  return openRound({ ...s, hunts: s.hunts.filter((h) => !taken.has(huntKey(h))) }, picked.flatMap((g, gi) => g.kids.map((k, ki) => ({
    kind: g.mode === 'split' ? 'part' as const : 'drop' as const, carriers: g.cs, g: gi, k: ki, ...(g.mode === 'split' && k.length === 1 ? { word: k[0] } : {}),
    text: layout(s.text, words, g.mode === 'split' ? { base: 'frame', keep: k } : { base: g.ctx.base, keep: g.ctx.keep.filter((x) => !k.includes(x)) }),
  }))), picked);
}

/** 막는 부분 더하기 — 숫자 · 자리가 든 말이면 그 줄 전체로 · 같은 줄에서 겹치면 넓은 쪽 하나로 · 말 하나가 주소면 주소 */
function addCause(s: FixState, words: Word[], piece: Piece, c: string, ctx: Ctx): FixState {
  const line = words.map((_w, i) => i).filter((i) => sameLine(words[i], words[piece[0]]));
  const urlOf = (p: Piece) => (p.length === 1 ? urlOfWord(wordText(s.text, words[p[0]])) : null);
  let range = !urlOf(piece) && piece.some((i) => HARD_RE.test(wordText(s.text, words[i]))) ? line : piece;
  let by: Record<string, Ctx> = { [c]: ctx };
  const rest: FixCause[] = [];
  for (const x of s.causes) {
    const lo = Math.min(...x.piece, ...range); const hi = Math.max(...x.piece, ...range);
    if (!line.includes(x.piece[0]) || !x.piece.some((i) => range.includes(i))) { rest.push(x); continue; }
    range = line.filter((i) => i >= lo && i <= hi);
    by = { ...x.by, ...by };
  }
  return { ...s, causes: [...rest, { piece: range, by, url: urlOf(range), cands: [], tried: [], asks: 0, to: null }].sort((a, b) => a.piece[0] - b.piece[0]) };
}

/** ④ 바꿀 말 — 막혔던 글 안에서 막는 부분만 바꾼다. 조각 글 쪽 = 그 줄 전체(그 줄의 다른 막는 부분은 고른 말로 · 아직 없으면 뺀다) */
function openSwap(s: FixState): FixState {
  const open = s.causes.map((c, i) => ({ c, i })).filter((x) => x.c.to === null);
  if (open.length === 0) return { ...s, stage: 'final' };
  if (open.some((x) => x.c.cands.length === 0)) return { ...s, stage: 'words' };
  const words = wordsOf(s.text);
  const list: Array<Omit<Ref, 'probe'> & { text: FixText }> = [];
  for (let k = 0; k < FIX_SLOTS; k++) {
    for (const { c, i } of open) {
      if (k >= c.cands.length) continue;
      const seen = new Map<string, { ctx: Ctx; cs: string[] }>();   // 통신사마다 막혔던 글이 다르면 그 글마다
      for (const [cc, ctx] of Object.entries(c.by)) { const id = `${ctx.base}|${ctx.keep.join()}`; const x = seen.get(id); if (x) x.cs.push(cc); else seen.set(id, { ctx, cs: [cc] }); }
      // 후보의 답은 그 부분을 막은 통신사 전부에서 나와야 한다 → 다 못 실으면 이번 묶음에 싣지 않는다
      if (list.length + seen.size > FIX_SLOTS) continue;
      const others = s.causes.filter((x) => x !== c);
      const edits: Edit[] = [{ piece: c.piece, to: c.cands[k], url: c.url }, ...others.filter((x) => x.to !== null).map((x) => ({ piece: x.piece, to: x.to!, url: x.url }))];
      const line = words.map((_w, x) => x).filter((x) => sameLine(words[x], words[c.piece[0]]));
      const cut = new Set(others.filter((x) => x.to === null).flatMap((x) => x.piece));
      for (const { ctx, cs } of seen.values()) {
        const keep = ctx.base === 'whole' ? ctx.keep : [...new Set([...ctx.keep, ...line])].filter((x) => !cut.has(x)).sort((a, b) => a - b);
        list.push({ kind: 'swap', carriers: cs, cause: i, cand: k, text: layout(s.text, words, { base: ctx.base, keep }, edits) });
      }
    }
  }
  return openRound(s, list);
}

/** 답이 다 모인 묶음을 상태에 넣는다 */
function absorb(s: FixState): FixState {
  const r = s.round!;
  const n0: FixState = { ...s, round: null };
  const ans = (x: Ref | undefined, c: string): FixAnswer | undefined => (x ? r.got[`${x.probe}|${c}`] : undefined);
  const words = wordsOf(s.text);
  if (s.stage === 'swap') {
    const causes = s.causes.map((c, i) => {
      const mine = r.refs.filter((x) => x.cause === i);
      const ks = [...new Set(mine.map((x) => x.cand!))].sort((a, b) => a - b);
      const ok = ks.find((k) => mine.filter((x) => x.cand === k).every((x) => x.carriers.every((cc) => ans(x, cc) === 'pass')));
      if (ks.length === 0) return c;
      return ok !== undefined ? { ...c, to: c.cands[ok], cands: [] } : { ...c, tried: [...c.tried, ...ks.map((k) => c.cands[k])], cands: c.cands.filter((_x, k) => !ks.includes(k)) };
    });
    const n = { ...n0, causes };
    return causes.some((c) => c.to === null && c.cands.length === 0 && c.asks >= FIX_WORD_TRIES) ? finish(n, 'not_found', stuckOf(n)) : n;
  }
  if (s.stage === 'first') {
    const one = (k: FixProbeKind) => r.refs.find((x) => x.kind === k);
    const stuck = s.carriers.filter((c) => ans(one('whole'), c) === 'blocked');
    if (stuck.length === 0) return { ...n0, stage: 'final' };
    if (s.memory && stuck.every((c) => ans(one('memory'), c) === 'pass')) return { ...n0, text: s.memory, usedMemory: true, stage: 'final' };
    const frameBlocked = stuck.filter((c) => ans(one('frame'), c) === 'blocked');
    const hunts = stuck.flatMap((c): Hunt[] => {
      const hit = frameBlocked.includes(c) ? [] : r.groups[0].kids.filter((_k, i) => ans(r.refs.find((x) => x.kind === 'part' && x.k === i), c) === 'blocked');
      return hit.length > 0 ? hit.map((k) => ({ c, mode: 'split', piece: k, ctx: { base: 'frame', keep: k } })) : [wholeHunt(s, c)];
    });
    return { ...n0, frameBlocked, hunts, stage: 'narrow' };
  }
  let n: FixState = n0;
  r.groups.forEach((g, gi) => {
    for (const c of g.cs) {
      const hits = (want: FixAnswer) => g.kids.filter((_k, ki) => ans(r.refs.find((x) => x.g === gi && x.k === ki), c) === want);
      const hunt = (...add: Hunt[]) => { n = { ...n, hunts: [...n.hunts, ...add] }; };
      if (g.mode === 'split') {
        const hit = hits('blocked');
        if (hit.length > 0) hunt(...hit.map((k): Hunt => ({ c, mode: 'split', piece: k, ctx: { base: 'frame', keep: k } })));
        else if (oneLine(words, g.piece)) n = addCause(n, words, g.piece, c, { base: 'frame', keep: g.piece });
        else hunt({ c, mode: 'drop', piece: g.piece, ctx: { base: 'frame', keep: g.piece } });
        continue;
      }
      const ok = hits('pass');
      const hard = (k: Piece) => Number(k.some((i) => { const t = wordText(s.text, words[i]); return HARD_RE.test(t) || FIX_URL_RE.test(t) || (s.owner === 'agency' && words[i].f === 's'); }));
      if (ok.length > 0) {
        const pick = [...ok].sort((a, b) => hard(a) - hard(b) || a.length - b.length || a[0] - b[0])[0];
        if (oneLine(words, pick)) n = addCause(n, words, pick, c, g.ctx); else hunt({ c, mode: 'drop', piece: pick, ctx: g.ctx });
      } else if (g.kids.length >= 3 && !s.frameBlocked.includes(c)) {
        const cut = new Set(g.kids[0]);
        hunt({ c, mode: 'drop', piece: g.piece.filter((i) => !cut.has(i)), ctx: { base: g.ctx.base, keep: g.ctx.keep.filter((i) => !cut.has(i)) } });
      } else if (!n.end) n = finish(n, 'not_found', [c]);
    }
  });
  return n;
}

/** 화면의 진행(§2-2) — 네 단계 중 어디 · 지금까지 찾은 막는 부분 · 이 글에 든 「지난번에 막힌 말」 */
export function fixProgress(s: FixState): { phase: 'resend' | 'find' | 'words' | 'check'; found: Array<{ carriers: string[]; text: string }>; known: string[]; urls: string[] } {
  const words = wordsOf(s.text);
  const phase = s.stage === 'recall' || s.stage === 'first' ? 'resend' : s.stage === 'narrow' || s.stage === 'ask' ? 'find' : s.stage === 'final' ? 'check' : 'words';
  const mine = new Set(wordsOf(s.source).map((w) => fixExpr(wordText(s.source, w))));
  // 같은 말이 여러 자리(제목 · 본문)를 막으면 한 줄로
  const by = new Map<string, Set<string>>();
  for (const c of s.causes) { const t = rangeOf(s.text, words, c).target; by.set(t, new Set([...(by.get(t) ?? []), ...Object.keys(c.by)])); }
  return {
    phase, found: [...by].map(([text, cs]) => ({ carriers: s.all.filter((x) => cs.has(x)), text })),
    known: s.known.blocked.filter((x) => mine.has(x)), urls: [...new Set(s.causes.filter((c) => c.url && c.to === null).map((c) => c.url!))],
  };
}

// ─────────────── 묶음 판정(§4-1) ───────────────

export interface FixRow {
  id: string; probe: number; control: boolean; carrier: string; phone: string;
  okAtMs: number | null; failed: boolean; phoneAtMs: number | null;
}
/** 한 묶음의 판정 — 아직이면 null · 끝났으면 줄마다 결과 + 통신사마다 답(답 없음은 빠짐) */
export function judgeFixRound(rows: ReadonlyArray<FixRow>, openedAtMs: number, nowMs: number): {
  results: Array<{ id: string; result: 'pass' | 'blocked' | 'failed' | 'unknown' }>;
  answers: Array<{ probe: number; carrier: string; answer: FixAnswer }>;
  failed: boolean; silent: Array<{ carrier: string; phone: string }>;
} | null {
  const controlAt = new Map(rows.filter((r) => r.control && r.phoneAtMs !== null).map((r) => [r.phone, r.phoneAtMs!]));
  // 확인 글이 온 폰 = 마지막 글이 온 때부터 센다 — 아직 받는 중인 폰의 늦은 글을 막힘으로 적지 않는다
  for (const r of rows) if (r.phoneAtMs !== null && controlAt.has(r.phone)) controlAt.set(r.phone, Math.max(controlAt.get(r.phone)!, r.phoneAtMs));
  const over = nowMs - openedAtMs >= FIX_ROUND_WAIT_MS;
  const results = rows.map((r) => {
    if (r.phoneAtMs !== null) return { r, result: 'pass' as const };
    if (r.failed) return { r, result: 'failed' as const };
    const heard = controlAt.get(r.phone);
    if (!r.control && r.okAtMs !== null && heard !== undefined) {
      return { r, result: nowMs - Math.max(r.okAtMs, heard) >= FIX_GRACE_MS ? 'blocked' as const : null };
    }
    return { r, result: over ? 'unknown' as const : null };
  });
  if (results.some((x) => x.result === null)) return null;
  const answers: Array<{ probe: number; carrier: string; answer: FixAnswer }> = [];
  for (const { r } of results) {
    if (r.control || answers.some((a) => a.probe === r.probe && a.carrier === r.carrier)) continue;
    const mine = results.filter((x) => !x.r.control && x.r.probe === r.probe && x.r.carrier === r.carrier).map((x) => x.result);
    const answer = mine.includes('pass') ? 'pass' : mine.includes('blocked') ? 'blocked' : null;
    if (answer) answers.push({ probe: r.probe, carrier: r.carrier, answer });
  }
  return {
    results: results.map((x) => ({ id: x.r.id, result: x.result! })), answers, failed: results.some((x) => x.result === 'failed'),
    silent: results.filter((x) => x.r.control && x.result === 'unknown').map((x) => ({ carrier: x.r.carrier, phone: x.r.phone })),
  };
}

/**
 * 마지막 확인(3사 일반 검사)의 답(§6-5) — 아직이면 null · 성공 = **모든 통신사**의 결과가 있고 전부 통과.
 *   확인 중 행이 있으면 기다린다 · 빠지거나 못 가린 통신사가 하나라도 있으면 장애(막은 통신사가 함께 있어도 · 같은 글을 한 번 더 본다) · 모두 가려졌을 때만 막힘.
 */
export function judgeFixCheck(status: string, rows: ReadonlyArray<{ carrier: string; result: string | null }>, all: ReadonlyArray<string>): { blocked: string[] } | { error: 'no_reply'; carriers: string[] } | null {
  if (status !== 'completed' || rows.some((r) => r.result === 'unconfirmed')) return null;
  const lost = all.filter((c) => !rows.some((r) => r.carrier === c) || rows.some((r) => r.carrier === c && r.result !== 'pass' && r.result !== 'blocked'));
  if (lost.length > 0) return { error: 'no_reply', carriers: lost };
  return { blocked: [...new Set(rows.filter((r) => r.result === 'blocked').map((r) => r.carrier))] };
}

// ─────────────── 끝 문장(§2-3) ───────────────

const names = (cs: ReadonlyArray<string>) => [...new Set(cs)].map(getCarrierLabel).join(', ');
/** 끝 문장 — 화면 = 해요체 · formal = 문자 · 메일(합니다체) */
export function fixEndText(end: NonNullable<FixState['end']>, formal = false): string {
  const say = (yo: string, da: string) => (formal ? da : yo);
  const where = names(end.carriers) || '통신사';
  if (end.kind === 'as_is') return say('지금 다시 보내니 세 통신사에 모두 도착했어요. 고치지 않고 보내셔도 돼요.', '다시 보내니 세 통신사에 모두 도착했습니다.');
  if (end.kind === 'found') return say('도착하는 글을 찾았어요.', '도착하는 글을 찾았습니다.');
  if (end.kind === 'no_reply') return say(`이 번호로 보낸 확인 문자가 ${where}에 도착했는지 알 수 없어 멈췄어요. 발신번호가 막혔거나 검사 응답이 늦는 경우예요.`, `확인 문자가 ${where}에 도착했는지 알 수 없어 확인하지 못했습니다.`);
  if (end.kind === 'failed') return `${say('통신사가 확인 문자를 받아 주지 않아 멈췄어요.', '통신사가 확인 문자를 받아 주지 않았습니다.')}${end.reason ? ` ${end.reason}` : ''}`;
  if (end.kind === 'refused') return say('이 글은 고쳐 드릴 수 없어요.', '이 글은 고쳐 드릴 수 없습니다.');
  if (end.kind === 'stopped') return end.reason || say('멈췄어요.', '확인을 멈췄습니다.');
  const parts = end.exprs.slice(0, 3).map((x) => `‘${x.length > 30 ? `${x.slice(0, 30)}…` : x}’`).join(', ');
  return `${say(`${where}에 도착하는 글을 찾지 못했어요.`, `${where}에 도착하는 글을 찾지 못했습니다.`)} ${parts ? `막는 부분: ${parts}` : say('막는 부분을 가려내지 못했어요.', '막는 부분을 가려내지 못했습니다.')}`;
}
