# C176 한줄로 시스템 문자 발신번호 CT(검수 알림이 매장 번호로 나간 접수) 설계서

- 접수 = 1204 박성용 과장 · 이새 · 알림톡 템플릿 반려 안내 문자가 매장 번호 031-632-6636(이천점)으로 나감 · 고객 = "그 번호는 어디에도 관리자로 등록한 적 없다"
- Harold 1204 = 「검수결과알림자체가 우리 대표번호로 나가야지」 「땜질 말고 공통으로 쓰는 함수가 많으면 CT 화」 「설계안 → Codex 닫힐 때까지 → 구현 → Codex 닫힐 때까지 → 배포 명령」
- 흐름 표 확인 = Harold 1204 지시(위 문장)로 갈음 · 뿌리 = R121 · 카드 = C176

## 0. 실측(원인 확정)

| 항목 | 실측 | 근거 |
|---|---|---|
| 이새 발신프로필 admin_phone_number | 빈 값 | 1204 Harold PG 실행 결과 |
| 이새 sender_registrations approved 최신 | 이천점 031-632-6636 · 2026-11-20 승인 | 같은 결과 |
| 검수 안내 발신번호 결정 | admin_phone_number → 없으면 approved 발신번호 최신 → 없으면 알림 수신자 첫 번호 | utils/alimtalk-jobs.ts:587-648 |

결론 = 검수 안내가 한줄로 대표번호가 아니라 **고객 번호 중 하나를 골라** 나갔다. 이새는 첫째 칸이 비어 둘째 칸(최근 승인 발신번호 = 매장)이 뽑혔다.

## 0-1. 미가입 · 직접발송만 쓰는 회사 = 동작 변화

| 경로 | 지금 | 뒤 | 그 회사에 닿는가 |
|---|---|---|---|
| 직접발송 · 예약 · AI 캠페인 · 자동발송 본발송 · 테스트 발송 · 스팸 테스트 문자 | 고객 발신번호 | 그대로(이 설계가 손대지 않음 · K4 허용 목록) | 닿지만 불변 |
| 알림톡 검수 결과 안내(카카오 쓰는 회사만) | 고객 번호 체인 | 1800-8125 | 알림톡 쓰는 회사만 |
| 대행발송 · 자동마케팅 담당자 안내 | 고객 번호 | 1800-8125 | 그 기능 쓰는 회사만 |
| 임시 비밀번호 · 인증번호 · 조치 안내 | env 값(없으면 throw) | env 값(없으면 18008125) | env 가 있으면 글자 그대로 같음 |

직접발송만 쓰는 회사가 받는 문자 중 바뀌는 것 = 위 셋째 · 넷째 줄 중 그 회사가 쓰는 기능의 **발신 표시 번호**뿐이다. 고객 본발송 행은 한 칸도 바뀌지 않는다.

## 1. 흐름 표(한줄로가 보내는 문자 · 소스에서 뽑음)

뽑은 명령 = `grep -rn "insertNoticeSms\|getPlatformNoticeCallback\|SYSTEM_SMS_CALLBACK\|18008125" src --include=*.ts` · `grep -rn "(dest_no, call_back" src --include=*.ts` · `grep -rn "bulkInsertSmsQueue(" src --include=*.ts` (테스트 파일 제외)

| 이음매 | 쓰는 자리(지금) | 값 |
|---|---|---|
| ① 행 조립 | 안내 14곳(아래 표) · 원시 INSERT 넷 · internal-alert 하나 · 시스템 알림톡 하나 | 열한 칸 위치 배열 |
| ② **발신번호 결정** | **부르는 쪽마다** — 대표번호 10곳 · 고객 번호 6곳(표 ★) · env 직접 읽기 다섯 | 18008125 / 고객 번호 / 수신자 본인 |
| ③ 라인 | insertNoticeSms = 인증 라인 · mfa · 임시 비밀번호 둘 · internal-alert = 테스트 라인 · account-action = 인증 라인 | 표 이름 |
| ④ 글자 정리 | insertNoticeSms 안(cleanSmsTextAll) · 원시 INSERT 넷 · internal-alert = 없음 | — |
| ⑤ 적재 | bulkInsertSmsQueue(시연 막기 · 90바이트 · 금칙어) / 원시 7칸 INSERT | MySQL 큐 |
| ⑥ 통신사 → 수신 폰 | call_back = 받는 사람 화면의 **보낸 번호** | 그리는 화면 = 휴대폰 문자 앱 |
| ⑦ 회신 | 답장이 call_back 으로 감 | 매장 · 담당자 본인 · 대표번호 |

