/**
 * ★ 2026-12-28 C214 CT 음원 스튜디오 일(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §6 · 예시 · 글 쓰기 = §14)
 *
 * 진실 = ai_audio_jobs 한 줄(원장 블록 C214-DDL-1) · 종류 셋(배경음악 · 브랜드 노래 = 세 곡 · 나레이션 = 하나).
 *   - 접수 admitAudioJob = 회사 잠금 한 트랜잭션(같은 시도 키 = 그 일 · 만드는 중 = 409 · 잔액 문)
 *   - 일꾼 stepAudioJob = 빠진 곡만 만듦 → 저장 + 차감 한 트랜잭션 · 끝나는 길은 여기 하나(잔액 부족 · 30분 · 못 만듦 = 0크레딧)
 *   - 곡 하나의 완료 = 완료표 take-N.json(makeTake · 다 만들고 확인한 뒤 맨 끝에 이름 바꾸기) · 세기 · 이어서 하기 · 차감이 이것만 읽는다
 * 세 곡이 다 나왔을 때만 차감 · 덜 나옴 = 나온 곡은 주고 0크레딧.
 */
import crypto from 'crypto';
import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import type { Response } from 'express';
import { pool, query } from '../config/database';
import { audioExampleOf, audioExamplesView, type AudioExample } from '../content/audio-examples';
import { callAIWithFallback } from '../services/ai';
import { checkCredit, settleCreditInTx, InsufficientCreditError } from './ai-credit';
import { getCreditCost } from './ai-credit-calc';
import { AUDIO_VOICES, audioEngineConfig, isAudioVoice, makeMusic, makeVoice, type AudioOut, type AudioVoice } from './audio-engine';
import { composeVoicePrompt } from './brand-voice-prompt';
import { cfEnvelope, cfPeaks, copyAudio, cutMusic15 } from './cf-sound';
import { resolveCopyIntent } from './copy-content-type';
import { benefitAtoms, claimsInventedEfficacy, findInventedBenefits, findNewNumbers, EFFICACY_PROMPT_RULES } from './copy-benefit-detector';
import { UserFacingError } from './http-error';
import { aiZonePlanBlockedFor } from './plan-guard';
import { alertPassFailures, type PassFailure } from './system-alert';
import { cfWritten, jsonOf } from './video-cf';
import { cfToolsOk } from './video-cf-tools';

export type AudioKind = 'bgm' | 'song' | 'voice';
export const AUDIO_PRICE_KEY: Record<AudioKind, string> = { bgm: 'audio-studio-tracks', song: 'audio-studio-tracks', voice: 'audio-studio-voice' };
export const AUDIO_TAKES: Record<AudioKind, number> = { bgm: 3, song: 3, voice: 1 };
export const AUDIO_LIMITS = { note: 80, brand: 20, item: 30, lyrics: 400, text: 300 } as const;
const BASE = path.resolve(process.env.AUDIO_STUDIO_PATH || './uploads/audio-studio');
const GIVE_UP_MS = 30 * 60_000;
const MAX_TRIES = 3;

/** 느낌(화면 이름 · 엔진 글 · 세 곡의 다른 점) */
export const AUDIO_MOODS = {
  calm: { ko: '잔잔한', en: 'calm, tender and unhurried, soft morning feeling', vary: ['felt piano with light acoustic guitar', 'warm electric piano with soft pads and gentle brushes', 'nylon guitar with airy strings'] },
  bright: { ko: '밝고 경쾌한', en: 'bright, light-footed and cheerful, easy to hum', vary: ['acoustic guitar, hand claps and a bouncy bass', 'plucky synths with crisp drums', 'ukulele, glockenspiel and soft drums'] },
  city: { ko: '세련된', en: 'stylish, confident city-pop groove, clean and modern', vary: ['clean funk guitar, round bass and tight drums', 'smooth electric piano, deep bass and crisp hats', 'muted guitar, analog synth and a steady beat'] },
  warm: { ko: '따뜻한', en: 'warm, heartfelt and hopeful, gently building', vary: ['piano, strings and soft drums', 'acoustic guitar, cello and light percussion', 'warm organ, piano and brushed drums'] },
  cute: { ko: '귀여운', en: 'playful, cute and witty, with small surprising sounds', vary: ['pizzicato strings, toy piano and finger snaps', 'marimba, whistles and light drums', 'bouncy synth, music box and claps'] },
  power: { ko: '힘 있는', en: 'energetic, bold and driving, made for a big sale announcement', vary: ['punchy drums, electric guitar and bass', 'big electronic drums with bright synth stabs', 'stomps, claps and brass hits'] },
} as const;
export type AudioMood = keyof typeof AUDIO_MOODS;
const isMood = (v: unknown): v is AudioMood => typeof v === 'string' && Object.hasOwn(AUDIO_MOODS, v);

