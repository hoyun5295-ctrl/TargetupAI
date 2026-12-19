// replaces: none
/**
 * ★ 2026-12-03 업종 제안 페이지 업체 이미지 만들기(설계서 docs/2026-12-03-pitch-template-design.md §3-3 · §6 이미지 · 누끼 · 버전)
 *   초안 = PITCH_DIR/drafts/<id>/ · 스샷 N장 → 판독(모킹) → 자르기 → 누끼 / 사진 카드 → 칸 이미지(불변 파일) → 미리보기 판 → 발급.
 *   스튜디오 python(누끼 · 합성) · 포스터 생성 · 판독 AI 는 모킹 · sharp · 파일은 실물.
 */
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
const ROOT = vi.hoisted(() => {
  const root = `${process.env.TEMP || process.env.TMPDIR || '/tmp'}/tp-pitch-images-${process.pid}`;
  process.env.STUDIO_TEMP_PATH = `${root}/studio`;
  process.env.PITCH_DIR = `${root}/pages`;
  process.env.OUTREACH_COMPANY_ID = 'c-out';
  process.env.OUTREACH_USER_ID = 'u-out';
  return root;
});
const h = vi.hoisted(() => ({
  extract: [] as any[],
  extractFail: false,
  bg: 'ok' as 'ok' | 'down' | 'garbage' | 'solid',
  posters: [] as any[],
  composes: [] as any[],
  charged: 0,
  gate: null as null | Promise<void>,
}));

vi.mock('../../config/database', () => ({ query: vi.fn(async () => ({ rows: [] })), pool: { query: vi.fn(async () => ({ rows: [] })), connect: vi.fn() } }));
vi.mock('../ai-credit', async (orig) => ({ ...(await orig<typeof import('../ai-credit')>()), runChargedAi: vi.fn(async () => { h.charged++; throw new Error('이 시험에서 정산은 없어야 한다'); }) }));
vi.mock('../event-image-extract', async (orig) => {
  const real = await orig<typeof import('../event-image-extract')>();
  const { UserFacingError } = await import('../http-error');
  return {
    ...real,
    extractProductShot: vi.fn(async (input: any) => {
      h.extract.push(input);
      if (h.extractFail) throw new UserFacingError(422, 'PRODUCT_SHOT_UNREADABLE', '읽지 못했습니다');
      return { name: `제품 ${h.extract.length}`, box: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } };
    }),
  };
});
vi.mock('../image-studio', async (orig) => {
  const real = await orig<typeof import('../image-studio')>();
  const sharp = (await import('sharp')).default;
  const fs = await import('fs');
  return {
    ...real,
    removeBackground: vi.fn(async (src: string, out: string) => {
      if (h.bg === 'down') throw new real.StudioError('PY_SERVICE_DOWN', 503, true);
      if (h.bg === 'garbage') { fs.writeFileSync(out, Buffer.from('not a png')); return { width: 0, height: 0 }; }
      const m = await sharp(src).metadata();
      const w = m.width!; const hh = m.height!;
      const base = sharp({ create: { width: w, height: hh, channels: 4, background: { r: 0, g: 0, b: 0, alpha: h.bg === 'solid' ? 1 : 0 } } });
      const inner = h.bg === 'solid' ? [] : [{ input: await sharp({ create: { width: Math.round(w / 2), height: Math.round(hh / 2), channels: 4, background: { r: 200, g: 50, b: 50, alpha: 1 } } }).png().toBuffer(), left: Math.round(w / 4), top: Math.round(hh / 4) }];
      fs.writeFileSync(out, await base.composite(inner).png().toBuffer());
      return { width: w, height: hh };
    }),
    composeImage: vi.fn(async (input: any) => {
      h.composes.push({ ...input, cutoutExists: !!input.cutoutPath && fs.existsSync(input.cutoutPath) });
      const b = await sharp(input.bgPath).jpeg().toBuffer();
      fs.writeFileSync(input.outPath, b);
      const m = await sharp(b).metadata();
      return { bytes: b.length, width: m.width, height: m.height, mime: 'image/jpeg' };
    }),
    generatePoster: vi.fn(async (prompt: string, _preset: any, cutout: any) => {
      h.posters.push({ prompt, cutout });
      const n = h.posters.length;
      if (h.gate) await h.gate;
      const b = await sharp({ create: { width: 900, height: 1200, channels: 3, background: { r: (n * 37) % 256, g: 100, b: 100 } } }).jpeg().toBuffer();
      return { base64: b.toString('base64'), mime: 'image/jpeg' };
    }),
  };
});

