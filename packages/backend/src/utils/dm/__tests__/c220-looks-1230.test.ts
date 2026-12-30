/**
 * ★ 1230 C220 첫 장면 17가지 계약(등록부에서 뽑아 전부) — 설계서 docs/2026-12-29-c220-template-looks-design.md §11
 * 그리기 · 값 범위 · 재료 판정 · 견적 · 갈래 D · 주소 없는 메뉴 · 편집 화면 · Team 이 부르는 옛 목록.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../config/database', () => ({ query: vi.fn(async () => ({ rows: [] })), pool: {} }));
vi.mock('../../brand-scope', async (orig) => ({ ...(await orig<typeof import('../../brand-scope')>()), brandBasicOf: vi.fn(async () => ({ industry_code: 'food' })) }));
import { LOOK_TEMPLATES, DM_TEMPLATES, productRangeOf, templateOf, templatePackOf, templatesFor, TEMPLATE_PACK_LABEL } from '../dm-template-registry';
import { TPL_LOOKS, type TplLook } from '../dm-template-looks';
import { TPL_BLOCK_FIELDS, TPL_LOOK_FIELDS, renderTplBlock, tplRenderOf } from '../dm-template-blocks';
import { wholeSentences, quoteStageOf, templateGalleryOf, templateMaterialsOf, templatePreviewHtml, templatePreviewSections, templateQuoteOf } from '../dm-template-build';
import { imageCountOf } from '../dm-template-make';
import { validateCountdown } from '../dm-validate';
import { renderSection } from '../dm-section-renderer';
import { lookImagePatch, patchSectionProps, syncTplItems } from '../../../../../frontend/src/utils/dm-section-defaults';

const CO = 'c0000000-0000-4000-8000-000000000000';
const IMG = `/api/dm/v/images/${CO}/sample.jpg`;
const MODEL = /claude|opus|sonnet|haiku|gpt|gemini|anthropic/i;
const HERO = LOOK_TEMPLATES.filter((t) => t.look !== 'gift' && t.look !== 'capsule');
const P = (n: number, url = true) => Array.from({ length: n }, (_, i) => ({ name: `견본 상품 ${i + 1}`, price: 30000, image: IMG, ...(url ? { url: `https://shop.example.invalid/p/${i}` } : {}) }));
const materials = (key: string, input: Record<string, unknown>, stage?: string) => templateMaterialsOf(CO, templateOf(key)!, input, { ...quoteStageOf(stage) });
const codeOf = async (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => String(e?.code || e?.message));

/** 장면 하나를 칸마다 다른 견본 글로 채운 값 */
const full = (look: TplLook): Record<string, unknown> => ({
  look, items: P(3).map((x) => ({ ...x, x: 30, y: 40, color: '#224466', line: '한 줄' })), brand_name: '한줄마켓',
  ...Object.fromEntries(TPL_LOOK_FIELDS[look].map((f) => [f.id, f.id === 'end_at' ? '2099-12-31T18:30' : f.id === 'big' ? '새벽' : f.kind === 'image' ? IMG : f.kind === 'url' ? 'https://shop.example.invalid/p' : f.kind === 'price' ? (f.id === 'price' ? '39000' : '29000') : `${f.id} 견본`])),
});

describe('등록부', () => {
  it('17개 · 키 겹침 0 · 장면마다 하나 · 묶음 이름이 있음 · 이럴 때와 필요한 것을 적음', () => {
    expect(LOOK_TEMPLATES.map((t) => t.look).sort()).toEqual([...TPL_LOOKS].sort());
    expect(new Set([...DM_TEMPLATES, ...LOOK_TEMPLATES].map((t) => t.key)).size).toBe(DM_TEMPLATES.length + LOOK_TEMPLATES.length);
    for (const t of LOOK_TEMPLATES) {
      expect(TEMPLATE_PACK_LABEL[templatePackOf(t)], t.key).toBeTruthy();
      expect(t.when, t.key).toBeTruthy();
      expect(t.need, t.key).toBeTruthy();
    }
  });
  it('새 창 = 상세 16 · 선물상자 · 캡슐이 빠지고 상품 모음 6 · 룰렛 · 복권 · 추첨은 남음 / 옛 목록(Team) = 그대로', () => {
    const now = templatesFor('dm', 2).map((t) => t.key);
    expect(now).toHaveLength(26);
    expect(now.filter((k) => k.startsWith('tpl:a-'))).toEqual([]);
    expect(now.filter((k) => k.startsWith('tpl:b-'))).toHaveLength(6);
    expect(templatesFor('dm').map((t) => t.key)).toEqual(DM_TEMPLATES.map((t) => t.key));
  });
});

