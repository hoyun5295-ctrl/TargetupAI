/**
 * TemplatePicker — 이미지 스튜디오 템플릿 고르기 (2026-10-16 · 설계서 2026-10-16-image-studio-picker-channel §2-2)
 *
 * 스튜디오 화면(ImageStudioPage)과 DM 삽입 창(StudioInsertModal)이 같은 부품을 쓴다.
 * 옛날엔 찾는 길(트랙 → 카테고리 → 세부 칩 → 검색 → 10장 쪽)이 스튜디오 화면 안에만 있어 DM 창은 502종을 한 판에 깔았다.
 * 갤러리 상태 · 계산 · 화면은 ImageStudioPage 에서 로직 수정 없이 옮겼다.
 *
 * ⛔ 보던 쪽 유지(Harold 2026-08-11): 쪽 초기화는 카테고리 · 트랙 · 세부 · 검색어가 바뀔 때만이다.
 *   스튜디오는 이 부품을 언마운트하지 않고 hidden 감싸개로 숨긴다(감싸개에 display 클래스 금지) · 계약 테스트가 지킨다.
 * ★ 우리 업종 먼저: /templates 의 industryCategories(뷰티·의류·요식만 · 그 밖 null)를 제품 트랙 카테고리 맨 앞에 둔다.
 *   자동 진입은 창(autoOpenIndustry)에서 업종 카테고리가 하나일 때만 한다(요식 = 셋이라 카페·식당 추측 금지).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { creditText } from '../../constants/credit';
import { ShoppingBag, Sparkles, ChevronLeft, Search, X, Tag } from 'lucide-react';
import ZoneSegmented from '../zone/ZoneSegmented';
import { studioFetch } from '../../lib/studio-api';
import type { DesignUsePublic } from './StudioDesign';
// ★ 1208 C181 스튜디오 템플릿 창 첫 판 = 종류 셋 브리핑(hub 를 준 소비처만 · 설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md §2-3)
import StudioKindBrief from './StudioKindBrief';

export interface StudioTemplatePublic {
  id: string; name: string; category: string; desc: string; accent: string;
  /** ★ 2026-08-11 추천 용도 — "어떤 제품라인·행사에 쓰면 좋은가". desc가 그림이면 이쪽은 고르는 기준이다. */
  useCase?: string;
  /** ★ 2026-07-31 트랙 축 — 'product'(제품 포스터) / 'event'(행사 포스터·제품 없이 성립) / ★ 2026-11-08 C114 'discount'(할인 포스터). 서버 미제공 시 product */
  kind?: 'product' | 'event' | 'discount';
  /** ★ C114 할인 트랙만 — 혜택 꼴(가격 할인 · 하나 더 · 세트) · 제작 칸이 이 값을 따른다 */
  offer?: 'price' | 'nplus' | 'set' | null;
  /** ★ C119 할인 트랙만 — 배치(stack = 위 글 · 아래 제품 / side = 왼쪽 글 · 오른쪽 아래 제품) · 그 밖 null */
  layout?: 'stack' | 'side' | null;
  exampleUrl: string | null;
  defaultTexts: { label?: string; title?: string; subtitle?: string };
  /** 카드 목업 예시 카피(템플릿 무드별 실카피). */
  sample?: { title: string; subtitle?: string };
  /** ★ 2026-10-06 세부 카테고리(20종 이상 카테고리만 · 없으면 null) — 갤러리 걸러보기 축. */
  sub?: string | null;
}

const TPL_PAGE_SIZE = 10;

