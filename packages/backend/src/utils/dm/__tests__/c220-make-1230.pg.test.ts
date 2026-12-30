// replaces: none
/**
 * ★ 1230 C220 첫 장면 만들기 — 실 PostgreSQL 판(설계서 §11 · 견적 = 차감).
 * 가짜 = 바깥 엔진 셋뿐(문구 AI · 그림 생성 · 오려 내기). 재료 판정 · 견적 · 차감 원장 · 조립 · DM · 메일 저장 = 실물.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
const engine = vi.hoisted(() => ({ png: Buffer.alloc(0), posters: 0, failPoster: [] as number[], copies: 0, cut: true, cuts: 0, badCut: 0, disk: true, temp: true, asked: '', copy: {} as Record<string, string> }));
vi.hoisted(() => { process.env.VIDEO_CF_PATH = `${process.env.TEMP || '/tmp'}/c220-video-${process.pid}`; });
vi.mock('../../../services/ai', async (orig) => ({
  ...(await orig<any>()),
  callAIWithFallback: vi.fn(async (o: any) => {
    engine.copies++;
    engine.asked = String(o.userMessage);
    const keys = [...String(o.userMessage).matchAll(/(?:^\[칸\] | \/ )([a-z_]+\.[a-z0-9_]+) = /gm)].map((m) => m[1]);
    return JSON.stringify({ ...Object.fromEntries(keys.map((k) => [k, `견본 글 ${k.split('.')[1].replace(/[0-9_]/g, '')}`])), ...engine.copy, subjects: ['견본 제목이에요'], preheader: '견본 미리 보기' });
  }),
}));
vi.mock('../../image-studio', async (orig) => { const real = await orig<any>(); return ({
  ...real,
  generatePoster: vi.fn(async () => { const n = ++engine.posters; if (engine.failPoster.includes(n)) throw new Error('엔진 실패 견본'); return { base64: engine.png.toString('base64'), mime: 'image/png' }; }),
  allocTempPath: vi.fn((...a: any[]) => { if (!engine.temp && engine.copies) throw new Error('ENOSPC 임시 폴더 견본'); return real.allocTempPath(...a); }),
  groupProductCutouts: vi.fn(async () => ({ base64: engine.png.toString('base64'), mime: 'image/png' })),
}); });
// 영상 도구 = 있으면(VIDEO_CF_FFMPEG) 진짜로 · 없으면 결과 파일만 놓는다(이 시험이 보는 것 = 판정 · 저장 자리 · 값)
vi.mock('../../video-cf-tools', async (orig) => {
  const real = await orig<any>();
  return { ...real, runTool: vi.fn(async (bin: string, args: string[], ms: number) => {
    if (process.env.VIDEO_CF_FFMPEG) return real.runTool(bin, args, ms);
    const out = args[args.length - 1];
    if (out.endsWith('.mp4')) fs.copyFileSync(args[args.indexOf('-i') + 1], out); else fs.writeFileSync(out, engine.png);
    return { code: 0, stdout: '', stderr: '' };
  }) };
});
// 디스크 실패 견본 = 문구값을 낸 뒤부터 모든 그림 쓰기가 던짐(실제 writeFileSync 와 같은 꼴)
vi.mock('../dm-image-upload', async (orig) => { const real = await orig<any>(); return { ...real, storeDmImage: (c: string, f: any) => { if (!engine.disk && engine.copies) throw new Error('ENOSPC 견본'); return real.storeDmImage(c, f); } }; });
vi.mock('../../pitch-images', async (orig) => ({ ...(await orig<any>()), cutoutOrPhoto: vi.fn(async (b: Buffer) => { if (++engine.cuts === engine.badCut) throw new Error('임시 파일 견본'); return { kind: engine.cut ? 'cutout' : 'photo', buffer: b }; }) }));

import { pool } from '../../../config/database';
import { insertMinimalRow } from '../../__tests__/pg/fixtures';
import { ledgerBlockSql } from '../../__tests__/pg/global-setup';
import { templateOf, templatesFor, productRangeOf } from '../dm-template-registry';
import { buildTemplateDm, buildTemplateEmail, liveTemplateEvents, templateMaterialsOf, templateQuoteOf } from '../dm-template-build';
import { DM_IMAGE_DIR } from '../dm-image-upload';
import { templateWizardFor } from '../dm-template-registry';
import { renderDmViewerHtml } from '../dm-viewer';

const CO = crypto.randomUUID(), USER = crypto.randomUUID();
let PHOTO = '', modelId = '';
const balance = async () => Number((await pool.query('SELECT ai_credits_base_remaining + ai_credits_purchased AS n FROM companies WHERE id = $1', [CO])).rows[0].n);
const setBalance = (n: number) => pool.query('UPDATE companies SET ai_credits_base_remaining = 0, ai_credits_purchased = $2 WHERE id = $1', [CO, n]);
const items = (n: number, url = true) => Array.from({ length: n }, (_, i) => ({ name: `견본 상품 ${'가나다라마바사아'[i]}`, price: 30000, image: PHOTO, ...(url ? { url: 'https://shop.example.invalid/p' } : {}) }));
const base = () => ({
  photo_url: PHOTO, product_name: '견본 상품', price: '39000', sale_price: '29000', benefit: '무료 배송', ends_at: '2099-12-31T18:00', expires_at: '2099-12-31T18:00',
  when_text: '1월 9일 저녁 7시', store_address: '서울시 견본구', usage: '계산할 때 보여 주세요', total_quantity: '100', period: '1월 5일 자정까지만', cta_url: 'https://shop.example.invalid/p', discount: '1000원',
  slots: { dates: ['2099-01-09'], times: ['19:00'] }, colors: [{ name: '검정', image: PHOTO }, { name: '흰색', image: PHOTO }],
  prizes: [{ name: '견본 경품', count: 1, probability: 10 }], win_mode: 'random', entry: 'token_only', scene: 'make',
});
/** 장면마다 고를 수 있는 갈래 전부(video = 완성 영상 파일이 있어야 해서 따로 · 여기서는 뺌) */
const cases = (): Array<{ key: string; name: string; input: Record<string, unknown> }> => templatesFor('dm', 2).filter((t) => t.look && t.look !== 'video').flatMap((t) => {
  const products = items(productRangeOf(t).min || 1, productRangeOf(t).url);
  const one = (name: string, extra: Record<string, unknown> = {}) => ({ key: t.key, name: `${t.look} ${name}`, input: { ...base(), products, ...extra } });
  const m = `model:${modelId}`;
  if (t.look === 'cover' || t.look === 'word') return [one('내 사진', { who: `own:${PHOTO}` }), one('모델', { who: m })];
  if (t.look === 'film') return [one('올린 사진', { who: 'asis' }), one('모델', { who: m, products: items(3) })];
  if (t.look === 'texture') return [one('제형 사진', { texture_url: PHOTO }), one('제형 만들기')];
  if (t.look === 'slide' || t.look === 'clock') return [one('그대로', { scene: 'asis' }), one('새로')];
  return [one('')];
});
/** 사람이 넣은 값이 나간 글에 그대로 보이는지(기획전 이름 = 제목을 짓는 귀띔이라 뺌 · 고르기 칸 = 글이 아님) */
const missingIn = (ch: 'dm' | 'email', key: string, input: Record<string, unknown>, html: string): string[] => {
  const text = html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  return templateWizardFor(templateOf(key)!, ch).filter((w) => w.step === 'human' && w.id !== 'title_hint' && input[w.id] && ['text', 'long', 'price', 'url', 'date'].includes(w.kind)).filter((w) => {
    const v = String(input[w.id]);
    if (w.kind === 'url') return !html.includes(v);
    return w.kind === 'date' ? !/12월 31일|12\. ?31|12-31/.test(text) : !text.includes(w.kind === 'price' ? Number(v).toLocaleString('ko-KR') : v);
  }).map((w) => w.id);
};
const make = async (ch: 'dm' | 'email', key: string, input: Record<string, unknown>, token: string) => {
  const tpl = templateOf(key)!;
  const materials = await templateMaterialsOf(CO, tpl, input, { channel: ch });
  const quote = templateQuoteOf(tpl, ch, materials).total;
  const go = ch === 'dm' ? buildTemplateDm : buildTemplateEmail;
  return { quote, r: await (go as any)({ companyId: CO, userId: USER, tpl, materials, idempotencyToken: token }) };
};

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C90-DDL-1'));   // 차감 원장의 순번 칸(덤프 뒤에 더한 것)
  const planId = crypto.randomUUID();
  await insertMinimalRow(pool, 'plans', { id: planId, plan_code: 'PRO', plan_name: 'PRO', monthly_price: 1000000, ai_credits_per_month: 2400, is_active: true });
  await insertMinimalRow(pool, 'companies', { id: CO, company_name: '가 상사', status: 'active', smtp_from_email: 'sender@example.invalid', smtp_from_name: '견본', plan_id: planId, billing_type: 'prepaid', ai_credits_base_remaining: 0, ai_credits_purchased: 1000, ai_credits_reset_at: new Date(Date.now() + 86_400_000 * 20).toISOString() });
  await insertMinimalRow(pool, 'users', { id: USER, company_id: CO, user_type: 'user', login_id: `t-c220-${USER.slice(0, 8)}` });
  engine.png = await sharp({ create: { width: 360, height: 640, channels: 4, background: { r: 210, g: 150, b: 120, alpha: 1 } } }).composite([{ input: { create: { width: 160, height: 300, channels: 4, background: { r: 30, g: 60, b: 90, alpha: 1 } } }, left: 100, top: 200 }]).png().toBuffer();
  fs.mkdirSync(path.join(DM_IMAGE_DIR, CO), { recursive: true });
  const f = `${crypto.randomUUID()}.png`;
  fs.writeFileSync(path.join(DM_IMAGE_DIR, CO, f), engine.png);
  PHOTO = `/api/dm/v/images/${CO}/${f}`;
  const { cfModelCards } = await import('../../video-cf-models');
  modelId = cfModelCards().find((x) => !x.minor)!.id;
});
beforeEach(() => { engine.posters = 0; engine.failPoster = []; engine.copies = 0; engine.cut = true; engine.cuts = 0; engine.badCut = 0; engine.disk = true; engine.temp = true; engine.copy = {}; });
afterAll(() => { fs.rmSync(path.join(DM_IMAGE_DIR, CO), { recursive: true, force: true }); fs.rmSync(process.env.VIDEO_CF_PATH!, { recursive: true, force: true }); });

