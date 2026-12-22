/**
 * StopRemainingModal — 이미 나가기 시작한 캠페인의 남은 발송 멈추기(★ 2026-12-22 C201 D1-6 · 전체 캠페인)
 *
 * 숫자는 서버가 큐를 직접 세어 준 값만 쓴다(목록의 「대기」는 결과를 기다리는 수라 멈출 수 있는 수와 다르다).
 * 이미 넘어간 문자는 멈출 수 없다 — 「이미 나감」에 들어간다. 멈춘 번호는 명단 파일로 받는다.
 */
import { useCallback, useEffect, useState } from 'react';
import { downloadAuthFile } from '../../../lib/auth-download';
import { safeCsvFilename } from '../../../utils/csv-download';
import { AdminDetailModal, AdminStat, ADMIN_BTN, ADMIN_BTN_DANGER, ADMIN_BTN_PRIMARY } from '../ui/admin-ui';

interface Preview {
  gone: number;
  stoppable: number;
  nextAt: string | null;
  lastAt: string | null;
  blocked: string | null;
}

export function downloadStoppedList(id: string, name: string, onError: (m: string) => void) {
  return downloadAuthFile(`/api/admin/campaigns/${id}/stopped.csv`, `${safeCsvFilename(name, '멈춘명단')}.csv`, onError);
}

async function call(url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  return data;
}

/** 'YYYY-MM-DD HH:MM:SS'(한국 시각 글자) → 'MM-DD HH:MM' */
const short = (t: string | null) => (t ? t.slice(5, 16) : '-');

export default function StopRemainingModal({ target, onClose, onStopped }: {
  target: { id: string; name: string };
  onClose: () => void;
  onStopped: () => void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ stopped: number | null; refundPending: boolean } | null>(null);

  const load = useCallback(async () => {
    setError('');
    try { setPreview(await call(`/api/admin/campaigns/${target.id}/stop-preview`)); }
    catch (e: any) { setError(e.message); }
  }, [target.id]);
  useEffect(() => { load(); }, [load]);

  const stop = async () => {
    if (!reason.trim()) { setError('멈추는 까닭을 입력해 주세요.'); return; }
    setBusy(true); setError('');
    try {
      setDone(await call(`/api/admin/campaigns/${target.id}/stop-remaining`, { method: 'POST', body: JSON.stringify({ reason }) }));
      onStopped();
    } catch (e: any) {
      await load();   // 일부만 멈췄을 수 있다 — 남은 수를 다시 세어 보여 준다
      setError(e.message);
    } finally { setBusy(false); }
  };

  return (
    <AdminDetailModal
      title={`남은 건 멈추기 · ${target.name}`}
      onClose={onClose}
      footer={done ? (
        <div className="flex justify-end gap-2">
          <button type="button" className={ADMIN_BTN} onClick={onClose}>닫기</button>
          <button type="button" className={ADMIN_BTN_PRIMARY} onClick={() => downloadStoppedList(target.id, target.name, setError)}>멈춘 명단 받기</button>
        </div>
      ) : (
        <div className="flex justify-end gap-2">
          <button type="button" className={ADMIN_BTN} onClick={onClose}>닫기</button>
          <button type="button" className={ADMIN_BTN_DANGER} onClick={stop} disabled={busy || !preview || !!preview.blocked}>{busy ? '멈추는 중' : '멈추기'}</button>
        </div>
      )}
    >
      {done ? (
        <div className="py-2 text-center">
          <p className="text-lg font-bold text-gray-900 tabular-nums">{done.stopped === null ? '남은 발송을 멈췄습니다' : `${done.stopped.toLocaleString()}건을 멈췄습니다`}</p>
          <p className="mt-1 text-[13px] text-gray-500">
            {done.refundPending ? '선불 회사라면 멈춘 몫의 환불은 몇 분 안에 이어서 처리됩니다.' : '멈춘 번호와 원래 예정 시각을 파일로 받을 수 있습니다.'}
          </p>
        </div>
      ) : !preview ? (
        !error && <p className="py-6 text-center text-xs text-gray-400">남은 발송을 세는 중입니다</p>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <AdminStat label="이미 나감" value={preview.gone.toLocaleString()} unit="건" />
            <AdminStat label="멈출 수 있음" value={preview.stoppable.toLocaleString()} unit="건" tone="rose" />
            <AdminStat label="다음 발송" value={short(preview.nextAt)} sub={preview.lastAt && preview.lastAt !== preview.nextAt ? `마지막 ${short(preview.lastAt)}` : undefined} />
          </div>
          {preview.blocked ? (
            <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2.5 text-[13px] text-amber-800">{preview.blocked}</p>
          ) : (
            <label className="mt-4 block">
              <span className="text-xs text-gray-500">멈추는 까닭 <span className="text-rose-500">*</span></span>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={200}
                rows={2}
                placeholder="고객사 긴급 정지 요청"
                className="mt-1 w-full px-3 py-2 border border-gray-200 rounded-lg text-[13px] resize-none focus:outline-none focus:ring-2 focus:ring-emerald-200"
              />
              <span className="text-[11px] text-gray-500">멈춘 발송은 되살릴 수 없습니다. 이미 넘어간 문자는 멈추지 못합니다.</span>
            </label>
          )}
        </>
      )}
      {error && <p className="mt-3 text-[13px] text-rose-600">{error}</p>}
    </AdminDetailModal>
  );
}
