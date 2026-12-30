// replaces: none
/**
 * ★ §26-8 한빛 · 숏츠 CF 규칙(utils/video-cf.ts) — 단위 · 계약
 *   설계서 team-hanjullo docs/design.md §26-8 0 ⑥ ⑦ · A-2 · B-2 · B-3 · C · I
 *   수량 표(I) · 발음 꼴(결온 = 결혼 · 써마지 = 썸아지) · 대본 판정 · 컷 판정 · 조립(결온 v3 골격 · 오디오 절 글자) · 대본 대조 ·
 *   대사 관문 정답 표(1206 받아쓰기 기록 넷 = 설계 C-3 줄) · 화면 판정 · 파일 꼴 · ffmpeg 로그 읽기
 */
import { describe, it, expect, vi } from 'vitest';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
// 목소리 CT = 목소리 없는 회사 꼴(basePrompt 그대로 · DB 0) · 부른 인자는 voice.calls 로 확인
const voice = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock('../brand-voice-prompt', () => ({ composeVoicePrompt: async (i: any) => { voice.calls.push(i); return { system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }; } }));
import {
  readSinoInt, cfReading, cfSpoken, cfQuantities, readCfBrief, readCfPlan, checkCfScript, checkCfCuts, cfLocked, cfFlagsOf, cfLineSyllables, judgeCfDraft,
  buildCfPrompt, cfLineCheck, checkCfPromptParts, planCf, writeCfPrompt, judgeCfSpeech, judgeCfFrames, judgeCfCuts, checkCfFile,
  parseSceneScores, pickSceneCuts, parseSilences, cfFailMessage, CF_VOICE, CF_AUDIO_RULE, CF_AUDIO_TAIL,
  type CfBrief, type CfPlan, type CfPromptParts, type CfWord,
} from '../video-cf';

const pairs = (s: string) => cfQuantities(s).map((q) => `${q.value}|${q.unit}${q.ambiguous ? '?' : ''}`);

const brief = (over: Partial<CfBrief> = {}, event: Partial<CfBrief['event']> = {}): CfBrief => ({
  brand: '결온', industry: 'beauty', product: { name: '결온 세럼', use: '금빛 뚜껑을 돌려 열고 스포이트로 한 방울' },
  event: { what: '', benefit: '', period: '', ...event }, message: '찬 바람 부는 계절의 보습', tone: '따뜻하고 밝게', place: '밝은 욕실', ...over,
});

/** 결온 v3 대본 · 컷(1206 · Harold 통과본) */
const V3_PLAN: CfPlan = {
  concept: '찬 바람 부는 계절의 한 방울 보습',
  script: [
    { line: '찬 바람 부는 요즘, 결온 세럼이에요.', cut: 1 },
    { line: '금빛 뚜껑을 열어 한 방울 덜고, 볼에 톡톡 두드려 주세요.', cut: 2 },
    { line: '깊어지는 계절의 보습, 결온 세럼과 함께해요.', cut: 3 },
  ],
  cuts: [
    { t0: 0, t1: 3.4, shot: 'chest', pov: 'selfie', action: '렌즈를 보며 웃고 병을 볼 옆으로 든다', left: '병을 든다', right: '카메라를 든다', product: 'left', speaks: 1 },
    { t0: 3.4, t1: 8.4, shot: 'waist', pov: 'static', action: '세면대 앞에서 뚜껑을 열어 한 방울 덜어 낸다', left: '손끝을 내민다', right: '뚜껑을 연다', product: 'counter', speaks: 2 },
    { t0: 8.4, t1: 12.6, shot: 'close', pov: 'selfie', action: '손끝으로 볼을 두 번 톡톡 두드린다', left: '볼을 두드린다', right: '카메라를 든다', product: 'none', speaks: 3 },
    { t0: 12.6, t1: 15, shot: 'waist', pov: 'static', action: '받침 위 병을 손바닥으로 가리키며 미소 짓는다', left: '받침 가장자리에 둔다', right: '병을 가리킨다', product: 'counter', speaks: null },
  ],
  outfit: '크림색 크루넥 니트', place: '밝은 욕실 세면대 앞', notNumbers: [],
};

