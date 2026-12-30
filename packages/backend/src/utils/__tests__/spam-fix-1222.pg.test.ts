// replaces: none
/**
 * ★ 2026-12-22 C202 스팸 문안 고치기 — 실 PostgreSQL 판(★2026-12-27 새 순서 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §20-1)
 *   원장 C202-DDL-1 을 이 사본에 그대로 실행한다(DDL 문장도 함께 검증). 바깥 셋(문자 적재 · 통신사 결과 표 · 글 쓰는 AI)과 운영 경보만 대역.
 *   시간이 드는 자리(30초 · 45초 · 120초 · 30분 · 90분)는 그 행의 시각을 뒤로 민다.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'crypto';

const ctl = vi.hoisted(() => ({
  sent: [] as Array<{ phone: string; cb: string; text: string; type: string; ref: string; subject: string }>, onSend: null as null | ((n: number) => Promise<void>), code: new Map<string, number>(), alerts: [] as string[],
  asked: [] as Array<{ text: { subject: string; body: string }; spent?: ReadonlyArray<unknown>; past?: ReadonlyArray<{ subject: string; body: string; ok: boolean }> }>, write: null as null | ((n: number) => Promise<Array<{ subject: string; body: string; short?: string }> | null>),
}));
vi.mock('../sms-queue', async (orig) => ({
  ...(await orig() as any),
  insertTestSmsQueue: async (phone: string, cb: string, text: string, type: string, ref: string, subject: string) => { ctl.sent.push({ phone, cb, text, type, ref, subject }); await ctl.onSend?.(ctl.sent.length); },
}));
vi.mock('../spam-test-queue', async (orig) => ({ ...(await orig() as any), fetchSpamQtmsgRows: async (id: string) => (ctl.code.has(id) ? [{ status_code: ctl.code.get(id) }] : []) }));
vi.mock('../system-alert', async (orig) => ({ ...(await orig() as any), sendSystemAlert: async (o: any) => { ctl.alerts.push(o.dedupKey); return 1; } }));
// 글 쓰는 AI 대역 — 물을 때마다 네 글(n번째 물음의 k번째 = 「새 글 nk」 · 수신거부 줄은 원문 것) · 쓰기와 검사 규칙은 spam-fix-whole-1227 이 본다
vi.mock('../spam-fix/fix-whole', async (orig) => ({
  ...(await orig() as any),
  fixWhole: async (_who: any, i: any) => {
    ctl.asked.push(i); const n = ctl.asked.length;
    const got = ctl.write ? await ctl.write(n) : [1, 2, 3, 4].map((k) => ({ subject: i.env.lms ? `새 제목 ${n}${k}` : '', body: `새 글 ${n}${k} 안내\n따뜻한 상품이 나왔습니다\n무료수신거부 080-000-0000` }));
    return got && { texts: got, dropped: [] };
  },
}));

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { SUCCESS_CODES } from '../sms-result-map';
import { computeMessageHash, resetSpamStampCache, processSpamTestQueue, registerSpamFixLane, spamQueueHeads } from '../spam-test-queue';
import { resetSpamProbeSchemaCache, matchProbeReport, runSpamProbeCycle } from '../spam-probe';
import { noteAgencySpamHint } from '../agency-spam-diag';
import { buildSpamBlockHints, readFixParent, spamHintsResponse } from '../spam-diag';
import {
  answerFixUrl, fixQueueHeads, fixRunView, listFixRuns, matchFixReport, openFixRound, openFixRun, readFixRun, readFixRunFor, resetFixSchemaCache, runSpamFixCycle, startFixRun, stopFixRun,
  FIX_CAP_PER_CALLBACK, FIX_CAP_TOTAL, FIX_CAP_TRIAL, FIX_LINK_TITLE,
} from '../spam-fix/fix-run';

const CO = randomUUID(); const OTHER = randomUUID();
const US = randomUUID(); const US2 = randomUUID(); const OUS = randomUUID();
const DEV: Record<string, string> = { SKT: '01000001321', KT: '01000001322', LGU: '01000001323' };
const BODY = '[공식몰 혜택]\n겨울 소식을 전해 드립니다\n따뜻한 겨울을 위한 새 상품이 나왔습니다\n매장에서 만나요\n무료수신거부 080-000-0000';
type Blocks = (text: string, carrier: string) => boolean;
const ktWord: Blocks = (t, c) => c === 'KT' && t.includes('혜택');
/** 두 통신사가 막는다 — 글 하나가 두 통이라 보내는 사이가 있다 */
const twoWord: Blocks = (t, c) => c !== 'SKT' && t.includes('혜택');
/** KT 가 원문과 「새 글」 가운데 고른 것 말고는 모두 막는다 */
const ktBut = (...ok: string[]): Blocks => (t, c) => c === 'KT' && !ok.some((x) => t.includes(x));

let cbSeq = 0;
/** 시험마다 새 발신번호(하루 상한이 시험끼리 얽히지 않게 · 도달 불가 합성 번호) */
async function callback(company = CO): Promise<string> {
  cbSeq += 1;
  const cb = `0222${String(100000 + cbSeq)}`;
  await insertMinimalRow(pool, 'sender_numbers', { company_id: company, phone_number: cb, is_active: true });
  return cb;
}
const start = (o: Partial<Parameters<typeof startFixRun>[0]> & { callback: string }) => startFixRun({ companyId: CO, userId: US, owner: 'card', body: BODY, subject: '겨울 소식', isAd: true, fee: 3, ...o });
async function begin(o: Partial<Parameters<typeof startFixRun>[0]> & { callback: string }): Promise<string> {
  const r = await start(o);
  if (!r.ok) throw new Error(`${r.code} ${r.error}`);
  return r.id;
}
const probes = async (id: string) => (await pool.query(`SELECT * FROM spam_fix_probes WHERE run_id = $1 ORDER BY round, slot, carrier`, [id])).rows;
const until = async (ok: () => Promise<boolean>) => { for (let i = 0; i < 200; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 20)); } throw new Error('기다림이 끝나지 않았다'); };
const say = (o: Partial<Parameters<typeof matchFixReport>[0]>) => matchFixReport({ senderClean: '0222000000', devicePhone: DEV.KT, carrier: 'KT', messageType: 'LMS', messageContent: '', receivedAtMs: null, ...o });
/** 폰의 보고 — 그 일감의 발신번호에서 온 그 글 */
const report = async (p: { run_id: string; phone: string; carrier: string; body: string; message_type: 'SMS' | 'LMS' }, o: Partial<Parameters<typeof matchFixReport>[0]> = {}) => say({
  senderClean: (await pool.query(`SELECT callback FROM spam_fix_runs WHERE id = $1`, [p.run_id])).rows[0].callback, devicePhone: p.phone, carrier: p.carrier, messageType: p.message_type, messageContent: `[Web발신]\n${p.body}`, ...o,
});

