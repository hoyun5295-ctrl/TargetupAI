# C175 알림톡 오류접수 넷 설계서(대체 통계 · 프로필 휴면 차단 · 관리 칸 겹침 · 템플릿 정렬)

> 범위 = 그룹웨어 접수 넷(아래 §0) + 흐름 표에서 찾은 같은 모양(§2 의 ★). 흐름 표 = Harold 「확정, 설계서로」(2026-12-03).
> 원칙 = `status/DEBUG-PRINCIPLES.md`(결함마다 세 칸) · `status/DEFECT-PLAYBOOK.md` 3단계 · `docs/ROOT-LEDGER.md`.
> 서버 지금 = 배포 머리 ef50a1f7 = 로컬 HEAD. 결함 자리 파일 `git log ef50a1f7..HEAD` 0줄 · 미커밋 = `utils/billing-types.ts` · `utils/send-usage-aggregation.ts`(여미지 F 세션 R118 · 에이전트 유형 접기 줄 · 이 설계가 고치는 줄과 다름) → 접수 화면 = 지금 소스. 「배포 뒤」 = 이 설계 구현.
> 상태 = 설계 5판 · Codex 설계 5R approve(gpt-6.2-sol · high · 하위 0 로그 대조 · 1R 다섯 = 수용 셋 · 불수용 둘(§2 정상 판정) · 2R ~ 4R 같은 부류 여섯 = 채널 칸 쓰기를 본 쓰기에서 떼어 낼 때마다 일부만 쓴 상태가 생김 → 같은 문장으로 쓰고 칸 준비는 입구에서 한 번 판정 · 덧댄 장치 모두 없앰) · Harold 승인 전.

## 0. 축 대조표

| 접수 | 요지 | 축 | 이 축이 없으면 닫히나 |
|---|---|---|---|
| ① cmx76d9ew3c5djnscp0i0f65q(P1) | 고객사 통계 · 슈퍼관리자 · 거래내역서를 같은 꼴로: 알림톡 발송 = 시도 총건 · 성공 · 실패 / 대체 발송(알림톡 실패) = 대체 시도 총건 · 대체 성공 · 대체 실패 · 있는 그대로 | A 대체 셈 | 아니오 |
| ② cmx49s0jr3560jnschzlbrvi0(재오픈) | 발신프로필 차단 · 휴면이 반영 안 됨 | B 발신프로필 외부 상태 | 아니오 |
| ③ cmx3y6v06346hjnsc25mdk3c9(재오픈) | 관리 칸에서 날짜 · 반려사유 · 휴면 해제 단추가 겹침 | C 고정 칸 배경 | 아니오 |
| ④ cmx6w04z33bodjnscar8fj0us | 템플릿을 등록 순으로 | D 목록 정렬 열쇠 | 아니오 |

빠진 축 0.

### 0-1 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0 증명

| 바뀌는 자리 | 그 회사가 지나가나 | 근거 |
|---|---|---|
| A 대체 판정(`fallbackOf`) · 시도 셈 · 줄 이름 · 대체 거르기 | 알림톡 · 브랜드(K · F) 행에 LMS · SMS 대역 실패 코드(30000 ~ 49999)가 있을 때만 | 그 코드는 비토 게이트웨이 한줄로 에이전트(mapped 정책 · 11-06 ~)가 대체 문자 실패를 부모 행에 적을 때만 생긴다. 문자만 보내는 회사 = K · F 행 0 → 판정 · 숫자 그대로 |
| A 청구 집계(덧줄) | 위 행이 있을 때만 · 금액 0 원 변화 | 덧줄 = 성공 0 · 유형마다 성공 수 그대로(§3-A2 증명) · 발송 · 적재 · 차감 · 환불 코드 무변경(선불 조각 글자 고정 = 계약 시험) |
| A 테스트 줄(거래내역서 테스트 발송 항목) | 테스트 발송에서 알림톡 · 브랜드가 문자 대체에 실패한 행만 | 대체 성공(7830 · 7831)이 지금 TEST_SMS · TEST_LMS 성공으로 가는 것과 같은 판정으로 대체 실패도 그 유형 실패로 간다(§3-A2 5) · 테스트 비용 · 금액 = 성공만 → 그대로 |
| B 발신프로필 상태 | 알림톡 발신프로필이 있는 회사만 | 화면 칩 · 칸 하나 더 저장 · 휴면 해제 뒤 휴면 칸 N. 발송 판정 `blocksSend` 1단계 = 전부 false(C170 그대로) → 보내는 양 같음 |
| B DDL | 값 없는 칸 하나 | 기본값 없음 · NULL = 표 다시 쓰기 0 · 옛 코드는 그 칸을 안 읽음(`SELECT p.*` 응답에 칸 하나 더 실릴 뿐) |
| C 고정 칸 색 | 그림만 | 글자 · 단추 · 누름 그대로 |
| D 목록 정렬 | 알림톡 템플릿 목록 · 엑셀 순서만 | 내용 · 개수 같음 |

## 1. 흐름 표(이음매 · 쓰는 쪽 / 읽는 쪽 · 값 범위 · 그리는 화면)

### 1-A 알림톡 · 브랜드 대체 셈

