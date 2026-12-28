/**
 * ★ 2026-12-07 CT 숏츠 CF 일(설계서 = team-hanjullo docs/design.md §26-8 0 ⑪ ⑫ · B-1 · B-4 · B-5 · C · D · G)
 *
 * 진실 = ai_video_jobs 한 줄(원장 블록 C179-DDL-3). 화면(routes/video-cf.ts) · Team 다리(utils/team-produce.ts runVideo)가 같은 함수를 부른다.
 *   - 접수 admitVideoJob = 회사 잠금 한 트랜잭션(같은 시도 키 = 그 일 · 회사에 살아 있는 일 = 409 VIDEO_BUSY · 마무리 = 시안 판정 · 잔액 문) · Team 시도 줄을 같은 트랜잭션에서 닫는 이음매(inTx)
 *   - 일꾼 videoCfTick = 줄 하나를 잡아(holder + 2분 lease · 일하는 동안 연장) 그 상태의 한 걸음만:
 *       queued → (프롬프트 · 참조 그림 올리기) submitting → (같은 Idempotency-Key + 같은 본문으로 보낼 때까지) submitted → (15초마다 상태) 받기 → checking →
 *       (C-2 ~ C-5 통과) finishing → (정규화 + AI 생성 표시 · 꼴 확인) 저장 + 차감(같은 트랜잭션 · 키 = video-cf:<일 id>) → saved
 *       엔진 실패 · 검사 탈락 · 잔액 부족 = failed + 0크레딧
 *   - 전역 동시 = ENV VIDEO_CF_CONCURRENCY(기본 1) · 회사당 1 = 부분 UNIQUE
 * ⚠ 설계 B-4 의 submit_holder · submit_released_at · resolveVideoSubmit 은 두지 않는다 — 공식 문서(1207 · idempotency)의
 *   같은 키 다시 보내기 = 원래 request_id · 새 생성 · 과금 0 이 「잃은 제출」을 닫는다(보낸 본문 = submit_check.body 에 그대로).
 */
import crypto from 'crypto';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import os from 'os';
import { pool, query } from '../config/database';
import { getCreditCost } from './ai-credit-calc';
import { checkCredit, settleCreditInTx, InsufficientCreditError } from './ai-credit';
import { alertPassFailures, type PassFailure } from './system-alert';
import { findTempFile, isStudioTempFull, writeTempBuffer, StudioError } from './image-studio';
import { probeSnsVideoFile } from './sns-video-probe';
import { aiZonePlanBlockedFor } from './plan-guard';
import { UserFacingError } from './http-error';
import type { Response } from 'express';
import {
  writeCfPrompt, writeCfCastPrompt, checkCfFile, judgeCfCuts, judgeCfSpeech, judgeCfFrames, judgeCfDraft, judgeCfMinorContent, judgeCfOutfits, CF_OUTFIT_JUDGE_FAILED_MSG, cfFailMessage, cfProductMode, jsonOf, sha256,
  type CfBrief, type CfPlan, type CfCheck,
} from './video-cf';
import {
  CF_SHEET, CF_MARK, CF_ASSET_DIR, cfAssetOk, cfEngineConfig, cfSttModels, cfToolsOk, probeCf, cfSceneTimes, cfSilences, cfFrames, cfAudio,
  normalizeCfMp4, transcribeCf, judgeFramesAI, judgeCastFramesAI, engineUpload, engineSubmit, engineStatus, engineDownload, cfEngineProfile, cfFinalBody, CfToolError, type CfEngineMode,
} from './video-cf-tools';
import { recipeOf } from './video-cf-recipes';
import { cfModelOf } from './video-cf-models';
// ★ C197 출연 규칙(CT) · 사진 읽기 문
import { CF_OUTFIT_WHY, cfCastHasMinor, cfCastModels, cfOutfitFlags, judgeCfCastFrames, withCfReads, type CfCast } from './video-cf-cast';
import { cfAiPhoto, cfPhotoGate } from './video-cf-photo';

export type VideoStage = 'draft' | 'final';
export type VideoState = 'queued' | 'submitting' | 'submitted' | 'checking' | 'finishing' | 'saved' | 'failed';
export const VIDEO_LIVE_STATES: readonly VideoState[] = ['queued', 'submitting', 'submitted', 'checking', 'finishing'];
/** 단가 키(⑪ · 단가표 = utils/ai-credit-calc.ts CREDIT_COST_MAP · 값 0 = 엔진 꺼짐) */
export const CF_PRICE_KEY: Record<VideoStage, string> = { draft: 'video-cf-draft', final: 'video-cf-final' };
/** 시안 → 마무리 기한(엔진 보관 7일 · 공식 문서 requests) */
export const CF_DRAFT_DAYS = 7;
const JOB_BASE = path.resolve(process.env.VIDEO_CF_PATH || './uploads/video-cf');
const LEASE_SQL = `now() + interval '2 minutes'`;

export const VIDEO_MSG = {
  NOT_READY: '준비 중인 기능이에요.',
  BUSY: '지금 만드는 영상이 끝나면 다시 눌러 주세요.',
  FINAL_EXISTS: '이 시안은 이미 마무리했어요.',
  DRAFT_EXPIRED: '시안이 오래돼 마무리할 수 없어요. 시안을 다시 만들어 주세요.',
  DRAFT_NOT_READY: '검사를 통과한 시안만 마무리할 수 있어요.',
  NOT_HEARD: '시안 소리를 귀로 확인한 뒤 마무리해 주세요.',
  CREDIT_SHORT: '크레딧이 모자라 영상을 저장하지 못했어요. 크레딧은 빠지지 않았어요.',
  ENGINE_FAILED: '영상을 만들지 못했어요. 크레딧은 빠지지 않았어요. 다시 만들어 주세요.',
  FILE_TOO_LARGE: '영상 파일이 너무 커 저장하지 못했어요. 크레딧은 빠지지 않았어요.',
  /** 엔진 검열(nsfw · C182 §2-5) */
  ENGINE_BLOCKED: '영상 엔진이 이 장면을 내보내지 않았어요. 크레딧은 빠지지 않았어요. 노출이 적은 옷이나 다른 예시로 다시 만들어 주세요.',
} as const;

/** 영상 일 거절(상태 · 코드 · 사람 문장) = 사용자 조건 오류 종류(라우트 catch = respondUserError · 뿌리 대장 R10) */
export class VideoCfError extends UserFacingError {}

export interface VideoJobRow {
  id: string; company_id: string; user_id: string | null; stage: VideoStage; parent_id: string | null; attempt_key: string; state: VideoState;
  brief: CfBrief | null; plan: CfPlan | null; prompt_sha256: string | null; engine_request_id: string | null; engine_corr_key: string;
  submit_check: {
    body?: Record<string, unknown>; videoUrl?: string; expiresAt?: string | null; submittedAt?: string;
    /** 이 일의 엔진 갈래(C182 §2-4 · 시안 = 제출 때 · 완성 = queued 걸음에서 부모 값을 옮김 · 읽기 = draftEngineOf) */
    engine?: CfJobEngine;
  } | null;
  checks: { gates: CfCheck[]; lastCutSec: number | null; ear: string[] } | null;
  file_path: string | null; file_sha256: string | null; bytes: number | null; seconds: string | number | null; credits: number; swept_at?: string | null;
  error_code: string | null; error_text: string | null; holder: string | null; lease_until: string | null;
  created_at: string; updated_at: string; ended_at: string | null;
}

// ── 준비(⑪ isVideoCfReady) ───────────────────────────────────────────────

