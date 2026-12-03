import { uploadGuard } from '../utils/http-error';
import { Router, Request, Response } from 'express';
import { demoBlock } from '../utils/demo-company';   // ★ 2026-10-09 시연 회사 = 사람이 누르는 발송·돈 입구 거절(설계서 docs/2026-10-09-demo-company-design.md §3)
import { authenticate, requireCompanyAdmin, requireSuperAdmin } from '../middlewares/auth';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { dropUploadedFiles } from '../utils/upload-cleanup';
import { restoreUploadFileName } from '../utils/mms-image-fit';   // ★ 2026-10-19 B-1005-4③ 한글 첨부 이름
import { isMissingSchemaError, migrationPendingBody } from '../utils/db-errors';
import { publicErrorText, respondUserError } from '../utils/http-error';   // ★ 2026-10-24 R10 — 4xx 응답도 원문 0(우리 한국어 안내만 지나간다)
import { recordCallbackNumberCreated } from '../utils/change-audit';
import {
  // 담당자
  getManagers,
  createManager,
  deleteManager,
  // 담당자 승인/반려
  getPendingManagers,
  getAllManagers,
  approveManager,
  rejectManager,
  getPendingManagerCount,
  hasApprovedManager,
  // 등록 신청
  createRegistration,
  getRegistrationsByCompany,
  getPendingRegistrations,
  getAllRegistrations,
  getRegistrationById,
  approveRegistration,
  rejectRegistration,
  getPendingCount,
} from '../utils/sender-registration';
import type { DocumentInfo, ManagerDocInfo } from '../utils/sender-registration';
import { startSenderOwnerVerification, completeSenderOwnerVerification, isOwnerVerificationId } from '../utils/sender-owner-verify';   // ★ 2026-11-20 C148 T3
import { normalizePhone } from '../utils/normalize-phone';
import { isBitoCompany } from '../utils/bito-sender-sync';   // ★ 2026-11-24 B-1124-3 비토엔진 업체 = 승인 창 · 완료 안내 한 줄

const router = Router();

// ============================================================
//  파일 업로드 설정 (통신가입증명원, 위임장)
// ============================================================
const SENDER_DOCS_DIR = path.join(__dirname, '../../uploads/sender-docs');

const docStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    if (!fs.existsSync(SENDER_DOCS_DIR)) {
      fs.mkdirSync(SENDER_DOCS_DIR, { recursive: true });
    }
    cb(null, SENDER_DOCS_DIR);
  },
  filename: (_req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, uniqueSuffix + ext);
  },
});

const DOC_UPLOAD_LIMITS = { fileSize: 10 * 1024 * 1024 }; // 10MB
const docUpload = multer({
  storage: docStorage,
  fileFilter: (_req, file, cb) => {
    const allowedTypes = ['.pdf', '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedTypes.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('허용되지 않는 파일 형식입니다. (PDF, JPG, PNG 등만 가능)'));
    }
  },
  limits: DOC_UPLOAD_LIMITS,
});

/**
 * ★ 2026-12-03 라우트 처리 함수 · 서류 받기 칸에 이름을 붙여 내보낸다(몸 · 상한은 라우트 자리 그대로) —
 *   Team 다리 발신번호 문(utils/team-funds-sender.ts)이 라우트와 같은 줄을 같은 차례로 부른다(utils/reply-capture.ts runChain).
 */
type SenderStep = (req: any, res: any, next?: any) => any;
export const senderHandlers = {} as Record<'managers' | 'createManager' | 'register' | 'ownerStart' | 'ownerComplete' | 'my' | 'hasApprovedManager', SenderStep>;
export const senderUploads = {} as Record<'manager' | 'documents', SenderStep>;

// ============================================================
//  고객사관리자용 API (authenticate + requireCompanyAdmin)
// ============================================================

// --- 담당자 관리 ---

// GET /managers — 담당자 목록 조회
router.get('/managers', authenticate, requireCompanyAdmin, senderHandlers.managers = async (req: Request, res: Response) => {
  try {
    const companyId = (req as any).user!.companyId;
    const managers = await getManagers(companyId);
    res.json({ success: true, managers });
  } catch (error: any) {
    console.error('담당자 목록 조회 실패:', error);
    res.status(500).json({ error: '담당자 목록 조회 실패' });
  }
});

