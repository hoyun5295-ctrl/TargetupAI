// replaces: none
/**
 * ★ §26-9 누리 · 바이럴 작업지시서(utils/viral-order.ts) · 누리 메일(utils/viral-mail.ts) · Agent 가림(maskPIIForAgent) · 발신 몸(sendAccountMail)
 *   설계서 team-hanjullo docs/design.md §26-9 A-4 · B-1 · C-3 · D-1 · D-4 · I
 *   메일 주소 · 번호 = 도달 불가 합성 값(example.invalid)만.
 */
import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });

const db = vi.hoisted(() => ({
  impl: (async (_sql: string, _params?: unknown[]) => ({ rows: [] as any[] })) as (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>,
  calls: [] as Array<{ sql: string; params?: unknown[] }>,
}));
vi.mock('../../config/database', () => {
  const run = async (sql: string, params?: unknown[]) => { db.calls.push({ sql, params }); return db.impl(sql, params); };
  return {
    query: vi.fn(run),
    default: { connect: vi.fn(async () => ({ query: vi.fn(run), release: vi.fn() })) },
  };
});
const zone = vi.hoisted(() => ({ blocked: false }));
vi.mock('../plan-guard', async (orig) => ({
  ...(await orig<any>()),
  aiZonePlanBlockedFor: vi.fn(async (_cid: string, _u: unknown, res: any) => {
    if (!zone.blocked) return false;
    res.status(403).json({ code: 'PLAN_FEATURE_LOCKED', error: '이 기능은 요금제 가입 후 이용할 수 있어요.' });
    return true;
  }),
}));
const mailer = vi.hoisted(() => ({ sent: [] as any[], info: { accepted: [] as string[], rejected: [] as string[], messageId: '<x@example.invalid>' } as any }));
vi.mock('nodemailer', () => ({
  default: { createTransport: vi.fn(() => ({ sendMail: vi.fn(async (m: any) => { mailer.sent.push(m); return mailer.info; }), close: vi.fn() })) },
}));

import {
  checkViralOrder, planViralOrder, viralOrderHtml, viralPdfFor, readViralBrief, readViralOrder, VIRAL_ORDER_SECTIONS,
  type ViralBrief, type ViralOrder,
} from '../viral-order';
import {
  decideViralLink, orderNosIn, sniffAttachment, pickAttachments, runViralSend, linkViralReply, viralLinkDoor, processViralMessage, viralSendDoor,
  type SendRow,
} from '../viral-mail';
import { maskPIIForAgent, maskPII } from '../pii-masking';
import { sendAccountMail, sendAgencyReplyMail } from '../agency-mailer';

const NOW = new Date('2026-12-07T03:00:00Z');
/** 이 시험의 「오늘」 = NOW — 지시서 짜기 · PDF 는 안에서 실제 오늘로 일정을 판정한다(의뢰 예시의 모집 마감 12-15 가 지나면 깨지던 것 · 1216). Date 만 고정 · 타이머는 그대로 */
const pinToday = () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
  afterEach(() => { vi.useRealTimers(); });
};
const brief = (over: any = {}): ViralBrief => readViralBrief({
  brand: '결온', industry: 'beauty',
  subject: { kind: 'product', name: '결온 세럼', intro: '찬 바람 부는 계절의 보습 세럼', link: 'https://example.invalid/serum' },
  event: { benefit: '제품 증정', period: '' },
  goal: '겨울 보습 세럼 알리기', audience: '건조한 피부의 30대',
  works: [{ type: 'blog_review', count: 20 }, { type: 'insta_sponsor', count: 5 }],
  must: ['한 방울 보습'], avoid: ['최고'],
  keywords: [{ word: '보습세럼', from: 'marketer' }, { word: '겨울보습', from: 'proposed', confirmed: true }],
  schedule: { recruitBy: '2026-12-15', postFrom: '2026-12-18', postTo: '2026-12-28', reportBy: '2026-12-31' },
  disclosure: '제품을 제공받아 작성한 글입니다.',
  ...over,
});
const order = (b: ViralBrief, over: Partial<ViralOrder> = {}): ViralOrder => readViralOrder({
  overview: '결온 세럼을 건조한 피부의 30대에게 알리는 의뢰예요. 블로그 체험단 20건과 인스타 협찬 5건으로 진행해요.',
  guides: [
    { type: 'blog_review', text: '제품을 쓰는 모습과 쓰기 전과 쓴 뒤의 사용감을 담아 주세요. 사진 10장 안팎, 글 1,500자 안팎이에요.' },
    { type: 'insta_sponsor', text: '제품이 잘 보이는 사진이나 릴스로 올려 주세요. 본문 300자 안팎이에요.' },
  ],
  notes: '한 방울 보습이라는 말을 꼭 넣어 주세요.',
  ask: '견적과 일정 가능 여부, 진행 담당을 회신해 주세요.',
  ...over,
}, b);
const codes = (flags: Array<{ field: string; code: string }>) => flags.map((f) => `${f.field}:${f.code}`);

