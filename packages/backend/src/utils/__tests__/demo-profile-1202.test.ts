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
import { join } from 'path';
import { scanSources, SCAN_TIMEOUT_MS } from './source-scan';
import { stripComments } from './helpers/producer-scan';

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

import { SETUPS, flowSteps, productSteps } from '../../../scripts/demo-setups';
import { journeyCopyIssue } from '../send-placeholder-gate';
import { smsByteLength } from '../copy-text-metrics';
import { SEGMENT_KEYS, checkSchedulePairing } from '../automarketing-segment';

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

/**
 * ★ 2026-12-03 피부과 시연 문안 다시 쓰기(Harold 「여정 문자 좀 풍성하고 성의있게 · 여정 꼴랑 두개 뭔데 · 자동마케팅 좀 풍성하게」).
 *   옛: 칸마다 두 문장(117바이트 안팎) · 시술 여정 둘 × 칸 둘 · 자동마케팅 셋. 문안 · 칸 조립은 scripts/demo-setups.ts 가 소유한다(값 + 순수 함수).
 */
describe('피부과 시연 문안 = 풍성하고 그대로 나갈 수 있는 글', () => {
  // 쓸 수 있는 변수 = 그 시연 회사 여정 편집 화면 「변수 직접 넣기 (15)」에 실제로 뜬 이름(12-03 Harold 화면) — 그 밖의 이름은 치환이 지워 빈칸으로 나간다.
  const KNOWN = new Set(['고객명', '성별', '나이', '생일', '지역', '최근구매매장', '최근구매금액', '누적구매금액', '구매횟수', '최근구매일', '브랜드', '등록매장정보', '매장명', '가입일', '고객등급']);
  const derma = SETUPS.derma;
  const flows = Object.values(derma.flow);
  const flowCopies = flows.flatMap((f) => [...f.copy, ...(f.tail || [])]);
  const productCopies = DEMO_DERMA.products.flatMap((p) => derma.product(p).copy);
  const journeyCopies = [...flowCopies, ...productCopies];
  const all = [...journeyCopies, ...derma.operators.map((o) => o.copy)];

  it('모든 글이 여정 문자 칸 판정을 통과한다(없는 변수 · 보낼 수 없는 글자 · 제목 변수 · 채울 자리 0)', () => {
    expect(all.length).toBeGreaterThan(90);   // 흐름 15 + 시술 20종 × 4 + 자동마케팅 6
    for (const c of all) {
      expect(journeyCopyIssue({ bodies: [c.body], subjects: [c.subject] }, { knownVarNames: KNOWN, cartJourney: false }), c.subject).toBeNull();
    }
  });
  it('본문 = 300바이트 이상(옛 두 문장의 두 배 반) · 1,500바이트 이하 · 고객 이름으로 시작 · 제목 = 40바이트 이하', () => {
    for (const c of all) {
      expect(smsByteLength(c.body), c.subject).toBeGreaterThanOrEqual(300);
      expect(smsByteLength(c.body), c.subject).toBeLessThanOrEqual(1500);
      expect(c.body.startsWith('%고객명%님'), c.subject).toBe(true);
      expect(smsByteLength(c.subject), c.subject).toBeGreaterThan(0);
      expect(smsByteLength(c.subject), c.subject).toBeLessThanOrEqual(40);
    }
    expect(new Set(all.map((c) => c.body)).size).toBe(all.length);   // 같은 글을 돌려 쓰지 않는다
  });
  it('금지 표현 0 — 지어낸 혜택 · 효과 단정 · 최상급 · 전후 비교(문안 규칙) · 여정 칸은 날짜 말(오늘 · 어제 · 내일)도 0', () => {
    const banned = /할인|무료|이벤트|특가|쿠폰|적립|증정|사은품|선착순|최고|최초|유일|1위|100%|완치|보장|확실|전후|부작용이? 없/;
    for (const c of all) expect(`${c.subject}\n${c.body}`.match(banned)?.[0], c.subject).toBeUndefined();
    for (const c of journeyCopies) expect(`${c.subject}\n${c.body}`.match(/오늘|어제|내일/)?.[0], c.subject).toBeUndefined();
  });
  it('흐름 여정 다섯 = 칸 셋 이상(진단 간격 뒤에 덧붙이는 칸 포함) · 시술 여정 = 넷까지 · 칸 넷', () => {
    // 진단 간격 = 12-02 서버 실행 출력(신규 D+0 · 2 · 5 / 첫 구매 D+1 · 29 · 87 / 단골 D+3 · 24 / 휴면 D+0 · 7 / 돌아온 D+1)
    const measured: Record<string, number[]> = {
      'customer.created': [0, 2, 5], 'purchase.first': [1, 29, 87], 'cdp.purchase': [3, 24], 'customer.dormant': [0, 7], 'customer.dormant_return': [1],
    };
    for (const [ev, days] of Object.entries(measured)) {
      const steps = flowSteps(days, derma.flow[ev as keyof typeof derma.flow]);
      expect(steps.length, ev).toBeGreaterThanOrEqual(3);
      expect(steps.map((s) => s.stepOrder)).toEqual(steps.map((_, i) => i + 1));
      expect(steps.slice(0, days.length).map((s) => s.delayHours)).toEqual(days.map((d, i) => (d - (i ? days[i - 1] : 0)) * 24));   // 앞 칸 = 진단 간격 그대로
      expect(steps.slice(days.length).every((s) => (s.delayHours ?? 0) >= 24)).toBe(true);
    }
    expect(flowSteps([3, 24], derma.flow['cdp.purchase']).map((s) => s.delayHours)).toEqual([72, 504, 504]);   // 3일 · 24일 · 그 21일 뒤
    expect(derma.productMax).toBe(4);
    const laser = productSteps({ name: '레이저토닝', medianDays: 14 }, derma);
    expect(laser.map((s) => s.delayHours)).toEqual([24, 48, 264, 168]);   // 다음 날 · 사흘째 · 14일째 · 21일째
    expect(laser.every((s) => s.channel === 'lms' && s.isAd === true && s.stepType === 'message')).toBe(true);
    expect(productSteps({ name: '주름 보톡스', medianDays: 2 }, derma).map((s) => s.delayHours)).toEqual([24, 48, 24, 168]);   // 사용 기간이 짧아도 칸 순서가 뒤집히지 않는다
  });
  it('시술 계열마다 시술 뒤 주의사항이 다르다(이름의 낱말로 고른다 · 모르는 시술 = 공통)', () => {
    const first = (name: string) => derma.product({ name }).copy[0].body;
    expect(first('레이저토닝')).toContain('각질 제거');
    expect(first('피코토닝')).toBe(first('레이저토닝').replace(/레이저토닝/g, '피코토닝'));
    expect(first('사각턱 보톡스')).toContain('문지르');
    expect(first('겨드랑이 제모')).toContain('면도');
    expect(first('모공 프락셀')).toContain('딱지');
    expect(first('리쥬란 힐러')).not.toBe(first('슈링크 유니버스').replace(/슈링크 유니버스/g, '리쥬란 힐러'));
    expect(first('새 시술')).toContain('새 시술');
    expect(new Set(DEMO_DERMA.products.map((p) => first(p.name).replace(new RegExp(p.name, 'g'), ''))).size).toBeGreaterThanOrEqual(7);
  });
  it('자동마케팅 여섯 = 이름이 서로 다르고 대상 · 주기 짝이 등록 관문을 통과한다', () => {
    expect(derma.operators.length).toBe(6);
    expect(new Set(derma.operators.map((o) => o.name)).size).toBe(6);
    for (const o of derma.operators) {
      expect(SEGMENT_KEYS, o.name).toContain(o.segmentKey);
      expect(checkSchedulePairing(o.schedule, { segmentKey: o.segmentKey, segmentParams: o.segmentParams }).ok, o.name).toBe(true);
      expect(o.scheduleTime, o.name).toMatch(/^1[0-7]:00$/);
      if (o.schedule === 'weekly') expect(o.scheduleDayOfWeek, o.name).toBeGreaterThanOrEqual(1);
      if (o.schedule === 'monthly') expect(o.scheduleDayOfMonth, o.name).toBeGreaterThanOrEqual(1);
    }
    // 대상 근거가 이미 쓰이던 축과 같은 것만(등급 순서 · 마지막 구매일 · 생일 · 전체) — 새 근거가 필요한 축은 서버에서 등록이 막힐 수 있다
    expect(new Set(derma.operators.map((o) => o.segmentKey))).toEqual(new Set(['birthday', 'vip', 'recent_buyers', 'grade_up', 'went_quiet', 'all']));
  });
  it('뷰티 세팅은 옮기기 전과 같다(지문 = 옮기기 전 스크립트에서 뽑은 값 · 칸 조립도 그대로)', () => {
    const b = SETUPS.beauty;
    expect(sha([b.companyName, b.secretFile, b.flow, b.product({ name: '수분 진정 토너' }), b.operators])).toBe('fcb9c903dbb1da0b');
    expect(b.productMax).toBe(2);
    expect(productSteps({ name: '수분 진정 토너', medianDays: 45 }, b).map((s) => s.delayHours)).toEqual([1080, 168]);   // 사용 기간 그대로 · 일주일 뒤
    expect(flowSteps([0, 2, 5], b.flow['customer.created']).map((s) => [s.stepOrder, s.delayHours, s.channel, s.isAd])).toEqual([[1, 0, 'lms', true], [2, 48, 'lms', true], [3, 72, 'lms', true]]);
    expect(flowSteps([1], b.flow['purchase.first']).length).toBe(1);   // 진단 간격이 문안보다 적으면 그만큼만
  });
});

