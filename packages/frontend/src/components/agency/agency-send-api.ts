/**
 * agency-send-api.ts — 대행발송 API 얇은 미러 (★ 2026-08-22)
 *
 * 설계 = docs/2026-08-22-agency-send-design.md §4-6. 판정·상태는 전부 서버가 준다.
 * ⛔ 프론트가 자격을 다시 계산하지 않는다. `agency_send_allowed`와 API 응답만 믿는다.
 */

/**
 * ★2026-09-10 대행발송 이미지 업로드 = 서버가 규격(JPG · 300KB)에 맞춰 받는다(임은지 접수 cmttqx2gy0c8sjnotlvs441r1).
 * 화면 접수·원스텝 두 화면이 이 한 벌로 공용 업로드 훅(useMmsUpload)에 넘긴다. 메일 접수와 같은 서버 함수를 지난다.
 */
import { findVarTokens } from '../../utils/formatDate';

export const AGENCY_MMS_UPLOAD = { uploadUrl: '/api/agency-send/mms-image', autoFit: true } as const;

export type AgencySendStatus =
  | 'received' | 'testing' | 'awaiting_approval' | 'test_failed' | 'approved'
  | 'final_testing' | 'queued' | 'reapproval' | 'expired' | 'cancelling' | 'cancelled' | 'sent';

export interface AgencySendRequest {
  id: string;
  status: AgencySendStatus;
  /** ★2026-08-26 §18 접수 출처. 라벨은 SOURCE_LABEL 하나가 소유한다(fileName 유무 추정 금지) */
  source: 'screen' | 'one_step' | 'email';
  messageType: 'SMS' | 'LMS' | 'MMS';
  subject: string | null;
  isAd: boolean;
  callbackNumber: string;
  managerPhone: string;
  /** 테스트 문자를 받을 담당자 번호들. 여러 명일 수 있다 */
  managerPhones: string[];
  originalContent: string;
  currentContent: string;
  contentVersion: number;
  /**
   * ★2026-09-25 지금 문안의 맞춤법 확인 목록(서버가 문안 버전에 묶어 준다 · 없거나 옛 버전이면 null).
   * ⛔ 자동으로 고치지 않는다. [고치기]는 고치기 칸에 넣을 뿐이고, **저장**해야 기존 수정 경로로 재검사가 시작된다.
   */
  spellIssues?: AgencySpellIssue[] | null;
  /** ★ 2026-11-25 지금 문안의 채우지 않은 자리(서버 판정 · 승인 확인과 같은 함수) */
  blanks?: AgencyBlankView[];
  /** ★ 2026-11-25 문안 항목 값이 빈 수신자 수(상세 조회에만 · 없으면 빈 배열) */
  emptyVarRows?: Array<{ name: string; count: number }>;
  /**
   * 행 수정 번호. **승인·문안 수정·시각 변경은 이 값을 그대로 되돌려준다**(낙관적 잠금).
   * 화면이 보고 있던 것과 서버의 것이 다르면 서버가 거절한다 — 담당자가 못 본 문안이나 시각으로
   * 승인이 통과하는 것을 막는 자리다.
   */
  revision: number;
  mmsImagePaths: string[];
  /** ★2026-09-10 이미지 원본 파일명(경로와 같은 순서 · 표시 전용). 옛 접수·DDL 전은 null */
  mmsImageNames?: string[] | null;
  requestedAt: string;
  recipientCount: number;
  fileName: string | null;
  /** ★2026-10-18 축 4 승인 마감(ISO · 서버 approvalDeadline · 승인 대기 아니면 null) */
  approveBy?: string | null;
  varMapping: Record<string, string>;
  testRound: number;
  lastTestAt: string | null;
  lastTestResult: any;
  approvedAt: string | null;
  approvalVersion: number | null;
  /** 발송 직전 검사를 이미 통과한 문안인가. 값이 있으면 승인 즉시 예약된다 */
  finalTestedAt: string | null;
  /**
   * 발송 전에 검사가 한 번 더 남았는가. 접수한 그날 나가는 건은 접수 검사가 곧 당일 검사라 false다.
   * ⛔ 화면에서 날짜를 다시 계산하지 않는다. 판정은 서버 하나가 소유한다.
   */
  finalTestRequired: boolean;
  /**
   * ★ 2026-11-24 통신사 스팸 막힘 「그대로 보내기」 판정(서버 한 곳 · 화면은 그대로 그린다).
   *   ok = 고를 수 있음 · text = 그대로 보낼 글 · retime = 시각만 바꾸면 고를 수 있음(사유 = reason).
   */
  spamOverride?: AgencySpamChoice & { text: string | null };
  reapprovalCount: number;
  queuedAt: string | null;
  campaignId: string | null;
  expiredAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  /**
   * ★2026-08-26(2) 접수 계정 이름. **관리자 응답에만 실려 온다**(일반 사용자는 본인 것만 보므로 키 없음).
   * 값이 있으면 목록·상세가 "누가 낸 접수인지"를 보여준다.
   */
  createdByName?: string | null;
  /**
   * ★2026-09-13(3) 실제로 나가는 회신번호 종류(빈 번호 = 대표 번호로 센다 · 서버 CT 한 벌).
   * 실린 응답에만 있다. 없으면 대표 번호를 보인다(agencyCallbackLabel).
   */
  callbackKinds?: number;
  /** 한 종류일 때 그 번호(대표 번호와 다를 수 있다) */
  callbackSole?: string | null;
  /** ★ 2026-11-24 지금 문안 = 그대로 보내기를 고른 글(단건 응답에만 · 서버 판정 · null = 확인 못 함 = 「통과」 문구도 쓰지 않는다) */
  spamOverridden?: boolean | null;
  /** ★ 2026-12-16 C191 같은 날 받는 분이 겹치는 다른 접수(상세 · 동작 뒤 단건 응답 전부 · 서버 CT findAgencyOverlaps · null = 확인 못 함) */
  overlaps?: AgencyOverlapView | null;
}