| 단계 | 쓰는 쪽 | 읽는 쪽 | 값 범위 | 그리는 화면 |
|---|---|---|---|---|
| 원천(게이트웨이) | 대체 성공 = 부모(K · F) 행 결과 7830(SMS) · 7831(LMS)(`bito-gateway engine/report.go:1344 parentFallbackReport` · `:1368 fallbackSuccessCode`) · 대체 실패 = 부모 행에 자식(문자) 실패 코드(`report.go:1236 handleFallbackSendFailure`) → 한줄로 에이전트 = 대역 코드 LMS 30000+n · SMS 40000+n(`customer_failure_code.go` · `migrations/100_customer_failure_code.sql`) · 접수 거절 94xx = 대역 없음(`validator.go:86`) · 옛 QTmsg 라인 = 자식 L · S 행 + `k_oriseq` | | 1800 · 7830 · 7831 · 2xxxx(카카오 실패 · 대체 안 함) · 3xxxx · 4xxxx(대체 실패) · 5xxxx(공통 실패 · 어느 단계인지 모름) · 94xx · 옛 코드(9999 이하) · 대기 100 · 104 | |
| 대체 판정 한 곳 | `utils/sms-result-map.ts:336 fallbackOf` | 아래 다섯 | K · F + 7830 · 7831 → S · L · S · L 행 + k_oriseq → 그 유형 · **3xxxx · 4xxxx = 모름(null)** | |
| 시도 셈 | `sms-result-map.ts:506 tallyKakaoFallback`(한 행 대체 = 카카오 실패 + 대체 **성공** 고정) | `stats-aggregation.ts:394 · :407` ← `admin.ts:3615`(캠페인 관리) · `admin.ts:6683`(캠페인 엑셀) · `results.ts:357`(발송결과 목록) · `results.ts:501`(CSV) | 예시 캠페인 84cc9e51(SMSQ_SEND_15 · 11-17): 1800 × 1196 · 7831 × 34 · 32008 × 43 · 33006 × 13 · 39002 × 12 · 33000 × 2 · 9404 × 1 | `AllCampaignsTab.tsx:92-143` · `ResultsModal.tsx:552-840`(`utils/kakao-split.ts`) = 지금 1301 · 1196 · 105 / 대체 LMS 34 · 34 · 0 |
| 줄 하나 | `getSendTypeLabel` :409 · `deliveredViewOf` :435 · `SUBSTITUTE_ROW_SQL` :360 · `admin.ts:3790 isFallback` | 발송결과 상세 · 엑셀 유형 칸(`results.ts` · `campaign-sms-export.ts:68`) · 메시지 내용 창 · 「대체발송」 거르기(`results.ts:802 · 893 · 1018`) | 대역 실패 줄 = 지금 「알림톡」 · 거르기에서 빠짐 | |
| 청구 식 | `sms-result-map.ts:353 FALLBACK_BILLING_CODE_WHEN_SQL` → `send-usage-aggregation.ts:76 billingMsgTypeSql`(행 하나 = 유형 하나 · 한 행 대체 = KS · KL **만**) | `smsAggByRunDateType :309` · `smsAggByDateType :366` · `testSmsAggByUserDateType :344` ← `aggregateBillingSendIds :439`(웹 셋 = `buildCompanyUsageByDay :824` · `buildBillingUsageRows :1898` · `billing.ts:3114` 매장 상세) · 테스트 `:840` · `:1918` · `manage-stats.ts:160`(테스트 비용) | 지금 11-17: 카카오 1267 · 1196 · 71 / LMS(대체) 34 · 34 · 0 | 고객사 「발송통계」(`manage-stats.ts:73` → `StatsTab`) · 통계 엑셀(`manage-stats.ts:413`) · 거래내역서(`billing-issue.ts:471` → `billing_items` 저장 → `billing-pdf.ts:508` 2쪽 · 정산 일자별 상세) · 일일 메일(`daily-insight-mailer.ts:90`) |
| 돈 | 단가 × 청구 수량(`billing-types.ts:210 billableQuantity` = 성공 − 무료) · 무료 배분 · 수량 조정(`billing-qty-adjust.ts:201`) · 두 축 대조(`diffBillingRowsVsDayData` = 성공만) · 매장 상세(성공만) | | 전송 · 실패 칸 = 표시 · 저장만(`billing-issue.ts:924 · 948` · `billing-pdf.ts:508-512`) | |
| 선불 정산 | `sms-queue.ts:641-643` · `campaigns.ts:1650-1652`(`KAKAO_DELIVERED_SQL` · `KAKAO_INROW_FALLBACK_*` = 성공 코드만) | 차감 · 환불 | 대역 실패 = 성공 아님 = 환불(지금) | |
| 에이전트 축 | 외부 엔진 `RSRM_SalesStts` MsgType K · KS · KL(`pay-stats.ts`) | 고객사 「발송통계」 에이전트 탭 · 거래내역서 에이전트 줄 | K 가 대체분을 빼고 세는지 = **미검증**(§5 M-2) | |
| 슈퍼관리자 「발송 통계」 | `admin.ts:3195` `getCampaignResultCounts` = 캠페인 단위 받은 사람 수 | | 유형 칸 없음 | 기간 · 회사 줄 |

### 1-B 발신프로필 외부 상태

| 단계 | 쓰는 쪽 | 읽는 쪽 | 값 범위 | 그리는 화면 |
|---|---|---|---|---|
| 원천(IMC `GET /kakao-management/api/v1/sender/{senderKey}`) | `status` A · S · D(명세 enum) · `block` · `dormant`(참 거짓) · `profileStatus` 채널 상태 A(활성) · C(비활성) · B(차단) · E(삭제 중) · D(삭제) | | 1203 금강 실측 = 10:22 D(삭제) · 응답에 profileStatus 있음 | |
| 쓰기 다섯 | `routes/alimtalk.ts:277`(새 등록 · `status = r.data.status \|\| 'NORMAL'` · 휴면 · 차단 안 씀) · `:573`(IMC 가져오기 · 인라인 파싱) · `routes/gateway-templates.ts:608`(게이트웨이 가져오기 · 인라인 파싱) · `utils/alimtalk-jobs.ts:770`(매시 · 인라인 파싱 · D → `kakao-sender-profile-admin.ts:64` status `DELETED` · is_active false) · `routes/alimtalk.ts:1069`(휴면 해제 = status `NORMAL` · **dormant_yn 그대로**) | | 저장 status = A · S · D · NORMAL · DELETED · PENDING(칸 기본) · block_yn · dormant_yn = Y · N · 채널 상태 = 칸 없음 | |
| 읽기 넷 | | 매시 동기화 대상 고르기 `alimtalk-jobs.ts:716`(`NOT IN ('DELETED')` 글자 · 상수 `SENDER_PROFILE_DISABLED_STATUS` 와 같은 값을 따로 씀) · 고객사 `AlimtalkManagementSection.tsx:213 senderStatusBadge`(D · DELETED → 삭제 · 차단 · 휴면 · 그 밖 정상 = S 중지도 정상) · 슈퍼 `AlimtalkSendersSection.tsx:61-66 · 501-504`(저장 글자 그대로 · 칩 열쇠 NORMAL · DORMANT · BLOCKED · DELETED) · `:534` 휴면해제 단추 = `status === 'DORMANT'`(저장에 없는 값) · `:631` 상세 「상태」 글자 · 템플릿 CT `kakao-template-state.ts:147`(`'D'` 만) ← `:168 withTemplateStateViews` | | 고객사 「카카오 & RCS」 발신프로필 표 상태 칸 · 슈퍼 「템플릿 관리」 발신프로필 표 상태 · 단추 · 템플릿 표 상태 칩 |

### 1-C 관리 칸(줄 오른쪽 고정)

| 단계 | 자리 | 값 범위 | 그리는 화면 |
|---|---|---|---|
| 줄 hover | `utils/console-ui.ts:140 CUI_TR` `hover:bg-indigo-50/50` | | |
| 고정 칸 | `console-ui.ts:142 CUI_TD_STICKY` `sticky right-0 z-10 bg-white group-hover:bg-indigo-50/50`(반투명) · 머리 `:139` 불투명 | 줄 hover / 안 hover × 표 가로 넘침 있음 / 없음 | `AlimtalkManagementSection.tsx:1152` · `BrandTemplateManagementSection.tsx:388` · `KakaoRcsPage.tsx:410`(RCS 템플릿) · 다른 sticky = `TargetSendModal.tsx:1017`(div · 한 칸짜리 줄 · 밑으로 지나가는 칸 없음) |

### 1-D 알림톡 템플릿 목록 순서

| 단계 | 쓰는 쪽 | 읽는 쪽 | 값 범위 | 그리는 화면 |
|---|---|---|---|---|
| `kakao_templates.updated_at` | 배경 = `kakao-template-sync.ts:369`(30분 · 활성 · 휴면 · 차단 · 검수 · 반려 바뀜) · `alimtalk-jobs.ts:320-360`(5분 · 검수 중) · 사람 = `kakao-template-state.ts:217`(휴면 해제) · `routes/alimtalk.ts` 수정 · 삭제 | `routes/alimtalk.ts:1205` 목록 · `:1233` 엑셀 `ORDER BY t.updated_at DESC NULLS LAST, t.created_at DESC` | 12-02 13:28 C170 첫 동기화 = 아난티 템플릿 전부 같은 시각 | 「카카오 & RCS」 알림톡 템플릿 순서 · 업데이트 칸(`:1149`) |
| 같은 표 다른 목록 | | `admin.ts:6429` · `companies.ts:2602` = `created_at DESC` | | 슈퍼 템플릿 관리 · 고르는 창 |
| 브랜드 · RCS | 브랜드 updated_at = 사람 수정(`alimtalk.ts:2384`) · 삭제(`:2418`)만 | 브랜드 `alimtalk.ts:2168 · 2188` = updated_at · RCS = created_at | | 브랜드 템플릿 · RCS 템플릿 |

## 2. 결함 장부

