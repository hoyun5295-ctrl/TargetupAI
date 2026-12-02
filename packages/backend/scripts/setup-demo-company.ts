/**
 * setup-demo-company.ts — 시연 회사 세팅(★ 2026-10-09 · 설계서 docs/2026-10-09-demo-company-design.md §8 · docs/2026-10-09-journey-crm-map-design.md §6)
 *   ★ 2026-12-02 업종 프로필(설계서 §9-2) — `--profile=derma` 로 피부과 시연 회사를 따로 만든다. 프로필을 안 주면 뷰티(hanjulai) = 옛 그대로.
 *
 * 하는 일(멱등 · 끊기면 같은 명령을 다시 치면 이어 간다):
 *   ⓪ (뷰티 · --rebuild) 옛 방식(v1 무작위 구매) 시연 회사가 hanjulai 를 쓰고 있으면 은퇴: 로그인 · 회사 코드 이름 바꿈(한 트랜잭션) → 세션 끊기 → 여정 멈춤 · 자동마케팅 보관
 *   ① 회사 생성(공용 CT createCompanyCore · 기본 단가는 CT 가 넣는다) → is_demo · use_db_sync · 라인그룹 없음(발송 2차 벽) · 요금제 없음(청구 입력 0)
 *   ② 싱크 키 새 시크릿 → **먼저** 권한 600 파일(뷰티 ~/demo-sync.env · 피부과 ~/demo-sync-derma.env) → 그다음 서버에 해시(끊겨도 파일의 키가 이 회사 것이면 그 시크릿으로 이어 간다)
 *   ③ 관리자 계정(공용 CT createCompanyAdminUser · must_change_password = 첫 로그인 변경 강제) · 회신번호 1행(도달 불가 · 시드만 넣는다) · 맞춤 칸 이름(프로필에 있을 때)
 *   ④ 기존 고객 3,000명 + 어제까지의 구매 타임라인(v2 · 싱크 수집 경로 루프백 · 실행 중인 서버가 받는다) → 등급 순서 · 브랜드 기본 정보(프로필에 있을 때)
 *   ⑤ 여정 7개 — 간격은 AI 진단과 같은 실측 CT 를 이 회사 데이터로 돌린 값(표본 미달이면 진단과 같은 참고 간격) · 고정 문안(AI 0)
 *      가입 환영 3 · 첫 구매 감사 3 · 단골 재구매 2(첫 구매 고객 빼기) · 상품 다시 채우기 2개 · 휴면 2 · 돌아온 고객 1 → 받는 여정 먼저 켠다
 *   ⑥ 자동마케팅(뷰티 = 생일 1개 · 피부과 = 생일 · 상위 등급 · 최근 시술 고객 3개 · 직접 쓴 문안 = AI 문안 생성 0)
 *   ⑦ 이미지 보관함 예시(프로필에 있을 때 · scripts/demo-assets/<프로필>/ 의 포스터를 그 회사 보관함에 이미지 스튜디오 결과물로 넣는다)
 *
 * 실행(운영 서버 · 새 코드 배포 뒤 · 서버가 떠 있어야 한다):
 *   read -s DEMO_INIT_PASSWORD && export DEMO_INIT_PASSWORD
 *   cd packages/backend && npx ts-node --transpile-only scripts/setup-demo-company.ts --rebuild
 *   unset DEMO_INIT_PASSWORD
 * 피부과(로그인 아이디도 서버에서 입력한다):
 *   read -p "아이디: " DEMO_LOGIN_ID && read -s -p "비밀번호: " DEMO_INIT_PASSWORD && export DEMO_LOGIN_ID DEMO_INIT_PASSWORD
 *   cd packages/backend && npx ts-node --transpile-only scripts/setup-demo-company.ts --profile=derma
 *   unset DEMO_LOGIN_ID DEMO_INIT_PASSWORD
 * ⚠ --transpile-only 를 뺀 ts-node 는 이 스크립트만 뿌리로 타입을 보아 Express 요청 타입 보강(middlewares/auth.ts)을 못 읽고 멈춘다(scripts/oneline-demo-set.ts 와 같은 사정).
 *   타입 검사는 배포 전 로컬에서 src 전체와 함께 한다(설계서 §9-2 「시험」).
 * 비밀번호는 ENV 로만 받는다(인자·출력·로그 0). 뷰티 = 파일 두 줄을 서버 .env 에 옮기고 재기동 · 그 밖 = .env 의 SYNTHETIC_SYNC_KEYS 줄에 「키:시크릿」을 덧붙이고 재기동하면
 *   매일 합성 데이터 워커가 그 회사로 이어 간다.
 */
import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { query, pool } from '../src/config/database';
import { createCompanyCore, createCompanyAdminUser } from '../src/utils/company-create';
import { hashSecret } from '../src/utils/secret-hash';
import { createJourneyFromTemplate, pauseJourney, type JourneyTemplateCode, type JourneyStepDefinition } from '../src/utils/journey-builder';
import { activateJourneysInOrder } from '../src/utils/journey-activation';
import { registerOperator, archiveOperator } from '../src/utils/continuous-operator';
import { invalidateCompanySessions } from '../src/utils/session-manager';
import { triggerTemplateCode } from '../src/utils/journey-trigger-capability';
import { buildJourneyDiagnosis, type FlowPlanItem } from '../src/utils/journey-opportunities';
import { loadProductCycles, type ProductCycle } from '../src/utils/journey-product';
import { pushDemoSeed, demoPhone, DEMO_SEED_CUSTOMERS, expectedSeedPurchaseCount, isV1DemoCompany, kstDate, DEMO_PROFILES } from '../src/utils/demo-data';
import { upsertCustomFieldDefinitions } from '../src/utils/standard-field-map';
import { saveGradeRanks, hasGradeOrderConfig, type GradeRankRow } from '../src/utils/customer-grade-rank';
import { getBrandBasicInfo, updateBrandBasicInfo } from '../src/utils/brand-basic-info';
import { updateCompanyBrandKit, getCompanyBrandKitRaw } from '../src/utils/dm/dm-brand-kit';
import type { DmBrandKit } from '../src/utils/dm/dm-tokens';
import sharp from 'sharp';
import { writeStudioPermanent, buildAssetDisplayName, inappImageLocalPath } from '../src/utils/image-studio';
import { getAssetByUrl, registerAssetConfirmed } from '../src/utils/assets';

