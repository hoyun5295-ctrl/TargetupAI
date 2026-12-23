/**
 * ★ 2026-12-03 업종 제안 페이지 틀(설계서 docs/2026-12-03-pitch-template-design.md §3-1 · §3-2) — 순수 · DB 0
 *   Harold 1203 「AI 영업을 대체 · HTML 페이지로 · 모바일 DM · 이메일 마케팅을 모션그래픽으로 · 각 업체 것으로 그 부분만 변경 · 큰 틀은 유지」
 *   틀 다섯(화장품 · 의류 · 요식업 · 커머스 · 피부과) = 완성된 쪽 한 벌 · 업체마다 바뀌는 것 = 업체 이름 · 칸 이미지 · 칸 아래 제품명뿐.
 *   필수 네 묶음(데이터 받는 길 · 특화 서비스 · 한줄로AI · Team 한줄로)은 공통 쪽이라 틀이 끌 수 없다(시험 pitch-template-1203).
 *   쪽 꼴 · 움직임 = 신사에그 제안(원장 docs/2026-10-07-feature-leak-lockdown.md §7)과 같은 방식 · 글은 업종마다 새로 썼다.
 *   ⛔ 보이는 글자에 가운뎃점 · 줄표 · 모델명 · 가격 · 로드맵 · 업체 사실(매출 · 고객 수 · 행사) · 효능 단정 0 · 이름 자리 = pitchCompanyText 하나.
 *   여정 시작 조건 이름 = utils/journey-trigger-capability.ts 라벨 그대로(구현된 것만).
 */
import fs from 'fs';
import path from 'path';
import { escapeHtml } from './dm/dm-section-renderer';
import { hasBenefitPattern, type PosterTexts } from './image-studio';
import { pitchCfOf, pitchCfSrc } from './pitch-cf';

export type PitchTemplateKey = 'beauty' | 'fashion' | 'food' | 'commerce' | 'derma';
export const PITCH_TEMPLATE_KEYS: readonly PitchTemplateKey[] = ['beauty', 'fashion', 'food', 'commerce', 'derma'];

/** 칸 자리 — 포스터(이미지 스튜디오 한 장) · 카드(누끼 합성 · AI 0) */
export type PitchSlotRole = 'poster' | 'dm_hero' | 'dm_card' | 'mail_hero' | 'mail_block';
export interface PitchSlot {
  id: string;
  role: PitchSlotRole;
  kind: 'poster' | 'card';
  /** 쓰는 제품 순번(0부터 · 올린 스샷 순서) */
  product: number;
  /** 카드 칸 픽셀 크기(포스터는 스튜디오 크기) */
  w: number;
  h: number;
  /** 포스터 칸 고정 글자(업체 사실 0 · 혜택 꼴 0) · 포스터 쪽 설명 한 줄 */
  texts?: PosterTexts;
  caption?: string;
}

interface Nouns { customer: string; record: string; company: string; goods: string }
interface Journey { name: string; trigger: string; when: string; steps: string; goal: string }
export interface PitchCopy {
  noun: Nouns;
  cover: { title: string; sub: string; chips: string[] };
  flow: { title: string; sub: string; moments: Array<[string, string]> };
  journeys: { title: string; rows: Journey[]; auto: Array<[string, string]> };
  dm: { sms: string; headline: string; sub: string; cta: string };
  mail: { subject: string; headline: string; cta: string };
  team: { ask: string; item: string };
  rules: string[];
  weeks: Array<{ title: string; items: string[]; out: string }>;
}
/** 영상 쪽 예시 CF = utils/pitch-cf.ts 후보표(★1209 · ★1219 C196 고르기) */
export interface PitchTemplate { key: PitchTemplateKey; label: string; productCount: number; slots: PitchSlot[]; copy: PitchCopy }

const POSTER = { w: 1080, h: 1440 };
const CARD = { dm_hero: { w: 1080, h: 810 }, dm_card: { w: 800, h: 800 }, mail_hero: { w: 1200, h: 600 }, mail_block: { w: 800, h: 800 } } as const;

/** 칸 정의 만들기 — 포스터 셋 · DM 대표 · DM 카드 둘 · 이메일 대표 · 이메일 블록 셋(제품 순번은 틀마다) */
function slotsOf(p: {
  posters: Array<[number, PosterTexts, string]>;
  dmHero: number; dmCards: number[]; mailHero: number; mailBlocks: number[];
}): PitchSlot[] {
  return [
    ...p.posters.map(([product, texts, caption], i): PitchSlot => ({ id: `poster${i + 1}`, role: 'poster', kind: 'poster', product, ...POSTER, texts, caption })),
    { id: 'dm_hero', role: 'dm_hero', kind: 'card', product: p.dmHero, ...CARD.dm_hero },
    ...p.dmCards.map((product, i): PitchSlot => ({ id: `dm_card${i + 1}`, role: 'dm_card', kind: 'card', product, ...CARD.dm_card })),
    { id: 'mail_hero', role: 'mail_hero', kind: 'card', product: p.mailHero, ...CARD.mail_hero },
    ...p.mailBlocks.map((product, i): PitchSlot => ({ id: `mail_block${i + 1}`, role: 'mail_block', kind: 'card', product, ...CARD.mail_block })),
  ];
}

const THANKS: PosterTexts = { label: '감사 인사', title: '늘 고맙습니다', subtitle: '자주 찾아 주시는 고객님께' };
const SMS = (line: string) => `(광고) {업체}<br><span class="v">김한줄</span>님, ${line}<br><span class="lnk">DM 주소</span><br>무료수신거부 080-000-0000`;
const WEEK_LAST = { title: '켜기와 첫 결과', items: ['여정 켜기', '자동 마케팅 시작', '첫 결과 확인'], out: '첫 결과' };
const WEEK_THIRD = { title: '문안 확인과 테스트', items: ['문안과 이미지 확정', '담당자 휴대폰으로 미리 받기', '스팸 확인'], out: '확정 문안' };

