/**
 * ★ 1208 C180 DM · 이메일 첫 화면 입구 카드(설계서 §2-1 · §2-2 · 목업 dm-start-4buttons v3 · email-start v1)
 * 템플릿으로 시작(부채) · 카탈로그 DM(책) · 단축 URL(주소 줄) · 만든 DM(표지 띠) · 만든 이메일(받은편지함 줄).
 * 타이머는 줄임 움직임 설정이면 시작하지 않는다(CSS 움직임은 make-hub.css 가 끔).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, Link2, Lock, Plus, RefreshCw } from 'lucide-react';
import TemplateFrame from '../../dm/template/TemplateFrame';
import type { TplCard, TplChannel, TplGallery } from '../../dm/tpl-api';
import { CHIP_STATUS_LABEL, type ChipStatus } from '../../../utils/make-flow';
import '../../../styles/make-hub.css';

/** 부채 키 = 등록부 키 그대로(시험이 templatesFor 채널 판에 다 있음을 고정) · 갤러리에 없는 키는 빼고 갤러리 앞쪽으로 채움 */
export const FAN_KEYS = {
  dm: ['tpl:a-food-signature', 'tpl:a-beauty-texture', 'tpl:a-fashion-look', 'tpl:b-grid', 'tpl:c-wheel'],
  email: ['tpl:a-food-signature', 'tpl:a-beauty-texture', 'tpl:a-fashion-look', 'tpl:c-wheel', 'tpl:a-food-visit', 'tpl:a-beauty-steps', 'tpl:a-fashion-pair'],
} as const;

/** 갈래 이름(템플릿 창 탭과 같은 글) */
export const TPL_TAB_LABEL: Record<TplChannel, Record<TplCard['branch'], string>> = {
  dm: { A: '신제품 상세', B: '상품 모음', C: '추첨 이벤트' },
  email: { A: '신제품 소개', B: '상품 모음', C: '이벤트 알림' },
};

export function fanOf(g: TplGallery | null, channel: TplChannel): TplCard[] {
  if (!g) return [];
  const want: readonly string[] = FAN_KEYS[channel];
  const picked = want.map((k) => g.templates.find((t) => t.key === k)).filter((t): t is TplCard => !!t);
  for (const t of g.templates) {
    if (picked.length >= want.length) break;
    if (!picked.includes(t)) picked.push(t);
  }
  return picked;
}

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const bgUrl = (u: string) => `url(${JSON.stringify(u)})`;

/** ms 마다 1 씩 오르는 수(줄임 움직임 · 끔 = 0 그대로) */
function useTick(ms: number, on: boolean): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on || reducedMotion()) return;
    const t = window.setInterval(() => setN((x) => x + 1), ms);
    return () => window.clearInterval(t);
  }, [ms, on]);
  return n;
}

function Cap({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="mh-cap">
      <div className="min-w-0"><h3>{title}</h3><p className="mh-keep">{desc}</p></div>
      <span className="mh-go" aria-hidden="true"><ArrowRight className="w-[18px] h-[18px]" /></span>
    </div>
  );
}

function FailNote({ text }: { text: string }) {
  return (
    <div className="mh-emp">
      <div className="mh-etx"><b>{text}</b><span className="mh-retry"><RefreshCw className="w-3.5 h-3.5" />다시 불러오기</span></div>
    </div>
  );
}

const Skel = () => <div className="mh-skel" aria-hidden="true"><i /><i /><i /></div>;

