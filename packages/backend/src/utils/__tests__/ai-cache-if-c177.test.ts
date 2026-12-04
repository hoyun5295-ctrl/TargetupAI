/**
 * ★ 2026-12-04 C177(R122 · 구현 1R #2) — AI 공용 호출(callAIWithFallback)의 5분 캐시 = 호출부가 쓸 수 있다고 본 답만(cacheIf).
 *   기능3 판정이 형식 아닌 답을 받으면 캐시에 넣지 않는다 → 「다시 검수」가 새 AI 호출로 간다. cacheIf 없는 호출 = 종전(넣음).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ claude: vi.fn(), setCache: vi.fn() }));
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: m.claude }; } }));
vi.mock('openai', () => ({ default: class { chat = { completions: { create: vi.fn() } }; } }));
vi.mock('../../config/database', () => ({ query: vi.fn(async () => ({ rows: [] })), pool: { query: vi.fn(async () => ({ rows: [] })), connect: vi.fn() } }));
vi.mock('../ai-rate-limit', () => ({ recordAiCall: vi.fn(async () => 'log-1') }));
vi.mock('../ai-cache', () => ({
  generateCacheKey: () => 'k1',
  getCachedResponse: () => null,
  setCachedResponse: (...a: any[]) => (m.setCache as any)(...a),
}));

import { callAIWithFallback } from '../../services/ai';

const COMPANY = '11111111-1111-4111-8111-111111111111';
const call = (extra: Record<string, unknown>) => callAIWithFallback({ system: 's', userMessage: 'u', maxTokens: 100, companyId: COMPANY, source: 'compliance-check', ...extra } as any);

describe('AI 공용 호출 — 캐시 = cacheIf 가 받은 답만', () => {
  beforeEach(() => {
    m.claude.mockReset(); m.setCache.mockReset();
    m.claude.mockResolvedValue({ content: [{ type: 'text', text: '형식 아님' }], usage: { input_tokens: 1, output_tokens: 1 } });
  });
  it('cacheIf 거짓 = 답은 돌려주고 캐시 0', async () => {
    await expect(call({ cacheIf: () => false })).resolves.toBe('형식 아님');
    expect(m.setCache).not.toHaveBeenCalled();
  });
  it('cacheIf 참 = 캐시 한 번 · 받은 답으로 판정', async () => {
    const seen: string[] = [];
    await call({ cacheIf: (t: string) => { seen.push(t); return true; } });
    expect(seen).toEqual(['형식 아님']);
    expect(m.setCache).toHaveBeenCalledTimes(1);
  });
  it('cacheIf 없음 = 종전(캐시 한 번)', async () => {
    await call({});
    expect(m.setCache).toHaveBeenCalledTimes(1);
  });
});
