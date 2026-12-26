/**
 * ★ 1219 C195 영상 모델 고르기 부품(설계서 docs/2026-12-19-c195-video-model-select-design.md §3-7)
 *   CfModelGrid = 얼굴 카드 격자(영상 스튜디오 모델 창 · 숏츠 CF 의뢰 칸) · HubModelCard = 영상 스튜디오 입구 가운데 큰 카드.
 *   카드 글 · 그림 = 서버 /api/video-cf/quote form.models(공개 칸만) · 그림 주소 = cfModelImg.
 */
import { useEffect, useState } from 'react';
import { ArrowRight, Check, Maximize2, Users } from 'lucide-react';
import { cfModelImg, type CfModelCard } from '../../../lib/video-cf';
import '../../../styles/make-hub.css';

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** ★ C197 얼굴 누름 = 넣기 · 빼기(R5) · 한 명까지면 바꿔 끼움 · 다 찼으면 그대로 */
export function cfTogglePick(picks: string[], id: string, max: number): string[] {
  if (picks.includes(id)) return picks.filter((x) => x !== id);
  if (max <= 1) return [id];
  return picks.length < max ? [...picks, id] : picks;
}

/**
 * 얼굴 카드 격자(여러 열 · 고른 카드 = 주황 테두리 + 체크(한 명) · 주황 번호(여러 명 = 단체 컷 서는 순서) · 막힌 카드 = 흐리게 + 까닭 한 줄)
 * ★ C197 누름 = onToggle(넣기 · 빼기) · 모서리 「크게 보기」 = onView · 여러 명이 다 차면 나머지 카드 흐림(R5)
 */
export function CfModelGrid({ models, picks, max, onToggle, onView, blocked, compact }: {
  models: CfModelCard[]; picks: string[]; max: number; onToggle: (id: string) => void;
  onView?: (id: string) => void;
  /** 고를 수 없는 카드의 까닭(예: 피부과 × 미성년) · 없으면 null */
  blocked?: (m: CfModelCard) => string | null;
  compact?: boolean;
}) {
  const full = max > 1 && picks.length >= max;
  return (
    <div className={`mh-mgrid${compact ? ' sm' : ''}`} role="list">
      {models.map((m, i) => {
        const at = picks.indexOf(m.id);
        const on = at >= 0;
        const why = blocked?.(m) ?? (full && !on ? `${max}명까지 함께 나올 수 있어요` : null);
        return (
          <div key={m.id} role="listitem" className={`mh-mcard${on ? ' on' : ''}${why ? ' off' : ''}`} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
            <button type="button" className="mh-mhit" aria-pressed={on} aria-disabled={!!why} title={why ?? undefined} onClick={() => { if (!why || on) onToggle(m.id); }}>
              <span className="mh-mim">
                <img src={cfModelImg(m, 'card')} alt="" loading="lazy" />
                {on && <span className="mh-mok" aria-hidden="true">{max > 1 ? at + 1 : <Check className="w-3.5 h-3.5" strokeWidth={3} />}</span>}
                {m.isDefault && <span className="mh-mdef">기본</span>}
              </span>
              <span className="mh-min">
                <b>{m.name}</b>
                <span>{why ?? m.tag}</span>
              </span>
            </button>
            {onView && <button type="button" className="mh-mbig2" onClick={() => onView(m.id)} aria-label={`${m.name} 크게 보기`} title="크게 보기"><Maximize2 className="w-3.5 h-3.5" /></button>}
          </div>
        );
      })}
    </div>
  );
}

/** 입구 가운데 큰 카드 = 얼굴 여섯 · 5초마다 한 칸씩 다음 모델(줄임 움직임 = 멈춤) · max = 함께 나올 수 있는 수(★ C210) */
export function HubModelCard({ models, max, onOpen }: { models: CfModelCard[]; max: number; onOpen: () => void }) {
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
        <div className="min-w-0"><h3>모델 보고 CF 만들기</h3><p className="mh-keep">얼굴을 보고 고른 모델이 소개하는 15초 CF{max > 1 ? ` · ${max}명까지 함께 나와요` : '를 만들어요'}</p></div>
        <span className="mh-go" aria-hidden="true"><ArrowRight className="w-[18px] h-[18px]" /></span>
      </div>
    </button>
  );
}
