/**
 * 운영 경보 등급 CT — 경보 종류(dedupKey 앞부분) → 급함 / 아침 묶음 (★2026-12-17 경보 정리 A안 · 설계서 docs/2026-12-17-alert-digest-design.md §3 · §4-1)
 *
 * 1217 Harold 「알람이 두서없이 막와 이것저것 · 서팀장도 알람오니까 걱정하잖아」 → 「A 안으로 설계」 → 「묶음으로 구현 시작」.
 *   급함 = 돈 · 발송 멈춤 · 밀림 · 결제 · 백업 · 보안 · 고객 요청 반려 · 배포 빠짐 → 지금처럼 바로 문자 + 메일.
 *   묶음 = 그 밖(데이터 수집 지연 · 연동 손볼 거리 · 담당자 안내 실패 · 시험 · 정보) → 아침 메일 한 통(alert-digest.ts).
 *   ⛔ 표에 없는 종류 = 급함(새 경보를 빠뜨려 못 받는 일 0) · 새 경보 = 표에 한 줄(계약 시험 T1 이 소스에서 종류를 뽑아 대조한다).
 *   싱크에이전트 멈춤 = 묶음(2026-06-13 지시는 문자였음 · 1217 Harold 「묶음으로 구현 시작」 = 묶음으로 내림).
 */

export type AlertLevel = 'urgent' | 'digest';
export type DigestGroup = 'sync' | 'mall' | 'notice' | 'journey' | 'template' | 'spam' | 'cleanup' | 'agency-mail' | 'security';

/** 묶음 메일의 줄 이름(보이는 차례 = 이 순서) */
export const DIGEST_GROUP_LABEL: Readonly<Record<DigestGroup, string>> = {
  security: '정기 점검',
  sync: '싱크 · 고객 자료',
  mall: '자사몰 연동',
  notice: '담당자 안내 실패',
  journey: '여정 · 자동마케팅 운영',
  template: '템플릿 · 게이트웨이 매핑',
  spam: '스팸 검사 기기 · 판',
  'agency-mail': '대행 메일',
  cleanup: '정리 · 시험',
};

type Entry = { level: 'urgent' } | { level: 'digest'; group: DigestGroup; todo: boolean };
const U: Entry = { level: 'urgent' };
const D = (group: DigestGroup, todo: boolean): Entry => ({ level: 'digest', group, todo });

/**
 * 종류 → 등급. 키 = 종류(alertKindOf) · 끝이 '-' 인 키 = 접두 줄(가장 긴 접두가 이긴다).
 * 'pass:이름' = 모아 보내는 경보(alertPassFailures · dedupKey 'pass:이름').
 */
