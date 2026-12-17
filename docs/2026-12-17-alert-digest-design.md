# 운영 경보 정리 · 등급 셋 + 아침 묶음 설계서 (2026-12-17 · A안)

> 접수 = 1217 Harold(일본 출장 중) 「알람이 계속오잖아 답답하네 … 서팀장도 알람오니까 걱정하잖아 우리 지금 알람이 두서없이 막와 이것저것」 → 「A 안으로 설계」.
> 소유 = 경보 CT `packages/backend/src/utils/system-alert.ts`(`sendSystemAlert` · `alertPassFailures`) · 새 CT `utils/alert-level.ts`(종류 → 등급) · 새 CT `utils/alert-digest.ts`(아침 묶음) · 셸 입구 `scripts/ops-alert.sh` · 새 셸 도우미 `scripts/alert-digest-add.sh`.
> 상태 = 1217 Harold 「묶음으로 구현 시작」(싱크 멈춤도 묶음) → 구현 끝 · Codex 구현 3R approve(1R 넷 수용 = 본문 자름 · 메일 사이 바뀐 줄 닫음 · 메일 뒤 기록 실패 재발송 · gtm-auth-error 등급 / 2R 하나 = 이론 사례 불수용 · 3R 근거 인정) · 배포 = DEPLOY-LEDGER C193-DDL-1 · G1 · H1 · GW1 · 카드 = STATUS-FEED C193.
> 1R 고침 뒤 묶음 메일 규칙 = 줄은 본문 전부 · 메일 본문 상한 100,000바이트(공용 입구 인자 하나 · 리눅스 128KiB) · 못 실은 줄은 다음 날 · 넣을 때 본문 20,000자 상한(넘으면 끝에 생략 표시) · 닫기 = 읽을 때와 건수가 같은 줄만 · 메일 뒤 기록 실패 = 같은 프로세스는 기록만 다시(재시작 사이면 그날 한 번 더 갈 수 있음 = 잃지 않는 쪽).

## 0. 접수 대조 (이 축이 없으면 접수가 닫히는가)

| 접수 낱말 | 축 | 없으면 |
|---|---|---|
| 알람이 두서없이 막 와 | A1 급한 것 / 정보성 등급을 나눈다 | 매일 요약 · 보안 감시 · 싱크 멈춤이 발송 정체와 같은 문자로 계속 옴 |
| 이것저것 | A2 정보성은 아침 9시 메일 한 통으로 묶는다 | 등급만 나눠도 메일이 여러 통으로 흩어짐 |
| 계속 와 | A3 같은 내용 되풀이를 묶음 안에서 한 줄로 | 6시간 · 하루마다 같은 글이 다시 옴 |
| 서팀장도 걱정 | A4 묶음 줄마다 「할 일 / 기록만」 표시 · 오탐 끄기(비토 템플릿 자동 연결) | 받는 사람이 무엇을 해야 하는지 모름 · 할 일 없는 경보가 섞임 |

빠진 축 0.

## 1. 실측 (1217 Harold .62 출력)

- 공용 입구(`ops-alert` · 문자 + 메일 ceo · suran) 14일 = 하루 3 ~ 6통.
  - 14 비토 감시 매일 요약 · 14 한줄로 보안 감시(같은 항목 매일) · 13 싱크에이전트 멈춤 · 11 자사몰 데이터 지연 · 5 Team 백업 이상 · 실패 · 3 대행 메일 미등록 주소 · 2 비토 템플릿 자동 연결(오탐) · 2 한줄로 백업 · 1 발송 큐 정체.