import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import {
  createPitchDraft, readPitchDraft, addPitchShot, recropPitchProduct, renamePitchProduct, orderPitchProducts, removePitchProduct,
  cutoutOrPhoto, makePitchSlot, currentSlotFiles, pitchDraftVersion, previewPitchDraft, publishPitchDraft, pitchDraftFile, PITCH_DRAFT_TTL_MS, choosePitchCf,
} from '../pitch-images';
import { pitchTemplateOf } from '../pitch-template';
import { pitchCfOf } from '../pitch-cf';
import crypto from 'crypto';

afterAll(() => { fs.rmSync(ROOT, { recursive: true, force: true }); });
beforeEach(() => {
  h.extract = []; h.extractFail = false; h.bg = 'ok'; h.posters = []; h.composes = []; h.charged = 0; h.gate = null;
  process.env.OUTREACH_COMPANY_ID = 'c-out';
  process.env.OUTREACH_USER_ID = 'u-out';
});

const png = (w = 400, hh = 600, color = '#dddddd') => sharp({ create: { width: w, height: hh, channels: 3, background: color } }).png().toBuffer();
const file = async (buffer?: Buffer) => ({ buffer: buffer || await png(), mimetype: 'image/png' });
const draftDir = (id: string) => path.join(process.env.PITCH_DIR!, 'drafts', id);
const studioLeft = () => { const d = path.join(process.env.STUDIO_TEMP_PATH!, 'c-out'); return fs.existsSync(d) ? fs.readdirSync(d) : []; };

/** 화장품(N = 6) 초안 + 스샷 여섯 */
async function fullDraft(company = '테스트상회') {
  const d = await createPitchDraft({ template: 'beauty', company });
  for (let i = 0; i < 6; i++) await addPitchShot(d.id, await file());
  return d.id;
}
async function makeAll(id: string) {
  for (const s of pitchTemplateOf('beauty')!.slots) await makePitchSlot(id, s.id);
}

describe('초안 만들기 · 읽기', () => {
  it('모르는 틀 · 이름 꼴이 다르면 400', async () => {
    await expect(createPitchDraft({ template: 'nope', company: '가' })).rejects.toMatchObject({ status: 400 });
    await expect(createPitchDraft({ template: 'beauty', company: '' })).rejects.toMatchObject({ status: 400 });
    await expect(createPitchDraft({ template: 'beauty', company: '가'.repeat(21) })).rejects.toMatchObject({ status: 400 });
    await expect(createPitchDraft({ template: 'beauty', company: '가\n나' })).rejects.toMatchObject({ status: 400 });
  });
  it('정상 = 이름 앞뒤 공백 정리 · 제품 0 · 다시 읽으면 같다', async () => {
    const d = await createPitchDraft({ template: 'food', company: '  한줄 식당 ' });
    expect(d).toMatchObject({ template: 'food', company: '한줄 식당', products: [] });
    expect(readPitchDraft(d.id)).toEqual(d);
  });
  it('id 꼴이 다르면 null(폴더 밖 경로 0)', () => {
    expect(readPitchDraft('../pages')).toBeNull();
    expect(readPitchDraft('ABC')).toBeNull();
    expect(pitchDraftFile('../x', 'draft.json')).toBeNull();
  });
  it('초안 만들기 때 draft.json 마지막 수정 뒤 7일 지난 초안을 지운다', async () => {
    const old = await createPitchDraft({ template: 'beauty', company: '옛 업체' });
    const recent = await createPitchDraft({ template: 'beauty', company: '요즘 업체' });
    const past = (ms: number) => new Date(Date.now() - ms);
    fs.utimesSync(path.join(draftDir(old.id), 'draft.json'), past(PITCH_DRAFT_TTL_MS + 3_600_000), past(PITCH_DRAFT_TTL_MS + 3_600_000));
    fs.utimesSync(path.join(draftDir(recent.id), 'draft.json'), past(PITCH_DRAFT_TTL_MS - 3_600_000), past(PITCH_DRAFT_TTL_MS - 3_600_000));
    await createPitchDraft({ template: 'beauty', company: '새 업체' });
    expect(fs.existsSync(draftDir(old.id))).toBe(false);
    expect(fs.existsSync(draftDir(recent.id))).toBe(true);
  });
});

