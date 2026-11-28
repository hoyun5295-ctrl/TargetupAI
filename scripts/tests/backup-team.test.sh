#!/bin/bash
# Team 한줄로 백업 절 시험 (Team design.md §22-2 · §22-8)
#
# backup.sh 를 그대로 돌리되 docker · gpg · scp · file 을 PATH 의 가짜로 바꾼다(gpg 가짜 = 입력을 그대로 써서 묶음 안을 볼 수 있게).
#   성공 = 한줄로AI 산출물 · 전송 · LAST_SUCCESS 가 Team 절보다 먼저 · Team 산출물 둘 · LAST_SUCCESS_TEAM · 묶음에 dbfiles · 임시 이름 0 · Team 7일 정리
#   Team 산출물 = 백업 폴더 안 team/(한줄로AI 7일 정리가 닿지 않는다 · Team 쌍은 Team 절만 함께 정리 · 구현 1R #2) · 정리 = 이름의 시각으로 쌍마다(구현 2R #1)
#   Team 덤프 실패 · 과소 = LAST_SUCCESS 는 새 시각 · 경보 「Team 백업 실패」 · LAST_SUCCESS_TEAM 그대로 · LAST_FAILED_TEAM · 지난 Team 쌍은 그대로
#   실패 표식을 못 써도(디스크 가득 = 표식 자리가 폴더) 경보는 간다 — 한줄로 · Team 두 경보가 같은 함수(구현 1R #4)
#   backup-monitor.sh = LAST_SUCCESS_TEAM 이 없거나 26시간 넘으면 「Team 백업 이상」 · 한줄로 판정은 지금 그대로
# 실행: bash scripts/tests/backup-team.test.sh

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKUP_SH="$SCRIPT_DIR/../backup.sh"
MONITOR_SH="$SCRIPT_DIR/../backup-monitor.sh"
FAILED=0
PASSED=0
ok()  { PASSED=$((PASSED + 1)); echo "  PASS  $1"; }
bad() { FAILED=$((FAILED + 1)); echo "  FAIL  $1"; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
BIN="$T/bin"; mkdir -p "$BIN"

# 가짜 명령들 — 부른 순서를 $T/calls 에 남긴다
cat > "$BIN/docker" <<'EOF'
#!/bin/bash
case "$*" in
  *pg_dump*teamhanjullo*)
    [ -e "$BACKUP_DIR/LAST_SUCCESS" ] && echo "team-dump: LAST_SUCCESS 있음" >> "$T/calls" || echo "team-dump: LAST_SUCCESS 없음" >> "$T/calls"
    [ -e "$T/fail_team" ] && exit 1
    [ -e "$T/small_team" ] && { head -c 100 /dev/urandom; exit 0; }
    head -c 6000 /dev/urandom ;;
  *pg_dump*) echo "pg_dump targetup" >> "$T/calls"; [ -e "$T/fail_pg" ] && exit 1; head -c 1100000 /dev/urandom ;;
  *mysqldump*) echo "mysqldump" >> "$T/calls"; head -c 20000 /dev/urandom ;;
  *) exit 2 ;;
