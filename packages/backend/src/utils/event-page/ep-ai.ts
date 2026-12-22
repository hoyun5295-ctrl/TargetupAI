/**
 * ep-ai.ts — 행사 페이지 한 줄 읽기(★ 2026-12-21 C199 · 설계서 §6)
 *
 *   parseEpLineFacts = 한 줄에서 기간 · 행사 이름 · % 숫자를 뽑는다(순수 · AI 0)
 *     ⛔ 할인율은 추정하지 않는다 — % 숫자를 「한 줄에 적은 값」 단추로만 돌려준다(§6-1 · 설계 리뷰 2R ~ 10R).
 *   readEpLine       = AI 1회 = 템플릿 고르기만(0크레딧 · 문서 글을 바꾸지 않음 · 실패 = 업종 기본 셋)
 *     ⛔ AI 가 문구를 쓰지 않는다(§6-2 · AI 임의 혜택 0).
 */
import { callAIWithFallback } from '../../services/ai';
import { extractJsonFromAiText } from '../ai-json';
import { EP_TEMPLATES, EP_DEFAULT_PICKS } from './ep-catalog';
import { validDate } from './ep-doc';

export interface EpLineFactsFull { from: string | null; to: string | null; name: string | null; percents: number[] }

const pad = (n: number) => String(n).padStart(2, '0');

/** 오늘 기준 연도(지난 달이면 다음 해) */
function ymd(month: number, day: number, today: Date): string | null {
  const ty = today.getFullYear();
  const tm = today.getMonth() + 1;
  const y = month < tm ? ty + 1 : ty;
  return validDate(`${y}-${pad(month)}-${pad(day)}`);
}

export function parseEpLineFacts(line: unknown, today: Date = new Date()): EpLineFactsFull {
  const s = String(line ?? '').slice(0, 300);

  // % 숫자(1 ~ 90 · 나온 순서 · 겹침 제거)
  const percents: number[] = [];
  for (const m of s.matchAll(/(\d{1,3})\s*(?:%|퍼센트)/g)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 90 && !percents.includes(n)) percents.push(n);
  }

  // 날짜 낱말(뒤 글자로 방향을 본다)
  type D = { at: number; end: number; m: number; d: number };
  const dates: D[] = [];
  const re = /(\d{1,2})\s*월\s*(\d{1,2})\s*일|(?<![\d.])(\d{1,2})\s*[/.]\s*(\d{1,2})(?![\d%])|(?<![\d월])(\d{1,2})\s*일/g;
  for (const m of s.matchAll(re)) {
    const at = m.index ?? 0;
    const end = at + m[0].length;
    if (m[1]) dates.push({ at, end, m: Number(m[1]), d: Number(m[2]) });
    else if (m[3]) dates.push({ at, end, m: Number(m[3]), d: Number(m[4]) });
    else if (m[5] && dates.length) dates.push({ at, end, m: dates[dates.length - 1].m, d: Number(m[5]) });   // 「12월 10일부터 15일까지」
  }
  const after = (x: D) => s.slice(x.end, x.end + 4);
  const isStart = (x: D) => /^\s*(부터|에서|~|-|–)/.test(after(x));
  const isEnd = (x: D) => /^\s*까지/.test(after(x));
  let from: string | null = null;
  let to: string | null = null;
  const today0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (dates.length >= 2) {
    from = ymd(dates[0].m, dates[0].d, today0);
    to = ymd(dates[1].m, dates[1].d, today0);
  } else if (dates.length === 1) {
    const x = dates[0];
    const v = ymd(x.m, x.d, today0);
    if (isStart(x) && !isEnd(x)) from = v; else to = v;
  }
  if (from && to && to < from) { from = null; to = null; }

  // 행사 이름 = 첫 구절(`,` 앞)에 숫자 · % 가 없고 2 ~ 30자면 그대로
  const first = s.split(/[,，]/)[0].trim();
  const name = first.length >= 2 && first.length <= 30 && !/[\d%]/.test(first) ? first : null;

  return { from, to, name, percents };
}

/** AI 1회 = 템플릿 고르기만 · 목록 밖 id 버림 · 빈 답 · 실패 = 업종 기본 셋 */
export async function readEpLine(line: string, ctx: { companyId: string; biz: 'beauty' | 'fashion' | null }): Promise<string[]> {
  const fallback = EP_DEFAULT_PICKS[ctx.biz || 'beauty'];
  const list = EP_TEMPLATES.map((t) => `${t.id} | ${t.kind} | ${t.biz === 'beauty' ? '화장품' : '의류'}`).join('\n');
  const system = [
    '쇼핑몰 행사 페이지 템플릿을 고르는 일만 한다. 글을 쓰지 않는다.',
    '아래 목록에서 사용자의 한 줄 행사 설명에 가장 맞는 템플릿 id 를 세 개 고른다.',
    ctx.biz ? `회사 업종 = ${ctx.biz === 'beauty' ? '화장품' : '의류'}(같은 업종을 먼저).` : '',
    '답은 JSON 한 줄만: {"picks":["id","id","id"]}',
    '목록(id | 성격 | 업종):',
    list,
  ].filter(Boolean).join('\n');
  try {
    const raw = await callAIWithFallback({
      system, userMessage: String(line).slice(0, 300), maxTokens: 80, temperature: 0, companyId: ctx.companyId,
      source: 'event-page-read', noCache: true,
      charge: { kind: 'internal', why: '행사 페이지 템플릿 고르기(크레딧을 받지 않는다)' },
    });
    const picks: unknown = extractJsonFromAiText<{ picks?: unknown }>(String(raw || '')).picks;
    const ids = new Set(EP_TEMPLATES.map((t) => t.id));
    const out = Array.isArray(picks) ? [...new Set(picks.filter((x): x is string => typeof x === 'string' && ids.has(x)))].slice(0, 3) : [];
    for (const id of fallback) if (out.length < 3 && !out.includes(id)) out.push(id);
    return out;
  } catch {
    return fallback;
  }
}
