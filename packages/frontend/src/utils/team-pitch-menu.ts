/**
 * ★ 2026-12-16 Team 한줄로 제안 페이지 헤더 메뉴 — 보일지 · 열기. 판정은 서버 한 곳(backend utils/team-pitch.ts teamPitchAccess).
 *   보임 = 켠 업체 · 제한 계정(psy5868)은 사무실 IP 이거나 외부 허용이 켜졌을 때만. 모르면(실패 · 시간 제한) 안 그린다.
 *   다시 묻기 = 창으로 돌아올 때 · 네트워크가 다시 붙을 때 · 1분마다(보이는 동안) · 열기가 거절됐을 때 — 켠 채 둔 탭이 사무실 밖으로 나가거나
 *   업체가 꺼져도 메뉴가 남지 않게(Codex 1R #3). 열기 = 서버가 주는 1분짜리 한 번 쓰는 주소를 새 창으로(서버가 그 순간 다시 판정한다).
 */
import { useEffect, useState } from 'react';
import { fetchJson, sendJson } from './dashboard-live';

const RECHECK = 'team-pitch-menu-recheck';
const RECHECK_MS = 60_000;

export function useTeamPitchMenu(): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let alive = true;
    let turn = 0;
    const check = () => {
      if (document.visibilityState === 'hidden') return;
      const my = ++turn;
      void fetchJson('/api/team-pitch/menu').then((r) => { if (alive && my === turn) setVisible(r.ok && r.body?.visible === true); });
    };
    check();
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    const timer = window.setInterval(check, RECHECK_MS);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    window.addEventListener(RECHECK, check);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      window.removeEventListener(RECHECK, check);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return visible;
}

/**
 * 새 창으로 연다 — 누른 순간 빈 창을 먼저 열어 둔다(응답을 기다린 뒤 열면 팝업 차단에 걸린다).
 * 창을 못 열면(차단) 지금 창에서 연다. 실패하면 열어 둔 창을 닫고 메뉴를 다시 묻게 하고 안내 문장을 돌려준다(성공 = null).
 */
export async function openTeamPitch(): Promise<string | null> {
  const win = window.open('', '_blank');
  const r = await sendJson('/api/team-pitch/open', { method: 'POST' });
  const url = r.ok && typeof r.body?.url === 'string' && r.body.url.startsWith('/api/team-pitch/view/') ? r.body.url : null;
  if (!url) {
    win?.close();
    window.dispatchEvent(new Event(RECHECK));
    return typeof r.body?.error === 'string' ? r.body.error : '페이지를 열지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
  }
  if (win) win.location.href = url; else window.location.href = url;
  return null;
}
