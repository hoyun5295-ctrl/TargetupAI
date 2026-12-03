/**
 * upload-parse.ts — 올린 명단 파일 읽기 CT(★ 2026-12-03 · 설계서 team-hanjullo docs/design.md §25-4 · §25-5 B8)
 *
 * 코드 이동 — `routes/upload.ts` 의 파일 저장 설정(storage · 허용 꼴)과 POST /parse 몸을 글자 그대로 옮겼다.
 *   /parse 와 Team 「명단 넘기기」(다리 /v1/proxy/dbfile · 넘어온 명단 다시 읽기)가 같은 함수를 지난다.
 *   응답 꼴 · 문장 · redis 메타(/save 가 읽음) = 옛 /parse 그대로.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import * as XLSX from 'xlsx';
import { redis, CACHE_TTL } from '../config/defaults';
import { normalizeDate } from './normalize';
import { dropEmptyColumns, splitHeaderRows } from './excel-columns';

/** 올린 파일 폴더(routes/upload.ts 의 /save · 백그라운드 저장이 같은 경로를 본다) */
export const UPLOAD_DIR = path.join(__dirname, '../../uploads');

// ── ★ 2026-12-03 올린 파일 주인(회사) — 읽은 회사만 그 fileId 로 매핑 검증 · 저장 · 진행률 · 수신거부 등록을 부른다 ──
const OWNER_TTL_SEC = 24 * 60 * 60;
const ownerKey = (fileId: string) => `upload:${path.basename(fileId)}:owner`;

export async function markUploadOwner(fileId: string, companyId: string): Promise<void> {
  await redis.set(ownerKey(fileId), companyId, 'EX', OWNER_TTL_SEC);
}

/** 그 회사가 읽은 파일인가(주인 표시 없음 = 아님 · 배포 전에 읽은 파일은 다시 올리게 된다) */
export async function uploadOwnedBy(fileId: string, companyId: string | undefined): Promise<boolean> {
  if (!companyId) return false;
  return (await redis.get(ownerKey(fileId))) === String(companyId);
}

// ── ★ 2026-12-03 Team 에서 넘어온 명단 보관(설계서 team-hanjullo §25-5 B8) ──
//   넘어온 파일 = 하위 폴더에 24시간(허가 수명 이상 · 1시간 정리는 맨 위 파일만 지움) · 화면이 부를 때마다 작업 사본을 맨 위에 만든다
//   (/save 가 작업 사본을 지워도 넘어온 원본은 남아 다시 쓸 수 있다).
export const HANDOFF_DIR = path.join(UPLOAD_DIR, 'team-handoff');
const HANDOFF_KEEP_MS = 24 * 60 * 60 * 1000;

const uniqueName = (ext: string) => `${Date.now()}-${Math.round(Math.random() * 1E9)}${ext.toLowerCase()}`;

/**
 * 맨 위에 올라온 임시 파일을 보관 폴더로 옮기고 보관 이름을 돌려준다.
 * stableKey(허가 id:Team 멱등 키) = 이름을 그 키로 고정 — 같은 키로 다시 넘기면 같은 이름에 덮어써(같은 명단) 앞 줄이 가리키는 파일이 늘 남는다
 * (저장 결과를 모른 채 끝난 앞 시도가 파일을 지웠어도 · 다시 넘김이 지우지 않아도 됨 · 3R). 키 없음(옛 Team) = 올라온 이름 그대로.
 */
export function keepHandoffFile(tmpPath: string, stableKey: string | null = null): string {
  fs.mkdirSync(HANDOFF_DIR, { recursive: true });
  const name = stableKey
    ? `h-${createHash('sha256').update(stableKey).digest('hex').slice(0, 32)}${path.extname(tmpPath).toLowerCase()}`
    : path.basename(tmpPath);
  fs.renameSync(tmpPath, path.join(HANDOFF_DIR, name));
  return name;
}

/** 보관 파일 지우기(넘기기 실패 뒤 · 없으면 그대로) */
export function dropHandoffFile(name: string): void {
  try { fs.unlinkSync(path.join(HANDOFF_DIR, path.basename(name))); } catch { /* 없음 */ }
}

/** 보관 파일의 작업 사본(맨 위 · 새 이름) 경로 — 보관 파일이 없으면 null */
export function handoffWorkingCopy(name: string): string | null {
  const src = path.join(HANDOFF_DIR, path.basename(name));
  if (!fs.existsSync(src)) return null;
  // ponytail: 부를 때마다 사본 하나 · 1시간 정리가 지운다 · 사본이 쌓이는 게 문제 되면 itemId 로 사본 이름을 고정
  const dst = path.join(UPLOAD_DIR, uniqueName(path.extname(src)));
  fs.copyFileSync(src, dst);
  return dst;
}

