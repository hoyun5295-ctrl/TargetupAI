/**
 * C176 뿌리 R121 — 한줄로가 보내는 문자의 발신번호 = CT 한 곳(설계서 docs/2026-12-04-c176-platform-sms-callback-ct-design.md §4 K1 ~ K6)
 *   접수 = 1204 이새 · 알림톡 반려 안내가 매장 번호(031-632-6636)로 나감 · 안내 CT 가 발신번호를 행 칸으로 받아 부르는 쪽이 고객 번호를 골랐다.
 *   기대값 = 한줄로 대표번호 1800-8125(숫자만 18008125 · 2026-07-09 Harold 확인 · 별도 회신번호 등록 없이 발신 가능).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

const bulk = vi.hoisted(() => vi.fn(async (_t: string[], rows: any[][], _u?: boolean, _c?: any, _o?: any) => rows.length));
const mysql = vi.hoisted(() => vi.fn(async (_sql: string, _p?: any[]) => ({})));
const boundedRun = vi.hoisted(() => async () => []);
vi.mock('../sms-queue', () => ({
  getAuthSmsTable: async () => 'SMSQ_AUTH_T',
  getTestSmsTables: async () => ['SMSQ_TEST_T', 'SMSQ_TEST_2'],
  bulkInsertSmsQueue: (...a: any[]) => (bulk as any)(...a),
}));
vi.mock('../../config/database', () => ({
  withBoundedMysql: async (_ms: number, work: (run: any) => Promise<any>) => work(boundedRun),
  mysqlQuery: (...a: any[]) => (mysql as any)(...a),
}));

import { platformSmsCallback, sendPlatformNotice, sendPlatformShortSms, sendTempPasswordSms } from '../sms-notice';

const SRC = join(__dirname, '..', '..');
/** src 의 테스트 아닌 .ts 파일 · 주석 줄 · 줄 끝 주석을 뺀 코드 */
function sourceFiles(): Array<{ file: string; code: string }> {
  const out: Array<{ file: string; code: string }> = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) { if (f !== '__tests__' && f !== 'node_modules') walk(p); continue; }
      if (!/\.ts$/.test(f) || /\.test\.ts$/.test(f)) continue;
      const code = readFileSync(p, 'utf8').split('\n')
        .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
        .map((l) => l.replace(/\s\/\/.*$/, ''))
        .join('\n');
      out.push({ file: relative(SRC, p).replace(/\\/g, '/'), code });
    }
  };
  walk(SRC);
  return out;
}
const filesMatching = (re: RegExp) => sourceFiles().filter((s) => re.test(s.code)).map((s) => s.file).sort();