- 대표 번호 문자(백엔드 로그 전체 기간) = 감시 psy5868 35 · 제안 페이지 26 · 그 밖 계정 11(의도대로 · 이번에 안 건드림).
- 날짜 범위 = 환불 불변식 위반 10-05 ~ 10-12 · 11-01 ~ 11-02(끝남) · 싱크 멈춤 `ff405f49` 09-13 ~ 12-03 38번 · `005ce190` 11-14 ~ 12-09 14번(같은 두 에이전트가 붙었다 끊겼다를 반복할 때마다 새 사건 키) · 자사몰 `c6d57c8a` 12-04 ~ 오늘 10번(하루 쿨다운 · 계속 중 = 실제 연동 끊김 의심 · §9).
- 받는 번호 = `SYSTEM_ALERT_PHONES` 2개 · 메일 = ceo · suran.
- 게이트웨이(.65 · 1217 Harold 출력 · 따로 도는 경보 장치 = 규칙 `alert_rule` · 기록 `alert_event` · 받는 곳 `alert_channel_config` 메일 2곳 · `always`) 14일:
  - 메일 = Agent 접속 끊김 40 · 최근 대량 실패 2 · 화면만 = 선불 잔액 부족 848 · 최근 성공률 저하 32 · 한도 셋 · 서비스 차단 0.
  - **대량 실패 = 「5분 50건」 건수 기준** → 1217 16:01 그 5분 = 18,155건 중 실패 176건(0.97%) = 평소 수준인데 많이 보내서 울림(오탐). 7일 시간대별 실패율 최고 = 1.02%(1000건 이상 시간대).
  - Agent 끊김 40 중 34 = `jiguchon` 한 번의 밤샘 끊김(12-08 16:21 ~ 12-09 08:59 · 30분 쿨다운마다 한 통) · 나머지 = halla 3 · itensms03 2 · ohjic 2(근무시간). 게이트웨이 코드에 「사건당 한 통」(★1209 `alert-worker.js:538`)이 들어가 있고 12-09 뒤로는 30분 되풀이가 안 보임(배포 날짜는 미확인).

## 2. 흐름 표 (소스에서 뽑음)

| # | 자리 | 파일:함수 | 지금 | 바뀜 |
|---|---|---|---|---|
| 1 | 경보 부름(약 90종) | 각 워커 · 라우트 → `system-alert.ts:sendSystemAlert` | 바로 보냄 | 등급을 묻는다(§4-1) |
| 2 | 모아 보내는 경보(약 30종) | `alertPassFailures` → 원장 `system_alert_pending` → `flushPassAlert` → `sendSystemAlert(dedupKey='pass:이름')` | 1시간에 한 통 · 6시간 되새김 | 1 과 같은 길로 등급을 묻는다(키 `pass:이름`) |
| 3 | 지정 번호 문자(감시) | `sendSystemAlert({ phones })` | 대표 번호 문자 | **그대로**(등급을 묻지 않는다) |
| 4 | 쿨다운 | `system_alert_state` · `isAlertOnCooldown` | 키마다 기본 6시간 | 그대로(묶음도 같은 쿨다운) |
| 5 | 공용 입구 | `/usr/local/bin/ops-alert`(= `scripts/ops-alert.sh`) | 문자 + 메일 둘 다 | `OPS_ALERT_CHANNELS=mail` 이면 메일만(§4-3) |
| 6 | 정기 점검(셸) | `scripts/security-watch.sh`(08:40) · `scripts/agent-watchdog/agent-watchdog.js` 매일 요약(09:00) | `ops-alert` 바로 | 묶음에 넣는다(`alert-digest-add.sh` · §4-4) |
| 7 | 백업 · 감시 경보(셸) | `scripts/backup.sh` · `backup-monitor.sh` · `monitor-dist.sh` · `agent-watchdog/failure-alert.sh` · 게이트웨이 `bito-db-backup*.sh` | 바로 | **그대로**(급함) |
| 8 | 아침 묶음 보내기 | 새 `alert-digest.ts` | 없음 | 매일 09:00 이후 한 번 · 메일만(§4-2) |
| 9 | 비토 템플릿 자동 연결 판정 | `bito-template-sync.ts:bitoTemplateAlertFailures` | 못 맞춘 템플릿 전부 경보 | 중계 이관 등록부(한줄로 키가 하나도 안 맞음)는 기록만(§4-5) |

## 3. 등급표 (추천 · Harold 조정)

원칙: **급함** = 돈 · 발송이 멈추거나 밀림 · 결제 · 백업 · 보안 · 배포 빠짐(DDL) · 고객 요청이 반려되는 중. **묶음** = 그 밖(데이터 수집 지연 · 연동 손볼 거리 · 담당자 안내 실패 · 시험 · 정보). **표에 없는 종류 = 급함**(새 경보를 빠뜨려 못 받는 일 0).