/** ★ 2026-11-08 C114 트랙 카드(가운뎃점 없는 고객 문장) · ★ 1208 C181 브리핑 설명 줄 셋 · 넣을 것(이름 · 순서 그대로 · 한 곳) */
export type StudioTrackCard = { kind: StudioTrackKind; name: string; desc: string; lines: [string, string, string]; need: string[]; icon: typeof ShoppingBag; on: string; iconOn: string };
export const TRACK_CARDS: StudioTrackCard[] = [
  { kind: 'product', name: '제품 포스터', desc: '내 상품이 주인공이에요. 제품 사진을 넣으면 원본 그대로 두고 배경과 문구를 새로 그려요.', lines: ['내 상품이 주인공이에요', '제품 사진을 넣으면 원본 그대로 두고', '배경과 문구를 새로 그려요'], need: ['제품 사진', '문구'], icon: ShoppingBag, on: 'border-violet-300 bg-violet-50', iconOn: 'text-violet-700' },
  { kind: 'event', name: '행사 포스터', desc: '멤버십 데이, 오픈, 시즌 행사 안내예요. 제품 없이 행사명과 문구만으로 완성돼요.', lines: ['멤버십 데이, 오픈, 시즌 행사 안내예요', '제품 없이', '행사명과 문구만으로 완성돼요'], need: ['행사명', '문구'], icon: Sparkles, on: 'border-fuchsia-300 bg-fuchsia-50', iconOn: 'text-fuchsia-700' },
  { kind: 'discount', name: '할인 포스터', desc: '원래 가격과 판매가, 2+1, 세트가를 정해진 자리에 크게 넣어요. 숫자만 넣으면 돼요.', lines: ['원래 가격과 판매가, 2+1, 세트가를', '정해진 자리에 크게 넣어요', '숫자만 넣으면 돼요'], need: ['상품 사진', '가격', '기간(선택)'], icon: Tag, on: 'border-rose-300 bg-rose-50', iconOn: 'text-rose-600' },
];
/** ★ 1208 C181 카드 칩 · 찾기 머리 = 트랙 짧은 이름(할인 템플릿에 「제품」이 붙던 표시 결함 고침) */
const TRACK_SHORT: Record<StudioTrackKind, string> = { product: '제품', event: '행사', discount: '할인' };
const TRACK_CHIP: Record<StudioTrackKind, string> = { product: 'bg-violet-100 text-violet-800', event: 'bg-fuchsia-100 text-fuchsia-800', discount: 'bg-rose-100 text-rose-800' };
const DEFAULT_GRID = 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4';

export type StudioTrackKind = 'product' | 'event' | 'discount';
export const ALL_STUDIO_TRACKS: readonly StudioTrackKind[] = ['product', 'event', 'discount'];
/** 템플릿 트랙(서버 미제공 = product) — 트랙을 읽는 자리는 이 함수 하나 */
export const studioTrackOf = (t: { kind?: string | null } | null | undefined): StudioTrackKind => (t?.kind === 'event' || t?.kind === 'discount' ? t.kind : 'product');

/** ★ 1208 C181 종류 예시 그림 더미 = 그 종류의 실제 예시 그림(exampleUrl 있는 것만) · 카테고리마다 하나씩 돌아가며 앞에서 · 최대 max 장(입구 카드 · 브리핑이 같이 씀) */
export function studioKindDeck(list: StudioTemplatePublic[], kind: StudioTrackKind, max = 12): string[] {
  const byCat = new Map<string, string[]>();
  for (const t of list) {
    if (studioTrackOf(t) !== kind || !t.exampleUrl) continue;
    const a = byCat.get(t.category) || [];
    a.push(t.exampleUrl);
    byCat.set(t.category, a);
  }
  const cols = [...byCat.values()];
  const out: string[] = [];
  for (let r = 0; out.length < max && cols.some((c) => r < c.length); r++) {
    for (const c of cols) if (r < c.length && out.length < max) out.push(c[r]);
  }
  return out;
}

