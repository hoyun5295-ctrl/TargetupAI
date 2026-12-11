/**
 * utils/agency-send-unlock.ts — 대행 메일 잠긴(암호) 첨부 CT (★ 2026-12-10 C183 · 시세이도 접수)
 *
 * 설계 = docs/2026-12-10-agency-mail-locked-excel-design.md(Codex 설계 12R approve). 이 파일이 소유하는 판정:
 *   후보 암호(buildPasswordCandidates) · 보류(holdLockedMail) · 보류 닫기(closeHold 한 곳) · 열린 보류 닫기 · 기한(closeFinishedHolds) ·
 *   직원 알림(sendHoldNotices = 직원 메일을 보내는 유일한 함수) · 보류 이력(readHoldHistory) · 기억(rememberForMail · learnSecret) ·
 *   암호 넣기 링크(readUnlockInfo · submitUnlockPassword · closeHoldByLink) · 기능 관문(unlockFeatureReady).
 *
 * ⛔ 불변(설계서 §6):
 *   - 암호는 sealSecretAlways 로만 저장 · 로그 · 회신 · 직원 메일 · 화면 · 사건 기록에 암호 글자 0.
 *   - 보류 · 풀어 줌 · 보류 거친 결과 = 원장 company_id NULL(고객 화면 0) · 고객 회신 0 · 받는 사람 = 직원(INVITO_INFO.email).
 *   - 기억 = 신원으로 회사가 하나로 정해진 메일만 읽고, 접수된 회사 하나에만 적는다(회사를 섞지 않는다).
 *   - 직원 알림 = 적어도 한 번 · 두 길(직원 메일 6번 → 운영 경보) · 포기(gave_up)는 경보 원장에 넣힌 뒤에만.
 *   - 풀기 · 확인 연산은 자식 프로세스에서만(이 파일은 머리 바이트 · 상태만 다룬다).
 */
import { randomUUID } from 'crypto';
import pool, { query } from '../config/database';
import { agencyHoldTablesReady } from './agency-send-intake';
import { secretBoxReady, sealSecretAlways, openSecret } from './secret-box';
import { sendAgencyStaffMail } from './agency-mailer';
import { buildAgencyUnlockUrl, verifyAgencyUnlockToken } from './agency-send-link';
import { verifyOfficePasswordsIsolated } from './agency-send-parse-isolated';
import { persistPassFailures, flushPassAlerts } from './system-alert';
import { EMAIL_INTAKE_FAIL_MAX, EMAIL_INTAKE_CLAIM_STALE_MS } from './agency-send-state';

const log = (msg: string) => console.log(`[agency-unlock] ${msg}`);

export type CandidateSource = 'staff' | 'body' | 'memory';
/** 후보 하나 = 값 · 출처 · (memory 면) 기억 줄 id */
export interface PasswordCandidate { value: string; source: CandidateSource; memoryId?: string }
export type LockedKind = 'nomatch' | 'unsupported' | 'error';
export interface LockedFile { name: string; info: Buffer; kind: LockedKind }
export type NoticeKind = 'unlock' | 'manual' | 'rejected' | 'failed' | 'expired';

/** 본문 · 기억 후보 상한(직원 확인 값은 상한 밖 · 맨 앞) */
const CANDIDATE_CAP = 40;
const MAX_PASSWORD_LENGTH = 255;
/** 링크 암호 넣기 시도 상한 */
export const UNLOCK_MAX_TRIES = 10;
/** 직원 메일 시도 상한 · 계단(분) — 여섯째 뒤 2분 = 메일 총 상한 30초가 지난 뒤 경보 차례가 고름 */
const NOTICE_MAIL_MAX = 6;
const NOTICE_LADDER_MIN = [1, 5, 30, 120, 360, 2];
const NOTICE_BATCH = 20;
/** 보류 기한(직원이 암호를 넣지 않음) · 풀어 준 뒤 기한(재시도 계단 156분 + 틱 대기보다 김) */
const HOLD_TTL = '7 days';
const RELEASE_TTL = '6 hours';
/** 기억 규칙의 연월 자리(한 개) */
export const RULE_SLOT = '{YYYYMM}';
const NOTICE_ALERT_PASS = 'agency-unlock-notice';

// ────────────── 기능 관문 (D16) ──────────────

/** 두 표 준비(DDL C183-DDL-1 끝 줄 · 판정 = agency-send-intake.ts:agencyHoldTablesReady 한 곳) */
export const holdTablesReady = agencyHoldTablesReady;

/** 켜짐 = 두 표 준비 ∧ 봉인 열쇠 · 꺼짐 = 잠김 판정 · 조회 · 틱 단계 전부 안 탄다(설계서 §1 둘째 줄) */
export async function unlockFeatureReady(): Promise<boolean> {
  return secretBoxReady() && (await holdTablesReady());
}

// ────────────── 기준 월 · 후보 (D3 · D14) ──────────────

