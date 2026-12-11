/**
 * ★ CT: 암호 걸린 오피스 파일(엑셀) 풀기 — 2026-12-10 시세이도 접수 · 설계서 docs/2026-12-10-agency-mail-locked-excel-design.md §3-1
 *
 * 순수 함수 · DB 0 · 의존 추가 0(이미 깔린 xlsx 의 CFB 읽기 + Node crypto).
 * 푸는 방식 = MS-OFFCRYPTO Agile(2.3.4.10 ~ 2.3.4.15 · Excel 2010 이후 기본 암호) 하나. 그 밖(Standard · RC4 · DRM) = 'unsupported'.
 *
 * 쓰는 자리
 *   - officeEncryptionInfo = 본 프로세스(잠김 판정 · 앞 8바이트가 CFB 서명일 때만 목차를 읽는다 · 실측 13.4MB 22 ~ 27ms)
 *   - unlockOffice · verifyOfficePassword = 자식 프로세스(workers/agency-parse-child.ts · 10만 회 해시를 본 프로세스에서 돌리지 않는다)
 * ⛔ 암호 글자를 로그 · 예외 문구에 싣지 않는다.
 */
import { createDecipheriv, createHash, createHmac, timingSafeEqual } from 'crypto';
import * as XLSX from 'xlsx';

const CFB_SIGNATURE = Buffer.from('d0cf11e0a1b11ae1', 'hex');
/** 블록 키(MS-OFFCRYPTO 2.3.4.11 · 2.3.4.14) */
const BLOCK_VERIFIER_INPUT = Buffer.from('fea7d2763b4b9e79', 'hex');
const BLOCK_VERIFIER_VALUE = Buffer.from('d7aa0f6d3061344e', 'hex');
const BLOCK_KEY_VALUE = Buffer.from('146e0be7abacd0d6', 'hex');
const BLOCK_HMAC_KEY = Buffer.from('5fb2ad010cb9e1f6', 'hex');
const BLOCK_HMAC_VALUE = Buffer.from('a0677f02b22c8433', 'hex');
const SEGMENT = 4096;
/** 파일이 적은 반복 수 상한(정상 = 100,000 · 이보다 크면 한 후보에 몇 초가 걸린다) */
export const MAX_SPIN_COUNT = 1_000_000;
/** 후보 암호 길이(Excel 상한 255) */
export const MAX_PASSWORD_LENGTH = 255;

const HASHES: Record<string, { name: string; size: number }> = {
  SHA1: { name: 'sha1', size: 20 },
  SHA256: { name: 'sha256', size: 32 },
  SHA384: { name: 'sha384', size: 48 },
  SHA512: { name: 'sha512', size: 64 },
};

interface KeyPart { salt: Buffer; hash: { name: string; size: number }; keyBits: number; blockSize: number }
interface AgileInfo {
  keyData: KeyPart;
  hmacKey: Buffer;
  hmacValue: Buffer;
  key: KeyPart & { spinCount: number; saltSize: number; verifierInput: Buffer; verifierValue: Buffer; keyValue: Buffer };
}

export type UnlockResult = { kind: 'open'; index: number; plain: Buffer } | { kind: 'nomatch' } | { kind: 'unsupported' };

const isCfb = (buf: Buffer): boolean => Buffer.isBuffer(buf) && buf.length >= 8 && buf.subarray(0, 8).equals(CFB_SIGNATURE);

function readCfb(buf: Buffer): any | null {
  try { return XLSX.CFB.read(buf, { type: 'buffer' }); } catch { return null; }
}

function stream(cfb: any, name: string): Buffer | null {
  try {
    const e = XLSX.CFB.find(cfb, name);
    return e && e.content ? Buffer.from(e.content) : null;
  } catch {
    return null;
  }
}

/** 잠긴 오피스 파일이면 /EncryptionInfo 바이트 · 아니면 null(CFB 서명이 아니면 읽기 0 · 목차 읽기 예외 = null) */
export function officeEncryptionInfo(buf: Buffer): Buffer | null {
  if (!isCfb(buf)) return null;
  const cfb = readCfb(buf);
  return cfb ? stream(cfb, '/EncryptionInfo') : null;
}

function attrs(tag: string): Record<string, string> {
  const o: Record<string, string> = {};
  tag.replace(/([\w:]+)="([^"]*)"/g, (_m, k: string, v: string) => { o[k] = v; return ''; });
  return o;
}

