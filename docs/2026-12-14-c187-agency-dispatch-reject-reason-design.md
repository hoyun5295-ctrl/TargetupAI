# C187 대행발송 예약 거절 사유를 담당자에게 알리기 (설계서)

> 접수 = 2026-12-14 서수란 메일(폴라초이스코리아 메일 대행발송 · 스팸 검사 통과 · 전화 승인 뒤 예약 안 됨 · 미발송).
> 담당자가 받은 문자 = 「발송 직전 검사에 필요한 시간이 지났습니다. 로그인하여 시각을 다시 정해 주세요.」
> 직원 개선 요청(원문 그대로 1안) = 「잔액이 부족하여 예약하지 못하였습니다. 충전 후 이용 부탁드립니다」.
> 범위 = 결함 넷 D1 ~ D4(1214 Harold 「설계안 쓰고, 코덱스리뷰 닫힐때까지 … 구현하고 … 보고해」).
> 뿌리 = R125(새 줄 · 아래 §4). 카드 = C187.

## §0 미가입 · 직접발송 동작 변화 0 증명

| 바뀌는 파일 | 직접발송 · 미가입 회사가 지나는가 | 변화 |
|---|---|---|
| `utils/agency-send-worker.ts` | 아니오(대행발송 워커만) | 대행만 |
| `utils/agency-send-notify.ts` | 아니오(대행 담당자 문자 문구) | 대행만 |
| `frontend/.../agency/AgencyEventLog.tsx` | 아니오(대행 진행 기록) | 대행만 |
| `utils/prepaid.ts` | 함수 둘을 **더한다**(`estimatePrepaidSendCost` · 읽기 전용 / `prepaidChargeAmount` · `prepaidDeduct` `:332` 의 금액 식을 글자 그대로 꺼냄). `prepaidDeduct` 동작 · `prepaidRefund` 무변경 | 0 |
| `utils/campaign-split.ts` | 나눠 보내기 비용 추정이 같은 함수를 부른다(아래 §3 D4 · SMS · LMS 결과 같은 SQL · 같은 계산) | 0 |
| `direct-send-core.ts` · `routes/campaigns.ts` | 손대지 않는다 | 0 |

## §1 흐름 표(대행 승인 → 예약 → 만료 · 소스에서 뽑음)

뽑은 패턴 = `grep -n "dispatch_retry\|buildApprovedExpiredNotify\|buildPassedNotify(\|buildReapprovalNotify(\|createDirectSendCampaign(\|DirectSendError('" utils/agency-send-*.ts utils/direct-send-core.ts` · 화면 = `grep -n "dispatch_retry\|dispatch_rejected" frontend/src/components/agency/AgencyEventLog.tsx` · 실측 = 1214 Harold 실행 SQL(접수 `4bc94563`).

| # | 이음매 | 쓰는 쪽 | 읽는 쪽 | 실측(4bc94563) |
|---|---|---|---|---|
| 1 | 첫 검사 통과 → 승인 요청 문자 | `agency-send-worker.ts:1242` `buildPassedNotify` (재승인 `:1405` · `:1760` · 다시 보내기 `:2753`) | 담당자 문자 | 11:09:42 승인 대기 |
| 2 | 승인 | `agency-send-approve.ts:202`(사건 `approved`) · `approved_at` | 워커 B 후보 | 11:17:50 승인 |
| 3 | 예약 후보 | `agency-send-worker.ts:1273`(approved · 보낼 시각 2시간 안 · 10분 안 다시 시도 사건 없음) | `dispatchToPipeline` | 12:01 첫 시도 |
| 4 | 예약 생성 | `:1924` `createDirectSendCampaign` → `direct-send-core.ts:382` `prepaidDeduct` → `:429` `INSUFFICIENT_BALANCE`(extra = 잔액 · 필요 금액) | `:1976` catch | 필요 2,309,800.9원 / 현재 2,084,583.65원 |
| 5 | 거절 갈래 | `:1987` 캠페인 조회 → 살아 있음 = queued · 멈춤 = expired + `dispatch_rejected` 안내 · `SPAM_BLOCKED` = 문안 확인 + 안내 · **그 밖 = approved 되돌림 + `dispatch_retry {code, message}` · 안내 0**(`:2016 ~ 2030`) | 사건 표 · 후보 SQL 10분 대기 | 12:01 ~ 13:46 여덟 번 · 담당자 문자 0 |
| 6 | 만료 | `:2059` `runExpire` → approved = `buildApprovedExpiredNotify`(`:2133` · 사유 없음 · 「검사 시간」 문장) | 담당자 문자 | 13:51:27 만료 · 「검사 시간」 문자 |
| 7 | 진행 기록 화면 | API `routes/agency-send.ts:627` · `routes/admin.ts:6941`(사건 50줄 · payload 그대로) | `AgencyEventLog.tsx:54` `dispatch_retry` · `:62` `dispatch_rejected` = 라벨만(사유 · 금액 0) | 「예약을 만들지 못해 다시 시도합니다」 여덟 줄 |

