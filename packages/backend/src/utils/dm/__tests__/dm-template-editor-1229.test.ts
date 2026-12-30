/**
 * ★ 1229 템플릿 DM 편집 화면 = 템플릿 블록을 골라도 고칠 칸이 0개 · 버전 기록과 블록 조립 화면에 「[템플릿 블록]」 글자만 나오던 결함(12-07 부터).
 * 뿌리 = 화면은 `{ props }` 로 감싸 보내고 서버는 감싸지 않은 값을 읽음. 화면 함수를 그대로 불러 **실제로 나가는 몸통**을 서버 함수에 넣는다.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TPL_BLOCK_FIELDS, tplRenderOf } from '../dm-template-blocks';

let renderTpl: (props: unknown) => Promise<{ html: string; fields: Array<{ id: string }> }>;
beforeAll(async () => {
  vi.stubGlobal('window', { fetch: globalThis.fetch, addEventListener: () => undefined, dispatchEvent: () => true });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  const api = await import('../../../../../frontend/src/components/dm/tpl-api');
  api.tplApi.defaults.adapter = async (cfg: any) => ({ data: { success: true, ...tplRenderOf(JSON.parse(cfg.data)) }, status: 200, statusText: 'OK', headers: {}, config: cfg });
  renderTpl = api.renderTpl as any;
});

describe('템플릿 블록 편집 화면', () => {
  it('화면이 보내는 그대로 = 블록마다 제 그림 · 제 칸 표', async () => {
    const blocks = Object.keys(TPL_BLOCK_FIELDS);
    expect(blocks.length).toBeGreaterThan(5);
    for (const block of blocks) {
      const r = await renderTpl({ block, fields: {} });
      expect(r.html, block).toContain(`data-tpl-block="${block}"`);
      expect(r.fields, block).toEqual(TPL_BLOCK_FIELDS[block]);
    }
  });
  it('고친 글이 캔버스에 보임', async () => {
    expect((await renderTpl({ block: 'hero_photo', age: 'base', fields: { title: '한 병이면 충분해요' } })).html).toContain('한 병이면 충분해요');
  });
  it('감싸지 않은 꼴 · 빈 몸통도 그대로 답함', () => {
    expect(tplRenderOf({ block: 'hero_photo', fields: { title: '제목' } }).html).toContain('제목');
    expect(tplRenderOf(undefined).fields).toEqual([]);
  });
});
