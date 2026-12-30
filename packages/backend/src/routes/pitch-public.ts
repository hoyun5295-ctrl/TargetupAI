/**
 * 임시 공개 페이지 무인증 경로 (★2026-12-02 Harold 「페이지를 별도로 만들어서 열어줬다가 · 접속감시 · 임시로 올려서」)
 * — 영업 자료를 긴 주소 하나(/api/pitch/<32자>)로 잠깐 연다.
 * 무엇을 열어도 되는가 · 응답 정책 · 열렸을 때 문자와 기록 = utils/watch-alert.ts 맨 아래 절. 여기는 배선만 한다.
 * app.ts 에서 helmet 앞에 마운트한다(페이지가 인라인 스크립트를 쓴다).
 */
import crypto from 'crypto';
import express, { Router, Request, Response, NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import {
  PITCH_RATE, PITCH_REPLY_RATE, PITCH_RESPONSE_HEADERS, handlePitchOpen, handlePitchReply, parsePitchReply, pitchPageState, readPitchPage,
} from '../utils/watch-alert';
import { withPitchRecorder } from '../utils/pitch-recorder';
import { pitchVisitPage } from '../utils/public-visits';

const router = Router();

/**
 * 주소 하나를 내준다 · 열람(문자 + 기록) = 본문을 내준 요청 = GET.
 *   본문을 res.end 로 바로 쓴다 — 조건부 응답(ETag · If-None-Match → 본문 없는 304)을 만들지 않아 유효한 GET 은 언제나 본문과 200 으로 끝난다
 *   (저장 안 함 정책과 같은 뜻 · Codex 2R). 본문 없이 끝나는 응답은 HEAD 하나뿐이고 HEAD 는 열람이 아니다(Codex 1R).
 * ★1224 C209 본문 = 올린 파일 + 열람 기록 스크립트(방문 번호 하나를 연 기록과 본 기록이 같이 쓴다 · utils/pitch-recorder.ts)
 */
async function servePitchPage(req: Request, res: Response) {
  res.set(PITCH_RESPONSE_HEADERS);
  const page = await readPitchPage(req.params.token);
  if (!page) return res.status(404).type('html').send('<meta charset="utf-8"/>열 수 없는 주소입니다.');
  const visit = crypto.randomUUID();
  if (req.method === 'GET') void handlePitchOpen({ token: req.params.token, ip: req.ip || '', userAgent: String(req.headers['user-agent'] || ''), visit, req });
  return res.status(200).type('html').end(withPitchRecorder(page.toString('utf8'), { page: pitchVisitPage(req.params.token.slice(0, 8)), id: visit, tries: true }));
}

router.get('/:token', rateLimit({ ...PITCH_RATE, standardHeaders: true, legacyHeaders: false }), servePitchPage);

/**
 * ★1230 C223 만나기 요청 — 저장 · 문자 = utils/watch-alert.ts handlePitchReply. 닫힌 주소 = 404(공개 읽기처럼 까닭을 가르지 않는다).
 * 이 라우터는 전역 express.json 보다 앞에 있어 본문 해석기를 직접 건다(app.ts · LESSONS_BACKEND 라우팅 절).
 */
const refuse = (res: Response, status: number, error: string) => res.status(status).json({ success: false, error });
router.post(
  '/:token/reply',
  rateLimit({ ...PITCH_REPLY_RATE, standardHeaders: true, legacyHeaders: false, message: { success: false, error: '요청이 너무 잦습니다.' } }),
  express.json({ limit: '4kb' }),
  async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    if (await pitchPageState(req.params.token) !== 'open') return refuse(res, 404, '열 수 없는 주소입니다.');
    const reply = parsePitchReply(req.body);
    if (!reply) return refuse(res, 400, '보낸 값이 맞지 않습니다.');
    if (!await handlePitchReply({ token: req.params.token, reply, ip: req.ip || '', req })) return refuse(res, 502, '전달하지 못했습니다. 다시 눌러 주세요.');
    return res.json({ success: true });
  },
);
/** 깨진 본문 · 상한을 넘는 본문 — 전역 오류 처리(500 · 서버 에러 로그)로 넘기지 않는다 */
router.use((err: any, _req: Request, res: Response, next: NextFunction) => (err?.type?.startsWith?.('entity.') ? refuse(res, 400, '보낸 값이 맞지 않습니다.') : next(err)));

export default router;