### 판정 자리 두 축

**(가) 값 범위 — 거절 코드(`:1980` `err.code`)**

| 값 | 원천 | 대행에서 닿는가 | 지금 | 뒤 |
|---|---|---|---|---|
| `INSUFFICIENT_BALANCE` + extra.balance 숫자 + 필요 > 잔액 | `prepaid.ts:361` 잔액 부족 | 닿음(이번 접수) | 조용히 되풀이 → 「검사 시간」 | 첫 거절 때 안내 · 만료 문자에 직원 원문 · 화면에 사유 + 금액 |
| `INSUFFICIENT_BALANCE` + 필요 0 · 잔액 없음 | `prepaid.ts:247` 단가 미설정 | 단가 없는 선불 회사(미검증) | 같음 | 사유 없음 갈래(아래) · 문장 = 「예약을 넣지 못했습니다」 |
| `INSUFFICIENT_BALANCE` + 값 없음 | `prepaid.ts:389`(차감 중 오류) · `:205`(회사 없음) · `:194`(시연) | 일시 · 내부 | 같음 | 사유 없음 갈래 |
| `LINK_PLACEHOLDER_UNEDITED` · `BENEFIT_PLACEHOLDER_UNEDITED` · `UNKNOWN_VARIABLE` | `direct-send-core.ts:306` | 미검증(고객 문안에 그 꼴이 있으면 닿음) | 같음 | 첫 거절 안내 · 만료 문자 · 화면에 사유(문안 고치기) |
| `NIGHT_AD_RESTRICTED` | `:315` | 미검증(접수가 광고 시각을 발송 창으로 좁힘 `agency-send-intake.ts:93`) | 같음 | 첫 거절 안내 · 사유(시각 다시 정하기) |
| `SPLIT_INVALID` · `SPLIT_SPAN_TOO_LONG` | `:347` · `:351` | 안 닿음(대행은 분할을 넘기지 않음 `:1924 ~ 1948`) | — | 사유 없음 갈래 |
| `SPAM_BLOCKED` | `:330` | 닿음 | 문안 확인 + 안내(`:2005`) | 무변경 |
| `COMMIT_FAILED` · `DISPATCH_ERROR`(그 밖 예외) | `:484` · `:492` · 워커 `:1980` | 일시 | 조용히 되풀이 → 「검사 시간」 | 사유 없음 갈래 |
| `ATTEMPT_BUSY` | 워커 `:1513` · `:1557` | 같은 시도가 진행 중 | 조용히 되풀이 | 무변경(사유 없음) |

사유 없음 갈래 = 첫 거절 안내 0(되풀이로 풀릴 수 있다) · 만료 문자 = 「예약을 넣지 못했습니다. 로그인하여 보낼 시각을 다시 정해 주세요.」(시도가 있었는데 「검사 시간」이라고 하지 않는다) · 화면 = 지금 라벨 그대로.

**(나) 값을 그리는 화면 · 문자**

| 자리 | 지금 | 뒤 |
|---|---|---|
| 승인 요청 · 재승인 요청 문자(네 곳 여덟 부름) | 잔액 줄 0 | 선불이고 요청 건수 기준 비용 > 지금 잔액이면 한 줄 |
| 첫 거절 문자(새) | 없음 | 사유가 있는 코드의 그 승인 뒤 첫 거절에 한 통 |
| 만료 문자(승인된 건) | 「검사 시간」 하나 | 마지막 시도 결과대로 셋 중 하나(§3 D1) |
| 진행 기록 `dispatch_retry` · `dispatch_rejected` | 라벨만 | 라벨 + 「: 사유」 + 잔액 부족이면 「(필요 N원, 현재 M원)」 |
| 진행 기록 `balance_short`(새) | 없음 | 「지금 잔액이 요청 건수 기준 비용보다 적습니다 (비용 N원, 잔액 M원)」 |
| `dispatch_rejected` 문자(`buildQueueFailedNotify` 「상세를 확인해 주세요」) | 상세에 사유 없음 | 문자 무변경 · 상세에 사유가 그려짐 |

