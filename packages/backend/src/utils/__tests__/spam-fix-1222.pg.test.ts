// replaces: none
/**
 * ★ 2026-12-22 C202 스팸 문안 고치기 — 실 PostgreSQL 판(설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §5 · §6 · §7-2)
 *   원장 C202-DDL-1 을 이 사본에 그대로 실행한다(DDL 문장도 함께 검증). 바깥 셋(문자 적재 · 통신사 결과 표 · AI)과 운영 경보만 대역.
 *   시간이 드는 자리(30초 · 120초 · 30분 · 60분)는 그 행의 시각을 뒤로 민다.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { randomUUID } from 'crypto';

const ctl = vi.hoisted(() => ({ sent: [] as Array<{ phone: string; cb: string; text: string; type: string; ref: string }>, onSend: null as null | ((n: number) => Promise<void>), code: new Map<string, number>(), alerts: [] as string[], ai: 0, wide: null as null | ((line: string) => string[]) }));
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
    if (system.includes('어색한 줄')) return { text: '{"1": [], "2": [], "3": [], "4": []}', inputTokens: 1, outputTokens: 1 };
    if (ctl.wide && system.includes('글 전체를 다른 말로')) return { text: JSON.stringify(Object.fromEntries([0, 1, 2, 3].map((k) => [String(k + 1), Object.fromEntries(targets.map((t, i) => { const c = ctl.wide!(t); return [String(i + 1), c[Math.min(k, c.length - 1)]]; }))]))), inputTokens: 1, outputTokens: 1 };
    return { text: JSON.stringify(Object.fromEntries(targets.map((t, i) => [String(i + 1), ['특전', '우대', '이벤트'].map((w) => t.replace('혜택', w))]))), inputTokens: 1, outputTokens: 1 };
  },
}));

import { pool } from '../../config/database';
import { insertMinimalRow } from './pg/fixtures';
import { ledgerBlockSql } from './pg/global-setup';
import { SUCCESS_CODES } from '../sms-result-map';
import { resetSpamStampCache, processSpamTestQueue, registerSpamFixLane, spamQueueHeads } from '../spam-test-queue';
import { resetSpamProbeSchemaCache, matchProbeReport } from '../spam-probe';
import { noteAgencySpamHint } from '../agency-spam-diag';
import { buildSpamBlockHints, readFixParent, spamHintsResponse } from '../spam-diag';
import {
  answerFixUrl, fixQueueHeads, fixRunView, listFixRuns, matchFixReport, openFixRound, readFixFacts, readFixRun, readFixRunFor, resetFixSchemaCache, runSpamFixCycle, startFixRun, stopFixRun,
  FIX_CAP_PER_CALLBACK, FIX_CAP_TOTAL, FIX_CAP_TRIAL, FIX_LINK_TITLE,
} from '../spam-fix/fix-run';

const CO = randomUUID(); const OTHER = randomUUID();
const US = randomUUID(); const US2 = randomUUID(); const OUS = randomUUID();
const DEV: Record<string, string> = { SKT: '01000001321', KT: '01000001322', LGU: '01000001323' };
/** 장문(번호표를 붙여도 유형이 그대로 = 묶음으로 찾는 길) · 단문 90바이트 가까운 글 = 한 통씩(아래 「같은 조건」) */
const BODY = '[공식몰 혜택]\n겨울 소식을 전해 드립니다\n따뜻한 겨울을 위한 새 상품이 나왔습니다\n매장에서 만나요\n무료수신거부 080-000-0000';
/** 제목이 있는 글 = 첫 걸음이 묶음(번호표 붙인 원문)이다 · 없으면 원문 그대로 일반 검사 한 번 */
const TITLED = { lms: true, subject: '겨울 소식' };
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
  ctl.sent.length = 0; ctl.alerts.length = 0; ctl.onSend = null; ctl.ai = 0; ctl.wide = null;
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
    const checks = (await pool.query(`SELECT source, variant_id, status FROM spam_filter_tests WHERE batch_id = $1 ORDER BY created_at`, [id])).rows;
    expect(checks).toEqual(['FIX1', 'FIX2'].map((variant_id) => ({ source: 'auto_ai_free', variant_id, status: 'completed' })));   // 원문 · 찾은 글
    expect(new Set(ctl.sent.map((s) => s.phone))).toEqual(new Set([DEV.KT]));   // 묶음 = 막은 통신사의 폰에만
    expect(Number((await pool.query(`SELECT COUNT(*) AS n FROM balance_transactions WHERE company_id = $1`, [CO])).rows[0].n)).toBe(0);
    // 폰에 나간 글 = 켜진 시험폰 셋 · 고른 발신번호로만 · 묶음마다 확인 글이 마지막
    expect(new Set(ctl.sent.map((s) => s.cb))).toEqual(new Set([cb]));
    expect(ctl.sent[ctl.sent.length - 1].text).toMatch(/^\[한줄로 검사 확인\] [A-Z]{4}\d\d$/);
    // 화면
    const v = await fixRunView(r);
    expect(v.sent).toBe(ctl.sent.length + 6);   // ★1227 화면의 시험 문자 수 = 묶음(확인 글까지) + 세 통신사 확인 두 번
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
    // 통한 바꿈 = 찾아낸 글에서 나온 것만 — 시험 글만 도착하고 실제 글은 막혔던 바꿈(★1227 「폴라초이스입니다」)은 다시 쓰지 않는다
    await pool.query(`UPDATE spam_fix_runs SET end_kind = 'stopped' WHERE id = $1`, [id]);
    expect(await readFixFacts(CO, cb)).toMatchObject({ blocked: f.blocked, swaps: [] });
    await pool.query(`UPDATE spam_fix_runs SET end_kind = 'found' WHERE id = $1`, [id]);
    expect((await readFixFacts(OTHER, cb)).blocked).toEqual([]);
    expect((await readFixFacts(CO, await callback())).blocked).toEqual([]);
    const second = await begin({ callback: cb, body: '새해 혜택을 준비했습니다\n따뜻한 겨울을 위한 새 상품이 나왔습니다\n매장에서 만나요\n무료수신거부 080-000-0000' });
    await drive(second, ktWord);
    const s = (await readFixRun(second))!;
    expect([s.endKind, s.rounds]).toEqual(['found', 1]);
    expect(s.resultText).toBe('새해 특전을 준비했습니다\n따뜻한 겨울을 위한 새 상품이 나왔습니다\n매장에서 만나요\n무료수신거부 080-000-0000');
  });

  it('★ 1226 §16 막는 말이 따로 없는 글(원래 줄이 셋 넘게 남으면 막힘) = 줄마다 고쳐 쓴 글로 도착시킨 뒤 되돌려 꼭 필요한 줄만 바꾼다 · 표를 오가도 같은 글을 같은 통신사들에 두 번 보내지 않는다', async () => {
    ctl.wide = (l) => [`${l} 네`, `${l} 예`]; const lines = BODY.split('\n').slice(0, 4);
    const shape: Blocks = (t, c) => c === 'KT' && lines.filter((l) => t.split('\n').some((x) => x.replace(/^\(광고\) ?/, '') === l)).length >= 3;
    const id = await begin({ callback: await callback() });
    await drive(id, shape);
    const r = (await readFixRun(id))!;
    expect(r.endKind).toBe('found');
    expect(shape(`\n${r.resultText}`, 'KT')).toBe(false);
    expect((await fixRunView(r)).end!.fixes).toHaveLength(2);
    const sent = (await pool.query(`SELECT variant_id, source, message_content_lms AS body FROM spam_filter_tests WHERE batch_id = $1 ORDER BY created_at`, [id])).rows;
    expect(new Set(sent.map((x) => x.variant_id)).size).toBe(sent.length);
    expect(new Set(sent.map((x) => `${x.source}|${x.body}`)).size).toBe(sent.length);
    expect(sent.map((x) => x.body.replace(/^\(광고\) ?/, ''))).toContain(r.resultText);   // 내놓은 글 = 실제로 보내 본 그 글
  });

  it('★ 1226 바꿀 말이 끝내 없다 = 못 찾음 그대로 · 그 부분을 뺀 글이 세 통신사에 도착하면 그 글을 화면에만 준다(고친 글 0 · 성공 아님)', async () => {
    const id = await begin({ callback: await callback() });
    await drive(id, (t, c) => c === 'KT' && t.includes('매장에서'));   // AI 대역은 「혜택」만 바꿀 줄 안다
    const r = (await readFixRun(id))!; const v = (await fixRunView(r)).end!;
    expect([r.endKind, r.resultText, r.endText]).toEqual(['not_found', null, '‘매장에서’ 대신 쓸 말을 찾지 못했어요. 이 부분을 뺀 아래 글은 세 통신사에 모두 도착했어요.']);
    expect([v.kind, v.body, v.without]).toEqual(['not_found', null, { subject: '', body: BODY.replace('매장에서 만나요', '만나요') }]);
    const last = (await pool.query(`SELECT message_content_lms AS body, status FROM spam_filter_tests WHERE batch_id = $1 ORDER BY created_at DESC LIMIT 1`, [id])).rows[0];
    expect([last.status, last.body.replace(/^\(광고\) ?/, '')]).toEqual(['completed', v.without!.body]);   // 화면에 준 글 = 실제로 보내 본 그 글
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
    const seen = (await fixRunView(r)).ask!.urls;
    expect(await answerFixUrl(yes, true, ['https://bit.ly/other'])).toBe(false);   // 고객이 본 주소가 아니다
    expect(await answerFixUrl(yes, true, seen)).toBe(true);
    expect(await answerFixUrl(yes, true, seen)).toBe(false);   // 두 번 누름 = 링크 하나
    expect(await links()).toEqual([{ target_url: 'https://tinyurl.example/zz9' }]);
    await drive(yes, block);
    r = (await readFixRun(yes))!;
    expect(r.endKind).toBe('found');
    expect(r.resultText).toMatch(/^겨울 소식\n보러 가기 https:\/\/hlj\.kr\/\S+\n무료수신거부 080-000-0000$/);

    const keep = await begin({ callback: await callback(), body });
    await drive(keep, block);
    expect(await answerFixUrl(keep, false, seen)).toBe(true);
    expect((await readFixRun(keep))!.endKind).toBe('not_found');
    expect(await links()).toHaveLength(1);

    const late = await begin({ callback: await callback(), body });
    await drive(late, block);
    await pool.query(`UPDATE spam_fix_runs SET ask_expires_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [late]);
    expect(await answerFixUrl(late, true, seen)).toBe(false);
    await runSpamFixCycle();
    expect((await readFixRun(late))!).toMatchObject({ status: 'done', endKind: 'stopped', endText: '시간이 지나 멈췄어요. 다시 시작해 주세요.' });
  });
});

describe('단축 URL 먼저(★1227)', () => {
  const body = '겨울 소식\n보러 가기 https://bit.ly/4CDK3pE\n쿠폰 bit.ly/3YsEZ4M\n무료수신거부 080-000-0000'; const url: Blocks = (t, c) => c === 'KT' && t.includes('bit.ly');
  const links = async () => (await pool.query(`SELECT target_url FROM dm_custom_short_links WHERE company_id = $1 AND title = $2 AND target_url LIKE '%bit.ly%' ORDER BY target_url`, [CO, FIX_LINK_TITLE])).rows.map((x) => x.target_url);
  it('시작할 때 골랐으면 = 원문이 막힌 뒤 묻지 않고 바꾼다 · 여섯 통에 찾음 · 묶음 0 · 도착하는 글 = 링크 0', async () => {
    const calm = await begin({ callback: await callback(), body, swapLinks: true });
    await drive(calm, () => false);
    expect([(await readFixRun(calm))!.endKind, await links()]).toEqual(['as_is', []]);
    const id = await begin({ callback: await callback(), body, swapLinks: true });
    await drive(id, url);
    const r = (await readFixRun(id))!;
    expect([r.status, r.endKind, r.rounds, ctl.ai]).toEqual(['done', 'found', 0, 0]);
    expect(r.resultText).toMatch(/^겨울 소식\n보러 가기 https:\/\/hlj\.kr\/\S+\n쿠폰 hlj\.kr\/\S+\n무료수신거부 080-000-0000$/);
    expect(await links()).toEqual(['https://bit.ly/3YsEZ4M', 'https://bit.ly/4CDK3pE']);
    const v = await fixRunView(r);
    expect([v.sent, v.end!.fixes.length]).toEqual([6, 2]);
  });
  it('한 일감에 두 번 물어도 앞 물음의 답(열어 둔 다른 창)이 뒤 물음의 주소를 바꾸지 않는다(Codex 1R #3)', async () => {
    const two = body.replace('쿠폰 bit.ly/3YsEZ4M', '쿠폰 https://brand.example/coupon'); const either: Blocks = (t, c) => c === 'KT' && /bit\.ly|brand\.example/.test(t); const had = (await links()).length;
    const id = await begin({ callback: await callback(), body: two });
    await drive(id, either);
    const first = (await fixRunView((await readFixRun(id))!)).ask!.urls;
    expect(await answerFixUrl(id, true, first)).toBe(true);
    await drive(id, either);
    const r = (await readFixRun(id))!; const second = (await fixRunView(r)).ask!;
    expect([r.status, first, second.first, second.urls]).toEqual(['asking', ['https://bit.ly/4CDK3pE'], false, ['https://brand.example/coupon']]);
    expect(await answerFixUrl(id, true, first)).toBe(false);
    expect((await readFixRun(id))!.status).toBe('asking');
    expect(await links()).toHaveLength(had + 1);
    expect(await answerFixUrl(id, true, second.urls)).toBe(true);
    await drive(id, either);
    expect((await readFixRun(id))!.endKind).toBe('found');
  });
  it('안 골랐으면 찾기 전에 묻는다(어느 통신사가 막는다고 말하지 않는다) · 그대로 두면 이어서 찾고 링크 0 · 끄고 시작하면 묻지 않는다 · 못 만들면 주소를 두고 찾는다', async () => {
    const had = (await links()).length; const word: Blocks = (t, c) => c === 'KT' && t.includes('혜택'); const mixed = body.replace('겨울 소식', '겨울 혜택');
    const id = await begin({ callback: await callback(), body: mixed });
    await drive(id, word);
    let r = (await readFixRun(id))!;
    expect(r.status).toBe('asking');
    expect((await fixRunView(r)).ask).toMatchObject({ first: true, urls: ['https://bit.ly/4CDK3pE', 'bit.ly/3YsEZ4M'], carriers: [] });
    expect(await answerFixUrl(id, false, (await fixRunView(r)).ask!.urls)).toBe(true);
    await drive(id, word);
    r = (await readFixRun(id))!;
    expect([r.endKind, r.resultText]).toEqual(['found', mixed.replace('혜택', '특전')]);
    const off = await begin({ callback: await callback(), body: mixed, swapLinks: false });
    await drive(off, word);
    expect((await readFixRun(off))!.endKind).toBe('found');
    const base = process.env.DM_SHORT_LINK_BASE; delete process.env.DM_SHORT_LINK_BASE;
    try {
      const none = await begin({ callback: await callback(), body: mixed, swapLinks: true });
      await drive(none, word);
      expect((await readFixRun(none))!.resultText).toBe(mixed.replace('혜택', '특전'));
    } finally { process.env.DM_SHORT_LINK_BASE = base; }
    // 단문 = 바꾸면 90바이트를 넘는다 → 만들었던 링크도 되돌린다
    const sms = await begin({ callback: await callback(), isAd: false, body: '겨울 회원 혜택을 오늘 매장에서 만나요 따뜻한 새 상품도 모두 준비해 두었습니다 bit.ly/ab', swapLinks: true });
    await drive(sms, word);
    expect((await readFixRun(sms))!.endKind).toBe('found');
    expect(await links()).toHaveLength(had);
  });
});

describe('차례 · 겹침', () => {
  it('같은 일감을 둘이 함께 열어도 묶음 하나 · 묶음이 도는 동안 일반 검사는 기다리고 닫힌 뒤 나간다', async () => {
    registerSpamFixLane({ heads: fixQueueHeads, busy: async () => (await pool.query(`SELECT 1 FROM spam_fix_runs WHERE round_opened_at > NOW() - INTERVAL '3 minutes' LIMIT 1`)).rows.length > 0, open: openFixRound });
    try {
      const id = await begin({ callback: await callback(), ...TITLED });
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
    const a = await begin({ callback: await callback(), ...TITLED });
    ctl.onSend = async (n) => { if (n === 2) await stopFixRun(a); };
    await openFixRound(a);
    expect(ctl.sent).toHaveLength(2);
    expect((await readFixRun(a))!).toMatchObject({ status: 'done', endKind: 'stopped', endText: '그만했어요.' });
    ctl.sent.length = 0;
    const b = await begin({ callback: await callback(), ...TITLED });
    ctl.onSend = async (n) => { if (n === 3) await pool.query(`UPDATE companies SET spam_diag_enabled = false WHERE id = $1`, [CO]); };
    await openFixRound(b);
    expect(ctl.sent).toHaveLength(3);
    expect((await readFixRun(b))!.endKind).toBe('stopped');
  });
  it('★ Codex 막힌 통신사 4R — 발송 줄에 싣지 못한 시험 글은 보낸 수로 세지 않는다', async () => {
    const id = await begin({ callback: await callback(), ...TITLED });
    ctl.onSend = async (n) => { if (n === 2) throw new Error('줄에 싣지 못함'); };
    await openFixRound(id);
    expect((await fixRunView((await readFixRun(id))!)).sent).toBe(ctl.sent.length - 1);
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
    await pool.query(`UPDATE spam_fix_runs SET created_at = NOW() - INTERVAL '91 minutes' WHERE id = $1`, [b]);
    await runSpamFixCycle();
    expect((await readFixRun(b))!).toMatchObject({ status: 'done', endKind: 'stopped' });
  });
});

describe('폰 보고', () => {
  it('답이 없으면 막힘으로 적지 않는다 — 120초 뒤 모름 · 단말 확인 경보 · 한 번 더 보내고 끝(응답 없음) · 기억 0', async () => {
    const cb = await callback();
    const id = await begin({ callback: cb, ...TITLED });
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
    const id = await begin({ callback: cb, ...TITLED });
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
    const id = await begin({ callback: await callback(), ...TITLED });
    await openFixRound(id);
    const c = (await probes(id)).find((p) => p.kind === 'control' && p.carrier === 'KT')!;
    expect(await matchProbeReport({ devicePhone: DEV.KT, carrier: 'KT', messageContent: `[Web발신]\n${c.body}` })).toBe('none');
    expect(await matchFixReport({ devicePhone: DEV.KT, carrier: 'KT', messageContent: `[Web발신]\n${c.body}` })).toBe(true);
    expect(await matchFixReport({ devicePhone: DEV.KT, carrier: 'KT', messageContent: `[Web발신]\n${BODY}` })).toBe(false);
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
    expect((await fixQueueHeads()).find((h) => h.id === id)!.lane).toBe(1);   // 유료 카드 뒤 차례
    await openFixRound(id);
    expect(new Set((await probes(id)).map((p) => p.carrier))).toEqual(new Set(['KT']));
    const h = (await buildSpamBlockHints(t))!;
    expect((await spamHintsResponse(h, US)).fix).toEqual({ can: true, runId: id });
    expect((await spamHintsResponse(h, US2)).fix).toEqual({ can: true, runId: null });
  });

  it('검사마다 한 번 — 답을 냈으면 다시 못 하고(찾음 · 못 찾음) 멈춘 것은 다시 된다 · 3사 확인은 검사 줄에서도 유료 뒤(TFX) · 고친 글은 남아 있다', async () => {
    const cb = await callback();
    const t = await parent(cb);
    const o = { callback: cb, owner: 'check' as const, parentTestId: t, carriers: ['KT'], lms: true, subject: '겨울 소식' };
    await stopFixRun(await begin(o));
    expect((await spamHintsResponse((await buildSpamBlockHints(t))!, US)).fix.can).toBe(true);
    const id = await begin(o);
    await openFixRound(id); await answer(id, () => false); await runSpamFixCycle();   // 다시 보내니 도착 → 3사 확인을 건다
    const q = (await pool.query(`SELECT id, variant_id, source FROM spam_filter_tests WHERE batch_id = $1`, [id])).rows[0];
    expect(q).toMatchObject({ variant_id: 'TFX1', source: 'auto_ai_free' });
    expect((await spamQueueHeads()).find((x) => x.id === q.id)!.lane).toBe(1);
    await settleCheck(id, () => false); await runSpamFixCycle();
    const r = (await readFixRun(id))!;
    expect([r.endKind, (await fixRunView(r)).end!.retry]).toEqual(['as_is', false]);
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
      const id = await begin(o);
      ctl.onSend = async (n) => { if (n === 2) delete process.env.SPAM_FIX_TRIAL; };
      await openFixRound(id);
      expect(ctl.sent).toHaveLength(2);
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
    await openFixRound(id);
    const bodies = (await probes(id)).filter((p) => p.kind !== 'control').map((p) => String(p.body));
    expect(bodies.some((x) => x.includes('특가 상담'))).toBe(true);
    expect(bodies.some((x) => x.includes('고객 안내') || x.includes('%기타1%'))).toBe(false);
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

describe('같은 조건(1224 실측) — 번호표 붙인 글은 도착 · 실제로 나갈 단문만 막힌다', () => {
  it('묶음 대신 한 통씩 좁힌다 · 막힌 통신사의 폰에만 보내고(고객 목록 · 이어 보기에 안 나온다) 원문과 찾은 글만 세 통신사 · 마지막 확인 이름표 두 자리도 멈출 때 닫힌다', async () => {
    const src = '랜드로바 진주점 최대30%\n브랜드데이 혜택 12/25~31\n금강상품권 가능';
    const cb = await callback();
    const block: Blocks = (x, c) => c === 'KT' && x.includes('혜택') && !x.includes('[검사 ');
    const id = await begin({ callback: cb, body: src });
    await drive(id, block);
    const r = (await readFixRun(id))!;
    expect([r.endKind, r.resultText]).toEqual(['found', src.replace('혜택', '특전')]);
    const tests = (await pool.query(`SELECT variant_id, message_content_sms AS sms, message_content_lms AS lms FROM spam_filter_tests WHERE batch_id = $1 ORDER BY created_at`, [id])).rows;
    expect(tests.length).toBeGreaterThan(2);
    const to = (await pool.query(`SELECT t.source, string_agg(x.carrier, ',' ORDER BY x.carrier) AS cs FROM spam_filter_tests t JOIN spam_filter_test_results x ON x.test_id = t.id WHERE t.batch_id = $1 GROUP BY t.id ORDER BY t.created_at`, [id])).rows.map((x) => `${x.source} ${x.cs}`);
    const all = 'auto_ai_free KT,LGU,SKT';
    expect(to).toEqual([all, ...Array(to.length - 2).fill('spam_diag KT'), all]);
    expect(tests.every((x) => !x.lms && !x.sms.includes('[검사 '))).toBe(true);
    const c = await begin({ callback: cb, body: src });
    const row = randomUUID();
    await pool.query(`INSERT INTO spam_filter_tests (id, company_id, user_id, callback_number, message_content_sms, message_hash, status, source, batch_id, variant_id) VALUES ($1, $2, $3, $4, '가', $5, 'queued', 'auto_ai_free', $6, 'FIX12')`, [row, CO, US, cb, `h-${row.slice(0, 8)}`, c]);
    await stopFixRun(c);
    expect((await pool.query(`SELECT status FROM spam_filter_tests WHERE id = $1`, [row])).rows[0].status).toBe('completed');
  });
});

describe('DDL 전', () => {
  it('표가 없으면 모든 길이 조용히 건너뛴다 — 시작 = schema · 보고 = 우리 것 아님 · 일꾼 · 줄 = 0', async () => {
    const cb = await callback();
    await pool.query(`ALTER TABLE spam_fix_facts RENAME TO spam_fix_facts_off`);
    resetFixSchemaCache();
    try {
      expect(await start({ callback: cb })).toMatchObject({ ok: false, code: 'schema' });
      expect(await matchFixReport({ devicePhone: DEV.KT, carrier: 'KT', messageContent: '[검사 KQRT12]' })).toBe(false);
      await runSpamFixCycle();
      expect(await fixQueueHeads()).toEqual([]);
      expect((await buildSpamBlockHints(randomUUID()))).toBeNull();
    } finally {
      await pool.query(`ALTER TABLE spam_fix_facts_off RENAME TO spam_fix_facts`);
      resetFixSchemaCache();
    }
  });
});
