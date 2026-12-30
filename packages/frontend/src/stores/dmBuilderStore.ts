/**
 * dmBuilderStore.ts — DM 빌더 전역 상태 (Zustand)
 *
 * 역할:
 *  - DM 엔티티(제목/섹션/브랜드킷) 중앙 관리
 *  - UI 상태(선택/호버/dirty) 관리
 *  - 섹션 CRUD + 재정렬 + 복제
 *  - 자동 저장 (debounce 2초)
 *  - DM 로드/저장 (API 연동)
 *
 * 설계서: status/DM-PRO-DESIGN.md §6-3
 */
import { create } from 'zustand';
import axios from 'axios';
import { watchProxyRefusals } from '../utils/team-proxy-mode';
import { attachCreditInterceptor } from '../lib/credit-interceptor';
import type { Section, SectionType, SectionProps } from '../utils/dm-section-defaults';
import { createSection as newSection, normalizeOrder, isMaxCountExceeded, SECTION_META, patchSectionProps, syncTplItems } from '../utils/dm-section-defaults';
import { isLineTemplateDm, regroupLineTemplatePages } from '../utils/one-line';   // ★ 2026-10-17 템플릿 캠페인 배치 전환

// ────────────── 타입 ──────────────

export type DmBrandKit = {
  logo_url?: string;
  primary_color?: string;
  secondary_color?: string;
  accent_color?: string;
  neutral_color?: string;
  background_color?: string;
  font_family?: string;
  // ★ 2026-07-13 디자인 3.0 — 헤드라인 전용 서체 (backend dm-tokens.ts DmBrandKit 미러)
  font_display?: string;
  // ★ 2026-07-21 브랜드 학습 통합 — 서체 한/영 분리 (backend 미러). 미설정 시 font_family/display 폴백.
  font_ko?: string;
  font_en?: string;
  tone?: 'premium' | 'friendly' | 'urgent' | 'elegant' | 'playful';
  // ★ 2026-07-21 브랜드 학습 통합 — cs_phone(고객센터 번호)·address 추가 (backend 미러).
  contact?: { phone?: string; cs_phone?: string; email?: string; website?: string; address?: string };
  sns?: { instagram?: string; youtube?: string; kakao?: string; naver?: string; facebook?: string; x?: string };
  // ★ 2026-07-13 디자인 3.0 — DM 단위 아트디렉션 (brand_kit JSONB 동승 영속화 — backend 미러)
  art_direction?: {
    theme?: string;
    typeScale?: 'editorial' | 'bold' | 'minimal';
    headlineFont?: 'sans' | 'serif';
    spacingDensity?: 'compact' | 'standard' | 'airy';
    accentMotif?: 'none' | 'rule' | 'index' | 'bracket' | 'dot';
    sectionDivider?: 'none' | 'hairline' | 'gap' | 'rule';
    grain?: boolean;
  };
};

export type LayoutMode = 'scroll' | 'slides';
export type ApprovalStatus = 'draft' | 'review' | 'approved' | 'published';

/** 페이지 계층 — 1 페이지에 여러 섹션을 조립 (D128 V4) */
export type DmPage = {
  id: string;
  name?: string;
  sections: Section[];
};

export type ValidationItem = {
  area: string;
  severity: 'fatal' | 'recommend' | 'improve';
  section_id?: string;
  message: string;
  fix_suggestion?: string;
  /**
   * ★ 2026-07-28 사용자가 확인 후 넘기고 발행할 수 있는 치명인가 (백엔드 dm-validate.ts가 판정).
   * required_info(법정 고지 판단)만 true. 오작동·표시광고 판단은 넘길 수 없다.
   */
  overridable?: boolean;
};

export type ValidationResult = {
  level: 'pass' | 'warning' | 'error';
  items: ValidationItem[];
  can_publish: boolean;
  checked_at: string;
  /** 백엔드 집계. 옛 응답에는 없을 수 있어 optional — 화면은 items에서 다시 세므로 없어도 동작한다. */
  stats?: {
    fatal: number;
    recommend: number;
    improve: number;
    blocking: number;
  };
};

export type ModalKey =
  | 'ai-prompt'
  | 'ai-improve'
  | 'validation'
  | 'version-history'
  // ★ 2026-07-21 'brand-kit' 제거 — 브랜드 편집은 AI메모리 "브랜드 학습" 단일 창구로 일원화
  | 'design-theme'
  // ★ 2026-07-16 서체 일괄 적용 모달 (퀵바 팝오버 클리핑 → 모달 교체)
  | 'font'
  // ★ 2026-07-14 디자인 4.0 — 정예 템플릿(목적×스토리 구조, 서버 design-core 컴파일)
  | 'elite-template'
  | 'ab-test'
  | null;