describe('그리기', () => {
  for (const t of HERO) {
    const look = t.look as TplLook;
    it(`${look} = 글 칸이 다 그려짐 · 투명 시작 0 · 화면 높이 단위 0 · 모델명 0`, () => {
      const html = renderTplBlock({ block: 'hero_photo', fields: full(look) });
      for (const f of TPL_LOOK_FIELDS[look]) {
        if (f.kind === 'text' || f.kind === 'long') expect(html.replace(/<[^>]+>/g, ''), `${look}.${f.id}`).toContain(f.id === 'big' ? '새벽' : `${f.id} 견본`);
      }
      // 점이 퍼지는 고리의 끝 · 화면 읽기용 고르기 칸만 투명(글과 사진은 처음부터 보임)
      expect(html.replace(/@keyframes tlPulse\{.*?\}\}|\.tl-r\{[^}]*\}/g, '')).not.toMatch(/opacity:\s*0[;"}]/);
      expect(html).not.toMatch(/\d(?:s|d|l)?vh\b/);
      expect(html).not.toMatch(MODEL);
    });
    it(`${look} = 50대 이상은 움직임이 멈춤 · 40자 이름 · 빈 값에도 그려짐`, () => {
      expect(renderTplBlock({ block: 'hero_photo', age: 'senior', fields: full(look) })).toContain('tl-still');
      const long = '아주 긴 이름을 가진 겨울 한정 캐시미어 머플러와 장갑 선물 세트 특별판 모음';
      expect(renderTplBlock({ block: 'hero_photo', fields: { ...full(look), title: long, items: P(2).map((x) => ({ ...x, name: long })) } }).length).toBeGreaterThan(500);
      const empty = renderTplBlock({ block: 'hero_photo', fields: { look } });
      expect(empty).not.toMatch(/undefined|NaN|href="#"/);
    });
  }
  it('어느 칸에 따옴표와 꺾쇠를 넣어도 속성 · 태그가 새로 생기지 않음(장면 · 놀이 · 접수 판 전부)', () => {
    const bad = `#tpl-next" onx="1"><b onx=1>`, raw = /<b onx|" onx="/;
    for (const t of LOOK_TEMPLATES) {
      const f = full(t.look as TplLook);
      const dirty = { ...Object.fromEntries(Object.keys(f).map((k) => [k, bad])), look: t.look, cta_label: '보기', layer: bad, fit: 'cover', items: P(3).map(() => Object.fromEntries(['name', 'price', 'sale_price', 'image', 'url', 'line', 'color', 'chip', 'x', 'y'].map((k) => [k, bad]))) };
      for (const palette of [undefined, { bg: bad, ink: bad, top: bad, bottom: bad }]) expect(renderTplBlock({ block: t.branch === 'C' ? 'event_head' : 'hero_photo', palette, fields: dirty }), t.key).not.toMatch(raw);
    }
    const skin = (look: string) => ({ look, image: bad, phone: bad, button_label: bad, palette: { bg: bad } });
    const secs: Array<[string, any]> = [
      ['roulette', { skin: skin('gift'), segments: [{ id: '1', label: bad, probability: 1, prize_count: 1, reward_description: bad }] }],
      ['roulette', { skin: skin('capsule'), segments: [{ id: '1', label: bad, probability: 1, prize_count: 1, reward_description: bad }] }],
      ['limited_quantity', { skin: skin('swipe'), title: bad, total_quantity: 10 }],
      ['survey', { skin: skin('slots'), title: bad, questions: [{ id: 'date', options: ['2099-01-09'] }, { id: 'time', options: ['19:00', bad] }] }],
    ];
    for (const [type, props] of secs) expect(renderSection({ id: 'x', type, order: 0, visible: true, props } as any, {}), `${type} ${props.skin.look}`).not.toMatch(raw);
  });
  it('안쪽 이동 단추 = 우리가 만든 그 자리로만 · 담당자가 넣은 주소는 새 창', () => {
    const go = (cta_url: string) => /<a href="([^"]*)"([^>]*)class="tl-go"/.exec(renderTplBlock({ block: 'hero_photo', fields: { ...full('float'), cta_url } }))!;
    expect([go('#tpl-next-other')[2].includes('_blank'), go('https://shop.example.invalid/p')[1]]).toEqual([true, 'https://shop.example.invalid/p']);
  });
  it('미리보기 = 모든 장면 · 두 글자 단계 · 빈 그림 주소 0', () => {
    for (const ch of ['dm', 'email'] as const) for (const t of templatesFor(ch, 2)) for (const age of ['base', 'senior'] as const) {
      const html = templatePreviewHtml(t, age, ch).replace(/<script[\s\S]*?<\/script>/g, '');
      expect(html, `${ch} ${t.key}`).not.toMatch(/<img[^>]+src=""|undefined|\bNaN\b/);
      expect(html, `${ch} ${t.key}`).not.toMatch(MODEL);
    }
  });
  it('머리 글이 길면 작아져 석 줄 안에 듦(장면마다 · 상한 40자)', () => {
    const long = '올겨울가장따뜻하게입는케이블니트를지금만나보세요새로나온색까지모두준비했어요'.slice(0, 40);
    for (const t of HERO.filter((x) => !['through', 'colors'].includes(x.look!))) {
      const html = renderTplBlock({ block: 'hero_photo', age: 'base', fields: { ...full(t.look as TplLook), title: long } } as any);
      const size = Number(/class="tl-hd" style="font-size:min\(calc\(var\(--tl-w,100vw\)\*([\d.]+)\)/.exec(html)?.[1]) * 390;
      expect(size, t.key).toBeGreaterThan(17);
      expect((long.length * size) / 390, t.key).toBeLessThanOrEqual(3.6);
    }
  });
  it('긴 설명 = 길이 안에 드는 문장까지만 · 숫자 속 점은 문장 끝이 아님 · 한 문장도 안 들면 비움', () => {
    expect(wholeSentences('짧아요.', 20)).toBe('짧아요.');
    expect(wholeSentences('첫 문장이에요. 둘째 문장은 길어서 다 들어가지 않아요.', 20)).toBe('첫 문장이에요.');
    expect(wholeSentences('무게가 1.2kg 밖에 안 되는 가벼운 가방을 소개해요.', 12)).toBe('');
  });
  it('시계 = 지난 시각이면 발행 검사가 막고 · 앞으로의 시각(시간대 없는 한국 시각)이면 지나감', () => {
    const at = (end_at: string) => validateCountdown([{ id: 'x', type: 'tpl', order: 0, visible: true, props: { block: 'hero_photo', fields: { look: 'clock', end_at } } } as any]);
    expect(at('2020-01-01T10:00')[0]?.severity).toBe('fatal');
    expect(at('')[0]?.severity).toBe('fatal');
    expect(at('2099-12-31T18:30')).toEqual([]);
  });
});