export const PITCH_TEMPLATES: Record<PitchTemplateKey, PitchTemplate> = {
  beauty: {
    key: 'beauty', label: '화장품', productCount: 6,
    slots: slotsOf({
      posters: [
        [0, { label: '이번 달 추천', title: '데일리 케어', subtitle: '매일 손이 가는 그 제품' }, '재구매 안내 여정과 함께'],
        [1, { label: '계절 추천', title: '계절이 바뀔 때', subtitle: '이번 계절에 맞춰 골랐어요' }, '계절 추천 자동 마케팅과 함께'],
        [4, THANKS, 'VIP 감사 인사와 함께'],
      ],
      dmHero: 0, dmCards: [1, 2], mailHero: 3, mailBlocks: [4, 5, 2],
    }),
    copy: {
      noun: { customer: '고객', record: '구매 기록', company: '회사', goods: '제품' },
      cover: {
        title: '다 써 갈 때쯤 먼저 닿는<br><em>화장품 고객 관리</em>',
        sub: '첫 구매 감사부터 다 써 갈 때의 재구매 안내, 계절이 바뀔 때의 추천, 오랜만의 안부까지. 맞는 고객에게 맞는 때 닿게 하는 방법을 {업체} 제품으로 담았습니다.',
        chips: ['화장품 맞춤', '모바일 DM', '이메일', '포스터', 'Team 한줄로'],
      },
      flow: {
        title: '화장품은 <em>다 써 갈 때</em> 다시 찾습니다',
        sub: '제품마다 쓰는 기간이 있고, 그 기간이 다음 구매 시점이 됩니다. 그때 한 번 닿는 것이 재구매로 이어집니다.',
        moments: [
          ['첫 구매 뒤', '사용법 안내와 함께 쓰면 좋은 제품 소개'],
          ['다 써 갈 때', '제품마다 쓰는 기간에 맞춘 재구매 안내'],
          ['장바구니에 담고', '담아 두고 결제하지 않은 고객'],
          ['계절이 바뀔 때', '계절에 맞는 제품 추천'],
          ['생일과 등급', '자주 사는 고객에게 전하는 감사'],
          ['오랜만의 안부', '한동안 구매가 없는 고객'],
        ],
      },
      journeys: {
        title: '화장품에 맞춘 <em>여정과 자동 마케팅</em>',
        rows: [
          { name: '첫 구매 감사', trigger: '첫 구매', when: '첫 결제', steps: '감사 인사, 사용법 안내, 함께 쓰면 좋은 제품', goal: '두 번째 구매' },
          { name: '다 써 갈 때 재구매 안내', trigger: '상품 구매', when: '그 제품 결제', steps: '쓰는 기간에 맞춘 안내, 지나면 한 번 더', goal: '같은 제품 재구매' },
          { name: '장바구니 다시 보기', trigger: '장바구니', when: '담고 결제 없음', steps: '담아 둔 제품 안내', goal: '결제' },
          { name: '오랜만에 안부 인사', trigger: '휴면 전환', when: '구매가 끊김', steps: '안부 인사, 새로 나온 제품 소개', goal: '다시 구매' },
          { name: '다시 오신 고객 환영', trigger: '휴면 복귀', when: '오랜만의 구매', steps: '환영 인사와 지난 구매를 이은 추천', goal: '꾸준한 구매' },
        ],
        auto: [['생일 축하 메시지', '매일 오전, 오늘 생일인 고객에게'], ['VIP 감사 인사', '매달 첫날, 가장 높은 등급 고객에게'], ['계절 추천', '계절이 바뀌는 달, 최근 구매 고객에게']],
      },
      dm: { sms: SMS('이번 달 추천 제품을 모아 두었어요. 아래 주소에서 확인해 보세요.'), headline: '이번 달 추천 제품', sub: '피부 타입에 맞춰 골라 보세요', cta: '제품 보러 가기' },
      mail: { subject: '이번 달 추천 제품을 모았습니다', headline: '다 써 갈 때쯤, 다시 챙겨 보세요', cta: '전체 보기' },
      team: { ask: '이번 달 계절 추천 시안을 올렸습니다. 확인해 주세요.', item: '계절 추천 포스터와 문안' },
      rules: ['의약품처럼 보이는 표현을 쓰지 않습니다', '써 보지 않은 사용감을 지어내지 않습니다', '가장, 최고 같은 표현을 쓰지 않습니다', '회사가 정하지 않은 혜택을 넣지 않습니다', '사용법, 쓰는 장면, 재구매 안내를 담습니다'],
      weeks: [
        { title: '데이터와 회사 정보', items: ['고객 명단 받기', '수신동의 확인', '등급과 제품 분류 맞추기'], out: '고객 현황' },
        { title: '묶음과 여정 설계', items: ['고객 묶음 나누기', '제품별 쓰는 기간 정하기', '문안 초안'], out: '여정 설계안' },
        WEEK_THIRD, WEEK_LAST,
      ],
    },
  },
  fashion: {
    key: 'fashion', label: '의류', productCount: 6,
    slots: slotsOf({
      posters: [
        [0, { label: '새 시즌', title: '이번 시즌 스타일', subtitle: '먼저 만나 보세요' }, '시즌 오픈 자동 마케팅과 함께'],
        [1, { label: '코디 제안', title: '함께 입기 좋은 조합', subtitle: '이번 주 추천 코디' }, '첫 구매 감사 여정과 함께'],
        [4, THANKS, 'VIP 감사 인사와 함께'],
      ],
      dmHero: 0, dmCards: [1, 2], mailHero: 3, mailBlocks: [4, 5, 2],
    }),
    copy: {
      noun: { customer: '고객', record: '구매 기록', company: '회사', goods: '상품' },
      cover: {
        title: '시즌이 바뀔 때 먼저 닿는<br><em>의류 고객 관리</em>',
        sub: '첫 구매 감사부터 배송 안내, 새 시즌 스타일 제안, 오랜만의 안부까지. 맞는 고객에게 맞는 때 닿게 하는 방법을 {업체} 상품으로 담았습니다.',
        chips: ['의류 맞춤', '모바일 DM', '이메일', '포스터', 'Team 한줄로'],
      },
      flow: {
        title: '옷은 <em>시즌이 바뀔 때</em> 다시 찾습니다',
        sub: '시즌마다 옷장을 바꾸는 때가 있습니다. 그때 맞는 상품을 먼저 보여 주는 것이 다음 구매로 이어집니다.',
        moments: [
          ['첫 구매 뒤', '감사 인사와 함께 어울리는 상품 소개'],
          ['배송이 시작되면', '배송 시작과 받는 날 안내'],
          ['장바구니에 담고', '담아 두고 결제하지 않은 고객'],
          ['보고 지나간 상품', '상품을 보고 구매하지 않은 고객'],
          ['시즌이 바뀔 때', '새 시즌 상품과 코디 제안'],
          ['오랜만의 안부', '한동안 구매가 없는 고객'],
        ],
      },
      journeys: {
        title: '의류에 맞춘 <em>여정과 자동 마케팅</em>',
        rows: [
          { name: '첫 구매 감사', trigger: '첫 구매', when: '첫 결제', steps: '감사 인사, 사이즈 확인 안내, 어울리는 상품', goal: '두 번째 구매' },
          { name: '배송 출발 안내', trigger: '배송 시작', when: '출고', steps: '배송 시작 안내, 받은 뒤 착용 후기 요청', goal: '다음 구매' },
          { name: '장바구니 다시 보기', trigger: '장바구니', when: '담고 결제 없음', steps: '담아 둔 상품 안내', goal: '결제' },
          { name: '본 상품 다시 보기', trigger: '조회 후 미구매', when: '보고 나감', steps: '본 상품과 비슷한 스타일 안내', goal: '결제' },
          { name: '오랜만에 안부 인사', trigger: '휴면 전환', when: '구매가 끊김', steps: '안부 인사, 새 시즌 상품 소개', goal: '다시 구매' },
        ],
        auto: [['생일 축하 메시지', '매일 오전, 오늘 생일인 고객에게'], ['VIP 감사 인사', '매달 첫날, 가장 높은 등급 고객에게'], ['시즌 오픈 안내', '시즌이 바뀌는 달, 최근 구매 고객에게']],
      },
      dm: { sms: SMS('이번 시즌 추천 스타일을 모아 두었어요. 아래 주소에서 확인해 보세요.'), headline: '이번 시즌 추천 스타일', sub: '새 시즌에 맞춰 골라 보세요', cta: '스타일 보러 가기' },
      mail: { subject: '이번 시즌 추천 스타일을 모았습니다', headline: '새 시즌, 먼저 만나 보세요', cta: '전체 보기' },
      team: { ask: '새 시즌 스타일 시안을 올렸습니다. 확인해 주세요.', item: '새 시즌 포스터와 문안' },
      rules: ['소재와 사이즈는 상품 정보 그대로 씁니다', '가장, 최고 같은 표현을 쓰지 않습니다', '회사가 정하지 않은 혜택을 넣지 않습니다', '재고와 배송 일정은 확인된 것만 씁니다', '스타일 제안, 배송 안내, 재구매 안내를 담습니다'],
      weeks: [
        { title: '데이터와 회사 정보', items: ['고객 명단 받기', '수신동의 확인', '등급과 상품 분류 맞추기'], out: '고객 현황' },
        { title: '묶음과 여정 설계', items: ['고객 묶음 나누기', '시즌 일정 정하기', '문안 초안'], out: '여정 설계안' },
        WEEK_THIRD, WEEK_LAST,
      ],
    },
  },
  food: {
    key: 'food', label: '요식업', productCount: 4,
    slots: slotsOf({
      posters: [
        [0, { label: '이달의 메뉴', title: '이번 달 추천 메뉴', subtitle: '매장에서 만나 보세요' }, '이달의 메뉴 자동 마케팅과 함께'],
        [1, { label: '감사 인사', title: '늘 고맙습니다', subtitle: '자주 찾아 주시는 손님께' }, '단골 감사 인사와 함께'],
        [2, { label: '다시 만나요', title: '오랜만이에요', subtitle: '그때 그 메뉴 그대로 기다려요' }, '오랜만에 안부 인사 여정과 함께'],
      ],
      dmHero: 0, dmCards: [1, 2], mailHero: 3, mailBlocks: [0, 1, 2],
    }),
    copy: {
      noun: { customer: '손님', record: '주문과 방문 기록', company: '매장', goods: '메뉴' },
      cover: {
        title: '한 번 온 손님이 다시 오는<br><em>매장 단골 관리</em>',
        sub: '첫 방문 감사부터 이달의 메뉴 소식, 생일 축하, 오랜만의 안부까지. 맞는 손님에게 맞는 때 닿게 하는 방법을 {업체} 메뉴로 담았습니다.',
        chips: ['요식업 맞춤', '모바일 DM', '이메일', '포스터', 'Team 한줄로'],
      },
      flow: {
        title: '한 번 온 손님이 <em>단골이 되는 때</em>가 있습니다',
        sub: '첫 방문 뒤, 새 메뉴가 나올 때, 특별한 날마다 한 번씩 닿는 것이 다시 방문으로 이어집니다.',
        moments: [
          ['첫 방문 뒤', '방문 감사와 대표 메뉴 소개'],
          ['새 메뉴가 나올 때', '새 메뉴와 계절 메뉴 소식'],
          ['예약이 잡히면', '예약 확인과 오시는 길 안내'],
          ['생일과 기념일', '특별한 날 전하는 축하'],
          ['자주 오시는 손님', '단골 손님께 전하는 감사'],
          ['오랜만의 안부', '한동안 방문이 없는 손님'],
        ],
      },
      journeys: {
        title: '요식업에 맞춘 <em>여정과 자동 마케팅</em>',
        rows: [
          { name: '첫 방문 감사', trigger: '첫 구매', when: '첫 결제', steps: '감사 인사, 대표 메뉴 소개', goal: '다시 방문' },
          { name: '예약 확인 안내', trigger: '예약 확인', when: '예약 등록', steps: '예약 확인, 오시는 길 안내', goal: '방문' },
          { name: '재방문 감사', trigger: '주문 완료', when: '결제', steps: '감사 인사, 이달의 메뉴 소식', goal: '다음 방문' },
          { name: '오랜만에 안부 인사', trigger: '휴면 전환', when: '방문이 끊김', steps: '안부 인사, 계절 메뉴 소개', goal: '다시 방문' },
          { name: '다시 오신 손님 환영', trigger: '휴면 복귀', when: '오랜만의 방문', steps: '환영 인사와 지난 주문을 이은 메뉴 추천', goal: '꾸준한 방문' },
        ],
        auto: [['생일 축하 메시지', '매일 오전, 오늘 생일인 손님에게'], ['단골 감사 인사', '매달 첫날, 가장 높은 등급 손님에게'], ['이달의 메뉴 소식', '매달 중순, 최근 방문 손님에게']],
      },
      dm: { sms: SMS('이달의 메뉴를 모아 두었어요. 아래 주소에서 확인해 보세요.'), headline: '이달의 메뉴', sub: '계절에 맞춰 준비했어요', cta: '메뉴 보러 가기' },
      mail: { subject: '이달의 메뉴를 소개합니다', headline: '이번 달 매장 소식', cta: '매장 소식 보기' },
      team: { ask: '이달의 메뉴 시안을 올렸습니다. 확인해 주세요.', item: '이달의 메뉴 포스터와 문안' },
      rules: ['메뉴 정보와 원산지는 매장 표기 그대로 씁니다', '가장, 최고 같은 표현을 쓰지 않습니다', '매장이 정하지 않은 혜택을 넣지 않습니다', '영업시간과 휴무는 확인된 것만 씁니다', '메뉴 소식, 예약 안내, 감사 인사를 담습니다'],
      weeks: [
        { title: '데이터와 매장 정보', items: ['손님 명단 받기', '수신동의 확인', '등급과 매장 맞추기'], out: '손님 현황' },
        { title: '묶음과 여정 설계', items: ['손님 묶음 나누기', '메뉴 소식 일정 정하기', '문안 초안'], out: '여정 설계안' },
        WEEK_THIRD, WEEK_LAST,
      ],
    },
  },
  commerce: {
    key: 'commerce', label: '커머스', productCount: 6,
    slots: slotsOf({
      posters: [
        [0, { label: '이번 주 추천', title: '고객님을 위한 추천', subtitle: '이번 주에 골랐어요' }, '이번 주 추천 자동 마케팅과 함께'],
        [1, { label: '다시 만나요', title: '다시 찾는 그 상품', subtitle: '떨어지기 전에 챙겨 보세요' }, '구매 주기 맞춤 안내 여정과 함께'],
        [4, THANKS, 'VIP 감사 인사와 함께'],
      ],
      dmHero: 0, dmCards: [1, 2], mailHero: 3, mailBlocks: [4, 5, 2],
    }),
    copy: {
      noun: { customer: '고객', record: '구매 기록', company: '회사', goods: '상품' },
      cover: {
        title: '장바구니에서 재구매까지<br><em>커머스 고객 관리</em>',
        sub: '가입 환영부터 장바구니 안내, 본 상품 안내, 다시 살 때의 안내, 오랜만의 안부까지. 맞는 고객에게 맞는 때 닿게 하는 방법을 {업체} 상품으로 담았습니다.',
        chips: ['커머스 맞춤', '모바일 DM', '이메일', '포스터', 'Team 한줄로'],
      },
      flow: {
        title: '구매는 <em>장바구니 앞에서</em> 멈춥니다',
        sub: '가입하고, 둘러보고, 담고, 사고, 다시 사는 흐름마다 멈추는 자리가 있습니다. 그 자리에서 한 번 닿는 것이 구매로 이어집니다.',
        moments: [
          ['가입 직후', '가입 환영과 첫 구매 안내'],
          ['보고 지나간 상품', '상품을 보고 구매하지 않은 고객'],
          ['장바구니에 담고', '담아 두고 결제하지 않은 고객'],
          ['배송이 시작되면', '배송 시작과 받는 날 안내'],
          ['다시 살 때', '평소 구매 주기를 넘긴 고객'],
          ['오랜만의 안부', '한동안 구매가 없는 고객'],
        ],
      },
      journeys: {
        title: '커머스에 맞춘 <em>여정과 자동 마케팅</em>',
        rows: [
          { name: '가입 환영', trigger: '신규 가입', when: '회원 가입', steps: '환영 인사, 첫 구매 안내', goal: '첫 구매' },
          { name: '장바구니 다시 보기', trigger: '장바구니', when: '담고 결제 없음', steps: '담아 둔 상품 안내, 다음 날 한 번 더', goal: '결제' },
          { name: '본 상품 다시 보기', trigger: '조회 후 미구매', when: '보고 나감', steps: '본 상품 안내', goal: '결제' },
          { name: '구매 주기 맞춤 안내', trigger: '구매 주기 이탈', when: '평소 주기를 넘김', steps: '다시 살 때 안내', goal: '재구매' },
          { name: '오랜만에 안부 인사', trigger: '휴면 전환', when: '구매가 끊김', steps: '안부 인사, 새 상품 소개', goal: '다시 구매' },
        ],
        auto: [['생일 축하 메시지', '매일 오전, 오늘 생일인 고객에게'], ['VIP 감사 인사', '매달 첫날, 가장 높은 등급 고객에게'], ['이번 주 추천', '매주 월요일 오전, 최근 구매 고객에게']],
      },
      dm: { sms: SMS('이번 주 추천 상품을 모아 두었어요. 아래 주소에서 확인해 보세요.'), headline: '이번 주 추천 상품', sub: '고객님께 맞춰 골랐어요', cta: '상품 보러 가기' },
      mail: { subject: '이번 주 추천 상품을 모았습니다', headline: '이번 주에 골라 본 상품', cta: '전체 보기' },
      team: { ask: '이번 주 추천 상품 시안을 올렸습니다. 확인해 주세요.', item: '이번 주 추천 포스터와 문안' },
      rules: ['상품 정보와 다른 표현을 쓰지 않습니다', '가장, 최고 같은 표현을 쓰지 않습니다', '회사가 정하지 않은 혜택을 넣지 않습니다', '재고와 배송 일정은 확인된 것만 씁니다', '상품 안내, 배송 안내, 재구매 안내를 담습니다'],
      weeks: [
        { title: '데이터와 회사 정보', items: ['고객 명단 받기', '수신동의 확인', '등급과 상품 분류 맞추기'], out: '고객 현황' },
        { title: '묶음과 여정 설계', items: ['고객 묶음 나누기', '상품별 구매 주기 정하기', '문안 초안'], out: '여정 설계안' },
        WEEK_THIRD, WEEK_LAST,
      ],
    },
  },
  derma: {
    key: 'derma', label: '피부과', productCount: 4,
    slots: slotsOf({
      posters: [
        [0, { label: '이달의 관리', title: '관리 시기 안내', subtitle: '편하신 시간에 예약해 보세요' }, '시술별 다음 관리 안내 여정과 함께'],
        [1, { label: '감사 인사', title: '늘 고맙습니다', subtitle: '믿고 찾아 주시는 고객님께' }, 'VIP 감사 인사와 함께'],
        [2, { label: '다시 만나요', title: '오랜만이에요', subtitle: '편하신 때 들러 주세요' }, '오랜만에 안부 인사 여정과 함께'],
      ],
      dmHero: 0, dmCards: [1, 2], mailHero: 3, mailBlocks: [0, 1, 2],
    }),
    copy: {
      noun: { customer: '고객', record: '방문과 결제 기록', company: '병원', goods: '시술과 제품' },
      cover: {
        title: '시술 뒤 다음 방문까지<br><em>피부과 고객 관리</em>',
        sub: '첫 방문 환영부터 시술 뒤 관리 안내, 다음 관리 시기, 오랜만의 안부 인사까지. 맞는 고객에게 맞는 때 닿게 하는 방법을 {업체} 이미지로 담았습니다.',
        chips: ['피부과 맞춤', '모바일 DM', '이메일', '포스터', 'Team 한줄로'],
      },
      flow: {
        title: '시술은 한 번이 아니라 <em>다음 방문까지</em>입니다',
        sub: '고객이 병원을 다시 떠올리는 때는 정해져 있습니다. 그때마다 한 번씩 닿는 것이 다음 방문으로 이어집니다.',
        moments: [
          ['첫 방문 뒤', '상담만 받고 예약 없이 돌아간 고객'],
          ['첫 시술 다음 날', '주의사항 안내와 불편한 점 확인'],
          ['다음 관리 시기', '같은 시술을 다시 받을 때가 된 고객'],
          ['생일과 감사', '자주 오시는 고객에게 전하는 인사'],
          ['오랜만의 안부', '한동안 방문이 없는 고객'],
          ['다시 오신 날', '오래 쉬었다가 돌아온 고객'],
        ],
      },
      journeys: {
        title: '피부과에 맞춘 <em>여정과 자동 마케팅</em>',
        rows: [
          { name: '첫 방문 환영', trigger: '신규 가입', when: '고객 등록', steps: '방문 감사 인사, 상담 안내, 예약 안내', goal: '첫 시술' },
          { name: '첫 시술 후 관리 안내', trigger: '첫 구매', when: '첫 시술 결제', steps: '시술 후 주의사항, 불편한 점 확인, 다음 방문 안내', goal: '다시 방문' },
          { name: '시술별 다음 관리 안내', trigger: '상품 구매', when: '그 시술 결제', steps: '관리 시기 안내, 지나면 예약 안내 한 번 더', goal: '같은 시술 예약' },
          { name: '오랜만에 안부 인사', trigger: '휴면 전환', when: '방문이 끊김', steps: '안부 인사, 상태 점검 안내', goal: '다시 방문' },
          { name: '다시 오신 고객 환영', trigger: '휴면 복귀', when: '오랜만의 방문', steps: '환영 인사와 지난 기록을 이은 관리 안내', goal: '꾸준한 방문' },
        ],
        auto: [['생일 축하 메시지', '매일 오전, 오늘 생일인 고객에게'], ['VIP 감사 인사', '매달 첫날, 가장 높은 등급 고객에게'], ['최근 시술 관리 안내', '매달 중순, 최근 시술 받은 고객에게']],
      },
      dm: { sms: SMS('이달의 관리 안내를 모아 두었어요. 아래 주소에서 확인해 보세요.'), headline: '이달의 관리 안내', sub: '관리 시기에 맞춰 예약해 보세요', cta: '예약 안내 보기' },
      mail: { subject: '이달의 관리 안내를 보내 드립니다', headline: '이번 달 관리 안내', cta: '자세히 보기' },
      team: { ask: '이달의 관리 안내 시안을 올렸습니다. 확인해 주세요.', item: '관리 시기 안내 포스터와 문안' },
      rules: ['시술 결과를 단정하는 표현을 쓰지 않습니다', '시술 전후를 비교하는 내용을 넣지 않습니다', '가장, 최고 같은 표현을 쓰지 않습니다', '병원이 정하지 않은 혜택을 넣지 않습니다', '안내, 주의사항, 예약 권유만 담습니다'],
      weeks: [
        { title: '데이터와 병원 정보', items: ['고객 명단 받기', '수신동의 확인', '등급과 병원 칸 맞추기'], out: '고객 현황' },
        { title: '묶음과 여정 설계', items: ['고객 묶음 나누기', '여정과 간격 정하기', '문안 초안'], out: '여정 설계안' },
        WEEK_THIRD, WEEK_LAST,
      ],
    },
  },
};