export const AUDIO_MSG = {
  NOT_READY: '준비 중인 기능이에요.',
  BUSY: '지금 만드는 음원이 끝나면 다시 눌러 주세요.',
  FAILED: '음원을 만들지 못했어요. 크레딧은 빠지지 않았어요. 다시 만들어 주세요.',
  BLOCKED: '특정 가수나 이미 있는 곡과 비슷한 음악은 만들 수 없어요. 느낌으로 바꿔 적어 주세요. 크레딧은 빠지지 않았어요.',
  CREDIT_SHORT: '크레딧이 모자라 음원을 저장하지 못했어요. 크레딧은 빠지지 않았어요.',
  GONE: '음원을 찾지 못했어요. 다시 골라 주세요.',
} as const;
/** 음원 일 거절(상태 · 코드 · 사람 문장) */
export class AudioStudioError extends UserFacingError {}

/** 만들기 칸 — ex = 고른 예시 id(그 예시의 악기로 만듦 · 없음 = 느낌 표) */
export type AudioBrief =
  | { kind: 'bgm'; mood: AudioMood; note: string; ex?: string }
  | { kind: 'song'; mood: AudioMood; brand: string; item?: string; note: string; lyrics: string; ex?: string }
  | { kind: 'voice'; text: string; voice: AudioVoice; ex?: string };
export interface AudioTake { n: number; file: string; cut: string | null; bytes: number; seconds: number; peaks: number[] }
export interface AudioJobRow {
  id: string; company_id: string; user_id: string | null; kind: AudioKind; attempt_key: string; state: 'making' | 'saved' | 'failed';
  title: string; brief: AudioBrief; takes: AudioTake[]; credits: number; error_code: string | null; error_text: string | null; tries: number;
  holder: string | null; lease_until: string | null; created_at: string; ended_at: string | null;
}

/** 준비 = 엔진 ENV 둘 + 단가 둘 > 0 + ffmpeg */
export async function isAudioStudioReady(): Promise<boolean> {
  return !!audioEngineConfig() && getCreditCost(AUDIO_PRICE_KEY.bgm) > 0 && getCreditCost(AUDIO_PRICE_KEY.voice) > 0 && cfToolsOk();
}
/** 문 하나 = AI 존 요금제 문 → 엔진 준비 · 막히면 응답을 보내고 true */
export async function audioStudioGate(companyId: string, user: any, res: Response): Promise<boolean> {
  if (await aiZonePlanBlockedFor(companyId, user, res)) return true;
  if (await isAudioStudioReady()) return false;
  res.status(403).json({ success: false, error: AUDIO_MSG.NOT_READY, code: 'AUDIO_NOT_READY' });
  return true;
}
/** 화면 칸 표(느낌 · 목소리 · 길이 · 예시) */
export const audioFormOf = () => ({
  limits: AUDIO_LIMITS,
  moods: Object.entries(AUDIO_MOODS).map(([id, m]) => ({ id, ko: m.ko })),
  voices: Object.entries(AUDIO_VOICES).map(([id, v]) => ({ id, ko: v.ko })),
  examples: audioExamplesView(),
});

