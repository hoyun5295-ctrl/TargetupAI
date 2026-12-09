/**
 * 겹친 창 키 처리 한 곳(CT) — ★ 1208 C181 HubModal 에서 옮김(1209 · CSS 없는 자리 · 공용 크레딧 확인 창도 같이 씀).
 * ★ 1209 맨 위 판정 = 이 파일 한 곳(여정 창 껍데기 · 관리자 창 껍데기도 이것을 씀) = 화면 한가운데를 실제로 덮은 요소가 이 창 안인가.
 *   문서 순서 · role · 겹침 숫자 · 단추 유무와 무관하게 눈에 보이는 맨 위 층이 키를 받는다(추측 0).
 *   그래서 창 위에 뜨는 층은 전부 키 주인이어야 한다 — 확인 창 · 세션 만료 경고 · 처리 중 덮개(조작 칸 0 = 층 자체에 초점 · Tab 은 층 안 · ESC 무동작)도 이 훅을 쓴다.
 *   맨 위일 때만 ESC 닫기 · Tab 창 안 순환. ref = 화면 전체를 덮는 겉 틀(배경 포함 · 조작 칸이 없는 층은 tabIndex -1).
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** 화면 맨 위에 보이는 요소 = 화면 한가운데 점을 덮은 요소(누름이 꺼진 층 = pointer-events none 은 빠짐 · 판정할 수 없으면 null) */
export function elementOnTop(): Element | null {
  return typeof document.elementFromPoint === 'function' ? document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2) : null;
}

/** 그 요소가 속한 층 = 가장 가까운 고정(position fixed) 조상(자기 포함) · 없으면 null = 페이지 층 */
function layerOf(n: Element | null): Element | null {
  for (; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    if (getComputedStyle(n).position === 'fixed') return n;
  }
  return null;
}

/**
 * 이 창(또는 화면)이 맨 위 층인가 = 한가운데 점을 덮은 요소의 층이 이 요소의 층과 같다.
 * 창 = 겉 틀이 고정 층(배경 포함) · 문서상 이 창 안에 따로 겹쳐 그린 고정 층(예시 미리보기 창 등)이 위면 그 층이 맨 위 ·
 * 화면(DM 편집기 · 붙은 블록 창) = 페이지 층 · 어떤 창 · 덮개(role 표시와 무관)든 화면을 덮으면 맨 위 아님 · 판정할 수 없으면(측정 불가) 맨 위로 본다
 */
export function isTopDialog(el: HTMLElement | null): boolean {
  if (!el) return false;
  const hit = elementOnTop();
  return !hit || layerOf(hit) === layerOf(el);
}

/**
 * 창 키 처리 한 곳 — 열면 창 안 첫 조작 칸(data-autofocus 가 있으면 그 칸 · 조작 칸이 없으면 겉 틀)으로 초점 · 맨 위 창일 때만 ESC 닫기 · Tab 창 안 순환 · 그 밖 키 = onKey ·
 * 닫으면 열릴 때의 document.activeElement 로 초점(HTML dialog 의 이전 초점 복원과 같은 규칙).
 * ★ 1209 초점은 창이 그려지는 그 커밋에서 바로 옮긴다(화면에 그려지기 전 · 뒤 창 단추에 초점이 남은 틈 0) · 60ms 뒤 한 번 더(늦게 그려지는 칸).
 * ref = role="dialog" 를 단 겉 틀(열린 그 커밋에 DOM 에 있어야 한다). 이 훅을 부르는 컴포넌트가 일찍 return null 하면 그 앞에서 부른다.
 */
export function useDialogKeys(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, onKey?: (e: KeyboardEvent) => void): void {
  const keys = useRef({ onClose, onKey });
  keys.current = { onClose, onKey };
  useLayoutEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    const visible = (box: HTMLElement) => Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
    const focusFirst = () => {
      const box = ref.current;
      if (!box) return;
      const f = visible(box);
      (f.find((el) => el.hasAttribute('data-autofocus')) ?? f[0] ?? box).focus();
    };
    focusFirst();
    const t = window.setTimeout(focusFirst, 60);
    const onDown = (e: KeyboardEvent) => {
      const box = ref.current;
      if (!box || !isTopDialog(box)) return;
      if (e.key === 'Escape') { keys.current.onClose(); return; }
      if (e.key === 'Tab') {
        // 맨 위 창일 때 Tab · Shift+Tab 은 창 안에서만 돈다(배경 카드로 빠지지 않게)
        const f = visible(box);
        const a = document.activeElement;
        if (!f.length) { e.preventDefault(); return; }
        const first = f[0], last = f[f.length - 1];
        if (!(a instanceof Node) || !box.contains(a)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
        else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
        return;
      }
      keys.current.onKey?.(e);
    };
    window.addEventListener('keydown', onDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onDown);
      if (back && document.contains(back)) back.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}