export function pitchTemplateOf(key: unknown): PitchTemplate | null {
  return typeof key === 'string' && (PITCH_TEMPLATE_KEYS as readonly string[]).includes(key) ? PITCH_TEMPLATES[key as PitchTemplateKey] : null;
}

export const PITCH_COMPANY_MAX = 20;
/** 업체 이름 자리 한 함수 — 앞뒤 공백 정리 · 1 ~ 20자 · 줄바꿈 · 제어 문자 = null · 돌려주는 값 = HTML 이스케이프된 글자 */
export function pitchCompanyText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || Array.from(s).length > PITCH_COMPANY_MAX || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(s)) return null;
  return escapeHtml(s);
}

/** 쪽 종류 · 순서(다섯 틀 같다 · 공통 쪽을 끄는 칸 없음) */
export const PITCH_PAGE_KINDS = [
  'cover', 'data', 'work', 'flow', 'journeys', 'dm', 'email', 'poster', 'video', 'services', 'check', 'ways', 'team_room', 'team_roles', 'weeks',
] as const;

/** 발급본 쪽 수 한 곳 — 곁 파일에 쪽 수가 있으면 그 값 · 없으면 1209 앞 발급(영상 쪽 없던 14쪽) */
export const PITCH_SLIDES_BEFORE_VIDEO = 14;
export function pitchSlideCountOf(meta: { slideCount?: unknown } | null | undefined): number {
  const n = meta?.slideCount;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : PITCH_SLIDES_BEFORE_VIDEO;
}

const KO_COUNT = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
/** 메일함 쪽 선 아이콘(24 칸 · 선 굵기 2 · 글자 0) */
const svgIcon = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  mail: svgIcon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>'),
  search: svgIcon('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  pen: svgIcon('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  inbox: svgIcon('<path d="M3 13h5l1.5 3h5l1.5-3h5"/><path d="M5.5 5h13L21 13v6H3v-6z"/>'),
  star: svgIcon('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'),
  send: svgIcon('<path d="M21 3L10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>'),
  draft: svgIcon('<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6"/>'),
  spam: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 7v6"/><path d="M12 16.5v.5"/>'),
  trash: svgIcon('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>'),
  reply: svgIcon('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v4"/>'),
  forward: svgIcon('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0-6 6v4"/>'),
} as const;
const IMAGE_DATA_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const PRODUCT_NAME_MAX = 80;
/** 제품명 자리 한 함수(렌더 · 초안 고치기 · 판독 결과가 같이 쓴다) — 앞뒤 공백 정리 · 1 ~ 80자 · 제어 문자 · 줄 구분 = null · 가격 · 혜택 꼴 = null(페이지에 시점 값 0 · 공용 거름 hasBenefitPattern) · 돌려주는 값 = 이스케이프 전 글자 */
export function pitchProductName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || Array.from(s).length > PRODUCT_NAME_MAX || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(s) || hasBenefitPattern(s)) return null;
  return s;
}

let assetCache: { font: string; logo: string } | null = null;
/** 글꼴 · 로고 = 저장소 정적 파일을 data 주소로(공개 페이지 CSP = data: 만 허용) */
function pitchAssets(): { font: string; logo: string } {
  if (!assetCache) {
    const pub = path.resolve(__dirname, '../../../frontend/public');
    const font = fs.readFileSync(path.join(pub, 'diagnosis-examples/assets/fonts/PretendardVariable.woff2')).toString('base64');
    const logo = fs.readFileSync(path.join(pub, 'logo.png')).toString('base64');
    assetCache = { font: `data:font/woff2;base64,${font}`, logo: `data:image/png;base64,${logo}` };
  }
  return assetCache;
}

export interface PitchRenderInput {
  template: PitchTemplateKey;
  company: string;
  /** 제품명(올린 순서 · 틀의 제품 수만큼) */
  products: string[];
  /** 칸 id → data:image 주소 */
  images: Record<string, string>;
  /** 미리보기 = 빈 칸을 빈 자리로 그린다 · 발급 = 칸이 모두 있어야 한다 */
  preview?: boolean;
  /** ★ C196 영상 쪽 예시 CF 후보 id(없음 = 틀의 기본 · 틀 밖 = 렌더 거절) */
  cf?: string;
}

