// replaces: spam-rewrite-wording-1126 · spam-diag-send-1124 · spam-rewrite-pure-1126 의 판 부분
/**
 * ★ 2026-12-22 C202 스팸 문안 고치기 — 상태표 · 판정 · 번호표 · 뜻 지키기 · 배선 계약 (설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §4 · §6 · §10)
 *   가짜 통신사 = 「이 글을 막는가」를 정한 함수. 상태표를 시작부터 끝까지 돌려 끝(end)과 내놓은 글을 그 함수로 직접 확인한다(코드가 계산한 값을 되풀이하지 않는다).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

vi.mock('../../config/database', () => ({ default: { connect: vi.fn(), query: vi.fn() }, query: vi.fn(async () => ({ rows: [] })), mysqlQuery: vi.fn(), withTransaction: vi.fn() }));
// 바깥(AI 서버)만 대역 — 우리가 실제로 싣는 요청을 그대로 모은다
const sdk = vi.hoisted(() => ({ asked: [] as any[], say: (_b: any): string => '{}' }));
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: async (b: any) => { sdk.asked.push(b); return { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: sdk.say(b) }], usage: {} }; } }; } }));

import {
  FIX_MAX_CHECKS, FIX_MAX_ROUNDS, FIX_SLOTS, FIX_URL_RE, canShorten, linkTarget, shortLinksOf, urlOfWord, fixExpr, assembleFix, changedLines, factsOf, fixEndText, fixProgress, fixSeed, fixTagOf, judgeFixCheck, judgeFixRound, nextFixStep,
  recordAsk, recordCheck, recordRecall, recordRound, recordWide, recordWords, roundSent, sameAsSent, startFixState, wordsOf, type FixEnv, type FixOwner, type FixState, type FixText,
} from '../spam-fix/fix-plan';
import { urlMask, fixWide, fixWords, keepsMeaning, keepsWhole } from '../spam-fix/fix-words';
import { FIX_REFUSE_RE } from '../spam-fix/fix-run';
import { refineForSpam } from '../agency-send-refine';
import { mergeSpamHeads, pickNextSpamTest } from '../spam-test-queue';
import { hasLiteralVar } from '../var-tokens';
import { eucKrByteLength } from '../message-byte';
import { DIRECT_VAR_MAP, buildAdMessageFront, replaceDirectVars, replaceVarsByFieldMeta } from '../../../../frontend/src/utils/formatDate';

const ALL = ['SKT', 'KT', 'LGU'];
type Blocks = (text: string, carrier: string) => boolean;
const has = (...w: string[]) => (t: string) => w.every((x) => t.includes(x));
const only = (c: string, f: (t: string) => boolean): Blocks => (t, x) => x === c && f(t);
const or = (...f: Blocks[]): Blocks => (t, c) => f.some((x) => x(t, c));
const SUBJ = (t: string) => t.split('\n')[0];
const REPL: Record<string, string[]> = { 혜택: ['특전', '우대', '이벤트'], 공식몰: ['본사몰'], 최대: ['많게는'], 단독: ['특별'] };
const talk = (target: string) => { const k = Object.keys(REPL).find((x) => target.includes(x)); return k ? REPL[k].map((y) => target.replace(k, y)) : ['다른 말 하나', '다른 말 둘']; };

interface Opt { /** 남의 짧은 주소를 먼저 바꾸는가(카드의 선택 · 검사 창 = 물음) */ links?: 'yes' | 'ask'; /** 바꾼 글 전체가 뜻을 지키는가(AI) */ recall?: (from: FixText, text: FixText) => boolean; owner?: FixOwner; carriers?: string[]; known?: FixState['known']; words?: (target: string, tried: string[], missed: string[], per: number) => string[] | null | { cands: string[]; missed: string[] }; /** 넓게 고치기 = 줄마다 후보(없으면 아무 줄도 못 고침) */ wide?: (line: string, tried: string[], spent?: Array<string | null | undefined>) => string[] | null; link?: boolean; answer?: 'none' | 'failed'; check?: Array<'no_reply' | null> }
/** 가짜 통신사로 끝까지 — 돌려줌 = 마지막 상태 · 문자 수 · 쌓은 사실 · 마지막 확인으로 보낸 글들 */
function run(source: FixText, block: Blocks, o: Opt = {}, env: Partial<FixEnv> = {}) {
  const E: FixEnv = { ad: true, lms: true, opt080: '080-000-0000', sample: null, ...env };
  let s = startFixState({ owner: o.owner ?? 'card', all: ALL, carriers: o.carriers ?? ALL, source, env: E, known: o.known ?? { blocked: [], swaps: [] }, seed: 'KQRT', links: o.links });
  const tags = new Map<string, string>(); const checks: FixText[] = []; const to: string[][] = []; const by: Record<string, number> = { SKT: 0, KT: 0, LGU: 0 }; const facts: ReturnType<typeof factsOf> = []; const steps: string[] = [];
  const errors = [...(o.check ?? [])];
  for (let i = 0; i < 100 && !s.end; i++) {
    const { state, step } = nextFixStep(s);
    s = state; steps.push(step.do === 'words' && step.wide ? 'wide' : step.do === 'ask' && step.auto ? 'link' : step.do);
    if (step.do === 'end') break;
    if (step.do === 'recall') { s = recordRecall(s, o.recall ? o.recall(step.from, step.text) : true); continue; }
    if (step.do === 'ask') { s = recordAsk(s, o.link === false ? null : Object.fromEntries(step.urls.map((u) => [u, 'https://hlj.kr/a1b2c3']))); continue; }
    if (step.do === 'words' && step.wide) {
      const got = step.asks.map((a) => [a.cause, (o.wide ?? (() => []))(a.target, a.tried, step.wide!.spent?.map((v) => v[a.cause]))] as const);
      s = recordWide(s, got.some(([, x]) => !x) ? null : [0, 1, 2, 3].map((k) => got.map(([, x]) => x![Math.round((k * (x!.length - 1)) / 3)] ?? null))); continue;   // 첫 판 = 가장 약하게 · 끝 판 = 가장 세게
    }
    if (step.do === 'words') {
      const got = step.asks.map((a) => { const x = (o.words ?? talk)(a.target, a.tried, a.missed, a.per); return [a.cause, Array.isArray(x) ? { cands: x.slice(0, a.per), missed: [] } : x] as const; });
      s = recordWords(s, got.some(([, x]) => !x) ? null : Object.fromEntries(got.map(([i, x]) => [i, x!]))); continue;
    }
    if (step.do === 'check') {
      checks.push({ body: step.body, subject: step.subject }); to.push(step.carriers);
      const err = errors.shift();
      s = recordCheck(s, err ? { error: err, carriers: ['KT'] } : { blocked: step.carriers.filter((c) => block(`${step.subject}\n${step.body}`, c)) });
      for (const c of step.carriers) by[c]++;
      continue;
    }
    expect(step.probes.length).toBeLessThanOrEqual(FIX_SLOTS);
    for (const p of [...step.probes, step.control]) {   // 번호표 하나 = 글 하나(답이 없어 같은 글을 다시 보낼 때만 같은 번호표) · 폰이 보고한 글에서 그대로 읽힌다
      expect(fixTagOf(`[Web발신]\n${p.body}`)).toBe(p.tag);
      expect(tags.get(p.tag) ?? p.body, p.tag).toBe(p.body);
      tags.set(p.tag, p.body);
    }
    s = roundSent(s); const cs = step.probes.flatMap((p) => p.carriers); for (const c of [...cs, ...new Set(cs)]) by[c]++;   // 확인 글 = 그 묶음의 통신사마다 하나
    const answers = o.answer ? [] : step.probes.flatMap((p) => p.carriers.map((carrier) => ({ probe: p.probe, carrier, answer: block(`${p.subject}\n${p.body}`, carrier) ? 'blocked' as const : 'pass' as const })));
    s = recordRound(s, answers, o.answer === 'failed');
    facts.push(...factsOf(s));
  }
  expect(s.end).not.toBeNull();
  expect(s.rounds).toBeLessThanOrEqual(FIX_MAX_ROUNDS);
  expect(checks.length).toBeLessThanOrEqual(FIX_MAX_CHECKS);   // 답이 없어 다시 보낸 것까지
  // 적어 둔 답 = 물은 통신사마다 그 글의 진짜 답(나눠 물어도 앞의 답을 잃지 않는다)
  for (const [k, b] of Object.entries(s.seen ?? {})) for (const c of s.asked?.[k] ?? ALL) expect(b.includes(c), `${c} ${k}`).toBe(block(k, c));
  // 도착한다고 말하는 글은 그 글자 그대로 세 통신사에 한 번에 물어 본 글이다(찾는 동안 막힌 통신사에만 물었어도)
  const told = ['found', 'as_is'].includes(s.end!.kind) ? s.text : s.end!.without;
  if (told) { const t = assembleFix(told, s.env); expect(checks.some((c, i) => c.body === t.body && c.subject === t.subject && to[i].length === ALL.length)).toBe(true); }
  return { s, end: s.end!, by, sent: by.SKT + by.KT + by.LGU, facts, checks, to, steps };
}
/** 고객이 복사할 글(표기까지 붙인 꼴)이 세 통신사를 모두 지나는가 */
const arrives = (s: FixState, block: Blocks, text = s.text) => { const t = assembleFix(text, s.env); return ALL.every((c) => !block(`${t.subject}\n${t.body}`, c)); };

const T: FixText = { subject: '공식몰 안내', body: '[공식몰 혜택]\n브랜드 회원님께 드리는 겨울 소식\n\n12월 24일까지 전 품목 최대 30%\n5만원 이상 구매 시 사은품 증정\n매장과 온라인 모두 됩니다\n\n▶바로가기 https://tinyurl.com/abcd123\n무료수신거부 080-000-0000' };

describe('상태표 — 막는 부분을 찾아 그 부분만 바꾼다', () => {
  it('1125 실측 꼴 = 「혜택」과 tinyurl 이 각각 막음 → 둘 다 찾고 둘 다 바꾼다 · 나머지 글자는 그대로', () => {
    const block = or(only('KT', has('혜택')), only('KT', has('tinyurl')));
    const r = run(T, block);
    expect(r.end.kind).toBe('found');
    expect(r.s.text.body).toBe(T.body.replace('혜택', '특전').replace('https://tinyurl.com/abcd123', 'https://hlj.kr/a1b2c3'));
    expect(r.s.text.subject).toBe(T.subject);
    expect(arrives(r.s, block)).toBe(true);
    expect(changedLines(T, r.s.text).map((x) => x.before)).toEqual(['[공식몰 혜택]', '▶바로가기 https://tinyurl.com/abcd123']);
    expect(r.steps).toContain('ask');   // 주소 바꾸기 = 물은 뒤에만
  });

  it('막는 것이 없으면 = 그대로 도착(마지막 확인까지) · 글자 하나 안 바뀜', () => {
    const r = run(T, () => false);
    expect(r.end.kind).toBe('as_is');
    expect(r.s.text).toEqual(T);
    expect(r.checks).toHaveLength(1);
    expect(r.checks[0]).toEqual(assembleFix(T, r.s.env));
  });

  it.each<[string, Blocks, Opt]>([
    ['말 하나', only('KT', has('사은품')), { words: () => ['선물'] }],
    ['두 줄이 합쳐야 막힘', only('KT', has('공식몰 혜택', '최대')), {}],
    ['셋이 합쳐야 막힘', only('LGU', has('혜택', '최대', '온라인')), {}],
    ['통신사마다 다른 말', or(only('KT', has('혜택')), only('LGU', has('최대')), only('SKT', has('tinyurl'))), {}],
    ['제목이 막힘', only('KT', (t) => SUBJ(t).includes('공식몰')), {}],
    ['고친 글이 다시 막힘 → 한 번 더 좁힌다', only('KT', (t) => t.includes('혜택') || (t.includes('특전') && t.includes('사은품'))), { words: (t) => (t.includes('혜택') ? [t.replace('혜택', '특전')] : ['가나다', '라마바']) }],
  ])('%s = 찾음 · 내놓은 글이 세 통신사를 지난다', (_name, block, o) => {
    const r = run(T, block, o);
    expect(r.end.kind).toBe('found');
    expect(arrives(r.s, block)).toBe(true);
  });

  it('못 바꾸는 막힘 = 정직한 끝(후보 0 · 주소는 그대로 · 법정 줄) · 막는 부분을 말한다', () => {
    const none = run(T, only('KT', has('혜택')), { words: () => [] });
    expect(none.end).toMatchObject({ kind: 'not_found', carriers: ['KT'], exprs: ['혜택'] });
    expect(fixEndText(none.end)).toBe('‘혜택’ 대신 쓸 말을 찾지 못했어요. 이 부분을 뺀 아래 글은 세 통신사에 모두 도착했어요.');
    expect(none.end.without).toEqual({ subject: T.subject, body: T.body.replace('[공식몰 혜택]', '[공식몰') });
    expect(arrives(none.s, only('KT', has('혜택')), none.end.without)).toBe(true);
    const url = run(T, only('KT', has('tinyurl')), { link: false });
    expect(url.end.kind).toBe('not_found');
    expect(url.end.exprs).toEqual(['https://tinyurl.com/abcd123']);
    expect(url.end.without).toBeUndefined();   // 주소를 뺀 글은 내놓지 않는다(1125 Harold)
    expect(fixEndText(url.end)).toBe('KT에 도착하는 글을 찾지 못했어요. 막는 부분: ‘https://tinyurl.com/abcd123’');
    expect(url.steps).not.toContain('words');   // 막는 부분이 주소면 AI 를 부르지 않는다
    expect(run(T, only('KT', has('080'))).end.kind).toBe('not_found');
  });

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
    for (const x of ['SSG.COM▶https://www.ssg.com/event', 'ssg.com▶https://www.ssg.com/event', 'www.ssg.com▶https://www.ssg.com/event', 'ssg.com/a▶https://www.ssg.com/event', 'SSG.COM=https://www.ssg.com/event']) {   // ★ Codex 9R #2 — 앞 주소가 뒤의 주소를 삼키지 않는다
      expect(urlOfWord(x, { sample: null }), x).toBe('https://www.ssg.com/event');
      expect(run({ subject: '', body: `겨울 소식\n${x}` }, only('KT', has('https://www.ssg.com')), {}, { ad: false }).end.kind, x).toBe('found');
    }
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
              if (canShorten(u, { sample: null })) { offered++; expect(u, text).toBe(url); expect(fixExpr(text), text).toBe(host.toLowerCase()); }
              else if (/^http/i.test(scheme) && /^[a-z][\x21-\x7e]+$/.test(host) && /^[\w./?#&=+%@-]+$/.test(tail) && !/^(;|\)?에서|,[hw]|\(1)/.test(post)) throw new Error(`바꿀 수 있어야 하는 주소: ${text}`);
            }
    expect(offered).toBeGreaterThan(1000);
    for (const u of ['https://hlj.kr/a1b2c3', 'https://a.example/x?c=%기타1%', 'a.example/4qH9JuU', 'https://a.example/x,https://b.example/y']) expect(canShorten(u, { sample: null }), u).toBe(false);
    for (const [u, asked] of [['https://a.example/x?c=1&d=%2F', true], ['https://youtu.be/dQw4w9WgXc_', true], ['https://a.example/event?ids=[1,2]', false], ['쇼핑몰.한국/c?t=1', false]] as const) {
      const r = run({ subject: '', body: `겨울 소식을 전해 드립니다\n보러 가기 ${u}\n매장에서 만나요` }, only('KT', has(u)));
      expect(r.steps.includes('ask'), u).toBe(asked);
      expect(r.end.kind, u).toBe(asked ? 'found' : 'not_found');
    }
  });

  it('받는 사람마다 달라지는 주소가 막으면 짧은 주소로 바꾸지 않는다(묻지 않고 못 찾음 · 카드 · 검사 창)', () => {
    const src: FixText = { subject: '', body: '겨울 소식을 전해 드립니다\n쿠폰 받기 https://shop.example.com/c?code=%기타1%\n매장에서 만나요' };
    for (const owner of ['card', 'check'] as const) {
      const r = run(src, only('KT', has('shop.example.com')), { owner });
      expect(r.end).toMatchObject({ kind: 'not_found', carriers: ['KT'], exprs: ['https://shop.example.com/c?code=%기타1%'] });
      expect(r.steps).not.toContain('ask');
    }
  });

  it('지난번에 통한 바꿈은 제목까지 넣어 먼저 본다', () => {
    const src: FixText = { subject: '회원 혜택', body: '겨울 혜택 안내\n매장에서 만나요' }; const known = { blocked: ['혜택'], swaps: [{ expr: '혜택', to: '특전' }] };
    const block = only('KT', (t) => t.split('\n').slice(1).join('\n').includes('혜택'));
    expect(run(src, block, { known }).s.text).toEqual({ subject: '회원 특전', body: '겨울 특전 안내\n매장에서 만나요' });
  });

  it('검사 창 = 제목만 바꾼 글은 내놓지 않는다(부모 검사와 본문이 같아 도착한 글을 가를 수 없다) · 카드는 바꾼다', () => {
    const block = only('KT', (t: string) => SUBJ(t).includes('공식몰'));
    expect(run(T, block, { owner: 'check', carriers: ['KT'] }).end.kind).toBe('not_found');
    const card = run(T, block);
    expect(card.end.kind).toBe('found');
    expect(card.checks).toHaveLength(1);   // 본문이 같고 제목만 다른 확인을 두 번 하지 않는다
  });

  it('답이 없으면 한 번만 다시 보내고 끝낸다 — 응답 없음 · 접수 거절(막힘으로 적지 않는다 · 사실 0)', () => {
    const quiet = run(T, () => false, { answer: 'none' });
    expect(quiet.end.kind).toBe('no_reply');
    expect(quiet.s.rounds).toBe(2);
    expect(quiet.facts).toEqual([]);
    expect(run(T, () => false, { answer: 'failed' }).end.kind).toBe('failed');
  });

  it('마지막 확인의 장애 = 한 번 더 · 두 번이면 응답 없음(찾음이라고 하지 않는다)', () => {
    expect(run(T, only('KT', has('혜택')), { check: ['no_reply'] }).end.kind).toBe('found');
    expect(run(T, only('KT', has('혜택')), { check: ['no_reply', 'no_reply'] }).end.kind).toBe('no_reply');
  });

  it('무작위 막힘 규칙 — 언제나 상한 안에 끝난다 · 「찾음」 · 「그대로 도착」이면 그 글이 실제로 세 통신사를 지난다', () => {
    let seed = 7919; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    const V = '가나 다라 마바 사아 자차 카타 파하 거너 더러 머버 서어 저처 커터 퍼허 고노 도로 모보 소오 조초 코토 포호 구누 두루 무부 수우 주추 쿠투 푸후 30% 5만원 %이름% https://tinyurl.com/zz9'.split(' ');
    const kinds: Record<string, number> = {}; let withouts = 0;
    for (let i = 0; i < 400; i++) {
      const lines = Array.from({ length: 1 + rnd(12) }, () => Array.from({ length: rnd(9) }, () => V[rnd(V.length)]).join(' '));
      const src: FixText = { subject: rnd(3) ? `${V[rnd(28)]} ${V[rnd(28)]}` : '', body: lines.join('\n') + (rnd(2) ? '\n무료수신거부 080-000-0000' : '') };
      if (!wordsOf(src, { sample: null }).some((w) => w.f === 'b')) continue;
      const mine = [...new Set(`${src.subject} ${lines.join(' ')}`.split(/\s+/).filter(Boolean))];
      const rules = Array.from({ length: rnd(4) }, () => only(ALL[rnd(3)], has(...Array.from({ length: 1 + rnd(3) }, () => mine[rnd(mine.length)].replace('%이름%', '고객')))));
      const block = or(...rules);
      const r = run(src, block, { owner: (['card', 'check'] as const)[rnd(2)], carriers: rnd(2) ? ALL : [ALL[rnd(3)]], words: (_t, tried) => (rnd(4) ? Array.from({ length: 7 }, (_x, k) => `새말${tried.length + k}`) : []) }, { ad: !!rnd(2) });
      kinds[r.end.kind] = (kinds[r.end.kind] || 0) + 1;
      if (r.end.kind === 'found' || r.end.kind === 'as_is') expect(arrives(r.s, block), src.body).toBe(true);
      expect(['found', 'as_is', 'not_found']).toContain(r.end.kind);
      if (r.end.without) { expect(arrives(r.s, block, r.end.without), src.body).toBe(true); withouts++; }
    }
    expect(kinds.found).toBeGreaterThan(kinds.not_found);   // 표본이 한쪽 끝으로만 흐르지 않았는지
    expect(kinds.as_is).toBeGreaterThan(20);
    expect(withouts).toBeGreaterThan(20);
  });
});

