/**
 * ★ 2026-12-16 Team 한줄로 제안 페이지 — 슈퍼관리자 화면(대표 전용 = 감시 기록 권한 · 서버 문 /api/admin/team-pitch).
 *   고객사 목록 = 「제안 메뉴 켜기 · 끄기」(켠 업체의 hanjul.ai 헤더에 메뉴가 생긴다)
 *   감시 기록 = 외부 IP 허용(제한 계정 · 끌 때까지 그대로) · 켠 업체 · 열람 · 막힘 · 시도 기록(무엇 · 업체 · 계정 · IP · 주인 · 기기) · 머문 시간과 본 칸
 *   「무엇」 글자 = 서버가 정한 값 그대로(utils/team-pitch.ts loadTeamPitchOpens) · 화면은 색만 고른다
 *   판정 · 저장 = backend utils/team-pitch.ts. 못 읽으면(권한 없음) 단추 · 칸을 그리지 않는다.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import PublicVisitsSection from './PublicVisitsSection';
import { formatKstMonthDayTime } from '../../utils/formatDate';
import { AdminDetailModal, AdminPill, AdminSegmented, AdminLongText, ADMIN_BTN, ADMIN_BTN_PRIMARY, ADMIN_BTN_SM, ADMIN_TABLE_ONELINE } from './ui/admin-ui';

const BASE = '/api/admin/team-pitch';
function authHeaders(json = false): Record<string, string> {
  return { ...(json ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${localStorage.getItem('token')}` };
}

interface Settings {
  companyIds: string[];
  companies: Array<{ id: string; name: string }>;
  externalAllow: boolean;
  restrictedIds: string[];
  pageUpdatedAt: string | null;
}

/**
 * 설정 — 못 읽으면 null(권한 없음 · 서버가 설정 파일을 못 읽음 · 오류 = 단추 · 칸 숨김 · 「꺼짐」으로 그리지 않는다).
 * 늦게 온 앞 요청의 답은 버린다(마지막 요청의 답만 · 연달아 바꿀 때 옛 값이 새 값을 덮지 않게 · Codex 2R #3).
 */
export function useTeamPitchSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const my = ++turn.current;
    let next: Settings | null = null;
    try {
      const r = await fetch(`${BASE}/settings`, { headers: authHeaders() });
      const d = await r.json().catch(() => null);
      next = r.ok && Array.isArray(d?.companyIds) ? d : null;
    } catch {
      next = null;
    }
    if (my === turn.current) setSettings(next);
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { settings, reload };
}

export function TeamPitchButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={ADMIN_BTN_SM}>{on ? '제안 메뉴 끄기' : '제안 메뉴 켜기'}</button>;
}

