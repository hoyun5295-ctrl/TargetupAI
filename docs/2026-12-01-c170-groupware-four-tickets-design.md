# C170 그룹웨어 오류접수 넷 + 같은 모양 결함 설계서

> 범위 = 접수 넷(A 날짜축 여정 · B 알림톡 휴면 · 차단 · C 장면 힌트 · D 더보기 메뉴) + Harold 「그 범위로 설계서」(2026-12-01) 넷(단발 예약 일시 표시 · 발신프로필 휴면 · 차단 발송 판정 · 템플릿 휴면 해제 단추 · 기준일 수정 길) + 이 설계 중 찾은 같은 모양(§2 의 ★).
> 원칙 = `status/DEBUG-PRINCIPLES.md`(결함마다 세 칸 = §3) · `status/DEFECT-PLAYBOOK.md` 3단계 · `docs/ROOT-LEDGER.md`.
> 서버 지금 = 배포 머리 4f5712bc. 결함 자리 파일 전부 `git log 4f5712bc..HEAD` 0줄 · 미커밋 0(2026-12-01 실행) → 접수 화면 = 지금 소스. 「배포 뒤」 = 이 설계 구현.
> 상태 = 설계 11판 · Codex 설계 11R approve(Codex 설계 1R 지적 8 · 2R 지적 6 · 3R 지적 3 · 4R 지적 2 · 5R 지적 4 · 6R 지적 2 · 7R 지적 1 · 8R 지적 1 · 9R 지적 1 · 10R 지적 1 수용(6R 일시 오류 재시도 = 이론 사례 기록) · 2R 은 같은 부류 셋이 다시 나와 덧댄 조건을 걷고 구조로 고침 = §3-A1 회차 판정 한 함수 · §3-A2 바뀐 칸 · §3-A3 잠금 안 새 값 · 3R 은 재발송 확인 창이 세 번째로 같은 부류 = 일정에서 끌어낸 창을 버리고 편집으로 안 움직이는 회차 경계 칸(C170-DDL-2)으로 · 4R 은 회차 경계를 날짜에서 넘긴 시각으로(같은 날 넘김) · 4R · 5R 의 「마지막 판정 뒤 고치기」는 잠금으로 판정 시점을 옮겨도 안 닫히고 대기만 생겨(5R) 6판에서 고치기 · 켜기 뒤 그 여정을 바로 한 번 판정하는 것으로 고침 · 건너뛰기는 지금처럼 잠금 밖 · 6R 은 같은 부류 세 번째 = 처리 순서(칸 적재 → 회차 넘김)라 넘긴 날 새 회차 오늘 칸을 그 판정에서 못 넣음 → 7판 회차 처리를 적재 앞으로 · 7R = 회차 끝 판정이 야간 보정 전 날짜(적재 후보는 보정 뒤) = 뿌리 R116 다른 시간 축 → 8판 회차 끝 = 보정 뒤 마지막 발송일 · 8R = 회차가 겹치는 날(옛 회차 밀린 칸 · 다음 회차 이른 칸) 한쪽만 후보 = 6R · 7R · 8R 같은 뿌리(후보를 저장 기준일 한 회차로만 뽑아 넘김 시점이 적재를 정함) → 9판 그날 칸 = 겹치는 회차 전부 `anchorStepsOn` · 적재가 넘김 시점에 매이지 않음 · 9R = 다음 회차에 미리 넣은 표식이 넘김 시각 경계로 옛 회차에 셈 = 회차 경계 부류(3R · 4R · 9R)의 뿌리 = 표식의 회차를 시각 · 날짜로 짐작 → 10판 적재 때 표식에 회차 기준일을 적음 · 10R = 기준일 칸 전(DDL 전 · 배포 순서 §6 상 코드 reload 와 DDL 사이)에 넣은 다음 회차 표식이 NULL 이라 첫 넘김 뒤 옛 회차로 셈 → 11판 겹친 다음 회차 적재는 기준일을 적을 수 있을 때만 = NULL 표식은 늘 저장 기준일 회차 것) · D · C 구현 끝. **12판 = 구현 1R 반영**: #1 회차 경계 부류 다섯 번째(표식 회차 기준일 = 지금 기준일 비교가 사람이 기준일을 두 번 고치면 끊김 · 12/10 → 12/9 → 12/15) = 뿌리 「회차를 사람이 고치는 값(기준일)으로 식별」 → 실행기 넘김만 올리는 회차 번호(`journeys.anchor_cycle_seq` · 표식 `anchor_cycle`)로 바꾸고 회차 기준일 · 회차 시작 시각 칸을 걷음 · #2 재발송 확인 = 409 가 준 칸 · 새 발송일 열쇠에만 묶음(참 거짓 확인 걷음). 구현 2R = 겹치는 회차 부류 두 번째(설계 8R 은 실행기 · 오늘 칸만 고침 · 화면 미래 칸 · 고치기 판정은 칸 발송을 닿을 회차 하나의 시각으로 셈) → 칸마다 실행기가 보낼 다음 때 · 그 회차 번호 한 곳 `nextStepSends` 를 화면 · 판정이 같이 부름(#1 다시 나감 = 새 일정이 그 칸을 다음에 보낼 회차 번호의 표식 · #2 초안 · 켜짐 다음 발송 = 겹친 다음 회차 칸이 먼저면 그 때). 구현 3R = 다시 나감 회차 고르기 부류 세 번째(1R 회차 식별 · 2R 어느 회차 · 3R 다음 발송 회차 하나만) → 회차를 고르지 않고 표식이 있는 회차마다 옛 · 새 발송 때 대조(cycleSendAt) · 바뀐 칸 = 다음 발송 때 · 회차 번호 둘 다 비교. 구현 4R = 다시 나감에서 새 발송일을 그 회차 표식 날만과 비교해 같은 칸이 다른 회차로 이미 나간 날을 묻던 거짓 확인 → 실행기 중복 막기 열쇠(칸 · 발송일 · 회차 무관)와 같게 그 칸이 나간 날 전부와 비교. **Codex 구현 5R approve**(구현 1R 지적 6 · 2R 2 · 3R 1 · 4R 1 · 5R 0 · gpt-6.2-sol · high · 하위 0 로그 대조).

## 0. 축 대조표

| 접수 · 범위 | 요지 | 축 | 이 축이 없으면 닫히나 |
|---|---|---|---|
| A 임은지 cmwyperdj2uujjnscljzgj95x | 기준 12/4 · 「마감 3일전」 → 12/1 발송이 맞나 · 만든 뒤 기준날짜 · 발송일자가 보이게 | A 여정 발송 일정 | 아니오 |
| B 박성용 cmx49s0jr3560jnschzlbrvi0 | IMC 의 발신프로필 · 템플릿 차단 · 휴면을 템플릿 · 발신프로필 관리에 · 금강제화 템플릿 전부 휴면인데 한줄로는 「승인」 | B 알림톡 외부 상태 | 아니오 |
| C 남지현 cmx47oz0t3525jnsc793e4xhq | 장면 힌트 칸을 늘 보이게 · 글자를 쓰다 지우면 칸이 사라짐 | C 입력칸 보임 | 아니오 |
| D 박성용 cmx3y6v06346hjnsc25mdk3c9 | 더보기 메뉴가 아래 템플릿과 겹쳐 깨짐 · 위에 보여야 함 | D 떠 있는 메뉴 | 아니오 |
| Harold 범위 | 단발 예약 일시 표시 · 기준일 수정 길 | A | 아니오 |
| Harold 범위 | 발신프로필 휴면 · 차단 발송 판정 · 템플릿 휴면 해제 단추 | B | 아니오 |

빠진 축 0.

### 0-1 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0 증명

| 바뀌는 자리 | 그 회사가 지나가나 | 근거 |
|---|---|---|
| D 떠 있는 메뉴 CT | 화면 그림만 | 메뉴 항목 · 누름 함수 그대로 · 자리 계산 · 포커스 이동만 바뀜 |
| C 장면 힌트 | 이미지 스튜디오 화면 | 값 · 요청 본문 그대로 · 보임만 |
| A 일정 CT · 미리보기 주소 · 시점 편집 | 날짜축 · 단발 여정을 만든 회사만 | 실행기 시각 계산 무변경(`computeAnchorStepRunAt` · `anchorDispatchDue` 그대로 · 읽기 CT 가 같은 함수를 부른다) · 회차 끝 날짜만 칸 보낼 때와 같은 축(야간 보정 뒤 마지막 발송일 · 7R) = 밤 시각 칸이 없는 여정은 지금과 같은 날 · 아래 §3-A3 동작 같음 근거 |
| A 실행기 판정 = 쓰기는 잠금 안 새 값 · 고치기 · 켜기 뒤 바로 판정(§3-A3) | 날짜축 여정을 켠 회사만 | 건너뛰기(아직 아님 · 대상 0 기억 · 이미 넣음 · 첫 0 셈) = 지금처럼 잠금 밖 · 대기 0 · 쓰기(적재 · 넘김 · 멈춤) = 잠금 안 새 값으로 다시 판정 = 고치는 요청이 겹치지 않으면 잠금 밖 값과 같아 같은 판정 · 같은 쓰기(회차 처리 `wait` = 지금 `NOT EXISTS active` 와 같은 결과) · 바로 판정 = 켜진 날짜축 여정을 켜거나 옵션을 저장한 뒤 그 여정 하나를 실행기와 같은 함수로 한 번 더 돌림(같은 날 · 칸 표식 · 잠금 안 재확인으로 한 번만 넣음 = 넣는 양 같음 · 30분 기다림이 줄 뿐) · 처리 순서 = 회차 처리 먼저 · 적재 다음(넘기는 날 새 회차의 오늘 칸이 같은 호출에서 나감 · 넘김은 옛 회차에 오늘 칸이 없을 때만이라 옛 칸 빠짐 0) |
| A 기준일 · 예약 일시 고치기 | 날짜축 · 단발 여정만 | 옵션 저장 · 칸 저장에 키가 더해질 뿐 · 일정 키를 안 보낸 요청 = 새 판정 0(지금 규칙 그대로) |
| A 「보낼 칸 0」 거절 | 날짜축 여정만 | 막는 것 = `anchorCycleVerdict` 의 `done`(회차 끝 · 반복 없음 · `active` 실행 0) = 지금도 켜자마자 실행기가 「보내기를 마쳤어요」로 멈추는 조건과 같은 함수(보내는 것 0) · 잡힌 실행이 남은 여정(`wait`)은 지금처럼 켜짐 · 보내는 양 같음 |
| B 쓰기 · 판정 · 화면 | 알림톡 템플릿을 가진 회사만 | **1단계 발송 판정 결과 = 지금과 같다(전부 보냄)**. 지금 운영 = 칸 없음 → `getImcTemplateStatusSafe` null → 늘 보냄(Harold 1201 실행: `kakao_templates` 대상 칸 중 `last_synced_at` 한 줄) |
| B DDL | 값 없는 칸 셋 더함 | 기본값 없음 · NULL 칸 = 표 다시 쓰기 0 · 1단계 판정은 칸 값과 무관하게 보냄 |
| A DDL-2 회차 칸 둘 | 칸 둘 더함(여정 `journeys.anchor_cycle_seq` integer NOT NULL DEFAULT 0 · 표식 `journey_anchor_dispatch.anchor_cycle` integer · 12판) | 회차 번호 = 실행기 넘김 UPDATE 하나가 넘긴 회차 수만큼 올림(칸이 있을 때만 · 넘김 결과 같음 · 사람 고치기 · 생성은 안 건드림) · 표식 회차 번호 = 적재 문장이 저장 번호 + 그 칸 회차가 저장 회차보다 몇 회차 앞인가(`anchorStepsOn` 의 ahead)를 적음(칸이 있을 때만 · 넣는 고객 · 수 · 실행 같음) · 읽는 곳 = 일정 고치기 판정 하나(칸마다 이번 회차 표식 = 표식 번호가 저장 번호 + 새 일정에서 그 칸이 다음에 나갈 회차 수 `nextStepSends` · 구현 2R) · 칸 없음 = 표식 전부를 이번 회차로 = 확인이 더 뜰 뿐 · grep: 표식 표 쓰기 = 실행기 넣기 문장 하나 · 적재 · 발송 판정 무관 |

