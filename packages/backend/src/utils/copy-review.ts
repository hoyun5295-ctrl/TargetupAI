/**
 * copy-review — 기능3 문안 검수 주소의 입력 · 응답 한 벌(★ 2026-12-04 C177 · 뿌리 R122 · 설계서 docs/2026-12-04-c177-copy-review-feature3-design.md §3-3)
 *
 * 쓰는 곳 = /api/ai-line/review(종류를 화면이 보냄) · 자동마케팅 카드 편집 · 미리보기 창 직접 쓴 문안(종류 = 서버 나가는 문안 확정 함수).
 * 판정 = services/ai-orchestrator checkCompliance(차감 0 · 판정 못함 = 503 · 결과 = 판정 그대로).
 */
import type { Response } from 'express';
import type { ComplianceResult } from '../services/ai-orchestrator';

/** 검수할 글(5 ~ 2,000자 · 글자만) · 아니면 null(→ 400) */
export function copyReviewText(v: unknown): string | null {
  return typeof v === 'string' && v.trim().length >= 5 && v.length <= 2000 ? v : null;
}

export function rejectCopyReview(res: Response) {
  return res.status(400).json({ success: false, error: '검수할 문안이 너무 짧거나 길어요.', code: 'REVIEW_INVALID' });
}

/** 판정 → 응답 · 판정 못함(AI 실패 · 형식 아닌 답) = 503(판정 결과를 주지 않는다 · 화면 = 다시 검수) */
export function respondCopyReview(res: Response, review: ComplianceResult) {
  if (!review.completed) return res.status(503).json({ success: false, error: '검수 결과를 받지 못했어요. 잠시 뒤 다시 검수해 주세요.', code: 'REVIEW_UNAVAILABLE' });
  return res.json({ success: true, review });
}
