/**
 * C201 ⑤ 알림톡 템플릿 숨기기 — 거르는 곳 한 벌(F1)(★ 2026-12-22 · 설계서 docs/2026-12-22-c201-five-tickets-design.md §6)
 *   서버 저장 · 권한 · 칸 없음 503 = c201-template-hide-1222.pg.test.ts
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { alimtalkStateOfStep, pickableTemplates } from '../../../../frontend/src/lib/alimtalk-catalog';

const FE = join(__dirname, '../../../../frontend/src');
const src = (p: string) => readFileSync(join(FE, p), 'utf8');
const tpl = (id: string, hidden_at: string | null = null) => ({ id, template_code: `T_${id}`, profile_id: 'p1', content: '안녕하세요', status: 'APPROVED', hidden_at }) as any;

describe('C201 ⑤ 템플릿 숨기기', () => {
  const list = [tpl('a'), tpl('b', '2026-12-22T00:00:00Z'), tpl('c')];

  it('F1 고르는 목록 = 숨긴 것 빠짐 · 지금 골라진 것은 id 로도 코드로도 남음', () => {
    expect(pickableTemplates(list).map((t) => t.id)).toEqual(['a', 'c']);
    expect(pickableTemplates(list, 'b').map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(pickableTemplates(list, 'T_b').map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(pickableTemplates(list, '').map((t) => t.id)).toEqual(['a', 'c']);
  });

  it('F1 여정 칸 — 숨긴 템플릿을 쓰는 칸은 그대로 채워진다(목록 전체로 판정)', () => {
    const senders = [{ id: 'p1', approval_status: 'APPROVED' }] as any;
    const st = alimtalkStateOfStep({ alimtalkProfileId: 'p1', alimtalkTemplateCode: 'T_b', alimtalkVariableMap: { '#{이름}': '@@name@@' } }, list, senders);
    expect(st).toMatchObject({ templateId: 'b', templateCode: 'T_b', variableMap: { '#{이름}': '@@name@@' } });
  });

  it('고르는 화면 셋이 같은 함수를 쓴다 · 저장 문도 하나', () => {
    expect(src('components/alimtalk/AlimtalkChannelPanel.tsx')).toMatch(/pickableTemplates\(templates, value\.templateCode\)/);
    expect(src('components/alimtalk/AlimtalkTemplatePickerModal.tsx')).toMatch(/pickableTemplates\(mine, selectedId\)/);
    expect(src('components/alimtalk/AlimtalkManagementSection.tsx')).toMatch(/seesHidden \? list : pickableTemplates\(list\)/);
    for (const p of ['components/alimtalk/AlimtalkTemplatePickerModal.tsx', 'components/alimtalk/AlimtalkManagementSection.tsx']) {
      expect(src(p)).toMatch(/saveTemplateHidden\(/);
      expect(src(p)).not.toMatch(/\/hidden`/);
    }
  });
});
