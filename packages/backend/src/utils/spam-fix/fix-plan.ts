/**
 * fix-plan.ts — 스팸 문안 고치기의 순수 판단 CT (★2026-12-22 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §4 · §6-3)
 *
 * 막힌 글을 나눠 시험폰으로 보내 어느 말이 막는지 찾고, 그 말만 바꾼 글이 통신 3사에 모두 도착하는지 확인하는 순서를 정한다.
 *   nextFixStep = 다음 할 일(§4-3 상태표) · recordRound / recordWords / recordAsk / recordRecall / recordCheck = 답을 상태에 넣는다 ·
 *   judgeFixRound = 한 묶음의 판정(§4-1) · fixTagOf = 폰 보고가 시험 글의 것인가(§6-3 번호표) · factsOf = 기억할 사실(§5-1) · fixEndText = 끝 문장(§2-3).
 * DB · 문자 · AI 0. 그 일은 fix-run.ts(표 · 보내기 · 기억) · fix-words.ts(바꿀 말)가 한다.
 *
 * 찾는 길 둘(★2026-12-26 · 설계서 §14):
 *   묶음 = 번호표 한 줄을 붙인 글 여덟을 한꺼번에(빠르다 · 보고의 주인을 번호표로 안다).
 *   한 통씩(bare) = 실제로 나갈 글자 · 유형 그대로 3사 일반 검사로(번호표 0). 번호표 붙인 글과 실제 글의 답이 다르거나(번호표 없는 글이 막힘), 번호표 때문에 SMS 가 LMS 로 바뀌면 이 길.
 * ⛔ 「막는 부분」은 같은 조건의 막힌 글에서 그 부분을 뺐더니(또는 그 부분만 남겼더니) 답이 바뀐 것만이다. 조건(글자 · 유형)이 다른 답을 섞어 결론을 내지 않는다.
 * ⛔ 확인하지 않은 것을 「막힘」으로 적지 않는다(답 없음은 답 없음 · 뿌리 R36). 확인한 답은 다음 판단에 쓴다.
 */
import { buildAdMessage, buildAdSubject, AD_REJECT_FOOTER_RE } from '../messageUtils';
import { eucKrByteLength, smsRowOverLimit, SMS_MAX_BYTES } from '../message-byte';
import { getCarrierLabel } from '../sms-result-map';
import { findVarTokens, hasLiteralVar, replaceLiteralVar, replaceVarTokens } from '../var-tokens';
import { validateCustomShortLinkUrl } from '../dm/dm-custom-short-link-core';
import { lineUrls, trimLinkTail } from '../link-segments';

/** 한 묶음의 시험 글 수(확인 글 빼고) · 한 일감의 묶음 수(다시 보내기 포함) · 함께 좁히는 조각 수 — 폰 시험(설계서 §9) 뒤 고친다 */
export const FIX_SLOTS = 8;
export const FIX_MAX_ROUNDS = 8;
const FIX_HUNTS_PER_ROUND = 4;
/** 막힘 확정까지 기다림(통신사 전달 성공 · 그 폰의 마지막 도착 중 늦은 때부터) · 답 없음으로 닫는 때(묶음을 연 때부터) — 폰은 장문을 한 통씩 받는다(1222 폰 시험 = 통신사 성공 10초 · 도착 81초) */
export const FIX_GRACE_MS = 30_000;
export const FIX_ROUND_WAIT_MS = 120_000;
/** 바꿀 말을 찾는 횟수(막는 부분마다) · AI 가 이어서 답하지 않으면 멈추는 수(이것은 찾아 본 횟수로 세지 않는다) */
const FIX_WORD_TRIES = 2;
const FIX_AI_DOWN_MAX = 3;
/** 번호표 없는 3사 확인의 수(한 통씩 좁히기 + 마지막 확인 · 1224 실측 한 번 47초) · 한 통씩일 때 막는 부분 하나에 보내 보는 후보 수(두 물음을 합쳐 · ★1226 실측 = 첫 물음에서 쓸 말이 일곱 ~ 아홉 나온다 → 버리지 않고 먼저 쓴다) */
export const FIX_MAX_CHECKS = 30;
const FIX_BARE_CANDS = 6;
/** 넓게 고치기(§16) — 한 통씩 좁히다 이만큼(+ 새 통신사가 막아 다시 본 수) 써도 안 풀리면 넘어간다 · 고쳐 쓴 글 수 · 바꾼 줄을 되돌려 보는 수(뼈대 1 + 판 4 + 그 판의 세 통신사 확인 1 + 되돌리기 6 + 끝 글 확인 1 = 13 → 16 + 13 이 상한 안) */
const FIX_WIDE_AT = 16;
export const FIX_WIDE_VERSIONS = 4;
const FIX_BACK_CHECKS = 6;

const FRAME_LINE = '안내드립니다.';
const FRAME_SUBJECT = '안내';
const AD_HEAD_RE = /^\s*[(（]\s*광고\s*[)）]\s*/;
const EDGE = '\\s■□●○◆◇▶▷►▲△▼▽★☆♥♡>＞<※*·•\\-–[\\](){}「」『』【】,.!?:;"\'`~…';
const HEAD_EDGE_RE = new RegExp(`^[${EDGE}]+`);
const TAIL_EDGE_RE = new RegExp(`[${EDGE}]+$`);
/**
 * 글 속 주소(엔진의 주소 판정은 이것뿐 · fix-words 의 가림도 이것) — 넓게 본다(잘못 봐도 그 글자를 그대로 둘 뿐이다).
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
const HARD_RE = /\d|%/;

/** 시작한 자리 — card = AI 오퍼레이터의 카드(요금제) · check = 무료 체험 검사 창(막힌 체험 검사마다 한 번). 표에는 옛 agency(대행 · 1226 뺌)가 남아 있다 */
export type FixOwner = 'card' | 'check';
export type FixEndKind = 'as_is' | 'found' | 'not_found' | 'no_reply' | 'failed' | 'refused' | 'stopped';
export type FixAnswer = 'pass' | 'blocked';
export type FixProbeKind = 'whole' | 'memory' | 'frame' | 'part' | 'drop' | 'swap';

/** 글 한 벌(고객이 넣은 꼴 그대로) + 시험 글을 만드는 데 드는 값 */
export interface FixText { body: string; subject: string }
/** sample = 발송 창이 그 글에 실제로 쓴 칸 이름(「%이름%」 글자 그대로) → 넣은 값 · null = 받는 사람이 없다(카드에 붙여 넣은 글) */
export interface FixEnv { ad: boolean; lms: boolean; opt080: string; sample: Record<string, string> | null }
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
  /** 보내기 전에 떨어진 후보(까닭) — 다음 물음에 싣는다(★1226 실측 = 까닭 없이 똑같이 다시 물어 두 번 다 길이로 떨어졌다) */
  missed?: string[];
}
/**
 * 넓게 고치기 — 말 하나로 풀리지 않는 글(광고 말이 많음 · 글 전체 모양 · 막는 말이 여럿)은 줄마다 고쳐 쓴 글로 본다.
 *   from = 시작한 글(통한 말 · 바꾼 주소까지) · was = 뜻을 견줄 글(바꾼 주소까지만) · versions = 줄 차례(rowsOf)대로 새 글자(null = 원래 줄) · cur = 지금 판(되돌리는 동안은 막힌 통신사의 답만 본 글) · sure = 되돌리기 전의 판(세 통신사에 다 도착) · back = 원래대로 되돌려 볼 줄 묶음 · at = 도착했을 때의 확인 수 · spent = 보내 봤지만 막힌 판(다시 쓸 때 알려 준다) · retold = 한 번 더 썼다
 */
interface Wide { from: FixText; was: FixText; stuck: string[]; versions: Array<Array<string | null>> | null; cur: Array<string | null> | null; sure?: Array<string | null>; back: number[][]; at: number; spent?: Array<Array<string | null>>; retold?: true }
interface PlanProbe { kind: FixProbeKind; carriers: string[]; tag: string; lms: boolean; body: string; subject: string }
/** 시험 글을 만든 까닭 — 글자가 같아 합쳐진 시험 글도 까닭마다 한 줄 */
interface Ref { probe: number; kind: FixProbeKind; carriers: string[]; g?: number; k?: number; cause?: number; cand?: number; word?: number }
interface RoundPlan { probes: PlanProbe[]; refs: Ref[]; groups: Group[]; got: Record<string, FixAnswer>; tries: number; failed: boolean }

