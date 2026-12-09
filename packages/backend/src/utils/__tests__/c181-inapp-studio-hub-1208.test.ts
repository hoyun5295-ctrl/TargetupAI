/**
 * ★ 1208 C181 이미지 스튜디오 · 인앱 첫 화면 계약(설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md §6-2)
 * 1 저장소 카드 고정 · 2 유형표 · 3 시작 상태(seedOf) · 3-1 게시 점검 계약(편집기 buildPayload 꼴 → publishDefectOf) ·
 * 3-2 창 층 · 키 처리 · 라이브러리 지우기 순서(글자 계약) · 4 상태 판정 · 5 소재 종류 · 6 템플릿 카드 칩 · 7 모델명 · native dialog 0.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { inAppDeadlineText as serverDeadline } from '../inapp-message';
import {
  INAPP_TYPES, INAPP_QUESTIONS, INAPP_WHEN, emptyAnswers, seedOf, inappChipStatus, inappEndOf, inappAnswerMissing,
  type InAppAnswers, type InAppChannel, type InAppTypeKey,
} from '../../../../frontend/src/components/inapp/inappTypes';
import { messagePatchFromSlides, publishDefectOf, layoutKeyOf, APP_LAYOUT_KEYS, MAX_SLIDES } from '../../../../frontend/src/components/inapp/inappSlides';
import { resolvePosterLayout } from '../../../../frontend/src/components/inapp/PosterSheetPreview';
import { BENEFIT_SLOT } from '../../../../frontend/src/components/inapp/inappStarters';
import { inAppDeadlineText } from '../../../../frontend/src/components/inapp/legacy-app-view';
import { localInputToIso } from '../../../../frontend/src/components/DateTimeField';
// StudioLibraryModal · TemplatePicker = 브라우저 전용 모듈(window.fetch 감싸기)까지 불러와 노드에서 못 읽음 → 판정 한 줄을 글자로 고정(기존 시험과 같은 방식)

const FRONT = resolve(__dirname, '../../../../frontend/src');
const front = (p: string) => readFileSync(resolve(FRONT, p), 'utf8');
/** 함수 몸 = 머리부터 다음 맨 앞 function 앞까지 */
const fnBody = (src: string, head: string) => {
  const i = src.indexOf(head);
  expect(i, head).toBeGreaterThan(-1);
  const rest = src.slice(i + head.length);
  const j = rest.search(/\n(export )?function /);
  return j < 0 ? rest : rest.slice(0, j);
};

/** 모든 질문에 답한 값(도달 불가 주소 · 예시 그림 주소) */
const END_LOCAL = '2026-12-24T19:30';
const IMG = (i: number) => `/api/cdp/inapp/image/11111111-2222-3333-4444-555555555555/w${i}.jpg`;
const full = (k: InAppTypeKey): InAppAnswers => {
  const a = emptyAnswers(k);
  const n = 5;
  return {
    ...a,
    photos: Array.from({ length: n }, (_, i) => IMG(i)),
    copy: Array.from({ length: n }, (_, i) => `겨울 행사 ${i + 1}`),
    links: Array.from({ length: n }, (_, i) => `https://example.invalid/e${i}`),
    linkLabel: '참여하기', benefit: '첫 주문 무료배송', endLocal: END_LOCAL,
    line: '오늘 주문은 무료배송이에요', lineSub: '3만 원 이상 주문하면 배송비가 없어요',
    products: Array.from({ length: 4 }, (_, i) => ({
      provider: 'cafe24', code: `P${i}`, name: `상품 ${i}`, price: 10000, salePrice: 8000, discountRate: 20,
      imageUrl: IMG(10 + i), productUrl: `https://example.invalid/p${i}`,
    })),
  };
};
/** 편집기 buildPayload 와 같은 정리(장 = messagePatchFromSlides · 블록 = headline/body · 앱 = 블록 0) · EMPTY_FORM 중 판정이 읽는 칸 */
const editorPayload = (seed: Record<string, any>, ch: InAppChannel): Record<string, any> => {
  const m: Record<string, any> = { title: '', body: '', template: 'center_modal', buttons: [], ...seed, channel: ch, status: 'paused' };
  const poster = m.template === 'full_image' && Array.isArray(m.slides_ws)
    ? messagePatchFromSlides(m.slides_ws, resolvePosterLayout(m.design), m.design)
    : null;
  const base: Record<string, any> = { ...m, ...(poster || {}) };
  if (!poster) {
    const bl: any[] = Array.isArray(m.content_blocks) ? m.content_blocks : [];
    if (bl.length > 0) {
      const bt = (tp: string) => { const b = bl.find((x) => x?.type === tp); return b ? String(b.text || '').trim() : ''; };
      base.title = bt('headline') || String(m.title || '').trim();
      base.body = bt('body') || bt('headline') || String(m.body || '').trim();
    }
    delete base.poster_slides;
  }
  if (ch === 'app') base.content_blocks = [];
  return base;
};
const defect = (k: InAppTypeKey, a: InAppAnswers, ch: InAppChannel) => publishDefectOf(editorPayload(seedOf(k, a, ch), ch));

