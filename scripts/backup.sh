#!/bin/bash
# ============================================================================
# 한줄로 암호화 백업 (PG + MySQL) + Team 한줄로(teamhanjullo DB + shared/files · 맨 뒤 절)
#   dump → gzip → GPG 공개키 암호화 → 로컬(62) + 오프사이트(59)
#   복호화는 Harold 개인키(오프라인)로만 가능. 서버엔 공개키만 존재.
#   → 서버/59/클라우드가 털려도 암호문뿐이라 아무도 못 엶.
#
# repo 버전관리 대상. 서버 배포:
#   cp scripts/backup.sh /home/administrator/backups/backup.sh && chmod +x
# cron (SHELL=/bin/bash 전제, source 없이 직접 호출):
#   0 3 * * * /home/administrator/backups/backup.sh >> /home/administrator/backups/cron.log 2>&1
# ============================================================================
set -euo pipefail

### ── 설정 ────────────────────────────────────────────────────────────────
GPG_RECIPIENT="C37BE420302EB51FAD8CF6C0EBC163F87CFFBFF8"   # Hanjul Backup 2026-09 공개키 지문 (★0922 교체 · 옛 키 EFF068D1…BFA1 은 암호 분실 · 옛 암호문은 존치)
BACKUP_DIR="${BACKUP_DIR:-/home/administrator/backups}"   # 시험만 env 로 덮는다(cron 은 env 를 주지 않는다 · scripts/tests/backup-team.test.sh)

PG_CONTAINER="targetup-postgres"; PG_USER="targetup"; PG_DB="targetup"
MYSQL_CONTAINER="targetup-mysql"; MYSQL_USER="smsuser"; MYSQL_DB="smsdb"
# MYSQL_BACKUP_PASS, ALERT_CMD 는 ${BACKUP_DIR}/.env 에서 로드 (chmod 600)
# 경보 = 공용 입구 ops-alert(문자 + 메일 · ROOT-LEDGER R14) · ALERT_CMD 를 여기서 직접 부르지 않는다
OPS_ALERT="${OPS_ALERT:-/usr/local/bin/ops-alert}"

# 오프사이트 (59, backup 키). 암호문이라 59 접근자가 봐도 평문 노출 0.
REMOTE_HOST="58.227.193.59"; REMOTE_PORT="27616"; REMOTE_USER="backup"
REMOTE_PATH="/home/backup/targetup"; SSH_KEY="/home/administrator/.ssh/id_rsa_backup"

LOCAL_RETENTION_DAYS=7
MIN_PG_BYTES=1000000       # 1MB 미만 = 빈/실패 덤프로 간주 (20바이트 사고 재발 차단)
MIN_MYSQL_BYTES=10000      # 10KB 미만 = 빈/실패 덤프로 간주
### ───────────────────────────────────────────────────────────────────────

[[ -f "${BACKUP_DIR}/.env" ]] && { set -a; source "${BACKUP_DIR}/.env"; set +a; }
# 암호문 판정 = `file` 이름표. 같은 키 · 같은 암호문 꼴이라도 첫 패킷(세션 키) 길이 바이트에 따라 이름이 둘로 갈린다
#   85 02 0c 03 … → "PGP RSA encrypted session key - keyid …" / 85 02 0b 03 … → "GPG encrypted data"
#   (2026-11-27 03:00 MySQL 산출물이 뒤의 꼴이라 옛 문구 "PGP.*encrypted" 가 암호문을 실패로 판정 · ROOT-LEDGER R110)
#   gzip · 평문은 어느 쪽에도 안 걸린다. 문구는 이 함수 안 글자로만 둔다(변수로 두면 .env 가 덮을 수 있다) · .env 를 읽은 뒤 정의
#   시험 = scripts/tests/backup-pgp-label.test.sh(이 줄을 그대로 실행해 실제 file 로 판정)
is_pgp_ciphertext() { file -b "$1" | grep -qiE 'PGP.*encrypted|GPG encrypted data'; }
: "${MYSQL_BACKUP_PASS:?MYSQL_BACKUP_PASS 미설정 (.env 확인)}"