export type DmBuilderState = {
  // ── Entity ──
  dmId: string | null;
  title: string;
  storeName: string;
  /** D128 V4 — 페이지 계층 (pages[currentPageIndex].sections가 현재 편집 중인 섹션) */
  pages: DmPage[];
  currentPageIndex: number;
  /** pages[currentPageIndex].sections 동기 뷰 (기존 호출부 하위호환용) */
  sections: Section[];
  brandKit: DmBrandKit;
  layoutMode: LayoutMode;
  /**
   * ★ 2026-09-15 카탈로그 DM(고른 DM만 · Harold) — 저장값 = dm_pages.settings.catalog. slides 위에서만 켜진다.
   * 뷰어(dm-viewer-catalog)가 이 플래그로 PC 책 펼침을 판정한다(휴대폰은 슬라이드 그대로). 자동 판정 없음.
   */
  catalogView: boolean;
  /** ★ 2026-09-16 장 넘김 효과(슬라이드 DM) — 'slide'(기본·현행) | 'flip' | 'fade'. 저장 = settings.effect */
  pageEffect: DmPageEffect;
  approvalStatus: ApprovalStatus;
  /** ★ 2026-07-02(3) 실제 발행 여부(dm.status='published'/short_code 축) — 발행(100크레딧) 완료 = 버튼 [발송] 전환·크레딧 모달 미노출 */
  isPublished: boolean;
  /**
   * ★ 2026-08-06 발행 중지 여부(서수란 접수).
   * `isPublished`는 `short_code`가 있으면 참이라 **중지분도 발행 중으로 보인다** — 그 축만으로는 못 가른다.
   * 중지 상태에서 발송·테스트 발송은 서버가 409로 막지만, 눌리는 버튼을 남기면 담당자가 실패로 배우게 된다.
   */
  isStopped: boolean;
  templateId: string | null;
  aiPrompt: string;

  // ── UI ──
  selectedSectionId: string | null;
  hoveredSectionId: string | null;
  isDirty: boolean;
  lastSavedAt: number | null;
  /** ★ 2026-10-19 B-1014-3⑨ 서버 저장 판(상세 · 저장 응답 save_version) — 다음 저장의 base_version */
  saveVersion: string | null;
  isSaving: boolean;
  loadError: string | null;

  // ── AI / 검수 ──
  aiGenerating: boolean;
  validationResult: ValidationResult | null;
  validationRunning: boolean;
  /**
   * ★ 2026-07-28 사용자가 확인하고 넘긴 치명 항목 (서수란 접수).
   * 검수 모달(ValidationModal)과 발행 바(TopBarWithBack)가 형제 컴포넌트라 스토어를 경유한다.
   * null이 아니면 발행 확인 모달이 열리고, 발행 시 서버로 함께 보내 기록으로 남는다.
   * 발행·취소 어느 쪽으로 끝나든 반드시 null로 되돌린다 — 다음 발행에 딸려가면 안 된다.
   */
  validationOverride: { items: { area: string; message: string }[] } | null;

  // ── Modal ──
  openModal: ModalKey;

  // ── Toast ──
  toast: { type: 'success' | 'error' | 'info'; message: string } | null;

  // ── History (D216+ undo/redo, 최대 50) ──
  historyPast: Array<{ pages: DmPage[]; sections: Section[]; ts: number }>;
  historyFuture: Array<{ pages: DmPage[]; sections: Section[]; ts: number }>;

  // ── Actions: History (D216+) ──
  pushHistory: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  clearHistory: () => void;

  // ── Actions: Entity ──
  setTitle: (title: string) => void;
  setStoreName: (name: string) => void;
  applyBrandKit: (kit: DmBrandKit) => void;
  updateBrandKit: (patch: Partial<DmBrandKit>) => void;
  setLayoutMode: (mode: LayoutMode) => void;
  /** ★ 2026-09-15 카탈로그 켜기 = slides 보장 + settings.catalog true · 끄기 = 플래그만 해제(슬라이드 유지) */
  setCatalogView: (on: boolean) => void;
  setAiPrompt: (prompt: string) => void;

  // ── Actions: Page CRUD (D128 V4) ──
  addPage: (name?: string) => void;
  removePage: (idx: number) => void;
  duplicatePage: (idx: number) => void;
  renamePage: (idx: number, name: string) => void;
  reorderPages: (fromIdx: number, toIdx: number) => void;
  selectPage: (idx: number) => void;

  // ── Actions: Section CRUD (현재 페이지 대상) ──
  setSections: (sections: Section[]) => void;
  addSection: (type: SectionType, afterId?: string) => void;
  removeSection: (id: string) => void;
  duplicateSection: (id: string) => void;
  reorderSections: (fromIdx: number, toIdx: number) => void;
  moveSection: (id: string, direction: 'up' | 'down') => void;
  /** ★ 2026-07-19: 섹션을 다른 페이지로 이동 (슬라이드 모드 — 현재 페이지에서 제거 + 대상 페이지 끝에 추가) */
  moveSectionToPage: (id: string, targetPageIdx: number) => void;
  updateSectionProps: (id: string, patch: Partial<SectionProps>) => void;
  setSectionVisible: (id: string, visible: boolean) => void;
  setSectionVariant: (id: string, variant: string) => void;
  setSectionStyle: (id: string, patch: { align?: 'left' | 'center' | 'right'; accent_color?: string; accent_color_2?: string; treatment?: string; title_size?: number; text_size?: number; background?: Section['background']; divider_shape?: Section['divider_shape']; pull_up?: boolean }) => void;
  setPublished: (v: boolean) => void;
  toggleSectionLock: (id: string) => void;

  // ── Actions: UI ──
  selectSection: (id: string | null) => void;
  hoverSection: (id: string | null) => void;
  setToast: (toast: DmBuilderState['toast']) => void;
  setOpenModal: (key: ModalKey) => void;
  setValidationOverride: (v: DmBuilderState['validationOverride']) => void;

  // ── Actions: AI 적용 ──
  setPageEffect: (effect: DmPageEffect) => void;
  applyAiGenerated: (sections: Section[], brandKit?: DmBrandKit, prompt?: string, opts?: { pages?: Section[][]; layoutMode?: LayoutMode; catalogView?: boolean }) => void;

  // ── Actions: Persistence ──
  loadDm: (id: string) => Promise<void>;
  /**
   * ★ 2026-12-24 C207 보내기 · 발행을 누른 뒤 서버 값을 다시 읽는다.
   *   발행 여부 = 늘(안 읽으면 이미 나간 DM 에 자동 저장이 계속 걸린다) · 내용 = 서버가 바꾼 때만(템플릿 DM 의 첫 발행은 머리 · 꼬리를 지금 회사 정보로 맞춘다 → 안 읽으면 다음 저장이 409).
   */
  syncAfterRelease: () => Promise<void>;
  /** ★ 2026-10-14 실제로 저장됐으면 true(발행 DM의 silent 저장은 차단 = false · 스냅샷 오기록 차단) */
  save: (opts?: { silent?: boolean }) => Promise<boolean>;
  createNew: (opts?: { title?: string; storeName?: string; layoutMode?: LayoutMode; catalogView?: boolean }) => void;
  reset: () => void;

  // ── Actions: Validation ──
  runValidation: () => Promise<ValidationResult | null>;
};

// ────────────── 기본값 ──────────────

const DEFAULT_BRAND_KIT: DmBrandKit = {
  primary_color: '#4f46e5',
  tone: 'friendly',
};