describe('1 · 저장소 카드 고정', () => {
  it('저장소 카드 · 빈 상태 함수 몸에 타이머 0 · 옛 둥둥 · 고리 움직임 CSS 0', () => {
    const src = front('components/make/hub/HubCards.tsx');
    for (const head of ['function Belt(', 'function Inbox(', 'export function MineEmpty(', 'function MineCard(', 'export function HubMineDmCard(', 'export function HubMineEmailCard(', 'export function HubStudioLibraryCard(', 'export function HubInAppMineCard(']) {
      const body = fnBody(src, head);
      expect(body, head).not.toMatch(/setInterval|useTick\(/);
    }
    const css = front('styles/make-hub.css');
    for (const c of ['mh-ghost', 'mh-floaty', 'mh-ring']) expect(css, c).not.toContain(c);
  });
  it('만든 DM 표지 띠 = CSS 가운데 정렬 · 폭이 바뀌어도 미끄러짐 0(Codex 코드 1R #4)', () => {
    const belt = fnBody(front('components/make/hub/HubCards.tsx'), 'function Belt(');
    expect(belt).not.toContain('translateX');
    const rule = front('styles/make-hub.css').match(/\.mh-track\{[^}]*\}/)?.[0] ?? '';
    expect(rule).toContain('justify-content:center');
    expect(rule).not.toContain('transition');
  });
});

describe('2 · 인앱 유형표', () => {
  it('여덟 · 이름 · 키 겹침 0 · 질문 = 마법사가 아는 것 · 개수 범위 ⊂ 1 ~ MAX_SLIDES', () => {
    expect(INAPP_TYPES).toHaveLength(8);
    expect(new Set(INAPP_TYPES.map((t) => t.k)).size).toBe(8);
    expect(new Set(INAPP_TYPES.map((t) => t.name)).size).toBe(8);
    for (const t of INAPP_TYPES) {
      for (const q of t.q) expect(INAPP_QUESTIONS, `${t.k} ${q}`).toContain(q);
      expect(t.channels.length, t.k).toBeGreaterThan(0);
      if (t.q.includes('count')) {
        expect(t.cnt, t.k).toBeTruthy();
        expect(t.cnt!.min).toBeGreaterThanOrEqual(1);
        expect(t.cnt!.max).toBeLessThanOrEqual(MAX_SLIDES);
        expect(t.cnt!.def).toBeGreaterThanOrEqual(t.cnt!.min);
        expect(t.cnt!.def).toBeLessThanOrEqual(t.cnt!.max);
      }
    }
  });
  it('앱 유형의 시작 모양 = 앱 모양 안', () => {
    for (const t of INAPP_TYPES.filter((x) => x.channels.includes('app'))) {
      expect(APP_LAYOUT_KEYS, t.k).toContain(layoutKeyOf(seedOf(t.k, full(t.k), 'app')));
    }
  });
});