/** ★ 2026-12-16 C191(설계서 docs/2026-12-16-agency-overlap-confirm-design.md §5-4) — 서버 findAgencyOverlaps 의 몸(링크 · 로그인 같은 꼴) */
export interface AgencyOverlapItem {
  id: string; revision: number; label: string; status: AgencySendStatus;
  gone: boolean; earlier: boolean; createdAt: string; requestedAt: string;
  recipientCount: number; overlap: number; target: boolean;
  cancel: { ok: boolean; reason: string | null };
}
export interface AgencyOverlapView {
  items: AgencyOverlapItem[];
  targets: string[];
  cancelable: boolean;
  cancelReason: string | null;
  waiting: boolean;
  maxOverlap: number;
}
export type AgencyOverlapChoice = 'both' | 'cancel_others';

/** 확인값 = 화면이 그린 목록(id · revision) + 고른 것 · 서버는 목록이 지금과 같을 때만 받는다 */
export function agencyOverlapAck(view: AgencyOverlapView, choice: AgencyOverlapChoice) {
  return { choice, items: view.items.map((i) => ({ id: i.id, revision: i.revision })) };
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

/** 상자 · 확인 창 문장(순수 · 두 화면 한 벌) */
export function agencyOverlapText(view: AgencyOverlapView): { title: string; confirmTitle: string; lines: string[]; footer: string } {
  const lines = view.items.map((i) => {
    const state = i.gone ? '이미 나갔어요' : i.status === 'cancelling' ? '취소 처리 중' : STATUS_LABEL[i.status];
    return `${i.earlier ? '먼저 접수' : '나중에 접수'} ${hhmm(i.createdAt)} · ${i.label || '다른 접수'} · 보낼 시각 ${hhmm(i.requestedAt)} · ${state} · ${i.recipientCount.toLocaleString()}명 중 ${i.overlap.toLocaleString()}명 겹침`;
  });
  return {
    title: '같은 날 같은 분들께 나갈 다른 접수가 있어요',
    confirmTitle: '같은 분들께 두 번 나갈 수 있어요',
    lines,
    footer: view.waiting ? '앞 접수 취소를 처리하고 있어요. 끝난 뒤 승인할 수 있어요.' : '둘 다 승인하면 겹친 분들은 같은 날 문자를 두 번 받아요.',
  };
}

/**
 * 화면에 보일 "보내는 번호"(★2026-09-13(3) · 대행 등재분 ②). 목록·상세·운영 화면·승인 링크 화면이 같은 규칙으로 보인다:
 * 여러 종류면 "고객별 N종", 한 종류면 실제로 나가는 그 번호, 모르면 대표 번호.
 */
export function agencyCallbackLabel(r: { callbackNumber?: string | null; callbackKinds?: number; callbackSole?: string | null }): string {
  const n = r.callbackKinds ?? 0;
  if (n > 1) return `고객별 ${n}종`;
  if (n === 1 && r.callbackSole) return r.callbackSole;
  return r.callbackNumber || '';
}

export interface AgencySendEvent {
  kind: string;
  payload: any;
  created_at: string;
}

const auth = () => ({ Authorization: `Bearer ${localStorage.getItem('token') || ''}` });
const json = () => ({ 'Content-Type': 'application/json', ...auth() });

async function unwrap(res: Response): Promise<any> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    const err: any = new Error(data?.error || '요청을 처리하지 못했습니다.');
    err.code = data?.code;
    err.status = res.status;
    // ★2026-10-16 서버 몸통을 그대로 싣는다 — 발신 인증 요구(SENDER_AUTH_REQUIRED)의 인증 재료를 화면 훅이 읽는다
    err.data = data;
    throw err;
  }
  return data;
}

/** ★2026-09-25 맞춤법 확인 한 줄(서버 `SpellIssue`와 같은 모양 · 위치는 그 버전 문안 기준) */
/** ★ 2026-11-25 채우지 않은 자리(설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md §3) */
export interface AgencyBlankView {
  start: number;
  end: number;
  text: string;
  kind: 'mark' | 'bracket';
  /** 기호 꼴 뒤에 붙은 점 · 지점 · 매장 · 점포(없으면 '') */
  suffix: string;
  /** 화면 · 문장에 쓰는 자리 이름(「OOO점」 · 「[매장명]」) */
  label: string;
}
/** ★ 2026-11-25 빈 자리를 채울 명단 열 후보(점 세기 = 전체 행) */
export interface AgencyBlankCandidate {
  column: string;
  endsWithSuffix: number;
  notSuffix: number;
  empty: number;
  distinct: number;
  exampleWithSuffix: string;
  exampleWithoutSuffix: string;
}
export interface AgencyBlankWithCandidates extends AgencyBlankView { candidates: AgencyBlankCandidate[] }
/** ★ 2026-11-25 원스텝 채우기(위치 = 미리보기 baseContent) */
export interface AgencySlotFill { start: number; end: number; before: string; column?: string; text?: string }

/** ★ 2026-11-25 화면 접수의 채우지 않은 자리 판정(서버 CT 한 벌 · 저장 0) */
export async function checkAgencyBlanks(content: string, headers: string[], rows: Array<Record<string, unknown>>): Promise<AgencyBlankWithCandidates[]> {
  const res = await fetch('/api/agency-send/blank-check', { method: 'POST', headers: json(), body: JSON.stringify({ content, headers, rows: rows.slice(0, 200) }) });
  const data = await unwrap(res);
  return Array.isArray(data.blanks) ? data.blanks : [];
}

export interface AgencySpellIssue {
  id: string;
  start: number;
  end: number;
  before: string;
  after: string;
  kind: 'typo' | 'spacing';
  reason: string;
  /** 단문 90바이트를 넘게 되는 교정 = 'sms_bytes' ([고치기] 잠김) */
  blocked?: 'sms_bytes';
}

