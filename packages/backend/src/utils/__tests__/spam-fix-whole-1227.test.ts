// replaces: none
/**
 * ★ 2026-12-27 C202 스팸 문안 고치기 — 글 전체 새로 쓰기(설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §20)
 *   기준 글 = 1227 실제로 세 통신사에 도착한 폴라초이스 글(옛 엔진의 줄 단위 검사로는 버려졌다) · 막히는 쪽 = 그 글에서 약속 하나씩만 어긴 글.
 */
import { describe, it, expect, vi } from 'vitest';
vi.mock('../../config/database', () => ({ default: { connect: vi.fn(), query: vi.fn() }, query: vi.fn(async () => ({ rows: [] })), mysqlQuery: vi.fn(), withTransaction: vi.fn() }));
import { fixWhole, openBody, wholeUnfit } from '../spam-fix/fix-whole';
import type { FixEnv, FixText } from '../spam-fix/fix-plan';
import { eucKrByteLength } from '../message-byte';

const U1 = 'https://hlj.kr/a1b2c3d4'; const U2 = 'https://hlj.kr/e5f6g7h8';
const FROM = `(광고) 기다림 끝, 가장 특별한 혜택.
폴라초이스 블랙 프라이데이가 시작됩니다.

■ 블프 한정 나이아신아마이드 20% 더블 기획
${U1}

[공식몰 혜택]
■ 최대 35% 할인
■ 본품 사이즈업 프로모션
■ 홀리데이 듀오 구매 시 미니 4종 추가 증정
■ 15만원 이상 구매 시 한정 블랭킷+ 펩타이드 미니 2종
${U2}

SKINCARE THAT KEEPS ITS PROMISES
폴라초이스
무료수신거부 080-139-5626`;
const INNER = `폴라초이스 블랙 프라이데이 안내

안녕하세요, 폴라초이스입니다.
기다리시던 블랙 프라이데이를 시작했습니다.

나이아신아마이드 20% 더블 기획을 블랙 프라이데이 동안 만나보실 수 있습니다.
${U1}

공식몰에서 준비한 내용입니다.
- 최대 35% 할인
- 본품 사이즈업
- 홀리데이 듀오를 구매하시면 미니 4종을 더 드립니다
- 15만원 이상 구매하시면 수량이 정해진 블랭킷과 펩타이드 미니 2종을 드립니다
${U2}

SKINCARE THAT KEEPS ITS PROMISES
폴라초이스`;
const E: FixEnv = { ad: true, lms: true, opt080: '080-139-5626', sample: null };
const t = (body: string, subject = ''): FixText => ({ body, subject }); const wrap = openBody(FROM).wrap;
/** 새로 쓴 장문(제목은 늘 있다) */
const n = (body: string, subject = '새 안내'): FixText => ({ body, subject });
const why = (inner: string) => wholeUnfit(t(FROM), n(wrap(inner)), E);
const WHO = { companyId: 'c', userId: 'u' };
/** 가짜 AI — 차례대로 답한다 · 받은 물음을 모은다 */
const ai = (...says: string[]) => { const asked: string[] = []; return { asked, who: { ...WHO, callModel: async (system: string, user: string) => { asked.push(`${system}\n${user}`); return { text: says.shift() ?? '모르겠습니다', inputTokens: 0, outputTokens: 0 }; } } }; };
const mask = (x: string) => x.replace(U1, '(주소1)').replace(U2, '(주소2)');
const versions = (...b: string[]) => JSON.stringify(Object.fromEntries(b.map((body, k) => [k + 1, { title: '새 안내', body }])));

