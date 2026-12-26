// replaces: spam-rewrite-wording-1126 · spam-diag-send-1124 · spam-rewrite-pure-1126 의 판 부분
/**
 * ★ 2026-12-22 C202 스팸 문안 고치기 — 상태표 · 판정 · 번호표 · 뜻 지키기 · 배선 계약 (설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §4 · §6 · §10)
 *   가짜 통신사 = 「이 글을 막는가」를 정한 함수. 상태표를 시작부터 끝까지 돌려 끝(end)과 내놓은 글을 그 함수로 직접 확인한다(코드가 계산한 값을 되풀이하지 않는다).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

vi.mock('../../config/database', () => ({ default: { connect: vi.fn(), query: vi.fn() }, query: vi.fn(async () => ({ rows: [] })), mysqlQuery: vi.fn(), withTransaction: vi.fn() }));

import {
  FIX_MAX_CHECKS, FIX_MAX_ROUNDS, FIX_SLOTS, FIX_URL_RE, canShorten, urlOfWord, fixExpr, assembleFix, changedLines, factsOf, fixEndText, fixProgress, fixSeed, fixTagOf, judgeFixCheck, judgeFixRound, nextFixStep,
  recordAsk, recordCheck, recordRecall, recordRound, recordWords, roundSent, sameAsSent, startFixState, wordsOf, type FixEnv, type FixOwner, type FixState, type FixText,
} from '../spam-fix/fix-plan';
import { urlMask, fixWords, keepsMeaning, keepsWhole } from '../spam-fix/fix-words';
import { FIX_REFUSE_RE } from '../spam-fix/fix-run';
import { mergeSpamHeads, pickNextSpamTest } from '../spam-test-queue';
import { hasLiteralVar } from '../var-tokens';
import { DIRECT_VAR_MAP, buildAdMessageFront, replaceDirectVars, replaceVarsByFieldMeta } from '../../../../frontend/src/utils/formatDate';

const ALL = ['SKT', 'KT', 'LGU'];
type Blocks = (text: string, carrier: string) => boolean;
const has = (...w: string[]) => (t: string) => w.every((x) => t.includes(x));
const only = (c: string, f: (t: string) => boolean): Blocks => (t, x) => x === c && f(t);
const or = (...f: Blocks[]): Blocks => (t, c) => f.some((x) => x(t, c));
const SUBJ = (t: string) => t.split('\n')[0];
const REPL: Record<string, string[]> = { 혜택: ['특전', '우대', '이벤트'], 공식몰: ['본사몰'], 최대: ['많게는'], 단독: ['특별'] };
const talk = (target: string) => { const k = Object.keys(REPL).find((x) => target.includes(x)); return k ? REPL[k].map((y) => target.replace(k, y)) : ['다른 말 하나', '다른 말 둘']; };

interface Opt { owner?: FixOwner; carriers?: string[]; known?: FixState['known']; words?: (target: string, tried: string[]) => string[]; link?: boolean; answer?: 'none' | 'failed'; check?: Array<'no_reply' | null> }
/** 가짜 통신사로 끝까지 — 돌려줌 = 마지막 상태 · 문자 수 · 쌓은 사실 · 마지막 확인으로 보낸 글들 */
function run(source: FixText, block: Blocks, o: Opt = {}, env: Partial<FixEnv> = {}) {
  const E: FixEnv = { ad: true, lms: true, opt080: '080-000-0000', sample: null, ...env };
  let s = startFixState({ owner: o.owner ?? 'card', all: ALL, carriers: o.carriers ?? ALL, source, env: E, known: o.known ?? { blocked: [], swaps: [] }, seed: 'KQRT' });
  const tags = new Map<string, string>(); const checks: FixText[] = []; const facts: ReturnType<typeof factsOf> = []; const steps: string[] = [];
  let sent = 0; const errors = [...(o.check ?? [])];
  for (let i = 0; i < 100 && !s.end; i++) {
    const { state, step } = nextFixStep(s);
    s = state; steps.push(step.do);
    if (step.do === 'end') break;
    if (step.do === 'recall') { s = recordRecall(s, true); continue; }
    if (step.do === 'ask') { s = recordAsk(s, o.link === false ? null : Object.fromEntries(step.urls.map((u) => [u, 'https://hlj.kr/a1b2c3']))); continue; }
    if (step.do === 'words') { s = recordWords(s, Object.fromEntries(step.asks.map((a) => [a.cause, (o.words ?? talk)(a.target, a.tried).slice(0, step.per)]))); continue; }
    if (step.do === 'check') {
      checks.push({ body: step.body, subject: step.subject });
      const err = errors.shift();
      s = recordCheck(s, err ? { error: err, carriers: ['KT'] } : { blocked: ALL.filter((c) => block(`${step.subject}\n${step.body}`, c)) });
      sent += 3; continue;
    }
    expect(step.probes.length).toBeLessThanOrEqual(FIX_SLOTS);
    for (const p of [...step.probes, step.control]) {   // 번호표 하나 = 글 하나(답이 없어 같은 글을 다시 보낼 때만 같은 번호표) · 폰이 보고한 글에서 그대로 읽힌다
      expect(fixTagOf(`[Web발신]\n${p.body}`)).toBe(p.tag);
      expect(tags.get(p.tag) ?? p.body, p.tag).toBe(p.body);
      tags.set(p.tag, p.body);
    }
    s = roundSent(s); sent += step.probes.reduce((n, p) => n + p.carriers.length, 0) + 3;
    const answers = o.answer ? [] : step.probes.flatMap((p) => p.carriers.map((carrier) => ({ probe: p.probe, carrier, answer: block(`${p.subject}\n${p.body}`, carrier) ? 'blocked' as const : 'pass' as const })));
    s = recordRound(s, answers, o.answer === 'failed');
    facts.push(...factsOf(s));
  }
  expect(s.end).not.toBeNull();
  expect(s.rounds).toBeLessThanOrEqual(FIX_MAX_ROUNDS);
  expect(checks.length).toBeLessThanOrEqual(FIX_MAX_CHECKS);   // 답이 없어 다시 보낸 것까지
  return { s, end: s.end!, sent, facts, checks, steps };
}
/** 고객이 복사할 글(표기까지 붙인 꼴)이 세 통신사를 모두 지나는가 */
const arrives = (s: FixState, block: Blocks) => { const t = assembleFix(s.text, s.env); return ALL.every((c) => !block(`${t.subject}\n${t.body}`, c)); };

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
    expect(fixEndText(none.end)).toBe('KT에 도착하는 글을 찾지 못했어요. 막는 부분: ‘혜택’');
    const url = run(T, only('KT', has('tinyurl')), { link: false });
    expect(url.end.kind).toBe('not_found');
    expect(url.end.exprs).toEqual(['https://tinyurl.com/abcd123']);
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
    for (const x of ['HTTPS://a.example/x', 'www.쇼핑몰.한국/x', 'shop.example.com?c=1', '쇼핑몰.한국/c?t=1', '쇼핑몰.biz?token=1', 'sale.한국?token=1', '쇼핑몰.삼성#t', '旅行.公司/x?t=1', '쇼핑몰.site:8080/x', 'shop.co.kr', '쇼핑몰.site', 'xn--3e0b707e.xn--3e0b707e/x']) expect(url(`▶${x}`), x).toBe(x);
    for (const x of ['드립니다.매장에서', '있습니다.VIP고객님', '12.24.FRI', '좋아요.한국최초', '3.5만원', '12.24까지', '오전 10:30']) expect(url(x), x).toBeNull();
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
    for (const u of ['https://hlj.kr/a1b2c3', 'https://a.example/x?c=%기타1%', 'bit.ly/4qH9JuU', 'https://a.example/x,https://b.example/y']) expect(canShorten(u, { sample: null }), u).toBe(false);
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
    const kinds: Record<string, number> = {};
    for (let i = 0; i < 400; i++) {
      const lines = Array.from({ length: 1 + rnd(12) }, () => Array.from({ length: rnd(9) }, () => V[rnd(V.length)]).join(' '));
      const src: FixText = { subject: rnd(3) ? `${V[rnd(28)]} ${V[rnd(28)]}` : '', body: lines.join('\n') + (rnd(2) ? '\n무료수신거부 080-000-0000' : '') };
      if (!wordsOf(src, { sample: null }).some((w) => w.f === 'b')) continue;
      const mine = [...new Set(`${src.subject} ${lines.join(' ')}`.split(/\s+/).filter(Boolean))];
      const rules = Array.from({ length: rnd(4) }, () => only(ALL[rnd(3)], has(...Array.from({ length: 1 + rnd(3) }, () => mine[rnd(mine.length)].replace('%이름%', '고객')))));
      const block = or(...rules);
      const r = run(src, block, { owner: (['card', 'check'] as const)[rnd(2)], carriers: rnd(2) ? ALL : [ALL[rnd(3)]], words: (_t, tried) => Array.from({ length: 7 }, (_x, k) => `새말${tried.length + k}`) }, { ad: !!rnd(2) });
      kinds[r.end.kind] = (kinds[r.end.kind] || 0) + 1;
      if (r.end.kind === 'found' || r.end.kind === 'as_is') expect(arrives(r.s, block), src.body).toBe(true);
      expect(['found', 'as_is', 'not_found']).toContain(r.end.kind);
    }
    expect(kinds.found).toBeGreaterThan(kinds.not_found);   // 표본이 한쪽 끝으로만 흐르지 않았는지
    expect(kinds.as_is).toBeGreaterThan(20);
  });
});

