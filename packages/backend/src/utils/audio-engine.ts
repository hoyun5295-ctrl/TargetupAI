/**
 * ★ 2026-12-28 C214 CT 음원 엔진(음악 · 목소리) 바깥 부름의 유일한 자리(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §6)
 *   공식 문서(1228 열람 · ai.google.dev gemini-api music-generation · speech-generation): POST /v1beta/interactions · 머리 x-goog-api-key ·
 *   답 = steps[model_output].content[audio].data(base64) · 막힘 = HTTP 400 + 소문자 코드(prohibited_content · recitation · safety · blocklist · content_blocked).
 *   모델 = ENV 둘(하나라도 없음 = 준비 중) · 모델 이름은 로그에도 고객 글에도 쓰지 않는다.
 */
import { GEMINI_API_KEY } from './image-studio';

const URL_ = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const REVISION = '2026-05-20';
const MUSIC_TIMEOUT_MS = 300_000;
const VOICE_TIMEOUT_MS = 90_000;
const BLOCK_CODES = ['prohibited_content', 'recitation', 'safety', 'blocklist', 'content_blocked'];

export interface AudioEngineConfig { music: string; voice: string }
export function audioEngineConfig(): AudioEngineConfig | null {
  const music = String(process.env.AUDIO_STUDIO_MUSIC_MODEL || '').trim();
  const voice = String(process.env.AUDIO_STUDIO_TTS_MODEL || '').trim();
  return GEMINI_API_KEY && music && voice ? { music, voice } : null;
}

/** 나레이션 목소리 넷(화면 이름 · 엔진 목소리 · 읽는 느낌) */
export const AUDIO_VOICES = {
  warm: { ko: '따뜻한 여성', engine: 'Sulafat', style: 'warm, calm commercial narration' },
  clear: { ko: '또렷한 여성', engine: 'Kore', style: 'clear, confident commercial narration' },
  calm: { ko: '차분한 남성', engine: 'Charon', style: 'calm, trustworthy commercial narration' },
  bright: { ko: '밝은 남성', engine: 'Puck', style: 'bright, friendly commercial narration' },
} as const;
export type AudioVoice = keyof typeof AUDIO_VOICES;
export const isAudioVoice = (v: unknown): v is AudioVoice => typeof v === 'string' && Object.hasOwn(AUDIO_VOICES, v);

export type AudioOut = { ok: true; buf: Buffer; mime: string; text: string } | { ok: false; blocked: boolean; detail: string };

/** 머리 없는 PCM(16비트 · 한 줄) → WAV(뒤의 도구가 꼴을 스스로 읽게) */
function wavOf(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
/** 답 읽기(순수) — 소리 = 마지막 소리 칸 · 글 = 글 칸 전부(가사 · 짜임) */
export function readAudioAnswer(status: number, j: any): AudioOut {
  const code = String(j?.error?.code ?? j?.error?.status ?? '').toLowerCase();
  if (status < 200 || status >= 300) return { ok: false, blocked: BLOCK_CODES.includes(code), detail: `${status} ${code}`.trim() };
  const blocks: any[] = (Array.isArray(j?.steps) ? j.steps : []).filter((s: any) => s?.type === 'model_output').flatMap((s: any) => (Array.isArray(s.content) ? s.content : []));
  const audio = blocks.filter((c) => c?.type === 'audio' && typeof c.data === 'string' && c.data).pop();
  if (!audio) return { ok: false, blocked: BLOCK_CODES.includes(code), detail: `소리 없음 ${code || String(j?.status ?? '')}`.trim() };
  const raw = Buffer.from(audio.data, 'base64');
  const mime = String(audio.mime_type || '');
  const pcm = /l16|pcm/i.test(mime) && raw.subarray(0, 4).toString('latin1') !== 'RIFF';
  return { ok: true, buf: pcm ? wavOf(raw, Number(/rate=(\d+)/i.exec(mime)?.[1]) || 24000) : raw, mime: pcm ? 'audio/wav' : mime, text: blocks.filter((c) => c?.type === 'text').map((c) => String(c.text ?? '')).join('\n').trim() };
}

async function ask(body: Record<string, unknown>, ms: number): Promise<AudioOut> {
  try {
    const r = await fetch(URL_, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_API_KEY, 'Api-Revision': REVISION }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms),
    });
    return readAudioAnswer(r.status, await r.json().catch(() => null));
  } catch (e: any) {
    return { ok: false, blocked: false, detail: String(e?.name || e?.message || e).slice(0, 120) };
  }
}

/** 음악 한 곡(글 = 영어 지시문 · 가사는 그 안에 [Verse] 표로) */
export async function makeMusic(prompt: string): Promise<AudioOut> {
  const c = audioEngineConfig();
  return c ? ask({ model: c.music, input: prompt }, MUSIC_TIMEOUT_MS) : { ok: false, blocked: false, detail: '엔진 꺼짐' };
}

/** 한국어 목소리 한 줄 */
export async function makeVoice(text: string, voice: AudioVoice): Promise<AudioOut> {
  const c = audioEngineConfig();
  if (!c) return { ok: false, blocked: false, detail: '엔진 꺼짐' };
  const v = AUDIO_VOICES[voice];
  return ask({
    model: c.voice, input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: v.style }] }] }],
    response_format: { type: 'audio' }, generation_config: { speech_config: [{ voice: v.engine }] },
  }, VOICE_TIMEOUT_MS);
}
