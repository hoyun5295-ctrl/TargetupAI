import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { templatePreview, type TplChannel } from '../tpl-api';

const PHONE_W = 390;
/** ★ §26-5 메일 판 = 메일 렌더 폭 600 을 틀 폭에 맞춰 줄임(휴대폰 메일 앱이 줄여 보이는 꼴) */
const MAIL_W = 600;

/**
 * ★ 1206 §26-4 0-1 템플릿 미리보기 틀 — 서버가 그린 공개 뷰어 HTML 을 휴대폰 폭(390)으로 그려 틀 폭에 맞춰 줄인다.
 * 스크립트 0(sandbox 에 allow-scripts 없음 · 열람 집계 0 · 스크립트 없는 뷰어 = 전부 바로 보임) · 움직임 = 블록 CSS 그대로.
 * 카드(scroll 아님) = 문서 전체 높이로 그리고 올려 두면 천천히 아래까지 훑는다(같은 첫 화면이라도 블록 줄로 구별) ·
 * 큰 미리보기(scroll) = 안을 굴린다.
 */
export default function TemplateFrame({ tplKey, age, ratio = 1.7, scroll = false, channel = 'dm' }: {
  tplKey: string; age: 'base' | 'senior'; ratio?: number; scroll?: boolean; channel?: TplChannel;
}) {
  const docW = channel === 'email' ? MAIL_W : PHONE_W;
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [w, setW] = useState(0);
  const [html, setHtml] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [docH, setDocH] = useState(0);
  const [pan, setPan] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let live = true;
    setHtml(null);
    setFailed(false);
    setDocH(0);
    templatePreview(tplKey, age, channel).then((h) => { if (live) setHtml(h); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [tplKey, age, channel]);
  const scale = w > 0 ? w / docW : 1;
  const h = w * ratio;
  const viewH = h / scale;
  const fullH = !scroll && docH > viewH ? docH : viewH;
  const travel = Math.max(0, fullH - viewH);
  const measure = () => { if (!scroll) setDocH(frame.current?.contentDocument?.documentElement?.scrollHeight || 0); };
  return (
    <div ref={box} className="relative w-full overflow-hidden bg-[#f7f5f2]" style={{ height: h || undefined, aspectRatio: h ? undefined : `1 / ${ratio}` }}
      onMouseEnter={() => { if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setPan(true); }} onMouseLeave={() => setPan(false)}>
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
            transform: `scale(${scale}) translateY(${pan && travel ? -travel : 0}px)`,
            transition: `transform ${pan ? Math.min(9, 1.2 + travel / 600) : 0.6}s ease-in-out`,
            pointerEvents: scroll ? 'auto' : 'none',
          }}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-[12px] text-slate-400">
          {failed ? '미리보기를 불러오지 못했어요' : <Loader2 className="w-5 h-5 animate-spin text-slate-300" aria-label="불러오는 중" />}
        </div>
      )}
    </div>
  );
}
