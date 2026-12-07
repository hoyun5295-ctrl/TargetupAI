/**
 * ★ 2026-12-07 CT: Team 한줄로 마루(회의 · 안건) 다리 읽기 문(설계서 team-hanjullo docs/design.md §26-10 0-1) — 토큰 없음 · 차감 0 · 쓰기 0.
 *
 *   planContextFor = ① 진단 = 화면 문 GET /api/ai/operator/self-diagnosis 의 처리 함수(aiHandlers.operatorSelfDiagnosis) 그대로 부름
 *                      → 답에서 집계 칸만(§26-10 0 ⑪ = 신호 종류 · 심각도 · 값 글 · 추천 제목 · 까닭 · 대상 수 · 예상 효과 글 · 브리핑 머리 줄 · 자동마케팅 수 · 고객 행 · 담당자 번호 0)
 *                      · 요금제 막힘 · 오류 = diagnosis null + 처리 함수가 쓴 문장(회의는 막지 않는다 · Team 이 진단 없이 연다)
 *                    ② doors = 만들기 종류마다 produceDoor(만들기 문과 같은 판정) = null(열림) 또는 { code, message }
 */
import { callHandler, produceDoor, PRODUCE_KINDS, type ProduceKind } from './team-produce';
import type { BridgeUser } from './reply-capture';
import type { ReadReply } from './team-msg-reads';
import { aiHandlers } from '../routes/ai';

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const count = (v: unknown): number | null => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.round(Number(v))));

export interface PlanDiagnosis {
  signals: Array<{ category: string; severity: string; metric: string; value: string; message: string }>;
  recommendations: Array<{ type: string; title: string; reason: string; targetCount: number | null; expectedImpact: string }>;
  headline: string | null;
  autoMarketing: { active: number; pendingProposals: number };
}

/** 진단 문 답 → 집계 칸만(칸 밖 버림 · 길이 상한) */
export function planDiagnosisOf(body: any): PlanDiagnosis {
  const d = body?.diagnosis ?? {};
  const am = body?.autoMarketing ?? {};
  return {
    signals: (Array.isArray(d.signals) ? d.signals : []).slice(0, 20).map((s: any) => ({
      category: text(s?.category, 20), severity: text(s?.severity, 10), metric: text(s?.metric, 60), value: text(s?.value, 60), message: text(s?.message, 200),
    })),
    recommendations: (Array.isArray(d.recommendations) ? d.recommendations : []).slice(0, 5).map((r: any) => ({
      type: text(r?.type, 30), title: text(r?.title, 80), reason: text(r?.reason, 200), targetCount: count(r?.targetCount), expectedImpact: text(r?.expectedImpact, 120),
    })),
    headline: typeof body?.brief?.headline === 'string' && body.brief.headline.trim() ? body.brief.headline.slice(0, 200) : null,
    autoMarketing: { active: count(am.active) ?? 0, pendingProposals: count(am.pendingProposals) ?? 0 },
  };
}

export async function planContextFor(user: BridgeUser): Promise<ReadReply> {
  const r = await callHandler(aiHandlers.operatorSelfDiagnosis, user, {});
  const diagnosis = r.status === 200 && r.body?.success !== false ? planDiagnosisOf(r.body) : null;
  const diagnosisMessage = diagnosis ? null : String(r.body?.error || r.body?.message || '진단을 불러오지 못했어요.');
  const doors: Partial<Record<ProduceKind, { code: string; message: string } | null>> = {};
  for (const kind of PRODUCE_KINDS) {
    const d = await produceDoor(user, kind);
    doors[kind] = d ? { code: d.code, message: d.message } : null;
  }
  return { status: 200, body: { success: true, diagnosis, diagnosisMessage, doors } };
}
