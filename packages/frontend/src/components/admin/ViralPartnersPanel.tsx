/**
 * ViralPartnersPanel — 바이럴 업체 원장(★ 2026-12-07 §26-9 F · 슈퍼관리자 탭)
 *   (설계서 team-hanjullo docs/design.md §26-9 0 ⑤ · F)
 *
 * 업체 = 이름 · 받는 주소 · 켜기 · 끄기(지움 0 · 보낸 기록이 줄을 가리킴) · 누리 메일 준비 상태.
 *   · Team 의 [확정 · ○○ 업체 발송] 단추 글 · 받는 주소 = 이 원장에서만(다리 몸에서 주소를 받지 않음).
 *   · 판정은 전부 서버(utils/viral-mail.ts) · 화면은 서버의 거절 문장을 그대로 보여 준다.
 */
import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, Plus } from 'lucide-react';
import { fetchJson, sendJson } from '../../utils/dashboard-live';
import { ADMIN_TABLE, ADMIN_TBODY, ADMIN_TD, ADMIN_TD_FIRST, ADMIN_TH, ADMIN_TH_FIRST, ADMIN_THEAD, ADMIN_TR, AdminDetailItem, AdminDetailModal, AdminPanel, AdminPill } from './ui/admin-ui';

const API = '/api/admin/viral/partners';
interface Partner { id: string; name: string; email: string; active: boolean; createdAt: string; updatedAt: string }

