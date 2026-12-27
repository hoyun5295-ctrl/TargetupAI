// replaces: none
/**
 * ★ 1228 C212 고객 상품의 로고 · 라벨 = 그대로 나온다(Harold 「이건 고객사의 상품인데 … 자기네가 자기네것을 홍보한다는건데」)
 *   옛 = 엔진 글이 「상품은 무지 · 라벨 · 로고 없음」으로 적고 화면 검사도 상품 로고를 탈락시킴(1223 0dea5c3a = 0.5초 ~ 3.0초 로고) ·
 *   새 = 1212 시세이도 영상에서 통과한 문장(라벨 = 사진 그대로) + 검사 AI 에 상품 사진을 함께 보여 주고 그 상품의 표시는 세지 않음.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const ai = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock('../../services/ai', async (orig) => ({ ...(await orig() as any), callAIWithFallback: async (p: any) => { ai.calls.push(p); return '{"frames": []}'; } }));

import { CF_FORBID, CF_FRAME_OWN_LINE, CF_FRAME_SYSTEM, CF_FRAME_WORN_LINE, CF_PROMPT_SYSTEM, cfCastForbid, cfForbid } from '../video-cf';
import { cfFrameCastSystem } from '../video-cf-cast';
import { CF_PHOTO_READ_SYSTEM, cfPhotoReadOf } from '../video-cf-photo';
import { judgeFramesAI } from '../video-cf-tools';
import { CF_DEFAULT_MODEL } from '../video-cf-models';

beforeEach(() => { ai.calls = []; });
const PLAIN = /plain and unprinted|with no label|no printed text and no logo/;

describe('C212 고객 상품 로고', () => {
  it('금지 줄 = 상품이 있으면 상품 자신만 빼고 막음(두 구절 다 바뀜) · 상품 없음 = 옛 글 그대로', () => {
    expect(cfForbid(false)).toBe(CF_FORBID);
    const s = cfForbid(true);
    expect(s).toContain('no legible text on any object other than the product itself');
    expect(s).toContain('No brand logos anywhere other than on the product itself');
    expect(s).toContain('No on-screen text, no subtitles, no captions, no watermarks');
    expect(s).not.toContain('No real brand logos anywhere,');
    expect(cfCastForbid(3, true)).not.toContain('product itself');
    expect(cfCastForbid(3, true, true)).toContain('No brand logos anywhere other than on the product itself');
  });
  it('엔진 글 쓰기 · 사진 읽기 시스템 글 = 상품을 무지라고 적으라는 말 0', () => {
    expect(CF_PROMPT_SYSTEM).not.toMatch(PLAIN);
    expect(CF_PROMPT_SYSTEM).toContain('the same logo and label as in the product photo');
    expect(CF_PHOTO_READ_SYSTEM).not.toMatch(PLAIN);
  });
  it('옛 지시로 읽어 둔 답의 「무지」 구절 = 읽을 때 뺌(판은 그대로 · 쓰던 출연 대본이 잠기지 않음)', () => {
    const look = (v: string) => cfPhotoReadOf({ face: false, exposed: false, kind: 'top', wearer: 'man', length: 'long', noun: 'striped shirt', look: v })!.look;
    expect(look('a striped cotton shirt with a chest emblem, all plain and unprinted.')).toBe('a striped cotton shirt with a chest emblem.');
    expect(look('a black wool coat, plain and unprinted')).toBe('a black wool coat');
    expect(look('a white bottle with its own logo and label')).toBe('a white bottle with its own logo and label');
  });
  it('한 명 화면 검사 = 상품 사진이 맨 뒤(장 번호가 밀리지 않음) + 한 줄 · 상품 없음 = 옛 글 · 옛 그림 그대로', async () => {
    const frames = [Buffer.from('f1'), Buffer.from('f2')];
    await judgeFramesAI(frames, 'co', { worn: true, sheet: CF_DEFAULT_MODEL.sheet, product: { mime: 'image/webp', buf: Buffer.from('shirt') } });
    await judgeFramesAI(frames, 'co', { sheet: CF_DEFAULT_MODEL.sheet, product: null });
    const [a, b] = ai.calls;
    expect(a.system).toBe([CF_FRAME_SYSTEM, CF_FRAME_WORN_LINE, CF_FRAME_OWN_LINE].join('\n'));
    expect(a.images).toHaveLength(4);
    expect(a.images[1].data).toBe(frames[0].toString('base64'));
    expect(a.images[3]).toEqual({ media_type: 'image/webp', data: Buffer.from('shirt').toString('base64') });
    expect(b.system).toBe(CF_FRAME_SYSTEM);
    expect(b.images).toHaveLength(3);
    expect(b.userMessage).toBe('기준 시트 1장 + 장 2장(0.5초 간격). 걸린 장만 JSON 으로.');
  });
  it('출연 화면 검사 = 상품 사진이 있을 때만 상품의 표시를 세지 않음', () => {
    expect(cfFrameCastSystem(2, 2)).toContain('고객 자기 것이므로 text · logo 로 적지 않는다');
    expect(cfFrameCastSystem(2, 0)).not.toContain('고객 자기 것');
  });
});
