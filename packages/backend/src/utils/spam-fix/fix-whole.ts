/**
 * fix-whole.ts — 스팸 문안 고치기의 「글 전체 새로 쓰기」 CT (★2026-12-27 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §20)
 *
 * 막는 말을 찾지 않는다. 같은 회사가 보내 이미 도착한 글을 바탕으로, 약속은 원문 것으로 지켜 새로 쓴다 → 도착한 글에 가깝고 막힌 글에서 먼 판부터 돌려준다(§23).
 *   왜(★1227 서버 200일 기록 · 글 2,755개) = 막힌 내용을 다시 쓸 때 도착한 글에 더 가까우면 KT 28/35(80%) · LGU 48/49(98%), 막힌 글에 더 가까우면 KT 40/149(27%) · LGU 13/32(41%) 도착.
 *   같은 내용으로 이미 도착한 글이 있으면 그 글이 첫 글이다(새로 쓰지 않는다 · 짧게 줄인 글이면 마지막 글).
 * ★1230 장문은 원문의 분량과 모양(항목 · 소제목 · 빈 줄)을 지킨다 — 바꾸는 것은 낱말과 문장이다(Harold 「말도 안되게 짧아졌지」 · 「저렇게 깔끔하게 ■ 이런걸 넣고 정리했는데」 · §25). 도착한 적이 있는 글도 같다.
 * ★1231 장문은 짧게 줄인 글도 하나 함께 쓴다(§26) — 모양을 지킨 글이 모두 막힌 뒤에만 보낸다(fix-plan nextFixStep) · 약속은 똑같이 모두 지키고, 빠진 문장이 무엇인지 적어 둔다(FixText.short).
 *   장문의 판은 저마다 따로 동시에 쓴다(한 번에 넷을 이어 쓰면 첫 글을 보내기까지 157 ~ 237초 · 1231 실측) · 읽기는 넷을 함께(하나씩 읽히면 쓰기가 허락한 것까지 흠을 잡는다 · 1231 미리 보기) · 쓸 글이 하나라도 나오면 그만 쓴다.
 * 쓰기(AI) → 글자 검사(wholeUnfit) → 원문과 견주어 읽기(AI). 셋을 다 지난 판만 돌려준다 — 하나라도 못 보면 그 판은 쓰지 않는다. 도착한 글도 글자 검사와 읽기는 지나야 한다.
 * ⛔ 주소는 AI 에 보내지 않는다(가림) · 고객이 쓴 글은 로그에 남기지 않는다 · 과금 0 · 원가 기록만(ai_call_log).
 */
import { checkRefined, extractAnchors, callRefineModel } from '../agency-send-refine';
import { composeVoicePrompt } from '../brand-voice-prompt';
import { resolveCopyIntent } from '../copy-content-type';
import { recordAiCall } from '../ai-rate-limit';
import { extractJsonFromAiText } from '../ai-json';
import { findInventedBenefits, findLostNumbers, findNewNumbers } from '../copy-benefit-detector';
import { cleanSmsTextAll } from '../message-sanitizer';
import { unsupportedSmsCharCodes } from '../sms-charset';
import { eucKrByteLength, smsRowOverLimit, LMS_MAX_BYTES, SMS_MAX_BYTES } from '../message-byte';
import { FIX_URLS_RE, adHeadOf, assembleFix, bare, cutFrom, glueVars, isLegalLine, type FixEnv, type FixText } from './fix-plan';

export const SPAM_FIX_AI_SOURCE = 'spam-fix-words';
type CallModel = (system: string, user: string, opts?: { thinking?: boolean; maxTokens?: number }) => Promise<{ text: string; inputTokens: number; outputTokens: number }>;
export interface FixWho { companyId: string; userId: string; callModel?: CallModel }

/** 주소 가림 하나(AI 에는 가림만) — 같은 주소 = 같은 번호 · show = 돌아온 후보의 가림이 바꿀 자리와 순서까지 같을 때만 원래 주소로(없어짐 · 뒤바뀜 · 새 주소 = null = 버린다) */
export const urlMask = (env: Pick<FixEnv, 'sample'>) => {
  const urls: string[] = [];
  const hide = (t: string) => {
    let out = ''; let at = 0;
    for (const m of glueVars(t, env).matchAll(FIX_URLS_RE)) {
      const end = m.index! + m[0].length; const u = t.slice(m.index!, end);
      out += `${t.slice(at, m.index!)}(주소${(urls.indexOf(u) + 1) || urls.push(u)})`; at = end;
    }
    return out + t.slice(at);
  };
  const slots = (t: string) => (hide(t).match(/\(주소\d*\)/g) ?? []).join();
  return { hide, show: (c: string, target: string) => (slots(c) === slots(target) ? c.replace(/\(주소(\d+)\)/g, (_m, n) => urls[Number(n) - 1]) : null) };
};

/** 한 번에 받는 판 수 · 쓰기 횟수(쓸 판이 하나도 없으면 버려진 까닭을 알려 주고 한 번 더) */
export const WHOLE_VERSIONS = 4;
const WHOLE_TRIES = 2;
/** 쓰는 글의 갈래 — keep = 장문 · 원문의 분량과 모양 그대로 / brief = 장문 · 짧게 줄인 글 / sms = 단문(90바이트) */
type Kind = 'keep' | 'brief' | 'sms';
const ANSWER_TOKENS = 16_000;
/** 장문 제목 상한(화면 LMS_SUBJECT_MAX_CHARS 와 같은 값) */
const TITLE_MAX = 40;

/** 고객이 쓴 글에서 우리가 지키는 표기(광고 머리말 · 수신거부 줄)를 뗀 속 글 · wrap = 새로 쓴 속 글에 그 표기를 제자리로 */
export function openBody(body: string): { inner: string; wrap: (next: string) => string } {
  const head = adHeadOf(body); const lines = body.slice(head.length).split('\n');
  const legal = lines.filter((l, i) => isLegalLine(l) || (!l.trim() && isLegalLine(lines[i + 1] ?? '')));   // 수신거부 줄 앞의 빈 줄도 고객이 쓴 그대로
  return { inner: lines.filter((l) => !isLegalLine(l)).join('\n').trim(), wrap: (next) => [`${head}${next.trim()}`, ...legal].join('\n') };
}

