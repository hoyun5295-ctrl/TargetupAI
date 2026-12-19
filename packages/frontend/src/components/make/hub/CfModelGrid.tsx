/**
 * ★ 1219 C195 영상 모델 고르기 부품(설계서 docs/2026-12-19-c195-video-model-select-design.md §3-7)
 *   CfModelGrid = 얼굴 카드 격자(영상 스튜디오 모델 창 · 숏츠 CF 의뢰 칸) · HubModelCard = 영상 스튜디오 입구 가운데 큰 카드.
 *   카드 글 · 그림 = 서버 /api/video-cf/quote form.models(공개 칸만) · 그림 주소 = cfModelImg.
 */
import { useEffect, useState } from 'react';
import { ArrowRight, Check, Users } from 'lucide-react';
import { cfModelImg, type CfModelCard } from '../../../lib/video-cf';
import '../../../styles/make-hub.css';

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 얼굴 카드 격자(여러 열 · 고른 카드 = 주황 테두리 + 체크 · 막힌 카드 = 흐리게 + 까닭 한 줄) */
export function CfModelGrid({ models, value, onPick, blocked, compact }: {
  models: CfModelCard[]; value: string | null; onPick: (id: string) => void;
  /** 고를 수 없는 카드의 까닭(예: 피부과 × 미성년) · 없으면 null */
  blocked?: (m: CfModelCard) => string | null;
  compact?: boolean;
}) {
  return (
    <div className={`mh-mgrid${compact ? ' sm' : ''}`} role="list">
      {models.map((m, i) => {
        const why = blocked?.(m) ?? null;
        const on = value === m.id;
        return (
          <button key={m.id} type="button" role="listitem" className={`mh-mcard${on ? ' on' : ''}${why ? ' off' : ''}`} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}
            aria-pressed={on} aria-disabled={!!why} title={why ?? undefined} onClick={() => { if (!why) onPick(m.id); }}>
            <span className="mh-mim">
              <img src={cfModelImg(m, 'card')} alt="" loading="lazy" />
              {on && <span className="mh-mok" aria-hidden="true"><Check className="w-3.5 h-3.5" strokeWidth={3} /></span>}
              {m.isDefault && <span className="mh-mdef">기본</span>}
            </span>
            <span className="mh-min">
              <b>{m.name}</b>
              <span>{why ?? m.tag}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** 입구 가운데 큰 카드 = 얼굴 여섯 · 5초마다 한 칸씩 다음 모델(줄임 움직임 = 멈춤) */
export function HubModelCard({ models, onOpen }: { models: CfModelCard[]; onOpen: () => void }) {
  const n = models.length;
  const k = Math.min(6, n);
  const [slots, setSlots] = useState<number[]>([]);
  const [turn, setTurn] = useState(0);
  useEffect(() => { setSlots(Array.from({ length: k }, (_, i) => i)); }, [k]);
  useEffect(() => {
    if (n <= 6 || reducedMotion()) return;
    const t = window.setInterval(() => setTurn((x) => x + 1), 5000);
    return () => window.clearInterval(t);
  }, [n]);
  useEffect(() => {
    if (turn === 0 || n <= 6) return;
    setSlots((s) => {
      const c = (turn - 1) % s.length;
      let next = s[c];
      do { next = (next + 1) % n; } while (s.includes(next));
      return s.map((x, i) => (i === c ? next : x));
    });
  }, [turn, n]);
  return (
    <button type="button" className="mh-big mh-mdl" aria-haspopup="dialog" onClick={onOpen} disabled={n === 0}>
      <div className="mh-stage">
        <div className="mh-lbl"><span className="mh-chip dark"><Users className="w-3.5 h-3.5" />진행자 모델</span><span className="mh-chip light">{n}명</span></div>
        <div className="mh-mfaces" aria-hidden="true">
          {slots.map((idx, i) => {
            const m = models[idx];
            if (!m) return null;
            return (
              <span key={`${i}-${m.id}`} className="mh-mface">
                <img src={cfModelImg(m, 'card')} alt="" />
                <em>{m.name}</em>
              </span>
            );
          })}
        </div>
      </div>
      <div className="mh-cap">
        <div className="min-w-0"><h3>모델 보고 CF 만들기</h3><p className="mh-keep">얼굴을 보고 골라 그 모델이 소개하는 15초 CF를 만들어요</p></div>
        <span className="mh-go" aria-hidden="true"><ArrowRight className="w-[18px] h-[18px]" /></span>
      </div>
    </button>
  );
}