### 3-1. 급함 = 지금처럼 바로 문자 + 메일

| 묶음 | 종류(dedupKey 앞부분 · pass 이름) |
|---|---|
| 돈 | `refund-invariant` · `sweep-ledger-unresolved` · `zero-load-ledger-unresolved` · `zero-load-late-rows` · `prepaid-ledger-unresolved` · `alimtalk-settle-ambiguous` · `cancel-settle-sent-unapplied` · `direct-cancel-settle` · `direct-deduct-orphan` · `direct-preparing-stale` · `recipient-delete-after-refund` · `agent-charge-uncertain` · `agent-charge-claim-stuck` · `agent-charge-order-stuck` · `agent-charge-high` · `inicis-approve-unknown` · `inicis-finalize-unknown` · `inicis-netcancel-fail` · `plan-change-miss` · `planner-refund-miss` · `spam-refund-miss` · `spam-fail-refund-miss` · `journey-activate-revert` · `journey-one-shot-settle` · pass `credit-reconcile` · `credit-release` · `credit-release-aging` · `credit-overage-unreduced` · `credit-close` · `credit-*` · `test-refund-miss` · `journey-pretest-regen-refund` · `plan-term`(pass · 기간 정산 실패) |
| 발송 멈춤 · 밀림 | `queue-delay` · `queue-abnormal-status` · `direct-send-queue-lag` · `direct-load-hold-manual` · `night-ad-overrun` · `agency-orphan` · `agency-cancel-stuck` · `agency-worker-stage-stall` · pass `agency-dispatch-stuck` · `journey-executor-lag` · `journey-one-shot-lag` · `journey-one-shot-legacy-undispatched` · `journey-unit-unprovable` · `journey-pretest-late` · `operator-send-lag` · `operator-prep-notice` · `spam-queue-lag` · pass `operator-send` · `planner-send` · `journey-exec-failed` · `journey-one-shot-dispatch` · `ad-reschedule` · `queue-scan-guard` |
| 고객 요청 반려 · 접수 멈춤 | `agency-mail-login-fail` · `agency-mail-poll-fail` · `agency-mail-owner-inactive` · `agency-mail-billing-target-ambiguous` · pass `agency-mail-claim-exhausted` · `agency-request`(새 캠페인 대행 요청) · `cafe24-api-version-rejected` · `cafe24-webhook-failed` · pass `token-rejected` · `viral-mail-login-fail` · `viral-mail-poll-fail` · `proposal-trial` |
| 결제 적재 · 보안 | `pay-db`(적재 정체 · 조회 실패 · 인증 실패 급증) |
| 배포 빠짐 | `system-alert-pending-ddl` · `journey-pause-notice-ddl` · `journey-pretest-snapshot-ddl` · `journey-step-campaign-seq-missing` |
| 셸(그대로) | 백업 실패 · 이상(한줄로 · Team · 게이트웨이) · 배포본 감시(`monitor-dist`) · 에이전트 감시 장애(`failure-alert`) |

### 3-2. 묶음 = 아침 9시 메일 한 통(문자 없음)