function newPageId(): string {
  return (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `page-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function emptyPage(name?: string): DmPage {
  return { id: newPageId(), name, sections: [] };
}

/** ★ 2026-09-15 dm_pages.settings.catalog 읽기(객체 또는 JSON 문자열) — 서버 dm-viewer-catalog isCatalogEnabled 와 같은 판정 */
function readCatalogFlag(raw: unknown): boolean {
  if (!raw) return false;
  let obj: unknown = raw;
  if (typeof raw === 'string') { try { obj = JSON.parse(raw); } catch { return false; } }
  return !!obj && typeof obj === 'object' && (obj as Record<string, unknown>).catalog === true;
}

/** ★ 2026-09-16 settings.effect 읽기 — 서버 dm-effect effectOf 와 같은 판정(모르는 값 = 기본) */
export type DmPageEffect = 'slide' | 'flip' | 'fade';
function readPageEffect(raw: unknown): DmPageEffect {
  if (!raw) return 'slide';
  let obj: unknown = raw;
  if (typeof raw === 'string') { try { obj = JSON.parse(raw); } catch { return 'slide'; } }
  const v = obj && typeof obj === 'object' ? (obj as Record<string, unknown>).effect : null;
  return v === 'flip' || v === 'fade' ? v : 'slide';
}

const INITIAL_STATE: Pick<
  DmBuilderState,
  | 'dmId' | 'title' | 'storeName' | 'pages' | 'currentPageIndex' | 'sections' | 'brandKit' | 'layoutMode' | 'catalogView' | 'pageEffect'
  | 'approvalStatus' | 'isPublished' | 'isStopped' | 'templateId' | 'aiPrompt'
  | 'selectedSectionId' | 'hoveredSectionId' | 'isDirty' | 'lastSavedAt' | 'saveVersion'
  | 'isSaving' | 'loadError' | 'aiGenerating' | 'validationResult'
  | 'validationRunning' | 'validationOverride' | 'openModal' | 'toast'
  | 'historyPast' | 'historyFuture'
> = {
  dmId: null,
  title: '',
  storeName: '',
  pages: [emptyPage()],
  currentPageIndex: 0,
  sections: [],
  brandKit: { ...DEFAULT_BRAND_KIT },
  layoutMode: 'scroll',
  catalogView: false,
  pageEffect: 'slide',
  approvalStatus: 'draft',
  isPublished: false,
  isStopped: false,
  templateId: null,
  aiPrompt: '',
  selectedSectionId: null,
  hoveredSectionId: null,
  isDirty: false,
  lastSavedAt: null,
  saveVersion: null,
  isSaving: false,
  loadError: null,
  aiGenerating: false,
  validationResult: null,
  validationRunning: false,
  validationOverride: null,
  openModal: null,
  toast: null,
  historyPast: [],
  historyFuture: [],
};

// ────────────── History 매트릭스 (D216+ undo/redo) ──────────────

const MAX_HISTORY_SIZE = 50;

function cloneSnapshot(pages: DmPage[], sections: Section[]): { pages: DmPage[]; sections: Section[]; ts: number } {
  return {
    pages: pages.map((p) => ({
      ...p,
      sections: p.sections.map((s) => ({ ...s, props: { ...s.props } })),
    })),
    sections: sections.map((s) => ({ ...s, props: { ...s.props } })),
    ts: Date.now(),
  };
}

// ────────────── 유틸 ──────────────

const api = axios.create({ baseURL: '/api' });
attachCreditInterceptor(api);
watchProxyRefusals(api);   // ★ 2026-12-03 Team 대신 작업 막힘 안내(띠 아래 한 줄 · 답은 그대로)
api.interceptors.request.use((cfg) => {
  const t = localStorage.getItem('token');
  if (t) cfg.headers.Authorization = `Bearer ${t}`;
  return cfg;
});

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleAutosave(save: () => void) {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(save, 2000);
}

// ★ D216+ updateSectionProps 안 debounce pushHistory (500ms — 매 키스트로크 영역 X)
let historyDebounceTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleHistoryPush(push: () => void) {
  if (historyDebounceTimer) clearTimeout(historyDebounceTimer);
  historyDebounceTimer = setTimeout(push, 500);
}

// ★ 2026-07-16 (Codex 1R) — 편집 시퀀스 카운터: save()가 요청 중 들어온 편집을 "저장된 것"으로
//   오인해 isDirty를 지우던 경합 차단. markDirty마다 증가, save 성공 시 시작 시점과 비교.
let editCounter = 0;
// ★ 2026-10-14 편집 세션 토큰 — DM id 와 별개다(신규 DM 은 첫 저장에서 id 가 null → 발급으로 바뀌고, 같은 DM 을 다시 열어도 새 세션이다).
//   loadDm · createNew · reset 마다 오른다. 저장 뒤 화면 전환(나가기 · 보내기 창)은 "확인창을 열 때 잡은 토큰 == 지금 토큰"일 때만 한다(Codex 1R·2R 세션 경합).
let editSession = 0;
export const getEditSession = (): number => editSession;
// ★ 2026-10-14 저장 차례(Codex 5R·6R) — 진행 중인 저장(어느 세션이든)이 끝날 때까지 다음 저장은 기다렸다가 들어간다.
//   세션(reset·createNew·loadDm)과 독립이라 같은 DM 재진입 때 옛 PUT 뒤에 새 PUT 이 가고, 신규 DM 첫 POST 가 겹쳐 두 행이 생기지 않는다.
//   막힌 저장을 false 로 버리면(5R 이전 · 옛 isSaving 가드도 같았다) 새 세션의 자동 저장이 유실된다(6R) → 버리지 않고 기다린다.
//   무응답 한 건이 뒤 세션 전부를 막지 못하게 저장 요청엔 timeout 을 둔다(axios 기본 0).
let inflight: Promise<void> | null = null;
/** ★ 2026-10-19 B-1014-3⑨ — 시간 초과된 저장의 DM · 편집 세션(그 DM · 그 세션의 409 만 자동 재시도 · 다른 DM · 다시 연 화면은 아니다 · F1b) */
let timedOutSave: { dmId: string; session: number } | null = null;
const SAVE_TIMEOUT_MS = 30_000;
function markDirty<T extends Partial<DmBuilderState>>(patch: T): T & { isDirty: true } {
  editCounter++;
  return { ...patch, isDirty: true };
}
export function currentEditSeq(): number {
  return editCounter;
}

/**
 * 현재 페이지의 sections를 갱신 + top-level sections 동기 미러 유지.
 * 모든 섹션 CRUD 액션의 공통 진입점.
 */
function updateCurrentPageSections(
  state: DmBuilderState,
  updater: (sections: Section[]) => Section[],
): Pick<DmBuilderState, 'pages' | 'sections'> {
  const idx = state.currentPageIndex;
  const page = state.pages[idx];
  if (!page) return { pages: state.pages, sections: state.sections };
  const nextSections = normalizeOrder(updater(page.sections));
  const nextPages = state.pages.map((p, i) =>
    i === idx ? { ...p, sections: nextSections } : p,
  );
  return { pages: nextPages, sections: nextSections };
}

/**
 * API 응답 dm을 pages 계층 구조로 정규화.
 * - new: dm.pages = [{id, name?, sections}]           → 그대로 사용
 * - legacy D125~D127: dm.sections = Section[]         → [{id, sections}]로 감싸기
 * - legacy D119: dm.pages = [{imageUrl, ...}] (slides) → 변환기 통해 이미 sections로 이관됐음 가정
 * - 빈 DM                                              → [emptyPage()]
 */
function normalizePagesFromDm(dm: any): DmPage[] {
  // dm.pages가 새 구조인지 검사 (배열 원소에 sections 필드 존재)
  let rawPages = dm.pages;
  if (typeof rawPages === 'string') {
    try { rawPages = JSON.parse(rawPages); } catch { rawPages = null; }
  }
  if (Array.isArray(rawPages) && rawPages.length > 0 && rawPages[0] && Array.isArray(rawPages[0].sections)) {
    return rawPages.map((p: any): DmPage => ({
      id: p.id || newPageId(),
      name: p.name,
      sections: normalizeOrder(Array.isArray(p.sections) ? p.sections : []),
    }));
  }

  // sections 컬럼 폴백
  let rawSections = dm.sections;
  if (typeof rawSections === 'string') {
    try { rawSections = JSON.parse(rawSections); } catch { rawSections = null; }
  }
  if (Array.isArray(rawSections) && rawSections.length > 0) {
    return [{ id: newPageId(), sections: normalizeOrder(rawSections) }];
  }

  // 완전 빈 DM
  return [emptyPage()];
}

/**
 * 섹션 배열을 레이아웃 모드별 페이지 그룹으로 분할 (편집 토글 재분할용).
 * backend utils/dm/dm-page-split.ts와 동일 규칙 — 프런트/백 런타임 분리로 불가피한 경계 중복(한쪽 변경 시 양쪽 동기 의무).
 * ★ 2026-07-16 M2 스토리보드 밀도 규칙 동기 (Codex 1R — 토글이 옛 "섹션당 1장" 규칙으로 남아 AI 생성과 다른 분할이던 결함):
 *   표지=hero 포함 시만(+직후 countdown 편입) / 리치 섹션만 단독 장 / 얇은 섹션 2~3 묶음 / 홀로 남은 얇은 장 병합 / footer 병합.
 */
const SLIDE_INTRO_TYPES: SectionType[] = ['header', 'hero'];
const RICH_SOLO_TYPES: SectionType[] = [
  'product_carousel', 'gallery', 'slideshow', 'video', 'youtube_embed', 'instagram_embed',
  'survey', 'roulette', 'lucky_draw', 'reviews', 'map_store_locator', 'tab_cards',
];
const THIN_PAGE_MAX = 3;
function isRichSoloSection(s: Section): boolean {
  if (!RICH_SOLO_TYPES.includes(s.type)) return false;
  const p: any = s.props || {};
  if (s.type === 'product_carousel') return Array.isArray(p.products) && p.products.length >= 2;
  if (s.type === 'gallery') return Array.isArray(p.images) && p.images.length >= 1;
  if (s.type === 'slideshow') return Array.isArray(p.slides) && p.slides.length >= 1;
  return true;
}
function splitSectionsForMode(sections: Section[], mode: LayoutMode): Section[][] {
  if (mode !== 'slides' || sections.length === 0) return [sections];
  const groups: Section[][] = [];
  let i = 0;
  const leading: Section[] = [];
  while (i < sections.length && SLIDE_INTRO_TYPES.includes(sections[i].type)) {
    leading.push(sections[i]);
    i++;
  }
  const hasHero = leading.some((s) => s.type === 'hero');
  const intro: Section[] = hasHero ? [...leading] : [];
  if (hasHero && i < sections.length && sections[i].type === 'countdown') {
    intro.push(sections[i]);
    i++;
  }
  if (intro.length) groups.push(intro);
  const rest = hasHero ? sections.slice(i) : [...leading, ...sections.slice(i)];
  let footer: Section | null = null;
  if (rest.length > 0 && rest[rest.length - 1].type === 'footer') {
    footer = rest[rest.length - 1];
    rest.pop();
  }
  let thinBuffer: Section[] = [];
  const flushThin = () => {
    if (thinBuffer.length > 0) {
      groups.push(thinBuffer);
      thinBuffer = [];
    }
  };
  for (const sec of rest) {
    if (isRichSoloSection(sec)) {
      if (thinBuffer.length === 1) {
        groups.push([thinBuffer[0], sec]);
        thinBuffer = [];
      } else {
        flushThin();
        groups.push([sec]);
      }
    } else {
      thinBuffer.push(sec);
      if (thinBuffer.length >= THIN_PAGE_MAX) flushThin();
    }
  }
  if (thinBuffer.length === 1 && groups.length > 0) {
    const prev = groups[groups.length - 1];
    const prevIsRich = prev.length === 1 && isRichSoloSection(prev[0]);
    if (prevIsRich || prev.length < THIN_PAGE_MAX) {
      groups[groups.length - 1] = [...prev, thinBuffer[0]];
      thinBuffer = [];
    }
  }
  flushThin();
  if (footer) {
    if (groups.length > 0) groups[groups.length - 1] = [...groups[groups.length - 1], footer];
    else groups.push([footer]);
  }
  if (groups.length === 0) groups.push(sections);
  return groups;
}

// ────────────── 스토어 ──────────────

/** 서버 DM 한 줄 → 편집 상태(loadDm · reloadTemplate 같은 값 · ★ 2026-12-24 C207 loadDm 에서 옮김 · 동작 같음) */
function stateFromDm(dm: any) {
  const pages = normalizePagesFromDm(dm);
  const rawBrand = dm.brand_kit
    ? (typeof dm.brand_kit === 'string' ? (() => { try { return JSON.parse(dm.brand_kit); } catch { return {}; } })() : dm.brand_kit)
    : {};
  return {
    dmId: dm.id,
    title: dm.title || '',
    storeName: dm.store_name || '',
    pages,
    currentPageIndex: 0,
    sections: pages[0]?.sections || [],
    brandKit: { ...DEFAULT_BRAND_KIT, ...rawBrand },
    layoutMode: dm.layout_mode || 'scroll',
    catalogView: dm.layout_mode === 'slides' && readCatalogFlag(dm.settings),
    pageEffect: dm.layout_mode === 'slides' ? readPageEffect(dm.settings) : 'slide',
    approvalStatus: dm.approval_status || 'draft',
    // ★ 발행 여부 = 발행 축(status/short_code)으로 판정 — approval_status(검수 축)와 별개
    isPublished: dm.status === 'published' || !!dm.short_code,
    // ★ 2026-08-06 중지분은 short_code가 남아 위 판정을 그대로 통과한다 — 별도 축으로 함께 읽는다.
    isStopped: dm.status === 'stopped',
    templateId: dm.template_id || null,
    aiPrompt: dm.ai_prompt || '',
    isDirty: false,
    lastSavedAt: Date.now(),
    saveVersion: typeof dm.save_version === 'string' ? dm.save_version : null,
    selectedSectionId: null,
    validationResult: dm.validation_result || null,
    loadError: null,
  };
}

export const useDmBuilderStore = create<DmBuilderState>((set, get) => ({
  ...INITIAL_STATE,

  // ── Entity ──
  setTitle: (title) => {
    set(markDirty({ title }));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },
  setStoreName: (storeName) => set(markDirty({ storeName })),
  applyBrandKit: (brandKit) => {
    set(markDirty({ brandKit }));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },
  updateBrandKit: (patch) => {
    set((s) => markDirty({ brandKit: { ...s.brandKit, ...patch } }));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },
  setLayoutMode: (layoutMode) => {
    set((s) => {
      if (layoutMode === s.layoutMode) return s;
      const allSections = s.pages.flatMap((p) => p.sections);
      // slides 전환: 아직 한 페이지면 자동 분할, 이미 여러 페이지로 편집했으면 사용자 구조 보존
      if (layoutMode === 'slides') {
        if (s.pages.length > 1) return markDirty({ layoutMode });
        // ★ 2026-10-17 템플릿 DM = 템플릿 장 키(tpl_slot)로 다시 묶는다(기승전결 장 그대로 · 서버 호출 0) · 그 밖 = 범용 나누기
        const tplGroups = isLineTemplateDm(s.templateId) ? regroupLineTemplatePages(allSections) : null;
        const pages = (tplGroups ?? splitSectionsForMode(allSections, 'slides')).map((secs) => ({ id: newPageId(), sections: normalizeOrder(secs) }));
        return markDirty({ layoutMode, pages, currentPageIndex: 0, sections: pages[0]?.sections || [], selectedSectionId: null });
      }
      // scroll 전환: 전체 섹션을 한 페이지로 병합 · 카탈로그는 slides 위에서만 살므로 함께 내린다
      const merged = { id: newPageId(), sections: normalizeOrder(allSections) };
      return markDirty({ layoutMode, pages: [merged], currentPageIndex: 0, sections: merged.sections, selectedSectionId: null, catalogView: false });
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },
  setCatalogView: (on) => {
    if (on && get().layoutMode !== 'slides') get().setLayoutMode('slides');
    set((s) => (s.catalogView === on ? s : markDirty({ catalogView: on })));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },
  setPageEffect: (effect) => {
    set((s) => (s.pageEffect === effect ? s : markDirty({ pageEffect: effect })));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },
  setAiPrompt: (aiPrompt) => set(markDirty({ aiPrompt })),

  // ── Page CRUD (D128 V4) ──
  addPage: (name) => {
    set((s) => {
      const np = emptyPage(name);
      const nextPages = [...s.pages, np];
      return markDirty({
        pages: nextPages,
        currentPageIndex: nextPages.length - 1,
        sections: np.sections,
        selectedSectionId: null,
      });
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  removePage: (idx) => {
    set((s) => {
      if (idx < 0 || idx >= s.pages.length) return s;
      if (s.pages.length <= 1) {
        return { toast: { type: 'error', message: '페이지는 최소 1개 이상 필요해요.' } } as Partial<DmBuilderState>;
      }
      const nextPages = s.pages.filter((_, i) => i !== idx);
      const newCurrent = Math.max(0, Math.min(s.currentPageIndex, nextPages.length - 1));
      return markDirty({
        pages: nextPages,
        currentPageIndex: newCurrent,
        sections: nextPages[newCurrent]?.sections || [],
        selectedSectionId: null,
      });
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  duplicatePage: (idx) => {
    set((s) => {
      if (idx < 0 || idx >= s.pages.length) return s;
      const src = s.pages[idx];
      const clone: DmPage = {
        id: newPageId(),
        name: src.name ? `${src.name} 복사` : undefined,
        sections: src.sections.map((sec) => ({
          ...sec,
          id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `${sec.type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          props: JSON.parse(JSON.stringify(sec.props)),
          variable_fallbacks: sec.variable_fallbacks ? JSON.parse(JSON.stringify(sec.variable_fallbacks)) : [],
        })),
      };
      const nextPages = [...s.pages.slice(0, idx + 1), clone, ...s.pages.slice(idx + 1)];
      return markDirty({
        pages: nextPages,
        currentPageIndex: idx + 1,
        sections: clone.sections,
        selectedSectionId: null,
      });
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  renamePage: (idx, name) => {
    set((s) => {
      if (idx < 0 || idx >= s.pages.length) return s;
      const nextPages = s.pages.map((p, i) => (i === idx ? { ...p, name } : p));
      return markDirty({ pages: nextPages });
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  reorderPages: (fromIdx, toIdx) => {
    set((s) => {
      if (fromIdx < 0 || fromIdx >= s.pages.length || toIdx < 0 || toIdx >= s.pages.length) return s;
      if (fromIdx === toIdx) return s;
      const nextPages = s.pages.slice();
      const [moved] = nextPages.splice(fromIdx, 1);
      nextPages.splice(toIdx, 0, moved);
      // 현재 페이지 추적 갱신
      const currentId = s.pages[s.currentPageIndex]?.id;
      const newCurrent = currentId ? nextPages.findIndex((p) => p.id === currentId) : s.currentPageIndex;
      return markDirty({
        pages: nextPages,
        currentPageIndex: newCurrent >= 0 ? newCurrent : 0,
        sections: nextPages[newCurrent >= 0 ? newCurrent : 0]?.sections || [],
      });
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  selectPage: (idx) => {
    set((s) => {
      if (idx < 0 || idx >= s.pages.length || idx === s.currentPageIndex) return s;
      return {
        currentPageIndex: idx,
        sections: s.pages[idx]?.sections || [],
        selectedSectionId: null,
      };
    });
  },

  // ── History (D216+ undo/redo) ──
  pushHistory: () => {
    const state = get();
    const snapshot = cloneSnapshot(state.pages, state.sections);
    set((s) => {
      const nextPast = [...s.historyPast, snapshot];
      if (nextPast.length > MAX_HISTORY_SIZE) nextPast.shift();
      return { historyPast: nextPast, historyFuture: [] };
    });
  },

  undo: () => {
    const state = get();
    if (state.historyPast.length === 0) return;
    const previous = state.historyPast[state.historyPast.length - 1];
    const currentSnapshot = cloneSnapshot(state.pages, state.sections);
    set({
      pages: previous.pages,
      sections: previous.sections,
      historyPast: state.historyPast.slice(0, -1),
      historyFuture: [currentSnapshot, ...state.historyFuture],
      isDirty: true,
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  redo: () => {
    const state = get();
    if (state.historyFuture.length === 0) return;
    const next = state.historyFuture[0];
    const currentSnapshot = cloneSnapshot(state.pages, state.sections);
    const nextPast = [...state.historyPast, currentSnapshot];
    if (nextPast.length > MAX_HISTORY_SIZE) nextPast.shift();
    set({
      pages: next.pages,
      sections: next.sections,
      historyPast: nextPast,
      historyFuture: state.historyFuture.slice(1),
      isDirty: true,
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  canUndo: () => get().historyPast.length > 0,
  canRedo: () => get().historyFuture.length > 0,
  clearHistory: () => set({ historyPast: [], historyFuture: [] }),

  // ── Section CRUD (현재 페이지 대상) ──
  setSections: (sections) => {
    get().pushHistory();
    set((s) => markDirty(updateCurrentPageSections(s, () => sections)));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  addSection: (type, afterId) => {
    const state = get();
    const cur = state.pages[state.currentPageIndex]?.sections || [];
    // ★ 2026-10-25 원장 #69 — 추첨은 DM 한 장(모든 쪽)에 하나(서버 저장 · 발행 검사와 같은 판정 · 옛: 쪽마다 하나라 둘째는 영영 추첨되지 않았다)
    if (type === 'lucky_draw' && state.pages.some((p) => (p?.sections || []).some((s) => s.type === 'lucky_draw'))) {
      set({ toast: { type: 'error', message: `${SECTION_META[type].label}은(는) 한 DM 에 하나만 둘 수 있어요(추첨은 DM 마다 한 번 해요).` } });
      return;
    }
    if (isMaxCountExceeded(cur, type)) {
      set({ toast: { type: 'error', message: `${SECTION_META[type].label}은(는) 이 페이지에 최대 ${SECTION_META[type].maxCount}개까지 추가할 수 있어요.` } });
      return;
    }
    state.pushHistory();
    const afterIdx = afterId ? cur.findIndex((s) => s.id === afterId) : cur.length - 1;
    const insertAt = afterIdx >= 0 ? afterIdx + 1 : cur.length;
    const created = newSection(type, insertAt);
    set((s) => markDirty({
      ...updateCurrentPageSections(s, (list) => {
        const next = list.slice();
        next.splice(insertAt, 0, created);
        return next;
      }),
      selectedSectionId: created.id,
    }));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  removeSection: (id) => {
    get().pushHistory();
    set((s) => markDirty({
      ...updateCurrentPageSections(s, (list) => list.filter((sec) => sec.id !== id)),
      selectedSectionId: s.selectedSectionId === id ? null : s.selectedSectionId,
    }));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  duplicateSection: (id) => {
    const state = get();
    const cur = state.pages[state.currentPageIndex]?.sections || [];
    const src = cur.find((s) => s.id === id);
    if (!src) return;
    if (isMaxCountExceeded(cur, src.type)) {
      set({ toast: { type: 'error', message: `${SECTION_META[src.type].label}은(는) 이 페이지에 최대 ${SECTION_META[src.type].maxCount}개까지 추가할 수 있어요.` } });
      return;
    }
    state.pushHistory();
    const idx = cur.findIndex((s) => s.id === id);
    const clone: Section = {
      ...src,
      id: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `${src.type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      order: idx + 1,
      props: JSON.parse(JSON.stringify(src.props)),
      variable_fallbacks: src.variable_fallbacks ? JSON.parse(JSON.stringify(src.variable_fallbacks)) : [],
    };
    set((s) => markDirty({
      ...updateCurrentPageSections(s, (list) => {
        const next = list.slice();
        next.splice(idx + 1, 0, clone);
        return next;
      }),
      selectedSectionId: clone.id,
    }));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  reorderSections: (fromIdx, toIdx) => {
    const state = get();
    const cur = state.pages[state.currentPageIndex]?.sections || [];
    if (fromIdx < 0 || fromIdx >= cur.length || toIdx < 0 || toIdx >= cur.length) return;
    if (fromIdx === toIdx) return;
    state.pushHistory();
    set((s) => markDirty(updateCurrentPageSections(s, (list) => {
      const next = list.slice();
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      // splice로 만든 새 배열 순서를 order 필드에 즉시 반영한다.
      // 이렇게 하지 않으면 updateCurrentPageSections 안의 normalizeOrder가
      // 옛 order 기준으로 재정렬해 이동을 그대로 되돌린다.
      return next.map((sec, i) => ({ ...sec, order: i }));
    })));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  // ★ 2026-07-19 (Harold): 섹션 페이지 간 이동 — 대상 페이지 maxCount 검사 후 끝에 추가, 실행취소(history) 지원
  moveSectionToPage: (id, targetPageIdx) => {
    const state = get();
    const fromIdx = state.currentPageIndex;
    if (targetPageIdx === fromIdx || targetPageIdx < 0 || targetPageIdx >= state.pages.length) return;
    const src = (state.pages[fromIdx]?.sections || []).find((sec) => sec.id === id);
    if (!src) return;
    const targetSecs = state.pages[targetPageIdx]?.sections || [];
    if (isMaxCountExceeded(targetSecs, src.type)) {
      set({ toast: { type: 'error', message: `${SECTION_META[src.type].label}은(는) 대상 페이지에 최대 ${SECTION_META[src.type].maxCount}개까지 둘 수 있어요.` } });
      return;
    }
    state.pushHistory();
    set((s) => {
      const nextPages = s.pages.map((p, i) => {
        if (i === fromIdx) return { ...p, sections: normalizeOrder(p.sections.filter((sec) => sec.id !== id)) };
        if (i === targetPageIdx) return { ...p, sections: normalizeOrder([...p.sections, src]) };
        return p;
      });
      return markDirty({
        pages: nextPages,
        sections: nextPages[s.currentPageIndex]?.sections || [],
        selectedSectionId: s.selectedSectionId === id ? null : s.selectedSectionId,
        toast: { type: 'success', message: `${state.pages[targetPageIdx]?.name || `페이지 ${targetPageIdx + 1}`}(으)로 이동했어요.` },
      });
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  moveSection: (id, direction) => {
    const { sections, reorderSections } = get();
    const idx = sections.findIndex((s) => s.id === id);
    if (idx < 0) return;
    const target = direction === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= sections.length) return;
    reorderSections(idx, target);
  },

  updateSectionProps: (id, patch) => {
    // ★ D216+ debounce pushHistory (500ms — 매 키스트로크 영역 부담 차단)
    scheduleHistoryPush(() => get().pushHistory());
    // 그 섹션이 있는 장을 고친다(지금 장이 아니어도 · 사진을 올리는 동안 다른 장으로 넘어가도 남는다)
    set((s) => {
      const was = s.pages.flatMap((p) => p.sections).find((sec) => sec.id === id);
      if (!was) return {};
      const patched = (sec: Section): Section => {
        const next = { ...sec, props: patchSectionProps(sec, patch) as SectionProps };
        // ★ 2026-07-13 (Harold 신고) — 이미지를 아예 그리지 않는 구도(히어로 타이포 / 텍스트카드 리드·인용)에
        //   이미지가 새로 업로드되면 이미지 쓰는 기본 구도로 자동 전환. AI가 이미지 없는 시점에 타이포 구도를
        //   확정 저장한 뒤 사용자가 업로드해도 화면에 안 나오던 함정 차단. 업로더·상품 자동채움 등 전 주입
        //   경로의 단일 길목. 사용자가 구도를 직접 고르는 setSectionStyle 경로는 그대로(의도 선택 존중).
        const img = (patch as Record<string, unknown>).image_url;
        if (img) {
          if (sec.type === 'hero' && sec.treatment === 'typographic') next.treatment = 'classic';
          if (sec.type === 'text_card' && (sec.treatment === 'lead' || sec.treatment === 'quote')) next.treatment = 'classic';
        }
        return next as Section;
      };
      const now = patched(was);
      // ★ C220 같은 상품을 보이는 상품 모음은 다른 장(옆으로 넘기기)에 있을 수 있다 → 모든 장에 옮긴다
      const pages = s.pages.map((p) => ({ ...p, sections: normalizeOrder(syncTplItems(p.sections.map((sec) => (sec.id === id ? now : sec)), was, now)) }));
      return markDirty({ pages, sections: pages[s.currentPageIndex]?.sections ?? s.sections });
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  setSectionVisible: (id, visible) => {
    set((s) => markDirty(updateCurrentPageSections(s, (list) =>
      list.map((sec) => sec.id === id ? { ...sec, visible } : sec),
    )));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  setSectionVariant: (id, style_variant) => {
    set((s) => markDirty(updateCurrentPageSections(s, (list) =>
      list.map((sec) => sec.id === id ? { ...sec, style_variant } : sec),
    )));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  setSectionStyle: (id, patch) => {
    set((s) => markDirty(updateCurrentPageSections(s, (list) =>
      list.map((sec) => sec.id === id ? { ...sec, ...patch } : sec),
    )));
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  setPublished: (v) => set({ isPublished: v }),

  toggleSectionLock: (id) => {
    set((s) => markDirty(updateCurrentPageSections(s, (list) =>
      list.map((sec) => sec.id === id ? { ...sec, ai_locked: !sec.ai_locked } : sec),
    )));
  },

  // ── UI ──
  selectSection: (id) => set({ selectedSectionId: id }),
  hoverSection: (id) => set({ hoveredSectionId: id }),
  setToast: (toast) => set({ toast }),
  setOpenModal: (openModal) => set({ openModal }),
  setValidationOverride: (validationOverride) => set({ validationOverride }),

  // ── AI 적용 (현재 페이지의 sections 교체) ──
  applyAiGenerated: (sections, brandKit, prompt, opts) => {
    set((s) => {
      const layoutMode = opts?.layoutMode || s.layoutMode;
      // ★ 2026-09-15 카탈로그 플래그 = 호출부가 지정하면 그 값 · 아니면 slides 유지 시 현재 값, scroll 이면 해제
      const catalogView = opts?.catalogView !== undefined ? opts.catalogView : (layoutMode === 'slides' ? s.catalogView : false);
      // slides면 backend가 내려준 페이지 그룹(opts.pages)으로 여러 페이지, 아니면 전체 한 페이지
      const groups = (opts?.pages && opts.pages.length > 0) ? opts.pages : [sections];
      const pages = groups.map((secs) => ({ id: newPageId(), sections: normalizeOrder(secs) }));
      return markDirty({
        pages,
        currentPageIndex: 0,
        sections: pages[0]?.sections || [],
        layoutMode,
        catalogView,
        brandKit: brandKit ? { ...s.brandKit, ...brandKit } : s.brandKit,
        aiPrompt: prompt !== undefined ? prompt : s.aiPrompt,
        selectedSectionId: null,
        validationResult: null,
      });
    });
    scheduleAutosave(() => { if (get().dmId) void get().save({ silent: true }); });
  },

  // ── Persistence ──
  loadDm: async (id) => {
    // ★ 2026-10-14 요청별 토큰 — 응답이 왔을 때 이 요청이 시작된 세션이 아니면(그 사이 다른 DM 로드·새로 만들기·초기화) 버린다.
    //   늦게 온 GET 이 지금 편집 중인 DM 을 덮어쓰고 저장 뒤 화면 전환 가드까지 통과시키던 경합(Codex 3R).
    //   isSaving 은 건드리지 않는다 — 옛 세션의 PUT 이 아직 진행 중이면 새 세션도 "저장 중"이고, 그 PUT 이 끝날 때까지 save 가드가 다음 PUT 을 막아
    //   같은 DM 을 다시 연 경우의 저장 순서(옛 PUT 뒤에 새 PUT)를 지킨다(Codex 4R).
    const token = ++editSession;
    set({ loadError: null });
    try {
      const res = await api.get(`/dm/${id}`);
      if (token !== editSession) return;
      set(stateFromDm(res.data));
    } catch (err: any) {
      if (token !== editSession) return;
      set({ loadError: err?.response?.data?.error || err?.message || '불러오기 실패' });
    }
  },

  syncAfterRelease: async () => {
    const id = get().dmId;
    const token = editSession;
    const seq = editCounter;
    if (!id) return;
    try {
      const next = stateFromDm((await api.get(`/dm/${id}`)).data);
      if (token !== editSession) return;
      set({ isPublished: next.isPublished, isStopped: next.isStopped });
      // 그 사이 고치기 시작했거나 저장 중이면 내용은 두고, 서버 내용이 그대로면 할 일이 없다
      if (seq !== editCounter || get().isDirty || get().isSaving || next.saveVersion === get().saveVersion) return;
      const at = Math.min(get().currentPageIndex, Math.max(0, next.pages.length - 1));   // 보던 쪽 · 고른 블록 그대로
      set({ ...next, currentPageIndex: at, sections: next.pages[at]?.sections || [], selectedSectionId: get().selectedSectionId });
    } catch { /* 못 읽으면 지금 화면 그대로 · 다음 저장이 알린다 */ }
  },

  save: async (opts) => {
    const silent = !!opts?.silent;
    // 차례 기다리기 — 기다리는 동안 세션이 바뀌었으면(다른 DM 로드·새로 만들기·초기화) 그 세션의 내용을 대신 저장하지 않는다
    const token0 = editSession;
    while (inflight) await inflight;
    if (token0 !== editSession) return false;
    const s = get();
    // ★ 2026-07-14 발행 DM 데이터 유실(임은지): 발행된 DM은 자동저장(silent)이 라이브 URL을 덮어쓰지 않게 차단.
    //   명시적 '저장'/'발행'(비-silent)만 반영. 미저장 편집분은 isDirty 유지 → 상단 "변경사항 있음" + 이탈 경고가 보호.
    //   초안(미발행) DM은 라이브 URL이 없어 자동저장 그대로.
    if (silent && s.isPublished) return false;
    const seqAtStart = editCounter; // ★ Codex 1R — 요청 스냅샷 시점의 편집 시퀀스
    // ★ 2026-10-14 세션 토큰 — 요청이 끝났을 때 세션이 바뀌었으면(다른 DM 로드·새로 만들기·초기화) 결과를 새 세션에 적지 않는다(Codex 3R · 늦은 POST 가 dmId 를 덮어쓰던 경합)
    const token = editSession;
    let done: () => void = () => {};
    inflight = new Promise<void>((r) => { done = r; });
    set({ isSaving: true });
    try {
      // pages 구조로 저장 + 하위호환을 위해 전체 섹션 flat도 동봉
      const flatSections = s.pages.flatMap((p) => p.sections);
      const body = {
        title: s.title,
        store_name: s.storeName,
        pages: s.pages,
        sections: flatSections,
        brand_kit: s.brandKit,
        layout_mode: s.layoutMode,
        // ★ 2026-09-15 카탈로그 플래그 — settings jsonb 는 이 키 전에 어떤 소비처도 없어 화면이 통째로 소유한다(뷰어·목록 뱃지가 읽는다)
        settings: {
          catalog: s.layoutMode === 'slides' && s.catalogView,
          // ★ 2026-09-16 장 넘김 효과 — 기본(slide)은 싣지 않는다(옛 DM 설정 바이트 무변경)
          ...(s.layoutMode === 'slides' && s.pageEffect !== 'slide' ? { effect: s.pageEffect } : {}),
        },
        template_id: s.templateId,
        ai_prompt: s.aiPrompt,
      };
      if (s.dmId) {
        // ★ 2026-10-19 B-1014-3⑨ — 본 판을 함께 보낸다(판이 다르면 서버 409 STALE_SAVE).
        //   다시 보내기는 「이 화면의 저장이 시간 초과된 적이 있고(그 늦은 저장이 먼저 썼을 수 있다) 같은 편집 세션일 때」만 한 번.
        //   그 밖(버전 복원 · 다른 창 저장)은 덮지 않고 알린다 — 새로 불러온 뒤 고친다(옛 내용이 복원을 덮지 않게 · F1).
        const dmId = s.dmId;
        const put = async (base: string | null) => {
          try { return await api.put(`/dm/${dmId}`, { ...body, ...(base ? { base_version: base } : {}) }, { timeout: SAVE_TIMEOUT_MS }); } catch (e: any) {
            if (e?.code === 'ECONNABORTED') timedOutSave = { dmId, session: token };
            throw e;
          }
        };
        let res: any;
        try { res = await put(s.saveVersion); } catch (e: any) {
          const stale = e?.response?.status === 409 && e?.response?.data?.code === 'STALE_SAVE';
          if (!stale) throw e;
          const mine = timedOutSave?.dmId === dmId && timedOutSave?.session === token && token === editSession;
          if (!mine) {
            throw Object.assign(new Error('STALE'), { response: { data: { error: '다른 곳에서 더 새로 저장된 내용이 있어요(버전 되돌리기 · 다른 창). 화면을 새로 불러온 뒤 다시 고쳐 주세요.' } } });
          }
          res = await put(typeof e.response.data.current_version === 'string' ? e.response.data.current_version : null);
        }
        if (timedOutSave?.dmId === dmId && timedOutSave?.session === token) timedOutSave = null;
        if (token !== editSession) return false;
        if (typeof res?.data?.save_version === 'string') set({ saveVersion: res.data.save_version });
      } else {
        const res = await api.post('/dm', body, { timeout: SAVE_TIMEOUT_MS });
        const created = res.data as any;
        if (token !== editSession) return false;
        // ★ 2026-10-19 B-1014-3⑨ 생성 응답의 판 — 첫 수정 저장부터 판을 싣는다(F1b · 옛: 판 없는 첫 PUT 은 늦게 닿아도 덮었다)
        set({ dmId: created.id || created.dmId, saveVersion: typeof created.save_version === 'string' ? created.save_version : null });
      }
      // 세션이 바뀌었으면 결과를 적지 않는다(옛 세션 것) — 차례·표시 해제는 finally
      if (token !== editSession) return false;
      // ★ Codex 1R — 요청 중 새 편집이 들어왔으면 isDirty 유지 (스냅샷 밖 편집분이 "저장됨"으로 오인되던 경합 차단)
      set({ isDirty: editCounter !== seqAtStart, lastSavedAt: Date.now() });
      if (!silent) set({ toast: { type: 'success', message: '저장했어요.' } });
      return true;
    } catch (err: any) {
      if (token !== editSession) return false;
      const timedOut = err?.code === 'ECONNABORTED';
      set({ toast: { type: 'error', message: timedOut ? '저장 응답이 없어요. 잠시 뒤 다시 저장해 주세요.' : (err?.response?.data?.error || '저장 실패') } });
      return false;
    } finally {
      // 요청이 어떻게 끝나든(성공 · 오류 · 시간 초과 · 세션 교체) 차례를 넘기고 저장 중 표시를 내린다 — 차례의 주인만 여기 온다
      inflight = null;
      done();
      set({ isSaving: false });
    }
  },

  createNew: (opts) => {
    editSession++;
    if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
    const initialPage = emptyPage();
    set({
      ...INITIAL_STATE,
      title: opts?.title || '',
      storeName: opts?.storeName || '',
      layoutMode: opts?.layoutMode || 'scroll',
      catalogView: !!opts?.catalogView && (opts?.layoutMode || 'scroll') === 'slides',
      pages: [initialPage],
      currentPageIndex: 0,
      sections: initialPage.sections,
      brandKit: { ...DEFAULT_BRAND_KIT },
    });
  },

  reset: () => {
    editSession++;
    if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
    const initialPage = emptyPage();
    set({
      ...INITIAL_STATE,
      pages: [initialPage],
      currentPageIndex: 0,
      sections: initialPage.sections,
      brandKit: { ...DEFAULT_BRAND_KIT },
    });
  },

  // ── Validation ──
  runValidation: async () => {
    const s = get();
    if (!s.dmId) {
      set({ toast: { type: 'error', message: '먼저 저장 후 검수할 수 있어요.' } });
      return null;
    }
    set({ validationRunning: true });
    try {
      const res = await api.post(`/dm/${s.dmId}/validate`);
      const result = res.data as ValidationResult;
      set({ validationResult: result, validationRunning: false });
      return result;
    } catch (err: any) {
      set({ validationRunning: false, toast: { type: 'error', message: err?.response?.data?.error || '검수 실패' } });
      return null;
    }
  },
}));

// ────────────── 헬퍼 셀렉터 ──────────────

export const selectSelectedSection = (state: DmBuilderState): Section | null => {
  if (!state.selectedSectionId) return null;
  // 현재 페이지에서 먼저 찾고, 없으면 전체 페이지에서 찾기
  const cur = state.pages[state.currentPageIndex]?.sections || [];
  const inCur = cur.find((s) => s.id === state.selectedSectionId);
  if (inCur) return inCur;
  for (const p of state.pages) {
    const f = p.sections.find((s) => s.id === state.selectedSectionId);
    if (f) return f;
  }
  return null;
};

/** 전체 페이지의 섹션을 평평하게 반환 (검수/AI개선 등 전역 작업용) */
/** ★ 2026-10-14 자동 저장이 막히는가 = save({silent}) 차단 조건(발행 · 중지분 포함). "저장해야 남아요" 류 안내는 이것을 본다. */
export const selectAutosaveBlocked = (state: DmBuilderState): boolean => state.isPublished;
/** ★ 2026-10-14 받는 사람 화면 ≠ 편집 화면(발행 · 고친 내용 있음 · 중지 아님). "받는 사람은 아직 옛 화면" 류 문구의 뜻은 이것을 본다. */
export const selectLiveGap = (state: DmBuilderState): boolean => state.isPublished && state.isDirty && !state.isStopped;

export const selectAllSectionsFlat = (state: DmBuilderState): Section[] =>
  state.pages.flatMap((p) => p.sections);

/** 현재 페이지 객체 */
export const selectCurrentPage = (state: DmBuilderState): DmPage | null =>
  state.pages[state.currentPageIndex] || null;