const ARGS = process.argv.slice(2);
const REBUILD = ARGS.includes('--rebuild');
const PROFILE_ID = (ARGS.find((a) => a.startsWith('--profile=')) || '--profile=beauty').slice('--profile='.length);
const RETIRED_CODE_PREFIX = 'HJDEMO_';
/** 여정 · 자동마케팅 회신번호 = 도달 불가 번호(발송은 절단점에서 끝난다 · 화면 표시용) */
const DEMO_CALLBACK = demoPhone(9_999_999);

type Copy = { subject: string; body: string };
type FlowEvent = 'customer.created' | 'purchase.first' | 'cdp.purchase' | 'customer.dormant' | 'customer.dormant_return';
interface OperatorSpec {
  name: string; objective: string; schedule: 'daily' | 'monthly'; scheduleTime: string; scheduleDayOfMonth?: number;
  segmentKey: string; segmentParams?: Record<string, number>; copy: Copy;
}
/** 프로필마다 다른 것 = 회사 이름 · 시크릿 파일 · 여정 · 자동마케팅 문안 · 브랜드 세팅. 고객 · 구매 값은 demo-data 프로필이 소유한다. */
interface DemoSetup {
  companyName: string;
  secretFile: string;
  flow: Record<FlowEvent, { name: string; copy: Copy[] }>;
  product: (p: { name: string }) => { name: string; copy: [Copy, Copy] };
  operators: OperatorSpec[];
  brand?: { basic: Record<string, string>; kit: Partial<DmBrandKit>; gradeRanks: GradeRankRow[] };
  /** 이미지 보관함 예시 — scripts/demo-assets/<프로필>/<file> · title = 보관함 표시 이름(포스터의 큰 글자) */
  studioSamples?: Array<{ file: string; title: string }>;
}

