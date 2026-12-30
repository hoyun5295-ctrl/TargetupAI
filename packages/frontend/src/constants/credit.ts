import { Sparkles, Route, Smartphone, Layers, PenLine, Wand2, Repeat, Play, Send, Mail, Link2, ImagePlus, ShieldCheck, type LucideIcon } from 'lucide-react';
import { CREDIT_COSTS, CREDIT_UNIT_PRICE, creditTxDelta } from './credit.generated';

// ★ 2026-11-01 크레딧 컨트롤타워 §16-2(D1) — 단가 · 충전 단가 · 부가세 · 일일 분석 식 · 원장 증감 = 백엔드 CT 에서 만든 파일(손 수정 금지 · 시험 대조)
export { CREDIT_COSTS, OPERATION_MONTHLY_CAP, CREDIT_UNIT_PRICE, CREDIT_VAT_RATE, CREDIT_TX_TYPES, dailyDbAnalysisCredits, calcRechargeAmount, creditTxDelta } from './credit.generated';

/**
 * 종량제 크레딧 공용 상수 (D229+ UI 폴리시).
 * 프론트 전 영역(PricingPage 요약 바·AI Operator 칩 등)에서 같은 값을 쓰도록 단일 소스로 모음.
 * 작업당 단가 = 생성 파일 CREDIT_COSTS(백엔드 CREDIT_COST_MAP 에서 만든다 · 여기에 숫자를 적지 않는다).
 */

export interface CreditTaskCost {
  key: string;
  label: string;
  cost: number;
  /** ★ 2026-10-25 원장 Z3 — 이 줄 금액의 서버 단가 키(백엔드 credit-price-parity 시험이 cost = CREDIT_COST_MAP[source] 를 대조) */
  source: string;
  icon: LucideIcon;
}

/**
 * 작업당 AI 크레딧 요약표(요금 화면) — 줄 = 서버 단가 키(source) · 금액 = 생성 단가표(백엔드 CREDIT_COST_MAP · 1크레딧 = 500원).
 *  스팸필터 테스트는 비대상(0, 미표기).
 */
export const CREDIT_TASK_COSTS: CreditTaskCost[] = ([
  { key: 'full', label: '풀분석', source: 'orchestrate', icon: Sparkles },
  { key: 'auto', label: '자동 마케팅', source: 'continuous-operator', icon: Repeat },
  { key: 'journey', label: '여정 활성화', source: 'journey-activate', icon: Route },
  { key: 'dm', label: 'DM 발행', source: 'dm-builder', icon: Smartphone },
  { key: 'inapp', label: '인앱 게시', source: 'inapp-publish', icon: Layers },
  // ★ 2026-07-10 고객사 자체 URL 단축(hlj.kr) · ★ 2026-10-25 원장 Z3 100 → 20(서버는 2026-09-16 부터 20 · 이 줄만 옛 값이었다)
  { key: 'shortlink', label: '단축 URL 발급', source: 'dm-custom-short-link', icon: Link2 },
  { key: 'email', label: '이메일 발행', source: 'email-campaign-complete', icon: Mail },
  { key: 'operation', label: '여정·운영 발송', source: 'journey-operation', icon: Send },
  { key: 'copy', label: '문안·분석', source: 'ai-operator-propose', icon: PenLine },
  // ★ 2026-10-25 원장 Z3 — 옛 「생성·돌려보기 3」 한 줄은 DM 생성(5)을 3으로 보였다 · 두 줄로 가른다
  { key: 'dm-generate', label: 'DM 생성', source: 'dm-ai-generate', icon: Play },
  { key: 'generate', label: '이메일·인앱·여정 생성', source: 'email-ai-generate', icon: Play },
  { key: 'decorate', label: '꾸미기', source: 'ai-operator-decorate', icon: Wand2 },
  { key: 'image', label: '이미지 생성', source: 'image-studio-generate', icon: ImagePlus }, // ★ 2026-07-19 P4 이미지 스튜디오 (생성 2·편집 1 · 4K 격상은 2026-09-30 제거 · 아래 'image-studio-4k' 이름표는 지난 차감 이력 표시용)
  { key: 'refine', label: '다듬기·질문', source: 'refine-direct', icon: Wand2 },
  { key: 'spam-fix', label: '스팸 문안 고치기', source: 'spam-fix', icon: ShieldCheck },   // ★ 2026-12-28 C202 §24 — 도착하는 글을 찾았을 때만
] as Omit<CreditTaskCost, 'cost'>[]).map((t) => ({ ...t, cost: CREDIT_COSTS[t.source] ?? 0 }));

