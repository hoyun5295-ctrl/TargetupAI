/**
 * routes/agency-send.ts — 대행발송 셀프 접수 API (★ 2026-08-22 신설)
 *
 * 설계 = docs/2026-08-22-agency-send-design.md §4-6. 상태·시각 판정은 CT(`utils/agency-send-state.ts`)가 소유한다.
 *
 * ⛔ 자격 판정은 `canUseAgencySend` 하나다(회사 스위치 · ★1026 요금제 무관 · 정지 · 만료만 막음). 메뉴는 모든 회사에 보이지만 여기는 못 들어온다.
 * ⛔ 이 라우트는 **큐를 만들지 않는다.** 접수·승인은 원장 상태만 바꾸고, 큐 적재는 발송 2시간 전
 *   재검사를 통과한 뒤 워커가 한 번만 한다(설계서 불변 3). 그래서 승인 전 취소에는 지울 큐가 없다.
 * ⛔ 신규 테이블이라 컬럼·테이블 부재는 503 DB_MIGRATION_PENDING으로 돌려준다(db_alter_safety_net).
 */
import { Router, Request, Response } from 'express';
import pool, { query } from '../config/database';
import { authenticate } from '../middlewares/auth';
import { canUseAgencySend, loadPlanContext } from '../utils/plan-guard';
import multer from 'multer';
import { saveMmsImageBuffer } from '../utils/mms-image-util';
import {
  describeMmsFitFailure, describeMmsFitNote, fitMmsImage, MMS_FIT_MAX_UPLOAD_BYTES, restoreUploadFileName,
} from '../utils/mms-image-fit';
import { getRegisteredCallbackSet } from '../utils/callback-filter';
import { type AgencySendStatus } from '../utils/agency-send-state';
import { extractAgencyVars } from '../utils/agency-send-vars';
import { AGENCY_PREVIEW_LIMIT, buildRenderedSamples, measureAgencyMaxSmsBytes, AGENCY_SMS_BYTES_MAX_CANDIDATES, measureAgencyRequestSmsBytes, agencySmsBytesOverText } from '../utils/agency-send-preview';
import { SMS_MAX_BYTES } from '../utils/message-byte';
import { approveAgencyRequestTx } from '../utils/agency-send-approve';
import { findAgencyBlanks, blankLabel, matchBlankColumns } from '../utils/agency-send-blanks';   // ★ 2026-11-25 빈 자리 판정 CT
import { senderAuthRejection } from '../utils/sender-auth';
import { cancelAgencyRequestTx } from '../utils/agency-send-cancel';
import { findAgencyOverlaps } from '../utils/agency-send-overlap';   // ★ 2026-12-16 C191 같은 날 겹치는 접수
import { editAgencyContentTx, rescheduleAgencyRequestTx, overrideSpamBlockTx } from '../utils/agency-send-change';
import { spamOverrideOf } from '../utils/agency-send-actions';   // ★ 2026-11-24 상세 응답의 그대로 보내기 판정
import { approvalDeadline } from '../utils/agency-send-state';
import { sendAgencyApprovalRequest, isSpamOverriddenVersion } from '../utils/agency-send-worker';
// ★2026-09-25 맞춤법 검사(설계 docs/2026-09-25-agency-spell-check-design.md · 자동 교정 0 · 결과는 문안 버전에 묶인다)
import { checkAgencySpelling, readAgencySpell } from '../utils/agency-send-spell';
import { takeSpellMinuteSlot } from '../utils/spell-check-quota';
import { parsePageParams, parseOffsetParam } from '../utils/normalize';   // ★ C105 H4(R59) 주소 · SQL 숫자 값 CT
// ★2026-08-26 §18 승격 — 접수 코어·원스텝 분석은 CT(utils/agency-send-intake.ts)가 소유한다.
//   입구 = 화면 접수 · 원스텝 · 이메일 접수 워커. 이 파일에 코어를 다시 정의하지 마라(두 벌 금지).
import {
  analyzeOneStep, createRequestCore, loadAgencyEmptyVarRows, hasAgencyColumn, kickFirstTest, loadSendWindow, logEvent, parseOneStepOverrides,
  loadAgencyCallbackKinds, type AgencyCallbackKinds,
  MAX_CONTENT, type OneStepAnalysis,
} from '../utils/agency-send-intake';
import { agencyCharNotice } from '../utils/agency-send-chars';   // ★ 2026-11-06 C109 글자 정리 알림 줄
import { agencyOptOutNotice, loadAgencyOpt080, agencyAdTextApplies, agencyAdTextForSource } from '../utils/agency-send-optout';   // ★ 2026-11-13 C130 수신거부 줄 겹침 안내

const router = Router();
router.use(authenticate);

/**
 * ★ 2026-12-06 Team 다리 §26-3 A — 라우트가 등록하는 미들웨어 · 처리 함수에 이름을 붙여 내보낸다(몸은 라우트 자리 그대로).
 *   다리(utils/team-agency.ts)가 같은 줄을 같은 차례로 지난다(utils/reply-capture.ts runChain · 자격 확인 → 파일 받기 → 처리).
 */
export const agencyHandlers = {} as Record<'eligible' | 'upload' | 'oneStepPreview' | 'oneStep' | 'cancel', (req: any, res: any, next?: any) => unknown>;
/** 다리 목록 문이 쓰는 공개 꼴(화면 목록 · 상세와 같은 함수) */
export function agencyPublicRow(row: any) {
  return toPublic(row);
}

const isMissingRelation = (err: any) => {
  const msg = String(err?.message || '');
  return (msg.includes('relation') || msg.includes('column')) && msg.includes('does not exist');
};

/**
 * 제목에 변수를 쓰지 못하게 막는다(★2026-08-23 Codex 적대 검토 high).
 *
 * 발송 배관은 **제목을 치환하지 않는다**(Harold 확정 · `messageUtils.prepareSendMessage` 3단계 주석).
 * 그래서 제목에 `%이름%`을 쓰면 그 글자가 그대로 고객에게 간다. 본문 슬롯과 짝도 맞지 않는다.
 * 발송 뒤에 알게 되는 결함이라 접수·수정에서 막는다.
 */
function rejectSubjectVars(subject: any, res: Response): boolean {
  const vars = extractAgencyVars(String(subject || ''));
  if (vars.length === 0) return false;
  res.status(400).json({
    success: false,
    code: 'SUBJECT_VARS',
    error: `제목에는 항목을 넣을 수 없습니다: ${vars.map((v) => `%${v}%`).join(' ')}. 제목은 모든 수신자에게 같은 문장으로 나갑니다.`,
  });
  return true;
}

// ★2026-10-18 문안 수정 · 시각 변경의 판정(이미 시작된 시도 · 회신번호 등록)은 CT(utils/agency-send-change.ts)로 옮겼다.

function migrationPending(res: Response) {
  return res.status(503).json({
    success: false,
    code: 'DB_MIGRATION_PENDING',
    error: '대행발송을 준비 중입니다. 잠시 후 다시 시도해 주세요.',
  });
}

/**
 * 자격 확인. 쓰기·읽기 전 엔드포인트가 첫 줄에서 부른다.
 * 라우트 장식(미들웨어)으로 두지 않는 이유 = 효과를 만드는 문과 같은 함수 안에 있어야 경로가 늘어도 안 샌다.
 */
