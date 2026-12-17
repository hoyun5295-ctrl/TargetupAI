/**
 * 경보 정리 A안 — 묶음 갈래 · 아침 묶음 보내기 · 비토 템플릿 연결 오탐(★2026-12-17 설계서 docs/2026-12-17-alert-digest-design.md §6 T3 · T4 · T5)
 *   표 흉내 = system_alert_state(쿨다운 · 그날 기록) · system_alert_digest(보내기 전 줄 = 키마다 한 줄) · 공용 입구 = 가짜(밖으로 안 나감).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = new Map<string, Date>();
let digest: any[] = [];
let seq = 0;
let digestDown: '' | 'missing' | 'down' = '';
let installed = true;
let opsOk = true;
let duringSend: null | (() => Promise<void>) = null;   // 메일을 보내는 사이 일어나는 일(같은 키 넣기)
let commitDown = 0;                                     // 닫기 · 그날 기록 문장이 실패할 횟수
const opsCalls: Array<{ subject: string; body: string; mailOnly: boolean }> = [];
const smsCalls: any[] = [];

vi.mock('../internal-company', () => ({ isInternalCompany: vi.fn(async () => false) }));
vi.mock('../sms-notice', () => ({ sendPlatformNotice: vi.fn(async (rows: any[]) => { smsCalls.push(...rows); return rows.length; }) }));
vi.mock('../ops-alert', () => ({
  opsAlertInstalled: () => installed,
  sendViaOpsAlert: vi.fn(async (subject: string, body: string, o: any = {}) => {
    opsCalls.push({ subject, body, mailOnly: !!o.mailOnly });
    if (duringSend) { const f = duringSend; duringSend = null; await f(); }
    return opsOk;
  }),
}));
vi.mock('../../config/database', () => ({
  query: vi.fn(async (sql: string, params: any[] = []) => {
    const s = sql.replace(/\s+/g, ' ').replace(/\( /g, '(').trim();
    if (s.startsWith('SELECT last_sent_at FROM system_alert_state')) {
      const v = state.get(params[0]);
      return { rows: v ? [{ last_sent_at: v }] : [] };
    }
    if (s.startsWith('SELECT 1 FROM system_alert_state')) return { rows: state.has(params[0]) ? [{ '?column?': 1 }] : [] };
    if (s.startsWith('WITH done AS (UPDATE system_alert_digest d SET sent_at = now() FROM unnest($1::bigint[], $2::int[])')) {
      if (commitDown > 0) { commitDown -= 1; throw new Error('Connection terminated'); }
      params[0].forEach((id: string, i: number) => {
        const r = digest.find((x) => String(x.id) === id);
        if (r && !r.sent_at && r.hits === params[1][i]) r.sent_at = new Date();
      });
      state.set(params[2], new Date());
      return { rows: [] };
    }
    if (s.startsWith('INSERT INTO system_alert_state')) { state.set(params[0], new Date()); return { rows: [] }; }
    if (s.startsWith('INSERT INTO system_alert_digest')) {
      if (digestDown) { const e: any = new Error(digestDown === 'missing' ? 'relation "system_alert_digest" does not exist' : 'Connection terminated'); if (digestDown === 'missing') e.code = '42P01'; throw e; }
      const [dedup_key, kind, company_id, subject, body] = params;
      const open = digest.find((r) => r.dedup_key === dedup_key && !r.sent_at);
      if (open) { open.hits += 1; open.last_at = new Date(); open.subject = subject; open.body = body; }
      else digest.push({ id: ++seq, dedup_key, kind, company_id, subject, body, hits: 1, first_at: new Date(), last_at: new Date(), sent_at: null });
      return { rows: [] };
    }
    if (s.startsWith('SELECT id, dedup_key, subject, body, hits, first_at, last_at FROM system_alert_digest')) {
      const lim = Number(/LIMIT (\d+)/.exec(s)![1]);
      return { rows: digest.filter((r) => !r.sent_at).sort((a, b) => a.id - b.id).slice(0, lim).map((r) => ({ ...r })) };   // 읽은 때의 값(실제 DB 처럼 사본)
    }
    if (s.startsWith('SELECT count(*)::int AS n FROM system_alert_digest')) return { rows: [{ n: digest.filter((r) => !r.sent_at).length }] };
    if (s.includes('system_alert_pending')) return { rows: [] };
    throw new Error(`모르는 문장: ${s.slice(0, 60)}`);
  }),
}));

import { sendSystemAlert } from '../system-alert';
import { flushAlertDigest, composeDigest, enqueueDigest } from '../alert-digest';
import { bitoTemplateAlertFailures, foreignRegistryPairs, type BitoTemplateResults } from '../bito-template-sync';

/** KST 시각 → Date */
const kst = (iso: string) => new Date(`${iso}+09:00`);

