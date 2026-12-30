// replaces: none
/**
 * ★ 2026-12-27 C202 스팸 문안 고치기 — 글 전체 새로 쓰기(설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §20)
 *   기준 글 = 1227 실제로 세 통신사에 도착한 폴라초이스 글을 원문의 모양(■ 다섯)에 맞춘 것(★1230 §25) · 막히는 쪽 = 그 글에서 약속 하나씩만 어긴 글.
 */
import { describe, it, expect, vi } from 'vitest';
vi.mock('../../config/database', () => ({ default: { connect: vi.fn(), query: vi.fn() }, query: vi.fn(async () => ({ rows: [] })), mysqlQuery: vi.fn(), withTransaction: vi.fn() }));
import { fixWhole, openBody, wholeUnfit } from '../spam-fix/fix-whole';
import { cutFrom, type FixEnv, type FixText } from '../spam-fix/fix-plan';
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

■ 나이아신아마이드 20% 더블 기획을 블랙 프라이데이 동안 만나보실 수 있습니다.
${U1}

공식몰에서 준비한 내용입니다.
■ 최대 35% 할인
■ 본품 사이즈업
■ 홀리데이 듀오를 구매하시면 미니 4종을 더 드립니다
■ 15만원 이상 구매하시면 수량이 정해진 블랭킷과 펩타이드 미니 2종을 드립니다
${U2}

SKINCARE THAT KEEPS ITS PROMISES
폴라초이스`;
const E: FixEnv = { ad: true, lms: true, opt080: '080-139-5626', sample: null };
const t = (body: string, subject = ''): FixText => ({ body, subject }); const wrap = openBody(FROM).wrap;
/** 새로 쓴 장문(제목은 늘 있다) */
const n = (body: string, subject = '새 안내'): FixText => ({ body, subject });
const why = (inner: string) => wholeUnfit(t(FROM), n(wrap(inner)), E);
const WHO = { companyId: 'c', userId: 'u' };
/**
 * 가짜 AI — says = [쓴 판들, 읽은 답들, 다시 쓴 판들, 다시 읽은 답들]. 단문은 한 번에 묻는다 = 차례대로 답한다.
 *   장문은 판마다 따로 동시에 쓰라고 묻는다(★1231) = k번째 모양을 쓰라면 그 차례의 k번 글을 **k번이라고 적어** 답한다(실제 AI 가 그랬다 · 1231 미리 보기) · 읽기는 함께 = 글마다 그 글에 적힌 답(도착했던 글 = 1번 답).
 *   brief = 짧게 줄인 글에 하는 답(쓰기 · 읽기 차례대로) · asked = 모두 · wrote · read = 모양을 지킨 글 · short = 짧은 글
 */
const aiWith = (brief: string[], ...says: string[]) => {
  const asked: string[] = []; const wrote: string[] = []; const read: string[] = []; const short: string[] = []; const turn: Record<string, number> = {}; const styles: string[] = []; const no = '모르겠습니다';
  const J = (x?: string): any => { try { return JSON.parse(x ?? ''); } catch { return null; } };
  const reply = (system: string, user: string): string => {
    const q = `${system}\n${user}`; asked.push(q); const reads = system.includes('마지막으로 보는 사람');
    if (/원문보다 짧은 글입니다|짧게 줄인 판들/.test(system)) { short.push(q); return brief.shift() ?? no; }
    (reads ? read : wrote).push(q);
    const style = user.split('== 이번에 쓸 판\n')[1];
    if (style) { if (!styles.includes(style)) styles.push(style); const k = String(styles.indexOf(style) + 1); turn[k] = (turn[k] ?? 0) + 1; const v = J(says[(turn[k] - 1) * 2]); return v ? (v[k] ? JSON.stringify({ [k]: v[k] }) : '{}') : no; }
    if (!reads || !system.includes('모양:')) return says.shift() ?? no;
    const verdict = (piece: string): any => {
      for (let i = 0; i < says.length; i += 2) for (const [n, x] of Object.entries<any>(J(says[i]) ?? {})) if (x?.body && piece.includes(x.body.trim())) return J(says[i + 1]) && (J(says[i + 1])[n] ?? null);
      return J(says[1])?.['1'];
    };
    const got = user.split(/\n\n== \d+판\n/).slice(1).map(verdict); return got.every((x) => x === undefined || x === null) && !says.some((x, i) => i % 2 === 1 && J(x)) ? no : JSON.stringify(Object.fromEntries(got.flatMap((x, k) => (x ? [[k + 1, x]] : []))));
  };
  return { asked, wrote, read, short, who: { ...WHO, callModel: async (system: string, user: string) => ({ text: reply(system, user), inputTokens: 0, outputTokens: 0 }) } };
};
const ai = (...says: string[]) => aiWith([], ...says);
const mask = (x: string) => x.replace(U1, '(주소1)').replace(U2, '(주소2)');
const versions = (...b: string[]) => JSON.stringify(Object.fromEntries(b.map((body, k) => [k + 1, { title: '새 안내', body }])));

describe('글자 검사 — 실제로 도착한 글은 지나고, 약속 하나만 어겨도 버린다', () => {
  it('도착한 글', () => { expect(why(INNER)).toBe(''); });
  it.each([
    ['할인율이 사라짐', INNER.replace('■ 최대 35% 할인\n', ''), '숫자가 사라짐'],
    ['금액이 바뀜', INNER.replace('15만원', '10만원'), '다르게 적은 값|달라짐'],
    ['없던 혜택', INNER.replace('■ 본품 사이즈업', '■ 본품 사이즈업, 무료 배송'), '혜택'],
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
    expect(wholeUnfit(from, n('(광고) 덴프스 행사 안내\n베스트셀러를 2+2로 준비했습니다\n■ 유산균\n■ 비타민\n무료거부 0805404256'), E2)).toBe('');
    expect(wholeUnfit(from, n('(광고) 덴프스 행사 안내\n베스트셀러를 넉넉히 준비했습니다\n■ 유산균\n■ 비타민\n무료거부 0805404256'), E2)).toMatch(/숫자가 사라짐/);
  });
  const kk = `(광고)[금강제화] 최대 60% 할인! 올해 마지막 SALE D-3!\n\n★11/22(일) 종료! 놓치면 끝!★\n올해 마지막 정기세일, 이제 단 3일♥\n◎ 정기세일: 11/13(금) ~ 11/22(일)\n★ 마지막 3일! 놓치면 아쉬운 혜택\n＊아울렛 60~30% BIG SALE!\n→ 양말 or 구두약 증정 (선착순)\n▶여성화 69,000원\n▶부츠 99,000~129,000원\n\n무료거부 0805404256`;
  const kkNew = '금강제화 정기세일 안내\n\n올해 마지막 정기세일로 최대 60% 할인합니다.\n◎ 11/13(금)부터 11/22(일)까지 진행합니다\n＊아울렛 60~30% 할인\n→ 먼저 오신 분께 양말 또는 구두약을 드립니다\n▶여성화 69,000원\n▶부츠 99,000~129,000원';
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

/** ★1230 Harold 화면 셋(설계서 §25) — 1228 에 세 통신사에 도착했지만 고객에게 드릴 수 없던 글 */
const TON = `(광고)[톤28] 진심배송1+1에 추가적용되는 VIP 마스터 쿠폰(L7) 오늘 소멸

