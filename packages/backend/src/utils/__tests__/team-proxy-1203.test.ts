/**
 * Team 대리 접속(묶음 4) — 계약 · 단위(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-5 B · §25-10)
 *   계약 = 소스를 읽어 표와 대조(app.ts 마운트 접두어 ↔ PROXY_RULES · 발송 문 몸 칸 ↔ PROXY_SEND_DOORS · authenticate 한 줄 · 입장 세션 쓰기 연결).
 *   단위 = 갈래 판정 · 발송 지문 · 발송 표지. 기대값 = 설계서 표 · 손으로 적은 글자(코드로 다시 계산하지 않음).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import {
  PROXY_RULES, PROXY_SEND_DOORS, classifyProxyRequest, sendFingerprint, sendCheck, imageCountOf, proxySendTag, proxyTagHead, proxySendOutcome,
  type ProxyConfirmed,
} from '../team-proxy';

const src = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8');

describe('계약 — 갈래 표 ↔ app.ts', () => {
  it('app.ts 의 모든 app.use 문자열 접두어(배열 포함 · IDENTITY_RETURN_PATH) = PROXY_RULES 의 열쇠', () => {
    const app = src('app.ts');
    const found = new Set<string>();
    for (const m of app.matchAll(/app\.use\(\s*'([^']+)'/g)) found.add(m[1]);
    for (const m of app.matchAll(/app\.use\(\s*\[([^\]]+)\]/g)) for (const p of m[1].matchAll(/'([^']+)'/g)) found.add(p[1]);
    expect(app).toMatch(/app\.use\(IDENTITY_RETURN_PATH,/);
    const idPath = /export const IDENTITY_RETURN_PATH = '([^']+)'/.exec(src('utils/identity-return.ts'))?.[1];
    expect(idPath).toBe('/api/auth/identity/return');
    found.add(idPath!);
    expect(found.size).toBeGreaterThan(90);
    const missing = [...found].filter((p) => !(p.toLowerCase() in PROXY_RULES));
    expect(missing).toEqual([]);
  });
});

/** 핸들러 소스 범위(router.post('<경로>' 줄부터 다음 맨 앞 router. 줄 앞까지) */
function handlerSource(file: string, route: string): string {
  const lines = src(file).split('\n');
  const start = lines.findIndex((l) => l.startsWith(`router.post('${route}'`));
  expect(start, route).toBeGreaterThan(0);
  const end = lines.findIndex((l, i) => i > start && /^router\./.test(l));
  return lines.slice(start, end).join('\n');
}
/** 첫 `const { … } = req.body` 의 칸 이름(기본값 · 새 이름 · 주석 뺌) + 그 밖 req.body.X 읽기 */
function bodyFields(handler: string): Set<string> {
  const d = /const \{([\s\S]*?)\} = req\.body/.exec(handler);
  expect(d).not.toBeNull();
  const names = d![1].replace(/\/\/[^\n]*/g, '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.split(/[:=]/)[0].trim());
  for (const m of handler.matchAll(/req\.body\??\.(\w+)/g)) names.push(m[1]);
  return new Set(names);
}

describe('계약 — 발송 문 몸 칸 ↔ PROXY_SEND_DOORS', () => {
  const doors: Array<[string, string]> = [
    ['POST /api/campaigns/direct-send/commit', '/direct-send/commit'],
  ];
  it('발송 갈래 문 = /commit 하나뿐(한 번에 보내기 /direct-send · brand-send · 이메일 · DM · /:id/send 없음)', () => {
    expect(Object.keys(PROXY_SEND_DOORS).sort()).toEqual(doors.map((d) => d[0]).sort());
  });
  for (const [key, route] of doors) {
    it(`${key} — 핸들러가 읽는 몸 칸 = 글 칸 ∪ JSON 칸 ∪ 글 아닌 칸(빠짐 0 · 겹침 0)`, () => {
      const door = PROXY_SEND_DOORS[key];
      const listed = [...door.text, ...door.json, ...door.other];
      expect(new Set(listed).size).toBe(listed.length);
      expect(new Set(listed)).toEqual(bodyFields(handlerSource('routes/campaigns.ts', route)));
      expect(door.other).toContain(door.images);
      expect(door.other).toContain(door.tagField);
    });
  }
  it('/commit 정답 칸(손으로 옮겨 적음 · campaigns.ts /direct-send/commit 구조 분해)', () => {
    expect(bodyFields(handlerSource('routes/campaigns.ts', '/direct-send/commit'))).toEqual(new Set([
      'stagingId', 'msgType', 'subject', 'message', 'callback', 'sendChannel', 'adEnabled', 'scheduled', 'scheduledAt', 'splitEnabled',
      'splitCount', 'splitIntervalMinutes', 'useIndividualCallback', 'individualCallbackColumn', 'mmsImagePaths', 'dedupEnabled',
      'unsubFilterEnabled', 'kakaoBubbleType', 'kakaoSenderKey', 'kakaoTargeting', 'kakaoAttachmentJson', 'kakaoCarouselJson',
      'kakaoResendType', 'alimtalkTemplateCode', 'alimtalkVariableMap', 'alimtalkButtonJson', 'alimtalkNextType', 'alimtalkNextContents',
      'alimtalkNextSubject', 'fallbackIndividualCallback', 'signature', 'sendType', 'campaignName',
    ]));
  });
});

describe('계약 — 인증 · 입장 연결', () => {
  it('authenticate 안 대리 줄 = proxyGrantId 조건 한 줄뿐(그 밖 토큰은 지나지 않음)', () => {
    const auth = src('middlewares/auth.ts');
    const body = auth.slice(auth.indexOf('export const authenticate'), auth.indexOf('\n};', auth.indexOf('export const authenticate')));
    const hits = body.split('\n').filter((l) => /proxyGate|proxyGrantId/.test(l) && !/^\s*\/\//.test(l));
    expect(hits.map((l) => l.trim())).toEqual(['if (decoded.proxyGrantId !== undefined) return proxyGate(req, res, next, decoded);']);
    // 활동 갱신(세션 끝 늘리기)보다 앞 = 대리 세션 끝은 허가 끝
    expect(body.indexOf('return proxyGate(')).toBeLessThan(body.indexOf('last_activity_at + expires_at 갱신'));
    expect(body.indexOf('return proxyGate(')).toBeGreaterThan(body.indexOf('if (now > expiresAt)'));
  });
  it('enterGrant 세션 쓰기 = 잠금 연결(run)만 · 회전 · 앱 세션 일괄 끄기 호출 0', () => {
    const s = src('utils/team-proxy.ts');
    const body = s.slice(s.indexOf('export async function enterGrant'), s.indexOf('// ───', s.indexOf('export async function enterGrant')));
    const ends = [...body.matchAll(/endSessions\(([^,]+),/g)].map((m) => m[1].trim());
    expect(ends).toEqual(['{ query: run }']);
    expect(/createUserSession\(\{[\s\S]*?\}, \{ query: run \}\)/.test(body)).toBe(true);
    expect(s).not.toMatch(/rotateUserSession|invalidateAppSessions/);
  });
  it('team-proxy.ts 는 auth · routes · team-produce · login-issue 를 import 하지 않음(순환 0)', () => {
    const imports = [...src('utils/team-proxy.ts').matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.filter((p) => /middlewares|routes|team-produce|login-issue/.test(p))).toEqual([]);
  });
  it('generateToken 의 끝 시각 인자는 대리 입장만 넘김(그 밖 발급 자리 = 옛 그대로 인자 하나)', () => {
    const calls: string[] = [];
    for (const f of ['routes/auth.ts', 'utils/login-issue.ts', 'routes/team-proxy.ts']) {
      for (const m of src(f).matchAll(/generateToken\(([^;]*?)\)(;|,| \})/g)) calls.push(`${f}: ${m[1]}`);
    }
    const twoArg = calls.filter((c) => /, exp\)?$/.test(c) || /\(payload, exp\)/.test(c));
    expect(twoArg).toEqual(['routes/team-proxy.ts: payload, exp']);
  });
});

describe('갈래 판정 classifyProxyRequest', () => {
  const k = (m: string, p: string) => classifyProxyRequest(m, p);
  it('읽기 · 준비 · 시험 · 발송 · 금지', () => {
    expect(k('GET', '/api/customers')).toMatchObject({ kind: 'read', label: '고객 관리' });
    expect(k('HEAD', '/api/customers/123')).toMatchObject({ kind: 'read' });
    expect(k('POST', '/api/customers')).toMatchObject({ kind: 'forbidden', label: '고객 관리' });
    expect(k('POST', '/api/customers/filter')).toMatchObject({ kind: 'prepare' });
    expect(k('POST', '/api/customers/extractions/ab12/rows')).toMatchObject({ kind: 'prepare' });
    expect(k('DELETE', '/api/customers/ab12')).toMatchObject({ kind: 'forbidden' });
    expect(k('POST', '/api/campaigns/test-send')).toMatchObject({ kind: 'test' });
    expect(k('POST', '/api/campaigns/direct-send/commit')).toEqual({ kind: 'send', label: '캠페인', doorKey: 'POST /api/campaigns/direct-send/commit' });
    // 한 번에 보내기 = 캠페인 줄을 큐 적재 전에 넣어 재시작 판정이 「보냄」으로 닫을 수 있음 → 대신 작업에서 금지
    expect(k('POST', '/api/campaigns/direct-send')).toMatchObject({ kind: 'forbidden', label: '캠페인' });
    expect(k('POST', '/api/campaigns/0b5c/send')).toMatchObject({ kind: 'forbidden', label: '캠페인' });
    expect(k('POST', '/api/campaigns/brand-send')).toMatchObject({ kind: 'forbidden' });
    expect(k('POST', '/api/campaigns')).toMatchObject({ kind: 'forbidden' });
    expect(k('PUT', '/api/campaigns/0b5c/message')).toMatchObject({ kind: 'forbidden' });
    expect(k('POST', '/api/campaigns/0b5c/cancel')).toMatchObject({ kind: 'forbidden' });
  });
  it('express 와 같은 꼴 = 대소문자 · 끝 슬래시 하나 · 겹 슬래시 = 금지', () => {
    expect(k('post', '/API/Campaigns/Direct-Send/Commit/')).toEqual({ kind: 'send', label: '캠페인', doorKey: 'POST /api/campaigns/direct-send/commit' });
    expect(k('GET', '//api/customers')).toMatchObject({ kind: 'forbidden', label: '이 화면' });
    expect(k('POST', '/api/campaigns//direct-send/commit')).toMatchObject({ kind: 'forbidden' });
  });
  it('막힌 접두어 · 표에 없는 길 · 내려받기', () => {
    expect(k('GET', '/api/sender-registration')).toMatchObject({ kind: 'forbidden', label: '발신번호 등록' });
    expect(k('GET', '/api/admin/companies')).toMatchObject({ kind: 'forbidden', label: '관리자 기능' });
    expect(k('GET', '/api/admin/companies/ab12/plan-term')).toMatchObject({ kind: 'forbidden', label: '관리자 기능' });
    expect(k('GET', '/health')).toMatchObject({ kind: 'forbidden', label: '이 화면' });
    expect(k('GET', '/api/nothing-here')).toMatchObject({ kind: 'forbidden', label: '이 화면' });
    expect(k('GET', '/api/customers/export')).toEqual({ kind: 'forbidden', label: '내려받기', doorKey: 'GET /api/customers/export' });
    expect(k('GET', '/api/v1/results/campaigns/ab/download')).toMatchObject({ kind: 'forbidden', label: '내려받기' });
    expect(k('GET', '/api/balance/invoice/pdf')).toMatchObject({ kind: 'forbidden', label: '내려받기' });
    expect(k('GET', '/api/cafe24/oauth/start')).toMatchObject({ kind: 'forbidden', label: '내려받기' });
    expect(k('GET', '/api/address-books/list.xlsx')).toMatchObject({ kind: 'forbidden', label: '내려받기' });
    expect(k('GET', '/api/customers/profile')).toMatchObject({ kind: 'read' });
  });
  it('대신 작업 문 · 명단 · 이미지 스튜디오', () => {
    expect(k('GET', '/api/auth/team-proxy/state')).toMatchObject({ kind: 'read', label: '대신 작업' });
    expect(k('POST', '/api/auth/team-proxy/close')).toMatchObject({ kind: 'prepare' });
    expect(k('POST', '/api/auth/team-proxy/enter')).toMatchObject({ kind: 'forbidden' });
    expect(k('POST', '/api/team-proxy/items')).toMatchObject({ kind: 'prepare' });
    expect(k('POST', '/api/auth/change-password')).toMatchObject({ kind: 'forbidden', label: '계정' });
    expect(k('POST', '/api/auth/extend-session')).toMatchObject({ kind: 'forbidden' });
    expect(k('POST', '/api/auth/page-view')).toMatchObject({ kind: 'prepare' });
    expect(k('GET', '/api/upload/team-handoff')).toMatchObject({ kind: 'read', label: '명단 올리기' });
    expect(k('POST', '/api/upload/save')).toMatchObject({ kind: 'prepare' });
    expect(k('POST', '/api/image-studio/generate')).toMatchObject({ kind: 'prepare' });
    expect(k('POST', '/api/image-studio/trial/request')).toMatchObject({ kind: 'forbidden', label: '이미지 스튜디오' });
    expect(k('POST', '/api/image-studio/logo/use')).toMatchObject({ kind: 'forbidden' });
    expect(k('DELETE', '/api/image-studio/temp/ab12')).toMatchObject({ kind: 'prepare' });
    expect(k('DELETE', '/api/image-studio/ab12')).toMatchObject({ kind: 'forbidden' });
  });
});

describe('발송 지문 sendCheck', () => {
  const door = PROXY_SEND_DOORS['POST /api/campaigns/direct-send/commit'];
  const confirmed: ProxyConfirmed = { text: '봄 세일 안내\n오늘만 20%', subject: '봄 세일', imageCount: 0, textHash: '', sendAt: null, recipients: 10, title: '봄 세일' };
  const base = { stagingId: 's1', msgType: 'LMS', message: '봄 세일 안내\n오늘만 20%', subject: '봄 세일', callback: '0212345678' };
  it('글 · 제목이 컨펌과 같고 그 밖 글 칸 비음 = 통과 · 글 아닌 칸은 무엇이든 통과', () => {
    expect(sendCheck(door, base, confirmed)).toBe(true);
    expect(sendCheck(door, { ...base, scheduled: true, scheduledAt: '2026-12-04T01:00:00Z', adEnabled: true, splitEnabled: true }, confirmed)).toBe(true);
  });
  it('광고 표기 · 줄바꿈 꼴 · 폭 없는 글자 차이 = 같은 글', () => {
    expect(sendCheck(door, { ...base, message: '(광고)봄 세일 안내\r\n오늘만 20%\n무료수신거부 080-123-4567' }, confirmed)).toBe(true);
    expect(sendCheck(door, { ...base, message: '봄 세일​ 안내\n오늘만 20%  ' }, confirmed)).toBe(true);
  });
  it('알림톡 대체 글 · 대체 제목 · 카드 · 단추 · 템플릿 변수 · 템플릿 코드 중 하나라도 실림 = 다름', () => {
    expect(sendCheck(door, { ...base, alimtalkNextContents: '대체 글' }, confirmed)).toBe(false);
    expect(sendCheck(door, { ...base, alimtalkNextSubject: '대체 제목' }, confirmed)).toBe(false);
    expect(sendCheck(door, { ...base, kakaoCarouselJson: '[{"title":"카드"}]' }, confirmed)).toBe(false);
    expect(sendCheck(door, { ...base, kakaoAttachmentJson: { button: [{ name: '보기' }] } }, confirmed)).toBe(false);
    expect(sendCheck(door, { ...base, alimtalkButtonJson: [{ name: '보기' }] }, confirmed)).toBe(false);
    expect(sendCheck(door, { ...base, alimtalkVariableMap: { '#{이름}': '홍길동' } }, confirmed)).toBe(false);
    expect(sendCheck(door, { ...base, alimtalkTemplateCode: 'TPL01' }, confirmed)).toBe(false);
  });
  it('본문 끝 글자를 제목 · 대체 글로 옮김 = 다름 · 글 다름 = 다름', () => {
    expect(sendCheck(door, { ...base, message: '봄 세일 안내\n오늘만 20', subject: '봄 세일%' }, confirmed)).toBe(false);
    expect(sendCheck(door, { ...base, message: '봄 세일 안내\n오늘만 20', alimtalkNextContents: '%' }, confirmed)).toBe(false);
    expect(sendCheck(door, { ...base, message: '봄 세일 안내\n오늘만 30%' }, confirmed)).toBe(false);
    expect(sendCheck(door, { ...base, subject: '' }, confirmed)).toBe(false);
  });
  it('없음 · null · 빈 문자열 · {} · [] · "{}" · "[]" = 같은 지문', () => {
    const fp = (v: unknown) => sendFingerprint(door, { ...base, kakaoAttachmentJson: v, alimtalkNextContents: v === '{}' || v === '[]' ? '' : v });
    const want = sendFingerprint(door, base);
    for (const v of [undefined, null, '', {}, [], '{}', '[]', '  ']) expect(fp(v), JSON.stringify(v)).toBe(want);
  });
  it('이미지 장 수 다름 = 다름 · 같음 = 통과 · 배열 아닌 꼴 = 다름', () => {
    expect(sendCheck(door, { ...base, mmsImagePaths: ['/u/a.jpg'] }, confirmed)).toBe(false);
    expect(sendCheck(door, { ...base, mmsImagePaths: ['/u/a.jpg'] }, { ...confirmed, imageCount: 1 })).toBe(true);
    expect(sendCheck(door, { ...base, mmsImagePaths: ['/u/a.jpg', ''] }, { ...confirmed, imageCount: 1 })).toBe(true);
    expect(sendCheck(door, { ...base, mmsImagePaths: '/u/a.jpg' }, { ...confirmed, imageCount: 1 })).toBe(false);
    expect(imageCountOf(undefined)).toBe(0);
    expect(imageCountOf([])).toBe(0);
  });
});

describe('계약 — 올린 파일 주인(읽은 회사만 그 fileId 를 쓴다)', () => {
  const handler = (file: string, head: string) => {
    const s = src(file);
    const i = s.indexOf(head);
    expect(i, head).toBeGreaterThan(0);
    return s.slice(i, s.indexOf('\nrouter.', i + 1));
  };
  it('읽는 문 = 주인 표시(/parse · 수신거부 파싱 · 넘어온 명단)', () => {
    expect(handler('routes/upload.ts', "router.post('/parse'")).toMatch(/parseUploadedFile\(req\.file\.path, req\.query\.includeData === 'true', req\.user\?\.companyId\)/);
    expect(handler('routes/unsubscribes.ts', "router.post('/upload/parse'")).toMatch(/markUploadOwner\(path\.basename\(filePath\), companyId\)/);
    expect(src('routes/team-proxy.ts')).toMatch(/parseUploadedFile\(copy, false, companyId\)/);
  });
  it('fileId 를 받는 문 넷 = 파일을 읽기 전에 uploadOwnedBy', () => {
    for (const [file, head, use] of [
      ['routes/upload.ts', "router.post('/validate-mapping'", 'XLSX.readFile'],
      ['routes/upload.ts', "router.post('/save'", 'redis.get(`upload:${fileId}:meta`)'],
      ['routes/upload.ts', "router.get('/progress/:fileId'", 'redis.get(`upload:${fileId}:progress`)'],
      ['routes/unsubscribes.ts', "router.post('/upload',", 'parseUnsubFileToGrid'],
    ] as const) {
      const h = handler(file, head);
      expect(h.indexOf('uploadOwnedBy('), head).toBeGreaterThan(0);
      expect(h.indexOf('uploadOwnedBy('), head).toBeLessThan(h.indexOf(use));
    }
  });
});

describe('대신 작업 탭 저장소(프론트 utils/team-proxy-mode)', () => {
  /** 브라우저 저장소 흉내(Map) */
  const mem = (): Storage => {
    const m = new Map<string, string>();
    return {
      get length() { return m.size; },
      key: (i: number) => [...m.keys()][i] ?? null,
      getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
      setItem: (k: string, v: string) => { m.set(k, String(v)); },
      removeItem: (k: string) => { m.delete(k); },
      clear: () => m.clear(),
    } as Storage;
  };
  const fakeWin = () => {
    const listeners: Array<{ fn: (e: any) => void; capture: boolean }> = [];
    const win: any = {
      sessionStorage: mem(),
      addEventListener: (t: string, fn: any, capture: boolean) => { if (t === 'storage') listeners.push({ fn, capture }); },
      removeEventListener: (t: string, fn: any) => { const i = listeners.findIndex((l) => l.fn === fn); if (i >= 0) listeners.splice(i, 1); },
    };
    Object.defineProperty(win, 'localStorage', { value: mem(), configurable: true, enumerable: true });
    return { win, listeners };
  };

  it('입장 전 = 브라우저 저장소 · 입장 = 그 탭 sessionStorage 접두사 칸 · 끝 = 지우고 되돌림', async () => {
    const m = await import('../../../../frontend/src/utils/team-proxy-mode');
    const { win, listeners } = fakeWin();
    const shared = win.localStorage as Storage;
    shared.setItem('token', 'staff-token');
    expect(m.installProxyTabStorage(win)).toBe(false);   // 표시 없음 = 그대로
    expect(win.localStorage).toBe(shared);

    expect(m.enterProxyTab(win)).toBe(true);
    expect(win.localStorage).not.toBe(shared);
    expect(win.localStorage.getItem('token')).toBeNull();
    win.localStorage.setItem('token', 'proxy-token');
    win.localStorage.setItem('user', '{"id":1}');
    expect(shared.getItem('token')).toBe('staff-token');   // 다른 탭 로그인 그대로
    expect(win.sessionStorage.getItem('hanjul:proxy-tab:token')).toBe('proxy-token');
    expect(win.localStorage.length).toBe(2);
    expect([win.localStorage.key(0), win.localStorage.key(1)].sort()).toEqual(['token', 'user']);
    win.sessionStorage.setItem('ai-line-run', 'x');   // 탭 자료(접두사 없음)는 셈에 안 듦
    expect(win.localStorage.length).toBe(2);

    // 다른 탭의 브라우저 저장소 알림 = 막음(포착 단계) · 그 밖 = 통과
    expect(listeners).toHaveLength(1);
    expect(listeners[0].capture).toBe(true);
    let stopped = 0;
    listeners[0].fn({ storageArea: shared, stopImmediatePropagation: () => { stopped++; } });
    listeners[0].fn({ storageArea: win.sessionStorage, stopImmediatePropagation: () => { stopped++; } });
    expect(stopped).toBe(1);

    // 새로 고침 = 표시가 남아 다시 바꿈(이미 바꾼 상태면 그대로 true)
    expect(m.installProxyTabStorage(win)).toBe(true);

    m.leaveProxyTab(win);
    expect(win.localStorage).toBe(shared);
    expect(win.sessionStorage.getItem('hanjul:proxy-tab:token')).toBeNull();
    expect(win.sessionStorage.getItem('hanjul:proxy-tab')).toBeNull();
    expect(win.sessionStorage.getItem('ai-line-run')).toBe('x');
    expect(listeners).toHaveLength(0);
    expect(m.installProxyTabStorage(win)).toBe(false);
  });

  it('저장소를 못 바꾸는 브라우저 = 입장 거절 · 표시 남기지 않음', async () => {
    const m = await import('../../../../frontend/src/utils/team-proxy-mode');
    const win: any = { sessionStorage: mem(), addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(win, 'localStorage', { value: mem(), configurable: false });
    expect(m.enterProxyTab(win)).toBe(false);
    expect(win.sessionStorage.getItem('hanjul:proxy-tab')).toBeNull();
  });

  it('main.tsx 첫 import = proxy-tab-boot(다른 모듈이 저장소를 읽기 전)', () => {
    const main = readFileSync(join(__dirname, '../../../../frontend/src/main.tsx'), 'utf8');
    expect(main.split('\n').find((l) => l.startsWith('import'))).toMatch(/^import '\.\/proxy-tab-boot'/);
  });
});

describe('발송 표지 proxySendTag', () => {
  const claim = 'abcdef12-3456-4789-8abc-def012345678';
  it('머리 = 「[Team 잡기 id 앞 8자]」 15자 · 제목 공백 접기 · 150자 · 끝 공백 없음', () => {
    expect(proxyTagHead(claim)).toBe('[Team abcdef12]');
    expect(proxyTagHead(claim)).toHaveLength(15);
    expect(proxySendTag('  봄   세일  ', claim)).toBe('[Team abcdef12] 봄 세일');
    expect(proxySendTag('', claim)).toBe('[Team abcdef12]');
    const title = `${'가'.repeat(149)} 나머지`;   // 150번째 = 공백
    const tag = proxySendTag(title, claim);
    expect(tag).toBe(`[Team abcdef12] ${'가'.repeat(149)}`);
    expect(tag.slice(0, 15)).toBe('[Team abcdef12]');
  });
});

describe('발송 결말 proxySendOutcome(종결을 쓰는 쪽의 사실이 주인)', () => {
  // 정답표 = direct-send-worker 종결(send_phase sent · status = 적재 0 failed / 예약 scheduled / 그 밖 completed) ·
  //   취소 = cancel-settle.settleCancelOutcome(큐를 떠난 행 0 = cancelled · 하나라도 떠남 = completed) · 활성화 실패 send_phase failed ·
  //   캠페인 없음 = 핸들러가 끝났으면 만들지 않은 것(released) · 도는 중이면 아직 만들기 전일 수 있음(pending)
  const rows: Array<[{ send_phase: string | null; status: string | null } | undefined, boolean, string]> = [
    [undefined, true, 'released'],
    [undefined, false, 'pending'],
    [{ send_phase: 'failed', status: 'failed' }, true, 'released'],
    [{ send_phase: 'sent', status: 'failed' }, true, 'released'],
    [{ send_phase: 'sent', status: 'completed' }, true, 'sent'],
    [{ send_phase: 'sent', status: 'completed' }, false, 'sent'],
    [{ send_phase: 'sent', status: 'scheduled' }, true, 'sent'],
    [{ send_phase: 'sent', status: 'cancelled' }, true, 'released'],
    [{ send_phase: 'preparing', status: 'sending' }, true, 'pending'],
    [{ send_phase: 'queued', status: 'sending' }, true, 'pending'],
    [{ send_phase: 'processing', status: 'sending' }, false, 'pending'],
  ];
  for (const [row, ended, want] of rows) it(`${JSON.stringify(row)} · 핸들러 끝 ${ended} → ${want}`, () => expect(proxySendOutcome(row, ended)).toBe(want));
});

describe('계약 — 운영 Team 스위치 = switchTeamBridge(대리 허가 잠금 안)', () => {
  it('routes 의 setTeamBridge 호출 0 · 슈퍼관리자 스위치 문 = switchTeamBridge', () => {
    const dir = join(__dirname, '..', '..', 'routes');
    const hits = readdirSync(dir).filter((f) => f.endsWith('.ts')).filter((f) => /setTeamBridge\(/.test(readFileSync(join(dir, f), 'utf8')));
    expect(hits).toEqual([]);
    expect(src('routes/team-bridge.ts')).toMatch(/await switchTeamBridge\(/);
  });
});
