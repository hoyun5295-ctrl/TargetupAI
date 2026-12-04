/**
 * CopyReview — 기능3 문안 검수 판(★ 2026-12-04 C177 · 설계서 docs/2026-12-04-c177-copy-review-feature3-design.md §3-4 · 뿌리 R122)
 *
 * 보이는 글 그대로 검수하고 그 글의 결과만 그린다(utils/copy-review.ts reviewOf 한 곳).
 *   seed = 서버가 이미 검수한 결과(검수한 글이 지금 글과 같을 때만 쓴다 · 호출 0)
 *   그 밖 = 글이 멈추고 0.7초 뒤 /api/ai-line/review(차감 0 · 같은 글 = 서버 캐시) · 늦게 온 옛 글 결과는 그리지 않는다.
 *   자동마케팅에서 사람이 쓴 글 = request(카드 편집 · 미리보기 창 직접 쓴 문안 서버 문) · 종류는 서버가 나가는 문안 확정 함수로 정한다(channel null).
 * 그리는 칸 = 상태(통과 · 검토 필요 · 발송 차단 권장) · 위험도 · 발견된 문제 · 수정 제안.
 * ⛔ 모델명 0 · native dialog 0.
 */
import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { aiLineApi, type AiLineChannel } from '../../utils/ai-line';
import { reviewOf, reviewTone, reviewFailNote, COPY_REVIEW_MIN, type CopyReview } from '../../utils/copy-review';

export interface CopyReviewInput {
  /** 보이는 글(보낼 본문 그대로 · (광고) · 080 은 시스템이 붙인다) */
  text: string;
  /** 문자 종류 · null = 서버가 정한다(request 와 함께 · 자동마케팅에서 사람이 쓴 글 = 나가는 문안 확정 함수가 정한 종류 · C177 구현 1R #1) */
  channel: AiLineChannel | null;
  isAd: boolean;
  /** 서버가 이미 검수한 결과(검수한 글이 text 와 같을 때만 쓴다) */
  seed?: CopyReview | null;
  /** false = 새로 부르지 않는다(seed 가 맞으면 그것만 그림) */
  enabled?: boolean;
  /** 검수 요청을 그 화면의 서버 문으로 바꾼다(key 가 바뀌면 다시 부른다) · 없으면 /api/ai-line/review */
  request?: { key: string; run: (text: string) => Promise<CopyReview> };
}

export interface CopyReviewState {
  review: CopyReview | null;
  loading: boolean;
  failed: boolean;
  /** 다시 검수해도 같은 답인 실패(4xx · 만료 · 요금제 · 길이)의 서버 안내 · null = 일시 실패(다시 검수) */
  failNote: string | null;
  /** 검수할 만한 글인가(5자 이상) */
  ready: boolean;
  retry: () => void;
}

const WAIT_MS = 700;