/** 열린 묶음에 가짜 통신사의 답 — 보낸 글마다 전달 성공 · 막지 않는 글은 폰이 보고한다 */
async function answer(id: string, block: Blocks): Promise<void> {
  const mine = (await probes(id)).filter((p) => p.result === null && p.queued_at);
  for (const p of mine) {
    ctl.code.set(String(p.id), SUCCESS_CODES[0]);
    if (!block(`${p.subject}\n${p.body}`, p.carrier)) expect(await report(p)).toBe(true);
  }
  await runSpamFixCycle();   // 통신사 결과를 옮겨 적는다
  await pool.query(`UPDATE spam_fix_probes SET decided_at = decided_at - INTERVAL '50 seconds', ok_at = ok_at - INTERVAL '50 seconds', phone_at = phone_at - INTERVAL '50 seconds' WHERE run_id = $1 AND result IS NULL`, [id]);
  await runSpamFixCycle();
}
/** 줄에 선 확인(일반 검사)의 결과를 통신사마다 — 막힘 = 확인 중(실제 검사가 닫히는 때와 같다 · 확인 문자의 답은 그 뒤) */
async function settleCheck(id: string, block: Blocks): Promise<boolean> {
  const t = (await pool.query(`SELECT * FROM spam_filter_tests WHERE batch_id = $1 AND status IN ('queued', 'active')`, [id])).rows[0];
  if (!t) return false;
  const text = `${t.subject ?? ''}\n${t.message_content_lms || t.message_content_sms}`;
  for (const r of (await pool.query(`SELECT id, carrier FROM spam_filter_test_results WHERE test_id = $1`, [t.id])).rows) {
    const b = block(text, r.carrier);
    await pool.query(`UPDATE spam_filter_test_results SET received = $2, result = $3 WHERE id = $1`, [r.id, !b, b ? 'unconfirmed' : 'pass']);
  }
  await pool.query(`UPDATE spam_filter_tests SET status = 'completed', completed_at = clock_timestamp() WHERE id = $1`, [t.id]);
  return true;
}
const results = async (id: string) => (await pool.query(`SELECT t.variant_id AS v, x.carrier AS c, x.result AS r FROM spam_filter_tests t JOIN spam_filter_test_results x ON x.test_id = t.id WHERE t.batch_id = $1 ORDER BY t.created_at, x.carrier`, [id])).rows.map((x) => `${x.v} ${x.c} ${x.r}`);
/** 원문 확인까지(막힌 통신사가 정해지고 새 글이 나와 보내기만 남은 때) */
async function ready(id: string, block: Blocks = ktWord): Promise<void> {
  await runSpamFixCycle();
  if (await settleCheck(id, block)) await runSpamFixCycle();
  await until(async () => (await fixQueueHeads()).some((h) => h.id === id));
}
/** 끝날 때까지 돌린다(물음이 뜨면 멈춘다) · alive = 폰이 확인 문자에 답하는가 */
async function drive(id: string, block: Blocks, alive = true): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const r = (await readFixRun(id))!;
    if (r.status !== 'running') return;
    if ((await fixQueueHeads()).some((h) => h.id === id)) { expect(await openFixRound(id)).toBe(true); await answer(id, block); continue; }
    await runSpamFixCycle();
    if (await settleCheck(id, block)) { await runSpamFixCycle(); continue; }
    await new Promise((x) => setTimeout(x, 30));   // 글쓰기는 뒤에서 돈다
    if (i > 8) await pool.query(`UPDATE spam_filter_test_results SET result = $2 WHERE result = 'unconfirmed' AND test_id IN (SELECT id FROM spam_filter_tests WHERE batch_id = $1)`, [id, alive ? 'blocked' : 'error']);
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
  ctl.sent.length = 0; ctl.alerts.length = 0; ctl.onSend = null; ctl.asked.length = 0; ctl.write = null;
  await pool.query(`UPDATE spam_fix_runs SET status = 'done', round_opened_at = NULL WHERE status <> 'done'`);
  await pool.query(`UPDATE spam_filter_tests SET status = 'completed' WHERE status IN ('queued', 'active')`);
  await pool.query(`UPDATE companies SET spam_diag_enabled = true WHERE id = ANY($1::uuid[])`, [[CO, OTHER]]);
});

describe('처음부터 끝까지', () => {
  it('원문 3사 확인 → 새 글 하나를 KT 폰에 → 도착한 글을 나머지 통신사에 = 여섯 통 · 차감 0 · 확인 문자 0(새 글이 와서 폰이 살아 있음을 안다)', async () => {
    const cb = await callback();
    const id = await begin({ callback: cb });
    await runSpamFixCycle();
    expect((await fixRunView((await readFixRun(id))!)).phase).toBe('source');
    await until(async () => ctl.asked.length === 1);   // 원문의 답을 기다리는 동안 이미 쓴다
    expect((await pool.query(`SELECT status, variant_id, source FROM spam_filter_tests WHERE batch_id = $1`, [id])).rows).toEqual([{ status: 'queued', variant_id: 'FIX1', source: 'auto_ai_free' }]);
    await drive(id, ktWord);
    const r = (await readFixRun(id))!;
    expect([r.status, r.endKind, r.resultSubject, r.resultText!.split('\n')[0]]).toEqual(['done', 'found', '새 제목 11', '새 글 11 안내']);
    expect(ctl.sent.map((s) => [s.phone, s.cb, s.type, s.text.split('\n')[0]])).toEqual([[DEV.KT, cb, 'LMS', '(광고) 새 글 11 안내']]);   // 실제로 나갈 글 그대로(번호표 0)
    expect(await results(id)).toEqual(['FIX1 KT blocked', 'FIX1 LGU pass', 'FIX1 SKT pass', 'FIX2 LGU pass', 'FIX2 SKT pass']);
    expect((await pool.query(`SELECT source, message_content_lms AS b, subject AS s FROM spam_filter_tests WHERE batch_id = $1 AND variant_id = 'FIX2'`, [id])).rows[0]).toMatchObject({ source: 'spam_diag', b: ctl.sent[0].text, s: ctl.sent[0].subject });
    expect(Number((await pool.query(`SELECT COUNT(*) AS n FROM balance_transactions WHERE company_id = $1`, [CO])).rows[0].n)).toBe(0);
    await pool.query(`UPDATE spam_filter_tests SET completed_at = NOW() - INTERVAL '3 minutes' WHERE batch_id = $1`, [id]);
    expect((await runSpamProbeCycle()).claimed).toBe(0);
    const v = await fixRunView(r);
    expect(v).toMatchObject({ sent: 6, max: 8, phase: null, end: { kind: 'found', body: r.resultText, subject: '새 제목 11', carriers: ['SKT', 'KT', 'LG U+'], retry: false } });
    expect((await listFixRuns(CO, US))[0]).toMatchObject({ id, title: '[공식몰 혜택]', endKind: 'found' });
    expect(await listFixRuns(CO, US2)).toEqual([]);
    expect(await readFixRunFor(id, CO, US2)).toBeNull();
    expect(await readFixRunFor(id, OTHER, null)).toBeNull();
  });
  it('막히면 다음 글을 한 통씩 → 셋째에 찾음 = 여덟 통 · 써 둔 글이 모자라면 막힌 글을 알려 주고 다시 쓴다 · 셋이 모두 막히면 확인 문자의 답까지 보고 못 찾음 · 폰이 답하지 않으면 응답 없음', async () => {
    const id = await begin({ callback: await callback() });
    await drive(id, ktBut('새 글 13'));
    expect((await readFixRun(id))!).toMatchObject({ endKind: 'found', rounds: 3 });
    expect((await fixRunView((await readFixRun(id))!)).sent).toBe(8);
    expect(ctl.asked.map((x) => x.spent!.length)).toEqual([0]);
    ctl.asked.length = 0; ctl.write = async (n) => [{ subject: '새 제목', body: `새 글 ${n}1 하나씩\n무료수신거부 080-000-0000` }];
    const more = await begin({ callback: await callback() });
    await drive(more, ktBut('새 글 21'));
    expect([(await readFixRun(more))!.endKind, ctl.asked.map((x) => x.spent!.length)]).toEqual(['found', [0, 1]]);
    ctl.write = null;
    const no = await begin({ callback: await callback() });
    await drive(no, ktBut());
    expect((await readFixRun(no))!).toMatchObject({ endKind: 'not_found', endText: '도착하는 글을 찾지 못했어요. 다르게 쓴 글 3개를 보내 봤지만 KT에서 막혔어요.' });
    const dead = await begin({ callback: await callback() });
    await drive(dead, ktBut(), false);
    expect((await readFixRun(dead))!.endKind).toBe('no_reply');
  });
  it('바탕이 되는 글 = 이 회사가 보내 본 글만 · 세 통신사에 모두 도착한 것과 막힌 것 · 최근 것부터 · 다른 회사 · 다른 유형 · 못 가린 검사 · 한 통신사만 물은 검사 · 90일이 지난 것은 없다', async () => {
    const put = async (name: string, res: Record<string, string>, o: { co?: string; us?: string; sms?: boolean; source?: string; days?: number } = {}) => {
      const t = randomUUID(); const type = o.sms ? 'SMS' : 'LMS';
      await pool.query(`INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_sms, message_content_lms, message_hash, status, source, created_at) VALUES ($1, $2, $3, '0222000000', $4, $5, $6, 'completed', $7, NOW() - $8::int * INTERVAL '1 day')`,
        [t, o.co ?? CO, o.us ?? US, o.sms ? name : null, o.sms ? null : name, `h-${t.slice(0, 8)}`, o.source ?? null, o.days ?? 1]);
      for (const [c, v] of Object.entries(res)) await pool.query(`INSERT INTO spam_filter_test_results (test_id, carrier, message_type, phone, received, result) VALUES ($1, $2, $3, $4, $5, $6)`, [t, c, type, DEV[c], v === 'pass', v]);
    };
    const ok = { SKT: 'pass', KT: 'pass', LGU: 'pass' };
    await put('바탕 도착', ok, { days: 3 }); await put('바탕 막힘', { ...ok, KT: 'blocked' }, { days: 2 });
    await put('바탕 다른 회사', ok, { co: OTHER, us: OUS }); await put('바탕 단문', ok, { sms: true }); await put('바탕 확인 중', { ...ok, KT: 'unconfirmed' }); await put('바탕 한 곳', { KT: 'pass' }); await put('바탕 확인 판', ok, { source: 'spam_diag' }); await put('바탕 옛 글', ok, { days: 91 });
    ctl.write = async () => ['가', '나'].map((x) => ({ subject: `바탕 제목 ${x}`, body: `바탕 새 글 ${x}\n무료수신거부 080-000-0000` }));
    const id = await begin({ callback: await callback() });
    await drive(id, (t, c) => c === 'KT' && !t.includes('새 글 나'));
    expect((await readFixRun(id))!.endKind).toBe('found');
    const seen = (n: number) => ctl.asked[n].past!.filter((x) => x.body.includes('바탕')).map((x) => [x.subject, x.body.split('\n')[0], x.ok]);
    expect(seen(0)).toEqual([['', '바탕 막힘', false], ['', '바탕 도착', true]]);
    // 앞서 찾은 글 · 새로 썼지만 막힌 글도 다음 고치기의 바탕이 된다
    const again = await begin({ callback: await callback() }); await runSpamFixCycle(); await until(async () => ctl.asked.length === 2); await stopFixRun(again);
    expect(seen(1)).toEqual([['바탕 제목 나', '바탕 새 글 나', true], ['(광고) 바탕 제목 가', '(광고) 바탕 새 글 가', false], ['', '바탕 막힘', false], ['', '바탕 도착', true]]);
  });
  it('원문이 도착하면 세 통에 끝 · 그때 쓰던 새 글은 버린다 · 단문은 제목 없이 단문으로 · 긴 글에 제목이 없으면 시작하지 않는다', async () => {
    const id = await begin({ callback: await callback() });
    await drive(id, () => false);
    expect((await readFixRun(id))!).toMatchObject({ endKind: 'as_is', resultText: BODY, resultSubject: '겨울 소식' });
    expect(ctl.sent).toEqual([]);
    const sms = await begin({ callback: await callback(), subject: '', body: '겨울 혜택 12/31까지\n무료수신거부 080-000-0000' });
    await drive(sms, ktWord);
    expect(new Set(ctl.sent.map((s) => `${s.type}|${s.subject}`))).toEqual(new Set(['SMS|']));
    expect((await readFixRun(sms))!).toMatchObject({ endKind: 'found', resultSubject: '' });
    expect(await start({ callback: await callback(), subject: ' ' })).toMatchObject({ ok: false, code: 'subject' });
  });
  it('오늘 같은 번호로 같은 글이 막힌 검사가 있으면 원문을 다시 보내지 않는다(제목은 보지 않는다 · 검사 창은 제목을 저장하지 않는다) — 덜 끝난 검사 · 다른 글은 근거가 아니다', async () => {
    const seen = async (cb: string, o: { subject?: string | null; kt?: string; body?: string } = {}) => {
      const t = randomUUID(); const body = `(광고)${o.body ?? BODY}`;
      await pool.query(`INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_lms, subject, message_hash, status, source, completed_at) VALUES ($1, $2, $3, $4, $5, $6, $7, 'completed', 'manual', NOW())`, [t, CO, US, `${cb.slice(0, 2)}-${cb.slice(2)}`, body, o.subject === undefined ? '(광고)겨울 소식' : o.subject, computeMessageHash(body)]);
      for (const [c, phone] of Object.entries(DEV)) await pool.query(`INSERT INTO spam_filter_test_results (test_id, carrier, message_type, phone, received, result) VALUES ($1, $2, 'LMS', $3, $4, $5)`, [t, c, phone, c !== 'KT', c === 'KT' ? o.kt ?? 'blocked' : 'pass']);
    };
    const cb = await callback(); await seen(cb);
    const id = await begin({ callback: cb });
    expect((await readFixRun(id))!.state.carriers).toEqual(['KT']);
    await drive(id, ktWord);
    expect([(await readFixRun(id))!.endKind, (await fixRunView((await readFixRun(id))!)).sent]).toEqual(['found', 3]);
    for (const subject of [null, '(광고)다른 제목']) {
      const c = await callback(); await seen(c, { subject }); const x = await begin({ callback: c });
      expect((await readFixRun(x))!.state.carriers).toEqual(['KT']); await stopFixRun(x);
    }
    for (const o of [{ kt: 'unconfirmed' }, { kt: 'pass' }, { body: `${BODY} 더` }]) {
      const c = await callback(); await seen(c, o); const x = await begin({ callback: c });
      expect((await readFixRun(x))!.state.carriers, JSON.stringify(o)).toEqual([]); await stopFixRun(x);
    }
  });
  it('AI 가 답하지 않으면 다시 묻고 세 번이면 멈춘다 — 원문 확인의 답을 잃지 않는다', async () => {
    ctl.write = async () => null;
    const id = await begin({ callback: await callback() });
    await drive(id, ktWord);
    expect((await readFixRun(id))!).toMatchObject({ endKind: 'stopped' }); expect((await readFixRun(id))!.endText).toContain('AI가 답하지 않아');
    expect([ctl.asked.length, ctl.sent.length, (await readFixRun(id))!.state.carriers]).toEqual([3, 0, ['KT']]);
  });
});