describe('견적 = 차감 = 답의 값(DM · 메일 · 고를 수 있는 갈래 전부)', () => {
  it('DM', async () => {
    const list = cases();
    expect(list.length).toBeGreaterThan(20);
    const lost: string[] = [];
    for (const c of list) {
      const before = await balance();
      const { quote, r } = await make('dm', c.key, c.input, crypto.randomUUID());
      expect([c.name, before - await balance(), r.chargedTotal], c.name).toEqual([c.name, quote, quote]);
      expect(r.images.every((x: any) => x.ok), c.name).toBe(true);
      expect(r.dm.template_id, c.name).toBe(c.key);
      expect(JSON.stringify(r.dm.sections), c.name).not.toMatch(/undefined|NaN/);
      lost.push(...missingIn('dm', c.key, c.input, renderDmViewerHtml({ id: 'x', title: 'x', layout_mode: 'scroll', sections: r.dm.sections } as any, '/api/dm/v')).map((k) => `${c.name} ${k}`));
    }
    expect(lost).toEqual([]);
  });
  it('메일', async () => {
    const keys = new Set(templatesFor('email', 2).map((t) => t.key));
    const lost: string[] = [];
    for (const c of cases().filter((x) => keys.has(x.key))) {
      const before = await balance();
      const { quote, r } = await make('email', c.key, c.input, crypto.randomUUID());
      expect([c.name, before - await balance(), r.chargedTotal], c.name).toEqual([c.name, quote, quote]);
      expect(r.campaign.htmlBody, c.name).not.toMatch(/<img[^>]+src=""|undefined/);
      for (const [part, body] of [['화면', r.campaign.htmlBody], ['평문', r.campaign.textBody]]) lost.push(...missingIn('email', c.key, c.input, body).map((k) => `${c.name} ${part} ${k}`));
    }
    expect(lost).toEqual([]);
  });
});