const BENEFITS: ReadonlyArray<[string, RegExp]> = [['무료', /무료|공짜/], ['할인', /할인(?!권)|세일|특가/], ['증정', /증정|사은품|선물/], ['쿠폰', /쿠폰|할인권/], ['적립', /적립|포인트|마일리지/]];
/** 할인율 옆 줄의 혜택 말을 한 덩어리로도 적어 둔다(「최대30%」 다음 줄 「브랜드데이 세일」 · 「60~30% BIG SALE」 — 줄을 합치면 한 덩어리로 읽힌다 · 값은 원문 것뿐) · ⛔ 금액은 넣지 않는다(「15만원 이상 구매」가 「15만원 할인」이 되는 길) */
const RATE_RE = /(?:\d+(?:\.\d+)?\s*%?\s*[~-]\s*)?\d+(?:\.\d+)?\s*(?:%|퍼센트)/g;
const nearRates = (text: string) => { const ls = text.replace(/\bsale\b/gi, '세일').split('\n'); return ls.flatMap((l, i) => (l.match(RATE_RE) ?? []).flatMap((p) => (ls.slice(Math.max(0, i - 1), i + 2).join(' ').match(/할인|세일|특가|적립/g) ?? []).map((w) => `${w} ${p}`))).join('\n'); };
/** 남은 날을 세는 말(「마지막 3일」 · 「D-3」) — 끝나는 날짜가 따로 적혀 있으면 빼도 약속이 그대로다 */
const COUNTDOWN_RE = /(?:마지막|단|앞으로)\s*\d+\s*일(?!\s*[까부])|\bD\s*-\s*\d+/gi; const DATED_RE = /\d{1,2}\s*\/\s*\d{1,2}|\d{1,2}\s*월\s*\d{1,2}\s*일/;
const one = (t: FixText) => `${t.subject}\n${t.body}`;
/** 두 낱말이 넘는 줄 가운데 원문 그대로 남은 줄(한 낱말 줄 = 상호 · 주소) */
const phrases = (inner: string) => inner.split('\n').filter((l) => /\S\s+\S/.test(l.replace(/^[^\p{L}\p{N}]+/u, '').trim()));
const leftLines = (a: string, b: string) => { const now = new Set(phrases(b).map(bare)); return phrases(a).filter((l) => now.has(bare(l))); };

/**
 * 목록으로 늘어선 줄들의 머리 기호(번호는 모두 '1)' 한 가지). 「1.3만원」 · 「9. 3.(목)」 · 「-20%」 · 「★신상품★ 입고」처럼 글자만으로는 가를 수 없는 줄이 있다 → 못 가르는 줄은 늘 새 글에 유리하게 센다:
 *   새 글(지킨 것 · sure 거짓) = 그 꼴로 시작하면 모두 — ⛔ 여기에 조건을 더하지 않는다(멀쩡한 글을 버린다 · Codex 모양 1R ~ 3R)
 *   원문(지켜야 할 것 · sure) = 틀림없는 항목만 — 주소뿐인 줄 · 뺄셈 · 날짜 · 소수 · 이어지지 않는 번호 · 그 줄에 또 나오는 기호는 뺀다(- 와 · 는 글 안에도 쓴다)
 */
const itemMarks = (text: string, sure: boolean): string[] => {
  let due = 1;
  return text.split('\n').map((l) => l.trim()).flatMap((l) => {
    const m = /^(?:([-■□◆◇●○◎▶▷►☞★☆♥♡※▣◈✔✓·•→⇒*＊])|(\d{1,2})[).]|([①-⑳]))\s*(?=\S)/u.exec(l); if (!m) return [];
    const mark = m[1] ?? '1)'; if (!sure) return [mark];
    const rest = l.slice(m[0].length).replace(FIX_URLS_RE, '').trim(); if (!bare(rest)) return [];
    if (m[1]) return /^-\d/.test(l) || rest.startsWith(mark) || (!'-·•'.includes(mark) && rest.includes(mark)) ? [] : [mark];
    const at = m[3] ? m[3].codePointAt(0)! - 0x245f : Number(m[2]); if ((at !== 1 && at !== due) || /^\d+\.(?:\d|\s*\d{1,2}\s*[.(])/.test(l)) return [];
    due = at + 1; return [mark];
  });
};
/** 원문의 분량과 모양을 얼마나 지켜야 하는가 — 재촉만 하는 줄은 빠질 수 있어 똑같은 수를 바라지 않는다(빠진 약속은 읽기가 본다) */
const KEEP_LENGTH = 0.7; const KEEP_LINES = 0.6; const LINE_BYTES = 90; const LINE_GROW = 1.5;
/** 장문의 분량 · 항목 · 빈 줄 · 줄 길이가 원문에서 멀어졌는가(빈 글자 = 지켰다) — 1228 톤28 = 글자 절반 · 폴라초이스 = 항목 다섯이 문장 둘 */
function shapeLost(a: string, b: string): string {
  const lines = (x: string) => x.split('\n').map((l) => l.replace(FIX_URLS_RE, '').trim()).filter(Boolean); const size = (x: string) => lines(x).join('').replace(/\s/g, '').length;
  if (size(b) < size(a) * KEEP_LENGTH) return `원문보다 많이 짧아짐(${size(a)}자 → ${size(b)}자)`;
  const marks = itemMarks(a, true); const kept = itemMarks(b, false).filter((x) => marks.includes(x));   // 하나뿐인 줄은 목록이 아니다
  if (marks.length > 1 && kept.length < marks.length * KEEP_LINES) return `항목이 한 줄에 하나씩 남지 않음(원문 기호 ${[...new Set(marks)].join(' ')} · ${marks.length}줄 → ${kept.length}줄)`;
  const blocks = (x: string) => x.split(/\n\s*\n/).filter((y) => y.trim()).length;
  if (blocks(b) < blocks(a) * KEEP_LINES) return `빈 줄로 나눈 덩어리가 합쳐짐(${blocks(a)} → ${blocks(b)})`;
  const widest = (x: string) => lines(x).reduce((w, l) => Math.max(w, eucKrByteLength(l)), 0);
  return widest(b) > Math.max(LINE_BYTES, widest(a) * LINE_GROW) ? `한 줄이 너무 긺(원문의 가장 긴 줄 ${widest(a)}바이트 → ${widest(b)}바이트)` : '';
}

// ─────────────── 이미 도착한 글 ───────────────

