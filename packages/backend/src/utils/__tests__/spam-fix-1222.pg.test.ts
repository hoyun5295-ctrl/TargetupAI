// replaces: none
/**
 * ★ 2026-12-22 C202 스팸 문안 고치기 — 실 PostgreSQL 판(설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §5 · §6 · §7-2)
 *   원장 C202-DDL-1 을 이 사본에 그대로 실행한다(DDL 문장도 함께 검증). 바깥 셋(문자 적재 · 통신사 결과 표 · AI)과 운영 경보만 대역.
 *   시간이 드는 자리(30초 · 120초 · 30분 · 60분)는 그 행의 시각을 뒤로 민다.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'crypto';

const ctl = vi.hoisted(() => ({ sent: [] as Array<{ phone: string; cb: string; text: string; type: string; ref: string }>, onSend: null as null | ((n: number) => Promise<void>), code: new Map<string, number>(), alerts: [] as string[], ai: 0 }));
vi.mock('../sms-queue', async (orig) => ({
  ...(await orig() as any),
  insertTestSmsQueue: async (phone: string, cb: string, text: string, type: string, ref: string) => { ctl.sent.push({ phone, cb, text, type, ref }); await ctl.onSend?.(ctl.sent.length); },
}));
vi.mock('../spam-test-queue', async (orig) => ({ ...(await orig() as any), fetchSpamQtmsgRows: async (id: string) => (ctl.code.has(id) ? [{ status_code: ctl.code.get(id) }] : []) }));
vi.mock('../system-alert', async (orig) => ({ ...(await orig() as any), sendSystemAlert: async (o: any) => { ctl.alerts.push(o.dedupKey); return 1; } }));
// AI 대역 — 뜻 확인 = 모두 같음 · 바꿀 말 = 【 】 자리의 「혜택」 → 특전 · 우대 · 이벤트
vi.mock('../agency-send-refine', async (orig) => ({
  ...(await orig() as any),
  callRefineModel: async (system: string, user: string) => {
    ctl.ai += 1;
    const n = Object.fromEntries(Array.from({ length: 40 }, (_x, i) => [String(i + 1), true]));
    if (system.includes('같은 약속')) return { text: JSON.stringify(n), inputTokens: 1, outputTokens: 1 };
    const targets = [...user.matchAll(/【([^】]*)】/g)].map((m) => m[1]);
    return { text: JSON.stringify(Object.fromEntries(targets.map((t, i) => [String(i + 1), ['특전', '우대', '이벤트'].map((w) => t.replace('혜택', w))]))), inputTokens: 1, outputTokens: 1 };
  },
}));

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { SUCCESS_CODES } from '../sms-result-map';
import { resetSpamStampCache, processSpamTestQueue, registerSpamFixLane, autoSpamTestWithRegenerate, spamVerdictOf } from '../spam-test-queue';
import { resetSpamProbeSchemaCache, matchProbeReport } from '../spam-probe';
import { startAgencyDiag, stepAgencyDiag, recoverAgencyHold, releaseAgencyDiag, diagHoldJson } from '../agency-spam-diag';
import { buildSpamBlockHints, readFixParent, spamHintsResponse } from '../spam-diag';
import { buildRenderedSample } from '../agency-send-preview';
import { agencyAdTextApplies } from '../agency-send-optout';
import { getOpt080Number } from '../messageUtils';
import {
  answerFixUrl, fixQueueHeads, fixRunView, listFixRuns, matchFixReport, openFixRound, readFixFacts, readFixRun, readFixRunFor, resetFixSchemaCache, runSpamFixCycle, startFixRun, stopFixRun,
  FIX_CAP_PER_CALLBACK, FIX_LINK_TITLE,
} from '../spam-fix/fix-run';

const CO = randomUUID(); const OTHER = randomUUID();
const US = randomUUID(); const US2 = randomUUID(); const OUS = randomUUID();
const DEV: Record<string, string> = { SKT: '01000001321', KT: '01000001322', LGU: '01000001323' };
const BODY = '[공식몰 혜택]\n겨울 소식을 전해 드립니다\n매장에서 만나요\n무료수신거부 080-000-0000';
type Blocks = (text: string, carrier: string) => boolean;
const ktWord: Blocks = (t, c) => c === 'KT' && t.includes('혜택');

let cbSeq = 0;
/** 시험마다 새 발신번호(하루 상한 · 기억이 시험끼리 얽히지 않게 · 도달 불가 합성 번호) */
async function callback(company = CO): Promise<string> {
  cbSeq += 1;
  const cb = `0222${String(100000 + cbSeq)}`;
  await insertMinimalRow(pool, 'sender_numbers', { company_id: company, phone_number: cb, is_active: true });
  return cb;
}
const start = (o: Partial<Parameters<typeof startFixRun>[0]> & { callback: string }) => startFixRun({ companyId: CO, userId: US, owner: 'card', body: BODY, isAd: true, ...o });
async function begin(o: Partial<Parameters<typeof startFixRun>[0]> & { callback: string }): Promise<string> {
  const r = await start(o);
  if (!r.ok) throw new Error(`${r.code} ${r.error}`);
  return r.id;
}
const probes = async (id: string, round?: number) => (await pool.query(`SELECT * FROM spam_fix_probes WHERE run_id = $1 AND ($2::int IS NULL OR round = $2) ORDER BY round, slot, carrier`, [id, round ?? null])).rows;
const until = async (ok: () => Promise<boolean>) => { for (let i = 0; i < 200; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 20)); } throw new Error('기다림이 끝나지 않았다'); };