const SETUPS: Record<string, DemoSetup> = {
  beauty: {
    companyName: '한줄 뷰티(시연)',
    secretFile: 'demo-sync.env',
    flow: {
      'customer.created': { name: '신규 가입 환영', copy: [
        { subject: '가입을 환영합니다', body: '%고객명%님, 한줄 뷰티 가입을 환영합니다.\n\n피부 타입에 맞는 첫 루틴을 매장과 온라인에서 함께 안내해 드릴게요.' },
        { subject: '첫 루틴 추천', body: '%고객명%님, 많이 찾으시는 수분 진정 토너와 데일리 선크림으로 첫 루틴을 시작해 보세요.\n\n가까운 매장에서 직접 발라 보실 수 있어요.' },
        { subject: '피부 상담 받아 보세요', body: '%고객명%님, 아직 어떤 제품이 맞을지 고민이시라면 매장에서 피부 상담을 받아 보세요.\n\n10분이면 지금 피부에 맞는 루틴을 찾아 드려요.' },
      ] },
      'purchase.first': { name: '첫 구매 감사', copy: [
        { subject: '첫 구매 감사합니다', body: '%고객명%님, 한줄 뷰티의 첫 구매를 진심으로 감사드려요.\n\n처음 며칠은 소량으로 발라 보시고 피부 반응을 살펴 주세요.' },
        { subject: '잘 맞으셨나요', body: '%고객명%님, 쓰고 계신 제품은 잘 맞으셨나요?\n\n함께 쓰면 좋은 제품이 궁금하시면 매장에서 편하게 물어봐 주세요.' },
        { subject: '루틴을 이어 가세요', body: '%고객명%님, 처음 고르신 제품이 거의 다 떨어질 때쯤이에요.\n\n쓰시던 제품으로 루틴을 이어 가 보세요.' },
      ] },
      'cdp.purchase': { name: '단골 재구매', copy: [
        { subject: '다시 찾아 주셔서 감사해요', body: '%고객명%님, 다시 찾아 주셔서 감사해요.\n\n이번에 고르신 제품도 피부에 잘 맞기를 바랄게요.' },
        { subject: '다시 채울 때가 됐어요', body: '%고객명%님, 쓰시던 제품을 다시 채울 때가 됐어요.\n\n늘 쓰시던 제품으로 루틴을 이어 가 보세요.' },
      ] },
      'customer.dormant': { name: '휴면 고객 다시 만나기', copy: [
        { subject: '오랜만이에요', body: '%고객명%님, 오랜만에 인사드려요.\n\n요즘 피부는 어떠세요? 이번 시즌 추천 루틴을 소개해 드릴게요.' },
        { subject: '이번 주 매장 소식', body: '%고객명%님, 이번 주 매장에서 피부 상담 주간이 열려요.\n\n편하실 때 들러 주세요.' },
      ] },
      'customer.dormant_return': { name: '돌아온 고객 환영', copy: [
        { subject: '다시 만나 반가워요', body: '%고객명%님, 다시 찾아 주셔서 정말 반가워요.\n\n이번 구매도 피부에 잘 맞기를 바랄게요. 궁금한 점은 언제든 매장에 물어봐 주세요.' },
      ] },
    },
    product: (p) => ({
      name: `${p.name} 다시 채우기`,
      copy: [
        { subject: `${p.name} 다 쓰셨나요`, body: `%고객명%님, 쓰시던 ${p.name}이(가) 거의 다 떨어질 때쯤이에요.\n\n끊기지 않게 미리 채워 두세요.` },
        { subject: `${p.name} 다시 채우기`, body: `%고객명%님, ${p.name} 다시 채우실 때가 지났어요.\n\n가까운 매장이나 온라인에서 편하게 만나 보세요.` },
      ],
    }),
    operators: [{
      name: '생일 축하 메시지', objective: '오늘 생일인 고객에게 축하 메시지를 보낸다', schedule: 'daily', scheduleTime: '10:00', segmentKey: 'birthday',
      copy: { subject: '생일 축하드려요', body: '%고객명%님, 생일을 진심으로 축하드려요.\n\n오늘 하루 가장 빛나는 하루 보내세요. 한줄 뷰티가 함께 축하합니다.' },
    }],
  },
  // 피부과 — 문안에 시술 전후 비교 · 효과 단정 · 최상급 표현 · 지어낸 할인을 쓰지 않는다(안내 · 주의사항 · 예약 권유만).
  //   칸이 나가는 날은 진단 CT 가 정한다(첫 시술 = 다음 날부터 · 재방문 = 사흘 뒤부터) → 문안에 「오늘 · 어제」 같은 날짜 말을 쓰지 않는다.
  derma: {
    companyName: '한줄 피부과의원(시연)',
    secretFile: 'demo-sync-derma.env',
    flow: {
      'customer.created': { name: '첫 방문 환영', copy: [
        { subject: '방문해 주셔서 감사합니다', body: '%고객명%님, 한줄 피부과의원을 찾아 주셔서 감사합니다.\n\n상담 때 말씀해 주신 피부 고민은 꼼꼼히 기록해 두었어요. 궁금한 점은 언제든 편하게 문의해 주세요.' },
        { subject: '피부 상담 안내', body: '%고객명%님, 처음이라 어떤 관리가 맞을지 고민되실 수 있어요.\n\n먼저 상담으로 지금 피부 상태를 확인해 보세요. 상담만 받으셔도 괜찮습니다.' },
        { subject: '예약 안내', body: '%고객명%님, 진료 예약은 전화와 카카오톡 채널로 받고 있어요.\n\n편하신 날짜와 시간을 알려 주시면 맞춰서 도와드릴게요.' },
      ] },
      'purchase.first': { name: '첫 시술 후 관리 안내', copy: [
        { subject: '시술 후 주의사항 안내', body: '%고객명%님, 시술 받으시느라 수고 많으셨어요.\n\n시술 뒤 며칠은 사우나와 음주, 격한 운동을 피해 주시고 보습과 자외선 차단에 신경 써 주세요.' },
        { subject: '불편한 점은 없으신가요', body: '%고객명%님, 시술 받으신 부위는 괜찮으신가요?\n\n붉은 기나 부기가 오래 이어지면 참지 마시고 바로 병원으로 연락해 주세요.' },
        { subject: '다음 방문 안내', body: '%고객명%님, 첫 시술 뒤 피부 상태는 어떠신가요?\n\n다음 방문 시기는 상담 때 안내해 드린 일정에 맞춰 예약해 주세요.' },
      ] },
      'cdp.purchase': { name: '재방문 감사', copy: [
        { subject: '다시 찾아 주셔서 감사합니다', body: '%고객명%님, 다시 찾아 주셔서 감사합니다.\n\n시술 뒤에는 보습과 자외선 차단을 꾸준히 챙겨 주세요.' },
        { subject: '다음 관리 시기 안내', body: '%고객명%님, 지난 시술 뒤 다음 관리 시기가 다가오고 있어요.\n\n원하시는 날짜가 있으면 미리 예약해 두세요.' },
      ] },
      'customer.dormant': { name: '오랜만에 안부 인사', copy: [
        { subject: '오랜만에 인사드려요', body: '%고객명%님, 오랜만에 인사드려요.\n\n요즘 피부 컨디션은 어떠세요? 계절이 바뀌면 피부 고민도 달라지니 편하실 때 상담 받아 보세요.' },
        { subject: '피부 상태 점검 안내', body: '%고객명%님, 마지막 방문 뒤로 시간이 꽤 지났어요.\n\n지금 피부 상태를 다시 확인하고 관리 계획을 새로 세워 보세요.' },
      ] },
      'customer.dormant_return': { name: '다시 오신 고객 환영', copy: [
        { subject: '다시 만나 반갑습니다', body: '%고객명%님, 다시 찾아 주셔서 반갑습니다.\n\n지난 기록을 바탕으로 이어서 관리해 드릴게요. 궁금한 점은 언제든 문의해 주세요.' },
      ] },
    },
    product: (p) => ({
      name: `${p.name} 다음 관리 안내`,
      copy: [
        { subject: `${p.name} 관리 시기 안내`, body: `%고객명%님, 지난 ${p.name} 시술 뒤 다음 관리 시기가 됐어요.\n\n원하시는 날짜로 미리 예약해 주세요.` },
        { subject: `${p.name} 예약 안내`, body: `%고객명%님, ${p.name} 관리 시기가 조금 지났어요.\n\n일정이 맞는 날 편하게 예약해 주세요.` },
      ],
    }),
    operators: [
      {
        name: '생일 축하 메시지', objective: '오늘 생일인 고객에게 축하 메시지를 보낸다', schedule: 'daily', scheduleTime: '10:00', segmentKey: 'birthday',
        copy: { subject: '생일 축하드립니다', body: '%고객명%님, 생일을 진심으로 축하드립니다.\n\n오늘 하루 건강하고 행복하게 보내세요. 한줄 피부과의원이 함께 축하합니다.' },
      },
      {
        name: 'VIP 고객 감사 인사', objective: '가장 높은 등급 고객에게 매달 감사 인사와 예약 안내를 보낸다', schedule: 'monthly', scheduleDayOfMonth: 1, scheduleTime: '11:00', segmentKey: 'vip',
        copy: { subject: '늘 찾아 주셔서 감사합니다', body: '%고객명%님, 늘 한줄 피부과의원을 믿고 찾아 주셔서 감사합니다.\n\n이번 달에도 편하신 시간에 맞춰 예약을 도와드릴게요. 담당 실장에게 편하게 연락해 주세요.' },
      },
      {
        name: '최근 시술 고객 관리 안내', objective: '최근 30일 안에 시술 받은 고객에게 시술 후 관리 방법을 안내한다', schedule: 'monthly', scheduleDayOfMonth: 15, scheduleTime: '14:00',
        segmentKey: 'recent_buyers', segmentParams: { days: 30 },
        copy: { subject: '시술 후 관리 안내', body: '%고객명%님, 최근 시술 받으신 부위는 편안하신가요?\n\n시술 뒤에는 보습과 자외선 차단이 가장 중요해요. 불편한 점이 있으면 바로 연락해 주세요.' },
      },
    ],
    brand: {
      // 업종 코드 15종에 병원이 없다 → 가장 가까운 뷰티. 브랜드 학습 화면에서 바꿀 수 있다.
      basic: { brand_name: '한줄 피부과의원', business_type: '보건업', business_category: '피부과', industry_code: 'beauty' },
      kit: { primary_color: '#1E3A5F', accent_color: '#B08D57', tone: 'premium' },
      gradeRanks: [{ gradeValue: '일반', rankOrder: 1 }, { gradeValue: '실버', rankOrder: 2 }, { gradeValue: '골드', rankOrder: 3 }, { gradeValue: 'VIP', rankOrder: 4 }],
    },
    // 이미지 스튜디오 실제 템플릿으로 뽑은 포스터(설계서 §9-2) — 위 여정 · 자동마케팅과 같은 주제
    studioSamples: [
      { file: 'derma-01-consult.jpg', title: '12월 피부 상담 예약' },
      { file: 'derma-02-winter-care.jpg', title: '겨울 피부 보습 관리' },
      { file: 'derma-03-vip-thanks.jpg', title: 'VIP 고객 감사 주간' },
      { file: 'derma-04-birthday.jpg', title: '생일을 축하드립니다' },
      { file: 'derma-05-reminder.jpg', title: '내일 예약을 확인해 주세요' },
      { file: 'derma-06-welcome-back.jpg', title: '다시 뵙게 되어 반갑습니다' },
    ],
  },
};

