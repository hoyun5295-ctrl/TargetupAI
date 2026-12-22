/**
 * queue-stoppable.ts — 「지금 멈출 수 있는 발송 행」 판정 · 삭제 CT (★ 2026-12-22 C201 · 설계서 docs/2026-12-22-c201-five-tickets-design.md D1-1)
 *
 * 비토 라인(sms_line_groups.group_type='bito')의 행은 에이전트가 가져가 게이트웨이로 넘긴 뒤에도 최종 결과가 올 때까지 상태가 100 이다.
 * 「100 = 아직 안 나감」으로 지우면 이미 나간 문자가 환불되고, 결과를 적을 행이 없어 에이전트 연결이 끊긴다(1217 톤28 1,244건 → 18일 정상 결과 2,694건 멈춤).
 *
 *   QTmsg 표 = status_code = 100 (에이전트가 집는 순간 100 을 떠난다)
 *   비토 표  = status_code = 100 이고 보낼 시각이 60초 넘게 남은 행 (에이전트 픽업 조건 = status_code = 100 AND sendreq_time <= NOW())
 *
 * 60초 = MySQL NOW() 는 문장이 시작한 시각이라, 삭제가 도는 몇 초 사이 시각이 된 행을 에이전트가 집을 수 있다.
 * 시간은 앞으로만 가므로 한 번 멈출 수 없게 된 행은 다시 멈출 수 있게 되지 않는다 → 지운 **뒤** 남은 행을 세면 그것이 사실이다.
 *
 * ⛔ 발송 표에서 취소 · 정리로 행을 지우거나 「아직 안 나갔나」를 셀 때는 이 파일만 쓴다(계약 c201-stoppable-1222.test.ts 가 소스에서 뽑아 막는다).
 */
import { query } from '../config/database';
import { isValidSmsTable } from './sms-table-validator';
import { smsCountAll, smsExecAll } from './sms-queue';

export const BITO_STOP_MARGIN_SECONDS = 60;
const QTMSG_STOPPABLE = 'status_code = 100';
const BITO_STOPPABLE = `status_code = 100 AND sendreq_time > NOW() + INTERVAL ${BITO_STOP_MARGIN_SECONDS} SECOND`;

/** 표 목록을 비토 · QTmsg 로 가른다. 꺼진 비토 그룹도 넣는다(넘어간 행은 그룹을 꺼도 넘어간 행이다). 조회 실패 = 던진다(모르는 채로 지우지 않는다). */
export async function splitBitoTables(tables: string[]): Promise<{ bito: string[]; qtmsg: string[] }> {
  if (tables.length === 0) return { bito: [], qtmsg: [] };
  const r = await query(`SELECT sms_tables FROM sms_line_groups WHERE group_type = 'bito'`);
  const bitoSet = new Set<string>(r.rows.flatMap((row: any) => (row.sms_tables || []) as string[]).filter((t: string) => isValidSmsTable(t)));
  return { bito: tables.filter((t) => bitoSet.has(t)), qtmsg: tables.filter((t) => !bitoSet.has(t)) };
}

/** 표마다 「지금 멈출 수 있는 행」 조건 — 행을 직접 읽어야 하는 자리(멈춘 명단 · 확인 창)가 쓴다 */
export async function stoppableWhereByTable(tables: string[]): Promise<Array<{ table: string; where: string }>> {
  const { bito, qtmsg } = await splitBitoTables(tables);
  return [
    ...qtmsg.map((table) => ({ table, where: `app_etc1 = ? AND ${QTMSG_STOPPABLE}` })),
    ...bito.map((table) => ({ table, where: `app_etc1 = ? AND ${BITO_STOPPABLE}` })),
  ];
}

/** 지금 멈출 수 있는 행 수 */
export async function countStoppable(tables: string[], campaignId: string): Promise<number> {
  const { bito, qtmsg } = await splitBitoTables(tables);
  const [q, b] = await Promise.all([
    smsCountAll(qtmsg, `app_etc1 = ? AND ${QTMSG_STOPPABLE}`, [campaignId]),
    smsCountAll(bito, `app_etc1 = ? AND ${BITO_STOPPABLE}`, [campaignId]),
  ]);
  return q + b;
}

/**
 * 멈출 수 있는 행을 지운다 — 돌려주는 수 = **실제로 지워진 행 수**(앞에서 센 수가 아니다). phone = 그 번호의 행만(예약 수신자 삭제).
 * split = 앞에서 미리 가른 표. 돈을 먼저 돌려주고 지우는 자리는 환불 **전에** 갈라 넘긴다(환불 뒤에 PG 조회가 실패하면 돌려준 문자가 나간다).
 */
export async function deleteStoppable(tables: string[], campaignId: string, phone?: string, split?: { bito: string[]; qtmsg: string[] }): Promise<number> {
  const { bito, qtmsg } = split ?? await splitBitoTables(tables);
  const scope = phone === undefined ? 'app_etc1 = ?' : 'app_etc1 = ? AND dest_no = ?';
  const params = phone === undefined ? [campaignId] : [campaignId, phone];
  const q = await smsExecAll(qtmsg, `DELETE FROM SMSQ_SEND WHERE ${scope} AND ${QTMSG_STOPPABLE}`, params);
  const b = await smsExecAll(bito, `DELETE FROM SMSQ_SEND WHERE ${scope} AND ${BITO_STOPPABLE}`, params);
  return q + b;
}

/** 이미 떠난 행 수 = 멈출 수 있는 행의 나머지 전부(QTmsg 라이브 비대기 · 이력 표 · 비토의 넘어간 행). 이력 표는 QTmsg 쪽 조건으로 센다. */
export async function countGone(tables: string[], campaignId: string): Promise<number> {
  const { bito, qtmsg } = await splitBitoTables(tables);
  const [q, b] = await Promise.all([
    smsCountAll(qtmsg, 'app_etc1 = ? AND status_code != 100', [campaignId]),
    smsCountAll(bito, `app_etc1 = ? AND (${BITO_STOPPABLE}) IS NOT TRUE`, [campaignId]),
  ]);
  return q + b;
}

/** QTmsg 표에서 에이전트가 집어 간 행 수(비토는 집힌 표시가 없다) — 9999 표시 · 「막을 것이 있었나」 판정용 */
export async function countPicked(tables: string[], campaignId: string): Promise<number> {
  const { qtmsg } = await splitBitoTables(tables);
  return smsCountAll(qtmsg, 'app_etc1 = ? AND status_code != 100', [campaignId]);
}