const line = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const lines = (v: unknown) => (typeof v === 'string' ? v.replace(/\r/g, '').split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim() : '');
const len = (s: string) => Array.from(s).length;
type Read<T> = { ok: true; value: T } | { ok: false; field: string; message: string };
/** 만들기 칸 꼴 · 판정 자리 하나 */
export function readAudioBrief(kind: unknown, raw: unknown): Read<AudioBrief> {
  const b = (raw && typeof raw === 'object' ? raw : {}) as any;
  const no = (field: string, message: string): Read<AudioBrief> => ({ ok: false, field, message });
  const e = audioExampleOf(b.ex, kind);   // 표에 없음 · 종류가 다름 = 없는 것으로(예시를 바꾼 뒤 옛 음원을 다시 만들어도 막지 않음)
  const ex = e ? { ex: e.id } : {};
  if (kind === 'voice') {
    const text = lines(b.text);
    if (!text) return no('text', '읽을 글을 적어 주세요.');
    if (len(text) > AUDIO_LIMITS.text) return no('text', `${AUDIO_LIMITS.text}자까지 읽을 수 있어요.`);
    return isAudioVoice(b.voice) ? { ok: true, value: { kind: 'voice', text, voice: b.voice, ...ex } } : no('voice', '목소리를 골라 주세요.');
  }
  if (kind !== 'bgm' && kind !== 'song') return no('kind', '만들 음원을 골라 주세요.');
  if (!isMood(b.mood)) return no('mood', '느낌을 골라 주세요.');
  const note = line(b.note);
  if (len(note) > AUDIO_LIMITS.note) return no('note', `${AUDIO_LIMITS.note}자까지 써 주세요.`);
  if (kind === 'bgm') return { ok: true, value: { kind: 'bgm', mood: b.mood, note, ...ex } };
  const brand = line(b.brand);
  const item = line(b.item);
  const lyrics = lines(b.lyrics);
  if (!brand) return no('brand', '브랜드 이름을 적어 주세요.');
  if (len(brand) > AUDIO_LIMITS.brand) return no('brand', `브랜드 이름은 ${AUDIO_LIMITS.brand}자까지예요.`);
  if (len(item) > AUDIO_LIMITS.item) return no('item', `무엇을 알리는지는 ${AUDIO_LIMITS.item}자까지예요.`);
  if (!lyrics) return no('lyrics', '가사를 먼저 만들어 주세요.');
  if (len(lyrics) > AUDIO_LIMITS.lyrics) return no('lyrics', `가사는 ${AUDIO_LIMITS.lyrics}자까지예요.`);
  return { ok: true, value: { kind: 'song', mood: b.mood, brand, ...(item ? { item } : {}), note, lyrics, ...ex } };
}
export const audioTitleOf = (b: AudioBrief): string => (b.kind === 'bgm' ? `${AUDIO_MOODS[b.mood].ko} 배경음악` : b.kind === 'song' ? `${b.brand}${b.item ? ` ${b.item}` : ''} 노래` : `${Array.from(b.text.replace(/\s+/g, ' ')).slice(0, 18).join('')}${len(b.text) > 18 ? '…' : ''}`);

const END = 'End with one clear final hit and stop, no fade-out.';
/** 고른 예시 그대로 만들 때 세 곡의 다른 점(악기는 예시 것 · 짜임만) */
const EXAMPLE_TWIST = ['', ', arranged a little sparser and more intimate', ', arranged a little fuller and livelier'];
/** 엔진에 넘기는 음악 글 — n = 몇 번째 곡 · 예시 느낌 그대로 = 예시의 악기 · 느낌을 바꿈 · 예시 없음 = 느낌 표의 악기 · 노래 = 가사 그대로(앞부분 · 후렴 표시만 엔진 말로) */
export function musicPromptOf(b: Extract<AudioBrief, { kind: 'bgm' | 'song' }>, n: number): string {
  const m = AUDIO_MOODS[b.mood];
  const e = audioExampleOf(b.ex, b.kind);
  const sound = e && e.kind !== 'voice' && e.mood === b.mood ? `${e.sound}${EXAMPLE_TWIST[(n - 1) % 3]}` : m.vary[(n - 1) % 3];
  const note = b.note ? ` Notes from the brand, in Korean: ${b.note.replace(/["“”]/g, '')}.` : '';
  if (b.kind === 'bgm') return `Instrumental only, no vocals, no speech. Background music for a Korean brand commercial, about 45 seconds. ${m.en}. Instruments: ${sound}. Leave space for a narrator, a clear melody from the first second.${note} ${END}`;
  return `A short Korean advertising jingle sung in natural native Korean, about 45 seconds. ${m.en}. Instruments: ${sound}. ${n % 2 ? 'A bright female voice' : 'A friendly male voice'}, every word clear and easy to follow, the singing starts within three seconds. Sing exactly these Korean lyrics and add no other words. The last line is the brand name, sung once more at the end.${note} ${END}\n\n${b.lyrics.replace(/\[앞부분\]/g, '[Verse]').replace(/\[후렴\]/g, '[Chorus]')}`;
}

