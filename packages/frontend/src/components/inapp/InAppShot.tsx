/**
 * ★ 1208 C181 인앱 휴대폰 그림(설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md §2-9 · 목업 inapp-start msgHtml)
 * 430 × 932(아이폰 프로맥스 논리 크기) 예시 쇼핑몰 화면 위에 유형별 메시지를 그린다 · 칸 크기에 맞춰 줄임 · 장 넘김 · 남은 시간.
 * 미리보기 전용 그림(저장 · 실렌더와 무관 · 실제 모습은 편집기 미리보기가 그린다). 예시 브랜드 그림 · 글 = 미리보기에만.
 * 줄임 움직임 = 타이머 시작 안 함(첫 장 · 처음 숫자 그대로 · 메시지는 바로 보임).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { InAppChannel, InAppTypeKey } from './inappTypes';

const SW = 430, SH = 932;
const IMG = (f: string) => `/hub/inapp/${f}.jpg`;
const bg = (u: string) => ({ backgroundImage: `url(${JSON.stringify(u)})` });
/** 한줄카페 상품 사진 = 템플릿 창이 쓰는 그림 그대로 */
const CAFE = (f: string) => `/templates/looks/p-${f}.webp`;
const EX_PHOTOS = [CAFE('latte'), CAFE('cake'), CAFE('ade'), CAFE('americano'), CAFE('matcha')];
const EX_POSTERS = [IMG('hj-event'), IMG('hj-price'), IMG('hj-product'), IMG('hj-latte'), IMG('hj-knit')];
const EX_EVENTS = [
  { ey: 'NEW', t: '딸기 라떼', b: '겨울 한정 · 12.31까지' },
  { ey: 'EVENT', t: '연말 케이크 예약', b: '12.24까지 미리 예약하면 10%' },
  { ey: 'DAY', t: '겨울 멤버십 데이', b: '12.20 토요일 하루 · 음료 1+1' },
  { ey: 'SUB', t: '원두 구독 첫 달 반값', b: '매달 새 원두를 집으로' },
  { ey: 'ECO', t: '텀블러 오면 500원', b: '매일 · 모든 음료' },
];
const EX_PRODS = [
  { name: '딸기 라떼', price: '5,800원', image: CAFE('latte') },
  { name: '메이플 라떼', price: '5,500원', image: CAFE('maple') },
  { name: '딸기 케이크', price: '9,900원', image: CAFE('cake') },
  { name: '아메리카노', price: '4,000원', image: CAFE('americano') },
];
const SHOP_GRID = [CAFE('latte'), CAFE('ade'), CAFE('matcha'), CAFE('maple'), CAFE('berry'), CAFE('americano')];
const DIMMED: Partial<Record<InAppTypeKey, true>> = { event: true, picks: true, welcome: true, posters: true };
/** 예시 혜택 · 글(미리보기에만 · 저장되지 않음) */
const EX = { benefit: '첫 주문 3,000원 쿠폰', cartBenefit: '지금 주문하면 무료배송', line: '오늘 주문은 무료배송이에요', lineSub: '3만 원 이상 주문하면 배송비가 없어요', fab: '쿠폰', btn: '지금 보기' };

/** 답으로 바뀌는 칸(비면 예시) · blankPhotos = 안 넣은 사진을 빈 칸 무늬로(마법사) · endIso = 끝나는 때(남은 시간 = 지금부터 그때까지 · 없으면 남은 시간 0 = 편집기로 넘어가는 것과 같음) */
export type InAppShotFill = {
  photos?: string[]; titles?: string[]; benefit?: string; deadline?: string | null; endIso?: string | null;
  line?: string; lineSub?: string; btn?: string;
  products?: Array<{ name: string; image: string; price: string }>;
  blankPhotos?: boolean;
};

const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** 유형 소개 예시 남은 시간(2일 14시간 37분 9초) */
const EX_LEFT = 2 * 86400 + 14 * 3600 + 37 * 60 + 9;
const pad = (v: number) => String(v).padStart(2, '0');

