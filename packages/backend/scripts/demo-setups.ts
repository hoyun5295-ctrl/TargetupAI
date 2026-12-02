/**
 * 시연 회사 업종별 세팅 값 — 회사 이름 · 여정 문안 · 자동마케팅 문안 · 브랜드 · 보관함 예시 + 그 문안을 여정 칸으로 조립하는 순수 함수.
 *   읽는 곳 = scripts/setup-demo-company.ts 하나. 고객 · 구매 값은 src/utils/demo-data.ts 프로필이 소유한다.
 *   DB · 실행이 없는 파일이라 시험(demo-profile-1202)이 문안을 그대로 읽어 발송 판정 함수로 본다.
 *   ★ 2026-12-03 Harold 「여정 문자 좀 풍성하고 성의있게 · 여정이나 자동마케팅 좀 풍성하게」 — 피부과 문안을 전부 다시 썼다(옛: 칸마다 두 문장).
 */
import type { JourneyStepDefinition } from '../src/utils/journey-builder';
import type { DmBrandKit } from '../src/utils/dm/dm-tokens';
import type { GradeRankRow } from '../src/utils/customer-grade-rank';

export type Copy = { subject: string; body: string };
export type FlowEvent = 'customer.created' | 'purchase.first' | 'cdp.purchase' | 'customer.dormant' | 'customer.dormant_return';
export interface OperatorSpec {
  name: string; objective: string; schedule: 'daily' | 'weekly' | 'monthly'; scheduleTime: string;
  /** 0(일) ~ 6(토) — 매주일 때 */
  scheduleDayOfWeek?: number;
  scheduleDayOfMonth?: number;
  segmentKey: string; segmentParams?: Record<string, number>; copy: Copy;
}
export interface FlowSetup {
  name: string;
  /** 진단 CT 가 정한 간격의 칸마다 한 글(간격이 글보다 적으면 앞에서부터 그만큼만 쓴다) */
  copy: Copy[];
  /** 진단 간격 뒤에 덧붙이는 칸 — afterDays = 바로 앞 칸에서 며칠 뒤 */
  tail?: Array<Copy & { afterDays: number }>;
}
/** 프로필마다 다른 것 = 회사 이름 · 시크릿 파일 · 여정 · 자동마케팅 문안 · 브랜드 세팅. */
export interface DemoSetup {
  companyName: string;
  secretFile: string;
  flow: Record<FlowEvent, FlowSetup>;
  /** 상품(시술) 여정을 몇 개까지 만드나 — 다시 많이 사는 상품 상위에서 */
  productMax: number;
  /** 상품 여정 칸이 나가는 날(시작 뒤 며칠째) — m = 그 상품의 사용 기간 중앙값 · product().copy 와 같은 수 */
  productDays: (m: number) => number[];
  product: (p: { name: string }) => { name: string; copy: Copy[] };
  operators: OperatorSpec[];
  brand?: { basic: Record<string, string>; kit: Partial<DmBrandKit>; gradeRanks: GradeRankRow[] };
  /** 이미지 보관함 예시 — scripts/demo-assets/<프로필>/<file> · title = 보관함 표시 이름(포스터의 큰 글자) */
  studioSamples?: Array<{ file: string; title: string }>;
}

// ───── 문안 → 여정 칸 ─────
const msg = (order: number, days: number, prevDays: number, subject: string, body: string): JourneyStepDefinition => ({
  stepOrder: order, stepType: 'message', delayHours: Math.max(0, days - prevDays) * 24, channel: 'lms', isAd: true, subject, messageTemplate: body,
});
/** 누적 일수 + 문안 → 칸(칸 사이 대기 = 앞 칸과의 차이). */
export function stepsAt(days: number[], copy: Copy[]): JourneyStepDefinition[] {
  return copy.slice(0, days.length).map((c, i) => msg(i + 1, days[i], i === 0 ? 0 : days[i - 1], c.subject, c.body));
}
/** 흐름 여정 칸 — 앞 = 진단 간격 그대로 · 뒤 = 덧붙이는 칸(앞 칸에서 afterDays 뒤). */
export function flowSteps(daysFromStart: number[], f: FlowSetup): JourneyStepDefinition[] {
  const copy: Copy[] = f.copy.slice(0, daysFromStart.length);
  const days = daysFromStart.slice(0, copy.length);
  for (const t of f.tail || []) {
    days.push((days[days.length - 1] ?? 0) + t.afterDays);
    copy.push(t);
  }
  return stepsAt(days, copy);
}
/** 상품(시술) 여정 칸. */
export function productSteps(p: { name: string; medianDays: number }, setup: DemoSetup): JourneyStepDefinition[] {
  return stepsAt(setup.productDays(p.medianDays), setup.product(p).copy);
}

