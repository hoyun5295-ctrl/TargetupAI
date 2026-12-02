/**
 * FloatingMenu.tsx — 떠 있는 메뉴 · 고르기 목록 · 작은 판의 공용 층(★ 2026-12-01 C170 D · 뿌리 R114)
 *
 * 왜 있는가:
 *   줄 · 스크롤 칸 · 둥근 카드 안에 absolute 로 그린 떠 있는 층은 그 칸의 쌓임 맥락 · 잘림에 갇힌다
 *   (카카오 표 줄 ⋯ 메뉴가 다음 줄 고정 칸에 덮임 · 최소과금 창 회사 목록 끝이 창 몸통에 가려짐 ·
 *   타겟 발송 작성 카드 변수 메뉴가 낮은 화면에서 카드 위로 잘림).
 *   → body 포털 + fixed + 트리거 좌표로 자리를 잡는다. 부모 맥락과 무관하니 같은 일이 다시 생길 자리가 없다.
 *   ZoneMoreMenu(ZoneHeader.tsx)의 메뉴 층(자리 계산 · 닫기 규칙)을 그대로 옮겨 왔다.
 *
 * 소유:
 *   - 자리: 아래 자리가 모자라고 위가 더 넓으면 위로 · 높이 = 가용 높이(한 항목 44 는 보장) 안에서 스크롤 · 좌우 화면 안 묶기
 *   - 닫기: 바깥 누름 · Esc(포커스는 트리거로) · 바깥 스크롤 · 창 크기(따라가기 = 자리만 다시)
 *   - 키보드: 포털은 DOM 끝에 붙어 Tab 순서에서 빠진다 → 옛 「트리거 → 층 안 → 트리거 다음」 순서를 되살린다
 *       트리거에서 Tab = 층 첫 칸 · 층 마지막 칸에서 Tab = 트리거로 돌린 뒤 기본 Tab(= 트리거 다음 요소)
 *       층 첫 칸에서 Shift+Tab = 트리거 · menu 는 열 때 첫 항목 포커스 + 위아래 화살표
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

const GAP = 6;
const EDGE = 8;
const MIN_ITEM_H = 44;
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
const MENU_ITEM = '[role="menuitem"]:not([disabled])';

type Pos = { top?: number; bottom?: number; left?: number; right?: number; width?: number; maxHeight: number; maxWidth: number };

export interface FloatingMenuProps {
  /** 자리 기준이자 포커스를 돌려줄 곳(트리거 단추 · 입력칸) */
  anchorRef: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  /** menu = 항목(role=menuitem) · 열면 첫 항목 포커스 · 위아래 화살표 / listbox = 입력칸이 포커스를 쥔 고르기 목록 / dialog = 안에 입력이 있는 작은 판 */
  kind?: 'menu' | 'listbox' | 'dialog';
  /** right = 트리거 오른쪽 끝 맞춤 · left = 왼쪽 끝 · stretch = 트리거 폭 그대로 */
  align?: 'right' | 'left' | 'stretch';
  /** 겉모양만(자리 클래스 없이) */
  className?: string;
  /** 높이 상한(px) */
  maxHeight?: number;
  /** 좌우 화면 안 묶기 기준 폭(px) */
  minWidth?: number;
  /** false = 바깥 스크롤 · 창 크기에 닫지 않고 따라간다(입력 중 고르기 목록) */
  closeOnScroll?: boolean;
  panelRef?: MutableRefObject<HTMLDivElement | null>;
  label?: string;
  children: ReactNode;
}

