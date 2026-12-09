/**
 * system-monitor-worker.ts — 시스템 크리티컬 감지 워커 (2026-06-13, 5분 주기)
 *
 * 감지 3종 (전부 system-alert CT로 운영자 문자 통지):
 *
 * 1) 발송 큐 지연 잔존 행
 *    배경 — 톤28 6/11(19:46 등록분 일부가 6/12 10:32~17:07 실발송)·시세이도(예약 +24h 처리)·
 *    에이치피오(취소 후 살아 있던 큐) 실측: 큐에 적재된 일부 행이 제때 처리되지 않고
 *    수 시간~하루 뒤 실발송되는 일이 에이전트 단에서 발생한다. 한줄로 측 안전망으로
 *    "발송 요청 시각이 60분 이상 지났는데 status_code=100(대기)로 남은 행"을 감지한다.
 *    - 대량 발송이 정상적으로 천천히 빠지는 중(드레인)일 수 있어, 직전 스냅샷(12분+ 전)보다
 *      대기 수가 줄지 않은 캠페인만 "정체"로 판정한다.
 *    - 자동 회수/삭제는 하지 않는다 — 감지·통지만 (회수 정책은 별도 결정).
 *
 * 2) 싱크에이전트 중단
 *    배경 — 인비토 동기화가 6/13 06:00(KST) 이후 기록 없이 멈춤(고객사 PC/에이전트 측).
 *    - AGENT_DOWN: 하트비트가 60분 이상 끊김 (PC 종료/에이전트 중지)
 *    - SYNC_STALLED: 하트비트는 살아 있는데 마지막 동기화가 주기의 3배(최소 3시간) 초과
 *    - 7일 이상 하트비트가 없는 에이전트는 방치/폐기로 보고 반복 통지하지 않는다.
 *    - ★2026-12-09 사건당 한 통: 같은 멈춤(같은 마지막 신호) · 같은 정체(같은 마지막 동기화)는 다시 알리지 않는다.
 *      종전 = 키가 에이전트뿐이라 12시간 쿨다운마다 다시 → 고객사가 일부러 꺼 둔 PC 하나에 7일간 최대 14통.
 *      키에 사건 시각을 넣는다 = 다시 붙었다 또 끊기면 새 키 = 새 한 통(게이트웨이 운영 알림과 같은 규칙).
 *
 * 3) 싱크 적재 실패 누적 (★2026-08-14 신설 — Harold 지시 "실패 임계 알림")
 *    배경 — 이새 sync_logs에 실패 209건이 몇 달간 쌓이는 동안 아무 신호도 없었다(실패는 로그에
 *    조용히 적히고 끝 — 화면을 연 사람이 없으면 존재하지 않는 것과 같았다). 같은 날 아난티는
 *    요금제 한도 403으로 한 번에 66건 실패 후 에이전트가 죽었는데 그것도 화면을 열어야 보였다.
 *    두 모양이 달라 임계도 두 겹이다 (수치는 실측 기반 — 임의 상수 아님):
 *    - 급성: 24시간 실패 합 ≥ 10 (아난티형 — 한 번의 사고를 당일 잡는다) · 쿨다운 12시간
 *    - 만성: 7일 실패 합 ≥ 30 (이새형 — 하루 약 5건씩 새는 출혈. 5×7=35가 걸린다) · 쿨다운 72시간
 *    대표 실패 사유 top2를 본문에 실어 열어보기 전에 방향을 잡게 한다. 감지·통지만, 자동 조치 없음.
 *
 * 패턴 기준: utils/cancelled-queue-sweeper.ts setInterval + 중복 진입 방지 플래그 미러.
 */

import { query, mysqlQuery } from '../config/database';
import { getQueueTableSets } from './sms-queue';
import { sendSystemAlert } from './system-alert';
import { ABNORMAL_STATUS_MIN, takeUnknownBandCodes } from './sms-result-map';