beforeEach(() => {
  state.clear(); digest = []; seq = 0; digestDown = ''; installed = true; opsOk = true; duringSend = null; commitDown = 0;
  opsCalls.length = 0; smsCalls.length = 0;
  process.env.SYSTEM_ALERT_PHONES = '01000000000';
});

describe('T3 sendSystemAlert 묶음 갈래', () => {
  it('정보성(싱크 멈춤) = 공용 입구 부름 0 · 묶음 한 줄 · 1 · 쿨다운 기록', async () => {
    const n = await sendSystemAlert({ companyId: null, dedupKey: 'agent-down:a1:1', title: '싱크에이전트가 멈춘 것으로 보입니다.', details: ['고객사: 가'], action: '확인' });
    expect(n).toBe(1);
    expect(opsCalls).toHaveLength(0);
    expect(smsCalls).toHaveLength(0);
    expect(digest).toHaveLength(1);
    expect(digest[0]).toMatchObject({ dedup_key: 'agent-down:a1:1', kind: 'agent-down', subject: '싱크에이전트가 멈춘 것으로 보입니다.' });
    expect(state.has('agent-down:a1:1')).toBe(true);
  });
  it('급함(발송 큐 정체) = 지금처럼 공용 입구(문자 + 메일) · 묶음 0', async () => {
    const n = await sendSystemAlert({ companyId: null, dedupKey: 'queue-delay:c1', message: '발송 큐 지연 정체' });
    expect(n).toBe(1);
    expect(opsCalls).toEqual([expect.objectContaining({ mailOnly: false })]);
    expect(digest).toHaveLength(0);
  });
  it('지정 번호(감시) = 등급을 묻지 않는다', async () => {
    await sendSystemAlert({ companyId: null, dedupKey: 'agent-down:a2:1', title: 't', phones: ['01011112222'] });
    expect(digest).toHaveLength(0);
    expect(smsCalls).toHaveLength(1);
  });
  it('공용 입구 없음 = 묶음 0 · 예전 문자 길', async () => {
    installed = false;
    await sendSystemAlert({ companyId: null, dedupKey: 'mall-silence:m1', title: 't' });
    expect(digest).toHaveLength(0);
    expect(smsCalls).toHaveLength(1);
  });
  it('묶음 넣기 실패 = 바로 보낸다(잃지 않음) · 표 없음 = 바로 + 표 없음 경보 한 통', async () => {
    digestDown = 'down';
    expect(await sendSystemAlert({ companyId: null, dedupKey: 'mall-silence:m2', title: '몰 데이터' })).toBe(1);
    expect(opsCalls.map((c) => c.subject)).toEqual(['[한줄로 시스템 알림] 몰 데이터']);
    opsCalls.length = 0;
    digestDown = 'missing';
    expect(await sendSystemAlert({ companyId: null, dedupKey: 'mall-silence:m3', title: '몰 데이터 3' })).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(opsCalls.map((c) => c.subject).sort()).toEqual(['[한줄로 시스템 알림] 몰 데이터 3', '[한줄로 시스템 알림] 아침 묶음 표가 없어 정보성 경보를 바로 보내고 있습니다.'].sort());
  });
  it('같은 키 = 쿨다운 안에서는 0 · 지나면 같은 줄 건수 +1', async () => {
    await sendSystemAlert({ companyId: null, dedupKey: 'mall-silence:m4', title: 't1' });
    expect(await sendSystemAlert({ companyId: null, dedupKey: 'mall-silence:m4', title: 't2' })).toBe(0);
    state.set('mall-silence:m4', new Date(Date.now() - 7 * 60 * 60 * 1000));
    expect(await sendSystemAlert({ companyId: null, dedupKey: 'mall-silence:m4', title: 't3' })).toBe(1);
    expect(digest).toHaveLength(1);
    expect(digest[0]).toMatchObject({ hits: 2, subject: 't3' });
  });
});

