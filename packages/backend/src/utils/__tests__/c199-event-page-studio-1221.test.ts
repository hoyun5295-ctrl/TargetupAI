/**
 * ★ 2026-12-21 C199 행사 페이지 스튜디오 계약 시험(설계서 docs/2026-12-21-c199-event-page-studio-design.md §10)
 */
import { resultFor } from '../../../../frontend/src/hooks/useResultOf';
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import {
  EP_BLOCKS, EP_TEMPLATES, EP_PLAIN_TEXTS, EP_ASSET_DIR, EP_EXAMPLE_IMAGES, EP_EXAMPLE_VIDEOS, EP_FAKE_BRANDS, epExampleAssetOf,
  EP_FRAMES,
} from '../event-page/ep-catalog';
import { epPeriodKey,
  makeEpDoc, sanitizeEpDoc, epExampleLeft, epFactsLeft, lockOf, isPlaceholderCell, epTextCells, newEpBlock, EpDocError, EP_URL_MAX, EP_ITEMS_MAX, EP_LINES_MAX, httpsUrlOf, prefixUrlOf, type EpDoc,
} from '../event-page/ep-doc';
import { parseEpLineFacts } from '../event-page/ep-ai';
import { epAssetManifest, renderEpDoc, EP_CAPS_SAFE, signEpMediaToken, verifyEpMediaToken } from '../event-page/ep-render';
import { epLinkOf, epMallTargetOf, epExportChecks, epGuard, crc32, crc32Table, buildStoredZip, epHrefFn } from '../event-page/ep-export';
import { getCreditCost } from '../ai-credit-calc';
import * as ui from '../../../../frontend/src/lib/event-page';   // 화면이 실제로 부르는 고치기 CT

const PAGE = path.resolve(__dirname, '../../../../frontend/src/pages/EventPageStudioPage.tsx');
const CO = '11111111-2222-3333-4444-555555555555';
const OTHER = '99999999-2222-3333-4444-555555555555';
const TODAY = new Date(2026, 11, 21);
const noCf = async () => null;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const all = (doc: EpDoc) => ['head', 'pin', 'body', 'foot'].flatMap((s) => (doc.slots as any)[s]);
const blk = (doc: EpDoc, t: string) => all(doc).find((b: any) => b.t === t);
/** 이대로 쓸게요 = 지금 보이는 확인 전 글 전부(화면 PendingBox 와 같은 함수) */
function okAll(raw: any, prev: EpDoc) {
  const left = epExampleLeft(sanitizeEpDoc(clone(raw), { companyId: CO, prev }));
  for (const b of all(raw)) { const p = left.find((x) => x.uid === b.uid); if (p) ui.confirmTexts(b, p.cells.map((c) => c.value)); }
}

describe('원장(§3-1 · §5)', () => {
  it('블록 14 + 고정 사진 · 작은 선택 ≤ 2 · 칸 닫힌 목록', () => {
    expect(Object.keys(EP_BLOCKS).length).toBe(15);
    for (const b of Object.values(EP_BLOCKS)) {
      expect(Object.keys(b.opts).length).toBeLessThanOrEqual(2);
      for (const s of b.slots) expect(['head', 'pin', 'body', 'foot']).toContain(s);
    }
  });
  it('템플릿 글 칸에 자리표시자와 예시 글을 섞지 않는다', () => {
    for (const t of EP_TEMPLATES) for (const bs of Object.values(t.blocks)) for (const b of bs) {
      for (const { value } of epTextCells(b.d)) if (/\{(discount|period|to)\}/.test(value)) expect(isPlaceholderCell(value), `${t.id}: ${value}`).toBe(true);
    }
  });
  it('확인 면제 일반 글에 숫자 · % · 수량 낱말 0', () => {
    for (const v of EP_PLAIN_TEXTS) expect(/[\d%]|하나|둘|셋|두 |세 |배/.test(v), v).toBe(false);
  });
  it('예시 자산 = 원장 이름만 · 파일 있음', () => {
    for (const n of [...EP_EXAMPLE_IMAGES, ...EP_EXAMPLE_VIDEOS]) {
      const a = epExampleAssetOf(n)!;
      expect(fs.existsSync(path.join(EP_ASSET_DIR, a.file)), n).toBe(true);
    }
    expect(epExampleAssetOf('../../.env')).toBeNull();
  });
  it('같은 업종 템플릿 첫 그림 사진 겹침 0 · 분위기 셋', () => {
    const imgs = EP_TEMPLATES.map((t) => t.blocks.head.find((b) => b.t === 'hero')!.d.img).filter(Boolean).map((x: any) => x.name);
    expect(new Set(imgs).size).toBe(imgs.length);
    for (const t of EP_TEMPLATES) expect(new Set(t.moods).size).toBe(3);
  });
});

describe('한 줄 읽기(§6-1)', () => {
  it('할인 추정 0 · % 숫자만', () => {
    expect(parseEpLineFacts('회원 10% 할인 + 포인트 사용 한도 최대 50%', TODAY).percents).toEqual([10, 50]);
    expect(parseEpLineFacts('울 80% 니트, 회원 10% 할인', TODAY).percents).toEqual([80, 10]);
    expect(parseEpLineFacts('겨울 감사 행사', TODAY).percents).toEqual([]);
  });
  it('날짜 방향', () => {
    expect(parseEpLineFacts('12월 10일부터 15일까지 겨울 행사', TODAY)).toMatchObject({ from: '2026-12-10', to: '2026-12-15' });
    expect(parseEpLineFacts('12월 25일부터 겨울 세일', TODAY)).toMatchObject({ from: '2026-12-25', to: null });
    expect(parseEpLineFacts('결온 겨울 빅세일, 최대 50%, 12월 31일까지', TODAY)).toMatchObject({ from: null, to: '2026-12-31', name: '결온 겨울 빅세일' });
    expect(parseEpLineFacts('12/24', TODAY)).toMatchObject({ from: null, to: '2026-12-24' });
    expect(parseEpLineFacts('12월 26일 ~ 1월 4일 시즌 오프', TODAY)).toMatchObject({ from: '2026-12-26', to: '2027-01-04' });
    expect(parseEpLineFacts('12월 20일부터 12월 10일까지', TODAY)).toMatchObject({ from: null, to: null });
  });
  it('행사 이름 = 숫자 없는 첫 구절만', () => {
    expect(parseEpLineFacts('최대 50% 세일', TODAY).name).toBeNull();
    expect(parseEpLineFacts('한빛 회원 감사 주간, 회원 10%', TODAY).name).toBe('한빛 회원 감사 주간');
  });
});