const PASS_INTERVAL_MS = 5 * 60 * 1000;        // 5분 주기
const FIRST_DELAY_MS = 60 * 1000;              // 기동 60초 후 첫 실행
const QUEUE_DELAY_MIN = 60;                    // 요청 시각 경과 임계(분)
const SNAPSHOT_MIN_AGE_MS = 12 * 60 * 1000;    // 정체 판정용 직전 스냅샷 최소 간격
const AGENT_HEARTBEAT_STALE_MS = 60 * 60 * 1000;        // 하트비트 60분 끊김 = 중단 의심
const AGENT_ABANDONED_MS = 7 * 24 * 60 * 60 * 1000;     // 7일+ 무신호 = 방치(통지 제외)
const ONCE_PER_INCIDENT_MS = Number.POSITIVE_INFINITY;  // 사건 키(사건 시각을 담은 키)는 한 번만 보낸다(★1209 · 정체는 신호가 살아 있어 7일 방치로 끊기지 않는다)
const SYNC_STALL_MIN_MS = 3 * 60 * 60 * 1000;           // 동기화 정체 최소 임계 3시간
// 3) 싱크 적재 실패 누적 임계 (★2026-08-14 — 근거는 파일 헤더)
const SYNC_FAIL_ACUTE_THRESHOLD = 10;                   // 급성: 24시간 실패 합
const SYNC_FAIL_CHRONIC_THRESHOLD = 30;                 // 만성: 7일 실패 합
const SYNC_FAIL_ACUTE_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const SYNC_FAIL_CHRONIC_COOLDOWN_MS = 72 * 60 * 60 * 1000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface QueueSnapshot { cnt: number; ts: number; }
// app_etc1(캠페인 키) → 직전 관측 (정체 판정용 — 프로세스 메모리)
const queueSnapshots = new Map<string, QueueSnapshot>();

function log(...args: any[]) {
  console.log('[system-monitor]', ...args);
}

/**
 * 1-B) ★ 2026-10-08 이상 상태값 행 감지 — 결과 코드로 있을 수 없는 값(ABNORMAL_STATUS_MIN 이상) + 한 번도 안 나감. 전 라인(bulk + bito).
 *   에이전트는 100 만 가져가므로 이런 행은 영영 대기로 남는다(게스 10/5 67108964 사례 · 사흘 뒤 직원 접수로 알았다).
 *   48시간 뒤 expired-pending-sweeper 가 실패로 닫지만, 그 전에 바로 알린다(원인 = 큐 행 값이 바뀜 · 서버 점검 신호).
 */
async function checkAbnormalStatusRows(all: string[]): Promise<void> {
  let total = 0;
  const lines: string[] = [];
  for (const t of all) {
    try {
      const rows = (await mysqlQuery(
        `SELECT COUNT(*) AS cnt, MIN(sendreq_time) AS oldest FROM ${t} WHERE status_code >= ${ABNORMAL_STATUS_MIN} AND mobsend_time IS NULL`,
      )) as any[];
      const cnt = Number(rows[0]?.cnt || 0);
      if (cnt > 0) { total += cnt; lines.push(`${t} ${cnt}행`); }
    } catch (err: any) {
      console.error(`[system-monitor] ${t} 이상 상태값 스캔 오류:`, err?.message || err);
    }
  }
  if (total === 0) return;
  await sendSystemAlert({
    companyId: null,
    dedupKey: 'queue-abnormal-status',
    cooldownMs: 12 * 60 * 60 * 1000,
    title: '발송 대기열에 결과 코드가 아닌 상태값 행이 있습니다.',
    details: [`${total.toLocaleString()}행 · ${lines.slice(0, 4).join(' / ')}`, '이 행은 에이전트가 가져가지 않아 대기로 남습니다(48시간 뒤 자동 실패 처리).'],
    action: '서버 상태(메모리 · 커널 기록)를 점검해 주세요.',
  });
  log(`이상 상태값 통지 — ${total}행 (${lines.join(', ')})`);
}

