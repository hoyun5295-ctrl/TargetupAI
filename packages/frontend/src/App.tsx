import { useEffect, useState, useCallback, useRef, createContext, useContext, Suspense, lazy } from 'react';
// ★ 2026-08-22 도움말 봇 — 런처는 정적, 패널은 lazy. **동적 import 리터럴은 이 파일 안에 둔다**(vite 난독화 exclude 4종 중 하나, 0718 경위)
import HelpDock from './components/help/HelpDock';
import SecurityNoticeCard from './components/SecurityNoticeCard'; // ★ 2026-10-29 고객 보안 공지 카드(B)
const HelpPanel = lazy(() => import('./components/help/HelpPanel'));
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { ScrollManager } from './lib/scroll-restoration';
import { useAuthStore, isAgentOnlyCompany } from './stores/authStore';
import { useSessionGuard } from './hooks/useSessionGuard';
import { isPublicPath } from './utils/public-paths'; // ★ 2026-11-19 C145 공개 경로 판정
import { endClientSession, OTHER_WINDOW_LOGIN_MESSAGE, SESSION_NOTICE_EVENT } from './utils/session-end'; // ★ 2026-11-19 C145 로그인 끝 처리
import { useSessionTimeout } from './hooks/useSessionTimeout';
import SessionTimeoutModal from './components/SessionTimeoutModal';
import TeamProxyBand from './components/TeamProxyBand'; // ★ 2026-12-03 Team 대신 작업 중 띠
import { proxyGrantOfToken } from './utils/team-proxy-mode';
// ★ D212+ (2026-05-23 Harold 명시): Toast 알림 영역 — native alert() 영구 폐기 정합
import { ToastProvider } from './components/ToastProvider';
import BrandInfoGate from './components/BrandInfoGate';   // ★ 2026-12-24 C207 꼬리 회사 정보 없음 = 그 자리에서 넣는 창
// ★ 2026-07-17 축 A(M1) 번들 스플리팅 — 정적 유지 6개는 "깨지면 사고인 동선"(공개·결제·심사·로그인)이라
//   로딩 방식 변경에서 제외. 나머지 35개 페이지는 lazyPage(페이지별 청크 + 배포 직후 청크 소실 1회 새로고침 가드).
import { lazyPage, prefetchPage, PageErrorBoundary } from './lib/lazy-page';
import LoginPage from './pages/LoginPage';
import PrivacyPage from './pages/PrivacyPage';
import TermsPage from './pages/TermsPage';
// ★ 2026-07-03: 카페24 앱 실행 랜딩 (심사위원 동선 — 공개 라우트)
import Cafe24LaunchPage from './pages/Cafe24LaunchPage';
import OAuthConfirmPage from './pages/OAuthConfirmPage';
// ★ D184 (2026-05-20): 이니시스 결제 결과 fallback 페이지 (새 창 자동 close 차단 시 fallback 표시)
import PaymentResultPage from './pages/PaymentResultPage';
import JourneyPausePage from './pages/JourneyPausePage'; // ★ D218+ Public 정지 페이지 (인증 X)
import ManagerBoardPage from './pages/ManagerBoardPage'; // ★ 2026-11-02 엔진 재설계 E5 — 담당자 상황판(인증 X · 읽기 전용)
// ★ 2026-08-16 AI 마케팅 진단 공개 페이지(퍼널 B — 영업 링크 착지) — 공개 동선이라 정적 import(0718 사고 전례)
import DiagnosisPage from './pages/DiagnosisPage';
import ProposalPage from './pages/ProposalPage';   // ★ 2026-11-16 C136 메일로 받은 제안 페이지 · 제작 대행 체험
import { rememberLoginReturn } from './utils/login-return';
import PlanGate from './components/PlanGate'; // ★ 2026-09-15 AI Operator 기능 화면 입구(못 쓰는 회사 = 허브 요금제 안내로)