describe('글자 검사 — 실제로 도착한 글은 지나고, 약속 하나만 어겨도 버린다', () => {
  it('도착한 글', () => { expect(why(INNER)).toBe(''); });
  it.each([
    ['할인율이 사라짐', INNER.replace('- 최대 35% 할인\n', ''), '숫자가 사라짐'],
    ['금액이 바뀜', INNER.replace('15만원', '10만원'), '다르게 적은 값|달라짐'],
    ['없던 혜택', INNER.replace('- 본품 사이즈업', '- 본품 사이즈업, 무료 배송'), '혜택'],
    ['금액이 할인으로 바뀜', INNER.replace('15만원 이상 구매하시면', '15만원 할인과 함께'), '혜택'],
    ['없던 날짜', INNER.replace('시작했습니다', '12/31까지 진행합니다'), '달라짐|생김'],
    ['주소 하나 빠짐', INNER.replace(U2, ''), '주소'],
    ['주소 순서 바뀜', INNER.replace(U1, 'X').replace(U2, U1).replace('X', U2), '주소'],
    ['첫 줄 그대로', INNER.replace('폴라초이스 블랙 프라이데이 안내', '기다림 끝! 가장 특별한 혜택'), '첫 줄'],
    ['보낼 수 없는 글자', INNER.replace('안녕하세요', '안녕하세요😊'), '글자'],
    ['빈 글', '', '빈 글'],
  ])('%s', (_n, inner, part) => { expect(why(inner)).toMatch(new RegExp(part)); });
  it('여러 번 적은 숫자는 한 번으로 모아도 된다 · 하나도 안 남으면 버린다', () => {
    const from = t('(광고) 덴프스 2+2 혜택\n베스트셀러 2+2로 챙기세요\n■ 유산균 2+2\n■ 비타민 2+2\n무료거부 0805404256'); const E2 = { ...E, opt080: '0805404256' };
    expect(wholeUnfit(from, n('(광고) 덴프스 행사 안내\n유산균과 비타민을 2+2로 드립니다\n무료거부 0805404256'), E2)).toBe('');
    expect(wholeUnfit(from, n('(광고) 덴프스 행사 안내\n유산균과 비타민을 넉넉히 드립니다\n무료거부 0805404256'), E2)).toMatch(/숫자가 사라짐/);
  });
  const kk = `(광고)[금강제화] 최대 60% 할인! 올해 마지막 SALE D-3!\n\n★11/22(일) 종료! 놓치면 끝!★\n올해 마지막 정기세일, 이제 단 3일♥\n◎ 정기세일: 11/13(금) ~ 11/22(일)\n★ 마지막 3일! 놓치면 아쉬운 혜택\n＊아울렛 60~30% BIG SALE!\n→ 양말 or 구두약 증정 (선착순)\n▶여성화 69,000원\n▶부츠 99,000~129,000원\n\n무료거부 0805404256`;
  const kkNew = '금강제화 정기세일 안내\n\n정기세일을 11/13(금)부터 11/22(일)까지 진행합니다. 최대 60% 할인합니다.\n- 아울렛 60~30% 할인\n- 먼저 오신 분께 양말 또는 구두약을 드립니다\n- 여성화 69,000원\n- 부츠 99,000~129,000원';
  const kkWhy = (inner: string) => wholeUnfit(t(kk), n(openBody(kk).wrap(inner)), { ...E, opt080: '0805404256' });
  it('끝나는 날짜가 있으면 남은 날을 세는 말은 빼도 되고, 범위는 같은 값의 다른 꼴로 적어도 된다', () => {
    expect(kkWhy(kkNew)).toBe('');
    expect(kkWhy(kkNew.replace('11/22(일)까지', '진행 기간 끝까지'))).toMatch(/달라짐/);
    expect(kkWhy(kkNew.replace('60~30%', '70~30%'))).toMatch(/70/);
    expect(kkWhy(kkNew.replace('99,000~129,000원', '99,000원 할인'))).not.toBe('');
    expect(kkWhy(`${kkNew}\n마지막 5일입니다`)).toMatch(/없던 날짜나 번호|달라짐/);
  });
  it('날짜가 따로 없으면 남은 날수를 지키고, 「7일간」은 「7일 동안」으로 적어도 된다', () => {
    const from = t('(광고) 톤28 쿠폰 마지막 3일\n7일간만 드리는 쿠폰(10%)'); const w = (b: string) => wholeUnfit(from, n(`(광고) ${b}`), { ...E, opt080: null });
    expect(w('톤28 쿠폰 안내\n7일 동안 드리는 쿠폰(10%)이 3일 남았습니다')).toBe('');
    expect(w('톤28 쿠폰 안내\n7일 동안 드리는 쿠폰(10%)입니다')).toMatch(/3/);
    expect(w('톤28 쿠폰 안내\n7일 동안 드리는 10% 할인 쿠폰이 3일 남았습니다')).toMatch(/다르게 적은 값/);
  });
  it('원문 줄을 많이 남기면 버린다(장문 = 절반 넘게 · 단문 = 한 줄이라도)', () => {
    expect(why(FROM.split('\n').slice(1, -1).join('\n').replace(/^/, '폴라초이스 안내\n'))).toMatch(/그대로 남음/);
    const S: FixEnv = { ...E, lms: false, opt080: '0806449247' }; const from = t('(광고) 랜드로바 진주점 최대30%\n브랜드데이 세일 12/25~31\n금강상품권 가능\n무료거부0806449247');
    expect(wholeUnfit(from, t('(광고) 랜드로바 진주점\n브랜드데이 세일\n12/25~31 최대30%\n금강상품권 가능\n무료거부0806449247'), S)).toMatch(/그대로 남음\(금강상품권 가능\)/);
  });
  it.each(['최대 30%', '10,000원 쿠폰', '60~30% 할인', '3만원 이상 10% 할인', '12/25 ~ 12/31', '10시 ~ 20시'])('단문의 숫자가 든 줄(약속)은 그대로 둬도 된다(1227 「많게는 30%」) — %s', (line) => {
    const S: FixEnv = { ...E, lms: false, opt080: '0806449247' }; const from = t(`(광고) 다온가구 진주점 봄 행사\n${line}\n카드 결제 가능\n무료거부0806449247`);
    expect(wholeUnfit(from, t(`(광고) 다온가구 진주점\n봄 행사 안내\n${line}\n카드도 받습니다\n무료거부0806449247`), S)).toBe('');
    expect(wholeUnfit(from, t(`(광고) 다온가구 진주점\n봄 행사 안내\n${line}\n카드 결제 가능\n무료거부0806449247`), S)).toBe('원문 줄이 그대로 남음(카드 결제 가능)');
  });
  it('약속으로만 된 단문도 쓸 글이 있다 · 숫자가 든 줄이라도 절반 넘게 남으면 버린다(1227 미용실 글 = 쓸 판 0)', () => {
    const S: FixEnv = { ...E, lms: false, opt080: '' }; const from = t('(광고) 라온헤어 송도점\n염색 30% 할인\n첫 방문 5,000원 쿠폰\n예약 필수');
    expect(wholeUnfit(from, t('(광고) 라온헤어 송도점 안내\n염색 30% 할인\n첫 방문 5,000원 쿠폰\n꼭 예약해 주세요'), S)).toBe('');
    expect(wholeUnfit(t('다온가구 봄 행사\n예약 https://a.example/r7\n소파 할인'), t('다온가구 소식\n예약 https://a.example/r7\n소파를 할인합니다'), S)).toBe('원문 줄이 그대로 남음(예약 (주소1))');   // 주소 속 숫자는 약속이 아니다
    const all = t('(광고) 다온가구\n소파 30% 할인\n식탁 20% 할인\n의자 5,000원 쿠폰');
    expect(wholeUnfit(all, t('(광고) 다온가구 안내\n소파 30% 할인\n식탁 20% 할인\n의자 쿠폰은 5,000원'), S)).toMatch(/그대로 남음\(소파 30% 할인 \/ 식탁 20% 할인\)/);
  });
  it('대문자가 섞인 주소도 그대로 있으면 지난다', () => {
    const u = 'https://hlj.kr/bAHgWdrl'; const from = t(`(광고) [다온] 세일 20% 시작\n올겨울 니트를 준비했어요.\n${u}\n\n무료거부 0805404256`);
    expect(wholeUnfit(from, n(`(광고) 다온 겨울 세일 안내\n니트를 20% 할인된 가격으로 만나 보세요.\n${u}\n\n무료거부 0805404256`), { ...E, opt080: '0805404256' })).toBe('');
  });
  it('수신거부 줄 앞의 빈 줄은 그대로 둔다', () => { expect(openBody('(광고) 가\n나\n\n무료거부 0805404256').wrap('다')).toBe('(광고) 다\n\n무료거부 0805404256'); });
  it('광고 표시와 수신거부 줄은 고객이 쓴 그대로 한 번씩 남는다', () => {
    const out = wrap(INNER);
    expect(out.startsWith('(광고) 폴라초이스')).toBe(true); expect(out.endsWith('\n무료수신거부 080-139-5626')).toBe(true); expect(out.match(/광고|수신거부/g)).toHaveLength(2);
  });
  it('단문은 90바이트를 넘으면 버린다', () => {
    const S: FixEnv = { ...E, lms: false, opt080: '0806449247' }; const from = t('(광고) 랜드로바 진주점 최대30%\n브랜드데이 세일 12/25~31\n금강상품권 가능\n무료거부0806449247');
    expect(wholeUnfit(from, t('(광고) 랜드로바 진주점 안내\n12/25~31 세일 최대30%\n금강상품권 사용\n무료거부0806449247'), S)).toBe('');
    expect(wholeUnfit(from, t('(광고) 랜드로바 진주점에서 알려 드립니다\n12/25~31 브랜드데이 세일 최대30%\n금강상품권도 쓰실 수 있습니다\n무료거부0806449247'), S)).toMatch(/바이트 넘음/);
  });
});