/** 자동마케팅 화면의 서버 검수 문(카드 편집 · 미리보기 창 직접 쓴 문안) 부르기 — 실패 = 서버 상태 · 안내를 실어 던짐(5xx · 망 = 다시 검수 · 4xx = 안내만) */
export async function postCopyReview(path: string, payload: Record<string, unknown>): Promise<CopyReview> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` },
    body: JSON.stringify(payload),
  });
  const d = await res.json().catch(() => null);
  if (!res.ok || !d?.success || !d.review) throw Object.assign(new Error(String(d?.error || '')), { status: res.status, code: d?.code });
  return d.review as CopyReview;
}

export function useCopyReview({ text, channel, isAd, seed, enabled = true, request }: CopyReviewInput): CopyReviewState {
  const [got, setGot] = useState<CopyReview | null>(null);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [failNote, setFailNote] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const key = { text, channel: channel ?? '', isAd };
  const seeded = channel ? reviewOf(key, seed) : null;
  const ready = text.trim().length >= COPY_REVIEW_MIN;
  const need = enabled && ready && !seeded && (channel != null || !!request);
  useEffect(() => {
    // 글 · 종류 · 광고가 바뀌면 받아 둔 결과를 버린다(다른 조건의 결과를 그리지 않는다)
    setGot(null);
    setFailNote(null);
    if (!need) { setPhase('idle'); return; }
    let alive = true;
    setPhase('loading');
    const t = setTimeout(() => {
      (request ? request.run(text) : aiLineApi.review({ body: text, channel: channel as AiLineChannel, isAd }).then((r) => r.review))
        .then((r) => { if (alive) { setGot(r); setPhase('idle'); } })
        .catch((err) => { if (alive) { setFailNote(reviewFailNote(err)); setPhase('failed'); } });   // 4xx = 안내만 · 5xx · 망 = 다시 검수(구현 2R #2)
    }, WAIT_MS);
    return () => { alive = false; clearTimeout(t); };
  }, [text, channel, isAd, need, nonce, request?.key]);
  return {
    // 종류를 서버가 정했으면(channel null) 그 결과의 종류가 이 글의 나가는 종류 — 같은 글 · 광고 · 판정 마침만 그린다
    review: seeded ?? reviewOf(channel ? key : { ...key, channel: got?.channel ?? '' }, got),
    loading: phase === 'loading',
    failed: phase === 'failed',
    failNote,
    ready,
    retry: () => setNonce((n) => n + 1),
  };
}

const RISK_WORD: Record<CopyReview['riskLevel'], string> = { low: '낮음', medium: '보통', high: '높음' };
const TONE = {
  pass: { word: '통과', box: 'border-emerald-200 bg-emerald-50/70', head: 'text-emerald-800', Icon: ShieldCheck, icon: 'text-emerald-600' },
  warn: { word: '검토 필요', box: 'border-amber-200 bg-amber-50/70', head: 'text-amber-900', Icon: AlertTriangle, icon: 'text-amber-600' },
  block: { word: '발송 차단 권장', box: 'border-rose-200 bg-rose-50/70', head: 'text-rose-800', Icon: ShieldAlert, icon: 'text-rose-600' },
} as const;

/** 검수 판(상태 · 위험도 · 발견된 문제 · 수정 제안) — 그릴 것이 없으면 아무것도 그리지 않는다 */
export function CopyReviewView({ state, className = '' }: { state: CopyReviewState; className?: string }) {
  const { review, loading, failed, failNote, ready, retry } = state;
  if (!ready || (!review && !loading && !failed)) return null;
  const tone = review ? TONE[reviewTone(review)] : null;
  const Icon = tone?.Icon ?? ShieldCheck;
  return (
    <section aria-label="문안 검수" aria-live="polite" className={`rounded-xl border px-3.5 py-3 ${tone ? tone.box : 'border-slate-200 bg-slate-50'} ${className}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
        {loading && !review
          ? <Loader2 className="h-4 w-4 animate-spin text-slate-500" aria-hidden />
          : <Icon className={`h-4 w-4 ${tone ? tone.icon : 'text-slate-400'}`} aria-hidden />}
        <span className="font-semibold text-slate-600">문안 검수</span>
        {review && tone ? (
          <>
            <span className={`font-bold ${tone.head}`}>{tone.word}</span>
            <span className="text-slate-500">위험도 {RISK_WORD[review.riskLevel] ?? review.riskLevel}</span>
          </>
        ) : loading ? <span className="text-slate-500">검수하는 중</span> : null}
      </div>
      {review && review.warnings.length > 0 && (
        <div className="mt-2">
          <p className="text-[11.5px] font-semibold text-slate-600">발견된 문제</p>
          <ul className="mt-0.5 space-y-0.5 text-[12.5px] leading-relaxed text-slate-800">
            {review.warnings.map((w, i) => <li key={i} className="flex gap-1.5"><span aria-hidden className="text-slate-400">·</span><span className="break-keep">{w}</span></li>)}
          </ul>
        </div>
      )}
      {review && review.suggestions.length > 0 && (
        <div className="mt-2">
          <p className="text-[11.5px] font-semibold text-slate-600">수정 제안</p>
          <ul className="mt-0.5 space-y-0.5 text-[12.5px] leading-relaxed text-slate-800">
            {review.suggestions.map((s, i) => <li key={i} className="flex gap-1.5"><span aria-hidden className="text-slate-400">→</span><span className="break-keep">{s}</span></li>)}
          </ul>
        </div>
      )}
      {failed && (failNote
        ? <p className="mt-1.5 text-[12px] text-rose-700">{failNote}</p>
        : (
          <p className="mt-1.5 text-[12px] text-rose-700">
            검수 결과를 받지 못했어요. <button type="button" onClick={retry} className="font-semibold underline">다시 검수</button>
          </p>
        ))}
    </section>
  );
}

/** 훅 + 판 · lazy = 처음엔 「문안 검수 보기」 단추(누른 것만 검수 · 문자가 여러 통인 화면) */
export function CopyReviewBox({ lazy = false, className, ...input }: CopyReviewInput & { lazy?: boolean; className?: string }) {
  const [on, setOn] = useState(!lazy);
  const state = useCopyReview({ ...input, enabled: on && input.enabled !== false });
  if (!on) {
    return state.ready ? (
      <button type="button" onClick={() => setOn(true)}
        className={`h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-[12px] font-semibold text-slate-700 inline-flex items-center gap-1 hover:bg-slate-50 ${className ?? ''}`}>
        <ShieldCheck className="h-3.5 w-3.5 text-slate-500" aria-hidden />문안 검수 보기
      </button>
    ) : null;
  }
  return <CopyReviewView state={state} className={className} />;
}
