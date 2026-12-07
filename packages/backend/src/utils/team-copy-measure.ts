/**
 * ★ 2026-12-06 CT: Team 한줄로 판 옆 점검(설계서 team-hanjullo docs/design.md §26-3 E-5 · 다리 읽기 문 /v1/copy/measure).
 *
 * 판정 새로 0 — 길(직접발송 · 타겟 · 여정 · 자동마케팅 · 반반)마다 실제 발송 길목이 부르는 CT 를 같은 인자로 부른다(길 표 = PATHS 하나).
 * 재는 것 = 판의 글 칸(본문 · 알림톡 대체 본문 · 제목 · 대체 제목)만 · 받는 사람 자료로 만드는 글은 화면 발송 길목 몫 · 저장 0 · 차감 0.
 * 칸 대응 = 본문 = 문자면 body · KAKAO 면 고른 템플릿 글(templateText) · 알림톡 대체 본문 = KAKAO 의 body · 제목 = 문자의 subject · 대체 제목 = KAKAO 의 subject.
 */
import { quickCheckOf, bannedWordsOf } from './copy-finish';
import { smsTextPlaces } from './message-sanitizer';
import { smsMinBytesIssue } from './sms-length';
import { operatorSmsOverflows } from './operator-final-copy';
import { splitBytesIssue } from './campaign-split-rules';
import { shortenedLengthPreview } from './short-url';
import { buildAdMessage, getOpt080Number, prepareFieldMappings } from './messageUtils';
import { findSendCopyIssue, journeyCopyIssue, knownSendVarNames } from './send-placeholder-gate';
import { journeyCopyContext } from './journey-message-render';
import { findInventedBenefits, findNewNumbers, claimsInventedEfficacy } from './copy-benefit-detector';
import type { BridgeUser } from './reply-capture';

export const MEASURE_PATHS = ['direct', 'target', 'journey', 'auto', 'split', 'dm', 'mail', 'sns', 'img', 'viral', 'plan'] as const;
export type MeasurePath = (typeof MEASURE_PATHS)[number];
export const MEASURE_CHANNELS = ['SMS', 'LMS', 'MMS', 'KAKAO', 'EMAIL', 'SNS', 'IMAGE', 'VIRAL', 'PLAN'] as const;
/** 메일 판(EMAIL)은 메일 길(mail)에서만 · SNS 판(SNS)은 SNS 길(sns)에서만 · 그림 판(IMAGE)은 그림 길(img)에서만 · 지시서 판(VIRAL)은 바이럴 길(viral)에서만 · ★ §26-10 안건 판(PLAN)은 안건 길(plan)에서만 · 그 길은 그 판만(문자 길목 판정에 메일 · SNS · 그림 · 지시서 글이 들어가지 않게) */
export const measurePairOk = (path: unknown, channel: unknown): boolean =>
  (path === 'mail') === (channel === 'EMAIL') && (path === 'sns') === (channel === 'SNS') && (path === 'img') === (channel === 'IMAGE') && (path === 'viral') === (channel === 'VIRAL') && (path === 'plan') === (channel === 'PLAN');
export type MeasureChannel = (typeof MEASURE_CHANNELS)[number];

export interface MeasureInput {
  path: MeasurePath;
  channel: MeasureChannel;
  isAd: boolean;
  body?: string | null;
  subject?: string | null;
  /** KAKAO = 고른 템플릿 글 */
  templateText?: string | null;
  /** 근거 글(브리프 원문 + 메모 + 확정 니즈 + 넘겨받은 사건 글) */
  ground?: string | null;
  /** 여정 = 시작 사건 */
  triggerEvent?: string | null;
  /** 읽기 숫자 = 읽기 글 · 엔진 답 글 */
  readText?: string | null;
  engineText?: string | null;
}

/** 점검 한 줄 = 항목 · 걸리면 표시 또는 잠금 · 글자 = CT 문장 그대로 · 걸린 낱말 · 숫자 */
export interface MeasureItem { key: string; level: 'show' | 'lock'; title: string; hits?: string[] }

const s = (v: unknown) => (v == null ? '' : String(v));

/** 길 표 — 실제 발송 길목(1205 grep): 직접발송 = direct-send-core.ts:305 · 타겟 = campaigns.ts:629 · 자동마케팅 · 반반 = 직접발송 코어 경유 · 여정 = journey-builder.ts:1093 */
const PATHS: Record<MeasurePath, { gate: 'send' | 'journey' | 'none'; addressBook: boolean; fallback: boolean }> = {
  direct: { gate: 'send', addressBook: true, fallback: true },
  target: { gate: 'send', addressBook: false, fallback: false },
  auto: { gate: 'send', addressBook: true, fallback: true },
  split: { gate: 'send', addressBook: true, fallback: true },
  journey: { gate: 'journey', addressBook: false, fallback: false },
  // ★ §26-4 E-5 모바일DM 판 = 문자 길이 · 발송 길목 판정 0 · 근거 대조(혜택 · 숫자 · 효능)만
  dm: { gate: 'none', addressBook: false, fallback: false },
  // ★ §26-5 E-5 메일 판 = 제목 글자 수 표시 · 근거 대조(혜택 · 숫자 · 효능)만 · 회사 메일 연결 · 채울 자리 · 링크 결함 = 지금 메일 관문(판정 새로 0)
  mail: { gate: 'none', addressBook: false, fallback: false },
  // ★ §26-6 E-5 SNS 판 = 근거 대조(혜택 · 숫자 · 효능)만 · 판정 새로 0
  sns: { gate: 'none', addressBook: false, fallback: false },
  // ★ §26-7 E-5 그림 판(의뢰서 칸 · 수정 말) = 근거 대조(혜택 · 숫자 · 효능)만 · 판정 새로 0
  img: { gate: 'none', addressBook: false, fallback: false },
  // ★ §26-9 E-5 지시서 판(의뢰 · 지시서 글 칸) = 근거 대조(혜택 · 숫자 · 효능)만 · 판정 새로 0
  viral: { gate: 'none', addressBook: false, fallback: false },
  // ★ §26-10 E-5 안건 판(마루 · 안건 글 칸) = 근거 대조(혜택 · 숫자 · 효능)만 · 판정 새로 0
  plan: { gate: 'none', addressBook: false, fallback: false },
};