/**
 * 고치기 칸에 한 줄을 넣는다(순수). 원래 자리가 그대로면 그 자리를, 아니면 같은 말이 **한 번만** 있을 때 그 자리를 바꾼다.
 * 찾지 못하면 null(그 자리를 이미 바꿨다 · 건너뛴다).
 */
export function applyAgencySpellToDraft(draft: string, issue: Pick<AgencySpellIssue, 'start' | 'end' | 'before' | 'after'>): string | null {
  if (draft.slice(issue.start, issue.end) === issue.before) {
    return draft.slice(0, issue.start) + issue.after + draft.slice(issue.end);
  }
  const first = draft.indexOf(issue.before);
  if (first === -1 || draft.indexOf(issue.before, first + 1) !== -1) return null;
  return draft.slice(0, first) + issue.after + draft.slice(first + issue.before.length);
}

/** ★2026-09-25 접수 화면 사전 맞춤법 검사(저장 0 · 크레딧 0 · 워커와 같은 판정) */
export async function checkAgencyContentSpelling(content: string, messageType: string): Promise<{ issues: AgencySpellIssue[]; failed: boolean }> {
  const res = await fetch('/api/agency-send/spell-check', { method: 'POST', headers: json(), body: JSON.stringify({ content, messageType }) });
  const data = await unwrap(res);
  return { issues: Array.isArray(data.issues) ? data.issues : [], failed: !!data.failed };
}

/** ★ 2026-09-27 R286 — 최신순 100건씩(offset = 이미 불러온 건수) · total = 전체 건수 */
export async function fetchAgencyRequests(offset = 0): Promise<{ requests: AgencySendRequest[]; total: number }> {
  const res = await fetch(`/api/agency-send?offset=${Math.max(0, Math.floor(offset))}`, { headers: auth() });
  const data = await unwrap(res);
  const requests: AgencySendRequest[] = data.requests || [];
  return { requests, total: Number(data.total) || requests.length };
}

export async function fetchAgencyRequest(id: string): Promise<{ request: AgencySendRequest; events: AgencySendEvent[]; optOutNotice: string[] }> {
  const res = await fetch(`/api/agency-send/${id}`, { headers: auth() });
  const data = await unwrap(res);
  // ★ 2026-11-13 C130 — 지금 문안의 수신거부 줄 겹침 안내(서버 판정 · 옛 서버 응답 = 키 없음 = [])
  return { request: data.request, events: data.events || [], optOutNotice: Array.isArray(data.optOutNotice) ? data.optOutNotice : [] };
}

/** 치환 미리보기 한 명 몫. 서버가 실물 조립(발송과 같은 CT)으로 만든 값이다 */
export interface AgencyPreviewSample {
  phone: string;
  text: string;
  subject: string;
}

/**
 * 치환 미리보기 (★2026-08-28 서수란 접수). 상위 표본만 온다(shown ≤ 서버 상한 50).
 * ⛔ 치환을 화면에서 다시 만들지 않는다. 실물과 다른 코드가 만든 미리보기는 다른 문장을 보여 준다.
 */
export async function fetchAgencyPreview(id: string): Promise<{ samples: AgencyPreviewSample[]; shown: number; total: number }> {
  const res = await fetch(`/api/agency-send/${id}/preview`, { headers: auth() });
  const data = await unwrap(res);
  return { samples: data.samples || [], shown: data.shown || 0, total: data.total || 0 };
}

/** 재접수(같은 내용으로 다시 접수)용 수신자 목록. 읽기 전용이고, 새 접수는 기존 접수 API를 그대로 탄다 */
// ★2026-09-13 `callback` = 고객별 회신번호. 한 접수에 여러 번호가 섞일 수 있어 재접수도 그대로 나른다
export async function fetchAgencyRecipients(id: string): Promise<Array<{ phone: string; vars: Record<string, any>; callback?: string | null }>> {
  const res = await fetch(`/api/agency-send/${id}/recipients`, { headers: auth() });
  const data = await unwrap(res);
  return data.recipients || [];
}

/**
 * 업로드한 열 이름에서 전화번호 열을 AI가 고른다(★2026-08-25 · Harold "AI 자동매핑까지").
 * 기존 고객DB 업로드의 AI 매핑 endpoint를 그대로 쓴다(`/api/upload/ai-map-columns` · 판정 서버 소유).
 * 요금제에 없거나 실패하면 null을 돌려주고 화면은 기존 추정 규칙으로 폴백한다. 접수를 막지 않는다.
 */
