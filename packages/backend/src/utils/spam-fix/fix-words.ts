/**
 * fix-words.ts — 스팸 문안 고치기의 「바꿀 말」 CT (★2026-12-22 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §4-5 · §4-6)
 *
 * AI 는 막는 부분 자리에 들어갈 글자만 고른다. 줄의 나머지는 코드가 원래 글자 그대로 붙인다 → 다른 말이 바뀔 길이 없다.
 * 후보는 keepsMeaning(글자 검사) → sameMeaning(AI 뜻 확인)을 지난 것만 쓴다. 기억으로 만든 후보도 같은 검사를 지난다.
 * ⛔ 주소는 AI 에 보내지 않는다(가림) · 막는 부분이 주소면 이 파일을 부르지 않는다(짧은 주소 = fix-run).
 * 과금 0 · 원가 기록만(ai_call_log · SPAM_FIX_AI_SOURCE).
 */
import { checkRefined, extractAnchors, callRefineModel } from '../agency-send-refine';
import { composeVoicePrompt } from '../brand-voice-prompt';
import { resolveCopyIntent } from '../copy-content-type';
import { recordAiCall } from '../ai-rate-limit';
import { extractJsonFromAiText } from '../ai-json';
import { cleanSmsTextAll } from '../message-sanitizer';
import { eucKrByteLength, smsRowOverLimit } from '../message-byte';
import { FIX_URL_RE, assembleFix, changedLines, fixExpr, glueVars, putWord, withJosa, type FixEnv, type FixText, type FixWordAsk } from './fix-plan';

export const SPAM_FIX_AI_SOURCE = 'spam-fix-words';
type CallModel = (system: string, user: string) => Promise<{ text: string; inputTokens: number; outputTokens: number }>;
export interface FixWho { companyId: string; userId: string; callModel?: CallModel }

/** 뜻 묶음(§4-6 2) — 바꾼 줄은 바꾸기 전 줄과 같은 묶음을 가져야 한다(사라져도 · 생겨도 버린다) */
const MEANING_GROUPS: readonly RegExp[] = [
  /무료|공짜/, /할인(?!권)|세일|특가/, /증정|사은품|선물/, /쿠폰|할인권/, /적립|포인트|마일리지/, /혜택|특전|우대|이벤트|행사|프로모션/,
  /한정|선착순/, /대상|전용|회원|신규|첫\s?구매/, /제외|미포함|불가/, /까지|마감|종료/,
];
const sameGroups = (a: string, b: string) => MEANING_GROUPS.every((g) => g.test(a) === g.test(b));
const whole = (t: FixText) => `${t.subject}\n${t.body}`;

/** 글자 검사 — 바꾼 글이 원래 글의 약속(날짜 · 금액 · 번호 · 주소 · 자리 · 혜택 · 뜻 묶음)을 지키고 그대로 보낼 수 있는가 */
export function keepsMeaning(before: FixText, after: FixText, env: FixEnv): boolean {
  if (after.body.split('\n').length !== before.body.split('\n').length || after.subject.includes('\n')) return false;
  if (cleanSmsTextAll(whole(after)) !== whole(after)) return false;
  if (!env.lms && smsRowOverLimit('S', assembleFix(after, env).body)) return false;
  if (!checkRefined(whole(before), whole(after)).ok) return false;
  if (Object.keys(env.sample ?? {}).some((k) => whole(before).split(k).length !== whole(after).split(k).length)) return false;   // 쓴 칸은 있던 만큼 글자 그대로
  const had = extractAnchors(whole(before));
  if ([...extractAnchors(whole(after))].some((x) => !had.has(x))) return false;
  return changedLines(before, after).every((l) => l.after.trim() !== '' && sameGroups(l.before, l.after));
}