export default function FloatingMenu({
  anchorRef, open, onClose, kind = 'menu', align = 'right', className = '', maxHeight, minWidth = 200,
  closeOnScroll = true, panelRef, label, children,
}: FloatingMenuProps) {
  const [pos, setPos] = useState<Pos | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const setRef = (el: HTMLDivElement | null) => { ref.current = el; if (panelRef) panelRef.current = el; };
  // 닫기 · 자리 함수는 한 번 단 듣기에서 최신 값을 읽는다
  const latest = useRef({ onClose, align, maxHeight, minWidth });
  latest.current = { onClose, align, maxHeight, minWidth };

  const place = () => {
    const a = anchorRef.current;
    const panel = ref.current;
    if (!a || !panel) return;
    const r = a.getBoundingClientRect();
    const { align: al, maxHeight: cap = Infinity, minWidth: W } = latest.current;
    const need = Math.min(panel.scrollHeight, cap);
    const below = window.innerHeight - r.bottom - GAP - EDGE;
    const above = r.top - GAP - EDGE;
    const up = need > below && above > below;
    const maxH = Math.min(cap, Math.max(MIN_ITEM_H, up ? above : below)); // 가용 높이 그대로(큰 최솟값은 다시 화면 밖으로 민다)
    let x: { left?: number; right?: number; width?: number };
    let edge: number;
    if (al === 'stretch') {
      edge = Math.min(Math.max(EDGE, r.left), Math.max(EDGE, window.innerWidth - r.width - EDGE));
      x = { left: edge, width: r.width };
    } else {
      edge = al === 'right'
        ? Math.min(Math.max(EDGE, window.innerWidth - r.right), Math.max(EDGE, window.innerWidth - W - EDGE))
        : Math.min(Math.max(EDGE, r.left), Math.max(EDGE, window.innerWidth - W - EDGE));
      x = al === 'right' ? { right: edge } : { left: edge };
    }
    // 긴 항목이 층을 넓혀도 반대쪽 가장자리가 화면 밖으로 나가지 않게(넘치면 글자 말줄임)
    const maxWidth = window.innerWidth - EDGE - edge;
    setPos(up ? { bottom: window.innerHeight - r.top + GAP, maxHeight: maxH, maxWidth, ...x } : { top: r.bottom + GAP, maxHeight: maxH, maxWidth, ...x });
  };

  // 열 때 한 번 재고(숨긴 채 그린 층의 실제 높이) 칠하기 전에 자리를 잡는다
  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // menu = 자리가 잡히면 첫 항목에 포커스(포털이라 Tab 으로는 못 들어온다) · 스크롤을 일으키지 않게
  const placed = pos !== null;
  useEffect(() => {
    if (!open || !placed || kind !== 'menu') return;
    ref.current?.querySelector<HTMLElement>(MENU_ITEM)?.focus({ preventScroll: true });
  }, [open, placed, kind]);

  useEffect(() => {
    if (!open) return;
    const close = () => latest.current.onClose();
    const focusables = () => Array.from(ref.current?.querySelectorAll<HTMLElement>(kind === 'menu' ? MENU_ITEM : FOCUSABLE) ?? []);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!anchorRef.current?.contains(t) && !ref.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const inside = ref.current?.contains(document.activeElement);
        close();
        if (inside) anchorRef.current?.focus({ preventScroll: true });
        return;
      }
      // 트리거에서 Tab = 층 첫 칸(옛 DOM 순서 = 트리거 바로 뒤가 층) · 키가 트리거에서 시작했을 때만
      //   (층 마지막 칸 Tab 은 층 처리가 포커스를 트리거로 돌린 뒤 같은 키로 여기 온다 = 활성 요소로 보면 첫 칸으로 되돌린다 · 구현 1R #3)
      if (e.key === 'Tab' && !e.shiftKey && anchorRef.current && e.target === anchorRef.current) {
        const first = focusables()[0];
        if (first) { e.preventDefault(); first.focus({ preventScroll: true }); }
      }
    };
    // 좌표가 낡는 순간: 바깥 스크롤(층 안 스크롤 제외) · 창 크기 변경
    const onScroll = (e: Event) => {
      const t = e.target;
      if (t instanceof Node && ref.current?.contains(t)) return;
      if (closeOnScroll) close(); else place();
    };
    const onResize = () => { if (closeOnScroll) close(); else place(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, closeOnScroll]);

  if (!open) return null;

  const onPanelKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const list = Array.from(ref.current?.querySelectorAll<HTMLElement>(kind === 'menu' ? MENU_ITEM : FOCUSABLE) ?? []);
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (kind === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? (i + 1) % list.length : (i <= 0 ? list.length - 1 : i - 1);
      list[next].focus({ preventScroll: true });
      return;
    }
    if (e.key !== 'Tab') return;
    if (!e.shiftKey && i === list.length - 1) {
      // 트리거로 돌린 뒤 기본 Tab 을 막지 않는다 = 트리거 다음 요소(옛 순서의 「층 다음」)로 간다
      anchorRef.current?.focus({ preventScroll: true });
      if (kind === 'menu') latest.current.onClose();
    } else if (e.shiftKey && i === 0) {
      e.preventDefault();
      anchorRef.current?.focus({ preventScroll: true });
      if (kind === 'menu') latest.current.onClose();
    }
  };

  const style: CSSProperties = pos
    ? {
        position: 'fixed', zIndex: 1500, overflowY: 'auto', overscrollBehavior: 'contain',
        top: pos.top ?? 'auto', bottom: pos.bottom ?? 'auto', left: pos.left ?? 'auto', right: pos.right ?? 'auto',
        width: pos.width, maxHeight: pos.maxHeight, maxWidth: pos.maxWidth,
      }
    // 첫 그림 = 숨긴 채 재기만(자리 클래스가 남아 있어도 덮는다)
    : { position: 'fixed', zIndex: 1500, top: 0, left: 0, bottom: 'auto', right: 'auto', visibility: 'hidden', overflowY: 'auto', maxHeight: maxHeight };

  return createPortal(
    <div
      ref={setRef}
      role={kind === 'listbox' ? undefined : kind}
      aria-label={label}
      style={style}
      className={className}
      onKeyDown={onPanelKey}
    >
      {children}
    </div>,
    document.body,
  );
}
