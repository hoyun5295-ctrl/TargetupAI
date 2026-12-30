/**
 * ★ 1208 C180 DM · 이메일 첫 화면 입구 카드(설계서 §2-1 · §2-2 · 목업 dm-start-4buttons v3 · email-start v1)
 * 템플릿으로 시작(부채) · 카탈로그 DM(책) · 단축 URL(주소 줄) · 만든 DM(표지 띠) · 만든 이메일(받은편지함 줄).
 * 타이머는 줄임 움직임 설정이면 시작하지 않는다(CSS 움직임은 make-hub.css 가 끔).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, Clapperboard, Link2, Lock, Plus, RefreshCw, Volume2 } from 'lucide-react';
import TemplateFrame from '../../dm/template/TemplateFrame';
import { tplCost, type TplCard, type TplChannel, type TplGallery } from '../../dm/tpl-api';
import { CHIP_STATUS_LABEL, type ChipStatus } from '../../../utils/make-flow';
import '../../../styles/make-hub.css';

/** 부채 키 = 등록부 키 그대로(시험이 templatesFor 채널 판에 다 있음을 고정) · 갤러리에 없는 키는 빼고 갤러리 앞쪽으로 채움 */
export const FAN_KEYS = {
  dm: ['tpl:s-float', 'tpl:s-film', 'tpl:s-menu', 'tpl:s-gift', 'tpl:s-clock'],
  email: ['tpl:s-float', 'tpl:s-film', 'tpl:s-colors', 'tpl:s-menu', 'tpl:s-texture', 'tpl:s-video', 'tpl:c-wheel'],
} as const;

/** 묶음 이름(템플릿 창 칩과 같은 글 · 서버 표) */
export const packLabel = (g: TplGallery | null, t: TplCard) => g?.packs?.find((p) => p.value === t.pack)?.label || '';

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
export const bgUrl = (u: string) => `url(${JSON.stringify(u)})`;
/** 저장 공간 글 한 곳(라이브러리 카드 · 라이브러리 창) = 「N.NMB / M.MGB」 */
export const libUsageText = (u: { usedBytes: number; limitBytes: number }) => `${(u.usedBytes / 1048576).toFixed(1)}MB / ${(u.limitBytes / 1073741824).toFixed(1)}GB`;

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
              {front && <span className="mh-chip light">{packLabel(g, front)}</span>}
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
            {front && <div className="mh-nm"><span className="mh-chip acc"><span key={front.key} className="mh-swap">{front.name} · {tplCost(front)}</span></span></div>}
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

/** ★ 1208 C181 빈 저장소 그림 한 곳(고정 · 점선 틀 + 더하기 + 글) — 네 메뉴 만든 것 카드가 같이 쓴다 */
export function MineEmpty({ shape, title, sub }: { shape: 'phone' | 'mail' | 'poster' | 'list'; title: string; sub: string }) {
  return (
    <div className="mh-emp">
      <div className={`mh-eph ${shape}`} aria-hidden="true"><span className="mh-plus"><Plus className="w-[22px] h-[22px]" strokeWidth={2.4} /></span></div>
      <div className="mh-etx"><b>{title}</b><span>{sub}</span></div>
    </div>
  );
}

