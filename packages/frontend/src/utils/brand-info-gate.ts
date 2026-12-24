/**
 * brand-info-gate.ts — 템플릿 DM · 메일이 「꼬리 회사 정보 없음」으로 막히면 그 자리에서 기본정보 창을 연다(★ 2026-12-24 C207 임은지 접수).
 * 막힘 답을 받는 화면은 askBrandInfo(답) 한 줄만 쓴다 · 창 = components/BrandInfoGate(App 에 하나).
 */
import { useEffect, useState } from 'react';

const ASK = 'hanjul:brand-info';
const SAVED = 'hanjul:brand-info-saved';

/** 막힘 답이 꼬리 회사 정보 때문이면 창을 열고 true(부르는 쪽은 따로 알리지 않는다) · 아니면 false */
export function askBrandInfo(body: unknown): boolean {
  const d = (body && typeof body === 'object' ? body : {}) as { code?: unknown; error?: unknown };
  if (d.code !== 'TEMPLATE_FRAME_MISSING') return false;
  window.dispatchEvent(new CustomEvent(ASK, { detail: typeof d.error === 'string' ? d.error : '' }));
  return true;
}

/** 창이 듣는 자리(정리 함수를 돌려준다) */
export function onBrandInfoAsk(open: (reason: string) => void): () => void {
  const on = (e: Event) => open(String((e as CustomEvent).detail || ''));
  window.addEventListener(ASK, on);
  return () => window.removeEventListener(ASK, on);
}

/** 기본정보가 저장됐다고 알린다(BrandBasicInfoTab 하나가 부른다) */
export const brandInfoSaved = () => { window.dispatchEvent(new Event(SAVED)); };

/** 저장될 때마다 오르는 수 — 서버가 회사 정보로 그리는 미리보기가 이 값으로 다시 그린다 */
export function useBrandInfoTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((n) => n + 1);
    window.addEventListener(SAVED, on);
    return () => window.removeEventListener(SAVED, on);
  }, []);
  return tick;
}
