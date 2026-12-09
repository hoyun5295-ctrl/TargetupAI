/**
 * CreditConfirmModal — 큰 확정 차감 사전 확인 (종량제 인지 장치).
 *
 * 발행·게시·저장·자동마케팅·풀분석처럼 되돌리기 어렵고 비싼 작업 직전에 띄운다.
 * "[기능] 사용으로 NNN 크레딧 차감 · 현재 → 사용 후"를 보여주고 진행/취소를 받는다.
 * 잔액은 GET /api/companies/my-credit로 자체 조회(부모 무관). 비용·라벨은 constants/credit.ts 단일 출처.
 * 작은 차감(생성·문안·다듬기)은 이 모달을 쓰지 않고 차감 후 토스트로만 알린다.
 * ★ 1209 겹친 창 = 몸 끝에 그린다(createPortal) + role="dialog" + 키 처리 CT(useDialogKeys) — 어느 창 위에서 열려도 맨 위 창으로 잡혀
 *   ESC · Tab · 초점은 이 창만 받는다(아래 창의 Tab 가두기가 이 창 단추로 못 가게 막던 결함 · C182 Codex 코드 1R #5).
 */
import { useState, useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X, AlertTriangle } from 'lucide-react';
import { useBodyFlag } from '../../lib/surface-flags';
import { useDialogKeys } from '../../lib/dialog-keys';
import { CONFIRM_CREDIT_COSTS, CREDIT_SOURCE_LABELS } from '../../constants/credit';

