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
import { FIX_URL_RE, FIX_URLS_RE, assembleFix, changedLines, fixExpr, glueVars, putWord, withJosa, type FixEnv, type FixFound, type FixText, type FixWordAsk } from './fix-plan';

export const SPAM_FIX_AI_SOURCE = 'spam-fix-words';
type CallModel = (system: string, user: string, opts?: { thinking?: boolean; maxTokens?: number }) => Promise<{ text: string; inputTokens: number; outputTokens: number }>;
export interface FixWho { companyId: string; userId: string; callModel?: CallModel }

/**
 * 뜻 묶음(§4-6 2 · ★1226 §16) — 혜택 말 = 없던 것이 생기면 버린다 · 사라진 것은 같은 뜻으로 풀어 썼는지(「추가 증정!」 → 「함께 드려요」) AI 뜻 확인이 정한다.
 *   조건 말(누구 · 언제까지 · 무엇은 빼고)은 사라져도 · 생겨도 버린다. ⛔ 그래서 keepsMeaning 만으로 후보를 쓰지 않는다(늘 sameMeaning 과 함께).
 */
const BENEFIT_GROUPS: readonly RegExp[] = [/무료|공짜/, /할인(?!권)|세일|특가/, /증정|사은품|선물/, /쿠폰|할인권/, /적립|포인트|마일리지/, /혜택|특전|우대|이벤트|행사|프로모션/];
const TERM_GROUPS: readonly RegExp[] = [/한정|선착순/, /대상|전용|회원|신규|첫\s?구매/, /제외|미포함|불가/, /(?<!%|퍼센트)까지|마감|종료|끝나|끝납/];   // 「60%까지」는 기한이 아니다
const sameGroups = (a: string, b: string) => TERM_GROUPS.every((g) => g.test(a) === g.test(b)) && BENEFIT_GROUPS.every((g) => g.test(a) || !g.test(b));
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

