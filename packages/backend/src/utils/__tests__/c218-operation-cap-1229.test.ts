/**
 * ★ 2026-12-29 C218 — 실행 크레딧 하나당 한 달 최대 100 · 소스 계약
 *   (돈 동작은 같은 이름의 .pg.test.ts · 설계서 docs/2026-12-29-c218-operation-credit-monthly-cap-design.md)
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { OPERATION_MONTHLY_CAP } from '../ai-credit-calc';
import { PLAN_FEATURE_INTROS } from '../../content/plan-feature-intros';
import { creditOperation, forecastBasisText, resumeLine } from '../../../../frontend/src/utils/journey-credit-copy';

const SRC = join(__dirname, '..', '..');
const FE = join(SRC, '..', '..', 'frontend', 'src');
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

describe('실행 크레딧을 걷는 자리는 전부 한 달 최대를 센다', () => {
  it('deductCredit* 호출(소스에서 뽑음) 가운데 실행 원천 = 네 곳 · 모두 capUnit', () => {
    const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !/__tests__|\.test\.|\.verify\./.test(f));
    const calls: string[] = [];
    for (const f of files) {
      const s = read(join(SRC, f));
      for (const m of s.matchAll(/\bdeductCredit\w*\(\{/g)) {
        const body = s.slice(m.index, s.indexOf('})', m.index!) + 2);
        if (/source: '(journey-operation|continuous-operator-send)'/.test(body)) calls.push(`${f.replace(/\\/g, '/')} ${/\bcapUnit\b/.test(body)}`);
      }
    }
    expect(calls.sort()).toEqual([
      'utils/continuous-operator.ts true', 'utils/continuous-operator.ts true', 'utils/journey-executor.ts true', 'utils/journey-executor.ts true',
    ]);
  });
});

describe('켜기 전에 한 달 최대를 알린다', () => {
  const max = OPERATION_MONTHLY_CAP;
  it('문장 = 하루 · 한 달 최대', () => {
    expect(max).toBe(100);
    expect(creditOperation(10, max)).toBe('문자를 보내는 날에는 하루 10크레딧, 이 여정 하나에 한 달 최대 100크레딧이에요.');
    expect(resumeLine(10, max, 'manual')).toBe('다시 켜면 문자를 보낸 날마다 10크레딧, 한 달 최대 100크레딧이에요. 멈춘 동안 생긴 가입 · 구매는 받지 않아요.');
  });
  it('요금제 내림 예상의 근거 = 상한까지만 센 값을 「실제」라고 적지 않는다(신청 화면 · 관리자 승인 화면 한 문장)', () => {
    expect(forecastBasisText('measured', max)).toBe('(지난 30일 기준 · 하나에 최대 100)');
    expect(forecastBasisText('mixed', max)).toBe('(지난 30일 기준 · 하나에 최대 100 · 켠 지 30일이 안 된 여정은 최대로 셈)');
    for (const p of ['pages/PricingPage.tsx', 'components/admin/tabs/PlanRequestsTab.tsx']) {
      const s = read(join(FE, p));
      expect(s, p).toContain('forecastBasisText(');
      expect(s, p).not.toContain('지난 30일 실제');
    }
  });
  it('기능 안내의 비용 표 두 줄', () => {
    const labels = PLAN_FEATURE_INTROS.flatMap((f) => f.costs).filter((c) => ['journey-operation', 'continuous-operator-send'].includes(c.source)).map((c) => c.label);
    expect(labels).toEqual(['발송하는 날(그날 여러 통이어도 한 번 · 여정 하나에 한 달 최대 100)', '발송하는 회차마다(자동 마케팅 하나에 한 달 최대 100)']);
  });
  it('켜기 창 넷 = 숫자를 적지 않는다(여정 켜기 · 다시 켜기 · 한 번에 켜기 = 생성된 상수 · 자동 마케팅 시작 = 서버 값)', () => {
    for (const p of ['components/journey/JourneyActivationConfirmModal.tsx', 'components/journey/workspace/useJourneyActions.tsx', 'components/journey/map/BatchActivateModal.tsx']) {
      const s = read(join(FE, p));
      expect(s.match(/OPERATION_MONTHLY_CAP/g)?.length, p).toBeGreaterThanOrEqual(2);
      expect(s, p).not.toMatch(/최대 100/);
    }
    expect(read(join(FE, 'components/automarketing/OperatorPreviewModal.tsx'))).toContain('한 달 최대 ${d.costs.sendMonthMax.toLocaleString()}크레딧');
    expect(read(join(SRC, 'utils/automarketing-preview.ts'))).toContain('sendMonthMax: OPERATION_MONTHLY_CAP');
  });
});