/** 열린 묶음에 가짜 통신사의 답을 넣고 판정할 때까지 민다 — 보낸 글마다 전달 성공 · 막지 않는 글과 확인 글은 폰이 보고한다 */
async function answer(id: string, block: Blocks): Promise<void> {
  const run = (await readFixRun(id))!;
  for (const p of await probes(id, run.rounds)) {
    ctl.code.set(String(p.id), SUCCESS_CODES[0]);
    if (p.kind === 'control' || !block(`${p.subject}\n${p.body}`, p.carrier)) {
      expect(await matchFixReport({ devicePhone: p.phone, carrier: p.carrier, messageContent: `[Web발신]\n${p.body}` })).toBe(true);
    }
  }
  const quiet = (await probes(id, run.rounds)).some((p) => !p.phone_at);
  await runSpamFixCycle();   // 통신사 결과를 옮겨 적는다 · 도착하지 않은 글이 있으면 30초 전이라 아직 판정 0 · 모두 도착했으면 바로 닫힌다
  expect((await readFixRun(id))!.openedAtMs !== null).toBe(quiet);
  await pool.query(`UPDATE spam_fix_probes SET ok_at = ok_at - INTERVAL '40 seconds', phone_at = phone_at - INTERVAL '40 seconds' WHERE run_id = $1 AND round = $2`, [id, run.rounds]);
  await runSpamFixCycle();
  expect((await readFixRun(id))!.openedAtMs).toBeNull();
}
/** 마지막 확인(3사 일반 검사)의 결과를 통신사마다 정한다 */
async function settleCheck(id: string, block: Blocks): Promise<boolean> {
  const t = (await pool.query(`SELECT * FROM spam_filter_tests WHERE batch_id = $1 AND status IN ('queued', 'active')`, [id])).rows[0];
  if (!t) return false;
  const text = `${t.subject ?? ''}\n${t.message_content_lms || t.message_content_sms}`;
  for (const r of (await pool.query(`SELECT id, carrier FROM spam_filter_test_results WHERE test_id = $1`, [t.id])).rows) {
    const b = block(text, r.carrier);
    await pool.query(`UPDATE spam_filter_test_results SET received = $2, result = $3 WHERE id = $1`, [r.id, !b, b ? 'blocked' : 'pass']);
  }
  await pool.query(`UPDATE spam_filter_tests SET status = 'completed', completed_at = NOW() WHERE id = $1`, [t.id]);
  return true;
}
/** 마지막 확인을 걸기 바로 전으로(묶음은 모두 도착해 닫힘 · 등록된 검사 0) */
async function beforeCheck(id: string): Promise<void> {
  await openFixRound(id); await answer(id, () => false);
  await pool.query(`DELETE FROM spam_filter_test_results WHERE test_id IN (SELECT id FROM spam_filter_tests WHERE batch_id = $1)`, [id]);
  await pool.query(`DELETE FROM spam_filter_tests WHERE batch_id = $1`, [id]);
  expect((await readFixRun(id))!.status).toBe('running');
}
/** 끝날 때까지 돌린다(물음이 뜨면 멈춘다) */
async function drive(id: string, block: Blocks): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const r = (await readFixRun(id))!;
    if (r.status !== 'running') return;
    if ((await fixQueueHeads()).some((h) => h.id === id)) { expect(await openFixRound(id)).toBe(true); await answer(id, block); continue; }
    const rev = r.rev;
    await runSpamFixCycle();
    if (await settleCheck(id, block)) { await runSpamFixCycle(); continue; }
    await until(async () => (await readFixRun(id))!.rev > rev);   // 바꿀 말 찾기는 뒤에서 돈다
  }
  throw new Error('끝나지 않았다');
}

