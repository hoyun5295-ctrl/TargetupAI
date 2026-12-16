/**
 * AgencyApprovePage — 대행발송 담당자 링크 (★ 2026-08-25 신설 · 인증 X · ★ 2026-10-18 축 2 · 3 · 4 + Harold ①)
 *
 * 설계 = docs/2026-08-22-agency-send-design.md §16 · docs/2026-10-16-agency-send-mobile-control-design.md §2 · docs/2026-10-18-planner-v2-design.md §0 ①.
 * 담당자 안내 문자의 주소(#t=토큰)가 여는 화면이다. 폰에서 열리는 것이 기본이므로 모바일 우선 한 컬럼으로 그린다.
 *
 * 할 수 있는 일 = 서버 `actions{}`(utils/agency-send-actions.ts 한 벌)만 그린다:
 *   승인(확인 창 → 실행 · Harold ①) · 취소(확인 창 · 담당자 전원 통보) · 보낼 시각 바꾸기 · 같은 시각으로 다시 진행 ·
 *   맞춤법 제안 골라 고치기(고르면 주 버튼 = [고른 N곳 고치고 다시 검사] · 승인 숨김 · 고치면 이 주소는 닫히고 새 문자가 간다).
 * ★2026-11-05 링크 승인에 인증번호 없음(Harold 「양식의 담당자 번호로 다 나가서 승인」 · 1016 의 링크 인증번호 창을 걷음 · 로그인 인증번호는 계정 로그인에만).
 * ⛔ 서버가 주는 것만 그린다(수신자 명단 없음) · 판정(actions · 409)은 전부 서버 · 문구 줄표 0 · native dialog 0(시각 칸만 native 입력).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CalendarClock, Check, Loader2, RotateCcw, Send, SpellCheck2, X } from 'lucide-react';
import {
  agencyCallbackLabel, formatWhen, linkApprovedCard, lockLinkActions, sendChangeLockStartsAt, toLocalInput, STATUS_LABEL, STATUS_TONE,
  agencyChoiceView, type AgencyLinkActions, type AgencySendStatus, type AgencySpamChoice,
  agencyOverlapAck, agencyOverlapText, type AgencyOverlapView,
} from '../components/agency/agency-send-api';
import { useClockTick } from '../hooks/useClockTick';
import { CUI_BTN_PRIMARY, CUI_PILL_BASE, CUI_PILL_TONE } from '../utils/console-ui';
import { buildAdSubjectFront, adTextOnFront } from '../utils/formatDate';
import { useApproveToken } from '../hooks/useApproveToken';
import LinkConfirmSheet from '../components/link/LinkConfirmSheet';

interface SpellIssueView { id: string; before: string; after: string; kind: 'typo' | 'spacing'; reason: string; blocked?: 'sms_bytes' }

interface ApprovalView {
  label: string;
  status: AgencySendStatus;
  messageType: 'SMS' | 'LMS' | 'MMS';
  subject: string | null;
  content: string;
  isAd: boolean;
  /** ★ 2026-11-16 C137 표기 칸(false = 이메일 접수 = 고객 문안 그대로 · null = 종전) */
  adText?: boolean | null;
  callbackNumber: string;
  /** ★2026-09-13 고객별 회신번호 종류 수(0 = 대표 번호로 나감 · 1 = callbackSole로 나감 · 2 이상 = 고객별) */
  callbackKinds?: number;
  /** 고객별 번호가 한 종류일 때 그 번호(대표 번호와 다를 수 있다) */
  callbackSole?: string | null;
  requestedAt: string;
  recipientCount: number;
  imageCount: number;
  revision: number;
  approvedAt: string | null;
  /** ★2026-09-25 맞춤법 확인 목록(문안 버전에 묶여 서버가 준다) */
  spellIssues?: SpellIssueView[] | null;
  /** ★2026-10-18 이 링크로 할 수 있는 조작(서버 판정 한 벌) · 화면은 lockLinkActions 로 지금 시각 잠금만 덧씌운다 */
  actions?: AgencyLinkActions;
  /** ★ 2026-11-24 지금 문안 = 담당자가 스팸 검사 결과와 관계없이 그대로 보내기를 고른 글(서버 판정 · null = 확인 못 함 · 통과로 쓰지 않는다) */
  spamOverridden?: boolean | null;
  /** ★ 2026-11-24 발송일 당일 검사를 이미 마쳤는가(마지막 검사 중 · 예약 준비 중을 가른다) */
  finalTested?: boolean;
  /** ★ 2026-11-25 채우지 않은 자리(서버 판정 · 승인 확인과 같은 함수 · 설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md §5) */
  blanks?: Array<{ start: number; label: string }>;
  /** ★ 2026-11-25 문안 항목 값이 빈 수신자 수 */
  emptyVarRows?: Array<{ name: string; count: number }>;
  /** ★ 2026-11-27 C167-C 처음 접수한 문안 그대로 승인(서버 판정 · 표시 재료 · 옛 서버 = 없음) */
  choice?: AgencySpamChoice;
  /** ★ 2026-12-16 C191 같은 날 받는 분이 겹치는 다른 접수(같은 계정 범위 · 이 화면은 앞 접수를 취소하지 않는다 · null = 확인 못 함) */
  overlaps?: AgencyOverlapView | null;
}

