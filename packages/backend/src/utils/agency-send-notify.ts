/**
 * agency-send-notify.ts — 대행발송 담당자 안내 문구 (★ 2026-08-22 신설)
 *
 * 설계 = docs/2026-08-22-agency-send-design.md §4-5. 다섯 가지 시점의 문구를 여기 한 곳이 소유한다.
 *
 * 왜 분리했나: 이 문장들은 **고객사 담당자가 받는 실제 문자**다. 워커 코드 사이에 흩어 두면
 *   다음에 고칠 때 한쪽만 바뀌고, 문구 검수(줄표·이모지·내부 용어)도 파일을 훑어야 한다.
 *
 * ⛔ 줄표 0 · 이모지 0 · 내부 용어 0(상태명·테이블명·코드값을 쓰지 않는다).
 * ⛔ 담당자 문자도 회사 비용으로 나간다(설계서 불변 5). 길어지면 그만큼 요금이 붙으니 짧게 쓴다.
 */
import { sanitizeSmsText } from './auto-notify-message';

export interface AgencyNotifyContext {
  /** 접수 구분용. 파일명이 없으면 문안 앞부분을 쓴다 */
  label: string;
  /** 요청 시각(KST 문자열, 예: "8월 24일 14:00") */
  whenText?: string;
  /**
   * 링크 승인 주소(★2026-08-25 · 담당자 번호별로 다르다 = agency-send-link CT가 만든다).
   * 있으면 로그인 안내 대신 이 주소로 바로 승인하게 안내한다.
   * ★2026-08-26(4) 단축 주소가 온다(buildShortAgencyApproveUrl · 실패 시 원본).
   */
  approveUrl?: string;
  /** ★2026-08-26(4) 전송 요청 건수(Harold "문자에 XX건 넣자"). 승인·재승인 안내에 실린다 */
  count?: number;
  /**
   * ★2026-09-25 맞춤법 검사에서 확인할 곳 수(docs/2026-09-25-agency-spell-check-design.md §3-5).
   * 0·없음이면 줄을 싣지 않는다. 저장이 된 때만 워커가 넘긴다(화면에 없는 숫자를 문자에 보내지 않는다).
   */
  spellCount?: number;
  /**
   * ★2026-08-26(6) 요청 시각이 촉박해 자동으로 뒤로 미룬 건인가(원본 시각 표기 · 예: "8월 30일 10:00").
   * 값이 있으면 승인 문자가 **다른 문안**으로 나간다 — 담당자가 못 본 시각으로 승인하면 안 되기 때문이다.
   */
  originalWhenText?: string;
  /** ★ 2026-11-06 C109 D1 — 승인 요청에 싣는 「보낼 수 없는 글자를 빼고 보냅니다」 줄(agencyCharPassedLines · 없으면 []) */
  charLines?: string[];
  /**
   * ★ 2026-11-13 C130 — 「무료」 없는 수신거부 줄이 있어 꼬리가 한 줄 더 붙는다는 한 줄(agencyOptOutSmsLine · 없으면 '').
   *   판정 글 = 그 자리에서 담당자 테스트 문자를 만든 바로 그 글(설계서 §4① A7 · A8 · Codex 설계 1R #4).
   */
  optOutLine?: string;
  /**
   * ★ 2026-11-24 이 문안 버전 = 담당자가 스팸 검사 결과와 관계없이 「그대로 보내기」를 고른 글(사건 spam_override · isSpamOverriddenVersion).
   *   검사를 통과한 것처럼 쓰지 않는다(Codex 구현 1R #4 · 승인하는 사람도 걸린 통신사 이용자에게 닿지 않을 수 있음을 안다).
   */
  overridden?: boolean;
  /** ★ 2026-11-25 「문안에 채우지 않은 자리(OOO점)가 있습니다. 승인 전에 확인해 주세요.」(agencyBlankApprovalLine · 없으면 '' · 설계서 §5-4) */
  blankLine?: string;
  /** ★ 2026-11-26 C164(설계서 docs/2026-11-25-spam-diag-rewrite-design.md §9-2 · §10-2) — 스팸 검사에서 찾은 글을 거친 접수의 「바꾼 곳」 줄(agency-spam-diag agencyFixLines · 승인 = 이 바꿈에 대한 동의) */
  fixLines?: string[];
  /**
   * ★ 2026-11-27 C167-C(R113 · 설계서 docs/2026-11-27-c167-agency-spam-choice-design.md §5-4) — 바꾸기 전 글이 막혀 한줄로가 고친 글로 승인을 묻는다.
   *   값 = spamOverrideOf 의 표시 재료 · 판정(label · choosable = ok · retime) · 고를 수 있는지와 따로 첫 줄은 늘 「무엇이 막혔는지」를 말한다.
   */
  rewrite?: { label: string; choosable: boolean; retime: boolean } | null;
  /** ★ 2026-12-14 C187 D4 — 선불 · 요청 건수 기준 비용이 지금 잔액보다 많을 때 한 줄(agencyBalanceShortLine · 없으면 '') */
  balanceLine?: string;
  /** ★ 2026-12-16 C191 — 같은 날 받는 분이 겹치는 다른 접수가 있을 때 한 줄(agencyOverlapNoticeLine · 없으면 '') */
  overlapLine?: string;
}

