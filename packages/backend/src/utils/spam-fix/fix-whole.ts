/**
 * fix-whole.ts — 스팸 문안 고치기의 「글 전체 새로 쓰기」 CT (★2026-12-27 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §20)
 *
 * 막는 말을 찾지 않는다. 약속은 지키고 문장은 처음부터 새로 쓴 글 여러 판을 만든다 → 막힌 통신사에 보내 도착하는 판을 고른다.
 *   왜: 실제 기록(1227) = 원문 줄을 절반 넘게 남긴 판은 11%, 절반 이하만 남긴 판은 45% 가 도착했다 · 줄 하나씩 바꾸는 엔진은 42통에도 못 찾은 글을 새로 쓴 글이 3통에 풀었다.
 * 쓰기(AI) → 글자 검사(wholeUnfit) → 원문과 견주어 읽기(AI). 셋을 다 지난 판만 돌려준다 — 하나라도 못 보면 그 판은 쓰지 않는다.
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
import { FIX_URLS_RE, adHeadOf, assembleFix, bare, glueVars, isLegalLine, type FixEnv, type FixText } from './fix-plan';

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

/** 한 번에 받는 판 수 · 보낼 판이 이만큼 모이면 그만 쓴다 · 쓰기 횟수(버려진 까닭을 알려 주고 한 번 더) */
export const WHOLE_VERSIONS = 4;
const WHOLE_ENOUGH = 3;
const WHOLE_TRIES = 2;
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