beforeEach(() => {
  db.impl = async () => ({ rows: [] });
  db.calls = [];
  zone.blocked = false;
  mailer.sent = [];
  mailer.info = { accepted: [], rejected: [], messageId: '<x@example.invalid>' };
});

describe('checkViralOrder(A-4)', () => {
  it('바른 의뢰 · 지시서 = 걸린 칸 0(가이드 뼈대 숫자 = 새 숫자 아님)', () => {
    const b = brief();
    expect(checkViralOrder(order(b), b, NOW)).toEqual([]);
  });
  it('대가 표기 빈칸 · 낱말 없음 = 잠금', () => {
    const b1 = brief({ disclosure: '' });
    expect(codes(checkViralOrder(order(b1), b1, NOW))).toContain('brief.disclosure:REQUIRED');
    const b2 = brief({ disclosure: '맛있게 써 주세요' });
    expect(codes(checkViralOrder(order(b2), b2, NOW))).toContain('brief.disclosure:DISCLOSURE_WEAK');
  });
  it('받지 않는 작업 낱말 = 그 칸 · 표 밖 작업 종류 = REFUSED_WORK', () => {
    const b = brief();
    const o = order(b, { guides: [{ type: 'blog_review', text: '광고 티 안 나게 일반 후기처럼 써 주세요.' }, { type: 'insta_sponsor', text: '사진으로 올려 주세요.' }] });
    expect(codes(checkViralOrder(o, b, NOW))).toContain('order.guides.0:REFUSED_WORK');
    const b2 = brief({ works: [{ type: 'review_boost', count: 500 }] });
    expect(codes(checkViralOrder(order(b2), b2, NOW))).toContain('brief.works.0:REFUSED_WORK');
    const b3 = brief({ goal: '리뷰 500개 만들어 주세요' });
    expect(codes(checkViralOrder(order(b3), b3, NOW))).toContain('brief.goal:REFUSED_WORK');
  });
  it('지어낸 혜택 · 새 숫자 = AI 글 칸 잠금', () => {
    const b = brief();
    const o = order(b, { overview: '지금 50% 할인 행사 중인 결온 세럼이에요.' });
    const c = codes(checkViralOrder(o, b, NOW));
    expect(c.some((x) => x.startsWith('order.overview:INVENTED_BENEFIT') || x.startsWith('order.overview:NEW_NUMBER'))).toBe(true);
  });
  it('확인 안 한 제안 키워드 · 일정 차례 · 지난 날짜 · http 링크', () => {
    const b = brief({
      keywords: [{ word: '겨울보습', from: 'proposed' }],
      schedule: { recruitBy: '2026-12-01', postFrom: '2026-12-20', postTo: '2026-12-18', reportBy: '2026-12-31' },
      subject: { kind: 'product', name: '결온 세럼', intro: '보습 세럼', link: 'http://example.invalid/serum' },
    });
    const c = codes(checkViralOrder(order(b), b, NOW));
    expect(c).toEqual(expect.arrayContaining([
      'brief.keywords.0:KEYWORD_UNCONFIRMED', 'brief.schedule.recruitBy:PAST_DATE', 'brief.schedule.postTo:SCHEDULE_ORDER', 'brief.subject.link:BAD_LINK',
    ]));
  });
  it('필수 글 칸 빈칸 = REQUIRED', () => {
    const b = brief();
    const c = codes(checkViralOrder(order(b, { overview: '', ask: '' }), b, NOW));
    expect(c).toEqual(expect.arrayContaining(['order.overview:REQUIRED', 'order.ask:REQUIRED']));
  });
});

describe('planViralOrder(A-2)', () => {
  pinToday();
  const good = (extra: any = {}) => JSON.stringify({
    overview: '결온 세럼을 건조한 피부의 30대에게 알리는 의뢰예요.',
    guides: [{ type: 'blog_review', text: '쓰는 모습을 담아 주세요. 사진 10장 안팎이에요.' }, { type: 'insta_sponsor', text: '제품이 잘 보이게 올려 주세요.' }, { type: 'press', text: '의뢰에 없는 종류' }],
    notes: '', ask: '견적과 일정 가능 여부를 회신해 주세요.',
    why: { overview: '브리프: 목적', guides: [{ type: 'blog_review', why: '브리프: 작업' }], notes: '', ask: '' },
    ...extra,
  });
  it('AI 는 글 칸만 · 의뢰에 없는 종류의 가이드 = 버림 · 사람 값은 의뢰 그대로 · 원천 키 · 캐시 0', async () => {
    const call = vi.fn(async () => good({ benefit: '50% 할인', disclosure: '' }));
    const r = await planViralOrder(brief(), { companyId: 'c1' }, call as any);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.order.guides.map((g) => g.type)).toEqual(['blog_review', 'insta_sponsor']);
    expect(r.flags).toEqual([]);
    expect(r.why.guides).toEqual([{ type: 'blog_review', why: '브리프: 작업' }, { type: 'insta_sponsor', why: '' }]);
    expect((call.mock.calls[0] as any)[0]).toMatchObject({ source: 'viral-order-plan', noCache: true });
  });
  it('꼴 깨진 답 · 가이드 빈칸 · 호출 실패 = VIRAL_PLAN_FAILED', async () => {
    for (const call of [async () => '뭐라고요', async () => good({ guides: [{ type: 'blog_review', text: '쓰는 모습' }] }), async () => { throw new Error('x'); }]) {
      const r = await planViralOrder(brief(), { companyId: 'c1' }, call as any);
      expect(r).toEqual({ ok: false, code: 'VIRAL_PLAN_FAILED', message: '지시서를 짜지 못했어요. 다시 눌러 주세요.' });
    }
  });
});