describe('단축 URL 먼저(★1227)', () => {
  const body = '겨울 혜택\n보러 가기 https://bit.ly/4CDK3pE\n쿠폰 bit.ly/3YsEZ4M\n무료수신거부 080-000-0000';
  const links = async () => (await pool.query(`SELECT target_url FROM dm_custom_short_links WHERE company_id = $1 AND title = $2 ORDER BY target_url`, [CO, FIX_LINK_TITLE])).rows.map((x) => x.target_url);
  it('시작할 때 골랐으면 = 묻지 않고 바꾼 글에서 쓴다 · 원문 확인은 원문 그대로', async () => {
    const id = await begin({ callback: await callback(), body, swapLinks: true });
    await drive(id, ktWord);
    expect((await readFixRun(id))!.endKind).toBe('found');
    expect(ctl.asked[0].text.body).toMatch(/^겨울 혜택\n보러 가기 https:\/\/hlj\.kr\/\S+\n쿠폰 hlj\.kr\/\S+\n무료수신거부 080-000-0000$/);
    expect((await pool.query(`SELECT message_content_lms AS b FROM spam_filter_tests WHERE batch_id = $1 AND variant_id = 'FIX1'`, [id])).rows[0].b).toBe(`(광고) ${body}`);
    expect(await links()).toEqual(['https://bit.ly/3YsEZ4M', 'https://bit.ly/4CDK3pE']);
  });
  it('안 골랐으면 원문이 막힌 뒤 묻는다 · 그대로 두면 링크 0 · 바꾸면 그 주소로 · 늦은 답 · 다른 주소의 답은 받지 않는다 · 못 만들면 주소를 두고 쓴다', async () => {
    const had = (await links()).length;
    const id = await begin({ callback: await callback(), body });
    await drive(id, ktWord);
    let r = (await readFixRun(id))!; const ask = (await fixRunView(r)).ask!;
    expect([r.status, ask.urls, ctl.asked.length]).toEqual(['asking', ['https://bit.ly/4CDK3pE', 'bit.ly/3YsEZ4M'], 0]);
    expect(await answerFixUrl(id, true, ['https://bit.ly/4CDK3pE'])).toBe(false);
    expect(await answerFixUrl(id, false, ask.urls)).toBe(true);
    expect(await answerFixUrl(id, true, ask.urls)).toBe(false);
    await drive(id, ktWord);
    expect([(await readFixRun(id))!.endKind, ctl.asked[0].text.body, (await links()).length]).toEqual(['found', body, had]);
    const late = await begin({ callback: await callback(), body: `${body}\n끝` });
    await drive(late, ktWord);
    await pool.query(`UPDATE spam_fix_runs SET ask_expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`, [late]);
    expect(await answerFixUrl(late, true, ask.urls)).toBe(false);
    await runSpamFixCycle();
    r = (await readFixRun(late))!; expect([r.status, r.endKind]).toEqual(['done', 'stopped']);
    const base = process.env.DM_SHORT_LINK_BASE; delete process.env.DM_SHORT_LINK_BASE;
    try {
      ctl.asked.length = 0;
      const none = await begin({ callback: await callback(), body, swapLinks: true });
      await drive(none, ktWord);
      expect([(await readFixRun(none))!.endKind, ctl.asked[0].text.body]).toEqual(['found', body]);
    } finally { process.env.DM_SHORT_LINK_BASE = base; }
    // 단문 = 바꾸면 90바이트를 넘는다 → 만들었던 링크도 되돌린다
    const sms = await begin({ callback: await callback(), subject: '', isAd: false, body: '겨울 회원 혜택을 오늘 매장에서 만나요 따뜻한 새 상품도 모두 준비해 두었습니다 bit.ly/ab', swapLinks: true });
    await drive(sms, ktWord);
    expect(await links()).toHaveLength(had);
  });
});

