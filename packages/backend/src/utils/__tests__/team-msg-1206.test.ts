/**
 * ★ 2026-12-06 Team 한줄로 §26-2 · §26-3(한결 메시징 다리) 순수 계약 — 실패 꼴 덧칸(FAIL_EXTRAS) · 시도 종류 ↔ 원장 블록 C179-DDL-1 CHECK ·
 * 읽기 문 표본 빼기 · 캠페인 목적 사전(새 코드 · 옛 코드 · 목적 아님 · 넓은 칸) · 재기 길 짝(안건 길 포함) · 실행 종류 판정.
 */
import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { ACT_KINDS, PRODUCE_KINDS, failOf } from '../team-produce';
import { isActKind, pickRun } from '../team-act';
import { agencyPublicRow } from '../../routes/agency-send';
import { withoutSamples } from '../team-msg-reads';
import { CAMPAIGN_PURPOSES, KAKAO_BROAD_CODES, KAKAO_NON_PURPOSE_CODES, isKnownKakaoCode, isNewKakaoCode, purposeCodes, purposeOf } from '../campaign-purpose';
import { MEASURE_PATHS, measurePairOk } from '../team-copy-measure';

describe('실패 꼴 덧칸(failOf · §26-2 ⑤)', () => {
  it('여정 켜기 409 OVERLAP_UNRESOLVED = pairs 를 원장 칸(extra)에 · 자동마케팅 409 PREVIEW_STALE = current 를 첫 답 칸(firstOnly)에만', () => {
    const j = failOf({ status: 409, body: { code: 'OVERLAP_UNRESOLVED', error: '겹치는 여정이 있어요', pairs: [{ a: 1 }] } } as any, 'journey_activate');
    expect(j).toEqual({ ok: false, code: 'OVERLAP_UNRESOLVED', message: '겹치는 여정이 있어요', status: 409, extra: { pairs: [{ a: 1 }] } });
    const a = failOf({ status: 409, body: { code: 'PREVIEW_STALE', message: '창이 최신 상태가 아니었어요', current: { rev: 3 } } } as any, 'auto_start');
    expect(a).toEqual({ ok: false, code: 'PREVIEW_STALE', message: '창이 최신 상태가 아니었어요', status: 409, firstOnly: { current: { rev: 3 } } });
  });
  it('상태 · 코드 · 종류가 표와 다르면 덧칸 0 · 코드 없음 = HTTP_상태 · 문장 없음 = 기본 문장', () => {
    expect(failOf({ status: 400, body: { code: 'OVERLAP_UNRESOLVED', pairs: [] } } as any, 'journey_activate').extra).toBeUndefined();
    expect(failOf({ status: 409, body: { code: 'OVERLAP_UNRESOLVED', pairs: [] } } as any, 'journey_step').extra).toBeUndefined();
    expect(failOf({ status: 409, body: { code: 'PREVIEW_STALE', current: {} } } as any).firstOnly).toBeUndefined();
    const bare = failOf({ status: 502, body: null } as any, 'auto_update');
    expect([bare.code, bare.message, bare.extra, bare.firstOnly]).toEqual(['HTTP_502', '만들지 못했어요. 잠시 뒤 다시 시도해 주세요.', undefined, undefined]);
  });
});

describe('시도 종류 = 원장 블록 C179-DDL-1 의 kind CHECK 그대로', () => {
  it('만들기 종류 + 실행 종류 = CHECK 목록(빠짐 · 남음 0) · 실행 종류 판정', () => {
    const ledger = fs.readFileSync(path.resolve(__dirname, '../../../../../status/DEPLOY-LEDGER.md'), 'utf8');
    const block = ledger.split('```sql ddl:C179-DDL-1')[1].split('```')[0];
    const listed = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
    expect(listed).toEqual([...PRODUCE_KINDS, ...ACT_KINDS].sort());
    expect(ACT_KINDS.every((k) => isActKind(k))).toBe(true);
    expect([isActKind('message'), isActKind('agency_submit '), isActKind(1)]).toEqual([false, false, false]);
  });
});

