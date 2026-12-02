/**
 * ★ 2026-12-01 C170 C — 이미지 스튜디오 장면 힌트 칸 소스 계약(설계서 §3-C · 뿌리 R115 입력칸의 보임 · 열림을 그 칸 값에 묶음)
 *   옛: <details open={!!make.hint}> = 글자를 다 지우면 다시 그릴 때 접혀 칸이 사라졌다.
 *   장면 힌트 입력칸 = 접이식 밖 · 늘 보임 · 프론트 전수(<details> open = 값 식 0) = root-ledger R115
 */
import { describe, it, expect } from 'vitest';
import { stripComments } from './helpers/producer-scan';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';

const FRONT = resolve(__dirname, '../../../../frontend/src');
const strip = (s: string) => stripComments(s.replace(/\r\n/g, '\n'));

describe('C 장면 힌트', () => {
  it('장면 힌트 입력칸 = 접이식 밖(늘 보임) · 두 화면이 같은 칸(StudioMakeFields)', () => {
    const s = strip(readFileSync(join(FRONT, 'components/studio/StudioMake.tsx'), 'utf8'));
    const hint = s.slice(s.indexOf('const hintSection = ('), s.indexOf('return (', s.indexOf('const hintSection = (')));
    expect(hint).toContain('value={make.hint}');
    expect(hint).not.toMatch(/<details|<summary/);
    const fields = s.slice(s.indexOf('export function StudioMakeFields('));
    expect(fields.match(/\{hintSection\}/g)?.length).toBe(2); // 행사 · 제품 할인 두 갈래
    const dm = strip(readFileSync(join(FRONT, 'components/dm/build/StudioInsertModal.tsx'), 'utf8'));
    expect(dm).toContain('<StudioMakeFields');
    expect(dm).not.toContain('make.hint');
  });
});
