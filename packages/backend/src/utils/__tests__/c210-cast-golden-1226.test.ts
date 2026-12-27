// replaces: none
/**
 * ★ 1226 C210 §5 T1 옷 칸이 없는 출연 = 대본 시스템 글 · 자료 · 미성년 뜻 판정 글 · 엔진 글이 C210 전과 글자 그대로(Team 다리 · 저장된 출연 대본)
 *   지문 = C210 구현 전 코드로 한 번 적은 값(fixtures/c210-golden-1226.json) · 다시 적기 = C210_GOLDEN_WRITE=1 (구현 전에만)
 *   ★ 1228 C212 다시 적음 = 상품이 있는 엔진 글(prompt|family4 · solo2)만 바뀜 · 그 밖 = 그대로
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../brand-voice-prompt', () => ({ composeVoicePrompt: async (i: any) => ({ system: i.basePrompt, guideline: null, shape: null, voiceLearned: false, exampleCount: 0 }) }));

import { cfFlagsOf, planCf, readCfBrief, writeCfCastPrompt } from '../video-cf';
import { withCfReads, type CfPhotoRead } from '../video-cf-cast';

const FILE = path.join(__dirname, 'fixtures', 'c210-golden-1226.json');
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const READ = (noun: string, kind: CfPhotoRead['kind']): CfPhotoRead => ({ noun, look: `a plain ${noun} with no label`, kind, length: 'long' });
/** 엔진 글까지 그대로인 출연 = 모두 입는 상품을 가짐 · 상품 0개(설계서 §2-6 나) · couple2 · dress2 = 소유 문장이 바로잡히는 꼴(엔진 글은 c210-video-cast-outfit-1226 에서 봄) */
const SAME_PROMPT = ['family4', 'none3', 'solo2', 'clinic2'];
const CASES: Record<string, { people: string[]; products: Array<{ owner: number | null; kind: 'wear' | 'hold' }>; reads: CfPhotoRead[]; industry?: string }> = {
  family4: { people: ['junghoon', 'mikyung', 'jiho', 'haeun'], products: [1, 2, 3, 4].map((owner) => ({ owner, kind: 'wear' as const })), reads: [READ('navy hooded parka', 'outer'), READ('camel belted coat', 'outer'), READ('olive puffer jacket', 'outer'), READ('pink fleece jacket', 'outer')] },
  couple2: { people: ['doyun', 'jian'], products: [{ owner: 1, kind: 'hold' }, { owner: null, kind: 'hold' }], reads: [READ('canvas tote bag', 'bag'), READ('green tea box', 'food')] },
  dress2: { people: ['jian', 'boram'], products: [{ owner: 1, kind: 'wear' }], reads: [READ('ivory linen dress', 'dress')] },
  none3: { people: ['junghoon', 'mikyung', 'haeun'], products: [], reads: [] },
  solo2: { people: ['taehyun'], products: [{ owner: 1, kind: 'wear' }, { owner: 1, kind: 'hold' }], reads: [READ('grey wool coat', 'outer'), READ('brown leather bag', 'bag')] },
  clinic2: { people: ['jian', 'mikyung'], products: [], reads: [], industry: 'clinic' },
};

async function golden(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [name, c] of Object.entries(CASES)) {
    const b = readCfBrief({ brand: '온겨울', industry: c.industry ?? 'fashion', product: { name: '가족 아우터', use: '' }, event: { what: '', benefit: '', period: '' }, message: '가족 겨울 아우터', tone: '', place: '', cast: { people: c.people.map((model) => ({ model })), products: c.products } });
    if (!b.ok) throw new Error(`${name} ${b.message}`);
    const brief = withCfReads(b.value, c.reads);
    const calls: any[] = [];
    const lines = ['온겨울이에요', '함께 걸어요', '오늘도 좋아요', '우리 같이 가요'];
    const call: any = async (p: any) => {
      calls.push([p.source, p.system, p.userMessage, p.maxTokens, p.temperature]);
      const m = JSON.parse(p.userMessage.replace(/^[^\n]*\n/, ''));
      if (p.source === 'video-cf-plan') return JSON.stringify({ concept: '겨울 나들이', place: '집 앞', script: m.틀.줄.map((_: unknown, i: number) => lines[i]), cuts: m.틀.컷.map(() => ({ action: '웃는다', left: '내린다', right: '내린다' })) });
      if (p.source === 'video-cf-minor-judge') return '{"promo":[],"scene":[]}';
      return JSON.stringify({ style: 'bright daylight look', narrative: 'in a bright hall they step out together', static: 'a bright hall with plain walls', surface: 'the low oak bench', cuts: m.cuts.map((x: any) => ({ t0: x.t0, t1: x.t1, action: 'smiles at the camera' })) });
    };
    // 옷을 여는 답(reads)이 없는 요청 = 지금 길(Team 다리 · 옛 화면)
    const planned = await planCf(b.value, { hasProduct: c.products.length > 0, companyId: '11111111-1111-4111-8111-111111111111' }, call);
    if (!planned.ok) throw new Error(`${name} plan`);
    const written = await writeCfCastPrompt({ plan: planned.plan, brief, companyId: '11111111-1111-4111-8111-111111111111' }, call);
    if (!written.ok) throw new Error(`${name} prompt`);
    out[`plan|${name}`] = sha(JSON.stringify(planned.plan));
    out[`flags|${name}`] = sha(JSON.stringify(cfFlagsOf(planned.plan, b.value, c.products.length > 0)));
    if (SAME_PROMPT.includes(name)) out[`prompt|${name}`] = written.sha256;
    for (const [i, x] of calls.entries()) out[`ai|${name}|${i}|${x[0]}`] = sha(JSON.stringify(x));
  }
  return out;
}

describe('C210 T1 옷 칸 없는 출연 금 기준 지문', () => {
  it('지금 코드의 지문 = C210 구현 전 지문', async () => {
    const now = await golden();
    if (process.env.C210_GOLDEN_WRITE === '1') fs.writeFileSync(FILE, `${JSON.stringify(now, null, 1)}\n`);
    const want = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Record<string, string>;
    expect(Object.keys(want).filter((k) => k.startsWith('prompt|')).length).toBe(SAME_PROMPT.length);
    expect(now).toEqual(want);
  });
});
