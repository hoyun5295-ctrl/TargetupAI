/**
 * SpamFixPage — 스팸 문안 고치기(★ 2026-12-22 C202 · 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §2)
 *
 * 막힌 문안을 붙여 넣으면 같은 내용으로 새로 써서 도착하는 글을 돌려준다(★ 2026-12-27 새 순서 §20-1 · 긴 글은 제목 필수). 한 화면 세 상태 = 넣기 · 고치는 중 · 결과(부품 = SpamFixView).
 *   보고 있는 일감 = 주소의 run(새로 고침 · 뒤로 가기에 그대로) · 진행 중인 일감이 있으면 들어올 때 그것을 연다.
 */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, WandSparkles } from 'lucide-react';
import ZoneFrame from '../components/zone/ZoneFrame';
import SpamFixView, { useFixRun, FIX_GHOST, FIX_PRIMARY } from '../components/spam-fix/SpamFixView';
import { useToast } from '../components/ToastProvider';
import { studioFetch, studioPost } from '../lib/studio-api';
import { creditCost, creditText } from '../constants/credit';
import { buildAdMessageFront, calculateSmsBytes, formatPhoneNumber, LMS_SUBJECT_MAX_CHARS } from '../utils/formatDate';

interface Recent { id: string; status: string; endKind: string | null; title: string; callback: string; createdAt: string }
const digits = (v: string) => v.replace(/\D/g, '');
const STATE: Record<string, string> = { found: '고쳤어요', unpaid: '찾았어요 · 열기 전', as_is: '그대로 도착', not_found: '못 찾음', no_reply: '응답 없음', failed: '접수 거절', stopped: '멈춤' };
const CARD = 'rounded-2xl border border-slate-200 bg-white p-5 md:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.06)]';
const FIELD = 'w-full rounded-[10px] border border-stone-300 bg-white px-3 text-[13.5px] text-stone-900 placeholder:text-stone-500 focus:outline-none focus:border-stone-900';