/** 묶인 HTML 한 벌(미리보기 · 발급 · 측정 · PDF 같은 결과) */
export function renderPitchHtml(input: PitchRenderInput): string {
  const t = pitchTemplateOf(input.template);
  if (!t) throw new Error('알 수 없는 업종 틀입니다');
  const name = pitchCompanyText(input.company);
  if (!name) throw new Error('업체 이름은 1 ~ 20자 한 줄이어야 합니다');
  if (!Array.isArray(input.products) || input.products.length !== t.productCount) throw new Error(`이 틀은 제품 ${t.productCount}개가 필요합니다`);
  const products = input.products.map((p) => {
    const s = pitchProductName(p);
    if (!s) throw new Error('제품명은 1 ~ 80자 한 줄 · 가격 · 혜택 글자 없이여야 합니다');
    return escapeHtml(s);
  });
  for (const s of t.slots) {
    const v = input.images?.[s.id];
    if (v === undefined && input.preview) continue;
    if (typeof v !== 'string' || !IMAGE_DATA_RE.test(v)) throw new Error(`칸 이미지가 없거나 꼴이 다릅니다(${s.id})`);
  }
  const { font, logo } = pitchAssets();
  const c = t.copy;
  const n = c.noun;
  const fill = (s: string) => s.split('{업체}').join(name);
  const slot = (id: string) => t.slots.find((s) => s.id === id)!;
  const byRole = (role: PitchSlotRole) => t.slots.filter((s) => s.role === role);
  const img = (s: PitchSlot, cls: string, style = '') => {
    const src = input.images?.[s.id];
    const st = style ? ` style="${style}"` : '';
    return src ? `<img class="${cls}"${st} src="${src}" alt="">` : `<div class="ph ${cls}"${st}>제품 이미지</div>`;
  };
  const posters = byRole('poster');
  let sec = 0;
  let pg = 0;
  const k = (label: string) => `<div class="k">${++sec}. ${label}</div>`;
  const foot = (note = '') => `<div class="foot"><img src="${logo}" alt="">${name} 맞춤 제안${note ? ` &nbsp; ${note}` : ''}<span class="pg">${String(++pg).padStart(2, '0')}</span></div>`;
  const li = (items: string[]) => `<div class="list">${items.map((x) => `<div class="li">${x}</div>`).join('')}</div>`;
  const take = (tag: string, text: string, d: number) => `<div class="take m rise" style="--d:${d}s"><span class="tg">${tag}</span><span>${text}</span></div>`;

  const pages: string[] = [];

  // 01 표지
  pg++;
  pages.push(`<section class="slide cover" data-kind="cover">
  <div class="k m rise">${name} 맞춤 제안</div>
  <div class="cover-t m rise" style="--d:.15s">${c.cover.title}</div>
  <div class="cover-s m rise" style="--d:.35s">${fill(c.cover.sub)}</div>
  <div class="cover-chips chips m rise" style="--d:.5s">${c.cover.chips.map((x, i) => `<span class="chip${i ? '' : ' on'}">${x}</span>`).join('')}</div>
  <div class="cover-meta">작성 한줄로 &nbsp;|&nbsp; ${name} 전용 자료</div>
  <div class="cover-posts">${img(posters[0], 'post m pop float', '--d:.45s; width:252px; height:336px')}${img(posters[1], 'post m pop float', '--d:.75s; width:252px; height:336px')}</div>
  <div class="note cover-note">포스터는 ${name} ${n.goods} 사진으로 한줄로 이미지 스튜디오에서 만든 시안입니다</div>
</section>`);

  // 02 데이터 받는 길(필수 1)
  pages.push(`<section class="slide" data-kind="data">
  ${k('데이터 받는 길')}
  <div class="t">고객 데이터는 <em>${KO_COUNT[2]} 가지 길</em>로 받습니다</div>
  <div class="s">${name}에서 쓰시는 프로그램에 맞춰 편한 길로 시작합니다.</div>
  <div class="body sub"><div class="cols" style="grid-template-columns: 1fr 1fr">
    <div class="tint m rise col" style="--d:.1s; padding:22px 26px">
      <div class="lb">자동으로 맞추기</div><div class="h2">싱크 에이전트</div>
      <div class="p" style="margin-top:6px">${n.company}에서 쓰시는 고객 관리 프로그램과 POS의 고객 데이터를 한줄로와 자동으로 맞춥니다.</div>
      ${li([`한 번 설치하면 새 ${n.customer}과 ${n.record}이 정해 둔 주기로 들어옵니다`, '수신거부가 바뀌면 그대로 반영됩니다', '받을 고객은 보낼 때마다 그날 데이터로 다시 셉니다'])}
    </div>
    <div class="card m rise col" style="--d:.25s; padding:22px 26px">
      <div class="lb">파일로 보내기</div><div class="h2">Excel 직접 전달</div>
      <div class="p" style="margin-top:6px">${n.customer} 명단과 ${n.record}을 Excel 파일로 보내 주시면 됩니다.</div>
      ${li(['칸 이름이 달라도 한줄로 항목에 맞춰 넣습니다', '연동 없이 바로 시작할 수 있습니다', 'Team 한줄로는 Excel 파일로 시작합니다'])}
    </div>
  </div>
  <div class="row m rise" style="--d:.45s; gap:10px; align-items:center"><span class="lb g" style="margin-right:4px">들어오는 것</span>${[`${n.customer}과 수신동의`, n.record, '등급', `${n.company}만의 항목`].map((x) => `<span class="chip">${x}</span>`).join('')}</div>
  ${take('한 줄 정리', '어느 길로 받든 고객 묶음, 여정, 자동 마케팅은 같은 데이터로 움직입니다', 0.6)}</div>
  ${foot()}
</section>`);

  // 03 한줄로가 하는 일
  const steps = ['고객 데이터 받기', '고객 묶음 나누기', '여정과 자동 마케팅', '문안과 이미지', '확인하고 보내기'];
  const flowSvg = steps.map((s, i) => {
    const x = i * 232;
    const last = i === steps.length - 1;
    const hot = i === 2;
    const box = last
      ? `<rect x="${x}" y="8" width="208" height="104" rx="18" fill="#1A1A1A"/><text x="${x + 104}" y="48" font-size="15" fill="#FF8A5C">${i + 1}단계</text><text x="${x + 104}" y="80" font-size="18" font-weight="800" fill="#fff">${s}</text>`
      : `<rect x="${x}" y="8" width="204" height="104" rx="18" fill="${hot ? '#FFF3EC' : '#fff'}" stroke="${hot ? '#FF5A1F' : '#ECEAE7'}" stroke-width="1.5"/><text x="${x + 102}" y="48" font-size="15" fill="#C8410C">${i + 1}단계</text><text x="${x + 102}" y="80" font-size="18" font-weight="800" fill="#1A1A1A">${s}</text>`;
    const arrow = last ? '' : `<path class="m draw" style="--len:60; --d:${(0.2 + i * 0.2).toFixed(1)}s" d="M${x + 208} 60 L${x + 228} 60" stroke="#1A1A1A" stroke-width="2" marker-end="url(#fa)"/>`;
    return `<g class="m pop" style="--d:${(0.1 + i * 0.2).toFixed(1)}s">${box}</g>${arrow}`;
  }).join('');
  pages.push(`<section class="slide" data-kind="work">
  ${k('한줄로가 하는 일')}
  <div class="t">고객 데이터가 들어오면 ${KO_COUNT[steps.length]} 단계로 이어집니다</div>
  <div class="body">
    <svg class="flow" viewBox="0 0 1136 120" style="width:1136px; height:120px; flex:none"><defs><marker id="fa" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#1A1A1A"/></marker></defs><g text-anchor="middle" font-weight="700">${flowSvg}</g></svg>
    <div class="tri fill">
      <div class="card m rise col" style="--d:1s; padding:20px 24px"><div class="h3">${name}에서 주실 것</div>${li([`${n.customer} 명단과 ${n.record}`, '광고 수신동의 여부', `${n.company} 이름과 발신번호`, '알리고 싶은 소식과 혜택'])}</div>
      <div class="card m rise col" style="--d:1.1s; padding:20px 24px"><div class="h3">한줄로가 하는 것</div>${li(['고객 묶음 나누기', '때가 된 고객 찾기와 문안 초안', '포스터, 모바일 DM, 이메일 만들기', '스팸 확인과 예약 발송'])}</div>
      <div class="tint m rise col" style="--d:1.2s; padding:20px 24px"><div class="h3">담당자가 정하는 것</div>${li(['어떤 안내를 켤지', '문안과 혜택의 마지막 확인', '보낼지 말지'])}</div>
    </div>
    ${take('한 줄 정리', `반복되는 일은 한줄로가 맡고, 보낼지 말지는 언제나 ${name} 담당자가 정합니다`, 1.4)}
  </div>
  ${foot()}
</section>`);

  // 04 업종 고객 흐름
  pages.push(`<section class="slide" data-kind="flow">
  ${k(`${t.label} 고객 흐름`)}
  <div class="t">${c.flow.title}</div>
  <div class="s">${c.flow.sub}</div>
  <div class="body sub"><div class="cols" style="grid-template-columns: 1fr 1fr">
    <div class="card m rise col" style="--d:.1s; padding:20px 24px">
      <div class="lb g">놓치기 쉬운 순간</div>
      <div class="list">${c.flow.moments.map(([a, b]) => `<div class="li"><b style="width:140px; flex:none">${a}</b><span style="font-weight:500; color:#44403C">${b}</span></div>`).join('')}</div>
    </div>
    <div class="tint m rise col" style="--d:.3s; padding:20px 24px">
      <div class="lb">한줄로가 더하는 것</div>
      <div class="pts" style="margin-top:6px">
        <div class="pt" style="border-color:#FFE3D4"><span class="num d">1</span><div><b>${n.record}을 보고</b><span class="d">누가 언제 무엇을 했는지로 안내 받을 ${n.customer}을 고릅니다</span></div></div>
        <div class="pt" style="border-color:#FFE3D4"><span class="num d">2</span><div><b>그때가 온 ${n.customer}에게</b><span class="d">담당자가 켜 둔 안내가 때가 된 ${n.customer}에게 나갑니다</span></div></div>
        <div class="pt"><span class="num d">3</span><div><b>보내기 전에 먼저 확인</b><span class="d">수신거부 ${n.customer} 제외, 광고 표기, 스팸 여부를 먼저 봅니다</span></div></div>
      </div>
    </div>
  </div>
  ${take('한 줄 정리', `혜택과 운영 방침은 ${name}에서 정하고, 맞는 ${n.customer}에게 맞는 때 닿게 하는 일을 한줄로가 돕습니다`, 0.6)}</div>
  ${foot()}
</section>`);

  // 05 여정과 자동 마케팅
  pages.push(`<section class="slide" data-kind="journeys">
  ${k('여정과 자동 마케팅')}
  <div class="t">${c.journeys.title}</div>
  <div class="body">
    <div class="fill m rise" style="--d:.1s">
      <table class="map">
        <thead><tr><th style="width:24%">여정</th><th style="width:18%">시작 조건</th><th>보내는 순서</th><th style="width:16%">목표</th></tr></thead>
        <tbody>${c.journeys.rows.map((r, i) => `<tr${i === 1 ? ' class="on"' : ''}><td>${r.name}</td><td>${r.trigger}<span class="d">${r.when}</span></td><td>${r.steps}</td><td>${r.goal}</td></tr>`).join('')}</tbody>
      </table>
    </div>
    <div class="tri" style="flex:none">${c.journeys.auto.map(([a, b], i) => `<div class="${i === 0 ? 'tint' : 'gray'} m rise row" style="--d:${(0.6 + i * 0.1).toFixed(1)}s; padding:14px 18px; gap:12px; align-items:center"><span class="chip ${i === 0 ? 'hot' : 'soft'}">자동 마케팅</span><div class="col"><b style="font-size:16px">${a}</b><span class="note">${b}</span></div></div>`).join('')}</div>
  </div>
  ${foot('시작 조건의 큰 글자는 한줄로 화면에 보이는 이름입니다')}
</section>`);

  // 06 모바일 DM 모션그래픽
  const dmHero = byRole('dm_hero')[0];
  const dmCards = byRole('dm_card');
  pages.push(`<section class="slide narrow" data-kind="dm">
  ${k('모바일 DM')}
  <div class="t">문자 속 주소를 누르면 <em>모바일 DM</em>이 열립니다</div>
  <div class="s">${name} ${n.goods} 사진으로 만든 예시입니다. 받는 ${n.customer}마다 이름이 채워집니다.</div>
  <div class="body sub" style="right:520px">
    <div class="pts">
      <div class="pt m rise" style="--d:.1s"><span class="num">1</span><div><b>${n.goods} 사진으로 카드 만들기</b><span class="d">사진의 배경을 따서 DM 카드로 넣습니다</span></div></div>
      <div class="pt m rise" style="--d:.2s"><span class="num">2</span><div><b>고객 묶음마다 다른 DM</b><span class="d">같은 DM도 묶음에 맞춰 문구를 바꿉니다</span></div></div>
      <div class="pt m rise" style="--d:.3s"><span class="num">3</span><div><b>보내기 전에 미리 받기</b><span class="d">담당자 휴대폰으로 먼저 받아 봅니다</span></div></div>
    </div>
    ${take('한 줄 정리', '문자는 짧게, 자세한 내용은 모바일 DM으로 보여 줍니다', 0.5)}
  </div>
  <div class="dm-stage"><div class="phone m pop" style="--d:.2s"><div class="scr">
    <div class="sms-view"><div class="sms-from">${name}</div><div class="sms-bub m rise" style="--d:.6s">${fill(c.dm.sms)}</div></div>
    <div class="dm-view">
      <div class="dm-top">${name}</div>
      <div class="dm-hw">${img(dmHero, 'dm-hero')}</div>
      <div class="dm-h">${c.dm.headline}</div>
      <div class="dm-s">${c.dm.sub}</div>
      <div class="dm-rail">${dmCards.map((s, i) => `<div class="dm-card" style="--i:${i}">${img(s, 'dm-img')}<b>${products[s.product]}</b></div>`).join('')}</div>
      <div class="dm-cta">${c.dm.cta}</div>
    </div>
  </div></div></div>
  ${foot('문자의 이름은 고객마다 자동으로 채워집니다')}
</section>`);

  // 07 이메일 마케팅 모션그래픽 — 웹메일 3단(메일함 목록 · 메일 목록 · 읽기 칸) · 창 띠(점 셋) 없음(★1203 Harold 「AI 제작 특징 · 진짜 이메일함처럼」)
  //   제목 (광고) · 맨 아래 수신거부 안내 = 한줄로 이메일 실발송이 붙이는 것(utils/email-channel.ts composeCampaignShell · 광고 footer)과 같은 꼴
  const mailHero = byRole('mail_hero')[0];
  const mailBlocks = byRole('mail_block');
  const initial = escapeHtml(Array.from(input.company.trim())[0]);
  const folders: Array<[string, string, string]> = [
    ['받은메일함', ICON.inbox, '1'], ['별표 메일', ICON.star, ''], ['보낸메일함', ICON.send, ''],
    ['임시보관함', ICON.draft, ''], ['스팸메일함', ICON.spam, ''], ['휴지통', ICON.trash, ''],
  ];
  const others: Array<[string, string, string]> = [
    ['쇼핑 알림', '09:41', '주문하신 상품이 출발했습니다'], ['뉴스레터', '어제', '이번 주 소식을 전해 드립니다'],
    ['고객센터', '어제', '문의하신 내용에 답변 드립니다'], ['배송 안내', '월요일', '택배가 오늘 도착합니다'],
    ['멤버십', '월요일', '이번 달 이용 내역을 알려 드립니다'],
  ];
  pages.push(`<section class="slide" data-kind="email">
  ${k('이메일 마케팅')}
  <div class="t">문자와 같은 날, <em>이메일</em>로도 닿습니다</div>
  <div class="s">메일함에 도착한 메일이 열리고, 대표 이미지와 ${n.goods} 칸이 차례로 펼쳐집니다.</div>
  <div class="body sub">
    <div class="win mbox m pop fill" style="--d:.1s">
      <div class="mb-top">
        <div class="mb-brand">${ICON.mail}메일</div>
        <div class="mb-search">${ICON.search}<span>메일 검색</span></div>
        <div class="mb-me">나</div>
      </div>
      <div class="mb-in">
        <div class="mb-nav">
          <div class="mb-write">${ICON.pen}메일 쓰기</div>
          ${folders.map(([label, icon, count], i) => `<div class="mb-f${i ? '' : ' on'}">${icon}<span>${label}</span>${count ? `<b>${count}</b>` : ''}</div>`).join('')}
        </div>
        <div class="mb-list">
          <div class="mb-lh"><i class="cb"></i><span>받은메일함</span><em>${others.length + 1}</em></div>
          <div class="mrow new"><i class="cb"></i><b>${name}</b><em>10:02</em><span>(광고) ${c.mail.subject}</span></div>
          ${others.map(([from, at, subject]) => `<div class="mrow"><i class="cb"></i><b>${from}</b><em>${at}</em><span>${subject}</span></div>`).join('')}
        </div>
        <div class="read">
          <div class="rd-sub m rise" style="--d:1.1s">(광고) ${c.mail.subject}</div>
          <div class="rd-meta m rise" style="--d:1.2s">
            <span class="av">${initial}</span>
            <div class="rd-from"><b>${name}</b><span>받는 사람 나</span></div>
            <em>오전 10:02</em>
            <div class="rd-tools">${ICON.reply}${ICON.forward}${ICON.trash}</div>
          </div>
          <div class="em">
            <div class="em-hd">${name}</div>
            <div class="mail-grid">
              <div class="mail-main">
                <div class="mail-hw m pop" style="--d:1.5s">${img(mailHero, 'mail-hero')}</div>
                <div class="mail-row m rise" style="--d:1.8s"><div class="mail-h">${c.mail.headline}</div><div class="mail-cta">${c.mail.cta}</div></div>
              </div>
              <div class="mail-blocks">${mailBlocks.map((s, i) => `<div class="mblk m rise" style="--d:${(2.2 + i * 0.2).toFixed(1)}s">${img(s, 'mblk-img')}<b>${products[s.product]}</b></div>`).join('')}</div>
            </div>
            <div class="em-ft">본 메일은 ${name}의 광고 정보입니다. 수신을 원하지 않으시면 <span class="u">수신거부</span>를 눌러 주세요.</div>
          </div>
        </div>
      </div>
    </div>
  </div>
  ${foot('메일함의 다른 메일은 예시입니다')}
</section>`);

  // 08 포스터
  pages.push(`<section class="slide" data-kind="poster">
  ${k('이미지 스튜디오')}
  <div class="t">${n.goods} 사진 한 장이 <em>포스터</em>가 됩니다</div>
  <div class="body">
    <div class="fill" style="display:grid; grid-template-columns: repeat(4, 1fr); gap:16px">
      ${posters.map((s, i) => `<div class="m rise col" style="--d:${(0.1 + i * 0.1).toFixed(1)}s; min-height:0">${img(s, 'post', 'width:100%; aspect-ratio:3/4')}<div style="margin-top:10px"><div class="lb">${s.texts?.label ?? ''}</div><div style="margin-top:2px; font-size:17px; font-weight:800">${s.texts?.title ?? ''}</div><div class="note" style="margin-top:2px">${s.caption ?? ''}</div></div></div>`).join('')}
      <div class="tint m rise col" style="--d:.5s; padding:20px 22px"><div class="lb">이렇게 만듭니다</div><div class="pts" style="margin-top:4px">${[`${n.goods} 사진 올리기`, '배경 자동으로 따기', '템플릿 고르고 문구 넣기', '문자, DM, 이메일에 쓰기'].map((x, i) => `<div class="pt" style="border-color:#FFE3D4"><span class="num d">${i + 1}</span><div><b style="font-size:16px">${x}</b></div></div>`).join('')}</div></div>
    </div>
    ${take('한 줄 정리', '템플릿을 고르고 문구만 넣으면 됩니다. 포스터 문구는 담당자가 정합니다', 0.7)}
  </div>
  ${foot(`포스터는 ${name} ${n.goods} 사진으로 만든 시안입니다`)}
</section>`);

  // 09 영상 스튜디오(★1209 Harold 「각 업종별 우리 영상스튜디오 CF 예시 · 소리 나오게」) — 그 업종 예시 CF(가상 브랜드) · 소리는 단추로(브라우저가 소리 있는 자동 재생을 막는다)
  //   예시 영상의 대사 글은 화면에 싣지 않는다(혜택 숫자가 들어 있다 · 보이는 글자 가격 꼴 0 계약) · 가상 브랜드임을 밝힌다
  const cf = pitchCfOf(t.key, input.cf);   // ★ C196 고른 예시(없음 = 기본)
  if (!cf) throw new Error('이 틀의 예시 영상이 아닙니다');
  const cfSrc = pitchCfSrc(cf);
  pages.push(`<section class="slide" data-kind="video">
  ${k('영상 스튜디오')}
  <div class="t">${n.goods} 소개도 <em>15초 세로 영상</em>으로 전합니다</div>
  <div class="s">${t.label} 예시 CF입니다. 소리를 켜고 들어 보세요.</div>
  <div class="body sub"><div class="cols" style="grid-template-columns: 1fr 236px; gap:56px">
    <div class="lcol">
      <div class="pts">
        <div class="pt m rise" style="--d:.1s"><span class="num">1</span><div><b>예시 고르기</b><span class="d">업종별 예시 CF 가운데 하나를 고릅니다</span></div></div>
        <div class="pt m rise" style="--d:.2s"><span class="num">2</span><div><b>빈칸만 채우기</b><span class="d">${n.company} 이름, ${n.goods}, 알리고 싶은 안내만 적습니다</span></div></div>
        <div class="pt m rise" style="--d:.3s"><span class="num d">3</span><div><b>대본 보고 듣고 완성</b><span class="d">대사를 글로 먼저 보고, 시안을 들어 본 뒤 완성합니다</span></div></div>
      </div>
      ${take('한 줄 정리', `대사와 혜택은 ${name}에서 적은 그대로만 들어가고, 없는 효과나 할인은 넣지 않습니다`, 0.6)}
    </div>
    <div class="vcol m pop" style="--d:.2s">
      <div class="vbox"><video class="cf" src="${cfSrc}" muted loop playsinline preload="auto"></video><button type="button" class="vbtn" tabindex="-1">소리 켜고 보기</button></div>
      <div class="note vcap">가상 브랜드 ${escapeHtml(cf.brand)}, ${escapeHtml(cf.kind)}</div>
    </div>
  </div></div>
  ${foot(`영상은 한줄로 영상 스튜디오 예시 CF이고, 브랜드는 가상입니다. 대사와 혜택은 ${name}에서 정한 대로 바꿉니다`)}
</section>`);

  // 10 한줄로 특화 서비스(필수 2)
  const services: Array<[string, string, string[]]> = [
    // ★1203 Harold 「이 문안으로 고쳐」 = 다섯 모두 Team 한줄로 전담마케터와 · 대행발송 = 요청서 양식 → 발송 담당(내부 = 대행발송 Agent · 메일 접수) → 담당자 테스트 문자 승인
    // 테스트 문자와 승인은 따로 오는 두 문자(utils/agency-send-worker.ts runFirstTest = 견본 문자 → 승인 요청 문자의 링크)
    ['대행발송', `정해진 요청서 양식으로 요청하시면 발송 담당이 받아, ${name} 담당자가 테스트 문자를 확인하고 승인하면 보냅니다`, []],
    // ★1203 Harold 「전담마케터가 할 일 = 메시징 · DM 등 모바일컨텐츠 · 영상(쇼츠 · AI CF) · 바이럴 · 프로모션 · 캠페인 하나 설계할 때 하는 건 다」
    ['대행캠페인', '프로모션과 캠페인을 설계하는 일은 기획부터 문안, 이미지, 발송, 결과 정리까지 모두 맡습니다', []],
    ['캠페인제안', `계절과 ${n.customer} 데이터를 보고 다음 캠페인을 먼저 제안합니다`, []],
    ['모바일컨텐츠제작', `모바일 DM, 이메일, 쇼츠 영상, AI CF를 ${name} ${n.goods} 사진으로 만듭니다`, ['DM', '이메일', '쇼츠', 'AI CF']],
    ['바이럴', '블로그와 SNS 바이럴 마케팅까지 한줄로가 맡아 진행합니다', []],
  ];
  pages.push(`<section class="slide" data-kind="services">
  ${k('한줄로 특화 서비스')}
  <div class="t">기획부터 보내는 일까지 <em>한줄로가 맡습니다</em></div>
  <div class="s">${KO_COUNT[services.length]} 가지 모두 Team 한줄로에서 ${name} 전담마케터와 이야기하며 진행합니다.</div>
  <div class="body sub">
    <div class="fill svc">${services.map(([nm, desc, chips], i) => `<div class="${i === 3 ? 'tint' : 'card'} m rise col" style="--d:${(0.1 + i * 0.1).toFixed(1)}s; padding:20px 22px"><span class="num${i === 3 ? ' d' : ''}">${i + 1}</span><div class="h3" style="margin-top:10px">${nm}</div><div class="p" style="margin-top:4px">${desc}</div>${chips.length ? `<div class="chips bottom" style="padding-top:10px">${chips.map((x) => `<span class="chip hot">${x}</span>`).join('')}</div>` : ''}</div>`).join('')}</div>
    ${take('한 줄 정리', `만드는 일과 보내는 일은 한줄로가 맡고, 정하는 일은 ${name}에 남깁니다`, 0.7)}
  </div>
  ${foot()}
</section>`);

  // 10 보내기 전 확인
  pages.push(`<section class="slide" data-kind="check">
  ${k('보내기 전 확인')}
  <div class="t">${name} 이름으로 나가는 문자, <em>보내기 전에 확인합니다</em></div>
  <div class="body"><div class="cols">
    <div class="lcol"><div class="pts">
      <div class="pt m rise" style="--d:.1s"><span class="num">1</span><div><b>광고 표기와 무료수신거부</b><span class="d">광고 문자에는 (광고) 표기와 무료수신거부 번호가 붙습니다</span></div></div>
      <div class="pt m rise" style="--d:.2s"><span class="num">2</span><div><b>받지 않을 ${n.customer} 제외</b><span class="d">수신거부하거나 광고에 동의하지 않은 ${n.customer}은 빠집니다</span></div></div>
      <div class="pt m rise" style="--d:.3s"><span class="num">3</span><div><b>통신 3사 스팸 확인</b><span class="d">스팸으로 빠지는지 보내기 전에 먼저 봅니다</span></div></div>
      <div class="pt m rise" style="--d:.4s"><span class="num">4</span><div><b>광고 시간 지키기</b><span class="d">광고 문자는 오전 8시부터 밤 9시 전까지만 나갑니다</span></div></div>
    </div></div>
    <div class="rcol">
      <div class="card m rise col fill" style="--d:.5s; padding:24px 26px">
        <div class="lb">${t.label} 문안은 이 기준으로 씁니다</div>
        <div style="margin-top:6px; flex:1; display:flex; flex-direction:column; justify-content:space-evenly">${c.rules.map((r, i) => `<div class="row" style="gap:12px; align-items:center; font-size:16.5px; font-weight:700"><span class="num${i === c.rules.length - 1 ? ' d' : ''}">${i + 1}</span>${r}</div>`).join('')}</div>
      </div>
      ${take('한 줄 정리', `문안의 표현 기준은 ${name}에서 정하신 대로 맞춥니다`, 0.7)}
    </div>
  </div></div>
  ${foot()}
</section>`);

  // 11 두 가지 방식(필수 3 · 4)
  const tools = ['한 줄로 문안 만들기', '이미지 스튜디오', '모바일 DM 만들기', '여정과 자동 마케팅', '스팸 확인', '발송 결과'];
  pages.push(`<section class="slide" data-kind="ways">
  ${k('두 가지 방식')}
  <div class="t">직접 만들거나, <em>전담마케터에게 맡기거나</em></div>
  <div class="s">${KO_COUNT[2]} 방식은 같은 도구로 움직입니다. ${name} 사정에 맞는 쪽으로 시작하시면 됩니다.</div>
  <div class="body sub"><div class="cols" style="grid-template-columns: 1fr 1fr">
    <div class="card m rise col" style="--d:.1s; padding:24px 28px">
      <div class="lb g">직접 만들기</div><div class="h1">한줄로AI</div>
      <div class="p" style="margin-top:4px">직접 제작해 볼 수 있는 도구가 다 들어 있습니다.</div>
      <div class="tools">${tools.map((x, i) => `<div class="tool m pop" style="--d:${(0.4 + i * 0.08).toFixed(2)}s"><span class="num">${i + 1}</span>${x}</div>`).join('')}</div>
    </div>
    <div class="tint m rise col" style="--d:.25s; padding:24px 28px">
      <div class="lb">맡기기</div><div class="h1">Team 한줄로</div>
      <div class="p" style="margin-top:4px">${name} 전담마케터가 계획부터 결과까지 챙깁니다.</div>
      ${li(['전담마케터가 문자, DM, 이메일, 쇼츠와 AI CF, 바이럴까지 맡습니다', '프로모션과 캠페인 설계에 드는 일은 모두 합니다', 'Team 한줄로 방에서 바로 묻고 답합니다', '지정한 사람이 컨펌한 시안만 나갑니다', '대행발송은 정해진 양식으로 요청하면 발송 담당이 맡습니다', '결과를 정리하고 다음 달을 제안합니다'])}
    </div>
  </div></div>
  ${foot()}
</section>`);

  // 12 Team 한줄로 방
  pages.push(`<section class="slide" data-kind="team_room">
  ${k('Team 한줄로')}
  <div class="t">직접 하기 어렵다면, <em>전담마케터가 함께합니다</em></div>
  <div class="s">Team 한줄로는 한줄로가 ${name} 마케팅 팀처럼 함께 일하는 방식입니다. 만드는 일은 전담마케터가 맡습니다.</div>
  <div class="body sub"><div class="cols">
    <div class="lcol"><div class="pts">
      <div class="pt m rise" style="--d:.1s"><span class="num">1</span><div><b>${name} 전담마케터</b><span class="d">계획부터 문자, DM, 이메일, 영상, 바이럴까지 전담마케터가 맡습니다</span></div></div>
      <div class="pt m rise" style="--d:.2s"><span class="num">2</span><div><b>실시간 대화</b><span class="d">Team 한줄로 방에서 바로 묻고 답합니다</span></div></div>
      <div class="pt m rise" style="--d:.3s"><span class="num">3</span><div><b>시안 확인과 컨펌</b><span class="d">${n.company}에서 지정한 사람만 컨펌할 수 있습니다</span></div></div>
      <div class="pt m rise" style="--d:.4s"><span class="num">4</span><div><b>고객 명단은 Excel로</b><span class="d">연동 없이 파일을 올리는 것으로 시작합니다</span></div></div>
    </div></div>
    <div class="rcol">
      <div class="win team-room m pop fill" style="--d:.4s">
        <div class="room-hd"><div class="room-av"><span class="a">한</span><span>${initial}</span></div><div class="room-t"><b>${name} 마케팅 방</b><span>전담마케터와 ${name} 담당자</span></div><em>Team 한줄로</em></div>
        <div class="seqs" style="flex:1; min-height:0; padding:16px 20px; display:flex; flex-direction:column; justify-content:space-between; gap:8px">
          <div class="col" style="gap:5px"><span class="who">전담마케터</span><div class="msg a">${c.team.ask}</div></div>
          <div class="row" style="gap:14px; align-items:center; padding:12px 14px; border:1px solid #ECEAE7; border-radius:14px">
            ${img(posters[0], 'post', 'width:66px; aspect-ratio:3/4; border-radius:8px; flex:none')}
            <div class="col" style="gap:6px"><b style="font-size:16px">${c.team.item}</b><div class="chips"><span class="chip soft">시안</span><span class="chip hot">컨펌 완료</span></div></div>
          </div>
          <div class="col" style="gap:5px; align-items:flex-end"><span class="who">${name} 담당자</span><div class="msg b">문구 좋습니다. 컨펌했어요. 1일 오전에 보내 주세요.</div></div>
          <div class="col" style="gap:5px"><span class="who">전담마케터</span><div class="msg a">네, 1일 오전 11시로 잡겠습니다.</div></div>
        </div>
      </div>
      ${take('한 줄 정리', `${name}에서 컨펌하지 않은 시안은 나가지 않습니다`, 0.7)}
    </div>
  </div></div>
  ${foot('대화 내용은 예시입니다')}
</section>`);

  // 13 역할 나누기
  pages.push(`<section class="slide" data-kind="team_roles">
  ${k('Team 한줄로')}
  <div class="t">만드는 일은 전담마케터가, <em>정하는 일은 ${name}에서</em></div>
  <div class="body">
    <div class="fill m rise" style="--d:.1s">
      <table class="map">
        <thead><tr><th style="width:22%">일</th><th style="width:40%">한줄로 전담마케터</th><th>${name} 담당자</th></tr></thead>
        <tbody>
          <tr><td>월 계획</td><td><span class="chip on">제안</span>&nbsp; 계절과 ${n.customer} 데이터에 맞춘 다음 달 초안</td><td><span class="chip hot">확정</span>&nbsp; 일정과 방향 정하기</td></tr>
          <tr><td>안내와 혜택</td><td><span class="chip on">제안</span>&nbsp; 고객 묶음별 추천</td><td><span class="chip hot">결정</span>&nbsp; 혜택과 표현 기준 정하기</td></tr>
          <tr><td>콘텐츠</td><td><span class="chip on">제작</span>&nbsp; 문안, 포스터, DM, 이메일, 쇼츠, AI CF</td><td><span class="chip">확인</span>&nbsp; 말투와 표현 점검</td></tr>
          <tr><td>바이럴</td><td><span class="chip on">진행</span>&nbsp; 블로그와 SNS 바이럴</td><td><span class="chip">확인</span>&nbsp; 방향과 표현 확인</td></tr>
          <tr><td>시안 컨펌</td><td><span class="chip on">올리기</span>&nbsp; Team 한줄로 방에 시안</td><td><span class="chip hot">컨펌</span>&nbsp; 지정한 사람이 컨펌</td></tr>
          <tr><td>고객 명단</td><td><span class="chip on">반영</span>&nbsp; 받은 명단으로 받을 고객 고르기</td><td><span class="chip">올리기</span>&nbsp; Excel 파일 올리기</td></tr>
          <tr><td>결과</td><td><span class="chip on">보고</span>&nbsp; 결과 정리와 다음 제안</td><td><span class="chip">확인</span>&nbsp; 다음 달 방향 회신</td></tr>
        </tbody>
      </table>
    </div>
    ${take('한 줄 정리', '직접 쓰는 한줄로AI와 Team 한줄로는 같은 도구로 움직입니다', 0.5)}
  </div>
  ${foot()}
</section>`);

  // 14 첫 4주 · 문의
  pages.push(`<section class="slide" data-kind="weeks">
  ${k(`첫 ${c.weeks.length}주`)}
  <div class="t">${c.weeks.length}주 뒤에는 <em>${t.label} 여정이 돌고 있습니다</em></div>
  <div class="body">
    <div class="fill" style="display:grid; grid-template-columns: repeat(${c.weeks.length}, 1fr); gap:14px">${c.weeks.map((w, i) => `<div class="${i === c.weeks.length - 1 ? 'tint' : 'card'} m rise col" style="--d:${(0.1 + i * 0.1).toFixed(1)}s; padding:22px 22px"><div class="lb">${i + 1}주</div><div style="margin-top:4px; font-size:19px; font-weight:800">${w.title}</div>${li(w.items)}<div class="chips" style="margin-top:12px"><span class="chip soft">나오는 것 ${w.out}</span></div></div>`).join('')}</div>
    ${take('문의', 'hanjul.ai &nbsp;&nbsp; 주식회사 인비토 대표이사 유호윤 &nbsp;&nbsp; 010-5295-8517 &nbsp;&nbsp; ceo@invitocorp.com', 0.6)}
  </div>
  ${foot()}
</section>`);

  return `<!doctype html>
<html lang="ko">
<head>
<meta name="robots" content="noindex, nofollow, noarchive">
<meta name="referrer" content="no-referrer">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} 맞춤 제안</title>
<style>
@font-face { font-family: 'Pretendard'; font-weight: 100 900; font-display: block; src: url(${font}) format('woff2'); }
${PITCH_CSS}
</style>
</head>
<body>
<div class="deck">
${pages.join('\n')}
</div>
<div class="hud-mark">${name} 전용 자료</div>
<script>
${PITCH_SCRIPT}${input.preview ? '' : `\n${PITCH_VISIT_SCRIPT}`}
</script>
</body>
</html>
`;
}

