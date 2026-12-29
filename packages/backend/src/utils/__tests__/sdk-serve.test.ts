import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join, resolve } from 'path';
import type { AddressInfo } from 'net';
import express from 'express';
import cors from 'cors';
import { serveSdkFile, SDK_FILE_PATHS } from '../sdk-serve';
import { INAPP_WEBVIEW_SDK_PATH } from '../inapp-webview-page';

/**
 * ★ 2026-07-08 SDK 서빙 CT — 인앱 SDK 교차출처 서빙 + 버전 폴백.
 * 팝폰(정적 미배포 v0.3.6 스니펫)이 SPA index.html 대신 실제 SDK를 받게 하는 폴백을 실제 커밋 파일로 검증.
 */
function mockRes() {
  const res: any = {
    headers: {} as Record<string, string>,
    statusCode: 200,
    body: null as any,
    contentType: null as any,
    setHeader(k: string, v: string) { this.headers[k] = v; return this; },
    status(c: number) { this.statusCode = c; return this; },
    type(t: string) { this.contentType = t; return this; },
    send(b: any) { this.body = b; return this; },
  };
  return res;
}

describe('serveSdkFile', () => {
  it('존재하는 버전(v0.3.9) = 그대로 서빙 + application/javascript + CORS', () => {
    const res = mockRes();
    serveSdkFile({ params: { version: 'v0.3.9' } } as any, res as any);
    expect(res.statusCode).toBe(200);
    expect(res.headers['Content-Type']).toContain('application/javascript');
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
    expect(res.headers['Cross-Origin-Resource-Policy']).toBe('cross-origin');
    expect(Buffer.isBuffer(res.body)).toBe(true);
    expect((res.body as Buffer).length).toBeGreaterThan(1000);
    expect(res.headers['X-Hjl-Sdk-Fallback']).toBeUndefined();
  });

  it('★ 미배포 버전(v0.3.6 = 팝폰) = 최신 커밋 버전으로 폴백 서빙 (index.html 아님)', () => {
    const res = mockRes();
    serveSdkFile({ params: { version: 'v0.3.6' } } as any, res as any);
    expect(res.statusCode).toBe(200);
    expect(res.headers['Content-Type']).toContain('application/javascript');
    expect(Buffer.isBuffer(res.body)).toBe(true);
    expect((res.body as Buffer).length).toBeGreaterThan(1000);
    // 폴백 헤더에 실제 서빙된 최신 버전이 찍힌다
    expect(res.headers['X-Hjl-Sdk-Fallback']).toMatch(/^v\d+\.\d+\.\d+/);
  });

  it('버전 형식 오류 = 400 (경로 조작 차단)', () => {
    const res = mockRes();
    serveSdkFile({ params: { version: '../../etc/passwd' } } as any, res as any);
    expect(res.statusCode).toBe(400);
  });
});

/**
 * ★ 2026-12-29 B-1229-2 — 카페24 는 스크립트를 등록할 때 우리 파일을 Origin 을 붙여 열어 본다. 출처 검사(app.ts cors)가 앞에 있으면
 *   serveSdkFile 이 `*` 를 붙이기 전에 500 이 나가 「CORS header … must be *」(422)로 거절됐다 = 카페24 를 새로 연결한 몰에 수집 스크립트가 안 심김.
 */
describe('SDK 파일 = 출처 검사보다 앞(B-1229-2)', () => {
  const SRC = resolve(__dirname, '..', '..');
  const read = (f: string) => readFileSync(join(SRC, f), 'utf8');
  const appSrc = read('app.ts');
  const corsAt = appSrc.indexOf('app.use(cors(');

  it('허용 목록 밖 Origin 이 붙어도 200 + `*` — 고객 몰 · 앱 화면이 실제로 부르는 주소 전부', async () => {
    const app = express();
    app.get(SDK_FILE_PATHS, serveSdkFile);
    app.use(cors((_req, cb) => cb(new Error('CORS blocked'))));   // 운영(CORS_ORIGIN 채움)에서 목록 밖 출처가 만나는 판정
    app.use((_e: any, _q: any, res: any, _n: any) => res.status(500).json({}));
    const server = app.listen(0, '127.0.0.1');
    try {
      await new Promise((r) => server.once('listening', r));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const cafe24 = /https:\/\/app\.hanjul\.ai(\/[^']+hanjul\.min\.js)/.exec(read('utils/cafe24-scripttag.ts'))![1];
      const snippet = /https:\/\/app\.hanjul\.ai(\/[^'"`]+)/.exec(readFileSync(resolve(SRC, '../../frontend/src/utils/cdp-sdk-script.ts'), 'utf8'))![1];
      const paths = [`${cafe24}?k=hjl_x`, INAPP_WEBVIEW_SDK_PATH, `${snippet}/v0.3.9/hanjul.min.js`, '/sdk/v0.3.6/hanjul.min.js'];
      for (const p of paths) {
        for (const method of ['GET', 'HEAD']) {
          const r = await fetch(base + p, { method, headers: { Origin: 'https://shop.cafe24.com' } });
          expect([p, method, r.status, r.headers.get('access-control-allow-origin')]).toEqual([p, method, 200, '*']);
          expect(r.headers.get('access-control-allow-credentials')).toBeNull();
        }
      }
      expect((await fetch(`${base}/api/customers`, { headers: { Origin: 'https://shop.cafe24.com' } })).status).toBe(500);   // 다른 주소의 출처 검사는 그대로
    } finally {
      server.close();
    }
  });

  it('app.ts = SDK 파일을 출처 검사 앞에서 한 번만 붙인다(라우터마다 따로 붙이지 않는다)', () => {
    const at = appSrc.indexOf('app.get(SDK_FILE_PATHS, serveSdkFile);');
    expect(at).toBeGreaterThan(appSrc.indexOf('app.use(helmet());'));
    expect(at).toBeLessThan(corsAt);
    const files = (readdirSync(SRC, { recursive: true }) as string[]).map((f) => f.replace(/\\/g, '/')).filter((f) => f.endsWith('.ts') && !f.includes('__tests__') && !f.endsWith('.test.ts'));
    expect(files.filter((f) => /\.(get|use|all)\([^\n]*serveSdkFile/.test(read(f)))).toEqual(['app.ts']);
    // 응답에 스스로 `*` 를 붙이는 파일 = 출처 검사 앞에 붙어 있어야 뜻이 있다. 새 파일이 늘면 app.ts 자리를 먼저 본다.
    expect(files.filter((f) => /setHeader\('Access-Control-Allow-Origin'/.test(read(f))).sort()).toEqual(['routes/dm.ts', 'utils/sdk-serve.ts']);
    expect(appSrc.indexOf("app.use('/api/dm/v', dmPublicRouter);")).toBeLessThan(corsAt);
  });
});