const b64 = (v: string | undefined): Buffer | null => {
  if (!v || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return null;
  return Buffer.from(v, 'base64');
};

function keyPart(a: Record<string, string>): KeyPart | null {
  const hash = HASHES[String(a.hashAlgorithm || '').toUpperCase()];
  const keyBits = Number(a.keyBits);
  const blockSize = Number(a.blockSize);
  const salt = b64(a.saltValue);
  if (!hash || !salt || salt.length === 0) return null;
  if (String(a.cipherAlgorithm || '').toUpperCase() !== 'AES') return null;
  if (a.cipherChaining !== 'ChainingModeCBC') return null;
  if (![128, 192, 256].includes(keyBits) || blockSize !== 16) return null;
  if (a.hashSize !== undefined && Number(a.hashSize) !== hash.size) return null;
  return { salt, hash, keyBits, blockSize };
}

/** /EncryptionInfo → Agile 칸 · 풀 수 없는 방식 = null */
export function readAgileInfo(info: Buffer): AgileInfo | null {
  if (!Buffer.isBuffer(info) || info.length < 9) return null;
  if (info.readUInt16LE(0) !== 4 || info.readUInt16LE(2) !== 4) return null;   // 판 4.4 = Agile
  const xml = info.subarray(8).toString('utf8');
  const kdTag = xml.match(/<keyData\s[^>]*>/);
  const diTag = xml.match(/<dataIntegrity\s[^>]*>/);
  if (!kdTag || !diTag) return null;
  const keyData = keyPart(attrs(kdTag[0]));
  const di = attrs(diTag[0]);
  const hmacKey = b64(di.encryptedHmacKey);
  const hmacValue = b64(di.encryptedHmacValue);
  if (!keyData || !hmacKey || !hmacValue) return null;
  // 암호 키 암호기(인증서 암호기는 spinCount 가 없다)
  const tags = xml.match(/<(?:[A-Za-z][\w.-]*:)?encryptedKey\s[^>]*>/g) || [];
  for (const t of tags) {
    const a = attrs(t);
    if (a.spinCount === undefined || a.encryptedVerifierHashInput === undefined) continue;
    const part = keyPart(a);
    const spinCount = Number(a.spinCount);
    const verifierInput = b64(a.encryptedVerifierHashInput);
    const verifierValue = b64(a.encryptedVerifierHashValue);
    const keyValue = b64(a.encryptedKeyValue);
    if (!part || !verifierInput || !verifierValue || !keyValue) return null;
    if (!Number.isInteger(spinCount) || spinCount < 0 || spinCount > MAX_SPIN_COUNT) return null;
    if (part.keyBits !== keyData.keyBits) return null;
    const saltSize = a.saltSize !== undefined ? Number(a.saltSize) : part.salt.length;
    if (!Number.isInteger(saltSize) || saltSize <= 0 || saltSize > part.salt.length) return null;
    return { keyData, hmacKey, hmacValue, key: { ...part, spinCount, saltSize, verifierInput, verifierValue, keyValue } };
  }
  return null;
}

const fit = (b: Buffer, n: number, pad: number): Buffer => (b.length >= n ? b.subarray(0, n) : Buffer.concat([b, Buffer.alloc(n - b.length, pad)]));

function aesCbc(key: Buffer, iv: Buffer, data: Buffer): Buffer | null {
  if (data.length === 0 || data.length % 16 !== 0) return null;
  try {
    const d = createDecipheriv(`aes-${key.length * 8}-cbc`, key, iv);
    d.setAutoPadding(false);
    return Buffer.concat([d.update(data), d.final()]);
  } catch {
    return null;
  }
}

const digest = (name: string, ...parts: Buffer[]): Buffer => {
  const h = createHash(name);
  for (const p of parts) h.update(p);
  return h.digest();
};

/** 암호 → 비밀 키(틀린 암호 = null) */
function secretKeyFor(ag: AgileInfo, password: string): Buffer | null {
  const k = ag.key;
  const name = k.hash.name;
  let h = digest(name, k.salt, Buffer.from(password, 'utf16le'));
  const it = Buffer.alloc(4);
  for (let i = 0; i < k.spinCount; i++) { it.writeUInt32LE(i, 0); h = digest(name, it, h); }
  const keyLen = k.keyBits / 8;
  const derive = (block: Buffer) => fit(digest(name, h, block), keyLen, 0x36);
  const iv = fit(k.salt, k.blockSize, 0x36);
  const vIn = aesCbc(derive(BLOCK_VERIFIER_INPUT), iv, k.verifierInput);
  const vVal = aesCbc(derive(BLOCK_VERIFIER_VALUE), iv, k.verifierValue);
  if (!vIn || !vVal || vVal.length < k.hash.size || vIn.length < k.saltSize) return null;
  const want = digest(name, vIn.subarray(0, k.saltSize));
  if (!timingSafeEqual(want, vVal.subarray(0, k.hash.size))) return null;
  const secret = aesCbc(derive(BLOCK_KEY_VALUE), iv, k.keyValue);
  return secret && secret.length >= keyLen ? secret.subarray(0, keyLen) : null;
}

/** 링크용 · 머리만으로 맞는 암호인가(풀 수 없는 방식 = 'unsupported') */
export function verifyOfficePassword(info: Buffer, password: string): boolean | 'unsupported' {
  const ag = readAgileInfo(info);
  if (!ag) return 'unsupported';
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) return false;
  return secretKeyFor(ag, password) !== null;
}