// ★ 2026-12-26 — 시험 글(번호표 · 유형)과 실제로 나갈 글은 통신사에게 다른 글이다. 같은 조건의 막힌 글과 견준 답만 결론에 쓴다.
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
    expect(fixEndText(r.end)).toBe('KT에 도착하는 글을 찾지 못했어요. 막는 부분을 가려내지 못했어요.');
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
  it('★ Codex 1R #3 — 통신사마다 막는 말이 서로 반대인 후보 = 앞 글로 되돌아가지 않고 다음 후보로 · 후보가 그 둘뿐이면 끝낸다', () => {
    const block = or(only('KT', real(has('혜택'))), only('LGU', real(has('특전'))));
    const swap = (more: string[]) => (t: string) => [t.replace(/혜택|특전/, (x) => (x === '혜택' ? '특전' : '혜택')), ...more.map((x) => t.replace(/혜택|특전/, x))];
    const src: FixText = { subject: '', body: '겨울 혜택 안내\n매장으로 오세요' };
    const r = run(src, block, { words: swap(['우대']) }, { ad: false, lms: false });
    expect([r.end.kind, r.s.text.body]).toEqual(['found', src.body.replace('혜택', '우대')]);
    const none = run(src, block, { words: swap([]) }, { ad: false, lms: false });
    expect(none.end).toMatchObject({ kind: 'not_found', carriers: ['KT'] });
    expect(none.steps.filter((x) => x === 'words')).toHaveLength(2);
    expect(new Set(none.checks.map((x) => x.body)).size).toBe(none.checks.length);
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
  it('★ Codex 1R #5 — 3사 확인 상한 = 답이 없어 다시 보낸 것까지 센다(스무 번째가 답 없음이면 더 보내지 않는다)', () => {
    const block = or(only('KT', real(has('혜택'))), only('LGU', real(has('온라인'))), only('SKT', real(has('최대'))), only('KT', real(has('새말'))), only('LGU', real(has('새말'))));
    const words = (_t: string, tried: string[]) => ['가', '나', '다'].map((x) => `새말${x}${tried.length}`);
    const r = run(T, block, { words, check: Array.from({ length: 40 }, (_x, i) => (i % 2 ? 'no_reply' : null)) });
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
    const kinds: Record<string, number> = {};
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
      for (const x of r.end.exprs) expect(bad.some((b) => b.w.some((w) => x.includes(w))), `${src.body}\n→ ${x}`).toBe(true);
    }
    expect(kinds.found).toBeGreaterThan(200);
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
    expect(second.s.rounds).toBe(1);
    expect(cold.s.rounds).toBeGreaterThan(1);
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
    ['전 품목 무료 배송', '전 품목 배송'], ['회원 혜택 안내', '회원 할인 안내'], ['회원 전용 쿠폰', '고급 쿠폰'], ['최대 30% 할인', '최대 40% 할인'], ['12월 24일까지', '곧 끝나요'],
    ['5만원 이상 구매 시', '구매 시'], ['%이름% 고객님', '고객님'], ['겨울 소식', '겨울 소식\n한 줄 더'], ['겨울 소식', ''], ['바로가기 https://a.example/x', '바로가기 https://b.example/x'],
  ])('버림: %s → %s', (a, b) => expect(keepsMeaning(t(a), t(b), E)).toBe(false));
  it.each([['회원 혜택 안내', '회원 특전 안내'], ['단독 상품 공개', '특별 상품 공개']])('됨: %s → %s', (a, b) => expect(keepsMeaning(t(a), t(b), E)).toBe(true));
  it('단문은 표기까지 붙여 90바이트 안인 후보만', () => {
    const sms = { ...E, lms: false };
    const a = '겨울 특별 소식 안내드려요 매장에서 만나요';
    expect(keepsMeaning(t(a), t(a.replace('특별', '새')), sms)).toBe(true);
    expect(keepsMeaning(t(a), t(a.replace('특별', '아주 많이 기다리셨던 바로 그 특별하고 반가운')), sms)).toBe(false);
  });

  const who = (say: (system: string, user: string) => string) => ({ companyId: '00000000-0000-0000-0000-0000000000aa', userId: '00000000-0000-0000-0000-0000000000ab', callModel: async (system: string, user: string) => ({ text: say(system, user), inputTokens: 1, outputTokens: 1 }) });
  const src = t('[공식몰 혜택]\n▶바로가기 https://tinyurl.com/abcd123');
  const asks = [{ cause: 0, field: 'b' as const, row: 0, line: '[공식몰 혜택]', from: 5, to: 7, target: '혜택', tried: ['우대'] }];
  const base = { text: src, env: E, asks, per: 3, swaps: [], dead: new Set<string>(), blocked: ['단독'] };
  it('바꿀 말 = 그 자리 글자만 · 막힌 말 · 뜻이 달라지는 말 · AI 가 「다르다」고 한 말을 뺀다 · 통한 적 있는 바꿈이 맨 앞 · 주소는 보내지 않는다', async () => {
    const users: string[] = [];
    const w = who((system, user) => {
      users.push(user);
      return system.includes('같은 약속') ? '{"1": true, "2": true, "3": false}' : '{"1": ["우대", "할인", "프로모션", "이벤트 소식"]}';
    });
    expect(await fixWords(w, { ...base, asks: [{ ...asks[0] }, { ...asks[0], cause: 1, row: 1, line: '▶바로가기 https://tinyurl.com/abcd123', from: 1, to: 5, target: '바로가기', tried: [] }], swaps: [{ expr: '혜택', to: '특전' }] })).toEqual({ 0: ['특전', '프로모션'], 1: [] });
    expect(users.join('\n')).not.toContain('tinyurl');
    expect(users[0]).toContain('[공식몰 【혜택】]');
    expect(users[0]).toContain('이미 막힌 말: 우대');
  });
  it('바꿀 범위 안에 주소가 있어도 AI 에는 가림만 간다 · 돌아온 후보에는 원래 주소가 들어간다 · 가림을 잃은 후보는 버린다', async () => {
    const line = '30% 할인 https://shop.example.com/c?token=AbCd'; const users: string[] = [];
    const w = who((system, user) => { users.push(user); return system.includes('같은 약속') ? '{"1": true}' : '{"1": ["30% 할인 받기 (주소1)", "30% 할인 받기", "30% 할인 (주소1) (주소2)"]}'; });
    const ask = { cause: 0, field: 'b' as const, row: 0, line, from: 0, to: line.length, target: line, tried: ['30% 할인가 https://shop.example.com/c?token=AbCd'] };
    expect(await fixWords(w, { ...base, text: t(line), asks: [ask], blocked: ['shop.example.com', '단독'] })).toEqual({ 0: ['30% 할인 받기 https://shop.example.com/c?token=AbCd'] });
    expect(users.join('\n')).not.toMatch(/shop\.example|AbCd/);
    for (const u of ['쇼핑몰.biz?token=AbCd', 'sale.한국?token=AbCd', '쇼핑몰.한국/c?token=AbCd', '가격.com?token=AbCd', 'b.link/AbCd', 'www.쇼핑몰.한국/AbCd']) {
      const seen: string[] = []; const l = `할인 받기 ${u}`;
      const got = await fixWords(who((s, x) => { seen.push(x); return s.includes('같은 약속') ? '{"1": true}' : '{"1": ["할인 받으세요 (주소1)", "할인 받으세요"]}'; }), { ...base, text: t(l), asks: [{ ...ask, line: l, to: l.length, target: l, tried: [`할인가 ${u}`] }], blocked: [u] });
      expect(seen.join('\n'), u).not.toMatch(/AbCd|한국|가격|쇼핑몰|b\.link/);
      expect(got, u).toEqual({ 0: [`할인 받으세요 ${u}`] });
    }
    expect(users[0]).toContain('【30% 할인 (주소1)】');
    // 신청 · 취소 주소가 뒤바뀐 후보는 버린다 · 뜻 확인에서도 두 주소가 갈린다
    const two = '12월 행사 신청 쇼핑몰.한국/apply 취소 쇼핑몰.한국/cancel'; const same: string[] = [];
    const got = await fixWords(who((s, x) => { if (!s.includes('같은 약속')) return '{"1": ["12월 행사 신청 (주소2) 취소 (주소1)", "12월 행사 참여 (주소1) 취소 (주소2)"]}'; same.push(x); return '{"1": true, "2": true}'; }), { ...base, text: t(two), asks: [{ ...ask, line: two, to: two.length, target: two, tried: [] }] });
    expect(got).toEqual({ 0: ['12월 행사 참여 쇼핑몰.한국/apply 취소 쇼핑몰.한국/cancel'] });
    expect(same.join()).toContain('앞: 12월 행사 신청 (주소1) 취소 (주소2)');
    expect(users[0]).toContain('피할 말: 단독');
  });
  it('★ 1226 단문 = 그 자리에 쓸 수 있는 바이트를 함께 묻는다 · 장문은 묻지 않는다 · 가린 주소는 가린 글자로 센다', async () => {
    const users: string[] = [];
    const w = who((system, user) => { if (!system.includes('같은 약속')) users.push(user); return '{}'; });
    await fixWords(w, { ...base, asks: [{ ...asks[0], room: 6 }] });
    expect(users[0]).toContain('쓸 수 있는 길이: 6바이트(지금 4바이트)');
    await fixWords(w, base);
    expect(users[1]).not.toContain('쓸 수 있는 길이');
    const line = '보기 https://a.example/xyz';
    await fixWords(w, { ...base, text: t(line), asks: [{ ...asks[0], line, from: 0, to: line.length, target: line, room: line.length + 2 + 10 }] });   // 한글 2자 = 2바이트 더
    expect(users[2]).toContain('쓸 수 있는 길이: 22바이트(지금 12바이트)');
  });
  it('막힌 적 있는 바꿈은 다시 내지 않는다 · AI 장애 = 빈 목록 · 뜻 확인 장애 = 쓰지 않는다', async () => {
    const ok = who((s) => (s.includes('같은 약속') ? '{"1": true}' : '{"1": ["특전"]}'));
    expect(await fixWords(ok, base)).toEqual({ 0: ['특전'] });
    expect(await fixWords(ok, { ...base, dead: new Set(['혜택|특전']) })).toEqual({ 0: [] });
    expect(await fixWords(who(() => { throw new Error('down'); }), base)).toEqual({ 0: [] });
    expect(await fixWords(who((s) => { if (s.includes('같은 약속')) throw new Error('down'); return '{"1": ["특전"]}'; }), base)).toEqual({ 0: [] });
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