/** 같은 회사가 보내 본 글(최근 것부터) — ok = 세 통신사에 모두 도착 · 거짓 = 어느 통신사가 막았다 */
export interface PastText extends FixText { ok: boolean }
/**
 * 저장된 검사 글 = 받는 사람 칸이 이미 채워진 글(직접발송 · 대행 · 자동 모두 · 채운 값은 따로 남지 않는다) → 이름을 알아맞히지 않고, 모르는 것은 가린다(Codex 바탕 1R ~ 4R).
 *   부르는 말 = 줄 처음부터 그 줄의 마지막 「님 · 귀하」까지 통째 — 문장부호로 끊지 않는다(끊은 앞쪽에 이름이 남는다) / 번호 = 숫자가 일곱 개 넘게 이어지면(사이의 기호 · 빈칸은 무엇이든).
 */
const CALL_RE = /^.*(?:님|귀하(?!게))/gm;
/** 누구나 부르는 말에 쓰는 낱말 — 적어 둔 낱말만(꼴로 넓히면 그 안에 이름이 들어온다 · Codex 바탕 4R) */
const ANYONE = new Set(('고객님 고객님께 고객님의 고객님을 고객님께서 고객 회원님 회원님께 회원님의 회원 손님 안녕하세요 안녕하십니까 모든 전체 우리 저희 소중한 사랑하는 감사한 고마운 신규 기존 단골 우수 VIP 여러분 '
  + '찾아주신 찾아 이용하신 이용해 구매하신 구매해 첫 가입하신 가입해 방문하신 방문해 신청하신 예약하신 기다리신 기다리시던 기다려 함께하신 함께해 함께 아껴주신 아껴 사랑해주신 사랑해 주신 주시는 계신').split(' '));
const DIGITS_RE = /(?<!주소\d*)\d(?:[^\n\p{L}\d]{0,4}\d){6,}/gu;
const wordsIn = (x: string): string[] => x.match(/[\p{L}\p{N}*]+/gu) ?? [];
/** 이름일 수 있는 줄인가 — 고객이 지금 넣은 글에도 없고 누구나 부르는 말도 아닌 낱말이 하나라도 있으면 이름일 수 있다 */
const mayName = (call: string, known: ReadonlySet<string>) => wordsIn(call.slice(adHeadOf(call).length)).some((w) => !ANYONE.has(w) && !known.has(w));
/** 글의 두 글자 조각 — 수신거부 줄 · 주소 · 전화번호 · 빈칸은 뺀다(기록을 센 잣대와 같다) */
const grams = (t: FixText): Set<string> => { const x = openBody(t.body).inner.replace(FIX_URLS_RE, '').replace(/0\d{1,3}-?\d{3,4}-?\d{4}/g, '').replace(/\s/g, ''); return new Set(Array.from({ length: Math.max(0, x.length - 1) }, (_v, k) => x.slice(k, k + 2))); };
/** 두 글의 닮음 0 ~ 1(겹친 조각 / 모든 조각) — 길이가 많이 다르면 다른 글이다 */
const alike = (a: Set<string>, b: Set<string>): number => {
  const [p, q] = a.size < b.size ? [a, b] : [b, a]; if (p.size === 0 || p.size < 0.4 * q.size) return 0;
  const n = [...p].filter((g) => q.has(g)).length; return n / (p.size + q.size - n);
};
/** 이만큼 닮은 장문은 막힌 글과 같은 글로 본다(기록 = 0.6 이상 31 ~ 39% 도착) · 단문은 짧아서 약속만 지켜도 닮는다 → 차례만 매긴다 · 막힌 글을 AI 에 알려 줄 닮음 */
const TOO_ALIKE = 0.6;
const SAME_STORY = 0.4;

/** 새로 쓴 글을 보내도 되는가(글자로 볼 수 있는 것 · 뜻은 readWhole) — 빈 글자 = 지난다 · 그 밖 = 버리는 까닭 · arrived = 이미 도착한 글(원문과 얼마나 닮았는지는 보지 않는다) · brief = 짧게 줄인 글(분량과 모양은 보지 않는다) */
export function wholeUnfit(before: FixText, after: FixText, env: FixEnv, arrived = false, brief = false): string {
  const a = openBody(before.body).inner; const b = openBody(after.body).inner; const sent = assembleFix(after, env);
  if (!b) return '빈 글';
  if (env.lms !== !!after.subject.trim() || after.subject.includes('\n')) return '제목이 없음';   // 장문은 제목이 없으면 보내지 못한다(직접발송 화면) → 원문에 없어도 새로 쓴다
  if (after.subject.length > TITLE_MAX) return `제목이 ${TITLE_MAX}자를 넘음`;
  if (cleanSmsTextAll(one(after)) !== one(after) || unsupportedSmsCharCodes(sent.body, sent.subject).length > 0) return '문자로 보낼 수 없는 글자';
  if (env.lms ? eucKrByteLength(sent.body) > LMS_MAX_BYTES : smsRowOverLimit('S', sent.body)) return `${eucKrByteLength(sent.body) - (env.lms ? LMS_MAX_BYTES : SMS_MAX_BYTES)}바이트 넘음`;
  if (!arrived && bare(a.split('\n')[0]) === bare(b.split('\n')[0])) return '첫 줄이 원문 그대로';
  const m = urlMask(env);
  if (m.show(m.hide(b), a) === null) return '주소가 빠지거나 순서가 바뀜';
  const shape = env.lms && !brief ? shapeLost(a, b) : ''; if (shape) return shape;   // 단문은 90바이트라 줄을 합쳐야 들어간다
  // 실제 기록 = 절반 넘게 남긴 판은 11% 만 도착 · 단문은 숫자가 없는 줄이 하나만 남아도 같은 글이다. 숫자가 든 줄(할인율 · 금액 · 날짜)은 약속이라 억지로 바꾸면 어색해진다(1227 「많게는 30%」 · 「최대 30%」 로 되돌려도 3사 도착)
  const left = leftLines(a, b); const stuck = env.lms ? [] : left.filter((l) => !/\d/.test(l.replace(FIX_URLS_RE, '')));
  if (!arrived && (stuck.length > 0 || left.length > phrases(a).length / 2)) return `원문 줄이 그대로 남음(${(stuck.length > 0 ? stuck : left).slice(0, 2).map((l) => m.hide(l.trim())).join(' / ')})`;   // 까닭은 다시 쓸 때 AI 가 읽는다 → 주소를 가린다
  const plain = (t: FixText) => (DATED_RE.test(one(before)) ? one(t).replace(COUNTDOWN_RE, ' ') : one(t)); const ground = `${one(before)}\n${one(before).replace(/[()（）]/g, ' ')}\n${nearRates(a)}`;
  const kept = checkRefined(plain(before), plain(after), ground);
  if (kept.reason === 'benefit-invented') return `원문과 다르게 적은 값이나 혜택(${findInventedBenefits(plain(after), ground).slice(0, 3).join(', ')})`;
  if (!kept.ok && !kept.reason?.startsWith('number-lost')) return `날짜, 번호, 숫자가 달라짐(${kept.reason})`;   // 사라진 숫자는 checkRefined 의 마지막 검사다(앞의 것은 모두 지났다)
  // 같은 숫자를 여러 번 적은 글(「2+2」 다섯 번)은 한 번으로 모아 써도 된다 → 하나도 남지 않은 숫자만 사라진 것
  const lost = findLostNumbers(plain(before), plain(after)).filter((n) => findNewNumbers(String(n), one(after)).length > 0);
  if (lost.length > 0) return `숫자가 사라짐(${lost.slice(0, 3).join(', ')})`;
  const had = extractAnchors(one(before)); const flat = one(before).replace(/\s/g, '');   // 「7일간」 → 「7일 동안」 은 같은 날수다
  if (findNewNumbers(one(after), one(before)).length > 0 || [...extractAnchors(one(after))].some((x) => !had.has(x) && !flat.includes(x.replace(/\s/g, '')))) return '없던 날짜나 번호가 생김';
  if (Object.keys(env.sample ?? {}).some((k) => one(before).split(k).length !== one(after).split(k).length)) return '받는 사람 칸이 달라짐';
  const made = BENEFITS.find(([, re]) => re.test(one(after)) && !re.test(one(before)));
  return made ? `없던 혜택이 생김(${made[0]})` : '';
}