// ★ 2026-12-26 — 시험 글(번호표 · 유형)과 실제로 나갈 글은 통신사에게 다른 글이다. 같은 조건의 막힌 글과 견준 답만 결론에 쓴다.
describe('문자 수 — 찾는 동안에는 막힌 통신사에만 보낸다(★1226 Harold 「문자를 도대체 몇번을 보내는거야 이거 돈이 얼마가」)', () => {
  const sms = { subject: '', body: '(광고) 한빛제화 진주점 최대30%\n브랜드데이 세일 12/25~31\n한빛상품권 가능\n무료거부0800000000' };
  it('막은 통신사가 KT 뿐이면 = 원문과 찾은 글만 세 통신사 · 나머지는 묶음도 한 통씩도 KT 에만 · 그대로 도착하는 글 = 세 통', () => {
    const body = { ...T, subject: '' }; const word = { words: (t: string) => [t.replace('가능', '사용')] };
    for (const [src, env, block, o, rest] of [
      [sms, { lms: false }, only('KT', has('상품권 가능')), word, 2],   // 한 통씩(번호표를 붙이면 90바이트를 넘는다)
      [body, {}, or(only('KT', has('혜택')), only('KT', has('tinyurl'))), {}, 2],   // 묶음
      [body, {}, only('KT', (t) => !/\[검사 [A-Z]{4}\d\d\]/.test(t) && t.includes('혜택')), {}, 2],   // 번호표 글은 도착 → 한 통씩
      [T, {}, or(only('KT', has('혜택')), only('KT', has('tinyurl'))), {}, 3],   // 제목이 있으면 원문에 번호표 → 확인 글 하나 더
    ] as Array<[FixText, Partial<FixEnv>, Blocks, Opt, number]>) {
      const r = run(src, block, o, env);
      expect([r.end.kind, r.by.SKT, r.by.LGU]).toEqual(['found', rest, rest]);
      expect(r.to[r.to.length - 1]).toEqual(ALL);
    }
    expect(run(body, () => false).sent).toBe(3);
  });
  it('찾는 동안 묻지 않은 통신사가 새로 막는 후보 = 마지막 확인이 잡고 다음 후보로 넘어간다(처음부터 다시 좁히지 않는다)', () => {
    const block = or(only('KT', has('상품권 가능')), only('SKT', has('상품권 사용')));
    const r = run(sms, block, { words: (t) => [t.replace('가능', '사용'), t.replace('가능', '이용')] }, { lms: false });
    expect([r.end.kind, r.s.text.body]).toEqual(['found', sms.body.replace('가능', '이용')]);
    expect(r.steps.filter((x) => x === 'words')).toHaveLength(1);
  });
  it('★ Codex 1R #1 — 먼저 고른 후보가 묻지 않던 통신사를 새로 막으면 = 앞의 선택부터 다시 본다(마지막 후보만 버리지 않는다)', () => {
    const plain = (f: (t: string) => boolean) => (t: string) => !/\[검사 [A-Z]{4}\d\d\]/.test(t) && f(t);
    const block = or(only('KT', plain(has('혜택'))), only('LGU', plain(has('신상품'))), only('SKT', plain(has('특전'))));
    const r = run({ subject: '', body: '겨울 혜택\n신상품 안내' }, block, { words: (t) => (t.includes('혜택') ? [t.replace('혜택', '특전'), t.replace('혜택', '우대')] : [t.replace('신상품', '새 상품')]) });
    expect([r.end.kind, r.s.text.body]).toEqual(['found', '겨울 우대\n새 상품 안내']);
    // ★ Codex 2R #1 — 앞에서 고른 말 때문에 떨어졌던 뒤쪽 후보도 되살린다
    const pair = or(only('KT', plain((t) => t.includes('혜택') || (t.includes('특전') && t.includes('새 상품')))), only('LGU', plain(has('신상품'))), only('SKT', plain((t) => /특전|신제품/.test(t))));
    const again = run({ subject: '', body: '겨울 혜택\n신상품 안내' }, pair, { words: (t) => (t.includes('혜택') ? [t.replace('혜택', '특전'), t.replace('혜택', '우대')] : [t.replace('신상품', '새 상품'), t.replace('신상품', '신제품')]) });
    expect([again.end.kind, again.s.text.body]).toEqual(['found', '겨울 우대\n새 상품 안내']);
    // 이미 막힌 것을 아는 후보는 뒤에 늘어난 통신사에 더 묻지 않는다
    const three = or(only('KT', plain((t) => /혜택|신상품/.test(t))), only('SKT', plain(has('특전'))), only('LGU', plain(has('우대'))));
    const third = run({ subject: '', body: '겨울 혜택\n신상품 안내' }, three, { words: (t) => (t.includes('혜택') ? ['특전', '우대', '이벤트'].map((x) => t.replace('혜택', x)) : [t.replace('신상품', '새 상품')]) });
    expect([third.end.kind, third.s.text.body]).toEqual(['found', '겨울 이벤트\n새 상품 안내']);
    expect(third.checks.filter((x, k) => x.body.includes('특전') && third.to[k].length < ALL.length && third.to[k].includes('LGU'))).toEqual([]);
    // 같은 뿌리 — 뺀 글 확인 · 되돌린 끝 글 확인에서 새로 막혀도 되돌아가 다시 본다
    const cut = or(only('KT', plain((t) => /혜택|신상품|새 상품/.test(t))), only('SKT', plain(has('특전'))));
    const lost = run({ subject: '', body: '겨울 혜택\n신상품 안내\n매장에서 만나요' }, cut, { words: (t) => (t.includes('혜택') ? [t.replace('혜택', '특전'), t.replace('혜택', '우대')] : [t.replace('신상품', '새 상품')]) });
    expect([lost.end.kind, lost.end.without?.body]).toEqual(['not_found', '겨울 우대\n안내\n매장에서 만나요']);
    const rows = (t: string) => ['가을 혜택', '겨울 혜택', '봄 혜택', '여름 혜택'].filter((x) => t.includes(x)).length;
    const back = or(only('KT', plain((t) => rows(t) >= 3)), only('SKT', plain((t) => t.includes('가을 혜택') && t.includes('소식'))));
    const wide = run({ subject: '', body: '가을 혜택\n겨울 혜택\n봄 혜택\n여름 혜택' }, back, { words: () => [], wide: (t) => [t.replace('혜택', '소식')] });
    expect([wide.end.kind, rows(wide.s.text.body)]).toEqual(['found', 2]);
  });
  it('★ Codex 1R #4 — 이미 답한 통신사에는 같은 글을 다시 보내지 않는다(마지막 세 통신사 확인만 예외) · 무작위', () => {
    let seed = 4099; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    const W = ['혜택', '신상품', '신제품', '겨울', '출시', '안내', '매장', '특전', '우대', '새말'];
    for (let i = 0; i < 300; i++) {
      const rule = () => { const a = W[rnd(W.length)]; const b = W[rnd(W.length)]; return rnd(2) ? has(a) : has(a, b); };
      const [f, g, h] = [rule(), rule(), rule()]; const real = (x: (t: string) => boolean) => (t: string) => !/\[검사 [A-Z]{4}\d\d\]/.test(t) && x(t);
      const block = or(only('KT', real(f)), only('LGU', real(g)), ...(rnd(2) ? [only('SKT', real(h))] : []));
      const r = run({ subject: '', body: '겨울 신상품 출시 안내\n올겨울 새로 나온 신제품\n매장에서 혜택 받기' }, block,
        { words: (t) => [t.replace(/혜택|신상품|신제품|출시|안내|매장|겨울/, '특전'), t.replace(/혜택|신상품|신제품|출시|안내|매장|겨울/, '우대')], wide: (t) => [t.replace(/ /, ' 새말 '), t.replace(/혜택|신상품/, '새말'), `${t} 네`] });
      const told = new Map<string, Set<string>>();
      r.checks.forEach((x, k) => { const key = `${x.subject}|${x.body}`; const had = told.get(key) ?? new Set(); if (r.to[k].length < ALL.length) expect(r.to[k].filter((c) => had.has(c)), `${i} ${x.body}`).toEqual([]); expect(r.to[k].filter((c) => had.has(c) && block(`\n${x.body}`, c)), `막힌 글을 또 ${i} ${x.body}`).toEqual([]); told.set(key, new Set([...had, ...r.to[k]])); });
    }
  });
  it('통신사를 나눠 물어 셋이 다 도착했어도 = 세 통신사 확인은 한 번에 따로 받는다', () => {
    const src = { subject: '', body: '겨울 소식\n매장에서 만나요' }; const s0 = startFixState({ owner: 'card', all: ALL, carriers: ALL, source: src, env: { ad: false, lms: true, opt080: null, sample: null }, known: { blocked: [], swaps: [] }, seed: 'KQRT' });
    const key = `\n${src.body}`;
    expect(nextFixStep({ ...s0, bare: true, stage: 'final', seen: { [key]: [] }, asked: { [key]: ['KT', 'SKT', 'LGU'] } }).step).toMatchObject({ do: 'check', carriers: ALL });
    expect(nextFixStep({ ...s0, bare: true, stage: 'final', seen: { [key]: [] } }).state.end?.kind).toBe('as_is');
    // 나눠 물은 답은 합친다(LG U+ 가 막은 답을 KT 의 답이 지우지 않는다)
    const both = recordCheck({ ...s0, bare: true, stage: 'narrow', probe: src, to: ['KT'], seen: { [key]: ['LGU'] }, asked: { [key]: ['LGU'] } }, { blocked: [] });
    expect([both.seen![key], both.asked![key]]).toEqual([['LGU'], ['LGU', 'KT']]);
  });
  it('★ Codex 1R #2 — 되돌리던 옛 상태(sure 칸 없음)를 이어받아도 세 통신사에 도착한 판을 잃지 않는다', () => {
    const src = { subject: '', body: '가을 혜택\n겨울 혜택\n봄 혜택' }; let s = startFixState({ owner: 'card', all: ALL, carriers: ALL, source: src, env: { ad: false, lms: true, opt080: null, sample: null }, known: { blocked: [], swaps: [] }, seed: 'KQRT' });
    const body = '가을 소식\n겨울 소식\n봄 소식'; const next = (r: Parameters<typeof recordCheck>[1]) => { const n = nextFixStep(s); s = recordCheck(n.state, r); return n.step as any; };
    s = { ...s, bare: true, stage: 'wide', carriers: ['KT'], finals: 6, seen: { [`\n${src.body}`]: ['KT'], [`\n${body}`]: [] }, wide: { from: src, was: src, stuck: ['KT'], versions: [], cur: body.split('\n'), back: [[0, 1], [2]], at: 6 } };
    expect(next({ blocked: ['KT'] }).carriers).toEqual(['KT']);
    expect(next({ blocked: [] }).body).toBe('가을 소식\n겨울 소식\n봄 혜택');
    s = recordCheck(nextFixStep(s).state, { error: 'failed', carriers: ['KT'] }); s = nextFixStep(s).state;
    expect([s.end?.kind, s.text.body]).toEqual(['found', body]);
  });
  it('두 통신사가 막으면 그 둘에만 · 넓게 고친 글도 막힌 통신사에 먼저 묻고, 거기 도착한 글만 세 통신사에', () => {
    const two = run(T, or(only('KT', has('혜택')), only('LGU', has('사은품'))));
    expect(two.end.kind).toBe('found');
    expect(two.by.SKT).toBe(3);
    const heavy = (t: string) => (t.match(/혜택|최대|사은품|증정|온라인/g) ?? []).length >= 2;
    const wide = run(T, only('KT', heavy), { words: () => [], wide: (t) => [`${t} 네`, t, t, t, t.replace(/혜택|최대|사은품|증정|온라인/g, '소식')] });
    expect(wide.to[wide.checks.findIndex((x) => x.body.includes(' 네'))]).toEqual(['KT']);   // 거기서 막힌 판은 다른 통신사에 보내지 않는다
    expect(wide.checks.filter((x) => heavy(`${x.subject}\n${x.body}`)).every((_x, i, a) => a.findIndex((y) => y.body === a[i].body) === i)).toBe(true);   // 막힌 글을 또 보내지 않는다
    expect(wide.end.kind).toBe('found');
    expect(wide.to.filter((x) => x.length === ALL.length).length).toBeLessThanOrEqual(3);   // 원문 · 도착한 판 · 되돌린 끝 글
  });
  it('두 통신사가 같은 말을 막으면 좁히는 확인도 함께 — 한 통신사만 막을 때와 확인 수가 같다(따로 좁히면 같은 글을 두 번 물어 상한에 먼저 닿는다)', () => {
    const src = { subject: '', body: ['겨울 소식을 전해요', '따뜻한 외투가 나왔어요', '매장에서 만나요', '혜택 받기', '감사합니다'].join('\n') };
    const f = (t: string) => !/\[검사 [A-Z]{4}\d\d\]/.test(t) && t.includes('혜택');
    const one = run(src, only('KT', f)); const two = run(src, (t, c) => c !== 'SKT' && f(t));
    expect([one.end.kind, two.end.kind, two.checks.length]).toEqual(['found', 'found', one.checks.length]);
    expect([two.by.SKT, two.by.LGU]).toEqual([2, two.by.KT]);
  });
  it('넓게 고친 글을 되돌린 끝 글이 다른 통신사에서 막히면 = 세 통신사에 도착한 그 판으로 끝낸다', () => {
    const src = { subject: '', body: '가을 혜택\n겨울 혜택\n봄 혜택' }; const n = (t: string) => (t.match(/혜택/g) ?? []).length;
    const block = or(only('KT', (t) => n(t) >= 2), only('SKT', (t) => n(t) === 1));   // KT = 하나까지 · SKT = 하나만 남은 글을 막는다(원문은 도착)
    const r = run(src, block, { words: () => [], wide: (t) => [t.replace('혜택', '소식')] });
    expect(r.end.kind).toBe('found');
    expect(arrives(r.s, block)).toBe(true);
  });
});