/** 결온 v3 video.txt 의 AI 몫(영어 글) */
const V3_PARTS: CfPromptParts = {
  style: 'bright, fresh and lively phone-camera look for a Korean skincare brand: high-key natural morning daylight from a frosted window on the left, crisp clean whites, light oak and fresh green, deep focus with the background sharp, natural dewy skin texture with no smoothing, vertical social format.',
  productLook: 'a palm-sized amber glass dropper bottle that fits entirely in one hand: a round-shouldered cylindrical bottle of translucent dark amber-brown glass with a thick darker base; a matte champagne-gold metal collar screwed onto the neck; a soft cream-colored rubber bulb sitting on top of the collar. Plain unprinted amber glass with no label.',
  productNoun: 'amber bottle',
  surface: 'the white basin counter',
  outfit: 'a soft cream fine-knit crew-neck sweater with a closed neckline and small gold stud earrings; no other jewelry.',
  narrative: 'in her bright bathroom she shows one amber serum, opens its dropper, puts one drop on her fingertips, pats it onto her cheek and closes on a warm smile',
  cuts: [
    { t0: 0, t1: 3.4, action: 'She has just turned to the lens with a bright warm smile; her left hand lifts exactly one closed amber dropper bottle up beside her cheek; her right hand stays off-frame on the camera grip.' },
    { t0: 3.4, t1: 8.4, action: 'She stands at the white basin and the amber bottle stands upright on the white counter in front of her for this whole cut; her right hand turns the gold collar and lifts it straight up.' },
    { t0: 8.4, t1: 12.6, action: 'Her right hand stays off-frame on the camera grip; the fingertips of her left hand pat lightly on her cheek twice.' },
    { t0: 12.6, t1: 15, action: 'Exactly one closed amber dropper bottle stands upright on the white basin counter in front of her; her right hand opens palm-up toward the bottle.' },
  ],
  static: 'a bright, airy modern bathroom in fresh morning light: glossy white wall tiles with no lettering, a white stone basin, a light oak floating shelf with a small fresh-green potted plant.',
};

describe('읽는 소리 · 발음 꼴', () => {
  it('한자어 수 읽기', () => {
    expect([0, 5, 10, 12, 20, 25, 30, 100, 1000, 10000, 30000, 12500].map(readSinoInt)).toEqual(['영', '오', '십', '십이', '이십', '이십오', '삼십', '백', '천', '만', '삼만', '만이천오백']);
  });
  it('받아쓰기의 숫자 · 로마자 · 기호 = 대본의 읽는 소리', () => {
    expect(cfReading('12월')).toBe('십이월');
    expect(cfReading('20%')).toBe('이십퍼센트');
    expect(cfReading('FLX예요')).toBe('에프엘엑스예요');
    expect(cfReading('30,000원')).toBe('삼만원');
  });
  it('발음 꼴이 같으면 같은 낱말(결온 = 결혼 · 써마지 = 썸아지 · 앰버 = 엠버) · 다르면 다른 낱말(앰버 ≠ 암버 · 안부)', () => {
    expect(cfSpoken('결온')).toEqual(cfSpoken('결혼'));
    expect(cfSpoken('써마지')).toEqual(cfSpoken('썸아지'));
    expect(cfSpoken('앰버')).toEqual(cfSpoken('엠버'));
    expect(cfSpoken('앰버')).not.toEqual(cfSpoken('암버'));
    expect(cfSpoken('앰버')).not.toEqual(cfSpoken('안부'));
    expect(cfSpoken('손끝에')).not.toEqual(cfSpoken('손짓배'));
    expect(cfSpoken('이십 퍼센트')).toEqual(cfSpoken('20%'));
  });
});

describe('수량 묶음(설계 I 표)', () => {
  it('값 · 단위 쌍', () => {
    expect(pairs('삼십일까지')).toEqual(['30|일']);
    expect(pairs('십이월')).toEqual(['12|월']);
    expect(pairs('삼만 원')).toEqual(['30000|원']);
    expect(pairs('삼십퍼센트할인')).toEqual(['30|퍼센트']);
    expect(pairs('매일 십분씩')).toEqual(['10|분']);
    expect(pairs('이십 퍼센트 할인, 삼십 일까지')).toEqual(['20|퍼센트', '30|일']);
  });
  it('수량 아님', () => {
    expect(pairs('이 시술을 받아 보세요')).toEqual([]);
    expect(pairs('이번 주말')).toEqual([]);
    expect(pairs('헤어오일')).toEqual([]);
    expect(pairs('이 프로그램')).toEqual([]);
  });
  it('엇갈림 = 이 · 일 · 오 + 짧은 단위', () => {
    expect(pairs('페이스 오일')).toEqual(['5|일?']);
  });
});

