/**
 * Team 한줄로 청구 읽기 CT(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-1 ⑪ · §25-5 H1 · H2 · §25-6)
 *
 * 다리 문 GET /v1/billing 의 유일한 판정 — 읽기만 · 청구 표 쓰기 0.
 *   issued   = 그 달 발행된 청구(billings · 메일이 나간 장 = emailed_at 있음) 줄 그대로 · 주소 = 지금 살아 있는 공개 청구서 토큰(invoiceViewUrl · 새 토큰 만들지 않음)
 *   extra    = 그 달 추가 항목(billing_extra_items) · 금액 = 공급가 × 수량 · teamFee = 라벨이 TEAM_FEE_LABEL 과 같은 줄
 *   teamFee  = 대행료 줄 합(없으면 null = 「정하면 생겨요」)
 *   balance  = 선불 회사만 잔액(후불 = null)
 *   deposits = 소명할 수 있는 줄(pending · 보류 사유 있음 = 나이 무관) + 그 밖 최근 90일 · 보류 사유 원문 0 · 확인 필요 · 소명 냄 여부만
 */
import { query } from '../config/database';
import { invoiceViewUrl } from './invoice-confirm';

/** 슈퍼관리자 「Team 대행료 넣기」가 채우는 라벨 — 프론트 같은 상수(시험이 대조) */
export const TEAM_FEE_LABEL = 'Team 한줄로 대행료';
export const TEAM_DEPOSIT_RECENT_DAYS = 90;
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export interface TeamBilling {
  issued: Array<{ id: string; month: string; totalKrw: number; status: string; url: string | null }>;
  extra: Array<{ label: string; amountKrw: number; teamFee: boolean }>;
  teamFee: number | null;
  balance: number | null;
  deposits: Array<{ id: string; amount: number; depositorName: string; status: string; reviewRequired: boolean; explained: boolean; createdAt: string }>;
}

export const isTeamBillingMonth = (v: unknown): v is string => typeof v === 'string' && MONTH_RE.test(v);
const won = (v: unknown): number => Math.round(Number(v) || 0);

export async function billingFor(companyId: string, month: string): Promise<TeamBilling> {
  const m = MONTH_RE.exec(month);
  if (!m) throw new Error('달 꼴은 YYYY-MM');
  const [year, mon] = [Number(m[1]), Number(m[2])];

  const issued = (await query(
    `SELECT b.id, b.billing_year, b.billing_month, b.total_amount, b.status,
            (SELECT ic.token FROM invoice_confirmations ic
              WHERE ic.billing_id = b.id AND ic.superseded_at IS NULL
              ORDER BY ic.created_at DESC LIMIT 1) AS token
       FROM billings b
      WHERE b.company_id = $1::uuid AND b.billing_year = $2 AND b.billing_month = $3 AND b.emailed_at IS NOT NULL
      ORDER BY b.created_at, b.id`,
    [companyId, year, mon],
  )).rows.map((r: any) => {
    const url = r.token ? invoiceViewUrl(String(r.token)) : null;
    return { id: String(r.id), month: `${r.billing_year}-${String(r.billing_month).padStart(2, '0')}`, totalKrw: won(r.total_amount), status: String(r.status ?? ''), url: url && url.startsWith('https://') ? url : null };
  });

  const extra = (await query(
    `SELECT label, supply_amount, quantity FROM billing_extra_items
      WHERE company_id = $1::uuid AND period_month = $2::date
      ORDER BY created_at, id`,
    [companyId, `${m[1]}-${m[2]}-01`],   // 꼴 검사(MONTH_RE)를 마친 연 · 월 조각으로 그 달 1일
  )).rows.map((r: any) => ({ label: String(r.label ?? ''), amountKrw: won(r.supply_amount) * (r.quantity === null || r.quantity === undefined ? 1 : won(r.quantity)), teamFee: r.label === TEAM_FEE_LABEL }));
  const fees = extra.filter((x) => x.teamFee);

  const co = (await query(`SELECT billing_type, balance FROM companies WHERE id = $1::uuid`, [companyId])).rows[0];

  // 보류된 입금(확인 필요) = 날짜 · 건수 상한 없이 전부 · 그 밖 = 최근 기간 안 최신 200건(보류 줄이 상한에 밀려 빠지지 않게 두 갈래)
  const deposits = (await query(
    `SELECT * FROM (
       SELECT id, amount, depositor_name, status, held_reason, explanation_note, created_at
         FROM deposit_requests
        WHERE company_id = $1::uuid AND status = 'pending' AND held_reason IS NOT NULL
       UNION ALL
       (SELECT id, amount, depositor_name, status, held_reason, explanation_note, created_at
          FROM deposit_requests
         WHERE company_id = $1::uuid AND NOT (status = 'pending' AND held_reason IS NOT NULL)
           AND created_at >= now() - make_interval(days => $2)
         ORDER BY created_at DESC, id DESC
         LIMIT 200)
     ) d
     ORDER BY created_at DESC, id DESC`,
    [companyId, TEAM_DEPOSIT_RECENT_DAYS],
  )).rows.map((r: any) => ({
    id: String(r.id),
    amount: won(r.amount),
    depositorName: String(r.depositor_name ?? ''),
    status: String(r.status ?? ''),
    reviewRequired: r.status === 'pending' && r.held_reason !== null && r.held_reason !== undefined,
    explained: typeof r.explanation_note === 'string' && r.explanation_note.trim().length > 0,
    createdAt: (r.created_at instanceof Date ? r.created_at : new Date(r.created_at)).toISOString(),
  }));

  return {
    issued,
    extra,
    teamFee: fees.length ? fees.reduce((a, x) => a + x.amountKrw, 0) : null,
    balance: co?.billing_type === 'prepaid' ? won(co.balance) : null,
    deposits,
  };
}
