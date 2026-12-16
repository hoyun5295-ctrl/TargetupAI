// 풀분석 백그라운드 러너 — 단계별 진행 기록 후 PDF 파일 저장.
// 분석 데이터는 기존 함수 재사용, PDF 본문은 공통 renderPerformanceReportPdf(중복 제거).
// 크레딧 차감은 start endpoint(시작 시점)에서 수행 — 러너는 분석·PDF만.
import * as fs from 'fs';
import * as path from 'path';
import { query } from '../config/database';
import { withScopedBrandName } from './brand-scope';
import { updateProgress, completeJob, failJob, FULL_ANALYSIS_PDF_DIR } from './full-analysis-job';
import { buildPerformanceSnapshot, buildPerformanceSnapshotV2, type PerformancePeriod } from './next-action-advisor';
import { explainPerformance } from './performance-explainer';
import { buildCohortRetention } from './performance-cohort';
import { buildCampaignAttribution } from './campaign-response-attribution';
import { buildSegmentAnalysis } from './segment-analysis';
import { buildMultiDimComparison, buildMessageAnalysis, buildForecast } from './full-analysis-collect';
import { buildActionPlan } from './action-plan';
import { renderPerformanceReportPdf } from './performance-pdf-render';
import { globalHoldoutEffect, campaignEffects, GlobalEffect, CampaignEffect } from './effect-measure';   // ★ 2026-11-06 C110 효과 증명
import { settleOrUndo } from './ai-credit';
// ★ 2026-09-27 한줄로 V2 R079 — 풀분석 차감(orchestrate 300) 하나가 전체를 덮는다
import { runInCreditBundle } from './ai-credit-context';
import { getCreditCost } from './ai-credit-calc';

const PDF_DIR = FULL_ANALYSIS_PDF_DIR;

