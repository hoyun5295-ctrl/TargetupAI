/**
 * ★ 2026-12-28 C214 §14 음원 스튜디오 안내 흐름 — 예시 표 · 예시 악기 · 글 쓰기 판정(말로 쓴 값) · 예시 파일
 * 설계서 = docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §14-7
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { AUDIO_EXAMPLES, audioExampleOf, audioExamplesView } from '../../content/audio-examples';
import SOUNDS from '../../content/audio-example-sounds.json';
import { AUDIO_LIMITS, AUDIO_MOODS, audioFormOf, musicPromptOf, readAudioBrief, audioTextFlaws, readTextAsk, writeAudioText, type AudioTextAsk } from '../audio-studio';
import { cfQuantities, cfWritten } from '../video-cf';

const CO = '00000000-0000-4000-8000-000000000001';
const PUB = path.resolve(__dirname, '../../../../frontend/public/hub/audio');
const say = (key: string, list: string[]) => { const asked: string[] = []; let i = 0; const f = (async (o: any) => { asked.push(o.userMessage); return JSON.stringify({ [key]: list[Math.min(i++, list.length - 1)] }); }) as any; return Object.assign(f, { asked }); };
const ask = (o: Partial<AudioTextAsk> = {}) => ({ companyId: CO, kind: 'song' as const, brand: '소요', item: '울 니트', note: '', mood: 'bright' as const, example: null, ...o });

describe('예시 표', () => {
  it('열둘 = 종류마다 넷 · 느낌 · 목소리는 만들기 표에 있는 것 · 글은 만들기 칸을 그대로 통과 · 표지 그림 있음', () => {
    expect(AUDIO_EXAMPLES).toHaveLength(12);
    for (const k of ['song', 'bgm', 'voice']) expect(AUDIO_EXAMPLES.filter((e) => e.kind === k)).toHaveLength(4);
    expect(new Set(AUDIO_EXAMPLES.map((e) => e.id)).size).toBe(12);
    for (const e of AUDIO_EXAMPLES) {
      const b = e.kind === 'voice' ? { text: e.text, voice: e.voice } : { mood: e.mood, brand: e.brand, note: '', lyrics: e.kind === 'song' ? e.text : undefined };
      expect(readAudioBrief(e.kind, { ...b, ex: e.id }), e.id).toMatchObject({ ok: true, value: { ex: e.id } });
      expect(fs.existsSync(path.join(PUB, `${e.id}.webp`)), e.id).toBe(true);
      if (e.kind === 'song') expect(e.text).toMatch(/^\[앞부분\]\n[^[]+\n\n\[후렴\]\n/);
    }
  });
  it('소리가 있는 예시만 화면에 나감 · 나간 것은 파일 · 길이 · 파형이 다 있음 · 엔진에 넘기는 글은 안 나감', () => {
    const v = audioExamplesView();
    expect(v.map((e) => e.id)).toEqual(AUDIO_EXAMPLES.filter((e) => (SOUNDS as any)[e.id]).map((e) => e.id));
    for (const e of v) {
      expect(fs.existsSync(path.join(PUB, `${e.id}.mp3`)), e.id).toBe(true);
      expect(e.seconds).toBeGreaterThan(3);
      expect(e.peaks).toHaveLength(60);
    }
    expect(JSON.stringify(audioFormOf())).not.toMatch(/"sound"|"chars"/);
  });
});

describe('예시 그대로 만들기', () => {
  const e = AUDIO_EXAMPLES.find((x) => x.kind === 'bgm') as any;
  const b = { kind: 'bgm' as const, mood: e.mood, note: '', ex: e.id };
  it('예시 느낌 그대로 = 세 곡 다 예시 악기 · 짜임은 서로 다름', () => {
    const p = [1, 2, 3].map((n) => musicPromptOf(b, n));
    expect(p.every((x) => x.includes(e.sound))).toBe(true);
    expect(new Set(p).size).toBe(3);
  });
  it('느낌을 바꿈 · 예시 없음 · 표에 없는 예시 = 느낌 표의 악기', () => {
    const other = Object.keys(AUDIO_MOODS).find((m) => m !== e.mood) as any;
    expect(musicPromptOf({ ...b, mood: other }, 1)).toContain(AUDIO_MOODS[other as keyof typeof AUDIO_MOODS].vary[0]);
    expect(musicPromptOf({ ...b, ex: undefined }, 2)).toContain(AUDIO_MOODS[e.mood as keyof typeof AUDIO_MOODS].vary[1]);
    expect(musicPromptOf({ ...b, ex: 'gone' }, 1)).not.toContain(e.sound);
  });
  it('칸 읽기 = 없는 예시 · 종류가 다른 예시는 없는 것으로(막지 않음) · 노래는 무엇을 알리는지도 적어 둠', () => {
    expect(readAudioBrief('bgm', { mood: 'calm', ex: 'gone' })).toEqual({ ok: true, value: { kind: 'bgm', mood: 'calm', note: '' } });
    expect(readAudioBrief('voice', { text: '안녕하세요', voice: 'warm', ex: e.id })).toEqual({ ok: true, value: { kind: 'voice', text: '안녕하세요', voice: 'warm' } });
    expect(readAudioBrief('song', { mood: 'calm', brand: '소요', item: ' 울  니트 ', lyrics: '소요' })).toMatchObject({ ok: true, value: { item: '울 니트' } });
    expect(readAudioBrief('song', { mood: 'calm', brand: '소요', item: 'a'.repeat(AUDIO_LIMITS.item + 1), lyrics: '소요' })).toMatchObject({ ok: false, field: 'item' });
    expect(audioExampleOf('toString', 'bgm')).toBeNull();
  });
  it('가사의 앞부분 · 후렴 표시는 엔진 말로 바꿔 넘김 · 가사는 그대로', () => {
    const p = musicPromptOf({ kind: 'song', mood: 'city', brand: '소요', note: '', lyrics: '[앞부분]\n찬바람\n\n[후렴]\n소요 소요' }, 1);
    expect(p).toContain('[Verse]\n찬바람\n\n[Chorus]\n소요 소요');
    expect(p).not.toMatch(/앞부분|후렴/);
  });
});

describe('말로 쓴 값 읽기', () => {
  it('만 뒤를 띄어 쓴 수 = 하나 · 만 앞뒤로 두 번 세지 않음', () => {
    expect(cfQuantities('삼만 오천 원 할인').map((q) => [q.value, q.unit])).toEqual([[35000, '원']]);
    expect(cfQuantities('오만 원 이상 구매 시 오천 원 할인').map((q) => q.value)).toEqual([50000, 5000]);
  });
  it('영상 대본의 끝 경계는 그대로(붙은 말은 음원만 읽음)', () => {
    expect(cfQuantities('오만원즉시할인')).toEqual([]);
    expect(cfQuantities('오만원즉시할인', true).map((q) => q.value)).toEqual([50000]);
  });
  it('숫자로 옮김 · 값이 아닌 말은 그대로', () => {
    expect(cfWritten('삼십 퍼센트 할인, 삼만 오천 원, 원 플러스 원, 투플러스원, 삼십프로세일')).toBe('30% 할인, 35000원, 1+1, 2+1, 30%세일');
    expect(cfWritten('배송비 영 원, 이자 영퍼센트, 아이폰 십육 프로')).toBe('배송비 0원, 이자 0%, 아이폰 16모델');
    for (const t of ['린넨 원피스 입고', '이 프로그램과 함께', '영원히 함께해요', '오월의 신부처럼', '천천히 걸어요', '이 분위기 그대로']) expect(cfWritten(t)).toBe(t);
  });
});

describe('가사 · 읽을 글 쓰기', () => {
  it('근거 없는 혜택 · 값 · 종류를 바꾼 혜택 · 혜택과 갈라진 값 = 걸림(순서 · 꾸밈말 · 줄바꿈과 상관없이)', () => {
    for (const [text, ground] of [
      ['오늘만 반값 할인', '니트'], ['원 플러스 원 행사', '니트'], ['삼십 퍼센트 할인', '니트'], ['특별 할인을 만나요', '니트'], ['사은품을 드려요', '니트'], ['두피가 치료되는 소요', '니트'],
      ['오늘만 오만원즉시할인', '니트'], ['오만원추가할인', '니트'], ['오만원할인', '5만원 이상 구매 시 5천원 할인'], ['오만 원 할인', '5만원 이상 구매 시 5천원 할인'], ['삼만 오천 원 할인', '5천원 할인'],
      ['오늘만 삼십 퍼센트! 할인받으세요', '30% 적립'], ['삼십 퍼센트\n할인해요', '30% 적립'], ['할인해요\n삼십 퍼센트', '30% 적립'], ['회원 특별 할인! 최대 삼십 퍼센트!', '회원 최대 30% 적립'],
      ['십 퍼센트! 적립받으세요. 할인도 있어요', '5% 적립, 10% 할인'], ['삼십 퍼센트! 할인', '울 30% 니트'], ['오늘은 배송비 영 원', '니트'], ['영 퍼센트 이자로 드려요', '니트'], ['할부 이자 영퍼센트', '니트'], ['지금 십육 퍼센트 할인', '아이폰 16 프로 특별 할인'],
      ['십 프로! 적립해 드려요', '5% 적립, 10% 할인'], ['십 프로\n적립해 드려요', '5% 적립, 10% 할인'], ['십 프로! 적립해 드려요', '5% 적립 10% 할인'], ['십 퍼센트! 적립해 드려요', '할인 10% 적립 5%'],
      ['전 상품 십 프로! 적립해 드려요', '전 상품 10프로 할인, 5프로 적립'], ['전 상품 십 프로! 적립해 드려요', '전 상품 10프로 추가 할인, 5프로 적립'], ['전 상품 십 프로! 적립해 드려요', '전 상품 10프로 즉시 할인, 5프로 적립'],
      ['스프링 노트 십 프로 적립해 드려요', '스프링 노트 10% 할인, 5% 적립'], ['아이폰 십 프로 적립해 드려요', '아이폰 10% 할인, 5% 적립'], ['전 상품 십 프로\n적립해 드려요', '전 상품 10프로 할인, 5프로 적립'], ['지금 십육 퍼센트 할인', '아이폰 16 프로 할인 행사'], ['지금 십육 프로 할인', '아이폰 16 프로 할인 행사'], ['아이폰 십칠 프로 할인', '아이폰 16 프로 할인 행사'], ['지금 십육 퍼센트 할인', '아이폰 16 Pro 할인 행사'], ['지금 십칠 프로 할인', 'iPhone 17 Pro 할인 행사'], ['아이폰 십육, 십 프로 적립해 드려요', '아이폰 16, 10프로 할인, 5프로 적립'], ['아이폰 십육! 십 프로 적립해 드려요', '아이폰 16 · 10프로 할인 · 5프로 적립'], ['지금 십오 퍼센트 할인해 드려요', '아이폰 13/14/15 프로 할인 행사'], ['지금 십삼 퍼센트 할인해 드려요', '아이폰 13/14/15 프로 할인 행사'], ['지금 십칠 퍼센트 할인해 드려요', '아이폰 16프로/17프로 할인 행사'], ['지금 십칠 퍼센트 할인해 드려요', '아이폰 16/16프로, 17/17프로 할인 행사'], ['지금 십칠 퍼센트 할인해 드려요', '아이폰 16프로 및 17프로 할인 행사'], ['지금 십칠 퍼센트 할인해 드려요', '아이폰 16프로 또는 17프로 할인 행사'], ['지금 십칠 퍼센트 할인해 드려요', '아이폰 16프로랑 17프로 할인 행사'], ['지금 십칠 퍼센트 할인해 드려요', '아이폰 16이랑 17프로 할인 행사'], ['지금 삼 퍼센트 할인해 드려요', '갤럭시 버즈 2 프로, 3 프로 할인 행사'], ['지금 삼 퍼센트 할인해 드려요', '버즈2 프로 · 버즈3 프로 할인'], ['아이폰 십육 프로, 십 프로 할인해 드려요', '아이폰 16 프로\n10대 한정 할인'], ['아이폰 십육 프로, 십 프로 할인해 드려요', '아이폰 16 프로 10월 할인 행사'], ['지금 십칠 퍼센트 할인해 드려요', '아이폰 16, 17 프로 할인'], ['지금 십일 퍼센트 할인해 드려요', '아이폰 십일, 십일 프로 할인 행사'], ['아이폰 십육 프로, 십 프로 적립해 드려요', '아이폰 16 프로, 10프로 할인, 5프로 적립'], ['지금 십오 퍼센트 할인해 드려요', '아이폰 십오와 십오 프로 할인 행사'], ['회원 적립/십 프로 할인', '회원 적립, 할인 행사'], ['아이폰 십육, 십 프로 적립해 드려요', '아이폰 십육, 십 프로 할인, 오 프로 적립'], ['아이폰 십육, 십 프로 적립해 드려요', '아이폰 16 / 10프로 할인 / 5프로 적립'], ['적립도 할인도 모두 십 프로!', '5% 적립. 10% 할인'],
      ['십 퍼센트! 적립해 드려요', '5퍼센트 적립, 10퍼센트 할인'], ['십 퍼센트! 적립해 드려요', '5프로 적립, 10프로 할인'], ['십 퍼센트! 적립해 드려요', '５％ 적립, １０％ 할인'], ['적립도 할인도 모두 십 퍼센트!', '5% 적립. 10% 할인'], ['할인과 적립을 십 퍼센트씩 드려요', '5% 적립. 10% 할인'], ['오천 원 쿠폰에, 적립도 할인도 모두 십 퍼센트!', '5000원 쿠폰. 5% 적립. 10% 할인'], ['삼십 퍼센트 할인', '전 상품 30%'],
    ] as const) expect(audioTextFlaws(text, ground), `${text} ← ${ground}`).not.toEqual([]);
  });
  it('근거에 있는 혜택 · 가격 · 날짜는 소리 내는 글로 써도 통과', () => {
    for (const [text, ground] of [
      ['삼십 퍼센트 할인', '전 상품 30% 할인'], ['전 상품 최대 삼십 퍼센트 할인', '전 상품 최대 30% 할인'], ['삼십프로세일', '30% 할인'], ['원 플러스 원 행사', '1+1 행사'],
      ['오만 원 이상 구매하시면\n오천 원 할인해 드려요', '5만원 이상 구매 시 5천원 할인'], ['첫 구매 쿠폰 오천 원', '첫 구매 쿠폰 5,000원'],
      ['오 퍼센트 적립! 십 퍼센트 할인!', '5% 적립. 10% 할인'], ['오 퍼센트 적립해 드려요. 십 퍼센트 할인도 있어요', '5% 적립, 10% 할인'],
      ['아메리카노 이천오백 원. 케이크도 할인해요', '아메리카노 2,500원, 케이크 할인'], ['울 삼십 퍼센트, 포근한 니트', '울 30% 니트'],
      ['이번 주 토요일 오전 열한 시', '이번 주 토요일 오전 11시'], ['감사 세일 시작해요', '겨울 감사 세일'], ['오늘의 포인트는 소매 끝', '니트'], ['영원히 함께, 영원을 담은 니트', '니트'], ['십 퍼센트 할인, 오 퍼센트 적립', '5퍼센트 적립, 10프로 할인'], ['배송비 영 원', '배송비 0원'], ['아이폰 십육 프로 특별 할인', '아이폰 16 프로 특별 할인'], ['아이폰 십육 프로, 지금 할인 중이에요', '아이폰 16 프로 할인 행사'], ['아이폰 십육 프로를 지금 만나 보세요', '아이폰 16 프로 할인 행사'], ['아이폰 십육 프로 맥스, 십육 프로 할인', '아이폰 16 프로 맥스 16프로 할인'],
      ['오 퍼센트 적립 십 퍼센트 할인', '5% 적립 10% 할인'], ['전 상품 십 프로 추가 할인', '전 상품 10프로 추가 할인'], ['스프링 노트 십 프로 할인', '스프링 노트 10% 할인'], ['버즈 삼 프로 할인 중', '버즈3 프로 할인 행사'], ['아이폰 십육 프로를 만나 보세요', '아이폰 16 Pro'], ['아이폰 십육 프로 맥스, 지금 할인해요', 'iPhone 16 Pro Max 할인'], ['갤럭시 버즈 삼 프로', 'Galaxy Buds3 Pro'], ['아이폰 십육 프로 맥스를 만나 보세요', 'iPhone 16 ProMax'], ['아이폰 십삼 프로부터 만나 보세요', '아이폰 13/14/15 프로 할인 행사'], ['아이폰 십육 프로와 십칠 프로를 만나 보세요', '아이폰 16프로/17프로 할인 행사'], ['아이폰 십육 프로와 십칠 프로를 만나 보세요', '아이폰 16프로 및 17프로 할인 행사'], ['아이폰 십육 프로랑 십칠 프로, 지금 할인해요', '아이폰 16프로 또는 17프로 할인 행사'], ['갤럭시 버즈 삼 프로, 지금 할인해요', '갤럭시 버즈 2 프로 / 3 프로 할인 행사'], ['아이폰 십육 프로, 열 대만 할인해요', '아이폰 16 프로\n10대 한정 할인'], ['아이폰 십칠 프로, 지금 할인 중이에요', '아이폰 16/16프로, 17/17프로 할인 행사'], ['지금 십 퍼센트 할인', '아이폰 13, 10프로 할인'], ['아이폰 삼십 퍼센트 할인', '아이폰 30프로 할인'], ['아이폰, 지금 십 퍼센트 할인', '아이폰\n10프로 할인'], ['버즈 십 퍼센트 할인', '버즈 10프로 할인'], ['지금 십오 퍼센트 할인', '아이폰\n15프로 할인'], ['삼십 퍼센트 할인', '아이폰 17 프로 30프로 할인'], ['아이폰 십칠 프로, 지금 할인 중이에요', '아이폰 16 프로맥스/17 프로 할인 행사'], ['아이폰 십육 프로, 십 프로 할인해 드려요', '아이폰 16 프로, 10프로 할인, 5프로 적립'], ['아이폰 십칠 프로 사전 예약', '아이폰 16, 17 프로 사전 예약'], ['아이폰 십오 프로를 만나 보세요', '아이폰 십오와 십오 프로 할인 행사'], ['아이폰 십칠 프로를 만나 보세요', '아이폰 십육/십칠 프로 할인 행사'], ['아이폰 십오 프로, 지금 할인 중이에요', '아이폰 13/14/15 프로 할인 행사'], ['아이폰 십육 프로맥스를 소개합니다', 'iPhone16ProMax'], ['아이폰 십육, 십 프로 할인해 드려요', '아이폰 16, 10프로 할인, 5프로 적립'], ['아이폰 십칠과 십칠 프로를 만나 보세요', '아이폰 17/17 Pro'], ['아이폰 십칠 프로 사전 예약', '아이폰 17 · 17 프로 사전 예약'], ['전 상품 십 프로 할인, 오 프로 적립', '전 상품 10프로 할인, 5프로 적립'], ['울 삼십 퍼센트, 포근한 니트. 이번 주 할인해요', '울 30% 니트\n이번 주 할인'], ['할부 이자 영퍼센트', '할부 이자 0%'], ['적립도 되고 할인도 되는 소요', '적립 가능, 할인 행사'], ['오천 원 할인 쿠폰을 드려요', '5,000원 할인 쿠폰'], ['오천 원 쿠폰, 오 퍼센트 적립, 십 퍼센트 할인', '5000원 쿠폰, 5% 적립, 10% 할인'],
      ['오천 원 할인 쿠폰, 카드 오 퍼센트 할인, 십 퍼센트 포인트 적립', '5000원 할인 쿠폰, 카드 5% 할인, 10% 포인트 적립'], ['겨울 할인 행사, 전 상품 삼십 퍼센트 할인, 회원 오 퍼센트 적립', '겨울 할인 행사, 전 상품 30% 할인, 회원 5% 적립'], ['린넨 원피스와 함께', '니트'],
    ] as const) expect(audioTextFlaws(text, ground), `${text} ← ${ground}`).toEqual([]);
  });
  it('예시 글 자체도 이 판정을 지남(근거 = 그 예시의 이름 · 보기)', () => {
    for (const e of AUDIO_EXAMPLES) if (e.kind !== 'bgm') expect(audioTextFlaws(e.text, [e.brand, e.hint, e.title].join('\n')), e.id).toEqual([]);
  });
  it('다시 쓸 때 걸린 말을 알려 줌 · 두 번 다 걸리면 무엇을 적어야 하는지 안내 · 못 쓰면 다시 누르라고', async () => {
    const call = say('lyrics', ['[후렴]\n오늘만 반값 할인', '[후렴]\n소요 소요']);
    expect(await writeAudioText(ask(), call)).toEqual({ ok: true, text: '[후렴]\n소요 소요' });
    expect(call.asked[1]).toContain('반값');
    expect(await writeAudioText(ask(), say('lyrics', ['[후렴]\n삼십 퍼센트 할인']))).toEqual({ ok: false, message: expect.stringMatching(/30% 할인.*쉼표로 나눠/) });
    expect(await writeAudioText(ask(), say('lyrics', ['']))).toEqual({ ok: false, message: '가사를 쓰지 못했어요. 다시 눌러 주세요.' });
    expect(await writeAudioText(ask({ kind: 'voice' }), (async () => { throw new Error('x'); }) as any)).toEqual({ ok: false, message: '읽을 글을 쓰지 못했어요. 다시 눌러 주세요.' });
  });
  it('자료 = 브랜드 · 알릴 것 · 꼭 넣을 말 · 예시 쓰임새 · 나레이션 글자 수', async () => {
    const e = AUDIO_EXAMPLES.find((x) => x.id === 'voice-event') as any;
    const call = say('text', ['소요에서 만나요.']);
    await writeAudioText(ask({ kind: 'voice', note: '토요일', example: e }), call);
    for (const w of ['소요', '울 니트', '토요일', e.title, `"글자수":${e.chars}`]) expect(call.asked[0]).toContain(w);
  });
  it('칸 = 브랜드 · 무엇을 알리는지 필수 · 노래만 느낌 필수 · 길이는 칸 이름으로 알려 줌', () => {
    const no = (b: any) => { const r = readTextAsk(b); return r.ok ? 'ok' : r.field; };
    expect(no({ kind: 'bgm', brand: '소요', item: '니트' })).toBe('kind');
    expect(no({ kind: 'song', item: '니트', mood: 'calm' })).toBe('brand');
    expect(no({ kind: 'song', brand: '소요', item: ' ', mood: 'calm' })).toBe('item');
    expect(no({ kind: 'song', brand: '소요', item: '니트' })).toBe('mood');
    expect(no({ kind: 'voice', brand: '소요', item: '니트', note: 'a'.repeat(81) })).toBe('note');
    expect(readTextAsk({ kind: 'voice', brand: '소요', item: '니트', ex: 'voice-store' })).toMatchObject({ ok: true, value: { example: { id: 'voice-store' } } });
    expect(readTextAsk({ kind: 'voice', brand: '소요', item: '니트', ex: 'song-new' })).toMatchObject({ ok: true, value: { example: null } });
  });
});

it('같은 말을 되풀이한 긴 글도 바로 끝남', () => {
  const t0 = Date.now();
  for (const w of ['이랑', '이나', '일이', '와 ', '16/', '프로', '16 프로, ']) { const s = `아이폰 ${w.repeat(150)}x 17프로`; audioTextFlaws(s, s); audioTextFlaws(s, `아이폰 ${w.repeat(150)}`); }
  expect(Date.now() - t0).toBeLessThan(1500);
});

it('시도 열쇠 = 로그아웃 때 지우는 목록에 있음 · 이름은 지문(가사 · 글을 그대로 남기지 않음)', () => {
  const FE = path.resolve(__dirname, '../../../../frontend/src');
  const lib = fs.readFileSync(path.join(FE, 'lib/audio-studio.ts'), 'utf8');
  expect(fs.readFileSync(path.join(FE, 'utils/session-data.ts'), 'utf8')).toMatch(/PREFIX_KEYS = \[[^\]]*'audio-try-'/);
  expect(lib.match(/sessionStorage\.\w+\([^)]*/g)).toEqual(['sessionStorage.getItem(name', 'sessionStorage.setItem(name, key', 'sessionStorage.removeItem(name']);
  expect(lib).toMatch(/const name = `audio-try-\$\{Array\.from\(new Uint8Array\(hash\)/);
});

it('예시 표 · 화면 표에 모델 이름 · 실제 상표 없음', () => {
  const t = JSON.stringify([AUDIO_EXAMPLES, audioFormOf()]);
  expect(t).not.toMatch(/lyria|gemini|elevenlabs|빈폴/i);
});
