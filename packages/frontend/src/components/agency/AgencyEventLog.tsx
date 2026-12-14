/**
 * AgencyEventLog — 대행발송 진행 기록 (★2026-08-28(2) 공용화)
 *
 * 고객 상세와 슈퍼관리자 내역 상세가 **같은 표·같은 문장**으로 이력을 읽는다.
 * 화면마다 라벨을 따로 두면 "고객에게는 승인 번호가 보이는데 직원 화면에는 안 보이는" 상태가 된다
 * (실제로 0828(2)에 슈퍼관리자 상세를 만들면서 이력을 빠뜨려 Harold 지적을 받았다).
 *
 * ⛔ 모르는 kind에 내부 이름을 그대로 쓰지 않는다(고객 화면이다).
 * ⛔ 새 이벤트 kind를 만들면 이 표에 등재하는 것이 같은 커밋이다(미등재 kind는 문장이 뭉개진다).
 */
import { Clock, History } from 'lucide-react';
import { formatWhen, type AgencySendEvent } from './agency-send-api';
import { CUI_SEC_TITLE } from '../../utils/console-ui';
import { carrierLabel } from '../../utils/send-checks';

/** 검사 이력을 담당자 언어로 */
const EVENT_LABEL: Record<string, string> = {
  received: '접수했습니다',
  // ★2026-09-25 맞춤법 검사(테스트 문자 뒤 · 승인 안내 앞). 확인할 곳 수는 상세 화면 목록이 보여 준다
  spell_checked: '맞춤법을 확인했습니다',
  spam_blocked: '스팸 검사에 걸렸습니다',
  // ★2026-10-24 검사를 마치지 못한 회차(잠시 뒤 다시 검사 · B-0823-1) · ★2026-11-22 C158 원인을 단정하지 않는다
  spam_check_error: '검사를 마치지 못해 잠시 뒤 다시 검사합니다',
  // ★2026-11-11 C125 통신사 전달이 늦어 검사가 닫힌 뒤에 수신 확인이 닿았다 — 기다리지 않고 그 결과로 이어 간다
  spam_check_recovered: '늦게 도착한 수신 확인으로 검사를 이어 갑니다',
  refined: '문안을 다듬었습니다',
  // ★2026-08-31 다듬을 곳이 없어 문안이 그대로인 회차. `refined`와 나눈 이유는 이 경우 담당자에게
  //   새 문안·재승인 문자가 나가지 않기 때문이다(바뀐 문장이 없으니 보낼 것이 없다).
  refine_nochange: '다듬을 곳이 없어 그대로 다시 검사했습니다',
  refine_failed: '문안을 다듬지 못했습니다',
  awaiting_approval: '검사를 통과해 승인을 기다립니다',
  approved: '승인했습니다',
  reapproval: '발송 직전 검사에 걸려 다시 승인을 기다립니다',
  queued: '예약을 마쳤습니다',
  test_failed: '문안 확인이 필요합니다',
  final_test_failed: '발송 직전 검사를 통과하지 못했습니다',
  expired: '시각이 지나 발송하지 않았습니다',
  cancelled: '취소했습니다',
  cancel_queue_failed: '예약을 지우지 못해 취소를 되돌렸습니다',
  cancel_sweep_retry: '취소를 마무리하는 중입니다',
  cancel_swept: '남은 취소를 마무리했습니다',
  cancel_rejected: '발송이 임박해 취소하지 못했습니다',
  // ★2026-09-13(3) 종전부터 기록되던 kind인데 문장표에 없어 "진행 상황을 기록했습니다"로 뭉개졌다
  cancel_already_sent: '이미 발송되어 취소하지 못했습니다',
  cancel_pending_dispatch: '예약을 만드는 중이라 취소를 이어서 처리합니다',
  reconciled_neutralize: '나가지 않아야 할 예약을 되돌렸습니다',
  // ★2026-09-13(3) 중화가 실패한 회차(다음 tick이 다시 한다 · 종전에는 성공과 같은 문장으로 적혔다)
  reconciled_neutralize_failed: '나가지 않아야 할 예약을 되돌리지 못해 다시 시도합니다',
  reconciled_queued: '예약 상태를 확인해 맞췄습니다',
  cancel_finalized_elsewhere: '취소가 이미 마무리되었습니다',
  queued_by_other: '예약이 이미 연결되어 있습니다',
  dispatch_orphan_cancelled: '연결되지 않은 예약을 되돌렸습니다',
  dispatch_recovered: '예약 상태를 확인해 반영했습니다',
  dispatch_retry: '예약을 만들지 못해 다시 시도합니다',
  content_edited: '문안을 고쳤습니다',
  rescheduled: '시각을 고쳤습니다',
  lock_recovered: '멈춘 작업을 되돌렸습니다',
  notify_failed: '안내 문자를 보내지 못했습니다',
  reconciled_cancelled: '예약이 취소되어 반영했습니다',
  queued_already: '예약을 이미 마친 건입니다',
  queue_failed: '예약을 만드는 중 문제가 있었습니다',
  dispatch_rejected: '예약을 넣지 못했습니다',
  dispatch_no_recipient: '보낼 번호가 남지 않았습니다',
  dispatch_zero_after_filter: '수신거부를 빼고 나니 보낼 번호가 없습니다',
  // ★2026-11-07 C113 D12 — 광고 대조군 · 우선순위가 받는 사람을 모두 뺐다(요금제를 쓰고 그 설정을 켠 회사만)
  dispatch_zero_after_gate: '대조군, 우선순위 설정으로 보낼 번호가 없습니다',
  dispatch_var_overflow: '문안에 넣을 항목이 너무 많습니다',
  // ★2026-10-03 금칙어 차단 규칙에 걸려 예약하지 않았다(문안 확인 상태로 돌아간다)
  dispatch_spam_blocked: '등록된 차단정보에 걸려 예약하지 않았습니다. 문안을 고쳐 주세요',
  // ★2026-09-12 고객별 회신번호 중 등록이 풀린 번호가 있어 보내지 않았다
  dispatch_callback_unregistered: '명단의 회신번호 중 등록되지 않은 번호가 있습니다',
  // ★2026-09-13 예약을 만드는 사이 발송 시각이 지났다. 이어서 만료 기록과 미발송 안내가 남는다
  dispatch_deadline_passed: '예약을 만드는 사이 발송 시각이 지나 예약하지 않았습니다',
  // ★2026-09-13(3) 예약 처리가 끝나지 않아 멈춘 것으로 처리했다(예약 시각이 30분 넘게 지남 · 이어서 미발송 안내)
  dispatch_stuck_recovered: '예약 처리가 끝나지 않아 멈춘 것으로 처리했습니다',
  dispatch_no_owner: '접수자 정보를 찾지 못했습니다',
  dispatch_error: '예약을 만들지 못해 다시 시도합니다',
  dispatch_incomplete: '예약이 끝나지 않아 발송하지 않았습니다',
  dispatch_unapproved_version: '승인한 문안과 달라 다시 승인을 기다립니다',
  first_test_error: '검사 중 문제가 있어 다시 시도합니다',
  final_test_error: '발송 전 검사 중 문제가 있어 다시 시도합니다',
  // ★2026-10-18 축 2 담당자 링크 조작(서버 routes/agency-approve.ts afterLinkAction 과 같은 커밋 · 누른 번호는 아래 문장이 붙인다)
  link_cancel: '문자 속 주소에서 취소했습니다',
  link_reschedule: '문자 속 주소에서 시각을 바꿨습니다',
  link_spell: '문자 속 주소에서 맞춤법을 고쳤습니다',
  // ★ 2026-11-06 C109 보낼 수 없는 글자(서버 agency-send-chars · 워커 settleSpamRejected 와 같은 커밋 · 줄은 아래 문장이 붙인다)
  content_cleaned: '문안에서 문자로 보낼 수 없는 글자를 뺐습니다',
  recipients_cleaned: '명단에서 문자로 보낼 수 없는 글자를 뺐습니다',
  spam_rejected_chars: '문자로 보낼 수 없는 글자가 있어 검사하지 못했습니다',
  // ★ 2026-11-22 C158 검사 문자가 문안 사유로 접수 거절(차단된 주소 등 · 서버 settleSpamRejected 와 같은 커밋 · 사유는 아래 문장이 붙인다)
  spam_rejected: '문안을 보낼 수 없어 검사하지 못했습니다',
  // ★ 2026-11-24 막힌 부분 짚어 보기(설계서 docs/2026-11-23-spam-block-cause-hint-design.md §8-2 M4 · 서버 agency-send-worker 와 같은 커밋 · 문장은 아래가 붙인다)
  spam_hint: '막혔을 수 있는 부분을 짚어 두었습니다',
  spam_result_mail: '검사 결과를 메일로 알렸습니다',
  spam_fixed: '스팸 검사에 닿도록 글을 바꿨습니다',   // ★ 2026-11-26 C164 찾은 글로 통과(승인 문자에 바꾼 곳)
  // ★ 2026-11-24 통신사 스팸 막힘 「그대로 보내기」(설계서 docs/2026-11-24-agency-spam-override-design.md · 서버 agency-send-change · worker 와 같은 커밋)
  spam_override: '스팸 검사 결과와 관계없이 그대로 보내기로 했습니다',
  spam_override_final: '발송 직전 검사에 걸렸지만 담당자 선택대로 진행합니다',
  approval_request_skipped: '그 사이 내용이 바뀌어 이전 승인 요청 문자는 보내지 않았습니다',
  // ★ 2026-12-14 C187 승인 요청 때 선불 잔액이 요청 건수 기준 비용보다 적다(서버 agency-send-worker balanceShortLineOf · 금액은 아래 문장이 붙인다)
  balance_short: '지금 잔액이 요청 건수 기준 비용보다 적습니다',
  // ★ 2026-12-14 C187 예약하지 못한 사유를 담당자 문자로 보냄(그 승인 뒤 같은 사유 처음 한 번 · 문자 큐 적재가 된 때만 남는다)
  dispatch_reject_notified: '예약하지 못한 사유를 담당자에게 문자로 알렸습니다',
  // ★ 2026-12-14 C187 K7 — 종전부터 워커가 남기던 kind 인데 문장표에 없어 「진행 상황을 기록했습니다」로 뭉개졌다(준비 시간이 모자라 시각 확인 요청 문자를 보냄)
  approval_window_missed: '준비 시간이 모자라 보낼 시각을 다시 정해 달라고 안내했습니다',
};