TS=$(date +%Y%m%d_%H%M%S)
log(){ echo "[$(date '+%F %T')] $*"; }
# 실패 알림 한 곳(한줄로 · Team) — 로그 · 실패 표식을 못 써도(디스크 가득 등) 경보는 보낸다 · 끝나면 부른 쪽이 실패로 끝낸다
#   $1 = 경보 제목 · $2 = 실패 표식 파일 이름 · $3 = 사유
fail_alert(){
  log "!! $1: $3" || true
  { echo "$(date '+%F %T') FAILED: $3" > "${BACKUP_DIR}/$2"; } 2>/dev/null || log "!! 실패 표식(${2})을 쓰지 못함" || true
  if [[ -x "${OPS_ALERT}" ]]; then "${OPS_ALERT}" "$1" "$3" || true
  else log "!! 공용 경보(${OPS_ALERT}) 없음 — 경보를 못 보냄" || true; fi
}
alert(){ fail_alert "한줄로 백업 실패" LAST_FAILED "$1"; }
trap 'alert "라인 ${LINENO} 중단(직전 명령 실패)"' ERR

log "===== 백업 시작 (${TS}) ====="

# 1) PostgreSQL: dump → gzip → gpg 암호화
PG_OUT="${BACKUP_DIR}/pg_${PG_DB}_${TS}.sql.gz.gpg"
log "PostgreSQL 덤프+암호화..."
docker exec "${PG_CONTAINER}" pg_dump -U "${PG_USER}" "${PG_DB}" \
  | gzip \
  | gpg --batch --yes --trust-model always --encrypt --recipient "${GPG_RECIPIENT}" -o "${PG_OUT}"
PG_SZ=$(stat -c%s "${PG_OUT}")
(( PG_SZ >= MIN_PG_BYTES )) || { alert "PG 산출물 과소 ${PG_SZ}B (<${MIN_PG_BYTES})"; exit 1; }
log "PostgreSQL 완료: $(numfmt --to=iec "${PG_SZ}" 2>/dev/null || echo "${PG_SZ}B")"

# 2) MySQL: dump → gzip → gpg 암호화
MY_OUT="${BACKUP_DIR}/mysql_${MYSQL_DB}_${TS}.sql.gz.gpg"
log "MySQL 덤프+암호화..."
docker exec "${MYSQL_CONTAINER}" mysqldump -u"${MYSQL_USER}" -p"${MYSQL_BACKUP_PASS}" \
  --single-transaction --no-tablespaces --skip-lock-tables \
  --ignore-table="${MYSQL_DB}.SMSQ_SEND" "${MYSQL_DB}" \
  | gzip \
  | gpg --batch --yes --trust-model always --encrypt --recipient "${GPG_RECIPIENT}" -o "${MY_OUT}"
MY_SZ=$(stat -c%s "${MY_OUT}")
(( MY_SZ >= MIN_MYSQL_BYTES )) || { alert "MySQL 산출물 과소 ${MY_SZ}B (<${MIN_MYSQL_BYTES})"; exit 1; }
log "MySQL 완료: $(numfmt --to=iec "${MY_SZ}" 2>/dev/null || echo "${MY_SZ}B")"

# 3) 형식 검증 — 서버엔 개인키가 없어 복호화 불가. PGP 암호문 구조만 확인
#    (완전 무결성 = 복원 테스트에서 개인키로 복호+gunzip -t 검증)
is_pgp_ciphertext "${PG_OUT}" || { alert "PG 산출물이 PGP 암호문 아님(암호화 실패 의심)"; exit 1; }
is_pgp_ciphertext "${MY_OUT}" || { alert "MySQL 산출물이 PGP 암호문 아님(암호화 실패 의심)"; exit 1; }

# 4) 오프사이트 전송 (암호문 → 59 안전)
log "59 오프사이트 전송..."
scp -P "${REMOTE_PORT}" -i "${SSH_KEY}" -o StrictHostKeyChecking=accept-new \
  "${PG_OUT}" "${MY_OUT}" "${REMOTE_USER}@${REMOTE_HOST}:${REMOTE_PATH}/"
log "전송 완료"

# 5) 로컬 보관정책 (암호문만 대상)
find "${BACKUP_DIR}" -maxdepth 1 -name "*.sql.gz.gpg" -mtime +${LOCAL_RETENTION_DAYS} -delete
log "로컬 정리 완료 (${LOCAL_RETENTION_DAYS}일 초과 삭제)"

# 6) 성공 마킹 (backup-monitor.sh 가 이 시각으로 신선도 판단)
date '+%F %T' > "${BACKUP_DIR}/LAST_SUCCESS"
rm -f "${BACKUP_DIR}/LAST_FAILED"
log "===== 백업 성공 완료 ====="

