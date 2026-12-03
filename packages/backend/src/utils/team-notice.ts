/**
 * Team 한줄로 안내 문자 CT(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-5 D5 · §25-6 · §20-4)
 *
 * 다리 문 POST /internal/team-bridge/v1/notice 의 판정 · 적재 한 곳 — 다른 입구에서 Team 문자 적재 0.
 *   받는 쪽 = staff(직원 알림 · Team 이 지금 부르는 꼴 = audience 없음) · member(고객사 팀원 알림) · invite(초대 · LMS) · urgent(긴급 직원 연락)
 *   꼴 = invite → LMS('L') · 제목 고정 「[Team 한줄로] 초대」 · 본문 1,000바이트 안 · 주소 = 초대 주소 하나
 *        그 밖 → SMS('S') · 글 머리 「[Team 한줄로] 」 · 90바이트 안(넘으면 400 · 자르지 않음) · 주소 = Team 호스트 둘(경로 0)만
 *   상한 = 번호당 분당 3 · 번호당 하루 20 · 전체 하루 1,000(team_notice_sends · 하루 = 한국 날짜) · urgent = 번호 상한을 넘겨 받음(전체 상한 안)
 *   적재 = insertNoticeSms(인증 라인 · 발신 = 플랫폼 대표번호 · 행 꼴 = charge-approve-link 와 같은 열한 칸 · 회사 칸 = 'team-notice' = 회사 차감 · 청구 집계 밖)
 * 키를 아는 쪽이 할 수 있는 최악 = Team 호스트로 가는 「[Team 한줄로]」 문자(번호 · 전체 상한 안 · 설계서 §25-6).
 */
import { createHash } from 'crypto';
import { pool } from '../config/database';
import { insertNoticeSms } from './sms-notice';
import { getPlatformNoticeCallback } from './sms-queue';
import { eucKrByteLength, SMS_MAX_BYTES } from './message-byte';
import { cleanSmsTextAll } from './message-sanitizer';

export const TEAM_NOTICE_AUDIENCES = ['staff', 'member', 'invite', 'urgent'] as const;
export type TeamNoticeAudience = (typeof TEAM_NOTICE_AUDIENCES)[number];
export const TEAM_NOTICE_PREFIX = '[Team 한줄로] ';
export const TEAM_INVITE_TITLE = '[Team 한줄로] 초대';
export const TEAM_INVITE_MAX_BYTES = 1000;
export const TEAM_NOTICE_LIMITS = { perPhoneMinute: 3, perPhoneDay: 20, totalDay: 1000 } as const;

