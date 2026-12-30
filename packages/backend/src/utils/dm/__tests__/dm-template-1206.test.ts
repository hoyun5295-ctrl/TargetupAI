/**
 * ★ 1206 §26-4 템플릿 계약 — 등록부 전부를 견본 재료로 렌더(칸 표 빠짐 0 · 꼬리 회사 정보 · 수신거부 · 투명 시작 0 · 모델명 0 ·
 * 회사 주색 = 행동 단추에만) · 재료 판정(상품 수 · 상품 꼭 칸 · 확률 합 · 지정 방식 자격) · 견적 · 템플릿 표시 판정.
 */
import { describe, it, expect } from 'vitest';
import { DM_TEMPLATES, TEMPLATE_AGES, isTemplateDm, templateOf, templateIndustryOf } from '../dm-template-registry';
import { renderTplBlock, TPL_BLOCK_FIELDS, joinPresent } from '../dm-template-blocks';
import { templateMaterialsOf, templateQuoteOf, templateReleaseBlock, templatePreviewHtml } from '../dm-template-build';
import { renderSection } from '../dm-section-renderer';

const IMG = '/api/dm/v/images/c0000000-0000-4000-8000-000000000000/sample.jpg';
const sampleFields = (block: string): Record<string, unknown> => {
  const f: Record<string, unknown> = {};
  for (const x of TPL_BLOCK_FIELDS[block]) {
    f[x.id] = x.kind === 'image' ? IMG : x.kind === 'url' ? 'https://shop.example.invalid/p/1' : x.kind === 'price' ? '39000' : x.kind === 'date' ? '12월 31일 23시' : `${x.label} 견본`;
  }
  return f;
};
const PRODUCTS = Array.from({ length: 6 }, (_, i) => ({ name: `견본 상품 ${i + 1}`, price: 30000, sale_price: 24000, image: IMG, url: `https://shop.example.invalid/p/${i}`, group: i < 3 ? '아우터' : '니트' }));
const FRAME = {
  logo_url: IMG, brand_name: '견본브랜드', company_name: '주식회사 견본', ceo_name: '홍길동', business_number: '000-00-00000',
  address: '서울시 견본구 견본로 1', cs_phone: '1588-0000', cs_hours: '평일 10시 ~ 17시', mail_order_no: '', email: 'cs@example.invalid',
  website: 'https://example.invalid', instagram: '', youtube: '', kakao: '', opt080: '080-000-0000',
};
const MODEL = /claude|opus|sonnet|haiku|gpt|anthropic/i;
const stripCta = (h: string) => h.replace(/<a [^>]*class="dm-cta[^"]*"[^>]*>[\s\S]*?<\/a>/g, '').replace(/<div class="dm-cta"[^>]*>/g, '');

describe('등록부', () => {
  it('A 16 · B 6 · C 5 · 키 중복 0 · 블록 = 칸 표에 있는 것만 · 연령 태그 셋 안', () => {
    expect(DM_TEMPLATES.filter((t) => t.branch === 'A')).toHaveLength(16);
    expect(DM_TEMPLATES.filter((t) => t.branch === 'B')).toHaveLength(6);
    expect(DM_TEMPLATES.filter((t) => t.branch === 'C')).toHaveLength(5);
    expect(new Set(DM_TEMPLATES.map((t) => t.key)).size).toBe(DM_TEMPLATES.length);
    for (const t of DM_TEMPLATES) {
      expect(t.key.startsWith('tpl:')).toBe(true);
      for (const b of t.blocks) if (b.type === 'tpl') expect(TPL_BLOCK_FIELDS[b.block], `${t.key} ${b.block}`).toBeDefined();
      for (const a of t.ages) expect(TEMPLATE_AGES).toContain(a);
      expect(t.blocks[0]).toMatchObject({ type: 'tpl', block: 'head' });
      expect(t.blocks[t.blocks.length - 1]).toMatchObject({ type: 'tpl', block: t.branch === 'C' && t.blocks.some((b) => b.type === 'lucky_draw' || b.type === 'roulette') ? 'frame' : 'frame' });
      if (t.branch === 'A') expect(t.industry).not.toBeNull();
    }
  });
  it('템플릿 표시 판정 = 등록부 키만(한 줄 구성 · 지금 DM = false)', () => {
    expect(isTemplateDm('tpl:b-grid')).toBe(true);
    expect(isTemplateDm('tpl:없는키')).toBe(true);   // ★ C220 앞 판으로 되돌려도 발행 잠금 유지
    expect(isTemplateDm('line:c-sale')).toBe(false);
    expect(isTemplateDm(null)).toBe(false);
    expect(templateIndustryOf('beauty')).toBe('beauty');
    expect(templateIndustryOf('pet')).toBe('commerce');
  });
});