describe('같은 조건 — 번호표 붙인 글은 도착하는데 실제로 나갈 글만 막힌다', () => {
  const TAGGED = /\[검사 [A-Z]{4}\d\d\]/;
  const real = (f: Blocks): Blocks => (t, c) => !TAGGED.test(t) && f(t, c);
  /** 1224 대행 접수 실측 — 광고 · 080 까지 딱 90바이트 · 번호표를 붙이면 104바이트(LMS) */
  const R: FixText = { subject: '', body: '(광고) 랜드로바 진주점 최대30%\n브랜드데이 세일 12/25~31\n금강상품권 가능\n무료거부0806449247' };
  const SMS: Partial<FixEnv> = { ad: true, lms: false, opt080: '0806449247' };

  it('1224 실측 글 그대로 — 원문만 KT 가 막고 바꿀 말이 하나도 없던 날 = 근거 없는 「막는 부분」을 말하지 않는다', () => {
    const one = assembleFix(R, { ad: true, lms: false, opt080: '0806449247', sample: null }).body;
    // 줄 하나를 빼면 도착한다(그날 답) — 같은 유형의 막힌 글과 견준 답이라 그 줄을 말해도 된다
    const r = run(R, only('KT', (t) => t.includes(one)), { carriers: ['KT'], words: () => [] }, SMS);
    expect(r.end).toMatchObject({ kind: 'not_found', carriers: ['KT'] });
    expect(r.s.rounds).toBe(0);
    expect(r.checks[0].body).toBe(one);
    for (const x of r.end.exprs) expect(r.checks.some((c) => !c.body.includes(x)), x).toBe(true);
  });
  it('1224 실측 글 — 줄이 하나라도 남으면 막힌다(줄 하나 탓이 아니다) = 막는 부분을 말하지 않는다', () => {
    const r = run(R, only('KT', real((t) => /랜드로바|브랜드데이|금강상품권|무료거부/.test(t))), { carriers: ['KT'] }, SMS);
    expect(r.end).toMatchObject({ kind: 'not_found', carriers: ['KT'], exprs: [] });
    expect(r.end.sender).toBe(true);   // 뼈대 한 줄 + 080 줄도 막힌다
  });
  it('1224 실측 글 — 막는 말이 하나면 그 줄을 찾아 바꾸고, 시험한 글은 전부 실제로 나갈 유형 · 글자다(번호표 0)', () => {
    const block = only('KT', real(has('금강상품권')));
    const r = run(R, block, { carriers: ['KT'], words: () => ['금강 상품권 됨', '상품권도 됩니다'] }, SMS);
    expect(r.end.kind).toBe('found');
    expect(arrives(r.s, block)).toBe(true);
    expect(r.s.rounds).toBe(0);
    expect(r.checks.length).toBeLessThanOrEqual(6);
    expect(changedLines(R, r.s.text).map((x) => x.before)).toEqual(['금강상품권 가능']);
  });
  it('★ 1226 실측 — 이름이 든 말이 전부 막히면 그 줄을 뺀 글(세 통신사에 도착한 그 글자)을 알린다 · 이미 도착을 본 글은 다시 보내지 않는다', () => {
    const block = only('KT', real(has('금강상품권')));
    const r = run(R, block, { words: (_t, tried) => (tried.length ? [] : ['금강상품권 사용', '금강상품권 OK']) }, SMS);
    expect(r.end).toMatchObject({ kind: 'not_found', carriers: ['KT'], exprs: ['금강상품권 가능'], without: { subject: '', body: R.body.replace('금강상품권 가능\n', '') } });
    expect(fixEndText(r.end)).toBe('‘금강상품권 가능’ 대신 쓸 말을 찾지 못했어요. 이 부분을 뺀 아래 글은 세 통신사에 모두 도착했어요.');
    expect(r.to).toEqual([ALL, ['KT'], ['KT'], ['KT'], ALL]);   // 원문 · 그 줄 뺀 글 · 후보 둘 · 알려 줄 글
    expect([r.checks[1].body, r.checks[4].body]).toEqual(Array(2).fill(assembleFix(r.end.without!, r.s.env).body));
  });
  it('뺀 글도 막히거나 확인이 안 되면 「빼면 도착」이라고 하지 않는다 · 본문이 다 사라지는 글은 내놓지 않는다', () => {
    const src: FixText = { subject: '', body: '겨울 혜택 안내\n매장으로 오세요' }; const env = { ad: false, lms: false };
    const lost = run(T, only('KT', has('혜택')), { words: () => [], check: ['no_reply'] });
    expect([lost.end.kind, lost.end.without]).toEqual(['not_found', undefined]);
    // 따로 빼면 도착하는데 둘 다 빼면 막히는 글(통신사마다 다름)
    const both = run(src, or(only('KT', real(has('혜택'))), only('LGU', real((t) => !t.includes('혜택')))), { words: () => [] }, env);
    expect(both.end.without).toBeUndefined();
    const all = run({ subject: '', body: '혜택' }, only('KT', real(has('혜택'))), { words: () => [] }, env);
    expect([all.end.kind, all.end.without]).toEqual(['not_found', undefined]);
    // 숫자가 든 줄은 줄째 바꾼다 → 그 줄에 주소가 있으면 빼면 도착해도 주소를 뺀 글은 내놓지 않는다(1125 Harold)
    const link = run({ subject: '', body: '겨울 소식이에요\n30% 할인 보기 https://shop.example/a' }, only('KT', real(has('30%'))), { words: () => [] }, env);
    expect([link.end.kind, link.end.exprs, link.end.without]).toEqual(['not_found', ['30% 할인 보기 https://shop.example/a'], undefined]);
    // ★ Codex 7R #1 · #2 — 칸의 값이 주소 · 대문자로 쓴 주소도 같다(나갈 글에서 주소가 줄면 내놓지 않는다)
    for (const [line, bad, sample] of [['쿠폰 받기 %기타1%', '쿠폰', { '%기타1%': 'https://shop.example/c?code=A7' }], ['쿠폰 받기 30% NIKE.COM', '30%', null], ['쿠폰 받기 30% HANJUL.AI', '30%', null], ['쿠폰 받기 %기타1%', '쿠폰', { '%기타1%': 'HANJUL.AI' }]] as const) {
      const body = `겨울 소식이에요\n${line}`; const e = { ad: false, lms: true, sample };
      const gone = run({ subject: '', body }, only('KT', real(has(bad))), { words: () => [] }, e);
      expect([gone.end.exprs, gone.end.without], line).toEqual([[line], undefined]);
      const kept = run({ subject: '', body }, only('KT', real(has('겨울'))), { words: () => [] }, e);   // 주소가 남는 글은 내놓는다
      expect(kept.end.without?.body, line).toBe(line);
    }
  });
  it('★ Codex 7R #3 — 하나는 바꾸고 하나는 뺀 글 = 문장이 「빼기만 하면」이라고 하지 않는다 · 내놓은 글은 둘 다 반영한 그 글', () => {
    const src: FixText = { subject: '', body: '공식몰 안내\n겨울 혜택' };
    const block = or(only('KT', has('혜택')), only('KT', has('공식')));
    const r = run(src, block, { words: (t) => (t.includes('혜택') ? [t.replace('혜택', '특전')] : ['공식 매장', '공식 가게']) }, { ad: false, lms: true });
    expect(r.end).toMatchObject({ kind: 'not_found', exprs: ['공식몰'], without: { body: '안내\n겨울 특전' } });
    expect(arrives(r.s, block, r.end.without)).toBe(true);
    expect(fixEndText(r.end)).toBe('‘공식몰’ 대신 쓸 말을 찾지 못했어요. 이 부분을 뺀 아래 글은 세 통신사에 모두 도착했어요.');
  });
  it('★ 1226 운영 실측 — 첫 물음에서 나온 쓸 말을 버리지 않고 여섯까지 보낸다(다시 묻지 않는다) · 두 물음을 합쳐도 여섯', () => {
    const block = only('KT', real((t) => t.includes('금강상품권') && !t.includes('통용'))); const say = ['OK', '사용', '결제', '이용', '통용', '인정', '취급'].map((x) => `금강상품권 ${x}`);
    const r = run(R, block, { words: () => say }, SMS);
    expect([r.end.kind, r.s.text.body.split('\n')[2], r.steps.filter((x) => x === 'words').length]).toEqual(['found', '금강상품권 통용', 1]);
    let asked = 0; const all = run(R, only('KT', real(has('금강상품권'))), { words: (_t, tried) => { asked += 1; return tried.length === 0 ? say.slice(0, 4) : ['인정', '취급', '유효'].map((x) => `금강상품권 ${x}`); } }, SMS);
    expect([asked, all.checks.filter((c) => c.body.includes('금강상품권')).length - 1]).toEqual([2, 6]);   // 원문 한 통은 뺀다
    expect(all.end.without?.body).toBe(R.body.replace('금강상품권 가능\n', ''));
  });
  it('★ Codex 9R #1 — 막는 부분이 둘이면 보내 볼 수를 부분마다 센다(한 부분이 다섯을 썼어도 다른 부분은 제 몫을 그대로)', () => {
    const bad = (w: string) => (t: string) => [...t.matchAll(new RegExp(`${w}(\\S*)`, 'g'))].some((m) => !m[1].startsWith('통함'));
    const block = or(only('KT', real(bad('혜택'))), only('LGU', real(bad('온라인')))); const pers: number[][] = [];
    const r = run(T, block, { words: (t, tried, _m, per) => {
      pers.push([t.includes('혜택') ? 0 : 1, tried.length, per]);
      if (t.includes('혜택')) return tried.length ? [t.replace('혜택', '혜택통함')] : [1, 2, 3, 4, 5].map((k) => t.replace('혜택', `혜택${k}`));
      return pers.filter((x) => x[0] === 1).length < 2 ? [] : [t.replace('온라인', '온라인1'), t.replace('온라인', '온라인통함')];
    } });
    expect(pers).toEqual([[0, 0, 6], [1, 0, 6], [0, 5, 1], [1, 0, 6]]);
    expect(r.end.kind).toBe('found');
    expect(arrives(r.s, block)).toBe(true);
  });
  it('★ 1226 AI 가 답하지 않은 것은 「찾아 봤다」로 세지 않는다 · 세 번 이어지면 멈춤(다시 할 수 있다) · 떨어진 후보는 다음 물음에 실린다', () => {
    const block = only('KT', real(has('금강상품권')));
    const says = [null, null, { cands: [], missed: ['백화점 상품권 가능 (3바이트 넘음)'] }, null, ['금강 상품권 됨']]; const heard: string[][] = [];
    const r = run(R, block, { words: (_t, _tried, missed) => { heard.push(missed); return says.shift()!; } }, SMS);
    expect(r.end.kind).toBe('found');
    expect(heard).toEqual([[], [], [], ['백화점 상품권 가능 (3바이트 넘음)'], ['백화점 상품권 가능 (3바이트 넘음)']]);
    const down = run(R, block, { words: () => null }, SMS);
    expect(down.end).toMatchObject({ kind: 'stopped', exprs: ['금강상품권 가능'] });
    expect(fixEndText(down.end)).toBe('바꿀 말을 찾는 AI가 답하지 않아 멈췄어요. 잠시 뒤 다시 해 주세요.');
    expect(down.steps.filter((x) => x === 'words')).toHaveLength(3);
  });
  it('★ Codex 1R #3 — 통신사마다 막는 말이 서로 반대인 후보 = 앞 글로 되돌아가지 않고 다음 후보로 · 후보가 그 둘뿐이면 끝낸다', () => {
    const block = or(only('KT', real(has('혜택'))), only('LGU', real(has('특전'))));
    const swap = (more: string[]) => (t: string) => [t.replace(/혜택|특전/, (x) => (x === '혜택' ? '특전' : '혜택')), ...more.map((x) => t.replace(/혜택|특전/, x))];
    const src: FixText = { subject: '', body: '겨울 혜택 안내\n매장으로 오세요' };
    const r = run(src, block, { words: swap(['우대']) }, { ad: false, lms: false });
    expect([r.end.kind, r.s.text.body]).toEqual(['found', src.body.replace('혜택', '우대')]);
    const none = run(src, block, { words: swap([]) }, { ad: false, lms: false });
    expect(none.end).toMatchObject({ kind: 'not_found', carriers: ['KT'] });
    expect(none.steps.filter((x) => x === 'words')).toHaveLength(2);
    expect(new Set(none.checks.map((x, i) => `${none.to[i]}|${x.body}`)).size).toBe(none.checks.length);
  });
  it('★ Codex 1R #4 — 말이 하나뿐인 글 = 빈 글을 도착으로 치지 않고 뼈대 한 줄로 실제로 물어본다(무엇이든 막히면 막는 부분을 말하지 않는다)', () => {
    const src: FixText = { subject: '', body: `https://shop.example/${'a'.repeat(55)}` }; const env = { ad: false, lms: false };
    const all = run(src, only('KT', real(() => true)), { link: false }, env);
    expect(all.end).toMatchObject({ kind: 'not_found', carriers: ['KT'], exprs: [] });
    expect(all.checks.map((x) => x.body)).toEqual([src.body, '안내드립니다.']);
    const block = only('KT', real(has('shop.example')));
    const one = run(src, block, {}, env);
    expect([one.end.kind, one.s.text.body]).toEqual(['found', 'https://hlj.kr/a1b2c3']);
  });
  it('★ Codex 1R #5 — 3사 확인 상한 = 답이 없어 다시 보낸 것까지 센다(상한째가 답 없음이면 더 보내지 않는다)', () => {
    const block = or(only('KT', real(has('혜택'))), only('LGU', real(has('온라인'))), only('SKT', real(has('최대'))), only('KT', real(has('새말'))), only('LGU', real(has('새말'))));
    const words = (_t: string, tried: string[]) => ['가', '나', '다'].map((x) => `새말${x}${tried.length}`);
    const r = run(T, block, { words, wide: (l) => ['가', '나', '다', '라'].map((x) => `${l} 새말${x}`), check: Array.from({ length: 40 }, (_x, i) => (i > 8 && i % 2 ? 'no_reply' : null)) });
    expect(r.checks).toHaveLength(FIX_MAX_CHECKS);
    expect(r.end.kind).toBe('no_reply');
  });
  it.each<[string, Blocks]>([
    ['말 하나', only('KT', has('사은품'))],
    ['둘이 합쳐야 막힘', only('KT', has('공식몰 혜택', '최대'))],
    ['따로따로 둘이 막음', or(only('KT', has('혜택')), only('KT', has('온라인')))],
    ['통신사마다 다른 말', or(only('KT', has('혜택')), only('LGU', has('최대')))],
    ['주소', only('SKT', has('tinyurl'))],
  ])('장문 · %s = 번호표 붙인 글이 모두 도착해도 실제 글로 다시 좁혀 찾는다', (_n, f) => {
    const r = run(T, real(f), { words: (_t, tried) => ['가나다', '라마바', '사아자'].map((x) => `${x}${tried.length}`) });
    expect(r.end.kind).toBe('found');
    expect(arrives(r.s, real(f))).toBe(true);
  });
  it('무작위 — 번호표 붙인 답이 전부 거짓이어도 상한 안에 끝나고, 찾은 글은 실제로 도착하고, 「막는 부분」은 막는 말을 담은 줄만 말한다', () => {
    let seed = 104729; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    const V = '가나 다라 마바 사아 자차 카타 파하 거너 더러 머버 서어 저처 커터 퍼허 고노 도로 모보 소오 조초 코토 포호 구누 두루 무부 수우 주추 쿠투 푸후'.split(' ');
    const kinds: Record<string, number> = {}; let withouts = 0;
    for (let i = 0; i < 400; i++) {
      const sms = !!rnd(2);
      const lines = Array.from({ length: 1 + rnd(sms ? 3 : 10) }, () => Array.from({ length: 1 + rnd(sms ? 3 : 7) }, () => V[rnd(V.length)]).join(' '));
      const src: FixText = { subject: '', body: lines.join('\n') };
      const mine = lines.join(' ').split(' ');
      const bad = Array.from({ length: 1 + rnd(2) }, () => ({ c: ALL[rnd(3)], w: Array.from({ length: 1 + rnd(2) }, () => mine[rnd(mine.length)]) }));
      const block = real(or(...bad.map((b) => only(b.c, has(...b.w)))));
      const r = run(src, block, { owner: rnd(2) ? 'card' : 'check', words: (_t, tried) => (rnd(4) ? ['새말', '딴말'].map((x) => `${x}${tried.length}`) : []) }, { ad: !!rnd(2), lms: !sms });
      kinds[r.end.kind] = (kinds[r.end.kind] || 0) + 1;
      if (r.end.kind === 'found') expect(arrives(r.s, block), src.body).toBe(true);
      expect(['found', 'not_found'], src.body).toContain(r.end.kind);
      if (r.end.without) { expect(arrives(r.s, block, r.end.without), src.body).toBe(true); withouts++; }
      for (const x of r.end.exprs) expect(bad.some((b) => b.w.some((w) => x.includes(w))), `${src.body}\n→ ${x}`).toBe(true);
    }
    expect(kinds.found).toBeGreaterThan(200);
    expect(withouts).toBeGreaterThan(20);
  });
});