describe('재료 판정 · 견적', () => {
  it('견적 = 문구 3 + 그림 장수 x 2 · 창에 적는 값 = 가장 적은 값', () => {
    const q = (key: string, look?: any) => templateQuoteOf(templateOf(key)!, 'dm', look && { look }).total;
    expect(q('tpl:s-float', {})).toBe(5);
    expect(q('tpl:s-cover', { who: { model: {} } })).toBe(5);
    expect(q('tpl:s-cover', { who: { own: IMG } })).toBe(3);
    expect(q('tpl:s-film', { who: { model: {} } })).toBe(9);
    expect(q('tpl:s-film', {})).toBe(3);
    expect(q('tpl:s-slide', { scene: 'asis' })).toBe(3);
    expect(q('tpl:s-slide', { scene: 'make' })).toBe(5);
    for (const t of LOOK_TEMPLATES) expect(templateQuoteOf(t, 'dm').total, t.key).toBe(3 + 2 * imageCountOf(t));
  });
  it('갈래 D = 상품을 묻지 않음 · 사진이 없으면 막힘', async () => {
    for (const key of ['tpl:s-night', 'tpl:s-clinic']) {
      expect(await codeOf(materials(key, { photo_url: IMG }, 'material')), key).toBe('OK');
      expect(await codeOf(materials(key, {}, 'material')), key).not.toBe('OK');
    }
  });
  it('희망 시간 = 재료 단계에서는 안 봄 · 만들기에서는 앞으로의 날짜가 있어야 함 · 예약 주소가 있으면 안 봄', async () => {
    const base = { photo_url: IMG, when_text: '1월 9일 저녁 7시', store_address: '서울시 견본구' };
    expect(await codeOf(materials('tpl:s-night', { ...base, slots: { dates: ['2020-01-01'], times: ['10:00'] } }))).not.toBe('OK');
    expect(await codeOf(materials('tpl:s-night', { ...base, slots: { dates: ['2099-01-09'], times: ['19:00'] } }))).toBe('OK');
    expect(await codeOf(materials('tpl:s-night', { ...base, booking_url: 'https://book.example.invalid' }))).toBe('OK');
  });
  it('메뉴 = 상품 주소 없이 통과 · 구매 링크 0', async () => {
    const range = productRangeOf(templateOf('tpl:s-menu')!);
    expect(range.url).toBe(false);
    expect(await codeOf(materials('tpl:s-menu', { products: P(range.min, false) }, 'material'))).toBe('OK');
    const html = renderTplBlock({ block: 'hero_photo', fields: { look: 'menu', title: '메뉴', items: P(3, false) } }) + renderTplBlock({ block: 'products', fields: { layout: 'grid', no_link: true, items: P(3, false) } });
    expect(html).not.toMatch(/href="(#|)"/);
    expect(html).not.toContain('구매하기');
  });
  it('개수 = 최소와 최대만 통과', async () => {
    for (const t of LOOK_TEMPLATES.filter((x) => x.branch === 'B')) {
      const r = productRangeOf(t);
      const go = (n: number) => codeOf(materials(t.key, { products: P(n), who: 'asis' }, 'material'));
      expect([await go(r.min), await go(r.max)], t.key).toEqual(['OK', 'OK']);
      expect(await go(r.min - 1), t.key).not.toBe('OK');
      expect(await go(r.max + 1), t.key).not.toBe('OK');
    }
  });
  it('상품만 읽는 단계 = 장면 재료가 없어도 막지 않음', async () => {
    const input = { photo_url: IMG, product_name: '견본 상품' };
    expect(await codeOf(materials('tpl:s-cover', input, 'product'))).toBe('OK');
    expect(await codeOf(materials('tpl:s-cover', input, 'material'))).not.toBe('OK');
  });
});