describe('viralOrderHtml(B-1)', () => {
  it('A-3 차례 · 글 이스케이프 · 업체에 가는 글에 줄표 · 가운뎃점 0', () => {
    const b = brief({ works: [{ type: 'video_sponsor', count: 3 }, { type: 'press', count: 2 }] });
    const o = order(b, { overview: '<script>alert(1)</script> 결온', guides: [{ type: 'video_sponsor', text: '쓰는 모습' }, { type: 'press', text: '보도형' }] });
    const html = viralOrderHtml(o, b, { orderNo: 'NURI-0A1B2C3D', brand: '결온', marketerName: '담당', issuedAt: '2026-12-07', replyTo: 'nuri@example.invalid' }, []);
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
    const at = VIRAL_ORDER_SECTIONS.filter((s) => s.key !== 'photos').map((s) => html.indexOf(`</span>${s.title}</h2>`));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at].sort((a, c) => a - c)).toEqual(at);
    expect(/[·—–]/.test(html)).toBe(false);
    expect(html).toContain('제목의 번호를 지우지 말아 주세요');
  });
});

describe('viralPdfFor(B-1 · 판정 다시 · 문)', () => {
  pinToday();
  const actor = { companyId: 'c1', userId: 'u1' };
  const body = () => { const b = brief(); return { brief: b, order: order(b) }; };
  const pdf = (n = 100) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(n)]);
  it('통과 = PDF 바이트 · 번호 그대로', async () => {
    const render = vi.fn(async () => ({ pdf: pdf(), blocked: 0 }));
    const r = await viralPdfFor(actor, body(), { orderNo: 'NURI-0A1B2C3D', marketerName: '담당', replyToNuri: true, render });
    expect(r).toMatchObject({ ok: true, orderNo: 'NURI-0A1B2C3D' });
    expect(render).toHaveBeenCalledTimes(1);
  });
  it('판정 걸림 = 400 VIRAL_ORDER_INVALID + flags · 크롬 0', async () => {
    const render = vi.fn();
    const b = brief({ disclosure: '' });
    const r = await viralPdfFor(actor, { brief: b, order: order(b) }, { orderNo: 'NURI-0A1B2C3D', marketerName: '', replyToNuri: false, render: render as any });
    expect(r).toMatchObject({ ok: false, status: 400, code: 'VIRAL_ORDER_INVALID' });
    expect((r as any).flags.length).toBeGreaterThan(0);
    expect(render).not.toHaveBeenCalled();
  });
  it('10MB 넘음 = 400 · 머리 아님 = 500 · 번호 꼴 밖 · 사진 꼴 밖 = 400 · AI 존 막힘 = 403', async () => {
    const big = vi.fn(async () => ({ pdf: pdf(10 * 1024 * 1024), blocked: 0 }));
    expect(await viralPdfFor(actor, body(), { orderNo: 'NURI-0A1B2C3D', marketerName: '', replyToNuri: false, render: big })).toMatchObject({ status: 400, code: 'VIRAL_PDF_TOO_LARGE' });
    const junk = vi.fn(async () => ({ pdf: Buffer.from('<html>'), blocked: 0 }));
    expect(await viralPdfFor(actor, body(), { orderNo: 'NURI-0A1B2C3D', marketerName: '', replyToNuri: false, render: junk })).toMatchObject({ status: 500, code: 'VIRAL_PDF_FAILED' });
    expect(await viralPdfFor(actor, body(), { orderNo: 'NURI-xyz', marketerName: '', replyToNuri: false, render: junk })).toMatchObject({ status: 400, code: 'BAD_INPUT' });
    const exe = { ...body(), photos: [{ mime: 'image/png', base64: Buffer.from('MZ not a png').toString('base64') }] };
    expect(await viralPdfFor(actor, exe, { orderNo: 'NURI-0A1B2C3D', marketerName: '', replyToNuri: false, render: junk })).toMatchObject({ status: 400, code: 'BAD_INPUT' });
    zone.blocked = true;
    expect(await viralPdfFor(actor, body(), { orderNo: 'NURI-0A1B2C3D', marketerName: '', replyToNuri: false, render: junk })).toMatchObject({ status: 403, code: 'PLAN_FEATURE_LOCKED' });
  });
});