describe('일부 실패 · 다시 시도 · 잔액', () => {
  const film = () => ({ ...base(), who: `model:${modelId}`, products: items(3) });
  it('세 장 가운데 둘째 실패 = 견적 9 · 차감 7 · 못 만든 장을 알려 줌', async () => {
    engine.failPoster = [2];
    const before = await balance();
    const { quote, r } = await make('dm', 'tpl:s-film', film(), crypto.randomUUID());
    expect([quote, before - await balance(), r.chargedTotal]).toEqual([9, 7, 7]);
    expect(r.images.filter((x: any) => !x.ok)).toHaveLength(1);
  });
  it('오려 내기가 안 되면 그림 값 0 · DM 은 만들어짐', async () => {
    engine.cut = false;
    const before = await balance();
    const { r } = await make('dm', 'tpl:s-float', base(), crypto.randomUUID());
    expect([before - await balance(), r.chargedTotal, engine.posters]).toEqual([3, 3, 0]);
  });
  it('같은 시도 두 번 = 한 번 차감 · 잔액이 0 이어도 이미 낸 시도는 끝까지 만들어짐(DM · 메일)', async () => {
    for (const ch of ['dm', 'email'] as const) {
      const token = crypto.randomUUID();
      await setBalance(9);
      const a = await make(ch, 'tpl:s-film', film(), token);
      expect([await balance(), a.r.chargedTotal], ch).toEqual([0, 9]);
      const b = await make(ch, 'tpl:s-film', film(), token);
      expect([await balance(), b.r.chargedTotal], ch).toEqual([0, 9]);
    }
    await setBalance(1000);
  });
  it('잔액이 모자라면 문구도 그림도 안 만듦', async () => {
    await setBalance(8);
    await expect(make('dm', 'tpl:s-film', film(), crypto.randomUUID())).rejects.toThrow();
    expect([engine.copies, engine.posters, await balance()]).toEqual([0, 0, 8]);
    await setBalance(1000);
  });
  it('룩북 한 장의 오려 내기가 막혀도 = 값을 낸 나머지 두 장은 초안에 들어가고 낸 값이 맞음', async () => {
    engine.badCut = 2;
    const before = await balance();
    const { r } = await make('dm', 'tpl:s-film', film(), crypto.randomUUID());
    expect([before - await balance(), r.chargedTotal, r.images.map((x: any) => x.ok)]).toEqual([7, 7, [true, false, true]]);
    const items = r.dm.sections.find((x: any) => x.props?.fields?.look).props.fields.items;
    expect(items.map((x: any) => x.image === PHOTO)).toEqual([false, true, false]);
  });
  it('답을 받기 전에 같은 만들기를 겹쳐 눌러도 = 한 번 차감 · 두 답 모두 실제로 낸 값을 알려 줌', async () => {
    const token = crypto.randomUUID(), before = await balance();
    const both = await Promise.all([make('dm', 'tpl:s-float', base(), token), make('dm', 'tpl:s-float', base(), token)]);
    expect([before - await balance(), ...both.map((x) => x.r.chargedTotal)]).toEqual([5, 5, 5]);
  });
  it('올린 사진을 못 읽어 멈추면 정말 차감 0(장면마다 · 사진 칸마다 · DM · 메일)', async () => {
    const gone = `/api/dm/v/images/${CO}/${crypto.randomUUID()}.png`;
    const mail = new Set(templatesFor('email', 2).map((t) => t.key));
    const before = await balance();
    let tried = 0;
    for (const c of cases()) {
      const t = templateOf(c.key)!;
      const second = (list: any) => (list as any[]).map((p, i) => (i === 1 ? { ...p, image: gone } : p));
      const broken = t.branch === 'B' ? { products: second(c.input.products) } : t.look === 'colors' ? { colors: second(c.input.colors) } : c.input.texture_url && t.look === 'texture' ? { texture_url: gone }
        : String(c.input.who || '').startsWith('own:') ? { who: `own:${gone}` } : t.branch === 'D' || t.branch === 'C' ? { photo_url: gone } : null;
      if (!broken) continue;
      for (const ch of mail.has(c.key) && t.branch !== 'C' ? ['dm', 'email'] as const : ['dm'] as const) {
        tried++;
        await expect(make(ch, c.key, { ...c.input, ...broken }, crypto.randomUUID()), `${ch} ${c.name}`).rejects.toMatchObject({ code: 'TEMPLATE_PHOTO_READ' });
      }
    }
    // 상품 사진(지워진 것 · 깨진 것) = 옛 템플릿과 새 장면이 같은 안내
    const cracked = `${crypto.randomUUID()}.png`;
    fs.writeFileSync(path.join(DM_IMAGE_DIR, CO, cracked), 'not a picture');
    for (const [ch, key, photo] of [['dm', 'tpl:s-float', gone], ['email', 'tpl:s-float', gone], ['dm', 'tpl:s-through', `/api/dm/v/images/${CO}/${cracked}`]] as const) {
      await expect(make(ch, key, { ...base(), photo_url: photo }, crypto.randomUUID()), `${ch} ${key}`).rejects.toMatchObject({ code: 'TEMPLATE_PHOTO_READ' });
    }
    expect(tried).toBeGreaterThan(14);
    expect([engine.copies, engine.posters, before - await balance()]).toEqual([0, 0, 0]);
  });
  it('그림을 저장하지 못하면 그림 값 0 · 올린 사진으로 DM 은 만들어짐', async () => {
    for (const [disk, temp] of [[false, true], [true, false], [false, false]]) for (const [key, input, n] of [['tpl:s-float', base(), 1], ['tpl:s-film', film(), 3], ['tpl:s-trio', { ...base(), products: items(3) }, 1]] as const) {
      // 임시 폴더만 막힘 = 임시 파일을 쓰는 「셋이 입기」만 못 만든다(오려 내기는 이 시험에서 가짜)
      if (disk && key !== 'tpl:s-trio') continue;
      engine.copies = 0; engine.disk = disk; engine.temp = temp;
      const before = await balance();
      const { r } = await make('dm', key, input, crypto.randomUUID());
      expect([key, before - await balance(), r.chargedTotal, r.images.map((x: any) => x.ok)]).toEqual([key, 3, 3, Array(n).fill(false)]);
      if (!disk) expect(JSON.stringify(r.dm.sections)).toContain(PHOTO);
      const head = r.dm.sections.find((x: any) => x.props?.fields?.look).props.fields;
      expect([key, !!head.image, key === 'tpl:s-float' ? 0 : head.items.length]).toEqual([key, true, key === 'tpl:s-float' ? 0 : 3]);
    }
  });
  it('이미 값을 낸 그림이 다시 시도에서 실패해도 낸 값 그대로 알려 줌', async () => {
    const token = crypto.randomUUID();
    const before = await balance();
    await make('dm', 'tpl:s-film', film(), token);
    engine.failPoster = [5];
    const { r } = await make('dm', 'tpl:s-film', film(), token);
    expect([before - await balance(), r.chargedTotal, r.images.filter((x: any) => !x.ok).length]).toEqual([9, 9, 1]);
  });
  it('빈 칸 · 값의 쉼표 · 칸 순서만 다르면 같은 재료 = 한 번 차감 · 옛 템플릿은 옛 키 그대로', async () => {
    const token = crypto.randomUUID();
    const before = await balance();
    const { period: _p, ...rest } = film() as any;
    await make('dm', 'tpl:s-film', rest, token);
    await make('dm', 'tpl:s-film', { period: '', extra: [], ...Object.fromEntries(Object.entries({ ...rest, products: items(3).map((p) => ({ ...p, price: '30,000', sale_price: '' })) }).reverse()) }, token);
    expect(before - await balance()).toBe(9);
    // 옛 템플릿 = 배포 앞에 낸 키(시도 표식만)를 그대로 찾는다
    const t2 = crypto.randomUUID();
    await insertMinimalRow(pool, 'ai_credit_transactions', { company_id: CO, type: 'deduct', amount: -3, idempotency_key: `dm-template:${CO}:${t2}:copy` });
    const old = templateOf('tpl:b-timesale')!;
    const { r } = await make('dm', old.key, { ...base(), products: items(productRangeOf(old).min) }, t2);
    expect([before - await balance(), r.chargedTotal]).toEqual([9, 3]);
  });
  it('같은 시도 표식으로 재료를 바꾸면 새로 만드는 일 = 새로 차감 · 메일 제목만 바꾸면 그대로', async () => {
    const token = crypto.randomUUID();
    const before = await balance();
    await make('email', 'tpl:s-film', film(), token);
    await make('email', 'tpl:s-film', { ...film(), subject: '고른 제목', preheader: '고른 글' }, token);
    expect(before - await balance()).toBe(9);
    await make('email', 'tpl:s-film', { ...film(), products: items(3).map((p) => ({ ...p, name: `${p.name} 새것` })) }, token);
    expect(before - await balance()).toBe(18);
  });
  it('메일 룩북 = 값을 낸 그림 세 장이 다 들어감 · 못 만든 장만 올린 사진', async () => {
    const shots = (html: string) => new Set([...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]).filter((u) => u.includes(CO) && !u.includes(PHOTO)));
    expect(shots((await make('email', 'tpl:s-film', film(), crypto.randomUUID())).r.campaign.htmlBody).size).toBe(3);
    engine.posters = 0; engine.failPoster = [1];
    const html = (await make('email', 'tpl:s-film', film(), crypto.randomUUID())).r.campaign.htmlBody;
    expect([shots(html).size, html.includes(PHOTO)]).toEqual([2, true]);
  });
});