/** 준비 = 엔진 ENV + 두 단가 > 0 + 시트 · 표시 해시 + ffmpeg · ffprobe + 받아쓰기 두 모델 — 하나라도 없으면 「준비 중인 기능이에요.」 */
export async function isVideoCfReady(): Promise<boolean> {
  if (!cfEngineConfig() || !cfSttModels()) return false;
  if (!(getCreditCost(CF_PRICE_KEY.draft) > 0 && getCreditCost(CF_PRICE_KEY.final) > 0)) return false;
  if (!cfAssetOk(CF_SHEET) || !cfAssetOk(CF_MARK)) return false;
  return cfToolsOk();
}

/**
 * 문 하나(화면 routes/video-cf.ts · Team 다리 videoDoor 가 같이 부름) = AI 존 요금제 문(돈 · 새로 켜기) → 엔진 준비.
 * 막히면 응답을 보내고 true(코드 = 요금제 문 그대로 · 꺼짐 = 403 VIDEO_NOT_READY).
 */
export async function videoCfGate(companyId: string, user: { loginId?: string; userId?: string; userType?: string } | null | undefined, res: Response): Promise<boolean> {
  if (await aiZonePlanBlockedFor(companyId, user, res)) return true;
  if (await isVideoCfReady()) return false;
  res.status(403).json({ success: false, error: VIDEO_MSG.NOT_READY, code: 'VIDEO_NOT_READY' });
  return true;
}

export const jobDir = (companyId: string, jobId: string) => path.join(JOB_BASE, companyId, jobId);

// ── 엔진 갈래 · 기한 · 원본 · 완성 안내(C182 §2-4 · 소유 함수 하나씩) ─────────────────

export interface CfJobEngine { model: string; mode: CfEngineMode }
/** 일의 엔진 갈래 — 남긴 값 그대로 · 값 없음(이 배포 전에 제출된 일) = 지금 ENV 모델 + finalize = 지금 동작 */
export function draftEngineOf(row: { submit_check?: VideoJobRow['submit_check'] } | null | undefined): CfJobEngine {
  const e = row?.submit_check?.engine;
  if (e && typeof e.model === 'string' && e.model && (e.mode === 'finalize' || e.mode === 'once')) return { model: e.model, mode: e.mode };
  return { model: cfEngineConfig()?.model ?? '', mode: 'finalize' };
}
/**
 * 마무리 기한(ms) — finalize = 저장 뒤 7일과 엔진 결과 만료 중 이른 쪽(지금 식) · once = 저장 뒤 7일만(원본이 우리 폴더) ·
 * 만료 글이 날짜가 아니면 보지 않음 · 저장 시각 없음 = null(= 마무리 불가). 접수 · 일 보기가 같이 부른다.
 */
export function draftDeadlineOf(draft: { ended_at: string | Date | null; submit_check?: VideoJobRow['submit_check'] }): number | null {
  if (!draft.ended_at) return null;
  const days = new Date(draft.ended_at).getTime() + CF_DRAFT_DAYS * 86_400_000;
  if (draftEngineOf(draft).mode === 'once') return days;
  const exp = draft.submit_check?.expiresAt ? Date.parse(draft.submit_check.expiresAt) : NaN;
  return Number.isFinite(exp) ? Math.min(days, exp) : days;
}
/** 원본 경로 — once 완성 = 부모 폴더 engine.mp4(읽기만 · 사본 0 · 지우기 = sweepVideoCf 가 자식 끝날 때까지 미룸) · 그 밖 = 자기 폴더 */
export const engineFileOf = (job: Pick<VideoJobRow, 'company_id' | 'id' | 'stage' | 'parent_id'>, engine: CfJobEngine): string =>
  path.join(job.stage === 'final' && engine.mode === 'once' ? jobDir(job.company_id, String(job.parent_id)) : jobDir(job.company_id, job.id), 'engine.mp4');
/** 완성 안내 글(화면 확인 창 · Team 시안 결과 같은 글) */
export const cfFinalNote = (engine: CfJobEngine): string => (engine.mode === 'once'
  ? '이 시안과 같은 영상을 1080p 로 저장해요. 바로 끝나요.'
  : '시안과 같은 대본 · 컷으로 1080p 영상을 만들어요. 몇 분 걸리고, 저장된 영상에만 차감돼요.');
