/**
 * video-cf.ts — 숏츠 CF 화면 · 영상 스튜디오(★ C182)가 같이 쓰는 꼴 · 재생 파일 · SNS 옮기기 한 곳.
 *   서버 응답 꼴 = routes/video-cf.ts(/quote · /jobs · /jobs/:id) 그대로 · 판정은 서버 하나 · 화면은 그리기만.
 */
import { useEffect, useState } from 'react';
import { studioBlob, studioPost } from './studio-api';
import { attachToSnsDraft, snsDraftKey } from '../utils/sns-draft';

/** ★ C197 출연(사람 2명 이상 또는 상품 2개 이상일 때만) · people 순서 = 주황 번호 = 단체 컷 왼쪽부터 · products 순서 = 사진 순서 · owner null = 다 함께 컷에 놓임 */
export type CfPairKind = 'wear' | 'hold';
export type CfCast = { people: Array<{ model: string; call: string }>; products: Array<{ owner: number | null; kind: CfPairKind }> };
/** ★ C214 상품 CF 소리 = 나레이션 목소리(null = 없음) · 음악(auto = AI 가 어울리게 · 내 음원 한 곡) · now · first = 서버가 적음(지금 깔린 음악 · 처음 음악) */
export type CfMusic = 'auto' | 'none' | { audioJobId: string; take: number };
export type CfTrackView = { title: string; song: boolean };
export type CfSound = { voice: string | null; music: CfMusic; now?: CfTrackView | null; first?: CfTrackView | null };
export type CfBrief = {
  /** ★ C214 product = 상품만 나오는 CF(사람 없음 · 모델 · 출연 · 예시 · 업종 칸 없음 · sound 필수) */
  format?: 'product'; sound?: CfSound;
  /** ★ C224 상품 CF 연출 · move = 재료가 움직이는 CF · 없음 = 차분한 CF */
  look?: 'move';
  /** 서버가 적는 칸(사진마다 읽은 로고 · 다시 만들기에서 로고 사진 칸을 열지 정함 · 요청에 실려도 서버가 버림) */
  marks?: Array<CfLogoRead | null>;
  brand: string; industry?: string; product: { name: string; use: string }; event: { what: string; benefit: string; period: string };
  message: string; tone: string; place: string; recipeId?: string;
  /** ★ C195 진행자 모델 id(없음 = 기본 Ms.한줄) · 출연이면 칸 없음 */
  model?: string;
  cast?: CfCast;
};
export type CfCut = { t0: number; t1: number; shot: string; pov: string; action: string; left: string; right: string; product: string; speaks: number | null; who?: number[] };
export type CfPlan = { format?: 'product'; concept: string; script: Array<{ line: string; cut: number; by?: number }>; cuts: CfCut[]; outfit: string; place: string; notNumbers: Array<{ line: number; word: string }>; castKey?: string;
  /** ★ C210 사람마다 입을 옷(people 순서 · on = 그 사람이 입는 상품 종류 · 없음 = 옛 출연 대본 = 고정 의상) */
  outfits?: Array<{ on: string | null; text: string }> };