describe('3 · 시작 상태 seedOf', () => {
  it('빈 혜택 = BENEFIT_SLOT(지어내기 0)', () => {
    expect(seedOf('event', emptyAnswers('event'), 'web').title).toBe(BENEFIT_SLOT);
    expect(seedOf('cart', emptyAnswers('cart'), 'web').body).toBe(BENEFIT_SLOT);
    expect(seedOf('welcome', emptyAnswers('welcome'), 'app').body).toContain(BENEFIT_SLOT);
  });
  it('포스터 계열 빈 사진 = 빈 칸 · 그 밖 빈 사진 = 그림 자리 0 · 개수 n = 장 n', () => {
    for (const k of ['slides', 'posters'] as const) {
      const a = { ...full(k), photos: [], count: 4 };
      const s = seedOf(k, a, 'web');
      expect(s.slides_ws, k).toHaveLength(4);
      for (const sl of s.slides_ws) expect(sl.image_url, k).toBe('');
    }
    const ev = seedOf('event', { ...full('event'), photos: [] }, 'web');
    expect(ev.content_blocks.some((b: any) => b.type === 'media')).toBe(false);
    expect('image_url' in ev).toBe(false);
    expect('image_url' in seedOf('event', { ...full('event'), photos: [] }, 'app')).toBe(false);
    expect('image_url' in seedOf('welcome', { ...full('welcome'), photos: [] }, 'web')).toBe(false);
  });
  it('띄우는 때 → 트리거 표 · 앱 = 트리거 칸 없음', () => {
    for (const w of INAPP_WHEN) {
      const s = seedOf('link', { ...full('link'), when: w.k }, 'web');
      expect(s.trigger_event).toBe(w.event);
      expect(s.trigger_conditions).toEqual(w.cond);
    }
    const app = seedOf('link', full('link'), 'app');
    expect('trigger_event' in app).toBe(false);
    expect('trigger_conditions' in app).toBe(false);
  });
  it('상품 → 상품 블록 n', () => {
    const s = seedOf('picks', { ...full('picks'), count: 3 }, 'web');
    const pb = s.content_blocks.filter((b: any) => b.type === 'product');
    expect(pb).toHaveLength(3);
    expect(pb[0]).toMatchObject({ name: '상품 0', image: IMG(10), price: 10000, discount_price: 8000, link_url: 'https://example.invalid/p0' });
  });
  it('이벤트 끝나는 때 = 한 값(localInputToIso) · 웹 = countdown ends_at · 앱 = 블록 0 · 본문 = 마감 글자 + 까지', () => {
    const iso = localInputToIso(END_LOCAL);
    expect(iso).not.toBe('');
    const web = seedOf('event', full('event'), 'web');
    const app = seedOf('event', full('event'), 'app');
    for (const s of [web, app]) {
      expect(s.endAt).toBe(iso);
      expect(s.end_at).toBe(iso);
      expect(s.body).toBe(`${inAppDeadlineText(iso)}까지`);
    }
    expect(web.content_blocks.find((b: any) => b.type === 'countdown')?.ends_at).toBe(iso);
    expect('content_blocks' in app).toBe(false);
    expect(inappEndOf(END_LOCAL)).toEqual({ iso, deadline: inAppDeadlineText(iso) });
    // 한국 시각 19:30 = 「12월 24일 19:30」 · 서버와 같은 글자
    expect(inAppDeadlineText('2026-12-24T10:30:00.000Z')).toBe('12월 24일 19:30');
    expect(serverDeadline('2026-12-24T10:30:00.000Z')).toBe('12월 24일 19:30');
    // 끝나는 때 없음 = 본문 = 혜택 · 남은 시간 블록 0 · endAt 없음
    const none = seedOf('event', { ...full('event'), endLocal: '' }, 'web');
    expect(none.body).toBe('첫 주문 무료배송');
    expect(none.content_blocks.some((b: any) => b.type === 'countdown')).toBe(false);
    expect('endAt' in none).toBe(false);
  });
  it('공통 = 하루 1회(환영형 = 세션당 1회)', () => {
    for (const t of INAPP_TYPES) expect(seedOf(t.k, full(t.k), t.channels[0]).display_frequency, t.k).toBe(t.k === 'welcome' ? 'once_per_session' : 'once_per_day');
  });
  it('필수 질문(글 · 상품)이 비면 「다음」 잠김', () => {
    expect(inappAnswerMissing('slides', 'copy', { ...full('slides'), copy: ['a', ''] , count: 2 })).toBe(true);
    expect(inappAnswerMissing('picks', 'products', { ...full('picks'), products: full('picks').products.slice(0, 2), count: 3 })).toBe(true);
    expect(inappAnswerMissing('link', 'line', { ...full('link'), lineSub: ' ' })).toBe(true);
    expect(inappAnswerMissing('slides', 'photos', { ...full('slides'), photos: [] })).toBe(false);
  });
});

