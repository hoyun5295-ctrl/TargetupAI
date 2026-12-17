/**
 * 아침 묶음 CT — 정보성 운영 경보를 모아 하루 한 번 메일 한 통(★2026-12-17 경보 정리 A안 · 설계서 docs/2026-12-17-alert-digest-design.md §4-2)
 *
 * 넣기 = sendSystemAlert 가 등급 'digest'(alert-level.ts)인 경보를 여기 넣는다(문자 0) · 셸(보안 감시 · 비토 감시 요약)은 scripts/alert-digest-add.sh 가 같은 INSERT.
 * 보내기 = 10분 타이머 · KST 09:10 이후 · 그날 처음 한 번 · 메일만(공용 입구 OPS_ALERT_CHANNELS=mail).
 *   그날 기록 = system_alert_state 키 'digest:YYYY-MM-DD'(보낸 날 · 보낼 줄이 없던 날 둘 다 · 오후에 들어온 줄은 다음 날 아침).
 *   보낸 줄 닫기 + 그날 기록 = 한 문장(보냈는데 닫지 못해 같은 날 다시 보내는 일 0).
 *   못 보냄(입구 실패) = 줄 그대로 · 10분 뒤 다시.
 * 표 = system_alert_digest(보내기 전 줄은 dedupKey 마다 한 줄 · 같은 키 = 건수 · 마지막 시각 · 마지막 글만 바뀜 · 배포 원장 DDL).
 */
import { query } from '../config/database';
import { opsAlertInstalled, sendViaOpsAlert } from './ops-alert';
import { alertKindOf, digestPlaceOf, DIGEST_GROUP_LABEL, type DigestGroup } from './alert-level';

/** 보내기 시작 = KST 09:10(보안 감시 08:40 · 비토 감시 요약 09:00 이 들어온 뒤) */
export const DIGEST_SEND_AFTER_MIN_KST = 9 * 60 + 10;
/** 한 번에 읽는 줄 상한(넘으면 나머지는 다음 날 아침) */
export const DIGEST_MAX_ROWS = 200;
/** 메일 본문 상한(UTF-8 바이트) — 본문은 공용 입구의 인자 하나로 간다(리눅스 인자 하나 상한 128KiB) · 못 실은 줄은 보내기 전 그대로(다음 날) */
export const DIGEST_MAX_BYTES = 100_000;
/** 줄 하나의 본문 상한(글자) — 한 줄이 늘 한 통에 들어가게(20,000자 × 3바이트 < 상한) · 넘으면 끝에 생략 표시 */
export const DIGEST_BODY_MAX_CHARS = 20_000;
const DIGEST_TICK_MS = 10 * 60 * 1000;
const clipBody = (b: string): string => (b.length > DIGEST_BODY_MAX_CHARS ? `${b.slice(0, DIGEST_BODY_MAX_CHARS - 30)}\n…(본문이 길어 이하 생략)` : b);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function log(...args: any[]) { console.log('[alert-digest]', ...args); }

export type EnqueueResult = 'ok' | 'missing' | 'error';

/** 묶음에 넣는다(같은 키의 보내기 전 줄 = 한 줄로 합침) — 표 없음 = 'missing' · 그 밖 오류 = 'error'(부르는 쪽이 바로 보낸다) */
export async function enqueueDigest(i: { dedupKey: string; companyId: string | null; subject: string; body: string }): Promise<EnqueueResult> {
  try {
    await query(
      `INSERT INTO system_alert_digest (dedup_key, kind, company_id, subject, body)
            VALUES ($1, $2, $3::uuid, $4, $5)
       ON CONFLICT (dedup_key) WHERE sent_at IS NULL
       DO UPDATE SET hits = system_alert_digest.hits + 1, last_at = now(), subject = EXCLUDED.subject, body = EXCLUDED.body`,
      [
        i.dedupKey.slice(0, 300),
        alertKindOf(i.dedupKey).slice(0, 120),
        i.companyId && UUID.test(i.companyId) ? i.companyId : null,
        i.subject.slice(0, 300),
        clipBody(i.body),
      ],
    );
    return 'ok';
  } catch (err: any) {
    log(`넣기 실패(바로 보냄) — ${i.dedupKey}: ${err?.message || err}`);
    return err?.code === '42P01' ? 'missing' : 'error';
  }
}

/** KST 날짜 · 분 */
export function kstClock(now: Date): { date: string; minutes: number; month: number; day: number } {
  const k = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const y = k.getUTCFullYear();
  const m = k.getUTCMonth() + 1;
  const d = k.getUTCDate();
  return { date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, minutes: k.getUTCHours() * 60 + k.getUTCMinutes(), month: m, day: d };
}

