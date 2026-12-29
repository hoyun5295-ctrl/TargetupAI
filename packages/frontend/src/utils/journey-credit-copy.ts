/**
 * journey-credit-copy.ts — 여정 크레딧 고객 문장 한 벌(★ 2026-10-20 여정 V.3 §5-3)
 *
 * 켜기 창 · 작업 화면 · 다시 켜기 · 지도 요약이 이 문장만 쓴다(같은 사실을 화면마다 다르게 말하지 않게).
 * ⛔ 숫자는 서버 응답(지도 costs · 상세 activation_cost)에서 받는다. 여기서 단가를 적지 않는다.
 * ⛔ 줄표 · 모델명 · 내부어 0.
 */
import { formatKstMonthDayTime } from './formatDate';

export const creditFirstActivation = (activate: number) => `여정 하나를 처음 켤 때 ${activate.toLocaleString('ko-KR')}크레딧, 한 번뿐이에요.`;

export const CREDIT_EDIT_FREE = '고치기 · 멈췄다 다시 켜기는 0크레딧이에요.';

/** 켜기 창의 실행 크레딧 안내(★ 2026-12-29 C218 · max = 한 달 최대 · 단가 생성 파일의 값) */
export const creditOperation = (operation: number, max: number) =>
  `문자를 보내는 날에는 하루 ${operation.toLocaleString('ko-KR')}크레딧, 이 여정 하나에 한 달 최대 ${max.toLocaleString('ko-KR')}크레딧이에요.`;

/** 요금제 내림 예상의 셈 근거(신청 화면 · 관리자 승인 화면 · ★ 1229 C218 — 하나마다 한 달 최대까지만 세므로 「실제」라고 적지 않는다) */
export const forecastBasisText = (basis: string, max: number) =>
  `(지난 30일 기준 · 하나에 최대 ${max.toLocaleString('ko-KR')}${basis === 'measured' ? '' : ' · 켠 지 30일이 안 된 여정은 최대로 셈'})`;

export const CREDIT_RUN_OUT = '이번 달 크레딧이 모자라면 켜 둔 여정이 멈춰요. 여정을 많이 돌리시면 요금제를 올려 주세요.';

/**
 * 다시 켜기 한 단계 한 줄(§6-7) — 서버 다시 켜기 보정과 같은 사실(★ 2026-11-02 설계서 3-5 ② · 멈춘 이유 종류 = 서버 pauseReasonView 가 준 값):
 *   사람이 멈춤 = 멈춘 동안 생긴 일은 받지 않는다 · 시스템이 멈춤 = 멈춘 동안 들어온 가입 · 구매도 받는다(도착 72시간 안 · 서버 구매 시작 나이 규칙).
 */
export const resumeLine = (operation: number, max: number, pauseKind?: string | null) =>
  `다시 켜면 문자를 보낸 날마다 ${operation.toLocaleString('ko-KR')}크레딧, 한 달 최대 ${max.toLocaleString('ko-KR')}크레딧이에요. `
  + (pauseKind && pauseKind !== 'manual'
    ? '멈춘 동안 들어온 가입 · 구매도 이어서 받아요(들어온 지 3일 안의 것).'
    : '멈춘 동안 생긴 가입 · 구매는 받지 않아요.');

export const RESUME_CREDIT_SHORT = '크레딧을 채우기 전에 켜면 다시 멈춰요.';

// ───────────── ★ 2026-12-16 C189 다시 켤 때 보낼 때(설계서 docs/2026-12-16-journey-resume-timing-design.md §5-4 · 숫자 = 서버 답만) ─────────────
/** 미리보기 GET · 켜기 409 resumeChoice 꼴(서버 journey-resume ResumeChoice) */
export interface ResumeChoiceView { choice: boolean; overdue: number; staleEnd: number; eventWait: number; firstSendAt: string | null }
/** 켜기 답 resume(서버 resumeAnswer) */
export interface ResumeAnswerView { timing: 'now' | 'scheduled'; kept: number; firstSendAt: string | null; olderFailed: number }