describe('3-1 · 게시 점검 계약', () => {
  it('여덟 유형 × 그 유형 채널 · 모든 답을 채움 = 결함 0', () => {
    for (const t of INAPP_TYPES) for (const ch of t.channels) {
      expect(defect(t.k, full(t.k), ch), `${t.k} ${ch}`).toBeNull();
    }
  });
  it('건너뛸 수 있는 답 표(§2-7) 줄마다 그 결과', () => {
    for (const k of ['event', 'cart', 'welcome'] as const) for (const ch of inappTypeChannels(k)) {
      expect(defect(k, { ...full(k), benefit: '' }, ch)?.field, `${k} ${ch} 혜택`).toBe('placeholder');
    }
    for (const k of ['slides', 'posters'] as const) for (const ch of inappTypeChannels(k)) {
      expect(defect(k, { ...full(k), photos: [] }, ch)?.field, `${k} ${ch} 사진`).toBe('slide_image');
    }
    for (const k of ['event', 'welcome'] as const) for (const ch of inappTypeChannels(k)) {
      expect(defect(k, { ...full(k), photos: [] }, ch), `${k} ${ch} 사진`).toBeNull();
    }
    for (const t of INAPP_TYPES.filter((x) => x.q.includes('link') || x.q.includes('link1'))) for (const ch of t.channels) {
      expect(defect(t.k, { ...full(t.k), links: [] }, ch), `${t.k} ${ch} 주소`).toBeNull();
    }
    for (const ch of inappTypeChannels('event')) expect(defect('event', { ...full('event'), endLocal: '' }, ch), `event ${ch} 끝나는 때`).toBeNull();
  });
  it('마법사 미리보기 남은 시간 = 답한 끝나는 때까지 · 비우면 그리지 않음(Codex 코드 1R #3)', () => {
    const shot = front('components/inapp/InAppShot.tsx');
    expect(shot).toContain("const ticking = k === 'event' && ch === 'web' && (!fill || Number.isFinite(endMs));");
    expect(shot).toContain('const left = fill ? Math.max(0, Math.floor((endMs - Date.now()) / 1000)) : Math.max(0, EX_LEFT - tick);');
    // 실제 마감은 줄임 움직임이어도 매초(Codex 코드 2R #1)
    expect(shot).toContain('if (!ticking || (!live && reduced())) return;');
    expect(front('components/inapp/InAppStartHub.tsx')).toContain('deadline: end.deadline, endIso: end.iso || null,');
  });
});
function inappTypeChannels(k: InAppTypeKey): InAppChannel[] { return [...INAPP_TYPES.find((t) => t.k === k)!.channels]; }