/** 답 몫 — 1,200 이면 두 번째 물음이 후보를 적자마자 잘린다(★1226 운영 실측 1,462 · 1,697 토큰) · 상한일 뿐 더 쓰게 하지 않는다 */
const ANSWER_TOKENS = 16_000;
async function ask(who: FixWho, system: string, user: string, thinking = false): Promise<any | null> {
  try {
    const r = await (who.callModel ?? callRefineModel)(system, user, { thinking, maxTokens: ANSWER_TOKENS });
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
  '혜택의 종류와 크기, 받는 대상, 조건, 기한, 하라는 일이 모두 같으면 true 입니다. 하나라도 달라지거나, 뜻이 흐려지거나, 말이 어색해 알아듣기 어려우면 false 입니다. 확실하지 않아도 false 입니다. 문자는 짧게 줄여 쓰므로 조사나 「합니다」가 빠진 것은 흠이 아닙니다. 값이 같은 표기(22만원과 220,000원, 2+2와 2개 사면 2개 더)는 같은 것입니다.',
  '(주소1)은 가린 인터넷 주소입니다. 번호가 다르면 서로 다른 곳으로 가는 주소입니다.',
  '출력은 JSON 하나입니다. 예: {"1": true, "2": false}. 다른 말은 쓰지 않습니다.',
].join('\n');
/** 뜻 확인(AI) — 짝마다 「같다」만 참 · 모르겠다 = 거짓 · 답하지 않음 = null */
export async function sameMeaning(who: FixWho, pairs: ReadonlyArray<{ before: string; after: string }>, env: FixEnv): Promise<boolean[] | null> {
  if (pairs.length === 0) return [];
  const got = await ask(who, SAME_RULES, pairs.map((p, i) => { const m = urlMask(env); return `[${i + 1}]\n앞: ${m.hide(p.before)}\n뒤: ${m.hide(p.after)}`; }).join('\n\n'));
  return got && pairs.map((_p, i) => got[String(i + 1)] === true);
}

/** 바꾼 글 전체가 뜻을 지키는가(기억으로 만든 글) */
export async function keepsWhole(who: FixWho, before: FixText, after: FixText, env: FixEnv): Promise<boolean> {
  return keepsMeaning(before, after, env) && !!(await sameMeaning(who, changedLines(before, after), env))?.every(Boolean);
}

const WORD_RULES = [
  '당신은 문자 문안에서 통신사 스팸필터가 막은 말을 다른 말로 바꾸는 사람입니다.',
  '줄마다 막힌 자리를 【 】로 표시해 줍니다. 그 자리에 대신 들어갈 글자만 고릅니다. 줄의 나머지는 그대로 있으므로 앞뒤 말과 자연스럽게 이어져야 합니다.',
  '1. 뜻이 같아야 합니다. 혜택의 종류와 크기, 받는 대상, 조건, 기한을 바꾸지 않습니다. 더 좋게도, 덜하게도 쓰지 않습니다.',
  '2. 막힌 자리의 말이 모두 막힌 것은 아닙니다. 상호, 상품 이름, 행사 이름은 글자 그대로 두고 나머지 말만 바꾸거나 줄인 후보를 먼저 냅니다. 예: 【다온카드 결제 가능】 → 다온카드 결제 OK, 다온카드로 결제, 다온카드 받아요. 이름을 줄이거나 넓은 말로 바꾸면(다온카드 → 카드) 뜻이 달라집니다.',
  '3. 날짜, 시각, 전화번호, 퍼센트로 감싼 낱말(예: %이름%)은 글자 그대로 넣습니다. 금액, 할인율, 「2+2」 같은 숫자는 값이 같아야 하고, 막힌 자리에 들었으면 표기를 바꾼 후보도 냅니다. 예: 22만원 → 220,000원, 30% → 30퍼센트, 2+2 → 2개 사면 2개 더. (주소1)처럼 가린 자리도 있던 만큼, 있던 순서대로 넣습니다.',
  '4. 띄어쓰기를 벌리거나, 특수문자를 끼우거나, 자음과 모음을 쪼개서 막힌 말을 숨기지 않습니다. 정상적인 다른 낱말로 바꿉니다.',
  '5. 이미 막힌 말과 피할 말은 쓰지 않습니다. 후보끼리도 서로 다른 낱말을 씁니다. 대소문자, 띄어쓰기, 문장부호만 다르면 같은 후보입니다. 「쓸 수 없던 후보」는 괄호 안의 까닭으로 버려졌습니다. 같은 까닭이 되풀이되지 않게 고쳐 냅니다.',
  '6. 「쓸 수 있는 길이」가 적힌 자리는 반드시 그 안으로 씁니다. 한글과 전각 글자는 2바이트, 영문, 숫자, 띄어쓰기, 문장부호는 1바이트입니다. 넘긴 후보는 버려지므로 짧은 후보부터 냅니다.',
].join('\n');
/** 넓게 고치기(§16) — 줄마다 약하게 → 세게(앞의 것이 통하면 덜 바뀐 글이 남는다) */
const WIDE_RULE = '7. 이번에는 글의 모든 줄을 차례로 줍니다. 어느 말이 막혔는지 가려내지 못했으므로 줄마다 조금 바꾼 후보부터 많이 바꾼 후보 차례로 냅니다. 마지막 후보는 뜻만 남기고 낱말과 문장 모양을 모두 바꿉니다. 혜택, 단독, 한정, 증정, 최대, 놓치지 마세요처럼 광고에 흔한 말은 같은 뜻의 평범한 말로 풀어 씁니다. 느낌표와 꾸밈 기호는 줄입니다. 대괄호로 묶은 상호는 묶은 채로 둡니다. 이어서 읽었을 때 한 사람이 쓴 글처럼 자연스러워야 합니다.';
/** 막는 부분마다 받는 후보 수 — 검사에서 떨어질 몫까지 넉넉히(★1226 실측 = 여섯을 받으면 거의 다 길이로 떨어졌다) · 자리가 많으면 답이 잘리지 않게 나눈다 */
const askCount = (per: number, asks: number) => Math.max(per + 3, Math.min(12, Math.floor(48 / asks)));

/** 같은 말인가 — 대소문자 · 띄어쓰기 · 문장부호만 다르면 같은 말 = 한 번만 보낸다 */
const bare = (c: string) => c.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const hasWord = (list: readonly string[], c: string) => list.some((x) => bare(x) === bare(c));

/**
 * 막는 부분마다 바꿀 말(뜻을 지키는 것만 · 부분마다 per 개까지) + 떨어진 후보(까닭) — 통한 적 있는 바꿈이 첫 후보 · 막힌 적 있는 바꿈은 뺀다.
 *   null = AI 가 답하지 않아 아무것도 가리지 못했다(「찾아 봤는데 없다」와 다르다).
 */
export async function fixWords(who: FixWho, i: {
  text: FixText; env: FixEnv; asks: ReadonlyArray<FixWordAsk>;
  /** 넓게 고치기 = 줄마다 하나 · from = 그 줄들이 든 글 · was = 뜻을 견줄 글 */
  wide?: { from: FixText; was: FixText };
  /** 이 번호의 기억 — 통한 바꿈 · 막힌 바꿈(「말|바꾼 말」) · 혼자 막힌 말 */
  swaps: ReadonlyArray<{ expr: string; to: string }>; dead: ReadonlySet<string>; blocked: ReadonlyArray<string>;
}): Promise<FixFound> {
  const base = i.wide?.from ?? i.text; const masks = i.asks.map(() => urlMask(i.env)); const count = i.wide ? i.asks[0].per : askCount(Math.max(...i.asks.map((a) => a.per)), i.asks.length);
  const avoid = i.blocked.filter((x) => !FIX_URL_RE.test(x)).slice(0, 20);
  const user = i.asks.map((a, n) => {
    const [head, shown, tail] = [a.line.slice(0, a.from), a.target, a.line.slice(a.to)].map(masks[n].hide);
    const now = eucKrByteLength(shown);   // 가린 주소는 가린 글자로 센다(AI 가 보는 글자와 같은 자)
    const room = a.room === undefined ? null : a.room - eucKrByteLength(a.target) + now;
    return [
      `[${n + 1}] ${head}【${shown}】${tail}`,
      ...(room === null ? [] : [`쓸 수 있는 길이: ${room}바이트(한글만 쓰면 ${Math.floor(room / 2)}자까지 · 지금 ${now}바이트)`]),
      ...(a.tried.length > 0 ? [`이미 막힌 말: ${a.tried.map(masks[n].hide).join(', ')}`] : []),
      ...(a.missed.length > 0 ? [`쓸 수 없던 후보: ${a.missed.map(masks[n].hide).join(', ')}`] : []),
    ].join('\n');
  }).join('\n\n') + (avoid.length > 0 ? `\n\n피할 말: ${avoid.join(', ')}` : '');
  const format = `줄 번호마다 후보 ${count}개를 담은 JSON 하나만 출력한다. 예: {"1": ["후보", "후보"]}`;
  const { system } = await composeVoicePrompt({
    companyId: who.companyId, brandUserId: who.userId, producer: 'spam-fix-words', mode: 'rewrite', kind: resolveCopyIntent({ isAd: i.env.ad }).kind,
    basePrompt: `${WORD_RULES}${i.wide ? `\n${WIDE_RULE}` : ''}\n\n[출력] ${format}`, outputFormat: `[출력 다시 확인] ${format}`,   // 뒤의 것은 목소리를 배운 회사에만 붙는다 → 꼴은 앞에도 적는다
  });
  const got = await ask(who, system, user, true);   // 생각하기 = 길이를 세어 본다(★1226 운영 실측 · 넘긴 후보 끔 60개 중 12 → 켬 96개 중 1)
  const out: NonNullable<FixFound> = {};
  const list = i.asks.flatMap((a, n) => {
    const e = fixExpr(a.target);
    const known = i.swaps.filter((s) => e && s.expr === e).map((s) => withJosa(a.target, s.to));
    const mine = out[a.cause] = { cands: [] as string[], missed: [] as string[] };
    const fresh = (Array.isArray(got?.[String(n + 1)]) ? got[String(n + 1)] : []).filter((x: unknown): x is string => typeof x === 'string').slice(0, count)
      .flatMap((x: string) => { const c = masks[n].show(x.trim(), a.target); if (c === null) mine.missed.push(`${x.trim()} (가린 주소가 달라짐)`); return c ?? []; });
    /** 보내기 전에 떨어지는 까닭 — 빈 글자 = 지난다 */
    const why = (c: string): string => {
      const over = a.room === undefined ? 0 : eucKrByteLength(c) - a.room;
      if (hasWord(a.tried, c) || i.dead.has(`${e}|${fixExpr(c)}`)) return '이미 막힘';
      if (over > 0) return `${over}바이트 넘음`;
      return c === a.target || /[【】\n]/.test(c) || !keepsMeaning(base, putWord(base, a, c), i.env) ? '뜻이나 꼭 남길 글자가 달라짐' : '';
    };
    return [...new Set([...known, ...fresh])].filter(Boolean).filter((c) => { const no = why(c); if (no) mine.missed.push(`${c} (${no})`); return !no; })
      .map((c) => ({ mine, per: a.per, c, before: i.wide ? (a.field === 's' ? i.wide.was.subject : i.wide.was.body.split('\n')[a.row]) : a.line, after: a.line.slice(0, a.from) + c + a.line.slice(a.to) }));
  });
  const ok = await sameMeaning(who, list, i.env);
  if (!ok) return null;
  // 넓게 고치기 = 지난 것 전부(고르는 곳 = recordWords 하나 · 여기서 앞에서부터 자르면 가장 세게 바꾼 것이 빠진다)
  list.forEach((x, n) => {
    if (!ok[n]) x.mine.missed.push(`${x.c} (뜻이 달라짐)`);
    else if ((i.wide || x.mine.cands.length < x.per) && !hasWord(x.mine.cands, x.c)) x.mine.cands.push(x.c);
  });
  if (got) return out;
  const kept = Object.entries(out).filter(([, x]) => x.cands.length > 0);   // AI 가 답하지 않았다 = 기억에서 나온 후보만 쓴다 · 나머지는 찾아 본 것으로 세지 않는다
  return kept.length > 0 ? Object.fromEntries(kept) : null;
}