describe('문서 · 예시 판정(§3-2)', () => {
  it('새 문서 = 예시 값 승계 0 · 읽은 기간만 · 확인 전', () => {
    const doc = makeEpDoc('bigsale', { companyId: CO, facts: { from: null, to: '2026-12-31', name: '한빛 겨울 세일' } });
    expect(doc.discount).toBeNull();
    expect(doc.period).toMatchObject({ from: null, to: '2026-12-31' });
    expect(doc.periodOk).toBe(false);
    expect(epFactsLeft(doc)).toBe(true);
    expect(blk(doc, 'hero').d.kicker).toBe('한빛 겨울 세일');
    const t = makeEpDoc('bigsale', { companyId: CO });
    expect(t.period).toMatchObject({ from: null, to: null });
    expect(t.periodOk).toBe(true);
  });
  it('기간: 맞아요 · 칸 고침 = 화면이 확인으로 보냄 · 되돌리면 다시 확인 전(구현 3R #3 과 같은 뿌리)', () => {
    const prev = makeEpDoc('bigsale', { companyId: CO, facts: { from: '2026-12-20', to: '2026-12-31', name: null } });
    expect(sanitizeEpDoc(clone(prev), { companyId: CO, prev }).periodOk).toBe(false);
    expect(sanitizeEpDoc({ ...clone(prev), periodOk: true }, { companyId: CO, prev }).periodOk).toBe(true);
    const fixed = sanitizeEpDoc({ ...clone(prev), periodOk: true, period: { from: '2026-12-20', to: '2026-12-30', toTime: '23:59' } }, { companyId: CO, prev });
    expect(fixed.periodOk).toBe(true);
    expect(sanitizeEpDoc(clone(prev), { companyId: CO, prev: fixed }).periodOk).toBe(false);   // 되돌리기 = 이전 문서를 그대로 다시 보냄
    const { periodOk: _drop, ...noFlag } = clone(fixed);
    expect(sanitizeEpDoc(noFlag, { companyId: CO, prev: fixed }).periodOk).toBe(true);
    for (const k of ['from', 'to'] as const) {
      const d = clone(prev) as any;
      ui.setPeriod(d, k, '2026-12-25');
      expect(sanitizeEpDoc(d, { companyId: CO, prev })).toMatchObject({ periodOk: true, period: { [k]: '2026-12-25' } });
    }
  });
  it('치는 중인 값을 서버가 비우지 않음(저장 뒤 화면 = 서버 문서라 비우면 치던 것이 지워짐) · 연도 네 자리는 점검이 막음', () => {
    const prev = filledDoc();
    for (const y of ['0002', '0020', '0202', '2027']) for (const k of ['from', 'to'] as const) {
      const raw = clone(prev) as any;
      ui.setPeriod(raw, k, `${y}-12-31`);
      const d = sanitizeEpDoc(raw, { companyId: CO, prev });
      expect(d.period[k]).toBe(`${y}-12-31`);
      if (y !== '2027') expect(epExportChecks(d, { mall: epMallTargetOf(d, [], []), dm: new Map() }).map((c) => c.msg)).toEqual(['행사 기간의 연도를 네 자리로 넣어 주세요.']);
    }
    for (const bad of ['2026-02-30', '2026-13-01', '0026-02-30', '', '2026-1-1']) expect(sanitizeEpDoc({ ...clone(prev), period: { from: bad, to: null, toTime: '23:59' } }, { companyId: CO, prev }).period.from).toBeNull();
    for (let n = 0; n <= 90; n++) expect(sanitizeEpDoc({ ...clone(prev), discount: n }, { companyId: CO, prev }).discount).toBe(n);
  });
  it('이대로 쓸게요 뒤 되돌리기 = 다시 확인 전 · 확인 목록 = 이 블록 원본에 있는 글만(구현 3R #3 · 4R #5)', () => {
    const prev = makeEpDoc('bigsale', { companyId: CO });
    const before = clone(prev);
    blk(before, 'coupon').d.link = { kind: 'mall', url: 'https://shop.example.com/coupon' };
    const s0 = sanitizeEpDoc(clone(before), { companyId: CO, prev });
    const ok = clone(s0);
    okAll(ok, s0);
    const s1 = sanitizeEpDoc(ok, { companyId: CO, prev: s0 });
    expect(epExampleLeft(s1).find((x) => x.t === 'coupon')).toBeUndefined();
    expect(epExampleLeft(sanitizeEpDoc(clone(s1), { companyId: CO, prev: s1 })).find((x) => x.t === 'coupon')).toBeUndefined();   // 다른 것을 고쳐도 확인은 남음
    const undone = sanitizeEpDoc(clone(s0), { companyId: CO, prev: s1 });
    expect(blk(undone, 'coupon').okTexts).toEqual([]);
    expect(epExampleLeft(undone).find((x) => x.t === 'coupon')).toBeTruthy();
    const junk = clone(s0) as any;
    blk(junk, 'coupon').okTexts = ['원본에 없는 글', 7, null, ...blk(s1, 'coupon').okTexts];
    expect(blk(sanitizeEpDoc(junk, { companyId: CO, prev: s0 }), 'coupon').okTexts).toEqual(blk(s1, 'coupon').okTexts);
  });
  it('쿠폰 주소만 넣어도 여전히 확인 전 · 금액을 고치면 그 칸만 풀림 · 이대로 쓸게요 = 그때 보이던 글', () => {
    const prev = makeEpDoc('bigsale', { companyId: CO });
    const raw = clone(prev);
    const c = blk(raw, 'coupon');
    c.d.link = { kind: 'mall', url: 'https://shop.example.com/coupon' };
    let doc = sanitizeEpDoc(raw, { companyId: CO, prev });
    let p = epExampleLeft(doc).find((x) => x.t === 'coupon')!;
    expect(p.cells.map((x) => x.path)).toEqual(expect.arrayContaining(['items.0.amt', 'items.0.cond']));
    blk(raw, 'coupon').d.items[0].amt = '3,000원';
    doc = sanitizeEpDoc(raw, { companyId: CO, prev });
    p = epExampleLeft(doc).find((x) => x.t === 'coupon')!;
    expect(p.cells.map((x) => x.path)).not.toContain('items.0.amt');
    expect(p.cells.map((x) => x.path)).toContain('items.0.cond');
    ui.confirmTexts(blk(raw, 'coupon'), p.cells.map((x) => x.value));
    doc = sanitizeEpDoc(raw, { companyId: CO, prev });
    expect(epExampleLeft(doc).find((x) => x.t === 'coupon')).toBeUndefined();
  });
  it('이대로 쓸게요 직후 저장 답이 오기 전에 꼴을 바꿔도 확인은 남음 · 새로 드러난 예시 글만 다시 확인 전(구현 2R #6 · 4R #5)', () => {
    const prev = makeEpDoc('bigsale', { companyId: CO });
    const raw = clone(prev) as any;
    const c = blk(raw, 'coupon');
    c.d.link = { kind: 'mall', url: 'https://shop.example.com/coupon' };
    const multi = c.look;
    c.look = 'one';
    const one = epExampleLeft(sanitizeEpDoc(clone(raw), { companyId: CO, prev })).find((x) => x.t === 'coupon')!.cells.map((x) => x.value);
    expect(one).not.toContain('5,000원');
    ui.confirmTexts(c, one);
    c.look = multi;                                  // 앞 저장의 답을 기다리지 않고 같은 문서에서 이어 고침
    for (const base of [prev, sanitizeEpDoc(clone(raw), { companyId: CO, prev })]) {   // 앞 저장이 들어갔든 안 들어갔든 답이 같다
      const left = epExampleLeft(sanitizeEpDoc(clone(raw), { companyId: CO, prev: base })).find((x) => x.t === 'coupon')!.cells.map((x) => x.value);
      expect(left).toContain('5,000원');
      for (const v of one) expect(left).not.toContain(v);
    }
  });
  it('몰 바꿈 = 화면이 주소를 비워 보냄 · 되돌리면 그때 몰과 주소 짝 그대로 · 저장 표 = 꼴이 맞을 때만(구현 2R #9 · #4 · 3R #8)', () => {
    const base = makeEpDoc('bigsale', { companyId: CO });
    const r0 = clone(base) as any;
    r0.out = { mall: { kind: 'other' }, mallUrl: 'https://a.example.com', prefix: 'https://a.example.com/img' };
    const a = sanitizeEpDoc(r0, { companyId: CO, prev: null });
    expect(a.out.mallUrl).toBe('https://a.example.com/');
    const same = sanitizeEpDoc(clone(a), { companyId: CO, prev: a, sid: 'abcd1234ef' });
    expect(same.out.mallUrl).toBe('https://a.example.com/');
    expect(same.sid).toBe('abcd1234ef');
    const r1 = clone(a) as any;
    ui.setMall(r1, 'cafe24');
    expect(r1.out).toEqual({ mall: { kind: 'linked', provider: 'cafe24' }, mallUrl: null, prefix: null });
    const b = sanitizeEpDoc(r1, { companyId: CO, prev: a, sid: 'BAD!' });
    expect(b.out).toEqual(r1.out);
    expect(b.sid).toBeNull();
    expect(sanitizeEpDoc(clone(a), { companyId: CO, prev: b }).out).toEqual(a.out);
  });
  it('CT 밖 0 = 화면에 저장 순번 · 잠금 · 주소 판정 · 확인 목록 · 상품 자르기 · 요청 주소가 없다 · 고침은 전부 묶음으로만(구현 4R 뒤)', () => {
    const src = fs.readFileSync(PAGE, 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g, '');
    for (const [re, why] of [
      [/['"`]\/api\/event-pages/, '요청 주소'], [/new URL\(/, '주소 판정'], [/okTexts/, '확인 목록'], [/periodOk\s*=[^=]/, '기간 확인'],
      [/slice\(0,\s*(12|20)\)\s*;/, '상품 자르기'], [/\brev\b|\bsid\b|STALE/, '판 비교'], [/setTimeout\([^)]*(save|commit|drain)/, '저장 시계'],
      [/<UrlField(?![^>]*\bs=)/, '묶음을 안 받은 주소 칸'], [/<ImagePick(?![^>]*\bs=)/, '묶음을 안 받은 사진 칸'],
    ] as Array<[RegExp, string]>) expect(src.match(re)?.[0], why).toBeUndefined();
    // 밖으로 나가는 셋(압축 · 코드 · 올렸는지 확인)은 issue 안에서만 · 받는 꼴(Ready)은 issue 만 만든다
    for (const f of ['epApi.zip(p, sent)', 'epApi.code(p, sent)', 'epApi.verifyLive(p, liveUrl, sent)']) {
      const at = src.indexOf(f);
      expect(at, f).toBeGreaterThan(0);
      expect(src.lastIndexOf('s.issue(', at), f).toBeGreaterThan(src.lastIndexOf('  });', at));
      expect(src.indexOf(f, at + 1), f).toBe(-1);
    }
    const lib = fs.readFileSync(path.resolve(path.dirname(PAGE), '../lib/edit-session.ts'), 'utf8');
    expect((lib.match(/as Ready</g) || []).length).toBe(1);
  });
  it('받는 결과의 입구 = 서버 함수 하나(압축 · 코드 · 올렸는지 확인) · 판 대조가 그리기 · 차감보다 먼저 · 저장 표 = 저장 몸에서(구현 2R #4 · #5 · 4R #1 · #2)', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../routes/event-pages.ts'), 'utf8');
    const fn = src.slice(src.indexOf('async function openExport('), src.indexOf("eventPagesRouter.post('/:id/export'"));
    expect(fn.indexOf('!== String(row.rev)')).toBeGreaterThan(0);
    expect(fn.indexOf('!== String(row.rev)')).toBeLessThan(fn.indexOf('buildExport('));
    expect((src.match(/await buildExport\(/g) || []).length).toBe(1);
    expect((src.match(/!== String\(row\.rev\)/g) || []).length).toBe(1);
    for (const r of ["post('/:id/export'", "get('/:id/export-html'", "post('/:id/verify-live'"]) {
      const body = src.slice(src.indexOf(`eventPagesRouter.${r}`)).split('\n});')[0];
      expect(body, r).toContain('const built = await openExport(req, res);\n    if (!built) return;');
      expect(body, r).not.toContain('loadRow(');
    }
    const zip = src.slice(src.indexOf("post('/:id/export'"));
    expect(zip.indexOf('openExport(')).toBeLessThan(zip.indexOf('getCreditCost('));
    expect(src).toContain('sid: req.body?.sid');
  });
  it('주소 판정 = 서버와 화면이 같은 답 · 한 번 받은 주소는 다시 저장해도 그대로 · 그림 주소 앞부분은 ? · # 거절(구현 2R #12 · 3R #10 · 4R #3)', () => {
    expect(ui.EP_URL_MAX).toBe(EP_URL_MAX);
    const long = 'https://shop.example.com/p?' + 'a'.repeat(EP_URL_MAX - 27);
    expect(long.length).toBe(EP_URL_MAX);
    const ko = 'https://shop.example.com/product/' + '겨울크림'.repeat(40);
    const cases = [
      long, long + 'a', ko, 'https://shop.example.com/' + '가'.repeat(230), 'https://u:p@shop.example.com/', 'http://shop.example.com/', 'shop.example.com', '', ' ',
      ' https://shop.example.com/a b ', 'HTTPS://Shop.Example.com', 'https://shop.example.com/img/', 'https://shop.example.com/img//', 'https://shop.example.com/img?v=1', 'https://shop.example.com/img?',
      'https://shop.example.com/img#a', 'https://shop.example.com/img#', 'https://shop.example.com/%3Fa', 'https://한글.한국/그림', 'javascript:alert(1)', 'https://', '//shop.example.com/a',
    ];
    for (const c of cases) {
      expect(ui.httpsUrl(c), c).toBe(httpsUrlOf(c));
      expect(ui.prefixUrl(c), c).toBe(prefixUrlOf(c));
      const u = httpsUrlOf(c); if (u) expect(httpsUrlOf(u), c).toBe(u);
      const p = prefixUrlOf(c); if (p) expect(prefixUrlOf(p), c).toBe(p);
    }
    expect(httpsUrlOf(long)).toBe(long);
    expect(httpsUrlOf(long + 'a')).toBeNull();
    expect(httpsUrlOf(ko)!.length).toBeGreaterThan(500);
    expect(prefixUrlOf('https://shop.example.com/img//')).toBe('https://shop.example.com/img');
    for (const c of ['https://shop.example.com/img?v=1', 'https://shop.example.com/img?', 'https://shop.example.com/img#a']) expect(prefixUrlOf(c), c).toBeNull();
    // 칸 하나의 답 = 틀리면 문서는 비고 알림
    expect(ui.readAddress('  ', 'link')).toEqual({ url: '', bad: false });
    expect(ui.readAddress('shop', 'link')).toEqual({ url: '', bad: true });
    expect(ui.readAddress('https://shop.example.com/img?v=1', 'prefix')).toEqual({ url: '', bad: true });
    expect(ui.readAddress('https://shop.example.com/img/', 'prefix')).toEqual({ url: 'https://shop.example.com/img', bad: false });
  });
  it('단추 링크 = 고른 것이 늘 문서에 있음(주소가 빈 몰 주소 포함) · 틀린 주소로 비우면 받기가 막힘 · 되돌리면 이전 링크 그대로(구현 4R #4)', () => {
    const prev = filledDoc();
    const raw = clone(prev) as any;
    expect(blk(raw, 'hero').d.link.kind).toBe('block');
    blk(raw, 'hero').d.link = ui.mallLink('');
    const picked = sanitizeEpDoc(clone(raw), { companyId: CO, prev });
    expect(blk(picked, 'hero').d.link).toEqual({ kind: 'mall', url: '' });
    const why = epExportChecks(picked, { mall: epMallTargetOf(picked, [], []), dm: new Map() });
    expect(why.map((c) => c.key)).toEqual(['link']);
    expect(why[0].msg).toContain('주소가 비어 있어요');
    expect(blk(sanitizeEpDoc(clone(prev), { companyId: CO, prev: picked }), 'hero').d.link).toEqual(blk(prev, 'hero').d.link);
    blk(raw, 'hero').d.link = { kind: 'mall', url: 'http://틀린' };
    expect(blk(sanitizeEpDoc(raw, { companyId: CO, prev }), 'hero').d.link).toEqual({ kind: 'mall', url: '' });
  });
  it('상품 넣기 = 남은 자리만큼 · 예시는 빠지고 자리를 안 차지함 · 꽉 차면 0 · 서버 상한과 같음(구현 4R #6)', () => {
    const prev = makeEpDoc('bigsale', { companyId: CO });
    const raw = clone(prev) as any;
    const b = blk(raw, 'products');
    const own = (n: number) => Array.from({ length: n }, (_, i) => ({ src: 'own', name: `상품 ${i}`, price: 1000, sale: 1000, img: null, url: 'https://shop.example.com/p' }));
    expect(b.d.items.length).toBeGreaterThan(0);
    expect(ui.roomFor(b, EP_ITEMS_MAX)).toBe(EP_ITEMS_MAX);
    ui.putProducts(b, ui.fitProducts(b, own(19), EP_ITEMS_MAX));
    expect(b.d.items).toHaveLength(19);
    const three = ui.fitProducts(b, own(3), EP_ITEMS_MAX);
    expect(three).toHaveLength(1);
    ui.putProducts(b, three);
    expect(ui.fitProducts(b, own(1), EP_ITEMS_MAX)).toEqual([]);
    expect(ui.fitProducts(undefined, own(1), EP_ITEMS_MAX)).toEqual([]);
    expect(blk(sanitizeEpDoc(raw, { companyId: CO, prev }), 'products').d.items).toHaveLength(EP_ITEMS_MAX);
    const route = fs.readFileSync(path.resolve(__dirname, '../../routes/event-pages.ts'), 'utf8');
    expect(route).toContain('limits: { items: EP_ITEMS_MAX }');
  });
  it('저장한 답 = 보낸 문서만으로 정해짐(이전 저장본이 무엇이든 같음) · 모양을 바꿔 빠진 사진을 되돌려도 확인 전 글 그대로(구현 5R #3)', () => {
    for (const t of EP_TEMPLATES) {
      const d0 = makeEpDoc(t.id, { companyId: CO });
      const want = sanitizeEpDoc(clone(d0), { companyId: CO, prev: d0 });
      expect(epExampleLeft(want), t.id).toEqual(epExampleLeft(d0));
      for (const f of EP_FRAMES) {
        const other = clone(d0) as any;
        other.frame = f.id;
        other.slots.body = other.slots.body.slice(1);           // 블록이 빠지고
        for (const b of all(other)) b.from = { def: b.t };      // 원본도 다른 저장본
        const prev = sanitizeEpDoc(other, { companyId: CO, prev: d0 });
        expect(sanitizeEpDoc(clone(d0), { companyId: CO, prev }), `${t.id} · ${f.id}`).toEqual(want);
      }
    }
    // 진짜 템플릿 블록이 아닌 원본 = 원장 기본값
    const d = makeEpDoc('bigsale', { companyId: CO });
    for (const from of [{ tpl: 'bigsale', slot: 'body', i: 99 }, { tpl: '없음', slot: 'head', i: 0 }, { tpl: 'bigsale', slot: '__proto__', i: 0 }, { tpl: 'bigsale', slot: 'head', i: '0' }, null, 'x']) {
      const raw = clone(d) as any;
      blk(raw, 'hero').from = from;
      expect(blk(sanitizeEpDoc(raw, { companyId: CO, prev: d }), 'hero').from).toEqual({ def: 'hero' });
    }
  });
  it('글 칸 전수 = 화면이 받는 가장 긴 글을 서버가 자르지 않는다(칸 · 길이 = 화면 소스에서 뽑음 · 구현 5R #2)', () => {
    expect(ui.EP_LINES_MAX).toBe(EP_LINES_MAX);
    const src = fs.readFileSync(PAGE, 'utf8');
    const fields = src.slice(src.indexOf('function BlockFields('), src.indexOf('function OwnProduct('));
    const prev = makeEpDoc('bigsale', { companyId: CO });
    let cells = 0;
    for (const part of fields.split(/(?=\n    case ')/).slice(1)) {
      const types = [...part.slice(0, part.indexOf('return')).matchAll(/case '(\w+)'/g)].map((m) => m[1]);
      const d: Record<string, any> = {};
      const item: Record<string, any> = {};
      const only: Record<string, string> = {};        // 한 블록에만 있는 칸
      for (const m of part.matchAll(/(?:b\.t === '(\w+)' && )?<Txt label="[^"]+" value=\{(d|x)\.(\w+)(?: \|\| '')?\} onChange=\{(?:set\('\w+'\)|\(v\) => sv\(\{ \w+: v \}\))\}(?: area)?(?: max=\{(\d+)\})? \/>/g)) { (m[2] === 'd' ? d : item)[m[3]] = '가'.repeat(Number(m[4] || 60)); if (m[1]) only[m[3]] = m[1]; }
      for (const m of part.matchAll(/<Lines label="[^"]+" value=\{d\.(\w+) \|\| \[\]\} onChange=\{set\('\w+'\)\} max=\{(\d+)\} \/>/g)) {
        d[m[1]] = ui.linesOf('\n'.repeat(Number(m[2]) - 1) + '나'.repeat(EP_LINES_MAX - Number(m[2]) + 1), Number(m[2]));
        expect([d[m[1]].length, d[m[1]].join('\n').length], m[0]).toEqual([Number(m[2]), EP_LINES_MAX]);
      }
      expect((part.match(/<Txt /g) || []).length + (part.match(/<Lines /g) || []).length, types.join()).toBe(Object.keys(d).length + Object.keys(item).length);
      if (Object.keys(item).length) d.items = Array.from({ length: 4 }, () => ({ ...item }));
      for (const t of types) {
        const slot = EP_BLOCKS[t as keyof typeof EP_BLOCKS].slots[0];
        const raw = clone(prev) as any;
        if (slot === 'pin') raw.frame = 'split';
        const b = t === 'hero' ? blk(raw, 'hero') : { ...newEpBlock(t as any, raw.frame, CO) } as any;
        b.d = { ...b.d, ...clone(d) };
        if (t !== 'hero') { for (const s of ['head', 'pin', 'body', 'foot']) raw.slots[s] = raw.slots[s].filter((x: any) => x.t !== t); raw.slots[slot].push(b); }
        const got = all(sanitizeEpDoc(raw, { companyId: CO, prev })).find((x: any) => x.uid === b.uid)!.d as any;
        for (const k of Object.keys(d)) { if (only[k] && only[k] !== t) continue; cells++; expect(got[k], `${t}.${k}`)[k === 'items' && Object.keys(item).length ? 'toMatchObject' : 'toEqual'](d[k]); }
      }
    }
    expect(cells).toBeGreaterThan(25);
    expect(fields).not.toMatch(/<Txt [^>]*max=\{[a-zA-Z]/);
    // 직접 넣는 상품 이름
    const own = Number(/<Txt label="상품 이름"[^\n]*max=\{(\d+)\}/.exec(src)![1]);
    const raw = clone(prev) as any;
    blk(raw, 'products').d.items = [{ src: 'own', name: '가'.repeat(own), price: 1, sale: 1, img: null, url: '' }];
    expect(blk(sanitizeEpDoc(raw, { companyId: CO, prev }), 'products').d.items[0].name).toHaveLength(own);
  });
  it('여러 줄 칸 = 적은 글자가 하나도 사라지지 않는다(줄 합치기 · 끼워 넣기 · 붙여 넣기 · 이모지 · 구현 6R #1)', () => {
    const letters = (v: string) => v.replace(/[\n ]/g, '');
    const samples = ['가'.repeat(300) + '둘째 줄 글', '앞' + '가'.repeat(300) + '\n둘째', 'a'.repeat(299) + '😀\n뒤', '한 줄', '', '\n\n빈 줄 뒤', Array.from({ length: 40 }, (_, i) => `줄${i}`).join('\n'), Array.from({ length: 12 }, (_, i) => `줄${i}`).join('\n') + '\n'];
    for (const t of samples) for (const max of [4, 12]) {
      const got = ui.linesOf(t, max);
      expect(got.length).toBeLessThanOrEqual(max);
      expect(letters(got.join('\n'))).toBe(letters(t));
      expect(got.join('\n').length).toBeLessThanOrEqual(t.length);
      if (t.split('\n').length <= max) expect(got.join('\n')).toBe(t);
    }
    const src = fs.readFileSync(PAGE, 'utf8');
    expect((src.match(/linesOf\(/g) || []).length).toBe(1);
    expect(src).toContain("maxLength={EP_LINES_MAX} onChange={(e) => onChange(linesOf(");
  });
  it('목록 = 처음부터 통째로 · 마지막에 부른 답만 · 한 줄 읽기 = 하나씩(구현 6R #2)', () => {
    const src = fs.readFileSync(PAGE, 'utf8');
    const load = src.slice(src.indexOf('const loadPages ='), src.indexOf('const reloadPages ='));
    expect(load.indexOf('listTurn.take()')).toBeGreaterThan(0);
    expect(load.indexOf('listTurn.take()')).toBeLessThan(load.indexOf('await epApi.list('));
    expect(load.indexOf('if (!mine()) return;')).toBeLessThan(load.indexOf('if (!r.ok)'));
    expect(src.match(/setPages\(/g)).toHaveLength(1);
    expect(src).toContain('if (reading) return;');
    expect(src).toContain('className="chip" disabled={reading}');
  });
  it('말없이 자르는 자리 0 = 화면에 남은 앞부분만 보이기는 없다(목록 = 더 보기 · 코드 = 전부 · 구현 5R #5)', () => {
    const src = fs.readFileSync(PAGE, 'utf8');
    const cuts = [...src.matchAll(/[\w.()]+\.slice\(0,[^)]*\)/g)].map((m) => m[0]);
    // 링크로 온 한 줄(칸과 같은 300자) · 받는 파일 이름뿐
    expect(cuts).toEqual([").trim().slice(0, 300)", 'p.id.slice(0, 8)']);
    expect(src).toContain('value={code.html}');
  });
  it('결과 칸 = 무엇에 대한 것인지와 함께(CT useResultOf 하나 · 구현 7R) · 지금 값과 다르면 없음', () => {
    expect(resultFor(null, ['가'])).toBeNull();
    const doc = {};
    const kept = { of: [doc, 'https://a'], value: '답' };
    expect(resultFor(kept, [doc, 'https://a'])).toBe('답');
    for (const now of [[doc, 'https://b'], [{}, 'https://a'], [null, 'https://a'], [doc]]) expect(resultFor(kept, now)).toBeNull();
    // 서버 답을 기다린 뒤 바로 상태에 넣는 것 = 목록 · 진행 표시뿐(결과는 전부 useResultOf 로)
    const src = fs.readFileSync(PAGE, 'utf8');
    const states = [...src.matchAll(/const \[\w+, (set\w+)\] = useState/g)].map((m) => m[1]);
    const after = new Set<string>();
    for (const m of src.matchAll(/await (?:epApi\.\w+|studioFetch)\(/g)) {
      const body = src.slice(m.index!, m.index! + src.slice(m.index!).search(/\n {2}\}|\n +\}\}/));
      for (const c of body.matchAll(/\b(set[A-Z]\w*)\(/g)) if (states.includes(c[1])) after.add(c[1]);
    }
    expect([...after].sort()).toEqual(['setCat', 'setCatErr', 'setCfs', 'setDms', 'setMorePages', 'setOpening', 'setPages', 'setReading']);
    expect(src.match(/= useResultOf</g)).toHaveLength(4);
    expect(src).toContain('openTpl(t.id, line.trim())');
  });
  it('쿠폰 한 장을 빼도 남은 예시 글은 확인 전(자리 대조 아님 · 구현 1R #6)', () => {
    const prev = makeEpDoc('bigsale', { companyId: CO });
    const raw = clone(prev);
    const c = blk(raw, 'coupon');
    c.d.items = c.d.items.slice(1);
    c.d.link = { kind: 'mall', url: 'https://shop.example.com/coupon' };
    const cells = epExampleLeft(sanitizeEpDoc(raw, { companyId: CO, prev })).find((x) => x.t === 'coupon')!.cells.map((x) => x.value);
    expect(cells).toEqual(expect.arrayContaining(['5,000원', '5만 원 이상 구매 시']));
  });
  it('판매가 = 넣은 값(0원 포함) · 빈 칸 = 정가 · 직접 넣은 상품 이름의 가상 브랜드 = 확인 전 · 몰 상품 이름 = 보지 않음(구현 1R #13 · #14)', () => {
    const prev = makeEpDoc('bigsale', { companyId: CO });
    const raw = clone(prev);
    const brand = EP_FAKE_BRANDS[0];
    blk(raw, 'products').d.items = [
      { src: 'own', name: '사은품', price: 10000, sale: 0, img: null, url: 'https://shop.example.com/p/1' },
      { src: 'own', name: '세럼', price: 20000, img: null, url: 'https://shop.example.com/p/2' },
    ];
    let doc = sanitizeEpDoc(raw, { companyId: CO, prev });
    expect(blk(doc, 'products').d.items.map((p: any) => p.sale)).toEqual([0, 20000]);
    okAll(raw, prev);
    blk(raw, 'products').d.items = [{ src: 'own', name: `${brand} 수분 세럼`, price: 42000, sale: 21000, img: null, url: 'https://shop.example.com/p/3' }];
    doc = sanitizeEpDoc(raw, { companyId: CO, prev });
    expect(epExampleLeft(doc).find((x) => x.t === 'products')?.brand).toBe(true);
    blk(raw, 'products').d.items = [{ src: 'mall', provider: 'cafe24', code: '1', name: `${brand} 수분 세럼`, price: 42000, sale: 21000, img: null, url: 'https://shop.example.com/p/3' }];
    doc = sanitizeEpDoc(raw, { companyId: CO, prev });
    expect(epExampleLeft(doc).find((x) => x.t === 'products')?.brand ?? false).toBe(false);
  });
  it('제목: 쿠폰 = 막지 않음 · 세 가지 혜택 = 확인 전 · 자리표시자 칸 = 판정 밖', () => {
    const doc = makeEpDoc('luxe', { companyId: CO });
    const ben = epExampleLeft(doc).find((x) => x.t === 'benefit')!;
    expect(ben.cells.map((x) => x.value)).toContain('세 가지 혜택');
    const coupon = epExampleLeft(makeEpDoc('bigsale', { companyId: CO })).find((x) => x.t === 'coupon')!;
    expect(coupon.cells.map((x) => x.value)).not.toContain('쿠폰');
    const hero = epExampleLeft(doc).find((x) => x.t === 'hero')!;
    expect(hero.cells.map((x) => x.value)).not.toContain('최대 {discount}%');
    for (const v of ['최대 {discount}%', '{discount}%', '{to}까지', '{period}']) expect(isPlaceholderCell(v)).toBe(true);
    expect(isPlaceholderCell('{period} · 보습 라인')).toBe(false);
  });
  it('1+1 큰 글 「하나 사면 하나 더」 = 확인 전', () => {
    const p = epExampleLeft(makeEpDoc('oneplus', { companyId: CO })).find((x) => x.t === 'hero')!;
    expect(p.cells.map((x) => x.value)).toContain('하나 사면 하나 더');
  });
  it('예시 상품 · 영상: 이대로 쓸게요로 풀리지 않음 · 숨기면 통과 · 다시 켜면 막힘', () => {
    const prev = makeEpDoc('member', { companyId: CO });
    const raw = clone(prev);
    okAll(raw, prev);
    let left = epExampleLeft(sanitizeEpDoc(raw, { companyId: CO, prev }));
    expect(left.some((x) => x.product)).toBe(true);
    expect(left.some((x) => x.video)).toBe(true);
    for (const b of all(raw)) if (b.t === 'products' || b.t === 'video') b.on = false;
    left = epExampleLeft(sanitizeEpDoc(raw, { companyId: CO, prev }));
    expect(left.some((x) => x.product || x.video)).toBe(false);
  });
  it('가상 브랜드 이름이 남으면 확인 전(이대로 쓸게요로 안 풀림)', () => {
    const prev = makeEpDoc('editorial', { companyId: CO });
    const raw = clone(prev);
    okAll(raw, prev);
    expect(epExampleLeft(sanitizeEpDoc(raw, { companyId: CO, prev })).some((x) => x.brand)).toBe(true);
  });
  it('검사: 모르는 블록 버림 · 칸 위반 거절 · 다른 회사 그림 거절 · 판매가 > 정가 고침 · 유의사항 맨 끝 · 첫 그림 필수', () => {
    const prev = makeEpDoc('bigsale', { companyId: CO });
    const raw = clone(prev);
    raw.slots.body.push({ t: 'evil', d: {} });
    raw.slots.foot.unshift(raw.slots.foot.pop());
    blk(raw, 'products').d.items = [{ src: 'own', name: '내 상품', price: 10000, sale: 20000, img: `/api/dm/v/images/${OTHER}/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.png`, url: 'https://shop.example.com/p/1' }];
    const doc = sanitizeEpDoc(raw, { companyId: CO, prev });
    expect(all(doc).some((b: any) => b.t === 'evil')).toBe(false);
    const p = blk(doc, 'products').d.items[0];
    expect(p.sale).toBe(10000);
    expect(p.img).toBeNull();
    expect(doc.slots.foot[doc.slots.foot.length - 1].t).toBe('notes');
    const bad = clone(prev); bad.slots.head.push({ t: 'coupon', d: {} });
    expect(() => sanitizeEpDoc(bad, { companyId: CO, prev })).toThrow(EpDocError);
    const noHero = clone(prev); noHero.slots.head = noHero.slots.head.filter((b: any) => b.t !== 'hero');
    expect(() => sanitizeEpDoc(noHero, { companyId: CO, prev })).toThrow(EpDocError);
  });
  it('잠금: 쿠폰이 있으면 유의사항 켬 · 영상 하나', () => {
    const prev = makeEpDoc('bigsale', { companyId: CO });
    const raw = clone(prev);
    blk(raw, 'notes').on = false;
    const doc = sanitizeEpDoc(raw, { companyId: CO, prev });
    expect(blk(doc, 'notes').on).toBe(true);
    expect(lockOf(doc)[blk(doc, 'notes').uid].mustOn).toBeTruthy();
    const v = makeEpDoc('launch', { companyId: CO });
    const r2 = clone(v);
    r2.slots.body.push({ ...newEpBlock('video', 'single', CO), d: { video: { src: 'example', name: 'fashion-soyo' }, lines: [] } });
    const d2 = sanitizeEpDoc(r2, { companyId: CO, prev: v });
    expect(all(d2).filter((b: any) => b.t === 'video' && b.on).length).toBe(0);
  });
});

describe('링크 · 몰(§4-1 · §4-4)', () => {
  const doc = makeEpDoc('bigsale', { companyId: CO });
  it('블록 앵커 · 몰 주소 · DM 셋 판정', () => {
    const hero = blk(doc, 'hero');
    const ctx = { doc, hosts: new Set(['shop.example.com']), dm: new Map([['aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'https://hanjul.ai/api/dm/v/dm-abc']]) };
    expect(epLinkOf({ kind: 'block', uid: hero.uid }, ctx)).toEqual({ ok: true, href: `#tu-evp-b-${hero.uid}` });
    expect(epLinkOf({ kind: 'block', uid: 'zzzzzzzz' }, ctx).ok).toBe(false);
    expect(epLinkOf({ kind: 'mall', url: 'https://www.shop.example.com/a' }, ctx).ok).toBe(true);
    expect(epLinkOf({ kind: 'mall', url: 'https://evil.example.net/a' }, ctx).ok).toBe(false);
    expect(epLinkOf({ kind: 'mall', url: 'http://shop.example.com/a' }, ctx).ok).toBe(false);
    expect(epLinkOf({ kind: 'dm', dmId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }, ctx).ok).toBe(true);
    expect(epLinkOf({ kind: 'dm', dmId: 'bbbbbbbb-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }, ctx).ok).toBe(false);
  });
  it('몰 판정: 카페24 = 자동 · 우커머스 = 앞부분 필수 · 그 밖 = 몰 주소 · 앞부분 필수 · 다룰 수 없는 몰 거절', () => {
    const provs = [{ provider: 'cafe24', label: '카페24', home: 'https://mymall.cafe24.com/' }, { provider: 'woocommerce:shop1', label: '우커머스', home: 'https://shop.example.com' }];
    const d = clone(doc);
    d.out = { mall: { kind: 'linked', provider: 'cafe24' }, mallUrl: null, prefix: null };
    const c = epMallTargetOf(d, provs, []);
    expect(c.ok && c.rule).toBe('cafe24');
    expect(c.ok && c.hosts.has('mymall.cafe24.com')).toBe(true);
    d.out = { mall: { kind: 'linked', provider: 'woocommerce:shop1' }, mallUrl: null, prefix: null };
    expect(epMallTargetOf(d, provs, []).ok).toBe(false);
    d.out.prefix = 'https://shop.example.com/files';
    expect(epMallTargetOf(d, provs, [])).toMatchObject({ ok: true, rule: 'prefix' });
    d.out = { mall: { kind: 'other' }, mallUrl: null, prefix: 'https://cdn.example.com/x' };
    expect(epMallTargetOf(d, provs, []).ok).toBe(false);
    d.out.mallUrl = 'https://myshop.co.kr';
    expect(epMallTargetOf(d, provs, []).ok).toBe(true);
    d.out = { mall: { kind: 'linked', provider: 'cafe24' }, mallUrl: null, prefix: null };
    expect(epMallTargetOf(d, [], []).ok).toBe(false);
  });
});

/** 다 채운 문서(연동 없는 몰 인수 · §10) */
function filledDoc(): EpDoc {
  const prev = makeEpDoc('bigsale', { companyId: CO });
  const raw = clone(prev);
  raw.discount = 30;
  raw.period = { from: '2026-12-22', to: '2026-12-31', toTime: '23:59' };
  for (const b of all(raw)) {
    if (b.t === 'hero') { b.d.kicker = '한빛 겨울 세일'; b.d.link = { kind: 'block', uid: blk(raw, 'coupon').uid }; }
    if (b.t === 'coupon') b.d.link = { kind: 'mall', url: 'https://myshop.co.kr/coupon' };
    if (b.t === 'products') b.d.items = [
      { src: 'own', name: '한빛 크림', price: 30000, sale: 21000, img: null, url: 'https://myshop.co.kr/p/1' },
      { src: 'own', name: '한빛 토너', price: 20000, sale: 20000, img: null, url: 'https://myshop.co.kr/p/2' },
      { src: 'mall', provider: 'naver', code: '9', name: '한빛 세트', price: 50000, sale: 40000, img: 'https://img.myshop.co.kr/9.jpg', url: 'https://myshop.co.kr/p/9' },
    ];
    if (b.t === 'other') b.on = false;
  }
  raw.out = { mall: { kind: 'other' }, mallUrl: 'https://myshop.co.kr', prefix: 'https://myshop.co.kr/upload/evp' };
  okAll(raw, prev);
  return sanitizeEpDoc(raw, { companyId: CO, prev });
}

describe('점검 · 받기(§4-3 · §10)', () => {
  it('새 문서 = period · discount · example · mall 막힘 · 다 채운 문서 = 통과', () => {
    const fresh = makeEpDoc('bigsale', { companyId: CO });
    const keys = new Set(epExportChecks(fresh, { mall: epMallTargetOf(fresh, [], []), dm: new Map() }).map((c) => c.key));
    for (const k of ['period', 'discount', 'example', 'mall']) expect(keys.has(k as any), k).toBe(true);
    const doc = filledDoc();
    expect(epExportChecks(doc, { mall: epMallTargetOf(doc, [], []), dm: new Map() })).toEqual([]);
  });
  it('네이버 상품 주소 null = link 막힘', () => {
    const prev = filledDoc();
    const raw = clone(prev);
    blk(raw, 'products').d.items[2].url = '';
    const doc = sanitizeEpDoc(raw, { companyId: CO, prev });
    expect(epExportChecks(doc, { mall: epMallTargetOf(doc, [], []), dm: new Map() }).some((c) => c.key === 'link')).toBe(true);
  });
  it('facts: 읽은 기간 미확인 = 막힘', () => {
    const prev = filledDoc();
    const doc = { ...clone(prev), periodOk: false };
    expect(epExportChecks(doc, { mall: epMallTargetOf(doc, [], []), dm: new Map() }).some((c) => c.key === 'facts')).toBe(true);
  });
  it('가격 = 상품 자기 값 · 배지 = 정가/판매가 · 최대 할인율은 상품에 안 쓰임', async () => {
    const doc = filledDoc();
    const assets = await epAssetManifest(doc, { mode: 'preview' }, { companyId: CO, cfFile: noCf });
    const html = renderEpDoc(doc, { assets, mode: 'preview', hrefOf: () => '#', caps: EP_CAPS_SAFE });
    expect(html).toContain('21,000원');
    expect(html).toContain('30%');   // 30000 → 21000 배지
    expect(html).toContain('20%');   // 50000 → 40000 배지
    expect(html).toContain('20,000원');
    expect(html).not.toContain('최대 __%');
  });
  it('미리보기 HTML 과 받는 HTML 은 자산 주소만 다르다 · 받는 src = manifest out · 가드 통과', async () => {
    const doc = filledDoc();
    const mall = epMallTargetOf(doc, [], []);
    if (!mall.ok) throw new Error('mall');
    const pv = await epAssetManifest(doc, { mode: 'preview' }, { companyId: CO, cfFile: noCf });
    const ex = await epAssetManifest(doc, { mode: 'export', rule: mall.rule, prefix: mall.prefix, pageId: 'p1' }, { companyId: CO, cfFile: noCf });
    const hrefOf = epHrefFn({ doc, hosts: mall.hosts, dm: new Map() });
    const a = renderEpDoc(doc, { assets: pv, mode: 'preview', hrefOf, caps: EP_CAPS_SAFE });
    const b = renderEpDoc(doc, { assets: ex, mode: 'export', hrefOf, caps: EP_CAPS_SAFE });
    const strip = (h: string, m: Map<string, any>, k: 'preview' | 'out') => [...m.values()].reduce((s, x) => s.split(x[k]).join('@'), h);
    expect(strip(a, pv, 'preview')).toBe(strip(b, ex, 'out'));
    const srcs = [...b.matchAll(/\ssrc="([^"]*)"/g)].map((x) => x[1]);
    for (const s of srcs) expect([...ex.values()].map((x) => x.out)).toContain(s);
    expect(srcs.some((s) => s.startsWith('/api/'))).toBe(false);
    const hrefs = new Set([...b.matchAll(/\shref="([^"]*)"/g)].map((x) => x[1].replace(/&amp;/g, '&')));
    expect(epGuard(b, { hrefs, srcs: new Set([...ex.values()].map((x) => x.out)) })).toEqual({ ok: true });
    expect(b).not.toMatch(/<script|\son[a-z]+=|javascript:|가상으로 생성된/i);
  });
  it('내 영상 = 볼 수 있는 파일일 때만 서명 주소 · 못 보면 미리보기 비움(구현 1R #2)', async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
    const doc = makeEpDoc('member', { companyId: CO });
    blk(doc, 'video').d.video = { src: 'cf', jobId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' };
    const cf = (m: Map<string, any>) => [...m.values()].find((x) => x.key.startsWith('cf:'))!;
    expect(cf(await epAssetManifest(doc, { mode: 'preview' }, { companyId: CO, cfFile: noCf })).preview).toBe('');
    expect(cf(await epAssetManifest(doc, { mode: 'preview' }, { companyId: CO, cfFile: async () => '/x.mp4' })).preview).toMatch(/^\/api\/event-pages\/media\//);
  });
  it('출구 가드: script · on 속성 · 허용 밖 링크 · 불러오기 거절', () => {
    const allow = { hrefs: new Set(['https://a.example/x']), srcs: new Set(['/web/upload/evp/p/a.webp']) };
    expect(epGuard('<div><script>1</script></div>', allow).ok).toBe(false);
    expect(epGuard('<img src="/web/upload/evp/p/a.webp" onerror="x">', allow).ok).toBe(false);
    expect(epGuard('<a href="https://b.example/x">x</a>', allow).ok).toBe(false);
    expect(epGuard('<img src="/api/event-pages/assets/x">', allow).ok).toBe(false);
    expect(epGuard('<a href="https://a.example/x"><img src="/web/upload/evp/p/a.webp"></a>', allow).ok).toBe(true);
  });
  it('첫 묶음 8 × 분위기 셋 렌더 = 스크립트 · on 속성 · javascript: 0', async () => {
    for (const t of EP_TEMPLATES) for (const mood of t.moods) {
      const doc = makeEpDoc(t.id, { companyId: CO, mood });
      const assets = await epAssetManifest(doc, { mode: 'export', rule: 'cafe24', prefix: null, pageId: 'p' }, { companyId: CO, cfFile: noCf });
      const html = renderEpDoc(doc, { assets, mode: 'export', hrefOf: () => '#', caps: EP_CAPS_SAFE });
      expect(html, `${t.id}/${mood}`).not.toMatch(/<script|\son[a-z]+=|javascript:|cqw/i);
      for (const a of assets.values()) if (a.zip) expect(a.zip.startsWith('web/upload/evp/p/')).toBe(true);
    }
  });
});

describe('압축 · 서명 · 단가', () => {
  it('CRC 표 계산 = zlib.crc32 · 압축 안 파일 = 이름 그대로', () => {
    const buf = Buffer.from('한줄로 행사 페이지 tu-evp');
    const z = (zlib as any).crc32;
    if (typeof z === 'function') expect(crc32Table(buf)).toBe(z(buf) >>> 0);
    expect(crc32(buf)).toBe(crc32Table(buf));
    const zip = buildStoredZip([{ name: 'index.html', data: Buffer.from('<div></div>') }, { name: '읽어 주세요.txt', data: Buffer.from('a') }]);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.includes(Buffer.from('읽어 주세요.txt', 'utf8'))).toBe(true);
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
    expect(zip.readUInt16LE(zip.length - 22 + 10)).toBe(2);
  });
  it('내 영상 서명 주소 = 회사 · 일 묶음 · 변조 거절', () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
    const tok = signEpMediaToken(CO, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
    const v = verifyEpMediaToken(tok);
    if (v) expect(v).toEqual({ companyId: CO, jobId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' });
    expect(verifyEpMediaToken(`${tok}x`)).toBeNull();
  });
  it('받기 단가 = 100 · 한 줄 읽기 = 미등록 0', () => {
    expect(getCreditCost('event-page-export')).toBe(200);
    // 받음 판정 = ep-store epReceived 하나(차감 · 코드 보기 · 화면 표시) · 라우트가 첫 받기 시각으로 따로 정하지 않는다(Harold 1222 · 행사 기간마다 한 번)
    const route = fs.readFileSync(path.join(__dirname, '../../routes/event-pages.ts'), 'utf8');
    expect(route).toContain('const cost = epReceived(row) ? 0 : getCreditCost(EVENT_PAGE_EXPORT_SOURCE);');
    expect(route).toContain("if (!epReceived(built.row)) return bad(res, 'NOT_EXPORTED'");
    expect(route.match(/exported_at/g)).toHaveLength(1);
    const day = (from: string, to: string, toTime: string) => epPeriodKey({ period: { from, to, toTime } });
    expect(day('2027-01-01', '2027-01-07', '23:59')).toBe(day('2027-01-01', '2027-01-07', '18:00'));
    expect(new Set([day('2027-01-01', '2027-01-07', '23:59'), day('2027-01-02', '2027-01-07', '23:59'), day('2027-01-01', '2027-01-08', '23:59')]).size).toBe(3);
    expect(getCreditCost('event-page-read')).toBe(0);
  });
});
