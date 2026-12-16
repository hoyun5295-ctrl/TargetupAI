/**
 * AgencySendDetail — 대행발송 접수 상세 (★ 2026-08-22 신설)
 *
 * 설계 = docs/2026-08-22-agency-send-design.md §4-2(목록·상세). 여기서 담당자가 **승인**한다.
 *
 * 보여 줄 것: 지금 문안(승인 대상) · 원문과 달라졌는지 · 검사 이력 · 시각 · 건수.
 * ⛔ 승인 버튼은 서버가 준 상태와 문안 버전으로만 켜진다. 화면이 자격을 다시 계산하지 않는다.
 * ⛔ 문구에 줄표 0. 톤 = 인디고 콘솔.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useClockTick } from '../../hooks/useClockTick';
import { AlertTriangle, Check, Eye, Loader2, Send, SpellCheck, X } from 'lucide-react';
import { useToast } from '../ToastProvider';
import AgencyPreviewModal from './AgencyPreviewModal';
import AgencyEventLog from './AgencyEventLog';
import SmsCharsetNotice from '../SmsCharsetNotice';
import { hasUnsupportedSmsChars, SMS_CHARSET_BLOCK_MESSAGE } from '../../utils/smsSafeChars';
import { withMmsImageNames } from '../../utils/mmsImage';
import SenderAuthModal from '../SenderAuthModal';
import ConfirmModal, { type ConfirmState } from '../ConfirmModal';
import { useSenderAuth } from '../../hooks/useSenderAuth';
import {
  CUI_BTN_DANGER, CUI_BTN_GHOST, CUI_BTN_OUTLINE, CUI_BTN_PRIMARY, CUI_CELL_META, CUI_DANGER_BOX, CUI_DANGER_ICON,
  CUI_DANGER_TEXT, CUI_HINT, CUI_INFO, CUI_INFO_ICON, CUI_INFO_TEXT, CUI_INPUT, CUI_LABEL, CUI_MODAL,
  CUI_MODAL_BODY, CUI_MODAL_CLOSE, CUI_MODAL_DESC, CUI_MODAL_FOOT, CUI_MODAL_HEAD, CUI_MODAL_TITLE,
  CUI_PILL_BASE, CUI_PILL_TONE, CUI_SEC_TITLE, CUI_TEXTAREA,
} from '../../utils/console-ui';
import {
  agencyCallbackLabel, applyAgencySpellToDraft, approveAgencyRequest, cancelAgencyRequest, fetchAgencyPreview, fetchAgencyRequest, formatWhen,
  isApprovable, isCancelable, isEditableStatus, isInSendChangeLock, rescheduleAgencyRequest, SEND_CHANGE_LOCK_REASON, SOURCE_LABEL, STATUS_LABEL,
  STATUS_TONE, toLocalInput, updateAgencyContent, measureAgencySmsBytes, overrideAgencySpamBlock, agencyChoiceView, type AgencyPreviewSample, type AgencySendEvent,
  type AgencySendRequest, agencyOverlapAck, agencyOverlapText,
} from './agency-send-api';

interface Props {
  requestId: string | null;
  onClose: () => void;
  onChanged: (r: AgencySendRequest) => void;
}


export default function AgencySendDetail({ requestId, onClose, onChanged }: Props) {
  const toast = useToast();
  const senderAuth = useSenderAuth();
  const [req, setReq] = useState<AgencySendRequest | null>(null);
  const [events, setEvents] = useState<AgencySendEvent[]>([]);
  // ★ 2026-11-13 C130 — 지금 문안의 수신거부 줄 겹침 안내(서버 판정 · 문안 위 상자)
  const [optOutNotice, setOptOutNotice] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  // ★ C191 취소 확인 창 = 따로 둔 상태(겹침 창 「이 건 취소」에서 열어도 앞 창이 닫히며 지우지 않는다 · Codex 구현 1R #5)
  const [cancelAsk, setCancelAsk] = useState(false);
  // ★ 2026-11-25 채우지 않은 자리에 넣을 이름(한 매장)
  const [blankName, setBlankName] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [newWhen, setNewWhen] = useState('');
  // ★2026-08-28 치환 미리보기(서수란 접수) — 펼칠 때 1회 조회(지연). 문안을 고치면 접수를 다시 여는
  //   흐름이라 접수 단위 캐시로 충분하다.
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preview, setPreview] = useState<{ samples: AgencyPreviewSample[]; shown: number; total: number } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  // ★2026-09-25 맞춤법 확인 — 화면에서만 접는 [그대로 두기] · 고치기 칸에 넣은 줄(저장해야 반영)
  const [spellKept, setSpellKept] = useState<Set<string>>(new Set());
  const [spellPut, setSpellPut] = useState<Set<string>>(new Set());
  // ★ 2026-11-17 C142(남지현 접수 · 뿌리 R68 길이 축) — SMS 접수의 고치기 칸 = 서버가 잰 가장 긴 문장 바이트(저장 판정과 같은 측정)
  //   for = 그 값을 잰 글(지금 칸 글과 같을 때만 「넘음」으로 저장을 잠근다 · 늦게 온 답은 버린다)
  const [smsBytes, setSmsBytes] = useState<{ for: string; maxBytes: number | null; limit: number; over: boolean; message: string | null } | null>(null);
  const [smsMeasuring, setSmsMeasuring] = useState(false);
  const smsSeq = useRef(0);
  // ★ C191 지금 열린 접수(다시 읽기 답이 늦게 와 그 사이 다른 접수를 열었으면 버린다 · Codex 구현 2R #1)
  const shownId = useRef(requestId);
  shownId.current = requestId;

  useEffect(() => {
    if (!requestId) { setReq(null); setEvents([]); return; }
    let alive = true;
    setLoading(true);
    setPreviewOpen(false); setPreview(null); setPreviewError('');
    setCancelAsk(false);   // ★ C191 취소 확인 창 = 지금 접수 것만
    fetchAgencyRequest(requestId)
      .then(({ request, events: ev, optOutNotice: oo }) => {
        if (!alive) return;
        setReq(request);
        setEvents(ev);
        setOptOutNotice(oo);
        setDraft(request.currentContent);
        setNewWhen(toLocalInput(new Date(request.requestedAt)));
        setEditing(false);
        setSpellKept(new Set());
        setSpellPut(new Set());
      })
      .catch((e) => { if (alive) toast.error(e?.message || '접수를 불러오지 못했습니다.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [requestId]);

  const openPreview = async () => {
    setPreviewOpen(true);
    if (preview || previewLoading || !requestId) return;
    setPreviewLoading(true);
    setPreviewError('');
    try {
      setPreview(await fetchAgencyPreview(requestId));
    } catch (e: any) {
      setPreviewError(e?.message || '미리보기를 불러오지 못했습니다.');
    } finally { setPreviewLoading(false); }
  };

  // 문안·시각이 바뀌면 미리보기도 낡는다. 비워 두면 다음 펼침에서 새로 읽는다.
  const apply = (r: AgencySendRequest) => { setReq(r); setDraft(r.currentContent); setPreview(null); setPreviewOpen(false); setSpellKept(new Set()); setSpellPut(new Set()); onChanged(r); };

  /**
   * ★2026-09-25 맞춤법 [고치기] — 고치기 칸을 열고 그 자리를 바꿔 넣는다(여러 개 누적).
   * ⛔ 저장하지 않는다. 저장해야 기존 문안 수정 경로로 재검사·테스트 문자·재승인이 다시 돈다(0910 보낼 수 없는 글자와 같은 방식).
   */
  const putSpellFixes = (ids: string[]) => {
    if (!req?.spellIssues) return;
    let next = editing ? draft : req.currentContent;
    const put = new Set(spellPut);
    let skipped = 0;
    for (const issue of req.spellIssues) {
      if (!ids.includes(issue.id) || issue.blocked || put.has(issue.id)) continue;
      const fixed = applyAgencySpellToDraft(next, issue);
      if (fixed == null) { skipped += 1; continue; }
      next = fixed;
      put.add(issue.id);
    }
    setDraft(next);
    setEditing(true);
    setSpellPut(put);
    if (skipped > 0) toast.info('이미 바뀐 자리는 건너뛰었습니다.');
  };

  /**
   * 서버가 거절했을 때 현재 상태를 다시 읽는다.
   * 거절 이유가 "그 사이 내용이 바뀌었다"인 경우가 많아, 화면을 맞춰 줘야 담당자가 무엇이 달라졌는지 본다.
   */
  const refresh = async () => {
    const id = requestId;
    if (!id) return;
    try {
      const { request, events: ev, optOutNotice: oo } = await fetchAgencyRequest(id);
      if (shownId.current !== id) return;   // 그 사이 다른 접수를 열었다 = 이 답은 버린다
      setReq(request);
      setEvents(ev);
      setOptOutNotice(oo);
      setNewWhen(toLocalInput(new Date(request.requestedAt)));
    } catch { /* 조회 실패는 이미 뜬 오류 위에 덧씌우지 않는다 */ }
  };

  /** ★ 2026-11-25 blankAck = 「채우지 않은 자리 그대로 승인」 확인(빈 자리가 있으면 서버가 이 값 없이는 409 · 설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md §5-2) */
  const doApprove = async (blankAck = false, overlapAck?: unknown) => {
    if (!req || busy) return;
    // ★ 2026-09-10 문자로 보낼 수 없는 글자가 남아 있으면 승인하지 않는다(설계 D2 · 문안 아래 안내에서 바꾼 뒤 저장)
    if (hasUnsupportedSmsChars(req.currentContent)) { toast.error(SMS_CHARSET_BLOCK_MESSAGE); return; }
    setBusy(true);
    try {
      apply(await approveAgencyRequest(req.id, req.revision, blankAck, overlapAck));
      toast.success('승인했습니다. 요청한 시각에 나가도록 예약됩니다.');
    } catch (e: any) {
      // ★2026-10-16 승인 = 발송 결정이라 발신 인증(3.5)을 서버가 요구할 수 있다 — 인증 창을 띄우고, 통과하면 이 승인을 다시 보낸다
      //   (판정은 서버 소유 · 화면은 응답 코드만 본다 · 설계서 docs/2026-10-16-agency-send-mobile-control-design.md §2 축 0)
      // ★ 2026-11-25 인증을 마치고 다시 부르는 승인도 같은 확인값을 들고 간다(인증 뒤 409 되풀이 0)
      if (senderAuth.handleResponse(e?.data, () => { void doApprove(blankAck, overlapAck); })) return;
      toast.error(e?.message || '승인하지 못했습니다.');
      await refresh();
    } finally { setBusy(false); }
  };

  // ★ C142 — 고치기 칸이 열린 SMS 접수 = 입력이 멈춘 뒤 한 번 잰다(0.6초) · 닫으면 값을 비운다
  useEffect(() => {
    if (!editing || !req || req.messageType !== 'SMS') { smsSeq.current += 1; setSmsBytes(null); setSmsMeasuring(false); return; }
    const seq = ++smsSeq.current;
    const text = draft;
    setSmsMeasuring(true);
    const t = setTimeout(() => {
      measureAgencySmsBytes(req.id, text)
        .then((r) => { if (seq === smsSeq.current) setSmsBytes({ for: text, maxBytes: r.maxBytes, limit: r.limit, over: r.over, message: r.message }); })
        .catch(() => { if (seq === smsSeq.current) setSmsBytes(null); })
        .finally(() => { if (seq === smsSeq.current) setSmsMeasuring(false); });
    }, 600);
    return () => clearTimeout(t);
  }, [editing, draft, req?.id, req?.messageType]); // eslint-disable-line react-hooks/exhaustive-deps
  const smsOver = !!smsBytes && smsBytes.for === draft && smsBytes.over;

  const doSaveContent = async () => {
    if (!req || busy || smsOver) return;
    // ★ 2026-11-06 C109 D1 — 고친 글도 서버가 판정한다(뺌 · 바꿈 = 정리해 저장 + 위치 알림 · 막음 = 위치 반려 · 옛: 화면에서 먼저 막음)
    setBusy(true);
    try {
      const { request: saved, notice, optOutNotice: oo } = await updateAgencyContent(req.id, draft, req.revision, undefined, [...spellPut]);   // ★ C148 T2 넣은 제안 id
      apply(saved);
      setOptOutNotice(oo);   // ★ 2026-11-13 C130 — 저장한 문안과 안내 상자를 같은 응답으로 함께 바꾼다(뒤따르는 조회에 기대지 않는다 · Codex 구현 1R)
      setEditing(false);
      toast.success('문안을 고쳤습니다. 검사를 다시 시작합니다.');
      for (const n of notice) toast.info(n);
    } catch (e: any) {
      toast.error(e?.message || '문안을 고치지 못했습니다.');
      await refresh();
    } finally { setBusy(false); }
  };

  const doReschedule = async () => {
    if (!req || busy || !newWhen) return;
    setBusy(true);
    try {
      const { request, timeShifted } = await rescheduleAgencyRequest(req.id, new Date(newWhen).toISOString(), req.revision);
      apply(request);
      // ★0826(6) 촉박해서 서버가 뒤로 옮겼으면 그 사실을 그 자리에서 알린다(고른 값과 다른 값이 저장됐다)
      toast.success(timeShifted
        ? `준비 시간이 촉박해 ${formatWhen(request.requestedAt)}으로 잡았습니다.`
        : '시각을 고쳤습니다.');
    } catch (e: any) {
      toast.error(e?.message || '시각을 고치지 못했습니다.');
      await refresh();
    } finally { setBusy(false); }
  };

  // ★ 2026-11-24 통신사 스팸 막힘 「그대로 보내기」 · ★ 2026-11-27 C167-C(R113) = 「{처음 접수한 문안} 그대로 승인」(글 교체 + 승인 한 번 · 서버 한 트랜잭션)
  //   빈 자리가 있으면 확인 창 단추가 곧 확인(blankAck) · 발신 인증 403 = 승인과 같은 인증 창 · 통과하면 같은 요청을 다시 보낸다(서버가 막으면 상태 변경 0)
  const doSpamOverride = async (blankAck = false, overlapAck?: unknown) => {
    if (!req || busy) return;
    setBusy(true);
    try {
      apply(await overrideAgencySpamBlock(req.id, req.revision, blankAck, overlapAck));
      toast.success('승인했습니다. 요청한 시각에 나가도록 예약됩니다.');
    } catch (e: any) {
      if (senderAuth.handleResponse(e?.data, () => { void doSpamOverride(blankAck, overlapAck); })) return;
      toast.error(e?.message || '승인하지 못했습니다.');
      await refresh();
    } finally { setBusy(false); }
  };
  /** 「{이름} 그대로 승인」 확인 창(글 전문 · 닿지 않을 수 있음 · 빈 자리 = 단추가 곧 확인) */
  const askSubmitted = (label: string, text: string, blanks: string[]) => askApprove({
    title: `${label} 그대로 승인할까요?`,
    description: `스팸 검사에 걸린 문안이에요. 걸린 통신사를 쓰는 분께는 문자가 닿지 않을 수 있어요.\n${label}은 테스트 문자를 따로 보내지 않았어요. 승인하면 요청한 시각에 이 글로 나가요.${blanks.length > 0 ? `\n${blanks.join(', ')} 자리가 채워지지 않았어요. 받는 분 모두에게 이 글자 그대로 나가요.` : ''}\n\n${text}`,
    confirmLabel: blanks.length > 0 ? '빈 자리 그대로 두고 승인하기' : `${label} 그대로 승인`, cancelLabel: '닫기',
  }, (ack) => { void doSpamOverride(blanks.length > 0, ack); });

  /**
   * ★ 2026-12-16 C191(설계서 docs/2026-12-16-agency-overlap-confirm-design.md §5-4) — 같은 날 받는 분이 겹치는 접수가 있으면 승인 전에 한 번 고른다.
   *   앞 접수를 여기서 취소할 수 있으면(서버 cancelable) = 「앞 접수 N건 취소하고 승인하기」 · 「둘 다 보내기」 · 아니면 「둘 다 보내기」 · 「이 건 취소」.
   *   판정 · 취소는 전부 서버(확인값 = 화면이 그린 목록 · 목록이 바뀌었으면 서버가 409 → 다시 읽음).
   *   승인 확인 창은 하나다: 빈 자리 · 처음 문안 경고(base)와 겹침을 한 창에 담는다(설계서 §5-4).
   *   창을 잇지 않는다: 확인 창은 단추 콜백이 끝나면 스스로 닫혀 콜백 안에서 연 다음 창까지 닫는다(Codex 구현 1R #1).
   *   겹침이 없으면 base 창 그대로(종전 동작) · base 도 없으면 바로 승인.
   */
  const askApprove = (
    base: Pick<ConfirmState, 'title' | 'description' | 'confirmLabel' | 'cancelLabel' | 'altLabel' | 'onAlt'> | null,
    run: (overlapAck?: unknown) => void,
  ) => {
    const ov = req?.overlaps;
    if (!req || !ov || ov.items.length === 0) {
      if (!base) { run(); return; }
      setConfirm({ mode: 'warning', ...base, onConfirm: () => { setConfirm(null); run(); } });
      return;
    }
    const text = agencyOverlapText(ov);
    // 앞 접수 취소 처리 중 = 서버가 막는다 · 열어 둔 목록은 다시 읽는다(취소가 끝나면 다음 누름에 고를 수 있다 · Codex 구현 1R #4)
    if (ov.waiting) { toast.info(text.footer); void refresh(); return; }
    const description = [base?.description, text.lines.join('\n'), text.footer, ov.cancelable ? '' : (ov.cancelReason || '')].filter(Boolean).join('\n\n');
    const head = { mode: 'warning' as const, title: text.confirmTitle, description, cancelLabel: '닫기' };
    setConfirm(ov.cancelable ? {
      ...head, confirmLabel: `앞 접수 ${ov.targets.length}건 취소하고 승인하기`,
      onConfirm: () => { setConfirm(null); run(agencyOverlapAck(ov, 'cancel_others')); },
      altLabel: '둘 다 보내기', onAlt: () => { setConfirm(null); run(agencyOverlapAck(ov, 'both')); },
    } : {
      ...head, confirmLabel: '둘 다 보내기',
      onConfirm: () => { setConfirm(null); run(agencyOverlapAck(ov, 'both')); },
      // 「이 건 취소」 = 바닥 「취소하기」와 같은 취소 확인 창(cancelConfirm · Codex 구현 1R #5)
      ...(isCancelable(req.status) && !isInSendChangeLock(req.requestedAt, Date.now())
        ? { altLabel: '이 건 취소', onAlt: () => { setConfirm(null); setCancelAsk(true); } } : {}),
    });
  };

  const doCancel = async () => {
    if (!req || busy) return;
    setBusy(true);
    try {
      const { request: next, pending } = await cancelAgencyRequest(req.id, undefined, req.revision);
      apply(next);
      toast.success(pending ? '취소를 처리하고 있습니다. 잠시 후 상태가 바뀝니다.' : '취소했습니다.');
    } catch (e: any) {
      toast.error(e?.message || '취소하지 못했습니다.');
      await refresh();
    } finally { setBusy(false); }
  };

  const nowMs = useClockTick();   // ★ 1019 보낼 시각 15분 전 잠금을 시간 따라 다시 판정(훅 = 조건부 return 앞)
  // 확인 창 닫기 = 고정 함수(다시 그릴 때마다 새 함수를 넘기면 확인 창이 포커스를 위험 버튼으로 되돌린다 · Codex L2)
  const closeConfirm = useCallback(() => setConfirm(null), []);
  const closeCancelAsk = useCallback(() => setCancelAsk(false), []);
  if (!requestId) return null;

  // ★ 2026-11-27 C167-C(R113) — 고르는 자리 = 링크 화면과 같은 한 함수(서버 재료만 · 주 단추는 일반 승인 조건 그대로)
  const cv = req ? agencyChoiceView(req.status, req.spamOverride, req.currentContent) : agencyChoiceView('received', null, '');
  const submittedBlock = cv.blocks.find((b) => b.kind === 'submitted') || null;
  // ★ 2026-11-27 C167-C — 지금 글과 견줄 글 = 고를 자리의 글(서버 shown) · 없으면 처음 접수한 문안 · 두 글이 같으면 칸 · 「다듬었습니다」 0(같은 글 두 번 0 · Codex 구현 2R #1)
  const compareText = submittedBlock ? submittedBlock.text : (req?.originalContent ?? '');
  const showCompare = !!req && compareText !== req.currentContent;
  // ★ 2026-11-26 C164 — 글 속 주소가 견줄 글과 같은가(스팸 검사에서 같은 곳으로 가는 짧은 주소로 바꿨으면 다르다)
  const urlsOf = (t: string) => (String(t || '').match(/https?:\/\/[^\s<>"]+/g) || []).join('\n');
  const linkKept = !!req && urlsOf(req.currentContent) === urlsOf(compareText);
  // ★2026-09-13(3) 예약이 한 번이라도 만들어진 접수는 서버가 문안·시각 변경을 막는다(시도 키 보존 · 두 벌 발송 차단).
  //   누르고 거절당하지 않게 버튼을 처음부터 보이지 않는다. 판정 원본은 서버다(이 값이 비어 있어도 서버가 막는다).
  // ★ 2026-10-19 보낼 시각 15분 전 잠금 — 승인 · 취소 · 시각 변경 · 문안 수정 버튼을 내지 않는다(서버도 같은 판정)
  const locked = !!req && isInSendChangeLock(req.requestedAt, nowMs);
  // ★ C191 취소 확인 창 한 벌(바닥 「취소하기」 · 겹침 창 「이 건 취소」 · 문장은 종전 그대로)
  const cancelConfirm: ConfirmState | null = cancelAsk && req ? {
    mode: 'danger', title: '이 발송을 취소할까요?',
    description: `${req.recipientCount.toLocaleString()}명에게 ${formatWhen(req.requestedAt)} 나갈 발송을 취소해요. 되돌릴 수 없고, 다시 보내려면 새로 접수해야 해요.`,
    confirmLabel: '발송 취소', cancelLabel: '그대로 두기',
    onConfirm: () => { setCancelAsk(false); void doCancel(); },
  } : null;
  const changeable = !!req && isEditableStatus(req.status) && !req.campaignId && !locked;

  return (
    <div className="fixed inset-0 z-[60] bg-neutral-900/45 flex items-center justify-center p-4">
      <div className={`${CUI_MODAL} max-w-[780px]`} role="dialog" aria-modal="true" aria-label="대행발송 상세">
        <div className={CUI_MODAL_HEAD}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-xl bg-indigo-600 text-white grid place-items-center">
              <Send className="w-4 h-4" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h3 className={CUI_MODAL_TITLE}>{req?.fileName || '대행발송'}</h3>
              <p className={CUI_MODAL_DESC}>
                {/* ★0826 §18: 출처는 SOURCE_LABEL 단일표. 발신 이메일 주소 전문은 이력(payload)에서만 보인다 */}
                {/* ★0826(2) 접수 계정 = 관리자 응답에만 실려 온다 */}
                {req ? `${SOURCE_LABEL[req.source] || SOURCE_LABEL.screen} · ${formatWhen(req.requestedAt)} · ${req.recipientCount.toLocaleString()}건 · ${req.messageType}${req.createdByName ? ` · ${req.createdByName}` : ''}` : ''}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className={CUI_MODAL_CLOSE} aria-label="닫기">
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className={CUI_MODAL_BODY}>
          {loading && <div className="py-10 grid place-items-center text-neutral-400"><Loader2 className="w-5 h-5 animate-spin" /></div>}

          {req && !loading && (
            <>
              <div className="flex items-center gap-2">
                <span className={`${CUI_PILL_BASE} ${CUI_PILL_TONE[STATUS_TONE[req.status]]}`}>{STATUS_LABEL[req.status]}</span>
                {req.reapprovalCount > 0 && <span className={CUI_CELL_META}>재승인 {req.reapprovalCount}회</span>}
              </div>

              {locked && (isApprovable(req.status) || isCancelable(req.status)) && (
                <div className={CUI_INFO}>
                  <AlertTriangle className={CUI_INFO_ICON} size={16} strokeWidth={2} />
                  <p className={CUI_INFO_TEXT}>{SEND_CHANGE_LOCK_REASON}</p>
                </div>
              )}
              {isApprovable(req.status) && !locked && (
                <div className={CUI_INFO}>
                  <Check className={CUI_INFO_ICON} size={16} strokeWidth={2} />
                  <p className={CUI_INFO_TEXT}>
                    담당자 번호로 보내 드린 문자를 확인하셨나요? 아래 문안 그대로 나갑니다.
                    {req.spamOverridden === true
                      ? ` 스팸 검사에 걸린 문안을 그대로 보내기로 하셨어요. 걸린 통신사를 쓰시는 분께는 닿지 않을 수 있어요.${req.finalTestRequired ? ' 발송 두 시간 전에 한 번 더 검사하지만 스팸 판정과 관계없이 발송 준비를 이어 갑니다.' : ''}`
                      : !req.finalTestRequired
                      ? (req.spamOverridden === false ? ' 검사는 이미 통과했으니 승인하시면 요청한 시각에 예약됩니다.' : ' 승인하시면 요청한 시각에 예약됩니다.')
                      : ' 승인하면 요청한 시각에 예약됩니다. 발송일이 오늘이 아니라서 발송 두 시간 전에 한 번 더 검사합니다.'}
                  </p>
                </div>
              )}

              {req.status === 'test_failed' && (
                <div className={CUI_DANGER_BOX}>
                  <AlertTriangle className={CUI_DANGER_ICON} size={16} strokeWidth={2} />
                  <div className="min-w-0">
                    <p className={CUI_DANGER_TEXT}>
                      문안이 스팸 검사를 통과하지 못했습니다. 아래에서 문안을 고치면 검사를 다시 시작합니다.
                    </p>
                    {/* ★ 2026-11-24 통신사 막힘이면 검사 결과와 관계없이 그대로 보낼 수 있다 · ★ 2026-11-27 C167-C 한 단추 = 승인(판정 · 재료 = 서버 spamOverride · 화면 함수 agencyChoiceView) */}
                    {cv.submitted?.ok && !locked ? (
                      <button type="button" disabled={busy} className={`${CUI_BTN_GHOST} mt-2`}
                        onClick={() => askSubmitted(cv.submitted!.label, req.spamOverride?.shown?.submitted || '', cv.submitted!.blanks)}>
                        검사 결과와 관계없이 {cv.submitted.label} 그대로 승인
                      </button>
                    ) : cv.submitted?.reason ? (
                      <p className={`${CUI_DANGER_TEXT} mt-1`}>{cv.submitted.reason}</p>
                    ) : null}
                  </div>
                </div>
              )}

              {/* ★ 2026-12-16 C191 같은 날 겹치는 접수(서버 판정 · 승인할 때 둘 다 보낼지 고른다) */}
              {req.overlaps && req.overlaps.items.length > 0 && (isApprovable(req.status) || req.status === 'test_failed') && (() => {
                const ot = agencyOverlapText(req.overlaps);
                return (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 space-y-1 break-keep">
                    <p className="flex items-center gap-1.5 text-[13px] font-bold text-amber-900">
                      <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={2} />{ot.title}
                    </p>
                    {ot.lines.map((line) => <p key={line} className="text-[12.5px] text-amber-900 tabular-nums">{line}</p>)}
                    <p className="text-[12.5px] text-amber-800 leading-relaxed">{ot.footer}</p>
                  </div>
                );
              })()}

              <div>
                {optOutNotice.length > 0 && (
                  <div className="mb-2 text-[12.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 space-y-0.5">
                    {optOutNotice.map((n, i) => <p key={i}>{n}</p>)}
                  </div>
                )}
                <div className="flex items-center justify-between mb-1.5">
                  <h4 className={CUI_SEC_TITLE}>{isApprovable(req.status) ? '승인할 문안' : '지금 문안'}</h4>
                  {changeable && !editing && (
                    <button type="button" onClick={() => setEditing(true)} className={CUI_BTN_GHOST}>고치기</button>
                  )}
                </div>
                {editing ? (
                  <>
                    <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={7} className={CUI_TEXTAREA} />
                    {req.messageType === 'SMS' && (
                      <div className={`mt-1.5 text-[12px] tabular-nums ${smsOver ? 'text-rose-700' : 'text-neutral-500'}`} aria-live="polite">
                        {smsMeasuring && (!smsBytes || smsBytes.for !== draft)
                          ? <span className="inline-flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" />SMS 길이를 재는 중</span>
                          : smsBytes && smsBytes.maxBytes !== null
                            ? <span>가장 긴 문장 <b className={smsOver ? 'text-rose-700' : 'text-neutral-800'}>{smsBytes.maxBytes}</b> / {smsBytes.limit}바이트 <span className="text-neutral-400">(광고 표기, 수신거부 문구, 받는 분 이름을 넣은 실제 문장 기준)</span></span>
                            : null}
                        {smsOver && smsBytes?.message && <p className="mt-0.5">{smsBytes.message}</p>}
                      </div>
                    )}
                    <p className={CUI_HINT}>고치면 승인이 지워지고 검사를 처음부터 다시 합니다.</p>
                    <div className="mt-2 flex items-center gap-2">
                      <button type="button" onClick={doSaveContent} disabled={busy || smsOver} className={CUI_BTN_PRIMARY}>저장하고 다시 검사</button>
                      {/* ★ C148 T2(구현 Codex 2R) — 칸을 되돌리면 넣은 제안도 비운다(남으면 다음 저장이 넣지 않은 id 를 보내 서버 재적용과 어긋난다) */}
                      <button type="button" onClick={() => { setEditing(false); setDraft(req.currentContent); setSpellPut(new Set()); }} className={CUI_BTN_GHOST}>그만두기</button>
                    </div>
                  </>
                ) : (
                  <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3.5 text-[13px] text-neutral-800 whitespace-pre-wrap leading-relaxed">
                    {req.subject && <div className="font-semibold text-neutral-900 mb-1.5">{req.subject}</div>}
                    {req.currentContent}
                  </div>
                )}
                {/* ★ 2026-09-10 문자로 보낼 수 없는 글자 — 누르면 대체표로 바꾼 문안을 고치기 칸에 넣는다(저장해야 검사를 다시 한다) */}
                {editing ? (
                  <SmsCharsetNotice className="mt-2" texts={[draft]} onApply={(fix) => setDraft((prev) => fix(prev))} />
                ) : changeable && (
                  <SmsCharsetNotice className="mt-2" texts={[req.currentContent]} onApply={(fix) => { setDraft(fix(req.currentContent)); setEditing(true); }} />
                )}
              </div>

              {/* ★ 2026-11-25 채우지 않은 자리 · 빈 값(한 매장 = 이름을 고치기 칸에 넣기 · 여러 매장 = 새로 접수 안내 · 설계서 §4-5) */}
              {((req.blanks || []).length > 0 || (req.emptyVarRows || []).length > 0) && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 space-y-2 break-keep">
                  {(req.blanks || []).length > 0 && (
                    <>
                      <p className="flex items-center gap-1.5 text-[13px] font-bold text-amber-900">
                        <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={2} />
                        채우지 않은 자리가 있어요: {[...new Set((req.blanks || []).map((b) => b.label))].join(', ')}
                      </p>
                      <p className="text-[12.5px] text-amber-900 leading-relaxed">
                        이대로 승인하면 받는 분 모두에게 이 글자 그대로 나가요. 한 매장이면 아래에 매장 이름을 넣어 고쳐 주세요. 매장마다 다르면 이 발송을 취소하고 매장명 열이 있는 명단으로 새로 접수해 주세요.
                      </p>
                      {changeable && (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input value={blankName} onChange={(e) => setBlankName(e.target.value)} placeholder="넣을 이름(예: 강남점)"
                            className={`${CUI_INPUT} sm:max-w-[240px]`} aria-label="채우지 않은 자리에 넣을 이름" />
                          <button type="button" disabled={!blankName.trim()} className={`${CUI_BTN_OUTLINE} justify-center`}
                            onClick={() => {
                              const label = (req.blanks || [])[0]?.label || '';
                              const base = editing ? draft : req.currentContent;
                              const at = label ? base.indexOf(label) : -1;
                              if (at < 0) { toast.error('고치기 칸에서 그 자리를 찾지 못했습니다. 직접 고쳐 주세요.'); return; }
                              setDraft(base.slice(0, at) + blankName.trim() + base.slice(at + label.length));
                              setEditing(true);
                              setBlankName('');
                            }}>
                            고치기 칸에 넣기
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  {(req.emptyVarRows || []).map((e) => (
                    <p key={e.name} className="text-[12.5px] text-amber-800">명단 {e.count.toLocaleString()}명은 「{e.name}」 칸이 비어 있어 그 자리가 빈칸으로 나가요.</p>
                  ))}
                </div>
              )}

              {/* ★2026-09-25 맞춤법 확인(검사 결과 · 자동으로 고치지 않는다 · 고치고 저장하면 검사를 다시 한다) */}
              {changeable && Array.isArray(req.spellIssues) && req.spellIssues.some((i) => !spellKept.has(i.id)) && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3.5">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h4 className={`${CUI_SEC_TITLE} flex items-center gap-1.5`}>
                      <SpellCheck className="w-4 h-4 text-emerald-600" strokeWidth={2} />
                      맞춤법 확인 {req.spellIssues.filter((i) => !spellKept.has(i.id) && !spellPut.has(i.id)).length}곳
                    </h4>
                    {req.spellIssues.some((i) => !i.blocked && !spellKept.has(i.id) && !spellPut.has(i.id)) && (
                      <button
                        type="button"
                        onClick={() => putSpellFixes(req.spellIssues!.filter((i) => !spellKept.has(i.id)).map((i) => i.id))}
                        className={CUI_BTN_OUTLINE}
                      >
                        모두 고치기
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {req.spellIssues.filter((i) => !spellKept.has(i.id)).map((i) => (
                      <div key={i.id} className={`flex items-center gap-2 rounded-md bg-white border border-emerald-100 px-3 py-2 ${spellPut.has(i.id) ? 'opacity-60' : ''}`}>
                        <div className="min-w-0 flex-1 text-[13px]">
                          <span className="text-rose-600 line-through">{i.before}</span>
                          <span className="mx-1.5 text-neutral-400">→</span>
                          <b className="text-emerald-700">{i.after}</b>
                          <span className="ml-2 text-[11.5px] text-neutral-500">
                            {i.reason || (i.kind === 'spacing' ? '띄어쓰기' : '맞춤법')}
                            {i.blocked === 'sms_bytes' ? ' · 고치면 SMS 길이(90바이트)를 넘어요' : ''}
                          </span>
                        </div>
                        {spellPut.has(i.id) ? (
                          <span className="text-[11.5px] text-emerald-700 whitespace-nowrap">고치기 칸에 넣음</span>
                        ) : (
                          <>
                            <button type="button" onClick={() => setSpellKept((prev) => new Set(prev).add(i.id))} className={CUI_BTN_GHOST}>그대로 두기</button>
                            <button type="button" onClick={() => putSpellFixes([i.id])} disabled={!!i.blocked} className={CUI_BTN_OUTLINE}>고치기</button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                  <p className={`${CUI_HINT} mt-2`}>고친 내용은 저장해야 반영되고, 저장하면 검사를 처음부터 다시 합니다. 그대로 승인해도 됩니다.</p>
                </div>
              )}

              {showCompare && !editing && (
                <div>
                  {/* ★ 2026-11-27 C167-C(R113) — 고를 자리가 있으면 그 글(표식 글 · 이름 = 서버 shown · test_failed 포함 = 당일 재검사에 막힌 「승인하셨던 문안」 · Codex 구현 1R #4) · 없으면 지금처럼 처음 접수한 문안 */}
                  <h4 className={CUI_SEC_TITLE}>{submittedBlock ? submittedBlock.label : '처음 접수한 문안'}</h4>
                  <div className="mt-1.5 rounded-lg border border-neutral-200 bg-white p-3.5 text-[13px] text-neutral-500 whitespace-pre-wrap leading-relaxed">
                    {submittedBlock ? submittedBlock.text : req.originalContent}
                  </div>
                  <p className={CUI_HINT}>{linkKept
                    ? '스팸 검사에 걸려 표현을 다듬었습니다. 날짜와 번호, 링크는 그대로입니다.'
                    : '스팸 검사에 걸려 표현을 다듬었습니다. 날짜와 번호는 그대로이고, 링크는 같은 곳으로 가는 한줄로 짧은 주소로 바꿨습니다.'}</p>
                  {cv.submitted && req.status !== 'test_failed' && (cv.submitted.ok && !locked ? (
                    <button type="button" disabled={busy} className={`${CUI_BTN_GHOST} mt-2`}
                      onClick={() => askSubmitted(cv.submitted!.label, req.spamOverride?.shown?.submitted || '', cv.submitted!.blanks)}>
                      {cv.submitted.label} 그대로 승인
                    </button>
                  ) : cv.submitted.reason ? <p className={`${CUI_HINT} mt-1`}>{cv.submitted.label} 그대로: {cv.submitted.reason}</p> : null)}
                </div>
              )}

              {/* ★2026-08-28(2) 치환 미리보기 = 별도 모달(Harold 지시) — 상세 안에 목록으로 늘어놓지 않고
                  왼쪽 사람 목록·오른쪽 폰 화면으로 본다. 조립은 서버 실물 CT(발송과 같은 함수) */}
              {!editing && (
                <div>
                  <button type="button" onClick={openPreview} className={CUI_BTN_OUTLINE}>
                    <Eye className="w-[15px] h-[15px]" strokeWidth={2} />
                    받는 사람별 발송 내용 보기
                  </button>
                  <p className={CUI_HINT}>
                    실제 발송과 같은 치환으로 만든 문장을 사람마다 확인할 수 있습니다.
                    {req.finalTestRequired && req.spamOverridden === false ? ' 예약은 발송 두 시간 전 검사를 통과한 뒤 걸립니다.' : ''}
                  </p>
                </div>
              )}

              {changeable && (
                <div>
                  <label className={CUI_LABEL}>보낼 시각</label>
                  <div className="flex items-center gap-2">
                    <input type="datetime-local" value={newWhen} onChange={(e) => setNewWhen(e.target.value)} className={CUI_INPUT} />
                    <button type="button" onClick={doReschedule} disabled={busy} className={CUI_BTN_GHOST}>바꾸기</button>
                  </div>
                </div>
              )}

              <AgencyEventLog events={events} />
            </>
          )}
        </div>

        <div className={CUI_MODAL_FOOT}>
          {req && isCancelable(req.status) && !locked ? (
            <button type="button" disabled={busy} className={CUI_BTN_DANGER}
              onClick={() => setCancelAsk(true)}>취소하기</button>
          ) : <span />}
          {req && isApprovable(req.status) && !editing && !locked && (
            <button type="button" disabled={busy} className={CUI_BTN_PRIMARY}
              onClick={() => {
                // ★ 2026-11-25 빈 자리가 있을 때만 한 번 묻는다(그대로 승인 = 확인 · 고치기 = 고치기 칸 · 설계서 §5-2)
                const labels = [...new Set((req.blanks || []).map((b) => b.label))].join(', ');
                askApprove(labels ? {
                  title: '채우지 않은 자리가 있어요',
                  description: `${labels} 자리가 채워지지 않았어요. 이대로 승인하면 받는 분 모두에게 이 글자 그대로 나가요.`,
                  confirmLabel: '그대로 승인하기',
                  altLabel: '고치기',
                  onAlt: () => { setConfirm(null); setDraft(req.currentContent); setEditing(true); },
                } : null, (ack) => { void doApprove(!!labels, ack); });
              }}>
              {busy ? <Loader2 className="w-[15px] h-[15px] animate-spin" /> : <Check className="w-[15px] h-[15px]" />}
              {cv.primaryLabel || '승인하고 예약하기'}
            </button>
          )}
        </div>
      </div>

      {/* ★2026-10-16 승인의 발신 인증(3.5) — 통과하면 눌렀던 승인이 그대로 이어진다 */}
      {senderAuth.state && (
        <SenderAuthModal
          state={senderAuth.state}
          code={senderAuth.code}
          onCodeChange={senderAuth.setCode}
          error={senderAuth.error}
          busy={senderAuth.busy}
          onVerify={senderAuth.verify}
          onResend={senderAuth.resend}
          onProceed={senderAuth.cancel}
          onCancel={senderAuth.cancel}
        />
      )}
      {/* ★2026-10-18 취소 확인 창(1016 설계 「상세 취소 확인창 없음」 결함 정정) */}
      <ConfirmModal state={confirm} onClose={closeConfirm} />
      <ConfirmModal state={cancelConfirm} onClose={closeCancelAsk} />

      {/* ★2026-08-28(2) 받는 사람별 미리보기 — 별도 모달(portal). 부모 모달의 overflow-hidden에 잘리지 않는다 */}
      {req && (
        <AgencyPreviewModal
          show={previewOpen}
          onClose={() => setPreviewOpen(false)}
          title={req.fileName || '대행발송'}
          subtitle={`${req.recipientCount.toLocaleString()}명 · ${req.messageType}${req.isAd ? ' · 광고' : ''} · ${formatWhen(req.requestedAt)}`}
          samples={preview?.samples || []}
          shown={preview?.shown || 0}
          total={preview?.total || req.recipientCount}
          messageType={req.messageType}
          callbackNumber={agencyCallbackLabel(req)}
          // ★2026-09-10 저장한 원본 파일명으로 보인다(없는 옛 접수는 저장 파일명 그대로)
          images={Array.isArray(req.mmsImagePaths) ? withMmsImageNames(req.mmsImagePaths, req.mmsImageNames) : []}
          loading={previewLoading}
          error={previewError}
        />
      )}
    </div>
  );
}
