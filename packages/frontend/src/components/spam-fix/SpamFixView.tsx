/**
 * SpamFixView — 스팸 문안 고치기의 진행 · 주소 물음 · 결과 부품 (★ 2026-12-22 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §2)
 *
 * 쓰는 곳 둘 = 화면 /spam-fix · 스팸 검사 창(SpamBlockHintCard). 일감 읽기(3초) = useFixRun 한 곳.
 *   끝 문장은 서버가 만든다(fixEndText) · 고친 글 = 서버가 준 글자 그대로 복사한다.
 *   ★ 2026-12-27 새 순서 = 글 전체를 새로 쓴다 → 결과는 넣은 글과 나란히(줄마다 견주지 않는다) · 시험 문자는 쓴 수와 상한을 함께.
 * ⛔ 혜택 · 주소를 「빼라」고 하지 않는다. 주소 바꾸기는 고객이 고를 때만.
 * ⛔ 모델명 0 · 색 = 흰 바탕 · 검정 · 주황 하나.
 */
import { useCallback, useEffect, useReducer, useState, type ReactNode } from 'react';
import { Check, Copy, Loader2 } from 'lucide-react';
import { studioFetch, studioPost } from '../../lib/studio-api';
import { useResultOf } from '../../hooks/useResultOf';
import { useToast } from '../ToastProvider';

export interface FixRunView {
  id: string; owner: 'card' | 'check'; status: 'running' | 'asking' | 'done'; /** 끝났으면 null */ phase: 'source' | 'write' | 'try' | 'rest' | null; waiting: number; /** 이 글에 보낸 시험 문자 수 · 상한 */ sent: number; max: number; /** 이 글에 낸 크레딧 */ charged: number; /** 보관한 결과를 여는 값(그 밖 = null) */ due: number | null; callback: string; isAd: boolean;
  /** 원문을 막은 통신사 */
  blocked: string[];
  source: { subject: string; body: string };
  /** 찾은 글이 짧게 줄인 글이면 = 글자 수(넣은 글 → 찾은 글) · 빠진 내용 — 보관한 결과에도 온다 */
  short: { from: number; to: number; gone: string } | null;
  ask: { urls: string[] } | null;
  end: { kind: string; text: string; body: string | null; subject: string | null; carriers: string[]; retry: boolean } | null;
}