// POST /managers — 담당자 등록 (위임장 파일 첨부 필수)
router.post('/managers', authenticate, requireCompanyAdmin, demoBlock, senderUploads.manager = uploadGuard(docUpload.single('authorizationDoc'), DOC_UPLOAD_LIMITS), senderHandlers.createManager = async (req: Request, res: Response) => {   // ★ 2026-10-26 S6
  try {
    const companyId = (req as any).user!.companyId;
    const { managerName, managerPhone, managerEmail } = req.body;
    // ★ 2026-09-28 한줄로 V2 R341 — multer 가 위임장을 먼저 저장한다. 등록이 안 되는 응답(검사 400·등록 실패)에서는
    //   그 파일을 지운다(개인정보가 든 문서가 주인 없이 남았다).
    if (!managerName || !managerPhone) {
      dropUploadedFiles(req);
      return res.status(400).json({ error: '담당자 이름과 전화번호는 필수입니다.' });
    }

    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: '위임장 파일을 첨부해주세요.' });
    }

    const authorizationDoc: ManagerDocInfo = {
      originalName: restoreUploadFileName(file.originalname),
      storedName: file.filename,
      filePath: `/uploads/sender-docs/${file.filename}`,
      fileSize: file.size,
      uploadedAt: new Date().toISOString(),
    };

    const manager = await createManager(companyId, { managerName, managerPhone, managerEmail, authorizationDoc });
    res.json({ success: true, manager });
  } catch (error: any) {
    dropUploadedFiles(req); // R341 등록 실패 = 저장한 위임장 삭제
    console.error('담당자 등록 실패:', error);
    res.status(400).json({ error: publicErrorText(error, '담당자 등록 실패') });
  }
});

// ★ 2026-09-27 한줄로 V2 R342 — PUT /managers/:id(담당자 수정) 제거: 상태 확인 없이 **승인된** 담당자의 이름·전화를
//   재승인 없이 바꿨다(위임장 승인 우회). 화면 소비처 0(CallbacksTab은 목록·등록·삭제만). 바꾸려면 삭제 뒤 새로 등록해 승인받는다.

// DELETE /managers/:id — 담당자 삭제
router.delete('/managers/:id', authenticate, requireCompanyAdmin, async (req: Request, res: Response) => {
  try {
    const companyId = (req as any).user!.companyId;
    const deleted = await deleteManager(req.params.id, companyId);
    if (!deleted) {
      return res.status(404).json({ error: '담당자를 찾을 수 없습니다.' });
    }
    res.json({ success: true, message: '담당자가 삭제되었습니다.' });
  } catch (error: any) {
    console.error('담당자 삭제 실패:', error);
    res.status(500).json({ error: '담당자 삭제 실패' });
  }
});

// --- 발신번호 등록 신청 ---

// POST / — 발신번호 등록 신청 (파일 업로드 포함)
router.post(
  '/',
  authenticate,
  demoBlock,
  requireCompanyAdmin,
  senderUploads.documents = uploadGuard(docUpload.array('documents', 5), { ...DOC_UPLOAD_LIMITS, files: 5 }),   // ★ 2026-10-26 S6
  senderHandlers.register = async (req: Request, res: Response) => {
    try {
      const { companyId, userId } = (req as any).user!;
      const { phone, label, storeCode, storeName, requestNote, documentTypes, numberType, ownerVerificationId } = req.body;

      if (!phone) {
        dropUploadedFiles(req); // ★ R341 같은 뿌리(위 담당자 등록과 같다)
        return res.status(400).json({ error: '발신번호는 필수입니다.' });
      }

      const files = req.files as Express.Multer.File[];
      if (!files || files.length === 0) {
        const docLabel = numberType === 'other' ? '필요 서류(발신번호 사용 동의서 등)' : '통신가입증명원';
        return res.status(400).json({ error: `${docLabel} 파일을 첨부해주세요.` });
      }

      // documentTypes: JSON 파싱 (프론트에서 '["telecom_cert","consent_form"]' 형태로 전달)
      let docTypes: string[] = [];
      try {
        docTypes = typeof documentTypes === 'string' ? JSON.parse(documentTypes) : (documentTypes || []);
      } catch {
        docTypes = files.map(() => 'telecom_cert');
      }

      const documents: DocumentInfo[] = files.map((file, idx) => ({
        type: (docTypes[idx] || 'telecom_cert') as DocumentInfo['type'],
        originalName: restoreUploadFileName(file.originalname),
        storedName: file.filename,
        filePath: `/uploads/sender-docs/${file.filename}`,
        fileSize: file.size,
        uploadedAt: new Date().toISOString(),
      }));

      const registration = await createRegistration({
        companyId,
        requestedBy: userId,
        phone,
        label,
        storeCode,
        storeName,
        numberType: numberType === 'other' ? 'other' : 'company',
        documents,
        requestNote,
        ownerVerificationId,   // ★ 2026-11-20 C148 T3 기타명의 무선 = 명의자 본인인증 건
      });

      res.json({ success: true, registration });
    } catch (error: any) {
      dropUploadedFiles(req); // ★ R341 신청 실패 = 저장한 서류 삭제
      // ★ 2026-11-20 C148 T3 — 명의자 인증 · 1인 회선 거절 = 오류 종류(상태 · 고정 코드 · 고객 문장 · 뿌리 R10) · 화면은 코드로 「다시 인증」을 가른다
      if (respondUserError(res, error)) return;
      console.error('발신번호 등록 신청 실패:', error);
      // ★1005 접수에 회선 상한 판정이 붙어 companies 회선 정책 칸을 읽는다 · ★ C148 기타명의 무선 = 명의 확인 표 · 신청 칸
      if (isMissingSchemaError(error)) {
        return res.status(503).json(migrationPendingBody('C148-DDL-1(sender_owner_verifications · sender_registrations.owner_verification_id) 또는 companies.subscriber_type · mobile_line_limit · landline_line_limit ALTER'));
      }
      res.status(400).json({ error: publicErrorText(error, '등록 신청 실패') });
    }
  }
);