| 묶음 줄 | 종류 | 줄 표시 |
|---|---|---|
| 싱크 · 고객 자료 | `agent-down` · `sync-stalled` · `sync-failures-acute` · `sync-failures-chronic` · `sync-consent-mixed` · `two-door-transition-stuck` | 할 일(고객사 PC · 에이전트 확인) |
| 자사몰 연동 | `mall-silence` · `mall-action` · `mall-unknown-status` · `cdp-webhook-backlog` · `cdp-webhook-exhausted` · `cdp-fact-over` · pass `token-keepalive` | 할 일(몰 연결 확인) |
| 담당자 안내 실패 | `journey-pause-notice` · `journey-pretest-notice-giveup` · `journey-result-notice-giveup` · `operator-round-notice` · `operator-recovery-notice-giveup` · `operator-close-proposals` · `inbound-reply-unknown` | 할 일(담당자 번호 확인) |
| 여정 · 자동마케팅 운영 | `operator-generate-lag` · `cycle-snapshot-zero` · `journey-pretest-rejected` · `journey-pretest-new-copy-late` · `journey-step-campaign-reopened` · `journey-watcher-budget` · pass `journey-pretest-bundle-error` · `journey-operation` · `predictive-daily` · `trial-downgrade` · `dm-draw` · `video-cf` | 할 일 / 기록만 |
| 템플릿 · 게이트웨이 매핑 | pass `bito-template-sync` · `gtm-auth-error` · `gtm-drift` · pass `gtm-push` · `kakao-category-unknown` · `kakao-template-list-cap` · `band-label-missing` | 할 일(등록부 · 매핑) |
| 스팸 검사 기기 · 판 | `spam-probe-device` · `spam-verdict-after-decided` · `spam-diag-cap` | 기록만 / 할 일 |
| 정리 · 시험 | `retention-pdf-delete-fail` · pass `retention-pdf-outside` · `inapp-bake` · `journey-selfcheck` · `journey-set-` · pass `queue-abnormal-status-closed` · `planner-cancel-dm` | 기록만 |
| 대행 메일 | pass `agency-mail-unknown-sender` | 기록만 |
| 정기 점검(셸) | 한줄로 보안 감시(08:40) · 비토 감시 매일 요약(09:00) | 할 일 / 기록만 |

### 3-3. 그대로(등급을 묻지 않음)

지정 번호 문자 = `watch:*`(psy5868 · 제안 페이지 · 그 밖 감시 계정 · Team 제안 페이지) · 대표 번호만.

### 3-4. Harold 판단이 필요한 줄 하나

- **싱크에이전트 멈춤을 묶음으로 내림.** 2026-06-13 Harold 지시(`system-alert.ts` 머리말) = 「크리티컬 문제(발송 큐 지연 잔존, 싱크에이전트 중단 등)는 문자로」. 실측 14일 13통 · 3개월 52통이 같은 두 에이전트의 반복이고, 싱크 멈춤은 발송이 아니라 고객 자료 갱신 지연이다 → 추천 = 묶음. 급함으로 두려면 이 한 줄만 3-1 로 옮긴다.

## 4. 처방

### 4-1. 등급 CT `utils/alert-level.ts` (새 파일 · 표 하나)

```ts
export type AlertLevel = 'urgent' | 'digest';
/** dedupKey → 종류: 'pass:이름[:…]' 이면 'pass:이름' · 그 밖은 첫 ':' 앞 · 접두 줄(끝이 '-')은 가장 긴 접두로 */
export function alertKindOf(dedupKey: string): string;
/** 표에 없는 종류 = 'urgent' */
export function alertLevelOf(dedupKey: string): AlertLevel;
export const ALERT_LEVEL: Readonly<Record<string, AlertLevel>>; // §3 그대로 · 시험이 소스와 대조
export const DIGEST_GROUP: Readonly<Record<string, { group: string; todo: boolean }>>; // 묶음 줄 이름 · 할 일 / 기록만
```

`sendSystemAlert` 안(사내 회사 거름 뒤 · 쿨다운 판정 뒤 · 보내기 앞)에서 `params.phones` 가 없고 `alertLevelOf(dedupKey) === 'digest'` 이면 §4-2 넣기로 간다. 넣기 성공 = 쿨다운 기록(`markSentNow`) 후 **1 을 돌려준다**(부르는 쪽의 「나갔다」 판정 그대로 · §5). 넣기 실패(표 없음 · DB 장애) = 지금처럼 바로 보낸다(경보를 잃지 않는다).

### 4-2. 아침 묶음 CT `utils/alert-digest.ts` (새 파일)

