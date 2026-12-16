/**
 * ConfirmModal.tsx — Generic 확인 모달 (D212+ 2026-05-23 Harold 명시)
 *
 * 본질: native confirm() 영구 폐기 — 항상 커스텀 다크 톤 모달 의무 (영구 룰 feedback_no_native_browser_dialog 정합)
 *   - mode 영역 분기 (default / info / warning / danger)
 *   - 다크 톤 매트릭스 (bg-slate-900 + border-white/10 + rounded-2xl + shadow-2xl)
 *   - ESC 닫기 + backdrop click 닫기 + autoFocus on confirm button
 *
 * 사용 패턴:
 *   const [confirm, setConfirm] = useState<ConfirmState | null>(null);
 *   ...
 *   setConfirm({ mode: 'danger', title: '...', description: '...', onConfirm: async () => {...} });
 *   ...
 *   <ConfirmModal state={confirm} onClose={() => setConfirm(null)} />
 */

import { useLightSurface } from './zone/surface-tone';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBodyFlag } from '../lib/surface-flags';
import { X, AlertTriangle, Info, AlertCircle, Check } from 'lucide-react';

export type ConfirmMode = 'default' | 'info' | 'warning' | 'danger';

export interface ConfirmState {
  mode?: ConfirmMode;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void | Promise<void>;
  /** ★ 2026-10-14 둘째 동작(선택) — "반영하고 테스트 / 수정 전 화면으로 테스트"처럼 갈림길이 둘일 때. 미지정 = 종전 두 버튼 그대로. */
  altLabel?: string;
  onAlt?: () => void | Promise<void>;
}

interface Props {
  state: ConfirmState | null;
  onClose: () => void;
}

const MODE_CONFIG: Record<ConfirmMode, {
  icon: typeof AlertTriangle;
  iconBg: string;
  iconText: string;
  border: string;
  button: string;
  defaultConfirm: string;
}> = {
  default: {
    icon: Check,
    iconBg: 'bg-indigo-500/20',
    iconText: 'text-indigo-300',
    border: 'border-indigo-400/30',
    button: 'bg-indigo-500/40 hover:bg-indigo-500/60 text-indigo-50',
    defaultConfirm: '확인',
  },
  info: {
    icon: Info,
    iconBg: 'bg-cyan-500/20',
    iconText: 'text-cyan-300',
    border: 'border-cyan-400/30',
    button: 'bg-cyan-500/40 hover:bg-cyan-500/60 text-cyan-50',
    defaultConfirm: '확인',
  },
  warning: {
    icon: AlertCircle,
    iconBg: 'bg-amber-500/20',
    iconText: 'text-amber-300',
    border: 'border-amber-400/30',
    button: 'bg-amber-500/40 hover:bg-amber-500/60 text-amber-50',
    defaultConfirm: '진행',
  },
  danger: {
    icon: AlertTriangle,
    iconBg: 'bg-rose-500/20',
    iconText: 'text-rose-300',
    border: 'border-rose-400/40',
    button: 'bg-rose-500/40 hover:bg-rose-500/60 text-rose-50',
    defaultConfirm: '삭제',
  },
};

// ★ 2026-09-30 AI 존(밝은 작업대)에서 열릴 때의 짝 — 표지·테두리는 옅은 면, 확정 버튼은 채움(창의 1차 동작)
const MODE_CONFIG_LIGHT: Record<ConfirmMode, { iconBg: string; iconText: string; border: string; button: string }> = {
  default: { iconBg: 'bg-indigo-50', iconText: 'text-indigo-600', border: 'border-slate-200', button: 'bg-indigo-600 hover:bg-indigo-700 text-white' },
  info: { iconBg: 'bg-sky-50', iconText: 'text-sky-600', border: 'border-slate-200', button: 'bg-indigo-600 hover:bg-indigo-700 text-white' },
  warning: { iconBg: 'bg-amber-50', iconText: 'text-amber-600', border: 'border-amber-200', button: 'bg-amber-500 hover:bg-amber-400 text-slate-900' },
  danger: { iconBg: 'bg-rose-50', iconText: 'text-rose-600', border: 'border-rose-200', button: 'bg-rose-600 hover:bg-rose-700 text-white' },
};