describe('읽기 문 표본 빼기(withoutSamples)', () => {
  it('어느 깊이의 sample · sampleRows 도 뺌 · 다른 칸 · 배열 · 날짜 그대로', () => {
    const at = new Date('2026-12-06T00:00:00Z');
    expect(withoutSamples({ ok: 1, sample: ['010'], groups: [{ name: 'a', sampleRows: [{ phone: 'x' }], at }], nested: { deep: { sample: 1, keep: 2 } } }))
      .toEqual({ ok: 1, groups: [{ name: 'a', at }], nested: { deep: { keep: 2 } } });
  });
});

describe('캠페인 목적 사전(§26-3 J-1)', () => {
  it('키 겹침 0 · 정보성 = 새 코드 하나 이상 · 광고성 = 코드 0 · 옛 코드는 새 코드가 아님', () => {
    const keys = CAMPAIGN_PURPOSES.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of CAMPAIGN_PURPOSES) {
      if (p.kind === 'info') expect(p.codes.length).toBeGreaterThan(0);
      else expect([p.codes, p.old]).toEqual([[], undefined]);
      for (const o of p.old ?? []) expect(isNewKakaoCode(o)).toBe(false);
    }
  });
  it('포인트 · 쿠폰 소멸 예정 = 009005 · 옛 코드 묶음 · 목적 아님 · 넓은 칸 판정', () => {
    expect(purposeCodes(purposeOf('points_expiring')!)).toEqual(['009005']);
    expect(purposeCodes(purposeOf('order_complete')!)).toEqual(['002001', '002003']);
    expect(purposeOf('없는 목적')).toBeNull();
    expect([isNewKakaoCode('002001'), isNewKakaoCode('002003'), isNewKakaoCode('001002'), isNewKakaoCode('999999'), isNewKakaoCode(9)]).toEqual([true, false, false, true, false]);
    for (const c of [...KAKAO_NON_PURPOSE_CODES, ...KAKAO_BROAD_CODES, '003004', '006004']) expect(isKnownKakaoCode(c)).toBe(true);
    expect(isKnownKakaoCode('123456')).toBe(false);
  });
});

describe('재기 길 짝(measurePairOk)', () => {
  it('안건 판(PLAN) = 안건 길(plan)에서만 · 안건 길 = 안건 판만', () => {
    expect(MEASURE_PATHS).toContain('plan');
    expect([measurePairOk('plan', 'PLAN'), measurePairOk('plan', 'SMS'), measurePairOk('direct', 'PLAN'), measurePairOk('plan', 'EMAIL')]).toEqual([true, false, false, false]);
  });
});

describe('대행 접수 답 한 줄(pickRun · ★1212 Team 첫 방 사건)', () => {
  it('제목 · 발송 시각 · 받는 분 수 = 목록 읽기 문(agencyPublicRow)과 같은 칸 이름 · 같은 값 · 담당자 번호 · 문안 칸 0', () => {
    const row = {
      id: '00000000-0000-4000-8000-000000000001', status: 'received', source: 'one_step', message_type: 'LMS', subject: '홀리데이 세일 마지막 주', is_ad: true,
      callback_number: null, manager_phone: null, manager_phones: null, original_content: '본문', current_content: '본문', content_version: 1, revision: 1,
      requested_at: new Date('2026-12-18T01:00:00.000Z'), recipient_count: 12400, created_at: new Date('2026-12-17T00:00:00.000Z'),
    };
    const listed = JSON.parse(JSON.stringify(agencyPublicRow(row)));
    const run = JSON.parse(JSON.stringify(pickRun(agencyPublicRow(row))));
    expect(run).toEqual({ id: row.id, status: 'received', revision: 1, contentVersion: 1, subject: listed.subject, requestedAt: listed.requestedAt, recipientCount: listed.recipientCount });
    expect([run.subject, run.requestedAt, run.recipientCount]).toEqual(['홀리데이 세일 마지막 주', '2026-12-18T01:00:00.000Z', 12400]);
  });
  it('값이 없으면 null(옛 꼴 · 빈 답)', () => {
    expect(pickRun(undefined)).toEqual({ id: null, status: null, revision: null, contentVersion: null, subject: null, requestedAt: null, recipientCount: null });
  });
});