안내 14곳(② 상세):

| 파일:줄 | 제목 | 발신번호(지금) |
|---|---|---|
| ★ alimtalk-jobs.ts:683 | [알림톡 승인/반려] 템플릿명 | 고객 번호 체인(접수) |
| ★ auto-campaign-worker.ts:491 | [AI문안생성] | ac.callback_number(캠페인 발신번호) |
| ★ auto-campaign-worker.ts:648 | [사전알림] | ac.callback_number |
| ★ auto-campaign-worker.ts:1626 | [스팸테스트] 결과 안내 | ac.callback_number |
| ★ agency-send-worker.ts:269 notifyManager | [대행발송] … (호출 25곳 = 자기 파일 21 · admin.ts 1 · agency-approve.ts 3 · grep 줄 26 = 정의 한 줄 포함) | row.callback_number(접수 발신번호) |
| ★ system-alert.ts:490 | [한줄로 시스템 알림] | phones[0](수신자 본인 = 번호도용차단 가입자 미수신 · charge-approve-link.ts:199 주석이 같은 결함으로 기록) |
| charge-approve-link.ts:175 · 233 | [한줄로] 충전 승인 | 대표번호 |
| continuous-operator.ts:4860 | 담당자 안내 | 대표번호 |
| journey-pretest-notifier.ts:772 | 사전 테스트 안내 | 대표번호 |
| journey-result-notice.ts:235 | [여정 발송 결과] | 대표번호 |
| manager-weekly-digest.ts:127 | [한줄로 주간 요약] | 대표번호 |
| proposal-trial.ts:717 | [한줄로] 완성본 안내 | 대표번호 |
| team-notice.ts:110 | Team 안내 | 대표번호 |

