# C143 SMS 길이(90바이트) 전 발송 길 닫기 + 관리자 고정 상한 목록 설계서

> 2026-11-18 · 접수 = C142 보고의 「범위 밖으로 남긴 것」에 Harold 「이건 근데 왜 남겨놓는거냐?」 → 「지금 시작」 → 흐름 표 확인 뒤 「설계서 완벽하게 작성하고 코덱스리뷰 닫힐때까지 · 구현 · 구현 코덱스리뷰 닫힐때까지 · 보고」
> 순서 소유 = `status/DEFECT-PLAYBOOK.md` · 뿌리 = `docs/ROOT-LEDGER.md` R68(나갈 수 있는가 · 길이 축) · R47(효과 자리) · R73(고정 상한 목록)
> 서버 판 = 7d8bb591(C142 · 1118 07:37 배포) · 대상 파일의 7d8bb591..작업 트리 변경 = 이 카드만

## §0 판정 표

| 축 | 판정 | 근거(실측 · 코드) |
|---|---|---|
| 길이 축 사실 | **90바이트까지 나가고 91바이트부터 통째로 실패(잘려 가지 않음)** | 1118 Harold 서버 출력: 금강제화 11-17 저장 문안 91바이트 = 100,661통 성공 0 · 실패 100,661 · 같은 날 90바이트 = 97,228 성공 · 나인 · 지삼유통 · 자연인 · 리스킨 90바이트 = 수만 통씩 성공 · 같은 길 90 이하 실패율 3 ~ 4% |
| L1 직접발송 · 직접타겟발송 | **결함** | 서버 판정 0(`routes/send-checks.ts:90` 「잠금은 화면이 한다」) · 화면 창(`components/ChannelConvertModals.tsx:24-130`)은 광고가 아니면 「SMS 유지 (잘림 발송)」을 주고 「90바이트 이후 내용이 잘려서 수신됩니다」라고 약속 = 사실과 다름 · 서버에 잘라 보내는 코드 0 |
| L2 AI 캠페인 | **결함** | 서버 판정 0 · 화면(`AiCampaignResultPopup.tsx:179`)은 문안 + 광고 표기만 재고 고객별 변수 값은 안 잼 |
| L3 자동발송 | **결함(남은 캠페인만)** | 신규 등록 410 영구 폐기(`routes/auto-campaigns.ts:304`) · 남은 캠페인 워커(`auto-campaign-worker.ts:1188`)에 서버 판정 0 · 화면은 견본 추정으로 LMS 전환 |
| L4 여정 SMS 칸 | **결함** | 서버 판정 0(실행기 `journey-executor.ts:817` 칸 채널 그대로) · 칸 편집기는 빨간 경고만(`PhoneComposer.tsx:242`) · 켜기 · 켜진 칸 고치기(CT-J10)가 길이를 안 봄 |
| L5 자동마케팅 | **결함** | `operator-final-copy.ts:81` · `continuous-operator.ts:4594` 가 (광고) · 무료거부 줄(SMS 약 25바이트)을 붙이기 **전** 본문을 잼 · 자동마케팅 = 늘 광고 → 본문 66 ~ 90바이트 = SMS 로 나가 실패 |
| L6 계정 조치 안내 | **결함** | `account-action.ts:28` 「불법스팸 신고가 접수되어 서비스 이용이 제한되었습니다.」 = 앞뒤 고정 글 포함 **95바이트** 단문(`'S'` 직접 INSERT · 119) = 늘 실패 · 인증번호 잠김 문구 = 90(경계) |
| L7 테스트 발송 | **결함** | 테스트 적재 CT `insertTestSmsQueue`(`sms-queue.ts:170`) 판정 0 · 직접발송 테스트 · DM 테스트 · 스팸 검사 · 여정 사전 점검이 같은 CT |
| L8 예약 캠페인 문안 수정 | **결함** | `routes/campaigns.ts:4054` PUT `/:id/message` = 큐 행 `msg_contents` 를 그 자리에서 UPDATE(적재 CT 를 지나지 않는 유일한 쓰기 · grep `SET msg_contents` 1곳) · 판정 0 |
| L9 알림톡 실패 대체(S · A 단문) | **미검증(실측 먼저)** | 게이트웨이가 90을 넘는 대체 문구를 자르는지 · 실패시키는지 소스로 알 수 없음 · §8 추가 과제(실측 먼저 · 원장 항목 없음) · 이번 배포에서 동작 변화 0 |
| 정상 | 판정 있음 | 대행(C142) · 나눠 보내기(`campaign-split-rules.ts:91`) · 답장 상담(`inbound-sms-rules.ts:170`) · DM 알림(`dm-alert-msg-type.ts:45`) · 브랜드 SMS 대체(`brand-message.ts:669`) · 안내 문자 전부 LMS · 플래너 LMS 고정 · 임시 비밀번호 78바이트 · 인증번호 · 발신 인증 · 검사 탐침 31바이트 |
| M1 국외 접속 예외 | **결함(R73)** | `admin.ts:1149` `LIMIT 300` · 잘림 안내 0 · 화면(`GeoAccessTab.tsx:216`)은 받은 줄만 쪽 나눔 |
| M2 회사 관리 > 통계 상세 테스트 발송 | **결함(R73)** | `manage-stats.ts:296 · 321` 담당자 테스트 50 + 스팸 검사 50 · 화면 「테스트 발송 (N건)」(`StatsTab.tsx:586`) = 잘린 수 |
| M3 회사별 대행 발신 메일 주소 창의 「귀속 사용자」 목록 | **결함(R73)** | `admin.ts:1983` 직원 목록 `LIMIT 200`(주소 목록 자체는 상한 없음 · 구현 때 바로잡음) · 안내 0 → 201명째부터 고를 수 없다 |
| M4 본인인증 현황 실패 기록 | **결함(R73 · 경미)** | `identity-status.ts` 실패 목록 최근 100(`IDENTITY_FAIL_LIMIT`) · 위 숫자 카드는 전체를 셈 · 목록 머리 「최근 30일」(`IdentityStatusTab.tsx:223`)에 잘린 안내 0(인증 이력은 「최근 N건 / 전체 M건」 = 정상) |
| M5 접속 감시 IP 기록 | **결함(R73 · 경미)** | `watch-alert.ts:200` `LIMIT 100` · 안내 0 |
| 정상 | | 정산 확인서 · 세금계산서(500 + 잘림 안내) · 대행 내역 · 메일 반려(C142) · 쪽 나누기 있는 목록 전부 · AI 학습 개요 12 · 대행 미리보기 표본 50 · 싱크 실패 이력 20(의도된 「상위 · 표본 · 최근」) |

