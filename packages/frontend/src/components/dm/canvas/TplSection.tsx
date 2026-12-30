import { useEffect, useRef, useState } from 'react';
import type { TplProps } from '../../../utils/dm-section-defaults';
import { renderTpl } from '../tpl-api';

// ★ 1206 §26-4 0-② 템플릿 블록 캔버스 = 서버 렌더 HTML 그대로(블록 두 벌 0) · 스크립트 없는 격리 틀 · 높이는 내용에 맞춤
// ★ 1230 C220 type = 장면의 놀이 · 접수 판(룰렛 · 설문 · 선착순 가운데 skin 이 있는 것)도 같은 길 · 칸 폭 = --tl-w(장면 글자 크기의 기준)
export function TplSection({ props, type = 'tpl' }: { props: TplProps | Record<string, unknown>; type?: string }) {
  const [html, setHtml] = useState('');
  const ref = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState(240);
  useEffect(() => {
    let live = true;
    const p = props as TplProps;
    renderTpl(type === 'tpl' ? { block: p.block, age: p.age, palette: p.palette, fields: p.fields } : props, type).then((r) => { if (live) setHtml(r.html); }).catch(() => { if (live) setHtml(''); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, JSON.stringify(props)]);
  const fit = () => { const b = ref.current?.contentDocument?.body; if (b) setH(Math.max(80, b.scrollHeight)); };
  if (!html) return <div style={{ padding: 24, textAlign: 'center', color: 'var(--dm-neutral-400)', fontSize: 13 }}>템플릿 블록을 그리는 중이에요</div>;
  return (
    <iframe
      ref={ref}
      title="템플릿 블록"
      sandbox="allow-same-origin"
      srcDoc={`<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font-family:Pretendard,system-ui,sans-serif}</style></head><body>${html}</body></html>`}
      onLoad={fit}
      style={{ width: '100%', height: h, border: 0, display: 'block', pointerEvents: 'none' }}
    />
  );
}