const PROFILE = DEMO_PROFILES.find((p) => p.id === PROFILE_ID);
const SETUP = SETUPS[PROFILE_ID];
const IS_BEAUTY = PROFILE_ID === 'beauty';
/** 로그인 아이디 — 뷰티 = hanjulai(옛 그대로) · 그 밖 = 서버에서 입력한 값(ENV DEMO_LOGIN_ID) */
const BEAUTY_LOGIN_ID = 'hanjulai';
const LOGIN_ID = IS_BEAUTY ? BEAUTY_LOGIN_ID : (process.env.DEMO_LOGIN_ID || '').trim();
const COMPANY_CODE = PROFILE?.companyCode || '';
const COMPANY_NAME = SETUP?.companyName || '';

const msg = (order: number, days: number, prevDays: number, subject: string, body: string): JourneyStepDefinition => ({
  stepOrder: order, stepType: 'message', delayHours: Math.max(0, days - prevDays) * 24, channel: 'lms', isAd: true, subject, messageTemplate: body,
});
/** 누적 일수 + 문안 → 칸(칸 사이 대기 = 앞 칸과의 차이). */
function stepsAt(days: number[], copy: Copy[]): JourneyStepDefinition[] {
  return copy.slice(0, days.length).map((c, i) => msg(i + 1, days[i], i === 0 ? 0 : days[i - 1], c.subject, c.body));
}

interface DemoJourney { name: string; triggerEvent: string; filters: Record<string, unknown>; steps: JourneyStepDefinition[] }

function flowJourneys(plan: FlowPlanItem[]): DemoJourney[] {
  const p = (ev: FlowEvent) => plan.find((x) => x.triggerEvent === ev)!;
  const dd = p('customer.dormant').dormantDays ?? 30;
  const filters: Record<FlowEvent, Record<string, unknown>> = {
    'customer.created': {}, 'purchase.first': {}, 'cdp.purchase': { exclude_first_purchase: true },
    'customer.dormant': { dormant_days: dd }, 'customer.dormant_return': { dormant_days: dd },
  };
  return (Object.keys(filters) as FlowEvent[]).map((ev) => ({
    name: SETUP.flow[ev].name, triggerEvent: ev, filters: filters[ev], steps: stepsAt(p(ev).daysFromStart, SETUP.flow[ev].copy),
  }));
}