const writeRules = (kind: Kind) => { const keep = kind === 'keep'; return [
  `당신은 회사가 고객에게 보내는 광고 문자를 쓰는 사람입니다. 아래 원문은 통신사 스팸 필터에 막혔습니다. 같은 내용을 차분한 안내 문자로 처음부터 다시 씁니다. ${keep ? '글의 분량과 모양은 원문 그대로 두고, 낱말과 문장을 새로 씁니다.' : '원문의 문장을 따라가지 말고, 내용을 이해한 다음 새 글로 씁니다.'}`,
  '1. 약속은 그대로 지킵니다. 혜택의 종류와 크기, 금액, 할인율, 받는 대상, 조건, 날짜와 시각, 상품 이름, 행사 이름, 상호, 장소, 문의처를 하나도 빠뜨리지 않고, 새로 만들지도 않습니다. 날짜, 시각, 전화번호, 퍼센트로 감싼 낱말(예: %이름%)은 글자 그대로 씁니다. 원문에 없는 숫자는 쓰지 않습니다. 그 회사가 지어 쓰는 말(예: 고객을 「이웃님」, 화장품을 「피부밥」이라 부르는 말)은 다른 말로 풀지 않고 글자 그대로 씁니다. 가격이 여럿이면 한 줄에 하나씩 적고, 범위(99,000~129,000원)는 원문 표기 그대로 씁니다. 값의 뜻도 더하지 않습니다. 예: 「쿠폰(10%)」을 「10% 할인 쿠폰」으로 쓰지 않습니다. 「상품권 사용 가능」처럼 되는 것을 알리는 말은 그것도 된다는 뜻입니다. 「상품권도 됩니다」의 뜻을 지키고, 「상품권 사용」, 「상품권 결제」처럼 끊어 그것으로만 된다는 말로 만들지 않습니다.',
  ...(keep ? ['약속이 아닌 문장(소개, 권유, 회사의 다짐, 바로가기 안내, 덧붙임)도 하나하나 같은 뜻의 새 문장으로 남깁니다. 줄여 쓴 글은 버려집니다. 빼도 되는 것은 4번의 재촉하는 말뿐입니다.'] : []),
  '2. (주소1)처럼 가린 자리는 인터넷 주소입니다. 있던 만큼, 있던 순서대로, 글자 그대로 한 줄에 하나씩 넣습니다. 원문에서 그 주소와 함께 있던 내용 바로 아래에 둡니다.',
  `3. 첫 줄을 반드시 새로 씁니다. 누가 무엇을 알리는지만 제목처럼 짧고 담담하게 적고 줄을 바꿉니다. 예: 다온가구 봄맞이 행사 안내${kind === 'sms' ? '' : '. 원문의 제목과 첫 줄에 있던 혜택, 대상, 기한은 본문에 남깁니다.'}`,
  '4. 재촉하는 말은 사실만 남기고 풀어 씁니다. 예: 한정 수량 → 준비한 수량이 정해져 있습니다, 한정판 → 수량이 정해진 제품, 오늘 종료 → 오늘까지 진행합니다, 선착순 100명 → 먼저 신청하신 100분께, 추가 증정 → 함께 드립니다, 공식몰 단독 → 공식몰에서만. 「놓치지 마세요」, 「지금 바로」, 「깜짝」, 「마지막 기회」, 「특별한 혜택」처럼 약속이 아닌 말은 뺍니다. 「혜택」, 「한정」, 「특가」, 「종료」라는 낱말은 되도록 쓰지 않습니다. 끝나는 날짜가 적혀 있으면 「마지막 3일」, 「D-3」처럼 남은 날을 세는 말도 뺍니다.',
  keep ? '5. 원문의 모양을 지킵니다. 원문에서 기호나 번호(■, ▶, -, 1) 등)로 시작하는 항목은 새 글에서도 같은 기호로 시작하는 한 줄로 씁니다. 항목 여럿을 한 문장으로 잇거나 기호를 다른 것으로 바꾸지 않습니다. [공식몰 혜택] 같은 소제목은 괄호까지 그 자리에 두고 안의 낱말만 바꿉니다(예: [공식몰 행사]). 자연스러운 다른 말이 없으면 원문 그대로 둡니다(나쁜 예: [공식몰 진행]). 빈 줄도 원문과 같은 자리에 두고, 긴 문장은 원문처럼 알맞은 곳에서 줄을 나눕니다. 원문에 없던 기호는 새로 넣지 않고, 느낌표와 낱말을 꾸미는 기호(★★3배★★)는 뺍니다.'
    : '5. ■ ★ ▶ ♥ 【 】 ⇒ 같은 기호와 느낌표를 쓰지 않습니다. 항목을 늘어놓을 때는 줄 앞에 「- 」를 붙입니다.',
  `6. ${keep ? '첫 줄 다음에 짧은 인사를 한 줄 넣어도 됩니다.' : '줄을 합치거나 나누고, 순서를 바꾸고, 짧은 인사를 한 줄 넣어도 됩니다.'} 글 끝에 상호나 영문 구호, 「○○ 드림」 같은 맺음말이 있으면 글자 그대로 끝에 둡니다.`,
  '7. 말투는 글 전체에서 하나로 맞춥니다. 원문이 「해요」로 말하면 「해요」, 그 밖에는 「합니다」로 씁니다. 낱말만 비슷한 말로 갈아 끼운 어색한 문장을 쓰지 않습니다. 나쁜 예: 모든 혜택 → 모든 우대 사항, 60% 할인 → 60퍼센트 값 내림. 할인율과 금액은 원문의 표기 그대로 써도 됩니다.',
  ...(kind !== 'sms' ? ['얼마 이상 사면 주는 혜택의 조건은 「15만원 이상 구매하시면」이나 「15만원 이상 구매 시」로만 씁니다(「구매 고객께」, 「구매하신 분께」로 쓴 판은 버려집니다).'] : []),
  '8. 띄어쓰기를 벌리거나, 특수문자를 끼우거나, 자음과 모음을 쪼개서 말을 숨기지 않습니다.',
  '9. (광고) 표시와 수신거부 번호는 우리가 붙이므로 쓰지 않습니다.',
].join('\n'); };
const WRITE_KEEP = '10. 글 하나만 씁니다. 분량, 항목, 빈 줄은 원문과 같습니다. 「이번에 쓸 판」에 적힌 모양으로 쓰고, 회사가 고객에게 실제로 보낼 만한 글이어야 합니다.';
/** 판마다 따로 쓰므로 서로 달라질 곳을 정해 준다 */
const KEEP_STYLES = ['첫 줄은 「안내」로 맺고, 첫 줄 다음에 인사를 한 줄 넣습니다.', '첫 줄은 「공지」로 맺고, 인사 없이 문장 끝을 짧게 맺습니다.', '첫 줄은 「알려 드립니다」로 맺고, 항목까지 「드립니다」처럼 문장으로 맺습니다.', '첫 줄은 「소식」으로 맺고, 원문과 같은 낱말을 가장 적게 씁니다.'];
const WRITE_BRIEF = '10. 글 하나만 씁니다. 원문보다 짧은 글입니다. 글자 수가 원문의 80%를 넘는 글은 버려집니다. 같은 내용을 두 번 설명한 곳은 한 번만 쓰고, 쿠폰 이름이나 행사 이름처럼 되풀이되는 말은 처음 한 번만 다 적은 뒤 「이 쿠폰」처럼 줄이거나 뺍니다. 1번의 약속은 하나도 빠뜨리지 않습니다. 약속이 아닌 소개, 권유, 다짐, 바로가기 안내는 빼도 됩니다. 남은 내용은 자연스러운 문장으로 이어 씁니다. 예: 「다온가구 봄 쿠폰 사용일을 알려 드립니다」로 첫 줄을 쓰고, 빈 줄 다음에 「봄을 맞아 모든 회원께 드린 봄 쿠폰은 오늘까지 쓰실 수 있습니다. 원래 우수 회원께만 드리는 쿠폰이며, 주말 행사에도 함께 쓰실 수 있습니다.」로 잇습니다.';
const WRITE_SHORT = (room: number) => `10. 90바이트 안에 들어가야 하는 SMS입니다. 글 전체를 줄바꿈까지 넣어 ${room}바이트 안으로 씁니다. 한글과 전각 글자는 2바이트, 영문, 숫자, 띄어쓰기, 문장부호, 줄바꿈은 1바이트입니다. 넘긴 판은 버려집니다. 인사와 맺는 말을 넣지 않고 문장 끝도 짧게 끊습니다. 예: 다온가구 봄 행사 12/3까지. 순서만 바꾸거나 줄만 다시 나눈 판은 같은 글이라 또 막힙니다. 이름, 날짜, 할인율, 금액, 쿠폰은 원문 표기 그대로 둡니다(최대 20%, 5,000원 쿠폰, 오늘). 상호와 지점 이름은 한 줄에 붙여 둡니다(다온가구 강남점). 숫자가 없는 줄은 모두 다른 말로 바꿉니다. 숫자가 든 줄은 그대로 둬도 되지만 원문 줄의 절반 넘게 남기지 않고, 판마다 남기는 줄을 달리합니다. 조건의 세기는 그대로 둡니다. 예: 예약 필수 → 꼭 예약해 주세요. 바꾼 말은 사람들이 문자에서 늘 쓰는 말이어야 합니다. 예: 세일 → 할인, 카드 결제 가능 → 카드도 받습니다, 상품권 가능 → 상품권도 OK. 나쁜 예: 최대 20% → 많게는 20%, 5,000원 쿠폰 → 쿠폰 5,000원, 상품권 가능 → 상품권 결제. 할인율은 행사나 상품, 기간 옆에 두거나 따로 한 줄로 적습니다. 다른 혜택 옆에 붙이면 그 혜택의 크기로 읽힙니다. 나쁜 예: 최대 20% 카드 받습니다. 첫 줄에는 보내는 곳이나 행사 이름을 씁니다. ${WHOLE_VERSIONS}판을 쓰되 판끼리 첫 줄과 낱말이 서로 달라야 합니다.`;
const WRITE_TITLE = '11. 제목도 판마다 새로 씁니다. 원문에 제목이 없어도 씁니다. 보내는 곳과 용건만 20자 안으로 적습니다. 예: 다온가구 봄 행사 안내';
const WRITE_AGAIN = '12. 「또 막힌 글」은 앞서 이렇게 새로 썼지만 다시 막힌 글입니다. 그 글들에 되풀이해 나온 낱말과 문장 모양을 피하고 더 크게 다르게 씁니다. 「버려진 판」은 괄호 안의 까닭으로 쓰지 못했습니다. 같은 까닭이 되풀이되지 않게 씁니다. 앞의 규칙은 그대로 지킵니다.';
const writePast = (keep: boolean) => `13. 「이미 도착한 글」은 같은 회사가 보내 통신사를 지나간 문자입니다. 모든 판이 이 글을 본으로 삼습니다. ${keep ? '첫 줄의 모양, 문장의 맺음, 안내할 때 쓴 낱말을 되도록 따르고, 막힌 원문의 낱말은 되도록 피합니다. 분량, 항목, 빈 줄은 이 글이 아니라 원문을 따릅니다.' : '첫 줄의 모양, 문장의 길이와 맺음, 내용을 놓는 순서, 안내할 때 쓴 낱말을 되도록 따르고, 막힌 원문의 낱말과 문장 모양은 되도록 피합니다.'} 내용은 모두 원문에서 가져옵니다. 이미 도착한 글에만 있는 상호, 매장, 혜택, 금액, 날짜, 상품, 행사, 조건, 받는 사람, 주소는 쓰지 않습니다. 앞의 규칙과 어긋나는 것은 앞의 규칙을 따릅니다.`;