export interface DigestRow { id: string | number; dedup_key: string; subject: string; body: string; hits: number; first_at: Date | string; last_at: Date | string }

const hm = (t: Date | string): string => {
  const k = new Date(new Date(t).getTime() + 9 * 60 * 60 * 1000);
  return `${String(k.getUTCMonth() + 1).padStart(2, '0')}-${String(k.getUTCDate()).padStart(2, '0')} ${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`;
};

/** 줄 하나 = 제목 줄 + 본문 전부(빈 줄 · 제목과 같은 줄만 뺌 · 자르지 않는다) */
function rowLines(r: DigestRow): string[] {
  const hits = Number(r.hits) || 1;
  const head = `- ${r.subject}${hits > 1 ? ` · ${hits}번` : ''} · ${hm(r.first_at)}${hits > 1 ? ` ~ ${hm(r.last_at)}` : ''}`;
  return [head, ...String(r.body || '').split('\n').map((x) => x.trim()).filter((x) => x && x !== r.subject).map((x) => `  ${x}`)];
}

/**
 * (순수) 묶음 메일 한 통 = 할 일 줄 위 · 기록만 줄 아래 · 묶음 줄 차례 = DIGEST_GROUP_LABEL.
 *   줄은 통째로만 싣는다(본문을 자르지 않음) · 바이트 상한을 넘는 줄은 싣지 않고 included 에서 빠진다(보내기 전 그대로 = 다음 날).
 *   pendingTotal = 보내기 전 줄 전체 수(안내 「나머지 N건」 = 전체 − 실은 수).
 */
export function composeDigest(rows: DigestRow[], now: Date, pendingTotal = rows.length): { subject: string; body: string; todo: number; record: number; included: DigestRow[] } {
  const order = Object.keys(DIGEST_GROUP_LABEL) as DigestGroup[];
  const placed = rows.map((r, i) => ({ r, i, place: digestPlaceOf(r.dedup_key) ?? { group: 'cleanup' as DigestGroup, todo: true } }));   // 등급표가 바뀌어 급함이 된 옛 줄 = 할 일로 보인다
  placed.sort((a, b) => Number(b.place.todo) - Number(a.place.todo) || order.indexOf(a.place.group) - order.indexOf(b.place.group) || a.i - b.i);
  const budget = DIGEST_MAX_BYTES - 4_000;   // 머리 · 묶음 제목 · 안내 줄 몫
  let used = 0;
  const kept = placed.filter((p) => {
    const n = Buffer.byteLength(rowLines(p.r).join('\n'), 'utf8') + 1;
    if (used + n > budget) return false;
    used += n;
    return true;
  });
  const lines: string[] = [];
  let todo = 0;
  let record = 0;
  for (const t of [true, false]) {
    const inT = kept.filter((p) => p.place.todo === t);
    if (inT.length === 0) continue;
    if (lines.length > 0) lines.push('');
    lines.push(t ? '■ 할 일' : '■ 기록만(따로 할 일 없음)');
    for (const g of order) {
      const items = inT.filter((p) => p.place.group === g);
      if (items.length === 0) continue;
      lines.push('', `[${DIGEST_GROUP_LABEL[g]}] ${items.length}건`);
      for (const p of items) lines.push(...rowLines(p.r));
    }
    if (t) todo = inT.length; else record = inT.length;
  }
  const leftover = Math.max(0, pendingTotal - kept.length);
  if (leftover > 0) lines.push('', `나머지 ${leftover}건은 내일 아침 메일에 이어서 싣습니다.`);
  lines.push('', '급한 일(돈 · 발송 정체 · 결제 · 백업 · 보안)은 따로 문자와 메일로 바로 갑니다. 이 메일은 하루 한 번입니다.');
  const { month, day } = kstClock(now);
  return { subject: `[한줄로 아침 알림] ${month}월 ${day}일 · 할 일 ${todo}건 · 기록 ${record}건`, body: lines.join('\n'), todo, record, included: kept.map((p) => p.r) };
}

/** 그날 기록(보낸 날 · 보낼 줄이 없던 날) */
const MARK_DAY_SQL = `INSERT INTO system_alert_state (dedup_key, last_sent_at) VALUES ($1, now())
                      ON CONFLICT (dedup_key) DO UPDATE SET last_sent_at = now()`;

let running = false;

