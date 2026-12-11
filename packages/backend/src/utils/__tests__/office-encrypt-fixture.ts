// replaces: none
/**
 * ★ 2026-12-10 C183 시험 공용 — Agile(Excel 2010+) 암호 파일을 만든다(시험 전용 · 운영 코드 0).
 */
import { createCipheriv, createHash, createHmac, randomBytes } from 'crypto';
import * as XLSX from 'xlsx';

const H = (...p: Buffer[]) => createHash('sha512').update(Buffer.concat(p)).digest();
const le32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n, 0); return b; };
const enc = (key: Buffer, iv: Buffer, data: Buffer) => {
  const c = createCipheriv(`aes-${key.length * 8}-cbc`, key, iv);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(data), c.final()]);
};
const pad16 = (b: Buffer) => (b.length % 16 === 0 ? b : Buffer.concat([b, Buffer.alloc(16 - (b.length % 16))]));

export interface EncOpts { spinCount?: number; xml?: (x: string) => string; tamper?: (pkg: Buffer) => Buffer }

/** 시험용 Agile 암호기(SHA-512 · AES-256 · Excel 과 같은 짜임) */
export function encryptAgile(plain: Buffer, password: string, o: EncOpts = {}): Buffer {
  const spin = o.spinCount ?? 1000;
  const kdSalt = randomBytes(16);
  const ekSalt = randomBytes(16);
  const secret = randomBytes(32);
  const segs: Buffer[] = [];
  for (let off = 0, seg = 0; off < plain.length; off += 4096, seg++) {
    segs.push(enc(secret, H(kdSalt, le32(seg)).subarray(0, 16), pad16(plain.subarray(off, off + 4096))));
  }
  const size = Buffer.alloc(8);
  size.writeBigUInt64LE(BigInt(plain.length), 0);
  let pkg = Buffer.concat([size, ...segs]);
  let h = H(ekSalt, Buffer.from(password, 'utf16le'));
  for (let i = 0; i < spin; i++) h = H(le32(i), h);
  const k = (hex: string) => H(h, Buffer.from(hex, 'hex')).subarray(0, 32);
  const vIn = randomBytes(16);
  const hmacKey = randomBytes(64);
  const hmacVal = createHmac('sha512', hmacKey).update(pkg).digest();
  if (o.tamper) pkg = o.tamper(pkg);
  const attrs = 'blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512"';
  let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
    + '<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password">'
    + `<keyData saltSize="16" ${attrs} saltValue="${kdSalt.toString('base64')}"/>`
    + `<dataIntegrity encryptedHmacKey="${enc(secret, H(kdSalt, Buffer.from('5fb2ad010cb9e1f6', 'hex')).subarray(0, 16), hmacKey).toString('base64')}" `
    + `encryptedHmacValue="${enc(secret, H(kdSalt, Buffer.from('a0677f02b22c8433', 'hex')).subarray(0, 16), hmacVal).toString('base64')}"/>`
    + '<keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password">'
    + `<p:encryptedKey spinCount="${spin}" saltSize="16" ${attrs} saltValue="${ekSalt.toString('base64')}" `
    + `encryptedVerifierHashInput="${enc(k('fea7d2763b4b9e79'), ekSalt, vIn).toString('base64')}" `
    + `encryptedVerifierHashValue="${enc(k('d7aa0f6d3061344e'), ekSalt, H(vIn)).toString('base64')}" `
    + `encryptedKeyValue="${enc(k('146e0be7abacd0d6'), ekSalt, secret).toString('base64')}"/>`
    + '</keyEncryptor></keyEncryptors></encryption>';
  if (o.xml) xml = o.xml(xml);
  const head = Buffer.alloc(8);
  head.writeUInt16LE(4, 0); head.writeUInt16LE(4, 2); head.writeUInt32LE(0x40, 4);
  const cfb = XLSX.CFB.utils.cfb_new();
  XLSX.CFB.utils.cfb_add(cfb, '/EncryptionInfo', Buffer.concat([head, Buffer.from(xml, 'utf8')]));
  XLSX.CFB.utils.cfb_add(cfb, '/EncryptedPackage', pkg);
  return Buffer.from(XLSX.CFB.write(cfb, { type: 'buffer' }));
}