// ── ① 템플릿으로 시작 ──
export function HubTemplateCard({ channel, g, failed, onReload, onOpen, disabled }: {
  channel: TplChannel; g: TplGallery | null; failed: boolean; onReload: () => void; onOpen: (front: TplCard | null) => void; disabled?: boolean;
}) {
  const cards = useMemo(() => fanOf(g, channel), [g, channel]);
  const n = cards.length;
  const tick = useTick(channel === 'email' ? 3800 : 3600, n > 1);
  const fi = n ? tick % n : 0;
  const front = cards[fi] || null;
  const pos = (i: number) => {
    const r = ((i - fi) % n + n) % n;
    return r === 0 ? 'p0' : r === 1 ? 'p1' : r === n - 1 ? 'pm1' : r === 2 ? 'p2' : 'pm2';
  };
  const loading = !g && !failed;
  return (
    <button type="button" className="mh-big mh-tpl" aria-haspopup={failed ? undefined : 'dialog'} disabled={disabled || loading}
      onClick={() => (failed ? onReload() : onOpen(front))}>
      <div className="mh-stage">
        {failed ? <FailNote text="템플릿을 불러오지 못했어요" /> : loading ? <Skel /> : (
          <>
            <div className="mh-lbl">
              <span className="mh-chip dark">템플릿</span>
              {front && <span className="mh-chip light">{TPL_TAB_LABEL[channel][front.branch]}</span>}
            </div>
            <div className="mh-fan" aria-hidden="true">
              {cards.map((t, i) => (channel === 'email' ? (
                <div key={t.key} className={`mh-mw ${pos(i)}`}>
                  <div className="mh-mh2">
                    <span className="mh-av">{(t.example?.brand || t.name).slice(0, 1)}</span>
                    <div className="mh-w"><b>{t.example?.brand || t.name}</b><span>{t.example?.subject || t.summary}</span></div>
                  </div>
                  <div className="mh-scr"><TemplateFrame tplKey={t.key} age="base" channel="email" ratio={1.1} autoPan={i === fi} /></div>
                </div>
              ) : (
                <div key={t.key} className={`mh-ph ${pos(i)}`}>
                  <div className="mh-scr"><TemplateFrame tplKey={t.key} age="base" channel="dm" ratio={252 / 134} autoPan={i === fi} /></div>
                </div>
              )))}
            </div>
            {front && <div className="mh-nm"><span className="mh-chip acc"><span key={front.key} className="mh-swap">{front.name} · {front.quote.total}크레딧</span></span></div>}
          </>
        )}
      </div>
      <Cap title="템플릿으로 시작" desc={channel === 'email' ? '고르고 사진 · 내용 몇 가지만 넣으면 메일이 완성돼요' : '고르고 사진 · 내용 몇 가지만 넣으면 완성돼요'} />
    </button>
  );
}

// ── ② 카탈로그 DM(책 넘김 · 카탈로그가 없으면 사진 없는 쪽 모양) ──
type Page = { img?: string; s?: 'a' | 'b' | 'c'; t?: string };
const SHAPES: Page[] = [{ s: 'a', t: '' }, { s: 'b', t: 's' }, { s: 'c', t: 'y' }, { s: 'a', t: 's' }, { s: 'b', t: '' }, { s: 'c', t: 's' }, { s: 'a', t: 'y' }, { s: 'b', t: 'y' }];
function Shape({ s, t = '' }: Page) {
  if (s === 'b') return <div className="mh-sh"><div className="g4"><i className={t} /><i /><i /><i className={t} /></div><b className="w6" /><em /></div>;
  if (s === 'c') return <div className="mh-sh"><b /><s /><s className="w6" /><i className={`p2 ${t}`} /><em className="w3" /></div>;
  return <div className="mh-sh"><i className={`p1 ${t}`} /><b /><s /><s className="w6" /><em /></div>;
}
function Leaf({ p, className }: { p: Page; className: string }) {
  return <div className={className} style={p.img ? { backgroundImage: bgUrl(p.img) } : undefined}>{!p.img && <Shape {...p} />}</div>;
}

