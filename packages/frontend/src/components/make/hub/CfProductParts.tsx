/**
 * ★ 2026-12-28 C214 영상 스튜디오 2 부품(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §2-5 · §5 · §7 · §8)
 *   CfProductBoard = 상품 CF 왼쪽 판(상품 사진 + 네 장면) · CfVoicePick · CfMusicPick = 나레이션 목소리 · 음악 고르기
 *   CfSoundSwap = 초안의 음악 바꾸기(크레딧 0) · CfMarks = 올린 사진의 로고와 영상 속 로고 나란히(영상 스튜디오 · 직접 쓰기 화면이 같이 씀)
 *   판정 진실 = 서버 · 화면은 서버 답을 그리기만.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ImagePlus, Loader2, Music, Pause, Play, VolumeX } from 'lucide-react';
import { studioBlob } from '../../../lib/studio-api';
import { audioClock, audioTakeUrl, listAudio, useAudioPlayer, type AudioJob } from '../../../lib/audio-studio';
import type { CfJob, CfMusic, CfQuote, CfShow } from '../../../lib/video-cf';
import { useToast } from '../../ToastProvider';
import { bgUrl } from './HubCards';
import '../../../styles/make-hub.css';

type Cuts = NonNullable<CfQuote['product']>['cuts'];

/** 왼쪽 판 = 상품 사진 위에 네 장면(시각 · 하는 일 · 대본이 있으면 그 장면의 나레이션) · making = 만드는 중(지금 칸의 사진이 그 영상의 사진이 아닐 수 있어 사진 없이) */
export function CfProductBoard({ preview, cuts, lines, making }: { preview?: string; cuts: Cuts; lines?: string[]; making?: boolean }) {
  return (
    <div className="mh-vpv mh-goods">
      <div className="mh-gph" style={preview ? { backgroundImage: bgUrl(preview) } : undefined}>{making ? <span><Loader2 className="w-7 h-7 animate-spin" />상품 장면을 만들고 있어요</span> : !preview && <span><ImagePlus className="w-7 h-7" />상품 사진이 주인공이에요</span>}</div>
      <ol>
        {cuts.map((c, i) => <li key={c.t0}><i>{audioClock(c.t0)}</i><span>{lines?.[i] || c.ko}</span></li>)}
      </ol>
    </div>
  );
}

/** ★ C224 사진을 넣기 전 왼쪽 판 = 상품 CF 예시(큰 영상 하나 + 멈춘 그림 여섯 · 처음 = 소리 없이 · 누르면 소리와 함께) */
export function CfShowBoard({ shows, still }: { shows: CfShow[]; still: boolean }) {
  const [at, setAt] = useState(0);
  const [heard, setHeard] = useState(false);
  const s = shows[at] ?? shows[0];
  return (
    <div className="mh-shows">
      <div className="mh-vpv">
        <video key={`${s.id}-${heard}`} src={s.url} poster={s.poster} controls playsInline preload="metadata" muted={!heard} autoPlay={heard || !still} aria-label={`${s.labels.item} 예시 · ${s.lines.map((l) => l.text).join(' ')}`} />
      </div>
      <div className="mh-swin" role="radiogroup" aria-label="상품 CF 예시">
        {shows.map((x, i) => (
          <button key={x.id} type="button" role="radio" aria-checked={i === at} aria-label={`${x.labels.item} 예시`} className={i === at ? 'on' : ''} onClick={() => { setAt(i); setHeard(true); }}>
            <img src={x.poster} alt="" loading="lazy" />
          </button>
        ))}
      </div>
      <p className="mh-note2">가상 브랜드 {s.labels.brand}로 만든 예시 · 누르면 소리와 함께 나와요</p>
    </div>
  );
}

/** ★ C224 연출(move = 재료가 움직이는 CF · calm = 차분한 CF) */
export type CfLook = 'move' | 'calm';
const LOOKS: Array<[CfLook, string, string]> = [['move', '재료가 움직이는 CF', '상품과 이어지는 재료 하나가 화면을 가로질러요'], ['calm', '차분한 CF', '상품은 가만히 있고 빛과 카메라만 움직여요']];
export function CfLookPick({ value, onChange, disabled }: { value: CfLook; onChange: (v: CfLook) => void; disabled?: boolean }) {
  return (
    <div className="mh-vfl" role="radiogroup" aria-label="연출">
      <b className="mh-vlab">연출</b>
      <div className="mh-picks">
        {LOOKS.map(([id, ko]) => <button key={id} type="button" role="radio" aria-checked={value === id} className={value === id ? 'on' : ''} disabled={disabled} onClick={() => onChange(id)}>{ko}</button>)}
      </div>
      <span className="mh-hint">{LOOKS.find(([id]) => id === value)?.[2]}</span>
    </div>
  );
}