type Sheet = 'approve' | 'submitted' | 'cancel' | 'reschedule' | 'resume' | 'spell' | null;

type ViewState =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  // forToken = 이 화면 재료가 어느 토큰의 것인가(★Codex 2R 수용) — 재진입으로 토큰이 바뀌면
  // A의 화면으로 B를 승인하는 불일치를 실행 게이트가 막는다
  | { kind: 'ready'; forToken: string; request: ApprovalView; approvable: boolean; blockReason: string | null; notice?: string }
  | { kind: 'done'; request: ApprovalView }
  | { kind: 'cancelled'; request: ApprovalView; pending: boolean }
  | { kind: 'fixed'; count: number };

/** 화면 껍데기 — 컴포넌트 바깥에 둔다(안에 두면 렌더마다 새 컴포넌트라 시각 칸 입력이 다시 마운트된다) */
function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-neutral-50 flex flex-col">
      <header className="bg-white border-b border-neutral-200">
        <div className="max-w-[560px] mx-auto px-5 py-3.5 flex items-center gap-3">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-indigo-600 text-white grid place-items-center">
            <Send className="w-4 h-4" strokeWidth={2} />
          </div>
          <div>
            <h1 className="text-[16px] font-bold tracking-[-0.02em] text-neutral-900">대행발송 승인</h1>
            <p className="text-[12.5px] text-neutral-500">받으신 테스트 문자 그대로 나갑니다</p>
          </div>
        </div>
      </header>
      <main className="flex-1 w-full max-w-[560px] mx-auto px-5 py-6">{children}</main>
      <footer className="w-full max-w-[560px] mx-auto px-5 pb-6 space-y-1">
        <p className="text-[11px] text-neutral-400">한줄로 대행발송 · 이 화면은 안내 문자를 받은 담당자용입니다</p>
        <p className="text-[11px] text-neutral-400">로그인은 hanjul.ai 로그인 화면에서만 하며, 전화나 메시지로 인증번호를 묻지 않습니다.</p>
      </footer>
    </div>
  );
}

function ResultCard({ tone, title, body }: { tone: 'ok' | 'muted'; title: string; body: string }) {
  return (
    <div className={`rounded-2xl border p-6 text-center ${tone === 'ok' ? 'border-emerald-200 bg-emerald-50' : 'border-neutral-200 bg-white'}`}>
      <span className={`mx-auto mb-2.5 h-11 w-11 rounded-full grid place-items-center ${tone === 'ok' ? 'bg-emerald-600 text-white' : 'bg-neutral-100 text-neutral-500'}`}>
        <Check className="w-5 h-5" strokeWidth={2.6} />
      </span>
      <p className={`text-[15px] font-bold ${tone === 'ok' ? 'text-emerald-900' : 'text-neutral-900'}`}>{title}</p>
      <p className={`mt-1 text-[13px] leading-relaxed ${tone === 'ok' ? 'text-emerald-800' : 'text-neutral-600'}`}>{body}</p>
    </div>
  );
}