export function HubCatalogCard({ cover, title, onOpen, disabled }: { cover: string | null; title: string; onOpen: () => void; disabled?: boolean }) {
  const pages = useMemo<Page[]>(() => (cover ? [{ img: cover }, ...SHAPES.slice(1)] : SHAPES), [cover]);
  const P = pages.length;
  const [bi, setBi] = useState(0);
  const [flip, setFlip] = useState<'' | 'go1' | 'now'>('');
  useEffect(() => {
    if (reducedMotion()) return;
    let t2 = 0;
    let raf = 0;
    const t = window.setInterval(() => {
      setFlip('go1');
      t2 = window.setTimeout(() => {
        setFlip('now');
        setBi((b) => (b + 2) % P);
        raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => setFlip('')); });
      }, 1100);
    }, 2900);
    return () => { window.clearInterval(t); window.clearTimeout(t2); cancelAnimationFrame(raf); };
  }, [P]);
  const at = (k: number) => pages[(bi + k) % P];
  return (
    <button type="button" className="mh-short mh-cat" onClick={onOpen} disabled={disabled}>
      <div className="mh-txt">
        <h3>카탈로그 DM</h3>
        <p className="mh-keep">쪽 이미지를 넘겨 보는 카탈로그 · 휴대폰은 넘김, PC는 책처럼</p>
        <div className="mh-foot">
          {title && <span className="mh-chip light">{title}</span>}
          <span className="mh-go" aria-hidden="true"><ArrowRight className="w-4 h-4" /></span>
        </div>
      </div>
      <div className="mh-vis" aria-hidden="true">
        <div className="mh-book">
          <Leaf p={at(0)} className="mh-pg mh-lp" />
          <Leaf p={at(3)} className="mh-pg mh-rp" />
          <div className={`mh-flip ${flip}`}>
            <Leaf p={at(1)} className="mh-face mh-front" />
            <Leaf p={at(2)} className="mh-face mh-backf" />
          </div>
        </div>
      </div>
    </button>
  );
}