/** 줄 목록(서버가 남긴 위치 문장 · 글자 자체는 들어 있지 않다) */
function placeLines(v: unknown, max = 3): string {
  const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : [];
  if (list.length === 0) return '';
  return list.slice(0, max).join(', ') + (list.length > max ? `, 외 ${list.length - max}곳` : '');
}

/** 정리 줄이 없는 문안 정리 이력(사람이 고친 글에 남기는 빈 줄 = 옛 줄을 덮는 표식)은 화면에 적지 않는다 */
function isSilentEvent(e: AgencySendEvent): boolean {
  return e.kind === 'content_cleaned' && placeLines(e.payload?.lines) === '';
}

/** 이벤트 한 줄을 사람 문장으로. 링크 승인·메일 접수는 "누가·어디서"까지 남긴다(부인 방지 기록) */
export function describeAgencyEvent(e: AgencySendEvent): string {
  // ★2026-08-25 링크 승인은 어느 담당자 번호가 눌렀는지까지 보여준다
  if (e.kind === 'approved' && e.payload?.via === 'link') {
    return `문자 속 주소에서 승인했습니다 (담당자 ${e.payload?.phone || '번호 미상'})`;
  }
  // ★2026-08-26 §18 이메일 접수는 어느 주소의 메일인지까지 보여준다(모르는 발송을 승인하지 않게)
  if (e.kind === 'received' && e.payload?.via === 'email') {
    return `메일로 접수했습니다 (${e.payload?.fromEmail || '주소 미상'})`;
  }
  // ★2026-10-18 축 2 링크 조작도 누른 번호까지(승인과 같은 부인 방지 기록)
  if ((e.kind === 'link_cancel' || e.kind === 'link_reschedule' || e.kind === 'link_spell') && e.payload?.phone) {
    return `${EVENT_LABEL[e.kind]} (담당자 ${e.payload.phone})`;
  }
  // ★2026-10-18 축 4 승인 요청 뒤 24시간이 닫은 만료는 사유를 다르게 적는다(보낼 시각이 지난 것이 아니다)
  if (e.kind === 'expired' && e.payload?.reason === 'approval_timeout') return '승인 요청 뒤 24시간이 지나 발송을 닫았습니다';
  // ★ 2026-11-06 C109 — 정리 · 반려는 위치까지(그 글자는 서버가 넣지 않는다)
  if (e.kind === 'content_cleaned') return `${EVENT_LABEL[e.kind]}: ${placeLines(e.payload?.lines)}`;
  if (e.kind === 'recipients_cleaned') {
    const n = Number(e.payload?.count) || 0;
    const ex = placeLines(e.payload?.lines);
    return `${EVENT_LABEL[e.kind]}${n > 0 ? ` (${n}곳${ex ? `, 예: ${ex}` : ''})` : ''}`;
  }
  if (e.kind === 'spam_rejected_chars') {
    const msg = typeof e.payload?.message === 'string' ? e.payload.message : '';
    const at = msg.includes(': ') ? msg.slice(msg.indexOf(': ') + 2) : '';
    return `${EVENT_LABEL[e.kind]}${at ? `: ${at}` : ''}. 그 글자를 빼고 다시 진행해 주세요`;
  }
  if (e.kind === 'spam_rejected') {
    const why = typeof e.payload?.message === 'string' ? e.payload.message.trim() : '';
    return `${EVENT_LABEL[e.kind]}${why ? `: ${why}` : ''}. 문안을 고친 뒤 다시 진행해 주세요`;
  }
  // ★ 2026-11-24 막힌 통신사 · 확인 판 · 결과 메일(서버 payload: spam_blocked.carriers · spam_hint.sentTo · sentence · spam_result_mail.outcome)
  if (e.kind === 'spam_blocked' && Array.isArray(e.payload?.carriers)) {
    const blocked = [...new Set((e.payload.carriers as any[]).filter((c) => c?.result === 'blocked').map((c) => carrierLabel(String(c.carrier))))];
    if (blocked.length > 0) return `${EVENT_LABEL[e.kind]} (${blocked.join(', ')} 막힘)`;
  }
  if (e.kind === 'spam_hint') {
    if (e.payload?.branch === 'found') return '막힌 통신사에 닿는 글을 찾았습니다';
    if (typeof e.payload?.sentence === 'string' && e.payload.sentence) return e.payload.sentence;
    const sentTo = Array.isArray(e.payload?.sentTo) ? (e.payload.sentTo as unknown[]).map((c) => carrierLabel(String(c))) : [];
    if (sentTo.length > 0) return `막힌 부분을 확인하려고 고친 글을 ${sentTo.join(', ')}로 다시 보냈습니다`;
  }
  if (e.kind === 'spam_result_mail' && e.payload?.outcome && e.payload.outcome !== 'sent') return '검사 결과 메일을 보내지 못했습니다';
  // ★ 2026-12-14 C187(R125) 예약 거절 사유 · 금액 — 서버 사유 CT(agencyDispatchRejectOf)가 만든 문장만 그린다(배관 원문 message 는 그리지 않는다)
  if ((e.kind === 'dispatch_retry' || e.kind === 'dispatch_rejected') && typeof e.payload?.reason === 'string' && e.payload.reason) {
    const money = typeof e.payload.need === 'number' && typeof e.payload.have === 'number'
      ? ` (필요 ${e.payload.need.toLocaleString('ko-KR')}원, 현재 ${e.payload.have.toLocaleString('ko-KR')}원)` : '';
    return `${EVENT_LABEL[e.kind]}: ${e.payload.reason}${money}`;
  }
  if (e.kind === 'balance_short' && typeof e.payload?.estimate === 'number' && typeof e.payload?.balance === 'number') return `${EVENT_LABEL[e.kind]} (비용 ${e.payload.estimate.toLocaleString('ko-KR')}원, 잔액 ${e.payload.balance.toLocaleString('ko-KR')}원)`;
  if (e.kind === 'test_failed' && e.payload?.reason === 'send_rejected') return '문안을 보낼 수 없어 문안 확인이 필요합니다';
  if (e.kind === 'test_failed' && e.payload?.reason === 'unsupported_chars') return '문자로 보낼 수 없는 글자가 있어 문안 확인이 필요합니다';
  return EVENT_LABEL[e.kind] || '진행 상황을 기록했습니다';
}

interface Props {
  events: AgencySendEvent[];
  /** 제목 톤 — 고객 상세는 인디고 콘솔 섹션 제목, 관리자 모달은 작은 회색 제목 */
  variant?: 'section' | 'compact';
}

export default function AgencyEventLog({ events, variant = 'section' }: Props) {
  if (!events || events.length === 0) return null;
  return (
    <div>
      <h4 className={variant === 'section'
        ? `${CUI_SEC_TITLE} flex items-center gap-1.5`
        : 'text-[12.5px] font-semibold text-gray-500 flex items-center gap-1.5'}>
        <History className="w-4 h-4 text-neutral-400" strokeWidth={2} />진행 기록
      </h4>
      <ul className="mt-2 space-y-1.5">
        {events.filter((e) => !isSilentEvent(e)).map((e, i) => (
          <li key={i} className="flex items-start gap-2.5 text-[12.5px]">
            <Clock className="w-3.5 h-3.5 text-neutral-300 mt-0.5 shrink-0" strokeWidth={2} />
            <span className="text-neutral-500 tabular-nums shrink-0">{formatWhen(e.created_at)}</span>
            <span className="text-neutral-800">
              {describeAgencyEvent(e)}
              {e.payload?.round ? ` (${e.payload.round}번째)` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
