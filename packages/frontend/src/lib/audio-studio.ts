/**
 * audio-studio.ts — ★ 2026-12-28 C214 음원 스튜디오 화면 · 영상 스튜디오 음악 고르기가 같이 쓰는 꼴 · 재생 한 곳
 *   서버 응답 꼴 = routes/audio-studio.ts 그대로(/quote · /jobs · /jobs/:id/take/:n) · 판정은 서버 하나 · 화면은 그리기만.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { newStudioAttempt, studioBlob, studioFetch } from './studio-api';

export type AudioKind = 'bgm' | 'song' | 'voice';
export type AudioTake = { n: number; seconds: number; bytes: number; peaks: number[]; /** 영상에 까는 15초 판이 있음 */ hasCut: boolean };
export type AudioJob = {
  id: string; kind: AudioKind; state: 'making' | 'saved' | 'failed'; title: string; brief: { mood?: string; note?: string; brand?: string; item?: string; lyrics?: string; text?: string; voice?: string; ex?: string };
  credits: number; takes: AudioTake[]; want: number; error: { code: string | null; message: string | null } | null; createdAt: string; endedAt: string | null;
};
/** 예시 하나(쓰임새 · 느낌 · 소리 = 화면 정적 파일) */
export type AudioExample = { id: string; kind: AudioKind; title: string; badge: string; hint: string; brand: string; mood: string; voice: string; text: string; seconds: number; peaks: number[] };
export type AudioQuote = {
  ready: boolean; prices: { tracks: number; voice: number }; brand: string;
  form: { limits: { note: number; brand: number; item: number; lyrics: number; text: number }; moods: Array<{ id: string; ko: string }>; voices: Array<{ id: string; ko: string }>; examples: AudioExample[] };
};
export const AUDIO_KIND_KO: Record<AudioKind, string> = { bgm: '배경음악', song: '브랜드 노래', voice: '나레이션' };
/** 곡 주소(cut = 영상에 까는 15초 판) */
export const audioTakeUrl = (jobId: string, n: number, cut = false) => `/api/audio-studio/jobs/${jobId}/take/${n}${cut ? '?cut=1' : ''}`;
/** 예시 소리 · 표지(public/hub/audio) */
export const audioExampleUrl = (id: string) => `/hub/audio/${id}.mp3`;
export const audioExampleCover = (id: string) => `/hub/audio/${id}.webp`;
export const audioClock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/**
 * 맡기기의 시도 열쇠 = 사람 · 칸 내용마다 하나(sig) — 접수가 확인되면 버림(done)
 *   답을 못 받고 새로고침한 뒤 같은 내용을 다시 맡겨도 서버가 그 일을 돌려준다(두 번 만들고 두 번 빠지지 않게)
 *   보관 = 이 탭 · 로그아웃하면 지움(utils/session-data.ts 의 audio-try-) · 이름 = 내용의 지문(가사 · 글을 브라우저에 남기지 않음)
 */
const held = new Map<string, string>();   // 탭 저장이 막혔을 때의 대신(지문과 열쇠만)
const tab = <T,>(f: () => T): T | null => { try { return f(); } catch { return null; } };
export async function audioAttempt(sig: string): Promise<{ key: string; done: () => void }> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sig));
  const name = `audio-try-${Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')}`;
  const key = held.get(name) ?? tab(() => sessionStorage.getItem(name)) ?? newStudioAttempt();
  held.set(name, key);
  tab(() => sessionStorage.setItem(name, key));
  return { key, done: () => { held.delete(name); tab(() => sessionStorage.removeItem(name)); } };
}

/** 음원 목록(실패 = ok 거짓 · 던지지 않음) */
export async function listAudio(): Promise<{ ok: true; jobs: AudioJob[] } | { ok: false; message: string }> {
  const r = await studioFetch('/api/audio-studio/jobs');
  return r.ok && Array.isArray(r.data.jobs) ? { ok: true, jobs: r.data.jobs } : { ok: false, message: r.data?.error || '음원 목록을 불러오지 못했어요.' };
}

/**
 * 재생기 하나(한 번에 한 곡 · 인증 붙여 받아 화면 안 주소로 · 받은 곡은 화면을 떠날 때까지 들고 있음)
 *   now = 고른 곡 주소 · on = 지금 소리가 나는가 · at = 0 ~ 1 · loading = 받는 중인 곡
 */
export function useAudioPlayer(fail: (m: string) => void) {
  const el = useRef<HTMLAudioElement | null>(null);
  const files = useRef(new Map<string, string>());
  const seq = useRef(0);
  const [now, setNow] = useState('');
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [loading, setLoading] = useState('');
  useEffect(() => {
    const a = new Audio();
    el.current = a;
    const tick = () => setAt(a.duration ? a.currentTime / a.duration : 0);
    const stop = () => setOn(false);
    a.addEventListener('timeupdate', tick);
    a.addEventListener('pause', stop);
    a.addEventListener('ended', stop);
    a.addEventListener('play', () => setOn(true));
    const held = files.current;
    return () => { seq.current++; a.pause(); a.removeAttribute('src'); held.forEach((u) => URL.revokeObjectURL(u)); held.clear(); };
  }, []);
  const stop = useCallback(() => { seq.current++; setLoading(''); el.current?.pause(); }, []);
  /** 누름 = 켜기 · 끄기(다른 곡 = 그 곡으로) · to = 그 자리(0 ~ 1)부터 */
  const toggle = async (url: string, to?: number) => {
    const a = el.current;
    if (!a) return;
    if (now === url && on && to === undefined) { a.pause(); return; }
    const n = ++seq.current;
    let src = files.current.get(url);
    if (!src) {
      a.pause();
      setLoading(url);
      const b = await studioBlob(url);
      if (n !== seq.current) return;
      setLoading('');
      if (!b) { fail('소리를 불러오지 못했어요. 다시 눌러 주세요.'); return; }
      src = URL.createObjectURL(b);
      files.current.set(url, src);
    }
    if (a.src !== src) { a.src = src; setAt(0); }
    setNow(url);
    if (to !== undefined) {
      // 처음 여는 곡 = 길이를 읽은 뒤에야 그 자리로 갈 수 있음
      if (a.readyState < 1) await new Promise((done) => { for (const e of ['loadedmetadata', 'error']) a.addEventListener(e, done, { once: true }); });
      if (n !== seq.current) return;
      if (a.duration) a.currentTime = to * a.duration;
    }
    // 받는 동안 누름의 허락이 지난 브라우저 = 한 번 더 누르면 바로 남(받은 소리는 들고 있음)
    await a.play().catch(() => { if (n === seq.current) fail('한 번 더 누르면 들려요.'); });
  };
  return { now, on, at, loading, toggle, stop, isOn: (url: string) => on && now === url };
}
export type AudioPlayer = ReturnType<typeof useAudioPlayer>;

/** 내려받기 = 받은 파일을 이름 붙여 저장(확장자 = 받은 소리의 꼴 · 노래 mp3 · 나레이션과 15초 판 m4a) · 실패 = 거짓 */
export async function downloadAudio(url: string, name: string): Promise<boolean> {
  const b = await studioBlob(url);
  if (!b) return false;
  const href = URL.createObjectURL(b);
  const a = document.createElement('a');
  a.href = href;
  a.download = `${name}.${/mpeg/.test(b.type) ? 'mp3' : 'm4a'}`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
  return true;
}
