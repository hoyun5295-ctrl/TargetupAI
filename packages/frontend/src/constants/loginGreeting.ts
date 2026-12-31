/**
 * 로그인 화면 연말 · 신년 인사 창 기간 (★2026-12-31 Harold 「오늘밤 12시에 1월1일 되면서 내려가고 신년 인사 팝업 올라가도록」)
 *
 * 연말 = 배포한 때부터 12월 31일 밤 12시까지 · 신년 = 1월 1일 0시부터 1월 8일(금) 밤 12시까지. 다시 배포하지 않아도 시각에 바뀐다.
 * 끝나면 인사 창 자리에 약관 · 인증 안내 창(`LoginPolicyNoticeModal`)이 돌아온다.
 * 쓰는 곳 = 로그인 화면(`LoginPage`) · 인사 창(`LoginGreetingModal`).
 */
import { kstTodayStr } from '../utils/formatDate';

export type LoginGreeting = 'end' | 'new';

const NEW_YEAR_AT_MS = new Date('2027-01-01T00:00:00+09:00').getTime();
const GREETING_END_AT_MS = new Date('2027-01-09T00:00:00+09:00').getTime();

/** 그 시각에 띄울 인사(연말 end · 신년 new · 기간이 지나면 null) */
export function loginGreetingAt(now: number = Date.now()): LoginGreeting | null {
  if (now < NEW_YEAR_AT_MS) return 'end';
  return now < GREETING_END_AT_MS ? 'new' : null;
}

/** 숨김 값 = 인사 종류 + 한국 날짜 — 연말 인사를 숨겨도 신년 인사는 뜬다 */
const HIDE_KEY = 'loginGreetingHiddenOn';

export function isLoginGreetingHiddenToday(kind: LoginGreeting): boolean {
  try {
    return localStorage.getItem(HIDE_KEY) === `${kind} ${kstTodayStr()}`;
  } catch {
    return false;
  }
}

export function hideLoginGreetingToday(kind: LoginGreeting): void {
  try {
    localStorage.setItem(HIDE_KEY, `${kind} ${kstTodayStr()}`);
  } catch {
    /* 저장이 막힌 브라우저에서는 다음 방문에 다시 뜬다 */
  }
}
