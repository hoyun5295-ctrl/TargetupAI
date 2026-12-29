/**
 * JourneyActivationConfirmModal.tsx — D218+ (2026-05-26) 신설
 *
 * 본질: 여정 활성화 직전 자동 검증 + 비용 카드 + 회사 잔액 확인 + 명시적 동의 모달.
 *   - 검증 진행 시각 효과 (6 sub-agent 카드 700ms 간격 — 옛 D210+ Phase 2-fix6 패턴)
 *   - POST /api/ai/operator/journeys/:id/pretest-validate 호출
 *   - 통과 시 = 비용 합산 + 7일 누적 예상 + 회사 잔액 + 확인 버튼
 *   - 통과 X = 실패 step 사유 표시 + AI 자동 재생성 1-click 진입 (placeholder 잔존 차단)
 *   - 확인 → POST /api/ai/operator/journeys/:id/activate
 *
 * 영구 룰 정합:
 *   - feedback_design_quality_minimum_journey_level (다크 톤 + violet 액센트 + Source caption)
 *   - feedback_no_native_browser_dialog (ConfirmModal + useToast 활용)
 *   - feedback_marketing_user_ux_priority (사용자 클릭 수 = 활성화 + 확인 = 2회)
 *   - db_alter_safety_net (503 분기 처리)
 */

import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import JourneyModalShell from './JourneyModalShell';
import {
  X, Sparkles, CheckCircle2, AlertTriangle, Loader2, Wallet, TrendingUp,
  ShieldCheck, MessageSquare, FileText, Hash, Calculator, Wand2, Clock,
} from 'lucide-react';
import { useToast } from '../ToastProvider';
import CreditConfirmModal from '../credit/CreditConfirmModal';
import { journeyCapHelp } from '../../utils/journey-cap-copy';
import { RESUME_CHOOSE_FROM_LIST, creditOperation, resumeDoneLine, withOlderFailedLine, type ResumeChoiceView } from '../../utils/journey-credit-copy';
import { OPERATION_MONTHLY_CAP, creditCost } from '../../constants/credit';
import type { ResumePick } from './ResumeTimingChoice';

interface Props {
  journeyId: string;
  journeyName: string;
  journeyStatus: string;
  /** ★ 2026-07-10 목표 달성 시 자동 종료 — 활성화 직전 마지막 확인 표시(옵션 상태) */
  goalExitEnabled?: boolean;
  /** ★ 2026-08-02 §13-5 — 현재 저장된 "한 번에 보낼 최대 인원". ★ 2026-11-01 선택(없으면 제한 없음). */
  thresholdRecipients?: number | null;
  /** ★ 2026-10-20 V.3 §5-1 — 이번에 켜면 내는 처음 켜기 크레딧(서버 판정 · 계보당 1번 · 새 판 초안 · 다시 켜기 = 0). 0 이면 크레딧 확인 창을 띄우지 않는다. */
  activationCost?: number;
  onClose: () => void;
  onActivated: () => void;
  token: string;
  /** ★ 2026-12-16 C189 — 다시 켜기 창이 넘긴 보낼 때(없음 = 'ask' · 켜는 순간 서버가 고를 것을 다시 센다) */
  resumeTiming?: ResumePick | 'ask';
  /** ★ C189 — 서버가 RESUME_TIMING_REQUIRED(켜지 않음)를 주면 그 셈을 다시 켜기 창에 넘긴다(없음 = 알림으로 안내) */
  onResumeChoice?: (rc: ResumeChoiceView) => void;
}

interface FailedStep {
  stepId: string;
  variantId?: string;
  reason: 'placeholder_unedited' | 'variable_mapping_invalid' | 'spam_filter_failed' | 'spam_check_unavailable' | 'spam_check_pending' | 'subject_missing' | 'alimtalk_template_unusable' | 'copy_issue';
  details: string;
  matchedStopWords?: string[];
}

interface ValidationResult {
  ok: boolean;
  failedSteps: FailedStep[];
  totalCost: number;
  estimatedWeeklyTriggerCount: number;
  confidenceScore: number;
  /** ★ 2026-11-02 발송 갈래 한 줄(서버 계약 · 한 번 보내기 · 날짜 기준 = null) */
  sendTimingLine?: string | null;
  perCarrierScore?: {
    skt: number;
    kt: number;
    lguplus: number;
  };
}