export async function runFullAnalysis(jobId: string, companyId: string, period: PerformancePeriod, createdBy: string | null): Promise<void> {
  try {
    if (!fs.existsSync(PDF_DIR)) fs.mkdirSync(PDF_DIR, { recursive: true });
    const days = ({ '7d': 7, '14d': 14, '30d': 30, '90d': 90 } as Record<string, number>)[period as string];

    await updateProgress(jobId, 1);
    const snapshot = await buildPerformanceSnapshotV2(companyId, period);
    const companyMeta = await query(
      `SELECT company_name, business_type, brand_tone FROM companies WHERE id = $1::uuid`,
      [companyId],
    );
    const companyInfo: any = await withScopedBrandName(companyMeta.rows[0], { companyId, userId: createdBy });   // ★ 1216 C190 그 실행의 created_by 범위
    const companyName = companyInfo.company_name || '';

    await updateProgress(jobId, 2);
    let explanation: Awaited<ReturnType<typeof explainPerformance>> | null = null;
    try {
      const sn = await buildPerformanceSnapshot(companyId);
      // ★ 2026-09-27 R079 — 안의 AI 진단이 따로 5크레딧을 빼지 않게 묶음으로(안내 300 = 실제 300 · 뒤에서 실패하면 0)
      explanation = await runInCreditBundle(() => explainPerformance(companyId, sn, companyInfo));
    } catch (e: any) { console.log('[full-analysis] explain skip:', e?.message); }

    const nowMs = Date.now();

    await updateProgress(jobId, 3);
    let cohort: Awaited<ReturnType<typeof buildCohortRetention>> | null = null;
    try { cohort = await buildCohortRetention(companyId, 12); } catch (e: any) { console.log('[full-analysis] cohort skip:', e?.message); }
    let segment: Awaited<ReturnType<typeof buildSegmentAnalysis>> | null = null;
    try { segment = await buildSegmentAnalysis(companyId, nowMs); } catch (e: any) { console.log('[full-analysis] segment skip:', e?.message); }

    await updateProgress(jobId, 4);
    let multidim: Awaited<ReturnType<typeof buildMultiDimComparison>> | null = null;
    try { multidim = await buildMultiDimComparison(companyId, period, nowMs); } catch (e: any) { console.log('[full-analysis] multidim skip:', e?.message); }

    await updateProgress(jobId, 5);
    let attribution: Awaited<ReturnType<typeof buildCampaignAttribution>> | null = null;
    try { attribution = await buildCampaignAttribution(companyId, days); } catch (e: any) { console.log('[full-analysis] attribution skip:', e?.message); }

    await updateProgress(jobId, 6);
    let message: Awaited<ReturnType<typeof buildMessageAnalysis>> | null = null;
    try { message = await buildMessageAnalysis(companyId, period); } catch (e: any) { console.log('[full-analysis] message skip:', e?.message); }

    await updateProgress(jobId, 7);
    let forecast: Awaited<ReturnType<typeof buildForecast>> | null = null;
    try { forecast = await buildForecast(companyId, period, segment?.rfm.segments || []); } catch (e: any) { console.log('[full-analysis] forecast skip:', e?.message); }

    await updateProgress(jobId, 8);
    let actionPlan: ReturnType<typeof buildActionPlan> | null = null;
    try {
      const channels = snapshot.byChannelROI || [];
      const avgSr = channels.length ? channels.reduce((s, c) => s + (c.successRate || 0), 0) / channels.length : 0;
      const lowChannels = channels.filter((c) => (c.successRate || 0) < avgSr).map((c) => ({ label: c.channel, successRate: c.successRate || 0 }));
      actionPlan = buildActionPlan({
        aiRecommendation: explanation?.recommendation || null,
        atRiskCount: forecast?.missed.atRiskCount || 0,
        dormantCount: forecast?.missed.dormantCount || 0,
        lowPerformingChannels: lowChannels,
        newCustomerPct: multidim?.newVsExisting.newPct ?? null,
      });
    } catch (e: any) { console.log('[full-analysis] actionPlan skip:', e?.message); }

    await updateProgress(jobId, 9);
    const PDFDocument = require('pdfkit');
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const pdfPath = path.join(PDF_DIR, `${jobId}.pdf`);
    const stream = fs.createWriteStream(pdfPath);
    doc.pipe(stream);
    // ★ 2026-11-06 C110 효과 증명 절(DDL 전 · 대조군 없음 = 절 생략 · 실패해도 보고서는 나간다)
    let effectProof: { global: GlobalEffect | null; campaigns: CampaignEffect[] } | null = null;
    try {
      const [global, list] = await Promise.all([globalHoldoutEffect(companyId), campaignEffects(companyId, days)]);
      effectProof = { global, campaigns: list.items };
    } catch (e: any) { console.log('[full-analysis] effect-proof skip:', e?.message); }
    renderPerformanceReportPdf(doc, { snapshot, explanation, cohort, attribution, companyName, period, segment, multidim, message, forecast, actionPlan, effectProof });
    doc.end();
    await new Promise<void>((resolve, reject) => { stream.on('finish', () => resolve()); stream.on('error', reject); });

    // 분석·PDF 모두 성공 — 이 시점에만 차감(멱등 키=jobId). 앞 단계 실패 시 여기 도달 안 해 차감 0.
    // ★ 2026-10-25 성공 뒤 차감 한 규칙(원장 §8-2 D1 A) — 동시 소진(잔액 부족) · 원장 쓰기 실패 = 작업 실패 · 만든 PDF 를 지운다(옛: 걷지 못해도 완료 = 무과금 300 보고서)
    await settleOrUndo({
      settle: { companyId, cost: getCreditCost('orchestrate'), source: 'orchestrate', createdBy, idempotencyKey: `full-analysis:${jobId}` },
      undo: () => fs.promises.unlink(pdfPath),
      what: '풀분석 PDF',
    });
    await completeJob(jobId, pdfPath);
    console.log(`[full-analysis] done job=${jobId} company=${companyId} period=${period}`);
  } catch (err: any) {
    console.log(`[full-analysis] FAIL job=${jobId} err=${err?.message}`);
    await failJob(jobId, err?.message || 'unknown');
    // Task 5: 시작 차감분 환불은 endpoint/Task 5에서 추가
  }
}
