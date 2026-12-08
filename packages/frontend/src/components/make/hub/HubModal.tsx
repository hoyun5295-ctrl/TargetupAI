/**
 * ★ 1208 C180 DM · 이메일 첫 화면 큰 창 껍데기 — 템플릿 창 · 만든 것 창이 같이 쓴다(설계서 §2-5).
 * 제자리 그림(portal 0 · 지금 창들과 같은 층 z 1000) · 열면 닫기 단추로 초점 · 닫으면 연 자리로 초점 되돌림 · 몸 스크롤 잠금 ·
 * ESC = 이 창 뒤(문서 순서)에 보이는 다른 [role="dialog"] 가 없을 때만 닫음(마법사 · 상세 · 확인 창이 위에 있으면 그것만 닫힌다).
 * after = 창 패널 밖 형제로 그림(패널 transform 안에 fixed 창이 갇히지 않게 · 마법사).
 */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import '../../../styles/make-hub.css';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** 이 창이 가장 위 창인가 = 문서 순서로 뒤에 보이는 다른 dialog 가 없다 */
export function isTopDialog(el: HTMLElement | null): boolean {
  if (!el) return false;
  const all = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'));
  const at = all.indexOf(el);
  return at >= 0 && all.slice(at + 1).every((d) => d.getClientRects().length === 0);
}

export default function HubModal({ open, onClose, tone, title, desc, toolbar, children, after, onKey }: {
  open: boolean; onClose: () => void; tone: 'dm' | 'email';
  title: string; desc?: ReactNode; toolbar?: ReactNode; children: ReactNode; after?: ReactNode;
  /** 이 창이 맨 위일 때만 받는 키(만든 것 창 ← →) */
  onKey?: (e: KeyboardEvent) => void;
}) {
  const id = useId();
  const ov = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const keys = useRef({ onClose, onKey });
  keys.current = { onClose, onKey };

  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = window.setTimeout(() => closeBtn.current?.focus(), 60);
    const onDown = (e: KeyboardEvent) => {
      const box = ov.current;
      if (!box || !isTopDialog(box)) return;
      if (e.key === 'Escape') { keys.current.onClose(); return; }
      if (e.key === 'Tab') {
        // 맨 위 창일 때 Tab · Shift+Tab 은 창 안에서만 돈다(배경 카드로 빠지지 않게)
        const f = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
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
      document.body.style.overflow = prev;
      if (back && document.contains(back)) back.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <>
      <div ref={ov} className={`mh mh-${tone} mh-ov`} role="dialog" aria-modal="true" aria-labelledby={`${id}-h`}
        onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="mh-md">
          <div className="mh-mhd">
            <div className="min-w-0">
              <h2 id={`${id}-h`}>{title}</h2>
              {desc && <p className="mh-keep">{desc}</p>}
            </div>
            <button ref={closeBtn} type="button" className="mh-x" onClick={onClose} aria-label="닫기"><X className="w-5 h-5" /></button>
          </div>
          {toolbar && <div className="mh-tb">{toolbar}</div>}
          {children}
        </div>
      </div>
      {after}
    </>
  );
}
