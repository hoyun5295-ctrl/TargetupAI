/**
 * ★ 2026-12-07 CT: 바이럴 작업지시서(설계서 = team-hanjullo docs/design.md §26-9 A · B)
 *   의뢰 꼴(VIRAL_BRIEF_FIELDS) · 지시서 짜기(planViralOrder · 글 AI 한 번 · 0크레딧) · 판정(checkViralOrder 한 곳) · HTML 꼴(viralOrderHtml) · PDF(renderViralOrderPdf)
 *   한줄로AI 고객 화면(routes/viral.ts)과 Team 다리(routes/team-bridge.ts /v1/viral/plan · /pdf)가 같은 함수(viralPlanFor · viralPdfFor)를 부른다.
 *   AI = 글 칸(개요 · 작업별 가이드 · 꼭 넣을 말 정리 · 확인 요청 한 줄)만 · 사람 값(혜택 · 기간 · 일정 · 수량 · 대가 표기 · 키워드 · 링크) · 고정 칸 = 서버.
 *   PDF 글(업체가 읽음) = 줄표 0 · 가운뎃점 0.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import readline from 'readline';
import { spawn, execFile, execFileSync } from 'child_process';
import { callAIWithFallback } from '../services/ai';
import { findInventedBenefits, findNewNumbers, claimsInventedEfficacy, EFFICACY_PROMPT_RULES } from './copy-benefit-detector';
import { captureReply } from './reply-capture';
import { aiZonePlanBlockedFor } from './plan-guard';
import { kstDateStr } from './journey-schedule';
import { resolveChrome } from './inapp-bake';
import { nuriMailUser } from './viral-mail';

// ── 서버 표(A-1 · ③ · A-3 · A-4) ──────────────────────────────────────

export const VIRAL_INDUSTRIES = { beauty: '뷰티', fashion: '의류', food: '요식업', commerce: '커머스', etc: '그 밖' } as const;
export type ViralIndustry = keyof typeof VIRAL_INDUSTRIES;

/**
 * 작업 종류 다섯(③) · 대가 표기 기본 문구 · 넣는 자리 · 가이드 뼈대(AI 지시에 실음)
 *   기본 문구 · 넣는 자리 = 공정위 추천 · 보증 심사지침의 해석이고 법률 검토가 아니다(설계 J ① 미검증 · 판단 = 고객사)
 */
export const VIRAL_WORK_TYPES = {
  blog_review: {
    label: '블로그 체험단', spot: '글 첫머리', disclosure: '제품을 제공받아 작성한 글입니다.',
    guide: '꼭 담을 장면(제품을 쓰는 모습, 쓰기 전과 쓴 뒤의 사용감), 사진 수(10장 안팎), 글 분량(1,500자 안팎), 해시태그, 링크 넣는 자리(글 끝)',
  },
  insta_sponsor: {
    label: '인스타 협찬', spot: '본문 첫 줄', disclosure: '#협찬 제품을 제공받아 작성한 게시물입니다.',
    guide: '꼭 담을 장면(제품이 잘 보이는 사진 또는 릴스), 사진이나 영상 수, 본문 분량(300자 안팎), 해시태그, 링크 넣는 자리(프로필 링크 또는 본문)',
  },
  video_sponsor: {
    label: '유튜브 · 숏폼 협찬', spot: '영상 화면과 설명 첫 줄', disclosure: '이 영상은 제품을 제공받아 제작한 유료 광고입니다.',
    guide: '꼭 담을 장면(실제로 쓰는 모습), 영상 길이, 화면에 넣을 말, 설명란 분량, 해시태그, 링크 넣는 자리(설명란 첫 줄)',
  },
  cafe_review: {
    label: '카페 후기', spot: '글 첫머리', disclosure: '제품을 제공받아 작성한 후기입니다.',
    guide: '올릴 카페 성격(지역, 관심사 모임), 꼭 담을 경험, 사진 수, 글 분량(700자 안팎), 링크 넣는 자리(카페 규칙에 맞게)',
  },
  press: {
    label: '기자단', spot: '기사 끝', disclosure: '이 기사는 원고료를 지원받아 작성한 광고입니다.',
    guide: '보도형 원고의 제목 방향, 꼭 담을 사실(제품이나 행사 소개 글에 있는 것만), 사진 수, 원고 분량(1,000자 안팎), 링크 넣는 자리',
  },
} as const;
export type ViralWorkType = keyof typeof VIRAL_WORK_TYPES;
const WORK_KEYS = Object.keys(VIRAL_WORK_TYPES) as ViralWorkType[];

/** 받지 않는 작업 셋(③ · 지시서 ⑪ 에 그대로) */
export const VIRAL_REFUSED_WORKS = [
  '대가 표기 없이 일반 후기처럼 보이게 하는 글',
  '질문과 답을 같은 쪽이 쓰는 자문자답',
  '리뷰 수, 별점, 순위를 꾸미는 일',
] as const;

/** 받지 않는 작업 낱말 표(A-4 · 의뢰 · 지시서 글 칸에 있으면 그 칸 표시 + PDF 잠금 · 자동으로 고치지 않음) */
export const VIRAL_REFUSED_PATTERNS: ReadonlyArray<{ key: string; re: RegExp; label: string }> = [
  { key: 'hide_ad', re: /광고\s*티\s*(?:가\s*)?(?:안|않|나지\s*않)/, label: '광고 티 안 나게' },
  { key: 'hide_ad', re: /광고(?:처럼|인\s*(?:줄|것처럼))\s*(?:안|않|모르)/, label: '광고처럼 보이지 않게' },
  { key: 'no_disclosure', re: /(?:협찬|광고|대가|제공|원고료)\s*(?:표시|표기|문구|사실)\s*(?:를|을)?\s*(?:없이|빼|생략|숨기|지우|하지\s*말|안\s*하)/, label: '대가 표기 없이' },
  { key: 'plain_review', re: /일반\s*(?:후기|리뷰|소비자|고객)\s*(?:처럼|인\s*척)/, label: '일반 후기처럼' },
  { key: 'plain_review', re: /내\s*돈\s*내\s*산/, label: '내돈내산' },
  { key: 'self_qa', re: /자문\s*자답/, label: '자문자답' },
  { key: 'self_qa', re: /지식\s*(?:인|in)\s*.{0,12}(?:질문|답변)/i, label: '지식인 질문과 답변' },
  { key: 'fake_count', re: /(?:리뷰|후기|댓글)\s*(?:수|개수)\s*(?:를|을)?\s*(?:늘|올리|채우|만들)/, label: '리뷰 수 늘리기' },
  { key: 'fake_count', re: /(?:리뷰|후기|댓글)\s*\d[\d,]*\s*개\s*(?:를|을)?\s*(?:만들|늘|채우|달아)/, label: '리뷰 수 늘리기' },
  { key: 'fake_rank', re: /별점\s*(?:을|를)?\s*(?:올리|높이|조작|채우|만점)/, label: '별점 올리기' },
  { key: 'fake_rank', re: /(?:순위|랭킹)\s*(?:를|을)?\s*(?:올리|높이|조작|띄우)/, label: '순위 올리기' },
  { key: 'multi_id', re: /(?:아이디|계정)\s*(?:여러|다수|\d+\s*개)/, label: '아이디 여러 개' },
];

