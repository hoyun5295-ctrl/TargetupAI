/**
 * 비토엔진이 고객사 담당자에게 보내는 접속 안내 문자(★ 2026-12-24 C208 · 설계서 docs/2026-12-24-bito-six-tickets-design.md E)
 *
 * 부르는 쪽 = 비토 관리 API services/agent-disconnect-sms.js(Agent 접속 끊김 · 재접속 · 시험 문자) · 입구 = routes/bito-sync.ts /notice(전용 토큰 + 출발지).
 * 누구에게 언제 보낼지는 비토가 정한다. 여기는 꼴만 보고 한 통을 싣는다.
 *   싣기 = sendPlatformNotice(발신 1800-8125 · LMS) · 회사 칸 'bito-notice' = 고객 청구 밖(문자 비용 우리 부담).
 *   글 머리 「[인비토] 」 = 이 문으로 다른 글이 나가지 않게.
 */
import { isMobileNumber } from './sender-line-limit';
import { sendPlatformNotice } from './sms-notice';

export const BITO_NOTICE_PREFIX = '[인비토] ';
export const BITO_NOTICE_TITLE = '비토 Agent 접속 안내';
export const BITO_NOTICE_MAX_CHARS = 1000;

/** (순수) 몸통 검사 · 틀린 꼴 = null(400) */
export function parseBitoNotice(body: any): { phone: string; text: string } | null {
  const { phone, text } = body ?? {};
  if (typeof phone !== 'string' || !/^01\d{8,9}$/.test(phone) || !isMobileNumber(phone)) return null;
  if (typeof text !== 'string' || !text.startsWith(BITO_NOTICE_PREFIX) || text.length > BITO_NOTICE_MAX_CHARS) return null;
  return { phone, text };
}

/** 한 통 싣기 · 실린 건수가 0 이면 던진다(라우트 500 · 비토가 다음 회차에 다시 정한다) */
export async function sendBitoNotice(notice: { phone: string; text: string }): Promise<void> {
  const inserted = await sendPlatformNotice([{ to: notice.phone, text: notice.text, title: BITO_NOTICE_TITLE, companyId: 'bito-notice' }]);
  if (inserted < 1) throw new Error('비토 접속 안내 문자 적재 0건');
}