/**
 * ★ 2026-12-14 C187(뿌리 R125 · 설계서 docs/2026-12-14-c187-agency-dispatch-reject-reason-design.md §3) — 직원 원문(서수란 접수 · 끝 마침표만 더함).
 *   옛: 잔액 부족으로 예약이 거절돼도 담당자는 만료 때 「발송 직전 검사에 필요한 시간이 지났습니다」만 받았다.
 */
export const AGENCY_BALANCE_SHORT_REASON = '잔액이 부족하여 예약하지 못하였습니다. 충전 후 이용 부탁드립니다.';

/** 사람이 고칠 수 있는 문안 · 시각 거절(대행 문장) — 그 밖 코드는 다시 하면 풀리거나 사람이 풀 수 없다(= 사유 없음) */
const DISPATCH_CONTENT_REASON: Record<string, string> = {
  LINK_PLACEHOLDER_UNEDITED: '문안에 채우지 않은 자리가 있어 예약하지 못했습니다. 로그인하여 문안을 고쳐 주세요.',
  BENEFIT_PLACEHOLDER_UNEDITED: '문안에 채우지 않은 자리가 있어 예약하지 못했습니다. 로그인하여 문안을 고쳐 주세요.',
  UNKNOWN_VARIABLE: '문안에 명단에 없는 항목이 있어 예약하지 못했습니다. 로그인하여 문안을 고쳐 주세요.',
  NIGHT_AD_RESTRICTED: '광고 문자를 보낼 수 없는 시각이라 예약하지 못했습니다. 로그인하여 보낼 시각을 다시 정해 주세요.',
};

/**
 * ★ C187 — 발송 배관 거절(코드 · DirectSendError.extra) → 담당자에게 알릴 사유(거절 사유 판정 · 문장의 유일한 주인).
 *   잔액 부족 = prepaidDeduct 의 잔액 부족 반환만 잔액 · 필요 금액을 둘 다 싣는다(prepaid.ts) · 단가 미설정 · 차감 중 오류 · 시연은 같은 코드라도 null.
 *   배관 원문(message)은 담당자 글에 싣지 않는다(단가 미설정 원문 = 「슈퍼관리자 단가설정」 같은 내부 안내).
 *   followUp = 첫 거절 문자의 끝 줄 · 마감 시각 · 재시도를 약속하지 않는다(승인된 건은 보낼 시각 10분 전 만료 · 거절 뒤 10분은 다시 집지 않는다 · 설계 1R · 2R #1).
 */
export function agencyDispatchRejectOf(code: string, extra?: unknown): { reason: string; followUp: string; need?: number; have?: number } | null {
  if (code === 'INSUFFICIENT_BALANCE') {
    const x = extra && typeof extra === 'object' ? (extra as Record<string, unknown>) : {};
    const need = x.requiredAmount;
    const have = x.balance;
    if (typeof need !== 'number' || typeof have !== 'number' || !Number.isFinite(need) || !Number.isFinite(have) || !(need > have)) return null;
    return {
      reason: AGENCY_BALANCE_SHORT_REASON,
      followUp: '바로 충전해 주세요. 보낼 시각이 가까우면 충전해도 다시 예약을 시도할 시간이 없어 발송되지 않을 수 있습니다.',
      need, have,
    };
  }
  const reason = Object.prototype.hasOwnProperty.call(DISPATCH_CONTENT_REASON, code) ? DISPATCH_CONTENT_REASON[code] : '';
  return reason ? { reason, followUp: '' } : null;
}