const AdminDashboard = lazyPage(() => import('./pages/AdminDashboard'));
const AiTrainingDataPage = lazyPage(() => import('./pages/AiTrainingDataPage'));
const BestCopyPage = lazyPage(() => import('./pages/BestCopyPage'));
const BestLayoutPage = lazyPage(() => import('./pages/BestLayoutPage'));
const OutreachGrabPage = lazyPage(() => import('./pages/OutreachGrabPage')); // ★ 2026-09-24 AI 영업 네이버 스토어 화면 받기(북마크 버튼이 연 탭)
const SalesOutreachPage = lazyPage(() => import('./pages/SalesOutreachPage')); // ★ 2026-10-09 AI 영업 페이지(작업대 · 상세 · 등록 = 주소)
const PitchPage = lazyPage(() => import('./pages/PitchPage')); // ★ 2026-12-03 맞춤 제안 주소(업종 틀 + 업체 제품 스샷)
const Dashboard = lazyPage(() => import('./pages/Dashboard'));
const ManagePage = lazyPage(() => import('./pages/ManagePage'));
const CalendarPage = lazyPage(() => import('./pages/CalendarPage'));
const Settings = lazyPage(() => import('./pages/Settings'));
const Unsubscribes = lazyPage(() => import('./pages/Unsubscribes'));
const PricingPage = lazyPage(() => import('./pages/PricingPage'));
const AboutPage = lazyPage(() => import('./pages/AboutPage'));
const IntroPage = lazyPage(() => import('./pages/IntroPage')); // ★ 2026-10-07 공개 소개(영상 · 기능 이름 · 시연 요청)
const JbnPage = lazyPage(() => import('./pages/JbnPage')); // ★ 2026-11-18 C144 JBN 회원 전용 신청 페이지(링크로만 · 검색 제외)
import AboutGate from './components/AboutGate';   // ★ 2026-10-07 소개 페이지 숨김 문(허용 계정만)   // ★ 2026-10-07 공개 소개 페이지(옛 /about-ai-operator.html 대체)
const GuidePage = lazyPage(() => import('./pages/GuidePage')); // ★ 2026-08-22 기능 안내 — 도움말 봇과 같은 원장 · ★1007 주소 = GUIDE_PATH(도움말 봇 「자세히」로만)
import { GUIDE_PATH } from './constants/guide-path';
const AgencySendPage = lazyPage(() => import('./pages/AgencySendPage')); // ★ 2026-08-22 대행발송 셀프 접수
const InboxPage = lazyPage(() => import('./pages/InboxPage')); // ★ 2026-11-14 C133 F5 답장 상담 상담함(회사 관리자 · 단계 개방)
const SnsPage = lazyPage(() => import('./pages/SnsPage')); // ★ 2026-09-20 SNS 게시(S1 계정 연결)
const AgencyApprovePage = lazyPage(() => import('./pages/AgencyApprovePage')); // ★ 2026-08-25 담당자 링크 승인(인증 X)
const AgencyUnlockPage = lazyPage(() => import('./pages/AgencyUnlockPage')); // ★ 2026-12-10 C183 잠긴 첨부 암호 넣기(인증 X · 직원 메일)
const ChargeApprovePage = lazyPage(() => import('./pages/ChargeApprovePage')); // ★ 2026-08-28(3) 충전 승인 링크(인증 X)
const AutoSendPage = lazyPage(() => import('./pages/AutoSendPage'));
const KakaoRcsPage = lazyPage(() => import('./pages/KakaoRcsPage'));
const SecurityReportPage = lazyPage(() => import('./pages/SecurityReportPage')); // ★ 2026-10-29 보안 점검 기록(C)
const DmBuilderPage = lazyPage(() => import('./pages/DmBuilderPage')); // ★ 모바일 DM 빌더
// ★ D130: 슈퍼관리자 알림톡 발신프로필 모니터링 페이지
const AlimtalkSendersPage = lazyPage(() => import('./pages/AlimtalkSendersPage'));
// ★ D163 (2026-05-19) Braze급 SaaS Step 0 — AI Operator placeholder (ENT/BUSINESS 대상 베타)
const AiOperatorPage = lazyPage(() => import('./pages/AiOperatorPage'));
const AiLinePage = lazyPage(() => import('./pages/AiLinePage'));   // ★ 2026-10-18 AI 한줄로(설계서 docs/2026-10-18-ai-line-design.md §4-3)
const AiAskPage = lazyPage(() => import('./pages/AiAskPage'));   // ★ 2026-11-21 C151 한 줄로 묻기(설계서 docs/2026-11-21-c151-ask-entry-design.md §3)
// ★ D172 (2026-05-19): 한줄로 CDP — 자사몰 → 한줄로 sync 설정 페이지
const CdpSettingsPage = lazyPage(() => import('./pages/CdpSettingsPage'));
// ★ D174 (2026-05-19): Step 1 — 성과 리포트 + AI 다음 캠페인 추천
const PerformancePage = lazyPage(() => import('./pages/PerformancePage'));
// ★ D175-A (2026-05-19): Web Push + In-app Message 채널
const PushCampaignsPage = lazyPage(() => import('./pages/PushCampaignsPage'));
const InAppMessagesPage = lazyPage(() => import('./pages/InAppMessagesPage'));
// ★ D176 (2026-05-19): Continuous Agentic Operator (사용자 동의 흐름)
const ContinuousOperatorPage = lazyPage(() => import('./pages/ContinuousOperatorPage'));
// ★ 2026-07-02 4차: 마케팅 캘린더 — 1년 시즌 캠페인 AI 설계
const MarketingCalendarPage = lazyPage(() => import('./pages/MarketingCalendarPage'));
// ★ 2026-08-12 마케팅 플래너 Phase 1 (달력 축 — 설계서 docs/2026-08-12-ax-marketing-planner-design.md)
const MarketingPlannerPage = lazyPage(() => import('./pages/MarketingPlannerPage'));
// ★ 2026-08-13 마케팅 플래너 Phase 2 — 월간 브리핑·결재(문자 결재 링크의 착지 화면)
const PlannerBriefPage = lazyPage(() => import('./pages/PlannerBriefPage'));
// ★ 2026-10-04 마케팅 플래너 보강 — 행사 상세(로그인판 확인 화면) · 휴대폰 확인 화면(공개 · 확인 요청 문자 링크 착지)
const PlannerEventDetailPage = lazyPage(() => import('./pages/PlannerEventDetailPage'));
const PlannerConfirmPage = lazyPage(() => import('./pages/PlannerConfirmPage'));
const PlannerRecheckPage = lazyPage(() => import('./pages/PlannerRecheckPage')); // ★ 2026-10-18 플래너 당일 재확인 링크(로그인 없음)
const AutosendStopPage = lazyPage(() => import('./pages/AutosendStopPage')); // ★ 2026-10-18 자동마케팅 예고 문자 멈춤 링크(로그인 없음)
// ★ 2026-12-03 Team 한줄로 대신 작업 입장 · 끝 화면(로그인 없음 · Team docs/design.md §25 B3 · C1-5)
const TeamProxyPage = lazyPage(() => import('./pages/TeamProxyPage'));
const TeamProxyDonePage = lazyPage(() => import('./pages/TeamProxyPage').then((m) => ({ default: m.TeamProxyDonePage })));
const ImageStudioPage = lazyPage(() => import('./pages/ImageStudioPage')); // ★ 2026-07-19 P4 AI 이미지 스튜디오
const ShortsCfPage = lazyPage(() => import('./pages/ShortsCfPage')); // ★ 2026-12-07 §26-8 이미지 스튜디오 옆 숏츠 CF
const VideoStudioPage = lazyPage(() => import('./pages/VideoStudioPage')); // ★ 2026-12-08 C182 영상 스튜디오
const AudioStudioPage = lazyPage(() => import('./pages/AudioStudioPage')); // ★ 2026-12-28 C214 음원 스튜디오
const EventPageStudioPage = lazyPage(() => import('./pages/EventPageStudioPage')); // ★ 2026-12-21 C199 행사 페이지 스튜디오
const SpamFixPage = lazyPage(() => import('./pages/SpamFixPage')); // ★ 2026-12-22 C202 스팸 문안 고치기
const ViralOrderPage = lazyPage(() => import('./pages/ViralOrderPage')); // ★ 2026-12-07 §26-9 이미지 스튜디오 옆 바이럴 작업지시서
// ★ D180 (2026-05-19): Email 채널 (SendGrid)
const EmailCampaignsPage = lazyPage(() => import('./pages/EmailCampaignsPage'));
// ★ D181 (2026-05-19): Phase 1 영구 개선 — Memory + Batch + Citations
const AiMemoryPage = lazyPage(() => import('./pages/AiMemoryPage'));
const AiBatchesPage = lazyPage(() => import('./pages/AiBatchesPage'));
const AiExplainPage = lazyPage(() => import('./pages/AiExplainPage'));
const OnboardingWizardPage = lazyPage(() => import('./pages/OnboardingWizardPage')); // ★ D219+ Part 2 온보딩 Wizard 7 step
const SegmentsPage = lazyPage(() => import('./pages/SegmentsPage')); // ★ D220+ Task 6 세그먼트 관리
// ★ D187 (2026-05-20): Journey Builder Lite — 7 표준 여정 + 자연어 진입
const JourneysPage = lazyPage(() => import('./pages/JourneysPage'));
// ★ D192 (2026-05-22): Journey monitoring + 통계 페이지 신규
const JourneyDetailPage = lazyPage(() => import('./pages/JourneyDetailPage'));
const JourneyStatsPage = lazyPage(() => import('./pages/JourneyStatsPage'));
// ★ 2026-09-29 여정 V2 1차 — 생애 지도(읽기 전용)
const JourneyMapPage = lazyPage(() => import('./pages/JourneyMapPage'));
// ★ D197 (2026-05-22) Phase B-2: Predictive Suite 대시보드 — AI 자율 예측 분석
const PredictiveDashboardPage = lazyPage(() => import('./pages/PredictiveDashboardPage'));
// ★ D209+ (2026-05-22) Phase D 비용 안전 — AI 호출 월 한도 + cache 통계 대시보드
const AiUsagePage = lazyPage(() => import('./pages/AiUsagePage'));
const QuickCampaignPage = lazyPage(() => import('./pages/QuickCampaignPage'));
// ★ 2026-09-27 만들기 개편 — 결과 화면(받는 사람이 볼 실물 + 누른 곳만 고치기 + 보내기)
const QuickCampaignResultPage = lazyPage(() => import('./pages/QuickCampaignResultPage'));
const CampaignAgencyPage = lazyPage(() => import('./pages/CampaignAgencyPage')); // ★ 2026-07-09 CRM 캠페인 대행 접수
const AdminCampaignAgencyPage = lazyPage(() => import('./pages/AdminCampaignAgencyPage')); // ★ 2026-07-09 캠페인 대행 설계

