/**
 * SpamDiagSwitch — 슈퍼관리자 회사 상세 「스팸 문안 고치기」 회사 스위치(★ 2026-11-24 · 설계서 docs/2026-11-23-spam-block-cause-hint-design.md §9 ·
 *   ★ 2026-12-22 C202 = 설계서 docs/2026-12-22-c202-spam-fix-engine-design.md §8 D2 · 이름과 설명을 지금 동작으로)
 *   값은 자기 GET 으로 읽고 PATCH 로 쓴다(회사 편집 상태 타입을 넓히지 않는다) · 칸이 없으면(DB 준비 전) 스위치를 잠근다.
 *   끄면 진행 중인 고치기가 멈추고 새 시험 문자가 나가지 않는다 · 의심 부분 안내 · 이미 고친 글은 그대로 보인다.
 */
import { useEffect, useState } from 'react';
import { creditText } from '../../../constants/credit';

type AlertFn = (title: string, message: string, variant?: 'success' | 'error' | 'warning' | 'info') => void;
type Loaded = { enabled: boolean; ready: boolean } | 'error' | null;

export default function SpamDiagSwitch({ companyId, showAlert }: { companyId: string; showAlert: AlertFn }) {
  const [state, setState] = useState<Loaded>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setState(null);
    const token = localStorage.getItem('token');
    fetch(`/api/admin/companies/${companyId}/spam-diag`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (alive) setState(res.ok ? { enabled: data.enabled === true, ready: data.ready === true } : 'error');
      })
      .catch(() => { if (alive) setState('error'); });
    return () => { alive = false; };
  }, [companyId]);

  const loaded = state !== null && state !== 'error' ? state : null;
  const disabled = busy || !loaded || !loaded.ready;

  const toggle = async (next: boolean) => {
    if (disabled || !loaded) return;
    setBusy(true);
    setState({ ...loaded, enabled: next });
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`/api/admin/companies/${companyId}/spam-diag`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ enabled: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setState({ ...loaded, enabled: !next });   // 서버가 거절하면 되돌린다
        showAlert('오류', data?.error || '스팸 문안 고치기 스위치 저장 실패', 'error');
      } else {
        setState({ ...loaded, enabled: data.enabled === true });
        showAlert('완료', data?.message || '스팸 문안 고치기 스위치 저장 완료', 'success');
      }
    } catch (err: any) {
      setState({ ...loaded, enabled: !next });
      showAlert('오류', err?.message || '네트워크 오류', 'error');
    } finally {
      setBusy(false);
    }
  };

  const note = state === 'error' ? '상태를 읽지 못했습니다. 창을 다시 열어 주세요.'
    : loaded && !loaded.ready ? 'DB 준비 전입니다(companies.spam_diag_enabled 칸 추가 뒤 켤 수 있습니다).' : '';

  return (
    <div className="border border-amber-200 bg-amber-50/40 rounded-xl p-4">
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-gray-800">스팸 문안 고치기</span>
            <span className="text-xs bg-amber-500 text-white px-1.5 py-0.5 rounded">NEW</span>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            ON = AI 오퍼레이터의 「스팸 문안 고치기」 카드에서 막힌 글을 같은 내용으로 새로 써서 도착하는 글을 찾습니다(요금제가 있는 회사만). 무료 체험 회사면 막힌 체험 검사 창에서 검사마다 한 번 쓸 수 있습니다. 글 하나에 시험 문자가 최대 8통 나갑니다(고객에게는 나가지 않음). 같은 번호로 하루 5건까지입니다. 고친 글은 고객이 복사하거나 넣을 때만 쓰이고, 글 속 주소도 고객이 누를 때만 한줄로 짧은 주소로 바꿉니다. 도착하는 글을 찾았을 때만 {creditText('spam-fix')}을 받습니다(못 찾음 · 원문 그대로 도착 · 무료 체험 = 0). 고객 발신번호로 나가는 발송이라 회사 단위로 켭니다.
            OFF = 진행 중인 고치기가 멈추고 새 시험 문자가 나가지 않습니다. 막혔을 수 있는 부분 안내는 그대로 보입니다.
          </p>
          {note && <p className="text-xs text-amber-700 mt-1">{note}</p>}
        </div>
        <label className={`relative inline-flex items-center ml-3 ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
          <input
            type="checkbox"
            checked={loaded?.enabled === true}
            disabled={disabled}
            onChange={(e) => { void toggle(e.target.checked); }}
            className="sr-only peer"
            aria-label="스팸 문안 고치기"
          />
          <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
        </label>
      </div>
    </div>
  );
}
