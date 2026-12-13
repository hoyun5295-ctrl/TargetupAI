// replaces: none
/**
 * 회사 상세 발송ID 목록을 못 읽으면 「등록된 발송ID가 없습니다」가 아니라 「못 읽음」으로 보인다(★ 2026-12-13 · 설계서 docs/2026-12-13-bito-console-followups-design.md F).
 *   읽기 = AdminDashboard.loadAgentIds(요청 번호 · 못 읽음 칸) → CompanyDetailModal → CompanyBasicTab(못 읽음 문구 + 다시 읽기).
 *   프론트 러너가 없어 소스 계약으로 본다.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { stripComments } from './helpers/producer-scan';

const FE = join(__dirname, '..', '..', '..', '..', 'frontend', 'src');
const read = (...p: string[]) => stripComments(readFileSync(join(FE, ...p), 'utf8').replace(/\r\n/g, '\n'));
const DASH = read('pages', 'AdminDashboard.tsx');
const MODAL = read('components', 'admin', 'company-detail', 'CompanyDetailModal.tsx');
const TAB = read('components', 'admin', 'company-detail', 'tabs', 'CompanyBasicTab.tsx');

function loadBody() {
  const start = DASH.indexOf('const loadAgentIds = async (companyId: string, opening = false) => {');
  expect(start).toBeGreaterThan(0);
  return DASH.slice(start, DASH.indexOf('\n  };', start));
}

describe('loadAgentIds = 마지막 요청 결과만 · 못 읽음은 따로 쓴다', () => {
  it('첫 await 앞에서 번호를 올리고, 마지막 await 뒤 · 상태 쓰기 앞에서 번호를 비교한다', () => {
    const body = loadBody();
    const inc = body.indexOf('const mine = ++agentIdsSeq.current;');
    const guard = body.indexOf('if (mine !== agentIdsSeq.current) return;');
    expect(inc).toBeGreaterThan(0);
    expect(inc).toBeLessThan(body.indexOf('await '));
    expect(guard).toBeGreaterThan(body.lastIndexOf('await '));
    for (const set of ['setAgentIds(', 'setAgentIdsLoadFailed(']) {
      expect(body.indexOf(set)).toBeGreaterThan(guard);
      expect(body.split(set).length - 1).toBe(1);
    }
  });

  it('연 회사는 열 때만 바뀌고, 다른 회사의 다시 읽기는 번호를 올리기 전에 돌아간다(구현 2차 1R #1)', () => {
    const body = loadBody();
    const open = body.indexOf('if (opening) agentIdsCompany.current = companyId;');
    const skip = body.indexOf('else if (companyId !== agentIdsCompany.current) return;');
    expect(open).toBeGreaterThan(0);
    expect(skip).toBeGreaterThan(open);
    expect(skip).toBeLessThan(body.indexOf('++agentIdsSeq.current'));
    const tabs = read('components', 'admin', 'tabs', 'CompaniesTab.tsx');
    expect(tabs).toContain('loadAgentIds(c.id, true);');
    expect(tabs.match(/loadAgentIds\(/g)?.length).toBe(1);
  });

  it('못 읽으면(응답 실패 · 예외) 빈 목록 + 못 읽음 = 참 · 읽으면 거짓', () => {
    const body = loadBody();
    expect(body).toContain('if (res.ok) rows = (await res.json()).agentIds || [];');
    expect(body).toMatch(/\} catch \{\s*\}/); // 예외 = rows 가 null 그대로(못 읽음)
    expect(body).toContain('setAgentIds(rows || []);');
    expect(body).toContain('setAgentIdsLoadFailed(rows === null);');
    expect(DASH).toContain('const agentIdsSeq = useRef(0);');
  });
});

describe('못 읽음 칸이 기본정보 탭까지 간다', () => {
  it('대시보드 → 모달 → 탭으로 넘긴다', () => {
    expect(DASH).toMatch(/<CompanyDetailModal \{\.\.\.\{[^}]*\bagentIdsLoadFailed\b/);
    expect(MODAL).toMatch(/<CompanyBasicTab \{\.\.\.\{[^}]*\bagentIdsLoadFailed\b/);
  });

  it('탭은 빈 목록 문구보다 못 읽음을 먼저 보고, 다시 읽기는 같은 loadAgentIds 를 부른다', () => {
    const failed = TAB.indexOf('{agentIdsLoadFailed ? (');
    const list = TAB.indexOf(') : agentIds.length > 0 ? (');
    expect(failed).toBeGreaterThan(0);
    expect(list).toBeGreaterThan(failed);
    const block = TAB.slice(failed, list);
    expect(block).toContain('발송ID 목록을 불러오지 못했습니다.');
    expect(block).toContain('type="button"');
    expect(block).toContain('onClick={() => loadAgentIds(editCompany.id)}');
    expect(block).toContain('다시 읽기');
  });
});