interface YearMonth { y: number; m: number }
function kstYearMonth(d: Date): YearMonth {
  const k = new Date(d.getTime() + 9 * 3600 * 1000);
  return { y: k.getUTCFullYear(), m: k.getUTCMonth() + 1 };
}
const prevMonth = (ym: YearMonth): YearMonth => (ym.m === 1 ? { y: ym.y - 1, m: 12 } : { y: ym.y, m: ym.m - 1 });
/** 그 달의 연월 표기 = 여섯 자리 · 10월 앞은 다섯 자리도(예 202604 · 20264) */
export function monthTokens(ym: YearMonth): string[] {
  const six = `${ym.y}${String(ym.m).padStart(2, '0')}`;
  return ym.m < 10 ? [six, `${ym.y}${ym.m}`] : [six];
}

/** 기준 시각 = 원장 created_at(그 UIDL 을 처음 본 시각) · 같은 메일은 늘 같은 기준 */
export async function mailBaseAt(intakeId: string): Promise<Date> {
  const r = await query(`SELECT created_at FROM agency_send_email_intake WHERE id = $1`, [intakeId]);
  return r.rows[0]?.created_at ? new Date(r.rows[0].created_at) : new Date();
}

/**
 * 본문 후보(mailTextPasswords) = 암호를 부르는 말(라벨) 자리마다(겹쳐도 · 앞 라벨이 뒤 라벨을 삼키지 않는다)
 *   ① 뒤 「:」 「：」 「=」 또는 띄어쓰기 → 공백 없는 묶음 ② 라벨에 바로 붙은 묶음은 숫자 · 기호로 시작할 때만(「암호9328」 = 9328 · 「암호화」 = 아님).
 *   틀린 후보는 한 번 더 시도할 뿐이다. ⛔ 이 규칙으로 보여 주는 글을 가리지 않는다(보류 화면 = 고객 글 0 · lockedFileLabel).
 */
const PASSWORD_LABEL = '(?<![A-Za-z0-9])(?:암호|비밀번호|비번|패스워드|password|pw)';
const LABELED_SECRET_RE = new RegExp(`(?=${PASSWORD_LABEL}(?:\\s*[:：=]\\s*|\\s+)(\\S+)|${PASSWORD_LABEL}([0-9!@#$%^&*~+?][^\\s_.,，;)\\]】(]*))`, 'gi');
/** ① 값 끝에 붙은 닫는 괄호 · 문장부호(「(암호: 값)」 · 「암호: 값.」) — 후보는 뗀 값도 하나 더 */
const SECRET_TRAIL_RE = /[)\]】,，.;]+$/;
/** 메일 글에서 암호로 보는 값(나온 차례 · 꼬리 뗀 값은 바로 뒤) */
export function mailTextPasswords(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of String(text || '').matchAll(LABELED_SECRET_RE)) {
    const v = m[1] ?? m[2];
    if (!v) continue;
    out.push(v);
    const t = v.replace(SECRET_TRAIL_RE, '');
    if (t && t !== v) out.push(t);
  }
  return out;
}

/** 봉인 값 열기 — 열쇠가 바뀌었거나 깨진 줄은 건너뛴다(로그만 · 값 0) */
function openStored(v: unknown): string | null {
  try {
    const s = openSecret(String(v ?? ''));
    return typeof s === 'string' && s ? s : null;
  } catch (err: any) {
    log(`기억 값을 열지 못해 건너뜀: ${err?.message || err}`);
    return null;
  }
}

/**
 * 후보 차례(같은 값은 한 번 · 먼저 나온 출처 유지): 직원 확인 값(상한 밖) → 본문 라벨 값 →
 *   (companyId 가 있을 때만 = 신원으로 회사 하나가 정해진 메일) 그 회사 기억: 규칙 × 기준 월 → 그대로 값(최근 맞음 → 최근 저장) → 규칙 × 전 월.
 *   본문 · 기억 합쳐 40 상한 · 글자 1 ~ 255.
 */
export async function buildPasswordCandidates(o: { baseAt: Date; companyId: string | null; bodyText: string | null | undefined; staff: string[] }): Promise<PasswordCandidate[]> {
  const out: PasswordCandidate[] = [];
  const seen = new Set<string>();
  let capped = 0;
  const add = (c: PasswordCandidate, inCap: boolean) => {
    if (!c.value || c.value.length > MAX_PASSWORD_LENGTH || seen.has(c.value)) return;
    if (inCap) {
      if (capped >= CANDIDATE_CAP) return;
      capped += 1;
    }
    seen.add(c.value);
    out.push(c);
  };
  for (const v of o.staff) add({ value: v, source: 'staff' }, false);
  for (const v of mailTextPasswords(o.bodyText)) add({ value: v, source: 'body' }, true);
  if (o.companyId) {
    const r = await query(
      `SELECT id, secret, is_rule FROM agency_send_file_passwords WHERE company_id = $1
        ORDER BY last_matched_at DESC NULLS LAST, created_at DESC, id DESC`,
      [o.companyId],
    );
    const rows = r.rows.map((x: any) => ({ id: String(x.id), value: openStored(x.secret), rule: x.is_rule === true }))
      .filter((x: { value: string | null }) => !!x.value) as Array<{ id: string; value: string; rule: boolean }>;
    const base = kstYearMonth(o.baseAt);
    const expand = (ym: YearMonth) => {
      for (const x of rows.filter((y) => y.rule)) for (const t of monthTokens(ym)) add({ value: x.value.replace(RULE_SLOT, t), source: 'memory', memoryId: x.id }, true);
    };
    expand(base);
    for (const x of rows.filter((y) => !y.rule)) add({ value: x.value, source: 'memory', memoryId: x.id }, true);
    expand(prevMonth(base));
  }
  return out;
}