| # | 결함 | 사슬(파일:행) | 고객이 겪는 일 | 뿌리 |
|---|---|---|---|---|
| A1 | 대체 판정이 셋째 모양(부모 행 + 문자 대역 실패 코드)을 모름 | `sms-result-map.ts:336` → 시도 셈 · 줄 이름 · 받은 모양 · 대체 거르기 · 청구 식 | 대체 실패 70건이 「알림톡 실패」로만 셈 · 대체 LMS = 34 · 34 · 0 · 줄 유형 「알림톡」 · 「대체발송」 거르기에서 빠짐 | R1 |
| A2 | 청구 셈이 한 행 대체를 부모 시도에서 뺌 | `send-usage-aggregation.ts:76`(행 하나 = 유형 하나) → 일자축 · 상세축 | 같은 발송이 캠페인 관리 · 발송결과 = 1301 · 105, 거래내역서 · 고객사 발송통계 · 엑셀 = 1267 · 71 | R1 |
| A3 ★ | 휴대폰 카드 대체 줄에 실패 숫자가 없음 | `ResultsModal.tsx:840`(전송 · 성공만) | 좁은 화면에서 대체 실패를 못 봄 | R1(같은 셈 다른 그림) |
| B1 | 템플릿 판정이 발신프로필 삭제를 `'D'` 로만 봄 · 저장은 `DELETED` | `kakao-template-state.ts:147` ↔ `kakao-sender-profile-admin.ts:23` | 삭제된 프로필 템플릿에 「프로필 삭제」 칩이 영영 안 뜸 | R118 |
| B2 | 채널 상태(profileStatus)를 담을 칸 · 쓰기 없음 | 쓰기 다섯 · DDL 없음 | 채널 차단 · 비활성 · 삭제 중을 모름(「정상」) | R117 |
| B3 | 프로필 status S(중지) 판정 없음 | `AlimtalkManagementSection.tsx:213` · `kakao-template-state.ts:144-153` | 중지 프로필이 「정상」 | R118 |
| B4 | IMC 응답 파싱이 쓰기 넷에 따로 · 기본값 `NORMAL` · 동기화 대상 고르기가 삭제 글자를 상수 밖에서 씀 | `alimtalk.ts:277 · 573` · `gateway-templates.ts:608` · `alimtalk-jobs.ts:770` · `:716` | 쓰는 길마다 저장 글자가 다름 · 삭제 글자를 바꾸면 동기화가 삭제 프로필을 다시 돎 | R1 |
| B5 ★ | 슈퍼 발신프로필 표가 저장 글자를 그대로 쓰고 휴면해제 단추 조건이 저장에 없는 값 | `AlimtalkSendersSection.tsx:501-504 · 534 · 631` | 상태 칸에 「A」 · 휴면 프로필에 휴면해제 단추가 안 뜸 | R118 |
| B6 ★ | 발신프로필 휴면 해제 성공 = status `NORMAL` 만 쓰고 휴면 칸 그대로 | `alimtalk.ts:1069` | 해제 뒤 다음 매시 동기화까지 「휴면」 · status 글자가 바뀜 | R1 |
| C1 | 고정 관리 칸 hover 배경이 반투명 | `console-ui.ts:142` | hover 한 줄에서 밑으로 지나가는 날짜가 단추 뒤로 비침 | 새 R119 |
| D1 | 알림톡 목록 · 엑셀 정렬 열쇠 = 배경 일꾼도 쓰는 updated_at | `alimtalk.ts:1205 · 1233` ← `kakao-template-sync.ts:369` | 동기화가 돌 때마다 순서가 바뀜 · 등록 순 아님 | 새 R120 |

정상 판정(근거):
- 선불 차감 · 환불 = 성공 코드만 보는 조각(`sms-queue.ts:641-643`) · 대역 실패는 지금도 환불 → 무변경.
- 슈퍼관리자 「발송 통계」 = 캠페인 단위 받은 사람 수(유형 칸 없음 · `admin.ts:3195`) → 이번 모양과 만나지 않음.
- 테스트 탭 · 테스트 비용 = 성공만 → 금액 그대로. 테스트 줄 유형별 전송 · 실패는 바뀐다(§3-A2 5 · 덧줄 없음).
- 수량 조정 = 새로 생기는 대체 줄(성공 0 · 시도와 실패만 있는 줄)에도 조정이 열린다. 규칙은 지금 그대로(그 유형 줄이 정산에 있으면 조정 · 단가가 둘 이상이면 거절 · `billing.ts:2104-2131`) · 옛 QTmsg 모양 회사의 대체 줄(자식 L 행 전부 실패 = 성공 0)도 지금 같은 규칙으로 열려 있다 · 조정은 슈퍼관리자가 사유와 함께 넣는 수량 → 결함 아님. 조정이 없는 금액은 불변(§3-A2).
- 슈퍼관리자 캠페인 상세 창 = 거르기가 전체 · 성공 · 실패 · 대기뿐(`SmsDetailModal.tsx:60-63`) · 「대체발송」 거르기는 고객사 발송결과(`ResultsModal.tsx:1166` → `results.ts` `SUBSTITUTE_ROW_SQL`)에만 있다 → 슈퍼 상세 API 에 대체 거르기 값이 오는 길 0. 슈퍼 상세는 줄마다 유형 「대체 LMS」 · 결과 아래 「알림톡 실패」(`admin.ts:3788-3790` = `fallbackOf`)로 보인다.
- 휴면 해제 직후 매시 동기화 경합 = 동기화가 한 프로필을 IMC 에서 읽고 바로 쓰는 사이(같은 반복 한 번 · `alimtalk-jobs.ts:737-779`)에 해제가 끼면 옛 휴면 값이 한 번 더 써질 수 있다 · 그 프로필을 동기화가 다시 돌 때(200개씩 id 순 순환) IMC 값으로 다시 쓴다(진실 = IMC) · C170 템플릿 해제와 같은 모양 → 결함으로 올리지 않음(시각 경합 이론 사례).
- 브랜드 템플릿 정렬 = updated_at 을 쓰는 자리가 사람 수정 · 삭제뿐(배경 일꾼 0) → 순서 = 사람이 마지막으로 고친 순 · 흔들림 없음.
- `TargetSendModal.tsx:1017` sticky = 한 칸짜리 줄의 div · 밑으로 지나가는 칸 없음.

닫을 수 없는 칸(지어내지 않음):
- 11-06 대역 전 옛 행 · 대역 없는 코드(9404 등) · 5xxxx 공통 실패 = 대체 시도 여부를 원천이 남기지 않음 → 「알림톡 실패」 그대로.
- 금강 프로필의 지난 휴면 이력 = 저장된 적 없음.
- 에이전트 축 K · KS · KL 의 뜻 = 미검증(§5 M-2) · 실측 뒤 같은 규칙을 쓸지 정함.

## 3. 처방(결함마다 처방 · 소유 · 뿌리 · 계약 시험 · 원칙 세 칸)

### 3-A1 A1 · A3 대체 판정 셋째 모양

- **처방**:
  1. `fallbackOf` 부모 갈래 = 7830 → S · 7831 → L · **SMS 대역(40000 ~ 49999) → S · LMS 대역(30000 ~ 39999) → L**(대체 실패) · 그 밖 null. 경계 = `HANJUL_BAND_BASE.SMS` · `.LMSMMS` 상수(같은 파일 :200).
  2. `tallyKakaoFallback` 한 행 대체 = 카카오 실패 + 대체 줄은 **그 행 결과대로**(`add(f, code, cnt)` · 7830 · 7831 = 성공 · 대역 = 실패).
  3. SQL 조각은 같은 상수에서: `FALLBACK_BILLING_CODE_WHEN_SQL` 에 대역 두 줄(부모 + SMS 대역 → KS · LMS 대역 → KL) · `SUBSTITUTE_ROW_SQL` 에 부모 + 대역. 선불 조각 `KAKAO_DELIVERED_SQL` · `KAKAO_INROW_FALLBACK_*` = 성공만 · **글자 그대로**.
  4. 줄 이름 · 받은 모양 · 관리자 isFallback = `fallbackOf` 를 부르므로 따라옴(대역 실패 줄 = 「대체 LMS」 · 결과 「LMS: …」 · 「대체발송」 거르기에 들어감).
  5. A3 = `ResultsModal.tsx:840` 휴대폰 카드 대체 줄에 실패 숫자(표 줄과 같은 넷).