/** 24시간 지난 보관 파일 지우기(routes/upload.ts 정리 주기가 부른다) */
export function cleanupHandoffFiles(now = Date.now()): number {
  if (!fs.existsSync(HANDOFF_DIR)) return 0;
  let n = 0;
  for (const f of fs.readdirSync(HANDOFF_DIR)) {
    const p = path.join(HANDOFF_DIR, f);
    try {
      const st = fs.statSync(p);
      if (st.isFile() && now - st.mtimeMs > HANDOFF_KEEP_MS) { fs.unlinkSync(p); n++; }
    } catch { /* 개별 파일 오류 무시 */ }
  }
  return n;
}

// 파일 저장 설정
export const uploadDiskStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = UPLOAD_DIR;
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, uniqueSuffix + ext);
  }
});

export const uploadFileFilter: multer.Options['fileFilter'] = (req, file, cb) => {
  const allowedTypes = ['.xlsx', '.xls', '.csv'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowedTypes.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('지원하지 않는 파일 형식입니다.'));
  }
};

/**
 * 저장된 명단 파일을 읽어 /parse 응답을 만든다(redis 메타 저장 포함).
 * allData는 includeData일 때만 포함 (직접발송/주소록용) · 고객DB 업로드는 allData 불필요 (/save에서 파일 직접 재파싱)
 * 던짐 = 호출부가 500 으로 접는다(옛 /parse catch 그대로).
 */
export async function parseUploadedFile(filePath: string, includeData: boolean, ownerCompanyId?: string): Promise<{ status: number; body: any }> {
  const workbook = XLSX.readFile(filePath, {
    type: 'file',
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
    cellDates: true,   // ★ 날짜 셀을 Date 객체로 변환
    raw: false,         // ★ 셀 포매팅 적용 (숫자 정밀도 유지)
    sheetStubs: false,
  });
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];

  let data = dropEmptyColumns(XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: null }) as any[][]);

  if (data.length === 0) {
    return { status: 400, body: { error: '파일이 비어있습니다.' } };
  }

  // ★ 2026-09-27 한줄로 V2 R144 — 헤더·행 나누기 CT 하나(파싱·매핑 검증·백그라운드 저장 3경로가 같은 결과).
  //   헤더 있는 파일 = 빈 잡열 제외 + 중복 헤더 접미사 · 없는 파일 = 컬럼N 이름 + 첫 행부터 데이터.
  const { headers, rows: dataRows } = splitHeaderRows(data);

  // 미리보기 (최대 5행)
  // ★ D100: Date 객체를 YYYY-MM-DD로 변환 — normalizeDate 컨트롤타워 사용 (인라인 금지)
  const preview = dataRows.slice(0, 5).map(row => {
    const obj: any = {};
    headers.forEach((h, idx) => {
      let val = row[idx];
      if (val instanceof Date) {
        val = normalizeDate(val) || val;
      }
      obj[h] = val;
    });
    return obj;
  });

  const totalRows = dataRows.length;
  const fileId = path.basename(filePath);

  // Redis에 메타 저장 (/save에서 활용 — 파일 재파싱 없이 totalRows 확인)
  await redis.set(`upload:${fileId}:meta`, JSON.stringify({
    totalRows,
    headers
  }), 'EX', CACHE_TTL.uploadMeta); // 10분
  if (ownerCompanyId) await markUploadOwner(fileId, ownerCompanyId);

  const response: any = {
    success: true,
    fileId,
    headers,
    preview,
    totalRows
  };

  // 직접발송/주소록용: includeData=true일 때만 allData 포함
  // ★ D100: Date 객체를 YYYY-MM-DD 문자열로 변환 — normalizeDate 컨트롤타워 사용
  //   근본 원인: JSON.stringify(Date) → UTC ISO 문자열("1995-02-28T15:00:00.000Z") → 프론트에서 하루 밀림
  if (includeData) {
    response.allData = dataRows.map(row => {
      const obj: any = {};
      headers.forEach((h, idx) => {
        let val = row[idx];
        if (val instanceof Date) {
          val = normalizeDate(val) || val;
        }
        obj[h] = val;
      });
      return obj;
    });
  }

  return { status: 200, body: response };
}