export interface FixState {
  v: 1; owner: FixOwner; all: string[]; carriers: string[];
  source: FixText; text: FixText; env: FixEnv;
  /** 남의 단축 URL 부터 바꾼다 — yes = 시작할 때 골랐다 · ask = 먼저 묻는다 · 원문이 막힌 것을 본 뒤 한 번 쓰고 지운다 · linked = 바꾼 글(있으면 여기서부터 찾는다) */
  linkFirst?: 'yes' | 'ask'; linked?: FixText;
  /** wide = 말 하나로는 풀리지 않는다 → 글 전체를 넓게 고쳐 본다 · drop = 그것도 안 된다 → 막는 부분을 뺀 글이 도착하는지 본다 */
  stage: 'recall' | 'first' | 'narrow' | 'ask' | 'words' | 'swap' | 'wide' | 'drop' | 'final';
  /** 한 일감에 한 번(있으면 이미 해 봤다) */
  wide?: Wide;
  /** 한 줄에 여러 곳을 바꾼 글의 뜻을 확인했다 */
  joined?: boolean;
  /** 이 번호의 기억 — 혼자 막힌 적 있는 말 · 통한 바꿈 */
  known: { blocked: string[]; swaps: Array<{ expr: string; to: string }> };
  memory: FixText | null; usedMemory: boolean;
  /** 원문을 막은 통신사를 가려냈다(carriers = 그 통신사) — 제목이 있는 글만 쓴다 */
  sorted?: boolean;
  frameBlocked: string[]; hunts: Hunt[]; causes: FixCause[];
  round: RoundPlan | null; rounds: number;
  /** 번호표 없는 3사 확인 — 답이 온 수 · 장애로 끝난 수(둘의 합 + 1 = 다음 확인의 번호 · fix-run stepCheck) · 바로 앞이 장애였나 */
  finals: number; checkErrors: number; retried?: boolean;
  /** 번호표 = 일감 글자 넷 + 두 자리(시험 글마다 하나) */
  seed: string; tags: number;
  /**
   * 번호표 없이 나가 막힌 글(부모 검사 · 앞선 3사 확인) — 「통신사|공백 뺀 본문」 → 그 글(sentKey).
   *   폰 보고는 본문으로 맞춘다(제목 · 공백은 보지 않는다 · spam-test-queue normalizeContent) → 본문이 같은 다른 글을 그 통신사에 보내면 늦은 보고가 어느 글의 것인지 가를 수 없다.
   */
  plain: Record<string, string>;
  /** 한 통씩 좁히는 길 · 지금 답을 기다리는 글 · 그 글을 묻는 통신사(없으면 세 통신사 모두) */
  bare?: boolean; probe?: FixText | null; to?: string[];
  /** 답을 받은 글(「제목⏎본문」 = 실제로 나간 글자) → 막은 통신사 · asked = 그 가운데 몇 통신사에만 물은 글 → 물은 통신사(없으면 세 통신사 모두) */
  seen?: Record<string, string[]>; asked?: Record<string, string[]>;
  /** AI 가 이어서 답하지 않은 수 */
  aiDown?: number;
  /** 찾는 동안 묻지 않던 통신사가 새로 막아 첫 선택부터 다시 본 수(두 번까지) — 그만큼 넓게 고치기로 늦게 넘어간다 */
  again?: number;
  /** without = 못 찾았지만 막는 부분을 빼면 세 통신사에 도착한 글(실제로 보내 본 그 글) · sender = 문구를 한 줄로 줄여도 막혔다(문구보다 번호 쪽) · more = 막는 부분을 뺀 글도 막혔다(다른 곳도 막는다) */
  end: { kind: FixEndKind; carriers: string[]; exprs: string[]; reason?: string; without?: FixText; sender?: true; more?: true } | null;
}

export interface FixSend { probe: number; kind: FixProbeKind; tag: string; lms: boolean; body: string; subject: string; carriers: string[] }
/** room = 그 자리에 쓸 수 있는 바이트(SMS 만 · 막는 부분이 여럿이면 남은 길이를 나눈 몫) */
export interface FixWordAsk { cause: number; field: 's' | 'b'; row: number; line: string; from: number; to: number; target: string; tried: string[]; missed: string[]; per: number; room?: number }
/** 바꿀 말의 답 — 막는 부분 번호 → 보낼 후보 · 떨어진 후보(까닭) · null = AI 가 답하지 않았다 */
export type FixFound = Record<number, { cands: string[]; missed: string[] }> | null;
export type FixStep =
  | { do: 'recall'; from: FixText; text: FixText }
  | { do: 'send'; probes: FixSend[]; control: { tag: string; body: string } }
  /** wide = 줄마다 하나(넓게 고치기) · from = 그 줄들이 든 글 · was = 뜻을 견줄 글(고친 말이 없는 글) */
  | { do: 'words'; asks: FixWordAsk[]; wide?: { from: FixText; was: FixText; spent?: Array<Array<string | null>> } }
  /** auto = 시작할 때 바꾸기로 골랐다(묻지 않고 바꾼다) */
  | { do: 'ask'; urls: string[]; auto?: boolean }
  /** 확인 = 실제로 나갈 글 그대로 일반 검사 한 번 · carriers = 물을 통신사(찾는 동안 = 막힌 통신사만 · 원문과 마지막 = 세 통신사) */
  | { do: 'check'; body: string; subject: string; carriers: string[] }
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

/** 조각이 될 말들 — 법정 표기(광고 머리말 · 수신거부 줄)는 뺀다 · 이름에 빈칸이 있는 칸(「%최근 구매일%」)은 한 덩어리(반쪽만 남은 글을 만들지 않는다) */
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

/**
 * 폰으로 나갈 글 — 발송과 같은 조립(messageUtils prepareSendMessage): 본문 = 쓴 칸 이름을 글자 그대로 바꾸고(replaceLiteralVar) 남은 칸은 지운다 · 제목 = 칸을 바꾸지 않는다 · 광고 표기.
 *   받는 사람이 없으면(카드) 칸마다 「고객」. ⛔ 어디가 칸인지 여기서 짐작하지 않는다(쓴 이름은 발송 창이 준다). tag = 시험 글의 번호표 한 줄((광고) 바로 뒤 첫 줄)
 */
export function assembleFix(t: FixText, env: FixEnv, tag = ''): FixText {
  const named = Object.entries(env.sample ?? {}).reduce((x, [name, value]) => replaceLiteralVar(x, name, value), t.body);
  const type = env.lms ? 'LMS' : 'SMS';
  const body = replaceVarTokens(named, () => (env.sample ? '' : '고객')); const head = adHeadOf(body);
  return { body: buildAdMessage(tag ? `${head}[검사 ${tag}]\n${body.slice(head.length)}` : body, type, env.ad, env.opt080), subject: env.lms ? buildAdSubject(t.subject, type, env.ad) : '' };
}
/** 부모 검사가 실제로 보낸 글과 같은 글인가(공백은 보지 않는다) — 화면이 채우지 못한 칸이 남은 글 = 서버가 회사 칸으로 채우거나 지워 보낸 글이라 저장된 글로는 알 수 없다(같다고 하지 않는다) */
export function sameAsSent(t: FixText, env: FixEnv, sent: string): boolean {
  const bare = (x: string) => x.replace(/\s+/g, '');
  return findVarTokens(sent).length === 0 && bare(assembleFix(t, env).body) === bare(sent);
}