/** 나레이션 목소리(null = 나레이션 없이) */
export function CfVoicePick({ voices, value, onChange, disabled }: { voices: Array<{ id: string; ko: string }>; value: string | null; onChange: (v: string | null) => void; disabled?: boolean }) {
  return (
    <div className="mh-vfl" role="radiogroup" aria-label="나레이션 목소리">
      <b className="mh-vlab">나레이션 목소리</b>
      <div className="mh-picks">
        {[...voices.map((v) => ({ id: v.id as string | null, ko: v.ko })), { id: null, ko: '나레이션 없이' }].map((v) => (
          <button key={v.id ?? 'none'} type="button" role="radio" aria-checked={value === v.id} className={value === v.id ? 'on' : ''} disabled={disabled} onClick={() => onChange(v.id)}>{v.ko}</button>
        ))}
      </div>
    </div>
  );
}

export type MusicValue = CfMusic | 'first';
const sameMusic = (a: MusicValue, b: MusicValue) => (typeof a === 'object' && typeof b === 'object' ? a.audioJobId === b.audioJobId && a.take === b.take : a === b);

/**
 * 음악 고르기 = 앞의 고정 줄(어울리게 · 처음 음악 · 없이) + 내 음원(배경음악 · 노래의 15초 판 · 들어 보고 고름)
 * 목록에 없는 앞 음원(다시 만들기) = 고른 채로 한 줄 보임(없어졌으면 접수 문이 사람 말로 알림)
 */
export function CfMusicPick({ value, onChange, fixed, disabled }: {
  value: MusicValue; onChange: (m: MusicValue, song: boolean) => void; fixed: Array<{ id: 'auto' | 'none' | 'first'; ko: string; hint: string }>; disabled?: boolean;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const player = useAudioPlayer((m) => toast.info(m));
  const [jobs, setJobs] = useState<AudioJob[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    void listAudio().then((r) => { if (!alive) return; if (r.ok) setJobs(r.jobs); else { setJobs([]); setErr(r.message); } });
    return () => { alive = false; };
  }, []);
  const mine = (jobs ?? []).filter((j) => j.state === 'saved' && j.kind !== 'voice').flatMap((j) => j.takes.filter((t) => t.hasCut).map((t) => ({ j, t })));
  const lost = typeof value === 'object' && jobs !== null && !mine.some(({ j, t }) => sameMusic(value, { audioJobId: j.id, take: t.n }));
  const row = (key: string, m: MusicValue, title: string, hint: string, song: boolean, url?: string) => {
    const on = sameMusic(value, m);
    return (
      <li key={key} className={on ? 'on' : ''}>
        {url
          ? <button type="button" className="mh-mplay" onClick={() => void player.toggle(url)} aria-label={`${title} ${player.isOn(url) ? '멈추기' : '들어 보기'}`}>{player.loading === url ? <Loader2 className="w-4 h-4 animate-spin" /> : player.isOn(url) ? <Pause className="w-4 h-4" fill="currentColor" /> : <Play className="w-4 h-4" fill="currentColor" />}</button>
          : <span className="mh-mplay flat">{m === 'none' ? <VolumeX className="w-4 h-4" /> : <Music className="w-4 h-4" />}</span>}
        <button type="button" role="radio" aria-checked={on} className="mh-mpk" disabled={disabled} onClick={() => onChange(m, song)}>
          <span><b>{title}</b><small>{hint}</small></span>{on && <Check className="w-4 h-4" strokeWidth={3} />}
        </button>
      </li>
    );
  };
  return (
    <div className="mh-vfl">
      <b className="mh-vlab">음악</b>
      <ul className="mh-mus" role="radiogroup" aria-label="음악">
        {fixed.map((f) => row(f.id, f.id, f.ko, f.hint, false))}
        {lost && row('lost', value, '전에 고른 음원', '음원 목록에서 보이지 않아요', false)}
        {mine.map(({ j, t }) => row(`${j.id}-${t.n}`, { audioJobId: j.id, take: t.n }, `${j.title}${j.takes.length > 1 ? ` · ${t.n}번 곡` : ''}`, j.kind === 'song' ? '브랜드 노래 · 15초 판' : '배경음악 · 15초 판', j.kind === 'song', audioTakeUrl(j.id, t.n, true)))}
      </ul>
      <p className="mh-note2">{jobs === null ? '내 음원을 불러오는 중이에요' : err || (mine.length ? '내 음원은 들어 보고 고를 수 있어요' : '음원 스튜디오에서 만든 곡도 여기에 나와요')}
        <button type="button" className="mh-lnk" onClick={() => navigate('/audio-studio')}>음원 스튜디오 열기</button></p>
    </div>
  );
}

