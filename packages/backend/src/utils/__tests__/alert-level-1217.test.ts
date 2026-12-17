/**
 * 경보 등급표 계약(★2026-12-17 경보 정리 A안 · 설계서 docs/2026-12-17-alert-digest-design.md §6 T1 · T2)
 *   T1 = 소스에서 경보 종류를 기계로 뽑아(sendSystemAlert 의 dedupKey 글자 · alertPassFailures 류의 pass 이름) 모두 등급표에 줄이 있는가.
 *        새 경보가 등급 없이 들어오면 빨강(표에 없으면 운영에서는 급함으로 가지만, 정보성이 문자로 새는 것을 막으려면 표에 둔다).
 *   T2 = 종류 뽑기 · 기본값.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { alertKindOf, alertLevelOf, digestPlaceOf, isAlertKindListed, ALERT_LEVEL } from '../alert-level';

const SRC = join(__dirname, '..', '..');
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === '__tests__' || n === 'node_modules') return [];
    return statSync(p).isDirectory() ? walk(p) : /\.ts$/.test(n) ? [p] : [];
  });
}

/** 소스의 경보 종류(이번 조사와 같은 정규식 · 동적 키 'pass:${pass}' 한 곳은 빼고) */
function sourceKinds(): Array<{ key: string; at: string }> {
  const out: Array<{ key: string; at: string }> = [];
  const dk = /dedupKey:\s*[`'"]([^`'"$]+)/;
  const pk = /\bpass:\s*[`'"]([^`'"$]+)/;
  for (const f of walk(SRC)) {
    const lines = readFileSync(f, 'utf8').split('\n');
    lines.forEach((l, i) => {
      const m = dk.exec(l);
      if (m) out.push({ key: m[1].replace(/:+$/, ''), at: `${f.slice(SRC.length + 1)}:${i + 1}` });
      if (/\b(alertPassFailures|persistPassFailures|queuePassFailures)\(/.test(l)) {
        for (const x of lines.slice(i, i + 3)) {
          const p = pk.exec(x);
          if (p) { out.push({ key: `pass:${p[1].replace(/:+$/, '')}`, at: `${f.slice(SRC.length + 1)}:${i + 1}` }); break; }
        }
      }
    });
  }
  return out.filter((k) => k.key !== 'pass');
}

describe('T1 등급표 = 소스의 경보 종류 전부', () => {
  const kinds = sourceKinds();
  it('뽑기가 죽지 않았다(알려진 종류가 있다)', () => {
    const keys = kinds.map((k) => k.key);
    expect(keys).toEqual(expect.arrayContaining(['agent-down', 'refund-invariant', 'mall-silence', 'pass:bito-template-sync', 'pass:credit-close', 'journey-set-']));
    expect(kinds.length).toBeGreaterThan(80);
  });
  it('모든 종류가 표에 있다', () => {
    const missing = kinds.filter((k) => !isAlertKindListed(k.key)).map((k) => `${k.key} (${k.at})`);
    expect(missing).toEqual([]);
  });
});

describe('T2 종류 뽑기 · 등급', () => {
  it('pass 경보 = pass:이름(뒤 꼬리 무시) · 그 밖 = 첫 : 앞', () => {
    expect(alertKindOf('pass:credit-release:operator-send')).toBe('pass:credit-release');
    expect(alertKindOf('agent-down:ff405f49:1796281020099')).toBe('agent-down');
    expect(alertKindOf('queue-delay:a,b')).toBe('queue-delay');
    expect(alertKindOf('inapp-bake:chrome')).toBe('inapp-bake');
  });
  it('표에 없는 종류 = 급함 · 접두 줄 = 가장 긴 접두', () => {
    expect(alertLevelOf('brand-new-alert:x')).toBe('urgent');
    expect(isAlertKindListed('brand-new-alert:x')).toBe(false);
    expect(alertLevelOf('pass:credit-miss')).toBe('urgent');
    expect(alertLevelOf('journey-set-abc')).toBe('digest');
    expect(digestPlaceOf('journey-set-abc')).toEqual({ group: 'cleanup', todo: false });
  });
  it('돈 · 발송 · 백업 류 = 급함 · 싱크 · 자사몰 · 템플릿 연결 · 셸 점검 = 묶음 · 감시 = 급함(지정 번호라 등급을 묻지 않음)', () => {
    for (const k of ['refund-invariant:c', 'queue-delay:a', 'pay-db:ingest-stall', 'agency-mail-login-fail', 'pass:credit-release:x', 'watch:psy5868', 'system-alert-pending-ddl', 'alert-digest-ddl']) {
      expect(alertLevelOf(k), k).toBe('urgent');
    }
    expect(digestPlaceOf('agent-down:a:1')).toEqual({ group: 'sync', todo: true });
    expect(digestPlaceOf('gtm-auth-error')).toEqual({ group: 'template', todo: true });   // 설계서 §3-2 표(Codex 1R #4)
    expect(digestPlaceOf('mall-silence:x')).toEqual({ group: 'mall', todo: true });
    expect(digestPlaceOf('pass:bito-template-sync')).toEqual({ group: 'template', todo: true });
    expect(digestPlaceOf('security-watch:2026-12-18')).toEqual({ group: 'security', todo: true });
    expect(digestPlaceOf('agent-watchdog-summary:2026-12-18')).toEqual({ group: 'security', todo: false });
    expect(digestPlaceOf('refund-invariant:c')).toBeNull();
  });
  it('표 줄 = 급함 · 묶음 둘 뿐', () => {
    for (const [k, e] of Object.entries(ALERT_LEVEL)) expect(['urgent', 'digest'], k).toContain(e.level);
  });
});