esac
EOF
cat > "$BIN/gpg" <<'EOF'
#!/bin/bash
out=""
while [ $# -gt 0 ]; do [ "$1" = "-o" ] && { out="$2"; shift; }; shift; done
cat > "$out"
echo "gpg $(basename "$out")" >> "$T/calls"
EOF
cat > "$BIN/file" <<'EOF'
#!/bin/bash
echo "PGP RSA encrypted session key - keyid 00000000 00000000 RSA (Encrypt or Sign) 4096b ."
EOF
cat > "$BIN/scp" <<'EOF'
#!/bin/bash
echo "scp $*" >> "$T/calls"
EOF
cat > "$T/alert" <<'EOF'
#!/bin/bash
echo "$1|$2" >> "$T/alerts"
EOF
chmod +x "$BIN"/* "$T/alert"

# Team 저장소 자리 — 시안 · 방 파일 · 직원 사진 + 임시 이름 + 고객 DB(dbfiles)
TEAM="$T/team"
mkdir -p "$TEAM/shared/files/co1" "$TEAM/shared/files/_staff" "$TEAM/shared/dbfiles/co1"
echo a > "$TEAM/shared/files/co1/f1"
echo p > "$TEAM/shared/files/_staff/p1"
echo t > "$TEAM/shared/files/co1/f2.tmp-123"
echo u > "$TEAM/shared/files/_staff/p2.tmp-77-0f3a"
echo d > "$TEAM/shared/dbfiles/co1/x1"

run_backup() { # $1 = 백업 폴더
  mkdir -p "$1"; : > "$T/calls"; rm -f "$T/alerts"
  env PATH="$BIN:$PATH" T="$T" BACKUP_DIR="$1" TEAM_ROOT="$TEAM" MYSQL_BACKUP_PASS=x OPS_ALERT="$T/alert" \
    bash "$BACKUP_SH" > "$T/out.log" 2>&1
}
one() { ls "$1"/$2 2>/dev/null | head -1; }

echo "[1] 성공"
B="$T/b1"; mkdir -p "$B/team"
touch -d "8 days ago" "$B/team/team_files_20000101_000000.tar.gpg" "$B/team/pg_teamhanjullo_20000101_000000.sql.gz.gpg"
touch -d "8 days ago" "$B/keep_me.txt"
run_backup "$B"; rc=$?
check "종료 0" "[ $rc -eq 0 ]"
check "한줄로AI 산출물 둘" "[ -n \"\$(one $B 'pg_targetup_*.sql.gz.gpg')\" ] && [ -n \"\$(one $B 'mysql_smsdb_*.sql.gz.gpg')\" ]"
check "Team DB 산출물(team/)" "[ -n \"\$(one $B/team 'pg_teamhanjullo_2*.sql.gz.gpg')\" ] && [ \"\$(one $B/team 'pg_teamhanjullo_2*.sql.gz.gpg')\" != \"$B/team/pg_teamhanjullo_20000101_000000.sql.gz.gpg\" ]"
check "백업 폴더 바로 아래에 Team 산출물 0" "[ -z \"\$(one $B 'pg_teamhanjullo_*')\" ] && [ -z \"\$(one $B 'team_files_*')\" ]"
TF="$(ls "$B"/team/team_files_2*.tar.gpg 2>/dev/null | grep -v 20000101 | head -1)"
check "Team 파일 산출물" "[ -n \"$TF\" ]"
check "LAST_SUCCESS · LAST_SUCCESS_TEAM" "[ -e $B/LAST_SUCCESS ] && [ -e $B/LAST_SUCCESS_TEAM ]"
check "Team 덤프 때 LAST_SUCCESS 가 이미 있다(한줄로AI 절이 먼저 끝남)" "grep -q 'team-dump: LAST_SUCCESS 있음' $T/calls"
LIST="$(tar -tf "$TF" 2>/dev/null)"
check "묶음에 시안 · 직원 사진" "printf '%s\n' \"\$LIST\" | grep -qx 'files/co1/f1' && printf '%s\n' \"\$LIST\" | grep -qx 'files/_staff/p1'"
check "묶음에 dbfiles 0" "! printf '%s\n' \"\$LIST\" | grep -q dbfiles"
check "묶음에 임시 이름 0" "! printf '%s\n' \"\$LIST\" | grep -q '\.tmp-'"
check "59 전송에 Team 산출물 둘" "grep '^scp' $T/calls | grep -q pg_teamhanjullo_ && grep '^scp' $T/calls | grep -q team_files_"
check "8일 지난 Team 산출물 정리(둘 다)" "[ ! -e $B/team/team_files_20000101_000000.tar.gpg ] && [ ! -e $B/team/pg_teamhanjullo_20000101_000000.sql.gz.gpg ]"
check "다른 이름은 그대로" "[ -e $B/keep_me.txt ]"

echo "[1-1] Team 정리 = 이름의 시각으로 쌍마다 한 번(두 파일의 수정 시각이 7일 경계 양쪽에 놓여도 함께 · 구현 2R #1)"
B="$T/b6"; mkdir -p "$B/team"
OLD=$(date -d '-8 days' +%Y%m%d_%H%M%S); NEW=$(date -d '-6 days' +%Y%m%d_%H%M%S)
touch -d "8 days ago" "$B/team/pg_teamhanjullo_${OLD}.sql.gz.gpg"
touch -d "7 days ago 1 hour ago" "$B/team/team_files_${OLD}.tar.gpg"   # 덤프만 경계 밖 · 묶음은 경계 안(따로 판정하면 갈라진다)
touch -d "9 days ago" "$B/team/pg_teamhanjullo_${NEW}.sql.gz.gpg"      # 이름의 시각은 6일 전 · 수정 시각만 오래됨
touch -d "6 days ago" "$B/team/team_files_${NEW}.tar.gpg"
run_backup "$B"; rc=$?
check "종료 0" "[ $rc -eq 0 ]"
check "이름 시각 8일 전 쌍 = 둘 다 지움" "[ ! -e $B/team/pg_teamhanjullo_${OLD}.sql.gz.gpg ] && [ ! -e $B/team/team_files_${OLD}.tar.gpg ]"
check "이름 시각 6일 전 쌍 = 둘 다 그대로" "[ -e $B/team/pg_teamhanjullo_${NEW}.sql.gz.gpg ] && [ -e $B/team/team_files_${NEW}.tar.gpg ]"
check "경보 0" "[ ! -e $T/alerts ]"

echo "[2] Team 덤프 실패"
B="$T/b2"; mkdir -p "$B/team"; echo "old" > "$B/LAST_SUCCESS_TEAM"; touch "$T/fail_team"
touch -d "9 days ago" "$B/team/pg_teamhanjullo_20000101_000000.sql.gz.gpg" "$B/team/team_files_20000101_000000.tar.gpg"
run_backup "$B"; rc=$?; rm -f "$T/fail_team"
check "종료 0 아님" "[ $rc -ne 0 ]"
check "LAST_SUCCESS 는 새로 씀" "[ -e $B/LAST_SUCCESS ]"
check "경보 = Team 백업 실패" "grep -q '^Team 백업 실패|' $T/alerts && ! grep -q '^한줄로 백업 실패|' $T/alerts"
check "LAST_SUCCESS_TEAM 그대로" "[ \"\$(cat $B/LAST_SUCCESS_TEAM)\" = old ]"
check "LAST_FAILED_TEAM 남김 · LAST_FAILED 없음" "[ -e $B/LAST_FAILED_TEAM ] && [ ! -e $B/LAST_FAILED ]"
check "실패한 날 = 지난 Team 쌍 둘 다 그대로(한줄로AI 정리가 하나만 지우지 않는다)" "[ -e $B/team/pg_teamhanjullo_20000101_000000.sql.gz.gpg ] && [ -e $B/team/team_files_20000101_000000.tar.gpg ]"

echo "[3] Team 덤프 과소"
B="$T/b3"; touch "$T/small_team"
run_backup "$B"; rc=$?; rm -f "$T/small_team"
check "종료 0 아님 · 경보 Team 백업 실패 · LAST_SUCCESS_TEAM 없음" "[ $rc -ne 0 ] && grep -q '^Team 백업 실패|.*과소' $T/alerts && [ ! -e $B/LAST_SUCCESS_TEAM ]"

echo "[3-1] 실패 표식을 못 써도 경보는 간다(표식 자리가 폴더 = 쓰기 실패)"
B="$T/b4"; mkdir -p "$B/LAST_FAILED_TEAM"; touch "$T/fail_team"
run_backup "$B"; rc=$?; rm -f "$T/fail_team"
check "Team = 종료 0 아님 · 경보 Team 백업 실패" "[ $rc -ne 0 ] && grep -q '^Team 백업 실패|' $T/alerts"
B="$T/b5"; mkdir -p "$B/LAST_FAILED"; touch "$T/fail_pg"
run_backup "$B"; rc=$?; rm -f "$T/fail_pg"
check "한줄로 = 종료 0 아님 · 경보 한줄로 백업 실패 · Team 절은 돌지 않음" "[ $rc -ne 0 ] && grep -q '^한줄로 백업 실패|' $T/alerts && ! grep -q 'team-dump' $T/calls"

echo "[4] 감시 backup-monitor.sh"
mon() { # $1 = 폴더
  rm -f "$T/alerts"
  env T="$T" BACKUP_DIR="$1" OPS_ALERT="$T/alert" bash "$MONITOR_SH" > "$T/mon.log" 2>&1
}
M="$T/m1"; mkdir -p "$M"; touch "$M/LAST_SUCCESS" "$M/LAST_SUCCESS_TEAM"
mon "$M"; rc=$?
check "둘 다 새것 = 0 · 경보 0" "[ $rc -eq 0 ] && [ ! -e $T/alerts ]"
touch -d "30 hours ago" "$M/LAST_SUCCESS_TEAM"
mon "$M"; rc=$?
check "Team 30시간 = Team 백업 이상만" "[ $rc -ne 0 ] && grep -q '^Team 백업 이상|' $T/alerts && ! grep -q '^한줄로 백업 이상|' $T/alerts"
rm -f "$M/LAST_SUCCESS_TEAM"
mon "$M"; rc=$?
check "Team 표식 없음 = Team 백업 이상" "[ $rc -ne 0 ] && grep -q '^Team 백업 이상|' $T/alerts"
M="$T/m2"; mkdir -p "$M"; touch "$M/LAST_SUCCESS_TEAM"; touch -d "30 hours ago" "$M/LAST_SUCCESS"
mon "$M"; rc=$?
check "한줄로 30시간 = 지금 문구 그대로" "[ $rc -ne 0 ] && grep -q '^한줄로 백업 이상|마지막 성공 백업이 30시간 전 (기준 26h 초과)$' $T/alerts && ! grep -q '^Team' $T/alerts"

echo
echo "결과: PASS $PASSED · FAIL $FAILED"
[ "$FAILED" -eq 0 ]
