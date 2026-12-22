/**
 * 막힌 부분 짚어 보기 배포 2(★2026-11-24 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §7 · §8 · §11)
 *   정본 문구(조사까지 · 두 말투) · 진단 대기 칸 · 담당자 문자 · 배선(워커 A 만 진단 · 문안 수정 = 같은 트랜잭션 닫기 · 메일 틱 · 화면) · 고객 문구 금지 낱말.
 *   ★ 2026-12-22 C202(설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §7) — 확인 판을 없애고 찾기 = 스팸 문안 고치기 엔진(spam-fix-1222.test.ts). 여기 = 의심 부분 · 진단 대기 · 문자 · 회사 스위치 · 검사 창 다시 읽기.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

vi.mock('../../config/database', () => ({ default: { connect: vi.fn(), query: vi.fn() }, query: vi.fn(async () => ({ rows: [] })), mysqlQuery: vi.fn() }));

import { markedTemplateLines, spamHintLine, type SpamBlockHints } from '../spam-diag';
import { diagHoldOf, diagHoldJson, diagFixOf, agencyFixLines } from '../agency-spam-diag';
import { buildTestFailedNotify } from '../agency-send-notify';

const SRC = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

describe('의심 부분 · 한 줄 요약', () => {
  const hints = (fix: any = null): SpamBlockHints => ({ parent: {} as any, sentText: '', sendable: true, fix, carriers: [{
    carrier: 'KT', baseline: null,
    suspects: [{ token: 'https://a.example/x', kind: 'url', line: 1 }, { token: '단독', kind: 'other', line: 2 }, { token: '혜택', kind: 'rule', line: 2, demoted: true }],
  }] });
  const ended = (kind: string, exprs: string[] = []) => ({ state: { end: { kind, carriers: ['KT'], exprs } } });
  it('회신 메일 원문 = 의심 조각이 든 줄 앞 ▶ · 뒤로 민 조각 · 그 밖 조각은 표시 0 · 찾기가 가려낸 부분이 있으면 그것만', () => {
    const t = '(광고) 하늘몰\n>https://a.example/x\n단독 혜택';
    expect(markedTemplateLines(t, hints())).toEqual(['(광고) 하늘몰', '▶ >https://a.example/x', '단독 혜택']);
    expect(markedTemplateLines(t, hints(ended('not_found', ['혜택'])))).toEqual(['(광고) 하늘몰', '>https://a.example/x', '▶ 단독 혜택']);
    expect(markedTemplateLines(t, null)).toEqual(t.split('\n'));
  });
  it('한 줄 = 끝난 찾기의 문장(화면 = 해요체 · 문자 = 합니다체) · 진행 중 · 멈춤 = 의심 부분 · 막힌 건을 알리는 문자에는 「찾았다」를 싣지 않는다', () => {
    const nf = hints(ended('not_found', ['혜택']));
    expect(spamHintLine(nf)).toBe('KT에 도착하는 글을 찾지 못했어요. 막는 부분: ‘혜택’');
    expect(spamHintLine(nf, true)).toBe('KT에 도착하는 글을 찾지 못했습니다. 막는 부분: ‘혜택’');
    for (const h of [hints(), hints({ state: { end: null } }), hints(ended('stopped'))]) expect(spamHintLine(h, true)).toBe('막혔을 수 있는 부분: 글 속 주소');
    expect(spamHintLine(hints(ended('found')))).toBe('도착하는 글을 찾았어요.');
    expect(spamHintLine(hints(ended('found')), true)).toBe('막혔을 수 있는 부분: 글 속 주소');
  });
});

describe('진단 대기 칸(last_test_result.diagHold)', () => {
  it('지금 문안 버전만 · 얹으면 검사 중 후보는 지운다 · 지우면 다른 칸은 그대로', () => {
    const hold = { parentTestId: 't1', version: 3, content: '글', rounds: 1, startedAt: '2026-11-24T00:00:00Z' };
    const row = { content_version: 3, last_test_result: { heldCandidate: { content: 'x' }, other: 1 } };
    const on = JSON.parse(diagHoldJson(row, hold)!);
    expect(on).toEqual({ other: 1, diagHold: hold });
    expect(diagHoldOf({ content_version: 3, last_test_result: on })).toEqual(hold);
    expect(diagHoldOf({ content_version: 4, last_test_result: on })).toBeNull();
    expect(JSON.parse(diagHoldJson({ last_test_result: on }, null)!)).toEqual({ other: 1 });
    expect(diagHoldJson({ last_test_result: { diagHold: hold } }, null)).toBeNull();
  });
  it('★ 1126 C164 찾은 글(diagFix) = 대기를 지우는 같은 값에 얹는다 · 지금 문안 버전만 · 그 뒤 대기를 지워도(장애 재시도) 남는다', () => {
    const hold = { parentTestId: 't1', version: 3, content: '글', rounds: 1, startedAt: '2026-11-26T00:00:00Z' };
    const fix = { version: 3, content: '바꾼 글', rounds: 1 };
    const on = JSON.parse(diagHoldJson({ last_test_result: { diagHold: hold, other: 1 } }, null, fix)!);
    expect(on).toEqual({ other: 1, diagFix: fix });
    expect(diagFixOf({ content_version: 3, last_test_result: on })).toEqual(fix);
    expect(diagFixOf({ content_version: 4, last_test_result: on })).toBeNull();
    expect(JSON.parse(diagHoldJson({ last_test_result: on }, null)!)).toEqual({ other: 1, diagFix: fix });
  });
});

describe('★ 1126 C164 승인 문자의 바꾼 곳 줄(설계서 §10-2 · 고객이 낸 글 ↔ 통과해 저장한 글)', () => {
  it('줄마다 「원래 → 바꾼」 · 주소를 바꿨으면 주소 줄 · 글이 같으면 줄 없음', () => {
    process.env.DM_SHORT_LINK_BASE = 'https://hlj.kr';
    expect(agencyFixLines('겨울 혜택 안내\n>https://tinyurl.example/zz9\n매장에서 만나요', '겨울 소식 안내\n>https://hlj.kr/Ab12cd\n매장에서 만나요')).toEqual([
      '스팸 검사에 걸려 아래처럼 바꿨습니다. 승인하시면 바꾼 글로 보냅니다.',
      '겨울 혜택 안내 → 겨울 소식 안내',
      '>https://tinyurl.example/zz9 → >https://hlj.kr/Ab12cd',
      '글 속 주소는 같은 곳으로 가는 한줄로 짧은 주소로 바꿨습니다.',
    ]);
    expect(agencyFixLines('같은 글', '같은 글')).toEqual([]);
    // 줄 수가 달라진 글(다듬기가 줄을 합침) = 줄 대조 없이 머리 줄만
    expect(agencyFixLines('첫 줄\n둘째 줄', '한 줄로 합친 글')).toEqual(['스팸 검사에 걸려 아래처럼 바꿨습니다. 승인하시면 바꾼 글로 보냅니다.']);
  });
});

describe('담당자 문자(M2)', () => {
  it('★ 1126 C164 — 「주소를 바꿔 주세요」로 멈추는 문자(4a)는 없다(문구 · 인자 0)', () => {
    const notify = read('utils/agency-send-notify.ts');
    expect(notify).not.toMatch(/addressCause|주소를 바꿔 주세요/);
  });
  it('막힘 문자 = 통신사 괄호 · 결과 한 줄(있을 때) · 「세 차례」 0', () => {
    const t = buildTestFailedNotify({ label: '건', carriers: ['KT', 'LG U+'], resultLine: '막혔을 수 있는 부분: 글 속 주소' });
    // ★ 2026-11-27 C167-C — 그대로 승인 = 담당자 주소(고를 수 있을 때 · 아래 C167 시험) · 로그인 주소 = 문안 고치기만
    expect(t).toBe('[대행발송] 문안이 스팸 검사에 걸렸습니다(KT, LG U+).\n건: 건\n막혔을 수 있는 부분: 글 속 주소\n문안을 고치려면 로그인해 주세요: hanjul.ai/agency-send');
    expect(buildTestFailedNotify({ label: '건' })).not.toMatch(/세 차례/);
  });
});

describe('배선(소스 계약)', () => {
  const worker = read('utils/agency-send-worker.ts');
  const change = read('utils/agency-send-change.ts');
  const mail = read('utils/agency-send-mail-worker.ts');
  it('워커 A 만 진단(diag: true) · 워커 B 는 진단 0 · 진단 대기 이어 보기가 runSpamRound 앞', () => {
    expect(worker.match(/runSpamRound\([^)]*\{ diag: true/g)?.length).toBe(1);
    expect(worker).toContain('await runSpamRound(target, overridden ? MAX_TEST_ROUNDS - 1 : 0);');   // ★ 2026-11-24 그대로 보내기 버전 = 한 차례 · 진단 옵션 없음은 그대로
    const a = worker.indexOf('const hold = diagHoldOf(row) ?? await recoverAgencyHold(row).catch(() => null);');   // ★ 1126 C164 — 대기가 없으면 판에서 되찾는다
    expect(a).toBeGreaterThan(-1);
    expect(a).toBeLessThan(worker.indexOf("await runSpamRound(row, 0, { diag: true, resume });"));
  });
  it('진단 시작은 resume 아닐 때만 · 막힘 사건 뒤 · 다듬기 앞', () => {
    const i = worker.indexOf('if (opts.diag && !opts.resume)');
    expect(i).toBeGreaterThan(worker.indexOf("if (!resumedT) await logEvent(row.id, 'spam_blocked'"));
    expect(i).toBeLessThan(worker.indexOf('const refined = await refineForSpam('));
  });
  it('★ 배포 2 Codex 2R — 진단 대기 뒤 T 근거 통과는 당일 검사로 치지 않는다(final_test_at 0 · 발송일 워커 B 가 검사)', () => {
    expect(worker).toContain("const sameDaySend = detail?.resumedFrom !== 'diag' && isSameKstDay(passedAt, new Date(row.requested_at));");
    expect(worker).toContain("testIds: [opts.resume.preferTestId], resumedFrom: 'diag'");
  });
  it('★ 배포 2 Codex 3R — 재개 첫 회차가 T 를 이어 본 통과도 진단 재개 표시(당일 검사 0)', () => {
    const a = worker.indexOf('const resumedT = ');
    const mark = worker.indexOf("if (resumedT) detail.resumedFrom = 'diag';");
    expect(mark).toBeGreaterThan(a);
    expect(mark).toBeLessThan(worker.indexOf("if (verdict === 'pass') return { verdict, passed: true, finalContent: content, rounds, detail, firstTest: firstTest ?? null };", a));   // ★ C167 통과에도 첫 회차
  });
  it('★ 1126 C164 · ★ 1222 C202 — 찾음 = 일감을 닫는 같은 트랜잭션에 찾은 글(diagFix) · 같은 row 에 얹어 이 주기의 검사 · 보류 저장이 본다 · 찾은 글은 이어 보기(resume)가 아니라 새 3사 검사 · 4a 0', () => {
    const diag = read('utils/agency-spam-diag.ts');
    const rel = diag.slice(diag.indexOf('export async function releaseAgencyDiag('), diag.indexOf('export async function agencyBlockSummary('));
    const upd = rel.indexOf('UPDATE agency_send_requests SET last_test_result = $3::jsonb');
    const close = rel.indexOf('await closeAgencyFix(String(row.id), hold.version, run);');
    expect(upd).toBeGreaterThan(-1);
    expect(close).toBeGreaterThan(upd);
    expect(rel).toContain('return withTransaction(async (run) => {');
    expect(rel.indexOf('if ((upd.rowCount ?? 0) === 0) return false;')).toBeLessThan(close);   // 접수를 놓쳤으면 남의 일감을 닫지 않는다
    const a = worker.indexOf('const hold = diagHoldOf(row) ?? await recoverAgencyHold(row).catch(() => null);');
    const blk = worker.slice(a, worker.indexOf('await runSpamRound(row, 0, { diag: true, resume });', a));
    expect(blk).toContain("const fix: DiagFix | null = step.kind === 'found' ? { version: hold.version, content: step.content, rounds: hold.rounds } : null;");
    expect(blk).toContain('await releaseAgencyDiag(row, token, hold, diagHoldJson(row, null, fix))');
    expect(blk).toContain("row.last_test_result = { ...(row.last_test_result && typeof row.last_test_result === 'object' ? row.last_test_result : {}), diagHold: undefined, ...(fix ? { diagFix: fix } : {}) };");
    expect(blk).toContain("else resume = { content: hold.content, rounds: hold.rounds, preferTestId: hold.parentTestId, passed: step.kind === 'pass' };");
    expect(worker).not.toMatch(/settleDiag4a|resumeAvoid/);
    // 재개 우선순위 = 검사 중이던 후보 > 찾은 글 > 지금 글(찾은 글은 후보 · 이어 보기가 없을 때만)
    const round = worker.slice(worker.indexOf('async function runSpamRound('), worker.indexOf('let firstTest:'));
    const held = round.indexOf('content = held.content;');
    const fixAt = round.indexOf('const fix = diagFixOf(row);');
    expect(held).toBeGreaterThan(-1);
    expect(fixAt).toBeGreaterThan(held);
    expect(round.slice(0, fixAt)).toContain('} else if (content === original) {');
    // 결과 칸을 안 쓰는 두 반려만 찾은 글을 지운다(같은 칸 대입은 한 줄) · 장애 갈래는 지우지 않는다
    expect((worker.match(/\{ dropDiagFix: true \}/g) || []).length).toBe(2);
    expect(worker).toContain("sets.push(opts.dropDiagFix ? `last_test_result = last_test_result - 'spamOverridable' - 'diagFix'` : `last_test_result = last_test_result - 'spamOverridable'`);");
    // 승인 링크 = 보여 준 글의 버전(savedVersion)으로 서명 · 바꾼 곳 줄 = 찾은 글을 거친 접수만 · 고객이 낸 글 ↔ 통과해 저장한 글
    expect(worker).toContain('const linkRow = { ...((await freshLinkFields(row.id)) || row), content_version: savedVersion };');
    expect(worker).toContain("const fixLines = viaFix ? agencyFixLines(String(row.original_content || ''), finalContent) : [];");
  });
  it('★ 배포 2 Codex 5R 구조 — 확인 문자 · 결과 행을 쓰는 문장(서버 전수) = 한 줄 키(id = $n) · 여러 줄은 한 단말 한 줄 보고뿐', () => {
    const walk = (dir: string): string[] => readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? (d.name === '__tests__' ? [] : walk(`${dir}/${d.name}`)) : d.name.endsWith('.ts') ? [`${dir}/${d.name}`] : []);
    const multi: string[] = [];
    for (const f of ['utils', 'routes', 'services'].flatMap(walk)) {
      for (const m of read(f).matchAll(/`([^`]*UPDATE (?:spam_test_probes|spam_filter_test_results)\b[^`]*)`/g)) {
        if (/\bid = \$/.test(m[1])) continue;
        multi.push(`${f} ${(m[1].match(/WHERE[^\n]*/) || [''])[0].trim().slice(0, 60)}`);
      }
    }
    expect(multi.sort()).toEqual([
      // 보고 = 한 단말의 한 줄(검사 · 통신사 · 유형 · 번호)
      'routes/spam-filter.ts WHERE test_id = $1 AND carrier = $2 AND message_type = $3 AN',
      // 확인 문자 한 줄 닫기 = 부르는 쪽이 한 줄 키(id · 유일 키 message_hash)를 넘긴다(아래 시험)
      'utils/spam-probe.ts WHERE ${oneRowWhere}',
      // 늦은 보고 표시 = 한 단말의 한 줄
      'utils/spam-test-queue.ts WHERE test_id = $1 AND phone = $2 AND carrier = $3 AND messa',
    ].sort());
    // 정리 작업 = 대상 id 를 먼저 읽고 한 줄씩(같은 조건을 다시 건다)
    const probe = read('utils/spam-probe.ts');
    expect(probe).toContain('closeProbeRow(`id = $${params.length + 1} AND ${probeWhere}`, [...params, id], probeTo, resultTo);');
    // ★ 6R — 보고 매칭 = 유일 키 한 줄을 고르기 · 기한 · 쓰기가 한 문장(closeProbes 의 두 단계를 거치지 않는다)
    const match = probe.slice(probe.indexOf('export async function matchProbeReport('));
    const matchBody = match.slice(0, match.indexOf('\n}\n'));
    expect(matchBody).toContain("const got = await closeProbeRow(\n    `message_hash = $1 AND phone = $2 AND carrier = $3 AND status IN ('claimed', 'sent') AND (deadline_at IS NULL OR deadline_at >= NOW())`");
    expect(matchBody).not.toContain('closeProbes(');
    expect(probe).toContain("WHERE t.id = $3 AND p.result_id = t.id AND p.status IN ('received', 'expired')");
    expect(probe).toContain("WHERE p.id = $1 AND p.result_id = r.id AND p.status = 'claimed'");
    expect(read('utils/spam-test-queue.ts')).toContain('WHERE id = $1 AND received = false AND result IS NULL');
  });
  it('문안 수정 = 잠근 행에서 진단 대기를 읽고 같은 트랜잭션 COMMIT 앞에서 닫는다', () => {
    const lock = change.indexOf('const openDiag = lockedRow.rows[0] ? diagHoldOf(lockedRow.rows[0]) : null;');
    const close = change.indexOf('if (openDiag) await closeAgencyFix(input.requestId, openDiag.version, q);');
    expect(lock).toBeGreaterThan(-1);
    expect(close).toBeGreaterThan(lock);
    expect(close).toBeLessThan(change.indexOf("await client.query('COMMIT'); committed = true;"));
  });
  it('메일 틱 = 회신 재시도 다음에 검사 결과 회신 패스(실패해도 틱을 멈추지 않음)', () => {
    expect(mail.indexOf('await sendPendingSpamResultMails(mailbox).catch(')).toBeGreaterThan(mail.indexOf('await retryPendingReplies(mailbox);'));
  });
  it('화면 = 검사 창이 카드를 그린다 · 진행 기록 표에 새 사건 둘 · 경고 창에 한 줄', () => {
    const FE = join(SRC, '..', '..', 'frontend', 'src');
    const modal = readFileSync(join(FE, 'components', 'SpamFilterTestModal.tsx'), 'utf8');
    const log = readFileSync(join(FE, 'components', 'agency', 'AgencyEventLog.tsx'), 'utf8');
    const warn = readFileSync(join(FE, 'components', 'direct-send', 'SendSpamWarnModal.tsx'), 'utf8');
    expect(modal).toContain('<SpamBlockHintCard');
    expect(log).toMatch(/spam_hint: '/);
    expect(log).toMatch(/spam_result_mail: '/);
    expect(warn).toContain("variant === 'blocked' && hintLine");
  });
  it('고객 문구 = 검사 방식 낱말 · 모델명 · 우리 쪽 원인 단정 · 줄표 0(새 화면 · 정본 문구 파일)', () => {
    const FE = join(SRC, '..', '..', 'frontend', 'src');
    const card = readFileSync(join(FE, 'components', 'SpamBlockHintCard.tsx'), 'utf8');
    const strings = (src: string) => (src.match(/'[^'\n]*'|`[^`\n]*`/g) || []).join('\n');
    for (const s of [strings(card), strings(read('utils/spam-diag.ts')), strings(read('utils/agency-spam-diag.ts')), strings(read('utils/spam-fix/fix-plan.ts')), strings(read('routes/spam-fix.ts'))]) {
      expect(s).not.toMatch(/테스트폰|시험 폰|시험폰|실제 휴대폰|장비 문제|Claude|Anthropic|GPT|Sonnet|Opus|Haiku|—/);
    }
  });
});