## 1. 흐름 표(이음매 · 쓰는 쪽 / 읽는 쪽 · 값 범위 · 그리는 화면)

뽑은 패턴 = `anchor_date|one_shot_scheduled_at|anchorDate|oneShotScheduledAt|ANCHOR_COMPLETED|edit_options` · `imc_template_status|block_yn|dormant_yn|/release` · `<details[^>]*open={` · `role="menu"|CUI_MENU|absolute[^"]*top-full|createPortal`(packages 전체 · 시험 제외).

### 1-A 날짜축 · 단발 여정

| 단계 | 쓰는 쪽 | 읽는 쪽 | 값 범위 | 그리는 화면 |
|---|---|---|---|---|
| 만들기 입력 | `DateAnchorJourneyBuilder.tsx:58-72` 기준 날짜 · 시각 · 반복 · `:117` D-N | `JourneysPage.tsx:1148-1180` handleDateAnchorBuild | 지난 날 · 오늘 · 미래 · 반복 none / monthly_day / monthly_last / yearly · 시각 창 밖 = `anchorSendHourIssue` 400 | `:282-283` 요약 단추 「발송 설정」 · `:301` 칸 「D-{n}」 · **발송일 0** |
| 저장 | `journey-builder.ts:427-471` INSERT anchor_date · `:431` one_shot_scheduled_at | `journey-anchor-scheduler.ts:117` `anchor_date::text` · `:335` 단발 | 'YYYY-MM-DD' · 단발 null = 즉시 | |
| 기준일 쓰기 전수 | 생성 `journey-builder.ts:439` · 반복 갱신 `journey-anchor-scheduler.ts:195` **둘뿐** | | | 사람이 고치는 길 0 |
| 실행 시각 | `send-time-util.ts:559` 기준일 − N일 · 칸 시각(없으면 여정 시각) · 창 밖이면 `shiftToSendableHour` | `journey-anchor-scheduler.ts:172` · `:90` `anchorDispatchDue` = 그날 · 2시간 전부터 | 지난 칸 = 날짜가 다르면 영영 안 감 · 오늘 시각 지남 = 바로 | 화면 0 |
| 회차 끝 | `:189` `isAnchorCycleComplete` → 반복 = `:195` 다음 기준일 / 없음 = `:206` 멈춤 | `journey-pause-reason.ts:50` 「다음 기준 날짜를 정하면 다시 켤 수 있어요」 단추 「기준 날짜 정하기」 | | `JourneyWorkspace.tsx:787` edit_options → 시작 칸 → `JourneyStartCard.tsx` 기준 날짜 칸 **0** |
| 지도 | `journey-lifecycle-map.ts:596` 여정 SELECT(anchor · 단발 칸 0) · `:622` 칸 SELECT(anchor_offset_days · target_hour_kst 이미 읽음) · `:652` 실행 수 조회(보는 사람 범위 · 시각 0) | `MapJourneyCard.tsx:107` 「고른 고객에게 · 문자 N통 · 끝 줄」 | | 기준일 · 발송일 · 예약 일시 0 |
| 잡힌 실행 | 실행기 `:285-304` 적재(발송 2시간 전 · next_run_at = 칸 시각 · 시각 지남이면 `sendableAt`) · 단발 `:412-431`(켤 때 바로 · next_run_at = 예약 시각) · 단발 넣음 표식 `:446` = **적재 때 찍힘(미래 예약 · 대상 0 도)** | 실행기 · 멈춤 = 여정 행만 멈춤(실행 행 그대로) | 적재 뒤 일정을 바꿔도 next_run_at 그대로 | 화면 0 |
| 상세 | `journey-builder.ts` getJourneyDetail `SELECT *`(anchor_date = 드라이버 Date · R16) · 칸 `timingLabel` = `formatStepTiming`(간격 축) | `JourneyStepStudio.tsx:208` 「시작하면 바로」 · `:362-410` 간격 편집기 | | 날짜축 · 단발 칸이 간격 축으로 그려지고 고쳐짐(실행기는 delay_hours 를 안 읽음) |
| 편집 정책 | `journey-step-edit-policy.ts:55-61` 켜짐 = 시점 잠금 · 「날짜나 칸 모양을 바꾸면 다음 회차부터」 | | | 날짜 바꾸는 길 0 |
| 단발 | `InfoAlertJourneyBuilder.tsx:235` → `journey-builder.ts:431` | 실행기 `:369` | 미래 · null | 만든 뒤 예약 일시 0 · 칸 머리 「시작하면 바로」 |

### 1-B 알림톡 외부 상태

| 단계 | 쓰는 쪽 | 읽는 쪽 | 값 범위 | 그리는 화면 |
|---|---|---|---|---|
| 원천(IMC 명세 · `Alimtalk/알림톡 템플릿 관리 API`) | 템플릿 status `S: 중지 · A: 정상 · R: 대기(발송전)` · `block` · `dormant`(단건 · 목록 둘 다) · 휴면 = 등록 뒤 1년 상태 변경 없음 · 해제 뒤 30일 미발송 = 재휴면 · 휴면 1년 = 삭제 · 발신프로필 `block` · `dormant` · 채널 상태 A / C / B / E / D | | | |
| 템플릿 상태 쓰기 셋 | `routes/alimtalk.ts:1540-1565`(상세 열 때) · `alimtalk-jobs.ts:334-357`(검수 중 5분) · `kakao-template-sync.ts:351-397`(30분 · 키 있는 전체) | | 셋 다 status 만 · block · dormant 안 읽음 · 칸 없으면 조용히 뺌 | 운영 칸 없음 → 06-10 이후 저장 0 |
| 템플릿 발송 판정 | `kakao-template-guard-core.ts` `decideKakaoTemplateSendable` R · S · D 막음 · 휴면 · 차단 없음 | `campaigns.ts:2137 · 2886 · 3271` · `auto-campaign-worker.ts:1081` · `journey-kakao-step.ts:77` | 칸 없음 → null → 늘 보냄 | |
| 표기 | | `AlimtalkManagementSection.tsx:1118-1124` · `admin/tabs/TemplatesTab.tsx:163-168` 인라인 두 벌 「R = 활성 대기 · 발송불가」 | | 칸 없어 안 보임 · 고르는 화면(`lib/alimtalk-catalog.ts` 소비 다섯 · `AutoSendFormModal.tsx:289` · `Dashboard.tsx:653` · `AlimtalkTemplatePickerModal`) 상태 0 |
| 발신프로필 | `alimtalk-jobs.ts:698-800` 매시 block_yn · dormant_yn · D = 끔 | 발송 판정 0 · 템플릿 화면 0 | | `AlimtalkSendersSection.tsx:196-205` 휴면 해제 단추 있음 |
| 템플릿 휴면 해제 | `routes/alimtalk.ts:2059-2075` PUT `/templates/:code/release`(IMC 0000 이면 `status='APPROVED'`) | | | 단추 0(grep `/release` 화면 = 발신프로필 · 싱크 둘) |

### 1-C 장면 힌트

| 단계 | 자리 | 값 범위 | 그리는 화면 |
|---|---|---|---|
| 칸 | `StudioMake.tsx:536-541` `<details open={!!make.hint}>` | 빈 값 → 다시 그릴 때 open=false → 접힘 | 소비 `ImageStudioPage.tsx:432` · `StudioInsertModal.tsx:214` |

### 1-D 행 더보기 메뉴

| 단계 | 자리 | 값 범위 | 그리는 화면 |
|---|---|---|---|
| 메뉴 | `RowActions.tsx:82-98` 줄 칸 안 absolute(`console-ui.ts:167` CUI_MENU z-30) · 줄마다 sticky 칸(`:142` CUI_TD_STICKY z-10) = 줄마다 쌓임 맥락 → 다음 줄 sticky 칸이 메뉴를 덮음 · 표 틀 `:133` CUI_PANEL overflow-hidden = 맨 아래 줄 메뉴 잘림(미검증 · 구현 첫 단계 미리보기 실측) | 위 줄 · 가운데 줄 · 맨 아래 줄 · 휴대폰 카드(CUI_CARDS) | 소비 `AlimtalkManagementSection:1139` · `BrandTemplateManagementSection:389 · 422` · `KakaoRcsPage:411 · 440` |
| 풀린 꼴 | `ZoneHeader.tsx:97-176` ZoneMoreMenu = 포털 + fixed + 자리 계산 + 닫기 규칙 | | 소비 MapJourneyCard · JourneyWorkspace · ZoneRowActions |

## 2. 결함 장부