/** 일감 하나를 끝날 때까지 읽는다 — 앞 읽기가 끝난 뒤 3초(답이 뒤섞이지 않는다) · again = 지금 바로 다시 */
export function useFixRun(id: string | null): { run: FixRunView | null; gone: string | null; again: () => void } {
  const [run, keepRun] = useResultOf<FixRunView>(id);
  const [gone, keepGone] = useResultOf<string>(id);
  const [turn, again] = useReducer((n: number) => n + 1, 0);
  const live = !!id && !gone && (run?.status !== 'done' || run.end?.kind === 'unpaid');   // 보관한 결과 = 여는 값이 바뀔 수 있어 계속 읽는다(다른 창에서 같은 글을 먼저 냄)
  useEffect(() => {
    if (!id || !live) return undefined;
    let on = true;
    let timer = 0;
    const read = async () => {
      const r = await studioFetch(`/api/spam-fix/runs/${id}`, {}, 20_000);
      if (!on) return;
      if (r.ok) keepRun([id], r.data.run); else if (r.status === 404) keepGone([id], r.data.error || '고친 기록을 찾을 수 없어요.');
      timer = window.setTimeout(() => void read(), 3000);
    };
    void read();
    return () => { on = false; window.clearTimeout(timer); };
    // keep* 은 상태 세터라 바뀌어도 다시 읽을 일이 아니다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, live, turn]);
  return { run, gone, again };
}

const BTN = 'min-h-[40px] px-4 py-2 rounded-[10px] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 text-center disabled:opacity-60 disabled:cursor-not-allowed';
export const FIX_PRIMARY = `${BTN} bg-amber-500 hover:bg-amber-600 text-black`;
export const FIX_GHOST = `${BTN} border border-stone-300 bg-white hover:bg-stone-50 text-stone-800`;

const PHASES = [['source', '넣은 글 보내 보기'], ['write', '같은 내용으로 새로 쓰기'], ['try', '막힌 통신사에 보내기'], ['rest', '나머지 통신사 확인']] as const;

function Progress({ run }: { run: FixRunView }) {
  const at = PHASES.findIndex(([k]) => k === run.phase);
  return (
    <>
      <ol className="flex flex-col gap-2" aria-live="polite">
        {PHASES.map(([key, label], i) => {
          const now = i === at && run.status === 'running';
          return (
            <li key={key} className="flex items-center gap-2.5 min-h-6">
              <span className={`w-6 h-6 rounded-full grid place-items-center shrink-0 text-[11.5px] font-bold ${i < at ? 'bg-stone-900 text-white' : i === at ? 'bg-amber-100 text-amber-800' : 'bg-stone-100 text-stone-500'}`}>
                {i < at ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : now ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : i + 1}
              </span>
              <span className={`text-[13.5px] ${i === at ? 'font-bold text-stone-900' : i < at ? 'text-stone-700' : 'text-stone-500'}`}>{label}</span>
              {now && run.waiting > 0 && <span className="text-[12px] text-stone-500">앞에 {run.waiting}건 있어요</span>}
            </li>
          );
        })}
      </ol>
      {run.blocked.length > 0 && <p className="mt-3 text-[12.5px] text-stone-600 leading-relaxed">넣은 글은 <b className="text-stone-900">{run.blocked.join(', ')}</b>에서 막혔어요.</p>}
    </>
  );
}

const useCopy = () => {
  const toast = useToast();
  return (text: string, done: string) => { navigator.clipboard.writeText(text).then(() => toast.success(done), () => toast.error('복사하지 못했어요. 글을 직접 골라 복사해 주세요.')); };
};
const SHEET = 'rounded-2xl border border-stone-200 px-4 py-3.5 text-[13.5px] leading-[1.7] whitespace-pre-wrap [overflow-wrap:anywhere]';

function Sheet({ subject, body, quiet }: { subject: string | null; body: string; quiet?: boolean }) {
  return (
    <div className={`${SHEET} ${quiet ? 'bg-stone-50 text-stone-600' : 'bg-white text-stone-800'}`}>
      {subject && <b className={`block pb-2 mb-2 border-b border-stone-200 ${quiet ? 'text-stone-700' : 'text-stone-900'}`}>{subject}</b>}
      {body}
    </div>
  );
}

/** 짧게 줄인 글로 찾았다 — 무엇이 달라졌는지 먼저 알린다 */
function Shorter({ short }: { short: NonNullable<FixRunView['short']> }) {
  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-3 text-[13px] text-stone-900 leading-relaxed">
      <p>글자 수가 <b className="tabular-nums">{short.from.toLocaleString()}자</b>에서 <b className="tabular-nums">{short.to.toLocaleString()}자</b>로 줄었어요.</p>
      {short.gone && <p className="mt-1 [overflow-wrap:anywhere]">빠진 내용: {short.gone}</p>}
    </div>
  );
}

function Result({ run, quietCopy, children }: { run: FixRunView; quietCopy?: boolean; children?: ReactNode }) {
  const copy = useCopy();
  const end = run.end!;
  if (end.body === null) return <><p className="text-[14px] font-bold text-stone-900 leading-relaxed">{end.text}</p>{run.short && <Shorter short={run.short} />}{children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}</>;
  // 넣은 글과 나란히 = 화면에서만(검사 창은 작성 칸에 넣은 글이 그대로 보인다)
  const both = end.kind === 'found' && !quietCopy;
  return (
    <>
      <p className="text-[15px] font-extrabold text-stone-900 leading-snug">{end.text}</p>
      {end.kind === 'found' && <p className="mt-1 text-[12.5px] text-stone-600 leading-relaxed">{end.carriers.join(' · ')}에 모두 도착했어요. {run.short ? '넣은 글보다 짧게 줄인' : '같은 내용을 다르게 쓴'} 글이니 보내기 전에 한 번 읽어 봐 주세요.</p>}
      {run.short && <Shorter short={run.short} />}
      <div className={both ? 'mt-3 grid grid-cols-1 xl:grid-cols-2 gap-3 items-start' : 'mt-3'}>
        <div className="min-w-0">
          {both && <b className="block mb-1.5 text-[12.5px] text-stone-900">도착한 글</b>}
          <Sheet subject={end.subject} body={end.body} />
        </div>
        {both && <div className="min-w-0"><b className="block mb-1.5 text-[12.5px] text-stone-700">넣은 글</b><Sheet subject={run.source.subject} body={run.source.body} quiet /></div>}
      </div>
      <div className="mt-3.5 flex flex-wrap gap-2">
        <button type="button" onClick={() => copy(end.body!, '고친 글을 복사했어요.')} className={quietCopy ? FIX_GHOST : `${FIX_PRIMARY} min-w-[120px]`}><Copy className="w-4 h-4" />복사</button>
        {end.subject && <button type="button" onClick={() => copy(end.subject!, '제목을 복사했어요.')} className={FIX_GHOST}>제목 복사</button>}
        {children}
      </div>
    </>
  );
}

/**
 * 일감 하나를 그린다 — 진행(그만하기) · 주소 물음 · 결과.
 *   actions = 끝난 뒤 덧붙일 단추(화면 = 다른 글 고치기 · 검사 창 = 작성 칸에 넣기) · quietCopy = 덧붙인 단추가 으뜸이라 [복사]는 테두리만.
 */
export default function SpamFixView({ run, again, actions, quietCopy }: { run: FixRunView; again: () => void; actions?: ReactNode; quietCopy?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const post = useCallback(async (path: string, body: unknown, key: string) => {
    setBusy(key);
    const r = await studioPost(`/api/spam-fix/runs/${run.id}/${path}`, body);
    setBusy('');
    if (!r.ok) toast.error(r.data.error || '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    again();
  }, [run.id, again, toast]);
  const spin = (key: string) => busy === key && <Loader2 className="w-3.5 h-3.5 animate-spin" />;

  if (run.end) {
    const held = run.end.kind === 'unpaid';
    const paid = run.owner !== 'card' || held ? (run.short && run.due ? '열지 않으면 크레딧은 들지 않아요.' : '') : run.charged ? `${run.charged}크레딧을 썼어요.` : '크레딧은 들지 않았어요.';
    return (
      <div className="break-keep">
        <Result run={run} quietCopy={quietCopy}>
          {held && <>
            <button type="button" disabled={!!busy} onClick={() => void post('open', {}, 'open')} className={FIX_PRIMARY}>{spin('open')}{run.due ? `${run.due}크레딧으로 ` : ''}결과 보기</button>
            {!!run.due && !run.short && <a href="/pricing" target="_blank" rel="noreferrer" className={FIX_GHOST}>충전하러 가기</a>}
          </>}
          {actions}
        </Result>
        {(run.sent > 0 || paid) && <p className="mt-3 text-[12.5px] text-stone-600">{[run.sent > 0 ? `시험 문자 ${run.sent}통을 보내 확인했어요.` : '', paid].filter(Boolean).join(' ')}</p>}
      </div>
    );
  }
  return (
    <div className="break-keep">
      <Progress run={run} />
      {run.ask && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-3">
          <p className="text-[13px] text-stone-900 leading-relaxed">글 속 단축 URL은 통신사가 막는 경우가 있어요. 같은 곳으로 가는 한줄로 짧은 주소로 바꿔 쓸까요?</p>
          <span className="mt-1.5 flex flex-wrap gap-1">{run.ask.urls.map((u) => <code key={u} className="text-[11.5px] font-mono bg-white text-stone-800 ring-1 ring-inset ring-stone-200 rounded-[6px] px-1.5 py-0.5 break-all">{u}</code>)}</span>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" disabled={!!busy} onClick={() => void post('url', { swap: true, urls: run.ask!.urls }, 'swap')} className={FIX_PRIMARY}>{spin('swap')}바꿔 쓰기</button>
            <button type="button" disabled={!!busy} onClick={() => void post('url', { swap: false, urls: run.ask!.urls }, 'keep')} className={FIX_GHOST}>{spin('keep')}주소는 그대로 둘게요</button>
          </div>
        </div>
      )}
      <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" disabled={!!busy} onClick={() => void post('stop', {}, 'stop')} className={FIX_GHOST}>{spin('stop')}그만하기</button>
        <span className="text-[12.5px] text-stone-600">{run.ask ? '30분 안에 골라 주세요.' : '창을 닫아도 계속해요.'}</span>
        <span className="text-[12.5px] text-stone-600 tabular-nums">시험 문자 {run.sent}/{run.max}통</span>
      </div>
    </div>
  );
}