/** ★ C187 D4 — 승인 · 재승인 요청 문자의 잔액 줄(금액 = 차감과 같은 소수 둘째 자리 · 「보낼 시각 전까지」 약속 0) */
export function agencyBalanceShortLine(amount: number, balance: number): string {
  return `요청 건수 기준 비용은 ${amount.toLocaleString('ko-KR')}원인데 지금 잔액은 ${balance.toLocaleString('ko-KR')}원입니다. 충전하지 않으면 예약하지 못해 발송되지 않으니 미리 충전해 주세요.`;
}

/**
 * ★ 2026-11-27 C167-C — spamOverrideOf 결과 → 알림 칸(표시 재료가 있을 때만).
 *   retime(「시각을 먼저 바꿔 주세요」) = 담당자 링크에서 시각 변경이 실제로 열려 있을 때만(canReschedule = agencyActions('link').reschedule.ok ·
 *   15분 잠금이면 시각도 못 바꾼다 = 못 하는 일을 안내하지 않는다 · Codex 구현 1R #2).
 */
export function agencyRewriteOf(offer: { ok: boolean; retime: boolean; shown: { label: string } | null }, canReschedule: boolean): AgencyNotifyContext['rewrite'] {
  return offer.shown ? { label: offer.shown.label, choosable: offer.ok, retime: offer.retime && canReschedule } : null;
}

/** ★ 2026-11-27 C167-C — 고친 글 승인 요청의 승인 줄(주소 · 로그인 · 고를 수 있음 · 시각 때문에 못 고름) */
function rewriteApproveLine(r: NonNullable<AgencyNotifyContext['rewrite']>, viaUrl: boolean): string {
  const where = viaUrl ? '아래 주소에서' : '로그인하여';
  if (r.choosable) return `방금 보내 드린 문자는 고친 문안입니다. ${where} 고친 문안으로 승인하거나 ${r.label} 그대로 승인할 수 있습니다.`;
  return `방금 보내 드린 문자는 고친 문안입니다. ${where} 승인해 주세요.${r.retime ? ` ${r.label} 그대로 보내려면 시각을 먼저 바꿔 주세요.` : ''}`;
}

/** 문자 앞머리. 담당자가 받은 문자가 무엇인지 한눈에 알게 한다 */
const HEAD = '[대행발송]';

/** 승인 요청 첫머리(통과 · 그대로 보내기를 가른다) */
function passedHead(ctx: AgencyNotifyContext): string[] {
  if (ctx.overridden) return [`${HEAD} 스팸 검사에 걸린 문안을 담당자 선택대로 그대로 보내기로 했습니다.`, '걸린 통신사를 쓰시는 분께는 문자가 닿지 않을 수 있습니다.'];
  // ★ 2026-11-27 C167-C(서수란 접수 재오픈 1) — 고친 글로 통과한 건을 「통과했습니다」라고만 하지 않는다
  if (ctx.rewrite) return [`${HEAD} ${ctx.rewrite.label}이 스팸 검사에 걸려, 한줄로가 고친 문안으로 통과했습니다.`];
  return [`${HEAD} 스팸 검사를 통과했습니다.`];
}

function compose(lines: string[]): string {
  return sanitizeSmsText(lines.filter(Boolean).join('\n')).trim();
}

/** 접수 구분 이름. 너무 길면 자른다(문자 길이는 곧 요금이다) */
export function shortLabel(input: string, max = 20): string {
  const t = sanitizeSmsText(String(input || '').replace(/\s+/g, ' ')).trim();
  if (!t) return '접수 건';
  return t.length > max ? `${t.slice(0, max)}...` : t;
}

/**
 * ① 1차 검사 통과. 담당자가 테스트 문자를 함께 받는다.
 * ★2026-08-26(6) 시각이 자동 조정된 건은 **문안이 갈린다**(Harold 지시) — 요청한 시각과 나갈 시각이
 *   다르다는 사실을 승인 전에 알려야 한다. 조정 사실을 숨기고 승인을 받으면 그 승인은 거짓이 된다.
 */