/**
 * 1-C) ★ 2026-11-06 비토엔진 오류접수(결과코드 매핑 · 설계서 docs/2026-11-06-bito-console-tickets-design.md A-4 · D-A6 뿌리)
 *   비토 게이트웨이가 돌려준 실패 대역 코드(20000 ~ 59999) 중 한줄로 라벨 파일(HANJUL_BAND_CODES)에 없는 것 = 결과 판정 자리
 *   (sms-result-map bandStatusInfo · 결과 화면 · 내보내기 · 고객 이력 · 스팸 사유)에서 만난 순간 모인다 → 패스마다 꺼내 코드별 하루 한 번 알린다.
 *   라벨 파일은 생성 파일이라 게이트웨이에서 표준 코드 · 대역 행이 늘면(1106 젬텍 재매핑 = 18) 한줄로는 모른 채 「실패(코드 n)」로만
 *   보이고, 「스팸」 제목으로 뽑는 스팸 몰림 목록(SPAM_BLOCK_STATUS_CODES)에서도 빠진다. 감지 · 통지만(라벨 다시 만들기는 사람).
 *   질의 0(발송 표를 훑지 않는다) · 늦게 온 결과도 판정 자리를 지나면 잡힌다 · 이 프로세스 하나(PM2 fork 1)가 판정 · 감시를 같이 한다.
 *   한 통에 알릴 코드 묶음 · 경보 키 = 그 묶음(같은 묶음은 재기동 뒤에도 경보 원장 쿨다운).
 *   보냄이 확인될 때(sendSystemAlert > 0)까지 코드는 대기 묶음에 남아 다음 패스에 다시 간다 · 보낸 뒤에만 코드별 하루 쿨다운(Codex 구현 2R).
 *   (0 = 쿨다운 · 수신자 없음 · 적재 실패 — 어느 쪽이든 다음 패스에 다시 묻는다 · 쿨다운이면 원장 읽기 한 번으로 끝난다)
 */
const BAND_ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const bandAlertedAt = new Map<number, number>();
const bandPending = new Set<number>();
export async function checkUnknownBandCodes(): Promise<void> {
  const now = Date.now();
  for (const c of takeUnknownBandCodes()) {
    if (now - (bandAlertedAt.get(c) ?? -Infinity) >= BAND_ALERT_COOLDOWN_MS) bandPending.add(c);
  }
  if (bandPending.size === 0) return;
  const codes = [...bandPending].sort((a, b) => a - b);
  const sent = await sendSystemAlert({
    companyId: null,
    dedupKey: `band-label-missing:${codes.join(',')}`,
    cooldownMs: BAND_ALERT_COOLDOWN_MS,
    title: '비토 실패 대역 코드 중 한줄로 라벨이 없는 코드가 들어왔습니다.',
    details: [`${codes.length}종 · ${codes.slice(0, 8).join(', ')}`, '화면에는 「실패(코드 n)」로만 보이고 스팸 몰림 경보에서도 빠집니다.'],
    action: '게이트웨이 표준 코드 표에서 라벨 파일(result-code-hanjul-band.generated.ts)을 다시 만들어 배포해 주세요.',
  });
  if (sent <= 0) return;
  for (const c of codes) {
    bandAlertedAt.set(c, now);
    bandPending.delete(c);
  }
  log(`대역 라벨 없음 통지 — ${codes.join(', ')}`);
}