const PRODUCT_EXTS = ['png', 'jpg', 'jpeg', 'webp'];
type ProductFile = { abs: string; ext: string; mime: 'image/png' | 'image/jpeg' | 'image/webp' };
/** 일 폴더의 사진 하나(base = product · ★ C197 출연 = product-1 ~ product-4) */
function productFileOf(companyId: string, jobId: string, base = 'product'): ProductFile | null {
  for (const ext of PRODUCT_EXTS) {
    const abs = path.join(jobDir(companyId, jobId), `${base}.${ext}`);
    if (fs.existsSync(abs)) return { abs, ext, mime: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg' };
  }
  return null;
}
/** ★ C197 일 폴더의 사진 전부(사진 순서 · 한 명 = product.* 하나 · 출연 = product-1 부터 빠짐 없이 이어진 것까지) */
function productFilesOf(companyId: string, jobId: string): ProductFile[] {
  const one = productFileOf(companyId, jobId);
  if (one) return [one];
  const out: ProductFile[] = [];
  for (let i = 1; i <= 4; i++) {
    const f = productFileOf(companyId, jobId, `product-${i}`);
    if (!f) break;
    out.push(f);
  }
  return out;
}

// ── 접수(B-1 · D-1) ──────────────────────────────────────────────────────

export interface AdmitInput {
  companyId: string; userId: string | null; stage: VideoStage; attemptKey: string;
  /** productTempIds = ★ C197 출연 사진(사진 순서 · product-1 ~) · 한 명 = productTempId */
  brief?: CfBrief; plan?: CfPlan; productTempId?: string | null; productTempIds?: string[]; draftJobId?: string; heard?: boolean;
}
type TxClient = { query: (text: string, params?: any[]) => Promise<any> };

const UNIQUE_MAP: Record<string, [number, string, string]> = {
  ai_video_jobs_company_live_uq: [409, 'VIDEO_BUSY', VIDEO_MSG.BUSY],
  ai_video_jobs_final_parent_uq: [409, 'VIDEO_FINAL_EXISTS', VIDEO_MSG.FINAL_EXISTS],
};

/**
 * 접수 한 트랜잭션 — 회사 잠금 → 같은 시도 키 = 그 일 → 살아 있는 일 = VIDEO_BUSY → 마무리 판정(시안 saved · 귀 확인 · 이미 마무리 · 7일) → 잔액 문 → INSERT queued → inTx(Team 시도 줄 닫기).
 * 거절 = VideoCfError(상태 · 코드 · 사람 문장) · 잔액 부족 = InsufficientCreditError(402).
 */
export async function admitVideoJob(input: AdmitInput, inTx?: (client: TxClient, jobId: string) => Promise<void>): Promise<{ jobId: string; existing: boolean }> {
  const jobId = crypto.randomUUID();
  const client = await pool.connect();
  let copied: string | null = null;
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('video-cf:' || $1))`, [input.companyId]);
    const same = await client.query(`SELECT id, company_id FROM ai_video_jobs WHERE attempt_key = $1`, [input.attemptKey]);
    if (same.rows[0]) {
      if (String(same.rows[0].company_id) !== input.companyId) throw new VideoCfError(409, 'TOKEN_MISMATCH', '다른 만들기의 토큰이에요.');
      const id = String(same.rows[0].id);
      if (inTx) await inTx(client, id);
      await client.query('COMMIT');
      return { jobId: id, existing: true };
    }
    const live = await client.query(`SELECT 1 FROM ai_video_jobs WHERE company_id = $1 AND state = ANY($2::text[]) LIMIT 1`, [input.companyId, VIDEO_LIVE_STATES]);
    if (live.rows.length) throw new VideoCfError(409, 'VIDEO_BUSY', VIDEO_MSG.BUSY);
    let parentId: string | null = null;
    if (input.stage === 'final') {
      if (input.heard !== true) throw new VideoCfError(400, 'VIDEO_NOT_HEARD', VIDEO_MSG.NOT_HEARD);
      const d = await client.query(
        `SELECT id, stage, state, ended_at, submit_check FROM ai_video_jobs WHERE id = $1 AND company_id = $2`,
        [input.draftJobId, input.companyId],
      );
      const draft = d.rows[0];
      if (!draft || draft.stage !== 'draft' || draft.state !== 'saved') throw new VideoCfError(409, 'VIDEO_DRAFT_NOT_READY', VIDEO_MSG.DRAFT_NOT_READY);
      const fin = await client.query(`SELECT 1 FROM ai_video_jobs WHERE parent_id = $1 AND stage = 'final' AND state = 'saved' LIMIT 1`, [draft.id]);
      if (fin.rows.length) throw new VideoCfError(409, 'VIDEO_FINAL_EXISTS', VIDEO_MSG.FINAL_EXISTS);
      const deadline = draftDeadlineOf(draft);
      if (deadline === null || deadline <= Date.now()) throw new VideoCfError(409, 'VIDEO_DRAFT_EXPIRED', VIDEO_MSG.DRAFT_EXPIRED);
      parentId = String(draft.id);
    }
    // ★ C195 고른 모델 시트 해시가 맞아야 시안 접수(차감 0 · 화면 · Team 같은 문 · 완성 = 부모 시안이 이미 통과) · ★ C197 출연 = 사람마다
    const sheets = input.brief?.cast ? cfCastModels(input.brief.cast).map((m) => m.sheet) : [cfModelOf(input.brief?.model).sheet];
    if (input.stage === 'draft' && !sheets.every(cfAssetOk)) throw new VideoCfError(403, 'VIDEO_NOT_READY', VIDEO_MSG.NOT_READY);
    await checkCredit(input.companyId, getCreditCost(CF_PRICE_KEY[input.stage]), CF_PRICE_KEY[input.stage]);
    // 사진 복사(한 명 = product.ext · 출연 = product-1.ext ~ · 사진 순서)
    const photos: Array<[string, string]> = input.stage !== 'draft' ? []
      : input.productTempIds?.length ? input.productTempIds.map((id, i) => [id, `product-${i + 1}`])
        : input.productTempId ? [[input.productTempId, 'product']] : [];
    for (const [id, base] of photos) {
      const src = findTempFile(input.companyId, id);
      if (!src) throw new VideoCfError(404, 'PRODUCT_GONE', '제품 사진을 찾지 못했어요. 다시 올려 주세요.');
      const ext = PRODUCT_EXTS.includes(src.ext) ? src.ext : 'jpg';
      await fsp.mkdir(jobDir(input.companyId, jobId), { recursive: true });
      copied = jobDir(input.companyId, jobId);
      await fsp.copyFile(src.absPath, path.join(copied, `${base}.${ext}`));
    }
    await client.query(
      `INSERT INTO ai_video_jobs (id, company_id, user_id, stage, parent_id, attempt_key, state, brief, plan, engine_corr_key)
       VALUES ($1, $2, $3, $4, $5, $6, 'queued', $7::jsonb, $8::jsonb, $9)`,
      [jobId, input.companyId, input.userId, input.stage, parentId, input.attemptKey, input.brief ? JSON.stringify(input.brief) : null, input.plan ? JSON.stringify(input.plan) : null, crypto.randomUUID()],
    );
    if (inTx) await inTx(client, jobId);
    await client.query('COMMIT');
    return { jobId, existing: false };
  } catch (err: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (copied) await fsp.rm(copied, { recursive: true, force: true }).catch(() => undefined);
    const mapped = err?.code === '23505' ? UNIQUE_MAP[String(err.constraint || '')] : undefined;
    if (mapped) throw new VideoCfError(mapped[0], mapped[1], mapped[2]);
    throw err;
  } finally {
    client.release();
  }
}

/** ★ C197 같은 시도 키의 일(회사 무관 · 다른 회사 키 = admitVideoJob 이 TOKEN_MISMATCH) */
export async function videoJobByAttempt(attemptKey: string): Promise<{ id: string; company_id: string } | null> {
  const r = await query(`SELECT id, company_id FROM ai_video_jobs WHERE attempt_key = $1`, [attemptKey]);
  return (r.rows[0] as { id: string; company_id: string }) || null;
}

export interface AdmitDraftInput { companyId: string; userId: string | null; attemptKey: string; brief: unknown; plan: unknown; productTempIds: string[] }
type TxHook = (client: TxClient, jobId: string) => Promise<void>;
/** 처리 중인 시안 접수(회사 · 시도 키 → 그 처리) · ponytail: 프로세스 안 표 = 한 프로세스(pm2 fork 하나 · 이미지 스튜디오 생성 잠금과 같은 전제) · 여러 프로세스로 늘리면 시도 키 advisory 잠금으로 옮김 */
const draftsInFlight = new Map<string, Promise<{ jobId: string; existing: boolean }>>();

/**
 * ★ C197 시안 접수 입구 하나(§3-8 · 라우트 /draft · Team runVideo 가 같이 부름) — 같은 시도 키 = 한 번만 처리(처리 중 = 그 결과 · 커밋됨 = 그 일) →
 * 대본 판정 → 사진 수 = 출연 상품 수 → 사진 문(AI · 트랜잭션 밖) → 출연이면 서버가 사진 읽기 답을 붙임 · 사진 수 기록 → 미성년 출연 = 뜻 판정 · ★ C210 사람마다 옷 = 옷 판정 → 접수 트랜잭션.
 * 거절 = VideoCfError(차감 0).
 */
export function admitCfDraft(input: AdmitDraftInput, inTx?: TxHook): Promise<{ jobId: string; existing: boolean }> {
  const key = `${input.companyId}:${input.attemptKey}`;
  const running = draftsInFlight.get(key);
  if (running) return running;
  const p = admitCfDraftOnce(input, inTx).finally(() => draftsInFlight.delete(key));
  draftsInFlight.set(key, p);
  return p;
}

/** ★ C210 「지안 옷: 」(깃발 칸 outfits.N → 그 사람 이름 · 줄 수 틀림 = 이름 없음) */
const outfitName = (cast: CfCast, field: string): string => {
  const m = field.startsWith('outfits.') ? cfCastModels(cast)[Number(field.slice(8)) - 1] : undefined;
  return m ? `${m.name} 옷: ` : '';
};

async function admitCfDraftOnce(input: AdmitDraftInput, inTx?: TxHook): Promise<{ jobId: string; existing: boolean }> {
  const base = { companyId: input.companyId, userId: input.userId, stage: 'draft' as const, attemptKey: input.attemptKey };
  // 이미 커밋된 같은 시도 = 그 일(사진 판정 0 · 임시 사진이 지워진 뒤의 다시 보내기도 같은 일 · 다른 회사 키 · Team 시도 줄 닫기 = admitVideoJob 그대로)
  if (await videoJobByAttempt(input.attemptKey)) return admitVideoJob(base, inTx);
  const ids = input.productTempIds;
  const j = judgeCfDraft(input.brief, input.plan, ids.length > 0);
  if (!j.ok) throw new VideoCfError(400, j.code, j.message);
  const cast = j.brief.cast;
  if (cast ? ids.length !== cast.products.length : ids.length > 1) throw new VideoCfError(400, 'BAD_INPUT', '상품 사진 수가 출연 상품 수와 달라요.');
  const gate = await cfPhotoGate(input.companyId, ids, j.brief);
  if (!gate.ok) throw new VideoCfError(gate.status, gate.code, gate.message);
  const brief: CfBrief = { ...withCfReads(j.brief, cast ? gate.reads : []), photoCount: ids.length };
  // ★ C210 사람마다 옷(plan.outfits 가 있을 때만) = 읽기 답을 붙인 의뢰로 기계 판정 한 번 더(입는 상품 종류가 바뀜) → 뜻 판정(미성년 뜻 판정과 나란히)
  const outfitFlag = cast ? cfOutfitFlags(j.plan, brief)[0] : undefined;
  if (outfitFlag) throw new VideoCfError(400, outfitFlag.code, `${outfitName(cast!, outfitFlag.field)}${outfitFlag.message}`);
  const who = { companyId: input.companyId, userId: input.userId };
  const [v, o] = await Promise.all([cast && cfCastHasMinor(cast) ? judgeCfMinorContent(j.plan, brief, who) : null, cast && j.plan.outfits ? judgeCfOutfits(j.plan, brief, who) : null]);
  if (v && !v.ok) throw new VideoCfError(400, v.code, v.message);
  if (o && !o.ok) throw new VideoCfError(400, 'CAST_OUTFIT_JUDGE_FAILED', CF_OUTFIT_JUDGE_FAILED_MSG);
  if (o?.ok && o.bad.length) throw new VideoCfError(400, 'CAST_OUTFIT', `${outfitName(cast!, `outfits.${o.bad[0].n}`)}${CF_OUTFIT_WHY[o.bad[0].why]}`);
  return admitVideoJob({ ...base, brief, plan: j.plan, ...(cast ? { productTempIds: ids } : { productTempId: ids[0] ?? null }) }, inTx);
}

// ── ★ C197 다시 만들기 사진 되살리기(§3-9 · R10) ───────────────────────────────

export type ReuseOut = { photos: Array<{ tempId: string }>; brief: CfBrief | null; photosUnknown?: true };
/**
 * 그 일(완성 = 부모 시안)의 사진을 회사 임시 폴더로 다시 복사 — 사진 수 근거 = 기록만(photoCount → 일 폴더 파일 → 시안 본문 image_urls − 시트 수 → 모름) ·
 * 0 = 사진 없음 · 있어야 하는데 파일 없음 = 410 PRODUCT_EXPIRED(+ brief) · 모름 = photosUnknown · 읽기 답은 옮기지 않음(화면이 다시 읽음).
 */
export async function reuseVideoJob(companyId: string, jobId: string): Promise<ReuseOut> {
  const job = await readVideoJob(companyId, jobId);
  if (!job) throw new VideoCfError(404, 'NOT_FOUND', '영상을 찾지 못했어요.');
  const src = job.stage === 'final' && job.parent_id ? await readVideoJob(companyId, job.parent_id) : job;
  if (!src) throw new VideoCfError(404, 'NOT_FOUND', '영상을 찾지 못했어요.');
  const brief = src.brief;
  const files = productFilesOf(companyId, src.id);
  const urls = src.submit_check?.body?.image_urls;
  const sheetCount = brief?.cast ? brief.cast.people.length : 1;
  const count = typeof brief?.photoCount === 'number' ? brief.photoCount
    : files.length ? files.length
      : Array.isArray(urls) ? Math.max(0, urls.length - sheetCount) : null;
  if (count === null) return { photos: [], brief, photosUnknown: true };
  if (count === 0) return { photos: [], brief };
  if (files.length < count) throw new VideoCfError(410, 'PRODUCT_EXPIRED', '사진 보관 기간이 지났어요. 다시 올려 주세요.', { brief });
  if (isStudioTempFull(companyId)) { const e = new StudioError('TEMP_FULL', 409); throw new VideoCfError(409, e.code, e.userMessage); }
  const photos: Array<{ tempId: string }> = [];
  for (const f of files.slice(0, count)) photos.push({ tempId: writeTempBuffer(companyId, await fsp.readFile(f.abs), { kind: 'source', ext: f.ext, mime: f.mime, width: null, height: null }) });
  return { photos, brief };
}

// ── 읽기 · 답 ────────────────────────────────────────────────────────────

export async function readVideoJob(companyId: string, jobId: string): Promise<VideoJobRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(String(jobId || ''))) return null;
  const r = await query(`SELECT * FROM ai_video_jobs WHERE id = $1 AND company_id = $2`, [jobId, companyId]);
  return (r.rows[0] as VideoJobRow) || null;
}

/** 진행 글(F ② · 상태 줄에서) */
export const VIDEO_STEP_TEXT: Record<VideoState, string> = {
  queued: '차례를 기다리고 있어요',
  submitting: '영상을 만들기 시작했어요',
  submitted: '영상을 만드는 중이에요',
  checking: '대사 · 컷 · 화면을 검사하고 있어요',
  finishing: '파일을 마무리하고 있어요',
  saved: '다 만들었어요',
  failed: '만들지 못했어요',
};

/** 검사 결과(화면 · 다리 공통 꼴) */
export function videoChecksView(job: VideoJobRow) {
  return job.checks ? { gates: job.checks.gates.map((g) => ({ gate: g.gate, ok: g.ok, notes: g.notes, at: g.at ?? [] })), lastCutSec: job.checks.lastCutSec, ear: job.checks.ear } : null;
}

/** ★ C197 Codex 구현 1R #8 — 출연 시안인가(판정 자리 하나 · 화면 줄 · 다리 답이 같이 씀 · 귀 확인에 「누가 무슨 말 · 짝」 을 붙이는 기준 · 시안 줄 = 자기 brief) */
export const isCastDraft = (job: Pick<VideoJobRow, 'stage' | 'brief'>): boolean => job.stage === 'draft' && !!job.brief?.cast;

/** 다리 답(B · videoAnswerOf) — 살아 있음 = running · saved = done + 파일 자리 · failed = 코드 · 문장 · 0 */
export function videoAnswerOf(job: VideoJobRow | null): Record<string, unknown> {
  if (!job) return { state: 'failed', code: 'VIDEO_GONE', message: '영상 일을 찾지 못했어요.', credits: 0 };
  if ((VIDEO_LIVE_STATES as readonly string[]).includes(job.state)) return { state: 'running' };
  if (job.state === 'failed') return { state: 'failed', code: job.error_code || 'VIDEO_FAILED', message: job.error_text || VIDEO_MSG.ENGINE_FAILED, credits: 0, ...(job.checks ? { checks: videoChecksView(job) } : {}) };
  return {
    state: 'done', credits: Number(job.credits) || 0,
    result: {
      stage: job.stage, videoJobId: job.id, fileUrl: `/v1/produce/video/${job.id}/file`, sha256: job.file_sha256, bytes: Number(job.bytes) || 0, seconds: Number(job.seconds) || 0, checks: videoChecksView(job),
      ...(job.stage === 'draft' ? { finalNote: cfFinalNote(draftEngineOf(job)) } : {}),
      ...(isCastDraft(job) ? { cast: true } : {}),
    },
  };
}

/** 화면 줄(한줄로AI 숏츠 CF) */
export function videoJobView(job: VideoJobRow) {
  return {
    id: job.id, stage: job.stage, parentId: job.parent_id, state: job.state, step: VIDEO_STEP_TEXT[job.state],
    brief: job.brief, plan: job.plan, checks: videoChecksView(job), credits: Number(job.credits) || 0, cast: isCastDraft(job),
    bytes: job.bytes ? Number(job.bytes) : null, seconds: job.seconds ? Number(job.seconds) : null, sha256: job.file_sha256,
    hasFile: job.state === 'saved' && !!job.file_path,
    /** 검사에서 떨어진 시안 = 화면에서만 다시 보기(걸린 시각으로 옮김) */
    rejectedFile: job.stage === 'draft' && job.state === 'failed' && job.error_code === 'CF_CHECK_FAILED' && !job.swept_at,
    error: job.state === 'failed' ? { code: job.error_code, message: job.error_text } : null,
    createdAt: job.created_at, endedAt: job.ended_at,
    draftExpiresAt: job.stage === 'draft' && job.ended_at ? new Date(draftDeadlineOf(job) as number).toISOString() : null,
    /** 완성 확인 창 글(C182 §2-4 · 시안만) */
    finalNote: job.stage === 'draft' ? cfFinalNote(draftEngineOf(job)) : null,
  };
}

/** 목록 — ownerId = 담당자 범위(resolveOwnerScope · null = 회사 전체) */
export async function listVideoJobs(companyId: string, ownerId: string | null, limit = 20): Promise<VideoJobRow[]> {
  const r = await query(`SELECT * FROM ai_video_jobs WHERE company_id = $1 AND ($2::uuid IS NULL OR user_id = $2::uuid) ORDER BY created_at DESC LIMIT $3`, [companyId, ownerId, limit]);
  return r.rows as VideoJobRow[];
}

/**
 * 파일 절대 경로(그 회사 · saved · 파일 있음) — 아니면 null(= 404).
 * opts.rejected = 한줄로AI 화면만(F · 검사에서 떨어진 시안의 받은 생성본 · 걸린 시각으로 옮겨 보기 · 쓸기 전까지) · Team 다리 파일 문 = 늘 saved 만.
 */
export async function videoJobFile(companyId: string, jobId: string, opts: { rejected?: boolean } = {}): Promise<{ abs: string; job: VideoJobRow; rejected: boolean } | null> {
  const job = await readVideoJob(companyId, jobId);
  if (!job) return null;
  if (job.state === 'saved' && job.file_path) {
    const abs = cfFileAbs(job.file_path);
    return abs ? { abs, job, rejected: false } : null;
  }
  if (opts.rejected && job.stage === 'draft' && job.state === 'failed' && job.error_code === 'CF_CHECK_FAILED' && !job.swept_at) {
    const abs = cfFileAbs(path.relative(JOB_BASE, path.join(jobDir(job.company_id, job.id), 'engine.mp4')));
    return abs ? { abs, job, rejected: true } : null;
  }
  return null;
}

/** 저장 상대 경로 → 절대 경로(보관 자리 밖 · 파일 없음 = null) · 파일 문 · SNS 복사(sns-media.ts copyCfToSnsMedia)가 같이 부른다 */
export function cfFileAbs(relPath: string): string | null {
  const abs = path.join(JOB_BASE, relPath);
  if (!abs.startsWith(JOB_BASE + path.sep) || !fs.existsSync(abs)) return null;
  return abs;
}

/**
 * ★ 1228 C212 그 회사 초안이 실제로 걸린 시간(분 · 올림) = 끝까지 돈 최근 초안 20개(저장 · 우리 검사 탈락)의 가운데 값 · 없음 = null(화면 = cfDraftWait).
 */
export async function cfDraftMinutes(companyId: string): Promise<number | null> {
  const r = await query(
    `SELECT ceil(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM ended_at - created_at)) / 60)::int AS m
       FROM (SELECT created_at, ended_at FROM ai_video_jobs
              WHERE company_id = $1 AND stage = 'draft' AND ended_at IS NOT NULL AND (state = 'saved' OR error_code = 'CF_CHECK_FAILED')
              ORDER BY created_at DESC LIMIT 20) t`, [companyId]);
  return r.rows[0]?.m ?? null;
}

// ── 일꾼(B-4 · C · D-2) ──────────────────────────────────────────────────

const HOLDER = `${os.hostname()}:${process.pid}:${Date.now()}`;

/** 줄 하나 잡기 — lease 지난 살아 있는 줄 · queued 는 전역 동시 상한 안에서만 · 엔진 일하는 줄을 먼저 */
export async function claimVideoJob(holder = HOLDER): Promise<VideoJobRow | null> {
  const limit = Math.max(1, Number(process.env.VIDEO_CF_CONCURRENCY) || 1);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('video-cf-claim'))`);
    const r = await client.query(
      `UPDATE ai_video_jobs SET holder = $1, lease_until = ${LEASE_SQL}, updated_at = now()
        WHERE id = (
          SELECT id FROM ai_video_jobs
           WHERE state = ANY($2::text[]) AND (lease_until IS NULL OR lease_until < now())
             AND (state <> 'queued' OR (SELECT count(*) FROM ai_video_jobs x WHERE x.state IN ('submitting', 'submitted', 'checking', 'finishing')) < $3)
           ORDER BY (state = 'queued'), created_at
           LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING *`,
      [holder, VIDEO_LIVE_STATES, limit],
    );
    await client.query('COMMIT');
    return (r.rows[0] as VideoJobRow) || null;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/** 이 holder 가 쥔 줄만 옮긴다(옮겼으면 true) */