const LYRICS_SYSTEM = `너는 한국 광고 노래(CM송) 작사가다. 브랜드 이름이 귀에 남는 짧은 가사를 쓴다. JSON 하나만 낸다: {"lyrics": 가사}
- 꼴 = [앞부분] 한 줄 다음에 네 줄, 빈 줄, [후렴] 한 줄 다음에 네 줄. 노랫말 한 줄은 12음절 안쪽으로 짧고 쉽게.
- 자료의 「알릴것」이 무엇인지 앞부분에서 알 수 있게 쓴다. 「쓰임새」에 맞는 장면으로 시작한다.
- 브랜드 이름은 [후렴] 에 두 번, 맨 마지막 줄은 브랜드 이름으로 끝난다. 브랜드 이름은 부르는 소리대로 한글로 쓴다.
- 숫자 · 영문 · 기호는 쓰지 않는다. 자료에 있는 할인율과 금액은 소리 나는 대로 한글로, 무슨 혜택인지와 같은 줄에 쓴다(삼십 퍼센트 할인). 자료에 없는 할인 · 혜택 · 기간 · 순위 · 효능은 쓰지 않는다. 이미 있는 노래의 가사 · 가수 이름을 쓰지 않는다.
${EFFICACY_PROMPT_RULES}`;
const SCRIPT_SYSTEM = `너는 한국 매장 · 광고 나레이션 작가다. 성우가 소리 내어 읽을 짧은 글을 쓴다. JSON 하나만 낸다: {"text": 글}
- 자료의 「글자수」 안팎으로 쓴다. 한 문장은 짧게, 숨 쉬는 자리에 쉼표. 귀로 들어 바로 알아듣는 쉬운 말.
- 첫 문장은 「쓰임새」에 맞는 장면이나 인사로 시작하고, 「알릴것」이 무엇인지 분명히 말하고, 마지막은 브랜드 이름으로 끝난다.
- 괄호 · 이모지 · 특수 기호 · 영문은 쓰지 않는다. 자료에 없는 할인 · 혜택 · 기간 · 순위 · 효능 · 장소는 쓰지 않는다. 숫자는 소리 나는 대로 한글로 쓰고, 할인율과 금액은 무슨 혜택인지와 같은 줄에 붙여 쓴다(삼십 퍼센트 할인).
${EFFICACY_PROMPT_RULES}`;
export type AudioText = { ok: true; text: string } | { ok: false; message: string };
export interface AudioTextAsk { kind: 'song' | 'voice'; brand: string; item: string; note: string; mood: AudioMood; example: AudioExample | null }
/** 글 쓰기 칸 꼴 · 판정 자리 하나 */
export function readTextAsk(raw: unknown): Read<AudioTextAsk> {
  const b = (raw && typeof raw === 'object' ? raw : {}) as any;
  const no = (field: string, message: string): Read<AudioTextAsk> => ({ ok: false, field, message });
  if (b.kind !== 'song' && b.kind !== 'voice') return no('kind', '만들 음원을 골라 주세요.');
  const [brand, item, note] = [line(b.brand), line(b.item), line(b.note)];
  if (!brand) return no('brand', '브랜드 이름을 적어 주세요.');
  if (len(brand) > AUDIO_LIMITS.brand) return no('brand', `브랜드 이름은 ${AUDIO_LIMITS.brand}자까지예요.`);
  if (!item) return no('item', '무엇을 알리는지 적어 주세요.');
  if (len(item) > AUDIO_LIMITS.item) return no('item', `무엇을 알리는지는 ${AUDIO_LIMITS.item}자까지예요.`);
  if (len(note) > AUDIO_LIMITS.note) return no('note', `꼭 넣고 싶은 말은 ${AUDIO_LIMITS.note}자까지예요.`);
  if (b.kind === 'song' && !isMood(b.mood)) return no('mood', '느낌을 골라 주세요.');
  return { ok: true, value: { kind: b.kind, brand, item, note, mood: isMood(b.mood) ? b.mood : 'calm', example: audioExampleOf(b.ex, b.kind) } };
}
/** 글에 나온 혜택 낱말(세일 = 할인) */
const benefitWords = (t: string) => new Set([...t.matchAll(/할인|세일|적립|쿠폰|페이백|캐시백|증정|경품/g)].map((m) => (m[0] === '세일' ? '할인' : m[0])));
/**
 * 글 AI 가 쓴 글에서 고칠 것(없음 = []) — 말로 쓴 값을 숫자로 옮긴 뒤(cfWritten) 공용 판정 셋 + 소리 내는 글의 원칙 셋:
 *   근거에 없는 혜택 낱말은 쓰지 않는다 · 근거에서 혜택에 딸린 값은 무슨 혜택인지와 같은 줄에(「30% 적립」을 「삼십 퍼센트! 할인받으세요」로 바꾸지 않게) · 한 줄에 혜택이 둘이면 저마다 제 값이 붙음(「적립도 할인도 모두 십 퍼센트」 = 고칠 것)
 */