async function requireAgencySend(req: Request, res: Response): Promise<{ companyId: string; userId: string; seesAll: boolean } | null> {
  const companyId = req.user?.companyId;
  const userId = req.user?.userId;
  if (!companyId || !userId) {
    res.status(401).json({ success: false, error: '인증이 필요합니다.' });
    return null;
  }
  // ★ 2026-09-26 한줄로 V2 R285 — Express 4는 async 핸들러의 거절을 받지 않는다. 라우트들이 이 함수를 try 밖에서 불러,
  //   요금제 조회가 던지면 응답 없이 요청이 매달렸다. 여기서 JSON 500으로 끝낸다(라우트·미들웨어 전부 이 함수를 지난다).
  let ctx: Awaited<ReturnType<typeof loadPlanContext>>;
  try {
    ctx = await loadPlanContext(companyId);
  } catch (err: any) {
    console.error('[agency-send] 자격 확인 조회 실패:', err?.message || err);
    res.status(500).json({ success: false, error: '잠시 후 다시 시도해 주세요.' });
    return null;
  }
  if (!canUseAgencySend(ctx)) {
    res.status(403).json({ success: false, code: 'AGENCY_SEND_NOT_ALLOWED', error: '대행발송이 열려 있지 않은 계정입니다.' });
    return null;
  }
  // ★2026-08-26(2) 사용자 격리(서수란 접수 · Harold 확정) — 관리자는 회사 전체, 일반 사용자는 본인 접수만.
  //   제품 공통 패턴(자동발송 D151-3 · 주소록 · AI 오퍼레이터)과 같은 축이다.
  //   ⛔ 판정은 JWT 어휘(company_admin)로만 한다 — DB users.user_type(admin/user)과 어휘가 달라
  //   혼용하면 제한 사용자가 승격된다(SCHEMA.md users 절 · 자동마케팅 발송 범위 사고 기원).
  const seesAll = req.user?.userType === 'company_admin' || req.user?.userType === 'super_admin';
  return { companyId, userId, seesAll };
}

/**
 * 소유자 술어 파라미터 — 관리자는 null(전체), 일반 사용자는 본인 id.
 * 쓰는 자리 전부가 `AND ($n::uuid IS NULL OR created_by = $n::uuid)` 한 모양이다(경로마다 다른 판정 금지).
 */
const ownerParam = (auth: { userId: string; seesAll: boolean }): string | null => (auth.seesAll ? null : auth.userId);

/** 목록·상세 응답에서 내부 필드를 떼어낸다 */
function toPublic(row: any) {
  return {
    id: row.id,
    status: row.status as AgencySendStatus,
    // ★2026-08-26 §18 접수 출처('screen'|'one_step'|'email'). DDL 전 행은 컬럼이 없어 'screen'으로 읽힌다.
    //   표시 라벨은 프론트 SOURCE_LABEL 단일표가 소유한다(fileName 유무 추정 폐지).
    source: row.source || 'screen',
    messageType: row.message_type,
    subject: row.subject,
    isAd: row.is_ad,
    callbackNumber: row.callback_number,
    managerPhone: row.manager_phone,
    managerPhones: Array.isArray(row.manager_phones) && row.manager_phones.length > 0
      ? row.manager_phones
      : [row.manager_phone].filter(Boolean),
    originalContent: row.original_content,
    currentContent: row.current_content,
    contentVersion: row.content_version,
    // ★2026-09-25 지금 문안의 맞춤법 확인 목록(버전이 다르거나 검사가 실패했으면 null · 컬럼 전이면 null)
    spellIssues: readAgencySpell(row),
    // ★ 2026-11-25 지금 문안의 채우지 않은 자리(문안만으로 판정 · 승인 확인과 같은 함수 · 설계서 §4-5 · §5)
    blanks: findAgencyBlanks(row.current_content).map((b) => ({ ...b, label: blankLabel(b) })),
    // 행 수정 번호. 화면이 이 값을 되돌려주고 서버가 조건으로 쓴다(낙관적 잠금).
    revision: row.revision,
    mmsImagePaths: row.mms_image_paths || [],
    // ★2026-09-10 이미지 원본 파일명(경로와 같은 순서). DDL 전 행·옛 접수는 null — 화면이 저장 파일명으로 대신한다
    mmsImageNames: Array.isArray(row.mms_image_names) ? row.mms_image_names : null,
    requestedAt: row.requested_at,
    // ★2026-10-18 축 4 승인 마감(목록 보조 줄 「승인 마감 토 18:30」 · 만료 · 승인 판정과 같은 함수 · 승인 대기 아니면 null)
    approveBy: (() => { const d = approvalDeadline(row.status, new Date(row.requested_at), row.final_test_at ? new Date(row.final_test_at) : null, row.approval_requested_at ? new Date(row.approval_requested_at) : null); return d ? d.toISOString() : null; })(),
    recipientCount: row.recipient_count,
    fileName: row.file_name,
    varMapping: row.var_mapping || {},
    testRound: row.test_round,
    lastTestAt: row.last_test_at,
    lastTestResult: row.last_test_result || null,
    approvedAt: row.approved_at,
    approvalVersion: row.approval_version,
    // 화면이 "지금 승인하면 바로 예약된다"와 "승인 뒤 발송 직전 검사가 한 번 더 있다"를 구분하는 값
    finalTestedAt: row.final_test_at,
    /**
     * 발송 전에 검사가 **한 번 더 남았는가**(★2026-08-23(2)).
     * ⛔ 같은 날 판정을 화면에서 다시 계산하지 않는다 — 판정이 둘이 되면 화면과 워커가 갈린다.
     */
    finalTestRequired: !row.final_test_at,
    // ★ 2026-11-24 통신사 스팸 막힘 「그대로 보내기」 판정(서버 한 곳 · 화면은 이 값으로 단추 · 불가 사유를 그린다 · text = 그대로 보낼 글)
    // ★ 2026-11-27 C167-C — shown = 표시 재료(ok 와 따로 · 처음 문안 글 · 이름 · 빈 자리) · text = 옛 계약 그대로(배포 중 옛 화면)
    spamOverride: (() => { const o = spamOverrideOf(row); return { ok: o.ok, reason: o.reason, text: o.ok ? o.text : null, retime: o.retime, shown: o.shown }; })(),
    // ★ 2026-11-24 지금 문안 버전 = 그대로 보내기를 고른 글(단건 응답에만 · 화면이 「통과」라고 쓰지 않는다 · Codex 구현 1R #4)
    ...(row.spam_overridden !== undefined ? { spamOverridden: row.spam_overridden === null ? null : !!row.spam_overridden } : {}),
    reapprovalCount: row.reapproval_count,
    queuedAt: row.queued_at,
    campaignId: row.campaign_id,
    expiredAt: row.expired_at,
    cancelledAt: row.cancelled_at,
    cancelReason: row.cancel_reason,
    createdAt: row.created_at,
    // ★2026-08-26(2) 접수 계정 — 관리자 조회(users JOIN이 실린 SELECT)에만 값이 있다.
    //   일반 사용자 응답에는 키 자체가 없다(본인 것만 보이므로 표시할 이유가 없다).
    ...(row.created_by_name !== undefined ? { createdByName: row.created_by_name || row.created_by_login || null } : {}),
    // ★2026-09-13(3) 실제로 나가는 회신번호 종류(대행 등재분 ②). 실린 응답에만 키가 있다(없으면 화면이 대표 번호를 보인다)
    ...(row.callback_kinds !== undefined ? { callbackKinds: Number(row.callback_kinds) || 0, callbackSole: row.callback_sole ?? null } : {}),
  };
}

