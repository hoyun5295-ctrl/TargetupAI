/**
 * planner-reasons.ts — 플래너 고객 문장 사전 (★ 2026-10-04 보강 · 설계서 §9 F4)
 *
 * 화면·통지 문자에 나가는 보류·잠금·생략 사유는 **이 사전의 문장만** 쓴다.
 * 옛 코드는 내부 오류 원문을 그대로 붙였다(`소재 제작 불가: fromEmail 필수 ... 진입 의무` · `발송 접수가 거부됐습니다: <예외 문구>`).
 * 원문은 로그에만 남긴다 — 고객에게는 "무엇이 막혔고 무엇을 하면 풀리는가"만 말한다.
 *
 * ⛔ 내부 코드명·테이블명·영문 예외 문구·모델명·줄표 금지(사용자 노출 문구). 순수 모듈(DB·AI import 0).
 */
import { INVITO_INFO } from '../config/defaults';
import { PLANNER_APPROVAL_DEADLINE_HOUR } from './planner-deadline';
import { nightRangeKo } from './send-time-util';
import { findAiFillPlaceholder } from './copy-benefit-detector';
import { OPT080_REQUIRED_TEXT } from './normalize';

/** 채널 준비 판정 코드 → 고객 문장 · 설정으로 가는 길 */
export const READINESS_REASON = {
  NO_DEFAULT_CALLBACK: { text: '기본 발신번호가 없습니다. 발신번호를 등록하고 기본으로 지정해 주세요.', path: '/manage?tab=callbacks' },
  NO_080: { text: OPT080_REQUIRED_TEXT, path: null },
  DM_PLAN: { text: '모바일 DM은 지금 요금제에서 제공되지 않습니다.', path: null },
  EMAIL_PLAN: { text: '메일은 유료 요금제에서 열립니다.', path: null },
  NO_EMAIL_CUSTOMERS: { text: '이메일이 등록된 고객이 없습니다. 고객 데이터에 이메일이 있어야 보낼 수 있습니다.', path: null },
  SMTP_NOT_CONFIGURED: { text: '회사 메일이 연결되지 않아 메일은 고를 수 없어요.', path: '/email-campaigns' },
  AUTO_BUILD_OFF: { text: '재료로 완성본을 만드는 기능이 아직 열리지 않았습니다.', path: null },
  NOT_IN_PHASE1: { text: '이 채널은 아직 플래너에서 고를 수 없습니다.', path: null },
  CHECK_FAILED: { text: '채널 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.', path: null },
} as const;

export type ReadinessCode = keyof typeof READINESS_REASON;

/**
 * 발송 접수 거부 코드(direct-send 계열) → 고객 문장. 사전에 없는 코드는 일반 문장으로 접는다(원문 노출 0).
 * 코드 원천 = direct-send-spec·spam-block(값이 바뀌면 일반 문장으로 떨어질 뿐 원문이 새지 않는다).
 */
const SEND_REJECT_REASON: Record<string, string> = {
  INSUFFICIENT_BALANCE: '발송 잔액이 부족합니다. 충전 후 [다시 시작]을 눌러 주세요.',
  NIGHT_AD_RESTRICTED: `광고 문자는 ${nightRangeKo()}에는 보낼 수 없습니다.`,   // ★ 1025 #62 서버 발송 창 값
  LINK_PLACEHOLDER_UNEDITED: '문안에 채워지지 않은 링크 자리가 있습니다.',
  BENEFIT_PLACEHOLDER_UNEDITED: '문안에 채워지지 않은 혜택 자리가 있습니다.',
  SPAM_BLOCKED: '문안에 발송이 제한된 표현이 있어 접수되지 않았습니다.',
  NOT_ACCEPTED: '일시적인 문제로 발송이 접수되지 않았습니다. 잠시 뒤 [다시 시작]을 눌러 주세요.',   // 캠페인을 만들기 전의 DB 오류 등(C225)
  LINE_GROUP_NOT_SET: `발송 라인이 정해지지 않아 보낼 수 없습니다. ${INVITO_INFO.phone}로 연락해 주세요.`,
};