function productJourney(p: ProductCycle): DemoJourney {
  // 첫 문자 = 사용 기간 그대로(생성기 상품 규칙과 같다 · 회의론자 D5) · 둘째 = 일주일 뒤.
  const c = SETUP.product(p);
  return {
    name: c.name, triggerEvent: 'purchase.product',
    filters: { product_keys: [p.key], product_names: [p.name], door: p.door },
    steps: stepsAt([p.medianDays, p.medianDays + 7], c.copy),
  };
}

/** ⓪ 옛 방식 시연 회사 은퇴 — hanjulai 가 v1 회사에 있을 때만(데이터 기준 · 다시 쳐도 새 회사를 은퇴시키지 않는다 · 회의론자 E3). */
async function retireV1(): Promise<string | null> {
  const u = await query(
    `SELECT u.id AS user_id, u.company_id, c.is_demo FROM users u JOIN companies c ON c.id = u.company_id WHERE u.login_id = $1`,
    [LOGIN_ID],
  );
  if (u.rows.length === 0) return null;
  const companyId = String(u.rows[0].company_id);
  if (u.rows[0].is_demo !== true) throw new Error(`${LOGIN_ID} 계정이 시연 회사가 아닌 회사에 있습니다. 중단합니다.`);
  if (!(await isV1DemoCompany(companyId))) return null;
  if (!REBUILD) throw new Error('옛 방식으로 만든 시연 회사가 hanjulai 를 쓰고 있습니다. --rebuild 를 붙여 실행하면 옛 회사를 은퇴시키고 새로 만듭니다.');
  const tag = companyId.replace(/-/g, '').slice(0, 6);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const a = await client.query(`UPDATE users SET login_id = $3 WHERE id = $1::uuid AND login_id = $2`, [u.rows[0].user_id, LOGIN_ID, `${LOGIN_ID}_${tag}`]);
    const b = await client.query(`UPDATE companies SET company_code = $2 WHERE id = $1::uuid AND is_demo = true`, [companyId, `${RETIRED_CODE_PREFIX}${tag}`]);
    const left = await client.query(`SELECT COUNT(*)::int AS n FROM users WHERE login_id = $1`, [LOGIN_ID]);
    if (a.rowCount !== 1 || b.rowCount !== 1 || Number(left.rows[0].n) !== 0) throw new Error('옛 시연 회사 이름 바꾸기가 한 행씩 되지 않아 되돌렸습니다.');
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
  console.log(`옛 시연 회사를 은퇴시켰습니다: ${companyId} (로그인 ${LOGIN_ID}_${tag})`);
  return companyId;
}

/** ②③ 은퇴한 시연 회사 정리 — 세션 끊기 · 여정 멈춤 · 자동마케팅 보관(예약 제안 취소) · 매번 다시 돌려도 같은 결과. */
async function quietRetired(): Promise<void> {
  const r = await query(`SELECT id FROM companies WHERE is_demo = true AND company_code LIKE $1`, [`${RETIRED_CODE_PREFIX}%`]);
  for (const row of r.rows) {
    const cid = String(row.id);
    await invalidateCompanySessions(cid);
    const js = await query(`SELECT id FROM journeys WHERE company_id = $1::uuid AND status = 'active'`, [cid]);
    for (const j of js.rows) await pauseJourney(cid, String(j.id), '시연 회사 은퇴(새 시연 회사로 다시 만듦)');
    const ops = await query(`SELECT id FROM continuous_operators WHERE company_id = $1::uuid AND status <> 'archived'`, [cid]);
    for (const o of ops.rows) await archiveOperator(cid, String(o.id));
    if (js.rows.length || ops.rows.length) console.log(`은퇴한 시연 회사 정리: 여정 ${js.rows.length}개 멈춤 · 자동마케팅 ${ops.rows.length}개 보관`);
  }
}