beforeAll(async () => {
  process.env.DM_SHORT_LINK_BASE = 'https://hlj.kr';
  for (const id of ['C89-DDL-1', 'C89-DDL-2', 'C89-DDL-3', 'C89-DDL-4', 'C89-DDL-5', 'C98-DDL-2', 'C202-DDL-1']) await pool.query(ledgerBlockSql(id));
  await pool.query(`ALTER TABLE spam_filter_tests ADD COLUMN IF NOT EXISTS diag_of uuid NULL`);
  await pool.query(`ALTER TABLE companies ADD COLUMN IF NOT EXISTS spam_diag_enabled boolean NOT NULL DEFAULT false`);
  resetSpamStampCache(); resetSpamProbeSchemaCache(); resetFixSchemaCache();
  for (const [co, users] of [[CO, [US, US2]], [OTHER, [OUS]]] as const) {
    await insertMinimalRow(pool, 'companies', { id: co, spam_diag_enabled: true });
    for (const u of users) await insertMinimalRow(pool, 'users', { id: u, company_id: co, user_type: 'user', is_active: true, login_id: `t-1222-${u.slice(0, 8)}` });
  }
  await pool.query(`UPDATE spam_filter_devices SET is_active = false`);
  for (const [carrier, phone] of Object.entries(DEV)) await pool.query(`INSERT INTO spam_filter_devices (device_id, carrier, phone, is_active) VALUES ($1, $2, $3, true)`, [`dev-1222-${carrier}`, carrier, phone]);
});
beforeEach(async () => {
  ctl.sent.length = 0; ctl.alerts.length = 0; ctl.onSend = null; ctl.ai = 0;
  await pool.query(`UPDATE spam_fix_runs SET status = 'done', round_opened_at = NULL WHERE status <> 'done'`);
  await pool.query(`UPDATE spam_filter_tests SET status = 'completed' WHERE status IN ('queued', 'active')`);
  await pool.query(`UPDATE companies SET spam_diag_enabled = true WHERE id = ANY($1::uuid[])`, [[CO, OTHER]]);
});

