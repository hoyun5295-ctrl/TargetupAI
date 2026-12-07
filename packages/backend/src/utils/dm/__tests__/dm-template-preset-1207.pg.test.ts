// replaces: none
/**
 * 템플릿 DM 발행 관문의 지정 명단 판정(presetSectionsLacking) — 실 PostgreSQL 판(★ 2026-12-07 §26-4 C-3 · Codex 2R)
 * 표 = 운영 schema-only 덤프 사본(dm_winners.section_id = uuid 칸 · 섹션 id 는 글자로 견준다).
 *   명단 있는 섹션 = 빠짐 아님 · 명단 없는 섹션 = 빠짐 · 다른 회사가 같은 DM id 로 넣은 줄 = 그 회사 명단이 아님 · 지정 아닌 줄 = 명단 아님
 */
import { describe, it, expect, vi } from 'vitest';
vi.hoisted(() => { if (!process.env.JWT_SECRET) process.env.JWT_SECRET = 'test-only-not-a-secret'; });
import { pool } from '../../../config/database';
import { insertMinimalRow } from '../../__tests__/pg/fixtures';
import { presetSectionsLacking } from '../dm-template-build';

const CO = 'c7120000-0000-4000-8000-000000000001';
const CO2 = 'c7120000-0000-4000-8000-000000000002';
const DM = 'c7120000-0000-4000-8000-0000000000d1';
const USER = 'c7120000-0000-4000-8000-0000000000b1';
const S_HAS = 'c7120000-0000-4000-8000-0000000000a1';
const S_NONE = 'c7120000-0000-4000-8000-0000000000a2';
const S_OTHER = 'c7120000-0000-4000-8000-0000000000a3';
const S_ROULETTE = 'c7120000-0000-4000-8000-0000000000a4';

describe('템플릿 DM 지정 명단 판정 — 실 PG', () => {
  it('그 회사 지정 명단이 있는 섹션만 빠짐에서 뺀다', async () => {
    await insertMinimalRow(pool, 'companies', { id: CO, company_name: '가나 상사', status: 'active' });
    await insertMinimalRow(pool, 'companies', { id: CO2, company_name: '다라 상사', status: 'active' });
    await insertMinimalRow(pool, 'users', { id: USER, company_id: CO, login_id: 't-dm-preset', phone: '010-0000-0000', user_type: 'user' });
    await insertMinimalRow(pool, 'dm_pages', { id: DM, company_id: CO, created_by: USER, title: '시험 DM' });
    await insertMinimalRow(pool, 'dm_winners', { company_id: CO, campaign_id: DM, section_id: S_HAS, win_method: 'preset' });
    await insertMinimalRow(pool, 'dm_winners', { company_id: CO2, campaign_id: DM, section_id: S_OTHER, win_method: 'preset' });
    await insertMinimalRow(pool, 'dm_winners', { company_id: CO, campaign_id: DM, section_id: S_ROULETTE, win_method: 'roulette' });
    const sections = [
      { id: S_HAS, type: 'lucky_draw', props: { draw_mode: 'preset' } },
      { id: S_NONE, type: 'lucky_draw', props: { draw_mode: 'preset' } },
      { id: S_OTHER, type: 'roulette', props: { win_mode: 'preset_only' } },
      { id: S_ROULETTE, type: 'roulette', props: { win_mode: 'mixed' } },
      { id: 'c7120000-0000-4000-8000-0000000000a5', type: 'lucky_draw', props: {} },   // 자동 추첨 = 판정 밖
    ];
    const lack = await presetSectionsLacking(CO, DM, sections);
    expect(lack.map((s) => s.id).sort()).toEqual([S_NONE, S_OTHER, S_ROULETTE].sort());
    // 지정 섹션 0 = DB 0 · 빈 답
    expect(await presetSectionsLacking(CO, DM, [{ id: S_HAS, type: 'lucky_draw', props: {} }])).toEqual([]);
  });
});