/**
 * 크레딧 → 대표 작업 환산 횟수. 단가표 값(풀분석 · DM 발행 · 문안)으로만 계산 — 임의 상수 없음.
 * "2,400 크레딧"이 막연하지 않게 "풀분석 8회"처럼 손에 잡히는 양으로 보여주는 용도.
 * ★ 2026-10-25 원장 Z3 — 옛: DM 을 숫자 30 으로 나눠(DM 발행 = 100) 충전 창이 「모바일 DM 33건」처럼 세 배를 보였다.
 */
export function creditConversions(credits: number) {
  const c = Math.max(0, Math.floor(Number(credits) || 0));
  const per = (key: string) => Math.max(1, creditCost(key));
  return {
    fullAnalysis: Math.floor(c / per('orchestrate')),
    dm: Math.floor(c / per('dm-builder')),
    copy: Math.floor(c / per('ai-operator-propose')),
  };
}

export interface PlanInfra {
  label: string;    // 인프라 등급명 (카드 표시)
  benefit: string;  // 한 줄 가치 설명
  premium: boolean; // 전용 등급 시각 강조 여부 (비즈니스·엔터)
}

/**
 * 요금제별 인프라 등급 (Harold 명시 2026-06-01).
 *  - 스타터·베이직·프로: 당사 IDC 고성능 서버를 멀티테넌트(공유)로 사용
 *  - 비즈니스: 전용 서버를 당사 IDC에 입고해 전담 관리
 *  - 엔터프라이즈: 전용 AI 서버를 당사 IDC에 입고해 전담 관리
 * 온프레미스(고객사 설치)가 아니라 "당사 IDC 입고 + 전담 관리"가 핵심.
 */
export const PLAN_INFRA: Record<string, PlanInfra> = {
  STARTER:    { label: '고성능 공유 서버', benefit: '당사 IDC 고성능 서버를 멀티테넌트로 사용', premium: false },
  BASIC:      { label: '고성능 공유 서버', benefit: '당사 IDC 고성능 서버를 멀티테넌트로 사용', premium: false },
  PRO:        { label: '고성능 공유 서버', benefit: '당사 IDC 고성능 서버를 멀티테넌트로 사용', premium: false },
  BUSINESS:   { label: '전용 서버', benefit: '당사 IDC 전용 서버 입고 · 독립 환경 · 데이터 격리 · 전담 관리', premium: true },
  ENTERPRISE: { label: '전용 AI 서버', benefit: '당사 IDC 전용 AI 서버 입고 · 완전 격리 · 최고 성능 · 전담 관리', premium: true },
};

/** 전 플랜 공통 서비스 한 줄 — 등급별 기능 차등 폐지(스타터부터 동일). */
export const COMMON_SERVICE_LINE = '스타터부터 AI 전 기능 · 전 채널 발송 동일';

/**
 * ai_credit_transactions.source → 한글 작업명 (사용 이력 표시).
 * 백엔드 CREDIT_COST_MAP source와 1:1. 미등록 source는 'AI 작업'으로 fallback.
 */