/** 회신번호 종류를 응답 행에 싣는다(toPublic이 읽는다 · 모르면 행 그대로) */
function withCallbackKinds(row: any, kinds: AgencyCallbackKinds | undefined): any {
  return kinds ? { ...row, callback_kinds: kinds.callbackKinds, callback_sole: kinds.callbackSole } : row;
}

/** 단건 응답: 회신번호 종류 · 같은 날 겹치는 접수를 조회해 싣고 공개형으로 바꾼다(조회 실패는 CT가 흡수 · 대표 번호 표시) */
async function toPublicWithKinds(row: any, req: Request, auth: { userId: string; seesAll: boolean }) {
  // 커밋 뒤 응답 = 조회 실패를 실패로 돌리지 않는다(null = 확인 못 함 · 화면은 「통과」도 「그대로 보내기」도 쓰지 않는다 · Codex 구현 2R #4)
  const spamOverridden = await isSpamOverriddenVersion(String(row.id), Number(row.content_version)).catch(() => null);
  // ★ 2026-12-16 C191 같은 날 겹치는 접수 = 상세 · 동작 뒤 단건 응답 전부(링크 loadLinkExtras 와 같은 꼴 · 관리자 = 회사 전체 · 일반 사용자 = 본인 접수 · 실패 = null = 상자 안 그림 · 관문은 승인 CT 가 다시 본다)
  const overlaps = await findAgencyOverlaps(row, { via: 'screen', userId: auth.userId, ownerUserId: ownerParam(auth), userType: req.user?.userType }).catch(() => null);
  return { ...toPublic(withCallbackKinds({ ...row, spam_overridden: spamOverridden }, (await loadAgencyCallbackKinds([row])).get(row.id))), overlaps };
}

// ════════════════════════════════════════════════════════════
// GET /api/agency-send — 접수 목록
// ════════════════════════════════════════════════════════════
router.get('/', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    // 관리자 = 회사 전체(접수 계정 이름 동봉) · 일반 사용자 = 본인 접수만(★2026-08-26(2) 격리)
    // ★ 2026-09-27 한줄로 V2 R286 — 100건 고정 대신 건너뛰기(offset)·한 번에 최대 100건 + 전체 건수(total). 화면이 이전 접수를 더 불러온다.
    const limit = parsePageParams(undefined, req.query.limit, { defaultLimit: 100, maxLimit: 100 }).limit;
    const offset = parseOffsetParam(req.query.offset);
    const [r, cnt] = auth.seesAll
      ? await Promise.all([
          query(
            `SELECT a.*, u.name AS created_by_name, u.login_id AS created_by_login
               FROM agency_send_requests a
               LEFT JOIN users u ON u.id = a.created_by
              WHERE a.company_id = $1::uuid
              ORDER BY a.created_at DESC, a.id DESC LIMIT $2 OFFSET $3`,
            [auth.companyId, limit, offset],
          ),
          query(`SELECT COUNT(*)::int AS n FROM agency_send_requests WHERE company_id = $1::uuid`, [auth.companyId]),
        ])
      : await Promise.all([
          query(
            `SELECT * FROM agency_send_requests
              WHERE company_id = $1::uuid AND created_by = $2::uuid
              ORDER BY created_at DESC, id DESC LIMIT $3 OFFSET $4`,
            [auth.companyId, auth.userId, limit, offset],
          ),
          query(`SELECT COUNT(*)::int AS n FROM agency_send_requests WHERE company_id = $1::uuid AND created_by = $2::uuid`, [auth.companyId, auth.userId]),
        ]);
    const total = Number(cnt.rows[0]?.n) || 0;
    // ★2026-09-13(3) 목록도 실제로 나가는 회신번호 종류를 보인다(대행 등재분 ② · 스냅숏 우선이라 큰 명단을 매번 세지 않는다)
    const kinds = await loadAgencyCallbackKinds(r.rows);
    return res.json({
      success: true,
      total,
      requests: r.rows.map((row: any) => toPublic(withCallbackKinds(row, kinds.get(row.id)))),
    });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 목록 조회 실패:', err);
    return res.status(500).json({ success: false, error: '목록을 불러오지 못했습니다.' });
  }
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send — 접수 (화면 입구 · 검증은 코어가 소유)
// ════════════════════════════════════════════════════════════
router.post('/', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    // ★ 2026-11-13 C132 — 접수 경로는 입구가 정한다(본문의 source 를 믿지 않는다 · 경로가 광고 표기 정책을 정하므로 화면이 'email' 을 보내 표기를 끄지 못하게)
    const result = await createRequestCore(auth, { ...(req.body || {}), source: 'screen' });
    if (!result.ok) {
      return res.status(result.status).json({ success: false, error: result.error, ...(result.code ? { code: result.code } : {}) });
    }
    // ★ 2026-11-06 C109 D1 — notice = 보낼 수 없는 글자를 빼거나 바꾼 알림 줄(접수 성공 자리가 보인다)
    return res.status(201).json({ success: true, request: toPublic(withCallbackKinds(result.request, result.callbackKinds)), notice: result.notice });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 접수 실패:', err);
    return res.status(500).json({ success: false, error: '접수하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
});

// ════════════════════════════════════════════════════════════
// 요청서 원스텝 접수 (★2026-08-25(3) · Harold "요청서 규격화 + 원스텝")
//   ★2026-08-26(2) 통일 양식 = 파일 하나(내용 + 고객리스트 시트)를 서버가 파싱·검증·집계한다.
//   명단 파일을 따로 올리는 옛 방식도 API 계약으로는 계속 받는다(list 필드 = 선택).
//   브라우저에는 상위 50건 샘플과 집계만 내려간다(전 행 전송이 화면 접수가 느린 진짜 원인).
//   확정도 같은 파일을 다시 받아 같은 분석을 거친다(서버에 중간 상태를 두지 않는다 — 무상태).
//   ⛔ 회신번호 열 방식 = 회신번호별로 접수를 나눈다. 대행발송이 타는 적재 배관(주소록 슬롯 5칸)은
//     수신자별 회신번호를 나르지 못한다(agency-send-worker 적재부 주석 소유). 나뉜 각 건은
//     기존 파이프라인(검사·담당자 문자·승인)을 각각 그대로 탄다 — 확인 화면이 그 사실을 안내한다.
// ════════════════════════════════════════════════════════════
/**
 * 요청서 업로드 한 파일 상한.
 * ★2026-09-12 15MB → **50MB**(Harold 지시). 명단 행수로 막지 않기로 했으므로 여기가 화면 접수의 실질 상한이고,
 *   이메일 입구의 첨부 상한과 같은 값이어야 한다(같은 요청서 파일을 두 입구가 받는다 · 비대칭이면
 *   "메일로는 되는데 화면에서는 안 되는" 파일이 생긴다). 실측 = 6열 100만 행 명단이 37.4MB.
 */
const ONE_STEP_FILE_LIMIT = 50 * 1024 * 1024;
const oneStepMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: ONE_STEP_FILE_LIMIT, files: 2 },
}).fields([{ name: 'form', maxCount: 1 }, { name: 'list', maxCount: 1 }]);

/** 자격을 **파일을 받기 전에** 확인한다(★Codex 적대 1R — 무자격 계정이 메모리부터 점유하면 안 된다) */
async function requireAgencySendMw(req: Request, res: Response, next: () => void): Promise<void> {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  (req as any).agencyAuth = auth;
  next();
}