describe('차례 · 겹침', () => {
  it('같은 일감을 둘이 함께 열어도 묶음 하나 · 묶음이 도는 동안 일반 검사는 기다리고 닫힌 뒤 나간다', async () => {
    registerSpamFixLane({ heads: fixQueueHeads, busy: async () => (await pool.query(`SELECT 1 FROM spam_fix_runs WHERE round_opened_at > NOW() - INTERVAL '3 minutes' LIMIT 1`)).rows.length > 0, open: openFixRound });
    try {
      const id = await begin({ callback: await callback() });
      await ready(id);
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
  it('새 글을 보내는 중에 [그만하기] · 회사 스위치 끔 → 남은 글은 나가지 않는다', async () => {
    const a = await begin({ callback: await callback() });
    await ready(a, twoWord);
    ctl.onSend = async (n) => { if (n === 1) await stopFixRun(a); };
    await openFixRound(a);
    expect(ctl.sent).toHaveLength(1);
    expect((await readFixRun(a))!).toMatchObject({ status: 'done', endKind: 'stopped', endText: '그만했어요.' });
    ctl.sent.length = 0; ctl.onSend = null;
    const b = await begin({ callback: await callback() });
    await ready(b, twoWord);
    ctl.onSend = async (n) => { if (n === 1) await pool.query(`UPDATE companies SET spam_diag_enabled = false WHERE id = $1`, [CO]); };
    await openFixRound(b);
    expect(ctl.sent).toHaveLength(1);
    expect((await readFixRun(b))!.endKind).toBe('stopped');
  });
  it('할 일을 정하는 사이에 앞 쓰기가 끝나면 또 쓰지 않는다 — 옛 상태로 같은 글을 한 번 더 저장하지 않는다(Codex 짧은 글 1R #4)', async () => {
    let done: (v?: unknown) => void = () => {}; const gate = new Promise((r) => { done = r; }); const one = { subject: '새 제목', body: '새 글 하나\n무료수신거부 080-000-0000' };
    ctl.write = async (n) => { if (n === 1) await gate; return [one]; };
    const id = await begin({ callback: await callback() }); const real = pool.query.bind(pool) as any; const texts = async () => (await real(`SELECT jsonb_array_length(state->'texts') AS n FROM spam_fix_runs WHERE id = $1`, [id])).rows[0].n;
    try {
      await runSpamFixCycle(); await until(async () => ctl.asked.length === 1); let armed = true;
      const spy = vi.spyOn(pool, 'query').mockImplementation((async (...a: any[]) => {
        const reads = armed && String(a[1]?.[0]) === id && new Error().stack!.includes('stepRun'); const res = await real(...a);   // 할 일을 정하려고 읽은 그 상태만 늦게 돌려준다
        if (reads) { armed = false; done(); await until(async () => (await texts()) === 1); await new Promise((r) => setTimeout(r, 50)); }
        return res;
      }) as any);
      try { await runSpamFixCycle(); await new Promise((r) => setTimeout(r, 100)); } finally { spy.mockRestore(); }
      expect([armed, ctl.asked.length, await texts()]).toEqual([false, 1, 1]);
    } finally { done(); ctl.write = null; await stopFixRun(id); }
  });
  it('쓰는 중에 [그만하기] = 다 쓴 글을 버린다 · 줄에 싣지 못한 글은 보낸 수로 세지 않고 120초 뒤 답 없음', async () => {
    let done = () => {}; ctl.write = () => new Promise((r) => { done = () => r([{ subject: 'x', body: 'y' }]); });
    const a = await begin({ callback: await callback() });
    await runSpamFixCycle(); await until(async () => ctl.asked.length === 1);
    await stopFixRun(a); done(); await new Promise((r) => setTimeout(r, 60));
    expect((await readFixRun(a))!).toMatchObject({ status: 'done', endKind: 'stopped' }); expect((await readFixRun(a))!.state.texts).toEqual([]);
    ctl.write = null;
    const id = await begin({ callback: await callback() });
    await ready(id, twoWord);
    ctl.onSend = async (n) => { if (n === 2) throw new Error('줄에 싣지 못함'); };
    await openFixRound(id);
    expect((await fixRunView((await readFixRun(id))!)).sent).toBe(3 + 1);
    await answer(id, () => true);
    const said = async () => (await probes(id)).map((p) => [!!p.queued_at, p.result]).sort();
    expect(await said()).toEqual([[false, null], [true, 'blocked']]); expect((await readFixRun(id))!.openedAtMs).not.toBeNull();
    await pool.query(`UPDATE spam_fix_probes SET decided_at = NOW() - INTERVAL '121 seconds' WHERE run_id = $1 AND result IS NULL`, [id]);
    await runSpamFixCycle();
    expect(await said()).toEqual([[false, 'unknown'], [true, 'blocked']]); expect((await readFixRun(id))!.openedAtMs).toBeNull();
  });
  it('줄에 선 확인도 함께 닫는다 · 걸려고 읽은 뒤 [그만하기]가 먼저면 등록 0 · 90분이 지난 일감 · 옛 순서의 일감 = 멈춤', async () => {
    const a = await begin({ callback: await callback() });
    await runSpamFixCycle();
    expect((await pool.query(`SELECT status FROM spam_filter_tests WHERE batch_id = $1`, [a])).rows).toEqual([{ status: 'queued' }]);
    await stopFixRun(a);
    expect((await pool.query(`SELECT status FROM spam_filter_tests WHERE batch_id = $1`, [a])).rows).toEqual([{ status: 'completed' }]);
    const c = await begin({ callback: await callback() });
    await pool.query(`UPDATE spam_fix_runs SET state = state || '{"now":{"text":-1,"to":["SKT","KT","LGU"]}}' WHERE id = $1`, [c]);   // 물을 통신사는 이미 적었다 = 등록만 남은 때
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
    await pool.query(`UPDATE spam_fix_runs SET created_at = NOW() - INTERVAL '91 minutes' WHERE id = $1`, [b]);
    await runSpamFixCycle();
    expect((await readFixRun(b))!).toMatchObject({ status: 'done', endKind: 'stopped' });
    // 배포 때 돌던 옛 꼴(v 1)은 닫히고, 끝난 옛 기록은 그대로 열어 본다
    const v1 = { v: 1, owner: 'card', all: ['SKT', 'KT', 'LGU'], carriers: ['KT'], source: { subject: '', body: BODY }, text: { subject: '', body: BODY }, env: { ad: true, lms: true, opt080: '', sample: null }, round: null, causes: [], end: null };
    const old = await begin({ callback: await callback() });
    await pool.query(`UPDATE spam_fix_runs SET state = $2 WHERE id = $1`, [old, JSON.stringify(v1)]);
    await runSpamFixCycle();
    expect((await readFixRun(old))!).toMatchObject({ status: 'done', endKind: 'stopped' });
    await pool.query(`UPDATE spam_fix_runs SET state = $2, end_kind = 'found', end_text = '도착하는 글을 찾았어요.', result_text = '옛 글' WHERE id = $1`, [old, JSON.stringify({ ...v1, end: { kind: 'found', carriers: [], exprs: [] } })]);
    expect(await fixRunView((await readFixRun(old))!)).toMatchObject({ phase: null, blocked: [], source: { body: BODY }, end: { kind: 'found', body: '옛 글' } });
  });
});

describe('폰 보고 — 글자로 알아본다(번호표 0)', () => {
  it('20초가 지나도 보고가 없으면 다음 글을 보낸다(막힘 확정 전) · 도착하면 바로 나머지 통신사 확인으로 · 앞 글은 계속 가린다 · 늦게 온 도착은 막힘을 고친다 · 하루 뒤에 오면 우리 글로 알아보되 답은 그대로', async () => {
    ctl.write = async () => [1, 2, 3].map((k) => ({ subject: '새 제목', body: `늦은 도착 글 ${k}\n매장에서 만나요\n무료수신거부 080-000-0000` }));   // 이 시험만의 글(같은 폰에 같은 글이 둘이면 뒤의 것이 받는다)
    const id = await begin({ callback: await callback() });
    await ready(id);
    await openFixRound(id);
    const back = (sec: number, who = 'run_id') => pool.query(`UPDATE spam_fix_probes SET decided_at = decided_at - $2::int * INTERVAL '1 second', ok_at = ok_at - $2::int * INTERVAL '1 second', phone_at = phone_at - $2::int * INTERVAL '1 second' WHERE ${who} = $1`, [who === 'id' ? a.id : id, sec]);
    const [a] = await probes(id);
    await back(21); await runSpamFixCycle();
    expect((await fixQueueHeads()).some((h) => h.id === id)).toBe(false);   // 통신사가 아직 받지 않았다 = 줄이 밀린 것 → 더 보내지 않는다
    ctl.code.set(String(a.id), SUCCESS_CODES[0]);
    await runSpamFixCycle(); await runSpamFixCycle();
    expect((await readFixRun(id))!.openedAtMs).toBeNull(); expect((await probes(id)).map((p) => p.result)).toEqual([null]);
    expect((await fixQueueHeads()).some((h) => h.id === id)).toBe(true);
    await openFixRound(id);
    const [, b] = await probes(id); ctl.code.set(String(b.id), SUCCESS_CODES[0]);
    expect(await report(b, { devicePhone: DEV.SKT, carrier: 'SKT' })).toBe(false);   // 그 폰으로 보낸 글이 아니다
    expect(await report(b, { messageContent: `[Web발신]\n${BODY}` })).toBe(false);
    expect(await results(id)).toContain('FIX1 KT unconfirmed');
    expect(await report(b, { messageContent: `[Web발신]\n${b.body.replace(/\n/g, ' ')}` })).toBe(true);   // 줄바꿈이 달라져도
    expect(await results(id)).toContain('FIX1 KT blocked');   // 뒤에 보낸 글이 왔다 = 폰은 살아 있다 → 원문은 막힌 것
    await runSpamFixCycle();
    expect((await readFixRun(id))!.openedAtMs).toBeNull();
    expect((await probes(id)).map((p) => p.result)).toEqual([null, 'pass']);
    expect((await pool.query(`SELECT message_content_lms AS b FROM spam_filter_tests WHERE batch_id = $1 AND variant_id = 'FIX2'`, [id])).rows[0].b).toBe(b.body);
    await back(50); await runSpamFixCycle();
    expect((await probes(id)).map((p) => p.result)).toEqual(['blocked', 'pass']);
    await back(86_400, 'id'); expect(await report(a)).toBe(true); expect((await probes(id)).map((p) => p.result)).toEqual(['blocked', 'pass']);
    await back(-86_400, 'id'); expect(await report(a)).toBe(true); expect((await probes(id)).map((p) => p.result)).toEqual(['pass', 'pass']);
    // LGU 가 그 글을 막으면 도착해 있던 다른 글로 이어 간다(확인을 기다리는 사이 앞 글이 늦게 도착했어도 답은 확인한 글의 것) — 여덟 통이 남지 않았으면 거기서 끝
    await settleCheck(id, (_t, x) => x === 'LGU'); await runSpamFixCycle();
    await pool.query(`UPDATE spam_filter_test_results SET result = 'blocked' WHERE result = 'unconfirmed' AND test_id IN (SELECT id FROM spam_filter_tests WHERE batch_id = $1)`, [id]); await runSpamFixCycle();
    const end = (await readFixRun(id))!;
    expect(end.state.checks.map((x) => x.text)).toEqual([-1, 1]); expect([end.endKind, end.state.end!.carriers]).toEqual(['not_found', ['LGU']]);
  });
  it('찾은 글을 고객이 스팸 검사에 다시 넣으면 그 보고는 그 검사의 것이다(가로채면 멀쩡한 글이 막힘이 된다)', async () => {
    ctl.write = async () => [{ subject: '새 제목', body: '찾은 글 하나\n매장에서 만나요\n무료수신거부 080-000-0000' }];
    const id = await begin({ callback: await callback() });
    await ready(id); await openFixRound(id);
    const [a] = await probes(id);
    const t = randomUUID();
    await pool.query(`INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_lms, message_hash, status, source, created_at) VALUES ($1, $2, $3, $4, $5, $6, 'queued', 'manual', clock_timestamp())`, [t, CO, US, (await readFixRun(id))!.callback, a.body, computeMessageHash(a.body)]);
    await pool.query(`INSERT INTO spam_filter_test_results (test_id, carrier, message_type, phone, received) VALUES ($1, 'KT', 'LMS', $2, false)`, [t, DEV.KT]);
    expect(await report(a)).toBe(true);   // 아직 줄에 선 검사 = 우리가 보낸 글의 보고
    await pool.query(`UPDATE spam_filter_tests SET status = 'active' WHERE id = $1`, [t]);
    expect(await report(a)).toBe(false);
    expect(await report(a, { receivedAtMs: new Date(a.decided_at).getTime() + 1 })).toBe(true);   // 그 검사를 만들기 전에 받은 문자(늦게 닿은 보고)
  });
  it('같은 글이라도 다른 발신번호 · 다른 유형 · 보내기 전에 받은 문자는 우리 글이 아니다(그 일반 검사의 보고를 가로채지 않는다 · Codex 구현 1R)', async () => {
    ctl.write = async () => [{ subject: '새 제목', body: '번호가 다른 글\n매장에서 만나요\n무료수신거부 080-000-0000' }];
    const id = await begin({ callback: await callback() });
    await ready(id); await openFixRound(id);
    const [a] = await probes(id);
    expect(await report(a, { senderClean: '0222999999' })).toBe(false);
    expect(await report(a, { messageType: 'SMS' })).toBe(false);
    expect(await report(a, { receivedAtMs: new Date(a.decided_at).getTime() - 1000 })).toBe(false);
    expect((await probes(id))[0].phone_at).toBeNull();
    expect(await report(a, { receivedAtMs: new Date(a.decided_at).getTime() + 5000 })).toBe(true);
  });
  it('배포 전에 보낸 옛 시험 글(번호표)이 늦게 와도 우리 글로 받는다(일반 검사로 넘기지 않는다 · Codex 구현 1R)', async () => {
    ctl.write = async () => [{ subject: '새 제목', body: '옛 시험 글 자리\n매장에서 만나요\n무료수신거부 080-000-0000' }];
    const id = await begin({ callback: await callback() });
    await ready(id); await openFixRound(id);
    const [a] = await probes(id); await stopFixRun(id);
    // 옛 꼴 둘 = 시험 글 · 폰이 살아 있는지 보던 확인 글(옛 control 행 · 단문)
    for (const [tag, message_type, body] of [['GHJK07', 'LMS', '(광고) [검사 GHJK07]\n안내드립니다.\n무료수신거부 080-000-0000'], ['GHJK99', 'SMS', '[한줄로 검사 확인] GHJK99']] as const) {
      await pool.query(`UPDATE spam_fix_probes SET tag = $2, message_type = $3, body = $4 WHERE id = $1`, [a.id, tag, message_type, body]);
      expect(await report({ ...a, message_type, body })).toBe(true);
      expect(await report({ ...a, message_type, body: body.replace(tag, 'GHJK08') })).toBe(false);
    }
  });
  it('통신사에 폰이 둘이어도 한 대에만 — 글 하나 여덟 통이 그대로다 · 가장 최근에 보고한 폰(Codex 구현 1R)', async () => {
    const two = '01000001399';
    await pool.query(`INSERT INTO spam_filter_devices (device_id, carrier, phone, is_active, last_seen_at) VALUES ('dev-1222-KT2', 'KT', $1, true, NOW())`, [two]);
    try {
      const id = await begin({ callback: await callback() });
      await drive(id, ktWord);
      const r = (await readFixRun(id))!; expect(r.endKind).toBe('found');
      expect((await fixRunView(r)).sent).toBe(6); expect(new Set((await probes(id)).map((p) => p.phone))).toEqual(new Set([two]));
      expect((await pool.query(`SELECT count(*)::int AS n FROM spam_filter_test_results x JOIN spam_filter_tests t ON t.id = x.test_id WHERE t.batch_id = $1`, [id])).rows[0].n).toBe(5);
    } finally { await pool.query(`DELETE FROM spam_filter_devices WHERE device_id = 'dev-1222-KT2'`); }
  });
  it('빈 보고 · 확인 문자 꼴은 우리 글이 아니다', async () => {
    for (const messageContent of ['', '[Web발신]\n', '[Web발신]\n[한줄로 검사 확인] A1B2C3']) expect(await say({ messageContent })).toBe(false);
    expect(await matchProbeReport({ devicePhone: DEV.KT, carrier: 'KT', messageContent: '[Web발신]\n새 글 11 안내' })).toBe('none');
  });
});

describe('무료 체험 검사 창', () => {
  /** 막힌 부모 검사(KT 만 막힘 · 저장 글 = 렌더 끝난 글) */
  async function parent(cb: string, o: { source?: string; user?: string } = {}): Promise<string> {
    const id = randomUUID();
    await pool.query(
      `INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_lms, subject, message_hash, status, source, first_recipient, completed_at) VALUES ($1, $2, $3, $4, $5, '겨울 소식', $6, 'completed', $7, '{}', NOW())`,
      [id, CO, o.user ?? US, cb, BODY, `h-${id.slice(0, 8)}`, o.source ?? 'trial'],
    );
    for (const [carrier, phone] of Object.entries(DEV)) {
      const b = carrier === 'KT';
      await pool.query(`INSERT INTO spam_filter_test_results (test_id, carrier, message_type, phone, received, result) VALUES ($1, $2, 'LMS', $3, $4, $5)`, [id, carrier, phone, !b, b ? 'blocked' : 'pass']);
    }
    return id;
  }

  it('막힌 체험 검사에서만 · 자기 것만 · 막힌 통신사만 · 유료 검사 · 자동 검사 창에는 없다 · 검사 응답에 그 일감이 실린다(다른 담당자에게는 번호 0)', async () => {
    const cb = await callback();
    const t = await parent(cb);
    expect(await readFixParent(t, CO, US)).toMatchObject({ id: t, callback: cb, messageType: 'LMS', blocked: ['KT'], sent: BODY });
    expect(await readFixParent(t, CO, US2)).toBeNull();
    expect(await readFixParent(t, OTHER, null)).toBeNull();
    for (const source of ['manual', 'auto_ai']) {
      const other = await parent(cb, { source });
      expect(await readFixParent(other, CO, US), source).toBeNull();
      expect((await spamHintsResponse((await buildSpamBlockHints(other))!, US)).fix, source).toEqual({ can: false, runId: null });
    }
    const id = await begin({ callback: cb, owner: 'check', parentTestId: t, carriers: ['KT'], lms: true, subject: '겨울 소식' });
    await ready(id);
    expect((await pool.query(`SELECT 1 FROM spam_filter_tests WHERE batch_id = $1`, [id])).rows).toEqual([]);   // 막힌 통신사를 이미 안다 = 원문을 다시 보내지 않는다
    expect((await fixQueueHeads()).find((h) => h.id === id)!.lane).toBe(1);   // 유료 카드 뒤 차례
    await openFixRound(id);
    expect(new Set((await probes(id)).map((p) => p.carrier))).toEqual(new Set(['KT']));
    const h = (await buildSpamBlockHints(t))!;
    expect((await spamHintsResponse(h, US)).fix).toEqual({ can: true, runId: id });
    expect((await spamHintsResponse(h, US2)).fix).toEqual({ can: true, runId: null });
  });

  it('검사마다 한 번 — 답을 냈으면 다시 못 하고(찾음 · 못 찾음) 멈춘 것은 다시 된다 · 나머지 통신사 확인은 검사 줄에서도 유료 뒤(TFX) · 고친 글은 남아 있다', async () => {
    const cb = await callback();
    const t = await parent(cb);
    const o = { callback: cb, owner: 'check' as const, parentTestId: t, carriers: ['KT'], lms: true, subject: '겨울 소식' };
    await stopFixRun(await begin(o));
    expect((await spamHintsResponse((await buildSpamBlockHints(t))!, US)).fix.can).toBe(true);
    const id = await begin(o);
    await ready(id); await openFixRound(id); await answer(id, () => false); await runSpamFixCycle();   // KT 에 도착 → 나머지 통신사 확인을 건다
    const q = (await pool.query(`SELECT id, variant_id, source FROM spam_filter_tests WHERE batch_id = $1`, [id])).rows[0];
    expect(q).toMatchObject({ variant_id: 'TFX1', source: 'spam_diag' });
    expect((await spamQueueHeads()).find((x) => x.id === q.id)!.lane).toBe(1);
    await settleCheck(id, () => false); await runSpamFixCycle();
    const r = (await readFixRun(id))!;
    expect([r.endKind, (await fixRunView(r)).end!.retry]).toEqual(['found', false]);
    expect(await start(o)).toMatchObject({ ok: false, code: 'used' });
    expect((await spamHintsResponse((await buildSpamBlockHints(t))!, US)).fix).toEqual({ can: false, runId: id });
  });

  it('체험 스위치(SPAM_FIX_TRIAL) 기본 꺼짐 = 시작 0 · 켜면 회사 스위치 없이 체험 검사만 열린다(카드는 그대로 닫힘) · 보내는 중에 끄면 멈춘다', async () => {
    await pool.query(`UPDATE companies SET spam_diag_enabled = false WHERE id = $1`, [CO]);
    const cb = await callback();
    const t = await parent(cb);
    const o = { callback: cb, owner: 'check' as const, parentTestId: t, carriers: ['KT'], lms: true, subject: '겨울 소식' };
    expect(await start(o)).toMatchObject({ ok: false, code: 'off' });
    expect((await spamHintsResponse((await buildSpamBlockHints(t))!, US)).fix.can).toBe(false);
    process.env.SPAM_FIX_TRIAL = 'true';
    try {
      expect(await start({ callback: cb })).toMatchObject({ ok: false, code: 'off' });
      const id = await begin({ ...o, carriers: ['KT', 'LGU'] });
      await ready(id);
      ctl.onSend = async (n) => { if (n === 1) delete process.env.SPAM_FIX_TRIAL; };
      await openFixRound(id);
      expect(ctl.sent).toHaveLength(1);
      expect((await readFixRun(id))!.endKind).toBe('stopped');
    } finally { delete process.env.SPAM_FIX_TRIAL; }
  });

  it('★ Codex 1R #6 — 유료 검사 창에서 시작했던 옛 일감 = 배포 뒤 닫는다(줄에 선 그 확인도 · 새 이름표로 한 번 더 걸지 않는다) · 체험에서 시작한 일감은 그대로 돈다', async () => {
    const cb = await callback();
    const old = await begin({ callback: cb, owner: 'check', parentTestId: await parent(cb, { source: 'manual' }), carriers: ['KT'], lms: true, subject: '겨울 소식' });
    await pool.query(`INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_lms, message_hash, status, source, variant_id, batch_id) VALUES ($1, $2, $3, $4, $5, 'h-old', 'queued', 'auto_ai_free', 'FIX1', $6)`, [randomUUID(), CO, US, cb, BODY, old]);
    await runSpamFixCycle();
    expect((await readFixRun(old))!.endKind).toBe('stopped');
    expect((await pool.query(`SELECT variant_id, status FROM spam_filter_tests WHERE batch_id = $1`, [old])).rows).toEqual([{ variant_id: 'FIX1', status: 'completed' }]);
    const mine = await begin({ callback: cb, owner: 'check', parentTestId: await parent(cb), carriers: ['KT'], lms: true, subject: '겨울 소식' });
    await runSpamFixCycle();
    expect((await readFixRun(mine))!.status).toBe('running');
  });

  it('★ Codex 1R #1 — 받는 사람 값이 막는 글 = 그 값 그대로 시험한다(「고객」으로 바꿔 도착으로 읽지 않는다) · 검사한 글과 다르면 시작하지 않는다', async () => {
    const cb = await callback();
    const body = BODY.replace('\n', '\n%기타1% 안내\n'); const real = body.replace('%기타1%', '특가 상담');
    const o = { callback: cb, owner: 'check' as const, parentTestId: await parent(cb), carriers: ['KT'], lms: true, subject: '겨울 소식', body, sample: { '%기타1%': '특가 상담' } };
    expect(await start({ ...o, sent: `${real} 다른 글` })).toMatchObject({ ok: false, code: 'differs' });
    expect(await start({ ...o, sample: {}, sent: `(광고) ${real}` })).toMatchObject({ ok: false, code: 'differs' });
    const id = await begin({ ...o, sent: `(광고) ${real}` });
    ctl.write = async () => [{ subject: '새 제목', body: '새 글 안내\n%기타1% 소식\n무료수신거부 080-000-0000' }];
    await ready(id); await openFixRound(id);
    const bodies = (await probes(id)).map((p) => String(p.body));
    expect(bodies.some((x) => x.includes('특가 상담'))).toBe(true);
    expect(bodies.some((x) => x.includes('고객 소식') || x.includes('%기타1%'))).toBe(false);
    expect(JSON.stringify(await fixRunView((await readFixRun(id))!))).not.toContain('특가 상담');   // 화면에는 고객이 쓴 꼴 그대로
  });

  it('하루 전체 상한 = 유료와 체험을 따로 센다', async () => {
    const fill = async (owner: string, n: number) => {
      for (let k = 0; k < n; k++) await pool.query(`INSERT INTO spam_fix_runs (seed, company_id, user_id, owner, callback, message_type, is_ad, source_text, state, status) VALUES ($1, $2, $3, $4, '0229999999', 'LMS', true, 'x', '{}', 'done')`, [`${owner === 'check' ? 'T' : 'P'}${String.fromCharCode(65 + Math.floor(k / 676), 65 + (Math.floor(k / 26) % 26), 65 + (k % 26))}`, OTHER, OUS, owner]);
    };
    const cb = await callback();
    const t = await parent(cb);
    await fill('check', FIX_CAP_TRIAL);
    try {
      expect(await start({ callback: cb, owner: 'check', parentTestId: t, carriers: ['KT'], lms: true })).toMatchObject({ ok: false, code: 'cap' });
      const paid = await start({ callback: cb });
      expect(paid.ok).toBe(true);
      await stopFixRun((paid as any).id);
      await fill('card', FIX_CAP_TOTAL);
      expect(await start({ callback: cb })).toMatchObject({ ok: false, code: 'cap' });
      expect(ctl.alerts.filter((k) => k.startsWith('spam-fix-cap:')).map((k) => k.split(':')[1])).toEqual(['check', 'card']);
    } finally { await pool.query(`DELETE FROM spam_fix_runs WHERE company_id = $1 AND callback = '0229999999'`, [OTHER]); }
  });
});

describe('대행발송 = 고치기와 끊음', () => {
  it('처음 막힌 검사만 문안 버전마다 한 번 적는다 · 배포 때 돌던 옛 대행 일감은 닫힌다(시험 글 0)', async () => {
    const cb = await callback();
    const req = randomUUID();
    await insertMinimalRow(pool, 'agency_send_requests', {
      id: req, company_id: CO, created_by: US, status: 'testing', source: 'email', content_version: 3, original_content: BODY, current_content: BODY, is_ad: true, message_type: 'LMS', subject: '겨울 소식',
      callback_number: cb, manager_phone: '01000000000', phone_column: '전화번호', requested_at: new Date(Date.now() + 86_400_000),
    });
    const [t1, t2] = [randomUUID(), randomUUID()];
    await noteAgencySpamHint(req, 3, t1); await noteAgencySpamHint(req, 3, t2); await noteAgencySpamHint(req, 4, t2);
    expect((await pool.query(`SELECT payload FROM agency_send_events WHERE request_id = $1 AND kind = 'spam_hint' ORDER BY id`, [req])).rows.map((x) => x.payload)).toEqual([{ version: 3, parentTestId: t1 }, { version: 4, parentTestId: t2 }]);
    const id = await begin({ callback: cb });
    await pool.query(`UPDATE spam_fix_runs SET owner = 'agency', agency_request_id = $2, agency_version = 3 WHERE id = $1`, [id, req]);
    // 배포 순간 줄에 서 있던 그 일감의 3사 확인(옛 이름표 AFX)도 함께 닫는다(★ Codex 1R #2)
    await pool.query(`INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_lms, message_hash, status, source, variant_id, batch_id) VALUES ($1, $2, $3, $4, $5, 'h-afx', 'queued', 'auto_ai_free', 'AFX1', $6)`, [randomUUID(), CO, US, cb, BODY, id]);
    await runSpamFixCycle();
    expect((await pool.query(`SELECT status FROM spam_filter_tests WHERE batch_id = $1`, [id])).rows).toEqual([{ status: 'completed' }]);
    expect((await pool.query(`SELECT status, end_kind FROM spam_fix_runs WHERE id = $1`, [id])).rows).toEqual([{ status: 'done', end_kind: 'stopped' }]);
    expect(await readFixRunFor(id, CO, null)).toBeNull();
    expect(ctl.sent).toEqual([]);
  });
});

describe('크레딧 — 찾았을 때만 3(★1228 Harold 「3크레딧으로 설계」 · 설계서 §24)', () => {
  const PAY = randomUUID(); const PUS = randomUUID();
  const mine = { companyId: PAY, userId: PUS };
  const set = (n: number) => pool.query(`UPDATE companies SET ai_credits_base_remaining = $2, ai_credits_purchased = 0, ai_credits_reset_at = NOW() WHERE id = $1`, [PAY, n]);
  const left = async () => Number((await pool.query(`SELECT ai_credits_base_remaining + ai_credits_purchased AS n FROM companies WHERE id = $1`, [PAY])).rows[0].n);
  const paid = async () => (await pool.query(`SELECT type, amount, source, created_by FROM ai_credit_transactions WHERE company_id = $1 AND source = 'spam-fix'`, [PAY])).rows;
  const view = async (id: string) => fixRunView((await readFixRun(id))!);
  let n = 0;
  /** 시험마다 다른 글(같은 날 같은 글 = 한 번만 걷는다) */
  const fresh = () => ({ body: `${BODY.split('\n')[0]}\n${n += 1}번째 겨울 소식\n무료수신거부 080-000-0000` });
  beforeAll(async () => {
    await pool.query(ledgerBlockSql('C90-DDL-1'));   // 원장 순번 칸(시험 덤프보다 뒤에 생김)
    const plan = randomUUID();
    await insertMinimalRow(pool, 'plans', { id: plan, plan_code: `T-${plan.slice(0, 8)}`, ai_credits_per_month: 100 });
    await insertMinimalRow(pool, 'companies', { id: PAY, plan_id: plan, spam_diag_enabled: true });
    await insertMinimalRow(pool, 'users', { id: PUS, company_id: PAY, user_type: 'user', is_active: true, login_id: `t-1228-${PUS.slice(0, 8)}` });
  });
  beforeEach(async () => {
    await set(10); await pool.query(`DELETE FROM ai_credit_transactions WHERE company_id = $1`, [PAY]);
    await pool.query(`UPDATE spam_fix_runs SET created_at = created_at - INTERVAL '100 days' WHERE company_id = $1`, [PAY]);   // 앞 시험이 찾은 글이 바탕으로 섞이지 않게
  });

  it('찾음 = 3 · 원장 한 줄 · 같은 날 같은 글을 다시 찾아도 0 · 다른 글 = 3', async () => {
    const t = fresh();
    const id = await begin({ ...mine, ...t, callback: await callback(PAY) });
    await drive(id, ktWord);
    expect(await view(id)).toMatchObject({ owner: 'card', charged: 3, end: { kind: 'found' } });
    expect(await paid()).toEqual([{ type: 'deduct', amount: 3, source: 'spam-fix', created_by: PUS }]);
    expect(await left()).toBe(7);
    const again = await begin({ ...mine, ...t, callback: await callback(PAY) });
    await drive(again, ktWord);
    expect(await view(again)).toMatchObject({ charged: 0, end: { kind: 'found' } });
    expect([(await paid()).length, await left()]).toEqual([1, 7]);
    await drive(await begin({ ...mine, ...fresh(), callback: await callback(PAY) }), ktWord);
    expect([(await paid()).length, await left()]).toEqual([2, 4]);
  });
  it('세 통신사가 모두 막은 글 = 묶음을 닫는 그 저장에서 찾음이 된다 → 거기서도 3', async () => {
    const id = await begin({ ...mine, ...fresh(), callback: await callback(PAY) });
    await drive(id, (x) => x.includes('혜택'));
    expect([(await view(id)).end!.kind, (await view(id)).charged, await left()]).toEqual(['found', 3, 7]);
  });
  it('못 찾음 · 그대로 도착 · 그만하기 · 무료 체험에서 찾음 · 크레딧제가 없는 회사 = 0', async () => {
    const no = await begin({ ...mine, ...fresh(), callback: await callback(PAY) }); await drive(no, ktBut());
    const as = await begin({ ...mine, ...fresh(), callback: await callback(PAY) }); await drive(as, () => false);
    const stop = await begin({ ...mine, ...fresh(), callback: await callback(PAY) }); await stopFixRun(stop);
    const cb = await callback(PAY); const t = randomUUID(); const f = fresh();
    await pool.query(`INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_lms, message_hash, status, source, completed_at) VALUES ($1, $2, $3, $4, $5, 'h-1228', 'completed', 'trial', NOW())`, [t, PAY, PUS, cb, f.body]);
    const trial = await begin({ ...mine, ...f, callback: cb, owner: 'check', parentTestId: t, carriers: ['KT'], lms: true }); await drive(trial, ktWord);
    expect([(await view(no)).end!.kind, (await view(as)).end!.kind, (await view(stop)).end!.kind, (await view(trial)).end!.kind]).toEqual(['not_found', 'as_is', 'stopped', 'found']);
    expect([await paid(), await left()]).toEqual([[], 10]);
    const free = await begin({ callback: await callback() }); await drive(free, ktWord);
    expect(await view(free)).toMatchObject({ charged: 0, end: { kind: 'found' } });
  });
  it('시작할 때 모자라면 문자 0 · 일감 0 — 오늘 이미 낸 글이면 시작한다', async () => {
    const t = fresh();
    await drive(await begin({ ...mine, ...t, callback: await callback(PAY) }), ktWord);
    await set(2); ctl.sent.length = 0;
    const cb = await callback(PAY);
    expect(await start({ ...mine, ...fresh(), callback: cb })).toMatchObject({ ok: false, code: 'credit' });
    expect([(await pool.query(`SELECT 1 FROM spam_fix_runs WHERE callback = $1`, [cb])).rows.length, ctl.sent.length]).toEqual([0, 0]);
    const again = await begin({ ...mine, ...t, callback: cb }); await drive(again, ktWord);
    expect([(await view(again)).end!.kind, await left()]).toEqual(['found', 2]);
  });
  it('화면이 보여 준 값이 없거나(옛 화면) 단가와 다르면 시작하지 않는다 — 문자 0 · 일감 0 · 차감 0(★ Codex 2R #1)', async () => {
    const cb = await callback(PAY);
    for (const fee of [undefined, 2]) expect(await start({ ...mine, ...fresh(), callback: cb, fee })).toMatchObject({ ok: false, code: 'price' });
    expect([(await pool.query(`SELECT 1 FROM spam_fix_runs WHERE callback = $1`, [cb])).rows.length, ctl.sent.length, await left()]).toEqual([0, 0, 10]);
  });
  it('찾는 사이 잔액이 바닥나면 글을 보관하고 보여 주지 않는다 · 충전한 뒤 열면 3 · 두 번 눌러도 한 번 · 문자는 더 나가지 않는다', async () => {
    const id = await begin({ ...mine, ...fresh(), callback: await callback(PAY) });
    await ready(id); await set(1);
    await drive(id, ktWord);
    const held = await view(id);
    expect(held).toMatchObject({ status: 'done', charged: 0, due: 3, end: { kind: 'unpaid', body: null, subject: null } });
    expect(JSON.stringify(held)).not.toContain('새 글');
    expect([(await paid()).length, await left()]).toEqual([0, 1]);
    // 아직 내지 않은 글은 다음 고치기의 바탕으로도 나가지 않는다
    await set(10); const next = await begin({ ...mine, ...fresh(), callback: await callback(PAY) }); await runSpamFixCycle(); await until(async () => ctl.asked.length === 2); await stopFixRun(next);
    expect(ctl.asked[1].past!.filter((x) => x.ok)).toEqual(expect.not.arrayContaining([expect.objectContaining({ body: expect.stringContaining('새 글 11') })]));
    await set(1); const sent = ctl.sent.length;
    expect(await openFixRun(id)).toBe('short');
    expect((await view(id)).end!.kind).toBe('unpaid');
    await set(10);
    expect(await Promise.all([openFixRun(id), openFixRun(id)])).toEqual(['ok', 'ok']);
    expect(await view(id)).toMatchObject({ charged: 3, end: { kind: 'found', body: expect.stringContaining('새 글 11'), subject: '새 제목 11' } });
    expect([(await paid()).length, await left(), ctl.sent.length]).toEqual([1, 7, sent]);
    expect(await openFixRun(next)).toBe('gone');   // 보관한 결과가 아니다
  });
  it('짧게 줄인 글로 찾으면 걷지 않고 보관한다 — 글자 수와 빠진 내용만 보이고 글은 숨는다 · 열면 3 · 두 번 눌러도 한 번 · 무료 체험은 바로 보인다(★1231 §26)', async () => {
    const TEXT = { subject: '짧은 제목', body: '짧은 새 글 안내\n무료수신거부 080-000-0000', short: '매장 안내' };
    ctl.write = async () => [TEXT];
    try {
      const f = fresh(); const id = await begin({ ...mine, ...f, callback: await callback(PAY) }); await drive(id, ktWord);
      const held = await view(id);
      expect(held).toMatchObject({ status: 'done', charged: 0, due: 3, short: { from: f.body.length, to: TEXT.body.length, gone: '매장 안내' }, end: { kind: 'unpaid', body: null, subject: null, text: expect.stringContaining('짧게 줄인 글') } });
      expect(JSON.stringify(held)).not.toContain('짧은 새 글'); expect([(await paid()).length, await left(), (await readFixRun(id))!.resultText]).toEqual([0, 10, null]);
      const sent = ctl.sent.length;
      expect(await Promise.all([openFixRun(id), openFixRun(id)])).toEqual(['ok', 'ok']);
      expect(await view(id)).toMatchObject({ charged: 3, due: null, short: { gone: '매장 안내' }, end: { kind: 'found', body: expect.stringContaining('짧은 새 글'), subject: '짧은 제목' } });
      expect([(await paid()).length, await left(), ctl.sent.length]).toEqual([1, 7, sent]);
      // 무료 체험(값이 없는 일감)은 바로 보인다 · 크레딧제가 없는 회사는 알리고 0 으로 연다
      const cb = await callback(PAY); const test = randomUUID(); const g = fresh();
      await pool.query(`INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_lms, message_hash, status, source, completed_at) VALUES ($1, $2, $3, $4, $5, 'h-1231', 'completed', 'trial', NOW())`, [test, PAY, PUS, cb, g.body]);
      const trial = await begin({ ...mine, ...g, callback: cb, owner: 'check', parentTestId: test, carriers: ['KT'], lms: true }); await drive(trial, ktWord);
      expect(await view(trial)).toMatchObject({ charged: 0, short: { gone: '매장 안내' }, end: { kind: 'found', body: expect.stringContaining('짧은 새 글') } });
      const free = await begin({ callback: await callback() }); await drive(free, ktWord);
      expect(await view(free)).toMatchObject({ charged: 0, due: 0, end: { kind: 'unpaid', body: null } }); expect(await openFixRun(free)).toBe('ok');
      expect(await view(free)).toMatchObject({ charged: 0, end: { kind: 'found', body: expect.stringContaining('짧은 새 글') } }); expect(await left()).toBe(7);
    } finally { ctl.write = null; }
  });
  it('회사 행이 다른 일에 잡혀 있으면 2초만 기다리고 넘긴다 → 풀린 뒤 그 일감이 3', async () => {
    const id = await begin({ ...mine, ...fresh(), callback: await callback(PAY) });
    await ready(id); expect(await openFixRound(id)).toBe(true); await answer(id, ktWord); await runSpamFixCycle(); expect(await settleCheck(id, ktWord)).toBe(true);
    const held = await pool.connect();
    try {
      await held.query('BEGIN'); await held.query(`SELECT 1 FROM companies WHERE id = $1 FOR UPDATE`, [PAY]);
      const at = Date.now(); await runSpamFixCycle();
      expect(Date.now() - at).toBeLessThan(6000);
      expect((await readFixRun(id))!).toMatchObject({ status: 'running', endKind: null });
    } finally { await held.query('ROLLBACK'); held.release(); }
    await runSpamFixCycle();
    expect(await view(id)).toMatchObject({ charged: 3, end: { kind: 'found' } });
    expect([(await paid()).length, await left()]).toEqual([1, 7]);
  });
  it('값을 알리지 않고 시작한 일감(이 배포 앞 · state 에 fee 없음)은 도는 중이든 묻는 중이든 0 으로 끝난다(★ Codex 1R #1)', async () => {
    const old = (id: string) => pool.query(`UPDATE spam_fix_runs SET state = state - 'fee' WHERE id = $1`, [id]);
    const id = await begin({ ...mine, ...fresh(), callback: await callback(PAY) }); await old(id);
    await drive(id, ktWord);
    const t = fresh(); const ask = await begin({ ...mine, body: `${t.body}\nhttps://bit.ly/4CDK3pE`, callback: await callback(PAY) }); await old(ask);
    await drive(ask, ktWord); expect((await view(ask)).status).toBe('asking');
    expect(await answerFixUrl(ask, false, (await view(ask)).ask!.urls)).toBe(true);
    await drive(ask, ktWord);
    for (const x of [id, ask]) expect(await view(x)).toMatchObject({ charged: 0, due: null, end: { kind: 'found' } });
    expect([await paid(), await left()]).toEqual([[], 10]);
  });
  it('보관한 글을 같은 날 다른 일감에서 먼저 냈으면 여는 값 0 · 열어도 더 걷지 않는다(★ Codex 1R #2)', async () => {
    const t = fresh();
    const id = await begin({ ...mine, ...t, callback: await callback(PAY) }); await ready(id); await set(1); await drive(id, ktWord);
    expect((await view(id)).due).toBe(3);
    await set(10); await drive(await begin({ ...mine, ...t, callback: await callback(PAY) }), ktWord);
    expect([(await view(id)).due, await left()]).toEqual([0, 7]);
    expect(await openFixRun(id)).toBe('ok');
    expect(await view(id)).toMatchObject({ charged: 0, due: null, end: { kind: 'found' } });
    expect([(await paid()).length, await left()]).toEqual([1, 7]);
  });
  it('원장에 못 적으면 찾음도 저장하지 않는다(결과만 나가는 일 0) → 다음 주기에 다시 · 그때 한 번만 걷는다', async () => {
    const id = await begin({ ...mine, ...fresh(), callback: await callback(PAY) });
    await ready(id); expect(await openFixRound(id)).toBe(true); await answer(id, ktWord); await runSpamFixCycle();
    await pool.query(`ALTER TABLE ai_credit_transactions RENAME TO ai_credit_transactions_off`);
    try {
      expect(await settleCheck(id, ktWord)).toBe(true); await runSpamFixCycle();
      expect((await readFixRun(id))!).toMatchObject({ status: 'running', endKind: null, resultText: null });
    } finally { await pool.query(`ALTER TABLE ai_credit_transactions_off RENAME TO ai_credit_transactions`); }
    await runSpamFixCycle();
    expect(await view(id)).toMatchObject({ charged: 3, end: { kind: 'found' } });
    expect([(await paid()).length, await left()]).toEqual([1, 7]);
  });
});

describe('DDL 전', () => {
  it('표가 없으면 모든 길이 조용히 건너뛴다 — 시작 = schema · 보고 = 우리 것 아님 · 일꾼 · 줄 = 0', async () => {
    const cb = await callback();
    await pool.query(`ALTER TABLE spam_fix_probes RENAME TO spam_fix_probes_off`);
    resetFixSchemaCache();
    try {
      expect(await start({ callback: cb })).toMatchObject({ ok: false, code: 'schema' });
      expect(await say({ messageContent: '새 글 11 안내' })).toBe(false);
      await runSpamFixCycle();
      expect(await fixQueueHeads()).toEqual([]);
      expect((await buildSpamBlockHints(randomUUID()))).toBeNull();
    } finally {
      await pool.query(`ALTER TABLE spam_fix_probes_off RENAME TO spam_fix_probes`);
      resetFixSchemaCache();
    }
  });
});
