// replaces: spam-rewrite-wording-1126 · spam-diag-send-1124 · spam-rewrite-pure-1126 의 판 부분
/**
 * ★ 2026-12-22 C202 스팸 문안 고치기 — 순서 · 판정 · 주소 · 받는 사람 칸 · 배선 계약 (★2026-12-27 새 순서 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §20-1)
 *   가짜 통신사 = 「이 글을 막는가」를 정한 함수. 시작부터 끝까지 돌려 내놓은 글을 그 함수로 직접 확인한다(코드가 계산한 값을 되풀이하지 않는다). 글쓰기 = spam-fix-whole-1227.
 */
import { describe, it, expect, vi } from 'vitest';
import { getCreditCost } from '../ai-credit-calc';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

vi.mock('../../config/database', () => ({ default: { connect: vi.fn(), query: vi.fn() }, query: vi.fn(async () => ({ rows: [] })), mysqlQuery: vi.fn(), withTransaction: vi.fn() }));

import {
  FIX_MAX_SENT, FIX_MAX_TEXTS, FIX_SOURCE, FIX_URL_RE, assembleFix, bare, canShorten, fixEndText, fixPhase, fixTagOf, judgeFixCheck, judgeProbe, linkTarget, nextFixStep, recordAsk, recordCheck, recordTexts, roundSent,
  sameAsSent, shortLinksOf, startFixState, startText, urlOfWord, wordsOf, type FixEnv, type FixMark, type FixOwner, type FixProbeRow, type FixState, type FixText,
} from '../spam-fix/fix-plan';
import { urlMask } from '../spam-fix/fix-whole';
import { FIX_REFUSE_RE } from '../spam-fix/fix-run';
import { mergeSpamHeads, pickNextSpamTest } from '../spam-test-queue';
import { hasLiteralVar } from '../var-tokens';
import { DIRECT_VAR_MAP, buildAdMessageFront, replaceDirectVars, replaceVarsByFieldMeta } from '../../../../frontend/src/utils/formatDate';

const ALL = ['SKT', 'KT', 'LGU'];
type Blocks = (text: string, carrier: string) => boolean;
const has = (...w: string[]) => (t: string) => w.every((x) => t.includes(x));
const only = (c: string, f: (t: string) => boolean): Blocks => (t, x) => x === c && f(t);
const SRC: FixText = { subject: '겨울 혜택', body: '겨울 혜택 안내\n전 품목 30% 할인\nhttps://a.example/x' };
const V = (n: number, x = ''): FixText => ({ subject: `새 제목 ${n}`, body: `새 글 ${n}${x}\n30% 할인\nhttps://a.example/x` });

interface Opt {
  owner?: FixOwner; carriers?: string[]; links?: 'yes' | 'ask'; /** 주소 물음의 답(거짓 = 그대로) */ link?: boolean;
  /** AI 가 쓴 글(몇 번째 물음 · 알려 준 글) · null = 답 없음 */ write?: (n: number, spent: FixText[]) => FixText[] | null;
  /** 답을 못 받는 확인(차례마다) */ check?: Array<'no_reply' | 'failed' | null>; /** 그 통신사의 폰이 꺼져 있다(보고 0 · 확인 문자에도 답 없음) */ dead?: string; /** 통신사가 받지 않는다 */ lost?: string;
}
/** 가짜 통신사로 끝까지 — 돌려줌 = 끝 · 문자 수 · 걸음 · 기다린 횟수(확인 하나 · 묶음 하나 = 한 번) */
function run(source: FixText, block: Blocks, o: Opt = {}, env: Partial<FixEnv> = {}) {
  const E: FixEnv = { ad: true, lms: true, opt080: '080-000-0000', sample: null, ...env };
  let s = startFixState({ owner: o.owner ?? 'card', all: ALL, carriers: o.carriers ?? [], source, env: E, links: o.links });
  const got: Record<string, FixMark> = {}; const steps: string[] = []; const errors = [...(o.check ?? [])]; const full = new Set<string>(); let sent = 0; let asked = 0; let waits = 0;
  const say = (t: FixText, c: string): FixMark => { const x = assembleFix(t, E); return c === o.lost ? 'lost' : c === o.dead || block(`${x.subject}\n${x.body}`, c) ? 'blocked' : 'pass'; };
  const writer = o.write ?? ((n: number) => [1, 2, 3, 4].map((k) => V(n * 10 + k)));
  for (let i = 0; i < 40 && !s.end; i++) {
    const { state, step, write } = nextFixStep(s, got);
    s = state; steps.push(step.do);
    expect(['source', 'write', 'try', 'rest']).toContain(s.end ? 'try' : fixPhase(s, got));
    if (write) { asked += 1; s = recordTexts(s, writer(asked, s.texts)); }
    if (step.do === 'ask') s = recordAsk(s, o.link === false ? null : Object.fromEntries(step.urls.map((u) => [u, 'https://hlj.kr/a1b2c3'])), () => true);
    if (step.do === 'wait') {   // 확인 문자의 답 — 폰이 살아 있으면 막힘 · 꺼져 있으면 단말 고장
      const d = Object.keys(got).filter((k) => got[k] === 'doubt'); expect(d.length).toBeGreaterThan(0);
      for (const k of d) got[k] = k.endsWith(`|${o.dead}`) ? 'lost' : 'blocked';
    }
    if (step.do === 'check') {
      waits += 1; sent += step.carriers.length; const err = errors.shift(); const t = step.text === FIX_SOURCE ? s.source : s.texts[step.text];
      expect({ body: step.body, subject: step.subject }).toEqual(assembleFix(t, E));
      for (const c of step.carriers) { const m = err ? 'lost' : say(t, c); got[`${step.text}|${c}`] = m === 'blocked' ? 'doubt' : m; }   // 검사가 막 닫힌 때 = 확인 중
      s = recordCheck(s, step, err ? { error: err } : step.carriers.some((c) => got[`${step.text}|${c}`] === 'lost') ? { error: 'no_reply' } : {});
    }
    if (step.do === 'send') {
      waits += 1; sent += step.at.length * step.to.length; s = roundSent(s, step);
      for (const n of step.at) for (const c of step.to) { expect(got[`${n}|${c}`], '같은 글을 같은 통신사에 다시').toBeUndefined(); got[`${n}|${c}`] = say(s.texts[n], c); }
    }
    for (const n of s.texts.keys()) if (ALL.every((c) => got[`${n}|${c}`] === 'pass')) full.add(s.texts[n].body);
  }
  expect(s.end).not.toBeNull();
  expect(sent).toBeLessThanOrEqual(FIX_MAX_SENT);
  expect(s.rounds.flatMap((x) => x.at).length).toBeLessThanOrEqual(FIX_MAX_TEXTS);
  if (s.end!.kind === 'found') { const t = s.texts[s.end!.text!]; expect(full.has(t.body)).toBe(true); expect(ALL.some((c) => say(t, c) !== 'pass')).toBe(false); }
  return { s, end: s.end!, sent, steps, asked, waits };
}

