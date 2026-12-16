/**
 * ★ 1206 §26-5 템플릿 메일 계약(I 시험) — 메일 렌더(등록부 메일 판 전부 · 같은 칸 = 같은 글 · 움직임 · 스크립트 0 · 그림 alt · 주색 = 단추에만) ·
 * 등록부 메일 판(C 하나 · 수량 칸 0 · 포스터 0) · 제목 꼴(B-3) · 제목 끝값(B-4) · 이벤트 DM 고르기(C-2 · 자격) · 관문(D-2 지금 메일 = 같은 답) ·
 * 링크 식(dmRecipientLink) · 재기 길 짝(mail ↔ EMAIL). DB = 가짜(줄 = 시험 안에서 정함).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const rows = vi.hoisted(() => ({ dm: [] as any[] }));
vi.mock('../../../config/database', () => ({
  query: vi.fn(async (sql: string) => (/FROM dm_pages/.test(sql) ? { rows: rows.dm } : { rows: [] })),
}));
// ★ 2026-12-16 C190 갤러리 업종 = 브랜드 범위 CT(brandBasicOf) 한 곳
vi.mock('../../brand-scope', async (orig) => ({ ...(await orig<typeof import('../../brand-scope')>()), brandBasicOf: vi.fn(async () => ({ industry_code: 'beauty' })) }));

import { DM_TEMPLATES, templateOf, templatesFor, templateWizardFor, templateBlocksFor, templateLabelFor } from '../dm-template-registry';
import { TPL_BLOCK_FIELDS, renderTplBlock, renderTplBlockEmail, tplEmailText, EVENT_NOTICE_CTA } from '../dm-template-blocks';
import { templateMaterialsOf, templateQuoteOf, templatePreviewHtml, templateGalleryOf, liveTemplateEvents, emailCopyLine, templateEmailSubject, templateEmailCopyOf } from '../dm-template-build';
import { dmRecipientLink } from '../dm-recipient-link';
import { emailReleaseBlocker, emailContentBlocker } from '../../email/email-send-gate';
import { measurePairOk } from '../../team-copy-measure';

const IMG = '/api/dm/v/images/c0000000-0000-4000-8000-000000000000/sample.jpg';
const PRIMARY = '#13579b';
const CTX = {
  button: (label: string, url: string) => `<a data-btn href="${url}" style="background:${PRIMARY}">${label}</a>`,
  primary: PRIMARY,
  abs: (u: string) => (/^https?:/.test(u) ? u : `https://hanjul.example.invalid${u}`),
};
const MODEL = /claude|opus|sonnet|haiku|gpt|anthropic/i;
const MOTION = /@keyframes|animation\s*:|transition\s*:/i;
const imgWithoutAlt = (h: string) => (h.match(/<img\b[^>]*>/gi) || []).filter((t) => !/\balt="/.test(t));
const sampleFields = (block: string): Record<string, unknown> => {
  const f: Record<string, unknown> = {};
  for (const x of TPL_BLOCK_FIELDS[block]) {
    f[x.id] = x.kind === 'image' ? IMG : x.kind === 'url' ? 'https://shop.example.invalid/p/1' : x.kind === 'price' ? '39000' : x.kind === 'date' ? '2026-12-31T23:00' : `${x.label} 견본`;
  }
  return f;
};
const PRODUCTS = Array.from({ length: 6 }, (_, i) => ({ name: `견본 상품 ${i + 1}`, price: 30000, sale_price: 24000, image: IMG, url: `https://shop.example.invalid/p/${i}`, group: '추천' }));
const extra = (block: string) => ({
  ...(block === 'products' ? { items: PRODUCTS, layout: 'grid' } : {}),
  ...(block === 'gallery' ? { images: [IMG, IMG] } : {}),
  ...(block === 'event_notice' ? { event_dm_id: 'd1', event_dm_code: 'abc123', image: '/templates/event-wheel.png' } : {}),
});
const EMAIL_BLOCKS = [...new Set(templatesFor('email').flatMap((t) => templateBlocksFor(t, 'email').filter((b) => b.type === 'tpl').map((b) => (b as any).block as string)))];

beforeEach(() => { rows.dm = []; });

describe('등록부 메일 판', () => {
  it('A · B 그대로 · C = 한 장(이벤트 알림) · 키 = 등록부 키', () => {
    const mail = templatesFor('email');
    expect(mail.filter((t) => t.branch === 'A')).toHaveLength(DM_TEMPLATES.filter((t) => t.branch === 'A').length);
    expect(mail.filter((t) => t.branch === 'B')).toHaveLength(DM_TEMPLATES.filter((t) => t.branch === 'B').length);
    const c = mail.filter((t) => t.branch === 'C');
    expect(c).toHaveLength(1);
    expect(templateLabelFor(c[0], 'email').name).toBe('이벤트 알림');
    for (const t of mail) expect(templateOf(t.key)).toBe(t);
    expect(templatesFor('dm')).toEqual(DM_TEMPLATES);
  });
  it('블록 줄 = 포스터 · 수량 블록 0 · C = 머리 · 알림 · 꼬리 / 칸 표 = 수량 칸 0 · C = 이벤트 DM 하나', () => {
    for (const t of templatesFor('email')) {
      const blocks = templateBlocksFor(t, 'email');
      expect(blocks.some((b) => b.type === 'limited_quantity' || (b as any).block === 'hero_poster'), t.key).toBe(false);
      expect(templateWizardFor(t, 'email').some((w) => w.id === 'total_quantity'), t.key).toBe(false);
      if (t.branch === 'C') {
        expect(blocks.map((b) => (b as any).block)).toEqual(['head', 'event_notice', 'frame']);
        expect(templateWizardFor(t, 'email').map((w) => w.kind)).toEqual(['event_dm']);
      }
      expect(templateQuoteOf(t, 'email').poster, t.key).toBe(0);
    }
    for (const t of DM_TEMPLATES) expect(templateBlocksFor(t, 'dm')).toBe(t.blocks);
  });
  it('갤러리 메일 판 = 포스터 0 · 칸 표 · 블록 = 메일 판 · 진행 중 이벤트', async () => {
    rows.dm = [{ id: 7, title: '룰렛 이벤트', short_code: 'abc123', sections: [{ type: 'tpl', props: { block: 'event_head', fields: { period: '12월 1일 ~ 31일' } } }, { type: 'roulette', props: { win_mode: 'random', entry: 'anyone' } }], pages: null }];
    const g = await templateGalleryOf({ companyId: 'c0000000-0000-4000-8000-000000000000', userId: null }, 'email');
    expect(g.templates.every((t) => t.poster === false)).toBe(true);
    const c = g.templates.find((t) => t.branch === 'C')!;
    expect(c.name).toBe('이벤트 알림');
    expect(c.wizard.map((w) => w.id)).toEqual(['event_dm_id']);
    expect(g.live_events).toEqual([{ id: '7', code: 'abc123', title: '룰렛 이벤트', kinds: ['roulette'], period: '12월 1일 ~ 31일', draw_at: '', still: '/templates/event-wheel.png', token_only: false }]);
  });
});

describe('메일 렌더 계약(같은 칸 = 같은 글)', () => {
  for (const block of EMAIL_BLOCKS) {
    it(`${block} = 글 칸 다 그려짐 · 움직임 · 스크립트 0 · 그림 alt · 모델명 0 · 주색 = 단추에만`, () => {
      const fields = { ...sampleFields(block), ...extra(block) };
      const html = renderTplBlockEmail({ block, fields }, CTX);
      expect(html.length, block).toBeGreaterThan(0);
      for (const x of TPL_BLOCK_FIELDS[block]) {
        if ((x.kind === 'text' || x.kind === 'long') && block !== 'head' && x.id !== 'cta_label') expect(html, `${block}.${x.id}`).toContain(String(fields[x.id]));
      }
      if (block !== 'event_notice' && block !== 'head') {
        const dm = renderTplBlock({ block, fields });
        for (const x of TPL_BLOCK_FIELDS[block]) if ((x.kind === 'text' || x.kind === 'long') && x.id !== 'cta_label') expect(dm, `DM ${block}.${x.id}`).toContain(String(fields[x.id]));
      }
      expect(html).not.toMatch(MOTION);
      expect(html).not.toMatch(/<script/i);
      expect(imgWithoutAlt(html), block).toEqual([]);
      expect(html).not.toMatch(MODEL);
      // 주색 = 단추에만(행동 단추 + 상품 칸마다 구매 단추 = 글 한 줄짜리 단추 상자)
      const noButtons = html.replace(/<a data-btn[^>]*>[\s\S]*?<\/a>/g, '').replace(new RegExp(`<div style="[^"]*background:${PRIMARY}[^"]*">[^<]{1,20}</div>`, 'g'), '');
      expect(noButtons).not.toContain(PRIMARY);
    });
  }
  it('상품 모음 = 구매 단추는 줄마다 따로 한 행(같은 줄 두 칸 단추 높이 같음 · 이름 줄 수와 무관 · 1214) · 상품마다 단추 하나 · 구매 주소', () => {
    const items = PRODUCTS.map((p, i) => ({ ...p, name: i % 2 ? '견본 상품 이름이 두 줄로 넘어가도록 길게 쓴 견본 이름' : '짧은 이름' }));
    for (const layout of ['grid', 'big_first', 'rank', 'rows', 'timesale', 'lookbook']) {
      const html = renderTplBlockEmail({ block: 'products', fields: { layout, items, title: '견본 기획전', mood_image: IMG } }, CTX);
      const rows = [...html.matchAll(/<tr><td width="50%"[\s\S]*?<\/td><\/tr>/g)].map((m) => m[0]);
      const buyRows = rows.filter((r) => r.includes('구매하기'));
      expect(buyRows.length, layout).toBeGreaterThan(0);
      // 단추 행 = 그림 · 보이는 상품명 0(상품명은 링크 이름 aria-label 에만)
      for (const r of buyRows) expect(r, layout).not.toMatch(/<img|>[^<]*(?:견본 상품 이름|짧은 이름)[^<]*</);
      // 단추 = 구매하기 글 하나 · 링크 이름(aria-label) = 상품명 + 구매하기
      expect((html.match(/>구매하기</g) || []).length, layout).toBe(items.length);
      for (const p of items) expect(html, layout).toContain(p.url);
      for (const p of items) expect(html, layout).toContain(`<a href="${p.url}" target="_blank" aria-label="${p.name} 구매하기"`);
    }
  });
  it('이벤트 알림 = 확률 · 수량 칸 0 · 단추 = 지금 참여하기 · 링크 없으면 시험 링크 · 받는 분 링크 = 그 식', () => {
    expect(TPL_BLOCK_FIELDS.event_notice.map((f) => f.id).some((id) => /prob|count|quantity/.test(id))).toBe(false);
    const fields = { ...sampleFields('event_notice'), ...extra('event_notice'), cta_label: '' };
    const test = renderTplBlockEmail({ block: 'event_notice', fields }, CTX);
    expect(test).toContain(EVENT_NOTICE_CTA);
    expect(test).toContain(dmRecipientLink('abc123', 'test'));
    const mine = renderTplBlockEmail({ block: 'event_notice', fields }, { ...CTX, link: (_id, code) => dmRecipientLink(code, { token: 'tok-1' }) });
    expect(mine).toContain(dmRecipientLink('abc123', { token: 'tok-1' }));
    expect(mine).not.toContain('p=test');
    // 평문도 같은 주소
    expect(tplEmailText({ block: 'event_notice', fields }).join('\n')).toContain(dmRecipientLink('abc123', 'test'));
    expect(tplEmailText({ block: 'event_notice', fields }, (_id, code) => dmRecipientLink(code, { token: 'tok-1' })).join('\n')).toContain('?r=tok-1');
  });
  it('미리보기(등록부 메일 판 전부) = 폭 600 · 움직임 · 스크립트 0 · 그림 alt · 080 · 수신거부 줄 0(법정 꼬리 = 발송 껍데기 한 곳)', () => {
    for (const t of templatesFor('email')) {
      for (const age of ['base', 'senior'] as const) {
        const html = templatePreviewHtml(t, age, 'email');
        expect(html, t.key).toMatch(/600/);
        expect(html, t.key).not.toMatch(MOTION);
        expect(html, t.key).not.toMatch(/<script/i);
        expect(imgWithoutAlt(html), t.key).toEqual([]);
        expect(html, t.key).not.toMatch(/080-|수신거부/);
        expect(html, t.key).not.toMatch(MODEL);
      }
    }
  });
});

describe('제목 · 미리 보기 글(B-3 · B-4)', () => {
  it('「(광고)」 버림 · {{이름}} 밖 중괄호 = 버림 · 상한', () => {
    expect(emailCopyLine('(광고) 겨울 세럼이 나왔어요', 80)).toBe('겨울 세럼이 나왔어요');
    expect(emailCopyLine('［광고］ 겨울 세럼', 80)).toBe('겨울 세럼');
    expect(emailCopyLine('{{이름}}님, 겨울 세럼이 나왔어요', 80)).toBe('{{이름}}님, 겨울 세럼이 나왔어요');
    expect(emailCopyLine('{{고객명}}님 세럼', 80)).toBe('');
    expect(emailCopyLine('{이름} 세럼', 80)).toBe('');
    expect(emailCopyLine('가'.repeat(120), 80)).toHaveLength(80);
  });
  it('제목 끝값 = 첫 후보 → 머리 글 칸 → 캠페인 이름 · 빈 제목 0', () => {
    const head = [{ type: 'tpl', props: { block: 'hero_photo', fields: { title: '보습 세럼 출시' } } }] as any;
    expect(templateEmailSubject(['후보 하나', '후보 둘'], head, '신제품 소개 2026-12-06')).toBe('후보 하나');
    expect(templateEmailSubject([], head, '신제품 소개 2026-12-06')).toBe('보습 세럼 출시');
    expect(templateEmailSubject([], [{ type: 'tpl', props: { block: 'event_notice', fields: { title: '' } } }] as any, '이벤트 알림 2026-12-06')).toBe('이벤트 알림 2026-12-06');
    expect(templateEmailSubject(['가'.repeat(200)], head, 'x')).toHaveLength(80);
  });
  it('Team 판 덮어쓰기 = 고른 제목이 맨 앞 · 꼴 밖이면 문구 AI 후보 · 미리 보기 글 칸 없음 = AI 값 · 빈 글 = 비움', () => {
    const head = [{ type: 'tpl', props: { block: 'hero_photo', fields: { title: '보습 세럼 출시' } } }] as any;
    const ai = { subjects: ['AI 후보'], preheader: 'AI 미리 보기' };
    expect(templateEmailCopyOf({}, ai, head, 'n')).toEqual({ subject: 'AI 후보', preheader: 'AI 미리 보기' });
    expect(templateEmailCopyOf({ subject: '(광고) 고른 제목', preheader: '고른 글' }, ai, head, 'n')).toEqual({ subject: '고른 제목', preheader: '고른 글' });
    expect(templateEmailCopyOf({ subject: '{{고객명}}님', preheader: null }, ai, head, 'n')).toEqual({ subject: 'AI 후보', preheader: 'AI 미리 보기' });
    expect(templateEmailCopyOf({ preheader: '' }, ai, head, 'n').preheader).toBe('');
    expect(templateEmailCopyOf({ subject: '  ' }, { subjects: [], preheader: '' }, head, 'n').subject).toBe('보습 세럼 출시');
  });
});

describe('C 이벤트 DM 고르기(C-2 · C-6)', () => {
  const C = templatesFor('email').find((t) => t.branch === 'C')!;
  const dmRow = (props: Record<string, unknown>, type = 'roulette') => ({ id: 'd1', title: '룰렛 이벤트', short_code: 'abc123', sections: [{ type, props }], pages: null });
  it('발행 이벤트 DM 하나 = 재료 · 고르지 않음 · 없는 DM = 400', async () => {
    rows.dm = [dmRow({ win_mode: 'random', entry: 'token_only' })];
    const m = await templateMaterialsOf('c1', C, { event_dm_id: 'd1' }, { channel: 'email' });
    expect(m.eventDm).toMatchObject({ id: 'd1', code: 'abc123', token_only: true, still: '/templates/event-wheel.png' });
    await expect(templateMaterialsOf('c1', C, {}, { channel: 'email' })).rejects.toMatchObject({ status: 400, code: 'TEMPLATE_EVENT_DM' });
    rows.dm = [];
    await expect(templateMaterialsOf('c1', C, { event_dm_id: 'd9' }, { channel: 'email' })).rejects.toMatchObject({ status: 400, code: 'TEMPLATE_EVENT_DM' });
  });
  it('자격 = 지정 방식 · token_only = 받은 링크만 · 누구나 + 확률 = false · 이벤트 섹션 없는 DM = 목록 밖', async () => {
    rows.dm = [dmRow({ win_mode: 'preset_only' })];
    expect((await liveTemplateEvents('c1'))[0].token_only).toBe(true);
    rows.dm = [dmRow({ win_mode: 'random', entry: 'anyone' })];
    expect((await liveTemplateEvents('c1'))[0].token_only).toBe(false);
    rows.dm = [dmRow({}, 'lucky_draw')];
    expect((await liveTemplateEvents('c1'))[0]).toMatchObject({ token_only: false, still: '/templates/event-draw.png' });
    rows.dm = [dmRow({}, 'text')];
    expect(await liveTemplateEvents('c1')).toEqual([]);
  });
});

describe('관문 · 링크 · 재기 길', () => {
  it('템플릿 메일이 아니면 emailReleaseBlocker = emailContentBlocker 와 같은 답', async () => {
    const cases = [
      { subject: '안녕하세요', htmlBody: '<p>본문</p>', textBody: '본문', sections: [] },
      { subject: '[혜택 직접 입력]', htmlBody: '<p>본문</p>', textBody: null, sections: null },
      { subject: '제목', htmlBody: '<a href="javascript:alert(1)">x</a>', textBody: null, sections: [{ type: 'text', props: {} }] },
    ];
    for (const c of cases) expect(await emailReleaseBlocker('c1', c)).toEqual(emailContentBlocker(c));
  });
  it('dmRecipientLink = 옛 식(시험 · 공개 · 토큰 · 짧은 주소)', () => {
    const keep = { b: process.env.HANJUL_BASE_URL, s: process.env.DM_SHORT_LINK_BASE };
    try {
      delete process.env.HANJUL_BASE_URL; delete process.env.DM_SHORT_LINK_BASE;
      expect(dmRecipientLink('abc', 'test')).toBe('https://hanjul.ai/api/dm/v/dm-abc?p=test');
      expect(dmRecipientLink('abc', 'public')).toBe('https://hanjul.ai/api/dm/v/dm-abc');
      expect(dmRecipientLink('abc', { token: 't1', shortCode: 'x9' })).toBe('https://hanjul.ai/api/dm/v/dm-abc?r=t1');
      process.env.DM_SHORT_LINK_BASE = 'https://s.example.invalid/';
      expect(dmRecipientLink('abc', { token: 't1', shortCode: 'x9' })).toBe('https://s.example.invalid/x9');
      expect(dmRecipientLink('abc', { token: 't1' })).toBe('https://hanjul.ai/api/dm/v/dm-abc?r=t1');
    } finally {
      if (keep.b === undefined) delete process.env.HANJUL_BASE_URL; else process.env.HANJUL_BASE_URL = keep.b;
      if (keep.s === undefined) delete process.env.DM_SHORT_LINK_BASE; else process.env.DM_SHORT_LINK_BASE = keep.s;
    }
  });
  it('재기 길 짝 = mail ↔ EMAIL 만', () => {
    expect(measurePairOk('mail', 'EMAIL')).toBe(true);
    expect(measurePairOk('mail', 'SMS')).toBe(false);
    expect(measurePairOk('sms', 'EMAIL')).toBe(false);
    expect(measurePairOk('sms', 'SMS')).toBe(true);
  });
});