운영 경보의 공용 입구 길(★ Codex 설계 1R #2): system-alert.ts sendSystemAlert 는 받는 사람을 따로 정하지 않은 경보를 공용 입구 `/usr/local/bin/ops-alert`(scripts/ops-alert.sh)로 먼저 보낸다 → 문자 = 그 서버 설정의 ALERT_CMD → hanjul.ai `/api/internal/dist-alert`(routes/internal-alert.ts · 허용 주소만) → 테스트 라인 적재(기록 = docs/2026-08-18-transmission-qualification-cert.md 1003 운영 반영 · docs/2026-10-25-agent-watchdog-design.md 「ALERT_CMD → hanjul.ai」). 이 길의 발신번호 = internal-alert 의 상수 → 처방 뒤 CT. 공용 입구가 실패하면 인증 라인 길(phones[0] 자리). 서버 ALERT_CMD 가 dist-alert 를 부르는지 = §6 M-0 으로 실측(값 출력 0).

env 직접 읽기 다섯: mfa.ts:387(테스트 라인) · account-action.ts:122(인증 라인) · admin.ts:585 · manage-users.ts:305(임시 비밀번호 · 같은 코드 두 벌 · 테스트 라인) · internal-alert.ts:23(상수) — 앞 넷은 env 가 없으면 throw · 다섯째는 18008125. 시스템 알림톡(system-alimtalk.ts:89)은 getPlatformNoticeCallback.

### 값 범위 축(발신번호)

| 값 | 지금 결과 | 뒤 결과 |
|---|---|---|
| env 숫자만(18008125) | 대표번호 | 대표번호 |
| env 하이픈(1800-8125) | 원시 넷 중 admin · manage-users = 하이픈째 적재 · 나머지 숫자만 | 전부 숫자만(CT 가 숫자만 남김) |
| env 없음 | 원시 넷 throw(인증번호 · 임시 비밀번호 · 조치 안내 못 감) · 나머지 18008125 | 전부 18008125 |
| 수신자 = 발신 | system-alert 에서 생김(번호도용차단 미수신) | 생기지 않음(발신 = 대표번호 고정) |
| 고객의 아무 번호(매장 · 미등록 · 해지) | 검수 · 자동마케팅 · 대행 안내에서 생김 | 생기지 않음 |

### 그리는 화면 축
수신 휴대폰 문자 앱의 보낸 번호 = call_back 한 칸. 화면 코드는 없다 — 적재 행의 call_back 이 곧 화면이다(확인 = §7 M-2 · S1).

## 2. 결함 대장

| # | 결함 | 자리 | 뿌리 |
|---|---|---|---|
| D1 | 검수 결과 안내가 고객 번호로 나감(접수) | alimtalk-jobs.ts notifyTemplateInspectionResult | R121 |
| D2 | 자동마케팅 안내 셋이 캠페인 발신번호로 나감 | auto-campaign-worker.ts 491 · 648 · 1626 | R121 |
| D3 | 대행발송 담당자 안내가 접수 발신번호로 나감 | agency-send-worker.ts notifyManager + 호출 25 | R121 |
| D4 | 시스템 경보가 수신자 본인 번호로 나감(번호도용차단 미수신) | system-alert.ts:475 | R121 |
| D5 | 발신번호를 env 에서 각자 읽음 · 넷은 env 없으면 throw | mfa · account-action · admin · manage-users · internal-alert | R121 |
| D6 | 임시 비밀번호 문자 코드 두 벌 | admin.ts:578-597 · manage-users.ts:293-312 | R121(발신 결정 자리가 둘) |
| D7 | 검수 안내 반환 = 만든 행 수(적재 건수 아님) → 적재 0 이어도 alarm_notified_status 가 찍혀 다시 시도 0 | alimtalk-jobs.ts:683-684 | 같은 함수 · 아래 처방에서 CT 반환을 그대로 돌려줌 |
| D7-2 | (★ Codex 설계 1R #1) 재검수 템플릿(이전 알림 = REJECTED)이 승인됐는데 안내 적재 0 이면 alarm_notified_status 가 REJECTED 로 남는다 → 종결 재시도(retryTerminalTemplateAlarms)는 `alarm_notified_status IS NULL` 만 고르고 진행 중 폴링은 이미 종결된 행을 안 고름 → 다시 시도 0 | alimtalk-jobs.ts:335-405 pollInProgressTemplates · :463 | (★ Codex 설계 2R #1 = 같은 부류 둘째 · 구조로 고침) 반복된 이유 = 「이번 종결의 안내가 아직 안 갔다」를 **안내 단계에서 따로**(적재 0 갈래) 만들어서, 상태 저장과 안내 사이에 오류가 나면(수신자 조회 예외 · 그 갱신 실패) 표시가 안 생겼다. 처방 = 그 표시를 **상태 저장과 같은 UPDATE** 에서 만든다: 새 종결(JS toTerminalStatus 가 판정 · 값을 매개로 넘김 · SQL 정규화 식 0)이 지금 alarm_notified_status 와 다르면 같은 문장에서 NULL. 안내 적재가 1 이상일 때만 종결 값을 쓴다(지금 그대로). 적재 0 갈래의 따로 쓰기는 두지 않는다. 종결 재시도 선택 식(IS NULL) 그대로 |

기록만(착수 판단 = Harold):
- 임시 비밀번호 문자 첫머리가 옛 이름 「[Target-UP]」(admin · manage-users 두 벌 모두 · 이번 병합에서 글자는 그대로 둔다).
- 같은 종결이 두 번 나오는 재검수(승인 → 수정 · 재검수 → 승인 · 반려 → 재검수 → 다시 반려)는 alarm_notified_status 가 이미 같은 값이라 둘째 안내가 가지 않는다(지금 동작 · 이번 처방으로 바뀌지 않음 · alarm_notified_status 를 쓰는 자리 = alimtalk-jobs 둘 · gateway-templates 백필 하나 · 재검수 요청 쪽 쓰기 0).
- 안내 적재가 된 직후 「보냄」 표시 UPDATE 만 실패하면 6시간 뒤 같은 안내가 한 번 더 간다(Codex 설계 3R #1 · 처음 종결은 지금도 같음 · 재검수 승인도 처방 뒤 같은 규칙 = 「모르면 다시 보낸다」 D188 규칙 · 안내가 아예 안 가는 쪽보다 한 번 더 가는 쪽을 고른 지금 설계).
- (★ Codex 구현 1R 기록) 재검수의 새 종결을 상세 조회(routes/alimtalk.ts 1560 · 단건 GET 저장)나 목록 동기화(utils/kakao-template-sync.ts 355 · 30분)가 5분 폴링보다 먼저 저장하면 alarm_notified_status 가 이전 종결 값으로 남아 진행 중 폴링(종결 행 안 고름) · 종결 재시도(IS NULL) 둘 다 그 행을 고르지 않는다 — 이번 변경 전부터 같음 · D7-2 와 같은 뿌리(새 종결을 쓰는 자리가 표시를 비우지 않음) · 상태를 쓰는 자리 = alimtalk-jobs 둘 · alimtalk.ts 둘 · kakao-template-sync 하나(종결을 쓰는 자리).
- gateway-templates.ts imported-alarm-suppress(0715 이관분 백필 · 수동 · billIds 필수)는 그 회사의 NULL 행을 전부 「알림 보냄」으로 찍는다 — 지금도 처음 종결된 미발송 행에 같다.

## 3. 처방 = 발신번호 CT(utils/sms-notice.ts)

```ts
/** 한줄로가 보내는 문자의 발신번호 — 유일 출처. env SYSTEM_SMS_CALLBACK(숫자만) · 없으면 18008125 */
export function platformSmsCallback(): string

/** 한줄로 안내 한 건 — 발신번호 칸이 없다(부르는 쪽이 고를 수 없다) */
export type PlatformNotice = {
  to: string; text: string; title: string;
  type?: 'S' | 'L' | 'M';      // 기본 'L'
  tag?: string;                // app_etc1(기본 '')
  companyId?: string;          // app_etc2(기본 '') — 지금 값 그대로 넘긴다(청구 · 시연 막기 축 불변)
  images?: string[];           // file_name1~3
};

/** 안내 적재 — 행 call_back = platformSmsCallback() · 본문 · 제목 cleanSmsTextAll · 즉시 발송 · 반환 = 적재 건수 */
export async function sendPlatformNotice(
  items: PlatformNotice[],
  opts?: { line?: 'auth' | 'test'; ctx?: SpamBlockContext; boundedMs?: number },  // line 기본 'auth'
): Promise<number>

/** 짧은 문자 한 통(인증번호 · 조치 안내 · 임시 비밀번호) — 지금의 원시 7칸 INSERT 그대로 · 식별 칸 없음(청구 밖) · 오류는 던진다 */
export async function sendPlatformShortSms(to: string, text: string, line: 'auth' | 'test'): Promise<void>

/** 임시 비밀번호 문자(두 벌 → 하나) — 글자 그대로 · 테스트 라인 */
export async function sendTempPasswordSms(phone: string, tempPassword: string): Promise<void>
```

- `insertNoticeSms` · `getPlatformNoticeCallback` 삭제(이름이 남으면 열한 칸 배열로 발신번호를 다시 넣을 수 있다).
- 소비처 이전:

| 소비처 | 바뀌는 것 |
|---|---|
| alimtalk-jobs.ts | 발신번호 체인 60줄 · admin_phone_number 조회 삭제 · `return await sendPlatformNotice(...)`(D7) · pollInProgressTemplates 의 상태 저장 UPDATE 두 벌(IMC 칸 있음 · 없음) = `alarm_notified_status = CASE WHEN $종결::text IS NOT NULL AND alarm_notified_status IS DISTINCT FROM $종결::text THEN NULL ELSE alarm_notified_status END` 한 줄 더(D7-2 · $종결 = toTerminalStatus(latestStatus) · 처음 종결은 이미 NULL 이라 값 같음 · 진행 중 상태면 그대로) · 386-403 「callback 미등록 가능성」 로그 글 정정(「받을 번호 없음 또는 적재 0 · 종결 재시도가 6시간 뒤 다시」) |
| auto-campaign-worker.ts 셋 · agency-send-worker.ts notifyManager | 행 배열 → PlatformNotice · notifyManager 매개변수 `callback` 삭제 → 호출 25곳에서 `callback:` 줄 삭제 · sendManagerTest(실제 테스트 발송 · 고객 번호)는 그대로 |
| system-alert.ts | `phones[0]` 삭제 |
| 대표번호 쓰던 9곳 | 행 배열 → PlatformNotice(값 같음) |
| mfa.ts sendAuthCodeSms · account-action.ts sendRestrictionNotice | 본문만 남기고 `sendPlatformShortSms(…, 'test' / 'auth')` |
| admin.ts · manage-users.ts | `sendTempPasswordSms(user.phone, tempPassword)` |
| internal-alert.ts | 상수 삭제 · `sendPlatformNotice([...], { line: 'test' })` |
| system-alimtalk.ts | `callback: platformSmsCallback()` |

- 칸 값 차이(전수 확인): 대행 · 자동마케팅 안내의 app_etc1 = null → '' · internal-alert 의 app_etc2 · file 칸 = null → ''. app_etc1 · app_etc2 를 읽는 코드 = 전부 `= ?`(캠페인 id · 'test' · 회사 id) 같음 비교 — null 도 '' 도 걸리지 않는다(grep `app_etc1` routes · utils). 대행 안내의 sendreq_time 값은 즉시 발송이라 지금도 버려진다(buildSmsQueueInsert useNow).
- internal-alert 본문이 cleanSmsTextAll 을 새로 거친다(보낼 수 없는 글자만 바뀜 · 운영자 한 명 수신).
- 바뀌지 않는 것: 고객 발송 적재(campaigns · auto-campaign 본발송 · direct-send-processor · insertTestSmsQueue · insertAlimtalkQueue 고객 경로 · spam-probe) · 라인 선택 · 90바이트 · 시연 막기 · 금칙어 탐지.

### 뿌리 R121
| 뿌리 | 처방 | 계약 시험 |
|---|---|---|
| 한줄로가 보내는 문자의 발신번호를 부르는 쪽마다 정했다 — 안내 CT 가 발신번호를 행 칸으로 받아 부르는 쪽이 고객 번호 · 수신자 번호를 넣었고, env 를 다섯 곳이 따로 읽었다 | 발신번호 = platformSmsCallback 한 곳 · CT 입구에 발신번호 칸 없음 · 큐 원시 INSERT = sms-queue · CT 뿐 | §4 K1 ~ K6 |

## 4. 계약 시험(구현 전에 쓴다 · 기계 추출)

| # | 내용 | 변이(빨간불 확인) |
|---|---|---|
| K1 | 주석 아닌 줄에서 `SYSTEM_SMS_CALLBACK` · `18008125` 가 나오는 src 파일 = sms-notice.ts 하나 | account-action 에 env 읽기 되살림 |
| K2 | `insertNoticeSms` · `getPlatformNoticeCallback` 이 src 에 0 | — |
| K3 | `(dest_no, call_back` 원시 INSERT 가 sms-queue.ts · sms-notice.ts 밖에 0 | mfa 에 원시 INSERT 되살림 |
| K4 | `bulkInsertSmsQueue(` 를 부르는 src 파일 = {routes/campaigns.ts · utils/auto-campaign-worker.ts · utils/direct-send-processor.ts(고객 발송) · utils/sms-notice.ts} | internal-alert 가 직접 부름 |
| K5 | sendPlatformNotice 동작: 들어온 항목에 call_back 비슷한 칸을 섞어도(as any) 적재 행 call_back = 18008125 · env 1800-8125 → 18008125 · env 없음 → 18008125 · line test → 테스트 표 · 반환 = 적재 건수 | 행 call_back 을 항목에서 꺼냄 |
| K6 | sendPlatformShortSms SQL = 지금 7칸 문장 글자 그대로 · 매개 = [숫자만 번호, 18008125, 본문] · 표 = 라인대로 | 식별 칸 추가 |
| K7 | 검수 안내: 적재 0 → 반환 0(alarm_notified_status 안 찍힘) | `return rows.length` 되살림 |
| K7-2 | 폴링 시험(alimtalk-template-poll-terminal-0926 꼴 · query 흉내): 이전 알림 REJECTED · 새 상태 APPROVED → 상태 저장 문장의 매개에 종결 'APPROVED' · 그 문장에 NULL 되돌리기 식 · (가) 수신자 조회가 예외 → 그 뒤 alarm_notified_status 쓰기 0(저장 문장이 이미 NULL) (나) 적재 0 → 쓰기 0 (다) 적재 1 → APPROVED 쓰기 · 진행 중 상태(REQ) 응답 → 매개 종결 = null. 실 PG 시험 하나: 그 저장 문장 **두 벌(IMC 칸 있음 · 없음 갈래 각각)** 을 실제 표에 돌려 REJECTED → NULL(새 종결 APPROVED) · APPROVED 유지(같은 종결) · NULL 유지(처음 종결) · 진행 중(종결 null) → 표시 유지 | 저장 문장의 NULL 식 삭제 · 매개에 종결 대신 null |

tsc = notifyManager 호출에 `callback:` 이 남으면 객체 초과 속성으로 실패한다(별도 시험 없음).

## 5. 영향표(시험 파일)

고칠 시험 = mfa · sender-auth · auth-code-alimtalk-wiring · c109-notice-ct-1106 · c136-proposal-trial · c143-sms-length(임시 비밀번호 문장을 소스에서 뽑는 자리 → sms-notice.ts) · charge-approve · codex-1r-fixes-1018 · company-terminate-1021 · customer-login-regression-1202.pg · root-ledger · system-alimtalk · team-bridge-b2-1203(.pg) · team-login-1202.pg · tier4-worker-0928 · notifyManager 를 보는 대행 · 여정 시험 여덟. 시험이 기대하던 call_back 이 고객 번호였던 자리는 18008125 로 바꾼다(그 기대가 결함이었다).

## 6. 배포

- DDL 0 · ENV 0(SYSTEM_SMS_CALLBACK 은 지금 쓰는 값 그대로)
- 배포 전 M-0(서버 · 공용 경보 문자가 dist-alert 를 부르는지 · 값 출력 0): ALERT_SMS_ENV 파일에서 `internal/dist-alert` 가 든 줄 수만 센다 — 기대 = 1 이상(0 이면 공용 입구 문자는 이 CT 밖 길 → 그 길을 흐름 표에 더하고 다시 설계)
- 배포 전 M-1(MySQL · 인증 · 테스트 라인이 대표번호로 이미 나가는지): 이번 달 인증 라인 기록 표에서 `title_str IN ('[한줄로 주간 요약]','[한줄로] 충전 승인 요청')` 행의 call_back · 결과코드 분포 — 기대 = 18008125 · 성공 코드
- 빌드 = build:safe · 재시작 = 적재 0건일 때만(원장 표준 줄)
- 배포 뒤 M-2: 배포 시각 뒤 인증 라인 행의 call_back 분포 — 기대 = 18008125 만(다른 값이 있으면 title_str 과 같이 본다)

## 7. 직원 시트(구현 전에 씀 · 동작 · 볼 결과만)

| # | 동작 | 볼 결과 |
|---|---|---|
| S1-1 | hanjul.ai 「관리」 → 「사용자」 탭 → 본인 휴대폰 번호가 들어간 시험 사용자 줄의 「비번 초기화」 → 확인 | 휴대폰에 「임시 비밀번호」 문자가 오고 보낸 번호가 1800-8125 |
| S1-2 | 알림톡 템플릿 검수 결과(승인 또는 반려)가 나온 뒤 검수 알림 수신자 휴대폰 | 「[알림톡 승인]」 또는 「[알림톡 반려]」 문자의 보낸 번호가 1800-8125 |
| S1-3 | 대행발송 접수 하나를 승인 요청 단계까지 진행 | 담당자 휴대폰의 「[대행발송]」 문자의 보낸 번호가 1800-8125 |
