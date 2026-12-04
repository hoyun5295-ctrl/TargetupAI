/**
 * copy-review — 기능3 문안 검수 결과를 보이는 글에 묶는 곳(★ 2026-12-04 C177 · 뿌리 R122 · 설계서 docs/2026-12-04-c177-copy-review-feature3-design.md §3-4)
 *
 * 판정(백엔드 checkCompliance)은 검수한 글 · 문자 종류 · 광고를 결과에 싣는다.
 * 화면은 지금 보이는 글 · 종류 · 광고가 셋 다 같은 결과만 그린다 — 고친 글 · 바뀐 종류에 옛 결과가 붙지 않는다.
 */
export interface CopyReview {
  passed: boolean;
  riskLevel: 'low' | 'medium' | 'high';
  warnings: string[];
  suggestions: string[];
  /** 검수한 글 · 종류 · 광고(없으면 옛 결과 = 어떤 글에도 붙이지 않는다) */
  text?: string;
  channel?: string;
  isAd?: boolean;
  /** false = 판정하지 못함(AI 실패) — 판정 결과로 그리지 않는다 */
  completed?: boolean;
}

/** 검수 조건 = 보이는 글 · 문자 종류 · 광고 */
export interface CopyReviewKey { text: string; channel: string; isAd: boolean; }

/** 이보다 짧은 글은 검수하지 않는다(백엔드 checkCompliance 짧은 갈래와 같은 값) */
export const COPY_REVIEW_MIN = 5;

/** 후보 중 판정을 마쳤고 지금 조건(글 · 종류 · 광고)과 셋 다 같은 결과 하나 · 없으면 null(→ 새로 검수) */
export function reviewOf(key: CopyReviewKey, ...candidates: Array<CopyReview | null | undefined>): CopyReview | null {
  return candidates.find((c): c is CopyReview => !!c && c.completed === true
    && typeof c.text === 'string' && c.text === key.text
    && typeof c.channel === 'string' && c.channel.toUpperCase() === key.channel.toUpperCase()   // 판정 호출부마다 대소문자가 다를 수 있음(orchestrate = 추천 채널 그대로)
    && c.isAd === key.isAd) ?? null;
}

/**
 * 검수 요청 실패 → 서버 안내(★ C177 구현 2R #2) · 4xx(창 만료 · 요금제 · 길이 · 없는 제안) = 다시 불러도 같은 답 → 안내만
 *   null = 일시 실패(5xx · 판정 못함 503 · 망 · 408 시간 초과 · 429 요청 제한 = HTTP 가 다시 보내도 되는 4xx · 구현 3R #1) → 「다시 검수」
 */
export function reviewFailNote(err: unknown): string | null {
  const e = err as { status?: unknown; message?: unknown } | null;
  const status = Number(e?.status) || 0;
  if (status < 400 || status >= 500 || status === 408 || status === 429) return null;
  return String(e?.message || '') || '이 문안은 지금 검수할 수 없어요.';
}

/** 상태 말 — 높음 = 발송 차단 권장 · 통과 + 낮음 = 통과 · 그 밖 = 검토 필요 */
export function reviewTone(r: CopyReview): 'pass' | 'warn' | 'block' {
  if (r.riskLevel === 'high') return 'block';
  return r.passed && r.riskLevel === 'low' ? 'pass' : 'warn';
}
