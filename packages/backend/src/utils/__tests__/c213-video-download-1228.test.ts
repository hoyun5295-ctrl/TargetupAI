/**
 * ★ 1228 C213 엔진 원본 받기 상한 — 1080p 15초 원본 68.2MB(f3778177 서버 실측)를 받는다 · 200MB 넘으면 그대로 거절 · 상태 조회 실패는 까닭을 남긴다.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { engineDownload, engineStatus } from '../video-cf-tools';

const C = { keyId: 'k', secret: 's', model: 'm', fileHosts: ['files.example.test'] };
const URL_ = 'https://files.example.test/a.mp4';
const out = path.join(os.tmpdir(), `c213-${process.pid}.mp4`);
const sized = (mb: number) => new Response(new Uint8Array(8), { headers: { 'content-length': String(Math.round(mb * 1048576)) } });
afterEach(() => { vi.unstubAllGlobals(); fs.rmSync(out, { force: true }); });

describe('C213 원본 받기', () => {
  it('68.2MB = 받음 · 201MB = 거절', async () => {
    vi.stubGlobal('fetch', async () => sized(68.2));
    await expect(engineDownload(C, URL_, out)).resolves.toBe(8);
    expect(fs.existsSync(out)).toBe(true);
    vi.stubGlobal('fetch', async () => sized(201));
    await expect(engineDownload(C, URL_, out)).rejects.toMatchObject({ code: 'CF_DOWNLOAD_TOO_LARGE' });
  });
  it('상태 조회 실패 = 까닭(HTTP 번호 · 끊김 · 모르는 답)이 남음', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 401 }));
    expect(await engineStatus(C, 'r')).toEqual({ state: 'unknown', detail: '401' });
    vi.stubGlobal('fetch', async () => { throw new TypeError('fetch failed'); });
    expect(await engineStatus(C, 'r')).toEqual({ state: 'unknown', detail: 'TypeError' });
    vi.stubGlobal('fetch', async () => Response.json({ status: 'paused' }));
    expect(await engineStatus(C, 'r')).toEqual({ state: 'unknown', detail: '답 paused' });
  });
});
