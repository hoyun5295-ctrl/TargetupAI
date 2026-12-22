/**
 * C201 ③ 상태 고르기 목록 = 상태 전부 (2026-12-22 남지현 접수 cmxppacn70o76jn15dno3z7g7 · 설계서 §6 D1)
 *
 * 옛: 대행 내역 화면이 고르는 칸을 따로 적어 두어 「발송 완료」가 빠졌다. 상태가 늘면 또 빠진다.
 * 못 박는 것: 서버가 쓰는 상태가 전부 화면 목록에 있고 · 목록은 이름표 한 벌에서 나온다.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { CAMPAIGN_STATUS } from '../../../../frontend/src/utils/campaign-axis';

const FRONT = join(__dirname, '../../../../frontend/src');
const front = (rel: string) => readFileSync(join(FRONT, rel), 'utf8').replace(/\r\n/g, '\n');
const back = (rel: string) => readFileSync(join(__dirname, '../..', rel), 'utf8').replace(/\r\n/g, '\n');
const unionOf = (src: string, name: string) => {
  const body = src.slice(src.indexOf(`export type ${name} =`)).split(';')[0];
  return [...body.replace(/\/\/.*$/gm, '').matchAll(/'(\w+)'/g)].map((m) => m[1]).sort();
};
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === '__tests__' ? [] : walk(join(dir, e.name))) : /(?<!\.test)\.ts$/.test(e.name) ? [join(dir, e.name)] : []);

describe('상태 고르기 = 상태 전부', () => {
  it('대행 접수 — 서버 상태와 화면 상태가 같고, 고르는 목록은 그 표에서 나온다', () => {
    const server = unionOf(back('utils/agency-send-state.ts'), 'AgencySendStatus');
    expect(server).toContain('sent');
    expect(unionOf(front('components/agency/agency-send-api.ts'), 'AgencySendStatus')).toEqual(server);
    const panel = front('components/admin/AgencySendLedgerPanel.tsx');
    // Record<AgencySendStatus, …> = 상태가 늘면 화면 타입 검사가 멈춘다 · 목록은 그 표의 키 전부
    expect(panel).toMatch(/const STATUS_ORDER: Record<AgencySendStatus, number> = \{/);
    expect(panel).toMatch(/\(Object\.keys\(STATUS_ORDER\) as AgencySendStatus\[\]\)/);
  });

  it('캠페인 — 서버가 적는 상태가 전부 고르는 목록에 있고, 목록과 배지가 같은 표를 쓴다', () => {
    const written = new Set<string>();
    for (const file of walk(join(__dirname, '../..'))) {
      for (const m of readFileSync(file, 'utf8').matchAll(/UPDATE campaigns(?:\s+c)?\s+SET([^`]*?)(?:WHERE|`)/g)) {
        for (const s of m[1].matchAll(/(?<![\w.])status\s*=\s*'(\w+)'/g)) written.add(s[1]);
      }
    }
    expect([...written].sort()).toEqual(expect.arrayContaining(['cancelled', 'completed', 'failed']));   // 뽑기가 도는지
    expect([...written].filter((s) => !CAMPAIGN_STATUS[s])).toEqual([]);
    const tab = front('components/admin/tabs/AllCampaignsTab.tsx');
    expect(tab).toMatch(/Object\.entries\(CAMPAIGN_STATUS\)\.map/);
    expect(tab).toMatch(/CAMPAIGN_STATUS\[c\.status\]\?\.label/);
  });
});