export default function InAppShot({ k, n = 3, ch = 'web', fill, delay = 250, slideMs = 2400, instant = false }: {
  k: InAppTypeKey; n?: number; ch?: InAppChannel; fill?: InAppShotFill;
  delay?: number; slideMs?: number; instant?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ s: 0, x: 0, y: 0 });
  const [on, setOn] = useState(instant);
  const [slide, setSlide] = useState(0);
  const [tick, setTick] = useState(0);

  // 칸 크기에 맞춰 줄임(가운데)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth, h = el.clientHeight;
      const s = Math.min(w / SW, h / SH);
      setFit({ s, x: (w - SW * s) / 2, y: (h - SH * s) / 2 });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 메시지 띄움(줄임 움직임 · instant = 바로)
  useEffect(() => {
    if (instant || reduced()) { setOn(true); return; }
    setOn(false);
    const t = window.setTimeout(() => setOn(true), delay);
    return () => window.clearTimeout(t);
  }, [k, delay, instant]);

  // 장 넘김 · 남은 시간
  const pages = k === 'slides' || k === 'posters' ? Math.max(1, n) : 1;
  useEffect(() => {
    setSlide(0);
    if (pages < 2 || reduced()) return;
    const t = window.setInterval(() => setSlide((i) => (i + 1) % pages), slideMs);
    return () => window.clearInterval(t);
  }, [pages, slideMs, k]);
  // 남은 시간 = 웹 이벤트만 · 마법사(fill) = 답한 끝나는 때까지(없으면 그리지 않음) · 유형 소개 = 예시 시간
  const endMs = fill ? Date.parse(fill.endIso || '') : NaN;
  const ticking = k === 'event' && ch === 'web' && (!fill || Number.isFinite(endMs));
  // 실제 마감(마법사)은 줄임 움직임이어도 매초(숫자 = 시계 · Codex 코드 2R #1) · 예시 시간만 줄임 움직임이면 멈춤
  const live = !!fill;
  useEffect(() => {
    if (!ticking || (!live && reduced())) return;
    const t = window.setInterval(() => setTick((v) => v + 1), 1000);
    return () => window.clearInterval(t);
  }, [ticking, live]);
  const left = fill ? Math.max(0, Math.floor((endMs - Date.now()) / 1000)) : Math.max(0, EX_LEFT - tick);

  const photo = (i: number, ex: string[]) => {
    const u = (fill?.photos?.[i] || '').trim();
    if (u) return { style: bg(u), blank: false };
    return fill?.blankPhotos ? { style: undefined, blank: true } : { style: bg(ex[i % ex.length]), blank: false };
  };
  const text = (v: string | undefined, ex: string) => (v && v.trim() ? v : ex);
  const btn = text(fill?.btn, EX.btn);
  const opt = <div className="mh-opt"><span>오늘 하루 보지 않기</span><span>닫기</span></div>;
  const cls = (c: string) => `mh-msg ${c}${on ? ' on' : ''}`;

  const carousel = (poster: boolean) => (
    <div className="mh-car">
      <span className="mh-pgn" style={poster ? { left: 10, right: 'auto' } : undefined}>{slide + 1} / {pages}</span>
      <div className="mh-trk" style={{ transform: `translateX(${-100 * slide}%)` }}>
        {Array.from({ length: pages }, (_, i) => {
          const p = photo(i, poster ? EX_POSTERS : EX_PHOTOS);
          const ev = EX_EVENTS[i % EX_EVENTS.length];
          return (
            <div key={i} className={`mh-sl${poster ? '' : ' shade'}${p.blank ? ' mh-blank' : ''}`} style={p.style}>
              {!poster && (
                <div className="mh-ovl"><small>{ev.ey}</small><b>{text(fill?.titles?.[i], ev.t)}</b><span>{ev.b}</span></div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  let msg: ReactNode = null;
  switch (k) {
    case 'slides':
      msg = (
        <div className={cls('mh-msheet')}>
          <div className="mh-grab" />
          {carousel(false)}
          <div className="mh-dots">{Array.from({ length: pages }, (_, i) => <i key={i} className={i === slide ? 'on' : ''} />)}</div>
          <div className="mh-ft"><div className="mh-cta2">자세히 보기</div>{opt}</div>
        </div>
      );
      break;
    case 'posters':
      msg = (
        <div className={cls('mh-mposter')}>
          <div className="mh-ptbox"><span className="mh-x2">✕</span>{carousel(true)}</div>
          <div className="mh-pbar"><span>오늘 하루 보지 않기</span><span>닫기</span></div>
        </div>
      );
      break;
    case 'event': {
      const p = photo(0, EX_PHOTOS);
      msg = (
        <div className={cls('mh-mmodal')}>
          {(!fill?.blankPhotos || !p.blank) && <div className="mh-photo" style={p.style} />}
          <div className="mh-txt2">
            <div className="mh-ey">EVENT</div>
            <div className="mh-ttl">{text(fill?.benefit, EX.benefit)}</div>
            {ticking ? (
              <>
                <div className="mh-bdy">{fill?.deadline ? `${fill.deadline}까지` : '끝나기까지 남은 시간'}</div>
                <div className="mh-cd">
                  <span>{pad(Math.floor(left / 86400))}<small>일</small></span>
                  <span>{pad(Math.floor((left % 86400) / 3600))}<small>시간</small></span>
                  <span>{pad(Math.floor((left % 3600) / 60))}<small>분</small></span>
                  <span>{pad(left % 60)}<small>초</small></span>
                </div>
              </>
            ) : <div className="mh-bdy">{fill?.deadline ? `${fill.deadline}까지` : fill ? text(fill.benefit, EX.benefit) : '12월 31일 23:59까지'}</div>}
            <div className="mh-cta2">{btn}</div>
            {opt}
          </div>
        </div>
      );
      break;
    }
    case 'link': {
      const inner = (
        <>
          <div className="mh-ttl">{text(fill?.line, EX.line)}</div>
          <div className="mh-bdy">{text(fill?.lineSub, EX.lineSub)}</div>
          <div className="mh-cta2">{btn}</div>
        </>
      );
      msg = ch === 'app'
        ? <div className={cls('mh-msheet')}><div className="mh-grab" /><div className="mh-ft" style={{ paddingTop: 14 }}>{inner}{opt}</div></div>
        : <div className={cls('mh-mcorner')}>{inner}</div>;
      break;
    }
    case 'picks': {
      const list = (fill?.products?.length ? fill.products : EX_PRODS).slice(0, Math.max(1, n));
      msg = (
        <div className={cls('mh-mmodal')}>
          <div className="mh-txt2">
            <div className="mh-ey">PICK</div>
            <div className="mh-ttl">이번 주 추천</div>
            <div className="mh-prods" style={{ gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))` }}>
              {list.map((p, i) => <div key={i}><i style={p.image ? bg(p.image) : undefined} /><b>{p.name}</b><em>{p.price}</em></div>)}
            </div>
            {opt}
          </div>
        </div>
      );
      break;
    }
    case 'cart':
      msg = (
        <div className={cls('mh-mcorner')}>
          <div className="mh-ttl">장바구니에 담아 두신 상품이 있어요</div>
          <div className="mh-bdy">{text(fill?.benefit, EX.cartBenefit)}</div>
          <div className="mh-cta2">장바구니 보기</div>
        </div>
      );
      break;
    case 'welcome': {
      const p = photo(0, EX_PHOTOS);
      msg = (
        <div className={cls('mh-mmodal')}>
          {(!fill?.blankPhotos || !p.blank) && <div className="mh-photo" style={p.style} />}
          <div className="mh-txt2">
            <div className="mh-ey">WELCOME</div>
            <div className="mh-ttl">민지님, 반가워요</div>
            <div className="mh-bdy">{`들러 주셔서 고마워요\n${text(fill?.benefit, EX.benefit)}`}</div>
            <div className="mh-cta2">{btn}</div>
            {opt}
          </div>
        </div>
      );
      break;
    }
    case 'fab':
      msg = <div className={cls('mh-mfab')}>{text(fill?.line, EX.fab)}</div>;
      break;
  }

  return (
    <div ref={box} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }} aria-hidden="true">
      {fit.s > 0 && (
        <div className={`mh-shop${DIMMED[k] && on ? ' dimmed' : ''}`} style={{ transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.s})` }}>
          <div className="mh-sb">
            <b>9:41</b><i className="mh-di" />
            <span className="mh-ic">
              <svg width="19" height="12" viewBox="0 0 19 12" fill="currentColor"><rect x="0" y="8" width="3.4" height="4" rx="1" /><rect x="5" y="5.5" width="3.4" height="6.5" rx="1" /><rect x="10" y="3" width="3.4" height="9" rx="1" /><rect x="15" y="0" width="3.4" height="12" rx="1" /></svg>
              <svg width="17" height="12" viewBox="0 0 17 12" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M1.4 4.3a10 10 0 0 1 14.2 0" /><path d="M4.2 7.1a6 6 0 0 1 8.6 0" /><circle cx="8.5" cy="10.2" r="1.3" fill="currentColor" stroke="none" /></svg>
              <svg width="28" height="13" viewBox="0 0 28 13"><rect x=".6" y=".6" width="23.8" height="11.8" rx="3.6" fill="none" stroke="currentColor" strokeOpacity=".38" /><rect x="2.3" y="2.3" width="18.4" height="8.4" rx="2.2" fill="currentColor" /><path d="M26 4.6v3.8c.8-.3 1.3-1 1.3-1.9s-.5-1.6-1.3-1.9Z" fill="currentColor" fillOpacity=".45" /></svg>
            </span>
          </div>
          <div className="mh-nav"><b>한줄카페</b><i /><i /></div>
          <div className="mh-hero" style={bg(CAFE('cake'))}><span>딸기가 돌아왔어요</span></div>
          <div className="mh-sec"><i /></div>
          <div className="mh-pgrid">{SHOP_GRID.map((u, i) => <i key={i} style={bg(u)} />)}</div>
          <div className="mh-dim" />
          {msg}
          <i className="mh-home" />
        </div>
      )}
    </div>
  );
}
