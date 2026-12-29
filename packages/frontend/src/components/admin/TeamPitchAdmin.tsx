/**
 * ★ 2026-12-16 Team 한줄로 제안 페이지 — 슈퍼관리자 화면(대표 전용 = 감시 기록 권한 · 서버 문 /api/admin/team-pitch).
 *   ★ 2026-12-29 C217 켜기 · 끄기 = 대표 · suran(서버 isTeamPitchSwitcher) · 열람 기록 · 외부 IP 허용 = 대표만(watcher)
 *   고객사 목록 = 「제안 메뉴 켜기 · 끄기」(켠 업체의 hanjul.ai 헤더에 메뉴가 생긴다)
 *   외부 IP 허용 · 켠 업체 · 열람 기록 = 「제안 감시」(PitchWatchTab.tsx · ★1224 C209) — 이 파일은 켜기 · 끄기 단추와 설정 읽기만
 *   판정 · 저장 = backend utils/team-pitch.ts. 못 읽으면(권한 없음) 단추 · 칸을 그리지 않는다.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminDetailModal, ADMIN_BTN, ADMIN_BTN_PRIMARY, ADMIN_BTN_SM } from './ui/admin-ui';

export const TEAM_PITCH_API = '/api/admin/team-pitch';
export function teamPitchHeaders(json = false): Record<string, string> {
  return { ...(json ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${localStorage.getItem('token')}` };
}

/** watcher = 감시 권한(대표) — 켜고 끄기만 하는 계정에는 켠 업체 id 만 온다 */
type Settings = { watcher: false; companyIds: string[] } | WatcherSettings;
interface WatcherSettings {
  watcher: true;
  companyIds: string[];
  companies: Array<{ id: string; name: string }>;
  externalAllow: boolean;
  restrictedIds: string[];
  pageUpdatedAt: string | null;
}

/**
 * 설정 — 못 읽으면 null(권한 없음 · 서버가 설정 파일을 못 읽음 · 오류 = 단추 · 칸 숨김 · 「꺼짐」으로 그리지 않는다).
 * failed = 읽어 보았는데 못 읽음(불러오는 중과 구분).
 * 늦게 온 앞 요청의 답은 버린다(마지막 요청의 답만 · 연달아 바꿀 때 옛 값이 새 값을 덮지 않게 · Codex 2R #3).
 */
export function useTeamPitchSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [failed, setFailed] = useState(false);
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const my = ++turn.current;
    let next: Settings | null = null;
    try {
      const r = await fetch(`${TEAM_PITCH_API}/settings`, { headers: teamPitchHeaders() });
      const d = await r.json().catch(() => null);
      next = r.ok && Array.isArray(d?.companyIds) ? d : null;
    } catch {
      next = null;
    }
    if (my === turn.current) { setSettings(next); setFailed(!next); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { settings, failed, reload };
}

export function TeamPitchButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={ADMIN_BTN_SM}>{on ? '제안 메뉴 끄기' : '제안 메뉴 켜기'}</button>;
}

export function TeamPitchModal({ company, on, watcher, onClose, onDone, showAlert }: {
  company: { id: string; company_name: string };
  on: boolean;
  /** 감시 권한 — 없으면 열람 기록 이야기를 싣지 않는다(감시 화면은 대표만) */
  watcher: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
  showAlert: (title: string, message: string, variant?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fetch(`${TEAM_PITCH_API}/companies/${company.id}`, { method: 'PUT', headers: teamPitchHeaders(true), body: JSON.stringify({ enabled: !on }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || typeof d.enabled !== 'boolean') throw new Error(d.error || '설정을 바꾸지 못했습니다.');
      await onDone();
      showAlert(d.enabled ? '제안 메뉴 켬' : '제안 메뉴 끔', d.enabled
        ? `${company.company_name} 계정의 hanjul.ai 헤더에 「Team 한줄로」 메뉴가 생깁니다.${watcher ? ' 열 때마다 기록이 남습니다.' : ''}`
        : `${company.company_name} 계정의 헤더에서 「Team 한줄로」 메뉴가 사라집니다.`, 'success');
    } catch (e: any) {
      showAlert('오류', e?.message || '설정을 바꾸지 못했습니다.', 'error');
      await onDone();   // 서버는 바꿨는데 답만 끊겼을 수 있다 — 창을 닫고 서버 값을 다시 읽어 단추를 그린다(Codex 1R #1)
    }
  }
  return (
    <AdminDetailModal
      title={`${on ? 'Team 제안 메뉴 끄기' : 'Team 제안 메뉴 켜기'} · ${company.company_name}`}
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={ADMIN_BTN} disabled={busy} onClick={onClose}>취소</button>
          <button type="button" className={ADMIN_BTN_PRIMARY} disabled={busy} onClick={() => void submit()}>{busy ? '바꾸는 중…' : on ? '끄기' : '켜기'}</button>
        </div>
      }
    >
      <p className="text-[13px] text-gray-700 leading-relaxed break-keep">
        {on
          ? '이 회사 계정의 헤더에서 「Team 한줄로」 메뉴가 사라지고, 이미 받은 주소로도 더는 열리지 않습니다.'
          : `이 회사 계정이 hanjul.ai 헤더의 「Team 한줄로」 메뉴로 제안 페이지를 열 수 있습니다.${watcher ? ' 열 때마다 계정, IP, 기기, 본 곳과 누른 것이 「제안 감시」에 남습니다.' : ''}`}
      </p>
    </AdminDetailModal>
  );
}