뽑은 명령: `grep -rn "bulkInsertSmsQueue\b\|insertTestSmsQueue(\|loadQueueUnit("` · `grep -rn "INSERT INTO \${[a-zA-Z]*} *(" | grep msg_type`(원시 적재 6곳 = sms-queue 둘 + 'S' 고정 넷) · `grep -rn "SET msg_contents"`(1곳) · `grep -rln "eucKrByteLength\|SMS_MAX_BYTES"` · 관리자 = `AdminDashboard.tsx` · `components/admin` 가 부르는 주소 전수 → 핸들러 · 로더의 고정 `LIMIT`.

## §0-1 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0 증명(설계 맨 앞 기준)

| 바뀌는 자리 | 미가입 직접발송 회사에서 | 왜 성공 흐름이 그대로인가 | 증명 시험 |
|---|---|---|---|
| E1 문자 적재 CT | SMS 줄 중 90바이트를 넘는 줄만 싣지 않음 | 90 이하 줄 = 같은 배치 · 같은 순서 · 같은 문장(거른 뒤 남은 줄의 배열 = 옛 배열에서 넘는 줄만 뺀 것) · 넘는 줄 = 지금도 통신사에서 100% 실패(§0 실측) · 돈 = 기존 「미적재 = 차감 − 적재」 환불 계약(AI `campaigns.ts:1388` · 직접 동기 3167 · 워커 `direct-send-worker.ts:1045 · 1147` · 자동 `auto-campaign-worker.ts:1203`)이 그대로 받음(지금은 실패 결과 뒤 환불 · 뒤에는 적재 때 환불 = 최종 금액 같음) | K2(90 = 실림 · 91 = 안 실림 · LMS 2,000 = 실림 · 섞인 배치의 남은 줄 = 옛 배열과 같음) |
| E3 테스트 · 검사 | SMS 테스트 · 스팸 검사 글이 90을 넘으면 차감 · 검사 행 · 체험 횟수 앞에서 400 `SMS_TOO_LONG`(CT 는 방어) | 90 이하 = 같은 판정 뒤 같은 INSERT · 같은 응답 · 넘는 글 = 지금도 통신사 실패인데 화면엔 「0명 발송」 · 검사 시간 초과로 보였다 | K4 |
| L8 예약 문안 수정 | SMS 예약을 90 넘는 글로 고치면 400(그 전에 UPDATE 0) | 90 이하 = 같은 UPDATE 문장 · 같은 응답 | K8 |
| 직접발송 워커 종결 판정 | 예약 + 적재 0건(전량 환불 · 큐 0)만 「예약」 → 「실패」 · both 문자 0 · 브랜드 > 0 = 「실패」 → 「완료」 | 적재 > 0 = 옛 식과 같은 값(예약 = scheduled · 즉시 = completed) | K2b |
| W1 길이 초과 창 | 문장만 바뀜 · 판정(광고면 SMS 불가 · 비광고면 SMS 유지 가능)은 같은 식 | 창이 뜨는 조건 · 단추가 하는 일(SMS 유지 = smsOverrideAccepted · LMS 전환) 그대로 · 거짓 약속(「잘려서 수신」 · 잘린 미리보기)만 사실로 | K9 |
| 그 밖 | 변화 0 | 여정 · 자동마케팅 · 자동발송 · AI 캠페인 = 요금제 기능 · 관리자 목록 = 슈퍼관리자 · 회사 관리 통계 = 표시 문구만 | — |

절대 보호 다섯 파일: `routes/campaigns.ts` = 핸들러 둘(테스트 발송 차감 앞 판정 · 예약 문안 수정 L8 · 영향표 §6) · `routes/spam-filter.ts` = 판정 한 줄(글자 검사 바로 뒤) · `messageUtils.ts` · `results.ts` · `billing.ts` = 무수정.

## §1 흐름 표

### A SMS 길이 — 글이 생기는 자리 → 판정 → 차감 → 조립 → 적재 → 결과 → 돈

| 단계 | 쓰는 쪽 | 읽는 쪽 | 값 범위 | 지금 | 배포 뒤 |
|---|---|---|---|---|---|
| A1 직접발송 작성 · 전송 | `DirectSendPanel.tsx:443` · `TargetSendModal.tsx:440`(올린 명단 최장 + 광고 = `Dashboard.tsx:2306`) | `ChannelConvertModals.tsx` LmsConvertModal | ≤90 · >90 광고 · >90 비광고 | >90 비광고 = 「SMS 유지 (잘림 발송)」 · 「잘려서 수신」(거짓) | 같은 판정 · 문장 = 「SMS 는 90바이트를 넘으면 통신사가 받지 않아요 · 넘는 받는 분에게는 보내지 않고 그 몫은 청구하지 않아요」 · 단추 「SMS 로 보내기(넘는 분 제외)」 |
| A2 직접발송 확정 · 차감 | `campaigns.ts:2005` commit → `direct-send-core.ts:279`(차감 370) · 동기 `campaigns.ts:2320` | 워커 · 동기 조립 | | 판정 0 | 변화 0(E1 이 적재에서 거름 · 돈은 미적재 계약) |
| A3 직접발송 조립 · 적재 | `direct-send-processor.ts:151`(prepareSendMessage · 올린 값 + 고객 DB 값) · 동기 `campaigns.ts:3147` | `bulkInsertSmsQueue`(`sms-queue.ts:1790`) | 고객 DB 값으로 화면 추정보다 길어질 수 있음(C128 올린 이름 우선 · 빈 값이면 DB) | 그대로 큐 → 통신사 실패 | **E1** 넘는 SMS 줄 = 적재 안 함 · 경보 줄 |
| A4 직접발송 돈 | 워커 `chunkSkipped += rows − sent`(1045) → NOT_LOADED 환불(1147) · 동기 3167 | | | 실패 결과 뒤 환불 | 적재 때 환불(같은 계약) |
| A5 AI 캠페인 작성 | `AiCampaignResultPopup.tsx:179`(문안 + 광고만) | LMS 안내 창(닫기 · LMS 전환 · 거짓 약속 없음) | 변수 값이 길면 >90 | 정상(화면) | 변화 0 |
| A6 AI 캠페인 조립 · 적재 · 돈 | `campaigns.ts:1344` · 미적재 환불 1388 | E1 | | 그대로 큐 | **E1** |
| A7 자동발송(남은 캠페인) | `auto-campaign-worker.ts:1188` · 환불 1203 | E1 | | 그대로 큐 | **E1**(신규 등록 폐기 = 저장 판정은 두지 않음 · §8) |
| A8 여정 칸 작성 | `PhoneComposer.tsx:86 · 242`(경고) | 저장 | 고정 글만으로 >90 · 변수 값으로 >90 | 저장 · 켜기 됨 | **W3** 켜기 · 켜진 칸 고치기 = 증명되는 하한(변수 없음 = 실제 글 정확히 · 변수 있음 = 고정 글자만)이 90을 넘으면 막음 · Liquid 칸 = 아래 W2 만 |
| A9 여정 실행 | `journey-executor.ts:899` 렌더 → 942 고객별 결말 → `loadQueueUnit`(1244) | | 고객별 | 그대로 큐 → 실패 · 운영 크레딧 · 차감 | **W2** 렌더 뒤 · 비용 앞에서 그 고객 = `fail · sms_too_long`(비용 0 · 다음 칸) · **E2** `loadQueueUnit` 넘는 줄 = rejected(방어) |
| A10 자동마케팅 문안 확정 | `operator-final-copy.ts:81`(본문만 잼) · 리마인드 `continuous-operator.ts:4594` | 승인 창 · 발송(`createDirectSendCampaign`) | 본문 66 ~ 90 | SMS 로 나가 실패 | **W4** 나가는 글((광고) · 무료거부 포함)로 재서 넘으면 LMS(옛 의도 「잘림 방지」 그대로) |
| A11 테스트 발송 · 스팸 검사 | `campaigns.ts:461` · `dm.ts:1999` · `spam-filter.ts:312` · `spam-test-queue.ts:1071` · `spam-probe.ts:98` · 대행 `agency-send-worker.ts:338` | `insertTestSmsQueue` | | 그대로 큐 → 실패 · 화면 = 「0명 발송」 · 검사 시간 초과 | **E3** 쓰는 자리 셋(직접 테스트 차감 앞 · 스팸 직접 검사 행 앞 · 큐 등록)에서 400 · rejected + CT 방어 |
| A12 예약 문안 수정 | `campaigns.ts:4054` | 큐 UPDATE 4252 · queued 갈래 send_config 4113 | | 넘어도 UPDATE | **L8** 큐 갈래 = 고객별 새 글을 먼저 다 만들고 SMS 가 하나라도 넘으면 400(UPDATE 0) · queued · 큐 0 갈래 = 고정 글 판정(넘으면 400) |
| A13 시스템 단문 | `admin.ts:585` · `manage-users.ts:308`(임시 비밀번호) · `account-action.ts:119`(조치 안내) · `mfa.ts:355`(인증번호 · 발신 인증) | 직접 INSERT `'S'` | 고정 글 | 조치 「불법스팸」 95 = 실패 | **E4** 문구 「불법스팸 신고로 서비스 이용이 제한되었습니다.」(86바이트) · 넷 모두 계약 시험이 바이트를 셈 |
| A14 알림톡 대체 S · A | `alimtalk-fallback.ts`(유형) · 적재 `insertAlimtalkQueue` | 게이트웨이 | 대체 문구 >90 | 미검증 | 변화 0 · §8 추가 과제 |
| A15 결과 · 경보 | E1 · E2 | 운영 로그 | | — | E1 = `[sms-queue][SMS_TOO_LONG]` 줄(회사 · 출처 · 건수 · 최장 바이트 · 본문 없음) |