// ────────────── 기억 (D13 · §3-7) ──────────────

/**
 * 기준 월 · 전 월의 여섯 자리 → (10월 앞이면) 다섯 자리 차례로, 앞뒤가 숫자가 아닌 자리에 있으면 그 첫 자리를 {YYYYMM} 으로 바꾼 규칙 · 없으면 그대로 값.
 *   예: 11월 메일의 `!@Nars202611` → `!@Nars{YYYYMM}`.
 */
export function learnSecret(pw: string, baseAt: Date): { secret: string; isRule: boolean } {
  const base = kstYearMonth(baseAt);
  const prev = prevMonth(base);
  const [b6, ...b5] = monthTokens(base);
  const [p6, ...p5] = monthTokens(prev);
  for (const t of [b6, p6, ...b5, ...p5]) {
    for (let i = pw.indexOf(t); i >= 0; i = pw.indexOf(t, i + 1)) {
      if (!/[0-9]/.test(pw[i - 1] ?? '') && !/[0-9]/.test(pw[i + t.length] ?? '')) {
        return { secret: pw.slice(0, i) + RULE_SLOT + pw.slice(i + t.length), isRule: true };
      }
    }
  }
  return { secret: pw, isRule: false };
}

/**
 * 접수 트랜잭션 커밋 뒤 한 곳에서 부른다 · 회사 = 접수된 회사 하나.
 *   staff · body = 그 회사에 적는다(같은 꼴이 있으면 last_matched_at 만) · memory = 그 줄 last_matched_at 만.
 *   실패는 로그만(접수는 이미 커밋 · 다음 메일이 다시 링크로 온다).
 */
export async function rememberForMail(companyId: string, opened: PasswordCandidate[], baseAt: Date): Promise<void> {
  try {
    for (const c of opened) {
      if (c.source === 'memory') {
        if (c.memoryId) await query(`UPDATE agency_send_file_passwords SET last_matched_at = NOW() WHERE id = $1 AND company_id = $2`, [c.memoryId, companyId]);
        continue;
      }
      const learned = learnSecret(c.value, baseAt);
      const r = await query(`SELECT id, secret, is_rule FROM agency_send_file_passwords WHERE company_id = $1`, [companyId]);
      const same = r.rows.find((x: any) => (x.is_rule === true) === learned.isRule && openStored(x.secret) === learned.secret);
      if (same) {
        await query(`UPDATE agency_send_file_passwords SET last_matched_at = NOW() WHERE id = $1`, [same.id]);
      } else {
        await query(
          `INSERT INTO agency_send_file_passwords (company_id, secret, is_rule, source, last_matched_at) VALUES ($1, $2, $3, $4, NOW())`,
          [companyId, sealSecretAlways(learned.secret), learned.isRule, c.source],
        );
      }
    }
  } catch (err: any) {
    log(`암호 기억 실패(접수는 그대로 · 다음 메일은 링크로): company=${companyId} ${err?.message || err}`);
  }
}

// ────────────── 보류 · 닫기 (D6 · D12 · D15) ──────────────

const cleanText = (v: unknown, max: number): string => String(v ?? '').replace(/\u0000/g, '').slice(0, max);
/**
 * 보류 화면(보류 표 · 직원 메일 · 링크 화면 = 이 기능이 새로 만든 자리)에는 고객이 쓴 글(제목 · 파일 이름)을 싣지 않는다(★ Codex 코드 1R #3 ~ 6R).
 *   잠긴 첨부 = 「첨부 N.확장자」(N = 메일 안 엑셀 첨부 차례 · 다시 처리해도 같고 메일 안에서 겹치지 않는다).
 *   ⛔ 고객 글을 글자 꼴로 짐작해 가리지 않는다(꼴마다 새로 샜다). 접수 원장 · 회신 · 이력 · 반려 안내의 파일 이름은 이 기능 앞과 같이 고객이 붙인 그대로다.
 */
