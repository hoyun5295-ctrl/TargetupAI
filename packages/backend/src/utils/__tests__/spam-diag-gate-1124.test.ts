/**
 * 스팸 문안 고치기의 회사 스위치 · 발신번호 권한 관문(★2026-11-24 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §6-2-1 · ★2026-12-22 C202 시험 글도 같은 두 함수)
 *   시험 글은 한 통마다 잠근 일감 행 아래 같은 연결로 스위치 · 권한을 다시 본 뒤 커밋하고, 잠금 밖에서 적재한다.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { diagEnabledFor } from '../spam-diag-gate';

describe('회사 스위치', () => {
  it('★ 1124 스위치 = 회사 칸(companies.spam_diag_enabled) 이 true 일 때만 · 칸 없음 · 회사 없음 = 꺼짐 · 잠금 연결에서는 던짐', async () => {
    const seen: string[] = [];
    const run = (rows: any[]) => async (sql: string, params?: any[]) => { seen.push(`${sql}|${(params || []).join(',')}`); return { rows }; };
    expect(await diagEnabledFor('c1', run([{ on: true }]))).toBe(true);
    expect(await diagEnabledFor('c1', run([{ on: false }]))).toBe(false);
    expect(await diagEnabledFor('c1', run([{ on: null }]))).toBe(false);   // to_jsonb 에 칸이 없으면 NULL
    expect(await diagEnabledFor('c1', run([]))).toBe(false);               // 회사 없음
    // ★ 배포 3 Codex 2R · 3R — 잠금 연결 = 직전 값 읽기 → 문장 총 시간 상한(2초) → 회사 행 FOR SHARE(끄기 저장과 순서 · 1R) → 직전 값으로 되돌림
    expect(seen[0]).toBe("SELECT current_setting('statement_timeout') AS v|");
    expect(seen[1]).toBe("SELECT set_config('statement_timeout', $1, true)|2s");
    expect(seen[2]).toMatch(/to_jsonb\(c\) ->> 'spam_diag_enabled'/);
    expect(seen[2]).toMatch(/\|c1$/);
    expect(seen[2]).toMatch(/WHERE c\.id = \$1::uuid FOR SHARE\|/);
    expect(seen[3]).toBe("SELECT set_config('statement_timeout', $1, true)|0");   // 가짜 연결의 직전 값 = 없음 → '0'
    await expect(diagEnabledFor('c1', async () => { throw new Error('conn'); })).rejects.toThrow('conn');
  });
});

describe('배선(소스 계약)', () => {
  const queue = readFileSync(join(__dirname, '..', 'spam-test-queue.ts'), 'utf8').replace(/\r\n/g, '\n');
  const fix = readFileSync(join(__dirname, '..', 'spam-fix', 'fix-run.ts'), 'utf8').replace(/\r\n/g, '\n');

  it('대기열 전환 = 아직 queued 일 때만 · 못 바꿨으면 실행 0', () => {
    expect(queue).toContain("`UPDATE spam_filter_tests SET status = 'active' WHERE id = $1 AND status = 'queued'`");
    expect(queue).toContain('if ((activated.rowCount ?? 0) === 0) return;');
  });

  it('시험 글 관문 = 저장점 → 스위치 → 권한(같은 연결) · 던지면 저장점으로 되돌리고 닫힘 · 적재(MySQL)는 트랜잭션 밖 한 곳', () => {
    const gate = fix.slice(fix.indexOf('async function gateOpen('), fix.indexOf('async function passGate('));
    const order = ["await run('SAVEPOINT fix_gate');", 'fixOpenFor(r.owner, r.companyId, run)', 'diagCallbackAllowed(r.companyId, r.userId, r.callback, run)', "await run('ROLLBACK TO SAVEPOINT fix_gate');", 'return false;'];
    let at = -1;
    for (const k of order) { const n = gate.indexOf(k, at + 1); expect(n, k).toBeGreaterThan(at); at = n; }
    const open = fix.slice(fix.indexOf('export async function openFixRound('), fix.indexOf('// ─────────────── 묶음 닫기'));
    expect((fix.match(/insertTestSmsQueue\(/g) || []).length).toBe(1);
    expect((open.match(/await passGate\(id, run, /g) || []).length).toBe(2);   // 묶음을 열 때 · 한 통마다
    // 조건은 관문 하나만 부른다 · 관문 = 일감 행을 잠근 뒤 · 3사 확인 등록도 같은 관문
    const pass = fix.slice(fix.indexOf('async function passGate('), fix.indexOf('interface Shot'));
    expect((fix.match(/gateOpen\(/g) || []).length).toBe(2);
    expect(pass.indexOf('readFixRun(id, run, true)')).toBeGreaterThan(-1);
    expect(pass.indexOf('gateOpen(')).toBeGreaterThan(pass.indexOf('readFixRun(id, run, true)'));
    expect(fix).toContain('admit: async (run) => !!(await passGate(r.id, run,');
    expect(open.indexOf("return 'go';")).toBeGreaterThan(-1);
    expect(open.indexOf('insertTestSmsQueue(')).toBeGreaterThan(open.indexOf("if (go === 'skip') continue;"));
  });
});