10년의 고마움을 담아 모든 분께 증정되었던 VIP 마스터 쿠폰(10%)이 오늘 소멸됩니다

VIP쿠폰은 모든 혜택에
추가적용되는 마스터 쿠폰입니다
예) 진심배송 1+1, 오픈런 특가등에 모두 추가적용 가능

VIP 전용 쿠폰 바로가기
▶ ${U1}

*
VIP쿠폰은 L7에게만 드리는 모든 혜택에 추가적용되는 마스터 쿠폰이며 10주년 기념으로 7일간만 모든 회원에게 오픈하여 전달되었습니다
보다 많은 좋은 성분의
바를거리를 경험해보시길 바랍니다

톤28의 모든 크루분들은 VIP입니다

SUPERNATURAL
톤28 드림

무료수신거부 080-330-5758`;
const TON_SHORT = `톤28 VIP 마스터 쿠폰 기한을 알려드립니다

10주년 기념으로 7일간 모든 회원께 전달한 VIP 마스터 쿠폰(10%)은 오늘까지 쓰실 수 있습니다. 원래 L7 회원께만 드리는 쿠폰이며, 진심배송 1+1, 오픈런 특가 등 모든 혜택에 추가로 적용됩니다.

${U1}

SUPERNATURAL
톤28 드림`;
const TON_KEPT = `톤28 VIP 마스터 쿠폰을 안내해 드립니다

10년 동안 보내 주신 마음에 감사드리며 모든 분께 드린 VIP 마스터 쿠폰(10%)은 오늘까지 쓰실 수 있습니다

VIP쿠폰은 다른 행사와
함께 쓰실 수 있는 마스터 쿠폰입니다
예) 진심배송 1+1, 오픈런 특가 등에도 더해서 적용됩니다

VIP 쿠폰은 여기에서 보실 수 있습니다
▶ ${U1}

*
원래 L7 회원께 드리는 쿠폰이며 10주년 기념으로 7일간 모든 회원께 전해 드렸습니다
좋은 성분을 더 많이 담은
바를거리를 만나보시기 바랍니다

톤28 크루는 모두 VIP입니다

