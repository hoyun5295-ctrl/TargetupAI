/**
 * hooks/useResultOf.ts — 결과 칸 CT(★ 2026-12-22 C199 구현 7R 뒤 · 설계서 docs/2026-12-21-c199-event-page-studio-design.md §3-3)
 *
 * 밖에서 받아 온 결과(추천 · 코드 · 확인 답 · 받았다는 안내)를 「무엇에 대한 결과인지」와 함께 둔다.
 * 지금 값과 하나라도 다르면 없는 것과 같다 = 앞 글의 추천 · 옛 문서의 코드 · 다른 주소의 확인 답이 지금 것처럼 보이지 않는다.
 *   const [code, keepCode] = useResultOf<Code>(doc);   …   keepCode([보낸 문서], 답);
 */
import { useState } from 'react';

export interface Kept<T> { of: unknown[]; value: T }
export const resultFor = <T,>(kept: Kept<T> | null, now: unknown[]): T | null =>
  kept && kept.of.length === now.length && kept.of.every((x, i) => Object.is(x, now[i])) ? kept.value : null;

export function useResultOf<T>(...now: unknown[]): [T | null, (of: unknown[], value: T) => void] {
  const [kept, keep] = useState<Kept<T> | null>(null);
  return [resultFor(kept, now), (of, value) => keep({ of, value })];
}