/** 메일은 나갔는데 닫기 · 그날 기록을 못 쓴 묶음(같은 프로세스 = 다음 회차에 기록만 다시 · 메일을 다시 보내지 않는다) */
interface SentBatch { dayKey: string; ids: string[]; hits: number[] }
let unsaved: SentBatch | null = null;

/**
 * 보낸 줄 닫기 + 그날 기록 = 한 문장.
 *   닫기 = 읽을 때와 건수(hits)가 같은 줄만 — 메일을 보내는 사이 같은 키가 또 들어와 글이 바뀐 줄은 보내기 전 그대로(다음 날 새 글로).
 */
async function commitSent(b: SentBatch): Promise<void> {
  await query(
    `WITH done AS (
       UPDATE system_alert_digest d SET sent_at = now()
         FROM unnest($1::bigint[], $2::int[]) AS t(id, hits)
        WHERE d.id = t.id AND d.hits = t.hits AND d.sent_at IS NULL
       RETURNING 1)
     ${MARK_DAY_SQL.replace('$1', '$3')}`,
    [b.ids, b.hits, b.dayKey],
  );
}

/**
 * 묶음 보내기 한 번 — 보낸 통 수(0 · 1).
 *   전달 = 적어도 한 번: 메일 뒤 기록을 못 쓰면 같은 프로세스는 기록만 다시 쓴다 · 그 사이 프로세스가 다시 뜨면 그날 한 번 더 갈 수 있다(잃는 것보다 낫다).
 */
export async function flushAlertDigest(now: Date = new Date()): Promise<number> {
  if (running || !opsAlertInstalled()) return 0;
  const { date, minutes } = kstClock(now);
  if (minutes < DIGEST_SEND_AFTER_MIN_KST && !unsaved) return 0;
  running = true;
  try {
    if (unsaved) {
      await commitSent(unsaved);
      log(`${unsaved.dayKey} 보낸 묶음 기록을 다시 써서 닫음(메일은 다시 보내지 않음)`);
      unsaved = null;
      return 0;
    }
    const dayKey = `digest:${date}`;
    const seen = await query('SELECT 1 FROM system_alert_state WHERE dedup_key = $1', [dayKey]);
    if (seen.rows.length > 0) return 0;
    const r = await query(
      `SELECT id, dedup_key, subject, body, hits, first_at, last_at FROM system_alert_digest
        WHERE sent_at IS NULL ORDER BY first_at, id LIMIT ${DIGEST_MAX_ROWS + 1}`,
    );
    if (r.rows.length === 0) {
      await query(MARK_DAY_SQL, [dayKey]);
      log(`${date} 묶을 경보 0 · 메일 0`);
      return 0;
    }
    const rows = (r.rows as DigestRow[]).slice(0, DIGEST_MAX_ROWS);
    let pendingTotal = rows.length;
    if (r.rows.length > DIGEST_MAX_ROWS) {
      const c = await query('SELECT count(*)::int AS n FROM system_alert_digest WHERE sent_at IS NULL');
      pendingTotal = Math.max(rows.length, Number(c.rows[0]?.n ?? 0));
    }
    const mail = composeDigest(rows, now, pendingTotal);
    const batch: SentBatch = { dayKey, ids: mail.included.map((x) => String(x.id)), hits: mail.included.map((x) => Number(x.hits)) };   // 메일에 실은 그대로(보내기 전에 잡는다)
    if (!(await sendViaOpsAlert(mail.subject, mail.body, { mailOnly: true }))) {
      log(`${date} 묶음 메일 실패 · 10분 뒤 다시(${mail.included.length}줄)`);
      return 0;
    }
    unsaved = batch;
    await commitSent(unsaved);
    unsaved = null;
    const left = pendingTotal - mail.included.length;
    log(`${date} 묶음 메일 1통 · 할 일 ${mail.todo} · 기록 ${mail.record}${left > 0 ? ` · 남김 ${left}` : ''}`);
    return 1;
  } catch (err: any) {
    log(`묶음 ${unsaved ? '기록 쓰기' : '보내기'} 오류(10분 뒤 다시${unsaved ? ' · 메일은 이미 나감 · 기록만 다시' : ''}): ${err?.message || err}`);
    return unsaved ? 1 : 0;
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

/** 부팅 = 10분 타이머(끄지 않는다 · unref) + 바로 한 번 */
export function startAlertDigest(): void {
  if (timer) return;
  timer = setInterval(() => { void flushAlertDigest(); }, DIGEST_TICK_MS);
  timer.unref?.();
  void flushAlertDigest();
}