### B 관리자 고정 상한 목록

| 단계 | 서버 | 화면 | 지금 | 배포 뒤 |
|---|---|---|---|---|
| M1 국외 접속 예외 | `admin.ts:1149` LIMIT 300 | `GeoAccessTab.tsx:216` | 말없이 300 | LIMIT 301 · `truncated` · 머리에 「최근 300건만 보여요」 |
| M2 회사 관리 통계 상세 테스트 | `manage-stats.ts:296 · 321` 50 + 50 | `StatsTab.tsx:586` 「(N건)」 | 잘린 수 | 각 LIMIT 51 · `testDetailTruncated` · 「(N건 · 최근 것만)」 |
| M3 대행 발신 메일 주소 창 귀속 사용자 | `admin.ts:1983` 직원 LIMIT 200 | `AgencyEmailSendersModal.tsx:220` 고르기 칸 | 말없이 200 | LIMIT 201 · `usersTruncated` · 「직원이 많아 이름순 앞 N명만」 |
| M4 본인인증 실패 기록 | `identity-status.ts` 실패 100 · 요약 카드 = 전체 수 | `IdentityStatusTab.tsx:223` | 「최근 30일」만 | 머리 = 「최근 30일 · N건 / 전체 M건」(요약 수를 그대로 · 서버 무수정) |
| M5 접속 감시 IP 기록 | `watch-alert.ts:200` LIMIT 100 | `WatchLogTab.tsx:99-103` | 말없이 100 | LIMIT 101 · `truncated` · 「최근 100건만」 |
| M6 슈퍼관리자 통계 상세 | `admin.ts:3401 · 3427` 50 + 50 | 화면이 안 그림(`StatsDetailModal` testDetail 0) | 영향 0 | 변화 0(§8 기록) |

## §2 처방(결함마다 하나)