/** 대가 표기 낱말(A-4 · 하나 이상 있어야 함) */
export const VIRAL_DISCLOSURE_WORDS = ['제공', '협찬', '광고', '대가', '원고료', '지원'] as const;

/** 양식(A-3 · 칸 · 차례 · 채우는 쪽 · 필수 = 이 표 하나 · PDF 차례 그대로 · 칸 이름은 업체 견본을 받으면 맞춤 = J ⑦) */
export const VIRAL_ORDER_SECTIONS = [
  { n: 1, key: 'head', title: '지시서 정보', by: 'server', required: true },
  { n: 2, key: 'overview', title: '의뢰 개요', by: 'ai', required: true },
  { n: 3, key: 'works', title: '작업 표', by: 'brief', required: true },
  { n: 4, key: 'guides', title: '작업별 가이드', by: 'ai', required: true },
  { n: 5, key: 'notes', title: '꼭 넣을 말과 금지 표현', by: 'ai', required: false },
  { n: 6, key: 'keywords', title: '키워드', by: 'brief', required: false },
  { n: 7, key: 'disclosure', title: '대가 표기', by: 'brief', required: true },
  { n: 8, key: 'schedule', title: '일정', by: 'brief', required: true },
  { n: 9, key: 'report', title: '결과 보고 양식', by: 'server', required: true },
  { n: 10, key: 'ask', title: '업체 확인 요청', by: 'ai', required: true },
  { n: 11, key: 'refused', title: '하지 않는 작업', by: 'server', required: true },
  { n: 12, key: 'photos', title: '참고 사진', by: 'brief', required: false },
] as const;

/** 결과 보고 양식(⑨ · 서버 상수) */
export const VIRAL_REPORT_RULES = [
  '회신 본문에 게시물 주소를 한 줄에 하나씩 적어 주세요.',
  '노출 캡처는 그림(PNG, JPG)이나 PDF 로 첨부해 주세요.',
  '엑셀, 한글, 압축 파일은 열지 않아요. 그림이나 PDF 로 보내 주세요.',
] as const;

/** 의뢰 칸 길이 · 수(A-1) */
export const VIRAL_BRIEF_LIMITS = {
  brand: 20, subjectName: 30, subjectIntro: 200, subjectLink: 200, benefit: 30, period: 30,
  goal: 80, audience: 60, worksMin: 1, worksMax: 5, countMin: 1, countMax: 200,
  phrase: 40, phrasesMax: 5, keyword: 20, keywordsMax: 10, disclosure: 100,
} as const;
/** 지시서 글 칸 길이(A-2 · AI 답 · 마케터 고침) */
export const VIRAL_ORDER_LIMITS = { overview: 400, guide: 600, notes: 300, ask: 120, why: 120 } as const;
/** 참고 사진(B-1) */
export const VIRAL_PHOTO_MAX = 5;
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
/** PDF 상한(B-1) */
export const VIRAL_PDF_MAX_BYTES = 10 * 1024 * 1024;
export const VIRAL_ORDER_NO_RE = /^NURI-[0-9A-F]{8}$/;

/** 화면 · Team 이 받는 칸 꼴(같은 서버 표) */
export function viralFormOf() {
  return {
    industries: VIRAL_INDUSTRIES,
    workTypes: Object.fromEntries(WORK_KEYS.map((k) => [k, { label: VIRAL_WORK_TYPES[k].label, disclosure: VIRAL_WORK_TYPES[k].disclosure, spot: VIRAL_WORK_TYPES[k].spot }])),
    briefLimits: VIRAL_BRIEF_LIMITS, orderLimits: VIRAL_ORDER_LIMITS, sections: VIRAL_ORDER_SECTIONS, refusedWorks: VIRAL_REFUSED_WORKS,
    disclosureWords: VIRAL_DISCLOSURE_WORDS, photoMax: VIRAL_PHOTO_MAX,
  };
}

// ── 의뢰 · 지시서 꼴 ─────────────────────────────────────────────────

export type KeywordFrom = 'marketer' | 'customer' | 'proposed';
export interface ViralBrief {
  brand: string;
  industry: ViralIndustry;
  subject: { kind: 'product' | 'event'; name: string; intro: string; link: string };
  event: { benefit: string; period: string };
  goal: string;
  audience: string;
  works: Array<{ type: string; count: number }>;
  must: string[];
  avoid: string[];
  /** confirmed = 제안 키워드를 마케터가 확인함(제안만 뜻이 있음) */
  keywords: Array<{ word: string; from: KeywordFrom; confirmed: boolean }>;
  schedule: { recruitBy: string; postFrom: string; postTo: string; reportBy: string };
  disclosure: string;
}
export interface ViralOrder {
  overview: string;
  /** 의뢰 works 차례 그대로 · 종류마다 하나 */
  guides: Array<{ type: string; text: string }>;
  notes: string;
  ask: string;
}
export interface ViralWhy { overview: string; guides: Array<{ type: string; why: string }>; notes: string; ask: string }
export interface ViralFlag { field: string; code: string; text: string }

const str = (v: unknown, cap: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, cap * 4) : '');
const strList = (v: unknown, cap: number, max: number) => (Array.isArray(v) ? v.slice(0, max * 2).map((x) => str(x, cap)).filter(Boolean) : []);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const dateOf = (v: unknown) => { const s = str(v, 10); return DATE_RE.test(s) ? s : ''; };

/** 의뢰 읽기 — 꼴만 맞춤(넘친 길이 · 빈칸 = checkViralOrder 가 칸 표시) · 값을 지어내지 않음 */
export function readViralBrief(raw: any): ViralBrief {
  const L = VIRAL_BRIEF_LIMITS;
  const ind = str(raw?.industry, 20);
  return {
    brand: str(raw?.brand, L.brand),
    industry: (Object.prototype.hasOwnProperty.call(VIRAL_INDUSTRIES, ind) ? ind : 'etc') as ViralIndustry,
    subject: {
      kind: raw?.subject?.kind === 'event' ? 'event' : 'product',
      name: str(raw?.subject?.name, L.subjectName),
      intro: str(raw?.subject?.intro, L.subjectIntro),
      link: str(raw?.subject?.link, L.subjectLink),
    },
    event: { benefit: str(raw?.event?.benefit, L.benefit), period: str(raw?.event?.period, L.period) },
    goal: str(raw?.goal, L.goal),
    audience: str(raw?.audience, L.audience),
    works: (Array.isArray(raw?.works) ? raw.works : []).slice(0, L.worksMax * 2).map((w: any) => ({ type: str(w?.type, 30), count: Math.trunc(Number(w?.count)) || 0 })),
    must: strList(raw?.must, L.phrase, L.phrasesMax),
    avoid: strList(raw?.avoid, L.phrase, L.phrasesMax),
    keywords: (Array.isArray(raw?.keywords) ? raw.keywords : []).slice(0, L.keywordsMax * 2).map((k: any) => ({
      word: str(k?.word, L.keyword),
      from: (['marketer', 'customer', 'proposed'].includes(k?.from) ? k.from : 'proposed') as KeywordFrom,
      confirmed: k?.confirmed === true,
    })).filter((k: { word: string }) => k.word),
    schedule: { recruitBy: dateOf(raw?.schedule?.recruitBy), postFrom: dateOf(raw?.schedule?.postFrom), postTo: dateOf(raw?.schedule?.postTo), reportBy: dateOf(raw?.schedule?.reportBy) },
    disclosure: str(raw?.disclosure, L.disclosure),
  };
}