async function move(job: VideoJobRow, holder: string, from: VideoState, set: Record<string, unknown>): Promise<boolean> {
  const keys = Object.keys(set);
  const sql = keys.map((k, i) => `${k} = $${i + 4}${['plan', 'brief', 'checks', 'submit_check'].includes(k) ? '::jsonb' : ''}`).join(', ');
  const r = await query(
    `UPDATE ai_video_jobs SET ${sql}, updated_at = now() WHERE id = $1 AND holder = $2 AND state = $3 RETURNING id`,
    [job.id, holder, from, ...keys.map((k) => (['plan', 'brief', 'checks', 'submit_check'].includes(k) && set[k] !== null ? JSON.stringify(set[k]) : set[k]))],
  );
  return r.rows.length > 0;
}
/** 손 뗌 — waitSec 뒤에 다시 잡힌다(엔진 기다림 = 폴링 간격 · 같은 돌기 안에서 같은 줄을 거듭 잡지 않게) */
const release = (job: VideoJobRow, holder: string, waitSec = 0) =>
  query(`UPDATE ai_video_jobs SET lease_until = now() + ($3::int * interval '1 second'), updated_at = now() WHERE id = $1 AND holder = $2`, [job.id, holder, waitSec]);
const POLL_SEC = 15;
/** ★ 1228 C213 만드는 중에 영영 머물지 않게(회사당 하나인 자리를 쥔 채) — 엔진이 맡긴 지 40분 넘게 안 끝남 · 걸음이 30분 넘게 계속 던짐 = 차감 없이 끝 */
const CF_ENGINE_GIVE_UP_MS = 40 * 60_000;
const CF_RETRY_GIVE_UP_MS = 30 * 60_000;
/** 일마다 처음 던진 시각(걸음이 성공하면 지움) — ponytail: 메모리 · 재시작하면 30분을 새로 센다 */
const failingSince = new Map<string, number>();
const fail = (job: VideoJobRow, holder: string, code: string, text: string, checks: VideoJobRow['checks'] = null) =>
  move(job, holder, job.state, { state: 'failed', error_code: code, error_text: text.slice(0, 300), credits: 0, ended_at: new Date(), lease_until: null, ...(checks ? { checks } : {}) });