describe('대본 판정(⑥)', () => {
  const plan = (lines: string[], over: Partial<CfPlan> = {}): CfPlan => ({ ...V3_PLAN, script: lines.map((line, i) => ({ line, cut: i + 1 })), ...over });
  const codes = (p: CfPlan, b: CfBrief) => checkCfScript(p, b).filter((f) => f.lock).map((f) => f.code);

  it('결온 v3 = 잠금 0', () => {
    expect(codes(V3_PLAN, brief())).toEqual([]);
  });
  it('사람 값 쌍 밖의 수량 = 잠금(5% → 이십오 퍼센트 · 20% → 삼십 퍼센트)', () => {
    expect(codes(plan(['결온 세럼이에요.', '이십오 퍼센트 할인해요.', '함께해요.']), brief({}, { benefit: '5% 할인' }))).toContain('NEW_QUANTITY');
    expect(codes(plan(['결온 세럼이에요.', '삼십 퍼센트 할인해요.', '함께해요.']), brief({}, { benefit: '20% 할인', period: '30일까지' }))).toContain('NEW_QUANTITY');
  });
  it('사람 값과 같은 쌍 = 통과(숫자 꼴이 달라도)', () => {
    expect(codes(plan(['결온 세럼이에요.', '이십 퍼센트 할인, 삼십 일까지예요.', '함께해요.']), brief({}, { benefit: '20% 할인', period: '30일까지' }))).toEqual([]);
    expect(codes(plan(['결온 세럼이에요.', '십이월에 만나요.', '함께해요.']), brief({}, { period: '12월' }))).toEqual([]);
    expect(codes(plan(['결온 세럼이에요.', '매일 십분씩 발라요.', '함께해요.']), brief({}, { period: '10분' }))).toEqual([]);
  });
  it('엇갈림 = 잠금 → [숫자가 아니에요] 뒤 통과 · 사람 값 「5일까지」면 처음부터 통과', () => {
    const p = plan(['결온 세럼이에요.', '페이스 오일로 발라요.', '함께해요.']);
    const flags = checkCfScript(p, brief());
    expect(flags.find((f) => f.code === 'NUMBER_LIKE')?.notNumber).toEqual({ line: 2, word: '오일로' });
    expect(codes({ ...p, notNumbers: [{ line: 2, word: '오일로' }] }, brief())).toEqual([]);
    expect(codes(p, brief({}, { period: '5일까지' }))).toEqual([]);
  });
  it('숫자 · 로마자 · 기호 · 음절 · 위험 낱말', () => {
    expect(codes(plan(['결온 세럼 20%예요.', '바르세요.', '함께해요.']), brief())).toContain('SCRIPT_CHARS');
    expect(codes(plan(['결온 세럼이에요.', '손끝에 한 방울 덜어요.', '함께해요.']), brief())).toContain('RISKY_WORD');
    expect(codes(plan(['가'.repeat(30), '나'.repeat(20), '다'.repeat(10)]), brief())).toContain('SCRIPT_LONG');
  });
  it('브랜드 · 제품 이름 속 위험 낱말 = 잠금 아님 · 귀 확인 표시', () => {
    const b = brief({ product: { name: '결온 앰버 세럼', use: '' } });
    const flags = checkCfScript(plan(['결온 앰버 세럼이에요.', '볼에 톡톡 두드려요.', '함께해요.']), b);
    expect(flags.some((f) => f.code === 'NAME_EAR' && !f.lock)).toBe(true);
    expect(cfLocked(flags)).toBe(false);
  });
  it('줄 ↔ 컷 · 세 줄', () => {
    expect(codes({ ...V3_PLAN, script: V3_PLAN.script.slice(0, 2) }, brief())).toContain('SCRIPT_LINES');
    expect(codes({ ...V3_PLAN, script: [V3_PLAN.script[0], { ...V3_PLAN.script[1], cut: 4 }, V3_PLAN.script[2]] }, brief())).toContain('SCRIPT_CUT');
  });
});