/** 새로 쓴 글을 보내도 되는가(글자로 볼 수 있는 것 · 뜻은 readWhole) — 빈 글자 = 지난다 · 그 밖 = 버리는 까닭 */
export function wholeUnfit(before: FixText, after: FixText, env: FixEnv): string {
  const a = openBody(before.body).inner; const b = openBody(after.body).inner; const sent = assembleFix(after, env);
  if (!b) return '빈 글';
  if (env.lms !== !!after.subject.trim() || after.subject.includes('\n')) return '제목이 없음';   // 장문은 제목이 없으면 보내지 못한다(직접발송 화면) → 원문에 없어도 새로 쓴다
  if (after.subject.length > TITLE_MAX) return `제목이 ${TITLE_MAX}자를 넘음`;
  if (cleanSmsTextAll(one(after)) !== one(after) || unsupportedSmsCharCodes(sent.body, sent.subject).length > 0) return '문자로 보낼 수 없는 글자';
  if (env.lms ? eucKrByteLength(sent.body) > LMS_MAX_BYTES : smsRowOverLimit('S', sent.body)) return `${eucKrByteLength(sent.body) - (env.lms ? LMS_MAX_BYTES : SMS_MAX_BYTES)}바이트 넘음`;
  if (bare(a.split('\n')[0]) === bare(b.split('\n')[0])) return '첫 줄이 원문 그대로';
  const m = urlMask(env);
  if (m.show(m.hide(b), a) === null) return '주소가 빠지거나 순서가 바뀜';
  // 실제 기록 = 절반 넘게 남긴 판은 11% 만 도착 · 단문은 숫자가 없는 줄이 하나만 남아도 같은 글이다. 숫자가 든 줄(할인율 · 금액 · 날짜)은 약속이라 억지로 바꾸면 어색해진다(1227 「많게는 30%」 · 「최대 30%」 로 되돌려도 3사 도착)
  const left = leftLines(a, b); const stuck = env.lms ? [] : left.filter((l) => !/\d/.test(l.replace(FIX_URLS_RE, '')));
  if (stuck.length > 0 || left.length > phrases(a).length / 2) return `원문 줄이 그대로 남음(${(stuck.length > 0 ? stuck : left).slice(0, 2).map((l) => m.hide(l.trim())).join(' / ')})`;   // 까닭은 다시 쓸 때 AI 가 읽는다 → 주소를 가린다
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

const WRITE_RULES = [
  '당신은 회사가 고객에게 보내는 광고 문자를 쓰는 사람입니다. 아래 원문은 통신사 스팸 필터에 막혔습니다. 같은 내용을 차분한 안내 문자로 처음부터 다시 씁니다. 원문의 문장을 따라가지 말고, 내용을 이해한 다음 새 글로 씁니다.',
  '1. 약속은 그대로 지킵니다. 혜택의 종류와 크기, 금액, 할인율, 받는 대상, 조건, 날짜와 시각, 상품 이름, 행사 이름, 상호, 장소, 문의처를 하나도 빠뜨리지 않고, 새로 만들지도 않습니다. 날짜, 시각, 전화번호, 퍼센트로 감싼 낱말(예: %이름%)은 글자 그대로 씁니다. 원문에 없는 숫자는 쓰지 않습니다. 가격이 여럿이면 한 줄에 하나씩 적고, 범위(99,000~129,000원)는 원문 표기 그대로 씁니다. 값의 뜻도 더하지 않습니다. 예: 「쿠폰(10%)」을 「10% 할인 쿠폰」으로 쓰지 않습니다.',
  '2. (주소1)처럼 가린 자리는 인터넷 주소입니다. 있던 만큼, 있던 순서대로, 글자 그대로 한 줄에 하나씩 넣습니다. 원문에서 그 주소와 함께 있던 내용 바로 아래에 둡니다.',
  '3. 첫 줄을 반드시 새로 씁니다. 누가 무엇을 알리는지만 제목처럼 짧고 담담하게 적고 줄을 바꿉니다. 예: 다온가구 봄맞이 행사 안내',
  '4. 재촉하는 말은 사실만 남기고 풀어 씁니다. 예: 한정 수량 → 준비한 수량이 정해져 있습니다, 한정판 → 수량이 정해진 제품, 오늘 종료 → 오늘까지 진행합니다, 선착순 100명 → 먼저 신청하신 100분께, 추가 증정 → 함께 드립니다, 공식몰 단독 → 공식몰에서만. 「놓치지 마세요」, 「지금 바로」, 「깜짝」, 「마지막 기회」, 「특별한 혜택」처럼 약속이 아닌 말은 뺍니다. 「혜택」, 「한정」, 「특가」, 「종료」라는 낱말은 되도록 쓰지 않습니다. 끝나는 날짜가 적혀 있으면 「마지막 3일」, 「D-3」처럼 남은 날을 세는 말도 뺍니다.',
  '5. ■ ★ ▶ ♥ 【 】 ⇒ 같은 기호와 느낌표를 쓰지 않습니다. 항목을 늘어놓을 때는 줄 앞에 「- 」를 붙입니다.',
  '6. 줄을 합치거나 나누고, 순서를 바꾸고, 짧은 인사를 한 줄 넣어도 됩니다. 글 끝에 상호나 영문 구호, 「○○ 드림」 같은 맺음말이 있으면 글자 그대로 끝에 둡니다.',
  '7. 말투는 글 전체에서 하나로 맞춥니다. 원문이 「해요」로 말하면 「해요」, 그 밖에는 「합니다」로 씁니다. 낱말만 비슷한 말로 갈아 끼운 어색한 문장을 쓰지 않습니다. 나쁜 예: 모든 혜택 → 모든 우대 사항, 60% 할인 → 60퍼센트 값 내림. 할인율과 금액은 원문의 표기 그대로 써도 됩니다.',
  '8. 띄어쓰기를 벌리거나, 특수문자를 끼우거나, 자음과 모음을 쪼개서 말을 숨기지 않습니다.',
  '9. (광고) 표시와 수신거부 번호는 우리가 붙이므로 쓰지 않습니다.',
].join('\n');
const WRITE_LONG = `10. ${WHOLE_VERSIONS}판을 씁니다. 판끼리 첫 줄과 문장 모양이 서로 달라야 합니다. 1판은 인사 한 줄로 시작하는 안내문, 2판은 인사 없이 항목으로 간단히 적은 안내문, 3판은 항목 없이 문장으로 이어 쓴 글, 4판은 꼭 필요한 내용만 남긴 가장 짧은 글입니다. 모든 판이 회사가 고객에게 실제로 보낼 만한 글이어야 합니다.`;
const WRITE_SHORT = (room: number) => `10. 90바이트 안에 들어가야 하는 SMS입니다. 글 전체를 줄바꿈까지 넣어 ${room}바이트 안으로 씁니다. 한글과 전각 글자는 2바이트, 영문, 숫자, 띄어쓰기, 문장부호, 줄바꿈은 1바이트입니다. 넘긴 판은 버려집니다. 인사와 맺는 말을 넣지 않고 문장 끝도 짧게 끊습니다. 예: 다온가구 봄 행사 12/3까지. 순서만 바꾸거나 줄만 다시 나눈 판은 같은 글이라 또 막힙니다. 이름, 날짜, 할인율, 금액, 쿠폰은 원문 표기 그대로 둡니다(최대 20%, 5,000원 쿠폰, 오늘). 상호와 지점 이름은 한 줄에 붙여 둡니다(다온가구 강남점). 숫자가 없는 줄은 모두 다른 말로 바꿉니다. 숫자가 든 줄은 그대로 둬도 되지만 원문 줄의 절반 넘게 남기지 않고, 판마다 남기는 줄을 달리합니다. 조건의 세기는 그대로 둡니다. 예: 예약 필수 → 꼭 예약해 주세요. 바꾼 말은 사람들이 문자에서 늘 쓰는 말이어야 합니다. 예: 세일 → 할인, 카드 결제 가능 → 카드도 받습니다. 나쁜 예: 최대 20% → 많게는 20%, 5,000원 쿠폰 → 쿠폰 5,000원. 할인율은 행사나 상품, 기간 옆에 두거나 따로 한 줄로 적습니다. 다른 혜택 옆에 붙이면 그 혜택의 크기로 읽힙니다. 나쁜 예: 최대 20% 카드 받습니다. 첫 줄에는 보내는 곳이나 행사 이름을 씁니다. ${WHOLE_VERSIONS}판을 쓰되 판끼리 첫 줄과 낱말이 서로 달라야 합니다.`;
const WRITE_TITLE = '11. 제목도 판마다 새로 씁니다. 원문에 제목이 없어도 씁니다. 보내는 곳과 용건만 20자 안으로 적습니다. 예: 다온가구 봄 행사 안내';
const WRITE_AGAIN = '12. 「또 막힌 글」은 앞서 이렇게 새로 썼지만 다시 막힌 글입니다. 그 글들에 되풀이해 나온 낱말과 문장 모양을 피하고 더 크게 다르게 씁니다. 「버려진 판」은 괄호 안의 까닭으로 쓰지 못했습니다. 같은 까닭이 되풀이되지 않게 씁니다. 앞의 규칙은 그대로 지킵니다.';

const readRules = (lms: boolean) => [
  '회사가 고객에게 보낼 문자를 내보내기 전에 마지막으로 보는 사람입니다. 원문과, 같은 내용으로 새로 쓴 판들을 줍니다. 판마다 처음부터 끝까지 읽고 원문과 견줍니다.',
  '버릴 판은 셋입니다. 빠짐: 원문의 혜택, 금액, 조건, 받는 대상, 기한, 상품 이름, 행사 이름, 상호, 장소 가운데 하나라도 없어졌거나 흐려졌습니다. 보탬: 원문에 없던 약속, 조건, 대상, 효능이 생겼거나 더 좋은 조건으로 읽힙니다. 어색: 회사가 실제로 보내지 않을 말, 뜻이 바로 잡히지 않는 문장, 앞뒤가 맞지 않는 줄, 한 글에 섞인 말투가 있습니다.',
  '흠이 아닌 것도 있습니다. 줄을 합치거나 순서를 바꾼 것, 인사를 넣은 것, 「놓치지 마세요」, 「지금 바로」, 「깜짝」, 「특별한 혜택」처럼 분위기만 내는 말을 뺀 것, 「한정」을 「수량이 정해진」으로, 「종료」를 「까지 진행」으로 푼 것, 끝나는 날짜가 있어 「마지막 3일」이나 「D-3」을 뺀 것, 값이 같은 다른 표기, 짧은 문자에서 문장 끝을 끊은 것입니다.',
  ...(lms ? [] : ['할인율, 금액, 쿠폰의 표기를 원문보다 어색하게 억지로 바꾼 말은 흠입니다. 값이 같아도 「어색」으로 버립니다. 예: 최대 30% → 많게는 30%, 10,000원 쿠폰 → 쿠폰 10,000원. 「30%까지」는 괜찮습니다. 할인율이 다른 혜택 옆에 붙어 그 혜택의 크기로 읽히는 줄(예: 20%까지 카드 결제)과 상호와 지점 이름이 떨어진 글(예: 첫 줄 강남점 봄 행사, 둘째 줄 다온가구 12/3까지)도 버립니다.']),
  '출력은 JSON 하나입니다. 괜찮은 판은 "ok", 버릴 판은 까닭을 짧게 적습니다. 예: {"1": "ok", "2": "빠짐: 5만원 이상 조건"}. 조금이라도 걸리면 버립니다. 다른 말은 쓰지 않습니다.',
].join('\n');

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
 * 글 전체를 새로 쓴 판들(보내도 되는 것만 · 쓴 차례대로) — spent = 앞서 새로 썼지만 막힌 글.
 *   null = AI 가 답하지 않아 한 판도 가리지 못했다(「써 봤는데 쓸 판이 없다」 = 빈 목록과 다르다). dropped = 버린 판과 까닭(미리 보기 · 시험이 본다 · 로그에 남기지 않는다).
 */
export async function fixWhole(who: FixWho, i: { text: FixText; env: FixEnv; spent?: ReadonlyArray<FixText> }): Promise<{ texts: FixText[]; dropped: Array<{ text: string; why: string }> } | null> {
  const { text, env, spent = [] } = i; const { inner, wrap } = openBody(text.body); const m = urlMask(env); const titled = env.lms;
  const show = (t: FixText) => `${t.subject.trim() ? `제목: ${m.hide(t.subject)}\n` : ''}${m.hide(openBody(t.body).inner)}`;
  const room = env.lms ? null : SMS_MAX_BYTES - (eucKrByteLength(assembleFix(text, env).body) - eucKrByteLength(m.hide(inner)));
  const format = `판 번호마다 글을 담은 JSON 하나만 출력한다. 줄바꿈은 \\n 으로 적는다. 예: ${titled ? '{"1": {"title": "제목", "body": "글"}, "2": {"title": "제목", "body": "글"}}' : '{"1": {"body": "글"}, "2": {"body": "글"}}'}`;
  const texts: FixText[] = []; const dropped: Array<{ text: string; why: string }> = []; let heard = false;
  for (let n = 0; n < WHOLE_TRIES && texts.length < WHOLE_ENOUGH; n++) {
    const again = spent.length + dropped.length > 0;
    const { system } = await composeVoicePrompt({
      companyId: who.companyId, brandUserId: who.userId, producer: 'spam-fix-words', mode: 'rewrite', kind: resolveCopyIntent({ isAd: env.ad }).kind,
      basePrompt: [WRITE_RULES, room === null ? WRITE_LONG : WRITE_SHORT(room), ...(titled ? [WRITE_TITLE] : []), ...(again ? [WRITE_AGAIN] : []), '', `[출력] ${format}`].join('\n'), outputFormat: `[출력 다시 확인] ${format}`,
    });
    const got = await ask(who, system, [`== 원문\n${show(text)}`, ...spent.map((t) => `== 또 막힌 글\n${show(t)}`), ...dropped.map((d) => `== 버려진 판 (${d.why})\n${d.text}`)].join('\n\n'));
    if (!got) continue;
    const seen = new Set([text, ...spent, ...texts].map((t) => bare(t.body)));   // 폰의 보고는 본문으로 알아본다 → 본문이 같은 글은 하나만(제목만 다른 글도)
    const fresh = Array.from({ length: WHOLE_VERSIONS }, (_x, k) => got[String(k + 1)]).flatMap((x: any): FixText[] => {
      if (typeof x?.body !== 'string' || !x.body.trim()) return [];
      const body = m.show(x.body.replace(/\r\n?/g, '\n').trim(), inner); const next: FixText = { subject: titled ? String(x.title ?? '').trim() : '', body: body === null ? '' : wrap(body) };
      const why = body === null ? '주소가 빠지거나 순서가 바뀜' : wholeUnfit(text, next, env) || (seen.has(bare(next.body)) ? '앞의 글과 같음' : '');
      if (why) { dropped.push({ text: x.body, why }); return []; }
      seen.add(bare(next.body));
      return [next];
    });
    if (fresh.length === 0) { heard = true; continue; }
    const said = await ask(who, readRules(env.lms), [`== 원문\n${show(text)}`, ...fresh.map((t, k) => `== ${k + 1}판\n${show(t)}`)].join('\n\n'));
    if (!said) continue;
    heard = true;
    fresh.forEach((t, k) => { const v = said[String(k + 1)]; if (v === 'ok') texts.push(t); else dropped.push({ text: show(t), why: typeof v === 'string' ? v : '읽지 못함' }); });
  }
  return heard ? { texts, dropped } : null;
}
