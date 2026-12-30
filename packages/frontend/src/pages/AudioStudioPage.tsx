/**
 * AudioStudioPage — ★ 2026-12-28 C214 음원 스튜디오(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §6 · §14)
 *   첫 화면 = 쓰임새별 예시를 듣고 고르기(브랜드 노래 · 배경음악 · 나레이션) · 「내 음원」 = 만든 것(만드는 중이 맨 위 · 듣기 · 받기 · 영상에 쓰기)
 *   만들기 창 = 빈칸 채우기 → AI 가 쓴 가사 · 글 확인(무료) → 만들기(크레딧) → 듣기 · 직접 쓰기 = 예시 없이 확인 걸음만
 *   예시 표 · 칸 꼴 · 단가 · 판정 = 서버 /api/audio-studio · 재생 = lib/audio-studio.ts 하나
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AudioLines, Clapperboard, Download, Loader2, Mic, Music, Pause, Play, Sparkles, Trash2 } from 'lucide-react';
import ZoneFrame from '../components/zone/ZoneFrame';
import ZoneSegmented from '../components/zone/ZoneSegmented';
import ConfirmModal, { type ConfirmState } from '../components/ConfirmModal';
import { fmtDate } from '../components/make/HomeParts';
import HubModal from '../components/make/hub/HubModal';
import { useToast } from '../components/ToastProvider';
import { studioFetch, studioPost } from '../lib/studio-api';
import { useAuthStore } from '../stores/authStore';
import {
  AUDIO_KIND_KO, audioAttempt, audioClock, audioExampleCover, audioExampleUrl, audioTakeUrl, downloadAudio, listAudio, useAudioPlayer,
  type AudioExample, type AudioJob, type AudioKind, type AudioPlayer, type AudioQuote, type AudioTake,
} from '../lib/audio-studio';
import '../styles/make-hub.css';

const KINDS: Array<{ id: AudioKind; icon: typeof Music; hint: string }> = [
  { id: 'song', icon: AudioLines, hint: '우리 이름이 귀에 남는 짧은 노래' },
  { id: 'bgm', icon: Music, hint: '영상, 매장, 행사에 까는 음악' },
  { id: 'voice', icon: Mic, hint: '글을 써 드리고 성우 목소리로 읽어요' },
];
type Form = { brand: string; item: string; note: string; mood: string; lyrics: string; text: string; voice: string };
type Step = 'fill' | 'check' | 'done';
const EMPTY: Form = { brand: '', item: '', note: '', mood: '', lyrics: '', text: '', voice: '' };
const len = (s: string) => Array.from(s).length;

export default function AudioStudioPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const player = useAudioPlayer((m) => toast.info(m));
  const userId = useAuthStore((s) => s.user?.id);
  const [quote, setQuote] = useState<AudioQuote | null>(null);
  const [quoteErr, setQuoteErr] = useState('');
  const [jobs, setJobs] = useState<AudioJob[] | null>(null);
  const [listErr, setListErr] = useState('');
  const [view, setView] = useState<'all' | AudioKind | 'mine'>('all');
  const [filter, setFilter] = useState<'all' | AudioKind>('all');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  // 만들기 창 = 고른 예시(없음 = 직접 쓰기) · 종류 · 칸 · 걸음 · 맡긴 일
  const [open, setOpen] = useState(false);
  const [ex, setEx] = useState<AudioExample | null>(null);
  const [kind, setKind] = useState<AudioKind>('song');
  const [form, setForm] = useState<Form>(EMPTY);
  const [step, setStep] = useState<Step>('fill');
  const [jobId, setJobId] = useState('');
  const [wrote, setWrote] = useState('');          // 지금 가사 · 글을 쓴 빈칸(그대로면 다시 쓰지 않고 보기만)
  const [writing, setWriting] = useState(false);
  const [sending, setSending] = useState(false);
  const [waiting, setWaiting] = useState(false);   // 접수됨 · 그 뒤 목록을 아직 못 읽음 = 만드는 중으로 침(목록 읽기가 실패해도 같은 음원을 또 맡기지 않게)
  const doc = useRef(0);                           // 창에 담긴 내용의 번호(늦게 온 답이 다른 내용에 들어가지 않게)
  const watch = useRef('');                        // 이 화면에서 맡긴 일(창을 닫은 채 끝나면 알림 한 번)
  const listSeq = useRef(0);

  const loadQuote = useCallback(async () => {
    setQuoteErr('');
    const r = await studioFetch('/api/audio-studio/quote');
    if (!r.ok) { setQuoteErr(r.data?.error || '음원 스튜디오 정보를 불러오지 못했어요.'); return; }
    setQuote(r.data as AudioQuote);
  }, []);
  const loadJobs = useCallback(async () => {
    const n = ++listSeq.current;
    const r = await listAudio();
    if (n !== listSeq.current) return;
    setListErr(r.ok ? '' : r.message);
    if (r.ok) { setJobs(r.jobs); setWaiting(false); }
  }, []);
  useEffect(() => { void loadQuote(); void loadJobs(); }, [loadQuote, loadJobs]);
  // 만드는 중이면 앞 읽기가 끝나고 5초 뒤 다시 읽음(답이 늦어도 버리지 않게 · 화면을 떠나도 서버는 계속 만듦)
  const making = waiting || !!jobs?.some((j) => j.state === 'making');
  useEffect(() => {
    if (!making) return;
    let alive = true;
    let t = 0;
    const next = () => { t = window.setTimeout(async () => { await loadJobs(); if (alive) next(); }, 5000); };
    next();
    return () => { alive = false; window.clearTimeout(t); };
  }, [making, loadJobs]);
  const seen = open && step === 'done';
  useEffect(() => {
    const j = jobs?.find((x) => x.id === watch.current);
    if (!j || j.state === 'making') return;
    watch.current = '';
    if (seen) return;
    if (j.state === 'saved') toast.success('음원이 나왔어요. 내 음원에서 들어 보세요.');
    else toast.error(j.error?.message || '음원을 만들지 못했어요. 크레딧은 빠지지 않았어요.');
  }, [jobs, seen, toast]);

  const L = quote?.form.limits;
  const examples = quote?.form.examples ?? [];
  const priceOf = (k: AudioKind) => (quote ? (k === 'voice' ? quote.prices.voice : quote.prices.tracks) : 0);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

  /** 창에 새 내용 담기(기다리던 글 답은 버림) */
  const fill = (e: AudioExample | null, k: AudioKind, patch: Partial<Form>, at: Step) => {
    doc.current++;
    setWriting(false);
    setEx(e); setKind(k); setStep(at); setJobId(''); setWrote('');
    setForm((f) => ({ ...EMPTY, brand: f.brand || quote?.brand || '', mood: e?.mood || quote?.form.moods[0]?.id || '', voice: e?.voice || quote?.form.voices[0]?.id || '', ...patch }));
  };
  /** 같은 것을 다시 열면 적던 그대로 · 맡긴 뒤 = 처음부터 */
  const openWith = (e: AudioExample | null) => {
    player.stop();
    if (!form.mood || step === 'done' || ex?.id !== e?.id) fill(e, e?.kind ?? (view === 'all' || view === 'mine' ? 'song' : view), {}, e && e.kind !== 'bgm' ? 'fill' : 'check');
    setOpen(true);
  };
  const close = () => { player.stop(); setOpen(false); };
  /** 만든 칸 그대로(못 만든 음원 · 조금 바꿔 다시) */
  const reuse = (j: AudioJob) => {
    const b = j.brief;
    player.stop();
    fill(examples.find((e) => e.id === b.ex && e.kind === j.kind) ?? null, j.kind, {
      ...(b.brand ? { brand: b.brand } : {}), ...(b.mood ? { mood: b.mood } : {}), ...(b.voice ? { voice: b.voice } : {}), item: b.item ?? '', note: b.note ?? '', lyrics: b.lyrics ?? '', text: b.text ?? '',
    }, 'check');
    setOpen(true);
  };

  // ── 걸음마다 못 가는 까닭 ──
  const over = (v: string, max: number | undefined, name: string) => (max && len(v.trim()) > max ? `${name}은 ${max}자까지예요` : '');
  const brandWhy = !form.brand.trim() ? '브랜드 이름을 적어 주세요' : over(form.brand, L?.brand, '브랜드 이름');
  const fillWhy = brandWhy || (!form.item.trim() ? '무엇을 알리는지 적어 주세요' : '');
  const checkWhy = kind === 'voice' ? (!form.text.trim() ? '읽을 글을 적어 주세요' : '') : kind === 'song' ? brandWhy || (!form.lyrics.trim() ? '가사를 적어 주세요' : '') : '';
  const notReady = quote && !quote.ready ? '음원 만들기는 준비 중이에요 · 예시는 지금 들을 수 있어요' : '';
  const busy = writing || sending;
  const script = kind === 'voice' ? form.text : form.lyrics;
  const asked = JSON.stringify([form.brand.trim(), form.item.trim(), form.note.trim()]);

  const write = async () => {
    const d = doc.current;
    setWriting(true);
    const r = await studioPost('/api/audio-studio/write', { kind, brand: form.brand.trim(), item: form.item.trim(), note: form.note.trim(), mood: form.mood, ex: ex?.id });
    if (d !== doc.current) return;
    setWriting(false);
    if (!r.ok) { toast.error(r.data?.error || '글을 쓰지 못했어요. 다시 눌러 주세요.'); return; }
    set(kind === 'voice' ? { text: String(r.data.text) } : { lyrics: String(r.data.text) });
    setWrote(asked);
    setStep('check');
  };
  const make = async () => {
    const d = doc.current;
    const brief = kind === 'voice' ? { text: form.text, voice: form.voice, ex: ex?.id } : kind === 'bgm' ? { mood: form.mood, note: form.note, ex: ex?.id } : { mood: form.mood, note: form.note, brand: form.brand, item: form.item, lyrics: form.lyrics, ex: ex?.id };
    setSending(true);
    const attempt = await audioAttempt(JSON.stringify([userId, kind, brief]));
    const r = await studioPost('/api/audio-studio/jobs', { kind, brief, attemptKey: attempt.key });
    setSending(false);
    if (r.ok) { attempt.done(); watch.current = String(r.data.jobId); setWaiting(true); }
    void loadJobs();
    if (!r.ok) { toast.error(r.data?.error || '음원을 맡기지 못했어요.'); return; }
    if (d === doc.current) { player.stop(); setJobId(String(r.data.jobId)); setStep('done'); }
  };

  const remove = (j: AudioJob) => setConfirm({
    mode: 'danger', title: '음원을 지울까요?', description: `${j.title} · 지우면 되돌릴 수 없어요. 이미 영상에 넣은 음악은 그대로 남아요.`, confirmLabel: '지우기',
    onConfirm: async () => {
      player.stop();
      const r = await studioFetch(`/api/audio-studio/jobs/${j.id}`, { method: 'DELETE' });
      if (!r.ok) toast.error(r.data?.error || '지우지 못했어요.');
      await loadJobs();
    },
  });
  const save = async (j: AudioJob, t: AudioTake, cut: boolean) => {
    const name = `${j.title}${j.takes.length > 1 ? ` ${t.n}번` : ''}${cut ? ' 15초' : ''}`.replace(/[\\/:*?"<>|…]/g, '').trim();
    if (!(await downloadAudio(audioTakeUrl(j.id, t.n, cut), name))) toast.error('받지 못했어요. 다시 눌러 주세요.');
  };
  const bodyOf = (j: AudioJob) => (
    <JobBody job={j} player={player} onSave={(t, cut) => void save(j, t, cut)} onUse={(t) => navigate('/video-studio', { state: { music: { audioJobId: j.id, take: t.n, song: j.kind === 'song' } } })} />
  );

  const count = (k: AudioKind) => jobs?.filter((j) => j.kind === k).length ?? 0;
  const shown = (jobs ?? []).filter((j) => filter === 'all' || j.kind === filter).sort((a, b) => Number(b.state === 'making') - Number(a.state === 'making'));
  const job = jobs?.find((j) => j.id === jobId);
  const steps = kind === 'bgm' ? ['느낌 고르기', '세 곡 듣기'] : [ex ? '빈칸 채우기' : '', kind === 'song' ? (ex ? '가사 확인' : '가사 적기') : ex ? '글 확인' : '글 적기', kind === 'song' ? '세 곡 듣기' : '듣기'].filter(Boolean);
  const at = step === 'done' ? steps.length - 1 : step === 'check' ? steps.length - 2 : 0;
  const makeLabel = `${kind === 'voice' ? '나레이션 만들기' : '세 곡 만들기'}${priceOf(kind) ? ` · ${priceOf(kind)} 크레딧` : ''}`;

  const moodPick = (
    <div className="mh-vfl" role="radiogroup" aria-label="느낌"><b className="mh-vlab">느낌</b>
      <div className="mh-picks">{(quote?.form.moods ?? []).map((m) => <button key={m.id} type="button" role="radio" aria-checked={form.mood === m.id} className={form.mood === m.id ? 'on' : ''} onClick={() => set({ mood: m.id })}>{m.ko}</button>)}</div>
      {ex && <span className="mh-hint">{form.mood === ex.mood ? '고른 예시와 같은 악기로 서로 다른 세 곡을 만들어요' : '예시와 다른 느낌이라 악기도 달라져요'}</span>}</div>
  );
  const brandFld = <Fld id="as-brand" label="브랜드 이름" value={form.brand} max={L?.brand} hint="부르는 소리대로 적어 주세요" onChange={(v) => set({ brand: v })} />;

  return (
    <ZoneFrame
      moduleId="audio-studio"
      blocks={[
        ...(quoteErr ? [{ text: quoteErr, actionLabel: '다시 불러오기', onAction: () => void loadQuote(), tone: 'rose' as const }] : []),
        ...(quote && !quote.ready ? [{ text: '음원 만들기는 준비 중이에요. 예시는 지금 들을 수 있고, 열리면 이 화면에서 바로 만들 수 있어요.' }] : []),
      ]}
    >
      <div className="mh mh-video mh-as">
        <div className="mh-astop">
          <div>
            <h2>{view === 'mine' ? '내 음원' : '듣고 마음에 드는 걸 고르세요'}</h2>
            <p>{view === 'mine' ? '만든 곡을 듣고, 받고, 영상에 바로 넣어요' : '고른 느낌 그대로, 우리 브랜드 이름과 상품으로 바꿔 만들어 드려요'}</p>
          </div>
          <ZoneSegmented ariaLabel="음원 고르기" value={view} onChange={(v) => { player.stop(); setView(v); }}
            items={[{ id: 'all', label: '전체' }, ...KINDS.map(({ id }) => ({ id, label: AUDIO_KIND_KO[id] })), { id: 'mine', label: '내 음원', count: jobs?.length || null }]} />
        </div>

        {making && view !== 'mine' && (
          <p className="mh-asband"><Loader2 className="w-4 h-4 animate-spin" /><span>음원을 만드는 중이에요. 다 되면 내 음원에 있어요.</span><button type="button" onClick={() => setView('mine')}>내 음원 보기</button></p>
        )}

        {view !== 'mine' && !quote && !quoteErr && <div className="mh-asempty"><Loader2 className="w-6 h-6 animate-spin" /></div>}
        {view !== 'mine' && KINDS.filter(({ id }) => (view === 'all' || view === id) && examples.some((e) => e.kind === id)).map(({ id, hint }) => (
          <section key={id} className="mh-egrp" aria-label={AUDIO_KIND_KO[id]}>
            <h2>{AUDIO_KIND_KO[id]}<span>{hint}</span></h2>
            <div className="mh-asgrid">
              {examples.filter((e) => e.kind === id).map((e) => (
                <article key={e.id} className="mh-asex">
                  <ExampleSound ex={e} player={player} />
                  <div>
                    <h3>{e.title}</h3>
                    <span>{id === 'voice' ? '' : '세 곡 · '}{priceOf(id)} 크레딧</span>
                    <button type="button" onClick={() => openWith(e)}>{id === 'voice' ? '이 목소리로 만들기' : '이 느낌으로 만들기'}</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}
        {view !== 'mine' && quote && (
          <div className="mh-more"><span>그 밖에</span><button type="button" onClick={() => openWith(null)}>가사 · 대본부터 직접 쓰기</button></div>
        )}

        {view === 'mine' && (
          <section className="mh-asls" aria-label="내 음원">
            {!!jobs?.length && (
              <ZoneSegmented ariaLabel="음원 거르기" value={filter} onChange={setFilter}
                items={[{ id: 'all', label: '전체', count: jobs.length }, ...KINDS.filter(({ id }) => count(id)).map(({ id }) => ({ id, label: AUDIO_KIND_KO[id], count: count(id) }))]} />
            )}
            {listErr && <p className="mh-flag">{listErr}<button type="button" onClick={() => void loadJobs()}>다시 불러오기</button></p>}
            {jobs === null && !listErr && <div className="mh-asempty"><Loader2 className="w-6 h-6 animate-spin" /></div>}
            {jobs?.length === 0 && <div className="mh-asempty"><AudioLines className="w-8 h-8" /><b>아직 만든 음원이 없어요</b><span>예시를 듣고 고르면 우리 브랜드 음악으로 만들어 드려요</span></div>}
            <ul>
              {shown.map((j) => (
                <li key={j.id} className={j.state}>
                  <div className="mh-ashd">
                    <b>{j.title}</b><span>{AUDIO_KIND_KO[j.kind]} · {fmtDate(j.createdAt)}</span>
                    {j.state !== 'making' && (
                      <div>
                        <button type="button" disabled={!quote} onClick={() => reuse(j)}>{j.state === 'failed' ? '칸 그대로 다시' : '비슷하게 다시'}</button>
                        <button type="button" aria-label={`${j.title} 지우기`} onClick={() => remove(j)}><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    )}
                  </div>
                  {bodyOf(j)}
                </li>
              ))}
            </ul>
            {!!jobs?.length && <p className="mh-note2">AI가 만든 음원이에요</p>}
          </section>
        )}
      </div>

      <HubModal open={open} onClose={close} tone="video"
        title={step === 'done' ? (job?.state === 'saved' ? '음원이 나왔어요' : job?.state === 'failed' ? '음원을 만들지 못했어요' : '음원을 만드는 중이에요') : ex?.title ?? '직접 쓰기'}
        desc={step === 'done' ? (job?.state === 'saved' ? (kind === 'voice' ? '듣고 파일로 받으세요' : '듣고 마음에 드는 것을 영상에 바로 넣으세요') : '창을 닫아도 계속 만들어요 · 다 되면 내 음원에 있어요') : ex ? `${AUDIO_KIND_KO[kind]} · ${ex.badge}` : '적은 그대로 부르고 읽어요'}
        toolbar={<ol className="mh-asst">{steps.map((s, i) => <li key={s} className={i === at ? 'on' : i < at ? 'ok' : ''} aria-current={i === at ? 'step' : undefined}>{i + 1}. {s}</li>)}</ol>}>
        <div className={`mh-asdl${ex ? '' : ' solo'}`}>
          {ex && (
            <aside>
              <ExampleSound ex={ex} player={player} />
              <div><b>고른 예시</b><p>{ex.text || '가사 없는 음악이에요. 이 느낌으로 서로 다른 세 곡을 만들어요.'}</p></div>
            </aside>
          )}
          {step === 'done' ? (
            <div className="mh-asres">
              {job ? bodyOf(job) : listErr ? <p className="mh-flag">{listErr}<button type="button" onClick={() => void loadJobs()}>다시 불러오기</button></p> : <p className="mh-asmkn"><Loader2 className="w-4 h-4 animate-spin" />맡겼어요 · 곧 보여 드려요</p>}
              {job && job.state !== 'making' && <button type="button" className="mh-vbtn2" onClick={() => { player.stop(); setJobId(''); setStep('check'); }}>{job.state === 'failed' ? '칸 그대로 다시' : kind === 'voice' ? '글 · 목소리 바꿔 다시' : kind === 'song' ? '가사 · 느낌 바꿔 다시' : '느낌 바꿔 다시'}</button>}
            </div>
          ) : (
            <fieldset disabled={busy}>
              {step === 'fill' ? (
                <>
                  {brandFld}
                  <Fld id="as-item" label="무엇을 알리나요" value={form.item} max={L?.item} placeholder={ex?.hint} onChange={(v) => set({ item: v })} />
                  <Fld id="as-note" label="꼭 넣고 싶은 말" opt value={form.note} max={L?.note} placeholder="예) 첫 구매 10% 할인, 첫 추위에 꺼내 입는 옷" onChange={(v) => set({ note: v })} />
                  <p className="mh-asai"><Sparkles className="w-4 h-4" /><span>{kind === 'song' ? '가사' : '읽을 글'}는 AI가 써요. 다음에서 보고 고칠 수 있어요.</span></p>
                  <div className="mh-cta">
                    <button type="button" className="mh-vbtn" disabled={!!fillWhy || (!quote?.ready && !(script && wrote === asked))} onClick={() => (script && wrote === asked ? setStep('check') : void write())}>
                      {writing ? <><Loader2 className="w-4 h-4 animate-spin" />쓰는 중</> : script && wrote === asked ? (kind === 'song' ? '가사 보기' : '글 보기') : `${kind === 'song' ? '가사 만들기' : '글 만들기'} · 무료`}
                    </button>
                    <p className="mh-why">{notReady || fillWhy || '크레딧이 들지 않아요'}</p>
                  </div>
                </>
              ) : (
                <>
                  {!ex && (
                    <div className="mh-askd" role="radiogroup" aria-label="만들 음원">
                      {KINDS.map(({ id, icon: Icon }) => <button key={id} type="button" role="radio" aria-checked={kind === id} className={kind === id ? 'on' : ''} onClick={() => setKind(id)}><Icon className="w-4 h-4" />{AUDIO_KIND_KO[id]}</button>)}
                    </div>
                  )}
                  {!ex && kind === 'song' && brandFld}
                  {kind !== 'bgm' && (
                    <div className="mh-vfl">
                      <label htmlFor="as-script">{kind === 'song' ? '가사' : '읽을 글'}{ex && <em>고칠 수 있어요</em>}<small>{len(script)}/{(kind === 'song' ? L?.lyrics : L?.text) ?? ''}</small></label>
                      <textarea id="as-script" value={script} maxLength={kind === 'song' ? L?.lyrics : L?.text} rows={kind === 'song' ? 11 : 6}
                        placeholder={ex ? undefined : kind === 'song' ? '[앞부분]\n한 줄씩 짧게 적어 주세요\n\n[후렴]\n브랜드 이름을 넣으면 귀에 남아요' : '예) 오늘 아침, 가볍게 걸치는 셔츠 한 장.'}
                        onChange={(e) => set(kind === 'song' ? { lyrics: e.target.value } : { text: e.target.value })} />
                    </div>
                  )}
                  {kind === 'voice' ? (
                    <div className="mh-vfl" role="radiogroup" aria-label="목소리"><b className="mh-vlab">목소리</b>
                      <div className="mh-picks">{(quote?.form.voices ?? []).map((v) => <button key={v.id} type="button" role="radio" aria-checked={form.voice === v.id} className={form.voice === v.id ? 'on' : ''} onClick={() => set({ voice: v.id })}>{v.ko}</button>)}</div></div>
                  ) : moodPick}
                  {(kind === 'bgm' || (kind === 'song' && !ex)) && <Fld id="as-more" label="한 줄로 더 알려 주기" opt value={form.note} max={L?.note} placeholder="예) 겨울 아침 카페에서 흐를 것 같은 음악" onChange={(v) => set({ note: v })} />}
                  <div className="mh-cta">
                    <button type="button" className="mh-vbtn" disabled={!quote?.ready || !!checkWhy || making} onClick={() => void make()}>{sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{makeLabel}</button>
                    {ex && kind !== 'bgm' && (
                      <div className="mh-asbk">
                        <button type="button" className="mh-vbtn2" onClick={() => setStep('fill')}>이전</button>
                        <button type="button" className="mh-vbtn2" disabled={!quote?.ready || !!fillWhy} onClick={() => void write()}>{writing ? <><Loader2 className="w-4 h-4 animate-spin" />쓰는 중</> : <><Sparkles className="w-4 h-4" />{kind === 'song' ? '가사 다시 쓰기' : '글 다시 쓰기'} · 무료</>}</button>
                      </div>
                    )}
                    <p className="mh-why">{notReady || checkWhy || (making ? '지금 만드는 음원이 끝나면 만들 수 있어요' : kind === 'voice' ? '저장됐을 때만 크레딧이 빠져요' : '세 곡이 모두 저장됐을 때만 크레딧이 빠져요')}</p>
                  </div>
                </>
              )}
            </fieldset>
          )}
        </div>
      </HubModal>
      <ConfirmModal state={confirm} onClose={() => setConfirm(null)} />
    </ZoneFrame>
  );
}

function Fld({ id, label, opt, value, max, placeholder, hint, onChange }: { id: string; label: string; opt?: boolean; value: string; max?: number; placeholder?: string; hint?: string; onChange: (v: string) => void }) {
  return (
    <div className="mh-vfl">
      <label htmlFor={id}>{label}{opt && <em>있으면</em>}{max ? <small>{len(value)}/{max}</small> : null}</label>
      <input id={id} value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {hint && <span className="mh-hint">{hint}</span>}
    </div>
  );
}

const wave = (peaks: number[], at: number) => peaks.map((p, i) => <i key={i} className={(i + 0.5) / peaks.length <= at ? 'on' : ''} style={{ height: `${Math.max(8, Math.round(p * 100))}%` }} />);
function PlayIcon({ player, url }: { player: AudioPlayer; url: string }) {
  if (player.loading === url) return <Loader2 className="w-4 h-4 animate-spin" />;
  return player.isOn(url) ? <Pause className="w-4 h-4" fill="currentColor" /> : <Play className="w-4 h-4" fill="currentColor" />;
}

/** 예시 표지 = 실제 스튜디오 결과물 그림 + 듣기 + 파형 */
function ExampleSound({ ex, player }: { ex: AudioExample; player: AudioPlayer }) {
  const url = audioExampleUrl(ex.id);
  return (
    <div className="mh-ascov">
      <img src={audioExampleCover(ex.id)} alt="" loading="lazy" />
      <em>{ex.badge}</em>
      <button type="button" onClick={() => void player.toggle(url)} aria-label={`${ex.title} 예시 ${player.isOn(url) ? '멈추기' : '듣기'}`}><PlayIcon player={player} url={url} /></button>
      <span aria-hidden="true">{wave(ex.peaks, player.now === url ? player.at : 0)}</span>
    </div>
  );
}

/** 음원 하나의 속 = 만드는 중 · 못 만듦 · 곡 줄(내 음원 · 만들기 창이 같이 씀) */
function JobBody({ job, player, onSave, onUse }: { job: AudioJob; player: AudioPlayer; onSave: (t: AudioTake, cut: boolean) => void; onUse: (t: AudioTake) => void }) {
  if (job.state === 'making') return <p className="mh-asmkn"><Loader2 className="w-4 h-4 animate-spin" />{job.want > 1 ? `${job.want}곡을 만드는 중이에요 · 몇 분 걸려요` : '읽는 중이에요 · 1분 안팎'} · 화면을 떠나도 계속 만들어요</p>;
  if (job.state === 'failed') return <p className="mh-flag">{job.error?.message || '음원을 만들지 못했어요. 크레딧은 빠지지 않았어요.'}</p>;
  return (
    <>
      {job.takes.length < job.want && <p className="mh-note2">{job.want}곡 가운데 {job.takes.length}곡만 나왔어요 · 크레딧은 빠지지 않았어요</p>}
      {job.takes.map((t) => <TakeRow key={t.n} job={job} take={t} player={player} onSave={(cut) => onSave(t, cut)} onUse={job.kind !== 'voice' && t.hasCut ? () => onUse(t) : undefined} />)}
    </>
  );
}

/** 곡 한 줄 = 듣기 · 파형(누른 자리부터) · 길이 · 받기 · 영상에 쓰기 */
function TakeRow({ job, take, player, onSave, onUse }: { job: AudioJob; take: AudioTake; player: AudioPlayer; onSave: (cut: boolean) => void; onUse?: () => void }) {
  const url = audioTakeUrl(job.id, take.n);
  const at = player.now === url ? player.at : 0;
  const label = job.takes.length > 1 ? `${take.n}번 곡` : '';
  return (
    <div className="mh-astk">
      <button type="button" className="mh-mplay" onClick={() => void player.toggle(url)} aria-label={`${job.title} ${label} ${player.isOn(url) ? '멈추기' : '듣기'}`}><PlayIcon player={player} url={url} /></button>
      <span className="mh-astn">{job.takes.length > 1 ? `${take.n}번` : ''}</span>
      <button type="button" className="mh-aswv" tabIndex={-1} aria-hidden="true" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); void player.toggle(url, Math.min(0.99, Math.max(0, (e.clientX - r.left) / r.width))); }}>{wave(take.peaks, at)}</button>
      <time>{at ? `${audioClock(at * take.seconds)} / ` : ''}{audioClock(take.seconds)}</time>
      <span className="mh-asbt">
        {take.hasCut && job.kind !== 'voice' && <button type="button" onClick={() => onSave(true)}><Download className="w-3.5 h-3.5" />15초</button>}
        <button type="button" onClick={() => onSave(false)}><Download className="w-3.5 h-3.5" />{job.kind === 'voice' ? '받기' : '전체'}</button>
        {onUse && <button type="button" className="use" onClick={onUse}><Clapperboard className="w-3.5 h-3.5" />영상에 쓰기</button>}
      </span>
    </div>
  );
}