/** 걸음 하나(그 상태만) — 밖의 실패는 throw(일꾼이 모아서 알림) */
export async function stepVideoJob(job: VideoJobRow, holder = HOLDER, now = new Date()): Promise<void> {
  const cfg = cfEngineConfig();
  if (!cfg) { await release(job, holder); return; }
  const dir = jobDir(job.company_id, job.id);
  await fsp.mkdir(dir, { recursive: true });
  const beat = setInterval(() => {
    query(`UPDATE ai_video_jobs SET lease_until = ${LEASE_SQL} WHERE id = $1 AND holder = $2`, [job.id, holder]).catch(() => undefined);
  }, 30_000);
  beat.unref?.();
  try {
    // 이 일의 엔진 갈래(C182 §2-4) = 시안 queued = 지금 ENV 꼴 · 완성 queued = 부모 값 · 그 뒤 = 자기 submit_check.engine
    let engine = draftEngineOf(job);
    if (job.state === 'queued') {
      let body: Record<string, unknown> | null = null;
      let promptSha: string | null = null;
      if (job.stage === 'draft') {
        engine = { model: cfg.model, mode: cfEngineProfile(cfg.model).mode };
        const plan = job.plan as CfPlan;
        const brief = job.brief as CfBrief;
        if (brief.cast) {
          // ★ C197 출연 = 글 AI 한 번(저장 brief 의 사진 읽기 답) · 참조 = 시트 N(사람 순서) → 상품 사진 P(사진 순서)
          const files = productFilesOf(job.company_id, job.id);
          if (files.length !== brief.cast.products.length) { await fail(job, holder, 'PRODUCT_GONE', '제품 사진을 찾지 못했어요. 다시 만들어 주세요.'); return; }
          const p = await writeCfCastPrompt({ plan, brief, companyId: job.company_id, recipe: recipeOf(brief.recipeId) });
          if (!p.ok) { await fail(job, holder, p.code, p.message); return; }
          const urls: string[] = [];
          for (const m of cfCastModels(brief.cast)) urls.push(await engineUpload(cfg, await fsp.readFile(path.join(CF_ASSET_DIR, m.sheet.file)), m.sheet.mime));
          for (const f of files) urls.push(await engineUpload(cfg, await fsp.readFile(f.abs), f.mime));
          body = cfEngineProfile(engine.model).draftBody(p.prompt, urls);
          promptSha = p.sha256;
        } else {
          const product = productFileOf(job.company_id, job.id);
          const productBuf = product ? await fsp.readFile(product.abs) : null;
          const m = cfModelOf(brief.model);   // ★ C195 고른 모델(없음 = 기본 = 지금 시트 · 글)
          const seen = product && productBuf ? await cfAiPhoto(productBuf, product.mime) : null;   // 글 AI 가 보는 사진(엔진에는 원본)
          const p = await writeCfPrompt({ plan, industry: brief.industry, productImage: seen ? { media_type: seen.mime, data: seen.buf.toString('base64') } : null, companyId: job.company_id, recipe: recipeOf(brief.recipeId), model: m });
          if (!p.ok) { await fail(job, holder, p.code, p.message); return; }
          const urls = [await engineUpload(cfg, await fsp.readFile(path.join(CF_ASSET_DIR, m.sheet.file)), m.sheet.mime)];
          if (product && productBuf) urls.push(await engineUpload(cfg, productBuf, product.mime));
          body = cfEngineProfile(engine.model).draftBody(p.prompt, urls);
          promptSha = p.sha256;
        }
      } else {
        const parent = (await query(`SELECT engine_request_id, submit_check, checks FROM ai_video_jobs WHERE id = $1 AND company_id = $2`, [job.parent_id, job.company_id])).rows[0];
        engine = draftEngineOf(parent);
        if (engine.mode === 'once') {
          // once 완성 = 엔진 호출 0 · 부모 검사 결과 그대로 → finishing(원본 = 부모 폴더 읽기만)
          if (!parent?.checks || !fs.existsSync(engineFileOf(job, engine))) { await fail(job, holder, 'VIDEO_DRAFT_EXPIRED', VIDEO_MSG.DRAFT_EXPIRED); return; }
          const sc = { engine, submittedAt: now.toISOString() };
          if (!(await move(job, holder, 'queued', { state: 'finishing', checks: parent.checks, submit_check: sc }))) return;
          job = { ...job, state: 'finishing', checks: parent.checks, submit_check: sc };
        } else {
          const draftReq = parent?.engine_request_id;
          if (!draftReq) { await fail(job, holder, 'VIDEO_DRAFT_NOT_READY', VIDEO_MSG.DRAFT_NOT_READY); return; }
          body = cfFinalBody(String(draftReq));
        }
      }
      if (body) {
        const sc = { body, submittedAt: now.toISOString(), engine };
        if (!(await move(job, holder, 'queued', { state: 'submitting', prompt_sha256: promptSha, submit_check: sc }))) return;
        job = { ...job, state: 'submitting', submit_check: sc };
      }
    }
    if (job.state === 'submitting') {
      const out = await engineSubmit(cfg, engine.model, job.stage, job.submit_check?.body ?? {}, job.engine_corr_key);
      if (out.kind === 'accepted') {
        await move(job, holder, 'submitting', { state: 'submitted', engine_request_id: out.requestId, lease_until: null });
      } else if (out.kind === 'rejected') {
        await fail(job, holder, 'CF_ENGINE_REJECTED', VIDEO_MSG.ENGINE_FAILED);
        throw new Error(`엔진 거절 ${out.status} ${out.detail}`);
      } else {
        await release(job, holder, POLL_SEC);   // 같은 키 · 같은 본문으로 다음 걸음에 다시(공식 문서 = 원래 request_id · 새 생성 0)
        const since = Date.parse(job.submit_check?.submittedAt || '') || now.getTime();
        if (now.getTime() - since > 10 * 60_000) throw new Error(`제출 10분 넘게 답 없음 ${out.detail}`);
      }
      return;
    }
    const engineFile = engineFileOf(job, engine);
    if (job.state === 'submitted') {
      const st = await engineStatus(cfg, String(job.engine_request_id));
      if (st.state === 'running' || st.state === 'unknown') {
        const since = Date.parse(job.submit_check?.submittedAt || '') || new Date(job.created_at).getTime();
        if (now.getTime() - since <= CF_ENGINE_GIVE_UP_MS) { await release(job, holder, POLL_SEC); return; }
        await fail(job, holder, 'CF_ENGINE_TIMEOUT', VIDEO_MSG.ENGINE_FAILED);
        throw new Error(`엔진이 40분 넘게 안 끝나 차감 없이 끝냄 · ${st.state === 'unknown' ? `상태 조회 실패 ${st.detail}` : '만드는 중'}`);
      }
      // 엔진 검열(nsfw) = 자기 코드 · 글(C182 §2-5) · 차감 0 그대로
      if (st.state === 'failed') { await (st.reason === 'nsfw' ? fail(job, holder, 'CF_ENGINE_BLOCKED', VIDEO_MSG.ENGINE_BLOCKED) : fail(job, holder, 'CF_ENGINE_FAILED', VIDEO_MSG.ENGINE_FAILED)); return; }
      const sc = { ...(job.submit_check ?? {}), videoUrl: st.videoUrl, expiresAt: st.expiresAt };
      if (!(await move(job, holder, 'submitted', { state: 'checking', submit_check: sc }))) return;
      job = { ...job, state: 'checking', submit_check: sc };
    }
    if (job.state === 'checking') {
      const videoUrl = job.submit_check?.videoUrl;
      if (!fs.existsSync(engineFile) && !videoUrl) { await fail(job, holder, 'CF_ENGINE_FAILED', VIDEO_MSG.ENGINE_FAILED); return; }
      // 받기 · 검사 도구 오류 = 던짐 → 1분 뒤 다시(파일이 있으면 받기는 건너뜀) · 계속 던지면 videoCfTick 이 끝냄
      if (!fs.existsSync(engineFile)) await engineDownload(cfg, String(videoUrl), engineFile);
      const checked = await runCfGates(job, engineFile, dir, await planOf(job), await briefOf(job), { once: engine.mode === 'once' });
      if (!checked.pass) {
        await fail(job, holder, 'CF_CHECK_FAILED', cfFailMessage(checked.checks.gates), checked.checks);
        return;
      }
      if (!(await move(job, holder, 'checking', { state: 'finishing', checks: checked.checks }))) return;
      job = { ...job, state: 'finishing', checks: checked.checks };
    }
    if (job.state === 'finishing') {
      // once 완성의 부모 원본이 없음(정상 흐름에서는 없음 · 쓸기가 살아 있는 자식 동안 미룸) = 차감 0 · 다시 시도 0
      if (job.stage === 'final' && engine.mode === 'once' && !fs.existsSync(engineFile)) { await fail(job, holder, 'VIDEO_DRAFT_EXPIRED', VIDEO_MSG.DRAFT_EXPIRED); return; }
      await finishCf(job, holder, engineFile, dir, engine.mode === 'once');
    }
  } finally {
    clearInterval(beat);
  }
}