/** 초대 주소(토큰 = base64url 43자) — 초대 문자에 정확히 하나 · 앞뒤가 주소 글자가 아닌 온전한 주소만 */
const INVITE_LINK_RE = /(?<![A-Za-z0-9.@/:-])team\.hanjul\.ai\/join#t=[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/g;
/** Team 호스트(경로 · 물음 · 조각 0) — 앞뒤가 주소 글자가 아닌 자리만 */
const TEAM_HOST_RE = /(?<![A-Za-z0-9.-])team\.(?:hanjul\.ai|hanjullo\.com)(?![A-Za-z0-9./#?:_-])/g;
/** 허용 주소를 걷어 낸 뒤 남은 주소 꼴(점으로 이은 도메인 · 스킴) */
const ANY_LINK_RE = /[A-Za-z0-9-]\.[A-Za-z]{2,}|:\/\//;

export interface TeamNoticeInput { phone: string; text: string; audience: TeamNoticeAudience; type: 'S' | 'L'; title: string }

/**
 * 몸 꼴 판정(순수) — 맞으면 적재할 값 · 틀리면 고객 문장(400).
 * 판정 대상 = 적재 CT 가 실제로 큐에 넣는 글(cleanSmsTextAll 정리본 · insertNoticeSms 와 같은 함수) — 원문에서 끊긴 주소가 정리 뒤 이어지는 틈 0.
 */
export function checkTeamNotice(raw: unknown): TeamNoticeInput | { error: string } {
  const b = (raw ?? {}) as Record<string, unknown>;
  const audience = (b.audience === undefined || b.audience === null ? 'staff' : b.audience) as TeamNoticeAudience;
  if (!TEAM_NOTICE_AUDIENCES.includes(audience)) return { error: '받는 쪽 꼴이 맞지 않아요.' };
  if (typeof b.phone !== 'string' || !/^01[016789][0-9]{7,8}$/.test(b.phone)) return { error: '휴대폰 번호 꼴이 맞지 않아요.' };
  if (typeof b.text !== 'string') return { error: '보낼 글이 비었어요.' };
  const text = cleanSmsTextAll(b.text);
  if (!text.trim()) return { error: '보낼 글이 비었어요.' };
  let rest = text;
  if (audience === 'invite') {
    if (eucKrByteLength(text) > TEAM_INVITE_MAX_BYTES) return { error: `초대 문자는 ${TEAM_INVITE_MAX_BYTES}바이트까지예요.` };
    if ((text.match(INVITE_LINK_RE) ?? []).length !== 1) return { error: '초대 문자에는 초대 주소가 하나 있어야 해요.' };
    rest = rest.replace(INVITE_LINK_RE, ' ');
  } else {
    if (!text.startsWith(TEAM_NOTICE_PREFIX)) return { error: `글은 「${TEAM_NOTICE_PREFIX.trim()}」로 시작해야 해요.` };
    if (eucKrByteLength(text) > SMS_MAX_BYTES) return { error: `문자는 ${SMS_MAX_BYTES}바이트까지예요.` };
  }
  if (ANY_LINK_RE.test(rest.replace(TEAM_HOST_RE, ' '))) return { error: 'Team 주소 밖의 주소는 실을 수 없어요.' };
  return audience === 'invite'
    ? { phone: b.phone, text, audience, type: 'L', title: TEAM_INVITE_TITLE }
    : { phone: b.phone, text, audience, type: 'S', title: '' };
}

export type TeamNoticeReply =
  | { status: 200; body: { inserted: number } }
  | { status: 429; body: { error: 'RATE_LIMITED'; limit: 'minute' | 'day'; message: string } }
  | { status: 400; body: { error: 'BAD_INPUT'; message: string } };

const phoneHash = (phone: string) => createHash('sha256').update(phone).digest('hex');

/**
 * 판정 → 상한 셈 · 기록(커밋) → 적재. 셈과 기록 = 한 트랜잭션 · 전체 잠금 하나(동시 요청 둘이 같은 셈을 보고 둘 다 지나가지 않게).
 *   기록이 적재보다 먼저 = 큐에 들어간 문자는 언제나 셈에 있다(적재 뒤 PG 실패로 셈이 빠지는 틈 0) · 적재가 실패한 요청도 셈에 남는다(상한 쪽으로 보수).
 *   잠금 · 트랜잭션은 셈 · 기록만 쥔다(적재 CT 의 표 조회 · MySQL 은 잠금 밖) = 잠금을 쥔 채 같은 풀의 연결을 또 빌리지 않는다.
 *   시각 = 잠금을 얻은 뒤 clock_timestamp() 하나(분 창 · 한국 날짜 · 기록 시각 모두 같은 값 = 자정 넘어 잠금을 얻은 요청은 새 날로 셈).
 *   적재 0건 = 던진다(라우트 500 · Team 이 다음 차례에 다시 = Team 문자 일꾼의 「적어도 한 번」 정책) · 90일 지난 줄은 여기서 함께 지운다(따로 일꾼 0).
 * ponytail: 전역 잠금 하나 — Team 안내 문자는 하루 1,000통 상한이라 겹침이 드물다 · 늘어나면 번호별 잠금으로
 */
export async function sendTeamNotice(raw: unknown): Promise<TeamNoticeReply> {
  const v = checkTeamNotice(raw);
  if ('error' in v) return { status: 400, body: { error: 'BAD_INPUT', message: v.error } };
  const hash = phoneHash(v.phone);
  const limited = (limit: 'minute' | 'day'): TeamNoticeReply => ({ status: 429, body: { error: 'RATE_LIMITED', limit, message: limit === 'day' ? '오늘 보낼 수 있는 안내 문자를 다 썼어요.' : '잠시 뒤 다시 보내요.' } });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('team-notice'))`);
    const at = (await client.query(`SELECT clock_timestamp() AS at`)).rows[0].at as Date;
    await client.query(`DELETE FROM team_notice_sends WHERE created_at < $1::timestamptz - interval '90 days'`, [at]);
    const c = (await client.query(
      `WITH d AS (SELECT (date_trunc('day', $2::timestamptz AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul') AS day_start)
       SELECT count(*) FILTER (WHERE s.phone_hash = $1 AND s.created_at > $2::timestamptz - interval '1 minute')::int AS minute_n,
              count(*) FILTER (WHERE s.phone_hash = $1 AND s.created_at >= d.day_start)::int AS phone_day_n,
              count(*) FILTER (WHERE s.created_at >= d.day_start)::int AS total_day_n
         FROM team_notice_sends s, d
        WHERE s.created_at >= least(d.day_start, $2::timestamptz - interval '1 minute')`,
      [hash, at],
    )).rows[0];
    let stop: 'minute' | 'day' | null = c.total_day_n >= TEAM_NOTICE_LIMITS.totalDay ? 'day' : null;
    if (!stop && v.audience !== 'urgent') {
      stop = c.phone_day_n >= TEAM_NOTICE_LIMITS.perPhoneDay ? 'day' : c.minute_n >= TEAM_NOTICE_LIMITS.perPhoneMinute ? 'minute' : null;
    }
    if (stop) { await client.query('ROLLBACK'); return limited(stop); }
    await client.query(`INSERT INTO team_notice_sends (audience, phone_hash, created_at) VALUES ($1, $2, $3)`, [v.audience, hash, at]);
    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* release 가 파기 */ }
    throw err;
  } finally {
    client.release();
  }
  const inserted = await insertNoticeSms([[v.phone, getPlatformNoticeCallback(), v.text, v.type, v.title, null, '', 'team-notice', '', '', '']], true);
  if (inserted < 1) throw new Error('Team 안내 문자 적재 0건');
  return { status: 200, body: { inserted } };
}
