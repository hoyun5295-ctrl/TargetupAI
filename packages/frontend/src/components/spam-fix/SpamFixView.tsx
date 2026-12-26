/**
 * SpamFixView — 스팸 문안 고치기의 진행 · 주소 물음 · 결과 부품 (★ 2026-12-22 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §2)
 *
 * 쓰는 곳 둘 = 화면 /spam-fix · 스팸 검사 창(SpamBlockHintCard). 일감 읽기(3초) = useFixRun 한 곳.
 *   끝 문장은 서버가 만든다(fixEndText) · 고친 글 = 서버가 준 글자 그대로 복사한다.
 * ⛔ 혜택 · 주소를 「빼라」고 하지 않는다 — 바꿀 말이 끝내 없을 때만 「빼면 도착한다」는 사실과 그 글을 보여 준다(★1226 Harold · 주소가 든 부분은 서버가 주지 않는다). 주소 바꾸기는 고객이 누를 때만.
 * ⛔ 모델명 0 · 색 = 흰 바탕 · 검정 · 주황 하나.
 */
import { useCallback, useEffect, useReducer, useState, type ReactNode } from 'react';
import { Check, Copy, Loader2 } from 'lucide-react';
import { studioFetch, studioPost } from '../../lib/studio-api';
import { useResultOf } from '../../hooks/useResultOf';
import { useToast } from '../ToastProvider';

export interface FixRunView {
  id: string; status: 'running' | 'asking' | 'done'; phase: 'resend' | 'find' | 'words' | 'check'; /** 앞 단계로 되돌아갔거나 오래 걸리는 까닭 */ note?: string | null; waiting: number; /** 이 글에 보낸 시험 문자 수 */ sent: number; known: string[]; callback: string; isAd: boolean;
  source: { subject: string; body: string };
  found: Array<{ carriers: string[]; text: string }>;
  /** first = 찾기 전에 묻는다 */
  ask: { urls: string[]; carriers: string[]; first?: boolean } | null;
  end: { kind: string; text: string; body: string | null; subject: string | null; fixes: Array<{ field: 'subject' | 'body'; before: string; after: string }>; carriers: string[]; retry: boolean; without: { subject: string; body: string } | null } | null;
}