/**
 * ★ 2026-12-03 뿌리 R58(같은 함수를 불러도 입력이 다르면 두 벌) — 묶음 켜기 관문(activateJourneysInOrder)은 함께 시작되는 여정 쌍마다
 *   「고른 값」(acknowledgedOverlaps)이 있어야 켠다(2026-10-19 B-1009-5). 시연 시드 스크립트만 그 값을 넘기지 않아
 *   새 시연 회사(피부과 · 12-02 서버 실행)의 여정 7개가 하나도 켜지지 않았다(「함께 시작되는 여정 6쌍을 어떻게 할지 골라 주세요」).
 *   대상 = 소스에서 뽑은 호출부 전부(src · scripts · 관문 파일 자신 제외) — 새 호출부가 값 없이 들어오면 여기서 빨간불.
 */
describe('R58 묶음 켜기 관문을 부르는 곳은 전부 함께 시작되는 쌍의 고른 값을 넘긴다', () => {
  const BE = join(__dirname, '../../..');
  /** 주석을 뗀 글에서 관문 호출문(괄호 짝까지)을 전부 뽑는다. */
  const gateCalls = (src: string): string[] => {
    const code = stripComments(src);
    const out: string[] = [];
    for (let at = code.indexOf('activateJourneysInOrder('); at >= 0; at = code.indexOf('activateJourneysInOrder(', at + 1)) {
      let depth = 0;
      let end = at + 'activateJourneysInOrder'.length;
      do { depth += code[end] === '(' ? 1 : code[end] === ')' ? -1 : 0; end += 1; } while (depth > 0 && end < code.length);
      out.push(code.slice(at, end));
    }
    return out;
  };

  it('호출부 전수(운영 코드 · 스크립트)가 값을 넘기고, 빈 목록을 박아 넣지 않는다', () => {
    const files = [...scanSources(join(BE, 'src')), ...scanSources(join(BE, 'scripts'))]
      .filter((f) => !f.path.replace(/\\/g, '/').endsWith('utils/journey-activation.ts'));
    const calls = files.flatMap((f) => gateCalls(f.src).map((text) => ({ file: f.rel.replace(/\\/g, '/'), text })));
    expect(calls.map((c) => c.file)).toContain('setup-demo-company.ts');   // 걸러낸 목록에 아는 호출부가 들어 있다(빈 목록으로 통과하지 않게)
    expect(calls.length).toBeGreaterThanOrEqual(3);                        // 화면 [모두 켜기] · 합성 회사 여정 세트 · 시연 시드
    expect(calls.filter((c) => !/acknowledgedOverlaps\s*[:,}]/.test(c.text) || /acknowledgedOverlaps\s*:\s*\[\s*\]/.test(c.text)).map((c) => c.file)).toEqual([]);
  }, SCAN_TIMEOUT_MS);
});