describe('편집 화면 · 목록', () => {
  it('그리기 문 = 장면마다 제 그림과 제 칸 · 놀이 · 접수 판도 그려짐', () => {
    for (const t of HERO) {
      const r = tplRenderOf({ type: 'tpl', props: { block: 'hero_photo', fields: { look: t.look, title: '제목' } } });
      expect(r.html, t.key).not.toContain('[템플릿 블록]');
      expect(r.fields, t.key).toEqual(TPL_LOOK_FIELDS[t.look as TplLook]);
    }
    const skins = LOOK_TEMPLATES.flatMap((t) => templatePreviewSections(t, 'base').filter((s) => (s.props as any)?.skin));
    expect(new Set(skins.map((s) => s.type)).size).toBeGreaterThanOrEqual(2);
    for (const s of skins) expect(tplRenderOf({ type: s.type, props: s.props }).html, `${s.type}`).toContain('class="dm-section');
  });
  it('장면에서 고친 상품 값 = 아래 상품 모음의 같은 상품에도 · 사진과 다른 상품은 그대로', () => {
    const items = P(3);
    const tpl = (id: string, fields: Record<string, unknown>) => ({ id, type: 'tpl', props: { block: id === 'list' ? 'products' : 'hero_photo', fields } });
    const before = [tpl('scene', { look: 'shelf', items: items.map((x) => ({ ...x, x: 1 })) }), tpl('list', { items }), { id: 'etc', type: 'cta', props: {} }];
    const typed = (list: typeof before, at: number, patch: Record<string, unknown>) => list.map((s) => (s.id === 'scene' ? { ...s, props: patchSectionProps(s, { fields: { items: items.map((_, i) => (i === at ? patch : {})) } }) } : s));
    // 이름을 한 글자씩 치는 동안에도 같은 상품으로 이어진다
    let now = before;
    const step = (list: typeof before, patch: Record<string, unknown>) => { const next = typed(list, 1, patch); return syncTplItems(next, list[0], next[0]); };
    for (const patch of [{ name: '견' }, { name: '견본 새 이름' }, { price: '19000' }, { url: 'https://shop.example.invalid/new' }, { image: '/new.jpg' }]) now = step(now, patch);
    const list = (now[1].props as any).fields.items;
    expect(list[1]).toEqual({ ...items[1], name: '견본 새 이름', price: '19000', sale_price: undefined, url: 'https://shop.example.invalid/new' });
    expect([list[0], list[2], now[2]]).toEqual([items[0], items[2], before[2]]);
    // 다른 장에 있는 상품 모음에도 · 복제한 장면(색 목록 포함)은 건드리지 않음
    const next = typed(before, 0, { price: '100' });
    expect((syncTplItems([before[1]], before[0], next[0])[0].props as any).fields.items[0].price).toBe('100');
    const copy = [tpl('copy', { look: 'shelf', items })];
    expect(syncTplItems(copy, before[0], next[0])).toEqual(copy);
    // 값을 고친 뒤 복제한 장면(옛 값 그대로)의 다른 상품 사진 · 이름을 고쳐도 고친 값은 그대로
    const cheap = syncTplItems(next, before[0], next[0]);
    for (const patch of [{ image: '/other.jpg' }, { name: '둘째 새 이름' }]) {
      const after = typed(before, 1, patch);
      expect((syncTplItems([cheap[1]], before[0], after[0])[0].props as any).fields.items[0].price).toBe('100');
    }
  });
  it('장면의 큰 사진을 바꾸면 옛 인물 겹 · 메일용 그림이 남지 않음', () => {
    const was = { block: 'hero_photo', palette: { bg: '#112233' }, fields: { look: 'cover', fit: 'cover', image: '/old.jpg', layer: '/old.webp', still: '/old-s.jpg', title: '옛 제목' } };
    const late = lookImagePatch(was, '/new.jpg');   // 사진을 올리는 동안 제목을 고쳤다 = 올리기가 끝나도 고친 제목이 남는다
    const saved = JSON.parse(JSON.stringify(patchSectionProps({ type: 'tpl', props: { ...was, fields: { ...was.fields, title: '제목' } } }, late)));
    expect(saved).toEqual({ block: 'hero_photo', palette: { bg: '#112233', top_scrim: true, bottom_scrim: true }, fields: { look: 'cover', fit: 'cover', image: '/new.jpg', title: '제목' } });
    expect(renderTplBlock(saved)).not.toContain('/old');
    // 행사 날짜(칸 이름 when)를 포함해 모든 칸 = 고친 값이 그대로 들어간다(합치기가 특별한 이름으로 읽는 칸 0)
    for (const id of new Set([TPL_BLOCK_FIELDS, TPL_LOOK_FIELDS].flatMap((t) => Object.values(t)).flat().map((x: any) => x.id))) expect(patchSectionProps({ type: 'tpl', props: was }, { fields: { [id]: '고친 값' } }).fields[id], id).toBe('고친 값');
    expect(patchSectionProps({ type: 'hero', props: { a: 1, fields: { x: 1 } } }, { fields: { y: 2 } })).toEqual({ a: 1, fields: { y: 2 } });
  });
  it('색 고르기 = 사진을 바꾼 줄의 단추는 새 사진으로 보이고 · 안 바꾼 줄은 잰 색 그대로', () => {
    const was = { type: 'tpl', props: { block: 'hero_photo', fields: { look: 'colors', title: '니트', items: [{ name: '빨강', image: '/red.jpg', color: '#ffdddd', chip: '#cc1122' }, { name: '노랑', image: '/yellow.jpg', color: '#fff4cc', chip: '#ddbb22' }] } } };
    const now = patchSectionProps(was, { fields: { items: [{ image: '/blue.jpg', color: undefined, chip: undefined }, {}] } });
    const buttons = renderTplBlock(now).split('<label ').slice(1).map((x: string) => x.split('</label>')[0]);
    expect(buttons.map((x: string) => [x.includes('/blue.jpg'), x.includes('#cc1122'), x.includes('#ddbb22'), x.includes('<img')])).toEqual([[true, false, false, true], [false, false, true, false]]);
  });
  it('새 목록 카드 = 묶음 · 상품 개수 · 모델 · 희망 시간 기본값 / 옛 목록에는 새 칸 0', async () => {
    const scope = { companyId: CO, userId: null };
    const g: any = await templateGalleryOf(scope, 'dm', 2);
    expect(g.packs.length).toBeGreaterThan(4);
    expect(g.slot_defaults.dates).toHaveLength(5);
    expect(g.models.length).toBeGreaterThan(2);
    expect(JSON.stringify(g.models)).not.toMatch(/sheet|prompt/);
    for (const c of g.templates) { expect(c.pack, c.key).toBeTruthy(); expect(c.when, c.key).toBeTruthy(); }
    const old: any = await templateGalleryOf(scope, 'dm');
    expect(Object.keys(old)).not.toContain('packs');
    expect(Object.keys(old.templates[0])).not.toContain('pack');
  });
});