export type CfFlag = { field: string; code: string; message: string; lock: boolean; notNumber?: { line: number; word: string } };
export type CfGate = { gate: string; ok: boolean; notes: string[]; at: number[] };
export type CfJob = {
  id: string; stage: 'draft' | 'final'; parentId?: string | null; state: string; step: string; brief: CfBrief | null; plan: CfPlan | null;
  checks: { gates: CfGate[]; lastCutSec: number | null; ear: string[] } | null; credits: number; sha256: string | null;
  hasFile: boolean; rejectedFile: boolean; error: { code: string | null; message: string | null } | null; createdAt: string; draftExpiresAt: string | null;
  finalNote: string | null;   // ★ C182 §2-4 완성 확인 글(시안만 · 엔진 갈래마다 서버가 씀)
  /** ★ C214 갈래 · 이름(완성 = 부모 초안의 상품) · 영상 속 로고 장 · 소리(can = 지금 음악을 바꿀 수 있음) */
  format?: 'product' | null; title?: string;
  marks?: CfMarkRow[];
  sound?: { voice: string | null; now: CfTrackView | null; first: CfTrackView | null; can: boolean } | null;
  cast?: boolean;   // ★ C197 출연 시안(서버 isCastDraft 하나가 정함 · 귀 확인에 「누가 무슨 말 · 짝」)
};
/** ★ C214 영상 속 로고(상품마다 · 그림 = /jobs/:id/mark/p<상품>-<장> · ref = 올린 사진의 로고) · flicker = 다시 보니 맞음 · unclear = 읽기 어려움 */
export type CfMarkRow = { product: number; shots: Array<{ n: number; at: number; result: 'ok' | 'wrong' | 'flicker' | 'unclear' }> };
/** ★ C182 업종 예시 = 레시피 CT(서버 utils/video-cf-recipes.ts) 중 화면 몫 */
export type CfRecipe = {
  id: string; industry: string; needsPhoto: boolean;
  labels: { brand: string; kind: string; item: string; product: string; say: string; benefit: string; period: string };
  /** lines = 그 예시가 말하는 줄(한 사람 = 세 줄 · ★ C197 여러 명 예시 = 네 줄) */
  sample: { url: string; lines: string[]; /** ★ C224 그 예시에 나온 모델(없음 = 기본 모델) */ model?: string };
  cuts: Array<{ t0: number; t1: number; shot: string; speaks: number | null }>;
  /** ★ C197 여러 명 예시(있으면 사람 min 명 이상 · 없으면 한 사람 예시) */
  cast?: { min: number };
};
/** ★ C224 보기만 하는 예시(서버 utils/video-cf-shows.ts) · product = 상품만 나오는 CF · cast = 여럿이 나오는 CF(people = 왼쪽부터 · 부르는 말) */
export type CfShow = { id: string; kind: 'product' | 'cast'; industry: string; labels: { brand: string; kind: string; item: string }; url: string; poster: string; lines: Array<{ at: number; text: string }>; people?: CfCast['people'] };
/** ★ C195 모델 카드(서버 utils/video-cf-models.ts cfModelCards · 공개 칸만) */
export type CfModelCard = { id: string; name: string; tag: string; band: string; minor: boolean; fits: string[]; note: string; isDefault: boolean; v: string };
/** ★ C197 출연 표(서버 video-cf-cast.ts cfCastForm · 한도 · 부르는 말 · 모델마다 기본 차례 · 사진 종류 이름 · 컷 제품 자리 이름) */
export type CfCastForm = {
  limits: { people: { min: number; max: number }; products: number; perPerson: { wear: number; hold: number }; soloProducts: number };
  calls: Record<string, { ko: string; adult: boolean; couple: boolean; sex: 'm' | 'f' }>;
  callOrder: Record<string, { family: string[]; adults: string[] }>;
  kinds: Record<string, { ko: string; wear: boolean }>;
  spotLabel: string;
};
export type CfQuote = {
  ready: boolean; prices: { draft: number; final: number }; brand: string;
  /** 우리 회사 최근 초안이 실제로 걸린 시간(분) · 없음 = 기록 없음 · 옛 서버 */
  draftMinutes?: number | null;
  form: {
    industries: Record<string, string>; briefLimits: Record<string, number>; planLimits: Record<string, number>;
    models?: CfModelCard[]; modelBands?: Record<string, string>;
    /** ★ C197 없음 = 옛 서버(출연 칸 숨김) */
    cast?: CfCastForm;
  };
  recipes: CfRecipe[];
  /** ★ C224(없음 = 옛 서버 = 예시 줄 숨김) */
  shows?: CfShow[];
  /** ★ C214 상품 CF(없음 = 옛 서버 = 입구 숨김) */
  product?: { ready: boolean; cuts: Array<{ t0: number; t1: number; max: number; ko: string }>; /** ★ C224 움직이는 연출의 장면 글(없음 = 옛 서버 = 연출 칸 숨김) */ move?: string[]; voices: Array<{ id: string; ko: string }> };
};

/** 초안 걸리는 시간 말 = 우리 회사 초안이 실제로 걸린 시간 · 기록 없음 = 1228 서버 실측(5분 · 11분) */
export const cfDraftWait = (minutes?: number | null) => (minutes ? `보통 ${minutes}분쯤` : '10분 안팎');
/** 맡긴 뒤 지난 시간(분 · 1분 안 = 방금) */
export const cfElapsed = (createdAt: string, now = Date.now()) => { const m = Math.floor((now - new Date(createdAt).getTime()) / 60_000); return m >= 1 ? `지금 ${m}분째` : '방금 시작했어요'; };

// ── ★ C197 출연(여러 모델 × 여러 상품) · 판정 진실 = 서버(readCfCast · 사진 문) · 화면은 표를 읽어 그리기만 ──