describe('T4 아침 묶음 보내기', () => {
  it('09:10 전 0 · 09:10 뒤 메일만 한 통 · 같은 날 두 번째 0 · 보낸 줄 닫힘', async () => {
    await enqueueDigest({ dedupKey: 'agent-down:a:1', companyId: null, subject: '싱크에이전트가 멈춘 것으로 보입니다.', body: '싱크에이전트가 멈춘 것으로 보입니다.\n\n고객사: 가' });
    await enqueueDigest({ dedupKey: 'pass:agency-mail-unknown-sender', companyId: null, subject: '대행 메일 미등록 주소', body: '대행 메일 미등록 주소' });
    expect(await flushAlertDigest(kst('2026-12-18T09:09:00'))).toBe(0);
    expect(opsCalls).toHaveLength(0);
    expect(await flushAlertDigest(kst('2026-12-18T09:11:00'))).toBe(1);
    expect(opsCalls).toHaveLength(1);
    expect(opsCalls[0]).toMatchObject({ mailOnly: true, subject: '[한줄로 아침 알림] 12월 18일 · 할 일 1건 · 기록 1건' });
    expect(opsCalls[0].body.indexOf('■ 할 일')).toBeLessThan(opsCalls[0].body.indexOf('■ 기록만'));
    expect(opsCalls[0].body).toContain('[싱크 · 고객 자료] 1건');
    expect(opsCalls[0].body).toContain('고객사: 가');
    expect(digest.every((r) => r.sent_at)).toBe(true);
    expect(await flushAlertDigest(kst('2026-12-18T09:31:00'))).toBe(0);
    expect(opsCalls).toHaveLength(1);
  });
  it('보내기 실패 = 줄 그대로 · 그날 기록 0 · 다음 회차에 보냄', async () => {
    await enqueueDigest({ dedupKey: 'mall-silence:x', companyId: null, subject: 's', body: 's' });
    opsOk = false;
    expect(await flushAlertDigest(kst('2026-12-19T09:20:00'))).toBe(0);
    expect(digest[0].sent_at).toBeNull();
    expect(state.has('digest:2026-12-19')).toBe(false);
    opsOk = true;
    expect(await flushAlertDigest(kst('2026-12-19T09:30:00'))).toBe(1);
  });
  it('보낼 줄 0 = 메일 0 · 그날 기록(오후에 들어온 줄은 다음 날 아침)', async () => {
    expect(await flushAlertDigest(kst('2026-12-20T09:15:00'))).toBe(0);
    expect(state.has('digest:2026-12-20')).toBe(true);
    await enqueueDigest({ dedupKey: 'mall-silence:y', companyId: null, subject: 's', body: 's' });
    expect(await flushAlertDigest(kst('2026-12-20T14:00:00'))).toBe(0);
    expect(opsCalls).toHaveLength(0);
    expect(await flushAlertDigest(kst('2026-12-21T09:15:00'))).toBe(1);
  });
  it('공용 입구 없음 = 보내지 않음(줄은 남음)', async () => {
    installed = false;
    await enqueueDigest({ dedupKey: 'mall-silence:z', companyId: null, subject: 's', body: 's' });
    expect(await flushAlertDigest(kst('2026-12-22T09:15:00'))).toBe(0);
    expect(digest[0].sent_at).toBeNull();
  });
  it('묶음 글 = 같은 키 건수 · 처음 ~ 마지막 · 남긴 수 안내', () => {
    const t1 = kst('2026-12-17T05:29:00'); const t2 = kst('2026-12-17T17:30:00');
    const m = composeDigest([{ id: 1, dedup_key: 'agent-down:a:1', subject: '멈춤', body: '멈춤\n\n고객사: 가', hits: 3, first_at: t1, last_at: t2 }], kst('2026-12-18T09:10:00'), 6);
    expect(m.body).toContain('- 멈춤 · 3번 · 12-17 05:29 ~ 12-17 17:30');
    expect(m.body).toContain('나머지 5건은 내일 아침 메일에 이어서 싣습니다.');
  });
  it('(Codex 1R #1) 보안 감시처럼 경보 여러 줄 · 긴 줄 = 하나도 자르지 않고 싣는다', async () => {
    const items = Array.from({ length: 9 }, (_, i) => `경보: 항목 ${i + 1} ${'가'.repeat(200)}`);
    await enqueueDigest({ dedupKey: 'security-watch:2026-12-18', companyId: null, subject: '한줄로 보안 감시 9건', body: items.join('\n') });
    expect(await flushAlertDigest(kst('2026-12-18T09:20:00'))).toBe(1);
    for (const x of items) expect(opsCalls[0].body).toContain(x);
  });
  it('(Codex 1R #1) 본문 바이트 상한 = 줄은 통째로만 · 못 실은 줄은 보내기 전 그대로 · 다음 날 이어서', async () => {
    const big = '나'.repeat(15_000);   // 한 줄 약 45KB
    for (let i = 0; i < 4; i += 1) await enqueueDigest({ dedupKey: `mall-silence:b${i}`, companyId: null, subject: `몰 ${i}`, body: `몰 ${i}\n${big}` });
    expect(await flushAlertDigest(kst('2026-12-18T09:20:00'))).toBe(1);
    expect(Buffer.byteLength(opsCalls[0].body, 'utf8')).toBeLessThanOrEqual(100_000);
    expect(digest.filter((r) => r.sent_at).length).toBe(2);
    expect(opsCalls[0].body).toContain('나머지 2건은 내일 아침 메일에 이어서 싣습니다.');
    expect(await flushAlertDigest(kst('2026-12-19T09:20:00'))).toBe(1);
    expect(digest.every((r) => r.sent_at)).toBe(true);
  });
  it('(Codex 1R #1) 20,000자 넘는 본문 = 넣을 때 끝에 생략 표시(한 줄이 늘 한 통에 들어감)', async () => {
    await enqueueDigest({ dedupKey: 'mall-silence:huge', companyId: null, subject: 's', body: 'x'.repeat(30_000) });
    expect(digest[0].body.length).toBeLessThanOrEqual(20_000);
    expect(digest[0].body.endsWith('…(본문이 길어 이하 생략)')).toBe(true);
  });
  it('(Codex 1R #2) 메일을 보내는 사이 같은 키가 또 들어오면 그 줄은 닫지 않는다(다음 날 새 글로)', async () => {
    await enqueueDigest({ dedupKey: 'mall-silence:r', companyId: null, subject: '첫 글', body: '첫 글' });
    await enqueueDigest({ dedupKey: 'agent-down:r:1', companyId: null, subject: '멈춤', body: '멈춤' });
    duringSend = async () => { await enqueueDigest({ dedupKey: 'mall-silence:r', companyId: null, subject: '새 글', body: '새 글' }); };
    expect(await flushAlertDigest(kst('2026-12-18T09:20:00'))).toBe(1);
    expect(opsCalls[0].body).toContain('첫 글');
    expect(digest.find((r) => r.dedup_key === 'mall-silence:r')).toMatchObject({ sent_at: null, hits: 2, subject: '새 글' });
    expect(digest.find((r) => r.dedup_key === 'agent-down:r:1')!.sent_at).not.toBeNull();
    expect(await flushAlertDigest(kst('2026-12-19T09:20:00'))).toBe(1);
    expect(opsCalls[1].body).toContain('새 글');
  });
  it('(Codex 1R #3) 메일은 나갔는데 기록 실패 = 다음 회차는 기록만 다시(메일 다시 0) · 같은 날 두 번째 0', async () => {
    await enqueueDigest({ dedupKey: 'mall-silence:c', companyId: null, subject: 's', body: 's' });
    commitDown = 1;
    expect(await flushAlertDigest(kst('2026-12-18T09:20:00'))).toBe(1);
    expect(state.has('digest:2026-12-18')).toBe(false);
    expect(await flushAlertDigest(kst('2026-12-18T09:30:00'))).toBe(0);
    expect(opsCalls).toHaveLength(1);
    expect(state.has('digest:2026-12-18')).toBe(true);
    expect(digest[0].sent_at).not.toBeNull();
    expect(await flushAlertDigest(kst('2026-12-18T09:40:00'))).toBe(0);
    expect(opsCalls).toHaveLength(1);
  });
});