/** 막는 부분 자리에 후보를 넣은 글(뜻 검사용) */
export function putWord(t: FixText, a: Pick<FixWordAsk, 'field' | 'row' | 'line' | 'from' | 'to'>, to: string): FixText {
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
  const u = urlIn(raw);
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

export function startFixState(i: { owner: FixOwner; all: string[]; carriers: string[]; source: FixText; env: FixEnv; known: FixState['known']; seed: string; links?: 'yes' | 'ask' }): FixState {
  const s0: FixState = {
    v: 1, owner: i.owner, all: i.all, carriers: i.carriers, source: i.source, text: i.source, env: i.env, stage: 'first',
    known: i.known, memory: null, usedMemory: false, frameBlocked: [], hunts: [], causes: [], round: null, rounds: 0, finals: 0, checkErrors: 0, seed: i.seed, tags: 0,
    plain: {}, end: null, ...(i.links && shortLinksOf(i.source, i.env).length > 0 ? { linkFirst: i.links } : {}),
  };
  const s = i.owner === 'card' ? s0 : noteBlocked(s0, i.source, i.carriers);   // 검사 창 = 부모 검사가 이미 이 글로 막혔다
  return recallText(s) ? { ...s, stage: 'recall' } : s;
}
/** 찾기를 시작하는 글 = 단축 URL 을 바꿨으면 그 글 · 아니면 고객이 넣은 글 */
const startText = (s: FixState): FixText => s.linked ?? s.source;
/** 지난번에 통한 바꿈을 이 글에 넣은 글 · 넣을 것이 없으면 null */
function recallText(s: FixState): FixText | null {
  const base = startText(s);
  const map = new Map(s.known.swaps.map((x) => [x.expr, x.to]));
  const words = wordsOf(base, s.env);
  const edits = words.flatMap((w, i) => { const raw = wordText(base, w); const to = map.get(fixExpr(raw)); return to ? [{ piece: [i], to: withJosa(raw, to) }] : []; });
  const text = applyEdits(base, words, edits);
  return sameText(text, base) || unsure(s, text) ? null : text;
}
/** 실제로 나가는 글자(표기 · 자리 값까지) · 그 본문의 자리 */
const sentKey = (s: FixState, t: FixText) => { const a = assembleFix(t, s.env); return `${a.subject}\n${a.body}`; };
const bodyKey = (s: FixState, t: FixText, c: string) => `${c}|${assembleFix(t, s.env).body.replace(/\s+/g, '')}`;
const noteBlocked = (s: FixState, t: FixText, cs: readonly string[]): FixState => ({ ...s, plain: { ...Object.fromEntries(cs.map((c) => [bodyKey(s, t, c), sentKey(s, t)])), ...s.plain } });
/** 본문이 같은 다른 글(제목 · 공백만 다름)이 이 통신사에서 이미 막혔다 — 도착해도 어느 글의 보고인지 가를 수 없어 묻지 않는다 */
const unsureOn = (s: FixState, t: FixText, c: string) => { const was = s.plain[bodyKey(s, t, c)]; return was !== undefined && was !== sentKey(s, t); };
const unsure = (s: FixState, t: FixText) => s.all.some((c) => unsureOn(s, t, c));
/**
 * 그 글의 답 — 막은 통신사(하나라도 막았으면 더 물을 것이 없다) · 빈 목록 = 다 도착 · undefined = 아직 모른다.
 *   cs 를 주면 = 그 통신사들의 답(나눠 물은 것도 답이다) · 안 주면 = 세 통신사 확인(한 번에 물은 것만). 몇 통신사씩 나눠 물은 도착을 세 통신사 확인으로 읽지 않는 자리 = 여기 하나
 */
const seenKey = (s: FixState, k: string, cs?: readonly string[]): string[] | undefined => {
  const got = s.seen?.[k]?.filter((c) => !cs || cs.includes(c)); const to = s.asked?.[k];
  return got && (got.length > 0 || !to || (!!cs && cs.every((c) => to.includes(c)))) ? got : undefined;
};
/**
 * 세 통신사 확인에서 찾는 동안 묻지 않던 통신사가 새로 막았다(없으면 null) — 고른 말이나 되돌린 줄 가운데 하나가 막은 것이다.
 *   → 그 통신사까지 놓고 다시 본다. 통신사는 늘기만 하므로 되풀이는 두 번까지 · 세 통신사 확인을 받는 자리(마지막 · 뺀 글 · 되돌린 끝 글)가 모두 이것을 쓴다.
 */
const withFresh = (s: FixState, got: readonly string[]): string[] | null => { const f = got.filter((c) => !s.carriers.includes(c)); return f.length > 0 ? [...s.carriers, ...f] : null; };
/** 바꿔 보기를 첫 선택부터 — 떨어진 후보도 되살린다(앞에서 고른 말과 함께 보낸 글의 답이었다 · 보낸 글의 답은 seen 에 남아 아는 글은 다시 보내지 않는다) */
const swapAgain = (s: FixState, carriers: string[]): FixState => ({ ...s, stage: 'swap', joined: false, again: (s.again ?? 0) + 1, carriers, causes: s.causes.map((c) => ({ ...c, to: null, cands: [...c.tried, ...c.cands], tried: [] })) });
const seenOn = (s: FixState, t: FixText, cs?: readonly string[]) => seenKey(s, sentKey(s, t), cs);

/** 이 묶음의 답에서 기억할 사실(§5-1) — 혼자 = 뼈대가 통과한 통신사에서 말 하나만 든 조각 글 · 바꿈 = 말 하나를 바꾼 줄. 여러 말 조각 · 빼기 = 쌓지 않는다 */
export function factsOf(s: FixState): Array<{ kind: 'alone' | 'swap'; carrier: string; expr: string; to: string; verdict: FixAnswer; probe: number }> {
  const r = s.round;
  if (!r) return [];
  const words = wordsOf(s.text, s.env);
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
  ...s, round: null, probe: null, end: { kind, carriers, exprs: [...new Set(s.causes.filter((c) => c.to === null).map((c) => rangeOf(s.text, wordsOf(s.text, s.env), c).target))], ...(reason ? { reason } : {}) },
});
/** 못 찾음 문장의 통신사 — 아직 풀지 못한 통신사 */
const stuckOf = (s: FixState): string[] => [...new Set([...s.hunts.map((h) => h.c), ...s.causes.filter((c) => c.to === null).flatMap((c) => Object.keys(c.by))])];
/** 바꿀 말이 끝내 없는 막는 부분을 뺀 글(고친 부분은 고른 말로) — 나갈 글에서 주소가 줄어드는 글 · 본문이나 제목이 통째로 사라지는 글 · 물어도 가를 수 없는 글은 없음(null) */
function withoutCauses(s: FixState): FixText | null {
  const words = wordsOf(s.text, s.env); const open = s.causes.filter((c) => c.to === null);
  if (open.length === 0 || crowdedOf(s).length > 0) return null;   // 한 줄에 둘 넘게 바꾼 줄은 합친 뜻을 본 적이 없다
  const keep = words.map((_w, i) => i).filter((i) => !open.some((c) => c.piece.includes(i)));
  if ((['s', 'b'] as const).some((f) => words.some((w) => w.f === f) && !keep.some((i) => words[i].f === f))) return null;
  const t = layout(s.text, words, { base: 'whole', keep }, chosenEdits(s));
  // 주소는 실제로 나갈 글에서 센다 — 칸의 값이 주소일 수 있다
  const urls = (x: FixText) => { const a = assembleFix(x, s.env); return `${a.subject}\n${a.body}`.match(FIX_URLS_RE)?.length ?? 0; };
  return unsure(s, t) || urls(t) < urls(chosenText(s)) ? null : t;
}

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
/** 지난번 바꿈을 넣은 글 · 한 줄에 여러 곳을 바꾼 글이 뜻을 지키는가(fix-words 의 답) — 합친 줄이 뜻을 잃었으면 그 줄을 통째로 새로 쓴다 */
export function recordRecall(s: FixState, ok: boolean): FixState {
  if (s.stage === 'final') { const lost = crowdedOf(s); return ok ? { ...s, joined: true } : giveUp({ ...s, causes: s.causes.map((c) => (lost.includes(c) ? { ...c, to: null } : c)) }); }
  return { ...s, stage: 'first', memory: ok ? recallText(s) : null };
}
/** 넓게 고친 판들(약한 것부터 · 줄마다 글자 · null = 원래 줄). AI 가 답하지 않은 것(null)은 찾아 본 것으로 세지 않는다 */
export function recordWide(s: FixState, versions: Array<Array<string | null>> | null): FixState {
  if (!versions) return { ...s, aiDown: (s.aiDown ?? 0) + 1 };
  return { ...s, aiDown: 0, wide: { ...s.wide!, versions: versions.filter((v, k) => v.some(Boolean) && versions.findIndex((x) => x.join('\n') === v.join('\n')) === k) } };
}
/** 바꿀 말 — 뜻 검사를 지난 후보 · 떨어진 후보. AI 가 답하지 않은 것(null)은 찾아 본 것으로 세지 않는다 */
export function recordWords(s: FixState, found: FixFound): FixState {
  if (!found) return { ...s, aiDown: (s.aiDown ?? 0) + 1 };
  return { ...s, stage: 'swap', aiDown: 0, causes: s.causes.map((c, i) => (i in found ? { ...c, asks: c.asks + 1, cands: found[i].cands.filter((x) => !c.tried.includes(x)), missed: [...new Set([...(c.missed ?? []), ...found[i].missed])].slice(-20) } : c)) };
}
/** 주소 물음의 답 — links = 원래 주소 → 짧은 주소 · null = 그대로 두기 · 하나라도 못 바꾸면 못 찾음(먼저 바꾸는 길 = 주소를 두고 찾는다) */
export function recordAsk(s: FixState, links: Record<string, string> | null): FixState {
  if (s.linkFirst) {
    const { linkFirst: _used, ...n } = s; const words = wordsOf(s.source, s.env);
    const edits = words.flatMap((w, i) => { const url = urlOfWord(wordText(s.source, w), s.env); return url && links?.[url] ? [{ piece: [i], to: links[url], url }] : []; });
    const linked = applyEdits(s.source, words, edits);
    if (edits.length === 0 || (!s.env.lms && smsRowOverLimit('S', assembleFix(linked, s.env).body))) return n;   // 단문은 90바이트를 넘기지 않는다
    // 바꾼 글로 처음부터 — 번호표 글은 원문을 막은 통신사에만(다른 통신사는 마지막 세 통신사 확인이 본다) · 번호표 글의 답이 실제 글과 달랐던 날(bare)은 그대로 한 통씩
    // 지난번 바꿈도 바꾼 글에서 다시 본다(합친 글의 뜻 · 길이 = recall 한 길)
    const next: FixState = { ...n, linked, text: linked, stage: 'first', sorted: undefined, memory: null };
    return recallText(next) ? { ...next, stage: 'recall' } : next;
  }
  const causes = s.causes.map((c) => (c.url && links?.[c.url] ? { ...c, cands: [links[c.url]], asks: FIX_WORD_TRIES } : c));
  const n = { ...s, causes };
  return causes.some((c) => c.url && c.cands.length === 0 && c.to === null) ? finish(n, 'not_found', stuckOf(n)) : { ...n, stage: 'words' };
}
/** 확인(번호표 없는 일반 검사)의 답 — 물은 통신사 가운데 막은 통신사(없으면 도착)를 그 글의 답으로 적는다 · 장애 = 같은 글 한 번 더, 이어서 또면 끝 · 접수 거절(failed) = 바로 끝 */
export function recordCheck(s: FixState, r: { blocked: string[] } | { error: 'no_reply' | 'failed'; carriers: string[]; reason?: string }): FixState {
  if ('error' in r && s.stage === 'drop') return finish(s, 'not_found', stuckOf(s));   // 뺀 글의 확인만 안 된 것 = 못 찾음 그대로
  if ('error' in r && s.stage === 'wide' && s.wide!.cur) return settleWide(s, s.wide!.sure ?? s.wide!.cur);   // 되돌린 글의 확인만 안 된 것 = 세 통신사에 이미 도착한 글로 끝낸다
  if ('error' in r) return r.error === 'failed' || s.retried ? finish(s, r.error, r.carriers, r.reason) : { ...s, checkErrors: s.checkErrors + 1, retried: true };
  const t = s.probe ?? s.text; const k = sentKey(s, t); const { [k]: was, ...asked } = s.asked ?? {};
  // 도착을 보고한 통신사에는 늦게 올 보고가 없다 → 막은 통신사만 적어 둔다
  return noteBlocked({ ...s, probe: null, retried: false, finals: s.finals + 1, seen: { ...s.seen, [k]: [...(s.to ? s.seen?.[k] ?? [] : []), ...r.blocked] }, asked: s.to ? { ...asked, [k]: [...(was ?? []), ...s.to] } : asked }, t, r.blocked);
}
/** 막힌 글 전체에서 하나씩 빼 보기 */
const wholeHunt = (s: FixState, c: string): Hunt => { const all = wordsOf(s.text, s.env).map((_w, i) => i); return { c, mode: 'drop', piece: all, ctx: { base: 'whole', keep: all } }; };

