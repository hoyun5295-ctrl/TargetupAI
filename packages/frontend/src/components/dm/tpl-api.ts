// ★ 1206 §26-4 템플릿 블록(tpl) — 서버 렌더 한 곳(dm-template-blocks)을 편집 캔버스 · 칸 표 · 갤러리가 같이 읽는다(React 미러 0)
import axios from 'axios';
import { useCallback, useEffect, useState } from 'react';
import { watchProxyRefusals } from '../../utils/team-proxy-mode';
import { attachCreditInterceptor } from '../../lib/credit-interceptor';

// 주소 = 글자 그대로 '/api/…'(주소마다 부르는 곳 계약 시험 R15 가 화면 소스에서 읽는다 · baseURL 0)
export const tplApi = axios.create();
attachCreditInterceptor(tplApi);
watchProxyRefusals(tplApi);
tplApi.interceptors.request.use((cfg) => {
  const t = localStorage.getItem('token');
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

export type TplFieldRow = { id: string; label: string; kind: 'text' | 'long' | 'url' | 'image' | 'price' | 'date'; human?: boolean };
export type TplRender = { html: string; fields: TplFieldRow[] };

const cache = new Map<string, Promise<TplRender>>();
/** 같은 칸 값 = 같은 요청 한 번(편집 중 다시 그리기마다 서버를 두드리지 않는다) */
export function renderTpl(props: unknown, type = 'tpl'): Promise<TplRender> {
  const key = `${type}|${JSON.stringify(props ?? {})}`;
  let p = cache.get(key);
  if (!p) {
    p = tplApi.post('/api/dm/tpl-render', { type, props }).then((r) => r.data as TplRender);
    p.catch(() => cache.delete(key));
    if (cache.size > 60) cache.delete(cache.keys().next().value as string);
    cache.set(key, p);
  }
  return p;
}

// ── 갤러리 · 마법사(GET /dm/templates · 등록부 = 서버 한 곳) ──
/** ★ §26-5 같은 등록부의 DM 판 · 메일 판(메일 = /email/templates · 문 = 메일 문) */
export type TplChannel = 'dm' | 'email';
/** 채널마다 문 주소 표(DM = /api/dm 문 · 메일 = /api/email 문) · ★ 2026-12-16 C190 머리 · 꼬리 = 범위 주소(/v2 · 요청 계정의 브랜드) */
export const TPL_DOORS: Record<TplChannel, { list: string; preview: string; quote: string; build: string; capture: string; frame: string }> = {
  dm: { list: '/api/dm/templates', preview: '/api/dm/templates/preview', quote: '/api/dm/templates/quote', build: '/api/dm/templates/build', capture: '/api/dm/templates/capture', frame: '/api/dm/brand-frame/v2' },
  email: { list: '/api/email/templates', preview: '/api/email/templates/preview', quote: '/api/email/templates/quote', build: '/api/email/templates/build', capture: '/api/email/templates/capture', frame: '/api/email/brand-frame/v2' },
};
export type TplWizardField = {
  id: string; label: string; step: 'material' | 'human';
  kind: 'url' | 'text' | 'long' | 'price' | 'date' | 'products' | 'prizes' | 'choice' | 'event_dm' | 'who' | 'photo' | 'colors' | 'slots' | 'video';
  required?: boolean; options?: string[];
};
export type TplCard = {
  key: string; branch: 'A' | 'B' | 'C' | 'D'; name: string; summary: string; industry: string | null; ages: string[]; poster: boolean;
  wizard: TplWizardField[]; blocks: Array<{ type: string; block?: string }>; quote: { copy: number; poster: number; total: number };
  /** ★ 1208 C180 미리보기를 채운 예시 브랜드(가상) · 메일 제목 — 카드 표 · 메일 창 머리 */
  example?: { brand: string; subject: string };
  /** ★ 1230 C220 새 창 — 묶음 · 첫 장면 · 이럴 때 · 필요한 것 · 고르는 것에 따라 값이 달라지는지 · 상품 개수(모델이 입으면 products_model) */
  pack: string; look: string | null; when: string; need: string; from: boolean;
  products: TplRange; products_model: TplRange;
};
export type TplRange = { min: number; max: number; url: boolean };
export type TplModel = { id: string; name: string; tag: string; v: string };
/** 카드 · 창 단추의 크레딧 글 */
export const tplCost = (t: TplCard) => `${t.quote.total}크레딧${t.from ? '부터' : ''}`;
export type TplOption = { value: string; label: string };
/** 진행 중 이벤트 = 이벤트 섹션이 있는 발행 DM(메일 C 알림이 고른다) */
export type TplLiveEvent = { id: string; code: string; title: string; kinds: string[]; period: string; draw_at: string; still: string; token_only: boolean };
export type TplGallery = { industry: string; industries: TplOption[]; ages: TplOption[]; templates: TplCard[]; live_events?: TplLiveEvent[]; packs: TplOption[]; slot_defaults: { dates: string[]; times: string[] }; models: TplModel[] };

/** ★ 1208 C180 갤러리 = 화면이 한 번 불러와 입구 부채 · 템플릿 창이 같이 쓴다 */
export function useTplGallery(channel: TplChannel): { g: TplGallery | null; failed: boolean; reload: () => void } {
  const [g, setG] = useState<TplGallery | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    tplApi.get(TPL_DOORS[channel].list, { params: { set: 2 } })
      .then((r) => { if (live) setG(r.data as TplGallery); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [channel, tick]);
  return { g, failed, reload: useCallback(() => setTick((t) => t + 1), []) };
}

const previews = new Map<string, Promise<string>>();
/** 카드 · 휴대폰 틀 미리보기 HTML(서버 = 만들기와 같은 섹션 조립 + 공개 뷰어 · 메일 판 = 메일 렌더) · 템플릿 · 글자 단계 · 채널마다 한 번 */
export function templatePreview(key: string, age: 'base' | 'senior', channel: TplChannel = 'dm'): Promise<string> {
  const k = `${channel}|${key}|${age}`;
  let p = previews.get(k);
  if (!p) {
    p = tplApi.get(TPL_DOORS[channel].preview, { params: { key, age } }).then((r) => String(r.data?.html || ''));
    p.catch(() => previews.delete(k));
    previews.set(k, p);
  }
  return p;
}

/** 서버가 쓴 거절 문장(그대로) · 없으면 그 자리 안내 */
export const errText = (e: any, fallback: string): string => String(e?.response?.data?.error || fallback);
export const errCode = (e: any): string => String(e?.response?.data?.code || '');