// ★ 2026-11-20 C148 T3(박성용 접수) — 기타명의 무선 = 번호 명의자 휴대폰 본인인증(전용 표 · 로그인 본인인증과 섞지 않는다 · utils/sender-owner-verify.ts)
const OWNER_VERIFY_DDL = 'C148-DDL-1(sender_owner_verifications · sender_registrations.owner_verification_id)';

// POST /owner-verify/start — 인증 창을 열 값(화면이 버튼을 누른 순간 연 팝업에 보낸다)
router.post('/owner-verify/start', authenticate, requireCompanyAdmin, demoBlock, senderHandlers.ownerStart = async (req: Request, res: Response) => {
  try {
    const { companyId, userId } = (req as any).user!;
    const s = await startSenderOwnerVerification({ userId, companyId, req });
    if (s.status === 'unavailable') return res.status(503).json({ code: 'IDENTITY_UNAVAILABLE', error: '지금은 휴대폰 본인인증을 쓸 수 없어요. 잠시 뒤 다시 해 주세요.' });
    return res.json({ success: true, verificationId: s.verificationId, provider: s.provider, start: s.start });
  } catch (error: any) {
    if (isMissingSchemaError(error)) return res.status(503).json(migrationPendingBody(OWNER_VERIFY_DDL));
    console.error('[sender-registration] 명의자 본인인증 시작 실패:', error?.message);
    return res.status(500).json({ error: '본인인증을 시작하지 못했어요. 잠시 뒤 다시 해 주세요.' });
  }
});

// POST /owner-verify/complete — 인증 창 결과 확인 · 응답 = 가린 이름 · 가린 번호 · 입력한 발신번호와 같은가(접수가 서버에서 다시 본다)
router.post('/owner-verify/complete', authenticate, requireCompanyAdmin, demoBlock, senderHandlers.ownerComplete = async (req: Request, res: Response) => {
  try {
    const { companyId, userId } = (req as any).user!;
    const verificationId = req.body?.verificationId;
    if (!isOwnerVerificationId(verificationId)) return res.status(409).json({ code: 'IDENTITY_EXPIRED', error: '본인인증 시간이 지났어요. 처음부터 다시 해 주세요.' });
    const done = await completeSenderOwnerVerification({ userId, companyId, verificationId, payload: req.body?.result, req });
    if (done.status === 'verified') {
      return res.json({
        success: true, verificationId: done.verificationId, name: done.maskedName, maskedPhone: done.maskedPhone,
        matches: normalizePhone(done.phone) === normalizePhone(String(req.body?.phone || '')),
      });
    }
    if (done.status === 'expired') return res.status(409).json({ code: 'IDENTITY_EXPIRED', error: '본인인증 시간이 지났어요. 처음부터 다시 해 주세요.' });
    if (done.status === 'unavailable') return res.status(503).json({ code: 'IDENTITY_UNAVAILABLE', error: '지금은 휴대폰 본인인증을 쓸 수 없어요. 잠시 뒤 다시 해 주세요.' });
    return res.status(400).json({
      code: 'IDENTITY_REJECTED',
      error: done.reason === 'no_dup_key' ? '본인인증 결과에 명의자 확인값이 없어요. 다시 인증해 주세요.' : '본인인증을 완료하지 못했어요. 다시 해 주세요.',
    });
  } catch (error: any) {
    if (isMissingSchemaError(error)) return res.status(503).json(migrationPendingBody(OWNER_VERIFY_DDL));
    console.error('[sender-registration] 명의자 본인인증 완료 실패:', error?.message);
    return res.status(500).json({ error: '본인인증 결과를 확인하지 못했어요. 잠시 뒤 다시 해 주세요.' });
  }
});

