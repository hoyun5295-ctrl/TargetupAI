/**
 * C201 ④ 080 — 읽는 순서 한 벌(E1) · 막다른 안내 0(E3)(★ 2026-12-22 · 설계서 docs/2026-12-22-c201-five-tickets-design.md §6)
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { opt080AppliedSql, opt080CompanySql, OPT080_REQUIRED_TEXT } from '../normalize';
import { READINESS_REASON } from '../planner-reasons';

const BE = join(__dirname, '../..');
const FE = join(__dirname, '../../../../frontend/src');
function sources(root: string): Array<{ file: string; code: string }> {
  const out: Array<{ file: string; code: string }> = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { if (!/^(node_modules|__tests__|dist)$/.test(e.name)) walk(p); continue; }
      if (!/\.tsx?$/.test(e.name) || /\.(test|verify)\.tsx?$/.test(e.name)) continue;
      const code = readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');
      out.push({ file: p.slice(root.length + 1).replace(/\\/g, '/'), code });
    }
  };
  walk(root);
  return out;
}
const be = sources(BE);
const fe = sources(FE);

describe('C201 ④ 080', () => {
  it('E1 회사 두 칸을 함께 읽는 글은 조각 하나뿐 · 회사 표의 opt_out_080_number 를 홀로 읽는 조회도 0', () => {
    expect(be.length).toBeGreaterThan(300);
    const both = be.filter((f) => /reject_number[^;\n]{0,60}opt_out_080_number|opt_out_080_number[^;\n]{0,60}reject_number/.test(f.code)).map((f) => f.file);
    expect(both).toEqual(['utils/normalize.ts']);
    const alone = be.filter((f) => /\bSELECT\b(?:(?!\bFROM\b)[\s\S])*?\bopt_out_080_number\b(?:(?!\bFROM\b)[\s\S])*?\bFROM\s+companies\b/.test(f.code)).map((f) => f.file);
    expect(alone).toEqual([]);
    expect(opt080CompanySql('c')).toBe("COALESCE(NULLIF(c.opt_out_080_number, ''), c.reject_number)");
    expect(opt080AppliedSql('u', 'c')).toBe("COALESCE(NULLIF(u.opt_out_080_number, ''), COALESCE(NULLIF(c.opt_out_080_number, ''), c.reject_number))");
  });

  it('E3 080 이 없다는 안내 = 상수 한 벌(서버 = 화면) · 「설정에서 등록」 문장과 설정으로 보내는 단추 0', () => {
    const feText = /OPT080_REQUIRED_TEXT = '([^']+)'/.exec(readFileSync(join(FE, 'constants/opt080.ts'), 'utf8'))?.[1];
    expect(feText).toBe(OPT080_REQUIRED_TEXT);
    // 080(무료수신거부)을 말하면서 등록 · 설정을 시키는 글 = 상수 파일에만(한줄로 담당자에게 요청하라는 글은 막다른 길이 아니다)
    const nag = /['"`>][^'"`<>\n]*(?:080|무료수신거부|무료거부|수신거부번호)[^'"`<>\n]*(?:등록|설정)[^'"`<>\n]*(?:주세요|하세요|필요|하기|바꿀 수|표시됩니다|가능합니다)[^'"`<>\n]*['"`<]/g;
    const hits = [...be.map((f) => ({ ...f, side: 'be' })), ...fe.map((f) => ({ ...f, side: 'fe' }))]
      .flatMap((f) => [...f.code.matchAll(nag)].map((m) => `${f.side}:${f.file} ${m[0].slice(0, 80)}`))
      .filter((h) => !/^be:utils\/normalize\.ts |^fe:constants\/opt080\.ts |한줄로 담당자에게 요청해/.test(h));
    expect(hits).toEqual([]);
    expect(READINESS_REASON.NO_080).toEqual({ text: OPT080_REQUIRED_TEXT, path: null });
    expect(fe.filter((f) => /OPT080_MISSING/.test(f.code)).map((f) => f.file)).toEqual([]);
  });

  it('고객사 설정 화면 = 080 입력칸 0 · 저장 몸에서 뺀다', () => {
    const s = fe.find((f) => f.file === 'pages/Settings.tsx')!.code;
    expect(s).not.toMatch(/reject_number: e\.target\.value/);
    expect(s).toMatch(/\{[^}]*\breject_number,[^}]*\.\.\.rest \} = settings/);
  });

  it('슈퍼관리자 저장 = 그 창에서 바꾼 080 만 싣는다(열어 둔 사이 바뀐 번호를 옛 값으로 되돌리지 않는다)', () => {
    const co = fe.find((f) => f.file === 'components/admin/company-detail/CompanyDetailModal.tsx')!.code;
    // ★ 2026-12-24 C207 같은 규칙을 사업자 · 업종 칸까지(changed 하나)
    expect(co).toContain('(editCompany[k] === loaded[k] ? undefined : editCompany[k])');
    expect(co).toContain("rejectNumber: changed('rejectNumber')");
    const user = fe.find((f) => f.file === 'components/admin/modals/UserEditModal.tsx')!.code;
    expect(user).toMatch(/!== loaded080\.number \? \{ optOut080Number:/);
    expect(user).toMatch(/!== loaded080\.sync \? \{ optOutAutoSync:/);
    expect(be.find((f) => f.file === 'routes/admin.ts')!.code).toContain('const opt080Changed = rejectNumber != null');
  });
});