/** 대사 줄 수 낱말(대본 · 예시 줄 수로 적음 · 「세 줄」 고정 글 0) */
export const cfLineWord = (n: number) => ({ 1: '한', 2: '두', 3: '세', 4: '네', 5: '다섯' } as Record<number, string>)[n] ?? String(n);
/** 출연인가(사람 2명 이상 또는 사진 2장 이상 · 서버 readCfBrief 와 같은 규칙) */
export const cfIsCast = (people: number, photos: number) => people >= 2 || photos >= 2;
/** 모델마다 고를 수 있는 부르는 말(가족 = 미성년이 있는 출연 · 아니면 성인 차례 + 같은 성별 커플 낱말) */
export function cfCallOptions(form: CfCastForm, modelId: string, family: boolean): string[] {
  const o = form.callOrder[modelId];
  if (!o) return [];
  if (family) return o.family;
  const sex = form.calls[o.adults[0]]?.sex;
  const couple = Object.entries(form.calls).filter(([, c]) => c.couple && c.sex === sex).map(([k]) => k);
  return [...o.adults, ...couple.filter((k) => !o.adults.includes(k))];
}
/**
 * 사람마다 부르는 말 = 사람이 고른 낱말(그 사람이 고를 수 있고 앞에서 안 쓴 것) 먼저 · 나머지 = 서버 cfDefaultCalls 와 같은 차례에서 안 쓴 첫 낱말
 * (겹침 · 표 밖의 진실 = 서버 readCfCast · 화면은 겹치지 않게 채워 보낼 뿐)
 */
export function cfResolveCalls(form: CfCastForm, people: string[], family: boolean, chosen: Record<string, string>): string[] {
  const used = new Set<string>();
  const mine = people.map((id) => {
    const k = chosen[id];
    if (!k || used.has(k) || !cfCallOptions(form, id, family).includes(k)) return '';
    used.add(k);
    return k;
  });
  return mine.map((k, i) => {
    if (k) return k;
    const order = family ? form.callOrder[people[i]]?.family ?? [] : form.callOrder[people[i]]?.adults ?? [];
    const d = order.find((c) => !used.has(c)) ?? order[0] ?? '';
    used.add(d);
    return d;
  });
}
/** 사진 읽기 답(서버 /photos/read · 사진마다 쓸 수 없는 까닭 block · 짝 pairs · 같은 상품 · 비슷함 · 한 칸에 같은 종류 둘 flags) · ★ C210 slots = fixed 는 사진이 놓인 칸 · kind 없음 = 사진 종류가 정함 */
export type CfPhotoAnswer = { tempId: string; kind: string | null; wear: boolean | null; block: { code: string; message: string } | null };
export type CfPairOut = { tempId: string; owner: number | null; kind: CfPairKind; auto: boolean };
export type CfPhotoFlag = { code: string; message: string; tempIds: string[] };
export async function cfReadPhotos(tempIds: string[], people: string[], fixed: Array<{ tempId: string; model: string | null; kind?: CfPairKind }>):
  Promise<{ ok: true; photos: CfPhotoAnswer[]; pairs: CfPairOut[]; flags: CfPhotoFlag[] } | { ok: false; message: string }> {
  const r = await studioPost('/api/video-cf/photos/read', { productTempIds: tempIds, people, fixed, slots: true });
  if (!r.ok) return { ok: false, message: r.data?.error || '사진을 읽지 못했어요. 다시 올려 주세요.' };
  return { ok: true, photos: r.data.photos ?? [], pairs: r.data.pairs ?? [], flags: r.data.flags ?? [] };
}
/** 다시 만들기 사진 되살리기(서버 /jobs/:id/reuse · 410 = 사진 보관 기간 지남 + brief · photosUnknown = 사진을 썼다면 다시 올림) */
export async function cfReuseJob(jobId: string): Promise<{ ok: true; photos: Array<{ tempId: string }>; logo: string; brief: CfBrief | null; note: string } | { ok: false; brief: CfBrief | null; message: string }> {
  const r = await studioPost(`/api/video-cf/jobs/${jobId}/reuse`, {});
  if (!r.ok) return { ok: false, brief: (r.data?.brief as CfBrief) ?? null, message: r.data?.error || '사진을 되살리지 못했어요.' };
  return { ok: true, photos: r.data.photos ?? [], logo: r.data.logo?.tempId ?? '', brief: (r.data.brief as CfBrief) ?? null, note: r.data.photosUnknown ? '사진을 썼다면 다시 올려 주세요' : '' };
}
/** ★ C214 올린 사진 → 영상에 쓸 사진(쇼핑몰 캡처 = 상품만 남김 · changed) + 읽은 로고(sharp 거짓 = 작게 찍힘) · 실패 = null(올린 사진 그대로 씀) */
export type CfLogoRead = { sharp: boolean; side: string };
export async function cfPreparePhoto(tempId: string): Promise<{ tempId: string; changed: boolean; logo: CfLogoRead | null } | null> {
  const r = await studioPost('/api/video-cf/photos/prepare', { productTempId: tempId });
  return r.ok && r.data.tempId ? { tempId: String(r.data.tempId), changed: r.data.changed === true, logo: r.data.logo ?? null } : null;
}
/** 되살린 임시 사진 미리보기(인증 붙여 받아 화면 안 주소 · 못 받으면 빈 글) */
export async function cfTempPreview(tempId: string): Promise<string> {
  const b = await studioBlob(`/api/image-studio/temp/${tempId}`);
  return b ? URL.createObjectURL(b) : '';
}
/** 모델 얼굴 그림 주소(card = 가슴 위 · view = 두 칸 전체 · v = 그림 해시 앞 8자 = 캐시 열쇠) */
export const cfModelImg = (m: Pick<CfModelCard, 'id' | 'v'>, kind: 'card' | 'view') => `/api/video-cf/models/${m.id}/${kind}?v=${m.v}`;
/** 의뢰의 모델 카드(id 없음 = 기본 카드 · 목록에 없는 id = null = 그 모델을 지금 쓸 수 없음 · 기본으로 바꿔 끼우지 않는다 · Codex 구현 1R #1) */
export const cfModelCardOf = (models: CfModelCard[] | undefined, id: string | undefined): CfModelCard | null =>
  (id ? models?.find((m) => m.id === id) : models?.find((m) => m.isDefault)) ?? null;