// ── ③ 단축 URL 만들기(긴 주소 → 짧은 주소 → 복사) ──
export function HubShortUrlCard({ onOpen }: { onOpen: () => void }) {
  const [us, setUs] = useState(() => (reducedMotion() ? 3 : 0));
  useEffect(() => {
    if (reducedMotion()) return;
    const seq: Array<[number, number]> = [[1, 2200], [2, 1500], [3, 2300], [0, 500]];
    let k = 0;
    let t = 0;
    const tick = () => { setUs(seq[k][0]); t = window.setTimeout(tick, seq[k][1]); k = (k + 1) % seq.length; };
    t = window.setTimeout(tick, 400);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <button type="button" className={`mh-short mh-url${us ? ` s${us}` : ''}`} onClick={onOpen}>
      <div className="mh-txt">
        <h3>단축 URL 만들기</h3>
        <p className="mh-keep">긴 주소를 짧게 · 문자 글자 수를 아끼고 클릭 수를 셉니다</p>
        <div className="mh-foot"><span className="mh-go" aria-hidden="true"><ArrowRight className="w-4 h-4" /></span></div>
      </div>
      <div className="mh-vis" aria-hidden="true">
        <div className="mh-ubar"><Lock className="w-[13px] h-[13px] text-slate-400 shrink-0" /><span className="mh-t"><i>https://shop.example.com/event/winter-collection-2026?utm_source=sms&amp;utm_campaign=1207</i></span></div>
        <div className="mh-spill"><Link2 className="w-3.5 h-3.5 text-orange-300" /><code>/Xk3p9a</code></div>
        <div className="mh-copied"><Check className="w-3.5 h-3.5" strokeWidth={2.6} />복사했어요</div>
        <div className="mh-steps3">{[0, 1, 2].map((i) => <i key={i} className={i === Math.max(0, us - 1) ? 'on' : ''} />)}</div>
      </div>
    </button>
  );
}

// ── ④ 만든 것(공통 틀) ──
export type MinePhase = 'loading' | 'failed' | 'ok';
function MineCard({ phase, hasData, total, title, desc, emptyDesc, chips, empty, children, onOpen, onEmpty, onReload }: {
  phase: MinePhase; hasData: boolean; total: number; title: string; desc: string; emptyDesc: string;
  chips: ReactNode; empty: ReactNode; children: ReactNode; onOpen: () => void; onEmpty: () => void; onReload: () => void;
}) {
  const skel = phase === 'loading' && !hasData;
  // 다시 읽기가 실패해도 앞서 받은 목록이 남아 있으면(total > 0) 그 목록을 연다 · 여는 김에 다시 읽는다
  const kept = phase === 'failed' && total > 0;
  const fail = phase === 'failed' && !kept;
  const isEmpty = !skel && !fail && total === 0;
  return (
    <button type="button" className="mh-big mh-mine" aria-haspopup={fail ? undefined : 'dialog'} disabled={skel}
      onClick={fail ? onReload : isEmpty ? onEmpty : kept ? () => { onOpen(); onReload(); } : onOpen}>
      <div className="mh-stage">
        {fail ? <FailNote text="목록을 불러오지 못했어요" /> : skel ? <Skel /> : (
          <>
            <div className="mh-cnt">{chips}</div>
            {isEmpty ? empty : children}
          </>
        )}
      </div>
      <Cap title={title} desc={kept ? '새로 읽지 못했어요 · 누르면 받아 둔 목록을 열고 다시 읽어요' : isEmpty ? emptyDesc : desc} />
    </button>
  );
}

const countChips = (lead: string, total: number, counts: Partial<Record<ChipStatus, number>> | null) => (
  <>
    <span className="mh-chip dark">{lead} {total.toLocaleString()}</span>
    {counts && (['draft', 'scheduled', 'sent'] as const).map((k) => (counts[k] ? <span key={k} className="mh-chip light">{CHIP_STATUS_LABEL[k]} {counts[k]!.toLocaleString()}</span> : null))}
  </>
);

// ── ④ 만든 DM(표지 띠 · 2.4초마다 한 칸) ──
export type BeltItem = { id: string; cover: string | null; title: string; status: ChipStatus };
const STEP = 118 + 14;
function Belt({ items }: { items: BeltItem[] }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = items.length;
  const moves = n >= 3;
  // 한 바퀴 = 6장 이상(적으면 되풀이) · 두 번 이어 붙여 끊김 없이
  const loop = useMemo(() => (moves ? Array.from({ length: Math.ceil(6 / n) * n }, (_, i) => items[i % n]) : items), [items, n, moves]);
  const L = loop.length;
  const [pos, setPos] = useState(0);
  const [jump, setJump] = useState(false);
  const tick = useTick(2400, moves);
  useEffect(() => { if (tick) setPos((p) => p + 1); }, [tick]);
  useEffect(() => { setPos(0); }, [L]);
  useEffect(() => {
    if (pos < L || !moves) return;
    let raf = 0;
    const t = window.setTimeout(() => { setJump(true); setPos(0); raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => setJump(false)); }); }, 1050);
    return () => { window.clearTimeout(t); cancelAnimationFrame(raf); };
  }, [pos, L, moves]);
  const half = w / 2 - 59;
  const lead = Math.max(0, Math.round(half / STEP));
  const off = half - lead * STEP;
  const shown = moves ? [...loop, ...loop] : loop;
  return (
    <div ref={wrap} className="mh-belt" aria-hidden="true">
      <div className={`mh-track${jump ? ' now' : ''}`} style={{ transform: `translateX(${moves ? off - pos * STEP : Math.max(0, (w - n * STEP + 14) / 2)}px)` }}>
        {shown.map((d, i) => (
          <div key={i} className={`mh-mc${d.cover ? '' : ' blank'}${moves && i === pos + lead ? ' hi' : ''}`} style={d.cover ? { backgroundImage: bgUrl(d.cover) } : undefined}>
            {!d.cover && (
              <>
                <span className="mh-ln" style={{ top: '26%', width: '60%' }} />
                <span className="mh-ln" style={{ top: '34%' }} />
                <span className="mh-ln" style={{ top: '42%', width: '72%' }} />
              </>
            )}
            <span className={`mh-st${d.status === 'sent' ? ' sent' : ''}`}>{CHIP_STATUS_LABEL[d.status]}</span>
            <span className="mh-tt">{d.title}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HubMineDmCard({ phase, hasData, total, counts, items, onOpen, onEmpty, onReload }: {
  phase: MinePhase; hasData: boolean; total: number; counts: Partial<Record<ChipStatus, number>>; items: BeltItem[];
  onOpen: () => void; onEmpty: () => void; onReload: () => void;
}) {
  return (
    <MineCard phase={phase} hasData={hasData} total={total} title="만든 DM" desc="초안 이어서 만들기 · 보낸 DM 열람 보기" emptyDesc="첫 DM을 만들면 여기에 모여요"
      chips={countChips('만든 DM', total, counts)} onOpen={onOpen} onEmpty={onEmpty} onReload={onReload}
      empty={(
        <div className="mh-emp">
          <div className="mh-ghost g1" aria-hidden="true" /><div className="mh-ghost g2" aria-hidden="true" />
          <div className="mh-eph" aria-hidden="true"><span className="mh-plus"><Plus className="w-[22px] h-[22px]" strokeWidth={2.4} /></span></div>
          <div className="mh-etx"><b>아직 만든 DM이 없어요</b><span>첫 DM은 템플릿으로 시작해 보세요</span></div>
        </div>
      )}>
      <Belt items={items} />
    </MineCard>
  );
}

// ── ④' 만든 이메일(받은편지함 줄 · 2.6초마다 위에서 하나) ──
export type InboxItem = { id: string; cover: string | null; from: string; subject: string; date: string; status: ChipStatus; openPct: number | null };
const SHOW = 4;
function Inbox({ items }: { items: InboxItem[] }) {
  const n = items.length;
  const sig = items.map((x) => x.id).join('|');
  const ctr = useRef(SHOW);
  const [rows, setRows] = useState<Array<{ k: number; idx: number; fresh?: boolean }>>([]);
  useEffect(() => {
    ctr.current = SHOW;
    setRows(Array.from({ length: Math.min(SHOW, n) }, (_, i) => ({ k: i, idx: i })));
    if (n <= SHOW || reducedMotion()) return;
    const t = window.setInterval(() => {
      const k = ctr.current++;
      setRows((r) => [{ k, idx: k % n, fresh: true }, ...r].slice(0, SHOW + 1));
    }, 2600);
    return () => window.clearInterval(t);
  }, [sig, n]);
  return (
    <div className="mh-box" aria-hidden="true">
      <div className="mh-boxh"><i />최근 만든 순</div>
      <div className="mh-rows">
        {rows.map((r, i) => {
          const e = items[r.idx];
          if (!e) return null;
          return (
            <div key={r.k} className={`mh-rw${r.fresh ? ' new' : ''}`} style={{ top: i * 56 }}>
              <span className="mh-th" style={e.cover ? { backgroundImage: bgUrl(e.cover) } : undefined} />
              <div className="mh-tx">
                <div className="mh-l1"><b>{e.from || '보내는 사람'}</b><time>{e.date}</time></div>
                <div className="mh-l2">{e.subject || '(제목 없음)'}</div>
              </div>
              <span className={`mh-stt ${e.status}`}>{e.status === 'sent' && e.openPct !== null ? `보냄 · 오픈 ${e.openPct.toFixed(1)}%` : CHIP_STATUS_LABEL[e.status]}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function HubMineEmailCard({ phase, hasData, total, counts, items, onOpen, onEmpty, onReload }: {
  phase: MinePhase; hasData: boolean; total: number; counts: Partial<Record<ChipStatus, number>> | null; items: InboxItem[];
  onOpen: () => void; onEmpty: () => void; onReload: () => void;
}) {
  return (
    <MineCard phase={phase} hasData={hasData} total={total} title="만든 이메일" desc="초안 이어서 만들기 · 보낸 메일 오픈율 보기" emptyDesc="첫 이메일을 만들면 여기에 모여요"
      chips={countChips('만든 이메일', total, counts)} onOpen={onOpen} onEmpty={onEmpty} onReload={onReload}
      empty={(
        <div className="mh-emp">
          <div className="mh-ghost g1" aria-hidden="true" /><div className="mh-ghost g2" aria-hidden="true" />
          <div className="mh-env" aria-hidden="true"><span className="mh-plus"><Plus className="w-[22px] h-[22px]" strokeWidth={2.4} /></span></div>
          <div className="mh-etx"><b>아직 만든 이메일이 없어요</b><span>첫 이메일은 템플릿으로 시작해 보세요</span></div>
        </div>
      )}>
      <Inbox items={items} />
    </MineCard>
  );
}