export const CREDIT_SOURCE_LABELS: Record<string, string> = {
  orchestrate: '풀분석', orchestrateWithAI: '풀분석',
  'ai-operator-propose': '문안·분석', 'ai-operator-decorate': '꾸미기',
  // ★ 2026-10-18 AI 한줄로(백엔드 CREDIT_COST_MAP 와 1:1)
  'ai-line-intake': 'AI 한줄로 대상 찾기', 'ai-line-compose': 'AI 한줄로 문안', 'ai-line-decorate': 'AI 한줄로 꾸미기',
  'ai-operator-explain': '근거 분석',   // ★ 2026-09-27 한줄로 V2 R082 — AI 근거 질의(고급 모델 분석 5)
  'journey-ai-generate': '여정 생성', 'journey-builder-custom': '여정 생성',
  'journey-activate': '여정 활성화', 'journey-operation': '여정 운영',
  'continuous-operator': '자동 마케팅', 'continuous-operator-send': '자동 마케팅 발송',
  'marketing-calendar': '마케팅 캘린더 설계', 'marketing-calendar-month': '마케팅 캘린더 한 달 재설계',
  'one-step-interview': '질문으로 DM 완성',
  'planner-monthly-agency': '마케팅 플래너 월간 대행',
  'planner-touchpoint-send': '마케팅 플래너 발송 문안',
  'predictive-daily': '예측 분석',
  'dm-ai-generate': '모바일 DM 생성', 'dm-builder': '모바일 DM 발행', 'dm-interaction-publish': '인터랙션 DM 발행',
  // ★ 2026-10-17 한 줄 완성(생성비 포함 한 행 · DM 15 · 이메일 13 · 인앱 13)
  'oneline-complete': '한 줄 완성',
  // ★ 2026-10-22 한줄 CT 단가(판단 2 · 판단 뒤 첫 결과물 13 · 다시 만들기 3 · 입구 무관 합계 15)
  'oneline-judge': '한 줄 판단', 'oneline-recook': '한 줄 다시 만들기',
  // ★ 2026-09-15 AI 자동제작 카탈로그 채널(쪽 이미지 → 카탈로그 DM · Harold 확정 10)
  'catalog-dm-build': '카탈로그 DM 생성',
  // ★ 2026-08-22: 백엔드 CREDIT_COST_MAP에만 있고 여기 라벨이 없어 사용 내역에 "AI 작업"으로 뜨던 유일한 키.
  'dm-custom-short-link': '단축 URL 발급',
  'inapp-ai-generator': '인앱 생성', 'inapp-publish': '인앱 게시', 'inapp-quick-action': '인앱 다듬기',
  'email-ai-generate': 'Email 생성', 'email-campaign-complete': 'Email 캠페인 완성', 'email-ai-publish': 'Email 발송 확정(구)', 'email-refine': 'Email 다듬기',
  'event-image-extract': '이미지 판독', 'dm-copy-generate': 'DM 알림 문안 생성',
  'image-studio-generate': '이미지 생성', 'image-studio-4k': '이미지 4K 격상', 'image-studio-edit': '이미지 배경 편집',
  'video-cf-draft': '숏츠 CF 시안', 'video-cf-final': '숏츠 CF 마무리',   // ★ 2026-12-07 §26-8
  'audio-studio-tracks': '음원 만들기', 'audio-studio-voice': '나레이션 만들기',   // ★ 2026-12-28 C214 음원 스튜디오
  'event-page-export': '행사 페이지 받기',   // ★ 2026-12-21 C199
  'spam-fix': '스팸 문안 고치기',   // ★ 2026-12-28 C202 §24(찾았을 때만)
  'email-precheck': 'Email 발송 전 진단', 'email-performance-insight': 'Email 성과 진단',
  'email-send-time-recommend': 'Email 발송 시간 추천',
  'generate-messages': '문구 생성', 'generate-custom-messages': '문구 생성',
  'recommend-target': '타겟 추천', 'recommend-next-campaign': '캠페인 추천',
  'variant-generator': '문안 변형', 'performance-explainer': '성과 분석',
  'performance-quick-action': '성과 분석', 'next-action-advisor': '액션 추천',
  'multi-goal-decisioning': '목표 분석', 'cdp-fusion-explainer': 'CDP 분석',
  'voice-inbound': '음성 분석', /* ★ 2026-09-26 음성 AI 제거 — 과거 사용 내역 표시 전용(단가 없음) */ 'dm-event-recommender': '이벤트 추천',
  'refine-direct': '문안 다듬기', 'journey-ai-refine': '다듬기', 'journey-step-diagnosis': '진단',
  'dm-quick-action-refine': '다듬기', 'dm-self-diagnosis': '진단',
  'inapp-explainer': '인앱 설명', 'alimtalk-matcher': '알림톡 매칭',
  'ai-memory-search': '메모리 검색', 'ai-usage-search': '사용 검색',
  'ai-segment-generator': '세그먼트 생성', 'ai-column-mapper': '컬럼 매핑',
  'brand-voice-extract': '목소리 배우기', 'brand-voice-sample': '목소리 견본', 'parse-briefing': '브리핑 분석',
  // ★ 2026-11-01 크레딧 컨트롤타워 C5 — 후불 월말 맞춤 줄(amount 0 · 초과분 = 그 달 청구)
  'month-end-overage': '초과 사용 정산',
};