// ───── 피부과 문안 재료 ─────
const body = (...paragraphs: string[]) => paragraphs.join('\n\n');
const list = (lines: readonly string[]) => lines.map((l, i) => `${i + 1}. ${l}`).join('\n');
/** 맺음 — 그 고객이 다니는 지점 이름(본원 · 강남점 · 잠실점)이 들어간다 */
const DERMA_SIGN = '한줄 피부과의원 %매장명%';

/**
 * 시술 계열마다 다른 안내 — care = 시술 뒤 주의사항 · watch = 이런 점이 있으면 연락. 시술 이름의 낱말로 고른다(위에서부터 · 모르는 시술 = 공통).
 *   병원이 시술 때 안내하는 일반 주의사항을 다시 정리해 주는 글이다(효과 · 결과를 말하지 않는다).
 */
interface DermaCare { care: readonly string[]; watch: readonly string[] }
const DERMA_CARE: ReadonlyArray<DermaCare & { match: RegExp }> = [
  {
    match: /보톡스/,
    care: ['시술 부위를 문지르거나 마사지하지 말아 주세요.', '시술 받으신 날은 눕기보다 편하게 앉아서 쉬어 주세요.', '음주와 사우나, 격한 운동은 2~3일 쉬어 주세요.', '얼굴 마사지와 경락은 2주 정도 미뤄 주세요.'],
    watch: ['시술 부위의 멍이나 부기가 가라앉지 않고 이어진다', '표정을 지을 때 양쪽이 다르게 느껴진다', '두통이나 뻐근함이 점점 심해진다'],
  },
  {
    match: /필러/,
    care: ['시술 부위를 누르거나 문지르지 말아 주세요.', '엎드려 자는 자세와 턱을 괴는 습관은 며칠 피해 주세요.', '음주와 사우나, 찜질방은 일주일 정도 쉬어 주세요.', '세안과 화장은 시술 부위를 누르지 않게 가볍게 해 주세요.'],
    watch: ['시술 부위 피부색이 하얗거나 어둡게 변한다', '통증이나 부기가 점점 심해진다', '만졌을 때 열감이 느껴진다'],
  },
  {
    match: /리프팅|슈링크|울쎄라|써마지|인모드/,
    care: ['사우나와 찜질방, 뜨거운 물 세안은 일주일 정도 피해 주세요.', '보습제를 평소보다 넉넉히 발라 주세요.', '외출할 때는 자외선 차단제를 꼭 챙겨 주세요.', '얼굴 마사지와 경락은 2주 정도 미뤄 주세요.'],
    watch: ['얼얼하거나 당기는 느낌이 며칠째 이어진다', '붉은 기나 부기가 가라앉지 않는다', '시술 부위에 물집이 생겼다'],
  },
  {
    match: /리쥬란|쥬베룩|부스터/,
    care: ['시술 부위를 손으로 만지거나 문지르지 말아 주세요.', '시술 받으신 날은 세안과 화장을 가볍게 해 주세요.', '음주와 사우나, 격한 운동은 2~3일 쉬어 주세요.', '보습과 자외선 차단을 꼼꼼히 챙겨 주세요.'],
    watch: ['주사 자국이나 볼록한 자리가 가라앉지 않고 이어진다', '멍이나 붉은 기가 점점 넓어진다', '따갑거나 가려운 느낌이 심해진다'],
  },
  {
    match: /토닝|IPL/,
    care: ['외출할 때는 자외선 차단제를 꼼꼼히 발라 주세요.', '세안은 미지근한 물로 부드럽게 해 주세요.', '각질 제거와 스크럽, 때밀이는 일주일 정도 쉬어 주세요.', '사우나와 찜질방은 2~3일 피해 주세요.'],
    watch: ['붉은 기나 화끈거림이 가라앉지 않고 이어진다', '시술 부위가 평소보다 심하게 건조하고 당긴다', '색이 짙어진 자리나 물집이 생겼다'],
  },
  {
    match: /프락셀/,
    care: ['딱지는 억지로 떼지 말고 저절로 떨어지게 두세요.', '재생 크림과 보습제를 자주 덧발라 주세요.', '외출할 때는 자외선 차단제를 꼼꼼히 발라 주세요.', '사우나와 음주, 격한 운동은 일주일 정도 쉬어 주세요.'],
    watch: ['붉은 기나 화끈거림이 점점 심해진다', '진물이 나거나 물집이 생겼다', '딱지가 떨어진 자리가 계속 따갑다'],
  },
  {
    match: /제모/,
    care: ['시술 부위의 털은 뽑지 말고 면도로만 정리해 주세요.', '사우나와 뜨거운 물 샤워는 2~3일 피해 주세요.', '시술 부위에 보습제를 발라 주세요.', '햇빛에 드러나는 부위는 자외선 차단제를 챙겨 주세요.'],
    watch: ['붉은 기나 가려움이 가라앉지 않고 이어진다', '시술 부위에 물집이나 딱지가 생겼다', '털구멍 주변이 붓고 아프다'],
  },
  {
    match: /아쿠아필|압출|재생 관리/,
    care: ['시술 부위를 손으로 만지지 말아 주세요.', '각질 제거제와 자극이 강한 화장품은 2~3일 쉬어 주세요.', '세안 뒤에는 바로 보습제를 발라 주세요.', '외출할 때는 자외선 차단제를 챙겨 주세요.'],
    watch: ['붉은 기가 가라앉지 않고 이어진다', '따갑거나 가려운 느낌이 심해진다', '평소 쓰던 화장품을 바르면 자극이 느껴진다'],
  },
];
const DERMA_CARE_COMMON: DermaCare = {
  care: ['보습제를 평소보다 넉넉히 발라 주세요.', '외출할 때는 자외선 차단제를 꼭 챙겨 주세요.', '음주와 사우나, 격한 운동은 2~3일 쉬어 주세요.', '시술 부위는 손으로 만지지 말아 주세요.'],
  watch: ['붉은 기나 부기가 가라앉지 않고 이어진다', '통증이나 가려움이 점점 심해진다', '시술 부위에 물집이나 진물이 생겼다'],
};
const dermaCareOf = (name: string): DermaCare => DERMA_CARE.find((f) => f.match.test(name)) ?? DERMA_CARE_COMMON;