export default function TemplatePicker({
  onPick, rootExtra, autoOpenIndustry = false, gridClassName = DEFAULT_GRID, allowedKinds = ALL_STUDIO_TRACKS, onUses, hub, onCatalog,
}: {
  onPick: (t: StudioTemplatePublic) => void;
  /** ★ 1208 C181 큰 창 모드(이미지 스튜디오만) — track null = 종류 셋 브리핑 · 있으면 그 종류 목록(카테고리 칩 · 찾기 = 그 종류 안) · 안 주면 지금 화면 그대로 */
  hub?: { track: StudioTrackKind | null; onTrack: (k: StudioTrackKind | null) => void };
  /** ★ 1208 C181 같은 목록 답을 부르는 쪽에(입구 카드 예시 그림 · 수) — 목록을 한 번만 받는다 */
  onCatalog?: (list: StudioTemplatePublic[]) => void;
  /** ★ §26-7 F 같은 목록 답의 쓰임 표(의뢰서로 만들기 · 다른 규격) — 목록을 한 번만 받는다 */
  onUses?: (uses: DesignUsePublic[]) => void;
  /** 첫 화면(카테고리 미선택 · 검색어 없음)에만 위에 붙는 것 — 스튜디오의 「내 라이브러리」 띠 */
  rootExtra?: ReactNode;
  /** 창 전용 — 업종 카테고리가 하나면 처음부터 그 카테고리 10장으로 연다 */
  autoOpenIndustry?: boolean;
  /** 격자 열 수는 화면 폭 기준이라, 좁은 창은 열을 줄여 카드를 키운다 */
  gridClassName?: string;
  /** ★ 2026-11-08 C114 K6 이 창이 고를 수 있는 트랙(한 줄 헤드라인 · 인앱 글 없는 장 = 제품 · 행사만 · 할인 = 숫자 칸이 있는 스튜디오 · DM 창) */
  allowedKinds?: readonly StudioTrackKind[];
}) {
  // 템플릿 — 카테고리 우선 탐색(카테고리 목록 → 템플릿 목록 2단)
  const [templates, setTemplates] = useState<StudioTemplatePublic[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [industryCategories, setIndustryCategories] = useState<string[] | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  // ★ 2026-07-31 트랙 축 — 제품 포스터(누끼) / 행사 포스터(멤버십데이·오픈·시즌 행사, 제품 없이 성립)
  const [trackKind, setTrackKind] = useState<StudioTrackKind>('product');
  // ★ 2026-10-06 (Harold) 세부 카테고리 칩 · 템플릿 검색 — 502종을 카테고리 한 겹으로는 못 고른다.
  //   sub = '' 이면 카테고리 전체. 검색어가 있으면 트랙 · 카테고리와 무관하게 전부에서 찾는다.
  const [subOrder, setSubOrder] = useState<Record<string, string[]>>({});
  const [sub, setSub] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let alive = true;
    studioFetch('/api/image-studio/templates').then(({ data }) => {
      if (!alive) return;
      const list: StudioTemplatePublic[] = (Array.isArray(data?.templates) ? data.templates : []).filter((t: StudioTemplatePublic) => allowedKinds.includes(studioTrackOf(t)));
      const ic: string[] | null = Array.isArray(data?.industryCategories) && data.industryCategories.length ? data.industryCategories : null;
      setTemplates(list);
      setSubOrder(data?.subOrder && typeof data.subOrder === 'object' ? data.subOrder : {});
      setIndustryCategories(ic);
      if (Array.isArray(data?.uses)) onUses?.(data.uses);
      onCatalog?.(list);
      if (autoOpenIndustry && ic && ic.length === 1 && list.some((t) => studioTrackOf(t) === 'product' && t.category === ic[0])) {
        setTrackKind('product');
        setCategory(ic[0]);
      }
      setLoaded(true);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 카테고리 카드 = 트랙별 · 카탈로그 순서. ★ 2026-10-16 제품 트랙은 우리 업종 카테고리를 표 순서로 맨 앞에(나머지는 그대로).
  const industryOn = trackKind === 'product' && !!industryCategories;
  const categories = useMemo(() => {
    const map = new Map<string, { count: number; accents: string[] }>();
    for (const t of templates) {
      if (studioTrackOf(t) !== trackKind) continue;
      const e = map.get(t.category) || { count: 0, accents: [] };
      e.count++;
      if (e.accents.length < 3) e.accents.push(t.accent);
      map.set(t.category, e);
    }
    const list = Array.from(map.entries()).map(([name, v]) => ({ name, ...v, mine: industryOn && industryCategories!.includes(name) }));
    if (!industryOn) return list;
    const rank = (n: string) => { const i = industryCategories!.indexOf(n); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
    return list.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c.name) - rank(b.c.name) || a.i - b.i).map((x) => x.c);
  }, [templates, trackKind, industryOn, industryCategories]);
  // 검색 — 공백을 지우고 대소문자를 무시해 이름 · 카테고리 · 세부 · 추천 용도 · 설명 · 예시 문구에서 찾는다.
  //   순서 = 카테고리 · 세부 이름이 맞는 것 → 템플릿 이름이 맞는 것 → 설명 · 용도 · 예시 문구만 맞는 것(같은 순위 안은 카탈로그 순서).
  const searchKey = query.replace(/\s+/g, '').toLowerCase();
  // ★ 1208 C181 큰 창 모드 = 찾기도 고른 종류 안에서(종류 목록 화면이라 다른 종류가 섞이지 않게)
  const inHubTrack = !!hub;
  const searchResults = useMemo(() => {
    if (!searchKey) return [];
    const has = (s?: string | null) => (s || '').replace(/\s+/g, '').toLowerCase().includes(searchKey);
    const rank = (t: StudioTemplatePublic) => {
      if (has(t.category) || has(t.sub)) return 0;
      if (has(t.name)) return 1;
      if (has(t.useCase) || has(t.desc) || has(t.sample?.title) || has(t.sample?.subtitle)) return 2;
      return -1;
    };
    return templates
      .filter((t) => !inHubTrack || studioTrackOf(t) === trackKind)
      .map((t) => ({ t, r: rank(t) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => a.r - b.r)
      .map((x) => x.t);
  }, [templates, searchKey, inHubTrack, trackKind]);
  // 큰 창 모드 = 카테고리 「전체」(null)가 그 종류 전부 · 지금 화면 = 카테고리를 골라야 목록
  const inCategory = useMemo(
    () => (category ? templates.filter((t) => studioTrackOf(t) === trackKind && t.category === category) : inHubTrack ? templates.filter((t) => studioTrackOf(t) === trackKind) : []),
    [templates, category, trackKind, inHubTrack],
  );
  // 세부 칩 = 서버가 준 순서 · 그 카테고리에 실제 있는 것만 · 맨 앞 「전체」.
  const subItems = useMemo(() => {
    const order = (category && subOrder[category]) || [];
    const items = order
      .map((s) => ({ id: s, label: s, count: inCategory.filter((t) => t.sub === s).length }))
      .filter((it) => it.count > 0);
    return items.length ? [{ id: '', label: '전체', count: inCategory.length }, ...items] : [];
  }, [category, subOrder, inCategory]);
  const visibleTemplates = useMemo(
    () => (searchKey ? searchResults : sub ? inCategory.filter((t) => t.sub === sub) : inCategory),
    [searchKey, searchResults, sub, inCategory],
  );

  // ★ 2026-08-11 갤러리 페이징 (Harold 지시) — 한 페이지 10개, 카드를 키워 예시가 실제로 보이게 한다.
  //   카탈로그가 249종이라 한 카테고리가 30종을 넘는다. 나열하면 카드를 줄여야 하고, 줄이면 예시를 못 본다.
  const [tplPage, setTplPage] = useState(1);
  const tplTotalPages = Math.max(1, Math.ceil(visibleTemplates.length / TPL_PAGE_SIZE));
  const pagedTemplates = useMemo(
    () => visibleTemplates.slice((tplPage - 1) * TPL_PAGE_SIZE, tplPage * TPL_PAGE_SIZE),
    [visibleTemplates, tplPage],
  );
  // ⛔ 페이지 초기화는 **카테고리·트랙을 바꿀 때만**이다(Harold 지시).
  //   템플릿을 골랐다가 돌아올 때 1페이지로 되돌리면, 3페이지에서 고른 사람은 매번 그 페이지를 다시 찾아가야 한다.
  //   부르는 쪽 단계 전환은 이 의존성에 없으므로 갤러리로 돌아와도 보던 페이지가 그대로 남는다.
  useEffect(() => { setTplPage(1); }, [category, trackKind, sub, searchKey]);
  // 카테고리 · 트랙을 바꾸면 세부는 「전체」로 — 다른 카테고리에 없는 세부가 남아 빈 목록이 뜨는 것을 막는다.
  useEffect(() => { setSub(''); }, [category, trackKind]);
  // 목록이 줄어 현재 페이지가 비면(예: 검색·데이터 갱신) 마지막 페이지로 당긴다 — 빈 화면 방지.
  useEffect(() => { if (tplPage > tplTotalPages) setTplPage(tplTotalPages); }, [tplPage, tplTotalPages]);

  const isRoot = !category && !searchKey;

  // ★ 1208 C181 큰 창 모드 — 종류 셋 브리핑 → 그 종류 목록(도구줄 · 카테고리 칩 · 세부 · 10장씩 · 쪽 넘김 = 지금 상태 · 계산 그대로)
  if (hub) {
    const cards = TRACK_CARDS.filter((c) => allowedKinds.includes(c.kind));
    const goTrack = (k: StudioTrackKind) => {
      if (k !== trackKind) { setTrackKind(k); setCategory(null); }
      hub.onTrack(k);
    };
    if (hub.track === null) {
      return <StudioKindBrief items={cards.map((c) => ({ card: c, count: templates.filter((t) => studioTrackOf(t) === c.kind).length, urls: studioKindDeck(templates, c.kind) }))} onPick={goTrack} />;
    }
    const trackName = cards.find((c) => c.kind === trackKind)?.name || '';
    const countOf = (k: StudioTrackKind) => templates.filter((t) => studioTrackOf(t) === k).length;
    return (
      <div className="mh-tplbody">
        <div className="mh-tb">
          <button type="button" className="mh-bk" onClick={() => hub.onTrack(null)}><ChevronLeft className="w-4 h-4" strokeWidth={2.2} />종류</button>
          <div className="mh-seg" role="group" aria-label="포스터 종류">
            {cards.map((c) => (
              <button key={c.kind} type="button" className={c.kind === trackKind ? 'on' : ''} aria-pressed={c.kind === trackKind} onClick={() => goTrack(c.kind)}>
                {c.name}<em>{countOf(c.kind).toLocaleString()}</em>
              </button>
            ))}
          </div>
          <label className="mh-srch r">
            <Search className="w-[15px] h-[15px] shrink-0" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="템플릿 찾기 · 예) 케이크, 코트" aria-label="템플릿 찾기" />
            {query && <button type="button" className="mh-clr" onClick={() => setQuery('')} aria-label="검색어 지우기"><X className="w-3.5 h-3.5" /></button>}
          </label>
        </div>
        <div className="mh-cats" role="group" aria-label={`${trackName} 카테고리`}>
          <button type="button" className={!searchKey && !category ? 'on' : ''} onClick={() => { setQuery(''); setCategory(null); }}>전체</button>
          {categories.map((c) => (
            <button key={c.name} type="button" className={!searchKey && category === c.name ? 'on' : ''} onClick={() => { setQuery(''); setCategory(c.name); }}>
              {c.name}{c.mine && <small>우리 업종</small>}
            </button>
          ))}
        </div>
        {!searchKey && subItems.length > 0 && (
          <div className="mh-subs"><ZoneSegmented items={subItems} value={sub} onChange={setSub} ariaLabel={`${category} 세부 카테고리`} /></div>
        )}
        <div className="mh-gwrap">
          <p className="mh-gnote">
            {searchKey ? `「${query.trim()}」 찾은 결과 · ${trackName} ${visibleTemplates.length}종` : `${trackName} · ${category || '전체'} · ${visibleTemplates.length}종 · 열 장씩 넘겨요`}
          </p>
          <div className="mh-grid5">
            {!loaded ? <div className="mh-gempty">템플릿을 불러오는 중이에요</div>
              : visibleTemplates.length === 0 ? <div className="mh-gempty">{searchKey ? '맞는 템플릿이 없어요 · 다른 말로 찾아보세요' : '이 종류 템플릿이 아직 없어요'}</div>
              : pagedTemplates.map((t) => (
                <button key={t.id} type="button" className="mh-tc2" onClick={() => onPick(t)}>
                  <div className="mh-im">
                    {t.exampleUrl
                      ? <img src={t.exampleUrl} alt={`${t.name} 예시`} loading="lazy" draggable={false} />
                      : <div className="mh-fb" style={{ background: `linear-gradient(160deg, ${t.accent}, #0f172a)` }}>{t.sample?.title || t.name}</div>}
                    {t.useCase && <div className="mh-use">{t.useCase}</div>}
                  </div>
                  <div className="mh-tin"><b>{t.name}</b><span>{t.category}{t.sub ? ` · ${t.sub}` : ''}</span></div>
                </button>
              ))}
          </div>
          {tplTotalPages > 1 && (
            <nav className="mh-pager" aria-label="쪽 넘기기">
              <button type="button" className="mh-txtb" disabled={tplPage <= 1} onClick={() => setTplPage((p) => Math.max(1, p - 1))}>이전</button>
              <span className="mh-rg">{tplPage} / {tplTotalPages}</span>
              <button type="button" className="mh-txtb" disabled={tplPage >= tplTotalPages} onClick={() => setTplPage((p) => Math.min(tplTotalPages, p + 1))}>다음</button>
            </nav>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {isRoot && rootExtra}

      {/* ★ 2026-10-06 템플릿 검색(Harold) — 제품 · 행사 · 모든 카테고리를 한 번에 찾는다. 지우면 보던 화면으로 돌아간다. */}
      <div className="relative mb-4">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="템플릿 찾기 (예: 오픈, 립, 국물, 멤버십)"
          aria-label="템플릿 찾기"
          className="w-full h-10 pl-9 pr-9 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-violet-300"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="검색어 지우기" className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {!loaded && (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">템플릿을 불러오는 중이에요</div>
      )}

      {/* 1단계-a — 카테고리 선택 */}
      {loaded && isRoot && (
        <section>
          {/* ★ 2026-07-31 트랙 축 — 제품 포스터 / 행사 포스터 명확 분리 (Harold) · ★ 2026-11-08 C114 셋째 = 할인 포스터(이 창이 허용한 트랙만) */}
          <div className={`grid grid-cols-1 ${allowedKinds.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3 mb-5`}>
            {TRACK_CARDS.filter((c) => allowedKinds.includes(c.kind)).map((c) => {
              const on = trackKind === c.kind;
              const Icon = c.icon;
              return (
                <button
                  key={c.kind}
                  type="button"
                  onClick={() => { setTrackKind(c.kind); setCategory(null); }}
                  className={`rounded-2xl border p-4 text-left transition ${on ? c.on : 'border-slate-200 bg-white hover:border-slate-300'}`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <Icon className={`w-4 h-4 ${on ? c.iconOn : 'text-slate-400'}`} />
                    <span className="text-sm font-bold text-slate-900">{c.name}</span>
                  </div>
                  <p className="text-[12px] text-slate-500 leading-relaxed break-keep">{c.desc}</p>
                </button>
              );
            })}
          </div>
          <h2 className="text-sm font-bold text-slate-800 mb-3">{trackKind === 'event' ? '어떤 행사인가요?' : trackKind === 'discount' ? '어떤 혜택인가요?' : '어떤 종류의 포스터인가요?'}</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {categories.map((c) => (
              <button type="button" key={c.name} onClick={() => setCategory(c.name)} className="rounded-2xl border border-slate-200 bg-white p-4 text-left hover:border-violet-300 hover:bg-slate-100 transition">
                <div className="flex gap-1.5 mb-3">
                  {c.accents.map((a, i) => (
                    <span key={i} className="w-6 h-6 rounded-lg border border-slate-200" style={{ background: a }} />
                  ))}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-sm font-semibold text-slate-900">{c.name}</span>
                  {c.mine && <span className="px-1.5 py-px rounded-full bg-violet-100 text-violet-800 text-[10px] font-bold">우리 업종</span>}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">템플릿 {c.count}종</div>
              </button>
            ))}
          </div>
          <p className="text-[10px] text-slate-400 italic mt-3">
            {industryOn
              ? `브랜드 기본 정보의 업종 기준으로 우리 업종 카테고리를 앞에 놓았어요. 생성 1회 ${creditText('image-studio-generate')}.`
              : `카테고리를 고르면 템플릿 목록으로 이동합니다. 생성 1회 ${creditText('image-studio-generate')}.`}
          </p>
        </section>
      )}

      {/* 1단계-b — 템플릿 선택 (컴팩트 카드) */}
      {loaded && !isRoot && (
        <section>
          {searchKey ? (
            <div className="flex items-center gap-2 mb-3 flex-wrap">
              <button type="button" onClick={() => setQuery('')} className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100">
                <ChevronLeft className="w-3.5 h-3.5" /> {category ? category : '카테고리'}
              </button>
              <h2 className="text-sm font-bold text-slate-800">「{query.trim()}」 검색 결과</h2>
              <span className="text-[11px] text-slate-400">총 {visibleTemplates.length}종 · {allowedKinds.map((k) => TRACK_SHORT[k]).join(' · ')} 전체</span>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 mb-3">
                <button type="button" onClick={() => setCategory(null)} className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100">
                  <ChevronLeft className="w-3.5 h-3.5" /> 카테고리
                </button>
                <h2 className="text-sm font-bold text-slate-800">{category}</h2>
                <span className="text-[11px] text-slate-400">총 {visibleTemplates.length}종</span>
              </div>
              {/* ★ 2026-10-06 세부 카테고리 — 누르면 그 세부만. 20종 이상 카테고리만 칩이 있다. */}
              {subItems.length > 0 && (
                <div className="mb-4">
                  <ZoneSegmented items={subItems} value={sub} onChange={setSub} ariaLabel={`${category} 세부 카테고리`} />
                </div>
              )}
            </>
          )}
          {searchKey && visibleTemplates.length === 0 && (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">
              「{query.trim()}」에 맞는 템플릿이 없어요. 다른 말로 찾아보세요 (예: 오픈 · 립 · 국물 · 멤버십)
            </div>
          )}
          {/* ★ 2026-08-11 5열 × 2행 = 한 페이지 10개. 열을 줄여 카드가 커지고 예시가 실제로 읽힌다. */}
          <div className={gridClassName}>
            {pagedTemplates.map((t) => (
              <button
                type="button"
                key={t.id}
                onClick={() => onPick(t)}
                className="group relative rounded-2xl border border-slate-200 overflow-hidden text-left hover:border-violet-300 hover:bg-white transition bg-slate-100"
              >
                {/* ★ 2026-10-06 제품 · 행사 칩 — 검색 결과처럼 트랙이 섞여도 바로 구분된다. ★ 1208 C181 트랙 판정 한 곳(studioTrackOf) · 할인 = 「할인」 */}
                <span className={`absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full text-[10px] font-bold shadow-sm ${TRACK_CHIP[studioTrackOf(t)]}`}>
                  {TRACK_SHORT[studioTrackOf(t)]}
                </span>
                {t.exampleUrl ? (
                  <img src={t.exampleUrl} alt={t.name} loading="lazy" className="w-full aspect-[3/4] object-cover" />
                ) : (
                  <div className="w-full aspect-[3/4] relative flex flex-col items-center justify-end p-3" style={{ background: `linear-gradient(160deg, ${t.accent}cc, ${t.accent}55 60%, #0f172a)` }}>
                    <div className="absolute top-4 left-0 right-0 text-center space-y-1 px-3">
                      {t.defaultTexts.label ? <div className="text-[8px] tracking-[0.2em] text-slate-600 truncate">{t.defaultTexts.label.slice(0, 18)}</div> : null}
                      <div className="text-[13px] font-bold text-slate-900 leading-tight">{t.sample?.title || t.name}</div>
                      {t.sample?.subtitle ? <div className="text-[10px] text-slate-500 truncate">{t.sample.subtitle}</div> : null}
                    </div>
                    {(t.kind || 'product') === 'product' && <div className="w-9 h-12 rounded bg-slate-200 border border-slate-300 mb-4" title="상품 자리" />}
                  </div>
                )}
                <div className="p-3">
                  <div className="text-[13px] font-semibold text-slate-900 truncate">{t.name}</div>
                  {searchKey && <div className="text-[10px] text-violet-700 truncate mt-0.5">{t.category}{t.sub ? ` · ${t.sub}` : ''}</div>}
                  <div className="text-[10px] text-slate-400 truncate mt-0.5">{t.desc}</div>
                  {/* 추천 용도 — 하나씩 열어 보지 않고 고르게 하는 축(2줄까지 보여준다). */}
                  {t.useCase && (
                    <div className="mt-2 pt-2 border-t border-slate-100 text-[10px] leading-snug text-violet-800 line-clamp-2">
                      {t.useCase}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>

          {tplTotalPages > 1 && (
            <div className="mt-4 flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={tplPage <= 1}
                onClick={() => setTplPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                이전
              </button>
              <span className="text-xs text-slate-500 tabular-nums px-1">{tplPage} / {tplTotalPages}</span>
              <button
                type="button"
                disabled={tplPage >= tplTotalPages}
                onClick={() => setTplPage((p) => Math.min(tplTotalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                다음
              </button>
            </div>
          )}
          <p className="text-[10px] text-slate-400 italic mt-3">템플릿을 고르면 상품과 문구를 넣는 단계로 이동합니다. 돌아오면 보던 페이지{searchKey ? '와 검색 결과' : ''}가 유지됩니다.</p>
        </section>
      )}
    </div>
  );
}