/**
 * 사전 확인 모달 대상 — 큰 확정 차감 source→cost (백엔드 CREDIT_COST_MAP의 확정 차감과 1:1).
 * ★ 기준점 (Harold 명시 2026-07-02): 사용자가 버튼으로 트리거하는 기능 중 20크레딧 이상 = 발동 전
 *   CreditConfirmModal 의무. 신규 기능이 20 이상 차감이면 여기 등록 + 트리거 지점에 모달 필수.
 *   (자동/백그라운드 차감 — 예측 일일·여정 운영·자율발송 — 은 모달 불가 → 설정 화면 안내로 고지.)
 */
/**
 * ★ 2026-09-14 T6 — 작은 생성 차감의 화면 표기 단가(백엔드 CREDIT_COST_MAP 미러 · 버튼 라벨 "(N크레딧)"의 단일 출처).
 * 라벨에 숫자를 손으로 적지 않는다(옛 "3크레딧" 표기가 DM 생성 5로 오른 뒤에도 남아 있었다). 실제 차감은 서버 견적·원장이 정한다.
 */
/** 키 목록 → { 키: 생성 단가표 값 }(단가표에 없는 키 = 0 · 백엔드 시험이 키가 단가표에 있는지 본다) */
function pickCosts(keys: string[]): Record<string, number> {
  return Object.fromEntries(keys.map((k) => [k, CREDIT_COSTS[k] ?? 0]));
}