- 표 `system_alert_digest`(§7 DDL) = 보내기 전 줄은 dedupKey 마다 한 줄(같은 키 = 건수 · 마지막 시각 · 마지막 글만 바뀜).
- 넣기 = `enqueueDigest({ dedupKey, kind, companyId, subject, body })` · `INSERT … ON CONFLICT (dedup_key) WHERE sent_at IS NULL DO UPDATE SET hits = hits + 1, last_at = now(), subject = EXCLUDED.subject, body = EXCLUDED.body`.
- 보내기 = 부팅 때 켜는 10분 타이머(`startAlertDigest` · `startPassAlertFlusher` 옆). KST 09:00 이후 · 그날 보낸 기록(`system_alert_state` 키 `digest:YYYY-MM-DD`)이 없고 · 보낼 줄이 있으면 한 통.
  - 제목 = `[한줄로 아침 알림] M월 D일 · 할 일 N건 · 기록 M건`.
  - 본문 = 묶음 줄(§3-2)마다 제목 한 줄 + 그 아래 「건수 · 처음 ~ 마지막 시각 · 글(UUID 걷음 · `stripInternalIds`)」 · 할 일 줄을 위로, 기록만 줄을 아래로 · 끝 줄 = 「급한 일은 따로 문자로 갑니다. 이 메일은 하루 한 번입니다.」
  - 보내는 길 = `ops-alert` 를 `OPS_ALERT_CHANNELS=mail` 로(메일만 · ceo · suran).
  - 성공 = 실린 줄 `sent_at = now()` · 그날 기록 · 실패 = 줄 그대로 · 10분 뒤 다시.
  - 보낼 줄 0 = 메일 0(「이상 없음」 메일을 보내지 않는다).
  - 상한 = 한 통 200줄 · 넘으면 「나머지 N건은 서버 로그」 한 줄(줄은 보낸 것으로 닫지 않고 다음 날 다시 · 원장 상한과 같은 꼴).

### 4-3. 공용 입구 `scripts/ops-alert.sh` (한 줄 갈래)

`OPS_ALERT_CHANNELS`(기본 `sms,mail`)에 `sms` 가 없으면 문자 단계를 건너뛰고 「문자 건너뜀: 채널」을 기록 · 결과 줄 · 종료 코드 규칙 그대로. 서버 설치 = root `install -m 755 scripts/ops-alert.sh /usr/local/bin/ops-alert`.

### 4-4. 셸 묶음 도우미 `scripts/alert-digest-add.sh` (새 파일)

`alert-digest-add <dedupKey> <제목> <본문>` = `docker exec -i targetup-postgres psql … -v k=… -v s=… -v b=…` 로 §4-2 와 같은 INSERT(값은 psql 변수 `:'k'` 로만 · 셸 글 이어 붙이기 0). 실패 = `OPS_ALERT_CHANNELS=mail ops-alert` 로 바로 메일(잃지 않음).
- `security-watch.sh` = `ops-alert` 대신 이 도우미(키 `security-watch:YYYY-MM-DD` · 성공일 때만 기준값 저장 · 지금 규칙 그대로).
- `agent-watchdog.js` 매일 요약 = 이 도우미(키 `agent-watchdog-summary:날짜`) · 감시 장애 경보는 그대로 `ops-alert`.
- 실행 시각: 보안 감시 08:40 · 감시 요약 09:00 → 묶음 보내기를 **09:10 이후**로(같은 날 두 줄이 들어온 뒤 한 통).

### 4-5. 비토 템플릿 자동 연결 오탐 (`bito-template-sync.ts:bitoTemplateAlertFailures`)

같은 회사 · 같은 V 의 결과에 `same` · `registered` 가 하나도 없고(`would_register` 는 시험 운전에서만 나오고 그때는 결과를 보내지 않음 · 빈 등록부 = V 결과 `no_registry` 라 템플릿 줄 0) 모두 `profile_missing` · `conflict_existing` 이면 = 그 고객사 등록부가 한줄로 키를 하나도 쓰지 않는 중계 이관 등록부 → 경보 항목에서 빼고 로그 한 줄(`[bito-template-sync] 중계 이관 등록부 · 한줄로 키 다름 · V=… 회사=… N건`). 베네통처럼 한줄로 키 등록부(같은 키가 하나라도 있음)의 못 맞춤은 그대로 묶음 줄.
- 근거(1217 실측) = 유에스소프트 R9025 = 서수란 「중계 이관 1207 B0067」 키 · 같은 꼴 고객사 28 이 그 키로 14일 0000 24,604건 성공 · 32건 모두 못 맞춤 · 맞춤 0.