// ─────────────── 다음 할 일(§4-3) ───────────────

/** 지금 상태에서 다음 할 일 하나 — 보내지 않고 나아갈 수 있는 데까지 나아간 상태를 함께 돌려준다 */
export function nextFixStep(s0: FixState): { state: FixState; step: FixStep } {
  let s = s0;
  for (let guard = 0; guard < 200; guard++) {
    if (s.end) return { state: s, step: { do: 'end' } };
    if (s.probe) {
      // 상한 = 3사 확인으로 나간 수 전부(답이 없어 다시 보내는 것까지) — 여기 한 곳에서만 본다
      if (s.finals + s.checkErrors < FIX_MAX_CHECKS) return { state: s, step: { do: 'check', ...assembleFix(s.probe, s.env), carriers: s.to ?? s.all } };
      if (s.stage === 'wide' && s.wide!.cur) { s = settleWide(s, s.wide!.sure ?? s.wide!.cur); continue; }
      const stuck = stuckOf(s);
      s = finish(s, s.retried ? 'no_reply' : 'not_found', stuck.length > 0 ? stuck : s.carriers); continue;
    }
    if (s.round) {
      const r = s.round;
      const miss = r.probes.map((p, i) => ({ p, i, cs: p.carriers.filter((c) => !r.got[`${i}|${c}`]) })).filter((x) => x.cs.length > 0);
      if (miss.length === 0) { s = absorb(s); continue; }
      if (r.tries >= 2) { s = finish(s, r.failed ? 'failed' : 'no_reply', [...new Set(miss.flatMap((m) => m.cs))]); continue; }
      if (s.rounds >= FIX_MAX_ROUNDS) { s = giveUp(s); continue; }
      // 확인 글의 번호표 = 위에서부터(시험 글은 아래에서부터 · 묶음 8번 × 글 8개라 만나지 않는다)
      const tag = tagOf(s.seed, 99 - s.rounds);
      return { state: s, step: { do: 'send', probes: miss.map((m) => ({ probe: m.i, kind: m.p.kind, tag: m.p.tag, lms: m.p.lms, body: m.p.body, subject: m.p.subject, carriers: m.cs })), control: { tag, body: `[한줄로 검사 확인] ${tag}` } } };
    }
    // 남의 단축 URL 부터 — 원문이 막힌 것을 본 바로 뒤 한 번(도착하는 글의 주소는 건드리지 않는다)
    if (s.linkFirst && (s.owner === 'check' || s.sorted || seenOn(s, s.source)?.length)) return { state: s, step: { do: 'ask', urls: shortLinksOf(s.source, s.env), auto: s.linkFirst === 'yes' } };
    if (s.stage === 'recall') { const t = recallText(s); if (t) return { state: s, step: { do: 'recall', from: startText(s), text: t } }; s = { ...s, stage: 'first' }; continue; }
    if (s.stage === 'first') {
      // 원문은 세 통신사에 한 통씩 먼저 — 그 뒤의 시험 글은 막은 통신사에만(검사 창 = 부모 검사가 이미 가렸다)
      const stuck = (s.owner === 'card' || s.linked) && !s.sorted ? seenOn(s, s.text) : s.carriers;
      // 제목이 있으면 번호표를 붙여 묻는다 — 그대로 막힌 뒤에는 본문이 같고 제목만 바꾼 글을 물을 수 없다(unsureOn · 폰 보고에 제목이 없다)
      if (!stuck && !s.bare && s.text.subject && tagFits(s)) { s = openRound(s, [{ kind: 'whole', carriers: s.carriers, text: s.text }]); continue; }
      s = s.bare || !stuck?.length || !tagFits(s) ? checkWhole(s) : openFirst({ ...s, carriers: stuck }); continue;
    }
    if (s.stage === 'narrow') { s = !s.bare ? openNarrow(s) : !s.wide && s.finals + s.checkErrors >= FIX_WIDE_AT + (s.again ?? 0) ? giveUp(s) : bareNarrow(s); continue; }
    if (s.stage === 'ask') {
      // 막는 부분이 제목뿐이고 그 본문이 번호표 없이 이미 막혔으면 바꿔도 확인할 수 없다
      if (s.causes.length > 0 && s.causes.every((c) => wordsOf(s.text, s.env)[c.piece[0]].f === 's') && s.all.some((c) => bodyKey(s, s.text, c) in s.plain)) { s = giveUp(s); continue; }
      const urls = [...new Set(s.causes.filter((c) => c.url && c.to === null && c.cands.length === 0).map((c) => c.url!))];
      // 짧은 주소로 바꿀 수 없는 주소가 섞이면 묻지 않고 못 찾음(받는 사람마다 달라지는 주소는 하나로 바꾸면 그 값이 사라진다)
      if (!urls.every((u) => canShorten(u, s.env))) { s = finish(s, 'not_found', stuckOf(s)); continue; }
      if (urls.length > 0) return { state: s, step: { do: 'ask', urls } };
      s = { ...s, stage: 'words' }; continue;
    }
    if (s.stage === 'words') {
      const words = wordsOf(s.text, s.env);
      const open = s.causes.filter((c) => c.to === null).length;
      const need = s.causes.map((c, i) => ({ c, i })).filter((x) => x.c.to === null && x.c.cands.length === 0);
      if (need.length === 0) { s = { ...s, stage: 'swap' }; continue; }
      if (need.some((x) => x.c.asks >= FIX_WORD_TRIES || (s.bare && x.c.tried.length >= FIX_BARE_CANDS))) { s = s.wide ? { ...s, stage: 'drop' } : giveUp(s); continue; }
      if ((s.aiDown ?? 0) >= FIX_AI_DOWN_MAX) { s = aiGone(s); continue; }
      // SMS = 남은 길이를 막는 부분 수로 나눠 자리마다 쓸 수 있는 바이트를 알려 준다(모두 바꿔도 90바이트 안)
      const spare = s.env.lms ? null : Math.floor((SMS_MAX_BYTES - eucKrByteLength(assembleFix(s.text, s.env).body)) / s.causes.length);
      const asks = need.map(({ c, i }) => askOf(s.text, rangeOf(s.text, words, c), { cause: i, tried: c.tried, missed: c.missed ?? [], per: s.bare ? FIX_BARE_CANDS - c.tried.length : perCause(open) }, spare));
      return { state: s, step: { do: 'words', asks } };
    }
    if (s.stage === 'swap') { s = s.bare ? bareSwap(s) : openSwap(s); continue; }
    if (s.stage === 'wide') {
      const n = wideStep(s);
      if (Array.isArray(n)) return { state: s, step: { do: 'words', asks: n, wide: s.wide } };
      s = n; continue;
    }
    if (s.stage === 'drop') {
      const t = withoutCauses(s); const got = t && seenOn(s, t);   // 세 통신사에 다 도착한 글만 내놓는다
      if (t && !got) { s = askPlain(s, t); continue; }
      const more = s.bare && got && s.causes.some((c) => c.to !== null) ? withFresh(s, got) : null;
      if (more) { s = swapAgain(s, more); continue; }
      s = finish(s, 'not_found', stuckOf(s)); if (t && got) s = { ...s, end: { ...s.end!, ...(got.length === 0 ? { without: t } : { more: true as const }) } };
      continue;
    }
    // ⑤ 마지막 확인 — 고른 말을 글에 넣고, 고객이 복사할 글 그대로 3사 일반 검사 한 번(한 통씩 좁히며 이미 본 글이면 그 답)
    if (s.causes.length > 0) {
      if (!s.joined && crowdedOf(s).length > 0) return { state: s, step: { do: 'recall', from: wideBase(s).from, text: chosenText(s) } };   // 견줄 줄 = 합친 줄만
      const t = chosenText(s);
      if (s.bare) {
        const got = seenOn(s, t);
        if (!got && !unsure(s, t)) { s = askPlain(s, t); continue; }
        const more = got && withFresh(s, got);
        if (more) { s = swapAgain(s, more); continue; }
      }
      s = { ...s, text: t, causes: [], joined: false }; continue;
    }
    s = checkWhole(s);
  }
  throw new Error('fix-plan: 상태가 나아가지 않습니다');
}
/** 고른 말 · 고른 말까지 넣은 글 */
const chosenEdits = (s: FixState): Edit[] => s.causes.filter((c) => c.to !== null).map((c) => ({ piece: c.piece, to: c.to!, url: c.url }));
const chosenText = (s: FixState): FixText => applyEdits(s.text, wordsOf(s.text, s.env), chosenEdits(s));
/** 바꾼 주소만 넣은 글 */
const linkedText = (s: FixState): FixText => applyEdits(s.text, wordsOf(s.text, s.env), chosenEdits(s).filter((e) => e.url));
/** 한 줄에서 둘 넘게 바꾼 부분들 — 후보는 하나씩 뜻을 봤을 뿐 합친 줄은 아무도 보지 않았다(「회원전용 상품(회원만 구매)」의 회원이 둘 다 사라진다) */
const crowdedOf = (s: FixState): FixCause[] => {
  const words = wordsOf(s.text, s.env); const mine = s.causes.filter((c) => c.to !== null && !c.url);
  return mine.filter((c) => mine.some((o) => o !== c && sameLine(words[o.piece[0]], words[c.piece[0]])));
};
/** 바꿀 말 물음 하나 — 막는 부분(또는 줄 하나)의 자리 · spare = 그 자리에 더 쓸 수 있는 바이트(장문 = null) */
const askOf = (t: FixText, r: Word, x: Pick<FixWordAsk, 'cause' | 'tried' | 'missed' | 'per'>, spare: number | null): FixWordAsk => {
  const target = wordText(t, r);
  return { ...x, field: r.f, row: r.line, line: linesOf(t, r.f)[r.line], from: r.from, to: r.to, target, ...(spare === null ? {} : { room: eucKrByteLength(target) + spare }) };
};
const aiGone = (s: FixState): FixState => finish(s, 'stopped', stuckOf(s), '바꿀 말을 찾는 AI가 답하지 않아 멈췄어요. 잠시 뒤 다시 해 주세요.');