export function TeamPitchModal({ company, on, onClose, onDone, showAlert }: {
  company: { id: string; company_name: string };
  on: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
  showAlert: (title: string, message: string, variant?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const [busy, setBusy] = useState(false);
  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fetch(`${BASE}/companies/${company.id}`, { method: 'PUT', headers: authHeaders(true), body: JSON.stringify({ enabled: !on }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || typeof d.enabled !== 'boolean') throw new Error(d.error || '설정을 바꾸지 못했습니다.');
      await onDone();
      showAlert(d.enabled ? '제안 메뉴 켬' : '제안 메뉴 끔', d.enabled
        ? `${company.company_name} 계정의 hanjul.ai 헤더에 「Team 한줄로」 메뉴가 생깁니다. 열 때마다 기록이 남습니다.`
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
          : '이 회사 계정이 hanjul.ai 헤더의 「Team 한줄로」 메뉴로 제안 페이지를 열 수 있습니다. 열 때마다 계정, IP, 기기, 머문 시간이 「감시 기록」에 남습니다.'}
      </p>
    </AdminDetailModal>
  );
}

interface OpenRow {
  at: string; type: 'open' | 'blocked' | 'signal'; kind: string; what: string;
  company: string; loginId: string; ip: string; issuedIp: string; owner: string; device: string;
  office: boolean; restricted: boolean; externalAllow: boolean; offHours: boolean; alerted: boolean;
}
const WHAT_TONE = { open: 'green', blocked: 'rose', signal: 'amber' } as const;
const DAY_OPTIONS = [{ key: '1', label: '오늘' }, { key: '7', label: '7일' }, { key: '30', label: '30일' }, { key: '90', label: '90일' }] as const;
const VISITS_URL = (days: number) => `${BASE}/visits?days=${days}`;

/** 감시 기록 화면 맨 위 칸 — 외부 IP 허용 · 켠 업체 · 열린 기록 · 머문 시간 */
export function TeamPitchWatchSection() {
  const { settings, reload } = useTeamPitchSettings();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [days, setDays] = useState<'1' | '7' | '30' | '90'>('7');
  const [opens, setOpens] = useState<{ days: number; rows: OpenRow[]; truncated: boolean } | null>(null);
  const [opensErr, setOpensErr] = useState('');
  const turn = useRef(0);

  useEffect(() => {
    if (!settings) return;
    const my = ++turn.current;
    setOpensErr('');
    void fetch(`${BASE}/opens?days=${days}`, { headers: authHeaders() })
      .then(async (r) => ({ r, d: await r.json().catch(() => null) }))
      .then(({ r, d }) => {
        if (my !== turn.current) return;
        if (!r.ok || !d?.success) { setOpensErr(d?.error || '기록을 불러오지 못했습니다.'); return; }
        setOpens({ days: d.days, rows: d.rows, truncated: d.truncated === true });
      })
      .catch(() => { if (my === turn.current) setOpensErr('기록을 불러오지 못했습니다.'); });
  }, [days, settings]);

  // 설정을 못 읽으면 값 · 단추는 그리지 않는다. 다만 방금 바꾸기가 실패했다면 그 안내는 남긴다(지금 상태를 모른다는 것까지 · Codex 3R #2)
  if (!settings) {
    if (!err) return null;
    return (
      <div role="alert" className="bg-white rounded-xl border border-rose-200 mb-4 px-5 py-4">
        <p className="text-sm font-semibold text-gray-900">Team 제안 페이지</p>
        <p className="text-xs text-rose-600 mt-1 break-keep">{err} 지금은 설정을 읽지 못해 외부 IP 허용이 켜져 있는지 확인할 수 없습니다. 잠시 뒤 이 화면을 다시 열어 확인해 주세요.</p>
      </div>
    );
  }

  async function toggleExternal() {
    if (busy || !settings) return;
    setBusy(true);
    setErr('');
    try {
      const r = await fetch(`${BASE}/external`, { method: 'PUT', headers: authHeaders(true), body: JSON.stringify({ allow: !settings.externalAllow }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || typeof d.externalAllow !== 'boolean') throw new Error(d.error || '설정을 바꾸지 못했습니다.');
      await reload();
    } catch (e: any) {
      setErr(e?.message || '설정을 바꾸지 못했습니다.');
      await reload();   // 서버는 바꿨는데 답만 끊겼을 수 있다 — 서버 값을 다시 읽어 그린다(Codex 1R #1)
    } finally {
      setBusy(false);
    }
  }

  const shown = opens && String(opens.days) === days ? opens : null;
  const who = settings.restrictedIds.join(', ') || '없음';
  return (
    <div className="bg-white rounded-xl border overflow-hidden mb-4">
      <div className="px-5 py-4 border-b flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900">Team 제안 페이지</p>
          <p className="text-xs text-gray-500 mt-0.5 break-keep">
            켠 업체의 hanjul.ai 헤더에 「Team 한줄로」 메뉴가 생깁니다. {who} 계정은 사무실 IP 에서만 보이고, 외부 IP 허용을 켜 둔 동안은 밖에서도 보입니다.
            {settings.pageUpdatedAt ? ` 페이지 올린 때 ${formatKstMonthDayTime(settings.pageUpdatedAt)}.` : ' 아직 서버에 페이지가 없습니다.'}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.externalAllow}
          disabled={busy}
          onClick={() => void toggleExternal()}
          className={`shrink-0 h-10 px-4 rounded-lg text-sm font-semibold border transition-colors disabled:opacity-50 ${settings.externalAllow ? 'bg-amber-50 border-amber-300 text-amber-800' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}
        >
          외부 IP 허용 {settings.externalAllow ? '켜짐 · 끄기' : '꺼짐 · 켜기'}
        </button>
      </div>
      {err && <p className="px-5 py-2 text-xs text-rose-600 border-b">{err}</p>}
      <div className="px-5 py-3 border-b flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-gray-500 mr-1">켠 업체</span>
        {settings.companies.length === 0 ? <span className="text-xs text-gray-400">없음 · 고객사 관리에서 「제안 메뉴 켜기」</span>
          : settings.companies.map((c) => <AdminPill key={c.id} tone="green">{c.name}</AdminPill>)}
      </div>
      <div className="px-5 pt-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-gray-900">열람 · 막힘 · 시도 기록</p>
          <p className="text-[12px] text-gray-500 mt-0.5 break-keep">막힘 = 다른 IP 에서 주소를 쓰거나 꺼진 뒤에 열려 한 것 · 시도 = 페이지에서 저장, 인쇄, 복사, 우클릭을 누른 것(모두 막힘)</p>
        </div>
        <AdminSegmented value={days} options={DAY_OPTIONS} onChange={setDays} />
      </div>
      <div className="overflow-x-auto mt-2">
        <table className={`w-full text-sm ${ADMIN_TABLE_ONELINE}`}>
          <thead className="bg-gray-50 text-gray-500">
            <tr>{['시각', '무엇', '업체', '계정', 'IP', '주인', '기기'].map((h) => <th key={h} className="px-4 py-2.5 text-left font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>
            {opensErr && <tr><td colSpan={7} className="px-4 py-8 text-center text-rose-600 !whitespace-normal">{opensErr}</td></tr>}
            {!opensErr && !shown && <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-400">불러오는 중...</td></tr>}
            {!opensErr && shown && shown.rows.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-400">이 기간에 남은 기록이 없습니다.</td></tr>}
            {!opensErr && shown?.rows.map((o, i) => (
              <tr key={`${o.at}-${i}`} className="border-t">
                <td className="px-4 py-2.5 tabular-nums text-gray-600">{formatKstMonthDayTime(o.at)}{o.offHours && <span className="ml-1.5"><AdminPill tone="amber">시간 외</AdminPill></span>}</td>
                <td className="px-4 py-2.5"><AdminPill tone={WHAT_TONE[o.type] ?? 'green'}>{o.what || '-'}</AdminPill>{o.alerted && <span className="ml-1.5 text-[12px] text-rose-600" title="대표 번호로 알리는 대상입니다. 같은 일은 30분에 한 번만 보냅니다.">문자 대상</span>}</td>
                <td className="px-4 py-2.5 text-gray-900"><AdminLongText text={o.company || '-'} max={180} /></td>
                <td className="px-4 py-2.5">{o.loginId}{o.restricted && <span className="ml-1.5"><AdminPill tone="rose">제한 계정</AdminPill></span>}</td>
                <td className="px-4 py-2.5 tabular-nums">
                  {o.ip}{o.office ? <span className="ml-1.5"><AdminPill>사무실</AdminPill></span> : o.restricted && o.type === 'open' ? <span className="ml-1.5"><AdminPill tone="amber">외부 허용</AdminPill></span> : null}
                  {o.issuedIp && o.issuedIp !== o.ip && <span className="ml-1.5 text-[12px] text-gray-500">받은 IP {o.issuedIp}</span>}
                </td>
                <td className="px-4 py-2.5 text-gray-700"><AdminLongText text={o.owner || '-'} max={220} /></td>
                <td className="px-4 py-2.5 text-gray-700"><AdminLongText text={o.device || '-'} max={160} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown?.truncated && <p className="px-5 py-2 text-[12px] text-gray-500">최근 {shown.rows.length.toLocaleString()}건만 보여요.</p>}
      <div className="px-5 pb-5">
        <PublicVisitsSection url={VISITS_URL} titleId="team-pitch-visits" title="머문 시간과 본 칸" migrationNote="방문 기록 표가 아직 없습니다." />
      </div>
    </div>
  );
}