export function sendRejectReason(code: string | null | undefined, message?: string | null): string {
  const c = String(code || '');
  // ★ 2026-10-24 세 채널 구조체크 ② — 이 코드는 혜택 자리만이 아니라 AI 가 남긴 채울 자리 전부다(효능을 뺀 「[상품 소개: …]」 등).
  //   관문 문장(fillPlaceholderError)이 인용한 자리 글자가 혜택 자리가 아니면 그 글자로 말한다.
  // ★ 2026-11-22 C160 S2 — 없는 변수 문장은 우리 판정 함수(unknownVarMessage)가 만든 고정 꼴 · 어느 이름인지까지 그대로 말한다
  if (c === 'UNKNOWN_VARIABLE' && message) return String(message);
  if (c === 'BENEFIT_PLACEHOLDER_UNEDITED') {
    const found = findAiFillPlaceholder(String(message || ''));
    if (found && !found.startsWith('[혜택')) return `문안에 직접 채울 자리(${found})가 남아 있습니다.`;
  }
  return SEND_REJECT_REASON[c] || '발송 접수가 거부되었습니다. 발송 설정을 확인한 뒤 [다시 시작]을 눌러 주세요.';
}

/** 실행 · 대조 · 승인에서 쓰는 고정 문장 */
export const PLANNER_REASON = {
  sendUnknown: '발송 여부를 확인하지 못했습니다. 발송 내역 확인이 필요합니다.',
  sendFailed: '발송 접수에 실패했습니다. 발송 내역을 확인한 뒤 [다시 시작]을 눌러 주세요.',
  // ★ 2026-10-25 원장 #47 — 보내기 전 실패가 상한(3번)에 닿아 멈춤
  preSendFailed: '보내기 전 준비를 세 번 하지 못해 멈췄습니다. 잠시 뒤 [다시 시작]을 눌러 주세요.',
  cancelledMonth: '월간 대행이 취소돼 발송하지 않았습니다.',
  cancelledEvent: '행사가 취소돼 발송하지 않았습니다.',
  notApproved: '예정일까지 승인되지 않아 보내지 않았습니다.',
  missed: '예정일이 지나 보내지 않았습니다.',
  materialsMissing: '모바일 DM·메일 재료가 없어 완성본을 만들지 못했습니다.',
  copyFailed: '문자 문안을 준비하지 못했습니다. 잠시 후 다시 준비합니다.',
  // ★ 2026-11-01 B1-4 — 통신사는 보냈는데 검사폰 확인이 늦음 · 같은 글 검사가 아직 진행 중(실패 아님 · 같은 검사를 이어 본다)
  copyChecking: '문자 문안 스팸 검사 결과를 확인하고 있습니다. 확인되면 이어서 준비합니다.',
  spamFailed: '문자 문안이 스팸 검사를 통과하지 못했습니다. 새 문안을 확인해 주세요.',
  changedAfterApproval: '승인한 뒤 내용이 바뀌어 보내지 않았습니다. 바뀐 내용을 다시 확인해 주세요.',
  pairHeld: '같은 날 함께 나갈 문자와 모바일 DM 중 하나가 확인되지 않아 둘 다 보내지 않았습니다.',
  scopeBlocked: '행사를 만든 계정의 담당 매장 범위가 정해지지 않아 대상을 정할 수 없습니다. 관리자에게 매장 범위 지정을 요청해 주세요.',
  audienceZero: '발송 대상이 0명이라 이번 발송을 건너뛰었습니다.',
  /** ★ 2026-10-18 상품 구매자 대상 — 저장한 구매 기록의 들어오는 곳(자사몰/매장 원장)이 지금과 다르다(키가 달라 0명이 되는 대신 멈춘다) */
  /** ★ 2026-10-18 받는 사람 저장값을 읽을 수 없다(깨진 값 · 기능 닫힘) — 전체로 넓히지 않고 멈춘다 */
  audienceInvalid: '받는 사람 설정을 확인하지 못해 보내지 않았습니다. 행사의 받는 사람을 다시 골라 주세요.',
  emailZero: '메일을 받을 수 있는 고객이 0명이라 이번 발송을 건너뛰었습니다.',
  dmUnavailable: '모바일 DM 주소가 열리지 않는 상태라 보내지 않았습니다. 발행 상태를 확인해 주세요.',
  stalled: '진행이 오래 멈춰 자동 진행을 중단했습니다. 확인 후 [다시 시작]을 눌러 주세요.',
  creditShort: '크레딧이 부족해 보류했습니다. 충전 후 [다시 시작]을 눌러 주세요.',
  companyInfo: '회사 정보를 확인하지 못해 보류했습니다.',
  notInPhase1: '인앱 메시지·알림톡은 지금 플래너에서 보내지 않아 생략했습니다.',
  emailPartial: '메일 발송이 중간에 멈췄습니다. [다시 시작]을 누르면 아직 받지 못한 고객에게만 보냅니다.',
  // ★ 2026-10-18 쌍 재확인(설계서 docs/2026-10-18-planner-v2-design.md §3-2)
  recheckSpam: '이 날 문자가 스팸 검사에 막혀 다시 확인을 기다립니다. 새 문안으로 보내기 · 직접 고치기 · 미루기 · 건너뛰기 중에서 정해 주세요.',
  recheckDeferred: '미룬 날의 새 문안을 확인하고 보내기를 정해 주세요.',
  recheckMissed: '다시 확인되지 않아 보내지 않았습니다.',
  recheckPastDeadline: `마감(${PLANNER_APPROVAL_DEADLINE_HOUR}시) 뒤 검사에 막혀 이 날 발송을 건너뛰었습니다.`,   // ★ 1025 #62 서버 마감 값
  recheckSkipped: '담당자가 이 날 발송을 건너뛰기로 했습니다.',
  spamCheckDown: '스팸 검사를 마치지 못해 오늘 발송을 보류했습니다. [다시 시작]을 누르면 다시 검사합니다.',   // ★ 2026-11-22 C158 — 원인을 단정하지 않는다
  // ★ 2026-11-06 C109 E9 — 검사 입구 글자 반려(장애 아님 · 다시 검사로 안 풀린다 · 위치는 plannerCharsReason)
  unsupportedChars: '문자로 보낼 수 없는 글자가 있어 오늘 발송을 보류했습니다. 문안에서 그 글자를 빼 주세요.',
} as const;