export function audioTextFlaws(text: string, source: string): string[] {
  const ground = cfWritten(source);
  const said = cfWritten(text.replace(/\[[^\]\n]*\]/g, ' '), ground);
  const words = benefitWords(ground);
  const known = benefitAtoms(ground);   // 애매하면 혜택 값으로 침(「5% 적립 10% 할인」의 10%) — 잘못 읽어도 다시 쓰기 한 번
  const alone = benefitAtoms(said).filter((a) => !a.cond && !a.kinds.size
    && known.some((k) => k.key === a.key && k.kinds.size) && !known.some((k) => k.key === a.key && !k.kinds.size && !k.cond));
  const shared = said.split(/[!?。\n;·/]|\.(?!\d)/).filter((c) => {
    const values = benefitAtoms(c).filter((a) => !a.cond);
    const kinds = [...benefitWords(c)].filter((w) => /할인|적립|페이백|캐시백/.test(w));
    return values.length > 0 && kinds.length > 1 && kinds.some((w) => !values.some((a) => a.kinds.has(w)));
  });
  return [...new Set([
    ...findInventedBenefits(said, ground), ...findNewNumbers(said, ground), ...(claimsInventedEfficacy(said, ground) ? ['효능 표현'] : []),
    ...[...benefitWords(said)].filter((w) => !words.has(w)), ...alone.map((a) => `${a.key} 뒤에 무슨 혜택인지 없음`), ...(shared.length ? ['혜택 둘에 값 하나'] : []),
  ])].slice(0, 3);
}
/**
 * 가사 · 읽을 글 쓰기(글 AI · 0크레딧 · 회사 목소리 = 영상 대본과 같은 길) — 근거에 없는 혜택 · 숫자 · 효능 = 까닭을 알려 한 번 다시 · 그래도 있으면 실패
 *   판정 = audioTextFlaws
 */
export async function writeAudioText(input: AudioTextAsk & { companyId: string; userId?: string | null }, call: typeof callAIWithFallback = callAIWithFallback): Promise<AudioText> {
  const song = input.kind === 'song';
  const e = input.example;
  const source = song ? 'audio-studio-lyrics' : 'audio-studio-script';
  const ground = [input.brand, input.item, input.note, e?.title].filter(Boolean).join('\n');
  const { system } = await composeVoicePrompt({ companyId: input.companyId, brandUserId: input.userId ?? null, producer: source, mode: 'write', scope: 'tone', kind: resolveCopyIntent({ isAd: true }).kind, basePrompt: song ? LYRICS_SYSTEM : SCRIPT_SYSTEM });
  const facts = JSON.stringify({ 브랜드: input.brand, 알릴것: input.item, 꼭넣을말: input.note || null, 쓰임새: e?.title ?? null, ...(song ? { 느낌: AUDIO_MOODS[input.mood].ko } : { 글자수: e?.kind === 'voice' ? e.chars : 80 }) });
  let bad: string[] = [];
  for (let i = 0; i < 2; i++) {
    const out = await call({
      system, userMessage: `자료(JSON):\n${facts}${bad.length ? `\n\n앞에 쓴 글에 자료와 맞지 않는 곳이 있었다(${bad.join(', ')}). 자료에 없는 말은 빼고, 할인율과 금액은 무슨 혜택인지와 같은 줄에 붙여 다시 쓴다.` : ''}`,
      maxTokens: 700, temperature: 0.8, companyId: input.companyId, userId: input.userId ?? undefined, source, noCache: true,
    }).catch(() => '');
    const j = jsonOf(out);
    const text = lines(song ? j?.lyrics : j?.text);
    if (!text || len(text) > (song ? AUDIO_LIMITS.lyrics : AUDIO_LIMITS.text) || (song && /[0-9]/.test(text))) continue;
    bad = audioTextFlaws(text, ground);
    if (!bad.length) return { ok: true, text };
  }
  const what = song ? '가사' : '읽을 글';
  return { ok: false, message: bad.length ? `적어 주신 말에 없는 혜택이나 숫자가 자꾸 들어가 ${what}${song ? '를' : '을'} 드리지 못했어요. 꼭 넣고 싶은 말에 「30% 할인」처럼 무엇을 얼마나 주는지, 둘이면 쉼표로 나눠 적어 주세요.` : `${what}${song ? '를' : '을'} 쓰지 못했어요. 다시 눌러 주세요.` };
}

// ── 접수 · 읽기 ───────────────────────────────────────────────────────────

export const audioDir = (companyId: string, id: string) => path.join(BASE, companyId, id);
const LEASE = `now() + interval '2 minutes'`;