const readRules = (kind: Kind) => { const keep = kind === 'keep'; const brief = kind === 'brief'; return [
  `회사가 고객에게 보낼 문자를 내보내기 전에 마지막으로 보는 사람입니다. 원문과, 같은 내용으로 ${brief ? '짧게 줄인' : '새로 쓴'} 판들을 줍니다. 판마다 처음부터 끝까지 읽고 원문과 견줍니다.`,
  `버릴 판은 다음과 같습니다. 빠짐: 원문의 혜택, 금액, 조건, 받는 대상, 기한, 상품 이름, 행사 이름, 상호, 장소${brief ? '' : ', 그 회사가 지어 쓰는 말(예: 고객을 부르는 「이웃님」, 화장품을 부르는 「피부밥」 · 누구나 쓰는 낱말은 아님)'} 가운데 하나라도 없어졌거나 흐려졌습니다.${keep ? ' 소개, 권유, 회사의 다짐, 바로가기 안내 같은 문장이 통째로 없어진 것도 빠짐입니다.' : ''} 보탬: 원문에 없던 약속, 조건, 대상, 효능이 생겼거나 더 좋은 조건으로 읽힙니다. 좁아짐: 되는 것 하나를 알린 말이 그것으로만 된다거나 그것이 조건이라는 말로 읽힙니다. 예: 상품권 가능 → 상품권 결제, 상품권 사용. 「상품권도 OK」, 「상품권도 받습니다」는 괜찮습니다.${keep ? ' 모양: 원문에서 한 줄씩 적은 항목이 한 문장으로 이어졌거나, 소제목이 없어졌거나, 여러 줄이 한 줄로 길게 붙었습니다.' : ''} 어색: 회사가 실제로 보내지 않을 말, 뜻이 바로 잡히지 않는 문장, 앞뒤가 맞지 않는 줄, 한 글에 섞인 말투가 있습니다.`,
  `흠이 아닌 것도 있습니다. ${keep ? '소제목 괄호 안의 낱말을 바꾼 것(예: [공식몰 혜택] → [공식몰 행사]), ' : '줄을 합치거나 순서를 바꾼 것, '}${kind === 'sms' ? '' : '제목이나 첫 줄에 있던 말이 본문의 다른 줄에 있는 것, 「추가 증정」을 「함께 드립니다」로, 「오늘 소멸」을 「오늘까지 쓰실 수 있습니다」로 푼 것, '}${brief ? '되풀이된 설명을 한 번으로 모은 것, 약속이 아닌 소개, 권유, 회사의 다짐, 바로가기 안내를 뺀 것, ' : ''}인사를 넣은 것, 「놓치지 마세요」, 「지금 바로」, 「깜짝」, 「특별한 혜택」처럼 분위기만 내는 말을 뺀 것, 「한정」을 「수량이 정해진」으로, 「종료」를 「까지 진행」으로 푼 것, 끝나는 날짜가 있어 「마지막 3일」이나 「D-3」을 뺀 것, 값이 같은 다른 표기, 짧은 문자에서 문장 끝을 끊은 것입니다.`,
  ...(kind !== 'sms' ? [] : ['할인율, 금액, 쿠폰의 표기를 원문보다 어색하게 억지로 바꾼 말은 흠입니다. 값이 같아도 「어색」으로 버립니다. 예: 최대 30% → 많게는 30%, 10,000원 쿠폰 → 쿠폰 10,000원. 「30%까지」는 괜찮습니다. 할인율이 다른 혜택 옆에 붙어 그 혜택의 크기로 읽히는 줄(예: 20%까지 카드 결제)과 상호와 지점 이름이 떨어진 글(예: 첫 줄 강남점 봄 행사, 둘째 줄 다온가구 12/3까지)도 버립니다.']),
  brief ? '출력은 JSON 하나입니다. 괜찮은 판은 "ok: " 뒤에 원문에 있었지만 이 판에 없는 내용을 고객이 알아볼 짧은 이름으로 모두 적습니다. 예: {"1": "ok: 제품 소개, 회원 인사"}. 빠진 내용이 없으면 "ok" 만 적습니다. 버릴 판은 까닭을 짧게 적습니다. 예: {"1": "빠짐: 5만원 이상 조건"}. 조금이라도 걸리면 버립니다. 다른 말은 쓰지 않습니다.'
    : '출력은 JSON 하나입니다. 괜찮은 판은 "ok", 버릴 판은 까닭을 짧게 적습니다. 예: {"1": "ok", "2": "빠짐: 5만원 이상 조건"}. 조금이라도 걸리면 버립니다. 다른 말은 쓰지 않습니다.',
].join('\n'); };
/** 읽은 답 — null = 버린다 · 그 밖 = 쓴다(값 = 빠진 내용 · 짧게 줄인 글만) */
const TOO_LONG = '원문보다 충분히 짧지 않음';
const GONE_MAX = 120;
const okOf = (v: unknown, kind: Kind): string | null => (kind !== 'brief' ? (v === 'ok' ? '' : null)
  : typeof v === 'string' && /^ok(?=\s*$|\s*:)/i.test(v) ? v.replace(/^ok\s*:?\s*/i, '').replace(/\(주소\d*\)/g, '주소').replace(/\s+/g, ' ').replace(/^(빠진 내용(이|은)?\s*)?없(음|습니다)\.?$/, '').trim().slice(0, GONE_MAX) : null);

