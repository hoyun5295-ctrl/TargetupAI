/**
 * video-cf.ts — 숏츠 CF 화면 · 영상 스튜디오(★ C182)가 같이 쓰는 꼴 · 재생 파일 · SNS 옮기기 한 곳.
 *   서버 응답 꼴 = routes/video-cf.ts(/quote · /jobs · /jobs/:id) 그대로 · 판정은 서버 하나 · 화면은 그리기만.
 */
import { useEffect, useState } from 'react';
import { studioBlob, studioPost } from './studio-api';
import { attachToSnsDraft, snsDraftKey } from '../utils/sns-draft';

export type CfBrief = {
  brand: string; industry: string; product: { name: string; use: string }; event: { what: string; benefit: string; period: string };
  message: string; tone: string; place: string; recipeId?: string;
};
export type CfCut = { t0: number; t1: number; shot: string; pov: string; action: string; left: string; right: string; product: string; speaks: number | null };
export type CfPlan = { concept: string; script: Array<{ line: string; cut: number }>; cuts: CfCut[]; outfit: string; place: string; notNumbers: Array<{ line: number; word: string }> };
export type CfFlag = { field: string; code: string; message: string; lock: boolean; notNumber?: { line: number; word: string } };
export type CfGate = { gate: string; ok: boolean; notes: string[]; at: number[] };
export type CfJob = {
  id: string; stage: 'draft' | 'final'; parentId?: string | null; state: string; step: string; brief: CfBrief | null; plan: CfPlan | null;
  checks: { gates: CfGate[]; lastCutSec: number | null; ear: string[] } | null; credits: number; sha256: string | null;
  hasFile: boolean; rejectedFile: boolean; error: { code: string | null; message: string | null } | null; createdAt: string; draftExpiresAt: string | null;
  finalNote: string | null;   // ★ C182 §2-4 완성 확인 글(시안만 · 엔진 갈래마다 서버가 씀)
};
/** ★ C182 업종 예시 = 레시피 CT(서버 utils/video-cf-recipes.ts) 중 화면 몫 */
export type CfRecipe = {
  id: string; industry: string; needsPhoto: boolean;
  labels: { brand: string; kind: string; item: string; product: string; say: string; benefit: string; period: string };
  sample: { url: string; lines: [string, string, string] };
  cuts: Array<{ t0: number; t1: number; shot: string; speaks: number | null }>;
};
export type CfQuote = {
  ready: boolean; prices: { draft: number; final: number }; brand: string;
  form: { industries: Record<string, string>; briefLimits: Record<string, number>; planLimits: Record<string, number> };
  recipes: CfRecipe[];
};

/** 아직 끝나지 않은 일 상태(서버 VIDEO_LIVE_STATES 와 같은 값) */
export const CF_LIVE = ['queued', 'submitting', 'submitted', 'checking', 'finishing'];
export const isCfLive = (j: { state: string } | null | undefined) => !!j && CF_LIVE.includes(j.state);
export const CF_GATE_LABEL: Record<string, string> = { 'C-1': '대본', 'C-2': '파일 꼴', 'C-3': '대사 소리', 'C-4': '컷 길이', 'C-5': '화면' };

/** 재생 파일 = 인증 붙여 받아 화면 안 주소로(그 일의 파일이 생겼을 때만 · 일이 바뀌면 앞 주소 해제) */
export function useCfJobVideo(job: CfJob | null): string | null {
  const [video, setVideo] = useState<{ jobId: string; url: string } | null>(null);
  const id = job?.id ?? null;
  const fileReady = !!job && (job.hasFile || job.rejectedFile);
  useEffect(() => {
    if (!id || !fileReady) return;
    let alive = true;
    let url = '';
    void studioBlob(`/api/video-cf/jobs/${id}/file`).then((b) => {
      if (!b || !alive) return;
      url = URL.createObjectURL(b);
      setVideo({ jobId: id, url });
    });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); setVideo(null); };
  }, [id, fileReady]);
  return video && video.jobId === id ? video.url : null;
}

/** 내려받기(화면 안 주소 · 파일 이름 = 앞 8자) */
export function downloadCf(url: string, jobId: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = `shorts-cf-${jobId.slice(0, 8)}.mp4`;
  a.click();
}

/** 완성 영상 → SNS 초안 미디어(서버가 파일 해시 대조) · 실패면 사람말 */
export async function cfToSnsDraft(job: CfJob, companyId: string | undefined, userId: string | undefined): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!job.sha256) return { ok: false, message: '완성된 영상만 SNS 로 옮길 수 있어요.' };
  const r = await studioPost('/api/sns/media/from-cf', { videoJobId: job.id, sha256: job.sha256 });
  if (!r.ok) return { ok: false, message: r.data?.error || 'SNS 로 옮기지 못했어요.' };
  if (!attachToSnsDraft(snsDraftKey(companyId, userId), String(r.data.mediaId))) {
    return { ok: false, message: 'SNS 초안에 붙인 미디어가 가득 찼어요. SNS 화면에서 하나를 뺀 뒤 다시 눌러 주세요.' };
  }
  return { ok: true };
}