| # | 결함 | 사슬 · 자리 | 고객이 겪는 일 |
|---|---|---|---|
| D1 | 행 메뉴가 다음 줄에 덮임 · 맨 아래 줄은 잘림(미검증) | 1-D | 메뉴 항목을 못 누름 |
| D2 ★ | 같은 꼴 떠 있는 메뉴 · 고르기 창 = 미리보기 하니스 실측 판정(버린 파일) | **결함 둘 → D1 CT 편입**: `SearchableSelect.tsx` 목록(창 몸통 안 absolute · `MinimumChargeModal` 목록 끝 614px > 몸통 589px · 25px 가려짐 · 소비 아홉 = CallbackCreateModal · UserCreateModal · MinimumChargeModal · `ImcProfileImportModal.tsx:203` · `DepositsTab.tsx:134` · `SendStatsTab.tsx:101` · `AgentChargePanel.tsx:574 · 740` · `CompanyScopePicker.tsx:76` = 공용에서 한 번에 닫음) · `TargetSendModal.tsx:675` 변수 메뉴 · 브랜드 링크 판(overflow-hidden 작성 카드 안에서 위로 펼침 · 높이 768 화면에서 카드 위로 잘림) / **정상(실측)**: `SendBar.tsx:222` · `DirectSendPanel.tsx:883` · `BrandPickMenu.tsx:120` · `AdminDashboard.tsx:2894 · 3229` · `AiLinePage.tsx:1247` = 잘림 · 덮임 없음 / `DmBuilderPage.tsx:1723` DmListRow = 부르는 곳 0(죽은 코드 · 대상 아님) | 마지막 항목을 못 누르거나 스크롤해야 보임 |
| C1 | 장면 힌트 칸이 값에 묶여 접힘 | 1-C · 같은 꼴 grep 2적중 중 `BrandMessageEditor.tsx:207` = 열림 값을 안 넘김(`:995` defaultOpen 없음) = 정상 | 지우면 칸이 사라져 다시 못 씀 |
| A1 | 만든 뒤 기준일 · 칸별 발송일을 그리는 화면 0 | 1-A 지도 · 시작 칸 · 칸 머리 | 언제 나가는지 모름 |
| A2 | 만들 때 칸에 「D-3」만 · 실제 날짜 0 | `DateAnchorJourneyBuilder.tsx:301` | 날짜를 손으로 셈(접수 질문) |
| A3 ★ | 날짜축 · 단발 칸이 작업판에서 간격 축으로 그려지고 초안 · 멈춤에서 간격 편집기로 고쳐짐 | `JourneyStepStudio.tsx:208 · 362-410` · 상세 `formatStepTiming` | 「시작하면 바로」로 보이고 고쳐도 발송 시각 그대로 |
| A4 | 기준일을 고칠 길 0 · 멈춤 안내 단추 「기준 날짜 정하기」가 날짜 칸 없는 시작 칸으로 감 | 기준일 쓰기 둘뿐 · `JourneyWorkspace.tsx:787` · `JourneyStartCard.tsx` | 반복 없는 여정은 다시 못 씀 · 날짜 오타를 못 고침 |
| A5 | 단발 예약 일시를 만든 뒤 그리는 화면 0 | 1-A 단발 | 예약이 언제인지 모름 |
| A6 ★ | 지난 기준일 · 지난 칸을 받음 → 지난 칸은 말없이 안 나가고 반복 없는 여정은 켜자마자 「보내기를 마쳤어요」 멈춤 | `journey-anchor-scheduler.ts:90-91 · 189-206` · 생성 검증 = 시각만(`journey-builder.ts:424`) · 켜기 검증 = 기준일 있음만(`journey-builder.ts:895`) | 켰는데 아무것도 안 나감 · 안내 0 |
| A7 ★ | 상세 · 목록 응답 anchor_date = 드라이버 Date → 화면이 그리면 하루 앞당겨짐(R16) | `getJourneyDetail` · `listJourneys` `SELECT *` | 지금은 그리는 화면 0 = 증상 0 · 이번에 그리므로 같이 닫음 |
| A8 ★ | 일정을 바꿔도 이미 잡힌 실행은 옛 시각 그대로 나가고 · 이번 회차에 나간 칸이 새 날짜로 다시 나감 | 지금도: 멈춘 날짜축 여정의 칸 시각(targetHourKst)은 고칠 수 있음(`journey-step-edit-policy.ts:45-52` 멈춤 = timing 열림) → 잡힌 실행 next_run_at 그대로 · 이번에 여는 기준일 · D-N 고치기는 다른 발송일 키라 다시 나감 | 화면 시각과 실제 발송 시각이 다름 · 같은 문자 두 번 |
| A9 ★ | 실행기가 잠금 밖에서 읽은 일정 · 칸으로 적재 · 회차 넘김 · 자동 멈춤을 쓴다(넘김 · 멈춤 UPDATE 는 상태 · start_kind 만 봄 · 칸 D-N · 칸 시각은 안 봄) | `journey-anchor-scheduler.ts:117-128 · 156-181 · 187-211` · 멈춘 여정 칸 시각 고치기가 지금도 열려 있어(A8) 지금도 생길 수 있고 · 이번에 기준일 · D-N 길을 열므로 같이 닫음(R12) | 새로 저장한 기준일을 실행기가 덮거나 옛 날짜로 보내거나 당일로 옮긴 칸을 남긴 채 멈춤 |
| A10 ★ | 단발 「넣음」 표식이 적재 때 찍힘(미래 예약 · 대상 0 도) · 들어간 수에 비교군 포함 → 이 값들을 「보냄」으로 쓰면 틀림 | `journey-anchor-scheduler.ts:331-370 · 408-431 · 446` | (지금 그리는 곳 0 · 이번 표시가 실행 상태 사실로만 그리게 설계) |
| B1 | 템플릿 활성 · 휴면 · 차단 저장 0 · 화면 0 | 1-B 운영 칸 없음 + 쓰기 셋이 block · dormant 안 읽음 | 휴면 템플릿이 「승인」으로 보임(접수) |
| B2 | (닫음 · 결함 아님) 판정 CT 가 R 을 막고 화면 두 벌이 R 을 「활성 대기 · 발송불가」로 표기 | `kakao-template-guard.ts:4-17` 06-10 실측 = 검수 APR · status R 템플릿 7300 전량 거부 · 같은 프로필 A = 1800 정상 → R 막음은 실측 근거가 있다(1판의 「명세와 다름」 판정 철회) · 명세 표기 「대기(발송전)」와 함께 M-1 에서 첫 발송 결과로 다시 본다(§8-1) | 표기 = 「대기(발송 전)」 · 정상 아님(§3-B) |
| B3 | 발신프로필 휴면 · 차단이 발송 판정 · 템플릿 화면에 없음 | 1-B 발신프로필 | 휴면 프로필 템플릿을 그대로 고름 |
| B4 | 템플릿 휴면 해제 단추 0 · 해제 라우트가 휴면 칸을 안 고침 | `routes/alimtalk.ts:2059-2075` | 휴면을 풀 길이 화면에 없음 |
| B5 ★ | 상태 쓰기 셋이 같은 SET · 칸 없음 처리를 따로 들고 있음 · 표기 두 벌 | 1-B (R1) | 고칠 때 한 곳이 빠지면 다시 갈림 |

## 3. 처방(결함마다 처방 · 소유 · 뿌리 · 계약 시험 · 원칙 세 칸)

### 3-D D1 · D2 떠 있는 메뉴