/** 초안의 음악 바꾸기 = 화면은 그대로 두고 소리만 다시 얹음(크레딧 0) */
export function CfSoundSwap({ job, busy, disabled, onSwap }: { job: CfJob; busy: boolean; disabled: boolean; onSwap: (m: Exclude<MusicValue, 'auto'>) => void }) {
  const s = job.sound;
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<MusicValue | null>(null);
  useEffect(() => { setOpen(false); setPick(null); }, [job.id, job.sha256]);
  if (!s?.can) return null;
  const goods = job.format === 'product';
  const fixed = [
    ...(s.first ? [{ id: 'first' as const, ko: '처음 음악', hint: s.first.title }] : []),
    { id: 'none' as const, ko: '음악 없이', hint: goods ? (s.voice ? '나레이션만 나와요' : '소리가 없는 영상이 돼요') : '만든 소리 그대로 나와요' },
  ];
  return (
    <div className="mh-blk mh-swp">
      <div className="mh-swh">
        <Music className="w-4 h-4" /><b>{s.now ? s.now.title : goods ? '음악 없음' : '깔린 음악 없음'}</b>
        <button type="button" aria-expanded={open} disabled={busy || disabled} onClick={() => setOpen(!open)}>{open ? '닫기' : s.now ? '음악 바꾸기' : '음악 넣기'}</button>
      </div>
      {busy && <p className="mh-note2"><Loader2 className="inline w-3.5 h-3.5 animate-spin" /> 소리만 다시 얹는 중이에요 · 1분쯤 걸려요</p>}
      {open && !busy && (
        <>
          <CfMusicPick value={pick ?? 'auto'} onChange={(m) => setPick(m)} fixed={fixed} />
          <button type="button" className="mh-vbtn2" disabled={pick === null || pick === 'auto'} onClick={() => { if (pick && pick !== 'auto') onSwap(pick); }}>이 음악으로 바꾸기 · 크레딧 0</button>
        </>
      )}
    </div>
  );
}

function MarkImg({ jobId, name, alt }: { jobId: string; name: string; alt: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let alive = true;
    let u = '';
    void studioBlob(`/api/video-cf/jobs/${jobId}/mark/${name}`).then((b) => { if (b && alive) { u = URL.createObjectURL(b); setUrl(u); } });
    return () => { alive = false; if (u) URL.revokeObjectURL(u); setUrl(''); };
  }, [jobId, name]);
  return url ? <img src={url} alt={alt} /> : <span className="mh-mkw" aria-hidden="true" />;
}
const MARK_KO = { ok: '사진과 같아요', flicker: '사진과 같아요', wrong: '사진과 달라요', unclear: '눈으로 봐 주세요' } as const;
/** 올린 사진의 로고 | 영상 속 로고(상품마다 한 줄 · 완성 전에 크게 확인) */
export function CfMarks({ job }: { job: CfJob }) {
  const rows = (job.marks ?? []).filter((m) => m.shots.length);
  if (!rows.length) return null;
  return (
    <div className="mh-blk">
      <h4>올린 사진의 로고와 영상 속 로고</h4>
      {rows.map((m) => (
        <div key={m.product} className="mh-marks">
          <figure className="ref"><MarkImg jobId={job.id} name={`p${m.product}-ref`} alt="올린 사진의 로고" /><figcaption>올린 사진</figcaption></figure>
          {m.shots.map((s) => <figure key={s.n} className={s.result}><MarkImg jobId={job.id} name={`p${m.product}-${s.n}`} alt={`영상 ${audioClock(s.at)} 의 로고`} /><figcaption>{audioClock(s.at)} · {MARK_KO[s.result]}</figcaption></figure>)}
        </div>
      ))}
    </div>
  );
}