export const AI_GENERATE_COSTS: Record<string, number> = pickCosts([
  'dm-ai-generate',
  'email-ai-generate',
  'event-image-extract',
  'catalog-dm-build',
  'inapp-explainer',   // ★ 2026-09-26 한줄로 V2 R1-42 인앱 AI 영향 요인 분석 버튼 라벨(백엔드 CREDIT_COST_MAP 미러)
  'ai-operator-propose',   // ★ 2026-10-05 자동 마케팅 [제안 받기] 미리보기 버튼 라벨(백엔드 CREDIT_COST_MAP 미러 · 허브 제안과 같은 키)
  'journey-ai-generate',   // ★ 2026-10-10 한 줄 묻기 — 여정 답 카드 · 「이 문장 그대로 만들기」 라벨(백엔드 CREDIT_COST_MAP 미러)
  'inapp-ai-generator',    // ★ 2026-10-10 한 줄 묻기 — 인앱 답 카드 라벨(백엔드 CREDIT_COST_MAP 'inapp-ai-generator' 미러)
  // ★ 2026-10-18 AI 한줄로 — 확인 판 금액 줄 · 버튼 라벨(백엔드 CREDIT_COST_MAP 미러 · 실제 차감은 서버 원장)
  'ai-line-intake',
  'ai-line-compose',
  'ai-line-decorate',
  // ★ 2026-10-25 원장 #91 · #105 · #116 · Z3 — 화면 문장에 숫자로 박혀 있던 단가(값 = 백엔드 CREDIT_COST_MAP · 값까지 대조 = 백엔드 credit-price-parity 시험)
  'refine-direct',
  'ai-segment-generator',
  'ai-operator-decorate',
  'dm-copy-generate',
  'image-studio-generate',
  'image-studio-edit',
  'email-refine',
  'email-precheck',
  'email-performance-insight',
  'marketing-calendar-month',
  'oneline-judge',
  'oneline-recook',
  'journey-operation',
  'multi-goal-decisioning',
  // ★ 2026-10-28 AI 메모리 설계 K7-4 — 목소리 배우기 = 추출 + 견본(화면 금액은 서버 GET 이 내린 값 · 여기는 미러)
  'brand-voice-extract',
  'generate-messages',
  // ★ 2026-11-21 C152 B — 한 줄로 묻기 「답 받기」 · 「질문으로 물어보기」 단추 라벨(백엔드 CREDIT_COST_MAP 미러 · 실제 차감은 서버 원장)
  'ai-operator-explain',
  'spam-fix',   // ★ 2026-12-28 C202 §24 — 고치기 단추 옆 · 결과 보기 단추(백엔드 CREDIT_COST_MAP 미러 · 찾았을 때만 걷는다)
]);

export const CONFIRM_CREDIT_COSTS: Record<string, number> = pickCosts([
  'dm-ai-generate',           // 모바일 DM 생성 (AI 자동 생성 — 생성 전 확인, 범위 넓어 5)
  'catalog-dm-build',        // ★ 2026-09-15 카탈로그 DM 생성(AI 자동제작 카탈로그 채널 · Harold 확정 10 · 자동제작 흐름의 확인 모달 1회에 라벨·단가 공급)
  'dm-builder',             // DM 발행
  'dm-interaction-publish', // 인터랙션 발행 (룰렛·추첨·설문)
  'dm-custom-short-link',    // ★ 2026-09-16 100 → 20 · ★ 2026-11-17 20 → 2 (Harold 확정 · AI 0 · 되돌릴 수 없는 발급이라 단가와 무관하게 확인 모달 유지)
  'email-campaign-complete', // ★ 2026-07-02 Email 캠페인 완성 (AI/수동/템플릿 불문 1회 — 발송·이력 무료)
  'email-ai-publish',        // (구) Email AI 캠페인 발송 확정 — 2026-07-02부터 미사용(완성 요금 대체)
  'inapp-publish',          // 인앱 게시
  'journey-activate',       // 여정 활성화
  'continuous-operator',    // 자동 마케팅 저장
  'marketing-calendar',      // ★ 2026-07-02 (Harold 명시): 캘린더 1년 설계 — 생성·재생성 매회
  'video-cf-draft',          // ★ 2026-12-07 §26-8 숏츠 CF 시안(설계 산식 34 · 실측 ① 뒤 값) — 누르기 전 확인 창
  'video-cf-final',          // ★ 2026-12-07 §26-8 숏츠 CF 마무리(설계 산식 94)
  'event-page-export',       // ★ 2026-12-21 C199 행사 페이지 받기(그 페이지 그 행사 기간에 한 번 · 200 이라 확인 창)
  'orchestrate',            // 풀분석
  // ★ 2026-08-13 마케팅 플래너 월간 대행 — 승인 버튼이 그 달 계약을 확정한다(승인 화면이 확인 모달을 띄운다).
  'planner-monthly-agency',
]);

