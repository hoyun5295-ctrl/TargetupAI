/**
 * ★ 1208 C180 DM · 이메일 첫 화면 큰 창 껍데기 — 템플릿 창 · 만든 것 창이 같이 쓴다(설계서 §2-5).
 * 제자리 그림(portal 0 · 지금 창들과 같은 층 z 1000) · 열면 닫기 단추로 초점 · 닫으면 연 자리로 초점 되돌림 · 몸 스크롤 잠금 ·
 * ESC = 이 창 뒤(문서 순서)에 보이는 다른 [role="dialog"] 가 없을 때만 닫음(마법사 · 상세 · 확인 창이 위에 있으면 그것만 닫힌다).
 * after = 창 패널 밖 형제로 그림(패널 transform 안에 fixed 창이 갇히지 않게 · 마법사).
 * ★ 1208 C181 키 처리 = useDialogKeys 한 곳(고르기 창 · 미리보기 창 · 발사대도 같이 씀 · 설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md §2-9) ·
 *   tone 넷 · keepMounted = 닫혀도 그대로 두고 덮개만 hidden(이미지 템플릿 창 = 보던 쪽 유지).
 */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useDialogKeys } from '../../../lib/dialog-keys';
import '../../../styles/make-hub.css';

// 키 처리 CT = lib/dialog-keys(1209 옮김 · 공용 크레딧 확인 창도 같이 씀) · 지금 가져다 쓰는 곳은 이 이름 그대로
export { isTopDialog, useDialogKeys } from '../../../lib/dialog-keys';

export type HubTone = 'dm' | 'email' | 'studio' | 'inapp' | 'video';   // ★ C182 video = 영상 스튜디오(주황 → 빨강)

/** 몸 스크롤 잠금 = 열린 창 수(인앱 유형 창 + 마법사처럼 겹친 창이 한 번에 닫혀도 처음 값으로 돌아감 · 닫히는 순서와 무관) */
let bodyLocks = 0;
let bodyPrev = '';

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
