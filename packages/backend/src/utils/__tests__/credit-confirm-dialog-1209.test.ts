/**
 * 1209 공용 크레딧 확인 창 = 겹친 창 맨 위 판정에 잡히는 dialog(C182 Codex 코드 1R #5 · Harold 「결함을 봤으면 고쳐야지」).
 * 결함 = 확인 창에 role="dialog" 가 없어 아래 큰 창(HubModal)의 Tab 가두기가 확인 창 단추로 초점을 못 보냄 · 자체 ESC 로 아래 창도 함께 닫힘(단축 URL 창).
 * 계약 = 확인 창은 몸 끝에 그리고(createPortal) role="dialog" + 키 처리 CT(useDialogKeys) 한 곳 · 자체 keydown 0 · CT 정의는 lib/dialog-keys 하나.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';

const FRONT = resolve(__dirname, '../../../../frontend/src');
const front = (p: string) => readFileSync(resolve(FRONT, p), 'utf8');
const sources = (readdirSync(FRONT, { recursive: true }) as string[]).filter((p) => /\.tsx?$/.test(p)).map((p) => p.replace(/\\/g, '/'));

describe('공용 크레딧 확인 창 = 맨 위 dialog', () => {
  it('확인 창 = 몸 끝 · role dialog · 키 처리 CT · 자체 keydown 0', () => {
    const cc = front('components/credit/CreditConfirmModal.tsx');
    expect(cc).toContain('ref={box} role="dialog" aria-modal="true" aria-labelledby={`${id}-h`}');
    expect(cc).toContain('useDialogKeys(box, open, onCancel);');
    expect(cc).toContain('return createPortal(');
    expect(cc).toContain('document.body,');
    expect(cc).not.toContain("addEventListener('keydown'");
  });
  it('키 처리 CT 정의 = lib/dialog-keys 한 곳(HubModal 은 다시 내보내기만)', () => {
    const defs = sources.filter((p) => /export function (isTopDialog|useDialogKeys)\b/.test(front(p)));
    expect(defs).toEqual(['lib/dialog-keys.ts']);
    expect(front('components/make/hub/HubModal.tsx')).toContain("export { isTopDialog, useDialogKeys } from '../../../lib/dialog-keys';");
  });
  it('확인 창을 띄우는 단축 URL 창 = 키 처리 CT(맨 위일 때만 ESC) · 자체 keydown 0', () => {
    const s = front('components/dm/DmShortLinkModal.tsx');
    expect(s).toContain('ref={box} role="dialog" aria-modal="true" aria-labelledby="dm-short-link-title"');
    expect(s).toContain('useDialogKeys(box, open, onClose);');
    expect(s).not.toContain("addEventListener('keydown'");
  });
  it('맨 위 판정 = lib/dialog-keys 한 곳(화면 가운데 점 · 추측 0) · 여정 창 껍데기 · 관리자 창 껍데기도 같은 판정', () => {
    const lib = front('lib/dialog-keys.ts');
    expect(lib).toContain('document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)');
    // 단추 유무로 층을 건너뛰지 않는다(3R · 요청 중 단추가 잠긴 여정 켜기 확인 창이 판정에서 빠져 뒤 작업 화면이 ESC 로 닫힘)
    expect(lib).not.toContain('elementsFromPoint');
    expect(lib).not.toContain('querySelector(FOCUSABLE)');
    // 맨 위 = 가운데 요소의 층(가장 가까운 고정 조상) = 이 요소의 층 · 이 창 안에 따로 겹친 고정 층(입구 화면 안 예시 미리보기 창)이 위면 그 층(5R) ·
    // role 표시와 무관(6R · role 없는 상세 발송 창도 덮으면 편집기는 맨 위 아님)
    expect(lib).toContain('return !hit || layerOf(hit) === layerOf(el);');
    expect(lib).toContain("if (getComputedStyle(n).position === 'fixed') return n;");
    expect(lib).not.toContain('dialogOnTop');
    // 창 밖 화면 키(DM 편집기 블록 지우기 · 붙은 블록 창 ESC) = 그 화면이 맨 위 층일 때만
    expect(front('hooks/useDmKeyboardShortcuts.ts')).toContain('&& selectedSectionId && isTopDialog(root.current)) {');
    const dmPage = front('pages/DmBuilderPage.tsx');
    expect(dmPage).toContain("useDmKeyboardShortcuts({ enabled: mode === 'edit', root: editRoot });");
    expect(dmPage).toContain('<div ref={editRoot} className="dm-builder"');
    const block = front('components/dm/build/BlockEditModal.tsx');
    expect(block).toContain("if (e.key === 'Escape' && isTopDialog(aside.current)) onClose();");
    expect(block).toMatch(/<aside\s+ref=\{aside\}/);
    const gallery = front('components/inapp/InAppEntryGallery.tsx');
    expect(gallery).toContain('useDialogKeys(root, true, onClose);');
    expect(gallery).not.toContain("addEventListener('keydown'");
    expect(sources.filter((p) => /elements?FromPoint\(/.test(front(p)))).toEqual(['lib/dialog-keys.ts']);
    expect(sources.filter((p) => /export function elementOnTop\b/.test(front(p)))).toEqual(['lib/dialog-keys.ts']);
    expect(front('components/journey/JourneyModalShell.tsx')).toContain('const isTop = () => isTopDialog(rootRef.current);');
    const admin = front('components/admin/ui/admin-ui.tsx');
    expect(admin).toContain("isTopDialog(layer) ? layer : (elementOnTop()?.closest<HTMLElement>('.fixed') ?? null)");
    expect(admin).toContain('if (!top) return;');
  });
  it('세션 만료 경고 = 키 처리 CT(어느 창 위에서도 맨 위 · 열린 그 커밋에 세션 연장 초점 · 닫히는 동안 판정에서 빠짐 · ESC 로 안 닫힘)', () => {
    const s = front('components/SessionTimeoutModal.tsx');
    expect(s).toContain('useDialogKeys(box, isOpen, () => {});');
    expect(s).toContain('ref={box}\n      role="dialog"');
    expect(s).toMatch(/onClick=\{onExtend\}\s+data-autofocus/);
    // 열린 그 커밋에 겉 틀이 있다(초점을 그 자리에서 옮김) · 닫히며 흐려지는 동안 누름 · 맨 위 판정에서 빠짐
    expect(s).toContain('if (!visible && !isOpen) return null;');
    expect(s).toContain("pointerEvents: isOpen ? undefined : 'none',");
    const lib = front('lib/dialog-keys.ts');
    expect(lib).toContain("(f.find((el) => el.hasAttribute('data-autofocus')) ?? f[0] ?? box).focus();");
    // 초점 = 창을 그린 커밋에서 바로(useLayoutEffect · 뒤 창 단추에 초점이 남는 틈 0) + 60ms 뒤 한 번 더
    expect(lib).toContain('useLayoutEffect(() => {');
    expect(lib).not.toMatch(/\buseEffect\(/);
    expect(lib).toMatch(/focusFirst\(\);\s+const t = window\.setTimeout\(focusFirst, 60\);/);
  });
  it('창 위에 뜨는 층 = 전부 키 주인 · 처리 중 덮개 셋(초점 = 덮개 · Tab 덮개 안 · ESC 무동작) · 진단 닫기 확인(몸 끝 dialog · ESC = 계속)', () => {
    const covers: [string, string][] = [
      ['pages/ImageStudioPage.tsx', 'useDialogKeys(busyRef, busy, () => {});'],
      ['pages/ShortsCfPage.tsx', 'useDialogKeys(busyRef, planning, () => {});'],
      ['pages/ViralOrderPage.tsx', 'useDialogKeys(busyRef, planning || making, () => {});'],
    ];
    for (const [p, hook] of covers) {
      const s = front(p);
      expect({ p, hook: s.includes(hook) }).toEqual({ p, hook: true });
      expect({ p, cover: s.includes('<div ref={busyRef} tabIndex={-1} className="fixed inset-0 z-[2500]') }).toEqual({ p, cover: true });
      expect({ p, n: s.split('role="status"').length - 1 }).toEqual({ p, n: 1 });
    }
    // 공용 창 틀(ModalBase · DM · 스튜디오 변형 창 등 17곳) = 같은 CT(4R · 변형 창이 열려도 초점이 뒤 소재 단추에 남아 Enter 가 발사대를 다시 엶)
    const mb = front('components/dm/modals/ModalBase.tsx');
    expect(mb).toContain('useDialogKeys(box, open, () => { if (closeOnEsc) onClose(); });');
    expect(mb).toContain('ref={box}\n      role="dialog"');
    expect(mb).not.toContain("addEventListener('keydown'");
    const d = front('components/marketing-diagnosis/DiagnosisModal.tsx');
    expect(d).toContain('useDialogKeys(confirmRef, confirmClose, () => setConfirmClose(false));');
    expect(d).toContain('{confirmClose && createPortal(');
    expect(d).toContain('<div ref={confirmRef} role="dialog" aria-modal="true" aria-labelledby="dx-confirm-close-title"');
  });
  it('영상 스튜디오 큰 창 닫기 = 확인 창 덧댄 막기 없음(확인 창이 맨 위 판정으로 키를 받음)', () => {
    const v = front('pages/VideoStudioPage.tsx');
    expect(v).toContain('const closeEx = () => { drop(); setExOpen(false); };');   // 조건 없이 닫음(drop = 기다리던 답 버리기 · C214)
    expect(v).not.toContain('if (confirm) return');
  });
});
