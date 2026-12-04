/**
 * sms-notice.ts — 한줄로가 보내는 문자 CT(★ 2026-11-06 C109 D6 안내 적재 CT · ★ 2026-12-04 C176 발신번호 CT · 뿌리 R121)
 *
 * 담당자 안내 · 운영 경보 · 결과 안내 · 승인 통보 · 인증번호 · 임시 비밀번호처럼 **한줄로가 보내는 문자**는 전부 이 파일을 지난다.
 *   발신번호 = platformSmsCallback() 한 곳(한줄로 대표번호 1800-8125). 입구에 발신번호 칸이 없다 — 부르는 쪽이 고를 수 없다.
 *   왜(C176 · 1204 이새 접수): 옛 입구(insertNoticeSms)는 발신번호를 행 칸으로 받아 부르는 쪽이 고객 번호(발신프로필 관리자 번호 →
 *     승인 발신번호 최신 → 알림 수신자) · 캠페인 발신번호 · 수신자 본인 번호를 넣었다 → 알림톡 반려 안내가 고객 매장 번호로 나갔고,
 *     수신자 본인 번호로 나간 경보는 번호도용차단 가입자에게 닿지 않았다. env 도 다섯 곳이 따로 읽었다(넷은 없으면 throw).
 *   인비토 = 특수유형 부가통신사업자라 대표번호는 별도 회신번호 등록 없이 발신 가능(Harold 확인 2026-07-09).
 *   본문 · 제목 = cleanSmsTextAll 로 정리한 뒤 적재(C109 D6 · 안내 문장에 고객 문안 · 반려 사유가 끼어 들어간다).
 *   표 = 이 CT 안에서 고른다(인증 라인 기본 · 테스트 라인 = 운영 경보 · 인증번호 · 임시 비밀번호).
 *   boundedMs = 상한 있는 MySQL 연결(여정 안내 셋) — 표 조회 · 정리를 끝낸 **뒤에** 연결을 받는다(C109 Codex 구현 1R #4).
 * ⛔ 고객 발송(회사 · 사용자 라인 · 고객 발신번호)은 이 CT 를 타지 않는다 — campaigns · auto-campaign 본발송 · direct-send-processor ·
 *   insertTestSmsQueue 길(테스트 · 스팸 테스트 = 고객 문안 · 고객 번호 · 계정 청구)은 그대로.
 * 파일을 sms-queue 와 나눈 이유: 적재 배관(sms-queue)을 흉내 내는 시험이 이 CT 를 진짜로 돌리고 그 안의 적재 호출을 그대로 관찰한다.
 */
import { getAuthSmsTable, getTestSmsTables, bulkInsertSmsQueue, type SpamBlockContext } from './sms-queue';
import { withBoundedMysql, mysqlQuery } from '../config/database';
import { cleanSmsTextAll } from './message-sanitizer';

/** 한줄로가 보내는 문자의 발신번호 — 유일 출처. env SYSTEM_SMS_CALLBACK(숫자만) · 없으면 18008125 */
export function platformSmsCallback(): string {
  return (process.env.SYSTEM_SMS_CALLBACK || '18008125').replace(/\D/g, '') || '18008125';
}

/** 한줄로 안내 한 건 — 발신번호 칸이 없다 */
export interface PlatformNotice {
  to: string;
  text: string;
  title: string;
  /** 기본 'L'(LMS) */
  type?: 'S' | 'L' | 'M';
  /** app_etc1(기본 '') */
  tag?: string;
  /** app_etc2(기본 '') — 지금 값 그대로 넘긴다(회사 · 'charge-approve' · 'team-notice' · 'system-alert' 등) */
  companyId?: string;
  /** file_name1~3 */
  images?: string[];
}

type SmsLine = 'auth' | 'test';
const lineTable = async (line: SmsLine): Promise<string> => (line === 'test' ? (await getTestSmsTables())[0] : getAuthSmsTable());

/** 안내 적재 — 행 call_back = platformSmsCallback() · 즉시 발송 · 반환 = 적재 건수(bulkInsertSmsQueue 그대로) */
export async function sendPlatformNotice(
  items: PlatformNotice[],
  opts?: { line?: SmsLine; ctx?: SpamBlockContext; boundedMs?: number },
): Promise<number> {
  if (items.length === 0) return 0;
  const table = await lineTable(opts?.line ?? 'auth');
  const callback = platformSmsCallback();
  const rows = items.map((n) => {
    const img = n.images || [];
    return [
      n.to, callback, cleanSmsTextAll(String(n.text ?? '')), n.type || 'L', cleanSmsTextAll(String(n.title ?? '')),
      null, n.tag ?? '', n.companyId ?? '', img[0] || '', img[1] || '', img[2] || '',
    ];
  });
  if (opts?.boundedMs != null) {
    return withBoundedMysql(opts.boundedMs, (run) => bulkInsertSmsQueue([table], rows, true, opts?.ctx, { run }));
  }
  return bulkInsertSmsQueue([table], rows, true, opts?.ctx);
}

/**
 * 짧은 문자 한 통(인증번호 · 조치 안내 · 임시 비밀번호) — 옛 원시 INSERT 넷(mfa · account-action · admin · manage-users)과 같은 7칸 문장.
 * ⛔ 식별 칸(app_etc1 · app_etc2 · bill_id)을 싣지 않는다 — 실으면 테스트 발송으로 고객사에 청구된다(mfa 규율).
 * 오류는 던진다(로그인 인증 · 조치 안내는 호출부가 실패를 알린다).
 */
export async function sendPlatformShortSms(to: string, text: string, line: SmsLine): Promise<void> {
  const table = await lineTable(line);
  await mysqlQuery(
    `INSERT INTO ${table} (dest_no, call_back, msg_contents, msg_type, sendreq_time, status_code, rsv1) VALUES (?, ?, ?, 'S', NOW(), 100, '1')`,
    [String(to).replace(/\D/g, ''), platformSmsCallback(), text],
  );
}

/** 임시 비밀번호 문자(관리 「사용자」 · 슈퍼관리자 두 화면 · 옛 두 벌) — 테스트 라인(★ D182 2026-05-19 Harold · 운영 라인 점유 0) */
export async function sendTempPasswordSms(phone: string, tempPassword: string): Promise<void> {
  await sendPlatformShortSms(phone, `[Target-UP] 임시 비밀번호: ${tempPassword}\n최초 로그인 시 비밀번호 변경이 필요합니다.`, 'test');
}