export const ALERT_LEVEL: Readonly<Record<string, Entry>> = {
  // ── 급함: 돈 ──
  'refund-invariant': U, 'sweep-ledger-unresolved': U, 'zero-load-ledger-unresolved': U, 'zero-load-late-rows': U,
  'prepaid-ledger-unresolved': U, 'alimtalk-settle-ambiguous': U, 'cancel-settle-sent-unapplied': U,
  'cancelled-but-sent': U,
  'direct-cancel-settle': U, 'direct-deduct-orphan': U, 'direct-preparing-stale': U, 'recipient-delete-after-refund': U,
  'agent-charge-uncertain': U, 'agent-charge-claim-stuck': U, 'agent-charge-order-stuck': U, 'agent-charge-high': U,
  'inicis-approve-unknown': U, 'inicis-finalize-unknown': U, 'inicis-netcancel-fail': U,
  'plan-change-miss': U, 'plan-term': U, 'planner-refund-miss': U, 'spam-refund-miss': U, 'spam-fail-refund-miss': U,
  'journey-activate-revert': U, 'journey-one-shot-settle': U,
  'pass:credit-': U, 'pass:credit-release': U, 'pass:credit-release-aging': U, 'pass:credit-reconcile': U,
  'pass:credit-overage-unreduced': U, 'pass:credit-close': U, 'pass:test-refund-miss': U,
  'pass:journey-pretest-regen-refund': U, 'pass:plan-term': U,
  // ── 급함: 발송 멈춤 · 밀림 ──
  'queue-delay': U, 'queue-abnormal-status': U, 'direct-send-queue-lag': U, 'direct-load-hold-manual': U,
  'night-ad-overrun': U, 'agency-orphan': U, 'agency-cancel-stuck': U, 'agency-worker-stage-stall': U,
  'journey-executor-lag': U, 'journey-one-shot-lag': U, 'journey-one-shot-legacy-undispatched': U,
  'journey-unit-unprovable': U, 'journey-pretest-late': U, 'operator-send-lag': U, 'operator-prep-notice': U,
  'spam-queue-lag': U,
  'pass:agency-dispatch-stuck': U, 'pass:journey-exec-failed': U, 'pass:journey-one-shot-dispatch': U,
  'pass:ad-reschedule': U, 'pass:queue-scan-guard': U,
  // ── 급함: 고객 요청 반려 · 접수 멈춤 ──
  'agency-mail-login-fail': U, 'agency-mail-poll-fail': U, 'agency-mail-owner-inactive': U,
  'agency-mail-billing-target-ambiguous': U, 'agency-request': U, 'cafe24-api-version-rejected': U,
  'cafe24-webhook-failed': U, 'viral-mail-login-fail': U, 'viral-mail-poll-fail': U, 'proposal-trial': U,
  'pass:agency-mail-claim-exhausted': U, 'pass:token-rejected': U,
  // ── 급함: 결제 적재 · 보안 · 감시 · 배포 빠짐 ──
  'pay-db': U, 'watch': U,
  'system-alert-pending-ddl': U, 'alert-digest-ddl': U, 'journey-pause-notice-ddl': U,
  'journey-pretest-snapshot-ddl': U, 'journey-step-campaign-seq-missing': U,

  // ── 묶음: 싱크 · 고객 자료 ──
  'agent-down': D('sync', true), 'sync-stalled': D('sync', true), 'sync-failures-acute': D('sync', true),
  'sync-failures-chronic': D('sync', true), 'sync-consent-mixed': D('sync', true), 'two-door-transition-stuck': D('sync', true), 'customer-age-stale': D('sync', true),
  // ── 묶음: 자사몰 연동 ──
  'mall-silence': D('mall', true), 'mall-action': D('mall', true), 'mall-unknown-status': D('mall', false),
  'cdp-webhook-backlog': D('mall', true), 'cdp-webhook-exhausted': D('mall', true), 'cdp-fact-over': D('mall', false),
  'pass:token-keepalive': D('mall', true),
  // ── 묶음: 담당자 안내 실패 ──
  'journey-pause-notice': D('notice', true), 'journey-pretest-notice-giveup': D('notice', true),
  'journey-result-notice-giveup': D('notice', true), 'operator-round-notice': D('notice', true),
  'operator-recovery-notice-giveup': D('notice', true), 'operator-close-proposals': D('notice', true),
  'inbound-reply-unknown': D('notice', true),
  // ── 묶음: 여정 · 자동마케팅 운영 ──
  'operator-generate-lag': D('journey', true), 'cycle-snapshot-zero': D('journey', true),
  'journey-pretest-rejected': D('journey', true), 'journey-pretest-new-copy-late': D('journey', true),
  'journey-step-campaign-reopened': D('journey', false), 'journey-watcher-budget': D('journey', true),
  'pass:journey-pretest-bundle-error': D('journey', true), 'pass:predictive-daily': D('journey', true),
  'pass:trial-downgrade': D('journey', true), 'pass:dm-draw': D('journey', true), 'pass:video-cf': D('journey', true),
  'pass:video-cf-place': D('journey', true),   // ★ C214 영상 상품 로고 읽기 실패(로고 처방 없이 지금 길로 만듦)
  'pass:audio-studio': D('journey', true),   // ★ C214 음원 스튜디오 일꾼(1분 뒤 다시 · 30분이면 0크레딧으로 끝)
  'pass:video-cf-photo': D('journey', true),   // ★ C197 영상 상품 사진 읽기 실패(사진 칸에서 「다시 올려 주세요」 · 이어지면 판정 AI 점검)
  // ── 묶음: 템플릿 · 게이트웨이 매핑 ──
  'pass:bito-template-sync': D('template', true), 'gtm-auth-error': D('template', true), 'gtm-drift': D('template', false), 'pass:gtm-push': D('template', true),
  'kakao-category-unknown': D('template', true), 'kakao-template-list-cap': D('template', true),
  'band-label-missing': D('template', true),
  // ── 묶음: 스팸 검사 기기 · 판 ──
  'spam-probe-device': D('spam', true), 'spam-verdict-after-decided': D('spam', false), 'spam-fix-cap': D('spam', false),
  // ── 묶음: 대행 메일 ──
  'pass:agency-mail-unknown-sender': D('agency-mail', false),
  // ── 묶음: 정리 · 시험 ──
  'retention-pdf-delete-fail': D('cleanup', false), 'pass:retention-pdf-outside': D('cleanup', false),
  'inapp-bake': D('cleanup', false), 'journey-selfcheck': D('cleanup', false), 'journey-set-': D('cleanup', false),
  'pass:queue-abnormal-status-closed': D('cleanup', false), 'planner-cancel-dm': D('cleanup', true),
  // ── 묶음: 정기 점검(셸 · scripts/alert-digest-add.sh) ──
  'security-watch': D('security', true), 'agent-watchdog-summary': D('security', false),
};

const PREFIXES = Object.keys(ALERT_LEVEL).filter((k) => k.endsWith('-')).sort((a, b) => b.length - a.length);

/** dedupKey → 종류: 'pass:이름[:…]' = 'pass:이름' · 그 밖 = 첫 ':' 앞(없으면 통째) */
export function alertKindOf(dedupKey: string): string {
  const k = String(dedupKey || '');
  if (k.startsWith('pass:')) {
    const name = k.slice(5).split(':')[0];
    return `pass:${name}`;
  }
  return k.split(':')[0];
}

function entryOf(dedupKey: string): Entry | null {
  const kind = alertKindOf(dedupKey);
  const exact = ALERT_LEVEL[kind];
  if (exact) return exact;
  const p = PREFIXES.find((x) => kind.startsWith(x));
  return p ? ALERT_LEVEL[p] : null;
}

/** 표에 줄이 있는가(계약 시험 T1 · 새 경보가 등급 없이 들어오지 않게) */
export function isAlertKindListed(dedupKey: string): boolean {
  return entryOf(dedupKey) !== null;
}

/** 등급(표에 없음 = 급함) */
export function alertLevelOf(dedupKey: string): AlertLevel {
  return entryOf(dedupKey)?.level ?? 'urgent';
}

/** 묶음 줄(급함 · 표에 없음 = null) */
export function digestPlaceOf(dedupKey: string): { group: DigestGroup; todo: boolean } | null {
  const e = entryOf(dedupKey);
  return e && e.level === 'digest' ? { group: e.group, todo: e.todo } : null;
}
