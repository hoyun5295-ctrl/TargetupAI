#!/bin/bash
# ============================================================================
# 정보성 경보를 한줄로 아침 묶음(system_alert_digest)에 넣는다 — 셸 감시(보안 감시 · 비토 감시 매일 요약)용
#   ★ 2026-12-17 경보 정리 A안(docs/2026-12-17-alert-digest-design.md §4-4) · 백엔드 넣기(utils/alert-digest.ts enqueueDigest)와 같은 INSERT.
#   보내기는 백엔드가 KST 09:10 이후 하루 한 통(메일만).
#
# 사용: alert-digest-add <dedupKey> <제목> <본문>
#   값은 psql 변수로만 넣는다(:'k' · 셸 글을 SQL 에 이어 붙이지 않는다).
#   넣기 실패(표 없음 · DB 장애 · docker 없음) = 공용 입구 메일만으로 바로 보낸다(경보를 잃지 않는다) · 그것도 실패면 exit 1.
# ============================================================================
set -uo pipefail
export PATH="/usr/local/bin:/usr/bin:/bin:${PATH:-}"

KEY="${1:-}"
SUBJECT="${2:-}"
BODY="${3:-}"
[[ -n "${KEY}" && -n "${SUBJECT}" ]] || { echo "사용: alert-digest-add <dedupKey> <제목> <본문>" >&2; exit 2; }

PG_CONTAINER="${ALERT_DIGEST_PG:-targetup-postgres}"
OPS_ALERT="${OPS_ALERT:-/usr/local/bin/ops-alert}"
KIND="${KEY%%:*}"
# 본문 상한 = 백엔드 DIGEST_BODY_MAX_CHARS(20,000자 · 한 줄이 늘 아침 메일 한 통에 들어가게) · 넘으면 끝에 생략 표시
STORE_BODY="${BODY}"
(( ${#STORE_BODY} > 20000 )) && STORE_BODY="${STORE_BODY:0:19970}"$'\n…(본문이 길어 이하 생략)'

if docker exec -i "${PG_CONTAINER}" psql -U targetup targetup -X -q -v ON_ERROR_STOP=1 \
     -v k="${KEY:0:300}" -v kind="${KIND:0:120}" -v s="${SUBJECT:0:300}" -v b="${STORE_BODY}" >/dev/null <<'SQL'
INSERT INTO system_alert_digest (dedup_key, kind, company_id, subject, body)
VALUES (:'k', :'kind', NULL, :'s', :'b')
ON CONFLICT (dedup_key) WHERE sent_at IS NULL
DO UPDATE SET hits = system_alert_digest.hits + 1, last_at = now(), subject = EXCLUDED.subject, body = EXCLUDED.body;
SQL
then
  echo "[alert-digest-add] 아침 묶음에 넣음: ${KEY}"
  exit 0
fi

echo "[alert-digest-add] 넣기 실패 · 메일만으로 바로 보냄: ${KEY}" >&2
[[ -x "${OPS_ALERT}" ]] || { echo "[alert-digest-add] 공용 입구 없음(${OPS_ALERT})" >&2; exit 1; }
OPS_ALERT_CHANNELS=mail "${OPS_ALERT}" "${SUBJECT}" "${BODY}"