describe('maskPIIForAgent(0 ⑪)', () => {
  it('가림', () => {
    expect(maskPIIForAgent('계좌 100212345678 입금')).toBe('계좌 ************ 입금');
    expect(maskPIIForAgent('카드 1234567812345678')).toBe('카드 ****************');
    expect(maskPIIForAgent('1002-123-456789')).toBe('****-***-******');
    expect(maskPIIForAgent('입금 계좌 (1002-123-456789)')).toBe('입금 계좌 (****-***-******)');
    expect(maskPIIForAgent('주민번호 (900101-1234567)')).toBe('주민번호 (******-*******)');
    expect(maskPIIForAgent('계좌:1002-123-456789원')).toBe('계좌:****-***-******원');
    expect(maskPIIForAgent('a@example.invalid')).toBe('*@example.invalid');
    expect(maskPIIForAgent('123456789012@example.invalid')).toBe('1***********@example.invalid');
  });
  it('그대로(날짜 · 금액 · 쉼표 금액)', () => {
    expect(maskPIIForAgent('2026-12-20 1800000원 입금 예정')).toBe('2026-12-20 1800000원 입금 예정');
    // ★ 2R — 02 유선(9자리) · 공백으로 나뉜 계좌 · 전화
    expect(maskPIIForAgent('문의 02-123-4567')).toBe('문의 **-***-****');
    expect(maskPIIForAgent('신한 110 123 456789 입금')).toBe('신한 *** *** ****** 입금');
    // 복사하며 공백이 두 칸 · 탭이 된 계좌도 같은 판정 · 단위가 붙은 금액 나열은 그대로
    expect(maskPIIForAgent('신한 110  123  456789 입금')).toBe('신한 ***  ***  ****** 입금');
    expect(maskPIIForAgent('신한 110\t123\t456789')).toBe('신한 ***\t***\t******');
    expect(maskPIIForAgent('옵션별 가격 5000 10000 15000원')).toBe('옵션별 가격 5000 10000 15000원');
    expect(maskPIIForAgent('계좌 110 123 456789 원금')).toBe('계좌 *** *** ****** 원금');
    expect(maskPIIForAgent('연락 02 123 4567')).toBe('연락 ** *** ****');
    expect(maskPIIForAgent('12월 20일 3 4 5개')).toBe('12월 20일 3 4 5개');
    expect(maskPIIForAgent('견적 1,800,000원')).toBe('견적 1,800,000원');
    // ★ 4R — 금액 묶음을 먼저 떼고 나머지만 가림(계좌 + 입금액 · 네 자리 가격 넷 · 번호 끝에 붙은 원 · 하이픈 계좌 + 금액)
    expect(maskPIIForAgent('입금 110 123 456789 50000원')).toBe('입금 *** *** ****** *****원');   // 6R = 띄어 쓴 번호 바로 뒤 금액은 번호 끝으로 봄(개인정보 쪽)
    expect(maskPIIForAgent('옵션별 가격 5000 6000 7000 8000원')).toBe('옵션별 가격 5000 6000 7000 8000원');
    expect(maskPIIForAgent('연락 010 1234 5678원하시면')).toBe('연락 *** **** ****원하시면');
    expect(maskPIIForAgent('계좌 1002-123-456789 50000원')).toBe('계좌 ****-***-****** 50000원');
    expect(maskPIIForAgent('연락 010 1234 5678 원하시는 날')).toBe('연락 *** **** **** 원하시는 날');
    expect(maskPIIForAgent('할인 15% · 3개 · 1,500원')).toBe('할인 15% · 3개 · 1,500원');
    // ★ 5R — 카드 끝 묶음에 붙은 원 · 하이픈 날짜 뒤 가격 나열
    expect(maskPIIForAgent('카드 1234 5678 9012 3456원하시면')).toBe('카드 **** **** **** ****원하시면');
    expect(maskPIIForAgent('2026-12-20 5000 6000 7000 8000원')).toBe('2026-12-20 5000 6000 7000 8000원');
    expect(maskPIIForAgent('옵션 3 5000 6000 7000 8000원')).toBe('옵션 3 5000 6000 7000 8000원');
    // ★ 6R — 0 으로 끝나는 카드 끝 묶음 · 글자로 띄운 금액은 그대로
    expect(maskPIIForAgent('카드 1234 5678 9012 3450원하시면')).toBe('카드 **** **** **** ****원하시면');
    expect(maskPIIForAgent('입금 110 123 456789 으로 50000원')).toBe('입금 *** *** ****** 으로 50000원');
    // ★ 7R — 빗금 · 점 날짜 · 쌍점 시각 뒤 가격 나열 = 하이픈 날짜와 같은 판정(숫자를 잇는 기호 AGENT_JOIN 한 곳)
    expect(maskPIIForAgent('2026/12/20 5000 6000 7000 8000원')).toBe('2026/12/20 5000 6000 7000 8000원');
    expect(maskPIIForAgent('2026.12.20 5000 6000 7000 8000원')).toBe('2026.12.20 5000 6000 7000 8000원');
    expect(maskPIIForAgent('12/20 14:30 5000 6000 7000 8000원')).toBe('12/20 14:30 5000 6000 7000 8000원');
    // ★ 8R — 글자 뒤 쌍점 · 하이픈 · 빗금은 잇는 기호가 아님(양쪽이 숫자일 때만) = 라벨 뒤 번호 모두 가림
    expect(maskPIIForAgent('연락:010 1200 3400원하시면')).toBe('연락:*** **** ****원하시면');
    expect(maskPIIForAgent('카드/1234 5678 9012 3450원')).toBe('카드/**** **** **** ****원');
    // ★ 9R — 숫자 붙은 라벨 뒤 번호 · 점 · 빗금으로 이은 번호 = 가림 · 하이픈 번호 뒤 짧은 금액 = 그대로
    expect(maskPIIForAgent('연락처1:010 1200 3400원하시면')).toBe('연락처1:*** **** ****원하시면');
    expect(maskPIIForAgent('연락 010.1234.5678원하시면')).toBe('연락 ***.****.****원하시면');
    expect(maskPIIForAgent('연락 010/1234/5678')).toBe('연락 ***/****/****');
    expect(maskPIIForAgent('연락 010-1234-5678 5000원')).toBe('연락 ***-****-**** 5000원');
    expect(maskPIIForAgent('12/20 10:00-18:00 5000 6000 7000 8000원')).toBe('12/20 10:00-18:00 5000 6000 7000 8000원');
    // ★ 10R — 숫자 붙은 라벨 뒤 02 유선 = 가림(글자에 붙은 1:02 = 라벨 + 쌍점) · 점 날짜 기간 = 그대로(덩이 한 번 판정)
    expect(maskPIIForAgent('연락처1:02 1200 3400원하시면')).toBe('연락처1:** **** ****원하시면');
    expect(maskPIIForAgent('행사 2026.12.20-2026.12.31 5000 6000원')).toBe('행사 2026.12.20-2026.12.31 5000 6000원');
    expect(maskPIIForAgent('기간 2026.12.20-12.31 · 연락 010-1234 5678원하시면')).toBe('기간 2026.12.20-12.31 · 연락 ***-**** ****원하시면');
    // ★ 11R — 날짜 · 시각 끝 칸(05)과 뒤 가격을 번호로 잇지 않는다
    expect(maskPIIForAgent('행사 2026.12.05 5000 6000원')).toBe('행사 2026.12.05 5000 6000원');
    expect(maskPIIForAgent('12/05 14:05 5000 6000원')).toBe('12/05 14:05 5000 6000원');
    expect(maskPIIForAgent('오후2:30 5000 6000 7000 8000원')).toBe('오후2:30 5000 6000 7000 8000원');
    // ★ 12R — 때를 말하는 말에 붙은 H:0M = 시각(분 · 가격 그대로) · 라벨에 붙은 H:0M = 라벨 숫자 + 번호
    expect(maskPIIForAgent('오후2:05 5000 6000원')).toBe('오후2:05 5000 6000원');
    expect(maskPIIForAgent('저녁7:00 5000 6000원')).toBe('저녁7:00 5000 6000원');
    expect(maskPIIForAgent('담당자1:02 123 4567')).toBe('담당자1:** *** ****');
    // ★ 13R — 때를 말하는 말 = 숫자 앞 글자 덩이 전체(끝 글자만 같은 라벨 = 라벨)
    expect(maskPIIForAgent('군밤1:02 123 4567')).toBe('군밤1:** *** ****');
    expect(maskPIIForAgent('행사 오후2:05 5000 6000원')).toBe('행사 오후2:05 5000 6000원');
  });
  it('maskPII 몸 그대로(12자리 주문 번호 = 지금 값)', () => {
    expect(maskPII('주문 100212345678')).toBe('주문 100212345678');
  });
});