/** 1) 발송 큐 지연 잔존 행 감지 — QTmsg 표만(비토 100 = 결과 대기라 이 규칙을 쓰면 하루 종일 울린다) */
async function checkDelayedQueueRows(): Promise<void> {
  const { bulk: tables, all } = await getQueueTableSets();
  await checkAbnormalStatusRows(all);
  if (tables.length === 0) return;

  // 캠페인 키별 합산 (여러 라인 테이블에 분산 적재될 수 있음)
  const byKey = new Map<string, { cnt: number; oldestMin: number }>();
  for (const t of tables) {
    try {
      const rows = (await mysqlQuery(
        `SELECT app_etc1, COUNT(*) AS cnt,
                TIMESTAMPDIFF(MINUTE, MIN(sendreq_time), NOW()) AS oldest_min
           FROM ${t}
          WHERE status_code = 100
            AND sendreq_time < NOW() - INTERVAL ${QUEUE_DELAY_MIN} MINUTE
          GROUP BY app_etc1`,
      )) as any[];
      for (const r of rows) {
        const key = String(r.app_etc1 || '(미상)');
        const prev = byKey.get(key) || { cnt: 0, oldestMin: 0 };
        byKey.set(key, {
          cnt: prev.cnt + Number(r.cnt || 0),
          oldestMin: Math.max(prev.oldestMin, Number(r.oldest_min || 0)),
        });
      }
    } catch (err: any) {
      // 테이블 1개 오류가 전체 패스를 막지 않게 (월별 테이블 부재 등)
      console.error(`[system-monitor] ${t} 지연 스캔 오류:`, err?.message || err);
    }
  }

  const now = Date.now();

  // 정체 판정 — 직전 스냅샷(12분+ 전)보다 대기 수가 줄지 않은 캠페인만
  const stalled: Array<{ key: string; cnt: number; oldestMin: number }> = [];
  for (const [key, cur] of byKey) {
    const prev = queueSnapshots.get(key);
    if (prev && now - prev.ts >= SNAPSHOT_MIN_AGE_MS && cur.cnt >= prev.cnt) {
      stalled.push({ key, cnt: cur.cnt, oldestMin: cur.oldestMin });
    }
    // 스냅샷 갱신은 "충분히 오래된 직전 값"을 보존해야 해서, 최소 간격이 지난 경우에만 교체
    if (!prev || now - prev.ts >= SNAPSHOT_MIN_AGE_MS) {
      queueSnapshots.set(key, { cnt: cur.cnt, ts: now });
    }
  }
  // 큐에서 사라진 키 스냅샷 정리
  for (const key of [...queueSnapshots.keys()]) {
    if (!byKey.has(key)) queueSnapshots.delete(key);
  }

  if (stalled.length === 0) return;

  // 캠페인명/회사명 해석 (uuid 키만 PG 조회)
  const ids = stalled.map((s) => s.key).filter((k) => UUID_RE.test(k));
  const nameMap = new Map<string, string>();
  if (ids.length > 0) {
    try {
      const res = await query(
        `SELECT c.id::text AS id, co.company_name, c.campaign_name
           FROM campaigns c JOIN companies co ON co.id = c.company_id
          WHERE c.id = ANY($1::uuid[])`,
        [ids],
      );
      for (const r of res.rows) nameMap.set(r.id, `${r.company_name} ${r.campaign_name}`);
      // campaigns에 없으면 campaign_runs(run_id 적재 경로) 역추적
      const missing = ids.filter((id) => !nameMap.has(id));
      if (missing.length > 0) {
        const runRes = await query(
          `SELECT r.id::text AS id, co.company_name, c.campaign_name
             FROM campaign_runs r
             JOIN campaigns c ON c.id = r.campaign_id
             JOIN companies co ON co.id = c.company_id
            WHERE r.id = ANY($1::uuid[])`,
          [missing],
        );
        for (const r of runRes.rows) nameMap.set(r.id, `${r.company_name} ${r.campaign_name}`);
      }
    } catch (err: any) {
      console.error('[system-monitor] 캠페인명 조회 오류:', err?.message || err);
    }
  }

  const totalRows = stalled.reduce((a, s) => a + s.cnt, 0);
  const maxOldest = Math.max(...stalled.map((s) => s.oldestMin));
  const top = stalled
    .sort((a, b) => b.cnt - a.cnt)
    .slice(0, 3)
    .map((s) => `${nameMap.get(s.key) || s.key.slice(0, 8)} ${s.cnt}행`)
    .join(' / ');
  const more = stalled.length > 3 ? ` 외 ${stalled.length - 3}건` : '';

  // 야간(21시~) 진입 위험 강조 — KST 20시 이후면 경고 줄 추가
  const kstHour = new Date(now + 9 * 60 * 60 * 1000).getUTCHours();
  const nightLine = kstHour >= 20 || kstHour < 8 ? ' 야간 발송 시간대 위험.' : '';

  const dedupKey = 'queue-delay:' + stalled.map((s) => s.key).sort().join(',');
  await sendSystemAlert({
    companyId: null,
    dedupKey,
    message:
      `발송 큐 지연 정체 — 캠페인 ${stalled.length}건, 대기 ${totalRows.toLocaleString()}행이 ` +
      `요청 시각을 ${QUEUE_DELAY_MIN}분 이상 지나 남아 있습니다(최장 ${maxOldest}분). ${top}${more}.${nightLine}`,
  });
  log(`지연 정체 통지 — 캠페인 ${stalled.length}건 / 대기 ${totalRows}행 / 최장 ${maxOldest}분`);
}