// ─────────────── 넓게 고치기(§16) ───────────────

/** 광고 말이 없는 영문뿐인 줄 = 브랜드 구호(「SUPERNATURAL」) · 글 끝의 「톤28 드림」 = 맺음말 */
const SLOGAN = (l: string) => /[a-z]/i.test(l) && !/[가-힣\d]/.test(l) && !/sale|off|free|event|coupon|gift/i.test(l);
const OFFER_RE = /쿠폰|할인|증정|혜택|무료|적립|선물|사은품|특가|소식|안내/;
const SIGN_OFF = (l: string) => /(드림|올림|배상)\s*[.~]?\s*$/.test(l) && !OFFER_RE.test(l);
/** 글 끝에 혼자 선 상호 — 세 마디까지 · 글 속에 또 나온다(「폴라초이스」) · 혜택 말은 아니다 */
const BRAND = (l: string, t: FixText) => { const n = core(l); return n.length > 1 && n.split(/\s+/).length <= 3 && !HARD_RE.test(n) && !FIX_URL_RE.test(n) && !OFFER_RE.test(n) && `${t.subject}\n${t.body}`.split(n).length > 2; };
/** 글자가 있는 줄 — 줄 하나 = 그 줄의 말 전부(여는 괄호 · 느낌표까지) · 주소뿐인 줄은 뺀다 */
function textRows(t: FixText, env: FixEnv): Word[] {
  const rows: Word[] = [];
  for (const w of wordsOf(t, env)) { const last = rows[rows.length - 1]; if (last && sameLine(last, w)) last.to = w.to; else rows.push({ ...w }); }
  return rows.filter((r) => /[\p{L}\p{N}]/u.test(glueVars(linesOf(t, r.f)[r.line], env).slice(r.from, r.to).replace(FIX_URLS_RE, '')));
}
/** 이름뿐인 줄(구호 · 맺음말 · 끝에 선 상호) — 생김새로 짐작한 것이라 차례만 미룬다(막는 곳을 고를 때 나중 · 넓게 고칠 때 막는 부분일 때만) · 바꾸지 못하게 막지 않는다 */
const nameRows = (t: FixText, env: FixEnv): Word[] => textRows(t, env).filter((r, i, all) => {
  const l = linesOf(t, r.f)[r.line];
  return SLOGAN(l) || (i > 0 && i === all.length - 1 && r.f === 'b' && (SIGN_OFF(l) || BRAND(l, t)));
});
/** 고쳐 쓸 줄 — 이름뿐인 줄은 막는 부분으로 찾은 줄일 때만(★1227 실측 「드림 → 드립니다」) */
function wideRows(s: FixState): Word[] {
  const t = s.wide!.from; const words = wordsOf(s.text, s.env); const names = nameRows(t, s.env);
  const hit = (r: Word) => s.causes.some((c) => !c.url && sameLine(words[c.piece[0]], r));
  return textRows(t, s.env).filter((r) => !names.some((x) => sameLine(x, r)) || hit(r));
}
/** 줄마다 고른 글자를 넣은 글 */
const wideText = (s: FixState, picks: ReadonlyArray<string | null>): FixText =>
  wideRows(s).reduce((t, r, i) => (picks[i] ? putWord(t, { field: r.f, row: r.line, line: linesOf(s.wide!.from, r.f)[r.line], from: r.from, to: r.to }, picks[i]!) : t), s.wide!.from);