describe('첫 장면의 글 길이 · 완성 영상', () => {
  it('문구 AI 에 칸마다 글자 수를 알려 주고 · 길게 와도 말 중간에서 자르지 않음', async () => {
    engine.copy = { 'hero_photo.subtitle': '아침에 가볍게 걸치기 좋은 두께예요. 안쪽까지 부드러운 실로 짜서 하루 종일 입어도 편안하고 매장에서 색을 골라 보실 수 있어요.' };
    const { r } = await make('dm', 'tpl:s-float', base(), crypto.randomUUID());
    expect(engine.asked).toContain('hero_photo.title = 머리 글(공백 포함 20자 안');
    expect(r.dm.sections.find((x: any) => x.props?.fields?.look === 'float').props.fields.subtitle).toBe('아침에 가볍게 걸치기 좋은 두께예요.');
  });
  it('영상 스튜디오 완성 영상 = 문구 값만 · 소리 없는 짧은 영상과 첫 장면이 저장됨 · 남의 회사 영상과 초안은 막음', async () => {
    let sql = ledgerBlockSql('C179-DDL-3');
    if (!(await pool.query(`SELECT to_regclass('public.team_produce_attempts') AS t`)).rows[0].t) sql = sql.replace(/ALTER TABLE team_produce_attempts[^;]*;/, '');
    await pool.query(sql);
    const job = async (company: string, stage: string): Promise<string> => {
      const id = crypto.randomUUID(), rel = path.join(company, id, 'final.mp4');
      fs.mkdirSync(path.dirname(path.join(process.env.VIDEO_CF_PATH!, rel)), { recursive: true });
      fs.copyFileSync(path.resolve(__dirname, '../../../../../frontend/public/templates/looks/video.mp4'), path.join(process.env.VIDEO_CF_PATH!, rel));
      await insertMinimalRow(pool, 'ai_video_jobs', { id, company_id: company, stage, state: 'saved', parent_id: stage === 'final' ? await job(company, 'draft') : null, attempt_key: crypto.randomUUID(), engine_corr_key: crypto.randomUUID(), file_path: rel });
      return id;
    };
    const other = crypto.randomUUID();
    await insertMinimalRow(pool, 'companies', { id: other, company_name: '나 상사', status: 'active' });
    const before = await balance();
    const { quote, r } = await make('dm', 'tpl:s-video', { ...base(), video_id: await job(CO, 'final') }, crypto.randomUUID());
    expect([quote, before - await balance(), r.chargedTotal]).toEqual([3, 3, 3]);
    const f = r.dm.sections.find((x: any) => x.props?.fields?.look === 'video').props.fields;
    for (const u of [f.video_url, f.poster_image]) expect(fs.statSync(path.join(DM_IMAGE_DIR, CO, path.basename(u))).size).toBeGreaterThan(1000);
    for (const id of [await job(other, 'final'), await job(CO, 'draft')]) {
      await expect(make('dm', 'tpl:s-video', { ...base(), video_id: id }, crypto.randomUUID())).rejects.toMatchObject({ code: 'TEMPLATE_VIDEO' });
    }
    expect(before - await balance()).toBe(3);
  });
});