export async function measureCopy(user: BridgeUser, input: MeasureInput): Promise<{ items: MeasureItem[]; locked: boolean }> {
  const kakao = input.channel === 'KAKAO';
  const main = kakao ? s(input.templateText) : s(input.body);
  const subject = kakao ? '' : s(input.subject);
  const fallbackBody = kakao ? s(input.body) : '';
  const fallbackSubject = kakao ? s(input.subject) : '';
  const ground = s(input.ground);
  const path = PATHS[input.path];
  const items: MeasureItem[] = [];

  if (path.gate !== 'none') {
  // 금지어 · 로컬 스팸 점수(출구의 즉시 검사 그 항목 · 사람 글이라 출구 표식 0 · 바이트 = 아래 길별 판정 · 채울 자리 = 길목 판정)
  const quick = quickCheckOf({ text: main, subject, channel: kakao ? 'LMS' : input.channel, isAd: input.isAd, bannedWords: await bannedWordsOf(user.companyId, 'team-measure') });
  for (const it of quick.items) if (it.key === 'banned' || it.key === 'spam') items.push({ key: it.key, level: 'show', title: it.title });
  // 발송용 문자 변환 = 문자로 나가는 글 칸(문자 = 본문 · 제목 · 알림톡 = 대체 본문 · 대체 제목)의 보낼 수 없는 글자 위치(사람 글 저장 관문 · 나가는 글 판정과 같은 CT)
  const places = smsTextPlaces(kakao
    ? [{ label: '대체 본문', text: fallbackBody }, { label: '대체 제목', text: fallbackSubject }]
    : [{ label: '본문', text: main }, { label: '제목', text: subject }]);
  if (places) items.push({ key: 'char_convert', level: 'show', title: `문자로 보낼 수 없는 글자가 있어요: ${places}` });

  // 길이 = 그 길의 판정 함수 그대로(080 = 다리 계정 · 그 길의 작성자)
  const opt080 = input.isAd ? s(await getOpt080Number(user.userId, user.companyId)) : '';
  let lenIssue: string | null = null;
  if (input.path === 'split' && (input.channel === 'SMS' || input.channel === 'LMS')) {
    lenIssue = splitBytesIssue(buildAdMessage(shortenedLengthPreview(main), input.channel, input.isAd, opt080), input.channel, '문안')?.message ?? null;
  } else if (input.channel === 'SMS') {
    if (input.path === 'auto') {
      lenIssue = operatorSmsOverflows(main, opt080) ? 'SMS 글이 (광고) 표기 · 무료수신거부 줄 · 줄인 주소까지 넣으면 90바이트를 넘어요. 줄이거나 LMS로 바꿔 주세요.' : null;
    } else {
      lenIssue = smsMinBytesIssue({ template: main, isAd: input.isAd, opt080, sanitize: true, ...(input.path === 'journey' ? { shortenUrls: true } : {}) });
    }
  }
  if (lenIssue) items.push({ key: 'bytes', level: 'show', title: lenIssue });

  // 채울 자리 · 없는 변수 = 그 길의 발송 길목 판정 그대로
  if (path.gate === 'journey') {
    const ci = journeyCopyIssue({ bodies: [main], subjects: [subject] }, await journeyCopyContext(user.companyId, input.triggerEvent ?? null, [main], false));
    if (ci) items.push({ key: 'copy_gate', level: 'lock', title: ci.message });
  } else {
    const names = Object.keys(await prepareFieldMappings(user.companyId));
    const ci = findSendCopyIssue(
      { bodies: path.fallback ? [main, fallbackBody] : [main], others: path.fallback ? [subject, fallbackSubject] : [subject] },
      knownSendVarNames(names, path.addressBook),
    );
    if (ci) items.push({ key: 'copy_gate', level: 'lock', title: ci.error });
  }
  }
  if (input.path === 'mail' && subject.trim()) items.push({ key: 'subject_length', level: 'show', title: `제목 ${Array.from(subject.trim()).length}자` });

  // 근거 대조(지어낸 혜택 · 근거에 없는 숫자 · 근거 없는 효능) = 판의 글 칸 전부
  const all = [main, subject, fallbackBody, fallbackSubject].filter((t) => t.trim()).join('\n');
  const invented = findInventedBenefits(all, ground);
  if (invented.length) items.push({ key: 'invented_benefit', level: 'lock', title: '근거에 없는 혜택이 있어요', hits: invented });
  const nums = findNewNumbers(all, ground);
  if (nums.length) items.push({ key: 'new_number', level: 'lock', title: '근거에 없는 숫자가 있어요', hits: nums });
  if (claimsInventedEfficacy(all, ground)) items.push({ key: 'efficacy', level: 'lock', title: '근거에 없는 효능 표현이 있어요' });

  // 읽기 숫자 = 읽기 글의 숫자가 엔진 답에 있는가(표시)
  if (s(input.readText).trim()) {
    const readNums = findNewNumbers(s(input.readText), s(input.engineText));
    if (readNums.length) items.push({ key: 'read_number', level: 'show', title: '엔진 결과에 없는 숫자를 읽었어요', hits: readNums });
  }
  return { items, locked: items.some((i) => i.level === 'lock') };
}