async function main(): Promise<void> {
  if (!PROFILE || !SETUP) throw new Error(`모르는 프로필입니다: ${PROFILE_ID} (쓸 수 있는 값 = ${Object.keys(SETUPS).join(' · ')})`);
  const password = (process.env.DEMO_INIT_PASSWORD || '').trim();
  if (!password) throw new Error('DEMO_INIT_PASSWORD 가 없습니다(read -s 로 받아 export).');
  if (!/^[a-z0-9][a-z0-9_]{3,29}$/.test(LOGIN_ID)) throw new Error('DEMO_LOGIN_ID 가 없거나 꼴이 맞지 않습니다(영문 소문자 · 숫자 · 밑줄 4 ~ 30자 · read 로 받아 export).');
  // 뷰티는 회사를 아이디(hanjulai)로 찾는다 → 다른 업종이 그 아이디를 쓰면 뷰티 재구성이 그 업종 회사에 쓰게 된다(Codex 1R). 아이디 하나 = 업종 하나.
  if (!IS_BEAUTY && LOGIN_ID === BEAUTY_LOGIN_ID) throw new Error(`${BEAUTY_LOGIN_ID} 는 뷰티 시연 회사 아이디입니다. 다른 아이디로 다시 실행하세요.`);

  const col = await query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'companies' AND column_name = 'is_demo'`);
  if (col.rows.length === 0) throw new Error('companies.is_demo 칸이 없습니다. ALTER 를 먼저 실행해야 합니다.');

  // 옛 방식(v1) 은퇴 · 은퇴한 회사 정리 = hanjulai 시연 회사만의 이력이다.
  if (IS_BEAUTY) {
    await retireV1();
    await quietRetired();
  }

  const secretOut = process.env.DEMO_SECRET_OUT || path.join(os.homedir(), SETUP.secretFile);
  /** 파일의 키 줄이 이 회사 키와 같을 때만 그 시크릿을 쓴다(옛 회사 파일을 새 회사에 쓰면 401 · 회의론자 E5). */
  const readSecretFor = (apiKey: string): string | null => {
    try {
      const text = fs.readFileSync(secretOut, 'utf8');
      const k = text.match(/^DEMO_SYNC_API_KEY=(.+)$/m);
      const s = text.match(/^DEMO_SYNC_SECRET=([0-9a-f]+)$/m);
      return k && s && k[1].trim() === apiKey ? s[1] : null;
    } catch { return null; }
  };

  // ① 회사 · ② 시크릿
  const existingUser = await query(`SELECT u.id AS user_id, u.company_id FROM users u WHERE u.login_id = $1`, [LOGIN_ID]);
  const existingCompany = existingUser.rows.length
    ? await query(`SELECT id, is_demo, api_key, company_code FROM companies WHERE id = $1::uuid`, [existingUser.rows[0].company_id])
    : await query(`SELECT id, is_demo, api_key, company_code FROM companies WHERE company_code = $1 LIMIT 1`, [COMPANY_CODE]);
  // ★ 1202 입력받은 아이디가 이미 다른 회사(다른 시연 회사 포함) 것이면 그 회사에 이 업종 데이터를 붓게 된다 → 멈춘다. 뷰티는 아이디가 고정이라 옛 판정 그대로.
  if (!IS_BEAUTY && existingUser.rows.length && existingCompany.rows[0]?.company_code !== COMPANY_CODE) {
    throw new Error(`아이디 ${LOGIN_ID} 는 이미 다른 회사에서 쓰고 있습니다. 다른 아이디로 다시 실행하세요.`);
  }
  let companyId: string;
  let apiKey: string;
  if (existingCompany.rows.length) {
    companyId = String(existingCompany.rows[0].id);
    apiKey = String(existingCompany.rows[0].api_key);
    if (existingCompany.rows[0].is_demo !== true) {
      // 회사를 만든 직후 시연 표식 전에 끊긴 경우만 이어받는다 — 우리 회사 코드 + 사용자 · 고객 · 구매 0(Codex 1R medium).
      //   그 밖의 비시연 회사는 절대 건드리지 않는다.
      const empty = await query(
        // 회사 생성 함수가 함께 만드는 시스템 싱크 계정(is_system · system_sync_<회사 id>) 하나만 빼고 센다(Codex 2R).
        `SELECT (SELECT COUNT(*)::int FROM users WHERE company_id = $1::uuid
                  AND NOT (is_system = true AND login_id = 'system_sync_' || $1::text)) AS u,
                (SELECT COUNT(*)::int FROM customers WHERE company_id = $1::uuid) AS c,
                (SELECT COUNT(*)::int FROM purchases WHERE company_id = $1::uuid) AS p,
                (SELECT company_code FROM companies WHERE id = $1::uuid) AS code`,
        [companyId],
      );
      const e = empty.rows[0];
      if (existingUser.rows.length || e.code !== COMPANY_CODE || Number(e.u) + Number(e.c) + Number(e.p) > 0) {
        throw new Error(`${LOGIN_ID} 계정 또는 회사 코드 ${COMPANY_CODE} 가 시연 회사가 아닌 회사에 있습니다. 중단합니다.`);
      }
      await query(`UPDATE companies SET is_demo = true, use_db_sync = true WHERE id = $1::uuid AND company_code = $2`, [companyId, COMPANY_CODE]);
      console.log(`만들다 끊긴 빈 시연 회사를 이어받습니다: ${companyId}`);
    } else {
      console.log(`이미 있는 시연 회사를 씁니다: ${companyId}`);
    }
  } else {
    const company = await createCompanyCore({ companyCode: COMPANY_CODE, companyName: COMPANY_NAME, dataInputMethod: 'sync', usageType: 'web', auditScript: 'setup-demo-company' });
    companyId = String(company.id);
    apiKey = String(company.api_key);
    // 시연 표식을 가장 먼저(이 사이에 끊겨도 위 "빈 회사 이어받기"가 받는다).
    await query(`UPDATE companies SET is_demo = true, use_db_sync = true WHERE id = $1::uuid`, [companyId]);
    console.log(`시연 회사를 만들었습니다: ${companyId}`);
  }
  // ② 시크릿 — 이 회사 키의 파일이 있으면 그 시크릿으로 해시를 다시 맞추고(파일 → 해시 사이에 끊긴 경우),
  //   없으면 새로 발급한다: 파일 먼저(권한 600) → 해시. 새로 발급하면 옛 시크릿은 무효(.env 는 이 파일 두 줄로 바꾼다).
  let secretPlain = readSecretFor(apiKey);
  if (!secretPlain) {
    secretPlain = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretOut, `DEMO_SYNC_API_KEY=${apiKey}\nDEMO_SYNC_SECRET=${secretPlain}\n`, { mode: 0o600 });
    console.log('싱크 시크릿을 새로 발급해 파일에 적었습니다.');
  }
  await query(`UPDATE companies SET api_secret_hash = $2, api_secret = NULL WHERE id = $1::uuid AND is_demo = true`, [companyId, hashSecret(secretPlain)]);

  // ③ 계정 · 회신번호
  let userId: string;
  if (existingUser.rows.length) {
    userId = String(existingUser.rows[0].user_id);
  } else {
    // ★2026-10-21 실사 준비 S2(D-01) — 화면 발급이 아니라 서버 관리 스크립트 발급으로 남긴다(발급자 칸 대신 스크립트 · OS 계정)
    const user = await createCompanyAdminUser(companyId, LOGIN_ID, password, '시연 관리자', { channel: 'script', script: 'setup-demo-company' });
    userId = String(user.id);
    console.log(`관리자 계정을 만들었습니다: ${LOGIN_ID}`);
  }
  // 회신번호 1행 — 시드만 넣는다(사람 입구 = 시연이면 거절 그대로 · 발송 0 = 큐 적재 CT 최후 방어). 없으면 화면의 초안 만들기가 막힌다.
  await query(
    `INSERT INTO callback_numbers (company_id, phone, label, is_default)
     SELECT $1::uuid, $2, '시연 · 발송 안 됨', true
      WHERE NOT EXISTS (SELECT 1 FROM callback_numbers WHERE company_id = $1::uuid)`,
    [companyId, DEMO_CALLBACK],
  );
  // 맞춤 칸 이름 — 고객 적재보다 먼저(늦으면 수집 경로 안전망이 칸 이름을 키 글자로 만들어 둔다).
  if (PROFILE.customFieldLabels?.length) {
    const n = await upsertCustomFieldDefinitions(companyId, PROFILE.customFieldLabels.map((f) => ({ fieldKey: f.fieldKey, label: f.label })));
    if (n !== PROFILE.customFieldLabels.length) throw new Error(`맞춤 칸 이름을 ${n}개만 넣었습니다(기대 ${PROFILE.customFieldLabels.length}). 로그를 확인한 뒤 다시 실행하세요.`);
  }

  // ④ 고객 · 구매 타임라인 — 완료 판정 = v2 구매 건수가 그날 기대값에 닿았는가(덜 들어갔으면 다시 보낸다 · 같은 키라 이중 적재 0)
  const now = new Date();
  const today = kstDate(now);
  const counts = await query(
    `SELECT (SELECT COUNT(*)::int FROM customers WHERE company_id = $1::uuid) AS customers,
            (SELECT COUNT(*)::int FROM purchases WHERE company_id = $1::uuid AND source_row_key LIKE 'demo-v2-%') AS purchases`,
    [companyId],
  );
  if (Number(counts.rows[0].customers) < DEMO_SEED_CUSTOMERS || Number(counts.rows[0].purchases) < expectedSeedPurchaseCount(today, PROFILE)) {
    const seeded = await pushDemoSeed({ apiKey, apiSecret: secretPlain }, now);
    console.log(`고객 ${seeded.customers}명 · 구매 ${seeded.purchases}건을 싱크 경로로 넣었습니다.`);
  }

  // 브랜드 세팅(프로필에 있을 때) — 등급 순서는 여정 진단 · 상위 등급 자동마케팅보다 먼저 · 이미 정해 둔 값은 덮지 않는다.
  if (SETUP.brand) {
    if (!(await hasGradeOrderConfig(companyId))) {
      await saveGradeRanks(companyId, userId, SETUP.brand.gradeRanks);
      console.log('등급 순서를 정했습니다.');
    }
    // 「넣었다」 판정 = 값마다 제 저장값(색 = 저장된 키트의 대표색 · 기본 정보 = 브랜드 이름). 하나가 덜 들어간 채 끊겨도 다시 돌리면 그것만 채운다(Codex 1R · 2R).
    if (!String((await getCompanyBrandKitRaw(companyId))?.primary_color || '').trim()) {
      await updateCompanyBrandKit(companyId, SETUP.brand.kit);
      if (!String((await getCompanyBrandKitRaw(companyId))?.primary_color || '').trim()) throw new Error('브랜드 색이 저장되지 않았습니다(companies.brand_kit 칸 확인). 로그를 확인한 뒤 다시 실행하세요.');
      console.log('브랜드 색을 넣었습니다.');
    }
    if (!String((await getBrandBasicInfo(companyId)).brand_name || '').trim()) {
      await updateBrandBasicInfo(companyId, SETUP.brand.basic);
      console.log('브랜드 기본 정보를 넣었습니다.');
    }
  }

  // ⑤ 여정 7 — 간격 = AI 진단 실측 CT(이 회사 데이터) · 상품 = 관측 목록 상위(그 CT 가 관측 목록에서 뽑는다 · 시연 회사는 구매 원장 문만 있다)
  const diagnosis = await buildJourneyDiagnosis(companyId);
  const products = await loadProductCycles(companyId, 2);
  if (products.length < 2) throw new Error(`다시 많이 사는 상품이 ${products.length}개뿐입니다(표본 부족). 구매 적재를 확인한 뒤 다시 실행하세요.`);
  for (const pl of diagnosis.flowPlan) {
    console.log(`간격 ${pl.title}: ${pl.daysFromStart.map((d) => `D+${d}`).join(' · ')}${pl.dormantDays ? ` · 휴면 ${pl.dormantDays}일` : ''}${pl.measured ? ' (실측)' : ' (참고)'}`);
  }
  const plan: DemoJourney[] = [...flowJourneys(diagnosis.flowPlan), ...products.map(productJourney)];
  const toActivate: string[] = [];
  for (const j of plan) {
    const has = await query(`SELECT id, status FROM journeys WHERE company_id = $1::uuid AND name = $2 AND archived_at IS NULL LIMIT 1`, [companyId, j.name]);
    if (has.rows.length && has.rows[0].status === 'active') { console.log(`여정 켜져 있음: ${j.name}`); continue; }
    const journeyId: string = has.rows.length
      ? String(has.rows[0].id)
      : (await createJourneyFromTemplate({
        companyId, createdBy: userId, name: j.name,
        templateCode: (triggerTemplateCode(j.triggerEvent) || 'custom') as JourneyTemplateCode,
        triggerEvent: j.triggerEvent, triggerFilters: j.filters,
        callbackNumber: DEMO_CALLBACK, steps: j.steps, thresholdRecipients: 500,
      })).journeyId;
    // 문안 검증 표식 — 시연 회사는 스팸 검사(검사 발송)를 하지 않으므로 세팅 때 통과로 둔다 · 한 번에 보낼 최대 인원(켜기 필수)
    await query(
      `UPDATE journeys SET last_pretest_passed_at = NOW(), threshold_recipients_per_step = COALESCE(threshold_recipients_per_step, 500)
        WHERE id = $1::uuid AND company_id = $2::uuid`,
      [journeyId, companyId],
    );
    toActivate.push(journeyId);
  }
  if (toActivate.length > 0) {
    const out = await activateJourneysInOrder(companyId, userId, toActivate);
    if (!out.ok) throw new Error(`여정을 켜지 못했습니다: ${out.message}`);
    for (const it of out.items) {
      console.log(`여정 ${it.result.ok ? '켬' : `켜기 실패(${'code' in it.result ? it.result.code : ''}: ${'message' in it.result ? it.result.message : ''})`}: ${it.name}`);
    }
  }

  // ⑥ 자동마케팅(같은 이름이 있으면 건너뛴다)
  for (const op of SETUP.operators) {
    const hasOp = await query(`SELECT id FROM continuous_operators WHERE company_id = $1::uuid AND name = $2 AND status <> 'archived' LIMIT 1`, [companyId, op.name]);
    if (hasOp.rows.length) {
      console.log(`자동마케팅 있음: ${op.name}`);
      continue;
    }
    // 등록 = 화면 저장과 같은 CT(시연 회사 = 차감 대상 아님 · 승인 기간 없이 = 회차마다 담당자 확인). 같은 이름은 위에서 걸렀으니 키는 새로 만든다.
    await registerOperator({
      companyId, createdBy: userId, name: op.name,
      objective: op.objective,
      schedule: op.schedule, scheduleTime: op.scheduleTime, scheduleDayOfMonth: op.scheduleDayOfMonth, channel: 'lms',
      segmentKey: op.segmentKey, segmentParams: op.segmentParams,
      copyMode: 'fixed',
      fixedCopy: op.copy,
      callback: { callbackNumber: DEMO_CALLBACK, useIndividualCallback: false },
    }, { id: crypto.randomUUID() });
    console.log(`자동마케팅 만듦: ${op.name}`);
  }

  // ⑦ 이미지 보관함 예시(프로필에 있을 때) — 이미지 스튜디오로 만든 포스터를 이 회사 보관함에 스튜디오 결과물로 넣는다(화면 저장과 같은 CT).
  //   파일 자리(주소)는 회사 · 파일 이름으로 정해져 있어 다시 돌려도 한 장씩이다. 등재 전에 떠 있는 서버가 그 주소를 실제로 내주는지 본다
  //   (서버와 이 스크립트의 그림 폴더가 다르면 보관함에 깨진 그림이 생긴다).
  for (const s of SETUP.studioSamples || []) {
    const buffer = fs.readFileSync(path.join(__dirname, 'demo-assets', PROFILE.id, s.file));
    const h = crypto.createHash('sha256').update(`demo-studio-${companyId}-${s.file}`).digest('hex');
    const fileId = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
    const ext = path.extname(s.file).slice(1).toLowerCase();
    const saved = writeStudioPermanent(companyId, fileId, ext, buffer);
    if (await getAssetByUrl(companyId, saved.url)) { console.log(`보관함에 있음: ${s.title}`); continue; }
    const served = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}${saved.url}`);
    if (!served.ok) {
      const local = inappImageLocalPath(saved.url);
      if (local) fs.rmSync(local, { force: true });
      throw new Error(`서버가 보관함 그림을 내주지 않습니다(${served.status}). 서버와 이 스크립트의 그림 폴더(INAPP_IMAGE_PATH)가 같은지 확인한 뒤 다시 실행하세요.`);
    }
    const size = await sharp(buffer).metadata();
    const reg = await registerAssetConfirmed({
      companyId, createdBy: userId, kind: 'generated', origin: 'studio',
      url: saved.url, filename: buildAssetDisplayName(s.title, 'poster', ext), bytes: saved.bytes, format: ext === 'png' ? 'png' : 'jpg',
      prompt: null, channelSpec: 'poster', width: size.width ?? null, height: size.height ?? null,
    });
    if (reg.registered !== 'yes') throw new Error(`보관함에 올리지 못했습니다: ${s.title}. 같은 명령을 다시 실행하면 이어 갑니다.`);
    console.log(`보관함에 넣음: ${s.title}`);
  }

  console.log('\n── 세팅 결과 ──');
  console.log(`회사 id: ${companyId}`);
  console.log(`로그인 아이디: ${LOGIN_ID} (첫 로그인 때 비밀번호 변경)`);
  console.log(IS_BEAUTY
    ? `싱크 키·시크릿 파일: ${secretOut}(권한 600 · 화면 출력 0). 두 줄을 서버 .env 의 DEMO_SYNC_ 두 줄과 바꾸고 재기동한 뒤 이 파일은 지우세요.`
    : `싱크 키·시크릿 파일: ${secretOut}(권한 600 · 화면 출력 0). 서버 .env 의 SYNTHETIC_SYNC_KEYS 줄 끝에 「,키:시크릿」을 덧붙이고 재기동하면 매일 07시 이후 합성 데이터가 이어서 쌓입니다(기존 DEMO_SYNC_ 두 줄은 그대로 둡니다).`);
}

main().then(() => process.exit(0)).catch((err) => {
  console.error('시연 회사 세팅 실패:', err?.message || err);
  process.exit(1);
});