describe('남긴 옛 상품 모음', () => {
  it('타임 세일 = 끝나는 시각을 넣은 값 그대로 저장 · 기간은 상품 모음에 새로 싣지 않음(DM · 메일)', async () => {
    const t = templateOf('tpl:b-timesale')!;
    for (const ch of ['dm', 'email'] as const) {
      const { r } = await make(ch, t.key, { ...base(), products: items(productRangeOf(t).min || 6), ends_at: '2099-01-01T00:00' }, crypto.randomUUID());
      const f = (ch === 'dm' ? r.dm : r.campaign).sections.find((x: any) => x.props?.block === 'products').props.fields;
      expect([f.ends_at, 'period' in f], ch).toEqual(['2099-01-01T00:00', false]);
    }
  });
});

describe('이벤트 알림 메일이 고르는 목록', () => {
  it('숨긴 놀이는 알리지 않음(새 목록 · 옛 목록 · 단건 확인)', async () => {
    const { r } = await make('dm', 'tpl:s-gift', base(), crypto.randomUUID());
    const hide = (off: boolean) => pool.query(`UPDATE dm_pages SET status = 'published', short_code = $2, sections = $3::jsonb WHERE id = $1`, [r.dm.id, `t${crypto.randomBytes(4).toString('hex')}`, JSON.stringify(r.dm.sections.map((s: any) => (off && s.type === 'roulette' ? { ...s, visible: false } : s)))]);
    const seen = async () => [await liveTemplateEvents(CO, undefined, true), await liveTemplateEvents(CO), await liveTemplateEvents(CO, r.dm.id)].map((l) => l.some((x) => x.id === r.dm.id));
    await hide(false);
    expect(await seen()).toEqual([true, true, true]);
    await hide(true);
    expect(await seen()).toEqual([false, false, false]);
  });
  it('희망 시간 DM 은 새 목록에만 · 옛 목록에는 없음', async () => {
    const { r } = await make('dm', 'tpl:s-night', base(), crypto.randomUUID());
    await pool.query(`UPDATE dm_pages SET status = 'published', short_code = $2 WHERE id = $1`, [r.dm.id, `t${crypto.randomBytes(4).toString('hex')}`]);
    expect((await liveTemplateEvents(CO, undefined, true)).map((x) => x.id)).toContain(r.dm.id);
    expect((await liveTemplateEvents(CO, undefined, false)).map((x) => x.id)).not.toContain(r.dm.id);
  });
  it('밀어서 예약 = 상품 장면과 기간으로 알림 · 옛 목록은 지금 그림 그대로', async () => {
    const { r } = await make('dm', 'tpl:s-slide', base(), crypto.randomUUID());
    await pool.query(`UPDATE dm_pages SET status = 'published', short_code = $2 WHERE id = $1`, [r.dm.id, `t${crypto.randomBytes(4).toString('hex')}`]);
    const of = async (id?: string, slots?: boolean) => (await liveTemplateEvents(CO, id, slots)).find((x) => x.id === r.dm.id)!;
    const f = r.dm.sections.find((x: any) => x.props?.fields?.look === 'slide').props.fields;
    expect(f.still).toBeTruthy();
    for (const ev of [await of(undefined, true), await of(r.dm.id)]) expect([ev.still, ev.period]).toEqual([f.still, base().period]);
    expect([(await of(undefined, false)).still, (await of(undefined, false)).period]).toEqual(['/templates/event-gift.png', '']);
  });
});
