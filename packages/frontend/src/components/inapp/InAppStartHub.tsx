/**
 * ★ 1208 C181 인앱 첫 화면 입구(설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md §2-5 ~ §2-8)
 * 카드 둘(템플릿으로 시작 · 만든 인앱 · 만든 인앱은 고정) · 유형 창 · 마법사(빈칸만 묻기 · 개수 펼침) · 만든 인앱 창(다섯 장씩).
 * 마법사 = 저장 · 과금 0 · 끝 = onStart(띄울 곳, seedOf(…)) → 페이지가 지금 편집기로 넘긴다(저장 · 게시 · 과금 = 지금 흐름 그대로).
 * 웹 표시가 막힌 회사가 웹 유형으로 만들기 = 유형 창을 닫고 onWebBlocked(페이지의 지금 안내 창 · 두 창 겹침 0).
 * 창 층 = 유형 창 → 마법사(유형 창 after) → 고르기 창(마법사 after · 화면 위에 그려짐 = isTopDialog 맨 위) · 만든 인앱 창 위 미리보기 = 페이지가 뒤에 그림.
 */
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Link2, ShoppingBag } from 'lucide-react';
import HubModal from '../make/hub/HubModal';
import { HubInAppTemplateCard, HubInAppMineCard, INAPP_STATUS_LABEL, bgUrl, type InAppMineRow, type InAppMineStatus, type MinePhase } from '../make/hub/HubCards';
import { MinePagerModal, fmtDate } from '../make/HomeParts';
import AssetLibraryPickerModal from '../assets/AssetLibraryPickerModal';
import MallProductPickerModal, { type PickedMallProduct } from '../dm/MallProductPickerModal';
import { useToast } from '../ToastProvider';
import InAppDmLinkPicker from './InAppDmLinkPicker';
import InAppShot, { type InAppShotFill } from './InAppShot';
import { FIELD_MAX } from './PosterEditor';
import { LAYOUT_INFO, layoutKeyOf } from './inappSlides';
import {
  INAPP_TYPES, INAPP_GROUPS, inappTypeOf, inappChannelTag, inappWhenList, emptyAnswers, inappSlotCount, inappAnswerMissing,
  inappEndOf, seedOf, inappChipStatus, type InAppAnswers, type InAppChannel, type InAppGroupKey, type InAppQuestion, type InAppTypeKey,
} from './inappTypes';

/** 첫 화면 목록 한 줄(GET /api/cdp/inapp 원본 행 중 이 화면이 읽는 칸) */
export type InAppHubMsg = {
  id: string; title: string; status: string; channel?: 'web' | 'app';
  publish_charged?: boolean; image_url?: string | null; poster_slides?: any[] | null; content_blocks?: any[] | null;
  stats?: { impressions: number; ctr: number }; created_at?: string | null;
};

/** 입구 카드 휴대폰에 차례로 뜨는 유형(목업 순서) */
const HERO: InAppTypeKey[] = ['slides', 'event', 'link', 'posters', 'fab', 'picks', 'cart'];
const CH_LABEL: Record<InAppChannel, string> = { web: '웹 자사몰', app: '모바일 앱' };
/** 건너뛸 수 있는 질문(비면 편집 화면에서 채움 · §2-7 표) */
const SKIPPABLE: ReadonlySet<InAppQuestion> = new Set(['photos', 'posters', 'photos1', 'link', 'link1', 'benefit']);
type Step = InAppQuestion | 'done';
/** id = 마법사 회차(사진 올리기 답은 연 회차에만 들어감 · Codex 코드 1R #1) */
type Wizard = { id: number; k: InAppTypeKey; ch: InAppChannel; step: number; a: InAppAnswers };
type MineFilter = 'all' | InAppMineStatus;
const MINE_SORTS = [{ value: 'recent', label: '최근 만든 순' }, { value: 'ctr', label: '클릭률 높은 순' }];