export function buildPassedNotify(ctx: AgencyNotifyContext): string {
  if (ctx.originalWhenText) {
    return compose([
      ...passedHead(ctx),
      `건: ${shortLabel(ctx.label)}`,
      ctx.count ? `요청 건수: ${Number(ctx.count).toLocaleString()}건` : '',
      `요청하신 ${ctx.originalWhenText}은 준비 시간이 촉박해 ${ctx.whenText}로 잡았습니다.`,
      ctx.balanceLine || '',
    ctx.overlapLine || '',
      ...(ctx.charLines || []),
      ctx.optOutLine || '',
    ctx.blankLine || '',
    ...(ctx.fixLines || []),
    ctx.spellCount && ctx.spellCount > 0 ? `맞춤법을 확인할 곳이 ${Number(ctx.spellCount).toLocaleString()}곳 있습니다. 승인 전에 확인해 주세요.` : '',
      ctx.rewrite ? rewriteApproveLine(ctx.rewrite, !!ctx.approveUrl) : '',
      ctx.approveUrl
        ? '이 시각이 괜찮으시면 아래 주소에서 승인해 주세요.'
        : '이 시각이 괜찮으시면 로그인하여 승인해 주세요.',
      ctx.approveUrl || '',
      '다른 시각이 필요하시면 로그인하여 시각을 바꿔 주세요. 승인하지 않으면 발송되지 않습니다.',
    ]);
  }
  return compose([
    ...passedHead(ctx),
    `건: ${shortLabel(ctx.label)}`,
    ctx.count ? `요청 건수: ${Number(ctx.count).toLocaleString()}건` : '',
    ctx.whenText ? `보낼 시각: ${ctx.whenText}` : '',
    ctx.balanceLine || '',
    ctx.overlapLine || '',
    ...(ctx.charLines || []),
    ctx.optOutLine || '',
    ctx.blankLine || '',
    ...(ctx.fixLines || []),
    ctx.spellCount && ctx.spellCount > 0 ? `맞춤법을 확인할 곳이 ${Number(ctx.spellCount).toLocaleString()}곳 있습니다. 승인 전에 확인해 주세요.` : '',
    ctx.rewrite
      ? rewriteApproveLine(ctx.rewrite, !!ctx.approveUrl)
      : ctx.approveUrl
        ? '방금 보내 드린 문자를 확인하시고, 아래 주소에서 바로 승인해 주세요.'
        : '방금 보내 드린 문자를 확인하시고, 로그인하여 승인해 주세요.',
    ctx.approveUrl || '',
    '승인하지 않으면 발송되지 않습니다.',
  ]);
}

/**
 * ⑨ 시각을 조정했는데도 준비 시간이 모자란 건 (★2026-08-26(6) 신설)
 *
 * 검사가 예상보다 오래 걸려 남은 시간이 적재 여유에 못 미치는 경우다. 이때 승인 링크를 보내면
 * **누를 수는 있는데 서버가 거절하는** 상태가 된다(0823 §12-2에서 겪은 그 함정). 링크를 아예 안 보낸다.
 */
export function buildTooTightNotify(ctx: AgencyNotifyContext): string {
  return compose([
    ctx.overridden
      ? `${HEAD} 그대로 보내기로 하신 문안을 요청하신 시각까지 준비하기에 시간이 모자랍니다.`
      : `${HEAD} 문안은 검사를 통과했지만 요청하신 시각까지 준비 시간이 모자랍니다.`,
    `건: ${shortLabel(ctx.label)}`,
    ctx.whenText ? `요청 시각: ${ctx.whenText}` : '',
    '로그인하여 보낼 시각을 다시 정해 주세요. 시각을 정하시면 그대로 이어서 진행됩니다.',
  ]);
}

/**
 * ② 당일 재검사에서 걸렸다. **Harold 원문 그대로**(2026-08-22 지시).
 *   이 문장은 고객이 이미 승인한 발송이 취소됐다는 통지라 톤을 바꾸지 않는다.
 */
