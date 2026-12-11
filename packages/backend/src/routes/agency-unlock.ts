/**
 * routes/agency-unlock.ts — 잠긴(암호) 첨부 메일의 암호 넣기 링크 (★ 2026-12-10 C183 · 무인증 · 직원 메일 안 주소)
 *
 * 설계 = docs/2026-12-10-agency-mail-locked-excel-design.md §3-6. 판정 · 효과는 전부 agency-send-unlock.ts CT 가 소유한다(이 파일은 운반만).
 *   GET  /api/agency-unlock/info   — 지금 상태(held 일 때만 암호 칸 · 이미 이어감 · 더 쓸 수 없음)
 *   POST /api/agency-unlock/submit — 암호 넣기 { password } (1 ~ 255자)
 *   POST /api/agency-unlock/close  — 「직접 처리했습니다」
 * ⛔ 토큰은 머리(X-Agency-Unlock-Token)로만 받는다(URL 에 싣지 않는다 · 승인 링크와 같은 계약).
 * ⛔ 응답 · 로그에 암호 글자 0.
 */
import { Router, Request, Response } from 'express';
import { AGENCY_UNLOCK_TOKEN_HEADER } from '../utils/agency-send-link';
import { readUnlockInfo, submitUnlockPassword, closeHoldByLink } from '../utils/agency-send-unlock';
import { secretBoxReady } from '../utils/secret-box';

const router = Router();

const tokenOf = (req: Request) => String(req.headers[AGENCY_UNLOCK_TOKEN_HEADER] || '');

/** DB ALTER 안전망 — 새 표(C183-DDL-1)가 없으면 503(500 노출 금지) */
function sendError(res: Response, err: any, where: string) {
  const msg = String(err?.message || '');
  if (msg.includes('does not exist') && (msg.includes('column') || msg.includes('relation'))) {
    return res.status(503).json({
      success: false, code: 'DB_MIGRATION_PENDING',
      error: 'DB 마이그레이션 필요 · agency_send_mail_holds · agency_send_file_passwords 확인 요청',
    });
  }
  console.error(`[agency-unlock] ${where} 실패:`, msg);
  return res.status(500).json({ success: false, error: '처리 중 문제가 생겼습니다. 잠시 뒤 다시 시도해 주세요.' });
}

router.get('/info', async (req: Request, res: Response) => {
  try {
    const info = await readUnlockInfo(tokenOf(req));
    if (!info) return res.status(404).json({ success: false, error: '이 주소는 더 쓸 수 없습니다.' });
    return res.json({ success: true, ...info });
  } catch (err) {
    return sendError(res, err, 'info');
  }
});

router.post('/submit', async (req: Request, res: Response) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 1 || password.length > 255) {
    return res.status(400).json({ success: false, error: '암호를 넣어 주세요(255자 이내).' });
  }
  if (!secretBoxReady()) {
    return res.status(503).json({ success: false, code: 'SECRET_BOX_MISSING', error: '암호를 보관할 준비가 되지 않았습니다. 한줄로 개발 담당에게 알려 주세요.' });
  }
  try {
    const r = await submitUnlockPassword(tokenOf(req), password);
    switch (r.kind) {
      case 'not_found': return res.status(404).json({ success: false, error: '이 주소는 더 쓸 수 없습니다.' });
      case 'gone': return res.status(409).json({ success: false, code: 'GONE', error: '이 주소는 더 쓸 수 없습니다.' });
      case 'manual_only': return res.status(409).json({ success: false, code: 'MANUAL_ONLY', error: '자동으로 열 수 없는 잠금입니다. 원본으로 직접 처리해 주세요.' });
      case 'no_tries': return res.status(409).json({ success: false, code: 'NO_TRIES', error: '암호를 넣을 수 있는 횟수를 다 썼습니다. 원본으로 직접 처리해 주세요.' });
      case 'busy': return res.status(503).json({ success: false, code: 'BUSY', error: '잠시 뒤 다시 넣어 주세요(이번 시도는 세지 않았습니다).' });
      default: return res.json({ success: true, result: r.result, triesLeft: r.triesLeft, files: r.files });
    }
  } catch (err) {
    return sendError(res, err, 'submit');
  }
});

router.post('/close', async (req: Request, res: Response) => {
  try {
    const r = await closeHoldByLink(tokenOf(req));
    if (r === 'not_found') return res.status(404).json({ success: false, error: '이 주소는 더 쓸 수 없습니다.' });
    if (r === 'gone') return res.status(409).json({ success: false, code: 'GONE', error: '이 주소는 더 쓸 수 없습니다.' });
    return res.json({ success: true });
  } catch (err) {
    return sendError(res, err, 'close');
  }
});

export default router;
