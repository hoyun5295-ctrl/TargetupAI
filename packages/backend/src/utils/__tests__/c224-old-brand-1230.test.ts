/**
 * ★ 1230 C224 §6 예시 브랜드 바꾸기 = 앞 초안이 그대로 막히고 열림 · 옛 이름이 화면에 다시 안 나옴
 *   fixtures/c224-ep-old-1230.json = 고치기 전 코드로 뜬 행사 페이지 템플릿 여덟의 초안 · 확인 전 칸 · 글 전부
 */
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { EP_ASSET_DIR, EP_CHANGED_TEXTS, EP_EXAMPLE_IMAGES, EP_EXAMPLE_PRODUCTS, EP_EXAMPLE_VIDEOS, EP_TEMPLATES, epExampleAssetOf } from '../event-page/ep-catalog';
import { INAPP_EXAMPLES, INAPP_EXAMPLE_IMAGE_SLIDES } from '../inapp-examples';
import { epExampleLeft, epTextCells, makeEpDoc, sanitizeEpDoc } from '../event-page/ep-doc';

const CO = '11111111-2222-3333-4444-555555555555';
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const OLD = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/c224-ep-old-1230.json'), 'utf8')) as { docs: Record<string, any>; left: Record<string, any[]>; texts: string[] };
const view = (d: any) => epExampleLeft(sanitizeEpDoc(clone(d), { companyId: CO, prev: d })).map((x) => ({ t: x.t, cells: x.cells.length, product: x.product, video: x.video, brand: x.brand, image: x.image }));
const nowTexts = [...new Set(EP_TEMPLATES.flatMap((t) => Object.values(t.blocks).flat().flatMap((b) => epTextCells(b.d).map((c) => c.value))))];

describe('행사 페이지 앞 초안', () => {
  it('여덟 초안 모두 = 고치기 전과 같은 블록이 같은 칸 수로 막힘 · 새 초안도 같음', () => {
    expect(Object.keys(OLD.docs)).toHaveLength(8);
    for (const [id, d] of Object.entries(OLD.docs)) {
      expect(view(d), id).toEqual(OLD.left[id]);
      expect(view(makeEpDoc(id, { companyId: CO })), `새 ${id}`).toEqual(OLD.left[id]);
    }
  });
  it('바뀐 문장 표 = 두 판의 템플릿에서 기계로 뽑은 것과 같음', () => {
    const want = [...OLD.texts.filter((x) => !nowTexts.includes(x)), ...nowTexts.filter((x) => !OLD.texts.includes(x))];
    expect([...EP_CHANGED_TEXTS].sort()).toEqual(want.sort());
  });
  it('영상을 내 것으로 바꾸고 예시 대사만 남긴 앞 초안 = 브랜드 이름이 없는 할인 문장도 계속 막힘', () => {
    const d = clone(OLD.docs.member);
    const v = d.slots.pin.find((b: any) => b.t === 'video');
    v.d = { video: null, lines: ['이번 주까지 신상 10% 할인해요.'] };
    const left = epExampleLeft(sanitizeEpDoc(d, { companyId: CO, prev: null })).find((x) => x.t === 'video')!;
    expect(left.cells.map((c) => c.value)).toEqual(['이번 주까지 신상 10% 할인해요.']);
  });
  it('자산 = 앞 이름과 새 이름 모두 열림 · 예시 상품 그림은 목록 안 · 앞 회원 행사의 영상과 대사가 짝 그대로', () => {
    for (const n of [...EP_EXAMPLE_IMAGES, ...EP_EXAMPLE_VIDEOS]) expect(fs.existsSync(path.join(EP_ASSET_DIR, epExampleAssetOf(n)!.file)), n).toBe(true);
    for (const p of EP_EXAMPLE_PRODUCTS) expect(EP_EXAMPLE_IMAGES, p.id).toContain(p.img);
    const used = new Set<string>();
    JSON.stringify(OLD.docs, (_k, x) => { if (x?.src === 'example' && x.name) used.add(x.name); return x; });
    expect(used.size).toBeGreaterThan(8);
    for (const n of used) expect(epExampleAssetOf(n), n).toBeTruthy();
    const v = sanitizeEpDoc(clone(OLD.docs.member), { companyId: CO, prev: null }).slots.pin.find((b) => b.t === 'video')!;
    expect(v.d.video).toEqual({ src: 'example', name: 'fashion-soyo' });
    expect(v.d.lines).toEqual(['첫 추위엔 울 니트, 소요웨어 신상이에요.', '굵게 꼬인 짜임이라 한 벌로도 따뜻해요.', '이번 주까지 신상 10% 할인해요.']);
  });
});

describe('인앱 예시', () => {
  it('갤러리의 예시 = 모두 그림 주소가 열리고 장 수가 같음 · 갤러리에서 빠진 앞 예시 여섯도 계속 열림', () => {
    for (const ex of INAPP_EXAMPLES) expect(INAPP_EXAMPLE_IMAGE_SLIDES[ex.id], ex.id).toBe(ex.slides.length);
    const gone = Object.keys(INAPP_EXAMPLE_IMAGE_SLIDES).filter((id) => !INAPP_EXAMPLES.some((e) => e.id === id));
    expect(gone.sort()).toEqual(['kyeolon-baked-card-coupon', 'kyeolon-baked-sheet', 'ohudam-baked-card', 'ohudam-baked-sheet-countdown', 'soyo-baked-card', 'soyo-baked-sheet-countdown']);
  });
});

describe('옛 예시 브랜드 이름', () => {
  const OLD_NAMES = /결온|소요웨어|오후담|한줄피부의원|하루곁|KYEOLON|SOYO|OHUDAM/;
  /** 주석을 뺀 글(줄 주석은 앞이 빈칸 · 구두점일 때만 = 주소의 // 는 그대로) */
  const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '');
  const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === '__tests__' || e.name === 'node_modules' ? [] : walk(path.join(dir, e.name))) : /\.(ts|tsx|css|html)$/.test(e.name) ? [path.join(dir, e.name)] : []));
  it('화면에 나가는 코드 전부 = 0건(받기 막기 표 · 바뀐 문장 표 · 말소리가 옛 이름인 영상 한 줄만 예외)', () => {
    const SRC = path.join(__dirname, '../..');
    const files = [...walk(SRC), ...walk(path.join(SRC, '../../frontend/src'))];
    expect(files.length).toBeGreaterThan(500);
    const hit = files.flatMap((f) => {
      let t = code(fs.readFileSync(f, 'utf8'));
      if (f.endsWith('ep-catalog.ts')) t = t.replace(/export const EP_FAKE_BRANDS[\s\S]*?\];/, '').replace(/export const EP_CHANGED_TEXTS[\s\S]*?\];/, '');
      return t.split('\n').filter((l) => OLD_NAMES.test(l) && !(f.endsWith('pitch-cf.ts') && l.includes("id: 'kyeolon-sera'"))).map((l) => `${path.basename(f)}: ${l.trim().slice(0, 90)}`);
    });
    expect(hit).toEqual([]);
  });
});
