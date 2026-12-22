/**
 * 실 PG 시험의 발송 표(SMSQ_SEND_N) — ★ 2026-12-22 C201. 운영 코드가 실제로 내는 MySQL 글을 그대로 받아 실행한다.
 *   기본 = 시험 파일 전용 PG DB 안의 같은 이름 표(글을 PG 로 옮김 · 아는 꼴만 · 모르는 꼴은 PG 가 오류로 알린다).
 *   VITEST_SMSQ_MYSQL = mysql://… 이면 실제 MySQL 로 보낸다(배포 전 한 번 손으로 · scripts/test-pg-env.mjs 는 이 이름을 물려주지 않는다).
 */
import type { Pool } from 'pg';

const REAL = process.env.VITEST_SMSQ_MYSQL || '';
let my: any = null;

function toPg(sql: string, params: any[]): { text: string; values: any[] } {
  const values: any[] = [];
  let i = 0;
  const text = sql
    .replace(/NOW\(\) \+ INTERVAL (\d+) SECOND/g, "LOCALTIMESTAMP + INTERVAL '$1 seconds'")
    .replace(/\bNOW\(\)/g, 'LOCALTIMESTAMP')
    .replace(/DATE_FORMAT\((.+?), '%Y[^']*'\)/g, "to_char($1, 'YYYY-MM-DD HH24:MI:SS')")
    .replace(/k_oriseq > 0/g, 'k_oriseq::bigint > 0')
    .replace(/\?/g, () => {
      const v = params[i++];
      const list = Array.isArray(v) ? v : [v];
      return list.map((x) => { values.push(x); return `$${values.length}`; }).join(', ');
    });
  return { text, values };
}

/** 운영 mysqlQuery 자리에 끼운다 */
export function makeSmsq(getPool: () => Pool) {
  return {
    log: [] as string[],
    async query(sql: string, params: any[] = []): Promise<any> {
      this.log.push(sql);
      if (REAL) {
        my ??= (await import('mysql2/promise')).createPool({ uri: REAL, connectionLimit: 4 } as any);
        return (await my.query(sql, params))[0];
      }
      if (/information_schema\.TABLES/i.test(sql)) {
        const r = await getPool().query(`SELECT upper(table_name) AS "TABLE_NAME" FROM information_schema.tables WHERE table_name LIKE 'smsq_send_%'`);
        return r.rows;
      }
      const { text, values } = toPg(sql, params);
      const r = await getPool().query(text, values);
      return /^\s*SELECT/i.test(sql) ? r.rows : { affectedRows: r.rowCount };
    },
    /** 표 만들기 — 칸은 이 시험이 닿는 운영 칸만 */
    async create(tables: string[]): Promise<void> {
      for (const t of tables) {
        if (REAL) {
          await this.query(`DROP TABLE IF EXISTS ${t}`);
          await this.query(`CREATE TABLE ${t} (seqno INT AUTO_INCREMENT PRIMARY KEY, dest_no VARCHAR(20), sendreq_time DATETIME, mobsend_time DATETIME NULL, status_code INT,
            msg_type VARCHAR(10), k_oriseq VARCHAR(20) NULL, k_next_type VARCHAR(1) NULL, app_etc1 VARCHAR(50), KEY idx_app_etc1_status (app_etc1, status_code), KEY idx_app_etc1_sendreq (app_etc1, sendreq_time))`);
        } else {
          await getPool().query(`CREATE TABLE ${t} (seqno SERIAL PRIMARY KEY, dest_no VARCHAR(20), sendreq_time TIMESTAMP, mobsend_time TIMESTAMP NULL, status_code INT,
            msg_type VARCHAR(10), k_oriseq VARCHAR(20) NULL, k_next_type VARCHAR(1) NULL, app_etc1 VARCHAR(50))`);
        }
      }
    },
    /** 행 하나 · dueSec = 지금부터 몇 초 뒤에 나갈 행인가(음수 = 지남) */
    async add(t: string, campaignId: string, o: { due: number; code?: number; type?: string; ori?: string | null; phone?: string; seqno?: number }): Promise<number> {
      const at = REAL ? `DATE_ADD(NOW(), INTERVAL ${Math.trunc(o.due)} SECOND)` : `LOCALTIMESTAMP + ${Math.trunc(o.due)} * INTERVAL '1 second'`;
      const phone = o.phone || `0100000${String(Math.floor(Math.random() * 9000) + 1000)}`;
      const code = o.code ?? 100;
      const cols = `${o.seqno ? 'seqno, ' : ''}dest_no, sendreq_time, mobsend_time, status_code, msg_type, k_oriseq, app_etc1`;
      const vals = `${o.seqno ? `${o.seqno}, ` : ''}'${phone}', ${at}, ${code === 100 ? 'NULL' : REAL ? 'NOW()' : 'LOCALTIMESTAMP'}, ${code}, '${o.type || 'S'}', ${o.ori ? `'${o.ori}'` : 'NULL'}, '${campaignId}'`;
      if (REAL) return Number((await this.query(`INSERT INTO ${t} (${cols}) VALUES (${vals})`)).insertId);
      return Number((await getPool().query(`INSERT INTO ${t} (${cols}) VALUES (${vals}) RETURNING seqno`)).rows[0].seqno);
    },
    async rows(t: string, campaignId: string): Promise<Array<{ seqno: number; status_code: number; msg_type: string; dest_no: string }>> {
      return (await this.query(`SELECT seqno, status_code, msg_type, dest_no FROM ${t} WHERE app_etc1 = ? ORDER BY seqno`, [campaignId])).map((r: any) => ({ ...r }));
    },
    async end(): Promise<void> { if (my) { await my.end(); my = null; } },
    real: !!REAL,
  };
}
