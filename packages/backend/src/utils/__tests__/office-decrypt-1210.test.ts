/**
 * ★ 2026-12-10 잠긴(암호) 엑셀 풀기 CT · 봉인(설계서 docs/2026-12-10-agency-mail-locked-excel-design.md §3-1 · §3-7 · §7 시험 1 · 2 · 4).
 * 합성 파일 = office-encrypt-fixture.ts 의 시험용 Agile 암호기(MS-OFFCRYPTO 2.3.4.10 ~ 2.3.4.15 그대로)로 잠근다 · 번호는 도달 불가 합성 값.
 * 실물 = Excel 이 만든 회사 자체 문서(2017 HTTP 연동 매뉴얼 · 고객 데이터 0)가 이 PC 에 있을 때만 돈다(저장소에 넣지 않는다).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomBytes } from 'crypto';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import * as XLSX from 'xlsx';
import { officeEncryptionInfo, unlockOffice, verifyOfficePassword, readAgileInfo, MAX_SPIN_COUNT } from '../office-decrypt';
import { planAgencyWorkbook } from '../agency-send-workbook';
import { encryptAgile } from './office-encrypt-fixture';

/** 시세이도 꼴(시트 이름 = 날짜 · 요청서 + 명단) */
function shiseidoBook(): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    [null, '구 분', '내 용'],
    [null, '브랜드명 (과금부서)', 'NARS'],
    [null, '발송날짜 및 시간', '11/10 (화) 오후 5시'],
    [null, '메시지 제목\n(LMS,MMS만 해당)', '(광고) 메이크업쇼'],
    [null, '메시지 내용', '합성 문안'],
  ]), '11.10');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['고객번호', '고객명', '휴대폰번호', '소속 매장'],
    ['A1', '가', '010-0000-0001', '본점'],
    ['A2', '나', '010-0000-0002', '본점'],
  ]), '11.10 발송');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('officeEncryptionInfo — 잠김 판정', () => {
  it('잠긴 파일 = 머리 바이트 · zip(xlsx) · 잠기지 않은 옛 xls · 깨진 CFB = null', () => {
    const plain = shiseidoBook();
    expect(officeEncryptionInfo(encryptAgile(plain, 'pw'))).not.toBeNull();
    expect(officeEncryptionInfo(plain)).toBeNull();
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a']]), 'S');
    const xls = XLSX.write(wb, { type: 'buffer', bookType: 'xls' }) as Buffer;
    expect(xls.subarray(0, 4).toString('hex')).toBe('d0cf11e0');
    expect(officeEncryptionInfo(xls)).toBeNull();
    expect(officeEncryptionInfo(Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), randomBytes(600)]))).toBeNull();
    expect(officeEncryptionInfo(Buffer.alloc(3))).toBeNull();
  });
});