- **소유** = `sms-result-map.ts:fallbackOf`(JS 판정 · SQL 조각이 같은 상수)
- **뿌리** = R1(대체 판정 한 곳이 있었으나 원천의 셋째 모양을 몰라 소비처 다섯이 같이 틀림)
- **계약 시험** `c175-kakao-fallback-1203.test.ts`: ① 표 = K · F × 1800 · 7830 · 7831 · 30000 · 32008 · 39999 · 40000 · 49999 · 20000 · 50000 · 9404 · 3006 · 100 ② 예시 분포 → 알림톡 1301 · 1196 · 105 · 대체 LMS 104 · 34 · 70 ③ SQL 조각 대역 경계 = 같은 상수에서 나온 값 · `fallbackOf` 표와 같은 판정(조각 갈래를 기계로 뽑아 표 값마다 대조) ④ 선불 조각 셋 글자 고정 ⑤ 소스 = 백엔드에서 7830 · 7831 · 대역 경계를 `fallbackOf` · 조각 밖에서 직접 비교하는 자리 0(grep). 변이 = 대역 갈래 지움 → ① ② ③ 빨간불.
- **원칙 세 칸**: ① 판정 CT 그대로 · 소비처 다섯(시도 셈 · 줄 이름 · 받은 모양 · 거르기 · 청구 식) + 화면 둘 ② 화면에서 대체 숫자를 따로 더하면 땜질(청구 · 거르기 · 줄 이름이 그대로 틀림) → 판정 한 곳 ③ grep `7830|7831|KAKAO_FALLBACK_` 백엔드 = sms-result-map · sms-queue(선불 · 성공만) · campaigns(선불 · 성공만) · 프론트 = 0.

### 3-A2 A2 청구 셈의 부모 시도

- **처방**:
  1. 청구 SQL 세 함수(`smsAggByRunDateType` · `smsAggByDateType` · `testSmsAggByUserDateType`)의 SELECT · GROUP BY 에 `parent_type` = 청구 식에서 대체 갈래만 뺀 식(그 행이 대체가 아니었다면 받았을 유형 · 브랜드 친구 판정 그대로). `billingMsgTypeSql` = 대체 갈래 + 부모 식 · `billingParentTypeSql` = 부모 식(한 식을 둘로 나눔 · GROUP BY 는 식 그대로 = MySQL 별칭 함정 주석 그대로).
  2. 순수 CT `expandInrowFallbackRows(rows)`(`send-usage-aggregation.ts`): `msg_type` ∈ {KS · KL} 이고 `parent_type` ∈ {K · F · FN}(한 행 대체) → 덧줄 하나 = 같은 일자 · 계정 · run · `msg_type = parent_type` · 전송 = 그 수 · 성공 0 · 실패 = 그 수 · 대기 0. 옛 모양(자식 S · L 행)은 부모 K 행이 따로 있어 덧줄 없음.
  3. 부르는 곳 = `aggregateBillingSendIds` 한 곳(웹 청구 셋 = 일자축 · 상세축 · 매장 상세가 모두 이 입구). 테스트 축은 이 입구를 안 지남 = 덧줄 없음.
  4. 결과(84cc9e51 · 11-17): 카카오알림톡 1301 · 1196 · 105 / LMS(대체발송) 104 · 34 · 70.
  5. 테스트 축(일자 `:840` · 상세 `:1918`)도 같은 청구 식을 쓴다 → 대역 실패 행 = KS · KL → `testBillingTypeKey` = TEST_SMS · TEST_LMS 실패. 대체 성공(7830 · 7831)이 지금 TEST_SMS · TEST_LMS 성공으로 가는 것과 같은 판정이다(테스트 축 = 지금처럼 행 하나 = 유형 하나 · 덧줄 없음). 테스트 비용(성공) · 금액 그대로 · 바뀌는 것 = 테스트 줄 유형별 전송 · 실패(예 = 브랜드 테스트 F + 32008 한 건 = TEST_BRAND 실패 1 → TEST_LMS 실패 1 · 알림톡 테스트 K + 4xxxx = TEST_LMS 실패 → TEST_SMS 실패). 청구 식을 테스트용으로 하나 더 두면 같은 판정이 두 벌(R1)이라 두지 않는다.
- **금액 불변 증명**(수량 조정이 없을 때 · 조정 규칙은 그대로 = §2 정상 판정): 덧줄 성공 0 · 원래 줄 성공 그대로 → 유형마다 성공 수 같음 → `billableQuantity` · 무료 배분 · 수량 조정 · 두 축 대조(성공) · 매장 상세(성공) 같음 → 카카오 1196 × 3.9 = ₩4,664.4 · LMS(대체) 34 × 22.7 = ₩771.8 · 11월 합계 ₩7,589 그대로. 바뀌는 것 = 카카오 · 브랜드 줄 전송 · 실패(+ 한 행 대체 수) · 대체 줄 전송 · 실패(+ 대역 실패 수 · A1 에서 옴).
- **함께 바뀌는 합계(§8 D1)**: 고객사 발송통계 요약 · 일일 메일 「어제 발송」 = 유형 합 = 시도 합(알림톡 1301 + 대체 104). 옛 QTmsg 모양 회사(자식 행)는 지금도 이 셈이다.
- **소유** = `send-usage-aggregation.ts:expandInrowFallbackRows`(덧줄) · `billingParentTypeSql`(부모 식)
- **뿌리** = R1(같은 행을 시도 셈은 두 사실로 · 청구 셈은 한 사실로 셈)
- **계약 시험** `c175-billing-attempt-axis-1203.test.ts`: ① 예시 분포 행(SQL 결과 꼴) → 일자축 · 상세축 bump → 위 숫자 · 금액 ② 성공 불변 = 무작위 행 묶음 전후 유형별 성공 · 금액 같음 ③ 소스 = `aggregateBillingSendIds` 가 덧줄 CT 를 부름 · 세 SQL 의 GROUP BY 에 부모 식(별칭 아님) · 청구 식 = 대체 갈래 + 부모 식(기계 대조) ④ 시도 셈(`tallyKakaoFallback`)과 청구 셈이 같은 행 묶음에서 카카오 · 대체 전송 · 성공 · 실패가 같음 ⑤ 테스트 축 = 브랜드 테스트 F + 7831 · F + 32008 같은 날 → 일자축 · 상세축 모두 TEST_LMS 전송 2 · 성공 1 · 실패 1 · TEST_BRAND 0 · 테스트 금액 = 성공 1 × 단가. 변이 = 덧줄 부름 지움 · 부모 식을 청구 식으로 바꿈 → ① ④ 빨간불. 새 MySQL SQL = 배포 전 서버 실행(§5 M-1).
- **원칙 세 칸**: ① CT 하나 · 소비처 = 웹 입구 하나(→ 화면 넷 · 저장 하나 · 메일 하나) ② 거래내역서 그림에서만 숫자를 더하면 땜질(통계 · 엑셀 · 메일이 그대로 틀림) → 집계 입구 ③ grep `aggregateBillingSendIds(` = 3곳(`send-usage-aggregation.ts:824 · 1898` · `billing.ts:3114`) · 청구 SQL 함수 = 3 · 다른 청구 식 소비 = `manage-stats.ts:160`(테스트 비용 · 성공만 · 무변경) · `test-summary-cost.ts`(유형 이름만).

