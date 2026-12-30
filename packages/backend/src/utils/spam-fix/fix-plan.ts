/**
 * fix-plan.ts — 스팸 문안 고치기의 순수 판단 CT (★2026-12-22 C202 · ★2026-12-27 새 순서 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §20)
 *
 * 막는 말을 찾지 않는다. 이미 도착한 글을 바탕으로 새로 쓴 글(fix-whole.ts)을 막힌 통신사에 한 통씩 보내다가, 도착하면 그 글을 나머지 통신사에 확인한다(§23).
 *   nextFixStep = 다음 할 일 · recordAsk / recordTexts / roundSent / recordCheck = 답을 상태에 넣는다 · judgeProbe = 보낸 글 한 통의 판정 · judgeFixCheck = 확인(일반 검사)의 답 · fixEndText = 끝 문장.
 *   보낸 글의 답은 상태에 담지 않는다 → 늘 표에서 읽어 넣어 준다(FixMarks). 닫힌 뒤 늦게 온 도착도 다음 판단에 쓰인다.
 * DB · 문자 · AI 0. 그 일은 fix-run.ts 가 한다.
 *
 * 왜 이 순서인가(1227 실측): 막힘 하나를 확정하는 데 45초 넘게 걸린다 → 한 말씩 찾던 옛 순서는 스무 번 넘게 차례로 기다려 40분 · 56통을 쓰고도 못 찾았다.
 *   한 통씩인 까닭 = 도착은 20초 안에 안다(1227 실측 KT 3 · 7 · 11초) → 막힘을 확정하기 전에 다음 글을 보내고, 늦게 온 도착도 그대로 쓴다.
 * ⛔ 글 하나에 보내는 시험 문자 = FIX_MAX_SENT 통까지(원문 확인 + 새 글 + 나머지 통신사 확인).
 * ⛔ 「찾음」 = 세 통신사 모두에서 도착을 본 그 글만.
 */
import { createHash } from 'crypto';
import { buildAdMessage, buildAdSubject, AD_REJECT_FOOTER_RE } from '../messageUtils';
import { getCarrierLabel } from '../sms-result-map';
import { findVarTokens, hasLiteralVar, replaceLiteralVar, replaceVarTokens } from '../var-tokens';
import { validateCustomShortLinkUrl } from '../dm/dm-custom-short-link-core';
import { lineUrls, trimLinkTail } from '../link-segments';

/** 글 하나에 보내는 시험 문자 상한(원문 셋 + 새 글 셋 + 나머지 통신사 둘) · 한 일감에서 보내 보는 새 글 수 · 통신사가 받았는데 이만큼 지나도 폰 보고가 없으면 다음 글을 보낸다(막힘 확정은 아니다) */
export const FIX_MAX_SENT = 8;
export const FIX_MAX_TEXTS = 3;
export const FIX_NEXT_SECONDS = 20;
/** 막힘 확정 = 통신사가 받았다고 한 때 · 그 폰의 마지막 도착 중 늦은 때부터 GRACE 가 지나고, 보낸 지 MIN 이 지난 뒤(폰은 장문을 한 통씩 받는다) · 답 없음 = 보낸 지 WAIT 뒤 */
export const FIX_GRACE_MS = 30_000;
export const FIX_BLOCK_MIN_MS = 45_000;
export const FIX_ROUND_WAIT_MS = 120_000;
/** AI 가 이어서 답하지 않으면 그만 묻는 수 */
const FIX_AI_DOWN_MAX = 3;

const AD_HEAD_RE = /^\s*[(（]\s*광고\s*[)）]\s*/;
const EDGE = '\\s■□●○◆◇▶▷►▲△▼▽★☆♥♡>＞<※*·•\\-–[\\](){}「」『』【】,.!?:;"\'`~…';
const HEAD_EDGE_RE = new RegExp(`^[${EDGE}]+`);
const TAIL_EDGE_RE = new RegExp(`[${EDGE}]+$`);
/**
 * 글 속 주소(엔진의 주소 판정은 이것뿐 · fix-whole 의 가림도 이것) — 넓게 본다(잘못 봐도 그 글자를 그대로 둘 뿐이다).
 *   http · www 로 시작 · 도메인 뒤에 길 · 물음표 값이 붙음 = 글자 종류와 끝이 무엇이든(값은 거기에만 실린다) · 도메인만 = 끝이 영문 소문자거나, 영문 이름 바로 뒤의 영문(「HANJUL.AI」 · 대소문자를 가리지 않는다 · 점 찍힌 상호 「DR.MARTENS」도 여기 든다 = 바꾸지도 빼지도 않는 글자)이거나, 한글 · 숫자 이름 뒤 대문자로도 쓰는 흔한 끝 일곱(「있습니다.VIP」 · 「2.NEW」는 주소가 아니다)이거나, 한글 최상위 도메인 넷.
 */