/**
 * ★ 2026-11-06 C109 E9 — 글자 반려 사유(위치 포함 · P4 · places = spamRejectionPlaces 결과 · 그 글자는 넣지 않는다).
 *   send = 발송 당일 · 승인 뒤 검사(칸 잠금) · prepare = 사전 준비 · 고친 글 검사(문안 칸 사유)
 */
export function plannerCharsReason(places: string, when: 'send' | 'prepare'): string {
  const head = when === 'send' ? '문자로 보낼 수 없는 글자가 있어 오늘 발송을 보류했습니다' : '문자로 보낼 수 없는 글자가 있어 문안을 준비하지 못했습니다';
  const tail = when === 'send' ? '문안에서 그 글자를 빼 주세요.' : '혜택 문구나 문안에서 그 글자를 빼 주세요.';
  return places ? `${head}: ${places}. ${tail}` : `${head}. ${tail}`;
}

/**
 * ★ 2026-11-22 C159 — 접수 거절 반려 사유(why = 사유 · 차단된 주소 등 · 그 글은 고객 문안의 내용이 아니라 사유 표의 문장).
 *   글자 반려와 가르는 판정은 planner-copy 의 plannerRejectedReason(이 사전은 순수 모듈이라 검사 모듈을 불러오지 않는다).
 */
export function plannerSendRejectedReason(why: string, when: 'send' | 'prepare'): string {
  return when === 'send'
    ? `검사 문자를 보내지 못해 오늘 발송을 보류했습니다: ${why}. 문안을 고쳐 주세요.`
    : `검사 문자를 보내지 못해 문안을 준비하지 못했습니다: ${why}. 혜택 문구나 문안을 고쳐 주세요.`;
}
