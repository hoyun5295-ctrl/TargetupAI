/**
 * ★ 1208 C180 DM · 이메일 첫 화면 큰 창 껍데기 — 템플릿 창 · 만든 것 창이 같이 쓴다(설계서 §2-5).
 * 제자리 그림(portal 0 · 지금 창들과 같은 층 z 1000) · 열면 닫기 단추로 초점 · 닫으면 연 자리로 초점 되돌림 · 몸 스크롤 잠금 ·
 * ESC = 이 창 뒤(문서 순서)에 보이는 다른 [role="dialog"] 가 없을 때만 닫음(마법사 · 상세 · 확인 창이 위에 있으면 그것만 닫힌다).
 * after = 창 패널 밖 형제로 그림(패널 transform 안에 fixed 창이 갇히지 않게 · 마법사).
 * ★ 1208 C181 키 처리 = useDialogKeys 한 곳(고르기 창 · 미리보기 창 · 발사대도 같이 씀 · 설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md §2-9) ·
 *   tone 넷 · keepMounted = 닫혀도 그대로 두고 덮개만 hidden(이미지 템플릿 창 = 보던 쪽 유지).
 */
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import '../../../styles/make-hub.css';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export type HubTone = 'dm' | 'email' | 'studio' | 'inapp';

/** 몸 스크롤 잠금 = 열린 창 수(인앱 유형 창 + 마법사처럼 겹친 창이 한 번에 닫혀도 처음 값으로 돌아감 · 닫히는 순서와 무관) */
let bodyLocks = 0;
let bodyPrev = '';

/** 이 창이 가장 위 창인가 = 문서 순서로 뒤에 보이는 다른 dialog 가 없다 */
export function isTopDialog(el: HTMLElement | null): boolean {
  if (!el) return false;
  const all = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'));
  const at = all.indexOf(el);
  return at >= 0 && all.slice(at + 1).every((d) => d.getClientRects().length === 0);
}

/**
 * 창 키 처리 한 곳 — 열면 창 안 첫 조작 칸으로 초점 · 맨 위 창일 때만 ESC 닫기 · Tab 창 안 순환 · 그 밖 키 = onKey ·
 * 닫으면 열릴 때의 document.activeElement 로 초점(HTML dialog 의 이전 초점 복원과 같은 규칙).
 * ref = role="dialog" 를 단 겉 틀. 이 훅을 부르는 컴포넌트가 일찍 return null 하면 그 앞에서 부른다.
 */
export function useDialogKeys(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, onKey?: (e: KeyboardEvent) => void): void {
  const keys = useRef({ onClose, onKey });
  keys.current = { onClose, onKey };
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    const visible = (box: HTMLElement) => Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
    const t = window.setTimeout(() => { const box = ref.current; if (box) visible(box)[0]?.focus(); }, 60);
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

export default function HubModal({ open, onClose, tone, title, desc, toolbar, children, after, onKey, keepMounted = false }: {
  open: boolean; onClose: () => void; tone: HubTone;
  title: string; desc?: ReactNode; toolbar?: ReactNode; children: ReactNode; after?: ReactNode;
  /** 이 창이 맨 위일 때만 받는 키(만든 것 창 ← →) */
  onKey?: (e: KeyboardEvent) => void;
  /** 참 = 닫혀도 그대로 두고 덮개에 hidden(안 상태 · 보던 쪽 유지) · 초점 · 키 · 몸 스크롤 잠금은 열렸을 때만 */
  keepMounted?: boolean;
}) {
  const id = useId();
  const ov = useRef<HTMLDivElement>(null);
  useDialogKeys(ov, open, onClose, onKey);
  useEffect(() => {
    if (!open) return;
    if (bodyLocks++ === 0) { bodyPrev = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    return () => { if (--bodyLocks === 0) document.body.style.overflow = bodyPrev; };
  }, [open]);

  if (!open && !keepMounted) return null;
  return (
    <>
      <div ref={ov} className={`mh mh-${tone} mh-ov`} role="dialog" aria-modal="true" aria-labelledby={`${id}-h`} hidden={!open}
        onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="mh-md">
          <div className="mh-mhd">
            <div className="min-w-0">
              <h2 id={`${id}-h`}>{title}</h2>
              {desc && <p className="mh-keep">{desc}</p>}
            </div>
            <button type="button" className="mh-x" onClick={onClose} aria-label="닫기"><X className="w-5 h-5" /></button>
          </div>
          {toolbar && <div className="mh-tb">{toolbar}</div>}
          {children}
        </div>
      </div>
      {after}
    </>
  );
}