describe('처음부터 끝까지', () => {
  it('막는 말을 찾아 그 말만 바꾼다 · 마지막 확인 = 자동 무료 3사 검사 · 차감 0 · 기억 → 다음 글은 묶음 하나로 끝난다 · 다른 회사는 그 기억을 못 본다', async () => {
    const cb = await callback();
    const id = await begin({ callback: cb });
    await drive(id, ktWord);
    const r = (await readFixRun(id))!;
    expect([r.status, r.endKind, r.resultText]).toEqual(['done', 'found', BODY.replace('혜택', '특전')]);
    const checks = (await pool.query(`SELECT source, variant_id, status FROM spam_filter_tests WHERE batch_id = $1`, [id])).rows;
    expect(checks).toEqual([{ source: 'auto_ai_free', variant_id: 'FIX1', status: 'completed' }]);
    expect(Number((await pool.query(`SELECT COUNT(*) AS n FROM balance_transactions WHERE company_id = $1`, [CO])).rows[0].n)).toBe(0);
    // 폰에 나간 글 = 켜진 시험폰 셋 · 고른 발신번호로만 · 묶음마다 확인 글이 마지막
    expect(new Set(ctl.sent.map((s) => s.cb))).toEqual(new Set([cb]));
    expect(ctl.sent.every((s) => Object.values(DEV).includes(s.phone))).toBe(true);
    expect(ctl.sent[ctl.sent.length - 1].text).toMatch(/^\[한줄로 검사 확인\] [A-Z]{4}\d\d$/);
    // 화면
    const v = await fixRunView(r);
    expect(v.end).toMatchObject({ kind: 'found', body: BODY.replace('혜택', '특전'), carriers: ['SKT', 'KT', 'LG U+'] });
    expect(v.end!.fixes).toHaveLength(1);
    expect((await listFixRuns(CO, US))[0]).toMatchObject({ id, title: '[공식몰 혜택]', endKind: 'found' });
    expect(await listFixRuns(CO, US2)).toEqual([]);
    expect(await readFixRunFor(id, CO, US2)).toBeNull();
    expect(await readFixRunFor(id, OTHER, null)).toBeNull();
    // 기억 = 이 회사 · 이 발신번호만
    const f = await readFixFacts(CO, cb);
    expect(f.blocked).toContain('혜택');
    expect(f.swaps).toContainEqual({ expr: '혜택', to: '특전' });
    expect((await readFixFacts(OTHER, cb)).blocked).toEqual([]);
    expect((await readFixFacts(CO, await callback())).blocked).toEqual([]);
    const second = await begin({ callback: cb, body: '새해 혜택을 준비했습니다\n매장에서 만나요\n무료수신거부 080-000-0000' });
    await drive(second, ktWord);
    const s = (await readFixRun(second))!;
    expect([s.endKind, s.rounds]).toEqual(['found', 1]);
    expect(s.resultText).toBe('새해 특전을 준비했습니다\n매장에서 만나요\n무료수신거부 080-000-0000');
  });

  it('막는 부분이 주소 = 묻고 멈춘다 → [바꾸기] = 같은 곳으로 가는 짧은 주소 → 찾음 · [그대로 두기] = 못 찾음 · 링크 0 · 30분 지나면 멈춤', async () => {
    const block: Blocks = (t, c) => c === 'KT' && t.includes('tinyurl');
    const body = '겨울 소식\n보러 가기 https://tinyurl.example/zz9\n무료수신거부 080-000-0000';
    const links = async () => (await pool.query(`SELECT target_url FROM dm_custom_short_links WHERE company_id = $1 AND title = $2`, [CO, FIX_LINK_TITLE])).rows;
    const yes = await begin({ callback: await callback(), body });
    await drive(yes, block);
    let r = (await readFixRun(yes))!;
    expect(r.status).toBe('asking');
    expect((await fixRunView(r)).ask).toMatchObject({ urls: ['https://tinyurl.example/zz9'], carriers: ['KT'] });
    expect(await links()).toEqual([]);   // 묻기 전에는 만들지 않는다
    expect(await answerFixUrl(yes, true)).toBe(true);
    expect(await answerFixUrl(yes, true)).toBe(false);   // 두 번 누름 = 링크 하나
    expect(await links()).toEqual([{ target_url: 'https://tinyurl.example/zz9' }]);
    await drive(yes, block);
    r = (await readFixRun(yes))!;
    expect(r.endKind).toBe('found');
    expect(r.resultText).toMatch(/^겨울 소식\n보러 가기 https:\/\/hlj\.kr\/\S+\n무료수신거부 080-000-0000$/);

    const keep = await begin({ callback: await callback(), body });
    await drive(keep, block);
    expect(await answerFixUrl(keep, false)).toBe(true);
    expect((await readFixRun(keep))!.endKind).toBe('not_found');
    expect(await links()).toHaveLength(1);

    const late = await begin({ callback: await callback(), body });
    await drive(late, block);
    await pool.query(`UPDATE spam_fix_runs SET ask_expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [late]);
    expect(await answerFixUrl(late, true)).toBe(false);
    await runSpamFixCycle();
    expect((await readFixRun(late))!).toMatchObject({ status: 'done', endKind: 'stopped', endText: '시간이 지나 멈췄어요. 다시 시작해 주세요.' });
  });
});

describe('차례 · 겹침', () => {
  it('같은 일감을 둘이 함께 열어도 묶음 하나 · 묶음이 도는 동안 일반 검사는 기다리고 닫힌 뒤 나간다', async () => {
    registerSpamFixLane({ heads: fixQueueHeads, busy: async () => (await pool.query(`SELECT 1 FROM spam_fix_runs WHERE round_opened_at > NOW() - INTERVAL '3 minutes' LIMIT 1`)).rows.length > 0, open: openFixRound });
    try {
      const id = await begin({ callback: await callback() });
      const won = await Promise.all([openFixRound(id), openFixRound(id)]);
      expect(won.filter(Boolean)).toHaveLength(1);
      expect((await readFixRun(id))!.rounds).toBe(1);
      const n = ctl.sent.length;
      expect(n).toBe((await probes(id)).length);
      const cb = await callback();
      const t = randomUUID();
      await pool.query(`INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_sms, message_hash, status, source) VALUES ($1, $2, $3, $4, '가나다', $5, 'queued', 'manual')`, [t, CO, US, cb, `h-${t.slice(0, 8)}`]);
      await processSpamTestQueue();
      expect((await pool.query(`SELECT status FROM spam_filter_tests WHERE id = $1`, [t])).rows[0].status).toBe('queued');
      expect(ctl.sent.length).toBe(n);
      // 닫지 못한 묶음 하나가 모든 검사를 세우지 않는다(3분)
      await pool.query(`UPDATE spam_fix_runs SET round_opened_at = NOW() - INTERVAL '4 minutes' WHERE id = $1`, [id]);
      await processSpamTestQueue();
      expect((await pool.query(`SELECT status FROM spam_filter_tests WHERE id = $1`, [t])).rows[0].status).not.toBe('queued');
    } finally { registerSpamFixLane(null); }
  });

  it('회사당 한 건 — 같은 글을 두 번 누르면 같은 일감 · 다른 글 = 바쁨(자기 일감이면 그 번호) · 발신번호 하루 상한 · 스위치 꺼짐 · 등록 안 된 번호 · 고쳐 주지 않는 글 = 문자 0', async () => {
    const cb = await callback();
    const [a, b] = await Promise.all([start({ callback: cb }), start({ callback: cb })]);
    expect(a.ok && b.ok && a.id === b.id).toBe(true);
    const id = (a as any).id as string;
    expect(await start({ callback: cb, body: `${BODY}\n다른 글` })).toMatchObject({ ok: false, code: 'busy', runId: id });
    const other = await start({ callback: cb, userId: US2 });
    expect(other).toMatchObject({ ok: false, code: 'busy' });
    expect((other as any).runId).toBeUndefined();   // 남의 일감은 열어 주지 않는다
    await stopFixRun(id);
    for (let i = 1; i < FIX_CAP_PER_CALLBACK; i++) await stopFixRun(await begin({ callback: cb }));
    expect(await start({ callback: cb })).toMatchObject({ ok: false, code: 'cap' });
    expect(await start({ callback: '0299999999' })).toMatchObject({ ok: false, code: 'callback' });
    expect(await start({ callback: await callback(), body: '무직자 대출 가능\n무료수신거부 080-000-0000' })).toMatchObject({ ok: false, code: 'refused' });
    expect(await start({ callback: await callback(), body: '  \n ' })).toMatchObject({ ok: false, code: 'empty' });
    await pool.query(`UPDATE companies SET spam_diag_enabled = false WHERE id = $1`, [CO]);
    expect(await start({ callback: await callback() })).toMatchObject({ ok: false, code: 'off' });
    expect(ctl.sent).toEqual([]);
  });
});

describe('멈춤 = 그 뒤로 나가는 글 0', () => {
  it('묶음을 보내는 중에 [그만하기] · 회사 스위치 끔 → 남은 글은 나가지 않는다', async () => {
    const a = await begin({ callback: await callback() });
    ctl.onSend = async (n) => { if (n === 2) await stopFixRun(a); };
    await openFixRound(a);
    expect(ctl.sent).toHaveLength(2);
    expect((await readFixRun(a))!).toMatchObject({ status: 'done', endKind: 'stopped', endText: '그만했어요.' });
    ctl.sent.length = 0;
    const b = await begin({ callback: await callback() });
    ctl.onSend = async (n) => { if (n === 3) await pool.query(`UPDATE companies SET spam_diag_enabled = false WHERE id = $1`, [CO]); };
    await openFixRound(b);
    expect(ctl.sent).toHaveLength(3);
    expect((await readFixRun(b))!.endKind).toBe('stopped');
  });
  it('줄에 선 마지막 확인도 함께 닫는다 · 한 시간이 지난 일감 = 멈춤', async () => {
    const a = await begin({ callback: await callback() });
    await openFixRound(a); await answer(a, () => false);
    await runSpamFixCycle();
    expect((await pool.query(`SELECT status FROM spam_filter_tests WHERE batch_id = $1`, [a])).rows).toEqual([{ status: 'queued' }]);
    await stopFixRun(a);
    expect((await pool.query(`SELECT status FROM spam_filter_tests WHERE batch_id = $1`, [a])).rows).toEqual([{ status: 'completed' }]);
    // 걸려고 상태를 읽은 뒤 [그만하기]가 먼저 닫음 = 등록 0(닫는 쪽 행 잠금을 쥔 채 일꾼을 돌린다)
    const c = await begin({ callback: await callback() });
    await beforeCheck(c);
    const hold = await pool.connect();
    try {
      await hold.query('BEGIN');
      await hold.query(`SELECT 1 FROM spam_fix_runs WHERE id = $1 FOR UPDATE`, [c]);
      const cycle = runSpamFixCycle();
      await until(async () => (await pool.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%spam_fix_runs%FOR UPDATE%'`)).rows.length > 0);
      await hold.query(`UPDATE spam_fix_runs SET status = 'done', end_kind = 'stopped', rev = rev + 1 WHERE id = $1`, [c]);
      await hold.query('COMMIT');
      await cycle;
    } finally { hold.release(); }
    expect((await pool.query(`SELECT 1 FROM spam_filter_tests WHERE batch_id = $1`, [c])).rows).toEqual([]);
    const b = await begin({ callback: await callback() });
    await pool.query(`UPDATE spam_fix_runs SET created_at = NOW() - INTERVAL '61 minutes' WHERE id = $1`, [b]);
    await runSpamFixCycle();
    expect((await readFixRun(b))!).toMatchObject({ status: 'done', endKind: 'stopped' });
  });
});