SUPERNATURAL
톤28 드림`;
const TE: FixEnv = { ...E, opt080: '080-330-5758' }; const tonWhy = (x: string, arrived = false) => wholeUnfit(t(TON), n(openBody(TON).wrap(x)), TE, arrived);
describe('분량과 모양을 지킨다(★1230 · 장문)', () => {
  it('내용이 빠져 짧아진 글은 버린다 — 이미 도착한 글이어도', () => {
    expect(tonWhy(TON_SHORT)).toMatch(/짧아짐/); expect(tonWhy(TON_SHORT, true)).toMatch(/짧아짐/); expect(tonWhy(TON_KEPT)).toBe('');
  });
  it('항목을 문장으로 이어 쓴 글 · 원문과 다른 기호로 바꾼 글은 버린다', () => {
    const joined = `폴라초이스에서 블랙 프라이데이 행사를 알려 드립니다.\n\n이번 행사에서는 나이아신아마이드 20% 더블 기획을 블프 기간에만 만나보실 수 있습니다.\n${U1}\n\n공식몰에서는 최대 35% 할인과 본품 사이즈업 프로모션을 진행합니다. 홀리데이 듀오를 구매하시면 미니 4종을 함께 드리고, 15만원 이상 구매하시면 수량이 정해진 블랭킷과 펩타이드 미니 2종을 함께 드립니다.\n${U2}\n\nSKINCARE THAT KEEPS ITS PROMISES\n폴라초이스`;
    expect(why(joined)).toMatch(/항목/); expect(why(INNER.replace(/■/g, '-'))).toMatch(/항목.*■/); expect(why(INNER)).toBe('');
  });
  it('재촉만 하는 항목 하나를 뺀 것은 지난다 · 빈 줄이 사라져 한 덩어리가 된 글과 한 줄로 길게 이은 글은 버린다', () => {
    expect(why(INNER.replace('■ 본품 사이즈업\n', ''))).toBe('');   // 빠진 약속은 읽기가 본다
    expect(why(INNER.replace(/\n\n/g, '\n'))).toMatch(/빈 줄/);
    expect(why(INNER.replace('폴라초이스입니다.\n기다리시던', '폴라초이스입니다. 고객 여러분께 감사드리며 올해도 정성껏 준비했으니 천천히 둘러보시기 바랍니다. 기다리시던'))).toMatch(/줄이 너무 긺/);
  });
  it('항목도 빈 줄도 없는 글은 모양을 보지 않는다 · 원래 줄이 긴 글은 그만큼 길어도 된다 · 단문은 90바이트라 보지 않는다', () => {
    const long = '가을 신상품을 매장에서 만나보시고 마음에 드는 색을 골라 보시기 바랍니다 직원이 옆에서 도와 드리겠습니다'; const from = t(`(광고) 다온가구 가을 소식\n${long}`); const F: FixEnv = { ...E, opt080: null };
    expect(wholeUnfit(from, n('(광고) 다온가구에서 전해 드립니다\n새로 나온 가을 상품을 매장에서 보시고 좋아하는 색을 천천히 골라 보세요 궁금한 점은 직원에게 편하게 물어보세요'), F)).toBe('');
    const S: FixEnv = { ...E, lms: false, opt080: '' };
    expect(wholeUnfit(t('다온가구 봄 행사\n■ 소파 할인\n■ 식탁 할인'), t('다온가구 소식\n소파와 식탁을 할인합니다'), S)).toBe('');
  });
  it.each([['1) 소파 30% 할인\n2) 식탁 20% 할인', '1) 소파를 30% 할인합니다\n2) 식탁을 20% 할인합니다', '소파를 30% 할인합니다\n식탁을 20% 할인합니다'], ['- 소파 30% 할인\n- 식탁 20% 할인', '- 소파를 30% 할인합니다\n- 식탁을 20% 할인합니다', '소파를 30% 할인합니다\n식탁을 20% 할인합니다'], ['①소파 30% 할인\n②식탁 20% 할인', '①소파를 30% 할인합니다\n②식탁을 20% 할인합니다', '소파를 30% 할인합니다\n식탁을 20% 할인합니다']])('번호와 줄표도 항목이다 — %s', (from, ok, bad) => {
    const F: FixEnv = { ...E, opt080: null }; const w = (x: string) => wholeUnfit(t(`(광고) 다온가구 봄 행사\n${from}`), n(`(광고) 다온가구 소식\n${x}`), F); expect(w(ok)).toBe(''); expect(w(bad)).toMatch(/항목/);
  });
  it('기호 뒤가 주소뿐인 줄 · 앞에 붙은 뺄셈 · 날짜는 항목이 아니다', () => {
    const F: FixEnv = { ...E, opt080: null }; const from = t(`(광고) 다온가구 봄 행사\n-20% 할인합니다\n9.3(목) 문을 엽니다\n▶ ${U1}`);
    expect(wholeUnfit(from, n(`(광고) 다온가구 소식\n봄 상품을 -20% 할인해 드려요\n9.3(목)부터 문을 열어요\n${U1}`), F)).toBe('');
  });
  const seenShort = { subject: '', body: `(광고)${TON_SHORT}\n\n무료수신거부 080-330-5758`, ok: true };
  it('도착한 적이 있는 짧은 글 = 첫 글이 아니라 마지막 글 · 빠진 내용을 함께 적는다 · 새로 줄여 쓰지 않는다 · 모양을 지킨 글에는 말투의 본으로(★1231 §26)', async () => {
    const { who, wrote, short } = aiWith(['{"1": "ok: 회사의 다짐, 바로가기 안내"}'], versions(TON_KEPT.replace(U1, '(주소1)')), '{"1": "ok"}');
    const got = (await fixWhole(who, { text: t(TON, '쿠폰'), env: TE, past: [seenShort] }))!;
    expect(got.texts).toEqual([n(openBody(TON).wrap(TON_KEPT)), { subject: '쿠폰', body: openBody(TON).wrap(TON_SHORT), short: '회사의 다짐, 바로가기 안내' }]);
    expect(wrote[0]).toContain('== 이미 도착한 글\n톤28 VIP 마스터 쿠폰 기한을'); expect(short).toHaveLength(1); expect(short[0]).toContain('마지막으로 보는 사람');
  });
  it('쓰기와 읽기에 같은 규칙을 준다 · 되는 것을 알린 말이 그것만 된다는 말로 좁아지면 버린다(「금강상품권 가능」 → 「금강상품권 결제」)', async () => {
    const long = ai(versions(mask(INNER)), '{"1": "ok"}', '{}'); await fixWhole(long.who, { text: t(FROM), env: E });
    expect(long.wrote[0]).toMatch(/원문의 모양을 지킵니다/); expect(long.wrote[0]).not.toMatch(/가장 짧은 글|기호와 느낌표를 쓰지 않습니다|줄을 합치거나 나누고/); expect(long.read[0]).toMatch(/모양:/); expect(long.read[0]).not.toMatch(/줄을 합치거나/);
    const S: FixEnv = { ...E, lms: false, opt080: '' }; const sms = ai('{"1": {"body": "다온가구 소식\\n카드도 받습니다"}}', '{"1": "ok"}', '{}'); await fixWhole(sms.who, { text: t('다온가구 봄 행사\n카드 결제 가능'), env: S });
    expect(sms.asked[0]).not.toMatch(/원문의 모양을 지킵니다/); expect(sms.asked[1]).not.toMatch(/모양:/);
    for (const q of [long.wrote[0], long.short[0], sms.asked[0]]) expect(q).toMatch(/그것도 된다는 뜻/); for (const q of [long.read[0], sms.asked[1]]) expect(q).toMatch(/좁아짐:/);
  });
});

describe('새로 쓰기', () => {
  it('주소는 AI 에 가지 않고 원래 주소로 돌아온다 · 읽기에서 떨어진 판은 쓰지 않는다', async () => {
    const B = mask(INNER).replace('안녕하세요, 폴라초이스입니다.\n', '');
    const { who, asked, wrote } = ai(versions(mask(INNER), B, mask(INNER).replace('35%', '30%')), '{"1": "ok", "2": "어색: 셋째 줄"}');
    const got = (await fixWhole(who, { text: t(FROM), env: E }))!;
    expect(got.texts).toEqual([n(wrap(INNER))]);
    expect(got.dropped.map((d) => d.why)).toEqual(['원문과 다르게 적은 값이나 혜택(30%)', '어색: 셋째 줄']);
    for (const q of asked) { expect(q).not.toContain('hlj.kr'); expect(q).not.toContain('080-139-5626'); }
    expect(wrote).toHaveLength(4);   // 쓸 글이 하나라도 있으면 더 쓰지 않는다(먼저 보낸다)
    const none = ai(versions(B), '{"1": "어색: 셋째 줄"}', versions(mask(INNER)), '{"1": "ok"}');
    expect((await fixWhole(none.who, { text: t(FROM), env: E }))!.texts).toEqual([n(wrap(INNER))]); expect(none.wrote[4]).toContain('버려진 판 (어색: 셋째 줄)');   // 하나도 없으면 까닭을 알려 주고 한 번 더
  });
  it('판마다 따로 동시에 쓰고 함께 읽는다(★1231) — AI 가 몇 번이라고 적어 답하든 그 글을 읽는다 · 막힌 글은 알려 주고 같은 글은 버린다', async () => {
    const V = ['가', '나', '다'].map((x) => INNER.replace('블랙 프라이데이 안내', `블랙 프라이데이 소식 ${x}`));
    const S = `폴라초이스에서 블랙 프라이데이를 엽니다\n\n■ 나이아신아마이드는 20% 더블 기획으로 준비했어요.\n${U1}\n\n공식몰에 오시면 만나실 수 있어요.\n■ 최대 35% 할인과 본품 사이즈업이 있어요.\n■ 홀리데이 듀오에는 미니 4종을 함께 드려요.\n■ 15만원 이상 구매하시면 수량이 정해진 블랭킷과 펩타이드 미니 2종을 드려요\n${U2}\n\nSKINCARE THAT KEEPS ITS PROMISES\n폴라초이스`;
    const { who, wrote, read } = ai(versions(...V.map(mask), mask(S)), '{"1": "ok", "2": "ok", "3": "ok"}');
    const got = (await fixWhole(who, { text: t(FROM), env: E, spent: [t(wrap(S))] }))!;
    expect(got.texts).toEqual(V.map((x) => n(wrap(x)))); expect([wrote.length, read.length]).toEqual([4, 1]); expect(new Set(wrote.map((q) => q.split('== 이번에 쓸 판')[1])).size).toBe(4); expect(wrote[0]).toContain('== 또 막힌 글'); expect(got.dropped[0].why).toBe('앞의 글과 같음');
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
  it('쓰기가 허락한 것을 읽기가 흠으로 잡지 않게 같은 말을 준다 — 소제목 낱말 · 첫 줄에서 본문으로 옮긴 말 · 푼 말(★1231 미리 보기 = 폴라초이스 · 톤28 의 모양을 지킨 글 0개)', async () => {
    const { who, wrote, read } = ai(versions(mask(INNER)), '{"1": "ok"}'); await fixWhole(who, { text: t(FROM), env: E });
    expect(wrote[0]).toMatch(/첫 줄에 있던 혜택, 대상, 기한은 본문에 남깁니다/); expect(read[0]).toMatch(/흠이 아닌 것도 있습니다\. 소제목 괄호 안의 낱말을 바꾼 것/); expect(read[0]).toMatch(/본문의 다른 줄에 있는 것, 「추가 증정」을 「함께 드립니다」로/); expect(read[0]).toMatch(/누구나 쓰는 낱말은 아님/);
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
  it('낱말을 꾸민 기호(★★3배★★ · ★ 특가 ★)는 항목이 아니다 — 쓰기 규칙대로 빼도 버리지 않는다 · 진짜 항목은 그대로 센다', () => {
    const lms = (a: string, b: string) => wholeUnfit(t(`(광고) 다온가구 소식\n\n${a}\n무료수신거부 080-139-5626`, '다온'), n(`(광고) 다온가구에서 알려 드립니다\n\n${b}\n무료수신거부 080-139-5626`, '다온 안내'), E);
    expect(lms('★★3배 적립★★\n★ 가을 행사 ★\n의자를 새로 들였습니다', '3배로 적립해 드립니다\n가을 행사를 엽니다\n새 의자가 들어왔습니다')).toBe('');
    expect(lms('★ 3배 적립\n★ 가을 행사\n의자를 새로 들였습니다', '3배로 적립해 드립니다\n가을 행사를 엽니다\n새 의자가 들어왔습니다')).toContain('항목이 한 줄에 하나씩 남지 않음');
  });
  it('항목은 글 전체를 보고 센다 — 둘 이상 늘어선 줄만 목록 · 띄어 쓴 날짜와 낱말을 감싼 기호는 목록이 아니다 · 붙여 쓴 번호도 목록이다(Codex 모양 1R #2 · #3)', () => {
    const lms = (a: string, b: string) => wholeUnfit(t(`(광고) 다온가구 소식\n\n${a}\n무료수신거부 080-139-5626`, '다온'), n(`(광고) 다온가구에서 알려 드립니다\n\n${b}\n무료수신거부 080-139-5626`, '다온 안내'), E);
    for (const [a, b] of [
      ['9. 3.(목) 문을 엽니다\n의자를 새로 들였습니다', '개점일은 9. 3.(목)입니다\n새 의자가 들어왔습니다'],
      ['1. 2.(금) 문을 엽니다\n1. 3.(토) 행사를 엽니다', '개점일은 1. 2.(금)입니다\n행사일은 1. 3.(토)입니다'],
      ['★신상품★ 입고 안내\n★오늘 종료★!\n의자를 새로 들였습니다', '신상품 입고를 안내합니다\n오늘까지 진행합니다\n새 의자가 들어왔습니다'],
      ['◎ 의자를 새로 들였습니다\n매장에서 앉아 보세요', '새 의자가 들어왔습니다\n매장에서 앉아 보실 수 있습니다'],
      // 2R — 새 글의 항목이 날짜 · 금액 · 같은 기호로 시작해도 항목은 항목이다
      ['1) 서울점은 1. 2.(금)부터 엽니다\n2) 부산점은 정상 영업합니다', '1) 1. 2.(금)부터 서울점 문을 엽니다\n2) 부산점은 평소처럼 엽니다'],
      ['1. 서울점은 1. 2.(금)부터 엽니다\n2. 부산점은 정상 영업합니다', '1. 1. 2.(금)부터 서울점 문을 엽니다\n2. 부산점은 평소처럼 엽니다'],
      ['1)3만원 이상 구매 시 컵 증정\n2)의자를 새로 들였습니다', '1)3만원 이상 구매하시면 컵을 드립니다\n2)새 의자가 들어왔습니다'],
      ['■ 의자 신상품\n■ 식탁 신상품', '■ 신상품 의자가 왔습니다 ■\n■ 신상품 식탁이 왔습니다 ■'],
      // 3R — 줄표에 숫자를 붙여 쓴 항목
      ['- 서울점은 1월 2일에 문을 엽니다\n- 부산점은 1월 3일에 문을 엽니다', '-1월 2일에 서울점이 문을 엽니다\n-1월 3일에 부산점이 문을 엽니다'],
      ['-20% 의자\n-30% 식탁', '의자 -20%\n식탁 -30%'],
    ]) expect(lms(a, b), a).toBe('');
    for (const a of ['1.소파\n2.식탁\n3.의자', '1) 소파\n2) 식탁\n3) 의자', '① 소파\n② 식탁\n③ 의자', '- 소파\n- 식탁 A-1\n- 의자', '· 소파·쿠션\n· 식탁\n· 의자']) {
      expect(lms(`${a}\n모두 새로 들였습니다`, '소파와 쿠션, 식탁과 의자 A-1까지\n모두 새로 들어왔습니다'), a).toContain('항목이 한 줄에 하나씩 남지 않음');
      expect(lms(`${a}\n모두 새로 들였습니다`, `${a.replace(/$/gm, '도 있습니다')}\n모두 새로 들어왔습니다`), a).toBe('');
    }
  });
  it('금액 조건의 꼴은 장문에만 정해 준다 — 단문은 90바이트라 원문의 짧은 말을 쓴다(Codex 모양 1R #1)', async () => {
    const long = ai(); await fixWhole(long.who, { text: t(FROM, '블프'), env: E }); expect(long.asked[0]).toContain('15만원 이상 구매하시면');
    const short = ai(); await fixWhole(short.who, { text: t('(광고) 다온가구\n3만원 이상 10% 할인\n무료거부0806449247'), env: { ...E, lms: false, opt080: '0806449247' } }); expect(short.asked[0]).not.toContain('이상 구매하시면');
  });
  it('그 회사가 지어 쓰는 말은 풀지 않고 그대로 쓰게 한다 — 쓰기 · 읽기 · 장문 · 단문(★1231 톤28 「바를거리」 → 「바르는 제품」 · 그 말이 든 글은 KT 도 지난다)', async () => {
    for (const env of [E, { ...E, lms: false }]) {
      const { who, wrote, read } = ai(JSON.stringify({ 1: { title: '블프 소식', body: env.lms ? mask(INNER) : '다온가구 소식\n의자가 새로 들어왔습니다' } }), '{"1": "ok"}');
      await fixWhole(who, { text: env.lms ? t(FROM, '블프') : t('다온가구 안내\n의자 새로 나왔어요'), env });
      expect(wrote[0]).toContain('그 회사가 지어 쓰는 말'); expect(read[0]).toContain('그 회사가 지어 쓰는 말');
    }
  });
  it('제목의 (광고) 는 원문이 쓴 그대로 붙인다 — AI 가 붙였든 안 붙였든 한 번 · 읽기도 붙은 제목을 본다 · 원문 제목에 없으면 붙이지 않는다(★1230 미리 보기)', async () => {
    const say = JSON.stringify({ 1: { title: '블프 소식', body: mask(INNER) }, 2: { title: '(광고) 블프 알림', body: mask(INNER.replace('안내', '소식')) } });
    const { who, read } = ai(say, '{"1": "ok", "2": "ok"}'); const got = (await fixWhole(who, { text: t(FROM, '(광고) 블프 혜택'), env: E }))!;
    expect(got.texts.map((x) => x.subject).sort()).toEqual(['(광고) 블프 소식', '(광고) 블프 알림']); expect(read.some((q) => q.includes('제목: (광고) 블프 소식'))).toBe(true);
    expect((await fixWhole(ai(say, '{"1": "ok", "2": "ok"}').who, { text: t(FROM, '블프 혜택'), env: E }))!.texts.map((x) => x.subject).sort()).toEqual(['블프 소식', '블프 알림']);
    expect((await fixWhole(ai(JSON.stringify({ 1: { title: '(광고)', body: mask(INNER) } }), '{}').who, { text: t(FROM, '(광고) 블프 혜택'), env: E }))!.dropped[0].why).toBe('제목이 없음');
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

describe('짧게 줄인 글 — 모양을 지킨 글이 모두 막혔을 때 보낼 하나(★1231 §26 · 톤28 = 모양을 지킨 새 글 열넷 중 하나 도착 · 짧게 쓴 글이 도착)', () => {
  const KEEP = versions(TON_KEPT.replace(U1, '(주소1)')); const SHORT = versions(TON_SHORT.replace(U1, '(주소1)')); const run = (brief: string[], more: any = {}) => { const x = aiWith(brief, KEEP, '{"1": "ok"}'); return fixWhole(x.who, { text: t(TON, '쿠폰'), env: TE, ...more }).then((got) => ({ got: got!, ...x })); };
  it('맨 뒤에 하나 · 빠진 내용을 적는다 · 약속은 똑같이 지키게 한다', async () => {
    const { got, short, wrote } = await run([SHORT, '{"1": "ok: 회사의 다짐 (주소1), 바로가기 안내"}']);
    expect(got.texts.map((x) => x.short)).toEqual([undefined, '회사의 다짐 주소, 바로가기 안내']); expect(got.texts[1].body).toBe(openBody(TON).wrap(TON_SHORT));
    expect(short[0]).toMatch(/약속은 하나도 빠뜨리지 않습니다/); expect(short[0]).toMatch(/하나도 빠뜨리지 않고, 새로 만들지도 않습니다/); expect(short[0]).not.toMatch(/원문의 모양을 지킵니다|줄여 쓴 글은 버려집니다/); expect(wrote[0]).toMatch(/줄여 쓴 글은 버려집니다/);
  });
  it('약속이 빠진 짧은 글은 버리고 까닭을 알려 한 번 더 쓴다 · 그래도 없으면 모양을 지킨 글만', async () => {
    const bad = versions(TON_SHORT.replace(U1, '(주소1)').replace('10%', '20%')); const again = await run([bad, SHORT, '{"1": "ok"}']);
    expect(again.got.texts.map((x) => x.short)).toEqual([undefined, '']); expect(again.short[1]).toContain('== 버려진 판 (');
    const none = await run([SHORT, '{"1": "빠짐: 오늘까지"}', SHORT, '{"1": "빠짐: 오늘까지"}']); expect(none.got.texts.map((x) => x.short)).toEqual([undefined]); expect(none.short).toHaveLength(3);   // 같은 글을 또 쓰면 읽지 않고 버린다
  });
  it('이미 짧은 글이 있으면 또 쓰지 않는다 · 그 글은 아직 보내지 않았으니 막힌 글로 알려 주지 않는다 · 단문은 줄이지 않는다', async () => {
    const { got, short, wrote } = await run([], { spent: [{ ...n(openBody(TON).wrap(TON_SHORT)), short: '' }] });
    expect([got.texts.map((x) => x.short), short.length]).toEqual([[undefined], 0]); expect(wrote[0]).not.toContain('또 막힌 글\n');
    const S: FixEnv = { ...E, lms: false, opt080: '' }; const sms = ai('{"1": {"body": "다온가구 소식\\n카드도 받습니다"}}', '{"1": "ok"}'); await fixWhole(sms.who, { text: t('다온가구 봄 행사\n카드 결제 가능'), env: S }); expect(sms.short).toHaveLength(0);
  });
  it('모양을 지킨 글이 없어도 짧은 글은 돌려준다 · 써 둔 글을 AI 가 읽어 주지 않았으면 답 없음(null)이다', async () => {
    const only = aiWith([SHORT, '{"1": "ok: 회사의 다짐"}'], '{}', '{}', '{}', '{}'); expect((await fixWhole(only.who, { text: t(TON, '쿠폰'), env: TE }))!.texts.map((x) => x.short)).toEqual(['회사의 다짐']);
    const mute = aiWith([], KEEP); expect(await fixWhole(mute.who, { text: t(TON, '쿠폰'), env: TE })).toBeNull();
  });
  const two = (u = '') => `(광고) 다온가구 매장 안내\n강남점은 평일 저녁 8시까지 문을 엽니다\n분당점은 토요일과 일요일에도 빠짐없이 문을 엽니다\n다온가구는 언제나 정성껏 준비하고 기다리겠습니다${u && `\n${u}`}`;
  const cutBody = '다온가구 매장 소식\n평일 저녁 8시까지 여는 강남점, 주말에도 여는 분당점에서 뵙겠습니다'; const F: FixEnv = { ...E, opt080: null };
  it('줄여 쓴 글은 늘 짧은 글이다 — 모양을 지킨 글로 올리지 않는다(바로 걷히지 않게 · Codex 짧은 글 1R #1) · 원문의 80% 를 넘으면 버린다(289자 → 287자를 「줄었어요」라고 하지 않게 · 1231 미리 보기)', async () => {
    const x = aiWith([versions(cutBody), '{"1": "ok"}'], '{}', '{}'); const got = (await fixWhole(x.who, { text: t(two(), '매장'), env: F }))!; expect(got.dropped).toEqual([]); expect(got.texts).toEqual([{ ...n(`(광고) ${cutBody}`), short: '' }]);
    const long = versions(`${cutBody}\n다온가구는 늘 여러분을 먼저 생각하며 하나하나 준비합니다`); const y = aiWith([long, long], '{}', '{}'); const no = (await fixWhole(y.who, { text: t(two(), '매장'), env: F }))!; expect(no.texts).toEqual([]); expect(no.dropped[0].why).toMatch(/충분히 짧지 않음/); expect(y.short.length).toBe(1);   // 길어서 버려졌으면 다시 쓰지 않는다(첫 글을 늦추기만 한다)
  });
  it('짧아졌는가 = 고객이 넣은 글과 견준다 — 주소를 바꾼 글로 재면 짧은 글이어도 넣은 글로 재서 아니면 버린다(Codex 짧은 글 2R)', async () => {
    const [a, b] = ['https://t.ly/Ab', 'https://hlj.kr/new00001']; const pad = ' 언제든지 편하게 들러 주시기 바랍니다'; const full = (x: string) => `(광고) ${x.replace('(주소1)', b)}`; const body = Array.from({ length: pad.length }, (_x, i) => `${cutBody}${pad.slice(0, i)}\n(주소1)`).find((x) => cutFrom(t(two(b)), t(full(x))) && !cutFrom(t(two(a)), t(full(x))))!; expect(body).toBeTruthy();
    const x = aiWith([versions(body), versions(body)], '{}', '{}'); const got = (await fixWhole(x.who, { text: t(two(b), '매장'), source: t(two(a), '매장'), env: F }))!; expect(got.texts).toEqual([]); expect(got.dropped[0].why).toMatch(/짧지 않음/);
  });
  it('도착했던 짧은 글이 여럿이면 읽기를 지난 가장 최근 것 — 최근 하나가 떨어져도 다음 것을 본다(Codex 짧은 글 1R #3)', async () => {
    const at = (top: string) => ({ subject: '', body: `(광고)${TON_SHORT.replace('기한을 알려드립니다', top)}\n\n무료수신거부 080-330-5758`, ok: true });
    const { got, short } = await run(['{"1": "빠짐: L7 회원", "2": "ok: 회사의 다짐", "3": "ok"}'], { past: [at('소식입니다'), at('기한입니다'), at('안내입니다')] });
    expect(got.texts.map((x) => [x.body.split('\n')[0], x.short])).toEqual([[got.texts[0].body.split('\n')[0], undefined], ['(광고)톤28 VIP 마스터 쿠폰 기한입니다', '회사의 다짐']]); expect(short).toHaveLength(1);
  });
});

describe('이미 도착한 글을 바탕으로(★1227 Harold 「가장 높은 확률에 도전해」 — 200일 기록: 막힌 내용을 다시 쓸 때 도착한 글에 가까우면 KT 80%, 막힌 글에 가까우면 27%)', () => {
  const past = (inner: string, ok = true, subject = '') => ({ subject, body: `(광고)${inner}\n무료거부0801395626`, ok });
  const OTHER = `폴라초이스 가을 소식\n\n안녕하세요, 김하늘님.\n가을 신제품을 준비했습니다. 매장에서 만나보실 수 있습니다.\nhttps://shop.example/fall?c=1\n문의 02-0000-1234\n\n폴라초이스`;
  /** 원문 문장을 많이 남긴 글(약속은 모두 지켰다) */
  const NEAR = FROM.split('\n').slice(1, -1).join('\n').replace('폴라초이스 블랙 프라이데이가 시작됩니다.', '폴라초이스 블랙 프라이데이가 시작됩니다!').replace('■ 블프 한정', '■ 블프 한정 상품')
    .replace('■ 최대 35% 할인', '■ 최대 35% 할인 진행').replace('■ 본품 사이즈업 프로모션', '■ 본품 사이즈업 프로모션 진행').replace('추가 증정\n', '추가 증정 진행\n').replace(/^/, '폴라초이스 안내\n');
  it('같은 내용으로 도착한 글이 있으면 그 글이 첫 글이다 — 원문의 광고 표시 · 수신거부 줄로 · 제목이 저장돼 있지 않으면 원문 제목 · 읽기는 그 글도 본다', async () => {
    const { who, asked, read } = ai(versions(...['가', '나'].map((x) => mask(INNER).replace('안내', `소식 ${x}`))), '{"1": "ok", "2": "ok", "3": "ok"}');
    const got = (await fixWhole(who, { text: t(FROM, '블프 혜택'), env: E, past: [past(OTHER), past(INNER)] }))!;
    expect(got.texts[0]).toEqual({ subject: '블프 혜택', body: wrap(INNER) }); expect(got.texts).toHaveLength(3);
    expect(read.some((q) => q.includes(`== 1판\n제목: 블프 혜택\n${mask(INNER)}`))).toBe(true);
    for (const q of asked) expect(q).not.toMatch(/hlj\.kr|shop\.example|0801395626/);
  });
  it('AI 가 새 글을 못 써도 도착한 글은 쓴다 · 저장된 제목은 광고 표시를 떼고 쓴다', async () => {
    const { who } = ai('모르겠습니다', '{"1": "ok"}', '모르겠습니다');
    expect((await fixWhole(who, { text: t(FROM, '블프 혜택'), env: E, past: [past(INNER, true, '(광고) 블랙 프라이데이')] }))!.texts).toEqual([{ subject: '블랙 프라이데이', body: wrap(INNER) }]);
  });
  it.each([
    ['약속이 다르다', INNER.replace('35%', '30%')], ['주소가 다르다', INNER.replace(U2, 'https://hlj.kr/zzzz9999')], ['받는 사람 이름이 들었다', INNER.replace('안녕하세요,', '안녕하세요 김하늘님,')], ['넣은 글 그대로다', FROM.replace('(광고) ', '').replace('\n무료수신거부 080-139-5626', '')],
  ])('그대로 쓸 수 없는 도착한 글 = 첫 글로 쓰지 않는다 — %s', async (_n, inner) => {
    const got = await fixWhole(ai(versions('엉뚱한 글'), versions('엉뚱한 글')).who, { text: t(FROM, '블프'), env: E, past: [past(inner)] });
    expect(got!.texts).toEqual([]);
  });
  it.each(['김하늘  고객님', 'Alex Kim님', '홍*동님', '김하늘 상무님', '하늘 님', '김하늘 VIP 고객님', '[김하늘] 고객님', '김하늘 귀하', '김하늘 (V.I.P.) 고객님', '김하늘. 고객님', '김하늘! 소중한 고객님', '김하늘님, 첫 구매하신 고객님', '김하늘구매하신 고객님'])('받는 사람 이름은 표기가 달라도 AI 에 가지 않고 첫 글로 쓰지 않는다 — %s(Codex 바탕 1R ~ 4R)', async (name) => {
    const inner = INNER.replace('안녕하세요,', `${name}, 안녕하세요.`); const { who, asked } = ai(versions('엉뚱한 글'), versions('엉뚱한 글'));
    expect((await fixWhole(who, { text: t(FROM, '블프'), env: E, past: [past(inner), past(`${OTHER}\n010 1234 5678 / 1800-8125 / 02.333.4444\n문의 010(1234)5678, 010  1234  5678`)] }))!.texts).toEqual([]);
    expect(asked[0]).toContain('고객님, 안녕하세요.'); for (const q of asked) expect(q).not.toMatch(/하늘|Alex|홍\*동|1234 ?[ )]|1800-8125|333\.4444/);
  });
  it('누구나 부르는 말은 이름이 아니다 — 그대로 첫 글로 쓴다', async () => {
    for (const call of ['소중한 고객님', '안녕하세요 고객님', '찾아주신 고객님', '모든 회원님', '찾아주신 소중한 고객님', '함께해 주신 고객님', '첫 구매하신 고객님', '폴라초이스 고객님']) {
      const inner = INNER.replace('안녕하세요,', `${call}께 전합니다.`);
      expect((await fixWhole(ai('모르겠습니다', '{"1": "ok"}', '모르겠습니다').who, { text: t(FROM, '블프'), env: E, past: [past(inner)] }))!.texts.map((x) => x.body), call).toEqual([wrap(inner)]);
    }
    // 첫 줄에서 부르면 원문의 (광고) 가 앞에 붙는다 · 제목도 같다(Codex 바탕 3R #2)
    const top = `소중한 고객님께 전합니다.\n${INNER}`;
    expect((await fixWhole(ai('모르겠습니다', '{"1": "ok"}', '모르겠습니다').who, { text: t(FROM, '(광고) 블프'), env: E, past: [past(top, true, '(광고) 고객님께 드리는 소식')] }))!.texts).toEqual([{ subject: '(광고) 고객님께 드리는 소식', body: wrap(top) }]);
  });
  it('가장 최근의 답만 — 도착했던 글이 그 뒤에 막혔으면 쓰지 않는다', async () => {
    const got = await fixWhole(ai(versions('엉뚱한 글'), versions('엉뚱한 글')).who, { text: t(FROM, '블프'), env: E, past: [past(INNER, false), past(INNER)] });
    expect(got!.texts).toEqual([]);
  });
  it('이번에 보낸 도착한 글은 다시 쓰지 않는다 · 전에 막힌 단문과 똑같은 판도 버린다', async () => {
    const got = await fixWhole(ai(versions('엉뚱한 글'), versions('엉뚱한 글')).who, { text: t(FROM, '블프'), env: E, spent: [t(wrap(INNER))], past: [past(INNER)] });
    expect(got!.texts).toEqual([]);
    const S: FixEnv = { ...E, lms: false, opt080: '' }; const { who } = ai('{"1": {"body": "다온가구 소식\\n카드도 받습니다"}, "2": {"body": "다온가구 안내\\n카드 받습니다"}}', '{"1": "ok"}', '{}');
    const sms = (await fixWhole(who, { text: t('다온가구 봄 행사\n카드 결제 가능'), env: S, past: [past('다온가구 소식\n카드도 받습니다', false)] }))!;
    expect(sms.texts.map((x) => x.body)).toEqual(['다온가구 안내\n카드 받습니다']); expect(sms.dropped[0].why).toBe('앞의 글과 같음');
  });
  it('주소를 바꾼 글에서 쓸 때도 원래 주소로 도착한 글을 알아본다 — 도착한 그 글 그대로', async () => {
    const linked = FROM.replace(U1, 'https://hlj.kr/new00001').replace(U2, 'https://hlj.kr/new00002');
    const { who, read } = ai('모르겠습니다', '{"1": "ok"}', '모르겠습니다');
    expect((await fixWhole(who, { text: t(linked, '블프'), source: t(FROM, '블프'), env: E, past: [past(INNER)] }))!.texts).toEqual([{ subject: '블프', body: wrap(INNER) }]);
    expect(read[0]).toContain(mask(INNER));   // 읽기에는 같은 번호의 가림으로
  });
  it('AI 에 도착한 글을 본으로 준다 — 원문에 없는 주소 · 전화번호 · 받는 사람 이름은 가린다 · 앞서 막힌 비슷한 글도 알려 준다 · 도착한 글이 없으면 그 말이 없다', async () => {
    const { who, asked } = ai(); await fixWhole(who, { text: t(FROM, '블프'), env: E, past: [past(OTHER), past(NEAR, false)] });
    expect(asked[0]).toContain('== 이미 도착한 글\n폴라초이스 가을 소식'); expect(asked[0]).toMatch(/\n고객님\.\r?\n가을 신제품을/); expect(asked[0]).toContain('13. 「이미 도착한 글」');
    expect(asked[0]).toContain('== 또 막힌 글\n폴라초이스 안내'); expect(asked[0]).not.toMatch(/김하늘|shop\.example|02-0000-1234|주소3/);
    const none = ai(); await fixWhole(none.who, { text: t(FROM, '블프'), env: E }); expect(none.asked[0]).not.toMatch(/이미 도착한 글|또 막힌 글/);
  });
  it('도착한 글에 가깝고 막힌 글에서 먼 판부터 보낸다', async () => {
    const far = INNER.replace('폴라초이스 블랙 프라이데이 안내', '블랙 프라이데이를 폴라초이스가 준비했습니다').replace('기다리시던 블랙 프라이데이를 시작했습니다.', '고객 여러분을 위해 블랙 프라이데이 행사를 열었습니다. 공식몰로 오시면 됩니다.').replace('안녕하세요, 폴라초이스입니다.\n', '');
    const close = INNER.replace('안내', '소식'); const seen = past(INNER.replace('35%', '25%'));   // 다른 때의 행사(그대로는 못 쓴다)
    const got = (await fixWhole(ai(versions(mask(far), mask(close)), '{"1": "ok", "2": "ok"}', '{}').who, { text: t(FROM, '블프'), env: E, past: [seen] }))!;
    expect(got.texts.map((x) => x.body)).toEqual([wrap(close), wrap(far)]);
  });
  it('막힌 글과 많이 닮은 판은 버린다(장문) — 모두 닮았으면 가장 덜 닮은 하나만', async () => {
    expect(why(NEAR)).toBe('');   // 글자 검사는 지나는 글이다
    const two = (await fixWhole(ai(versions(mask(NEAR), mask(INNER)), '{"1": "ok", "2": "ok"}', '{}').who, { text: t(FROM, '블프'), env: E }))!;
    expect(two.texts.map((x) => x.body)).toEqual([wrap(INNER)]); expect(two.dropped.map((d) => d.why)).toContain('막힌 글과 많이 닮음');
    const all = (await fixWhole(ai(versions(mask(NEAR)), '{"1": "ok"}', '{}').who, { text: t(FROM, '블프'), env: E }))!;
    expect(all.texts.map((x) => x.body)).toEqual([wrap(NEAR)]);
  });
});