describe('회신 연결(decideViralLink · D-1 ③)', () => {
  const row = (over: Partial<SendRow> = {}): SendRow => ({ id: 's1', company_id: 'c1', partner_email: 'p@example.invalid', order_no: 'NURI-0A1B2C3D', attempt_token: 't1', ...over });
  const head = (subject: string, from = 'P@example.invalid') => ({ from, inReplyTo: '<nuri.s1@example.invalid>', subject });
  it('직접 부모 = 그 줄 · 같은 번호 = 확인일 뿐', () => {
    expect(decideViralLink(head('Re: 지시서'), row(), [])).toEqual(row());
    expect(decideViralLink(head('Re: [작업지시서] NURI-0a1b2c3d'), row(), [row({ id: 's9', company_id: 'c9' })])).toEqual(row());
  });
  it('직접 부모의 업체 주소 ≠ From = 부모 아님 · 제목 번호가 다름 = 미연결', () => {
    expect(decideViralLink(head('Re: 지시서', 'x@example.invalid'), row(), [])).toBeNull();
    expect(decideViralLink(head('Re: NURI-FFFFFFFF'), row(), [])).toBeNull();
  });
  it('부모 0 + 제목 번호 하나 · 회사 하나 = 가장 최근 줄 / 회사 둘 · 번호 둘 · 번호 0 = 미연결', () => {
    const h = { from: 'p@example.invalid', inReplyTo: null, subject: 'Re: NURI-0A1B2C3D' };
    expect(decideViralLink(h, null, [row({ id: 's2' }), row()])).toEqual(row({ id: 's2' }));
    expect(decideViralLink(h, null, [row(), row({ id: 's3', company_id: 'c2' })])).toBeNull();
    expect(decideViralLink({ ...h, subject: 'NURI-0A1B2C3D NURI-11111111' }, null, [row()])).toBeNull();
    expect(decideViralLink({ ...h, subject: 'Re: 견적' }, null, [row()])).toBeNull();
    expect(orderNosIn('re: nuri-0a1b2c3d NURI-0A1B2C3D')).toEqual(['NURI-0A1B2C3D']);
  });
});