## §2 결함 장부

| # | 결함 | 소유(파일:함수) | 고객이 겪은 일 |
|---|---|---|---|
| D1 | 승인된 건의 만료 문자가 마지막 거절 사유를 보지 않고 늘 「검사 시간」 | `agency-send-worker.ts:runExpire` + `agency-send-notify.ts:buildApprovedExpiredNotify` | 잔액 부족을 시간 문제로 알고 시각만 다시 정함 |
| D2 | 사람이 풀 수 있는 거절에도 첫 거절 때 알리지 않고 만료까지 조용히 되풀이 | `agency-send-worker.ts:dispatchAttempt`(catch 재시도 갈래) | 1시간 50분 동안 충전할 기회를 모름 |
| D3 | 진행 기록이 거절 사유 · 금액을 그리지 않음(`dispatch_rejected` 문자는 「상세를 확인」이라 하는데 상세에 사유가 없음) | `AgencyEventLog.tsx:describeAgencyEvent` · 사유를 만드는 서버 CT 없음 | 화면을 봐도 왜 안 됐는지 모름 |
| D4 | 접수 · 승인 요청 때 잔액을 보지 않음 | 승인 요청 문자 네 곳(`:1242` · `:1405` · `:1760` · `:2753`) | 승인하고도 돈이 모자란 것을 모름 |

같은 모양 전수(디버깅 원칙 3) = `createDirectSendCampaign` 부르는 곳 일곱(`campaigns.ts:2246` · `dm.ts:1545` · `campaign-split.ts:523` · `continuous-operator.ts:4050` · `inbound-sms.ts:681` · `planner-executor.ts:538` · 대행 `:1924`). 대행 밖 여섯은 거절을 그 자리에서 사람에게 돌려준다(화면 응답 · `sendRejectReason` · `failReply` · 나눠 보내기 `block` 문장) — 조용한 되풀이는 대행 하나.

발견 기록(이번 처방 밖 · 근거): 고객 상세 API(`routes/agency-send.ts:627`)가 사건 payload 를 그대로 돌려줘 `DISPATCH_ERROR` 의 예외 원문(`message`)이 응답 JSON 에 실린다(화면은 그리지 않음 · 0823 부터). 관리자 상세(`admin.ts:6941`)는 그 원문이 필요하다. BUGS 에 한 줄로 올린다.

## §3 처방(결함마다 하나)

### CT = `agency-send-notify.ts:agencyDispatchRejectOf` (사유 판정 · 문장의 유일한 주인)

```ts
// 직원 원문(1214 서수란 접수) · 문장 끝 마침표만 더함
export const AGENCY_BALANCE_SHORT_REASON = '잔액이 부족하여 예약하지 못하였습니다. 충전 후 이용 부탁드립니다.';
export function agencyDispatchRejectOf(code: string, extra?: unknown):
  { reason: string; followUp: string; need?: number; have?: number } | null
```