async function planOf(job: VideoJobRow): Promise<CfPlan> {
  if (job.plan) return job.plan;
  const r = await query(`SELECT plan FROM ai_video_jobs WHERE id = $1`, [job.parent_id]);
  return r.rows[0].plan as CfPlan;
}
async function briefOf(job: VideoJobRow): Promise<CfBrief> {
  if (job.brief) return job.brief;
  const r = await query(`SELECT brief FROM ai_video_jobs WHERE id = $1`, [job.parent_id]);
  return r.rows[0].brief as CfBrief;
}

/** C-2 · C-3 · C-4 · C-5 — 시안 · 마무리 모두 받은 생성본에 다시(D-2 ①) */
export async function runCfGates(job: VideoJobRow, file: string, dir: string, plan: CfPlan, brief: CfBrief, opts: { once?: boolean } = {}): Promise<{ pass: boolean; checks: NonNullable<VideoJobRow['checks']> }> {
  const probe = await probeCf(file);
  // once 시안 원본 = 정규화 전 1080×1920 이상(C182 §2-4 · 이 원본이 그대로 완성본이 됨)
  const fileCheck = checkCfFile(probe, opts.once ? { minWidth: 1080, minHeight: 1920 } : {});
  const lineCheck: CfCheck = { gate: 'C-1', ok: true, notes: [] };   // 대본 대조 = 제출 전 cfLineCheck(writeCfPrompt) · 엔진이 프롬프트를 돌려주지 않음
  // C-2 탈락(소리 줄 없음 · 꼴 밖 · 안 풀림) = 바로 끝(뒤 검사의 소리 뽑기 · 받아쓰기가 던져 checking 에 머물며 자리를 쥐지 않게)
  if (!fileCheck.ok) return { pass: false, checks: { gates: [lineCheck, fileCheck], lastCutSec: null, ear: [] } };
  const scenes = await cfSceneTimes(file);
  const cuts = judgeCfCuts(scenes, plan.cuts.length, probe.durationSec);
  const silences = await cfSilences(file, probe.durationSec);
  const wav = path.join(dir, 'speech.wav');
  await cfAudio(file, wav);
  const models = cfSttModels();
  if (!models) throw new CfToolError('CF_STT_OFF');
  const transcripts = await transcribeCf(wav, models);
  const speech = judgeCfSpeech({ script: plan.script.map((s) => s.line), transcripts, silences, lastCutStart: cuts.lastCutStart, names: [brief.brand, brief.product.name] });
  let frameCheck: CfCheck;
  const productFiles = productFilesOf(job.company_id, job.stage === 'final' && job.parent_id ? job.parent_id : job.id);   // 완성 = 부모 시안 폴더
  if (brief.cast) {
    // ★ C197 출연 = 장 폭 540 · 시트 N + 상품 사진 P(완성 = 부모 시안 폴더) · 컷에 기대는 판정 = 실제 장면 바뀜 시각(C-4 의 scenes)
    const frames = await cfFrames(file, dir, 540);
    const products = await Promise.all(productFiles.map(async (f) => cfAiPhoto(await fsp.readFile(f.abs), f.mime)));
    if (products.length !== brief.cast.products.length) throw new CfToolError('CF_PRODUCT_FILES');
    const ai = await judgeCastFramesAI(frames, job.company_id, { sheets: cfCastModels(brief.cast).map((m) => m.sheet), products });
    frameCheck = judgeCfCastFrames(jsonOf(ai), { frameCount: frames.length, plan, cast: brief.cast, sceneTimes: scenes, durationSec: probe.durationSec });
  } else {
    const frames = await cfFrames(file, dir);
    const product = productFiles[0] ? await cfAiPhoto(await fsp.readFile(productFiles[0].abs), productFiles[0].mime) : null;
    // ★ C195 얼굴 대조 = 그 일 의뢰의 모델 시트(완성 = 부모 brief · briefOf)
    frameCheck = judgeCfFrames(await judgeFramesAI(frames, job.company_id, { worn: cfProductMode(plan) === 'worn', sheet: cfModelOf(brief.model).sheet, product }), frames.length);
  }
  const gates: CfCheck[] = [lineCheck, fileCheck, { gate: 'C-3', ok: speech.ok, notes: speech.notes, at: speech.at }, { gate: 'C-4', ok: cuts.ok, notes: cuts.notes, at: cuts.at }, frameCheck];
  return { pass: gates.every((g) => g.ok), checks: { gates, lastCutSec: cuts.lastCutSec, ear: speech.ear } };
}