interface CompanyBalance {
  balance: number;
}

const REASON_LABEL: Record<FailedStep['reason'], string> = {
  placeholder_unedited: '채울 자리가 남아 있어요',
  variable_mapping_invalid: '알림톡 변수 연결이 비었어요',
  spam_filter_failed: '스팸 차단에 걸려요',
  // ★ 2026-10-25 #14 — 검사 장애(시간 초과 등)는 문안 문제가 아니다 → 고치기 대신 다시 검증
  spam_check_unavailable: '스팸 검사를 마치지 못했어요',
  // ★ 2026-11-01 B1-4 — 확인 중 · 검사 중(문안 문제 아님 · 잠시 뒤 다시 켜면 같은 검사를 이어 봄)
  spam_check_pending: '스팸 검사 결과를 확인하고 있어요',
  subject_missing: 'LMS 제목이 없어요',
  alimtalk_template_unusable: '알림톡 템플릿을 지금 보낼 수 없어요',
  copy_issue: '보낼 글에 고칠 곳이 있어요',
};

const SUB_AGENT_CARDS = [
  { icon: FileText, label: '채울 자리 확인', color: 'from-violet-500 to-purple-500' },
  { icon: Hash, label: '알림톡 변수 연결 확인', color: 'from-fuchsia-500 to-pink-500' },
  { icon: MessageSquare, label: 'LMS 제목 확인', color: 'from-indigo-500 to-blue-500' },
  { icon: ShieldCheck, label: '통신 3사 스팸 검사', color: 'from-cyan-500 to-teal-500' },
  { icon: Calculator, label: '비용 · 7일 예상', color: 'from-emerald-500 to-green-500' },
  { icon: Wallet, label: '잔액 확인', color: 'from-amber-500 to-orange-500' },
];