/** multer 오류는 핸들러 밖에서 터진다 — JSON 계약으로 바꿔 준다(HTML 스택이 화면에 뜨지 않게) */
function oneStepUpload(req: Request, res: Response, next: () => void): void {
  oneStepMulter(req as any, res as any, (err: any) => {
    if (err) {
      const tooBig = err?.code === 'LIMIT_FILE_SIZE';
      res.status(tooBig ? 413 : 400).json({
        success: false,
        code: tooBig ? 'FILE_TOO_LARGE' : 'UPLOAD_INVALID',
        error: tooBig
          ? `파일이 너무 큽니다. 한 파일 ${Math.round(ONE_STEP_FILE_LIMIT / 1024 / 1024)}MB까지 올릴 수 있습니다.`
          : '파일 업로드 형식이 올바르지 않습니다.',
      });
      return;
    }
    next();
  });
}


function oneStepFiles(req: Request): { formBuf: Buffer | null; listBuf: Buffer | null; listName: string | null } {
  const files = (req as any).files || {};
  const formBuf = files.form?.[0]?.buffer || null;
  const listBuf = files.list?.[0]?.buffer || null;
  // multer는 latin1로 줄 때가 있어 원래 한글 파일명으로 되돌린다(업로드 라우트와 같은 관행)
  // ★2026-08-26(2) 통일 양식(한 파일)이면 명단 파일이 없다 — 목록에 보일 파일명은 요청서 파일명이다
  const rawName = files.list?.[0]?.originalname || files.form?.[0]?.originalname || null;
  let listName: string | null = null;
  if (rawName) {
    try { listName = Buffer.from(rawName, 'latin1').toString('utf8'); } catch { listName = rawName; }
  }
  return { formBuf, listBuf, listName };
}

/** 화면에 내려보낼 분석 결과(수신자 전 행은 절대 안 내려간다) */
function toAnalysisView(a: OneStepAnalysis, optOutNotice: string[] = []) {
  return {
    subject: a.subject, content: a.content, isAd: a.isAd, requestedAt: a.requestedAtIso,
    // ★0826(6) 촉박한 요청의 자동 조정 예고 — 확인 화면이 접수 전에 알린다(조용한 조정 금지)
    timeShifted: !!a.timeShifted, shiftedAt: a.shiftedAtIso || null,
    managerPhones: a.managerPhones, callback: a.callback, headers: a.headers, phoneColumn: a.phoneColumn,
    varsMatched: a.varsMatched, counts: a.counts,
    groups: a.groups.map((g) => ({ callback: g.callback, count: g.count, registered: g.registered })),
    sample: a.sample, sampleRows: a.sampleRows, messageType: a.messageType, fileName: a.fileName, errors: a.errors,
    // ★ 2026-11-06 C109 D1 — 보낼 수 없는 글자를 빼거나 바꾼 알림(확인 화면 · 문안 · 명단은 이미 정리된 값)
    charNotice: agencyCharNotice(a.charNotes),
    // ★ 2026-11-13 C130 — 「무료」 없는 수신거부 줄 겹침 안내(확인 창 · 접수 전 · 설계서 §2 A1)
    optOutNotice,
    // ★ 2026-11-25 빈 자리 · 채우기 위치 기준 글 · 알림 · 한 파일 여러 건(설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md §4 · §6-3)
    baseContent: a.baseContent, blanks: a.blanks, intakeNotes: a.intakeNotes, pairs: a.pairs, pairIndex: a.pairIndex, fillError: a.fillError,
  };
}

// 미리보기 — 파싱·검증·집계 결과만 돌려준다(접수 없음)
agencyHandlers.eligible = requireAgencySendMw;
agencyHandlers.upload = oneStepUpload;
router.post('/one-step/preview', requireAgencySendMw, oneStepUpload, agencyHandlers.oneStepPreview = async (req: Request, res: Response) => {
  const auth = (req as any).agencyAuth as { companyId: string; userId: string };
  try {
    const { formBuf, listBuf, listName } = oneStepFiles(req);
    const analysis = await analyzeOneStep(auth, formBuf, listBuf, listName, parseOneStepOverrides(req.body?.overrides), true);
    // ★ 2026-11-13 C132 — 원스텝으로 접수될 행의 정책(one_step = 표기 있음)으로 판정(정책 한 곳 · agencyAdTextForSource)
    const optOutNotice = agencyAdTextApplies({ isAd: analysis.isAd, adText: agencyAdTextForSource('one_step') })
      ? agencyOptOutNotice({ content: analysis.content, isAd: true, messageType: analysis.messageType, opt080: await loadAgencyOpt080(auth.userId, auth.companyId), how: 'upload' })
      : [];
    return res.json({ success: true, analysis: toAnalysisView(analysis, optOutNotice) });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 원스텝 미리보기 실패:', err);
    return res.status(500).json({ success: false, error: '파일을 분석하지 못했습니다. 양식 그대로인지 확인해 주세요.' });
  }
});