// GET /my — 내 회사의 신청 목록 조회
router.get('/my', authenticate, requireCompanyAdmin, senderHandlers.my = async (req: Request, res: Response) => {
  try {
    const companyId = (req as any).user!.companyId;
    const registrations = await getRegistrationsByCompany(companyId);
    res.json({ success: true, registrations });
  } catch (error: any) {
    console.error('신청 목록 조회 실패:', error);
    res.status(500).json({ error: '신청 목록 조회 실패' });
  }
});

// GET /has-approved-manager — 승인된 담당자 존재 여부 (프론트에서 2차 진행 가능 여부 판단)
router.get('/has-approved-manager', authenticate, requireCompanyAdmin, senderHandlers.hasApprovedManager = async (req: Request, res: Response) => {
  try {
    const companyId = (req as any).user!.companyId;
    const approved = await hasApprovedManager(companyId);
    res.json({ success: true, hasApprovedManager: approved });
  } catch (error: any) {
    res.status(500).json({ error: '확인 실패' });
  }
});

// ============================================================
//  슈퍼관리자용 API
// ============================================================

// --- 담당자 위임장 승인/반려 ---

// GET /admin/pending-managers — 담당자 승인 대기 목록
router.get('/admin/pending-managers', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const managers = await getPendingManagers();
    res.json({ success: true, managers });
  } catch (error: any) {
    console.error('담당자 승인 대기 목록 조회 실패:', error);
    res.status(500).json({ error: '조회 실패' });
  }
});

// GET /admin/all-managers — 전체 담당자 목록 (필터: ?status=pending|approved|rejected)
router.get('/admin/all-managers', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const status = req.query.status as string | undefined;
    const managers = await getAllManagers(status);
    res.json({ success: true, managers });
  } catch (error: any) {
    console.error('전체 담당자 목록 조회 실패:', error);
    res.status(500).json({ error: '조회 실패' });
  }
});

// POST /admin/managers/:id/approve — 담당자 위임장 승인
router.post('/admin/managers/:id/approve', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const adminId = (req as any).user!.adminId || (req as any).user!.userId;
    const manager = await approveManager(req.params.id, adminId);
    res.json({ success: true, message: '담당자 위임장이 승인되었습니다.', manager });
  } catch (error: any) {
    console.error('담당자 승인 실패:', error);
    res.status(400).json({ error: publicErrorText(error, '승인 처리 실패') });
  }
});

// POST /admin/managers/:id/reject — 담당자 위임장 반려
router.post('/admin/managers/:id/reject', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const adminId = (req as any).user!.adminId || (req as any).user!.userId;
    const { rejectReason } = req.body;
    if (!rejectReason) {
      return res.status(400).json({ error: '반려 사유를 입력해주세요.' });
    }
    const manager = await rejectManager(req.params.id, adminId, rejectReason);
    res.json({ success: true, message: '담당자 위임장이 반려되었습니다.', manager });
  } catch (error: any) {
    console.error('담당자 반려 실패:', error);
    res.status(400).json({ error: publicErrorText(error, '반려 처리 실패') });
  }
});

// --- 발신번호 등록 승인/반려 ---

// GET /admin/pending — 승인 대기 목록
router.get('/admin/pending', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const registrations = await getPendingRegistrations();
    res.json({ success: true, registrations });
  } catch (error: any) {
    console.error('승인 대기 목록 조회 실패:', error);
    res.status(500).json({ error: '조회 실패' });
  }
});

// GET /admin/all — 전체 신청 목록 (필터: ?status=pending|approved|rejected)
router.get('/admin/all', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const status = req.query.status as string | undefined;
    const registrations = await getAllRegistrations(status);
    res.json({ success: true, registrations });
  } catch (error: any) {
    console.error('전체 신청 목록 조회 실패:', error);
    res.status(500).json({ error: '조회 실패' });
  }
});

// GET /admin/pending-count — 승인 대기 건수 (배지용) — 담당자 + 발신번호 합산
router.get('/admin/pending-count', authenticate, requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const counts = await getPendingCount();
    // 하위호환: count(total)도 포함
    res.json({ success: true, ...counts, count: counts.total });
  } catch (error: any) {
    res.status(500).json({ error: '조회 실패' });
  }
});