export default function ConfirmModal({ state, onClose }: Props) {
  const light = useLightSurface(); // ★ 2026-09-30 AI 존(밝은 작업대)에서 열리면 밝은 짝 · 그 밖은 원래 짙은 값
  const [running, setRunning] = useState(false);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const open = !!state;
  // ★ 2026-08-22 인터럽트 표시 — 도움말 런처가 이 창을 덮지 않게 숨는다(조기 return 위)
  useBodyFlag('data-interrupt-open', open);
  const mode = state?.mode || 'default';
  const config = light ? { ...MODE_CONFIG[mode], ...MODE_CONFIG_LIGHT[mode] } : MODE_CONFIG[mode];
  const Icon = config.icon;

  useEffect(() => {
    if (!open) return;
    // ★ 2026-10-14 실행 중(running)엔 닫지 않는다 — 저장이 끝나기 전에 창을 닫고 다른 화면으로 가면 완료 콜백이 엉뚱한 상태에 적용된다(Codex 1R)
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !running) onClose(); };
    // ★ 2026-10-23 여정 결함 0(B-1020-3) — Tab 을 창 안에 가둔다(aria-modal 인데 배경으로 포커스가 새던 자리 · 작업 화면 위 확인 창 등 모든 소비처 공통)
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (items.length === 0) { e.preventDefault(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!panel.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
      if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
    };
    window.addEventListener('keydown', onEsc);
    document.addEventListener('keydown', onTab, true);
    setTimeout(() => confirmBtnRef.current?.focus(), 50);
    return () => { window.removeEventListener('keydown', onEsc); document.removeEventListener('keydown', onTab, true); };
  }, [open, onClose, running]);

  if (!open || !state) return null;

  const run = async (fn: () => void | Promise<void>) => {
    setRunning(true);
    try {
      await fn();
      onClose();
    } catch {
      // 호출자가 에러 핸들링 의무 — modal은 닫지 않음
    } finally {
      setRunning(false);
    }
  };
  const handleConfirm = () => run(state.onConfirm);

  return createPortal(
    // ★ 2026-06-25: 확인/차단 모달 통일 티어 z-[2000] — DM ModalBase(1000) 위, 시스템 모달(9997+) 아래.
    //   (확인창은 자신을 띄운 모달보다 항상 위에 떠야 함. 기존 z-[140]은 DM 모달 뒤로 깔리던 결함.)
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-[2000] p-4"
    >
      <div
        // ★ 2026-12-16 C191(Codex 구현 2R #2) 화면 높이 상한 · 본문만 스크롤 · 머리 · 단추 줄은 늘 보인다(화면 안에 들어가는 창 = 종전 그대로)
        className={light ? `bg-white border ${config.border} rounded-2xl shadow-2xl max-w-md w-full overflow-hidden max-h-[calc(100dvh-2rem)] flex flex-col` : `bg-slate-900 border ${config.border} rounded-2xl shadow-2xl max-w-md w-full overflow-hidden max-h-[calc(100dvh-2rem)] flex flex-col`}
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {/* 헤더 */}
        <div className={light ? "shrink-0 flex items-center justify-between p-5 border-b border-slate-200" : "shrink-0 flex items-center justify-between p-5 border-b border-white/10"}>
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl ${config.iconBg} flex items-center justify-center`}>
              <Icon className={`w-5 h-5 ${config.iconText}`} />
            </div>
            <h3 className={light ? "text-base font-semibold text-slate-900" : "text-base font-semibold text-white"}>{state.title}</h3>
          </div>
          <button
            onClick={() => { if (!running) onClose(); }}
            disabled={running}
            className={light ? "p-1.5 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-40" : "p-1.5 hover:bg-white/10 rounded-lg transition-colors disabled:opacity-40"}
            aria-label="닫기"
          >
            <X className={light ? "w-4 h-4 text-slate-500" : "w-4 h-4 text-white/50"} />
          </button>
        </div>

        {/* 본문 */}
        {state.description && (
          <div className="px-5 py-4 min-h-0 overflow-y-auto">
            <div className={light ? "text-sm text-slate-600 leading-relaxed whitespace-pre-wrap break-words" : "text-sm text-white/75 leading-relaxed whitespace-pre-wrap break-words"}>
              {state.description}
            </div>
          </div>
        )}

        {/* 액션 */}
        <div className={light ? "shrink-0 flex items-center gap-2 p-5 border-t border-slate-200 bg-slate-50" : "shrink-0 flex items-center gap-2 p-5 border-t border-white/10 bg-slate-950/50"}>
          <button
            onClick={onClose}
            disabled={running}
            className={light ? "flex-1 px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-700 rounded-lg text-sm font-medium transition-colors" : "flex-1 px-4 py-2 bg-white/5 hover:bg-white/10 disabled:opacity-50 text-white/80 rounded-lg text-sm font-medium transition-colors"}
          >
            {state.cancelLabel || '취소'}
          </button>
          {state.onAlt && (
            <button
              onClick={() => { void run(state.onAlt!); }}
              disabled={running}
              className={light ? "flex-1 px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-700 rounded-lg text-sm font-medium transition-colors" : "flex-1 px-4 py-2 bg-white/5 hover:bg-white/10 disabled:opacity-50 text-white/80 rounded-lg text-sm font-medium transition-colors"}
            >
              {state.altLabel || '다른 방법'}
            </button>
          )}
          <button
            ref={confirmBtnRef}
            onClick={handleConfirm}
            disabled={running}
            className={`flex-1 px-4 py-2 ${config.button} disabled:opacity-30 disabled:cursor-not-allowed rounded-lg text-sm font-semibold transition-colors`}
          >
            {running ? '진행 중' : (state.confirmLabel || config.defaultConfirm)}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
