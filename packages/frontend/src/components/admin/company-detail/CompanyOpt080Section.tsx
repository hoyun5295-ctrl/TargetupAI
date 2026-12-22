/**
 * CompanyOpt080Section — 슈퍼관리자 회사 상세 「080 수신거부 연동」(★ 2026-12-22 C201 ④ · 설계서 docs/2026-12-22-c201-five-tickets-design.md §5 D4)
 *   회사 자동연동 켜고 끄기 + 계정마다 어느 번호로 나가는지. 값은 자기 GET 으로 읽고 PUT 으로 쓴다(회사 편집 상태 타입을 넓히지 않는다 · SpamDiagSwitch 와 같은 방식).
 *   번호 바꾸기 = 회사 번호는 위 「080 수신거부번호」 칸 · 계정 번호는 사용자 수정 창.
 */
import { useEffect, useState } from 'react';
import { AdminPill, AdminSection, ADMIN_TABLE_ONELINE } from '../ui/admin-ui';
import { formatPhoneNumber } from '../../../utils/formatDate';

type AlertFn = (title: string, message: string, variant?: 'success' | 'error' | 'warning' | 'info') => void;
interface Opt080State {
  number: string;
  autoSync: boolean;
  accounts: Array<{ id: string; login_id: string; name: string | null; number: string | null; own: boolean; auto_sync: boolean }>;
}

const url = (companyId: string) => `/api/admin/companies/${companyId}/opt080`;
const headers = () => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` });

export default function CompanyOpt080Section({ companyId, showAlert }: { companyId: string; showAlert: AlertFn }) {
  const [state, setState] = useState<Opt080State | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setState(null);
    setFailed(false);
    fetch(url(companyId), { headers: headers() })
      .then(async (res) => { if (!res.ok) throw new Error(); const d = await res.json(); if (alive) setState(d); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [companyId]);

  const toggle = async (autoSync: boolean) => {
    if (!state || busy) return;
    setBusy(true);
    try {
      const res = await fetch(url(companyId), { method: 'PUT', headers: headers(), body: JSON.stringify({ autoSync }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d?.error || '자동연동을 저장하지 못했습니다.');
      setState({ ...state, autoSync: d.autoSync, accounts: state.accounts.map((a) => (a.own ? a : { ...a, auto_sync: d.autoSync })) });
    } catch (e: any) {
      showAlert('오류', e?.message || '자동연동을 저장하지 못했습니다.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminSection title="080 수신거부 연동" plain>
      {failed && <p className="text-xs text-rose-600">080 현황을 불러오지 못했습니다. 창을 다시 열어 주세요.</p>}
      {!failed && !state && <p className="text-xs text-gray-400">불러오는 중…</p>}
      {state && (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-gray-800">
                회사 번호 자동연동 <span className="ml-1 tabular-nums text-gray-500">{state.number ? formatPhoneNumber(state.number) : '번호 없음'}</span>
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-gray-500 break-keep">
                켜면 이 번호로 전화한 고객이 이 회사 모든 계정의 수신거부에 등록됩니다. 꺼 두면 회사 번호를 쓰는 계정은 전화 수신거부가 등록되지 않습니다.
              </p>
            </div>
            <label className={`relative inline-flex shrink-0 items-center ${busy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
              <input type="checkbox" className="sr-only peer" aria-label="회사 번호 자동연동" checked={state.autoSync} disabled={busy} onChange={(e) => { void toggle(e.target.checked); }} />
              <div className="h-6 w-11 rounded-full bg-gray-200 transition-colors peer-checked:bg-emerald-500 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-300 after:absolute after:left-[2px] after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform after:content-[''] peer-checked:after:translate-x-5" />
            </label>
          </div>
          <div className="max-h-64 overflow-auto rounded-lg border border-gray-200">
            <table className={`w-full text-[12.5px] ${ADMIN_TABLE_ONELINE}`}>
              <thead className="sticky top-0 bg-gray-50 text-left text-[11px] text-gray-500">
                <tr>
                  <th className="px-3 py-2 font-medium">계정</th>
                  <th className="px-3 py-2 font-medium">나가는 번호</th>
                  <th className="px-3 py-2 font-medium">번호 출처</th>
                  <th className="px-3 py-2 font-medium">자동연동</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {state.accounts.length === 0 && <tr><td colSpan={4} className="px-3 py-4 text-center text-gray-400">활성 계정이 없습니다.</td></tr>}
                {state.accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="max-w-[180px] truncate px-3 py-2 text-gray-800" title={`${a.login_id}${a.name ? ` · ${a.name}` : ''}`}>{a.login_id}{a.name ? <span className="text-gray-400"> · {a.name}</span> : null}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-800">{a.number ? formatPhoneNumber(a.number) : '없음'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-gray-500">{!a.number ? '' : a.own ? '계정' : '회사'}</td>
                    <td className="whitespace-nowrap px-3 py-2">{a.number ? <AdminPill tone={a.auto_sync ? 'green' : 'amber'}>{a.auto_sync ? '켜짐' : '꺼짐'}</AdminPill> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </AdminSection>
  );
}