async function ask(who: FixWho, system: string, user: string): Promise<any | null> {
  try {
    const r = await (who.callModel ?? callRefineModel)(system, user, { thinking: true, maxTokens: ANSWER_TOKENS });
    await recordAiCall({ companyId: who.companyId, source: SPAM_FIX_AI_SOURCE, modelType: 'sonnet', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costWon: 0 });
    return extractJsonFromAiText(r.text);
  } catch (e: any) {
    await recordAiCall({ companyId: who.companyId, source: SPAM_FIX_AI_SOURCE, modelType: 'sonnet', success: false }).catch(() => null);
    console.warn('[spam-fix] 새로 쓰기 AI 실패:', e?.message || e);
    return null;
  }
}

/**
 * 보낼 글들(보내도 되는 것만 · 도착할 확률이 높은 차례) — 같은 내용으로 이미 도착한 글 → 새로 쓴 판(도착한 글에 가깝고 막힌 글에서 먼 것부터) → 짧게 줄인 글 하나(장문 · short 가 있다 · 언제 보낼지는 fix-plan).
 *   text = 새로 쓸 바탕(주소를 바꿨으면 바꾼 글) · source = 고객이 넣은 글 · spent = 앞서 새로 쓴 글(보냈거나 보내는 중) · past = 같은 회사가 보내 본 글(최근 것부터 · 다른 회사 글을 넣지 않는다).
 *   null = AI 가 답하지 않아 한 판도 가리지 못했다(「써 봤는데 쓸 판이 없다」 = 빈 목록과 다르다). dropped = 버린 판과 까닭(미리 보기 · 시험이 본다 · 로그에 남기지 않는다).
 */