describe('블록 렌더 계약(등록부 전부 · 견본 재료)', () => {
  const blocksInUse = new Set(DM_TEMPLATES.flatMap((t) => t.blocks.filter((b) => b.type === 'tpl').map((b) => (b as any).block as string)));
  for (const block of blocksInUse) {
    it(`${block} = 글 칸이 다 그려짐 · 투명 시작 0 · 모델명 0 · 회사 주색 = 행동 단추에만`, () => {
      const fields = { ...sampleFields(block), ...(block === 'frame' || block === 'head' ? FRAME : {}), ...(block === 'products' ? { items: PRODUCTS, layout: 'grid' } : {}), ...(block === 'event_head' ? { prizes: [{ name: '견본 경품', count: 3 }] } : {}), ...(block === 'gallery' ? { images: [IMG, IMG] } : {}) };
      const html = renderTplBlock({ block, fields });
      for (const x of TPL_BLOCK_FIELDS[block]) {
        if ((x.kind === 'text' || x.kind === 'long') && block !== 'head') expect(html, `${block}.${x.id}`).toContain(String(fields[x.id]));
      }
      expect(html).not.toMatch(/opacity:\s*0[;"]/);
      expect(html).not.toMatch(MODEL);
      expect(stripCta(html)).not.toContain('var(--dm-primary');
    });
  }
  it('상품 모음 여섯 꼴 = 상품마다 구매 주소 · 할인율 · 순위 첫째 강조에 회사 주색 0', () => {
    for (const layout of ['grid', 'big_first', 'rank', 'rows', 'timesale', 'lookbook']) {
      const html = renderTplBlock({ block: 'products', fields: { layout, items: PRODUCTS, title: '견본 기획전', ends_at: '12월 31일', mood_image: IMG } });
      for (const p of PRODUCTS) expect(html).toContain(p.url);
      expect(html).toContain('20%');
      expect(stripCta(html)).not.toContain('var(--dm-primary');
      // 뷰어 .dm-cta = inline-block · 여백 28px(dm-tokens) → 블록 단추는 제 칸 폭을 직접 정한다(옛: 구매하기가 글 폭으로 찌그러짐)
      for (const m of html.matchAll(/<(?:a|div) [^>]*class="dm-cta[^"]*"[^>]*style="([^"]*)"/g)) expect(m[1]).toMatch(/display:block/);
      // 가격 덩어리(○○원 · ○%) = 줄바꿈 안 함(폭 320 에서 「39,」 「000원」 으로 꺾이던 것)
      for (const m of html.matchAll(/<span style="([^"]*)">[0-9,]+(?:원|%)<\/span>/g)) expect(m[1]).toContain('white-space:nowrap');
      // 같은 줄 칸끼리 구매 단추 높이 같음(1214 · 이름 1줄 · 2줄이 섞여도) = 상품 칸 세로 flex + 단추 margin-top:auto
      const cards = [...html.matchAll(/<a [^>]*data-dm-product-link style="([^"]*)"/g)];
      expect(cards, layout).toHaveLength(PRODUCTS.length);
      for (const m of cards) expect(m[1], layout).toContain('display:flex;flex-direction:column');
      const ctas = [...html.matchAll(/<div class="dm-cta" style="([^"]*)"/g)];
      expect(ctas, layout).toHaveLength(PRODUCTS.length);
      for (const m of ctas) expect(m[1], layout).toContain('margin-top:auto');
    }
  });
  it('꼬리 = 회사 정보 + 수신거부 · 빠진 칸 = 그 줄 없음 · 빈 이름표 · 남는 구분점 0', () => {
    const full = renderTplBlock({ block: 'frame', fields: FRAME });
    for (const v of ['주식회사 견본', '홍길동', '000-00-00000', '서울시 견본구 견본로 1', '1588-0000', '080-000-0000', '/api/unsubscribes/form']) expect(full).toContain(v);
    const only = renderTplBlock({ block: 'frame', fields: { company_name: '주식회사 견본' } });
    expect(only).toContain('상호 주식회사 견본');
    expect(only).not.toMatch(/대표 (<|·|$)|사업자등록번호 (<|·)|고객센터 (<|·)| · {2}| · <|> · /);
    expect(only).toContain('/api/unsubscribes/form');
    expect(joinPresent(['', 'a', '', 'b', ''])).toBe('a · b');
  });
  it('50대 이상 단계 = 본문 17px 이상 · 움직임 0 / 기본 = 움직임 끔 설정에서 멈춤', () => {
    const senior = renderTplBlock({ block: 'hero_photo', age: 'senior', fields: sampleFields('hero_photo') });
    expect(senior).toContain('font-size:17px');
    expect(senior).not.toContain('@keyframes');
    const base = renderTplBlock({ block: 'hero_photo', fields: sampleFields('hero_photo') });
    expect(base).toContain('prefers-reduced-motion:reduce');
  });
  it('섹션 렌더(발행 길)도 같은 블록 HTML', () => {
    const html = renderSection({ id: 's1', type: 'tpl', order: 0, visible: true, props: { block: 'cta', fields: { cta_label: '견본 단추', cta_url: 'https://example.invalid' } } } as any, { artDirection: undefined } as any);
    expect(html).toContain('data-tpl-block="cta"');
    expect(html).toContain('견본 단추');
  });
});

describe('재료 판정(templateMaterialsOf · 견적 · 만들기 · 다리가 같은 함수)', () => {
  const B = templateOf('tpl:b-grid')!;
  const WHEEL = templateOf('tpl:c-wheel')!;
  const DRAW = templateOf('tpl:c-draw')!;
  it('상품 6 미만 · 10 초과 = 400', async () => {
    await expect(templateMaterialsOf('c', B, { products: PRODUCTS.slice(0, 5) })).rejects.toMatchObject({ status: 400, code: 'TEMPLATE_PRODUCT_COUNT' });
    await expect(templateMaterialsOf('c', B, { products: [...PRODUCTS, ...PRODUCTS] })).rejects.toMatchObject({ status: 400, code: 'TEMPLATE_PRODUCT_COUNT' });
  });
  it('상품 꼭 칸 빠짐 = 그 상품 이름과 칸을 담은 400(네이버 링크 null 꼴)', async () => {
    const list = PRODUCTS.map((p, i) => (i === 2 ? { ...p, url: null } : p));
    // 사진 = 이 회사(IMG 주인) 것만 통과(templateImageOk) — 회사 id 를 사진 주인으로
    await expect(templateMaterialsOf('c0000000-0000-4000-8000-000000000000', B, { products: list })).rejects.toMatchObject({ status: 400, code: 'TEMPLATE_PRODUCT_FIELDS', message: expect.stringContaining('견본 상품 3: 구매 주소') });
  });
  it('칸 표 밖 값 버림 · 사람 칸만 남음', async () => {
    const m = await templateMaterialsOf('c0000000-0000-4000-8000-000000000000', B, { products: PRODUCTS, benefit: '전 상품 무료배송', hack: 'x', title_hint: '겨울 기획전' });
    expect(m.human).toEqual({ benefit: '전 상품 무료배송', title_hint: '겨울 기획전' });
    expect(m.products).toHaveLength(6);
  });
  it('즉석 확률 합 > 100 = 400 · 나머지 = 꽝', async () => {
    await expect(templateMaterialsOf('c', WHEEL, { win_mode: 'random', prizes: [{ name: '커피', count: 10, probability: 60 }, { name: '쿠폰', count: 10, probability: 50 }] }))
      .rejects.toMatchObject({ status: 400, code: 'TEMPLATE_PRIZES' });
    const ok = await templateMaterialsOf('c', WHEEL, { win_mode: 'random', entry: 'anyone', prizes: [{ name: '커피', count: 10, probability: 10 }] });
    expect(ok).toMatchObject({ winMode: 'random', entry: 'anyone', prizes: [{ name: '커피', count: 10, probability: 10 }] });
  });
  it('지정 방식(preset_only · mixed) = 받은 사람만 고정 · preset_only = 확률 칸 0', async () => {
    const p = await templateMaterialsOf('c', WHEEL, { win_mode: 'preset_only', entry: 'anyone', prizes: [{ name: '커피', count: 1 }] });
    expect(p).toMatchObject({ winMode: 'preset_only', entry: 'token_only', prizes: [{ probability: 0 }] });
    const mx = await templateMaterialsOf('c', WHEEL, { win_mode: 'mixed', entry: 'anyone', prizes: [{ name: '커피', count: 1, probability: 5 }] });
    expect(mx.entry).toBe('token_only');
  });
  it('당첨 방식 칸 빈 즉석 = 400 · 응모 추첨 = 추첨 시각 꼭 칸', async () => {
    await expect(templateMaterialsOf('c', WHEEL, { prizes: [{ name: '커피', count: 1, probability: 5 }] })).rejects.toMatchObject({ status: 400, message: expect.stringContaining('당첨 방식') });
    await expect(templateMaterialsOf('c', DRAW, { prizes: [{ name: '커피', count: 1 }] })).rejects.toMatchObject({ status: 400, message: expect.stringContaining('추첨 시각') });
  });
  it('견적 = 단가표 항목 그대로(A 포스터 템플릿 = 문구 + 포스터 · B = 문구만)', () => {
    expect(templateQuoteOf(templateOf('tpl:a-beauty-ingredient')!)).toEqual({ copy: 3, poster: 2, total: 5 });
    expect(templateQuoteOf(B)).toEqual({ copy: 3, poster: 0, total: 3 });
  });
  it('템플릿 DM 이 아니면 발행 판정 0(DB 0)', async () => {
    expect(await templateReleaseBlock('c', 'dm', { id: 'd', template_id: null })).toBeNull();
    expect(await templateReleaseBlock('c', 'dm', { id: 'd', template_id: 'line:c-sale' })).toBeNull();
    // ★ 1206 §26-5 D-1 — 템플릿 메일이 아니면(tpl 섹션 0) 판정 0
    expect(await templateReleaseBlock('c', 'email', { sections: [{ type: 'hero', props: {} }] })).toBeNull();
  });
});

describe('갤러리 미리보기 = 만들기와 같은 섹션 조립 + 공개 뷰어', () => {
  it.each(DM_TEMPLATES.map((t) => [t.key, t] as const))('%s · 블록 줄 차례대로 · 모델명 0 · 스크립트 없이 읽힘', (_k, t) => {
    for (const age of ['base', 'senior'] as const) {
      const html = templatePreviewHtml(t, age);
      expect(html).toMatch(/^<!DOCTYPE html>/i);
      expect(html).not.toMatch(MODEL);
      const order = [...html.matchAll(/data-tpl-block="([a-z_]+)"/g)].map((m) => m[1]);
      const want = t.blocks.filter((b) => b.type === 'tpl').map((b) => (b.type === 'tpl' && b.block === 'hero_poster' ? 'hero_photo' : (b as any).block));
      expect(order).toEqual(want);
      for (const b of t.blocks) if (b.type !== 'tpl') expect(html).toContain(`data-section-type="${b.type}"`);
    }
  });
});
