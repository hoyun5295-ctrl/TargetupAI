/**
 * 운영 경보 공용 입구(서버 `/usr/local/bin/ops-alert` = `scripts/ops-alert.sh`)를 부르는 한 곳.
 *   ★ 2026-12-17 경보 정리 A안(설계서 docs/2026-12-17-alert-digest-design.md §4-3) — 바로 보내는 경보(system-alert.ts)와
 *   아침 묶음(alert-digest.ts)이 같이 쓴다. 옛: system-alert.ts 안에만 있었다(묶음이 쓰면 두 파일이 서로 부르게 돼 여기로 옮김).
 *   문자 = 입구의 ALERT_CMD · 메일 = 하이웍스 · 비밀값은 입구가 자기 설정 파일에서 읽는다(인자 = 제목 · 본문만).
 *   mailOnly = 환경값 OPS_ALERT_CHANNELS=mail(입구가 문자 단계를 건너뛴다 · 아침 묶음 전용).
 */
import { execFile } from 'child_process';
import fs from 'fs';

const OPS_ALERT_BIN = process.env.OPS_ALERT_BIN || '/usr/local/bin/ops-alert';

export function opsAlertInstalled(): boolean {
  try { return fs.existsSync(OPS_ALERT_BIN); } catch { return false; }
}

/** 공용 입구로 보낸다 — 나간 길이 하나라도 있으면 true(입구가 exit 0) */
export function sendViaOpsAlert(subject: string, body: string, opts: { mailOnly?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    const env = opts.mailOnly ? { ...process.env, OPS_ALERT_CHANNELS: 'mail' } : process.env;
    execFile(OPS_ALERT_BIN, [subject, body], { timeout: 90_000, env }, (err) => {
      if (err) console.error('[ops-alert] 공용 입구 실패:', err.message);
      resolve(!err);
    });
  });
}