describe('첨부(D-1 ⑤)', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(10)]);
  const pdfB = Buffer.from('%PDF-1.4 body');
  it('바이트 머리로 판정 · 이름이 .pdf 인 실행 파일 = 보관 0', () => {
    expect(sniffAttachment(png)).toBe('image/png');
    expect(sniffAttachment(pdfB)).toBe('application/pdf');
    const r = pickAttachments([{ filename: 'report.pdf', contentType: 'application/pdf', content: Buffer.from('MZ\x90\x00 exe') }, { filename: 'a.png', content: png }]);
    expect(r.meta.map((m) => m.kept)).toEqual([false, true]);
    expect(r.keep.map((k) => k.n)).toEqual([1]);
  });
  it('하나 10MB · 합 20MB · 10개', () => {
    const big = Buffer.concat([pdfB, Buffer.alloc(10 * 1024 * 1024)]);
    expect(pickAttachments([{ content: big }]).meta[0].kept).toBe(false);
    const nine = Buffer.concat([pdfB, Buffer.alloc(9 * 1024 * 1024)]);
    expect(pickAttachments([{ content: nine }, { content: nine }, { content: nine }]).meta.map((m) => m.kept)).toEqual([true, true, false]);
    expect(pickAttachments(Array.from({ length: 12 }, () => ({ content: png }))).keep.length).toBe(10);
  });
});

describe('runViralSend(C-3)', () => {
  const pdf = Buffer.from('%PDF-1.7\nbody');
  const sha = crypto.createHash('sha256').update(pdf).digest('hex');
  const input = (over: any = {}) => ({ partnerId: '11111111-1111-4111-8111-111111111111', orderNo: 'NURI-0A1B2C3D', title: '겨울 세럼', brand: '결온', marketerName: '담당', pdf: { base64: pdf.toString('base64'), sha256: sha }, ...over });
  const user = { companyId: 'c1', userId: 'u1', loginId: 'l', userType: 'company_admin' as const };
  beforeEach(() => {
    process.env.NURI_MAIL_USER = 'nuri@example.invalid';
    process.env.NURI_MAIL_PASS = 'test-only';
    db.impl = async (sql) => (sql.includes('FROM viral_partners WHERE id') ? { rows: [{ id: '11111111-1111-4111-8111-111111111111', name: '시험 업체', email: 'p@example.invalid' }] } : { rows: [] });
  });
  afterEach(() => { delete process.env.NURI_MAIL_USER; delete process.env.NURI_MAIL_PASS; });
  const ok = vi.fn(async () => ({ outcome: 'sent' as const, detail: '' }));

  it('메일 준비 없음 · 꺼진 업체 · sha256 다름 = failed(메일 0 · 보낸 기록 0)', async () => {
    delete process.env.NURI_MAIL_PASS;
    expect(await runViralSend(user, 't1', input(), ok)).toMatchObject({ ok: false, code: 'VIRAL_MAIL_NOT_READY' });
    process.env.NURI_MAIL_PASS = 'test-only';
    db.impl = async () => ({ rows: [] });
    expect(await runViralSend(user, 't1', input(), ok)).toMatchObject({ ok: false, code: 'VIRAL_PARTNER_OFF' });
    db.impl = async (sql) => (sql.includes('FROM viral_partners WHERE id') ? { rows: [{ id: 'p', name: 'n', email: 'p@example.invalid' }] } : { rows: [] });
    expect(await runViralSend(user, 't1', input({ pdf: { base64: pdf.toString('base64'), sha256: '0'.repeat(64) } }), ok)).toMatchObject({ ok: false, code: 'BAD_INPUT' });
    expect(ok).not.toHaveBeenCalled();
    expect(db.calls.some((c) => c.sql.includes('INSERT INTO viral_mail_sends'))).toBe(false);
  });
  it('보낸 기록 sending 이 메일보다 먼저 · sent = done · 첨부 · 우리 Message-ID', async () => {
    const order: string[] = [];
    db.impl = async (sql) => { if (sql.includes('INSERT INTO viral_mail_sends')) order.push('insert'); return sql.includes('FROM viral_partners WHERE id') ? { rows: [{ id: 'p', name: '시험 업체', email: 'p@example.invalid' }] } : { rows: [] }; };
    const send = vi.fn(async () => { order.push('send'); return { outcome: 'sent' as const, detail: '' }; });
    const r = await runViralSend(user, 't1', input(), send);
    expect(order).toEqual(['insert', 'send']);
    expect(r).toMatchObject({ ok: true, result: { outcome: 'sent' } });
    const mail = (send.mock.calls[0] as any)[1];
    expect(mail.to).toBe('p@example.invalid');
    expect(mail.messageId).toMatch(/^<nuri\.[0-9a-f-]{36}@example\.invalid>$/);
    expect(mail.attachments[0]).toMatchObject({ filename: '작업지시서_NURI-0A1B2C3D.pdf', contentType: 'application/pdf' });
    expect(mail.subject).toBe('[한줄로 바이럴 작업지시서] NURI-0A1B2C3D 결온 겨울 세럼');
    expect(/[·—–]/.test(mail.text + mail.subject)).toBe(false);
  });
  it('unknown = done outcome unknown · rejected = failed 422 · 보내기가 던짐 = unknown · 결과 적기가 던짐 = 그래도 sent', async () => {
    expect(await runViralSend(user, 't1', input(), async () => ({ outcome: 'unknown', detail: '' }))).toMatchObject({ ok: true, result: { outcome: 'unknown' } });
    expect(await runViralSend(user, 't1', input(), async () => ({ outcome: 'rejected', detail: '' }))).toMatchObject({ ok: false, code: 'VIRAL_MAIL_REJECTED', status: 422 });
    expect(await runViralSend(user, 't1', input(), async () => { throw new Error('boom'); })).toMatchObject({ ok: true, result: { outcome: 'unknown' } });
    db.impl = async (sql) => {
      if (sql.startsWith('UPDATE viral_mail_sends')) throw new Error('db down');
      return sql.includes('FROM viral_partners WHERE id') ? { rows: [{ id: 'p', name: 'n', email: 'p@example.invalid' }] } : { rows: [] };
    };
    expect(await runViralSend(user, 't1', input(), ok)).toMatchObject({ ok: true, result: { outcome: 'sent' } });
  });
  it('보내기 문 = 메일 준비 + 켜진 업체', async () => {
    db.impl = async () => ({ rows: [] });
    expect(await viralSendDoor()).toMatchObject({ code: 'VIRAL_PARTNER_OFF' });
    db.impl = async () => ({ rows: [{ '?column?': 1 }] });
    expect(await viralSendDoor()).toBeNull();
    delete process.env.NURI_MAIL_USER;
    expect(await viralSendDoor()).toMatchObject({ code: 'VIRAL_MAIL_NOT_READY' });
  });
});