// ── ④ 만든 DM(표지 띠 · 고정 · 1208 C181 Harold 「라이브러리 고정」) ──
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
  // 카드 폭에 들어가는 만큼 최근 순 · 가운데 정렬 = CSS(폭이 바뀌어도 미끄러짐 0 · Codex 코드 1R #4) · 움직임 0
  const shown = items.slice(0, Math.max(1, Math.floor((w + 14) / STEP)));
  return (
    <div ref={wrap} className="mh-belt" aria-hidden="true">
      <div className="mh-track">
        {shown.map((d) => (
          <div key={d.id} className={`mh-mc${d.cover ? '' : ' blank'}`} style={d.cover ? { backgroundImage: bgUrl(d.cover) } : undefined}>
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
      empty={<MineEmpty shape="phone" title="아직 만든 DM이 없어요" sub="첫 DM은 템플릿으로 시작해 보세요" />}>
      <Belt items={items} />
    </MineCard>
  );
}

// ── ④' 만든 이메일(받은편지함 최근 넷 · 고정 · 1208 C181) ──
export type InboxItem = { id: string; cover: string | null; from: string; subject: string; date: string; status: ChipStatus; openPct: number | null };
const SHOW = 4;
function Inbox({ items }: { items: InboxItem[] }) {
  return (
    <div className="mh-box" aria-hidden="true">
      <div className="mh-boxh"><i />최근 만든 순</div>
      <div className="mh-rows">
        {items.slice(0, SHOW).map((e, i) => {
          return (
            <div key={e.id} className="mh-rw" style={{ top: i * 56 }}>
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
      empty={<MineEmpty shape="mail" title="아직 만든 이메일이 없어요" sub="첫 이메일은 템플릿으로 시작해 보세요" />}>
      <Inbox items={items} />
    </MineCard>
  );
}

// ══ ★ 1208 C181 이미지 스튜디오 · 인앱 입구 카드(설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md §2-2 · §2-5) ══

/** 스튜디오 템플릿 카드 = 종류 셋 나란히 · 1.5초마다 한 칸씩 차례로 다음 예시 그림(그 칸 강조) */
export type StudioKindDeck = { kind: string; name: string; urls: string[] };
export function HubStudioTemplateCard({ kinds, total, onOpen }: { kinds: StudioKindDeck[]; total: number | null; onOpen: () => void }) {
  const tick = useTick(1500, kinds.some((k) => k.urls.length > 1));
  const hot = tick > 0 ? (tick - 1) % 3 : 0;
  return (
    <button type="button" className="mh-big mh-tpl" aria-haspopup="dialog" onClick={onOpen}>
      <div className="mh-stage">
        <div className="mh-lbl">
          <span className="mh-chip dark">템플릿</span>
          <span className="mh-chip light">종류 셋{total ? ` · ${total.toLocaleString()}종` : ''}</span>
        </div>
        <div className="mh-trio" aria-hidden="true">
          {kinds.map((k, j) => {
            // 이 칸이 넘어간 수 = 지금까지 차례가 온 수(세 칸이 돌아가며 한 번씩)
            const c = tick > j ? Math.floor((tick - 1 - j) / 3) + 1 : 0;
            const n = k.urls.length;
            return (
              <div key={k.kind} className={`mh-col${hot === j ? ' hot' : ''}`}>
                <div className="mh-dk">
                  {n > 0 && c > 0 && <img key={`i${c - 1}`} src={k.urls[(c - 1) % n]} alt="" className="mh-out" draggable={false} />}
                  {n > 0 && <img key={`i${c}`} src={k.urls[c % n]} alt="" className={c > 0 ? 'mh-in' : ''} draggable={false} />}
                </div>
                <div className="mh-cn"><i />{k.name}</div>
              </div>
            );
          })}
        </div>
      </div>
      <Cap title="템플릿으로 만들기" desc="제품 포스터 · 행사 포스터 · 할인 포스터 중에 고르면 그 종류 템플릿만 보여 드려요" />
    </button>
  );
}

/** 스튜디오 내 라이브러리 카드 = 최근 12장 4 × 3 고정 격자 · 종류 글씨 · 저장 공간 막대 */
export type StudioLibTile = { id: string; url: string; label: string };
export function HubStudioLibraryCard({ phase, hasData, total, made, product, usage, items, onOpen, onEmpty, onReload }: {
  phase: MinePhase; hasData: boolean; total: number; made: number; product: number;
  usage: { usedBytes: number; limitBytes: number } | null; items: StudioLibTile[];
  onOpen: () => void; onEmpty: () => void; onReload: () => void;
}) {
  const pct = usage && usage.limitBytes > 0 ? Math.min(100, (usage.usedBytes / usage.limitBytes) * 100) : 0;
  return (
    <MineCard phase={phase} hasData={hasData} total={total} title="내 라이브러리" desc="만든 포스터 · 상품 사진 · 올린 사진 · DM · 인앱 · 이메일에서 바로 꺼내 써요" emptyDesc="첫 포스터를 만들면 여기에 모여요"
      chips={(
        <>
          <span className="mh-chip dark">저장 소재 {total.toLocaleString()}</span>
          {made > 0 && <span className="mh-chip light">만든 그림 {made.toLocaleString()}</span>}
          {product > 0 && <span className="mh-chip light">상품 사진 {product.toLocaleString()}</span>}
          {usage && (
            <span className="mh-meter">
              <small>{libUsageText(usage)}</small>
              <i><u style={{ width: `${pct}%` }} /></i>
            </span>
          )}
        </>
      )}
      onOpen={onOpen} onEmpty={onEmpty} onReload={onReload}
      empty={<MineEmpty shape="poster" title="아직 저장한 소재가 없어요" sub="만든 포스터 · 올린 사진이 여기에 모여요" />}>
      <div className="mh-lgrid" aria-hidden="true">
        {items.slice(0, 12).map((a) => <div key={a.id} className="mh-lt" style={{ backgroundImage: bgUrl(a.url) }}><b>{a.label}</b></div>)}
      </div>
    </MineCard>
  );
}

/** 인앱 템플릿 카드 = 휴대폰(프로맥스 비율) 위로 유형이 4.2초마다 차례로 · 좌우 유형 이름 */
export type InAppHeroType = { k: string; name: string; tag: string };
export function HubInAppTemplateCard({ types, total, shot, onOpen }: {
  types: InAppHeroType[]; total: number; shot: (k: string) => ReactNode; onOpen: (k: string) => void;
}) {
  const tick = useTick(4200, types.length > 1);
  const cur = types.length ? types[tick % types.length] : null;
  const half = Math.ceil(types.length / 2);
  const side = (list: InAppHeroType[], cls: string) => (
    <div className={`mh-side ${cls}`} aria-hidden="true">{list.map((t) => <span key={t.k} className={cur?.k === t.k ? 'on' : ''}>{t.name}</span>)}</div>
  );
  return (
    <button type="button" className="mh-big mh-tpl" aria-haspopup="dialog" onClick={() => onOpen(cur?.k ?? '')}>
      <div className="mh-stage">
        <div className="mh-lbl"><span className="mh-chip dark">템플릿</span><span className="mh-chip light">유형 {total}가지</span></div>
        {side(types.slice(0, half), 'l')}
        {side(types.slice(half), 'r')}
        <div className="mh-phone" aria-hidden="true"><div className="mh-in2">{cur && <div key={cur.k} className="mh-shotbox">{shot(cur.k)}</div>}</div></div>
        {cur && <div className="mh-nm"><span className="mh-chip acc"><span key={cur.k} className="mh-swap">{cur.name} · {cur.tag}</span></span></div>}
      </div>
      <Cap title="템플릿으로 시작" desc="유형을 고르면 몇 가지만 묻고 우리 회사 인앱으로 채워 드려요" />
    </button>
  );
}

// ══ ★ 1208 C182 영상 스튜디오 입구 카드(설계서 docs/2026-12-08-c182-video-studio-design.md §4-2 · 목업 video-studio-start) ══

/** 소리 끈 반복 재생(React 의 muted 는 속성으로만 들어가 자동 재생이 막히는 브라우저가 있어 ref 로 켠다) · still = 멈춘 첫 그림 · fadeOut = 사라지는 움직임이 끝나면 멈춤 */
export function MutedLoop({ src, still, className, fadeOut }: { src: string; still?: boolean; className?: string; fadeOut?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = true;
    if (still) v.pause();
    else void v.play().catch(() => undefined);
  }, [src, still]);
  return (
    <video ref={ref} src={still ? `${src}#t=1.5` : src} muted loop playsInline preload={still ? 'metadata' : 'auto'} className={className}
      onAnimationEnd={fadeOut ? (e) => e.currentTarget.pause() : undefined} />
  );
}

/** 예시 카드 = 세로 화면 셋 · 소리 끔 · 5초마다 한 칸씩 다음 예시(줄임 움직임 = 멈춘 첫 그림 · 바꾸지 않음) */
export type HubVideoSample = { id: string; ind: string; kind: string; url: string };
type VCol = { cur: number; prev: number | null; turn: number };
export function HubVideoExampleCard({ samples, industries, onOpen }: { samples: HubVideoSample[]; industries: number; onOpen: () => void }) {
  const n = samples.length;
  const k = Math.min(3, n);
  const still = reducedMotion();
  const tick = useTick(5000, n > 3);
  const [cols, setCols] = useState<VCol[]>([]);
  useEffect(() => { setCols((n >= 3 ? [0, n - 1, n > 4 ? 3 : 2] : Array.from({ length: n }, (_, i) => i)).map((cur) => ({ cur, prev: null, turn: 0 }))); }, [n]);
  useEffect(() => {
    if (tick === 0 || n <= 3) return;
    setCols((cs) => {
      const c = (tick - 1) % 3;
      if (!cs[c]) return cs;
      const shown = cs.map((x) => x.cur);
      let next = cs[c].cur;
      do { next = (next + 1) % n; } while (shown.includes(next));
      return cs.map((x, i) => (i === c ? { cur: next, prev: x.cur, turn: x.turn + 1 } : x));
    });
  }, [tick, n]);
  const hot = tick > 0 ? (tick - 1) % 3 : 1;
  return (
    <button type="button" className="mh-big mh-tpl" aria-haspopup="dialog" onClick={onOpen} disabled={n === 0}>
      <div className="mh-stage">
        {n === 0 ? <Skel /> : (
          <>
            <div className="mh-lbl"><span className="mh-chip dark">업종 예시</span><span className="mh-chip light">{industries}개 업종 · {n}편</span></div>
            <span className="mh-snd" aria-hidden="true"><Volume2 className="w-3.5 h-3.5" />누르면 소리와 함께</span>
            <div className="mh-trio" aria-hidden="true">
              {cols.slice(0, k).map((c, j) => {
                const s = samples[c.cur];
                if (!s) return null;
                return (
                  <div key={j} className={`mh-col${hot === j ? ' hot' : ''}`}>
                    <div className="mh-vph">
                      {c.prev !== null && samples[c.prev] && <MutedLoop key={`p${c.turn}`} src={samples[c.prev].url} className="mh-vout" still={still} fadeOut />}
                      <MutedLoop key={`c${c.turn}`} src={s.url} className={c.turn ? 'mh-vin' : ''} still={still} />
                      <span className="mh-ind">{s.ind}</span>
                    </div>
                    <div className="mh-cn"><i />{s.kind}</div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
      <Cap title="예시 보고 CF 만들기" desc="업종 예시를 소리와 함께 보고 고르면, 빈칸만 채워 15초 CF가 나와요" />
    </button>
  );
}

/** ★ C214 상품만 나오는 CF 입구 · ★ C224 = 예시 여섯이 소리 없이 5초마다 돌아감(처음 = 상품이 보이는 넷째 초부터 · 움직임 줄이기 · 예시 없음 = 멈춘 그림) */
export function HubProductCfCard({ shows, onOpen }: { shows: Array<{ id: string; url: string; poster: string }>; onOpen: () => void }) {
  const tick = useTick(5000, shows.length > 1);
  const s = shows[tick % (shows.length || 1)];
  return (
    <button type="button" className="mh-big mh-gds" aria-haspopup="dialog" onClick={onOpen}>
      <div className="mh-stage">
        <div className="mh-lbl"><span className="mh-chip acc">NEW</span><span className="mh-chip light">사람 없이 · 15초</span></div>
        <div className="mh-gshow" aria-hidden="true">
          <div className="mh-vph">
            {!s || reducedMotion() ? <img src={s?.poster ?? '/hub/product-cf.webp'} alt="" /> : <MutedLoop key={s.id} src={`${s.url}#t=4`} className={tick ? 'mh-vin' : ''} />}
          </div>
          <div className="mh-gwave"><b>나레이션</b><i className="v">{WAVE.map((h, i) => <u key={i} style={{ height: `${h}%`, animationDelay: `${i * 60}ms` }} />)}</i></div>
          <div className="mh-gwave m"><b>음악</b><i>{WAVE.map((h, i) => <u key={i} style={{ height: `${100 - h / 2}%`, animationDelay: `${i * 90}ms` }} />)}</i></div>
        </div>
      </div>
      <Cap title="상품 사진으로 CF 만들기" desc="사진 한 장이면 상품 장면에 나레이션 · 음악 · 자막까지 얹어 나와요" />
    </button>
  );
}
const WAVE = [34, 62, 88, 54, 72, 96, 60, 38, 70, 90, 48, 66, 82, 44, 30];

/** ★ C214 내 영상 = 화면 폭 전체 띠(최근 다섯 편 · 누르면 바로 그 영상 · 만드는 중이 접히지 않음) + 전체 보기 */
export type HubVideoTile = { id: string; title: string; stage: 'draft' | 'final'; state: string; date: string; goods: boolean };
const VIDEO_TILE_STATE = (t: HubVideoTile) => (t.state === 'saved' ? (t.stage === 'final' ? '완성' : '초안') : t.state === 'failed' ? '못 만듦' : '만드는 중');
export function HubVideoStrip({ phase, hasData, total, capped, finals, drafts, items, onOpen, onAll, onReload }: {
  phase: MinePhase; hasData: boolean; total: number; capped: boolean; finals: number; drafts: number; items: HubVideoTile[];
  onOpen: (id: string) => void; onAll: () => void; onReload: () => void;
}) {
  const skel = phase === 'loading' && !hasData;
  const fail = phase === 'failed';
  return (
    <section className="mh-strip" aria-label="내 영상">
      <header>
        <h2>내 영상</h2>
        {total > 0 && (
          <span className="mh-stc">
            <span className="mh-chip dark">{capped ? `최근 ${total}편` : `만든 영상 ${total.toLocaleString()}`}</span>
            {finals > 0 && <span className="mh-chip light">완성 {finals.toLocaleString()}</span>}
            {drafts > 0 && <span className="mh-chip light">초안 {drafts.toLocaleString()}</span>}
          </span>
        )}
        {fail && <button type="button" className="mh-sbtn" onClick={onReload}><RefreshCw className="w-3.5 h-3.5" />다시 불러오기</button>}
        {total > 0 && <button type="button" className="mh-sbtn all" onClick={onAll}>전체 보기<ArrowRight className="w-3.5 h-3.5" /></button>}
      </header>
      {skel ? <div className="mh-srow" aria-hidden="true">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="mh-vt sk" />)}</div>
        : total === 0 ? <p className="mh-sempty">{fail ? '목록을 불러오지 못했어요' : '첫 CF를 만들면 여기에 모여요 · 누르면 듣고 완성하고 내려받을 수 있어요'}</p>
        : (
          <div className="mh-srow">
            {items.map((t) => (
              <button key={t.id} type="button" className={`mh-vt ${t.state === 'saved' ? t.stage : t.state === 'failed' ? 'failed' : 'live'}`} onClick={() => onOpen(t.id)}>
                <span className="mh-vtop"><Clapperboard className="mh-vic w-4 h-4" /><b>{VIDEO_TILE_STATE(t)}</b><time>{t.date}</time></span>
                <span className="mh-vtt">{t.title}</span>
                <small>{t.goods ? '상품만 나오는 CF' : '모델이 말하는 CF'}</small>
              </button>
            ))}
          </div>
        )}
    </section>
  );
}

/** 만든 인앱 카드 = 최근 여섯 줄 고정 · 상태 = inappChipStatus 결과(켜짐 · 초안 · 멈춤 · 보관함) */
export type InAppMineStatus = 'on' | 'draft' | 'paused' | 'archived';
export const INAPP_STATUS_LABEL: Record<InAppMineStatus, string> = { on: '켜짐', draft: '초안', paused: '멈춤', archived: '보관함' };
export type InAppMineRow = { id: string; type: string; date: string; title: string; cover: string | null; impressions: number | null; ctr: number | null; status: InAppMineStatus };
export function HubInAppMineCard({ phase, hasData, total, counts, items, onOpen, onEmpty, onReload }: {
  phase: MinePhase; hasData: boolean; total: number; counts: Partial<Record<InAppMineStatus, number>>; items: InAppMineRow[];
  onOpen: () => void; onEmpty: () => void; onReload: () => void;
}) {
  return (
    <MineCard phase={phase} hasData={hasData} total={total} title="만든 인앱" desc="초안은 이어서 만들기 · 켜진 메시지는 성과 보기" emptyDesc="첫 인앱을 만들면 여기에 모여요"
      chips={(
        <>
          <span className="mh-chip dark">만든 인앱 {total.toLocaleString()}</span>
          {(['on', 'draft', 'paused'] as const).map((k) => (counts[k] ? <span key={k} className="mh-chip light">{INAPP_STATUS_LABEL[k]} {counts[k]!.toLocaleString()}</span> : null))}
        </>
      )}
      onOpen={onOpen} onEmpty={onEmpty} onReload={onReload}
      empty={<MineEmpty shape="list" title="아직 만든 인앱이 없어요" sub="첫 인앱은 템플릿으로 시작해 보세요" />}>
      <div className="mh-box" aria-hidden="true">
        <div className="mh-boxh"><i />최근 만든 순<em>표시 · 클릭률</em></div>
        <div>
          {items.slice(0, 6).map((e) => (
            <div key={e.id} className="mh-irw">
              <span className="mh-th" style={e.cover ? { backgroundImage: bgUrl(e.cover) } : undefined} />
              <div className="mh-tx">
                <div className="mh-l1"><b>{e.type}</b><span>· {e.date}</span></div>
                <div className="mh-l2">{e.title || '(제목 없음)'}</div>
                <div className="mh-l3">
                  {e.impressions !== null
                    ? <><span>표시 <b>{e.impressions.toLocaleString()}</b></span>{e.ctr !== null && <span>클릭률 <b>{e.ctr.toFixed(1)}%</b></span>}</>
                    : <span>편집 중 · 발행 전 과금 없음</span>}
                </div>
              </div>
              <span className={`mh-stt ${e.status}`}>{INAPP_STATUS_LABEL[e.status]}</span>
            </div>
          ))}
        </div>
      </div>
    </MineCard>
  );
}