describe('컷 판정(⑦)', () => {
  const codes = (p: CfPlan, hasProduct = true) => checkCfCuts(p, hasProduct).map((f) => f.code);
  it('결온 v3 = 0', () => expect(codes(V3_PLAN)).toEqual([]));
  it('합 15 · 이어짐 · 마지막 말 없음 · 2.0초 · 손 일 하나 · 제품 없음', () => {
    const cuts = V3_PLAN.cuts;
    expect(codes({ ...V3_PLAN, cuts: [...cuts.slice(0, 3), { ...cuts[3], t1: 14 }] })).toContain('CUT_TOTAL');
    expect(codes({ ...V3_PLAN, cuts: [cuts[0], { ...cuts[1], t0: 3.5 }, cuts[2], cuts[3]] })).toContain('CUT_TIME');
    expect(codes({ ...V3_PLAN, cuts: [...cuts.slice(0, 3), { ...cuts[3], speaks: 3 }] })).toContain('CUT_LAST_SPEAKS');
    expect(codes({ ...V3_PLAN, cuts: [cuts[0], cuts[1], { ...cuts[2], t1: 13.2 }, { ...cuts[3], t0: 13.2 }] })).toContain('CUT_LAST_SHORT');
    expect(codes({ ...V3_PLAN, cuts: [{ ...cuts[0], left: '병을 들고 그리고 뚜껑을 연다' }, ...cuts.slice(1)] })).toContain('CUT_TWO_JOBS');
    expect(codes(V3_PLAN, false)).toContain('CUT_PRODUCT');
    expect(codes({ ...V3_PLAN, cuts: cuts.slice(0, 3).map((c, i) => (i === 2 ? { ...c, t1: 15 } : c)) })).toContain('CUT_COUNT');
  });
});

describe('꼴 읽기', () => {
  it('의뢰 · 대본', () => {
    expect(readCfBrief(brief()).ok).toBe(true);
    expect(readCfBrief({ ...brief(), industry: 'car' })).toMatchObject({ ok: false, field: 'industry' });
    expect(readCfBrief({ ...brief(), brand: '' })).toMatchObject({ ok: false, field: 'brand' });
    expect(readCfPlan(V3_PLAN)).toEqual({ ok: true, value: V3_PLAN });
    expect(readCfPlan({ ...V3_PLAN, cuts: [{ ...V3_PLAN.cuts[0], shot: 'wide' }] })).toMatchObject({ ok: false, field: 'cuts.1' });
  });
});