describe('linkViralReply · 붙이기 문(D-1 ⑥ · D-4)', () => {
  const client = (rows: Record<string, any[]>) => {
    const seen: string[] = [];
    return {
      seen,
      query: vi.fn(async (sql: string) => {
        seen.push(sql.trim().split(/\s+/).slice(0, 2).join(' '));
        if (sql.includes('nextval')) return { rows: [{ s: 41 }] };
        const k = Object.keys(rows).find((key) => sql.includes(key));
        return { rows: k ? rows[k] : [] };
      }),
    };
  };
  it('잠금이 순번보다 먼저 · 새 줄 = linked · 같은 uidl 이 이미 = lost', async () => {
    const c = client({ 'INSERT INTO viral_mail_inbox': [{ id: 'r1' }] });
    const ins = { id: 'r1', mailbox: 'm', uidl: 'u', messageId: null, inReplyTo: null, fromEmail: 'p@example.invalid', subject: '', receivedAt: null, text: '', attachments: [], tooLarge: false };
    expect(await linkViralReply(c, { id: 's1', company_id: 'c1' }, { insert: ins })).toEqual({ result: 'linked', linkSeq: 41 });
    expect(c.seen.slice(0, 2)).toEqual(['SELECT pg_advisory_xact_lock(hashtext(\'viral-link:\'', 'SELECT nextval(\'viral_mail_inbox_link_seq\')']);
    expect(await linkViralReply(client({}), { id: 's1', company_id: 'c1' }, { insert: ins })).toEqual({ result: 'lost', linkSeq: null });
  });
  it('미연결 → 붙음 · 같은 보내기에 이미 = same · 다른 보내기 = other', async () => {
    expect(await linkViralReply(client({ 'UPDATE viral_mail_inbox': [{ id: 'r1' }] }), { id: 's1', company_id: 'c1' }, { rowId: 'r1' })).toEqual({ result: 'linked', linkSeq: 41 });
    expect(await linkViralReply(client({ 'SELECT send_id': [{ send_id: 's1', link_seq: 7 }] }), { id: 's1', company_id: 'c1' }, { rowId: 'r1' })).toEqual({ result: 'same', linkSeq: 7 });
    expect(await linkViralReply(client({ 'SELECT send_id': [{ send_id: 's2', link_seq: 7 }] }), { id: 's1', company_id: 'c1' }, { rowId: 'r1' })).toEqual({ result: 'other', linkSeq: null });
  });
  it('붙이기 문 = 업체 주소 · 회사가 다르면 409 · 다른 보내기 = 409', async () => {
    db.impl = async (sql) => {
      if (sql.includes('FROM viral_mail_sends WHERE attempt_token')) return { rows: [{ id: 's1', company_id: 'c1', partner_email: 'p@example.invalid' }] };
      if (sql.includes('SELECT from_email')) return { rows: [{ from_email: 'x@example.invalid' }] };
      return { rows: [] };
    };
    await expect(viralLinkDoor('r1', 'c1', 't1')).rejects.toMatchObject({ status: 409, code: 'VIRAL_LINK_MISMATCH' });
    await expect(viralLinkDoor('r1', 'c2', 't1')).rejects.toMatchObject({ status: 409, code: 'VIRAL_LINK_MISMATCH' });
    db.impl = async (sql) => {
      if (sql.includes('FROM viral_mail_sends WHERE attempt_token')) return { rows: [{ id: 's1', company_id: 'c1', partner_email: 'p@example.invalid' }] };
      if (sql.includes('SELECT from_email')) return { rows: [{ from_email: 'P@example.invalid' }] };
      if (sql.includes('nextval')) return { rows: [{ s: 5 }] };
      if (sql.includes('SELECT send_id')) return { rows: [{ send_id: 's9', link_seq: 3 }] };
      return { rows: [] };
    };
    await expect(viralLinkDoor('r1', 'c1', 't1')).rejects.toMatchObject({ status: 409, code: 'VIRAL_ALREADY_LINKED' });
  });
});