/** 2) 싱크에이전트 중단 감지 — 사건(마지막 신호 · 마지막 동기화 시각)마다 한 통 · 같은 사건은 다시 안 보낸다 */
export async function checkSyncAgents(): Promise<void> {
  let rows: any[] = [];
  try {
    const res = await query(
      `SELECT sa.*, c.company_name
         FROM sync_agents sa
         LEFT JOIN companies c ON c.id = sa.company_id`,
    );
    rows = res.rows;
  } catch (err: any) {
    console.error('[system-monitor] sync_agents 조회 오류:', err?.message || err);
    return;
  }

  const now = Date.now();
  for (const a of rows) {
    const hb = a.last_heartbeat_at ? new Date(a.last_heartbeat_at).getTime() : 0;
    if (!hb) continue;                              // 등록만 되고 연결 이력 없음
    if (now - hb > AGENT_ABANDONED_MS) continue;    // 7일+ 방치 — 반복 통지 제외
    const label = `${a.company_name || '(회사 미상)'} ${a.agent_name || ''}`.trim();

    if (now - hb > AGENT_HEARTBEAT_STALE_MS) {
      const min = Math.floor((now - hb) / 60000);
      await sendSystemAlert({
        companyId: a.company_id,
        dedupKey: `agent-down:${a.id}:${hb}`,
        cooldownMs: ONCE_PER_INCIDENT_MS,
        title: '싱크에이전트가 멈춘 것으로 보입니다.',
        details: [`고객사: ${a.company_name || '(회사 미상)'}`, `마지막 신호: ${min}분 전`],
        action: '고객사 PC와 에이전트가 켜져 있는지 확인해 주세요.',
      });
      continue;
    }

    const ls = a.last_sync_at ? new Date(a.last_sync_at).getTime() : 0;
    if (!ls) continue;
    const intervalMin = Number(a.sync_interval_customers) > 0 ? Number(a.sync_interval_customers) : 60;
    const stallMs = Math.max(3 * intervalMin * 60 * 1000, SYNC_STALL_MIN_MS);
    if (now - ls > stallMs) {
      const hours = Math.floor((now - ls) / 3600000);
      await sendSystemAlert({
        companyId: a.company_id,
        dedupKey: `sync-stalled:${a.id}:${ls}`,
        cooldownMs: ONCE_PER_INCIDENT_MS,
        title: '싱크에이전트가 연결은 되어 있는데 자료를 받아오지 못하고 있습니다.',
        details: [`고객사: ${a.company_name || '(회사 미상)'}`, `마지막 동기화: ${hours}시간 전`],
        action: '싱크에이전트 화면에서 상태를 확인해 주세요.',
      });
    }
  }
}