describe('폰 보고', () => {
  it('답이 없으면 막힘으로 적지 않는다 — 120초 뒤 모름 · 단말 확인 경보 · 한 번 더 보내고 끝(응답 없음) · 기억 0', async () => {
    const cb = await callback();
    const id = await begin({ callback: cb });
    for (const round of [1, 2]) {
      await openFixRound(id);
      for (const p of await probes(id, round)) ctl.code.set(String(p.id), SUCCESS_CODES[0]);
      await pool.query(`UPDATE spam_fix_runs SET round_opened_at = NOW() - INTERVAL '121 seconds' WHERE id = $1`, [id]);
      await runSpamFixCycle();
    }
    expect((await readFixRun(id))!).toMatchObject({ status: 'done', endKind: 'no_reply', rounds: 2 });
    expect(new Set((await probes(id)).map((p) => p.result))).toEqual(new Set(['unknown']));
    expect(ctl.alerts.some((k) => k === `spam-probe-device:KT:${DEV.KT}`)).toBe(true);
    expect((await readFixFacts(CO, cb)).blocked).toEqual([]);
  });

  it('닫힌 묶음에 늦게 온 보고 = 그 답과 기억을 통과로 고친다 · 하루 뒤에 와도 시험 글로 알아보되 답은 그대로 · 다른 폰 번호의 번호표는 우리 것이 아니다', async () => {
    const cb = await callback();
    const id = await begin({ callback: cb });
    // 막힌 말을 하나로 좁힐 때까지(그때 기억이 적힌다)
    const fact = async () => (await pool.query(`SELECT * FROM spam_fix_facts WHERE probe_run_id = $1 AND expr = '혜택' AND kind = 'alone'`, [id])).rows[0];
    for (let i = 0; i < 4 && !(await fact()); i++) { await openFixRound(id); await answer(id, ktWord); }
    const f = await fact();
    expect(f).toMatchObject({ carrier: 'KT', verdict: 'blocked', callback: cb });
    const find = async () => (await probes(id, f.probe_round)).find((p) => p.slot === f.probe_slot && p.carrier === 'KT')!;
    const late = await find();
    expect(late.result).toBe('blocked');
    const report = { devicePhone: DEV.KT, carrier: 'KT', messageContent: `[Web발신]\n${late.body}` };
    expect(await matchFixReport({ ...report, devicePhone: DEV.SKT })).toBe(false);
    await pool.query(`UPDATE spam_fix_probes SET decided_at = decided_at - INTERVAL '1 day' WHERE id = $1`, [late.id]);
    expect(await matchFixReport(report)).toBe(true);
    expect((await find()).result).toBe('blocked');
    await pool.query(`UPDATE spam_fix_probes SET decided_at = NOW() WHERE id = $1`, [late.id]);
    expect(await matchFixReport(report)).toBe(true);
    expect((await find()).result).toBe('pass');
    expect((await fact()).verdict).toBe('pass');
  });

  it('확인 글은 일반 검사의 확인 문자로 읽히지 않는다(먼저 보는 길이 none) · 고객 글은 어느 쪽도 아니다', async () => {
    const id = await begin({ callback: await callback() });
    await openFixRound(id);
    const c = (await probes(id)).find((p) => p.kind === 'control' && p.carrier === 'KT')!;
    expect(await matchProbeReport({ devicePhone: DEV.KT, carrier: 'KT', messageContent: `[Web발신]\n${c.body}` })).toBe('none');
    expect(await matchFixReport({ devicePhone: DEV.KT, carrier: 'KT', messageContent: `[Web발신]\n${c.body}` })).toBe(true);
    expect(await matchFixReport({ devicePhone: DEV.KT, carrier: 'KT', messageContent: `[Web발신]\n${BODY}` })).toBe(false);
  });
});