describe('스샷 올리기 · 판독 · 자르기', () => {
  it('그림이 아니거나 너무 크면 400 · 판독 부르지 않음', async () => {
    const d = await createPitchDraft({ template: 'beauty', company: '가게' });
    await expect(addPitchShot(d.id, { buffer: await png(), mimetype: 'text/plain' })).rejects.toMatchObject({ status: 400 });
    await expect(addPitchShot(d.id, { buffer: Buffer.from('hello'), mimetype: 'image/png' })).rejects.toMatchObject({ status: 400 });
    await expect(addPitchShot(d.id, { buffer: Buffer.alloc(10 * 1024 * 1024 + 1), mimetype: 'image/png' })).rejects.toMatchObject({ status: 400 });
    expect(h.extract).toHaveLength(0);
  });
  it('정상 = 판독 제품명 · 좌표 · 누끼 · rev 1 · 판독은 내부 회사로', async () => {
    const d = await createPitchDraft({ template: 'beauty', company: '가게' });
    const p = await addPitchShot(d.id, await file());
    expect(p).toMatchObject({ name: '제품 1', rev: 1, box: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, readError: null });
    expect(p.cut?.kind).toBe('cutout');
    expect(h.extract[0]).toMatchObject({ companyId: 'c-out', userId: 'u-out', image: { media_type: 'image/png' } });
    expect(readPitchDraft(d.id)!.products).toEqual([p]);
    expect(studioLeft()).toEqual([]);
  });
  it('받을 때 회전을 바로잡아 저장 · 판독과 자르기가 같은 파일', async () => {
    const d = await createPitchDraft({ template: 'beauty', company: '가게' });
    const rotated = await sharp({ create: { width: 400, height: 600, channels: 3, background: '#cccccc' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const p = await addPitchShot(d.id, { buffer: rotated, mimetype: 'image/jpeg' });
    const shot = pitchDraftFile(d.id, `shot-${p.id}.png`)!;
    const m = await sharp(shot).metadata();
    expect([m.width, m.height]).toEqual([600, 400]);
    expect(Buffer.from(h.extract[0].image.data, 'base64').equals(fs.readFileSync(shot))).toBe(true);
  });
  it('판독 실패 = 제품은 남고 이름 · 좌표 · 자른 사진 비움(손으로 자르는 길)', async () => {
    const d = await createPitchDraft({ template: 'beauty', company: '가게' });
    h.extractFail = true;
    const p = await addPitchShot(d.id, await file());
    expect(p).toMatchObject({ name: '', box: null, cut: null, rev: 1 });
    expect(p.readError).toMatch(/읽지 못했/);
  });
  it('틀의 제품 수(N)를 넘으면 409 · 판독 부르지 않음', async () => {
    const id = await fullDraft();
    const before = h.extract.length;
    await expect(addPitchShot(id, await file())).rejects.toMatchObject({ status: 409 });
    expect(h.extract).toHaveLength(before);
  });
  it('내부 회사 설정이 없으면 503(준비 안 됨)', async () => {
    const d = await createPitchDraft({ template: 'beauty', company: '가게' });
    delete process.env.OUTREACH_COMPANY_ID;
    await expect(addPitchShot(d.id, await file())).rejects.toMatchObject({ status: 503 });
  });
});

describe('누끼 / 사진 카드 한 함수 — cutoutOrPhoto', () => {
  it('누끼 서비스 장애 · 출력 디코드 실패 · 알파 범위 밖 = 사진 카드(잘린 사진 그대로)', async () => {
    const photo = await png(300, 300, '#aa8866');
    for (const mode of ['down', 'garbage', 'solid'] as const) {
      h.bg = mode;
      const r = await cutoutOrPhoto(photo, 'c-out');
      expect(r.kind).toBe('photo');
      expect(r.buffer.equals(photo)).toBe(true);
    }
    expect(studioLeft()).toEqual([]);
  });
  it('정상 = 누끼 PNG', async () => {
    const r = await cutoutOrPhoto(await png(300, 300), 'c-out');
    expect(r.kind).toBe('cutout');
    expect((await sharp(r.buffer).metadata()).hasAlpha).toBe(true);
  });
});

describe('제품 고치기', () => {
  it('다시 자르기 = rev 하나 올림 · 자른 사진 바뀜 · 쓸 수 없는 좌표 400 · 없는 제품 404', async () => {
    const d = await createPitchDraft({ template: 'beauty', company: '가게' });
    const p = await addPitchShot(d.id, await file());
    const q = await recropPitchProduct(d.id, p.id, { x: 0.1, y: 0.1, w: 0.3, h: 0.4 });
    expect(q.rev).toBe(2);
    expect(q.box).toEqual({ x: 0.1, y: 0.1, w: 0.3, h: 0.4 });
    expect(q.cut!.file).not.toBe(p.cut!.file);
    await expect(recropPitchProduct(d.id, p.id, { x: 0.99, y: 0, w: 0.3, h: 0.3 })).rejects.toMatchObject({ status: 400 });
    await expect(recropPitchProduct(d.id, 'ffffffff', { x: 0, y: 0, w: 0.5, h: 0.5 })).rejects.toMatchObject({ status: 404 });
  });
  it('제품명 고치기 = 이름만(rev 그대로) · 빈칸 · 81자 · 줄바꿈 · 가격 · 혜택 꼴 400', async () => {
    const d = await createPitchDraft({ template: 'beauty', company: '가게' });
    const p = await addPitchShot(d.id, await file());
    const q = await renamePitchProduct(d.id, p.id, '  수분 크림  ');
    expect(q).toMatchObject({ name: '수분 크림', rev: 1 });
    for (const bad of ['', '가'.repeat(81), '가\n나', '수분 크림 30% 할인', '크림 12,000원']) {
      await expect(renamePitchProduct(d.id, p.id, bad)).rejects.toMatchObject({ status: 400 });
    }
  });
  it('순서 바꾸기 = 같은 제품들의 순열만 · 지우기', async () => {
    const id = await fullDraft();
    const ids = readPitchDraft(id)!.products.map((p) => p.id);
    const rev = [...ids].reverse();
    expect((await orderPitchProducts(id, rev)).products.map((p) => p.id)).toEqual(rev);
    await expect(orderPitchProducts(id, rev.slice(1))).rejects.toMatchObject({ status: 400 });
    await expect(orderPitchProducts(id, [rev[0], ...rev.slice(0, 5)])).rejects.toMatchObject({ status: 400 });
    expect((await removePitchProduct(id, rev[0])).products.map((p) => p.id)).toEqual(rev.slice(1));
  });
});

describe('칸 이미지 만들기', () => {
  it('제품이 N 개가 아니거나 자른 사진 · 이름이 빈 제품이 있으면 409', async () => {
    const d = await createPitchDraft({ template: 'beauty', company: '가게' });
    await addPitchShot(d.id, await file());
    await expect(makePitchSlot(d.id, 'poster1')).rejects.toMatchObject({ status: 409 });
    const id = await fullDraft();
    h.extractFail = true;
    const p0 = readPitchDraft(id)!.products[0];
    await removePitchProduct(id, p0.id);
    await addPitchShot(id, await file());
    await expect(makePitchSlot(id, 'dm_hero')).rejects.toMatchObject({ status: 409 });
  });
  it('없는 칸 404', async () => {
    const id = await fullDraft();
    await expect(makePitchSlot(id, 'nope')).rejects.toMatchObject({ status: 404 });
  });
  it('칸마다 틀 크기 JPEG · 포스터 = 그 순번 제품 누끼 첨부 + 칸 글자 · 카드 = 누끼 합성 · 정산 0', async () => {
    const id = await fullDraft();
    await makeAll(id);
    const t = pitchTemplateOf('beauty')!;
    const d = readPitchDraft(id)!;
    const files = currentSlotFiles(d);
    for (const s of t.slots) {
      const f = files[s.id];
      expect(f, s.id).toBeTruthy();
      const m = await sharp(pitchDraftFile(id, f!)!).metadata();
      expect([m.format, m.width, m.height], s.id).toEqual(['jpeg', s.w, s.h]);
    }
    const posters = t.slots.filter((s) => s.kind === 'poster');
    expect(h.posters).toHaveLength(posters.length);
    posters.forEach((s, i) => {
      const cut = fs.readFileSync(pitchDraftFile(id, d.products[s.product].cut!.file)!);
      expect(h.posters[i].cutout.base64).toBe(cut.toString('base64'));
      expect(h.posters[i].prompt).toContain(s.texts!.title!);
    });
    const cards = t.slots.filter((s) => s.kind === 'card');
    expect(h.composes).toHaveLength(cards.length);
    expect(h.composes.every((c) => c.cutoutExists && c.format === 'jpeg')).toBe(true);
    expect(h.charged).toBe(0);
    expect(studioLeft()).toEqual([]);
  });
  it('사진 카드 제품 = 카드 칸은 합성 서비스 없이 사진 카드 · 포스터는 사진 첨부', async () => {
    const d = await createPitchDraft({ template: 'beauty', company: '가게' });
    h.bg = 'solid';
    for (let i = 0; i < 6; i++) await addPitchShot(d.id, await file());
    h.bg = 'ok';
    expect(readPitchDraft(d.id)!.products.every((p) => p.cut!.kind === 'photo')).toBe(true);
    await makePitchSlot(d.id, 'dm_hero');
    await makePitchSlot(d.id, 'poster1');
    expect(h.composes).toHaveLength(0);
    const m = await sharp(pitchDraftFile(d.id, currentSlotFiles(readPitchDraft(d.id)!).dm_hero!)!).metadata();
    expect([m.width, m.height]).toEqual([1080, 810]);
    expect(h.posters[0].cutout.mime).toBe('image/png');
  });
});

describe('버전 — 미리보기 판 그대로 발급', () => {
  it('미리보기 = 칸 다 있으면 판 · 렌더에 든 이미지 = 고른 파일 바이트', async () => {
    const id = await fullDraft();
    await makeAll(id);
    const pv = await previewPitchDraft(id);
    expect(pv.version).toMatch(/^[0-9a-f]{32}$/);
    expect(pv.missing).toEqual([]);
    const files = currentSlotFiles(readPitchDraft(id)!);
    for (const f of Object.values(files)) expect(pv.html).toContain(fs.readFileSync(pitchDraftFile(id, f!)!).toString('base64'));
    expect(pitchDraftVersion(readPitchDraft(id)!, files)).toBe(pv.version);
  });
  it('다시 자르기 뒤 = 그 제품 칸 「다시 만들기 필요」 · 미리보기 판 없음 · 옛 판 발급 409', async () => {
    const id = await fullDraft();
    await makeAll(id);
    const v1 = (await previewPitchDraft(id)).version!;
    const p1 = readPitchDraft(id)!.products[1];
    await recropPitchProduct(id, p1.id, { x: 0.2, y: 0.2, w: 0.4, h: 0.4 });
    const pv = await previewPitchDraft(id);
    expect(pv.version).toBeNull();
    const uses1 = pitchTemplateOf('beauty')!.slots.filter((s) => s.product === 1).map((s) => s.id).sort();
    expect([...pv.missing].sort()).toEqual(uses1);
    await expect(publishPitchDraft(id, v1, 'u1')).rejects.toMatchObject({ status: 409 });
  });
  it('입력이 바뀐 뒤 늦게 끝난 옛 생성은 안 골린다', async () => {
    const id = await fullDraft();
    await makeAll(id);
    let open!: () => void;
    h.gate = new Promise<void>((r) => { open = r; });
    const p1 = readPitchDraft(id)!.products[1];
    const late = makePitchSlot(id, 'poster2');
    await vi.waitFor(() => expect(h.posters.length).toBe(4));
    await recropPitchProduct(id, p1.id, { x: 0.2, y: 0.2, w: 0.4, h: 0.4 });
    open();
    await late;
    expect(currentSlotFiles(readPitchDraft(id)!).poster2).toBeNull();
  });
  it('미리보기 뒤 같은 입력으로 다시 만들기 = 판이 바뀜 → 옛 판 409 · 새 판 발급', async () => {
    const id = await fullDraft();
    await makeAll(id);
    const v1 = (await previewPitchDraft(id)).version!;
    await makePitchSlot(id, 'poster1');
    const v2 = (await previewPitchDraft(id)).version!;
    expect(v2).not.toBe(v1);
    await expect(publishPitchDraft(id, v1, 'u1')).rejects.toMatchObject({ status: 409 });
    const { token } = await publishPitchDraft(id, v2, 'u1');
    expect(token).toMatch(/^[0-9a-f]{32}$/);
    const html = fs.readFileSync(path.join(process.env.PITCH_DIR!, `${token}.html`), 'utf8');
    const files = currentSlotFiles(readPitchDraft(id)!);
    for (const f of Object.values(files)) expect(html).toContain(fs.readFileSync(pitchDraftFile(id, f!)!).toString('base64'));
    const meta = JSON.parse(fs.readFileSync(path.join(process.env.PITCH_DIR!, `${token}.meta.json`), 'utf8'));
    expect(meta).toMatchObject({ template: 'beauty', company: '테스트상회', draftId: id, draftVersion: v2, issuedBy: 'u1' });
  });
  it('미리보기 뒤 제품명 고치기 · 순서 바꾸기 = 판이 바뀜', async () => {
    const id = await fullDraft();
    await makeAll(id);
    const v1 = (await previewPitchDraft(id)).version!;
    const ps = readPitchDraft(id)!.products;
    await renamePitchProduct(id, ps[2].id, '새 이름');
    const v2 = (await previewPitchDraft(id)).version;
    expect(v2).not.toBe(v1);
    await expect(publishPitchDraft(id, v1, 'u1')).rejects.toMatchObject({ status: 409 });
    await orderPitchProducts(id, ps.map((p) => p.id).reverse());
    expect((await previewPitchDraft(id)).version).toBeNull();
  });
  it('칸이 빈 초안 발급 = 409', async () => {
    const id = await fullDraft();
    await expect(publishPitchDraft(id, 'f'.repeat(32), 'u1')).rejects.toMatchObject({ status: 409 });
  });
});

describe('★ C196 영상 쪽 예시 CF 고르기(초안 · 판 · 발급)', () => {
  const videoSha = (html: string) => {
    const m = /<video class="cf" src="data:video\/mp4;base64,([A-Za-z0-9+/=]+)"/.exec(html);
    return m ? crypto.createHash('sha256').update(Buffer.from(m[1], 'base64')).digest('hex') : null;
  };
  it('틀의 후보만 · 다른 틀 후보 · 빈 값 · 모르는 값 = 400 · 기본을 고르면 칸 지움(새 초안과 같은 판)', async () => {
    const id = await fullDraft();
    for (const v of ['bikini-sera', '', undefined, 'nobody', 3]) await expect(choosePitchCf(id, v)).rejects.toMatchObject({ status: 400, code: 'PITCH_CF_UNKNOWN' });
    expect('cf' in readPitchDraft(id)!).toBe(false);
    await makeAll(id);
    const v0 = (await previewPitchDraft(id)).version!;
    expect((await choosePitchCf(id, 'kyeolon-sera')).cf).toBe('kyeolon-sera');
    const pv = await previewPitchDraft(id);
    expect(pv.version).not.toBe(v0);
    expect(videoSha(pv.html)).toBe(pitchCfOf('beauty', 'kyeolon-sera')!.sha256);
    await expect(publishPitchDraft(id, v0, 'u1')).rejects.toMatchObject({ status: 409 });
    const { token } = await publishPitchDraft(id, pv.version, 'u1');
    expect(videoSha(fs.readFileSync(path.join(process.env.PITCH_DIR!, `${token}.html`), 'utf8'))).toBe(pitchCfOf('beauty', 'kyeolon-sera')!.sha256);
    expect('cf' in (await choosePitchCf(id, 'beauty-kyeolon'))).toBe(false);
    expect((await previewPitchDraft(id)).version).toBe(v0);
  });
});