export const SETUPS: Record<string, DemoSetup> = {
  beauty: {
    productMax: 2,
    // 첫 문자 = 사용 기간 그대로(생성기 상품 규칙과 같다 · 회의론자 D5) · 둘째 = 일주일 뒤.
    productDays: (m) => [m, m + 7],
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
  // 피부과 — 문안에 시술 전후 비교 · 효과 단정 · 최상급 표현 · 지어낸 할인을 쓰지 않는다(안내 · 주의사항 · 예약 권유만 · 시험이 낱말로 지킨다).
  //   칸이 나가는 날은 진단 CT 가 정한다(첫 시술 = 다음 날부터 · 재방문 = 사흘 뒤부터) → 여정 문안에 「오늘 · 어제」 같은 날짜 말을 쓰지 않는다.
  //   변수는 %고객명% · %매장명% · %고객등급% 만 쓴다(그 회사 편집 화면에 뜨는 이름 · 제목에는 변수를 넣지 않는다).
  derma: {
    companyName: '한줄 피부과의원(시연)',
    secretFile: 'demo-sync-derma.env',
    flow: {
      'customer.created': { name: '첫 방문 환영', copy: [
        { subject: '방문해 주셔서 감사합니다', body: body(
          '%고객명%님, 한줄 피부과의원 %매장명%에 등록해 주셔서 감사합니다.',
          '상담 때 말씀해 주신 피부 고민과 관심 시술은 차트에 꼼꼼히 기록해 두었습니다. 다음에 오시면 처음부터 다시 설명하실 필요 없이 이어서 상담해 드려요.',
          `앞으로 이 번호로 이런 안내를 보내 드립니다.\n${list(['시술 뒤 관리 방법과 주의사항', '다음 관리 시기 안내', '진료 일정과 병원 소식'])}`,
          '궁금한 점은 언제든 편하게 문의해 주세요.',
          DERMA_SIGN,
        ) },
        { subject: '피부 상담은 이렇게 진행됩니다', body: body(
          '%고객명%님, 처음이라 어떤 관리가 맞을지 고민되실 수 있어요.',
          `한줄 피부과의원의 첫 상담은 이렇게 진행됩니다.\n${list(['피부 상태 확인: 지금 피부 타입과 고민 부위를 함께 살펴봅니다.', '원장 상담: 생활 습관과 일정에 맞는 관리 방향을 설명해 드립니다.', '계획 안내: 필요한 시술과 횟수, 비용을 미리 알려 드립니다.'])}`,
          '상담만 받으셔도 괜찮습니다. 결정은 충분히 생각해 보신 뒤에 하셔도 돼요.',
          DERMA_SIGN,
        ) },
        { subject: '예약 방법 안내', body: body(
          '%고객명%님, 진료 예약 방법을 안내해 드려요.',
          list(['전화 예약: %매장명% 대표번호로 연락해 주세요.', '카카오톡 채널: 한줄 피부과의원을 검색해 원하시는 날짜를 남겨 주세요.', '방문 예약: 내원하셨을 때 다음 일정을 함께 잡아 드립니다.']),
          '평일 저녁과 토요일은 예약이 빨리 차는 편이라 일주일 전쯤 미리 잡으시면 원하시는 시간에 오시기 좋아요. 일정이 바뀌면 하루 전까지만 알려 주세요.',
          DERMA_SIGN,
        ) },
      ] },
      'purchase.first': { name: '첫 시술 후 관리 안내', copy: [
        { subject: '시술 후 주의사항 안내', body: body(
          '%고객명%님, 첫 시술 받으시느라 수고 많으셨어요.',
          `시술 뒤 며칠 동안은 아래 내용을 지켜 주세요.\n${list(['사우나와 찜질방, 격한 운동은 2~3일 쉬어 주세요.', '음주는 일주일 정도 피해 주세요.', '세안은 미지근한 물로 부드럽게 하고 보습제는 평소보다 넉넉히 발라 주세요.', '외출할 때는 자외선 차단제를 꼭 챙겨 주세요.'])}`,
          '붉은 기나 부기는 사람마다 가라앉는 속도가 다릅니다. 불편함이 이어지면 참지 마시고 바로 연락해 주세요.',
          DERMA_SIGN,
        ) },
        { subject: '시술 받으신 뒤 피부는 어떠신가요', body: body(
          '%고객명%님, 첫 시술을 받으신 뒤 피부 상태는 어떠신가요?',
          '피부 관리는 한 번으로 끝내기보다 상태를 보면서 간격을 두고 이어 가시는 분이 많습니다. 지난 상담 때 안내해 드린 계획을 기준으로 다음 방문 시기를 잡아 보세요.',
          `이런 점이 있었다면 다음 방문 때 꼭 말씀해 주세요.\n${list(['시술 뒤 붉은 기나 따가움이 오래 이어졌다', '평소 쓰던 화장품이 갑자기 맞지 않는다', '다른 부위 고민이 새로 생겼다'])}`,
          '차트에 기록해 두고 다음 관리에 반영하겠습니다.',
          DERMA_SIGN,
        ) },
        { subject: '다음 관리 계획을 함께 세워 보세요', body: body(
          '%고객명%님, 첫 시술 뒤로 시간이 꽤 지났어요.',
          '피부는 계절과 생활 습관에 따라 계속 달라집니다. 지금 상태를 다시 확인하고 관리 계획을 새로 세워 볼 때예요.',
          `다음 방문 때 이렇게 도와드립니다.\n${list(['지난 시술 기록을 보면서 지금 피부 상태를 확인합니다.', '이어서 할 관리와 쉬어도 되는 관리를 구분해 드립니다.', '일정과 비용을 미리 안내해 드립니다.'])}`,
          '편하신 날짜를 알려 주시면 %고객명%님 기록을 미리 준비해 두겠습니다.',
          DERMA_SIGN,
        ) },
      ] },
      'cdp.purchase': {
        name: '재방문 감사',
        copy: [
          { subject: '다시 찾아 주셔서 감사합니다', body: body(
            '%고객명%님, 한줄 피부과의원을 다시 찾아 주셔서 감사합니다.',
            `이번 시술 뒤에도 기본 관리는 같습니다.\n${list(['보습제를 평소보다 넉넉히 발라 주세요.', '자외선 차단제는 흐린 날에도 챙겨 주세요.', '각질 제거와 스크럽은 일주일 정도 쉬어 주세요.'])}`,
            '꾸준히 오시는 분들은 시술 기록이 쌓여 있어 피부 변화에 맞춰 관리 간격을 조정해 드리기 좋습니다. 불편한 점이나 궁금한 점은 언제든 문의해 주세요.',
            DERMA_SIGN,
          ) },
          { subject: '다음 관리 시기 안내', body: body(
            '%고객명%님, 지난 시술 뒤 다음 관리 시기가 다가오고 있어요.',
            '안내해 드린 주기에 맞춰 오시면 지난 기록을 이어서 볼 수 있어 상담이 한결 수월합니다.',
            `예약하실 때 알려 주시면 좋아요.\n${list(['원하시는 날짜와 시간대', '지난 시술 뒤 불편했던 점', '새로 상담받고 싶은 부위'])}`,
            '예약은 전화와 카카오톡 채널로 받고 있습니다. 원하시는 날짜가 있으면 미리 잡아 두세요.',
            DERMA_SIGN,
          ) },
        ],
        tail: [
          { afterDays: 21, subject: '꾸준한 관리를 도와드립니다', body: body(
            '%고객명%님, 요즘 피부 컨디션은 어떠신가요?',
            '한줄 피부과의원은 다녀가신 분들의 시술 기록을 바탕으로 다음 관리 시기를 챙겨 드리고 있습니다. 바쁘셔서 시기를 놓치셨더라도 괜찮아요. 지금 상태에 맞춰 일정을 다시 잡아 드립니다.',
            `집에서 챙기면 좋은 기본 관리\n${list(['세안 뒤 바로 보습제 바르기', '외출 30분 전에 자외선 차단제 바르기', '물 자주 마시고 충분히 자기'])}`,
            '편하신 날짜를 알려 주시면 예약을 도와드릴게요.',
            DERMA_SIGN,
          ) },
        ],
      },
      'customer.dormant': {
        name: '오랜만에 안부 인사',
        copy: [
          { subject: '오랜만에 인사드려요', body: body(
            '%고객명%님, 한줄 피부과의원에서 오랜만에 인사드려요.',
            '마지막으로 오신 뒤 시간이 꽤 지났는데, 요즘 피부 컨디션은 어떠신가요? 계절이 바뀌면 피부 고민도 달라지곤 합니다.',
            `오랜만에 오셔도 부담 없으시도록 이렇게 준비해 두었습니다.\n${list(['지난 시술 기록을 그대로 보관하고 있어 처음부터 다시 설명하실 필요가 없습니다.', '시술 없이 상담만 받으셔도 됩니다.', '예전과 달라진 피부 상태에 맞춰 관리 방향을 다시 잡아 드립니다.'])}`,
            '편하실 때 들러 주세요.',
            DERMA_SIGN,
          ) },
          { subject: '피부 상태 점검 안내', body: body(
            '%고객명%님, 오랫동안 관리를 쉬셨다면 지금 피부 상태부터 확인해 보시길 권해 드려요.',
            `점검은 이렇게 진행됩니다.\n${list(['피부 타입과 수분 상태를 살펴봅니다.', '색소와 모공, 탄력처럼 신경 쓰이시는 부위를 함께 확인합니다.', '지금 필요한 관리와 미뤄도 되는 관리를 구분해 설명해 드립니다.'])}`,
            '점검 뒤에 시술을 꼭 받으셔야 하는 것은 아닙니다. 편하게 상담만 받고 가셔도 좋아요.',
            DERMA_SIGN,
          ) },
        ],
        tail: [
          { afterDays: 14, subject: '기록은 그대로 보관하고 있습니다', body: body(
            '%고객명%님, 바쁜 일상에 피부 관리는 뒤로 밀리기 쉽죠.',
            '한줄 피부과의원은 %고객명%님의 시술 기록과 상담 내용을 그대로 보관하고 있습니다. 언제 다시 오시더라도 이어서 관리해 드릴 수 있어요.',
            `다시 시작하실 때 참고해 주세요.\n${list(['예약은 전화와 카카오톡 채널로 받고 있습니다.', '평일 낮 시간대가 비교적 여유롭습니다.', '담당 실장이 바뀌었더라도 기록을 보고 이어서 안내해 드립니다.'])}`,
            '생각나실 때 편하게 연락 주세요.',
            DERMA_SIGN,
          ) },
        ],
      },
      'customer.dormant_return': {
        name: '다시 오신 고객 환영',
        copy: [
          { subject: '다시 만나 반갑습니다', body: body(
            '%고객명%님, 한줄 피부과의원을 다시 찾아 주셔서 정말 반갑습니다.',
            `오랜만에 받으신 시술이라 피부가 예전보다 예민하게 느껴질 수 있어요. 며칠 동안은 이렇게 관리해 주세요.\n${list(['보습제를 평소보다 넉넉히 발라 주세요.', '자외선 차단제를 꼭 챙겨 주세요.', '사우나와 음주, 격한 운동은 2~3일 쉬어 주세요.'])}`,
            '지난 기록과 이번 상담 내용을 함께 정리해 두었습니다. 다음에 오시면 이어서 관리해 드릴게요.',
            DERMA_SIGN,
          ) },
        ],
        tail: [
          { afterDays: 6, subject: '시술 받으신 부위는 괜찮으신가요', body: body(
            '%고객명%님, 오랜만에 시술 받으신 부위는 편안하신가요?',
            `아래와 같은 점이 있으면 참지 마시고 바로 연락해 주세요.\n${list(['붉은 기나 부기가 며칠째 가라앉지 않는다', '따갑거나 가려운 느낌이 점점 심해진다', '평소 쓰던 화장품을 바르면 자극이 느껴진다'])}`,
            '별다른 불편이 없으셨다면 지금처럼 보습과 자외선 차단만 꾸준히 챙겨 주시면 됩니다.',
            DERMA_SIGN,
          ) },
          { afterDays: 14, subject: '다음 방문 시기 안내', body: body(
            '%고객명%님, 다시 시작하신 관리가 끊기지 않도록 다음 방문 시기를 안내해 드려요.',
            '상담 때 말씀드린 주기에 맞춰 오시면 피부 상태를 보면서 관리 간격을 조정해 드릴 수 있습니다.',
            `예약하실 때 참고해 주세요.\n${list(['원하시는 날짜와 시간대를 두세 개 알려 주시면 잡기 쉽습니다.', '평일 저녁과 토요일은 일주일 전쯤 예약해 주세요.', '일정이 바뀌면 하루 전까지만 알려 주세요.'])}`,
            DERMA_SIGN,
          ) },
        ],
      },
    },
    productMax: 4,
    // 시술 다음 날 주의사항 · 사흘째 경과 확인 · 사용 기간(다음 관리 시기) · 그 일주일 뒤. 사용 기간이 사흘 이하로 잡혀도 칸 순서가 뒤집히지 않게 나흘째부터.
    productDays: (m) => { const due = Math.max(m, 4); return [1, 3, due, due + 7]; },
    product: (p) => {
      const c = dermaCareOf(p.name);
      return {
        name: `${p.name} 다음 관리 안내`,
        copy: [
          { subject: `${p.name} 시술 후 관리 안내`, body: body(
            `%고객명%님, ${p.name} 시술 받으시느라 수고 많으셨어요.`,
            `병원에서 안내해 드린 주의사항을 한 번 더 정리해 드립니다.\n${list(c.care)}`,
            '경과는 사람마다 다를 수 있습니다. 불편함이 이어지면 참지 마시고 바로 연락해 주세요.',
            DERMA_SIGN,
          ) },
          { subject: `${p.name} 경과 확인`, body: body(
            `%고객명%님, ${p.name} 시술을 받으신 부위는 편안하신가요?`,
            `아래와 같은 점이 있으면 참지 마시고 바로 연락해 주세요.\n${list(c.watch)}`,
            '별다른 불편이 없으시다면 안내해 드린 관리만 이어 가시면 됩니다. 궁금한 점은 언제든 편하게 문의해 주세요.',
            DERMA_SIGN,
          ) },
          { subject: `${p.name} 다음 관리 시기 안내`, body: body(
            `%고객명%님, 지난 ${p.name} 시술 뒤 다음 관리 시기가 됐어요.`,
            '이 시술은 피부 상태를 보면서 간격을 두고 이어 가시는 분이 많습니다. 지난 기록을 미리 확인해 두고 맞이하겠습니다.',
            `예약하실 때 알려 주시면 좋아요.\n${list(['원하시는 날짜와 시간대', '지난 시술 뒤 불편했던 점', '함께 상담받고 싶은 부위'])}`,
            '예약은 전화와 카카오톡 채널로 받고 있습니다.',
            DERMA_SIGN,
          ) },
          { subject: `${p.name} 예약 안내`, body: body(
            `%고객명%님, ${p.name} 관리 시기가 조금 지났어요.`,
            '바쁘셔서 놓치셨더라도 괜찮습니다. 지금 피부 상태를 먼저 확인하고 일정을 다시 잡아 드릴게요.',
            `예약 방법\n${list(['전화: %매장명% 대표번호로 연락해 주세요.', '카카오톡 채널: 한줄 피부과의원을 검색해 원하시는 날짜를 남겨 주세요.', '평일 낮 시간대는 비교적 여유롭습니다.'])}`,
            '시술이 부담스러우시면 상담만 받으셔도 됩니다.',
            DERMA_SIGN,
          ) },
        ],
      };
    },
    // 대상 = 이미 쓰던 근거(생일 · 등급 순서 · 마지막 구매일 · 전체)로 열리는 축만. 매일 · 매주는 회차 기간 축(생일) · 변화 축(등급 상승 · 발길 끊김)만 — 같은 고객이 되풀이해 받지 않는다.
    operators: [
      {
        name: '생일 축하 메시지', objective: '오늘 생일인 고객에게 축하 메시지를 보낸다', schedule: 'daily', scheduleTime: '10:00', segmentKey: 'birthday',
        copy: { subject: '생일 축하드립니다', body: body(
          '%고객명%님, 생일을 진심으로 축하드립니다.',
          '한줄 피부과의원을 믿고 찾아 주셔서 늘 감사한 마음입니다. 생일인 오늘만큼은 바쁜 일상을 잠시 내려놓고 편안하고 행복한 하루 보내시길 바랍니다.',
          '새로운 한 해도 건강하게 보내실 수 있도록 %매장명% 식구 모두가 곁에서 챙기겠습니다.',
          '다시 한번 생일 축하드립니다.',
          `${DERMA_SIGN} 드림`,
        ) },
      },
      {
        name: 'VIP 고객 감사 인사', objective: '가장 높은 등급 고객에게 매달 감사 인사와 예약 안내를 보낸다', schedule: 'monthly', scheduleDayOfMonth: 1, scheduleTime: '11:00', segmentKey: 'vip',
        copy: { subject: '늘 찾아 주셔서 감사합니다', body: body(
          '%고객명%님, 늘 한줄 피부과의원을 믿고 찾아 주셔서 감사합니다.',
          '오랫동안 꾸준히 찾아 주신 덕분에 %고객명%님의 피부 기록이 차곡차곡 쌓였습니다. 이번 달에도 그 기록을 바탕으로 관리를 이어 가겠습니다.',
          `이번 달 방문 전에 확인해 주세요.\n${list(['원하시는 날짜가 있으면 담당 실장에게 미리 알려 주세요.', '지난 시술 뒤 달라진 점이 있으면 편하게 말씀해 주세요.', '새로 궁금한 관리가 있으면 상담 시간을 넉넉히 잡아 드립니다.'])}`,
          '언제나 감사드립니다.',
          `${DERMA_SIGN} 드림`,
        ) },
      },
      {
        name: '최근 시술 고객 관리 안내', objective: '최근 30일 안에 시술 받은 고객에게 시술 후 관리 방법을 안내한다', schedule: 'monthly', scheduleDayOfMonth: 15, scheduleTime: '14:00',
        segmentKey: 'recent_buyers', segmentParams: { days: 30 },
        copy: { subject: '시술 후 관리 안내', body: body(
          '%고객명%님, 최근 시술 받으신 부위는 편안하신가요?',
          `시술 뒤에는 평소보다 기본 관리가 중요합니다.\n${list(['보습: 세안 뒤 바로 보습제를 발라 주세요.', '자외선 차단: 흐린 날과 실내에서도 챙겨 주세요.', '자극 줄이기: 각질 제거와 스크럽, 뜨거운 사우나는 쉬어 주세요.', '생활 습관: 물을 자주 마시고 충분히 주무세요.'])}`,
          '붉은 기나 따가움처럼 불편한 점이 이어지면 참지 마시고 바로 연락해 주세요. 다음 관리 시기가 궁금하시면 담당 실장이 안내해 드립니다.',
          DERMA_SIGN,
        ) },
      },
      {
        name: '등급 상승 축하 인사', objective: '지난번보다 고객 등급이 오른 고객에게 감사 인사를 보낸다', schedule: 'weekly', scheduleDayOfWeek: 1, scheduleTime: '11:00', segmentKey: 'grade_up',
        copy: { subject: '고객 등급이 올랐습니다', body: body(
          '%고객명%님, 한줄 피부과의원 고객 등급이 %고객등급% 등급으로 올랐습니다.',
          '꾸준히 믿고 찾아 주신 덕분입니다. 진심으로 감사드립니다.',
          `앞으로도 이렇게 챙겨 드리겠습니다.\n${list(['시술 기록을 바탕으로 다음 관리 시기를 먼저 안내해 드립니다.', '궁금한 점은 담당 실장이 이어서 상담해 드립니다.', '피부 상태가 달라지면 관리 계획을 다시 맞춰 드립니다.'])}`,
          '늘 감사한 마음으로 맞이하겠습니다.',
          `${DERMA_SIGN} 드림`,
        ) },
      },
      {
        name: '발길이 뜸해진 고객 안부', objective: '꾸준히 오다가 60일 넘게 방문이 없는 고객에게 안부와 예약 안내를 보낸다', schedule: 'weekly', scheduleDayOfWeek: 3, scheduleTime: '14:00',
        segmentKey: 'went_quiet', segmentParams: { days: 60 },
        copy: { subject: '요즘 피부는 어떠신가요', body: body(
          '%고객명%님, 한줄 피부과의원입니다. 요즘 피부 컨디션은 어떠신가요?',
          '꾸준히 오시다가 한동안 뵙지 못해 안부 여쭙니다. 바쁘셔서 관리 시기를 놓치셨더라도 괜찮아요.',
          list(['지난 시술 기록은 그대로 보관하고 있습니다.', '지금 피부 상태에 맞춰 일정을 다시 잡아 드립니다.', '시술 없이 상담만 받으셔도 됩니다.']),
          '편하신 날짜를 알려 주시면 예약을 도와드릴게요.',
          DERMA_SIGN,
        ) },
      },
      {
        name: '이달의 피부 관리 안내', objective: '전체 고객에게 매달 집에서 챙길 피부 관리 방법과 예약 방법을 안내한다', schedule: 'monthly', scheduleDayOfMonth: 25, scheduleTime: '11:00', segmentKey: 'all',
        copy: { subject: '이달의 피부 관리 안내', body: body(
          '%고객명%님, 한줄 피부과의원에서 이달의 피부 관리 안내를 보내 드립니다.',
          `계절이 바뀔 때마다 피부가 필요로 하는 관리도 달라집니다. 집에서 챙기실 수 있는 기본 관리부터 확인해 보세요.\n${list(['세안은 미지근한 물로 짧게 해 주세요.', '세안 뒤 3분 안에 보습제를 발라 주세요.', '자외선 차단제는 계절과 상관없이 챙겨 주세요.', '실내가 건조하면 가습기나 젖은 수건으로 습도를 맞춰 주세요.'])}`,
          '집에서 하는 관리로 풀리지 않는 고민은 상담으로 도와드리겠습니다. 예약은 전화와 카카오톡 채널로 받고 있어요.',
          DERMA_SIGN,
        ) },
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