const URLS_RE = new RegExp(FIX_URL_RE.source, 'gu');
/** 주소 가림 하나(AI 에는 가림만) — 같은 주소 = 같은 번호 · show = 돌아온 후보의 가림이 바꿀 자리와 순서까지 같을 때만 원래 주소로(없어짐 · 뒤바뀜 · 새 주소 = null = 버린다) */
export const urlMask = (env: Pick<FixEnv, 'sample'>) => {
  const urls: string[] = [];
  const hide = (t: string) => {
    let out = ''; let at = 0;
    for (const m of glueVars(t, env).matchAll(URLS_RE)) {
      const end = m.index! + m[0].length; const u = t.slice(m.index!, end);
      out += `${t.slice(at, m.index!)}(주소${(urls.indexOf(u) + 1) || urls.push(u)})`; at = end;
    }
    return out + t.slice(at);
  };
  const slots = (t: string) => (hide(t).match(/\(주소\d*\)/g) ?? []).join();
  return { hide, show: (c: string, target: string) => (slots(c) === slots(target) ? c.replace(/\(주소(\d+)\)/g, (_m, n) => urls[Number(n) - 1]) : null) };
};

async function ask(who: FixWho, system: string, user: string): Promise<any | null> {
  try {
    const r = await (who.callModel ?? callRefineModel)(system, user);
    await recordAiCall({ companyId: who.companyId, source: SPAM_FIX_AI_SOURCE, modelType: 'sonnet', inputTokens: r.inputTokens, outputTokens: r.outputTokens, costWon: 0 });
    return extractJsonFromAiText(r.text);
  } catch (e: any) {
    await recordAiCall({ companyId: who.companyId, source: SPAM_FIX_AI_SOURCE, modelType: 'sonnet', success: false }).catch(() => null);
    console.warn('[spam-fix] 바꿀 말 AI 실패:', e?.message || e);
    return null;
  }
}

const SAME_RULES = [
  '문자 문안에서 줄 하나를 바꾸기 전과 바꾼 뒤로 나란히 줍니다. 두 줄이 받는 사람에게 같은 약속을 하는지 봅니다.',
  '혜택의 종류와 크기, 받는 대상, 조건, 기한, 하라는 일이 모두 같으면 true 입니다. 하나라도 달라지거나, 뜻이 흐려지거나, 말이 어색해 알아듣기 어려우면 false 입니다. 확실하지 않아도 false 입니다.',
  '(주소1)은 가린 인터넷 주소입니다. 번호가 다르면 서로 다른 곳으로 가는 주소입니다.',
  '출력은 JSON 하나입니다. 예: {"1": true, "2": false}. 다른 말은 쓰지 않습니다.',
].join('\n');
/** 뜻 확인(AI) — 짝마다 「같다」만 참 · 장애 · 모르겠다 = 거짓 */
export async function sameMeaning(who: FixWho, pairs: ReadonlyArray<{ before: string; after: string }>, env: FixEnv): Promise<boolean[]> {
  if (pairs.length === 0) return [];
  const got = await ask(who, SAME_RULES, pairs.map((p, i) => { const m = urlMask(env); return `[${i + 1}]\n앞: ${m.hide(p.before)}\n뒤: ${m.hide(p.after)}`; }).join('\n\n'));
  return pairs.map((_p, i) => got?.[String(i + 1)] === true);
}

/** 바꾼 글 전체가 뜻을 지키는가(기억으로 만든 글) */
export async function keepsWhole(who: FixWho, before: FixText, after: FixText, env: FixEnv): Promise<boolean> {
  return keepsMeaning(before, after, env) && (await sameMeaning(who, changedLines(before, after), env)).every(Boolean);
}

const WORD_RULES = [
  '당신은 문자 문안에서 통신사 스팸필터가 막은 말을 다른 말로 바꾸는 사람입니다.',
  '줄마다 막힌 자리를 【 】로 표시해 줍니다. 그 자리에 대신 들어갈 글자만 고릅니다. 줄의 나머지는 그대로 있으므로 앞뒤 말과 자연스럽게 이어져야 합니다.',
  '1. 뜻이 같아야 합니다. 혜택의 종류와 크기, 받는 대상, 조건, 기한을 바꾸지 않습니다. 더 좋게도, 덜하게도 쓰지 않습니다.',
  '2. 막힌 자리에 있던 숫자, 날짜, 금액, 퍼센트로 감싼 낱말(예: %이름%)은 글자 그대로 넣습니다. (주소1)처럼 가린 자리도 있던 만큼, 있던 순서대로 넣습니다.',
  '3. 띄어쓰기를 벌리거나, 특수문자를 끼우거나, 자음과 모음을 쪼개서 막힌 말을 숨기지 않습니다. 정상적인 다른 낱말로 바꿉니다.',
  '4. 이미 막힌 말과 피할 말은 쓰지 않습니다. 후보끼리도 서로 다른 낱말을 씁니다.',
  '5. 「쓸 수 있는 길이」가 적힌 자리는 그 바이트 안으로 씁니다. 한글과 전각 글자는 2바이트, 영문, 숫자, 띄어쓰기, 문장부호는 1바이트입니다. 넘긴 후보는 버려집니다.',
].join('\n');
/** 후보를 넉넉히 받는 수(검사에서 떨어질 몫) */
const SPARE = 3;

