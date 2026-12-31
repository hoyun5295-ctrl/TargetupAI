/**
 * 로그인 화면 연말 · 신년 인사 창 (★2026-12-31 Harold 「연말 인사 팝업을 올리고 자동으로 오늘밤 12시에 … 내려가고 … 신년 인사 팝업 올라가도록」)
 *
 * 못 박는 것
 *   1. 연말 = 2027-01-01 00:00(한국) 전 · 신년 = 그 순간부터 2027-01-09 00:00 전(= 01-08 밤 12시까지) · 그 뒤 = 없음(약관 · 인증 안내 창이 돌아온다).
 *   2. 「오늘 하루 보지 않기」 = 그 인사 · 그날만. 연말 인사를 숨겨도 신년 인사는 뜬다.
 *   3. 고객이 읽는 글 = 가운뎃점 · 줄표 · 모델명 0 · 해 이름과 한자가 맞다.
 * 자정에 바뀌는 것 · 쪽 자리 · 포커스는 DOM 시험 도구가 없어 화면 실측(1231)과 아래 소스 계약이 지킨다.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import React from '../../../../frontend/node_modules/react';
import { renderToStaticMarkup } from '../../../../frontend/node_modules/react-dom/server';
import { hideLoginGreetingToday, isLoginGreetingHiddenToday, loginGreetingAt } from '../../../../frontend/src/constants/loginGreeting';
import LoginGreetingModal from '../../../../frontend/src/components/LoginGreetingModal';

const fe = (...p: string[]) => readFileSync(join(__dirname, '..', '..', '..', '..', 'frontend', 'src', ...p), 'utf8').replace(/\r\n/g, '\n');
const kst = (s: string) => new Date(`${s}+09:00`).getTime();
const at = (s: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(kst(s)); };

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('로그인 인사 창(1231)', () => {
  it('바뀌는 시각 = 한국 자정 · 연말 → 신년 → 없음', () => {
    const NEW = kst('2027-01-01T00:00:00'), END = kst('2027-01-09T00:00:00');
    expect(loginGreetingAt(kst('2026-12-31T12:00:00'))).toBe('end');
    expect(loginGreetingAt(NEW - 1)).toBe('end');
    expect(loginGreetingAt(NEW)).toBe('new');
    expect(loginGreetingAt(END - 1)).toBe('new');
    expect(loginGreetingAt(END)).toBeNull();
    expect(loginGreetingAt(kst('2027-12-31T12:00:00'))).toBeNull();
  });

  it('「오늘 하루 보지 않기」 = 그 인사 · 그날만', () => {
    const box = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => { box.set(k, v); } });
    at('2026-12-31T23:50:00');
    expect(isLoginGreetingHiddenToday('end')).toBe(false);
    hideLoginGreetingToday('end');
    expect(isLoginGreetingHiddenToday('end')).toBe(true);
    // 약관 · 인증 안내 창의 숨김 값은 건드리지 않는다(이미 그 창을 숨긴 분에게도 인사는 뜬다)
    expect(box.has('loginPolicyNoticeHiddenOn')).toBe(false);
    at('2027-01-01T00:00:00');
    expect(isLoginGreetingHiddenToday('new')).toBe(false);
    hideLoginGreetingToday('new');
    expect(isLoginGreetingHiddenToday('new')).toBe(true);
    at('2027-01-02T00:00:00');
    expect(isLoginGreetingHiddenToday('new')).toBe(false);
  });

  it('저장이 막힌 브라우저에서도 창이 뜨고 숨기기가 깨지지 않는다', () => {
    const no = () => { throw new Error('blocked'); };
    vi.stubGlobal('localStorage', { getItem: no, setItem: no });
    expect(isLoginGreetingHiddenToday('end')).toBe(false);
    expect(() => hideLoginGreetingToday('end')).not.toThrow();
  });

  it.each([
    ['end', '2026', '병오년', '丙午年', '고생 많으셨습니다', '내년에는 꼭 한번 경험해 보시길 바랍니다.'],
    ['new', '2027', '정미년', '丁未年', '복 많이 받으세요', '새해에는 꼭 한번 경험해 보시길 바랍니다.'],
  ] as const)('%s 창 = 해 이름 · 한자 · 인사 · 기능 다섯 줄 · 바깥 문구 규칙', (kind, year, name, hanja, hello, close) => {
    const html = renderToStaticMarkup(React.createElement(LoginGreetingModal, { kind, takeFocus: true, onClose: () => {} }));
    const read = html.replace(/<style>[\s\S]*?<\/style>/g, '');
    const text = read.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    for (const s of [year, name, hello, close, '한줄로 임직원 드림', '오늘 하루 보지 않기', '확인']) expect(text).toContain(s);
    expect(read).toContain(`aria-label="${hanja}"`);
    expect(read.match(/<dt/g)).toHaveLength(5);
    const seen = text + (read.match(/(?:aria-label|alt)="[^"]*"/g) || []).join(' ');
    expect(seen).not.toMatch(/[·—]/);
    expect(seen).not.toMatch(/Claude|GPT|Anthropic|Opus|Sonnet|Haiku/i);
  });

  it('로그인 화면 = 인사 기간에는 인사 창 자리 · 슈퍼관리자 화면과 문의로 온 방문 제외 · 열어 둔 화면도 시각에 바뀐다', () => {
    const login = fe('pages', 'LoginPage.tsx');
    expect(login).toContain('useState(() => (isSuperAdminOnly || cameForInquiry ? null : loginGreetingAt()))');
    expect(login).toContain('window.setInterval(() => setGreeting(loginGreetingAt()), 1000)');
    // 인사를 닫은(숨긴) 화면에서 기간이 끝나도 약관 창이 갑자기 떠 입력 초점을 뺏지 않는다(Codex 1R) — 다음 방문부터 종전대로
    expect(login).toContain('{!greeting && !closedGreeting && showPolicyNotice && <LoginPolicyNoticeModal');
    expect(login).toContain('{greeting && closedGreeting !== greeting && !showMaintenanceNotice && (');
  });
});