### 3-B B1 ~ B6 발신프로필 외부 상태

- **처방**:
  1. DDL C175-DDL-1(§5) = `kakao_sender_profiles.imc_channel_status varchar(10)` NULL · **배포 앞**(옛 코드는 안 읽음).
  2. CT `utils/kakao-template-state.ts` 에 발신프로필 절(C170 템플릿 절 옆):
     - 쓰기 `imcSenderStateOf(d)` → { status: A · S · D 만(그 밖 null) · block · dormant: Y · N(없으면 N · 지금 쓰기와 같음) · channel: A · C · B · E · D 만(그 밖 null) } + `imcSenderStateSql(params, state)` = UPDATE SET 조각 한 곳(status = COALESCE · 셋 칸) + INSERT 값 한 곳. 쓰기 넷(`alimtalk.ts:277 · 573` · `gateway-templates.ts:608` · `alimtalk-jobs.ts:770`)의 status · 차단 · 휴면은 이 CT 조각 하나로 쓴다 · `\|\| 'NORMAL'` 삭제 = status 모르면 PENDING(확인 전). 채널 칸은 IMC getSender 응답을 쓰는 셋(매시 동기화 UPDATE · 단건 가져오기 INSERT · 일괄 이관 INSERT)이 상태 · 차단 · 휴면과 **같은 문장**(CT 조각 `imcSenderStateSql`)으로 쓴다 = 한 번에 저장 · 단건 가져오기 201 의 `RETURNING *` 에 그대로 실림 · 동기화의 IMC 삭제 처리(`disableSenderProfile`)는 지금처럼 그 UPDATE 뒤. 새 등록은 채널 칸을 안 씀(IMC 등록 응답 = 채널 상태 출처 아님 · 동기화가 채움).
     - 동기화 대상 고르기(`alimtalk-jobs.ts:716`) = `SENDER_PROFILE_DISABLED_STATUS` 인자로(값 같음 · 동작 같음).
     - 휴면 해제(`alimtalk.ts:1069`) = IMC 0000 이면 `dormant_yn = 'N'`(status 안 건드림 · 템플릿 해제와 같은 규칙).
     - 판정 · 표시 `senderProfileStateView(row)` → { code · label · tone · releasable(sender · 없음) } = 저장 글자 접기 한 곳(A · NORMAL = 정상 · S = 중지 · D · DELETED = 삭제 · PENDING · NULL = 확인 전) + 차단 · 휴면 · 채널(B 차단 · C 비활성 · E · D 삭제). 무거운 순 = 차단 > 삭제 > 채널 차단 > 채널 삭제 > 채널 비활성 > 중지 > 휴면 > 정상 > 확인 전(회색 칩 · 매시 동기화가 채움 · 차단 > 삭제 = C170 템플릿 칩 순서 그대로 · 구현 때 맞춤).
     - `kakaoSendStateView` 의 발신프로필 갈래 = `senderProfileStateView` 를 부름(B1 · B3). 표에 프로필 중지 · 채널 비활성 · 차단 · 삭제 줄 더함 · **blocksSend 전부 false**(C170 1단계 그대로). `withTemplateStateViews` 조회는 두 갈래 공통 발신프로필 칸 옆에 `to_jsonb(p) ->> 'imc_channel_status'`(칸 이름을 SQL 열로 쓰지 않음 · 칸이 없으면 NULL = 오류 0) · C170 `IMC_STATE_COLUMNS` · 칸 없음 기억은 그대로.
  3. 응답: `GET /api/alimtalk/senders` 두 갈래(고객사 · 슈퍼) 행마다 `state_view`.
  4. 새 칸 미적용 대비(`db_alter_safety_net`): 칸이 있는지는 CT `senderChannelColumnReady()` 가 한 번 판정한다(information_schema 조회 · 있음 = 프로세스 동안 기억 · 없음 = 다음 부름에 다시 봄 · 없음을 처음 본 때 「DB_MIGRATION_PENDING — kakao_sender_profiles ALTER 실행 요청」 경보 한 번). 쓰는 셋은 문장을 만들기 전에 이 값을 받아 `imcSenderStateSql` 에 넘기고, 조각은 없음이면 채널 칸만 빼고 나머지를 그대로 만든다 → 새 칸 이름이 없는 칸으로 SQL 에 나가는 길 0 = 칸이 없어도 500 · 503 · 일부만 쓴 상태가 날 자리 없음(쓰기 · 응답 · 회사별 결과 · 동기화 · 삭제 처리 = 지금 그대로 · 채널만 비어 있음). 읽기 = `to_jsonb` 식(C170 칸 없음 기억 · 템플릿 휴면 해제 그대로). 배포 순서는 그대로 DDL 먼저(§6 1).
  5. 화면(그리기만): 고객사 `senderStatusBadge` · 슈퍼 `STATUS_BADGE` · 글자 그대로 · `status === 'DORMANT'` 단추 조건 삭제 → `state_view` 칩 · 휴면해제 단추 = `state_view.releasable === 'sender'` · 상세 「상태」 = 칩 글자.