### E1 문자 적재 CT = 마지막 문(R47 · `sms-queue.ts` bulkInsertSmsQueue)
- 판정 CT = `message-byte.ts` 에 `smsRowOverLimit(msgTypeCode, text)` = 유형 코드 `'S'` 이고 `eucKrByteLength(text) > SMS_MAX_BYTES`(순수 · 이 카드의 판정은 전부 이 한 줄 또는 이것을 부르는 함수).
- `bulkInsertSmsQueue` 맨 앞(시연 막기 뒤 · 스냅숏 앞)에서 `rows` 를 둘로: 넘는 SMS 줄 = 빼고 · 남은 줄로 그 아래 전부(스냅숏 · 라인 나누기 · 배치 · 반환 건수). 넘는 줄이 있으면 `console.warn('[sms-queue][SMS_TOO_LONG] company=… source=… 건수=N 최장=B바이트 — 적재 안 함(미적재 환불 계약)')`(본문 · 번호 0).
- 반환 = 실린 건수(옛 계약 그대로) → 부르는 쪽 미적재 환불이 넘는 줄 몫을 돌려줌(§0-1 표의 네 자리 · tx 묶음 = 기록 `smsLoaded` 로 같은 셈).
- 넘는 줄이 전부면 INSERT 0 · 반환 0(옛 「배치 실패 = 미집계」와 같은 꼴 · 던지지 않음 = tx 묶음이 되돌려지지 않음).
- 뺀 줄을 부르는 쪽이 알게(Codex 설계 1R #5 일부 수용): `opts.onSmsTooLong?(count, maxBytes)` 를 받는다 → 직접발송 처리기가 청크 결과에 `smsTooLong` 을 싣고 워커가 모아 종결 기록 `send_config.exclusions.smsTooLong`(수신거부 · 중복 · 회신번호 제외 · 야간 멈춤과 같은 자리 · 같은 꼴 = 건수)에 남긴다. 그 밖 길(AI · 직접 동기 · 자동발송) = 경보 줄.
  - 받는 분별 기록은 두지 않는다(불수용 부분 · 근거): ① 이 줄은 큐에 들어가지 않는 「보내지 않은 몫」이다 · 같은 꼴의 기존 제외(수신거부 · 중복 · 회신번호 미등록 · 야간 멈춤)도 받는 분별이 아니라 건수만 남긴다(`direct-send-worker.ts:1176`) ② 실패만 다시 보내는 기능은 없다(grep 0) ③ 받는 분별 결과 = MySQL 큐 · 기록 표와 `results.ts`(절대 보호)가 소유 · 새 표를 두면 DDL + 결과 화면 개편 = 별도 카드 ④ 직접발송에서 이 갈래는 사용자가 창(W1)에서 「넘는 분 제외」를 보고 고른 때 · 그 밖 길은 앞 판정(W2 · W3 · W4 · AI 창)이 대부분 막아 드물다.
- 직접발송 워커의 종결 상태(Codex 설계 1R #1 수용): `direct-send-worker.ts:1175` `sent === 0 ? 'failed'` = 문자 적재 수만 본다 → 문자 · 브랜드 함께(both)에서 문자가 모두 빠지고 브랜드가 실리면 실제로 나간 캠페인이 실패로 남는다(E1 전에는 넘는 문자도 실려 이 갈래가 없었다). 판정을 「채널 합계(both = 문자 + 브랜드 · 그 밖 = 지금 sent)」로 · 환불 산식(축마다)은 그대로 · AI(`campaigns.ts:1404` aiLoadedAll) · 직접 동기(3378 max · 3459 loadedAny)는 이미 채널을 더해 본다(무수정).
  - 예약 + 적재 0건(Codex 설계 2R #1 · 3R #1 = 같은 부류 두 번 → 구조로): 1175 는 `cfg.scheduled` 를 0건 판정보다 먼저 봐 「예약」으로 마감한다(예약 상태를 남기는 근거 = 실린 큐 행을 사용자가 취소할 수 있게 · 1180). 채널 합계가 0 이면 취소할 큐가 없다. 옛 선례 하나(`fixedCallbackBlock && sent === 0` = 예약이라도 실패)를 원인별로 늘리면 판정이 집계 칸(길이 초과 수)에 기대게 되고, 그 칸은 이어 넣기 · 커밋 기록 복구(880 · `claimLoadChunk` 기록에는 줄 수만 있다)에서 잃을 수 있다(3R). → 종결 = `채널 합계 === 0 ? 'failed' : (cfg.scheduled ? 'scheduled' : 'completed')`(원인 무관 · 집계 칸 의존 0 · 옛 선례 갈래는 이 식에 들어가 지운다). 바뀌는 경우 = 예약 + 적재 0건(전량 환불 · 큐 0)인데 「예약」으로 남던 것만(실패 갈래).
  - `smsTooLong` 집계 = 진단 칸(종결 판정에 안 씀) · 진행 기록 `loadProgress` 에 저장 · 복원(진행 기록 UPDATE 와 같은 문장) · 커밋 기록 복구 갈래에서는 줄 수만 알아 `chunkSkipped` 에만 들어간다(진단 과소 · 판정 무관).

### E2 여정 적재 CT(`loadQueueUnit` sms)
- 맨 앞(시연 막기 앞)에서 넘는 SMS 줄이 하나라도 있으면 `{ state: 'rejected', reason: 'SMS 90바이트 초과 N건' }`(문장을 보내기 전 · `record` 0 = 안 들어감 확정). W2 가 앞에서 거르므로 평소 0 · 새 길이 W2 를 빼먹으면 여정 재시도 규칙(5분 뒤 · 두 번째면 멈춤 + 안내)으로 드러남.

### E3 테스트 적재 CT(`insertTestSmsQueue`) + 테스트 · 검사 쓰는 자리(Codex 설계 1R #4 수용)
- CT: 유형 `'S'` 이고 넘으면 `SmsTooLongError`(message = `smsTooLongText(bytes)` = 「SMS 는 90바이트까지 보낼 수 있어요. 이 문장은 N바이트예요. 90바이트 안으로 줄이거나 LMS 로 바꿔 주세요.」) · INSERT 0 = **방어**(아래 쓰는 자리가 먼저 막는다 · 옛 catch 들은 이 오류를 「0명에게 보냈습니다」 · 검사 시간 초과로 그려 사용자 안내가 되지 않는다).
- 쓰는 자리(차감 · 검사 행보다 앞 · 실제 나갈 글로):
  - 직접발송 테스트(`campaigns.ts:294` · 절대 보호 · 영향표 §6): 차감(410) 앞에서 `prepareSendMessage(messageContent, testFirstCustomer, …)`(453 과 같은 인자 · 받는 사람마다 같은 글)로 한 번 조립 → 문자 축(sms · both)이고 SMS 이며 넘으면 400 `{ error: smsTooLongText, code: 'SMS_TOO_LONG' }`(차감 0 · 적재 0).
  - 스팸 검사 직접 길(`spam-filter.ts:184` outgoing · 절대 보호 · 영향표 §6): 글자 검사(193) 바로 뒤 · 검사 행 · 체험 횟수 · 차감 앞에서 SMS outgoing 이 넘으면 400 `SMS_TOO_LONG`.
  - 스팸 검사 큐 등록(`spam-test-queue.ts` enqueueSpamTest): `spamHashInputsOf` 안에서 SMS 본문(`messageContentSms`)을 해시와 같은 재료(표본 고객 · 주소록 칸 · 렌더 끝난 글이면 그대로)로 조립해 넘으면 트랜잭션 전에 `{ ok: false, errorCode: 'SMS_TOO_LONG', error }` · `enqueueFailureVerdict` 가 이 코드를 글자 반려와 같은 `rejected`(고칠 글)로 본다 · 표시 이름 `rejected: '보낼 수 없는 글자'` → `'보낼 수 없는 글'`(사유 문장이 글자 · 길이를 말한다).
  - 등록 글 = 실행 글(Codex 설계 2R #2 수용): 실행기(`executeSpamTest` 1043-1069)는 저장된 표본이 없으면(등록 때 표본이 빈 고객 = NULL 저장 · 731) 표본을 **다시 조회**해 치환한다 → 등록 뒤 고객이 생기면 등록 때 잰 글과 다른 글이 나간다. 저장 표본이 없으면 등록 때와 같은 빈 표본(`{}`)으로 치환한다(다시 조회 0 · C109 「검사한 글 = 나간 글」과 같은 원칙 · first_recipient 칸이 생긴 뒤의 검사만 큐에 있다 = 옛 기록 갈래 0).
  - 같은 검사 이어 보기(Codex 구현 1R #3 수용): 검사 키 해시는 공백을 지우고 만들어 91바이트 글이 90바이트 글의 통과를 이어 받았다(이어 보기가 길이 판정보다 먼저 돈다). 키 함수 하나(`spamHashInputsOf`)가 90 을 넘는 SMS 검사 글이면 키를 주지 않는다 → 등록의 이어 보기 · 키 잠금 재조회 · 엿보기(`peekSpamCheck` · 여정 칸 검사 창 · 켜기 사전검사)가 모두 「같은 검사 없음」 → 등록이 길이 반려로 닫는다(순서 옮김 0). AI 한줄로 검사(`services/ai-line-spam.ts`)는 자기 해시로 이어 보기를 찾으므로 같은 판정을 이어 보기 앞에 두고 새 칩 상태 `too_long`(「SMS 90바이트를 넘어요 · 줄이거나 LMS로 바꿔 주세요」 · 다시 걸지 않는 상태) · 등록의 `SMS_TOO_LONG` 도 같은 상태(옛 갈래 없음 = 503 「시작하지 못했어요」).
  - 그 밖: DM 테스트 = LMS 고정 · 탐침 = 31바이트 고정 · 대행 = C142 가 앞에서 막음.
- 계약 K4: `insertTestSmsQueue(` 를 부르는 자리를 기계로 뽑아 = {직접 테스트 · 스팸 직접 · 스팸 큐 실행 · DM 테스트 · 탐침 · 대행} · 각 자리가 「앞 판정 있음」 또는 「LMS · 고정 글」 목록에 있어야 함(새 부르는 자리 = 빨간불).

### E4 시스템 단문(직접 INSERT `'S'` 넷)
- `account-action.ts` REASON_MESSAGE.spam_report = 「불법스팸 신고로 서비스 이용이 제한되었습니다.」(앞뒤 고정 글 포함 86바이트) · 나머지 문구 무수정.
- 계약 K5 가 넷의 실제 글(가장 긴 값 = 임시 비밀번호 8자 · 인증번호 6자리 · 유효 분)을 조립해 90 이하를 셈.

### W1 길이 초과 창(`ChannelConvertModals.tsx` LmsConvertModal)
- 판정 식 그대로(`isAdBlocked` = 지금 식 · 잘린 미리보기는 판정용 계산만 남기고 화면에서 뺌).
- 문장: 광고 = 「광고 문자는 무료수신거부 번호까지 들어가야 해요. 90바이트를 넘으면 SMS 로 보낼 수 없어 LMS 로 바꿔야 해요.」 · 비광고 = 「SMS 는 90바이트를 넘으면 통신사가 받지 않아요. 90바이트를 넘는 받는 분에게는 보내지 않고, 그 몫은 청구하지 않아요.」 · 단추 「SMS 로 보내기(넘는 분 제외)」 · 「LMS 전환」 그대로.

### W2 여정 실행기(고객별)
- `journey-executor.ts:947` 빈 글 판정 바로 뒤(금칙어 · 비용 · 예산 · 잔액 앞): `else if (!isKakao && smsRowOverLimit(toQtmsgType(msgType), shortenedLengthBounds(r.message).min)) out = { kind: 'fail', reason: 'sms_too_long' }` = 그 고객 미발송 · 비용 0 · 다음 칸(추천 자리 사라짐 `reco_slot_lost` 와 같은 결말).
- 주소 줄이기(Codex 구현 1R #2 수용): 여정은 렌더 뒤 단위마다 주소를 줄인다(성공 = 짧은 주소 · 실패 = 원문). 렌더 판정은 주소마다 원문 · 짧은 주소 중 짧은 쪽(`short-url.ts` `shortenedLengthBounds().min`)으로 잰다 = 줄이면 들어가는 글을 미리 실패시키지 않는다. 줄인 뒤(`sendUnits` · 차감 · 적재 앞) 실제 글로 고객마다 다시 재 넘는 고객만 failed `sms_too_long` + 전진(비용 0) · 나머지는 그 단위로 나간다(단위 전체 거절 = E2 로 가지 않게).

### W3 여정 켜기 · 켜진 칸 고치기(고정 글 · 증명되는 하한만 · Codex 설계 1R #3 수용)
- 하한 CT = 새 `utils/sms-length.ts` 의 `smsMinBytes({ template, isAd, opt080, sanitize })`(여정 W3 · 예약 수정 L8 이 같이 쓴다):
  - Liquid 가 있으면 null(조건으로 고정 글이 빠질 수 있어 하한이 아니다 · 판정 생략 = 실행 판정 W2 · E1 이 맡는다).
  - **변수(`%…%`)가 하나도 없으면** = 실제 렌더와 같은 글(추천 자리 = 표식을 빼고 · sanitize 면 `sanitizeUnsendableForSms` · `buildAdMessage(…, 'SMS', isAd, opt080)`)의 바이트 = 정확한 값(추천 상품 글은 광고 꼬리 판정 뒤에 들어가므로 더해질 뿐 줄지 않는다 · `journey-message-render.ts:158-166`).
  - **변수가 있으면** = 변수 · 추천 표식을 뺀 고정 글자(sanitize 같음)의 바이트만(광고 머리 · 꼬리를 더하지 않는다). 이유 = 광고 꼬리는 치환 뒤 글에 무료수신거부 문구가 있으면 붙지 않아(`messageUtils.ts:473-489`) 변수 값이 꼬리를 없앨 수 있다 → 머리 · 꼬리를 뺀 고정 글자는 어떤 값에도 줄지 않는 하한(값 ≥ 0 · 머리 · 꼬리 ≥ 0).
  - 반려 문장: 변수 없음 = 「SMS 칸 글이 (광고) 표기와 무료수신거부 줄까지 N바이트예요. SMS 는 90바이트까지라 이대로는 보낼 수 없어요. 줄이거나 LMS 로 바꿔 주세요.」 · 변수 있음 = 「SMS 칸 글이 고객 정보를 넣기 전에도 N바이트예요. …」
- 여정 = `isAd = resolveJourneyAdFlag(채널)`(문자 칸 = 늘 광고) · sanitize = 참(렌더와 같음) · `shortenUrls = 참`(발송이 주소를 줄인다 → 주소마다 짧은 쪽으로 센 하한 · Codex 구현 1R #2 · 예약 수정 L8 = 줄이지 않는 길이라 거짓).
- 부르는 곳 = `activateJourney` 칸 판정(`journey-builder.ts:1062` CT-J10 바로 뒤 · sms 칸 · 판마다) · `assertStepCopySendable`(1520 · sms 칸 · 409 COPY_ISSUE) · 080 = `getOpt080Number(만든 사람, 회사)`(렌더와 같은 함수). CT-J10(`journeyCopyIssue`) 계약은 넓히지 않음(채널을 모르는 판정).

### W4 자동마케팅 단문 판정(나가는 글로)
- `operator-final-copy.ts` 에 `operatorSmsOverflows(body, opt080)` = `eucKrByteLength(buildAdMessage(body, 'SMS', true, opt080)) > SMS_MAX_BYTES`(혜택 치환이 끝난 본문 · 승인 창이 보여 주는 나가는 글과 같은 조립) · 81 줄이 이것을 부름.
- 리마인드(Codex 설계 1R #2 수용): 옛 = 혜택 치환 전 글(`continuous-operator.ts:4594`)로 유형 · 제목 · 예상 비용을 정해 저장 → 뒤의 확정(`operatorFinalCopy` · 4657)이 치환 뒤 글로 다시 정해 둘이 어긋날 수 있다(치환 뒤에만 90 을 넘는 글 = 저장 SMS · 비용 SMS · 나가는 유형 LMS · 제목 빈 글). 새 = 080 · 회신번호를 먼저 읽고 리마인드 제안 꼴(채널 = 1차 유형 그대로)을 만든 뒤 **확정 함수 하나**(`operatorFinalCopy(reminderPj, ctx)`)를 먼저 돌려 그 결과의 `msgType` 으로 저장 채널 · 제목(SMS = 빈 글) · 예상 비용을 정한다(4594 의 따로 재는 줄은 지운다 · 같은 판정 두 벌 0).
- 주소(Codex 구현 1R #2 같은 부류): 자동마케팅 발송도 주소를 줄인다(실패 = 원문) → SMS 를 고르려면 두 갈래 모두 90 안이어야 한다 = `shortenedLengthBounds().max` 로 잰다.
- 승인 금액(Codex 구현 1R #1 수용): 확정 함수가 SMS 안을 LMS 로 올리면 회차 예상 비용(저장 · 상한 판정 · 담당자 알림)을 LMS 단가로 다시 센다(추천 유형 `channel.recommended` 는 그대로 = 다른 안의 판정 · 지문 기준). 목록 응답은 안마다 `finalCosts`(그 안이 나가는 유형의 단가 × 대상 수 · 서버 계산)를 싣고 승인 카드는 고른 안의 값과 유형(「발송비 · LMS」)을 그린다(지난 제안 = 저장 금액). 미리보기 창(첫 주 · 다음 주 승인)은 `limits.unitCostByType` 로 고른 안의 유형 단가를 쓴다. 단가 읽기 = 회차 예상 비용과 같은 칸(부가세 기준 칸 없이) = 저장 금액 · 알림과 같은 기준(발송 직전 기록과의 부가세 기준 차이 = §8).
- 지문(`copyFingerprint`)에 유형이 들어 있어 이미 받은 승인 · 검사 기록과 지문이 달라지는 제안 = 「다시 검사 · 승인」(지금은 그 글이 통신사에서 전량 실패하는 제안뿐).

### L8 예약 캠페인 문안 수정(`campaigns.ts` PUT `/:id/message` · 절대 보호 파일)
- queued 갈래 · 큐 0 갈래(4105 · 4156): SMS 이면 `smsMinBytes({ template: 새 글, isAd: adText(4192 와 같은 판정), opt080, sanitize: false })`(직접발송 조립은 글자 정리를 하지 않는다 · W3 과 같은 하한 규칙 = 변수 있으면 고정 글자만) → 넘으면 400 `SMS_TOO_LONG`. 080 은 광고일 때만 읽는다(4193 과 같은 함수 · 판정을 위해 4166 앞으로 당긴다).
- 큐 갈래(4165 ~ 4279): 바깥 고리(테이블 · 배치)에서 만드는 `finalMessage` 를 **먼저 전부** 만들어 SMS 가 하나라도 넘으면 400(UPDATE 0 · 진행률 키 0) · 아니면 만든 값으로 옛 UPDATE 그대로(같은 CASE 문장 · 같은 순서).
- 영향표: 이 핸들러 하나 · 응답 꼴(success · message · updatedCount) 그대로 · 화면 `ScheduledCampaignModal.tsx:570` 은 `data.error` 를 그대로 띄움(새 화면 코드 0).

### M1 ~ M5(R73)
- 서버 = 고정 상한 + 1 로 읽고 넘으면 상한까지 자르고 `truncated: true`(C142 대행 내역 · 정산 확인서와 같은 꼴) · 화면 = 그 목록 머리에 회색 한 줄 「최근 N건만 보여요」(M2 = 「(N건 · 최근 것만)」 · M4 = 요약 수 사용 · 서버 무수정).
- SQL 변화 = LIMIT 숫자만(문장 꼴 · 조건 · 정렬 무변) → 실 PG 시험 대신 소스 계약(K10)으로 본다(이유: 새 칸 · 새 표 · 새 조인 0).

## §3 뿌리

| 뿌리 | 이번에 넓힌 것 |
|---|---|
| R68 나갈 수 있는가(길이 축) | C142 = 대행만 → 문자 적재 CT 셋(E1 · E2 · E3) + 큐를 고치는 유일한 길(L8) + 글이 생기는 자리(W1 · W3 · W4 · E4) · 판정 CT 한 줄(`smsRowOverLimit`) |
| R47 효과 자리 | 큐에 들어가는 자리가 마지막 문(E1 · E2 · E3) · 원시 'S' 적재는 고정 글 계약(E4) |
| R73 고정 상한 목록 | 한줄로 관리자 · 회사 관리 통계 다섯 자리 |
| R56 안내 = 실제 | W1 「잘려서 수신」 = 거짓 약속 걷음 |

## §4 계약 시험(뿌리마다 기계 추출 · 변이로 빨간불)

- 단위 `c143-sms-length.test.ts`
  - K1 원시 적재 전수: 백엔드 소스(시험 제외)에서 `INSERT INTO ${…} (` 문장 중 칸 목록에 `msg_type` 이 있는 것을 뽑아 = {sms-queue 의 buildSmsQueueInsert · insertTestSmsQueue} + 'S' 고정 넷(admin 임시 비밀번호 · manage-users 임시 비밀번호 · account-action · mfa) 과 같아야 함(새 원시 적재 = 빨간불 · 들이려면 K5 에 글 계약을 더함).
  - K2 `bulkInsertSmsQueue`(가짜 실행기): S 90 = 실림 · S 91 = 안 실림 · L 2,000 = 실림 · 섞인 배치 = 넘는 줄만 빠지고 남은 줄의 순서 · 값 = 옛 배열 · 반환 = 실린 수 · tx 갈래도 같음 · 넘는 줄이 전부 = INSERT 0 · 반환 0 · 경보 줄에 본문 · 번호 없음.
  - K3 `loadQueueUnit`: S 91 한 줄 = rejected · record 호출 0.
  - K4 `insertTestSmsQueue`: S 91 = `SmsTooLongError`(고객 글) · INSERT 0 · LMS 91 = INSERT.
  - K5 시스템 단문 넷 = 실제 함수가 만드는 글(가장 긴 값) ≤ 90 · REASON_MESSAGE 전부.
  - K6 여정: 실행기 렌더 고리에 `sms_too_long` 이 비용 판정들보다 앞 · `activateJourney` · `assertStepCopySendable` 이 `journeySmsFixedPartIssue` 를 부름 · 함수 값 범위(변수 · 추천 자리 = 빈 글 · Liquid = null · 89 · 90 · 91 경계).
  - K7 자동마케팅: `operatorFinalCopyAt` 본문 66 + 광고 = LMS · 본문 60 = SMS · 리마인드가 같은 함수.
  - K8 예약 문안 수정: 핸들러 소스에서 SMS 판정이 첫 `UPDATE ${table}` 보다 앞 · queued · 큐 0 갈래 고정 글 판정.
  - K9 길이 초과 창: 「잘려서 수신」 · 「(잘림)」 · 「잘림 발송」 글자 0 · `isAdBlocked` 식 그대로.
  - K10 R73: 다섯 자리 서버 = `LIMIT 상한 + 1` + `truncated`(M4 = 화면이 요약 수) · 화면 = 안내 줄.
- 실 PG `c143-journey-sms-length.pg.test.ts`(여정 묶음 발송 시험의 틀을 원본 복사): 고정 글 >90 칸 = 켜기 막힘 · 켜진 칸 고치기 409 · 변수 값으로 넘는 고객만 `sms_too_long`(비용 0 · 전진 · 적재 0) · 같은 묶음의 90 이하 고객 = 발송.
- 옛 시험 = 바뀐 문장 · 단추 글자를 고정한 것이 있으면 새 계약으로 옮김(목록 = 구현 기록).

## §5 직원 시트
- 쓰지 않음(직원 접수 건이 아니라 C142 범위 밖 기록에서 시작 · Harold 1118 「디버깅으로 올라온 건 아닌데 뭔 실측」).

## §6 영향표(전 소비처)

| 바꾸는 것 | 소비처 | 영향 |
|---|---|---|
| `bulkInsertSmsQueue` 거르기 | AI 캠페인 · 직접 동기 · 직접 워커(processor) · 자동발송 · 안내 문자(sms-notice · 전부 L) · 운영 경보(internal-alert · L) | 넘는 SMS 줄만 · 환불 = 기존 미적재 계약 · 안내 · 경보 = L 이라 0 |
| `loadQueueUnit` 거르기 | 여정(문자 · 알림톡 = 알림톡 갈래 무변) | W2 뒤 평소 0 |
| `insertTestSmsQueue` 던짐(방어) | 테스트 발송 여섯 길 | 쓰는 자리가 먼저 막아 평소 0 · 계약 K4 가 부르는 자리 전수 |
| 직접 테스트 발송 판정(`campaigns.ts` test-send) | 직접발송 · 직접타겟 · AI 화면의 테스트 단추 | SMS 넘는 글만 차감 앞 400 · 그 밖 응답 · 차감 · 환불 그대로 |
| 스팸 검사 직접 판정(`spam-filter.ts`) | 스팸 검사 단추 · 체험 검사 | SMS 넘는 글만 검사 행 · 체험 · 차감 앞 400(글자 반려와 같은 꼴) |
| 스팸 검사 큐 등록 판정 | AI 캠페인 · 자동마케팅 회차 검사 · 여정 사전 점검 · 직접발송 점검 | SMS 넘는 글만 `rejected`(고칠 글 · 글자 반려와 같은 갈래) |
| 워커 종결 판정 | 직접발송 워커 길 전부(commit · DM · 대행 · 나눠 보내기 · 자동마케팅 · 플래너 · 상담) | both 에서 문자 0 · 브랜드 > 0 = 실패 → 완료 · 예약 + 채널 합계 0 = 예약 → 실패(전량 환불 · 큐 0 인 것만) · 그 밖 = 같은 값 |
| 처리기 `smsTooLong` | 워커 종결 기록 `exclusions` | 칸 하나 덧붙임(읽는 화면 0 · 운영 진단용) |
| `REASON_MESSAGE.spam_report` | 계정 제한 · 해지(`company-terminate.ts:109`) | 문구만 |
| LmsConvertModal 문장 | 직접발송 · 직접타겟발송(같은 창) | 문장 · 단추 이름만 |
| 여정 켜기 · 칸 고치기 판정 | 여정 화면 · 한 줄 여정 · 채우기 길(applyStepPatchInLock 안 assertStepCopySendable) | SMS 칸 고정 글 >90 만 |
| `operatorFinalCopyAt` 유형 | 승인 창 · 회차 검사 · 발송 · 리마인드 | 본문 + 광고 >90 인 SMS 만 LMS |
| PUT `/:id/message` | 예약 수정 창 | SMS 넘는 글만 400 |
| R73 다섯 | 각 화면 하나 | 응답에 `truncated` 칸 덧붙임(옛 칸 그대로) |

## §7 배포 · 실측

- DDL 0 · ENV 0 · 배포 = 서버 pull → 백엔드 build:safe → 적재 0건 한 줄 → 재시작 → 확인 → 프론트 build:safe(원장 C143-H1).
- (걷음 1118 · 접수 건 아님) 배포 뒤 실측 = 없음. 옛 줄: 서버 로그 `grep -c "SMS_TOO_LONG"`(pm2 로그 · 건수 · 회사) = 넘는 줄이 실제로 걸렸는가 · 0 이어도 정상(평소 앞 판정이 막음).
- 알림톡 단문 대체 = 이 카드 밖 추가 과제(§8 · 원장 항목 없음): 알림톡 단문 대체 S · A 가 90 을 넘을 때 게이트웨이 결과(Harold 님께 라인그룹 확인 뒤 그 표만 · `k_next_type IN ('S','A')` 행의 결과 코드 분포) → 실패면 같은 판정 CT 를 알림톡 대체 저장 · 적재에 거는 카드.

## §8 범위 밖 기록(착수 0)
- 자동발송 저장 판정(신규 등록 410 폐기 · 남은 캠페인은 E1 + 화면 LMS 자동 전환).
- 슈퍼관리자 통계 상세의 안 그리는 테스트 목록(`admin.ts:3383` · MySQL 조회 낭비).
- 나인 06-11 같은 90바이트 문안 두 번 발송 중 하나 전량 실패(길이 아님 · 원인 미확인).
- AI 캠페인 응답에 「넘어서 안 보낸 N명」 알림(절대 보호 파일 · 지금은 환불 + 발송결과 수).
- 자동마케팅 단가의 부가세 기준 갈림(구현 중 실 PG 로 확인 · 1118): 회차 예상 비용 · 미리보기는 회사 정보(companyInfo)에 `unit_price_basis` 를 싣지 않고 `getCompanyCosts` 를 불러 부가세 별도 회사도 부가세 포함으로 센다(단가 50) · 발송 직전 기록 · 리마인드 비용은 그 칸을 읽는다(55). 유형 축과 무관한 기존 차이 · 착수 0.
- 예약 문안 수정 queued 갈래 저장 문장 42P08(`campaigns.ts` 옛 F24 UPDATE · `message_subject = $2` 와 `$2::text` 가 같은 자리표 · 실 PG 15.15 에서 실패 확인 1118) · 이 카드의 길이 판정은 그 문장 앞에서 막아 시험은 400 만 본다.

## §9 Codex 설계 기록

- 1R needs-attention 5 = #1 high(both 에서 문자가 모두 빠지면 워커가 실패로 마감 · 수용 = 종결 판정 채널 합계) · #2 high(리마인드 저장 유형 · 비용 ↔ 확정 유형 어긋남 · 수용 = 확정 함수 먼저) · #3 medium(변수 뺀 글 + 광고 꼬리 = 하한 아님 · 수용 = 변수 있으면 고정 글자만) · #4 medium(테스트 · 검사 catch 가 길이 오류를 0명 발송 · 시간 초과로 그림 · 수용 = 차감 · 검사 행 앞 쓰는 자리 셋 + CT 는 방어 + 부르는 자리 계약) · #5 medium(뺀 받는 분별 기록 · 일부 수용 = 건수 · 사유를 기존 제외 기록에 · 받는 분별은 근거 네 줄로 불수용 · E1 절).
- 2R needs-attention 2 = #1 medium(예약 + 전량 제외 = 예약으로 마감 · 수용 = 고정 회신번호 선례 갈래에 길이 초과를 더함) · #2 medium(등록 때 잰 글 ≠ 실행 글 · 표본 다시 조회 · 수용 = 저장 표본 없으면 빈 표본) · 둘 다 1R 같은 뿌리(뺀 사실 · 잰 글이 뒤까지 이어지지 않음)의 남은 자리.
- 3R needs-attention 1 = medium(길이 초과 집계가 재시작에서 0 → 예약으로 마감 · 2R #1 과 같은 부류 두 번째 → 개별 보완 대신 구조 = 종결 판정을 원인 무관 「채널 합계 0 = 실패」로 · 집계 칸은 진단만 · 저장 · 복원).
- 4R approve.
- 같은 뿌리 판정: 1R 다섯 모두 「E1 이 줄을 조용히 빼면 그 뒤 쓰는 쪽(종결 상태 · 결과 기록 · 테스트 응답)이 그 사실을 모른다」 → 구조 처방 = 쓰는 자리에서 먼저 막고(W · 테스트 셋) · E1 은 마지막 문으로 남기되 뺀 사실을 부르는 쪽에 알린다(onSmsTooLong · 종결 판정).

## §10 구현 기록
- 구현 = 설계 그대로(E1 ~ E4 · W1 ~ W4 · L8 · M1 ~ M5) · 새 CT `utils/sms-length.ts` · 판정 한 줄 `message-byte.ts` `smsRowOverLimit` · 오류 `SmsTooLongError`(순환 import 를 피해 message-byte 에 정의 · sms-length 가 다시 내보냄).
- 구현 Codex 1R needs-attention 3 = #1 high(LMS 로 올린 SMS 안의 승인 금액이 SMS 단가 · 수용 = W4 승인 금액) · #2 high(여정 렌더 판정 · 켜기 하한이 줄이기 전 원문 주소를 세어 줄이면 들어가는 글을 실패 · 수용 = W2 · W3 주소 갈래 + 자동마케팅은 긴 쪽) · #3 medium(같은 검사 이어 보기가 길이 판정보다 먼저 · 수용 = 검사 키 함수 하나 + AI 한줄로 길 · E3).
  - 같은 뿌리 판정: #2 · #3 = 「잰 글 ≠ 나갈 글」(설계 2R #2 와 같은 부류 · 줄이기 · 해시 정규화가 글을 바꾼다) → 각 자리를 따로 덧대지 않고 글이 바뀌는 함수(줄이기 경계 · 검사 키) 한 곳에서 닫음. #1 = 유형이 바뀌는 자리(확정 함수)의 결과를 금액이 따르지 않음 = 리마인드(설계 1R #2)와 같은 부류의 일반 회차 · 목록 · 미리보기 자리.
- 구현 Codex 2R approve(1R 세 건 고친 줄 + 직접 호출부) · 3R approve(2R 뒤 옮긴 옛 계약 기대값 두 줄) · 4R approve(화면 줄바꿈 · 아래).
- 화면(개발 서버에 실제 부품 + 가짜 서버 답 · 임시 틀은 확인 뒤 지움): 자동마케팅 승인 카드 = 안 B(LMS 로 올린 안) 「발송비 · LMS ₩50,000」 · 안 A 「발송비 · SMS ₩20,000」 · 직접발송 길이 초과 창 광고(SMS 발송 불가 · LMS 전환) · 비광고(「SMS로 보내기(넘는 분 제외)」). 폭 320 에서 단추 글자가 괄호 안에서 · 안내 문장이 낱말 가운데서 끊김(Harold 1118 「줄바꿈 거지같이 보이잖아」) → 창 전체 낱말 단위 줄바꿈(break-keep) · 좁은 폭 양옆 16px · 640px 아래 단추 위아래 = 폭 320 · 360 · 414 · 600 · 640 · 768 · 1280 · 1920 단추 한 줄(높이 52 · 48) · 가로 넘침 0. AI 한줄로 검사 칩 too_long 은 소스 계약만(화면 그림 미검증).
- 검증: backend tsc 0 · frontend tsc 0 · 새 단위 c143-sms-length 28건 · 새 실 PG 3파일 13건(여정 7 = 넘는 고객만 실패 · 주소 두 갈래 · 줄인 뒤 넘는 고객 · 월 예산 한 통 몫에서 넘는 고객 몫을 셈하지 않음 · 켜기 하한 셋 / 예약 수정 3 / 자동마케팅 금액 3) · 옛 계약 기대값 이전 여섯(c109-gate-contract-1106 반려 이름 · direct-send-processor-tx-1110 적재 CT 인자 · journey-sms-load-failure-0926 거절 갈래 수 · sample-customer-scope 와 mall-consent-read-switch-1002 = 실행 워커 표본 다시 조회 삭제 · staff-tickets-1008 = 목록 응답 finalCosts) · 변이 29곳 전부 빨간불(렌더 판정 끔은 처음 초록 = 줄인 뒤 판정이 같은 결말 → 렌더 판정의 고유 몫인 예산 셈 사례로 빨간불) · 단위 전체 829파일 13,441건 · 실 PG 전체 96파일 865건(1118).
- 미검증: 운영 실제 발송(통신사 결과) · 알림톡 단문 대체(§8 추가 과제) · 실제 화면(로그인한 고객사 계정).
- 커밋 1f59f662(1118 · 47파일 · 공유 문서 셋은 이 세션 줄만 = scratch/c143/docs.patch) · push 뒤 배포 = Harold(원장 C143-H1) · 배포 뒤 실측 · 직원 시트 없음(§5 · 접수 건 아님).