### 4-6. 게이트웨이 「최근 대량 실패」 = 건수 → 비율 (bito-gateway `web/api/services/alert-worker.js` `mass_failure`)

- 판정 = 창(5분) 안 실패(`FAILED` · `SEND_FAILED`) / 창 안 전체 ≥ 기준 %  **그리고** 실패 ≥ 50건(작은 표본 오탐 막기 · 이름 붙인 상수).
- 기준 = 규칙 칸 `threshold` 를 % 로 읽는다 · 배포 때 규칙 7 의 `threshold` 50 → **10**(7일 최고 1.02% 의 약 10배 · 게이트웨이가 실제로 막혀 실패가 몰릴 때만).
- 글 = 「최근 5분 실패율 N%(실패 A건 / 전체 B건)로 기준(10%) 이상입니다.」
- 화면 = `web/dashboard/src/pages/AlertSettingsPage.jsx:23` 단위 「건 이상」 → 「% 이상」 · 기본 10.
- 등급 = 급함(메일) 그대로 · Agent 접속 끊김 = 급함 그대로(고객사 에이전트가 끊기면 그 고객사 발송이 멈춤 · 사건당 한 통) · 화면만 규칙 = 그대로.
- 게이트웨이 경보를 한줄로 아침 묶음에 합치지는 않는다(다른 서버 · 다른 DB · 지금 메일 두 종류뿐 · 둘 다 급함).

## 5. 영향표 (`sendSystemAlert` 돌려준 값을 쓰는 곳 · grep 전수)

| 부르는 곳 | 쓰는 법 | 묶음일 때 |
|---|---|---|
| `mall-watch-worker.ts:56 · 67 · 77` | 합계를 로그에 | 1 = 같음 |
| `system-monitor-worker.ts:117`(대역 라벨) | `sent <= 0` 이면 다음 패스에 다시 | 1 = 대기에서 빠짐(묶음에 들어감) |
| `system-monitor-worker.ts:354`(싱크 실패 급성) | `> 0` 이면 그 회차 만성 생략 | 1 = 같음 |
| `watch-alert.ts:272 · 384` | 감시 · 지정 번호 | 등급을 묻지 않음(그대로) |
| `flushPassAlert`(`system-alert.ts:358`) | `> 0` 이면 원장 줄 지우고 알린 시각 기록 | 1 = 원장에서 묶음으로 옮겨짐 · 6시간 되새김은 묶음 쿨다운이 같은 키로 막음 |
| 나머지 약 100곳 | 돌려준 값을 쓰지 않음(`void` · `.catch`) | 영향 0 |

- 미가입 · 직접발송만 쓰는 회사 = 경보 CT 만 바뀜 · 발송 · 정산 경로 변화 0.
- 감시 문자(대표 번호) = 변화 0.

## 6. 계약 시험

| # | 시험 | 잡는 것 |
|---|---|---|
| T1 | 소스에서 `dedupKey:` 문자열 · `pass:` 이름을 기계로 뽑아(이번 조사와 같은 정규식) 모두 `ALERT_LEVEL` 에 있는지 | 새 경보가 등급 없이 들어옴(빨강) · 표에서 줄 삭제 |
| T2 | `alertLevelOf` = 표에 없는 키 → urgent · `pass:credit-release:x` → `pass:credit-release` · `journey-set-abc` → 접두 줄 | 종류 뽑기 · 기본값 |
| T3 | 묶음 종류 `sendSystemAlert` → 공용 입구 부름 0 · `enqueueDigest` 1 · 돌려준 값 1 · 쿨다운 기록 / 넣기 실패 → 바로 보냄 / `phones` 있으면 등급 안 봄 | 4-1 갈래 · 잃지 않음 |
| T4 | 묶음 보내기 = 08:59 0통 · 09:10 1통 · 같은 날 두 번째 0통 · 실패 → 줄 그대로 · 다음 회차 · 줄 0 → 0통 · 메일만 환경값 | 4-2 |
| T5 | `bitoTemplateAlertFailures` = 맞춤 0 · 못 맞춤만 → 항목 0 / 맞춤 1 + 못 맞춤 1 → 항목 1 | 4-5 |
| T6 | 실 PG = DDL · 넣기 ON CONFLICT(보내기 전 줄만 합침 · 보낸 줄은 새 줄) · 보내기 UPDATE | SQL |
| T7 | `ops-alert.sh` = `OPS_ALERT_CHANNELS=mail` 이면 `ALERT_CMD` 부름 0(가짜 명령으로) | 4-3 |
| T8 | 게이트웨이 실 PG = 18,155건 중 176건 실패(0.97%) 창 → 후보 0 · 1,000건 중 150건(15%) → 후보 1 · 400건 중 40건(10%) → 후보 0(50건 미만) | 4-6 |