const when = (iso: string) => new Date(iso).toLocaleString('ko-KR', { year: '2-digit', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const BTN = 'px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-40';
const BTN_MAIN = 'px-3 py-1.5 text-xs font-semibold rounded-lg bg-gray-900 text-white hover:bg-gray-700 disabled:opacity-40 inline-flex items-center gap-1.5';
const INPUT = 'w-full px-3 py-2 text-sm rounded-lg border border-gray-300 focus:border-gray-500 outline-none';

export default function ViralPartnersPanel() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [mailReady, setMailReady] = useState(false);
  const [inboxOn, setInboxOn] = useState(false);
  const [form, setForm] = useState({ name: '', email: '' });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [edit, setEdit] = useState<Partner | null>(null);
  const [editForm, setEditForm] = useState({ name: '', email: '' });
  const [editNote, setEditNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    const r = await fetchJson(API);
    setLoading(false);
    if (!r.ok || !r.body?.success) { setError(r.status === 503 ? '표가 아직 없습니다(DDL C179-DDL-4 실행 전).' : '불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.'); return; }
    setPartners(r.body.partners || []); setMailReady(r.body.mailReady === true); setInboxOn(r.body.inboxOn === true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (method: 'POST' | 'PUT', url: string, body: Record<string, unknown>, done: string): Promise<string | null> => {
    setBusy(true); setNote(null);
    const r = await sendJson(url, { method, body });
    setBusy(false);
    if (!r.ok || !r.body?.success) return r.body?.error || '처리하지 못했습니다.';
    setNote({ tone: 'ok', text: done });
    await load();
    return null;
  };

  const add = async () => {
    const err = await save('POST', API, form, '업체를 등록했습니다. 켜진 업체는 Team 누리 일의 [확정 · 업체 발송] 단추에 보입니다.');
    if (err) setNote({ tone: 'bad', text: err }); else setForm({ name: '', email: '' });
  };
  const toggle = async (p: Partner) => {
    const err = await save('PUT', `${API}/${p.id}`, { active: !p.active }, p.active ? `${p.name} 업체를 껐습니다. 이미 보낸 지시서의 회신은 계속 받습니다.` : `${p.name} 업체를 켰습니다.`);
    if (err) setNote({ tone: 'bad', text: err });
  };
  const openEdit = (p: Partner) => { setEdit(p); setEditForm({ name: p.name, email: p.email }); setEditNote(null); };
  const confirmEdit = async () => {
    if (!edit) return;
    const err = await save('PUT', `${API}/${edit.id}`, editForm, '업체를 고쳤습니다.');
    if (err) setEditNote(err); else setEdit(null);
  };

  const activeCount = partners.filter((p) => p.active).length;

  return (
    <div className="space-y-4">
      {note && <div className={`rounded-lg border px-4 py-2.5 text-sm break-keep ${note.tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`} role="status">{note.text}</div>}
      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">{error}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
          <p className="text-xs text-gray-500">누리 메일 계정</p>
          <p className="mt-1 text-sm font-semibold">{mailReady ? <AdminPill tone="green">준비됨</AdminPill> : <AdminPill tone="amber">비어 있음</AdminPill>}</p>
          <p className="mt-1 text-[11px] text-gray-500 break-keep">NURI_MAIL_USER · NURI_MAIL_PASS 가 없으면 보내기 · 받기 둘 다 잠깁니다.</p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
          <p className="text-xs text-gray-500">회신 받기</p>
          <p className="mt-1 text-sm font-semibold">{inboxOn ? <AdminPill tone="green">켜짐</AdminPill> : <AdminPill>꺼짐</AdminPill>}</p>
          <p className="mt-1 text-[11px] text-gray-500 break-keep">NURI_MAIL_ENABLED=true 일 때 1분마다 업체 회신을 받습니다.</p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
          <p className="text-xs text-gray-500">켜진 업체</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-gray-900">{activeCount}<span className="text-sm font-medium text-gray-500"> / {partners.length}</span></p>
          <p className="mt-1 text-[11px] text-gray-500 break-keep">켜진 업체가 없으면 Team 에서 발송 단추가 열리지 않습니다.</p>
        </div>
      </div>

      <AdminPanel
        title="바이럴 업체"
        description="Team 누리 일이 확정한 작업지시서를 받는 외주 업체입니다. 받는 주소는 이 원장에서만 정합니다. 업체는 지우지 않고 끕니다(보낸 기록이 업체를 가리킵니다). 꺼진 업체에서 온 회신도 이미 보낸 지시서의 답이라 받습니다."
        actions={<button type="button" onClick={() => { void load(); }} disabled={loading} className={BTN}><RefreshCw className={`w-3.5 h-3.5 inline ${loading ? 'animate-spin' : ''}`} /> 다시 읽기</button>}
      >
        <div className="px-5 py-3 border-b border-gray-100 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] gap-2 items-end">
          <label className="block">
            <span className="block text-xs text-gray-500 mb-1">업체 이름(단추 글)</span>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={40} placeholder="예: 바이럴 업체 이름" className={INPUT} />
          </label>
          <label className="block">
            <span className="block text-xs text-gray-500 mb-1">받는 주소</span>
            <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} maxLength={254} placeholder="order@업체도메인" className={INPUT} />
          </label>
          <button type="button" disabled={busy || !form.name.trim() || !form.email.trim()} className={BTN_MAIN} onClick={() => { void add(); }}>
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}업체 등록
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className={ADMIN_TABLE}>
            <thead className={ADMIN_THEAD}><tr><th className={ADMIN_TH_FIRST}>업체</th><th className={ADMIN_TH}>받는 주소</th><th className={ADMIN_TH}>상태</th><th className={ADMIN_TH}>등록</th><th className={ADMIN_TH}>고친 때</th><th className={ADMIN_TH} /></tr></thead>
            <tbody className={ADMIN_TBODY}>
              {loading && <tr><td colSpan={6} className="px-5 py-8 text-center text-gray-400"><Loader2 className="w-4 h-4 inline animate-spin" /></td></tr>}
              {!loading && partners.length === 0 && <tr><td colSpan={6} className="px-5 py-8 text-center text-sm text-gray-500">등록한 업체가 없습니다. 업체를 하나 이상 켜야 Team 에서 지시서를 보낼 수 있습니다.</td></tr>}
              {!loading && partners.map((p) => (
                <tr key={p.id} className={ADMIN_TR}>
                  <td className={`${ADMIN_TD_FIRST} font-medium text-gray-900`}>{p.name}</td>
                  <td className={`${ADMIN_TD} break-all`}>{p.email}</td>
                  <td className={ADMIN_TD}>{p.active ? <AdminPill tone="green">켜짐</AdminPill> : <AdminPill>꺼짐</AdminPill>}</td>
                  <td className={ADMIN_TD}>{when(p.createdAt)}</td>
                  <td className={ADMIN_TD}>{when(p.updatedAt)}</td>
                  <td className={`${ADMIN_TD} text-right whitespace-nowrap`}>
                    <button type="button" disabled={busy} className={BTN} onClick={() => openEdit(p)}>고치기</button>{' '}
                    <button type="button" disabled={busy} className={BTN} onClick={() => { void toggle(p); }}>{p.active ? '끄기' : '켜기'}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </AdminPanel>

      {edit && (
        <AdminDetailModal
          title="업체 고치기"
          onClose={() => setEdit(null)}
          footer={<><button type="button" onClick={() => setEdit(null)} disabled={busy} className={BTN}>취소</button><button type="button" onClick={() => { void confirmEdit(); }} disabled={busy || !editForm.name.trim() || !editForm.email.trim()} className={BTN_MAIN}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}저장</button></>}
        >
          <dl>
            <AdminDetailItem label="업체 이름"><input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} maxLength={40} className={INPUT} aria-label="업체 이름" /></AdminDetailItem>
            <AdminDetailItem label="받는 주소"><input value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} maxLength={254} className={INPUT} aria-label="받는 주소" /></AdminDetailItem>
          </dl>
          <p className="mt-3 text-xs leading-relaxed text-gray-500 break-keep">주소를 바꾸면 다음 지시서부터 새 주소로 갑니다. 옛 주소로 온 회신은 보낸 기록의 주소로 계속 받습니다.</p>
          {editNote && <p className="mt-2 text-sm font-medium text-rose-700">{editNote}</p>}
        </AdminDetailModal>
      )}
    </div>
  );
}