export async function admitAudioJob(i: { companyId: string; userId: string | null; attemptKey: string; brief: AudioBrief }): Promise<{ jobId: string; existing: boolean }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('audio-studio:' || $1))`, [i.companyId]);
    const same = (await client.query(`SELECT id, company_id FROM ai_audio_jobs WHERE attempt_key = $1`, [i.attemptKey])).rows[0];
    if (same) {
      if (String(same.company_id) !== i.companyId) throw new AudioStudioError(409, 'TOKEN_MISMATCH', '다른 만들기의 토큰이에요.');
      await client.query('COMMIT');
      return { jobId: String(same.id), existing: true };
    }
    if ((await client.query(`SELECT 1 FROM ai_audio_jobs WHERE company_id = $1 AND state = 'making' LIMIT 1`, [i.companyId])).rows.length) throw new AudioStudioError(409, 'AUDIO_BUSY', AUDIO_MSG.BUSY);
    const key = AUDIO_PRICE_KEY[i.brief.kind];
    await checkCredit(i.companyId, getCreditCost(key), key);
    const id = crypto.randomUUID();
    await client.query(`INSERT INTO ai_audio_jobs (id, company_id, user_id, kind, attempt_key, title, brief) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [id, i.companyId, i.userId, i.brief.kind, i.attemptKey, audioTitleOf(i.brief), JSON.stringify(i.brief)]);
    await client.query('COMMIT');
    return { jobId: id, existing: false };
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (e?.code === '23505' && e.constraint === 'ai_audio_jobs_company_live_uq') throw new AudioStudioError(409, 'AUDIO_BUSY', AUDIO_MSG.BUSY);
    throw e;
  } finally { client.release(); }
}

export async function readAudioJob(companyId: string, id: string): Promise<AudioJobRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return null;
  return ((await query(`SELECT * FROM ai_audio_jobs WHERE id = $1 AND company_id = $2`, [id, companyId])).rows[0] as AudioJobRow) || null;
}
export async function listAudioJobs(companyId: string, ownerId: string | null, limit = 60): Promise<AudioJobRow[]> {
  return (await query(`SELECT * FROM ai_audio_jobs WHERE company_id = $1 AND ($2::uuid IS NULL OR user_id = $2::uuid) ORDER BY created_at DESC LIMIT $3`, [companyId, ownerId, limit])).rows as AudioJobRow[];
}
/** 화면 줄 */
export const audioJobView = (j: AudioJobRow) => ({
  id: j.id, kind: j.kind, state: j.state, title: j.title, brief: j.brief, credits: Number(j.credits) || 0,
  takes: (j.takes ?? []).map((t) => ({ n: t.n, seconds: t.seconds, bytes: t.bytes, peaks: t.peaks, hasCut: !!t.cut })), want: AUDIO_TAKES[j.kind],
  error: j.state === 'failed' ? { code: j.error_code, message: j.error_text } : null, createdAt: j.created_at, endedAt: j.ended_at,
});
/** 곡 파일(그 회사 · saved) · cut = 영상에 까는 15초 판 */
export function audioTakeFile(job: AudioJobRow, n: number, cut = false): string | null {
  const t = job.state === 'saved' ? (job.takes ?? []).find((x) => x.n === n) : undefined;
  const name = cut ? t?.cut : t?.file;
  if (!name) return null;
  const abs = path.join(audioDir(job.company_id, job.id), path.basename(name));
  return fs.existsSync(abs) ? abs : null;
}
/** 영상에 까는 음원(15초 판 · 담당자 = 자기 것만 · ownerId null = 회사 전체) · 없음 = 거절 */
export async function audioCutFor(companyId: string, ownerId: string | null, pick: { audioJobId: string; take: number }): Promise<{ abs: string; song: boolean; title: string }> {
  const job = await readAudioJob(companyId, pick.audioJobId);
  const abs = job && (ownerId === null || job.user_id === ownerId) ? audioTakeFile(job, pick.take, true) : null;
  if (!job || !abs) throw new AudioStudioError(404, 'AUDIO_GONE', AUDIO_MSG.GONE);
  return { abs, song: job.kind === 'song', title: job.title };
}
/** 지우기(만드는 중 = 거절 · 영상에 쓴 음원은 영상 폴더에 사본이 있어 영향 0) */
export async function deleteAudioJob(companyId: string, id: string): Promise<boolean> {
  const r = await query(`DELETE FROM ai_audio_jobs WHERE id = $1 AND company_id = $2 AND state <> 'making' RETURNING id`, [id, companyId]);
  if (!r.rows.length) return false;
  await fsp.rm(audioDir(companyId, id), { recursive: true, force: true }).catch(() => undefined);
  return true;
}

// ── 만들기 ────────────────────────────────────────────────────────────────