/**
 * 보이는 글자 — 스타일 · 스크립트를 걷고, 글 안 꾸밈(em)은 붙이고 · b · span · br 은 띄우고, 그 밖의 칸 경계는 빈 줄(문단)로.
 *   칸 하나 = 문단 하나라 공용 거름(문단 · 문장 단위)이 다른 칸의 글을 한 문장으로 잇지 않는다.
 */
export function pitchVisibleText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, '\n\n')
    .replace(/<script[\s\S]*?<\/script>/g, '\n\n')
    .replace(/<!--[\s\S]*?-->/g, '\n\n')
    .replace(/<\/?em\b[^>]*>/g, '')
    .replace(/<\/?(?:b|span|small)\b[^>]*>|<br\s*\/?>/g, ' ')
    .replace(/<[^>]+>/g, '\n\n')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .split(/\n\s*\n/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n');
}

// 쪽 꼴 = 신사에그 제안 CSS(흰 바탕 + 검정 + 주황 하나 · 16:9 1280 × 720) + 모바일 DM · 이메일 모션 · 특화 서비스 · 두 방식 칸
const PITCH_CSS = `
:root { --ink:#1A1A1A; --ink2:#44403C; --ink3:#66605B; --line:#ECEAE7; --soft:#F7F6F4; --ac:#FF5A1F; --act:#C8410C; --ac2:#FFF3EC; --ac3:#FFE3D4; }
* { box-sizing: border-box; margin: 0; padding: 0; }
@page { size: 1280px 720px; margin: 0; }
html { background: #E7E5E4; }
body { font-family: 'Pretendard', 'Malgun Gothic', sans-serif; color: var(--ink); letter-spacing: -0.02em; -webkit-font-smoothing: antialiased; word-break: keep-all; }
.deck { display: flex; flex-direction: column; align-items: center; gap: 28px; padding: 28px 0; }
.slide { position: relative; width: 1280px; height: 720px; overflow: hidden; background: #fff; padding: 50px 72px 0; }
.slide.cover { background: linear-gradient(135deg, #FFFFFF 0%, #FFFFFF 55%, #FFF3EC 100%); }
.k { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700; color: var(--act); letter-spacing: 0; }
.k::before { content: ''; width: 20px; height: 3px; border-radius: 2px; background: var(--ac); }
.t { margin-top: 8px; font-size: 34px; font-weight: 800; letter-spacing: -0.035em; line-height: 1.3; }
.t em, .cover-t em { font-style: normal; color: var(--act); }
.s { margin-top: 8px; font-size: 17px; color: var(--ink2); line-height: 1.6; font-weight: 500; }
.narrow .t, .narrow .s { max-width: 600px; }
.foot { position: absolute; left: 72px; right: 72px; bottom: 22px; display: flex; align-items: center; font-size: 12.5px; color: var(--ink3); font-weight: 600; }
.foot img { height: 14px; margin-right: 10px; }
.foot .pg { margin-left: auto; }
.body { position: absolute; left: 72px; right: 72px; top: 150px; bottom: 58px; display: flex; flex-direction: column; gap: 16px; }
.body.sub { top: 186px; }
.fill { flex: 1; min-height: 0; min-width: 0; }
.cols > *, .rcol > *, .win, .col { min-width: 0; }
.cols { flex: 1; min-height: 0; display: grid; grid-template-columns: 440px 1fr; gap: 44px; }
.lcol { display: flex; flex-direction: column; min-height: 0; gap: 14px; }
.rcol { position: relative; min-height: 0; display: flex; flex-direction: column; gap: 14px; }
.pts { flex: 1; display: flex; flex-direction: column; }
.pt { flex: 1; display: flex; gap: 14px; align-items: center; border-bottom: 1px solid var(--line); }
.pt:last-child { border-bottom: 0; }
.pt b { display: block; font-size: 18px; font-weight: 800; }
.pt span.d:not(.num) { display: block; margin-top: 4px; font-size: 15.5px; color: var(--ink2); line-height: 1.55; font-weight: 500; }
.take { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-radius: 14px; background: var(--ac2); font-size: 15.5px; font-weight: 700; color: var(--ink); }
.take .tg { flex: none; padding: 4px 11px; border-radius: 999px; background: var(--ac); color: #1A1A1A; font-size: 13.5px; font-weight: 800; }
.card { background: #fff; border: 1px solid var(--line); border-radius: 18px; box-shadow: 0 10px 30px rgba(28,25,23,.06); }
.tint { background: var(--ac2); border-radius: 18px; }
.gray { background: var(--soft); border-radius: 18px; }
.chip { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 999px; background: #fff; border: 1px solid var(--line); font-size: 14px; font-weight: 700; color: var(--ink2); white-space: nowrap; }
.chip.on { background: var(--ink); color: #fff; border-color: var(--ink); }
.chip.hot { background: var(--ac); color: #1A1A1A; border-color: var(--ac); }
.chip.soft { background: var(--ac2); color: var(--act); border-color: var(--ac3); }
.num { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 50%; background: var(--ac2); color: var(--act); font-size: 14.5px; font-weight: 800; flex: none; }
.num.d { background: var(--ink); color: #fff; }
.row { display: flex; } .col { display: flex; flex-direction: column; }
.note { font-size: 13.5px; color: var(--ink3); font-weight: 500; line-height: 1.5; }
.lb { font-size: 13.5px; font-weight: 800; color: var(--act); }
.lb.g { color: var(--ink3); }
.h1 { margin-top: 4px; font-size: 30px; font-weight: 800; letter-spacing: -0.03em; }
.h2 { margin-top: 4px; font-size: 24px; font-weight: 800; letter-spacing: -0.03em; }
.h3 { font-size: 19px; font-weight: 800; }
.p { font-size: 15.5px; line-height: 1.65; color: var(--ink2); font-weight: 500; }
.tri { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.bottom { margin-top: auto; }
table.map { width: 100%; height: 100%; border-collapse: separate; border-spacing: 0; font-size: 16px; }
table.map th { text-align: left; font-size: 13.5px; color: var(--ink3); font-weight: 700; padding: 0 18px 8px; height: 26px; }
table.map td { padding: 0 18px; background: #fff; border-top: 1px solid var(--line); vertical-align: middle; line-height: 1.45; font-weight: 600; }
table.map tr td:first-child { border-left: 1px solid var(--line); font-weight: 800; }
table.map tr td:last-child { border-right: 1px solid var(--line); }
table.map tbody tr:first-child td:first-child { border-top-left-radius: 16px; }
table.map tbody tr:first-child td:last-child { border-top-right-radius: 16px; }
table.map tbody tr:last-child td { border-bottom: 1px solid var(--line); }
table.map tbody tr:last-child td:first-child { border-bottom-left-radius: 16px; }
table.map tbody tr:last-child td:last-child { border-bottom-right-radius: 16px; }
table.map td .d { display: block; margin-top: 3px; font-size: 14px; font-weight: 500; color: var(--ink3); }
table.map tr.on td { background: var(--ac2); }
.win { position: relative; border: 1px solid var(--line); border-radius: 16px; background: #fff; overflow: hidden; box-shadow: 0 22px 44px rgba(28,25,23,.12); display: flex; flex-direction: column; }
.room-hd { height: 52px; flex: none; display: flex; align-items: center; gap: 12px; padding: 0 18px; border-bottom: 1px solid var(--line); }
.room-av { display: flex; flex: none; }
.room-av span { width: 32px; height: 32px; border-radius: 50%; border: 2px solid #fff; display: flex; align-items: center; justify-content: center; background: var(--ink); color: #fff; font-size: 13px; font-weight: 800; }
.room-av span + span { margin-left: -9px; }
.room-av span.a { background: var(--ac); color: #1A1A1A; }
.room-t { min-width: 0; }
.room-t b { display: block; font-size: 14.5px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.room-t span { display: block; font-size: 12px; color: var(--ink3); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.room-hd em { margin-left: auto; flex: none; font-style: normal; font-size: 12px; font-weight: 800; color: var(--act); background: var(--ac2); padding: 4px 10px; border-radius: 999px; }
.post { display: block; object-fit: cover; object-position: top; border-radius: 14px; box-shadow: 0 14px 30px rgba(28,25,23,.14); }
.list { flex: 1; display: flex; flex-direction: column; margin-top: 8px; }
.li { flex: 1; display: flex; align-items: center; gap: 10px; border-bottom: 1px solid var(--line); font-size: 15.5px; font-weight: 600; line-height: 1.45; color: var(--ink); }
.li:last-child { border-bottom: 0; }
.li::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--ac); flex: none; }
.tint .li { border-color: var(--ac3); }
.msg { max-width: 84%; padding: 11px 14px; border-radius: 14px; font-size: 14.5px; line-height: 1.55; font-weight: 500; }
.msg.a { align-self: flex-start; background: var(--soft); color: var(--ink); }
.msg.b { align-self: flex-end; background: var(--ink); color: #fff; }
.who { font-size: 13.5px; font-weight: 700; color: var(--ink3); }
/* 영상 쪽 = 9:16 세로 영상 · 소리는 단추로 */
.vcol { align-self: center; display: flex; flex-direction: column; align-items: center; gap: 10px; }
.vbox { position: relative; width: 236px; aspect-ratio: 9 / 16; border-radius: 22px; overflow: hidden; background: #1A1A1A; box-shadow: 0 22px 44px rgba(28,25,23,.18); }
.vbox video { display: block; width: 100%; height: 100%; object-fit: cover; }
.vbtn { position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); display: inline-flex; align-items: center; gap: 8px; padding: 11px 18px; border: 0; border-radius: 999px; background: var(--ac); color: #1A1A1A; font: inherit; font-size: 15px; font-weight: 800; white-space: nowrap; cursor: pointer; box-shadow: 0 8px 20px rgba(0,0,0,.25); }
.vbtn::before { content: ''; width: 0; height: 0; border-left: 10px solid #1A1A1A; border-top: 6px solid transparent; border-bottom: 6px solid transparent; }
.vbtn.on { background: rgba(26,26,26,.72); color: #fff; }
.vbtn.on::before { width: 10px; height: 10px; border: 0; background: #fff; border-radius: 2px; }
.vcap { text-align: center; }
.ph { display: flex; align-items: center; justify-content: center; background: repeating-linear-gradient(135deg, #F7F6F4 0 12px, #F1EFEC 12px 24px); color: var(--ink3); font-size: 13px; font-weight: 700; border-radius: 12px; }

.cover-t { position: absolute; left: 72px; top: 140px; font-size: 46px; font-weight: 800; letter-spacing: -0.035em; line-height: 1.3; }
.cover-s { position: absolute; left: 72px; top: 300px; width: 540px; font-size: 17px; line-height: 1.75; color: var(--ink2); font-weight: 500; }
.cover-chips { position: absolute; left: 72px; top: 440px; width: 560px; }
.cover-meta { position: absolute; left: 72px; bottom: 44px; font-size: 14px; color: var(--ink3); font-weight: 600; }
.cover-posts { position: absolute; right: 72px; top: 96px; width: 520px; display: flex; gap: 16px; }
.cover-note { position: absolute; right: 72px; top: 448px; width: 520px; }

.dm-stage { position: absolute; right: 150px; top: 46px; }
.phone { position: relative; width: 300px; height: 620px; border-radius: 46px; background: #1A1A1A; padding: 11px; box-shadow: 0 30px 60px rgba(28,25,23,.22); }
.phone::before { content: ''; position: absolute; left: 50%; top: 20px; width: 84px; height: 22px; margin-left: -42px; border-radius: 12px; background: #1A1A1A; z-index: 3; }
.scr { position: relative; width: 100%; height: 100%; border-radius: 36px; overflow: hidden; background: #fff; }
.sms-view, .dm-view { position: absolute; inset: 0; display: flex; flex-direction: column; }
.sms-view { background: var(--soft); padding: 56px 14px 14px; gap: 12px; }
.sms-from { text-align: center; font-size: 13.5px; font-weight: 800; }
.sms-bub { align-self: flex-start; max-width: 94%; padding: 12px 14px; border-radius: 16px 16px 16px 4px; background: #fff; font-size: 13px; line-height: 1.6; font-weight: 500; box-shadow: 0 2px 6px rgba(28,25,23,.06); }
.sms-bub .v { background: var(--ac2); color: var(--act); font-weight: 800; border-radius: 5px; padding: 1px 4px; }
.sms-bub .lnk { position: relative; color: var(--act); text-decoration: underline; font-weight: 800; }
.sms-bub .lnk::after { content: ''; position: absolute; left: 50%; top: 50%; width: 36px; height: 36px; margin: -18px 0 0 -18px; border-radius: 50%; background: rgba(255,90,31,.35); opacity: 0; }
.dm-view { background: #fff; }
.dm-top { flex: none; height: 54px; padding-top: 22px; display: flex; align-items: center; justify-content: center; font-size: 13.5px; font-weight: 800; border-bottom: 1px solid var(--line); }
.dm-hw { flex: none; overflow: hidden; }
.dm-hero { display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 0; }
.dm-h { padding: 14px 16px 0; font-size: 18px; font-weight: 800; line-height: 1.35; }
.dm-s { padding: 4px 16px 0; font-size: 12.5px; color: var(--ink3); font-weight: 600; }
.dm-rail { display: flex; gap: 10px; padding: 12px 16px 0; }
.dm-card { flex: 1; min-width: 0; }
.dm-img { display: block; width: 100%; aspect-ratio: 1; border-radius: 12px; object-fit: cover; background: var(--soft); }
.dm-card b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin-top: 6px; font-size: 12.5px; font-weight: 700; line-height: 1.4; }
.dm-cta { margin: auto 16px 16px; height: 42px; flex: none; border-radius: 12px; background: var(--ink); color: #fff; display: flex; align-items: center; justify-content: center; font-size: 13.5px; font-weight: 800; }

.mbox svg { display: block; flex: none; }
.mb-top { height: 46px; flex: none; display: flex; align-items: center; gap: 16px; padding: 0 16px; border-bottom: 1px solid var(--line); }
.mb-brand { width: 136px; flex: none; display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 800; }
.mb-brand svg { width: 20px; height: 20px; color: var(--ac); }
.mb-search { flex: 1; max-width: 420px; height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 12px; border-radius: 10px; background: var(--soft); color: var(--ink3); font-size: 13px; font-weight: 500; }
.mb-search svg { width: 16px; height: 16px; }
.mb-me { margin-left: auto; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: var(--ink); color: #fff; font-size: 12.5px; font-weight: 800; }
.mb-in { flex: 1; min-height: 0; display: grid; grid-template-columns: 168px 268px 1fr; }
.mb-nav { min-height: 0; display: flex; flex-direction: column; gap: 2px; padding: 12px 10px; border-right: 1px solid var(--line); background: #FCFBFA; }
.mb-write { height: 36px; margin-bottom: 8px; display: flex; align-items: center; justify-content: center; gap: 6px; border-radius: 10px; background: var(--ac); color: #1A1A1A; font-size: 13.5px; font-weight: 800; }
.mb-write svg { width: 15px; height: 15px; }
.mb-f { height: 32px; display: flex; align-items: center; gap: 9px; padding: 0 10px; border-radius: 8px; font-size: 13px; font-weight: 600; color: var(--ink2); white-space: nowrap; }
.mb-f svg { width: 16px; height: 16px; color: var(--ink3); }
.mb-f b { margin-left: auto; font-size: 12px; font-weight: 800; color: var(--act); }
.mb-f.on { background: var(--ac2); color: var(--act); font-weight: 800; }
.mb-f.on svg { color: var(--act); }
.mb-list { min-width: 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; border-right: 1px solid var(--line); }
.mb-lh { height: 40px; flex: none; display: flex; align-items: center; gap: 10px; padding: 0 14px; border-bottom: 1px solid var(--line); font-size: 13px; font-weight: 800; }
.mb-lh em { font-style: normal; color: var(--ink3); font-weight: 600; }
.cb { display: block; width: 13px; height: 13px; flex: none; border: 1.5px solid #D6D3D1; border-radius: 3px; }
.mrow { position: relative; flex: none; padding: 10px 14px; border-bottom: 1px solid var(--line); display: grid; grid-template-columns: 13px minmax(0, 1fr) auto; align-items: center; gap: 3px 10px; font-size: 12.5px; }
.mrow b { font-size: 13.5px; font-weight: 600; color: var(--ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mrow em { font-style: normal; color: var(--ink3); font-size: 12px; font-weight: 600; }
.mrow span { grid-column: 2 / -1; color: var(--ink3); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mrow.new { background: var(--ac2); }
.mrow.new::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--ac); }
.mrow.new b { font-weight: 800; color: var(--ink); }
.mrow.new span { color: var(--ink); font-weight: 700; }
.read { min-width: 0; min-height: 0; padding: 14px 20px 14px; display: flex; flex-direction: column; gap: 10px; }
.rd-sub { flex: none; font-size: 18px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rd-meta { flex: none; display: flex; align-items: center; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--line); }
.av { width: 34px; height: 34px; flex: none; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: var(--ac); color: #1A1A1A; font-size: 14px; font-weight: 800; }
.rd-from { min-width: 0; }
.rd-from b { display: block; font-size: 13.5px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rd-from span { display: block; font-size: 12px; color: var(--ink3); font-weight: 500; }
.rd-meta em { margin-left: auto; flex: none; font-style: normal; font-size: 12px; color: var(--ink3); font-weight: 600; }
.rd-tools { flex: none; display: flex; gap: 12px; color: var(--ink3); }
.rd-tools svg { width: 17px; height: 17px; }
.em { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 10px; padding: 10px 14px 8px; border-radius: 12px; background: var(--soft); }
.em-hd { flex: none; padding-bottom: 8px; border-bottom: 1px solid var(--line); text-align: center; font-size: 13px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mail-grid { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 200px; gap: 12px; }
.mail-main { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 10px; }
.mail-hw { flex: 1; min-height: 0; border-radius: 10px; overflow: hidden; }
.mail-hero { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 10px; }
.mail-row { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.mail-h { min-width: 0; font-size: 16px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mail-cta { flex: none; padding: 8px 16px; border-radius: 9px; background: var(--ink); color: #fff; font-size: 13px; font-weight: 800; }
.mail-blocks { min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.mblk { flex: 1; min-height: 0; display: flex; gap: 10px; align-items: center; padding: 6px; background: #fff; border: 1px solid var(--line); border-radius: 10px; }
.mblk-img { flex: none; width: 56px; height: 56px; border-radius: 8px; object-fit: cover; }
.mblk b { font-size: 12.5px; font-weight: 700; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.em-ft { flex: none; padding-top: 6px; border-top: 1px solid var(--line); text-align: center; font-size: 10.5px; color: var(--ink3); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.em-ft .u { text-decoration: underline; }

.svc { display: grid; grid-template-columns: repeat(6, 1fr); grid-template-rows: 1fr 1fr; gap: 14px; }
.svc > :nth-child(-n+3) { grid-column: span 2; }
.svc > :nth-child(n+4) { grid-column: span 3; }
.tools { flex: 1; margin-top: 14px; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.tool { display: flex; align-items: center; gap: 10px; padding: 0 14px; border: 1px solid var(--line); border-radius: 14px; font-size: 15.5px; font-weight: 700; background: #fff; }

@keyframes rise { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
@keyframes pop { 0% { opacity: 0; transform: scale(.94); } 100% { opacity: 1; transform: none; } }
@keyframes draw { from { stroke-dashoffset: var(--len, 600); } to { stroke-dashoffset: 0; } }
@keyframes float { 0%, 100% { translate: 0 0; } 50% { translate: 0 -8px; } }
@keyframes lit { 0%, 20%, 100% { opacity: 0; } 5%, 15% { opacity: 1; } }
@keyframes glow { 0%, 100% { box-shadow: 0 0 0 0 rgba(255,90,31,0); } 50% { box-shadow: 0 0 0 9px rgba(255,90,31,.16); } }
@keyframes nudge { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(6px); } }
@keyframes tap { 0% { opacity: 0; transform: scale(.4); } 40% { opacity: 1; } 100% { opacity: 0; transform: scale(1.7); } }
@keyframes slidein { from { transform: translateX(100%); } to { transform: none; } }
@keyframes kb { from { transform: scale(1); } to { transform: scale(1.07); } }
@keyframes mailin { from { opacity: 0; transform: translateY(-14px); } to { opacity: 1; transform: none; } }
@media screen {
  html, body { height: 100%; overflow: hidden; background: #fff; }
  .deck { display: block; height: 100vh; height: 100dvh; padding: 0; overflow-y: auto; overflow-x: hidden; scroll-snap-type: y mandatory; overscroll-behavior: contain; scrollbar-width: none; cursor: grab; user-select: none; -webkit-user-select: none; }
  .deck::-webkit-scrollbar { display: none; }
  .deck img { -webkit-user-drag: none; }
  .sec { position: relative; height: 100vh; height: 100dvh; overflow: hidden; scroll-snap-align: start; scroll-snap-stop: always; background: #fff; }
  .sec.cover { background: linear-gradient(135deg, #FFFFFF 0%, #FFFFFF 55%, #FFF3EC 100%); }
  .sec > .slide { position: absolute; left: 50%; top: 50%; margin: -360px 0 0 -640px; transform: scale(var(--k, 1)); transform-origin: center center; }
  .sec.cover > .slide { background: none; }
  .slide:not(.play) .m { opacity: 0; }
  .slide.play .rise { animation: rise .7s cubic-bezier(.2,.8,.2,1) both; animation-delay: var(--d, 0s); }
  .slide.play .pop { animation: pop .6s cubic-bezier(.2,.8,.2,1) both; animation-delay: var(--d, 0s); }
  .slide.play .draw { stroke-dasharray: var(--len, 600); animation: draw 1.2s ease-out both; animation-delay: var(--d, 0s); }
  .slide.play .post.float { animation: pop .6s cubic-bezier(.2,.8,.2,1) both, float 5.5s ease-in-out infinite; animation-delay: var(--d, 0s), calc(var(--d, 0s) + 1s); }
  .seq { opacity: 0; }
  .slide.play .seq { animation: lit 6s linear infinite both; animation-delay: calc(1.8s + var(--i, 0) * 1.2s); }
  .slide.play .pulse { animation: pop .6s cubic-bezier(.2,.8,.2,1) both, glow 2.2s ease-in-out infinite; animation-delay: var(--d, 0s), calc(var(--d, 0s) + .8s); }
  .slide.play .lnk::after { animation: tap .7s ease-out 1.5s both; }
  .slide.play .dm-view { animation: slidein .7s cubic-bezier(.2,.8,.2,1) 2.1s both; }
  .slide.play .dm-hero { animation: kb 7s ease-in-out 2.9s infinite alternate both; }
  .slide.play .dm-card { animation: pop .6s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(2.7s + var(--i, 0) * .25s); }
  .slide.play .dm-cta { animation: pop .6s cubic-bezier(.2,.8,.2,1) 3.3s both, glow 2.2s ease-in-out 4s infinite; }
  .slide.play .mrow.new { animation: mailin .6s cubic-bezier(.2,.8,.2,1) .6s both, glow 2.2s ease-in-out 1.2s 2; }
  .slide.play .mail-cta { animation: rise .7s cubic-bezier(.2,.8,.2,1) both, glow 2.2s ease-in-out infinite; animation-delay: var(--d, 0s), calc(var(--d, 0s) + 1s); }
  .hud-bar { position: fixed; left: 0; top: 0; height: 3px; width: 100%; transform: scaleX(0); transform-origin: left; background: var(--ac); z-index: 20; transition: transform .35s ease; }
  .hud-dots { position: fixed; right: 14px; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; gap: 9px; z-index: 20; }
  .hud-dots button { width: 8px; height: 8px; padding: 0; border: 0; border-radius: 50%; background: #D6D3D1; cursor: pointer; transition: background .2s, transform .2s; }
  .hud-dots button.on { background: var(--ac); transform: scale(1.5); }
  .hud-hint { position: fixed; left: 50%; bottom: 18px; margin-left: -70px; width: 140px; text-align: center; font-size: 13.5px; font-weight: 700; color: var(--ink3); z-index: 20; transition: opacity .3s; pointer-events: none; }
  .hud-hint i { display: block; margin: 4px auto 0; width: 10px; height: 10px; border-right: 2px solid var(--ac); border-bottom: 2px solid var(--ac); rotate: 45deg; animation: nudge 1.4s ease-in-out infinite; }
  .hud-mark { position: fixed; right: 34px; top: 12px; font-size: 12.5px; font-weight: 700; color: #A8A29E; z-index: 20; letter-spacing: 0; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
  .m { opacity: 1 !important; }
  .seq { display: none !important; }
}
@media print {
  html { background: none; }
  .sec { display: contents; }
  .hud-bar, .hud-dots, .hud-hint, .hud-mark, .seq, .vbtn { display: none !important; }
  .deck { padding: 0; gap: 0; display: block; }
  .slide { page-break-after: always; break-after: page; }
  .slide:last-child, .sec:last-child > .slide { page-break-after: auto; break-after: auto; }
  *, *::before, *::after { animation: none !important; }
  .m { opacity: 1 !important; }
}
`;