export async function fixWhole(who: FixWho, i: { text: FixText; env: FixEnv; source?: FixText; spent?: ReadonlyArray<FixText>; past?: ReadonlyArray<PastText> }): Promise<{ texts: FixText[]; dropped: Array<{ text: string; why: string; kind: Kind }> } | null> {
  const { text, env, source = text, spent = [], past = [] } = i; const { inner, wrap } = openBody(text.body); const m = urlMask(env); const titled = env.lms;
  const shut = spent.filter((t) => t.short === undefined); const hasBrief = shut.length < spent.length;   // 짧은 글은 마지막에 보내므로 다시 쓰는 때에는 아직 막힌 글이 아니다
  const show = (t: FixText, by = m) => `${t.subject.trim() ? `제목: ${by.hide(t.subject)}\n` : ''}${by.hide(openBody(t.body).inner)}`;
  const room = SMS_MAX_BYTES - (eucKrByteLength(assembleFix(text, env).body) - eucKrByteLength(m.hide(inner)));   // 단문만 쓴다

  // 보내 본 글 — 같은 글이면 가장 최근의 답만 · 넣은 글과 이번에 보낸 글은 뺀다(지금 막힌 글이다)
  const keyOf = (t: FixText) => bare(openBody(t.body).inner); const met = new Set([source, text, ...spent].map(keyOf));
  const old = past.filter((p) => !met.has(keyOf(p)) && met.add(keyOf(p))).map((p) => ({ ...p, g: grams(p) })); const own = grams(source);
  const near = (ok: boolean, least = 0) => old.filter((p) => p.ok === ok).map((p) => ({ p, by: alike(own, p.g) })).filter((x) => x.by >= least).sort((a, b) => b.by - a.by);
  const ways = { ok: old.filter((p) => p.ok).map((p) => p.g), no: [own, ...shut.map(grams), ...old.filter((p) => !p.ok).map((p) => p.g)] };
  const rate = (t: FixText) => { const g = grams(t); const most = (all: Set<string>[]) => all.reduce((x, o) => Math.max(x, alike(g, o)), 0); return { t, ok: most(ways.ok), no: most(ways.no) }; };
  // AI 에 주는 옛 글 = 원문에 없는 주소 · 긴 번호 · 받는 사람 이름일 수 있는 말은 가린다
  m.hide(inner); const known = new Set(m.hide(inner).match(/\(주소\d+\)/g) ?? []);
  const words = new Set(wordsIn(one(source))); const hush = (x: string) => x.replace(CALL_RE, (c) => (mayName(c, words) ? '고객님' : c));
  const veil = (p: PastText) => show({ subject: hush(p.subject), body: hush(p.body) }).replace(/\(주소\d+\)/g, (x) => (known.has(x) ? x : '(주소)')).replace(DIGITS_RE, '(숫자)');
  const models = near(true).slice(0, 2).map((x) => veil(x.p)); const failed = near(false, SAME_STORY).slice(0, 3).map((x) => veil(x.p));

  // 같은 내용으로 이미 도착한 글 — 고객이 넣은 글의 약속 · 주소를 모두 지킨 것만 · 최근 것부터. 모양까지 지킨 글(둘까지)과 짧게 줄인 글(셋까지 읽어 하나)을 가른다
  const ms = source === text ? m : urlMask(env); ms.hide(openBody(source.body).inner);
  const plain = (x: string) => x.slice(adHeadOf(x).length).trim();
  const titleOf = (x: string) => (titled && x ? adHeadOf(source.subject) + x : '');   // 제목의 (광고) 도 본문처럼 고객이 쓴 그대로 붙인다(없으면 읽기가 「빠짐」으로 버린다 · 1230 미리 보기 = 폴라초이스 네 판 중 셋)
  const close = new Set(near(true).slice(0, 30).map((x) => x.p));   // 글자 검사는 닮은 순서로 서른 개까지만
  const came = old.filter((p) => close.has(p)).map((p): FixText => ({ subject: titleOf(plain(p.subject) || plain(source.subject)), body: openBody(source.body).wrap(openBody(p.body).inner) })).filter((t) => hush(one(t)) === one(t));
  const whole = came.filter((t) => !wholeUnfit(source, t, env, true));
  const shorter = env.lms && !hasBrief ? came.filter((t) => !whole.includes(t) && cutFrom(source, t) && !wholeUnfit(source, t, env, true, true)) : [];

  const first: FixText[] = []; const good: FixText[] = []; const briefs: { came: FixText[]; made: FixText[] } = { came: [], made: [] };
  const dropped: Array<{ text: string; why: string; kind: Kind }> = []; let heard = false; let unread = false; const alikes: Array<ReturnType<typeof rate>> = [];
  const system = async (kind: Kind) => {
    const again = shut.length + failed.length + dropped.length > 0; const n = kind === 'sms' ? '{"1": {"body": "글"}, "2": {"body": "글"}}' : '{"1": {"title": "제목", "body": "글"}}';
    const format = `판 번호마다 글을 담은 JSON 하나만 출력한다. 줄바꿈은 \\n 으로 적는다. 예: ${n}`;
    return (await composeVoicePrompt({
      companyId: who.companyId, brandUserId: who.userId, producer: 'spam-fix-words', mode: 'rewrite', kind: resolveCopyIntent({ isAd: env.ad }).kind,
      basePrompt: [writeRules(kind), kind === 'keep' ? WRITE_KEEP : kind === 'brief' ? WRITE_BRIEF : WRITE_SHORT(room), ...(titled ? [WRITE_TITLE] : []), ...(again ? [WRITE_AGAIN] : []), ...(models.length > 0 ? [writePast(kind === 'keep')] : []), '', `[출력] ${format}`].join('\n'), outputFormat: `[출력 다시 확인] ${format}`,
    })).system;
  };

  for (let n = 0; n < WHOLE_TRIES && first.length + good.length === 0; n++) {
    const ready = n === 0 ? whole.slice(0, 2) : []; const past1 = n === 0 ? shorter.slice(0, 3) : [];   // 도착한 글은 첫 읽기에 함께 넣는다(짧은 글 = 읽기를 지난 가장 최근 것)
    // 폰의 보고는 본문으로 알아본다 → 본문이 같은 글은 하나만(제목만 다른 글도) · 전에 막힌 그 글도 다시 보내지 않는다
    const seen = new Set([source, text, ...spent, ...old.filter((p) => !p.ok), ...ready, ...past1, ...briefs.came, ...briefs.made, ...alikes.map((x) => x.t)].map(keyOf));
    const asks = (tried: typeof dropped, style?: string) => [`== 원문\n${show(text)}`, ...models.map((x) => `== 이미 도착한 글\n${x}`), ...[...shut.map((t) => show(t)), ...failed].map((x) => `== 또 막힌 글\n${x}`), ...tried.map((d) => `== 버려진 판 (${d.why})\n${d.text}`), ...(style ? [`== 이번에 쓸 판\n${style}`] : [])].join('\n\n');

    /** 쓴다 → 글자 검사를 지난 판만 · 장문은 한 번에 하나(AI 가 판 번호를 몇 번으로 적었든 그 글이다) */
    const write = async (kind: Kind, style?: string): Promise<FixText[]> => {
      const tried = dropped.filter((d) => d.kind === kind); const got = await ask(who, await system(kind), asks(tried, style));
      if (!got) return [];
      heard = true;
      return (typeof got.body === 'string' ? [got] : Object.values<any>(got)).filter((x) => typeof x?.body === 'string' && x.body.trim()).slice(0, kind === 'sms' ? WHOLE_VERSIONS : 1).flatMap((x): FixText[] => {
        const body = m.show(x.body.replace(/\r\n?/g, '\n').trim(), inner); const next: FixText = { subject: titleOf(plain(String(x.title ?? '').trim())), body: body === null ? '' : wrap(body) };
        const why = body === null ? '주소가 빠지거나 순서가 바뀜' : wholeUnfit(text, next, env, false, kind === 'brief') || (seen.has(keyOf(next)) ? '앞의 글과 같음' : kind === 'brief' && !cutFrom(source, next) ? TOO_LONG : '');
        if (why) { dropped.push({ text: x.body, why, kind }); return []; }
        seen.add(keyOf(next));
        return [next];
      });
    };
    /** 함께 읽고 나눠 담는다 — 도착했던 글(came1)과 새로 쓴 글(fresh) */
    const read = async (kind: Kind, came1: FixText[], fresh: FixText[]): Promise<void> => {
      const all = [...came1.map((t) => ({ t, by: ms, old: true })), ...fresh.map((t) => ({ t, by: m, old: false }))];
      if (all.length === 0) return;
      const said = await ask(who, readRules(kind), [`== 원문\n${show(text)}`, ...all.map((x, k) => `== ${k + 1}판\n${show(x.t, x.by)}`)].join('\n\n'));
      if (!said) { unread = true; return; }
      heard = true;
      all.forEach(({ t, by, old: was }, k) => {
        const v = said[String(k + 1)]; const gone = okOf(v, kind); const drop = (why: string) => { dropped.push({ text: show(t, by), why, kind }); };
        if (gone === null) { drop(typeof v === 'string' ? v : '읽지 못함'); return; }
        const next: FixText = kind === 'brief' ? { ...t, short: gone } : t;   // 모양은 짧은 글의 읽기가 보지 않는다 → 모양을 지킨 글로 올리지 않는다(Codex 짧은 글 1R #1)
        if (was) { (next.short === undefined ? first : briefs.came).push(next); return; }
        const r = rate(next);
        if (env.lms && r.no >= TOO_ALIKE && r.no >= r.ok) { if (kind === 'keep') alikes.push(r); drop('막힌 글과 많이 닮음'); } else (next.short === undefined ? good : briefs.made).push(next);
      });
    };
    /** 짧게 줄인 글 하나 — 도착한 적이 있는 짧은 글이 읽기를 지나면 그것 · 아니면 새로 쓴다(버려지면 까닭을 알려 주고 한 번 더 · 길어서 버려졌으면 그만 = 약속이 대부분인 글은 다시 써도 줄지 않고 첫 글만 늦춘다 · 1231 미리 보기 폴라초이스 여섯 번 모두 · 61 ~ 133초) */
    const brief = async (): Promise<void> => {
      if (hasBrief || briefs.came.length + briefs.made.length > 0) return;
      if (past1.length > 0) await read('brief', past1, []);
      for (let k = 0; k < WHOLE_TRIES && briefs.came.length + briefs.made.length === 0 && !dropped.some((d) => d.why === TOO_LONG); k++) await read('brief', [], await write('brief'));
    };
    const keep = async (): Promise<void> => read('keep', ready, (await Promise.all(KEEP_STYLES.map((x) => write('keep', x)))).flat());
    if (env.lms) await Promise.all([keep(), brief()]); else await read('sms', ready, await write('sms'));
  }
  const best = good.map(rate).sort((a, b) => (b.ok - b.no) - (a.ok - a.no)).map((x) => x.t);
  // 모두 막힌 글과 닮았으면 가장 덜 닮은 하나만 보내 본다(약속이 많은 글은 멀리 쓸 수 없다)
  const last = first.length + best.length === 0 ? alikes.sort((a, b) => a.no - b.no).slice(0, 1).map((x) => x.t) : [];
  const texts = [...first, ...best, ...last, ...[...briefs.came, ...briefs.made].slice(0, 1)];
  return texts.length === 0 && (!heard || unread) ? null : { texts, dropped };   // 써 둔 판을 읽지 못했으면 「쓸 글이 없다」가 아니다
}