// ★ 세션 타이머 Context — 헤더 등에서 남은 시간 표시용
interface SessionTimerContextType {
  remainingSeconds: number;
  totalSeconds: number;
  extendSession: () => void;
}
export const SessionTimerContext = createContext<SessionTimerContextType>({
  remainingSeconds: 0,
  totalSeconds: 0,
  extendSession: () => {},
});

// ★ 2026-07-03 에이전트(QTmsg) 전용 회사 허용 라우트 — 이 외 전 라우트는 /kakao-rcs로 회수.
//   메뉴 숨김이 아니라 라우트 자체 차단 (URL 직접 입력 누수 방지). 동종 메시징 업체 대시보드 노출 차단이 목적.
// ★ 2026-07-20 Harold 확정: 에이전트 전용 = 3메뉴만 — 발송결과·발신번호(/manage 축소 탭)·카카오 템플릿 등록(/kakao-rcs)
// ★ 2026-10-29 /security-report = 보안 점검 기록(정적 공지 화면 · 대시보드 내용 0) — 공지 카드의 「점검 기록 보기」가 되돌려지지 않게(Codex 설계 1R)
const AGENT_ALLOWED_PATHS = ['/kakao-rcs', '/manage', '/security-report'];

// 인증 필요 라우트
function PrivateRoute({ children, allowedTypes }: { children: React.ReactNode; allowedTypes?: string[] }) {
  const { isAuthenticated, user } = useAuthStore();
  const location = useLocation();

  if (!isAuthenticated) {
    // ★ 2026-10-04 로그인 뒤 가려던 화면으로(허용 경로만 · utils/login-return)
    rememberLoginReturn(`${location.pathname}${location.search}`);
    return <Navigate to="/login" replace />;
  }

  if (allowedTypes && user && !allowedTypes.includes(user.userType)) {
    return <Navigate to="/login" replace />;
  }

  // ★ 2026-07-03 에이전트 전용 게이팅 — 허용 목록 외 전부 /kakao-rcs
  if (isAgentOnlyCompany(user) && !AGENT_ALLOWED_PATHS.includes(location.pathname)) {
    return <Navigate to="/kakao-rcs" replace />;
  }

  return <>{children}</>;
}

// ★ 2026-10-09 시연 회사 띠(설계서 docs/2026-10-09-demo-company-design.md §6) — 로그인 응답 company.isDemo 일 때만 · 모든 화면 위 한 줄
function DemoCompanyBanner() {
  const { isAuthenticated, user } = useAuthStore();
  const location = useLocation();
  // ★ 2026-11-19 C145 — 로그인 사용자용 전역 부품은 공개 경로에서 그리지 않는다(utils/public-paths)
  if (!isAuthenticated || !user?.company?.isDemo || isPublicPath(location.pathname)) return null;
  return (
    <div role="status" className="w-full bg-slate-800 text-slate-100 text-[12.5px] leading-7 px-4 text-center truncate" data-demo-banner>
      시연 회사 · 고객·구매는 매일 만들어지는 가상 데이터이고 문자는 실제로 나가지 않습니다
    </div>
  );
}