/** 창 안내 문장(경우마다 · 서버가 준 수만) — choice = 두 단추 경우 · 아니면 단발(날짜 기준 · 한 번 보내기) 안내 */
export function resumeChoiceLines(v: ResumeChoiceView, startKind: string | null | undefined): string[] {
  const out: string[] = [];
  if (v.choice && v.overdue > 0) {
    out.push(`멈춘 동안 예정 시각이 지난 고객이 ${v.overdue.toLocaleString('ko-KR')}명 있어요.`);
    out.push('지금 보내면 다음 단계도 오늘 이 시각부터 이어서 세요. 정한 시각에 보내면 처음 정한 시각을 그대로 지켜요.');
  } else if (startKind === 'date_anchor') {
    if (v.staleEnd > 0) out.push(`날짜를 정한 여정이라 지난 날짜 고객 ${v.staleEnd.toLocaleString('ko-KR')}명은 보내지 않고 끝내요.`);
    if (v.overdue > 0) out.push(`오늘 예정 시각이 지난 고객 ${v.overdue.toLocaleString('ko-KR')}명은 지금 보내요.`);
  } else if (startKind === 'one_shot' && v.overdue > 0) {
    out.push(`한 번 보내는 여정이라 예정 시각이 지난 고객 ${v.overdue.toLocaleString('ko-KR')}명은 지금 보내요.`);
  }
  if (v.eventWait > 0) {
    out.push(`행동을 기다리는 단계의 고객 ${v.eventWait.toLocaleString('ko-KR')}명은 어느 쪽을 눌러도 같아요. 켜면 행동을 기다리다가 행동했거나 기다리는 기간이 끝나면 다음 단계로 넘어가요.`);
  }
  return out;
}

/** 두 단추를 띄울 경우인가(고를 것이 있다) */
export const resumeNeedsChoice = (v: ResumeChoiceView | null | undefined): boolean => !!v && v.choice && v.overdue > 0;

export const RESUME_NOW_LABEL = '지금 보내기';
/** 정한 시각 단추 글자(첫 문자 시각을 정확히 알 때만 날짜) */
export const resumeScheduledLabel = (firstSendAt: string | null): string =>
  firstSendAt ? `${formatKstMonthDayTime(firstSendAt)}부터 정한 시각에 보내기` : '정한 시각에 이어 가기';

/** 켠 뒤 알림(서버 답 resume = 실제 값) · 정한 시각으로 옮긴 것이 없으면 null(부르는 쪽 지금 문장 그대로) */
export function resumeDoneLine(r: ResumeAnswerView | null | undefined): string | null {
  if (!r || r.timing !== 'scheduled' || r.kept <= 0) return null;
  return r.firstSendAt
    ? `다시 켰어요. 예정 시각이 지난 고객은 ${formatKstMonthDayTime(r.firstSendAt)}부터 정한 시각에 보내요.`
    : '다시 켰어요. 예정 시각이 지난 고객은 정한 시각에 이어 가요.';
}

/** 옛 판 실패 덧붙임 */
export const resumeOlderFailedLine = (n: number): string | null => (n > 0 ? `함께 켜는 옛 판 ${n.toLocaleString('ko-KR')}개는 다시 켜지 못했어요.` : null);
/** ★ 구현 1R #6 하나씩 켜기 알림 끝에 옛 판 실패를 덧붙인다(묶음 줄과 같은 문장 · 서버 답 resume.olderFailed) */
export const withOlderFailedLine = (line: string, r: ResumeAnswerView | null | undefined): string => {
  const older = resumeOlderFailedLine(Number(r?.olderFailed) || 0);
  return older ? `${line} ${older}` : line;
};

/** 켜기 전 점검 결과 줄(RESUME_TIMING_REQUIRED) */
export const resumeHeldLine = (overdue: number): string => `멈춘 동안 예정 시각이 지난 고객이 ${overdue.toLocaleString('ko-KR')}명 있어 켜지 않았어요.`;

/** 초안 켜기 창이 그 답을 받았을 때(두 단추는 다시 켜기 창 한 곳) */
export const RESUME_CHOOSE_FROM_LIST = '멈춘 동안 예정 시각이 지난 고객이 있어요. 목록에서 다시 켜기를 눌러 보낼 때를 골라 주세요.';