const takeSheet = (dir: string, n: number) => path.join(dir, `take-${n}.json`);
async function readTake(dir: string, n: number): Promise<AudioTake | null> {
  try {
    const t = JSON.parse(await fsp.readFile(takeSheet(dir, n), 'utf8')) as AudioTake;
    return t?.n === n && fs.existsSync(path.join(dir, t.file)) && (!t.cut || fs.existsSync(path.join(dir, t.cut))) ? t : null;
  } catch { return null; }
}
/** 받은 소리 → 곡 파일 + 15초 판 + 완료표(다 만들고 길이를 확인한 뒤 맨 끝에 표를 이름 바꾸기 · 도중에 끊기면 표가 없음 = 다시 만듦) */
export async function makeTake(dir: string, n: number, kind: AudioKind, buf: Buffer, mime: string): Promise<AudioTake> {
  const id = crypto.randomUUID().slice(0, 8);
  const mp3 = /mpeg|mp3/i.test(mime) || buf.subarray(0, 3).toString('latin1') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
  const raw = path.join(dir, `.raw-${id}.${mp3 ? 'mp3' : 'wav'}`);
  const file = `take-${n}-${id}.${mp3 ? 'mp3' : 'm4a'}`;
  const cut = kind === 'voice' ? null : `take-${n}-${id}-15.m4a`;
  try {
    await fsp.writeFile(raw, buf);
    const env = await cfEnvelope(raw);
    const seconds = Math.round(env.length * 0.05 * 10) / 10;
    if (seconds < (kind === 'voice' ? 0.5 : 20) || Math.max(...env, 0) < 0.01) throw new Error(`소리 길이 ${seconds}초`);
    await copyAudio(raw, path.join(dir, file), mp3);
    if (cut) {
      await cutMusic15(raw, path.join(dir, cut), env);
      const c = (await cfEnvelope(path.join(dir, cut))).length * 0.05;
      if (c < 14.8 || c > 15.3) throw new Error(`15초 판 길이 ${c}`);
    }
    const take: AudioTake = { n, file, cut, bytes: (await fsp.stat(path.join(dir, file))).size, seconds, peaks: cfPeaks(env) };
    await fsp.writeFile(path.join(dir, `.sheet-${id}`), JSON.stringify(take));
    await fsp.rename(path.join(dir, `.sheet-${id}`), takeSheet(dir, n));
    return take;
  } catch (e) {
    await Promise.all([file, cut].map((f) => (f ? fsp.rm(path.join(dir, f), { force: true }) : undefined))).catch(() => undefined);
    throw e;
  } finally { await fsp.rm(raw, { force: true }).catch(() => undefined); }
}

const HOLDER = `${os.hostname()}:${process.pid}:${Date.now()}`;
export async function claimAudioJob(holder = HOLDER): Promise<AudioJobRow | null> {
  const r = await query(
    `UPDATE ai_audio_jobs SET holder = $1, lease_until = ${LEASE}, updated_at = now()
      WHERE id = (SELECT id FROM ai_audio_jobs WHERE state = 'making' AND (lease_until IS NULL OR lease_until < now()) ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING *`, [holder]);
  return (r.rows[0] as AudioJobRow) || null;
}
const fail = (j: AudioJobRow, holder: string, code: string, text: string) =>
  query(`UPDATE ai_audio_jobs SET state = 'failed', error_code = $3, error_text = $4, credits = 0, ended_at = now(), lease_until = NULL, updated_at = now() WHERE id = $1 AND holder = $2 AND state = 'making'`, [j.id, holder, code, text]);

