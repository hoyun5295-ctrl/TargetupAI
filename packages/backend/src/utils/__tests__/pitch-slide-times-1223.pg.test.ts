// replaces: none
/**
 * ★ 2026-12-23 C205 맞춤 제안 주소 상세이력 — 실 PostgreSQL 판(원장 C205-DDL-1 을 글자 그대로 돌린다)
 *   0. 칸이 없을 때 = JBN · Team 제안 페이지 그대로 · 맞춤 제안 주소의 쪽별 신호 · 불러오기만 42703(경로는 503)
 *   1. 칸이 있을 때 = 쪽별 합 저장(늦은 옛 신호 · 흐른 시간을 넘는 값은 버림) · 0초 방문 뺀 평균 · 자동 접속 표시
 *   2. 회선 주인 = 적어 둔 값(성공한 것 먼저) · 다른 페이지 기록과 안 섞임
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import { EventEmitter } from 'events';
import net from 'net';
import { pool, query } from '../../config/database';
import { ledgerBlockSql } from './pg/global-setup';
import { recordVisitStart, recordVisitBeat, loadPublicVisits, parseVisitBeat, pitchVisitPage, TEAM_PITCH_VISIT_PAGE } from '../public-visits';
import { pitchIpOwners } from '../watch-alert';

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
});

describe('0. 쪽별 칸 전', () => {
  it('JBN · Team 제안 페이지 = 신호 · 불러오기 그대로 · 맞춤 제안 주소 = 쪽별 신호 · 불러오기만 42703', async () => {
    for (const page of ['jbn', TEAM_PITCH_VISIT_PAGE]) {
      const v = await start(page);
      await beat(v, page, [1, 2]);
      const row = (await loadPublicVisits(page as any, 7, none)).rows.find((r) => r.id === v.id)!;
      expect(row.seconds, page).toBeGreaterThan(0);
      expect(row, page).not.toHaveProperty('slideSeconds');
      expect(row, page).not.toHaveProperty('autoSuspect');
    }
    const p = await start(PITCH);
    await expect(beat(p, PITCH, [1])).rejects.toMatchObject({ code: '42703' });
    await beat(p, PITCH); // 옛 판 페이지(쪽별 없음) = 그대로 쌓인다
    await expect(loadPublicVisits(PITCH, 7, none)).rejects.toMatchObject({ code: '42703' });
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
    expect((await loadPublicVisits(PITCH, 7, none)).rows.find((r) => r.id === p.id)?.slideSeconds).toEqual([10, 20, 0, 40]);
  });
  it('자동 접속 의심 = 2분이 지나도 0초 · 로그인 흔적 없음 · 평균은 0초를 뺀 값', async () => {
    await query(`DELETE FROM public_page_visits`);
    const bot = await start(PITCH, null, 300);
    const mine = await start(PITCH, 'kim', 300);
    const now = await start(PITCH);
    const read = await start(PITCH, null, 300);
    await beat(read, PITCH, [40], 40);
    const out = await loadPublicVisits(PITCH, 7, none);
    const flag = (v: { id: string }) => out.rows.find((r) => r.id === v.id)?.autoSuspect;
    expect([bot, mine, now, read].map(flag)).toEqual([true, false, false, false]);
    expect(out.rows.find((r) => r.id === bot.id)?.slideSeconds).toBeNull();
    expect(out.summary).toMatchObject({ visits: 4, avgSeconds: 40 });
  });
});

describe('2. 회선 주인', () => {
  it('적어 둔 값 · 실패보다 성공한 값 · 다른 페이지 기록은 안 읽는다', async () => {
    const log = (page: string, ip: string, owner: string, ago: number) =>
      query(`INSERT INTO audit_logs (action, target_type, details, created_at) VALUES ('pitch_open', 'pitch_page', $1::jsonb, now() - make_interval(secs => $2))`, [JSON.stringify({ page, ip, owner }), ago]);
    await log('abcdef12', '203.0.113.7', '시험통신', 60);
    await log('abcdef12', '203.0.113.7', '주인 조회 실패', 10);
    await log('12345678', '2001:db8::9', '다른 페이지', 10);
    const m = await pitchIpOwners('abcdef12', ['203.0.113.7', '203.0.113.7', '', '2001:db8::9']);
    expect(m.get('203.0.113.7')).toBe('시험통신');
    expect(m.get('2001:db8::9')).toBe('주인 조회 안 함(IPv4 아님)'); // IPv6 = 바깥 조회 0
    expect(m.size).toBe(2);
    expect((await pitchIpOwners('abcdef12', [])).size).toBe(0);
  });
  it('실패로 적힌 IP 12개 · 앞 10개가 또 실패해도 다음에 열면 뒤 둘을 묻는다 · 알아낸 것은 다시 묻지 않는다', async () => {
    const ips = Array.from({ length: 12 }, (_, i) => `198.51.100.${i + 1}`);
    for (const ip of ips) await query(`INSERT INTO audit_logs (action, target_type, details) VALUES ('pitch_open', 'pitch_page', $1::jsonb)`, [JSON.stringify({ page: 'abcdef12', ip, owner: '주인 조회 실패' })]);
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
      const m = await pitchIpOwners('abcdef12', ips);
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
