/**
 * Team 한줄로 대신 작업 — 입장 화면 · 끝 화면(★ 2026-12-03 묶음 4 · Team 저장소 docs/design.md §25 B3 · C1-5 · 로그인 없이 여는 화면)
 *
 *   - 입장 = /team-proxy#t=입장코드(Team 직원 화면이 새 탭으로 연다) · 코드는 공용 훅(useApproveToken)이 읽는 즉시 주소에서 지운다
 *     → POST /api/auth/team-proxy/enter(fetch · 실패 401 이 이 브라우저의 다른 로그인을 끝내지 않게 API 통로를 쓰지 않는다)
 *     → 받은 로그인으로 들어가 첫 화면으로
 *   - 끝 = /team-proxy/done(대신 작업 로그인이 끝나면 로그인 끝 처리 CT utils/session-end 가 여기로 보낸다)
 * ⛔ native dialog 0 · 모델명 0 · 줄표 0.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2, TriangleAlert } from 'lucide-react';
import { useApproveToken } from '../hooks/useApproveToken';
import { useAuthStore } from '../stores/authStore';
import { TEAM_STAFF_URL, enterProxyTab, leaveProxyTab } from '../utils/team-proxy-mode';

const ENTRY_FAIL = '대신 작업 주소가 만료됐어요. Team 에서 다시 열어 주세요.';

function Card({ icon, title, body, children }: { icon: React.ReactNode; title: string; body: string; children?: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-5">
      <div className="w-full max-w-[400px] text-center">
        <div className="mx-auto mb-5 w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 grid place-items-center">{icon}</div>
        <h1 className="text-[20px] font-bold tracking-[-0.02em] text-gray-950">{title}</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-gray-600 break-keep">{body}</p>
        {children && <div className="mt-7">{children}</div>}
        <p className="mt-10 text-[11.5px] text-gray-400">Team 한줄로 · 전담마케터 대신 작업</p>
      </div>
    </div>
  );
}

function BackToTeam() {
  return (
    <button
      type="button"
      onClick={() => {
        // Team 이 연 탭이면 닫히고 · 닫히지 않으면(주소를 직접 연 탭) Team 으로 옮긴다
        window.close();
        window.setTimeout(() => { window.location.href = TEAM_STAFF_URL; }, 300);
      }}
      className="w-full h-12 rounded-xl bg-gray-950 hover:bg-gray-800 text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors"
    >
      <ArrowLeft className="w-[17px] h-[17px]" />Team 으로 돌아가기
    </button>
  );
}

export default function TeamProxyPage() {
  const code = useApproveToken();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!code) { setError(ENTRY_FAIL); return; }
    (async () => {
      try {
        const res = await fetch('/api/auth/team-proxy/enter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
          referrerPolicy: 'no-referrer',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.token || !data?.user) { setError(data?.error || ENTRY_FAIL); return; }
        // 이 탭만의 로그인으로(직원의 다른 hanjul.ai 탭 로그인을 덮지 않게) · 못 바꾸면 들어가지 않고 서버 허가를 닫는다
        if (!enterProxyTab(window)) {
          fetch('/api/auth/team-proxy/close', { method: 'POST', headers: { Authorization: `Bearer ${data.token}` }, keepalive: true }).catch(() => {});
          setError('이 브라우저에서는 대신 작업 창을 따로 열 수 없어요. 다른 브라우저로 Team 에서 다시 열어 주세요.');
          return;
        }
        useAuthStore.getState().login(data.user, data.token);
        navigate(data.user.company?.usageType === 'agent' ? '/kakao-rcs' : '/dashboard', { replace: true });
      } catch {
        setError('연결이 끊겼어요. 잠시 뒤 Team 에서 다시 열어 주세요.');
      }
    })();
  }, [code, navigate]);

  if (error) {
    return (
      <Card icon={<TriangleAlert className="w-6 h-6" />} title="대신 작업을 열지 못했어요" body={error}>
        <BackToTeam />
      </Card>
    );
  }
  return <Card icon={<Loader2 className="w-6 h-6 animate-spin" />} title="대신 작업을 여는 중이에요" body="고객사 화면으로 들어가고 있어요. 잠시만 기다려 주세요." />;
}

export function TeamProxyDonePage() {
  // 이 탭의 대신 작업 자료 · 표시를 지우고 브라우저 저장소로 되돌린다(로그인 끝 처리가 이미 로그아웃함)
  useEffect(() => { leaveProxyTab(window); }, []);
  return (
    <Card
      icon={<CheckCircle2 className="w-6 h-6" />}
      title="대신 작업이 끝났어요"
      body="이 창에서 보낸 내용은 Team 집행 화면에 정리돼요. 다시 작업하려면 Team 에서 새로 열어 주세요."
    >
      <BackToTeam />
    </Card>
  );
}