interface Props {
  open: boolean;
  source: string;          // 'dm-builder' | 'inapp-publish' | 'journey-activate' | 'continuous-operator' | 'orchestrate' | 'dm-ai-generate'
  // ★ 2026-07-05: N건 일괄 작업(마케팅 캘린더 선택 등록 등) — 표시 금액 = 단가×N = 실차감 일치 의무.
  //   미지정 = 1(기존 호출부 전부 무영향).
  quantity?: number;
  /**
   * ★ 2026-08-13 원스텝 생성 — **서버 견적 금액**. 항목이 여럿이라 정적 단가 맵으로는 총액을 만들 수 없다.
   * 지정하면 표시 금액이 이 값이 되고, 실제 차감도 같은 견적 함수에서 나온다(표시 ≠ 차감 방지).
   * 미지정 = 기존 호출부 전부 무영향(단가 맵 × quantity 그대로).
   */
  costOverride?: number;
  description?: string;     // 작업 맥락 1줄 (예: 빠른시작 시나리오 설명) — 있으면 차감 안내 위에 표시
  // ★ 2026-07-07: 확인과 함께 받을 부가 입력 슬롯(마케팅 캘린더 담당자 연락처 등) — 미지정 = 기존 호출부 전부 무영향.
  extraContent?: ReactNode;
  /** ★ 2026-10-10 머리 제목(미지정 = '크레딧 차감 확인') — 묻는 칸이 있는 생성 전 확인에서 '만들기 전에 확인해 주세요' */
  title?: string;
  /** ★ 2026-10-10 내용만 스크롤 · 버튼 줄 고정(휴대폰 낮은 높이에서 [진행]이 화면 밖으로 밀리지 않게 · 미지정 = 지금 그대로) */
  scrollBody?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function CreditConfirmModal({ open, source, quantity, costOverride, description, extraContent, title, scrollBody, onConfirm, onCancel }: Props) {
  // ★ 2026-08-22 인터럽트 표시 — 도움말 런처가 크레딧 확인창을 덮지 않게 숨는다(조기 return 위)
  useBodyFlag('data-interrupt-open', open);
  const unitCost = CONFIRM_CREDIT_COSTS[source] ?? 0;
  const qty = Math.max(1, Math.floor(Number(quantity)) || 1);
  const cost = Number.isFinite(Number(costOverride)) ? Number(costOverride) : unitCost * qty;
  const showUnitBreakdown = costOverride == null && qty > 1;
  const label = CREDIT_SOURCE_LABELS[source] ?? 'AI 작업';
  const [balance, setBalance] = useState<number | null>(null);
  const [enabled, setEnabled] = useState(true);

  // open 시 잔액 조회 (대시보드와 동일 endpoint)
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setBalance(null);
    (async () => {
      try {
        const token = localStorage.getItem('token');
        const res = await fetch('/api/companies/my-credit', { headers: { Authorization: `Bearer ${token}` } });
        if (res.ok) {
          const d = await res.json();
          if (alive && d && d.success !== false) {
            setBalance(Number(d.total) || 0);
            setEnabled(d.creditEnabled !== false); // 크레딧제 미적용(무료) 회사는 차감 0 → 잔액 차단 안 함
          }
        }
      } catch { /* 조회 실패 시 비용만 표시 */ }
    })();
    return () => { alive = false; };
  }, [open, source]);

  // ESC(맨 위일 때) · Tab 창 안 순환 · 열 때 초점 · 닫을 때 연 자리로 초점 = 키 처리 CT 한 곳
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useDialogKeys(box, open, onCancel);

  if (!open) return null;
  const insufficient = enabled && balance != null && balance < cost;
  const after = balance != null ? balance - cost : null;

  return createPortal(
    // ★ 2026-06-25: 확인/차단 모달 통일 티어 z-[2000] — DM ModalBase(1000) 위, 시스템 모달(9997+) 아래.
    <div
      ref={box} role="dialog" aria-modal="true" aria-labelledby={`${id}-h`}
      className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4"
    >
      <div
        className={scrollBody ? 'w-full max-w-sm bg-white border border-slate-200 rounded-2xl shadow-2xl p-6 max-h-[calc(100dvh-2rem)] flex flex-col' : 'w-full max-w-sm bg-white border border-slate-200 rounded-2xl shadow-2xl p-6'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 flex items-center justify-center flex-shrink-0">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div id={`${id}-h`} className="text-sm font-semibold text-slate-900">{title || '크레딧 차감 확인'}</div>
            <div className="text-[11px] text-slate-400 truncate">{label}</div>
          </div>
          <button
            onClick={onCancel}
            className="ml-auto p-1 hover:bg-slate-100 rounded-lg transition-colors flex-shrink-0"
            aria-label="닫기"
          >
            <X className="w-4 h-4 text-slate-400" />
          </button>
        </div>

        {scrollBody ? (
          <div className="min-h-0 overflow-y-auto -mx-1 px-1 mb-3">
            {description && (
              <div className="text-[12px] text-slate-600 leading-relaxed mb-3 rounded-lg bg-white border border-slate-200 px-3 py-2 break-words">
                {description}
              </div>
            )}
            {extraContent}
          </div>
        ) : (
          <>
            {description && (
              <div className="text-[12px] text-slate-600 leading-relaxed mb-3 rounded-lg bg-white border border-slate-200 px-3 py-2 break-words">
                {description}
              </div>
            )}
            {extraContent && <div className="mb-3">{extraContent}</div>}
          </>
        )}
        <div className="text-[13px] text-slate-700 leading-relaxed mb-4">
          <span className="font-semibold text-slate-900">{label}</span>
          {showUnitBreakdown ? ` ${qty}건` : ''} 사용으로{' '}
          <span className="font-semibold text-violet-700">
            {showUnitBreakdown ? `${unitCost.toLocaleString()} × ${qty} = ` : ''}{cost.toLocaleString()} 크레딧
          </span>이 차감됩니다.
        </div>

        <div className="rounded-xl bg-white border border-slate-200 px-4 py-3 mb-4 text-[12px] space-y-1.5">
          <div className="flex justify-between text-slate-500">
            <span>현재 크레딧</span>
            <span className="text-slate-800 font-medium">{balance != null ? balance.toLocaleString() : '—'}</span>
          </div>
          <div className="flex justify-between text-slate-500">
            <span>사용 후</span>
            <span className={`font-medium ${insufficient ? 'text-rose-700' : 'text-slate-800'}`}>
              {after != null ? after.toLocaleString() : '—'}
            </span>
          </div>
        </div>

        {insufficient && (
          <div className="flex items-center gap-2 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 mb-4">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            크레딧이 부족합니다. 충전 후 이용해 주세요.
          </div>
        )}

        <div className="flex gap-2">
          <button
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-[13px] text-slate-600 transition-colors"
          >
            취소
          </button>
          <button
            onClick={onConfirm}
            disabled={insufficient}
            className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-30 disabled:cursor-not-allowed text-[13px] font-semibold text-white transition-opacity"
          >
            진행
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