describe('★ 1124 회사 스위치(슈퍼관리자 · companies.spam_diag_enabled · ENV 없앰)', () => {
  const FE = join(SRC, '..', '..', 'frontend', 'src');
  const fe = (p: string) => readFileSync(join(FE, p), 'utf8');
  it('판정 = diagEnabledFor 한 곳 · ENV 스위치 잔존 0(서버 전수)', () => {
    const walk = (dir: string): string[] => readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? (d.name === '__tests__' ? [] : walk(`${dir}/${d.name}`)) : d.name.endsWith('.ts') ? [`${dir}/${d.name}`] : []);
    const all = ['utils', 'routes', 'services', 'config'].flatMap(walk);
    expect(all.filter((f) => /SPAM_DIAG_SENDS|diagSendsOn/.test(read(f)))).toEqual([]);
    expect(all.filter((f) => /diagEnabledFor\(/.test(read(f))).sort()).toEqual(['routes/ai.ts', 'utils/spam-diag-gate.ts', 'utils/spam-diag.ts', 'utils/spam-fix/fix-run.ts']);
    expect(read('utils/spam-diag-gate.ts')).toContain("(to_jsonb(c) ->> 'spam_diag_enabled') = 'true' AS on FROM companies c WHERE c.id = $1::uuid");
  });
  it('슈퍼관리자 API = GET · PATCH /companies/:id/spam-diag · 슈퍼관리자 · uuid · boolean 필수 · 칸 없음 503', () => {
    const admin = read('routes/admin.ts');
    expect(admin).toContain("router.get('/companies/:id/spam-diag', authenticate, requireSuperAdmin, requireUuidId,");
    expect(admin).toContain("router.patch('/companies/:id/spam-diag', authenticate, requireSuperAdmin, requireUuidId,");
    const patch = admin.slice(admin.indexOf("router.patch('/companies/:id/spam-diag'"));
    const body = patch.slice(0, patch.indexOf('\n});\n'));
    expect(body).toContain("if (typeof enabled !== 'boolean') return res.status(400)");
    expect(body).toContain("migrationPendingBody('companies.spam_diag_enabled ALTER')");
  });
  it('★ 1124 확인 문자 1분 · Codex 2R — 검사 창 다시 읽기 = 응답이 지금 검사(liveIdRef)의 것일 때만 적용(「다시 검사」 뒤 옛 응답 무시)', () => {
    const modal = fe('components/SpamFilterTestModal.tsx');
    const poll = modal.slice(modal.indexOf('const pollResults = async (id: string) => {'));
    const body = poll.slice(0, poll.indexOf('\n  };\n'));
    const json = body.indexOf('const data = await res.json();');
    const guard = body.indexOf('if (!res.ok || liveIdRef.current !== id || seq <= appliedSeqRef.current) return;');   // ★ Codex 7R — 실패 응답은 순번을 올리지 않는다
    // ★ Codex 6R — 응답 순번: 보낼 때 순번을 받고(fetch 앞) · 적용한 가장 늦은 순번 이하의 응답은 버리고 · 적용할 때 그 순번을 적는다(상태 쓰기 앞)
    expect(body.indexOf('const seq = ++pollSeqRef.current;')).toBeGreaterThan(-1);
    expect(body.indexOf('const seq = ++pollSeqRef.current;')).toBeLessThan(body.indexOf('await fetch('));
    expect(body.indexOf('appliedSeqRef.current = seq;')).toBeGreaterThan(guard);
    expect(body.indexOf('appliedSeqRef.current = seq;')).toBeLessThan(body.indexOf('setResults('));
    expect(json).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(json);
    for (const apply of ['setResults(', 'setHints(', 'setFinalBy(', 'setStatus(', 'startSlowPoll()']) expect(body.indexOf(apply)).toBeGreaterThan(guard);
    // ★ Codex 3R 구조 — 15초 다시 읽기 타이머 = startSlowPoll 한 곳 · 틱마다 지금 검사(liveIdRef)를 읽는다(옛 id 를 붙잡지 않음)
    expect((modal.match(/slowRef\.current = setInterval\(/g) || []).length).toBe(1);
    // ★ Codex 4R — 지금 검사가 없으면 걸지 않음 · 틱에서 없으면 스스로 끔 · 닫힘(언마운트) = 지금 검사를 먼저 비우고 타이머 끔(두 갈래)
    expect(modal).toContain('if (!mountedRef.current || slowRef.current || !liveIdRef.current) return;');
    expect(modal).toMatch(/slowRef\.current = setInterval\(\(\) => \{\s*const cur = liveIdRef\.current;\s*if \(!cur\) \{ if \(slowRef\.current\) \{ clearInterval\(slowRef\.current\); slowRef\.current = null; \} return; \}\s*void pollResults\(cur\);/);
    expect((modal.match(/return \(\) => \{ mountedRef\.current = false; liveIdRef\.current = null; clearTimers\(\); \};/g) || []).length).toBe(2);
    expect(modal).not.toMatch(/return \(\) => clearTimers\(\);/);
    // ★ Codex 5R — 타이머를 거는 세 자리(카운트다운 · 빠른 읽기 · 15초 읽기) = 창이 열려 있을 때만(닫힌 뒤 늦게 끝난 요청이 되살리지 않음)
    expect((modal.match(/= setInterval\(/g) || []).length).toBe(3);
    for (const [fn, timer] of [['const startServerBasedCountdown = useCallback(() => {', 'countdownRef.current = setInterval('], ['const startPolling = useCallback((id: string) => {', 'pollRef.current = setInterval('], ['const startSlowPoll = () => {', 'slowRef.current = setInterval(']]) {
      const at = modal.indexOf(fn);
      const seg = modal.slice(at, modal.indexOf(timer, at));
      expect(at, fn).toBeGreaterThan(-1);
      expect(seg, fn).toMatch(/if \(!mountedRef\.current[^)]*\) return;/);
    }
    expect(modal).toContain('    mountedRef.current = true;\n    if (journeyStep)');
    expect(modal).toContain('const resetForRetest = useCallback(() => {');
    expect(modal.slice(modal.indexOf('const resetForRetest'))).toMatch(/^[\s\S]{0,600}liveIdRef\.current = null;/);
  });
  it('화면 = 회사 상세 기본 탭에 스위치(값은 컴포넌트가 직접 GET · PATCH) · 꺼진 회사 카드 = 다시 확인 칸째 숨김', () => {
    expect(fe('components/admin/company-detail/tabs/CompanyBasicTab.tsx')).toContain('<SpamDiagSwitch companyId={editCompany.id} showAlert={showAlert} />');
    const sw = fe('components/admin/company-detail/SpamDiagSwitch.tsx');
    expect(sw).toContain('fetch(`/api/admin/companies/${companyId}/spam-diag`, { headers');
    expect(sw).toContain("method: 'PATCH'");
    expect(sw).not.toMatch(/window\.(alert|confirm)|\balert\(|confirm\(/);
    // ★ 1222 C202 — 스위치 이름 · 설명 = 지금 동작 · 꺼진 회사 = 찾기 칸째 숨김(서버의 fix.can)
    expect(sw).toContain('스팸 문안 고치기');
    expect(sw).not.toMatch(/뺀 글|원인을 좁힙/);
    const card = fe('components/SpamBlockHintCard.tsx');
    expect(read('utils/spam-diag.ts')).toContain('can: !isAutoSpamSource(h.parent.source) && await diagEnabledFor(h.parent.companyId)');
    expect(card).toContain('{canAct && hints.fix?.can && (');
    expect(card).toContain('const canAct = !!template && !!onApply;');
    expect(card).not.toMatch(/\/diagnose|주소 빼고|줄 빼고|빼니 도착|빼도 /);
  });
});