- **처방**: 프론트 공용 CT `components/common/FloatingMenu.tsx` 신설 = ZoneMoreMenu 의 메뉴 층(포털 · fixed · `place()` 자리 계산 · 아래 자리 없으면 위로 · 바깥 누름 · Esc · 메뉴 밖 스크롤 · 크기 바뀜에 닫힘)을 **코드 이동**. 키보드(1R #8 · 포털로 옮기면 DOM 순서상 다음 Tab 이 메뉴를 건너뜀) = 열 때 첫 항목에 포커스 · 위아래 화살표 = 항목 이동 · Esc · 첫 항목 Shift+Tab · 마지막 항목 Tab = 닫고 트리거로 포커스(옛 RowActions 의 「트리거 → 항목 → 다음 줄」 흐름을 같은 순서로 유지 · ZoneMoreMenu 도 같이 얻음 · 2R #8 = 마지막 항목 Tab 은 닫고 트리거에 포커스를 둔 뒤 기본 Tab 을 막지 않아 트리거 다음 요소(다음 줄)로 간다 = 옛 DOM 순서와 같음 · 첫 항목 Shift+Tab 은 닫고 트리거에 멈춤). ZoneMoreMenu · RowActions 둘 다 이 CT 만 부른다. CUI_MENU 에서 자리 클래스(absolute · right-0 · top-full · mt-1)를 빼고 겉모양만 남긴다. D2 에서 결함 판정된 곳 = 같은 CT(SearchableSelect = 목록 층만 같은 포털 자리 계산 · 바깥 누름 판정에 목록 층 포함 · 입력 포커스는 입력칸에 그대로).
- **소유** = `FloatingMenu.tsx:FloatingMenu`
- **뿌리** = 새 R114(떠 있는 메뉴를 줄 · 스크롤 칸 안에 그려 그 칸의 쌓임 맥락 · 잘림에 갇힌다).
- **계약 시험** `floating-menu-1201.test.ts`(백엔드 vitest 가 프론트 소스를 읽는 소스 계약): `role="menu"` 를 그리는 프론트 파일 전수(기계 추출) = FloatingMenu 를 부르거나 허용 목록(줄마다 실측 근거) · 같은 요소에 absolute 와 `role="menu"` 0 · ZoneHeader · RowActions 가 FloatingMenu import. 변이 = RowActions 옛 absolute 복원 · ZoneMoreMenu 인라인 복원 → 빨간불 둘. 키보드 · 겹침 = 프론트 시험 도구 0 → 미리보기 실측(여러 줄 표 · 맨 아래 줄 · 키보드만으로 열기 → 항목 이동 → 실행 · Esc 복귀)을 보고에 첨부.
- **원칙 세 칸**: ① 뿌리 = 쌓임 맥락 · 소유 FloatingMenu · CT 신설 · 소비처 8(RowActions 5 + ZoneMoreMenu 3) ② z-index 올리기 · sticky 빼기 = 다음 표 · 다른 맥락에서 다시 남(같은 접수가 다시 올 길) → 포털은 부모 맥락과 무관 = 다시 올 길 0 ③ grep `role="menu"` 6파일 · `absolute[^"]*top-full` 4 · CUI_MENU 1 → 접수 밖 판정(D2 · 실측 진행).

### 3-C C1 장면 힌트

- **처방**: `hintSection` 을 details 대신 늘 펼친 칸으로(같은 파일 LABEL · FIELD 꼴 · 「(선택)」 그대로).
- **소유** = `StudioMake.tsx:StudioMakeFields`(소비 두 화면이 같은 컴포넌트)
- **뿌리** = 새 R115(입력칸의 보임 · 열림을 그 칸 값에 묶는다).
- **계약 시험**: 프론트 소스 `<details` 의 `open=` 값에 `!!` · 값 식 0 · 장면 힌트 input 이 details 밖. 변이 = 옛 줄 복원 → 빨간불.
- **원칙 세 칸**: ① 소유 하나 · CT 이미 한 곳 ② 「값 있으면 열림」 판정 자체를 없앰 = 다시 올 길 0 ③ grep 2적중 · 결함 1 · 정상 1(근거 위).

### 3-A1 A1 · A2 · A5 · A6 · A7 · A10 일정 표시

- **처방**:
  1. 백엔드 CT `utils/journey-schedule.ts` 신설.
     - `anchorCycleVerdict(일정, facts, now)` = **회차 판정 한 곳**(2R #3 · #4): 저장 기준일에서 회차가 끝났나(마지막 발송일 < 오늘 · 마지막 발송일 = 메시지 칸마다 `computeAnchorStepRunAt(기준일, D-N, 칸 시각 ?? 여정 시각 ?? 10)` = 적재 후보와 같은 야간 보정 뒤 KST 날짜 중 가장 늦은 날 · 7R: 옛 `isAnchorCycleComplete(최소 D-N)` 은 보정 전 날짜라 밤 시각 칸(발송 창 끝 뒤 = 다음 날 아침으로 밀림)의 회차를 그 칸 발송일 0시에 끝냄 = 칸이 적재 창 전에 넘김 · 멈춤 = R116) → 안 끝남 = `run` · 끝남 + 반복 있음 = `roll`(`computeNextAnchor` 다음 기준일) · 끝남 + 반복 없음 + 이 여정 `active` 실행 0 = `done` · 끝남 + 반복 없음 + `active` 실행 남음 = `wait`. **실행기 회차 처리(§3-A3)가 이 함수로 넘김 · 멈춤 · 기다림을 정하고**, 미리보기 blocked · 생성 · 켜기 검증(멈춘 뒤 다시 켜기 포함) · 일정 고치기 판정이 같은 함수의 `done` 만 막는다(밤 경계로 다음 날 아침에 잡힌 D-0 이 남은 여정 = `wait` = 다시 켤 수 있음).
     - `anchorStepsOn(일정, 칸, 날)` = **그날 보낼 칸 한 곳**(8R): 저장 기준일 회차 + 반복이면 다음 회차들(`computeNextAnchor` · 그 회차의 가장 이른 발송일 ≤ 그날인 동안 · 400 상한)의 칸마다 보낼 때(`computeAnchorStepRunAt` · 위와 같은 식 · 야간 보정 뒤)가 그날(KST)인 것 = (칸 · 보낼 때 · 회차 기준일). 같은 칸이 두 회차에서 같은 날일 수 없다(기준일이 다르면 발송일이 다름) = 표식 (여정 · 칸 · 발송일) 그대로 한 번. 실행기 적재 후보(그날 칸 중 `anchorDispatchDue` 참) · 적재 잠금 안 재확인 · 오늘 표식 조회가 같은 함수 = **적재가 넘김 시점에 매이지 않는다** · 화면 칸 시각 · 다음 발송 · 고치기 판정 = 칸마다 실행기가 보낼 다음 때 `nextStepSends`(닿을 회차부터 같은 회차 되풀이 · 그 칸 보낼 날이 처음 오늘 이후가 되는 회차 = anchorStepsOn 이 그날 고르는 회차 · 회차 번호 = 넘김 수 + 앞선 수 · 구현 2R) · 다음 회차(겹침)까지 보는 것은 표식에 회차 번호를 적을 수 있을 때만(C170-DDL-2 칸 준비 · 10R · 12판) = 번호 없는(NULL) 표식은 늘 저장 기준일 회차 것 · 칸 없음 = 저장 기준일 한 회차(옛 동작) · 실행기 후보 · 적재 재확인 · 화면 · 오늘 표식 조회가 같은 칸 준비 값(`loadScheduleFacts` 가 실어 줌)(6R · 7R · 8R 의 뿌리 = 후보를 저장 기준일 한 회차로만 뽑아 넘김 시점이 그날 칸을 정함 · 회차 판정은 넘김 · 멈춤만 정한다).
     - `journeyScheduleView(일정, facts, now)`(순수 · 실행기 함수만 부른다):
       - 실제 기준일 = 판정이 `roll` 이면 넘긴 날(실행기 넘김과 같은 함수) · 아니면 저장 기준일.
       - 칸마다 보낼 때 = `computeAnchorStepRunAt(실제 기준일, D-N, 칸 시각 ?? 여정 시각 ?? 10)` · 발송일 = 그 KST 날짜 · 글자 「12/1(화) 10시」(올해가 아니면 연도) · 오늘 칸 = `anchorStepsOn(실제 기준일, 칸, 오늘)`(겹친 다음 회차의 오늘 칸도 오늘 · 8R).
       - 칸 상태 = 사실만: 그 칸 잡힌 실행(`active` · `paused` · current_step_order = 칸 순번 − 1)이 있으면 **「{가장 이른 next_run_at} 발송 대기」** · 발송일 = 오늘이고 그날 넣음 표식 · 잡힌 실행이 없으면 → 켜기 전 = 「오늘 켜면 {실행기 적재 식 시각} 보내요」(실행기 `:245` 와 같은 식 = 칸 시각이 지났으면 `sendableAt(now, 밤 예외 칸)`) · 켜짐이고 실행기 적재 창 전(지금 < 칸 시각 − 2시간 · `anchorDispatchDue` 거짓) = 「{칸 시각} 보내요」 · 켜짐이고 적재 창 안 = **「보낼 고객을 확인하고 있어요(없으면 보내지 않아요)」**(실행기는 대상 0 을 DB 에 안 남겨 서버가 0 인지 아직인지 모른다 · 3R #3 · 단정 0) · 발송일 = 오늘이고 그날 표식 있음 + 잡힌 실행 0 = 「오늘 처리했어요」 · 발송일 < 오늘 = 지남(켜기 전이면 「지난 날짜라 보내지 않아요」) · > 오늘 = 앞으로. 「보냄」 단정 0.
       - 다음 발송(2R #6 · 3R #3) = 확정된 것만: 잡힌 실행 시각 · 오늘 적재 창 전 칸 시각 · 오늘 뒤 칸 시각 중 가장 이른 것(오늘 이미 넣은 칸 = 표식으로 뺌 · 「확인하고 있어요」 칸 = 후보 아님 · 확정 후보가 없고 확인 중 칸만 있으면 카드 글자 = 「오늘 {시각} 보낼 고객 확인 중」).
       - 단발(2R #4 · A10) = 사실로: 켜기 전 = 예약 시각(없거나 지났으면 「켜면 바로 보내요」) · 잡힌 실행(`active` · `paused`) 있음 = 「{가장 이른 next_run_at} 보낼 예정」 · 넣음 표식 있고 잡힌 실행 0 → 비교군 아닌 실행 > 0 = 「발송 처리를 마쳤어요 · 결과는 발송 결과에서 봐요」 · 비교군 실행만 = 「모든 대상이 비교군이라 보내지 않았어요」 · 실행 0 = 「보낼 고객이 없어 보내지 않았어요」 · 켜졌는데 표식 없음(회복 대기) = 「{예약 시각} 보낼 예정」. 들어간 수(stats_total_entered · 비교군 포함)는 판정에 쓰지 않는다. 표식 칸 준비 판정 = 실행기와 같은 `oneShotColumnsReady`.
       - 기준일은 `anchor_date::text` 만 받는다(R16 · 글자 아닌 값 = 오류).
     - `loadScheduleFacts(run, journeyIds, todayKst)` = 날짜축 · 단발 여정 id 만 모아 실행 표 한 번 + 넣음 표식 표 한 번: 여정 · current_step_order 별 `active` 수 · `active`+`paused` 수 · 가장 이른 next_run_at · 상태별 수(비교군 `holdout` · 그 밖) · 오늘 표식 있는 칸 id(오늘 칸 = `anchorStepsOn` · 색인 idx_journey_executions_journey_status · journey_anchor_dispatch PK 앞부분 · 보는 사람 범위 없이 = 예약은 여정 하나에 하나). 지도 · 상세 · 켜기 검증 · 고치기 판정 · 실행기 회차 처리가 같은 함수(실행기 · 고치기는 잠금 안 연결로 부름).
  2. 실어 보내는 곳: 지도 `MapJourney.schedule`(`:596` SELECT 에 anchor 넷 · 단발 예약 · 넣음 표식(칸 준비일 때) · `:622` 칸 SELECT 에 channel · alimtalk_next_type(밤 예외 판정 · anchor_offset_days · target_hour_kst 는 이미 읽음) · facts = 날짜축 · 단발 여정이 없으면 조회 0) · 상세 `journey.schedule`(getJourneyDetail 에 `anchor_date::text` 별칭 · 같은 facts) · 만들기 전 = 새 주소 `POST /api/ai/operator/journeys/schedule-preview`(같은 CT · facts 없음 = 켜기 전 규칙 · 저장 0).
  3. 화면(그리기만 · 날짜 산수 0): 빌더 요약 단추 이름 「기준 날짜 · 발송 시각」 · 칸 줄 「D-3 · 12/1(화) 10시 발송」 + 안내 한 줄 · blocked 면 [다음: 흐름 검토] 잠그고 그 문구(서버 미리보기 응답의 blocked 그대로). 지도 카드 「기준일 12/4(금) · 다음 발송 12/1(화) 10시」 / 단발 상태 글자. 시작 칸 = 기준 날짜 · 시각 · 반복 + 칸별 발송일 표(상태 칩: 발송 대기 · 오늘 · 지남 · 앞으로). 칸 머리 = 「기준일 3일 전 · 12/1(화) 10시」 / 단발 「예약한 때 12/3(목) 14시」.
  4. `done` 을 막는 곳 = 미리보기 blocked(빌더 잠금) · 생성(`createJourney`) · 켜기 검증(`activationBlockCore`) · 일정을 바꾸는 옵션 저장 · 칸 저장(§3-A2) = 같은 함수 · 같은 문구 「정한 날짜가 모두 지나 보낼 문자가 없어요. 기준 날짜를 다시 골라 주세요.」 · 400.
- **소유** = `journey-schedule.ts:anchorCycleVerdict`(회차 넘김 · 멈춤) · `anchorStepsOn`(그날 칸) · `journeyScheduleView`(표시) · 보낼 때 · 넘김 · 끝남 = `send-time-util.ts` 실행기 함수 그대로.
- **뿌리** = R56(서버가 정한 값을 화면이 안 그림) · 새 R116(실행기가 쓰는 시간 축과 다른 축으로 칸 시점을 그리고 고친다) · A7 = R16.
- **계약 시험** `journey-schedule-1201.test.ts`: ⓪ 회차 끝 = 밤 시각 D-0(기준 12/5 · 21시 → 12/6 아침) 반복 · 반복 없는 여정 각각: 12/6 0시 30분 · 아침 = `run` · 12/7 = `roll` / `done`(active 0) · 밤 칸 없는 여정 = 옛 `isAnchorCycleComplete(최소 D-N)` 와 같은 날(7R) · 그날 칸 = 말일 반복 기준 2027-01-31 · D-0 21시 · D-27 10시 → 2/1 = 옛 회차 D-0(2/1 아침) + 다음 회차(2/28) D-27(2/1 10시) 둘 · 겹침 없는 여정 = 저장 기준일 회차 칸만(8R) ① 순수 = 접수 사례(기준 2026-12-04 · D-3 · 10시 → 「12/1(화) 10시」) · 월 경계 · 지난 칸 · 오늘 칸(켜기 전 · 칸 시각 지남 = `sendableAt` · 켜짐 + 적재 창 전 = 칸 시각 · 다음 발송 후보 · 켜짐 + 적재 창 안 + 표식 · 잡힌 실행 0 = 「보낼 고객을 확인하고 있어요」 · 다음 발송 후보 아님 · 표식 있음 = 빠짐) · 반복 셋(roll) · 반복 없음 다 지남 = done · **다 지남 + active 실행 남음 = wait(막지 않음)** · 잡힌 실행 있음 = 그 시각 · 단발 여섯 상태(**비교군만 = 「보내지 않았어요」**) ② 실행기 대조 = 같은 입력 표를 실행기 판정(`anchorDispatchDue` · `computeAnchorStepRunAt`)과 CT 에 넣어 같은 발송일 · 같은 시각 ③ 소스 = 백엔드에서 anchor_date 를 읽는 SELECT 전수(기계 추출) `::text` 또는 쓰기 · 프론트 소스에 기준일로 날짜를 계산하는 식 0 · 「보낼 칸 0」 문구를 내는 자리 = CT 하나 · 실행기 회차 처리가 `anchorCycleVerdict` 를 부르고 회차 판정 인라인 0 ④ `JourneyStepStudio` 가 날짜축 · 단발이면 간격 편집기를 안 그림 ⑤ 실 PG = 지도 · 상세 응답의 schedule(잡힌 실행 시각 · 오늘 창 안 미적재 칸 = 확인 중) · 켜기 검증 done 막음 / wait 통과(자정 전 적재 → 멈춤 → 자정 뒤 다시 켜기). 변이 넷.
- **원칙 세 칸**: ① CT 신설 · 소비처 9(빌더 · 지도 카드 · 시작 칸 · 칸 머리 · 칸 편집기 · 생성 · 켜기 · 고치기 판정 · 실행기 회차 처리) ② 화면마다 날짜 산수 · 게이트마다 「지났나」 판정 붙이기 = 땜질 → 회차 판정 한 함수를 실행기와 게이트가 같이 부름 · 화면은 글자만 · 상태는 잡힌 실행 · 표식 · 실행 상태 사실로만 ③ grep `anchor_date` 백엔드 12줄 · 프론트 기준일 · 발송일 그림 0 · 단발 그림 0 · 칸 시점 문구 소유 둘(`formatStepTiming` · `journey-graph.ts:175`) 중 지도 쪽은 이미 「기준일 N일 전」(정상) · 상세 쪽이 결함(A3) · 회차 판정 입구 = 실행기 · 생성 · 켜기 · 고치기 넷.

### 3-A2 A3 · A4 · A8 고치는 길

- **처방**:
  1. 칸 시점: 날짜축 칸의 「보내는 때」 = D-N 숫자(0 ~ 365 정수) + 시각(창 안만 · `anchorSendHourIssue`) · 저장 = 기존 칸 저장 몸통(`applyStepPatchInLock`)이 anchorOffsetDays · targetHourKst 를 받음 · `STEP_EDIT_KEYS.timing` 에 anchorOffsetDays(사전검사 표식 지킴 · 정책 그대로 = 초안 · 멈춤만 · 켜짐 잠금) · 단발 칸 = 시점 편집 0.
  2. 여정 일정: 옵션 저장(`routes/ai.ts:3962` · 계보 잠금 + 행 잠금 안)에 anchorDate · anchorHourKst · anchorRecurrence · anchorRecurrenceDay(날짜축) · oneShotScheduledAt(단발 · **초안만** · 지금 뒤 시각 · 켜면 그 시각으로 실행이 바로 잡혀(`dispatchOneShotJourney`) 고칠 수 없다 · 켜진 뒤 = 시작 칸에 그 이유 한 줄). 값 검증 = 생성과 같은 함수(날짜 꼴 · `anchorSendHourIssue` · `normalizeAnchorRecurrence`). 확인값 confirmResend = `OPTION_META_KEYS`(값 아님) · 일정 키 = `OPTION_KEEP_KEYS`(날짜 · 시각은 사전검사가 보는 글 · 대상과 무관 = 표식 지킴). 기존 끝남 거절 · 켜짐 새 모양 거절 · dryRun 응답 그대로.
  3. 판정 = `journey-schedule.ts:scheduleChangeVerdict(옛 일정, 새 일정, facts, 칸 이력, confirmResend, now)` 한 곳 · 옵션 저장 · 칸 저장이 잠금 안에서 부른다(R12):
     - **바뀐 칸 = 옛 일정 · 새 일정으로 계산한 칸 발송 시각이 다른 칸**(옵션 저장 · 칸 저장 같은 규칙 · 2R #5). 바뀐 칸 0 = 새 판정 0(다른 옵션만 저장하는 요청 · 같은 값 저장을 새로 막지 않는다).
     - 새 일정의 `anchorCycleVerdict` = `done` → 400 ANCHOR_ALL_PAST.
     - **바뀐 칸**에 잡힌 실행(`active` · `paused` · current_step_order = 칸 순번 − 1)이 있음 = 409 ANCHOR_QUEUE_PENDING 「{그 칸 가장 이른 잡힌 시각} 보낼 문자가 이미 준비돼 있어 지금은 이 칸 일정을 바꿀 수 없어요. 그 발송이 끝난 뒤 바꿔 주세요.」(잡힌 실행은 옛 시각 그대로 나간다 · 다른 칸 실행은 보지 않는다 · 2R #5).
     - **다시 나감 = 이번 회차 칸 이력으로**(2R #2 · 3R #1): 이번 회차 = **칸마다 표식에 적힌 회차 번호(`journey_anchor_dispatch.anchor_cycle` · C170-DDL-2) = 새 일정에서 그 칸이 다음에 나갈 회차 번호(`journeys.anchor_cycle_seq` + 새 일정의 넘김 수 + 겹친 회차 앞선 수 · `nextStepSends` · 구현 2R #1 · 옛 일정 회차 하나로 거르면 멈춘 반복 여정의 기준일을 넘김 전으로 옮기거나 겹친 다음 회차 칸을 옮길 때 표식을 놓쳤다)인 표식**(12판 · 구현 1R #1 · 적재 문장이 저장 번호 + `anchorStepsOn` 의 ahead 를 적는다 = 표식의 회차는 적을 때 정해진 사실 · 시각 · 날짜 · 기준일로 짐작하지 않는다 · 번호는 실행기 넘김만 올린다 = **사람이 기준일 · D-N 을 몇 번 고쳐도 이번 회차 표식이 남는다**(10 · 11판 「표식 기준일 = 지금 기준일」은 12/10 → 12/9 → 12/15 처럼 두 번 고치면 표식을 잃었다 · 2 · 3판의 「일정에서 끌어낸 창」도 고치기로 창이 움직여 표식이 빠졌다 · 3R 반례 D-9 → D-8 → D-5) · 다음 회차 칸을 넘기기 전에 넣어도(8R 겹치는 회차) 번호가 하나 앞 · 같은 날 넘김(D-3 을 12/1 에 보낸 뒤 같은 날 D-4 로 고쳐 12/1 에 넘김 · 4R #1)도 번호가 갈린다). 번호 칸 전에 넣은 표식(값 NULL · DDL 전 적재 · 그때는 겹친 다음 회차를 넣지 않음 · §3-A1 · 10R) = 번호 0 회차 것(DDL 전 넘김은 번호를 올리지 않았다 · 그보다 앞 회차 표식이 섞이면 확인이 더 뜰 뿐 · 안전 쪽) · DDL 뒤 첫 넘김 = 번호 1 = NULL 표식은 옛 회차. 칸 없음(DDL 전) = 그 여정 표식 전부가 이번 회차(확인이 더 뜰 뿐 · 안전 쪽). 칸마다 표식이 있는 회차 하나하나에서 옛 · 새 일정의 그 회차 발송 때를 대조해 이번 고침으로 바뀌었고 새 발송일이 오늘 이후이며 그 칸이 이미 나간 날(어느 회차든 · 실행기 중복 막기 열쇠 = 칸 · 발송일 · 그날 적재돼도 실행기가 건너뜀 · 구현 4R)이 아니면 = 409 ANCHOR_RESEND_CONFIRM(구현 3R · 다음 발송 회차 하나만 보면 첫 발송 시각이 같은 고침 · 다음 회차에 먼저 나간 칸을 놓쳤다 · 그 회차 발송 때가 이번 고침과 무관하게 그대로면 묻지 않는다 = 앞서 확인해 저장한 다시 나감을 또 묻지 않음 · 회차 = 표식 번호 − 저장 번호 − 그 일정 넘김 수 · 닿을 회차보다 앞 = 다시 안 나감) + 칸 목록(「D-3 · 12/1(화)에 보냈어요 → 12/3(목) 10시에 다시 보내요」) · 확인 = 409 가 준 열쇠(칸 id@새 발송일 · 12판 · 구현 1R #2) 목록 `confirmResend` · 409 목록 열쇠가 다 있어야 저장 · 없는 줄만 다시 409(참 거짓 확인은 받지 않는다 = 확인하지 않은 칸 · 날이 같이 저장되지 않는다). **여정 상태와 무관**(초안 = 표식 0 이라 늘 통과 · 멈춤 → 고침 → 다시 켜기도 같은 확인).
     - dryRun = 같은 판정을 돌려줌(저장 0).
  4. 멈춤 단추 「기준 날짜 정하기」 = 시작 칸 기준 날짜 칸으로(edit_callback 의 `data-fix-target` 꼴 · `data-fix-target="anchor"`).
  5. 켜짐 정책 문구(`journey-step-edit-policy.ts:60`)를 실제 길과 맞춤(「켜진 여정은 문안을 바로 고쳐요. 기준 날짜 · 시각은 시작 칸에서 바꾸고, 칸의 며칠 전 · 시각은 멈춘 뒤 바꿔요.」 · §8-2 가 = 켜진 채 기준일 변경 허용).
- **소유** = `journey-schedule.ts:scheduleChangeVerdict`(칸 시점 저장 몸통 = `journey-builder.ts:applyStepPatchInLock` · 옵션 저장 = `routes/ai.ts` 옵션 PATCH 가 부름)
- **뿌리** = R56(안내 속 단추 실재) · R116 · R12.
- **계약 시험**: 멈춤 사유 fix 마다 화면이 가는 자리에 그 칸이 있음(edit_options 기준 날짜 → `data-fix-target="anchor"`) · 순수 = 바뀐 칸 0 통과 · 다 지남 400 · 바뀐 칸 잡힌 실행 409 · **다른 칸에만 잡힌 실행 = 통과** · 다시 나감 409 → 확인 통과 · 같은 발송일 = 확인 0 · **지난 날짜 경유 두 번 옮김(D-3 → D-4 → D-1 · 3R 반례 기준 12/10 · D-9 표식 12/1 · 12/4 에 D-8 → D-5) = 둘째 저장 409** · 반복 여정 넘긴 뒤 앞 회차 표식 = 확인 0 · **같은 날 넘김(12/1 D-3 보냄 → 같은 날 D-4 로 고쳐 12/1 넘김) 뒤 새 회차 칸 고치기 = 확인 0**(4R #1) · 실 PG = 켜진 날짜축 여정 D-3 표식 있음 → 기준일 변경 확인 없이 409 · 확인 = 저장 · 바뀐 칸 잡힌 실행 409 · 멈춘 여정도 같은 확인 · 초안 = 바로 · 다른 옵션만 저장 = 지금과 같음 · 칸 D-N 고치기 = 같은 판정. 변이 넷.
- **원칙 세 칸**: ① 일정 쓰기 = 생성 · 회차 넘김 · 옵션 저장 · 칸 저장 넷 · 판정 한 곳 · 바뀐 칸 규칙 하나 ② 「날짜 칸 하나 더」가 아니라 잡힌 실행 · 칸 이력 판정까지 = 같은 접수(날짜를 고쳤더니 옛 시각에 · 두 번 감)가 다시 올 길 0 ③ 같은 꼴 = 멈춘 여정 칸 시각 고치기(지금도 열림 · A8) · 단발 예약 일시 고치기 · 칸 D-N 고치기 같은 판정.

### 3-A3 A9 실행기 판정 = 잠금 안 새 값으로

- **처방**(2R #1 · 1R 처방 「읽은 일정 묶음 비교 조각」 삭제 = 덧댐을 걷음 · 6판): 잠금 밖에서 읽은 회차 값은 **건너뛰기(아직 아님 · 대상 0 기억 · 이미 넣음 · 첫 0 셈)에만** 쓰고(지금 그대로 · 잠금 대기 0), **쓰기 셋(적재 · 넘김 · 멈춤)은 잠금 안에서 새로 읽은 값으로 다시 판정**한다. 건너뛰기가 옛 값일 수 있는 틈(4R #2 · 그날 마지막 판정 뒤 들어온 고치기 = 경합이든 23시 45분 고치기든 같은 꼴)은 **고치기 · 켜기 뒤 그 여정을 바로 한 번 판정**해 닫는다 = 그날 마지막 판정이 늘 마지막 고치기 뒤에 있다(5판처럼 판정 시점을 잠금으로 옮기면 경계만 움직이고 칸마다 잠금 대기가 생겼다 · 5R #3).
  - 새로 읽기 = `readAnchorScheduleLocked(run, journeyId, mode)` 한 곳: 여정 행(상태 · start_kind · 기준일 `::text` · 반복 · 반복 날 · 여정 시각 · **대상 조건 trigger_filters · 상한 threshold_recipients_per_step** · 3R #2)을 `mode` 행 잠금으로 읽고 이어서 메시지 칸(id · 순번 · D-N · 칸 시각 · channel · alimtalk_next_type)을 읽는다. 켜짐 · 날짜축이 아니면 null. (보는 사람 범위 · 수신 동의 기준 = 만든 사람 `created_by` = 옵션 저장이 안 바꾸는 값 · 그대로.)
  - 적재(`dispatchAnchorStep(여정, 칸, runAt, sendDate, now)` = **인자 꼴 그대로** · 넘긴 값 = 후보 · 5R #4) = 계보 잠금(`lockEntryIfActive` 그대로) → `mode = 'key share'`(여정 행 FOR KEY SHARE = 사람 고치기의 FOR UPDATE(옵션 저장 · 칸 저장 · 켜기)와만 줄 서고 실행 통계 UPDATE 와는 안 부딪힘) → 새 값의 `anchorStepsOn(새 일정, 새 칸, 후보 발송일)` 에 그 칸이 없거나 · 있는 칸의 `anchorDispatchDue(새 runAt, now)` 가 거짓이면 ROLLBACK `stale`(후보와 같은 함수 · 겹친 다음 회차 칸도 같은 판정 · 8R)(기억 0 · 고친 쪽의 바로 판정 · 다음 회차가 새 값으로) → 그날 표식 다시 확인(지금 그대로) → **상한 정함** = 새 대상 조건으로 상한 + 1 셈 · 0 = 새 값 열쇠로 기억 · 넘음 = 멈춤 · **넣을 대상 = 센 id 그대로**(지금 그대로 · 셈 뒤 고객이 늘어도 상한을 넘겨 넣지 않음 · 5R #1) / **안 정함** = 넣기 한 문장이 새 대상 조건으로 전원(지금 그대로) · **nextRunAt = 지금 식 그대로 새 값에**(지금 ≥ 새 runAt 이면 `sendableAt(지금, isNightExemptStep(새 칸 channel · alimtalk_next_type))` · 아니면 새 runAt · 5R #2) · 표식 회차 기준일 = 잠금 안 `anchorStepsOn` 이 낸 그 칸의 회차 기준일(§3-A2 · 9R · 칸이 있을 때만 · `created_at` 은 지금처럼 기본값).
  - 잠금 앞 빠른 길(아직 아님 · 대상 0 기억 · 이미 넣음 · 「대상 0 이면 잠금도 안 잡음」 첫 셈) = **지금 그대로**(잠금 대기 0 · 5R #3) · 대상 0 기억 열쇠 = **(발송일 · 대상 조건 JSON 글 · 상한) = 그 셈에 쓴 값**(3R #2 · 옵션 저장이 대상 조건 · 상한을 바꾸면 열쇠가 달라져 다시 셈).
  - 바로 판정 = `runAnchorJourneyNow(여정 id)`(실행기 회차와 같은 여정 하나 처리 = 아래 처리 순서 그대로 = 회차 처리 → 후보 다시 읽기 → 칸마다 위 적재) · 부르는 곳 = 켜기 CT(`journey-activation.ts` 켜기 성공 뒤 · 날짜축만) · 옵션 저장(켜진 날짜축 · 커밋 뒤) · 응답을 막지 않음(기다리지 않고 부름 · 실패 = 로그 · 다음 30분 회차가 다시) · 실행기 회차와 겹쳐도 적재 = 잠금 안 표식 재확인 · 넘김 · 멈춤 = 잠금 안 판정으로 한 번만. 시작 칸 「오늘 켜면 {시각}에 보내요」가 그대로 맞는다(켜자마자 판정 · 23시 45분 켜기도). 그날 마지막 판정 뒤 = 고치기 · 켜기가 없으면 판정할 것이 없다(날짜 발송 = 그날 대상). 바로 판정이 일시 오류로 실패 = 로그(이론 사례 · 저장 직후 같은 DB · 재시도 장치 두지 않음 · 6R).
  - **처리 순서 = 회차 처리 먼저 · 칸 적재 다음**(`processAnchorJourney` · 정기 회차 · 바로 판정 같은 함수 · 6R #1): 회차 처리(roll 이면 같은 호출에서 roll 이 아닐 때까지 되풀이 · 400 번 상한 · done 이면 끝) → 넘긴 뒤 값으로 후보 다시 읽기(`anchorStepsOn(일정, 칸, 오늘)` 중 적재 창 안 = 저장 기준일 회차 + 겹치는 다음 회차 · 8R) → 후보마다 적재. 넘김은 옛 회차 마지막 발송일 < 오늘(`anchorCycleVerdict` · 마지막 발송일 = 적재 후보와 같은 야간 보정 뒤 날짜 · 7R)일 때만이라 옛 회차에 오늘 칸이 없다(밤 시각 D-0 이 다음 날 아침으로 밀린 회차도 그 아침 날이 마지막 발송일 = 그날은 `run` · 옛 칸 적재 → 다음 날 넘김 · 멈춤 · 그날 다음 회차의 이른 칸도 `anchorStepsOn` 후보라 같은 날 둘 다 · 8R) = 순서를 바꿔도 옛 칸을 빠뜨리지 않고, 넘긴 날 새 회차의 오늘 칸을 같은 호출에서 넣는다(옛: 칸 적재 → 넘김 = 새 회차 오늘 칸은 다음 회차 · 그날 마지막 회차나 23시 45분 켜기의 넘김이면 그날 누락).
  - 회차 처리 = 새 트랜잭션 · 계보 잠금 + `mode = 'update'` + `loadScheduleFacts`(같은 연결) → `anchorCycleVerdict` → `roll` = 다음 기준일 UPDATE(+ 회차 번호 칸 += 넘긴 회차 수 · 칸이 있을 때만 · §3-A2 · 12판) · `done` = 멈춤 UPDATE · `wait` · `run` = 쓰기 0. 판정 · 쓰기가 같은 트랜잭션 = 칸 저장 · 옵션 저장이 끝난 뒤의 칸 · 기준일로만 넘기거나 멈춘다.
  - 잠금 순서 = 계보 → 여정 행(옵션 저장 · 켜기와 같음) · 칸 저장 = 행만(계보 안 잡음) → 기다림 순환 0.
- **소유** = `journey-anchor-scheduler.ts:readAnchorScheduleLocked`(새 값) · `dispatchAnchorStep`(적재) · `runAnchorJourneyNow`(바로 판정) · 판정 = `journey-schedule.ts:anchorCycleVerdict`
- **뿌리** = R12(잠금 밖에서 읽은 판정으로 쓰기).
- **동작 같음 근거**: 건너뛰기 = 지금 코드 그대로. 고치는 요청이 겹치지 않으면 잠금 안 새 값 = 잠금 밖 읽은 값 → 같은 판정 · 같은 쓰기(`wait` = 지금 `NOT EXISTS active` 조건과 같은 결과 · 상한 = 센 id · 밤 이월 식 같음). 바뀌는 것 = 고치기와 겹친 순간 줄 서기 · 켜기 · 옵션 저장 뒤 30분을 기다리지 않음 · 넘기는 날 새 회차 오늘 칸이 같은 회차에 나감(옛: 30분 뒤 회차 · 넘긴 회차가 그날 마지막이면 안 나감) · 회차 끝 날짜 = 밤 시각 칸이 없는 여정(2026-10-25 뒤 저장 = 시각이 발송 창 안만 받음 · `anchorSendHourIssue`)은 보정 전후 날짜가 같아 넘김 · 멈춤 날 그대로 · 밤 시각 칸(10-25 전 저장)이 남은 여정만 넘김 · 멈춤이 그 칸의 밀린 발송일 다음 날로(옛: 밀린 날 0시 회차에 넘김 · 멈춤 = 그 칸이 적재 창 전에 회차가 끝나 안 나감 · `anchorSendHourIssue` 주석의 그 누락 · 7R) · 그날 칸 = 회차가 겹치지 않는 여정은 저장 기준일 한 회차 칸 = 지금과 같음 · 겹치는 여정(다음 회차 이른 칸의 발송일 ≤ 옛 회차 마지막 발송일 · 예 말일 반복 + D-27 이상)만 다음 회차 이른 칸이 그 날짜에 나감(옛: 넘김 전이라 후보가 아니어서 안 나감 = 누락 · 8R). 멈춘 여정 칸 시각 고치기는 지금도 열려 있어(A8) 지금도 생길 수 있는 엇갈림을 같이 닫는다(1판 「조건이 늘 참」 문장 철회).
- **계약 시험**: 실 PG = ㉮ 실행기 후보 읽기 → 멈춤 → 마지막 칸 D-1 → D-0 → 다시 켜기 → 회차 처리 = 새 칸 기준(넘김 0행 · 멈춤 0행 · 각각) ㉯ 후보 읽은 뒤 칸 D-N 변경(발송일이 바뀜) → 적재 = `stale` · 표식 0 · 실행 0 ㉰ 후보 읽은 뒤 상한을 낮춤 → 적재 = 새 상한으로 멈춤 · 대상 조건을 좁힘 → 새 조건 대상만 · **상한 정함 = 센 id 그대로**(셈 뒤 고객 추가 → 넣은 수 = 센 수) ㉱ 대상 0 기억 뒤 조건을 넓힘 → 다음 회차에 다시 셈 ㉲ **마지막 판정 뒤 고치기**(4R #2): 후보가 옛 조건으로 0 을 기억한 뒤 대상 조건을 넓히는 옵션 저장 → 그 저장의 바로 판정이 새 열쇠로 셈 · 적재 / 그날 회차가 다 지난 뒤(23시 45분) 켜기 → 바로 판정으로 적재 / **밤 시각 D-0(이전 저장 21시) 반복 · 반복 없는 여정: 밀린 날 0시 30분 회차 = 넘김 · 멈춤 0 · 그날 적재 창 회차 = 옛 칸 적재 1번 · 다음 날 회차 = 넘김 / 멈춤**(7R) / **겹치는 회차(말일 반복 1/31 · D-0 21시 · D-27 10시): 2/1 적재 창 회차 = 두 칸 각각 적재 한 번 · 같은 날 다시 돌려도 0 · 2/2 회차 = 2/28 로 넘김 · 적재 0**(8R) / **23시 45분 지난 기준일 반복 여정 다시 켜기 · 새 기준일의 오늘 칸 있음 → 같은 바로 판정이 넘긴 뒤 그 칸 적재**(6R #1) · 정기 회차도 넘긴 날 새 회차 오늘 칸을 같은 회차에 적재 ㉳ 넘김 = 회차 번호 + 넘긴 회차 수 · 적재 표식 회차 번호 = 저장 번호 + 그 칸 회차의 앞선 수(겹치는 다음 회차 칸 = +1) · **기준일 두 번 고치기(D-9 12/1 나감 · 12/10 → 12/9 → 12/15) = 둘째 고침 409 재발송 확인 · 다른 칸 · 다른 날 열쇠 = 확인 아님**(12판 · 구현 1R #1 · #2) · **2/1 겹치는 회차 적재(옛 회차 D-0 · 2/28 회차 D-27) → 2/2 넘김 → 2/28 회차 D-27 을 D-25 로 고치기 = 409 재발송 확인(확인 전 저장 0) · 같은 판정에서 옛 회차 D-0 표식은 이번 회차 아님**(9R) · 기준일 NULL 표식 = 넘기기 전 = 이번 회차 · 넘긴 뒤 = 아님 · **칸 없음(DDL 전) 2/1 = 옛 회차 D-0 만 적재 · 다음 회차 D-27 적재 0(옛 동작) → DDL → 2/2 첫 넘김 → NULL 표식(옛 회차 D-0) = 이번 회차 아님 · 2/28 회차 D-27 을 D-25 로 = 확인 없음(이번 회차 표식 0 · 그 칸은 아직 안 나감)**(10R) ㉴ nextRunAt = 밤늦게 처음 적재한 문자 칸 = `sendableAt` 다음 아침 · 밤 예외 알림톡 칸 = 그 시각 ㉵ 고치기 없음 = 지금과 같은 결과(적재 수 · 넘김 · 멈춤) · 기존 직접 호출 시험(`journey-anchor-paging-1101` 등) = 인자 꼴 그대로 · 픽스처 칸에 D-N · 기준일을 넣어 같은 검증(2칸 시험 = 둘째 칸 픽스처 발송일 11/3 · 둘째 호출 후보 runAt · sendDate 11/3 · now = 11/3 적재 창 안 · 첫 칸 실행 진행 중 그대로 총 14 · 6R #2) · 소스 = 적재 INSERT · 실행기 journeys UPDATE(넘김 · 멈춤)가 `readAnchorScheduleLocked` 뒤에만 · 켜기 CT · 옵션 저장이 커밋 뒤 `runAnchorJourneyNow` 를 부름 · `processAnchorJourney` 안 회차 처리가 칸 적재보다 앞(기계 추출). 변이 = 새로 읽기 빼기 · 바로 판정 빼기 · 상한 넣기를 새 조건 전원으로 → 빨간불.
- **원칙 세 칸**: ① 쓰기 셋의 판정 = 새로 읽기 하나 + 회차 판정 하나 · 고친 뒤 판정 = 바로 판정 하나 ② 「조건 하나 더」 · 「잠금 하나 더」가 아니라 쓰기는 고치기와 같은 잠금 안 새 값 · 마지막 고치기 뒤 판정은 고치는 쪽이 부름 = 엇갈림 · 누락이 다시 올 길 0 ③ 같은 꼴 = 단발 적재(켜기 전만 고침 · 켜기가 이미 적재를 부름 · 켜진 뒤 일정 쓰기 0 = 엇갈림 없음 · 근거로 닫음).

### 3-B B1 · B3 ~ B5 알림톡 외부 상태

- **처방**:
  1. DDL C170-DDL-1(§5) = `kakao_templates` 칸 셋 · **새 코드 배포 뒤**.
  2. CT `utils/kakao-template-state.ts` 신설.
     - 쓰기 = `imcTemplateStateOf(item)`(명세 칸 → { active: A · R · S · null · dormant · block }) + `imcTemplateStateSet(params, prevRow, state)` = **세 칸 비교 · 바뀜 여부 · SET 조각 한 곳**(1R #5 · 30분 동기화의 「활성 · 검수 · 반려 안 바뀜 = 건너뜀」 판정이 이 바뀜 여부를 써서 휴면만 · 차단만 바뀐 것도 저장) + 칸 없음 처리 한 곳(`kakao-template-guard` 의 실패 기억을 칸 셋 이름으로 넓혀 재사용). 쓰기 셋(`routes/alimtalk.ts:1540` · `alimtalk-jobs.ts:334` · `kakao-template-sync.ts:351`)이 이 CT 만 부른다.
     - 해제 = `releaseTemplateDormant(ctx, callImc)`(1R #6): ① 그 템플릿 휴면 칸 읽기(칸 없음 = **IMC 부르기 전** 503 `DB_MIGRATION_PENDING` 「DB 마이그레이션 필요: kakao_templates ALTER 실행 요청」) ② IMC ③ 0000 이면 같은 CT 쓰기(dormant = N) · 쓰기 실패 = 200 · success true · stateSaved false(외부는 이미 풀림 · 다음 30분 동기화가 채움 · 로그) · 검수 상태 덮어쓰기(`status='APPROVED'`) 삭제(검수 상태는 해제와 무관). 라우트 = 권한 확인(`requireTemplateAccess` 그대로 · §8-3) 뒤 이 CT 하나.
     - 판정 · 표시 = `kakaoSendStateView(template, sender)` → { code · label · tone · releasable: 템플릿 · 발신프로필 · 없음 · blocksSend }. 표: A = 정상 · **R = 「대기(발송 전)」(주의 · 정상 아님 · 고르는 창 정렬 = 정상 다음 · 1R #7 · 06-10 7300 실측)** · S = 중지 · dormant = 휴면 · block = 차단 · 발신프로필 dormant · block · 채널 D = 프로필 휴면 · 차단 · 삭제. **blocksSend 1단계 = 전부 false**(지금 운영과 같음 · M-1 뒤 §8 결정으로 표의 칸만 켬). `decideKakaoTemplateSendable` 은 이 CT 를 부르는 거울(부르는 자리 다섯 무변경).
  3. 응답: 템플릿 목록 셋(`/api/alimtalk/templates` · `/api/companies/kakao-templates` · 관리자 목록)에 `state_view` · 칸 읽기 = CT 안전 조회(select-columns 캐시와 별개 · 칸 없으면 `state_view` null = 안 그림).
  4. 화면(그리기만): `AlimtalkManagementSection` · `TemplatesTab` 인라인 표기 두 벌 삭제 → `state_view` 칩 · 휴면이면 [휴면 해제] 1클릭(결과 토스트 · 목록 다시 읽기). 고르는 화면(카탈로그 소비 다섯 · AutoSendFormModal · Dashboard · PickerModal) = 칩 + 정상 먼저 정렬.
- **소유** = `kakao-template-state.ts:imcTemplateStateSet`(쓰기 · 바뀜) · `releaseTemplateDormant`(해제 순서) · `kakaoSendStateView`(판정 · 표시)
- **뿌리** = 새 R117(외부 원천 상태를 담을 칸이 운영에 없을 때 쓰기는 조용히 빠지고 판정 · 표시는 「모름 = 정상」으로 흘러 기능이 통째로 없는데 아무도 모른다) · R1(쓰기 셋 · 표기 두 벌).
- **계약 시험** `kakao-template-state-1201.test.ts`: ① 순수 표 = 명세 값 전부(S · A · R · dormant · block · 프로필 셋 · null) · R = 정상 아님 ② 바뀜 = A 고정 + 휴면만 · 차단만 바뀜 → 바뀜 true · 세 칸 같음 → false ③ 소스 = 세 칸을 SET 하는 줄이 CT 파일 밖 0 · 화면 소스 `imc_template_status ===` 0 · 목록 응답 셋이 `state_view` 를 실음 · 해제 단추가 부르는 주소 실재 ④ 1단계 blocksSend 전부 false ⑤ 실 PG = 칸 없는 DB 에서 쓰기 셋 · 목록 오류 0 **+ 검수 상태 · 반려 사유 갱신 계속** · 해제 = IMC 가짜가 불리기 전 503 · 칸 있는 DB 에서 휴면 칩 · 해제 → N · 30분 동기화가 휴면만 바뀐 줄 저장. 변이 넷.
- **원칙 세 칸**: ① CT 신설 · 소비처 = 쓰기 3 + 해제 1 + 판정 부름 5 + 응답 3 + 표기 2 + 고르는 화면 8 ② 화면에 「휴면」 글자 하나 더 = 땜질(저장이 없어 다시 「승인」) → 저장 · 바뀜 · 판정 · 표시 한 줄기 ③ grep `imc_template_status` 백엔드 5파일 30줄 · 프론트 2파일 · `block_yn|dormant_yn` 4 · 브랜드 메시지 템플릿 명세에 휴면 · 차단 칸 없음(같은 꼴 0).

## 4. CT 편입표

| CT | 새 · 기존 | 부르는 자리 | 옮겨 오는 인라인 |
|---|---|---|---|
| `frontend components/common/FloatingMenu.tsx` | 새(ZoneMoreMenu 메뉴 층 이동) | RowActions · ZoneMoreMenu · D2 결함 판정분 | ZoneHeader `place()` · 닫기 효과 · RowActions absolute 메뉴 |
| `backend utils/journey-schedule.ts` | 새 | 지도 · 상세 · 미리보기 · 생성 · 켜기 검증 · 옵션 저장 · 칸 저장 | 없음(지금 그리는 곳 0) |
| `backend journey-anchor-scheduler.ts:readAnchorScheduleLocked` · `runAnchorJourneyNow` | 기존 파일 · 새 함수 | 적재 · 회차 처리(넘김 · 멈춤) · 켜기 CT · 옵션 저장 | 회차 처리 인라인 판정(`isAnchorCycleComplete` · `NOT EXISTS active`) → `anchorCycleVerdict` · 적재 쓰기 판정 = 새 값 · 대상 0 기억 열쇠 = 셈에 쓴 값 · 고치기 · 켜기 뒤 바로 판정 |
| `backend utils/kakao-template-state.ts` | 새 | 쓰기 셋 · 해제 · 판정 거울 · 목록 응답 셋 | 쓰기 셋 SET · 바뀜 비교 · 칸 없음 처리 · 해제 뒤 쓰기 · 화면 표기 두 벌 |
| `StudioMakeFields` | 기존 | 두 화면 | 없음 |

## 5. 확인 SQL · DDL · 실측

M-0(코드 쓰기 전 · `db_column_verify_before_code`) · 하나씩 · 서버 셸 한 줄:

```
clear; docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE (table_name='kakao_templates' AND column_name IN ('imc_template_status','imc_dormant_yn','imc_block_yn','template_key','last_synced_at')) OR (table_name='kakao_sender_profiles' AND column_name IN ('block_yn','dormant_yn','status','profile_key')) ORDER BY 1,2;"
```

```
clear; docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE (table_name='journeys' AND column_name IN ('anchor_date','anchor_recurrence','anchor_recurrence_day','anchor_hour_kst','one_shot_scheduled_at','one_shot_dispatched_at','start_kind')) OR (table_name='journey_steps' AND column_name IN ('anchor_offset_days','target_hour_kst')) OR (table_name='journey_anchor_dispatch' AND column_name IN ('journey_id','step_id','send_date','created_at')) ORDER BY 1,2;"
```

C170-DDL-1(새 코드 배포 · 확인 뒤 · 적재 0일 때 · 잠금 예산 3초):

```
clear; docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SET lock_timeout='3s'; ALTER TABLE kakao_templates ADD COLUMN IF NOT EXISTS imc_template_status varchar(10), ADD COLUMN IF NOT EXISTS imc_dormant_yn char(1), ADD COLUMN IF NOT EXISTS imc_block_yn char(1);"
```

C170-DDL-2(같은 때 · 날짜축 재발송 확인의 회차 경계 · §3-A2):

```
clear; docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SET lock_timeout='3s'; ALTER TABLE journeys ADD COLUMN IF NOT EXISTS anchor_cycle_seq integer NOT NULL DEFAULT 0; ALTER TABLE journey_anchor_dispatch ADD COLUMN IF NOT EXISTS anchor_cycle integer;"
```

- DDL-2 전 = 칸 준비 판정(칸 둘 다 · `oneShotColumnsReady` 와 같은 꼴 · 칸 없음 기억)으로 읽기 · 쓰기를 건너뛴다(값 없는 칸 · 상수 기본값 칸 더하기 = PG 11 이후 표 다시 쓰기 0 · 저장소 docker-compose 이미지 postgres:15 · 서버 실제 판은 DDL 직전 `SHOW server_version` 으로 확인 · 3초 잠금 한도) · 칸 없음 = 겹친 다음 회차 적재 0(옛 동작 · NULL 표식은 저장 기준일 회차에만 생김 · 10R)(500 · 503 길 0 · 판정 = 표식 전부 = 확인이 더 뜰 뿐).
- `db_alter_safety_net`: 해제 = IMC 부르기 전 휴면 칸 읽기에서 `column` + `does not exist` → 503 `DB_MIGRATION_PENDING` 「DB 마이그레이션 필요: kakao_templates ALTER 실행 요청」(외부를 먼저 바꾸고 실패를 돌려주지 않는다). 목록 셋은 CT 안전 조회가 칸 없음을 먼저 거르고 그대로 그림.
- M-1(1단계 배포 · DDL · 첫 30분 동기화 뒤): 휴면 · 차단 · 중지 · **대기(R)** 템플릿 수 → 그 템플릿 · 휴면 · 차단 발신프로필로 최근 보낸 알림톡 결과 코드(7300 포함)와 대체발송 여부 · R 템플릿의 첫 발송 결과(라인그룹은 그때 Harold님께 질의) → §8-1 결정(R 막음 여부). R 정렬(정상 다음)은 1단계부터(§3-B · 2R #7).

## 6. 배포 순서

1. 코드(백엔드 · 프론트 · 1단계 = 발송 판정 지금과 같음 · DDL 0 · ENV 0) → 적재 0 확인 → reload → 확인(지도 카드 날짜 · 메뉴 · 장면 힌트)
2. C170-DDL-1 · C170-DDL-2 → 적재 0 확인 → 백엔드 재시작(칸 없음 기억 6시간 · 칸 목록 캐시를 비움) → 30분 뒤 상태 칸 채워짐 확인 SQL
3. M-1 → §8-1 결정 → 막기를 켜면 CT 표 칸만 바꾸는 별도 배포

**순서를 바꾸면 안 되는 이유**: 지금 배포본에서 DDL 만 하면 상태 칸이 채워지고(상세 열기 · 5분 폴링 · 30분 동기화) 칸 없음 기억(최대 6시간)이 풀린 뒤부터 옛 판정(R · S · D 막음)이 살아나, M-1 없이 지금 운영(전부 보냄)과 다른 발송 판정이 켜진다. 새 코드 = 1단계 전부 보냄이라 DDL 뒤에도 운영과 같다.

## 7. 직원 지시문 초안(§3 서식 · 시트 넷 · 받는 번호 = 직원 본인 휴대폰 · 계정 = 테스트계정 아이디는 배포 안내 때 적음)

### 시트 A 날짜 여정(임은지)

| 순 | 하세요 | 보이면 맞음 | 맞음 / 다름 |
|---|---|---|---|
| 1 | 테스트계정으로 로그인 → 「여정 자동화」 → 시작 카드 「날짜축 여정」을 누른다 | 「날짜축 여정 만들기」 창이 열린다 | |
| 2 | 「기준 날짜 · 발송 시각」 단추를 누르고 기준 날짜 2026-12-24 · 시각 10시 · 반복 없음 → 「저장」 | 단추에 「2026-12-24 · 10시 · 반복 없음」 | |
| 3 | 목표 칸에 「포인트 소멸 7일전 3일전 당일 안내」를 넣고 [AI 자동 생성] | 칸 셋에 「D-7 · 12/17(목) 10시 발송」 「D-3 · 12/21(월) 10시 발송」 「D-0 · 12/24(목) 10시 발송」 | |
| 4 | 「기준 날짜 · 발송 시각」에서 기준 날짜를 2026-11-20 으로 바꿔 저장 | 칸마다 「지난 날짜라 보내지 않아요」 · [다음: 흐름 검토] 가 눌리지 않고 그 이유 한 줄 | |
| 5 | 기준 날짜를 2026-12-24 로 되돌리고 [다음: 흐름 검토] → 만들기를 끝낸다(켜지 않는다) | 여정 목록에 새 카드 · 카드에 「기준일 12/24(목) · 다음 발송 12/17(목) 10시」 | |
| 6 | 카드를 열고 왼쪽 첫 칸(시작)을 누른다 | 기준 날짜 2026-12-24 · 10시 · 칸별 발송일 표 셋 | |
| 7 | 시작 칸에서 기준 날짜를 2026-12-26 으로 바꿔 저장 | 표가 12/19(토) · 12/23(수) · 12/26(토)로 바뀜 · 카드도 같음 | |
| 8 | 둘째 칸(D-3)을 누른다 | 칸 머리 「기준일 3일 전 · 12/23(수) 10시」 · 보내는 때 = 「며칠 전」 숫자와 시각(「시작하면 바로」 없음) | |
| 9 | 「여정 자동화」 → 「정보 알림」으로 한 번 보내기 여정을 2026-12-29 14시 예약으로 만든다(켜지 않는다) | 카드에 「12/29(화) 14시 보낼 예정」 · 칸 머리 「예약한 때 12/29(화) 14시」 | |
| 10 | 그 여정 시작 칸에서 예약 시각을 2026-12-30 15시로 바꿔 저장 | 카드 · 칸 머리가 「12/30(수) 15시」 | |

### 시트 B 알림톡 상태(박성용)

| 순 | 하세요 | 보이면 맞음 | 맞음 / 다름 |
|---|---|---|---|
| 1 | 슈퍼관리자로 로그인 → 템플릿 목록에서 회사 「금강제화」 | 템플릿마다 「휴면」 칩(IMC 에서 휴면인 것) | |
| 2 | 테스트계정으로 로그인 → 「카카오 & RCS」 → 「알림톡 템플릿」 | 승인 템플릿 줄에 상태 칩(정상 · 대기(발송 전) · 휴면 · 차단 · 중지 중 IMC 와 같은 것) | |
| 3 | 휴면 칩이 있는 줄의 [휴면 해제]를 누른다(테스트계정에 휴면 템플릿이 없으면 「해당 없음」) | 「휴면을 풀었어요」 안내 · 그 줄 칩이 「정상」 또는 「대기(발송 전)」 | |
| 4 | 「발신프로필」 탭 → 휴면 · 차단 프로필이 있으면 그 프로필의 템플릿 줄을 본다 | 템플릿 줄에 「프로필 휴면」 또는 「프로필 차단」 칩 | |
| 5 | 직접발송 · 자동발송 · 여정에서 알림톡 템플릿을 고르는 창을 연다 | 같은 칩이 템플릿마다 · 정상 템플릿이 위 | |

### 시트 C 장면 힌트(남지현)

| 순 | 하세요 | 보이면 맞음 | 맞음 / 다름 |
|---|---|---|---|
| 1 | 테스트계정 → 「이미지 스튜디오」 | 「장면 힌트 (선택)」 입력칸이 처음부터 펼쳐져 있다 | |
| 2 | 장면 힌트에 「대리석」을 쓰고 글자를 전부 지운다 | 입력칸이 그대로 보인다 | |
| 3 | 다시 「램프 조명」을 쓴다 | 쓴 글자가 칸에 보인다 | |
| 4 | 문자 작성 화면에서 이미지 넣기 → 「이미지 스튜디오」 창을 연다 | 같은 입력칸이 처음부터 펼쳐져 있다 | |

### 시트 D 더보기 메뉴(박성용)

| 순 | 하세요 | 보이면 맞음 | 맞음 / 다름 |
|---|---|---|---|
| 1 | 테스트계정 → 「카카오 & RCS」 → 「알림톡 템플릿」 · 템플릿 셋 이상 | 목록 | |
| 2 | 가운데 줄 끝 「⋯」 | 메뉴 항목이 전부 보이고 아래 줄 글자가 메뉴 위로 겹치지 않는다 | |
| 3 | 맨 아래 줄 「⋯」 | 메뉴 항목이 전부 보인다(화면 아래 자리가 모자라면 줄 위쪽으로 열린다) | |
| 4 | 메뉴 밖을 누른다 | 메뉴가 닫힌다 | |
| 4-1 | 키보드 Tab 으로 가운데 줄 「⋯」 에 간 뒤 Enter → 아래 화살표 → Enter | 고른 메뉴 항목이 실행된다 | |
| 4-2 | 다시 「⋯」 를 Enter 로 열고 Esc | 메뉴가 닫히고 「⋯」 에 테두리가 남는다 | |
| 4-3 | 「⋯」 를 Enter 로 열고 Tab 을 메뉴 항목 수만큼 누른다 | 마지막 항목에서 한 번 더 Tab 이면 메뉴가 닫히고 다음 줄 「⋯」(또는 다음 단추)에 테두리 | |
| 5 | 「브랜드 메시지」 · 「RCS」 탭에서 2 ~ 4 | 같다 | |
| 6 | 휴대폰으로 1 ~ 3 | 같다 | |

## 8. Harold 결정

> **확정 2026-12-01 Harold 「추천대로 리뷰 시작」 = 1 가 · 2 가 · 3 가.**

1. **휴면 · 차단 · 중지 발송 막기 시점** = 가) M-1 뒤 결정(추천) · 나) 1단계에서 바로 막기. 추천 이유: 막으면 대체발송 문자까지 안 나갈 수 있는데 지금 결과 코드 · 대체발송 실측이 없다(미검증). 1단계는 화면 칩 · 고르는 창 경고로 접수를 닫는다.
2. **켜진 날짜축 여정 기준일 변경** = 가) 이번 회차에 이미 나간 칸이 다시 나가면 그 칸을 보여 주고 한 번 확인 뒤 저장(추천) · 나) 켜진 동안 금지(멈춘 뒤만). 추천 이유: 반복 여정의 다음 기준일 조정이 막히지 않고 두 번 나감은 확인으로만 생긴다.
3. **템플릿 휴면 해제 권한** = 가) 지금 라우트 규칙 그대로(템플릿을 등록한 사람 · 관리자 화면은 칩만)(추천) · 나) 같은 회사 누구나.

## 9. 다음 단계

Codex 설계 1R(needs-attention · 지적 8 · 하위 0 로그 대조) → 2판 → 2R(needs-attention · 지적 6 · 같은 부류 셋 = 구조 고침) → 3판 → 3R(needs-attention · 지적 3 · 재발송 창 세 번째 = 회차 경계 칸) → 4판 → 4R(needs-attention · 지적 2 · 잠금 밖 0 빠른 길 · 같은 날 넘김 = 칸마다 잠금 안 판정 · 넘긴 시각 경계) → 5판 → 5R(needs-attention · 지적 4 · 잠금으로 판정 시점 옮김 = 대기 비용 · 적재 문장 누락 둘 · 시험 인자) → 6판(고치기 · 켜기 뒤 바로 판정 · 건너뛰기 잠금 밖 그대로) → 6R(needs-attention · 지적 2 · 넘긴 날 새 회차 칸 누락 = 처리 순서 · 2칸 시험 픽스처) → 7판(회차 처리 먼저) → 7R(needs-attention · 지적 1 · 회차 끝 판정이 야간 보정 전 날짜 = 다른 시간 축) → 8판(회차 끝 = 칸 보낼 때와 같은 보정 뒤 마지막 발송일) → 8R(needs-attention · 지적 1 · 겹치는 회차의 다음 회차 칸 누락 = 후보가 한 회차) → 9판(그날 칸 = 겹치는 회차 전부 · 넘김 시점과 적재 분리) → 9R(needs-attention · 지적 1 · 미리 넣은 다음 회차 표식이 시각 경계에서 빠짐 = 표식의 회차를 짐작) → 10판(표식에 회차 기준일 · 짐작 0) → 10R(needs-attention · 지적 1 · DDL 전 넣은 다음 회차 NULL 표식이 첫 넘김 뒤 빠짐) → 11판(겹친 다음 회차 적재 = 기준일 칸이 있을 때만) → 11R approve(지적 0 · gpt-6.2-sol · high · 하위 0 로그 대조) → 구현(tdd · D2 판정 실측이 첫 단계) → 계약 시험 · 변이 → Codex 구현 1R ~ 5R approve → 배포(§6) → 시트 넷.