/** 넓게 고칠 바탕 — 통한 말까지 넣은 글(한 줄에 둘 넘게 바꾼 줄은 합친 뜻을 본 적이 없어 원래 줄로) · 짧은 주소가 더 길어 90바이트를 넘으면 지금 글 */
const wideBase = (s: FixState): { from: FixText; was: FixText } => {
  const lost = crowdedOf(s); const t = applyEdits(s.text, wordsOf(s.text, s.env), chosenEdits({ ...s, causes: s.causes.filter((c) => !lost.includes(c)) }));
  return s.env.lms || eucKrByteLength(assembleFix(t, s.env).body) <= SMS_MAX_BYTES ? { from: t, was: linkedText(s) } : { from: s.text, was: s.text };
};
/** 말 하나로는 풀리지 않는다 → 글 전체를 넓게 고쳐 본다(한 일감에 한 번) · 이미 해 봤으면 못 찾음 */
const giveUp = (s: FixState, stuck: string[] = stuckOf(s)): FixState => (s.wide ? finish(s, 'not_found', stuck)
  : { ...s, round: null, probe: null, retried: false, stage: 'wide', wide: { ...wideBase(s), stuck, versions: null, cur: null, back: [], at: 0 } });
/** 도착한 판으로 끝낸다(그 글의 답이 이미 있다 → 마지막 확인은 다시 보내지 않는다) */
const settleWide = (s: FixState, picks: ReadonlyArray<string | null>): FixState => ({ ...s, text: wideText(s, picks), causes: [], hunts: [], probe: null, retried: false, stage: 'final' });
/** 되돌려 볼 줄 묶음 — 바꾼 줄을 반씩(한 줄뿐이면 없음) */
const backOf = (v: ReadonlyArray<string | null>): number[][] => { const c = v.flatMap((x, i) => (x ? [i] : [])); return c.length > 1 ? splitInto(c, 2) : []; };
/** 넓게 고치기의 한 걸음 — 배열 = 줄마다 물을 것 */
function wideStep(s: FixState): FixState | FixWordAsk[] {
  const w = s.wide!;
  /** 그 글을 막은 통신사(없으면 도착) · 가를 수 없는 글 = 막힘으로 본다 · undefined = 아직 안 물었다 · 막힌 통신사(cs)에 먼저 묻는다 · cs 없음 = 세 통신사 확인 */
  const blockedBy = (t: FixText, cs?: string[]) => seenOn(s, t, cs) ?? (unsure(s, t) ? s.all : undefined);
  if (w.cur) {
    const [g, ...rest] = w.back;
    if (!g || s.finals - w.at >= FIX_BACK_CHECKS) {
      // 되돌린 글은 막힌 통신사만 봤다 → 끝 글을 세 통신사에 묻고, 막히면 세 통신사에 도착한 판으로
      const t = wideText(s, w.cur); const got = blockedBy(t);
      if (!got) return askPlain(s, t);
      const more = w.sure && withFresh(s, got);
      if (more) return { ...s, carriers: more, wide: { ...w, cur: w.sure!, back: backOf(w.sure!) } };
      return settleWide(s, got.length === 0 ? w.cur : w.sure ?? w.cur);
    }
    const picks = w.cur.map((x, i) => (g.includes(i) ? null : x)); const t = wideText(s, picks); const got = blockedBy(t, s.carriers);
    if (!got) return askPlain(s, t, s.carriers);
    return { ...s, wide: got.length === 0 ? { ...w, sure: w.sure ?? w.cur, cur: picks, back: rest } : { ...w, back: g.length > 1 ? [...rest, ...splitInto(g, 2)] : rest } };
  }
  if (!w.versions) {
    // 문구를 한 줄로 줄여도 막히면 무엇으로 고쳐도 막힌다 → 문구 탓이 아니라고 말한다(이 번호의 글이 하나라도 도착한 통신사는 물을 것이 없다 · 번호표 붙인 글의 도착은 실제 글이 따로 막힌 날에는 증거가 아니다)
    const dark = w.stuck.filter((c) => (s.bare || s.rounds === 0 || s.frameBlocked.includes(c)) && !Object.keys(s.seen ?? {}).some((k) => seenKey(s, k, [c])?.length === 0));
    const bare = layout(s.text, wordsOf(s.text, s.env), { base: 'frame', keep: [] }); const got = dark.length === 0 || unsure(s, bare) ? [] : seenOn(s, bare, dark);
    if (!got) return askPlain(s, bare, dark);
    const sender = dark.filter((c) => got.includes(c));
    if (sender.length > 0) { const n = finish(s, 'not_found', sender); return { ...n, end: { ...n.end!, exprs: [], sender: true } }; }
    if ((s.aiDown ?? 0) >= FIX_AI_DOWN_MAX) return aiGone(s);
    const rows = wideRows(s);
    if (rows.length === 0) return { ...s, wide: { ...w, versions: [] } };
    const spare = s.env.lms ? null : Math.max(0, Math.floor((SMS_MAX_BYTES - eucKrByteLength(assembleFix(w.from, s.env).body)) / rows.length));
    const words = wordsOf(s.text, s.env);
    /** 그 줄에서 이미 막힌 말 — 막는 부분과 막힌 후보 */
    const dead = (r: Word) => s.causes.filter((c) => !c.url && sameLine(words[c.piece[0]], r)).flatMap((c) => [rangeOf(s.text, words, c).target, ...c.tried]);
    return rows.map((r, i) => askOf(w.from, r, { cause: i, tried: dead(r), missed: [], per: FIX_WIDE_VERSIONS }, spare));
  }
  const [v, ...rest] = w.versions;
  // 판이 모두 막혔다 → 그 판들을 알려 주고 한 번 더(★1227 톤28 = 확인이 열 번 남았는데 네 판에서 끝났다) — 새 네 판 · 세 통신사 확인 · 끝 글 확인 · 뺀 글 확인이 상한 안일 때만
  if (!v && w.spent && !w.retold && FIX_MAX_CHECKS - s.finals - s.checkErrors >= FIX_WIDE_VERSIONS + 3) return { ...s, wide: { ...w, versions: null, retold: true } };
  if (!v) return s.causes.some((c) => c.to === null) ? { ...s, stage: 'drop' } : finish(s, 'not_found', w.stuck);
  const t = wideText(s, v); const got = blockedBy(t);
  if (!got) return askPlain(s, t, blockedBy(t, s.carriers) ? undefined : s.carriers);
  if (got.length > 0) return { ...s, wide: { ...w, versions: rest, spent: [...(w.spent ?? []), v] } };
  return { ...s, wide: { ...w, versions: [], cur: v, at: s.finals, back: backOf(v) } };
}
/** 막는 부분 하나에 줄 후보 수(하나뿐이면 일곱) */
const perCause = (open: number) => (open <= 1 ? FIX_SLOTS - 1 : Math.max(1, Math.floor(FIX_SLOTS / open)));

// ─────────────── 한 통씩(번호표 없이) ───────────────

/** 번호표를 붙여도 실제로 나갈 유형 그대로인가 — 가장 긴 시험 글(뼈대 + 글 전부 + 번호표)까지 SMS 라야 묶음으로 본다. 넘으면 LMS 로 나가 통신사 답이 달라진다(1224 실측 90 → 104바이트) */
function tagFits(s: FixState): boolean {
  if (s.env.lms) return true;
  const words = wordsOf(s.text, s.env);
  return !smsRowOverLimit('S', assembleFix(layout(s.text, words, { base: 'frame', keep: words.map((_w, i) => i) }), s.env, tagOf(s.seed, 1)).body);
}
/** 그 통신사에서 그 글의 답 — null = 물어도 가를 수 없는 글(unsureOn) · undefined = 아직 안 물었다 */
function answerOf(s: FixState, t: FixText, c: string): FixAnswer | null | undefined {
  if (unsureOn(s, t, c)) return null;
  const got = seenOn(s, t, [c]);
  return got && (got.length > 0 ? 'blocked' : 'pass');
}
/** 그 글을 묻는다 — cs = 답이 있어야 할 통신사(이미 답한 통신사에는 다시 보내지 않는다) · 없으면 세 통신사에 한 번에 · 상한은 nextFixStep 이 본다 */
function askPlain(s: FixState, t: FixText, cs?: string[]): FixState {
  const to = cs ? cs.filter((c) => !seenOn(s, t, [c])) : s.all;
  return { ...s, probe: t, to: to.length === s.all.length ? undefined : to };
}
/** 지금 글 그대로 세 통신사 확인 — 도착 = 끝 · 막힘 = 같은 조건의 막힌 글이 생겼다 → (지난번에 통한 바꿈이 있으면 그 글을 먼저) 그 글에서 한 통씩 좁힌다 */
function checkWhole(s: FixState): FixState {
  const got = seenOn(s, s.text);   // 이미 본 답이 먼저다(뒤에 제목만 다른 글이 막혀도 앞의 도착은 그대로)
  if (!got) return unsure(s, s.text) ? finish(s, 'not_found', s.carriers) : askPlain(s, s.text);
  if (got.length === 0) return finish(s, sameText(s.text, s.source) ? 'as_is' : 'found');
  if (s.memory && !s.usedMemory && sameText(s.text, startText(s)) && !unsure(s, s.memory)) return { ...s, carriers: got, text: s.memory, usedMemory: true };
  return { ...s, bare: true, carriers: got, stage: 'narrow', hunts: got.map((c) => wholeHunt(s, c)) };
}
/** 숫자 · 주소가 든 조각(바꾸기 어렵다 → 다른 조각이 있으면 그쪽을 먼저) */
const hardPiece = (s: FixState, words: Word[], p: Piece) => Number(p.some((i) => { const t = wordText(s.text, words[i]); return HARD_RE.test(t) || FIX_URL_RE.test(t); }));
/** 짧은 주소로 바꿀 수 없는 주소 하나뿐인 조각 — 고르면 거기서 끝난다 */
const deadUrl = (s: FixState, words: Word[], p: Piece) => { const u = p.length === 1 && urlOfWord(wordText(s.text, words[p[0]]), s.env); return !!u && !canShorten(u, s.env); };
/** 바꾸기 쉬운 쪽(이름뿐인 줄은 나중 · 바꿔도 풀리지 않고 어색해진다 · 못 바꾸는 주소는 맨 나중) · 짧은 쪽 · 앞쪽 */
const easyFirst = (s: FixState, words: Word[], ps: Piece[]) => ps.map((p) => ({ p, h: deadUrl(s, words, p) ? 3 : p.every((i) => nameRows(s.text, s.env).some((r) => sameLine(r, words[i]))) ? 2 : hardPiece(s, words, p) })).sort((a, b) => a.h - b.h || a.p.length - b.p.length || a.p[0] - b.p[0]).map((x) => x.p);