export default function JourneyActivationConfirmModal({
  journeyId, journeyName, journeyStatus, goalExitEnabled, thresholdRecipients, activationCost, onClose, onActivated, token,
  resumeTiming = 'ask', onResumeChoice,
}: Props) {
  const toast = useToast();
  const navigate = useNavigate();
  const [capInput, setCapInput] = useState(thresholdRecipients != null ? String(thresholdRecipients) : '');
  /** 서버에 저장된 값 — prop은 목록에서 오므로 저장 직후 갱신되지 않는다. 이걸 안 두면 저장·재검증이 반복된다. */
  const [savedCap, setSavedCap] = useState<number | null>(thresholdRecipients ?? null);
  const [phase, setPhase] = useState<'validating' | 'failed' | 'ready' | 'activating' | 'migration_pending' | 'callback_confirm' | 'overlap'>('validating');
  // ★ 2026-10-20 V.3 §6-4 — 하나씩 켜기 겹침 확인(서버 409 OVERLAP_UNRESOLVED · 고른 쌍을 실어 다시 보낸다 · 서버가 저장해 다음에는 새 쌍만 묻는다).
  const [overlapPairs, setOverlapPairs] = useState<string[] | null>(null);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const [result, setResult] = useState<ValidationResult | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creditConfirm, setCreditConfirm] = useState(false);
  const [callbackConfirm, setCallbackConfirm] = useState<{ count: number; details: { phone: string; excludedCount: number }[]; message: string } | null>(null);

  // sub-agent 카드 700ms 간격 진행
  useEffect(() => {
    if (phase !== 'validating') return;
    if (activeCardIndex >= SUB_AGENT_CARDS.length) return;
    const t = setTimeout(() => setActiveCardIndex((i) => i + 1), 700);
    return () => clearTimeout(t);
  }, [phase, activeCardIndex]);

  // ★ 2026-10-20 V.3(Codex 적대 B3 · B 2R) — 키 처리는 공용 껍데기(JourneyModalShell)가 맡는다: 초점 진입 · Tab 순환 · Esc · 닫은 뒤 초점 복귀 ·
  //   화면 맨 위 창만(작업 화면 위에서 열려도 아래 창이 받지 않는다 · 크레딧 확인 창이 위에 있으면 그 창 몫). 켜는 중에는 닫히지 않는다.

  // 검증 + 잔액 fetch 동시 진행
  useEffect(() => {
    runValidate();
  }, []);

  const runValidate = async () => {
    setPhase('validating');
    setActiveCardIndex(0);
    setError(null);
    try {
      const [validateRes, balanceRes] = await Promise.all([
        fetch(`/api/ai/operator/journeys/${journeyId}/pretest-validate`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`/api/balance`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null),
      ]);

      if (validateRes.status === 503) {
        setPhase('migration_pending');
        return;
      }

      const validateData = await validateRes.json();
      if (!validateRes.ok) {
        setError(validateData?.error || '활성화 검증 오류');
        setPhase('failed');
        return;
      }
      setResult(validateData);
      // ★ 2026-08-02 Codex 2R — 검증하는 사이에 스텝·옵션이 바뀌면 통과로 기록하지 않는다(서버 판정).
      //   실패 항목이 없는 실패라 사유를 따로 보여주지 않으면 화면이 빈 채로 멈춘다.
      if (validateData?.staleRevision) {
        setError(validateData?.error || '검증하는 사이에 여정이 바뀌었습니다. 한 번 더 검증해 주세요.');
      }

      if (balanceRes && balanceRes.ok) {
        const balanceData: CompanyBalance = await balanceRes.json();
        setBalance(Number(balanceData?.balance || 0));
      }

      // sub-agent 카드 6건 완료될 때까지 추가 대기 (시각 효과 본질)
      const minDelayMs = SUB_AGENT_CARDS.length * 700 + 300;
      await new Promise((resolve) => setTimeout(resolve, minDelayMs));

      setPhase(validateData.ok ? 'ready' : 'failed');
    } catch (e: any) {
      setError(e?.message || '검증 호출 오류');
      setPhase('failed');
    }
  };

  const runActivate = async (confirmExclusion = false, acks: string[] = overlapPairs || []) => {
    // ★ 2026-08-02 §13-5 — 상한을 먼저 저장하고 활성화한다. 순서를 바꾸면 활성화가 옛 값으로 판정된다.
    //   ⛔ 저장이 실패하면 활성화하지 않는다 — 상한 없이 켜지는 것이 이 입력을 만든 이유 자체를 없앤다.
    // ⛔ 2026-08-02 Codex 4R — 저장·비교·표시가 **같은 값**을 써야 한다.
    //   1.5를 넣으면 서버엔 1이 저장되는데 입력칸은 1.5로 남아, 다음 확인에서도 다르다고 판정해
    //   저장과 재검증만 무한히 반복하고 활성화에 도달하지 못한다.
    // ★ 2026-11-01 Harold — 최대 인원 = 선택. 비우면 제한 없음(null · 조건에 맞는 분 모두 · 날짜 기준 · 한 번 보내기 = 끝까지 · 사건 · 상태 = 회차당 10만 · 남은 분 다음 회차) · 넣으면 1 이상 정수.
    const capEmpty = !capInput.trim();
    const capNum: number | null = capEmpty ? null : Math.floor(Number(capInput));
    if (capNum != null && (!Number.isFinite(capNum) || capNum < 1)) {
      toast.warning('한 번에 보낼 최대 인원은 1 이상 정수로 넣거나 비워 주세요.');
      return;
    }
    if (capNum != null && String(capNum) !== capInput.trim()) setCapInput(String(capNum));
    if (capNum !== savedCap) {
      try {
        const optRes = await fetch(`/api/ai/operator/journeys/${journeyId}/options`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ thresholdRecipients: capNum }),
        });
        const optData = await optRes.json().catch(() => ({}));
        if (!optRes.ok || !optData?.success) {
          toast.error(optData?.error || '최대 인원 저장 실패');
          return;
        }
      } catch (e: any) {
        toast.error(e?.message || '최대 인원 저장 중 오류');
        return;
      }
      // ⛔ 2026-08-02 Codex 3R — 설정을 바꿨으면 **바꾼 구성으로 다시 검증**해야 켤 수 있다.
      //   옵션 변경은 서버에서 사전검사 통과를 무효로 만든다(검사받지 않은 구성으로 발송이 시작되는 것을 막는 규약).
      setSavedCap(capNum);
      toast.info(capNum == null ? '최대 인원을 비웠어요. 바뀐 설정으로 다시 검증합니다.' : '최대 인원을 저장했습니다. 바뀐 설정으로 다시 검증합니다.');
      await runValidate();
      return;
    }
    setPhase('activating');
    try {
      const res = await fetch(`/api/ai/operator/journeys/${journeyId}/activate/v2`, {   // ★ 구현 1R #5 보낼 때를 읽는 주소
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ confirmCallbackExclusion: confirmExclusion, acknowledgedOverlaps: acks, resumeTiming }),
      });
      const data = await res.json();
      // ★ C189 — 멈춘 동안 예정 시각이 지난 고객이 있어 켜지 않았다 → 두 단추는 다시 켜기 창 한 곳
      if (data?.code === 'RESUME_TIMING_REQUIRED' && data.resumeChoice) {
        if (onResumeChoice) onResumeChoice(data.resumeChoice);
        else toast.info(RESUME_CHOOSE_FROM_LIST);
        onClose();
        return;
      }
      if (data?.code === 'OVERLAP_UNRESOLVED' && Array.isArray(data.pairs)) {
        setOverlapPairs(data.pairs.map(String));
        setPhase('overlap');
        return;
      }
      if (res.ok && data.success) {
        // ★ 2026-11-02 E1-2 — 한 번 보내기 받는 분 넣기가 잠깐 막힘 = 켜짐 그대로 · 30분 안에 자동으로 다시 넣는다
        toast.success(withOlderFailedLine(data.dispatchPending ? '켰어요. 받는 분을 넣는 중이에요(30분 안에 자동으로 다시 넣어요).' : resumeDoneLine(data.resume) ?? '여정이 활성화되었습니다', data.resume));
        onActivated();
        onClose();
      } else if (data?.callbackConfirmRequired) {
        // 매장번호 발송(store 모드) 미등록 회신번호 — 실패 예정 인원 고지 후 재확인
        setCallbackConfirm({
          count: Number(data.callbackUnregisteredCount || 0),
          details: Array.isArray(data.unregisteredDetails) ? data.unregisteredDetails : [],
          message: String(data.message || ''),
        });
        setPhase('callback_confirm');
      } else {
        toast.error(data?.error || '활성화 오류');
        setPhase('ready');
      }
    } catch (e: any) {
      toast.error(e?.message || '활성화 호출 오류');
      setPhase('ready');
    }
  };

  // ★ 2026-10-23 여정 결함 0(B-1020-3) — 걸린 칸 고치기 = 작업 화면의 그 칸(주소 ?journey=&step= · 목록 · 지도 · 작업 화면 어디서 켜도 같은 자리).
  //   옛: 토스트에 내부 화면 이름을 보이고 아무도 듣지 않는 이벤트(journey:expand-step)를 쐈다.
  const onRegenerate = (failedStep: FailedStep) => {
    onClose();
    navigate(`/ai-journeys?journey=${encodeURIComponent(journeyId)}&step=${encodeURIComponent(failedStep.stepId)}`);
  };

  // ★ 1229 C218 — 처음 켜기(한 번) + 보내는 날마다(한 달 최대) · 켜기 전에 알린다
  const operationLine = creditOperation(creditCost('journey-operation'), OPERATION_MONTHLY_CAP);

  const isInsufficientBalance = balance != null && result != null && balance < result.totalCost;

  return (
    <>
      <CreditConfirmModal
        open={creditConfirm}
        source="journey-activate"
        description={operationLine}
        onConfirm={() => { setCreditConfirm(false); void runActivate(); }}
        onCancel={() => setCreditConfirm(false)}
      />
      <JourneyModalShell open onClose={onClose} labelledBy="jact-title" panelClassName="w-full max-w-2xl" zIndexClassName="z-[90]" disableDismiss={phase === 'activating'}>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden text-slate-900">
        {/* 헤더 */}
        <div className="flex items-center justify-between p-5 border-b border-slate-200 bg-gradient-to-r from-violet-50 via-fuchsia-50 to-purple-50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-violet-500/30">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 id="jact-title" className="text-base font-semibold text-slate-900">
                여정 활성화 자동 검증
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {journeyName}
                <span className={`ml-2 px-1.5 py-0.5 rounded text-[10px] ${goalExitEnabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                  목표 달성 자동 종료 {goalExitEnabled ? '켜짐' : '꺼짐'}
                </span>
              </p>
            </div>
          </div>
          {phase !== 'activating' && (
            <button
              onClick={onClose}
              className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors"
              aria-label="닫기"
            >
              <X className="w-4 h-4 text-slate-500" />
            </button>
          )}
        </div>

        {/* 본문 */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 검증 진행 시각 효과 */}
          {phase === 'validating' && (
            <div>
              <div className="text-[11px] text-slate-500 mb-3 flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 animate-spin text-violet-700" />
                AI 자율 진단 진행 중: 모든 step + variant 일제 검증
              </div>
              <div className="grid grid-cols-2 gap-2">
                {SUB_AGENT_CARDS.map((card, i) => {
                  const Icon = card.icon;
                  const isActive = i < activeCardIndex;
                  const isCurrent = i === activeCardIndex - 1;
                  return (
                    <div
                      key={card.label}
                      className={`p-3 rounded-xl border transition-all duration-500 ${
                        isActive
                          ? 'bg-white border-slate-300 opacity-100'
                          : 'bg-white border-slate-100 opacity-40'
                      } ${isCurrent ? 'ring-1 ring-violet-300 shadow-lg shadow-violet-500/10' : ''}`}
                    >
                      <div className="flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-lg bg-gradient-to-br ${card.color} flex items-center justify-center flex-shrink-0`}>
                          {isActive && !isCurrent ? (
                            <CheckCircle2 className="w-4 h-4 text-slate-900" />
                          ) : isCurrent ? (
                            <Loader2 className="w-3.5 h-3.5 text-slate-900 animate-spin" />
                          ) : (
                            <Icon className="w-3.5 h-3.5 text-slate-900" />
                          )}
                        </div>
                        <span className="text-[12px] text-slate-700 leading-tight">{card.label}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* DB 마이그레이션 대기 */}
          {phase === 'migration_pending' && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
                <div>
                  <div className="text-[13px] font-semibold text-amber-900">잠시 후 다시 시도해 주세요</div>
                  <div className="text-[12px] text-amber-900 mt-1 leading-relaxed">
                    여정 자동 검증 기능을 준비 중입니다. 잠시 후 다시 활성화를 눌러주세요.
                    계속 반복되면 고객센터로 문의해 주세요.
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 통과 — 비용 + 잔액 + 확인 카드 */}
          {phase === 'ready' && result && (
            <div className="space-y-3">
              {/* ★ 2026-08-02 §13-5 — 한 번에 보낼 최대 인원 받는 자리 · ★ 2026-11-01 Harold — 선택(비우면 제한 없음 · 돈이 나가는 갈림길이라 이유 한 줄) */}
              <div className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="flex items-center gap-2 mb-1.5">
                  <ShieldCheck className="w-4 h-4 text-violet-700" />
                  <span className="text-[12px] font-semibold text-slate-700">한 번에 보낼 최대 인원</span>
                  <span className="text-[11px] text-slate-400">선택</span>
                </div>
                <input
                  type="number"
                  min={1}
                  value={capInput}
                  onChange={(e) => setCapInput(e.target.value)}
                  placeholder="비우면 제한 없음"
                  className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-violet-300 focus:outline-none"
                />
                <p className={`text-[11px] mt-1.5 ${capInput.trim() ? 'text-slate-400' : 'text-amber-800'}`}>
                  {/* ★ 2026-11-05 C103 F5 — 최대 인원 뜻 = 공용 문구 한 곳([시작] 카드 · 켜기 전 점검 창과 같은 글) */}
                  {journeyCapHelp(capInput.trim() ? Number(capInput) : null, false)}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="flex items-center gap-2 mb-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                  <div className="text-[14px] font-semibold text-emerald-900">자동 검증 통과: 모든 칸이 보낼 준비가 됐어요</div>
                </div>
                {result.confidenceScore > 0 && (
                  <div className="text-[12px] text-emerald-900">
                    스팸필터 신뢰도 점수: <span className="font-mono font-semibold">{result.confidenceScore}</span> / 100
                    {result.perCarrierScore && (
                      <div className="grid grid-cols-3 gap-1 mt-2 text-[10px] text-emerald-900">
                        <div>SKT {result.perCarrierScore.skt}</div>
                        <div>KT {result.perCarrierScore.kt}</div>
                        <div>LG U+ {result.perCarrierScore.lguplus}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {result.sendTimingLine && (
                <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] leading-relaxed text-slate-700">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden />
                  <span>{result.sendTimingLine}</span>
                </div>
              )}

              {/* 비용 카드 */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-4 rounded-xl bg-white border border-slate-200">
                  <div className="flex items-center gap-2 mb-1">
                    <Calculator className="w-4 h-4 text-violet-700" />
                    <span className="text-[11px] text-slate-500">7일 누적 예상 비용</span>
                  </div>
                  <div className="text-xl font-bold text-slate-900 font-mono">
                    {result.totalCost.toLocaleString()}원
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">
                    7일 트리거 {result.estimatedWeeklyTriggerCount.toLocaleString()}건 × step 단가
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white border border-slate-200">
                  <div className="flex items-center gap-2 mb-1">
                    <Wallet className="w-4 h-4 text-amber-700" />
                    <span className="text-[11px] text-slate-500">회사 현재 잔액</span>
                  </div>
                  <div className={`text-xl font-bold font-mono ${isInsufficientBalance ? 'text-rose-700' : 'text-slate-900'}`}>
                    {balance != null ? `${balance.toLocaleString()}원` : '조회 불가'}
                  </div>
                  {isInsufficientBalance && (
                    <div className="text-[10px] text-rose-700 mt-1 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      잔액이 모자라요. 충전해 주세요
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px] leading-relaxed text-slate-700 break-keep">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-violet-700" aria-hidden />
                <span>{(activationCost ?? 0) > 0 ? `켜면 ${(activationCost ?? 0).toLocaleString('ko-KR')}크레딧이 한 번 차감돼요. ` : ''}{operationLine}</span>
              </div>

              <div className="p-3 rounded-xl bg-violet-50 border border-violet-200">
                <div className="flex items-start gap-2">
                  <TrendingUp className="w-4 h-4 text-violet-700 flex-shrink-0 mt-0.5" />
                  <div className="text-[12px] text-violet-900 leading-relaxed">
                    켜는 순간 모든 칸과 A/B 문안을 그대로 저장해요. 켠 뒤 칸을 고쳐도 켤 때 문안으로 나가요.
                    문자 칸은 켤 때 검사한 문안으로 나가요. 문안을 고치면 그 자리에서, 그 밖에는 일주일에 한 번 다시 검사해요. 검사에 걸리면 그 칸만 잠시 멈추고 바로 알려 드려요(여정은 멈추지 않아요).
                  </div>
                </div>
              </div>

            </div>
          )}

          {/* 통과 X — 실패 step 사유 + 재생성 */}
          {phase === 'failed' && (
            <div className="space-y-3">
              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-700 flex-shrink-0 mt-0.5" />
                    <div className="text-[12px] text-rose-900">{error}</div>
                  </div>
                </div>
              )}

              {result && result.failedSteps.length > 0 && (
                <>
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-5 h-5 text-rose-700" />
                      <div className="text-[14px] font-semibold text-rose-900">
                        자동 검증에서 {result.failedSteps.length}건이 걸렸어요
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {result.failedSteps.map((fs, i) => (
                      <div key={`${fs.stepId}-${i}`} className="p-3 rounded-xl bg-white border border-slate-200">
                        <div className="flex items-start gap-2 mb-2">
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-mono uppercase">
                            {REASON_LABEL[fs.reason] || fs.reason}
                          </span>
                        </div>
                        <div className="text-[12px] text-slate-700 mb-2">{fs.details}</div>
                        {fs.matchedStopWords && fs.matchedStopWords.length > 0 && (
                          <div className="text-[11px] text-slate-500">
                            걸린 말: {fs.matchedStopWords.slice(0, 5).join(', ')}
                          </div>
                        )}
                        {fs.reason === 'spam_check_unavailable' || fs.reason === 'spam_check_pending' ? (
                          <button
                            onClick={() => void runValidate()}
                            className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold transition-colors"
                          >
                            다시 검증
                          </button>
                        ) : (
                          <button
                            onClick={() => onRegenerate(fs)}
                            className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet-100 hover:bg-violet-100 text-violet-900 text-[11px] font-semibold transition-colors"
                          >
                            <Wand2 className="w-3 h-3" />
                            이 칸 고치기
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                </>
              )}
            </div>
          )}
          {phase === 'overlap' && overlapPairs && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-700 flex-shrink-0 mt-0.5" />
                <div className="text-[13px] text-amber-900 leading-relaxed">
                  <div className="text-[14px] font-semibold">같은 구매로 함께 시작되는 여정이 {overlapPairs.length}쌍 있어요</div>
                  <p className="mt-1">그대로 켜면 같은 구매에 문자가 두 통 갈 수 있어요. 한 통만 보내려면 여정 작업 화면 시작 카드에서 「첫 구매 고객 빼기」나 「돌아온 고객은 환영만」을 켜 주세요.</p>
                </div>
              </div>
            </div>
          )}
          {/* 개별회신번호 발송 — 미등록 회신번호 실패 예정 고지(★ C105 H2 직접발송과 같은 이름 · 같은 규칙) */}
          {phase === 'callback_confirm' && callbackConfirm && (
            <div className="space-y-3">
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-5 h-5 text-amber-700 flex-shrink-0 mt-0.5" />
                  <div>
                    <div className="text-[14px] font-semibold text-amber-900">
                      미등록 개별회신번호: 발송 실패 예정 {callbackConfirm.count.toLocaleString()}명
                    </div>
                    <div className="text-[12px] text-amber-900 mt-1 leading-relaxed">
                      {callbackConfirm.message || '개별회신번호가 등록 발신번호가 아닌 고객은 발송이 자동 실패 처리됩니다.'}
                      {' '}발신번호 관리에서 그 번호를 등록하면 정상 발송됩니다. 회신번호 · 매장 전화번호가 모두 없는 고객은 여정의 보내는 번호로 발송됩니다.
                    </div>
                  </div>
                </div>
              </div>
              {callbackConfirm.details.length > 0 && (
                <div className="p-3 rounded-xl bg-white border border-slate-200">
                  <div className="text-[11px] text-slate-500 mb-2">미등록 개별회신번호별 실패 예정 인원</div>
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {callbackConfirm.details.slice(0, 20).map((d) => (
                      <div key={d.phone} className="flex items-center justify-between text-[12px]">
                        <span className="font-mono text-slate-700">{d.phone}</span>
                        <span className="text-rose-700">{d.excludedCount.toLocaleString()}명 실패</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 액션 */}
        <div className="flex items-center gap-2 p-5 border-t border-slate-200 bg-slate-100">
          {phase === 'ready' && (
            <>
              <button
                onClick={onClose}
                className="flex-1 px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-sm font-medium transition-colors"
              >
                취소
              </button>
              <button
                onClick={(activationCost ?? 0) > 0 ? () => setCreditConfirm(true) : () => runActivate()}
                disabled={isInsufficientBalance}
                className="flex-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-30 disabled:cursor-not-allowed text-white rounded-lg text-sm font-semibold transition-colors"
              >
                {journeyStatus === 'draft' ? '활성화 확인' : '재개 확인'}
              </button>
            </>
          )}

          {phase === 'failed' && (
            <>
              <button
                onClick={onClose}
                className="flex-1 px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-sm font-medium transition-colors"
              >
                닫기
              </button>
              <button
                onClick={runValidate}
                className="flex-1 px-4 py-2 bg-violet-100 hover:bg-violet-200 text-violet-900 rounded-lg text-sm font-semibold transition-colors"
              >
                다시 검증
              </button>
            </>
          )}

          {phase === 'overlap' && (
            <>
              <button
                onClick={onClose}
                className="flex-1 px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-sm font-medium transition-colors"
              >
                취소
              </button>
              <button
                onClick={() => runActivate(false, overlapPairs || [])}
                className="flex-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold transition-colors"
              >
                그래도 켜기
              </button>
            </>
          )}

          {phase === 'callback_confirm' && (
            <>
              <button
                onClick={onClose}
                className="flex-1 px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-sm font-medium transition-colors"
              >
                취소
              </button>
              <button
                onClick={() => runActivate(true)}
                className="flex-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold transition-colors shadow-lg shadow-amber-500/30"
              >
                확인하고 활성화
              </button>
            </>
          )}

          {phase === 'validating' && (
            <div className="w-full text-center text-[11px] text-slate-400">
              검증 진행 중 (5~10초 소요)
            </div>
          )}

          {phase === 'activating' && (
            <div className="w-full text-center text-[12px] text-violet-800 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              활성화 진행 중: snapshot 보존 + 알림 스케줄 등록
            </div>
          )}

          {phase === 'migration_pending' && (
            <button
              onClick={onClose}
              className="w-full px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-sm font-medium transition-colors"
            >
              닫기
            </button>
          )}
        </div>
      </div>
      </JourneyModalShell>
    </>
  );
}
