/**
 * ★ 2026-12-01 C170 B — 알림톡 템플릿 · 발신프로필 외부 상태 CT(kakao-template-state.ts) 계약 시험(설계서 §3-B)
 *   ① 판정 표(명세 값 전부 · R = 정상 아님 · 무거운 순) ② 쓰기 바뀜 판정 ③ 소스(목록 셋 state_view · 해제 주소 실재 · 세 칸 SET · 화면 판정 0 = root-ledger R117)
 *   ④ 1단계 = 발송 막음 0(지금 운영과 같음) ⑤ 휴면 해제 순서 · 칸 없음 처리. 실 PG = kakao-template-state-pg-1201.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { stripComments } from './helpers/producer-scan';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import {
  kakaoSendStateView, imcTemplateStateOf, imcTemplateStateSet, kakaoStateRank, releaseTemplateDormant, withImcStateColumns,
  resetImcStatusColumnMemory, isImcStatusColumnKnownMissing, type KakaoStateCode,
} from '../kakao-template-state';
import { decideKakaoTemplateSendable } from '../kakao-template-guard-core';

const BACK = resolve(__dirname, '..', '..');
const FRONT = resolve(__dirname, '../../../../frontend/src');
const strip = (s: string) => stripComments(s.replace(/\r\n/g, '\n'));

describe('① 판정 표', () => {
  const code = (t: any, s?: any) => kakaoSendStateView(t, s)?.code ?? null;
  it('템플릿 칸 = A 정상 · R 대기 · S 중지 · 휴면 · 차단 · 모름 = null(칩 없음)', () => {
    expect(code({ imc_template_status: 'A' })).toBe('normal');
    expect(code({ imc_template_status: 'R' })).toBe('pending');
    expect(code({ imc_template_status: ' s ' })).toBe('stopped');
    expect(code({ imc_template_status: 'A', imc_dormant_yn: 'Y' })).toBe('dormant');
    expect(code({ imc_template_status: 'A', imc_block_yn: 'Y' })).toBe('blocked');
    expect(code({ imc_template_status: null })).toBeNull();
    expect(code(null)).toBeNull();
    expect(code({ imc_dormant_yn: 'N', imc_block_yn: 'N' })).toBeNull();
  });
  it('발신프로필 = 휴면 · 차단 · 삭제(D)', () => {
    expect(code({ imc_template_status: 'A' }, { dormant_yn: 'Y' })).toBe('sender_dormant');
    expect(code({ imc_template_status: 'A' }, { block_yn: 'Y' })).toBe('sender_blocked');
    expect(code({ imc_template_status: 'A' }, { status: 'D' })).toBe('sender_deleted');
    // 템플릿 칸이 없어도(DDL 전) 발신프로필 상태는 보인다
    expect(code({}, { dormant_yn: 'Y' })).toBe('sender_dormant');
  });
  it('R = 정상 아님(대기 · 주의 · 정렬 = 정상 다음)', () => {
    const r = kakaoSendStateView({ imc_template_status: 'R' })!;
    expect(r.label).toBe('대기(발송 전)');
    expect(r.tone).toBe('warn');
    expect(kakaoStateRank(r)).toBe(1);
    expect(kakaoStateRank(kakaoSendStateView({ imc_template_status: 'A' }))).toBe(0);
    expect(kakaoStateRank(null)).toBe(0);
    expect(kakaoStateRank(kakaoSendStateView({ imc_dormant_yn: 'Y' }))).toBe(2);
  });
  it('가장 무거운 하나 = 차단 > 프로필 차단 > 프로필 삭제 > 중지 > 휴면 > 프로필 휴면 > 대기', () => {
    expect(code({ imc_template_status: 'S', imc_dormant_yn: 'Y', imc_block_yn: 'Y' }, { block_yn: 'Y' })).toBe('blocked');
    expect(code({ imc_template_status: 'S', imc_dormant_yn: 'Y' }, { block_yn: 'Y', status: 'D' })).toBe('sender_blocked');
    expect(code({ imc_template_status: 'S', imc_dormant_yn: 'Y' }, { status: 'D' })).toBe('sender_deleted');
    expect(code({ imc_template_status: 'S', imc_dormant_yn: 'Y' })).toBe('stopped');
    expect(code({ imc_template_status: 'R', imc_dormant_yn: 'Y' }, { dormant_yn: 'Y' })).toBe('dormant');
    expect(code({ imc_template_status: 'R' }, { dormant_yn: 'Y' })).toBe('sender_dormant');
  });
  it('해제 단추 = 템플릿 휴면(template) · 프로필 휴면(sender)만', () => {
    const all: Array<[any, any, KakaoStateCode]> = [
      [{ imc_template_status: 'A' }, null, 'normal'], [{ imc_template_status: 'R' }, null, 'pending'], [{ imc_template_status: 'S' }, null, 'stopped'],
      [{ imc_dormant_yn: 'Y' }, null, 'dormant'], [{ imc_block_yn: 'Y' }, null, 'blocked'],
      [{}, { dormant_yn: 'Y' }, 'sender_dormant'], [{}, { block_yn: 'Y' }, 'sender_blocked'], [{}, { status: 'D' }, 'sender_deleted'],
    ];
    const rel = Object.fromEntries(all.map(([t, s, c]) => { const v = kakaoSendStateView(t, s)!; expect(v.code).toBe(c); return [c, v.releasable]; }));
    expect(rel).toEqual({ normal: null, pending: null, stopped: null, dormant: 'template', blocked: null, sender_dormant: 'sender', sender_blocked: null, sender_deleted: null });
  });
});

describe('② 쓰기', () => {
  it('IMC 응답 → 세 칸(status 대문자 · dormant · block 불리언 → Y/N · 없음 = null)', () => {
    expect(imcTemplateStateOf({ status: 'a', dormant: true, block: false })).toEqual({ active: 'A', dormant: 'Y', block: 'N' });
    expect(imcTemplateStateOf({})).toEqual({ active: null, dormant: null, block: null });
  });
  it('바뀜 = A 고정 + 휴면만 · 차단만 바뀜 → true · 세 칸 같음 → false · 이전 값 없음 = 늘 씀', () => {
    const prev = { imc_template_status: 'A', imc_dormant_yn: 'N', imc_block_yn: 'N' };
    expect(imcTemplateStateSet([], prev, { active: 'A', dormant: 'Y', block: 'N' }).changed).toBe(true);
    expect(imcTemplateStateSet([], prev, { active: 'A', dormant: 'N', block: 'Y' }).changed).toBe(true);
    expect(imcTemplateStateSet([], prev, { active: 'A', dormant: 'N', block: 'N' }).changed).toBe(false);
    expect(imcTemplateStateSet([], null, { active: 'A', dormant: 'N', block: 'N' }).changed).toBe(true);
  });
  it('SET 조각 = 부르는 쪽 params 뒤에 세 값', () => {
    const params: any[] = ['x', 'y'];
    const r = imcTemplateStateSet(params, null, { active: 'S', dormant: 'Y', block: null });
    expect(r.sql).toBe('imc_template_status = $3, imc_dormant_yn = $4, imc_block_yn = $5');
    expect(params).toEqual(['x', 'y', 'S', 'Y', null]);
  });
});

describe('③ 소스', () => {
  it('목록 응답 셋 = state_view 를 싣는다(같은 함수)', () => {
    for (const r of ['routes/alimtalk.ts', 'routes/companies.ts', 'routes/admin.ts']) {
      expect(strip(readFileSync(join(BACK, r), 'utf8')), r).toMatch(/templates: await withTemplateStateViews\(\(t, p\) => query\(t, p\), (rows|result\.rows)\)/);
    }
  });
  it('해제 단추가 부르는 주소 = 실재 라우트(PUT /api/alimtalk/templates/:templateCode/release) · 해제 순서 CT 를 부른다', () => {
    const fe = readFileSync(join(FRONT, 'components/alimtalk/AlimtalkManagementSection.tsx'), 'utf8');
    expect(fe).toContain("fetch(`/api/alimtalk/templates/${encodeURIComponent(t.template_code)}/release`, {\n        method: 'PUT',");
    expect(fe).toContain("if (t.state_view?.releasable === 'template' && canEdit) {");
    // 해제 성공 안내 = 휴면만 풀림(검수 · 차단 · 프로필 상태는 목록이 말함 · 「보낼 수 있어요」 단정 0 · 구현 1R #6)
    expect(fe).toContain("'휴면을 풀었어요. 바뀐 상태는 목록에서 확인해 주세요.'");
    expect(fe).not.toContain('보낼 수 있어요');
    expect(readFileSync(join(BACK, 'app.ts'), 'utf8')).toContain("app.use('/api/alimtalk', alimtalkRoutes);");
    const be = strip(readFileSync(join(BACK, 'routes/alimtalk.ts'), 'utf8')).replace(/\r\n/g, '\n');
    const at = be.indexOf("router.put(\n  '/templates/:templateCode/release',");
    expect(at).toBeGreaterThan(0);
    expect(be.slice(at, at + 600)).toContain('await releaseTemplateDormant(');
  });
});

describe('④ 1단계 = 발송 막음 0(지금 운영과 같음 · M-1 뒤 표 칸만 바꿈)', () => {
  it('모든 상태 blocksSend = false · 발송 판정 거울 = 늘 보냄', () => {
    const inputs: Array<[any, any]> = [
      [{ imc_template_status: 'A' }, null], [{ imc_template_status: 'R' }, null], [{ imc_template_status: 'S' }, null], [{ imc_template_status: 'D' }, null],
      [{ imc_dormant_yn: 'Y' }, null], [{ imc_block_yn: 'Y' }, null], [{}, { dormant_yn: 'Y' }], [{}, { block_yn: 'Y' }], [{}, { status: 'D' }],
    ];
    for (const [t, s] of inputs) expect(kakaoSendStateView(t, s)?.blocksSend ?? false).toBe(false);
    for (const st of ['A', 'R', 'S', 'D', 'X', '', null, undefined]) expect(decideKakaoTemplateSendable(st as any)).toEqual({ sendable: true });
  });
});

describe('⑤ 휴면 해제 순서 · 칸 없음 처리', () => {
  beforeEach(() => resetImcStatusColumnMemory());
  const missing = () => { const e: any = new Error('column "imc_dormant_yn" does not exist'); e.code = '42703'; return e; };
  it('칸 없음 = IMC 를 부르기 전 503(DB_MIGRATION_PENDING) · 기억', async () => {
    const run = vi.fn(async () => { throw missing(); });
    const imc = vi.fn(async () => ({ code: '0000' }));
    const r = await releaseTemplateDormant({ templateId: 't1', run }, imc);
    expect(r).toEqual({ status: 503, body: { success: false, code: 'DB_MIGRATION_PENDING', error: 'DB 마이그레이션 필요: kakao_templates ALTER 실행 요청' } });
    expect(imc).not.toHaveBeenCalled();
    expect(isImcStatusColumnKnownMissing()).toBe(true);
  });
  it('IMC 실패 = 저장 0 · 성공 = 휴면 N 저장(검수 상태 안 건드림) · 저장 실패 = stateSaved false', async () => {
    const sqls: string[] = [];
    const run = vi.fn(async (t: string) => { sqls.push(t); return { rows: [] }; });
    expect((await releaseTemplateDormant({ templateId: 't1', run }, async () => ({ code: '9999' }))).body).toMatchObject({ success: false });
    expect(sqls.filter((s) => s.startsWith('UPDATE'))).toEqual([]);
    expect((await releaseTemplateDormant({ templateId: 't1', run }, async () => ({ code: '0000' }))).body).toMatchObject({ success: true, stateSaved: true });
    const upd = sqls.filter((s) => s.startsWith('UPDATE'));
    expect(upd).toEqual(["UPDATE kakao_templates SET imc_dormant_yn = 'N', updated_at = now() WHERE id = $1::uuid"]);
    const failing = vi.fn(async (t: string) => { if (t.startsWith('UPDATE')) throw new Error('down'); return { rows: [] }; });
    expect((await releaseTemplateDormant({ templateId: 't1', run: failing }, async () => ({ code: '0000' }))).body).toMatchObject({ success: true, stateSaved: false });
  });
  it('withImcStateColumns = 칸 부재 오류만 칸 없는 길 · 그 밖 오류는 던진다', async () => {
    expect(await withImcStateColumns(async () => { throw missing(); }, async () => 'without')).toBe('without');
    expect(isImcStatusColumnKnownMissing()).toBe(true);
    resetImcStatusColumnMemory();
    await expect(withImcStateColumns(async () => { throw new Error('connection refused'); }, async () => 'without')).rejects.toThrow('connection refused');
  });
});