describe('순서 — 새로 쓴 글을 한 통씩 보내다가 도착하면 멈추고, 그 글을 나머지 통신사에 확인한다(★1227 Harold 「너무 많은 문자를 소모하지 않고 효율적으로」)', () => {
  const KT0 = (): FixState => startFixState({ owner: 'card', all: ALL, carriers: ['KT'], source: SRC, env: { ad: true, lms: true, opt080: '', sample: null } });
  const KT1 = (): FixState => recordTexts(KT0(), [V(1), V(2), V(3), V(4)]);
  it('첫 글이 도착하면 새 글에 쓰는 문자는 세 통 — 원문 셋 + 하나 + 나머지 둘 · 원문을 기다리는 동안 새 글을 써 둔다', () => {
    expect(run(SRC, only('KT', has('혜택')))).toMatchObject({ end: { kind: 'found', text: 0 }, sent: 3 + 1 + 2, waits: 3, asked: 1, steps: ['check', 'send', 'check', 'end'] });
  });
  it('원문이 세 통신사에 도착하면 거기서 끝 — 세 통', () => {
    expect(run(SRC, () => false)).toMatchObject({ end: { kind: 'as_is' }, sent: 3, waits: 1 });
  });
  it('막히면 다음 글을 한 통씩 — 셋째에서 도착해도 여덟 통 · 써 둔 글이 남아 있으면 다시 쓰지 않는다', () => {
    const r = run(SRC, only('KT', (t) => !t.includes('새 글 13')));
    expect(r).toMatchObject({ end: { kind: 'found', text: 2 }, sent: 3 + 3 + 2, asked: 1 }); expect(r.s.rounds.map((x) => x.at)).toEqual([[0], [1], [2]]);
  });
  it('써 둔 글이 모자라면 막힌 글을 알려 주고 다시 쓴다', () => {
    const told: number[] = [];
    const r = run(SRC, only('KT', (t) => !t.includes('새 글 21')), { write: (n, spent) => { told.push(spent.length); return [V(n * 10 + 1)]; } });
    expect(r).toMatchObject({ end: { kind: 'found', text: 1 }, sent: 7, asked: 2 }); expect(told).toEqual([0, 1]);
  });
  it('세 글이 모두 막히면 못 찾음 — 여섯 통에서 멈춘다 · 까닭을 지어내지 않는다', () => {
    const r = run(SRC, only('KT', () => true));
    expect(r).toMatchObject({ end: { kind: 'not_found', carriers: ['KT'], tried: 3 }, sent: 6 });
    expect(fixEndText(r.end)).toBe('도착하는 글을 찾지 못했어요. 다르게 쓴 글 3개를 보내 봤지만 KT에서 막혔어요.');
  });
  it('통신사 둘 · 셋이 막아도 여덟 통 안 — 나머지 통신사 확인의 몫을 남기고 보낸다', () => {
    const two: Blocks = (t, c) => c !== 'SKT' && t.includes('혜택'); const three: Blocks = (t) => t.includes('혜택');
    expect(run(SRC, two)).toMatchObject({ end: { kind: 'found' }, sent: 3 + 2 + 1 });
    expect(run(SRC, three)).toMatchObject({ end: { kind: 'found' }, sent: 3 + 3 });
  });
  it('묻지 않던 통신사가 새 글을 막으면 그 통신사를 말한다 · 문자가 남았으면 다음 글로', () => {
    const b: Blocks = (t, c) => (c === 'KT' && t.includes('혜택')) || (c === 'LGU' && t.includes('새 글 11'));
    expect(run(SRC, b)).toMatchObject({ end: { kind: 'not_found', carriers: ['LGU'], tried: 1 }, sent: 6 });
    expect(run(SRC, b, { carriers: ['KT'] })).toMatchObject({ end: { kind: 'found', text: 1 }, sent: 6 });
  });
  it('짧게 줄인 글은 마지막 한 번에만 — 모양을 지킨 글 둘이 막힌 뒤 · 쓴 차례와 상관없다 · 먼저 도착하면 보내지 않는다(★1231 §26)', () => {
    const cut = { ...V(9), short: '회사의 다짐' }; const w = () => [cut, V(1), V(2), V(3)]; const pass = (n: number): Blocks => (t, c) => c === 'KT' && !t.includes(`새 글 ${n}`);
    expect(run(SRC, pass(9), { write: w })).toMatchObject({ end: { kind: 'found', text: 0 }, sent: 8 });
    expect(run(SRC, pass(2), { write: w })).toMatchObject({ end: { kind: 'found', text: 2 }, sent: 7 });
    expect(run(SRC, pass(3), { write: w })).toMatchObject({ end: { kind: 'not_found', tried: 3 }, sent: 6 });   // 셋째 모양을 지킨 글 대신 짧은 글
  });
  it('모양을 지킨 글이 하나뿐이면 답을 기다리는 동안 하나 더 쓴다 · 더 나오지 않으면 짧은 글을 보낸다 · 두 통신사가 막아 두 번만 보낼 수 있으면 둘째가 짧은 글', () => {
    const cut = { ...V(9), short: '' }; let s = recordTexts(KT0(), [V(1), cut]); const mark = (x: Record<string, FixMark>) => nextFixStep(s, x);
    expect(mark({}).step).toMatchObject({ do: 'send', at: [0] }); s = roundSent(s, { at: [0], to: ['KT'] });
    expect(mark({ '0|KT': 'wait' })).toMatchObject({ step: { do: 'wait' }, write: true }); expect(mark({ '0|KT': 'blocked' }).step).toEqual({ do: 'write' });
    s = recordTexts(s, []); expect(mark({ '0|KT': 'wait' }).write).toBeFalsy(); expect(mark({ '0|KT': 'blocked' }).step).toMatchObject({ do: 'send', at: [1] });
    expect(run(SRC, (t, c) => c !== 'SKT' && !t.includes('새 글 9'), { write: () => [V(1), V(2), cut] })).toMatchObject({ end: { kind: 'found', text: 2 }, sent: 8 });
    const only = recordTexts(KT0(), [cut]); expect(only.dry).toBe(true); expect(nextFixStep(only, {}).step).toMatchObject({ do: 'send', at: [0] });
  });
  it('짧은 글로 찾아 보관했으면 짧게 줄였다고 말한다 · 크레딧이 모자라 보관한 말과 다르다', () => {
    const say = (short?: boolean) => fixEndText({ kind: 'unpaid', carriers: ALL, text: 0, short }); expect(say(true)).toContain('짧게 줄인 글'); expect(say(true)).not.toContain('크레딧'); expect(say()).toContain('크레딧이 모자라');
  });
  it('이미 막힌 통신사를 알면(오늘의 검사 · 체험 검사) 원문을 다시 보내지 않는다', () => {
    expect(run(SRC, only('KT', has('혜택')), { carriers: ['KT'] })).toMatchObject({ end: { kind: 'found' }, sent: 3, waits: 2, steps: ['write', 'send', 'check', 'end'] });
  });
  it('보낸 글의 답이 늦으면(slow) 막힘을 확정하지 않고 다음 글을 보낸다 · 늦게 온 도착도 쓴다 · 더 보낼 글이 없으면 답을 기다린다', () => {
    let s = KT1();
    const next = (got: Record<string, FixMark>) => nextFixStep(s, got).step;
    expect(next({})).toEqual({ do: 'send', at: [0], to: ['KT'] }); s = roundSent(s, { at: [0], to: ['KT'] });
    expect(next({ '0|KT': 'wait' })).toEqual({ do: 'wait' });
    expect(next({ '0|KT': 'slow' })).toEqual({ do: 'send', at: [1], to: ['KT'] }); s = roundSent(s, { at: [1], to: ['KT'] });
    expect(next({ '0|KT': 'pass', '1|KT': 'wait' })).toMatchObject({ do: 'check', text: 0, carriers: ['SKT', 'LGU'] });   // 앞 글이 늦게 도착
    s = roundSent(s, { at: [2], to: ['KT'] });
    expect(next({ '0|KT': 'blocked', '1|KT': 'slow', '2|KT': 'slow' })).toEqual({ do: 'wait' });   // 셋을 다 보냈다 — 못 찾음은 막힘이 확정된 뒤에만
    expect(nextFixStep(s, { '0|KT': 'blocked', '1|KT': 'blocked', '2|KT': 'blocked' }).state.end).toMatchObject({ kind: 'not_found', tried: 3 });
    expect(nextFixStep(s, { '0|KT': 'pass', '0|SKT': 'pass', '0|LGU': 'pass', '1|KT': 'blocked', '2|KT': 'blocked' }).state.end).toMatchObject({ kind: 'found', text: 0 });
  });
  it('걸어 둔 확인의 답은 그 글의 것이다 — 기다리는 사이 앞 글이 늦게 도착해도 확인할 글이 바뀌지 않는다(1227 실 DB 시험이 잡음)', () => {
    const base = recordTexts(startFixState({ owner: 'card', all: ALL, carriers: ['KT'], source: SRC, env: { ad: true, lms: true, opt080: '', sample: null } }), [V(1), V(2)]);
    const s = { ...roundSent(roundSent(base, { at: [0], to: ['KT'] }), { at: [1], to: ['KT'] }), now: { text: 1, to: ['SKT', 'LGU'] } };
    const late = { '0|KT': 'pass', '1|KT': 'pass' } as const; const { step } = nextFixStep(s, late);
    expect(step).toMatchObject({ do: 'check', text: 1, carriers: ['SKT', 'LGU'] });
    const n = recordCheck(s, step as any, {});
    expect(n.now).toBeUndefined(); expect(n.checks).toEqual([{ text: 1, to: ['SKT', 'LGU'] }]);
    expect(nextFixStep(n, { ...late, '1|SKT': 'pass', '1|LGU': 'blocked' }).step).toMatchObject({ do: 'check', text: 0 });
  });
  it('화면 단계 — 주소를 묻는 동안은 아직 쓰지 않았다(원문이 막힌 뒤 = 새로 쓰기 차례)', () => {
    const src: FixText = { subject: '겨울 안내', body: '겨울 소식을 전해 드립니다\nhttps://bit.ly/abc' };
    const s = startFixState({ owner: 'card', all: ALL, carriers: ['KT'], source: src, env: { ad: true, lms: true, opt080: '', sample: null }, links: 'ask' });
    expect(nextFixStep(s, {}).step.do).toBe('ask'); expect(fixPhase(s, {})).toBe('write');
    expect(fixPhase({ ...s, carriers: [] }, {})).toBe('source');
  });
  it('AI 가 답하지 않으면 다시 묻고, 세 번 이어지면 멈춤 · 쓸 글이 없으면 그렇게 말한다(문자를 더 쓰지 않는다)', () => {
    expect(run(SRC, only('KT', has('혜택')), { write: (n) => (n < 3 ? null : [V(1)]) })).toMatchObject({ end: { kind: 'found' }, asked: 3, sent: 6 });
    const down = run(SRC, only('KT', has('혜택')), { write: () => null });
    expect(down).toMatchObject({ end: { kind: 'stopped' }, asked: 3, sent: 3 }); expect(fixEndText(down.end)).toContain('AI가 답하지 않아');
    const none = run(SRC, only('KT', has('혜택')), { write: () => [] });
    expect(none).toMatchObject({ end: { kind: 'stopped' }, asked: 1, sent: 3 }); expect(fixEndText(none.end)).toContain('새로 쓴 글을 만들지 못했어요');
  });
  it('답을 못 받은 확인은 한 번만 다시 — 원문은 응답 없음 · 접수 거절로 끝 · 도착한 글의 확인이 끝내 답이 없으면 찾음이라 하지 않는다', () => {
    expect(run(SRC, () => false, { check: ['no_reply'] })).toMatchObject({ end: { kind: 'as_is' }, sent: 6 });
    expect(run(SRC, () => false, { check: ['no_reply', 'no_reply'] })).toMatchObject({ end: { kind: 'no_reply', carriers: ALL }, sent: 6 });
    expect(run(SRC, () => false, { check: ['failed'] })).toMatchObject({ end: { kind: 'failed' }, sent: 3 });
    expect(run(SRC, only('KT', has('혜택')), { check: [null, 'no_reply', 'no_reply'], write: () => [V(1)] })).toMatchObject({ end: { kind: 'no_reply' }, sent: 3 + 1 + 4 });
    // 원문 확인을 두 번 하느라 문자를 다 썼다 = 글을 못 쓴 것이 아니다
    const spent = run(SRC, only('KT', has('혜택')), { check: ['no_reply'] }); expect(spent).toMatchObject({ end: { kind: 'stopped' }, sent: 6 }); expect(fixEndText(spent.end)).toContain('검사 응답이 늦어');
  });
  it('원문 확인에서 한 통신사만 답이 없으면 그 통신사에만 다시 묻는다 — 앞에서 본 막힘은 잃지 않는다', () => {
    let s = startFixState({ owner: 'card', all: ALL, carriers: [], source: SRC, env: { ad: true, lms: true, opt080: '', sample: null } });
    const first = nextFixStep(s).step as any; expect(first.carriers).toEqual(ALL);
    s = recordCheck(s, first, { error: 'no_reply' });
    const got = { '-1|SKT': 'pass', '-1|KT': 'doubt', '-1|LGU': 'lost' } as const; const again = nextFixStep(s, got).step as any;
    expect(again).toMatchObject({ do: 'check', text: FIX_SOURCE, carriers: ['LGU'] });
    expect(nextFixStep(recordCheck(s, again, {}), { ...got, '-1|LGU': 'pass' }).state.carriers).toEqual(['KT']); expect(nextFixStep(recordCheck(s, again, {}), { ...got, '-1|LGU': 'doubt' }).state.carriers).toEqual(['KT', 'LGU']);
    // 다시 묻기 전에 늦은 보고로 채워졌으면 더 묻지 않는다 · 물은 뒤에 왔으면 물은 통신사는 그대로(보낸 문자를 센다 · Codex 바탕 1R #1)
    expect(nextFixStep(s, { ...got, '-1|LGU': 'pass' })).toMatchObject({ state: { carriers: ['KT'] }, step: { do: 'write' } });
    expect(nextFixStep({ ...s, now: { text: FIX_SOURCE, to: ['LGU'] } }, { ...got, '-1|LGU': 'pass' }).step).toMatchObject({ do: 'check', text: FIX_SOURCE, carriers: ['LGU'] });
    // 막은 통신사는 한 번 정하면 그대로 — 원문이 늦게 도착해도 바뀌지 않는다
    expect(nextFixStep({ ...recordCheck(s, again, {}), carriers: ['KT'] }, { '-1|SKT': 'pass', '-1|KT': 'pass', '-1|LGU': 'pass' }).state.carriers).toEqual(['KT']);
    expect(nextFixStep(recordCheck(s, again, { error: 'no_reply' }), got).state.end).toMatchObject({ kind: 'no_reply', carriers: ['LGU'] });
  });
  it('막은 통신사를 하나도 보지 못했으면 막혔다고 하지 않는다 — 두 통신사의 답이 글마다 엇갈려 빈 때 = 응답 없음(Codex 바탕 2R)', () => {
    let s = recordTexts(startFixState({ owner: 'card', all: ALL, carriers: ['KT', 'LGU'], source: SRC, env: { ad: true, lms: true, opt080: '', sample: null } }), [V(1), V(2)]);
    s = roundSent(roundSent({ ...s, dry: true }, { at: [0], to: ['KT', 'LGU'] }), { at: [1], to: ['KT', 'LGU'] });
    expect(nextFixStep(s, { '0|KT': 'pass', '0|LGU': 'lost', '1|KT': 'lost', '1|LGU': 'pass' }).state.end).toMatchObject({ kind: 'no_reply', carriers: ['KT', 'LGU'] });
  });
  it('폰이 꺼져 있으면 막혔다고 하지 않는다 — 원문의 확인 문자에도 답이 없음 = 응답 없음 · 통신사가 받지 않아도 같다', () => {
    expect(run(SRC, () => false, { dead: 'KT' }).end).toMatchObject({ kind: 'no_reply', carriers: ['KT'] });
    expect(run(SRC, only('KT', has('혜택')), { carriers: ['KT'], lost: 'KT' }).end).toMatchObject({ kind: 'no_reply', carriers: ['KT'] });
    // 나머지 통신사의 폰이 꺼져 있어도 같다 — 막혔다고 닫으면 체험은 다시 해 볼 수 없다(Codex 구현 1R)
    const rest = run(SRC, only('KT', has('혜택')), { carriers: ['KT'], dead: 'LGU' });
    expect(rest.end).toMatchObject({ kind: 'no_reply', carriers: ['LGU'] }); expect(rest.steps).toContain('wait');
  });
  it('무작위 막힘 규칙 — 언제나 여덟 통 · 세 글 안에 끝나고, 찾았다는 글은 실제로 세 통신사를 지난다(run 이 직접 본다)', () => {
    let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const kinds: Record<string, number> = {};
    for (let i = 0; i < 3000; i++) {
      const p = [rnd(), rnd(), rnd()]; const memo = new Map<string, boolean>();
      const block: Blocks = (t, c) => { const k = `${c}|${t}`; if (!memo.has(k)) memo.set(k, rnd() < p[ALL.indexOf(c)]); return memo.get(k)!; };
      const r = run(SRC, block, { check: [0, 1, 2, 3].map(() => (rnd() < 0.1 ? 'no_reply' as const : null)), write: (n) => (rnd() < 0.15 ? null : Array.from({ length: Math.floor(rnd() * 5) }, (_x, k) => V(n * 10 + k))), ...(rnd() < 0.3 ? { carriers: ['KT'] } : {}) });
      kinds[r.end.kind] = (kinds[r.end.kind] ?? 0) + 1;
    }
    for (const k of ['as_is', 'found', 'not_found', 'no_reply', 'stopped']) expect(kinds[k], k).toBeGreaterThan(20);
  });
});

