/**
 * dm-image-upload.ts — 편집기 사진 업로드 처리기(★ 2026-10-19 B-1017-1④ · routes/dm.ts 에서 옮김 · 동작 그대로)
 *
 * 저장 = uploads/dm-images/{회사}/{uuid}.{ext} · 주소 = /api/dm/v/images/{회사}/{파일}(공개 서빙 · DM · 이메일 공용).
 * 입구는 둘 = /api/dm/upload-image(모바일 DM 요금제 문) · /api/email/upload-image(이메일 요금제 문).
 * 옛: 이메일 편집기도 DM 입구를 써서 이메일만 쓰는 요금제 회사는 편집기에서 사진을 못 올렸다.
 * ★ 2026-11-29 검사(확장자 · 형식 · 상한)와 저장을 함수 둘로 — 편집기(multer 거름 = 묶음 전체를 쓰기 전에)와
 *   Team 다리 만들기(utils/team-produce.ts · 사진 한 장씩)가 같은 판정 · 같은 저장을 쓴다(설계서 team-hanjullo docs/design.md §23-3 입구 표).
 */
import { uploadErrorText } from '../http-error';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';

export const DM_IMAGE_DIR = path.join(process.cwd(), 'uploads', 'dm-images');

/** 사진 한 장 상한 — 편집기 multer 상한과 다리가 같은 값 */
export const DM_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const DM_UPLOAD_LIMITS = { fileSize: DM_IMAGE_MAX_BYTES, files: 5 };
/** 편집기 · 다리가 같은 문장 */
export const DM_IMAGE_TYPE_ERROR = 'JPG, PNG, WebP 파일만 업로드 가능합니다.';

/** 받는 사진인가 — 확장자 목록 · 형식 목록을 따로 본다(둘의 짝은 보지 않는다 · 지금 편집기 그대로) */
export function dmImageFileOk(originalName: string, mimetype: string): boolean {
  const ext = path.extname(String(originalName || '')).toLowerCase();
  const mime = String(mimetype || '').toLowerCase();
  const allowed = ['.jpg', '.jpeg', '.png', '.webp'];
  const allowedMime = ['image/jpeg', 'image/png', 'image/webp'];
  return allowed.includes(ext) && allowedMime.includes(mime);
}

const dmImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: DM_UPLOAD_LIMITS,
  fileFilter: (_req, file, cb) => {
    if (dmImageFileOk(file.originalname, file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(DM_IMAGE_TYPE_ERROR));
    }
  },
});

/**
 * 사진 한 장 저장 — 같은 판정(dmImageFileOk · 상한)을 먼저 보고 회사 폴더에 쓴다. 답 = 회사 서빙 주소.
 * 판정에 걸리면 { ok: false, error }(쓰기 0).
 */
export function storeDmImage(
  companyId: string,
  file: { buffer: Buffer; originalName: string; mimetype: string },
): { ok: true; url: string; filename: string; size: number } | { ok: false; error: string } {
  if (!dmImageFileOk(file.originalName, file.mimetype)) return { ok: false, error: DM_IMAGE_TYPE_ERROR };
  if (file.buffer.length > DM_IMAGE_MAX_BYTES) return { ok: false, error: uploadErrorText({ code: 'LIMIT_FILE_SIZE' }, DM_UPLOAD_LIMITS) };
  const companyDir = path.join(DM_IMAGE_DIR, companyId);
  if (!fs.existsSync(companyDir)) fs.mkdirSync(companyDir, { recursive: true });
  const ext = path.extname(file.originalName).toLowerCase() || '.jpg';
  const filename = `${uuidv4()}${ext}`;
  fs.writeFileSync(path.join(companyDir, filename), file.buffer);
  // ★ 2026-06-14 fix: 실제 서빙 경로(dmPublicRouter /api/dm/v/images)로 반환 — 기존 flyer 경로는 서빙 라우트 없어 캔버스/editor 이미지 전부 깨짐
  return { ok: true, url: `/api/dm/v/images/${companyId}/${filename}`, filename, size: file.buffer.length };
}

/** POST 업로드 처리기 — 회사 권한 · 요금제 문은 부르는 입구가 먼저 본다 */
export function handleDmImageUpload(req: any, res: any): void {
  const upload = dmImageUpload.array('images', 5);
  upload(req, res, async (err: any) => {
    if (err) {
      return res.status(400).json({ error: uploadErrorText(err, DM_UPLOAD_LIMITS) });   // ★ 2026-10-25 Z5
    }
    const companyId = req.user?.companyId;
    if (!companyId) return res.status(403).json({ error: '회사 권한이 필요합니다.' });

    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) return res.status(400).json({ error: '파일이 없습니다.' });

    // multer 가 묶음 전체를 이미 걸렀다(한 장이라도 걸리면 여기까지 오지 않는다 · 한 장도 쓰지 않음)
    const results: any[] = [];
    for (const file of files) {
      const r = storeDmImage(companyId, { buffer: file.buffer, originalName: file.originalname, mimetype: file.mimetype });
      if (!r.ok) return res.status(400).json({ error: r.error });
      results.push({ url: r.url, filename: r.filename, size: file.size });
    }
    return res.json({ success: true, images: results });
  });
}