describe('3-2 · 창 층 · 키 처리 · 라이브러리 지우기 순서', () => {
  it('고르기 창 · 안내 창 · 미리보기 창 · 발사대 = dialog 겉 틀 · 키 훅 한 곳', () => {
    for (const p of ['components/assets/AssetLibraryPickerModal.tsx', 'components/dm/MallProductPickerModal.tsx']) {
      const s = front(p);
      expect(s, p).toMatch(/ref=\{box\} role="dialog" aria-modal="true"/);
      expect(s, p).toContain('useDialogKeys(box, open, onClose);');
    }
    const hub = front('components/make/hub/HubModal.tsx');
    expect(hub).toContain('useDialogKeys(ov, open, onClose, onKey);');
    // 키 처리 CT = lib/dialog-keys 한 곳(1209 옮김 · HubModal 은 가져다 씀)
    expect(hub).not.toContain("addEventListener('keydown'");
    expect(front('lib/dialog-keys.ts').split("addEventListener('keydown'").length - 1).toBe(1);
    const page = front('pages/InAppMessagesPage.tsx');
    expect(page).toContain('<div role="dialog" aria-modal="true" aria-label="인앱 메시지를 표시할 곳이 없습니다"');
    expect(page).toContain('<div ref={previewRef} role="dialog" aria-modal="true" aria-label="인앱 미리보기"');
    expect(page).toContain('useDialogKeys(previewRef, !!previewMsg, () => setPreviewMsg(null));');
    expect(page).not.toContain('.slice(0, 6)');
    const studio = front('pages/ImageStudioPage.tsx');
    expect(studio).toContain('<div ref={launcherRef} role="dialog" aria-modal="true"');
    expect(studio).toContain('useDialogKeys(launcherRef, !!assetAction, () => setAssetAction(null));');
    const at = studio.indexOf('<StudioLibraryModal');
    expect(at).toBeGreaterThan(-1);
    for (const later of ['{assetAction && (', '<ConfirmModal', '<DesignVariantModal']) expect(studio.indexOf(later), later).toBeGreaterThan(at);
  });
  it('몸 스크롤 잠금 = 열린 창 수(겹친 창이 한 번에 닫혀도 처음 값)', () => {
    const hub = front('components/make/hub/HubModal.tsx');
    expect(hub).toContain("if (bodyLocks++ === 0) { bodyPrev = document.body.style.overflow; document.body.style.overflow = 'hidden'; }");
    expect(hub).toContain('return () => { if (--bodyLocks === 0) document.body.style.overflow = bodyPrev; };');
  });
  it('라이브러리 지우기 = 보내기 전 순번 올림 · 지우는 동안 찾기 0 · 200 · 404 = 없음 · 목록 · 사용량 빼기(한 상태 · 목록에 있을 때만)가 다시 읽기 앞', () => {
    const s = front('components/studio/StudioLibraryModal.tsx');
    expect(s).toContain('const goneOf = (status: number, ok: boolean, body: any) => (ok && body?.success !== false) || status === 404;');
    expect(s).toContain('if (!deletingRef.current) void load(k);');
    // 목록 · 사용량 = 한 상태(따로 쓰는 setList · setUsage 0 · Codex 코드 1R #2)
    expect(s).not.toMatch(/\bsetList\(|\bsetUsage\(/);
    // 실패 출구 한 곳(503 · 그 밖 실패 같은 길) = 답이 온 때 화면에 목록이 있을 때만 그대로 + 알림(다시 열어 불러오는 중이면 준비 중 · 다시 불러오기 · Codex 코드 2R #2 · 3R #1) · 화면 상태를 바꾸는 곳 = show 하나
    const iL = s.indexOf('const load = async (keyword: string, keep = false) => {');
    expect(iL).toBeGreaterThan(-1);
    const l = s.slice(iL, s.indexOf('useEffect(', iL));
    expect(l).toContain("if (r.status === 503 && d?.code === 'DB_MIGRATION_PENDING') fail = 'migrating';");
    expect(l.match(/toast\.error\(/g)?.length).toBe(1);
    expect(l.match(/\bshow\(fail\)/g)?.length).toBe(1);
    expect(l.indexOf("if (keep && phaseRef.current === 'ok') toast.error(")).toBeGreaterThan(l.indexOf('} catch {'));
    expect(s.match(/\bsetPhase\(/g)?.length).toBe(1);
    const r = fnBody(s, 'const remove = async (a: StudioLibAsset) => {');
    const iSeq = r.indexOf('seq.current++;');
    const iDel = r.indexOf("method: 'DELETE'");
    const iDrop = r.indexOf('setLib((s) => (s.list.some((x) => x.id === a.id)');
    const iLoad = r.indexOf('await load(lastQ.current, true);');
    const iChanged = r.indexOf('if (gone) onChanged();');
    for (const [n, v] of Object.entries({ iSeq, iDel, iDrop, iLoad, iChanged })) expect(v, n).toBeGreaterThan(-1);
    expect(iSeq).toBeLessThan(iDel);
    expect(iDrop).toBeLessThan(iLoad);
    expect(iLoad).toBeLessThan(iChanged);
  });
  it('인앱 마법사 사진 올리기 = 연 회차에만 씀 · 올리는 동안 다음 · 편집 화면 열기 잠김(Codex 코드 1R #1)', () => {
    const h = front('components/inapp/InAppStartHub.tsx');
    expect(h).toContain('if (!w || (id !== undefined && w.id !== id)) return w;');
    expect(h).toContain("try { const u = await uploadImage(f); if (u) setAt('photos', i, u, id); } finally { setUploading((x) => (x && x.id === id ? null : x)); }");
    expect(h).toContain('disabled={upAt !== null} onClick={finish}');
    expect(h).toContain('disabled={missing || upAt !== null} onClick={() => go(1)}');
  });
});

describe('4 · 5 · 6 · 판정 한 곳', () => {
  it('inappChipStatus 네 갈래', () => {
    expect(inappChipStatus({ status: 'active' })).toBe('on');
    expect(inappChipStatus({ status: 'archived', publish_charged: true })).toBe('archived');
    expect(inappChipStatus({ status: 'paused', publish_charged: true })).toBe('paused');
    expect(inappChipStatus({ status: 'paused', publish_charged: false })).toBe('draft');
  });
  it('studioLibKindOf 네 kind(generated · variant → 만든 그림 · nukki → 상품 사진 · 그 밖 → 올린 사진) · 이 화면 거름 · 카드 · 첫 화면 카드가 이 함수 하나', () => {
    const s = front('components/studio/StudioLibraryModal.tsx');
    expect(s).toContain("return kind === 'generated' || kind === 'variant' ? 'made' : kind === 'nukki' ? 'product' : 'upload';");
    expect(s).toContain("{ made: '만든 그림', product: '상품 사진', upload: '올린 사진' }");
    expect(front('pages/ImageStudioPage.tsx')).toContain('studioLibKindOf(');
  });
  it('템플릿 카드 칩 = studioTrackOf 셋 · TRACK_CARDS 이름 · 순서', () => {
    const tp = front('components/studio/TemplatePicker.tsx');
    expect(tp).toContain("export const studioTrackOf = (t: { kind?: string | null } | null | undefined): StudioTrackKind => (t?.kind === 'event' || t?.kind === 'discount' ? t.kind : 'product');");
    const names = [...tp.slice(tp.indexOf('export const TRACK_CARDS'), tp.indexOf('];', tp.indexOf('export const TRACK_CARDS'))).matchAll(/\{ kind: '(\w+)', name: '([^']+)'/g)].map((m) => `${m[1]}:${m[2]}`);
    expect(names).toEqual(['product:제품 포스터', 'event:행사 포스터', 'discount:할인 포스터']);
    expect(tp).toContain("const TRACK_SHORT: Record<StudioTrackKind, string> = { product: '제품', event: '행사', discount: '할인' };");
    expect(tp).toContain('{TRACK_SHORT[studioTrackOf(t)]}');
  });
});

describe('7 · 새 파일 = 모델명 · native dialog 0', () => {
  it('새 파일 다섯', () => {
    for (const p of ['components/studio/StudioKindBrief.tsx', 'components/studio/StudioLibraryModal.tsx', 'components/inapp/inappTypes.ts', 'components/inapp/InAppShot.tsx', 'components/inapp/InAppStartHub.tsx']) {
      const s = front(p);
      expect(s, p).not.toMatch(/\b(Opus|Sonnet|Haiku|GPT|Claude|Anthropic)\b|claude-/i);
      expect(s, p).not.toMatch(/(^|[^.\w])(alert|confirm|prompt)\s*\(|window\.(alert|confirm|prompt)/);
    }
  });
});