/** 비밀 키로 패키지 풀기 + 온전함(HMAC) · 실패 = null */
function openPackage(ag: AgileInfo, secret: Buffer, pkg: Buffer): Buffer | null {
  const kd = ag.keyData;
  if (pkg.length < 8 + kd.blockSize) return null;
  const size = pkg.readBigUInt64LE(0);
  if (size > BigInt(pkg.length - 8)) return null;
  // 온전함 먼저(틀린 패키지를 풀지 않는다)
  const hmacKeyIv = fit(digest(kd.hash.name, kd.salt, BLOCK_HMAC_KEY), kd.blockSize, 0x36);
  const hmacValIv = fit(digest(kd.hash.name, kd.salt, BLOCK_HMAC_VALUE), kd.blockSize, 0x36);
  const hk = aesCbc(secret, hmacKeyIv, ag.hmacKey);
  const hv = aesCbc(secret, hmacValIv, ag.hmacValue);
  if (!hk || !hv || hk.length < kd.hash.size || hv.length < kd.hash.size) return null;
  const mac = createHmac(kd.hash.name, hk.subarray(0, kd.hash.size)).update(pkg).digest();
  if (!timingSafeEqual(mac, hv.subarray(0, kd.hash.size))) return null;
  const out: Buffer[] = [];
  const idx = Buffer.alloc(4);
  for (let off = 8, seg = 0; off < pkg.length; off += SEGMENT, seg++) {
    idx.writeUInt32LE(seg, 0);
    const iv = fit(digest(kd.hash.name, kd.salt, idx), kd.blockSize, 0x36);
    const part = aesCbc(secret, iv, pkg.subarray(off, Math.min(off + SEGMENT, pkg.length)));
    if (!part) return null;
    out.push(part);
  }
  return Buffer.concat(out).subarray(0, Number(size));
}

/**
 * 후보 암호를 차례로 넣어 본다(자식 프로세스에서 부른다).
 *   open = 그 후보 순번 · 푼 바이트 / nomatch = 맞는 후보 없음 / unsupported = 풀 수 없는 방식 · 맞는 암호인데 패키지 온전함이 틀림
 */
export function unlockOffice(buf: Buffer, candidates: string[]): UnlockResult {
  if (!isCfb(buf)) return { kind: 'unsupported' };
  const cfb = readCfb(buf);
  const info = cfb ? stream(cfb, '/EncryptionInfo') : null;
  const pkg = cfb ? stream(cfb, '/EncryptedPackage') : null;
  const ag = info ? readAgileInfo(info) : null;
  if (!ag || !pkg) return { kind: 'unsupported' };
  for (let i = 0; i < candidates.length; i++) {
    const pw = candidates[i];
    if (typeof pw !== 'string' || pw.length === 0 || pw.length > MAX_PASSWORD_LENGTH) continue;
    const secret = secretKeyFor(ag, pw);
    if (!secret) continue;
    const plain = openPackage(ag, secret, pkg);
    return plain ? { kind: 'open', index: i, plain } : { kind: 'unsupported' };
  }
  return { kind: 'nomatch' };
}