describe('K1 ~ K4 발신번호 결정 자리 = CT 하나(기계 추출)', () => {
  it('K1 env 이름 · 대표번호 숫자를 코드로 쓰는 파일 = sms-notice.ts 하나', () => {
    expect(filesMatching(/SYSTEM_SMS_CALLBACK|18008125/)).toEqual(['utils/sms-notice.ts']);
  });

  it('K2 옛 입구(insertNoticeSms · getPlatformNoticeCallback) = 0', () => {
    expect(filesMatching(/\binsertNoticeSms\b|\bgetPlatformNoticeCallback\b/)).toEqual([]);
  });

  it('K3 문자 큐 원시 INSERT(dest_no, call_back …) = sms-queue · sms-notice 뿐', () => {
    expect(filesMatching(/\(dest_no, call_back/)).toEqual(['utils/sms-notice.ts', 'utils/sms-queue.ts']);
  });

  it('K4 bulkInsertSmsQueue 를 부르는 파일 = 고객 발송 셋 + CT', () => {
    const callers = sourceFiles()
      .filter((s) => /bulkInsertSmsQueue\(/.test(s.code.replace(/export async function bulkInsertSmsQueue\(/g, '')))
      .map((s) => s.file).sort();
    expect(callers).toEqual([
      'routes/campaigns.ts',              // AI 캠페인 · 직접발송(고객 발신번호)
      'utils/auto-campaign-worker.ts',    // 자동발송 본발송(고객 발신번호)
      'utils/direct-send-processor.ts',   // 예약 직접발송(고객 발신번호)
      'utils/sms-notice.ts',              // 한줄로 안내(대표번호)
    ]);
  });
});

describe('K5 sendPlatformNotice — 행 발신번호 = 대표번호 · 들어온 값 무시', () => {
  const saved = process.env.SYSTEM_SMS_CALLBACK;
  beforeEach(() => { bulk.mockClear(); delete process.env.SYSTEM_SMS_CALLBACK; });
  afterEach(() => { if (saved === undefined) delete process.env.SYSTEM_SMS_CALLBACK; else process.env.SYSTEM_SMS_CALLBACK = saved; });

  it('platformSmsCallback = env 숫자만 · 없으면 18008125', () => {
    expect(platformSmsCallback()).toBe('18008125');
    process.env.SYSTEM_SMS_CALLBACK = '1800-8125';
    expect(platformSmsCallback()).toBe('18008125');
    process.env.SYSTEM_SMS_CALLBACK = '';
    expect(platformSmsCallback()).toBe('18008125');
  });

  it('고객 번호 · 수신자 번호를 섞어 넣어도 행 call_back = 18008125 · 열한 칸 꼴 · 인증 라인 · 즉시 · 반환 = 적재 건수', async () => {
    const n = await sendPlatformNotice([
      { to: '01000000000', text: '반려 안내', title: '[알림톡 반려] 가을', companyId: 'c-1', callback: '0316326636', call_back: '01000000000' } as any,
      { to: '01000000001', text: '승인 요청', title: '[대행발송] 승인 요청', type: 'M', tag: 't', companyId: 'c-1', images: ['a.jpg', 'b.jpg'] },
    ]);
    expect(n).toBe(2);
    const [tables, rows, useNow] = bulk.mock.calls[0];
    expect(tables).toEqual(['SMSQ_AUTH_T']);
    expect(useNow).toBe(true);
    expect(rows).toEqual([
      ['01000000000', '18008125', '반려 안내', 'L', '[알림톡 반려] 가을', null, '', 'c-1', '', '', ''],
      ['01000000001', '18008125', '승인 요청', 'M', '[대행발송] 승인 요청', null, 't', 'c-1', 'a.jpg', 'b.jpg', ''],
    ]);
  });

  it('테스트 라인 = 테스트 그룹 첫 표 · 본문 · 제목 글자 정리 · ctx · 상한 연결 그대로', async () => {
    await sendPlatformNotice([{ to: '01000000000', text: '경보😊 본문', title: '알림🎉' }], { line: 'test', ctx: { companyId: 'c-9' } as any, boundedMs: 5000 });
    const [tables, rows, , ctx, opts] = bulk.mock.calls[0];
    expect(tables).toEqual(['SMSQ_TEST_T']);
    expect(rows[0][1]).toBe('18008125');
    expect(rows[0][2]).toBe('경보 본문');
    expect(rows[0][4]).toBe('알림');
    expect(ctx).toEqual({ companyId: 'c-9' });
    expect(opts.run).toBe(boundedRun);
  });

  it('빈 목록 = 적재 0 · 큐 호출 0', async () => {
    expect(await sendPlatformNotice([])).toBe(0);
    expect(bulk).not.toHaveBeenCalled();
  });
});

describe('K6 짧은 문자 · 임시 비밀번호 — 지금의 7칸 INSERT 글자 그대로 · 발신 = 대표번호', () => {
  const SQL = (t: string) => `INSERT INTO ${t} (dest_no, call_back, msg_contents, msg_type, sendreq_time, status_code, rsv1) VALUES (?, ?, ?, 'S', NOW(), 100, '1')`;
  beforeEach(() => { mysql.mockClear(); delete process.env.SYSTEM_SMS_CALLBACK; });

  it('인증 라인 · 테스트 라인 · 번호 숫자만 · env 없어도 보냄', async () => {
    await sendPlatformShortSms('010-0000-0000', '[한줄로] 인증번호 123456', 'auth');
    await sendPlatformShortSms('01000000001', '[한줄로] 조치 안내', 'test');
    expect(mysql.mock.calls[0]).toEqual([SQL('SMSQ_AUTH_T'), ['01000000000', '18008125', '[한줄로] 인증번호 123456']]);
    expect(mysql.mock.calls[1]).toEqual([SQL('SMSQ_TEST_T'), ['01000000001', '18008125', '[한줄로] 조치 안내']]);
  });

  it('적재 오류는 던진다(로그인 인증이 조용히 실패하지 않게)', async () => {
    mysql.mockRejectedValueOnce(new Error('mysql down'));
    await expect(sendPlatformShortSms('01000000000', 'x', 'auth')).rejects.toThrow('mysql down');
  });

  it('임시 비밀번호 = 테스트 라인 · 문장 글자 그대로(관리 · 슈퍼관리자 두 화면이 같은 함수)', async () => {
    await sendTempPasswordSms('010-1234-5678', 'Ab12Cd34');
    expect(mysql.mock.calls[0]).toEqual([
      SQL('SMSQ_TEST_T'),
      ['01012345678', '18008125', '[Target-UP] 임시 비밀번호: Ab12Cd34\n최초 로그인 시 비밀번호 변경이 필요합니다.'],
    ]);
    for (const f of ['routes/admin.ts', 'routes/manage-users.ts']) {
      const s = readFileSync(join(SRC, f), 'utf8');
      expect(s, f).toContain('sendTempPasswordSms(');
      expect(s, f).not.toContain('임시 비밀번호: ${');
    }
  });
});
