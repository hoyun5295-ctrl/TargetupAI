// replaces: none
/**
 * 게이트웨이 V 발송ID 묶기 후보(★ 2026-12-13 · 설계서 docs/2026-12-13-bito-console-followups-design.md C · 서수란 T1 둘째 문장)
 *   판정(순수) = bitoBindCandidates · 배선 = 라우트 · 화면 소스 계약.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

vi.mock('../../config/database', () => ({
  query: vi.fn(async () => ({ rows: [] })),
  default: { connect: vi.fn() },
  pool: { connect: vi.fn() },
}));

import { bitoBindCandidates } from '../bito-sender-sync';
import { stripComments } from './helpers/producer-scan';

const BE = join(__dirname, '..', '..');
const read = (p: string) => stripComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'));
const FE_TAB = join(BE, '..', '..', 'frontend', 'src', 'components', 'admin', 'company-detail', 'tabs', 'CompanyBasicTab.tsx');

describe('판정 = 발급명 원장의 V 중 어느 회사에도 묶이지 않은 것 · 최근 발급(큰 번호) 먼저', () => {
  it('묶인 V · 중계 번호(B · C) 빠짐 · 숫자 내림차순', () => {
    const nameMap = new Map([
      ['V0024', '한국고용노동교육원'],
      ['B0015', '런소프트'],
      ['V0003', '옛 업체'],
      ['V0100', '새 업체'],
      ['C0006', '중계 업체'],
      ['V0025', '묶인 업체'],
    ]);
    const bound = new Map([['11111111-2222-3333-4444-555555555555', ['V0025']]]);
    expect(bitoBindCandidates(nameMap, bound)).toEqual([
      { agentSendId: 'V0100', custName: '새 업체' },
      { agentSendId: 'V0024', custName: '한국고용노동교육원' },
      { agentSendId: 'V0003', custName: '옛 업체' },
    ]);
  });

  it('원장이 비면(PAY 설정 없음 · 읽기 실패) 후보 없음', () => {
    expect(bitoBindCandidates(new Map(), new Map())).toEqual([]);
  });
});

describe('배선', () => {
  const companies = read(join(BE, 'routes', 'companies.ts'));
  const at = companies.indexOf("router.get('/:id/agent-ids/bito-candidates'");
  const handler = at < 0 ? '' : companies.slice(at, companies.indexOf('\nrouter.', at + 1));

  it('라우트 = 슈퍼관리자 · 원장 맵과 묶인 목록으로 판정 하나를 부름 · 칸 없음 = 503', () => {
    expect(handler).toContain("'/:id/agent-ids/bito-candidates', requireUuidId, requireSuperAdmin,");
    expect(handler).toMatch(/Promise\.all\(\[getAgentCustNameMap\(\), loadBitoAgentIds\(\)\]\)/);
    expect(handler).toContain('candidates: bitoBindCandidates(nameMap, bound)');
    expect(handler).toContain('isMissingSchemaError(error)');
    expect(handler).toContain('res.status(503).json(migrationPendingBody(');
  });

  const tab = read(FE_TAB);
  it('화면 = 칩이 발송ID 칸만 채움(묶기는 「추가」 그대로) · 다시 읽기 단추가 같은 읽기 함수 · 0개 · 실패도 그림', () => {
    expect(tab).toContain('/agent-ids/bito-candidates');
    // 읽기 함수 = 회사 목록(agentIds)이 바뀌면 새 함수 → 효과가 다시 읽음 · 응답은 부른 때의 목록(forIds)과 한 벌로 저장
    expect(tab).toMatch(/useEffect\(\(\) => \{ if \(agentMappingOpen\) loadBitoCandidates\(\); \}, \[agentMappingOpen, editCompany\.usageType, loadBitoCandidates\]\)/);
    const loader = tab.slice(tab.indexOf('const loadBitoCandidates = useCallback('), tab.indexOf('useEffect(() => { if (agentMappingOpen)'));
    expect(loader).toContain('const forIds = agentIds;');
    expect(loader).toContain('setBitoCandidates({ forIds, rows: Array.isArray(data.candidates) ? data.candidates : [] });');
    expect(loader).toMatch(/\}, \[editCompany\.id, agentIds\]\);\s*$/);
    // 묶였는가 = 서버(후보 응답) 하나 · 칩은 등록 중이거나 받아 둔 응답이 지금 목록 기준이 아니면 첫 그림부터 잠금 · 화면 쪽 거르기 없음 · 「추가」 처리 함수는 후보를 만지지 않음(기존 그대로)
    expect(tab).toContain('const bitoChipsLocked = agentIdSaving || !bitoCandidates || bitoCandidates.forIds !== agentIds;');
    expect(tab).not.toMatch(/bitoCandidates(\.rows)?\.filter\(/);
    const add = tab.slice(tab.indexOf('const handleAddAgentId'), tab.indexOf('const handleRemoveAgentId'));
    expect(add).not.toMatch(/BitoCandidates/);
    const chips = tab.slice(tab.indexOf('bitoCandidates.rows.map('), tab.indexOf('bitoCandidates.rows.map(') + 900);
    expect(chips).toContain('disabled={bitoChipsLocked}');
    expect(chips).toContain('type="button"');
    expect(chips).toContain('onClick={() => setNewAgentSendId(c.agentSendId)}');
    expect(chips).not.toMatch(/fetch\(|method:/);
    expect(tab).toContain('onClick={() => loadBitoCandidates()}');
    expect(tab).toContain('후보 다시 읽기');
    expect(tab).toContain('아직 묶이지 않은 게이트웨이 발송ID가 없습니다.');
    expect(tab).toContain('후보를 불러오지 못했습니다.');
  });
});