/** 앱은 띄우는 때를 묻지 않음(편집기가 앱 = 실행 시로 고정) · 끝 = 요약 */
const stepsOf = (k: InAppTypeKey, ch: InAppChannel): Step[] => [...inappTypeOf(k).q.filter((q) => !(ch === 'app' && (q === 'when' || q === 'when2'))), 'done'];
const typesFor = (g: 'all' | InAppGroupKey, ch: InAppChannel) => INAPP_TYPES.filter((t) => (g === 'all' || t.g === g) && t.channels.includes(ch));
const won = (v: number) => `${Math.round(v).toLocaleString()}원`;
const priceOf = (p: PickedMallProduct) => won(p.salePrice > 0 && p.salePrice < p.price ? p.salePrice : p.price);
/** 표지 = 메시지 그림 · 없으면 첫 장 그림 */
const coverOf = (m: InAppHubMsg): string | null => {
  const media = (m.content_blocks || []).find((b: any) => b?.type === 'media' && b?.url);
  return m.image_url || media?.url || m.poster_slides?.[0]?.image_url || null;
};
const shapeOf = (m: InAppHubMsg) => LAYOUT_INFO[layoutKeyOf(m as Record<string, any>)]?.name || '인앱';
const statsText = (m: InAppHubMsg) => `표시 ${(m.stats?.impressions ?? 0).toLocaleString()} · 클릭률 ${((m.stats?.ctr ?? 0) * 100).toFixed(1)}%`;

