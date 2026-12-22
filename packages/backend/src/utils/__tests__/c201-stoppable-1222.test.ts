/**
 * C201 (★ 2026-12-22 · 설계서 docs/2026-12-22-c201-five-tickets-design.md §6 A1) — 「멈출 수 있는 행」 판정은 queue-stoppable CT 하나.
 *
 * 비토 라인은 게이트웨이로 넘어간 행도 상태가 100 이다. 「100 = 아직 안 나감」으로 지우거나 세는 자리가 새로 생기면 1217 톤28 사고가 되돌아온다.
 * 소스에서 기계로 뽑아 막는다: ① 발송 표 DELETE 는 CT 안에만 ② `status_code = 100 / != 100` 을 쓰는 자리는 아래 이유가 있는 곳뿐.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import { formatAuditDetail } from '../../../../frontend/src/constants/audit-action-labels';

const SRC = join(__dirname, '..', '..');
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '__tests__' || e.name === 'node_modules') return [];
    const p = join(dir, e.name);
    return e.isDirectory() ? files(p) : /\.tsx?$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [p] : [];
  });
}
const sources = files(SRC).map((p) => ({ file: relative(SRC, p).replace(/\\/g, '/'), lines: readFileSync(p, 'utf8').split(/\r?\n/) }));
const isComment = (l: string) => /^\s*(\/\/|\*|\/\*)/.test(l);

/** 줄마다 「어느 라우트 · 함수 안인가」 */
function hits(re: RegExp): string[] {
  const out = new Set<string>();
  for (const s of sources) {
    let owner = '(파일 머리)';
    for (const l of s.lines) {
      const m = /^router\.(\w+)\(\s*'([^']+)'/.exec(l) || /^(?:export )?(?:async )?function (\w+)/.exec(l);
      if (m) owner = m[2] ? `${m[1].toUpperCase()} ${m[2]}` : m[1];
      if (!isComment(l) && re.test(l)) out.add(`${s.file} · ${owner}`);
    }
  }
  return [...out].sort();
}

/** 예약(scheduled) 캠페인을 15분 전까지만 고치는 라우트 — 그 문 안에서는 비토 행도 아직 안 넘어갔다(뒤 시험이 문을 확인) */
const EDIT_ROUTES = ['DELETE /:id/recipients/:idx', 'PUT /:id/message', 'PUT /:id/reschedule'];
const ALLOWED = [
  ...EDIT_ROUTES.map((r) => `routes/campaigns.ts · ${r}`),
  'routes/campaigns.ts · GET /:id/recipients',                        // 예약 수신자 목록(보기만)
  'utils/campaign-lifecycle.ts · cancelCampaign',                     // QTmsg 표에만 찍는 9999
  'utils/cancelled-queue-sweeper.ts · sweepCancelledQueuesOnce',      // 같음
  'utils/queue-stoppable.ts · (파일 머리)', 'utils/queue-stoppable.ts · countGone', 'utils/queue-stoppable.ts · countPicked',
  'utils/system-monitor-worker.ts · checkDelayedQueueRows',           // 60분 넘게 멈춘 행 감시(읽기만)
].sort();

describe('A1 멈출 수 있는 행 판정 = CT 하나', () => {
  it('발송 표에서 행을 지우는 자리는 queue-stoppable 뿐', () => {
    expect(hits(/DELETE\s+FROM\s+SMSQ/i)).toEqual(['utils/queue-stoppable.ts · deleteStoppable']);
  });

  it('상태 100 으로 판정하는 자리 = CT · 예약 시각 15분 전에만 열리는 예약 편집 라우트 · 멈춘 행 감시뿐', () => {
    expect(hits(/status_code\s*(=|!=|<>)\s*100\b/)).toEqual(ALLOWED);
  });

  it('예약 편집 라우트는 예약 상태 · 15분 전 문을 지난다(지난 시각도 거절)', () => {
    const src = sources.find((s) => s.file === 'routes/campaigns.ts')!.lines.join('\n');
    for (const r of EDIT_ROUTES) {
      const [method, path] = r.split(' ');
      const from = src.indexOf(`router.${method.toLowerCase()}('${path}'`);
      const body = src.slice(from, src.indexOf('\nrouter.', from + 1));
      const gate = /if \((\w+) < 15\) \{/.exec(body);
      expect(body, r).toContain("AND status = 'scheduled'");
      expect(gate, r).not.toBeNull();
      expect(body, r).toMatch(new RegExp(`const ${gate![1]} = \\(\\w+\\.getTime\\(\\) - now\\.getTime\\(\\)\\) / \\(1000 \\* 60\\);`));
      expect(gate!.index, r).toBeLessThan(body.search(/status_code\s*=\s*100\b/));
    }
  });

  it('예약 수신자 삭제 = 표 가르기(PG 조회)를 환불 전에 끝내고 지울 때 그것을 쓴다', () => {
    const src = sources.find((s) => s.file === 'routes/campaigns.ts')!.lines.join('\n');
    const from = src.indexOf("router.delete('/:id/recipients/:idx'");
    const body = src.slice(from, src.indexOf('\nrouter.', from + 1));
    const split = body.indexOf('const delSplit = await splitBitoTables(delTables);');
    expect(split).toBeGreaterThan(0);
    expect(split).toBeLessThan(body.indexOf('await prepaidRefund('));
    expect(body).toContain('await deleteStoppable(delTables, campaignId, phone, delSplit);');
  });

  it('취소 · 정리 파일의 9999 표시는 QTmsg 표에만 찍는다(비토의 넘어간 행 결과를 덮지 않는다)', () => {
    for (const f of ['utils/campaign-lifecycle.ts', 'utils/cancelled-queue-sweeper.ts']) {
      const src = sources.find((s) => s.file === f)!.lines.join('\n');
      const at = [...src.matchAll(/UPDATE SMSQ_SEND SET status_code = 9999/g)].map((m) => src.slice(src.lastIndexOf('smsExecAll(', m.index), m.index));
      expect(at.length, f).toBeGreaterThan(0);
      for (const call of at) expect(call.replace(/\s+/g, ''), f).toMatch(/^smsExecAll\(qtmsg,/);
    }
  });

  it('남은 건 멈추기 감사 기록 — 센 수만 수로 적는다(세지 못함 · 끊김에 0건 · NaN 을 적지 않는다)', () => {
    const say = (d: any) => formatAuditDetail('campaign_stop_remaining', { reason: '긴급 정지', ...d });
    expect(say({ stopped: 25877 })).toBe('25,877건 멈춤 · 사유 긴급 정지');
    expect(say({ stopped: null })).toBe('멈춤(멈춘 수는 멈춘 명단에서 확인) · 사유 긴급 정지');
    expect(say({ error: '남은 발송이 없습니다.' })).toBe('사유 긴급 정지 · 남은 발송이 없습니다.');
  });
});