describe('받은편지함 한 통(D-1 ② ④)', () => {
  const raw = (from: string, extra = '') => Buffer.from(`From: ${from}\r\nSubject: Re: NURI-0A1B2C3D\r\nMessage-ID: <a@example.invalid>\r\n${extra}\r\n본문`);
  it('업체 원장 밖 From = ignored · 본문 RETR 0', async () => {
    const pop = { top: vi.fn(async () => raw('stranger@example.invalid')), retr: vi.fn() };
    await processViralMessage(pop as any, 'nuri@example.invalid', 1, 'u1', 100);
    expect(pop.retr).not.toHaveBeenCalled();
    expect(db.calls.some((c) => c.sql.includes("'ignored'"))).toBe(true);
  });
  it('25MB 넘음 = 본문 0 · 연결은 머리로', async () => {
    db.impl = async (sql) => {
      if (sql.includes('FROM viral_partners WHERE lower(email)')) return { rows: [{ one: 1 }] };
      if (sql.includes('WHERE order_no = $1')) return { rows: [{ id: 's1', company_id: 'c1', partner_email: 'p@example.invalid', order_no: 'NURI-0A1B2C3D', attempt_token: 't1' }] };
      if (sql.includes('nextval')) return { rows: [{ s: 9 }] };
      if (sql.includes('INSERT INTO viral_mail_inbox')) return { rows: [{ id: 'x' }] };
      return { rows: [] };
    };
    const pop = { top: vi.fn(async () => raw('p@example.invalid')), retr: vi.fn() };
    await processViralMessage(pop as any, 'nuri@example.invalid', 1, 'u1', 26 * 1024 * 1024);
    expect(pop.retr).not.toHaveBeenCalled();
    const ins = db.calls.find((c) => c.sql.includes('INSERT INTO viral_mail_inbox'))!;
    expect(ins.sql).toContain("'linked'");
    expect(ins.params?.[11]).toBeNull();   // text_body
    expect(ins.params?.[13]).toBe(true);   // too_large
  });
});

describe('sendAccountMail · 대행 회신(C-3 · 꺼내기 전과 같은 칸)', () => {
  beforeEach(() => { process.env.AGENCY_MAIL_USER = 'agency@example.invalid'; process.env.AGENCY_MAIL_PASS = 'test-only'; });
  afterEach(() => { delete process.env.AGENCY_MAIL_USER; delete process.env.AGENCY_MAIL_PASS; });
  it('대행 회신 칸 = from · to · subject · text · Auto-Submitted · In-Reply-To/References · 첨부 · messageId 0', async () => {
    mailer.info = { accepted: ['c@example.invalid'], rejected: [], messageId: '<m@example.invalid>' };
    const r = await sendAgencyReplyMail({ to: 'c@example.invalid', subject: '접수', text: '본문', inReplyTo: '<q@example.invalid>' });
    expect(r).toEqual({ outcome: 'sent', detail: '<m@example.invalid>' });
    expect(mailer.sent[0]).toEqual({
      from: '"한줄로 대행발송" <agency@example.invalid>', to: 'c@example.invalid', subject: '접수', text: '본문',
      headers: { 'Auto-Submitted': 'auto-replied' }, inReplyTo: '<q@example.invalid>', references: '<q@example.invalid>',
    });
  });
  it('계정 메일 = 첨부 · messageId 실림 · 거부 = rejected', async () => {
    mailer.info = { accepted: [], rejected: ['p@example.invalid'] };
    const r = await sendAccountMail({ user: 'n@example.invalid', pass: 'x', host: 'h.invalid', port: 465 }, {
      from: 'n@example.invalid', to: 'p@example.invalid', subject: 's', text: 't', messageId: '<nuri.1@example.invalid>',
      attachments: [{ filename: 'a.pdf', content: Buffer.from('%PDF-') }],
    });
    expect(r.outcome).toBe('rejected');
    expect(mailer.sent[0]).toMatchObject({ messageId: '<nuri.1@example.invalid>', attachments: [{ filename: 'a.pdf' }] });
  });
});
