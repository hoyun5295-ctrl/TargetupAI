import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { templatePreview, type TplChannel } from '../tpl-api';

const PHONE_W = 390;
/** ★ §26-5 메일 판 = 메일 렌더 폭 600 을 틀 폭에 맞춰 줄임(휴대폰 메일 앱이 줄여 보이는 꼴) */
const MAIL_W = 600;
const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * ★ 1206 §26-4 0-1 템플릿 미리보기 틀 — 서버가 그린 공개 뷰어 HTML 을 휴대폰 폭(390)으로 그려 틀 폭에 맞춰 줄인다.
 * 스크립트 0(sandbox 에 allow-scripts 없음 · 열람 집계 0 · 스크립트 없는 뷰어 = 전부 바로 보임) · 움직임 = 블록 CSS 그대로.
 * 카드(scroll 아님) = 문서 전체 높이로 그리고 올려 두면 천천히 아래까지 훑는다(같은 첫 화면이라도 블록 줄로 구별) ·
 * 큰 미리보기(scroll) = 안을 굴린다.
 * ★ 1208 C180 autoPan = 입구 부채 앞 판일 때 불러온 뒤 천천히 훑음 · fill = 큰 창 미리보기(틀 높이 = 부모 높이 ·
 *   iframe 은 문서 전체 높이로 그리고 손이 닿지 않게 · 굴림은 부모 문서의 틀이 맡아 초점이 iframe 안으로 들어가지 않는다).
 */
export default function TemplateFrame({ tplKey, age, ratio = 1.7, scroll = false, channel = 'dm', autoPan = false, fill = false, live = false }: {
  tplKey: string; age: 'base' | 'senior'; ratio?: number; scroll?: boolean; channel?: TplChannel; autoPan?: boolean; fill?: boolean;
  /** ★ 1230 C220 큰 DM 미리보기 = 실제로 누르고 넘겨 본다(스크립트는 그대로 막힘 · 링크는 새 창으로만 가게 하고 틀이 새 창을 막아 아무 데도 안 간다) */
  live?: boolean;
}) {
  const docW = channel === 'email' ? MAIL_W : PHONE_W;
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [w, setW] = useState(0);
  const [html, setHtml] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [docH, setDocH] = useState(0);
  const [pan, setPan] = useState(false);
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let alive = true;
    setHtml(null);
    setFailed(false);
    setDocH(0);
    if (fill) box.current?.scrollTo?.(0, 0);
    templatePreview(tplKey, age, channel).then((h) => { if (alive) setHtml(live ? h.replace('<head>', '<head><base target="_blank">') : h); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [tplKey, age, channel, fill, live]);
  useEffect(() => {
    if (!autoPan || !docH || reducedMotion()) { setAuto(false); return; }
    const t = window.setTimeout(() => setAuto(true), 900);
    return () => window.clearTimeout(t);
  }, [autoPan, docH]);
  const scale = w > 0 ? w / docW : 1;
  const measure = () => { if (!scroll) setDocH(frame.current?.contentDocument?.documentElement?.scrollHeight || 0); };
  const loader = (
    <div className="absolute inset-0 flex items-center justify-center text-[12px] text-slate-400">
      {failed ? '미리보기를 불러오지 못했어요' : <Loader2 className="w-5 h-5 animate-spin text-slate-300" aria-label="불러오는 중" />}
    </div>
  );

  if (fill) {
    // 굴림 칸 안 = 줄인 뒤 크기의 안쪽 틀 하나(줄이기 전 iframe 크기가 굴림 범위 · 가로 넘침에 남지 않는다)
    return (
      <div ref={box} tabIndex={0} aria-label="템플릿 미리보기 · 위아래로 굴려 보기" className="relative w-full h-full overflow-y-auto overflow-x-hidden outline-none" style={{ scrollbarWidth: 'thin' }}>
        {html && w > 0 ? (
          <div style={{ position: 'relative', width: w, height: docH * scale, overflow: 'hidden' }}>
            <iframe
              ref={frame}
              title="템플릿 미리보기"
              sandbox="allow-same-origin"
              srcDoc={html}
              onLoad={measure}
              scrolling="no"
              tabIndex={live ? 0 : -1}
              aria-hidden={live ? undefined : 'true'}
              style={{ width: docW, height: docH || 1, border: 0, display: 'block', transformOrigin: '0 0', transform: `scale(${scale})`, pointerEvents: live ? 'auto' : 'none' }}
            />
          </div>
        ) : loader}
        {html && w > 0 && !docH && loader}
      </div>
    );
  }

  const h = w * ratio;
  const viewH = h / scale;
  const fullH = !scroll && docH > viewH ? docH : viewH;
  const travel = Math.max(0, fullH - viewH);
  const moving = pan || auto;
  return (
    <div ref={box} className="relative w-full overflow-hidden bg-[#f7f5f2]" style={{ height: h || undefined, aspectRatio: h ? undefined : `1 / ${ratio}` }}
      onMouseEnter={() => { if (!reducedMotion()) setPan(true); }} onMouseLeave={() => setPan(false)}>
      {html && w > 0 ? (
        <iframe
          ref={frame}
          title="템플릿 미리보기"
          sandbox="allow-same-origin"
          loading="lazy"
          srcDoc={html}
          onLoad={measure}
          scrolling={scroll ? undefined : 'no'}
          tabIndex={scroll ? 0 : -1}
          style={{
            width: docW, height: fullH, border: 0, display: 'block', transformOrigin: '0 0',
            transform: `scale(${scale}) translateY(${moving && travel ? -travel : 0}px)`,
            transition: `transform ${moving ? Math.min(9, 1.2 + travel / 600) : 0.6}s ease-in-out`,
            pointerEvents: scroll ? 'auto' : 'none',
          }}
        />
      ) : loader}
    </div>
  );
}
