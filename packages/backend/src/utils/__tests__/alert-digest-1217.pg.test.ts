// replaces: none
/**
 * 경보 아침 묶음 — 실 PostgreSQL 판(★2026-12-17 경보 정리 A안 · 설계서 docs/2026-12-17-alert-digest-design.md §6 T6)
 * 운영 문장을 글자 그대로 돌린다(표 = 운영 schema-only 덤프 사본 · 배포 앞 DDL C193-DDL-1 을 사본에 얹는다).
 *   1. 넣기 = 같은 키의 보내기 전 줄은 한 줄(건수 +1 · 마지막 글) · 보낸 뒤 같은 키 = 새 줄
 *   2. 보내기 = 보낸 줄 닫기 + 그날 기록이 한 문장 · 같은 날 두 번째 0
 *   3. 셸 도우미(scripts/alert-digest-add.sh)와 같은 INSERT 글자(psql 변수 자리만 다름)
 * 공용 입구 = 가짜(밖으로 안 나감).
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { pool, query } from '../../config/database';
import { ledgerBlockSql } from './pg/global-setup';

const sent: any[] = [];
vi.mock('../ops-alert', () => ({
  opsAlertInstalled: () => true,
  sendViaOpsAlert: vi.fn(async (subject: string, body: string, o: any) => { sent.push({ subject, body, o }); return true; }),
}));

import { enqueueDigest, flushAlertDigest } from '../alert-digest';

const rows = async (key: string) =>
  (await query(`SELECT dedup_key, kind, hits, subject, sent_at IS NOT NULL AS sent FROM system_alert_digest WHERE dedup_key = $1 ORDER BY id`, [key])).rows;

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C193-DDL-1'));
  await pool.query(`DELETE FROM system_alert_digest`);
  await pool.query(`DELETE FROM system_alert_state WHERE dedup_key LIKE 'digest:%'`);
});

describe('system_alert_digest — 실 PG', () => {
  it('같은 키 = 한 줄 · 건수 +1 · 마지막 글 · company_id = uuid 만', async () => {
    expect(await enqueueDigest({ dedupKey: 'agent-down:pg1:1', companyId: 'not-a-uuid', subject: '첫 글', body: '첫 글' })).toBe('ok');
    expect(await enqueueDigest({ dedupKey: 'agent-down:pg1:1', companyId: '00000000-0000-0000-0000-00000000000a', subject: '둘째 글', body: '둘째 글' })).toBe('ok');
    expect(await rows('agent-down:pg1:1')).toEqual([{ dedup_key: 'agent-down:pg1:1', kind: 'agent-down', hits: 2, subject: '둘째 글', sent: false }]);
  });
  it('보내기 = 보낸 줄 닫힘 + 그날 기록(한 문장) · 같은 날 두 번째 0 · 보낸 뒤 같은 키 = 새 줄', async () => {
    const at = new Date('2031-01-02T00:20:00Z');   // KST 09:20
    expect(await flushAlertDigest(at)).toBe(1);
    expect(sent.at(-1).o).toEqual({ mailOnly: true });
    expect((await rows('agent-down:pg1:1'))[0].sent).toBe(true);
    expect((await query(`SELECT 1 FROM system_alert_state WHERE dedup_key = 'digest:2031-01-02'`)).rows).toHaveLength(1);
    expect(await flushAlertDigest(new Date('2031-01-02T01:00:00Z'))).toBe(0);
    await enqueueDigest({ dedupKey: 'agent-down:pg1:1', companyId: null, subject: '셋째 글', body: '셋째 글' });
    expect((await rows('agent-down:pg1:1')).map((r: any) => [r.hits, r.sent])).toEqual([[2, true], [1, false]]);
  });
  it('(Codex 1R #2) 메일 사이 같은 키가 또 들어온 줄 = 실제 닫기 문장이 건너뛴다 · 나머지 줄은 닫힘', async () => {
    await enqueueDigest({ dedupKey: 'mall-silence:pg2', companyId: null, subject: '첫 글', body: '첫 글' });
    await enqueueDigest({ dedupKey: 'agent-down:pg2:1', companyId: null, subject: '멈춤', body: '멈춤' });
    const { sendViaOpsAlert } = await import('../ops-alert');
    (sendViaOpsAlert as any).mockImplementationOnce(async (subject: string, body: string, o: any) => {
      sent.push({ subject, body, o });
      await enqueueDigest({ dedupKey: 'mall-silence:pg2', companyId: null, subject: '새 글', body: '새 글' });
      return true;
    });
    expect(await flushAlertDigest(new Date('2031-01-04T00:20:00Z'))).toBe(1);
    expect(await rows('mall-silence:pg2')).toEqual([{ dedup_key: 'mall-silence:pg2', kind: 'mall-silence', hits: 2, subject: '새 글', sent: false }]);
    expect((await rows('agent-down:pg2:1'))[0].sent).toBe(true);
    expect((await query(`SELECT 1 FROM system_alert_state WHERE dedup_key = 'digest:2031-01-04'`)).rows).toHaveLength(1);
  });
  it('셸 도우미의 INSERT = 백엔드 넣기와 같은 문장(변수 자리만 다름) · 실 PG 에서 돈다', async () => {
    const sh = readFileSync(join(__dirname, '..', '..', '..', '..', '..', 'scripts', 'alert-digest-add.sh'), 'utf8');
    const sql = (/<<'SQL'\n([\s\S]*?)\nSQL/.exec(sh) || [])[1];
    expect(sql).toBeTruthy();
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
    const shSql = norm(sql!).replace(/:'k'/, '$1').replace(/:'kind'/, '$2').replace(/NULL, :'s'/, '$3::uuid, $4').replace(/:'b'/, '$5');
    const src = readFileSync(join(__dirname, '..', 'alert-digest.ts'), 'utf8');
    const beSql = norm((/`(INSERT INTO system_alert_digest[\s\S]*?)`/.exec(src) || [])[1] || '');
    expect(shSql.replace(/;$/, '')).toBe(beSql.replace(/VALUES \(\$1, \$2, \$3::uuid, \$4, \$5\)/, 'VALUES ($1, $2, $3::uuid, $4, $5)'));
    await query(norm(sql!).replace(/:'k'/, `'security-watch:2031-01-03'`).replace(/:'kind'/, `'security-watch'`).replace(/:'s'/, `'보안 감시'`).replace(/:'b'/, `'본문'`));
    expect(await rows('security-watch:2031-01-03')).toEqual([{ dedup_key: 'security-watch:2031-01-03', kind: 'security-watch', hits: 1, subject: '보안 감시', sent: false }]);
  });
});
