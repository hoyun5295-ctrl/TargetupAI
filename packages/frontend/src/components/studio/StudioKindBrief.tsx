/**
 * ★ 1208 C181 이미지 스튜디오 템플릿 창 첫 판 = 종류 셋 브리핑(설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md §2-3 · 목업 image-studio-start brief3)
 * 카드마다 실제 예시 그림 더미 4장 · 2.1초마다 맨 앞 장이 날아가고 다음 장이 뒤에 붙음(카드마다 0.7초씩 늦게 시작) · 넘어갈 때마다 설명 줄이 하나씩 켜짐.
 * 줄임 움직임 = 타이머 시작 안 함(첫 장 · 첫 줄 그대로). 고르면 onPick(종류) → TemplatePicker 가 그 종류 목록을 그린다.
 */
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { StudioTrackCard, StudioTrackKind } from './TemplatePicker';

export default function StudioKindBrief({ items, onPick }: {
  items: Array<{ card: StudioTrackCard; count: number; urls: string[] }>;
  onPick: (k: StudioTrackKind) => void;
}) {
  // 카드마다 넘긴 수(맨 앞 장 = urls[o])
  const [offs, setOffs] = useState<number[]>(() => items.map(() => 0));
  const sig = items.map((it) => `${it.card.kind}:${it.urls.length}`).join('|');
  useEffect(() => {
    setOffs(items.map(() => 0));
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timers: number[] = [];
    items.forEach((it, n) => {
      if (it.urls.length < 2) return;
      timers.push(window.setTimeout(() => {
        timers.push(window.setInterval(() => setOffs((o) => o.map((v, i) => (i === n ? v + 1 : v))), 2100));
      }, n * 700));
    });
    return () => timers.forEach((t) => { window.clearTimeout(t); window.clearInterval(t); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return (
    <div className="mh-brief3">
      {items.map(({ card, count, urls }, n) => {
        const o = offs[n] ?? 0;
        const L = urls.length;
        const step = o % 3;
        return (
          <button key={card.kind} type="button" className="mh-bf" style={{ animationDelay: `${n * 90}ms` }} onClick={() => onPick(card.kind)}>
            <div className="mh-bst">
              <span className="mh-btag mh-chip dark">템플릿 {count.toLocaleString()}종</span>
              {L > 0 && (
                <div className="mh-deck" aria-hidden="true">
                  {o > 0 && <img key={o - 1} src={urls[(o - 1) % L]} alt="" className="fly" draggable={false} />}
                  {[0, 1, 2, 3].map((z) => <img key={o + z} src={urls[(o + z) % L]} alt="" data-z={z} draggable={false} />)}
                </div>
              )}
            </div>
            <div className="mh-bbd">
              <h3>{card.name}</h3>
              <ul className="mh-lines">
                {card.lines.map((l, i) => <li key={l} className={i <= step ? 'on' : ''}><i>{i + 1}</i>{l}</li>)}
              </ul>
              <div className="mh-need">{card.need.map((x) => <span key={x}>{x}</span>)}</div>
              <div className="mh-gob">{card.name} 템플릿 보기<ArrowRight className="w-4 h-4" strokeWidth={2.2} /></div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