/** 일감 하나를 끝날 때까지 읽는다 — 앞 읽기가 끝난 뒤 3초(답이 뒤섞이지 않는다) · again = 지금 바로 다시 */
export function useFixRun(id: string | null): { run: FixRunView | null; gone: string | null; again: () => void } {
  const [run, keepRun] = useResultOf<FixRunView>(id);
  const [gone, keepGone] = useResultOf<string>(id);
  const [turn, again] = useReducer((n: number) => n + 1, 0);
  const live = !!id && !gone && run?.status !== 'done';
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

const PHASES = [['resend', '다시 보내 보기'], ['find', '막는 부분 찾기'], ['words', '바꿀 말 찾기'], ['check', '세 통신사 확인']] as const;
const short = (t: string) => (t.length > 40 ? `${t.slice(0, 40)}…` : t);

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
      {run.note && run.status === 'running' && <p aria-live="polite" className="mt-3 text-[12.5px] font-semibold text-stone-800 leading-relaxed">{run.note}</p>}
      {run.known.length > 0 && <p className="mt-3 text-[12.5px] text-stone-600 leading-relaxed">지난번에 막힌 말이 들어 있어요: <b className="text-stone-900">{run.known.slice(0, 5).join(', ')}</b></p>}
      {run.found.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1.5">
          {run.found.map((f, i) => (
            <li key={i} className="rounded-[10px] bg-stone-50 ring-1 ring-inset ring-stone-200 px-3 py-2 text-[12.5px] leading-relaxed [overflow-wrap:anywhere]">
              <b className="text-stone-900">{f.carriers.join(', ')}</b><span className="text-stone-600">가 막는 부분</span> <b className="text-amber-800">‘{short(f.text)}’</b>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** 바꾼 줄에서 달라진 가운데만(앞뒤 같은 글자는 그대로 · 주소 · 영문 · 숫자는 한 덩어리로) */
function Changed({ before, after }: { before: string; after: string }) {
  let a = 0;
  while (a < before.length && a < after.length && before[a] === after[a]) a++;
  let z = 0;
  while (z < before.length - a && z < after.length - a && before[before.length - 1 - z] === after[after.length - 1 - z]) z++;
  const glued = (i: number) => /^[\w./:?=&%-]{2}$/.test(after.slice(i - 1, i + 1));
  while (a > 0 && glued(a)) a--;
  while (z > 0 && glued(after.length - z)) z--;
  return <>{after.slice(0, a)}<mark className="bg-amber-100 text-amber-950 rounded-[3px] px-0.5">{after.slice(a, after.length - z)}</mark>{after.slice(after.length - z)}</>;
}

const useCopy = () => {
  const toast = useToast();
  return (text: string, done: string) => { navigator.clipboard.writeText(text).then(() => toast.success(done), () => toast.error('복사하지 못했어요. 글을 직접 골라 복사해 주세요.')); };
};
const SHEET = 'rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-[13.5px] leading-[1.7] text-stone-800 whitespace-pre-wrap [overflow-wrap:anywhere]';

/** 못 찾았지만 막는 부분을 빼면 도착한 글 — 실제로 보내 본 그 글 그대로(넣은 글과 다른 줄은 표시) · 복사만(작성 칸에 넣어 주지 않는다) */
export function FixWithout({ run }: { run: FixRunView }) {
  const copy = useCopy();
  const t = run.end?.without;
  if (!t) return null;
  const was = new Set(run.source.body.split('\n')); const lines = t.body.split('\n');
  return (
    <div className="mt-3">
      <b className="text-[12.5px] text-stone-900">세 통신사에 모두 도착한 글</b>
      {lines.some((l) => !was.has(l)) && <span className="ml-1.5 text-[12px] text-stone-600">색 칠한 줄은 넣은 글과 달라요</span>}
      <div className={`mt-1.5 ${SHEET}`}>
        {t.subject && <b className="block text-stone-900 pb-2 mb-2 border-b border-stone-200">{t.subject}</b>}
        {lines.map((l, i) => <span key={i}>{i > 0 && '\n'}{was.has(l) ? l : <mark className="bg-amber-100 text-amber-950 rounded-[3px] px-0.5">{l}</mark>}</span>)}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button type="button" onClick={() => copy(t.body, '뺀 글을 복사했어요.')} className={FIX_GHOST}><Copy className="w-4 h-4" />복사</button>
        {t.subject && t.subject !== run.source.subject && <button type="button" onClick={() => copy(t.subject, '제목을 복사했어요.')} className={FIX_GHOST}>제목 복사</button>}
      </div>
    </div>
  );
}

function Result({ run, quietCopy, children }: { run: FixRunView; quietCopy?: boolean; children?: ReactNode }) {
  const copy = useCopy();
  const end = run.end!;
  if (end.body === null) return <><p className="text-[14px] font-bold text-stone-900 leading-relaxed">{end.text}</p><FixWithout run={run} />{children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}</>;
  const was = run.source.body.split('\n');
  return (
    <>
      <p className="text-[15px] font-extrabold text-stone-900 leading-snug">{end.text}</p>
      {end.kind === 'found' && <p className="mt-1 text-[12.5px] text-stone-600">{end.carriers.join(' · ')}에 모두 도착했어요.</p>}
      <div className={`mt-3 ${SHEET}`}>
        {end.subject && <b className="block text-stone-900 pb-2 mb-2 border-b border-stone-200">{end.subject === run.source.subject ? end.subject : <Changed before={run.source.subject} after={end.subject} />}</b>}
        {end.body.split('\n').map((l, i) => <span key={i}>{i > 0 && '\n'}{l === was[i] ? l : <Changed before={was[i] ?? ''} after={l} />}</span>)}
      </div>
      {end.fixes.length > 0 && (
        <div className="mt-3">
          <b className="text-[12.5px] text-stone-900">바꾼 곳 {end.fixes.length}군데</b>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {end.fixes.map((f, i) => (
              <li key={i} className="rounded-[10px] bg-stone-50 ring-1 ring-inset ring-stone-200 px-3 py-2 text-[12.5px] leading-relaxed [overflow-wrap:anywhere]">
                <s className="block text-stone-500 decoration-stone-300">{f.field === 'subject' ? '제목 · ' : ''}{f.before}</s>
                <span className="block text-stone-900 font-semibold">{f.after}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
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

  if (run.end) return <div className="break-keep"><Result run={run} quietCopy={quietCopy}>{actions}</Result>{run.sent > 0 && <p className="mt-3 text-[12.5px] text-stone-600">시험 문자 {run.sent}통을 보내 확인했어요.</p>}</div>;
  return (
    <div className="break-keep">
      <Progress run={run} />
      {run.ask && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-3">
          <p className="text-[13px] text-stone-900 leading-relaxed">{run.ask.first ? '글 속 단축 URL은 통신사가 막는 경우가 있어요. 같은 곳으로 가는 한줄로 짧은 주소로 먼저 바꿔 볼까요?' : `글 속 주소를 ${run.ask.carriers.join(', ')}가 막고 있어요. 같은 곳으로 가는 한줄로 짧은 주소로 바꿀까요?`}</p>
          <span className="mt-1.5 flex flex-wrap gap-1">{run.ask.urls.map((u) => <code key={u} className="text-[11.5px] font-mono bg-white text-stone-800 ring-1 ring-inset ring-stone-200 rounded-[6px] px-1.5 py-0.5 break-all">{u}</code>)}</span>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" disabled={!!busy} onClick={() => void post('url', { swap: true, urls: run.ask!.urls }, 'swap')} className={FIX_PRIMARY}>{spin('swap')}바꿔서 확인</button>
            <button type="button" disabled={!!busy} onClick={() => void post('url', { swap: false, urls: run.ask!.urls }, 'keep')} className={FIX_GHOST}>{spin('keep')}주소는 그대로 둘게요</button>
          </div>
        </div>
      )}
      <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" disabled={!!busy} onClick={() => void post('stop', {}, 'stop')} className={FIX_GHOST}>{spin('stop')}그만하기</button>
        <span className="text-[12.5px] text-stone-600">{run.ask ? '30분 안에 골라 주세요.' : '창을 닫아도 계속 찾아요.'}{run.sent > 0 && ` 지금까지 시험 문자 ${run.sent}통을 보냈어요.`}</span>
      </div>
    </div>
  );
}