/**
 * 막는 부분마다 바꿀 말(뜻을 지키는 것만 · per 개까지) — 통한 적 있는 바꿈이 첫 후보 · 막힌 적 있는 바꿈은 뺀다.
 *   장애 · 후보 0 = 빈 목록(부르는 쪽이 한 번으로 센다).
 */
export async function fixWords(who: FixWho, i: {
  text: FixText; env: FixEnv; asks: ReadonlyArray<FixWordAsk>; per: number;
  /** 이 번호의 기억 — 통한 바꿈 · 막힌 바꿈(「말|바꾼 말」) · 혼자 막힌 말 */
  swaps: ReadonlyArray<{ expr: string; to: string }>; dead: ReadonlySet<string>; blocked: ReadonlyArray<string>;
}): Promise<Record<number, string[]>> {
  const out: Record<number, string[]> = Object.fromEntries(i.asks.map((a) => [a.cause, []]));
  const masks = i.asks.map(() => urlMask(i.env));
  const avoid = i.blocked.filter((x) => !FIX_URL_RE.test(x)).slice(0, 20);
  const user = i.asks.map((a, n) => {
    const [head, shown, tail] = [a.line.slice(0, a.from), a.target, a.line.slice(a.to)].map(masks[n].hide);
    const now = eucKrByteLength(shown);   // 가린 주소는 가린 글자로 센다(AI 가 보는 글자와 같은 자)
    return [
      `[${n + 1}] ${head}【${shown}】${tail}`,
      ...(a.room === undefined ? [] : [`쓸 수 있는 길이: ${a.room - eucKrByteLength(a.target) + now}바이트(지금 ${now}바이트)`]),
      ...(a.tried.length > 0 ? [`이미 막힌 말: ${a.tried.map(masks[n].hide).join(', ')}`] : []),
    ].join('\n');
  }).join('\n\n') + (avoid.length > 0 ? `\n\n피할 말: ${avoid.join(', ')}` : '');
  const { system } = await composeVoicePrompt({
    companyId: who.companyId, brandUserId: who.userId, producer: 'spam-fix-words', mode: 'rewrite', kind: resolveCopyIntent({ isAd: i.env.ad }).kind,
    basePrompt: WORD_RULES, outputFormat: `[출력 다시 확인] 줄 번호마다 후보 ${i.per + SPARE}개를 담은 JSON 하나만 출력한다. 예: {"1": ["후보", "후보"]}`,
  });
  const got = await ask(who, system, user);
  const list = i.asks.map((a, n) => {
    const e = fixExpr(a.target);
    const known = i.swaps.filter((s) => e && s.expr === e).map((s) => withJosa(a.target, s.to));
    const fresh = (Array.isArray(got?.[String(n + 1)]) ? got[String(n + 1)] : []).filter((x: unknown): x is string => typeof x === 'string').flatMap((x: string) => masks[n].show(x.trim(), a.target) ?? []);
    return [...new Set([...known, ...fresh])].filter((c) => c && c !== a.target && !a.tried.includes(c) && !i.dead.has(`${e}|${fixExpr(c)}`) && !/[【】\n]/.test(c)
      && keepsMeaning(i.text, putWord(i.text, a, c), i.env)).slice(0, i.per + SPARE).map((c) => ({ a, c, line: a.line.slice(0, a.from) + c + a.line.slice(a.to) }));
  }).flat();
  const ok = await sameMeaning(who, list.map((x) => ({ before: x.a.line, after: x.line })), i.env);
  list.forEach((x, n) => { if (ok[n] && out[x.a.cause].length < i.per) out[x.a.cause].push(x.c); });
  return out;
}