/**
 * ★ 2026-12-03 시드를 다시 돌릴 때 같은 이름의 초안 — 지우는 것은 실행한 사람이 --replace-drafts 로 시켰을 때만(Codex 2R).
 *   안 붙이면 옛 그대로 그 초안을 이어 쓴다(끊긴 실행 이어 가기). 이름만 보고 지우면 담당자가 같은 이름으로 저장해 둔 초안이 사라진다.
 */
describe('시드 다시 실행 = 같은 이름 초안은 시켰을 때만 지운다', () => {
  it('deleteJourney 호출은 하나이고 --replace-drafts 판정 안에 있다', () => {
    const script = scanSources(join(__dirname, '../../..', 'scripts')).find((f) => f.rel.replace(/\\/g, '/') === 'setup-demo-company.ts');
    const code = stripComments(script!.src);
    expect(code).toContain("ARGS.includes('--replace-drafts')");
    const calls = [...code.matchAll(/deleteJourney\(/g)].map((m) => m.index!);
    expect(calls).toHaveLength(1);
    const head = code.slice(0, calls[0]);
    expect(head.slice(head.lastIndexOf('if ('))).toMatch(/^if \(REPLACE_DRAFTS\) \{\s*const del = await $/);
  }, SCAN_TIMEOUT_MS);
});