describe('새로 쓰기', () => {
  it('주소는 AI 에 가지 않고 원래 주소로 돌아온다 · 읽기에서 떨어진 판은 쓰지 않는다', async () => {
    const B = mask(INNER).replace('안녕하세요, 폴라초이스입니다.\n', '');
    const { who, asked } = ai(versions(mask(INNER), B, mask(INNER).replace('35%', '30%')), '{"1": "ok", "2": "어색: 셋째 줄"}', '{}');
    const got = (await fixWhole(who, { text: t(FROM), env: E }))!;
    expect(got.texts).toEqual([n(wrap(INNER))]);
    expect(got.dropped.map((d) => d.why)).toEqual(['원문과 다르게 적은 값이나 혜택(30%)', '어색: 셋째 줄']);
    for (const q of asked) { expect(q).not.toContain('hlj.kr'); expect(q).not.toContain('080-139-5626'); }
    expect(asked[2]).toContain('버려진 판 (어색: 셋째 줄)');   // 모자라면 까닭을 알려 주고 한 번 더 쓴다
  });
  it('셋이 모이면 다시 쓰지 않는다 · 막힌 글은 알려 주고 같은 글은 버린다', async () => {
    const V = ['가', '나', '다'].map((x) => INNER.replace('블랙 프라이데이 안내', `블랙 프라이데이 소식 ${x}`));
    const { who, asked } = ai(versions(...V.map(mask), mask(INNER)), '{"1": "ok", "2": "ok", "3": "ok"}');
    const got = (await fixWhole(who, { text: t(FROM), env: E, spent: [t(wrap(INNER))] }))!;
    expect(got.texts).toEqual(V.map((x) => n(wrap(x)))); expect(asked).toHaveLength(2); expect(asked[0]).toContain('== 또 막힌 글'); expect(got.dropped[0].why).toBe('앞의 글과 같음');
  });
  it('한 번에 쓴 글끼리 본문이 같으면 하나만(제목 · 기호만 다른 글) — 폰의 보고는 본문으로 알아본다(Codex 구현 1R)', async () => {
    const same = JSON.stringify({ 1: { title: '첫 제목', body: mask(INNER) }, 2: { title: '다른 제목', body: mask(INNER) }, 3: { title: '첫 제목', body: mask(INNER).replace('안내', '안내!') } });
    const got = (await fixWhole(ai(same, '{"1": "ok", "2": "ok"}', '{}').who, { text: t(FROM), env: E }))!;
    expect(got.texts).toEqual([n(wrap(INNER), '첫 제목')]); expect(got.dropped.map((d) => d.why)).toEqual(['앞의 글과 같음', '앞의 글과 같음']);
  });
  it('버린 까닭에도 주소가 실리지 않는다 — 원문 줄이 주소와 함께 남은 단문(Codex 구현 1R)', async () => {
    const S: FixEnv = { ...E, lms: false, opt080: '' }; const from = t('다온가구 봄 행사\n예약 https://a.example/r?key=abc');
    const { who, asked } = ai('{"1": {"body": "다온가구 소식\\n예약 (주소1)"}}', '{"1": {"body": "다온가구 안내\\n신청 (주소1)"}}', '{"1": "ok"}');
    const got = (await fixWhole(who, { text: from, env: S }))!;
    expect(got.dropped[0].why).toBe('원문 줄이 그대로 남음(예약 (주소1))'); expect(got.texts.map((x) => x.body)).toEqual(['다온가구 안내\n신청 https://a.example/r?key=abc']);
    for (const q of asked) expect(q).not.toMatch(/a\.example|key=/);
  });
  it('답이 없으면 null · 써 봤는데 쓸 판이 없으면 빈 목록', async () => {
    expect(await fixWhole(ai().who, { text: t(FROM), env: E })).toBeNull();
    expect(await fixWhole(ai(versions(mask(INNER))).who, { text: t(FROM), env: E })).toBeNull();   // 읽기가 답하지 않은 판은 쓰지 않는다
    expect((await fixWhole(ai(versions('엉뚱한 글'), versions('또 엉뚱한 글')).who, { text: t(FROM), env: E }))!.texts).toEqual([]);
  });
  it('단문은 쓸 수 있는 바이트를 알려 준다(광고 표시 · 수신거부 줄을 뺀 나머지)', async () => {
    const body = '(광고) 랜드로바 진주점 최대30%\n브랜드데이 세일 12/25~31\n금강상품권 가능\n무료거부0806449247'; const { who, asked } = ai();
    await fixWhole(who, { text: t(body), env: { ...E, lms: false, opt080: '0806449247' } });
    expect(asked[0]).toContain(`${90 - eucKrByteLength('(광고) ') - eucKrByteLength('\n무료거부0806449247')}바이트 안으로`);
  });
  it('단문은 할인율 · 금액 표기를 두라고 시키고, 억지로 바꾼 말은 읽기에서 버리게 한다 · 장문의 규칙은 그대로', async () => {
    const S: FixEnv = { ...E, lms: false, opt080: '' }; const { who, asked } = ai('{"1": {"body": "다온가구 소식\\n최대 30%"}}', '{"1": "ok"}', '{}');
    await fixWhole(who, { text: t('다온가구 봄 행사\n최대 30%'), env: S });
    expect(asked[0]).toMatch(/원문 표기 그대로 둡니다/); expect(asked[0]).toMatch(/상호와 지점 이름은 한 줄에 붙여/); expect(asked[0]).toMatch(/숫자가 없는 줄은 모두/); expect(asked[1]).toMatch(/그 혜택의 크기로 읽히는 줄/); expect(asked[1]).toMatch(/상호와 지점 이름이 떨어진/); expect(asked[0]).toMatch(/나쁜 예: 최대 20% → 많게는 20%/); expect(asked[1]).toMatch(/억지로 바꾼 말/);
    const long = ai(versions(mask(INNER)), '{"1": "ok"}', '{}'); await fixWhole(long.who, { text: t(FROM), env: E });
    for (const q of long.asked) expect(q).not.toMatch(/많게는|억지로 바꾼 말|상호와 지점/);
  });
  it('장문은 원문에 제목이 없어도 새로 쓴다(없으면 보내지 못한다) · 긴 제목은 버린다 · 단문은 제목이 없다', async () => {
    for (const subject of ['', '가장 특별한 혜택']) {
      const { who, asked } = ai(JSON.stringify({ 1: { title: '블랙 프라이데이 안내', body: mask(INNER) }, 2: { body: mask(INNER) }, 3: { title: '가'.repeat(41), body: mask(INNER) } }), '{"1": "ok"}');
      const got = (await fixWhole(who, { text: t(FROM, subject), env: E }))!;
      expect(got.texts).toEqual([n(wrap(INNER), '블랙 프라이데이 안내')]); expect(got.dropped.map((d) => d.why)).toEqual(['제목이 없음', '제목이 40자를 넘음']); expect(asked[0]).toContain('제목도 판마다 새로 씁니다');
    }
    const S: FixEnv = { ...E, lms: false, opt080: '0806449247' }; const { who, asked } = ai(JSON.stringify({ 1: { title: '제목', body: '랜드로바 진주점 안내\n12/25~31 세일 최대30%\n금강상품권 사용' } }), '{"1": "ok"}');
    expect((await fixWhole(who, { text: t('(광고) 랜드로바 진주점 최대30%\n브랜드데이 세일 12/25~31\n금강상품권 가능\n무료거부0806449247'), env: S }))!.texts[0].subject).toBe(''); expect(asked[0]).not.toContain('제목도');
  });
});
