/**
 * 「대신 작업 중」 띠 — ★ 2026-12-03 묶음 4(Team 저장소 docs/design.md §25 C1-1 · C1-4 · B6 · B7)
 *
 * 대신 작업 로그인(토큰에 proxyGrantId)일 때만 모든 화면 위 한 줄: 직원 이름 · 남은 시간 · 컨펌된 시안 요약 · 「끝내기」.
 * 띠 아래 한 줄 = 서버가 막은 요청의 문장(PROXY_FORBIDDEN · PROXY_NOT_CONFIRMED · PROXY_SEND_BUSY · utils/team-proxy-mode).
 * 끝내기 = POST /api/auth/team-proxy/close → 로그인 끝 처리 CT(utils/session-end)가 끝 화면으로 보낸다.
 */
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../api/client';
import { useAuthStore } from '../stores/authStore';
import { isPublicPath } from '../utils/public-paths';
import { MSG_TYPE_LABEL } from '../utils/campaign-axis';
import { endClientSession } from '../utils/session-end';
import { proxyGrantOfToken, PROXY_NOTICE_EVENT } from '../utils/team-proxy-mode';

interface ProxyState {
  staffName: string;
  expiresAt: string;
  sendState: 'none' | 'running' | 'sent';
  closed: boolean;
  confirmed: { channel: string; title: string; sendAt: string | null; recipients: number | null };
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

function whenLabel(iso: string | null): string {
  if (!iso) return '바로 보내기';
  const k = new Date(Date.parse(iso) + 9 * 3600 * 1000);
  return `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일(${WEEK[k.getUTCDay()]}) ${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`;
}

function leftLabel(ms: number): string {
  const m = Math.max(0, Math.ceil(ms / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`;
}

export default function TeamProxyBand() {
  const { isAuthenticated, token } = useAuthStore();
  const location = useLocation();
  const grantId = isAuthenticated ? proxyGrantOfToken(token) : null;
  const [state, setState] = useState<ProxyState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState('');
  const [ask, setAsk] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (!grantId) { setState(null); return; }
    let alive = true;
    const load = () => api.get('/auth/team-proxy/state')
      .then((r) => {
        if (!alive) return;
        if (r.data?.closed) { endClientSession({ endedToken: useAuthStore.getState().token }); return; }
        setState(r.data);
      })
      .catch(() => { /* 401 = 통로가 끝 처리 · 그 밖 = 다음 차례 */ });
    void load();
    const poll = window.setInterval(load, 30_000);
    const tick = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => { alive = false; window.clearInterval(poll); window.clearInterval(tick); };
  }, [grantId]);

  useEffect(() => {
    const on = (e: Event) => setNotice(String((e as CustomEvent).detail?.message || ''));
    window.addEventListener(PROXY_NOTICE_EVENT, on);
    return () => window.removeEventListener(PROXY_NOTICE_EVENT, on);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(''), 10_000);
    return () => window.clearTimeout(t);
  }, [notice]);

  if (!grantId || isPublicPath(location.pathname)) return null;

  const close = async () => {
    setClosing(true);
    try {
      await api.post('/auth/team-proxy/close');
      endClientSession({ endedToken: useAuthStore.getState().token });
    } catch {
      setClosing(false);
      setAsk(false);
      setNotice('끝내지 못했어요. 잠시 뒤 다시 눌러 주세요.');
    }
  };

  const left = state ? Date.parse(state.expiresAt) - now : null;
  const c = state?.confirmed;

  return (
    <>
      <div className="w-full bg-gray-950 text-white" data-team-proxy-band>
        <div className="max-w-[1600px] mx-auto px-4 min-h-10 py-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
          <span className="inline-flex items-center gap-2 font-semibold shrink-0">
            <span className="w-2 h-2 rounded-full bg-orange-500" aria-hidden />
            대신 작업 중{state ? ` · ${state.staffName}` : ''}
          </span>
          {left !== null && (
            <span className={`shrink-0 ${left < 10 * 60_000 ? 'text-orange-400 font-semibold' : 'text-white/70'}`}>남은 시간 {leftLabel(left)}</span>
          )}
          {c && (
            <span className="min-w-0 flex-1 truncate text-white/70">
              컨펌된 시안 {c.title} · {MSG_TYPE_LABEL[c.channel] || '시안'} · {whenLabel(c.sendAt)}{c.recipients != null ? ` · ${c.recipients.toLocaleString()}명` : ''}
              {state?.sendState === 'running' ? ' · 보내는 중' : ''}
            </span>
          )}
          <span className="ml-auto shrink-0 inline-flex items-center gap-2">
            {ask ? (
              <>
                <span className="text-white/70">지금 끝낼까요?</span>
                <button type="button" disabled={closing} onClick={() => { void close(); }}
                  className="h-7 px-3 rounded-lg bg-orange-500 hover:bg-orange-400 text-black font-semibold disabled:opacity-60">끝내기</button>
                <button type="button" disabled={closing} onClick={() => setAsk(false)}
                  className="h-7 px-3 rounded-lg border border-white/25 hover:bg-white/10">계속하기</button>
              </>
            ) : (
              <button type="button" onClick={() => setAsk(true)}
                className="h-7 px-3 rounded-lg border border-white/25 hover:bg-white/10 font-semibold">끝내기</button>
            )}
          </span>
        </div>
      </div>
      {/* 막힘 안내 = 띠 바로 아래 · 내려 읽던 중이면 화면 위에 붙는다(sticky · 띠와 같은 층의 형제) */}
      {notice && (
        <div role="alert" className="sticky top-0 z-[70] bg-orange-50 border-b border-orange-200 text-orange-900">
          <div className="max-w-[1600px] mx-auto px-4 py-2 flex items-start gap-3 text-[13px]">
            <span className="flex-1 break-keep">{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="shrink-0 text-orange-700 hover:text-orange-900 font-semibold">닫기</button>
          </div>
        </div>
      )}
    </>
  );
}