- **소유** = `kakao-template-state.ts:imcSenderStateOf`(IMC 응답 읽기) · `imcSenderStateSql`(쓰기 조각) · `senderChannelColumnReady`(새 칸 준비 판정) · `senderProfileStateView`(판정 · 표시)
- **뿌리** = R118(B1 · B3 · B5 = 같은 뜻 다른 글자 A · NORMAL · D · DELETED · DORMANT 를 접는 자리 없음) · R117(B2) · R1(B4 · B6)
- **구현 1R 덧붙임(Codex #1)** = 같은 R118 의 SQL 소비처 셋(`source-aware-channel-selector.ts` 채널 능력 · `unified-customer-profile.ts` 선호 채널 · `planner-alimtalk.ts` 발신프로필 고르기)이 `status = 'NORMAL'` 만 봐서 동기화 글자 A 인 정상 프로필을 못 씀 → CT 조각 `senderProfileNormalSql`(= `senderProfileStateView` normal 과 같은 판정 · 실 PG 행렬 대조) 하나로. 휴면 해제는 status 를 안 쓰는 그대로. #2(고객사 목록에서 사용 중지 프로필 숨김) = 2026-09-12 직원 접수 4번 결정(`alimtalk.ts` 고객사 분기 주석) · 이번 변경이 안 바꿈 · 결함 아님.
- **구현 1R 뒤 전수 재확인 덧붙임(재오픈 방지 · 같은 R118)** = 슈퍼 「IMC에서 가져오기」 창(`ImcProfileImportModal.tsx`)이 IMC 목록 항목의 status 글자 하나만 그려 휴면 · 차단 · 채널 문제 프로필도 「A」 → 라우트 `GET /senders/imc` 가 항목마다 CT `imcSenderStateView`(= `imcSenderStateOf` → `senderProfileStateView` · 쓰기와 같은 읽기) 를 같은 순서로 `state_views` 에 붙이고(원문 `imc` 그대로) 화면은 칩만 그림. 백엔드 · 프론트 발신프로필 상태 글자 비교 전수 = CT · admin CT(상수) · bito-template-sync(상수) 밖 0.
- **구현 2R 덧붙임(Codex #1 · 같은 변경이 연 길)** = 정상 판정에 A 가 들어가면서 플래너 알림톡 재진입(같은 결정적 키 템플릿이 이미 있음)이 회사 기본 프로필(id 순 첫째)을 다시 골라, 옛 글자 NORMAL 프로필로 등록한 템플릿의 검수를 다른 프로필 키로 요청할 수 있게 됨 → `planner-alimtalk.ts:loadPlannerTemplateWithProfile` = 그 템플릿의 `profile_id`(같은 회사) 프로필로만 재요청 · 회사 기본 프로필은 새 등록 갈래만(실 PG `c175-planner-retry-1203.pg.test.ts`). 같은 라운드 [범위 밖] 한 줄(가져오기 창 검색 중 Enter 재검색 = 먼저 보낸 응답이 덮음)도 결함이라 `search` 첫 줄 `if (searching) return;`.
- **구현 3R 덧붙임(Codex #1 · 2R 과 같은 부류)** = 2R 판 재진입이 프로필을 고르기만 하고 「쓸 수 있는가」(사용 중 · 정상)를 안 거쳐 사용 중지 · 휴면 프로필 키로도 검수를 요청 → 같은 부류가 두 번 나온 까닭 = 「쓸 수 있는 프로필」 판정이 회사 기본 프로필 조회 안에만 있었음 → 조각 `plannerUsableProfileSql`(키 있음 · 사용 중 · `senderProfileNormalSql`) 하나를 새 등록 · 재진입이 같이 씀 · 못 쓰면 사유와 보류. 같은 라운드 [범위 밖] 둘 = ① IMC 검수 요청 식별자를 IMC 가 준 코드로 넘김(IMC 검수 경로 = 템플릿 키 · 라우트 `imcTemplateKey` 와 다름) = 결함 → 템플릿 키로 ② 반려 뒤 다음 회차 선점과 회차 기록 사이 프로세스 중단 = 시각 경합 이론 사례 → 기록만. 플래너 알림톡 접점은 2026-10-04 부터 기입 채널 밖(`marketing-planner.ts` `PLANNER_PHASE1_INPUT_CHANNELS`) · 옛 행사 접점은 정리 작업이 생략 처리 = 지금 운영에서 도는 대상 0(코드 근거 · 실측 = 배포 안내 PG 한 줄) → 이 갈래 수정은 발송 동작 변화 0.
- **구현 4R 덧붙임(Codex #1 · 2R · 3R 과 같은 부류 = 재진입 프로필 판정)** = 3R 판은 회사 기본 프로필 조회(`loadSenderProfile`)를 재진입 판정보다 먼저 해, 유일한 프로필을 사용 중지한 회사의 registered 접점이 「발신프로필이 없어」로 잘못 보류됨 → 까닭 = 재진입(이미 등록한 템플릿)의 판정 재료는 그 템플릿의 프로필 하나인데, 새 등록 전용 재료(회사 기본 프로필 · 카테고리 · 본문)를 그 앞에 두었음 → `submitForInspection` 이 선점 직후 결정적 키로 재진입을 먼저 보고, 없을 때만 새 등록 재료를 모음(줄 이동 · 새 장치 0). 시험 = 실 PG 에서 패스 전체(`runPlannerAlimtalkPass`) · IMC 대역 = 중지 회사 보류 사유 「정상 상태가 아니어서」 · IMC 호출 0 / 정상 회사 = 그 프로필 · 템플릿 키로 검수 요청 · inspecting · 템플릿 REQUESTED. 같은 라운드 [범위 밖] 둘 = ① 반려 회차 중단 = 3R 과 같은 이론 사례 → 기록만 ② 5분 동기화(`alimtalk-jobs.ts` 템플릿 동기화)가 프로필을 id 로만 조인 → 판정 = 조인은 맞음(템플릿 쓰기 여섯 중 다섯이 같은 회사 프로필만 넣음) · 다른 회사 프로필이 들어갈 수 있는 곳 = 옛 고객 API `POST · PUT /api/companies/kakao-templates` 가 몸의 profileId 를 회사 확인 없이 저장(화면 호출처 0 · 직접 호출만) = C175 와 다른 결함 → 추가 과제로 보고(착수 = Harold).
- **구현 5R = approve**(지적 0 · 2026-12-03 15:36 ~ 15:38Z · gpt-6.2-sol · high · 하위 에이전트 0 로그 대조). 구현 라운드 = 1R 지적 2(수용 1 · 불수용 1) → 2R 1 → 3R 1 → 4R 1 → 5R 0. 시험 = backend · frontend tsc 0 · 단위 전체 890파일 14,786건 · 실 PG 전체 134파일 1,252건 · 변이(4R 옛 순서 · 재진입 쓸 수 있는지 안 봄 · 검수 식별자 코드 · 조각 사용 중 조건) 모두 빨간불. 5R 범위 밖 = 4R 과 같은 둘(반려 회차 중단 이론 사례 · 옛 고객 API profileId 회사 확인 없음 = 추가 과제).
- **계약 시험** `c175-sender-state-1203.test.ts`: ① 표 = status A · S · D · NORMAL · DELETED · PENDING · null × 차단 × 휴면 × 채널 A · C · B · E · D · null ② 명세 예시 응답 → 쓰기 값 ③ 소스 = `INSERT` · `UPDATE kakao_sender_profiles` 가 있는 파일에서 `block === true` · `dormant === true` 인라인 0 · 화면 소스 `block_yn === 'Y'` · `dormant_yn === 'Y'` · `status === 'DORMANT'` 0 · 템플릿 CT 발신프로필 갈래 = `senderProfileStateView` ④ 휴면 해제 라우트 = dormant_yn N · status 안 씀 ⑤ blocksSend 전부 false ⑥ 새 칸 = 소스에서 `imc_channel_status` 이름이 나오는 자리 = CT 조각 `imcSenderStateSql` · `senderChannelColumnReady` · 읽기 `to_jsonb` 식뿐 · `IMC_STATE_COLUMNS` 그대로 · 조각 = 준비됨이면 채널 칸 포함 · 없음이면 채널 칸만 빠지고 나머지 글자 같음 · 단건 가져오기 응답 status A + profileStatus C → INSERT 값 채널 C(같은 문장 · 201 `RETURNING` 에 C) · 표시 「채널 비활성」 · 동기화 = 같은 UPDATE 뒤 IMC status D 면 사용 중지(지금 순서). 변이 셋(접기 줄 지움 · 쓰기 하나를 인라인으로 · 해제가 status 씀).
- **원칙 세 칸**: ① CT 하나에 쓰기 · 판정 · 소비처 = 쓰기 다섯 + 응답 둘 + 템플릿 판정 하나 + 화면 셋 ② 고객사 칩에 `'S'` 하나 더하면 땜질(슈퍼 · 템플릿 칩 · 단추가 그대로 틀림) → 접기 한 곳 ③ grep `block_yn|dormant_yn` 백엔드 쓰기 넷 · 읽기 하나 · 프론트 둘 · `'DELETED'` 발신프로필 = admin CT · bito-template-sync(같은 상수) · `status === 'DORMANT'` 프론트 하나.

### 3-C C1 고정 관리 칸

- **처방**: `console-ui.ts:142` `group-hover:bg-indigo-50/50` → `group-hover:bg-[#f7f9ff]`(줄 hover 색 indigo-50 50% 를 흰 바탕에 합성한 불투명 값 = 줄과 같은 색으로 보임 · 밑 칸 글자 가림).
- **소유** = `console-ui.ts:CUI_TD_STICKY`
- **뿌리** = 새 R119(고정(sticky) 칸 배경이 반투명이면 그 밑으로 지나가는 칸 글자가 비친다)
- **계약 시험** `root-ledger.test.ts` R119 = 프론트 소스에서 sticky 를 가진 표 칸 클래스(`CUI_*` 상수 + td · th className)를 기계로 뽑아 배경 · hover 배경에 투명도(`/숫자` · `transparent`) 0 · 배경 있음. 변이 = `/50` 되돌림 → 빨간불.
- **원칙 세 칸**: ① CT 한 줄 · 소비처 3(알림톡 · 브랜드 · RCS 템플릿 표) ② 소비처마다 덧칠 = 땜질 → CT ③ grep `sticky (left|right)-0` = 3(CT 둘 · TargetSendModal div = 표 칸 아님).

### 3-D D1 템플릿 목록 정렬

- **처방**: `routes/alimtalk.ts:1205 · 1233` = `ORDER BY t.created_at DESC, t.id`(등록일시 칸과 같은 열쇠 · 슈퍼 · 고르는 창 목록과 같은 규칙 · 같은 시각 = id 로 고정). 두 쿼리가 같은 순서 상수 하나를 씀(엑셀 = 목록과 같은 범위 · 같은 정렬).
- **소유** = `routes/alimtalk.ts` 템플릿 목록 정렬 상수(목록 · 엑셀이 부름)
- **뿌리** = 새 R120(사람이 보는 목록의 정렬 열쇠를 배경 일꾼도 쓰는 칸으로 잡아 일꾼이 돌 때마다 순서가 흔들린다)
- **계약 시험** `root-ledger.test.ts` R120 = 백엔드 소스에서 배경 일꾼(스케줄러가 부르는 `utils/*-jobs.ts` · `*-sync.ts`)이 `updated_at` 을 쓰는 표를 뽑고, routes 목록 SELECT 의 ORDER BY 를 뽑아 그 표 × updated_at 교집합 0. 변이 = 옛 ORDER BY → 빨간불.
- **원칙 세 칸**: ① 순서 상수 하나 · 소비처 2 ② 화면에서 다시 정렬 = 땜질(엑셀 순서가 그대로 틀림) → 쿼리 ③ grep `ORDER BY .*updated_at` routes = 알림톡 둘 · 브랜드 둘(배경 쓰기 0 = 정상) · RCS · 슈퍼 · 고르는 창 = created_at.

## 4. CT 편입표

| CT | 새 · 기존 | 부르는 자리 | 옮겨 오는 인라인 |
|---|---|---|---|
| `sms-result-map.ts:fallbackOf` | 기존(갈래 더함) | 시도 셈 · 줄 이름 · 받은 모양 · 관리자 isFallback · SQL 조각 둘 | 없음 |
| `send-usage-aggregation.ts:expandInrowFallbackRows` · `billingParentTypeSql` | 새 | `aggregateBillingSendIds` · 청구 SQL 셋 | 없음 |
| `kakao-template-state.ts` 발신프로필 절 | 기존 파일 · 새 함수 | 쓰기 넷 · 휴면 해제 · 목록 응답 둘 · 템플릿 판정 | 쓰기 넷 인라인 파싱 · 화면 칩 두 벌 · 템플릿 CT `'D'` 판정 |
| `console-ui.ts:CUI_TD_STICKY` | 기존 | 표 셋(알림톡 · 브랜드 · RCS) | 없음 |
| 알림톡 템플릿 목록 순서 상수 | 새(상수) | 목록 · 엑셀 | 두 ORDER BY |

## 5. 확인 SQL · DDL · 실측

**확인 1(코드 전 · Harold · PG)** — 새 칸이 없고 쓰는 칸이 있는지:
```
docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT column_name, data_type FROM information_schema.columns WHERE table_name='kakao_sender_profiles' AND column_name IN ('imc_channel_status','status','block_yn','dormant_yn','is_active') ORDER BY 1;"
```
기대 = 4줄(imc_channel_status 없음).

**C175-DDL-1(배포 앞 · Harold)**:
```sql
SET lock_timeout = '3s';
ALTER TABLE kakao_sender_profiles ADD COLUMN IF NOT EXISTS imc_channel_status varchar(10);
```
되돌리기 = 새 코드를 내린 뒤 `ALTER TABLE kakao_sender_profiles DROP COLUMN IF EXISTS imc_channel_status;`(남겨도 무해).

**M-1(배포 전 · Harold 서버 셸)** — 새 청구 SQL 실 MySQL 실행: 구현이 만든 SQL 그대로를 84cc9e51 캠페인 · SMSQ_SEND_15 하나로 실행 → 기대 = (KL · K) 104 · 성공 34 · 실패 70 / (K · K) 1197 · 성공 1196 · 실패 1. 명령은 구현 뒤 코드에서 뽑아 드림.

M-1 실행 줄(구현 뒤 코드에서 뽑은 청구 SQL 그대로 · 서버 셸 한 줄 · 비밀번호는 화면에 안 보임):
```
read -rsp 'MySQL smsuser 비밀번호(입력이 화면에 안 보임): ' p; echo; clear; echo "SELECT app_etc1 as run_id, CASE WHEN msg_type IN ('K', 'F') AND status_code = 7830 THEN 'KS' WHEN msg_type IN ('K', 'F') AND status_code = 7831 THEN 'KL' WHEN msg_type IN ('K', 'F') AND status_code BETWEEN 40000 AND 49999 THEN 'KS' WHEN msg_type IN ('K', 'F') AND status_code BETWEEN 30000 AND 39999 THEN 'KL' WHEN msg_type = 'S' AND k_oriseq IS NOT NULL AND k_oriseq > 0 THEN 'KS' WHEN msg_type = 'L' AND k_oriseq IS NOT NULL AND k_oriseq > 0 THEN 'KL' WHEN msg_type = 'F' THEN (CASE WHEN k_friend_yn = 'Y' THEN 'F' WHEN JSON_VALID(k_etc_json) = 1 THEN (CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(k_etc_json, '$.TARGETING')) IN ('I', 'F') THEN 'F' ELSE 'FN' END) ELSE 'FN' END) ELSE msg_type END AS msg_type, CASE WHEN msg_type = 'F' THEN (CASE WHEN k_friend_yn = 'Y' THEN 'F' WHEN JSON_VALID(k_etc_json) = 1 THEN (CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(k_etc_json, '$.TARGETING')) IN ('I', 'F') THEN 'F' ELSE 'FN' END) ELSE 'FN' END) ELSE msg_type END AS parent_type, DATE(sendreq_time) as send_date, COUNT(*) as total_count, SUM(CASE WHEN status_code IN (6, 1000, 1800, 7830, 7831) THEN 1 ELSE 0 END) as success_count, SUM(CASE WHEN status_code NOT IN (6, 1000, 1800, 7830, 7831,100, 104) THEN 1 ELSE 0 END) as fail_count, SUM(CASE WHEN status_code IN (100, 104) THEN 1 ELSE 0 END) as pending_count FROM SMSQ_SEND_15 WHERE app_etc1 = '84cc9e51-0812-489b-8527-79a56a290b9e' GROUP BY app_etc1, CASE WHEN msg_type IN ('K', 'F') AND status_code = 7830 THEN 'KS' WHEN msg_type IN ('K', 'F') AND status_code = 7831 THEN 'KL' WHEN msg_type IN ('K', 'F') AND status_code BETWEEN 40000 AND 49999 THEN 'KS' WHEN msg_type IN ('K', 'F') AND status_code BETWEEN 30000 AND 39999 THEN 'KL' WHEN msg_type = 'S' AND k_oriseq IS NOT NULL AND k_oriseq > 0 THEN 'KS' WHEN msg_type = 'L' AND k_oriseq IS NOT NULL AND k_oriseq > 0 THEN 'KL' WHEN msg_type = 'F' THEN (CASE WHEN k_friend_yn = 'Y' THEN 'F' WHEN JSON_VALID(k_etc_json) = 1 THEN (CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(k_etc_json, '$.TARGETING')) IN ('I', 'F') THEN 'F' ELSE 'FN' END) ELSE 'FN' END) ELSE msg_type END, CASE WHEN msg_type = 'F' THEN (CASE WHEN k_friend_yn = 'Y' THEN 'F' WHEN JSON_VALID(k_etc_json) = 1 THEN (CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(k_etc_json, '$.TARGETING')) IN ('I', 'F') THEN 'F' ELSE 'FN' END) ELSE 'FN' END) ELSE msg_type END, DATE(sendreq_time);" | MYSQL_PWD="$p" docker exec -i -e MYSQL_PWD targetup-mysql mysql -usmsuser -t smsdb; unset p
```

**P-1(배포 전 · Harold · PG)** — 플래너 알림톡 패스가 지금 집는 대상 = 0 확인(planned 줄 0 이면 구현 3R ~ 4R 의 재진입 수정은 발송 동작 변화 0):
```
clear; docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT t.status, COALESCE(t.exec_meta->>'alimtalk_stage','') AS stage, count(*) FROM planner_touchpoints t WHERE t.channel = 'alimtalk' GROUP BY 1, 2 ORDER BY 1, 2;"
```
기대 = status 가 planned 인 줄 0(다른 상태 줄은 있어도 됨 · 0줄도 맞음).

**M-2(미검증 · 에이전트 축)** — 외부 엔진 `RSRM_SalesStts` K 의 TotCnt 가 KS · KL 을 빼고 세는지. 확인 = 같은 발송ID · 같은 날 K · KS · KL 과 그 업체 엔진 원장 대조(엔진 원장 접근 경로 = Harold 확인). 결과 전 에이전트 줄 산식 무변경.

**배포 뒤 확인**: 슈퍼 「캠페인 관리」 84cc9e51 줄 = 1301 · 1196 · 105 / 대체 LMS 104 · 34 · 70 · 서버 로그 `senderStatusSync` 한 바퀴 뒤 PG `SELECT imc_channel_status, count(*) FROM kakao_sender_profiles GROUP BY 1` 에 A 등 값.

## 6. 배포 순서

1. 확인 1 → C175-DDL-1(Harold).
2. 구현 · 시험 · Codex 구현 approve · M-1.
3. 여미지 F 세션의 `send-usage-aggregation.ts` · `billing-types.ts` 미커밋이 먼저 커밋되면 그 위에서 · 안 되어 있으면 그 줄을 건드리지 않고 이 카드 줄만(push 는 따로).
4. 백엔드 build:safe → 적재 0 한 줄 → reload → 프론트 build:safe → 배포 뒤 확인(§5).

## 7. 직원 지시문 초안(§3 서식 · 화면 글자는 구현 뒤 실제 화면에서 다시 맞춤 · 계정 = 배포 안내 때 적음)

### 시트 A 대체 통계(슈퍼관리자 계정)

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 슈퍼관리자로 로그인 → 왼쪽 「캠페인 관리」 | 캠페인 목록 |
| 2 | 고객사 「크로커다일」 · 기간 2026-11-17 ~ 2026-11-17 · 「조회」 | 「직접발송 2026. 11. 17. 오전 11:58:58」 줄 총건수 1,301 · 성공 1,196 · 실패 105 |
| 3 | 그 줄 바로 아래 「↳ 알림톡 실패분」 줄을 본다 | 대체 LMS · 104 · 34 · 70 · 0 |
| 4 | 그 줄 「[조회]」 → 맨 왼쪽 「전체 결과」를 「실패」로 바꿈 → 「검색」 | 71건 |
| 5 | 쪽을 넘기며 타입 칸을 본다 | 「알림톡」 1줄 · 나머지 70줄 = 「대체 LMS」이고 결과 칩 아래 「알림톡 실패」 |
| 6 | 메뉴 줄 「발송 관리」 → 「발송 통계」 → 「웹 발송」 → 「일별」 · 기간 2026-11-17 ~ 2026-11-17 · 고객사 「크로커다일」 → 「조회」 | 유형 칸 없는 하루 합 = 전송 13,475 · 성공 12,905 · 실패 570(그날 세 캠페인 알림톡 시도 합 · 성공은 대체 성공 34 + 501 포함 · 실패 = 최종 실패 71 + 499) · 1204 Harold 화면 확인 |
| 7 | 같은 화면 「엑셀 다운로드」 | 계정 pdfasms123 줄 「알림톡」 1,301 · 1,196 · 105 / 「LMS(대체발송)」 104 · 34 · 70(유형 줄은 화면이 아니라 엑셀에만 · routes/admin.ts 엑셀 조립) |

### 시트 B 발신프로필 상태(슈퍼관리자 · 테스트계정)

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 슈퍼관리자 「템플릿 관리」 → 발신프로필 표 | 상태 칸 = 한글 칩(정상 · 휴면 · 차단 · 중지 · 삭제 · 채널 …) · 「A」 「S」 「D」 같은 한 글자 0 |
| 2 | 휴면 칩 프로필 줄 = 「베베숲」(1204 08:04 동기화 뒤 PG = 휴면 Y · 채널 A · 차단 = 베이트 · 주미안 · 트레일러 · 더 블리츠 · 채널 비활성 = 모에브 · 마리오몰) | 「휴면해제」 단추가 보인다 |
| 3 | 테스트계정 → 위 메뉴 「카카오&RCS」 → 「알림톡 템플릿」 탭 → 「발신프로필」 표 | 상태 칸 「정상」 |
| 4 | 슈퍼관리자 「템플릿 관리」 발신프로필 표 위 「IMC에서 가져오기」 → 채널명 칸에 2 의 프로필 이름 → 「검색」(회사는 고르지 않음 · 「연결」은 누르지 않음) | 「2. 발신프로필 연결」 목록 그 줄 상태 칸 = 「휴면」 칩 · 「A」 같은 한 글자 0 |

### 시트 C 관리 칸 · 정렬(테스트계정)

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 위 메뉴 「카카오&RCS」 → 「알림톡 템플릿」 탭 → 템플릿 표 · 창 폭을 줄여 표가 옆으로 넘치게 | 오른쪽 관리 칸이 붙어 있음 |
| 2 | 「반려사유」 또는 「휴면 해제」 단추가 있는 줄에 마우스를 올린다 | 관리 칸 안에 단추 글자만 보이고 날짜 글자가 비치지 않음 |
| 3 | 「브랜드 템플릿」 탭 · 「RCS 템플릿」 탭 표에서 2 와 같은 동작 | 같음 |
| 4 | 알림톡 템플릿 목록 첫 줄 · 둘째 줄 등록일시 | 첫 줄이 같거나 더 늦은 시각 |
| 5 | 템플릿 표 위 「엑셀 다운로드」 | 4 와 같은 순서 |
| 6 | 30분 뒤 새로고침 | 4 와 같은 순서 |

## 8. Harold 결정

- **D1 합계 셈** — 고객사 발송통계 요약 · 일일 메일 「어제 발송」 = 유형 합 = 시도 합(알림톡 1301 + 대체 104 = 1,405). 추천 = 시도 합(「있는 그대로」 · 옛 QTmsg 모양 회사와 같은 셈 · 받은 사람 수는 슈퍼 「발송 통계」가 따로 보여 줌).
- **D2 이미 발행된 11월 거래내역서** — 저장값(1267 · 71)이라 새 셈이 안 실림 · 금액은 같음. 추천 = 다시 발행하지 않음(12월분부터 새 셈 · 크로커다일에 고친 내역이 필요하면 그때 다시 발행).
- **D3 업데이트 칸 값** — 카카오 상태가 바뀐 때도 갱신(지금 그대로). 추천 = 그대로(실제로 바뀐 때 · 정렬은 등록일시로 옮김).

## 9. 다음 단계

Codex 설계 리뷰 approve → Harold 승인(§8 포함) → 확인 1 → 구현(`tdd`) → 계약 시험 · 변이 → Codex 구현 approve → M-1 → 배포(§6) → 직원 시트.
