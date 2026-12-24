// replaces: none
/**
 * ★ 2026-12-23 C205 맞춤 제안 주소 상세이력 — 실 PostgreSQL 판(원장 C205-DDL-1 을 글자 그대로 돌린다)
 *   0. 칸이 없을 때 = JBN 그대로 · 제안 페이지의 쪽별 신호 · 불러오기만 42703(경로는 503)
 *   1. 칸이 있을 때 = 쪽별 합 저장(늦은 옛 신호 · 흐른 시간을 넘는 값은 버림) · 자동 접속 표시
 *   2. 회선 주인 = 적어 둔 값 · 없거나 실패한 IP 만 다시 조회(★1224 C209 fillIpOwners)
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import { EventEmitter } from 'events';
import net from 'net';
import { pool, query } from '../../config/database';
import { ledgerBlockSql } from './pg/global-setup';
import { recordVisitStart, recordVisitBeat, loadPublicVisits, parseVisitBeat, pitchVisitPage, TEAM_PITCH_VISIT_PAGE } from '../public-visits';
import { fillIpOwners } from '../watch-alert';
import { loadPitchWatch } from '../pitch-watch';

const PITCH = pitchVisitPage('abcdef12');
const start = async (page: string, loginId: string | null = null, ago = 0) => {
  const v = { id: randomUUID(), browserKey: randomUUID() };
  await recordVisitStart({ ...v, page: page as any, src: null, referrerHost: null }, { ip: '203.0.113.7', userAgent: 'Mozilla/5.0 (Windows NT 10.0)', loginId, userType: null });
  if (ago) await query(`UPDATE public_page_visits SET started_at = now() - make_interval(secs => $2), last_seen_at = now() - make_interval(secs => $2) WHERE id = $1`, [v.id, ago]);
  return v;
};
const beat = (v: { id: string; browserKey: string }, page: string, slides?: number[], seconds = 5) =>
  recordVisitBeat(parseVisitBeat({ ...v, page, seconds, maxSlide: 1, slides })!);
const none = async () => new Map();
const saved = async (id: string) => (await query(`SELECT slide_seconds FROM public_page_visits WHERE id = $1`, [id])).rows[0].slide_seconds;

beforeAll(async () => {
  await pool.query(ledgerBlockSql('C145-DDL-2'));
  await pool.query(ledgerBlockSql('C174-DDL-1'));
  await pool.query(`ALTER TABLE public_page_visits DROP COLUMN IF EXISTS slide_seconds`);
  await pool.query(ledgerBlockSql('C209-DDL-1'));
});

describe('0. 쪽별 칸 전', () => {
  it('JBN = 신호 · 불러오기 그대로 · 제안 페이지(맞춤 · Team) = 쪽별 신호 · 불러오기만 42703', async () => {
    const j = await start('jbn');
    await beat(j, 'jbn', [1, 2]);
    expect((await loadPublicVisits('jbn', 7, none)).rows.find((r) => r.id === j.id)!.seconds).toBeGreaterThan(0);
    for (const page of [PITCH, TEAM_PITCH_VISIT_PAGE]) {
      const p = await start(page);
      await expect(beat(p, page, [1]), page).rejects.toMatchObject({ code: '42703' });
      await beat(p, page); // 옛 판 페이지(쪽별 없음) = 그대로 쌓인다
    }
    await expect(loadPitchWatch(7)).rejects.toMatchObject({ code: '42703' });
    await query(`DELETE FROM public_page_visits`);
  });
});

describe('1. 쪽별 칸 뒤', () => {
  beforeAll(async () => { await pool.query(ledgerBlockSql('C205-DDL-1')); });
  it('합이 늘면 바뀌고 · 늦게 닿은 옛 신호와 흐른 시간을 넘는 값은 버린다 · 쪽별 없는 신호는 칸을 안 건드린다', async () => {
    const p = await start(PITCH, null, 100);
    await beat(p, PITCH, [10, 20]);
    expect(await saved(p.id)).toEqual([10, 20]);
    await beat(p, PITCH, [10, 5]);          // 늦게 닿은 옛 신호
    expect(await saved(p.id)).toEqual([10, 20]);
    await beat(p, PITCH, [10, 20, 0, 40]);
    await beat(p, PITCH, [10, 2000]);       // 연 지 100초인데 2010초
    await beat(p, PITCH);
    expect(await saved(p.id)).toEqual([10, 20, 0, 40]);
    expect((await loadPitchWatch(7, 'abcdef12')).rows.find((r) => r.key === p.id)?.visit?.slides).toEqual([10, 20, 0, 40]);
  });
  it('자동 접속 의심 = 2분이 지나도 0초 · 로그인 흔적 없음', async () => {
    await query(`DELETE FROM public_page_visits`);
    const bot = await start(PITCH, null, 300);
    const mine = await start(PITCH, 'kim', 300);
    const now = await start(PITCH);
    const read = await start(PITCH, null, 300);
    await beat(read, PITCH, [40], 40);
    const out = await loadPitchWatch(7, 'abcdef12');
    const flag = (v: { id: string }) => out.rows.find((r) => r.key === v.id)?.visit?.autoSuspect;
    expect([bot, mine, now, read].map(flag)).toEqual([true, false, false, false]);
    expect(out.rows.find((r) => r.key === bot.id)?.visit?.slides).toBeNull();
  });
});

describe('2. 회선 주인', () => {
  it('적어 둔 값은 그대로 · 모르는 IP 만 묻는다 · 빈 값 · 겹친 IP 는 한 번', async () => {
    const m = await fillIpOwners(new Map([['203.0.113.7', '시험통신']]), ['203.0.113.7', '203.0.113.7', '', '2001:db8::9']);
    expect(m.get('203.0.113.7')).toBe('시험통신');
    expect(m.get('2001:db8::9')).toBe('주인 조회 안 함(IPv4 아님)'); // IPv6 = 바깥 조회 0
    expect(m.size).toBe(2);
    expect((await fillIpOwners(new Map(), [])).size).toBe(0);
  });
  it('실패로 적힌 IP 12개 · 앞 10개가 또 실패해도 다음에 열면 뒤 둘을 묻는다 · 알아낸 것은 다시 묻지 않는다', async () => {
    const ips = Array.from({ length: 12 }, (_, i) => `198.51.100.${i + 1}`);
    const failed = new Map(ips.map((ip) => [ip, '주인 조회 실패']));
    let asked: string[] = [];
    let dead = true;                                             // 앞 10개가 답하지 않는 동안
    // 바깥 조회 대신 가짜 응답(문서용 IP)
    const spy = vi.spyOn(net, 'createConnection').mockImplementation((() => {
      const s: any = new EventEmitter();
      Object.assign(s, { setTimeout: () => s, destroy: () => s, write: (q: string) => {
        const ip = q.trim(); asked.push(ip);
        setImmediate(() => {
          if (dead && ips.indexOf(ip) < 10) return s.emit('error', new Error('timeout'));
          s.emit('data', Buffer.from('OrgName: Example Org\nCountry: US\n')); s.emit('end');
        });
        return true;
      } });
      setImmediate(() => s.emit('connect'));
      return s;
    }) as any);
    const open = async () => {
      asked = [];
      const m = await fillIpOwners(failed, ips);
      return ips.filter((ip) => m.get(ip) === 'Example Org · 해외 회선(US)');
    };
    try {
      expect(await open()).toEqual([]);
      expect(asked).toEqual(ips.slice(0, 10));
      expect(await open()).toEqual(ips.slice(10));
      expect(asked).toEqual(expect.arrayContaining(ips.slice(10)));
      expect(asked).toHaveLength(10);
      dead = false;
      await open();
      expect(asked).not.toEqual(expect.arrayContaining([ips[10]]));
      expect(await open()).toEqual(ips);
      await open();
      expect(asked).toEqual([]);
    } finally { spy.mockRestore(); }
  });
});
