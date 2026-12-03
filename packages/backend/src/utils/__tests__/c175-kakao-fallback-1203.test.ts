/**
 * C175 A1 — 알림톡 · 브랜드 대체 판정의 셋째 모양(부모 행 + 문자 대역 실패 코드) · 설계서 docs/2026-12-03-c175-alimtalk-four-tickets-design.md §3-A1
 *
 * 비토 게이트웨이 한줄로 에이전트(mapped 정책)는 대체 문자가 실패하면 자식 실패 코드를 부모(K · F) 행에 대역으로 적는다
 *   (게이트웨이 engine/report.go handleFallbackSendFailure · customer_failure_code.go · LMS 30000+n · SMS 40000+n).
 * 옛 판정은 7830 · 7831(대체 성공)만 알아 대체 실패가 「알림톡 실패」로만 셌다(접수 cmx76d9ew3c5djnscp0i0f65q · 크로커다일 11-17).
 * 기대값 = 운영 MySQL 실측 분포(SMSQ_SEND_15 · 캠페인 84cc9e51) · 게이트웨이 대역 규칙(독립 출처).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import {
  fallbackOf, tallyKakaoFallback, getSendTypeLabel,
  FALLBACK_BILLING_CODE_WHEN_SQL, SUBSTITUTE_ROW_SQL,
  KAKAO_DELIVERED_SQL, KAKAO_INROW_FALLBACK_SMS_SQL, KAKAO_INROW_FALLBACK_LMS_SQL,
} from '../sms-result-map';
import { FALLBACK_BILLING_CODE } from '../billing-types';

const SRC = join(__dirname, '..', '..');

// [msg_type, status_code, 기대 대체 유형, 설명]
const TABLE: Array<[string, number, 'S' | 'L' | null, string]> = [
  ['K', 1800, null, '알림톡 성공'],
  ['K', 7830, 'S', '대체 SMS 성공'],
  ['K', 7831, 'L', '대체 LMS 성공'],
  ['K', 30000, 'L', 'LMS 대역 첫 코드 = 대체 LMS 실패'],
  ['K', 32008, 'L', '대체 LMS 실패(실측 최다)'],
  ['K', 39999, 'L', 'LMS 대역 끝'],
  ['K', 40000, 'S', 'SMS 대역 첫 코드 = 대체 SMS 실패'],
  ['K', 49999, 'S', 'SMS 대역 끝'],
  ['K', 20000, null, '카카오 대역 = 알림톡 실패(대체 안 함)'],
  ['K', 29999, null, '카카오 대역 끝'],
  ['K', 50000, null, '공통 대역 = 어느 단계인지 모름 → 알림톡 실패'],
  ['K', 9404, null, '게이트웨이 접수 거절(대역 없음)'],
  ['K', 3006, null, '옛 코드'],
  ['K', 100, null, '대기'],
  ['F', 32008, 'L', '브랜드 부모도 같은 규칙'],
  ['F', 41001, 'S', '브랜드 SMS 대체 실패'],
  ['L', 32008, null, '일반 LMS 실패(부모 아님 · k_oriseq 없음)'],
  ['S', 41001, null, '일반 SMS 실패'],
];

describe('① 판정 표 — fallbackOf · 줄 이름', () => {
  it.each(TABLE)('%s + %s → %s (%s)', (mt, code, want) => {
    expect(fallbackOf(mt, null, code)).toBe(want);
    expect(fallbackOf(mt, null, String(code))).toBe(want);   // MySQL 이 문자열로 줄 때
    if (want) expect(getSendTypeLabel(mt, null, code, null)).toBe(want === 'L' ? '대체 LMS' : '대체 SMS');
  });
});

describe('② 실측 분포 → 시도 셈(캠페인 관리 · 발송결과 목록 · CSV)', () => {
  it('84cc9e51 = 알림톡 1301 · 1196 · 105 / 대체 LMS 104 · 34 · 70', () => {
    const r = tallyKakaoFallback([
      { msg_type: 'K', status_code: 1800, cnt: 1196 },
      { msg_type: 'K', status_code: 7831, cnt: 34 },
      { msg_type: 'K', status_code: 32008, cnt: 43 },
      { msg_type: 'K', status_code: 33006, cnt: 13 },
      { msg_type: 'K', status_code: 39002, cnt: 12 },
      { msg_type: 'K', status_code: 33000, cnt: 2 },
      { msg_type: 'K', status_code: 9404, cnt: 1 },
    ]);
    expect({ total: r.total, success: r.success, fail: r.fail, pending: r.pending }).toEqual({ total: 1301, success: 1196, fail: 105, pending: 0 });
    expect(r.fallback.LMS).toEqual({ total: 104, success: 34, fail: 70, pending: 0 });
    expect(r.fallback.SMS).toEqual({ total: 0, success: 0, fail: 0, pending: 0 });
  });
});

/** SQL 조각의 WHEN 갈래를 기계로 뽑아 한 행에 적용(첫 참에서 멈춤) — 판정 표와 대조하려는 시험 전용 해석기 */
function evalBillingWhen(sql: string, msgType: string, code: number): string | null {
  const re = /WHEN msg_type IN \(([^)]*)\) AND status_code (?:= (\d+)|BETWEEN (\d+) AND (\d+)) THEN '(\w+)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sql))) {
    const types = m[1].split(',').map((s) => s.trim().replace(/'/g, ''));
    if (!types.includes(msgType)) continue;
    const hit = m[2] != null ? code === Number(m[2]) : code >= Number(m[3]) && code <= Number(m[4]);
    if (hit) return m[5];
  }
  return null;
}
function evalSubstituteParent(sql: string, msgType: string, code: number): boolean {
  const m = /msg_type IN \(([^)]*)\) AND \((.*)\)\)\)$/.exec(sql);
  if (!m) throw new Error('대체발송 조각 꼴이 바뀜');
  if (!m[1].split(',').map((s) => s.trim().replace(/'/g, '')).includes(msgType)) return false;
  const inList = /status_code IN \(([^)]*)\)/.exec(m[2]);
  if (inList && inList[1].split(',').map(Number).includes(code)) return true;
  const ranges = [...m[2].matchAll(/status_code BETWEEN (\d+) AND (\d+)/g)];
  return ranges.some((r) => code >= Number(r[1]) && code <= Number(r[2]));
}

describe('③ SQL 조각 = 같은 판정(청구 식 · 대체발송 거르기)', () => {
  const PARENT_ROWS = TABLE.filter(([mt]) => mt === 'K' || mt === 'F');
  it.each(PARENT_ROWS)('청구 식 %s + %s', (mt, code, want) => {
    expect(evalBillingWhen(FALLBACK_BILLING_CODE_WHEN_SQL, mt, code)).toBe(want ? FALLBACK_BILLING_CODE[want] : null);
  });
  it.each(PARENT_ROWS)('대체발송 거르기 %s + %s', (mt, code, want) => {
    expect(evalSubstituteParent(SUBSTITUTE_ROW_SQL, mt, code)).toBe(want !== null);
  });
});

describe('④ 선불 차감 · 환불 조각 = 글자 그대로(성공만 · 대역 실패는 지금처럼 환불)', () => {
  it('세 조각', () => {
    expect(KAKAO_DELIVERED_SQL).toBe("msg_type IN ('K', 'F') AND status_code = 1800");
    expect(KAKAO_INROW_FALLBACK_SMS_SQL).toBe("msg_type IN ('K', 'F') AND status_code = 7830");
    expect(KAKAO_INROW_FALLBACK_LMS_SQL).toBe("msg_type IN ('K', 'F') AND status_code = 7831");
  });
});

describe('⑤ 판정 한 곳 — 대체 코드 · 대역 경계를 판정 파일 밖에서 직접 비교하지 않는다', () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : walk(p);
    return /\.tsx?$/.test(n) && !/\.(test|verify)\.tsx?$/.test(n) ? [p] : [];
  });
  const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  it('백엔드 · 프론트 소스', () => {
    const files = [...walk(SRC), ...walk(join(SRC, '..', '..', 'frontend', 'src'))]
      .filter((f) => !/[\\/]utils[\\/]sms-result-map\.ts$/.test(f) && !/\.generated\.ts$/.test(f));
    const hits = files.flatMap((f) => {
      const code = stripComments(readFileSync(f, 'utf8'));
      return /\b783[01]\b|BETWEEN [34]0000\b/.test(code) ? [f] : [];
    });
    expect(hits).toEqual([]);
  });
});