export const lockedFileLabel = (name: unknown, n: number): string => `첨부 ${n}${String(name ?? '').match(/\.(xlsx|xls|csv)$/i)?.[0] ?? ''}`;
/**
 * 보류가 바뀌면(다시 보류 = 새 세대 · 이어감 · 닫힘) 그 링크를 가리키던 알림(암호 필요 · 직접 처리 필요)을 void(★ Codex 코드 2R #3).
 *   보낼 차례 · 경보 차례 · 경보 낸 줄 모두 = 지난 요청을 직원 처리 대상(「직원 알림 못 감」)으로 남기지 않는다. 결과 알림(반려 · 처리 못함 · 기한)은 그대로.
 */
async function voidLinkNotices(client: { query: (sql: string, params?: any[]) => Promise<any> }, intakeId: string): Promise<void> {
  await client.query(
    `UPDATE agency_send_hold_notices SET status = 'void', updated_at = NOW()
      WHERE intake_id = $1 AND status IN ('pending', 'alerting', 'gave_up') AND kind IN ('unlock', 'manual')`,
    [intakeId],
  );
}
const fileLine = (files: Array<{ name?: string }> | null | undefined): string =>
  `잠긴 파일: ${(files || []).map((f) => cleanText(f?.name, 200) || '이름 없음').join(', ') || '(기록 없음)'}`;

/** 보류 이력 = 보류 표에 그 원장 줄이 있음 · staff = 직원이 링크에서 확인한 값(봉인을 연 값 · 중복 제거) */
export async function readHoldHistory(intakeId: string): Promise<{ gen: string; staff: string[] } | null> {
  const r = await query(`SELECT gen, files FROM agency_send_mail_holds WHERE intake_id = $1`, [intakeId]);
  if (r.rows.length === 0) return null;
  const staff: string[] = [];
  for (const f of Array.isArray(r.rows[0].files) ? r.rows[0].files : []) {
    const v = f?.verified ? openStored(f.verified) : null;
    if (v && !staff.includes(v)) staff.push(v);
  }
  return { gen: String(r.rows[0].gen), staff };
}

/**
 * 보류(한 트랜잭션 · 그 뒤 할 일 0) — 원장 claimed → held(회사 NULL) · 보류 줄(다시 보류 = 새 세대) · 옛 세대 unlock · manual 알림 void · 새 알림 한 줄.
 *   반환 false = 원장이 claimed 가 아님(그 사이 다른 갈래가 잡음 · 아무것도 안 씀).
 */
