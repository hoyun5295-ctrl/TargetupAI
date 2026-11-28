#!/bin/bash
# ============================================================================
# 한줄로 백업 신선도 감시
#   LAST_SUCCESS 가 MAX_AGE_HOURS 이상 오래됐거나 없으면 알림.
#   → backup.sh 자체가 "아예 안 돈" 경우까지 잡는 안전망
#     (2026-04 크론 source/dash 실패로 3개월 조용히 죽었던 사고 재발 차단).
# cron (별도):  30 8 * * * /home/administrator/backups/backup-monitor.sh >> /home/administrator/backups/monitor.log 2>&1
# ============================================================================
set -euo pipefail
BACKUP_DIR="${BACKUP_DIR:-/home/administrator/backups}"   # 시험만 env 로 덮는다(scripts/tests/backup-team.test.sh)
MAX_AGE_HOURS=26          # 매일 03:00 백업 기준, 26h 넘으면 이상
[[ -f "${BACKUP_DIR}/.env" ]] && { set -a; source "${BACKUP_DIR}/.env"; set +a; }
# 경보 = 공용 입구 ops-alert(문자 + 메일 · ROOT-LEDGER R14)
OPS_ALERT="${OPS_ALERT:-/usr/local/bin/ops-alert}"

# 표식 하나를 본다 — $1 = 표식 파일 · $2 = 경보 제목 · $3 = 표식이 없을 때 문구 · 경보를 냈으면 1
check_mark(){
  local mark="${BACKUP_DIR}/$1" msg="" age_h
  if [[ ! -f "${mark}" ]]; then
    msg="$3"
  else
    age_h=$(( ( $(date +%s) - $(stat -c%Y "${mark}") ) / 3600 ))
    (( age_h > MAX_AGE_HOURS )) && msg="마지막 성공 백업이 ${age_h}시간 전 (기준 ${MAX_AGE_HOURS}h 초과)"
  fi
  [[ -z "${msg}" ]] && return 0
  echo "[$(date '+%F %T')] ALERT($2): ${msg}"
  if [[ -x "${OPS_ALERT}" ]]; then "${OPS_ALERT}" "$2" "${msg}" || true
  else echo "[$(date '+%F %T')] 공용 경보(${OPS_ALERT}) 없음 — 경보를 못 보냄"; fi
  return 1
}

rc=0
check_mark LAST_SUCCESS "한줄로 백업 이상" "백업 성공 기록(LAST_SUCCESS) 없음 — 한 번도 성공 못함" || rc=1
check_mark LAST_SUCCESS_TEAM "Team 백업 이상" "Team 백업 성공 기록(LAST_SUCCESS_TEAM) 없음 — 한 번도 성공 못함" || rc=1
(( rc == 0 )) || exit 1
echo "[$(date '+%F %T')] OK: 백업 신선도 정상(한줄로 · Team)"