### ── Team 한줄로(teamhanjullo DB + shared/files · Team design.md §22-2) ──────────
#   위 1 ~ 6(한줄로AI)이 다 끝난 뒤에만 돈다 · 여기서 실패해도 위 결과(LAST_SUCCESS)는 그대로 · 경보 · 표식은 Team 것만
#   덤프 먼저 · 파일 묶음 나중 — Team 파일 몸은 한 번 쓰면 지우지 않아 덤프가 가리키는 몸은 묶을 때 늘 있다
#   임시 이름(*.tmp-* · 올리기 = 임시 이름 → rename)은 묶지 않는다 · 고객 DB(shared/dbfiles)는 넣지 않는다(§16)
#   Team 산출물 = 백업 폴더 안 team/ — 위 5)의 한줄로AI 정리(-maxdepth 1)가 닿지 않는다 · Team 쌍(덤프 · 파일 묶음)은 11)에서만 함께 정리
TEAM_ROOT="${TEAM_ROOT:-/home/administrator/team-hanjullo}"; TEAM_DB="teamhanjullo"
TEAM_OUT="${BACKUP_DIR}/team"
MIN_TEAM_PG_BYTES=4000     # 실측 15,850B(1129 · gzip 뒤) · 빈/실패 덤프 = 수십 바이트
team_alert(){ fail_alert "Team 백업 실패" LAST_FAILED_TEAM "$1"; }
trap 'team_alert "라인 ${LINENO} 중단(직전 명령 실패)"' ERR
mkdir -p "${TEAM_OUT}"

# 7) Team DB: dump → gzip → gpg 암호화
TEAM_PG_OUT="${TEAM_OUT}/pg_${TEAM_DB}_${TS}.sql.gz.gpg"
log "Team DB 덤프+암호화..."
docker exec "${PG_CONTAINER}" pg_dump -U "${PG_USER}" "${TEAM_DB}" \
  | gzip \
  | gpg --batch --yes --trust-model always --encrypt --recipient "${GPG_RECIPIENT}" -o "${TEAM_PG_OUT}"
TEAM_PG_SZ=$(stat -c%s "${TEAM_PG_OUT}")
(( TEAM_PG_SZ >= MIN_TEAM_PG_BYTES )) || { team_alert "Team DB 산출물 과소 ${TEAM_PG_SZ}B (<${MIN_TEAM_PG_BYTES})"; exit 1; }

# 8) Team 파일(shared/files 만): tar → gpg 암호화
TEAM_FILES_OUT="${TEAM_OUT}/team_files_${TS}.tar.gpg"
log "Team 파일 묶음+암호화..."
tar -C "${TEAM_ROOT}/shared" -cf - --exclude='*.tmp-*' files \
  | gpg --batch --yes --trust-model always --encrypt --recipient "${GPG_RECIPIENT}" -o "${TEAM_FILES_OUT}"

# 9) 형식 검증
is_pgp_ciphertext "${TEAM_PG_OUT}" || { team_alert "Team DB 산출물이 PGP 암호문 아님(암호화 실패 의심)"; exit 1; }
is_pgp_ciphertext "${TEAM_FILES_OUT}" || { team_alert "Team 파일 산출물이 PGP 암호문 아님(암호화 실패 의심)"; exit 1; }

# 10) 오프사이트 전송
log "Team 59 오프사이트 전송..."
scp -P "${REMOTE_PORT}" -i "${SSH_KEY}" -o StrictHostKeyChecking=accept-new \
  "${TEAM_PG_OUT}" "${TEAM_FILES_OUT}" "${REMOTE_USER}@${REMOTE_HOST}:${REMOTE_PATH}/"

# 11) Team 로컬 보관정책(team/ 만 · 성공한 날에만) — 쌍(같은 이름 시각의 덤프 · 묶음)마다 이름의 시각으로 한 번 판정한다
#     파일마다 수정 시각으로 보면 앞서 쓴 덤프만 7일 경계를 넘어 쌍이 갈라진다(구현 2R #1) · 시각 글자는 고정 폭이라 글자 비교 = 시각 비교
team_prune(){
  local cutoff f ts
  cutoff=$(date -d "-${LOCAL_RETENTION_DAYS} days" +%Y%m%d_%H%M%S)
  for f in "${TEAM_OUT}/pg_${TEAM_DB}_"*.sql.gz.gpg "${TEAM_OUT}/team_files_"*.tar.gpg; do
    [[ -e "$f" ]] || continue
    ts=$(basename "$f" | grep -oE '[0-9]{8}_[0-9]{6}') || continue
    if [[ "$ts" < "$cutoff" ]]; then rm -f "$f"; fi
  done
}
team_prune

# 12) Team 성공 마킹 (backup-monitor.sh 가 같은 기준으로 본다)
date '+%F %T' > "${BACKUP_DIR}/LAST_SUCCESS_TEAM"
rm -f "${BACKUP_DIR}/LAST_FAILED_TEAM"
log "===== Team 백업 성공 완료 ====="
