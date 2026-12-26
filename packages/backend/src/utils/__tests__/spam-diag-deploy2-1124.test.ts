/**
 * 막힌 부분 짚어 보기 배포 2(★2026-11-24 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §7 · §8 · §11)
 *   의심 부분 · 한 줄 요약 · 담당자 문자 · 배선(처음 막힌 검사를 적는 자리 · 문안 수정 · 메일 틱 · 화면) · 고객 문구 금지 낱말.
 *   ★ 2026-12-22 C202 — 찾기 = 스팸 문안 고치기 엔진(spam-fix-1222.test.ts) · ★ 2026-12-26 — 대행발송 · 유료 검사 창에서는 뺐다(AI 오퍼레이터 + 무료 체험 검사만).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

vi.mock('../../config/database', () => ({ default: { connect: vi.fn(), query: vi.fn() }, query: vi.fn(async () => ({ rows: [] })), mysqlQuery: vi.fn() }));

import { markedTemplateLines, spamHintLine, type SpamBlockHints } from '../spam-diag';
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
  const mail = read('utils/agency-send-mail-worker.ts');
  it('★ 1226 대행발송은 고치기 엔진을 부르지 않는다 — 막히면 다듬기로 · 처음 막힌 검사만 적는다(담당자 문자 · 회신 메일의 근거)', () => {
    for (const f of ['utils/agency-send-worker.ts', 'utils/agency-send-change.ts', 'utils/agency-spam-diag.ts', 'utils/agency-send-notify.ts']) {
      expect(read(f), f).not.toMatch(/spam-fix\/|diagHold|diagFix|startFixRun|closeAgencyFix/);
    }
    expect(worker.match(/runSpamRound\([^)]*\{ first: true/g)?.length).toBe(1);   // 워커 A 만 적는다
    expect(worker).toContain('await runSpamRound(target, overridden ? MAX_TEST_ROUNDS - 1 : 0);');   // ★ 2026-11-24 그대로 보내기 버전 = 한 차례
    const note = worker.indexOf('await noteAgencySpamHint(');
    expect(note).toBeGreaterThan(worker.indexOf("await logEvent(row.id, 'spam_blocked'"));
    expect(note).toBeLessThan(worker.indexOf('const refined = await refineForSpam('));
    expect(worker).toContain('const sameDaySend = isSameKstDay(passedAt, new Date(row.requested_at));');
    // 승인 링크 = 보여 준 글의 버전(savedVersion)으로 서명
    expect(worker).toContain('const linkRow = { ...((await freshLinkFields(row.id)) || row), content_version: savedVersion };');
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
    expect(all.filter((f) => /diagEnabledFor\(/.test(read(f))).sort()).toEqual(['routes/ai.ts', 'utils/spam-diag-gate.ts']);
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
    expect(read('utils/spam-diag.ts')).toContain("can: trial && trialFixLeft(h.fix) && await fixOpenFor('check', h.parent.companyId)");   // ★ 1226 막힌 무료 체험 검사만
    expect(card).toContain('{canAct && (run ? run.end?.retry : hints.fix?.can && (!runId || !!gone)) && (');
    expect(card).toContain('const canAct = !!template && !!onApply;');
    expect(card).not.toMatch(/\/diagnose|주소 빼고|줄 빼고|빼니 도착|빼도 /);
  });
});
