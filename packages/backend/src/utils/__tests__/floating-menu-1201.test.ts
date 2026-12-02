/**
 * ★ 2026-12-01 C170 D — 떠 있는 메뉴 · 고르기 목록 공용 층(frontend components/common/FloatingMenu.tsx) 소스 계약(설계서 §3-D · 뿌리 R114)
 *   백엔드 vitest 가 프론트 소스를 읽는다(프론트 시험 도구 0 · 키보드 · 겹침 = 미리보기 실측을 보고에 첨부).
 *   ① role="menu" 를 그리는 파일 전수(기계 추출) = root-ledger R114
 *   ② 줄 · 스크롤 칸 안 absolute 메뉴 0(RowActions · ZoneMoreMenu · CUI_MENU) ③ D2 결함 판정분(SearchableSelect · TargetSendModal 두 층)
 *   ④ 층 자체(포털 · fixed · 자리 · 닫기 · 키보드 순서)
 */
import { describe, it, expect } from 'vitest';
import { stripComments } from './helpers/producer-scan';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';

const FRONT = resolve(__dirname, '../../../../frontend/src');
const strip = (s: string) => stripComments(s.replace(/\r\n/g, '\n'));
const code = (rel: string) => strip(readFileSync(join(FRONT, rel), 'utf8'));

describe('② 줄 · 스크롤 칸 안 absolute 메뉴 0', () => {
  it('ZoneMoreMenu · RowActions = FloatingMenu 를 부르고 자기 포털 · absolute 층 0', () => {
    for (const [f, start] of [['components/zone/ZoneHeader.tsx', 'export function ZoneMoreMenu'], ['components/console/RowActions.tsx', 'export default function RowActions']] as const) {
      const s = code(f);
      expect(s, f).toMatch(/import FloatingMenu from '\.\.\/common\/FloatingMenu';/);
      const body = s.slice(s.indexOf(start));
      expect(body, f).toContain('<FloatingMenu');
      expect(body, f).not.toContain('createPortal(');
      expect(body, f).not.toMatch(/className=\{?[`"'][^`"']*\babsolute\b[^`"']*(top-full|right-0)/);
      expect(body, f).toContain('role="menuitem"');
    }
  });
  it('CUI_MENU = 겉모양만(자리 클래스 0)', () => {
    const s = code('utils/console-ui.ts');
    const v = s.slice(s.indexOf('export const CUI_MENU ='), s.indexOf('export const CUI_MENU_ITEM ='));
    expect(v).not.toMatch(/\b(absolute|right-0|top-full|mt-1|z-\d+)\b/);
  });
});

describe('③ D2 결함 판정분 = 같은 층', () => {
  it('SearchableSelect 목록 = 포털 listbox · 입력칸 기준 · 바깥 스크롤에 따라감', () => {
    const s = code('components/SearchableSelect.tsx');
    expect(s).toContain("import FloatingMenu from './common/FloatingMenu';");
    expect(s).toContain('<FloatingMenu anchorRef={inputRef} open={open} onClose={closeSession} kind="listbox" align="stretch" maxHeight={240} closeOnScroll={false} panelRef={listRef}');
    expect(s).not.toMatch(/className=\{?[`"'][^`"']*\babsolute\b[^`"']*\b(top-full|mt-1)\b/);
  });
  it('TargetSendModal 변수 메뉴 · 브랜드 링크 판 = 같은 층', () => {
    const s = code('components/TargetSendModal.tsx');
    expect(s).toContain('<FloatingMenu anchorRef={varBtnRef} open={varMenuOpen}');
    expect(s).toContain('<FloatingMenu anchorRef={linkBtnRef} open={linkMenuOpen} onClose={() => setLinkMenuOpen(false)} kind="dialog"');
    expect(s).not.toMatch(/absolute bottom-full/);
  });
});

describe('④ 층 자체', () => {
  const s = code('components/common/FloatingMenu.tsx');
  it('body 포털 · fixed · 트리거 좌표 · 아래 모자라면 위로 · 높이 = 가용 높이', () => {
    expect(s).toContain('return createPortal(');
    expect(s).toContain('document.body,');
    expect(s).toContain("position: 'fixed', zIndex: 1500, overflowY: 'auto'");
    expect(s).toContain('const up = need > below && above > below;');
    expect(s).toContain('const maxH = Math.min(cap, Math.max(MIN_ITEM_H, up ? above : below));');
  });
  it('닫기 = 바깥 누름(트리거 · 층 밖) · Esc(포커스 트리거로) · 바깥 스크롤 · 창 크기', () => {
    expect(s).toContain('if (!anchorRef.current?.contains(t) && !ref.current?.contains(t)) close();');
    expect(s).toMatch(/if \(e\.key === 'Escape'\) \{[\s\S]*?close\(\);\s*if \(inside\) anchorRef\.current\?\.focus/);
    expect(s).toContain('if (t instanceof Node && ref.current?.contains(t)) return;');
    expect(s).toContain("window.addEventListener('scroll', onScroll, true);");
    expect(s).toContain("window.addEventListener('resize', onResize);");
  });
  it('키보드 순서 = 트리거 Tab → 층 첫 칸 · 마지막 칸 Tab → 트리거 다음(기본 Tab 안 막음) · 첫 칸 Shift+Tab → 트리거 · menu 화살표', () => {
    // 트리거에서 누른 Tab 만(층 안 마지막 칸 Tab 은 트리거로 이미 옮겨진 뒤라 activeElement 로 보면 첫 칸으로 되돌아감 · 구현 1R #3)
    expect(s).toMatch(/if \(e\.key === 'Tab' && !e\.shiftKey && anchorRef\.current && e\.target === anchorRef\.current\) \{\s*const first = focusables\(\)\[0\];\s*if \(first\) \{ e\.preventDefault\(\); first\.focus/);
    expect(s).not.toContain('document.activeElement === anchorRef.current');
    const last = s.slice(s.indexOf('if (!e.shiftKey && i === list.length - 1) {'), s.indexOf('} else if (e.shiftKey && i === 0) {'));
    expect(last).toContain('anchorRef.current?.focus({ preventScroll: true });');
    expect(last).not.toContain('preventDefault');
    const first = s.slice(s.indexOf('} else if (e.shiftKey && i === 0) {'));
    expect(first.slice(0, 200)).toContain('e.preventDefault();');
    expect(s).toContain("if (kind === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {");
    expect(s).toContain("ref.current?.querySelector<HTMLElement>(MENU_ITEM)?.focus({ preventScroll: true });");
  });
});