describe('남의 단축 URL 먼저(★1227 Harold 「우리 한줄로 단축 URL 이 더 잘먹히는 부분」)', () => {
  const T: FixText = { subject: '겨울 혜택', body: '겨울 혜택 안내\n30% 할인\nhttps://bit.ly/4z1grzG' };
  it('시작할 때 골랐으면 맨 먼저 바꾼다(기다림 0) — 원문 확인은 원문 그대로 · 새 글은 바꾼 글에서 쓴다', () => {
    const r = run(T, only('KT', has('혜택')), { links: 'yes' });
    expect(r.steps.slice(0, 2)).toEqual(['ask', 'check']);
    expect(startText(r.s).body).toBe('겨울 혜택 안내\n30% 할인\nhttps://hlj.kr/a1b2c3'); expect(r.s.source).toEqual(T);
  });
  it('안 골랐으면 원문이 막힌 뒤 묻는다 — 도착하는 글이면 묻지 않는다 · 그대로 두면 원래 주소로 쓴다 · 체험 검사 창은 바로 묻는다', () => {
    expect(run(T, only('KT', has('혜택')), { links: 'ask' }).steps.slice(0, 3)).toEqual(['check', 'ask', 'write']);
    expect(run(T, () => false, { links: 'ask' }).steps).toEqual(['check', 'end']);
    expect(startText(run(T, only('KT', has('혜택')), { links: 'ask', link: false }).s)).toEqual(T);
    expect(run(T, only('KT', has('혜택')), { links: 'ask', carriers: ['KT'], owner: 'check' }).steps[0]).toBe('ask');
  });
  it('바꾼 단문이 90바이트를 넘으면(fits) 원래 주소를 둔다 · 바꿀 단축 URL 이 없으면 묻지 않는다(고객사 도메인 · 받는 사람마다 다른 주소)', () => {
    const s = startFixState({ owner: 'card', all: ALL, carriers: [], source: T, env: { ad: true, lms: false, opt080: '', sample: null }, links: 'yes' });
    const n = recordAsk(s, { 'https://bit.ly/4z1grzG': 'https://hlj.kr/a1b2c3' }, () => false); expect(n.linked).toBeUndefined(); expect(n.linkFirst).toBeUndefined();
    for (const u of ['https://brand.naver.com/x', 'https://bit.ly/%기타1%', 'https://bit.ly']) expect(run({ ...T, body: `안내\n${u}` }, only('KT', has('안내')), { links: 'yes' }).steps, u).not.toContain('ask');
  });
  it('http 없이 적은 단축 URL 도 바꾼다(1202 렌즈007) — 목적지에는 https 를 붙인다', () => {
    const t: FixText = { subject: '', body: '렌즈007\n10,000원 쿠폰\n오늘만 사용가능\n\nbit.ly/3YsEZ4M' };
    expect(shortLinksOf(t, { sample: null })).toEqual(['bit.ly/3YsEZ4M']);
    expect(canShorten('brand.example/event', { sample: null })).toBe(false);   // 모르는 곳 = https 로 열리는지 알 수 없다
    expect(linkTarget('bit.ly/3YsEZ4M')).toBe('https://bit.ly/3YsEZ4M');
    expect(linkTarget('http://bit.ly/3YsEZ4M')).toBe('http://bit.ly/3YsEZ4M');
  });
});