/** 지시서 읽기 — 가이드 = 의뢰 works 차례 · 종류마다 하나(의뢰에 없는 종류 = 버림) */
export function readViralOrder(raw: any, brief: ViralBrief): ViralOrder {
  const L = VIRAL_ORDER_LIMITS;
  const given = new Map<string, string>();
  for (const g of Array.isArray(raw?.guides) ? raw.guides : []) {
    const t = str(g?.type, 30);
    if (t && !given.has(t)) given.set(t, str(g?.text, L.guide));
  }
  const types = [...new Set(brief.works.map((w) => w.type))];
  return {
    overview: str(raw?.overview, L.overview),
    guides: types.map((type) => ({ type, text: given.get(type) ?? '' })),
    notes: str(raw?.notes, L.notes),
    ask: str(raw?.ask, L.ask),
  };
}

// ── 판정(A-4 · 한 곳) ──────────────────────────────────────────────────

/** 근거 글 = 마케터가 확인한 의뢰 값 전부(사람 값 · 제품 소개 · 수량 · 꼭 넣을 말) + 고른 작업의 가이드 뼈대(서버 상수 · 사진 수 · 글 분량 숫자를 AI 가 옮겨 써도 새 숫자가 아님) */
export function viralGroundOf(brief: ViralBrief): string {
  return [
    brief.brand, brief.subject.name, brief.subject.intro, brief.subject.link, brief.event.benefit, brief.event.period, brief.goal, brief.audience,
    ...brief.works.map((w) => `${VIRAL_WORK_TYPES[w.type as ViralWorkType]?.label ?? w.type} ${w.count}건`),
    ...[...new Set(brief.works.map((w) => w.type))].map((t) => VIRAL_WORK_TYPES[t as ViralWorkType]?.guide ?? ''),
    ...brief.must, ...brief.avoid, ...brief.keywords.map((k) => k.word),
    brief.schedule.recruitBy, brief.schedule.postFrom, brief.schedule.postTo, brief.schedule.reportBy, brief.disclosure,
  ].filter(Boolean).join('\n');
}

/**
 * 지시서 판정 — 꼴(길이 · 필수 · 종류 · 링크) · 받지 않는 작업 · 대가 표기 · 지어낸 혜택 · 새 숫자 · 근거 없는 효능 · 확인 안 한 제안 키워드 · 일정 차례 · 지난 날짜.
 *   걸린 칸 하나라도 = PDF 잠금(viralPdfFor) · 자동으로 고치지 않는다.
 */