/** 저장 + 차감 한 트랜잭션(줄 잠금 = 이 일꾼이 아직 쥐고 있을 때만 · 다 나온 때만 차감) */
async function saveAudioJob(j: AudioJobRow, holder: string, takes: AudioTake[]): Promise<void> {
  const key = AUDIO_PRICE_KEY[j.kind];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (!(await client.query(`SELECT 1 FROM ai_audio_jobs WHERE id = $1 AND holder = $2 AND state = 'making' FOR UPDATE`, [j.id, holder])).rows.length) { await client.query('ROLLBACK'); return; }
    let credits = 0;
    if (takes.length === AUDIO_TAKES[j.kind]) {
      const cost = getCreditCost(key);
      const out = await settleCreditInTx(client, { companyId: j.company_id, cost, source: key, createdBy: j.user_id, idempotencyKey: `audio-studio:${j.id}` });
      credits = out === 'deducted' || out === 'duplicate' ? cost : 0;
    }
    await client.query(`UPDATE ai_audio_jobs SET state = 'saved', takes = $2::jsonb, credits = $3, ended_at = now(), lease_until = NULL, updated_at = now() WHERE id = $1`, [j.id, JSON.stringify(takes), credits]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally { client.release(); }
}

/** 걸음 하나 — 빠진 곡 만들기 → 저장 · 끝나는 길 = 저장 · 못 만듦 · 막힘 · 잔액 부족 · 접수 30분(DB 시각) · 그 밖의 던짐 = 부르는 쪽이 1분 뒤 다시 */
export async function stepAudioJob(j: AudioJobRow, holder = HOLDER, engine: { music: typeof makeMusic; voice: typeof makeVoice } = { music: makeMusic, voice: makeVoice }): Promise<void> {
  if (Date.now() - new Date(j.created_at).getTime() > GIVE_UP_MS) { await fail(j, holder, 'AUDIO_TIMEOUT', AUDIO_MSG.FAILED); throw new Error('접수 30분이 지나 차감 없이 끝냄'); }
  const dir = audioDir(j.company_id, j.id);
  await fsp.mkdir(dir, { recursive: true });
  const beat = setInterval(() => { query(`UPDATE ai_audio_jobs SET lease_until = ${LEASE} WHERE id = $1 AND holder = $2 AND state = 'making'`, [j.id, holder]).catch(() => undefined); }, 30_000);
  beat.unref?.();
  try {
    const want = AUDIO_TAKES[j.kind];
    const got = await Promise.all(Array.from({ length: want }, (_, i) => readTake(dir, i + 1)));
    const b = j.brief;
    let blocked = 0;
    const why: string[] = [];
    if (got.some((t) => !t)) {
      const tries = Number(j.tries) + 1;
      await query(`UPDATE ai_audio_jobs SET tries = $3 WHERE id = $1 AND holder = $2`, [j.id, holder, tries]);
      await Promise.all(got.map(async (t, i) => {
        if (t) return;
        const out: AudioOut = b.kind === 'voice' ? await engine.voice(b.text, b.voice) : await engine.music(musicPromptOf(b, i + 1));
        if (!out.ok) { if (out.blocked) blocked++; why.push(out.detail); return; }
        try { got[i] = await makeTake(dir, i + 1, j.kind, out.buf, out.mime); } catch (e: any) { why.push(String(e?.message || e).slice(0, 120)); }
      }));
      if (got.some((t) => !t) && tries < MAX_TRIES && blocked < got.filter((t) => !t).length) throw new Error(`곡 ${got.filter(Boolean).length}/${want} · ${why.slice(0, 2).join(' · ')}`);
    }
    const takes = got.filter((t): t is AudioTake => !!t);
    if (!takes.length) { await (blocked ? fail(j, holder, 'AUDIO_BLOCKED', AUDIO_MSG.BLOCKED) : fail(j, holder, 'AUDIO_FAILED', AUDIO_MSG.FAILED)); return; }
    try { await saveAudioJob(j, holder, takes); } catch (e) {
      if (!(e instanceof InsufficientCreditError)) throw e;
      await fail(j, holder, 'CREDIT_SHORT', AUDIO_MSG.CREDIT_SHORT);
    }
  } finally { clearInterval(beat); }
}

const running = new Set<string>();
const ALL_AT_ONCE = 3;
let lastSweep = 0;
/** 한 번 돌기 — 동시에 셋까지 · 접수 직후 한 번 + 15초마다 */
export async function audioStudioTick(): Promise<void> {
  if (!(await isAudioStudioReady())) return;
  const mine: Promise<void>[] = [];
  while (running.size < ALL_AT_ONCE) {
    const j = await claimAudioJob();
    if (!j) break;
    running.add(j.id);
    mine.push((async () => {
      try { await stepAudioJob(j); } catch (e: any) {
        await query(`UPDATE ai_audio_jobs SET lease_until = now() + interval '1 minute' WHERE id = $1 AND holder = $2 AND state = 'making'`, [j.id, HOLDER]).catch(() => undefined);
        const f: PassFailure[] = [{ companyId: j.company_id, error: `${j.kind} · ${String(e?.message || e).slice(0, 180)}`, key: `audio-studio:${j.id}` }];
        await alertPassFailures({ pass: 'audio-studio', title: '음원 스튜디오 일꾼', failures: f, total: 1, action: '서버 로그 · ai_audio_jobs 그 줄의 state · error_code 확인' }).catch(() => undefined);
      } finally { running.delete(j.id); }
    })());
  }
  await Promise.all(mine);
  if (Date.now() - lastSweep > 3_600_000) {
    lastSweep = Date.now();
    const old = await query(`SELECT id, company_id FROM ai_audio_jobs WHERE state = 'failed' AND ended_at < now() - interval '2 days' AND ended_at > now() - interval '9 days' ORDER BY ended_at LIMIT 200`);
    for (const r of old.rows) await fsp.rm(audioDir(String(r.company_id), String(r.id)), { recursive: true, force: true }).catch(() => undefined);
  }
}
let timer: NodeJS.Timeout | null = null;
export function startAudioStudioWorker(): void {
  if (timer) return;
  timer = setInterval(() => { audioStudioTick().catch((e) => { if (e?.code !== '42P01') console.error('[audio-studio] 일꾼', e?.message || e); }); }, 15_000);
  timer.unref?.();
}