describe('나가는 글 · 주소 판정', () => {
  it('자리 = 발송과 같은 판정 — 퍼센트 범위 · 주소의 인코딩 글자는 그대로 나간다 · %이름% 만 값으로', () => {
    const body = '10%~30% 할인 %이름%님\nhttps://a.example/%EC%9D%B4벤트?code=%기타1%';
    const E: FixEnv = { ad: false, lms: true, opt080: '', sample: { '%기타1%': 'AB12' } };
    expect(assembleFix({ body, subject: '' }, E).body).toBe('10%~30% 할인 님\nhttps://a.example/%EC%9D%B4벤트?code=AB12');   // 창이 쓰지 않은 칸 = 발송처럼 지운다
    expect(assembleFix({ body, subject: '%이름%님 소식' }, { ...E, sample: null })).toEqual({ body: '10%~30% 할인 고객님\nhttps://a.example/%EC%9D%B4벤트?code=고객', subject: '%이름%님 소식' });   // 카드 = 받는 사람 없음 · 제목의 칸은 발송도 바꾸지 않는다
  });

  it('주소 판정 하나 — 도메인 끝이 무엇이든 뒤의 길 · 물음표 값까지 한 덩어리 · 마침표 뒤에 붙은 말은 주소가 아니다', () => {
    const url = (x: string) => FIX_URL_RE.exec(x)?.[0] ?? null;
    for (const x of ['HTTPS://a.example/x', 'www.쇼핑몰.한국/x', 'shop.example.com?c=1', '쇼핑몰.한국/c?t=1', '쇼핑몰.biz?token=1', 'sale.한국?token=1', '쇼핑몰.삼성#t', '旅行.公司/x?t=1', '쇼핑몰.site:8080/x', 'shop.co.kr', 'NIKE.COM', 'Nike.Co.Kr', '쇼핑몰.SHOP', '쇼핑몰.site', 'xn--3e0b707e.xn--3e0b707e/x',
      'HANJUL.AI', 'Kream.Io', 'M.29CM.CO.KR', 'DR.MARTENS', 'MR.PIZZA'])   // 영문 이름 = 대소문자를 가리지 않는다(소문자와 같은 판정 · 점 찍힌 상호도 손대지 않는 글자가 된다)
      expect(url(`▶${x}`), x).toBe(x);
    for (const x of ['드립니다.매장에서', '있습니다.VIP고객님', '1.BEST', '2.NEW', 'A.M', '12.24.FRI', '좋아요.한국최초', '3.5만원', '12.24까지', '오전 10:30']) expect(url(x), x).toBeNull();
  });

  it('★ Codex 8R #2 — 앞에 점 찍힌 상호가 붙어도 http 로 시작하는 주소를 고른다(짧은 주소로 바꿀 수 있는 것)', () => {
    for (const x of ['SSG.COM▶https://www.ssg.com/event', 'ssg.com▶https://www.ssg.com/event', 'www.ssg.com▶https://www.ssg.com/event', 'ssg.com/a▶https://www.ssg.com/event', 'SSG.COM=https://www.ssg.com/event']) expect(urlOfWord(x, { sample: null }), x).toBe('https://www.ssg.com/event');
    for (const x of ['https://a.example/go?u=https://b.example/x', 'www.a.example/go?u=https://b.example/x']) expect(urlOfWord(x, { sample: null }), x).toBe(x);   // 값으로 실린 주소는 따로 떼지 않는다
  });
  it('주소 조합 — 값은 어떤 꼴로 붙어도 AI 에 가지 않는다 · 짧은 주소로 바꾸는 주소는 고객이 쓴 그 주소와 글자까지 같다', () => {
    let offered = 0;
    for (const pre of ['', '▶', '1.', '①', '(', '「', '[', '바로가기', '예약 확인 ', 'URL:', '드립니다.'])
      for (const scheme of ['https://', 'HTTP://', 'www.', ''])
        for (const host of ['shop.example.com', 'my_shop.example.co.kr', 'shop.example.com:8080', '쇼핑몰.한국', '쇼핑몰.biz', 'sale.한국', '旅行.公司', 'xn--3e0b707e.xn--3e0b707e', '203.0.113.25'])
          for (const tail of ['?key=K7M4', '/booking?key=K7M4', '/a_(1997)?key=K7M4', '/event?ids=[101,102]&key=K7M4', '/event?key=K7M4&ids=[101,102]', '/K7M4_(film)', '#K7M4', '/기획전/K7M4', "/it's?key=K7M4"])
            for (const post of ['', ')', '」', ']', '.', ',', '!', '~', ';', '에서', ')에서', ' 에서', ',https://b.example/K7M4', ',www.b.example/K7M4', '(1)']) {
              const url = scheme + host + tail; const text = pre + url + post;
              expect(urlMask({ sample: null }).hide(text), text).not.toContain('K7M4');
              const u = urlOfWord(text.split(' ').find((x) => x.includes(host))!, { sample: null })!;
              if (canShorten(u, { sample: null })) { offered++; expect(u, text).toBe(url); }
              else if (/^http/i.test(scheme) && /^[a-z][\x21-\x7e]+$/.test(host) && /^[\w./?#&=+%@-]+$/.test(tail) && !/^(;|\)?에서|,[hw]|\(1)/.test(post)) throw new Error(`바꿀 수 있어야 하는 주소: ${text}`);
            }
    expect(offered).toBeGreaterThan(1000);
    for (const u of ['https://hlj.kr/a1b2c3', 'https://a.example/x?c=%기타1%', 'a.example/4qH9JuU', 'https://a.example/x,https://b.example/y']) expect(canShorten(u, { sample: null }), u).toBe(false);
  });
});

describe('받는 사람 값 — 칸을 찾는 규칙은 발송과 하나(★ Codex 1R #1 · 2R #1 · 3R #1 뿌리 = 엔진이 칸을 생김새로 짐작)', () => {
  const OPT = '080-000-0000';
  interface Win { vars: string[]; fill: (x: string) => string }
  /** 직접발송 창 = 정해진 칸 다섯 · 직접 타겟 발송 창 = 그 회사가 붙인 이름(빈칸 · 숫자로 시작 · 스무 자 넘음 · 영문) */
  const people = { name: '홍길동', phone: '01000000000', extra1: '대출 상담', extra2: 'AB12', extra3: '30% 할인' };
  const direct: Win = { vars: DIRECT_VAR_MAP.map((v) => v.variable), fill: (x) => replaceDirectVars(x, people, '0212345678') };
  const meta = [['name', '고객명'], ['custom_1', '최근 구매일'], ['custom_2', '1차 등급'], ['custom_3', '아주아주아주아주아주아주아주긴이름의항목'], ['custom_4', 'VIP'], ['custom_5', '할인율(%)']].map(([field_key, n]) => ({ field_key, variable: `%${n}%` }));
  const buyer = { name: '홍길동', custom_fields: { custom_1: '2026-12-01', custom_2: '골드 회원', custom_3: '값', custom_4: 'A7', custom_5: '30%' } };
  const target: Win = { vars: meta.map((m) => m.variable), fill: (x) => replaceVarsByFieldMeta(x, buyer, meta) };
  /** 화면과 같은 순서 — 표기를 붙이고 값을 넣어 검사에 싣고(DirectSendPanel · TargetSendModal) · 쓴 칸의 값을 넘긴다(useSendPrecheck) */
  const sentOf = (w: Win, body: string, ad: boolean, lms: boolean) => w.fill(buildAdMessageFront(body, lms ? 'LMS' : 'SMS', ad, OPT));
  const sampleOf = (w: Win, body: string) => Object.fromEntries(w.vars.filter((v) => hasLiteralVar(body, v)).map((v) => [v, w.fill(v)]));
  const LINK = 'https://a.example/%EC%9D%B4벤트?c=';
  const DIRECT = ['%이름%님 겨울 혜택', '%기타1%\n%이름%님, %기타1% 안내입니다.', '안녕하세요 %이름%님\n%기타1% 안내\n\n%이름%님만 최대 30%~50%\n\n', '%이름%%기타1%', '끝이 값 %기타3%', '(광고) %이름%님\n무료수신거부 0801234567', '값이 없는 글',
    '쿠폰번호 2026%기타2%', '30%할인+10%적립 %이름%님', '10%%이름%', `${LINK}1%기타2%`, '%없는칸% %이름%님', DIRECT_VAR_MAP.map((v) => `가${v.variable}나`).join('\n')];
  const TARGET = ['%고객명%님 안내', '%고객명%님 %최근 구매일% 구매', '%1차 등급% 고객님', '쿠폰 2026%VIP% 사용', '%아주아주아주아주아주아주아주긴이름의항목% 안내', '%할인율(%)% 혜택', `${LINK}%VIP%`, '최대 30% 할인 20% 적립 %1차 등급%'];
  it('두 발송 창이 만든 검사 글과 같은 글 = 시작한다 · 광고 켬 · 끔 · 단문 · 장문 · 숫자 바로 뒤의 칸 · 이름에 빈칸 · 숫자로 시작 · 이어진 칸 · 퍼센트 글자', () => {
    for (const [w, bodies] of [[direct, DIRECT], [target, TARGET]] as const) for (const raw of bodies) for (const ad of [true, false]) for (const lms of [true, false]) {
      const src: FixText = { subject: '', body: raw.replace(/\s+$/, '') };
      expect(sameAsSent(src, { ad, lms, opt080: OPT, sample: sampleOf(w, raw) }, sentOf(w, raw, ad, lms)), `${raw} ${ad} ${lms}`).toBe(true);
    }
  });
  it('다른 글 · 다른 값 · 값을 안 준 칸 · 창이 못 채운 칸이 남은 글 · 표기가 다른 글 = 시작하지 않는다', () => {
    const body = '%이름%님 %기타1% 안내'; const src: FixText = { subject: '', body }; const env: FixEnv = { ad: false, lms: true, opt080: OPT, sample: sampleOf(direct, body) };
    const sent = sentOf(direct, body, false, true);
    expect(sameAsSent(src, env, sent)).toBe(true);
    expect(sameAsSent(src, env, `${sent} 더`)).toBe(false);
    expect(sameAsSent(src, { ...env, sample: {} }, sent)).toBe(false);
    expect(sameAsSent(src, { ...env, ad: true }, sent)).toBe(false);
    expect(sameAsSent({ subject: '', body: '%전화번호% 안내' }, { ...env, sample: {} }, sentOf(target, '%전화번호% 안내', false, true))).toBe(false);   // 서버가 회사 칸으로 채워 보낸 글
  });
  it('이름에 빈칸이 있는 칸 = 한 덩어리 — 나가는 글에는 값이 통째로 들어간다', () => {
    const src: FixText = { subject: '', body: '%고객명%님 안녕하세요\n%최근 구매일% 구매 감사 혜택 안내\n쿠폰 2026%VIP% 드려요' };
    const env: Partial<FixEnv> = { sample: sampleOf(target, src.body) };
    expect(wordsOf(src, { sample: env.sample! }).map((w) => src.body.split('\n')[w.line].slice(w.from, w.to))).toEqual(['%고객명%님', '안녕하세요', '%최근 구매일%', '구매', '감사', '혜택', '안내', '쿠폰', '2026%VIP%', '드려요']);
    for (const lms of [true, false]) expect(assembleFix(src, { ad: true, lms, opt080: OPT, sample: env.sample! }).body).toContain('2026-12-01 구매 감사 혜택 안내\n쿠폰 2026A7 드려요');
  });
  it('받는 사람마다 다른 주소(숫자 바로 뒤의 칸)는 짧은 주소로 바꾸지 않는다', () => {
    const env = { sample: { '%VIP%': 'A7' } };
    expect(canShorten('https://a.example/1%VIP%/x', env)).toBe(false);
    expect(canShorten('https://a.example/1/x', env)).toBe(true);
  });
  it('★ Codex 4R #1 — 주소 안에 이름에 빈칸이 있는 칸 = 주소를 칸 가운데서 자르지 않는다 · 짧은 주소를 묻지 않는다 · AI 에는 주소 통째로 가린다', () => {
    const link = 'https://shop.example/c?code=%VIP 코드%'; const env = { sample: { '%VIP 코드%': 'A7' } };
    expect(urlOfWord(link, env)).toBe(link);
    expect(canShorten(urlOfWord(link, env)!, { ...env })).toBe(false);
    expect(urlMask(env).hide(`혜택 ${link} 확인 %VIP 코드%`)).toBe('혜택 (주소1) 확인 %VIP 코드%');
  });
  it('배선 — 두 창이 등록한 칸 이름과 검사 글을 만든 그 치환을 넘긴다 · 찾기 요청에 실린다 · 서버는 본문에 글자 그대로 있는 이름만 받는다 · 엔진에 생김새 짐작이 없다', () => {
    const fe = (f: string) => readFileSync(join(__dirname, '../../../../frontend/src', f), 'utf8');
    expect(fe('components/DirectSendPanel.tsx')).toContain('firstR, vars: DIRECT_VAR_MAP.map((v) => v.variable), fill: replaceVars };');
    expect(fe('components/TargetSendModal.tsx')).toContain('firstR, vars: variableFields.map((f) => f.variable), fill: (x: string) => replaceVars(x, firstR) };');
    expect(fe('components/direct-send/useSendPrecheck.tsx')).toContain('sample: Object.fromEntries(vars.filter((v) => hasLiteralVar(message, v)).map((v) => [v, fill(v)]))');
    expect(fe('components/SpamBlockHintCard.tsx')).toContain('sample: template.sample');
    const route = readFileSync(join(__dirname, '../../routes/spam-fix.ts'), 'utf8');
    expect(route).toContain('sent: parent.sent, sample: sampleOf(b)');
    expect(route).toContain('hasLiteralVar(str(b.body), x[0])');
  });
});

describe('판정', () => {
  const row = (o: Partial<FixProbeRow>): FixProbeRow => ({ id: 'a', phone: 'p', sentAtMs: 0, okAtMs: 1_000, failed: false, phoneAtMs: null, ...o });
  it('보낸 글 한 통 — 보고 = 도착 · 접수 거절 · 통신사가 받고 30초 · 보낸 지 45초가 지나도 보고가 없으면 막힘 · 통신사 답이 없으면 120초 뒤 모름', () => {
    expect(judgeProbe(row({ phoneAtMs: 5_000 }), [], 6_000)).toBe('pass');
    expect(judgeProbe(row({ okAtMs: null, failed: true }), [], 1_000)).toBe('failed');
    expect(judgeProbe(row({}), [], 44_000)).toBeNull(); expect(judgeProbe(row({}), [], 45_000)).toBe('blocked');
    expect(judgeProbe(row({ okAtMs: null }), [], 119_000)).toBeNull(); expect(judgeProbe(row({ okAtMs: null }), [], 120_000)).toBe('unknown');
  });
  it('폰은 장문을 한 통씩 받는다 — 그 폰에 다른 글이 막 왔으면 거기서부터 다시 30초(1222 실측 도착 14 ~ 81초) · 다른 폰은 상관없다', () => {
    const late = row({ id: 'b', phoneAtMs: 40_000 });
    expect(judgeProbe(row({}), [late], 60_000)).toBeNull(); expect(judgeProbe(row({}), [late], 70_000)).toBe('blocked');
    expect(judgeProbe(row({}), [{ ...late, phone: 'q' }], 60_000)).toBe('blocked');
  });
  it('확인(일반 검사) — 물은 통신사가 모두 답해야 한다 · 확인 중 = 막힘으로 보고 나아간다 · 하나라도 답이 없으면 장애 · 폰이 둘이면 하나라도', () => {
    const R = (carrier: string, result: string | null) => ({ carrier, result });
    expect(judgeFixCheck('completed', [R('SKT', 'pass'), R('KT', 'pass'), R('LGU', 'pass')], ALL)).toEqual({});
    expect(judgeFixCheck('completed', [R('SKT', 'pass'), R('KT', 'pass')], ALL)).toEqual({ error: 'no_reply' });
    expect(judgeFixCheck('completed', [R('SKT', 'pass'), R('KT', 'unconfirmed'), R('LGU', 'blocked')], ALL)).toEqual({});
    expect(judgeFixCheck('completed', [R('SKT', 'pass'), R('KT', 'error'), R('LGU', 'blocked')], ALL)).toEqual({ error: 'no_reply' });
    expect(judgeFixCheck('active', [R('SKT', 'pass'), R('KT', null), R('LGU', null)], ALL)).toBeNull();
    expect(judgeFixCheck('completed', [R('KT', 'blocked'), R('KT', 'pass')], ['KT'])).toEqual({});
  });
  it('같은 글인가 = 글자와 숫자로만(공백 · 기호 · 대소문자는 폰과 통신사가 바꿀 수 있다) · 다른 글은 다르다', () => {
    const a = '(광고) 톤28 안내\n- 10% 쿠폰\nhttps://b.link/8h076ocw'; const b = '(광고)톤28 안내 · 10％ 쿠폰 https://b.link/8H076ocw';
    expect(fixTagOf(a)).toMatch(/^[0-9a-f]{6}$/); expect(bare(a)).toBe(bare(b)); expect(fixTagOf(a)).toBe(fixTagOf(b));
    expect(fixTagOf(a)).not.toBe(fixTagOf(a.replace('10', '20')));
  });
});

describe('고쳐 주지 않는 글 · 끝 문장', () => {
  it('대출 · 도박 · 성인 권유만 걸린다(다른 말 속 글자는 아니다)', () => {
    for (const t of ['무직자 대출 가능', '온라인 카지노 오픈', '스포츠토토 추천', '성인 용품', '19금 영상']) expect(FIX_REFUSE_RE.test(t), t).toBe(true);
    for (const t of ['최대출력 200W', '구성인원 4명', '12/19금요일까지', '토토로 인형', '최대 30% 할인']) expect(FIX_REFUSE_RE.test(t), t).toBe(false);
  });
  it('끝 여덟 문장 · 두 말투 · 줄표와 모델 이름 0 · 못 찾음 = 몇 개를 어느 통신사가 막았는지', () => {
    const kinds = ['as_is', 'found', 'unpaid', 'not_found', 'no_reply', 'failed', 'refused', 'stopped'] as const;
    for (const kind of kinds) for (const formal of [false, true]) {
      const s = fixEndText({ kind, carriers: ['KT'] }, formal);
      expect(s.length).toBeGreaterThan(3);
      expect(s).not.toMatch(/—|Claude|GPT|테스트폰/);
      if (kind !== 'stopped' || formal) expect(s).toMatch(formal ? /니다\.$/ : /요\.$/);
    }
    expect(fixEndText({ kind: 'not_found', carriers: ['KT', 'LGU'], tried: 3 }, true)).toBe('다르게 쓴 글 3개를 보냈지만 KT, LG U+에서 막혔습니다.');
    expect(fixEndText({ kind: 'not_found', carriers: ['KT'] })).toBe('도착하는 글을 찾지 못했어요. 다르게 쓴 글을 보내 봤지만 KT에서 막혔어요.');   // 옛 기록
    for (const formal of [false, true]) expect(fixEndText({ kind: 'not_found', carriers: ['KT'], tried: 3 }, formal)).not.toMatch(/발신번호|주소|때문/);   // 까닭은 통신사가 알려 주지 않는다
  });
});

describe('차례 — 검사와 일감이 한 줄에 선다', () => {
  it('같은 줄 · 같은 회사 = 더 오래 기다린 것 · 회사 돌아가기 · 사람 줄 3번 뒤 자동 줄은 그대로', () => {
    const h = (id: string, companyId: string, lane: 0 | 1, atMs: number, fix?: boolean) => ({ id, companyId, lane, atMs, ...(fix ? { fix } : {}) });
    const merged = mergeSpamHeads([h('t1', 'a', 0, 20), h('t2', 'b', 1, 5)], [h('f1', 'a', 0, 10, true), h('f2', 'b', 1, 9, true), h('f3', 'c', 0, 1, true)]);
    expect(merged.map((x) => x.id).sort()).toEqual(['f1', 'f3', 't2']);
    const first = pickNextSpamTest(merged, { lastCompany: [null, null], humanStreak: 0 });
    expect(first.pick!.id).toBe('f1');
    expect(pickNextSpamTest(merged, first.cursor).pick!.id).toBe('f3');
    expect(pickNextSpamTest(merged, { lastCompany: ['c', null], humanStreak: 3 }).pick!.id).toBe('t2');
  });
});

describe('배선(소스 계약)', () => {
  const SRC = join(__dirname, '..', '..');
  const FE = join(SRC, '..', '..', 'frontend', 'src');
  const read = (p: string) => readFileSync(join(SRC, p), 'utf8').replace(/\r\n/g, '\n');
  const fe = (p: string) => readFileSync(join(FE, p), 'utf8').replace(/\r\n/g, '\n');
  const walk = (dir: string): string[] => readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? (d.name === '__tests__' ? [] : walk(`${dir}/${d.name}`)) : d.name.endsWith('.ts') ? [`${dir}/${d.name}`] : []);

  it('보고 라우트 = 확인 문자 → 우리가 보낸 새 글 → 일반 검사', () => {
    const r = read('routes/spam-filter.ts');
    const a = r.indexOf('await matchProbeReport('); const b = r.indexOf('await matchFixReport('); const c = r.indexOf('const target = await resolveSpamReportTest(');
    expect(a).toBeGreaterThan(-1); expect(b).toBeGreaterThan(a); expect(c).toBeGreaterThan(b);
  });
  it('옛 「확인 판」 길이 남지 않는다(등록 · 관문 · 라우트 · 링크 바꾸기 · 이어 돌리기)', () => {
    const all = ['utils', 'routes', 'services'].flatMap(walk);
    expect(all).not.toContain('utils/spam-link-swap.ts');
    const old = /sendDiagTestRow|sendDiagProbe|registerPlate|startSpamRewriteWorker|closeDiagnosis\b|diagLockKey|judgeDiag(?:Test|Probe)Send|\/tests\/:id\/(rewrite|fix-apply)|diag_plan/;
    expect([...all, 'app.ts'].filter((f) => old.test(read(f)))).toEqual([]);
  });
  it('엔진 하나 — 시작하는 곳은 라우트 하나(카드 = 요금제 문 · 체험 검사 창) · 대행에서는 부르지 않는다 · 이어 돌리기 = app 한 줄', () => {
    const callers = ['utils', 'routes', 'services'].flatMap(walk).filter((f) => f !== 'utils/spam-fix/fix-run.ts' && /\bstartFixRun\(/.test(read(f)));
    expect(callers).toEqual(['routes/spam-fix.ts']);
    const post = read('routes/spam-fix.ts');
    const gate = post.indexOf('if (!parent && await aiZonePlanBlocked(req, res)) return undefined;');
    expect(gate).toBeGreaterThan(post.indexOf("router.post('/runs', demoBlock"));
    expect(gate).toBeLessThan(post.indexOf('await startFixRun('));
    expect((post.match(/aiZonePlanBlocked\(/g) || []).length).toBe(1);   // 보기 · 멈춤 · 주소 답은 열어 둔다
    expect(read('app.ts')).toContain('startSpamFixWorker();');
    expect(read('app.ts')).toContain("app.use('/api/spam-fix', spamFixRoutes);");
    // 검사 창 = 발신번호 · 유형 · 막힌 통신사를 화면 값이 아니라 그 검사에서
    const route = read('routes/spam-fix.ts');
    expect(route).toContain('callback: parent ? parent.callback : str(b.callback)');
    expect(route).toContain('carriers: parent.blocked');
  });
  it('화면 — 읽기는 앞 읽기가 끝난 뒤 · 복사 = 서버가 준 글 그대로 · 검사 창에 넣기 = 시작한 글과 같을 때만', () => {
    const view = fe('components/spam-fix/SpamFixView.tsx');
    expect(view).not.toMatch(/setInterval/);
    expect(view).toContain("copy(end.body!, '고친 글을 복사했어요.')");
    expect(view).toContain('시험 문자 {run.sent}/{run.max}통');   // 쓴 수와 상한을 함께
    // ★ 1227 단축 URL 먼저 바꾸기 = 어느 서비스인지는 서버 목록 하나 · 바꿀 주소가 있을 때만 고르게 하고 그 선택을 보낸다 · 되돌아간 까닭 = 서버 글자 그대로
    const page = fe('pages/SpamFixPage.tsx');
    expect(page).toContain('setShortHosts(Array.isArray(r.data.shortHosts) ? r.data.shortHosts : []);');
    expect(page).toContain('...(shortLink ? { swapLinks } : {})');
    expect(page).not.toMatch(/tinyurl|bit\.ly/);
    // ★ 1227 Harold 「장문 제목없이 넣으면 발송 자체가 안된다」 = 긴 글은 제목을 넣어야 시작한다(서버도 막는다)
    expect(page).toContain('disabled={busy || !body.trim() || !callback || (long && !subject.trim())}');
    expect(read('utils/spam-fix/fix-run.ts')).toContain("if (lms && !source.subject) return no('subject'");
    expect(readFileSync(join(__dirname, '../../routes/spam-fix.ts'), 'utf8')).toContain('shortHosts: FIX_SHORT_HOSTS');
    expect(readFileSync(join(__dirname, '../../routes/spam-fix.ts'), 'utf8')).toContain("...(typeof b.swapLinks === 'boolean' ? { swapLinks: b.swapLinks } : {})");
    const card = fe('components/SpamBlockHintCard.tsx');
    expect(card).toContain('const same = plain(template.body) === run.source.body');
    const modal = fe('components/SpamFilterTestModal.tsx');
    const on = modal.slice(modal.indexOf('onApply={onApplyFix ? (body, sub) => {'));
    expect(on.indexOf('if (!mountedRef.current || liveIdRef.current !== testId) return null;')).toBeGreaterThan(-1);
    expect(on.indexOf('if (!mountedRef.current || liveIdRef.current !== testId) return null;')).toBeLessThan(on.indexOf('if (!onApplyFix(body, sub)) return'));
    // ★ 1226 넣기 = 넣고 닫는다 · 다시 검사하지 않는다(체험 횟수 0) · 결과 아래 요금제 안내
    const put = on.slice(0, on.indexOf('} : undefined} />'));
    expect(put).toContain('onClose();');
    expect(put).not.toMatch(/startTest|resetForRetest/);
    expect(card).toContain('const used = !!run?.end && !run.end.retry;');
    expect(card).toMatch(/\{used && \([\s\S]*<PlanLink \/>/);
    expect(modal).toContain("{errorKind === 'trial' && <div className=\"mt-2.5\"><PlanLink /></div>}");
    for (const f of ['components/spam-fix/SpamFixView.tsx', 'pages/SpamFixPage.tsx', 'components/SpamBlockHintCard.tsx']) {
      expect((fe(f).replace(/\/\*[\s\S]*?\*\//g, '').match(/'[^'\n]*'|`[^`\n]*`|>[^<>{}\n]+</g) || []).join('\n'), f).not.toMatch(/테스트폰|Claude|Anthropic|GPT|Sonnet|Opus|Haiku|—/);
      expect(fe(f), f).not.toMatch(/window\.(alert|confirm)|\balert\(|\bconfirm\(/);
    }
  });
  it('값 — 단가는 단가표 한 곳 · 화면은 숫자를 적지 않는다 · 걷는 자리는 끝을 적는 그 저장 하나 · 보관한 결과는 다시 고치지 않고 연다(★1228)', () => {
    expect(getCreditCost('spam-fix')).toBe(3);
    const run = read('utils/spam-fix/fix-run.ts');
    expect((run.match(/settleCreditInTx\(/g) || []).length).toBe(1);
    expect(read('routes/spam-fix.ts')).toMatch(/router\.post\('\/runs\/:id\/open', demoBlock/);
    const page = fe('pages/SpamFixPage.tsx'); const view = fe('components/spam-fix/SpamFixView.tsx');
    expect(page).toContain("creditText('spam-fix')");
    expect(page).toContain("fee: creditCost('spam-fix')");   // 보여 준 값을 함께 보낸다 → 서버가 단가와 견준다
    expect(view).toContain("post('open', {}, 'open')");
    expect(page).toContain("run.end?.body === null && run.end.kind !== 'unpaid'");
    for (const f of [page, view]) expect(f).not.toMatch(/\d\s*크레딧/);
    const price = fe('constants/credit.ts');
    expect(price.slice(price.indexOf('AI_GENERATE_COSTS'), price.indexOf('CONFIRM_CREDIT_COSTS: Record'))).toContain("'spam-fix'");   // 목록에 없으면 화면이 0 으로 보인다
    expect(read('content/plan-feature-intros.ts')).toMatch(/source: 'spam-fix' \}\]/);
  });
  it('허브 — 카드는 회사 스위치로 연다 · 플래너 카드는 판에서만 빠지고 화면은 그대로 · SNS 이름', () => {
    const mod = fe('constants/ai-operator-modules.ts');
    expect(mod).toContain("ids: ['journeys', 'auto-marketing', 'spam-fix'] }");
    expect(mod).toMatch(/label: '스팸 문안 고치기'[^}]*path: '\/spam-fix', flag: 'spam-fix', id: 'spam-fix'/);
    expect(mod).toMatch(/label: '마케팅 플래너'[^}]*path: '\/marketing-planner', id: 'planner'/);
    expect(mod).toContain("label: 'SNS 자동 업로드'");
    expect(read('routes/ai.ts')).toContain("'spam-fix': await diagEnabledFor(companyId)");
    expect(fe('App.tsx')).toContain('<PlanGate featureId="marketing-planner"><MarketingPlannerPage /></PlanGate>');
  });
});