export function checkViralOrder(order: ViralOrder, brief: ViralBrief, now: Date = new Date()): ViralFlag[] {
  const flags: ViralFlag[] = [];
  const add = (field: string, code: string, text: string) => flags.push({ field, code, text });
  const B = VIRAL_BRIEF_LIMITS;
  const O = VIRAL_ORDER_LIMITS;
  const len = (s: string) => Array.from(s).length;
  const need = (field: string, v: string, label: string) => { if (!v) add(field, 'REQUIRED', `${label}을(를) 채워 주세요.`); };
  const cap = (field: string, v: string, max: number, label: string) => { if (len(v) > max) add(field, 'TOO_LONG', `${label}은(는) ${max}자까지예요.`); };

  // 꼴 · 필수(의뢰)
  need('brief.brand', brief.brand, '브랜드'); cap('brief.brand', brief.brand, B.brand, '브랜드');
  need('brief.subject.name', brief.subject.name, '대상 이름'); cap('brief.subject.name', brief.subject.name, B.subjectName, '대상 이름');
  need('brief.subject.intro', brief.subject.intro, '한 줄 소개'); cap('brief.subject.intro', brief.subject.intro, B.subjectIntro, '한 줄 소개');
  if (brief.subject.link) {
    cap('brief.subject.link', brief.subject.link, B.subjectLink, '링크');
    let https = false;
    try { https = new URL(brief.subject.link).protocol === 'https:'; } catch { /* 꼴 밖 */ }
    if (!https) add('brief.subject.link', 'BAD_LINK', '링크는 https 주소만 넣을 수 있어요.');
  }
  cap('brief.event.benefit', brief.event.benefit, B.benefit, '혜택');
  cap('brief.event.period', brief.event.period, B.period, '기간');
  need('brief.goal', brief.goal, '목적'); cap('brief.goal', brief.goal, B.goal, '목적');
  need('brief.audience', brief.audience, '대상 고객'); cap('brief.audience', brief.audience, B.audience, '대상 고객');
  if (brief.works.length < B.worksMin) add('brief.works', 'REQUIRED', '작업을 하나 이상 골라 주세요.');
  if (brief.works.length > B.worksMax) add('brief.works', 'TOO_MANY', `작업은 ${B.worksMax}개까지예요.`);
  const seen = new Set<string>();
  brief.works.forEach((w, i) => {
    if (!WORK_KEYS.includes(w.type as ViralWorkType)) add(`brief.works.${i}`, 'REFUSED_WORK', '받지 않는 작업이에요. 작업 종류 다섯 가운데에서 골라 주세요.');
    else if (seen.has(w.type)) add(`brief.works.${i}`, 'DUPLICATE', '같은 작업 종류가 두 번 있어요.');
    seen.add(w.type);
    if (!(w.count >= B.countMin && w.count <= B.countMax)) add(`brief.works.${i}`, 'BAD_COUNT', `수량은 ${B.countMin}에서 ${B.countMax} 사이로 넣어 주세요.`);
  });
  if (brief.must.length > B.phrasesMax) add('brief.must', 'TOO_MANY', `꼭 넣을 말은 ${B.phrasesMax}개까지예요.`);
  if (brief.avoid.length > B.phrasesMax) add('brief.avoid', 'TOO_MANY', `금지 표현은 ${B.phrasesMax}개까지예요.`);
  brief.must.forEach((m, i) => cap(`brief.must.${i}`, m, B.phrase, '꼭 넣을 말'));
  brief.avoid.forEach((m, i) => cap(`brief.avoid.${i}`, m, B.phrase, '금지 표현'));
  if (brief.keywords.length > B.keywordsMax) add('brief.keywords', 'TOO_MANY', `키워드는 ${B.keywordsMax}개까지예요.`);
  brief.keywords.forEach((k, i) => {
    cap(`brief.keywords.${i}`, k.word, B.keyword, '키워드');
    if (k.from === 'proposed' && !k.confirmed) add(`brief.keywords.${i}`, 'KEYWORD_UNCONFIRMED', '제안 키워드는 확인해야 지시서에 들어가요. 확인하거나 지워 주세요.');
  });

  // 대가 표기(필수 + 낱말)
  need('brief.disclosure', brief.disclosure, '대가 표기 문구'); cap('brief.disclosure', brief.disclosure, B.disclosure, '대가 표기 문구');
  if (brief.disclosure && !VIRAL_DISCLOSURE_WORDS.some((w) => brief.disclosure.includes(w))) {
    add('brief.disclosure', 'DISCLOSURE_WEAK', `대가 표기 문구에 ${VIRAL_DISCLOSURE_WORDS.join(', ')} 가운데 한 낱말이 있어야 해요.`);
  }

  // 일정(필수 · 차례 · 지난 날짜 = 한국 시각 오늘 앞)
  const sch = brief.schedule;
  const steps: Array<[keyof typeof sch, string]> = [['recruitBy', '모집 마감'], ['postFrom', '게시 시작'], ['postTo', '게시 끝'], ['reportBy', '결과 보고일']];
  const today = kstDateStr(now);
  for (const [k, label] of steps) {
    if (!sch[k]) add(`brief.schedule.${k}`, 'REQUIRED', `${label}을 넣어 주세요.`);
    else if (sch[k] < today) add(`brief.schedule.${k}`, 'PAST_DATE', `${label}이 이미 지난 날짜예요.`);
  }
  for (let i = 1; i < steps.length; i++) {
    const [a, la] = steps[i - 1];
    const [b, lb] = steps[i];
    if (sch[a] && sch[b] && sch[a] > sch[b]) add(`brief.schedule.${b}`, 'SCHEDULE_ORDER', `${lb}은 ${la}보다 앞설 수 없어요.`);
  }

  // 지시서 글 칸(필수 · 길이)
  need('order.overview', order.overview, '의뢰 개요'); cap('order.overview', order.overview, O.overview, '의뢰 개요');
  order.guides.forEach((g, i) => {
    need(`order.guides.${i}`, g.text, `${VIRAL_WORK_TYPES[g.type as ViralWorkType]?.label ?? g.type} 가이드`);
    cap(`order.guides.${i}`, g.text, O.guide, '작업별 가이드');
  });
  cap('order.notes', order.notes, O.notes, '꼭 넣을 말 정리');
  need('order.ask', order.ask, '업체 확인 요청'); cap('order.ask', order.ask, O.ask, '업체 확인 요청');

  // 받지 않는 작업 = 의뢰 · 지시서 글 칸(금지 표현 칸은 빼는 말을 적는 칸이라 대상 아님)
  const texts: Array<[string, string]> = [
    ['brief.subject.name', brief.subject.name], ['brief.subject.intro', brief.subject.intro], ['brief.goal', brief.goal], ['brief.audience', brief.audience],
    ['brief.disclosure', brief.disclosure],
    ...brief.must.map((m, i): [string, string] => [`brief.must.${i}`, m]),
    ...brief.keywords.map((k, i): [string, string] => [`brief.keywords.${i}`, k.word]),
    ['order.overview', order.overview], ...order.guides.map((g, i): [string, string] => [`order.guides.${i}`, g.text]),
    ['order.notes', order.notes], ['order.ask', order.ask],
  ];
  for (const [field, t] of texts) {
    const hit = VIRAL_REFUSED_PATTERNS.find((p) => p.re.test(t));
    if (hit) add(field, 'REFUSED_WORK', `받지 않는 작업이에요(${hit.label}). 대가를 밝힌 체험단처럼 바꿔 주세요.`);
  }

  // 지어낸 혜택 · 새 숫자 · 근거 없는 효능(대상 = AI 글 칸 · 근거 = 의뢰 값)
  const ground = viralGroundOf(brief);
  const aiTexts: Array<[string, string]> = [['order.overview', order.overview], ...order.guides.map((g, i): [string, string] => [`order.guides.${i}`, g.text]), ['order.notes', order.notes], ['order.ask', order.ask]];
  for (const [field, t] of aiTexts) for (const f of viralInventedIn(t, ground, now)) add(field, f.code, f.text);
  return flags;
}

/** AI 글 한 칸의 지어낸 혜택 · 새 숫자 · 근거 없는 효능(근거 = 의뢰 값) — 지시서 칸 판정과 작성 이유 거름이 같은 함수 */
export function viralInventedIn(t: string, ground: string, now: Date): Array<{ code: string; text: string }> {
  const out: Array<{ code: string; text: string }> = [];
  if (!t) return out;
  const inv = findInventedBenefits(t, ground);
  if (inv.length) out.push({ code: 'INVENTED_BENEFIT', text: `의뢰에 없는 혜택이 있어요(${inv.slice(0, 3).join(', ')}).` });
  const nums = findNewNumbers(t, ground, now);
  if (nums.length) out.push({ code: 'NEW_NUMBER', text: `의뢰에 없는 숫자가 있어요(${nums.slice(0, 3).join(', ')}).` });
  if (claimsInventedEfficacy(t, ground)) out.push({ code: 'EFFICACY', text: '의뢰에 없는 효능 표현이 있어요.' });
  return out;
}

// ── 짜기(A-2) ───────────────────────────────────────────────────────────

export const VIRAL_PLAN_SYSTEM = `너는 외주 바이럴 업체에 줄 작업지시서의 글 칸을 쓰는 사람이다. 업체가 되묻지 않게 무엇을, 누구에게, 몇 건, 무엇을 꼭 담고 무엇을 빼는지, 언제까지, 어떻게 보고하는지가 분명해야 한다.
[쓰는 칸] 의뢰 개요(overview · 대상, 한 줄 소개, 목적, 대상 고객을 한 단락으로), 작업별 가이드(guides · 의뢰의 작업 종류마다 하나 · 아래 뼈대의 항목을 빠짐없이), 꼭 넣을 말과 금지 표현 정리(notes), 업체 확인 요청 한 줄(ask · 견적, 일정 가능 여부, 진행 담당을 회신해 달라는 말).
[쓰지 않는 칸] 혜택, 기간, 일정 날짜, 수량, 대가 표기 문구, 키워드, 링크는 서버가 의뢰 값으로 채운다. 이 칸의 값을 새로 정하거나 바꾸지 않는다.
[대가 표기] 모든 작업은 대가를 받았다는 표기를 넣는다. 표기를 빼거나 숨기라는 말, 일반 후기처럼 보이게 하라는 말, 자문자답, 리뷰 수나 별점이나 순위를 꾸미라는 말은 쓰지 않는다.
[사실] 자료(JSON)에 있는 것만 사실로 쓴다. 자료에 없는 혜택, 숫자, 날짜, 효능을 지어내지 않는다. 노출 수나 매출 같은 성과를 약속하지 않는다.
${EFFICACY_PROMPT_RULES}
[글] 업체에게 보내는 존댓말 문장. 줄표와 가운뎃점을 쓰지 않는다. 이모지를 쓰지 않는다.
[칸마다 이유] why 에 칸마다 왜 이렇게 썼는지 한 줄(근거는 의뢰 칸 이름으로 시작).
[답] JSON 하나만: {"overview":"","guides":[{"type":"","text":""}],"notes":"","ask":"","why":{"overview":"","guides":[{"type":"","why":""}],"notes":"","ask":""}}`;