export async function aiGuessPhoneColumn(
  columnNames: string[], sampleRows: any[][],
): Promise<{ phoneColumn: string; needsManualReview: boolean } | null> {
  try {
    const res = await fetch('/api/upload/ai-map-columns', {
      method: 'POST', headers: json(), body: JSON.stringify({ columnNames, sampleRows }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) return null;
    const hit = (data.mappings || []).find((m: any) => m?.target === 'phone' && m?.source);
    if (!hit) return null;
    return { phoneColumn: String(hit.source), needsManualReview: !!data.needsManualReview };
  } catch {
    return null;
  }
}

export interface CreateAgencyRequestInput {
  /** ★ 2026-09-26 R1-08 — 'AUTO' = 접수 코어가 실제 수신자 문장 바이트로 SMS/LMS를 정한다(화면은 유형을 확정하지 않는다) */
  messageType: 'SMS' | 'LMS' | 'MMS' | 'AUTO';
  subject?: string;
  content: string;
  isAd: boolean;
  callbackNumber: string;
  managerPhones: string[];
  requestedAt: string;
  mmsImagePaths?: string[];
  /** ★2026-09-10 이미지 원본 파일명(경로와 같은 순서 · 상세 미리보기 표시용) */
  mmsImageNames?: string[];
  fileName?: string | null;
  phoneColumn: string;
  varMapping: Record<string, string>;
  recipients: Array<{ phone: string; vars: Record<string, any>; callback?: string | null }>;
}

/** ★ 2026-11-06 C109 — notice = 서버가 보낼 수 없는 글자를 빼거나 바꾼 알림 줄(없으면 [] · 위치 문장 · 그 글자는 들어 있지 않다) */
export async function createAgencyRequest(input: CreateAgencyRequestInput): Promise<{ request: AgencySendRequest; notice: string[] }> {
  const res = await fetch('/api/agency-send', { method: 'POST', headers: json(), body: JSON.stringify(input) });
  const data = await unwrap(res);
  return { request: data.request, notice: Array.isArray(data.notice) ? data.notice : [] };
}

/**
 * ★ 2026-11-24 통신사 스팸 막힘 「그대로 보내기」 · ★ 2026-11-27 C167-C = 「{처음 접수한 문안} 그대로 승인」(글 교체 + 승인 한 번 · approve: true = 새 화면 표시 ·
 *   빈 자리가 있으면 blankAck · 발신 인증 403 은 화면 인증 창).
 */
export async function overrideAgencySpamBlock(id: string, revision: number, blankAck = false, overlapAck?: unknown): Promise<AgencySendRequest> {
  const res = await fetch(`/api/agency-send/${id}/spam-override`, {
    method: 'POST', headers: json(), body: JSON.stringify({ revision, approve: true, ...(blankAck ? { blankAck: true } : {}), ...(overlapAck ? { overlapAck } : {}) }),
  });
  return (await unwrap(res)).request;
}

/** ★ 2026-11-27 C167-C(R113) — 서버 spamOverrideOf 의 판정 · 표시 재료(shown 은 ok 와 따로 · 링크 choice · 로그인 spamOverride 같은 꼴) */
export interface AgencySpamChoice {
  ok: boolean;
  reason: string | null;
  retime: boolean;
  shown?: { label: string; submitted: string; blanks: string[] } | null;
}

/** 고르는 자리 화면 재료 — 글 칸(차례대로) · 「{이름} 그대로 승인」 단추 */
export interface AgencyChoiceView {
  /** 비면 고를 자리 없음 = 지금 화면 그대로 */
  blocks: Array<{ kind: 'current' | 'submitted'; label: string; text: string }>;
  /** 「{label} 그대로 승인」 · ok = 단추 · 아니면 reason(시각 · 마감) */
  submitted: { label: string; ok: boolean; reason: string | null; retime: boolean; blanks: string[] } | null;
  /** 승인 가능 상태의 주 단추 이름(고를 자리 있음 = 「스팸 통과 문안으로 승인」 · 없음 = null = 지금 이름) */
  primaryLabel: string | null;
}

/**
 * ★ 2026-11-27 C167-C(R113 · 설계서 docs/2026-11-27-c167-agency-spam-choice-design.md §5-6) — 링크 · 로그인 두 화면이 같이 쓰는 한 함수(순수).
 *   재료는 서버 shown 만(짐작 0 · Codex 설계 1R #4 · 2R #2 · 3R #1) · 주 단추는 여기서 열지 않는다(일반 승인 조건 그대로 · 4R #1).
 *   승인 대기 · 재승인 = 「스팸 통과 문안」 + 「{이름}(스팸 검사에 걸렸어요)」 · test_failed = 「{이름}(스팸 검사에 걸렸어요)」 + 지금 글이 다를 때만 「한줄로가 고쳐 본 문안」.
 */
export function agencyChoiceView(status: AgencySendStatus, choice: AgencySpamChoice | null | undefined, currentContent: string): AgencyChoiceView {
  const shown = choice?.shown;
  if (!choice || !shown) return { blocks: [], submitted: null, primaryLabel: null };
  const submittedBlock = { kind: 'submitted' as const, label: `${shown.label}(스팸 검사에 걸렸어요)`, text: shown.submitted };
  const submitted = { label: shown.label, ok: choice.ok, reason: choice.ok ? null : choice.reason, retime: choice.retime, blanks: shown.blanks || [] };
  if (status === 'test_failed') {
    const blocks = currentContent !== shown.submitted
      ? [submittedBlock, { kind: 'current' as const, label: '한줄로가 고쳐 본 문안(이 문안도 걸렸어요)', text: currentContent }]
      : [submittedBlock];
    return { blocks, submitted, primaryLabel: null };
  }
  return {
    blocks: [{ kind: 'current', label: '스팸 통과 문안(받으신 테스트 문자)', text: currentContent }, submittedBlock],
    submitted,
    primaryLabel: '스팸 통과 문안으로 승인',
  };
}

/** ★ 2026-11-25 blankAck = 「채우지 않은 자리 그대로 승인」 확인(빈 자리가 있으면 서버가 이 값 없이는 409 BLANK_ACK_REQUIRED) */
export async function approveAgencyRequest(id: string, revision: number, blankAck = false, overlapAck?: unknown): Promise<AgencySendRequest> {
  const res = await fetch(`/api/agency-send/${id}/approve`, {
    method: 'POST', headers: json(), body: JSON.stringify({ revision, ...(blankAck ? { blankAck: true } : {}), ...(overlapAck ? { overlapAck } : {}) }),
  });
  return (await unwrap(res)).request;
}

/**
 * ★ 2026-11-17 C142(남지현 접수 「고치기 수정 시 바이트 수도 함께」) — 문안 고치기 칸의 SMS 길이.
 *   서버가 그 접수 명단 전원을 실제 발송과 같은 조립으로 잰 가장 긴 문장(저장 판정과 같은 측정 · 저장 0 · 크레딧 0).
 */
export interface AgencySmsBytes { sms: boolean; maxBytes: number | null; limit: number; over: boolean; message: string | null }
export async function measureAgencySmsBytes(id: string, content: string): Promise<AgencySmsBytes> {
  const res = await fetch(`/api/agency-send/${id}/sms-bytes`, { method: 'POST', headers: json(), body: JSON.stringify({ content }) });
  const data = await unwrap(res);
  return {
    sms: data.sms === true,
    maxBytes: typeof data.maxBytes === 'number' ? data.maxBytes : null,
    limit: Number(data.limit) || 90,
    over: data.over === true,
    message: typeof data.message === 'string' ? data.message : null,
  };
}

export async function updateAgencyContent(
  id: string, content: string, revision: number, subject?: string,
  /** ★ 2026-11-20 C148 T2 — [고치기]로 넣은 맞춤법 제안 id(서버가 다시 적용해 같으면 맞춤법을 다시 검사하지 않는다) */
  spellIssueIds?: string[],
): Promise<{ request: AgencySendRequest; notice: string[]; optOutNotice: string[] }> {
  const res = await fetch(`/api/agency-send/${id}/content`, {
    method: 'POST', headers: json(), body: JSON.stringify({ content, subject, revision, ...(spellIssueIds && spellIssueIds.length > 0 ? { spellIssueIds } : {}) }),
  });
  const data = await unwrap(res);
  // ★ 2026-11-06 C109 글자 정리 알림 · ★ 2026-11-13 C130 저장한 문안의 수신거부 줄 안내(저장 문안과 같은 응답 · Codex 구현 1R)
  return { request: data.request, notice: Array.isArray(data.notice) ? data.notice : [], optOutNotice: Array.isArray(data.optOutNotice) ? data.optOutNotice : [] };
}

/**
 * 시각 변경. ★2026-08-26(6) 고른 시각이 촉박하면 서버가 뒤로 옮겨 저장한다 —
 * 그 경우 `timeShifted`가 true로 오고, 화면은 **바뀐 시각을 그 자리에서 알려야 한다**(조용한 조정 금지).
 */
export async function rescheduleAgencyRequest(
  id: string, requestedAt: string, revision: number,
): Promise<{ request: AgencySendRequest; timeShifted: boolean }> {
  const res = await fetch(`/api/agency-send/${id}/reschedule`, {
    method: 'POST', headers: json(), body: JSON.stringify({ requestedAt, revision }),
  });
  const data = await unwrap(res);
  return { request: data.request, timeShifted: !!data.timeShifted };
}

/**
 * 취소. **큐 삭제가 아직 안 끝났으면 `pending`으로 돌아온다**(상태는 "취소 중").
 * 취소는 원장과 발송 큐 두 곳을 건드리는 다단계 작업이라, 큐가 지워졌음을 확인하기 전에는 확정하지 않는다.
 */
export async function cancelAgencyRequest(
  id: string, reason?: string, revision?: number,
): Promise<{ request: AgencySendRequest; pending: boolean }> {
  // ★2026-10-18 축 1 — 화면이 본 수정 번호를 싣는다(그 사이 바뀌었으면 서버가 409 · 화면이 다시 읽는다)
  const res = await fetch(`/api/agency-send/${id}/cancel`, {
    method: 'POST', headers: json(), body: JSON.stringify({ reason, ...(revision !== undefined ? { revision } : {}) }),
  });
  const data = await unwrap(res);
  return { request: data.request, pending: !!data.pending };
}

// ────────────── 요청서 원스텝 접수 (★2026-08-25(3) · 서버가 파싱·검증·집계) ──────────────

export interface OneStepAnalysisView {
  subject: string;
  content: string;
  isAd: boolean;
  requestedAt: string | null;
  /**
   * ★2026-08-26(6) 요청 시각이 촉박해 접수 시 자동으로 뒤로 미뤄질 예정인가.
   * true면 `shiftedAt`이 실제 발송 시각이고 `requestedAt`은 사용자가 적은 원본이다.
   */
  timeShifted?: boolean;
  shiftedAt?: string | null;
  managerPhones: string[];
  callback: { mode: 'fixed'; number: string } | { mode: 'column'; column: string } | { mode: 'none' };
  headers: string[];
  phoneColumn: string | null;
  /** via: same = 같은 이름 자동 · override = 화면에서 고른 열 · ai = AI 추천(초회 분석에만 온다) */
  varsMatched: Array<{ name: string; column: string | null; via: 'same' | 'override' | 'ai' | null }>;
  counts: { total: number; valid: number; dup: number; invalid: number; callbackMissing: number };
  groups: Array<{ callback: string; count: number; registered: boolean }>;
  /** 상위 50건만 온다 — 전 행은 서버가 갖고 화면은 숫자와 샘플만 본다 */
  sample: Array<{ phone: string; callback?: string }>;
  /** 명단 미리보기용 파일 순서 상위 50행 전체 열 값(제외 전 원본 · 열 순서 = headers) */
  sampleRows: Array<Array<string | number | null>>;
  messageType: 'SMS' | 'LMS' | 'MMS';
  fileName: string | null;
  errors: Array<{ field: string; error: string }>;
  /** ★ 2026-11-06 C109 — 요청서 문안 · 명단에서 보낼 수 없는 글자를 빼거나 바꾼 알림(위 문안 · 명단은 이미 정리된 값) */
  charNotice?: string[];
  /** ★ 2026-11-13 C130 — 「무료」 없는 수신거부 줄이 있어 보낼 때 무료수신거부 줄이 한 번 더 붙는다는 안내(서버 판정 · 없으면 []) */
  optOutNotice?: string[];
  /** ★ 2026-11-25 채우기 전 글(채우기 위치 기준) · 빈 자리 + 후보 열 · 알림 줄 · 한 파일 여러 건 */
  baseContent?: string;
  blanks?: AgencyBlankWithCandidates[];
  intakeNotes?: string[];
  pairs?: Array<{ index: number; label: string }>;
  pairIndex?: number | null;
  /** ★ 2026-11-25 조정값 채우기를 받지 못한 사유(없으면 null) */
  fillError?: string | null;
}

export interface OneStepOverrides {
  /** 항상 보낸다. 빈 문자열 = "비워 둔 상태"라는 의도이고 서버가 반려한다(조용한 원값 복귀 금지) */
  requestedAt?: string;
  callback?: { mode: 'fixed'; number: string } | { mode: 'column'; column: string };
  /** 항상 보낸다. 빈 배열 = 전부 지웠다는 의도이고 서버가 반려한다 */
  managerPhones?: string[];
  mmsImagePaths?: string[];
  /** ★2026-09-10 이미지 원본 파일명(경로와 같은 순서 · 표시 전용) */
  mmsImageNames?: string[];
  /** 수신자(휴대폰 번호) 열 직접 선택. 자동 선정이 애매한 파일 대비 */
  phoneColumn?: string;
  /**
   * 문안 항목 → 명단 열. 확인 화면 이후 **항상 보낸다**(항목이 없어도 빈 객체).
   * 접수 확정은 이 매핑으로만 간다 — AI 추천은 초회 분석에서 미리 골라 줄 뿐, 서버가
   * 확정 때 다시 추론하지 않는다(화면에서 본 것과 같은 열 보장).
   */
  varMapping?: Record<string, string>;
  /** ★ 2026-11-25 채우지 않은 자리 채우기(위치 = 미리보기 baseContent) */
  slotFills?: AgencySlotFill[];
  /** ★ 2026-11-25 한 파일 여러 건의 짝 차례(0부터 · 짝이 2 이상이면 접수에 필수) */
  pairIndex?: number;
}

/**
 * ★2026-08-26(2) 통일 양식 = 한 파일(시트1 내용 + 시트2 고객리스트). 화면은 파일 하나만 올린다.
 * 명단 파일(listFile)은 구양식 하위호환 축으로 서버가 계속 받지만, 화면 표준은 null이다.
 */
function oneStepBody(formFile: File, listFile: File | null, overrides: OneStepOverrides): FormData {
  const fd = new FormData();
  fd.append('form', formFile);
  if (listFile) fd.append('list', listFile);
  fd.append('overrides', JSON.stringify(overrides || {}));
  return fd;
}

export async function previewOneStep(formFile: File, listFile: File | null, overrides: OneStepOverrides): Promise<OneStepAnalysisView> {
  const res = await fetch('/api/agency-send/one-step/preview', { method: 'POST', headers: auth(), body: oneStepBody(formFile, listFile, overrides) });
  const data = await unwrap(res);
  return data.analysis;
}

export async function submitOneStep(formFile: File, listFile: File | null, overrides: OneStepOverrides): Promise<{ requests: AgencySendRequest[]; notice: string[] }> {
  const res = await fetch('/api/agency-send/one-step', { method: 'POST', headers: auth(), body: oneStepBody(formFile, listFile, overrides) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    const err: any = new Error(data?.error || '접수하지 못했습니다.');
    err.code = data?.code;
    err.errors = data?.errors;
    // 일부만 접수된 경우 만들어진 목록을 화면에 넘겨 목록을 갱신하게 한다
    err.requests = data?.requests;
    throw err;
  }
  return { requests: data.requests || [], notice: Array.isArray(data.notice) ? data.notice : [] };   // ★ 2026-11-06 C109 글자 정리 알림
}

// ────────────── 문안 변수 (서버 CT `utils/agency-send-vars.ts` 미러) ──────────────

/**
 * 문안에 넣을 수 있는 항목 수. 값은 서버가 소유하고 화면은 미리 안내만 한다.
 * ⚠ 서버 `MAX_AGENCY_VARS`와 **같은 값이어야 한다** — 화면만 늘리면 접수가 400으로 막힌다.
 *   두 값의 일치는 `backend/src/utils/__tests__/agency-send-vars.test.ts`가 기계로 확인한다.
 */
export const MAX_AGENCY_VARS = 4;

/**
 * 문안 안 `%변수%` 목록. 패턴은 서버 `extractAgencyVars`와 **같아야 한다** —
 * 화면이 더 넓게 잡으면 매핑표에 변수가 아닌 것(`%50%` 같은 본문 표기)이 뜨고 개수도 어긋난다.
 */
export function extractAgencyVars(content: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  // ★ 2026-09-26 한줄로 V2 R269 — 조각 판정 CT(숫자 바로 뒤 %는 퍼센트 기호 · 서버와 같은 판정)
  for (const t of findVarTokens(String(content || ''))) {
    if (seen.has(t.name)) continue;
    seen.add(t.name);
    out.push(t.name);
  }
  return out;
}

// ────────────── 화면 표시용 (상태 하나가 두 곳에서 다르게 읽히지 않게 여기 모은다) ──────────────

export const STATUS_LABEL: Record<AgencySendStatus, string> = {
  received: '검사 대기',
  testing: '검사 중',
  awaiting_approval: '승인 대기',
  test_failed: '문안 확인 필요',
  approved: '발송 예정',
  // 이 상태는 세 가지를 덮는다: 당일 재검사 · 재승인 건 적재 · 당일 접수 건 적재.
  // "검사 중"이라고 쓰면 뒤 둘에는 거짓이라, 셋 다 참인 말로 둔다(★2026-08-23(2)).
  final_testing: '발송 준비 중',
  queued: '예약 완료',
  reapproval: '재승인 대기',
  expired: '미발송',
  cancelling: '취소 중',
  cancelled: '취소됨',
  // ★2026-08-28 적재(예약 완료)가 끝이라 발송 뒤에도 「예약 완료」로 남아 있었다.
  sent: '발송 완료',
};

/**
 * ★2026-08-26 §18 접수 출처 라벨 — 목록·상세·슈퍼관리자가 같은 표를 읽는다.
 * ⛔ 색 칩을 쓰지 않는다(색은 상태 축이 소유한다 · console-ui 규약). 출처는 위험도가 아니다.
 */
export const SOURCE_LABEL: Record<AgencySendRequest['source'], string> = {
  screen: '직접 입력',
  one_step: '요청서 접수',
  email: '메일 접수',
};

export const STATUS_TONE: Record<AgencySendStatus, 'neutral' | 'amber' | 'blue' | 'green' | 'rose'> = {
  received: 'neutral',
  testing: 'blue',
  awaiting_approval: 'amber',
  test_failed: 'rose',
  approved: 'blue',
  final_testing: 'blue',
  queued: 'green',
  reapproval: 'amber',
  expired: 'rose',
  cancelling: 'amber',
  cancelled: 'neutral',
  sent: 'neutral',
};

/**
 * ★ 2026-10-19 보낼 시각 15분 전 잠금 — 백엔드 utils/campaign-validation.ts `SEND_CHANGE_LOCK_MINUTES` 미러(값 대조 시험).
 *   이 안에서는 승인 · 취소 · 시각 변경 · 문안 수정 버튼을 내지 않는다(서버도 같은 판정으로 거절한다 · 지난 시각은 잠그지 않는다).
 */
export const SEND_CHANGE_LOCK_MINUTES = 15;
export const SEND_CHANGE_LOCK_REASON = `보낼 시각 ${SEND_CHANGE_LOCK_MINUTES}분 전부터는 승인 · 취소 · 수정할 수 없어요.`;
export function isInSendChangeLock(requestedAt: string | null | undefined, now: number = Date.now()): boolean {
  if (!requestedAt) return false;
  const t = new Date(requestedAt).getTime();
  if (Number.isNaN(t)) return false;
  const minutesLeft = (t - now) / 60000;
  return minutesLeft > 0 && minutesLeft < SEND_CHANGE_LOCK_MINUTES;
}

/** 15분 잠금이 시작되는 시각(ms) · 시각이 없거나 잘못되면 null — 열어 둔 화면이 그 순간 다시 판정하게 useClockTick 경계로 넘긴다 */
export function sendChangeLockStartsAt(requestedAt: string | null | undefined): number | null {
  if (!requestedAt) return null;
  const t = new Date(requestedAt).getTime();
  return Number.isNaN(t) ? null : t - SEND_CHANGE_LOCK_MINUTES * 60_000;
}

/** 링크 화면 조작 한 칸 · 한 벌(서버 utils/agency-send-actions.ts `AgencyActions` 와 같은 모양) */
export interface AgencyLinkActionState { ok: boolean; reason: string | null }
export interface AgencyLinkActions {
  approve: AgencyLinkActionState; cancel: AgencyLinkActionState; reschedule: AgencyLinkActionState;
  resume: AgencyLinkActionState; spellFix: AgencyLinkActionState; editText: AgencyLinkActionState;
  /** ★ 2026-11-27 C167-C 처음 접수한 문안 그대로 승인(링크도 · 서버 agencyActions 한 벌) */
  spamOverride: AgencyLinkActionState;
  approveBy: string | null;
}
const LINK_ACTION_KEYS = ['approve', 'cancel', 'reschedule', 'resume', 'spellFix', 'editText', 'spamOverride'] as const;

/**
 * ★ 2026-10-20 링크 화면 조작 = 서버가 준 actions 에 「지금 시각」 15분 잠금을 덧씌운다(서수란 접수 cmvgfv8r51).
 *   서버 actions 는 화면을 연 순간의 판정이라, 열어 둔 화면은 보낼 시각 15분 전이 지나도 버튼이 남았다(누르면 409).
 *   ⛔ 더 막기만 한다 · 서버가 막은 조작은 서버 사유 그대로 · 잠금 범위 = 서버와 같은 isInSendChangeLock(지난 시각은 잠그지 않는다).
 */
export function lockLinkActions(a: AgencyLinkActions | undefined, requestedAt: string | null | undefined, now: number): AgencyLinkActions | undefined {
  if (!a || !isInSendChangeLock(requestedAt, now)) return a;
  const out: AgencyLinkActions = { ...a };
  for (const k of LINK_ACTION_KEYS) if (a[k]?.ok) out[k] = { ok: false, reason: SEND_CHANGE_LOCK_REASON };
  return out;
}

/**
 * ★ 2026-10-20 승인된 건의 결과 카드 = 상태대로 쓴다(서수란 접수 cmvgfv8r51).
 *   옛: 「발송 2시간 전에 자동으로 예약을 잡고」를 상태와 상관없이 썼다 — 보낼 시각 2시간 안에 승인하면 같은 초에 예약까지 잡히고
 *   (실측 approved · queued 15:19:10), 15분 잠금으로 취소가 막힌 화면에도 이 문장이 떴다.
 *   `when` = 화면이 쓰는 보낼 시각 글자(formatWhen) · 승인된 상태가 아니면 null.
 */
export function linkApprovedCard(input: {
  justApproved: boolean; status: AgencySendStatus; when: string; cancel: AgencyLinkActionState | undefined;
  /** ★ 2026-11-24 그대로 보내기를 고른 문안(마지막 검사 결과와 관계없이 나간다) */
  overridden?: boolean;
  /** ★ 2026-11-24 발송일 당일 검사를 이미 마쳤다 = final_testing 은 예약 준비 중(검사 문장을 쓰지 않는다) */
  finalTested?: boolean;
}): { title: string; body: string } | null {
  const { justApproved, status, when, cancel } = input;
  if (status !== 'approved' && status !== 'final_testing' && status !== 'queued') return null;
  // ★ 2026-11-24 마지막 검사 중 = 다시 열어도 같은 문장(예약이 아직 잡히지 않았다 · Codex 구현 3R #2)
  if (status === 'final_testing' && input.finalTested) {
    return { title: justApproved ? '승인되었습니다' : '승인된 발송입니다', body: `예약을 준비하고 있어요. 준비가 끝나면 ${when}에 나갑니다. 이 창은 닫으셔도 됩니다.` };
  }
  if (status === 'final_testing') {
    return { title: justApproved ? '승인되었습니다' : '승인된 발송입니다', body: input.overridden ? `발송 전 마지막 검사를 하고 있어요. 스팸 판정과 관계없이 발송 준비를 이어 가고, 준비가 끝나면 ${when}에 나갑니다. 이 창은 닫으셔도 됩니다.` : `발송 전 마지막 검사를 하고 있어요. 통과하면 ${when}에 나갑니다. 이 창은 닫으셔도 됩니다.` };
  }
  if (justApproved) {
    if (status === 'approved') return { title: '승인되었습니다', body: '발송 2시간 전에 자동으로 예약을 잡고, 정해진 시각에 나갑니다. 이 창은 닫으셔도 됩니다.' };
    return { title: '승인되었습니다', body: `예약을 잡았습니다. ${when}에 나갑니다. 이 창은 닫으셔도 됩니다.` };
  }
  if (cancel?.ok) return { title: '승인되었습니다', body: '정해진 시각에 나갑니다. 보내지 않으려면 아래에서 취소할 수 있어요.' };
  return { title: '승인된 발송입니다', body: `${when}에 나갑니다. ${cancel?.reason || '지금은 취소할 수 없어요.'}` };
}

/** 담당자가 지금 승인할 수 있는 상태인가(서버가 최종 판정하고, 화면은 버튼을 켜고 끄는 데만 쓴다) */
export function isApprovable(status: AgencySendStatus): boolean {
  return status === 'awaiting_approval' || status === 'reapproval';
}

/** 문안·시각을 고칠 수 있는 상태인가 */
export function isEditableStatus(status: AgencySendStatus): boolean {
  return status === 'awaiting_approval' || status === 'reapproval' || status === 'test_failed' || status === 'expired';
}

export function isCancelable(status: AgencySendStatus): boolean {
  // `cancelling`은 취소가 진행 중이라 다시 누를 수 없다(두 번 누르면 큐 삭제가 겹친다)
  return status !== 'cancelled' && status !== 'cancelling'
    && status !== 'testing' && status !== 'final_testing'
    // ★2026-08-28 발송이 끝난 건은 취소 대상이 아니다(서수란 접수). 백엔드 `canCancel`과 같은 집합이어야 한다.
    && status !== 'sent';
}

// ────────────── 진행 레일 (★2026-08-25 목록 개편 · 시안 A) ──────────────

export const RAIL_STEPS = ['접수', '문안 검사', '담당자 문자', '승인', '예약', '발송'] as const;

export interface RailState {
  /** 이 번호 미만 단계는 끝났다(0 = 접수) */
  doneBefore: number;
  /** 지금 진행 중인 단계 번호. 종결 상태면 null */
  now: number | null;
  /** 흐름이 멈춘 자리. 취소·미발송·문안 확인 필요가 여기 얹힌다 */
  fail: { at: number; label: string } | null;
  /** 종결(취소·미발송) 건은 레일을 흐리게 그린다 */
  muted: boolean;
}

/**
 * 상태 → 진행 레일. 표시는 여기 하나가 소유한다(행마다 다르게 읽히지 않게).
 * ⛔ 종결 건의 "어디까지 갔었나"는 시도 시각이 아니라 **성공 스탬프**(approvedAt·queuedAt)로만 되짚는다.
 */
export function railFor(r: Pick<AgencySendRequest, 'status' | 'approvedAt' | 'queuedAt'>): RailState {
  switch (r.status) {
    case 'received': return { doneBefore: 1, now: 1, fail: null, muted: false };
    case 'testing': return { doneBefore: 1, now: 1, fail: null, muted: false };
    case 'test_failed': return { doneBefore: 1, now: null, fail: { at: 1, label: '문안 확인' }, muted: false };
    case 'awaiting_approval': return { doneBefore: 3, now: 3, fail: null, muted: false };
    case 'reapproval': return { doneBefore: 3, now: 3, fail: null, muted: false };
    case 'approved': return { doneBefore: 4, now: 4, fail: null, muted: false };
    case 'final_testing': return { doneBefore: 4, now: 4, fail: null, muted: false };
    case 'queued': return { doneBefore: 5, now: 5, fail: null, muted: false };
    // 마지막 칸(발송)까지 찍는다 — 여기가 켜져야 사용자가 「끝났다」를 안다.
    case 'sent': return { doneBefore: 6, now: null, fail: null, muted: false };
    case 'expired': {
      const at = r.approvedAt ? 4 : 3;
      return { doneBefore: at, now: null, fail: { at, label: '미발송' }, muted: true };
    }
    case 'cancelling':
    case 'cancelled': {
      const at = r.queuedAt ? 5 : r.approvedAt ? 4 : 2;
      return { doneBefore: at, now: null, fail: { at, label: r.status === 'cancelling' ? '취소 중' : '취소됨' }, muted: true };
    }
  }
}

/** 재접수 대상인가(끝난 건을 같은 내용으로 다시 시작한다) */
export function isRedoable(status: AgencySendStatus): boolean {
  return status === 'cancelled' || status === 'expired';
}

/** "오늘 14:00 · 3시간 후" 같은 상대 표기. 목록의 보낼 시각 칸이 쓴다 */
export function formatWhenRelative(iso: string): { big: string; sub: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { big: '', sub: '' };
  const now = new Date();
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dayDiff = Math.round((midnight(d) - midnight(now)) / 86400000);
  const hm = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  const md = d.toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short' });
  if (dayDiff === 0) {
    const hours = Math.round((d.getTime() - now.getTime()) / 3600000);
    return { big: `오늘 ${hm}`, sub: hours > 0 ? `약 ${hours}시간 후` : md };
  }
  if (dayDiff === 1) return { big: `내일 ${hm}`, sub: md };
  if (dayDiff === 2) return { big: `모레 ${hm}`, sub: md };
  if (dayDiff < 0) return { big: `${d.toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })} ${hm}`, sub: '지난 접수' };
  return { big: `${d.toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })} ${hm}`, sub: md };
}

/** 요청 시각을 화면에 쓰는 형태로 */
export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ko-KR', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

/** `<input type="datetime-local">`이 쓰는 문자열로 (로컬 시각) */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