// GET /admin/:id — 단건 상세 조회
router.get('/admin/:id', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const registration = await getRegistrationById(req.params.id);
    if (!registration) {
      return res.status(404).json({ error: '신청을 찾을 수 없습니다.' });
    }
    // ★ 2026-11-24 B-1124-3 비토엔진 업체면 승인 창에 「비토 허용번호에도 등록됩니다」(판정 실패 = 문장 없음 · 상세는 막지 않는다)
    const bitoEngine = await isBitoCompany(registration.company_id).catch(() => false);
    res.json({ success: true, registration: { ...registration, bitoEngine } });
  } catch (error: any) {
    console.error('신청 상세 조회 실패:', error);
    res.status(500).json({ error: '조회 실패' });
  }
});

// POST /admin/:id/approve — 승인
router.post('/admin/:id/approve', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const adminId = (req as any).user!.adminId || (req as any).user!.userId;
    const result = await approveRegistration(req.params.id, adminId);
    // ★2026-10-21 실사 준비 S1(D-03) — 신청 승인으로 생긴 발신번호도 같은 등록 이력에 남긴다(심사 기록은 신청 표에 따로 있다)
    await recordCallbackNumberCreated({
      actorUserId: adminId || null, req, companyId: result.registration?.company_id ?? null,
      callbackId: result.callbackNumber?.id ?? null, phone: result.callbackNumber?.phone ?? null,
      label: result.callbackNumber?.label ?? null, isDefault: !!result.callbackNumber?.is_default,
      via: 'registration', registrationId: req.params.id,
    });
    res.json({
      success: true,
      message: '발신번호가 승인되어 등록되었습니다.',
      registration: result.registration,
      callbackNumber: result.callbackNumber,
      // ★ 2026-11-24 B-1124-3 비토엔진 업체 = 2분 안에 비토 허용번호에도 들어간다(비토 동기화가 당겨 감 · 판정 실패 = false)
      bitoEngine: await isBitoCompany(result.registration?.company_id).catch(() => false),
    });
  } catch (error: any) {
    console.error('승인 처리 실패:', error);
    res.status(400).json({ error: publicErrorText(error, '승인 처리 실패') });
  }
});

// POST /admin/:id/reject — 반려
router.post('/admin/:id/reject', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const adminId = (req as any).user!.adminId || (req as any).user!.userId;
    const { rejectReason } = req.body;

    if (!rejectReason) {
      return res.status(400).json({ error: '반려 사유를 입력해주세요.' });
    }

    const registration = await rejectRegistration(req.params.id, adminId, rejectReason);
    res.json({
      success: true,
      message: '신청이 반려되었습니다.',
      registration,
    });
  } catch (error: any) {
    console.error('반려 처리 실패:', error);
    res.status(400).json({ error: publicErrorText(error, '반려 처리 실패') });
  }
});

// GET /admin/download/:filename — 문서 다운로드
router.get('/admin/download/:filename', authenticate, requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const filename = req.params.filename;
    // 경로 조작 방지
    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return res.status(400).json({ error: '잘못된 파일명입니다.' });
    }
    const filePath = path.join(SENDER_DOCS_DIR, filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: '파일을 찾을 수 없습니다.' });
    }
    res.download(filePath);
  } catch (error: any) {
    console.error('문서 다운로드 실패:', error);
    res.status(500).json({ error: '다운로드 실패' });
  }
});

// GET /download/:filename — 고객사관리자 문서 다운로드 (자사 문서만)
router.get('/download/:filename', authenticate, requireCompanyAdmin, async (req: Request, res: Response) => {
  try {
    const companyId = (req as any).user!.companyId;
    const filename = req.params.filename;

    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return res.status(400).json({ error: '잘못된 파일명입니다.' });
    }

    // 해당 파일이 이 회사의 신청 문서인지 확인
    const check = await import('../config/database').then(m => m.default.query(
      `SELECT id FROM sender_registrations
       WHERE company_id = $1 AND documents::text LIKE $2`,
      [companyId, `%${filename}%`]
    ));
    if (check.rows.length === 0) {
      return res.status(403).json({ error: '접근 권한이 없는 파일입니다.' });
    }

    const filePath = path.join(SENDER_DOCS_DIR, filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: '파일을 찾을 수 없습니다.' });
    }
    res.download(filePath);
  } catch (error: any) {
    console.error('문서 다운로드 실패:', error);
    res.status(500).json({ error: '다운로드 실패' });
  }
});

export default router;