export function buildFinalBlockedNotify(ctx: AgencyNotifyContext): string {
  return compose([
    `${HEAD} 기존에 예약된 대행발송이 스팸필터테스트에 걸려서 예약취소 되었습니다.`,
    // ★ 2026-11-27 C167-C — 뒤따르는 안내 문자의 주소에서 고른다(옛: 「로그인 하시어 승인」 = 링크 승인과 다른 말)
    '곧 다시 안내해 드립니다. 받으신 문자의 주소에서 고를 수 있어요.',
    `건: ${shortLabel(ctx.label)}`,
  ]);
}

/** ③ 다듬은 문안이 재검사를 통과했다. 재승인을 받는다 */
export function buildReapprovalNotify(ctx: AgencyNotifyContext): string {
  return compose([
    // ★ 2026-11-27 C167-C — 승인했던 글이 막혀 고친 글로 통과 = 무엇이 막혔는지 · 그대로 승인 길(고를 수 있을 때)
    ctx.rewrite ? `${HEAD} ${ctx.rewrite.label}이 발송 전 스팸 검사에 걸려, 한줄로가 고친 문안으로 통과했습니다.` : `${HEAD} 수정한 문안이 스팸 검사를 통과했습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    ctx.count ? `요청 건수: ${Number(ctx.count).toLocaleString()}건` : '',
    ctx.whenText ? `보낼 시각: ${ctx.whenText}` : '',
    ctx.balanceLine || '',
    ctx.overlapLine || '',
    ctx.optOutLine || '',
    ctx.rewrite
      ? rewriteApproveLine(ctx.rewrite, !!ctx.approveUrl)
      : ctx.approveUrl
        ? '방금 보내 드린 문자를 확인하시고, 아래 주소에서 다시 승인해 주세요.'
        : '방금 보내 드린 문자를 확인하시고, 로그인하여 다시 승인해 주세요.',
    ctx.approveUrl || '',
  ]);
}

/**
 * ④-2 ★ 2026-10-24 세 차례 검사를 마치지 못했다(B-0823-1).
 *   ★ 2026-11-22 C158(Harold 「장비문제로 인해 이것 좀 버려 · 맨날 우리탓으로 돌리잖아」) — 원인을 단정하지 않는다.
 *   옛 글 「스팸 검사 장비 문제로 … 문안 문제는 아닙니다」는 차단된 URL 로 접수 거절된 건(문안 사유)에도 나갔다(1122 실측).
 */
export function buildTestErrorNotify(ctx: AgencyNotifyContext): string {
  return compose([
    `${HEAD} 스팸 검사를 마치지 못해 진행을 멈췄습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    '로그인하여 다시 진행하시면 검사를 다시 시작합니다.',
  ]);
}

/**
 * ★ 2026-11-22 C158 — 검사 문자가 문안 사유로 접수 거절됐다(차단된 URL 등 · 장애 아님 · 다시 검사 0 · 사람이 문안을 고친다).
 *   reason = 사유(sms-result-map GATEWAY_CONTENT_REJECT_TEXT · 워커 settleSpamRejected 가 넘긴다)
 */
export function buildSendRejectedNotify(ctx: AgencyNotifyContext & { reason: string }): string {
  return compose([
    `${HEAD} 문안을 보낼 수 없어 검사하지 못하고 멈췄습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    ctx.reason ? `사유: ${ctx.reason}` : '',
    '문안을 고친 뒤 다시 진행해 주세요.',
  ]);
}

/**
 * ★ 2026-11-06 C109 D4 E1 · E2 — 검사 입구가 보낼 수 없는 글자로 반려(장애 아님 · 다시 검사 0 · 사람이 그 글자를 뺀다).
 *   옛: 장애 갈래 = 「문안 문제는 아닙니다」 안내(거꾸로 된 말) · 같은 글을 세 번 다시 검사했다.
 *   places = 위치 문장(그 글자는 넣지 않는다 · P4)
 */
export function buildUnsupportedCharsNotify(ctx: AgencyNotifyContext & { places: string }): string {
  return compose([
    `${HEAD} 문안 또는 명단에 문자로 보낼 수 없는 글자가 있어 검사하지 못하고 멈췄습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    ctx.places ? `위치: ${ctx.places}` : '',
    '그 글자를 빼고 다시 진행해 주세요.',
  ]);
}