// ★ 2026-12-26 §16 — 어떤 문구가 와도: 실제로 막혔던 글의 꼴(상호 · 주소는 바꿈) × 막는 방식 아홉. 막는 방식 = 통신사가 무엇을 보는지 모르므로 하나를 고르지 않는다.
describe('어떤 문구가 와도 — 막는 방식 아홉', () => {
  const REAL: FixText[] = [
    '[다온스] 주말 깜짝 2+2 혜택\n\n오늘 밤 12시까지만 진행되는 주말 깜짝 이벤트!\n다온스 베스트셀러를 2+2로 넉넉하게 챙겨두세요.\n\n22만원 이상 구매 고객님께는\n간편한 케어 & 키즈 젤리 추가 증정!\n\n■ 유산균이야기 2+2\nhttps://bit.example/3WjUF\n■ 액티브 비타민 2+2\nhttps://bit.example/4z1gr\n\n무료거부 080-000-0000',
    '네이버 브랜드스토어 단독, 다온스 라운지 회원님께 드리는 혜택. 이번 기회에 넉넉하게 한 번에 챙겨두세요.\n\n22만원 이상 구매 시\n간편한 케어 & 키즈 젤리 추가 증정!\n\n■ 유산균이야기\nhttps://bit.example/3WjUF\n\n무료거부 080-000-0000',
    '[가람제화] 최대 60% 할인! 올해 마지막 SALE\n\n11/22(일) 종료! 놓치면 끝!\n구두부터 겨울부츠까지 최대 60% 할인!\n\n마지막 3일! 놓치면 아쉬운 혜택\n신규 회원가입 고객 추가 혜택\n양말 or 구두약 증정 (선착순)\n가람상품권 사용 가능\n\n겨울 신발을 특별 균일가 69,000원부터 만나보세요\n무료거부 080-000-0000',
    '기다림 끝, 가장 특별한 혜택.\n파우라 블랙 프라이데이가 시작됩니다.\n\n■ 블프 한정 세럼 20% 더블 기획\nhttps://tiny.example/38jyr\n\n[공식몰 단독 혜택]\n■ 최대 35% 할인\n■ 추천 본품 구매 시 최대 50% 용량 사이즈업\n■ 15만원 이상 구매 시 한정 블랭킷 2종 증정\n\n파우라\n무료 수신거부 : 080-000-0000',
  ].map((body) => ({ subject: '', body }));
  const PROMO = /혜택|할인|증정|추가|한정|단독|최대|구매|사은품|특별|마지막|종료|SALE|이벤트|기회|깜짝/g;
  const score = (t: string) => (t.match(PROMO) ?? []).length;
  /** 숫자의 값은 같고 표기만 다르게(운영 물음 3번 규칙과 같은 꼴) */
  const respell = (w: string) => w.replace(/(\d+)\+(\d+)/g, '$1개 사면 $2개 더').replace(/(\d+)만원/g, '$10,000원').replace(/%/g, '퍼센트').replace(/(\d+),000원/g, '$1천원');
  /** AI 흉내 — 이름 · 주소 · 날짜는 두고 바꾼다 · 바꾼 말 셋에 하나는 또 광고 말 · 뒤 후보일수록 많이 */
  const aiFor = (src: FixText) => {
    let n = 0;
    const put = (line: string, every: number) => line.split(/(\s+)/).map((w, i) => (!w.trim() || /https?:|\d\/\d/.test(w) || NAME.test(w) ? w : /\d|%/.test(w) ? respell(w) : (i / 2) % every < 1 ? (/[가-힣A-Z]/.test(w) ? (++n % 3 === 0 && score(w) ? '우리혜택' : `새말${n}`) : w) : w)).join('');
    return { words: (t: string, tried: string[]) => Array.from({ length: 6 }, (_x, k) => put(t, k + tried.length > 2 ? 1 : 2)), wide: (t: string) => [put(t, 2), put(t, 1), put(t, 1), put(t, 1)] };
  };
  const NAME = /다온스|가람제화|가람상품권|파우라|네이버|유산균이야기|블랙|프라이데이/;
  const softOf = (t: FixText) => [...new Set(t.body.split('\n').filter((l) => !/거부/.test(l)).join(' ').split(/\s+/).filter((w) => /^[가-힣]{2,}$/.test(w) && !NAME.test(w) && t.body.split(w).length === 2))];
  const HOW: Record<string, { min: number; make: (t: FixText, k: number) => ((x: string) => boolean) | null }> = {
    '말 하나': { min: 1, make: (t, k) => has(softOf(t)[(k * 5) % softOf(t).length]) },
    '말 둘이 합쳐야': { min: 1, make: (t, k) => has(softOf(t)[k], softOf(t)[softOf(t).length - 1 - k]) },
    '말 둘이 따로': { min: 1, make: (t, k) => (x) => x.includes(softOf(t)[k]) || x.includes(softOf(t)[softOf(t).length - 1 - k]) },
    '주소': { min: 1, make: (t) => { const u = /https:\/\/[^/]+/.exec(t.body)?.[0]; return u ? has(u) : null; } },
    '숫자가 든 말': { min: 0.6, make: (t, k) => { const w = ['2+2', '22만원', '60%', '35%', '15만원', '69,000원'].filter((x) => t.body.includes(x)); return w[k] ? has(w[k]) : null; } },
    '광고 말이 많음': { min: 0.9, make: (t, k) => { const cut = Math.max(2, Math.ceil(score(t.body) * [0.5, 0.65, 0.8, 0.95][k])); return (x) => score(x) >= cut; } },
    '글 전체 모양': { min: 0.9, make: (t, k) => { const ws = [...new Set(t.body.split(/\s+/).filter((w) => w.length > 1))]; const cut = ws.length * [0.6, 0.7, 0.8, 0.9][k]; return (x) => ws.filter((w) => x.includes(w)).length >= cut; } },
  };
  it.each(Object.entries(HOW).flatMap(([n, h]) => [[n, '번호표 글도 막힘', h, false], [n, '실제 글만 막힘', h, true]] as const))('%s · %s → 찾는다 · 찾은 글은 정말로 도착한다', (name, _when, h, bareOnly) => {
    let all = 0; let found = 0; const lost: string[] = [];
    for (const src of REAL) for (let k = 0; k < 4; k++) {
      const f = h.make(src, k); if (!f) continue;
      const block = only('KT', bareOnly ? (t) => !/\[검사 [A-Z]{4}\d\d\]/.test(t) && f(t) : f);
      const r = run(src, block, aiFor(src)); all++;
      if (r.end.kind === 'found') { found++; expect(arrives(r.s, block)).toBe(true); } else lost.push(`${k} ${src.body.slice(0, 12)} ${r.end.kind} c${r.checks.length} ${r.end.exprs.join('/')}`);
    }
    expect(all).toBeGreaterThan(2);
    expect(found / all, `${name}\n${lost.join('\n')}`).toBeGreaterThanOrEqual(h.min);
  });
  it('무엇을 보내도 막히면 문구가 아니라 번호 쪽이라고 말한다 · 고쳐 쓰는 데 AI 를 부르지 않는다', () => {
    for (const f of [() => true, (t: string) => !/\[검사 [A-Z]{4}\d\d\]/.test(t)]) {
      const r = run(REAL[1], only('KT', f), { wide: () => { throw new Error('부르지 않는다'); }, words: () => { throw new Error('부르지 않는다'); } });
      expect(r.end).toMatchObject({ kind: 'not_found', carriers: ['KT'], exprs: [], sender: true });
      expect(fixEndText(r.end)).toBe('문구를 한 줄로 줄여 보내도 KT에 도착하지 않았어요. 문구보다 발신번호 쪽 문제일 수 있어요. 다른 발신번호로 다시 해 보세요.');
    }
  });
  it('이름이 막혀 어떻게 고쳐 써도 막히면 전처럼 그 부분과 뺀 글을 알린다', () => {
    const block = only('KT', has('가람상품권')); const src = REAL[2];
    const r = run(src, block, { words: () => ['가람상품권 됨', '가람상품권 OK'], wide: (l) => [`${l} 네`, `${l} 예`] });
    expect(r.end.kind).toBe('not_found');
    expect(r.end.exprs.join()).toContain('가람상품권');
    expect(arrives(r.s, block, r.end.without!)).toBe(true);
  });
  it('넓게 고친 글이 도착하면 바꾼 줄을 되돌려 꼭 필요한 줄만 남긴다 · 되돌리다 상한이나 장애를 만나도 도착한 글은 잃지 않는다', () => {
    const src = REAL[3]; const f = (t: string) => (t.match(/혜택|최대|한정|증정/g) ?? []).length >= 7;
    const ai = { words: () => [], wide: (l: string) => [l.replace(/혜택/g, '소식').replace(/최대/g, '많게는').replace(/한정/g, '이번').replace(/시작/g, '열림')] };
    const r = run(src, only('KT', f), ai);
    expect(r.end.kind).toBe('found');
    expect(arrives(r.s, only('KT', f))).toBe(true);
    const all = ai.wide(src.body)[0].split('\n').filter((l, i) => l !== src.body.split('\n')[i]).length;
    expect(changedLines(src, r.s.text).length).toBeLessThan(all);
    // 고쳐 쓴 글이 도착한 바로 다음(되돌려 보는 글)부터 접수 거절 · 답 없음 · 상한
    const block = only('KT', (t) => !/\[검사 [A-Z]{4}\d\d\]/.test(t) && f(t)); const wide = (t: FixText) => /소식|많게는|열림/.test(t.body);
    const clean = run(src, block, ai); const at = clean.checks.findIndex((t, i) => wide(t) && !f(t.body) && clean.to[i].length === ALL.length);   // 세 통신사에 다 도착한 판
    expect(at).toBeGreaterThan(0);
    for (const err of [['failed'], ['no_reply', 'no_reply']] as const) {
      const bad = run(src, block, { ...ai, check: [...Array(at + 1).fill(null), ...err] });
      expect([bad.end.kind, bad.s.text]).toEqual(['found', { subject: '', body: clean.checks[at].body.replace(/^\(광고\) ?/, '') }]);
    }
    // 막힌 통신사에만 물어 도착한(되돌린) 글까지 간 뒤 접수가 끊겨도 = 세 통신사에 다 도착한 앞의 판
    expect([clean.to[at + 1], f(clean.checks[at + 1].body)]).toEqual([['KT'], false]);
    const cut = run(src, block, { ...ai, check: [...Array(at + 2).fill(null), ...Array(9).fill('failed')] });
    expect([cut.end.kind, cut.s.text.body]).toEqual(['found', clean.checks[at].body.replace(/^\(광고\) ?/, '')]);
    const late = run(src, block, { ...ai, check: [...Array(5).fill(null), ...Array.from({ length: 40 }, (_x, i) => (i < 2 * (FIX_MAX_CHECKS - at - 2) && i % 2 === 0 ? 'no_reply' as const : null))] });
    expect([late.end.kind, late.checks.length <= FIX_MAX_CHECKS, arrives(late.s, block)]).toEqual(['found', true, true]);
  });
  const untagged = (f: (t: string) => boolean) => only('KT', (t) => !/\[검사 [A-Z]{4}\d\d\]/.test(t) && f(t));
  it('★ Codex 넓게 1R #1 — 이미 건 검사가 있으면(배포 순간 열일곱째) 그 답부터 받는다 · 새 글이 앞 검사의 답을 가져가지 않는다', () => {
    let s = startFixState({ owner: 'card', all: ALL, carriers: ALL, source: REAL[2], env: { ad: true, lms: true, opt080: '080-000-0000', sample: null }, known: { blocked: [], swaps: [] }, seed: 'KQRT' });
    s = nextFixStep({ ...s, bare: true }).state;
    s = nextFixStep(recordCheck(s, { blocked: ['KT'] })).state;
    expect([s.stage, s.probe === null]).toEqual(['narrow', false]);
    const { state, step } = nextFixStep({ ...s, finals: 17 });
    expect([state.stage, step]).toEqual(['narrow', { do: 'check', ...assembleFix(s.probe!, s.env), carriers: ['KT'] }]);
    expect(nextFixStep(recordCheck(state, { blocked: ['KT'] })).state.stage).toBe('wide');   // 답을 받은 뒤에 넘어간다
  });
  it('★ Codex 막힌 통신사 3R #1 — 줄마다 막는 말이 든 여덟 줄 = 좁히는 데 열여섯 번을 썼으면 넓게 고치기로 넘어가 찾는다', () => {
    const src = { subject: '', body: ['의류', '가방', '신발', '모자', '시계', '잡화', '지갑', '양말'].map((x) => `${x}특가`).join('\n') };
    const block = untagged((t) => /특가/.test(t)); const o = { words: (t: string) => [t.replace('특가', '특가전'), t.replace('특가', '할인')] };
    const r = run(src, block, { ...o, wide: (l) => [l.replace('특가', '할인')] });
    expect([r.end.kind, arrives(r.s, block)]).toEqual(['found', true]);
  });
  it('★ Codex 넓게 1R #2 — 제목과 본문을 함께 고쳐 도착한 뒤 제목만 되돌린 글이 막혀도 도착한 글을 잃지 않는다', () => {
    const src = { subject: '공식몰 소식', body: '겨울 신상품 안내\n매장으로 오세요' }; const block = untagged((t) => t.includes('공식몰'));
    const r = run(src, block, { words: () => [], wide: (l) => [`${l.replace('공식몰', '우리 매장')} 네`] });
    expect([r.end.kind, arrives(r.s, block)]).toEqual(['found', true]);
  });
  it('★ Codex 넓게 1R #3 — 한 줄에서 두 곳을 바꾸면 합친 줄의 뜻을 본 뒤에만 쓴다 · 뜻을 잃었으면 그 줄을 원래 글에서 통째로 새로 쓴다', () => {
    const line = '회원전용 겨울 신상품 코트 자켓 니트 모자 장갑 (회원만구매가능)'; const src = { subject: '', body: line }; const block = untagged((t) => t.includes('회원전용') || t.includes('회원만'));
    const seen: string[][] = []; const wide: string[] = [];
    const o = { words: (t: string) => [t.replace('회원전용', '해당').replace('회원만', '')], wide: (l: string) => { wide.push(l); return [l.replace('회원전용', '회원님을 위한').replace('회원만구매가능', '회원님께 판매')]; } };
    const bad = run(src, block, { ...o, recall: (a, b) => { seen.push([a.body, b.body]); return b.body.includes('회원'); } });
    expect(seen).toEqual([[src.body, '해당 겨울 신상품 코트 자켓 니트 모자 장갑 (구매가능)']]);
    expect(wide).toEqual([line]);
    expect([bad.end.kind, bad.s.text.body]).toEqual(['found', '회원님을 위한 겨울 신상품 코트 자켓 니트 모자 장갑 (회원님께 판매)']);
    const good = run(src, block, { ...o, words: (t) => [t.replace('회원전용', '회원님').replace('회원만', '회원님께')] });
    expect([good.end.kind, good.steps.includes('recall'), good.steps.includes('wide')]).toEqual(['found', true, false]);
    expect(good.s.text.body).toBe('회원님 겨울 신상품 코트 자켓 니트 모자 장갑 (회원님께구매가능)');
    // 고쳐 쓴 줄도 다 막히면 = 못 찾음 · 막는 부분을 그대로 말한다
    const none = run(src, block, { ...o, wide: () => [], recall: () => false });
    expect([none.end.kind, none.end.exprs, none.end.without?.body]).toEqual(['not_found', ['회원전용 겨울 신상품', '장갑 (회원만구매가능'], '코트 자켓 니트 모자']);
  });
  it('★ Codex 넓게 1R #3 — 넓게 고칠 글 = 통한 말은 살리고, 한 줄에 둘을 바꾼 줄만 원래 줄로 · 그 줄에서 막힌 말을 알려 준다', () => {
    const line = '회원전용 겨울 신상품 코트 자켓 니트 모자 장갑 (회원만구매가능)'; const src = { subject: '', body: `${line}\n겨울 혜택 안내\n매장에서 만나요` };
    const asked: Array<[string, string[]]> = [];
    const r = run(src, only('KT', (t) => /회원전용|회원만|혜택|매장에서|아무판/.test(t)), {
      words: (t, tried) => (t.includes('매장') ? (tried.length ? [] : ['매장에서도']) : [t.replace('회원전용', '해당').replace('회원만', '').replace('혜택', '특전')]), wide: (l, tried) => { asked.push([l, tried]); return [`${l} 아무판`]; } });
    expect(asked.slice(0, 3).map(([l]) => l)).toEqual([line, '겨울 특전 안내', '매장에서 만나요']);
    expect(asked[2][1]).toEqual(['매장에서', '매장에서도']);
    expect([r.end.kind, r.end.exprs, r.end.without]).toEqual(['not_found', ['매장에서'], undefined]);   // 합친 줄의 뜻을 본 적이 없으니 뺀 글도 내놓지 않는다
  });
  it('★ Codex 넓게 1R #4 — 짧은 주소가 원래 주소보다 길어도 90바이트를 넘는 단문을 보내지 않는다', () => {
    const src = { subject: '', body: `https://a.kr\n${'겨울소식을전합니다'.repeat(4)}혜택` }; const env = { ad: false, lms: false };
    const r = run(src, untagged((t) => t.includes('a.kr') || t.includes('혜택')), { words: () => [], wide: (l) => [l.replace('혜택', '소식')] }, env);
    expect(r.steps).toEqual(expect.arrayContaining(['ask', 'wide']));
    expect(Math.max(...r.checks.map((c) => eucKrByteLength(c.body)))).toBeLessThanOrEqual(90);
    // ★ Codex 넓게 2R #2 — 길어서 원래 주소로 되돌리면 견줄 글도 원래 주소(다른 주소끼리 견주면 다른 곳으로 가는 글로 읽힌다)
    expect(r.s.wide).toMatchObject({ from: src, was: src });
    const fits = { subject: '', body: 'https://a.kr\n겨울 혜택' };
    const w = run(fits, untagged((t) => t.includes('a.kr') || t.includes('혜택')), { words: () => [], wide: () => [] }, env).s.wide!;
    expect([w.from.body, w.was.body]).toEqual(['https://hlj.kr/a1b2c3\n겨울 혜택', 'https://hlj.kr/a1b2c3\n겨울 혜택']);
  });
  it('★ 1227 맺음말과 영문 구호는 고쳐 쓰지 않는다 · 혜택 말이 든 끝 줄 · 광고 말이 든 영문 줄은 묻는다', () => {
    const ask = (body: string) => { const asked: string[] = []; run({ subject: '', body }, untagged((t) => t.includes('겨울')), { words: () => [], wide: (l) => { asked.push(l); return []; } }); return asked; };
    expect(ask('겨울 소식을 전합니다\nSUPERNATURAL\n톤28 드림')).toEqual(['겨울 소식을 전합니다']);
    expect(ask('겨울 소식\nTIMELESS SALE\n할인 쿠폰 드림')).toEqual(['겨울 소식', 'TIMELESS SALE', '할인 쿠폰 드림']);
    expect(ask('겨울 소식 드림\n매장에서 만나요')).toEqual(['겨울 소식 드림', '매장에서 만나요']);
    // 막는 부분으로 찾은 줄이면 구호라도 바꾼다
    const asked: string[] = []; run({ subject: '', body: '겨울 소식을 전합니다\nSUPERNATURAL' }, untagged((t) => t.includes('SUPERNATURAL')), { words: () => [], wide: (l) => { asked.push(l); return []; } });
    expect(asked).toEqual(['겨울 소식을 전합니다', 'SUPERNATURAL']);
  });
  it('★ Codex 넓게 1R #6 · #7 — 숫자뿐인 줄도 묻는다(주소뿐인 줄은 빼고) · 줄은 괄호와 느낌표까지 통째로 · 가장 세게 바꾼 다섯째 후보까지 보내 본다', () => {
    const asked: string[] = []; const src = { subject: '', body: '[다온스] 주말 소식!\n2+2\nhttps://bit.example/3WjUF\n■ 30%' };
    const r = run(src, untagged((t) => /소식!|2\+2|30%|[가나다라]판/.test(t)), { words: () => [], wide: (l) => { asked.push(l); return ['가판', '나판', '다판', '라판', '끝'].map((x) => `${l.replace(/소식!|2\+2|30%/, '')}${x}`); } });
    expect(asked).toEqual(['[다온스] 주말 소식!', '2+2', '■ 30%']);
    expect([r.end.kind, r.s.text.body]).toEqual(['found', '[다온스] 주말 끝\n끝\nhttps://bit.example/3WjUF\n■ 끝']);
  });
});

