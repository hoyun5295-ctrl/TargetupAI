/**
 * 뿌리 대장 계약 시험 (★ 2026-10-24 · 원장 = docs/ROOT-LEDGER.md · 번호 = 대장의 R 번호)
 *
 * Harold 「두 번(10/4 · 10/18)이나 했는데도 결함이 남아 있는 게 문제다」 — 뿌리를 한 기능에서만 고쳐 다른 기능에 남았고,
 * 막은 것을 지키는 기계 장치가 없었다. 그래서 이 시험은 **대상을 소스에서 기계로 뽑는다**(주소 · 호출 · 화면 파일).
 * 표에 적은 예외만 통과하고, 새 주소 · 새 호출 · 새 화면은 분류 없이 들어오면 실패한다(손으로 등재한 표 = 등재한 것만 지킨다 · LESSONS_BACKEND 1014).
 */
import { stripComments, declarationsNamed } from './helpers/producer-scan';   // ★ 2026-11-07 C113 K19 — 공용 글자 단위(줄 주석 안 /* 가 코드를 지우던 옛 정규식 판 대신)
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { builtinModules } from 'module';
import * as ts from 'typescript';
import { extractJsonFromAiText } from '../ai-json';
import { findInventedBenefits, replaceInventedBenefits, BENEFIT_PLACEHOLDER } from '../copy-benefit-detector';

const BE = join(__dirname, '..', '..');
const FE = join(__dirname, '..', '..', '..', '..', 'frontend', 'src');
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const be = (rel: string) => read(join(BE, rel));

/** 소스 파일 전수(시험 · 빌드 산출물 제외) */
function sourceFiles(root: string, ext: RegExp): string[] {
  return (readdirSync(root, { recursive: true }) as string[])
    .map((f) => String(f).replace(/\\/g, '/'))
    .filter((f) => ext.test(f) && !/(^|\/)__tests__\//.test(f) && !/\.(test|spec|verify)\.tsx?$/.test(f) && !/(^|\/)(dist|dist-old|node_modules)\//.test(f));
}

/** 주석을 걷는다(줄 주석 · 블록 주석 · JSX 주석). 문자열 속 '//'(주소)도 걷히지만 찾는 쪽이 줄기만 한다(놓치는 쪽 아님). */

/** 라우터 파일 → 주소 블록(방법 · 경로 · 본문 = 다음 주소 또는 맨 앞 칸 선언 직전까지 · 주소 사이 도우미 함수가 앞 주소 본문에 섞이지 않게 · 1024) */
interface RouteBlock { method: string; path: string; body: string; at: number }
const TOP_DECL = /\n(?:export\s+)?(?:async\s+)?function\s|\nconst\s|\nlet\s|\ninterface\s|\ntype\s/;
function routeBlocks(src: string): RouteBlock[] {
  const re = /\b(\w+)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g;
  const hits: Array<{ at: number; method: string; path: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) hits.push({ at: m.index, method: m[2].toUpperCase(), path: m[3] });
  return hits.map((h, i) => {
    const raw = src.slice(h.at, i + 1 < hits.length ? hits[i + 1].at : undefined);
    const cut = raw.search(TOP_DECL);
    return { ...h, body: cut > 0 ? raw.slice(0, cut) : raw };
  });
}
const key = (b: { method: string; path: string }) => `${b.method} ${b.path}`;

// ── R2 화면에만 있는 문 ─────────────────────────────────────────────
/** 돈 · 발송 효과(호출 이름 · 단어 경계) — 이 호출이 든 주소는 서버 요금제 문을 먼저 지난다 */
// ★ 2026-10-24 세 채널 구조체크 ⑦ — 발송 · 새로 켜기 효과(푸시 발송 · 인앱 변형 만들기 · 켜기)도 문 앞이어야 한다
const MONEY_CALL = /\b(checkCredit|deductCredit\w*|orchestrate|generateFromBuildMaterials|runPlannerBuild|approvePlannerEvent|approvePlannerPairTx|createDirectSendCampaign|sendEmailCampaign|publishDmCore|completeEmailCampaignCore|callAIWithFallback|generateMessages|prepaidDeduct|runInCreditBundle|chargeOrchestrate|sendPushCampaign|createVariant|setVariantStatus|activateInAppMessage)\(/;
/**
 * ★ 1024 돈 · AI 함수 기계 추적 — 원장 차감 · 잔액 확인 · AI 호출(묶음 밖이면 회사 크레딧) · 발송 생성을 부르는 함수와, 그것을 부르는 함수를 끝까지(유틸 · 서비스).
 *   옛 MONEY_CALL 손 목록은 주소 본문에 적힌 이름만 봐서 runLineCookOrder · generateInAppMessagePackage · updateOperator 같은 길을 놓쳤다.
 */
const MONEY_SEED = /\b(deductCredit\w*|checkCredit|settleCreditAfterSuccess|callAIWithFallback|prepaidDeduct|createDirectSendCampaign)\(/;
const DECL_RE = /^(?:export\s+)?(?:async\s+)?function\s+(\w+)|^(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(/gm;
let moneyCache: RegExp | null = null;
function moneyCallRe(): RegExp {
  if (moneyCache) return moneyCache;
  const bodies = new Map<string, string>();
  for (const dir of ['utils', 'services']) {
    for (const rel of sourceFiles(join(BE, dir), /\.ts$/)) {
      const src = stripComments(be(`${dir}/${rel}`));
      const decls = Array.from(src.matchAll(DECL_RE));
      decls.forEach((m, i) => {
        const name = m[1] || m[2];
        const body = src.slice(m.index ?? 0, i + 1 < decls.length ? decls[i + 1].index : undefined);
        bodies.set(name, (bodies.get(name) || '') + body);
      });
    }
  }
  const money = new Set(Array.from(bodies.entries()).filter(([, b]) => MONEY_SEED.test(b)).map(([n]) => n));
  for (let changed = true; changed;) {
    changed = false;
    for (const [n, b] of bodies) {
      if (money.has(n)) continue;
      const calls = Array.from(b.matchAll(/\b(\w+)\(/g), (x) => x[1]);
      if (calls.some((c) => c !== n && money.has(c))) { money.add(n); changed = true; }
    }
  }
  moneyCache = new RegExp(`\\b(?:${Array.from(money).sort((a, b) => b.length - a.length).join('|')})\\(`);
  return moneyCache;
}
/**
 * 돈 · AI 함수에 닿지만 문을 걸지 않는 주소(이유 필수 · 늘리면 이유를 적는다 · CLAUDE.md root_ledger 2)
 *   끄기 · 멈추기 쪽은 CONTROL_ROUTE 가 따로 지킨다.
 */
const MONEY_ROUTE_EXEMPT: Record<string, string> = {
  'marketing-planner.ts POST /build-quote': '견적 = 금액 계산 · 잔액 읽기만(돈을 쓰지 않는다)',
  'marketing-planner.ts POST /events/:id/build-quote': '견적 = 금액 계산 · 잔액 읽기만(돈을 쓰지 않는다)',
  'marketing-planner.ts PUT /events/:id/copy': '고친 문안 다시 검사 · 우리 부담 AI(묶음 안 · 고객 차감 0) · 발송은 승인 · 실행 문이 지킨다',
  'marketing-planner.ts POST /touchpoints/:id/recheck/edit': '고친 문안 다시 검사 · 우리 부담 AI(묶음 안 · 고객 차감 0)',
  'marketing-planner.ts POST /touchpoints/:id/recheck/defer': '미루기 = 끄기 쪽(만료 뒤에도 연다)',
  // ★ 2026-10-25 R2 전 라우터
  'planner-recheck-public.ts POST /edit': '휴대폰 링크 고치기 = PC 와 같다(고친 문안 다시 검사 · 우리 부담 AI · 발송은 [보내기] 문이 지킨다)',
  'planner-recheck-public.ts POST /defer': '휴대폰 링크 미루기 = 끄기 쪽(PC 와 같다)',
  'campaigns.ts POST /test-send': '직접 발송 축 = 전 요금제 기본 기능(요금제 표 FREE 「문자 직접 발송」) · 통제 = 선불 잔액',
  'campaigns.ts POST /direct-send': '직접 발송 축 = 전 요금제 기본 기능 · 통제 = 선불 잔액',
  'campaigns.ts POST /direct-send/commit': '직접 발송 축 = 전 요금제 기본 기능 · 통제 = 선불 잔액',
  'campaigns.ts POST /brand-send': '직접 발송 축(브랜드 메시지) = 요금제 문 대상 아님 · 통제 = 선불 잔액 · 채널 등록',
  'spam-filter.ts POST /test': '스팸 검사 = 요금제 칸 OR 대행 스위치(plan-guard SPAM_FILTER_OPEN_SQL · ★1026)를 주소 안에서 판정 · 닫힌 회사 = 체험 횟수',
  'event-campaigns.ts POST /extract-image': '사진 판독 = 입력칸 공용(AI 한줄로 · DM · 이메일 · 인앱) · 크레딧 확인 뒤 성공 때만 걷는다(원장 §4-G 결함 아님)',
  'event-campaigns.ts POST /materials/quote': '견적 = 금액 계산 · 잔액 읽기만(돈을 쓰지 않는다)',
  'mall-products.ts POST /cards': '몰 상품 조회만(AI 0 · 차감 0) · 기계 추적이 같은 이름(lookupMall)을 돈 함수로 본다',
  'mall-products.ts POST /line-candidates': '몰 후보 조회만(AI 0 · 차감 0) · 기계 추적이 같은 이름(search)을 돈 함수로 본다',
  // ★ 2026-11-16 C136 제작 대행 체험(설계서 docs/2026-11-16-c136-proposal-kit-trial-design.md §1 · §4 · §5) — 요금제 미가입 회사에 여는 체험이라 요금제 문을 걸지 않는다
  'proposal.ts POST /request': '제작 대행 체험 신청 = 미가입 회사 포함 회사당 한 번(자리 INSERT ON CONFLICT 가 문) · 제작은 우리 부담(크레딧 묶음 안 · 원장 무접촉) · 발송 0',
  'proposal.ts POST /admin/:companyId/produce': '직원(슈퍼관리자 + 허용 계정)의 다시 만들기 · 우리 부담 제작(크레딧 묶음 안 · 원장 무접촉) · 발송 0',
  'proposal.ts POST /admin/:companyId/deliver': '직원의 전달 = 담당자에게 안내 문자 한 통(안내 적재 CT · 인증 라인 · 우리 부담 · 고객 발송 아님)',
  'proposal.ts POST /admin/:companyId/notify': '직원의 도착 알림 다시 보내기 = 같은 안내 문자 한 통(시도 수 CAS + 2분 대기 · 우리 부담)',
};

/** 서버 요금제 문(공용 CT 하나 · 문 도우미는 안에서 같은 함수를 부른다 — 아래 시험이 그 사실을 확인한다) · 도우미를 { plan: false } 로 부르면 문이 아니다 */
const AI_ZONE_GATE = /\baiZonePlanBlocked(?:For)?\(|\b(?:journeyGate|operatorGate|ensureEmailAccess|ensureEmailAdmin|lineGate|videoCfGate|audioStudioGate)\((?![^)]*plan:\s*false)/;
/**
 * ★ 2026-10-25 R2 전 라우터 — 서버 요금제 문의 꼴 전부: AI 존 문 · 기능 칸 문(requirePlanFeature 미들웨어 · canUseFeature) · 유료 판정(isActivePaidPlan) ·
 *   대행 계약 판정(requireAgencySend · 캠페인 대행 자격) · AI 체험 판정(requireAiOperatorTrialActive). 전부 plan-guard 의 판정 함수를 부른다.
 */
const PLAN_GATE = new RegExp(`${AI_ZONE_GATE.source}|\\b(?:requirePlanFeature|canUseFeature|isActivePaidPlan|requireAgencySend|requireAgencySendMw|checkEligibility|isCompanyEligible|requireAiOperatorTrialActive)\\b`);
/**
 * 끄기 · 멈추기 · 취소 · 지우기 주소(만료 뒤에도 열어 둔다 · Codex 1024 1R)
 * ★ 2026-10-24 세 채널 구조체크 ③ — 목록은 요금제 문(plan-guard PLAN_CONTROL_PATH)의 식을 그대로 읽는다(시험과 문이 다른 목록을 갖지 않게).
 */
const PLAN_CONTROL_SRC = (be('utils/plan-guard.ts').match(/export const PLAN_CONTROL_PATH = \/(.+)\/;\n/) || [])[1] || '';
const CONTROL_PATH_RE = new RegExp(PLAN_CONTROL_SRC);
const CONTROL_ROUTE = (b: { method: string; path: string }) => b.method === 'DELETE' || CONTROL_PATH_RE.test(b.path);
/** 문 도우미 → 정의가 있는 파일 */
const GATE_HELPERS: Record<string, string> = {
  journeyGate: 'utils/journey-route.ts', operatorGate: 'utils/operator-route.ts',
  ensureEmailAccess: 'routes/email.ts', ensureEmailAdmin: 'routes/email.ts',
  lineGate: 'routes/ai-line.ts',
  videoCfGate: 'utils/video-cf-jobs.ts',   // ★ 2026-12-07 §26-8 숏츠 CF(회사 id 꼴 · Team 다리 videoDoor 도 같은 문)
  audioStudioGate: 'utils/audio-studio.ts',   // ★ 2026-12-28 C214 음원 스튜디오(AI 존 요금제 문 → 엔진 준비)
};
/**
 * ★ 2026-10-25 원장 R2 · #55 — 대상 = 전 라우터(공개 링크 포함 · 화면 PlanGate 손 표는 지웠다 · 옛: 표에 오른 라우터만 봐서 플래너 공개 링크가 밖이었다).
 *   요금제 문 대상이 아닌 라우터는 이유와 함께 아래 면제(라우터 단위). 그 밖은 돈 · 발송 · AI 함수에 닿는 주소마다 문을 먼저 지난다.
 */
const ALL_ROUTERS = sourceFiles(join(BE, 'routes'), /\.ts$/).filter((f) => !/\.(test|verify)\.ts$/.test(f));
const R2_ROUTER_EXEMPT: Record<string, string> = {
  'admin.ts': '슈퍼관리자 전용(/api/admin · 고객 요금제 대상 아님)',
  'billing.ts': '슈퍼관리자 정산(/api/admin/billing · 고객 요금제 대상 아님)',
  'sales-outreach.ts': '직원 영업 도구(router.use requireSuperAdmin · 회사 크레딧 0)',
  'admin-pitch.ts': '직원 영업 도구 맞춤 제안 주소(router.use requireSuperAdmin + AI 영업 허용 계정 · 판독 정산 = AI 영업 내부 회사 · 고객 요금제 대상 아님)',
  'agency-approve.ts': '대행발송 승인 링크(토큰 + 인증번호 · 요금제가 아니라 대행 계약 · 계약 판정은 접수 때 requireAgencySend)',
};
const ROUTER_LEVEL_GATE = /\.use\(\s*requirePlanFeature\(/;

describe('R2 화면에만 있는 문 — PlanGate 화면의 돈 · 발송 주소 = 서버 요금제 문', () => {
  it('돈 · 발송 · AI 함수에 닿는 주소는(유틸까지 따라가 뽑는다) 그 호출보다 먼저 서버 요금제 문을 지난다', () => {
    const bad: string[] = [];
    const seen = new Set<string>();
    const traced = moneyCallRe();
    const usedExempt = new Set<string>();
    for (const file of ALL_ROUTERS) {
      if (R2_ROUTER_EXEMPT[file]) continue;
      const src = stripComments(be(`routes/${file}`));
      if (ROUTER_LEVEL_GATE.test(src)) continue;
      for (const b of routeBlocks(src)) {
        const id = `${file} ${key(b)}`;
        if (seen.has(id)) continue;
        seen.add(id);
        if (CONTROL_ROUTE(b)) continue;
        const at = [b.body.search(MONEY_CALL), b.body.search(traced)].filter((x) => x >= 0);
        if (at.length === 0) continue;
        if (MONEY_ROUTE_EXEMPT[id]) { usedExempt.add(id); continue; }
        const gate = b.body.search(PLAN_GATE);
        if (gate < 0 || gate > Math.min(...at)) bad.push(id);
      }
    }
    expect(bad).toEqual([]);
    // 면제 목록에 쓰지 않는 줄이 남으면(주소가 사라짐 · 문이 생김) 지운다 — 죽은 면제가 새 주소의 우회로가 되지 않게
    expect(Object.keys(MONEY_ROUTE_EXEMPT).filter((k) => !usedExempt.has(k))).toEqual([]);
  });
  it('끄기 목록 = 요금제 문이 쓰는 식 그대로(빈 식이면 시험이 아무것도 안 본다)', () => {
    expect(PLAN_CONTROL_SRC.length).toBeGreaterThan(20);
    expect(CONTROL_ROUTE({ method: 'POST', path: '/:id/stop' })).toBe(true);
    expect(CONTROL_ROUTE({ method: 'POST', path: '/:id/publish' })).toBe(false);
  });
  it('라우터 머리 문은 끄기 요청을 연다(except · 세 채널 구조체크 ③ — 옛: DM · SNS 머리 문이 중지 · 삭제 · 예약 취소까지 막았다)', () => {
    const bare: string[] = [];
    let heads = 0;
    for (const file of ALL_ROUTERS) {
      const src = stripComments(be(`routes/${file}`));
      for (const m of src.matchAll(/\.use\(\s*requirePlanFeature\(([^)]*\))?[^;]*;/g)) {
        heads++;
        if (!/requirePlanFeature\(\s*'[^']+'\s*,\s*\{\s*except:\s*is(?:Plan|Dm)ControlRequest\s*\}\s*\)/.test(m[0])) bare.push(`${file}: ${m[0].slice(0, 90)}`);
      }
    }
    expect(heads).toBeGreaterThanOrEqual(2);
    expect(Array.from(new Set(bare))).toEqual([]);
    // DM 끄기 판정은 공용 끄기 판정을 품는다(DM 만의 끄기 = A/B 종료 · 단축 링크 끄기)
    expect(be('utils/dm-access.ts')).toMatch(/export function isDmControlRequest[\s\S]*?return isPlanControlRequest\(req\)/);
    // 문이 except 를 맨 먼저 본다(요금제 조회 앞)
    const g = be('utils/plan-guard.ts');
    const f = g.slice(g.indexOf('export function requirePlanFeature('));
    expect(f.indexOf('if (opts?.except?.(req)) return next();')).toBeLessThan(f.indexOf('loadPlanContext('));
  });
  it('기계 추적이 살아 있다 — 한 줄 요리 · 인앱 AI · 자동 마케팅 고치기를 돈 함수로 본다', () => {
    const traced = moneyCallRe();
    for (const fn of ['runLineCookOrder(', 'runLineJudge(', 'generateInAppMessagePackage(', 'quickActionAIRefine(', 'explainInAppMessage(', 'updateOperator(', 'resumePlannerTouchpoint(', 'pickLineHeadlines(']) {
      expect(traced.test(fn), fn).toBe(true);
    }
    expect(traced.test('loadPlannerEvent(')).toBe(false);
  });
  it('끄기 · 멈추기 · 취소 · 지우기 주소는 요금제 문을 지나지 않는다(만료 뒤에도 고객이 멈출 수 있다)', () => {
    const bad: string[] = [];
    for (const file of ALL_ROUTERS) {
      if (R2_ROUTER_EXEMPT[file]) continue;
      const src = stripComments(be(`routes/${file}`));
      for (const b of routeBlocks(src)) {
        if (CONTROL_ROUTE(b) && AI_ZONE_GATE.test(b.body)) bad.push(`${file} ${key(b)}`);
      }
    }
    expect(Array.from(new Set(bad))).toEqual([]);
  });
  it('본문으로 끄는 주소(자동 재진입 · 옵션) = 끄기일 때만 문을 연다 · 메일 도우미의 요금제 판정 전체가 plan 표시 아래(Codex 1024 2R)', async () => {
    const ai = stripComments(be('routes/ai.ts'));
    expect(ai).not.toContain("router.patch('/operator/journeys/:id/auto-reentry'");   // ★1025 R15 — 화면 호출 0 · 옵션 주소 한 길
    expect(ai).toContain('const gate = await journeyGate(req, res, { plan: !journeyOptionsOffOnly(req.body) });');
    // 자동 마케팅 고치기 = 꺼진 것을 다시 켤 때만 문(저장된 상태와 대조 · 한 줄 CT 구조체크 ② · Codex 1R)
    expect(ai).toContain('const gate = await operatorGate(req, res, { plan: reactivating });');
    expect(ai).toContain('await isOperatorReactivation(req.user.companyId, String(req.params.id), req.body?.status).catch(() => true)');
    // 판정 뒤 정지가 끼어도 저장 한 문장이 다시 켜지 않는다(Codex 2R) — 요금제 문을 지난 요청만 allowReactivate
    expect(ai).toContain('allowReactivate: reactivating,');
    expect(be('utils/continuous-operator.ts')).toContain(`: "status = CASE WHEN status <> 'active' AND $7::text = 'active' THEN status ELSE COALESCE($7::text, status) END,"}`);
    const { journeyOptionsOffOnly } = await import('../journey-route');
    expect(journeyOptionsOffOnly({ autoReentryEnabled: false })).toBe(true);
    expect(journeyOptionsOffOnly({ autoReentryEnabled: false, dryRun: true })).toBe(true);
    expect(journeyOptionsOffOnly({ autoReentryEnabled: true })).toBe(false);
    expect(journeyOptionsOffOnly({ autoReentryEnabled: false, goalKind: 'product' })).toBe(false);
    expect(journeyOptionsOffOnly({})).toBe(false);
    const email = stripComments(be('routes/email.ts'));
    for (const name of ['ensureEmailAdmin', 'ensureEmailAccess']) {
      const at = email.indexOf(`async function ${name}(`);
      const body = email.slice(at, email.indexOf('\n}\n', at));
      expect(body.indexOf('if (opts.plan) {'), name).toBeGreaterThan(-1);
      expect(body.indexOf('if (opts.plan) {'), name).toBeLessThan(body.indexOf('isCdpEnabledForPlan('));
    }
  });
  it('공용 서버 문은 요금제 조회 실패도 스스로 응답한다(호출부가 try 밖이어도 매달리지 않게)', () => {
    const src = stripComments(be('utils/plan-guard.ts'));
    const at = src.indexOf('export async function aiZonePlanBlockedFor(');
    expect(src.slice(at, src.indexOf('\n}\n', at))).toMatch(/try \{\s*plan = ctx === undefined \? await loadPlanContext\(companyId\) : ctx;\s*\} catch/);
    // 로그인판은 회사 id 판(공개 링크와 같은 함수)을 부른다 — 두 벌 0
    const w = src.slice(src.indexOf('export async function aiZonePlanBlocked('));
    expect(w.slice(0, w.indexOf('\n}\n'))).toContain('return aiZonePlanBlockedFor(companyId, (req as any).user, res, ctx);');
  });
  it('문 도우미는 안에서 공용 서버 문(aiZonePlanBlocked)을 지난다', () => {
    for (const [name, rel] of Object.entries(GATE_HELPERS)) {
      const src = stripComments(be(rel));
      const at = src.search(new RegExp(`async function ${name}\\(`));
      expect(at, name).toBeGreaterThan(-1);
      const body = src.slice(at, src.indexOf('\n}\n', at));
      expect(body, name).toMatch(/\baiZonePlanBlocked(?:For)?\(/);
    }
  });
  it('요금제 판정은 공용 CT 한 곳 — 라우터 · 문 함수가 isAiOperatorAllowed 를 따로 부르지 않는다(세 벌 → 한 벌)', () => {
    const owners = new Set(['utils/plan-guard.ts']);
    const routeAccess = (rel: string, src: string) => rel === 'routes/ai.ts' && /router\.get\('\/operator\/access'/.test(src);
    const bad = sourceFiles(BE, /\.ts$/)
      .filter((rel) => !owners.has(rel))
      .filter((rel) => {
        const src = stripComments(be(rel));
        if (!/\bisAiOperatorAllowed\(/.test(src)) return false;
        // 화면이 묻는 진입 판정 주소(/operator/access)와 그 판정 전용 응답은 판정 CT 를 그대로 부른다
        const outside = src.replace(/router\.get\('\/operator\/access'[\s\S]*?\n\}\);/, '');
        return routeAccess(rel, src) ? /\bisAiOperatorAllowed\(/.test(outside) : true;
      });
    expect(bad).toEqual([]);
  });
});

// ── R3 사용자 범위 ───────────────────────────────────────────────────
/** 플래너 주소 중 주인 범위가 필요 없는 것(사유) — 그 밖은 resolveOwnerScope 를 지난다 */
const PLANNER_SCOPE_EXEMPT: Record<string, string> = {
  'GET /participate/:token': '고객 참여 착지(토큰 · 인증 전)',
  'GET /approval/:token': '옛 결재 링크 착지(토큰 · 인증 전 · 달만 정한다)',
  'POST /confirm-view': '휴대폰 확인 화면(토큰 · 인증 전 · 읽기 전용)',
  'GET /availability': '회사 채널 준비 판정(주인 없는 회사 자원)',
  'POST /line-read': '한 줄 읽기(순수 · DB 0)',
  'GET /audience/products': '회사 상품 목록(주인 없는 회사 자원)',
  'POST /build-quote': '저장 전 견적(행사 없음 · 차감 0)',
  'POST /line-start': '새 행사 만들기(주인 = 요청 계정)',
};
describe('R3 사용자 범위 — 플래너 주소 = 관리자 전체 · 담당자 자기 것', () => {
  it('플래너 모든 주소가 주인 범위를 지나거나 사유가 있다', () => {
    const src = stripComments(be('routes/marketing-planner.ts'));
    // saveEvent = 같은 파일의 저장 도우미(안에서 resolveOwnerScope · 아래 단언이 그 사실을 확인한다)
    const bad = routeBlocks(src).filter((b) => !PLANNER_SCOPE_EXEMPT[key(b)] && !/\bresolveOwnerScope\(|\brecheckActor\(|\bvoid saveEvent\(/.test(b.body)).map(key);
    const helper = src.slice(src.indexOf('async function saveEvent('), src.indexOf('async function saveEvent(') + 2500);
    expect(helper).toContain('ownerId: resolveOwnerScope(req)');
    expect(bad).toEqual([]);
  });
  it('이달 결과 집계는 주인 범위를 받는다(관리자 = 회사 전체)', () => {
    const r = be('utils/planner-report.ts');
    expect(r).toMatch(/export async function loadMonthlyResult\(companyId: string, planMonth: string, ownerId: string \| null\)/);
    expect(r).toContain('created_by::text = $3::text');
  });
});

// ── R4 효과 뒤 비엄격 차감 ───────────────────────────────────────────
describe('R4 효과 뒤 비엄격 차감 — 발송 크레딧 = 보내기 전 엄격하게 잡는다', () => {
  /** 상수 이름 → 값(export const X = 'v') */
  const constants = new Map<string, string>();
  for (const rel of sourceFiles(BE, /\.ts$/)) {
    for (const m of be(rel).matchAll(/export const (\w+)\s*=\s*'([^']+)'/g)) constants.set(m[1], m[2]);
  }
  const sourceOf = (call: string): string | null => {
    const m = call.match(/\bsource:\s*(?:'([^']+)'|(\w+))/);
    if (!m) return null;
    return m[1] ?? constants.get(m[2]) ?? null;
  };
  const calls = (src: string, fn: string) => Array.from(src.matchAll(new RegExp(`\\b${fn}\\(\\s*(?:\\w+\\s*,\\s*)?\\{[\\s\\S]*?\\}\\s*(?:,\\s*[^)]*)?\\)`, 'g'))).map((m) => m[0]);

  it('SEND_CREDIT_SOURCES 가 발송 크레딧 source 의 유일한 목록이다', async () => {
    const { SEND_CREDIT_SOURCES } = await import('../ai-credit-calc');
    expect([...SEND_CREDIT_SOURCES].sort()).toEqual(['continuous-operator-send', 'journey-operation', 'planner-touchpoint-send']);
  });
  it('발송 크레딧을 비엄격(deductCreditSafe)으로 걷는 파일은 같은 source 를 보내기 전에 엄격하게 잡는다', async () => {
    const { SEND_CREDIT_SOURCES } = await import('../ai-credit-calc');
    const bad: string[] = [];
    for (const rel of sourceFiles(BE, /\.ts$/)) {
      const src = stripComments(be(rel));
      if (!/\bdeductCreditSafe\(/.test(src)) continue;
      for (const c of calls(src, 'deductCreditSafe')) {
        const s = sourceOf(c);
        if (!s || !SEND_CREDIT_SOURCES.has(s)) continue;
        const strict = calls(src, 'deductCreditOutcome').some((x) => sourceOf(x) === s && /throwOnInsufficient:\s*true/.test(x))
          || calls(src, '_deductWithClient').some((x) => sourceOf(x) === s);
        if (!strict) bad.push(`${rel} ${s}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('플래너 미발송 되돌림은 시도 기록이 그 묶음을 들고 있는 동안(보내는 중 · 보낸 여부 모름) 되돌리지 않는다(상태 무관 · Codex 1024 1R)', () => {
    const x = be('utils/planner-executor.ts');
    const fn = x.slice(x.indexOf('export async function releaseUnsentPlannerSendCharges('));
    expect(fn).toContain("AND p.exec_meta ? 'send_started_at' AND p.exec_meta->>'staging_id' = split_part(t.idempotency_key, ':', 3))");
    expect(fn.slice(0, fn.indexOf('LIMIT 20'))).not.toMatch(/p\.status = 'producing'/);
  });
});

// ── R5 본 것 ≠ 나가는 것 ─────────────────────────────────────────────
describe('R5 본 것 ≠ 나가는 것 — 사람 승인 지문이 회신번호 · 080 까지 덮는다', () => {
  it('자동마케팅 = 지문 한 함수에 회신번호 · 080', () => {
    const f = be('utils/operator-final-copy.ts');
    expect(f).toMatch(/export function copyFingerprint\(p: \{ callback: string; opt080: string; msgType: string; subject: string; body: string \}\)/);
  });
  it('플래너 = 승인 때 번호를 각인하고 발송 직전에 같은 함수로 대조한다(각인 없는 옛 승인 = 통과)', () => {
    const c = be('utils/planner-confirm.ts');
    expect(c).toContain('export async function plannerSendNumbers(');
    expect(c).toContain('export function plannerNumbersMatch(');
    const a = be('utils/planner-approve.ts');
    expect(a).toContain('const numbers = await plannerSendNumbers(ev.companyId, ev.createdBy);');
    expect(a).toContain('const stampNumbers = { numbers };');
    const x = be('utils/planner-executor.ts');
    expect(x).toContain('plannerNumbersMatch(');
  });
  it('화면이 본 지문에 번호가 든다 — 확인 화면 · 승인 · 쌍 재확인이 한 번 읽은 같은 번호로 대조하고 각인한다(Codex 1024 1R)', () => {
    expect(be('utils/planner-confirm.ts')).toContain('const fingerprint = eventFingerprint(ev, fps, plannerNumbersOf(sendNo));');
    expect(be('utils/planner-approve.ts')).toContain('if (eventFingerprint(ev, fps, numbers) !== String(input.seenHash');
    const r = be('utils/planner-recheck.ts');
    expect(r).toContain('seen: `${c}:${d || \'\'}:${p.recheck.round}:${numbers.cb}:${numbers.o80}`');
    expect(r.match(/pairHashFor\(p, \w+\)/g) ?? []).toEqual([]);
    // 번호는 한 번 읽어 그리기(080) · 지문 · 대조 · 발송에 같은 값(Codex 1024 2R) — 숫자 꼴 규칙도 한 곳
    const c = be('utils/planner-confirm.ts');
    expect(c).toContain('Promise.resolve(sendNo.opt080),');
    expect(c).not.toMatch(/getOpt080Number\(ev\.createdBy/);
    expect(r).toContain('const numbers = plannerNumbersOf(sendNo);');
    expect(r).toContain('const opt080 = sendNo.opt080;');
    const x = stripComments(be('utils/planner-executor.ts'));
    expect(x).toContain('const sendNo = await plannerSendNumberTexts(tp.companyId, tp.createdBy);');
    expect(x).toContain('const nowNumbers = plannerNumbersOf(sendNo);');
  });
  it('플래너 한 줄 = 화면이 본 질문 창과 담을 때 다시 만든 창이 같아야 저장한다(다르면 409 다시 묻기 · 답을 조용히 버리지 않음)', () => {
    const route = be('routes/marketing-planner.ts');
    const start = route.slice(route.indexOf("router.post('/line-start'"));
    expect(start).toContain("if (String(req.body?.askKey || '') !== ask.askKey) {");
    expect(start.indexOf('ask.askKey')).toBeLessThan(start.indexOf('plannerLineEventBody('));
  });
});

// ── R6 닫히지 않는 상태 ──────────────────────────────────────────────
describe('R6 닫히지 않는 상태 — 지난 날의 보류 · 잠금(발송 시도 없음)도 닫는다', () => {
  it('놓친 실행 정리가 planned · ready · hold_credit · locked 를 본다 · 보냈는지 모르는 행은 사람 판정으로 남긴다', () => {
    const r = be('utils/planner-reconcile.ts');
    expect(r).toContain("statuses: ['planned', 'ready', 'hold_credit', 'locked']");
    expect(r).toContain('if (tp.execMeta?.send_started_at && !tp.execRef) continue;');
  });
});

// ── R7 판정 못 함을 반대로 읽음 ─────────────────────────────────────
describe('R7 판정 못 함을 반대로 읽음 — 스팸 검사 결과는 공용 판정으로만 읽는다', () => {
  it('검사 함수를 부르는 파일은 결과를 spamVerdictOf 로 읽는다(「차단이 아니면 통과」 0)', () => {
    const bad: string[] = [];
    for (const rel of sourceFiles(BE, /\.ts$/)) {
      if (rel === 'utils/spam-test-queue.ts') continue;
      const src = stripComments(be(rel));
      if (/spamResult\s*!==\s*['"]blocked['"]/.test(src)) bad.push(`${rel} 「!== blocked」`);
      if (/\bautoSpamTestWithRegenerate\(/.test(src) && !/\bspamVerdictOf\(/.test(src)) bad.push(`${rel} 공용 판정 없음`);
    }
    expect(bad).toEqual([]);
  });
  it('검사 큐가 통신사 결과가 빈 「완료」를 통과로 넘기지 않는다(판정 자리 한 곳)', () => {
    const q = be('utils/spam-test-queue.ts');
    expect(q).toContain('export function spamVerdictOf(');
    expect(q).toContain('const settled = spamVerdictOf(');
  });
  it('대행 발송 검사 단계가 던진 예외도 검사 장애(같은 기록 · 대기 · 상한 · Codex 1024 1R)', () => {
    const w = stripComments(be('utils/agency-send-worker.ts'));
    const fn = w.slice(w.indexOf('async function runSpamRound('), w.indexOf('async function settleSpamCheckError('));
    expect(fn).toMatch(/\} catch \(err: any\) \{[\s\S]*?return \{ verdict: 'error', passed: false, finalContent: original, rounds, detail \};/);
  });
});

// ── R8 상한 없는 재시도 ──────────────────────────────────────────────
describe('R8 상한 없는 재시도 — 플래너 문안 자동 재생성 상한 · 거름은 LIMIT 앞', () => {
  it('문안 패스 후보 SQL 이 상한에 닿은 행사를 LIMIT 앞에서 뺀다', () => {
    const c = be('utils/planner-copy.ts');
    const pass = c.slice(c.indexOf('export async function runPlannerCopyPass('));
    expect(pass).toContain("COALESCE((meta->'copyFailures'->>'count')::int, 0) < $");
    expect(pass.indexOf('copyFailures')).toBeLessThan(pass.indexOf('LIMIT $'));
  });
});

// ── R9 한 줄 + 모자란 것만 질문 ─────────────────────────────────────
/** 공용 묻기 경로를 **쓰는** 꼴(부르기 · 그리기 — 정의 · 가져오기만으로는 통과하지 않는다) */
const ASK_PATH = /\bfetchOneLineGaps\(|\buseLineAsk\(|\blineAsk\.route\(|<ZoneQuestion\b|<InterviewModal\b|<OperatorPreviewModal\b/;
/** 기능별로 더 인정하는 묻기 경로 — 만들기 = 재료 판(엔진 견적의 모자란 재료를 그 자리에서 받는다 · 1022 한줄 CT 재료 판) */
const ASK_PATH_EXTRA: Record<string, RegExp> = { make: /\bquote\.gate\.missing\b|\bgate\.missing\b/ };
describe('R9 한 줄 + 모자란 것만 질문 — 한 줄 입구가 있는 기능은 공용 묻기 경로를 지난다', () => {
  const modules = read(join(FE, 'constants', 'ai-operator-modules.ts'));
  const ids = Array.from(modules.matchAll(/id: '([\w-]+)',\s*\n\s*oneLine:/g)).map((m) => m[1]);
  const pages = sourceFiles(FE, /\.tsx$/).filter((f) => f.startsWith('pages/'));
  /** 화면 + 그 화면이 같은 저장소에서 가져오는 부품(한 단계) */
  const withImports = (rel: string) => {
    const src = read(join(FE, rel));
    const dir = rel.split('/').slice(0, -1).join('/');
    // 부품(components/)만 따라간다 — 공용 모듈(utils/)은 묻기 함수를 **정의**하는 곳이라 따라가면 쓰지 않는 화면도 통과한다
    const deps = Array.from(src.matchAll(/from '(\.{1,2}\/[^']*components\/[^']+)'/g)).map((m) => m[1]);
    const parts = deps.flatMap((d) => {
      const base = join(FE, dir, d);
      for (const ext of ['.tsx', '.ts', '/index.tsx']) { try { return [read(base + ext)]; } catch { /* 다음 */ } }
      return [];
    });
    return [src, ...parts].join('\n');
  };
  it('한 줄 입구 기능을 찾았다(표 없이 소스에서)', () => {
    expect(ids).toEqual(expect.arrayContaining(['journeys', 'auto-marketing', 'planner', 'dm', 'email']));
  });
  for (const id of ['journeys', 'auto-marketing', 'planner', 'dm', 'email', 'inapp', 'make', 'sns']) {
    it(`${id} — 한 줄 입구 화면이 공용 묻기 경로를 지난다`, () => {
      expect(ids).toContain(id);
      // 한 줄 입구를 그리는 화면 = 그 기능의 oneLine 설정을 읽는 화면(같은 기능 다른 화면 · 허브가 묻기 경로를 가져도 이 화면 대신이 되지 않는다)
      const owners = pages.filter((p) => new RegExp(`zoneModule\\('${id}'\\)[^;\\n]*\\.oneLine|${id.replace(/-/g, '')}OneLine|oneLine.*zoneModule\\('${id}'\\)`).test(read(join(FE, p)))
        || (new RegExp(`zoneModule\\('${id}'\\)`).test(read(join(FE, p))) && /\.oneLine\b/.test(read(join(FE, p)))));
      expect(owners.length).toBeGreaterThan(0);
      expect(owners.every((p) => {
        const src = stripComments(withImports(p));
        return ASK_PATH.test(src) || !!ASK_PATH_EXTRA[id]?.test(src);
      })).toBe(true);
    });
  }
  it('플래너 한 줄 읽기는 공용 듣기 CT(listenLine)를 부른다', () => {
    expect(be('utils/planner-line-read.ts')).toMatch(/import \{[^}]*\blistenLine\b[^}]*\} from '\.\/one-line-ct\/listen'/);
  });
});

// ── R1 규칙은 CT 에 · 라우트는 부르기만(점검 시험 · 나머지는 docs/ROOT-LEDGER.md 점검표) ──────────
describe('R1 라우트는 부르기만 — 플래너 라우터에 쓰기 SQL 0', () => {
  it('한 줄 입구 라우트는 혜택 빈칸 판정을 직접 부르지 않는다(듣기 CT listenLine 하나 · 1024 한 줄 CT 구조체크 ⑥)', () => {
    const bad = sourceFiles(join(BE, 'routes'), /\.ts$/).filter((rel) => /\boneLineGaps\(/.test(stripComments(be(`routes/${rel}`))));
    expect(bad).toEqual([]);
  });
  it('한 줄 시도 잠금 키 = 세 채널 한 함수(라우트 안 글자 0 · ⑤)', () => {
    const routes = sourceFiles(join(BE, 'routes'), /\.ts$/).map((rel) => stripComments(be(`routes/${rel}`))).join('\n');
    expect(routes).not.toMatch(/['"`]oneline(?:-steps)?:\$\{/);
    for (const ch of ['dm', 'email', 'inapp']) expect(routes).toMatch(new RegExp(`oneLineInflightKey\\([^)]*'${ch}'`));
  });
  it('구성 고르기 목록의 필요 칸 = 채널 칸 규칙 한 곳(⑦)', async () => {
    const { compositionCatalog } = await import('../one-line-ct/catalog');
    const { LINE_COMPOSITIONS, compositionChannelSlots } = await import('../line-compositions');
    for (const c of LINE_COMPOSITIONS) {
      const row = compositionCatalog().find((r) => r.id === c.id)!;
      for (const ch of ['dm', 'email', 'inapp'] as const) {
        expect(row.needs.products.max[ch], `${c.id} ${ch}`).toBe(compositionChannelSlots(c, ch).find((s) => s.key === 'products')?.max ?? 0);
      }
    }
  });
  it('marketing-planner 라우터는 INSERT · UPDATE · DELETE 를 직접 쓰지 않는다(쓰기 = planner-* CT)', () => {
    const src = stripComments(be('routes/marketing-planner.ts'));
    expect(src.match(/\b(?:INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b/gi) ?? []).toEqual([]);
  });
});

// ── R10 내부 오류 원문 노출 ──────────────────────────────────────────
/** 고객이 보지 않는 라우터(슈퍼관리자 · 정산 · 내부) */
const STAFF_ROUTERS = new Set(['admin.ts', 'billing.ts', 'admin-sync.ts', 'login-blocks.ts', 'admin-ops-records.ts', 'marketing-diagnosis-admin.ts', 'plan-term-admin.ts', 'internal-alert.ts', 'sales-outreach.ts']);
describe('R10 내부 오류 원문 노출 — 고객 쪽 5xx 응답에 오류 원문 0', () => {
  it('고객 쪽 라우터의 5xx 응답(json · send = HTML 안내 포함)에 잡은 오류의 원문(.message)이 없다(공용 publicErrorText 를 쓴다)', () => {
    const bad: string[] = [];
    for (const rel of sourceFiles(join(BE, 'routes'), /\.ts$/)) {
      if (STAFF_ROUTERS.has(rel)) continue;
      const src = stripComments(be(`routes/${rel}`));
      // 잡은 오류 이름(catch (err) · .catch((e) => …)) · 5xx 를 담은 상태 변수(const status = … ? 400 : 500)
      const caught = new Set([...src.matchAll(/catch\s*\(\s*(\w+)/g), ...src.matchAll(/\.catch\(\s*(?:async\s*)?\(?\s*(\w+)/g)].map((m) => m[1]));
      const fiveIds = new Set([...src.matchAll(/\b(?:const|let)\s+(\w+)\s*=[^;]*?\b5\d\d\b[^;]*;/g)].map((m) => m[1]));
      if (caught.size === 0) continue;
      const alt = [...caught].join('|');
      const rawSrc = `(?:\\b(?:${alt})\\s*\\??|\\(\\s*(?:${alt})\\s+as\\s+\\w+\\s*\\)\\s*\\??)\\.message\\b`;
      const raw = new RegExp(rawSrc);
      // 별칭 — 원문을 변수에 담아 싣는 꼴(const msg = err.message → error: msg) · 판정에만 쓰는 값(.includes 등)은 제외
      const aliases = [...src.matchAll(new RegExp(`\\b(?:const|let|var)\\s+(\\w+)\\s*(?::\\s*\\w+\\s*)?=[^;\\n]*?${rawSrc}[^;\\n]*;`, 'g'))]
        .filter((m) => !/\.(?:includes|test|startsWith|match)\(/.test(m[0])).map((m) => m[1]);
      const aliasUse = aliases.length > 0 ? new RegExp(`(?<![.\\w])(?:${aliases.join('|')})\\b(?!\\s*\\??\\.(?:includes|test|startsWith|match)\\b)`) : null;
      for (const m of src.matchAll(/\.status\(\s*([^;{}]*?)\s*\)\s*\.(?:json|send)\(([\s\S]*?)\)\s*;/g)) {
        const five = /\b5\d\d\b/.test(m[1]) || fiveIds.has(m[1].trim());
        if (five && (raw.test(m[2]) || aliasUse?.test(m[2]))) bad.push(`${rel}: ${m[0].replace(/\s+/g, ' ').slice(0, 90)}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('잡은 오류를 4xx 로 돌려줄 때도 오류 종류를 확인한 갈래에서만 원문(.message)을 싣는다 · 배열에 담아 싣는 꼴도 0(세 채널 구조체크 ⑩)', () => {
    const bad: string[] = [];
    for (const rel of sourceFiles(join(BE, 'routes'), /\.ts$/)) {
      if (STAFF_ROUTERS.has(rel)) continue;
      const src = stripComments(be(`routes/${rel}`));
      for (const c of src.matchAll(/catch\s*\(\s*(\w+)[^)]*\)\s*\{/g)) {
        const v = c[1];
        let i = (c.index ?? 0) + c[0].length;
        let d = 1;
        while (i < src.length && d > 0) { if (src[i] === '{') d++; else if (src[i] === '}') d--; i++; }
        const body = src.slice((c.index ?? 0) + c[0].length, i - 1);
        const raw = new RegExp(`\\b${v}\\s*\\??\\.message\\b`);
        // 배열 · 목록에 원문을 담는 꼴(나중에 응답에 실린다)
        if (new RegExp(`\\.push\\(\\{[^}]*\\berror:\\s*${v}\\s*\\??\\.message`).test(body)) bad.push(`${rel}: push(${v}.message)`);
        for (const m of body.matchAll(/\.status\(\s*([^;{}]*?)\s*\)\s*\.(?:json|send)\(([\s\S]*?)\)\s*;/g)) {
          if (!/\b4\d\d\b|httpStatus|\.status\b/.test(m[1]) || !raw.test(m[2])) continue;
          // 바로 앞 if 가 오류 종류(instanceof · .code · .name · .status · 판정 함수)를 보고, 그 if 의 몸통 안이어야 한다
          const before = body.slice(0, m.index ?? 0);
          const lastIf = before.lastIndexOf('if (');
          const tail = lastIf >= 0 ? before.slice(lastIf) : '';
          const condEnd = (() => { let k = 3, dd = 0; for (; k < tail.length; k++) { if (tail[k] === '(') dd++; else if (tail[k] === ')') { dd--; if (dd === 0) return k + 1; } } return -1; })();
          const cond = condEnd > 0 ? tail.slice(0, condEnd) : '';
          const after = condEnd > 0 ? tail.slice(condEnd) : '';
          const typed = /instanceof|\.code\b|\.name\b|\.status\b|\bis\w+\(|includes\(/.test(cond);
          const opens = (after.match(/\{/g) || []).length;
          const closes = (after.match(/\}/g) || []).length;
          const inside = after.trimStart().startsWith('{') ? opens > closes : !after.includes(';');
          if (!(typed && inside)) bad.push(`${rel}: ${m[0].replace(/\s+/g, ' ').slice(0, 90)}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
  it('공용 응답 CT — 원문은 로그 · 고객에게는 허용 꼴(우리가 쓴 한국어 문장)만', async () => {
    const { publicErrorText } = await import('../http-error');
    expect(publicErrorText(new Error('column "x" does not exist'), '불러오지 못했어요')).toBe('불러오지 못했어요');
    expect(publicErrorText(new Error('Invalid login: 535 5.7.8'), 'SMTP 설정을 확인해 주세요')).toBe('SMTP 설정을 확인해 주세요');
    expect(publicErrorText(new Error('발신번호를 먼저 등록해 주세요.'), '실패')).toBe('발신번호를 먼저 등록해 주세요.');
    expect(publicErrorText(new Error('모바일 DM을 찾을 수 없습니다.'), '실패')).toBe('모바일 DM을 찾을 수 없습니다.');
    expect(publicErrorText(null, '실패')).toBe('실패');
    // 우리 안내 문장의 파일 · 통신사 낱말은 지나가고, 설정 이름 · 모델 공급사 원문은 막힌다
    expect(publicErrorText(new Error('이미지 파일 (jpg/png/gif/webp)만 업로드 가능합니다.'), '실패')).toBe('이미지 파일 (jpg/png/gif/webp)만 업로드 가능합니다.');
    expect(publicErrorText(new Error('AI 매핑 호출 실패: ANTHROPIC_API_KEY 미설정'), '맞추지 못했어요')).toBe('맞추지 못했어요');
    expect(publicErrorText(new Error('GODO_PARTNER_KEY 환경변수가 설정되지 않았습니다.'), '연동 문제')).toBe('연동 문제');
  });
});

// ── R11 화면 하한 ────────────────────────────────────────────────────
describe('R11 화면 하한 — 출처 줄 0 · native dialog 0 · 모델명 0(화면 전수)', () => {
  const files = sourceFiles(FE, /\.tsx$/);
  it('출처(Data source) 줄을 그리지 않는다', () => {
    const bad = files.filter((f) => {
      const src = stripComments(read(join(FE, f)));
      return /\{[^{}]*\bdataSource\s*\}/.test(src) || /(출처\s*[:：]|Data source)/.test(src);
    });
    expect(bad).toEqual([]);
  });
  it('native dialog(alert · confirm · prompt)를 부르지 않는다', () => {
    const bad = files.filter((f) => {
      const src = stripComments(read(join(FE, f)));
      const local = new Set(Array.from(src.matchAll(/\b(?:const|let|function)\s+(alert|confirm|prompt)\b/g)).map((m) => m[1]));
      return Array.from(src.matchAll(/(?<![.\w$])(?:window\.)?(alert|confirm|prompt)\s*\(/g)).some((m) => !local.has(m[1]) || /window\./.test(m[0]));
    });
    expect(bad).toEqual([]);
  });
  it('모델명을 화면 글로 내보내지 않는다', () => {
    const bad = files.filter((f) => /['"`>][^'"`<>]*\b(Opus|Sonnet|Haiku|Claude|Anthropic)\b[^'"`<>]*['"`<]/.test(stripComments(read(join(FE, f)))));
    expect(bad).toEqual([]);
  });
  // ★ 2026-11-21 Harold 「시험폰이라고 하면 우리의 비즈니스모델의 방식이 노출되잖아?」(0925 지시의 재발 · SpamFilterTestModal 머리 주석)
  //   고객이 보는 글 = 화면(.tsx · .ts) + 서버가 만드는 글(백엔드 전수) + 공개 정적 문서(public 의 .html). 주석은 뺀다(내부 설명은 써도 된다).
  //   대상은 소스에서 뽑는다(손 목록 0) — 새 화면 · 새 안내 글이 그 낱말을 쓰면 여기서 걸린다.
  it('스팸 검사의 방식(테스트폰 · 시험 폰 · 실제 휴대폰으로 · 검사폰 · 검사 단말)을 고객이 보는 글에 쓰지 않는다', () => {
    // ★ 2026-11-21 C150 넓힘(C149 빈틈) — 「검사폰 · 검사 단말」 이 식에 없어 고객 글 일곱 줄(직접발송 경고 창 · 수동 검사 창 셋 · 성과 화면 각주 · 여정 켜기 안내 · 결과표 이름)에 남았다
    const METHOD = /테스트\s*폰|시험\s*폰|실제\s*휴대폰으로|검사\s*폰|검사\s*단말/;
    const PUB = join(FE, '..', 'public');
    // 운영자 경보(sendSystemAlert = .env SYSTEM_ALERT_PHONES 로 가는 장애 통지) · 서버 로그(console.*)는 고객이 보는 글이 아니다 → 그 호출 자리만 구문 트리로 걷어 낸다
    const withoutOpsAlerts = (file: string, text: string): string => {
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
      const cuts: Array<[number, number]> = [];
      const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n) && (n.expression.getText(sf) === 'sendSystemAlert' || /^console\.(log|warn|error|info)$/.test(n.expression.getText(sf)))) cuts.push([n.getStart(sf), n.getEnd()]);
        else ts.forEachChild(n, visit);
      };
      visit(sf);
      return cuts.reduceRight((s, [a, b]) => s.slice(0, a) + s.slice(b), text);
    };
    const bad = [
      ...sourceFiles(FE, /\.tsx?$/).filter((f) => METHOD.test(stripComments(read(join(FE, f))))).map((f) => `frontend/src/${f}`),
      ...sourceFiles(BE, /\.ts$/).filter((f) => METHOD.test(stripComments(be(f))) && METHOD.test(stripComments(withoutOpsAlerts(f, be(f))))).map((f) => `backend/src/${f}`),
      ...sourceFiles(PUB, /\.html$/).filter((f) => METHOD.test(read(join(PUB, f)))).map((f) => `frontend/public/${f}`),
    ];
    expect(bad).toEqual([]);
  });
});

// ── R13 고객 글 생산자 출구 = 혜택 · 숫자 · 효능 거름 짝(★ 2026-10-24 세 채널 구조체크 ② · 설계서 docs/2026-10-24-efficacy-guard-design.md §7) ──
//   옛: 효능 판정은 문자 생성 · 한 줄 CT 에만 걸려 DM · 이메일 · 인앱 · AI 영업 · 형제 생산자 출구는 효능을 거르지 않았다(혜택 · 숫자만).
//   대상은 소스에서 기계로 뽑는다(함수 단위 · 라우터는 파일 단위) · 면제 = 이유 필수 · 낡은 면제 = 실패.
const EFFICACY_CT = ['claimsEfficacy', 'claimsInventedEfficacy', 'dropInventedEfficacy\\w*', 'pairClaimsInventedEfficacy', 'rewriteAddsFacts', 'headlineClaimsEfficacy', 'guardReadingSequence'];
const BENEFIT_CT = ['findInventedBenefits', 'replaceInventedBenefits\\w*', 'copyFactsExistInText', 'stripUnlicensedQuoteBenefits', 'findNewNumbers'];
interface FnUnit { key: string; file: string; name: string | null; body: string; start: number; end: number }
const RAW_AI_RE = /\bcallAIWithFallback\(|\bmessages(?:\s+as\s+any\))?\.(?:batches\.)?create\(/;
const RAW_AI_CALLEE_RE = /^(?:callAIWithFallback|.*\bmessages(?:\s+as\s+any\))?\)?\.(?:batches\.)?create)$/;
/**
 * ★ 1024 ② Codex 1R — 단위 = **구문 트리**로 뽑는다(정규식 선언 자르기는 클래스 메서드 · 이름 없는 기본 내보내기를 앞 함수에 섞었고 라우터는 파일째였다).
 *   이름 있는 함수 · 변수에 담은 함수 · 클래스 메서드 · 객체 속성 함수 · 기본 내보내기 · 라우터 주소 처리기(파일:방법 경로).
 * ★ Codex 2R — 단위의 글 = **자기 몸통**(안쪽 단위의 글을 뺀다). 안쪽 함수의 검사 · AI 호출이 바깥 단위를 통과시키지 않고,
 *   AI 호출은 그것을 품은 가장 안쪽 단위에 귀속한다. 인자로 넘긴 이름 없는 콜백은 그 자리에서 도는 바깥 단위의 몸통이다.
 */
type ImportMap = Map<string, { file: string; name: string }>;
/** 상대 경로 import → 파일 키(utils/x.ts · 폴더면 index.ts) */
function importTarget(file: string, spec: string): string {
  const parts = file.split('/').slice(0, -1);
  for (const seg of spec.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
  return parts.join('/');   // 확장자 없는 키 · resolve 가 .ts · /index.ts 를 붙여 찾는다
}
function unitsOfSource(file: string, text: string): { units: FnUnit[]; aiCalls: number[]; wrapperRefs: Array<{ name: string; pos: number }>; imports: ImportMap } {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const units: FnUnit[] = [];
  const aiCalls: number[] = [];
  const wrapperRefs: Array<{ name: string; pos: number }> = [];
  const imports: ImportMap = new Map();
  const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const push = (key: string, name: string | null, node: ts.Node) => units.push({ key: `${file}#${key}`, file, name, body: '', start: node.getStart(sf), end: node.getEnd() });
  const isFn = (n: ts.Node | undefined): boolean => !!n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));
  const visit = (node: ts.Node): void => {
    // ★ Codex 4R — import 바인딩(별칭 포함 · 상대 경로만 · 이름 풀이가 실제 바인딩을 따른다)
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith('.')
      && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
      const target = importTarget(file, node.moduleSpecifier.text);
      for (const el of node.importClause.namedBindings.elements) imports.set(el.name.text, { file: target, name: (el.propertyName ?? el.name).text });
    }
    if (ts.isFunctionDeclaration(node) && node.body) push(node.name ? node.name.text : `default@${lineOf(node)}`, node.name ? node.name.text : null, node);
    else if ((ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node)) && node.body) {
      const owner = ts.isClassLike(node.parent) && node.parent.name ? node.parent.name.text : `object@${lineOf(node)}`;
      push(`${owner}.${node.name.getText(sf)}`, node.name.getText(sf), node);
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isFn(node.initializer)) push(node.name.text, node.name.text, node);
    // ★ 2026-10-25 — 호출 인자로 넘긴 객체의 콜백 속성(runChargedAi({ run: () => … }) 꼴)은 그 자리에서 도는 바깥 단위의 몸통이다(위 설계 · 이름 없는 콜백과 같다)
    else if (ts.isPropertyAssignment(node) && isFn(node.initializer) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
      && !(ts.isObjectLiteralExpression(node.parent) && ts.isCallExpression(node.parent.parent))) push(`${node.name.text}@${lineOf(node)}`, node.name.text, node);
    else if (ts.isExportAssignment(node) && isFn(node.expression)) push(`default@${lineOf(node)}`, null, node);
    else if (file.startsWith('routes/') && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && /^(get|post|put|patch|delete)$/.test(node.expression.name.text) && node.arguments.length >= 2 && ts.isStringLiteralLike(node.arguments[0])) {
      push(`${node.expression.name.text.toUpperCase()} ${node.arguments[0].text}`, null, node);
    }
    if (ts.isCallExpression(node) && RAW_AI_CALLEE_RE.test(node.expression.getText(sf).replace(/\s+/g, ' '))) aiCalls.push(node.getStart(sf));
    // 래퍼 참조(부르기 · 값으로 넘기기) 후보 — 선언 이름 · import · export · 타입 자리는 아니다(래퍼 집합과는 scanSources 가 대조)
    if (ts.isIdentifier(node) && /^call[A-Z]\w*$/.test(node.text)
      && !(ts.isFunctionDeclaration(node.parent) || ts.isVariableDeclaration(node.parent) || ts.isImportSpecifier(node.parent) || ts.isExportSpecifier(node.parent) || ts.isTypeQueryNode(node.parent))) {
      wrapperRefs.push({ name: node.text, pos: node.getStart(sf) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  // 자기 몸통 = 제 범위에서 안쪽 단위 범위를 뺀 글(겹친 범위는 합친다)
  for (const u of units) {
    const inner = units.filter((o) => o !== u && o.start >= u.start && o.end <= u.end && (o.start > u.start || o.end < u.end)).sort((a, b) => a.start - b.start);
    let pos = u.start;
    let own = '';
    for (const o of inner) {
      if (o.start < pos) { pos = Math.max(pos, o.end); continue; }
      own += text.slice(pos, o.start);
      pos = o.end;
    }
    own += text.slice(pos, u.end);
    u.body = stripComments(own);
  }
  return { units, aiCalls, wrapperRefs, imports };
}
interface SourceScan { units: FnUnit[]; uncovered: string[]; imports: Map<string, ImportMap> }
let scanCache: SourceScan | null = null;
/** 전 소스 단위 + 어느 단위에도 덮이지 않은 AI 호출(파일:줄 · 0 이어야 한다) */
function scanSources(): SourceScan {
  if (scanCache) return scanCache;
  const units: FnUnit[] = [];
  const importsByFile = new Map<string, ImportMap>();
  const pending: Array<{ file: string; text: string; units: FnUnit[]; aiCalls: number[]; wrapperRefs: Array<{ name: string; pos: number }> }> = [];
  for (const dir of ['utils', 'services', 'routes']) {
    for (const rel of sourceFiles(join(BE, dir), /\.ts$/)) {
      const file = `${dir}/${rel}`;
      const text = be(file);
      const r = unitsOfSource(file, text);
      units.push(...r.units);
      importsByFile.set(file, r.imports);
      pending.push({ file, text, ...r });
    }
  }
  const wrappers = wrappersOf(units);
  const uncovered: string[] = [];
  for (const p of pending) {
    for (const pos of [...p.aiCalls, ...p.wrapperRefs.filter((r) => wrappers.has(r.name)).map((r) => r.pos)]) {
      if (p.units.some((u) => u.start <= pos && pos < u.end)) continue;
      uncovered.push(`${p.file}:${p.text.slice(0, pos).split('\n').length}`);
    }
  }
  scanCache = { units, uncovered, imports: importsByFile };
  return scanCache;
}
/** 래퍼 = 이름이 call 로 시작하고 날 AI 호출을 품은 함수(callOutreachAi · callAnthropic 꼴 · 참조로 넘겨도 잡는다) */
function wrappersOf(units: FnUnit[]): Set<string> {
  return new Set(units.filter((u) => u.name && /^call[A-Z]/.test(u.name) && RAW_AI_RE.test(u.body)).map((u) => u.name!));
}
/** 판정 이름 + 별칭(`const x = findNewNumbers` 꼴 · 부르기 전에 이름을 바꿔 시험을 비켜 가지 않게) */
function ctCallRe(names: string[], units: FnUnit[]): RegExp {
  const base = new RegExp(`^(?:${names.join('|')})$`);
  const aliases = new Set<string>();
  for (const u of units) for (const m of u.body.matchAll(/\b(?:const|let)\s+(\w+)\s*=\s*(\w+)\s*[;,)]/g)) if (base.test(m[2])) aliases.add(m[1]);
  return new RegExp(`\\b(?:${[...names, ...aliases].join('|')})\\(`);
}
/** (나) 분류 — AI 를 부르는 단위 중 효능 판정에 닿지 않는 것(그 단위 · 아래로 닫힘 · 부르는 쪽) */
function unclassifiedAiUnits(units: FnUnit[], all: FnUnit[], wrappers: Set<string>, imports: Map<string, ImportMap> = new Map()): { ai: FnUnit[]; unclassified: string[] } {
  const effRe = ctCallRe(EFFICACY_CT, all);
  const aiRe = new RegExp(`${wrappers.size ? `\\b(?:${[...wrappers].join('|')})\\b|` : ''}\\bmessages(?:\\s+as\\s+any\\))?\\.(?:batches\\.)?create\\(`);
  // ★ Codex 3R — 단위 = 파일 + 이름으로 푼다(이름만으로 합치면 다른 파일의 같은 이름 속성 함수가 도달을 빌려 준다).
  //   부른 이름 → 같은 파일의 그 이름 단위가 먼저 · 없으면 다른 파일의 선언(함수 · 변수 함수 · 메서드)만 · 객체 속성 함수 이름은 파일 밖으로 풀지 않는다.
  const isProp = (u: FnUnit) => /@\d+$/.test(u.key);
  const sameFile = new Map<string, FnUnit[]>();
  const globalDecl = new Map<string, FnUnit[]>();
  for (const u of all) {
    if (!u.name) continue;
    const k = `${u.file}\u0000${u.name}`;
    sameFile.set(k, [...(sameFile.get(k) || []), u]);
    if (!isProp(u)) globalDecl.set(u.name, [...(globalDecl.get(u.name) || []), u]);
  }
  // ★ Codex 4R — import 로 바인딩이 정해진 이름 = 그 파일의 그 선언만(별칭 따라감) · 같은 파일 → 다른 파일 선언 순
  const resolve = (file: string, name: string): FnUnit[] => {
    const imp = imports.get(file)?.get(name);
    if (imp) return (sameFile.get(`${imp.file}.ts\u0000${imp.name}`) ?? sameFile.get(`${imp.file}/index.ts\u0000${imp.name}`) ?? []).filter((u) => !isProp(u));
    return sameFile.get(`${file}\u0000${name}`) ?? globalDecl.get(name) ?? [];
  };
  // ★ Codex 5R — 부름 = 이름 + 속성 호출인가(x.y( · x?.y( ). 속성 호출에는 import 바인딩을 붙이지 않는다(받는 객체가 다르다) ·
  //   같은 파일의 그 이름 단위 → 없으면 다른 파일의 클래스 메서드만 · 그 밖은 풀지 않는다(검사 없는 것으로 남는다 = fail-closed).
  type Call = { name: string; prop: boolean };
  const isMethod = (u: FnUnit) => (u.key.split('#')[1] || '').includes('.');
  const calls = new Map<FnUnit, Call[]>(all.map((u) => {
    const seen = new Map<string, Call>();
    for (const m of u.body.matchAll(/(\.\s*)?\b(\w+)\s*\(/g)) { const c = { name: m[2], prop: !!m[1] }; if (c.name !== u.name) seen.set(`${c.prop ? '.' : ''}${c.name}`, c); }
    return [u, Array.from(seen.values())];
  }));
  const resolveCall = (file: string, c: Call): FnUnit[] => (c.prop
    ? (sameFile.get(`${file}\u0000${c.name}`) ?? (globalDecl.get(c.name) || []).filter(isMethod))
    : resolve(file, c.name));
  const reach = new Set<FnUnit>(all.filter((u) => effRe.test(u.body)));
  for (let changed = true; changed;) {
    changed = false;
    for (const u of all) {
      if (reach.has(u)) continue;
      // 같은 이름이 여럿으로 풀리면(바인딩을 확정 못 함) **전부** 검사에 닿아야 닿은 것이다(하나가 안전하다고 통과시키지 않는다)
      if ((calls.get(u) || []).some((c) => { const ts2 = resolveCall(u.file, c); return ts2.length > 0 && ts2.every((t) => reach.has(t)); })) { reach.add(u); changed = true; }
    }
  }
  const ai = units.filter((u) => !(u.name && wrappers.has(u.name)) && aiRe.test(u.body));
  const unclassified = ai.filter((u) => {
    if (reach.has(u)) return false;
    // 부르는 쪽 = 그 이름을 불러 이 단위로 풀리는 단위(같은 규칙)
    //   바인딩이 이 단위 하나로 정해지는 호출만 부르는 쪽이다(같은 이름 여럿이면 어느 쪽인지 모른다)
    const callers = u.name ? all.filter((v) => v !== u && (calls.get(v) || []).some((c) => { if (c.name !== u.name) return false; const ts2 = resolveCall(v.file, c); return ts2.length === 1 && ts2[0] === u; })) : [];
    return !callers.some((v) => reach.has(v));
  }).map((u) => u.key);
  return { ai, unclassified: Array.from(new Set(unclassified)) };
}
/** 혜택 · 숫자 판정을 부르지만 고객 글 판정이 아닌 쓰임(이유 필수 · 늘리면 이유를 적는다) */
const R13_PAIR_EXEMPT: Record<string, string> = {
  'utils/event-brief.ts#copyFactsExistInText': '혜택 판정의 정의(판정 함수 자체)',
  'utils/sales-outreach-exemplar-mask.ts#maskExemplarText': 'AI 영업 예시 가리기(프롬프트 재료 · 고객에게 나가지 않는다)',
  'utils/sales-outreach-jobs.ts#stripMaterialForPrompt': '프롬프트 재료 정리(모델이 면허 밖 혜택을 보지 않게 · 고객에게 나가지 않는다)',
  'utils/sales-outreach-copy-guard.ts#stripUnlicensedQuoteBenefits': '혜택 판정의 정의(AI 영업 전용 글자 대조 거름 함수 자체 · 1101 B1-1 에 copy-benefit-detector 에서 옮김)',
  'utils/spam-fix/fix-whole.ts#wholeUnfit': '효능 판정이 든 checkRefined 를 먼저 지난다(혜택 → 숫자 → 효능 → 사라진 숫자 차례) · 여기서 따로 부르는 혜택 · 숫자 함수는 버린 까닭을 적고 여러 번 적은 같은 숫자를 가리는 데만 쓴다(★1227 C202)',
  'utils/sns-caption-ai.ts#keepPhotoSafeSentences': '사진 초안 문장 거름 도우미 · 부르는 쪽(같은 파일 499~501)이 같은 면허로 dropInventedEfficacy 를 바로 건다',
};
/** AI 를 부르지만 고객에게 나가는 글을 만들지 않는 자리(이유 필수 · 새 AI 호출은 분류 전까지 실패) */
const R13_AI_NOT_COPY: Record<string, string> = {
  'utils/video-cf.ts#writeCfPrompt': '영상 엔진에 넘기는 숨은 영어 프롬프트(대사 = 판정 통과한 대본 글자 그대로 · cfLineCheck 가 한 글자라도 다르면 던짐 · 고객 글 아님 · §26-8 B-3)',
  'utils/video-cf-tools.ts#judgeFramesAI': '영상 화면 판정(장면마다 걸린 꼴 목록 · 글을 쓰지 않는다 · §26-8 C-5)',
  // ★ C197 출연(여러 명) 짝 = 위 둘과 같은 까닭 · 사진 읽기 = 닫힌 칸(얼굴 · 종류 · 누구 것 · 길이 · 영어 낱말 · 생김새) · 생김새 = 엔진 글에만 들어감
  'utils/video-cf.ts#writeCfCastPrompt': '출연 영상 엔진에 넘기는 숨은 영어 프롬프트(대사 = 판정 통과한 대본 글자 그대로 · cfCastLineCheck 가 한 글자 · 말하는 사람이라도 다르면 던짐 · 고객 글 아님 · C197 §3-7)',
  'utils/video-cf-tools.ts#judgeCastFramesAI': '출연 영상 화면 판정(장마다 사람 번호 · 상품 번호 · 걸린 꼴 목록 · 글을 쓰지 않는다 · C197 §3-8)',
  // ★1228 C214 상품 CF · 로고 = 숨은 영어 프롬프트 · 네모 · 맞음 · 다름 답뿐(고객 글 0)
  'utils/video-cf.ts#writeCfProductPrompt': '상품 CF 엔진에 넘기는 숨은 영어 프롬프트(소리 · 대사 0 · 혜택 말 = 공통 판정 partIssue 가 버림 · 고객 글 아님 · C214 §5)',
  'utils/video-cf-tools.ts#judgeProductFramesAI': '상품 CF 화면 판정(장마다 걸린 꼴 목록 · 글을 쓰지 않는다 · C214 §5)',
  'utils/video-cf-mark.ts#readMark': '상품 로고 · 여밈 읽기(네모 · 왼 · 오른 답뿐 · 글을 쓰지 않는다 · C214 §2-1)',
  'utils/video-cf-mark.ts#judgeMarks': '완성 원본의 로고 대조(같음 · 다름 · 뒤집힘 답뿐 · 글을 쓰지 않는다 · C214 §2-4)',
  'utils/video-cf-mark.ts#judgeProductShape': '상품 CF 컷마다 고객 사진과 견주기(예 · 아니오 네 칸 · 적은 모습 글은 판정 뒤 버림 · 고객 글 아님 · C224 §4-8)',
  'utils/video-cf-mark.ts#prepareCfPhoto': '올린 사진에서 상품만 남기기(같은 상품인가 예 · 아니오뿐 · 글을 쓰지 않는다 · C214 §3)',
  'utils/event-page/ep-ai.ts#readEpLine': '행사 페이지 템플릿 고르기(답 = 원장 템플릿 id 셋 · 목록 밖 id 버림 · 글을 쓰지 않는다 · 할인 · 기간 = 사람 칸 · C199 §6-1)',
  'utils/video-cf-photo.ts#readCfPhotoOnce': '상품 사진 읽기(닫힌 칸 답 · 표 밖 값 = 버림 · 이름 · 생김새의 한글 · 숫자 · 혜택 말 = 그 마디만 뺌 · 생김새 영어 = 엔진 글에만 · 고객 글 아님 · C197 §3-3)',
  'utils/video-cf-photo.ts#readCfPhoto': '위 읽기를 같은 사진마다 하나로 묶는 입구(동시에 물으면 같은 답 · 스스로 AI 를 부르거나 글을 쓰지 않는다)',
  'utils/video-cf-photo.ts#cfReadPhotos': '사진 읽기 답(readCfPhoto) → 사진 칸 표시용 닫힌 칸 · 짝 먼저 채우기 · 글을 쓰지 않는다 · C197 §3-3',
  'utils/studio-design.ts#writeDesignScene': '의뢰서 장면 · 서체 줄(그림 엔진에 넘기는 숨은 프롬프트 · 그림 속 글 = 사람이 확인한 문구 칸 셋만 · 고객 글 아님 · §26-7 A-3)',
  'routes/ai-memory.ts#POST /search-natural': '회사 메모리 검색 답(관리 화면)',
  'routes/ai-memory.ts#POST /brand-voice/extract-guideline': '브랜드 보이스 지침 추출(설정 값 · 고객 글 아님)',
  'routes/ai-usage.ts#POST /search-natural': '사용량 검색 답(관리 화면)',
  'routes/ai.ts#POST /operator/marketing-calendar/generate': '연간 기획 달력(회사 화면 · 캠페인 문안은 생성기가 따로 만든다)',
  'routes/ai.ts#POST /operator/marketing-calendar/regenerate-month': '연간 기획 달력 한 달 다시 만들기(회사 화면)',
  // ★ 2026-11-21 C152 — 옛 routes/ai.ts POST /operator/explain 의 몸통을 옮긴 자리(한 줄로 묻기의 답 주소도 이 함수를 부른다)
  'services/ask-answer.ts#runCompanyExplain': '수치 질문의 답(담당자가 화면에서 읽는 설명 · 고객에게 나가는 글이 아니다)',
  'routes/analysis.ts#POST /run': '분석 인사이트(화면 설명)',
  'routes/upload.ts#POST /mapping': '업로드 컬럼 매핑',
  'utils/ai-column-mapper.ts#suggestVarColumnsWithAi': '변수 컬럼 매핑',
  'utils/inbound-sms.ts#pickKbItemByAi': '답장 상담의 답변 항목 고르기(★1114 C133 F5 · 출력 = 번호 하나 · 고객에게 나가는 글은 회사가 등록한 글 그대로라 AI 가 쓴 글자가 0)',
  'utils/ai-column-mapper.ts#mapColumnsWithAiWithAi': '컬럼 매핑(★1025 성공 뒤 차감 감싸기로 안쪽 이름)',
  'utils/ai-mapping.ts#callAiMapping': '컬럼 매핑',
  'utils/ai-memory-accumulator-worker.ts#accumulateAvoidPatterns': '회사 메모리 학습(피할 표현 목록)',
  'utils/ai-segment-generator.ts#convertNaturalLanguageToFilterWithAi': '자연어 → 필터 변환(★1025 성공 뒤 차감 감싸기로 안쪽 이름)',
  'utils/best-copy-miner.ts#judgeBatch': '문안 판정 점수(글을 쓰지 않는다)',
  'utils/billing-080.ts#extractKtStatement': '청구서 값 뽑기',
  'utils/biz-registration-extract.ts#extractBizRegistration': '사업자등록증 값 뽑기',
  'utils/company-daily-brief.ts#generateCompanyDailyBrief': '회사 관리자 일보(직원 화면 · 고객 발송 아님)',
  'utils/email-ai.ts#analyzeSpamRisk': '스팸 위험 진단(화면 · 고치기는 사람이)',
  'utils/email-ai.ts#buildPerformanceInsight': '성과 인사이트(화면)',
  'utils/email-ai.ts#buildEmailAccountInsight': '계정 인사이트(화면)',
  'utils/help-answer.ts#answerHelpQuestion': '도움말 답(사용 안내)',
  'utils/inapp-explainer.ts#explainInAppMessage': '인앱 성과 설명(화면)',
  'utils/industry-formula.ts#distillIndustryFormula': '업종 공식 학습(내부)',
  'utils/journey-trigger-suggest.ts#suggestJourneyTrigger': '여정 시작 신호 추천(값)',
  'utils/multi-goal-decisioning.ts#analyzeGoalConflicts': '목표 충돌 분석(화면)',
  'utils/performance-quick-action.ts#generateQuickAction': '성과 빠른 조치 제안(목표 · 말투 · 시각 · 문안은 생성기가 만든다)',
  'utils/sales-outreach-produce.ts#transcribeBannerLines': '배너 글 전사(원문 읽기 · 면허 출처 검사가 따로 본다)',
  'utils/sales-outreach-produce.ts#scoreOutreachPoster': '포스터 점수 판정(글을 쓰지 않는다)',
  // ★ 1206 Team §26-3 J-2 — 고르기 AI 가 matchAlimtalkTemplate 에서 두 단위(목적 고르기 · 순위)로 나뉨(같은 일 · 새 글 0)
  'utils/alimtalk-ai-matcher.ts#pickPurpose': '알림톡 발송 목적 고르기(정해진 목록 값 하나 · 새 글을 쓰지 않는다)',
  'utils/alimtalk-ai-matcher.ts#rankWithAi': '알림톡 승인 템플릿 순위 매기기(승인된 글 그대로 · 새 글을 쓰지 않는다)',
  'utils/cdp-fusion-explainer.ts#explainCdpDiagnostics': '고객 데이터 진단 설명(화면)',
  'utils/crm-agency-proposal.ts#analyzeAgencyIntakeImages': '대행 접수 이미지 판독(원문 읽기 · 제안서 문안 거름은 normalizeProposal)',
  'utils/journey-interview-ai.ts#parseJourneyIntent': '여정 의도 해석(값 뽑기)',
  'utils/performance-explainer.ts#explainPerformance': '성과 설명(화면)',
  'utils/sales-outreach-jobs.ts#runCrawlAndAnalyzeMetered': '홈페이지 행사 인용 분석(원문 글자 그대로 · 서버가 부분 문자열 대조)',
  'utils/sales-outreach-produce.ts#classifyOutreachImages': '이미지 분류 판정',
  'utils/sales-outreach-produce.ts#judgePersonInImage': '이미지 인물 판정',
  'utils/sales-outreach-produce.ts#scoreDmCapture': 'DM 화면 점수 판정',
  'services/ai.ts#suggestSegmentForObjective': '세그먼트 조건 제안',
  'services/ai.ts#translateObjectiveToConditions': '목표 → 조건 변환',
  'utils/event-image-extract.ts#extractEventsFromImages': '행사 이미지 값 뽑기(원문 읽기 · 생성기 근거는 사람이 확인한 원문)',
  'utils/event-image-extract.ts#extractProductShot': '제품 상세 스샷의 제품명 · 사진 자리 읽기(보이는 글자 그대로 · 지어낸 글 0 · 페이지에 쓰기 전 pitchProductName 혜택 거름 · 직원이 확인 · 고칠 수 있음 · 2026-12-03 맞춤 제안)',
  'utils/spell-check.ts#runSpellCheck': '맞춤법 교정 후보(변경 20자 · 편집 거리 상한 · 사람이 하나씩 누를 때만 고친다)',
};
describe('R13 고객 글 생산자 출구 = 혜택 · 숫자 · 효능 거름 짝', () => {
  const { units: allUnits, uncovered } = scanSources();
  const units = allUnits.filter((u) => u.file !== 'utils/copy-benefit-detector.ts');
  const wrappers = wrappersOf(allUnits);
  it('단위 뽑기 계약 — 클래스 메서드 · 이름 없는 기본 내보내기 · 라우터 주소마다 · 덮이지 않은 AI 호출 0', () => {
    expect(uncovered, '어느 단위에도 덮이지 않은 AI 호출').toEqual([]);
    const sample = [
      "import { callAIWithFallback } from '../services/ai';",
      'class Gen { async make() { return callAIWithFallback({}); } }',
      'export default async () => callAIWithFallback({});',
      "router.post('/a', async (req: any, res: any) => { const t = await callAIWithFallback({}); res.json(claimsInventedEfficacy(t, '')); });",
      "router.post('/b', async (req: any, res: any) => { const t = await callAIWithFallback({}); res.json(t); });",
      "export function mkProbeDeps() { return { checkProbe: (t: string) => claimsInventedEfficacy(t, ''), makeProbeCopy: async () => callAIWithFallback({}) }; }",
    ].join('\n');
    const fx = unitsOfSource('routes/fixture.ts', sample);
    expect(fx.units.map((u) => u.key)).toEqual(expect.arrayContaining(['routes/fixture.ts#Gen.make', 'routes/fixture.ts#default@3', 'routes/fixture.ts#POST /a', 'routes/fixture.ts#POST /b']));
    const r = unclassifiedAiUnits(fx.units, [...allUnits, ...fx.units], wrappers);
    expect(r.unclassified.sort()).toEqual(['routes/fixture.ts#Gen.make', 'routes/fixture.ts#POST /b', 'routes/fixture.ts#default@3', 'routes/fixture.ts#makeProbeCopy@6']);
    expect(fx.aiCalls.length).toBe(5);
    // 자기 몸통 — 바깥 함수 글에 안쪽 속성 함수의 검사 · 호출이 섞이지 않는다
    expect(fx.units.find((u) => u.key === 'routes/fixture.ts#mkProbeDeps')!.body).not.toMatch(/claimsInventedEfficacy|callAIWithFallback/);
    // ★ Codex 3R — 다른 파일의 같은 이름 속성 함수가 도달을 빌려 주지 않는다(파일 + 이름 풀이)
    const fa = unitsOfSource('utils/fixture-a.ts', 'const rawDeps = {\n  sanitize: (x: string) => x,\n  generateProbeA: async () => rawDeps.sanitize(await callAIWithFallback({})),\n};');
    const fb = unitsOfSource('utils/fixture-b.ts', "const safeDeps = { sanitize: (x: string) => claimsInventedEfficacy(x, '') };");
    const two = unclassifiedAiUnits(fa.units, [...allUnits, ...fa.units, ...fb.units], wrappers);
    expect(two.unclassified).toEqual(['utils/fixture-a.ts#generateProbeA@3']);
    // ★ Codex 4R — 같은 파일의 같은 이름 둘(하나만 안전) · import 별칭(as sanitize)은 실제 바인딩을 따른다
    const same = unitsOfSource('utils/fixture-c.ts', "const rawDeps = {\n  sanitize: (x: string) => x,\n  generateProbeC: async () => rawDeps.sanitize(await callAIWithFallback({})),\n};\nconst safeDeps = { sanitize: (x: string) => claimsInventedEfficacy(x, '') };");
    expect(unclassifiedAiUnits(same.units, [...allUnits, ...same.units], wrappers).unclassified).toEqual(['utils/fixture-c.ts#generateProbeC@3']);
    const fd = unitsOfSource('utils/fixture-d.ts', 'export const pass = (x: string) => x;');
    const fe = unitsOfSource('utils/fixture-e.ts', "import { pass as sanitize } from './fixture-d';\nexport async function generateProbeE() { return sanitize(await callAIWithFallback({})); }");
    const imp = new Map([['utils/fixture-e.ts', fe.imports]]);
    expect(unclassifiedAiUnits(fe.units, [...allUnits, ...fd.units, ...fe.units], wrappers, imp).unclassified).toEqual(['utils/fixture-e.ts#generateProbeE']);
    // ★ Codex 5R — 안전한 함수를 import 한 파일의 같은 이름 속성 호출(rawDeps.sanitize)은 그 import 로 풀리지 않는다
    const fs1 = unitsOfSource('utils/fixture-safe.ts', "export function sanitize(x: string) { return claimsInventedEfficacy(x, ''); }");
    const fg = unitsOfSource('utils/fixture-g.ts', "import { sanitize } from './fixture-safe';\nconst rawDeps = {\n  sanitize: (x: string) => x,\n  generateProbeG: async () => rawDeps.sanitize(await callAIWithFallback({})),\n};\nexport const use = (t: string) => sanitize(t);");
    const imp2 = new Map([['utils/fixture-g.ts', fg.imports]]);
    expect(unclassifiedAiUnits(fg.units, [...allUnits, ...fs1.units, ...fg.units], wrappers, imp2).unclassified).toEqual(['utils/fixture-g.ts#generateProbeG@4']);
  });
  it('(가) 혜택 · 숫자 판정을 부르는 단위는 효능 판정(또는 rewriteAddsFacts · 어댑터)도 부른다', () => {
    const effRe = ctCallRe(EFFICACY_CT, allUnits);
    const benefitRe = ctCallRe(BENEFIT_CT, allUnits);
    const cand = Array.from(new Set(units.filter((u) => benefitRe.test(u.body) && !effRe.test(u.body)).map((u) => u.key)));
    expect(cand.filter((k) => !(k in R13_PAIR_EXEMPT))).toEqual([]);
    expect(Object.keys(R13_PAIR_EXEMPT).filter((k) => !cand.includes(k)), '낡은 면제').toEqual([]);
    // (라) 바닥값 — 뽑기가 깨져 0개로 초록 통과하지 않게
    expect(units.filter((u) => benefitRe.test(u.body)).length).toBeGreaterThanOrEqual(25);   // 1024 실측 28(구문 트리 · 자기 몸통 단위)
  });
  it('(나) AI 를 부르는 단위 = 효능 판정에 닿거나(그 단위 · 아래로 · 부르는 쪽) 「고객 글 아님」 면제', () => {
    const { ai, unclassified } = unclassifiedAiUnits(units, allUnits, wrappers, scanSources().imports);
    expect(unclassified.filter((k) => !(k in R13_AI_NOT_COPY))).toEqual([]);
    expect(Object.keys(R13_AI_NOT_COPY).filter((k) => !unclassified.includes(k)), '낡은 면제').toEqual([]);
    expect(wrappers.has('callOutreachAi') && wrappers.has('callAnthropic'), '래퍼 뽑기').toBe(true);
    expect(ai.length).toBeGreaterThanOrEqual(80);   // ★1025 죽은 AI 함수 지움(묶음 F · 실측 84) · (라) 1024 실측 95(구문 트리 단위 · 안쪽 함수 포함)
  });
  it('(마) 고객 글을 만드는 생성 프롬프트는 효능 상수를 품는다(같은 문안은 한 곳) · AI 영업 예시에 효능 문장 0', async () => {
    const effRe = ctCallRe(EFFICACY_CT, allUnits);
    // 효능 판정을 직접 부르는 AI 호출 단위의 파일 = 고객 글 생산자 파일 · 그 파일은 상수를 쓴다(그림 헤드라인 한 줄 지시 · 한 줄 CT 는 자기 지시문을 소유)
    const own: Record<string, string> = {
      'utils/line-headline.ts': '그림 헤드라인 한 줄 전용 지시(16자 · 혜택 말 금지와 한 문장 · 판정은 claimsEfficacy)',
      'utils/one-line-ct/ai.ts': '한 줄 CT 지시문(효능 금지 줄 소유 · 1023 설계서) · 판정은 같은 CT',
    };
    const aiFiles = new Set(units.filter((u) => /\bcall(?:AIWithFallback|OutreachAi|Anthropic)\b/.test(u.body)).map((u) => u.file));
    const files = new Set(units.filter((u) => aiFiles.has(u.file) && effRe.test(u.body)).map((u) => u.file));
    const bad = [...files].filter((f) => !(f in own) && !/\bEFFICACY_(?:PROMPT_RULES|REWRITE_RULE|RETRY_HINT)\b/.test(be(f)));
    expect(bad).toEqual([]);
    expect(files.size).toBeGreaterThanOrEqual(15);
    const { OUTREACH_EXEMPLAR_SEED } = await import('../sales-outreach-exemplar-seed');
    const { claimsEfficacy } = await import('../copy-benefit-detector');
    const lines = Object.values(OUTREACH_EXEMPLAR_SEED).flat().flatMap((t) => String(t).split('\n').map((l) => l.replace(/^\s*[a-z_]+:\s*/, '')));
    expect(lines.filter((l) => claimsEfficacy(l))).toEqual([]);
    expect(be('utils/sales-outreach-exemplars.ts')).toMatch(/\bEFFICACY_PROMPT_RULES,/);
  });
});

// ── R14 감지했는데 사람에게 안 닿음 ─────────────────────────────────
// ★ 2026-10-25 hanjul03 멈춤: 65번이 10분 만에 잡고도 화면에만 적었고, 운영자 문자는 16번 라인 → 65번 한 길이었다.
//   운영 스크립트의 경보는 공용 입구 scripts/ops-alert.sh(문자 + 메일 두 길) 하나로만 나간다.
//   대상 = scripts/ 아래 셸 · JS 전수(소스에서 기계로 뽑는다 · 주석 줄 제외).
const SCRIPTS = join(BE, '..', '..', '..', 'scripts');
/** 경보 명령을 직접 실행하는 꼴($ALERT_CMD · ${ALERT_CMD} · localhost 알림 주소) */
const DIRECT_ALERT = /\$\{?ALERT_CMD\b|\/api\/internal\/(?:dist-)?alert\b/;
const R14_OWNER = 'ops-alert.sh';
describe('R14 감지했는데 사람에게 안 닿음 — 운영 경보 = 공용 입구(문자 + 메일)', () => {
  const files = (readdirSync(SCRIPTS, { recursive: true }) as string[])
    .map((f) => String(f).replace(/\\/g, '/'))
    .filter((f) => /\.(sh|js|mjs)$/.test(f) && !/(^|\/)tests\//.test(f));
  it('대상이 비어 있지 않다(뽑기가 죽지 않았다)', () => {
    expect(files).toEqual(expect.arrayContaining(['backup.sh', 'backup-monitor.sh', 'monitor-dist.sh', 'ops-alert.sh', 'agent-watchdog/agent-watchdog.js']));
  });
  it('공용 입구 밖에서 경보 명령을 직접 부르지 않는다', () => {
    const bad = files.filter((f) => f !== R14_OWNER).flatMap((f) => {
      const src = read(join(SCRIPTS, f));
      const code = /\.sh$/.test(f)
        ? src.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')
        : stripComments(src);
      return DIRECT_ALERT.test(code) ? [f] : [];
    });
    expect(bad).toEqual([]);
  });
  it('공용 입구는 두 길(문자 · 메일)을 각각 시도하고 한 길 실패가 다른 길을 막지 않는다', () => {
    const src = read(join(SCRIPTS, R14_OWNER));
    // ★1217 경보 정리 A안 — 길 고르기(OPS_ALERT_CHANNELS · 기본 = 둘 다 · 아침 묶음 = 메일만)가 들어와도 두 길은 각각 시도한다
    expect(src).toMatch(/OPS_ALERT_CHANNELS:-sms,mail/);
    expect(src).toMatch(/then send_sms && sms_ok=1;[^\n]*fi\nif [^\n]*then send_mail && mail_ok=1;/);
    expect(src).toMatch(/curl -K -/); // 비밀번호는 명령 인자에 싣지 않는다
    expect(src).not.toMatch(/--user\s/);
  });
  it('경보를 내는 스크립트는 공용 입구를 부른다', () => {
    for (const f of ['backup.sh', 'backup-monitor.sh', 'monitor-dist.sh', 'security-watch.sh']) expect(read(join(SCRIPTS, f)), f).toMatch(/OPS_ALERT=.*ops-alert/);   // ★1027 보안 감시
    expect(read(join(SCRIPTS, 'agent-watchdog', 'agent-watchdog.js'))).toMatch(/OPS_ALERT: '\/usr\/local\/bin\/ops-alert'/);
  });
});

// ════════════════════════════════════════════════════════════════════
// ★ 2026-10-25 여정 구조체크 2차(설계서 docs/2026-10-25-journey-structure-check-2-design.md §4 · 재발 방지 설계 docs/2026-10-25-no-recurrence-system-design.md)
//   기계 시험이 덮던 뿌리(R2 · R4 · R7 · R9 · R10 · R13)는 2차에서 결함 0 · 안 덮던 R1 · R6 · R8 · R12 · R11 에서 결함이 나왔다 → 여정까지 넓힌다.
//   대상은 소스에서 기계로 뽑는다(손 등재 표 0) · 면제 = 이유 필수 · 낡은 면제 = 실패.
// ════════════════════════════════════════════════════════════════════
const BE_FILES = sourceFiles(BE, /\.ts$/);
const JOURNEY_UTILS = BE_FILES.filter((f) => /^utils\/journey-[\w-]+\.ts$/.test(f));
/** SQL 글(백틱 안) 전부 · 줄 번호 */
function sqlTemplates(src: string): Array<{ sql: string; line: number }> {
  const out: Array<{ sql: string; line: number }> = [];
  const re = /`([^`]*)`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push({ sql: m[1], line: src.slice(0, m.index).split('\n').length });
  return out;
}

// ── R15 죽은 주소(새 · 세 번째: 1023 여정 #13 · 1024 자동 마케팅 13 · 1025 여정 #10) ──
describe('R15 죽은 주소 — 여정 주소마다 화면 · SDK 호출이 있다', () => {
  const SDK = join(BE, '..', '..', 'sdk-js', 'src');
  const callers = [
    ...sourceFiles(FE, /\.(ts|tsx)$/).map((f) => read(join(FE, f))),
    ...sourceFiles(SDK, /\.ts$/).map((f) => read(join(SDK, f))),
  ].map(stripComments).join('\n');
  const ai = stripComments(be('routes/ai.ts'));
  const routes = routeBlocks(ai).filter((b) => /^\/operator\/(journeys|preview-target-samples|grade-ranks)/.test(b.path));
  const urlRe = (path: string) => new RegExp('/api/ai' + path.split(/(:\w+)/).map((p) => (p.startsWith(':') ? "(?:\\$\\{[^}]+\\}|[^/'\"`?]+)" : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('') + "(?=['\"`?]|\\$\\{)");
  // 작업대 동작 메뉴 = `/${mode}` 로 부른다(모드 = JourneyActionMode · 지우기 = DELETE 여정 주소)
  const ws = read(join(FE, 'components/journey/workspace/JourneyWorkspace.tsx'));
  const modes = ((read(join(FE, 'components/journey/JourneyActionConfirmModal.tsx')).match(/export type JourneyActionMode = ([^;]+);/) || [])[1] || '')
    .split('|').map((x) => x.trim().replace(/'/g, '')).filter(Boolean);
  const dynamicAction = (path: string) => {
    const m = /^\/operator\/journeys\/:id\/(\w+)$/.exec(path);
    return !!m && modes.includes(m[1]) && ws.includes("`/api/ai/operator/journeys/${journeyId}${mode === 'delete' ? '' : `/${mode}`}`");
  };
  it('여정 주소를 뽑았다(뽑기가 죽지 않았다)', () => {
    expect(routes.length).toBeGreaterThanOrEqual(50);
    expect(modes).toEqual(expect.arrayContaining(['archive', 'unarchive', 'end', 'pause']));
  });
  // ★ 1216 C189 구현 1R #5 — 지금 화면은 /v2 를 부른다 · 옛 주소 = 배포 전에 열어 둔 옛 화면(옛 번들)이 부른다(보낼 때 = now 고정 · 종전 그대로) · 하나씩 켜기는 Team 다리(aiHandlers.journeyActivate)도 같은 처리
  const OLD_BUNDLE: Record<string, string> = {
    'POST /operator/journeys/:id/activate': '옛 화면 하나씩 켜기 · Team 다리 처리 함수(now)',
    'POST /operator/journeys-activate-batch': '옛 화면 모두 켜기(now)',
  };
  it('주소마다 화면 · SDK 에서 부르는 곳이 있다(없으면 지운다 · 남기면 같은 일을 하는 다른 길과 두 벌)', () => {
    const dead = routes.filter((b) => !urlRe(b.path).test(callers) && !dynamicAction(b.path)).map(key);
    expect(dead.filter((k) => !OLD_BUNDLE[k])).toEqual([]);
    expect(Object.keys(OLD_BUNDLE).filter((k) => !dead.includes(k))).toEqual([]);   // 낡은 면제 = 실패(화면이 옛 주소를 다시 부르면 지운다)
    for (const k of Object.keys(OLD_BUNDLE)) expect(routes.map(key), k).toContain(k);
  });
});

// ── R16 DB 날짜 칸 = 글자(새 · 세 번째: 0726 발송통계 · 1020 마지막 날 · 1025 날짜축 하루 앞당김) ──
describe('R16 DB 날짜 칸을 시각으로 읽음 — 날짜축 기준일은 글자(YYYY-MM-DD)로 읽고 글자로 계산한다', () => {
  it('날짜 함수 셋은 글자(AnchorDay)만 받는다 · 날짜축 워커는 ::text 로 읽는다 · Date 를 넘기는 부르기 0', () => {
    const st = be('utils/send-time-util.ts');
    expect(st).toContain('export type AnchorDay = string;');
    expect(st).toMatch(/export function computeAnchorStepRunAt\(\s*anchorDay: AnchorDay,/);
    expect(st).toMatch(/export function computeNextAnchor\([\s\S]{0,120}current: AnchorDay,/);
    expect(st).toMatch(/export function isAnchorCycleComplete\([\s\S]{0,80}anchorDay: AnchorDay,/);
    expect(be('utils/journey-anchor-scheduler.ts')).toContain('anchor_date::text AS anchor_day');
    const bad: string[] = [];
    for (const f of BE_FILES) {
      const src = stripComments(be(f));
      for (const m of src.matchAll(/(?<!function\s)\b(computeAnchorStepRunAt|computeNextAnchor|isAnchorCycleComplete)\(([^;]*?)\)/g)) {
        if (/\.anchor_date\b|new Date\(/.test(m[2])) bad.push(`${f} ${m[1]}(${m[2].slice(0, 60)})`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('DB 모양(글자) 기준일 = 그날 보낸다 · 연 반복은 같은 날', async () => {
    const { computeAnchorStepRunAt, computeNextAnchor } = await import('../send-time-util');
    expect(computeAnchorStepRunAt('2026-10-30', 0, 10).toISOString()).toBe('2026-10-30T01:00:00.000Z');
    expect(computeAnchorStepRunAt('2026-10-30', 7, 10).toISOString()).toBe('2026-10-23T01:00:00.000Z');
    expect(computeNextAnchor('yearly', null, '2026-10-30')).toBe('2027-10-30');
  });
});

// ── R1 같은 사실 두 벌 — 여정 실행 넣는 곳 · 진입 뒤 구매 · 조건 칸 목록 ──
describe('R1 여정 — 실행 넣는 곳마다 같은 진입 규칙 · 같은 판정 한 곳', () => {
  const inserters = BE_FILES.filter((f) => /INSERT INTO journey_executions/.test(stripComments(be(f))));
  it('실행 넣는 파일을 뽑았다', () => {
    expect(inserters).toEqual(expect.arrayContaining(['utils/journey-trigger-watcher.ts', 'utils/journey-reentry-worker.ts', 'utils/journey-anchor-scheduler.ts']));
  });
  it('넣는 곳마다 상한 판정(entryCapExceeded) · 작성자 범위 · 첫 칸 보낼 시각(재진입 = 옛 결함: 셋 다 없었다)', () => {
    const bad: string[] = [];
    for (const f of inserters) {
      const src = stripComments(be(f));
      if (!/\bentryCapExceeded\(/.test(src)) bad.push(`${f} 상한 판정 없음`);
      if (!/\bgetJourneyOwnerScopeSql\(/.test(src)) bad.push(`${f} 작성자 범위 없음`);
      // ★ 2026-11-02 첫 칸 시각 = firstRunAtFor(갈래 · calculateNextRunAt 을 감싼 CT · 설계서 docs/2026-11-02-journey-batch-send-design.md 3-2)
      // ★ 2026-12-01 C170 A — 날짜 기준 = 그날 칸 CT anchorStepsOn(computeAnchorStepRunAt 을 감쌈 · journey-schedule.ts)
      if (!/\b(calculateNextRunAt|computeAnchorStepRunAt|firstRunAtFor|anchorStepsOn)\(/.test(src)) bad.push(`${f} 보낼 시각 없음`);
    }
    expect(bad).toEqual([]);
    // ★ Codex 1R — 넣기는 같은 계보 잠금 안에서 「지금도 켜짐」을 다시 본 뒤에만(관문 lockEntryIfActive · 감시 = 잠금 + startStillSame) ·
    //   하루 몫을 쓰는 곳은 잠금 안에서 다시 센다(dailyRoomInLock) · 함수 단위(넣는 함수마다)
    const gateBad: string[] = [];
    const fnStart = (src: string, at: number) => Math.max(src.lastIndexOf('\nasync function ', at), src.lastIndexOf('\nexport async function ', at));
    for (const f of inserters) {
      const src = stripComments(be(f));
      // 넣는 자리 = 넣기 SQL 이 든 함수 · 맨 위 상수(공용 넣기 SQL)면 그 상수를 쓰는 자리마다
      const sites: number[] = [];
      for (const m of src.matchAll(/INSERT INTO journey_executions/g)) {
        const head = src.slice(src.lastIndexOf('\n', src.lastIndexOf('`', m.index!)) + 1, m.index!);
        const konst = /^const (\w+) =\s*$/.exec(head.split('`')[0].trim() + ' ') || /^const (\w+) =/.exec(src.slice(src.lastIndexOf('\nconst ', m.index!) + 1, m.index!));
        if (konst && fnStart(src, m.index!) < src.lastIndexOf('\nconst ' + konst[1], m.index!)) {
          for (const u of src.matchAll(new RegExp(`\\b${konst[1]}\\b(?!\\s*=)`, 'g'))) sites.push(u.index!);
        } else sites.push(m.index!);
      }
      for (const at of sites) {
        const body = src.slice(fnStart(src, at), at);
        const gated = /\blockEntryIfActive\(/.test(body) || (/\blockLineageEntry\(/.test(body) && /\bstartStillSame\(/.test(body));
        if (!gated) gateBad.push(`${f}:${src.slice(0, at).split('\n').length} 넣기 관문 없음`);
      }
      // 하루 몫을 쓰는 파일 = 잠금 뒤 다시 센다
      if (/\bbackfillPerDayOf\(/.test(src)) {
        const recount = src.search(/\bdailyRoomInLock\(/);
        if (recount < 0) gateBad.push(`${f} 하루 몫을 잠금 안에서 다시 세지 않음`);
        else {
          const body = src.slice(fnStart(src, recount), recount);
          if (!/\block(EntryIfActive|LineageEntry)\(/.test(body)) gateBad.push(`${f} 하루 몫 재셈이 잠금 앞`);
        }
      }
    }
    expect(gateBad).toEqual([]);
    // 상한 판정 자체를 따로 적은 곳 0(옛 = 네 벌)
    const inline = BE_FILES.filter((f) => /threshold_recipients_per_step[\s\S]{0,400}\bids\.length\s*>\s*(Number\()?cap\b/.test(stripComments(be(f))));
    expect(inline).toEqual([]);
  });
  it('「진입 뒤 구매했나」 = journey-goal-purchase 한 곳(실행기 목표 · 조건 칸 · 지도 숫자)', () => {
    const copies = BE_FILES.filter((f) => f !== 'utils/journey-goal-purchase.ts' && /recent_purchase_date\s*>\s*\(\s*[\w$]+\.entered_at/.test(stripComments(be(f))));
    expect(copies).toEqual([]);
    for (const f of ['utils/journey-executor.ts', 'utils/journey-lifecycle-map.ts']) expect(be(f), f).toMatch(/from '\.\/journey-goal-purchase'/);
  });
  it('조건 칸 고객 정보 목록 = 대상 조건 CT 와 같은 표(검토 화면 손 목록 0)', () => {
    const page = stripComments(read(join(FE, 'pages/JourneysPage.tsx')));
    expect(page).toContain('{COND_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}');
    expect(page).not.toMatch(/<option value="(recent_purchase_amount|recent_purchase_date|birth_date)">/);
  });
});

// ── R6 닫히지 않는 상태 — 여정 실행 ──
describe('R6 여정 실행 상태 — 쓰는 값은 아는 값만 · 멈춤은 되살릴 수 있는 사유만', () => {
  const KNOWN = new Set(['active', 'paused', 'completed', 'goal_met', 'ended', 'failed', 'holdout']);
  const writes: Array<{ f: string; line: number; at: number; status: string }> = [];
  for (const f of BE_FILES) {
    const src = stripComments(be(f));
    for (const m of src.matchAll(/\b(UPDATE|INSERT INTO)\s+journey_executions\b/g)) {
      const rest = src.slice(m.index!, src.indexOf('`', m.index!));
      const head = rest.split(/\bWHERE\b|\bRETURNING\b/)[0];
      const line = src.slice(0, m.index!).split('\n').length;
      for (const x of head.matchAll(/(?<![\w.])status\s*=\s*'(\w+)'|THEN\s+'(\w+)'/g)) writes.push({ f, line, at: m.index!, status: x[1] || x[2] });
      if (m[1] === 'INSERT INTO') for (const x of head.matchAll(/'(\w+)'/g)) if (KNOWN.has(x[1])) writes.push({ f, line, at: m.index!, status: x[1] });
    }
  }
  it('뽑았다', () => { expect(writes.length).toBeGreaterThanOrEqual(10); });
  it('실행 상태로 쓰는 값 = 아는 값(끝 · 되살림 · 진행 분류가 있는 값)만', () => {
    expect(writes.filter((w) => !KNOWN.has(w.status)).map((w) => `${w.f}:${w.line} ${w.status}`)).toEqual([]);
  });
  it('실행을 paused 로 쓰는 곳 = autoPauseExecution 하나 · 그 사유 = 다시 켤 때 되살리는 사유만(옛: 번호 오류 멈춤 = 영원히 멈춤)', () => {
    const paused = writes.filter((w) => w.status === 'paused');
    const ph = stripComments(be('utils/journey-pause-handler.ts'));
    // 함수 단위 — 같은 파일의 다른 함수(그날 정지 등)가 paused 를 쓰면 실패(★1025 변이 확인에서 파일 단위가 놓쳤다)
    const fnAt = ph.indexOf('export async function autoPauseExecution(');
    const fnEnd = ph.indexOf('\n}\n', fnAt);
    expect(fnAt).toBeGreaterThan(-1);
    expect(paused.length).toBeGreaterThan(0);
    expect(paused.filter((w) => w.f !== 'utils/journey-pause-handler.ts' || w.at < fnAt || w.at > fnEnd).map((w) => `${w.f}:${w.line}`)).toEqual([]);
    const sig = (ph.match(/export async function autoPauseExecution\([\s\S]*?pauseReason:\s*([^;]+);/) || [])[1] || '';
    const reasons = Array.from(sig.matchAll(/'(\w+)'/g)).map((m) => m[1]).sort();
    const revive = Array.from((be('utils/journey-resume.ts').match(/export const RESUME_REVIVE_REASONS = \[([^\]]+)\]/) || [])[1]?.matchAll(/'(\w+)'/g) || []).map((m) => m[1]).sort();
    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons).toEqual(revive);
  });
});

// ── R7 넓힘 — 낮은 층 검사 결과 함수도 공용 판정으로 ──
describe('R7 넓힘 — 스팸 검사 결과를 직접 읽는 파일도 공용 판정(통과 · 차단 · 검사 장애)', () => {
  it('getSpamTestBatchResults 를 부르는 파일은 spamVerdictOf · batchVerdictOf 로 읽는다(옛: 여정 검사만 낮은 층을 직접 읽어 장애 = 차단)', () => {
    const users = BE_FILES.filter((f) => /\bgetSpamTestBatchResults\(/.test(stripComments(be(f))));
    expect(users.filter((f) => !/\b(spamVerdictOf|batchVerdictOf)\(/.test(stripComments(be(f))))).toEqual([]);
    // ★ 2026-11-01 B1-4 — 여정 검사 = 검사 번호로 읽는 공용 결과(readSpamTestOutcome = spamTestOutcomeOf · 같은 검사 이어 보기 = 다른 묶음일 수 있다)
    const pv = stripComments(be('utils/journey-pretest-validator.ts'));
    expect(pv).toContain('await readSpamTestOutcome(testId)');
    expect(pv).not.toMatch(/\bgetSpamTestBatchResults\(/);
    expect(stripComments(be('utils/spam-test-queue.ts'))).toMatch(/export async function readSpamTestOutcome\([\s\S]{0,1200}spamTestOutcomeOf\(/);
    const pn = stripComments(be('utils/journey-pretest-notifier.ts'));
    expect(pn).toMatch(/verdict === 'error'|\.verdict === 'error'/);
  });
});

// ── R8 넓힘 — 여정 재시도 상한 ──
describe('R8 넓힘 — 여정 실행 · 재검사의 재시도에 상한', () => {
  it('error_count 를 올리는 SQL 은 상한 판정과 함께 있다(같은 문장에서 failed 로 닫거나 · 앞에서 횟수를 본다)', () => {
    const bad: string[] = [];
    for (const f of JOURNEY_UTILS) {
      const src = stripComments(be(f));
      for (const m of src.matchAll(/error_count\s*=\s*COALESCE\(error_count,\s*0\)\s*\+\s*1/g)) {
        const at = m.index!;
        const stmt = src.slice(src.lastIndexOf('`', at), src.indexOf('`', at));
        const before = src.slice(Math.max(0, at - 900), at);
        // ★ 1102 묶음 발송 — 같은 문장 WHERE 의 상한(COALESCE(error_count, 0) < N)도 판정 자리다(상한을 넘은 행은 그 문장이 올리지 않는다)
        // ★ 1111 C129 D2 — 적재 재시도의 상한 = 그 칸의 적재 시도 기록 수(같은 문장 WHERE 의 loadAttemptsSql < LOAD_ATTEMPT_MAX) · 소진 기준을 한 벌로 맞추며 판정 자리가 옮겨 갔다
        const capInSameStmt = /WHERE[\s\S]*COALESCE\(error_count, 0\) < \d+/.test(stmt) || /WHERE[\s\S]*loadAttemptsSql\([^)]*\)\} < \$\{LOAD_ATTEMPT_MAX\}/.test(stmt);
        if (!/THEN 'failed'/.test(stmt) && !capInSameStmt && !/if \(errorCount < \d+\)/.test(before)) bad.push(`${f}:${src.slice(0, at).split('\n').length}`);
      }
    }
    expect(bad).toEqual([]);
    expect(be('utils/journey-executor.ts')).toMatch(/const EXECUTION_ERROR_MAX = \d+;/);
  });
  it('발송 전 검사의 장애 = 그 판 KST 하루 상한(DB 셈 · 재시작 무관 · ★1102 E3 · 설계 1R D1-9) · 보류 재검사 상한 · ★1031 묶음 처리 예외 상한', () => {
    const pn = stripComments(be('utils/journey-pretest-notifier.ts'));
    expect(pn).toMatch(/const PRETEST_ERROR_DAILY_MAX = \d+;/);
    expect(pn).toMatch(/const PRETEST_HELD_RECHECK_MAX = \d+;/);
    // 셈 = DB(시도 기록 error · 지금 판 · 오늘) · 상한 = 스캔 SQL 안(LIMIT 앞) · 메모리 셈 0
    expect(pn).toContain("pe.status = 'error'");
    expect(pn).toContain('pe.snapshot_id IS NOT DISTINCT FROM snap.id AND pe.notify_at >= ${KST_TODAY_START_SQL}');
    expect(pn).toContain('WHERE b.errors_today < ${PRETEST_ERROR_DAILY_MAX}');
    expect(pn).toContain('b.held_count < ${PRETEST_HELD_RECHECK_MAX}');
    expect(pn).not.toContain('_checkErrors');
    // ★ 1031 묶음 처리 예외(기록 쓰기 실패 등) = 같은 날 상한 뒤 그 묶음을 SQL 안에서 뺀다
    expect(pn).toMatch(/const PRETEST_BUNDLE_EXCEPTION_MAX = \d+;/);
    expect(pn).toContain('if (n >= PRETEST_BUNDLE_EXCEPTION_MAX) {');
    expect(stripComments(be('utils/journey-notice-once.ts'))).toMatch(/export const NOTICE_MAX_ATTEMPTS = 3;/);
  });
});

// ── R12 LIMIT 뒤 거름 — 여정 ──
describe('R12 넓힘 — 여정 SQL 의 묶음 LIMIT 은 순서가 정해져 있다 · 2시간 전 재검사 거름은 LIMIT 앞', () => {
  it('여정 파일의 LIMIT(1 아닌 것)은 ORDER BY 와 함께(순서 없는 LIMIT 0 · 옛: 재검사 2,000행 순서 없음)', () => {
    const bad: string[] = [];
    for (const f of JOURNEY_UTILS) {
      for (const t of sqlTemplates(stripComments(be(f)))) {
        const lm = /\bLIMIT\s+(\S+)/.exec(t.sql);
        if (lm && /\bSELECT\b/.test(t.sql) && lm[1] !== '1' && !/ORDER BY|\$\{order\w*\}/.test(t.sql)) bad.push(`${f}:${t.line}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('재검사 후보 = 새 글 · 정기 재검사 · 보류 재검사 거름 · 칸 하나 = 한 행이 LIMIT 앞(SQL)', () => {
    const pn = stripComments(be('utils/journey-pretest-notifier.ts'));
    const sql = pn.slice(pn.indexOf('SELECT DISTINCT ON (je.journey_id, s.id'), pn.indexOf('LIMIT ${PRETEST_SCAN_BUNDLE_LIMIT}'));
    // ★ 1102 E3-2 — ① 표식 < 100(지금 판 보류 아님) ② 정기 재검사(7일 · 큐 짧을 때) ③ 보류 재검사(7일 · 4번) · 오늘 시도 상한 · 그날 처리를 멈춘 묶음 = LIMIT 앞
    expect(sql).toContain('(b.confidence < 100 AND NOT ${heldNow})');
    // ★ 2026-11-02 설계서 3-9 — ② 통과한 글 7일 정기 재검사 지움(주간 회사 묶음 검사가 맡는다 · 검사 두 벌 0)
    expect(sql).not.toContain('b.confidence >= 100');
    expect(sql).toContain("OR (${heldNow} AND b.last_at < NOW() - INTERVAL '${PRETEST_RECHECK_DAYS} days'");
    expect(sql).toContain('= ANY($1::text[]))');
    expect(sql).toContain('ORDER BY b.next_run_at ASC');
  });
});

// ── R11 넓힘 — 여정 화면 · 거절 문장 ──
describe('R11 넓힘 — 여정 화면 · 서버 거절 문장에 내부 표 · 칸 이름 · 개발 용어 0', () => {
  const JARGON = /영역|정합|매트릭스|의무|본질|Thompson|journey_(executions|steps|step_logs|step_variants)\b/;
  it('여정 화면 글(주석 밖)에 개발 용어 · 내부 표 이름 0', () => {
    const files = sourceFiles(FE, /\.tsx$/).filter((f) => /^components\/journey\//.test(f) || /^pages\/Journey\w*\.tsx$/.test(f));
    expect(files.length).toBeGreaterThan(30);
    const bad: string[] = [];
    for (const f of files) {
      stripComments(read(join(FE, f))).split('\n').forEach((ln, i) => { if (JARGON.test(ln)) bad.push(`${f}:${i + 1} ${ln.trim().slice(0, 60)}`); });
    }
    expect(bad).toEqual([]);
  });
  it('여정 서버가 고객에게 돌려주는 문장(reason · 입력 · 상태 오류)에 칸 이름 · 개발 용어 0', () => {
    // ★1026 여러 줄로 쓴 거절 문장(괄호 뒤 줄바꿈)도 읽는다 — 옛 모양은 괄호 바로 뒤 따옴표만 읽어 4개를 못 봤다(B-1026-3)
    const MSG = /(?:reason:\s*|new (?:JourneyInputError|JourneyStepGateError)\(\s*)(['`"])((?:(?!\1)[\s\S])*)\1/g;
    const INTERNAL = /영역|정합|의무|매트릭스|\bstep \$\{|\b(anchor_date|anchor_offset_days|condition_jsonb|target_hour_kst|delay_mode|within_days|step_order|one_shot|customer_field|cdp_event_exists|journey_step_clicked)\b|회사 admin/;
    const bad: string[] = [];
    for (const f of JOURNEY_UTILS) {
      const src = stripComments(be(f));
      for (const m of src.matchAll(MSG)) if (INTERNAL.test(m[2])) bad.push(`${f}: ${m[2].slice(0, 60)}`);
    }
    expect(bad).toEqual([]);
  });
});

// ── R10 넓힘 — 여정 CT 가 던지는 오류 종류 ──
/** 일반 Error 로 두는 이유(사람이 고칠 입력이 아니다) — 키 = 파일 + 문장 앞 · 이 밖의 한국어 일반 Error = 입력 · 상태 오류를 500 으로 묻는다 */
const JOURNEY_PLAIN_ERROR_OK: Record<string, string> = {
  'utils/journey-ai-generator.ts|추천 칸 수(': 'AI 응답 실패(계획보다 적게 설계)',
  'utils/journey-identity-signals.ts|안전하지 않은 테이블 alias': '내부 불변식(코드가 넘기는 별칭)',
  'utils/journey-intake-grace.ts|안전하지 않은 테이블 alias': '내부 불변식',
  'utils/journey-pause-handler.ts|JOURNEY_PAUSE_TOKEN_SECRET 미설정': '서버 설정 누락(운영 경보 대상)',
  'utils/journey-send-claim.ts|단계 캠페인을 찾지 못해': '발송 표식 내부 불변식',
  'utils/journey-step-campaign.ts|단계 캠페인을 정하지 못했다 journey=${spec.journeyId} step=${spec.stepId}': '묶음 발송 내부 불변식(세 번 다시 읽어도 못 정함 · 실행기가 잡아 재시도 · ★1102)',
  'utils/journey-send-claim.ts|발송 테이블을 찾지 못해': '발송 표식 내부 불변식',
};
describe('R10 넓힘 — 여정 CT 의 입력 · 상태 오류 = JourneyInputError(400) · JourneyStepGateError(409)', () => {
  const found: string[] = [];
  for (const f of JOURNEY_UTILS) {
    for (const m of stripComments(be(f)).matchAll(/throw new Error\((['`"])((?:(?!\1).)*[가-힣](?:(?!\1).)*)\1/g)) found.push(`${f}|${m[2]}`);
  }
  it('한국어 일반 Error 는 면제(이유 있음)뿐 · 낡은 면제 0', () => {
    const keys = Object.keys(JOURNEY_PLAIN_ERROR_OK);
    expect(found.filter((x) => !keys.some((k) => x.startsWith(k)))).toEqual([]);
    expect(keys.filter((k) => !found.some((x) => x.startsWith(k)))).toEqual([]);
  });
});

// ── R3 범위 — 여정 추천 판정(D1 = A) ──
describe('R3 넓힘 — 여정 추천(AI 진단 · 기회 · 한 줄 묻기) = 보는 사람 판정 · 요청 키에 보는 사람', () => {
  it('판정 SQL 이 범위 조각(journeyCoverSql)을 붙이고 · 부르는 곳이 보는 사람을 넘긴다', () => {
    const op = stripComments(be('utils/journey-opportunities.ts'));
    expect((op.match(/\$\{(?:cover|productCover)\.where\}/g) || []).length).toBe(3);
    expect(stripComments(be('utils/one-line-ask.ts'))).toContain('${cover.where}');
    const bad: string[] = [];
    for (const f of BE_FILES) {
      const src = stripComments(be(f));
      for (const m of src.matchAll(/\b(buildJourneyDiagnosis|nonActiveJourneyTriggers)\(\s*companyId\s*\)/g)) bad.push(`${f} ${m[0]}`);
      for (const m of src.matchAll(/\brecoRequestId\(\s*companyId\s*,\s*plan\s*\)/g)) bad.push(`${f} ${m[0]}`);
    }
    expect(bad).toEqual([]);
    expect(stripComments(be('utils/journey-product-create.ts'))).toContain('`journey-product:${input.companyId}:${input.userId}:${input.requestId}`');
  });
});

// ── R17 tsc 가 못 보는 SQL 모양 — 자리표($n) ↔ 바인드 배열(★2026-10-25 Codex 2R · 여정 재진입 후보 조회가 쓰지 않는 $1 바인드로 매번 42P18) ──
//   대상 = 여정 utils · routes/ai.ts 의 query(글, [배열 글자]) 전부(펼침 없는 배열만 · 글 = 끼운 식의 소스 · 같은 파일에서 그 이름에 넣은 글까지 풀어 센다).
//   결함 = 식 없는 글이면 자리표 ≠ 1..n · 식을 끼운 글이면 넘침(max > n) 또는 앞 번호 빈칸(쓰지 않는 앞 바인드 = 식이 설명 못 함).
//   한계(알고 둠) = 식을 끼운 글에서 맨 뒤 바인드가 남는 꼴은 식이 그 번호를 채울 수 있어 못 잡는다(변이 확인 = 앞 빈칸 · 식 없는 글 넘침 · 없는 번호는 잡음).
//   여정 밖 라우터 = 측정만(1025 = 3,135 개 중 이 규칙 오탐 3 · 모두 이웃 함수가 자리표를 만드는 꼴 · 결함 0).
function bindMismatches(rel: string): string[] {
  const text = be(rel);
  const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
  const names = new Map<string, string>();
  const add = (k: string, v: string) => names.set(k, `${names.get(k) || ''} ${v}`);
  const collect = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) add(n.name.text, n.initializer.getText(sf));
    if (ts.isBinaryExpression(n) && ts.isIdentifier(n.left) && (n.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken || n.operatorToken.kind === ts.SyntaxKind.EqualsToken)) add(n.left.text, n.right.getText(sf));
    ts.forEachChild(n, collect);
  };
  collect(sf);
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.arguments.length >= 2 && /(^|\.)query$/.test(node.expression.getText(sf))) {
      const [a0, a1] = node.arguments;
      if (ts.isArrayLiteralExpression(a1) && !a1.elements.some(ts.isSpreadElement)) {
        let lit: string | null = null;
        let opaque = false;
        if (ts.isNoSubstitutionTemplateLiteral(a0) || ts.isStringLiteral(a0)) lit = a0.text;
        else if (ts.isTemplateExpression(a0)) {
          const parts = [a0.head.text, ...a0.templateSpans.map((s) => s.literal.text)];
          if (!parts.slice(0, -1).some((t) => /\$$/.test(t))) {   // $${식} = 자리 번호를 식으로 만든다 → 셀 수 없음
            const subs = a0.templateSpans.map((s) => {
              const e = s.expression;
              if (ts.isIdentifier(e) && names.has(e.text)) return names.get(e.text)!;
              if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
              opaque = true;
              return e.getText(sf);
            });
            lit = `${parts.join(' ')} ${subs.join(' ')}`;
          }
        } else if (ts.isIdentifier(a0) && names.has(a0.text)) lit = names.get(a0.text)!;
        if (lit != null) {
          const used = new Set(Array.from(lit.matchAll(/\$(\d+)/g)).map((m) => Number(m[1])));
          const n = a1.elements.length;
          const max = used.size ? Math.max(...used) : 0;
          const unused: number[] = [];
          for (let k = 1; k <= n; k++) if (!used.has(k)) unused.push(k);
          const gap = unused.some((k) => k < max);
          if (max > n || (unused.length > 0 && (!opaque || gap))) out.push(`${rel}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} 바인드 ${n} · 최대 $${max} · 안 쓰는 [${unused.join(',')}]`);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}
describe('R17 tsc 가 못 보는 SQL 모양 — 자리표 = 바인드(여정)', () => {
  const files = [...JOURNEY_UTILS, 'routes/ai.ts'];
  it('대상을 뽑았다', () => { expect(files.length).toBeGreaterThan(60); });
  it('쓰지 않는 바인드 · 없는 바인드 0', () => {
    expect(files.flatMap(bindMismatches)).toEqual([]);
  });
});

// ── R1 단가 두 벌 (★ 2026-10-25 한 줄 전 기능 구조체크 · 원장 Z2 · Z3 · #91 · #105 · #116) ─────────
//   단가는 서버 CREDIT_COST_MAP 한 곳이다. 서버 코드 · 화면 문장에 숫자로 다시 적으면 한쪽만 바뀐 날 표시 ≠ 차감이 된다
//   (옛: 단축 URL 100 → 20 을 서버만 바꿔 요금 요약표가 100 · DM 발행 100 인데 충전 창이 30 으로 나눴다).
const FRONT_CREDIT = read(join(FE, 'constants', 'credit.ts'));
/** 이름 뒤 첫 `{` 부터 짝이 맞는 `}` 까지 */
function objectBodyOf(src: string, anchor: string): string {
  const start = src.indexOf(anchor);
  if (start < 0) throw new Error(`앵커 없음: ${anchor}`);
  const open = src.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
  }
  throw new Error(`닫는 괄호 없음: ${anchor}`);
}
const pairsOf = (body: string) => Array.from(stripComments(body).matchAll(/'([a-zA-Z][\w-]*)'\s*:\s*(\d+)/g), (m) => [m[1], Number(m[2])] as const);
/** ★ 1101 §16-2(D1) — 화면 단가 값 = 백엔드 CT 에서 만든 파일(credit.generated.ts) · constants/credit.ts 의 두 표는 키 목록(pickCosts([...])) */
const FRONT_GENERATED = read(join(FE, 'constants', 'credit.generated.ts'));
const generatedCost = (k: string): number | undefined => { const m = new RegExp(`'${k}': (\\d+),`).exec(FRONT_GENERATED); return m ? Number(m[1]) : undefined; };
const keyListOf = (name: string): string[] => { const at = FRONT_CREDIT.indexOf(`export const ${name}: Record<string, number> = pickCosts([`); return at < 0 ? [] : Array.from(stripComments(FRONT_CREDIT.slice(at, FRONT_CREDIT.indexOf(']);', at))).matchAll(/'([a-zA-Z][\w-]*)'/g), (m) => m[1]); };
/** 서버 단가 숫자 박기 — 단가는 getCreditCost(키) 로만 읽는다 */
const SERVER_PRICE_LITERAL: Array<[string, RegExp]> = [
  ['creditCost: 숫자', /\bcreditCost\s*:\s*[1-9]/],
  ['checkCredit(회사, 숫자)', /\bcheckCredit\(\s*[^,()]+,\s*[1-9]\d*\s*\)/],
  ['차감 · 정산 호출의 cost: 숫자', /\b(?:deductCredit\w*|settleCreditAfterSuccess|runChargedAi|refundCredit)\(\s*\{[^}]*?\bcost\s*:\s*[1-9]\d*\s*[,}]/],
  ['const cost = 숫자', /\bconst\s+cost\s*=\s*[1-9]\d*\s*;/],
];
describe('R1 단가 두 벌 — 단가 = 서버 단가표 한 곳 · 화면은 단가표 · 견적에서만 읽는다', () => {
  it('서버 코드에 단가 숫자를 박지 않는다(getCreditCost(키) 로 읽는다)', () => {
    const hits: string[] = [];
    for (const dir of ['routes', 'utils', 'services']) {
      for (const rel of sourceFiles(join(BE, dir), /\.ts$/)) {
        if (rel === 'ai-credit-calc.ts') continue;   // 단가표 자신
        const src = stripComments(be(`${dir}/${rel}`));
        for (const [name, re] of SERVER_PRICE_LITERAL) if (re.test(src)) hits.push(`${dir}/${rel} · ${name}`);
      }
    }
    expect(hits).toEqual([]);
  });
  it('화면 단가표 두 벌(작은 생성 · 확인 창) 금액 = 서버 단가표 금액(값까지)', async () => {
    const { CREDIT_COST_MAP } = await import('../ai-credit-calc');
    const pairs = [...keyListOf('AI_GENERATE_COSTS'), ...keyListOf('CONFIRM_CREDIT_COSTS')].map((k) => [k, generatedCost(k)] as const);
    expect(pairs.length).toBeGreaterThan(30);
    expect(pairs.filter(([k, v]) => CREDIT_COST_MAP[k] !== v).map(([k, v]) => `${k} 화면 ${v} · 서버 ${CREDIT_COST_MAP[k]}`)).toEqual([]);
  });
  it('요금 요약표 줄마다 서버 단가 키가 있고 금액이 같다', async () => {
    const { CREDIT_COST_MAP } = await import('../ai-credit-calc');
    const body = stripComments(FRONT_CREDIT.slice(FRONT_CREDIT.indexOf('export const CREDIT_TASK_COSTS'), FRONT_CREDIT.indexOf('] as Omit<CreditTaskCost', FRONT_CREDIT.indexOf('export const CREDIT_TASK_COSTS'))));
    const rows = Array.from(body.matchAll(/\{\s*key:\s*'([^']+)'[^}]*\}/g), (m) => m[0]);
    expect(rows.length).toBeGreaterThan(10);
    const bad = rows.map((r) => {
      const source = (r.match(/source:\s*'([^']+)'/) || [])[1];
      const cost = source ? generatedCost(source) : undefined;   // ★ 1101 D1 — 금액 = CT 생성 파일(요약표는 source 만)
      return !source ? `${r.slice(0, 40)} · source 없음` : CREDIT_COST_MAP[source] !== cost ? `${source} 화면 ${cost} · 서버 ${CREDIT_COST_MAP[source]}` : '';
    }).filter(Boolean);
    expect(bad).toEqual([]);
  });
  it('화면 문장 · 버튼에 「N크레딧」 숫자 0 · 단가표 키에 숫자 대체 값 0(단가표 · 견적 변수만)', () => {
    const hits: string[] = [];
    for (const rel of sourceFiles(FE, /\.tsx?$/)) {
      const src = stripComments(read(join(FE, rel)));
      const lines = src.split('\n');
      lines.forEach((ln, i) => {
        if (/[1-9]\d*\s?크레딧/.test(ln)) hits.push(`${rel}:${i + 1} 문장 숫자`);
        if (/COSTS\[[^\]]*\]\s*(?:\?\?|\|\|)\s*[1-9]/.test(ln) || /\b\w*Cost\s*\?\?\s*[1-9]/.test(ln) || /\bcosts\??\.\w+\s*\?\?\s*[1-9]\d*\b(?!\.)/.test(ln) && !/perSms|perLms|perMms|perKakao/.test(ln)) hits.push(`${rel}:${i + 1} 숫자 대체 값`);
      });
    }
    expect(hits).toEqual([]);
  });
  it('화면이 부르는 단가 키(creditText · creditCost)는 화면 단가표와 서버 단가표에 있다(없으면 0크레딧으로 보인다)', async () => {
    const { CREDIT_COST_MAP } = await import('../ai-credit-calc');
    const front = new Set([...keyListOf('AI_GENERATE_COSTS'), ...keyListOf('CONFIRM_CREDIT_COSTS')]);
    const used = new Set<string>();
    for (const rel of sourceFiles(FE, /\.tsx?$/)) {
      for (const m of read(join(FE, rel)).matchAll(/\bcredit(?:Text|Cost)\(\s*'([^']+)'\s*\)/g)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(15);
    expect([...used].filter((k) => !front.has(k) || !(k in CREDIT_COST_MAP))).toEqual([]);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
// ★ 2026-10-25 한 줄 전 기능 구조체크 — 덮음표(§3) 빈칸 → 시험(원장 docs/2026-10-25-oneline-all-structure-check.md §8-3)
//   대상 = 소스에서 뽑는다 · 면제 = 줄(키)마다 이유 · 낡은 면제(쓰이지 않는 키) = 실패
// ═════════════════════════════════════════════════════════════════════════════════════════════
const SERVER_SRC = ['routes', 'utils', 'services'].flatMap((d) => sourceFiles(join(BE, d), /\.ts$/).map((f) => `${d}/${f}`));
/** 문자열 리터럴(따옴표 · 백틱) · 줄 번호 — 주석은 부르는 쪽이 먼저 걷는다 */
function stringLiterals(src: string): Array<{ text: string; line: number; at: number }> {
  const out: Array<{ text: string; line: number; at: number }> = [];
  const re = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push({ text: m[0].slice(1, -1), line: src.slice(0, m.index).split('\n').length, at: m.index });
  return out;
}
const unusedKeys = (table: Record<string, string>, used: Set<string>) => Object.keys(table).filter((k) => !used.has(k));

/**
 * 라우터 분류 = 전수(새 라우터는 둘 중 하나에 들어와야 통과) — 12기능 라우터는 아래 R10 · R11 · R15 를 0 으로 지킨다.
 *   축 밖 라우터 = 이번 구조체크(한 줄 프롬프트 12기능) 밖 · 다음 축에서 같은 시험을 켠다(원장 §7 추가 과제).
 */
const ONE_LINE_ROUTERS = new Set([
  'ai.ts', 'ai-line.ts', 'dm.ts', 'email.ts', 'cdp.ts', 'sns.ts', 'event-campaigns.ts', 'image-studio.ts', 'marketing-planner.ts',
  'planner-recheck-public.ts', 'autosend-stop-public.ts', 'journey-pause-public.ts', 'manager-board-public.ts', 'mall-products.ts', 'assets.ts', 'line-templates.ts',
  'send-policy.ts', 'targets.ts', 'saved-segments.ts',
  'product-insight.ts', 'benchmark.ts',   // ★ 2026-11-13 C133 — 새 라우터는 면제가 아니라 같은 시험(R10 · R11 · R15)을 받는다
  'campaign-split.ts',   // ★ 2026-11-14 C133 F4 나눠 보내기 — 같은 시험을 받는다
  'inbox.ts', 'inbound-sms.ts', 'admin-inbound.ts',   // ★ 2026-11-14 C133 F5 답장 상담(상담함 · 수신 입구 · 운영자) — 같은 시험을 받는다
  'team-proxy.ts',   // ★ 2026-12-03 Team 대신 작업 입장 · 띠 상태 · 소재 · 넘어온 명단(한줄로AI 화면 쪽 문) — 같은 시험을 받는다
  'video-cf.ts',   // ★ 2026-12-07 §26-8 이미지 스튜디오 옆 숏츠 CF — 같은 시험을 받는다
  'viral.ts',   // ★ 2026-12-07 §26-9 이미지 스튜디오 옆 바이럴 작업지시서(+ 슈퍼관리자 업체 원장) — 같은 시험을 받는다
  'event-pages.ts',   // ★ 2026-12-21 C199 행사 페이지 스튜디오(이미지 · 영상 스튜디오 옆 제작 도구) — 같은 시험을 받는다
  'audio-studio.ts',   // ★ 2026-12-28 C214 음원 스튜디오(영상 스튜디오 옆 제작 도구) — 같은 시험을 받는다
  'spam-fix.ts',   // ★ 2026-12-22 C202 스팸 문안 고치기(AI 오퍼레이터 자동화 카드 · 검사 창) — 같은 시험을 받는다
]);
const OUT_OF_AXIS = (reason: string, files: string[]) => Object.fromEntries(files.map((f) => [f, reason]));
const OUT_OF_AXIS_ROUTERS: Record<string, string> = {
  ...OUT_OF_AXIS('슈퍼관리자 · 직원 도구', ['admin.ts', 'admin-ops-records.ts', 'admin-sync.ts', 'admin/login-blocks.ts', 'billing.ts', 'gateway-templates.ts', 'pay-mappings.ts', 'marketing-diagnosis-admin.ts', 'sales-outreach.ts', 'team-bridge.ts', 'admin-pitch.ts']),
  ...OUT_OF_AXIS('결제 · 정산 · 요금제', ['payments.ts', 'balance.ts', 'charge-approve.ts', 'agent-charge-orders.ts', 'plans.ts', 'plan-term.ts', 'invoice-public.ts', 'popbill-webhook.ts']),
  ...OUT_OF_AXIS('문자 · 알림톡 직접 발송 축', ['campaigns.ts', 'results.ts', 'alimtalk.ts', 'sms-templates.ts', 'spam-filter.ts', 'send-checks.ts', 'mms-images.ts', 'unsubscribes.ts', 'test-contacts.ts', 'manage-scheduled.ts', 'auto-campaigns.ts', 'sender-registration.ts', 'manage-callbacks.ts', 'short-url.ts']),
  ...OUT_OF_AXIS('대행(계약 기능)', ['agency-send.ts', 'agency-approve.ts', 'campaign-agency.ts', 'agency-unlock.ts']),   // ★1210 C183 agency-unlock.ts = 직원 메일 속 암호 넣기 링크(토큰 · 요금제 아님)
  ...OUT_OF_AXIS('고객 DB · 쇼핑몰 연동', ['customers.ts', 'upload.ts', 'address-books.ts', 'sync.ts', 'sync-consent.ts', 'cafe24.ts', 'imweb.ts', 'woocommerce.ts', 'naver-commerce.ts', 'makeshop.ts', 'godo.ts', 'analysis.ts', 'insight.ts']),
  ...OUT_OF_AXIS('계정 · 회사 · 관리 · 도움말', ['auth.ts', 'companies.ts', 'manage-users.ts', 'manage-stats.ts', 'identity-return.ts', 'onboarding.ts', 'help.ts', 'internal-alert.ts', 'design-templates.ts', 'ai-memory.ts', 'ai-usage.ts']),
  ...OUT_OF_AXIS('비토 서버 전용 입구(전용 토큰 + 출발지 IP · 사용자 화면 0)', ['bito-sync.ts']),   // ★ 2026-11-24 C161 B-1124-3 비토 허용번호 거울 = 비토가 V 회사 등록 번호를 읽고 결과를 적는다 · 고객 발송 0(★ 2026-12-24 C208 접속 안내 문자 한 통 = 한줄로 문자 CT)
  ...OUT_OF_AXIS('공개 소개 · 진단 · 영업 표본', ['intro-public.ts', 'outreach-public.ts', 'marketing-diagnosis-public.ts', 'marketing-diagnosis.ts', 'proposal.ts', 'jbn-public.ts', 'public-visits.ts', 'pitch-public.ts', 'team-pitch.ts']),   // ★ 2026-11-16 C136 proposal.ts = 메일로 보낸 제안 페이지 · 제작 대행 체험(영업 체험 + 직원 확인 화면) · ★ 2026-11-18 C144 jbn-public.ts = JBN 전용 페이지 요금 · 신청(무인증 · 발송 0) · ★ 2026-11-19 C145 public-visits.ts = 공개 페이지 방문 기록(무인증 · 등록 페이지만 · 발송 0) · ★ 2026-12-02 pitch-public.ts = 영업 자료 임시 공개 페이지(무인증 · 서버 폴더의 파일 하나를 읽어 내줌 · 열람 감시 · 발송 0) · ★ 2026-12-16 team-pitch.ts = Team 한줄로 제안 페이지(켠 업체 헤더 메뉴 · 1분짜리 한 번 쓰는 주소 · 열람 기록 · 발송 0)
};
describe('라우터 분류 전수(1025) — 12기능 라우터 · 축 밖 라우터(이유) 둘 중 하나', () => {
  it('모든 라우터 파일이 분류에 있고 · 겹치지 않고 · 없는 파일이 분류에 없다', () => {
    const all = ALL_ROUTERS;
    expect(all.length).toBeGreaterThan(60);
    expect(all.filter((f) => !ONE_LINE_ROUTERS.has(f) && !OUT_OF_AXIS_ROUTERS[f])).toEqual([]);
    expect(all.filter((f) => ONE_LINE_ROUTERS.has(f) && OUT_OF_AXIS_ROUTERS[f])).toEqual([]);
    expect([...ONE_LINE_ROUTERS, ...Object.keys(OUT_OF_AXIS_ROUTERS)].filter((f) => !all.includes(f))).toEqual([]);
  });
});

// ── R1 넓힘 ──
describe('R1 넓힘(1025) — 서버 고객 문장의 단가 · 발송 시각 = 단가표 · 설정 한 곳 · 플래너 발송일 = 서버 식', () => {
  it('서버 문장에 「N크레딧」 숫자 0(단가는 getCreditCost · 문장은 ${} 로 싣는다)', () => {
    const hits: string[] = [];
    for (const f of SERVER_SRC) {
      if (f === 'utils/ai-credit-calc.ts') continue;
      for (const s of stringLiterals(stripComments(be(f)))) {
        const t = s.text.replace(/\$\{[^}]*\}/g, '');
        if (/[가-힣]/.test(t) && /(?<![\w.])[1-9][\d,]*\s?크레딧/.test(t)) hits.push(`${f}:${s.line} ${t.slice(0, 40)}`);
      }
    }
    expect(hits).toEqual([]);
  });
  it('브랜드메시지 발송 창 문장 = brandSendWindowError 한 곳(분 값으로 만든다 · 두 파일 글자 0)', () => {
    for (const f of ['utils/brand-message.ts', 'routes/campaigns.ts']) {
      const src = stripComments(be(f));
      expect(src, f).not.toMatch(/오전 8시부터|8시 50분/);
      expect(src, f).toMatch(/brandSendWindowError\(\)/);
    }
  });
  it('플래너 발송일 화면 함수 = 서버 식(같은 입력 · 같은 답 · 화면만 빈 칸 = null)', async () => {
    const { computeTouchpointDate } = await import('../marketing-planner');
    const { plannerSendDateOf } = await import('../../../../frontend/src/utils/planner-dates');
    const rules: any[] = [
      { anchor: 'start' }, { anchor: 'end' }, { anchor: 'before_start' }, { anchor: 'before_start', offsetDays: 3 },
      { anchor: 'before_start', offsetDays: 1 }, { anchor: 'start', on: '2026-11-07' }, { anchor: 'end', on: '2026-12-31' }, {},
    ];
    const spans: Array<[string, string]> = [['2026-11-03', '2026-11-09'], ['2026-03-01', '2026-03-01'], ['2027-01-01', '2027-01-31']];
    let n = 0;
    for (const r of rules) for (const [s, e] of spans) { expect(plannerSendDateOf(r, s, e), JSON.stringify([r, s, e])).toBe(computeTouchpointDate(r, s, e)); n++; }
    expect(n).toBe(24);
    expect(plannerSendDateOf({ anchor: 'start' }, '', '2026-11-09')).toBeNull();
  });
});

// ── R3 넓힘 ──
describe('R3 넓힘(1025) — 회사 전체 수치를 사람에게 보내는 문자 = 관리자 연락처(만든 사람 아무나 0)', () => {
  it('회사 전체 범위(null)로 만든 월 결과를 보내는 자리는 만든 사람 대신 null(관리자 순 · 공용 연락처 CT)', () => {
    const hits: string[] = [];
    let seen = 0;
    for (const f of SERVER_SRC.filter((x) => x.startsWith('utils/'))) {
      const src = stripComments(be(f));
      for (const m of src.matchAll(/loadMonthlyResult\(\s*\w+\s*,\s*\w+\s*,\s*null\s*\)/g)) {
        seen++;
        const tail = src.slice(m.index ?? 0, (m.index ?? 0) + 3000);
        const call = tail.match(/notifyPlanner\(\s*([^,]+),\s*([^,]+),/);
        if (!call || call[2].trim() !== 'null') hits.push(`${f} · ${call ? call[2].trim() : '보내는 자리 없음'}`);
      }
    }
    expect(seen).toBeGreaterThan(0);
    expect(hits).toEqual([]);
  });
});

// ── R4 ──
/** 차감 원장 직접 호출 허용(발송 · 정산 · 등록 · 공용 CT) — 그 밖 AI 결과는 runChargedAi(성공 뒤 차감 한 규칙 D1 = A) */
const DIRECT_DEDUCT_OK: Record<string, string> = {
  'utils/ai-credit.ts': '원장 CT 자신(settleCreditAfterSuccess · runChargedAi 가 이것을 부른다)',
  'services/ai-orchestrator.ts': '풀분석 묶음 진입 1회 정산(runInCreditBundle 묶음의 주인)',
  'utils/campaign-quick.ts': '만들기 v1 돈 순서(견적 결박 → 시도 토큰 키 차감 → 실패 시 만든 행 회수 · BuildDeps 계약 시험)',
  'utils/continuous-operator.ts': '자동마케팅 저장 · 회차 발송 크레딧(발송 · 등록)',
  'utils/journey-activation.ts': '여정 켜기 크레딧(등록)',
  'utils/journey-anchor-scheduler.ts': '한 번 보내기 켜기 크레딧 정산 확인(ensureOneShotSettled · 첫 켜기와 같은 키 · 여정 잠금 안 · ★1102 E1-2)',
  'utils/journey-ai-generator.ts': '여정 다듬기(잔액 부족 = 던짐 · 결과 전 차감)',
  'utils/journey-draft-save.ts': '여정 초안 저장 크레딧(등록)',
  'utils/journey-executor.ts': '여정 발송 크레딧(발송)',
  'utils/one-line-ct/index.ts': '한 줄 판정 크레딧(한 줄 주문 CT · 성공 뒤)',
  'utils/planner-executor.ts': '플래너 당일 문안비(발송 접수 뒤)',
  'utils/predictive-worker.ts': '예측 일 갱신(회사 + 날짜 멱등 · 정산)',
  'routes/ai.ts': '풀분석 진입 정산(라우트가 묶음 주인 · orchestrate)',
};
describe('R4 넓힘(1025) — 원장 직접 차감 = 허용 목록 · 회사 AI 호출 = 묶음 안', () => {
  it('deductCreditOutcome · deductCreditSafe 를 직접 부르는 파일 = 허용 목록(이유)', () => {
    const files = SERVER_SRC.filter((f) => /\b(?:deductCreditOutcome|deductCreditSafe)\(/.test(stripComments(be(f))));
    const used = new Set(files.filter((f) => DIRECT_DEDUCT_OK[f]));
    expect(files.filter((f) => !DIRECT_DEDUCT_OK[f])).toEqual([]);
    expect(unusedKeys(DIRECT_DEDUCT_OK, used)).toEqual([]);
  });
});

// ── R4 짝(1026 · Codex 1R 돈 묶음) — ① 만든 것을 걷기 전에 내놓은 자리 = settleOrUndo 한 벌 ② 쓸 결과 판정 = 최종 결과 기준 ──
/** accept 가 늘 참인 자리(쓸 수 없는 결과면 run 이 던진다) */
const ACCEPT_ALWAYS_OK: Record<string, string> = {
  'utils/ai-segment-generator.ts': '조건 변환은 쓸 수 없는 결과면 던진다(빈 조건 · 형식 오류 · 검증 실패 = SegmentGenerationError)',
  'services/ai.ts': '타겟 추천 = 형식 오류면 던지고 · 조건이 비어도 채널 · 시각 · 변수 추천이 결과다',
  'utils/dm/dm-template-make.ts': '★1230 C220 첫 장면 그림 = 생성 · 다듬기 · 이 회사 폴더 저장이 모두 run 안 · 하나라도 못 하면 던진다(차감 0 · 올린 사진으로)',
};
describe('R4 짝(1026) — 걷기 전 내놓은 결과는 한 함수로 되돌리고 · 쓸 결과는 최종 결과로 판정한다', () => {
  it('정산을 try 로 감싸 손으로 되돌리는 꼴 0(되돌리기 실패 = 경보가 있는 settleOrUndo 한 벌)', () => {
    const bad = SERVER_SRC.filter((f) => /try\s*\{\s*await settleCreditAfterSuccess\(/.test(stripComments(be(f))));
    expect(bad).toEqual([]);
    const ct = stripComments(be('utils/ai-credit.ts'));
    const so = ct.slice(ct.indexOf('export async function settleOrUndo('), ct.indexOf('export async function settleCreditInTx('));
    expect(so).toContain("tag: 'ORPHAN'");
    expect(so).toContain('throw err;');
  });
  it('accept 가 늘 참인 자리 = 면제(이유)뿐 · 낡은 면제 0', () => {
    const found = SERVER_SRC.filter((f) => /accept:\s*\(\s*\w*\s*\)\s*=>\s*true\b/.test(stripComments(be(f))));
    expect(found.filter((f) => !ACCEPT_ALWAYS_OK[f])).toEqual([]);
    expect(Object.keys(ACCEPT_ALWAYS_OK).filter((k) => !found.includes(k))).toEqual([]);
  });
  // ★ 1026 Codex 2R — AI JSON 칸 = 글일 때만(aiStr) · String(parsed.x || …) 는 객체 칸을 「[object Object]」 글로 만들어 화면에 내고 「쓸 결과」로 셌다
  it('AI JSON 을 읽는 파일 = String(parsed.칸 || …) 0(aiStr 한 벌)', () => {
    const bad = SERVER_SRC.filter((f) => { const s = stripComments(be(f)); return /extractJsonFromAiText\(/.test(s) && /String\(parsed\??\.\w+\s*\|\|/.test(s); });
    expect(bad).toEqual([]);
    expect(stripComments(be('utils/ai-json.ts'))).toContain('export function aiStr(v: unknown, fallback = \'\'): string {');
  });
  it('저장 트랜잭션 안의 차감 = settleCreditInTx(같은 연결) · 다른 연결 정산 0(브랜드 보이스)', () => {
    const mem = stripComments(be('routes/ai-memory.ts'));
    const i = mem.indexOf('await settleCreditInTx(client, {');
    expect(i).toBeGreaterThan(-1);
    expect(mem.lastIndexOf("await client.query('BEGIN');", i)).toBeGreaterThan(-1);
    expect(mem.indexOf("await client.query('COMMIT');", i)).toBeGreaterThan(i);
    expect(mem).not.toContain('settleCreditAfterSuccess(');
  });
});

// ── R5 넓힘 ──
describe('R5 넓힘(1025) — 보인 글 = 나가는 글(자리마다 같은 함수)', () => {
  it('#88 테스트 메일 = 실발송과 같은 껍데기(composeCampaignShell) · (광고) 붙이기는 그 함수 한 곳', () => {
    const route = stripComments(be('routes/email.ts'));
    const t = route.indexOf("router.post('/campaigns/:id/test-send'");
    expect(t).toBeGreaterThan(-1);
    expect(route.slice(t, t + 4000)).toContain('composeCampaignShell(');
    const eng = stripComments(be('utils/email-channel.ts'));
    expect(eng).toContain('const shell = composeCampaignShell(campaign, adFooter);');
    expect((eng.match(/\(광고\) \$\{subject\}/g) || []).length).toBe(1);   // 메일 제목 (광고) = composeCampaignShell 한 곳(미오픈자 SMS 문장은 다른 채널)
    expect((route.match(/\(광고\) \$\{/g) || []).length).toBe(0);
  });
  it('#28 멈춤 링크 화면 · 담당자 정지 = 나가는 문안 함수(loadProposalFinalCopy) · #29 화면 검사 = 발송 조립(operatorFinalCopyAt)', () => {
    expect(stripComments(be('utils/autosend-stop-link.ts'))).toContain('loadProposalFinalCopy(');
    const op = stripComments(be('utils/continuous-operator.ts'));
    const a = op.indexOf('export async function adminStopProposal(');
    expect(op.slice(a, op.indexOf('\n}\n', a))).toContain('loadProposalFinalCopy(');
    const r = op.indexOf('export async function startProposalSpamRetest(');
    expect(op.slice(r, op.indexOf('\n}\n', r))).toContain('operatorFinalCopyAt(');
    expect(SERVER_SRC.filter((f) => /\bresolveRetestCopy\b/.test(stripComments(be(f))))).toEqual([]);
  });
});

// ── R7 넓힘(함수 단위) ──
const SPAM_RUNNER = /\b(?:autoSpamTestWithRegenerate|runPlannerSpamTest|getSpamTestBatchResults|autoSpamTest)\(/;
const SPAM_VERDICT = /\b(?:spamVerdictOf|spamVerdictWithRetry|batchVerdictOf|spamCheckPlannerVerdict|testCopyVariantsUntilPass)\(/;
describe('R7 넓힘(1025) — 스팸 결과를 읽는 함수 = 공용 판정 셋(함수 단위)', () => {
  it('검사를 부르고 결과(spamResult · passedVariantId)를 읽는 단위는 공용 판정을 부른다', () => {
    const { units } = scanSources();
    const bad = units.filter((u) => !u.file.endsWith('spam-test-queue.ts') && SPAM_RUNNER.test(u.body)
      && /\.spamResult\b|\.passedVariantId\b/.test(u.body) && !SPAM_VERDICT.test(u.body)).map((u) => u.key);
    expect(bad).toEqual([]);
  });
  it('원값 비교(spamResult === \'pass\')로 통과를 정하지 않는다(공용 판정 파일 밖 0)', () => {
    const hits = SERVER_SRC.filter((f) => !f.endsWith('spam-test-queue.ts'))
      .flatMap((f) => stripComments(be(f)).split('\n').map((l, i) => [f, i + 1, l] as const))
      .filter(([, , l]) => /spamResult\s*===\s*'pass'|spamResult\s*!==\s*'pass'/.test(l) && !/spamVerdictOf\(/.test(l)
        && !/spamResult\s*!==\s*'pass'\s*\?\s*[\w?.]+\.spamResult\s*:\s*'failed'/.test(l))   // 판정 뒤 기록 글자(통과 아닌 원값 그대로 · 아니면 failed)
      .map(([f, n]) => `${f}:${n}`);
    expect(hits).toEqual([]);
  });
  it('#46 고친 문안 검사 = 판정 셋(막힘 · 장애를 한 값으로 접지 않는다)', () => {
    const src = stripComments(be('utils/planner-copy.ts'));
    expect(src).not.toMatch(/\.then\(\s*\(r\)\s*=>\s*!!r\s*\)/);
    expect(src).not.toMatch(/export async function spamCheckPlannerCopy\(/);
  });
});

// ── R10 넓힘 ──
/** 유틸 · 서비스의 한국어 일반 Error — 사람이 고칠 입력 · 상태가 아닌 것(내부 · 설정 · 외부 원문 · AI 해석 · DB 마이그레이션 안내) · 키 = 파일|문장 앞머리 */
const PLAIN_ERROR_OK: Record<string, string> = {
  // ★1203 맞춤 제안 틀(utils/pitch-template.ts renderPitchHtml) — 입력은 초안 CT 가 먼저 거른다
  "utils/pitch-template.ts|알 수 없는 업종 틀입니다": "맞춤 제안 렌더 입력 방어(초안 CT utils/pitch-images.ts 가 UserFacingError 로 먼저 거른 값만 넘긴다 · 코드 잘못 방어 · 고객 응답 길 0)",
  "utils/pitch-template.ts|업체 이름은 1 ~ 20자 한 줄이어야 합니": "맞춤 제안 렌더 입력 방어(초안 CT utils/pitch-images.ts 가 UserFacingError 로 먼저 거른 값만 넘긴다 · 코드 잘못 방어 · 고객 응답 길 0)",
  "utils/pitch-template.ts|이 틀은 제품 …개가 필요합니다": "맞춤 제안 렌더 입력 방어(초안 CT utils/pitch-images.ts 가 UserFacingError 로 먼저 거른 값만 넘긴다 · 코드 잘못 방어 · 고객 응답 길 0)",
  "utils/pitch-template.ts|제품명은 1 ~ 80자 한 줄 · 가격 · ": "맞춤 제안 렌더 입력 방어(초안 CT utils/pitch-images.ts 가 UserFacingError 로 먼저 거른 값만 넘긴다 · 코드 잘못 방어 · 고객 응답 길 0)",
  "utils/pitch-template.ts|이 틀의 예시 영상이 아닙니다": "맞춤 제안 렌더 입력 방어(★1219 C196 초안 cf = choosePitchCf 가 UserFacingError 로 먼저 거른 값만 · 코드 잘못 방어 · 고객 응답 길 0)",
  "utils/pitch-cf.ts|맞춤 제안 영상 레시피가 없습니다(…)": "맞춤 제안 후보표 정의 방어(★1219 C196 · 기본 후보 = 고정 레시피 id · 시험 c196-pitch-cf-1219 가 다섯 틀 모두 레시피 · 해시를 잡는다 · 고객 입력 길 0)",
  "utils/pitch-cf.ts|맞춤 제안 영상 파일이 없거나 해시가 다릅니": "맞춤 제안 영상 자산 방어(★1219 C196 · 시험 c196-pitch-cf-1219 가 파일 · 해시를 잡는다 · 발급 화면 = 공용 500 문장 · 고객 응답 길 0)",
  "utils/pitch-template.ts|칸 이미지가 없거나 꼴이 다릅니다(…)": "맞춤 제안 렌더 입력 방어(초안 CT utils/pitch-images.ts 가 UserFacingError 로 먼저 거른 값만 넘긴다 · 코드 잘못 방어 · 고객 응답 길 0)",
  // ★1110 적재 묶음 트랜잭션 CT — 워커 안에서만 잡히는 내부 상태 오류(고객 응답 · 라우트 길 0)
  "utils/queue-load-tx.ts|이미 끝난 적재 트랜잭션": "같은 트랜잭션 두 번 커밋 = 코드 잘못 방어 · 워커 안에서만 · 고객 응답 길 0",
  "utils/queue-load-tx.ts|커밋 기록 중복인데 줄을 읽지 못함": "MySQL 이상(중복 키 뒤 줄 없음) · 워커가 보류로 받음 · 고객 응답 길 0",
  // ★1028 자사몰 대비 K8 · M24 — 사용자 조건이 아닌 운영 · 위조 갈래(라우트가 고객 문장으로 따로 답한다)
  "utils/oauth-pending.ts|승인 상태가 없습니다(만료 또는 변조).": "몰 콜백 위조 · 만료(콜백이 오류 화면으로 답함 · 코드 잘못 아님 · 고객 조건 아님)",
  "utils/secret-box-reseal.ts|CDP_SECRET_BOX_KEY 가 없거나": "운영 스크립트 전제(키 없음 = 서버 설정 · 화면 경로 없음)",
  "utils/agency-send-intake.ts|수신자 적재 불일치: 기대 … 실제 …": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/agency-send-link.ts|JWT_SECRET 미설정: 승인 토큰을 서": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  // ★1210 C183 대행 메일 잠긴 첨부 — 부르는 쪽 = 메일 워커 · 직원 링크 라우트(고객 응답 길 0)
  "utils/agency-send-link.ts|JWT_SECRET 미설정: 암호 넣기 토큰": "서버 설정 누락(운영 설정 · 직원 링크 라우트 = 500 · 고객 응답 길 0)",
  "utils/agency-send-mail-worker.ts|보류 이력 반려를 닫지 못했습니다(원장이 선": "내부 처리 실패(메일 워커 일반 catch = markProcessFailure 재시도 · 고객 회신 0 · 로그만)",
  "utils/secret-box.ts|[secret-box] 봉인 열쇠 없음(CD": "서버 설정 누락(부르는 쪽이 secretBoxReady 로 먼저 막는다 · 라우트 503 SECRET_BOX_MISSING · 고객 응답 길 0)",
  "utils/agent-charge-core.ts|주문 원복 불일치: …/…": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/ai-json.ts|extractJsonFromAiText: 빈": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "utils/alimtalk-api.ts|[IMC] 환경변수가 설정되지 않았습니다: ": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/auto-campaign-worker.ts|발송 대상 조건이 비어 있음 (조건 없는 전": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/autosend-stop-link.ts|JWT_SECRET 미설정: 자동마케팅 멈춤": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/basic-trial.ts|무료체험 요금제가 존재하지 않습니다.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/basic-trial.ts|고객사를 찾을 수 없습니다.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/batch-ai.ts|ANTHROPIC_API_KEY 환경변수가 ": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/batch-ai.ts|requests 배열은 1건 이상 필요합니다": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/batch-ai.ts|Anthropic Batch API 1회 한": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-080.ts|서명 비밀키가 설정되지 않았습니다.": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/billing-080.ts|정규형 불가, 비정수 금액": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-080.ts|KT 명세서에서 080 번호별 금액을 읽지 ": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/billing-080.ts|대상월 형식이 올바르지 않습니다 (YYYY-": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-080.ts|항목 내용을 입력해주세요.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-080.ts|건당 금액(공급가)을 1원 이상 정수로 입력": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-080.ts|수량은 1~100 사이로 입력해주세요.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-080.ts|회사를 선택해주세요.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-080.ts|그 달 정산이 이미 발행돼 있어 항목을 추가": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-080.ts|그 달 전체가 이미 발행된 정산 기간(또는 ": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-080.ts|판독 결과 서명이 유효하지 않습니다. 명세서": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-080.ts|명세서 검산에 실패해 반영할 수 없습니다: ": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-bulk.ts|발급 대상에서 제외됨: 대기 중 수동 정산 ": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-issue.ts|청구 상세 적재 수량이 맞지 않습니다 (적재": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-lock.ts|정산 잠금 대상 중 실재하지 않는 고객사가 ": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-recipients.ts|수신자 이메일 형식이 올바르지 않습니다: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/billing-recipients.ts|알 수 없는 문서 유형입니다: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/biz-registration-extract.ts|판독할 파일이 없습니다. jpg/png/we": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/biz-registration-extract.ts|사업자등록증에서 정보를 읽지 못했습니다. 글": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/brand-message.ts|object 아님": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/cafe24-client.ts|CAFE24_CLIENT_ID / CAFE2": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/cafe24-client.ts|카페24 OAuth 환경변수가 설정되지 않았": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/cafe24-client.ts|카페24 토큰 교환 실패 (…): …": "외부 연동 · 조회 실패 원문(로그 · 고객에게는 라우트 안내 문장)",
  "utils/cafe24-client.ts|카페24 API 호출 실패 (…): …": "외부 연동 · 조회 실패 원문(로그 · 고객에게는 라우트 안내 문장)",
  "utils/cdp-member-token.ts|회원 토큰 서명 키가 없습니다(서버 설정).": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/channel-eligibility.ts|안전하지 않은 테이블 alias: …": "내부 불변식(SQL 조각 안전)",
  "utils/charge-approve-link.ts|JWT_SECRET 미설정: 승인 토큰을 서": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/citations.ts|ANTHROPIC_API_KEY 환경변수가 ": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/citations.ts|Citations 사용할 documents ": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/company-merge.ts|파생할 수 없는 FK 서명: …": "내부 불변식(SQL 조각 안전)",
  "utils/company-merge.ts|허용되지 않는 테이블명: …": "내부 불변식(SQL 조각 안전)",
  "utils/company-merge.ts|허용되지 않는 컬럼명: …": "내부 불변식(SQL 조각 안전)",
  "utils/company-smtp-client.ts|암호화할 비밀번호 필수": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/company-smtp-client.ts|복호화할 비밀번호 필수": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/company-smtp-client.ts|companyId 필수": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/company-smtp-client.ts|companyId + toEmail 필수": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/company-smtp-client.ts|회사 SMTP 설정 조회 실패": "외부 연동 · 조회 실패 원문(로그 · 고객에게는 라우트 안내 문장)",
  "utils/company-smtp-client.ts|companyId + to + subject": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/continuous-operator.ts|DB 마이그레이션 필요: continuous": "DB 마이그레이션 안내(운영자 503 · db_alter_safety_net)",
  "utils/continuous-operator.ts|스팸 검사 결과를 저장할 제안 행이 없습니다": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/continuous-operator.ts|발송 시도 표식 실패(제안 상태 변경)": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/continuous-operator.ts|발송 크레딧 차감을 확인하지 못함": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/crm-agency-proposal-core.ts|AI가 유효한 캠페인 플랜을 생성하지 못했습": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "utils/crm-agency-proposal.ts|회사를 찾을 수 없습니다.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/custom-self-hosted-adapter.ts|자체 호스팅 자사몰은 OAuth 흐름이 없습": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/custom-self-hosted-adapter.ts|자체 호스팅 자사몰은 OAuth code 교": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/custom-self-hosted-adapter.ts|자체 호스팅 자사몰은 token refres": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/demo-data.ts|합성 데이터 키가 시연 회사·허용 목록 회사": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/demo-data.ts|옛 방식으로 만든 시연 회사입니다. 새 시연": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/direct-send-core.ts|중화 UPDATE rowCount=…": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/direct-send-core.ts|queued 전환 rowCount=…": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/email-channel.ts|email_campaigns.design c": "DB 마이그레이션 안내(운영자 503 · db_alter_safety_net)",
  "utils/email-tracking.ts|EMAIL_TRACKING_SECRET / ": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/event-brief.ts|JSON 없음": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "utils/fk-delete-plan.ts|… 지운 수(…)가 센 수(…)와 달라 멈춥": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/gateway-template-mapping.ts|GATEWAY_TMPL_API_TOKEN 미": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/godo-adapter.ts|고도몰은 폴링 연동입니다. 한줄로 관리자 →": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/godo-adapter.ts|고도몰은 OAuth code 교환이 없습니다": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/godo-adapter.ts|고도몰은 token refresh가 없습니다": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/godo-adapter.ts|고도몰은 webhook을 사용하지 않습니다(": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/imweb-client.ts|IMWEB_CLIENT_ID / IMWEB_": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/imweb-client.ts|아임웹 OAuth 환경변수가 설정되지 않았습": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/imweb-client.ts|아임웹 API 호출 실패 (…): …": "외부 연동 · 조회 실패 원문(로그 · 고객에게는 라우트 안내 문장)",
  "utils/imweb-client.ts|아임웹 API 호출 실패(재시도 소진)": "외부 연동 · 조회 실패 원문(로그 · 고객에게는 라우트 안내 문장)",
  "utils/inapp-ai-generator.ts|AI 응답 JSON 파싱 실패: …\\n응답 ": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "utils/inapp-explainer.ts|companyId + messageId 필수": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/inapp-funnel-stats.ts|companyId + messageId 필수": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/inapp-funnel-stats.ts|companyId 필수": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/inapp-message.ts|cdp_inapp_messages.desig": "DB 마이그레이션 안내(운영자 503 · db_alter_safety_net)",
  "utils/inapp-message.ts|cdp_inapp_messages.image": "DB 마이그레이션 안내(운영자 503 · db_alter_safety_net)",
  "utils/inapp-message.ts|cdp_inapp_messages.poste": "DB 마이그레이션 안내(운영자 503 · db_alter_safety_net)",
  "utils/inapp-quick-action.ts|companyId + messageId 필수": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/inapp-segment-matcher.ts|companyId는 필수입니다.": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/inapp-variant-optimizer.ts|companyId + parentMessag": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/inicis-client.ts|[inicis-client] INICIS_M": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/invoice-confirm.ts|정산 행을 찾지 못했습니다": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/journey-ai-generator.ts|추천 칸 수(…)보다 적게 설계됐습니다(…)": "AI 응답 실패(계획보다 적게 설계 · 다시 시도)",
  "utils/journey-identity-signals.ts|안전하지 않은 테이블 alias: …": "내부 불변식(SQL 조각 안전)",
  "utils/journey-intake-grace.ts|안전하지 않은 테이블 alias: …": "내부 불변식(SQL 조각 안전)",
  "utils/journey-pause-handler.ts|JOURNEY_PAUSE_TOKEN_SECR": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/journey-send-claim.ts|단계 캠페인을 찾지 못해 적재 여부를 확인할": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/journey-send-claim.ts|발송 테이블을 찾지 못해 적재 여부를 확인할": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/liquid-templating.ts|Tag 미종결 (position …)": "템플릿 파서 안쪽(검증 함수가 받아 칸 번호 문장으로 바꾼다 · #119)",
  "utils/liquid-templating.ts|Output 미종결 (position …)": "템플릿 파서 안쪽(검증 함수가 받아 칸 번호 문장으로 바꾼다 · #119)",
  "utils/liquid-templating.ts|assign 문법 오류 (position …": "템플릿 파서 안쪽(검증 함수가 받아 칸 번호 문장으로 바꾼다 · #119)",
  "utils/liquid-templating.ts|미지원 tag: … (position …)": "템플릿 파서 안쪽(검증 함수가 받아 칸 번호 문장으로 바꾼다 · #119)",
  "utils/liquid-templating.ts|if 분기 토큰 오류": "템플릿 파서 안쪽(검증 함수가 받아 칸 번호 문장으로 바꾼다 · #119)",
  "utils/liquid-templating.ts|if 미종결: 예상치 못한 tag: …": "템플릿 파서 안쪽(검증 함수가 받아 칸 번호 문장으로 바꾼다 · #119)",
  "utils/liquid-templating.ts|for 문법 오류 (position …)": "템플릿 파서 안쪽(검증 함수가 받아 칸 번호 문장으로 바꾼다 · #119)",
  "utils/liquid-templating.ts|for 미종결": "템플릿 파서 안쪽(검증 함수가 받아 칸 번호 문장으로 바꾼다 · #119)",
  "utils/liquid-templating.ts|case 미종결: 예상치 못한 tag: …": "템플릿 파서 안쪽(검증 함수가 받아 칸 번호 문장으로 바꾼다 · #119)",
  "utils/liquid-templating.ts|comment 미종결": "템플릿 파서 안쪽(검증 함수가 받아 칸 번호 문장으로 바꾼다 · #119)",
  "utils/makeshop-client.ts|메이크샵 토큰 발급 응답에 access_to": "외부 연동 · 조회 실패 원문(로그 · 고객에게는 라우트 안내 문장)",
  "utils/makeshop-client.ts|메이크샵 API 호출 실패 (…): …": "외부 연동 · 조회 실패 원문(로그 · 고객에게는 라우트 안내 문장)",
  "utils/makeshop-client.ts|메이크샵은 OAuth 리다이렉트가 아니라 애": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/makeshop-client.ts|메이크샵은 authorize code 교환을": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/makeshop-client.ts|메이크샵 자격(client_id/secret": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/mall-consent.ts|consentSql: 고객 id 열은 표(별": "내부 불변식(SQL 조각 안전)",
  "utils/mall-consent.ts|consentCountTrue: 전화 열은 ": "내부 불변식(SQL 조각 안전)",
  "utils/multi-goal-decisioning.ts|AI 응답에서 JSON 찾을 수 없음": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "utils/naver-commerce-client.ts|네이버 커머스 토큰 발급 응답에 access": "외부 연동 · 조회 실패 원문(로그 · 고객에게는 라우트 안내 문장)",
  "utils/naver-commerce-client.ts|네이버 커머스 API 호출 실패 (…): …": "외부 연동 · 조회 실패 원문(로그 · 고객에게는 라우트 안내 문장)",
  "utils/naver-commerce-client.ts|네이버 스마트스토어는 OAuth 리다이렉트가": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/naver-commerce-client.ts|네이버 스마트스토어는 authorize co": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/onboarding-wizard.ts|잘못된 step 번호: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/payment-processor.ts|[payment-processor] 결제 금": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/payment-processor.ts|[payment-processor] 결제 승": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/payment-processor.ts|[payment-processor] pend": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/payment-processor.ts|[payment-processor] 결제 주": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/payment-processor.ts|[payment-processor] 회사 영": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/payment-processor.ts|[payment-processor] 선불 회": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/payment-processor.ts|[payment-processor] paym": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/plan-feature-intros-serve.ts|JWT_SECRET 없음: 영상 주소를 서명": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/plan-recommend.ts|answers 검증 미통과: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/planner-executor.ts|문안비 차감을 확인하지 못해 보내지 않았습니": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/planner-review.ts|쌍 생략이 일부만 적용됐습니다": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/planner-review.ts|쌍 재확인 진입이 일부만 적용됐습니다": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/prepaid.ts|company_id=… 잔액 갱신 실패": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/sales-outreach-catalog.ts|카탈로그 DM 발행 주소를 만들지 못했습니다": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-jobs.ts|AI가 빈 문안을 반환했습니다": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-jobs.ts|OUTREACH_COMPANY_ID·OUTR": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-jobs.ts|앞 단계 산출물이 없어 메일을 조립할 수 없": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-produce.ts|OUTREACH_COMPANY_ID·OUTR": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-produce.ts|이미지 생성 서비스가 준비되지 않았습니다.": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-produce.ts|임시 저장소 기록에 실패했습니다.": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-produce.ts|포스터 임시 저장에 실패했습니다.": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-produce.ts|이미지 저장에 실패했습니다.": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-produce.ts|AI가 섹션을 돌려주지 않았습니다.": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-produce.ts|면허 인용에 출처 없는 배너 전사문이 섞였습": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-produce.ts|내부 발행은 내부 전용 회사 계정으로만 가능": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-produce.ts|모바일 DM 발행 주소를 만들지 못했습니다.": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-produce.ts|이메일 버튼 라벨은 8자 이내여야 합니다: ": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/sales-outreach-purge.ts|DM 중지 실패(…): …": "직원 영업 도구(슈퍼관리자 화면)",
  "utils/send-usage-aggregation.ts|에이전트 발송 통계를 조회하지 못했습니다(P": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/sender-auth.ts|JWT_SECRET 미설정: 기기 증명을 만": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/sender-registration.ts|승인 대기 상태의 담당자를 찾을 수 없습니다": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/sender-registration.ts|먼저 담당자 등록 및 위임장 승인을 완료해주": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/sender-registration.ts|이미 동일 번호로 승인 대기 중인 신청이 있": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/sender-registration.ts|이미 등록된 발신번호입니다.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/sender-registration.ts|승인 대기 상태의 신청을 찾을 수 없습니다.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/sender-registration.ts|이미 등록된 발신번호입니다. 신청을 반려 처": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/sender-registration.ts|… 신청을 반려해주세요.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/sender-registration.ts|… 상한을 조정한 뒤 승인해주세요.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/sender-registration.ts|해당 발신번호를 찾을 수 없습니다.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/sender-registration.ts|같은 회사에 속하지 않는 사용자가 포함되어 ": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/plan-change-log.ts|무료체험(TRIAL)은 체험 부여(grant": "내부 불변식(배정 경로가 체험 CT 를 안 지남 = 코드 잘못 · 사람이 고칠 입력 아님 · 트랜잭션 롤백 + 실패 경보) ★1026",
  "utils/plan-change-log.ts|무료체험(TRIAL) 배정에 만료일이 없습니": "내부 불변식(체험 CT 가 만료일을 안 씀 = 코드 잘못 · 사람이 고칠 입력 아님 · 트랜잭션 롤백 + 실패 경보) ★1026",
  "utils/short-url.ts|companyId는 필수입니다.": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/short-url.ts|단축 URL 생성 실패 (hash 충돌 3회": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/sms-queue.ts|MMS는 이미지 첨부가 필수입니다 (inse": "내부 불변식(코드가 넘기는 값 · 사람이 고칠 입력 아님)",
  "utils/sms-queue.ts|적재 단위 …행 > 상한 …(호출부 오류)": "내부 불변식(묶음 발송이 단위를 상한 안으로 자른다 · ★1102)",
  "utils/sms-queue.ts|연결 번호 없음": "적재 단위 내부 실패(문장을 보내기 전 = 안 들어감 확정 · 재시도 · ★1102)",
  "utils/sms-queue.ts|MySQL 적재 상한을 넘겨 적재하지 않음(": "내부 적재 상한(★1124 확인 판 확인 문자 · 문장을 내기 전 = 안 들어감 확정 · 부르는 쪽 로그만 · 고객 노출 0)",
  "utils/journey-step-campaign.ts|단계 캠페인을 정하지 못했다 journey=": "묶음 발송 내부 불변식(★1102)",
  "utils/spam-fix/fix-run.ts|일감 번호를 고르지 못했습니다": "내부 처리 실패(로그 · 화면 = 라우트 공용 500 한 문장)",
  "utils/spam-test-queue.ts|환불 미완(… …건)": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/spam-test-queue.ts|환불 미완(…)": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/staging-sweeper.ts|JWT_SECRET 미설정: 발송 준비 보관": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/taxbill-popbill.ts|작성일자 형식 오류: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|uuid 형식 오류: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|문서번호 규격 위반: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|수정발행은 modifyCode와 당초 국세청": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|지원하지 않는 수정사유 코드: … (지원 =": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|…이(가) 정수가 아닙니다: …, 원 미만 ": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|합계 불일치: 공급가액 … + 세액 … ≠ ": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/taxbill-popbill.ts|원본 계산서에 음수 금액: 공급가액 … / ": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|부호가 섞인 장: 공급가액 … / 세액 …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|수정 장의 합계가 0원. 바꿀 것이 없는 수": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|사유 …(해제·이중발급)는 음(-) 문서만 ": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|공급받는자 사업자번호가 없거나 형식 오류: ": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|공급자(인비토) 사업자번호 형식 오류: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/taxbill-popbill.ts|참조 재전송 테이블(taxbill_email": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/team-pitch.ts|JWT_SECRET 미설정: Team 제안 ": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장 · 주소 발급 500 · 페이지 503 · ★1216 C192-H2)",
  "utils/totp.ts|JWT_SECRET 미설정: 2FA 등록 토": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/web-push.ts|Web Push 발송 환경이 준비되지 않았습": "서버 설정 누락(운영 설정 · 고객에게는 라우트 안내 문장)",
  "utils/woocommerce-adapter.ts|우커머스는 token refresh 가 없습": "연동 방식 불변식(부르지 않는 길 · 코드 잘못)",
  "utils/woocommerce-adapter.ts|우커머스 연동이 없는 몰입니다: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/woocommerce-plugin-zip.ts|플러그인 소스가 없습니다: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/zip-store.ts|zip 항목 이름이 올바르지 않습니다: …": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/zip-store.ts|zip 항목이 없습니다.": "축 밖 모듈(정산 · 결제 · 연동 · 관리) · 다음 구조체크에서 사용자 조건을 가른다",
  "utils/dm/dm-ab-test.ts|short_code 발급 실패": "내부 처리 실패(로그 · 경보 · 고객에게는 라우트 안내 문장)",
  "utils/dm/dm-ai.ts|빈 응답": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "utils/dm/dm-ai.ts|JSON 형식이 아닙니다: ": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "utils/dm/dm-ai.ts|JSON 파싱 실패: …, raw: …": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "utils/dm/dm-ai.ts|JSON 배열 형식이 아닙니다": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "utils/dm/dm-template-make.ts|모델 기준 그림 없음": "서버 자산 빠짐(★1230 C220 셋이 입기 · 같은 함수가 받아 올린 사진 진열대로 이어 감 · 차감 0 · 고객 응답 길 0)",
  "services/ai-orchestrator.ts|OrchestratorAI: target_a": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "services/ai-orchestrator.ts|OrchestratorAI: message_": "AI 응답 해석 실패(다시 시도 · 고객에게는 라우트 안내 문장)",
  "services/ai-orchestrator.ts|판정 형식 아님: …": "AI 응답 해석 실패(★C177 R122 · checkCompliance 같은 함수 catch 가 받아 판정 못함 · completed false · 고객에게는 고정 안내 문장 · 로그만)",
  "utils/inapp-bake.ts|장 수 다름(기대 … · 그림 …)": "내부 굽기 일꾼 실패(★C116 · 로그만 · 10분 쉼 · 고객 노출 0 · 옛 앱은 대체 서빙)",
  "utils/inapp-bake.ts|그리기 …": "내부 굽기 일꾼 실패(★C116 · 로그만 · 10분 쉼 · 고객 노출 0 · 옛 앱은 대체 서빙)",
  "utils/inapp-bake.ts|그림 도착 시간 초과": "내부 굽기 일꾼 실패(★C116 · 로그만 · 10분 쉼 · 고객 노출 0 · 옛 앱은 대체 서빙)",
  "utils/inapp-bake.ts|그린 장 수 다름(기대 … · 그림 …)": "내부 굽기 일꾼 실패(★C116 · 로그만 · 10분 쉼 · 고객 노출 0 · 옛 앱은 대체 서빙)",
  "utils/inapp-bake.ts|장 넘김 실패(… → …)": "내부 굽기 일꾼 실패(★C116 · 로그만 · 10분 쉼 · 고객 노출 0 · 옛 앱은 대체 서빙)",
  "utils/inapp-bake.ts|틀 상자 없음": "내부 굽기 일꾼 실패(★C116 · 로그만 · 10분 쉼 · 고객 노출 0 · 옛 앱은 대체 서빙)",
  "utils/inapp-bake.ts|받은 바이트 상한 넘음": "내부 굽기 일꾼 실패(★C116 · 로그만 · 10분 쉼 · 고객 노출 0 · 옛 앱은 대체 서빙)",
  // ★1222 C201 — 취소 정산(settleCancelOutcome)이 추측으로 적재 수 · 돈을 움직이지 않게 멈춘다
  "utils/prepaid.ts|차감 단가를 되읽지 못했습니다 campaig": "내부 처리 실패(정산 의무 refundPendingCancel 이 남아 일꾼이 다시 정산 · 라우트 catch = 공용 응답이라 원문은 로그만)",
  // ★1203 Team 다리 묶음 2 — 부르는 쪽 = Team 서버(사람 화면 0)
  "utils/team-billing.ts|달 꼴은 YYYY-MM": "코드 잘못 방어(다리 문 /v1/billing 이 isTeamBillingMonth 로 먼저 400 · 이 줄은 라우트를 거치지 않은 호출만)",
  "utils/team-notice.ts|Team 안내 문자 적재 0건": "내부 처리 실패(상한 기록은 남김 · 다리 문 500 · Team 문자 일꾼이 다시 보냄 · 고객 응답 길 0)",
  // ★1224 C208 비토 접속 안내 문자 — 부르는 쪽 = 비토 관리 API 서버(사람 화면 0)
  "utils/bito-notice.ts|비토 접속 안내 문자 적재 0건": "내부 처리 실패(연동 문 500 · 비토가 보내기 실패로 적고 다음 회차에 다시 정함 · 고객 응답 길 0)",
  // ★1207 §26-8 숏츠 CF 일꾼 — 부르는 쪽 = 일꾼 걸음(catch = 운영 경보 alertPassFailures · 고객 문장은 일 줄 error_text = VIDEO_MSG)
  "utils/video-cf-jobs.ts|엔진 거절 … …": "외부 엔진 거절 원문(일은 먼저 failed + 고객 문장 VIDEO_MSG · 원문은 운영 경보만 · 고객 응답 길 0)",
  "utils/video-cf-jobs.ts|제출 10분 넘게 답 없음 …": "엔진 무응답 운영 경보(같은 키로 다시 묻고 30분 더 계속이면 차감 없이 끝 · C213 · 고객 응답 길 0)",
  "utils/video-cf-jobs.ts|엔진이 40분 넘게 안 끝나 차감 없이 끝냄": "엔진 무응답 운영 경보(일은 먼저 failed + 고객 문장 VIDEO_MSG · 까닭은 운영 경보만 · 고객 응답 길 0)",
  // ★1228 C214 음원 일꾼 · 글자 그림 — 부르는 쪽 = 일꾼 걸음(catch = 운영 경보 · 1분 뒤 다시 · 고객 문장은 일 줄 error_text = AUDIO_MSG · VIDEO_MSG)
  "utils/audio-studio.ts|소리 길이 …초": "받은 소리 꼴 밖(곡 하나 다시 만듦 · 까닭은 운영 경보만 · 고객 응답 길 0)",
  "utils/audio-studio.ts|15초 판 길이 …": "15초 판 꼴 밖(곡 하나 다시 만듦 · 까닭은 운영 경보만 · 고객 응답 길 0)",
  "utils/audio-studio.ts|접수 30분이 지나 차감 없이 끝냄": "엔진 무응답 운영 경보(일은 먼저 failed + 고객 문장 AUDIO_MSG · 고객 응답 길 0)",
  "utils/audio-studio.ts|곡 …/… · …": "세 곡 가운데 덜 나옴(1분 뒤 빠진 곡만 다시 · 까닭은 운영 경보만 · 고객 응답 길 0)",
  "utils/cf-overlay.ts|글자 그림 자리 없음": "서버 크롬 자리 둘이 참(영상 일꾼이 1분 뒤 다시 · 고객 응답 길 0)",
  "utils/video-cf-jobs.ts|정규화 꼴 밖 …": "내부 처리 실패(일은 먼저 failed + 고객 문장 VIDEO_MSG · 꼴 원문은 운영 경보만 · 고객 응답 길 0)",
  // ★1205 C178 카페24 주문 조회 — 부르는 쪽 = 웹훅 처리(사람 화면 0 · 던짐 = 그 전달 실패 · 재처리 워커 · 소진 경보)
  "utils/cafe24-order-fetch.ts|카페24 일괄 주문 조회에서 …건 중 …건을": "외부 연동 · 조회 실패 원문(웹훅 전달 실패 기록 · 재처리 · 고객 응답 길 0)",
  "utils/cafe24-order-fetch.ts|카페24 주문 상세 응답에 주문이 없습니다 ": "외부 연동 · 조회 실패 원문(웹훅 전달 실패 기록 · 재처리 · 고객 응답 길 0)",
  "utils/cafe24-order-fetch.ts|카페24 환불 기록이 조회 상한(…건)을 넘": "외부 연동 · 조회 실패 원문(웹훅 전달 실패 기록 · 재처리 · 고객 응답 길 0)",
  "utils/cafe24-order-handle.ts|카페24 연동 행이 없어 주문을 조회할 수 ": "외부 연동 · 조회 실패 원문(웹훅 전달 실패 기록 · 재처리 · 고객 응답 길 0)",
  "utils/cafe24-restock-interest.ts|카페24 연동 행이 없어 관심 고객을 조회할": "외부 연동 · 조회 실패 원문(웹훅 전달 실패 기록 · 재처리 · 고객 응답 길 0)",
};
describe('R10 넓힘(1025) — 사용자 조건 = 오류 종류(UserFacingError) · 라우트 catch = 공용 응답', () => {
  const found: string[] = [];
  for (const f of SERVER_SRC.filter((x) => !x.startsWith('routes/'))) {
    for (const m of stripComments(be(f)).matchAll(/throw new Error\(\s*(['`"])((?:(?!\1).)*?[가-힣](?:(?!\1).)*?)\1/g)) {
      found.push(`${f}|${m[2].replace(/\$\{[^}]*\}/g, '…').slice(0, 24)}`);
    }
    // ★ 1025 빈틈 — 「값 || '한국어'」 꼴도 같은 결함(옛 시험은 글 머리만 봐 operator-audience 두 자리를 놓쳤다)
    for (const m of stripComments(be(f)).matchAll(/throw new Error\(\s*[^'`"\s)][^;\n]*?\|\|\s*(['`"])((?:(?!\1).)*?[가-힣](?:(?!\1).)*?)\1/g)) {
      found.push(`${f}|${m[2].replace(/\$\{[^}]*\}/g, '…').slice(0, 24)}`);
    }
  }
  it('한국어 일반 Error = 면제(이유)뿐 · 낡은 면제 0', () => {
    expect(found.filter((x) => !PLAIN_ERROR_OK[x])).toEqual([]);
    expect(Object.keys(PLAIN_ERROR_OK).filter((k) => !found.includes(k))).toEqual([]);
  });
  // ★ 1026 Codex 1R — 공용 응답이 다른 if(DB 마이그레이션 등) 안에 갇히면 일반 길에서 안 불린다(40곳 · 위 시험은 「앞에 있다」만 봐 통과했다)
  it('12기능 라우터의 5xx catch 는 공용 응답(respondUserError)을 먼저 부른다 · catch 바닥 높이(일반 길) · 안쪽은 「오류 종류면」 블록만 · throw 뒤 0', () => {
    const bad: string[] = [];
    for (const file of ALL_ROUTERS.filter((f) => ONE_LINE_ROUTERS.has(f))) {
      const src = stripComments(be(`routes/${file}`));
      for (const m of src.matchAll(/catch\s*\(\s*(\w+)(?:\s*:\s*\w+)?\s*\)\s*\{/g)) {
        const start = (m.index ?? 0) + m[0].length;
        let i = start, depth = 1;
        const opens: number[] = [];
        let topLevelCall = false, ufeBlockCall = false;
        let lastTop5xx = -1, firstTopCall = -1;
        while (i < src.length && depth) {
          const ch = src[i];
          if (ch === '{') { depth++; opens.push(i); }
          else if (ch === '}') { depth--; opens.pop(); }
          else if (src.startsWith('respondUserError(', i) || src.startsWith('userErrorResponse(', i)) {
            if (depth === 1) { topLevelCall = true; if (firstTopCall < 0) firstTopCall = i; }
            else {
              const opener = src.slice(src.lastIndexOf('\n', opens[opens.length - 1]) + 1, opens[opens.length - 1]);
              if (/instanceof UserFacingError/.test(opener)) ufeBlockCall = true;
              else bad.push(`${file}:${src.slice(0, i).split('\n').length} 갇힘`);
            }
            const before = src.slice(src.lastIndexOf(';', src.lastIndexOf('\n', i)) - 40, src.lastIndexOf('\n', i));
            if (/\bthrow \w+;\s*$/.test(before)) bad.push(`${file}:${src.slice(0, i).split('\n').length} throw 뒤`);
          } else if (depth === 1 && lastTop5xx < 0 && src.startsWith('res.status(', i) && /^res\.status\(\s*5\d\d/.test(src.slice(i, i + 20))) lastTop5xx = i;   // 첫 바닥 5xx
          i++;
        }
        if (lastTop5xx >= 0 && !ufeBlockCall && (!topLevelCall || firstTopCall > lastTop5xx)) bad.push(`${file}:${src.slice(0, m.index).split('\n').length} 일반 길 없음`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('라우트가 오류 글자로 상태를 짐작하지 않는다(필수 · 0건 · 미완료 · 찾을 수 없 · 허용 → 400 꼴 0 · 12기능)', () => {
    const bad: string[] = [];
    for (const file of ALL_ROUTERS.filter((f) => ONE_LINE_ROUTERS.has(f))) {
      stripComments(be(`routes/${file}`)).split('\n').forEach((l, i) => {
        if (/message\??\.includes\('(?:필수|0건|미완료|허용|올바르지|초과|찾을 수 없)/.test(l) && /\?\s*4\d\d\s*:\s*5\d\d|status\(4\d\d\)/.test(l + ' ')) bad.push(`${file}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});

// ── R11 넓힘 ──
const R11_ALLOWED_WORDS = /(?<![A-Za-z])(?:DM|SMS|LMS|MMS|RCS|URL|ID|CSV|SMTP|AI|API|SNS|PDF|HTML|QR|PC|VIP|SDK|KB|MB|GB|OK|DB|CDP|KT|SKT|LGU|JPG|JPEG|PNG|GIF|WebP|WEBP|MP4|MOV|jpg|jpeg|png|gif|webp|xlsx|xls|csv|txt|Push|Web|In-app|Email|ROI|CTR|KISA|YouTube|Instagram|Kakao|Gmail|Naver|Google|Cafe24|WooCommerce|A|B|C|D|N|X|D-Day|ALTER|https?|www|com|kr|co|app)(?![A-Za-z])/g;
/** 개발자 연동 주소(SDK · 웹훅 · 수집) — 받는 쪽이 개발자라 칸 이름이 맞다 */
const R11_DEV_API_ROUTES: Record<string, string> = {
  'cdp.ts POST /ingest': 'SDK 수집(개발자 API · 칸 이름 = 문서의 칸)', 'cdp.ts POST /identify': 'SDK(개발자 API)', 'cdp.ts POST /event': 'SDK(개발자 API)',
  'cdp.ts POST /order': 'SDK(개발자 API)', 'cdp.ts POST /journey-variants/:variantId/track': 'SDK(개발자 API)', 'cdp.ts POST /inapp/track': 'SDK(개발자 API)',
  'cdp.ts POST /webhook/custom': '자사몰 웹훅(개발자 API · 헤더 이름 = 문서)', 'cdp.ts POST /push/subscribe': 'SDK 웹 푸시(개발자 API)',
  'cdp.ts POST /push/unsubscribe': 'SDK 웹 푸시(개발자 API)', 'cdp.ts POST /bulk-import': '대량 가져오기(개발자 API)', 'cdp.ts POST /member-token': 'SDK 회원 토큰(개발자 API)',
  'cdp.ts GET /push/vapid-public-key': 'SDK 웹 푸시(개발자 API)',
};
describe('R11 넓힘(1025) — 고객 문장에 칸 이름 · 개발 용어 0 · 업로드 원문 0 · 남의 오류 원문 붙이기 0 · 화면 요약 내부 키 0', () => {
  it('12기능 라우터가 돌려주는 고객 문장(error · message)에 칸 이름 · 영어 0(개발자 API 주소는 이유)', () => {
    const bad: string[] = [];
    const used = new Set<string>();
    for (const file of ALL_ROUTERS.filter((f) => ONE_LINE_ROUTERS.has(f))) {
      for (const b of routeBlocks(stripComments(be(`routes/${file}`)))) {
        const id = `${file} ${key(b)}`;
        for (const m of b.body.matchAll(/\b(?:error|message)\s*:\s*(['`"])((?:(?!\1).)*?)\1/g)) {
          const s = m[2];
          if (!/[가-힣]/.test(s) || /DB 마이그레이션/.test(s)) continue;
          const t = s.replace(/\$\{[^}]*\}/g, '').replace(/https?:\/\/\S+/g, '').replace(/\b[a-z]+(?:\.[a-z]+){1,}\b/g, '').replace(R11_ALLOWED_WORDS, '');
          if (!/[A-Za-z]{2,}/.test(t) && !/컬럼|admin|의무\b/.test(t)) continue;
          if (R11_DEV_API_ROUTES[id]) { used.add(id); continue; }
          bad.push(`${id} · ${s.slice(0, 50)}`);
        }
      }
    }
    expect(bad).toEqual([]);
    expect(unusedKeys(R11_DEV_API_ROUTES, used)).toEqual([]);
  });
  it('업로드 오류 = uploadErrorText(전 라우터 · multer 원문 0)', () => {
    const bad: string[] = [];
    for (const file of ALL_ROUTERS) {
      const src = stripComments(be(`routes/${file}`));
      for (const m of src.matchAll(/\.(?:single|array|fields|any)\([^)]*\)\(\s*req[^,]*,\s*res[^,]*,\s*(?:async\s*)?\(\s*(\w+)/g)) {
        const tail = src.slice(m.index ?? 0, (m.index ?? 0) + 600);
        if (new RegExp(`\\b${m[1]}\\??\\.message\\s*\\|\\|`).test(tail)) bad.push(`${file}:${src.slice(0, m.index).split('\n').length}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('다른 모듈 오류 원문을 고객 문장에 붙이지 않는다(errors.map(e => e.message).join 꼴을 reason · error 에 0)', () => {
    const bad: string[] = [];
    for (const f of SERVER_SRC) {
      stripComments(be(f)).split('\n').forEach((l, i) => {
        if (/\.map\(\s*\(?\w+\)?\s*=>\s*\w+\.message\s*\)\.join\(/.test(l) && /reason|error\s*:|throw new/.test(l) && !/console\./.test(l)) bad.push(`${f}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
  it('화면 요약 · 목록 글에 내부 키(template · card_style · section_type · layout_mode) 원값 0', () => {
    const bad: string[] = [];
    for (const rel of sourceFiles(FE, /\.tsx$/)) {
      stripComments(read(join(FE, rel))).split('\n').forEach((l, i) => {
        if (/\bconst \w*[Kk]ey\s*=/.test(l)) return;   // 비교용 키 글자(화면에 안 나간다)
        if (/\$\{[\w.?]+\.(?:template|card_style|section_type)\s*(?:\|\|[^}]*)?\}/.test(l) || />\s*\{[\w.?]+\.(?:section_type|card_style)\}\s*</.test(l)) bad.push(`${rel}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});

// ── R11 짝(1025) — 문장 = 표시 · 판정 = 키 ──
//   경위 = 검수 문장을 사람 말로 다듬자 화면(make-flow)이 옛 문장 글자 정규식으로 알아보던 「버튼 주소 없음 → [넣기]」 ·
//   「꼬리 블록 없음 → 그대로 보낼 수 있어요」가 조용히 꺼졌다 · 예측 근거 주소는 '회사 격리' 글자로 403 을 고르다 500 이 됐다.
//   대상 = 화면 전부 + 12기능 라우터 + utils · services(축 밖 라우터 = 다음 구조체크 · 원장 추가 과제).
const TEXT_JUDGE_OK: Record<string, string> = {
  "components/admin/tabs/PlanRequestsTab.tsx|message.startsWith('[무료체험]')": '요금제 요청 글의 머리표(서버가 붙이는 표식 · 오류 문장 아님)',
  "routes/dm.ts|msg.includes('%DM링크%')": '문안 안의 변수 자리(오류 문장 아님)',
};
describe('R11 짝(1025) — 화면 · 서버가 오류 · 검수 문장을 글자로 판정하지 않는다(판정 = 고정 키 · 오류 종류)', () => {
  const PATS = [
    /\b(?:message|error|reason|msg)\??\.(?:includes|startsWith|endsWith)\(\s*(['"`])[^'"`]*[가-힣][^'"`]*\1\)/,
    /\b(?:message|error|reason|msg)\s*\|\|\s*(['"`])\1\s*\)\.(?:includes|startsWith|endsWith)\(\s*(['"`])[^'"`]*[가-힣]/,   // (err?.message || '').includes('…')
    /\/[^/\n]*[가-힣][^/\n]*\/[gimsuy]*\.test\(\s*[\w.?]+\.(?:message|error|reason)\b/,
    /\b[A-Z][A-Z0-9_]*_RE\.test\(\s*[\w.?]+\.(?:message|error|reason)\s*\)/,
    /\b(?:message|error|msg|reason)\s*===\s*(['"`])[^'"`]*[가-힣]/,
  ];
  const files: Array<[string, string]> = [
    ...sourceFiles(FE, /\.(ts|tsx)$/).filter((f) => !/\.test\./.test(f)).map((f) => [f, read(join(FE, f))] as [string, string]),
    ...SERVER_SRC.filter((f) => !f.startsWith('routes/') || ONE_LINE_ROUTERS.has(f.slice('routes/'.length))).map((f) => [f, be(f)] as [string, string]),
  ];
  it('글자 판정 = 면제(이유)뿐 · 낡은 면제 0', () => {
    const found: string[] = [];
    for (const [rel, src] of files) {
      for (const l of stripComments(src).split('\n')) {
        for (const p of PATS) {
          const m = l.match(p);
          if (m) { found.push(`${rel}|${m[0].slice(0, 60)}`); break; }
        }
      }
    }
    expect(found.filter((x) => !TEXT_JUDGE_OK[x])).toEqual([]);
    expect(Object.keys(TEXT_JUDGE_OK).filter((k) => !found.includes(k))).toEqual([]);
  });
});

// ── R12 넓힘 ──
/** 묶음 SELECT LIMIT(1 아님)에 순서가 없어도 되는 자리 — 키 = 파일|LIMIT 값|FROM 표 */
const LIMIT_NO_ORDER_OK: Record<string, string> = {
  'routes/admin-sync.ts|LIMIT 5|jsonb_array_elements': '실패 행 상세 앞 5건(배열 순서 · 화면이 앞 5건 + 총수를 보인다)',
  'routes/campaigns.ts|LIMIT 0|?': '칸 확인(행 0 · 컬럼 존재 확인)',
  'routes/companies.ts|LIMIT 0|callback_numbers': '칸 확인(행 0)',
  'routes/gateway-templates.ts|LIMIT 3|companies': '같은 이름 회사 몇 곳 경고(존재 확인 · 슈퍼관리자)',
  'routes/manage-callbacks.ts|LIMIT 0|callback_numbers': '칸 확인(행 0)',
  'utils/callback-filter.ts|LIMIT 0|callback_numbers': '칸 확인(행 0)',
  'utils/cdp-webhook-retry-worker.ts|LIMIT 1000|cdp_webhook_deliveries': '지우는 묶음(처리한 행은 조건에서 빠진다 · 순서 무관)',
  'utils/cdp-webhook-retry-worker.ts|LIMIT 500|cdp_webhook_deliveries': '비우는 묶음(처리한 행은 조건에서 빠진다 · 순서 무관)',
  'utils/enabled-fields.ts|LIMIT 200|customers': '표본(값 꼴 판정 · 어느 행이든 같다)',
  'utils/enabled-fields.ts|LIMIT 20|customers': '표본(값 꼴 판정 · 어느 행이든 같다)',
  'utils/enabled-fields.ts|LIMIT 10|customers': '표본(전화 꼴 칸 찾기 · 어느 행이든 같다)',
  'utils/geo-access.ts|LIMIT 2|users': '같은 이름 두 개 확인(1개 · 2개 이상만 가른다)',
  'utils/geo-access.ts|LIMIT 2|companies': '같은 이름 두 개 확인(1개 · 2개 이상만 가른다)',
  'utils/operator-recipients.ts|LIMIT ${SENDABLE_RECIPIENTS_LIMIT}|customers': '발송 대상 목록 상한(실제 대상 수 total 을 함께 내고 초과면 화면이 보내지 않는다 · C-07)',
  'utils/retention-sweeper.ts|LIMIT ${RETENTION_BATCH}|?': '보관 기간 지난 행 지우기 묶음(지운 행은 빠진다 · 순서 무관)',
};
describe('R12 넓힘(1025) — 전 파일 묶음 SELECT 의 LIMIT 에 순서 · 목록 상한 = 잘림 칸', () => {
  it('순서 없는 LIMIT = 면제(이유)뿐 · 낡은 면제 0', () => {
    const found: string[] = [];
    for (const f of SERVER_SRC) {
      for (const { sql } of sqlTemplates(stripComments(be(f)))) {
        const s = sql.replace(/--[^\n]*/g, '');
        if (!/\bSELECT\b/i.test(s)) continue;
        for (const lm of s.matchAll(/\bLIMIT\s+(\$\{[^}]+\}|\$\d+|\d+)/gi)) {
          if (lm[1] === '1') continue;
          const before = s.slice(Math.max(0, (lm.index ?? 0) - 600), lm.index);
          const sel = before.toUpperCase().lastIndexOf('SELECT');
          if (/\bORDER\s+BY\b/i.test(sel >= 0 ? before.slice(sel) : before)) continue;
          const table = ((sel >= 0 ? before.slice(sel) : before).match(/\bFROM\s+([\w.]+)/i) || [])[1] || '?';
          found.push(`${f}|LIMIT ${lm[1]}|${table}`);
        }
      }
    }
    expect(found.filter((x) => !LIMIT_NO_ORDER_OK[x])).toEqual([]);
    expect(Object.keys(LIMIT_NO_ORDER_OK).filter((k) => !found.includes(k))).toEqual([]);
  });
  it('#80 · #86 · #100 목록 상한 = 잘림 칸(truncated · hasMore)을 응답에 싣는다', () => {
    const ab = stripComments(be('utils/dm/dm-ab-test.ts'));
    expect(ab).toMatch(/export async function listAbTests\([^)]*\)[^{]*\{[\s\S]*?truncated/);
    const dm = stripComments(be('routes/dm.ts'));
    expect(dm).toContain('batchesTruncated');
    const em = stripComments(be('utils/email-channel.ts'));
    expect(em).toMatch(/export async function listEmailCampaigns\([\s\S]*?hasMore/);
    const ev = stripComments(be('routes/event-campaigns.ts'));
    const d = ev.indexOf("get('/drafts'");
    expect(d).toBeGreaterThan(-1);
    expect(ev.slice(d, d + 2500)).toContain('truncated');
  });
});

// ── R14 넓힘 ──
describe('R14 넓힘(1025) — 미정산 알림 = 공용 함수(reportCreditMiss) · 직접 로그 0', () => {
  it('[CREDIT][MISS] 글자는 원장 CT 한 곳', () => {
    expect(SERVER_SRC.filter((f) => f !== 'utils/ai-credit.ts' && /\[CREDIT\]\[MISS\]/.test(stripComments(be(f))))).toEqual([]);
    expect(stripComments(be('utils/ai-credit.ts'))).toMatch(/export (?:async )?function reportCreditMiss\(/);
  });
});

// ── R15 넓힘 ──
/** 12기능 라우터의 외부 호출 주소(화면 · SDK 원본이 아니라 밖에서 부른다) */
const R15_EXTERNAL: Record<string, string> = {
  'email.ts POST /webhook': '메일 발송사 웹훅', 'email.ts GET /t/o/:token': '받은 메일 열람 픽셀', 'email.ts GET /t/c/:token': '받은 메일 클릭 추적',
  'email.ts GET /u/:token': '받은 메일 수신거부 링크', 'email.ts POST /u/:token': '받은 메일 수신거부 한 번 누르기(RFC 8058)',
  'cdp.ts POST /ingest': 'SDK 수집(고객사 사이트)', 'cdp.ts POST /member-token': 'SDK 회원 토큰(고객사 서버)', 'cdp.ts POST /identify': 'SDK(고객사 사이트)',
  'cdp.ts POST /plugin/member-token': '워드프레스 플러그인 회원 토큰(몰 서버 · 플러그인 키 · ★1028 K8)',
  'cdp.ts POST /event': 'SDK(고객사 사이트)', 'cdp.ts POST /order': 'SDK(고객사 서버)', 'cdp.ts POST /journey-variants/:variantId/track': 'SDK(고객사 사이트)',
  'cdp.ts POST /webhook/custom': '자사몰 웹훅', 'cdp.ts GET /push/vapid-public-key': 'SDK 웹 푸시', 'cdp.ts POST /push/subscribe': 'SDK 웹 푸시',
  'cdp.ts POST /push/unsubscribe': 'SDK 웹 푸시', 'cdp.ts POST /bulk-import': '대량 가져오기(고객사 서버)',
  'sns.ts GET /m/:token': 'SNS 플랫폼이 게시 사진 · 영상을 가져가는 주소', 'sns.ts GET /auth/callback/:platform': 'SNS 로그인 콜백(OAuth)',
  'sns.ts POST /deauthorize/:platform': 'SNS 플랫폼 연결 해제 웹훅',
  'inbound-sms.ts POST /receive': '문자 수신 배선이 들어온 문자 한 건을 넘기는 주소(★1114 C133 F5 · 머리 열쇠 · 화면이 부르지 않는다)',
  'marketing-planner.ts GET /participate/:token': '고객이 받은 문자의 참여 링크', 'marketing-planner.ts GET /approval/:token': '옛 결재 문자 링크 착지(달만 정한다)',
  // ★ 1025 앞부분 규칙을 좁히자 드러난 공개 DM 주소(받은 사람 · 서버가 그린 뷰어 HTML 이 부른다 · 화면 소스에 글자가 없다)
  'dm.ts GET /fonts/:file': 'DM 뷰어 · 메일 글꼴(fonts.css 의 @font-face 가 부른다)', 'dm.ts GET /s/:code': '받은 사람이 여는 DM 단축 주소',
  'dm.ts POST /:code/track': 'DM 뷰어 열람 기록(뷰어 HTML 스크립트 TRACK_URL)', 'dm.ts GET /ab/:code': '받은 사람이 여는 A/B DM 주소(화면은 주소를 보여 줄 뿐)',
  'dm.ts POST /ab/:code/track': 'A/B DM 뷰어 열람 기록(뷰어 HTML 스크립트)', 'dm.ts POST /:code/event-response': 'DM 뷰어 참여 응답(뷰어 HTML 스크립트)',
  // ★ 1222 C199 — 서버가 그린 행사 페이지 미리보기 · 템플릿 그림 HTML 이 부른다(ep-render.ts · 화면 소스에 글자가 없다)
  'event-pages.ts GET /assets/:name': '미리보기 HTML 의 예시 그림 · 영상', 'event-pages.ts GET /media/:token': '미리보기 HTML 의 고객 영상(서명 주소)',
  // ★ 1216 C190 — 지금 화면은 /v2 를 부른다 · 옛 주소 = 배포 전에 열어 둔 옛 화면(옛 번들)이 부른다(읽기 = 회사 값 · 저장 = 409 다시 불러오기 · 설계서 §5-4)
  'email.ts GET /brand-frame': '옛 화면(배포 전에 열어 둔 메일 편집기) 읽기 · 회사 값', 'email.ts PUT /brand-frame': '옛 화면 저장 = 409 다시 불러오기(쓰기 0)',
};
describe('R15 넓힘(1025) — 12기능 라우터 주소마다 화면 · SDK 원본 호출(정확 대조 · 기준 주소 함수 · ${} 조각 · 자리 표)', () => {
  // app.ts 는 줄 주석만 걷는다(stripComments 는 '/*' 꼴 문자열을 블록 주석 시작으로 읽어 import 를 지운다)
  const APP = be('app.ts').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const ident2file = new Map<string, string>();
  for (const m of APP.matchAll(/import\s+(\w+)?\s*,?\s*(\{[^}]*\})?\s*from\s+'\.\/routes\/([\w/-]+)'/g)) {
    if (m[1]) ident2file.set(m[1], `${m[3]}.ts`);
    for (const part of (m[2] || '').replace(/[{}]/g, '').split(',')) { const local = part.split(' as ').pop()!.trim(); if (local) ident2file.set(local, `${m[3]}.ts`); }
  }
  const mounts = new Map<string, Set<string>>();
  for (const m of APP.matchAll(/app\.use\(\s*'([^']+)'\s*,([^;]*?)\)\s*;/g)) {
    for (const id of m[2].match(/\b\w+\b/g) || []) { const f = ident2file.get(id); if (f) { if (!mounts.has(f)) mounts.set(f, new Set()); mounts.get(f)!.add(m[1]); } }
  }
  const SRC_ROOTS = [FE, join(BE, '..', '..', 'company-frontend', 'src'), join(BE, '..', '..', 'flyer-frontend', 'src'), join(BE, '..', '..', 'sdk-js', 'src')];
  const cands = new Set<string>();
  const norm = (u: string) => u.replace(/\?.*$/, '').replace(/\$\{[^}]*\}/g, '\u0001');
  for (const root of SRC_ROOTS) {
    let files: string[] = [];
    try { files = sourceFiles(root, /\.(ts|tsx|js|jsx)$/); } catch { continue; }
    for (const rel of files) {
      const t = stripComments(read(join(root, rel)));
      for (const m of t.matchAll(/[`'"](\/api\/[^`'"\s]*)[`'"]/g)) cands.add(norm(m[1]));
      // 앞부분 후보 = 꼬리 전체가 `${}` 하나일 때만(글 끝 · 질의 앞). ★1025 빈틈: 옛 규칙은 `/api/dm/${id}/무엇` 의 앞부분을 받아
      //   DM `/:id/…` 주소 전부를 「부르는 곳 있음」으로 셌다(화면을 지운 /:id/render-sample 이 통과).
      for (const m of t.matchAll(/`(\/api\/[^`$]*)\$\{[^}`]*\}(?=`|\?)/g)) cands.add(norm(m[1]) + '\u0002');
      // 질의만 동적인 글(`/api/x?name=${…}`) = 「?」 앞 경로 그대로
      for (const m of t.matchAll(/`(\/api\/[^`$?\s]*)\?/g)) cands.add(norm(m[1]));
      // 앞부분을 이름에 담아 잇는 글(const base = `/api/…`; `${base}/${kind}`) = 이어 붙인 경로
      const baseVars = new Map(Array.from(t.matchAll(/\bconst (\w+) = [`'"](\/api\/[^`'"\s]*)[`'"]/g), (m) => [m[1], m[2]] as [string, string]));
      for (const m of t.matchAll(/`\$\{(\w+)\}(\/[^`\s]*)`/g)) { const b = baseVars.get(m[1]); if (b) cands.add(norm(b + m[2])); }
      const bases = Array.from(t.matchAll(/`(\/api\/[\w\-/]*?)\$\{\s*\w+\s*\}`/g), (m) => m[1]);
      const rels = Array.from(t.matchAll(/\b\w+\(\s*[`'"](\/[^`'"\s]*)[`'"]/g), (m) => m[1]);
      for (const b of bases) for (const r of rels) cands.add(norm(b + r));
      if (/axios\.create\(\{\s*baseURL:\s*'\/api'/.test(t) || /from\s+'[./]*api\/client'/.test(t)) {
        for (const m of t.matchAll(/\bapi\.(?:get|post|put|patch|delete)\(\s*[`'"](\/[^`'"\s]*)[`'"]/g)) cands.add(norm('/api' + m[1]));
      }
      // 자리 표 — 편집기 사진 올리기 주소(ImageUploadEndpointContext · axios baseURL '/api')
      for (const m of t.matchAll(/ImageUploadEndpointContext\.Provider value="(\/[^"]+)"/g)) cands.add(norm('/api' + m[1]));
    }
  }
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const called = (full: string) => {
    const x = full.replace(/:\w+/g, 'X');
    for (const c of cands) {
      if (c.endsWith('\u0002')) { if (new RegExp('^' + esc(c.slice(0, -1)).replace(/\u0001/g, '[^/]*')).test(x)) return true; continue; }
      if (new RegExp('^' + esc(full).replace(/:\w+/g, '[^/]+') + '/?$').test(c.replace(/\u0001/g, 'X'))) return true;
      if (new RegExp('^' + esc(c).replace(/\u0001/g, '[^/]+') + '/?$').test(x)) return true;
    }
    return false;
  };
  it('화면 · SDK 주소 글자를 뽑았다 · 마운트를 읽었다(뽑기가 죽지 않았다)', () => {
    expect(cands.size).toBeGreaterThan(300);
    expect(mounts.get('dm.ts')?.has('/api/dm')).toBe(true);
    expect(mounts.get('sns.ts')?.has('/api/sns')).toBe(true);
  });
  it('주소마다 부르는 곳이 있다(외부 호출 주소 = 이유) · 낡은 면제 0', () => {
    const dead: string[] = [];
    const used = new Set<string>();
    for (const file of ALL_ROUTERS.filter((f) => ONE_LINE_ROUTERS.has(f))) {
      for (const b of routeBlocks(stripComments(be(`routes/${file}`)))) {
        const id = `${file} ${key(b)}`;
        const ok = [...(mounts.get(file) || [])].some((base) => called(base.replace(/\/$/, '') + (b.path === '/' ? '' : b.path)));
        if (ok) continue;
        if (R15_EXTERNAL[id]) { used.add(id); continue; }
        dead.push(id);
      }
    }
    expect(dead).toEqual([]);
    expect(unusedKeys(R15_EXTERNAL, used)).toEqual([]);
  });
});

// ── R16 넓힘 ──
describe('R16 넓힘(1025) — 날짜 칸 = 글자로 읽는다 · DM 렌더러 날짜 = 한국 시각', () => {
  it('자동마케팅 사전 안내 날짜 칸(prep_reminder_sent_for)은 ::text 로 읽는다', () => {
    const src = stripComments(be('utils/operator-prep-reminder.ts'));
    expect(src).toContain('prep_reminder_sent_for::text AS prep_reminder_sent_for');
    expect(src).not.toMatch(/new Date\(row\.prep_reminder_sent_for\)/);
  });
  it('DM 렌더러 · 뷰어의 날짜 표시는 시간대를 정한다(서버 로컬 0) · D-day = 한국 날짜 셈 한 곳', () => {
    const bad: string[] = [];
    for (const f of SERVER_SRC.filter((x) => /^utils\/dm\/dm-(section-renderer|viewer|render-primitives)\.ts$/.test(x))) {
      stripComments(be(f)).split('\n').forEach((l, i) => {
        if (/new Date\([^)]*\)\.(?:toLocaleString|toLocaleDateString|toLocaleTimeString)\((?![^)]*timeZone)/.test(l)) bad.push(`${f}:${i + 1} 시간대 없는 표시`);
        if (/\.get(?:FullYear|Month|Date|Hours|Day)\(\)/.test(l)) bad.push(`${f}:${i + 1} 서버 로컬 날짜 칸`);
        if (/Math\.ceil\(\(\w+\.getTime\(\) - Date\.now\(\)\) \/ 86400000\)/.test(l)) bad.push(`${f}:${i + 1} UTC 자정 D-day`);
      });
    }
    expect(bad).toEqual([]);
  });
});

// ── R1 넓힘 ② 화면 발송 정책 시각 ──
describe('R1 넓힘(1025) ② — 화면 문장의 발송 정책 시각 · 기본 추천 시각 = 설정 응답 · 추천 함수 한 곳', () => {
  it('화면 문장에 발송 정책 시각(8 · 20 · 21시) 숫자 0(send-policy 설정 응답 값만)', () => {
    const hits: string[] = [];
    for (const rel of sourceFiles(FE, /\.tsx?$/)) {
      if (rel === 'utils/send-policy.ts') continue;
      stripComments(read(join(FE, rel))).split('\n').forEach((l, i) => {
        for (const m of l.matchAll(/'[^'\n]*'|"[^"\n]*"|`[^`]*`|>[^<>{}]+</g)) {
          const s = m[0].replace(/\$\{[^}]*\}/g, '');
          if (/[가-힣]/.test(s) && /(?<![\d:])(?:0?8|2[01])\s?시(?!간)/.test(s)) hits.push(`${rel}:${i + 1} ${s.slice(0, 40)}`);
        }
      });
    }
    expect(hits).toEqual([]);
  });
  it('기본 추천 시각 글자(「내일 오전 10시」) = send-time-recommend 한 곳', () => {
    const hits = sourceFiles(FE, /\.tsx?$/).filter((rel) => rel !== 'utils/send-time-recommend.ts' && /내일 오전 10시/.test(stripComments(read(join(FE, rel)))));
    expect(hits).toEqual([]);
  });
});

// ── R4 넓힘 ② 회사 AI 호출 = 묶음 안 ──
describe('R4 넓힘(1025) ② — 회사 크레딧 AI 호출 = 묶음 안이거나 · 묶음 밖이면 AI 호출 함수가 성공 뒤 차감 한 규칙(D1 = A)', () => {
  it('AI 호출 함수의 묶음 밖 차감 = settleCreditAfterSuccess(원장 실패 = 결과 안 줌 · 너그러운 차감 0)', () => {
    const src = stripComments(be('services/ai.ts'));
    const at = src.indexOf('export async function callAIWithFallback(');
    const body = src.slice(at, src.indexOf('\n}\n', at));
    // ★ 1026 Codex 1R — 정산 = 응답을 받은 뒤 한 곳(finishPaidCall · 공급자 try 밖 · 두 갈래가 같은 함수)
    expect((body.match(/settleCreditAfterSuccess\(/g) || []).length).toBe(1);
    // 별칭으로 다른 함수를 들여 이름만 같게 하는 꼴 0(가져오기 = 그 이름 그대로)
    expect((body.match(/const \{ settleCreditAfterSuccess \} = await import\('\.\.\/utils\/ai-credit'\);/g) || []).length).toBe(1);
    expect(body).toContain('if (claudeOut) return finishPaidCall(claudeOut);');
    expect(body).toContain('return finishPaidCall(gptOut);');
    expect(body).not.toMatch(/deductCredit(?:Safe|Outcome)\(/);
    expect(body).toMatch(/entryCreditCost\(params\.source/);   // 묶음 안 = 단가 0(묶음 주인이 한 번 걷는다 · ★ 1101 §16-3 판정 = 크레딧 CT entryCreditCost)
  });
});

// ── R6 넓힘 닫는 자리 표 ──
const R6_SCOPE_FILE = /^(?:utils\/(?:continuous-operator|operator-|planner-|dm\/|email-|inapp-|sns|journey-|campaign-quick|event-|image-studio|line-|one-line|ai-line|autosend|automarketing)|services\/ai-line)/;
const R6_TERMINAL = /^(?:sent|completed?|done|cancell?ed|failed|expired|rejected|skipped|archived|closed|stopped|admin_stopped|deleted|ended|finished|succeeded|success|refunded|voided?|inactive|error|blocked|purged|dismissed|revoked|disabled|superseded|merged|aborted|fulfilled|registered|approved|confirmed|verified|published|terminated|dormant|accepted|missed|goal_met|exited|APPROVED|REJECTED|DELETED|NORMAL)$/;
/** 비종결 상태 → 닫는 자리(파일 · 그 파일 SQL 에 그 상태가 있다) 또는 「사람이 바꾸는 살아 있는 상태」(이유) */
const R6_CLOSERS: Record<string, { file?: string; has?: RegExp; why: string }> = {
  'cdp_inapp_messages|active': { why: '사람이 켜고 끄는 노출 상태(끝 = 보관)' },
  'cdp_inapp_messages|paused': { why: '사람이 멈춘 노출(다시 켜거나 보관)' },
  'continuous_operators|active': { why: '사람이 켠 자동 마케팅(끄기 · 보관 = 사람)' },
  'continuous_operators|paused_no_credit': { why: '잔액 멈춤(충전 뒤 사람이 다시 켠다)' },
  'dm_ab_tests|running': { why: '사람이 시작하고 끝낸다(complete)' },
  'dm_ab_tests|paused': { why: '사람이 멈춘 비교' },
  'email_campaigns|scheduled': { file: 'utils/email-send-sweeper.ts', has: /WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= NOW\(\)/, why: '예약 시각이 되면 집어 보낸다(집은 뒤 sending)' },
  'email_campaigns|sending': { file: 'utils/email-send-sweeper.ts', why: '30분 정체 = 실패 종결' },
  'journey_executions|active': { why: '여정 실행 상태 = R6 여정 시험이 값 · 멈춤 사유를 덮는다' },
  'journey_pretest_schedules|notified': { why: '★1031 그날 그 칸 검사 · 담당자 안내를 마친 기록(그 날 관문 판정에만 쓰인다 · 날이 지나면 읽히지 않는 종결 기록 · 설계서 2026-10-31 §2-1)' },
  'journey_executions|paused': { why: '여정 실행 상태 = R6 여정 시험이 덮는다' },
  'journeys|active': { why: '사람이 켜고 끄는 여정' },
  'journeys|draft': { why: '사람이 만드는 중인 여정(켜기 전)' },
  'journeys|paused': { why: '사람이 멈춘 여정' },
  'kakao_templates|REG': { file: 'utils/alimtalk-jobs.ts', has: /status IN \('REQUESTED','REVIEWING','REG'/, why: '검수 동기화 워커가 카카오 응답 값으로 바꾼다' },
  'kakao_templates|REQUESTED': { file: 'utils/alimtalk-jobs.ts', has: /status IN \('REQUESTED'/, why: '검수 동기화 워커가 카카오 응답 값으로 바꾼다' },
  'operator_proposals|admin_review': { file: 'utils/continuous-operator.ts', why: '검토 제안도 7일 만료(#20 · 승인 대기와 같은 판정)' },
  'operator_proposals|scheduled': { file: 'utils/continuous-operator.ts', has: /WHERE status = 'scheduled' AND scheduled_send_at IS NOT NULL AND scheduled_send_at <= NOW\(\)/, why: '예약 시각에 발송 패스가 집는다' },
  'operator_proposals|sending': { file: 'utils/continuous-operator.ts', has: /WHERE status = 'sending'[\s\S]{0,400}reviewed_at < NOW\(\) - \(\$1 \|\| ' minutes'\)::interval/, why: '멈춘 발송 = reconcileStuckSending 마감' },
  'planner_events|briefed': { file: 'utils/planner-reconcile.ts', has: /MISSED_EVENT_STATUS = \[[^\]]*'briefed'/, why: '지난 행사 = 놓친 실행 정리가 닫는다' },
  'planner_events|draft': { file: 'utils/planner-reconcile.ts', has: /MISSED_EVENT_STATUS = \[[^\]]*'draft'/, why: '지난 행사 = 놓친 실행 정리가 닫는다' },
  'planner_touchpoints|planned': { file: 'utils/planner-reconcile.ts', has: /fromStatuses: \['planned', 'ready'/, why: '지난 날 놓친 실행 = 정리가 닫는다' },
  'planner_touchpoints|ready': { file: 'utils/planner-reconcile.ts', has: /fromStatuses: \['planned', 'ready'/, why: '지난 날 놓친 실행 = 정리가 닫는다' },
  'planner_touchpoints|producing': { file: 'utils/planner-reconcile.ts', has: /statuses: \['producing'\]/, why: '멈춘 제작 = 회수(recoverStale)' },
  'sns_post_targets|claimed': { file: 'utils/sns-reconcile-worker.ts', why: '선점 뒤 정체 = 대조 워커 확인 · 포기 시계' },
  'sns_post_targets|scheduled': { file: 'utils/sns-publish-worker.ts', why: '예약 시각에 올린다 · 지난 예약 = 실패 종결 + 통지' },
  'sns_post_targets|submitted': { file: 'utils/sns-reconcile-worker.ts', has: /SET verify_gave_up_at = NOW\(\)[\s\S]{0,300}WHERE status = 'submitted'[\s\S]{0,200}COALESCE\(claimed_at, updated_at\) < NOW\(\)/, why: '대조 워커 게시 확인 · 포기 시계 종결 표식(#97)' },
  'sns_accounts|pending': { file: 'utils/sns-accounts.ts', has: /SNS_PENDING_STUCK_MINUTES/, why: '계정 고르기 대기 · 오래된 대기 = 연결 화면이 「멈춤」으로 보이고 다시 연결' },
  // ★ 2026-11-01 B1-4 — 재작성 후보 검사 중 = 다음 회차가 이어 봐 닫고 · 7일 넘으면 failed(버려진 옛 판 · 쓰지 못한 재작성 환불)
  'journey_pretest_candidates|testing': { file: 'utils/journey-pretest-candidate.ts', why: '보내기 전 재작성 후보 검사 중 = 다음 회차 이어 보기 · 7일 넘음 = failed' },
  // ★ 2026-11-14 C134(R96) — 여정 단계 캠페인: 확정 앞 다시 열기가 sending 을 쓴다 → 닫는 자리 = 같은 파일 closeFinishedStepCampaigns(날이 지나고 미확정 표식 0)
  'campaigns|sending': { file: 'utils/journey-step-campaign.ts', why: '여정 단계 캠페인 = 날이 지나면 여정이 닫는다(유예 10분 · 미확정 표식 0 · 단위 기록 없음)' },
};
describe('R6 넓힘(1025) — 12기능 모듈이 쓰는 비종결 상태마다 닫는 자리(파일) 또는 살아 있는 상태 이유', () => {
  const writes = new Set<string>();
  for (const f of SERVER_SRC.filter((x) => R6_SCOPE_FILE.test(x))) {
    for (const { sql } of sqlTemplates(stripComments(be(f)))) {
      const s = sql.replace(/--[^\n]*/g, '');
      const ins = s.match(/\bINSERT\s+INTO\s+([\w.]+)[\s\S]*?\bDO\s+UPDATE\b/i);
      const um = ins ? [ins[0], ins[1]] as unknown as RegExpMatchArray : s.match(/\bUPDATE\s+([\w.]+)/i);
      if (!um) continue;
      const head = (ins ? s.slice(s.search(/\bDO\s+UPDATE\b/i)) : s).split(/\bWHERE\b/i)[0];
      const vals = new Set<string>();
      for (const m of head.matchAll(/\bstatus\s*=\s*'(\w+)'/g)) vals.add(m[1]);
      for (const m of head.matchAll(/\b(?:THEN|ELSE)\s+'(\w+)'/g)) vals.add(m[1]);
      // ★ 2026-11-02 여정 멈춤 쓰기 = CT-J2 조각(journey-pause-reason pausedSetSql · pausedCaseSetSql)이 'paused' 를 쓴다
      if (/\$\{paused(?:Case)?SetSql\(/.test(head)) vals.add('paused');
      // ★1203 메일 발송 시도 시작 = CT 조각(email-channel emailSendingSet)이 'sending' 을 쓴다
      if (/\$\{(?:await\s+)?emailSendingSet\(/.test(head)) vals.add('sending');
      for (const v of vals) if (!R6_TERMINAL.test(v)) writes.add(`${um[1]}|${v}`);
    }
  }
  it('쓰는 비종결 상태를 뽑았다', () => { expect(writes.size).toBeGreaterThan(5); });
  it('상태마다 닫는 자리 · 이유가 있고 · 닫는 파일 SQL 에 그 상태가 있다 · 낡은 줄 0', () => {
    expect([...writes].filter((k) => !R6_CLOSERS[k]).sort()).toEqual([]);
    expect(Object.keys(R6_CLOSERS).filter((k) => !writes.has(k))).toEqual([]);
    // 자동 닫기 = 그 파일 SQL 중 WHERE 에 그 상태 + 시간 조건이 있는 것(사람 손 닫기는 세지 않는다 · #20 만료를 빼면 빨개진다) · 배열 상수로 닫는 곳 = has
    const bad: string[] = [];
    for (const [k, c] of Object.entries(R6_CLOSERS)) {
      if (!c.file) continue;
      const v = k.split('|')[1];
      const src = stripComments(be(c.file));
      if (c.has) { if (!c.has.test(src)) bad.push(`${k} → ${c.file}`); continue; }
      // 닫는 SQL = 상태를 다른 값으로 바꾸고(SET status = 'y' · y ≠ v) · WHERE 에 그 상태 · 시각이 지났는가(< NOW · < 바인드) — 「아직 안 지났나(> NOW)」인 승인 SQL 은 세지 않는다
      const ok = sqlTemplates(src).some(({ sql }) => {
        const q = sql.replace(/--[^\n]*/g, '');
        const parts = q.split(/\bWHERE\b/i);
        if (parts.length < 2 || !/\bUPDATE\b/i.test(parts[0])) return false;
        const sets = Array.from(parts[0].matchAll(/\bstatus\s*=\s*'(\w+)'/g), (m) => m[1]);
        const w = parts.slice(1).join(' ');
        return sets.some((y) => y !== v) && new RegExp(`'${v}'`).test(w) && /<=?\s*(?:NOW\(\)|\$\d+|\(NOW\(\))/i.test(w);
      });
      if (!ok) bad.push(`${k} → ${c.file}`);
    }
    expect(bad).toEqual([]);
  });
});

// ── R8 넓힘 주기 작업 실패 갈래 ──
/** 주기 작업 파일의 「행마다 도는 반복 안 catch」에서 횟수 · 다음 시각을 안 올려도 되는 자리(이유) — 키 = 파일:catch 앞 30자 */
const R8_CATCH_OK: Record<string, string> = {
  "utils/continuous-operator.ts:uuid`, [row.id], ); }": "회차 정산 표식 = try 앞 stampMetaAttempt(10분 뒤 · 미시도 우선 · #2)",
  "utils/continuous-operator.ts:패스 재시도([CREDIT] 로그 확인)`); } }": "발송 크레딧 표식 = try 앞 stampMetaAttempt(chargeAttemptAt · #2)",
  "utils/continuous-operator.ts:id, row.company_id], ); }": "멈춘 발송 판정 조회 실패 = 다음 패스(읽기만 · 상태 안 바꿈)",
  "utils/continuous-operator.ts:indowSummary(op.id, since)); }": "승인 기간 요약 집계 실패 = 0 으로 이어 간다(재시도 아님)",
  "utils/email-send-sweeper.ts:get_spec) : row.target_spec; }": "예약 조건 값 해석 실패 = 빈 조건(아래가 실패 종결 + 통지)",
  "utils/email-send-sweeper.ts:[campaignId], ); }": "실패 종결 기록 실패 = 30분 정체 정리가 다시 닫는다",
  "utils/journey-anchor-scheduler.ts:mary.enqueued += r.enqueued; }": "여정 하나 실패 = 다음 주기 다시(실행 넣기만 · 실행마다 상한 = 실행기 error_count)",
  "utils/journey-executor.ts:CH_MAX) doneGroups.add(key); }": "묶음 처리 예외 = recordExecutionErrors(그 칸 실행 error_count +1 · 상한 EXECUTION_ERROR_MAX = failed · R8 여정 시험) · 그 묶음 이번 회차 다시 안 집음(★1102 묶음 발송)",
  "utils/journey-executor.ts:e(0, 200) }); } }": "실패 기록의 기록 실패(로그) · 실행 상한 = error_count(R8 여정 시험) · ★1102 닫은 실행 경보 = 반복 뒤 한 통(closedFailed)",
  "utils/journey-executor.ts:), judged.claims.length); } }": "남은 적재 단위 판정 실패(로그) · 다음 주기 같은 판정(단위 판정 = 1시간 넘으면 닫음 · 설계서 3-8)",
  "utils/journey-reentry-worker.ts:wait client.query('COMMIT'); }": "재진입 묶음 되돌림(그 여정 이번 주기 건너뜀 · 다음 주기 같은 기준)",
  "utils/journey-reentry-worker.ts:t; journeysProcessed++; }": "재진입 여정 하나 실패 = 다음 주기(발송 0 · 실행 넣기만)",
  "utils/journey-trigger-watcher.ts:y.skipped += result.skipped; }": "신호 읽기 실패 = 다음 주기(발송 0 · 실행 넣기만)",
  "utils/planner-reconcile.ts:; inserted += res.inserted; }": "성공 · 실패 모두 catch 뒤에서 차례 표식(join_swept_at · #10)",
  "utils/sns-publish-worker.ts:{ await handleTarget(row); }": "선점 행 = 대조 워커 포기 시계(claimed_at · #97)가 닫는다",
  "utils/sns-reconcile-worker.ts:[row.id], ); } }": "플랫폼 삭제 확인(읽기) 실패 = 다음 주기 · 상태 안 바꿈",
};
describe('R8 넓힘(1025) — 주기 작업의 행마다 실패 갈래 = 횟수 · 다음 시각 표식(무한 재시도 0)', () => {
  it('setInterval 워커 파일의 for-of 안 catch 는 표식(시도 · 실패 · 다음 시각 · 종결)을 남긴다(이유 있는 면제만)', () => {
    const found: string[] = [];
    for (const f of SERVER_SRC.filter((x) => R6_SCOPE_FILE.test(x))) {
      const src = stripComments(be(f));
      if (!/\bsetInterval\(|\bstart\w*(?:Worker|Scheduler|Sweeper)\b/.test(src)) continue;
      // ★ 1102 엔진 재설계 E2 — 회사 줄(runCompanyLanes) 콜백도 행마다 도는 몸통이다(탐지 사각 0)
      for (const loop of src.matchAll(/for\s*\(\s*const\s+\w+\s+of\s+[^)]+\)\s*\{|runCompanyLanes\([\s\S]*?async\s*\(\s*\w+\s*\)\s*=>\s*\{/g)) {
        let i = (loop.index ?? 0) + loop[0].length, depth = 1;
        while (i < src.length && depth) { if (src[i] === '{') depth++; else if (src[i] === '}') depth--; i++; }
        const body = src.slice((loop.index ?? 0) + loop[0].length, i);
        for (const c of body.matchAll(/catch\s*(?:\(\s*\w+(?:\s*:\s*\w+)?\s*\))?\s*\{/g)) {
          let j = (c.index ?? 0) + c[0].length, d2 = 1;
          while (j < body.length && d2) { if (body[j] === '{') d2++; else if (body[j] === '}') d2--; j++; }
          const cb = body.slice((c.index ?? 0) + c[0].length, j);
          if (/UPDATE\s|attempt|Attempt|failures|Failures|fail\w*Count|nextAt|next_\w+_at|_at'|stamp\w*\(|mark\w*\(|note\w*\(|bump\w*\(|close\w*\(|sendSystemAlert\(|notify\w*\(/.test(cb)) continue;
          const before = body.slice(Math.max(0, (c.index ?? 0) - 40), c.index).replace(/\s+/g, ' ').trim().slice(-30);
          found.push(`${f}:${before}`);
        }
      }
    }
    expect(found.filter((k) => !R8_CATCH_OK[k])).toEqual([]);
    expect(Object.keys(R8_CATCH_OK).filter((k) => !found.includes(k))).toEqual([]);
  });
  it('#47 플래너 보내기 전 실패 = 시도 상한 · #71 추첨 실패 = 횟수 표식 + 통지', () => {
    const ex = stripComments(be('utils/planner-executor.ts'));
    expect(ex).toMatch(/PRE_SEND_FAIL_LIMIT\s*=\s*3/);
    expect(ex).toContain('pre_send_failures');
    const dw = stripComments(be('utils/dm/dm-draw-worker.ts'));
    expect(dw).toMatch(/drawFails/);
    expect(dw).toMatch(/alertPassFailures\(/);   // ★ 1101 §16-6 — 운영 경보 = 한 주기 1통(옛: 캠페인마다)
  });
});

// ── ★ 1026 이미지 스튜디오 · SNS 구조체크(원장 docs/2026-10-26-image-studio-sns-structure-check.md · 결함 S1~S21) ──
/** R3 SNS 주소 중 담당자 범위 함수를 부르지 않아도 되는 주소(이유 = 그 주소가 남의 데이터를 열지 않는 까닭) */
const SNS_SCOPE_EXEMPT: Record<string, string> = {
  'POST /auth/start/:platform': '새 계정 연결 = 연결을 시작한 사람이 주인(state 행 created_by → connected_by)',
  'POST /media': '자기 업로드(created_by = 본인)',
  'POST /media/uploads': '자기 업로드 시작(조각 세션 = 회사 폴더 · id 추측 불가)',
  'PUT /media/uploads/:id/chunks/:index': '자기 업로드 조각',
  'POST /media/uploads/:id/complete': '자기 업로드 마무리(created_by = 본인)',
  'GET /tag-set': '회사 공용 설정(brand_kit · 데이터 아님)',
  'PATCH /tag-set': '회사 공용 설정(brand_kit · 데이터 아님)',
  'PATCH /voice': '회사 공용 설정(brand_kit.sns_channel_voice · 데이터 아님 · ★1206 §26-6)',
  'POST /typo-check': '데이터 0(보낸 글만 검사)',
};
/** AI 를 부르는 파일에서 JSON 해석 결과를 담는 변수(호출 꼴 · 제네릭 · 해석기 이름 무관) */
const AI_PARSE_ASSIGN = /\b(?:const|let)\s+(\w+)\s*(?::[^=;]+)?=\s*(?:await\s+)?(?:extractJsonFromAiText|extractJsonObject|safeJsonParse|parseAiJson)\s*(?:<[^>]*>)?\s*\(|\b(\w+)\s*=\s*(?:await\s+)?(?:extractJsonFromAiText|extractJsonObject)\s*(?:<[^>]*>)?\s*\(/g;
/** R10 도달성 — return · throw 문장 바로 뒤 같은 깊이 줄(이어지는 줄 = 닫는 괄호 · 주석 · case 만 허용) */
function unreachableAfterExit(src: string): number[] {
  const lines = src.split('\n');
  const out: number[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const a = lines[i].trim();
    const b = lines[i + 1].trim();
    if (!/^(?:return\b[^;]*;|throw\b[^;]*;)\s*(?:\/\/.*)?$/.test(a)) continue;
    if (!b || /^(?:\}|\/\/|\*|\/\*|case\s|default:)/.test(b)) continue;
    const ia = lines[i].length - lines[i].trimStart().length;
    const ib = lines[i + 1].length - lines[i + 1].trimStart().length;
    if (ia === ib) out.push(i + 2);
  }
  return out;
}

describe('1026 스튜디오 · SNS — 뿌리 넓힘(R3 · R4 · R7 · R10 · R18 · Z5)', () => {
  it('R18(신설) 판정 시계 = 사건 시각 — 서명 주소 절대 상한 · X 월 상한 = 게시 선점 시각(claimed_at)', () => {
    expect(stripComments(be('utils/sns-signed-media.ts'))).toContain('const startedAt = row.claimed_at ? new Date(row.claimed_at) : new Date(row.created_at);');
    expect(stripComments(be('routes/sns.ts'))).toContain('SELECT t.id, t.status, t.container_created_at, t.created_at, t.claimed_at, t.verified_at');
    const w = stripComments(be('utils/sns-publish-worker.ts'));
    const mc = w.slice(w.indexOf('async function meteredMonthCount'), w.indexOf('async function meteredMonthCount') + 600);
    expect(w.indexOf('async function meteredMonthCount')).toBeGreaterThan(-1);
    expect(mc).toContain("COALESCE(claimed_at, created_at) >= (date_trunc('month'");
    expect(mc).not.toMatch(/AND created_at >=/);
  });

  it('R7 재조회 「없음」 = 플랫폼이 없다고 답한 꼴만(어댑터 전수에서 뽑음 · 상태 코드 400 을 없음으로 읽는 줄 0) · 확인 · 삭제 감지 = 연결된 계정만', () => {
    const files = sourceFiles(join(BE, 'utils', 'sns'), /\.ts$/).filter((f) => f !== 'adapter.ts' && f !== 'index.ts');
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const f of files) {
      const s = stripComments(be(`utils/sns/${f}`));
      const at = s.indexOf('async fetchPost(');
      expect(at, f).toBeGreaterThan(-1);
      const fp = s.slice(at);
      expect(fp, f).not.toMatch(/status\s*===\s*400/);
      expect(fp, f).toMatch(/if \(isSnsNotFound\(err\)\) return \{ exists: false, permalink: null \};\s*throw err;/);
    }
    expect(stripComments(be('utils/sns-reconcile-worker.ts'))).toContain("if (!account?.access_token || account.status !== 'active') return null;");
  });

  it('R7 · R14 다시 연결 판정 = 오류 종류 한 곳(상태 코드 · 문장 정규식 0) · 발행 워커도 그 함수만', () => {
    const acc = stripComments(be('utils/sns-accounts.ts'));
    const at = acc.indexOf('export function isSnsReauthError');
    expect(at).toBeGreaterThan(-1);
    const fn = acc.slice(at, acc.indexOf('\n}', at));
    expect(fn).toContain("err.kind === 'auth'");
    expect(fn).not.toMatch(/httpStatus|\.test\(/);
    expect(stripComments(be('utils/sns-publish-worker.ts'))).not.toMatch(/httpStatus === 401/);
    expect(stripComments(be('utils/sns/adapter.ts'))).toMatch(/metaErrorKind\(res\.status, err\)\);/);
  });

  it('R3 SNS 주소 = 담당자 범위 함수를 지난다(라우터에서 뽑음 · 면제 = 이유 · 공개 라우터 제외)', () => {
    const blocks = routeBlocks(stripComments(be('routes/sns.ts'))).filter((b) => b.body.startsWith('router.'));
    expect(blocks.length).toBeGreaterThan(15);
    const bad = blocks.filter((b) => !SNS_SCOPE_EXEMPT[key(b)] && !/resolveOwnerScope\(req\)/.test(b.body)).map(key);
    expect(bad).toEqual([]);
    // ★ 1026 변이(목록 범위 빼기 생존) — 「범위 함수를 부른다」가 아니라 **데이터를 읽는 호출마다 범위 인자를 넘긴다**
    const SCOPED = /\b(listSnsPostsView|loadSnsPostsByIds|listSnsAccounts|listSnsAttention|getSnsAccount|revokeSnsAccount|retrySnsTarget|rescheduleSnsPost|loadSnsCaptionImages|listAssets|getAsset|snsComposeDefaults)\(([^;]*?)\);/g;
    const unscoped: string[] = [];
    for (const b of blocks) {
      for (const m of b.body.matchAll(SCOPED)) if (!/\bownerId\b|resolveOwnerScope\(req\)/.test(m[2])) unscoped.push(`${key(b)} · ${m[1]}`);
      if (/composeSnsPost\(\{/.test(b.body) && !/ownerId: resolveOwnerScope\(req\)/.test(b.body)) unscoped.push(`${key(b)} · composeSnsPost`);
      if (/snsOwnerClause\(/.test(b.body) && !/\[[^\]]*resolveOwnerScope\(req\)[^\]]*\]/.test(b.body)) unscoped.push(`${key(b)} · snsOwnerClause 바인드`);
    }
    expect(unscoped).toEqual([]);
    // ★ 1026 Codex 1R — 요청 길(저장 · 다시 시도 · 목록 기본값)이 계정 표를 읽는 SQL 마다 계정 주인 조각(다시 시도가 계정 범위를 빠뜨려 남의 계정에 새로 올렸다)
    const ACCOUNT_SQL_FILES = ['utils/sns-compose.ts', 'utils/sns-retry.ts', 'utils/sns-posts.ts'];
    const noOwner: string[] = [];
    for (const f of ACCOUNT_SQL_FILES) {
      const s = stripComments(be(f));
      for (const m of s.matchAll(/`[^`]*\bFROM sns_accounts\b[^`]*`/g)) if (!/snsOwnerClause\('(?:\w+\.)?connected_by'/.test(m[0])) noOwner.push(`${f}:${s.slice(0, m.index).split('\n').length}`);
    }
    expect(noOwner).toEqual([]);
    expect(Object.keys(SNS_SCOPE_EXEMPT).filter((k) => !blocks.some((b) => key(b) === k))).toEqual([]);
    for (const [fn, file] of [['listSnsAccounts', 'utils/sns-accounts.ts'], ['getSnsAccount', 'utils/sns-accounts.ts'], ['revokeSnsAccount', 'utils/sns-accounts.ts'], ['listSnsPostsView', 'utils/sns-posts.ts'], ['retrySnsTarget', 'utils/sns-retry.ts'], ['rescheduleSnsPost', 'utils/sns-compose.ts']]) {
      const s = stripComments(be(file));
      const at = s.indexOf(`export async function ${fn}(`);
      expect(at, fn).toBeGreaterThan(-1);
      expect(s.slice(at, at + 2500), fn).toMatch(/snsOwnerClause\(/);
    }
  });

  it('R4 AI JSON 칸 = aiStr — AI 를 부르는 파일에서 해석 결과 칸을 String() 으로 읽는 꼴 0(호출 꼴 · 제네릭 · 해석기 · 변수 이름 무관)', () => {
    const bad: string[] = [];
    for (const f of SERVER_SRC) {
      const s = stripComments(be(f));
      if (!/\bcallAIWithFallback\(/.test(s)) continue;
      const vars = new Set<string>();
      for (const m of s.matchAll(AI_PARSE_ASSIGN)) vars.add(m[1] || m[2]);
      for (const v of vars) {
        const re = new RegExp(`String\\(\\s*${v}\\??\\.\\w+\\s*(?:\\|\\||\\?\\?)`, 'g');
        for (const m of s.matchAll(re)) bad.push(`${f}:${s.slice(0, m.index).split('\n').length}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('R10 return · throw 바로 뒤 같은 깊이 줄 0(도달 불가 · 1025 넣기 스크립트 흔적 · 전 서버 파일)', () => {
    const bad = SERVER_SRC.flatMap((f) => unreachableAfterExit(stripComments(be(f))).map((n) => `${f}:${n}`));
    expect(bad).toEqual([]);
  });

  it('Z5 multer 를 미들웨어 자리에 그대로 두지 않는다(uploadGuard 또는 콜백 꼴 · 전 라우터) · 전역 처리기 = 업로드 오류 번역', () => {
    const bad: string[] = [];
    for (const file of ALL_ROUTERS) {
      const src = stripComments(be(`routes/${file}`));
      // 허용 = uploadGuard(…) 감싸기 · 바로 부르는 콜백 꼴 `x.single(…)(req, …)` · 처리기 변수에 담아 콜백으로 부르는 꼴 `const h = x.single(…); h(req, res, (err) => …)`
      for (const m of src.matchAll(/(uploadGuard\(\s*)?(=\s*)?\b\w+\.(?:single|array|fields)\([^)]*\)(\s*\(\s*req)?/g)) {
        if (!m[1] && !m[2] && !m[3]) bad.push(`${file}:${src.slice(0, m.index).split('\n').length}`);
      }
    }
    expect(bad).toEqual([]);
    const app = stripComments(be('app.ts'));
    expect(app).toMatch(/err\?\.name === 'MulterError'\) return res\.status\(400\)\.json\(\{ success: false, error: uploadErrorText\(err\) \}\)/);
  });

  it('S5 SNS 고객 글 = 공용 CT(publicErrorText) · 플랫폼 원문 0(게시 실패 · 컨테이너 사유 · 승인 취소 · 연결 실패)', () => {
    const w = stripComments(be('utils/sns-publish-worker.ts'));
    const fm = w.slice(w.indexOf('function failureMessage('), w.indexOf('function failureCode('));
    expect(fm).toMatch(/if \(err instanceof SnsAdapterError\) \{[\s\S]*?return publicErrorText\(err,/);
    expect(fm).not.toMatch(/SnsAdapterError\) return err\.message|err\.message \|\|/);   // 우리 미디어 오류(SnsMediaError) 문장만 그대로
    const ct = w.slice(w.indexOf('function containerFailureText('), w.indexOf('function containerFailureText(') + 400);
    expect(ct).not.toMatch(/\$\{d/);
    const r = stripComments(be('routes/sns.ts'));
    expect(r).not.toMatch(/\(\$\{denied\}\)/);
    const am = r.slice(r.indexOf('function adapterErrorMessage('), r.indexOf('function adapterErrorMessage(') + 300);
    expect(am).toMatch(/publicErrorText\(err,/);
  });

  it('S10 쌓이는 SNS 파일 = 정리 워커가 부른다 · 저장 공간 셈에 SNS 원본 · 원본이 없으면 올리지 않는다', () => {
    const sw = stripComments(be('utils/studio-temp-sweeper.ts'));
    expect(sw).toMatch(/sweepSnsRenderFiles\(\)/);
    expect(sw).toMatch(/sweepSnsMediaFiles\(\{ query \}\)/);
    expect(stripComments(be('utils/assets.ts'))).toMatch(/SELECT COALESCE\(SUM\(bytes\), 0\) AS used FROM sns_media WHERE company_id = \$1::uuid/);
    expect(stripComments(be('utils/sns-media.ts'))).not.toMatch(/export function removeSnsRenderFile/);
    const w = stripComments(be('utils/sns-publish-worker.ts'));
    expect(w).toMatch(/LEFT JOIN sns_media m ON m\.id = mi\.media_id AND m\.company_id = p\.company_id/);
    expect(w).toMatch(/mediaRows\.rows\.some\(\(m: any\) => !m\.id\)\) throw new SnsMediaError\('SOURCE_MISSING'/);
  });

  it('Codex 1R · 2R 복원 · 불러오기 = 첨부를 말없이 줄이지 않는다(시작부터 원래 id 를 든다 · 확인 중 · 못 찾음 = 올리기 잠금 · 보존 = media + held)', () => {
    const c = read(join(FE, 'components/sns/SnsComposer.tsx'));
    const la = c.slice(c.indexOf('const loadAttachments = async'), c.indexOf('const loadAttachments = async') + 400);
    expect(c.indexOf('const loadAttachments = async')).toBeGreaterThan(-1);
    expect(la.indexOf('setHeldMediaIds(ids);')).toBeGreaterThan(-1);
    expect(la.indexOf('setHeldMediaIds(ids);')).toBeLessThan(la.indexOf('await lookupMedia(ids, isCurrent)'));
    expect(c).not.toMatch(/await lookupMedia\((?!ids, isCurrent\))/);   // 불러오기 · 복원은 모두 loadAttachments 를 지난다
    expect((c.match(/const missing = await loadAttachments\([^)]*\);\s*if \(!missing\) return;/g) || []).length).toBe(2);
    // 차례 — 비우기 · 새 불러오기 뒤에 늦게 돌아온 옛 불러오기는 붙이지도 · 잠금을 풀지도 않는다
    expect(la).toMatch(/if \(!isCurrent\(\)\) return null;/);
    expect(c).toMatch(/await appendMedia\(item, undefined, isCurrent\)/);
    expect(c).toMatch(/if \(!alive\.current \|\| \(isCurrent && !isCurrent\(\)\)\)/);
    expect(c).toMatch(/if \(mediaChecking\) return '사진과 영상을 불러오는 중이에요/);
    expect(c).toMatch(/if \(heldMediaIds\.length > 0\) return replacing/);
    expect(c).toMatch(/mediaIds: Array\.from\(new Set\(\[\.\.\.media\.map\(\(m\) => m\.id\), \.\.\.heldMediaIds\]\)\)/);
  });

  it('Codex 3R 불러오기 = 한 차례(첫 await 전에 받고 돌아올 때마다 확인) · 복원 판정 중 = 입력 · 보존 · 다른 불러오기 멈춤', () => {
    const c = read(join(FE, 'components/sns/SnsComposer.tsx'));
    expect(c).toMatch(/const beginLoad = \(\) => \{\s*const gen = \+\+loadGen\.current;\s*return \(\) => alive\.current && gen === loadGen\.current;/);
    expect(c).toMatch(/const resetAll = \(opts\?: \{ keepSelected\?: boolean \}\) => \{\s*loadGen\.current \+= 1;\s*setRestoring\(false\);/);
    // 모든 첨부 불러오기는 부른 쪽 차례를 넘긴다(혼자 차례를 만들지 않는다)
    expect(c).not.toMatch(/loadAttachments\([^,()]*\)/);
    expect(c).toMatch(/resetAll\(\);\s*const isCurrent = beginLoad\(\);/);
    expect(c).toMatch(/await loadAttachments\(post\.media_ids \|\| \[\], isCurrent\)/);
    expect(c).toMatch(/loadAttachments\(heldMediaIds, beginLoad\(\)\)/);
    // 복원 — 첫 await 전에 차례 · 판정 중 표시 · await 마다 확인 · 판정이 끝나야 입력이 열린다
    const start = c.indexOf('// 복원(처음 한 번)');
    const rb = c.slice(start, c.indexOf('}, [draftKey]);', start));
    expect(start).toBeGreaterThan(-1);
    const firstAwait = rb.indexOf('await ');
    expect(rb.indexOf('const isCurrent = beginLoad();')).toBeGreaterThan(-1);
    expect(rb.indexOf('const isCurrent = beginLoad();')).toBeLessThan(firstAwait);
    expect(rb.indexOf('setRestoring(true);')).toBeGreaterThan(-1);
    expect(rb.indexOf('setRestoring(true);')).toBeLessThan(firstAwait);
    expect(rb).toMatch(/const live = \(\) => !cancelled && isCurrent\(\);/);
    expect(rb).toMatch(/await snsComposePostId\([^;]*;\s*if \(!live\(\)\) return;/);
    expect(rb).toMatch(/const \{ res, data \} = await fetchAuthJson\(`\/api\/sns\/posts\/\$\{postId\}`, \{\}, SNS_LOAD_STEP_TIMEOUT_MS\);\s*if \(!live\(\)\) return;/);
    expect(rb).toMatch(/if \(!live\(\)\) return;\s*setBodyByApp\(d\.body\);/);
    expect(rb).toMatch(/setRestoring\(false\);\s*const missing = await loadAttachments\(d\.mediaIds \|\| \[\], live\);/);
    expect(rb).toMatch(/return \(\) => \{ cancelled = true; setRestoring\(false\); \};/);
    // 보존 = 판정 중에는 쓰지도 지우지도 않는다
    expect(c).toMatch(/if \(!draftKey \|\| restoring\) return;\s*const t = setTimeout/);
    // 판정 중 = 작성기 입력 잠금(확인 창 · 소재 창은 잠금 밖) · 넣기는 기다림 · 불러오기는 확인
    const fs = c.indexOf('<fieldset disabled={restoring}');
    expect(fs).toBeGreaterThan(-1);
    expect(fs).toBeLessThan(c.indexOf('{/* 1. 사진 */}'));
    expect(c.indexOf('{/* 5. 실행 */}')).toBeLessThan(c.indexOf('</fieldset>'));
    expect(c.indexOf('</fieldset>')).toBeLessThan(c.indexOf('<ConfirmModal'));
    expect(c.indexOf('</fieldset>')).toBeLessThan(c.indexOf('<SnsAssetPicker'));
    expect(c).toMatch(/if \(restoring\) \{ toastRef\.current\.info\(/);
    expect(c).toMatch(/if \(hasContent \|\| replacing \|\| restoring\) \{/);
  });

  it('Codex 4R 불러오기 차례 안의 기다림 = 전부 상한(게시 확인 · 사진 조회 · 미리보기) · 작성기 주인 = 회사 · 사용자(바뀌면 새로 만듦)', () => {
    const c = read(join(FE, 'components/sns/SnsComposer.tsx'));
    expect(c).toMatch(/const SNS_LOAD_STEP_TIMEOUT_MS = \d[\d_]*;/);
    const block = (from: string, to: string) => { const s = c.indexOf(from); expect(s).toBeGreaterThan(-1); return c.slice(s, c.indexOf(to, s)); };
    // 차례 안 기다림에는 상한 없는 fetch 가 없다
    const lookup = block('const lookupMedia = async', 'const loadAttachments = async');
    const restore = block('// 복원(처음 한 번)', '}, [draftKey]);');
    for (const b of [lookup, restore]) expect(b).not.toMatch(/await fetch\(/);
    expect(lookup).toMatch(/await fetchAuthJson\('\/api\/sns\/media\/lookup', \{[\s\S]*?\}, SNS_LOAD_STEP_TIMEOUT_MS\);/);
    expect(restore).toMatch(/await fetchAuthJson\(`\/api\/sns\/posts\/\$\{postId\}`, \{\}, SNS_LOAD_STEP_TIMEOUT_MS\)/);
    const append = block('const appendMedia = async', 'const specOf =');
    expect(append).toMatch(/fetchAuthObjectUrl\(`\/api\/sns\/media\/\$\{data\.media\.id\}`, SNS_LOAD_STEP_TIMEOUT_MS\)/);
    // 호출부 = 회사 · 사용자로 다시 만든다(같은 인스턴스가 다른 보존 키로 넘어가지 않는다)
    const page = read(join(FE, 'pages/SnsPage.tsx'));
    expect(page).toMatch(/<SnsComposer\s+key=\{`\$\{user\?\.company\?\.id \?\? '-'\}:\$\{user\?\.id \?\? '-'\}`\}/);
    expect((page.match(/<SnsComposer\b/g) || []).length).toBe(1);
    expect(page).toMatch(/companyId=\{user\?\.company\?\.id \?\? null\}\s+userId=\{user\?\.id \?\? null\}/);
  });

  it('S7 한 줄 → 작성기 = 넣은 뒤 글로 AI 모드 판정(넣기 전 글로 계산한 값 0)', () => {
    const c = read(join(FE, 'components/sns/SnsComposer.tsx'));
    const seed = c.slice(c.indexOf("if (req.kind === 'seed')"), c.indexOf("if (req.kind === 'seed')") + 1200);
    expect(c.indexOf("if (req.kind === 'seed')")).toBeGreaterThan(-1);
    expect(seed).toMatch(/snsCaptionMode\(\{ body: next, imageCount: summary\.images, videoCount: summary\.videos \}\)\.mode !== 'locked'\) void runAi\('write'\)/);
    expect(seed).not.toMatch(/aiMode\.mode/);
  });
});

describe('R19 AI 답 모양 변주 — JSON 읽기 CT 한 곳(AI 호출 파일 전수 = ai-call-invariants 불변식 4)은 망가진 답을 건지지 않는다 · 못 읽으면 흔적', () => {
  // 판정 자리 = extractJsonFromAiText 한 곳(53곳 공용). 답 모양이 새로 나오면 여기에 한 줄 더한다.
  // 읽는다 = 원래 읽히던 모양만 · 던진다 = 덩어리 여럿(자기 정정 · 예시) · 깨진 덩어리 · 건지기 0(Codex 1R~3R 반례) · 다시 묻기는 호출부 몫
  const READS: Array<[string, string, unknown]> = [
    ['코드 울타리', '```json\n{"a":1}\n```', { a: 1 }],
    ['앞 설명 + 단일 JSON', '설명입니다. {"a":[1,2]} 끝', { a: [1, 2] }],
    ['문자열 안 raw 줄바꿈', '{"t":"a\nb"}', { t: 'a\nb' }],
  ];
  for (const [name, raw, want] of READS) {
    it(`읽는다 · ${name}`, () => { expect(extractJsonFromAiText(raw)).toEqual(want); });
  }
  const THROWS: Array<[string, string]> = [
    ['자기 정정 뒤 두 번째 JSON(1026 운영 재현)', '{"issues":[{"before":"a","after":"b","reason":"r"}]}\n\nHmm, wait. Correcting my output:\n\n{"issues":[]}'],
    ['교정 뒤 예시', '{"issues":[{"before":"a","after":"b"}]} 예: {"issues":[]}'],
    ['괄호 짝 깨짐 뒤 안쪽 배열', '{"issues":[{"before":"a","after":"b"}}, "notes":[]}'],
    ['깨진 교정 + 예시', '{"issues":[{"before":"a","after":"b"}],} 참고: {"issues":[]}'],
  ];
  for (const [name, raw] of THROWS) {
    it(`던진다 · ${name}`, () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try { expect(() => extractJsonFromAiText(raw)).toThrow(); expect(warn).toHaveBeenCalledTimes(1); } finally { warn.mockRestore(); }
    });
  }
  it('못 읽는 답 = 던지고 경고 1줄 · 답 원문 0', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => extractJsonFromAiText('{"issues":[{"before":"홍길동"')).toThrow();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('[ai-json]');
      expect(String(warn.mock.calls[0][0])).not.toContain('홍길동');
    } finally { warn.mockRestore(); }
  });
});

// ════════════════════════════════════════════════════════════
// ★ 2026-10-26 요금제 · 체험 · 상태 기본값 · 대행 스위치(Harold 「무료체험 끝나면 미가입으로 가는지 · 승인하면 남은 기간 크레딧」)
// ════════════════════════════════════════════════════════════

/** 소스의 백틱 문자열(SQL)을 파일과 함께 전수로 뽑는다 — 주석은 걷는다 */
function sqlLiterals(root: string, files: string[]): Array<{ file: string; sql: string }> {
  const out: Array<{ file: string; sql: string }> = [];
  for (const f of files) {
    const src = stripComments(read(join(root, f)));
    for (const m of src.matchAll(/`([^`]*)`/g)) out.push({ file: f, sql: m[1] });
  }
  return out;
}

describe('R1 넓힘(1026) — 스팸 검사 문 = plan-guard 조각 한 곳(요금제 칸 OR 대행 스위치)', () => {
  const lits = sqlLiterals(BE, sourceFiles(BE, /\.ts$/));
  it('요금제 칸(p.spam_filter_enabled)을 직접 읽는 SQL 은 plan-guard.ts 밖에 0', () => {
    const raw = lits.filter((l) => /\bp\.spam_filter_enabled\b/.test(l.sql)).map((l) => l.file);
    expect([...new Set(raw)]).toEqual(['utils/plan-guard.ts']);
  });
  it('「AS spam_filter_enabled」로 읽는 SQL 은 전부 그 조각(SPAM_FILTER_OPEN_SQL)을 쓴다', () => {
    const named = lits.filter((l) => /AS spam_filter_enabled\b/.test(l.sql));
    expect(named.length).toBeGreaterThanOrEqual(5);   // 상태 조회 · 검사 주소 · 체험 횟수 · AI 한줄 · 화면 요금제 정보
    expect(named.filter((l) => !l.sql.includes('${SPAM_FILTER_OPEN_SQL}')).map((l) => l.file)).toEqual([]);
  });
});

describe('R6 넓힘(1026) — 무료체험(TRIAL)은 체험 CT 한 길 · 체험 상태를 쓰면 만료일도 쓴다', () => {
  const lits = sqlLiterals(BE, sourceFiles(BE, /\.ts$/));
  it('★ TRIAL 요금제 id 를 뽑아 배정하는 SQL 은 체험 CT(utils/basic-trial.ts)만', () => {
    const fetch = lits.filter((l) => /SELECT\s+id\b[\s\S]*FROM\s+plans[\s\S]*plan_code\s*=\s*'TRIAL'/.test(l.sql)).map((l) => l.file);
    expect([...new Set(fetch)]).toEqual(['utils/basic-trial.ts']);
  });
  it('★ UPDATE 의 SET 이 체험 상태(subscription_status = \'trial\')를 쓰면 같은 SET 이 만료일을 값으로 쓴다(NULL 0)', () => {
    const sets = lits
      .filter((l) => /UPDATE\s+companies\b/i.test(l.sql))
      .map((l) => ({ file: l.file, set: (l.sql.split(/\bSET\b/i)[1] || '').split(/\bWHERE\b/i)[0] }))
      .filter((x) => /subscription_status\s*=\s*'trial'/.test(x.set));
    expect(sets.length).toBeGreaterThanOrEqual(1);   // 체험 CT 가 잡혀야 이 검사가 살아 있다
    expect(sets.filter((x) => !/trial_expires_at\s*=/.test(x.set) || /trial_expires_at\s*=\s*NULL\b/i.test(x.set)).map((x) => x.file)).toEqual([]);
  });
  it('★ 슈퍼관리자 회사 수정 = 체험 아닌 회사의 구독 상태를 손으로 trial 로 바꾸면 UPDATE 전에 되돌리고 400(체험 부여 버튼 한 길)', () => {
    const put = be('routes/admin.ts').slice(be('routes/admin.ts').indexOf("router.put('/companies/:id', authenticate"));
    const guard = put.indexOf("if (subscriptionStatus === 'trial' && beforePlan.rows[0].subscription_status !== 'trial' && !trialViaCt) {");
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(put.indexOf('UPDATE companies'));
    const block = put.slice(guard, guard + 400);
    expect(block.indexOf("await planClient.query('ROLLBACK');")).toBeLessThan(block.indexOf('return res.status(400)'));
    expect(block).toContain("code: 'TRIAL_VIA_BUTTON'");
  });
});

describe('R20 사건 없는 상태값 — 상태 칸은 사건이 쓴다(DB 기본값 · 빈 값 메우기 0)', () => {
  it('★ 회사 INSERT 는 구독 상태(subscription_status)를 직접 쓴다 — DB 기본값(trial)에 맡기면 미가입이 「체험 중」으로 태어난다', () => {
    const ins = sqlLiterals(BE, sourceFiles(BE, /\.ts$/)).filter((l) => /INSERT INTO companies\s*\(/.test(l.sql));
    expect(ins.length).toBeGreaterThanOrEqual(1);
    expect(ins.filter((l) => !/\bsubscription_status\b/.test(l.sql.split(/\)\s*VALUES/i)[0])).map((l) => l.file)).toEqual([]);
  });
  it('★ 빈 구독 상태를 \'trial\' 로 메우는 코드 0(서버 · 화면)', () => {
    const re = /(subscription_status|subscriptionStatus)[^\n;]{0,60}\|\|\s*'trial'/;
    const hits = [
      ...sourceFiles(BE, /\.ts$/).filter((f) => re.test(stripComments(read(join(BE, f))))).map((f) => `backend/${f}`),
      ...sourceFiles(FE, /\.tsx?$/).filter((f) => re.test(stripComments(read(join(FE, f))))).map((f) => `frontend/${f}`),
    ];
    expect(hits).toEqual([]);
  });
});

// ── ★1026 오류접수 2건(남지현 · 여정 문자 타입 표기 / 임은지 · 자동마케팅 담당 매장 지정) — 같은 사실을 여러 곳이 따로 정함 ──
describe('R1 넓힘(1026 → 1101) — 채널 이름 = 주인 표 하나(SMS · LMS · MMS) · 매장 범위 판정 = getStoreScope 한 곳', () => {
  //   ★1101 Harold 「전체 SMS LMS MMS 로 통일 · 왜 AI 오퍼레이터엔 SMS 라고 해 놓고 여긴 단문 장문 사진이냐」(여정 재발 방지 설계 B1-5)
  //   옛 계약(1026 · 여정 화면 = 「~ 문자」 · 영문 금지)을 뒤집었다. 주인 = frontend utils/campaign-axis.ts MSG_TYPE_LABEL.
  const JOURNEY_SCREENS = sourceFiles(FE, /\.tsx?$/).filter((f) => /^components\/journey\//.test(f) || /^pages\/Journey\w*\.tsx$/.test(f));
  const OLD_CHANNEL_WORD = /(?<![가-힣])(?:단문|장문)|사진\s?문자/;
  const CHANNEL_WORD_EXEMPT: Record<string, string> = {
    'pages/TermsPage.tsx': '이용약관 원문(법률 문서는 Harold 결정 없이 바꾸지 않는다 · 설계 B1-5 면제)',
  };
  it('제품 전체(화면 · 서버) 주석 밖에 채널 뜻 「단문 · 장문 · 사진 문자」 0 · 면제는 이유 줄', () => {
    const bad: string[] = [];
    for (const f of sourceFiles(FE, /\.tsx?$/)) {
      if (CHANNEL_WORD_EXEMPT[f]) continue;
      stripComments(read(join(FE, f))).split('\n').forEach((ln, i) => { if (OLD_CHANNEL_WORD.test(ln)) bad.push(`frontend/${f}:${i + 1} ${ln.trim().slice(0, 70)}`); });
    }
    for (const f of sourceFiles(BE, /\.ts$/)) {
      stripComments(be(f)).split('\n').forEach((ln, i) => { if (OLD_CHANNEL_WORD.test(ln)) bad.push(`backend/${f}:${i + 1} ${ln.trim().slice(0, 70)}`); });
    }
    expect(bad).toEqual([]);
    for (const [f, why] of Object.entries(CHANNEL_WORD_EXEMPT)) {
      expect(why.length, f).toBeGreaterThan(12);
      expect(OLD_CHANNEL_WORD.test(stripComments(read(join(FE, f)))), `낡은 면제 ${f}`).toBe(true);
    }
  });
  it('채널 이름 표(소문자 채널 키 → 이름)는 주인 파일 밖 0 · 여정 화면은 채널 값을 삼항으로 이름 짓지 않는다', () => {
    const NAME_MAP = /\b(sms|lms|mms)\s*:\s*['"]/;
    const maps = sourceFiles(FE, /\.tsx?$/).filter((f) => f !== 'utils/campaign-axis.ts' && NAME_MAP.test(stripComments(read(join(FE, f)))));
    expect(maps).toEqual([]);
    const TERNARY = /===\s*['"](sms|lms|mms)['"]\s*\?\s*['"][^'"]*(문자|SMS|LMS|MMS)/;
    const bad: string[] = [];
    for (const f of JOURNEY_SCREENS) stripComments(read(join(FE, f))).split('\n').forEach((ln, i) => { if (TERNARY.test(ln)) bad.push(`${f}:${i + 1}`); });
    expect(bad).toEqual([]);
  });
  it('살아 있음 — 주인 표가 SMS · LMS · MMS 를 내고 여정 화면 넷이 stepChannelLabel 을 부른다(그 함수는 주인 표를 읽는다)', () => {
    const owner = stripComments(read(join(FE, 'utils/campaign-axis.ts')));
    expect(owner).toMatch(/sms:\s*'SMS',\s*lms:\s*'LMS',\s*mms:\s*'MMS'/);
    expect(owner).toMatch(/SMS:\s*'SMS',\s*LMS:\s*'LMS',\s*MMS:\s*'MMS'/);
    expect(stripComments(read(join(FE, 'utils/journey-labels.ts')))).toMatch(/export function stepChannelLabel[\s\S]*?MSG_TYPE_LABEL\[/);
    expect(JOURNEY_SCREENS.length).toBeGreaterThan(30);
    const users = JOURNEY_SCREENS.filter((f) => /\bstepChannelLabel\(/.test(stripComments(read(join(FE, f)))));
    for (const f of ['components/journey/JourneyStepStudio.tsx', 'components/journey/PhoneComposer.tsx', 'components/journey/JourneyMessageEditModal.tsx', 'pages/JourneysPage.tsx']) expect(users).toContain(f);
  });
  it('「회사에 분류 체계가 있는가」(customer_stores 회사 전체 존재)를 묻는 SQL 은 store-scope.ts 밖에 0 — 감싸는 함수가 범위 판정을 다시 하지 않는다', () => {
    const ASK = /EXISTS\s*\(\s*SELECT 1 FROM customer_stores WHERE company_id = \$\d+(?:::uuid)?\s+LIMIT 1\s*\)/;
    const hits = sourceFiles(BE, /\.ts$/).filter((f) => ASK.test(stripComments(read(join(BE, f)))));
    expect(hits).toEqual(['utils/store-scope.ts']);
  });
});

// ── ★1026 의존성 보안판(R21) — bullmq 를 지우자 그 안에 딸려 온 uuid 를 빌려 쓰던 6개 파일이 tsc 에서 깨졌다 ──
//   같은 꼴 = pngjs(qrcode 안 · require 라 tsc 가 못 본다) · 선언만 있고 쓰는 곳 0 = zod · bullmq(취약 판을 실어 날랐다).
//   ★Codex 1R = import x = require('y') · 글자가 아닌 인자로 여는 require · import() 를 놓쳤다 → 둘 다 읽는다.
const BUILTINS = new Set(builtinModules);
function packageOf(spec: string): string | null {
  if (/^[./]/.test(spec) || spec.startsWith('node:') || spec.startsWith('@/')) return null;
  const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
  return BUILTINS.has(name) ? null : name;
}
/** 여는 함수인가 = require · import() · createRequire(...)() */
function isLoaderCall(n: ts.CallExpression): boolean {
  const e = n.expression;
  return e.kind === ts.SyntaxKind.ImportKeyword
    || (ts.isIdentifier(e) && e.text === 'require')
    || (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'createRequire');
}
/** 파일이 여는 외부 패키지(import · export from · import x = require · import() · require() · createRequire) — 구문 트리로 읽는다(정규식 속 'from' 오탐 0).
 *  dynamic = 글자가 아닌 인자로 여는 자리 · 「파일: 인자 글자」(무엇을 여는지 정적으로 모른다 → 시험이 자리마다 판정) */
function packagesImported(file: string, text: string): { pkgs: string[]; dynamic: string[] } {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const specs: string[] = [];
  const dynamic: string[] = [];
  const visit = (n: ts.Node) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) specs.push(n.moduleSpecifier.text);
    else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference)) {
      const e = n.moduleReference.expression;
      if (ts.isStringLiteralLike(e)) specs.push(e.text); else dynamic.push(`${file}: ${e.getText(sf)}`);
    } else if (ts.isCallExpression(n) && isLoaderCall(n)) {
      const a = n.arguments[0];
      if (a && ts.isStringLiteralLike(a)) specs.push(a.text); else dynamic.push(`${file}: ${a ? a.getText(sf) : ''}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { pkgs: specs.map(packageOf).filter((x): x is string => !!x), dynamic };
}
const allFiles = (root: string, ext: RegExp) => (readdirSync(root, { recursive: true }) as string[])
  .map((f) => String(f).replace(/\\/g, '/')).filter((f) => ext.test(f) && !/(^|\/)(dist|dist-old|node_modules)\//.test(f));
const isTestFile = (f: string) => /(^|\/)__tests__\//.test(f) || /\.(test|spec|verify)\.tsx?$/.test(f);
const manifest = (dir: string) => JSON.parse(read(join(dir, 'package.json'))) as {
  dependencies?: Record<string, string>; devDependencies?: Record<string, string>; allowScripts?: Record<string, boolean>;
};

describe('R21 외부 부품 — 쓰는 패키지는 선언돼 있고 · 선언한 운영 패키지는 쓴다 · 설치 스크립트는 허용 · 차단을 정했다', () => {
  const BE_PKG = manifest(join(BE, '..'));
  const FE_PKG = manifest(join(FE, '..'));
  const beProd = new Set(Object.keys(BE_PKG.dependencies || {}));
  const beAll = new Set([...beProd, ...Object.keys(BE_PKG.devDependencies || {})]);
  const feAll = new Set([...Object.keys(FE_PKG.dependencies || {}), ...Object.keys(FE_PKG.devDependencies || {})]);
  const beScan = allFiles(BE, /\.(ts|js|mjs)$/).map((f) => ({ f, ...packagesImported(f, read(join(BE, f))) }));
  const feScan = allFiles(FE, /\.(tsx?|jsx?)$/).map((f) => ({ f, ...packagesImported(f, read(join(FE, f))) }));

  it('백엔드 운영 소스가 여는 패키지 = dependencies 에 선언(남의 꾸러미 안에 딸려 온 사본을 빌려 쓰지 않는다)', () => {
    const bad = beScan.filter((s) => !isTestFile(s.f)).flatMap((s) => s.pkgs.filter((p) => !beProd.has(p)).map((p) => `${s.f}: ${p}`));
    expect(bad).toEqual([]);
  });
  it('백엔드 시험이 여는 패키지 = dependencies · devDependencies 에 선언', () => {
    const bad = beScan.filter((s) => isTestFile(s.f)).flatMap((s) => s.pkgs.filter((p) => !beAll.has(p)).map((p) => `${s.f}: ${p}`));
    expect(bad).toEqual([]);
  });
  it('프론트 소스가 여는 패키지 = package.json 에 선언', () => {
    const bad = feScan.flatMap((s) => s.pkgs.filter((p) => !feAll.has(p)).map((p) => `${s.f}: ${p}`));
    expect(bad).toEqual([]);
  });
  it('글자가 아닌 인자로 여는 자리 0(무엇을 여는지 시험이 못 본다) · 면제 = 프론트 소스 파일 경로(pathToFileURL)를 여는 시험 1자리(인자 글자까지 묶는다 · 같은 파일에 새 자리가 생기면 실패)', () => {
    const dyn = [...beScan.flatMap((s) => s.dynamic.map((f) => `backend/${f}`)), ...feScan.flatMap((s) => s.dynamic.map((f) => `frontend/${f}`))];
    expect(dyn).toEqual(['backend/utils/__tests__/brand-send-input-guard.test.ts: pathToFileURL(path.join(FRONT, file)).href']);
  });
  it('백엔드 운영 의존성은 운영 소스가 연다(선언만 있는 패키지 = 취약 판만 실어 나른다) · 타입 꾸러미(@types) 제외', () => {
    // @prisma/client = prisma CLI(package.json db:* 스크립트)의 짝 · 소스 import 0 · 지울지는 1026 범위 밖 기록(설계서 §3-9-1)
    const KEEP = new Set(['@prisma/client']);
    const used = new Set(beScan.filter((s) => !isTestFile(s.f)).flatMap((s) => s.pkgs));
    expect([...beProd].filter((p) => !p.startsWith('@types/') && !used.has(p) && !KEEP.has(p))).toEqual([]);
    for (const p of KEEP) expect(used.has(p)).toBe(false);   // 쓰기 시작하면 면제를 지운다
  });
  it('설치 스크립트가 있는 패키지(lock hasInstallScript · 서버 linux 에 설치되는 것)는 allowScripts 가 허용 · 차단을 정했고 · 판 고정 항목은 lock 의 판과 같다(npm 11 은 정하지 않은 스크립트를 조용히 건너뛴다 · puppeteer 를 올리고 다시 정하지 않으면 Chrome 이 안 내려온다)', () => {
    for (const [label, dir, pkg] of [['backend', join(BE, '..'), BE_PKG], ['frontend', join(FE, '..'), FE_PKG]] as const) {
      const lock = JSON.parse(read(join(dir, 'package-lock.json'))) as { packages: Record<string, { version?: string; hasInstallScript?: boolean; os?: string[] }> };
      const allow = pkg.allowScripts || {};
      const installed = Object.entries(lock.packages).filter(([k]) => k.includes('node_modules/'))
        .map(([k, v]) => ({ name: k.slice(k.lastIndexOf('node_modules/') + 'node_modules/'.length), version: v.version || '', script: !!v.hasInstallScript, linux: !v.os || v.os.includes('linux') }));
      const undecided = installed.filter((x) => x.script && x.linux && !(`${x.name}@${x.version}` in allow) && !(x.name in allow)).map((x) => `${label}: ${x.name}@${x.version}`);
      expect(undecided).toEqual([]);
      const stale = Object.keys(allow).filter((k) => k.lastIndexOf('@') > 0).filter((k) => {
        const at = k.lastIndexOf('@');
        return !installed.some((x) => x.name === k.slice(0, at) && x.version === k.slice(at + 1));
      }).map((k) => `${label}: ${k}`);
      expect(stale).toEqual([]);
    }
  });
});

// ── ★1027 보안 극대화 1번 — 렌더 워커가 샌드박스 기동에 실패하면 --no-sandbox 로 바깥 사이트를 열었다(.62 실측 sandbox=false) ──
//   「보안 장치를 못 켬」을 「꺼도 된다」로 읽은 것 = R7(판정 못 함을 반대로 읽음)과 같은 뿌리. 못 켜면 거부하고 사유를 남긴다.
describe('R7 넓힘(1027) — 크롬은 샌드박스 없이 띄우지 않는다 · 못 띄우면 거부하고 사유를 /health 에 남긴다', () => {
  const W = 'workers/outreach-render-worker.ts';
  it('백엔드 운영 소스에 샌드박스를 끄는 크롬 인자 0(--no-sandbox · --disable-setuid-sandbox · 대소문자 무관) · 끄는 환경 변수 0', () => {
    const bad = sourceFiles(BE, /\.ts$/).filter((f) => /no-sandbox|disable-setuid-sandbox|OUTREACH_RENDER_NO_SANDBOX/i.test(stripComments(be(f))));
    expect(bad).toEqual([]);
  });
  it('크롬 기동 = 한 곳 · 인자는 허용 목록 안의 글자뿐(조립 · 변수로 끄는 인자를 넣지 못한다 · Codex 1R)', () => {
    const src = stripComments(be(W));
    const launches = src.match(/puppeteer\.launch\(/g) || [];
    expect(launches.length).toBe(1);
    expect(src).toMatch(/puppeteer\.launch\(\{ headless: true, executablePath: CHROME_PATH, userDataDir: profileDir, args: baseArgs, protocolTimeout: 60_000 \}\)/);
    const block = (src.match(/const baseArgs = \[([\s\S]*?)\];/) || [])[1] || '';
    const items = block.split(',').map((s) => s.trim()).filter(Boolean);
    const ALLOWED = new Set(['`--proxy-server=http://127.0.0.1:${proxyPort}`', "'--proxy-bypass-list=<-loopback>'", "'--disable-dev-shm-usage'", "'--no-first-run'",
      "'--no-default-browser-check'", "'--disable-extensions'", "'--disable-background-networking'", "'--disable-sync'", "'--mute-audio'", "'--lang=ko-KR'"]);
    expect(items.length).toBeGreaterThan(5);
    expect(items.filter((x) => !ALLOWED.has(x))).toEqual([]);
    expect(src).not.toMatch(/ignoreDefaultArgs|baseArgs\.push|baseArgs\s*=\s*\[\s*\.\.\./);
  });
  it('렌더 워커 = 기동 실패를 잡아 사유를 남기고 프로필을 지우고 다시 던진다 · /health 가 sandboxError 를 내보낸다', () => {
    const src = stripComments(be(W));
    expect(src).toMatch(/catch \(e: any\) \{\s*lastLaunchError = [^;]+;\s*console\.error\([^;]+;\s*removeProfileDir\(profileDir\);\s*throw e;\s*\}/);
    expect(src).toMatch(/sandboxError: lastLaunchError/);
  });
  it('크롬 경로 한 곳 = ecosystem OUTREACH_RENDER_CHROME = 보안 감시 기본값 · AppArmor 프로필은 root 전용 /opt/hanjul-chrome 아래만', () => {
    const eco = read(join(BE, '..', '..', '..', 'ecosystem.config.js'));
    const ecoPath = (eco.match(/OUTREACH_RENDER_CHROME: '([^']+)'/) || [])[1];
    const sh = read(join(SCRIPTS, 'security-watch.sh'));
    const shPath = (sh.match(/SECURITY_WATCH_CHROME="\$\{SECURITY_WATCH_CHROME:-([^}]+)\}"/) || [])[1];
    expect(ecoPath).toBe('/opt/hanjul-chrome/current/chrome-linux64/chrome');
    expect(shPath).toBe(ecoPath);
    const prof = read(join(SCRIPTS, 'apparmor', 'puppeteer-chrome'));
    const attach = (prof.match(/^profile \S+ (\S+) flags=\(unconfined\) \{/m) || [])[1];
    expect(attach).toBe('/opt/hanjul-chrome/*/chrome-linux64/chrome');
    expect(prof).not.toMatch(/\/home\//);
    expect(sh).toMatch(/sandboxError/);
    // 「기동 성공」 정의 = render-chrome-probe.sh 한 곳(종료 코드 0 + DOM) · 설치 · 감시가 같이 부른다(Codex 3R)
    const probe = read(join(SCRIPTS, 'render-chrome-probe.sh'));
    expect(probe).toMatch(/timeout --kill-after=\d+ \d+ "\$\{chrome\}"[^\n]*--dump-dom about:blank/);
    expect(probe).toMatch(/if \[\[ \$\{rc\} -eq 0 && "\$\{out\}" == \*"<body>"\* \]\]; then/);
    for (const f of ['security-watch.sh', 'install-render-chrome.sh']) {
      const s = read(join(SCRIPTS, f));
      expect(s, f).toMatch(/scripts\/render-chrome-probe\.sh/);
      expect(s, f).not.toMatch(/--dump-dom/);   // 시험을 다시 따로 갖지 않는다
    }
  });
});

// ── ★1027 보안 극대화 7번 감사 — 이메일 편집기 미리보기 iframe 2개가 sandbox 없이 서버 HTML 을 같은 출처로 그렸다 ──
//   토큰이 localStorage 에 있어 미리보기 HTML 안 스크립트 한 줄 = 로그인 탈취. 렌더러 이스케이프 한 번 빠지면 바로 뚫리는 구조.
describe('R11 넓힘(1027) — 화면이 HTML 을 그리는 iframe(srcDoc)은 sandbox 가 있고 스크립트 허용과 같은 출처 허용을 함께 주지 않는다', () => {
  // 구문 트리로 읽는다(Codex 2R — 정규식은 sandbox={undefined} 를 빈 값으로 읽어 통과시켰다). 해석 못 하는 값(변수 · undefined · 조건식) = 실패.
  type IframeVerdict = { line: number; srcDoc: boolean; sandbox: 'none' | 'dynamic' | string };
  function iframesOf(file: string, text: string): IframeVerdict[] {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const out: IframeVerdict[] = [];
    const visit = (n: ts.Node) => {
      const el = ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n) ? n : null;
      if (el && el.tagName.getText(sf) === 'iframe') {
        let srcDoc = false;
        let spread = false;
        let sandbox: IframeVerdict['sandbox'] = 'none';
        for (const a of el.attributes.properties) {
          if (!ts.isJsxAttribute(a)) { spread = true; continue; }   // {...props} = 어디에 있든 sandbox 를 덮을 수 있다(Codex 3R · 순서 무관)
          const name = a.name.getText(sf);
          if (name === 'srcDoc') srcDoc = true;
          if (name !== 'sandbox') continue;
          const init = a.initializer;
          if (!init) sandbox = '';
          else if (ts.isStringLiteral(init)) sandbox = init.text;
          else if (ts.isJsxExpression(init) && init.expression && (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression))) sandbox = init.expression.text;
          else sandbox = 'dynamic';
        }
        // 펼침이 있으면 sandbox · srcDoc 최종값을 확정할 수 없다 = 판정 불가(위험 쪽)
        if (spread) { sandbox = 'dynamic'; srcDoc = true; }
        out.push({ line: sf.getLineAndCharacterOfPosition(el.getStart(sf)).line + 1, srcDoc, sandbox });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
  }
  const unsafe = (v: IframeVerdict) => v.srcDoc && (v.sandbox === 'none' || v.sandbox === 'dynamic' || (/allow-scripts/.test(v.sandbox) && /allow-same-origin/.test(v.sandbox)));
  it('판정기 자체 — sandbox={undefined} · 중괄호 안 위험 문자열 · 없음 = 실패 · 글자 값 = 통과', () => {
    const cases: Array<[string, boolean]> = [
      ['<iframe srcDoc={h} sandbox={undefined} />', true],
      ["<iframe srcDoc={h} sandbox={ 'allow-scripts allow-same-origin' } />", true],
      ['<iframe srcDoc={h} />', true],
      ['<iframe srcDoc={h} sandbox={mode} />', true],
      ['<iframe srcDoc={h} {...rest} />', true],
      ['<iframe srcDoc={h} sandbox="" {...rest} />', true],
      ['<iframe {...rest} sandbox="" srcDoc={h} />', true],
      ['<iframe srcDoc={h} sandbox="allow-same-origin" />', false],
      ['<iframe srcDoc={h} sandbox="" />', false],
      ["<iframe srcDoc={h} sandbox={'allow-scripts'} />", false],
      ['<iframe src={u} />', false],
    ];
    for (const [code, bad] of cases) {
      const v = iframesOf('case.tsx', `const X = () => (${code});`);
      expect(v.length, code).toBe(1);
      expect(unsafe(v[0]), code).toBe(bad);
    }
  });
  it('화면 전수 — srcDoc iframe 마다 해석되는 sandbox · allow-scripts 와 allow-same-origin 동시 0', () => {
    const all = sourceFiles(FE, /\.tsx$/).flatMap((f) => iframesOf(f, read(join(FE, f))).map((v) => ({ f, ...v })));
    expect(all.filter((x) => x.srcDoc).length).toBeGreaterThanOrEqual(4);   // 뽑기가 살아 있다
    expect(all.filter(unsafe).map((x) => `${x.f}:${x.line} sandbox=${x.sandbox}`)).toEqual([]);
  });
});

// ── ★ 2026-10-27 자사몰 대비 묶음 0 · A(설계서 docs/2026-10-27-mall-integration-hardening-design.md §6) ─────────────
/** 백엔드 운영 소스 전수(utils · routes · services · workers · config · app.ts) — 대상은 여기서 뽑는다 */
const MALL_SRC_DIRS = ['utils', 'routes', 'services', 'workers', 'config'];
function backendSources(): Array<{ rel: string; text: string }> {
  const out: Array<{ rel: string; text: string }> = [];
  for (const dir of MALL_SRC_DIRS) {
    for (const f of sourceFiles(join(BE, dir), /\.ts$/)) out.push({ rel: `${dir}/${f}`, text: be(`${dir}/${f}`) });
  }
  out.push({ rel: 'app.ts', text: be('app.ts') });
  return out;
}
/** 이름이 name 인 부르기(구문 트리 · 정의 제외)마다 [파일 · 줄 · 인자 수] */
function callSitesOf(name: string): Array<{ at: string; args: number }> {
  const out: Array<{ at: string; args: number }> = [];
  for (const { rel, text } of backendSources()) {
    if (!text.includes(`${name}(`)) continue;
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n)) {
        const e = n.expression;
        const nm = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : '';
        if (nm === name) out.push({ at: `${rel}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`, args: n.arguments.length });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return out;
}
/** 글자 조각(SQL · 이름 글자)이 들어 있는 파일 */
const filesWith = (needle: string | RegExp) => backendSources()
  .filter(({ text }) => (typeof needle === 'string' ? stripComments(text).includes(needle) : needle.test(stripComments(text))))
  .map(({ rel }) => rel).sort();

describe('R22 신설(1027) 구매 사건 = 결제 확정 — 주문 사건 이름 · 매출 표식 판정 · 시각은 주문 CT 한 곳', () => {
  it('주문 사건 쓰기 길(trackOrderEvent)을 부르는 파일 = cdp-orders.ts 하나', () => {
    expect(callSitesOf('trackOrderEvent').map((c) => c.at.split(':')[0]).filter((f, i, a) => a.indexOf(f) === i)).toEqual(['utils/cdp-orders.ts']);
  });
  it('order_placed 를 쓰거나 읽는 파일 = 주문 CT · 사건 쓰기 · 원장 문(주문 시도) · 고객 360 라벨(K1-9 목록)', () => {
    expect(filesWith("'order_placed'")).toEqual(['utils/cdp-events.ts', 'utils/cdp-orders.ts', 'utils/journey-purchase-ledger.ts', 'utils/mall-integration-monitor.ts']);
    expect(stripComments(be('utils/customer-timeline.ts'))).toContain("order_placed: '주문 · 결제 전'");
  });
  it('일반 사건 길(trackEvent)로 purchase 를 쓰는 곳 0 · 예약 이름 표가 서버 /event · 브라우저 둘 다에 걸린다', () => {
    expect(filesWith(/eventName:\s*'purchase'/)).toEqual([]);
    const ev = stripComments(be('utils/cdp-events.ts'));
    const track = ev.slice(ev.indexOf('export async function trackEvent('), ev.indexOf('const eventNameCheck = validateEventName(input.eventName);'));
    expect(track).toContain('RESERVED_EVENT_RENAME[input.eventName]');
    expect(ev).toContain('const eventName = RESERVED_EVENT_RENAME[rawName] || rawName;');
    expect(ev).not.toContain('BROWSER_EVENT_RENAME');
  });
  it('매출 반영 판정 조각(표식 jsonb 비교) = cdp-order-revenue.ts 하나 · 구매이력 · 자동마케팅 성과 · 플래너 대상이 부른다', () => {
    expect(filesWith("'revenue_applied' = 'true'::jsonb")).toEqual(['utils/cdp-order-revenue.ts']);
    // ★ 2026-11-06 C110 — 자동마케팅 성과 귀속 문장이 효과 측정 한 산식(effect-measure)으로 옮겨 갔다(automarketing-roi 는 그 CT 를 부른다)
    for (const f of ['utils/purchase-history-source.ts', 'utils/effect-measure.ts', 'utils/planner-audience.ts']) {
      expect(stripComments(be(f)), f).toMatch(/netPurchaseSql\('(e|pb)'\)/);
    }
  });
  it('어댑터 웹훅 처리의 시각 대체 = 받은 시각(ctx.observedAt) · NOW 대체 0(K1-3 전수 목록 자리)', () => {
    for (const f of ['utils/cafe24-client.ts', 'utils/imweb-client.ts', 'utils/custom-self-hosted-adapter.ts', 'utils/naver-commerce-client.ts']) {
      const t = stripComments(be(f));
      const body = t.slice(t.indexOf('processWebhookEvent('));
      expect((body.match(/\|\| new Date\(\)\.toISOString\(\)/g) || []).length, f).toBe(0);
    }
  });
  it('취소를 본 시각(cancel_seen_at)을 지우는 SQL 0 · 결제 시각 계산(paidAt ??) = orderPaidAt 하나', () => {
    expect(filesWith("- 'cancel_seen_at'")).toEqual([]);
    expect(backendSources().flatMap(({ rel, text }) => (stripComments(text).match(/paidAt \?\? [\w.]*orderedAt/g) || []).map(() => rel))).toEqual(['utils/cdp-orders.ts']);
  });
  it('주문 사건의 상태 · 이름 · 표식을 바꾸는 UPDATE = 판정 뒤에만 · 그 WHERE 에 판정 때 src_at · cancel_seen_at(R12)', () => {
    const o = stripComments(be('utils/cdp-orders.ts'));
    const ups = Array.from(o.matchAll(/`UPDATE cdp_events[\s\S]*?`/g)).map((m) => m[0]);
    expect(ups.length).toBeGreaterThanOrEqual(3);
    for (const u of ups) expect(u, u.slice(0, 80)).toContain('${guard(');
    expect(o.indexOf("if (verdict === 'stale') return")).toBeLessThan(o.indexOf('`UPDATE cdp_events'));
  });
});

describe('R23 신설(1028) 식별 신뢰 등급 — 회원 정보 > 주문(빈 칸만) > 브라우저(잇기만)', () => {
  /**
   * identifyCustomer 를 부르는 파일마다 등급 · 이유(대상 = 소스에서 기계로 뽑은 부르는 곳 · 새 파일은 이 표에 줄 없이 들어오면 실패).
   * 브라우저 수집(cdp-events.ts)은 표에 없다 = 부르면 실패(고객 칸 쓰기 0 · linkBrowserMember 로 잇기만 · M5).
   */
  const TIER: Record<string, string> = {
    'routes/cdp.ts': 'profile · 몰 서버가 비밀키로 보낸 회원 정보(/identify)',
    'routes/short-url.ts': 'profile · 칸 없음(외부 회원 번호만 · 새 고객 0 · 연결 시각만)',
    'utils/cafe24-client.ts': 'profile · 회원 웹훅',
    'utils/imweb-client.ts': 'profile · 회원 웹훅',
    'utils/custom-self-hosted-adapter.ts': 'profile · 회원 웹훅',
    'utils/woocommerce-client.ts': 'profile · 회원 웹훅 · 회원 가져오기 · 재대조',
    'utils/cdp-orders.ts': 'order = syncOrder(주문자 정보) · profile = 일괄 적재의 회원 목록',
  };
  it('identifyCustomer 를 부르는 파일 = 등급 표의 파일(브라우저 수집 0)', () => {
    const files = callSitesOf('identifyCustomer').map((c) => c.at.split(':')[0]).filter((f, i, a) => a.indexOf(f) === i).sort();
    expect(files).toEqual(Object.keys(TIER).sort());
  });
  it('syncOrder 의 식별 입력 = tier order · 브라우저 수집은 linkBrowserMember 로만 잇는다', () => {
    const o = stripComments(be('utils/cdp-orders.ts'));
    const input = o.slice(o.indexOf('const identifyInput: IdentifyInput = {'), o.indexOf('const idResult = await identifyCustomer(companyId, identifyInput);'));
    expect(input).toContain("tier: 'order'");
    const ev = stripComments(be('utils/cdp-events.ts'));
    const ingest = ev.slice(ev.indexOf('export async function ingestBrowserEvents('));
    expect((ingest.match(/linkBrowserMember\(/g) || []).length).toBe(2);
  });
  it('order 등급 = 고객 칸 쓰기 조각 하나(fieldWriteSql) · 전화 교체 갈래는 order 에서 빠진다', () => {
    const id = stripComments(be('utils/cdp-identity.ts'));
    expect(id).toContain("return input.tier === 'order' ? `COALESCE(${existing}, ${incoming})` : `COALESCE(${incoming}, ${existing})`;");
    expect(id).not.toMatch(/name = COALESCE\((\$\d|EXCLUDED\.name)/);
    expect(id).toContain("if (normalizedPhone && input.tier !== 'order') {");
  });
});

describe('R18 넓힘(1027) 값의 시계 — 동의 쓰기 · 웹훅 처리에 원천 시각 · NOW 동의 일자 0', () => {
  it('동의 쓰기 부르기마다 시각 인자(소속 행 · 공란 규칙 · 탈퇴) · 웹훅 처리 부르기마다 수신 맥락(ctx)', () => {
    const short = (name: string, need: number) => callSitesOf(name).filter((c) => c.args < need).map((c) => `${c.at} (${c.args})`);
    expect(short('upsertStoreConsent', 6)).toEqual([]);
    expect(short('applyMissingConsentRule', 5)).toEqual([]);
    expect(short('withdrawMemberConsent', 4)).toEqual([]);
    expect(short('processWebhookEvent', 4)).toEqual([]);
    expect(callSitesOf('processWebhookEvent').map((c) => c.at.split(':')[0])).toEqual(['utils/cdp-webhook-delivery.ts']);
  });
  it('동의 쓰기 문장에 consent_at = NOW() 0 · 소속 행 · 고객 행 쓰기는 같은 시계 조각(consentClockSql)을 지난다', () => {
    for (const f of ['utils/mall-consent.ts', 'utils/cdp-identity.ts']) expect(stripComments(be(f)), f).not.toMatch(/consent_at = NOW\(\)|consent_source, NOW\(\)|\$5, NOW\(\)/);
    const mc = stripComments(be('utils/mall-consent.ts'));
    for (const fn of ['export async function upsertStoreConsent(', 'export async function applyMissingConsentRule(']) {
      const body = mc.slice(mc.indexOf(fn), mc.indexOf('\n}\n', mc.indexOf(fn)));
      expect(body, fn).toContain('consentClockSql(');
      expect(body, fn).toContain('isConsentClockMissing(err)');
    }
    const id = stripComments(be('utils/cdp-identity.ts'));
    expect(id).not.toMatch(/sms_opt_in = COALESCE\(\$\d+::boolean, (customers\.)?sms_opt_in\)/);
    expect((id.match(/runConsentClocked\('customers'/g) || []).length).toBeGreaterThanOrEqual(3);
  });
});

describe('R7 넓힘(1028) 웹훅 수신 자격 = 조각 하나 · 만료 표시 = 토큰판 CAS 하나(K6 · I6)', () => {
  it("카페24 · 아임웹 웹훅 라우팅 SQL = receiveEligibleSql 만(status = 'active' 글자 0)", () => {
    for (const [f, fn] of [['utils/cafe24-client.ts', 'getCafe24IntegrationsByMallId'], ['utils/imweb-client.ts', 'getImwebIntegrationsBySiteCode']] as const) {
      const t = stripComments(be(f));
      const body = t.slice(t.indexOf(`export async function ${fn}(`), t.indexOf('\n}\n', t.indexOf(`export async function ${fn}(`)));
      expect(body, f).toContain('${receiveEligibleSql(');
      expect(body, f).not.toContain("status = 'active'");
    }
  });
  it("status = 'token_expired' 를 쓰는 SQL = markTokenRejected 하나 · 그 문장은 토큰판(token_expires_at) 조건과 유예 시계를 함께 쓴다", () => {
    expect(filesWith("status = 'token_expired'")).toEqual(['utils/integration-token.ts']);
    const t = stripComments(be('utils/integration-token.ts'));
    const body = t.slice(t.indexOf('export async function markTokenRejected('), t.indexOf('\n}\n', t.indexOf('export async function markTokenRejected(')));
    expect(body).toContain('token_expires_at IS NOT DISTINCT FROM $2::timestamptz');
    expect(body).toContain("'token_expired_at', NOW()");
  });
  it("active 를 쓰는 승인 저장 upsert 는 connected_at 도 채운다(BYO 승인 뒤 수신 자격 · R1 #6)", () => {
    const bad: string[] = [];
    for (const { rel, text } of backendSources()) {
      for (const m of stripComments(text).matchAll(/ON CONFLICT \(company_id, provider, mall_id\) DO UPDATE SET[\s\S]*?`/g)) {
        if (/status = 'active'/.test(m[0]) && !/connected_at = /.test(m[0])) bad.push(rel);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('R7 넓힘(1027) 연동 행 저장 = 회사 모드 잠금을 같은 트랜잭션에서 먼저(분류코드 모드 판정 · I15)', () => {
  it('INSERT INTO company_integrations = 행 생성 CT(integration-row.ts) 하나 · 그 CT 를 부르는 곳마다 모드 문(saveIntegrationRowGuarded · guardIntegrationMode)을 먼저 지난다', () => {
    // ★1028 K9 — 몰 접두(meta.id_prefix)를 새 행에 고정하는 자리가 하나여야 재연결 · 재저장이 접두를 바꾸지 못한다(I9 · M38)
    expect(filesWith('INSERT INTO company_integrations')).toEqual(['utils/integration-row.ts']);
    const bad: string[] = [];
    let found = 0;
    for (const { rel, text } of backendSources()) {
      if (rel === 'utils/integration-row.ts' || !text.includes('createIntegrationRow(')) continue;
      const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true);
      const visit = (n: ts.Node) => {
        if (ts.isCallExpression(n) && n.expression.getText() === 'createIntegrationRow') {
          found++;
          // 감싼 함수 · 호출을 바깥으로 거슬러 오르며 하나라도 모드 문을 그 호출 앞에 품으면 통과
          let ok = false;
          for (let fn: ts.Node | undefined = n.parent; fn && !ok; fn = fn.parent) {
            if (!(ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn) || ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isCallExpression(fn))) continue;
            const body = fn.getText();
            const at = n.getStart() - fn.getStart();
            ok = (ts.isCallExpression(fn) && fn.expression.getText() === 'saveIntegrationRowGuarded')
              || (body.includes('guardIntegrationMode(') && body.indexOf('guardIntegrationMode(') < at);
          }
          if (!ok) bad.push(`${rel}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(found).toBeGreaterThanOrEqual(8);   // 저장 함수 8곳(카페24 2 · 아임웹 · 고도몰 · 메이크샵 · 네이버 · 우커머스 · 자체호스팅)
    expect(bad).toEqual([]);
  });
  it('모드 판정 · 잠금 · 분류코드 정하기 정의 = integration-scope.ts 하나(라우트 안 0)', () => {
    for (const name of ['assertStoreCodeMode', 'lockCompanyIntegrationMode', 'guardIntegrationMode', 'decideStoreCode']) {
      expect(filesWith(new RegExp(`function ${name}\\(`)), name).toEqual(['utils/integration-scope.ts']);
    }
  });
});

describe('R1 넓힘(1028) 자사몰 대비 묶음 B · C — 새 CT 마다 밖 0(설계서 §6 R1 넓힘 2)', () => {
  const fe = (rel: string) => stripComments(read(join(FE, rel)));
  it('수집 허용 도메인 meta.auto_origins 를 쓰는 SQL = mall-origins.ts 하나 · 몰 연결 저장 · 해제가 그 CT 를 부른다', () => {
    expect(filesWith("'auto_origins'")).toEqual(['utils/mall-origins.ts']);
    expect(filesWith(/cdp_allowed_origins = ARRAY/).filter((f) => f !== 'utils/mall-origins.ts')).toEqual(['routes/cdp.ts']);   // 손 등록 라우트(사유 = 회사 관리자 입력)
    for (const f of ['utils/woocommerce-client.ts', 'utils/cafe24-client.ts']) expect(stripComments(be(f)), f).toContain('registerMallAllowedOrigins(');
    for (const f of ['utils/woocommerce-client.ts', 'routes/cafe24.ts']) expect(stripComments(be(f)), f).toContain('releaseMallAllowedOrigins(');
  });
  it('가져오기 건별 반복 · 23505 재시도 = processImportItems 하나 · 적재 오류 판정 = classifyIngestError 하나(수신 CT 가 부른다)', () => {
    // 몰 적재 파일 안(문구 시드 큐레이터 = 다른 기능 · 중복 = 거절이 정답)
    expect(filesWith(/code === '23505'\) return /).filter((f) => /woocommerce|godo|cafe24|imweb|custom-self|mall-|cdp-/.test(f))).toEqual(['utils/mall-import.ts']);
    expect(filesWith(/function classifyIngestError\(/)).toEqual(['utils/mall-import.ts']);
    for (const f of ['utils/woocommerce-client.ts', 'utils/godo-client.ts']) expect(stripComments(be(f)), f).toContain('processImportItems(');
    expect(stripComments(be('utils/cdp-webhook-delivery.ts'))).toContain("classifyIngestError(err) === 'skip'");
  });
  it('자격 칸 · meta 비밀 키 읽기 = openSecret 을 지난다(연동 행 매퍼 · sns 표 = 다른 표 · 사유) · 쓰기 = 행 생성 CT 의 봉인', () => {
    // sns 표 = 다른 표 · 다시 쓰기 본체 = 원문을 읽어 봉인 · 풀어 쓰는 자리(사유)
    const OTHER_TABLE = new Set(['utils/sns-accounts.ts', 'utils/sns-token-worker.ts', 'utils/secret-box-reseal.ts']);
    const bad: string[] = [];
    for (const { rel, text } of backendSources()) {
      if (OTHER_TABLE.has(rel)) continue;
      const lines = stripComments(text).split('\n');
      lines.forEach((l, i) => {
        if (/\b(r|row|rows\[0\]|result\.rows\[0\]|r\.rows\[0\]\??)\.(access_token|refresh_token|webhook_secret)\b/.test(l) || /\bmeta\.(woo_consumer_key|woo_consumer_secret|godo_key|app_client_secret)\b(?!\s*=)/.test(l)) {
          if (!l.includes('openSecret(') && !/!!\S*\.webhook_secret/.test(l)) bad.push(`${rel}:${i + 1}`);
        }
      });
    }
    expect(bad).toEqual([]);
    expect(stripComments(be('utils/integration-row.ts'))).toContain('meta: sealMetaSecrets(spec.meta)');
    expect(filesWith(/function (sealSecret|openSecret)[<(]/)).toEqual(['utils/secret-box.ts']);
  });
  it('연동 문제 원인 → 고객 문장 표 = 서버 원인 목록과 같다(화면 · 감시 · 경보가 같은 판정) · 웹훅 소유 판정 = wooWebhookOwner 하나', async () => {
    const { INTEGRATION_CAUSES } = await import('../integration-problem');
    const src = fe('utils/integration-cause.ts');
    const keys = Array.from(src.slice(src.indexOf('CAUSE_SENTENCE')).matchAll(/^\s{2}(\w+): '/gm)).map((m) => m[1]).sort();
    expect(keys).toEqual([...INTEGRATION_CAUSES].sort());
    expect(filesWith(/\.includes\('write'\)/).filter((f) => f.startsWith('utils/woocommerce'))).toEqual(['utils/woocommerce-client.ts']);
    expect((stripComments(be('utils/woocommerce-client.ts')).match(/\.includes\('write'\)/g) || []).length).toBe(1);
  });
  it('「준비 됨」 표 단계 = 화면 문장 표 단계 · 등록된 provider 마다 표(없으면 화면이 말하지 않음 · 문장은 test 이상만 「됩니다」)', async () => {
    const { READINESS_STAGES, PROVIDER_READINESS } = await import('../provider-readiness');
    const src = fe('utils/provider-readiness-copy.ts');
    const keys = Array.from(src.slice(src.indexOf('STAGE_SENTENCE')).matchAll(/^\s{2}(\w+): \{ ready:/gm)).map((m) => m[1]).sort();
    expect(keys).toEqual([...READINESS_STAGES].sort());
    for (const [p, row] of Object.entries(PROVIDER_READINESS)) {
      for (const st of READINESS_STAGES) expect((row as any)[st]?.evidence, `${p}.${st}`).toBeTruthy();
    }
    expect(src).toContain("if (g === 'live' || g === 'test') out.ready.push(STAGE_SENTENCE[st].ready);");
  });
  it('연동 화면은 날짜 · 임계값을 계산하지 않는다(서버 값만 · I11) · 승인 콜백은 연동 행을 바로 쓰지 않는다(확정 = 로그인된 화면 · M24)', () => {
    for (const f of ['pages/CdpSettingsPage.tsx', 'components/cdp/CdpConnectForms.tsx', 'hooks/useCdpIntegrationStatus.ts', 'components/cdp/CdpIntegrationStepper.tsx', 'components/cdp/CdpIntegrationDashboard.tsx']) {
      expect(fe(f), f).not.toMatch(/Date\.now\(\)\s*-|getTime\(\)\s*[-<>]/);
    }
    for (const f of ['routes/cafe24.ts', 'routes/imweb.ts']) {
      const t = stripComments(be(f));
      const cb = t.slice(t.indexOf("CallbackRouter.get('/oauth/callback'"));
      const body = cb.slice(0, cb.indexOf('\n});'));
      expect(body, f).toContain('stashPendingApproval(');
      expect(body, f).not.toMatch(/save(Cafe24|Imweb)Integration\(/);
    }
  });
  it('Codex R1 고침 계약 — 갱신 저장 = saveRefreshedToken(재연결 upsert 0) · 되돌림 전 고객 행 잠금 · 확정 = 한 트랜잭션 · 해제 정리 = 해제 행만 · 복호 실패 = 던짐', () => {
    for (const f of ['utils/cafe24-client.ts', 'utils/imweb-client.ts', 'utils/makeshop-client.ts', 'utils/naver-commerce-client.ts']) {
      const t = stripComments(be(f));
      const once = t.search(/async function refresh\w+Once\(/);
      const ensure = t.slice(once >= 0 ? once : t.search(/async function ensureFresh\w+Token\(/));
      const body = ensure.slice(0, ensure.indexOf('\n}\n'));
      expect(body, f).toContain('saveRefreshedToken(');
      expect(body, f).not.toMatch(/save(Cafe24|Imweb|Makeshop|NaverCommerce)Integration\(/);
    }
    const o = stripComments(be('utils/cdp-orders.ts'));
    expect(o.indexOf('SELECT 1 FROM customers WHERE id = $1::uuid FOR UPDATE')).toBeGreaterThan(-1);
    expect(o.indexOf('SELECT 1 FROM customers WHERE id = $1::uuid FOR UPDATE')).toBeLessThan(o.indexOf('UPDATE customers c SET'));
    expect(stripComments(be('utils/oauth-pending.ts'))).toContain('return withTransaction(async (run) => {');
    expect(stripComments(be('utils/mall-origins.ts'))).toContain("AND status = 'revoked' AND EXISTS (SELECT 1 FROM lock) FOR UPDATE");
    expect(stripComments(be('utils/secret-box.ts'))).toContain("throw new SecretUnreadableError(");
  });
  it('주소 쿼리 · 해시를 지우는 코드는 모듈을 읽는 순간 돌지 않는다(그 화면이 그려질 때만 · 즉시 import 된 화면이 앱 전체 주소를 지우지 않게 · 1028 렌더 검사)', () => {
    const hook = fe('hooks/useApproveToken.ts');
    expect(hook).not.toMatch(/^(let|const|var) \w+ = readAndStrip\(\);/m);
    expect(hook).toContain('useState<string>(captureOnce)');
  });
  it('요금제 판정 = ACTIVE_PAID_PLAN_WHERE 한 벌 · 몰 수집 워커 · 플러그인 = 사실 경로 판정 · 첫 구매 보호 = 이전 구매 판정 여정만', () => {
    const auth = stripComments(be('utils/cdp-auth.ts'));
    const fn = auth.slice(auth.indexOf('export async function isCdpEnabledForPlan('), auth.indexOf('export const FACT_COLLECT_GRACE_DAYS'));
    expect(fn).toContain('${ACTIVE_PAID_PLAN_WHERE}');
    for (const f of ['utils/godo-sync-worker.ts', 'utils/woocommerce-sync-worker.ts', 'utils/cdp-plugin-auth.ts']) {
      const t = stripComments(be(f));
      expect(t, f).toContain('cdpFactCollectGate(');
      expect(t, f).not.toContain('isCdpEnabledForPlan(');
    }
    const w = stripComments(be('utils/journey-trigger-watcher.ts'));
    expect(w).toContain('if (cursorEvent && judgesPriorPurchase(j) && await isFirstImportRunning(j.company_id)) return');
  });
});

describe('R1 넓힘(1028) 외부 회원 · 주문 번호 = mallScopedIds 하나(몰 접두 · I9 · M38)', () => {
  /** 식별 · 주문 적재를 부르는데 번호를 스스로 만들지 않는 파일(사유) — 대상 = 부르는 곳에서 기계로 뽑는다 · 새 파일은 사유 없이 들어오면 실패 */
  const NOT_MINTING: Record<string, string> = {
    'utils/cdp-orders.ts': '적재 CT 자신(받은 번호를 그대로 씀)',
    'routes/cdp.ts': '몰 서버 API(/identify · /orders · 일괄) — 몰이 자기 번호를 보낸다',
    'routes/short-url.ts': '링크에서 읽은 번호(새로 만들지 않음)',
    'utils/woocommerce-client.ts': '번호 = woocommerce-core 매핑(아래 파일)',
    'utils/godo-client.ts': '번호 = godo-parse 매핑(아래 파일)',
  };
  const MAPPERS = ['utils/woocommerce-core.ts', 'utils/godo-parse.ts'];
  it('적재를 부르는 어댑터 · 매핑 파일마다 mallScopedIds 를 부르고 번호를 손으로 잇지 않는다', () => {
    const callers = [...callSitesOf('identifyCustomer'), ...callSitesOf('syncOrder')]
      .map((c) => c.at.split(':')[0]).filter((f, i, a) => a.indexOf(f) === i && f !== 'utils/cdp-identity.ts');
    const minting = [...callers.filter((f) => !(f in NOT_MINTING)), ...MAPPERS].sort();
    expect(minting.length).toBeGreaterThanOrEqual(5);   // 카페24 · 아임웹 · 자체호스팅 + 매핑 2
    for (const f of minting) {
      const t = stripComments(be(f));
      expect(t, f).toContain('mallScopedIds(');
      expect(t.match(/\b(externalId|orderId|cartExternalId|withdrawnId)\s*[:=]\s*(String\(|`)/g) || [], f).toEqual([]);
    }
    for (const f of Object.keys(NOT_MINTING)) expect(callers, f).toContain(f);   // 사유 줄이 죽은 줄이 아니다
  });
  it('어댑터 수신 맥락의 범위 = 그 연동 행(integrationRowScopeOf) · 몰 접두 판정 = integration-row.ts 하나', () => {
    expect(filesWith(/function mallIdPrefix\(|function newRowIdPrefix\(/)).toEqual(['utils/integration-row.ts']);
    expect(filesWith("meta ? 'id_prefix'")).toEqual(['utils/integration-scope.ts']);
    expect(stripComments(be('utils/cdp-webhook-delivery.ts'))).toContain('idScope: { provider: row.source, mallId, idPrefix: scope.idPrefix },');
  });
});

describe('R1 넓힘(1027) 자사몰 대비 — 새 CT 마다 밖 0', () => {
  it('SSRF 판정 정의(isPrivateIp · resolvePublicAddress · pinnedLookup) = outbound-guard 하나 · 몰 서버 호출(우커머스)이 지난다', () => {
    // geo-access.ts 의 같은 이름 함수 = 로그인 · 기계 출발지의 클라이언트 IP 분류(밖으로 나가는 요청 판정 아님 · 사유)
    const EXEMPT = new Set(['utils/geo-access.ts']);
    for (const name of ['isPrivateIp', 'resolvePublicAddress', 'pinnedLookup']) {
      expect(filesWith(new RegExp(`function ${name}\\(`)).filter((f) => !EXEMPT.has(f)), name).toEqual(['utils/outbound-guard.ts']);
    }
    const w = stripComments(be('utils/woocommerce-client.ts'));
    const http = w.slice(w.indexOf('async function wooHttp('), w.indexOf('function wooEnsureOk('));
    expect(http).toContain('assertOutboundUrl(url);');
    expect(http).toContain('...OUTBOUND_AXIOS_GUARD,');
  });
  it('웹훅 전달 행 기록 = 공용 수신 CT 하나(OAuth 상태 저장 문장은 대상 밖 · 사유 = 같은 표를 쓰는 1회용 행)', () => {
    const bad = backendSources().filter(({ rel }) => rel !== 'utils/cdp-webhook-delivery.ts').flatMap(({ rel, text }) =>
      Array.from(stripComments(text).matchAll(/`INSERT INTO cdp_webhook_deliveries[\s\S]*?`/g)).filter((m) => !m[0].includes("'oauth_state'")).map(() => rel));
    expect(bad).toEqual([]);
  });
  it('처리할 전달 행을 고르는 문장(재시도 횟수 판정) = claimDeliveries 하나 · 수신 줄 · 재처리 워커가 같은 처리 함수', () => {
    expect(filesWith(/cdp_webhook_deliveries[\s\S]{0,600}retry_count < \$1/)).toEqual(['utils/cdp-webhook-delivery.ts']);
    expect(stripComments(be('utils/cdp-webhook-retry-worker.ts'))).toContain('await processClaimedDelivery(row, true)');
    expect(stripComments(be('utils/cdp-webhook-retry-worker.ts'))).not.toMatch(/created_at > NOW\(\) - INTERVAL '7 days'/);
  });
  it('연동 문제 분류 = integrationProblemOf 하나(감시 표가 부른다)', () => {
    expect(filesWith(/function integrationProblemOf\(/)).toEqual(['utils/integration-problem.ts']);
    expect(stripComments(be('utils/mall-integration-monitor.ts'))).toContain('integrationProblemOf(provider, r.status, errorCode)');
  });
});

describe('I14(1027) 백엔드 프로세스 1개 전제 — 메모리 잠금 · 수신 줄이 기대는 값', () => {
  it('ecosystem.config.js 두 앱(targetup-backend · outreach-render) = instances 1 · fork', () => {
    const eco = read(join(BE, '..', '..', '..', 'ecosystem.config.js'));
    for (const name of ['targetup-backend', 'outreach-render']) {
      const i = eco.indexOf(`name: '${name}'`);
      expect(i, name).toBeGreaterThan(-1);
      const block = eco.slice(i, eco.indexOf('\n    }', i));
      expect(block, name).toMatch(/instances: 1,/);
      expect(block, name).toMatch(/exec_mode: 'fork',/);
    }
  });
});

describe('R25(1028) 사내 회사 일 = 운영 경보 아님 — 경보 입구 하나 · 부르는 곳마다 회사를 싣는다(B-1028-3)', () => {
  it('sendSystemAlert 를 부르는 곳 전수 = 첫 인자 객체에 companyId 가 있다(as any 로 빼도 잡는다)', () => {
    let calls = 0;
    const missing: string[] = [];
    for (const f of sourceFiles(BE, /\.ts$/)) {
      const src = be(f);
      if (!src.includes('sendSystemAlert(')) continue;
      const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true);
      const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n) && n.expression.getText(sf) === 'sendSystemAlert') {
          calls += 1;
          const a = n.arguments[0];
          const ok = !!a && ts.isObjectLiteralExpression(a) && a.properties.some((p) => p.name?.getText(sf) === 'companyId');
          if (!ok) missing.push(`${f}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(calls).toBeGreaterThan(70);
    expect(missing).toEqual([]);
  });
  it('운영 경보 번호를 읽는 곳 = system-alert.ts 하나(입구를 거치지 않는 경보 0) · companyId 는 필수 칸', () => {
    const out = sourceFiles(BE, /\.ts$/).filter((f) => f !== 'utils/system-alert.ts' && /getSystemAlertPhones\(|parseAlertPhones\(|process\.env\.SYSTEM_ALERT_PHONES/.test(stripComments(be(f))));
    expect(out).toEqual([]);
    expect(be('utils/system-alert.ts')).toMatch(/\n  companyId: string \| null;/);
  });
});

describe('R25 넓힘(1028 Codex R1) 회사 null = 이유 있는 목록 — 회사를 아는 경보에 null 을 실으면 사내 회사 경보가 그대로 나간다', () => {
  // 키 = 파일 + dedupKey 식 · 이유 = 회사가 없거나(메일함 · 미등록 발신) · 원인이 우리 처리기 · 인프라 · 외부 서비스 공통이거나 · 슈퍼관리자 실행 단위(여러 회사 · 내부 통제) · 보안
  // 새 null = 실패(이유를 적고 넣는다) · 사라진 null = 실패(목록을 지운다)
  const NULL_OK: Record<string, string> = {
    'utils/inapp-bake.ts \'inapp-bake:chrome\'': '★C116 서버 크롬 실행 실패 = 서버 공통(굽기 전부 멈춤) · 회사 무관',
    'routes/admin.ts `agent-charge-order-stuck:${requestId}`': '슈퍼관리자가 해소한 실행 단위(여러 발송 ID · 여러 회사) · 주문 되돌리기 실패 직후라 다시 읽지 않는다',
    'utils/agency-send-mail-worker.ts \'agency-mail-login-fail\'': '공용 메일함 로그인 · 회사 없음',
    'utils/agency-send-mail-worker.ts \'agency-mail-poll-fail\'': '공용 메일함 폴링 · 회사 없음',
    'utils/viral-mail.ts \'viral-mail-login-fail\'': '★1207 §26-9 누리 공용 메일함 로그인 · 회사 없음',
    'utils/viral-mail.ts \'viral-mail-poll-fail\'': '★1207 §26-9 누리 공용 메일함 받기 · 회사 없음',
    'utils/alimtalk-jobs.ts \'kakao-category-unknown\'': '★1206 §26-3 J-1 카카오 템플릿 카테고리 사전 = 플랫폼 공통(목적 사전 코드) · 회사 무관',
    'utils/agency-send-worker.ts `agency-worker-stage-stall:${name}`': '처리기 단계 정체 · 회사 무관',
    'utils/agent-charge-core.ts `agent-charge-claim-stuck:${requestId}`': '슈퍼관리자 충전 실행 단위(여러 발송 ID) · 내부 통제 경보',
    'utils/agent-charge-core.ts `agent-charge-high:${requestId}`': '슈퍼관리자 고액 충전 · 내부 통제 경보(회사 무관하게 늘 보낸다)',
    'utils/agent-charge-core.ts `agent-charge-uncertain:${requestId}`': '슈퍼관리자 충전 커밋 응답 유실 · 내부 통제 경보',
    'utils/cafe24-client.ts \'cafe24-api-version-rejected\'': '앱 고정 API 판 = 전 몰 공통 · 몰 하나는 계기일 뿐',
    'utils/cdp-webhook-retry-worker.ts \'cdp-webhook-backlog\'': '처리기 적체(워커가 못 따라감) · 회사 무관',
    'utils/cdp-profile-recompute-worker.ts \'customer-age-stale\'': '저장된 나이 바로잡기가 덜 끝남 = 우리 처리기 · 여러 회사 고객을 센 수 · 회사 무관(★0102 C229)',
    'utils/direct-send-worker.ts \'direct-load-hold-manual\'': '적재 보류 사람 확인 표식 수 · 여러 회사 집계 · 회사 무관(회사별 1통은 따로 회사 id 로)',
    'utils/direct-send-worker.ts \'direct-preparing-stale\'': '처리기가 차감 중간에 죽은 흔적 · 여러 회사 집계 · 회사 무관',
    'utils/gateway-template-mapping-worker.ts \'gtm-auth-error\'': '게이트웨이 인증 = 전 호출 공통',
    'utils/gateway-template-mapping-worker.ts \'gtm-drift\'': '게이트웨이 대조 드리프트 = 동기화 처리기 · 여러 발송 ID 집계',
    'utils/kakao-template-sync.ts \'kakao-template-list-cap\'': '카카오 템플릿 목록 상한 = 플랫폼 공통',
    'utils/pay-ingest-monitor.ts \'pay-db:aborted-spike\'': '통계DB 인증 실패 급증 = 보안 · 인프라',
    'utils/pay-ingest-monitor.ts \'pay-db:ingest-stall\'': '통계DB 적재 정체 = 인프라',
    'utils/pay-ingest-monitor.ts \'pay-db:unreachable\'': '통계DB 연결 불가 = 인프라',
    'utils/retention-sweeper.ts \'retention-pdf-delete-fail\'': '보관 파일 삭제 실패 = 저장소 · 여러 회사 작업',
    'utils/system-alert.ts \'system-alert-pending-ddl\'': '경보 원장 표 없음 = 스키마(배포 앞 DDL 빠짐) · 회사 무관(★1102 설계 §17-3)',
    'utils/system-alert.ts \'alert-digest-ddl\'': '아침 묶음 표 없음 = 스키마(배포 앞 DDL C193-DDL-1 빠짐) · 회사 무관(★1217 경보 정리 A안 §4-2)',
    'utils/system-monitor-worker.ts \'queue-abnormal-status\'': '발송 대기열 상태값 이상 = 서버 · 회사 무관',
    'utils/system-monitor-worker.ts `band-label-missing:${codes.join(\',\')}`': '대역 라벨 파일 = 한줄로 코드 · 원천 = 게이트웨이 표준 코드 표 · 회사 무관(★1106 비토엔진 오류접수)',
    'utils/system-monitor-worker.ts dedupKey': '발송 큐 지연 = 게이트웨이 · 에이전트 처리 속도 · 여러 캠페인 집계',
    'utils/spam-probe.ts `spam-probe-device:${carrier}:${phone}`': '스팸 검사 단말 = 우리 장비(여러 회사 검사가 같은 단말 · 회사 무관)',
    'utils/spam-probe.ts `spam-verdict-after-decided:${w.day}`': '스팸 판정 하루 측정 = 여러 회사 검사 집계(회사 무관 · ★C150 날짜 키 = 창의 날짜)',
    'utils/watch-alert.ts concurrent ? `watch:${e.loginId}:${e.kind}:${ip}:${otherIp}` : `watch:${e.loginId}:login:${ip}:${day}`': '보안 감시(동시 · 새 위치 로그인) = 늘 보낸다',
    'utils/watch-alert.ts `watch:pitch:${page}:${ip}`': '보안 감시(임시 공개 페이지 열람 · ★1202) = 무인증 열람이라 회사 없음 · 늘 보낸다',
    'utils/watch-alert.ts key': '제안 페이지 만나기 요청(★1230 C223) = 한줄로 회사가 아닌 제안 받는 곳이 누른 것이라 회사 없음 · 늘 보낸다',
    'utils/team-pitch.ts `watch:team-pitch:${kind}:${d.loginId}:${d.ip}`': '보안 감시(Team 제안 페이지 제한 계정 · 사무실 밖 열람 · 다른 IP 주소 사용 · 사무실 밖 시도 · 저장 복사 시도 되풀이 · ★1216) = 대표 번호로만 · 사내 회사 거름을 타면 안 된다',
    "utils/journey-pretest-notifier.ts 'journey-pretest-snapshot-ddl'": '검사 기록 판 칸(DDL-3) 없음 = 스키마 · 회사 무관(★1102 엔진 재설계)',
    "utils/journey-pause-notice.ts 'journey-pause-notice-ddl'": '여정 멈춤 안내 원장 칸(DDL-1) 없음 = 스키마 · 회사 무관(★1102 핵심 처방 3-5)',
    "utils/journey-anchor-scheduler.ts 'journey-one-shot-legacy-undispatched'": '배포 전환 사이 옛 코드로 켜진 한 번 보내기 수 = 회사 여럿을 센 원인 하나(★1102 E1-2)',
    "utils/journey-anchor-scheduler.ts 'journey-one-shot-lag'": '30분 넘게 못 넣은 한 번 보내기 수 = 원인 하나(★1102 E9 ④)',
    "utils/journey-executor.ts 'journey-executor-lag'": '실행기 밀림 = 플랫폼 처리량 원인 하나(★1102 E9 ①)',
    "utils/journey-step-campaign.ts 'journey-step-campaign-seq-missing'": '단계 캠페인 순번 칸(C96-DDL-1) 없음 = 스키마 · 회사 무관(★1102 묶음 발송 I6)',
    'utils/journey-step-campaign.ts `journey-step-campaign-reopened:${campaignId}`': '여정 밖 코드가 단계 캠페인을 닫았다 = 서버 코드 결함의 신호(뿌리 R96) · 합성 회사에서도 울려야 한다(사내 회사 거름을 타면 측정이 사라진다 · ★1114 C134)',
    'utils/journey-selfcheck.ts `journey-selfcheck:${companyId}:${y.day}`': '합성 회사 여정 자동 판정 = 판정 대상이 사내 합성 회사뿐 · 거름을 타면 경보 0(★1114 C134 S1)',
    'utils/journey-selfcheck-set.ts `journey-set-${kind}:${companyId}:${def.key}:${def.rev}`': '합성 회사 여정 세트 워커 = 대상이 사내 합성 회사뿐 · 글이 검사에 걸림 · 검증 횟수를 다 씀 = 코드를 고쳐야 풀리는 신호 · 거름을 타면 경보 0(★1115 C134 S3)',
    "utils/journey-trigger-watcher.ts 'journey-watcher-budget'": '진입 감시 회차 예산 초과 = 플랫폼 원인 하나(★1102 E9 ②)',
    "utils/spam-test-queue.ts 'spam-queue-lag'": '스팸 검사 줄 밀림 = 시험 폰 · 큐 원인 하나(★1102 E9 ③)',
    'utils/spam-fix/fix-run.ts `spam-fix-cap:${i.owner}:${kstDateTag(new Date())}`': '스팸 문안 고치기 전체 하루 상한 = 여러 회사 일감을 센 상한 하나(★1222 C202 §4-4 · 회사 무관)',
    "utils/direct-send-worker.ts 'direct-send-queue-lag'": '대량 직접발송 줄 밀림 = 워커 처리량 원인 하나(★1102 §16 G3)',
    "utils/operator-lag.ts 'operator-send-lag'": '자동마케팅 발송 패스 밀림 = 패스 처리량 원인 하나(★1102 §16 G3)',
    "utils/operator-lag.ts 'operator-generate-lag'": '자동마케팅 제안 생성 밀림 = 생성 처리량 원인 하나(★1102 §16 G3)',
  };
  it('sendSystemAlert 에 companyId: null 을 싣는 자리 = 목록과 같다', () => {
    const found: string[] = [];
    for (const f of sourceFiles(BE, /\.ts$/)) {
      const src = be(f);
      if (!src.includes('sendSystemAlert(')) continue;
      const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true);
      const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n) && n.expression.getText(sf) === 'sendSystemAlert' && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) {
          const props = n.arguments[0].properties.filter(ts.isPropertyAssignment);
          const co = props.find((p) => p.name.getText(sf) === 'companyId');
          if (co && co.initializer.kind === ts.SyntaxKind.NullKeyword) {
            const dk = n.arguments[0].properties.find((p) => p.name?.getText(sf) === 'dedupKey');
            found.push(`${f} ${!dk ? '(dedupKey 없음)' : ts.isPropertyAssignment(dk) ? dk.initializer.getText(sf) : dk.getText(sf)}`);
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(found.sort()).toEqual(Object.keys(NULL_OK).sort());
    for (const [k, why] of Object.entries(NULL_OK)) expect(why.length, k).toBeGreaterThan(5);
  });
  it('래퍼를 건너서도 같다 — 회사를 매개변수로 받아 경보에 싣는 함수(여러 단계)를 부르는 곳의 회사 인자 null = 이유 있는 목록(Codex R2)', () => {
    // 래퍼 = 경보(또는 래퍼) 호출의 회사 식이 둘러싼 함수의 매개변수에서 온 함수 · 고정점까지 넓힌다 · 회사 인자 = 그 자리(객체면 그 칸)
    const WRAPPER_NULL_OK: Record<string, string> = {
      'utils/inicis-client.ts alertNetCancelFail': '요청이 보낸 망취소 주소가 이니시스 밖 = 변조 신호 = 보안 경보처럼 늘 보낸다',
      'utils/system-alert.ts send': '모아 보내기 한 통 = 여러 회사 항목을 한 통에 · 사내 회사 거름은 항목을 넣을 때 이미 했다(경보 CT 상태 칸 send · 설계 §16-6 · §17)',
    };
    type W = { idx: number; key: string | null };
    const wrappers = new Map<string, W>([['sendSystemAlert', { idx: 0, key: 'companyId' }], ['reportCreditMiss', { idx: 0, key: 'companyId' }]]);   // ★ 1102 reportCreditMiss = 모아 보내기(alertPassFailures)로 간다 · 회사 칸은 그대로 받는 경보 입구
    const files = sourceFiles(BE, /\.ts$/).map((f) => ({ f, sf: ts.createSourceFile(f, be(f), ts.ScriptTarget.Latest, true) }));
    const rootOf = (e: ts.Expression): { id: string; prop: string | null } | null => {
      let prop: string | null = null;
      while (ts.isPropertyAccessExpression(e) || ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e)) {
        if (ts.isPropertyAccessExpression(e)) prop = e.name.text;
        e = e.expression;
      }
      return ts.isIdentifier(e) ? { id: e.text, prop } : null;
    };
    const companyArg = (call: ts.CallExpression, w: W, sf: ts.SourceFile): ts.Expression | null => {
      const a = call.arguments[w.idx];
      if (!a) return null;
      if (!w.key) return a;
      if (!ts.isObjectLiteralExpression(a)) return null;
      const p = a.properties.find((x) => x.name?.getText(sf) === w.key);
      if (!p) return null;
      return ts.isShorthandPropertyAssignment(p) ? p.name : ts.isPropertyAssignment(p) ? p.initializer : null;
    };
    const fnName = (fn: ts.SignatureDeclaration): string | null =>
      fn.name ? fn.name.getText() : ts.isVariableDeclaration(fn.parent) ? fn.parent.name.getText() : null;
    const nullAt: string[] = [];   // 마지막 한 바퀴(고정점 뒤)에서만 센다 · 같은 파일 같은 래퍼의 두 번째 null 도 따로 잡힌다
    for (let changed = true, last = false; changed || !last; ) {
      last = !changed;
      changed = false;
      for (const { f, sf } of files) {
        const visit = (n: ts.Node): void => {
          // 의존성 주입 = 래퍼를 객체 칸에 담으면 그 칸 이름도 래퍼(deps.deleteWithRetry = deleteLineDraftWithRetry)
          if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.initializer) && wrappers.has(n.initializer.text) && !wrappers.has(n.name.getText(sf))) {
            wrappers.set(n.name.getText(sf), wrappers.get(n.initializer.text)!);
            changed = true;
          }
          if (ts.isCallExpression(n)) {
            const name = n.expression.getText(sf).split('.').pop()!;
            const w = wrappers.get(name);
            const arg = w ? companyArg(n, w, sf) : null;
            if (last && w && arg && name !== 'sendSystemAlert' && arg.kind === ts.SyntaxKind.NullKeyword) nullAt.push(`${f} ${name}`);
            const r = arg ? rootOf(arg) : null;
            for (let fn: ts.Node | undefined = n.parent; r && fn; fn = fn.parent) {
              if (!ts.isFunctionLike(fn)) continue;
              const idx = fn.parameters.findIndex((x) => x.name.getText(sf) === r.id);
              if (idx < 0) continue;
              const nm = fnName(fn);
              if (nm && !wrappers.has(nm)) { wrappers.set(nm, { idx, key: r.prop }); changed = true; }
              break;
            }
          }
          ts.forEachChild(n, visit);
        };
        visit(sf);
      }
    }
    expect(wrappers.size).toBeGreaterThan(15);
    expect(wrappers.has('reportCreditMiss') && wrappers.has('deleteLineDraftWithRetry')).toBe(true);
    expect(nullAt.sort()).toEqual(Object.keys(WRAPPER_NULL_OK).sort());
  });
});

describe('R14 넓힘(1102 설계 docs/2026-11-01-credit-control-tower-design.md §17) 한 번뿐인 사건 경보 = 경보 CT 항목 키 · 상수 키 경보 = 이어지는 상태만', () => {
  // 상수 키(글자 · 식 없는 템플릿)로 sendSystemAlert = 쿨다운 안의 다른 사건을 삼킨다 → 남아 있어 다시 감지되는 상태일 때만 쓴다(이유 표).
  // 감지 뒤 닫히는 사건 = alertPassFailures · persistPassFailures 의 항목 키(못 보낸 항목 = PG 원장 · 닫기 = 원장 기록 참일 때만).
  // 단위 키(메일함 · 회사 · 여정)는 기계로 못 가른다 = 대장 R14 점검표(설계 §17-1 세 질문 · 구조체크 · Codex 요청문 ④).
  const STATE_KEYS: Record<string, string> = {
    "utils/inapp-bake.ts 'inapp-bake:chrome'": '★C116 크롬이 안 뜨는 동안 이어지는 상태(굽기 요청마다 다시 실패) · 6시간 쿨다운 안에서 한 번',
    "utils/agency-send-mail-worker.ts 'agency-mail-login-fail'": '메일함 로그인 실패 = 고칠 때까지 매 틱 다시',
    "utils/agency-send-mail-worker.ts 'agency-mail-poll-fail'": '메일함 폴링 실패 = 고칠 때까지 매 틱 다시',
    "utils/viral-mail.ts 'viral-mail-login-fail'": '★1207 §26-9 누리 메일함 로그인 실패 = 받기를 멈춘 상태가 사람이 풀 때까지 이어짐',
    "utils/viral-mail.ts 'viral-mail-poll-fail'": '★1207 §26-9 누리 메일 받기 실패 = 고칠 때까지 매 틱 다시',
    "utils/alimtalk-jobs.ts 'kakao-category-unknown'": '★1206 §26-3 J-1 사전에 없는 코드 = 사전에 넣을 때까지 동기화마다 다시',
    "utils/cafe24-client.ts 'cafe24-api-version-rejected'": '고정한 API 판 거절 = 모든 호출이 다시 실패',
    "utils/cdp-webhook-retry-worker.ts 'cdp-webhook-exhausted'": '하루 창 집계(24시간) > 쿨다운(12시간) = 쿨다운 안 사건도 다음 경보 수에 다시',
    "utils/cdp-webhook-retry-worker.ts 'cdp-webhook-backlog'": '적체 수 = 남아 있는 동안 다시',
    "utils/cdp-profile-recompute-worker.ts 'customer-age-stale'": '틀린 나이가 남은 고객 수 = 0 이 될 때까지 주기마다 다시(★0102 C229)',
    "utils/direct-send-worker.ts 'direct-load-hold-manual'": '사람 확인 표식 수 = 남아 있는 동안 다시(1110 설계 §3-5 · 준비분 잔존 감시와 같은 꼴)',
    "utils/direct-send-worker.ts 'direct-preparing-stale'": '차감 중간 잔존 수 = 남아 있는 동안 다시(0731 10R 설계)',
    "utils/gateway-template-mapping-worker.ts 'gtm-auth-error'": '게이트웨이 인증 실패 = 모든 호출이 다시 실패',
    "utils/gateway-template-mapping-worker.ts 'gtm-drift'": '대조 드리프트 수 = 남아 있는 동안 다시',
    "utils/journey-anchor-scheduler.ts 'journey-one-shot-lag'": '넣지 못한 한 번 보내기 수 = 남아 있는 동안 다시',
    "utils/journey-anchor-scheduler.ts 'journey-one-shot-legacy-undispatched'": '옛 코드로 켜진 한 번 보내기 수 = 남아 있는 동안 다시',
    "utils/journey-executor.ts 'journey-executor-lag'": '실행기 밀림 = 남아 있는 동안 다시',
    "utils/journey-step-campaign.ts 'journey-step-campaign-seq-missing'": '순번 칸 없음 = DDL 전까지 다시(★1102 묶음 발송 I6)',
    "utils/direct-send-worker.ts 'direct-send-queue-lag'": '직접발송 줄 밀림 수 = 남아 있는 동안 다시(★1102 §16 G3)',
    "utils/operator-lag.ts 'operator-send-lag'": '자동마케팅 발송 밀림 수 = 남아 있는 동안 다시(★1102 §16 G3)',
    "utils/operator-lag.ts 'operator-generate-lag'": '자동마케팅 생성 밀림 수 = 남아 있는 동안 다시(★1102 §16 G3)',
    "utils/journey-pretest-notifier.ts 'journey-pretest-snapshot-ddl'": '검사 기록 판 칸 없음 = DDL 전까지 다시',
    "utils/journey-pause-notice.ts 'journey-pause-notice-ddl'": '멈춤 안내 원장 칸 없음 = DDL 전까지 다시',
    "utils/journey-pretest-notifier.ts 'journey-pretest-new-copy-late'": '판마다 담당자 안내 원장이 맡음 · 경보 = 원인 신호(질문 3)',
    "utils/journey-trigger-watcher.ts 'journey-watcher-budget'": '진입 감시 예산 초과 = 이어지는 동안 다시',
    "utils/kakao-template-sync.ts 'kakao-template-list-cap'": '목록 상한 = 넘는 동안 매 동기화 다시',
    "utils/pay-ingest-monitor.ts 'pay-db:unreachable'": '통계DB 연결 불가 = 이어지는 동안 다시',
    "utils/pay-ingest-monitor.ts 'pay-db:aborted-spike'": '인증 실패 급증 = 이어지는 동안 다시',
    "utils/pay-ingest-monitor.ts 'pay-db:ingest-stall'": '적재 정체 = 이어지는 동안 다시',
    "utils/retention-sweeper.ts 'retention-pdf-delete-fail'": '지우지 못한 줄은 남아 다음 날 다시',
    "utils/spam-test-queue.ts 'spam-queue-lag'": '검사 줄 밀림 = 이어지는 동안 다시',
    "utils/system-monitor-worker.ts 'queue-abnormal-status'": '깨진 행 수 = 48시간 닫기 전까지 다시',
    "utils/system-alert.ts 'system-alert-pending-ddl'": '경보 원장 표 없음 = DDL 전까지 다시',
    "utils/system-alert.ts 'alert-digest-ddl'": '아침 묶음 표 없음 = DDL 전까지 정보성 경보마다 다시(★1217)',
  };
  it('상수 키 sendSystemAlert 자리 = 이어지는 상태 표와 같다(새 자리 · 낡은 줄 = 실패)', () => {
    const found: string[] = [];
    for (const f of sourceFiles(BE, /\.ts$/)) {
      const src = be(f);
      if (!src.includes('sendSystemAlert(')) continue;
      const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true);
      const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n) && n.expression.getText(sf) === 'sendSystemAlert' && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) {
          const dk = n.arguments[0].properties.find((p) => p.name?.getText(sf) === 'dedupKey');
          if (dk && ts.isPropertyAssignment(dk) && (ts.isStringLiteral(dk.initializer) || ts.isNoSubstitutionTemplateLiteral(dk.initializer))) {
            found.push(`${f} '${dk.initializer.text}'`);
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(found.length).toBeGreaterThan(15);   // 뽑기가 죽지 않았다
    expect(found.sort()).toEqual(Object.keys(STATE_KEYS).sort());
    for (const [k, why] of Object.entries(STATE_KEYS)) expect(why.length, k).toBeGreaterThan(5);
  });
});

describe('R25 넓힘(1102 설계 §17-5) 경보 CT 명세(pass · failures)의 회사 null = 이유 있는 목록 — 사건을 옮겨도 사내 회사 거름 보장은 그대로', () => {
  // 명세 = pass(글자) · failures 를 가진 객체 리터럴(alertPassFailures · persistPassFailures · queuePassFailures 에 넘긴다) · 그 안 companyId: null 자리 = 이름마다
  const PASS_NULL_OK: Record<string, string> = {
    'utils/agency-send-mail-worker.ts agency-mail-unknown-sender': '미등록 발신자 · 회사 없음',
    'utils/agency-send-mail-worker.ts agency-mail-claim-exhausted': '선점 단계 · 발신자 판정 전 · 회사 없음',
    'utils/agency-send-worker.ts agency-dispatch-stuck': '처리기 건강(붙잡힌 연결 · 재시작 필요) · 회사 무관',
    'utils/expired-pending-sweeper.ts queue-abnormal-status-closed': '발송 대기열 상태값 이상 = 서버 · 커널 · 회사 무관',
    'utils/queue-scan-guard.ts queue-scan-guard': '큐 표를 좁히지 않는 SQL 모양(실행 함수 · 서버 코드 · C131 R94) = 회사 무관',
    'utils/retention-sweeper.ts retention-pdf-outside': '보관 폴더 밖 경로 = 저장소 · 여러 회사 작업',
  };
  it('명세 안 companyId: null 자리 = 목록과 같다 · 명세 뽑기가 살아 있다', () => {
    const found = new Set<string>();
    let specs = 0;
    for (const f of sourceFiles(BE, /\.ts$/)) {
      const src = be(f);
      if (!/failures/.test(src)) continue;
      const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true);
      const visit = (n: ts.Node): void => {
        if (ts.isObjectLiteralExpression(n)) {
          const pass = n.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === 'pass');
          const hasFailures = n.properties.some((p) => p.name?.getText(sf) === 'failures');
          if (pass && ts.isPropertyAssignment(pass) && ts.isStringLiteral(pass.initializer) && hasFailures) {
            specs += 1;
            const scan = (m: ts.Node): void => {
              if (ts.isPropertyAssignment(m) && m.name.getText(sf) === 'companyId' && m.initializer.kind === ts.SyntaxKind.NullKeyword) found.add(`${f} ${pass.initializer.getText(sf).slice(1, -1)}`);
              ts.forEachChild(m, scan);
            };
            scan(n);
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    expect(specs).toBeGreaterThan(8);
    expect([...found].sort()).toEqual(Object.keys(PASS_NULL_OK).sort());
    for (const [k, why] of Object.entries(PASS_NULL_OK)) expect(why.length, k).toBeGreaterThan(5);
  });
});

describe('R26(1028) DB 를 여는 운영 스크립트 = 성공해도 스스로 끝난다(B-1028-4 · MySQL 풀이 남아 멈춤)', () => {
  it('scripts/*.ts 중 config/database 에 (건너서라도) 닿는 것 전수 = 성공 길에 process.exit', () => {
    const SCRIPTS = join(BE, '..', 'scripts');
    const reachesDb = (start: string): boolean => {
      const seen = new Set<string>();
      const stack = [start];
      while (stack.length) {
        const p = stack.pop()!;
        if (seen.has(p)) continue;
        seen.add(p);
        if (/[\\/]config[\\/]database\.ts$/.test(p)) return true;
        let src: string;
        try { src = read(p); } catch { continue; }
        for (const m of stripComments(src).matchAll(/^import\s+(?!type\b)[^;]*?from\s+'(\.{1,2}\/[^']+)'/gm)) {
          const base = join(p, '..', m[1]);
          for (const c of [`${base}.ts`, join(base, 'index.ts')]) stack.push(c);
        }
      }
      return false;
    };
    const dbScripts = readdirSync(SCRIPTS).filter((f) => f.endsWith('.ts') && reachesDb(join(SCRIPTS, f)));
    expect(dbScripts.length).toBeGreaterThan(5);
    const noExit = dbScripts.filter((f) => !/process\.exit\((0|code|fail === 0 \? 0 : 1)\)/.test(stripComments(read(join(SCRIPTS, f)))));
    expect(noExit).toEqual([]);
  });
});

describe('R27(1029) 창 안에서 여는 창 = 부모 창보다 위 — 고정 창 컴포넌트가 여는 자식의 JourneyModalShell 겹침 순서', () => {
  it('*Modal.tsx 의 고정 덮개(fixed inset-0 z-N) 안 자식 컴포넌트가 여는 JourneyModalShell = z 가 N 보다 크다(기본 60 · 상수도 풀어 읽음)', () => {
    const files = sourceFiles(FE, /\.tsx$/);
    const zOf = (cls: string): number | null => { const m = /z-\[(\d+)\]/.exec(cls) || /\bz-(\d+)\b/.exec(cls); return m ? Number(m[1]) : null; };
    const low: string[] = [];
    let parents = 0;
    for (const f of files.filter((x) => /Modal\.tsx$/.test(x))) {
      const src = read(join(FE, f));
      const outer = [...src.matchAll(/fixed inset-0[^"'`]*?z-\[?(\d+)\]?/g)].map((m) => Number(m[1]));
      if (!outer.length) continue;
      const parentZ = Math.max(...outer);
      for (const m of src.matchAll(/^import\s+\w+[^;]*from\s+'(\.{1,2}\/[^']+)'/gm)) {
        const base = join(FE, f, '..', m[1]).replace(/\\/g, '/');
        const child = files.find((x) => join(FE, x).replace(/\\/g, '/') === `${base}.tsx`);
        if (!child) continue;
        const csrc = read(join(FE, child));
        for (const tag of csrc.matchAll(/<JourneyModalShell\b[^>]*>/g)) {
          parents += 1;
          const v = /zIndexClassName=(?:"([^"]+)"|'([^']+)'|\{([A-Za-z_]\w*)\})/.exec(tag[0]);
          let cls = 'z-[60]';
          if (v?.[1] || v?.[2]) cls = (v[1] || v[2])!;
          else if (v?.[3]) cls = new RegExp(`const ${v[3]} = '([^']+)'`).exec(csrc)?.[1] ?? '';
          const z = zOf(cls);
          if (z === null || z <= parentZ) low.push(`${f}(z ${parentZ}) → ${child} ${cls || v?.[3]}`);
        }
      }
    }
    expect(parents).toBeGreaterThan(0);
    expect(low).toEqual([]);
  });
});

describe('R28(1029) 인증 없는 내부 입구 = 127.0.0.1 — 서버를 여는 곳(.listen) 전수(싱크에이전트 설치 마법사가 모든 망에 열렸다)', () => {
  const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);
  /** 서버 열기 호출 판정 = 구문 트리 하나(글자 꼴 거름 0 · 주석 · 줄바꿈이 끼거나 app['listen'] 꼴도 같다 · Codex 2R) */
  const isListenCall = (n: ts.Node): n is ts.CallExpression => ts.isCallExpression(n) && (
    (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'listen')
    || (ts.isElementAccessExpression(n.expression) && ts.isStringLiteralLike(n.expression.argumentExpression) && n.expression.argumentExpression.text === 'listen'));
  const hasListenCall = (n: ts.Node): boolean => isListenCall(n) || (ts.forEachChild(n, hasListenCall) ?? false);
  /**
   * 파일 하나의 .listen(포트, 주소, …) 주소 인자 → 글자(못 풀면 null = 열림으로 센다).
   * 주소 = 글자 그대로 · 또는 이름이 **실제로 가리키는 선언**이 const 글자(TypeScript 심벌 · 같은 이름 매개변수 · 안쪽 변수가 가리면 그 선언 · Codex 1R).
   */
  function listenHosts(fileName: string, text: string): Array<string | null> {
    const opts: ts.CompilerOptions = { noLib: true, noResolve: true, target: ts.ScriptTarget.Latest };
    const host = ts.createCompilerHost(opts);
    const base = host.getSourceFile.bind(host);
    host.getSourceFile = (f, lv) => (f === fileName ? ts.createSourceFile(f, text, lv, true) : base(f, lv));
    host.readFile = (f) => (f === fileName ? text : ts.sys.readFile(f));
    host.fileExists = (f) => f === fileName || ts.sys.fileExists(f);
    const program = ts.createProgram([fileName], opts, host);
    const checker = program.getTypeChecker();
    const hostText = (e: ts.Expression | undefined): string | null => {
      if (!e) return null;
      if (ts.isStringLiteralLike(e)) return e.text;
      if (!ts.isIdentifier(e)) return null;
      const d = checker.getSymbolAtLocation(e)?.valueDeclaration;
      return d && ts.isVariableDeclaration(d) && d.initializer && ts.isStringLiteralLike(d.initializer)
        && ts.isVariableDeclarationList(d.parent) && (d.parent.flags & ts.NodeFlags.Const) ? d.initializer.text : null;
    };
    const out: Array<string | null> = [];
    const visit = (n: ts.Node): void => {
      if (isListenCall(n)) out.push(hostText(n.arguments[1]));
      ts.forEachChild(n, visit);
    };
    visit(program.getSourceFile(fileName)!);
    return out;
  }

  it('백엔드 · 싱크에이전트 소스의 X.listen(포트, 주소, …) 둘째 인자 = 루프백 · 아니면 이유 있는 목록', () => {
    const SA = join(BE, '..', '..', '..', 'sync-agent', 'src');
    // 면제 = 인증을 거치는 공개 입구만(내부 입구가 아니다) · 늘리면 그 줄에 이유
    const OPEN_OK: Record<string, string> = {
      'backend/app.ts': '공개 API — 요청마다 인증 · nginx 뒤 · ufw 가 외부 포트를 막는다(내부 입구 아님)',
    };
    const open: string[] = [];
    let calls = 0;
    for (const [tag, root] of [['backend', BE], ['sync-agent', SA]] as const) {
      for (const f of sourceFiles(root, /\.ts$/)) {
        const text = read(join(root, f));
        // 심벌 풀기(프로그램)는 서버 열기 호출이 있는 파일만 — 있는지는 같은 구문 트리 판정으로 본다
        if (!hasListenCall(ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true))) continue;
        for (const h of listenHosts(join(root, f).replace(/\\/g, '/'), text)) {
          calls += 1;
          if (!(h && LOOPBACK.has(h))) open.push(`${tag}/${f}`);
        }
      }
    }
    expect(calls).toBeGreaterThanOrEqual(4);
    expect(open.sort()).toEqual(Object.keys(OPEN_OK).sort());
    for (const [k, why] of Object.entries(OPEN_OK)) expect(why.length, k).toBeGreaterThan(5);
  });

  it('주소 풀기 = 이름이 실제로 가리키는 선언(같은 이름 매개변수 · 안쪽 const 가 가리면 그것 · let = 못 풂)', () => {
    const f = '/virtual/r28-sample.ts';
    expect(listenHosts(f, "const host = '127.0.0.1'; function start(host = '0.0.0.0') { server.listen(9876, host); } start();")).toEqual([null]);
    expect(listenHosts(f, "const h = '127.0.0.1'; { const h = '0.0.0.0'; s.listen(1, h); }")).toEqual(['0.0.0.0']);
    expect(listenHosts(f, "let h = '127.0.0.1'; s.listen(1, h);")).toEqual([null]);
    expect(listenHosts(f, "const HOST = '127.0.0.1'; function go() { app.listen(1, HOST, () => {}); }")).toEqual(['127.0.0.1']);
    expect(listenHosts(f, "app.listen(1, '::1'); app.listen(2); app.listen(3, cfg.host);")).toEqual(['::1', null, null]);
    // 수집 = 주석 · 줄바꿈이 끼거나 속성 꼴도 센다(전수 거름과 같은 판정)
    const odd = "app.listen /* 내부 입구 */ (9876, '0.0.0.0');\nconst HOST = '127.0.0.1';\napp\n  .listen(1, HOST);\napp['listen'](2, '0.0.0.0');";
    expect(hasListenCall(ts.createSourceFile(f, odd, ts.ScriptTarget.Latest, true))).toBe(true);
    expect(listenHosts(f, odd)).toEqual(['0.0.0.0', '127.0.0.1', '0.0.0.0']);
    expect(hasListenCall(ts.createSourceFile(f, "const listen = 1; server.close(); emitter.on('listen', x);", ts.ScriptTarget.Latest, true))).toBe(false);
  });
});

describe('R29(1029) 쓸 수 있는 싱크 자격이 생기는 곳 = 출발지 등록과 한 함수 · 한 트랜잭션(키만 발급하고 등록을 빠뜨리면 출발지 통제가 에이전트를 조용히 막았다)', () => {
  // 알려진 빈칸(대장 R29) = 자사몰 SDK 키(utils/cdp-auth.ts · company_api) · 몰 서버는 호스팅 따라 고정 IP 가 없는 곳이 많아 따로 정한다(설계서 §4 · 추가 과제)
  const ISSUER = 'src/utils/sync-key-issue.ts';   // 이름표 = packages/backend 기준(BE = src)
  /** 면제(이유 줄) — api_key · api_secret_hash 를 쓰는 곳. 늘리면 그 줄에 이유 */
  const EXEMPT: Record<string, string> = {
    'src/utils/company-create.ts': '회사 생성 = 시크릿 원문을 아무 데도 안 내보내 설치에 못 쓰는 키(해시 한 줄에서 사라진다 · 아래 시험)',
    'src/routes/sync.ts': '옛 원문으로 이미 인증한 에이전트의 해시 채우기(api_secret_hash IS NULL 조건 · 새 자격 아님)',
    'scripts/reset-synthetic-test-company.ts': '시험 회사 시크릿 갱신 · 수집 = 서버 안 루프백(출발지 판정 사설 통과)',
    'scripts/setup-demo-company.ts': '시연 회사 시크릿 갱신 · 수집 = 서버 안 루프백(출발지 판정 사설 통과)',
  };
  const ROOTS = [[BE, 'src/'], [join(BE, '..', 'scripts'), 'scripts/']] as const;
  const beRel = (rel: string) => read(join(BE, '..', rel));
  const filesOf = () => ROOTS.flatMap(([root, prefix]) => sourceFiles(root, /\.(ts|js|mjs)$/).map((f) => {
    const raw = read(join(root, f));
    return { rel: prefix + f, raw, src: stripComments(raw) };
  }));
  const CRED_COL = /^(api_key|api_secret_hash|api_secret)$/i;   // 칸 이름 통째 비교 = cdp_api_key 등은 다른 칸
  /**
   * 소스 → 글자 식 전부(구문 트리 · 판정을 소스 글자 꼴에 맡기지 않는다 · Codex 구현 1R).
   *   글자 상수 · 템플릿(`${…}` 자리) 하나 = 한 덩어리 · `+` 로 이어 붙인 식과 배열 `.join(구분자)` 는 접어서 한 덩어리(Codex 구현 2R) ·
   *   글자가 아닌 조각(변수 · 호출)은 `${…}` 자리로 남겨 동적 조립으로 드러나게 한다. 접은 식의 글자 조각은 따로 내지 않는다(같은 SQL 두 번 0).
   */
  function stringLiterals(rel: string, text: string): string[] {
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, /\.ts$/.test(rel) ? ts.ScriptKind.TS : ts.ScriptKind.JS);
    const HOLE = '${…}';
    const isPlus = (n: ts.Node): n is ts.BinaryExpression => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken;
    const isArrayJoin = (n: ts.Node): n is ts.CallExpression => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)
      && n.expression.name.text === 'join' && ts.isArrayLiteralExpression(n.expression.expression);
    const holes: ts.Node[] = [];
    const fold = (n: ts.Node): string => {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
      if (ts.isTemplateExpression(n)) { n.templateSpans.forEach((s) => holes.push(s.expression)); return n.head.text + n.templateSpans.map((s) => HOLE + s.literal.text).join(''); }
      if (ts.isParenthesizedExpression(n)) return fold(n.expression);
      if (isPlus(n)) return fold(n.left) + fold(n.right);
      if (isArrayJoin(n)) {
        const arg = n.arguments[0];
        const sep = arg === undefined ? ',' : (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) ? arg.text : HOLE;
        if (arg && sep === HOLE) holes.push(arg);
        return ((n.expression as ts.PropertyAccessExpression).expression as ts.ArrayLiteralExpression).elements.map(fold).join(sep);
      }
      holes.push(n);
      return HOLE;
    };
    const out: string[] = [];
    const walk = (n: ts.Node): void => {
      const foldable = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n) || isPlus(n) || isArrayJoin(n);
      if (!foldable) { ts.forEachChild(n, walk); return; }
      holes.length = 0;
      const t = fold(n);
      const inner = [...holes];
      if (t.replace(/\$\{…\}/g, '').length > 0) out.push(t);
      inner.forEach(walk);   // 글자가 아닌 조각 안의 글자 식(호출 인자 등)은 따로 본다
    };
    walk(sf);
    return out;
  }
  /** 괄호 · SQL 따옴표 밖의 쉼표로 나눈다 */
  function splitTopLevel(s: string): string[] {
    const parts: string[] = [];
    let depth = 0, inQuote = false, cur = '';
    for (const ch of s) {
      if (ch === "'") inQuote = !inQuote;
      else if (!inQuote && ch === '(') depth++;
      else if (!inQuote && ch === ')') depth--;
      if (!inQuote && depth === 0 && ch === ',') { parts.push(cur); cur = ''; } else cur += ch;
    }
    parts.push(cur);
    return parts;
  }
  /**
   * 파일 하나의 companies 자격 칸 쓰기 = SQL 상수마다(SQL 글자 값은 같은 길이 공백으로 가려 그 안의 쉼표 · 낱말 · 따옴표가 판정을 흔들지 않게)
   *   UPDATE companies SET 절(WHERE · RETURNING · FROM 또는 상수 끝까지)의 대입 + INSERT INTO companies 칸 목록 · 따옴표 칸 이름도 같다.
   *   SET 절이 비었거나 `${…}` 를 품으면 = 동적 SET(칸 이름을 코드가 정한다) → 따로 돌려준다.
   */
  function credWritesIn(rel: string, text: string): { writes: Array<{ file: string; col: string; value: string; sql: string }>; dynamic: string[] } {
    const writes: Array<{ file: string; col: string; value: string; sql: string }> = [];
    const dynamic: string[] = [];
    for (const raw of stringLiterals(rel, text)) {
      const sql = raw.replace(/'(?:[^']|'')*'/g, (m) => `'${' '.repeat(m.length - 2)}'`);
      for (const m of sql.matchAll(/\bUPDATE\s+(?:ONLY\s+)?(?:"?public"?\.)?"?companies"?(?:\s+(?:AS\s+)?(?!SET\b)\w+)?\s+SET\b/gi)) {
        const rest = sql.slice((m.index ?? 0) + m[0].length);
        const end = rest.search(/\b(?:WHERE|RETURNING|FROM)\b/i);
        // 끝(WHERE · RETURNING · FROM)이 이 덩어리 안에 없으면 = 뒤에 무엇이 붙는지 모른다 → 동적(완성 여부를 판정할 수 없는 조립 · Codex 구현 2R)
        if (end < 0) { dynamic.push(raw); continue; }
        const clause = rest.slice(0, end);
        // 칸 이름을 코드가 정하는 자리가 있으면 동적 — 그래도 글자로 적힌 대입은 읽는다(값이 `${…}` 인 옛 원문 칸 쓰기 등)
        if (!clause.trim() || clause.includes('${…}')) dynamic.push(raw);
        for (const seg of splitTopLevel(clause)) {
          const a = /^\s*"?(\w+)"?\s*=\s*([\s\S]*?)\s*$/.exec(seg);
          if (a && CRED_COL.test(a[1])) writes.push({ file: rel, col: a[1].toLowerCase(), value: a[2], sql: raw });
        }
      }
      for (const m of sql.matchAll(/\bINSERT\s+INTO\s+(?:"?public"?\.)?"?companies"?\s*\(([^)]*)\)/gi)) {
        for (const c of m[1].split(',')) {
          const col = c.trim().replace(/"/g, '');
          if (CRED_COL.test(col)) writes.push({ file: rel, col: col.toLowerCase(), value: '(INSERT 칸)', sql: raw });
        }
      }
    }
    return { writes, dynamic };
  }

  it('수집기 반례 — SQL 글자 값 뒤 · 따옴표 칸 이름 · 함수 값 · 동적 SET · 이어 붙인 SQL 을 놓치지 않는다(Codex 구현 1R)', () => {
    const one = (sql: string) => credWritesIn('x.ts', 'q(`' + sql + '`);');
    expect(one("UPDATE companies SET status = 'active', api_key = $1, api_secret_hash = $2 WHERE id = $3").writes.map((w) => w.col)).toEqual(['api_key', 'api_secret_hash']);
    expect(one('UPDATE companies SET "api_key" = $1 WHERE id = $2').writes.map((w) => w.col)).toEqual(['api_key']);
    expect(one("UPDATE companies c SET name = 'a, api_key = b', api_secret = COALESCE($1, NULL) WHERE c.id = $2").writes).toMatchObject([{ col: 'api_secret', value: 'COALESCE($1, NULL)' }]);
    expect(one('UPDATE public.companies SET api_secret = NULL WHERE id = $1').writes).toMatchObject([{ col: 'api_secret', value: 'NULL' }]);
    expect(one('INSERT INTO companies (name, "api_secret") VALUES ($1, $2)').writes.map((w) => w.col)).toEqual(['api_secret']);
    expect(credWritesIn('x.ts', "q(\"UPDATE companies SET api_key = $1 WHERE id = $2\");").writes.map((w) => w.col)).toEqual(['api_key']);
    expect(credWritesIn('x.ts', 'q(`UPDATE companies SET ${sets.join(", ")} WHERE id = $1`);').dynamic).toHaveLength(1);
    expect(credWritesIn('x.ts', "q('UPDATE companies SET ' + cols + ' WHERE id = $1');").dynamic).toHaveLength(1);
    expect(one('SELECT api_key FROM companies WHERE id = $1').writes).toEqual([]);
    expect(one('UPDATE companies SET cdp_api_key = $1 WHERE id = $2').writes).toEqual([]);
    // Codex 구현 2R — 이어 붙임 · 배열 join 은 접어서 읽고, 끝을 모르는 조립은 동적
    expect(credWritesIn('x.ts', "q('UPDATE companies SET status = $1, ' + 'api_key = $2 WHERE id = $3');").writes.map((w) => w.col)).toEqual(['api_key']);
    expect(credWritesIn('x.ts', "q(['UPDATE companies SET status = $1', 'api_key = $2 WHERE id = $3'].join(', '));").writes.map((w) => w.col)).toEqual(['api_key']);
    const headVar = credWritesIn('x.ts', "const h = 'UPDATE companies SET status = $1, '; q(h + 'api_key = $2 WHERE id = $3');");
    expect(headVar.dynamic.length).toBeGreaterThanOrEqual(1);
    expect(credWritesIn('x.ts', "q(`UPDATE companies SET status = $1, ` + `api_key = $2 WHERE id = ${id}`);").writes.map((w) => w.col)).toEqual(['api_key']);
    const holeValue = credWritesIn('x.ts', "q(build('UPDATE companies SET api_secret = ' + v + ' WHERE id = $1'));");
    expect(holeValue.writes).toMatchObject([{ col: 'api_secret', value: '${…}' }]);
    expect(holeValue.dynamic).toHaveLength(1);
  });

  it('자격 칸 쓰기 = 발급 CT · 면제 목록만 · 옛 원문 칸(api_secret)은 NULL 로 비우는 쓰기만 · 동적 SET 파일엔 자격 칸 이름 0', () => {
    const files = filesOf();
    const per = files.map((f) => ({ ...f, ...credWritesIn(f.rel, f.raw) }));
    const w = per.flatMap((f) => f.writes).map((x) => ({ ...x, stmt: x.sql }));
    expect(w.length).toBeGreaterThanOrEqual(6);   // 수집이 죽지 않았다
    const dynFiles = per.filter((f) => f.dynamic.length > 0);
    expect(dynFiles.length).toBeGreaterThanOrEqual(2);   // brand-basic-info · plan-term(수집이 죽지 않았다)
    for (const f of dynFiles) {
      if (f.rel === ISSUER || f.rel in EXEMPT) continue;
      expect(f.src, `동적 SET 파일 ${f.rel} 이 자격 칸 이름을 품음`).not.toMatch(/\b(api_key|api_secret_hash|api_secret)\b/);
    }
    for (const x of w) {
      if (x.col === 'api_secret') {
        expect(x.value.toUpperCase(), `${x.file}: ${x.stmt}`).toBe('NULL');
        continue;
      }
      expect(x.file === ISSUER || x.file in EXEMPT, `${x.file}: ${x.stmt}`).toBe(true);
    }
    expect(w.some((x) => x.file === ISSUER && x.col === 'api_key')).toBe(true);
    for (const [k, why] of Object.entries(EXEMPT)) {
      expect(w.some((x) => x.file === k && x.col !== 'api_secret'), `죽은 면제 ${k}`).toBe(true);
      expect(why.length, k).toBeGreaterThan(10);
    }
    // 해시 채우기 면제 = 조건이 붙은 그 문장뿐 · 회사 생성 면제 = 시크릿 원문이 변수로 남지 않는 그 한 줄
    for (const x of w.filter((y) => y.file === 'src/routes/sync.ts')) {
      expect(x.stmt, x.stmt).toMatch(/WHERE id = \$2 AND api_secret_hash IS NULL/);
    }
    expect(beRel('src/utils/company-create.ts')).toMatch(/const apiSecretHash = hashSecret\(crypto\.randomBytes\(32\)\.toString\('hex'\)\);/);
  });

  it('발급 CT = 키 UPDATE · 이전 발급 회수 · 출발지 등록이 한 withTransaction 안 · IP 는 타입 필수', () => {
    const src = stripComments(beRel(ISSUER));
    const at = src.indexOf('await withTransaction(async (run) => {');
    expect(at).toBeGreaterThan(0);
    const body = src.slice(at, src.indexOf('\n  });', at));
    expect(body).toMatch(/UPDATE companies SET api_key = \$1/);
    expect(body).toMatch(/UPDATE access_origin_allowlist SET is_active = false/);
    expect(body).toMatch(/insertOriginException\(run, \{/);
    expect(src).toMatch(/originIp: unknown;/);
  });

  it('R1 출발지 INSERT = geo-access.ts 한 곳', () => {
    const hits = filesOf().filter((f) => /INSERT\s+INTO\s+access_origin_allowlist/i.test(f.src)).map((f) => f.rel);
    expect(hits).toEqual(['src/utils/geo-access.ts']);
  });
});

// ── R30 칸 관문 · 담당자 안내 = 그 칸 발송에 묶는다(1031 · 설계서 docs/2026-10-31-journey-step-gate-notice-design.md §4) ──
describe('R30(1031) 여정 칸 관문 · 담당자 안내 = 그 칸 발송 사건에 묶는다(앞날 스캔 · 실행 완료에 걸려 바로 칸 · 날짜 기준 · 중간 칸 안내가 빠졌다)', () => {
  const SRC = SERVER_SRC.map((rel) => ({ rel, src: stripComments(be(rel)) }));
  const SENDING_INSERT = /INSERT\s+INTO\s+journey_step_logs[\s\S]{0,400}?'sending'/;
  const PS_STATUS_CMP = /journey_pretest_schedules[\s\S]{0,300}?status\s*(=|IN)\s*\(?'/;
  const NOTIFY_DEFAULT = /(stepOrder|step_order)\s*===\s*1\s*\|\|/;
  it('여정 문자 발송 표식(journey_step_logs · sending INSERT)을 쓰는 파일 = 관문 판정 조각을 부르고 · 같은 함수에서 표식 INSERT 보다 앞', () => {
    const senders = SRC.filter((f) => SENDING_INSERT.test(f.src));
    expect(senders.map((f) => f.rel)).toEqual(['utils/journey-executor.ts']);   // 새 발송 자리가 생기면 여기서 실패 → 그 파일도 관문을 받는다
    for (const f of senders) {
      const ins = f.src.search(SENDING_INSERT);
      const body = f.src.slice(f.src.lastIndexOf('\nasync function ', ins), ins);
      // ★ 2026-11-02 3-18 — 보낼 판 결정 = 표식 선점 문장 안 한 곳(stepSendableSql · 최신 판 = 본문을 읽은 판 · 검사 통과 · 보류 아님 · 확인과 선점 사이 틈 0)
      //   옛 단위마다 보류만 다시 보던 확인은 선점 조건이 덮어 지웠다(같은 판정 두 벌 0 · Codex 설계 2R #1)
      const claim = f.src.slice(f.src.lastIndexOf('WITH att AS (', ins), ins);
      expect(claim).toContain("AND ${stepSendableSql('j.id', '$2::uuid', '$5::uuid')}");
      expect(body).toContain('async function sendUnits(');
      expect(body).not.toMatch(/stepHeldSql\(/);
    }
  });
  it('journey_pretest_schedules 를 읽는 SELECT · EXISTS = 판정 주인(notifier) 한 파일 · 상태 직접 비교 = 그 파일 밖 0 · 조각을 부르는 파일 = 실행기 · notifier', () => {
    expect(SRC.filter((f) => /(SELECT|EXISTS)[\s\S]{0,300}?FROM\s+journey_pretest_schedules/.test(f.src)).map((f) => f.rel)).toEqual(['utils/journey-pretest-notifier.ts']);
    expect(SRC.filter((f) => f.rel !== 'utils/journey-pretest-notifier.ts' && PS_STATUS_CMP.test(f.src)).map((f) => f.rel)).toEqual([]);
    // ★ 2026-11-02 설계서 3-9 — 보류 칸만 켜진 여정 A/B 고치기(bandit-optimizer · 잠금 안 판정)
    expect(SRC.filter((f) => /\bstepHeldSql\(/.test(f.src)).map((f) => f.rel).sort()).toEqual(['utils/bandit-optimizer.ts', 'utils/journey-executor.ts', 'utils/journey-pretest-notifier.ts']);
    expect(SRC.filter((f) => /\bstepSendableSql\(/.test(f.src)).map((f) => f.rel).sort()).toEqual(['utils/journey-executor.ts', 'utils/journey-pretest-notifier.ts']);
  });
  it('칸 결과 안내 후보 = 칸 · 날짜 단계 캠페인(실행 완료로 고르지 않는다) · result_notified_at 쓰기 = 플래너 월간 표만(면제 · 다른 표 · 월간 1회 멱등)', () => {
    const r = stripComments(be('utils/journey-result-notice.ts'));
    expect(r).toMatch(/FROM journey_step_campaigns jsc/);
    expect(r).not.toMatch(/status\s*=\s*'completed'/);
    expect(SRC.filter((f) => /result_notified_at\s*=\s*(NOW|NULL)/.test(f.src)).map((f) => f.rel)).toEqual(['utils/planner-report.ts']);
  });
  it('알림 기본값 계산(첫 칸 OR 꼴) = journey-step-notify 밖 0(서버 · 화면)', () => {
    expect(SRC.filter((f) => NOTIFY_DEFAULT.test(f.src)).map((f) => f.rel)).toEqual([]);
    expect(sourceFiles(FE, /\.tsx?$/).filter((rel) => NOTIFY_DEFAULT.test(stripComments(read(join(FE, rel)))))).toEqual([]);
  });
  it('반례 = 각 판정이 실제로 잡는다', () => {
    const fake = "async function x() { const q = `INSERT INTO journey_step_logs (id, status) VALUES (gen_random_uuid(), 'sending')`; }";
    expect(SENDING_INSERT.test(fake)).toBe(true);
    expect(/pretestDoneSql\(/.test(fake)).toBe(false);
    expect(PS_STATUS_CMP.test("SELECT 1 FROM journey_pretest_schedules ps WHERE ps.status = 'notified'")).toBe(true);
    expect(PS_STATUS_CMP.test("AND ps.status IN ('notified', 'cancelled')".replace('AND', 'FROM journey_pretest_schedules ps WHERE'))).toBe(true);
    expect(NOTIFY_DEFAULT.test('const on = stepOrder === 1 || stepOrder === totalSteps;')).toBe(true);
    expect(/result_notified_at\s*=\s*(NOW|NULL)/.test('UPDATE journey_executions SET result_notified_at = NOW() WHERE id = ANY($1)')).toBe(true);
  });
});

// ── R16 넓힘(1031 · 접수 cmvujgxpe) — 추천 타겟 리스트 조건 칸 · 여정 대상 날짜 칸 = 글자 ──
describe('R16 넓힘(1031) — 화면 명단으로 가는 FIELD_MAP 날짜 칸은 글자로 읽는다', () => {
  it('FIELD_MAP 에서 뽑은 date 칸마다 조건 칸 조각 = ::text', async () => {
    const { FIELD_MAP } = await import('../standard-field-map');
    const { resolveConditionColumns } = await import('../operator-recipients');
    const dateCols = FIELD_MAP.filter((f) => f.dataType === 'date' && f.storageType === 'column');
    expect(dateCols.map((f) => f.fieldKey)).toEqual(expect.arrayContaining(['birth_date', 'recent_purchase_date']));
    const cols = resolveConditionColumns(Object.fromEntries(dateCols.map((f) => [f.fieldKey, { operator: 'gte', value: '2026-01-01' }])), FIELD_MAP);
    expect(cols.filter((c) => !c.select.endsWith(`::text AS ${c.key}`)).map((c) => c.select)).toEqual([]);
    expect(cols).toHaveLength(dateCols.length);
  });
  it('여정 대상 명단 = 날짜 칸을 Date 로 감싸 표시하지 않는다', () => {
    const ai = stripComments(be('routes/ai.ts'));
    expect(ai).toContain('recent_purchase_date::text AS recent_purchase_date');
    expect(ai).not.toMatch(/new Date\(r\.(birth_date|recent_purchase_date)\)\.toLocale/);
  });
});

// ── R31(1031 · 접수 cmvuih2n) — 받는 사람 불러오기가 지금 명단을 말없이 바꿈 ──
describe('R31 받는 사람 불러오기 = 지금 명단에 더한다 · 중복 규칙 = 여는 창의 직접입력 규칙', () => {
  const hosts = sourceFiles(FE, /\.tsx$/).filter((f) => /<AddressBookModal\b/.test(stripComments(read(join(FE, f)))));
  it('주소록 창을 여는 곳을 뽑았다', () => {
    expect(hosts).toEqual(expect.arrayContaining(['pages/Dashboard.tsx', 'components/AlimtalkSendModal.tsx']));
  });
  it('여는 곳마다: 그 파일 붙여넣기가 [중복제거] 토글로 planAppend 하면 dedupOnAdd={dedupEnabled} · 아니면 넘기지 않는다', () => {
    const bad: string[] = [];
    for (const f of hosts) {
      const src = stripComments(read(join(FE, f)));
      const togglePaste = /planAppend\([^;]*\bdedupEnabled\)/.test(src);
      const passes = /dedupOnAdd=\{dedupEnabled\}/.test(src);
      const passesAny = /\bdedupOnAdd=/.test(src);
      if (togglePaste && !passes) bad.push(`${f} 토글 규칙인데 dedupOnAdd 없음`);
      if (!togglePaste && passesAny) bad.push(`${f} 토글 규칙이 아닌데 dedupOnAdd`);
    }
    expect(bad).toEqual([]);
  });
  it('주소록 창 안 명단 쓰기 = 한 곳 · 갱신 함수(appendUpdater · 그 순간 prev 로 판정) · 바꾸기 0', () => {
    const src = stripComments(read(join(FE, 'components/AddressBookModal.tsx')));
    const writes = src.split('\n').filter((l) => /setDirectRecipients\(/.test(l));
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatch(/setDirectRecipients\(appendUpdater\(/);
    expect(src).not.toMatch(/flushSync/);
    const ct = stripComments(read(join(FE, 'utils/recipient-paste.ts')));
    expect(ct).toMatch(/return \(prev\) => \{\s*const plan = planAppendBy\(rows, prev\.map\(phoneOf\), dedup, phoneOf\);\s*onPlan\(plan\);/);
  });
});

// ── R32(1031 · AI 오퍼레이터 되묻기 답 링크) — 사람이 정한 링크가 결과에 들어갔는지 판정하는 자리가 없음 ──
const R32_EXIT_EXEMPT: Record<string, string> = {
  'utils/one-line-ct/order.ts': '한 줄 단계 창(DM · 이메일 · 인앱) = 링크의 진실이 구조 칸(사람 확인 단계 link · event_page · link_default · 버튼 url) · 꼴 칸 링크 답은 말투 문구 지시로만 간다(설계서 docs/2026-10-31-ai-line-answer-link-design.md §6)',
};
describe('R32 사람이 정한 링크(once)는 생성 출구에서 결과에 꼭 있다 · 링크 토큰은 출구 거름을 지나간다', () => {
  const files = sourceFiles(BE, /\.ts$/);
  const src = (f: string) => stripComments(be(f));
  const producers = files.filter((f) => /\bformDecision:/.test(src(f)));
  const ctxProducers = files.filter((f) => /\brunWithVoiceForm\(/.test(src(f)) && f !== 'utils/voice-form-slots.ts');
  it('사람 링크 결정을 받는 생산자를 뽑았다(composeVoicePrompt 에 formDecision · 요리 문맥 runWithVoiceForm)', () => {
    expect(producers).toEqual(expect.arrayContaining(['services/ai.ts', 'utils/journey-ai-generator.ts']));
    expect(ctxProducers).toEqual(expect.arrayContaining(['utils/one-line-ct/order.ts']));
  });
  it('생산자마다: 출구가 ensureOnceLink 를 지나거나 onceLink 를 출구 CT(applyCopyExitGuards)에 넘긴다 · 면제는 이유 줄', () => {
    const bad: string[] = [];
    for (const f of [...producers, ...ctxProducers]) {
      if (R32_EXIT_EXEMPT[f]) continue;
      const s = src(f);
      const direct = /\bensureOnceLink\(/.test(s);
      const viaExit = /\bapplyCopyExitGuards\(/.test(s) && /\bonceLink\b/.test(s);
      if (!direct && !viaExit) bad.push(f);
    }
    expect(bad).toEqual([]);
    for (const [f, why] of Object.entries(R32_EXIT_EXEMPT)) expect(why.length, f).toBeGreaterThan(20);
  });
  it('출구 CT: 링크 토큰 감춤 = 맨 앞 · 되돌림 = 생략 줄 지움 직전 · once = ensureOnceLink · 미등록 라벨 = 재생성 조건(마지막 판정에 OR)', () => {
    const s = src('utils/copy-exit-guards.ts');
    const body = s.slice(s.indexOf('export function applyCopyExitGuards('));
    const iMask = body.indexOf('protectLinkTokens(');
    const iFirstGuard = body.indexOf('광고');   // 첫 문안 거름 = (광고) 지움(주석은 걷었다)
    const iRestore = body.indexOf('linkMask.restore(');
    const iOmit = body.indexOf('stripLinkLines(');
    const iEnsure = body.indexOf('ensureOnceLink(');
    const iApply = body.indexOf('applyBrandLinkTokens(');
    expect(iMask).toBeGreaterThan(0);
    expect(iMask).toBeLessThan(iFirstGuard);
    expect(iRestore).toBeLessThan(iOmit);
    expect(body).toMatch(/msgField = linkMask\.restore\(msgField\);\s*if \(ctx\.linkOmit\) msgField = stripLinkLines\(msgField\);/);
    expect(iEnsure).toBeGreaterThan(iOmit);
    expect(iEnsure).toBeLessThan(iApply);
    expect(body).toMatch(/flags\.placeholderLeft = [^;]*linkApplied\.unresolvedCount > 0;/);
  });
});

// ── R33 혜택 판정 = 값 · 종류 짝 한 벌 · 글자 대조는 AI 영업 전용(★ 2026-11-01 여정 재발 방지 설계 §2 B1-1) ──
//   옛: 판정이 두 벌(글자 대조 stripUnauthorizedBenefits · 값 대조 find/replace)이라 여정은 사람이 적은 「10% 할인쿠폰」을
//   「10% 할인 쿠폰」으로 쓴 문장도 자리표시로 바꿨다(1101 Harold 「혜택을 넣었는데 직접 넣으라고 나온다」).
//   대상은 소스에서 기계로 뽑는다 · 변환 표는 손 예시가 아니라 근거마다 같은 변환을 돌린다(양방향).
const R33_SPAN_PARSER_ALLOWED: Record<string, string> = {
  'utils/copy-benefit-detector.ts': '판정 본체(값 · 종류 짝 · 근거 지우기 withoutBenefitSpans)',
  'utils/sales-outreach-copy-guard.ts': 'AI 영업 전용 · 허가 인용문 글자 그대로(LESSONS 1018 R1) · 영업 파일만 부른다',
  'utils/sns-caption-ai.ts': '혜택 자리를 SNS 가림 · 맞춤법 보호 구간으로만 쓴다(판정은 replaceInventedBenefits · findInventedBenefits)',
  'utils/spell-check.ts': '맞춤법 교정이 혜택 글자를 한 자도 바꾸지 않았는가(글자 불변 검사 · 혜택 판정 아님)',
  'utils/sms-spell-check.ts': '맞춤법 검사에서 혜택 자리를 건너뛰는 보호 구간',
  'utils/sns-spell-check.ts': '맞춤법 검사에서 혜택 자리를 건너뛰는 보호 구간',
};
describe('R33 혜택 판정 = 값 · 종류 짝 한 벌 · 글자 대조는 AI 영업 전용', () => {
  const files = sourceFiles(BE, /\.ts$/);
  it('옛 이름 stripUnauthorizedBenefits 가 저장소(소스 · 주석 포함)에 0', () => {
    expect(files.filter((f) => be(f).includes('stripUnauthorizedBenefits'))).toEqual([]);
  });
  it('영업 전용 글자 대조는 영업 파일에서만 부른다', () => {
    const callers = files.filter((f) => /\bstripUnlicensedQuoteBenefits\(/.test(stripComments(be(f))));
    expect(callers.length).toBeGreaterThanOrEqual(3);
    expect(callers.filter((f) => !/^utils\/sales-outreach-/.test(f))).toEqual([]);
  });
  it('혜택 덩어리 파서(findBenefitSpans)를 부르는 파일 = 이유 있는 자리뿐(새 판정 벌 0 · 래칫)', () => {
    const users = files.filter((f) => /\bfindBenefitSpans\(/.test(stripComments(be(f))));
    expect(users.filter((f) => !(f in R33_SPAN_PARSER_ALLOWED))).toEqual([]);
    expect(Object.keys(R33_SPAN_PARSER_ALLOWED).filter((f) => !users.includes(f)), '낡은 허용').toEqual([]);
    for (const [f, why] of Object.entries(R33_SPAN_PARSER_ALLOWED)) expect(why.length, f).toBeGreaterThan(12);
  });

  // 양방향 변환 표 — 근거 혜택마다 같은 변환을 돌린다(손으로 고른 통과 예시가 아니다)
  const LIVE_RULES: Array<[string, (v: string, k: string, extra: string) => string]> = [
    ['그대로', (v, k, e) => `${v} ${k}${e}`],
    ['공백 넣기', (v, k, e) => `${v} ${k} ${e}`.trim()],
    ['공백 빼기 · 붙여 쓰기', (v, k, e) => `${v}${k}${e}`],
    ['뒤 낱말 생략', (v, k) => `${v} ${k}`],
    ['어순 바꿈', (v, k) => `${k} ${v}`],
    ['사이 말 끼움', (v, k) => `최대 ${v}까지 ${k}`],
    ['조사 붙임', (v, k) => `${v}나 ${k}`],
  ];
  const GROUNDS: Array<{ ground: string; v: string; k: string; extra: string }> = [
    { ground: '첫 구매 10% 할인쿠폰', v: '10%', k: '할인', extra: '쿠폰' },
    { ground: '회원 가입하면 5,000원 적립', v: '5,000원', k: '적립', extra: '' },
    { ground: '오늘만 30% 세일', v: '30%', k: '할인', extra: '' },
  ];
  it.each(GROUNDS.flatMap((g) => LIVE_RULES.map(([name, f]) => [g.ground, name, f(g.v, g.k, g.extra)] as const)))(
    '산다 · 근거 「%s」 · %s → 「%s」', (ground, _rule, out) => {
      expect(findInventedBenefits(`이번 주 ${out} 드려요`, ground)).toEqual([]);
      expect(replaceInventedBenefits(`이번 주 ${out} 드려요`, ground)).not.toContain(BENEFIT_PLACEHOLDER);
    });
  it('산다 · 「쿠폰」만 · 「할인」만 · 숫자만(절에 숫자 하나)', () => {
    for (const out of ['10% 쿠폰', '10% 할인', '10% 드려요']) expect(findInventedBenefits(out, '첫 구매 10% 할인쿠폰'), out).toEqual([]);
    expect(findInventedBenefits('5천원 적립', '회원 가입하면 5,000원 적립')).toEqual([]);
  });
  const DIE: Array<[string, string, string]> = [
    ['값 바꿈', '첫 구매 10% 할인쿠폰', '20% 할인쿠폰'],
    ['종류 바꿈', '첫 구매 10% 할인쿠폰', '10% 적립'],
    ['지어낸 낱말', '첫 구매 10% 할인쿠폰', '무료배송 해드려요'],
    ['지어낸 낱말 둘', '첫 구매 10% 할인쿠폰', '사은품 증정'],
    ['교차 짝(구분점)', '10% 할인 · 5% 적립', '5% 할인'],
    ['교차 짝(구분점)', '10% 할인 · 5% 적립', '10% 적립'],
    ['교차 짝(구분점 없음)', '10% 할인 5% 적립', '5% 할인'],
    ['교차 짝(구분점 없음)', '10% 할인 5% 적립', '10% 적립'],
    ['숫자열 교차', '10% 적립 · 5% 할인', '10%, 5% 할인'],
    ['범위 교차', '10% 적립 · 20% 할인', '10~20% 할인'],
    ['종류 없는 숫자 둘(모호)', '10% 할인 · 5% 적립', '10% 5% 드려요'],
    ['금액 값 바꿈', '회원 가입하면 5,000원 적립', '5만원 적립'],
  ];
  it.each(DIE)('죽는다 · %s · 근거 「%s」 → 「%s」', (_n, ground, out) => {
    expect(findInventedBenefits(out, ground).length).toBeGreaterThan(0);
    expect(replaceInventedBenefits(out, ground)).toContain(BENEFIT_PLACEHOLDER);
  });
  it('1101 Harold 재현 — 사람 혜택 「첫 구매 10% 할인쿠폰」을 칸마다 다르게 써도 자리표시 0', () => {
    const ground = '첫 구매 10% 할인쿠폰';
    for (const out of ['첫 구매 고객님께 10% 할인 쿠폰을 드려요', '지금 10%할인쿠폰 받아 가세요', '할인 10% 쿠폰, 오늘까지만', '첫 구매라면 최대 10%까지 할인돼요', '10% 쿠폰으로 가볍게 시작해 보세요']) {
      expect(replaceInventedBenefits(out, ground), out).not.toContain(BENEFIT_PLACEHOLDER);
    }
  });
  it('숫자열 · 범위는 근거와 같은 꼴이면 산다', () => {
    expect(findInventedBenefits('10% 할인', '10%, 5% 할인')).toEqual([]);
    expect(findInventedBenefits('5% 할인', '10%, 5% 할인')).toEqual([]);
    expect(findInventedBenefits('10~20% 할인', '이번 주 10~20% 할인')).toEqual([]);
  });

  // ── ★ B1-1a 짝 판정 구조 교체(설계 §2 B1-1a · Codex 설계 4R approve) — P1 글자 그대로는 산다 · P2 짝은 확실할 때만 ──
  //   흔한 꼴 표 = 사람이 실제로 쓰는 혜택 문장 · 지어낸 짝 · 구현 1R~6R · 설계 1R~3R 반례. 「비용」 = P2 로 받아들인 안전 쪽 죽음(자리표시 · 사람이 채움).
  const COMMON: Array<[string, string, '산다' | '죽는다' | '비용']> = [
    ['첫 구매 10% 할인쿠폰', '첫 구매 고객님께 10% 할인 쿠폰을 드려요', '산다'],
    ['10% 포인트 적립', '구매 금액의 10% 포인트 적립 혜택', '산다'],
    ['5만원 이상 구매 시 무료배송', '5만원 이상 구매하시면 무료배송', '산다'],
    ['신규 가입 시 5천원 쿠폰 증정', '신규 가입하면 5천원 쿠폰을 증정해 드려요', '산다'],
    ['전 품목 20% 할인', '전 품목 20% 할인 중이에요', '산다'],
    ['최대 30% 할인', '최대 30%까지 할인', '산다'],
    ['10% 할인, 5% 적립', '10% 할인에 5% 적립까지', '산다'],
    ['할인율 15%', '15% 할인', '산다'],
    ['적립금 3천원', '3천원 적립', '산다'],
    ['5천원 할인 쿠폰', '5천원 할인 쿠폰 지급', '산다'],
    ['3만원 이상 구매 시 5천원 할인', '3만원 이상 구매하시면 5천원 할인', '산다'],
    ['10% 할인', '10% OFF', '산다'],
    ['30프로 세일', '30% 할인', '산다'],
    ['구매 금액의 5% 적립', '5% 적립해 드려요', '산다'],
    ['생일 쿠폰 1만원', '생일 축하 1만원 쿠폰', '산다'],
    ['회원 전용 15% 추가 할인', '회원님만 15% 추가 할인', '산다'],
    ['전 상품 10% 할인 + 무료배송', '전 상품 10% 할인에 무료배송까지', '산다'],
    ['5만원 이상 구매 시 1만원 할인 쿠폰 증정', '5만원 이상 구매하면 1만원 할인 쿠폰 증정', '산다'],
    ['10%씩 적립', '구매할 때마다 10%씩 적립', '산다'],
    ['할인 10%, 적립 5%', '적립 5%', '산다'],
    ['10% 할인, 적립 5%', '5% 적립', '산다'],
    ['10% 할인 혜택은 5만원 결제 시 제공', '10% 할인', '산다'],
    ['전 상품 10% 할인 (5만원 이상 구매 시)', '전 상품 10% 할인', '산다'],
    ['5천원 쿠폰 증정', '신규 가입 고객께 5천원 쿠폰 증정', '산다'],
    ['신규 회원 5천원 쿠폰, 첫 구매 10% 할인', '첫 구매 10% 할인', '산다'],
    ['가입 혜택: 5천원 할인 사은품 증정', '5천원 할인', '산다'],
    ['10% 할인 쿠폰 증정', '10% 할인 쿠폰', '산다'],
    ['쿠폰 할인 10%', '10% 쿠폰 할인', '산다'],
    ['10% 적립 포인트 증정', '10% 포인트 적립', '산다'],
    ['10% 할인 5% 적립', '5% 할인', '죽는다'],
    ['10% 할인 5% 적립', '10% 적립', '죽는다'],
    ['10% 할인 · 5% 적립', '5% 할인', '죽는다'],
    ['10% 할인 5% 적립', '할인 5%', '죽는다'],
    ['첫 구매 10% 할인쿠폰', '20% 할인쿠폰', '죽는다'],
    ['첫 구매 10% 할인쿠폰', '10% 적립', '죽는다'],
    ['5천원 쿠폰 증정은 10% 적립과 중복 적용됩니다.', '10% 쿠폰', '죽는다'],
    ['적립률 10% 쿠폰: 5천원 이용권', '10% 쿠폰', '죽는다'],
    ['할인 10% 적립 5%', '할인 5%', '죽는다'],
    ['10% 할인, 적립 5%', '10% 적립', '죽는다'],
    ['쿠폰: 5만원 이상 구매 시 5천원 할인', '5만원 쿠폰', '죽는다'],
    ['10% 할인 혜택은 5만원 결제 시 제공', '5만원 할인', '죽는다'],
    ['적립은 결제액의 10% 추가 할인은 5% 쿠폰으로 제공', '10% 할인', '죽는다'],
    ['신규 회원 5천원 쿠폰, 첫 구매 10% 할인', '5천원 할인', '죽는다'],
    ['신규 회원 5천원 쿠폰, 첫 구매 10% 할인', '10% 쿠폰', '죽는다'],
    ['10% 할인', '10%씩 적립', '죽는다'],
    ['쿠폰1 5% 할인', '쿠폰 15% 할인', '죽는다'],
    ['쿠폰 5천원 포인트 적립 비율 10%', '5천원 포인트 적립', '죽는다'],
    ['적립률 10% 쿠폰: 5천원 결제 할인', '10% 쿠폰', '죽는다'],
    ['적립 비율 10% 쿠폰 5% 할인', '10% 쿠폰', '죽는다'],
    ['적립률 10% 쿠폰: 5천원 이상 구매 시 증정', '10% 쿠폰', '죽는다'],
    ['기존 5%에서 적립률 10% 쿠폰: 5천원 이상 구매 시 증정', '10% 쿠폰', '죽는다'],
    ['적립 비율 10% 쿠폰: 5천원 이상 구매 시 증정', '10% 쿠폰', '죽는다'],
    ['가입 혜택: 5천원 할인 사은품 증정', '5천원 사은품 증정', '죽는다'],
    ['10% 할인 쿠폰 적립', '10% 적립', '죽는다'],
    ['10% 적립 쿠폰 할인율은 미정', '10% 할인', '죽는다'],
    ['10% 할인 쿠폰 적립률은 미정', '10% 적립', '죽는다'],
    ['적립률 10% 쿠폰', '10% 쿠폰', '죽는다'],
    ['증정 금액 5천원 할인 금액은 미정', '5천원 할인', '죽는다'],
    ['상품가 10만원 쿠폰 5천원 결제 시점에 적용', '10만원 쿠폰', '죽는다'],
    ['신규 가입 시 5천원 쿠폰 증정', '5천원 쿠폰 증정', '산다'],
    ['5천원 쿠폰 사용 시 사은품 증정', '5천원 쿠폰 증정', '죽는다'],
    ['상품가 5천원, 사은품 증정', '5천원 증정', '죽는다'],
    ['할인 10%, 5천원 증정', '5천원 할인', '죽는다'],
    ['할인: 5천원 증정: 키링', '5천원 증정', '죽는다'],
    ['결제 금액의 10%를 포인트로 적립', '10% 포인트 적립', '비용'],
    ['할인 10% 적립 5%', '적립 5%', '비용'],
    ['10% 할인 5% 적립', '5% 적립', '비용'],
    ['10% 할인 5% 적립', '10% 할인', '비용'],
    ['적립금 5천원 증정', '적립금 5천원을 드려요', '비용'],
    ['쿠폰 5천원 증정', '5천원 쿠폰', '비용'],
  ];
  it.each(COMMON)('흔한 꼴 · 근거 「%s」 → 「%s」 · %s', (ground, out, want) => {
    expect(findInventedBenefits(out, ground).length === 0).toBe(want === '산다');
  });
  // 조건 역할 표 — 근거의 조건 금액은 출력에서도 조건 금액일 때만(종류 있음 / 없음 · 절에 숫자 하나 / 둘)
  const ROLE: Array<[string, string, boolean]> = [
    ['3만원 이상 구매 시 5천원 할인', '3만원 이상 구매하시면 5천원 할인', true],
    ['3만원 이상 구매 시 5천원 할인', '혜택은 3만원입니다', false],
    ['3만원 이상 구매 시 5천원 할인', '3만원 할인', false],
    ['3만원 이상 구매 시 5천원 할인', '할인 5천원에서 3만원', false],
    ['3만원 이상 구매 시 5천원 할인', '5천원 이상 구매 시 3만원 할인', false],
    ['5만원 이상 구매 시 무료배송', '최대 5만원 할인', false],
    ['5만원 이상 구매 시 무료배송', '5만원 이상 구매하시면 무료배송', true],
    ['5천원 할인', '5천원 이상 구매 시', false],
    ['10% 할인 혜택은 5만원 이상 구매 시에 제공', '5만원 할인', false],
  ];
  it.each(ROLE)('조건 역할 · 근거 「%s」 → 「%s」 · 산다 = %s', (ground, out, live) => {
    expect(findInventedBenefits(out, ground).length === 0).toBe(live);
  });
  // T1 글자 그대로 — 손으로 고르지 않는다: 이 describe 의 근거 + 혜택 판정 시험 파일의 dead(출력, 근거) 근거 전부 + 줄을 넘는 근거
  const unesc = (t: string) => t.replace(/\\n/g, '\n').replace(/\\'/g, "'");
  const LIT = /'((?:[^'\\]|\\.)*)'/g;
  const detectorTests = be('utils/copy-benefit-detector.test.ts');
  const COUNTER_GROUNDS = [
    // dead(출력, 근거) · replaceInventedBenefits(출력, 근거) 의 근거
    ...Array.from(detectorTests.matchAll(/(?:dead|replaceInventedBenefits)\('(?:[^'\\]|\\.)*',\s*'((?:[^'\\]|\\.)*)'\)/g)).map((m) => m[1]),
    // for (const g of [ ... ]) 반복 근거
    ...Array.from(detectorTests.matchAll(/for \(const g of \[([^\]]*)\]\)/g)).flatMap((m) => Array.from(m[1].matchAll(LIT)).map((x) => x[1])),
    // 이 describe 안의 직접 호출 근거(findInventedBenefits(출력, 근거))
    ...Array.from(be('utils/__tests__/root-ledger.test.ts').matchAll(/findInventedBenefits\('(?:[^'\\]|\\.)*',\s*'((?:[^'\\]|\\.)*)'\)/g)).map((m) => m[1]),
  ].map(unesc);
  const ALL_GROUNDS = Array.from(new Set([
    ...GROUNDS.map((g) => g.ground), ...DIE.map((d) => d[1]), ...COMMON.map((c) => c[0]), ...ROLE.map((r) => r[0]), ...COUNTER_GROUNDS,
    '아이폰 16\n프로 10% 할인', '무료\n체험', '10% 할인\n5% 적립', '쿠폰1 5% 할인',
  ]));
  it('T1 근거 글을 소스에서 모았다(빈 표 = 실패)', () => { expect(COUNTER_GROUNDS.length).toBeGreaterThanOrEqual(30); });
  it.each(ALL_GROUNDS)('T1 글자 그대로 산다 · 「%s」', (g) => {
    expect(findInventedBenefits(g, g)).toEqual([]);
    expect(replaceInventedBenefits(g, g)).toBe(g);
  });
  it('T3 줄을 넘는 자리 — 덮는 절 묶음이 근거와 다르면 자리 전체를 대조한다(잘라 내지 않는다)', () => {
    expect(findInventedBenefits('무료\n배송', '무료\n체험').length).toBeGreaterThan(0);
    expect(replaceInventedBenefits('무료\n배송', '무료\n체험')).toContain(BENEFIT_PLACEHOLDER);
    expect(findInventedBenefits('10% 할인\n20% 적립', '10% 할인')).toContain('20%');
    expect(replaceInventedBenefits('10% 할인\n20% 적립', '10% 할인')).toContain(BENEFIT_PLACEHOLDER);
    // 끊김 글자 · 연속성 — 절 글이 같아도 끊김 글자가 다르거나 이어지지 않으면 글자 그대로가 아니다
    for (const g of ['무료.배송', '무료\n체험.배송']) {
      expect(findInventedBenefits('무료\n배송', g).length, g).toBeGreaterThan(0);
      expect(replaceInventedBenefits('무료\n배송', g), g).toContain(BENEFIT_PLACEHOLDER);
    }
  });
});

// ── R37 결과 읽기가 줄면 진실로 덮는다(★ 2026-11-01 B-1101-4 · 설계서 docs/2026-11-01-result-read-shrink-guard-design.md) ──
//   1101 .62 SMSQ_SEND_15 인덱스 어긋남: 742행 중 274행만 읽히자 재대조가 sent 742 → 274 로 낮추고 정산이 468건을 미적재로 환불할 뻔했다
//   (0914 0건 · 0926 라인 재배정과 같은 뿌리 · 앞 두 번은 증상별로 막았다). 규칙 = 늘기만 하는 수는 읽기로 내리지 않는다.
const R37_PLAIN_SENT_EXEMPT: Record<string, string> = {
  'routes/campaigns.ts': '적재 경로가 적재 결과로 쓴다(실행 행 · 즉시 직접발송 = INSERT 성공 수) · 이 파일의 MySQL 읽기는 예약 큐 작업(수신자 삭제 = 지운 수 빼기)',
  'utils/cancel-settle.ts': '취소 정산 = 대기 행을 지운 사건 뒤 남은 행(지운 수를 따로 들고 있지 않음 · 설계서 §8 추가 과제) · 같은 문장에서 정산 기준 readHigh 를 지운다',
};
// ── R36 스팸 판정 정확도(★ 2026-11-01 B1-4 · B-1101-3) ──
describe('R36 스팸 차단 = 확인 문자 수신만 · 확인 중 · 기다림은 자동 행동 0 · 확인 중은 닫히고 하루 측정이 돈다', () => {
  const VERDICT_SRC = /\b(?:spamVerdictOf|spamVerdictWithRetry|spamCheckPlannerVerdict|runStepSpamTest|mergeSpamVerdicts|batchVerdictOf)\(/;
  it('결과 행에 차단을 쓰는 자리 = 확인 문자 수신 하나(서버 전수 · 판정 쓰기 함수에 BLOCKED 0)', () => {
    const hits = SERVER_SRC.flatMap((f) => {
      const s = stripComments(be(f));
      const out: string[] = [];
      if (/decideSpamResult\(\s*(?:SPAM_RESULT\.BLOCKED|'blocked')/.test(s)) out.push(`${f} decideSpamResult(blocked)`);
      if (/\bresult\s*=\s*SPAM_RESULT\.BLOCKED\b/.test(s)) out.push(`${f} result = BLOCKED`);
      if (/decideUnconfirmed\([^)]*'blocked'\)/.test(s) && f !== 'utils/spam-probe.ts') out.push(`${f} decideUnconfirmed(blocked)`);
      if (/SET\s+result\s*=\s*'blocked'/i.test(s)) out.push(`${f} SET result = 'blocked'`);
      return out;
    });
    expect(hits).toEqual([]);
    // 차단을 쓰는 자리 = 확인 문자 받음 한 곳(확인 문자 닫기와 원 행 확정 = 한 문장 closeProbes · Codex 구현 1R #5)
    const probeSrc = stripComments(be('utils/spam-probe.ts'));
    expect((probeSrc.match(/'received', 'blocked',?\s*\)/g) || []).length).toBe(1);
    expect(probeSrc).toMatch(/WITH p AS \([\s\S]{0,300}UPDATE spam_test_probes[\s\S]{0,400}UPDATE spam_filter_test_results t SET result = \$/);
  });
  it('「통신사 전달 성공 + 앱 보고 없음」 네 자리 = 공용 판정(deliveredUnreportedResult)', () => {
    for (const f of ['utils/spam-test-queue.ts', 'routes/spam-filter.ts']) {
      expect((stripComments(be(f)).match(/deliveredUnreportedResult\(\)/g) || []).length, f).toBe(2);
    }
  });
  it('판정을 받는 파일(서버 전수) = 기다림 갈래를 따로 받는다(isSpamHold · 다섯 값 이름표 · 공용 판정 파일)', () => {
    const owners = new Set(['utils/spam-test-queue.ts', 'utils/journey-pretest-validator.ts']);
    const users = SERVER_SRC.filter((f) => !owners.has(f) && VERDICT_SRC.test(stripComments(be(f))));
    expect(users.length).toBeGreaterThan(5);
    expect(users.filter((f) => !/\bisSpamHold\(|\bSPAM_VERDICT_WORD\[/.test(stripComments(be(f))))).toEqual([]);
    // ★ 1101 배포 2 C5 — 같은 갈래가 점검 응답용 판 상태(spamStates)도 적는다(한 줄 더 · 창 200 → 400)
    expect(stripComments(be('utils/journey-pretest-validator.ts'))).toMatch(/if \(isSpamHold\(r\.verdict\)\) \{[\s\S]{0,400}reason: 'spam_check_pending'/);
  });
  it('보내기 전 검사 · 자동 검사 = 같은 검사 이어 보기 · 사람이 누른 수동 검사는 늘 새 검사', () => {
    expect(stripComments(be('utils/journey-pretest-validator.ts'))).toContain('reuseSameDay: true,');
    const q = stripComments(be('utils/spam-test-queue.ts'));
    const auto = q.slice(q.indexOf('export async function autoSpamTestWithRegenerate('));
    expect(auto).toContain('reuseSameDay: true,');
    expect(stripComments(be('routes/spam-filter.ts'))).not.toMatch(/reuseSameDay/);
  });
  it('확인 중은 닫힌다(확인 문자 주기 · 기한 · 재claim 상한 · 창 닫힘) · 하루 측정 · 둘 다 서버가 띄운다', () => {
    const p = stripComments(be('utils/spam-probe.ts'));
    expect(p).toMatch(/closeProbes\(`status = 'sent' AND deadline_at < NOW\(\)`/);
    expect(p).toMatch(/WHERE t\.id = \$3 AND p\.result_id = t\.id AND p\.status IN \('received', 'expired'\) AND t\.result = /);   // 대조 복구(★ 2026-11-24 한 줄씩 · 배포 2 Codex 5R 구조)
    expect(p).toMatch(/p\.attempts < \$\{PROBE_MAX_ATTEMPTS\}/);
    expect(p).toMatch(/t\.completed_at < NOW\(\) - \$\{spamProbeAfterMinutesSql\('t'\)\} \* INTERVAL '1 minute'/);   // ★ C150 자동 1분 · 사람 10분
    expect(p).toContain('await measureSpamVerdicts();');
    expect(stripComments(be('app.ts'))).toMatch(/startSpamTestQueueWorker\(\);\s*startSpamProbeWorker\(\);/);
  });
});

describe('R37 적재 기준은 읽기로 내리지 않는다 · 정산은 늘기만 하는 수의 기준으로 잰다', () => {
  const files = sourceFiles(BE, /\.ts$/);
  it('MySQL 결과를 읽는 파일의 sent_count 쓰기 = GREATEST · 0/NULL 채움 · 지운 수 빼기뿐(바로 대입은 면제표 · 이유 줄)', () => {
    const READ_FN = /\b(?:smsCampaignCountsSafe|smsCountAll)\(/;
    const PLAIN = /\bsent_count\s*=\s*\$\d/;
    const hits = files.filter((f) => { const s = stripComments(be(f)); return READ_FN.test(s) && PLAIN.test(s); });
    expect(hits.filter((f) => !(f in R37_PLAIN_SENT_EXEMPT))).toEqual([]);
    expect(Object.keys(R37_PLAIN_SENT_EXEMPT).filter((f) => !hits.includes(f)), '낡은 면제').toEqual([]);
    for (const [f, why] of Object.entries(R37_PLAIN_SENT_EXEMPT)) expect(why.length, f).toBeGreaterThan(20);
  });
  it('재대조 · 예약 정리의 적재 수 쓰기 = GREATEST(올리기만)', () => {
    // ★ 2026-11-14 C134(D3) — 여정 단계 캠페인은 지금 값 그대로(실행기가 확정마다 올린 적재 수) · 그 밖은 종전처럼 올리기만
    expect(stripComments(be('utils/campaign-sync-worker.ts'))).toMatch(/sent_count = CASE WHEN send_type = '\$\{JOURNEY_STEP_SEND_TYPE\}' THEN sent_count ELSE GREATEST\(COALESCE\(sent_count, 0\), \$3::int\) END/);
    expect(stripComments(be('utils/campaign-lifecycle.ts'))).toMatch(/sent_count = GREATEST\(COALESCE\(sent_count, 0\), \$2::int\)/);
  });
  it('정산 스위퍼: 회수 한도 · 불변식 = 성공 기준 · 여정 실패 = 대체 기준 · 분리 축 적재 기준 = readHigh · 차액 = 기준(지급은 모호 아닌 회차만)', () => {
    const s = stripComments(be('utils/mysql-refund-sweeper.ts'));
    expect(s).toMatch(/coveredCount - axisSuccessUsed - axisPending/);
    expect(s).not.toMatch(/coveredCount - axisSuccess - axisPending/);
    expect(s).toMatch(/successCount: axisSuccessUsed/);
    expect(s).toMatch(/axisFail - Math\.max\(subRead, readHighNext\.sub\)/);
    expect(s).toMatch(/axis\.scope === 'brand' \? readHighNext\.brandLoaded : readHighNext\.nonBrandLoaded/);
    expect(s).toMatch(/prepaidReverseOverRefund\([^)]*unitDiffLegit/);
    // 차액 기준은 모호 판정 갈래 밖(else)에서만 올린다
    const amb = s.indexOf('if (ambiguous) {');
    const bump = s.indexOf("readHighNext = mergeReadHigh(readHighNext, { [diffKey as 'unitDiff' | 'brandUnitDiff']: unitDiffAmt });");   // ★1106 C107F 축마다 기준 칸
    const elseAt = s.indexOf('} else {', amb);
    expect(amb).toBeGreaterThan(0);
    expect(bump).toBeGreaterThan(elseAt);
    // 기준은 돈 계산 전에 남긴다(Codex 구현 1R #2) · 쓰기는 세대 조건(1R #1)
    const firstPersist = s.indexOf('await persistReadHigh(camp.id, readHighNext, readHighGen)');
    // 저장이 거절되면(0행 · 세대 바뀜) 돈 계산을 멈춘다(Codex 구현 2R)
    expect(s.match(/if \(!\(await persistReadHigh\(camp\.id, readHighNext, readHighGen\)\)\)/g)?.length).toBe(2);
    expect(s).toMatch(/return \(r\.rowCount \?\? 0\) > 0;/);
    expect(firstPersist).toBeGreaterThan(0);
    expect(firstPersist).toBeLessThan(s.indexOf('await prepaidRefund('));
    expect(s).toMatch(/WHERE id = \$1 AND \$\{READ_HIGH_GEN_SQL\} = \$10::int/);   // ★1106 C107F 세대 = $10
    expect(s).toMatch(/AND \$\{READ_HIGH_GEN_SQL\} = \$5::int/);
    expect(stripComments(be('utils/cancel-settle.ts'))).toMatch(/- 'readHigh'\) \|\| \$5::jsonb, '\{readHighGen\}',\s*to_jsonb\(COALESCE\(NULLIF\(send_config->>'readHighGen', ''\), '0'\)::int \+ 1\)\)/);
  });
});

// ── R38 크레딧 잔액 = 원장 CT 만 · 원장 먼저 · 모든 변동 = 원장 한 줄(★ 2026-11-01 크레딧 컨트롤타워 설계서 §5-4 · 체험 3곳이 원장 없이 잔액을 덮어씀) ──
const R38_WRITERS = ['utils/ai-credit-recharge.ts', 'utils/ai-credit-tx.ts'];   // ★ 1101 §16-1 F16 — 요금제 변경 일할은 ai-credit-tx 로 옮겼다
const CREDIT_BALANCE_COL = /\bai_credits_(?:base_remaining|purchased|reset_at)\b/;
/** SQL 한 덩어리가 회사 잔액 칸(기본분 · 구매분 · 리셋 시각)을 쓰는가 = UPDATE companies 의 SET 절 · INSERT INTO companies 의 칸 목록 */
function writesCreditBalance(sql: string): boolean {
  const s = sql.replace(/\s+/g, ' ');
  for (const m of s.matchAll(/\bUPDATE companies(?: \w+)? SET (.*?)(?=\bWHERE\b|\bRETURNING\b|\bFROM\b|$)/gi)) if (CREDIT_BALANCE_COL.test(m[1])) return true;
  for (const m of s.matchAll(/\bINSERT INTO companies ?\(([^)]*)\)/gi)) if (CREDIT_BALANCE_COL.test(m[1])) return true;
  return false;
}
/** 여는 괄호 자리부터 짝이 맞는 괄호까지의 본문 */
function parenBodyAt(s: string, open: number): string {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')' && --depth === 0) return s.slice(open + 1, i);
  }
  throw new Error('닫는 괄호 없음');
}
/** 맨 위 쉼표로 자른다(함수 호출 속 쉼표는 그대로) */
function splitTopLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
const creditTxTypeList = (src: string) => Array.from(((src.match(/export const CREDIT_TX_TYPES[^=]*=\s*(?:new Set\()?\[([^\]]*)\]/) || [])[1] || '').matchAll(/'(\w+)'/g), (m) => m[1]);
/** 자리표($n)로 type 을 받는 원장 INSERT = 이 표의 함수만 · 그 함수가 받는 글자 출처(새 자리표 INSERT = 분류 없음 = 실패) */
const R38_PARAM_TYPE_SOURCES: Record<string, (src: string) => string[]> = {
  'utils/ai-credit-tx.ts#insertLedgerRow': (src) => Array.from(src.matchAll(/\binsertLedgerRow\(\s*\w+\s*,\s*\{[^}]*?\btype:\s*'(\w+)'/g), (m) => m[1]),
  'utils/ai-credit-tx.ts#adjustCreditWithClient': (src) => Array.from(((src.match(/interface AdjustOpts \{[^}]*?\btype:\s*([^;]+);/) || [])[1] || '').matchAll(/'(\w+)'/g), (m) => m[1]),
};
function ledgerInsertTypes(): { types: Set<string>; unclassified: string[] } {
  const types = new Set<string>();
  const unclassified: string[] = [];
  for (const f of R38_WRITERS) {
    const text = read(join(BE, f));
    const src = stripComments(text);
    for (const u of unitsOfSource(f, text).units) {
      for (const t of sqlTemplates(u.body)) {
        const at = t.sql.indexOf('INSERT INTO ai_credit_transactions');
        if (at < 0) continue;
        const cols = splitTopLevel(parenBodyAt(t.sql, t.sql.indexOf('(', at)));
        const vals = splitTopLevel(parenBodyAt(t.sql, t.sql.indexOf('(', t.sql.indexOf('VALUES', at))));
        const v = vals[cols.indexOf('type')] || '';
        const lit = v.match(/^'(\w+)'$/);
        if (lit) { types.add(lit[1]); continue; }
        const from = R38_PARAM_TYPE_SOURCES[`${f}#${u.name}`];
        const got = from ? from(src) : [];
        if (got.length === 0) unclassified.push(`${f}#${u.name} type=${v}`);
        got.forEach((x) => types.add(x));
      }
    }
  }
  return { types, unclassified };
}
describe('R38 크레딧 잔액 = 원장 CT 만 · 원장 먼저 · 모든 변동 = 원장 한 줄', () => {
  it('① 잔액 칸(기본분 · 구매분 · 리셋 시각)을 쓰거나 원장 줄을 넣는 파일 = 원장 CT 세 파일', () => {
    const writers = BE_FILES.filter((f) => sqlTemplates(stripComments(be(f))).some((t) => writesCreditBalance(t.sql) || t.sql.includes('INSERT INTO ai_credit_transactions')));
    expect(writers.sort()).toEqual(R38_WRITERS);
  });
  it('② 원장에 넣는 type ⊆ 서버 표 · 서버 표 = 화면 표(목록 · 증감 함수 글자 같음) · 이름표가 다 있다', async () => {
    const { CREDIT_TX_TYPES, creditTxDelta } = await import('../ai-credit-calc');
    const { types, unclassified } = ledgerInsertTypes();
    expect(unclassified).toEqual([]);
    expect(types.size).toBeGreaterThanOrEqual(9);
    expect([...types].filter((t) => !CREDIT_TX_TYPES.has(t) || creditTxDelta({ type: t, amount: 1 }) === null)).toEqual([]);
    const calc = be('utils/ai-credit-calc.ts');
    expect(creditTxTypeList(FRONT_GENERATED)).toEqual(creditTxTypeList(calc));   // ★ 1101 D1 — 화면 표 = CT 생성 파일
    const fnText = (src: string) => stripComments(src.slice(src.indexOf('export function creditTxDelta('), src.indexOf('\n}\n', src.indexOf('export function creditTxDelta(')))).replace(/\s+/g, ' ');
    expect(fnText(FRONT_GENERATED)).toBe(fnText(calc));
    const labels = new Set(Array.from(stripComments(objectBodyOf(FRONT_CREDIT, 'export const CREDIT_TYPE_LABELS')).matchAll(/(\w+)\s*:\s*'/g), (m) => m[1]));
    expect(creditTxTypeList(calc).filter((t) => !labels.has(t))).toEqual([]);
  });
  it('③ 잔액 칸을 쓰는 함수마다 같은 함수 안에서 원장 줄을 먼저 넣는다', () => {
    const bad: string[] = [];
    for (const f of R38_WRITERS) {
      for (const u of unitsOfSource(f, read(join(BE, f))).units) {
        const firstWrite = sqlTemplates(u.body).find((t) => writesCreditBalance(t.sql));
        if (!firstWrite) continue;
        const ledgerAt = [u.body.indexOf('INSERT INTO ai_credit_transactions'), u.body.search(/\binsertLedgerRow\(/)].filter((x) => x >= 0);
        if (!(Math.min(...ledgerAt) < u.body.indexOf(firstWrite.sql))) bad.push(`${f}#${u.name}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('⑦ 새 원장 줄 = 언제나 seq(원장 INSERT 마다 seq 칸 = LEDGER_SEQ_SQL · 옛 코드 줄만 seq 없음 · Codex 구현 5R 구조 처방)', () => {
    const bad: string[] = [];
    let n = 0;
    for (const f of R38_WRITERS) {
      for (const u of unitsOfSource(f, read(join(BE, f))).units) {
        for (const t of sqlTemplates(u.body)) {
          const at = t.sql.indexOf('INSERT INTO ai_credit_transactions');
          if (at < 0) continue;
          n++;
          const cols = splitTopLevel(parenBodyAt(t.sql, t.sql.indexOf('(', at)));
          const vals = splitTopLevel(parenBodyAt(t.sql, t.sql.indexOf('(', t.sql.indexOf('VALUES', at))));
          if (vals[cols.indexOf('seq')] !== '${LEDGER_SEQ_SQL}') bad.push(`${f}#${u.name}`);
        }
      }
    }
    expect(n).toBeGreaterThanOrEqual(7);
    expect(bad).toEqual([]);
  });
  it('④ fresh 체험 부여(재시도를 연장으로 막지 못함)를 넘기는 호출부 = 회사당 1회 기록이 있는 진단 지급 한 곳', () => {
    expect(BE_FILES.filter((f) => /\bfresh:\s*true\b/.test(stripComments(be(f))))).toEqual(['utils/marketing-diagnosis-grant.ts']);
  });
  it('⑤ 발행 코어 두 곳 = 월 마감(자기 트랜잭션) → 정산 잠금 → 마감 확인', () => {
    const { units } = unitsOfSource('utils/billing-issue.ts', read(join(BE, 'utils/billing-issue.ts')));
    for (const name of ['issueBilling', 'issueMinimumChargeBilling']) {
      const u = units.find((x) => x.name === name);
      expect(u, name).toBeTruthy();
      const close = u!.body.indexOf('await closeCreditMonthsNow(company_id)');
      const lock = u!.body.indexOf('await lockCompanyForBilling(client, company_id)');
      const check = u!.body.indexOf('await assertCreditMonthsClosed(client, company_id, billing_start, billing_end)');
      expect([close >= 0, close < lock, lock < check], name).toEqual([true, true, true]);
    }
  });
  it('⑥ 원장 줄을 그리는 화면은 type 글자를 직접 비교하지 않는다(부호 · 숫자 · 색 = creditTxView 한 곳)', () => {
    const t = `(?:${creditTxTypeList(be('utils/ai-credit-calc.ts')).join('|')})`;
    const cmp = new RegExp(`[!=]==?\\s*'${t}'|'${t}'\\s*[!=]==?|case\\s+'${t}'\\s*:`);
    const viewers = sourceFiles(FE, /\.tsx$/).filter((f) => /\bcreditTxView\(|\bcreditTxLabel\b|my-credit\/transactions|credit-transactions/.test(read(join(FE, f))));
    expect(viewers.length).toBeGreaterThanOrEqual(3);
    expect(viewers.filter((f) => cmp.test(stripComments(read(join(FE, f)))))).toEqual([]);
  });
});

// ── R40 양 상한에서 자른 나머지를 버린다 ────────────────────────────
/**
 * ★ 2026-11-01 B-1101-7 ①② — JOURNEY_COUNT_CAP(10만)을 쓰는 파일마다 자른 나머지를 어떻게 하는지 적는다(새로 쓰는 파일 = 분류 없이 실패).
 *   허용 = 다음 회차가 이어 받음 · 화면 수(넘으면 넘었다고 보임)뿐. 「한 번 뽑고 그날 · 그 판 끝」은 버림이다.
 *   날짜 기준 · 한 번 보내기는 상수를 쓰지 않는다 = 넣기 한 문장이 한 시점 전원(Codex C92 2R · 묶음으로 나누면 묶음마다 기준 시점이 다르다).
 */
const R40_CAP_USERS: Record<string, string> = {
  'utils/journey-target-extractor.ts': '정의(인원 세기 · 켜기 회신 확인 = 대상 SQL 한 벌을 상한 없이 감싸 센다 · ★ 1102 §16 G2)',
  'utils/journey-trigger-watcher.ts': '사건 · 상태 = 회차당 · 남은 분 다음 회차(진입 안티조인)',
  'utils/journey-reentry-worker.ts': '재진입 = 회차당 · 남은 분 다음 회차(완료 이른 순 · 진입 감시와 같은 상수 · ★ 2026-11-02 설계서 3-7 · 옛 1,000 명)',
};
describe('R41 잠금을 쥔 연결이 같은 풀을 다시 기다리지 않는다(키마다 기다리는 잠금 = 잠금 전용 풀)', () => {
  it('pg_advisory_lock( 을 쓰는 파일 = lockPool.connect() 로 잠금 연결 · lockPool 정의 = config/database 한 곳', () => {
    const users = SERVER_SRC.filter((f) => /\bpg_advisory_lock\(/.test(stripComments(be(f))));
    // ★ 2026-11-11 C125 — 대행 워커의 묶음 잠금 구역(withSpamRecoverLock)이 더해졌다 · 같은 규칙(잠금 전용 풀 · 작업 풀에서 잠금 연결을 꺼내지 않는다)
    const LOCK_FNS: Record<string, [string, string]> = {
      'utils/agency-send-worker.ts': ['async function withSpamRecoverLock<T>(', 'async function recoverSpamErrorsOfBatch('],
      // ★ 2026-11-11 C129 — 여정 세션 잠금의 꼴을 공용 하나로 모았다(한 번 보내기 잠금 withOneShotLock 은 이것을 부른다 · 날짜형 회차 잠금도 같은 함수)
      'utils/journey-lineage.ts': ['export async function withJourneySessionLock<T>(', 'let stateCursorReady = false;'],
    };
    expect(users.sort()).toEqual(Object.keys(LOCK_FNS).sort());
    for (const f of users) {
      const src = stripComments(be(f));
      expect(src, f).toContain('await lockPool.connect()');
      // ★ Codex 구현 6R · 7R — 그 파일에서 lockPool 이라는 이름을 만드는 자리는 config/database 의 이름 붙은 가져오기 하나뿐이다.
      //   별칭 · 다시 선언 · 매개변수 · 구조 분해로 작업 풀을 그 이름에 물리면 잠금 연결이 작업 풀에서 나온다 — 정규식은 꼴마다 새서 구문 트리로 센다.
      const binds = declarationsNamed(ts.createSourceFile(f, be(f), ts.ScriptTarget.Latest, true), 'lockPool');
      expect(binds.map((b) => ts.SyntaxKind[b.kind]), f).toEqual(['ImportSpecifier']);
      const spec = binds[0] as ts.ImportSpecifier;
      expect(spec.propertyName, f).toBeUndefined();
      const decl = spec.parent.parent.parent;
      expect(ts.isImportDeclaration(decl) && ts.isStringLiteral(decl.moduleSpecifier) && decl.moduleSpecifier.text, f).toBe('../config/database');
      const [from, to] = LOCK_FNS[f];
      const fn = src.slice(src.indexOf(from), src.indexOf(to));
      expect(fn.length, f).toBeGreaterThan(100);
      expect(fn, f).toContain('pg_advisory_lock(');
      expect(fn, f).not.toMatch(/\bpool\.connect\(\)/);
      // 그 파일의 세션 잠금은 그 함수 안에만 있다
      expect(src.split('pg_advisory_lock(').length - 1, f).toBe(fn.split('pg_advisory_lock(').length - 1);
    }
    expect(be('config/database.ts')).toMatch(/export const lockPool = new Pool\(/);
    expect(SERVER_SRC.filter((f) => /\blockPool\s*=\s*new Pool\(/.test(be(f)))).toEqual([]);
  });
});

describe('R40 양 상한에서 자른 나머지를 버리지 않는다(한 문장 전원 · 다음 회차 · 화면 수만)', () => {
  it('① JOURNEY_COUNT_CAP 을 쓰는 파일 = 분류 표', () => {
    const users = BE_FILES.filter((f) => /\bJOURNEY_COUNT_CAP\b/.test(stripComments(be(f))));
    expect(users.sort()).toEqual(Object.keys(R40_CAP_USERS).sort());
  });
  it('② 날짜 기준 칸 · 한 번 보내기 = 실행 넣기 한 문장의 대상이 audienceSource(상한 정함 = 센 id · 안 정함 = 대상 SQL 전원 · LIMIT 0)', () => {
    const src = stripComments(be('utils/journey-anchor-scheduler.ts'));
    for (const fn of ['export async function dispatchAnchorStep(', 'export async function dispatchOneShotJourney(']) {
      const at = src.indexOf(fn);
      expect(at, fn).toBeGreaterThan(0);
      const body = src.slice(at, src.indexOf('\n}\n', at));
      expect(body, fn).toMatch(/const src = await audienceSource\(/);
      expect(body.match(/INSERT INTO journey_executions/g)?.length, fn).toBe(1);
      expect(body, fn).toMatch(/\$\{src\.sql\}/);
      expect(body, fn).not.toMatch(/unnest\(\$\d+::uuid\[\]\)/);
    }
    const ext = stripComments(be('utils/journey-target-extractor.ts'));
    const sqlFn = ext.slice(ext.indexOf('export function anchorAudienceSql('), ext.indexOf('export async function selectAnchorAudienceIds('));
    expect(sqlFn.length).toBeGreaterThan(100);
    expect(sqlFn).not.toMatch(/\bLIMIT\b/);
  });
});

// ── R42 한 회사의 양이 공용 줄을 막는다(★ 2026-11-02 설계서 docs/2026-11-01-journey-automarketing-engine-design.md §16 G6 · G5) ──
describe('R42 공용 발송 줄 = 회사 대표 · 한 회사 한 줄 · 몫마다 양보(직접발송 워커 · 자동마케팅 발송 패스)', () => {
  const picksQueuedCampaigns = (sql: string) => /\bSELECT\b/i.test(sql) && !/\bCOUNT\s*\(/i.test(sql) && /\bcampaigns\b/.test(sql) && /send_phase\s*=\s*'queued'/.test(sql);
  const picksDueProposals = (sql: string) => /\bSELECT\b/i.test(sql) && !/\bCOUNT\s*\(/i.test(sql) && /operator_proposals/.test(sql) && /status\s*=\s*'scheduled'/.test(sql) && /scheduled_send_at\s*<=\s*NOW\(\)(?!\s*-)/.test(sql);   // 「지금 − 30분」 = 밀림 판정 · 경보 안내 글(고르기 아님)
  it('① queued 캠페인 · 때가 된 자동마케팅 회차를 고르는 SQL = 주인 파일 밖 0(새 고르기 = 회사 대표를 거쳐야 한다)', () => {
    const out: string[] = [];
    for (const f of BE_FILES) {
      if (f === 'utils/direct-send-worker.ts' || f === 'utils/continuous-operator.ts') continue;
      for (const t of sqlTemplates(stripComments(be(f)))) {
        if (picksQueuedCampaigns(t.sql)) out.push(`${f}:${t.line} queued 캠페인`);
        if (picksDueProposals(t.sql)) out.push(`${f}:${t.line} 예약 회차`);
      }
    }
    expect(out).toEqual([]);
  });
  it('② 직접발송 워커 = 회사 대표 고르기 · 회사 단위 순환 열쇠 · 한 회사 한 줄 · 옛 오래된 순 LIMIT 5 0', () => {
    const w = stripComments(be('utils/direct-send-worker.ts'));
    const cand = w.slice(w.indexOf('function candidateSql('), w.indexOf('function releasedKeyArrays('));
    expect(cand).toContain('SELECT DISTINCT ON (company_id) * FROM sized');
    expect(cand).toContain('LEFT JOIN unnest($3::uuid[], $4::timestamptz[]) AS k(company_id, released_at)');
    expect(cand).toContain('AND NOT (c.company_id = ANY($1::uuid[]))');
    expect(w).not.toMatch(/send_phase = 'queued' ORDER BY created_at ASC LIMIT/);
    expect(w).toMatch(/const r = await query\(`\$\{candidateSql\(!generalFree\)\} LIMIT 1`, \[busyCompanyIds\(\)/);
  });
  it('③ 자동마케팅 발송 패스 = 회사 대표 · 줄 풀(차례 처리 0)', () => {
    const op = stripComments(be('utils/continuous-operator.ts'));
    const due = op.slice(op.indexOf('export async function dueScheduledProposals('), op.indexOf('export const OPERATOR_SEND_CONCURRENCY'));
    expect(due).toContain('SELECT DISTINCT ON (company_id) id, company_id');
    const pass = op.slice(op.indexOf('export async function runAutoSendPass('), op.indexOf('await reconcileStuckSending()'));
    expect(pass).toContain('dueScheduledProposals(1, [...generatingOperators.keys()], tried, [...inFlight.keys()])');
    expect(pass).not.toMatch(/for \(const row of due\.rows\)/);
  });
  it('④ ★1102 여정 실행기 = 묶음 먼저 고르기(회사 대표 · 줄 수보다 많이 · 줄이 돌려 씀) · 한 회사 안 = (여정 · 칸) 묶음 · 적재 = INSERT 한 문장 단위 · 한 건 판 0', () => {
    const ex = stripComments(be('utils/journey-executor.ts'));
    const run = ex.slice(ex.indexOf('export async function runJourneyExecutor('), ex.indexOf('function addSummary('));
    expect(run).toContain('SELECT DISTINCT ON (company_id) * FROM due');
    expect(run).toContain('[[...doneGroups], keyCos, keyAts, JOURNEY_GROUP_FETCH],');
    const fetch = Number(/export const JOURNEY_GROUP_FETCH = (\d+);/.exec(ex)?.[1]);
    const lanes = Number(/export const JOURNEY_EXECUTOR_CONCURRENCY = (\d+);/.exec(ex)?.[1]);
    expect(fetch).toBeGreaterThan(lanes);
    expect(run).toContain('const out = await processStepBatch(rows);');
    expect(ex).not.toMatch(/async function processExecution\(/);
    const units = ex.slice(ex.indexOf('async function sendUnits('), ex.indexOf('async function retryOrPauseAfterLoadFailure('));
    expect(units).toContain('for (let off = 0; off < rows.length; off += QUEUE_UNIT_MAX) {');
  });
});

// ── R43 조치 명령의 종료 코드를 효과로 읽는다(★ 2026-11-02 비토 감시 hanjul02 「강제 종료 못 함」 오경보 · 설계서 docs/2026-10-25-agent-watchdog-design.md §12)
//   운영 스크립트가 서비스를 끊거나 다시 띄우는 조치는 성공을 명령 종료 코드가 아니라 효과로 판정한다.
//   대상 = scripts/ · packages/backend/scripts 아래 셸 · JS · TS 전수(소스에서 기계로 뽑는다).
//   ★ Codex 1R · 2R — 줄 · 정규식 주석 지우기는 여러 줄 호출 · 문자열 속 // · # 뒤 실행문을 놓쳤다(같은 뿌리 두 번) →
//   JS · TS = TypeScript 구문 트리(주석은 마디가 아니다 · 문자열은 문자열이다) · 셸 = 따옴표를 아는 주석 판정 + 줄 이음(\) 허용.
const R43_ARRAY_VERB = /^(kill|restart|stop|start|reload)$/;
const R43_STRING_ACTION = /\bsystemctl\s+(?:-{1,2}[\w-]+(?:=\S+)?\s+)*(kill|restart|stop|start|reload)\b/;
const R43_SH_ACTION = /(^|[\s;&|(`$])(?:sudo(?:[ \t]|\\\n)+)?systemctl(?:[ \t]|\\\n)+(?:-{1,2}[\w-]+(?:=\S+)?(?:[ \t]|\\\n)+)*(kill|restart|stop|start|reload)\b/g;
/** 셸 주석만 같은 길이 공백으로(따옴표 안 # · $# · \# 은 주석이 아니다 · 줄바꿈 유지) */
function blankShComments(src: string): string {
  let out = '';
  let q: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q === "'") { out += c; if (c === "'") q = null; continue; }
    if (q === '"') { out += c; if (c === '\\' && i + 1 < src.length) out += src[++i]; else if (c === '"') q = null; continue; }
    if (c === '\\' && i + 1 < src.length) { out += c + src[++i]; continue; }
    if (c === "'" || c === '"') { q = c; out += c; continue; }
    if (c === '#' && (i === 0 || /[\s;&|(]/.test(src[i - 1]))) {
      while (i < src.length && src[i] !== '\n') { out += ' '; i++; }
      if (i < src.length) out += '\n';
      continue;
    }
    out += c;
  }
  return out;
}
function serviceActionSites(file: string, src: string): number[] {
  const out = new Set<number>();
  if (/\.sh$/.test(file)) {
    const text = blankShComments(src);
    for (const m of text.matchAll(R43_SH_ACTION)) out.add(text.slice(0, (m.index ?? 0) + m[0].indexOf('systemctl')).split('\n').length);
    return [...out].sort((a, b) => a - b);
  }
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, /\.ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const strText = (n: ts.Node | undefined): string | null => (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null);
  const visit = (n: ts.Node): void => {
    if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && n.arguments) {
      const args = [...n.arguments];
      args.forEach((a, i) => {
        const nx = args[i + 1];
        if (strText(a) === 'systemctl' && nx && ts.isArrayLiteralExpression(nx) && R43_ARRAY_VERB.test(strText(nx.elements[0]) ?? '')) out.add(lineOf(a));
      });
    }
    const text = strText(n) ?? (ts.isTemplateExpression(n) ? n.head.text + n.templateSpans.map((sp) => ` x ${sp.literal.text}`).join('') : null);
    if (text && R43_STRING_ACTION.test(text)) out.add(lineOf(n));
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return [...out].sort((a, b) => a - b);
}
describe('R43 조치 명령의 종료 코드를 효과로 읽는다 — 서비스 조치 = 효과 확인 함수 한 곳', () => {
  const roots = [[SCRIPTS, 'scripts/'], [join(BE, '..', 'scripts'), 'packages/backend/scripts/']] as const;
  const sites = roots.flatMap(([root, pre]) => (readdirSync(root, { recursive: true }) as string[])
    .map((f) => String(f).replace(/\\/g, '/'))
    .filter((f) => /\.(sh|js|mjs|cjs|ts)$/.test(f) && !/(^|\/)(tests|node_modules|dist)\//.test(f))
    .flatMap((f) => serviceActionSites(f, read(join(root, f))).map((n) => `${pre}${f}:${n}`)));
  const WD = read(join(SCRIPTS, 'agent-watchdog', 'agent-watchdog.js'));
  it('뽑기 사례 — 잡는다: 여러 줄 호출 · 주석 뒤 실행문 · 문자열 속 // 뒤 실행문 · 문자열 명령 · 틀 문자열 · 셸 조건문 · && 뒤 · sudo · 플래그 · 줄 이음 · 따옴표 속 # 뒤 실행문', () => {
    expect(serviceActionSites('a.js', "exec('systemctl',\n  ['restart', unit]);")).toEqual([1]);
    expect(serviceActionSites('a.js', "/* 설명 */ exec('systemctl', ['stop', u]);")).toEqual([1]);
    expect(serviceActionSites('a.js', "const label = 'phase // shutdown'; exec('systemctl', ['stop', unit]);")).toEqual([1]);
    expect(serviceActionSites('a.js', "x();\nexecSync('systemctl --no-block restart foo')")).toEqual([2]);
    expect(serviceActionSites('a.ts', 'run(`systemctl --now restart ${u}`);')).toEqual([1]);
    expect(serviceActionSites('a.sh', 'if systemctl restart x; then\n  :\nfi\nok && sudo systemctl --no-block stop y')).toEqual([1, 4]);
    expect(serviceActionSites('a.sh', 'echo "phase # cleanup"; systemctl restart foo')).toEqual([1]);
    expect(serviceActionSites('a.sh', "echo 'a # b'\nsystemctl \\\n  restart x")).toEqual([2]);
  });
  it('뽑기 사례 — 안 잡는다: 주석 · 조회(show · is-active) · 문자열 속 단어', () => {
    expect(serviceActionSites('a.js', "// exec('systemctl', ['kill', u])\n/* exec('systemctl', ['kill', u]) */\nexec('systemctl', ['show', u])")).toEqual([]);
    expect(serviceActionSites('a.js', "log('서비스를 다시 띄웠다 · systemctl 상태 확인');")).toEqual([]);
    expect(serviceActionSites('a.sh', '# systemctl restart z\nsystemctl show x -p ActiveState\nsystemctl is-active y\necho "$#" # systemctl stop q')).toEqual([]);
  });
  it('서비스 조치 자리 = 감시 killUnit 안 한 곳(새 조치 자리는 효과 확인을 거쳐 이유와 함께 더한다)', () => {
    const line = WD.slice(0, WD.indexOf("exec('systemctl', ['kill'")).split('\n').length;
    const fnStart = WD.slice(0, WD.indexOf('function killUnit(')).split('\n').length;
    expect(line).toBeGreaterThan(fnStart);
    expect(sites).toEqual([`scripts/agent-watchdog/agent-watchdog.js:${line}`]);
  });
  it('killUnit = 직전 재확인 · 끊기 · 효과 확인이 한 예산 · 명령 오류는 삼키고 효과로 판정 · 회차는 killUnit 만 부른다', () => {
    const src = stripComments(WD);
    const fn = src.slice(src.indexOf('function killUnit('), src.indexOf('function tick('));
    expect(fn).toContain("if (!sameInvocation(exec, unit, snap, Math.max(1, left()))) return { outcome: 'restarted', cmdError: null };");
    expect(fn).toMatch(/try\s*\{\s*exec\('systemctl', \['kill', '-s', 'KILL', unit\], Math\.max\(1, left\(\)\)\);\s*\}\s*catch\s*\(e\)\s*\{\s*cmdError = e;\s*\}/);
    expect(fn).toContain("if (!sameInvocation(exec, unit, snap, Math.max(1, left()))) return { outcome: 'killed', cmdError };");
    expect(fn).toContain("return { outcome: 'failed', cmdError };");
    const tickSrc = src.slice(src.indexOf('function tick('));
    expect(tickSrc).toContain('const r = killUnit(exec, unit, snapOf[unit], sleep);');
    expect(tickSrc).not.toContain('sameInvocation(');
  });
});

// ── R105 문안의 근거가 사람이 준 글이 아니라 코드가 넣은 문장이다 ─────────────────────────
//   ★ 2026-11-22 C153 — 한 줄로 묻기가 한 줄 없이 시작하면 묶음마다 정해 둔 문장을 근거로 문안을 만들었다(Harold 「어떤 내용의 메세지를 보낼건지는 누가 정한거냐」).
//   대상 = 소스에서 기계로: 문자 생성기(generateMessages)를 부르는 자리 전부 · 그 목적 글(첫 인자)과 목적 글을 조립하는 함수의 첫 인자.
describe('R105 문안의 목적 글은 사람이 준 글에서 온다 — 생성기 호출의 목적 글에 코드가 넣은 한글 문장이 없다', () => {
  /** 허용 = 스팸 차단 뒤 다시 쓰기 꼬리표(내용이 아니라 고쳐 쓰라는 지시 · 사람의 목적 글 뒤에 붙는다) */
  const ALLOWED_LITERALS = ['\n(이전 문안이 스팸필터에 차단되었습니다. 다른 표현으로 작성해주세요.)'];
  /** 목적 글을 조립하는 함수 — 첫 인자가 목적 글 본문이다(그 인자를 같은 규칙으로 본다) */
  const OBJECTIVE_BUILDERS = new Set(['buildMessageObjective', 'buildSpamRegeneratePrompt']);
  const HANGUL = /[가-힣]/;

  function hangulLiteralsIn(node: ts.Node, sf: ts.SourceFile): string[] {
    const out: string[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) { if (HANGUL.test(n.text)) out.push(n.text); return; }
      if (ts.isTemplateExpression(n)) {
        for (const part of [n.head, ...n.templateSpans.map((s) => s.literal)]) if (HANGUL.test(part.text)) out.push(part.text);
        n.templateSpans.forEach((s) => visit(s.expression));
        return;
      }
      // 조립 함수 = 첫 인자만 목적 글 본문(둘째부터는 참고 블록 · 지시)
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && OBJECTIVE_BUILDERS.has(n.expression.text)) { if (n.arguments[0]) visit(n.arguments[0]); return; }
      ts.forEachChild(n, visit);
    };
    visit(node);
    return out.map((t) => t).filter((t) => !ALLOWED_LITERALS.includes(t));
  }

  const calls: Array<{ file: string; line: number; literals: string[] }> = [];
  for (const rel of sourceFiles(BE, /\.ts$/)) {
    const src = read(join(BE, rel));
    if (!src.includes('generateMessages(')) continue;
    const sf = ts.createSourceFile(rel, src, ts.ScriptTarget.Latest, true);
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'generateMessages' && n.arguments[0]) {
        calls.push({ file: rel, line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, literals: hangulLiteralsIn(n.arguments[0], sf) });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }

  it('생성기를 부르는 자리를 소스에서 찾았다(0 이면 이 시험이 아무것도 지키지 않는다)', () => {
    expect(calls.length).toBeGreaterThanOrEqual(8);
    expect(calls.map((c) => c.file)).toContain('services/ai-line.ts');
  });
  it('어느 호출도 목적 글에 코드가 넣은 한글 문장을 싣지 않는다(허용 = 다시 쓰기 꼬리표 하나)', () => {
    expect(calls.filter((c) => c.literals.length > 0).map((c) => `${c.file}:${c.line} ${JSON.stringify(c.literals)}`)).toEqual([]);
  });
  it('한 줄로 묻기 = 묶음마다 정해 둔 근거 문장이 없고 · 한 줄이 없으면 만들지 않는다(그 뿌리가 났던 자리)', () => {
    const seg = be('utils/ask-segments.ts');
    expect(seg).not.toContain('askGroupLine');
    expect(seg).not.toMatch(/purpose\s*:/);
    const route = routeBlocks(be('routes/ai-line.ts')).find((b) => key(b) === 'POST /ask/compose')!;
    expect(route.body).toContain("code: 'LINE_REQUIRED'");
    expect(route.body.indexOf("code: 'LINE_REQUIRED'")).toBeLessThan(route.body.indexOf('await runLineCompose('));
  });
});

describe('R106 글자 꼴로 변수를 판정하는 식은 주소의 퍼센트 인코딩을 가른다 — %이름% 꼴 판정 · 글자 대조 치환은 CT 두 곳(var-tokens · 화면 미러)만', () => {
  // ★ 2026-11-22 C160 S1 — 조각 판정(findVarTokens) · 2단계 글자 대조(replaceLiteralVar · hasLiteralVar)가 인코딩 자리(encodedPercentStarts)를 건너뛴다.
  //   같은 꼴을 따로 판정하는 정규식 · 글자 대조 치환이 CT 밖에 새로 생기면 실패(분류 없이 늘지 않게 · 소스에서 기계로 뽑음).
  const CT_FILES = new Set(['BE:utils/var-tokens.ts', 'FE:utils/formatDate.ts']);
  /** 분류한 예외 — 이유가 사라지면 지운다 */
  const CLASSIFIED: Record<string, string> = {
    'BE:utils/message-sanitizer.ts': 'detectUnresolvedVariables = 호출 0곳(죽은 코드 · 1122 grep)',
    'FE:pages/InAppMessagesPage.tsx': '인앱 편집 화면의 ‹이름› 표시(문자 발송 아님 · 인코딩 주소가 ‹EC› 로 보이는 것은 추가 과제)',
  };
  const VAR_SHAPE = /%\(?\[가-힣A-Za-z_\]/;   // 정규식 글자 안의 「% + 이름 첫 글자 묶음」
  const LITERAL_REPLACE = /\.split\(`%\$\{|new RegExp\(`%\$\{/;   // 변수 이름을 글자 그대로 바꾸는 옛 꼴
  it('변수 꼴 정규식이 있는 파일 = CT 둘 + 분류한 예외', () => {
    const hits = [
      ...sourceFiles(BE, /\.ts$/).filter((f) => VAR_SHAPE.test(stripComments(read(join(BE, f))))).map((f) => `BE:${f}`),
      ...sourceFiles(FE, /\.tsx?$/).filter((f) => VAR_SHAPE.test(stripComments(read(join(FE, f))))).map((f) => `FE:${f}`),
    ].sort();
    expect(hits).toEqual([...CT_FILES, ...Object.keys(CLASSIFIED)].sort());
  });
  it('발송 치환 · 미리보기 치환에 변수 이름 글자 대조의 옛 꼴(split · RegExp 조립)이 없다', () => {
    expect(stripComments(be('utils/messageUtils.ts'))).not.toMatch(LITERAL_REPLACE);
    expect(stripComments(read(join(FE, 'utils/formatDate.ts')))).not.toMatch(LITERAL_REPLACE);
    expect(stripComments(be('utils/var-tokens.ts'))).toContain('if (enc.has(start)) {');
  });
});

describe('R107 화면 전역에 막기를 걸고 필요한 자리만 풀지 않는다 — 글자 선택은 기본 허용 · 고르기로 끝난 클릭 = 바깥 한 곳 · 우클릭 = 슈퍼관리자 로그인 탭', () => {
  // ★ 2026-11-24 설계서 docs/2026-11-24-copy-selection-root-design.md §4 — 옛 index.html 의 body 선택 차단 + 접수마다 select-text 땜질(16줄)을 걷었다.
  const FE_ROOT = join(FE, '..');
  const indexHtml = () => read(join(FE_ROOT, 'index.html'));

  it('1 index.html · 전역 CSS 에 body · html · :root · #root · * 선택 차단 0', () => {
    const GLOBAL_NONE = /(^|[}\s,>;])(body|html|:root|#root|\*)\s*(,[^{]*)?\{[^}]*user-select\s*:\s*none/i;
    const css = sourceFiles(FE, /\.css$/).map((f) => ({ f, s: read(join(FE, f)) }));
    const hits = [{ f: 'index.html', s: indexHtml() }, ...css].filter(({ s }) => GLOBAL_NONE.test(s)).map(({ f }) => f);
    expect(hits).toEqual([]);
  });

  it('2 자리별 풀기 땜질 0(select-text · userSelect: text)', () => {
    const PATCH = /\bselect-text\b|userSelect\s*:\s*['"]text['"]/;
    const hits = sourceFiles(FE, /\.tsx?$/).filter((f) => PATCH.test(stripComments(read(join(FE, f)))));
    expect(hits).toEqual([]);
  });

  it('3 설치 계약 — main.tsx 가 createRoot 앞에서 두 장치를 설치 · 부르는 곳은 main.tsx 하나 · index.html 우클릭이 data-ctx-menu 를 본다', () => {
    const main = stripComments(read(join(FE, 'main.tsx')));
    const root = main.indexOf('createRoot(');
    expect(root).toBeGreaterThan(0);
    for (const call of ['installSelectionClickGuard()', 'bindAdminContextMenu(useAuthStore)']) {
      const at = main.indexOf(call);
      expect(at, call).toBeGreaterThan(0);
      expect(at, call).toBeLessThan(root);
    }
    const callers = sourceFiles(FE, /\.tsx?$/)
      .filter((f) => f !== 'utils/text-select.ts' && /\b(installSelectionClickGuard|bindAdminContextMenu)\(/.test(stripComments(read(join(FE, f)))));
    expect(callers).toEqual(['main.tsx']);
    expect(indexHtml()).toContain(`getAttribute('data-ctx-menu') === 'open'`);
  });

  // ── 4 text-select 동작(가짜 window · 선택 · 요소) ──
  type Ev = Record<string, any>;
  const nodeA = { nodeType: 3, name: 'A' }, nodeA2 = { nodeType: 3, name: 'A' }, nodeB = { nodeType: 3, name: 'B' };
  const plain = { nodeType: 1, closest: () => null, isContentEditable: false, parentElement: null };
  const control = { nodeType: 1, closest: () => ({}), isContentEditable: false, parentElement: null };
  const editable = { nodeType: 1, closest: () => null, isContentEditable: true, parentElement: null };
  function sel(o: { collapsed?: boolean; text?: string; a?: any; ao?: number; f?: any; fo?: number; hits?: boolean } = {}) {
    const collapsed = o.collapsed ?? false;
    return {
      rangeCount: 1, isCollapsed: collapsed, anchorNode: o.a ?? nodeA, anchorOffset: o.ao ?? 0, focusNode: o.f ?? nodeA, focusOffset: o.fo ?? (collapsed ? 0 : 3),
      toString: () => (collapsed ? '' : (o.text ?? 'abc')),
      getRangeAt: () => ({ intersectsNode: () => o.hits ?? true }),
    };
  }
  const CARET = () => sel({ collapsed: true, ao: 0, fo: 0 });
  const PICKED = (x: { hits?: boolean; text?: string; fo?: number } = {}) => sel({ ao: 0, fo: 3, ...x });
  async function harness() {
    const ts = await import('../../../../frontend/src/utils/text-select');
    // ★ Codex 구현 1R — 등록 단계(캡처 · 거품)를 보존하고 실제 순서(window 캡처 → 앱 루트 → window 거품)로 전달한다(캡처를 거품으로 바꾸는 회귀를 잡는다)
    const L: Record<string, Array<{ fn: (e: Ev) => void; capture: boolean }>> = {};
    let current: any = CARET();
    const win: any = {
      addEventListener: (t: string, fn: any, opt?: any) => { (L[t] ||= []).push({ fn, capture: opt === true || opt?.capture === true }); },
      removeEventListener: () => {}, getSelection: () => current,
    };
    ts.installSelectionClickGuard(win);
    const fire = (t: string, e: Ev) => (L[t] || []).forEach((l) => l.fn(e));
    const setSel = (s: any) => { current = s; };
    const down = (pointerId = 1) => fire('pointerdown', { button: 0, pointerId });
    const move = (pointerId = 1) => fire('pointermove', { buttons: 1, pointerId });
    const up = (pointerId = 1) => fire('pointerup', { pointerId });
    const cancel = (pointerId = 1) => fire('pointercancel', { pointerId });
    /** 클릭 = window 캡처 처리기 → (전파가 멈추지 않았으면) 앱 루트 처리기 1회 → window 거품 처리기 — 앱이 돈 횟수를 돌려준다 */
    const click = (e: Ev = {}) => {
      let stopped = false, app = 0;
      const ev = { detail: 1, pointerId: 1, target: plain, ...e, stopPropagation: () => { stopped = true; } };
      for (const l of L.click || []) if (l.capture && !stopped) l.fn(ev);
      if (!stopped) app++;
      for (const l of L.click || []) if (!l.capture && !stopped) l.fn(ev);
      return app;
    };
    return { setSel, down, move, up, cancel, click, records: () => ts.selectionGuardRecords() };
  }
  /** 규칙 1 ~ 5 가 모두 참이 되는 누름(누를 때 접힘 → 클릭 때 고른 글자) */
  async function pressed(pointerId = 1) {
    const h = await harness();
    h.setSel(CARET()); h.down(pointerId); h.setSel(PICKED()); h.up(pointerId);
    return h;
  }

  it('4-1 기준(규칙 1 ~ 5 모두 참) = 앱 0회 · 규칙마다 그 규칙만 거짓 = 앱 1회', async () => {
    expect((await pressed()).click()).toBe(0);
    expect((await pressed()).click({ detail: 0 })).toBe(1);                                            // 1
    { const h = await pressed(); h.setSel(sel({ collapsed: true, ao: 2, fo: 2 })); expect(h.click()).toBe(1); }   // 2 접힘
    { const h = await pressed(); h.setSel(sel({ text: '' })); expect(h.click()).toBe(1); }                     // 2 글자 0
    { const h = await pressed(); h.setSel(PICKED({ hits: false })); expect(h.click()).toBe(1); }              // 3
    expect((await pressed()).click({ target: control })).toBe(1);                                       // 4 조작부
    expect((await pressed()).click({ target: editable })).toBe(1);                                      // 4 편집 가능
    { const h = await harness(); h.setSel(PICKED()); h.down(); h.up(); expect(h.click()).toBe(1); }          // 5 누를 때 = 클릭 때
    { const h = await harness(); h.setSel(PICKED()); expect(h.click({ pointerId: 5 })).toBe(1); }            // 기록 없음 + 1 ~ 4 참
  });

  it('4-2 규칙 5 갈래 — 되돌린 끌기 = 0회 · 가만히 누름 = 1회 · 움직였지만 선택 그대로 = 1회 · 노드는 객체로 비교', async () => {
    { const h = await harness(); h.setSel(PICKED()); h.down(); h.setSel(PICKED({ fo: 5 })); h.move(); h.setSel(PICKED()); h.up(); expect(h.click()).toBe(0); }
    { const h = await harness(); h.setSel(PICKED()); h.down(); h.up(); expect(h.click()).toBe(1); }
    { const h = await harness(); h.setSel(PICKED()); h.down(); h.move(); h.move(); h.up(); expect(h.click()).toBe(1); }
    { const h = await harness(); h.setSel(sel({ a: nodeA, f: nodeA })); h.down(); h.setSel(sel({ a: nodeA2, f: nodeA2 })); h.up(); expect(h.click()).toBe(0); }
    { const h = await harness(); h.setSel(sel({ a: nodeB, f: nodeB })); h.down(); h.up(); expect(h.click()).toBe(1); }
  });

  it('4-3 누름 기록 상태 — 소비 · 보존 · 취소 · 끝남 정리 · detail 0 · pointerId 없는 클릭', async () => {
    const h = await harness();
    h.down(1); h.down(2);
    expect([...h.records().keys()].sort()).toEqual([1, 2]);
    h.up(1); h.click({ pointerId: 1 });
    expect([...h.records().keys()]).toEqual([2]);                     // 클릭은 제 기록만 지운다
    h.cancel(2);
    expect(h.records().size).toBe(0);                                  // 취소가 그 기록을 지운다
    h.down(3); h.up(3);
    expect(h.records().get(3)?.ended).toBe(true);
    h.down(4);
    expect([...h.records().keys()]).toEqual([4]);                      // 다음 누름이 끝난 기록을 정리 · 진행 중은 남김
    h.click({ detail: 0, pointerId: 4 });
    expect([...h.records().keys()]).toEqual([4]);                      // detail 0 은 기록을 건드리지 않는다
    h.up(4); h.down(5); h.up(5);                                       // 5 누름이 끝난 4 를 정리
    expect([...h.records().keys()]).toEqual([5]);
    h.click({ pointerId: undefined });
    expect(h.records().size).toBe(0);                                  // pointerId 없는 클릭 = 가장 최근에 끝난 기록과 짝
    // pointerId 없는 클릭 — 진행 중 기록은 건드리지 않고, 끝난 기록이 둘이면 가장 최근에 끝난 것
    const n = await harness();
    n.down(1); n.down(2); n.up(1);
    n.click({ pointerId: undefined });
    expect([...n.records().keys()]).toEqual([2]);
    n.cancel(2); n.down(3); n.down(4); n.up(4); n.up(3);
    n.click({ pointerId: undefined });
    expect([...n.records().keys()]).toEqual([4]);
    // 클릭 없이 끝난 터치 기록 뒤 마우스 끌기 → 마우스 클릭은 제 기록으로 판정
    const t = await harness();
    t.setSel(CARET()); t.down(9); t.up(9);
    t.down(1); t.setSel(PICKED()); t.up(1);
    expect(t.click({ pointerId: 1 })).toBe(0);
  });

  it('4-4 bindAdminContextMenu — 슈퍼관리자 로그인 동안만 <html data-ctx-menu="open">', async () => {
    const { bindAdminContextMenu } = await import('../../../../frontend/src/utils/text-select');
    const mkDoc = () => { const attrs = new Map<string, string>(); return { attrs, doc: { documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v), removeAttribute: (k: string) => attrs.delete(k) } } as any }; };
    const { attrs, doc } = mkDoc();
    let state: any = { isAuthenticated: false, user: null };
    const subs: Array<(s: any) => void> = [];
    const store = { getState: () => state, subscribe: (fn: any) => { subs.push(fn); return () => {}; } };
    const emit = (s: any) => { state = s; subs.forEach((fn) => fn(s)); };
    bindAdminContextMenu(store, doc);
    expect(attrs.get('data-ctx-menu')).toBeUndefined();
    emit({ isAuthenticated: true, user: { userType: 'super_admin' } });
    expect(attrs.get('data-ctx-menu')).toBe('open');
    emit({ isAuthenticated: true, user: { userType: 'company_admin' } });
    expect(attrs.get('data-ctx-menu')).toBeUndefined();
    emit({ isAuthenticated: true, user: { userType: 'super_admin' } });
    emit({ isAuthenticated: false, user: { userType: 'super_admin' } });
    expect(attrs.get('data-ctx-menu')).toBeUndefined();
    emit({ isAuthenticated: true, user: null });
    expect(attrs.get('data-ctx-menu')).toBeUndefined();
    const second = mkDoc();
    bindAdminContextMenu({ getState: () => ({ isAuthenticated: true, user: { userType: 'super_admin' } }), subscribe: () => () => {} }, second.doc);
    expect(second.attrs.get('data-ctx-menu')).toBe('open');            // 처음 상태도 바로 적용
  });

  it('5 index.html 인라인 스크립트(격리 실행) — data-ctx-menu=open 만 우클릭 통과 · F12 등은 늘 막음', async () => {
    const { runInNewContext } = await import('vm');
    const script = /<script>([\s\S]*?)<\/script>/.exec(indexHtml())?.[1] || '';
    expect(script).toContain('contextmenu');
    const run = (attr: string | null) => {
      const L: Record<string, (e: any) => void> = {};
      const document = { addEventListener: (t: string, fn: any) => { L[t] = fn; }, documentElement: { getAttribute: (k: string) => (k === 'data-ctx-menu' ? attr : null) } };
      runInNewContext(script, { document });
      const fire = (t: string, e: any) => { let prevented = false; L[t]({ ...e, preventDefault: () => { prevented = true; } }); return prevented; };
      return {
        ctx: fire('contextmenu', {}),
        f12: fire('keydown', { key: 'F12' }),
        inspect: fire('keydown', { key: 'I', ctrlKey: true, shiftKey: true }),
        copy: fire('keydown', { key: 'c', ctrlKey: true }),
        paste: fire('keydown', { key: 'v', ctrlKey: true }),
      };
    };
    expect(run('open')).toEqual({ ctx: false, f12: true, inspect: true, copy: false, paste: false });
    for (const a of [null, '', 'closed']) expect(run(a)).toEqual({ ctx: true, f12: true, inspect: true, copy: false, paste: false });
  });
});

// ── R108 칸 폭 판정 한 곳(★ 2026-11-25 C163 · 설계서 docs/2026-11-25-phone-width-root-design.md §5) ──
describe('R108 받는 값을 칸에 넣는 자리는 칸 폭을 본다 — 번호 = utils/column-width.ts 한 곳 · 하한만 있는 판정 0', () => {
  const JUDGE = /\b(fitsVarchar|fitsPhoneColumn|isAcceptablePhoneDigits|varcharFitsSql)\(/;
  const beFiles = () => sourceFiles(BE, /\.ts$/).filter((f) => f !== 'utils/column-width.ts');

  /** SQL 글자에서 주석(-- 줄 · /* *\/)을 걷는다 · 작은따옴표 글자 안은 그대로 */
  function stripSqlComments(sql: string): string {
    let out = '';
    for (let i = 0; i < sql.length;) {
      const c = sql[i];
      if (c === "'") { const j = sql.indexOf("'", i + 1); const e = j < 0 ? sql.length : j + 1; out += sql.slice(i, e); i = e; continue; }
      if (c === '-' && sql[i + 1] === '-') { const j = sql.indexOf('\n', i); i = j < 0 ? sql.length : j; continue; }
      if (c === '/' && sql[i + 1] === '*') { const j = sql.indexOf('*/', i + 2); i = j < 0 ? sql.length : j + 2; out += ' '; continue; }
      out += c; i++;
    }
    return out;
  }
  /** 소스의 템플릿 글자마다 { raw = 원문(${} 자리 = 표식 '${}') · sql = SQL 주석 걷은 글자 } — 구문 트리라 TS 주석 속 글자는 빠진다 */
  function sqlTemplateTexts(src: string, file: string): Array<{ raw: string; sql: string }> {
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const out: Array<{ raw: string; sql: string }> = [];
    const text = (n: { rawText?: string; text: string }) => n.rawText ?? n.text;
    const visit = (n: ts.Node) => {
      let raw: string | null = null;
      if (ts.isNoSubstitutionTemplateLiteral(n)) raw = text(n);
      else if (ts.isTemplateExpression(n)) raw = [text(n.head), ...n.templateSpans.map((sp) => '${}' + text(sp.literal))].join('');
      if (raw !== null) out.push({ raw, sql: stripSqlComments(raw) });
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
  }
  /**
   * INSERT 문장 읽기 한 곳(★ Codex 구현 4R — 시험 2 · 7 이 같은 결과를 쓴다 · 둘이 다른 식으로 읽으면 그 틈으로 문장이 빠진다).
   * 모든 「INSERT INTO」 = 읽힘(표 · 열 · 열 목록 뒤 글자) 또는 못 읽음(머리 글자) 둘 중 하나. 읽는 꼴 = 표 이름(따옴표 · 스키마 없음) 또는 ${} · AS 별칭 선택 · 열 목록.
   */
  type InsertRead = { ok: true; table: string; cols: string[]; tail: string } | { ok: false; head: string };
  function readInserts(sql: string): InsertRead[] {
    const out: InsertRead[] = [];
    for (const m of sql.matchAll(/INSERT\s+INTO\b/gi)) {
      const rest = sql.slice(m.index!);
      const p = rest.match(/^INSERT\s+INTO\s+([a-z0-9_]+|\$\{\})(?:\s+AS\s+[a-z_]\w*)?\s*\(([^)]*)\)/i);
      if (p) out.push({ ok: true, table: p[1] === '${}' ? '${table}' : p[1], cols: p[2].split(',').map((x) => x.trim().replace(/\$\{\}/g, '').toLowerCase()).filter(Boolean), tail: rest.slice(p[0].length) });
      else out.push({ ok: false, head: rest.replace(/\s+/g, ' ').slice(0, 90) });
    }
    return out;
  }
  /**
   * 한 행이 확실한 문장 = 열 목록 바로 뒤 「VALUES ( … )」 괄호 하나(그 뒤에 쉼표로 이은 괄호 없음).
   * ★ Codex 구현 5R(이 부류 다섯 번째) — 여러 행 꼴(SELECT · unnest · VALUES ${} · 괄호 여럿 · WITH …)을 하나씩 알아보지 않고 판정을 뒤집었다:
   *   한 행이 확실한 것만 빼고 전부 「여러 행 가능」으로 세어 분류를 요구한다(새 꼴이 나와도 기본값 = 센다).
   */
  function isSingleRow(tail: string): boolean {
    const m = tail.match(/^\s*VALUES\s*\(/i);
    if (!m) return false;
    let depth = 0;
    let i = m[0].length - 1;
    for (; i < tail.length; i++) {
      const c = tail[i];
      if (c === "'") { const j = tail.indexOf("'", i + 1); i = j < 0 ? tail.length : j; continue; }
      if (c === '(') depth++;
      else if (c === ')') { depth--; if (depth === 0) break; }
    }
    // 괄호 뒤 = 허용 목록(문장 끝 · ; · 감싼 괄호 닫힘 · ON CONFLICT · RETURNING)만 한 행 · 그 밖(쉼표 · UNION · ${} 등) = 센다(Codex 구현 6R)
    return depth === 0 && /^\s*($|;|\)|ON\s+CONFLICT\b|RETURNING\b)/i.test(tail.slice(i + 1));
  }
  const isMultiRow = (r: { tail: string }) => !isSingleRow(r.tail);
  /** 달러 따옴표($$ · $이름$ · 그 안의 -- 를 주석으로 걷게 된다) — `$${번호}` 자리표는 제외 · 원문에서 찾는다 */
  const DOLLAR_QUOTE = /\$\$(?!\{\})|\$[A-Za-z_]\w*\$/;
  /** 이름이 names 인 함수를 부르는 호출식 수(구문 트리 · 이름 뒤 공백 · 주석 무관 · 주석 속 예시 0) */
  function countCallsNamed(src: string, file: string, names: ReadonlySet<string>): number {
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    let n = 0;
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const e = node.expression;
        const name = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : '';
        if (names.has(name)) n++;
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return n;
  }

  const QUEUE_FN = new Set(['insertTestSmsQueue', 'insertBrandQueue', 'insertAlimtalkQueue', 'bulkInsertSmsQueue', 'buildSmsQueueInsert']);
  /**
   * ★ Codex 구현 1R ~ 4R 같은 부류(추출기가 코드 모양에 따라 하나씩 놓친다) → 구조: 추출기가 셀 수 없는 꼴 자체를 계약 위반으로.
   *   ① readInserts 가 못 읽는 INSERT(따옴표 · 스키마 이름 · 열 목록 없음 · 그 밖) ② 달러 따옴표 SQL
   *   ③ 큐 함수를 직접 호출이 아닌 방식으로 쓰는 곳(별칭 import · 이름 바꾼 구조 분해 · 값으로 넘김 · call · apply · bind)
   *   큐 함수를 정의하는 파일(utils/sms-queue.ts)도 ① ② 는 그대로 보고, ③ 에서 그 함수 선언 이름만 뺀다(Codex 구현 4R).
   */
  function untrackableShapes(src: string, file: string): string[] {
    const out: string[] = [];
    for (const { raw, sql } of sqlTemplateTexts(src, file)) {
      for (const r of readInserts(sql)) if (!r.ok) out.push(`insert|${r.head}`);
      if (DOLLAR_QUOTE.test(raw)) out.push('dollar-quote');
    }
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const visit = (n: ts.Node) => {
      if (ts.isIdentifier(n) && QUEUE_FN.has(n.text)) {
        const p = n.parent;
        const directCall = ts.isCallExpression(p) && p.expression === n;
        const methodCall = ts.isPropertyAccessExpression(p) && p.name === n && ts.isCallExpression(p.parent) && p.parent.expression === p;
        const plainImport = ts.isImportSpecifier(p) && !p.propertyName;
        const plainBinding = ts.isBindingElement(p) && !p.propertyName && p.name === n;
        const declaredHere = file === 'utils/sms-queue.ts' && ts.isFunctionDeclaration(p) && p.name === n;
        if (!(directCall || methodCall || plainImport || plainBinding || declaredHere)) out.push(`queue-ref|${n.text}`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
  }

  it('0 추출기 자체 — SQL 주석 속 문장 0 · 주석 낀 문장 1 · 같은 문장 둘 = 2 · 이름 뒤 공백 · 주석 낀 호출 = 1 · 주석 속 호출 0 · 셀 수 없는 꼴은 잡힌다(Codex 구현 2R · 3R)', () => {
    const odd = [
      'import { bulkInsertSmsQueue as enqueue } from "./sms-queue";',
      'const { insertBrandQueue: ib } = await import("./sms-queue");',
      'bulkInsertSmsQueue.call(null, [], [], true);',
      'const f = insertAlimtalkQueue;',
      'const q1 = `INSERT INTO "campaign_send_staging" (phone) SELECT 1`;',
      'const q2 = `INSERT INTO public.campaign_send_staging (phone) SELECT 1`;',
      'const q3 = `DO $$ BEGIN INSERT INTO t (phone) SELECT 1; -- x\n END $$`;',
      'const q4 = `SELECT $body$ x $body$`;',
      'const ok = `INSERT INTO t AS a (phone) SELECT 1 WHERE id = $${n}`; insertTestSmsQueue("p"); const { bulkInsertSmsQueue } = await import("./sms-queue");',
      'export async function bulkInsertSmsQueue() {}',
    ].join('\n');
    expect(untrackableShapes(odd, 'x.ts').sort()).toEqual([
      'dollar-quote', 'dollar-quote', 'insert|INSERT INTO "campaign_send_staging" (phone) SELECT 1', 'insert|INSERT INTO public.campaign_send_staging (phone) SELECT 1',
      'queue-ref|bulkInsertSmsQueue', 'queue-ref|bulkInsertSmsQueue', 'queue-ref|bulkInsertSmsQueue', 'queue-ref|insertAlimtalkQueue', 'queue-ref|insertBrandQueue',
    ].sort());
    // 큐 함수 선언 이름은 큐 모듈 파일에서만 예외(Codex 구현 4R)
    expect(untrackableShapes('export async function bulkInsertSmsQueue() {}', 'utils/sms-queue.ts')).toEqual([]);
    // 시험 2 · 7 이 같은 읽기 함수: AS 별칭 뒤 SELECT = 여러 행 문장 1건(Codex 구현 4R)
    const aliased = readInserts(sqlTemplateTexts('const a = `INSERT INTO t AS a (phone) SELECT x.phone FROM s x`;', 'x.ts')[0].sql);
    expect(aliased.map((r) => (r.ok ? [r.table, r.cols, isMultiRow(r)] : r.head))).toEqual([['t', ['phone'], true]]);
    // 한 행이 확실한 것만 뺀다(Codex 구현 5R): 괄호 하나 = 한 행 · 괄호 둘 · WITH · VALUES ${} = 여러 행 가능
    const multiOf = (q: string) => readInserts(sqlTemplateTexts(`const q = \`${q}\`;`, 'x.ts')[0].sql).map((r) => r.ok && isMultiRow(r));
    expect(multiOf("INSERT INTO t (phone, name) VALUES ($1, 'a,(b)') ON CONFLICT DO NOTHING")).toEqual([false]);
    expect(multiOf('INSERT INTO t (phone) VALUES ($1), ($2)')).toEqual([true]);
    expect(multiOf('INSERT INTO t (phone) WITH s AS (SELECT 1) SELECT x FROM s')).toEqual([true]);
    expect(multiOf('INSERT INTO t (phone) VALUES ${v}')).toEqual([true]);
    expect(multiOf('INSERT INTO t (phone) VALUES ($1::text) UNION ALL SELECT phone FROM r')).toEqual([true]);
    expect(multiOf('INSERT INTO t (phone) VALUES ($1)${more}')).toEqual([true]);
    expect(multiOf('WITH ins AS (INSERT INTO t (phone) VALUES ($1)) SELECT 1')).toEqual([false]);
    expect(multiOf('INSERT INTO t (phone) VALUES ($1) RETURNING id')).toEqual([false]);
    const src = [
      'const a = `INSERT INTO t (phone) SELECT u.p FROM unnest($1::text[]) u(p)`;',
      'const b = `INSERT INTO t (phone) SELECT u.p FROM unnest($1::text[]) u(p)`;',
      'const c = `-- INSERT INTO t (phone) SELECT 1\n SELECT 1`;',
      'const d = `INSERT INTO t (phone) /* 메모 */ SELECT x.phone FROM s x`;',
      '// const e = `INSERT INTO t (phone) SELECT 1`;',
      'bulkInsertSmsQueue /* 출처 */ ([], [], true); q.bulkInsertSmsQueue([]); // bulkInsertSmsQueue([])',
    ].join('\n');
    const reads = sqlTemplateTexts(src, 'x.ts').flatMap(({ sql }) => readInserts(sql));
    expect(reads.filter((r) => r.ok && isMultiRow(r)).length).toBe(3);
    expect(countCallsNamed(src, 'x.ts', new Set(['bulkInsertSmsQueue']))).toBe(2);
  });

  /** 하한(8 · 10)만 있는 길이 판정 면제 — 키 = 파일|식 · 값 = 왜 칸 폭을 볼 필요가 없나 */
  const LOWER_ONLY_OK: Record<string, string> = {
    'utils/agency-send-intake.ts|cb.length >= 8': '고객별 회신번호 = 넣기 전 등록 발신번호 대조(varchar(20) 표)가 21자 이상을 미등록으로 반려 · 칸에 닿지 않는다(설계서 D5\')',
    'utils/agency-send-intake.ts|cb.length < 8': '원스텝 · 메일 분석 = 회신 열 값이 등록 발신번호 대조를 지나야 접수된다 · 칸에 닿지 않는다(설계서 D5\')',
    'utils/proposal-trial.ts|p.length >= 8': '회사 등록 발신번호 표(varchar(20))를 읽기만 한다 · 칸에 넣지 않는다',
    'utils/journey-callback.ts|d.length >= 8': '고른 회신번호를 회사 등록 발신번호와 비교만 한다 · 칸에 넣지 않는다',
    'utils/proposal-trial.ts|d.length >= 10': '화면 표시용 가림(010-****-0000) · 칸에 넣지 않는다',
    'utils/planner-recheck.ts|mfa.length < 10': '2차 인증 번호와 비교만 한다 · 칸에 넣지 않는다',
  };

  it('1 하한(8 · 10)만 있는 번호 길이 판정 = 0 · 같은 식에 상한이 있거나 면제(이유)뿐 · 낡은 면제 0', () => {
    // 번호 판정 = 이름이 번호 꼴(phone · cb · d · p · digits …)이거나 그 줄이 번호를 다룬다(phone · callback 낱말) · 비밀번호 · 글 길이는 대상 아님
    const LOWER = /\b([A-Za-z_]\w*)\.length\s*(<|>=)\s*(8|10)\b/g;
    const PHONE_NAME = /^(phone|cb|p|d|digits|clean|cleaned|callback|tel|mobile)$/;
    const PHONE_LINE = /phone|Phone|callback|Callback/;
    const hits: string[] = [];
    for (const f of beFiles()) {
      for (const line of stripComments(be(f)).split('\n')) {
        for (const m of line.matchAll(LOWER)) {
          if (!PHONE_NAME.test(m[1]) && !PHONE_LINE.test(line)) continue;
          const both = line.match(new RegExp(`\\b${m[1]}\\.length\\s*(<|<=|>|>=)\\s*\\d+`, 'g')) || [];
          if (both.length >= 2) continue;   // 같은 식에 상한도 있다(예: >= 10 && <= 11)
          hits.push(`${f}|${m[0].replace(/\s+/g, ' ')}`);
        }
      }
    }
    const uniq = [...new Set(hits)].sort();
    expect(uniq.filter((k) => !LOWER_ONLY_OK[k])).toEqual([]);
    expect(Object.keys(LOWER_ONLY_OK).filter((k) => !uniq.includes(k))).toEqual([]);
  });

  /** 번호 칸에 여러 행을 넣는 문장(파일|표) 분류 = [문장 수, 이유] — ct = 그 파일이 판정 함수를 부른다 · 그 밖 = 값의 출처가 이미 칸 폭 안(이유)
   *  문장 수까지 대조한다: 분류된 파일에 판정 없는 문장이 하나 더 생겨도 빨간불(Codex 구현 1R #3) → 새 문장을 보고 수 · 이유를 고친다 */
  const MULTI_ROW: Record<string, [number, string]> = {
    'routes/campaigns.ts|campaign_send_staging': [1, 'ct'],
    'utils/address-book-insert.ts|address_books': [1, 'ct'],
    'utils/agency-send-intake.ts|agency_send_recipients': [1, 'ct'],
    'utils/extraction-keep.ts|campaign_send_staging': [1, 'ct'],
    'routes/dm.ts|campaign_send_staging': [1, '고객 표(customers.phone · callback = varchar(20)) 에서 고른 수신자'],
    'routes/upload.ts|unsubscribes': [1, '고객 표 번호 복사'],
    'utils/ad-send-gate.ts|ad_send_marks': [2, '적재 표 · 입구 판정(R108-3)을 거친 번호 · 앞 줄 복사'],
    'utils/agency-send-worker.ts|campaign_send_staging': [1, '대행 명단 표(agency_send_recipients = 접수 코어 판정 뒤) 복사'],
    'utils/ask-segments.ts|campaign_send_staging': [1, '고객 표에서 고른 수신자'],
    'utils/bito-sender-sync.ts|bito_sender_sync': [1, '회사 등록 발신번호 표(varchar(20)) 번호'],
    'utils/campaign-stop.ts|campaign_stopped_recipients': [1, '발송 큐 행 번호(dest_no = varchar(20)) 복사'],
    'utils/campaign-split.ts|campaign_send_staging': [1, '나눠 보내기 고정 명단(고객 표 번호)'],
    'utils/campaign-split.ts|campaign_split_members': [1, '고객 표에서 고른 수신자'],
    'utils/dm/dm-interaction.ts|dm_winners': [1, '한 건(응답 한 줄) · 여러 행 아님(INSERT … SELECT 매개변수 · 한 건 자리 목록 = 설계서 §8)'],
    'utils/fatigue-guard.ts|send_fatigue_daily': [1, '보낸 큐 행 번호(dest_no = varchar(20))'],
    'utils/inbound-sms.ts|inbound_messages': [3, '받은 문자 행 복사'],
    'utils/journey-entry-ledger.ts|journey_entry_ledger': [4, '고객 표 번호 복사'],
    'utils/journey-trigger-watcher.ts|journey_entry_ledger': [1, '고객 표 번호 복사'],
    'utils/operator-recipients.ts|campaign_send_staging': [1, '고객 표에서 고른 수신자'],
    'utils/same-phone-consent.ts|sync_consent_marks': [2, '싱크 번호 = normalize.ts normalizePhone(휴대폰 꼴 12자 이하만)'],
    'utils/same-phone-consent.ts|sync_consent_stage': [1, '싱크 번호 = normalize.ts normalizePhone(휴대폰 꼴 12자 이하만)'],
    'utils/sms-queue.ts|${table}': [4, '발송 큐 CT · 값 = 적재 표 · 고객 표 · 대행 명단 · 입구 판정(R108-3)을 거친 목록'],
    'utils/sync-unsubscribes.ts|unsubscribes': [4, '고객 표 번호 복사'],
    'utils/unsubscribe-helper.ts|unsubscribes': [4, '고객 표 번호 복사 · 한 번호 매개(수동 등록 = normalize.ts 휴대폰 꼴 · 080 = isAcceptablePhoneDigits)'],
  };

  it('2 번호 칸에 여러 행을 넣는 문장(소스 추출) = 파일 · 표마다 문장 수까지 분류 · ct 는 그 파일이 판정 함수를 부른다 · 새 자리 · 없어진 분류 = 실패', () => {
    const PHONE_COL = (c: string) => /(phone|callback|dest_no|call_back)/.test(c) && !/(_column|_mode|^use_|_yn$|_at$|_count$|_id$)/.test(c);
    const found = new Map<string, number>();
    for (const f of beFiles()) {
      // 문장 = 소스의 템플릿 글자(구문 트리 · ${} 자리는 표식) · SQL 주석(-- · /* */)을 걷은 뒤 센다(주석 속 문장 0 · 주석 낀 문장 1 · Codex 구현 2R #2)
      for (const { sql } of sqlTemplateTexts(be(f), f)) {
        for (const r of readInserts(sql)) {
          if (!r.ok || !r.cols.some(PHONE_COL) || !isMultiRow(r)) continue;   // 못 읽는 문장 = 시험 7 이 잡는다(같은 읽기 함수)
          found.set(`${f}|${r.table}`, (found.get(`${f}|${r.table}`) || 0) + 1);
        }
      }
    }
    expect(Object.fromEntries([...found].sort())).toEqual(Object.fromEntries(Object.entries(MULTI_ROW).map(([k, [n]]) => [k, n] as [string, number]).sort()));
    const ctMissing = Object.entries(MULTI_ROW).filter(([, [, why]]) => why === 'ct').map(([k]) => k.split('|')[0])
      .filter((f) => !JUDGE.test(stripComments(be(f))));
    expect(ctMissing).toEqual([]);
  });

  it('3 사용자 번호 목록 입구 = 필드마다 판정 글자(한 필드 판정을 지우면 빨간불)', () => {
    const want: Array<[string, string, string, RegExp[]]> = [
      ['routes/campaigns.ts', 'POST', '/direct-send/stage', [/varcharFitsSql\('u\.phone', PHONE_COLUMN_WIDTH\)/, /varcharFitsSql\('u\.callback', PHONE_COLUMN_WIDTH\)/]],
      ['routes/campaigns.ts', 'POST', '/direct-send', [/fitsPhoneColumn\(normalizePhone\(String\(r\?\.phone \?\? ''\)\)\)/]],
      ['routes/campaigns.ts', 'POST', '/brand-send', [/fitsPhoneColumn\(normalizePhone\(String\(x \?\? ''\)\)\)/, /fitsPhoneColumn\(resolvedCallback\)/]],
      ['routes/address-books.ts', 'POST', '/', [/isAcceptablePhoneDigits\(phone\)/]],
      ['routes/address-books.ts', 'POST', '/:groupName/append', [/isAcceptablePhoneDigits\(phone\)/]],
    ];
    const missing: string[] = [];
    for (const [f, method, path, pats] of want) {
      const b = routeBlocks(stripComments(be(f))).find((r) => r.method === method && r.path === path);
      for (const p of pats) if (!b || !p.test(b.body)) missing.push(`${method} ${path} ${p}`);
    }
    expect(missing).toEqual([]);
  });

  /** 발송 큐(MySQL dest_no · call_back = varchar(20)) 넣기 함수를 부르는 파일 = [호출 수, 번호 출처(칸 폭 안 · 입구 판정)] · 호출 수까지 대조(Codex 구현 1R #3) */
  const QUEUE_CALLERS: Record<string, [number, string]> = {
    'routes/campaigns.ts': [7, '테스트 번호(테스트 연락처 표) · 캠페인 발송(고객 표) · 옛 동기 · 브랜드 입구 판정(R108-3)'],
    'routes/dm.ts': [1, 'DM 테스트 = 10 ~ 11자 번호만'],
    'routes/spam-filter.ts': [1, '스팸 검사 기기 번호 표'],
    'utils/agency-send-worker.ts': [1, '대행 담당자(접수 코어 판정) · 대행 명단 표'],
    'utils/spam-probe.ts': [1, '스팸 검사 기기 번호 표'],
    'utils/spam-test-queue.ts': [1, '스팸 검사 기기 번호 표'],
    'utils/spam-fix/fix-run.ts': [1, '스팸 검사 기기 번호 표'],
    'utils/brand-message.ts': [2, '브랜드 입구 판정(R108-3)을 거친 번호'],
    'utils/direct-send-processor.ts': [3, '적재 표(R108-3 판정 · 칸 폭 안)'],
    'utils/auto-campaign-worker.ts': [2, '고객 표'],
    'utils/system-alimtalk.ts': [1, '인증번호 받는 번호 = 계정 2차 인증 번호(users.mfa_phone varchar(20)) · 발신 인증 번호(sender-auth.ts 가 sender_auth_challenges.phone varchar(20) 에 먼저 넣는다)'],
    'utils/sms-notice.ts': [2, '한줄로 문자 CT(C176) · 받는 번호 = 각 기능 설정 값(운영 경보 = 설정 값 한 건 · 대행 담당자 = agencyManagerPhones 판정 · 승인 · 운영자 번호 등 한 건 자리 · 자동발송 알림 번호는 서버 상한 없음 = 설계서 §8 한 건 자리 목록)'],
  };

  it('5 발송 큐 넣기 호출(소스 추출) = 파일마다 호출 수까지 분류 · 새 호출 · 없어진 분류 = 실패', () => {
    // 호출 = 구문 트리의 호출식(이름 뒤 공백 · 주석이 끼어도 · 주석 속 예시는 0 · Codex 구현 2R #3) · 다른 모양으로 쓰면 시험 7 이 잡는다
    const found: Record<string, number> = {};
    for (const f of beFiles()) {
      if (f === 'utils/sms-queue.ts') continue;
      const n = countCallsNamed(be(f), f, QUEUE_FN);
      if (n > 0) found[f] = n;
    }
    expect(Object.fromEntries(Object.entries(found).sort())).toEqual(Object.fromEntries(Object.entries(QUEUE_CALLERS).map(([k, [n]]) => [k, n] as [string, number]).sort()));
  });

  /**
   * 셀 수 없는 꼴 면제 = 파일|문장 머리(공백 접은 앞 90자) → [나온 수, 이유] · 나온 수까지 대조(같은 파일 · 표에 새 문장이 생기면 빨간불 · Codex 구현 4R)
   *   그 밖의 셀 수 없는 꼴 = 실패. 큐 함수를 정의하는 파일(utils/sms-queue.ts)도 본다(선언 이름만 예외).
   */
  const UNTRACKABLE_OK: Record<string, [number, string]> = {
    'utils/journey-lineage.ts|insert|INSERT INTO journeys SELECT (jsonb_populate_record(NULL::journeys, to_jsonb(j) || $2::json':
      [1, '같은 표 행 복사(열 목록 없음) · 덮는 값 = 코드가 정한 아이디 · 상태 · 이름 · 시각 · 통계(번호 칸 = 원래 행 값 = 칸 폭 안)'],
    'utils/journey-lineage.ts|insert|INSERT INTO journey_steps SELECT (jsonb_populate_record(NULL::journey_steps, to_jsonb(s) |':
      [1, '같은 표 행 복사(열 목록 없음) · 덮는 값 = 아이디 · 여정 아이디 · 시각'],
  };

  it('7 추출기가 셀 수 없는 꼴 = 면제(이유 · 나온 수)뿐 — 못 읽는 INSERT · 달러 따옴표 SQL · 큐 함수 별칭 · 값 참조 · call · apply(Codex 구현 3R · 4R)', () => {
    const found: Record<string, number> = {};
    for (const f of beFiles()) for (const k of untrackableShapes(be(f), f)) found[`${f}|${k}`] = (found[`${f}|${k}`] || 0) + 1;
    expect(Object.fromEntries(Object.entries(found).sort())).toEqual(Object.fromEntries(Object.entries(UNTRACKABLE_OK).map(([k, [n]]) => [k, n] as [string, number]).sort()));
  });

  it('6 화면 폭 상수 = 백엔드 폭 상수 · 알림톡 창이 적재 전에 그 상수로 뺀다', async () => {
    const be108 = await import('../column-width');
    const fe = await import('../../../../frontend/src/utils/recipient-paste');
    expect(fe.PHONE_COLUMN_WIDTH).toBe(be108.PHONE_COLUMN_WIDTH);
    const alim = stripComments(read(join(FE, 'components/AlimtalkSendModal.tsx')));
    expect(alim).toMatch(/recipients\.filter\(\(r\) => stagedPhoneFits\(r\.phone\)\)/);
    // 화면 판정 = 서버 적재와 같은 정리(글자면 숫자만 · 글자가 아니면 빈 값 · Codex 구현 1R #1) · 칸 값 = 서버가 넣던 글자(1R #2)
    expect([fe.stagedPhoneFits('010-0000-0000-0000-00'), fe.stagedPhoneFits('0'.repeat(21)), fe.stagedPhoneFits(12345678901234567890123), fe.stagedPhoneFits(null)]).toEqual([true, false, true, true]);
    expect([fe.stagedPhoneFits(['01000000001']), fe.stagedPhoneFits({ p: 1 })]).toEqual([false, false]);   // 서버 형식 400 → 화면이 그 행만 뺀다(구현 2R #1)
    expect([fe.toStageCell(['일반']), fe.toStageCell({ a: 1 }), fe.toStageCell(['a', 'b']), fe.toStageCell(null), fe.toStageCell(7)]).toEqual(['일반', '{"a":1}', '["a","b"]', null, 7]);
  });

  it('4 주소록 적재 CT 가 글자 칸 · 번호 칸 폭을 본다 · 두 라우트 catch 가 사용자 오류를 그 상태로 돌려준다', () => {
    const ins = stripComments(be('utils/address-book-insert.ts'));
    expect(ins).toContain('const W = ADDRESS_BOOK_WIDTH;');
    for (const field of ["over('$3::text', W.groupName)", "over('x.phone', PHONE_COLUMN_WIDTH)", "over('x.name', W.name)", "over('x.extra1', W.extra)", "over('x.extra2', W.extra)", "over('x.extra3', W.extra)"]) {
      expect(ins, field).toContain(field);   // 필드 하나 판정을 지우면 빨간불
    }
    expect(ins).toContain("'ADDRESS_BOOK_TEXT_TOO_LONG'");
    for (const path of ['/', '/:groupName/append']) {
      const b = routeBlocks(stripComments(be('routes/address-books.ts'))).find((r) => r.method === 'POST' && r.path === path)!;
      const c = b.body.slice(b.body.lastIndexOf('} catch'));
      expect(c, path).toMatch(/if \(respondUserError\(res, \w+\)\) return;/);
    }
  });
});

describe('R112 접수 이미지를 건에 나누는 판정은 저장이 요구하지 않는 짝 제약을 더하지 않는다 — 같은 첨부 = 여러 건(C167-B)', () => {
  it('1 같은 첨부를 다른 건 둘이 적으면 받는다 · 두 건이 같은 첨부 순번을 가진다 · 같은 건 안 두 번만 반려', async () => {
    const { matchAgencyUnitImages } = await import('../agency-send-workbook');
    expect(matchAgencyUnitImages([{ label: '내용13', names: ['①12-RD4'] }, { label: '내용14', names: ['①12-RD4'] }], ['12-RD4.jpg'], 3))
      .toEqual({ ok: true, assign: [[0], [0]] });
    expect(matchAgencyUnitImages([{ label: '내용13', names: ['①12-RD4', '②12-RD4'] }], ['12-RD4.jpg'], 3).ok).toBe(false);
  });

  it('2 호출부는 건마다 새 파일로 저장한다(같은 첨부를 공유해도 건의 이미지 경로가 겹치지 않는다)', () => {
    const w = stripComments(be('utils/agency-send-mail-worker.ts'));
    expect(w).toMatch(/for \(const ai of unitImageAssign\[ui\]\) \{\s*const saved = saveMmsImageBuffer\(unitAcct\.companyId, preparedImages\[ai\]\.buffer\);/);
  });
});

describe('R111 받는 분 화면은 나가는 글을 만드는 공용 합성(formatDate · 서버 messageUtils 거울)을 지난다 — 화면이 (광고) · 수신거부 줄을 따로 만들지 않는다(C167-A)', () => {
  // 꼬리 = 「무료(수신)거부」 바로 뒤 번호 끼움 · 머리 끼움 = 「(광고)」 바로 뒤 본문 끼움 · 머리 두 꼴 = SMS · LMS 머리 글자 둘을 한 줄에서 고름
  const FOOT = /무료\s*(수신)?\s*거부\s*(\$\{|['"`]\s*\+)/;
  const HEAD = /\(광고\)\s?(\n)?\$\{/;
  const PAIR = /['"`]\(광고\)['"`][\s\S]*['"`]\(광고\) ['"`]|['"`]\(광고\) ['"`][\s\S]*['"`]\(광고\)['"`]/;
  const OWNER = 'utils/formatDate.ts';

  it('1 화면 소스(시험 밖)에 인라인 머리 · 꼬리 합성 0줄 · 주인 = formatDate 한 곳', () => {
    const hits: string[] = [];
    for (const f of sourceFiles(FE, /\.(ts|tsx)$/)) {
      if (f === OWNER) continue;
      read(join(FE, f)).split('\n').forEach((l, i) => {
        const code = l.replace(/^\s*(\/\/|\*).*$/, '');
        if (FOOT.test(code) || HEAD.test(code) || PAIR.test(code)) hits.push(`${f}:${i + 1}`);
      });
    }
    expect(hits).toEqual([]);
    const owner = read(join(FE, OWNER));
    expect(owner).toMatch(/export function adPrefixFront\(/);
    expect(owner).toMatch(/export function adFooterFront\(/);
    expect(owner).toMatch(/const adPrefix = adPrefixFront\(msgType\);/);   // buildAdMessageFront 가 조각 함수를 지난다
  });

  it('2 한줄로 묻기 받는 분 화면 · 바이트 = 실제 080 · 보낼 본문으로 합성(가짜 번호 0)', () => {
    const page = read(join(FE, 'pages/AiAskPage.tsx'));
    expect(page).not.toContain("'0800000000'");
    expect(page).toContain('buildAdMessageFront(askSendBody(pickedBody), sendChannel, true, opt080.value)');
  });
});

describe('R113 사람이 낸 글을 시스템이 바꿔 승인을 받을 때 바꾸기 전 글로 승인할 자리가 그 갈래마다 있다 — 판정 한 곳 · 승인 대기 · 재승인 부름마다 표식(C167-C)', () => {
  /** setStatus( 부름 본문(괄호 짝) 목록 — 정의 줄은 뺀다 */
  const setStatusCalls = (src: string): string[] => {
    const out: string[] = [];
    let at = src.indexOf('setStatus(');
    while (at >= 0) {
      if (!src.slice(Math.max(0, at - 15), at).includes('function ')) {
        let depth = 0; let i = at + 'setStatus'.length;
        for (; i < src.length; i++) { const c = src[i]; if (c === '(') depth++; else if (c === ')') { depth--; if (depth === 0) break; } }
        out.push(src.slice(at, i + 1));
      }
      at = src.indexOf('setStatus(', at + 1);
    }
    return out;
  };

  it('1 워커가 승인 대기 · 재승인으로 바꾸는 부름마다 spamOverridable 키(고친 글이면 표식 · 아니면 null)', () => {
    const w = stripComments(be('utils/agency-send-worker.ts'));
    const toApproval = setStatusCalls(w).filter((c) => /^setStatus\(\s*[\w.]+\s*,\s*'(awaiting_approval|reapproval)'/.test(c));
    expect(toApproval.length).toBeGreaterThanOrEqual(3);
    for (const c of toApproval) expect(c, c.slice(0, 80)).toMatch(/spamOverridable:/);
    expect(w).toContain("rewriteChoiceMarker(savedVersion, String(row.original_content || ''), finalContent, firstTest)");
    expect(w).toContain("rewriteChoiceMarker(version, String(target.current_content || ''), finalContent, firstTest)");
  });

  it('2 고르는 판정 = spamOverrideOf 한 곳 · 로그인 · 링크 두 입구가 같은 CT(overrideSpamBlockTx · 한 트랜잭션 승인)', async () => {
    const { spamOverrideOf } = await import('../agency-send-actions');
    const mk = (status: string, current: string) => ({ status, content_version: 2, revision: 1, campaign_id: null, original_content: '처음', current_content: current,
      requested_at: new Date(Date.now() + 3 * 86_400_000), approval_requested_at: new Date(),
      last_test_result: { spamOverridable: { version: 2, submitted: '처음', checkedAt: new Date().toISOString(), submittedTested: true } } });
    for (const s of ['test_failed', 'awaiting_approval', 'reapproval']) expect(spamOverrideOf(mk(s, '고친 글')).ok, s).toBe(true);
    expect(spamOverrideOf(mk('awaiting_approval', '처음')).ok).toBe(false);
    const screen = stripComments(be('routes/agency-send.ts'));
    const link = stripComments(be('routes/agency-approve.ts'));
    expect(screen.slice(screen.indexOf("router.post('/:id/spam-override'"))).toMatch(/overrideSpamBlockTx\(\{[\s\S]*?via: 'screen'/);
    expect(link.slice(link.indexOf("router.post('/spam-override'"))).toMatch(/overrideSpamBlockTx\(\{[\s\S]*?via: 'link'/);
    const change = stripComments(be('utils/agency-send-change.ts'));
    const fn = change.slice(change.indexOf('export async function overrideSpamBlockTx('));
    expect(fn).toContain("status = 'approved'");
    expect(fn).toContain("status IN ('test_failed','awaiting_approval','reapproval')");
  });

  it('3 화면 두 곳(링크 · 로그인)이 같은 표시 함수(agencyChoiceView)를 쓴다', () => {
    expect(read(join(FE, 'pages/AgencyApprovePage.tsx'))).toContain('agencyChoiceView(r.status, r.choice, r.content)');
    expect(read(join(FE, 'components/agency/AgencySendDetail.tsx'))).toContain('agencyChoiceView(req.status, req.spamOverride, req.currentContent)');
  });
});

// ★ 2026-12-01 C170(그룹웨어 오류접수 넷 · 설계서 docs/2026-12-01-c170-groupware-four-tickets-design.md) — 기능 계약 = floating-menu-1201 · studio-scene-hint-1201 · journey-schedule-1201 · kakao-template-state-1201
describe('R114 떠 있는 메뉴는 줄 · 스크롤 칸 안에 그리지 않는다 — role="menu" = 공용 FloatingMenu(포털) 또는 실측 근거 줄(C170-D)', () => {
  const code = (f: string) => stripComments(read(join(FE, f)));
  const files = sourceFiles(FE, /\.(ts|tsx)$/).filter((f) => /role="menu"/.test(code(f))).sort();
  /** FloatingMenu 를 쓰지 않고 role="menu" 를 그리는 파일(늘리면 이유 · 근거는 2 가 다시 본다) */
  const ALLOW: Record<string, string> = {
    'components/direct-send/SendBar.tsx': 'D2 실측 정상(회신번호 메뉴 · 잘림 · 덮임 없음)',
    'components/DirectSendPanel.tsx': 'D2 실측 정상(변수 메뉴 · 잘림 · 덮임 없음)',
    'pages/DmBuilderPage.tsx': 'DmListRow = 부르는 곳 0(죽은 코드)',
  };
  it('1 role="menu" 를 그리는 파일 = FloatingMenu 를 부르거나 허용 줄', () => {
    expect(files.filter((f) => f !== 'components/common/FloatingMenu.tsx' && !(f in ALLOW) && !/<FloatingMenu\b/.test(code(f)))).toEqual([]);
  });
  it('2 허용 근거 = 지금도 맞다(근거가 사라지면 빨간불)', () => {
    for (const f of Object.keys(ALLOW)) expect(files, `${f} 에 role="menu" 가 없으면 목록에서 뺀다`).toContain(f);
    const all = sourceFiles(FE, /\.(ts|tsx)$/).map(code).join('\n');
    expect(all.match(/\bDmListRow\b/g)?.length).toBe(1);
    expect(code('components/direct-send/SendBar.tsx')).toContain('<div className="ds-callback-menu" role="menu">');
    expect(code('components/DirectSendPanel.tsx')).toContain('<div className="ds-var-menu" role="menu">');
  });
  it('3 같은 요소에 absolute 와 role="menu" = 죽은 코드 밖 0', () => {
    const bad: string[] = [];
    for (const f of files) {
      if (f === 'pages/DmBuilderPage.tsx') continue;
      for (const tag of code(f).match(/<[a-zA-Z][^<>]*role="menu"[^<>]*>/g) || []) if (/absolute/.test(tag)) bad.push(`${f}: ${tag.slice(0, 80)}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('R115 입력칸의 보임 · 열림을 그 칸 값에 묶지 않는다 — <details> 의 open = 이름 하나(C170-C)', () => {
  it('1 프론트 전수 = open 값에 값 식 · !! 0', () => {
    const bad: string[] = [];
    for (const f of sourceFiles(FE, /\.tsx$/)) {
      for (const m of stripComments(read(join(FE, f))).matchAll(/<details\b[^>]*\bopen=\{([^}]*)\}/g)) {
        if (!/^\s*[A-Za-z_$][\w$]*\s*$/.test(m[1])) bad.push(`${f}: open={${m[1]}}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('R116 칸 시점은 실행기와 같은 시간 축으로만 그리고 고친다 — 기준일 = 글자 · 화면 날짜 산수 0 · 날짜축 · 단발 칸 간격 편집기 0(C170-A)', () => {
  it('1 백엔드 anchor_date 읽기 = 전부 ::text 글자(쓰기 · 응답 덮어쓰기만 예외)', () => {
    const bad: string[] = [];
    for (const f of sourceFiles(BE, /\.ts$/)) {
      const s = stripComments(be(f));
      for (const m of s.matchAll(/\banchor_date\b/g)) {
        const i = m.index!;
        const before = s.slice(Math.max(0, i - 40), i);
        const lastTick = s.lastIndexOf('`', i);
        const sqlHead = lastTick >= 0 ? s.slice(lastTick, i) : '';
        const ok = s.startsWith('anchor_date::text', i)
          || /SET\s+$/.test(before)                                   // UPDATE ... SET anchor_date =
          || /\['$/.test(before)                                      // sets.push(['anchor_date', …])
          || s.startsWith('anchor_date: anchorDay', i)                // 응답 = 글자 덮어쓰기
          || (/INSERT INTO journeys\s*\(/.test(sqlHead) && !/SELECT/.test(sqlHead));
        if (!ok) bad.push(`${f}:${s.slice(0, i).split('\n').length} ${s.slice(i - 20, i + 30).replace(/\s+/g, ' ')}`);
      }
    }
    expect(bad).toEqual([]);
    // 여정 행 통째(*) 읽기 두 곳 = 기준일을 글자로 덮어써 돌려준다
    expect(be('utils/journey-builder.ts').split('anchor_date: anchorDay ?? null').length - 1).toBe(2);
  });
  it('2 프론트 = 기준일 · 칸 D-N 을 다루는 파일에 날짜 계산 식 0(서버 글자만 그린다)', () => {
    const bad = sourceFiles(FE, /\.(ts|tsx)$/).filter((f) => {
      const s = stripComments(read(join(FE, f)));
      return /anchorDate|anchor_date|anchorOffsetDays|anchor_offset_days/.test(s) && /new Date\(|\.setDate\(|\.getDate\(\)|Date\.UTC|toISOString/.test(s);
    });
    expect(bad).toEqual([]);
  });
  it('3 편집 창 = 날짜축 · 단발이면 간격 편집기를 그리지 않는다', () => {
    const s = stripComments(read(join(FE, 'components/journey/JourneyStepStudio.tsx')));
    const row = s.slice(s.indexOf('<Row name="보내는 때">'));
    const shot = row.indexOf("scheduleKind === 'one_shot' ? (");
    const anchor = row.indexOf("scheduleKind === 'date_anchor' ? (");
    const other = row.indexOf(') : (<>');
    expect(shot).toBeGreaterThanOrEqual(0);
    expect(anchor).toBeGreaterThan(shot);
    expect(other).toBeGreaterThan(anchor);
    expect(row.indexOf('onPatch({ delayHours: p.hours })')).toBeGreaterThan(other);
    expect(row.slice(anchor, other)).toContain('aria-label="기준일 며칠 전"');
    expect(row.slice(0, other)).not.toContain('delayHours');
  });
});

describe('R117 외부 상태 칸 쓰기 · 판정 · 표시 = CT 한 곳 — 세 칸 SET 은 kakao-template-state 밖 0 · 화면은 서버 state_view 만(C170-B)', () => {
  it('1 세 칸을 쓰는 SQL = CT 파일 밖 0(부르는 쪽은 imcTemplateStateSet 조각만)', () => {
    const bad: string[] = [];
    for (const f of sourceFiles(BE, /\.ts$/)) {
      if (f === 'utils/kakao-template-state.ts') continue;
      const s = stripComments(be(f));
      if (/\bimc_(template_status|dormant_yn|block_yn)\s*=\s*(\$|'|NULL\b)/i.test(s)) bad.push(f);
      if (/INSERT INTO kakao_templates\s*\([^)]*\bimc_/i.test(s)) bad.push(`${f} INSERT`);
    }
    expect(bad).toEqual([]);
  });
  it('2 화면 = 세 칸 값을 직접 보지 않는다', () => {
    expect(sourceFiles(FE, /\.(ts|tsx)$/).filter((f) => /\bimc_(template_status|dormant_yn|block_yn)\b/.test(stripComments(read(join(FE, f)))))).toEqual([]);
  });
});

// ★ 2026-12-03 C175(알림톡 오류접수 넷 · 설계서 docs/2026-12-03-c175-alimtalk-four-tickets-design.md §3-C · §3-D)
describe('R119 고정(sticky) 표 칸 배경 = 불투명 — 반투명이면 밑으로 지나가는 칸 글자가 비친다(C175-C)', () => {
  it('CUI 상수 · td/th className 의 sticky 칸 = 배경 있음 · 배경 · hover 배경에 투명도 0', () => {
    const cells: Array<[string, string]> = [];
    const ui = stripComments(read(join(FE, 'utils', 'console-ui.ts')));
    for (const m of ui.matchAll(/export const (CUI_\w+) = [`'"]([^`'"]*)[`'"]/g)) if (/\bsticky\b/.test(m[2])) cells.push([m[1], m[2]]);
    for (const f of sourceFiles(FE, /\.tsx$/)) {
      for (const m of stripComments(read(join(FE, f))).matchAll(/<t[dh]\b[^>]*?className=\{?[`'"]([^`'"]*)[`'"]/g)) {
        if (/\bsticky\b/.test(m[1])) cells.push([f, m[1]]);
      }
    }
    expect(cells.map(([k]) => k)).toEqual(expect.arrayContaining(['CUI_TH_STICKY', 'CUI_TD_STICKY']));
    const bad = cells.filter(([, c]) => {
      const bg = c.split(/\s+/).filter((t) => /^(?:[\w-]+:)*bg-/.test(t));
      return !bg.some((t) => /^bg-/.test(t)) || bg.some((t) => /\/\d|transparent/.test(t));
    });
    expect(bad).toEqual([]);
  });
});

describe('R120 사람이 보는 목록의 정렬 열쇠 = 배경 일꾼이 쓰지 않는 칸 — 일꾼이 쓰는 updated_at 으로 정렬하면 돌 때마다 순서가 흔들린다(C175-D)', () => {
  it('일꾼(utils/*-jobs.ts · *-sync.ts)이 updated_at 을 쓰는 표 × routes ORDER BY 의 그 표 updated_at = 0', () => {
    const workerTables = new Set<string>();
    for (const f of sourceFiles(BE, /\.ts$/).filter((f) => /^utils\/[^/]*-(jobs|sync)\.ts$/.test(f))) {
      for (const m of stripComments(be(f)).matchAll(/UPDATE\s+(\w+)\s+SET\b([\s\S]{0,800}?)\bWHERE\b/g)) {
        if (/\bupdated_at\s*=/.test(m[2])) workerTables.add(m[1]);
      }
    }
    expect([...workerTables]).toEqual(expect.arrayContaining(['kakao_templates', 'kakao_sender_profiles']));
    const hits: string[] = [];
    let scanned = 0;
    for (const f of sourceFiles(BE, /\.ts$/).filter((f) => f.startsWith('routes/'))) {
      // 정렬 상수(const X = '...')를 문장의 ${X} 자리에 펼쳐서 본다 — 상수로 뺀 ORDER BY 도 같은 검사(ALIMTALK_TEMPLATE_LIST_ORDER)
      const code = stripComments(be(f));
      const consts = new Map([...code.matchAll(/\bconst (\w+) = '([^'`]*)'/g)].map((m) => [m[1], m[2]]));
      for (const sql of code.replace(/\$\{(\w+)\}/g, (s, n) => consts.get(n) ?? s).split('`')) {
        const order = /\bORDER BY\b([\s\S]*?)(?:\bLIMIT\b|\bOFFSET\b|$)/i.exec(sql);
        if (!order || !/\bupdated_at\b/.test(order[1])) continue;
        scanned++;
        const alias = new Map<string, string>();
        let first = '';
        for (const m of sql.matchAll(/\b(?:FROM|JOIN)\s+(\w+)(?:\s+(?:AS\s+)?(?!ON\b|WHERE\b|LEFT\b|JOIN\b|INNER\b|ORDER\b|GROUP\b)(\w+))?/gi)) {
          if (!first) first = m[1];
          alias.set(m[2] || m[1], m[1]);
        }
        for (const m of order[1].matchAll(/(?:\b(\w+)\.)?updated_at\b/g)) {
          const table = m[1] ? alias.get(m[1]) : first;
          if (table && workerTables.has(table)) hits.push(`${f} ${table}`);
        }
      }
    }
    expect(scanned).toBeGreaterThan(0);   // 브랜드 템플릿 목록 등 = 일꾼이 안 쓰는 표의 updated_at 정렬(정상)
    expect(hits).toEqual([]);
  });
});

describe('R122 기능3 문안 검수 결과 = 검수한 글 · 종류 · 광고에 묶는다 — 흐름마다 따로 배선하면 새 흐름 · 고친 글 · 사람 글에 검수가 없거나 통과가 고정된다(C177)', () => {
  const fe = (rel: string) => stripComments(read(join(FE, rel)));

  it('T1 판정 checkCompliance 의 객체 반환 전부 = text · channel · isAd · completed 를 싣는다', () => {
    const sf = ts.createSourceFile('ai-orchestrator.ts', be('services/ai-orchestrator.ts'), ts.ScriptTarget.Latest, true);
    const fns = declarationsNamed(sf, 'checkCompliance').filter(ts.isFunctionDeclaration);
    expect(fns).toHaveLength(1);
    const returns: string[][] = [];
    const walk = (n: ts.Node): void => {
      if (ts.isReturnStatement(n) && n.expression && ts.isObjectLiteralExpression(n.expression)) {
        returns.push(n.expression.properties.map((p) => (p.name && ts.isIdentifier(p.name) ? p.name.text : '')));
      }
      if (n === fns[0] || !ts.isFunctionLike(n)) ts.forEachChild(n, walk);   // 안쪽 콜백의 return 은 판정 반환이 아니다
    };
    walk(fns[0]);
    expect(returns.length).toBeGreaterThanOrEqual(3);   // 5자 미만 · 성공 · 실패
    for (const names of returns) expect(names).toEqual(expect.arrayContaining(['text', 'channel', 'isAd', 'completed']));
  });

  it('T2 통과를 지어내는 자리 0 = backend 소스에서 passed: true 와 riskLevel 이 한 객체', () => {
    const fabricated = (code: string) => [...code.matchAll(/\{[^{}]*\}/g)].filter((m) => /\bpassed\s*:\s*true\b/.test(m[0]) && /\briskLevel\b/.test(m[0]));
    expect(fabricated("x = { passed: true, riskLevel: 'low', warnings: [] }")).toHaveLength(1);   // 아는 양성(옛 직접 쓴 문안 줄)
    const hits = sourceFiles(BE, /\.ts$/).flatMap((f) => fabricated(stripComments(be(f))).map((m) => `${f} ${m[0].slice(0, 60)}`));
    expect(hits).toEqual([]);
  });

  it('T3 화면이 검수 결과 칸을 직접 읽는 자리 0(읽기 = utils/copy-review.ts reviewOf · reviewTone 경유)', () => {
    const hits = sourceFiles(FE, /\.tsx?$/).flatMap((f) =>
      [...fe(f).matchAll(/\bcompliance\s*\??\.\s*(passed|riskLevel|warnings|suggestions)\b/g)].map((m) => `${f} ${m[1]}`));
    expect(hits).toEqual([]);
  });

  // 기능2 문안을 만드는 서버 파일 → 그 문안을 사람이 보는 화면(검수 CT 를 그려야 한다)
  const PRODUCER_SCREENS: Record<string, string[]> = {
    'routes/ai-line.ts': ['components/ai-line/LineResultCards.tsx'],   // AI 한줄로 · 한 줄로 묻기(같은 카드 부품)
    'utils/continuous-operator.ts': ['components/automarketing/ProposalDecisionCard.tsx'],
    'utils/automarketing-preview.ts': ['components/automarketing/OperatorPreviewModal.tsx'],
    'utils/planner-copy.ts': ['components/planner/PlannerConfirmView.tsx'],
    'routes/ai.ts': [],   // 옛 /operator/propose — 화면에서 닿는 길 0(AiLinePage 글 없으면 새 흐름 · 설계서 §10)
  };

  it('T4 문안을 만드는 서버 파일(기계 추출) = 표 열쇠 · 표 화면마다 검수 CT 를 그린다', () => {
    const DEF = new Set(['services/ai-orchestrator.ts', 'services/ai-line.ts']);
    const noStrings = (code: string) => code.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''");   // 안내 글 · 단가 열쇠('orchestrate')는 부르는 자리가 아니다
    const producers = sourceFiles(BE, /\.ts$/).filter((f) => !DEF.has(f)
      && /(?<![\w.])(?:orchestrate|orchestrateWithAI|runLineCompose)\b/.test(noStrings(stripComments(be(f)))));
    expect(producers.sort()).toEqual(Object.keys(PRODUCER_SCREENS).sort());
    for (const s of Object.values(PRODUCER_SCREENS).flat()) expect(fe(s), s).toMatch(/<CopyReviewBox\b|\buseCopyReview\(/);
  });

  it('T4 글 식 = 화면마다 검수에 넘기는 글 · 종류가 그 화면이 그리는 글(고른 안 · 고친 글) · 나가는 종류', () => {
    const lrc = fe('components/ai-line/LineResultCards.tsx');
    expect(lrc).toMatch(/const body = p\.bodyAt\(t\);/);
    expect(lrc).toMatch(/<CopyReviewBox text=\{body\} channel=\{cardChannel\(p, t\)\} isAd=\{p\.isAd\} \/>/);
    const pdc = fe('components/automarketing/ProposalDecisionCard.tsx');
    expect(pdc).toMatch(/const reviewChannel = effectiveFinal\?\.msgType \?\? channelName;/);
    // 서버 나가는 글과 다른 글(고친 글 · 나가는 글 없음) = 종류를 서버가 정한다(구현 1R #1 · 장문 승격 = 나가는 문안 확정 함수)
    expect(pdc).toMatch(/const typedCopy = !effectiveFinal \|\| effectiveBody !== effectiveFinal\.body;/);
    expect(pdc).toMatch(/useCopyReview\(\{\s*text: effectiveBody,\s*channel: typedCopy \? null : \(reviewChannel as AiLineChannel\),/);
    expect(pdc).toMatch(/request: typedCopy \? \{ key: proposal\.id, run: \(body\) => postCopyReview\(`\/api\/ai\/operator\/proposals\/\$\{proposal\.id\}\/review`, \{ body \}\) \}/);
    const opm = fe('components/automarketing/OperatorPreviewModal.tsx');
    expect(opm).toMatch(/const selBody = selFinal \? selFinal\.body : \(sel\?\.body \|\| sel\?\.message \|\| ''\);/);
    expect(opm).toMatch(/\{selFinal \? selFinal\.sent : selBody\}/);   // 그림도 같은 고르기
    expect(opm).toMatch(/<CopyReviewBox [^>]*text=\{selBody\} channel=\{selChannel as AiLineChannel\}/);
    // 직접 쓴 문안 입력칸 = 종류를 서버가 정한다(창 보관본 문맥 · 구현 1R #1)
    expect(opm).toMatch(/<CopyReviewBox text=\{body\} channel=\{null\} isAd\s*request=\{\{ key: `\$\{d\.previewId\}:\$\{d\.revision \?\? 0\}`, run: \(b\) => postCopyReview\('\/api\/ai\/operator\/continuous\/preview\/review', \{ preview_id: d\.previewId, body: b, window: mode \}\) \}\} \/>/);
    const pcv = fe('components/planner/PlannerConfirmView.tsx');
    expect(pcv).toMatch(/<CopyReviewBox lazy text=\{s\.sms\.rawText\.split\(DM_LINK_SENTINEL\)\.join\(''\)\} channel="LMS" isAd \/>/);
  });
});