/**
 * ★ 2026-10-25 원장 #91 · #105 · #116 — 화면 금액의 단일 입구. 문장 · 버튼에 「N크레딧」 숫자를 손으로 적지 않는다.
 *   키가 두 표에 없으면 0 이 아니라 시험이 막는다(백엔드 credit-price-parity: 화면이 부르는 키 = 단가표 키 = 서버 키 · 값까지).
 *   실제 차감은 서버 원장이 정한다 — 견적을 받는 화면은 견적 값을 쓴다.
 */
export function creditCost(key: string): number {
  return AI_GENERATE_COSTS[key] ?? CONFIRM_CREDIT_COSTS[key] ?? 0;
}
export function creditText(key: string): string {
  return `${creditCost(key)}크레딧`;
}

/** ai_credit_transactions.type → 한글. deduct는 source 라벨 우선. */
export const CREDIT_TYPE_LABELS: Record<string, string> = {
  deduct: 'AI 작업', grant: '관리자 지급', admin_deduct: '관리자 차감',
  purchase: '크레딧 충전', reset: '월 기본분 지급', postpaid_grant: '후불 지급',
  // ★ 2026-08-13 환불 축 — 마케팅 플래너 월간 대행 취소(그 달 제작·발송 0건일 때 전액).
  refund: '환불',
  // ★ 2026-11-01 크레딧 컨트롤타워 C5 — 원장에 넣는 type 은 전부 여기 있어야 한다(없으면 영어 type 이 화면에 그대로 나왔다 · P9)
  plan_prorate: '요금제 변경 일할', expire: '남은 기본분 소멸', trial_credit: '무료체험 크레딧',
};

/** 크레딧 거래 1건 → 표시 라벨 (deduct·refund=작업명, 그 외=type 라벨). amount 는 소멸 줄 방향을 가른다(+ = 후불 초과를 청구로 정리). */
export function creditTxLabel(type: string, source?: string | null, amount?: number | string | null): string {
  if (type === 'deduct') return (source && CREDIT_SOURCE_LABELS[source]) || 'AI 작업';
  // 환불도 무엇을 되돌렸는지가 중요하다 — source 라벨 + '환불'.
  if (type === 'refund') return source && CREDIT_SOURCE_LABELS[source] ? `${CREDIT_SOURCE_LABELS[source]} 환불` : '환불';
  if (type === 'expire' && Number(amount) > 0) return '초과 사용 청구로 정리';
  return CREDIT_TYPE_LABELS[type] || type;
}

/** 이력 한 줄 표시 — 부호 · 숫자 · 색 묶음(달 단위 기본분 줄 = 지급 · 소멸 · 일할 · 체험 = month 색). 화면은 type 글자를 직접 비교하지 않는다(R38). */
export function creditTxView(
  tx: { type: string; amount: number | string; source?: string | null; overage_credits?: number | string | null },
): { label: string; delta: number; sign: '+' | '-' | ''; tone: 'month' | 'plus' | 'minus' | 'zero' } {
  const d = creditTxDelta(tx);
  const delta = d ? d.delta : 0;
  const sign: '+' | '-' | '' = delta > 0 ? '+' : delta < 0 ? '-' : '';
  const tone = delta === 0 ? 'zero' : d && d.bucket === 'base' ? 'month' : delta > 0 ? 'plus' : 'minus';
  return { label: creditTxLabel(tx.type, tx.source, tx.amount), delta, sign, tone };
}

/**
 * 요금제 보너스 % — 지급 크레딧이 (월정액 ÷ 단가) 기본분 대비 몇 % 더인지.
 * 요금제 카드 "+XX%" 배지용. 0 이하면 미표시.
 * 예: 프로 100만 / 단가 500 = 기본 2,000, 지급 2,400 → +20%.
 */
export function planBonusPct(monthlyPrice: number, credits: number): number {
  const base = Math.floor((Number(monthlyPrice) || 0) / CREDIT_UNIT_PRICE);
  if (base <= 0) return 0;
  return Math.round(((Number(credits) || 0) / base - 1) * 100);
}
