/**
 * ★ 2026-12-02 시연 회사 업종 프로필(설계서 docs/2026-10-09-demo-company-design.md §9-2)
 *
 * ① 뷰티(기본) 프로필의 생성 결과는 프로필 축을 넣기 전과 글자 하나 다르지 않다(hanjulai 시연 회사 · 인비토 합성 회사 = 동작 변화 0).
 *    아래 지문은 축을 넣기 전 코드(커밋 f64d652c)로 뽑아 고정한 값이다.
 * ② 피부과 프로필 = 도달 불가 번호만 · 피부과 시술 · 지점만 · 결정적 · 뷰티와 섞이지 않는다.
 * ③ 매일 워커는 회사 코드로 프로필을 골라 그 업종 줄만 싱크 경로로 보낸다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';

const DERMA_CO = '11111111-1111-4111-8111-111111111111';
const BEAUTY_CO = '22222222-2222-4222-8222-222222222222';
const S = vi.hoisted(() => ({ codeOf: new Map<string, string>(), keyOwner: new Map<string, string>(), posts: [] as Array<{ path: string; rows: any[] }> }));

vi.mock('../../config/database', () => {
  const query = vi.fn(async (sql: string, params: any[] = []) => {
    if (/SELECT id FROM companies WHERE api_key = \$1/.test(sql)) {
      const id = S.keyOwner.get(String(params[0]));
      return { rows: id ? [{ id }] : [] };
    }
    if (/SELECT is_demo FROM companies/.test(sql)) return { rows: [{ is_demo: true }] };
    if (/SELECT company_code FROM companies/.test(sql)) return { rows: [{ company_code: S.codeOf.get(String(params[0])) ?? null }] };
    return { rows: [] };
  });
  return { query, pool: { connect: vi.fn(), query }, default: { query } };
});

import {
  buildSeedData, buildDailyBatch, expectedSeedPurchaseCount, demoIdentity, demoTimeline, pushDemoDaily,
  DEMO_BEAUTY, DEMO_DERMA, DEMO_PROFILES, DEMO_PRODUCTS, SYNTHETIC_PHONE_PATTERN, demoProfileOfCompany,
} from '../demo-data';

const sha = (v: unknown) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const addDay = (ymd: string) => new Date(Date.parse(`${ymd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

describe('뷰티(기본) 프로필 = 프로필 축 전과 같은 결과', () => {
  it('시드 · 하루치 · 고객 한 명 · 타임라인 지문이 그대로다', () => {
    expect({
      seed: sha(buildSeedData('2026-12-02')),
      seedCount: expectedSeedPurchaseCount('2026-12-02'),
      dayA: sha(buildDailyBatch('2026-10-15')),
      dayB: sha(buildDailyBatch('2026-12-02')),
      id: sha([0, 1, 2999, 3000, 36123].map((i) => demoIdentity(i))),
      tl: sha([0, 7, 2999, 3000, 36123].map((i) => demoTimeline(i))),
    }).toEqual({ seed: '3d7971b52bc767e9', seedCount: 12663, dayA: 'bb1b3d505cc6dbd0', dayB: '514a5e12c875020b', id: '32a4e91fc738c592', tl: 'd6995fccdfe10a2d' });
  });
  it('프로필을 넘겨도 같은 값이다', () => {
    expect(sha(buildSeedData('2026-12-02', DEMO_BEAUTY))).toBe('3d7971b52bc767e9');
  });
});

describe('프로필 표의 짜임', () => {
  it.each(DEMO_PROFILES.map((p) => [p.id, p] as const))('%s — 다시 받는 상품은 모두 상품표에 있고 주기가 있다', (_id, p) => {
    const codes = new Set(p.products.map((x) => x.code));
    expect(codes.size).toBe(p.products.length);
    for (const s of p.staples) {
      expect(codes.has(s.code)).toBe(true);
      expect(p.cycleDays[s.code]).toBeGreaterThanOrEqual(7);
    }
    expect(new Set(p.stores.map((s) => s.code)).size).toBe(p.stores.length);
  });
  it('회사 코드와 난수 씨앗은 프로필마다 다르다', () => {
    expect(new Set(DEMO_PROFILES.map((p) => p.companyCode)).size).toBe(DEMO_PROFILES.length);
    expect(new Set(DEMO_PROFILES.map((p) => p.seedNs)).size).toBe(DEMO_PROFILES.length);
  });
});

describe('피부과 프로필', () => {
  const seed = buildSeedData('2026-12-02', DEMO_DERMA);
  const dermaCodes = new Set(DEMO_DERMA.products.map((p) => p.code));
  const dermaStores = new Set(DEMO_DERMA.stores.map((s) => s.code));

  it('번호는 전부 도달 불가 대역이다', () => {
    const re = new RegExp(SYNTHETIC_PHONE_PATTERN);
    expect(seed.customers.length).toBeGreaterThanOrEqual(3000);
    expect(seed.customers.every((c) => re.test(c.phone))).toBe(true);
    expect(seed.purchases.every((p) => re.test(p.customer_phone))).toBe(true);
  });
  it('시술 · 지점은 피부과 표에서만 나온다(화장품 0)', () => {
    expect(seed.purchases.length).toBeGreaterThan(5000);
    expect(seed.purchases.every((p) => dermaCodes.has(p.product_code) && dermaStores.has(p.store_code))).toBe(true);
    expect(seed.customers.every((c) => dermaStores.has(c.store_code))).toBe(true);
    const beautyCodes = new Set<string>(DEMO_PRODUCTS.map((p) => p.code));
    expect([...dermaCodes].some((c) => beautyCodes.has(c))).toBe(false);
  });
  it('뷰티를 먼저 만든 뒤에도 피부과 줄에 화장품이 섞이지 않는다(프로필마다 따로 기억)', () => {
    buildSeedData('2026-12-02');
    const again = buildSeedData('2026-12-02', DEMO_DERMA);
    expect(sha(again)).toBe(sha(seed));
    expect(buildSeedData('2026-12-02').purchases.some((p) => dermaCodes.has(p.product_code))).toBe(false);
  });
  it('등급은 누적 결제 금액으로 정해진다(300만 VIP · 150만 골드 · 50만 실버 · 그 아래 일반)', () => {
    const want = (total: number) => (total >= 3_000_000 ? 'VIP' : total >= 1_500_000 ? '골드' : total >= 500_000 ? '실버' : '일반');
    expect(seed.customers.every((c) => c.grade === want(c.total_purchase_amount || 0))).toBe(true);
    const share = (g: string) => seed.customers.filter((c) => c.grade === g).length / seed.customers.length;
    expect(share('VIP')).toBeGreaterThan(0.005);
    expect(share('VIP')).toBeLessThan(0.1);
    expect(share('일반')).toBeGreaterThan(0.4);
  });
  it('맞춤 칸 = 관심 시술 · 담당 실장(그 고객 지점의 실장)', () => {
    expect(DEMO_DERMA.customFieldLabels).toEqual([{ fieldKey: 'custom_1', label: '관심 시술' }, { fieldKey: 'custom_2', label: '담당 실장' }]);
    const managersByStore = new Map<string, Set<string>>();
    for (const c of seed.customers) {
      expect(typeof c.custom_fields?.custom_1).toBe('string');
      expect(c.custom_fields?.custom_2).toMatch(/ 실장$/);
      const set = managersByStore.get(c.store_code) || new Set<string>();
      set.add(String(c.custom_fields?.custom_2));
      managersByStore.set(c.store_code, set);
    }
    const all = [...managersByStore.values()].flatMap((s) => [...s]);
    expect(new Set(all).size).toBe(all.length);   // 한 실장은 한 지점에만 있다
  });
  it('시술은 대부분 그 고객이 다니는 지점에서 받는다', () => {
    const home = new Map(seed.customers.map((c) => [c.phone, c.store_code]));
    const atHome = seed.purchases.filter((p) => home.get(p.customer_phone) === p.store_code).length;
    expect(atHome / seed.purchases.length).toBeGreaterThan(0.85);
  });
  // 워커가 시드 당일에 돌든 다음 날 처음 돌든 고객 · 구매가 빠지지도 겹쳐 늘지도 않는다(Codex 1R #2 · 재기동이 자정을 넘기는 경우).
  const phonesOf = (rows: Array<{ phone: string }>) => new Set(rows.map((c) => c.phone));
  const keysOf = (rows: Array<{ source_row_key: string }>) => new Set(rows.map((r) => r.source_row_key));
  const union = <T,>(...sets: Set<T>[]) => new Set(sets.flatMap((s) => [...s]));
  it.each(['2026-12-02', '2026-12-05'])('시드(%s) 당일 워커 = 시드에 이미 있는 줄만 다시 보낸다(새 번호 · 새 구매 키 0)', (day) => {
    const s = buildSeedData(day, DEMO_DERMA);
    const b = buildDailyBatch(day, DEMO_DERMA);
    expect(b.newCustomers.length).toBeGreaterThan(0);
    const byPhone = new Map(s.customers.map((c) => [c.phone, c]));
    for (const c of b.newCustomers) expect(byPhone.get(c.phone)).toEqual(c);   // 같은 번호 = 같은 값(덮어써도 그대로)
    const seedKeys = keysOf(s.purchases);
    expect([...b.newPurchases, ...b.buyerPurchases].every((r) => seedKeys.has(r.source_row_key))).toBe(true);
  });
  it.each(['2026-12-02', '2026-12-05'])('시드(%s) 다음 날 워커가 처음 돌아도 그날 시드와 같은 고객 · 구매가 된다(빠짐 0)', (day) => {
    const next = addDay(day);
    const s = buildSeedData(day, DEMO_DERMA);
    const b = buildDailyBatch(next, DEMO_DERMA);
    const want = buildSeedData(next, DEMO_DERMA);
    expect(b.newCustomers.some((c) => phonesOf(s.customers).has(c.phone))).toBe(false);   // 다음 날 묶음은 시드에 없는 새 번호
    expect(union(phonesOf(s.customers), phonesOf(b.newCustomers))).toEqual(phonesOf(want.customers));
    expect(union(keysOf(s.purchases), keysOf(b.newPurchases), keysOf(b.buyerPurchases))).toEqual(keysOf(want.purchases));
  });
});

describe('매일 워커 = 회사 코드로 프로필을 고른다', () => {
  beforeEach(() => {
    S.posts.length = 0;
    S.codeOf.clear();
    S.keyOwner.clear();
    S.keyOwner.set('tk_derma', DERMA_CO);
    S.keyOwner.set('tk_beauty', BEAUTY_CO);
    S.codeOf.set(DERMA_CO, DEMO_DERMA.companyCode);
    S.codeOf.set(BEAUTY_CO, 'HANJULAIDEMO');
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      const path = String(url).split('/api/sync/')[1];
      const body = JSON.parse(init.body);
      S.posts.push({ path, rows: body[path] });
      return { ok: true, status: 200, json: async () => ({ success: true, data: { failedCount: 0 } }), text: async () => '' };
    }));
  });

  it('회사 코드 → 프로필(모르는 코드 · 물려받은 이름 = 뷰티)', async () => {
    expect((await demoProfileOfCompany(DERMA_CO)).id).toBe('derma');
    expect((await demoProfileOfCompany(BEAUTY_CO)).id).toBe('beauty');
    S.codeOf.set(BEAUTY_CO, 'constructor');
    expect((await demoProfileOfCompany(BEAUTY_CO)).id).toBe('beauty');
    S.codeOf.delete(BEAUTY_CO);
    expect((await demoProfileOfCompany(BEAUTY_CO)).id).toBe('beauty');
  });

  it('피부과 시연 회사에는 피부과 줄만, 뷰티 시연 회사에는 화장품 줄만 간다', async () => {
    const now = new Date('2026-12-05T01:00:00Z');   // KST 10시
    const dermaCodes = new Set(DEMO_DERMA.products.map((p) => p.code));
    const d = await pushDemoDaily({ apiKey: 'tk_derma', apiSecret: 's' }, now);
    const dermaBuys = S.posts.filter((p) => p.path === 'purchases').flatMap((p) => p.rows);
    const dermaCustomers = S.posts.filter((p) => p.path === 'customers').flatMap((p) => p.rows);
    expect(d.purchases).toBeGreaterThan(0);
    expect(dermaBuys.length).toBe(d.purchases);
    expect(dermaBuys.every((r) => dermaCodes.has(r.product_code))).toBe(true);
    expect(dermaCustomers.length).toBeGreaterThan(0);
    expect(dermaCustomers.every((r) => r.custom_fields?.custom_1 && /^DC/.test(r.store_code))).toBe(true);

    S.posts.length = 0;
    const b = await pushDemoDaily({ apiKey: 'tk_beauty', apiSecret: 's' }, now);
    const beautyBuys = S.posts.filter((p) => p.path === 'purchases').flatMap((p) => p.rows);
    expect(b.purchases).toBeGreaterThan(0);
    expect(beautyBuys.some((r) => dermaCodes.has(r.product_code))).toBe(false);
    expect(S.posts.filter((p) => p.path === 'customers').flatMap((p) => p.rows).every((r) => r.custom_fields === undefined && /^DM/.test(r.store_code))).toBe(true);
  });
});
