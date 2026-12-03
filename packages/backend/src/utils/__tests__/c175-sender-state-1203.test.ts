/**
 * C175 B — 발신프로필 외부 상태(IMC status · 차단 · 휴면 · 채널 profileStatus) 쓰기 · 판정 · 표시 한 곳
 *   설계서 docs/2026-12-03-c175-alimtalk-four-tickets-design.md §3-B · 접수 cmx49s0jr3560jnschzlbrvi0(재오픈)
 *
 * 옛: 쓰기 넷이 IMC 응답을 따로 풀고(기본값 NORMAL) · 저장 글자 A · NORMAL · D · DELETED 를 접는 자리가 없어
 *   중지(S)가 정상 · 삭제(DELETED)가 템플릿 칩에 안 뜸 · 슈퍼 표에 「A」 · 휴면해제 단추 조건이 저장에 없는 값(DORMANT) · 채널 상태 칸 없음.
 * 기대값 = IMC 명세(GET /kakao-management/api/v1/sender/{senderKey} · status A · S · D · profileStatus A · C · B · E · D) · D131 실측 응답 예.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import {
  imcSenderStateOf, imcSenderStateSql, senderChannelColumnReady, senderProfileStateView, kakaoSendStateView, imcSenderStateView,
  IMC_STATE_COLUMNS, resetSenderChannelColumnMemory,
} from '../kakao-template-state';

const SRC = join(__dirname, '..', '..');
const FE = join(SRC, '..', '..', 'frontend', 'src');
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : walk(p);
  return /\.tsx?$/.test(n) && !/\.(test|verify)\.tsx?$/.test(n) ? [p] : [];
});
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

describe('① 판정 · 표시 = 저장 글자 접기 한 곳', () => {
  // [입력 · 기대 글자 · 기대 해제] — 무거운 순 = 차단 > 삭제 > 채널 차단 > 채널 삭제 > 채널 비활성 > 중지 > 휴면 > 정상 > 확인 전
  const CASES: Array<[Record<string, any>, string, 'sender' | null]> = [
    [{ status: 'A' }, '정상', null],
    [{ status: 'NORMAL' }, '정상', null],
    [{ status: 'S' }, '중지', null],
    [{ status: 'D' }, '삭제', null],
    [{ status: 'DELETED' }, '삭제', null],
    [{ status: 'PENDING' }, '확인 전', null],
    [{ status: null }, '확인 전', null],
    [{}, '확인 전', null],
    [{ status: 'A', dormant_yn: 'Y' }, '휴면', 'sender'],
    [{ status: 'A', block_yn: 'Y' }, '차단', null],
    [{ status: 'DELETED', block_yn: 'Y' }, '차단', null],
    [{ status: 'S', dormant_yn: 'Y' }, '중지', null],
    [{ status: 'A', imc_channel_status: 'A' }, '정상', null],
    [{ status: 'A', imc_channel_status: 'C' }, '채널 비활성', null],
    [{ status: 'A', imc_channel_status: 'B' }, '채널 차단', null],
    [{ status: 'A', imc_channel_status: 'E' }, '채널 삭제', null],
    [{ status: 'A', imc_channel_status: 'D' }, '채널 삭제', null],
    [{ status: 'S', imc_channel_status: 'C' }, '채널 비활성', null],
    [{ status: 'A', dormant_yn: 'Y', imc_channel_status: 'C' }, '채널 비활성', null],
    [{ status: 'DELETED', imc_channel_status: 'B' }, '삭제', null],
    [{ status: 'PENDING', imc_channel_status: 'C' }, '채널 비활성', null],
    [{ status: 'a', imc_channel_status: ' c ' }, '채널 비활성', null],
    [{ status: 'X', imc_channel_status: 'Z' }, '확인 전', null],
  ];
  it.each(CASES)('%j → %s', (row, label, releasable) => {
    const v = senderProfileStateView(row);
    expect(v.label).toBe(label);
    expect(v.releasable).toBe(releasable);
  });
  it('확인 전 = 회색(muted) · 정상 = ok', () => {
    expect(senderProfileStateView({}).tone).toBe('muted');
    expect(senderProfileStateView({ status: 'A' }).tone).toBe('ok');
  });
  it('템플릿 칩의 프로필 갈래 = 같은 접기(DELETED · 중지 · 채널)', () => {
    const code = (s: any) => kakaoSendStateView({ imc_template_status: 'A' }, s)?.code;
    expect(code({ status: 'DELETED' })).toBe('sender_deleted');
    expect(code({ status: 'S' })).toBe('sender_stopped');
    expect(code({ status: 'A', imc_channel_status: 'C' })).toBe('sender_channel_inactive');
    expect(code({ status: 'A', imc_channel_status: 'B' })).toBe('sender_channel_blocked');
    expect(code({ status: 'A', imc_channel_status: 'E' })).toBe('sender_channel_deleted');
    expect(code({ status: 'NORMAL' })).toBe('normal');
    expect(code({ status: 'PENDING' })).toBe('normal');
    expect(kakaoSendStateView({ imc_template_status: 'A' }, { status: 'S' })?.label).toBe('프로필 중지');
  });
});

describe('② 쓰기 = IMC 응답 한 곳에서 풀기', () => {
  it('D131 실측 응답 예', () => {
    expect(imcSenderStateOf({ senderKey: 'k', uuid: '@invitocorp', status: 'A', block: false, dormant: false, profileStatus: 'A' }))
      .toEqual({ status: 'A', block: 'N', dormant: 'N', channel: 'A' });
  });
  it('명세 밖 · 빈 값 = null(모름) · 참 거짓 없음 = N(지금 쓰기와 같음)', () => {
    expect(imcSenderStateOf({ status: 's', block: true, dormant: true, profileStatus: 'c' })).toEqual({ status: 'S', block: 'Y', dormant: 'Y', channel: 'C' });
    expect(imcSenderStateOf({ status: 'NORMAL', profileStatus: 'X' })).toEqual({ status: null, block: 'N', dormant: 'N', channel: null });
    expect(imcSenderStateOf(undefined)).toEqual({ status: null, block: 'N', dormant: 'N', channel: null });
  });
  it('조각 = 칸 준비됨이면 채널 칸 포함 · 아니면 채널 칸만 빠지고 나머지 글자 같음', () => {
    const st = imcSenderStateOf({ status: 'A', profileStatus: 'C' });
    const p1: any[] = ['x'];
    const a = imcSenderStateSql(p1, st, true);
    expect(p1).toEqual(['x', 'A', 'N', 'N', 'C']);
    expect(a.columns).toBe('status, block_yn, dormant_yn, imc_channel_status');
    expect(a.values).toBe("COALESCE($2::varchar, 'PENDING'), $3, $4, $5");
    expect(a.set).toBe('status = COALESCE($2::varchar, status), block_yn = $3, dormant_yn = $4, imc_channel_status = $5');
    const p2: any[] = ['x'];
    const b = imcSenderStateSql(p2, st, false);
    expect(p2).toEqual(['x', 'A', 'N', 'N']);
    expect(b.columns).toBe('status, block_yn, dormant_yn');
    expect(b.values).toBe("COALESCE($2::varchar, 'PENDING'), $3, $4");
    expect(b.set).toBe('status = COALESCE($2::varchar, status), block_yn = $3, dormant_yn = $4');
  });
  it('가져오기 응답 status A + profileStatus C = 채널 C 저장 · 표시 「채널 비활성」', () => {
    const st = imcSenderStateOf({ status: 'A', profileStatus: 'C' });
    expect(senderProfileStateView({ status: st.status, block_yn: st.block, dormant_yn: st.dormant, imc_channel_status: st.channel }).label).toBe('채널 비활성');
  });
});

describe('③ 소스 계약 — 쓰기 · 화면이 CT 를 지난다', () => {
  const be = walk(SRC).map((f) => ({ f, s: strip(read(f)) }));
  it('발신프로필 INSERT · UPDATE 파일 = 참 거짓 인라인 파싱 0 · 기본값 NORMAL 0', () => {
    const writers = be.filter(({ s }) => /(INSERT INTO|UPDATE) kakao_sender_profiles/.test(s));
    expect(writers.length).toBeGreaterThan(0);
    const bad = writers.filter(({ s }) => /\.(block|dormant) === true/.test(s) || /\.status \|\| 'NORMAL'/.test(s)).map(({ f }) => f);
    expect(bad).toEqual([]);
  });
  it('IMC 응답을 쓰는 셋 + 새 등록 = 조각 하나(imcSenderStateSql)', () => {
    const al = strip(read(join(SRC, 'routes', 'alimtalk.ts')));
    const gw = strip(read(join(SRC, 'routes', 'gateway-templates.ts')));
    const jobs = strip(read(join(SRC, 'utils', 'alimtalk-jobs.ts')));
    expect((al.match(/imcSenderStateSql\(/g) || []).length).toBe(2);   // 새 등록 · 단건 가져오기
    expect(al).toContain('imcSenderStateSql(insParams, imcSenderStateOf(r.data), false)');   // 새 등록 = 채널 안 씀
    expect(al).toContain('imcSenderStateSql(insParams, imcSenderStateOf(d), await senderChannelColumnReady(query))');
    expect(gw).toContain('imcSenderStateSql(insParams, imcSenderStateOf(sender), await senderChannelColumnReady(query))');
    expect(jobs).toContain('imcSenderStateSql(params, state, channelReady)');
    expect(jobs).toContain("COALESCE(status, 'PENDING') <> $1");   // 동기화 대상 = 중지 상수 인자
    expect(jobs).toContain('SENDER_PROFILE_DISABLED_STATUS');
  });
  it('화면 = 저장 글자 · 참 거짓을 직접 보지 않는다(state_view 만)', () => {
    const bad = walk(FE).filter((f) => /\b(block_yn|dormant_yn) === 'Y'|\.status === 'DORMANT'/.test(strip(read(f))));
    expect(bad).toEqual([]);
    const sec = read(join(FE, 'components', 'alimtalk', 'AlimtalkSendersSection.tsx'));
    expect(sec).toContain("s.state_view?.releasable === 'sender'");
  });
  it('템플릿 CT 의 프로필 갈래 = senderProfileStateView', () => {
    const ct = strip(read(join(SRC, 'utils', 'kakao-template-state.ts')));
    const body = ct.slice(ct.indexOf('export function kakaoSendStateView('));
    expect(body.slice(0, body.indexOf('\n}\n'))).toContain('senderProfileStateView(');
    expect(body.slice(0, body.indexOf('\n}\n'))).not.toMatch(/s\.(status|block_yn|dormant_yn)/);
  });
});

describe('④ 발신프로필 휴면 해제 = 휴면 칸만 N(status 안 씀)', () => {
  it('라우트', () => {
    const al = strip(read(join(SRC, 'routes', 'alimtalk.ts')));
    const at = al.indexOf("'/senders/:id/release'");
    const route = al.slice(at, al.indexOf('router.', at + 10));
    expect(route).toContain(`SET dormant_yn = 'N', updated_at = now() WHERE id = $1`);
    expect(route).not.toMatch(/SET[^`]*\bstatus\s*=/);
  });
});

describe('⑤ 1단계 = 발송 막음 0', () => {
  it('프로필 갈래 모든 상태 blocksSend false', () => {
    for (const s of [{ status: 'S' }, { status: 'DELETED' }, { imc_channel_status: 'B' }, { imc_channel_status: 'C' }, { imc_channel_status: 'E' }, { dormant_yn: 'Y' }, { block_yn: 'Y' }]) {
      expect(kakaoSendStateView({ imc_template_status: 'A' }, s)?.blocksSend).toBe(false);
    }
  });
});

describe('⑥ 새 칸(C175-DDL-1) — 이름이 나오는 자리 = CT 한 곳 · 준비 판정', () => {
  it('imc_channel_status 글자 = kakao-template-state.ts 밖 0 · C170 칸 셋 그대로', () => {
    const hits = [...walk(SRC), ...walk(FE)].filter((f) => !/kakao-template-state\.ts$/.test(f) && /imc_channel_status/.test(strip(read(f))));
    expect(hits).toEqual([]);
    expect([...IMC_STATE_COLUMNS]).toEqual(['imc_template_status', 'imc_dormant_yn', 'imc_block_yn']);
  });
  it('템플릿 판정 조회 = to_jsonb 로 읽음(칸 없음 = NULL · 오류 0)', () => {
    const ct = read(join(SRC, 'utils', 'kakao-template-state.ts'));
    expect(ct).toContain("to_jsonb(p) ->> '${SENDER_CHANNEL_COLUMN}' AS sender_channel_status");
  });
  it('준비 판정 = 있음 기억 · 없음 = 다음에 다시 봄 · 없음 경보 한 번', async () => {
    resetSenderChannelColumnMemory();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let present = false;
    const run = vi.fn(async () => ({ rows: present ? [{ ok: 1 }] : [] }));
    expect(await senderChannelColumnReady(run)).toBe(false);
    expect(await senderChannelColumnReady(run)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('DB_MIGRATION_PENDING — kakao_sender_profiles ALTER 실행 요청');
    present = true;
    expect(await senderChannelColumnReady(run)).toBe(true);
    expect(await senderChannelColumnReady(run)).toBe(true);
    expect(run).toHaveBeenCalledTimes(3);
    warn.mockRestore();
    resetSenderChannelColumnMemory();
  });
});

describe('⑦ 「정상 프로필」 SQL = CT 조각 한 곳(Codex 구현 1R #1 · 옛 = 세 곳이 status = NORMAL 만 봐서 동기화 글자 A 를 놓침)', () => {
  it('채널 능력 · 고객 선호 채널 · 플래너 알림톡 = senderProfileNormalSql 을 부른다', () => {
    for (const f of ['source-aware-channel-selector.ts', 'unified-customer-profile.ts']) {
      expect(strip(read(join(SRC, 'utils', f))), f).toContain("${senderProfileNormalSql('p')}");
    }
    // 플래너 = 쓸 수 있는 프로필 조각(plannerUsableProfileSql) 안에서 부른다(⑨)
    expect(strip(read(join(SRC, 'utils', 'planner-alimtalk.ts')))).toContain('AND ${senderProfileNormalSql(alias)}');
  });
  it('kakao_sender_profiles 를 읽는 백엔드 소스에 NORMAL 글자 = CT 밖 0', () => {
    const hits = walk(SRC).filter((f) => !/kakao-template-state\.ts$/.test(f))
      .filter((f) => { const s = strip(read(f)); return /kakao_sender_profiles/.test(s) && /'NORMAL'/.test(s); });
    expect(hits).toEqual([]);
  });
});

describe('⑧ 가져오기 창(IMC 목록) 상태 칸 = 같은 판정(옛 = IMC status 글자 하나만 그려 휴면 · 차단 프로필도 「A」)', () => {
  it('IMC 목록 항목 → 판정 · 글자(명세 status A · S · D · block · dormant · profileStatus)', () => {
    const CASES: Array<[Record<string, any>, string]> = [
      [{ status: 'A', block: false, dormant: false, profileStatus: 'A' }, '정상'],
      [{ status: 'A', dormant: true }, '휴면'],
      [{ status: 'A', block: true }, '차단'],
      [{ status: 'D' }, '삭제'],
      [{ status: 'S' }, '중지'],
      [{ status: 'A', profileStatus: 'C' }, '채널 비활성'],
      [{ status: 'X' }, '확인 전'],
      [{}, '확인 전'],
    ];
    for (const [it, label] of CASES) expect(imcSenderStateView(it).label, JSON.stringify(it)).toBe(label);
    expect(imcSenderStateView({ status: 'A', dormant: true }).releasable).toBe('sender');
  });
  it('라우트 GET /senders/imc = 항목마다 같은 판정을 같은 순서로 붙임(원문 imc 그대로)', () => {
    const r = strip(read(join(SRC, 'routes', 'alimtalk.ts')));
    expect(r).toContain('const state_views = (r.data?.list ?? []).map(imcSenderStateView);');
    expect(r).toContain('return res.json({ success: true, imc: r, state_views });');
  });
  it('IMC 목록을 부르는 화면 = state_views 를 그리고 IMC status 글자를 직접 읽지 않음', () => {
    const fe = walk(FE).filter((f) => /senders\/imc\?/.test(read(f)));
    expect(fe.length).toBeGreaterThan(0);
    for (const f of fe) {
      const s = strip(read(f));
      expect(s, f).toContain('data?.state_views');
      expect(s, f).toMatch(/const search = async \(\) => \{\s*if \(searching\) return;/);   // 검색 중 재검색 0(Codex 2R)
      expect(/\bit\?\.(status|senderStatus|state)\b/.test(s), f).toBe(false);
    }
  });
});

describe('⑨ 플래너 알림톡 재진입 = 템플릿을 등록한 발신프로필(Codex 구현 2R · 실 PG = c175-planner-retry-1203.pg.test.ts)', () => {
  it('이미 있는 템플릿 갈래 = 그 템플릿의 프로필로 검수 재요청 · 회사 기본 프로필은 새 등록 갈래 둘만', () => {
    const s = strip(read(join(SRC, 'utils', 'planner-alimtalk.ts')));
    expect(s).toContain('const existing = await loadPlannerTemplateWithProfile(tp.companyId, templateKey);');
    expect(s).toContain('return await requestInspectionAndMark(tp, existing.profile, existing.rowId,');
    expect((s.match(/requestInspectionAndMark\(tp, profile,/g) || []).length).toBe(2);
  });
  it('새 등록 · 재진입 = 같은 「쓸 수 있는 프로필」 조각(Codex 3R · 옛 2R 판 = 재진입이 사용 중지 · 휴면 프로필 키로도 요청)', () => {
    const s = strip(read(join(SRC, 'utils', 'planner-alimtalk.ts')));
    expect((s.match(/\$\{plannerUsableProfileSql\('p'\)\}/g) || []).length).toBe(2);
    expect(s).toContain('if (!existing.profile) {');
  });
  it('IMC 검수 요청 식별자 = 템플릿 키(라우트 imcTemplateKey 와 같음 · Codex 3R)', () => {
    const s = strip(read(join(SRC, 'utils', 'planner-alimtalk.ts')));
    expect(s).toContain('imc.requestInspection(profile.profileKey, templateKey,');
  });
});