// 세션 감시 + 다른 창 새 로그인 안내 창
// ★ 2026-11-19 C145 — 끊김 판정 · 지우기 · 이동은 로그인 끝 처리 CT(utils/session-end) 하나가 한다.
//   이 창은 「이 브라우저의 다른 창에서 새로 로그인」(로그인 필요 경로)일 때만 뜬다 → 확인 = 새로 불러오기(새 로그인으로 처음부터 · 새 로그인의 토큰은 지우지 않는다).
function SessionGuard() {
  const [modalMessage, setModalMessage] = useState('');

  useSessionGuard();

  useEffect(() => {
    const onNotice = (e: Event) => setModalMessage(String((e as CustomEvent).detail?.message || OTHER_WINDOW_LOGIN_MESSAGE));
    window.addEventListener(SESSION_NOTICE_EVENT, onNotice);
    return () => window.removeEventListener(SESSION_NOTICE_EVENT, onNotice);
  }, []);

  const handleConfirm = () => {
    setModalMessage('');
    window.location.assign('/');
  };

  if (!modalMessage) return null;

  return (
    <>
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes zoomIn {
          from { opacity: 0; transform: scale(0.92); }
          to { opacity: 1; transform: scale(1); }
        }
      `}</style>
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-[9999] animate-[fadeIn_0.2s_ease-out]">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-[zoomIn_0.25s_ease-out]">
          <div className="px-6 pt-8 pb-2 text-center">
            <div className="w-14 h-14 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-7 h-7 text-amber-600" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
              </svg>
            </div>
            <h3 className="text-lg font-bold text-gray-900">세션이 종료되었습니다</h3>
            <p className="text-sm text-gray-500 mt-2 leading-relaxed">{modalMessage}</p>
          </div>
          <div className="px-6 pb-6 pt-4">
            <button
              onClick={handleConfirm}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 rounded-xl text-sm transition-colors"
            >
              새로 열기
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ★ 2026-09-11 서비스 페이지 접속 기록(전송자격인증 4.1) — 로그인 상태에서 화면이 바뀔 때 한 번 알린다.
//   판정·정규화·묶음은 서버 CT(backend utils/access-log.ts)가 한다. 여기서는 경로만 보낸다(쿼리·해시 제외).
//   실패는 무시한다 — 접속 기록이 화면 이용을 막으면 안 된다.
function PageViewTracker() {
  const location = useLocation();
  const { isAuthenticated } = useAuthStore();
  const lastSentRef = useRef('');

  useEffect(() => {
    if (!isAuthenticated) {
      lastSentRef.current = '';
      return;
    }
    const path = location.pathname;
    if (path === lastSentRef.current) return;
    const token = localStorage.getItem('token');
    if (!token) return;
    lastSentRef.current = path;
    fetch('/api/auth/page-view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ path }),
      keepalive: true,
    }).catch(() => { /* 접속 기록 실패는 화면에 영향 없음 */ });
  }, [location.pathname, isAuthenticated]);

  return null;
}

// 세션 타임아웃 (비활동 감지 → 자동 로그아웃) + Context Provider
function SessionTimeoutGuard({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { isAuthenticated, token } = useAuthStore();
  // ★ 2026-12-03 대신 작업 로그인 = 쉬는 시간 끊기 · 연장 0(끝 = 허가 끝 시각 · 서버가 정한다)
  const proxy = proxyGrantOfToken(token) !== null;

  // ★ 2026-11-19 C145 — 끝 처리 CT 하나(공개 경로 = 로그아웃만 · 이동 0) · 서버 세션은 살아 있으므로 서버도 끊는다
  const handleSessionLogout = useCallback(() => {
    endClientSession({ endedToken: useAuthStore.getState().token, serverReason: '장시간 활동이 없어 자동 로그아웃되었습니다.', serverAlive: true });
  }, []);

  const { showWarningModal, remainingSeconds, totalSeconds, extendSession, handleLogout } =
    useSessionTimeout({ onLogout: handleSessionLogout, enabled: isAuthenticated && !proxy });

  return (
    <SessionTimerContext.Provider value={{ remainingSeconds, totalSeconds, extendSession }}>
      {children}
      {isAuthenticated && !isPublicPath(location.pathname) && (
        <SessionTimeoutModal
          isOpen={showWarningModal}
          remainingSeconds={remainingSeconds}
          onExtend={extendSession}
          onLogout={handleLogout}
        />
      )}
    </SessionTimerContext.Provider>
  );
}

// ★ 2026-07-17 축 A — lazy 페이지 청크 로딩 중 폴백 (다크 톤 + violet 액센트, 페이지 배경과 동일 룩)
function PageLoadingFallback() {
  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-violet-500/30 border-t-violet-500 rounded-full animate-spin" />
    </div>
  );
}

// ★ Codex 확인 라운드 — 청크 로드가 자동 새로고침 후에도 실패한 경우의 복구 화면 (백지 방지)
function PageLoadError() {
  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-white/10 rounded-2xl shadow-2xl p-8 max-w-sm w-full text-center">
        <h3 className="text-white font-bold text-lg">화면을 불러오지 못했습니다</h3>
        <p className="text-white/50 text-sm mt-2 leading-relaxed">네트워크 상태를 확인한 뒤 다시 시도해 주세요.</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-6 w-full bg-violet-600 hover:bg-violet-500 text-white font-medium py-2.5 rounded-xl text-sm transition-colors"
        >
          다시 시도
        </button>
      </div>
    </div>
  );
}

function App() {
  const { loadFromStorage, isAuthenticated, user } = useAuthStore();
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadFromStorage();
    setIsLoading(false);
  }, [loadFromStorage]);

  // ★ 2026-07-17 축 A — 로그인 상태면 "실제 착지 라우트"의 청크를 백그라운드 선로딩 (첫 전환 대기 0).
  //   Codex 확인 라운드 정정: super_admin은 /admin·에이전트 전용은 /kakao-rcs로 가므로
  //   무조건 Dashboard(0.86MB)를 받으면 느린 회선에서 실제 필요한 청크와 경합한다.
  useEffect(() => {
    // ★ Codex 확인 라운드: 선로딩은 로그인/루트 착지 흐름에서만 — 딥링크·새로고침(/settings 등)은
    //   실제 목적 라우트 청크가 우선이라 경합시키지 않는다.
    // ★ 2026-07-18 (Codex 2R): 인증 복원(loadFromStorage) 완료 전엔 판단 금지 — 복원 전 기본값(비로그인)을
    //   보고 슈퍼관리자·에이전트 저장 세션까지 Dashboard를 이중 선로딩하던 결함 차단.
    if (isLoading) return;
    const path = window.location.pathname;
    if (path !== '/' && path !== '/login') return;
    // ★ 2026-07-18 (Codex 2R): '/?mall_id=…'(카페24 공개 진입) 등 쿼리 동반 착지는 별도 동선 —
    //   실제 착지 자원과 경합하지 않도록 선로딩 제외.
    if (window.location.search) return;
    if (!isAuthenticated) {
      // ★ 2026-07-18 (Codex M1 재시도 라운드): 로그인 직후엔 navigate가 먼저라 pathname 가드에 걸려
      //   선로딩이 영영 안 돌던 결함 정정 — 폼 입력 중(대역폭 유휴)에 최다 착지(Dashboard)를 선로딩.
      //   super_admin·에이전트는 소수라 착지 청크는 기존처럼 라우트 렌더 시 로드(과다 선로딩 회피).
      prefetchPage(() => import('./pages/Dashboard'));
      return;
    }
    // 저장된 세션으로 '/'·'/login' 착지(새로고침·재방문) — 사용자 유형별 실제 착지 청크 선로딩.
    if (user?.userType === 'super_admin') prefetchPage(() => import('./pages/AdminDashboard'));
    else if (isAgentOnlyCompany(user)) prefetchPage(() => import('./pages/KakaoRcsPage'));
    else prefetchPage(() => import('./pages/Dashboard'));
  }, [isLoading, isAuthenticated, user]);

  if (isLoading) {
    return <div>로딩 중...</div>;
  }

  return (
    <BrowserRouter>
      {/* ★ 2026-07-04: 전역 스크롤 복원 — 뒤로가기(POP)=이전 위치 복원 / 메뉴·신규(PUSH)=최상단(6/28 유지) */}
      <ScrollManager />
      {/* ★ D212+ (2026-05-23 Harold 명시): Toast 알림 영역 — native alert() 영구 폐기 정합 */}
      <ToastProvider>
      {/* 세션 감시 (로그인 상태일 때만 활성) */}
      <SessionGuard />
      <DemoCompanyBanner />
      {/* ★ 2026-12-03 Team 대신 작업 중 띠 · 막힘 안내(대신 작업 로그인만) */}
      <TeamProxyBand />
      {/* ★ 2026-09-11 서비스 페이지 접속 기록 (전송자격인증 4.1 · 로그인 상태에서만) */}
      <PageViewTracker />
      <SessionTimeoutGuard>

      {/* ★ 2026-07-17 축 A — lazy 페이지 청크 로딩 경계 (fallback = 다크 스피너) + 지속 실패 복구 화면 */}
      <PageErrorBoundary fallback={<PageLoadError />}>
      <Suspense fallback={<PageLoadingFallback />}>
      <Routes>
        {/* 로그인 */}
        <Route path="/login" element={<LoginPage />} />

        {/* 슈퍼관리자 */}
        <Route
          path="/admin"
          element={
            <PrivateRoute allowedTypes={['super_admin']}>
              <AdminDashboard />
            </PrivateRoute>
          }
        />
        <Route
          path="/admin/ai-training"
          element={
            <PrivateRoute allowedTypes={['super_admin']}>
              <AiTrainingDataPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/admin/best-copy"
          element={
            <PrivateRoute allowedTypes={['super_admin']}>
              <BestCopyPage />
            </PrivateRoute>
          }
        />
        {/* ★ 2026-09-03 베스트 구성(참조 골격) — 라우트는 super_admin, 실제 열람은 서버 게이트(BEST_LAYOUT_VIEWER_IDS 기본 ceo)가 결정 */}
        <Route
          path="/admin/best-layout"
          element={
            <PrivateRoute allowedTypes={['super_admin']}>
              <BestLayoutPage />
            </PrivateRoute>
          }
        />
        {/* ★ 2026-10-09 AI 영업 = 페이지(옛 모달) — 라우트는 super_admin, 실제 권한은 서버(isSalesOutreachOperator) */}
        <Route
          path="/admin/outreach"
          element={
            <PrivateRoute allowedTypes={['super_admin']}>
              <SalesOutreachPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/admin/outreach/:jobId"
          element={
            <PrivateRoute allowedTypes={['super_admin']}>
              <SalesOutreachPage />
            </PrivateRoute>
          }
        />
        {/* ★ 2026-12-03 맞춤 제안 주소 — 라우트는 super_admin, 실제 권한은 서버(routes/admin-pitch.ts · AI 영업 허용 계정) */}
        <Route
          path="/admin/pitch"
          element={
            <PrivateRoute allowedTypes={['super_admin']}>
              <PitchPage />
            </PrivateRoute>
          }
        />
        {/* ★ 2026-09-24 AI 영업 네이버 스토어 화면 받기 — 라우트는 super_admin, 실제 권한은 서버(isSalesOutreachOperator) */}
        <Route
          path="/admin/outreach-grab"
          element={
            <PrivateRoute allowedTypes={['super_admin']}>
              <OutreachGrabPage />
            </PrivateRoute>
          }
        />

        {/* ★ D152: FlyerAdminDashboard 라우트 제거 — hanjulDM 분리. admin.hanjuldm.kr 별도 도메인 */}

        {/* 고객사 대시보드 */}
        <Route
          path="/dashboard"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <Dashboard />
            </PrivateRoute>
          }
        />

        {/* 고객사 관리자 전용 — 관리 페이지 */}
        <Route
          path="/manage"
          element={
            <PrivateRoute allowedTypes={['company_admin']}>
              <ManagePage />
            </PrivateRoute>
          }
        />

        {/* 캘린더 */}
        <Route
          path="/calendar"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <CalendarPage />
            </PrivateRoute>
          }
        />

        {/* 기본 리다이렉트 */}
        <Route
          path="/"
          element={
            // ★ 2026-07-03: 과거 App URL(루트)로 mall_id 쿼리 진입 대비 — 쿼리 보존해 카페24 랜딩으로
            new URLSearchParams(window.location.search).get('mall_id') ? (
              <Navigate to={`/cafe24/launch${window.location.search}`} replace />
            ) : /^[A-Za-z0-9_-]{1,64}$/.test(new URLSearchParams(window.location.search).get('siteCode') || '') ? (
              // ★ 2026-10-28 자사몰 대비 M30 — 아임웹 앱 추가가 서비스 주소에 붙여 보내는 siteCode → 연동 화면이 값을 채운다(승인은 사용자가 누른다)
              <Navigate to={`/cdp-settings?connect=imweb&site_code=${new URLSearchParams(window.location.search).get('siteCode')}`} replace />
            ) : isAuthenticated ? (
              user?.userType === 'super_admin' ? (
                <Navigate to="/admin" replace />
              ) : isAgentOnlyCompany(user) ? (
                // ★ 2026-07-03 에이전트 전용 회사 — 카카오&RCS 랜딩
                <Navigate to="/kakao-rcs" replace />
              ) : (
                <Navigate to="/dashboard" replace />
              )
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />

        {/* D69: 자동발송 */}
        <Route
          path="/auto-send"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <AutoSendPage />
            </PrivateRoute>
          }
        />

        {/* ★ 2026-10-29 보안 점검 기록(C) — 고객사 사용자 전부(에이전트 전용 회사 포함 · AGENT_ALLOWED_PATHS) */}
        <Route
          path="/security-report"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <SecurityReportPage />
            </PrivateRoute>
          }
        />

        {/* 채널 확장: 카카오&RCS */}
        <Route
          path="/kakao-rcs"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <KakaoRcsPage />
            </PrivateRoute>
          }
        />

        {/* ★ D163 (2026-05-19) Braze급 SaaS Step 0 — AI Operator placeholder.
            메뉴 게이팅(isBetaAccessAllowed)은 Dashboard.tsx에서 처리. URL 직접 진입은 placeholder 노출. */}
        <Route
          path="/ai-operator"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <AiOperatorPage />
            </PrivateRoute>
          }
        />
        {/* ★ 2026-10-18 AI 한줄로 — 한 줄 입력 · 제안 · 발송(옛 허브 원형 이동) · 기능 12개는 /ai-operator */}
        <Route
          path="/ai-line"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <AiLinePage />
            </PrivateRoute>
          }
        />
        {/* ★ 2026-11-21 C151 한 줄로 묻기 — 고객 묶음 → 인원 · 예산 → 문안 · 도착 확인 → 직접발송 창(요금제 = 서버 관문) */}
        <Route
          path="/ai-ask"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <AiAskPage />
            </PrivateRoute>
          }
        />

        {/* ★ D172 (2026-05-19): 자사몰 연동 (CDP) 설정 — BUSINESS+ */}
        <Route
          path="/cdp-settings"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="connect-shop"><CdpSettingsPage /></PlanGate>
            </PrivateRoute>
          }
        />

        {/* ★ D174 (2026-05-19): 성과 리포트 + AI 다음 캠페인 추천 — BUSINESS+ 베타 */}
        <Route
          path="/performance"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="performance"><PerformancePage /></PlanGate>
            </PrivateRoute>
          }
        />

        {/* ★ D175-A (2026-05-19): Web Push 캠페인 — BUSINESS+ 베타 */}
        <Route
          path="/push-campaigns"
          element={
            <PrivateRoute allowedTypes={['company_admin']}>
              <PushCampaignsPage />
            </PrivateRoute>
          }
        />

        {/* ★ D175-A (2026-05-19): In-app Message 관리 — BUSINESS+ 베타 */}
        <Route
          path="/inapp-messages"
          element={
            <PrivateRoute allowedTypes={['company_admin']}>
              <PlanGate featureId="inapp-message"><InAppMessagesPage /></PlanGate>
            </PrivateRoute>
          }
        />

        {/* ★ D176 (2026-05-19): Continuous Agentic Operator — BUSINESS+ 베타 */}
        <Route
          path="/continuous-operator"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="auto-marketing"><ContinuousOperatorPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ 2026-08-12 마케팅 플래너 Phase 1 — 월간 행사 계획(달력 축). 설계서 = docs/2026-08-12-ax-marketing-planner-design.md */}
        <Route
          path="/marketing-planner"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="marketing-planner"><MarketingPlannerPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ 2026-10-04 마케팅 플래너 보강 — 행사 상세 = 로그인판 확인 화면(승인 · 승인 풀기 · 결과) */}
        <Route
          path="/marketing-planner/events/:id"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="marketing-planner"><PlannerEventDetailPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ 2026-08-13 Phase 2 · ★ 2026-10-04 이달 결과(월간 결재 폐지 · 결과 + 월 대행 취소) */}
        <Route
          path="/marketing-planner/brief/:month"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="marketing-planner"><PlannerBriefPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ 2026-07-02 4차: 마케팅 캘린더 — 1년 시즌 캠페인 AI 설계 → 자동마케팅 등록 */}
        <Route
          path="/marketing-calendar"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <MarketingCalendarPage />
            </PrivateRoute>
          }
        />
        {/* ★ 2026-07-19 P4: AI 이미지 스튜디오 — 상품 누끼 → AI 배경 → 서버 합성 → 라이브러리 */}
        <Route
          path="/image-studio"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="image-studio"><ImageStudioPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ 2026-12-08 C182 영상 스튜디오(예시로 만들기 · 엔진 · 차감 = 숏츠 CF 와 같은 길) · 입구 id = 안내 원장 video-studio(숏츠 CF 직접 쓰기도 영상 스튜디오 소속) */}
        <Route
          path="/video-studio"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="video-studio"><VideoStudioPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ 2026-12-28 C214 음원 스튜디오(설계서 docs/2026-12-28-c214-video-studio-2-audio-studio-design.md §6) */}
        <Route
          path="/audio-studio"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="audio-studio"><AudioStudioPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ 2026-12-21 C199 행사 페이지 스튜디오(설계서 docs/2026-12-21-c199-event-page-studio-design.md · 요금제 = 모바일DM 과 같은 mobile_dm) */}
        <Route
          path="/event-page-studio"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="event-page"><EventPageStudioPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ 2026-12-22 C202 스팸 문안 고치기(설계서 docs/2026-12-22-c202-spam-fix-engine-design.md) */}
        <Route
          path="/spam-fix"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="spam-fix"><SpamFixPage /></PlanGate>
            </PrivateRoute>
          }
        />
        <Route
          path="/image-studio/shorts-cf"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="video-studio"><ShortsCfPage /></PlanGate>
            </PrivateRoute>
          }
        />
        <Route
          path="/image-studio/viral"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="image-studio"><ViralOrderPage /></PlanGate>
            </PrivateRoute>
          }
        />

        {/* ★ D180 (2026-05-19): Email 캠페인 (SendGrid) — BUSINESS+ 베타 (회사 admin) */}
        <Route
          path="/email-campaigns"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="email-campaign"><EmailCampaignsPage /></PlanGate>
            </PrivateRoute>
          }
        />

        {/* ★ D181 (2026-05-19): AI 학습 메모리 (Anthropic Memory tool 패턴) */}
        <Route
          path="/ai-memory"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="ai-memory"><AiMemoryPage /></PlanGate>
            </PrivateRoute>
          }
        />

        {/* ★ D181 (2026-05-19): AI Batch (50% 비용 절감) */}
        <Route
          path="/ai-batches"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <AiBatchesPage />
            </PrivateRoute>
          }
        />

        {/* ★ D181 (2026-05-19): AI에게 질문 (Citations 근거 인용) */}
        <Route
          path="/ai-explain"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <AiExplainPage />
            </PrivateRoute>
          }
        />

        {/* ★ D219+ Part 2 (2026-05-27): AI 오퍼레이션 무료체험 사용자 온보딩 Wizard 7 step */}
        <Route
          path="/onboarding"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <OnboardingWizardPage />
            </PrivateRoute>
          }
        />
        {/* ★ D220+ Task 6 (2026-05-27): 고객 세그먼트 관리 메뉴 — Braze 동급 자산 */}
        <Route
          path="/segments"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <SegmentsPage />
            </PrivateRoute>
          }
        />
        {/* ★ D187 (2026-05-20): Journey Builder Lite — 7 표준 여정 + 자연어 진입 */}
        <Route
          path="/ai-journeys"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="journeys"><JourneysPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ 2026-09-29 여정 V2 1차: 여정 지도(생애 레인 · 여정 사이 선 · 빈 곳 찾기) — :id 보다 먼저 */}
        <Route
          path="/ai-journeys/map"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="journeys"><JourneyMapPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ D192 (2026-05-22): Journey 상세 — 진입 사용자 리스트 + step별 진행 매트릭스 */}
        <Route
          path="/ai-journeys/:id"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="journeys"><JourneyDetailPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ D192 (2026-05-22): Journey 통계 — 전체 통계 + 등급별 + 시간대 + 요일 + Variant Bandit */}
        <Route
          path="/ai-journeys/:id/stats"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="journeys"><JourneyStatsPage /></PlanGate>
            </PrivateRoute>
          }
        />
        {/* ★ D197 (2026-05-22) Phase B-2: Predictive Suite 대시보드 */}
        <Route
          path="/predictive"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="predictive"><PredictiveDashboardPage /></PlanGate>
            </PrivateRoute>
          }
        />

        {/* ★ D209+ (2026-05-22) Phase D 비용 안전 매트릭스 — AI 호출 월 한도 + cache 통계 */}
        <Route
          path="/ai-usage"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <AiUsagePage />
            </PrivateRoute>
          }
        />

        {/* ★ 2026-07-08 원클릭 캠페인 (행사·이미지 → DM·이메일·인앱 초안) */}
        <Route
          path="/quick-campaign"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="quick-campaign"><QuickCampaignPage /></PlanGate>
            </PrivateRoute>
          }
        />

        <Route
          path="/quick-campaign/result"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="quick-campaign"><QuickCampaignResultPage /></PlanGate>
            </PrivateRoute>
          }
        />

        {/* ★ 2026-07-09 CRM 캠페인 대행 — 고객사 접수(비즈니스+ 게이트는 페이지/백엔드 이중) + 슈퍼관리자 설계 */}
        <Route
          path="/campaign-agency"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <CampaignAgencyPage />
            </PrivateRoute>
          }
        />
        <Route
          path="/admin/campaign-agency"
          element={
            <PrivateRoute allowedTypes={['super_admin']}>
              <AdminCampaignAgencyPage />
            </PrivateRoute>
          }
        />

        {/* ★ D130: 발신프로필 관리 (슈퍼관리자) */}
        <Route
          path="/admin/alimtalk-senders"
          element={
            <PrivateRoute allowedTypes={['super_admin']}>
              <AlimtalkSendersPage />
            </PrivateRoute>
          }
        />

        {/* ★ 모바일 DM 빌더 (프로 요금제 이상) */}
        <Route
          path="/dm-builder"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="mobile-dm"><DmBuilderPage /></PlanGate>
            </PrivateRoute>
          }
        />

        <Route path="/settings" element={<PrivateRoute><Settings /></PrivateRoute>} />
        <Route path="/unsubscribes" element={<PrivateRoute><Unsubscribes /></PrivateRoute>} />
        {/* ★ 2026-09-03 공개 라우트 — 비로그인 방문자도 요금제를 본다(소개 페이지 CTA). 로그인 전용 구역은 PricingPage가 isAuthenticated로 가른다 */}
        <Route path="/pricing" element={<PricingPage />} />
        {/* ★ 2026-10-07 소개 페이지 — 숨김(Harold: 허용 계정 hoyun 만 · 미팅 시연용 · 판정 = 서버 /api/ai/about-page/access) */}
        <Route path="/about" element={<PrivateRoute><AboutGate><AboutPage /></AboutGate></PrivateRoute>} />
        <Route path="/agency-send" element={<PrivateRoute><AgencySendPage /></PrivateRoute>} />
        <Route path="/inbox" element={<PrivateRoute><InboxPage /></PrivateRoute>} />
        {/* ★ 2026-09-20 SNS 채널 — 허브 카드 경로라 PlanGate 가 그 기능 id로 걸려 있어야 한다(계약 테스트 7) */}
        <Route
          path="/sns"
          element={
            <PrivateRoute allowedTypes={['company_admin', 'company_user']}>
              <PlanGate featureId="sns"><SnsPage /></PlanGate>
            </PrivateRoute>
          }
        />
        <Route path={GUIDE_PATH} element={<PrivateRoute><GuidePage /></PrivateRoute>} />
        <Route path={`${GUIDE_PATH}/:jobId`} element={<PrivateRoute><GuidePage /></PrivateRoute>} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        {/* ★ 2026-07-03 카페24 앱 실행 랜딩 (심사위원 동선) — 공개, 페이지가 로그인 3분기 판별 */}
        <Route path="/cafe24/launch" element={<Cafe24LaunchPage />} />
        {/* ★1028 M24 몰 승인 확정(로그인 필요 · 요금제 문 밖 = 미가입 계정의 카페24 앱 실행 동선도 확정까지) */}
        <Route path="/oauth-confirm" element={<PrivateRoute allowedTypes={['company_admin']}><OAuthConfirmPage /></PrivateRoute>} />
        {/* D184: 이니시스 결제 결과 fallback (인증 X — 새 창 자동 close 차단 시 표시) */}
        <Route path="/payment/result" element={<PaymentResultPage />} />

        {/* ★ D218+ (2026-05-26): 여정 발송 2시간 전 담당자 알림 안 단축 URL 진입 페이지 (인증 X) */}
        <Route path="/manager-board" element={<ManagerBoardPage />} />
        <Route path="/journey-pause" element={<JourneyPausePage />} />
        <Route path="/journey-pause/:token" element={<JourneyPausePage />} />  {/* ★ 2026-10-18 이미 나간 옛 주소(경로 토큰) · 화면이 읽고 주소에서 지운다 */}

        {/* ★ 2026-08-16 AI 마케팅 진단(퍼널 B — 잠재고객 · 인증 X) — ?src= 영업 링크 식별 */}
        <Route path="/diagnosis" element={<DiagnosisPage />} />
        <Route path="/intro" element={<IntroPage />} />
        <Route path="/jbn" element={<JbnPage />} />
        {/* ★ 2026-11-16 C136 제안 페이지 — 공개 경로지만 로그인 전에는 한 줄과 로그인 단추만 그린다(소개 글 · 그림은 로그인 뒤 서버가 준다 · 화면이 스스로 가른다) */}
        <Route path="/proposal" element={<ProposalPage />} />

        {/* ★ 2026-08-25 대행발송 담당자 링크 승인 (인증 X · 안내 문자 속 주소 ?t=토큰) */}
        <Route path="/agency-approve" element={<AgencyApprovePage />} />
        <Route path="/agency-unlock" element={<AgencyUnlockPage />} />
        <Route path="/charge-approve" element={<ChargeApprovePage />} />
        <Route path="/planner-confirm" element={<PlannerConfirmPage />} />
        <Route path="/planner-recheck" element={<PlannerRecheckPage />} />
        <Route path="/autosend-stop" element={<AutosendStopPage />} />
        <Route path="/team-proxy" element={<TeamProxyPage />} />
        <Route path="/team-proxy/done" element={<TeamProxyDonePage />} />

        {/* 404 */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
      </PageErrorBoundary>
      {/* ★ 2026-08-22 도움말 봇 — 라우트 Suspense 밖(화면을 옮겨도 대화가 안 사라진다), 세션 가드 안(로그인 상태에서만) */}
      <HelpDock Panel={HelpPanel} />
      {/* ★ 2026-10-29 고객 보안 공지 카드(B) — 라우트 밖 하나 · 로그인마다 새로 그린다(안쪽 key) · 도움말 버튼과 같은 자리라 떠 있는 동안 그것을 숨긴다 */}
      <SecurityNoticeCard />
      <BrandInfoGate />
      </SessionTimeoutGuard>
      </ToastProvider>
    </BrowserRouter>
  );
}

export default App;