export default function InAppStartHub<M extends InAppHubMsg>({ phase, messages, webBlocked, uploadImage, onReload, onWebBlocked, onStart, onPreview, onContinue, onStats }: {
  phase: MinePhase; messages: M[]; webBlocked: boolean;
  /** 사진 올리기(주소 · 실패 = null · 알림은 페이지 함수가 띄움) */
  uploadImage: (file: File) => Promise<string | null>;
  onReload: () => void; onWebBlocked: () => void;
  onStart: (ch: InAppChannel, seed: Record<string, any>) => void;
  onPreview: (m: M) => void; onContinue: (m: M) => void; onStats: (m: M) => void;
}) {
  const toast = useToast();
  const uid = useId();
  // 유형 창
  const [typeOpen, setTypeOpen] = useState(false);
  const [sel, setSel] = useState<InAppTypeKey>('slides');
  const [ch, setCh] = useState<InAppChannel>('web');
  const [group, setGroup] = useState<'all' | InAppGroupKey>('all');
  // 마법사 · 고르기 창
  const [wz, setWz] = useState<Wizard | null>(null);
  const [assetFor, setAssetFor] = useState<number | null>(null);
  const [mallFor, setMallFor] = useState<number | 'products' | null>(null);
  const [dmFor, setDmFor] = useState<number | null>(null);
  const [uploading, setUploading] = useState<{ id: number; i: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const upFor = useRef<number | null>(null);
  const wzSeq = useRef(0);
  // 만든 인앱 창
  const [mineOpen, setMineOpen] = useState(false);
  const [mineFilter, setMineFilter] = useState<MineFilter>('all');
  const [mineQ, setMineQ] = useState('');
  const [mineSort, setMineSort] = useState('recent');

  const counts = useMemo(() => {
    const c: Record<InAppMineStatus, number> = { on: 0, draft: 0, paused: 0, archived: 0 };
    messages.forEach((m) => { c[inappChipStatus(m)] += 1; });
    return c;
  }, [messages]);
  const rows = useMemo<InAppMineRow[]>(() => messages.slice(0, 6).map((m) => {
    const status = inappChipStatus(m);
    return {
      id: m.id, type: shapeOf(m), date: fmtDate(m.created_at), title: m.title, cover: coverOf(m), status,
      impressions: status === 'draft' ? null : (m.stats?.impressions ?? 0),
      ctr: status === 'draft' ? null : (m.stats?.ctr ?? 0) * 100,
    };
  }), [messages]);
  const mineRows = useMemo(() => {
    const k = mineQ.trim().toLowerCase();
    const list = messages.filter((m) => (mineFilter === 'all' || inappChipStatus(m) === mineFilter) && (!k || (m.title || '').toLowerCase().includes(k)));
    return mineSort === 'ctr' ? [...list].sort((x, y) => (y.stats?.ctr || 0) - (x.stats?.ctr || 0)) : list;
  }, [messages, mineFilter, mineQ, mineSort]);

  /** 묶음 · 띄울 곳을 바꾸면 = 빈 묶음은 전체로 · 고른 유형이 안 보이면 첫 유형 */
  const view = (g: 'all' | InAppGroupKey, c: InAppChannel, k: InAppTypeKey = sel) => {
    const gg = typesFor(g, c).length ? g : 'all';
    const list = typesFor(gg, c);
    setGroup(gg); setCh(c);
    setSel(list.some((t) => t.k === k) ? k : list[0].k);
  };
  const openTypes = (k?: string) => {
    const want = INAPP_TYPES.find((t) => t.k === k)?.k ?? 'slides';
    view('all', inappTypeOf(want).channels.includes(ch) ? ch : 'web', want);
    setTypeOpen(true);
  };
  const cur = inappTypeOf(sel);
  const make = () => {
    if (!cur.channels.includes(ch)) return;
    if (ch === 'web' && webBlocked) { setTypeOpen(false); onWebBlocked(); return; }
    setWz({ id: ++wzSeq.current, k: sel, ch, step: 0, a: emptyAnswers(sel) });
  };

  // ── 마법사 ──
  const setA = (patch: Partial<InAppAnswers>) => setWz((w) => (w ? { ...w, a: { ...w.a, ...patch } } : w));
  /** id = 그 회차에만 씀(닫았다 새로 연 마법사에 옛 올리기 답이 들어가지 않게) */
  const setAt = (key: 'photos' | 'copy' | 'links', i: number, v: string, id?: number) => setWz((w) => {
    if (!w || (id !== undefined && w.id !== id)) return w;
    const arr = [...w.a[key]];
    arr[i] = v;
    return { ...w, a: { ...w.a, [key]: arr } };
  });
  const go = (d: number) => setWz((w) => (w ? { ...w, step: Math.max(0, Math.min(stepsOf(w.k, w.ch).length - 1, w.step + d)) } : w));
  const finish = () => {
    if (!wz) return;
    const seed = seedOf(wz.k, wz.a, wz.ch);
    const c = wz.ch;
    setWz(null); setTypeOpen(false);
    onStart(c, seed);
  };
  const upload = (i: number) => { upFor.current = i; fileRef.current?.click(); };

  const wizard = (() => {
    if (!wz) return null;
    const t = inappTypeOf(wz.k);
    const steps = stepsOf(wz.k, wz.ch);
    const q = steps[Math.min(wz.step, steps.length - 1)];
    const a = wz.a;
    const n = inappSlotCount(wz.k, a);
    const unit = t.cnt?.unit ?? '장';
    const noun = wz.k === 'posters' ? '포스터' : wz.k === 'picks' ? '상품' : '이벤트';
    const end = inappEndOf(a.endLocal);
    const missing = q !== 'done' && inappAnswerMissing(wz.k, q, a);
    const photo = (i: number) => (a.photos[i] || '').trim();
    /** 이 회차에서 사진을 올리는 중(끝날 때까지 다음 · 편집 화면 열기 잠김 = 넘긴 시작 상태에 사진이 빠지지 않게) */
    const upAt = uploading && uploading.id === wz.id ? uploading.i : null;
    const fill: InAppShotFill = {
      photos: a.photos, titles: a.copy, benefit: a.benefit, deadline: end.deadline, endIso: end.iso || null,
      line: a.line, lineSub: a.lineSub, btn: a.linkLabel, blankPhotos: true,
      products: a.products.map((p) => ({ name: p.name, image: p.imageUrl || '', price: priceOf(p) })),
    };
    const asks: Record<Step, [string, string]> = {
      count: [t.cnt?.ask ?? '', `${t.cnt?.min ?? 1} ~ ${t.cnt?.max ?? 1}${unit} · 고른 수만큼 다음 질문이 펼쳐져요`],
      photos: [`${noun}마다 넣을 사진을 골라 주세요`, '올리거나 라이브러리에서 고르세요 · 비워 두면 편집 화면에서 넣어요(게시 전에 꼭 넣어야 해요)'],
      posters: ['띄울 포스터를 골라 주세요', '이미지 스튜디오에서 만든 포스터는 라이브러리에 있어요 · 비워 두면 편집 화면에서 넣어요(게시 전에 꼭 넣어야 해요)'],
      photos1: ['함께 보일 사진이 있나요?', '없으면 건너뛰세요 · 사진 없이도 완성돼요'],
      copy: wz.k === 'posters'
        ? ['포스터마다 이름 한 줄을 적어 주세요', '목록과 화면 읽기에 쓰는 이름이에요 · 그림 속 글은 그대로예요']
        : [`${noun}마다 제목 한 줄을 적어 주세요`, '사진 위에 크게 보여요'],
      link: [wz.k === 'fab' ? '버튼을 누르면 어디로 갈까요?' : `${noun}를 누르면 어디로 갈까요?`, '주소를 적거나 자사몰 상품 · 내 DM 에서 고르세요 · 비워 두면 편집 화면에서 정해요'],
      link1: ['버튼을 누르면 어디로 갈까요?', '주소를 적거나 자사몰 상품 · 내 DM 에서 고르세요 · 비워 두면 편집 화면에서 정해요'],
      benefit: [
        wz.k === 'cart' ? '장바구니 고객에게 줄 혜택이 있나요?' : wz.k === 'welcome' ? '인사와 함께 줄 혜택이 있나요?' : '어떤 혜택인가요?',
        '고객에게 보일 혜택을 그대로 적어 주세요 · 비워 두면 편집 화면에서 채워요(게시 전에 꼭 채워야 해요)',
      ],
      line: ['어떤 안내를 띄울까요?', '한 줄 안내와 덧붙일 말을 적어 주세요'],
      line2: ['버튼에 무엇을 적을까요?', '버튼 글은 짧게 · 설명은 목록에서 알아보는 글이에요'],
      products: [`추천할 상품 ${n}개를 골라 주세요`, '연동한 자사몰 상품에서 고르면 이름 · 그림 · 가격 · 주소가 채워져요'],
      when: ['언제 띄울까요?', '고객이 이때 이 메시지를 봐요'],
      when2: ['언제 붙잡을까요?', '장바구니를 볼 때나 나가려 할 때 띄워요'],
      done: ['다 됐어요 · 편집 화면에서 마무리해요', '편집 화면에서 미리보기를 보고 저장 · 게시해요'],
    };
    const whenLabel = inappWhenList(t.q.includes('when2') ? 'when2' : 'when').find((w) => w.k === a.when)?.label ?? '';
    const summary: Array<[string, string]> = [
      ['유형', t.name],
      ['띄울 곳', CH_LABEL[wz.ch]],
      ...(t.cnt ? [['개수', `${n}${unit}`] as [string, string]] : []),
      ...(t.q.some((x) => x === 'photos' || x === 'posters' || x === 'photos1')
        ? [['사진', `${Array.from({ length: t.q.includes('photos1') ? 1 : n }, (_, i) => photo(i)).filter(Boolean).length}장 넣음`] as [string, string]] : []),
      ...(t.q.includes('benefit') ? [['혜택', a.benefit.trim() || '비워 둠 · 편집 화면에서 채워요'] as [string, string]] : []),
      ...(wz.k === 'event' ? [['끝나는 때', end.deadline ?? '정하지 않음'] as [string, string]] : []),
      ...(t.q.includes('products') ? [['상품', `${Math.min(a.products.length, n)}개`] as [string, string]] : []),
      ...(t.q.some((x) => x === 'when' || x === 'when2') ? [['띄우는 때', wz.ch === 'app' ? '앱 실행 시' : whenLabel] as [string, string]] : []),
    ];

    const slotPhotos = (count: number, wide: boolean) => (
      <div className="mh-slots">
        {Array.from({ length: count }, (_, i) => {
          const u = photo(i);
          return (
            <div key={i} className="mh-slot">
              <div className={`mh-sim${wide ? ' wide' : ''}`} style={u ? { backgroundImage: bgUrl(u) } : undefined}>
                {count > 1 && <span className="mh-no">{i + 1}</span>}
                {!u && (upAt === i ? '올리는 중' : '사진 없음')}
              </div>
              <div className="mh-sbt">
                <button type="button" disabled={upAt !== null} onClick={() => upload(i)}>올리기</button>
                <button type="button" disabled={upAt !== null} onClick={() => setAssetFor(i)}>라이브러리</button>
                {u && <button type="button" onClick={() => setAt('photos', i, '')}>빼기</button>}
              </div>
            </div>
          );
        })}
      </div>
    );
    const linkRow = (i: number, label: string) => (
      <div key={i} className="mh-fld">
        <label htmlFor={`${uid}-l${i}`}>{label}</label>
        <div className="mh-row">
          <input id={`${uid}-l${i}`} style={{ flex: '1 1 220px' }} value={a.links[i] || ''} onChange={(e) => setAt('links', i, e.target.value)} placeholder="https://" inputMode="url" />
          <button type="button" className="mh-btn ghost" onClick={() => setMallFor(i)}><ShoppingBag className="w-4 h-4" />자사몰 상품</button>
          <button type="button" className="mh-btn ghost" onClick={() => setDmFor(i)}><Link2 className="w-4 h-4" />내 DM</button>
        </div>
      </div>
    );

    let body: ReactNode = null;
    switch (q) {
      case 'count': {
        const c = t.cnt!;
        body = (
          <>
            <div className="mh-opts num" role="group" aria-label="개수">
              {Array.from({ length: c.max - c.min + 1 }, (_, i) => c.min + i).map((v) => (
                <button key={v} type="button" className={`mh-opt2${n === v ? ' on' : ''}`} aria-pressed={n === v} onClick={() => setA({ count: v })}>{v}</button>
              ))}
            </div>
            <div className="mh-fan2" aria-hidden="true">
              {Array.from({ length: c.max }, (_, i) => (
                <div key={i} className={`mh-fc${i < n ? ' on' : ''}`} style={i < n && photo(i) ? { backgroundImage: bgUrl(photo(i)) } : undefined}><span>{i + 1}</span></div>
              ))}
            </div>
          </>
        );
        break;
      }
      case 'photos': case 'posters': body = slotPhotos(n, false); break;
      case 'photos1': body = slotPhotos(1, true); break;
      case 'copy':
        body = (
          <div className="mh-slots">
            {Array.from({ length: n }, (_, i) => (
              <div key={i} className="mh-slot">
                <div className="mh-sim" style={photo(i) ? { backgroundImage: bgUrl(photo(i)) } : undefined}><span className="mh-no">{i + 1}</span>{!photo(i) && '사진 없음'}</div>
                <input value={a.copy[i] || ''} onChange={(e) => setAt('copy', i, e.target.value)} maxLength={FIELD_MAX.title}
                  placeholder={wz.k === 'posters' ? '예) 겨울 신메뉴 포스터' : '예) 겨울 한정 신메뉴'} aria-label={`${i + 1}번 ${noun} ${wz.k === 'posters' ? '이름' : '제목'}`} />
              </div>
            ))}
          </div>
        );
        break;
      case 'link': body = <>{Array.from({ length: n }, (_, i) => linkRow(i, n > 1 ? `${i + 1}번 ${noun} 이동 주소` : '이동할 주소'))}</>; break;
      case 'link1':
        body = (
          <>
            {linkRow(0, '이동할 주소')}
            <div className="mh-fld">
              <label htmlFor={`${uid}-bl`}>버튼 글</label>
              <input id={`${uid}-bl`} value={a.linkLabel} onChange={(e) => setA({ linkLabel: e.target.value })} maxLength={FIELD_MAX.cta} placeholder="자세히 보기" />
            </div>
          </>
        );
        break;
      case 'benefit':
        body = (
          <>
            <div className="mh-fld">
              <label htmlFor={`${uid}-b`}>혜택 한 줄</label>
              <input id={`${uid}-b`} value={a.benefit} onChange={(e) => setA({ benefit: e.target.value })} maxLength={FIELD_MAX.title}
                placeholder={wz.k === 'cart' ? '예) 지금 주문하면 무료배송' : '예) 첫 주문 3,000원 쿠폰'} />
            </div>
            {wz.k === 'event' && (
              <div className="mh-fld">
                <label htmlFor={`${uid}-e`}>끝나는 때(선택)</label>
                <input id={`${uid}-e`} type="datetime-local" value={a.endLocal} onChange={(e) => setA({ endLocal: e.target.value })} />
                <span className="text-[12px] text-slate-500">{end.deadline ? `메시지에 「${end.deadline}까지」로 보여요${wz.ch === 'web' ? ' · 남은 시간이 함께 줄어요' : ''}` : '정하지 않으면 혜택만 보여요'}</span>
              </div>
            )}
          </>
        );
        break;
      case 'line': case 'line2':
        body = (
          <div className="mh-row2">
            <div className="mh-fld">
              <label htmlFor={`${uid}-n1`}>{q === 'line' ? '안내 한 줄' : '버튼 글'}</label>
              <input id={`${uid}-n1`} value={a.line} onChange={(e) => setA({ line: e.target.value })} maxLength={q === 'line' ? FIELD_MAX.title : FIELD_MAX.cta}
                placeholder={q === 'line' ? '예) 오늘 주문은 무료배송이에요' : '예) 쿠폰 받기'} />
            </div>
            <div className="mh-fld">
              <label htmlFor={`${uid}-n2`}>{q === 'line' ? '덧붙일 말' : '설명 한 줄'}</label>
              <input id={`${uid}-n2`} value={a.lineSub} onChange={(e) => setA({ lineSub: e.target.value })} maxLength={FIELD_MAX.body}
                placeholder={q === 'line' ? '예) 3만 원 이상 주문하면 배송비가 없어요' : '예) 신규 회원 쿠폰 입구'} />
            </div>
          </div>
        );
        break;
      case 'products':
        body = (
          <>
            <div className="mh-opts">
              <button type="button" className="mh-btn ink" onClick={() => setMallFor('products')}><ShoppingBag className="w-4 h-4" />자사몰 상품 고르기</button>
              <span className="self-center text-[13px] text-slate-500">{`${n}개 중 ${Math.min(a.products.length, n)}개 골랐어요`}</span>
            </div>
            {a.products.length > 0 && (
              <div className="mh-slots">
                {a.products.slice(0, n).map((p, i) => (
                  <div key={`${p.provider}-${p.code}-${i}`} className="mh-slot">
                    <div className="mh-sim" style={p.imageUrl ? { backgroundImage: bgUrl(p.imageUrl) } : undefined}><span className="mh-no">{i + 1}</span></div>
                    <div className="px-2.5 py-2 min-w-0">
                      <b className="block text-[12.5px] font-bold truncate">{p.name}</b>
                      <span className="text-[12px] text-slate-500 tabular-nums">{priceOf(p)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        );
        break;
      case 'when': case 'when2':
        body = (
          <div className="mh-opts" role="group" aria-label="띄우는 때">
            {inappWhenList(q).map((w) => (
              <button key={w.k} type="button" className={`mh-opt2${a.when === w.k ? ' on' : ''}`} aria-pressed={a.when === w.k} onClick={() => setA({ when: w.k })}>{w.label}</button>
            ))}
          </div>
        );
        break;
      case 'done':
        body = <div className="mh-done"><ul>{summary.map(([k, v]) => <li key={k}><b>{k}</b><span>{v}</span></li>)}</ul></div>;
        break;
    }

    return (
      <HubModal open onClose={() => setWz(null)} tone="inapp" title={`${t.name} 만들기`} desc={`${CH_LABEL[wz.ch]} · 몇 가지만 답하면 우리 회사 인앱으로 채워 드려요`}
        after={(
          <>
            <AssetLibraryPickerModal open={assetFor !== null} onClose={() => setAssetFor(null)}
              onPick={(asset) => { if (assetFor !== null) setAt('photos', assetFor, asset.url); setAssetFor(null); }} />
            <MallProductPickerModal open={mallFor !== null} onClose={() => setMallFor(null)} max={mallFor === 'products' ? n : 1}
              onPick={(ps) => {
                if (mallFor === 'products') setA({ products: ps.slice(0, n) });
                else if (mallFor !== null) {
                  const u = ps.find((p) => p.productUrl)?.productUrl;
                  if (u) setAt('links', mallFor, u);
                  else toast.error('이 상품은 주소가 없어요 · 주소를 직접 적어 주세요');
                }
                setMallFor(null);
              }} />
            <InAppDmLinkPicker open={dmFor !== null} onClose={() => setDmFor(null)} onPick={(url) => { if (dmFor !== null) setAt('links', dmFor, url); }} />
          </>
        )}>
        <div className="mh-wz">
          <div className="mh-wl">
            <div className="mh-steps" aria-hidden="true">
              {steps.map((s, i) => <i key={s} className={i < wz.step ? 'done' : i === wz.step ? 'cur' : ''} />)}
            </div>
            <div className="mh-qwrap">
              <div key={q} className="mh-q">
                <div className="mh-qn">{q === 'done' ? '마지막' : `질문 ${wz.step + 1} / ${steps.length - 1}`}</div>
                <h3>{asks[q][0]}</h3>
                <p className="mh-qh">{asks[q][1]}</p>
                {body}
              </div>
              <input ref={fileRef} type="file" accept="image/*" hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  const i = upFor.current;
                  const id = wz.id;
                  e.currentTarget.value = '';
                  if (!f || i === null) return;
                  setUploading({ id, i });
                  try { const u = await uploadImage(f); if (u) setAt('photos', i, u, id); } finally { setUploading((x) => (x && x.id === id ? null : x)); }
                }} />
            </div>
            <div className="mh-wf">
              <button type="button" className="mh-btn ghost" disabled={wz.step === 0} onClick={() => go(-1)}><ArrowLeft className="w-4 h-4" />이전</button>
              <span className="mh-sp">{upAt !== null ? '사진을 올리는 중이에요' : q !== 'done' && missing ? '이 질문은 채워야 다음으로 가요' : q !== 'done' && SKIPPABLE.has(q) ? '건너뛰면 빈칸으로 두고 편집 화면에서 채워요' : ''}</span>
              {q === 'done'
                ? <button type="button" className="mh-btn ink" disabled={upAt !== null} onClick={finish}>편집 화면 열기<ArrowRight className="w-4 h-4" /></button>
                : <button type="button" className="mh-btn ink" disabled={missing || upAt !== null} onClick={() => go(1)}>다음<ArrowRight className="w-4 h-4" /></button>}
            </div>
          </div>
          <div className="mh-pv">
            <div className="mh-pphone"><div className="mh-in2"><InAppShot k={wz.k} ch={wz.ch} n={n} fill={fill} instant /></div></div>
            <p className="mh-hint">줄무늬 칸 = 아직 비어 있는 사진 · 비어 있는 글은 예시로 보여요</p>
          </div>
        </div>
      </HubModal>
    );
  })();

  const visible = typesFor(group, ch);
  return (
    <>
      <section className="mh mh-inapp mh-hub mh-two">
        <HubInAppTemplateCard
          types={HERO.map((k) => { const t = inappTypeOf(k); return { k, name: t.name, tag: t.tags[0]?.[1] ?? '' }; })}
          total={INAPP_TYPES.length}
          shot={(k) => <InAppShot k={k as InAppTypeKey} slideMs={1500} />}
          onOpen={openTypes}
        />
        <HubInAppMineCard phase={phase} hasData={messages.length > 0} total={messages.length} counts={counts} items={rows}
          onOpen={() => setMineOpen(true)} onEmpty={() => openTypes()} onReload={onReload} />
      </section>

      <HubModal open={typeOpen} onClose={() => setTypeOpen(false)} tone="inapp" title="템플릿으로 시작"
        desc="유형을 고르면 몇 가지만 묻고 우리 회사 인앱으로 채워 드려요"
        toolbar={(
          <>
            <div className="mh-seg" role="group" aria-label="유형 묶음">
              {INAPP_GROUPS.map(([g, label]) => {
                const c = typesFor(g, ch).length;
                return (
                  <button key={g} type="button" className={group === g ? 'on' : ''} aria-pressed={group === g} disabled={c === 0} onClick={() => view(g, ch)}>
                    {label}<em>{c}</em>
                  </button>
                );
              })}
            </div>
            <select className="mh-sel ml-auto" value={ch} onChange={(e) => view(group, e.target.value as InAppChannel)} aria-label="띄울 곳">
              <option value="web">웹 자사몰</option>
              <option value="app">모바일 앱</option>
            </select>
          </>
        )}
        after={wizard}>
        <div className="mh-tbody">
          <div className="mh-tl">
            <div className="mh-tgrid">
              {visible.map((t, i) => (
                <button key={t.k} type="button" className={`mh-tc${sel === t.k ? ' on' : ''}`} style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }} aria-pressed={sel === t.k} onClick={() => setSel(t.k)}>
                  <div className="mh-fr"><div className="mh-mini"><InAppShot k={t.k} ch={ch} n={t.cnt?.def ?? 3} slideMs={2000} /></div></div>
                  <div className="mh-in">
                    <b className="mh-tn">{t.name}</b>
                    <div className="mh-sm">{t.sum}</div>
                    <div className="mh-tg">{t.tags.map(([c, s]) => <span key={s} className={c}>{s}</span>)}<span>{inappChannelTag(t)}</span></div>
                  </div>
                </button>
              ))}
            </div>
            <div className="mh-tfoot">
              <div className="mh-meta2"><b>{cur.name}</b><p>{cur.sum}</p></div>
              <button type="button" className="mh-btn ink" disabled={!cur.channels.includes(ch)} onClick={make}>이 유형으로 만들기<ArrowRight className="w-4 h-4" /></button>
            </div>
          </div>
          <div className="mh-pv">
            <div className="mh-pphone"><div className="mh-in2"><InAppShot key={`${sel}-${ch}`} k={sel} ch={ch} n={cur.cnt?.def ?? 3} /></div></div>
            <p className="mh-hint">예시 브랜드예요 · 만들 때 우리 회사 사진과 글로 바뀌어요</p>
          </div>
        </div>
      </HubModal>

      <MinePagerModal<MineFilter, M>
        open={mineOpen} onClose={() => setMineOpen(false)} tone="inapp" title="만든 인앱"
        desc="카드를 누르면 미리보기 · 초안은 이어서 만들기 · 켜진 메시지는 성과 보기"
        filters={[{ key: 'all', label: '전체', count: messages.length }, ...(['on', 'draft', 'paused', 'archived'] as const).map((k) => ({ key: k as MineFilter, label: INAPP_STATUS_LABEL[k], count: counts[k] }))]}
        filter={mineFilter} onFilter={setMineFilter}
        query={mineQ} onQuery={setMineQ} queryPlaceholder="제목으로 찾기"
        sort={mineSort} onSort={setMineSort} sortOptions={MINE_SORTS}
        rows={mineRows} rowKey={(m) => m.id}
        renderRow={(m) => {
          const st = inappChipStatus(m);
          const act = st === 'draft' || st === 'paused' ? { label: '이어서 만들기', run: () => { setMineOpen(false); onContinue(m); } }
            : st === 'on' ? { label: '성과 보기', run: () => { setMineOpen(false); onStats(m); } } : null;
          return <InAppChip m={m} onOpen={() => onPreview(m)} action={act} />;
        }}
        emptyText={messages.length ? '조건에 맞는 인앱이 없어요' : '아직 만든 인앱이 없어요'} />
    </>
  );
}

/** 만든 인앱 창 카드 = 표지 · 상태 · 「모양 이름 · 날짜」 · 제목 · 성과(발행 전) · 아래 따로 단추 하나(보관함 = 없음) */
function InAppChip({ m, onOpen, action }: { m: InAppHubMsg; onOpen: () => void; action: { label: string; run: () => void } | null }) {
  const st = inappChipStatus(m);
  const cover = coverOf(m);
  const title = m.title || '(제목 없음)';
  return (
    <div className="relative rounded-2xl border border-slate-200 bg-white overflow-hidden w-full flex flex-col transition-[transform,box-shadow] duration-200 hover:-translate-y-[3px] hover:shadow-[0_18px_34px_-20px_rgba(15,23,42,0.45)]">
      <button type="button" onClick={onOpen} className="block w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-300" aria-label={`${title} 미리보기`}>
        <div className="relative aspect-[9/13] bg-slate-100 overflow-hidden">
          {cover ? <img src={cover} alt="" className="w-full h-full object-cover object-top" loading="lazy" /> : (
            <div className="absolute inset-0 bg-gradient-to-br from-rose-50 to-white" aria-hidden="true">
              <span className="absolute left-4 h-[9px] w-[60%] rounded-[5px] bg-rose-700/10" style={{ top: '32%' }} />
              <span className="absolute left-4 right-4 h-[9px] rounded-[5px] bg-rose-700/10" style={{ top: '45%' }} />
              <span className="absolute left-4 h-[9px] w-[72%] rounded-[5px] bg-rose-700/10" style={{ top: '58%' }} />
            </div>
          )}
          <span className={`mh-stt ${st} absolute left-2.5 top-2.5`}>{INAPP_STATUS_LABEL[st]}</span>
        </div>
        <div className="px-3 pt-3">
          <span className="block text-[12px] text-slate-500 truncate">{[shapeOf(m), fmtDate(m.created_at)].filter(Boolean).join(' · ')}</span>
          <b className="block text-[14px] font-bold text-slate-900 leading-[1.35] line-clamp-2 min-h-[38px] break-keep mt-0.5">{title}</b>
          <span className="block text-[12px] text-slate-500 mt-1 truncate tabular-nums">{st === 'draft' ? '발행 전' : statsText(m)}</span>
        </div>
      </button>
      <div className="mt-auto px-3 pt-2.5 pb-3">
        {action
          ? <button type="button" onClick={action.run} className={`h-[34px] w-full px-3 rounded-[10px] text-[12.5px] font-bold inline-flex items-center justify-center whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-slate-300 ${st === 'on' ? 'bg-slate-900 text-white hover:bg-slate-800' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300'}`}>{action.label}</button>
          : <span className="block h-[34px]" />}
      </div>
    </div>
  );
}
