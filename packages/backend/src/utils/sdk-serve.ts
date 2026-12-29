/**
 * ★ CT: 한줄로 SDK(hanjul.min.js) 서빙 (CORS) — 2026-07-08 신설
 *
 * 인앱 SDK를 몰 스토어프론트가 교차 출처로 로드할 수 있게 CORS + CORP 헤더와 함께 서빙한다.
 * 실물 = backend/sdk-serving/{version}/hanjul.min.js (커밋 소스 — git pull이면 항상 존재).
 *   (2026-07-18 company-frontend 패키지 폐기로 옛 company-frontend/public/sdk에서 이전 — URL·응답 불변.)
 * 카페24 scripttag src는 Access-Control-Allow-Origin: * 를 요구(미동봉 = 422).
 *
 * ★ 버전 폴백: 요청 버전 파일이 없으면 커밋된 최신 버전으로 서빙한다.
 *   (팝폰 등 옛 스니펫이 정적 미배포 버전 v0.3.6을 부르면 SPA index.html이 아니라 실제 SDK를 받게 — 자동 복구)
 *
 * 소비처: cafe24 scripttag(/api/cafe24/sdk/…) + 수동 스니펫(/api/cdp/sdk/…) + nginx가 넘기는 레거시(/sdk/…).
 * 옛 인라인 위치 = routes/cafe24.ts (2026-07-08 본 CT로 추출·공용화, no_inline_duplication).
 */
import { readFileSync, existsSync, readdirSync } from 'fs';
import { resolve } from 'path';
import type { Request, Response } from 'express';

// src/utils·dist/utils 어디서든 2단계 위 = backend 루트 → sdk-serving (dist 스왑과 무관한 위치)
const SDK_DIR = resolve(__dirname, '../../sdk-serving');
const VERSION_RE = /^v[0-9]+\.[0-9]+\.[0-9]+(-[a-z0-9]+)?$/;
/**
 * ★ 2026-10-28 자사몰 대비 K15 M25 — 그대로 내주는 판 = 이 목록만(폴더에 남은 옛 판이 저절로 살아나지 않게) · 목록 밖 판 요청 = 최신 판.
 * v0.3.5 = 브라우저 식별 값을 그대로 쓰던 판(M5 · 서버는 1028 K4 로 잇기만) · 요청 로그로 쓰는 곳 0 을 확인하면 이 목록에서 뺀다(원장 S16).
 */
export const SERVED_SDK_VERSIONS: readonly string[] = ['v0.3.5', 'v0.3.8', 'v0.3.9', 'v0.3.10', 'v0.3.11'];
const sdkFileCache = new Map<string, Buffer>();

/** ★ 2026-11-08 C116 D2 서빙 SDK 파일 경로(목록 안 판 · 파일 있음만) — 인앱 굽기 열쇠가 파일 내용 지문을 넣는다 */
export function servedSdkFilePath(version: string): string | null {
  if (!VERSION_RE.test(version) || !SERVED_SDK_VERSIONS.includes(version)) return null;
  const p = resolve(SDK_DIR, version, 'hanjul.min.js');
  return existsSync(p) ? p : null;
}

function parseVer(v: string): [number, number, number] {
  const parts = v.replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

/** 커밋된 SDK 버전 중 최신(semver 내림차순). 파일 없으면 null. */
function latestAvailableVersion(): string | null {
  try {
    const dirs = readdirSync(SDK_DIR).filter(
      (d) => VERSION_RE.test(d) && SERVED_SDK_VERSIONS.includes(d) && existsSync(resolve(SDK_DIR, d, 'hanjul.min.js')),
    );
    if (dirs.length === 0) return null;
    dirs.sort((a, b) => {
      const [a0, a1, a2] = parseVer(a);
      const [b0, b1, b2] = parseVer(b);
      return b0 - a0 || b1 - a1 || b2 - a2;
    });
    return dirs[0];
  } catch {
    return null;
  }
}

/**
 * SDK 파일이 나가는 주소 전부 — app.ts 가 **출처 검사(cors)보다 앞에** 한 번 붙인다(★ 2026-12-29 B-1229-2).
 *   누구나 받는 공개 파일이라 응답이 스스로 `*` 를 붙인다. 출처 검사 뒤에 있으면 허용 목록 밖 Origin 이 붙은 요청이 여기 닿기 전에 500 이 되고,
 *   카페24 는 등록할 때 그렇게 열어 보므로 스크립트 등록을 거절한다(422).
 */
export const SDK_FILE_PATHS = ['/sdk/:version/hanjul.min.js', '/api/cdp/sdk/:version/hanjul.min.js', '/api/cafe24/sdk/:version/hanjul.min.js'];

/**
 * SDK 파일 서빙 (Express 핸들러). 요청 버전 파일이 있으면 그걸, 없으면 최신 커밋 버전을 서빙.
 * 카페24 scripttag + 수동 스니펫 + 레거시 /sdk/ 공용.
 */
export function serveSdkFile(req: Request, res: Response) {
  const requested = String(req.params.version || '');
  if (!VERSION_RE.test(requested)) {
    return res.status(400).type('text/plain').send('invalid version');
  }
  const hasRequested = SERVED_SDK_VERSIONS.includes(requested) && existsSync(resolve(SDK_DIR, requested, 'hanjul.min.js'));
  const version = hasRequested ? requested : latestAvailableVersion();
  if (!version) {
    return res.status(404).type('text/plain').send('not found');
  }
  try {
    let buf = sdkFileCache.get(version);
    if (!buf) {
      buf = readFileSync(resolve(SDK_DIR, version, 'hanjul.min.js'));
      sdkFileCache.set(version, buf);
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*'); // scripttag/몰 교차출처 로드 요구
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); // helmet 기본(same-origin) 덮어 교차 로드 허용
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (!hasRequested) res.setHeader('X-Hjl-Sdk-Fallback', version); // 폴백 서빙 버전 노출(디버깅)
    return res.send(buf);
  } catch (e: any) {
    console.log('[SDK serve] 서빙 실패 version=', version, e?.message || e);
    return res.status(404).type('text/plain').send('not found');
  }
}