// 확정 — 같은 파일을 다시 받아 같은 분석을 거치고, 접수 **하나**를 만든다(★2026-09-12 · 종전에는 회신번호 그룹마다 만들었다)
router.post('/one-step', requireAgencySendMw, oneStepUpload, agencyHandlers.oneStep = async (req: Request, res: Response) => {
  const auth = (req as any).agencyAuth as { companyId: string; userId: string };
  try {
    const { formBuf, listBuf, listName } = oneStepFiles(req);
    const overrides = parseOneStepOverrides(req.body?.overrides);
    // ⛔ 확정은 확인 화면 스냅샷 **전체**가 필수다(★2R strict) — 빠진 필드가 요청서 원값으로
    //   조용히 복귀하면 사용자가 본 것과 다른 값으로 접수된다. 폼 폴백은 미리보기 초회에만 허용한다.
    const strictMissing: string[] = [];
    if (!Object.prototype.hasOwnProperty.call(overrides, 'requestedAt')) strictMissing.push('보낼 시각');
    if (!Array.isArray(overrides.managerPhones)) strictMissing.push('담당자 번호');
    if (!overrides.callback || !['fixed', 'column'].includes(String(overrides.callback.mode))) strictMissing.push('회신번호');
    if (!overrides.phoneColumn) strictMissing.push('수신자 열');
    if (!Array.isArray(overrides.mmsImagePaths)) strictMissing.push('이미지 목록');
    if (strictMissing.length > 0) {
      return res.status(400).json({
        success: false, code: 'CONFIRM_REQUIRED',
        error: `확인 화면을 거쳐 접수해 주세요. 빠진 항목: ${strictMissing.join(', ')}`,
      });
    }
    // ⛔ 확정은 AI 추천 없이 분석한다(aiSuggest=false) — varMapping이 빠져도 재추론이 아니라
    //   같은 이름 규칙만 돈다. 문안에 항목이 있는데 varMapping이 없으면 확인 화면이 옛 버전이다
    //   (★Codex 1R: 항목 0개인 옛 번들 접수까지 막지 않되, 항목이 있으면 새 화면을 거치게 한다).
    const analysis = await analyzeOneStep(auth, formBuf, listBuf, listName, overrides, false);
    if (analysis.varsMatched.length > 0 && overrides.varMapping === undefined) {
      return res.status(400).json({
        success: false, code: 'CONFIRM_REQUIRED',
        error: '접수 화면이 예전 버전입니다. 화면을 새로고침(Ctrl+F5)한 뒤 확인 화면을 다시 거쳐 접수해 주세요.',
      });
    }
    if (analysis.errors.length > 0) {
      return res.status(400).json({ success: false, error: analysis.errors[0].error, errors: analysis.errors, code: 'FORM_INVALID' });
    }

    // ⛔ 전 그룹을 **한 트랜잭션**으로 만든다(★Codex 적대 1R high) — 중간 실패 시 전부 되돌아가
    //   "일부만 접수된 상태"가 아예 생기지 않는다. 재시도해도 중복이 없다(전부 취소됐으니까).
    //   남는 잔여 위험 = 성공 응답이 유실된 뒤 통째로 다시 제출하는 경우이며, 이는 화면 접수의
    //   재클릭과 같은 부류다(§17에 수용 위험으로 기록).
    const created: any[] = [];
    const createdKinds: AgencyCallbackKinds[] = [];
    const createdNotice: string[] = [];   // ★ 2026-11-06 C109
    // 트랜잭션을 열기 **전에** 검증 재료를 같은 함수로 조회해 둔다(★2R — 연결을 쥔 채 풀을 다시 기다리지 않는다)
    const pre = {
      registeredSet: await getRegisteredCallbackSet(auth.companyId, auth.userId),
      window: await loadSendWindow(auth.companyId, analysis.isAd),
      // ★ 2026-09-26 R1-08 — 분석이 잰 SMS 최장 바이트(코어가 트랜잭션 안에서 다시 조회하지 않게)
      maxSmsBytes: analysis.maxSmsBytes,
      // ★ 2026-11-13 C130 — 수신거부 줄 겹침 안내의 080(트랜잭션 밖 · 코어 notice 가 접수 성공 알림에 싣는다)
      opt080: analysis.isAd ? await loadAgencyOpt080(auth.userId, auth.companyId) : '',
    };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // ★2026-09-12 접수는 **하나**다(2026-09-11 접수 `cmtwbtpby00atjnlu0rh5c9jc`).
      //   종전에는 회신번호 종류마다 접수를 만들어, 16종이면 스팸 검사·담당자 문자·승인이 16번이었다.
      //   고객별 회신번호는 수신자 행이 들고 가고, 적재가 그것을 그대로 발송 배관에 실어 보낸다.
      const result = await createRequestCore(auth, {
        messageType: analysis.messageType,
        subject: analysis.subject || undefined,
        content: analysis.content,
        isAd: analysis.isAd,
        callbackNumber: analysis.primaryCallback,
        managerPhones: analysis.managerPhones,
        requestedAt: analysis.requestedAtIso,
        mmsImagePaths: Array.isArray(overrides.mmsImagePaths) ? overrides.mmsImagePaths : [],
        // ★2026-09-10 원본 파일명(표시 전용) — 확인 화면이 업로드 응답의 이름을 함께 보낸다
        mmsImageNames: Array.isArray(overrides.mmsImageNames) ? overrides.mmsImageNames : [],
        fileName: analysis.fileName,
        phoneColumn: analysis.phoneColumn || '전화번호',
        varMapping: Object.fromEntries(analysis.varsMatched.filter((v) => v.column).map((v) => [v.name, v.column!])),
        recipients: analysis.allRecipients,
        source: 'one_step',
      }, client, { ...pre, charNotes: analysis.charNotes });   // ★ 2026-11-06 C109 — 분석 단계 정리 알림(서버 값 · 코어가 같은 트랜잭션에서 이력으로)
      if (!result.ok) {
        await client.query('ROLLBACK');
        return res.status(result.status).json({
          success: false,
          error: result.error,
          ...(result.code ? { code: result.code } : {}),
        });
      }
      created.push(result.request);
      createdKinds.push(result.callbackKinds);
      // ★ 2026-11-25 서버가 스스로 한 일(괄호 변수 · 매장번호 열) + 코어 알림(빈 자리 · 점점 · 빈 값 · 글자 · 수신거부)
      createdNotice.push(...analysis.autoNotes, ...result.notice);
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }
    // 이력은 커밋 뒤에 적는다(커밋 전 별도 연결로 적으면 아직 없는 행을 가리킨다)
    // ★0826(6) 같은 자리에서 1차 검사를 즉시 깨운다 — 원스텝은 외부 트랜잭션이라 코어가 못 한다(코어 주석)
    for (const [i, r] of created.entries()) {
      // ★2026-09-13(3) 회신번호 종류 스냅숏(코어 주석 · 목록·상세·승인 화면 표시 재료)
      await logEvent(r.id, 'received', { recipientCount: r.recipient_count, messageType: r.message_type, via: 'one-step', ...createdKinds[i] });
      kickFirstTest(r.id);
    }
    console.log(`[agency-send] 원스텝 접수 company=${auth.companyId} ${created.length}건(회신번호 ${analysis.groups.length}종 · 인원 ${analysis.counts.valid})`);
    return res.status(201).json({ success: true, requests: created.map((r, i) => toPublic(withCallbackKinds(r, createdKinds[i]))), notice: createdNotice });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 원스텝 접수 실패:', err);
    return res.status(500).json({ success: false, error: '접수하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send/mms-image — 화면 접수 이미지 업로드 (★2026-09-10 자동 맞춤 · 임은지 접수 cmttqx2gy0c8sjnotlvs441r1)
//   공용 업로드(/api/mms-images/upload)는 JPG·300KB가 아니면 막는다. 대행발송은 규격 밖 사진을 서버가
//   맞춰 받는다(메일 접수와 같은 `fitMmsImage`). 응답 모양은 공용 업로드와 같다 — 화면 훅·모달이 그대로 쓴다.
//   ⛔ 자격 확인은 파일을 받기 전이다(requireAgencySendMw · 무자격 계정이 메모리부터 점유하지 않게).
//   ⛔ 저장 경로·파일명 규약은 saveMmsImageBuffer 하나다(발송은 이 절대경로를 그대로 읽는다 · 배관 무변경).
// ════════════════════════════════════════════════════════════
const mmsImageMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MMS_FIT_MAX_UPLOAD_BYTES, files: 1 },
}).single('images');

function mmsImageUpload(req: Request, res: Response, next: () => void): void {
  mmsImageMulter(req as any, res as any, (err: any) => {
    if (err) {
      const tooBig = err?.code === 'LIMIT_FILE_SIZE';
      console.warn(`[agency-send] 이미지 업로드 거절 company=${(req as any).agencyAuth?.companyId} code=${err?.code || err?.message}`);
      res.status(tooBig ? 413 : 400).json({
        success: false,
        code: tooBig ? 'FILE_TOO_LARGE' : 'UPLOAD_INVALID',
        error: tooBig
          ? `사진이 너무 큽니다. 한 장 ${MMS_FIT_MAX_UPLOAD_BYTES / (1024 * 1024)}MB까지 올릴 수 있습니다.`
          : '이미지는 한 번에 한 장씩 올려 주세요.',
      });
      return;
    }
    next();
  });
}

router.post('/mms-image', requireAgencySendMw, mmsImageUpload, async (req: Request, res: Response) => {
  const auth = (req as any).agencyAuth as { companyId: string; userId: string };
  const file = (req as any).file as { buffer?: Buffer; originalname?: string } | undefined;
  if (!file?.buffer?.length) {
    return res.status(400).json({ success: false, error: '이미지 파일을 선택해 주세요.' });
  }
  const originalName = restoreUploadFileName(file.originalname) || '이미지';
  try {
    const fit = await fitMmsImage(file.buffer);
    if (!fit.ok) {
      console.warn(`[agency-send] 이미지 맞춤 실패 company=${auth.companyId} reason=${fit.reason} bytes=${file.buffer.length}`);
      return res.status(400).json({ success: false, code: 'MMS_IMAGE_UNFIT', error: describeMmsFitFailure(originalName, fit.reason) });
    }
    const saved = saveMmsImageBuffer(auth.companyId, fit.buffer);
    console.log(`[agency-send] 이미지 업로드 company=${auth.companyId} ${fit.converted ? `맞춤 ${fit.fromBytes}B → ${fit.toBytes}B` : `원본 ${fit.toBytes}B`}`);
    return res.json({
      success: true,
      images: [{
        serverPath: saved.serverPath,
        url: `/api/mms-images/${auth.companyId}/${saved.filename}`,
        filename: saved.filename,
        originalName,
        size: fit.toBytes,
        converted: fit.converted,
        // 조용히 바꾸지 않는다 — 바꿨으면 화면이 이 문장을 띄운다
        notice: fit.converted ? `규격에 맞게 바꿨습니다: ${describeMmsFitNote(originalName, fit.fromBytes, fit.toBytes)}` : null,
      }],
    });
  } catch (err: any) {
    console.error('[agency-send] 이미지 업로드 실패:', err);
    return res.status(500).json({ success: false, error: '이미지를 올리지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send/spell-check — 접수 화면 사전 맞춤법 검사 (★2026-09-25 · 설계 §3-8)
//   저장 0 · 크레딧 0 · 같은 판정(워커 A와 한 벌). 접수 전에 고치면 재검사·재테스트 왕복이 0이다.
// ════════════════════════════════════════════════════════════
router.post('/spell-check', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  const content = String(req.body?.content ?? '');
  if (!content.trim()) return res.status(400).json({ success: false, error: '검사할 문안을 먼저 적어 주세요.' });
  if (content.length > MAX_CONTENT) return res.status(400).json({ success: false, error: `문안은 ${MAX_CONTENT}자까지 넣을 수 있습니다.` });
  if (!takeSpellMinuteSlot(`${auth.companyId}:${auth.userId}`)) {
    return res.status(429).json({ success: false, code: 'SPELL_RATE_LIMITED', error: '잠시 뒤 다시 눌러 주세요.' });
  }
  const messageType = ['SMS', 'LMS', 'MMS'].includes(String(req.body?.messageType)) ? String(req.body.messageType) : 'LMS';
  const r = await checkAgencySpelling({ companyId: auth.companyId, userId: auth.userId, content, messageType });
  return res.json({ success: true, issues: r.issues, failed: r.failed });
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send/blank-check — 화면 접수의 채우지 않은 자리 판정 (★ 2026-11-25 · 설계서 docs/2026-11-25-agency-intake-slip-multisheet-design.md §4-4)
//   판정 = 접수 코어 · 승인 확인과 같은 CT 한 벌(화면 미러 0). 저장 0 · 크레딧 0 · AI 0.
//   화면은 문안 · 명단 열 이름 · 행 일부(최대 200행 · 후보 열 고르기 재료)만 보낸다. 점 세기 전체 수는 화면이 가진 행으로 다시 센다.
// ════════════════════════════════════════════════════════════
router.post('/blank-check', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  const content = String(req.body?.content ?? '');
  if (content.length > MAX_CONTENT) return res.status(400).json({ success: false, error: `문안은 ${MAX_CONTENT}자까지 넣을 수 있습니다.` });
  const headers = Array.isArray(req.body?.headers) ? req.body.headers.filter((h: unknown) => typeof h === 'string').slice(0, 100) : [];
  const rows = Array.isArray(req.body?.rows)
    ? req.body.rows.slice(0, 200).filter((r: unknown) => r && typeof r === 'object' && !Array.isArray(r))
    : [];
  const blanks = findAgencyBlanks(content).map((b) => ({ ...b, label: blankLabel(b), candidates: matchBlankColumns(b, headers, rows) }));
  return res.json({ success: true, blanks });
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send/sms-bytes — 접수 화면 SMS/LMS 판정 (★2026-09-26 한줄로 V2 R1-08 · Codex 8차 1R high)
//   화면이 자체 추정으로 LMS를 강제하지 않게, 실제 발송·미리보기·접수 코어와 **같은 조립 CT**로 잰 값을 돌려준다.
//   화면은 명단 전체가 아니라 가중 점수 상위 후보(실제 수신자 조합 그대로 · 최대 20명)만 보낸다. 저장 0 · 크레딧 0.
// ════════════════════════════════════════════════════════════
router.post('/sms-bytes', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  // 측정 입력 = 접수 입력(접수 코어는 문안 앞뒤 공백을 지우고 잰다 · Codex 8차 2R)
  const content = String(req.body?.content ?? '').trim();
  if (content.length > MAX_CONTENT) return res.status(400).json({ success: false, error: `문안은 ${MAX_CONTENT}자까지 넣을 수 있습니다.` });
  const candidates = (Array.isArray(req.body?.candidates) ? req.body.candidates : [])
    .slice(0, AGENCY_SMS_BYTES_MAX_CANDIDATES)
    .map((c: any) => ({ vars: c && typeof c.vars === 'object' && !Array.isArray(c.vars) ? c.vars : {} }));
  const maxBytes = await measureAgencyMaxSmsBytes({
    // ★ 2026-11-13 C132 — 화면 접수 = 종전 표기(null = 붙임 · 이메일 정책은 메일 입구만)
    companyId: auth.companyId, userId: auth.userId, content, isAd: !!req.body?.isAd, adText: null, recipients: candidates,
  });
  return res.json({ success: true, maxBytes, limit: SMS_MAX_BYTES });
});

// ════════════════════════════════════════════════════════════
// GET /api/agency-send/:id — 상세(검사 이력 포함)
// ════════════════════════════════════════════════════════════
router.get('/:id', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    const r = await query(
      `SELECT a.*, u.name AS created_by_name, u.login_id AS created_by_login
         FROM agency_send_requests a
         LEFT JOIN users u ON u.id = a.created_by
        WHERE a.id = $1::uuid AND a.company_id = $2::uuid AND ($3::uuid IS NULL OR a.created_by = $3::uuid)`,
      [req.params.id, auth.companyId, ownerParam(auth)],
    );
    if (r.rows.length === 0) return res.status(404).json({ success: false, error: '접수를 찾을 수 없습니다.' });
    if (!auth.seesAll) { delete r.rows[0].created_by_name; delete r.rows[0].created_by_login; }

    const events = await query(
      `SELECT kind, payload, created_at FROM agency_send_events WHERE request_id = $1::uuid ORDER BY created_at DESC LIMIT 50`,
      [req.params.id],
    );
    // ★ 2026-11-13 C130 — 지금 문안의 수신거부 줄 겹침 안내(승인 전 문안 확인 자리 · 사라지지 않는 상자 · 설계서 §2 A5)
    const row0 = r.rows[0];
    const optOutNotice = agencyAdTextApplies({ isAd: row0.is_ad, adText: row0.ad_text })   // ★ C132 이메일 접수 = 표기 없음 = 안내 0
      ? agencyOptOutNotice({ content: row0.current_content, isAd: true, messageType: row0.message_type, opt080: await loadAgencyOpt080(row0.created_by, row0.company_id), how: 'edit' })
      : [];
    // ★ 2026-11-25 문안 항목 값이 빈 수신자 수(읽을 때 셈 · 실패 = 줄 안 그림 · 설계서 §5-3)
    const emptyVarRows = await loadAgencyEmptyVarRows(row0).catch(() => []);
    return res.json({ success: true, request: { ...(await toPublicWithKinds(row0, req, auth)), emptyVarRows }, events: events.rows, optOutNotice });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 상세 조회 실패:', err);
    return res.status(500).json({ success: false, error: '접수를 불러오지 못했습니다.' });
  }
});

// ════════════════════════════════════════════════════════════
// GET /api/agency-send/:id/recipients — 재접수용 수신자 목록 (★2026-08-25 · 읽기 전용)
//   "같은 내용으로 다시 접수"가 이 목록을 받아 **기존 접수 API(POST /)를 그대로** 다시 탄다.
//   ⛔ 서버 쪽 복제(clone) 쓰기 경로를 만들지 않는다 — 검증·트랜잭션·적재 대조가 전부 접수 한 곳에 있어야 한다.
// ════════════════════════════════════════════════════════════
router.get('/:id/recipients', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    const own = await query(
      `SELECT id FROM agency_send_requests
        WHERE id = $1::uuid AND company_id = $2::uuid AND ($3::uuid IS NULL OR created_by = $3::uuid)`,
      [req.params.id, auth.companyId, ownerParam(auth)],
    );
    if (own.rows.length === 0) return res.status(404).json({ success: false, error: '접수를 찾을 수 없습니다.' });
    // ★2026-09-13 고객별 회신번호도 싣는다(Codex 적대 high). 한 접수에 여러 번호가 섞이므로 빼면
    //   재접수가 대표 번호 하나로 나간다. 컬럼이 있을 때만 싣는다(DDL 후행 안전 · 판정은 접수 코어와 같은 한 벌).
    const hasCallback = await hasAgencyColumn(pool, 'callback', 'agency_send_recipients');
    const r = await query(
      `SELECT phone, vars${hasCallback ? ', callback' : ''} FROM agency_send_recipients WHERE request_id = $1::uuid ORDER BY row_no`,
      [req.params.id],
    );
    return res.json({ success: true, recipients: r.rows });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 수신자 조회 실패:', err);
    return res.status(500).json({ success: false, error: '수신자 목록을 불러오지 못했습니다.' });
  }
});

// ════════════════════════════════════════════════════════════
// GET /api/agency-send/:id/preview — 치환 미리보기 (★2026-08-28 서수란 접수 cmtcle8gn04bnjnot641p0fvq)
//   발송 2시간 이상 남은 건은 큐 적재(T-2h)까지 예약내역에 없어 머지 내용을 검토할 수 없었다.
//   파이프라인은 그대로 두고(불변 1·2) 상위 표본에 실물 조립(buildRenderedSamples)을 돌려 보여 준다.
//   ⛔ 조립 = 스팸 검사·테스트 문자·본 발송과 같은 CT 한 벌(prepareSendMessage). 화면 재구현 금지.
// ════════════════════════════════════════════════════════════
router.get('/:id/preview', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    const r = await query(
      `SELECT * FROM agency_send_requests
        WHERE id = $1::uuid AND company_id = $2::uuid AND ($3::uuid IS NULL OR created_by = $3::uuid)`,
      [req.params.id, auth.companyId, ownerParam(auth)],
    );
    if (r.rows.length === 0) return res.status(404).json({ success: false, error: '접수를 찾을 수 없습니다.' });
    const row = r.rows[0];
    const samples = await buildRenderedSamples(row, AGENCY_PREVIEW_LIMIT);
    return res.json({ success: true, samples, shown: samples.length, total: row.recipient_count });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 미리보기 조회 실패:', err);
    return res.status(500).json({ success: false, error: '미리보기를 불러오지 못했습니다.' });
  }
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send/:id/sms-bytes — 문안 고치기 칸의 SMS 길이(★ 2026-11-17 C142 · 남지현 접수 「바이트 수도 함께 표시」)
//   저장 판정(editAgencyContentTx)과 같은 측정 = 그 접수 명단 전원을 실제 발송과 같은 조립으로 · 저장 0 · 크레딧 0 · SMS 접수만.
// ════════════════════════════════════════════════════════════
router.post('/:id/sms-bytes', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    const content = String(req.body?.content ?? '').trim();   // 저장 코어와 같은 입력(앞뒤 공백을 지우고 잰다)
    if (content.length > MAX_CONTENT) return res.status(400).json({ success: false, error: `문안은 ${MAX_CONTENT}자까지 넣을 수 있습니다.` });
    const r = await query(
      `SELECT * FROM agency_send_requests
        WHERE id = $1::uuid AND company_id = $2::uuid AND ($3::uuid IS NULL OR created_by = $3::uuid)`,
      [req.params.id, auth.companyId, ownerParam(auth)],
    );
    if (r.rows.length === 0) return res.status(404).json({ success: false, error: '접수를 찾을 수 없습니다.' });
    const row = r.rows[0];
    if (String(row.message_type || '').toUpperCase() !== 'SMS') return res.json({ success: true, sms: false, maxBytes: null, limit: SMS_MAX_BYTES, over: false, message: null });
    const maxBytes = content ? await measureAgencyRequestSmsBytes(row, content) : 0;
    const over = maxBytes > SMS_MAX_BYTES;
    return res.json({ success: true, sms: true, maxBytes, limit: SMS_MAX_BYTES, over, message: over ? agencySmsBytesOverText(maxBytes) : null });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] SMS 길이 측정 실패:', err);
    return res.status(500).json({ success: false, error: 'SMS 길이를 재지 못했습니다.' });
  }
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send/:id/approve — 승인(발송을 결정하는 유일한 손)
// ════════════════════════════════════════════════════════════
router.post('/:id/approve', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    // ★2026-08-26(2) 격리 — 일반 사용자는 본인 접수만 승인할 수 있다. 승인 CT는 담당자 링크(무인증
    //   토큰) 경로와 공유라 계정 축을 모른다. 소유자는 바뀌지 않는 값이라 사전 확인으로 충분하다.
    if (!auth.seesAll) {
      const own = await query(
        `SELECT 1 FROM agency_send_requests WHERE id = $1::uuid AND company_id = $2::uuid AND created_by = $3::uuid`,
        [req.params.id, auth.companyId, auth.userId],
      );
      if (own.rows.length === 0) return res.status(404).json({ success: false, error: '접수를 찾을 수 없습니다.' });
    }
    // ⛔ 승인의 기준은 **행 수정 번호**다(★2026-08-23 Codex 2R high). 문안 버전만 보면
    //   시각만 바뀐 건은 상태도 버전도 그대로라, 담당자가 **못 본 시각**으로 옛 승인이 통과한다.
    // ★2026-08-25 판정·전이·이력·워커 기동은 승인 효과 CT 하나가 소유한다(utils/agency-send-approve.ts).
    //   입구가 둘이어도(이 로그인 경로 · 담당자 링크 경로) 같은 함수를 지난다.
    // ★2026-10-16 승인 = 발송 결정이라 발신 인증(3.5)을 승인 CT 가 건다(막히면 403 · 직접발송과 같은 몸통 · 화면 인증 창)
    const outcome = await approveAgencyRequestTx({
      requestId: req.params.id,
      revision: Number(req.body?.revision),
      companyId: auth.companyId,
      approvedBy: auth.userId,
      via: 'screen',
      req: { ip: req.ip, headers: req.headers },
      // ★ 2026-11-25 「채우지 않은 자리 그대로 승인」 확인(설계서 §5)
      blankAck: req.body?.blankAck === true,
      // ★ 2026-12-16 C191 겹침 확인값 · 범위(관리자 = 회사 전체) · 앞 접수 취소의 취소자 종류
      ownerUserId: ownerParam(auth), userType: req.user?.userType, overlapAck: req.body?.overlapAck,
    });
    if (!outcome.ok) {
      if (outcome.senderAuth) return res.status(403).json(senderAuthRejection(outcome.senderAuth));
      return res.status(outcome.status).json({ success: false, error: outcome.error, ...(outcome.code ? { code: outcome.code } : {}) });
    }
    return res.json({ success: true, request: await toPublicWithKinds(outcome.row, req, auth) });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 승인 실패:', err);
    return res.status(500).json({ success: false, error: '승인하지 못했습니다.' });
  }
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send/:id/content — 문안 수정(수정하면 승인은 무효, 처음부터 다시 검사)
// ════════════════════════════════════════════════════════════
router.post('/:id/content', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    // ★2026-10-18 축 1 — 본문은 CT(utils/agency-send-change.ts · 원본 복사 이동 · 담당자 링크 맞춤법 적용과 같은 함수) · 응답 계약 그대로
    const out = await editAgencyContentTx({
      requestId: req.params.id, companyId: auth.companyId, ownerUserId: ownerParam(auth), revision: req.body?.revision,
      // ★ 2026-11-20 C148 T2(구현 Codex 1R) — [고치기]로 넣은 제안 id(서버가 다시 적용해 같을 때만 맞춤법 다시 검사 0)
      change: {
        kind: 'text', content: String(req.body?.content || ''), subject: req.body?.subject ?? null,
        spellIssueIds: Array.isArray(req.body?.spellIssueIds) ? req.body.spellIssueIds.map(String).slice(0, 50) : undefined,
      },
      via: 'screen',
    });
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error, ...(out.code ? { code: out.code } : {}) });
    // ★ 2026-11-06 C109 글자 정리 알림 · ★ 2026-11-13 C130 저장한 문안의 수신거부 줄 안내(화면 상자 · 저장 문안과 같은 응답)
    return res.json({ success: true, request: await toPublicWithKinds(out.row, req, auth), notice: out.notice || [], optOutNotice: out.optOutNotice || [] });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 문안 수정 실패:', err);
    return res.status(500).json({ success: false, error: '문안을 고치지 못했습니다.' });
  }
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send/:id/spam-override — 통신사 스팸 막힘 「그대로 보내기」(★ 2026-11-24 · 설계서 docs/2026-11-24-agency-spam-override-design.md)
//   승인 대기로 돌리고 테스트 문자 · 승인 요청을 다시 보낸다(승인 없는 발송 0 그대로 · 일반 사용자는 본인 접수만)
// ════════════════════════════════════════════════════════════
router.post('/:id/spam-override', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    // ★ 2026-11-27 C167-C(R113) — 이 요청 = 「{처음 접수한 문안} 그대로 승인」(글 교체 + 승인 한 트랜잭션) · 새 화면만 approve: true 를 보낸다.
    //   없으면 = 배포 때 열려 있던 옛 화면의 두 단계 요청(옛 약속 = 테스트 문자 뒤 따로 승인) → 상태 변경 0 · 새로 고침 안내(Codex 설계 2R #1)
    if (req.body?.approve !== true) {
      return res.status(409).json({ success: false, error: '화면을 새로 고친 뒤 다시 골라 주세요.', code: 'REFRESH_REQUIRED' });
    }
    const out = await overrideSpamBlockTx({
      requestId: req.params.id, companyId: auth.companyId, revision: req.body?.revision, blankAck: req.body?.blankAck === true,
      overlapAck: req.body?.overlapAck, userType: req.user?.userType,   // ★ 2026-12-16 C191
      actor: { via: 'screen', userId: auth.userId, ownerUserId: ownerParam(auth) },
      req: { ip: req.ip, headers: req.headers },
    });
    if (!out.ok) {
      // 발신 인증(3.5) = 승인과 같은 몸통(화면 인증 창 · 통과하면 이 요청을 다시 보낸다)
      if ('senderAuth' in out) return res.status(403).json(senderAuthRejection(out.senderAuth));
      return res.status(out.status).json({ success: false, error: out.error, ...(out.code ? { code: out.code } : {}) });
    }
    return res.json({ success: true, request: await toPublicWithKinds(out.row, req, auth) });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 그대로 보내기 실패:', err);
    return res.status(500).json({ success: false, error: '그대로 보내기를 처리하지 못했습니다.' });
  }
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send/:id/reschedule — 시각 변경(만료·재승인에서 새 시각을 받는다)
// ════════════════════════════════════════════════════════════
router.post('/:id/reschedule', async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    // ★2026-10-18 축 1 · 4 — 본문은 CT(같은 함수를 담당자 링크가 지난다) · 승인 대기로 돌아가면 승인 요청 문자를 다시 보낸다
    const out = await rescheduleAgencyRequestTx({
      requestId: req.params.id, companyId: auth.companyId, ownerUserId: ownerParam(auth),
      revision: req.body?.revision, requestedAt: req.body?.requestedAt, via: 'screen',
    });
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error, ...(out.code ? { code: out.code } : {}) });
    if (out.backTo === 'awaiting_approval') void sendAgencyApprovalRequest(String(out.row.id));
    // ★0826(6) 시각 변경도 촉박하면 자동 조정된다 — 응답에 사실을 실어 화면이 그 자리에서 알린다
    return res.json({
      success: true,
      request: await toPublicWithKinds(out.row, req, auth),
      ...(out.timeShifted ? { timeShifted: true } : {}),
    });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 시각 변경 실패:', err);
    return res.status(500).json({ success: false, error: '시각을 고치지 못했습니다.' });
  }
});