export default function SpamFixPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const id = params.get('run');
  const { run, gone, again } = useFixRun(id);
  const show = useCallback((next: string | null, replace = false) => setParams(next ? { run: next } : {}, { replace }), [setParams]);

  const [body, setBody] = useState('');
  const [subject, setSubject] = useState('');
  const [isAd, setIsAd] = useState(true);
  /** 남의 단축 URL 을 한줄로 주소로 먼저 바꾼다 · 어느 서비스인지는 서버가 준다 */
  const [swapLinks, setSwapLinks] = useState(true);
  const [shortHosts, setShortHosts] = useState<string[]>([]);
  const [callback, setCallback] = useState('');
  const [numbers, setNumbers] = useState<Array<{ phone: string; label: string }> | null>(null);
  const [recent, setRecent] = useState<Recent[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  /** 크레딧이 모자라 시작하지 못했다 → 충전 길을 함께 */
  const [short, setShort] = useState(false);

  const loadRecent = useCallback(async (): Promise<Recent[] | null> => {
    const r = await studioFetch('/api/spam-fix/runs', {}, 20_000);
    if (!r.ok) { setRecent((old) => old ?? []); return null; }
    setRecent(r.data.runs);
    setShortHosts(Array.isArray(r.data.shortHosts) ? r.data.shortHosts : []);
    return r.data.runs;
  }, []);
  // 처음 한 번 — 발신번호(마지막에 쓴 번호 → 기본 번호 → 첫 번호) · 진행 중인 일감이 있으면 그것을 연다
  useEffect(() => {
    let on = true;
    void Promise.all([studioFetch('/api/companies/callback-numbers', {}, 20_000), loadRecent()]).then(([n, runs]) => {
      if (!on) return;
      const list = (Array.isArray(n.data.numbers) ? n.data.numbers : []).filter((c: any) => c?.phone) as Array<{ phone: string; label?: string; is_default?: boolean }>;
      setNumbers(list.map((c) => ({ phone: String(c.phone), label: String(c.label || '') })));
      const last = runs?.[0] && list.find((c) => digits(String(c.phone)) === runs[0].callback);
      setCallback((old) => old || String((last || list.find((c) => c.is_default) || list[0])?.phone || ''));
      const open = runs?.find((x) => x.status !== 'done');
      if (open && !new URLSearchParams(window.location.search).get('run')) show(open.id, true);
    });
    return () => { on = false; };
  }, [loadRecent, show]);
  // 일감이 끝나거나 보관한 결과를 열면 목록도 새로
  const endKind = run?.end?.kind;
  useEffect(() => { if (endKind) void loadRecent(); }, [endKind, loadRecent]);

  const long = !!subject || calculateSmsBytes(buildAdMessageFront(body, 'SMS', isAd, '0800000000')) > 90;
  const shortLink = `${subject} ${body}`.toLowerCase().match(/[\w.-]+(?=\/\w)/g)?.find((h) => shortHosts.includes(h));
  const start = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    const r = await studioPost('/api/spam-fix/runs', { body, subject: long ? subject : '', callback, isAd, fee: creditCost('spam-fix'), ...(shortLink ? { swapLinks } : {}) });
    setBusy(false);
    if (r.ok) { show(r.data.id); void loadRecent(); return; }
    if (r.data.runId) { toast.info('지금 고치는 글이 있어 그 글을 열었어요.'); show(r.data.runId); return; }
    setShort(r.data.code === 'INSUFFICIENT_CREDIT');
    setErr(r.data.error || '시작하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  };
  const reuse = () => { if (run) { setBody(run.source.body); setSubject(run.source.subject); setIsAd(run.isAd); } setErr(''); show(null); };
  const fresh = () => { setSwapLinks(true); setBody(''); setSubject(''); setErr(''); show(null); };

  return (
    <ZoneFrame moduleId="spam-fix" sub={id ? '고친 기록' : null} onBack={id ? fresh : undefined}>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start break-keep">
        <section className={CARD}>
          {!id ? (
            <form onSubmit={(e) => { e.preventDefault(); void start(); }}>
              <label htmlFor="fix-body" className="block text-[17px] font-bold tracking-[-0.02em] text-stone-900">막힌 문안을 붙여 넣어 주세요</label>
              <p className="mt-1 text-[13px] text-stone-600 leading-relaxed">같은 내용을 새로 써서 보내 보고, 세 통신사에 도착한 글을 돌려드려요. 혜택과 금액, 날짜는 바꾸지 않아요.</p>
              <textarea id="fix-body" value={body} onChange={(e) => { setBody(e.target.value); setErr(''); }} rows={11} maxLength={2000}
                placeholder={'예: 겨울 회원 혜택 안내\n12월 31일까지 전 품목 최대 30% 할인\n▶바로가기 https://…'}
                className={`${FIELD} mt-3.5 py-3 leading-[1.7] resize-y min-h-[220px]`} />
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-[12.5px] font-semibold text-stone-700">발신번호
                  <select value={callback} onChange={(e) => setCallback(e.target.value)} disabled={!numbers?.length} className={`${FIELD} mt-1 h-11 font-normal`}>
                    {!numbers?.length && <option value="">{numbers ? '등록된 발신번호가 없어요' : '불러오는 중'}</option>}
                    {(numbers ?? []).map((n) => <option key={n.phone} value={n.phone}>{formatPhoneNumber(n.phone)}{n.label ? ` · ${n.label}` : ''}</option>)}
                  </select>
                </label>
                {long && (
                  <label className="block text-[12.5px] font-semibold text-stone-700">제목
                    <input value={subject} onChange={(e) => { setSubject(e.target.value); setErr(''); }} maxLength={LMS_SUBJECT_MAX_CHARS} required placeholder="긴 문자는 제목이 꼭 있어야 해요" className={`${FIELD} mt-1 h-11 font-normal`} />
                  </label>
                )}
              </div>
              <label className="mt-3.5 flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" checked={isAd} onChange={(e) => setIsAd(e.target.checked)} className="mt-0.5 w-[18px] h-[18px] accent-amber-500 shrink-0" />
                <span className="text-[13px] text-stone-800 leading-relaxed"><b>광고 문자예요</b><span className="block text-stone-600">확인할 때 (광고)와 무료수신거부 번호를 붙여 보내요. 돌려드리는 글에는 붙이지 않아요.</span></span>
              </label>
              {shortLink && (
                <label className="mt-3 flex items-start gap-2.5 cursor-pointer">
                  <input type="checkbox" checked={swapLinks} onChange={(e) => setSwapLinks(e.target.checked)} className="mt-0.5 w-[18px] h-[18px] accent-amber-500 shrink-0" />
                  <span className="text-[13px] text-stone-800 leading-relaxed"><b>단축 URL을 한줄로 주소로 먼저 바꿔요</b><span className="block text-stone-600">{shortLink} 주소는 통신사가 막는 경우가 있어요. 새로 쓰는 글에는 같은 곳으로 가는 hlj.kr 주소를 넣어요. {shortLink}의 클릭 집계도 그대로 쌓여요.</span></span>
                </label>
              )}
              {err && <p role="alert" className="mt-3 text-[13px] font-semibold text-rose-700">{err}{short && <>{' '}<a href="/pricing" target="_blank" rel="noreferrer" className="whitespace-nowrap underline underline-offset-2 text-stone-900">충전하러 가기</a></>}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
                <button type="submit" disabled={busy || !body.trim() || !callback || (long && !subject.trim())} className={`${FIX_PRIMARY} h-12 min-w-[140px] text-[15px]`}>
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <WandSparkles className="w-4 h-4" />}고치기
                </button>
                <span className="text-[12.5px] text-stone-600 leading-relaxed"><b className="block text-stone-800">도착하는 글을 찾으면 {creditText('spam-fix')}, 못 찾으면 들지 않아요</b>시험 문자를 최대 8통까지 보내 확인해요. 몇 분 걸리고, 창을 닫아도 계속해요.</span>
              </div>
            </form>
          ) : gone ? (
            <><p className="text-[14px] font-bold text-stone-900">{gone}</p><button type="button" onClick={fresh} className={`${FIX_GHOST} mt-3`}>새 글 고치기</button></>
          ) : !run ? (
            <p className="flex items-center gap-2 text-[13.5px] text-stone-600"><Loader2 className="w-4 h-4 animate-spin text-amber-600" />불러오고 있어요</p>
          ) : (
            <>
              <SpamFixView run={run} again={again} actions={<>
                {run.end?.body === null && run.end.kind !== 'unpaid' && <button type="button" onClick={reuse} className={FIX_PRIMARY}>이 글로 다시</button>}
                <button type="button" onClick={fresh} className={FIX_GHOST}>다른 글 고치기</button>
              </>} />
              {!run.end?.body && (
                <div className="mt-5 pt-4 border-t border-stone-200">
                  <b className="text-[12.5px] text-stone-700">넣은 글 · {formatPhoneNumber(run.callback)}</b>
                  <p className="mt-1.5 text-[13px] text-stone-600 leading-[1.7] whitespace-pre-wrap [overflow-wrap:anywhere] max-h-[260px] overflow-y-auto">{run.source.subject && <b className="block text-stone-800">{run.source.subject}</b>}{run.source.body}</p>
                </div>
              )}
            </>
          )}
        </section>

        <aside className={CARD}>
          <h2 className="text-[14px] font-bold text-stone-900">최근에 고친 글</h2>
          {recent === null ? <p className="mt-3 text-[13px] text-stone-600">불러오고 있어요</p>
            : recent.length === 0 ? <p className="mt-3 text-[13px] text-stone-600 leading-relaxed">아직 없어요. 고친 글은 여기 남아 언제든 다시 복사할 수 있어요.</p>
              : (
                <ul className="mt-2 -mx-2">
                  {recent.map((x) => (
                    <li key={x.id}>
                      <button type="button" onClick={() => show(x.id)} aria-current={x.id === id || undefined}
                        className={`w-full text-left rounded-[10px] px-2 py-2.5 hover:bg-stone-50 ${x.id === id ? 'bg-stone-100' : ''}`}>
                        <span className="block text-[13px] font-semibold text-stone-900 truncate">{x.title}</span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-stone-600">
                          {x.status !== 'done' && <Loader2 className="w-3 h-3 animate-spin text-amber-600" />}
                          <b className={x.endKind === 'found' || x.endKind === 'unpaid' ? 'text-amber-800' : 'text-stone-700'}>{x.status === 'asking' ? '답을 기다려요' : x.status === 'done' ? STATE[x.endKind || ''] || '끝' : '고치는 중'}</b>
                          <span>{new Date(x.createdAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
        </aside>
      </div>
    </ZoneFrame>
  );
}