describe('검사 창 · 대행', () => {
  /** 막힌 부모 검사(KT 만 막힘 · 저장 글 = 렌더 끝난 글) */
  async function parent(cb: string, o: { source?: string; user?: string } = {}): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_lms, subject, message_hash, status, source, first_recipient, completed_at) VALUES ($1, $2, $3, $4, $5, '겨울 소식', $6, 'completed', $7, '{}', NOW())`,
      [id, CO, o.user ?? US, cb, BODY, `h-${id.slice(0, 8)}`, o.source ?? 'manual'],
    );
    for (const [carrier, phone] of Object.entries(DEV)) {
      const b = carrier === 'KT';
      await pool.query(`INSERT INTO spam_filter_test_results (test_id, carrier, message_type, phone, received, result) VALUES ($1, $2, 'LMS', $3, $4, $5)`, [id, carrier, phone, !b, b ? 'blocked' : 'pass']);
    }
    return id;
  }

  it('검사 창 = 자기가 건 막힌 검사에서만 · 막힌 통신사만 · 검사 응답에 그 일감이 실린다(다른 담당자에게는 번호 0)', async () => {
    const cb = await callback();
    const t = await parent(cb);
    expect(await readFixParent(t, CO, US)).toMatchObject({ id: t, callback: cb, messageType: 'LMS', blocked: ['KT'] });
    expect(await readFixParent(t, CO, US2)).toBeNull();
    expect(await readFixParent(t, OTHER, null)).toBeNull();
    expect(await readFixParent(await parent(cb, { source: 'auto_ai' }), CO, US)).toBeNull();
    const id = await begin({ callback: cb, owner: 'check', parentTestId: t, carriers: ['KT'], lms: true, subject: '겨울 소식' });
    await openFixRound(id);
    expect(new Set((await probes(id)).map((p) => p.carrier))).toEqual(new Set(['KT']));
    const h = (await buildSpamBlockHints(t))!;
    expect((await spamHintsResponse(h, US)).fix).toEqual({ can: true, runId: id });
    expect((await spamHintsResponse(h, US2)).fix).toEqual({ can: true, runId: null });
  });

  /** 대행 접수(문안 버전 3 · 발송 내일) */
  async function request(cb: string, body = BODY): Promise<any> {
    const id = randomUUID();
    await insertMinimalRow(pool, 'agency_send_requests', {
      id, company_id: CO, created_by: US, status: 'testing', source: 'email', content_version: 3, original_content: body, current_content: body, is_ad: true, message_type: 'LMS', subject: '겨울 소식',
      callback_number: cb, manager_phone: '01000000000', phone_column: '전화번호', requested_at: new Date(Date.now() + 86_400_000), lock_token: randomUUID(),
    });
    await insertMinimalRow(pool, 'agency_send_recipients', { request_id: id, row_no: 1, phone: '01000000000', vars: JSON.stringify({ 이름: '가나다' }) });
    return (await pool.query(`SELECT * FROM agency_send_requests WHERE id = $1`, [id])).rows[0];
  }

  it('막힘 → 일감 · 대기 → 묻지 않고 끝까지 → 찾음 = 찾은 글 · 닫는 저장 뒤 되찾기 0 · 대기 저장 전에 죽었으면 일감에서 되찾는다', async () => {
    const cb = await callback();
    const A = `%이름% 고객님\n${BODY}`;
    const row = await request(cb, A);
    const t = await parent(cb, { source: 'auto_ai' });
    const hold = (await startAgencyDiag(row, t, A, 1))!;
    expect(hold).toMatchObject({ parentTestId: t, version: 3, content: A });
    expect(await startAgencyDiag(row, t, A, 1)).toBeNull();   // 문안 버전당 한 번
    expect(await recoverAgencyHold(row)).toMatchObject({ parentTestId: t, version: 3, content: A });
    expect(await stepAgencyDiag(row, hold)).toEqual({ kind: 'wait' });
    const id = (await pool.query(`SELECT id FROM spam_fix_runs WHERE agency_request_id = $1`, [row.id])).rows[0].id as string;
    expect(await readFixRunFor(id, CO, null)).toBeNull();   // 대행 일감은 화면에 없다
    expect((await fixQueueHeads()).find((h) => h.id === id)!.lane).toBe(1);
    await drive(id, ktWord);
    expect((await pool.query(`SELECT variant_id FROM spam_filter_tests WHERE batch_id = $1`, [id])).rows).toEqual([{ variant_id: 'AFX1' }]);
    // 시험 글에는 첫 수신자의 값이 들어간다(자리 글자 그대로 나가지 않는다) · 돌려주는 글은 자리 그대로
    expect((await probes(id)).some((p) => p.body.includes('가나다 고객님'))).toBe(true);
    expect((await probes(id)).some((p) => /%[^%\s]+%/.test(p.body))).toBe(false);
    const step = await stepAgencyDiag(row, hold);
    expect(step).toEqual({ kind: 'found', content: A.replace('혜택', '특전') });
    // 대행 일꾼의 다음 3사 검사(agency-send-worker runSpamRound 와 같은 부름) = 엔진의 마지막 확인을 이어 본다 · 새 검사 0
    const tests = async () => Number((await pool.query(`SELECT COUNT(*) AS n FROM spam_filter_tests WHERE company_id = $1`, [CO])).rows[0].n);
    const before = await tests();
    const sample = await buildRenderedSample({ ...row, current_content: (step as any).content });
    const adText = agencyAdTextApplies({ isAd: row.is_ad, adText: row.ad_text });
    const next = await autoSpamTestWithRegenerate({
      companyId: CO, userId: US, callbackNumber: cb, messageType: 'LMS', subject: sample.subject, variants: [{ variantId: 'agency', messageText: sample.text, subject: sample.subject }],
      isAd: adText, rejectNumber: adText ? await getOpt080Number(US, CO) : '', maxRetries: 0, rendered: true,
    });
    expect(spamVerdictOf(next.variants[0], next.totalTestCount)).toBe('pass');
    expect(await tests()).toBe(before);
    // 접수를 놓친 일꾼 = 닫지 못한다 · 주인 = 닫고 그 뒤 되찾기 0
    const fix = { version: 3, content: (step as any).content, rounds: 1 };
    expect(await releaseAgencyDiag(row, randomUUID(), hold, diagHoldJson(row, null, fix))).toBe(false);
    expect(await recoverAgencyHold(row)).not.toBeNull();
    expect(await releaseAgencyDiag(row, row.lock_token, hold, diagHoldJson(row, null, fix))).toBe(true);
    expect((await pool.query(`SELECT last_test_result FROM agency_send_requests WHERE id = $1`, [row.id])).rows[0].last_test_result).toEqual({ diagFix: fix });
    expect(await recoverAgencyHold(row)).toBeNull();
  });

  it('접수를 취소하면 고치기도 멈춘다 — 보내는 중 = 남은 글 0 · 마지막 확인 등록 0 · 기다리는 일감 = 다음 주기에 닫혀 그 회사의 대행 자리가 빈다', async () => {
    const make = async () => { const cb = await callback(); const row = await request(cb); expect(await startAgencyDiag(row, await parent(cb, { source: 'auto_ai' }), BODY, 1)).not.toBeNull(); return { row, id: (await pool.query(`SELECT id FROM spam_fix_runs WHERE agency_request_id = $1`, [row.id])).rows[0].id as string }; };
    const cancel = (row: any) => pool.query(`UPDATE agency_send_requests SET status = 'cancelled' WHERE id = $1`, [row.id]);
    const a = await make();
    ctl.onSend = async (n) => { if (n === 2) await cancel(a.row); };
    await openFixRound(a.id);
    expect(ctl.sent).toHaveLength(2);
    expect(await readFixRun(a.id)).toMatchObject({ status: 'done', endKind: 'stopped' });
    ctl.onSend = null;
    const b = await make();   // 앞 접수의 일감이 닫혀 자리가 비었다
    await cancel(b.row); await runSpamFixCycle();
    expect(await readFixRun(b.id)).toMatchObject({ status: 'done', endKind: 'stopped' });
    const c = await make();
    await beforeCheck(c.id);
    await pool.query(`UPDATE agency_send_requests SET content_version = 4 WHERE id = $1`, [c.row.id]);
    await runSpamFixCycle();
    expect((await pool.query(`SELECT 1 FROM spam_filter_tests WHERE batch_id = $1`, [c.id])).rows).toEqual([]);
    expect((await readFixRun(c.id))!.status).toBe('done');
    // 취소가 접수 행을 쥔 사이에 마지막 확인을 걸려 함 = 취소를 기다렸다가 0건
    const d = await make(); await beforeCheck(d.id);
    const hold = await pool.connect();
    try {
      await hold.query('BEGIN');
      await hold.query(`UPDATE agency_send_requests SET status = 'cancelling' WHERE id = $1`, [d.row.id]);
      const cycle = runSpamFixCycle();
      await until(async () => (await pool.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%agency_send_requests%FOR SHARE%'`)).rows.length > 0);
      await hold.query('COMMIT');
      await cycle;
    } finally { hold.release(); }
    expect((await pool.query(`SELECT 1 FROM spam_filter_tests WHERE batch_id = $1`, [d.id])).rows).toEqual([]);
    expect(await readFixRun(d.id)).toMatchObject({ status: 'done', endKind: 'stopped' });
  });

  it('갈래 — 부모가 통과로 바뀜 = 통과 · 못 찾음 · 30분 넘음 = 지금처럼 다듬기(4c) · 그대로 도착 = 그 글로 다시 검사 · 갈래를 정하면 도는 일감을 멈춘다', async () => {
    const cb = await callback();
    const make = async () => { const row = await request(cb); const t = await parent(cb, { source: 'auto_ai' }); const hold = (await startAgencyDiag(row, t, BODY, 1))!; const id = (await pool.query(`SELECT id FROM spam_fix_runs WHERE agency_request_id = $1`, [row.id])).rows[0].id as string; return { row, t, hold, id }; };
    const a = await make();
    expect(await stepAgencyDiag(a.row, a.hold, new Date(Date.now() + 31 * 60_000))).toEqual({ kind: '4c' });
    await pool.query(`UPDATE spam_filter_test_results SET received = true, result = 'pass' WHERE test_id = $1`, [a.t]);
    expect(await stepAgencyDiag(a.row, a.hold)).toEqual({ kind: 'pass' });
    expect(await releaseAgencyDiag(a.row, a.row.lock_token, a.hold, null)).toBe(true);
    expect((await readFixRun(a.id))!).toMatchObject({ status: 'done', endKind: 'stopped', released: true });
    const b = await make();
    await drive(b.id, () => false);
    expect((await readFixRun(b.id))!.endKind).toBe('as_is');
    expect(await stepAgencyDiag(b.row, b.hold)).toEqual({ kind: 'found', content: BODY });
    const c = await make();
    await drive(c.id, (t, x) => x === 'KT' && t.includes('080'));   // 법정 줄이 막힘 = 바꿀 수 없다
    expect((await readFixRun(c.id))!.endKind).toBe('not_found');
    expect(await stepAgencyDiag(c.row, c.hold)).toEqual({ kind: '4c' });
  });
});

describe('DDL 전', () => {
  it('표가 없으면 모든 길이 조용히 건너뛴다 — 시작 = schema · 보고 = 우리 것 아님 · 일꾼 · 줄 = 0 · 대행 = 지금처럼 다듬기', async () => {
    const cb = await callback();
    const row = { id: randomUUID(), content_version: 1, company_id: CO, created_by: US, callback_number: cb, requested_at: new Date(Date.now() + 86_400_000), is_ad: true };
    await pool.query(`ALTER TABLE spam_fix_facts RENAME TO spam_fix_facts_off`);
    resetFixSchemaCache();
    try {
      expect(await start({ callback: cb })).toMatchObject({ ok: false, code: 'schema' });
      expect(await matchFixReport({ devicePhone: DEV.KT, carrier: 'KT', messageContent: '[검사 KQRT12]' })).toBe(false);
      await runSpamFixCycle();
      expect(await fixQueueHeads()).toEqual([]);
      expect(await recoverAgencyHold(row)).toBeNull();
      expect((await buildSpamBlockHints(randomUUID()))).toBeNull();
    } finally {
      await pool.query(`ALTER TABLE spam_fix_facts_off RENAME TO spam_fix_facts`);
      resetFixSchemaCache();
    }
  });
});
