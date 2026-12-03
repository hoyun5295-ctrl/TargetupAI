/**
 * Team 한줄로 대신 작업(대리 접속) 화면 쪽 — ★ 2026-12-03 묶음 4(Team 저장소 docs/design.md §25 C1 · B3 ~ B8)
 *
 * 대리 모드 판정 = 지금 토큰 몸에 proxyGrantId 가 있는가(따로 적어 두는 표시 0 · 토큰이 바뀌면 판정도 같이 바뀐다).
 * 서명 검증은 서버가 한다 — 여기는 화면 갈래(띠 · 끝 화면 · 시간 훅 끄기)만 고른다.
 * 막힘 안내(C1-4) = 서버가 대리 토큰 요청에 준 403 · 409 PROXY_* 문장을 띠 아래 한 줄로 알린다(fetch 전역 · axios 통로).
 */
import type { AxiosInstance } from 'axios';

/** 끝 화면(공개 경로) · 입장 화면 */
export const TEAM_PROXY_ENTER_PATH = '/team-proxy';
export const TEAM_PROXY_DONE_PATH = '/team-proxy/done';
/** 끝 화면 「Team 으로 돌아가기」 — 직원 사이트(Team docs/design.md §9-28) */
export const TEAM_STAFF_URL = 'https://team.hanjullo.com';
/** 막힘 안내 신호(띠가 듣는다) */
export const PROXY_NOTICE_EVENT = 'hanjul:proxy-notice';

const NOTICE_CODES = new Set(['PROXY_FORBIDDEN', 'PROXY_NOT_CONFIRMED', 'PROXY_SEND_BUSY']);

/** 토큰 몸의 proxyGrantId(없음 · 꼴이 다름 = null) */
export function proxyGrantOfToken(token: string | null | undefined): string | null {
  const part = typeof token === 'string' ? token.split('.')[1] : '';
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const v = JSON.parse(atob(b64 + '==='.slice((b64.length + 3) % 4)))?.proxyGrantId;
    return typeof v === 'string' && v ? v : null;
  } catch {
    return null;
  }
}

// ── ★ 2026-12-03 대신 작업 탭 = 그 탭만의 로그인 ──
//   localStorage 는 같은 브라우저의 모든 탭이 같이 쓴다 → 대신 작업 로그인이 직원의 다른 hanjul.ai 탭 로그인을 덮거나(반대도) 서로 따라간다.
//   입장한 탭은 표시(sessionStorage)를 두고 window.localStorage 를 그 탭 sessionStorage 위의 접두사 저장소로 바꾼다.
//   앱 코드는 전부 localStorage.메서드() 로만 읽고 쓴다(속성 · 열거 0) → 바꾼 뒤 부르는 쪽 고칠 곳 0.
//   표시는 새로 고침 · 탭 복원에도 남아 첫 화면 전(proxy-tab-boot)에 다시 바꾼다 · 끝 화면에서 지우고 되돌린다.
export const PROXY_TAB_FLAG = 'hanjul:proxy-tab';
const PROXY_TAB_PREFIX = 'hanjul:proxy-tab:';
let realLocal: Storage | null = null;

/** sessionStorage 위 접두사 저장소(Storage 꼴) */
export function tabStorage(ss: Storage): Storage {
  const keys = () => {
    const out: string[] = [];
    for (let i = 0; i < ss.length; i++) {
      const k = ss.key(i);
      if (k && k.startsWith(PROXY_TAB_PREFIX)) out.push(k.slice(PROXY_TAB_PREFIX.length));
    }
    return out;
  };
  return {
    get length() { return keys().length; },
    key: (i: number) => keys()[i] ?? null,
    getItem: (k: string) => ss.getItem(PROXY_TAB_PREFIX + k),
    setItem: (k: string, v: string) => ss.setItem(PROXY_TAB_PREFIX + k, String(v)),
    removeItem: (k: string) => ss.removeItem(PROXY_TAB_PREFIX + k),
    clear: () => { for (const k of keys()) ss.removeItem(PROXY_TAB_PREFIX + k); },
  } as Storage;
}

/** 다른 탭의 localStorage 바뀜 알림은 대신 작업 탭에 닿지 않게(다른 탭 로그인 따르기 · 로그아웃 따르기 막음) */
function stopSharedStorageEvents(e: Event): void {
  if (realLocal && (e as StorageEvent).storageArea === realLocal) e.stopImmediatePropagation();
}

/** 표시가 있는 탭이면 localStorage 를 바꾼다(첫 화면 전 · 이미 바꿨으면 그대로) · 바뀐 상태면 true */
export function installProxyTabStorage(win: Window = window): boolean {
  try {
    if (realLocal) return true;
    if (win.sessionStorage.getItem(PROXY_TAB_FLAG) !== '1') return false;
    const real = win.localStorage;
    Object.defineProperty(win, 'localStorage', { value: tabStorage(win.sessionStorage), configurable: true });
    realLocal = real;
    win.addEventListener('storage', stopSharedStorageEvents, true);
    return true;
  } catch {
    return false;
  }
}

/** 입장 — 이 탭을 대신 작업 탭으로(바꾸지 못하면 표시를 지우고 false · 화면이 입장을 멈춘다) */
export function enterProxyTab(win: Window = window): boolean {
  try { win.sessionStorage.setItem(PROXY_TAB_FLAG, '1'); } catch { return false; }
  if (installProxyTabStorage(win)) return true;
  try { win.sessionStorage.removeItem(PROXY_TAB_FLAG); } catch { /* 그대로 */ }
  return false;
}

/** 끝 — 이 탭의 대신 작업 자료 · 표시를 지우고 브라우저 저장소로 되돌린다 */
export function leaveProxyTab(win: Window = window): void {
  try {
    tabStorage(win.sessionStorage).clear();
    win.sessionStorage.removeItem(PROXY_TAB_FLAG);
  } catch { /* 그대로 */ }
  if (!realLocal) return;
  try {
    Object.defineProperty(win, 'localStorage', { value: realLocal, configurable: true });
    win.removeEventListener('storage', stopSharedStorageEvents, true);
    realLocal = null;
  } catch { /* 그대로 */ }
}

/** 이 브라우저의 지금 로그인이 대신 작업인가 */
export function isProxySession(): boolean {
  try { return proxyGrantOfToken(localStorage.getItem('token')) !== null; } catch { return false; }
}

/** 서버 답이 대신 작업 막힘이면 안내 신호 */
export function noteProxyRefusal(status: number | undefined, body: any): void {
  if ((status !== 403 && status !== 409) || !body || !NOTICE_CODES.has(body.code) || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(PROXY_NOTICE_EVENT, { detail: { message: String(body.error || '') } }));
}

/** axios 인스턴스에 막힘 안내를 단다(답을 바꾸지 않는다) */
export function watchProxyRefusals(instance: AxiosInstance): void {
  instance.interceptors.response.use(undefined, (err) => {
    noteProxyRefusal(err?.response?.status, err?.response?.data);
    return Promise.reject(err);
  });
}

/** fetch 답 — 대신 작업일 때 403 · 409 답만 몸을 복사해 읽는다(원래 답은 건드리지 않음 · 전역 fetch 감싸기 = lib/credit-interceptor 한 곳이 부른다 · R109) */
export function noteProxyFetchRefusal(res: Response): void {
  if ((res.status === 403 || res.status === 409) && isProxySession()) {
    res.clone().json().then((b) => noteProxyRefusal(res.status, b)).catch(() => {});
  }
}