export default function AgencyApprovePage() {
  // 토큰은 fragment(#t=)에 실려 온다 — fragment는 서버로 전송되지 않아 어떤 접근 로그에도 안 남는다.
  // 캡처 즉시 주소에서 지우고, 같은 탭 재진입(#t=만 바뀌는 진입)도 잡는다(★2026-08-30 C6 · useApproveToken).
  const token = useApproveToken();
  // 재진입으로 토큰이 바뀐 뒤 도착하는 낡은 응답을 폐기하기 위한 최신값 참조
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const [state, setState] = useState<ViewState>({ kind: 'loading' });
  const [working, setWorking] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [when, setWhen] = useState('');
  // ★ 2026-10-20 열어 둔 화면이 보낼 시각 15분 전을 넘는 그 순간 버튼을 다시 판정한다(서수란 접수 cmvgfv8r51 · 훅 = 조건부 return 앞)
  const nowMs = useClockTick(undefined, 'request' in state ? sendChangeLockStartsAt(state.request.requestedAt) : null);

  // ⛔ 토큰은 API에 **헤더로만** 보낸다 — URL에 실으면 서버 요청 로그에 승인권이 평문으로 남는다.
  const tokenHeader = { 'X-Agency-Approve-Token': token };

  const load = useCallback(async (notice?: string) => {
    if (!token) { setState({ kind: 'invalid' }); return; }
    try {
      const res = await fetch('/api/agency-approve/info', { headers: tokenHeader, referrerPolicy: 'no-referrer' });
      const data = await res.json().catch(() => ({}));
      if (tokenRef.current !== token) return; // 재진입으로 토큰이 바뀐 낡은 응답은 버린다
      // 끝난 화면(승인 · 취소 · 고침)을 늦게 도착한 조회 응답이 되돌리지 않는다(★Codex 2R 수용)
      const settled = (prev: ViewState) => prev.kind === 'done' || prev.kind === 'cancelled' || prev.kind === 'fixed';
      if (!res.ok || !data?.success) { setState((prev) => (settled(prev) ? prev : { kind: 'invalid' })); return; }
      setState((prev) => (settled(prev) ? prev : {
        kind: 'ready', forToken: token, request: data.request, approvable: !!data.approvable, blockReason: data.blockReason || null, notice,
      }));
      setPicked((cur) => cur.filter((id) => (data.request?.spellIssues || []).some((i: SpellIssueView) => i.id === id && !i.blocked)));
    } catch {
      if (tokenRef.current !== token) return;
      setState((prev) => (prev.kind === 'done' || prev.kind === 'cancelled' || prev.kind === 'fixed' ? prev : { kind: 'invalid' }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // 토큰이 바뀌면(재진입) 즉시 화면 재료를 비운다 — 옛 화면으로 새 토큰을 조작하는 창을 없앤다
  useEffect(() => { setState({ kind: 'loading' }); setSheet(null); setPicked([]); load(); }, [load]);

  /** 링크 조작 공통 — 성공 = onOk · 409 + 지금 행 = 그 값으로 바꾸고 사유를 보인다 · 그 밖 = 다시 읽고 사유 */
  const post = async (path: string, body: Record<string, unknown>): Promise<any | null> => {
    const res = await fetch(`/api/agency-approve/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...tokenHeader }, referrerPolicy: 'no-referrer', body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (tokenRef.current !== token) return null;
    if (res.ok && data?.success) return data;
    if (data?.request && state.kind === 'ready') {
      setState({ ...state, request: data.request, approvable: !!data.request?.actions?.approve?.ok, blockReason: data.request?.actions?.approve?.reason || null, notice: data.error || '내용이 바뀌어 다시 불러왔습니다.' });
      return { failed: true, data };
    }
    return { failed: true, data };
  };

  const approve = async () => {
    if (working || state.kind !== 'ready' || state.forToken !== token) return;
    setWorking(true);
    try {
      // ★ 2026-11-25 빈 자리가 있으면 이 확인 창의 단추가 곧 「그대로 승인」 확인이다(서버는 이 값 없이는 409 · 단계 0)
      const hasBlanks = (state.request.blanks || []).length > 0;
      // ★ 2026-12-16 C191 겹침이 있으면 이 확인 창의 단추가 곧 「둘 다 보내기」다(서버는 그린 목록과 같을 때만 받는다)
      const ov = state.request.overlaps;
      const out = await post('approve', { revision: state.request.revision, ...(hasBlanks ? { blankAck: true } : {}), ...(ov && ov.items.length > 0 ? { overlapAck: agencyOverlapAck(ov, 'both') } : {}) });
      if (!out) return;
      if (!out.failed) { setSheet(null); setState({ kind: 'done', request: out.request }); return; }
      setSheet(null);
      await load(out.data?.error || '내용이 바뀌어 다시 불러왔습니다. 확인 후 승인해 주세요.');
    } catch {
      await load('잠시 문제가 있었습니다. 다시 시도해 주세요.');
    } finally {
      setWorking(false);
    }
  };

  // ★ 2026-11-27 C167-C(R113) — 「{처음 접수한 문안} 그대로 승인」 = 글 교체 + 승인 한 번(서버 한 트랜잭션) · 빈 자리면 이 확인 창 단추가 곧 확인
  const approveSubmitted = async () => {
    if (working || state.kind !== 'ready' || state.forToken !== token) return;
    setWorking(true);
    try {
      const blanks = state.request.choice?.shown?.blanks || [];
      const ov = state.request.overlaps;
      const out = await post('spam-override', { revision: state.request.revision, approve: true, ...(blanks.length > 0 ? { blankAck: true } : {}), ...(ov && ov.items.length > 0 ? { overlapAck: agencyOverlapAck(ov, 'both') } : {}) });
      if (!out) return;
      setSheet(null);
      if (!out.failed) { setState({ kind: 'done', request: out.request }); return; }
      if (!out.data?.request) await load(out.data?.error || '내용이 바뀌어 다시 불러왔습니다. 확인 후 다시 골라 주세요.');
    } catch {
      setSheet(null);
      await load('잠시 문제가 있었습니다. 다시 시도해 주세요.');
    } finally {
      setWorking(false);
    }
  };

  const runAction = async (path: 'cancel' | 'reschedule' | 'spell-fix', body: Record<string, unknown>) => {
    if (working || state.kind !== 'ready' || state.forToken !== token) return;
    setWorking(true);
    try {
      const out = await post(path, { revision: state.request.revision, ...body });
      setSheet(null);
      if (!out) return;
      if (out.failed) { if (!out.data?.request) await load(out.data?.error || '처리하지 못했습니다. 다시 시도해 주세요.'); return; }
      if (path === 'cancel') { setState({ kind: 'cancelled', request: out.request, pending: !!out.pending }); return; }
      if (path === 'spell-fix') { setState({ kind: 'fixed', count: picked.length }); return; }
      setPicked([]);
      await load(out.timeShifted ? '준비 시간이 모자라 보낼 시각을 조금 뒤로 잡았습니다. 새 시각을 확인해 주세요.' : '보낼 시각을 바꿨습니다. 새 승인 요청 문자를 보내 드립니다.');
    } catch {
      setSheet(null);
      await load('잠시 문제가 있었습니다. 다시 시도해 주세요.');
    } finally {
      setWorking(false);
    }
  };

  if (state.kind === 'loading') {
    return <Shell><div className="rounded-xl border border-neutral-200 bg-white p-12 grid place-items-center text-neutral-400"><Loader2 className="w-5 h-5 animate-spin" /></div></Shell>;
  }
  if (state.kind === 'invalid') {
    return (
      <Shell>
        <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center">
          <span className="mx-auto mb-3 h-11 w-11 rounded-2xl bg-neutral-100 text-neutral-400 grid place-items-center"><AlertTriangle className="w-5 h-5" strokeWidth={2} /></span>
          <p className="text-[15px] font-semibold text-neutral-900">유효하지 않거나 만료된 주소입니다</p>
          <p className="mt-1.5 text-[13px] text-neutral-500 leading-relaxed">가장 최근에 받으신 안내 문자의 주소로 다시 열어 주세요.</p>
        </div>
      </Shell>
    );
  }
  if (state.kind === 'fixed') {
    return <Shell><ResultCard tone="ok" title={`맞춤법 ${state.count}곳을 고쳤습니다`} body="고친 문안으로 다시 검사한 뒤 새 테스트 문자와 승인 요청을 보내 드립니다. 이 주소는 닫혔으니 새로 받는 문자의 주소로 승인해 주세요." /></Shell>;
  }

  const r = state.request;
  const a = lockLinkActions(r.actions, r.requestedAt, nowMs);
  const doneByStatus = r.status === 'approved' || r.status === 'final_testing' || r.status === 'queued';
  // ★ 2026-10-20 승인된 건의 카드 = 상태대로(막 승인 · 승인과 함께 예약됨 · 15분 잠금으로 못 바꿈)
  // ★ 2026-11-25 채우지 않은 자리 이름(문장 · 확인 창 단추가 같은 값)
  const blankLabels = [...new Set((r.blanks || []).map((b) => b.label))].join(', ');
  const card = linkApprovedCard({ justApproved: state.kind === 'done', status: r.status, when: formatWhen(r.requestedAt), cancel: a?.cancel, overridden: r.spamOverridden === true, finalTested: r.finalTested === true });
  const fixable = (r.spellIssues || []).filter((i) => !i.blocked);
  const ready = state.kind === 'ready';
  // ★ 2026-11-27 C167-C — 글 칸 · 「그대로 승인」 단추 = 공용 함수(서버 재료만) · 단추는 지금 시각 잠금(a.spamOverride)까지 본다
  const cv = agencyChoiceView(r.status, r.choice, r.content);
  const canSubmitted = !!cv.submitted?.ok && !!a?.spamOverride?.ok;
  const submittedBlankLabels = (cv.submitted?.blanks || []).join(', ');
  // ★ 2026-12-16 C191 같은 날 겹치는 접수(상자 · 확인 창 문장 = 로그인 화면과 같은 함수)
  const ov = r.overlaps && r.overlaps.items.length > 0 ? r.overlaps : null;
  const ot = ov ? agencyOverlapText(ov) : null;
  const overlapNotes = ot ? [
    { tone: 'warn' as const, text: ot.footer },
    ...(ov?.cancelReason ? [{ tone: 'info' as const, text: ov.cancelReason }] : []),
  ] : [];
  // 겹침 확인 = 승인 · 처음 문안 그대로 승인 두 창이 같은 한 벌(제목 · 목록 · 「이 건 취소」 · 확인 단추 = 「둘 다 보내기」 · Codex 구현 1R #2)
  const overlapSheetBody = ot ? (
    <div className="space-y-2">
      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 space-y-1">
        {ot.lines.map((line) => <p key={line} className="text-[12.5px] text-amber-900 tabular-nums break-keep">{line}</p>)}
      </div>
      {a?.cancel.ok && (
        <button type="button" onClick={() => setSheet('cancel')} disabled={working}
          className="w-full h-11 rounded-xl border border-rose-200 bg-white text-[13.5px] font-semibold text-rose-700 inline-flex items-center justify-center gap-1.5 hover:bg-rose-50">
          <X className="w-4 h-4" />이 건 취소
        </button>
      )}
    </div>
  ) : null;

  const summaryRows = [
    { label: '건', value: r.label },
    { label: '보낼 시각', value: formatWhen(r.requestedAt) },
    { label: '받는 사람', value: `${r.recipientCount.toLocaleString()}명` },
    { label: '보내는 번호', value: agencyCallbackLabel(r) },
  ];

  return (
    <>
      <Shell>
        <div className="rounded-2xl border border-neutral-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-neutral-100 flex items-center justify-between gap-3">
            <p className="text-[14px] font-bold tracking-[-0.01em] truncate">{r.label}</p>
            <span className={`${CUI_PILL_BASE} ${CUI_PILL_TONE[STATUS_TONE[r.status]]} shrink-0`}>{STATUS_LABEL[r.status]}</span>
          </div>
          <div className="px-5 py-4 space-y-2 text-[13px]">
            <p className="flex justify-between gap-4"><span className="text-neutral-500">보낼 시각</span><b className="text-neutral-900">{formatWhen(r.requestedAt)}</b></p>
            {a?.approveBy && ready && <p className="flex justify-between gap-4"><span className="text-neutral-500">승인 마감</span><b className="text-amber-800">{formatWhen(a.approveBy)}</b></p>}
            <p className="flex justify-between gap-4"><span className="text-neutral-500">받는 사람</span><b className="text-neutral-900 tabular-nums">{r.recipientCount.toLocaleString()}명</b></p>
            <p className="flex justify-between gap-4">
              <span className="text-neutral-500">형식</span>
              <b className="text-neutral-900">{r.messageType}{r.isAd ? ' · 광고' : ''}{r.imageCount > 0 ? ` · 이미지 ${r.imageCount}장` : ''}</b>
            </p>
            <p className="flex justify-between gap-4"><span className="text-neutral-500">보내는 번호</span><b className="text-neutral-900 tabular-nums">{agencyCallbackLabel(r)}{(r.callbackKinds ?? 0) > 1 ? ' (명단의 회신번호대로)' : ''}</b></p>
          </div>
          <div className="px-5 pb-5">
            <div className="rounded-xl bg-neutral-100 px-4 py-3.5 text-[13px] leading-relaxed text-neutral-900">
              {(r.messageType === 'LMS' || r.messageType === 'MMS') && (
                // ★2026-09-10 발송과 같은 규칙(이미 (광고)로 시작하는 제목에는 다시 안 붙인다 · 남지현 접수)
                // ★2026-11-16 C137 표기 칸까지 본다(이메일 접수 = 받으신 테스트 문자처럼 고객 문안 그대로 · 재오픈 cmwd36hnr1)
                <p className="font-extrabold mb-1.5">{buildAdSubjectFront(r.subject || '', r.messageType, adTextOnFront(r.isAd, r.adText))}</p>
              )}
              {cv.blocks.length > 0 ? (
                // ★ 2026-11-27 C167-C(R113 · 서수란 접수 재오픈 5) — 두 글을 이름으로 가른다(스팸 통과 문안 · 처음 접수한 문안)
                cv.blocks.map((b) => (
                  <div key={b.kind} className="mt-2 first:mt-0">
                    <p className={`text-[12px] font-bold ${b.kind === 'submitted' ? 'text-amber-800' : 'text-neutral-600'}`}>{b.label}</p>
                    <p className="mt-1 whitespace-pre-wrap break-words">{b.text}</p>
                  </div>
                ))
              ) : (
                <p className="whitespace-pre-wrap break-words">{r.content}</p>
              )}
              <p className="mt-2.5 text-[11.5px] text-neutral-500">
                받는 분마다 항목 값이 다르게 들어갑니다. 실제 모습은 받으신 테스트 문자와 같습니다.
                {adTextOnFront(r.isAd, r.adText) ? ' 광고 표시와 무료 수신거부 번호는 자동으로 붙습니다.' : ''}
              </p>
            </div>
            {/* ★ 2026-11-25 채우지 않은 자리 · 빈 값(여기서는 고칠 수 없다 = 할 길을 문장으로 · 설계서 §4-5) */}
            {((r.blanks || []).length > 0 || (r.emptyVarRows || []).length > 0) && (
              <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 break-keep">
                {(r.blanks || []).length > 0 && (
                  <>
                    <p className="flex items-center gap-1.5 text-[13px] font-bold text-amber-900">
                      <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={2} />
                      채워지지 않은 자리가 있어요: {blankLabels}
                    </p>
                    <p className="mt-1 text-[12.5px] text-amber-900 leading-relaxed">이대로 승인하면 받는 분 모두에게 {blankLabels} 글자 그대로 나가요.</p>
                    <p className="mt-1 text-[12.5px] text-amber-800 leading-relaxed">
                      한 매장이면 한줄로 대행발송 상세에서 고치기로 매장 이름을 넣어 주세요. 매장마다 다르면 아래에서 이 발송을 취소하고 매장명 열이 있는 명단으로 새로 접수해 주세요.
                    </p>
                  </>
                )}
                {(r.emptyVarRows || []).map((e) => (
                  <p key={e.name} className="mt-1 text-[12.5px] text-amber-800">명단 {e.count.toLocaleString()}명은 「{e.name}」 칸이 비어 있어 그 자리가 빈칸으로 나가요.</p>
                ))}
              </div>
            )}
            {ot && ready && (
              <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 space-y-1 break-keep">
                <p className="flex items-center gap-1.5 text-[13px] font-bold text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={2} />{ot.title}
                </p>
                {ot.lines.map((line) => <p key={line} className="text-[12.5px] text-amber-900 tabular-nums">{line}</p>)}
                <p className="text-[12.5px] text-amber-800 leading-relaxed">{ot.footer}</p>
              </div>
            )}
            {Array.isArray(r.spellIssues) && r.spellIssues.length > 0 && ready && (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
                <p className="text-[13px] font-bold text-emerald-900">맞춤법을 확인할 곳 {r.spellIssues.length}곳</p>
                <ul className="mt-1.5 space-y-1.5">
                  {r.spellIssues.map((i) => {
                    const can = !!a?.spellFix.ok && !i.blocked;
                    const on = picked.includes(i.id);
                    return (
                      <li key={i.id}>
                        <button type="button" role="checkbox" aria-checked={on} disabled={!can || working}
                          onClick={() => setPicked((cur) => (on ? cur.filter((x) => x !== i.id) : [...cur, i.id]))}
                          className={`w-full text-left flex items-start gap-2 rounded-lg px-2 py-1.5 text-[12.5px] ${can ? 'hover:bg-emerald-100/60' : 'cursor-default'}`}>
                          {can && <span className={`mt-0.5 w-4 h-4 rounded-[5px] grid place-items-center shrink-0 ${on ? 'bg-emerald-600 text-white' : 'border border-emerald-400 bg-white'}`}>{on && <Check className="w-3 h-3" />}</span>}
                          <span className="min-w-0">
                            <span className="text-rose-600 line-through">{i.before}</span>
                            <span className="mx-1.5 text-neutral-400">→</span>
                            <b className="text-emerald-700">{i.after}</b>
                            <span className="ml-1.5 text-[11.5px] text-neutral-500">{i.blocked ? '고치면 SMS 글자 수(90바이트)를 넘어 고칠 수 없어요' : i.reason || (i.kind === 'spacing' ? '띄어쓰기' : '맞춤법')}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-[11.5px] text-neutral-500 leading-relaxed">
                  {/* ★ 2026-10-19 「이대로 승인」 안내는 승인이 열려 있을 때만(보낼 시각 15분 전 잠금 · 그 밖 승인 불가 상태에서 어긋난 말 0) */}
                  {a?.spellFix.ok ? `고칠 곳을 고르면 다시 검사한 뒤 새 테스트 문자와 승인 요청을 보내 드려요.${a?.approve.ok ? ' 이대로 승인해도 됩니다.' : ''}` : `${a?.spellFix.reason || '지금은 여기서 고칠 수 없어요.'}${a?.approve.ok ? ' 이대로 승인해도 됩니다.' : ''}`}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="mt-5 space-y-2.5" data-link="actions">
          {/* ★ 2026-10-20 조작 결과 안내 = 누른 자리(버튼 칸) · 옛: 화면 맨 위 띠라 아래에서 누른 사람에게 안 보였다(서수란 접수 cmvgfv8r51) */}
          {ready && state.notice && (
            <div className="flex gap-2.5 p-3.5 rounded-lg border border-amber-200 bg-amber-50" role="status">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-px" strokeWidth={2} />
              <p className="text-[13px] text-amber-900 leading-relaxed">{state.notice}</p>
            </div>
          )}
          {state.kind === 'done' || (doneByStatus && ready && !a?.cancel.ok) ? (
            <ResultCard tone="ok" title={card?.title || '승인되었습니다'} body={card?.body || '정해진 시각에 나갑니다. 이 창은 닫으셔도 됩니다.'} />
          ) : state.kind === 'cancelled' ? (
            <ResultCard tone="muted" title={state.pending ? '취소를 처리하고 있습니다' : '발송을 취소했습니다'} body={state.pending ? '예약을 지우는 중이에요. 끝나면 담당자 모두에게 결과를 문자로 알려 드립니다.' : '담당자 모두에게 취소 문자를 보냈습니다. 다시 보내려면 새로 접수해 주세요.'} />
          ) : (
            <>
              {doneByStatus && card && <ResultCard tone="ok" title={card.title} body={card.body} />}
              {picked.length > 0 ? (
                <button type="button" onClick={() => setSheet('spell')} disabled={working} className={`${CUI_BTN_PRIMARY} w-full h-12 text-[15px] justify-center`}>
                  <SpellCheck2 className="w-[17px] h-[17px]" />고른 {picked.length}곳 고치고 다시 검사
                </button>
              ) : ready && state.approvable ? (
                <>
                  <button type="button" onClick={() => setSheet('approve')} disabled={working} className={`${CUI_BTN_PRIMARY} w-full h-12 text-[15px] justify-center`}>
                    {working ? <Loader2 className="w-[17px] h-[17px] animate-spin" /> : <Check className="w-[17px] h-[17px]" strokeWidth={2.4} />}
                    {cv.primaryLabel || '이 문안 그대로 승인하기'}
                  </button>
                  {/* ★ 2026-11-27 C167-C — 처음 접수한 문안 그대로 승인(주 단추와 따로 열리고 닫힌다 · Codex 설계 4R #1) */}
                  {canSubmitted && cv.submitted && (
                    <button type="button" onClick={() => setSheet('submitted')} disabled={working}
                      className="w-full h-12 rounded-xl border border-amber-300 bg-white text-[14.5px] font-semibold text-amber-900 inline-flex items-center justify-center gap-1.5 hover:bg-amber-50">
                      <Send className="w-4 h-4" />{cv.submitted.label} 그대로 승인
                    </button>
                  )}
                  {cv.submitted && !canSubmitted && cv.submitted.reason && (
                    <p className="text-center text-[12.5px] text-amber-800 leading-relaxed">{cv.submitted.label} 그대로: {cv.submitted.reason}</p>
                  )}
                  <p className="text-center text-[12.5px] text-neutral-500">누르면 확인 창이 한 번 더 떠요 · 승인하면 <b className="tabular-nums">{r.recipientCount.toLocaleString()}명</b> 발송이 확정됩니다</p>
                </>
              ) : ready && cv.submitted ? (
                // ★ 2026-11-27 C167-C — 끝내 막힘 = 처음 접수한 문안 그대로 승인(지금 화면은 이 길만 열려 있다 · 시각 바꾸기 · 취소는 아래 그대로)
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2.5">
                  <p className="text-[13.5px] font-semibold text-amber-900 break-keep">문안이 스팸 검사에 걸렸어요. 검사 결과와 관계없이 {cv.submitted.label} 그대로 보낼 수 있어요.</p>
                  {canSubmitted ? (
                    <button type="button" onClick={() => setSheet('submitted')} disabled={working} className={`${CUI_BTN_PRIMARY} w-full h-12 text-[15px] justify-center`}>
                      {working ? <Loader2 className="w-[17px] h-[17px] animate-spin" /> : <Send className="w-[17px] h-[17px]" />}
                      {cv.submitted.label} 그대로 승인
                    </button>
                  ) : (
                    <p className="text-[12.5px] text-amber-800 leading-relaxed">{a?.spamOverride?.reason || cv.submitted.reason || '지금은 그대로 보낼 수 없어요.'}</p>
                  )}
                  <p className="text-[12px] text-amber-800 leading-relaxed">문안을 고치려면 한줄로에 로그인해 대행발송 상세에서 고쳐 주세요.</p>
                </div>
              ) : !doneByStatus && (
                <div className="rounded-xl border border-neutral-200 bg-white p-5 text-center">
                  <p className="text-[13.5px] font-semibold text-neutral-800">지금은 승인할 수 있는 상태가 아닙니다</p>
                  <p className="mt-1 text-[12.5px] text-neutral-500 leading-relaxed">{(ready && state.blockReason) || '처리 상태가 바뀌었습니다.'}</p>
                </div>
              )}
              {ready && (a?.resume.ok || a?.reschedule.ok) && picked.length === 0 && (
                <div className="grid grid-cols-1 gap-2">
                  {a?.resume.ok && (
                    <button type="button" onClick={() => setSheet('resume')} disabled={working} className="h-11 rounded-xl border border-indigo-300 bg-white text-[13.5px] font-semibold text-indigo-800 inline-flex items-center justify-center gap-1.5 hover:bg-indigo-50">
                      <RotateCcw className="w-4 h-4" />이 시각으로 다시 진행
                    </button>
                  )}
                  {a?.reschedule.ok && (
                    <button type="button" onClick={() => { setWhen(toLocalInput(new Date(r.requestedAt))); setSheet('reschedule'); }} disabled={working}
                      className="h-11 rounded-xl border border-neutral-300 bg-white text-[13.5px] font-semibold text-neutral-800 inline-flex items-center justify-center gap-1.5 hover:bg-neutral-50">
                      <CalendarClock className="w-4 h-4" />보낼 시각 바꾸기
                    </button>
                  )}
                </div>
              )}
              {ready && a?.cancel.ok && picked.length === 0 && (
                <button type="button" onClick={() => setSheet('cancel')} disabled={working}
                  className="w-full h-11 rounded-xl border border-rose-200 bg-white text-[13.5px] font-semibold text-rose-700 inline-flex items-center justify-center gap-1.5 hover:bg-rose-50">
                  <X className="w-4 h-4" />이 발송 취소
                </button>
              )}
            </>
          )}
        </div>
      </Shell>

      {/* ── 확인 창(Harold ① · 버튼마다 한 번 더 · 위험 동작 자동 포커스 끔) ── */}
      <LinkConfirmSheet open={sheet === 'approve'} title={ot ? ot.confirmTitle : cv.primaryLabel ? '스팸 통과 문안으로 승인할까요?' : '이 문안 그대로 승인할까요?'} rows={summaryRows} tone={ot ? 'amber' : 'primary'} busy={working}
        notes={[
          ...overlapNotes,
          ...(r.spamOverridden === true ? [{ tone: 'warn' as const, text: '이 문안은 스팸 검사에 걸렸지만 담당자가 그대로 보내기로 했어요. 걸린 통신사를 쓰시는 분께는 닿지 않을 수 있어요.' }] : []),
          // ★ 2026-11-25 빈 자리 = 이 창의 단추가 곧 확인(설계서 §5-2)
          ...((r.blanks || []).length > 0 ? [{ tone: 'warn' as const, text: `${blankLabels} 자리가 채워지지 않았어요. 받는 분 모두에게 이 글자 그대로 나가요.` }] : []),
          { tone: 'info', text: '승인하면 정해진 시각에 그대로 나갑니다. 보내기 전까지 이 화면에서 취소할 수 있어요.' },
        ]}
        confirmLabel={ot ? '둘 다 보내기' : (r.blanks || []).length > 0
          ? `${(r.blanks || []).length === 1 ? blankLabels : '빈 자리'} 그대로 두고 승인하기`
          : `승인하기 · ${r.recipientCount.toLocaleString()}명`} onConfirm={() => { void approve(); }} onCancel={() => setSheet(null)}>
        {overlapSheetBody}
      </LinkConfirmSheet>
      {/* ★ 2026-11-27 C167-C — 처음 접수한 문안 그대로 승인 확인(글 전문 · 닿지 않을 수 있음 · 빈 자리 = 이 단추가 곧 확인) */}
      <LinkConfirmSheet open={sheet === 'submitted'} title={ot ? ot.confirmTitle : `${cv.submitted?.label || '처음 접수한 문안'} 그대로 승인할까요?`} rows={summaryRows} tone={ot ? 'amber' : 'primary'} busy={working}
        notes={[
          ...overlapNotes,
          { tone: 'warn', text: '스팸 검사에 걸린 문안이에요. 걸린 통신사를 쓰시는 분께는 문자가 닿지 않을 수 있어요.' },
          { tone: 'info', text: `${cv.submitted?.label || '처음 접수한 문안'}은 테스트 문자를 따로 보내지 않았어요. 받는 분마다 항목 값만 바뀌어 나가요.` },
          ...(submittedBlankLabels ? [{ tone: 'warn' as const, text: `${submittedBlankLabels} 자리가 채워지지 않았어요. 받는 분 모두에게 이 글자 그대로 나가요.` }] : []),
          // ★ Codex 구현 1R #1 — 글 버전이 올라 이 주소는 닫힌다 · 취소 길 = 승인 완료 문자의 새 주소
          { tone: 'info', text: '승인하면 정해진 시각에 이 글 그대로 나갑니다. 보내기 전에 취소하려면 승인 완료 문자로 새로 보내 드리는 주소를 열어 주세요.' },
        ]}
        confirmLabel={ot ? '둘 다 보내기' : submittedBlankLabels ? '빈 자리 그대로 두고 승인하기' : `승인하기 · ${r.recipientCount.toLocaleString()}명`}
        onConfirm={() => { void approveSubmitted(); }} onCancel={() => setSheet(null)}>
        {overlapSheetBody}
        {/* ★ Codex 구현 1R #3 — 승인할 글 전문(테스트 문자를 따로 보내지 않는 승인의 마지막 확인) */}
        <div className="max-h-[38vh] overflow-y-auto rounded-xl bg-neutral-100 px-3.5 py-3 text-[13px] leading-relaxed text-neutral-900 whitespace-pre-wrap break-words">
          {cv.blocks.find((b) => b.kind === 'submitted')?.text || ''}
        </div>
      </LinkConfirmSheet>
      <LinkConfirmSheet open={sheet === 'cancel'} title="이 발송을 취소할까요?" rows={summaryRows} tone="danger" busy={working}
        notes={[
          { tone: 'warn', text: '취소하면 되돌릴 수 없어요. 다시 보내려면 새로 접수해야 해요.' },
          { tone: 'info', text: '담당자 모두에게 취소 문자가 갑니다.' },
        ]}
        confirmLabel="발송 취소" onConfirm={() => { void runAction('cancel', {}); }} onCancel={() => setSheet(null)} />
      <LinkConfirmSheet open={sheet === 'reschedule'} title="보낼 시각을 바꿀까요?" tone="primary" busy={working}
        rows={[{ label: '지금 시각', value: formatWhen(r.requestedAt) }, { label: '받는 사람', value: `${r.recipientCount.toLocaleString()}명` }]}
        notes={[
          { tone: 'info', text: r.status === 'test_failed' ? '처음부터 다시 검사한 뒤 테스트 문자와 승인 요청을 보내 드려요.' : r.spamOverridden === true ? '그대로 보내기로 한 문안 그대로 승인 대기로 돌아가고, 새 승인 요청 문자를 보내 드려요.' : r.spamOverridden === false ? '검사를 통과한 문안 그대로 승인 대기로 돌아가고, 새 승인 요청 문자를 보내 드려요.' : '지금 문안 그대로 승인 대기로 돌아가고, 새 승인 요청 문자를 보내 드려요.' },
          { tone: 'info', text: '담당자 모두에게 바뀐 시각을 알려 드려요.' },
        ]}
        confirmLabel="이 시각으로 바꾸기" onConfirm={() => { if (when) void runAction('reschedule', { requestedAt: new Date(when).toISOString() }); }} onCancel={() => setSheet(null)}>
        <label className="block">
          <span className="text-[12.5px] font-semibold text-neutral-700">새로 보낼 시각</span>
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)}
            className="mt-1.5 w-full h-11 px-3 rounded-xl border border-neutral-300 bg-white text-[14px] tabular-nums" />
        </label>
      </LinkConfirmSheet>
      <LinkConfirmSheet open={sheet === 'resume'} title="같은 시각으로 다시 진행할까요?" tone="primary" busy={working}
        rows={[{ label: '보낼 시각', value: formatWhen(r.requestedAt) }, { label: '받는 사람', value: `${r.recipientCount.toLocaleString()}명` }]}
        notes={[
          { tone: 'info', text: '승인 대기로 돌아가고 새 승인 요청 문자를 보내 드려요. 24시간 안에 승인해 주세요.' },
          { tone: 'info', text: '담당자 모두에게 알려 드려요.' },
        ]}
        confirmLabel="다시 진행" onConfirm={() => { void runAction('reschedule', { requestedAt: r.requestedAt }); }} onCancel={() => setSheet(null)} />
      <LinkConfirmSheet open={sheet === 'spell'} title={`맞춤법 ${picked.length}곳을 고칠까요?`} tone="primary" busy={working}
        rows={fixable.filter((i) => picked.includes(i.id)).map((i) => ({ label: i.before, value: i.after }))}
        notes={[
          { tone: 'info', text: '고치면 처음부터 다시 검사하고 새 테스트 문자와 승인 요청을 보내 드려요. 이 주소는 닫혀요.' },
          { tone: 'info', text: '담당자 모두에게 알려 드려요.' },
        ]}
        confirmLabel={`${picked.length}곳 고치기`} onConfirm={() => { void runAction('spell-fix', { issueIds: picked }); }} onCancel={() => setSheet(null)} />

    </>
  );
}