/**
 * 한 통씩 좁히기 — 막힌 글(ctx)에서 조각(piece)을 반으로 나눠 한쪽씩 빼 본다. 빼니 도착하면 그쪽으로 좁힌다.
 *   어느 쪽을 빼도 막히면 = 양쪽에 막는 말이 따로 있다(둘 다 빼면 도착하는지 먼저 본다) → 한쪽씩 뺀 글을 새 기준으로 둘 다 찾는다.
 *   둘 다 빼도 막히거나(표기 · 080 줄) 더 나눌 수 없으면 = 가려낼 수 없다(막는 부분이라고 말하지 않는다).
 */
function bareNarrow(s: FixState): FixState {
  const [h, ...rest] = s.hunts;
  if (!h) return { ...s, stage: 'ask' };
  const words = wordsOf(s.text, s.env);
  const open = [...new Set(s.hunts.map((x) => x.c))];   // 아직 좁히는 통신사에 함께 묻는다 — 하나씩 따로 좁히면 같은 글을 두 번 물어 상한에 먼저 닿는다
  // 본문 말을 다 빼면 빈 글이 된다 → 뼈대 한 줄(안내드립니다)로 실제로 물어본다(묻지 않고 도착으로 치지 않는다)
  const without = (p: Piece): Ctx => { const keep = h.ctx.keep.filter((i) => !p.includes(i)); return { base: keep.some((i) => words[i].f === 'b') ? h.ctx.base : 'frame', keep }; };
  const kids = easyFirst(s, words, kidsOf(h.piece, words, s.text, 2, new Set()));
  let both = kids.length === 2;
  for (const k of kids) {
    const t = layout(s.text, words, without(k)); const got = answerOf(s, t, h.c);
    if (got === undefined) return askPlain(s, t, open);
    if (got === null) both = false;
    if (got !== 'pass') continue;
    // 줄 하나(또는 세 말까지)면 그만 좁힌다 · 주소가 섞였으면 주소만 남을 때까지
    const row = words.filter((w) => sameLine(w, words[k[0]])).length;
    const done = k.length === 1 || (oneLine(words, k) && (k.length <= 3 || k.length === row) && !k.some((i) => FIX_URL_RE.test(wordText(s.text, words[i]))));
    return done ? addCause({ ...s, hunts: rest }, words, k, h.c, h.ctx) : { ...s, hunts: [{ ...h, piece: k }, ...rest] };
  }
  if (both) {
    const t = layout(s.text, words, without(h.piece)); const got = answerOf(s, t, h.c);
    if (got === undefined) return askPlain(s, t, open);
    if (got === 'pass') return { ...s, hunts: [{ ...h, piece: kids[1], ctx: without(kids[0]) }, { ...h, piece: kids[0], ctx: without(kids[1]) }, ...rest] };
  }
  return giveUp(s);
}

/**
 * 한 통씩 바꿔 보기 — 막는 부분 하나씩 · 후보 하나씩(막혔던 글 안에서 그 부분만 바꾼 글).
 *   막힌 통신사에 묻는다 → 아직 남은 막는 부분의 몫이 아닌 통신사가 막으면 그 후보가 새로 막은 것이다(버린다).
 *   마지막 확인에서 묻지 않던 통신사가 새로 막으면 그 통신사도 함께 놓고 첫 선택부터 다시 본다(nextFixStep ⑤ · 답을 아는 통신사에는 다시 보내지 않는다).
 *   앞서 막혔던 글로 되돌아가는 후보도 여기서 걸린다 → 새로 좁히기는 늘 새 확인 한 번을 쓴다(상한 안에 끝난다).
 */
function bareSwap(s: FixState): FixState {
  const at = s.causes.findIndex((c) => c.to === null);
  if (at < 0) return { ...s, stage: 'final' };
  const c = s.causes[at]; const [cand, ...more] = c.cands;
  if (cand === undefined) return { ...s, stage: 'words' };
  const put = (x: Partial<FixCause>): FixState => ({ ...s, causes: s.causes.map((y, i) => (i === at ? { ...y, ...x } : y)) });
  const left = new Set(s.causes.filter((x, i) => i !== at && x.to === null).flatMap((x) => Object.keys(x.by)));
  const newly = (t: FixText) => (s.seen?.[sentKey(s, t)] ?? []).some((cc) => !left.has(cc));
  const drop = put({ tried: [...c.tried, cand], cands: more });
  for (const [cc, ctx] of Object.entries(c.by)) {
    const t = swapText(s, wordsOf(s.text, s.env), c, ctx, cand); const got = answerOf(s, t, cc);
    if (newly(t)) return drop;   // 이미 막힌 것을 아는 글은 더 묻지 않는다
    if (got === undefined || (got === 'pass' && s.carriers.some((x) => !seenOn(s, t, [x])))) return askPlain(s, t, s.carriers);
    if (got !== 'pass') return drop;
  }
  const next = put({ to: cand });   // 남은 후보를 버리지 않는다(마지막 확인에서 되돌아올 수 있다)
  return newly(chosenText(next)) ? drop : next;
}

// ─────────────── 묶음(번호표) ───────────────

/** 시험 글 목록 → 글자가 같은 글은 하나로(통신사 합침) · 글마다 번호표 하나 · 바꾼 말이 길어 번호표까지 90바이트를 넘는 SMS 글만 LMS(결론은 3사 확인이 낸다) */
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
  const words = wordsOf(s.text, s.env);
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
  const words = wordsOf(s.text, s.env);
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
  const urlOf = (p: Piece) => (p.length === 1 ? urlOfWord(wordText(s.text, words[p[0]]), s.env) : null);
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

/** 막혔던 글(ctx) 안에서 막는 부분만 후보로 바꾼 글 — 다른 막는 부분은 고른 말로. 조각 글 쪽 = 그 줄 전체(그 줄의 다른 막는 부분이 아직이면 뺀다) */
function swapText(s: FixState, words: Word[], c: FixCause, ctx: Ctx, to: string): FixText {
  const others = s.causes.filter((x) => x !== c);
  const edits: Edit[] = [{ piece: c.piece, to, url: c.url }, ...others.filter((x) => x.to !== null).map((x) => ({ piece: x.piece, to: x.to!, url: x.url }))];
  if (ctx.base === 'whole' && ctx.keep.length === words.length) return applyEdits(s.text, words, edits);
  const cut = new Set(ctx.base === 'whole' ? [] : others.filter((x) => x.to === null).flatMap((x) => x.piece));
  const add = ctx.base === 'whole' ? c.piece : words.map((_w, x) => x).filter((x) => sameLine(words[x], words[c.piece[0]]));
  return layout(s.text, words, { base: ctx.base, keep: [...new Set([...ctx.keep, ...add])].filter((x) => !cut.has(x)).sort((a, b) => a - b) }, edits);
}