export const FIX_URL_RE = /(?:[Hh][Tt]{2}[Pp][Ss]?:\/\/|[Ww]{3}\.)\S+|(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?[/?#]\S*|(?:[\p{L}\p{N}_-]+\.)+(?:(?:[Xx][Nn]--[\w-]+|[^\P{L}가-힣]{2,}|한국|삼성|닷컴|닷넷)(?::\d+)?[/?#]\S*|(?:xn--[a-z0-9-]+|(?:[a-z]{2,}|(?<=[A-Za-z][\w-]*\.)[A-Za-z]{2,}|[Cc][Oo][Mm]|[Nn][Ee][Tt]|[Oo][Rr][Gg]|[Kk][Rr]|[Bb][Ii][Zz]|[Ss][Hh][Oo][Pp]|[Ss][Tt][Oo][Rr][Ee])(?![A-Za-z]|:\/\/)|(?:한국|삼성|닷컴|닷넷)(?![가-힣]))(?::\d+)?)/u;
/** 글 속 주소 전부 */
export const FIX_URLS_RE = new RegExp(FIX_URL_RE.source, 'gu');
/** 말 하나의 주소 — http 로 시작하는 주소가 먼저(「www.ssg.com▶https://…」처럼 앞의 주소에 붙어 있어도 · 주소에 쓸 수 있는 글자로 이어졌으면 앞 주소의 값일 수 있어 떼지 않는다) */
const urlIn = (t: string) => { const all = [...t.matchAll(FIX_URLS_RE)]; return /(?<![\p{L}\p{N}_\-.~:/?#[\]@!$&'()*+,;=%])https?:\/\/\S+/iu.exec(t) ?? all.find((m) => /^http/i.test(m[0])) ?? all[0]; };
/** 자리를 셀 때만 쓰는 꼴 — 이름에 빈칸이 있는 칸(「%최근 구매일%」)의 빈칸을 밑줄로(글자 수는 그대로) · 말 나누기 · 주소 찾기 · 주소 가림이 칸을 반으로 가르지 않게 이것을 거친다 */
export const glueVars = (text: string, env: Pick<FixEnv, 'sample'>): string =>
  Object.keys(env.sample ?? {}).filter((k) => /\s/.test(k)).reduce((x, k) => replaceLiteralVar(x, k, k.replace(/\s/g, '_')), text);
/** 말 하나 속 주소 글자(막는 부분) — 끝 = link-segments 한 곳 · 뒤에 글자가 더 붙어 끝을 모르거나 http 로 시작하지 않으면 넓은 판정 그대로(짧은 주소로는 못 바꾼다) */
export function urlOfWord(word: string, env: Pick<FixEnv, 'sample'>): string | null {
  const hit = urlIn(glueVars(word, env));
  if (!hit) return null;
  const wide = hit[0]; const u = lineUrls(wide)[0];
  const url = u && wide.startsWith(u) && !/[\p{L}\p{N}]/u.test(wide.slice(u.length)) ? u : trimLinkTail(wide);
  return word.slice(hit.index, hit.index + url.length);
}
/** 남의 단축 URL 서비스 — 같은 곳으로 가는 한줄로 짧은 주소로 먼저 바꿔 보는 곳(★1227 실측 = 주소만 바꾼 짝에서 bit.ly 막힘 · hlj.kr 도착). 모두 https 로 열린다(1227 확인) · 포털과 SNS 가 스스로 내는 짧은 주소(naver.me · youtu.be)는 뺀다 */
export const FIX_SHORT_HOSTS = ['bit.ly', 'tinyurl.com', 'b.link', 'buly.kr', 'url.kr', 'me2.do', 'han.gl', 'vo.la', 'abit.ly', 'c11.kr', 'lrl.kr', 't.ly', 'is.gd', 'v.gd', 'cutt.ly', 'rebrand.ly', 'ow.ly', 'shorturl.at', 'zrr.kr', 'muz.so', 'tiny.cc'];
const HTTP_RE = /^https?:\/\//i;
const isShortLink = (u: string) => FIX_SHORT_HOSTS.includes(u.replace(HTTP_RE, '').split(/[/?#:]/)[0].toLowerCase());
/** 짧은 주소의 목적지 — http 없이 적은 단축 URL 에는 https 를 붙인다 */
export const linkTarget = (u: string): string => (HTTP_RE.test(u) || !isShortLink(u) ? u : `https://${u}`);
/**
 * 짧은 주소로 바꿔도 되는 주소(묻는 자리와 만드는 자리가 함께 쓴다) — http 로 시작 · 괄호 · 쉼표처럼 글의 구분자로도 읽히는 글자가 하나도 없고 영문 · 숫자 · 밑줄 · 빗금 · 등호로 끝남(어디까지가 주소인지 확실하다) ·
 *   받는 사람마다 같음 · 실제로 만들 수 있음. 그 밖은 묻지 않고 못 찾음으로 끝낸다(다른 곳으로 가는 주소를 고객 글에 넣지 않는다).
 */
export function canShorten(u: string, env: Pick<FixEnv, 'sample'>): boolean {
  const to = linkTarget(u);
  return /^https?:\/\/[\w.-]+(?::\d+)?(?:[/?#][\w./?#&=+%@-]*)?(?<=[\w/=])$/i.test(to) && findVarTokens(u).length === 0
    && !Object.keys(env.sample ?? {}).some((k) => hasLiteralVar(u, k)) && validateCustomShortLinkUrl(to).ok;
}
/** 글 속 남의 단축 URL 가운데 바꿀 수 있는 것(글자 그대로 · 한 번씩) — 서비스 이름만 있고 길이 없는 것(「https://bit.ly」)은 아니다 */
export const shortLinksOf = (t: FixText, env: Pick<FixEnv, 'sample'>): string[] => [...new Set(wordsOf(t, env).flatMap((w) => {
  const u = urlOfWord(wordText(t, w), env);
  return u && isShortLink(u) && /[^/]\/\w/.test(u) && canShorten(u, env) ? [u] : [];
}))];
/** 시작한 자리 — card = AI 오퍼레이터의 카드(요금제) · check = 무료 체험 검사 창(막힌 체험 검사마다 한 번). 표에는 옛 agency(대행 · 1226 뺌)가 남아 있다 */
export type FixOwner = 'card' | 'check';
/** unpaid = 찾았지만 아직 값을 내지 않아 보관한 글(크레딧이 모자랐다 · 짧게 줄인 글이라 먼저 알린다) — 열면 걷는다 · end.text = 그 글 */
export type FixEndKind = 'as_is' | 'found' | 'unpaid' | 'not_found' | 'no_reply' | 'failed' | 'refused' | 'stopped';

/** 글 한 벌(고객이 넣은 꼴 그대로) — short = 원문보다 짧게 줄여 쓴 글 · 값 = 빠진 내용(없으면 빈 글자) · 모양을 지킨 글에는 없다 */
export interface FixText { body: string; subject: string; short?: string }
/** 고객이 넣은 글을 짧게 줄인 글인가(글자 수 80% 이하) — null = 아니다. 줄여 쓴 글을 고르는 쪽(fix-whole)과 「줄었어요」라고 알리는 화면(fixRunView)이 이 하나로 센다.
 *   몇 글자만 줄고 항목이 문장으로 이어진 글은 짧은 글이 아니다(1231 미리 보기 = 폴라초이스 289자 → 287자) */
const CUT = 0.8;
export const cutFrom = (source: FixText, t: FixText): { from: number; to: number } | null => (t.body.length <= source.body.length * CUT ? { from: source.body.length, to: t.body.length } : null);
/** sample = 발송 창이 그 글에 실제로 쓴 칸 이름(「%이름%」 글자 그대로) → 넣은 값 · null = 받는 사람이 없다(카드에 붙여 넣은 글) */
export interface FixEnv { ad: boolean; lms: boolean; opt080: string; sample: Record<string, string> | null }
/** 말 하나 = 제목(s) · 본문(b)의 한 줄 속 자리 */
interface Word { f: 's' | 'b'; line: number; from: number; to: number }

/** 상태 꼴의 번호 — 순서나 문자 수 상한이 바뀌면 올린다(배포 때 돌던 옛 꼴은 닫는다 · fix-run) */
export const FIX_STATE_V = 3;
/** 확인(일반 검사)의 글 번호 — 원문 */
export const FIX_SOURCE = -1;
export interface FixState {
  v: typeof FIX_STATE_V; owner: FixOwner; all: string[];
  /** 막은 통신사 — 검사 창 = 부모 검사가 가렸다 · 카드 = 원문 확인(또는 오늘 막힌 같은 글의 검사)이 가린다 · 한 번 정하면 바꾸지 않는다 */
  carriers: string[];
  source: FixText; env: FixEnv;
  /** 남의 단축 URL 을 한줄로 짧은 주소로 — yes = 시작할 때 골랐다 · ask = 원문이 막힌 뒤 묻는다 · 한 번 쓰고 지운다 · linked = 바꾼 글(있으면 이 글에서 새로 쓴다) */
  linkFirst?: 'yes' | 'ask'; linked?: FixText;
  /** 새로 쓴 글(쓴 차례) · dry = 써 봤지만 모양을 지킨 글이 나오지 않았다 · aiDown = AI 가 이어서 답하지 않은 수 */
  texts: FixText[]; dry?: boolean; aiDown?: number;
  /** 보낸 묶음 = 글 번호(하나씩) · 통신사 */
  rounds: Array<{ at: number[]; to: string[] }>;
  /** 지금 확인하는 글과 물은 통신사(원문도) — 걸기 전에 적는다(그 사이 늦은 도착이 와도 걸어 둔 확인은 이 글 · 이 통신사의 것이다) */
  now?: { text: number; to: string[] };
  /** 끝난 확인(일반 검사 · 차례 = 이름표 번호) — error = 답을 다 받지 못했다 */
  checks: Array<{ text: number; to: string[]; error?: 'no_reply' | 'failed'; reason?: string }>;
  end: { kind: FixEndKind; carriers: string[]; reason?: string; text?: number; tried?: number; /** 짧게 줄인 글이라 먼저 알리려고 보관했다(unpaid) */ short?: boolean } | null;
  /** 접수할 때 알린 값 — 찾으면 이만큼 걷는다 · 없음 = 걷지 않는다(무료 체험 · 값을 붙이기 전에 시작한 일감) */
  fee?: number;
  /** 이 일감이 걷은 크레딧(화면 표시용 · 진실 = 크레딧 원장) */
  charged?: number;
}
/** 글 하나 · 통신사 하나의 답 — doubt = 통신사는 받았는데 폰 보고가 없다(확인 문자가 막힘 · 단말 고장을 가르는 중) · lost = 답을 받지 못함 · wait = 기다리는 중 · slow = 기다리는 중이지만 올 때가 지났다(다음 글을 보내도 된다) */
export type FixMark = 'pass' | 'blocked' | 'doubt' | 'lost' | 'wait' | 'slow';
/** 「글 번호|통신사」 → 답(원문 = -1) */
export type FixMarks = Readonly<Record<string, FixMark>>;
export type FixStep =
  | { do: 'ask'; urls: string[]; /** 시작할 때 골랐다(묻지 않고 바꾼다) */ auto: boolean }
  | { do: 'check'; text: number; body: string; subject: string; carriers: string[] }
  | { do: 'send'; at: number[]; to: string[] }
  | { do: 'write' } | { do: 'wait' } | { do: 'end' };

/** 글자와 숫자만(소문자) — 같은 글인지 볼 때 · 폰이 보고한 글은 공백과 기호가 달라질 수 있다 */
export const bare = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** 보낸 글을 찾는 열쇠(표의 tag 여섯 글자) — 글로 만든다(글에 번호표를 붙이지 않는다 = 시험한 글이 곧 나갈 글) · 같은 글인지는 bare 로 다시 본다 */
export const fixTagOf = (text: string): string => createHash('sha256').update(bare(text)).digest('hex').slice(0, 6);

// ─────────────── 글 ───────────────

export const adHeadOf = (body: string): string => (AD_HEAD_RE.exec(body)?.[0] ?? '');
export const isLegalLine = (l: string) => AD_REJECT_FOOTER_RE.test(l);
const linesOf = (t: FixText, f: 's' | 'b'): string[] => (f === 's' ? [t.subject] : t.body.split('\n'));
/** 고객이 넣은 글에 광고 표기가 있는가(켬 · 끔과 무관하게 광고로 시험한다) */
export const hasAdHead = (body: string): boolean => AD_HEAD_RE.test(body);

/** 글 속 말들 — 법정 표기(광고 머리말 · 수신거부 줄)는 뺀다 · 이름에 빈칸이 있는 칸(「%최근 구매일%」)은 한 덩어리 */
export function wordsOf(t: FixText, env: Pick<FixEnv, 'sample'>): Word[] {
  const out: Word[] = [];
  const add = (f: 's' | 'b', line: number, raw: string, skip: number) => {
    for (const m of glueVars(raw, env).slice(skip).matchAll(/\S+/g)) out.push({ f, line, from: skip + m.index!, to: skip + m.index! + m[0].length });
  };
  add('s', 0, t.subject, adHeadOf(t.subject).length);
  t.body.split('\n').forEach((l, i) => { if (!isLegalLine(l)) add('b', i, l, i === 0 ? adHeadOf(l).length : 0); });
  return out;
}
const wordText = (t: FixText, w: Word) => linesOf(t, w.f)[w.line].slice(w.from, w.to);

/**
 * 폰으로 나갈 글 — 발송과 같은 조립(messageUtils prepareSendMessage): 본문 = 쓴 칸 이름을 글자 그대로 바꾸고(replaceLiteralVar) 남은 칸은 지운다 · 제목 = 칸을 바꾸지 않는다 · 광고 표기.
 *   받는 사람이 없으면(카드) 칸마다 「고객」. ⛔ 어디가 칸인지 여기서 짐작하지 않는다(쓴 이름은 발송 창이 준다).
 */
export function assembleFix(t: FixText, env: FixEnv): FixText {
  const named = Object.entries(env.sample ?? {}).reduce((x, [name, value]) => replaceLiteralVar(x, name, value), t.body);
  const type = env.lms ? 'LMS' : 'SMS';
  return { body: buildAdMessage(replaceVarTokens(named, () => (env.sample ? '' : '고객')), type, env.ad, env.opt080), subject: env.lms ? buildAdSubject(t.subject, type, env.ad) : '' };
}
/** 부모 검사가 실제로 보낸 글과 같은 글인가(공백은 보지 않는다) — 화면이 채우지 못한 칸이 남은 글 = 서버가 회사 칸으로 채우거나 지워 보낸 글이라 저장된 글로는 알 수 없다(같다고 하지 않는다) */
export function sameAsSent(t: FixText, env: FixEnv, sent: string): boolean {
  const bare = (x: string) => x.replace(/\s+/g, '');
  return findVarTokens(sent).length === 0 && bare(assembleFix(t, env).body) === bare(sent);
}

/** 글 속 주소를 바꾼 글(그 밖의 글자는 그대로 · 한 줄 안에서는 뒤에서부터) */
function putLinks(t: FixText, links: Record<string, string>, env: Pick<FixEnv, 'sample'>): FixText {
  const body = t.body.split('\n'); let { subject } = t;
  for (const w of wordsOf(t, env).reverse()) {
    const raw = wordText(t, w); const url = urlOfWord(raw, env); const to = url && links[url];
    if (!to) continue;
    const put = (line: string) => { const at = w.from + raw.indexOf(url); return line.slice(0, at) + to + line.slice(at + url.length); };
    if (w.f === 's') subject = put(subject); else body[w.line] = put(body[w.line]);
  }
  return { body: body.join('\n'), subject };
}

// ─────────────── 조사 ───────────────

const JOSA_RE = /^(.{2,}?)(으로|에서|까지|부터|에게|을|를|이|가|은|는|의|에|로|과|와|도|만)$/;
const PAIRS: Record<string, [string, string]> = { 을: ['을', '를'], 를: ['을', '를'], 이: ['이', '가'], 가: ['이', '가'], 은: ['은', '는'], 는: ['은', '는'], 과: ['과', '와'], 와: ['과', '와'], 으로: ['으로', '로'], 로: ['으로', '로'] };
const core = (raw: string) => raw.replace(HEAD_EDGE_RE, '').replace(TAIL_EDGE_RE, '');

/** 원래 말의 조사를 새 말에 맞춰 붙인다(「혜택을」 + 「우대」 → 「우대를」) */
export function withJosa(raw: string, to: string): string {
  const josa = JOSA_RE.exec(core(raw))?.[2] ?? '';
  const last = to.charCodeAt(to.length - 1) - 0xac00;
  const pair = PAIRS[josa];
  if (!pair || last < 0 || last > 11171) return to + josa;
  const jong = last % 28;
  return to + (josa === '으로' || josa === '로' ? (jong === 0 || jong === 8 ? '로' : '으로') : pair[jong === 0 ? 1 : 0]);
}

// ─────────────── 답 넣기 ───────────────

export function startFixState(i: { owner: FixOwner; all: string[]; carriers: string[]; source: FixText; env: FixEnv; links?: 'yes' | 'ask' }): FixState {
  return {
    v: FIX_STATE_V, owner: i.owner, all: i.all, carriers: i.carriers, source: i.source, env: i.env, texts: [], rounds: [], checks: [], end: null,
    ...(i.links && shortLinksOf(i.source, i.env).length > 0 ? { linkFirst: i.links } : {}),
  };
}
/** 새로 쓸 바탕 = 단축 URL 을 바꿨으면 그 글 · 아니면 고객이 넣은 글 */
export const startText = (s: FixState): FixText => s.linked ?? s.source;
export const textOf = (s: FixState, i: number): FixText => (i === FIX_SOURCE ? s.source : s.texts[i]);

/** 주소의 답 — links = 원래 주소 → 짧은 주소 · null = 그대로 둔다 · 바꾼 단문이 90바이트를 넘으면 그대로 둔다(fits = 부르는 쪽이 본다) */
export function recordAsk(s: FixState, links: Record<string, string> | null, fits: (t: FixText) => boolean): FixState {
  const { linkFirst: _used, ...n } = s; const linked = links ? putLinks(s.source, links, s.env) : null;
  return linked && fits(linked) ? { ...n, linked } : n;
}
/** 새로 쓴 글 — null = AI 가 답하지 않았다(써 본 것으로 치지 않는다) · 모양을 지킨 글이 하나도 없으면 더 쓰지 않는다 */
export function recordTexts(s: FixState, texts: readonly FixText[] | null): FixState {
  if (!texts) return { ...s, aiDown: (s.aiDown ?? 0) + 1 };
  return { ...s, aiDown: 0, texts: [...s.texts, ...texts], ...(texts.some((t) => t.short === undefined) ? {} : { dry: true }) };
}
/** 묶음을 보냈다 */
export const roundSent = (s: FixState, step: { at: number[]; to: string[] }): FixState => ({ ...s, rounds: [...s.rounds, { at: step.at, to: step.to }] });
/** 확인이 끝났다 — 통신사마다의 답은 표에서 읽는다(FixMarks) */
export function recordCheck(s: FixState, step: { text: number; carriers: string[] }, r: { error?: 'no_reply' | 'failed'; reason?: string }): FixState {
  const { now: _done, ...rest } = s;
  return { ...rest, checks: [...s.checks, { text: step.text, to: step.carriers, ...r }] };
}

// ─────────────── 다음 할 일(§23) ───────────────

/** 보낸 시험 문자 수(글 × 통신사) */
const sentOf = (s: FixState) => s.checks.reduce((n, c) => n + c.to.length, 0) + s.rounds.reduce((n, r) => n + r.at.length * r.to.length, 0);

/**
 * 지금 상태와 답에서 다음 할 일 하나 · write = 그동안 AI 가 글을 쓰고 있어야 한다(원문 확인 · 보낸 글의 답을 기다리는 동안 미리 쓴다).
 *   차례 = 주소 바꾸기 → 원문 확인(막은 통신사 가리기) → 새 글을 막힌 통신사에 한 통씩(도착할 확률이 높은 글부터 · 셋까지) → 도착하면 나머지 통신사 확인 → 끝. 써 둔 글이 모자라면 막힌 글을 보고 다시 쓴다.
 *   ★1231 원문의 모양을 지킨 글이 먼저 · 마지막 한 번 = 짧게 줄인 글(§26 · 톤28 = 모양을 지킨 글 열셋이 막히고 줄인 글이 도착).
 */
export function nextFixStep(s: FixState, got: FixMarks = {}): { state: FixState; step: FixStep; write: boolean } {
  const go = (step: FixStep, write = step.do === 'write') => ({ state: s, step, write });
  const end = (kind: FixEndKind, x: Omit<NonNullable<FixState['end']>, 'kind' | 'carriers'> & { carriers?: string[] } = {}) => ({ state: { ...s, end: { carriers: s.carriers, ...x, kind } }, step: { do: 'end' as const }, write: false });
  const mark = (i: number, c: string): FixMark | undefined => got[`${i}|${c}`] ?? (i === FIX_SOURCE ? undefined : 'lost');
  if (s.end) return go({ do: 'end' });
  const aiGone = (s.aiDown ?? 0) >= FIX_AI_DOWN_MAX;
  // 원문 확인을 기다리는 동안 새 글을 쓴다
  const check = (text: number, to: string[]) => go({ do: 'check', text, ...assembleFix(textOf(s, text), s.env), carriers: to }, text === FIX_SOURCE && !s.linkFirst && s.texts.length === 0 && !s.dry && !aiGone);
  if (s.now) return check(s.now.text, s.now.to);
  if (s.linkFirst && (s.linkFirst === 'yes' || s.carriers.length > 0)) return go({ do: 'ask', urls: shortLinksOf(s.source, s.env), auto: s.linkFirst === 'yes' });
  if (s.carriers.length === 0) {
    const tries = s.checks.filter((c) => c.text === FIX_SOURCE); const last = tries[tries.length - 1];
    const to = s.all.filter((c) => !['pass', 'blocked', 'doubt'].includes(mark(FIX_SOURCE, c) ?? ''));   // 답한 통신사에는 다시 묻지 않는다
    if (to.length === 0) {   // 세 통신사가 모두 답했다(늦은 보고로 채워졌어도) → 막은 통신사를 정한다
      const carriers = s.all.filter((c) => mark(FIX_SOURCE, c) !== 'pass');
      return carriers.length > 0 ? nextFixStep({ ...s, carriers }, got) : end('as_is', { carriers: [] });
    }
    if (last && (last.error === 'failed' || tries.length > 1)) return end(last.error ?? 'no_reply', { carriers: to, ...(last.reason ? { reason: last.reason } : {}) });
    return check(FIX_SOURCE, to);
  }
  const sent = s.rounds.flatMap((r) => r.at);
  const stopped = (i: number, c: string) => mark(i, c) === 'blocked' || mark(i, c) === 'doubt';
  // 막힌 통신사에 모두 도착했고 아직 막은 통신사가 없는 글
  const alive = sent.filter((i) => s.carriers.every((c) => mark(i, c) === 'pass') && !s.all.some((c) => stopped(i, c)));
  const found = alive.find((i) => s.all.every((c) => mark(i, c) === 'pass'));
  if (found !== undefined) return end('found', { text: found });
  const errorsOf = (i: number) => s.checks.filter((c) => c.text === i && c.error);
  const used = sentOf(s);
  for (const i of alive) {
    const to = s.all.filter((c) => mark(i, c) !== 'pass');
    if (errorsOf(i).length < 2 && used + to.length <= FIX_MAX_SENT) return check(i, to);
  }
  // 더 보낼 수 있는가 — 나머지 통신사 확인의 몫을 남긴다
  const room = sent.length < FIX_MAX_TEXTS && used + s.all.length <= FIX_MAX_SENT; const canWrite = !s.dry && !aiGone;
  const left = s.texts.map((_t, i) => i).filter((i) => !sent.includes(i));   // 쓴 차례 = 도착할 확률이 높은 차례(fix-whole)
  const kept = left.find((i) => s.texts[i].short === undefined); const brief = left.find((i) => s.texts[i].short !== undefined);
  const last = sent.length > 0 && (sent.length + 1 === FIX_MAX_TEXTS || used + s.carriers.length + s.all.length > FIX_MAX_SENT);   // 이번에 보내면 더 보낼 수 없다
  const next = last ? brief ?? kept : kept ?? (canWrite ? undefined : brief);
  if (sent.some((i) => s.carriers.some((c) => mark(i, c) === 'wait'))) return go({ do: 'wait' }, room && next === undefined && canWrite);
  if (room && next !== undefined) return go({ do: 'send', at: [next], to: s.carriers });
  if (room && canWrite) return go({ do: 'write' });
  if (sent.some((i) => s.carriers.some((c) => mark(i, c) === 'slow'))) return go({ do: 'wait' });   // 더 보낼 글이 없다 → 늦은 도착까지 본다
  // 끝 — 도착했다고 말할 글이 없다. 아직 뒤집힐 수 있는 답(확인 중 = 막힘인지 단말 고장 · 늦은 도착인지 모른다)이 있으면 확인 문자의 답까지 본다: 원문 · 막은 통신사가 따로 없는 새 글
  const source = (m: FixMark) => s.carriers.filter((c) => mark(FIX_SOURCE, c) === m);
  const open = (i: number) => s.all.some((c) => mark(i, c) === 'doubt') && !s.all.some((c) => mark(i, c) === 'blocked');
  if (source('doubt').length > 0 || sent.some(open)) return go({ do: 'wait' });
  if (source('lost').length > 0) return end('no_reply', { carriers: source('lost') });
  if (source('pass').length === s.carriers.length) return end('as_is', { carriers: [] });
  if (sent.length === 0) return end('stopped', { reason: aiGone ? '글을 새로 쓰는 AI가 답하지 않아 멈췄어요. 잠시 뒤 다시 해 주세요.' : s.texts.length > 0 ? '검사 응답이 늦어 여기서 멈췄어요. 잠시 뒤 다시 해 주세요.' : '혜택과 날짜를 그대로 지키면서 새로 쓴 글을 만들지 못했어요. 문안을 조금 고쳐 다시 해 주세요.' });
  // 나머지 통신사에 물었는데 막은 곳 없이 답이 비는 글 = 못 찾은 것이 아니라 답이 없는 것이다
  const unheard = alive.filter((i) => s.checks.some((c) => c.text === i));
  if (unheard.length > 0) {
    const errors = unheard.flatMap(errorsOf); const reason = errors.find((x) => x.reason)?.reason;
    return end(errors.some((x) => x.error === 'failed') ? 'failed' : 'no_reply', { carriers: s.all.filter((c) => unheard.some((i) => mark(i, c) !== 'pass')), ...(reason ? { reason } : {}) });
  }
  const silent = s.carriers.filter((c) => sent.every((i) => mark(i, c) === 'lost'));
  if (silent.length > 0) return end('no_reply', { carriers: silent });
  const hit = s.all.filter((c) => sent.some((i) => stopped(i, c)));
  if (hit.length === 0) return end('no_reply', { carriers: s.carriers.filter((c) => sent.some((i) => mark(i, c) === 'lost')) });   // 막은 통신사를 보지 못했으면 막혔다고 하지 않는다
  return end('not_found', { tried: sent.length, carriers: hit });
}

/** 화면의 단계 — 원문 확인 · 새로 쓰기 · 막힌 통신사에 보내기 · 나머지 통신사 확인 */
export function fixPhase(s: FixState, got: FixMarks): 'source' | 'write' | 'try' | 'rest' {
  const { step } = nextFixStep(s, got);
  if (step.do === 'write' || (step.do === 'ask' && s.carriers.length > 0)) return 'write';   // 주소의 답을 받은 뒤에 쓴다
  if (step.do === 'check') return step.text === FIX_SOURCE ? 'source' : 'rest';
  return s.carriers.length === 0 ? 'source' : 'try';
}

// ─────────────── 판정 ───────────────

/** sentAtMs = 발송 관문을 지난 때(아직 · 못 지났으면 그 행을 적은 때) */
export interface FixProbeRow { id: string; phone: string; sentAtMs: number; okAtMs: number | null; failed: boolean; phoneAtMs: number | null }
/** 보낸 글 한 통의 판정 — null = 아직 · 막힘 = 통신사가 받았는데 폰 보고가 없다(그 폰이 다른 글을 받는 중이면 그 글부터 센다) */
export function judgeProbe(r: FixProbeRow, all: ReadonlyArray<FixProbeRow>, nowMs: number): 'pass' | 'blocked' | 'failed' | 'unknown' | null {
  if (r.phoneAtMs !== null) return 'pass';
  if (r.failed) return 'failed';
  if (r.okAtMs === null) return nowMs - r.sentAtMs >= FIX_ROUND_WAIT_MS ? 'unknown' : null;
  const heard = Math.max(r.okAtMs, ...all.filter((x) => x.phone === r.phone && x.phoneAtMs !== null).map((x) => x.phoneAtMs!));
  return nowMs - heard >= FIX_GRACE_MS && nowMs - r.sentAtMs >= FIX_BLOCK_MIN_MS ? 'blocked' : null;
}

/** 확인(일반 검사) 한 줄의 답 */
export const markOfResult = (result: string | null): FixMark => (result === 'pass' ? 'pass' : result === 'blocked' ? 'blocked' : result === 'unconfirmed' ? 'doubt' : result === null ? 'wait' : 'lost');
/**
 * 확인(일반 검사)의 답 — 아직이면 null · 통신사가 받았는데 폰 보고가 없는 줄(확인 중)은 막힘으로 보고 바로 나아간다(막힘 · 단말 고장을 가르는 확인 문자는 2분쯤 뒤에 답한다 → 끝을 내기 전에 다시 본다).
 *   빠지거나 못 가린 통신사가 하나라도 있으면 장애.
 */
export function judgeFixCheck(status: string, rows: ReadonlyArray<{ carrier: string; result: string | null }>, all: ReadonlyArray<string>): { error?: 'no_reply' } | null {
  if (status !== 'completed') return null;
  const of = (c: string) => rows.filter((r) => r.carrier === c).map((r) => markOfResult(r.result));
  return all.every((c) => of(c).some((m) => m === 'pass' || m === 'blocked' || m === 'doubt')) ? {} : { error: 'no_reply' };
}

// ─────────────── 끝 문장 ───────────────

const names = (cs: ReadonlyArray<string>) => [...new Set(cs)].map(getCarrierLabel).join(', ');
/** 끝 문장 — 화면 = 해요체 · formal = 문자 · 메일(합니다체) */
export function fixEndText(end: NonNullable<FixState['end']>, formal = false): string {
  const say = (yo: string, da: string) => (formal ? da : yo);
  const where = names(end.carriers) || '통신사';
  if (end.kind === 'as_is') return say('지금 다시 보내니 세 통신사에 모두 도착했어요. 고치지 않고 보내셔도 돼요.', '다시 보내니 세 통신사에 모두 도착했습니다.');
  if (end.kind === 'found') return say('도착하는 글을 찾았어요.', '도착하는 글을 찾았습니다.');
  if (end.kind === 'unpaid' && end.short) return say('도착하는 글을 찾았어요. 넣은 글보다 짧게 줄인 글이에요.', '도착하는 글을 찾았고, 넣은 글보다 짧게 줄인 글입니다.');
  if (end.kind === 'unpaid') return say('도착하는 글을 찾았어요. 찾는 사이 크레딧이 모자라 보관해 두었어요.', '도착하는 글을 찾았고, 크레딧이 모자라 보관해 두었습니다.');
  if (end.kind === 'no_reply') return say(`이 번호로 보낸 확인 문자가 ${where}에 도착했는지 알 수 없어 멈췄어요. 발신번호가 막혔거나 검사 응답이 늦는 경우예요.`, `확인 문자가 ${where}에 도착했는지 알 수 없어 확인하지 못했습니다.`);
  if (end.kind === 'failed') return `${say('통신사가 확인 문자를 받아 주지 않아 멈췄어요.', '통신사가 확인 문자를 받아 주지 않았습니다.')}${end.reason ? ` ${end.reason}` : ''}`;
  if (end.kind === 'refused') return say('이 글은 고쳐 드릴 수 없어요.', '이 글은 고쳐 드릴 수 없습니다.');
  if (end.kind === 'stopped') return end.reason || say('멈췄어요.', '확인을 멈췄습니다.');
  const n = end.tried ? ` ${end.tried}개를` : '을';   // 옛 기록에는 수가 없다
  return say(`도착하는 글을 찾지 못했어요. 다르게 쓴 글${n} 보내 봤지만 ${where}에서 막혔어요.`, `다르게 쓴 글${n} 보냈지만 ${where}에서 막혔습니다.`);   // 까닭은 통신사가 알려 주지 않는다 → 짐작을 적지 않는다
}