/** 정규화 + 표시 → 꼴 확인 → 저장 + 차감(한 트랜잭션 · 키 = 일 id) → saved */
async function finishCf(job: VideoJobRow, holder: string, engineFile: string, dir: string, once = false): Promise<void> {
  const probe = await probeCf(engineFile);
  // 시도마다 따로 쓴다(임대를 잃은 일꾼이 저장 · 차감된 파일을 덮지 않게) · 저장 트랜잭션이 이 시도의 경로를 기록 · 진 시도는 자기 파일만 지움
  const outName = `${job.stage === 'final' ? 'cf-1080p' : 'cf-draft'}-${crypto.randomUUID().slice(0, 8)}.mp4`;
  const outAbs = path.join(dir, outName);
  const dropMine = () => fsp.rm(outAbs, { force: true }).catch(() => undefined);
  // COMMIT 을 보낸 뒤 던짐 = 결과 모름 → 파일을 남긴다(새 연결 조회는 커밋보다 먼저 볼 수 있음) · 그 전 오류 = 이 시도 파일 지움
  // ponytail: 결과 모름인데 실제로 롤백된 드문 경우 = 일 폴더에 파일 하나 남음(시안 · 실패 일은 sweepVideoCf 가 폴더째 지움)
  let commitSent = false;
  try {
    try {
      await normalizeCfMp4({ inAbs: engineFile, outAbs, stage: job.stage, width: probe.width, height: probe.height, markFrom: (job.checks?.gates.find((g) => g.gate === 'C-4')?.at ?? []).slice(-1)[0] ?? null, once });
    } catch (e) {
      await dropMine();
      if (e instanceof CfToolError && (e.code === 'CF_FILE_TOO_LARGE' || e.code === 'CF_ASPECT')) { await fail(job, holder, e.code, e.code === 'CF_FILE_TOO_LARGE' ? VIDEO_MSG.FILE_TOO_LARGE : VIDEO_MSG.ENGINE_FAILED); return; }
      throw e;
    }
    const shape = await probeSnsVideoFile(outAbs);
    const fine = shape.container === 'mp4' && shape.fastStart && /^avc/.test(String(shape.videoCodec)) && /^mp4a/.test(String(shape.audioCodec))
      && (job.stage === 'draft' || (shape.width === 1080 && shape.height === 1920 && (shape.durationSec ?? 0) >= 14.5 && (shape.durationSec ?? 0) <= 15.5));
    const decoded = (await probeCf(outAbs)).decodedOk;
    if (!fine || !decoded) { await fail(job, holder, 'CF_FILE_SHAPE', VIDEO_MSG.ENGINE_FAILED); throw new Error(`정규화 꼴 밖 ${JSON.stringify(shape)}`); }
    const buf = await fsp.readFile(outAbs);
    const price = getCreditCost(CF_PRICE_KEY[job.stage]);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const lock = await client.query(`SELECT id FROM ai_video_jobs WHERE id = $1 AND holder = $2 AND state = 'finishing' FOR UPDATE`, [job.id, holder]);
      if (!lock.rows.length) { await client.query('ROLLBACK'); await dropMine(); return; }
      let charged = 0;
      try {
        const outcome = await settleCreditInTx(client, { companyId: job.company_id, cost: price, source: CF_PRICE_KEY[job.stage], createdBy: job.user_id, idempotencyKey: `video-cf:${job.id}` });
        charged = outcome === 'deducted' || outcome === 'duplicate' ? price : 0;
      } catch (e) {
        if (!(e instanceof InsufficientCreditError)) throw e;
        await client.query('ROLLBACK');
        await dropMine();
        await fail(job, holder, 'CF_CREDIT_SHORT', VIDEO_MSG.CREDIT_SHORT);
        return;
      }
      await client.query(
        `UPDATE ai_video_jobs SET state = 'saved', file_path = $2, file_sha256 = $3, bytes = $4, seconds = $5, credits = $6, charge_key = $7, ended_at = now(), lease_until = NULL, updated_at = now()
          WHERE id = $1`,
        [job.id, path.relative(JOB_BASE, outAbs), sha256(buf), buf.length, Math.round((shape.durationSec ?? probe.durationSec) * 100) / 100, charged, `video-cf:${job.id}`],
      );
      commitSent = true;
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  } catch (e) {
    if (!commitSent) await dropMine();
    throw e;
  }
  await fsp.rm(path.join(dir, 'frames'), { recursive: true, force: true }).catch(() => undefined);
}