describe('조립(B-3) · 대본 대조(C-1)', () => {
  const prompt = buildCfPrompt(V3_PARTS, V3_PLAN, { hasProduct: true, industry: 'beauty' });
  it('결온 v3 video.txt 골격 순서', () => {
    const heads = ['Style & Mood: ', 'References: ', 'Outfit in this clip: ', 'Narrative Summary: ', 'Hands and amber bottle: ', 'Dynamic Description:\n', 'Static Description: ', '오디오: ', 'Facial features clear'];
    const at = heads.map((h) => prompt.indexOf(h));
    expect(at.every((n) => n >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(prompt).toContain('MIXED POV: handheld front-camera selfie cuts');
    expect(prompt).toContain('in one continuous 15-second clip of four cuts. Warm, sweet, gentle and bright');
    expect(prompt).toContain('Cut 1 (0.00-3.40s): MEDIUM CLOSE-UP, SELFIE: ');
    expect(prompt).toContain('Cut 4 (12.60-15.00s): WAIST-UP, STATIC: This last cut lasts the final 2.4 seconds.');
    expect(prompt).toContain('standing upright on the white basin counter; whenever a hand lets go of it');
  });
  it('오디오 절 = v3 글자 그대로(공간음 낱말 = 실내 · 써마지와 같은 상수)', () => {
    const v3Audio = [
      '오디오: 그녀는 다정한 목소리 톤의 부드럽고 귀여운 20대 한국 여성 목소리로 말한다. 서울 표준어를 쓰는 한국 사람의 자연스러운 억양과 또렷한 발음, 밝고 따뜻한 말투, 서두르지 않는 자연스러운 속도로 말한다. 소리는 그녀의 목소리와 밝은 욕실의 은은한 공간음뿐이고 음악과 효과음은 없다.',
      '대사는 아래 한국어 문장만, 적힌 글자 그대로, 이 순서대로, 한 번씩 말한다.',
      '컷 1: "찬 바람 부는 요즘, 결온 세럼이에요."',
      '컷 2: "금빛 뚜껑을 열어 한 방울 덜고, 볼에 톡톡 두드려 주세요."',
      '컷 3: "깊어지는 계절의 보습, 결온 세럼과 함께해요."',
      '컷 4에서는 아무 말도 하지 않고 입을 다물고 있다. 영어 단어, 번역, 덧붙인 말, 인사, 군말은 넣지 않는다. 말하는 컷에서는 입 모양이 목소리와 정확히 맞는다.',
    ].join('\n').replace('밝은 욕실의', '밝은 실내의');
    expect(prompt).toContain(v3Audio);
    expect(v3Audio.startsWith(`오디오: ${CF_VOICE}\n${CF_AUDIO_RULE}`)).toBe(true);
    expect(v3Audio.endsWith(CF_AUDIO_TAIL)).toBe(true);
  });
  it('써마지 꼴 = 제품 없음 · 말 없는 컷 둘 · 피부과 금지 줄', () => {
    const plan: CfPlan = {
      ...V3_PLAN,
      script: [{ line: '한줄피부의원, 써마지 에프엘엑스예요.', cut: 1 }, { line: '피부 속 깊이 고주파를 전하는 리프팅이에요.', cut: 2 }, { line: '십이월 연말 얼리버드 예약, 이십 퍼센트 할인해 드려요.', cut: 4 }],
      cuts: [
        { ...V3_PLAN.cuts[0], t0: 0, t1: 3, product: 'none', speaks: 1 }, { ...V3_PLAN.cuts[1], t0: 3, t1: 6.5, product: 'none', speaks: 2 },
        { ...V3_PLAN.cuts[2], t0: 6.5, t1: 8.5, product: 'none', speaks: null }, { ...V3_PLAN.cuts[2], t0: 8.5, t1: 12.6, product: 'none', speaks: 3 },
        { ...V3_PLAN.cuts[3], t0: 12.6, t1: 15, product: 'none', speaks: null },
      ],
    };
    const p = buildCfPrompt({ ...V3_PARTS, productLook: '', productNoun: '', surface: '', cuts: [...V3_PARTS.cuts.slice(0, 3), V3_PARTS.cuts[2], V3_PARTS.cuts[3]] }, plan, { hasProduct: false, industry: 'clinic' });
    expect(p).toContain('Reference: the woman is exactly the person');
    expect(p).not.toContain('Hands and');
    expect(p).toContain('컷 3과 컷 5에서는 아무 말도 하지 않고');
    expect(p).toContain('No white gown');
    expect(() => cfLineCheck(p, plan)).not.toThrow();
  });
  it('대본 대조 = 한 글자 · 순서 · 개수가 다르면 던짐', () => {
    expect(() => cfLineCheck(prompt, V3_PLAN)).not.toThrow();
    expect(() => cfLineCheck(prompt.replace('결온 세럼이에요', '결온 세럼이예요'), V3_PLAN)).toThrow('CF_LINE_MISMATCH');
    expect(() => cfLineCheck(prompt + '\n"덧붙인 말"', V3_PLAN)).toThrow('CF_LINE_MISMATCH');
    const swapped = { ...V3_PLAN, script: [V3_PLAN.script[1], V3_PLAN.script[0], V3_PLAN.script[2]] };
    expect(() => cfLineCheck(prompt, swapped)).toThrow('CF_LINE_MISMATCH');
  });
  it('쓴 부분 판정 = 한글 · 따옴표 · 숫자 · 혜택 말 · 사람 둘 · 컷 시각', () => {
    expect(checkCfPromptParts(V3_PARTS, V3_PLAN, true)).toBeNull();
    expect(checkCfPromptParts({ ...V3_PARTS, style: '밝은 느낌' }, V3_PLAN, true)).toMatch('한글');
    expect(checkCfPromptParts({ ...V3_PARTS, outfit: 'a "cream" sweater' }, V3_PLAN, true)).toMatch('큰따옴표');
    expect(checkCfPromptParts({ ...V3_PARTS, static: 'a bathroom with 2 plants' }, V3_PLAN, true)).toMatch('숫자');
    expect(checkCfPromptParts({ ...V3_PARTS, narrative: 'she shows the serum with a friend beside her' }, V3_PLAN, true)).toMatch('사람 둘');
    expect(checkCfPromptParts({ ...V3_PARTS, cuts: V3_PARTS.cuts.slice(0, 3) }, V3_PLAN, true)).toMatch('컷 수');
    expect(checkCfPromptParts({ ...V3_PARTS, productNoun: '' }, V3_PLAN, true)).toMatch('product');
  });
});

describe('AI 두 번(꼴 밖 = 실패 · 다시 짜기 0)', () => {
  it('planCf = 원천 video-cf-plan · 캐시 0 · 꼴 밖 = CF_PLAN_FAILED', async () => {
    const call = vi.fn().mockResolvedValue('```json\n' + JSON.stringify({ ...V3_PLAN, notNumbers: undefined }) + '\n```');
    const out = await planCf(brief(), { hasProduct: true, companyId: 'c' }, call as any);
    expect(out).toMatchObject({ ok: true, plan: V3_PLAN });
    expect(call.mock.calls[0][0]).toMatchObject({ source: 'video-cf-plan', noCache: true });
    expect(call).toHaveBeenCalledTimes(1);
    // R24 = 대본 시스템 글은 목소리 CT 를 지난다(어미 · 호칭 · 맺음만 · 판촉)
    expect(voice.calls.at(-1)).toMatchObject({ companyId: 'c', producer: 'video-cf-plan', mode: 'write', scope: 'tone', kind: 'marketing' });
    expect(call.mock.calls[0][0].system).toBe(voice.calls.at(-1).basePrompt);
    const bad = await planCf(brief(), { hasProduct: true, companyId: 'c' }, vi.fn().mockResolvedValue('대본입니다') as any);
    expect(bad).toEqual({ ok: false, code: 'CF_PLAN_FAILED', message: '대본을 짜지 못했어요. 다시 눌러 주세요.' });
  });
  it('writeCfPrompt = 원천 video-cf-prompt · 그림 붙음 · 조립 + 대조 · 한글 섞이면 실패', async () => {
    const call = vi.fn().mockResolvedValue(JSON.stringify(V3_PARTS));
    const img = { media_type: 'image/png', data: 'AAAA' };
    const out = await writeCfPrompt({ plan: V3_PLAN, industry: 'beauty', productImage: img, companyId: 'c' }, call as any);
    expect(out.ok).toBe(true);
    expect(call.mock.calls[0][0]).toMatchObject({ source: 'video-cf-prompt', noCache: true, images: [img] });
    const bad = await writeCfPrompt({ plan: V3_PLAN, industry: 'beauty', productImage: img, companyId: 'c' }, vi.fn().mockResolvedValue(JSON.stringify({ ...V3_PARTS, style: '밝게' })) as any);
    expect(bad).toMatchObject({ ok: false, code: 'CF_PROMPT_FAILED' });
  });
});

describe('대사 관문(C-3) · 1206 받아쓰기 정답 표', () => {
  const words = (s: string): CfWord[] => s.split(' ').map((text) => ({ text }));
  const judge = (script: string[], a: string, b: string, names: string[] = ['결온', '결온 세럼']) =>
    judgeCfSpeech({ script, transcripts: [words(a), words(b)], silences: [], lastCutStart: null, names });

  const V1 = ['찬 바람 부는 요즘, 결온 앰버 세럼이에요.', '금빛 뚜껑을 열어 손끝에 한 방울, 볼에 톡톡 두드려 주세요.', '깊어지는 계절의 보습, 결온 앰버 세럼.'];
  const V2 = ['찬 바람 부는 요즘, 결온 앰버 세럼이에요.', '금빛 뚜껑을 열어 한 방울 덜고, 볼에 톡톡 두드려 주세요.', '깊어지는 계절의 보습, 결온 앰버 세럼과 함께해요.'];
  const V3 = V3_PLAN.script.map((s) => s.line);
  const THERMAGE = ['한줄피부의원, 써마지 에프엘엑스예요.', '피부 속 깊이 고주파를 전하는 리프팅이에요.', '십이월 연말 얼리버드 예약, 이십 퍼센트 할인해 드려요.'];

  it('결온 v1 = 둘 다 암버 · 손짓배 / 손집에 → 결함', () => {
    const r = judge(V1,
      '찬바람 부는 요즘 결혼 암버 세럼이에요 금빛 뚜껑을 열어 손짓배 한 방울 볼에 톡톡 두드려 주세요 깊어지는 계절의 보습 결혼 암버 세럼',
      '찬바람 부는 요즘 결혼 암버 세럼이에요 금빛 뚜껑을 열어 손집에 한 방울 볼에 톡톡 두드려 주세요 깊어지는 계절의 보습 결혼 암버 세럼');
    expect(r.ok).toBe(false);
    expect(r.notes).toEqual(expect.arrayContaining(['앰버', '손끝에']));
    expect(r.notes).not.toContain('결온');
  });
  it('결온 v2 = 둘 다 안부 → 결함', () => {
    const heard = '찬바람 부는 요즘 결혼 안부 세럼이에요 금빛 뚜껑을 열어 한 방울 덜고 볼에 톡톡 두드려 주세요 깊어지는 계절의 보습 결혼 안부 세럼과 함께해요';
    const r = judge(V2, heard, heard);
    expect(r.ok).toBe(false);
    expect(r.notes).toContain('앰버');
  });
  it('결온 v3 = 두드러주세요 한 모델 → 통과 · 둘 다 결혼 → 발음 같음 → 통과 + 귀 확인', () => {
    const r = judge(V3,
      '찬바람 부는 요즘 결혼 세럼이에요 금빛 뚜껑을 열어 한 방울 덜고 볼에 톡톡 두드러주세요 깊어지는 계절의 보습 결혼 세럼과 함께해요',
      '찬바람 부는 요즘 결혼 세럼이에요 금빛 뚜껑을 열어 한 방울 덜고 볼에 톡톡 두드려 주세요 깊어지는 계절의 보습 결혼 세럼과 함께해요');
    expect(r).toMatchObject({ ok: true, notes: [] });
    expect(r.ear).toEqual(['결온', '결온세럼']);
  });
  it('써마지 = 둘 다 썸아지 · FLX · 12월 · 20% → 읽기 · 발음으로 맞음 · 얼리버디 한 모델 → 통과', () => {
    const r = judge(THERMAGE,
      '한줄피부의원 썸아지 FLX예요 피부 속 깊이 고주파를 전하는 리프팅이에요 12월 연말 얼리버드 예약 20% 할인해 드려요',
      '한줄피부의원 썸아지 FLX예요 피부 속 깊이 고주파를 전하는 리프팅이에요 12월 연말 얼리버디 예약 20% 할인해 드려요',
      ['한줄피부의원', '써마지 에프엘엑스']);
    expect(r).toMatchObject({ ok: true, notes: [] });
  });
  it('무음 구간의 받아쓰기 = 버림(large-v3 끝 무음 환청) · 마지막 컷 시작 뒤 두 모델 모두 말 = 결함', () => {
    const base = V3.join(' ').split(' ').map((text, i) => ({ text, start: i * 0.6, end: i * 0.6 + 0.5 }));
    const ghost = [{ text: '다음', start: 14.2, end: 14.5 }, { text: '영상에서', start: 14.5, end: 14.8 }];
    const quiet = judgeCfSpeech({ script: V3, transcripts: [base, [...base, ...ghost]], silences: [[13.9, 15]], lastCutStart: 13.5, names: [] });
    expect(quiet.ok).toBe(true);
    const late = judgeCfSpeech({ script: V3, transcripts: [[...base, ...ghost], [...base, ...ghost]], silences: [], lastCutStart: 13.5, names: [] });
    expect(late.ok).toBe(false);
  });
});

describe('파일 · 컷 · 화면 관문', () => {
  it('파일 꼴(C-2)', () => {
    const ok = { durationSec: 15.05, width: 1080, height: 1920, videoStreams: 1, audioStreams: 1, decodedOk: true };
    expect(checkCfFile(ok).ok).toBe(true);
    expect(checkCfFile({ ...ok, width: 1920, height: 1080 }).ok).toBe(false);
    expect(checkCfFile({ ...ok, durationSec: 16 }).ok).toBe(false);
    expect(checkCfFile({ ...ok, audioStreams: 0 }).ok).toBe(false);
  });
  it('ffmpeg 로그 읽기 · 컷(C-4) = 바뀜 수만 판정 · 마지막 컷 길이는 기록', () => {
    const log = '[Parsed_metadata_1 @ 0x1] frame:0    pts:81920   pts_time:3.333\n[Parsed_metadata_1 @ 0x1] lavfi.scene_score=0.41\n[Parsed_metadata_1 @ 0x1] frame:1    pts:2 pts_time:8.25\n[Parsed_metadata_1 @ 0x1] lavfi.scene_score=0.3\n[Parsed_metadata_1 @ 0x1] frame:2 pts:3 pts_time:14.33\n[Parsed_metadata_1 @ 0x1] lavfi.scene_score=0.6';
    const times = pickSceneCuts(parseSceneScores(log), [3.3, 8.2, 14.3]);
    expect(times).toEqual([3.333, 8.25, 14.33]);
    const c = judgeCfCuts(times, 4, 15.0);
    expect(c.ok).toBe(true);
    expect(c.lastCutSec).toBe(0.67);
    expect(judgeCfCuts([3.3], 4, 15).ok).toBe(false);
    expect(parseSilences('silence_start: 4.08\nsilence_end: 5.22 | silence_duration: 1.14\nsilence_start: 14.9', 15.05)).toEqual([[4.08, 5.22], [14.9, 15.05]]);
  });
  it('화면(C-5) = 한 장이라도 걸리면 탈락 + 시각 · 답 꼴 틀림 = 탈락', () => {
    expect(judgeCfFrames('{"frames": []}', 30).ok).toBe(true);
    const r = judgeCfFrames('{"frames": [{"i": 12, "hits": ["product_floating"]}]}', 30);
    expect(r).toMatchObject({ ok: false, notes: ['5.5초 제품이 손 밖'], at: [5.5] });
    expect(judgeCfFrames('잘 모르겠어요', 30).ok).toBe(false);
    expect(cfFailMessage([r, { gate: 'C-3', ok: false, notes: ['앰버'] }])).toBe('화면 · 5.5초 제품이 손 밖 / 대사 · 앰버');
  });
});

describe('접수 판정 하나(judgeCfDraft · 화면 /draft · 다리 runVideo 가 같은 함수)', () => {
  it('통과 = 읽은 의뢰 · 대본 그대로 · 판정 = 대본 + 컷 판정 합', () => {
    const r = judgeCfDraft(brief(), V3_PLAN, true);
    expect(r.ok).toBe(true);
    expect(cfFlagsOf(V3_PLAN, brief(), true)).toEqual([...checkCfScript(V3_PLAN, brief()), ...checkCfCuts(V3_PLAN, true)]);
  });
  it('꼴 틀림 = CF_PLAN_INVALID · 잠금 = CF_PLAN_LOCKED(칸 · 까닭)', () => {
    expect(judgeCfDraft({ ...brief(), brand: '' }, V3_PLAN, true)).toMatchObject({ ok: false, code: 'CF_PLAN_INVALID', message: 'brand · 꼭 채울 칸이에요.' });
    expect(judgeCfDraft(brief(), { ...V3_PLAN, cuts: [] }, true)).toMatchObject({ ok: false, code: 'CF_PLAN_INVALID' });
    const digits = { ...V3_PLAN, script: V3_PLAN.script.map((s, i) => (i === 0 ? { ...s, line: '찬 바람 부는 요즘, 20% 결온 세럼이에요.' } : s)) };
    const r = judgeCfDraft(brief(), digits, true);
    expect(r).toMatchObject({ ok: false, code: 'CF_PLAN_LOCKED' });
    expect(r.ok === false && r.message.startsWith('script.1 · ')).toBe(true);
  });
  it('줄마다 음절 수 = 판정과 같은 셈(결온 v3 = 14 · 22 · 18 = 54)', () => {
    expect(cfLineSyllables(V3_PLAN)).toEqual([14, 22, 18]);
  });
});