describe('T5 비토 템플릿 자동 연결 = 중계 이관 등록부의 키 다름은 경보 0', () => {
  const C = '11111111-1111-1111-1111-111111111111';
  const t = (v: string, id: number, outcome: any) => ({ companyId: C, agentSendId: v, templateId: `00000000-0000-0000-0000-${String(id).padStart(12, '0')}`, templateCode: `c${id}`, outcome, reason: null });
  it('맞춤 0 · 키 다름만(유에스소프트 꼴 18 + 14) = 항목 0', () => {
    const r: BitoTemplateResults = { accounts: [], templates: [...Array.from({ length: 18 }, (_, i) => t('V0036', i, 'profile_missing')), ...Array.from({ length: 14 }, (_, i) => t('V0036', 100 + i, 'conflict_existing'))] };
    expect(bitoTemplateAlertFailures(r)).toEqual([]);
    expect(foreignRegistryPairs(r).get(`${C}|V0036`)).toBe(32);
  });
  it('같은 키가 하나라도 있으면(베네통 꼴) 키 다름 = 그대로 경보', () => {
    const r: BitoTemplateResults = { accounts: [], templates: [t('V0015', 1, 'same'), t('V0015', 2, 'profile_missing')] };
    expect(bitoTemplateAlertFailures(r)).toHaveLength(1);
  });
  it('중계 이관 등록부라도 키 다름이 아닌 실패(코드 겹침) = 그대로 경보', () => {
    const r: BitoTemplateResults = { accounts: [], templates: [t('V0036', 1, 'profile_missing'), t('V0036', 2, 'code_ambiguous')] };
    expect(bitoTemplateAlertFailures(r).map((f) => f.key)).toEqual([`V0036|${t('V0036', 2, 'x').templateId}|code_ambiguous`]);
  });
});