function jsonOf(textOut: unknown): any {
  const t = String(textOut ?? '').replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

export type ViralPlanOut = { ok: true; order: ViralOrder; why: ViralWhy; flags: ViralFlag[] } | { ok: false; code: 'VIRAL_PLAN_FAILED'; message: string };

/** 지시서 짜기 — 글 AI 한 번(원천 viral-order-plan · 단가표 미등록 = 0크레딧 · 캐시 0) → 꼴 → 판정 · 자동 다시 쓰기 0 · 꼴 깨짐 = 실패 */
export async function planViralOrder(brief: ViralBrief, opts: { companyId: string; userId?: string | null }, call: typeof callAIWithFallback = callAIWithFallback): Promise<ViralPlanOut> {
  const fail: ViralPlanOut = { ok: false, code: 'VIRAL_PLAN_FAILED', message: '지시서를 짜지 못했어요. 다시 눌러 주세요.' };
  const types = [...new Set(brief.works.map((w) => w.type))].filter((t): t is ViralWorkType => WORK_KEYS.includes(t as ViralWorkType));
  if (!types.length) return fail;
  const material = {
    업종: VIRAL_INDUSTRIES[brief.industry], 브랜드: brief.brand, 대상: brief.subject.kind === 'event' ? '행사' : '제품', 이름: brief.subject.name, 소개: brief.subject.intro,
    혜택: brief.event.benefit || null, 기간: brief.event.period || null, 목적: brief.goal, 대상고객: brief.audience,
    작업: brief.works.map((w) => ({ 종류: w.type, 이름: VIRAL_WORK_TYPES[w.type as ViralWorkType]?.label ?? w.type, 수량: w.count })),
    가이드뼈대: Object.fromEntries(types.map((t) => [t, VIRAL_WORK_TYPES[t].guide])),
    꼭넣을말: brief.must, 금지표현: brief.avoid, 키워드: brief.keywords.map((k) => k.word),
  };
  let out: string;
  try {
    out = await call({ system: VIRAL_PLAN_SYSTEM, userMessage: `자료(JSON):\n${JSON.stringify(material)}`, maxTokens: 3000, temperature: 0.4, companyId: opts.companyId, userId: opts.userId ?? undefined, source: 'viral-order-plan', noCache: true });
  } catch {
    return fail;
  }
  const raw = jsonOf(out);
  if (!raw || typeof raw.overview !== 'string' || !Array.isArray(raw.guides) || typeof raw.ask !== 'string') return fail;
  const order = readViralOrder(raw, brief);
  if (!order.overview || order.guides.some((g) => !g.text)) return fail;
  const W = VIRAL_ORDER_LIMITS.why;
  // 작성 이유도 고객 화면에 보인다 → 지시서 칸과 같은 판정(viralInventedIn)에 걸리면 그 줄은 비운다
  const ground = viralGroundOf(brief);
  const now = new Date();
  const whyOf = (v: unknown): string => { const t = str(v, W).slice(0, W); return viralInventedIn(t, ground, now).length ? '' : t; };
  const whyGuides = new Map<string, string>();
  for (const g of Array.isArray(raw?.why?.guides) ? raw.why.guides : []) { const t = str(g?.type, 30); if (t && !whyGuides.has(t)) whyGuides.set(t, whyOf(g?.why)); }
  const why: ViralWhy = {
    overview: whyOf(raw?.why?.overview),
    guides: order.guides.map((g) => ({ type: g.type, why: whyGuides.get(g.type) ?? '' })),
    notes: whyOf(raw?.why?.notes),
    ask: whyOf(raw?.why?.ask),
  };
  return { ok: true, order, why, flags: checkViralOrder(order, brief) };
}

// ── HTML 꼴 · PDF(B-1 · B-2) ────────────────────────────────────────────

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const lines = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

/** 글꼴 = 저장소에 이미 있는 Pretendard(OFL) 파일 하나를 data URL 로(네트워크 0) · 없으면 시스템 글꼴 */
const FONT_CANDIDATES = [
  path.resolve(__dirname, '../../assets/fonts/PretendardVariable.woff2'),
  path.resolve(__dirname, '../../../frontend/public/diagnosis-examples/assets/fonts/PretendardVariable.woff2'),
];
let fontCache: string | null | undefined;
export function viralFontDataUrl(): string | null {
  if (fontCache !== undefined) return fontCache;
  const hit = FONT_CANDIDATES.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
  fontCache = hit ? `data:font/woff2;base64,${fs.readFileSync(hit).toString('base64')}` : null;
  return fontCache;
}

export interface ViralPdfMeta { orderNo: string; brand: string; marketerName: string; issuedAt: string; replyTo: string | null }
export interface ViralPhoto { mime: string; base64: string }

/** 지시서 HTML(A4 세로 · 흰 바탕 · 검정 글 · 주황 하나 · 글은 모두 이스케이프 · 차례 = VIRAL_ORDER_SECTIONS) */
export function viralOrderHtml(order: ViralOrder, brief: ViralBrief, meta: ViralPdfMeta, photos: ViralPhoto[], fontDataUrl: string | null = null): string {
  const title = (key: string) => {
    const s = VIRAL_ORDER_SECTIONS.find((x) => x.key === key)!;
    return `<h2><span class="n">${s.n}</span>${esc(s.title)}</h2>`;
  };
  const label = (t: string) => VIRAL_WORK_TYPES[t as ViralWorkType]?.label.replace(/ · /g, ', ') ?? t;
  const kwShown = brief.keywords.filter((k) => k.from !== 'proposed' || k.confirmed);
  const body: Record<string, string> = {
    head: `<table class="kv">
<tr><th>지시서 번호</th><td class="mono">${esc(meta.orderNo)}</td><th>발행일</th><td>${esc(meta.issuedAt)}</td></tr>
<tr><th>브랜드</th><td>${esc(meta.brand)}</td><th>담당</th><td>${esc(meta.marketerName || '한줄로 담당 마케터')}</td></tr>
${meta.replyTo ? `<tr><th>회신 주소</th><td colspan="3">${esc(meta.replyTo)}</td></tr>` : ''}
</table>
${meta.replyTo ? '<p class="note">이 메일에 회신해 주세요. 제목의 번호를 지우지 말아 주세요.</p>' : '<p class="note">회신은 이 지시서를 보낸 담당자에게 해 주세요.</p>'}`,
    overview: `<table class="kv">
<tr><th>대상</th><td>${brief.subject.kind === 'event' ? '행사' : '제품'} ${esc(brief.subject.name)}</td></tr>
<tr><th>한 줄 소개</th><td>${lines(brief.subject.intro)}</td></tr>
${brief.subject.link ? `<tr><th>링크</th><td class="mono">${esc(brief.subject.link)}</td></tr>` : ''}
${brief.event.benefit ? `<tr><th>혜택</th><td>${esc(brief.event.benefit)}</td></tr>` : ''}
${brief.event.period ? `<tr><th>기간</th><td>${esc(brief.event.period)}</td></tr>` : ''}
<tr><th>목적</th><td>${esc(brief.goal)}</td></tr>
<tr><th>대상 고객</th><td>${esc(brief.audience)}</td></tr>
</table>
<p>${lines(order.overview)}</p>`,
    works: `<table class="grid"><tr><th>작업 종류</th><th>수량</th></tr>${brief.works.map((w) => `<tr><td>${esc(label(w.type))}</td><td>${esc(w.count)}건</td></tr>`).join('')}</table>`,
    guides: order.guides.map((g) => `<div class="card"><h3>${esc(label(g.type))}</h3><p>${lines(g.text)}</p></div>`).join(''),
    notes: `${brief.must.length ? `<p><b>꼭 넣을 말</b> ${brief.must.map(esc).join(', ')}</p>` : ''}${brief.avoid.length ? `<p><b>금지 표현</b> ${brief.avoid.map(esc).join(', ')}</p>` : ''}${order.notes ? `<p>${lines(order.notes)}</p>` : ''}${!brief.must.length && !brief.avoid.length && !order.notes ? '<p class="muted">따로 정한 말이 없어요.</p>' : ''}`,
    keywords: kwShown.length ? `<p>${kwShown.map((k) => `<span class="chip">${esc(k.word)}</span>`).join(' ')}</p>` : '<p class="muted">따로 정한 키워드가 없어요.</p>',
    disclosure: `<div class="box"><p class="big">${esc(brief.disclosure)}</p></div>
<table class="grid"><tr><th>작업 종류</th><th>넣는 자리</th></tr>${[...new Set(brief.works.map((w) => w.type))].map((t) => `<tr><td>${esc(label(t))}</td><td>${esc(VIRAL_WORK_TYPES[t as ViralWorkType]?.spot ?? '글 첫머리')}</td></tr>`).join('')}</table>
<p class="note">대가 표기는 법에 따른 의무예요. 문구를 지우거나 줄이지 말아 주세요.</p>`,
    schedule: `<table class="grid"><tr><th>모집 마감</th><th>게시 기간</th><th>결과 보고일</th></tr><tr><td>${esc(brief.schedule.recruitBy)}</td><td>${esc(brief.schedule.postFrom)} 부터 ${esc(brief.schedule.postTo)} 까지</td><td>${esc(brief.schedule.reportBy)}</td></tr></table>`,
    report: `<ul>${VIRAL_REPORT_RULES.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`,
    ask: `<p>${lines(order.ask)}</p><p class="note">견적, 일정 가능 여부, 진행 담당을 회신해 주세요.</p>`,
    refused: `<ul>${VIRAL_REFUSED_WORKS.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`,
    photos: photos.length ? `<div class="photos">${photos.map((p) => `<img src="data:${esc(p.mime)};base64,${p.base64.replace(/[^A-Za-z0-9+/=]/g, '')}" alt="">`).join('')}</div>` : '',
  };
  const sections = VIRAL_ORDER_SECTIONS.filter((s) => s.key !== 'photos' || photos.length).map((s) => `<section>${title(s.key)}${body[s.key]}</section>`).join('\n');
  const face = fontDataUrl ? `@font-face{font-family:'Pretendard';src:url(${fontDataUrl}) format('woff2');font-weight:100 900;}` : '';
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${esc(meta.orderNo)}</title><style>
${face}
@page{size:A4;margin:16mm 14mm}
*{box-sizing:border-box}
body{margin:0;font-family:'Pretendard','Malgun Gothic','Noto Sans KR',sans-serif;color:#111;background:#fff;font-size:10.5pt;line-height:1.6;word-break:keep-all;overflow-wrap:anywhere}
header{border-bottom:2px solid #111;padding-bottom:8px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:flex-end}
header h1{font-size:19pt;margin:0;letter-spacing:-0.02em}
header .no{color:#EA580C;font-weight:700;font-size:11pt}
section{margin:0 0 14px;break-inside:avoid}
h2{font-size:12pt;margin:0 0 6px;display:flex;align-items:center;gap:8px}
h2 .n{display:inline-flex;width:20px;height:20px;border-radius:999px;background:#EA580C;color:#fff;font-size:9pt;align-items:center;justify-content:center}
h3{font-size:10.5pt;margin:0 0 4px}
p{margin:4px 0}
table{width:100%;border-collapse:collapse;margin:4px 0}
th,td{border:1px solid #D4D4D4;padding:5px 8px;text-align:left;vertical-align:top}
th{background:#F5F5F5;font-weight:600;width:110px}
.grid th{width:auto}
.card{border:1px solid #D4D4D4;border-radius:8px;padding:8px 10px;margin:6px 0;break-inside:avoid}
.box{border:2px solid #EA580C;border-radius:8px;padding:8px 12px;margin:4px 0}
.big{font-size:12pt;font-weight:700}
.note{color:#525252;font-size:9.5pt}
.muted{color:#737373}
.mono{font-variant-numeric:tabular-nums}
.chip{display:inline-block;border:1px solid #D4D4D4;border-radius:999px;padding:1px 10px;margin:2px 2px 2px 0}
ul{margin:4px 0;padding-left:18px}
.photos{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.photos img{width:100%;height:150px;object-fit:cover;border-radius:8px;border:1px solid #E5E5E5}
footer{margin-top:16px;color:#737373;font-size:8.5pt;text-align:right}
</style></head><body>
<header><h1>바이럴 작업지시서</h1><div class="no">${esc(meta.orderNo)}</div></header>
${sections}
<footer>한줄로 바이럴</footer>
</body></html>`;
}

/**
 * PDF 자리(동시 둘 · 기다림 넷까지 · 한 장마다 크롬을 띄우고 닫음 · 상주 0) — 기다림 + 크롬 시작 + 만들기 전체 = 30초.
 *   자리를 얻은 뒤에 HTML(사진 data URL)을 만든다 · 줄이 차거나 기다리다 기한이 지나면 'busy'(줄에서 빠짐).
 *   끝난 자리는 기다리던 요청에 바로 넘긴다(그 사이 새 요청이 끼어들어 셋이 되지 않게).
 *   hold(약속) = 응답은 먼저 돌려주고 자리는 그 약속(크롬 정리)이 끝날 때까지 붙든다.
 */
const PDF_TIMEOUT_MS = 30_000;
const PDF_SLOTS = 2;
const PDF_WAIT_MAX = 4;
let pdfRunning = 0;
const pdfWaiters: Array<() => void> = [];
export async function withPdfSlot<T>(fn: (msLeft: number, hold: (p: Promise<unknown>) => void) => Promise<T>, budgetMs: number = PDF_TIMEOUT_MS): Promise<T | 'busy'> {
  const deadline = Date.now() + budgetMs;
  if (pdfRunning >= PDF_SLOTS) {
    if (pdfWaiters.length >= PDF_WAIT_MAX) return 'busy';
    const got = await new Promise<boolean>((resolve) => {
      const take = () => { clearTimeout(timer); resolve(true); };
      const timer = setTimeout(() => { const i = pdfWaiters.indexOf(take); if (i >= 0) pdfWaiters.splice(i, 1); resolve(false); }, budgetMs);
      pdfWaiters.push(take);
    });
    if (!got) return 'busy';
  } else {
    pdfRunning++;
  }
  const held: Promise<unknown>[] = [];
  try { return await fn(Math.max(1, deadline - Date.now()), (p) => { held.push(p); }); } finally {
    void Promise.allSettled(held).then(() => { const next = pdfWaiters.shift(); if (next) next(); else pdfRunning--; });
  }
}

/** 크롬이 열어도 되는 주소 = data: 만(글꼴 · 사진 = data URL · 그 밖 = 막음) */
export const viralPdfAllowedUrl = (url: string): boolean => url.startsWith('data:');

/**
 * 크롬 한 번 = 우리가 띄운 자식 프로세스(손잡이를 늘 쥔다 · puppeteer 는 연결만) · 임시 프로필 · 주소(DevTools ws)는 크롬이 stderr 에 알리는 줄에서 읽는다.
 *   인자 = puppeteer 기본 인자(launch 와 같음 · 샌드박스 켬) + 아래 목록 · 크롬 경로 = 서버 크롬(resolveChrome) 없으면 puppeteer 기본.
 *   close = 크롬 무리를 죽이고 무리가 다 사라진 뒤 프로필을 지우는 약속 · 시작 실패 · 기한 넘김 · 정상 끝이 모두 이 길(자리 = 이 약속까지 붙든다).
 *     리눅스(운영) = 크롬이 이끄는 프로세스 무리(detached = 무리 번호 = 본체 pid) · 본체가 먼저 끝났어도 무리에 SIGKILL · 무리에 남은 프로세스가 없을 때(kill 0 = ESRCH)까지 기다림
 *     윈도(개발 PC) = taskkill /T /F(비동기) 뒤 본체 exit
 */
const VIRAL_CHROME_ARGS = ['--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio', '--lang=ko-KR'];
const WIN = process.platform === 'win32';
const groupAlive = (pid: number): boolean => { try { process.kill(-pid, 0); return true; } catch (e: any) { return e?.code === 'EPERM'; } };
export async function startChrome(): Promise<{ browser: (ms: number) => Promise<any>; close: () => Promise<void> }> {
  const puppeteer = (await import('puppeteer')).default as any;
  const exe = resolveChrome() ?? (await puppeteer.executablePath({ browser: 'chrome', headless: true }));
  const args: string[] = await puppeteer.defaultArgs({ browser: 'chrome', headless: true, args: VIRAL_CHROME_ARGS });
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'viral-pdf-'));
  const dropDir = () => fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  // 프로필을 만든 뒤의 시작 실패는 이 함수가 정리한다(spawn 동기 예외 = 프로필 · stderr 못 엶 = close 전부 · 그다음 원래 오류)
  let proc: ReturnType<typeof spawn>;
  try {
    proc = spawn(exe, [`--user-data-dir=${dir}`, '--remote-debugging-port=0', ...args], { detached: !WIN, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  } catch (e) {
    await dropDir();
    throw e;
  }
  const exited = new Promise<void>((resolve) => { proc.once('exit', () => resolve()); proc.on('error', () => { if (!proc.pid) resolve(); }); });
  // 서버 프로세스가 끝나면 크롬도 함께(재시작 뒤 남지 않게 · launch 때 puppeteer 가 하던 일 · exit 처리기 = 동기만)
  const killNow = () => {
    if (!proc.pid) return;
    try { if (WIN) execFileSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(-proc.pid, 'SIGKILL'); } catch { /* 이미 없음 */ }
  };
  process.once('exit', killNow);
  const close = async () => {
    const pid = proc.pid;
    if (pid && WIN) {
      if (proc.exitCode === null && proc.signalCode === null) await new Promise<void>((r) => execFile('taskkill', ['/pid', String(pid), '/T', '/F'], (e) => { if (e) proc.kill(); r(); }));
    } else if (pid) {
      try { process.kill(-pid, 'SIGKILL'); } catch { /* 무리에 남은 프로세스 없음 */ }
    }
    await exited;
    if (pid && !WIN) while (groupAlive(pid)) await new Promise((r) => setTimeout(r, 50));
    process.off('exit', killNow);
    await dropDir();
  };
  let lines: readline.Interface;
  try {
    lines = readline.createInterface({ input: proc.stderr! });   // 끝까지 읽는다(stderr 가 차서 크롬이 멈추지 않게)
  } catch (e) {
    await close();
    throw e;
  }
  const endpoint = (ms: number) => new Promise<string>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('크롬 시작 시간 초과')), ms);
    lines.on('line', (l) => { const m = /^DevTools listening on (ws:\/\/\S+)/.exec(l); if (m) { clearTimeout(t); resolve(m[1]); } });
    void exited.then(() => { clearTimeout(t); reject(new Error('크롬이 시작하다 끝났어요')); });
  });
  return { browser: async (ms) => puppeteer.connect({ browserWSEndpoint: await endpoint(ms) }), close };
}

/** HTML → PDF(헤드리스 크롬 page.pdf · A4 · 배경 인쇄 · 이 함수에 들어온 때부터 timeoutMs 상한 = 크롬 시작 준비 포함) · 막은 바깥 요청 수를 함께 돌려줌 · 자리 = 부르는 쪽(withPdfSlot) · 크롬 정리는 hold 로 넘김(응답은 기한에 끝남) */
export async function renderViralOrderPdf(html: string, timeoutMs: number = PDF_TIMEOUT_MS, hold: (p: Promise<unknown>) => void = () => undefined): Promise<{ pdf: Buffer; blocked: number }> {
    const deadline = Date.now() + timeoutMs;
    const left = () => Math.max(1, deadline - Date.now());
    const starting = startChrome();
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const work = (async () => {
        const browser = await (await starting).browser(left());
        const page = await browser.newPage();
        let blocked = 0;
        await page.setRequestInterception(true);
        page.on('request', (req: any) => { if (viralPdfAllowedUrl(req.url())) req.continue(); else { blocked++; req.abort(); } });
        await page.setContent(html, { waitUntil: 'load', timeout: left() });
        await page.evaluate(() => (globalThis as any).document.fonts.ready);
        const out = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
        return { pdf: Buffer.from(out), blocked };
      })();
      return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('PDF 만들기 시간 초과')), left()); })]);
    } finally {
      if (timer) clearTimeout(timer);
      // 기한이 크롬 시작 준비 · 시작 중에 지나도 뜬 크롬은 닫는다(준비가 기한 뒤에 끝나도 그때 닫음) · 기다리지 않고 자리에 넘김(약속 = 크롬 무리가 다 끝날 때까지)
      hold(starting.then((c) => c.close(), () => undefined));
    }
}
// ── 처리 함수(고객 화면 · Team 다리가 같이 부름 · 문 = AI 존 요금제) ────────────

export interface ViralActor { companyId: string; userId: string; loginId?: string; userType?: string }
export type ViralFail = { ok: false; status: number; code: string; message: string; flags?: ViralFlag[] };

/** AI 존 요금제 문(이미지 스튜디오 · 숏츠 CF 와 같은 판정 함수 · 새 요금제 칸 0) */
async function zoneBlock(actor: ViralActor): Promise<ViralFail | null> {
  const { res, reply } = captureReply();
  if (!(await aiZonePlanBlockedFor(actor.companyId, actor, res))) return null;
  return { ok: false, status: reply.status || 403, code: String(reply.body?.code || 'PLAN_FEATURE_LOCKED'), message: String(reply.body?.error || '이 기능은 요금제 가입 후 이용할 수 있어요.') };
}

/** 짜기 처리 함수 = 문 → 의뢰 읽기 → planViralOrder */
export async function viralPlanFor(actor: ViralActor, body: any, call: typeof callAIWithFallback = callAIWithFallback): Promise<{ ok: true; order: ViralOrder; why: ViralWhy; flags: ViralFlag[] } | ViralFail> {
  const blocked = await zoneBlock(actor);
  if (blocked) return blocked;
  const brief = readViralBrief(body?.brief);
  const out = await planViralOrder(brief, { companyId: actor.companyId, userId: actor.userId }, call);
  if (!out.ok) return { ok: false, status: 400, code: out.code, message: out.message };
  return out;
}

/** 다시 판정만(AI 0 · 화면이 칸을 고칠 때) */
export function viralCheckFor(body: any): { brief: ViralBrief; order: ViralOrder; flags: ViralFlag[] } {
  const brief = readViralBrief(body?.brief);
  const order = readViralOrder(body?.order, brief);
  return { brief, order, flags: checkViralOrder(order, brief) };
}

const PHOTO_MIMES: Record<string, (b: Buffer) => boolean> = {
  'image/png': (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47,
  'image/jpeg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
};

/** 참고 사진 읽기(0 ~ 5 · 각 5MB · png · jpeg · webp · 바이트 머리로 판정) */
export function readViralPhotos(raw: unknown): ViralPhoto[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > VIRAL_PHOTO_MAX) return null;
  const out: ViralPhoto[] = [];
  for (const p of raw) {
    const mime = String((p as any)?.mime ?? '').toLowerCase();
    const b64 = typeof (p as any)?.base64 === 'string' ? (p as any).base64 : '';
    const ok = PHOTO_MIMES[mime];
    if (!ok || !b64) return null;
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length || buf.length > PHOTO_MAX_BYTES || !ok(buf)) return null;
    out.push({ mime, base64: buf.toString('base64') });
  }
  return out;
}

/**
 * PDF 처리 함수 = 문 → 의뢰 · 지시서 읽기 → checkViralOrder 다시(걸림 = 400 VIRAL_ORDER_INVALID + flags) → HTML → PDF(10MB 넘음 = 400)
 *   meta.orderNo = Team 이 정한 번호(NURI- + 파일 id 앞 8자) · 고객 화면 = 서버가 새 번호 · 회신 주소 = Team 길만 누리 메일
 */
export async function viralPdfFor(
  actor: ViralActor, body: any,
  opts: { orderNo: string; marketerName: string; replyToNuri: boolean; render?: typeof renderViralOrderPdf },
): Promise<{ ok: true; pdf: Buffer; orderNo: string } | ViralFail> {
  const blocked = await zoneBlock(actor);
  if (blocked) return blocked;
  if (!VIRAL_ORDER_NO_RE.test(opts.orderNo)) return { ok: false, status: 400, code: 'BAD_INPUT', message: '지시서 번호 꼴이 맞지 않아요.' };
  const photos = readViralPhotos(body?.photos);
  if (!photos) return { ok: false, status: 400, code: 'BAD_INPUT', message: '참고 사진은 PNG, JPG, WEBP 로 5장까지, 한 장 5MB 까지예요.' };
  const { brief, order, flags } = viralCheckFor(body);
  if (flags.length) return { ok: false, status: 400, code: 'VIRAL_ORDER_INVALID', message: '지시서에 고칠 칸이 있어요.', flags };
  const meta: ViralPdfMeta = {
    orderNo: opts.orderNo, brand: brief.brand, marketerName: opts.marketerName.slice(0, 30), issuedAt: kstDateStr(new Date()),
    replyTo: opts.replyToNuri ? nuriMailUser() || null : null,
  };
  // 자리를 얻은 뒤에 HTML(사진 data URL)을 만든다 · 기다림 포함 30초 · 줄이 차면 503
  const made = await withPdfSlot((msLeft, hold) => (opts.render ?? renderViralOrderPdf)(viralOrderHtml(order, brief, meta, photos, viralFontDataUrl()), msLeft, hold));
  if (made === 'busy') return { ok: false, status: 503, code: 'VIRAL_PDF_BUSY', message: 'PDF 를 만드는 요청이 많아요. 잠시 뒤 다시 눌러 주세요.' };
  const { pdf, blocked: outside } = made;
  if (outside) console.warn('[viral-order] PDF 바깥 요청을 막음', opts.orderNo, outside);
  if (pdf.length > VIRAL_PDF_MAX_BYTES) return { ok: false, status: 400, code: 'VIRAL_PDF_TOO_LARGE', message: '사진이 커서 PDF 가 10MB 를 넘어요. 사진을 줄여 주세요.' };
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') return { ok: false, status: 500, code: 'VIRAL_PDF_FAILED', message: 'PDF 를 만들지 못했어요. 다시 눌러 주세요.' };
  return { ok: true, pdf, orderNo: opts.orderNo };
}
