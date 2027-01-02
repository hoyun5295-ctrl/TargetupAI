/**
 * customer-age.ts — 고객 나이를 세는 곳 하나 (★ 2027-01-02 C229 · B-0102-1 · 설계서 docs/2027-01-02-c229-customer-age-design.md)
 *
 * 나이 = 올해(KST) − 태어난 해. 태어난 해가 없으면 생년월일의 해 · 둘 다 없으면 저장된 나이 그대로(회사가 나이만 준 고객).
 *
 * 왜 있나
 *   나이는 시간이 지나면 변하는 값인데 적재 순간 한 번 세어 customers.age 에 두고 다시 세지 않았다 → 2027-01-02 실측 1,474,498명이 한 살 적었다.
 *   세는 법도 셋이었다(올해 − 태어난 해 · 만 나이 · UTC 만 나이).
 * 규칙
 *   - 대상을 고르거나 세는 SQL · 판정 = customerAgeSql / customerAgeOf (저장된 age 를 직접 견주지 않는다 · 계약 시험 c229).
 *   - 저장된 age = 표시 · %나이% 치환용. 매일 refreshCustomerAges(cdp-profile-recompute-worker.ts)가 바로잡는다.
 */

/** ★ 2026-09-27 한줄로 V2 R111 — KST 현재 연도(정수). 연도를 코드에 박지 않는다(옛 2026 하드코딩은 해가 바뀌면 나이가 틀어진다). */
const KST_CURRENT_YEAR_SQL = `(SELECT EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'Asia/Seoul'))::int)`;   // 괄호 SELECT = 문장에 한 번만 센다(행마다 세면 50만 명 통계 2.7초 → 0.65초 · 0102 실측)

/** 나이 SQL(정수 · 모르면 NULL). alias = customers · customers_unified 의 별칭. */
export function customerAgeSql(alias = ''): string {
  const c = alias ? `${alias}.` : '';
  return `COALESCE(${KST_CURRENT_YEAR_SQL} - COALESCE(${c}birth_year, EXTRACT(YEAR FROM ${c}birth_date)::int), ${c}age)`;
}

/** 연령대 이름 SQL(통계 카드 공용). */
export function customerAgeBandSql(alias = ''): string {
  return `CASE width_bucket(${customerAgeSql(alias)}, ARRAY[20, 30, 40, 50, 60]) WHEN 0 THEN '10대 이하' WHEN 1 THEN '20대' WHEN 2 THEN '30대' WHEN 3 THEN '40대' WHEN 4 THEN '50대' WHEN 5 THEN '60대 이상' ELSE '미상' END`;
}

/** 태어난 해 → 나이(적재할 때). */
export function ageOfBirthYear(birthYear: number, now: Date = new Date()): number {
  return new Date(now.getTime() + 9 * 3600 * 1000).getUTCFullYear() - birthYear;
}

/** 읽어 온 고객 행의 나이 — customerAgeSql 과 같은 셈(생년월일 = 드라이버가 준 서버 로컬 자정 또는 'YYYY-MM-DD'). */
export function customerAgeOf(c: { birth_year?: unknown; birth_date?: unknown; age?: unknown }, now: Date = new Date()): number | null {
  const d = c.birth_date;
  const year = c.birth_year ?? (d instanceof Date ? d.getFullYear() : /^\d{4}-/.test(String(d ?? '')) ? String(d).slice(0, 4) : null);
  if (year != null && Number.isFinite(Number(year))) return ageOfBirthYear(Number(year), now);
  return c.age == null || c.age === '' ? null : Number(c.age);
}