export const CF_MODEL_GONE = '고른 모델을 지금 쓸 수 없어요.';
/** 모델 이름 + 조사(받침에 맞춤 · 로 = ㄹ 받침도 「로」 · 한글이 아닌 끝 = 받침 없음) — 「세라로 만들기」 · 「지안이 말해요」 · 「도윤이에요」 */
export function cfNameJosa(name: string, josa: '로' | '가' | '예요'): string {
  const c = name.charCodeAt(name.length - 1) - 0xac00;
  const jong = c >= 0 && c <= 11171 ? c % 28 : 0;
  if (josa === '로') return `${name}${jong === 0 || jong === 8 ? '로' : '으로'}`;
  if (josa === '예요') return `${name}${jong === 0 ? '예요' : '이에요'}`;
  return `${name}${jong === 0 ? '가' : '이'}`;
}
/** 미성년 × 피부과 장면(서버 readCfBrief 판정을 화면이 미리 알림 · 서버가 진실) */
export const CF_MINOR_CLINIC = '피부과 영상에는 10대 · 어린이 모델을 쓸 수 없어요.';
/** ★ C210 어른 없는 출연 × 혜택 · 기간(서버 readCfCast 와 같은 글 · 진실 = 서버) */
export const CF_KIDS_PROMO = '어른 모델이 없으면 혜택 · 기간을 말할 수 없어요.';
export const cfMinorClinic = (m: CfModelCard | null, industry: string | undefined, recipe: { industry: string } | null | undefined) =>
  !!m?.minor && (industry === 'clinic' || recipe?.industry === 'clinic');

/** ★ C210 대본 · 판정에 함께 보내는 상품 사진(출연 · ★ C214 상품 CF · 0장 = 빈 배열 = 사람마다 옷을 정하는 길) · 한 명 의뢰 = 칸 없음(지금 요청 그대로) */
export const cfCastPhotos = (brief: CfBrief, tempIds: string[]) => (brief.cast || brief.format === 'product' ? { productTempIds: tempIds } : {});

/** 아직 끝나지 않은 일 상태(서버 VIDEO_LIVE_STATES 와 같은 값) */
export const CF_LIVE = ['queued', 'submitting', 'submitted', 'checking', 'finishing'];
export const isCfLive = (j: { state: string } | null | undefined) => !!j && CF_LIVE.includes(j.state);
export const CF_GATE_LABEL: Record<string, string> = { 'C-1': '대본', 'C-2': '파일 꼴', 'C-3': '대사 소리', 'C-4': '컷 길이', 'C-5': '화면', 'C-6': '로고' };

/**
 * ★ C214 재생 파일 + 귀 확인 한 곳(영상 스튜디오 · 직접 쓰기 화면 · 설계 §7) — 받은 파일은 그 지문(sha256)과 한 짝.
 *   url = 인증 붙여 받은 화면 안 주소(일 · 지문이 바뀌면 앞 주소 해제 · 새로 받음)
 *   heardSha = 확인한 파일의 지문(그 파일이 지금 화면에 있을 때만 값 · 음악을 바꿔 파일이 바뀌면 저절로 빈 값) = 완성 요청의 draftSha
 */
export function useCfListen(job: CfJob | null) {
  const [file, setFile] = useState<{ key: string; url: string } | null>(null);
  const [okKey, setOkKey] = useState('');
  const id = job?.id ?? '';
  const sha = job?.sha256 ?? '';
  const key = job && (job.hasFile || job.rejectedFile) ? `${id}|${sha}` : '';
  useEffect(() => {
    if (!key) return;
    let alive = true;
    let url = '';
    void studioBlob(`/api/video-cf/jobs/${id}/file`).then((b) => {
      if (!b || !alive) return;
      url = URL.createObjectURL(b);
      setFile({ key, url });
    });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); setFile(null); };
  }, [key]);   // key = id · sha
  const url = key && file?.key === key ? file.url : null;
  return { url, heardSha: url && okKey === key ? sha : '', setHeard: (on: boolean) => setOkKey(on && url ? key : '') };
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