// ════════════════════════════════════════════════════════════
// POST /api/agency-send/:id/cancel — 취소
// ════════════════════════════════════════════════════════════
router.post('/:id/cancel', agencyHandlers.cancel = async (req: Request, res: Response) => {
  const auth = await requireAgencySend(req, res);
  if (!auth) return;
  try {
    // ★2026-08-26(3) 취소 효과는 CT 하나가 소유한다(utils/agency-send-cancel.ts) — 입구가 둘이어도
    //   (이 로그인 경로 · 슈퍼관리자 운영 취소) 같은 함수를 지난다(승인 CT와 같은 패턴).
    const result = await cancelAgencyRequestTx({
      requestId: req.params.id,
      companyId: auth.companyId,
      reason: String(req.body?.reason || '담당자 취소'),
      ownerUserId: ownerParam(auth),
      cancelledBy: auth.userId,
      cancelledByType: req.user?.userType,
      // ★2026-10-18 축 1 — 화면이 본 행 수정 번호(어긋나면 409 STATE_CHANGED · 옛 화면 = 생략 = 종전 그대로)
      revision: req.body?.revision === undefined || req.body?.revision === null ? null : Number(req.body.revision),
    });
    if (!result.ok) {
      return res.status(result.status).json({
        success: false, error: result.error,
        ...(result.code ? { code: result.code } : {}),
        ...(result.tooLate ? { tooLate: true } : {}),
      });
    }
    if (result.pending) {
      // 화면에는 현재 상태(`cancelling` = "취소 중")를 그대로 준다. 워커가 마무리하면 상태가 따라온다.
      return res.status(202).json({ success: true, pending: true, code: 'CANCEL_IN_PROGRESS', request: await toPublicWithKinds(result.row, req, auth) });
    }
    return res.json({ success: true, request: await toPublicWithKinds(result.row, req, auth) });
  } catch (err: any) {
    if (isMissingRelation(err)) return migrationPending(res);
    console.error('[agency-send] 취소 실패:', err);
    return res.status(500).json({ success: false, error: '취소하지 못했습니다.' });
  }
});

export default router;