/** ④ 바꿀 말 — 후보마다 막혔던 글 안에서 막는 부분만 바꾼 글 */
function openSwap(s: FixState): FixState {
  const open = s.causes.map((c, i) => ({ c, i })).filter((x) => x.c.to === null);
  if (open.length === 0) return { ...s, stage: 'final' };
  if (open.some((x) => x.c.cands.length === 0)) return { ...s, stage: 'words' };
  const words = wordsOf(s.text, s.env);
  const list: Array<Omit<Ref, 'probe'> & { text: FixText }> = [];
  for (let k = 0; k < FIX_SLOTS; k++) {
    for (const { c, i } of open) {
      if (k >= c.cands.length) continue;
      const seen = new Map<string, { ctx: Ctx; cs: string[] }>();   // 통신사마다 막혔던 글이 다르면 그 글마다
      for (const [cc, ctx] of Object.entries(c.by)) { const id = `${ctx.base}|${ctx.keep.join()}`; const x = seen.get(id); if (x) x.cs.push(cc); else seen.set(id, { ctx, cs: [cc] }); }
      // 후보의 답은 그 부분을 막은 통신사 전부에서 나와야 한다 → 다 못 실으면 이번 묶음에 싣지 않는다
      if (list.length + seen.size > FIX_SLOTS) continue;
      for (const { ctx, cs } of seen.values()) list.push({ kind: 'swap', carriers: cs, cause: i, cand: k, text: swapText(s, words, c, ctx, c.cands[k]) });
    }
  }
  return openRound(s, list);
}

/** 답이 다 모인 묶음을 상태에 넣는다 */
function absorb(s: FixState): FixState {
  const r = s.round!;
  const n0: FixState = { ...s, round: null };
  const ans = (x: Ref | undefined, c: string): FixAnswer | undefined => (x ? r.got[`${x.probe}|${c}`] : undefined);
  const words = wordsOf(s.text, s.env);
  if (s.stage === 'swap') {
    const causes = s.causes.map((c, i) => {
      const mine = r.refs.filter((x) => x.cause === i);
      const ks = [...new Set(mine.map((x) => x.cand!))].sort((a, b) => a - b);
      const ok = ks.find((k) => mine.filter((x) => x.cand === k).every((x) => x.carriers.every((cc) => ans(x, cc) === 'pass')));
      if (ks.length === 0) return c;
      return ok !== undefined ? { ...c, to: c.cands[ok], cands: [] } : { ...c, tried: [...c.tried, ...ks.map((k) => c.cands[k])], cands: c.cands.filter((_x, k) => !ks.includes(k)) };
    });
    return { ...n0, causes };
  }
  if (s.stage === 'first') {
    const one = (k: FixProbeKind) => r.refs.find((x) => x.kind === k);
    const stuck = s.carriers.filter((c) => ans(one('whole'), c) === 'blocked');
    if (stuck.length === 0) return { ...n0, stage: 'final' };
    if (!one('frame')) return { ...n0, sorted: true, carriers: stuck };   // 원문만 물은 묶음 = 막은 통신사를 가려냈다
    if (s.memory && stuck.every((c) => ans(one('memory'), c) === 'pass')) return { ...n0, text: s.memory, usedMemory: true, stage: 'final' };
    const frameBlocked = stuck.filter((c) => ans(one('frame'), c) === 'blocked');
    const hunts = stuck.flatMap((c): Hunt[] => {
      const hit = frameBlocked.includes(c) ? [] : r.groups[0].kids.filter((_k, i) => ans(r.refs.find((x) => x.kind === 'part' && x.k === i), c) === 'blocked');
      return hit.length > 0 ? hit.map((k) => ({ c, mode: 'split', piece: k, ctx: { base: 'frame', keep: k } })) : [wholeHunt(s, c)];
    });
    return { ...n0, frameBlocked, hunts, stage: 'narrow' };
  }
  let n: FixState = n0; const lost: string[] = [];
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
      const [pick] = easyFirst(s, words, hits('pass'));
      if (pick) {
        if (oneLine(words, pick)) n = addCause(n, words, pick, c, g.ctx); else hunt({ c, mode: 'drop', piece: pick, ctx: g.ctx });
      } else if (g.kids.length >= 3 && !s.frameBlocked.includes(c)) {
        const cut = new Set(g.kids[0]);
        hunt({ c, mode: 'drop', piece: g.piece.filter((i) => !cut.has(i)), ctx: { base: g.ctx.base, keep: g.ctx.keep.filter((i) => !cut.has(i)) } });
      } else lost.push(c);
    }
  });
  return lost.length > 0 ? giveUp(n, [...new Set([...lost, ...stuckOf(n)])]) : n;
}

/** 화면의 진행(§2-2) — 네 단계 중 어디 · 앞 단계로 되돌아갔거나 오래 걸리는 까닭(note) · 지금까지 찾은 막는 부분 · 이 글에 든 「지난번에 막힌 말」 */
export function fixProgress(s: FixState): { phase: 'resend' | 'find' | 'words' | 'check'; note: string | null; found: Array<{ carriers: string[]; text: string }>; known: string[]; urls: string[] } {
  const words = wordsOf(s.text, s.env);
  const phase = s.stage === 'recall' || s.stage === 'first' ? 'resend' : s.stage === 'narrow' || s.stage === 'ask' ? 'find' : s.stage === 'final' || s.stage === 'drop' || s.wide?.versions ? 'check' : 'words';
  const where = names(s.carriers);
  const note = s.stage === 'wide' ? (s.wide!.cur ? '도착하는 글을 찾았어요. 원래대로 두어도 되는 줄을 확인하고 있어요.' : '한 곳만 바꿔서는 도착하지 않아서 글 전체를 고쳐 쓰고 있어요.')
    : phase !== 'find' ? null
      : s.linked && sameText(s.text, s.linked) ? `단축 URL을 바꿔도 ${where}가 막아서 다른 곳을 찾고 있어요.`
        : !sameText(s.text, s.source) ? `바꾼 글도 ${where}가 막아서 다른 곳을 찾고 있어요.`
          : s.bare ? '실제로 나갈 글 그대로 한 통씩 보내며 찾고 있어요. 조금 더 걸려요.' : null;
  const mine = new Set(wordsOf(s.source, s.env).map((w) => fixExpr(wordText(s.source, w))));
  // 같은 말이 여러 자리(제목 · 본문)를 막으면 한 줄로
  const by = new Map<string, Set<string>>();
  for (const c of s.causes) { const t = rangeOf(s.text, words, c).target; by.set(t, new Set([...(by.get(t) ?? []), ...Object.keys(c.by)])); }
  return {
    phase, note, found: [...by].map(([text, cs]) => ({ carriers: s.all.filter((x) => cs.has(x)), text })),
    known: s.known.blocked.filter((x) => mine.has(x)), urls: s.linkFirst ? shortLinksOf(s.source, s.env) : [...new Set(s.causes.filter((c) => c.url && c.to === null).map((c) => c.url!))],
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
 * 3사 확인(일반 검사)의 답(§6-5) — 아직이면 null · 성공 = **모든 통신사**의 결과가 있고 전부 통과.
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
  if (end.sender) return say(`문구를 한 줄로 줄여 보내도 ${where}에 도착하지 않았어요. 문구보다 발신번호 쪽 문제일 수 있어요. 다른 발신번호로 다시 해 보세요.`, `문구를 한 줄로 줄여 보내도 ${where}에 도착하지 않았습니다. 문구보다 발신번호 쪽 문제일 수 있습니다.`);
  const parts = end.exprs.slice(0, 3).map((x) => `‘${x.length > 30 ? `${x.slice(0, 30)}…` : x}’`).join(', ');
  const all = `${parts}${end.exprs.length > 3 ? ` 외 ${end.exprs.length - 3}곳` : ''}`;
  if (end.without) return say(`${all} 대신 쓸 말을 찾지 못했어요. 이 부분을 뺀 아래 글은 세 통신사에 모두 도착했어요.`, `${all} 대신 쓸 말을 찾지 못했습니다. 이 부분을 뺀 아래 글은 세 통신사에 모두 도착했습니다.`);
  return `${say(`${where}에 도착하는 글을 찾지 못했어요.`, `${where}에 도착하는 글을 찾지 못했습니다.`)} ${parts ? `막는 부분: ${parts}` : say('막는 부분을 가려내지 못했어요.', '막는 부분을 가려내지 못했습니다.')}${end.more && parts ? say('. 이 부분을 빼도 막혔어요. 막는 곳이 여러 군데인 글이에요.', '. 이 부분을 빼도 막혔습니다. 막는 곳이 여러 군데인 글입니다.') : ''}`;
}