describe('unlockOffice — 풀기', () => {
  it('왕복: 맞는 후보 순번 · 푼 바이트 = 원본 · 시세이도 꼴 판정 = 짝', () => {
    const plain = shiseidoBook();
    const r = unlockOffice(encryptAgile(plain, '!@Nars202611'), ['!@Nars20261', '!@NARS202611', '!@Nars202611']);
    expect(r.kind).toBe('open');
    if (r.kind !== 'open') return;
    expect(r.index).toBe(2);
    expect(r.plain.equals(plain)).toBe(true);
    expect(planAgencyWorkbook(r.plain)).toEqual({ kind: 'pairs', pairs: [{ formSheet: '11.10', listSheet: '11.10 발송' }] });
  });
  it('틀린 후보만 · 후보 0 · 빈 글자 · 256자 = nomatch', () => {
    const buf = encryptAgile(shiseidoBook(), 'right');
    expect(unlockOffice(buf, ['wrong', 'Right'])).toEqual({ kind: 'nomatch' });
    expect(unlockOffice(buf, [])).toEqual({ kind: 'nomatch' });
    expect(unlockOffice(buf, ['', 'x'.repeat(256)])).toEqual({ kind: 'nomatch' });
  });
  it('맞는 암호인데 패키지 한 바이트 바뀜 = HMAC 틀림 = unsupported', () => {
    const buf = encryptAgile(shiseidoBook(), 'pw', { tamper: (p) => { const c = Buffer.from(p); c[c.length - 1] ^= 0xff; return c; } });
    expect(unlockOffice(buf, ['pw'])).toEqual({ kind: 'unsupported' });
  });
  it('반복 수 상한 넘음 · 깨진 XML · dataIntegrity 없음 · 잠기지 않은 파일 = unsupported', () => {
    const plain = shiseidoBook();
    const over = encryptAgile(plain, 'pw', { xml: (x) => x.replace('spinCount="1000"', `spinCount="${MAX_SPIN_COUNT + 1}"`) });
    expect(unlockOffice(over, ['pw'])).toEqual({ kind: 'unsupported' });
    expect(unlockOffice(encryptAgile(plain, 'pw', { xml: (x) => x.replace('<keyData', '<keyDataX') }), ['pw'])).toEqual({ kind: 'unsupported' });
    expect(unlockOffice(encryptAgile(plain, 'pw', { xml: (x) => x.replace(/<dataIntegrity[^>]*>/, '') }), ['pw'])).toEqual({ kind: 'unsupported' });
    expect(unlockOffice(plain, ['pw'])).toEqual({ kind: 'unsupported' });
  });
});

describe('verifyOfficePassword — 링크 확인(머리만)', () => {
  it('맞음 true · 틀림 false · 풀 수 없는 머리 unsupported', () => {
    const info = officeEncryptionInfo(encryptAgile(shiseidoBook(), '!@Sh202612'))!;
    expect(verifyOfficePassword(info, '!@Sh202612')).toBe(true);
    expect(verifyOfficePassword(info, '!@Sh202611')).toBe(false);
    expect(verifyOfficePassword(info, '')).toBe(false);
    expect(verifyOfficePassword(Buffer.from([3, 0, 2, 0, 0, 0, 0, 0, 1]), 'x')).toBe('unsupported');
    expect(readAgileInfo(info)?.key.spinCount).toBe(1000);
  });
});

describe('실물(Excel 이 만든 Agile 표본 · 이 PC 에 있을 때만)', () => {
  const dir = 'C:/Users/ceo/projects/gabia-event-admin/event/libs/invitoMsg/doc/ref';
  const name = existsSync(dir) ? readdirSync(dir).find((n) => n.startsWith('20170409-HTTP') && n.endsWith('9328.xlsx')) : undefined;
  it.skipIf(!name)('2017 HTTP 연동 매뉴얼(암호 9328) = 열림 · zip 서명 · 틀린 암호 nomatch', () => {
    const buf = readFileSync(join(dir, name!));
    const r = unlockOffice(buf, ['9329', '9328']);
    expect(r.kind).toBe('open');
    if (r.kind === 'open') { expect(r.index).toBe(1); expect(r.plain.subarray(0, 2).toString()).toBe('PK'); }
    expect(unlockOffice(buf, ['9329'])).toEqual({ kind: 'nomatch' });
  });
});

describe('sealSecretAlways — 늘 새로 봉인', () => {
  let box: typeof import('../secret-box');
  beforeAll(async () => {
    process.env.CDP_SECRET_BOX_KEY = randomBytes(32).toString('hex');
    box = await import('../secret-box');
  });
  it('접두사로 시작하는 평문도 봉인 · openSecret 왕복 · 같은 값도 매번 다른 봉인', () => {
    const a = box.sealSecretAlways('enc:v1:abc');
    expect(a).not.toBe('enc:v1:abc');
    expect(box.openSecret(a)).toBe('enc:v1:abc');
    expect(box.sealSecretAlways('!@Nars{YYYYMM}')).not.toBe(box.sealSecretAlways('!@Nars{YYYYMM}'));
    expect(box.openSecret(box.sealSecretAlways('!@Nars{YYYYMM}'))).toBe('!@Nars{YYYYMM}');
  });
});