/** 3) 싱크 적재 실패 누적 감지 (★2026-08-14) — 급성(24h)·만성(7d) 두 겹, 에이전트 단위 */
async function checkSyncFailures(): Promise<void> {
  const tiers = [
    { name: '급성', interval: '24 hours', threshold: SYNC_FAIL_ACUTE_THRESHOLD, cooldownMs: SYNC_FAIL_ACUTE_COOLDOWN_MS, keyPrefix: 'sync-failures-acute' },
    { name: '만성', interval: '7 days', threshold: SYNC_FAIL_CHRONIC_THRESHOLD, cooldownMs: SYNC_FAIL_CHRONIC_COOLDOWN_MS, keyPrefix: 'sync-failures-chronic' },
  ] as const;

  // ★ 2026-09-02 같은 사고로 문자 2통이 오던 것 정리 — 급성을 보낸 에이전트는 이번 회차 만성을 건너뛴다.
  //   경위: 아난티 25,244건이 전부 24시간 안에 터져 급성·만성 집계가 같은 값이 됐고, 두 통이 연달아 갔다
  //   (기간 필터는 정상 동작이었다 — 두 창의 값이 같았을 뿐이다).
  //   ⛔ 만성 자체를 없애지 말 것 — 하루 5건씩 새는 이새형 출혈은 급성 문턱에 걸리지 않아 만성만 잡는다.
  //   ⛔ 급성 쿨다운(12h)이 만성 쿨다운(72h)보다 짧으므로, 급성이 잠잠해지면 만성이 다시 말한다.
  const acuteNotified = new Set<string>();

  for (const tier of tiers) {
    let rows: any[] = [];
    try {
      const res = await query(
        `SELECT a.id, a.company_id, a.agent_name, co.company_name,
                SUM(l.fail_count)::int AS fails, COUNT(*)::int AS batches
           FROM sync_logs l
           JOIN sync_agents a ON a.id = l.agent_id
           LEFT JOIN companies co ON co.id = a.company_id
          WHERE l.created_at > NOW() - INTERVAL '${tier.interval}'
          GROUP BY a.id, a.company_id, a.agent_name, co.company_name
         HAVING SUM(l.fail_count) >= $1`,
        [tier.threshold],
      );
      rows = res.rows;
    } catch (err: any) {
      console.error(`[system-monitor] 싱크 실패 누적 조회 오류(${tier.name}):`, err?.message || err);
      continue;
    }

    for (const r of rows) {
      // 급성으로 이미 알린 에이전트는 만성을 생략한다(같은 사고 = 문자 한 통).
      if (tier.name === '만성' && acuteNotified.has(String(r.id))) {
        log(`싱크 실패 만성 통지 생략 — 급성으로 이미 알림 (agent=${r.id})`);
        continue;
      }

      // 대표 실패 사유 top2 — 열어보기 전에 방향을 잡게 본문에 싣는다
      let reasonTxt = '';
      try {
        const reasons = await query(
          `SELECT f->>'reason' AS reason, COUNT(*)::int AS cnt
             FROM sync_logs l, jsonb_array_elements(l.failures) f
            WHERE l.agent_id = $1 AND l.fail_count > 0
              AND l.created_at > NOW() - INTERVAL '${tier.interval}'
            GROUP BY 1 ORDER BY 2 DESC LIMIT 2`,
          [r.id],
        );
        reasonTxt = reasons.rows
          .map((x: any) => `${String(x.reason || '(사유 없음)').slice(0, 70)} ${x.cnt}건`)
          .join(' / ');
      } catch (err: any) {
        console.error('[system-monitor] 실패 사유 조회 오류:', err?.message || err);
      }

      const label = `${r.company_name || '(회사 미상)'} ${r.agent_name || ''}`.trim();
      const windowLabel = tier.name === '급성' ? '최근 24시간' : '최근 7일';
      const sentCount = await sendSystemAlert({
        companyId: r.company_id,
        dedupKey: `${tier.keyPrefix}:${r.id}`,
        cooldownMs: tier.cooldownMs,
        title: `싱크 적재 실패가 쌓이고 있습니다(${tier.name}).`,
        details: [
          `고객사: ${r.company_name || '(회사 미상)'}`,
          `${windowLabel} 실패: ${Number(r.fails).toLocaleString()}건 (배치 ${Number(r.batches).toLocaleString()}개)`,
          ...(reasonTxt ? [`주요 사유: ${reasonTxt}`] : []),
        ],
        action: '싱크에이전트 화면에서 실패 내역을 확인해 주세요.',
      });
      // ⛔ 실제로 나간 경우(>0)에만 만성을 막는다 — 급성이 쿨다운으로 생략됐는데 만성까지 막으면
      //   둘 다 침묵해 사고가 조용히 진행된다(sendSystemAlert은 쿨다운 시 0을 준다).
      if (tier.name === '급성' && sentCount > 0) acuteNotified.add(String(r.id));
      log(`싱크 실패 누적 통지(${tier.name}) — ${label}: ${r.fails}건 (발송 ${sentCount}건)`);
    }
  }
}

let running = false;

async function runPass(): Promise<void> {
  await checkUnknownBandCodes();
  await checkDelayedQueueRows();
  await checkSyncAgents();
  await checkSyncFailures();
}

export function startSystemMonitorWorker(): void {
  setTimeout(() => {
    runPass().catch((e: any) => console.error('[system-monitor] 첫 패스 오류:', e?.message));
  }, FIRST_DELAY_MS);

  setInterval(() => {
    if (running) return;
    running = true;
    runPass()
      .catch((e: any) => console.error('[system-monitor] 패스 오류:', e?.message))
      .finally(() => { running = false; });
  }, PASS_INTERVAL_MS);

  log('시작 — 5분 주기 (발송 큐 지연 정체 + 싱크에이전트 중단 + 싱크 적재 실패 누적 감지, SYSTEM_ALERT_PHONES 문자 통지)');
}
