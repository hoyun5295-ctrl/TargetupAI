/**
 * AgencyUnlockPage — 잠긴(암호) 첨부 대행 메일의 암호 넣기 화면(★ 2026-12-10 C183 · 로그인 없음 · 직원 메일 속 주소)
 *
 *   - 주소 = /agency-unlock#t=토큰 · API = /api/agency-unlock/{info,submit,close} · 토큰은 머리(X-Agency-Unlock-Token)로만
 *   - 암호 칸은 보류 중(held)일 때만 · 이미 이어감 = 「이미 암호가 들어가 접수를 이어갔습니다」 · 그 밖 = 더 쓸 수 없음
 *   - 「직접 처리했습니다」 = 확인 창 뒤 보류를 닫는다(고객사에는 메일 0)
 *   설계서 = docs/2026-12-10-agency-mail-locked-excel-design.md §3-6
 * ⛔ native dialog 0 · 줄표 0 · 모델명 0 · 암호 글자를 화면 밖(주소 · 저장소 · 기록)에 남기지 않는다.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, EyeOff, FileLock2, FileCheck2, Loader2, LockKeyhole } from 'lucide-react';
import { useApproveToken } from '../hooks/useApproveToken';
import { LinkShell, LinkLoading, LinkInvalid, LinkNotice, LinkRow } from '../components/link/LinkShell';
import LinkConfirmSheet from '../components/link/LinkConfirmSheet';

type FileKind = 'nomatch' | 'unsupported' | 'error';
interface UnlockFile { name: string; verified: boolean; kind: FileKind }
interface UnlockInfo {
  state: 'held' | 'released' | 'gone';
  fromEmail?: string | null;
  receivedAt?: string | null;
  files?: UnlockFile[];
  canEnter?: boolean;
  triesLeft?: number;
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
function whenLabel(iso: string | null | undefined): string {
  if (!iso) return '모름';
  const k = new Date(Date.parse(iso) + 9 * 3600 * 1000);
  return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일(${WEEK[k.getUTCDay()]}) ${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`;
}

const shell = (children: React.ReactNode) => (
  <LinkShell title="잠긴 첨부 암호 넣기" subtitle="대행 메일의 잠긴 엑셀을 열어 접수를 이어갑니다" icon={LockKeyhole} tone="indigo" service="한줄로 대행발송">
    {children}
  </LinkShell>
);

export default function AgencyUnlockPage() {
  const token = useApproveToken();
  // ★ Codex 코드 1R #1 — 같은 탭에서 다른 링크로 바뀌면 화면을 새로 띄운다(입력 · 확인 창 · 완료 상태 · 늦게 온 앞 토큰 응답이 새 링크에 남지 않는다)
  return <UnlockView key={token} token={token} />;
}

function UnlockView({ token }: { token: string }) {
  const [info, setInfo] = useState<UnlockInfo | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'invalid' | 'error'>('loading');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [askClose, setAskClose] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'rose' | 'amber' | 'emerald'; text: string } | null>(null);
  const [done, setDone] = useState<'released' | 'closed' | null>(null);
  const headers = { 'Content-Type': 'application/json', 'X-Agency-Unlock-Token': token };

  const load = useCallback(async () => {
    if (!token) { setPhase('invalid'); return; }
    try {
      const res = await fetch('/api/agency-unlock/info', { headers, referrerPolicy: 'no-referrer' });
      const data = await res.json().catch(() => ({}));
      if (res.status === 404) { setPhase('invalid'); return; }
      if (!res.ok || !data?.success) { setPhase('error'); return; }
      setInfo(data as UnlockInfo);
      setPhase('ready');
    } catch {
      setPhase('error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => { void load(); }, [load]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/agency-unlock/submit', { method: 'POST', headers, body: JSON.stringify({ password }), referrerPolicy: 'no-referrer' });
      const data = await res.json().catch(() => ({}));
      setPassword('');
      if (res.status === 404) { setPhase('invalid'); return; }
      if (!res.ok || !data?.success) {
        setNotice({ tone: 'rose', text: data?.error || '처리하지 못했습니다. 잠시 뒤 다시 넣어 주세요.' });
        if (res.status === 409) void load();
        return;
      }
      if (data.result === 'released') { setDone('released'); return; }
      setInfo((cur) => (cur ? { ...cur, files: data.files, triesLeft: data.triesLeft, canEnter: cur.canEnter && data.triesLeft > 0 } : cur));
      if (data.result === 'partial') {
        const left = (data.files as UnlockFile[]).filter((f) => !f.verified).map((f) => f.name).join(', ');
        setNotice({ tone: 'amber', text: `일부 파일이 열렸습니다. 남은 파일(${left})의 암호를 넣어 주세요. 남은 시도 ${data.triesLeft}번` });
      } else {
        setNotice({ tone: 'rose', text: data.triesLeft > 0 ? `암호가 맞지 않습니다. 남은 시도 ${data.triesLeft}번` : '암호가 맞지 않습니다. 넣을 수 있는 횟수를 다 썼습니다. 원본으로 직접 처리해 주세요.' });
      }
    } catch {
      setNotice({ tone: 'rose', text: '처리하지 못했습니다. 잠시 뒤 다시 넣어 주세요.' });
    } finally {
      setBusy(false);
    }
  };

  const closeHold = async () => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/agency-unlock/close', { method: 'POST', headers, referrerPolicy: 'no-referrer' });
      const data = await res.json().catch(() => ({}));
      setAskClose(false);
      if (res.status === 404) { setPhase('invalid'); return; }
      if (!res.ok || !data?.success) {
        setNotice({ tone: 'rose', text: data?.error || '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
        if (res.status === 409) void load();
        return;
      }
      setDone('closed');
    } catch {
      setNotice({ tone: 'rose', text: '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
    } finally {
      setBusy(false);
    }
  };

  if (phase === 'loading') return shell(<LinkLoading />);
  if (phase === 'invalid') return shell(<LinkInvalid title="이 주소는 더 쓸 수 없습니다" body="기한이 지났거나 이미 처리한 메일입니다. 원본은 대행 접수 메일함에 그대로 있습니다." />);
  if (phase === 'error' || !info) {
    return shell(
      <div className="space-y-3">
        <LinkInvalid title="내용을 불러오지 못했습니다" body="잠시 뒤 다시 열어 주세요." />
        <button type="button" onClick={() => { setPhase('loading'); void load(); }}
          className="w-full h-11 rounded-xl border border-slate-300 bg-white text-[14px] font-semibold text-slate-700">다시 불러오기</button>
      </div>,
    );
  }
  if (done === 'released') {
    return shell(
      <LinkNotice tone="emerald" icon={CheckCircle2}>
        <b>접수를 이어갑니다.</b> 다음 처리 차례(보통 1분 안)에 평소 대행 접수로 들어갑니다. 고객사에는 평소와 같은 접수 안내만 나갑니다.
      </LinkNotice>,
    );
  }
  if (done === 'closed') {
    return shell(
      <LinkNotice tone="emerald" icon={CheckCircle2}>
        <b>직접 처리한 것으로 표시했습니다.</b> 이 메일은 자동 접수로 이어가지 않습니다. 고객사에는 메일을 보내지 않았습니다.
      </LinkNotice>,
    );
  }
  if (info.state === 'released') {
    return shell(
      <LinkNotice tone="emerald" icon={CheckCircle2}>
        <b>이미 암호가 들어가 접수를 이어갔습니다.</b> 더 하실 일은 없습니다.
      </LinkNotice>,
    );
  }
  if (info.state !== 'held') {
    return shell(<LinkInvalid title="이 주소는 더 쓸 수 없습니다" body="이미 처리했거나 기한이 지난 메일입니다. 원본은 대행 접수 메일함에 그대로 있습니다." />);
  }

  const files = info.files || [];
  const manualOnly = files.some((f) => f.kind !== 'nomatch');
  return (
    <>
      {shell(
        <div className="space-y-4 break-keep">
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100">
              <p className="text-[15px] font-bold tracking-[-0.01em] text-slate-900 break-words">{manualOnly ? '직접 처리가 필요한 대행 메일' : '암호가 필요한 대행 메일'}</p>
              <p className="mt-0.5 text-[12.5px] text-slate-500">고객사에는 아직 아무 메일도 보내지 않았습니다</p>
            </div>
            <div className="px-5 py-4 space-y-2">
              <LinkRow label="보낸 분" value={info.fromEmail || '주소 없음'} />
              <LinkRow label="처음 확인한 시각" value={whenLabel(info.receivedAt)} />
            </div>
            <ul className="px-5 pb-5 space-y-2">
              {files.map((f) => (
                <li key={f.name} className="flex items-center gap-2.5 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5">
                  {f.verified
                    ? <FileCheck2 className="w-4 h-4 shrink-0 text-emerald-600" />
                    : <FileLock2 className="w-4 h-4 shrink-0 text-slate-500" />}
                  <span className="flex-1 min-w-0 text-[13px] text-slate-900 break-all">{f.name}</span>
                  <span className={`shrink-0 text-[11.5px] font-semibold ${f.verified ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {f.verified ? '열림' : f.kind === 'nomatch' ? '잠김' : '자동으로 못 엶'}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {notice && <LinkNotice tone={notice.tone}>{notice.text}</LinkNotice>}

          {info.canEnter ? (
            <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white px-5 py-4 space-y-3">
              <label htmlFor="unlock-password" className="block text-[13px] font-semibold text-slate-900">엑셀 암호</label>
              <div className="relative">
                <input
                  id="unlock-password"
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  maxLength={255}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={busy}
                  placeholder="예: 고객사가 알려 준 이번 달 암호"
                  className="w-full h-12 rounded-xl border border-slate-300 bg-white pl-3.5 pr-12 text-[15px] text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                />
                <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? '암호 가리기' : '암호 보기'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100">
                  {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[12px] text-slate-500">남은 시도 {info.triesLeft ?? 0}번 · 맞는 암호는 이 고객사 메일에 다음부터 자동으로 씁니다</p>
              <button type="submit" disabled={busy || !password}
                className="w-full h-12 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-[15px] font-bold inline-flex items-center justify-center gap-2">
                {busy ? <Loader2 className="w-[17px] h-[17px] animate-spin" /> : <LockKeyhole className="w-[17px] h-[17px]" />}
                암호 넣고 접수 이어가기
              </button>
            </form>
          ) : (
            <LinkNotice tone="amber">
              {manualOnly
                ? '자동으로 열 수 없는 잠금입니다. 원본으로 직접 처리한 뒤 아래 단추를 눌러 주세요.'
                : '암호를 넣을 수 있는 횟수를 다 썼습니다. 원본으로 직접 처리한 뒤 아래 단추를 눌러 주세요.'}
            </LinkNotice>
          )}

          <button type="button" onClick={() => setAskClose(true)} disabled={busy}
            className="w-full h-11 rounded-xl border border-slate-300 bg-white text-[14px] font-semibold text-slate-700 disabled:opacity-50">
            직접 처리했습니다
          </button>
        </div>,
      )}

      <LinkConfirmSheet
        open={askClose}
        title="직접 처리한 것으로 표시할까요?"
        rows={[{ label: '보낸 분', value: info.fromEmail || '주소 없음' }, { label: '처음 확인한 시각', value: whenLabel(info.receivedAt) }]}
        notes={[
          { tone: 'warn', text: '이 메일은 자동 접수로 이어가지 않습니다. 원본으로 직접 처리한 경우에만 눌러 주세요.' },
          { tone: 'info', text: '고객사에는 메일을 보내지 않습니다.' },
        ]}
        confirmLabel="직접 처리했습니다"
        busy={busy}
        onConfirm={() => { void closeHold(); }}
        onCancel={() => setAskClose(false)}
      />
    </>
  );
}