/**
 * ★ 2026-11-17 C142(B-1117-3 · 뿌리 R68 길이 축) — SMS 접수인데 명단의 실제 문장 가운데 90바이트를 넘는 것이 있어 검사 · 발송 앞에서 멈췄다.
 *   옛: 재지 않고 예약해 통신사가 바이트 초과로 전량 실패시켰고 업체는 무엇이 문제인지 몰랐다. stopped = 예약까지 갔던 건(발송 직전 · 최종 검사).
 */
export function buildSmsBytesNotify(ctx: AgencyNotifyContext & { bytes: number; stopped: boolean }): string {
  return compose([
    ctx.stopped
      ? `${HEAD} 문자(SMS) 길이를 넘는 문장이 있어 예약을 멈췄습니다. 이대로는 발송되지 않습니다.`
      : `${HEAD} 문자(SMS) 길이를 넘는 문장이 있어 검사하지 않고 멈췄습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    `가장 긴 문장 ${ctx.bytes}바이트 (SMS는 90바이트까지)`,
    '로그인하여 문안을 90바이트 안으로 줄이거나 LMS로 새로 접수해 주세요.',
  ]);
}

/** ④ 세 차례 모두 차단. 사람이 문안을 고쳐야 한다 */
export function buildTestFailedNotify(ctx: AgencyNotifyContext & {
  /** ★ 2026-11-24 막힌 통신사 표시명(설계서 docs/2026-11-23-spam-block-cause-hint-design.md §8-4) · 없으면 통신사 없이 */
  carriers?: string[];
  /** 확정된 확인 판 결과 문장 · 없으면 의심 부분 한 줄(「막혔을 수 있는 부분: …」) · 없으면 줄 없음 */
  resultLine?: string;
}): string {
  // ★ 2026-11-24 「세 차례」 낱말은 뺀다 · ★ 2026-11-26 C164 주소 원인으로 한 차례에서 멈추던 갈래(4a)는 없앴다(주소는 우리가 짧은 주소로 바꿔 본다)
  const names = (ctx.carriers || []).filter(Boolean).join(', ');
  const login = `${String(process.env.HANJUL_BASE_URL || 'https://hanjul.ai').replace(/^https?:\/\//, '').replace(/\/+$/, '')}/agency-send`;
  // ★ 2026-11-27 C167-C(서수란 접수 재오픈 4 · Harold 1127 「추천대로」) — 담당자 주소(로그인 없음)에서 그대로 승인 · 시각 바꾸기 · 취소 · 로그인 주소 = 문안 고치기만
  const r = ctx.rewrite;
  const choiceLine = !ctx.approveUrl || !r ? ''
    : r.choosable ? `검사 결과와 관계없이 ${r.label} 그대로 보내려면 아래 주소에서 승인할 수 있어요.`
      : r.retime ? `보낼 시각이 가까워 그대로 보내려면 아래 주소에서 시각을 먼저 바꿔 주세요.` : '';
  return compose([
    `${HEAD} 문안이 스팸 검사에 걸렸습니다${names ? `(${names})` : ''}.`,
    `건: ${shortLabel(ctx.label)}`,
    ctx.resultLine || '',
    choiceLine,
    choiceLine ? ctx.approveUrl || '' : '',
    `문안을 고치려면 로그인해 주세요: ${login}`,
  ]);
}

/** ⑤ 승인이 없어 발송하지 않았다 */
export function buildExpiredNotify(ctx: AgencyNotifyContext): string {
  return compose([
    `${HEAD} 승인이 없어 요청한 시각에 발송되지 않았습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    '로그인하여 보낼 시각을 다시 정해 주세요.',
  ]);
}

/**
 * ⑥ 승인은 받았는데 발송 직전 검사·예약을 넣을 시간이 지났다 (★ 2026-08-23 신설)
 *
 * ⑤와 나눈 이유: ⑤는 "승인이 없어서"다. 승인한 담당자에게 그 문장을 보내면 사실과 다르다.
 */
export function buildApprovedExpiredNotify(ctx: AgencyNotifyContext & {
  /**
   * ★ 2026-12-14 C187 D1 — 이 승인 뒤 마지막 시도 결과(워커 lastDispatchAttemptOf) · 필수(부르는 쪽이 빠뜨리면 타입 오류).
   *   예약 거절로 끝남 = { reason: 그 사유(agencyDispatchRejectOf) 또는 null } · 그 밖 · 시도 없음 = null(옛 문장).
   */
  attempt: { reason: string | null } | null;
}): string {
  const why = ctx.attempt
    ? (ctx.attempt.reason || '예약을 넣지 못했습니다. 로그인하여 보낼 시각을 다시 정해 주세요.')
    : '발송 직전 검사에 필요한 시간이 지났습니다. 로그인하여 시각을 다시 정해 주세요.';
  return compose([
    `${HEAD} 요청한 시각에 발송하지 못했습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    why,
  ]);
}

/**
 * ★ 2026-12-14 C187 D2 — 사람이 풀 수 있는 사유로 예약이 처음 거절됐다(그 승인 뒤 같은 사유로 한 번 · 워커 isFirstDispatchReject).
 *   옛: 조용히 되풀이하다 만료 때 사유 없는 문장 하나만 나갔다. 되풀이 · 대기 · 만료 판정은 그대로다.
 */
export function buildDispatchRejectedNotify(ctx: AgencyNotifyContext & { reason: string; followUp?: string }): string {
  return compose([
    `${HEAD} ${ctx.reason}`,
    `건: ${shortLabel(ctx.label)}`,
    ctx.whenText ? `보낼 시각: ${ctx.whenText}` : '',
    ctx.followUp || '',
  ]);
}

/** ⑦ 예약을 만들지 못했다 (★ 2026-08-23 신설). 사유는 화면 상세에 남는다 */
export function buildQueueFailedNotify(ctx: AgencyNotifyContext): string {
  return compose([
    `${HEAD} 예약을 넣지 못해 발송하지 않았습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    '로그인하여 상세를 확인해 주세요.',
  ]);
}

/**
 * ⑦-2 광고 관문(대조군 · 우선순위)이 받는 사람을 일부 뺐다(★ 2026-11-07 C113 D12 · 관문 길만 · 예약은 들어감)
 *   line = adGateNotice(예: 「대조군 10명을 뺐습니다.」)
 */
export function buildAdGateExcludedNotify(ctx: AgencyNotifyContext & { total: number; line: string }): string {
  return compose([
    `${HEAD} 요청 ${ctx.total}건 중 ${ctx.line}`,
    `건: ${shortLabel(ctx.label)}`,
    '나머지는 요청한 시각에 발송됩니다.',
  ]);
}

/** ⑦-3 광고 관문이 받는 사람을 모두 뺐다(★ 2026-11-07 C113 D12 · 관문 길만 · 예약 0) */
export function buildAdGateAllExcludedNotify(ctx: AgencyNotifyContext): string {
  return compose([
    `${HEAD} 대조군, 우선순위 설정으로 받는 사람이 모두 빠져 발송하지 않았습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    '로그인하여 상세를 확인해 주세요.',
  ]);
}

/**
 * ⑧ 운영(슈퍼관리자)이 고객 요청으로 취소를 대신 처리했다 (★2026-08-26(3) 신설)
 *
 * 전화로 취소를 요청한 사람이 담당자 여러 명 중 하나여도, 전원이 같은 문자를 받아야
 * "취소된 줄 모르고 기다리는 담당자"가 안 생긴다.
 */
export function buildStaffCancelledNotify(ctx: AgencyNotifyContext): string {
  return compose([
    `${HEAD} 예약된 발송이 취소되었습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    ctx.whenText ? `보낼 시각: ${ctx.whenText}` : '',
    '요청에 따라 취소 처리했습니다. 로그인하여 확인하실 수 있습니다.',
  ]);
}

/**
 * ⑩ 링크로 승인이 실행됐다 (★2026-08-30 보안 보강 A1)
 *
 * 담당자 전원이 같은 문자를 받는다. 승인 링크가 새서 남이 눌렀다면 이 문자가 유일한 발각
 * 경로이고(본인 아닌 승인의 즉시 인지), 본인 승인에게는 영수증이 된다.
 */
export function buildLinkApprovedNotify(ctx: AgencyNotifyContext & { approvedTail: string; submittedLabel?: string }): string {
  return compose([
    // ★ 2026-11-27 C167-C — 처음 접수한 문안 그대로 승인 = 무엇으로 승인했는지 · 새 주소(글 버전이 올라 옛 주소는 닫힌다 · 보내기 전 취소 길 · Codex 구현 1R #1)
    ctx.submittedLabel ? `${HEAD} ${ctx.submittedLabel} 그대로 발송이 승인되었습니다.` : `${HEAD} 발송이 승인되었습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    ctx.whenText ? `보낼 시각: ${ctx.whenText}` : '',
    `끝자리 ${ctx.approvedTail} 번호의 링크로 승인되었습니다.`,
    '본인이나 동료의 승인이 아니면 즉시 한줄로 담당자에게 알려 주세요.',
    ctx.approveUrl ? '보내기 전에 취소하려면 아래 주소를 열어 주세요.' : '',
    ctx.approveUrl || '',
  ]);
}

/**
 * ★2026-10-18 축 4 — 승인 요청 뒤 24시간 안에 승인이 없어 닫았다. 링크 받는 번호는 그 주소에서 같은 시각으로 다시 진행 · 시각 변경.
 */
export function buildApprovalTimeoutNotify(ctx: AgencyNotifyContext): string {
  return compose([
    `${HEAD} 승인 요청 뒤 24시간 안에 승인이 없어 이번 발송을 닫았습니다.`,
    `건: ${shortLabel(ctx.label)}`,
    ctx.whenText ? `보낼 시각: ${ctx.whenText}` : '',
    ctx.approveUrl ? '같은 시각으로 다시 진행하거나 시각을 바꾸려면 아래 주소를 열어 주세요.' : '다시 보내려면 로그인하여 보낼 시각을 정해 주세요.',
    ctx.approveUrl || '',
  ]);
}

/**
 * ★2026-10-18 축 2 — 링크로 한 조작의 영수증(담당자 전원 · 링크가 새서 남이 눌렀다면 이 문자가 발각 경로다).
 * 승인 영수증(`buildLinkApprovedNotify`)과 같은 꼴.
 */
export function buildLinkActionNotify(ctx: AgencyNotifyContext & { action: 'cancel' | 'reschedule' | 'spell'; tail: string; spellCount?: number; pending?: boolean; alreadySent?: boolean }): string {
  // ★ Codex D 1R — 처리 중(큐 정리 미완) = 완료라고 말하지 않는다 · 확정은 워커 F 가 끝낸 뒤 따로 알린다(notifyLinkCancelOutcome)
  const head = ctx.action === 'cancel'
    ? (ctx.alreadySent ? '취소하지 못했습니다. 이미 발송이 시작되어 예약을 지우지 못했습니다. 한줄로 대행발송 화면에서 결과를 확인해 주세요.'
      : ctx.pending ? '취소를 처리하고 있습니다. 예약을 지우는 일이 끝나면 결과를 다시 문자로 알려 드립니다.' : '발송이 취소되었습니다.')
    : ctx.action === 'reschedule' ? `보낼 시각이 ${ctx.whenText || '새 시각'}로 바뀌었습니다.`
      : `맞춤법 ${Number(ctx.spellCount || 0).toLocaleString()}곳을 고쳤습니다.`;
  const next = ctx.action === 'reschedule' ? '새 승인 요청 문자를 이어서 보내 드립니다.'
    : ctx.action === 'spell' ? '고친 문안으로 다시 검사한 뒤 새 테스트 문자와 승인 요청을 보내 드립니다.' : '';
  return compose([
    `${HEAD} ${head}`,
    `건: ${shortLabel(ctx.label)}`,
    next,
    `끝자리 ${ctx.tail} 번호의 링크로 처리되었습니다.`,
    '본인이나 동료가 한 일이 아니면 즉시 한줄로 담당자에게 알려 주세요.',
  ]);
}

/** 요청 시각을 담당자가 읽는 형태로 (KST) */
export function formatWhen(at: Date): string {
  const kst = new Date(at.getTime() + 9 * 60 * 60 * 1000);
  const mm = kst.getUTCMonth() + 1;
  const dd = kst.getUTCDate();
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mi = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${mm}월 ${dd}일 ${hh}:${mi}`;
}

