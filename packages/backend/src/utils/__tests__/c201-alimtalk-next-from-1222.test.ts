/**
 * C201 ② 알림톡이 실패하면 나갈 문자의 회신번호 (2026-12-22 서수란 접수 cmxpnod2l0nnwjn15imiht40c · 설계서 §6 C1 · C2)
 *
 * 옛: 화면이 번호 목록의 첫 번호를 굳혀 보내 매장마다 번호가 다른 고객사도 대표 번호로만 나갔다.
 * 못 박는 것: ① 화면은 고른 번호 CT(alimtalkNextSender)로만 싣는다 · 저장은 한 번에 네 값
 *            ② 수신자별 = 등록된 번호는 자기 번호 · 비었거나 등록 안 된 번호는 공통 번호 · 사람은 빠지지 않는다.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

vi.mock('../../config/database', () => ({
  query: vi.fn(async (sql: string) => ({ rows: /FROM sender_numbers/.test(sql) ? [{ phone: '02-555-1234' }, { phone: '0315551234' }] : [] })),
  mysqlQuery: vi.fn(async () => []),
  pool: { connect: vi.fn() },
}));
vi.mock('../sms-queue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../sms-queue')>();
  return { ...actual, insertAlimtalkQueue: vi.fn(async (_tables: string[], rows: any[]) => rows.length) };
});

import { insertAlimtalkQueue } from '../sms-queue';
import { processSendChunk, type SendChunkParams } from '../direct-send-processor';
import { keepRegisteredCallbacks } from '../callback-filter';
import { alimtalkNextSender, nextFromColumns, nextFromOfColumn, rowNextCallback } from '../../../../frontend/src/utils/alimtalk-next-from';

const front = (rel: string) => readFileSync(join(__dirname, '../../../../frontend/src', rel), 'utf8').replace(/\r\n/g, '\n');
const NUMBERS = [{ phone: '02-555-1234' }, { phone: '0315551234' }];

const load = async (fallbackIndividualCallback: boolean, callbacks: Array<string | null>) => {
  const ins = insertAlimtalkQueue as unknown as ReturnType<typeof vi.fn>;
  ins.mockClear();
  const raw = callbacks.map((callback, i) => ({ phone: `0100000000${i}`, sendTime: '', callback }));
  const recipients = fallbackIndividualCallback ? await keepRegisteredCallbacks(raw, 'c-1') : raw;
  const params: SendChunkParams = {
    companyId: 'c-1', campaignId: 'camp-1', companyTables: ['SMSQ_SEND_1'], recipients, directFieldMappings: {},
    sendChannel: 'alimtalk', msgType: 'LMS', message: '안내입니다', subject: '', callback: '02-555-1234',
    useIndividualCallback: false, fallbackIndividualCallback, finalIsAd: false, opt080: '', mmsImagePaths: [],
    useNow: true, scheduled: false, alimtalkTemplateCode: 'T1', alimtalkVariableMap: {},
    alimtalkNextType: 'L', alimtalkNextContents: '', alimtalkNextSubject: '안내',
  };
  const r = await processSendChunk(params);
  return { sent: r.sentCount, callbacks: ins.mock.calls[0][1].map((x: any) => x.callback) };
};

describe('C2 — 적재 행의 회신번호', () => {
  it('수신자별: 등록 번호 = 자기 번호 · 빈 값 · 미등록 = 공통 번호 · 사람 수 그대로', async () => {
    expect(await load(true, ['0315551234', null, '0325551234'])).toEqual({ sent: 3, callbacks: ['0315551234', '025551234', '025551234'] });
  });
  it('수신자별이 아니면 명단에 번호가 실려 있어도 공통 번호(종전)', async () => {
    expect(await load(false, ['0315551234', null])).toEqual({ sent: 2, callbacks: ['025551234', '025551234'] });
  });
});

describe('C1 — 화면이 싣는 값', () => {
  it('손대지 않으면 첫 번호(종전) · 고르면 그 번호 · 수신자별이면 공통 번호 + 표시', () => {
    expect(alimtalkNextSender('', NUMBERS)).toEqual({ callback: '02-555-1234', fallbackIndividualCallback: false });
    expect(alimtalkNextSender('0315551234', NUMBERS)).toEqual({ callback: '0315551234', fallbackIndividualCallback: false });
    expect(alimtalkNextSender(nextFromOfColumn('매장전화'), NUMBERS)).toEqual({ callback: '02-555-1234', fallbackIndividualCallback: true });
    expect(alimtalkNextSender('', [])).toEqual({ callback: '', fallbackIndividualCallback: false });
  });
  it('수신자별로 고를 수 있는 칸 = 전화번호 칸만 · 받는 번호와 같은 칸은 뺀다', () => {
    const rows = [
      { phone: '01000000001', 휴대폰: '010-0000-0001', 매장전화: '02-555-1234', 이름: '가' },
      { phone: '01000000002', 휴대폰: '010-0000-0002', 매장전화: '', 이름: '나' },
    ];
    expect(nextFromColumns(rows, ['휴대폰', '매장전화', '이름'], (k) => k)).toEqual([{ key: '매장전화', label: '매장전화', count: 1 }]);
    expect(rowNextCallback(rows[0], '매장전화')).toBe('025551234');
    expect(rowNextCallback({ 매장전화: '0'.repeat(21) }, '매장전화')).toBeNull();   // 준비분 번호 칸(20자)을 넘기면 서버가 그 사람을 뺀다
  });
  it('확정 요청 두 길이 CT 로만 싣고 첫 번호를 굳히지 않는다 · 저장은 한 번에 네 값', () => {
    const dash = front('pages/Dashboard.tsx');
    expect(dash.match(/alimtalkNextSender\(alimtalkNextFrom, callbackNumbers\)/g)).toHaveLength(2);
    expect(dash).not.toMatch(/callback:[^\n]*callbackNumbers\[0\]/);
    const modal = front('components/AlimtalkSendModal.tsx');
    expect(modal).toMatch(/ch\.setNextAll\(\{ nextType: [^\n]*nextContents: v\.contents, nextSubject: v\.title, nextFrom: v\.from \|\| '' \}\)/);
  });

  it('알림톡은 문자용 개별 회신번호 축을 타지 않는다 — 확정 · 즉시 두 라우트가 판정 · 저장에 정리한 값만 쓴다', () => {
    const src = readFileSync(join(__dirname, '../../routes/campaigns.ts'), 'utf8').replace(/\r\n/g, '\n');
    for (const [name, end] of [['commitIndividualCallback', '\nrouter.'], ['directIndividualCallback', '// ★ CT-08: 개별회신번호 필터링']] as const) {
      const from = src.indexOf(`const ${name} = !!useIndividualCallback && `);
      expect(from, name).toBeGreaterThan(0);
      const body = src.slice(from + `const ${name} = !!useIndividualCallback`.length, src.indexOf(end, from));
      // 정리한 뒤로 원래 값을 다시 읽지 않는다(객체 칸 이름 `useIndividualCallback:` 은 값이 아니다)
      expect(body.match(/\buseIndividualCallback\b(?!:)/g) || [], name).toEqual([]);
    }
    expect(src).toMatch(/if \(directIndividualCallback\) \{\n\s*\/\/ D91/);
  });
});