/** 쓸기(B-5) — 시안 파일 = 기한 + 1일 뒤 · 실패 일 = 2일 뒤 · 마무리 파일 = 쓸지 않음
 *  C182 §2-4 = once 시안 원본은 완성 자식이 읽으므로 그 자식이 살아 있는 동안만 미룸(지우는 자리 = 여기 하나) · finalize 시안은 그대로 */
export async function sweepVideoCf(): Promise<number> {
  const r = await query(
    `SELECT j.id, j.company_id FROM ai_video_jobs j
      WHERE j.swept_at IS NULL
        AND ((j.stage = 'draft' AND j.state = 'saved' AND j.ended_at < now() - interval '${CF_DRAFT_DAYS + 1} days'
              AND NOT (COALESCE(j.submit_check->'engine'->>'mode', 'finalize') = 'once'
                       AND EXISTS (SELECT 1 FROM ai_video_jobs c WHERE c.parent_id = j.id AND c.state = ANY($1::text[]))))
          OR (j.state = 'failed' AND j.ended_at < now() - interval '2 days'))
      ORDER BY j.ended_at LIMIT 200`,
    [VIDEO_LIVE_STATES],
  );
  let n = 0;
  for (const row of r.rows) {
    const d = jobDir(String(row.company_id), String(row.id));
    if (fs.existsSync(d)) { await fsp.rm(d, { recursive: true, force: true }); n++; }
    await query(`UPDATE ai_video_jobs SET swept_at = now() WHERE id = $1`, [row.id]);
  }
  return n;
}

let ticking = false;
let lastSweep = 0;
/** 한 번 돌기 — 잡을 수 있는 줄을 차례로 한 걸음씩(한 번에 최대 8걸음) · 실패는 모아서 알림 한 번(계약 ⑥) */
export async function videoCfTick(now = new Date()): Promise<void> {
  if (ticking) return;
  ticking = true;
  const failures: PassFailure[] = [];
  let total = 0;
  const began = Date.now();
  const clock = () => new Date(now.getTime() + Date.now() - began);   // 일마다 지금 시각 — 앞 일이 쓴 시간(받기 · 검사 몇 분)이 다음 일의 기한에 섞이지 않게
  try {
    if (!(await isVideoCfReady())) return;
    for (let i = 0; i < 8; i++) {
      const job = await claimVideoJob();
      if (!job) break;
      total++;
      try {
        await stepVideoJob(job, HOLDER, clock());
        failingSince.delete(job.id);
      } catch (e: any) {
        failures.push({ companyId: job.company_id, error: `${job.stage} ${job.state} · ${String(e?.message || e).slice(0, 200)}`, key: `video-cf:${job.id}` });
        const t = clock().getTime();
        const since = failingSince.get(job.id) ?? t;
        failingSince.set(job.id, since);
        const over = t - since > CF_RETRY_GIVE_UP_MS;
        // 밖의 실패 = 1분 뒤 다시(같은 돌기에서 거듭 잡지 않음) · 30분 넘게 계속 = 차감 없이 끝(어느 걸음이든 여기 하나)
        if (over && (await fail(job, HOLDER, 'CF_RETRY_GIVE_UP', VIDEO_MSG.ENGINE_FAILED).catch(() => false))) failingSince.delete(job.id);
        else await release(job, HOLDER, 60).catch(() => undefined);
      }
    }
    const stuck = await query(`SELECT id, company_id FROM ai_video_jobs WHERE state = 'submitting' AND updated_at < now() - interval '10 minutes'`);
    for (const s of stuck.rows) failures.push({ companyId: String(s.company_id), error: '제출 10분 넘게 답 없음(같은 키로 다시 보내는 중)', key: `video-cf-submit:${s.id}` });
    if (now.getTime() - lastSweep > 3_600_000) { lastSweep = now.getTime(); await sweepVideoCf(); }
  } catch (e: any) {
    failures.push({ companyId: null, error: String(e?.message || e).slice(0, 200), key: 'video-cf-tick' });
  } finally {
    ticking = false;
    if (failures.length) {
      await alertPassFailures({ pass: 'video-cf', title: '숏츠 CF 일꾼', failures, total, action: '서버 로그 [video-cf] · ai_video_jobs 그 줄의 state · error_code 확인', now }).catch(() => undefined);
    }
  }
}

let timer: NodeJS.Timeout | null = null;
/** 15초마다(폴링 간격 · B-4) */
export function startVideoCfWorker(): void {
  if (timer) return;
  timer = setInterval(() => { videoCfTick().catch((e) => console.error('[video-cf] 일꾼', e?.message || e)); }, 15_000);
  timer.unref?.();
}