describe('단축 URL 먼저 · 상호는 나중에 · 막히면 다시 쓰기(★1227 실측 · Harold 「URL 바꿔보잔 말도 안하고 내려갔다가 다시 찾기로 올라왔네」)', () => {
  /** 1227 폴라초이스 실측 글 · 막힘 규칙 = 그날 KT 답과 모두 맞는 것(둘째 주소 · 구호 · 끝 상호 가운데 하나만 빠져도 도착) */
  const POLA: FixText = { subject: '', body: '기다림 끝, 가장 특별한 혜택.\n폴라초이스 블랙 프라이데이가 시작됩니다.\n\n■ 블프 한정 나이아신아마이드 20% 더블 기획\nhttps://tinyurl.com/4emwaaas\n\n[공식몰 혜택]\n■ 최대 35% 할인\n■ 본품 사이즈업 프로모션\n■ 홀리데이 듀오 구매 시 미니 4종 추가 증정\nhttps://tinyurl.com/22fvk82\n\nSKINCARE THAT KEEPS ITS PROMISES\n폴라초이스' };
  const KT_POLA = only('KT', (t) => (t.match(/tinyurl/g) ?? []).length === 2 && t.includes('SKINCARE') && /\n폴라초이스(\n|$)/.test(t));

  it('원문이 막히면 주소부터 바꿔 세 통신사에 보낸다 — 도착하면 거기서 끝(확인 두 번 · 여섯 통 · AI 0 · 묻지 않는다)', () => {
    const r = run(POLA, KT_POLA, { links: 'yes' });
    expect(r.end.kind).toBe('found');
    expect(r.steps).toEqual(['check', 'link', 'check', 'end']);
    expect(r.sent).toBe(6);
    expect(r.s.text.body).toBe(POLA.body.replace(/https:\/\/tinyurl\.com\/\w+/g, 'https://hlj.kr/a1b2c3'));
  });
  it('도착하는 글의 주소는 건드리지 않는다 · 목록에 없는 주소(고객사 도메인 · 네이버) · 받는 사람마다 다른 주소는 먼저 바꾸지 않는다', () => {
    expect(run(POLA, () => false, { links: 'yes' })).toMatchObject({ end: { kind: 'as_is' }, steps: ['check', 'end'] });
    for (const u of ['https://www.brand.example/event', 'https://naver.me/abcd', 'https://hlj.kr/bAHgWdrl', 'https://bit.ly/%기타1%', 'https://bit.ly', 'https://rabbit.ly/ab']) {
      expect(run({ subject: '', body: `겨울 혜택 안내\n${u}` }, only('KT', has('혜택')), { links: 'yes' }).steps, u).not.toContain('link');
    }
  });
  it('http 없이 적은 단축 URL 도 바꾼다(1202 렌즈007) — 넣는 글자도 http 없이 · 목적지에는 https 를 붙인다', () => {
    const t: FixText = { subject: '', body: '렌즈007\n10,000원 쿠폰\n오늘만 사용가능\n\nbit.ly/3YsEZ4M' };
    expect(canShorten('bit.ly/3YsEZ4M', { sample: null })).toBe(true);
    expect(canShorten('brand.example/event', { sample: null })).toBe(false);   // 모르는 곳 = https 로 열리는지 알 수 없다
    expect(linkTarget('bit.ly/3YsEZ4M')).toBe('https://bit.ly/3YsEZ4M');
    expect(linkTarget('http://bit.ly/3YsEZ4M')).toBe('http://bit.ly/3YsEZ4M');
    expect(shortLinksOf(t, { sample: null })).toEqual(['bit.ly/3YsEZ4M']);
    expect(run(t, or(only('LGU', has('bit.ly')), only('SKT', has('bit.ly'))), { links: 'yes' })).toMatchObject({ end: { kind: 'found' }, steps: ['check', 'link', 'check', 'end'] });
  });
  it('주소를 바꿔도 막히면 바꾼 글에서 이어 찾는다(1227 A.P.C. 꼴 = 주소와 말이 따로 막힘) · 제목이 있어도 · 번호표 글은 도착하는 날에도 · 검사 창에서도', () => {
    const src: FixText = { subject: '', body: '타임리스 세일 20% 시작\n\n올겨울 입고 싶은 니트를 준비했어요.\n회원 혜택으로 만나보세요!\n\n▶TIMELESS SALE\nhttps://bit.ly/4CDK3pE' };
    const block = only('KT', (t) => t.includes('bit.ly') || t.includes('혜택'));
    const untagged: Blocks = (t, c) => !fixTagOf(t) && block(t, c);
    for (const [name, o, b, subject] of [['카드', {}, block, ''], ['제목', {}, block, '타임리스 안내'], ['번호표 도착', {}, untagged, '타임리스 안내'], ['검사 창', { owner: 'check', carriers: ['KT'], links: 'ask' }, block, '']] as Array<[string, Opt, Blocks, string]>) {
      const r = run({ ...src, subject }, b, { links: 'yes', ...o });
      expect(r.end.kind, name).toBe('found');
      expect(r.s.text.body, name).toBe(src.body.replace('혜택', '특전').replace('https://bit.ly/4CDK3pE', 'https://hlj.kr/a1b2c3'));
      expect(r.steps.filter((x) => x === 'link' || x === 'ask'), name).toEqual([o.links === 'ask' ? 'ask' : 'link']);   // 한 번만
    }
  });
  it('검사 창 = 찾기 전에 먼저 묻는다 · 그대로 두겠다고 하거나 못 만들면 주소를 두고 찾는다 · 단문이 90바이트를 넘으면 바꾸지 않는다', () => {
    const src: FixText = { subject: '', body: '회원 혜택 안내\nhttps://bit.ly/4CDK3pE' }; const block = only('KT', has('혜택'));
    expect(run(src, only('KT', has('bit.ly')), { owner: 'check', carriers: ['KT'], links: 'ask' })).toMatchObject({ end: { kind: 'found' }, steps: ['ask', 'check', 'end'], sent: 3 });   // 바꾼 글은 세 통신사에 바로 묻는다
    const no = run(src, block, { owner: 'check', carriers: ['KT'], links: 'ask', link: false });
    expect(no.steps[0]).toBe('ask');
    expect(no.end.kind).toBe('found');
    expect(no.s.text.body).toBe('회원 특전 안내\nhttps://bit.ly/4CDK3pE');
    const sms: FixText = { subject: '', body: '겨울 회원 혜택을 오늘 매장에서 바로 만나 보세요\nbit.ly/ab' };
    expect(eucKrByteLength(assembleFix(sms, no.s.env).body)).toBeLessThanOrEqual(90); expect(eucKrByteLength(assembleFix({ ...sms, body: sms.body.replace('bit.ly/ab', 'https://hlj.kr/a1b2c3') }, no.s.env).body)).toBeGreaterThan(90);
    const s = run(sms, block, { links: 'yes' }, { lms: false });
    expect(s.steps).toContain('link');
    expect(s.s.text.body).toContain('bit.ly/ab');
    expect(s.end.kind).toBe('found');
  });
  it('지난번에 통한 바꿈이 있어도 주소를 바꾼 글에 함께 넣는다', () => {
    const src: FixText = { subject: '', body: '회원 혜택 안내\n매장에서 만나요\nhttps://bit.ly/4CDK3pE' };
    const r = run(src, only('KT', (t) => t.includes('bit.ly') || t.includes('혜택')), { links: 'yes', known: { blocked: ['혜택'], swaps: [{ expr: '혜택', to: '특전' }] } });
    expect(r.end.kind).toBe('found');
    expect(r.s.text.body).toBe('회원 특전 안내\n매장에서 만나요\nhttps://hlj.kr/a1b2c3');
    expect(r.steps).not.toContain('words');
  });
  it('지난번 바꿈은 주소를 바꾼 글에서 다시 뜻과 길이를 본다(Codex 1R #2) — 검사 창에서도 잃지 않는다 · 합친 글이 안 되면 바꾼 글만으로 찾는다', () => {
    const src: FixText = { subject: '', body: '회원 혜택 안내\n매장에서 만나요\nhttps://bit.ly/4CDK3pE' }; const block = only('KT', (t) => t.includes('bit.ly') || t.includes('혜택'));
    const known = { blocked: ['혜택'], swaps: [{ expr: '혜택', to: '특전' }] }; const from: string[] = [];
    const c = run(src, block, { owner: 'check', carriers: ['KT'], links: 'ask', known, recall: (a) => { from.push(a.body); return true; } });
    expect([c.end.kind, c.steps.slice(0, 2), c.steps.includes('words')]).toEqual(['found', ['ask', 'recall'], false]);
    expect(from).toEqual([src.body.replace('https://bit.ly/4CDK3pE', 'https://hlj.kr/a1b2c3')]);
    const long = run(src, block, { links: 'yes', known, recall: (a) => a.body.includes('bit.ly') });   // 원문에서는 됐지만 바꾼 글에서는 안 됨
    expect([long.end.kind, long.steps.includes('words')]).toEqual(['found', true]);
  });
  it('짧은 주소로 바꿀 수 없는 주소는 맨 나중 — 다른 곳을 바꿔 풀 수 있으면 주소에서 끝내지 않는다(Codex 1R #4)', () => {
    const r = run({ subject: '', body: '겨울 소식\nbrand.example/event\n매장 이야기\n브랜드 드림' }, only('KT', has('brand.example', '드림')), { words: (t) => [t.replace('드림', '올림')] });
    expect(r.end.kind).toBe('found');
    expect(r.s.text.body).toBe('겨울 소식\nbrand.example/event\n매장 이야기\n브랜드 올림');
  });
  it('무작위 — 주소를 먼저 바꿔도 상한 안에 끝나고, 찾았다는 글은 실제로 도착하고, 도착한 원문은 그대로 둔다', () => {
    let seed = 41; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    const W = ['혜택', '최대', '증정', 'bit.ly', 'tinyurl', '매장', '회원', 'hlj.kr'];
    for (let i = 0; i < 300; i++) {
      const src: FixText = { subject: rnd(3) ? '' : '겨울 회원 소식', body: '겨울 회원 혜택 안내\n최대 30% 할인\nhttps://bit.ly/4CDK3pE\n매장에서 사은품 증정\ntinyurl.com/22fvk82\n브랜드 드림' };
      const pick = () => { const a = W[rnd(W.length)], b = W[rnd(W.length)]; return rnd(2) ? has(a) : has(a, b); };
      const rules: Record<string, (t: string) => boolean> = { SKT: rnd(3) ? () => false : pick(), KT: pick(), LGU: rnd(3) ? () => false : pick() };
      const tagless = rnd(3) === 0; const block: Blocks = (t, c) => !(tagless && fixTagOf(t)) && rules[c](t);
      const r = run(src, block, { links: 'yes', words: (t) => [t.replace(/혜택|최대|증정|매장|회원/, '새말')].filter((x) => x !== t), wide: (t) => [t.replace(/혜택|최대|증정|매장|회원/g, '새말')].filter((x) => x !== t) });
      if (r.end.kind === 'found' || r.end.kind === 'as_is') expect(arrives(r.s, block), `${i}`).toBe(true);
      if (r.end.kind === 'as_is') expect(r.steps).not.toContain('link');
    }
  });

  it('끝에 혼자 선 상호 · 맺음말 · 구호는 다른 곳이 있으면 고르지 않는다 — 주소를 그대로 두겠다고 한 글도 상호보다 주소를 먼저 묻는다', () => {
    const asked: string[] = [];
    const r = run(POLA, KT_POLA, { words: (t) => { asked.push(t); return []; } });
    expect(r.steps).toContain('ask');
    expect(asked).toEqual([]);
    expect(r.end.kind).toBe('found');
    // 상호를 뺄 때만 도착하고 바꿀 말이 없으면(상호가 그대로 든 후보는 fixWords 가 버린다) = 뺀 글이 도착한다는 사실만
    const last = run(POLA, only('KT', (t) => /\n폴라초이스(\n|$)/.test(t)), { words: () => [], wide: () => [] });
    expect(last.end).toMatchObject({ kind: 'not_found', exprs: ['폴라초이스'] });
    expect(last.end.without?.body.endsWith('PROMISES')).toBe(true);
    // 생김새가 상호 같은 줄(글에 두 번 나온 끝 줄)도 차례만 밀린다 → 막는 곳이면 바꾸고 · 지난번 바꿈도 그대로 쓴다(Codex 2R #2)
    const end: FixText = { subject: '', body: '신청은 오늘 마감 예정입니다\n매장 이야기\n오늘 마감' }; const shut = only('KT', (t) => t.split('\n').includes('오늘 마감'));
    expect(run(end, shut, { words: () => ['종료'] }).end.kind).toBe('found');
    expect(run(end, shut, { known: { blocked: ['마감'], swaps: [{ expr: '마감', to: '종료' }] } })).toMatchObject({ end: { kind: 'found' }, s: { text: { body: '신청은 오늘 종료 예정입니다\n매장 이야기\n오늘 종료' } } });
  });

  it('고쳐 쓴 네 판이 모두 막히면 그 판들을 알려 주고 한 번 더 쓴다 — 남은 확인이 넉넉할 때만 · 막힌 판과 같은 글은 다시 보내지 않는다', () => {
    const src: FixText = { subject: '', body: '모든 회원께 드리는 겨울 특별 혜택\n오늘까지 최대 30% 추가 할인\n지금 매장에서 바로 만나보세요\n선착순 증정 이벤트 진행 중' };
    const spent: Array<Array<string | null | undefined> | undefined> = [];
    const wide = (t: string, _tried: string[], was?: Array<string | null | undefined>) => { spent.push(was); return was ? [`${t} 다시`, ...was.filter((x): x is string => !!x)] : [`${t} 하나`, `${t} 둘`, `${t} 셋`, `${t} 넷`]; };
    const r = run(src, only('KT', (t) => t.split('\n').some((l) => l && !/다시|안내드립니다|광고|거부/.test(l)) ), { words: () => [], wide });
    expect(r.steps.filter((x) => x === 'wide')).toHaveLength(2);
    expect(spent.slice(0, 4)).toEqual([undefined, undefined, undefined, undefined]);
    expect(spent[4]).toHaveLength(4);
    expect(r.end.kind).toBe('found');
    // 또 막히면 거기서 끝(세 번째는 없다) · 같은 글은 한 번만 보낸다
    const lost = run(src, only('KT', (t) => !/안내드립니다/.test(t)), { words: () => [], wide });
    expect(lost.steps.filter((x) => x === 'wide')).toHaveLength(2);
    expect(lost.end.kind).toBe('not_found');
    expect(new Set(lost.checks.map((x) => x.body)).size).toBe(lost.checks.length);
  });

  it('끝 문장 — 막는 부분을 뺀 글도 막혔으면 한 곳이 아니라고 말한다(1227 톤28) · 화면은 되돌아간 까닭을 말한다', () => {
    const end = { kind: 'not_found' as const, carriers: ['KT'], exprs: ['회원 혜택'], more: true as const };
    expect(fixEndText(end)).toBe('KT에 도착하는 글을 찾지 못했어요. 막는 부분: ‘회원 혜택’. 이 부분을 빼도 막혔어요. 막는 곳이 여러 군데인 글이에요.');
    expect(fixEndText(end, true)).toBe('KT에 도착하는 글을 찾지 못했습니다. 막는 부분: ‘회원 혜택’. 이 부분을 빼도 막혔습니다. 막는 곳이 여러 군데인 글입니다.');
    const base = startFixState({ owner: 'card', all: ALL, carriers: ALL, source: { subject: '', body: '회원 혜택\n겨울 소식' }, env: { ad: true, lms: true, opt080: '', sample: null }, known: { blocked: [], swaps: [] }, seed: 'KQRT' });
    const asked = nextFixStep({ ...base, stage: 'drop', bare: true, carriers: ['KT'], causes: [{ piece: [0, 1], by: { KT: { base: 'whole', keep: [0, 1, 2, 3] } }, url: null, cands: [], tried: [], asks: 2, to: null }] });
    expect(asked.step.do).toBe('check');
    const over = (blocked: string[]) => nextFixStep(recordCheck(asked.state, { blocked })).state.end;
    expect(over(['KT'])).toMatchObject({ kind: 'not_found', exprs: ['회원 혜택'], more: true });
    expect(over([])!.without!.body.trim()).toBe('겨울 소식');
    expect(over([])!.more).toBeUndefined();
    // 되돌아간 까닭
    const s0 = startFixState({ owner: 'card', all: ALL, carriers: ALL, source: POLA, env: { ad: true, lms: true, opt080: '', sample: null }, known: { blocked: [], swaps: [] }, seed: 'KQRT', links: 'yes' });
    const linked = { ...POLA, body: POLA.body.replace(/https:\S+/g, 'https://hlj.kr/a1b2c3') };
    const at = (x: Partial<FixState>) => fixProgress({ ...s0, linkFirst: undefined, carriers: ['KT'], stage: 'narrow', ...x }).note;
    expect(at({})).toBeNull();
    expect(at({ linked, text: linked })).toBe('단축 URL을 바꿔도 KT가 막아서 다른 곳을 찾고 있어요.');
    expect(at({ linked, text: { ...linked, body: linked.body.replace('혜택', '특전') } })).toBe('바꾼 글도 KT가 막아서 다른 곳을 찾고 있어요.');
    expect(at({ bare: true })).toBe('실제로 나갈 글 그대로 한 통씩 보내며 찾고 있어요. 조금 더 걸려요.');
    expect(at({ stage: 'swap' })).toBeNull();
    expect(at({ stage: 'wide', wide: { from: POLA, was: POLA, stuck: ['KT'], versions: null, cur: null, back: [], at: 0 } })).toBe('한 곳만 바꿔서는 도착하지 않아서 글 전체를 고쳐 쓰고 있어요.');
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
  it('이름에 빈칸이 있는 칸 = 한 덩어리 — 시험 글 어디에도 반쪽이 나가지 않는다 · 고친 글에도 칸이 글자 그대로 남는다', () => {
    const src: FixText = { subject: '', body: '%고객명%님 안녕하세요\n%최근 구매일% 구매 감사 혜택 안내\n쿠폰 2026%VIP% 드려요' };
    const env: Partial<FixEnv> = { sample: sampleOf(target, src.body) };
    expect(wordsOf(src, { sample: env.sample! }).map((w) => src.body.split('\n')[w.line].slice(w.from, w.to))).toEqual(['%고객명%님', '안녕하세요', '%최근 구매일%', '구매', '감사', '혜택', '안내', '쿠폰', '2026%VIP%', '드려요']);
    for (const lms of [true, false]) for (const hit of ['혜택', '감사', '2026-12-01', '쿠폰', 'A7']) {
      const half: string[] = [];
      const block: Blocks = (t, c) => { if (/최근|구매일|%/.test(t)) half.push(t); return c === 'KT' && t.includes(hit); };
      const words = (x: string) => talk(x).filter((y) => Object.keys(env.sample!).every((v) => x.includes(v) === y.includes(v)));   // fixWords 의 글자 검사(아래 시험)를 지난 후보만
      const r = run(src, block, { words }, { ...env, lms });
      expect(half, hit).toEqual([]);
      if (r.end.kind === 'found') for (const v of Object.keys(env.sample!)) expect(r.s.text.body.split(v).length, `${hit} ${v}`).toBe(src.body.split(v).length);
    }
  });
  it('바꿀 말이 칸 이름을 건드리면 버린다 · 받는 사람마다 다른 주소(숫자 바로 뒤의 칸)는 짧은 주소로 바꾸지 않는다', () => {
    const env: FixEnv = { ad: false, lms: true, opt080: '', sample: { '%최근 구매일%': '2026-12-01', '%VIP%': 'A7' } };
    const a: FixText = { subject: '', body: '%최근 구매일% 구매 감사 혜택' };
    expect(keepsMeaning(a, { ...a, body: '%최근 구매일% 구매 고마운 혜택' }, env)).toBe(true);
    expect(keepsMeaning(a, { ...a, body: '%최근 구매 날짜% 구매 감사 혜택' }, env)).toBe(false);
    expect(canShorten('https://a.example/1%VIP%/x', env)).toBe(false);
    expect(canShorten('https://a.example/1/x', env)).toBe(true);
  });
  it('★ Codex 4R #1 — 주소 안에 이름에 빈칸이 있는 칸 = 주소를 칸 가운데서 자르지 않는다 · 짧은 주소를 묻지 않는다 · AI 에는 주소 통째로 가린다', () => {
    const link = 'https://shop.example/c?code=%VIP 코드%'; const env = { sample: { '%VIP 코드%': 'A7' } };
    expect(urlOfWord(link, env)).toBe(link);
    expect(canShorten(urlOfWord(link, env)!, { ...env })).toBe(false);
    expect(urlMask(env).hide(`혜택 ${link} 확인 %VIP 코드%`)).toBe('혜택 (주소1) 확인 %VIP 코드%');
    const r = run({ subject: '', body: `겨울 소식 안내\n${link}\n매장에서 만나요` }, only('KT', has('shop.example')), {}, env);
    expect(r.steps).not.toContain('ask');
    expect(r.end.kind).toBe('not_found');
    expect(r.end.exprs).toEqual([link]);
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

describe('배움 — 확인한 답을 다음 글에 쓴다(뿌리 = 결과를 다음 판단에 쓰지 않음)', () => {
  const block = only('KT', has('혜택'));
  const NEXT: FixText = { subject: '새해 인사', body: '새해 첫 혜택을 준비했습니다\n1월 5일까지 매장에서 만나요\n무료수신거부 080-000-0000' };
  it('첫 글에서 쌓은 사실로 둘째 글은 묶음이 준다 · 기억을 끄면 줄지 않는다', () => {
    const first = run(T, block);
    const alone = first.facts.filter((f) => f.kind === 'alone' && f.verdict === 'blocked').map((f) => f.expr);
    const swap = first.facts.find((f) => f.kind === 'swap' && f.verdict === 'pass')!;
    expect(alone).toContain('혜택');
    expect(swap).toMatchObject({ expr: '혜택', to: '특전' });
    const known = { blocked: ['혜택'], swaps: [{ expr: swap.expr, to: swap.to }] };
    const second = run(NEXT, block, { known });
    const cold = run(NEXT, block);
    expect(second.end.kind).toBe('found');
    expect(second.s.text.body).toContain('첫 특전을 준비');   // 붙은 조사는 새 말에 맞춘다
    expect(second.s.rounds).toBe(2);   // 원문(막은 통신사 가리기) · 지난번 바꿈
    expect(cold.s.rounds).toBeGreaterThan(2);
    expect([second.by.SKT, second.by.LGU]).toEqual([3, 3]);   // ★ Codex 1R #3 — 지난번 바꿈도 막은 통신사에만
    expect(run({ ...NEXT, subject: '' }, block, { known }).s.rounds).toBe(1);
  });
  it('기억이 있어도 확인은 건너뛰지 않는다(막는 말이 달라졌으면 다시 찾는다) · 바꿈의 통과는 「혼자 통과」로 적지 않는다', () => {
    const r = run(NEXT, only('KT', (t) => t.includes('혜택') || t.includes('특전')), { known: { blocked: ['혜택'], swaps: [{ expr: '혜택', to: '특전' }] } });
    expect(r.end.kind).toBe('found');
    expect(r.s.text.body).not.toMatch(/혜택|특전/);
    expect(run(T, block).facts.some((f) => f.kind === 'alone' && f.verdict === 'pass' && f.expr === '특전')).toBe(false);
  });
  it('화면 진행 = 이 글에 든 지난번 막힌 말만', () => {
    const s = startFixState({ owner: 'card', all: ALL, carriers: ALL, source: NEXT, env: { ad: true, lms: true, opt080: '', sample: null }, known: { blocked: ['혜택', '단독'], swaps: [] }, seed: 'KQRT' });
    expect(fixProgress(s)).toMatchObject({ phase: 'resend', known: ['혜택'], found: [] });
  });
  it('같은 말이 제목과 본문을 함께 막아도 화면 · 끝 문장에는 한 번만', () => {
    const src: FixText = { subject: '공식몰 혜택 안내', body: '[공식몰 혜택]\n겨울 소식\n무료수신거부 080-000-0000' };
    const r = run(src, only('KT', has('혜택')), { words: () => [] });
    expect(r.s.causes.length).toBeGreaterThan(1);
    expect(r.end.exprs).toEqual(['혜택']);
    expect(fixProgress(r.s).found).toEqual([{ carriers: ['KT'], text: '혜택' }]);
  });
});

describe('번호표 — 폰 보고의 주인', () => {
  it('시험 글 · 확인 글은 읽고, 일반 검사의 확인 문자 · 고객 글은 읽지 않는다', () => {
    expect(fixTagOf('[Web발신]\n(광고) [검사 KQRT12]\n안내드립니다.\n혜택')).toBe('KQRT12');
    expect(fixTagOf('[Web발신]\n[한줄로 검사 확인] KQRT99')).toBe('KQRT99');
    for (const t of ['[Web발신]\n[한줄로 검사 확인] ABCD12', '[Web발신]\n[한줄로 검사 확인] ABC12F', '(광고) 겨울 검사 예약 SALE50 안내\n건강검사 2026', '', null as any]) expect(fixTagOf(t), String(t)).toBeNull();
    // 앞 글자 = 16진 글자 0(지금 확인 문자의 난수와 같아질 수 없다)
    for (let n = 0; n < 16; n++) expect(fixSeed(() => n)).not.toMatch(/[A-F]/);
  });
});

describe('묶음 판정 · 마지막 확인 판정', () => {
  const row = (o: Partial<Parameters<typeof judgeFixRound>[0][number]>) => ({ id: 'x', probe: 0, control: false, carrier: 'KT', phone: 'p', okAtMs: 1000, failed: false, phoneAtMs: null, ...o });
  const heard = row({ id: 'c', probe: -1, control: true, phoneAtMs: 5000 });
  const got = (rows: any[], now: number) => judgeFixRound(rows, 0, now)?.results.map((x) => x.result) ?? null;
  it('막힘 = 통신사 전달 성공 + 확인 글 도착 + 30초 · 그 전 = 아직 · 확인 글이 안 오면 120초 뒤 모름(막힘 0)', () => {
    expect(got([row({}), heard], 34_000)).toBeNull();
    expect(got([row({}), heard], 35_000)).toEqual(['blocked', 'pass']);
    const quiet = [row({}), row({ id: 'c', probe: -1, control: true })];
    expect(got(quiet, 119_000)).toBeNull();
    expect(got(quiet, 120_000)).toEqual(['unknown', 'unknown']);
    expect(judgeFixRound(quiet, 0, 120_000)).toMatchObject({ answers: [], silent: [{ carrier: 'KT', phone: 'p' }] });
    expect(got([row({ okAtMs: null, failed: true }), heard], 40_000)).toEqual(['failed', 'pass']);
  });
  it('폰은 장문을 한 통씩 받는다 — 1222 폰 시험 SKT 실측(통신사 성공 5 ~ 14초 · 도착 14 ~ 81초)에서 멀쩡한 글을 막힘으로 적지 않고 · 막힌 글만 막힘', () => {
    const REAL = [[5, 32], [14, 63], [7, 35], [8, 30], [10, 81], [9, 38], [12, 54], [5, 14]];
    const play = (blocked: number[]) => {
      for (let t = 0; t <= 240; t += 5) {
        const seen = (s: number | null) => (s !== null && s <= t ? s * 1000 : null);
        const rows = [...REAL.map(([ok, at], i) => row({ id: String(i), probe: i, carrier: 'SKT', okAtMs: seen(ok), phoneAtMs: seen(blocked.includes(i) ? null : at) })),
          row({ id: 'c', probe: -1, control: true, carrier: 'SKT', okAtMs: seen(3), phoneAtMs: seen(5) })];
        const j = judgeFixRound(rows, 0, t * 1000);
        if (j) return { at: t, blocked: j.results.filter((x) => x.result === 'blocked').map((x) => Number(x.id)), other: j.results.filter((x) => x.result !== 'blocked' && x.result !== 'pass').length };
      }
      return null;
    };
    expect(play([])).toEqual({ at: 85, blocked: [], other: 0 });
    expect(play([0, 3, 6])).toEqual({ at: 115, blocked: [0, 3, 6], other: 0 });
    expect(play([4])).toEqual({ at: 95, blocked: [4], other: 0 });
  });
  it('폰이 두 대면 한 대라도 받으면 통과', () => {
    const rows = [row({ id: 'a', phoneAtMs: 3000 }), row({ id: 'b', phone: 'q' }), heard, { ...heard, id: 'd', phone: 'q' }];
    expect(judgeFixRound(rows, 0, 40_000)!.answers).toEqual([{ probe: 0, carrier: 'KT', answer: 'pass' }]);
  });
  it('마지막 확인 = 세 통신사가 모두 통과라야 성공 · 빠진 통신사 = 장애 · 확인 중 = 기다림', () => {
    const R = (carrier: string, result: string | null) => ({ carrier, result });
    expect(judgeFixCheck('completed', [R('SKT', 'pass'), R('KT', 'pass'), R('LGU', 'pass')], ALL)).toEqual({ blocked: [] });
    expect(judgeFixCheck('completed', [R('SKT', 'pass'), R('KT', 'pass')], ALL)).toEqual({ error: 'no_reply', carriers: ['LGU'] });
    expect(judgeFixCheck('completed', [R('SKT', 'pass'), R('KT', 'unconfirmed'), R('LGU', 'blocked')], ALL)).toBeNull();
    expect(judgeFixCheck('completed', [R('SKT', 'pass'), R('KT', 'error'), R('LGU', 'blocked')], ALL)).toEqual({ error: 'no_reply', carriers: ['KT'] });   // 막은 통신사가 함께 있어도 같은 글을 한 번 더
    expect(judgeFixCheck('completed', [R('SKT', 'pass'), R('KT', 'blocked'), R('LGU', 'blocked')], ALL)).toEqual({ blocked: ['KT', 'LGU'] });
    expect(judgeFixCheck('active', [R('SKT', 'pass'), R('KT', null), R('LGU', null)], ALL)).toBeNull();
  });
});

describe('뜻 지키기 — 바꾼 말이 약속을 바꾸면 버린다', () => {
  const E: FixEnv = { ad: true, lms: true, opt080: '080-000-0000', sample: null };
  const t = (body: string): FixText => ({ subject: '', body });
  it.each([
    ['전 품목 무료 배송', '전 품목 무료 배송 쿠폰'], ['회원 혜택 안내', '회원 할인 안내'], ['선착순 100명 증정', '100명 증정'], ['일부 품목 제외', '일부 품목'], ['11/22까지 세일', '11/22 세일'], ['11/22 세일', '11/22까지 세일'], ['1+1 행사', '2+1 행사'], ['22만원 이상 증정', '20만원 이상 증정'], ['회원 전용 쿠폰', '고급 쿠폰'], ['최대 30% 할인', '최대 40% 할인'], ['12월 24일까지', '곧 끝나요'],
    ['5만원 이상 구매 시', '구매 시'], ['%이름% 고객님', '고객님'], ['겨울 소식', '겨울 소식\n한 줄 더'], ['겨울 소식', ''], ['바로가기 https://a.example/x', '바로가기 https://b.example/x'],
  ])('버림: %s → %s', (a, b) => expect(keepsMeaning(t(a), t(b), E)).toBe(false));
  it.each([['회원 혜택 안내', '회원 특전 안내'], ['단독 상품 공개', '특별 상품 공개'],
    // ★ 1226 §16 — 값이 같은 다른 표기 · 혜택 말을 풀어 쓴 것(같은 뜻인지는 AI 뜻 확인이 정한다)
    ['유산균 2+2', '유산균 2개 사면 2개 더'], ['최대 60% 할인', '60%까지 할인'], ['11/22(일) 종료! 놓치면 끝!', '11/22(일)에 끝나요, 놓치면 끝!'], ['22만원 이상 구매 시', '220,000원 이상 구매 시'], ['최대 30% 할인', '최대 30퍼센트 할인'], ['키즈 젤리 추가 증정!', '키즈 젤리도 함께 드려요'], ['전 품목 무료 배송', '전 품목 배송비 없이 보내드려요']])('됨: %s → %s', (a, b) => expect(keepsMeaning(t(a), t(b), E)).toBe(true));
  it('★ 1227 실측(톤28) 괄호에 든 혜택 값이 있는 줄도 바꿀 수 있다 · 값이나 종류가 달라지면 버린다', () => {
    const a = '모든 분께 증정되었던 VIP 마스터 쿠폰(10%)이 오늘 소멸됩니다';
    for (const b of ['모든 분께 드렸던 VIP 마스터 쿠폰(10%)이 오늘 만료됩니다', '모든 분께 드렸던 VIP 마스터 쿠폰(10퍼센트)이 오늘 소멸됩니다']) expect(keepsMeaning(t(a), t(b), E), b).toBe(true);
    for (const b of ['모든 분께 드렸던 VIP 마스터 쿠폰(20%)이 오늘 만료됩니다', '모든 분께 드렸던 VIP 마스터 쿠폰이 오늘 만료됩니다', '모든 분께 드렸던 10% 적립 VIP 마스터 쿠폰이 오늘 만료됩니다']) expect(keepsMeaning(t(a), t(b), E), b).toBe(false);
    expect(keepsMeaning(t('할인쿠폰(3,000원) 도착'), t('할인쿠폰(3,000원) 안내'), E)).toBe(true);
  });
  it('단문은 표기까지 붙여 90바이트 안인 후보만', () => {
    const sms = { ...E, lms: false };
    const a = '겨울 특별 소식 안내드려요 매장에서 만나요';
    expect(keepsMeaning(t(a), t(a.replace('특별', '새')), sms)).toBe(true);
    expect(keepsMeaning(t(a), t(a.replace('특별', '아주 많이 기다리셨던 바로 그 특별하고 반가운')), sms)).toBe(false);
  });

  const who = (say: (system: string, user: string) => string) => ({ companyId: '00000000-0000-0000-0000-0000000000aa', userId: '00000000-0000-0000-0000-0000000000ab', callModel: async (system: string, user: string) => ({ text: say(system, user), inputTokens: 1, outputTokens: 1 }) });
  const src = t('[공식몰 혜택]\n▶바로가기 https://tinyurl.com/abcd123');
  const asks = [{ cause: 0, field: 'b' as const, row: 0, line: '[공식몰 혜택]', from: 5, to: 7, target: '혜택', tried: ['우대'], missed: [] as string[], per: 3 }];
  const base = { text: src, env: E, asks, swaps: [], dead: new Set<string>(), blocked: ['단독'] };
  it('바꿀 말 = 그 자리 글자만 · 막힌 말 · 뜻이 달라지는 말 · AI 가 「다르다」고 한 말을 뺀다 · 통한 적 있는 바꿈이 맨 앞 · 주소는 보내지 않는다', async () => {
    const users: string[] = [];
    const w = who((system, user) => {
      users.push(user);
      return system.includes('같은 약속') ? '{"1": true, "2": true, "3": false}' : '{"1": ["우대", "할인", "프로모션", "이벤트 소식"]}';
    });
    expect(await fixWords(w, { ...base, asks: [{ ...asks[0] }, { ...asks[0], cause: 1, row: 1, line: '▶바로가기 https://tinyurl.com/abcd123', from: 1, to: 5, target: '바로가기', tried: [] }], swaps: [{ expr: '혜택', to: '특전' }] })).toEqual({ 0: { cands: ['특전', '프로모션'], missed: ['우대 (이미 막힘)', '할인 (뜻이나 꼭 남길 글자가 달라짐)', '이벤트 소식 (뜻이 달라짐)'] }, 1: { cands: [], missed: [] } });
    expect(users.join('\n')).not.toContain('tinyurl');
    expect(users[0]).toContain('[공식몰 【혜택】]');
    expect(users[0]).toContain('이미 막힌 말: 우대');
  });
  it('막힌 말이 통째로 든 후보는 바꾼 말이 아니다(★1227 폴라초이스 = 「폴라초이스입니다」) — 띄어 써도 · 기억에서 나와도 · 표기를 바꾼 숫자는 남는다(쉼표만 달라도 · Codex 3R #1)', async () => {
    const w = who((system) => (system.includes('같은 약속') ? '{"1": true, "2": true, "3": true, "4": true, "5": true}' : '{"1": ["폴라초이스입니다", "폴라 초이스 소식", "폴라초이스에서"], "2": ["30퍼센트", "최대 30%"]}'));
    const text = t('최대 30% 할인\n폴라초이스'); const a = (cause: number, row: number, line: string, target: string) => ({ ...asks[0], cause, row, line, target, from: line.indexOf(target), to: line.indexOf(target) + target.length, tried: [] });
    const got = await fixWords(w, { ...base, text, asks: [a(0, 1, '폴라초이스', '폴라초이스'), a(1, 0, '최대 30% 할인', '30%')], swaps: [{ expr: '폴라초이스', to: '폴라초이스코리아' }] });
    expect(got![0].cands).toEqual([]);
    expect(got![0].missed).toHaveLength(4);
    expect(got![0].missed.every((x) => x.includes('막힌 말이 그대로 들어 있음'))).toBe(true);
    expect(got![1].cands).toEqual(['30퍼센트']);
    const won = await fixWords(who((system) => (system.includes('같은 약속') ? '{"1": true}' : '{"1": ["10000원"]}')), { ...base, text: t('10,000원 쿠폰'), asks: [a(0, 0, '10,000원 쿠폰', '10,000원')] });
    expect(won![0].cands).toEqual(['10000원']);
    // 넓게 고칠 때 = 그 줄 전체가 막힌 말로 확인된 줄만(다른 줄은 끝에 말이 붙어도 고친 줄이다)
    const from = t('겨울 소식\n폴라초이스'); const v = JSON.stringify({ 1: '겨울 소식 안내', 2: '폴라초이스 드림' });
    const wide = await fixWide(who((system) => (system.includes('같은 약속') ? '{"1": true, "2": true}' : system.includes('어색한 줄') ? '{"1": [], "2": [], "3": [], "4": []}' : `{"1": ${v}, "2": ${v}, "3": ${v}, "4": ${v}}`)),
      { env: E, asks: wideAsks(from).map((x) => (x.row === 1 ? { ...x, tried: ['폴라초이스'] } : x)), wide: { from, was: from }, dead: new Set(), blocked: [] });
    expect(wide![0]).toEqual(['겨울 소식 안내', null]);
  });
  // ★ 1227 실측(톤28) — 한 줄씩 따로 고치고 따로 봐서 「드림 → 드립니다」 · 말투 섞임이 그대로 나갔다
  const wideAsks = (from: FixText, skip: number[] = []) => from.body.split('\n').flatMap((line, row) => (skip.includes(row) || !line ? [] : [{ cause: 0, field: 'b' as const, row, line, from: 0, to: line.length, target: line, tried: [] as string[], missed: [] as string[], per: 4 }])).map((a, n) => ({ ...a, cause: n }));
  it('글 전체 고쳐 쓰기 = 글을 통째로 주고 네 판을 받는다 · 고치지 않는 줄도 함께 보인다 · 뜻은 고치기 전 줄과 견준다 · 주소는 가린다', async () => {
    const from = t('겨울 소식\n공식몰 특전 https://hlj.kr/a1b2c3\n다온스 드림'); const was = t('겨울 소식\n공식몰 혜택 https://hlj.kr/a1b2c3\n다온스 드림'); const said: Array<[string, string]> = [];
    const w = who((system, user) => { said.push([system, user]);
      if (system.includes('같은 약속')) return '{"1": true, "2": true, "3": true, "4": true}';
      if (system.includes('어색한 줄')) return '{"1": [], "2": [], "3": [], "4": []}';
      return '{"1": {"1": "겨울 소식", "2": "공식몰 소식 (주소1)"}, "2": {"1": "겨울 안내", "2": "공식몰에서 드려요 (주소1)"}, "3": {"1": "겨울 안내", "2": "공식몰"}, "4": {"1": "이번 겨울 안내", "2": "공식몰에서 드려요 (주소1)"}}'; });
    const got = await fixWide(w, { env: E, asks: wideAsks(from, [2]), wide: { from, was }, dead: new Set(), blocked: ['단독'] });
    const u = 'https://hlj.kr/a1b2c3';
    // 1판 첫 줄 = 원문을 그대로 적음 = 원래 줄 · 3판 둘째 줄 = 주소를 잃어 떨어짐 → 앞 판의 같은 줄
    expect(got).toEqual([[null, `공식몰 소식 ${u}`], ['겨울 안내', `공식몰에서 드려요 ${u}`], ['겨울 안내', `공식몰에서 드려요 ${u}`], ['이번 겨울 안내', `공식몰에서 드려요 ${u}`]]);
    expect(said).toHaveLength(3);
    expect(said[0][1]).toContain('[1] 【겨울 소식】\n[2] 【공식몰 특전 (주소1)】\n(그대로) 다온스 드림'); expect(said[0][1]).toContain('피할 말: 단독');
    expect(said[1][1]).toContain('앞: 공식몰 혜택 (주소1)');
    expect(said[2][1]).toContain('다온스 드림'); expect(said.map(([, x]) => x).join('\n')).not.toContain('hlj.kr');
  });
  it('★ 1227 한 번 더 쓸 때 = 앞서 막힌 판을 통째로 보여 주고 1판부터 크게 다르게 쓰게 한다 · 처음 쓸 때는 그 말이 없다 · 막힌 판의 주소도 가린다', async () => {
    const from = t('겨울 소식\n공식몰 특전 https://hlj.kr/a1b2c3'); const said: Array<[string, string]> = [];
    const w = who((system, user) => { said.push([system, user]);
      if (system.includes('같은 약속')) return '{"1": true, "2": true, "3": true, "4": true}';
      if (system.includes('어색한 줄')) return '{"1": [], "2": [], "3": [], "4": []}';
      return '{"1": {"1": "이번 겨울 안내", "2": "공식몰에서 드려요 (주소1)"}, "2": {}, "3": {}, "4": {}}'; });
    const i = { env: E, asks: wideAsks(from), dead: new Set<string>(), blocked: [] };
    await fixWide(w, { ...i, wide: { from, was: from } });
    const first = said[0]; said.length = 0;
    await fixWide(w, { ...i, wide: { from, was: from, spent: [['겨울 안내', null], [null, '공식몰 소식 https://hlj.kr/a1b2c3']] } });
    expect(first.join('\n')).not.toContain('통째로 막힌 글');
    expect(said[0][0]).toContain('1판부터 크게 다르게');
    expect(said[0][1]).toContain('== 통째로 막힌 글\n[1] 겨울 안내\n[2] 공식몰 특전 (주소1)\n\n== 통째로 막힌 글\n[1] 겨울 소식\n[2] 공식몰 소식 (주소1)');
    expect(said.map(([, x]) => x).join('\n')).not.toContain('hlj.kr');
  });
  it('★ 보내기 전에 글 전체를 읽는다 — 어색하다고 한 줄은 다른 판의 같은 줄로, 없으면 원래 줄로 · 읽은 답이 없는 판은 쓰지 않는다 · AI 가 답하지 않으면 null', async () => {
    const from = t('겨울 소식을 전합니다\n매장에서 만나요'); const W = { env: E, asks: wideAsks(from), wide: { from, was: from }, dead: new Set<string>(), blocked: [] };
    const read: string[] = [];
    const say = (...answers: string[]) => who((system, user) => system.includes('같은 약속') ? JSON.stringify(Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, true]))) : system.includes('어색한 줄') ? (read.push(user), answers.length > 1 ? answers.shift()! : answers[0])
      : '{"1": {"1": "겨울 안내를 전합니다", "2": "매장에서 뵙겠습니다"}, "2": {"1": "겨울 안내예요", "2": "매장으로 오세요"}, "3": {"1": "겨울 안내드려요", "2": "매장으로 오시면 됩니다"}, "4": {"1": "이번 겨울 안내를 전해 드립니다", "2": "매장으로 와 주세요"}}');
    // 갈아 끼운 판은 처음 보는 글이다 → 그 판만 다시 읽는다(글자가 같은 판은 한 번) · 다시 읽어 어색하면 또 갈아 끼운다
    expect(await fixWide(say('{"1": [2], "2": [1, 2], "3": [1], "4": []}', '{"1": []}'), W)).toEqual([
      ['겨울 안내를 전합니다', '매장으로 오시면 됩니다'], ['겨울 안내를 전합니다', '매장으로 오시면 됩니다'], ['겨울 안내를 전합니다', '매장으로 오시면 됩니다'], ['이번 겨울 안내를 전해 드립니다', '매장으로 와 주세요']]);
    expect(read).toHaveLength(2);
    expect(read[1]).toContain('== 1판\n[1] 겨울 안내를 전합니다\n[2] 매장으로 오시면 됩니다'); expect(read[1]).not.toContain('== 2판');
    expect((await fixWide(say('{"1": [2], "2": [1, 2], "3": [1], "4": []}', '{"1": [2]}', '{"1": []}'), W))!.map((v) => v[1])).toEqual(Array(4).fill('매장으로 와 주세요'));
    expect(await fixWide(say('{"1": [1, 2], "2": [1, 2], "3": [1, 2]}'), W)).toEqual([[null, null], [null, null], [null, null], [null, null]]);
    expect(await fixWide(say('모르겠습니다'), W)).toBeNull();
    // 뜻 확인에서 「다르다」고 한 줄도 다른 판의 같은 줄로(물은 차례 = 첫 줄의 네 가지 → 둘째 줄의 네 가지)
    const differ = who((system) => system.includes('같은 약속') ? '{"1": true, "2": true, "3": true, "4": false, "5": true, "6": true, "7": true, "8": true}' : system.includes('어색한 줄') ? '{"1": [], "2": [], "3": [], "4": []}'
      : '{"1": {"1": "하나 전합니다", "2": "가"}, "2": {"1": "둘 전합니다", "2": "나"}, "3": {"1": "셋 전합니다", "2": "다"}, "4": {"1": "넷 전합니다", "2": "라"}}');
    expect((await fixWide(differ, W))!.map((v) => v[0])).toEqual(['하나 전합니다', '둘 전합니다', '셋 전합니다', '셋 전합니다']);
    // 막힌 말 · 막힌 적 있는 바꿈 · 단문 길이는 보내기 전에 떨어진다
    const sms = { ...W, env: { ...E, ad: false, lms: false }, asks: W.asks.map((a) => ({ ...a, room: eucKrByteLength(a.target) + 2 })), dead: new Set(['매장에서 만나요|매장으로 오세요']) };
    expect((await fixWide(say('{"1": [], "2": [], "3": [], "4": []}'), sms))!.flat().filter(Boolean)).toEqual(expect.not.arrayContaining(['매장으로 오세요', '이번 겨울 안내를 전해 드립니다']));
  });
  it('바꿀 범위 안에 주소가 있어도 AI 에는 가림만 간다 · 돌아온 후보에는 원래 주소가 들어간다 · 가림을 잃은 후보는 버린다', async () => {
    const line = '30% 할인 https://shop.example.com/c?token=AbCd'; const users: string[] = [];
    const w = who((system, user) => { users.push(user); return system.includes('같은 약속') ? '{"1": true}' : '{"1": ["30% 할인 받기 (주소1)", "30% 할인 받기", "30% 할인 (주소1) (주소2)"]}'; });
    const ask = { cause: 0, field: 'b' as const, row: 0, line, from: 0, to: line.length, target: line, tried: ['30% 할인가 https://shop.example.com/c?token=AbCd'], missed: [], per: 3 };
    expect(await fixWords(w, { ...base, text: t(line), asks: [ask], blocked: ['shop.example.com', '단독'] })).toMatchObject({ 0: { cands: ['30% 할인 받기 https://shop.example.com/c?token=AbCd'] } });
    expect(users.join('\n')).not.toMatch(/shop\.example|AbCd/);
    for (const u of ['쇼핑몰.biz?token=AbCd', 'sale.한국?token=AbCd', '쇼핑몰.한국/c?token=AbCd', '가격.com?token=AbCd', 'b.link/AbCd', 'www.쇼핑몰.한국/AbCd']) {
      const seen: string[] = []; const l = `할인 받기 ${u}`;
      const got = await fixWords(who((s, x) => { seen.push(x); return s.includes('같은 약속') ? '{"1": true}' : '{"1": ["할인 받으세요 (주소1)", "할인 받으세요"]}'; }), { ...base, text: t(l), asks: [{ ...ask, line: l, to: l.length, target: l, tried: [`할인가 ${u}`] }], blocked: [u] });
      expect(seen.join('\n'), u).not.toMatch(/AbCd|한국|가격|쇼핑몰|b\.link/);
      expect(got, u).toMatchObject({ 0: { cands: [`할인 받으세요 ${u}`] } });
    }
    expect(users[0]).toContain('【30% 할인 (주소1)】');
    // 신청 · 취소 주소가 뒤바뀐 후보는 버린다 · 뜻 확인에서도 두 주소가 갈린다
    const two = '12월 행사 신청 쇼핑몰.한국/apply 취소 쇼핑몰.한국/cancel'; const same: string[] = [];
    const got = await fixWords(who((s, x) => { if (!s.includes('같은 약속')) return '{"1": ["12월 행사 신청 (주소2) 취소 (주소1)", "12월 행사 참여 (주소1) 취소 (주소2)"]}'; same.push(x); return '{"1": true, "2": true}'; }), { ...base, text: t(two), asks: [{ ...ask, line: two, to: two.length, target: two, tried: [] }] });
    expect(got).toMatchObject({ 0: { cands: ['12월 행사 참여 쇼핑몰.한국/apply 취소 쇼핑몰.한국/cancel'] } });
    expect(same.join()).toContain('앞: 12월 행사 신청 (주소1) 취소 (주소2)');
    expect(users[0]).toContain('피할 말: 단독');
  });
  it('★ 1226 단문 = 그 자리에 쓸 수 있는 바이트를 함께 묻는다 · 장문은 묻지 않는다 · 가린 주소는 가린 글자로 센다', async () => {
    const users: string[] = [];
    const w = who((system, user) => { if (!system.includes('같은 약속')) users.push(user); return '{}'; });
    await fixWords(w, { ...base, asks: [{ ...asks[0], room: 6 }] });
    expect(users[0]).toContain('쓸 수 있는 길이: 6바이트(한글만 쓰면 3자까지 · 지금 4바이트)');
    await fixWords(w, base);
    expect(users[1]).not.toContain('쓸 수 있는 길이');
    const line = '보기 https://a.example/xyz';
    await fixWords(w, { ...base, text: t(line), asks: [{ ...asks[0], line, from: 0, to: line.length, target: line, room: line.length + 2 + 10 }] });   // 한글 2자 = 2바이트 더
    expect(users[2]).toContain('쓸 수 있는 길이: 22바이트(한글만 쓰면 11자까지 · 지금 12바이트)');
  });
  it('★ 1226 실측 — 떨어진 후보와 까닭을 돌려주고 다음 물음에 싣는다 · 몫을 넘긴 후보는 글 전체가 90바이트 안이어도 뺀다 · 주소는 가린다', async () => {
    const body = '(광고) 랜드로바 진주점 최대30%\n브랜드데이 세일 12/25~31\n금강상품권 가능\n무료거부0806449247'; const line = '금강상품권 가능'; const users: string[] = []; const systems: string[] = [];
    // 운영 AI 가 실제로 낸 후보 여섯(1226 20시 실측 2-2) · 뜻 확인 답도 그대로
    const w = who((system, user) => { if (system.includes('같은 약속')) return '{"1": false, "2": false}'; users.push(user); systems.push(system); return '{"1": ["상품권 이용 가능", "상품권 결제 가능", "상품권 사용 가능", "상품권 결제 OK", "상품권 사용 됩니다", "상품권도 결제됨"]}'; });
    const ask = { cause: 0, field: 'b' as const, row: 2, line, from: 0, to: line.length, target: line, tried: [], missed: [], per: 3, room: 15 };
    const i = { ...base, text: t(body), env: { ad: true, lms: false, opt080: '0806449247', sample: null }, blocked: [] };
    const got = await fixWords(w, { ...i, asks: [ask] });
    expect(got).toEqual({ 0: { cands: [], missed: ['상품권 이용 가능 (1바이트 넘음)', '상품권 결제 가능 (1바이트 넘음)', '상품권 사용 가능 (1바이트 넘음)', '상품권 사용 됩니다 (3바이트 넘음)', '상품권 결제 OK (뜻이 달라짐)', '상품권도 결제됨 (뜻이 달라짐)'] } });
    expect(users[0]).toContain('쓸 수 있는 길이: 15바이트(한글만 쓰면 7자까지 · 지금 15바이트)');
    expect(systems[0]).toContain('후보 12개');
    await fixWords(w, { ...i, asks: [{ ...ask, missed: [...got![0].missed, '금강상품권 https://a.example/x (3바이트 넘음)'] }] });
    expect(users[1]).toContain('쓸 수 없던 후보: 상품권 이용 가능 (1바이트 넘음), ');
    expect(users[1]).toContain('금강상품권 (주소1) (3바이트 넘음)');
    const share = await fixWords(who((s) => (s.includes('같은 약속') ? '{"1": true}' : '{"1": ["새로운"]}')), { ...i, text: t('겨울 특별 소식'), asks: [{ ...ask, row: 0, line: '겨울 특별 소식', from: 3, to: 5, target: '특별', room: 5 }] });
    expect(share).toEqual({ 0: { cands: [], missed: ['새로운 (1바이트 넘음)'] } });
  });
  it('★ 1226 운영 실측 — 바꿀 말은 생각하기를 켜고 묻는다 · 두 물음 모두 답 몫이 넉넉하다(두 번째 물음 = 1,462 · 1,697 토큰이 들어 1,200 에서 잘렸다) · 대행 다듬기의 요청은 전과 같다', async () => {
    sdk.asked.length = 0; sdk.say = (b) => (JSON.stringify(b.system).includes('같은 약속') ? '{"1": true}' : '{"1": ["특전"]}');
    expect(await fixWords({ companyId: who(() => '').companyId, userId: who(() => '').userId }, base)).toEqual({ 0: { cands: ['특전'], missed: [] } });
    const [words, same] = sdk.asked;
    expect(words.thinking).toEqual({ type: 'adaptive' });
    expect(same.thinking).toEqual({ type: 'between_tools' });
    for (const b of [words, same]) expect(b.max_tokens).toBeGreaterThanOrEqual(5000);
    sdk.asked.length = 0; sdk.say = () => '새 문안';
    await refineForSpam({ companyId: who(() => '').companyId, brandUserId: null, original: '겨울 소식이에요', round: 1 });
    expect(sdk.asked.length).toBeGreaterThan(0);
    for (const b of sdk.asked) expect([b.max_tokens, b.thinking]).toEqual([1200, { type: 'between_tools' }]);
  });
  it('★ 1226 운영 실측 — 대소문자 · 문장부호 · 띄어쓰기만 다른 후보는 하나로 센다(시험 문자를 같은 말에 쓰지 않는다)', async () => {
    const line = '금강상품권 가능';
    const w = who((s) => (s.includes('같은 약속') ? JSON.stringify(Object.fromEntries(Array.from({ length: 12 }, (_x, i) => [i + 1, true]))) : '{"1": ["금강상품권 OK", "금강상품권 ok", "금강상품권 OK!", "금강상품권OK", "금강상품권 사용", "금강상품권 됨"]}'));
    const got = await fixWords(w, { ...base, text: t(line), asks: [{ cause: 0, field: 'b', row: 0, line, from: 0, to: line.length, target: line, tried: [], missed: [], per: 3 }], blocked: [] });
    expect(got![0].cands).toEqual(['금강상품권 OK', '금강상품권 사용', '금강상품권 됨']);
    // ★ Codex 8R #3 — 앞 물음에서 막힌 말도 같은 자로 본다
    const again = await fixWords(w, { ...base, text: t(line), asks: [{ cause: 0, field: 'b', row: 0, line, from: 0, to: line.length, target: line, tried: ['금강상품권 OK'], missed: [], per: 3 }], blocked: [] });
    expect(again![0].cands).toEqual(['금강상품권 사용', '금강상품권 됨']);
    // ★ Codex 9R #1 — 부분마다 제 몫까지(한 부분이 하나 남았어도 다른 부분은 둘)
    const one = { cause: 0, field: 'b' as const, row: 0, line, from: 0, to: line.length, target: line, tried: [], missed: [], per: 1 };
    const both = await fixWords(who((s) => (s.includes('같은 약속') ? '{"1": true, "2": true, "3": true, "4": true}' : '{"1": ["금강상품권 OK", "금강상품권 사용"], "2": ["금강상품권 됨", "금강상품권 이용"]}')), { ...base, text: t(line), asks: [one, { ...one, cause: 1, per: 2 }], blocked: [] });
    expect([both![0].cands.length, both![1].cands.length]).toEqual([1, 2]);
    expect(again![0].missed).toContain('금강상품권 OK! (이미 막힘)');
  });
  it('막힌 적 있는 바꿈은 다시 내지 않는다 · AI 장애 · 뜻 확인 장애 = 답 없음(빈 목록과 다르다)', async () => {
    const ok = who((s) => (s.includes('같은 약속') ? '{"1": true}' : '{"1": ["특전"]}'));
    expect(await fixWords(ok, base)).toEqual({ 0: { cands: ['특전'], missed: [] } });
    expect(await fixWords(ok, { ...base, dead: new Set(['혜택|특전']) })).toEqual({ 0: { cands: [], missed: ['특전 (이미 막힘)'] } });
    expect(await fixWords(who(() => { throw new Error('down'); }), base)).toBeNull();
    // 기억은 있고 AI 만 답하지 않았다 = 기억의 후보만 돌려준다 · 후보가 없는 자리는 찾아 본 것으로 세지 않는다
    const half = who((s) => { if (s.includes('같은 약속')) return '{"1": true}'; throw new Error('down'); });
    expect(await fixWords(half, { ...base, asks: [asks[0], { ...asks[0], cause: 1, target: '공식몰', from: 1, to: 4 }], swaps: [{ expr: '혜택', to: '특전' }] })).toEqual({ 0: { cands: ['특전'], missed: [] } });
    expect(await fixWords(half, { ...base, swaps: [{ expr: '혜택', to: '우대' }] })).toBeNull();
    expect(await fixWords(who((s) => { if (s.includes('같은 약속')) throw new Error('down'); return '{"1": ["특전"]}'; }), base)).toBeNull();
    expect(await keepsWhole(who(() => '{"1": true}'), src, t(src.body.replace('혜택', '특전')), E)).toBe(true);
    expect(await keepsWhole(who(() => '{"1": true}'), src, t(src.body.replace('혜택', '할인')), E)).toBe(false);
  });
});

describe('고쳐 주지 않는 글 · 끝 문장', () => {
  it('대출 · 도박 · 성인 권유만 걸린다(다른 말 속 글자는 아니다)', () => {
    for (const t of ['무직자 대출 가능', '온라인 카지노 오픈', '스포츠토토 추천', '성인 용품', '19금 영상']) expect(FIX_REFUSE_RE.test(t), t).toBe(true);
    for (const t of ['최대출력 200W', '구성인원 4명', '12/19금요일까지', '토토로 인형', '최대 30% 할인']) expect(FIX_REFUSE_RE.test(t), t).toBe(false);
  });
  it('끝 일곱 문장 · 두 말투 · 줄표와 모델 이름 0', () => {
    const kinds = ['as_is', 'found', 'not_found', 'no_reply', 'failed', 'refused', 'stopped'] as const;
    for (const kind of kinds) for (const formal of [false, true]) {
      const s = fixEndText({ kind, carriers: ['KT'], exprs: [] }, formal);
      expect(s.length).toBeGreaterThan(3);
      expect(s).not.toMatch(/—|Claude|GPT|테스트폰/);
      if (kind !== 'stopped' || formal) expect(s).toMatch(formal ? /니다\.$/ : /요\.$/);
    }
    expect(fixEndText({ kind: 'not_found', carriers: ['KT'], exprs: ['혜택', '최대', '단독', '증정'], without: { subject: '', body: '글' } }, true)).toBe('‘혜택’, ‘최대’, ‘단독’ 외 1곳 대신 쓸 말을 찾지 못했습니다. 이 부분을 뺀 아래 글은 세 통신사에 모두 도착했습니다.');
    expect(fixEndText({ kind: 'not_found', carriers: ['KT', 'LGU'], exprs: ['혜택', '최대'] }, true)).toBe('KT, LG U+에 도착하는 글을 찾지 못했습니다. 막는 부분: ‘혜택’, ‘최대’');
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

  it('보고 라우트 = 확인 문자 → 번호표 → 일반 검사 · 그 폰 · 그 통신사로 보낸 번호표만', () => {
    const r = read('routes/spam-filter.ts');
    const a = r.indexOf('await matchProbeReport('); const b = r.indexOf('await matchFixReport('); const c = r.indexOf('const target = await resolveSpamReportTest(');
    expect(a).toBeGreaterThan(-1); expect(b).toBeGreaterThan(a); expect(c).toBeGreaterThan(b);
    expect(read('utils/spam-fix/fix-run.ts')).toContain('SELECT 1 FROM spam_fix_probes WHERE tag = $1 AND phone = $2 AND carrier = $3 LIMIT 1');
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
    // ★ 1226 못 찾음 + 뺀 글 = 두 화면이 같은 부품 하나 · 넣기 단추는 없다(복사만)
    expect(view.match(/<FixWithout run=\{run\} \/>/g)).toHaveLength(1);
    // ★ 1227 단축 URL 먼저 바꾸기 = 어느 서비스인지는 서버 목록 하나 · 바꿀 주소가 있을 때만 고르게 하고 그 선택을 보낸다 · 되돌아간 까닭 = 서버 글자 그대로
    const page = fe('pages/SpamFixPage.tsx');
    expect(page).toContain('setShortHosts(Array.isArray(r.data.shortHosts) ? r.data.shortHosts : []);');
    expect(page).toContain('...(shortLink ? { swapLinks } : {})');
    expect(page).not.toMatch(/tinyurl|bit\.ly/);
    expect(view).toContain('{run.note}</p>');
    expect(readFileSync(join(__dirname, '../../routes/spam-fix.ts'), 'utf8')).toContain('shortHosts: FIX_SHORT_HOSTS');
    expect(readFileSync(join(__dirname, '../../routes/spam-fix.ts'), 'utf8')).toContain("...(typeof b.swapLinks === 'boolean' ? { swapLinks: b.swapLinks } : {})");
    const card = fe('components/SpamBlockHintCard.tsx');
    expect(card).toContain('<FixWithout run={run} />');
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