| 코드 | 판정 | reason | followUp(첫 거절 문자의 끝 줄) |
|---|---|---|---|
| `INSUFFICIENT_BALANCE` | extra.balance · extra.requiredAmount 가 둘 다 유한 숫자이고 필요 > 잔액(= `prepaidDeduct` 잔액 부족 반환만 그 둘을 싣는다 `prepaid.ts:363 ~ 368`) | 직원 원문 | 「바로 충전해 주세요. 보낼 시각이 가까우면 충전해도 다시 예약을 시도할 시간이 없어 발송되지 않을 수 있습니다.」(설계 1R #1 · 승인된 건은 보낼 시각 10분 전에 만료되고 거절 뒤 10분은 다시 시도하지 않는다 `agency-send-state.ts:isApprovalExpired` · 워커 `:1275 ~ 1278` · 그래서 마감 시각을 숫자로 약속하지 않고, 다시 시도한다는 약속도 하지 않는다 · 설계 2R #1) |
| 같은 코드 그 밖 | — | null | — |
| `LINK_PLACEHOLDER_UNEDITED` · `BENEFIT_PLACEHOLDER_UNEDITED` | — | 「문안에 채우지 않은 자리가 있어 예약하지 못했습니다. 로그인하여 문안을 고쳐 주세요.」 | '' |
| `UNKNOWN_VARIABLE` | — | 「문안에 명단에 없는 항목이 있어 예약하지 못했습니다. 로그인하여 문안을 고쳐 주세요.」 | '' |
| `NIGHT_AD_RESTRICTED` | — | 「광고 문자를 보낼 수 없는 시각이라 예약하지 못했습니다. 로그인하여 보낼 시각을 다시 정해 주세요.」 | '' |
| 그 밖 | — | null | — |

### D2 — 첫 거절 때 한 번 알린다(`dispatchAttempt` catch 재시도 갈래)

- `const rej = agencyDispatchRejectOf(code, err?.extra)` · approved 로 되돌리기가 된 때만(ⓕ · 지금 순서 그대로):
  1. `first = rej ? await isFirstDispatchReject(row, rej.reason) : false` — 사건 기록 **앞**에 본다.
     SQL = `SELECT 1 FROM agency_send_events WHERE request_id = $1::uuid AND kind = 'dispatch_retry' AND payload->>'reason' = $2 AND created_at >= COALESCE($3::timestamptz, '-infinity') LIMIT 1` · $3 = 후보 행 `approved_at`(이 승인 뒤만 · 재승인 = 다시 한 번).
     열쇠 = 코드가 아니라 **안내한 사유**(설계 1R #2 · 같은 `INSUFFICIENT_BALANCE` 라도 차감 중 오류 `prepaid.ts:389` 는 사유 없음 = 안내 0 이라, 코드로 막으면 그 뒤 실제 잔액 부족의 첫 안내가 빠진다).
  2. `logEvent(row.id, 'dispatch_retry', { code, message, ...(rej ? { reason: rej.reason, need, have } : {}) })` — 앞 두 칸은 지금 그대로(시험 `agency-lows-closure` · `agency-worker-residuals` 의 문장 꼴 유지).
  3. `first` 면 `notifyManager({ title: '[대행발송] 확인 요청', text: buildDispatchRejectedNotify({ label, whenText, reason, followUp }) })`.
  - ★ 구현 리뷰 반영(1R #1 · 2R #1 · 3R #1 · 1214) — 1 의 SQL 은 `dispatch_retry` 가 아니라 **알린 기록** `kind = 'dispatch_reject_notified' AND payload->>'reason' = $2` 를 본다. 그 기록은 3 에서 `notifyManager` 의 `onQueued` 콜백 안에서만 `{ reason }` 으로 남긴다. `notifyManager` 는 문자 큐 적재가 1건 이상으로 확정되는 순간 그 콜백을 한 번 부른다(상한 60초 안에 끝나면 바로 · 상한을 넘긴 적재가 늦게 끝나도 그때 · 늦은 실패 · 0건 = 안 부름 · 다른 25곳은 콜백을 넘기지 않아 동작 그대로). 판정 실패 · 적재 실패 = 기록 0 → 다음 시도가 다시 알린다. 알렸는지를 실제 적재 결과가 아닌 시도 기록 · 상한 안 결과로 추정하던 것이 설계 1R #2 · 구현 1R #1 · 2R #1 · 3R #1 의 같은 뿌리였다.
- 되풀이 · 10분 대기 · 만료 판정은 바꾸지 않는다(충전하면 다음 시도가 그대로 예약한다).
- 새 문자(잔액 부족 예):
  ```
  [대행발송] 잔액이 부족하여 예약하지 못하였습니다. 충전 후 이용 부탁드립니다.
  건: 폴라초이스 12월 ...
  보낼 시각: 12월 14일 14:00
  바로 충전해 주세요. 보낼 시각이 가까우면 충전해도 다시 예약을 시도할 시간이 없어 발송되지 않을 수 있습니다.
  ```

### D1 — 만료 문자는 마지막 시도 결과대로(`runExpire` approved 갈래)

- `const last = wasApproved ? await lastAttemptOutcome(row) : null`
  SQL = 이 승인(`approved_at`) 뒤 사건 중 kind ∈ `dispatch_retry` · `dispatch_error`(`:1328`) · `dispatch_deadline_passed`(`:1916`) · `dispatch_stuck_recovered`(`:2578`) · `final_test_error`(`:1449`) · `spam_check_error`(`:617` insertAgencyEvent) · `lock_recovered`(`:2595` · `:2604`) 의 마지막 한 줄(`ORDER BY created_at DESC LIMIT 1`). 목록 = 승인 뒤 예약 시도 · 재검사가 남기는 결과 사건 전부(워커 소스 `logEvent(` · `insertAgencyEvent(` 첫 인자에서 뽑음).
- `buildApprovedExpiredNotify({ label, attempt })` · attempt = 마지막 줄이 `dispatch_retry` 일 때만 `{ reason: payload.reason 문자열 또는 null }` · 그 밖 null.

| 마지막 결과 | 셋째 줄 |
|---|---|
| `dispatch_retry` + reason | reason(잔액이면 직원 원문 그대로) |
| `dispatch_retry` + reason 없음(일시 · 배포 전 사건) | 「예약을 넣지 못했습니다. 로그인하여 보낼 시각을 다시 정해 주세요.」 |
| 그 밖 · 시도 없음 | 지금 문장 그대로(「발송 직전 검사에 필요한 시간이 지났습니다. …」) |

### D3 — 진행 기록이 사유 · 금액을 그린다(`AgencyEventLog.tsx:describeAgencyEvent`)

- `dispatch_retry` · `dispatch_rejected` 에 `payload.reason` 문자열이 있으면 `${라벨}: ${reason}` + need · have 가 둘 다 숫자면 ` (필요 ${need}원, 현재 ${have}원)`.
- `dispatch_rejected` 도 사건에 reason · need · have 를 싣는다(`notifyFailed('dispatch_rejected', { code, campaignId, message, ...사유 칸 })` · 같은 CT).
- 화면은 서버가 만든 reason 만 그린다(원문 `message` 는 그리지 않는다 · R10).

### D4 — 승인 요청 · 재승인 요청 문자에 잔액 줄(네 곳 여덟 부름)

- 금액 식 CT = `prepaid.ts:prepaidChargeAmount(unitPrice, chargeCount)` = `Math.round(unitPrice * chargeCount * 100) / 100`(지금 `prepaidDeduct` `:332` 의 식을 그대로 꺼냄 · `prepaidDeduct` 도 이것을 부른다 = 값 변화 0). 설계 1R #3 · 차감과 같은 소수 둘째 자리.
- 비용 추정 CT = `prepaid.ts:estimatePrepaidSendCost(companyId, msgType, count)` — `campaign-split.ts:estimateSplitCost` 의 조회 부분을 옮긴다(같은 SELECT + `cost_per_mms` 한 칸 · 같은 단가 함수 `resolveChargeUnitPriceDetailed` · 같은 무료 잔량 `readFreeMessagingStatus`). 반환 = `{ prepaid, balance, unitPrice, chargeCount, unset }`.
  - 나눠 보내기 = 지금 식 그대로 `Math.round(unitPrice * chargeCount)`(원 단위 표시 · 비교) · `unset` 이면 지금처럼 `SPLIT_PRICE_UNSET`.
  - 대행 = `prepaidChargeAmount(unitPrice, chargeCount)`(차감과 같은 금액).
- 워커 `balanceShortLineOf(row)`: 선불 · 단가 있음 · `amount > balance` 일 때만 사건 `balance_short {estimate: amount, balance}` 를 남기고 `agencyBalanceShortLine(amount, balance)` 를 돌려준다. 그 밖 · 조회 실패 = ''(안내를 막지 않는다).
  - ★ 구현 리뷰 반영(1R #2 · 1214) — `estimatePrepaidSendCost` 가 무료 잔량 조회 실패를 `freeUnknown: true` 로 알린다(셈은 0 그대로 = 나눠 보내기 변화 0). `balanceShortLineOf` 는 `freeUnknown` 이면 사건 · 줄 모두 생략(잔액이 충분한 회사에 충전 요청이 가지 않게).
- 문장 = 「요청 건수 기준 비용은 N원인데 지금 잔액은 M원입니다. 충전하지 않으면 예약하지 못해 발송되지 않으니 미리 충전해 주세요.」(`AgencyNotifyContext.balanceLine` · 건수 줄 뒤 · 승인 줄 앞 · 설계 1R #1 = 「보낼 시각 전까지」 약속 0).
- 승인 화면 경고는 두지 않는다 — 승인 요청 문자가 같은 판정을 싣고, 승인 뒤 첫 예약 시도(보낼 시각 2시간 안이면 다음 주기)가 D2 안내를 보낸다.

## §4 뿌리 R125 (새 줄)

| # | 뿌리 | 판정 기준 | 기계 시험 범위 |
|---|---|---|---|
| R125 | 사람이 풀어야 하는 발송 거절(잔액 부족 등)을 사건 기록에만 남기고 사람에게 가는 글(문자 · 화면)에는 싣지 않아, 만료까지 조용히 되풀이하다 사유와 다른 일반 문장으로 닫는다(1214 폴라초이스 · C187) | 거절 사유 판정 · 문장 = `agency-send-notify.ts:agencyDispatchRejectOf` 하나 · 거절을 남기는 사건(`dispatch_retry` 중 배관 거절 · `dispatch_rejected`)은 이 CT 를 지난다 · 승인된 건의 만료 문자는 마지막 시도 결과를 읽는다 · 화면은 서버 reason 만 | `c187-dispatch-reject-1214.test.ts` |

## §5 계약 시험 `c187-dispatch-reject-1214.test.ts` (대상은 소스에서 뽑는다)

| K | 무엇 | 변이(빨간불 확인) |
|---|---|---|
| K1 | CT 값 표: 잔액 부족(필요 > 잔액) = 직원 원문 · followUp · need/have · 필요 0 잔액 없음 = null · 값 없음 = null · 필요 ≤ 잔액 = null · 문안 세 코드 · 야간 = 표 문장 · 모르는 코드 = null | 잔액 판정을 `code === 'INSUFFICIENT_BALANCE'` 만으로 |
| K2 | 워커 소스에서 `'dispatch_retry'` 사건을 남기는 자리를 전부 뽑아 `code: 'ATTEMPT_BUSY'` 리터럴 둘을 뺀 나머지가 모두 `agencyDispatchRejectOf` 결과를 싣는다 · `notifyFailed('dispatch_rejected'` 도 같음 | 재시도 사건에서 사유 칸을 뺌 |
| K3 | 재시도 갈래: `isFirstDispatchReject` 가 사건 기록보다 앞 · 첫 거절이면 `buildDispatchRejectedNotify` · 상태 되돌리기 성공 안에서만 · 첫 판정 SQL 열쇠 = `payload->>'reason'`(코드 열쇠 0 · 사유 없는 같은 코드 거절 뒤 실제 잔액 부족이 오면 첫 안내가 나간다) | 안내를 매 거절마다 · 기록 뒤 판정 · 열쇠를 `payload->>'code'` 로 |
| K4 | 소스 전체에서 `buildApprovedExpiredNotify(` 부름을 뽑아 모두 `attempt` 를 넘긴다 · 문장 세 갈래 값 대조 | `attempt` 없이 부름 |
| K5 | 소스 전체에서 `buildPassedNotify(` · `buildReapprovalNotify(` 부름(시험 밖)을 뽑아 모두 `balanceLine` 을 넘긴다 · `balanceLine` 이 건수 줄 뒤 승인 줄 앞 | 한 곳에서 `balanceLine` 뺌 |
| K6 | 비용 추정 정의 = `prepaid.ts` 한 곳(소스 전체에서 비용 추정 함수 정의를 뽑아 하나) · 나눠 보내기 · 대행이 그것을 부른다 · 금액 식 `* 100) / 100` = `prepaid.ts:prepaidChargeAmount` 하나 · `prepaidDeduct` 와 대행 잔액 줄이 그것을 부른다 · 값 표(2,309,800.9 꼴 소수 금액 · 잔액이 원 단위 반올림과 소수 금액 사이) | `campaign-split.ts` 에 옛 함수 남김 · 대행이 원 단위 반올림 |
| K7 | `AgencyEventLog.tsx`: `dispatch_retry` · `dispatch_rejected` 갈래가 `payload.reason` 을 그리고 `payload.message` 를 그리지 않는다 · `balance_short` 라벨 있음 · 사건 kind 전수(워커 · 승인 소스에서 `logEvent(` · `notifyFailed(` 첫 인자 리터럴을 뽑아) ⊂ 라벨 표 | `balance_short` 라벨 지움 |

기존 시험 문장 꼴(`precheck-0925` 의 `buildPassedNotify({ label, … rewrite })` 문자열)은 `balanceLine` 을 더한 꼴로 같이 고친다(꼴 고정 시험 · 동작 아님).

## §6 영향표(소비처 전수)

| 바꾸는 것 | 소비처(grep) | 영향 |
|---|---|---|
| `buildApprovedExpiredNotify` 인자 | `agency-send-worker.ts:2133` 하나 | 위 셋 갈래 |
| `buildPassedNotify` · `buildReapprovalNotify` 인자(선택 칸 더함) | 워커 `:1245` · `:1247` · `:1408` · `:1410` · `:1763` · `:1765` · `:2756` · `:2758` + 시험 | 잔액 줄 0 이면 문장 그대로 |
| `dispatch_retry` payload 칸 더함 | 후보 SQL `:1278`(kind · 시각만 읽음) · 상세 API 둘(payload 그대로) · `AgencyEventLog` | 더한 칸만 그림 |
| `dispatch_rejected` payload 칸 더함 | 상세 API 둘 · `AgencyEventLog` | 같음 |
| 새 사건 `balance_short` | 상세 API 둘 · `AgencyEventLog`(라벨 같은 커밋) | 진행 기록 한 줄 |
| 새 문자(첫 거절) | `notifyManager`(담당자 번호 · 회사 비용 문자) | 승인 한 번에 코드마다 한 통 |
| `estimateSplitCost` → `estimatePrepaidSendCost` | `campaign-split.ts:244` 하나 | SMS · LMS 값 같음(같은 SQL · 같은 `Math.round(unitPrice * chargeCount)`) |
| `prepaidDeduct` `:332` 식 → `prepaidChargeAmount` | `prepaidDeduct` 하나 | 같은 식 그대로 꺼냄 = 값 같음 |

DDL 0 · ENV 0 · 새 컬럼 0(쓰는 칸 = `agency_send_events.request_id · kind · payload · created_at`(배포된 SQL `agency-send-worker.ts:821` · `:1278` 이 이미 읽음) · `agency_send_requests.approved_at`(`:1728` 이 이미 씀) · `companies.cost_per_mms`(`prepaid.ts:229` 가 이미 읽음)).

## §7 직원 지시문 초안(구현 전 · 기대 결과 못 박기 · 최종 시트는 배포 뒤 실제 화면 글자로)

시트 1 잔액 부족(선불 테스트 회사 · 받는 번호 = 직원 본인 휴대폰 · 명단 1명)

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 슈퍼관리자에서 선불 테스트 회사 잔액을 10원으로 맞춘다 | 잔액 10원 |
| 2 | 그 회사로 로그인 → 「대행발송」 → LMS 1건 · 보낼 시각 = 지금부터 1시간 뒤 · 접수 | 접수 내역에 한 줄 |
| 3 | 승인 요청 문자를 기다린다 | 문자에 「요청 건수 기준 비용은 …원인데 지금 잔액은 10원입니다. 충전하지 않으면 예약하지 못해 발송되지 않으니 미리 충전해 주세요.」 |
| 4 | 문자 주소에서 승인한다 | 「승인했습니다」 |
| 5 | 10분 기다린다 | 문자 「[대행발송] 잔액이 부족하여 예약하지 못하였습니다. 충전 후 이용 부탁드립니다.」 · 「바로 충전해 주세요. 보낼 시각이 가까우면 충전해도 다시 예약을 시도할 시간이 없어 발송되지 않을 수 있습니다.」 |
| 6 | 상세 화면 「진행 기록」을 본다 | 「예약을 만들지 못해 다시 시도합니다: 잔액이 부족하여 …(필요 …원, 현재 10원)」 · 「지금 잔액이 요청 건수 기준 비용보다 적습니다 …」 |
| 7 | 20분 더 기다린다 | 5번 문자가 다시 오지 않는다 |
| 8 | 보낼 시각까지 기다린다 | 문자 「요청한 시각에 발송하지 못했습니다.」 셋째 줄 「잔액이 부족하여 예약하지 못하였습니다. 충전 후 이용 부탁드립니다.」 |

시트 2 충전 뒤 이어짐(시트 1 의 1 ~ 5 뒤)

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 슈퍼관리자에서 잔액을 10,000원 충전한다 | 잔액 10,010원 |
| 2 | 15분 기다린다 | 상세 「예약을 마쳤습니다」 · 보낼 시각에 테스트 문자 1통 |

## §8 Codex · 배포

- Codex 설계 리뷰 → approve 뒤 구현(`tdd`) → 시험 · tsc → Codex 구현 리뷰 approve.
- 배포 = 백엔드 + 프론트 · DDL 0 · ENV 0(원장 C187-H1).