// 열람 보호(신사에그와 같은 방식 · 한계 = 원장 §7) + 스크롤 발표(한 번 내리면 한 쪽 · 화면 크기에 맞춰 키움 · 인쇄는 옛 꼴)
const PITCH_SCRIPT = `(() => {
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  ['contextmenu', 'selectstart', 'dragstart', 'copy', 'cut'].forEach((t) => addEventListener(t, stop, true));
  addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.code === 'F12' || (mod && (e.shiftKey || e.altKey) && ['KeyI', 'KeyJ', 'KeyC', 'KeyK', 'KeyU'].includes(e.code)) || (mod && ['KeyU', 'KeyS', 'KeyP'].includes(e.code))) stop(e);
  }, true);
  document.documentElement.style.userSelect = 'none';
  document.documentElement.style.webkitUserSelect = 'none';
  const veil = document.createElement('div');
  veil.textContent = '개발자 도구가 열려 있는 동안에는 자료가 표시되지 않습니다.';
  veil.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:none;align-items:center;justify-content:center;background:#fff;color:#111;font:600 20px Pretendard,sans-serif';
  document.body.append(veil);
  const cover = (on) => { veil.style.display = on ? 'flex' : 'none'; document.querySelector('.deck').style.visibility = on ? 'hidden' : ''; };
  setInterval(() => { cover(true); const t = performance.now(); debugger; cover(performance.now() - t > 200); }, 1000);
})();
(() => {
  const deck = document.querySelector('.deck');
  const slides = [...document.querySelectorAll('.slide')];
  const secs = slides.map((s, i) => { const sec = document.createElement('div'); sec.className = i ? 'sec' : 'sec cover'; s.before(sec); sec.append(s); return sec; });
  const fit = () => document.documentElement.style.setProperty('--k', Math.min(innerWidth / 1280, innerHeight / 720));
  fit(); addEventListener('resize', fit);
  const step = (el, d, cls) => { el.classList.add('m', cls || 'rise'); el.style.setProperty('--d', d + 's'); };
  document.querySelectorAll('table.map tbody').forEach((tb) => [...tb.rows].forEach((tr, i) => step(tr, 0.3 + i * 0.09)));
  document.querySelectorAll('.team-room .seqs > *').forEach((el, i) => step(el, 0.9 + i * 0.6));
  document.querySelectorAll('.team-room .chip.hot').forEach((el) => step(el, 2.3, 'pulse'));
  document.querySelectorAll('svg.flow').forEach((svg) => [...svg.querySelectorAll('rect')].forEach((r, i) => {
    const o = r.cloneNode(); o.setAttribute('fill', 'none'); o.setAttribute('stroke', '#FF5A1F'); o.setAttribute('stroke-width', '3');
    o.setAttribute('class', 'seq'); o.style.setProperty('--i', i); svg.append(o);
  }));
  const add = (tag, cls, html) => { const el = document.createElement(tag); el.className = cls; el.innerHTML = html || ''; document.body.append(el); return el; };
  const bar = add('div', 'hud-bar');
  const dots = add('div', 'hud-dots', secs.map(() => '<button type="button" aria-label="쪽 이동"></button>').join(''));
  const hint = add('div', 'hud-hint', '아래로 내려 보세요<i></i>');
  let cur = 0;
  const go = (i) => { cur = Math.max(0, Math.min(secs.length - 1, i)); secs[cur].scrollIntoView({ behavior: 'smooth' }); };
  let lastWheel = 0;
  deck.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) return; // 확대 · 축소는 브라우저가 한다
    e.preventDefault();
    if (Math.abs(e.deltaY) <= 2) return; // 터치패드 첫 신호는 아주 작다. 여기서 시각을 남기면 이어지는 큰 신호까지 묻힌다
    const now = performance.now(), fresh = now - lastWheel > 160; lastWheel = now;
    if (fresh) go(cur + (e.deltaY > 0 ? 1 : -1));
  }, { passive: false });
  [...dots.children].forEach((b, i) => b.addEventListener('click', () => go(i)));
  // 영상 쪽 = 보이면 소리 없이 재생 · 단추 = 처음부터 소리와 함께 / 소리 끄기
  //   단추 위 Enter · 스페이스만 단추 몫(방향키는 쪽 넘기기) · 쪽을 떠나면 멈춤 + 무음 + 단추 초점 놓기(다른 쪽의 Enter 가 단추를 누르지 않게)
  //   Tab 순서 = 영상 쪽이 지금 쪽일 때만(그 밖엔 tabindex -1 · 화면 밖 단추로 Tab 이 건너뛰지 않게)
  const cf = document.querySelector('.slide[data-kind="video"] video.cf'), vbtn = document.querySelector('.slide[data-kind="video"] .vbtn');
  const vlabel = () => { vbtn.textContent = cf.muted ? '소리 켜고 보기' : '소리 끄기'; vbtn.classList.toggle('on', !cf.muted); };
  const vkey = (e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); };
  const vleave = () => { cf.pause(); cf.muted = true; vlabel(); if (document.activeElement === vbtn) vbtn.blur(); };
  if (cf && vbtn) {
    vbtn.addEventListener('click', () => { if (cf.muted) { cf.muted = false; cf.currentTime = 0; } else cf.muted = true; cf.play().catch(() => {}); vlabel(); });
    vbtn.addEventListener('keydown', vkey);
    vbtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const i = secs.indexOf(e.target), on = e.isIntersecting;
    slides[i].classList.toggle('play', on);
    if (cf && slides[i].dataset.kind === 'video') { if (on) cf.play().catch(() => {}); else vleave(); }
    // 지금 쪽 · 본 쪽 = 화면의 60% 이상 보일 때만(조금 엿본 다음 쪽은 아님 · 엔진마다 다른 isIntersecting 해석에 기대지 않음)
    if (!(on && e.intersectionRatio >= 0.6)) return;
    if (vbtn) vbtn.tabIndex = slides[i].dataset.kind === 'video' ? 0 : -1;
    cur = i; bar.style.transform = 'scaleX(' + ((i + 1) / secs.length) + ')'; hint.style.opacity = i ? 0 : 1;
    if (i > (+deck.dataset.max || 0)) deck.dataset.max = i;
    deck.dataset.cur = i;
    [...dots.children].forEach((b, j) => b.classList.toggle('on', j === i));
  }), { root: deck, threshold: 0.6 });
  secs.forEach((s) => io.observe(s));
  addEventListener('keydown', (e) => {
    if (['ArrowDown', 'PageDown', ' ', 'Enter', 'ArrowRight'].includes(e.key)) { e.preventDefault(); go(cur + 1); }
    else if (['ArrowUp', 'PageUp', 'ArrowLeft'].includes(e.key)) { e.preventDefault(); go(cur - 1); }
    else if (e.key === 'Home') go(0); else if (e.key === 'End') go(secs.length - 1);
  });
  let y0 = null;
  deck.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') y0 = e.clientY; });
  addEventListener('pointerup', (e) => { if (y0 === null) return; const dy = e.clientY - y0; y0 = null; if (Math.abs(dy) > 50) go(cur + (dy < 0 ? 1 : -1)); });
})();`;

