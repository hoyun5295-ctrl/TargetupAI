/**
 * BrandInfoGate — 꼬리 회사 정보가 비어 보내기가 막히면 그 자리에서 뜨는 기본정보 창(★ 2026-12-24 C207 · App 에 하나).
 * 로그인한 사람의 보내기 · 승인이 막혔을 때만 뜬다(플래너 승인 화면 /planner-confirm 은 공개 주소라 경로로 가리지 않는다).
 * 칸 · 저장 · 잠금 = 브랜드 학습 「기본정보」 탭 그대로(BrandBasicInfoTab). 저장되면 닫히고, 보내기 창은 그 아래 그대로 있어 바로 다시 누른다.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useToast } from './ToastProvider';
import BrandBasicInfoTab from './AiMemory/BrandBasicInfoTab';
import { useLocation } from 'react-router-dom';
import { useDialogKeys } from '../lib/dialog-keys';
import { onBrandInfoAsk } from '../utils/brand-info-gate';
import { MK_MODAL } from '../utils/make-ui';

export default function BrandInfoGate() {
  const toast = useToast();
  const { pathname } = useLocation();
  const [reason, setReason] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = () => setReason(null);
  useEffect(() => onBrandInfoAsk(setReason), []);
  useEffect(() => setReason(null), [pathname]);   // 다른 화면으로 가면 닫는다
  useDialogKeys(box, reason !== null, close);
  if (reason === null) return null;
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label="회사 정보 넣기" tabIndex={-1}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) { e.stopPropagation(); close(); } }}   // 아래 편집 화면의 ESC(나가기)까지 가지 않게
      className="fixed inset-0 z-[2600] bg-black/50 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
      <div className={`${MK_MODAL} w-full max-w-3xl max-h-[calc(100dvh-24px)] flex flex-col`}>
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-[15.5px] font-bold text-slate-900">회사 정보 넣기</h2>
            <p className="text-[12px] text-slate-500 mt-0.5 break-keep">저장하면 이 창이 닫혀요. 그대로 다시 보내면 돼요.</p>
          </div>
          <button type="button" onClick={close} aria-label="닫기" className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 overflow-y-auto">
          {reason && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12.5px] text-rose-900 flex items-start gap-2 break-keep"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{reason}</div>}
          <BrandBasicInfoTab apiBase="" token={localStorage.getItem('token') || ''} onToast={(m, t = 'info') => toast[t](m)} onSaved={close} />
        </div>
      </div>
    </div>
  );
}
