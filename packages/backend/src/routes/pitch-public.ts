/**
 * 임시 공개 페이지 무인증 경로 (★2026-12-02 Harold 「페이지를 별도로 만들어서 열어줬다가 · 접속감시 · 임시로 올려서」)
 * — 영업 자료를 긴 주소 하나(/api/pitch/<32자>)로 잠깐 연다.
 * 무엇을 열어도 되는가 · 응답 정책 · 열렸을 때 문자와 기록 = utils/watch-alert.ts 맨 아래 절. 여기는 배선만 한다.
 * app.ts 에서 helmet 앞에 마운트한다(페이지가 인라인 스크립트를 쓴다).
 */
import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { PITCH_RATE, PITCH_RESPONSE_HEADERS, handlePitchOpen, readPitchPage } from '../utils/watch-alert';

const router = Router();

/**
 * 주소 하나를 내준다 · 열람(문자 + 기록) = 본문을 내준 요청 = GET.
 *   본문을 res.end 로 바로 쓴다 — 조건부 응답(ETag · If-None-Match → 본문 없는 304)을 만들지 않아 유효한 GET 은 언제나 본문과 200 으로 끝난다
 *   (저장 안 함 정책과 같은 뜻 · Codex 2R). 본문 없이 끝나는 응답은 HEAD 하나뿐이고 HEAD 는 열람이 아니다(Codex 1R).
 */
async function servePitchPage(req: Request, res: Response) {
  res.set(PITCH_RESPONSE_HEADERS);
  const page = await readPitchPage(req.params.token);
  if (!page) return res.status(404).type('html').send('<meta charset="utf-8"/>열 수 없는 주소입니다.');
  if (req.method === 'GET') void handlePitchOpen({ token: req.params.token, ip: req.ip || '', userAgent: String(req.headers['user-agent'] || ''), req });
  return res.status(200).type('html').end(page);
}

router.get('/:token', rateLimit({ ...PITCH_RATE, standardHeaders: true, legacyHeaders: false }), servePitchPage);

export default router;