/**
 * ★1203 열람 상세이력 신호(발급본만 · 미리보기 0) — JBN 방문 기록과 같은 길(frontend hooks/usePublicVisit.ts 와 같은 동작 · 저장 · 상한 = backend utils/public-visits.ts).
 * 페이지 이름 = `pitch-<주소 앞 8자>`(주소에서 읽는다 · 발급 HTML 에 주소를 넣지 않는다) · 주소 꼴이 아니면(파일로 연 사본 등) 아무것도 보내지 않는다.
 * 열 때 등록 → 화면이 보이는 동안의 시간 + 가장 멀리 간 쪽(.deck data-max)을 30초마다 · 숨길 때 · 떠날 때 보낸다. 실패는 전부 삼킨다.
 * ★1223 C205 쪽별 머문 시간 = 지금 쪽(.deck data-cur)이 바뀔 때마다 앞쪽 몫을 더한다 · 신호에 「지금까지 합」을 싣는다(하나가 빠져도 다음 신호가 메운다)
 *   한 번에 60초까지만(신호 간격 30초 · 절전에서 깨어난 시간이 한 쪽에 몰리지 않게)
 */
const PITCH_VISIT_SCRIPT = String.raw`(() => {
  const m = /^\/api\/pitch\/([a-f0-9]{8})[a-f0-9]{24}$/.exec(location.pathname);
  if (!m) return;
  const deck = document.querySelector('.deck');
  const uuid = () => {
    try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });
  };
  const id = uuid();
  let browserKey = id;
  try { const v = localStorage.getItem('hanjul.visitor'); if (v && /^[0-9a-f-]{36}$/i.test(v)) browserKey = v; else localStorage.setItem('hanjul.visitor', id); } catch (e) {}
  const base = { id: id, page: 'pitch-' + m[1], browserKey: browserKey };
  const send = (path, body, withToken) => {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (withToken) { const t = localStorage.getItem('token'); if (t) headers.Authorization = 'Bearer ' + t; }
      fetch('/api/public/visits/' + path, { method: 'POST', headers: headers, body: JSON.stringify(Object.assign({}, base, body)), keepalive: true }).catch(() => {});
    } catch (e) {}
  };
  let referrerHost = null;
  try { const r = document.referrer ? new URL(document.referrer) : null; referrerHost = r && r.host !== location.host ? r.hostname : null; } catch (e) {}
  send('start', { src: null, referrerHost: referrerHost }, true);
  let since = document.visibilityState === 'visible' ? Date.now() : null;
  let pending = 0;
  let sent = '';
  const spent = [];
  let at = 0;
  const tick = () => {
    if (since !== null) { const now = Date.now(); pending += now - since; spent[at] = (spent[at] || 0) + Math.min(60000, now - since); since = now; }
    at = +((deck && deck.dataset.cur) || 0);
  };
  if (deck) new MutationObserver(tick).observe(deck, { attributes: true, attributeFilter: ['data-cur'] });
  const take = () => {
    tick();
    const s = Math.min(60, Math.floor(pending / 1000));
    pending -= s * 1000;
    return s;
  };
  const flush = () => {
    const seconds = take();
    const maxSlide = +((deck && deck.dataset.max) || 0);
    const slides = Array.from(spent, (v) => Math.floor((v || 0) / 1000));
    const state = maxSlide + ':' + slides.join();   // 1초가 안 돼도 쪽 · 쪽별 초가 바뀌었으면 보낸다
    if (seconds > 0 || state !== sent) { sent = state; send('beat', { seconds: seconds, maxSlide: maxSlide, slides: slides }); }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') since = Date.now();
    else { flush(); since = null; }
  });
  addEventListener('pagehide', flush);
  setInterval(flush, 30000);
})();`;
