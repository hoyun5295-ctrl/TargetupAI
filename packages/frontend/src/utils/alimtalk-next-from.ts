/**
 * alimtalk-next-from.ts — 알림톡이 실패하면 나갈 문자를 어느 번호로 보내나(★2026-12-22 C201 ② · 서수란 접수)
 *
 * 값 하나로 든다: '' = 첫 번호(손대지 않음 = 종전) · '0212345678' = 고른 번호 · '__col__매장전화' = 수신자별 회신번호(명단의 그 칸).
 * 칸 글자(__col__)는 발송 바(SendBar)의 회신번호 고르기와 같다.
 */
import { detectPhoneHeaders } from './formatDate';

const COL = '__col__';
export const nextFromOfColumn = (key: string): string => `${COL}${key}`;
export const nextFromColumn = (from?: string): string => (from?.startsWith(COL) ? from.slice(COL.length) : '');

const digits = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

/** 확정 요청에 실을 두 값. 수신자별이면 callback = 번호가 없거나 등록 안 된 사람에게 쓸 공통 번호 */
export function alimtalkNextSender(from: string, callbackNumbers: Array<{ phone: string }>): { callback: string; fallbackIndividualCallback: boolean } {
  const individual = !!nextFromColumn(from);
  return { callback: (!individual && from) || callbackNumbers[0]?.phone || '', fallbackIndividualCallback: individual };
}

/** 명단 한 줄의 수신자별 번호(숫자만) — 비었거나 번호 칸(20자)을 넘으면 null = 공통 번호로 나간다(명단에서 빠지지 않는다) */
export function rowNextCallback(row: Record<string, any>, column: string): string | null {
  const d = digits(row?.[column]);
  return d && d.length <= 20 ? d : null;
}

/** 수신자별 회신번호로 고를 수 있는 칸 = 전화번호가 실린 칸(직접발송과 같은 판정 detectPhoneHeaders · 받는 번호 그대로인 칸은 뺀다) */
export function nextFromColumns(rows: Array<Record<string, any>>, keys: string[], labelOf: (key: string) => string): Array<{ key: string; label: string; count: number }> {
  return keys.flatMap((key) => {
    const filled = rows.filter((r) => rowNextCallback(r, key));
    const other = filled.filter((r) => digits(r[key]) !== digits(r.phone));
    return other.length > 0 && detectPhoneHeaders([key], other).length > 0 ? [{ key, label: labelOf(key), count: filled.length }] : [];
  });
}