변이: 4-1 의 등급 분기 삭제 · 기본값 digest 로 · 넣기 실패 갈래 삭제 · 4-5 의 맞춤 판정 뒤집기 · 묶음 시각 조건 삭제 → 각각 빨강.

## 7. 배포 · 되돌리기

1. DDL(배포 앞 · Harold · .62 서버 셸 한 줄):
   ```sql
   CREATE TABLE IF NOT EXISTS system_alert_digest (
     id bigserial PRIMARY KEY, dedup_key text NOT NULL, kind text NOT NULL, company_id uuid NULL,
     subject text NOT NULL, body text NOT NULL, hits integer NOT NULL DEFAULT 1,
     first_at timestamptz NOT NULL DEFAULT now(), last_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz NULL);
   CREATE UNIQUE INDEX IF NOT EXISTS uq_system_alert_digest_pending ON system_alert_digest (dedup_key) WHERE sent_at IS NULL;
   ```
2. 커밋 · push(관문) · 서버 pull · 백엔드 `build:safe` · 적재 0 확인 뒤 재시작(밤).
3. root `install -m 755 scripts/ops-alert.sh /usr/local/bin/ops-alert`.
4. `security-watch.sh` 는 cron 이 저장소 경로를 부르므로 pull 로 바뀐다. **비토 감시는 systemd 가 `/opt/bito-watchdog/agent-watchdog.js`(설치본)를 돌리므로 root `install -m 644 scripts/agent-watchdog/agent-watchdog.js /opt/bito-watchdog/agent-watchdog.js`** 가 있어야 바뀐다(다음 회차 1분부터 · 원장 C193-G1).
5. 확인 = 다음 날 09:10 이후 `[한줄로 아침 알림]` 메일 한 통 · `journalctl -t ops-alert` 에 「문자 건너뜀: 채널」 · 그날 보안 감시 · 매일 요약 문자 0.
6. 되돌리기 = `alert-level.ts` 의 표를 전부 urgent 로 한 판(또는 커밋 되돌림) · 표는 남겨도 무해.
7. 게이트웨이(밤 · 관리 API 재시작 = 고객 API 수 초 끊김 · 런북대로): 커밋 · push · `.65` api `alert-worker.js` · 대시보드 반영 → 규칙 7 기준 `UPDATE alert_rule SET threshold = 10, updated_by = 'alert-1217' WHERE id = 7 AND condition_type = 'mass_failure'` → 다음 많이 보내는 시간대에 메일 0 확인.

## 8. 확인 (Harold · 다음 날 아침)

- 메일함에 `[한줄로 아침 알림]` 한 통 · 할 일 줄이 위 · 기록만 줄이 아래.
- 같은 날 문자는 급함만(발송 정체 · 백업 실패 등이 없으면 문자 0).

## 9. 이번 조사에서 같이 나온 것 (따로 확인)

- 자사몰 `mall-silence:c6d57c8a…` 12-04 ~ 오늘 하루 한 번 = 그 몰 연동이 실제로 끊겼을 수 있음 → 어느 회사 · 어느 몰인지 확인(묶음으로 내려도 계속 보임).
- 싱크에이전트 `ff405f49` · `005ce190` = 붙었다 끊겼다 반복(사건마다 새 키) → 옛 에이전트 정리 대상인지 확인.
- 받는 사람 나누기(서수란 님은 업체 관련만 등)는 이번 범위가 아님 · 필요하면 따로.