export async function holdLockedMail(o: { intakeId: string; baseAt: Date; fromEmail: string | null; files: LockedFile[] }): Promise<boolean> {
  const gen = randomUUID();
  const linkable = o.files.length > 0 && o.files.every((f) => f.kind === 'nomatch');
  const files = o.files.map((f) => ({ name: cleanText(f.name, 200) || '첨부', info: f.info.toString('base64'), kind: f.kind, verified: null }));   // 이름 = 워커가 lockedFileLabel 로 정한 값
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const up = await client.query(
      `UPDATE agency_send_email_intake
          SET status = 'held', reason = 'locked_attachment', company_id = NULL, user_id = NULL, decided_at = NOW(), updated_at = NOW()
        WHERE id = $1 AND status = 'claimed'`,
      [o.intakeId],
    );
    if (up.rowCount === 0) {
      await client.query('ROLLBACK');
      return false;
    }
    await client.query(
      `INSERT INTO agency_send_mail_holds (intake_id, gen, base_at, from_email, subject, files, linkable)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
       ON CONFLICT (intake_id) DO UPDATE SET gen = EXCLUDED.gen, base_at = EXCLUDED.base_at, from_email = EXCLUDED.from_email,
         subject = EXCLUDED.subject, files = EXCLUDED.files, linkable = EXCLUDED.linkable, tries = 0, state = 'held', released_at = NULL, updated_at = NOW()`,
      [o.intakeId, gen, o.baseAt, o.fromEmail ? cleanText(o.fromEmail, 320) : null, null, JSON.stringify(files), linkable],
    );
    await voidLinkNotices(client, o.intakeId);
    await client.query(
      `INSERT INTO agency_send_hold_notices (intake_id, gen, kind, body) VALUES ($1, $2, $3, $4) ON CONFLICT (intake_id, gen, kind) DO NOTHING`,
      [o.intakeId, gen, linkable ? 'unlock' : 'manual', fileLine(files)],
    );
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export interface CloseHoldOpts {
  /** 원장도 닫는다(반려 · 회사 NULL · 회신 skipped) · from = 바꿀 수 있는 원장 상태 */
  intake?: { reason: string; from: 'held' | 'claimed' | 'idle' };
  /** 직원 알림 한 줄(같은 세대 같은 종류는 한 줄) · text = 잠긴 파일 줄 뒤에 붙는 글 */
  notice?: { kind: Extract<NoticeKind, 'rejected' | 'failed' | 'expired'>; text?: string };
  /** 링크 닫기 = 그 세대의 held 보류만(아니면 false) */
  gen?: string;
}

/**
 * 보류를 닫는 유일한 함수(한 트랜잭션 · 전부 되거나 전부 안 됨).
 *   열린 보류(state <> closed)가 있으면 closed · files NULL · pending unlock · manual 알림 void · (notice) 알림 한 줄.
 *   이미 닫힌 보류 = 알림 예약 없음(다시 불러도 알림이 다시 서지 않는다) · (intake) 원장 반려 · 0줄 = 되돌림(false).
 */
export async function closeHold(intakeId: string, o: CloseHoldOpts = {}): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const h = await client.query(
      `SELECT gen, files, state FROM agency_send_mail_holds WHERE intake_id = $1 AND state <> 'closed' FOR UPDATE`,
      [intakeId],
    );
    const open = h.rows[0];
    if (o.gen && (!open || String(open.gen) !== o.gen || open.state !== 'held')) {
      await client.query('ROLLBACK');
      return false;
    }
    if (open) {
      await client.query(`UPDATE agency_send_mail_holds SET state = 'closed', files = NULL, updated_at = NOW() WHERE intake_id = $1`, [intakeId]);
      await voidLinkNotices(client, intakeId);
      if (o.notice) {
        // 고객 대신 받는 반려 안내 = 자르지 않음(보류 이력 메일은 직원 메일이 유일한 안내 · Codex 코드 8R)
        const body = [fileLine(open.files), o.notice.text ? cleanText(o.notice.text, Infinity) : ''].filter(Boolean).join('\n\n');
        await client.query(
          `INSERT INTO agency_send_hold_notices (intake_id, gen, kind, body) VALUES ($1, $2, $3, $4) ON CONFLICT (intake_id, gen, kind) DO NOTHING`,
          [intakeId, open.gen, o.notice.kind, body],
        );
      }
    }
    if (o.intake) {
      const cond = o.intake.from === 'idle'
        ? `((status = 'failed' AND attempt_count < $3::int) OR (status = 'claimed' AND claimed_at < NOW() - ($4::int * interval '1 millisecond')))`
        : `status = $3`;
      const params: any[] = [intakeId, cleanText(o.intake.reason, 200)];
      params.push(...(o.intake.from === 'idle' ? [EMAIL_INTAKE_FAIL_MAX, EMAIL_INTAKE_CLAIM_STALE_MS] : [o.intake.from]));
      const up = await client.query(
        `UPDATE agency_send_email_intake
            SET status = 'rejected', reason = $2, reply_status = 'skipped', company_id = NULL, user_id = NULL, decided_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND ${cond}`,
        params,
      );
      if (up.rowCount === 0) {
        await client.query('ROLLBACK');
        return false;
      }
    }
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * 틱 앞 단계 — 열린 보류(held · released) 중 끝난 것 · 기한 지난 것을 closeHold 로.
 *   accepted = 알림 없이 · released 인데 원장 끝남(rejected · 시도 소진 failed) = 알림 failed ·
 *   held 7일 = 원장 rejected(unlock_expired) + 알림 expired · released 6시간 ∧ 원장 쉼 = 원장 rejected(unlock_lost) + 알림 failed.
 */
export async function closeFinishedHolds(): Promise<void> {
  const r = await query(
    `SELECT h.intake_id, h.state, i.status, i.attempt_count,
            (h.state = 'held' AND h.updated_at < NOW() - interval '${HOLD_TTL}') AS held_expired,
            (h.state = 'released' AND h.released_at < NOW() - interval '${RELEASE_TTL}') AS released_expired
       FROM agency_send_mail_holds h
       JOIN agency_send_email_intake i ON i.id = h.intake_id
      WHERE h.state IN ('held', 'released')
        AND (i.status = 'accepted'
          OR (h.state = 'released' AND (i.status = 'rejected' OR (i.status = 'failed' AND i.attempt_count >= $1::int)))
          OR (h.state = 'held' AND h.updated_at < NOW() - interval '${HOLD_TTL}')
          OR (h.state = 'released' AND h.released_at < NOW() - interval '${RELEASE_TTL}'))
      ORDER BY h.intake_id LIMIT 100`,
    [EMAIL_INTAKE_FAIL_MAX],
  );
  for (const row of r.rows) {
    const id = String(row.intake_id);
    try {
      const ended = row.status === 'rejected' || (row.status === 'failed' && Number(row.attempt_count) >= EMAIL_INTAKE_FAIL_MAX);
      if (row.status === 'accepted') await closeHold(id);
      else if (row.state === 'released' && ended) await closeHold(id, { notice: { kind: 'failed' } });
      else if (row.held_expired) await closeHold(id, { intake: { reason: 'unlock_expired', from: 'held' }, notice: { kind: 'expired' } });
      else if (row.released_expired) await closeHold(id, { intake: { reason: 'unlock_lost', from: 'idle' }, notice: { kind: 'failed' } });
    } catch (err: any) {
      log(`보류 닫기 실패(다음 틱 다시): intake=${id} ${err?.message || err}`);
    }
  }
}

// ────────────── 직원 알림 (D7 · §3-5) ──────────────

const NOTICE_SUBJECT: Record<NoticeKind, string> = {
  unlock: '[한줄로 대행] 잠긴 첨부를 열 암호가 필요합니다',
  manual: '[한줄로 대행] 잠긴 첨부를 자동으로 열지 못했습니다',
  rejected: '[한줄로 대행] 암호를 넣어 이어간 메일이 반려되었습니다',
  failed: '[한줄로 대행] 암호를 넣어 이어간 메일을 끝까지 처리하지 못했습니다',
  expired: '[한줄로 대행] 7일 동안 암호가 들어오지 않아 닫았습니다',
};
const NOTICE_LEAD: Record<NoticeKind, string> = {
  unlock: '아래 주소에서 맞는 암호를 넣으면 평소 대행 접수로 이어지고, 접수가 되면 그 고객사 메일에 다음부터 자동으로 씁니다.\n고객사에는 아무 메일도 보내지 않았습니다.',
  manual: '자동으로 열 수 없는 잠금이라 원본으로 직접 처리해 주세요. 처리한 뒤 아래 주소에서 「직접 처리했습니다」를 눌러 주세요.\n고객사에는 아무 메일도 보내지 않았습니다.',
  // ★ 2026-12-11 「받았을」이 실제로 받은 것으로 읽힌다는 직원 접수(남지현) — 보내지 않은 원문임을 글자로 적는다.
  rejected: '고객사에는 이 반려 안내를 보내지 않았습니다. 아래는 보내지 않은 안내 원문입니다(참고용).',
  failed: '원본으로 직접 처리해 주세요.',
  expired: '직접 처리했는지 확인해 주세요.',
};
const NOTICE_KIND_KO: Record<NoticeKind, string> = { unlock: '암호 필요', manual: '직접 처리 필요', rejected: '반려', failed: '처리 못함', expired: '기한 지남' };

/** 서울 시각 글자(처음 확인한 시각 = 원장 created_at · 메일함 도착과 확인 주기만큼 다를 수 있어 원본 찾기는 보낸 분 주소로) */
export function formatKst(d: Date | string | null | undefined): string {
  if (!d) return '(모름)';
  const k = new Date(new Date(d).getTime() + 9 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}

/** 직원 메일 한 통(글만 · 첨부 0 · 암호 글자 0) */
export function buildHoldNoticeMail(n: {
  kind: NoticeKind; intakeId: string; gen: string; fromEmail: string | null; receivedAt: Date | string | null; body: string | null;
}): { subject: string; text: string } {
  const lines = [
    `보낸 분: ${n.fromEmail || '(주소 없음)'}`,
    `처음 확인한 시각: ${formatKst(n.receivedAt)}`,
    '',
    NOTICE_LEAD[n.kind],
  ];
  if (n.body) lines.push('', n.body);
  if (n.kind === 'unlock' || n.kind === 'manual') lines.push('', `${n.kind === 'unlock' ? '암호 넣기' : '처리 표시'}: ${buildAgencyUnlockUrl(n.intakeId, n.gen)}`);
  lines.push('', '원본은 대행 접수 메일함에 그대로 있습니다(보낸 분 주소로 찾기).');
  return { subject: NOTICE_SUBJECT[n.kind], text: lines.join('\n') };
}

/**
 * 직원 메일을 보내는 유일한 함수(알림 주기 runHoldNoticeTick 의 advisory lock 안 · 메일 틱 밖 · 두 차례 따로).
 *   ① 메일 차례 = pending ∧ 시도 < 6 ∧ next_at 지남 → 시도 먼저 기록 → 보내기 → sent 면 끝.
 *   ② 경보 차례 = (pending ∧ 시도 ≥ 6 ∧ next_at 지남) 또는 alerting → alerting 커밋 → 경보 원장 넣힘 뒤 gave_up.
 */
export async function sendHoldNotices(): Promise<void> {
  const mailRows = (await query(
    `SELECT n.id, n.intake_id, n.gen, n.kind, n.body, n.attempts, h.from_email, i.created_at AS received_at
       FROM agency_send_hold_notices n
       JOIN agency_send_mail_holds h ON h.intake_id = n.intake_id
       JOIN agency_send_email_intake i ON i.id = n.intake_id
      WHERE n.status = 'pending' AND n.attempts < $1::int AND n.next_at <= NOW()
      ORDER BY n.id LIMIT ${NOTICE_BATCH}`,
    [NOTICE_MAIL_MAX],
  )).rows;
  for (const n of mailRows) {
    const picked = Number(n.attempts);
    const step = NOTICE_LADDER_MIN[Math.min(picked, NOTICE_LADDER_MIN.length - 1)];
    const mark = await query(
      `UPDATE agency_send_hold_notices SET attempts = attempts + 1, next_at = NOW() + ($3::int * interval '1 minute'), updated_at = NOW()
        WHERE id = $1 AND status = 'pending' AND attempts = $2::int AND next_at <= NOW()
        RETURNING attempts`,
      [n.id, picked, step],
    );
    if (mark.rowCount === 0) continue;
    const mail = buildHoldNoticeMail({
      kind: n.kind, intakeId: String(n.intake_id), gen: String(n.gen), fromEmail: n.from_email, receivedAt: n.received_at, body: n.body,
    });
    const res = await sendAgencyStaffMail(mail);
    if (res.outcome === 'sent') {
      await query(`UPDATE agency_send_hold_notices SET status = 'sent', updated_at = NOW() WHERE id = $1 AND status = 'pending'`, [n.id])
        .catch((err: any) => log(`알림 결과 기록 실패(계단대로 다시 · 겹침 허용): notice=${n.id} ${err?.message || err}`));
    } else {
      log(`직원 알림 미확정(${res.outcome}) notice=${n.id} 시도 ${picked + 1}/${NOTICE_MAIL_MAX}: ${res.detail}`);
    }
  }

  const alertRows = (await query(
    `SELECT n.id, n.status, n.kind, h.from_email, i.created_at AS received_at
       FROM agency_send_hold_notices n
       JOIN agency_send_mail_holds h ON h.intake_id = n.intake_id
       JOIN agency_send_email_intake i ON i.id = n.intake_id
      WHERE (n.status = 'pending' AND n.attempts >= $1::int AND n.next_at <= NOW()) OR n.status = 'alerting'
      ORDER BY n.id LIMIT ${NOTICE_BATCH}`,
    [NOTICE_MAIL_MAX],
  )).rows;
  const alerting: any[] = [];
  for (const n of alertRows) {
    if (n.status === 'pending') {
      const up = await query(
        `UPDATE agency_send_hold_notices SET status = 'alerting', updated_at = NOW()
          WHERE id = $1 AND status = 'pending' AND attempts >= $2::int AND next_at <= NOW()`,
        [n.id, NOTICE_MAIL_MAX],
      );
      if (up.rowCount === 0) continue;
    }
    alerting.push(n);
  }
  if (alerting.length === 0) return;
  const spec = {
    pass: NOTICE_ALERT_PASS,
    title: '잠긴 첨부 메일의 직원 알림을 보내지 못했습니다',
    // ★ Codex 코드 1R #4 — 목록은 날짜를 선점 시각으로 거른다(다시 처리하면 바뀜) · 찾는 열쇠 = 목록 검색 칸이 받는 보낸 주소
    action: '슈퍼관리자 > 대행발송 접수 > 반려·오류 목록 검색 칸에 보낸 분 주소를 넣어 찾아 주세요. 「직원 알림 못 감」 표시가 붙은 줄이 직원 처리가 필요한 메일입니다. 원본은 대행 접수 메일함에서 보낸 분 주소로 찾을 수 있습니다.',
    failures: alerting.map((n) => ({
      companyId: null,
      key: `notice:${n.id}`,
      error: `보낸 분 ${n.from_email || '(주소 없음)'}, 처음 확인한 시각 ${formatKst(n.received_at)}, 알림 ${NOTICE_KIND_KO[n.kind as NoticeKind] || n.kind}`,
    })),
  };
  if (await persistPassFailures(spec)) {
    await query(`UPDATE agency_send_hold_notices SET status = 'gave_up', updated_at = NOW() WHERE id = ANY($1::bigint[]) AND status = 'alerting'`, [alerting.map((n) => n.id)]);
    void flushPassAlerts(NOTICE_ALERT_PASS).catch(() => undefined);
  }
}

// ────────────── 암호 넣기 링크 (D8 ~ D10 · §3-6) ──────────────

export type UnlockLinkState = 'held' | 'released' | 'gone';
export interface UnlockInfo {
  state: UnlockLinkState;
  fromEmail?: string | null;
  receivedAt?: string | null;
  files?: Array<{ name: string; verified: boolean; kind: LockedKind }>;
  canEnter?: boolean;
  triesLeft?: number;
}

function viewFiles(files: any): Array<{ name: string; verified: boolean; kind: LockedKind }> {
  return (Array.isArray(files) ? files : []).map((f: any) => ({ name: cleanText(f?.name, 200), verified: !!f?.verified, kind: f?.kind as LockedKind }));
}

/** 링크 화면 재료 — 늘 지금 상태(held 일 때만 암호 칸 · released = 「이미 이어갔습니다」 · 그 밖 = 더 쓸 수 없음) */
export async function readUnlockInfo(token: string): Promise<UnlockInfo | null> {
  const t = verifyAgencyUnlockToken(token);
  if (!t) return null;
  const r = await query(
    `SELECT h.gen, h.state, h.from_email, h.files, h.linkable, h.tries, i.status AS intake_status, i.created_at AS received_at
       FROM agency_send_mail_holds h JOIN agency_send_email_intake i ON i.id = h.intake_id
      WHERE h.intake_id = $1`,
    [t.intakeId],
  );
  const h = r.rows[0];
  if (!h || String(h.gen) !== t.gen) return { state: 'gone' };
  if (h.state === 'released') return { state: 'released' };
  if (h.state !== 'held' || h.intake_status !== 'held') return { state: 'gone' };
  const tries = Number(h.tries) || 0;
  return {
    state: 'held',
    fromEmail: h.from_email,
    receivedAt: h.received_at ? new Date(h.received_at).toISOString() : null,
    files: viewFiles(h.files),
    canEnter: h.linkable === true && tries < UNLOCK_MAX_TRIES,
    triesLeft: Math.max(0, UNLOCK_MAX_TRIES - tries),
  };
}

export type SubmitUnlockResult =
  | { kind: 'not_found' }
  | { kind: 'gone' }
  | { kind: 'manual_only' }
  | { kind: 'no_tries' }
  | { kind: 'busy' }
  | { kind: 'done'; result: 'released' | 'partial' | 'wrong'; triesLeft: number; files: Array<{ name: string; verified: boolean; kind: LockedKind }> };

/**
 * 암호 넣기(보류 줄 FOR UPDATE 한 트랜잭션) — 시도 +1 → 확인 안 된 파일마다 자식 확인 → 맞은 파일 verified = 봉인 →
 *   전부 확인되면 풀어 주기(보류 released · pending unlock 알림 void · 원장 held → failed 재시도 상태 · 시도 수 0 · 바로).
 *   자식 장애 = 되돌림(시도 소모 0 · busy).
 */
export async function submitUnlockPassword(token: string, password: string): Promise<SubmitUnlockResult> {
  const t = verifyAgencyUnlockToken(token);
  if (!t) return { kind: 'not_found' };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `SELECT h.gen, h.state, h.files, h.linkable, h.tries, i.status AS intake_status
         FROM agency_send_mail_holds h JOIN agency_send_email_intake i ON i.id = h.intake_id
        WHERE h.intake_id = $1 FOR UPDATE OF h`,
      [t.intakeId],
    );
    const h = r.rows[0];
    const fail = async (res: SubmitUnlockResult) => { await client.query('ROLLBACK'); return res; };
    if (!h || String(h.gen) !== t.gen || h.state !== 'held' || h.intake_status !== 'held') return fail({ kind: 'gone' });
    if (h.linkable !== true) return fail({ kind: 'manual_only' });
    const tries = Number(h.tries) || 0;
    if (tries >= UNLOCK_MAX_TRIES) return fail({ kind: 'no_tries' });
    const files: any[] = Array.isArray(h.files) ? h.files : [];
    const pending = files.map((f, i) => ({ f, i })).filter((x) => !x.f?.verified);
    const verdicts = await verifyOfficePasswordsIsolated(pending.map((x) => Buffer.from(String(x.f?.info || ''), 'base64')), password);
    if (verdicts === null) return fail({ kind: 'busy' });
    let opened = 0;
    pending.forEach((x, k) => {
      if (verdicts[k] === true) {
        files[x.i] = { ...x.f, verified: sealSecretAlways(password) };
        opened += 1;
      }
    });
    const allDone = files.length > 0 && files.every((f) => !!f?.verified);
    await client.query(
      `UPDATE agency_send_mail_holds
          SET tries = tries + 1, files = $2::jsonb, updated_at = NOW()${allDone ? `, state = 'released', released_at = NOW()` : ''}
        WHERE intake_id = $1`,
      [t.intakeId, JSON.stringify(files)],
    );
    if (allDone) {
      await voidLinkNotices(client, t.intakeId);
      const up = await client.query(
        `UPDATE agency_send_email_intake
            SET status = 'failed', reason = 'unlock_released', attempt_count = 0, next_attempt_at = NOW(), decided_at = NOW(), updated_at = NOW()
          WHERE id = $1 AND status = 'held'`,
        [t.intakeId],
      );
      if (up.rowCount === 0) return fail({ kind: 'gone' });
    }
    await client.query('COMMIT');
    return {
      kind: 'done',
      result: allDone ? 'released' : opened > 0 ? 'partial' : 'wrong',
      triesLeft: Math.max(0, UNLOCK_MAX_TRIES - tries - 1),
      files: viewFiles(files),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** 「직접 처리했습니다」 = 그 세대의 held 보류를 닫고 원장 rejected(manual_handled · 회사 NULL · 회신 skipped) · 새 알림 없음 */
export async function closeHoldByLink(token: string): Promise<'closed' | 'gone' | 'not_found'> {
  const t = verifyAgencyUnlockToken(token);
  if (!t) return 'not_found';
  const ok = await closeHold(t.intakeId, { gen: t.gen, intake: { reason: 'manual_handled', from: 'held' } });
  return ok ? 'closed' : 'gone';
}
