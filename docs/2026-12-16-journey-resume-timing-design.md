# C189 · 멈춘 여정 다시 켤 때 「지금 보내기 / 정한 시각에 보내기」 설계서 (2026-12-16)

> 접수 = cmxo3voij0jqhjn15o49bzk92 「멈춘 여정 다시 켤 때」(임은지 · 12-15 11:52 · 여정 자동화 · P2)
> 흐름 표 확정 = 12-16 Harold 「흐름 표 확정 설계서 써 추천안으로」 · 뿌리 = R129(새로) · 서버 지금 = `0aa1f2b0`(배포본 = 로컬 머리 · 두 기능 파일 미커밋 변경 0)
> 순서 = `status/DEFECT-PLAYBOOK.md` §1 · 이 문서 = 3단계 산출물(처방 · 뿌리 · 계약 시험 · 직원 지시문)

## 0. 접수 대조

**원문**: 「멈췄던 여정을 다시 켰을 때 초기에 설정한 발송 시간을 무시하고 켠 시점에 바로 발송이 됩니다. 하여 멈췄던 여정 다시 켜기를 눌렀을 때 '지금 발송하기' / '사용자가 설정한 날짜와 시간(***발송하기)' 이렇게 2개의 버튼으로 운영되어도 좋을 것 같습니다.」
**첨부**: 다시 켜기 창(「다시 켜면 문자를 보낸 날마다 10크레딧이에요. 멈춘 동안 생긴 가입 · 구매는 받지 않아요.」 · [닫기] [다시 켜기]) · 휴대폰 결과 알림(성공 0 · 실패 19 / 성공 0 · 실패 96).

| 축 | 이 축이 없으면 접수가 닫히는가 |
|---|---|
| ① 다시 켤 때 때가 지난 고객을 「지금」 보낼지 「정한 시각」에 보낼지 사람이 고른다(단추 둘) | 안 닫힘(원문 요구 그대로) |
| ② 「정한 시각」 = 그 칸의 시:분은 그대로 · 날짜만 다시 켠 뒤 첫날 · 뒤 칸도 원래 시계를 이어 간다 | 안 닫힘(12-13 14:43 실측 = 켠 시각이 뒤 칸으로 번짐) |
| ③ 창이 「몇 명이 · 언제」 나가는지 단추 글자 · 문장으로 말한다 | 안 닫힘(원문 「(***발송하기)」 = 날짜와 시간을 단추에) |
| ④ 다시 켜는 입구 전부(다시 켜기 창 · 켜기 확인 창 · 켜기 전 점검 · 계보 옛 판)가 같은 선택을 쓴다 | 안 닫힘(한 입구만 고치면 다른 입구로 같은 접수가 다시 온다) |

빠진 축 0.

## 1. 미가입 · 직접발송 동작 변화 0 증명

| 대상 | 이 변경이 닿는가 | 근거 |
|---|---|---|
| 미가입 회사 | 닿지 않음 | 여정 = 요금제 기능(`journeyGate` · 화면 PlanGate) · 미가입 회사는 켜진 여정이 없다 |
| 직접발송만 쓰는 회사 | 닿지 않음 | 바뀌는 파일 = 여정 다시 켜기 경로뿐(§5-3 표) · 직접발송 · 예약 · 분할 경로 수정 0 |
| 여정 쓰는 회사 · 화면 밖 호출(Team 다리 · 옛 화면) | 지금과 같음 | 서버는 선택 값이 없으면 `now` = 지금 동작(11-02 결정 ⑧) |
| 여정 쓰는 회사 · 때가 지난 고객 0 | 지금과 같음 | 창 = 단추 하나 「다시 켜기」 그대로 |

## 2. 흐름 표 (12-16 확정)

| 단계 | 쓰는 쪽 | 읽는 쪽 | 지금 동작 |
|---|---|---|---|
| 멈추기 | `useJourneyActions.pause` → POST `/operator/journeys/:id/pause` | `journeys.status = paused` | 여정만 멈춤 · 진행 중 실행(`journey_executions`)은 `active` 그대로 · `next_run_at` 그대로 |
| 멈춘 동안 | 시계 | 실행기 `journey-executor.ts:283 · 322` (`e.next_run_at <= NOW()` AND `j.status = 'active'`) | 여정이 멈춰 집지 않음 · 그 사이 예정 시각이 지난 실행이 쌓임 |
| 다시 켜기 창 | `useJourneyActions.tsx:105-137` | 사람 | 크레딧 한 줄 · 멈춘 이유 · 겹침 · 단추 [닫기] [다시 켜기] · 때가 지난 고객 수 · 시각을 말하지 않음 |
| 켜기 요청 | `runResume` (`:76` · 몸 = `acknowledgedOverlaps`) · 확인 창 `JourneyActivationConfirmModal.runActivate` · 켜기 전 점검 `BatchActivateModal.run` (`:216`) | `routes/ai.ts:3545` · `:3604` | 시각 선택 값 없음 |
| 켜기 관문 | `journey-activation.ts:61 activateJourneyGuarded` → `journey-builder.ts:activateJourney` (한 트랜잭션) | `journeys.status = active` | 계보 잠금 → 멈춤이었으면 `applyResumeAdjustments` |
| 다시 켜기 보정 | `journey-resume.ts:83 applyResumeAdjustments` | `journey_executions` | 자동 멈춤 실행 되살림 · 날짜 기준 = 지난 날 실행 끝냄 · 사람 멈춤 = 사건 커서 다시 잡음 · **때가 지난 실행은 손대지 않음**(결정 ⑧ · `:45-46`) |
| 계보 옛 판 | `journey-activation.ts:267 resumeLineageSiblings` | 같은 계보의 멈춘 옛 판 | 옛 판마다 같은 관문 → 같은 보정 |
| 실행기 집기 | `journey-executor.ts` 5분 바퀴 | 때가 지난 실행 | 다음 바퀴에 바로 · 발송 창 관문(`sendWindowStateFor` `:774` · `:1142`)만 지남 |
| 다음 칸 예약 | 보낸 뒤 `journey-executor.ts:1715` (· `:1744` · `:1809`) → `send-time-util.ts:344 calculateNextRunAt` | `journey_executions.next_run_at` | 시각 없는 칸(relative) = 실제 발송 시각 + 지연 → **켠 시각이 그 고객의 뒤 칸 시각이 됨** |

## 3. 실측 (여정 d171e644 「신규 가입 환영 · 첫 구매 안내」 · 회사 c7c97996 · 12-16 Harold 출력)

- 칸: 1칸 = `relative_at_hour` 0 · 10시(하루 묶음 = 가입 다음날 10시) · 2칸 = `relative` 72시간 · 3칸 = `relative` 168시간.
- 12-10 14:34 다시 켬 → 14:39 발송: 1칸 19건 + 건너뜀 1(11-24 가입 · 원래 11-25 10:00) · 3칸 96건 + 건너뜀 2(11-14 ~ 11-18 가입 · 원래 11-25 10:02 ~ 11-30 10:34). 전부 10 ~ 15일 지난 실행 = 아직 때가 안 된 실행이 나간 것은 0.
- 번짐: 12-13 14:43 = 2칸 18건 + 건너뜀 1(11-24 가입) = 14:39 + 72시간. 11-23 10:34 다시 켬 때도 2칸 76건 → 그 고객 3칸 = 11-30 10:34.

## 4. 결함 장부

| # | 결함 | 소유 = 파일:함수 | 뿌리 |
|---|---|---|---|
| D1 | 다시 켤 때 때가 지난 실행의 시각을 정하는 판정이 한 가지(다음 바퀴 = 지금)로 고정돼 「정한 시각」을 고를 길이 없다 | `journey-resume.ts:applyResumeAdjustments` | R129 |
| D2 | 다시 켜는 창 셋(다시 켜기 · 켜기 확인 · 켜기 전 점검)이 때가 지난 고객 수 · 나갈 때를 말하지 않는다 · 날짜 기준 여정의 「지난 날 고객은 끝냄」도 말하지 않는다 | 새 CT `journey-resume.ts:resumeStats`(서버가 세고 · 미리보기와 켜기가 같은 함수 · 화면은 받은 값만) | R129 |
| D3 | 「지금」으로 켠 고객의 뒤 칸(시각 없는 칸)이 켠 시각을 따라간다 | D1 과 같은 자리(「정한 시각」 선택이 원래 시계를 지켜 뒤 칸도 원래 시계) · 「지금」 선택은 창이 그 결과를 말한다(D2) | R129 |

같은 부류 판정: D1 · D2 · D3 = 한 뿌리(다시 켜기가 고객 시계를 정하는데 사람이 고르지도 · 미리 보지도 못한다). 덧대기 장치 0(판정 한 곳 + 미리보기 한 곳이 같은 조건 조각).

## 5. 처방 (추천안 = 아래 하나)

### 5-1. 선택 값 CT

- `journey-resume.ts` 에 `type ResumeTiming = 'now' | 'scheduled' | 'ask'` · `parseResumeTiming(raw: unknown): ResumeTiming`
  - 없음(undefined · null) = `'now'`(지금 동작 · Team 다리 · 옛 화면)
  - `'now'` · `'scheduled'` = 사람이 고른 값 그대로
  - `'ask'` = 사람에게 고를 것을 보여 주지 않은 켜기(새 화면이 두 단추를 띄우지 않았을 때 늘 이 값) · 켜는 트랜잭션이 그 순간 다시 세어 고를 것이 있으면 켜지 않고 되돌린다(§5-2)
  - 그 밖 = `UserFacingError(400, 'RESUME_TIMING_INVALID', '보낼 때를 다시 골라 주세요.')`
- 라우트 둘이 이 함수 하나로 읽는다: `/operator/journeys/:id/activate` 몸 `resumeTiming` · `/operator/journeys-activate-batch` 몸 `resumeTiming`(묶음 하나에 하나).

### 5-2. 때가 지난 실행 · 정한 시각 지키기 · 미리보기 (한 조건 조각)

- **다음 칸 = `current_step_order + 1`**: 실행기는 실행이 마지막으로 마친 칸 번호를 `current_step_order` 에 두고 그다음 칸을 처리한다(`journey-executor.ts:558` · 보낸 뒤 `:1749` 가 방금 마친 칸 번호를 씀 · 분기 `:1810` = 목적지 − 1). 예정 시각(`next_run_at`)도 그 다음 칸의 대기 모드 · 시각으로 계산돼 있다(`:1712 ~ 1715`). 그 칸이 없으면 실행기는 보내지 않고 끝낸다(`:568`) → 조각도 그 칸이 있는 실행만 본다(INNER JOIN).
- **조건 조각 `RESUME_OVERDUE_COND`** (상태 조건 없음 · 공유 · 미리보기와 보정이 같은 글자를 쓴다):
  `EXISTS`(다음 칸 `s.step_order = e.current_step_order + 1` · `s.step_type <> 'end'` · 사건 기다리기 아님) AND `e.next_run_at IS NOT NULL AND e.next_run_at < $2::timestamptz`
  - 대상 = 다음 칸이 메시지 · 시간 기다리기 · 조건인 실행. 시간 기다리기 · 조건 칸의 예정 시각도 앞 칸 발송 시각 + 지연으로 정해진 「정한 시계」이고, 그 칸을 켠 시각에 처리하면 다음 문자가 켠 시각부터 세어진다(`advanceExecutions` → `calculateNextRunAt`(지금)) → 같이 옮겨야 뒤 문자도 원래 시계.
  - 뺀 것 = 끝 칸(보내는 것 0) · 사건 기다리기 칸(`wait_event_name` 있음 · 예정 시각 = 15분마다 다시 보는 시각 · `:1584`). 사건 기다리기에는 「정한 시계」가 없다. 멈춘 동안 사건이 왔거나 기다리는 기간이 지난 실행은 켠 뒤 첫 확인에서 다음 칸으로 넘어가고, 그 다음 칸의 지연은 그 확인 시각부터 센다(`:1555 ~ 1582`). 이 동작은 두 선택 모두 같고, 창은 그 수와 「어느 쪽을 눌러도 같다」는 것만 말한다(아래 `eventWait` · §5-4). 사건 시각 기준으로 다시 세는 것 = 추가 과제 T3.
- **`RESUME_KEEP_CLOCK_EXPR` / `RESUME_KEEP_CLOCK_SQL`** (선택 = `scheduled` · 되살리기 뒤 · 같은 트랜잭션 · 대상 = `e.status = 'active' AND RESUME_OVERDUE_COND`):
  - 새 시각 = `next_run_at + N일`(N = 다시 켠 시각 이상이 되는 가장 작은 정수 = `ceil((켠 시각 − next_run_at) / 24시간)`) → KST 시:분 그대로 · 날짜만 다시 켠 뒤 첫날(한국 시각은 일광 절약이 없어 24시간 = 같은 시계). 고객마다 다른 시각(개인 발송 시각 `:1716 ~ 1745`)도 그 실행의 시각이라 그대로 지켜진다.
  - 다음 칸 대기 모드가 `next_business_day` 이고 새 날짜가 토 · 일(KST)이면 월요일 같은 시각(`calculateNextRunAt` next_business_day 와 같은 평일 약속).
  - `$2` = 활성화 UPDATE 가 돌려주는 `activated_clock`(그 문장의 실제 시각 · `journey-builder.ts:1279` · 잠금을 잡은 뒤 · 글자 그대로 µs). `approved_at` 은 트랜잭션 시작 시각이라 잠금을 기다리는 동안 예정 시각이 지난 실행을 「앞날」로 잘못 둔다(쓰지 않는다 · 승인 토큰 · 커서 계약은 지금 그대로).
  - 앞날 실행(`next_run_at >= 켠 시각`) = 손대지 않음(11-02 D8 「멈춤과 무관한 앞날 일정까지 밀었다」 재발 0).
  - 뒤 칸 = 실행기가 보낸 시각에서 지연을 세므로 원래 시계를 이어 간다(D3 닫힘).
- **단발 여정**(`isSingleShotStartKind` = 날짜 기준 · 한 번 보내기) = 선택 없음(날짜가 뜻) · 보정은 지금 그대로:
  - 날짜 기준(`date_anchor`) = 지난 날 실행 끝냄 · 오늘 실행 = 지금(`RESUME_STALE_ANCHOR_SQL` · date_anchor 만 · 지금 코드 `:92`).
  - 한 번 보내기(`one_shot`) = 지난 실행도 끝내지 않고 지금 보낸다 · 넣기 다시 시도 동작 그대로(지금 코드).
  - 서버가 `scheduled` 를 받아도 단발 여정에는 `now` 를 쓰고 응답 `resume.timing` 에 실제 쓴 값(`now`)을 적는다. 화면은 응답 값으로 알림을 고른다(「정한 시각」 알림을 띄우지 않는다). 단건 창은 미리보기가 `choice: false` 면 `scheduled` 를 보낼 단추가 없다(§5-4).
- **`resumeStats(run, journeyIds, clock)`** (세기 한 곳 · 읽기만 · 미리보기와 켜기가 같은 함수를 부르고 기준 시각만 인자로 다르다):
  - 후보 실행 한 집합 = 그 여정들의 `e.status = 'active' OR (e.status = 'paused' AND RESUME_REVIVABLE_COND)`(되살리기 조건 = `RESUME_REVIVE_SQL` 의 조건을 조각으로 빼 두 문장이 같은 글자). 셈 · 첫 시각은 모두 이 한 집합 위에서 구한다(따로 더하지 않는다).
  - 답 = `{ overdue, firstSendAt, staleEnd, eventWait }`:
    - `overdue` = 후보 ∩ `RESUME_OVERDUE_COND`(기준 = `clock`) 수 · 날짜 기준이면 그중 지난 날(`RESUME_STALE_ANCHOR_COND`)을 뺀 수.
    - `staleEnd` = 날짜 기준만 · 후보 ∩ 지난 날 수(나머지 = 0).
    - `firstSendAt` = `firstSendAtOf(msgMin, otherMin)`(순수 함수 하나 · 켜기 답도 같은 함수): `msgMin` = 후보 ∩ 조건 조각 중 다음 칸이 메시지인 행에 `RESUME_KEEP_CLOCK_EXPR` 를 적용한 최솟값(옮기는 UPDATE 와 같은 식 글자) · `otherMin` = 다음 칸이 시간 기다리기 · 조건인 행의 같은 식 최솟값 → `msgMin` 이 있고(`otherMin` 이 없거나 `msgMin <= otherMin`) 이면 `msgMin` · 아니면 null. 날짜는 첫 문자 시각을 정확히 알 때만 말한다(기다리기 · 조건 행이 더 이르면 그 행의 첫 문자는 뒤 칸 지연에 달려 그보다 이를 수도 늦을 수도 있다 = 날짜 없는 문장).
    - `eventWait` = 후보 중 다음 칸이 사건 기다리기이고 `next_run_at < clock` 인 수(대기 기록 유무로 나누지 않는다). 창 문장은 실행기의 사건 판정(대기 앵커 = 그 칸 첫 확인 시각 `journey-executor.ts:1539 ~ 1551` · 매장 구매 = 앵커 다음 날부터 `:1553 ~ 1560` 등)을 옮겨 적지 않는다: 2R #4 · 3R #3 · 4R #1 이 모두 그 규칙을 문장으로 옮기다 어긋난 같은 부류라, 문장은 두 선택이 같다는 사실과 결과(행동했거나 기간이 끝나면 다음 단계)만 말한다(구조로 고침 · 수 둘 · 문장 둘 → 하나).
  - `choice` = 단발 아님(그 여정 `start_kind`) · 셈과 따로 호출부가 붙인다.
- **`applyResumeAdjustments(run, journeyId, prev, approvedAt, { timing, activatedClock, siblingIds })`** (보정 · `'ask'` 판정 한 곳 · 다섯째 인자 없음 = `now` = 지금 호출 그대로):
  - `timing = 'ask'` · 멈춤 · 단발 아님 → `resumeStats(run, [journeyId, ...siblingIds], activatedClock)` · `overdue > 0` 이면 아무것도 바꾸지 않고 `{ needsChoice: stats }` → `activateJourney` 가 그 트랜잭션을 되돌리고(`inheritConflict` 와 같은 꼴 · 기준선 심기도 함께 되돌아감) `{ ok: false, resumeChoice: stats }` → 관문 `RESUME_TIMING_REQUIRED`. `overdue = 0` 이면 `'now'` 로 이어 간다(고를 것이 없다).
  - 그 밖 = 되살리기 → 날짜 기준 끝냄 → (`timing = scheduled` 이고 단발 아님) 정한 시각 지키기 → 커서(커서는 지금처럼 `approved_at`). 답에 `timing`(실제 쓴 값 · `'ask'` 는 `'now'`) · `kept`(정한 시각 지키기 UPDATE 가 옮긴 행 수) · `msgMin` · `otherMin`(그 UPDATE `RETURNING` 행의 새 시각을 다음 칸이 메시지인 행 · 기다리기 · 조건인 행으로 나눈 최솟값 = 원값 둘) 을 더한다. 판마다 `firstSendAt` 을 만들지 않는다.
  - **첫 발송 시각 = 마지막 답에서 한 번만**(1R #8 · 2R #3 · 3R #2 같은 자리 · 구조로 고침): 판마다 · 미리보기마다 날짜를 만들어 합치면 다른 판의 기다리기 행을 잃는다(본판 메시지 10시 · 옛 판 기다리기 9시 = 합친 정답은 날짜 없음인데 판별 최솟값은 10시). 그래서 켜기 답은 원값 둘만 나르고 `mergeResumeOutcomes` 가 판들의 `msgMin` · `otherMin` 을 각각 최솟값으로 합친 뒤, 라우트 답을 만드는 `resumeAnswer` 한 곳이 `firstSendAtOf(msgMin, otherMin)` 을 한 번 부른다. 미리보기는 본판 + 옛 판 한 집합을 한 문장으로 세므로 같은 규칙이다.
  - `siblingIds` = `pausedClosedSiblings`(다시 켤 때 함께 켜지는 계보 옛 판 · 켜기와 같은 목록 함수) · `'ask'` 일 때만 읽는다. 옛 판은 본판이 실제로 쓴 값(`now` · `scheduled`)으로 켠다(옛 판에 `'ask'` 를 넘기지 않는다).
  - 옛 판은 본판 커밋 뒤 따로 켜진다(`resumeLineageSiblings`). 본판이 `'ask'` 를 센 시각과 옛 판을 켠 시각 사이에 예정 시각이 된 옛 판 행은 멈춘 동안 밀린 행이 아니다: 그 행의 예정 시각과 켠 순간의 차이가 그 틈(같은 요청 안 두 트랜잭션 사이) 이하라 `now` 로 보내도 정한 시각에 나가는 것과 같다 → 다시 묻지 않는다(접수 결함 「정한 시각 무시」가 생기지 않는다).
  - 까닭(1R #5 · 2R #1 같은 부류 · 구조로 고침): 미리보기는 누르기 전 시각에 센 것이라 그 사이 예정 시각이 지난 실행이 생기면 「고를 것 없음」을 보인 채 켜질 수 있었다. 고를 것이 있는지는 켜는 그 트랜잭션 · 그 시각(`activated_clock`)에서만 정한다 → 화면의 「누르는 순간 다시 세기」 · 「켜기 직전 다시 세기」 · 「못 읽음 = 단추 잠금」 장치를 지운다.
- **미리보기 GET `/operator/journeys/:id/resume-preview`** (`journeyGate` · 켜기와 같은 회사 · 요금제 · 소유 관문) = `{ choice, ...resumeStats(pool, [id, ...pausedClosedSiblings], NOW()) }`. 누르기 전 안내용(창 문장 · 두 단추를 처음부터 띄울지)이고 켜기 판정에는 쓰지 않는다 · 계보 옛 판 켜기 답은 판마다 받아 합친다(§5-3).

### 5-3. 입구 전수 (선택 값이 지나는 자리)

| 입구 | 지금 | 바뀜 |
|---|---|---|
| 다시 켜기 창 `useJourneyActions.tsx` `activate` · `runResume` | 몸 = 겹침만 | 창을 열 때 미리보기 1회(안내용) · `choice && overdue > 0` = 두 단추(누른 단추의 값을 몸에) · 그 밖(지난 고객 0 · 단발 · 세는 중 · 못 읽음) = [다시 켜기] = `'ask'` · 답이 `RESUME_TIMING_REQUIRED` = 켜지지 않았다 → 답의 `resumeChoice` 로 두 단추 창 · 확인 창으로 넘길 때 그 순간의 값(누른 값 · 아니면 `'ask'`)을 넘김 · 확인 창이 돌려준 `resumeChoice` 도 같은 두 단추 창으로 받는다 |
| 켜기 확인 창 `JourneyActivationConfirmModal.tsx:174 runActivate` | 몸 = 매장번호 확인 · 겹침 | 새 속성 `resumeTiming`(기본 `'ask'`) → 몸에 그대로 · 답이 `RESUME_TIMING_REQUIRED` 면 새 속성 `onResumeChoice(resumeChoice)` 로 다시 켜기 창에 넘기고 닫는다(두 단추는 다시 켜기 창 한 곳 · 초안 켜기 = 서버가 멈춤이 아니라 판정하지 않음) · 속성이 없는 호출(`JourneysPage.tsx:2697` 초안 켜기)이 그 답을 받으면 알림 「멈춘 동안 예정 시각이 지난 고객이 있어요. 목록에서 다시 켜기를 눌러 보낼 때를 골라 주세요.」 |
| 켜기 전 점검 `BatchActivateModal.tsx:216 run` | 몸 = 여정 · 매장번호 · 겹침 · 최대 인원 | 창을 열 때 고른 멈춘 여정마다 미리보기(안내용) · 고를 것이 있는 여정이 있으면 「예정 시각이 지난 고객 보낼 때」 두 단추 줄(고르기 전 [모두 켜기] 잠금) = 누른 값 · 없으면 `'ask'` · 항목 답이 `RESUME_TIMING_REQUIRED` = 결과 줄 「멈춘 동안 예정 시각이 지난 고객이 n명 있어 켜지 않았어요.」 + [보낼 때 고르기](그 여정만 다시 골라 두 단추 줄을 띄운다 · `retryWithCallback` 과 같은 꼴) |
| 두 단추 · 문장 부품 | — | 새 부품 `ResumeTimingChoice`(다시 켜기 창 · 켜기 전 점검 줄이 같이 쓴다 · 문장 = `journey-credit-copy.ts`) |
| 라우트 `/operator/journeys/:id/activate` (`ai.ts:3545`) | — | `parseResumeTiming(body.resumeTiming)` → `activateJourneyGuarded(..., { resumeTiming })` → 계보 옛 판 `resumeLineageSiblings(..., 본판 resume.timing)` · 응답 `resume: { timing, kept, firstSendAt, olderFailed }` = 본판 + 다시 켠 옛 판들의 합(`mergeResumeOutcomes` · `kept` 합 · `msgMin` · `otherMin` 각각 최솟값 · 옛 판 실패 수) → `resumeAnswer` 가 `firstSendAt = firstSendAtOf(msgMin, otherMin)` 한 번(§5-2) · `RESUME_TIMING_REQUIRED` = 409 `{ success: false, code, resumeChoice: { choice: true, ...stats } }` |
| 라우트 `/operator/journeys-activate-batch` (`ai.ts:3604`) → `activateJourneysInOrder` (`journey-activation.ts:321`) | 옛 판 결과를 버림(`:389`) | 같은 값 하나 → 멈춘 여정마다 관문 · 계보 옛 판 결과를 그 여정 항목의 `resume` 에 합친다(같은 `mergeResumeOutcomes` → `resumeAnswer`) · 결과 줄에 옛 판 실패 · 항목 `{ ok: false, code: 'RESUME_TIMING_REQUIRED', message, resumeChoice }` 뒤 여정은 계속 |
| 관문 `activateJourneyGuarded` → `activateJourney` | — | 옵션 `resumeTiming` → `applyResumeAdjustments`(`activated_clock`) · 답 `resume` · `resumeChoice` 를 위로 그대로 · 되돌린 켜기는 차감 0(멈춤 → 켜기는 차감 대상이 아니고 · 차감은 `activateJourney` 성공 뒤) |
| 계보 옛 판 `resumeLineageSiblings` (`journey-activation.ts:267`) | `{ resumed, failed }` | 인자 = 본판이 실제로 쓴 값 · 판마다 관문 답의 `resume` 을 모아 `{ resumed, failed, resume }`(`mergeResumeOutcomes` 로 합친 원값 · 날짜는 라우트 `resumeAnswer` 에서) |
| Team 다리 `team-act.ts:95` journey_activate | 몸 3칸 | 바뀜 0(값 없음 = `now` = 지금) · 추가 과제 T1 |
| 초안 새 판 `journey-reshape.ts:152` · 자가 점검 `journey-selfcheck-set.ts:401` | 멈춘 여정을 켜지 않음(초안 · 켜진 원본만) | 바뀜 0(멈춤 → 켜짐이 없어 보정을 타지 않는다) |

### 5-4. 화면 문장 (서버가 준 수만 · 줄표 0 · 모델명 0 · native dialog 0)

다시 켜기 창(`JourneyModalShell` 그대로 · 단추 셋 = `grid grid-cols-1 sm:grid-cols-3` · `break-keep` · 폭 320 ~ 1920 확인):

| 경우 | 문장(크레딧 한 줄 · 멈춘 이유 · 겹침 아래) | 단추 |
|---|---|---|
| 지난 고객 0 · 세는 중 · 못 읽음 | (없음 · 지금 그대로) | [닫기] [다시 켜기](`'ask'` · 켜는 순간 서버가 다시 세어 고를 것이 있으면 켜지 않고 아래 줄로 바뀐다) |
| 지난 고객 n명 · 고를 수 있음(미리보기 또는 `RESUME_TIMING_REQUIRED` 답) | 「멈춘 동안 예정 시각이 지난 고객이 n명 있어요.」 · 「지금 보내면 다음 단계도 오늘 이 시각부터 이어서 세요. 정한 시각에 보내면 처음 정한 시각을 그대로 지켜요.」 | [닫기] [지금 보내기] [「12월 17일 오전 10:00부터 정한 시각에 보내기」](`firstSendAt` 없음 = 「정한 시각에 이어 가기」) |
| 날짜 기준 | (지난 날 k명) 「날짜를 정한 여정이라 지난 날짜 고객 k명은 보내지 않고 끝내요.」 · (오늘 m명) 「오늘 예정 시각이 지난 고객 m명은 지금 보내요.」 | [닫기] [다시 켜기] |
| 한 번 보내기 | (m명) 「한 번 보내는 여정이라 예정 시각이 지난 고객 m명은 지금 보내요.」 | [닫기] [다시 켜기] |
| (어느 경우든) 사건 기다리기 j명 | 덧붙임 「행동을 기다리는 단계의 고객 j명은 어느 쪽을 눌러도 같아요. 켜면 행동을 기다리다가 행동했거나 기다리는 기간이 끝나면 다음 단계로 넘어가요.」 | — |

- 날짜 · 시각 글자 = `formatKstMonthDayTime`(화면 공용 · 「12월 17일 오전 10:00」).
- 켠 뒤 알림 = 서버 답 `resume`(실제 값):
  - `timing = scheduled` · `kept > 0` · `firstSendAt` 있음 → 「다시 켰어요. 예정 시각이 지난 고객은 12월 17일 오전 10:00부터 정한 시각에 보내요.」(실제로 옮긴 메시지 행의 가장 이른 값 · 미리본 뒤 시각이 지나 하루 밀린 경우도 실제 값)
  - `timing = scheduled` · `kept > 0` · `firstSendAt` 없음 → 「다시 켰어요. 예정 시각이 지난 고객은 정한 시각에 이어 가요.」
  - 그 밖(`now` · 옮긴 것 0) = 지금 문장 그대로.
  - `olderFailed > 0` → 덧붙임 「함께 켜는 옛 판 n개는 다시 켜지 못했어요.」(단건은 지금 `olderFailed` 안내 자리 그대로).
- 시각은 처음 정한 예정 시각이다. 문자 칸이면 실행기 발송 창 관문(`sendWindowStateFor`)이 그 시각에 지금처럼 다시 본다(밤 시각이면 지금 규칙대로 다음 발송 창).
- 문장 소유 = `frontend/src/utils/journey-credit-copy.ts`(다시 켜기 문장 한 벌 · 세 창이 같이 쓴다).
- 켜기 전 점검 결과 줄(`RESUME_TIMING_REQUIRED`) = 「멈춘 동안 예정 시각이 지난 고객이 n명 있어 켜지 않았어요.」 + [보낼 때 고르기].

## 6. 같은 뿌리 전수 (다시 켜기 · 이어 보내기 경로 · 같은 배포 grep)

grep = `router.(post|put|patch)(... resume|activate|reactivate)` 라우트 전부 + `재개|다시 켜|resume` 가 `next_run_at` 과 함께 나오는 줄.

| 자리 | 때가 지난 예약 처리 | 판정 |
|---|---|---|
| 여정 다시 켜기 `ai.ts:3545` · `:3604` | 다음 바퀴에 바로 | 접수 = 이 설계 |
| 자동발송 재개 `auto-campaigns.ts:885` | `calcNextRunAt` = 다음 정한 시각 · 지난 회차 건너뜀 | 같은 결함 아님(정한 시각 유지 · 바로 안 나감) |
| 분할 발송 이어 보내기 `campaign-split.ts:140` | 사람이 「이어 보내기」 = 지금 | 같은 결함 아님(지금이 요청 뜻) |
| 플래너 다시 시작 `marketing-planner.ts:468` | 예정일 당일만 · 지난 날 = 실행 안 함(`planner-execution.ts:87 classifyExecutionWindow`) | 같은 결함 아님 |
| DM 다시 열기 `dm.ts:890` · 아웃리치 `sales-outreach.ts:256` | 시각 예약 없음 | 해당 없음 |

## 7. 계약 시험 (대상은 소스에서 기계로 뽑는다)

| 이름 | 무엇을 | 대상 뽑기 | 변이(빨간불이어야) |
|---|---|---|---|
| `journey-resume-timing-1216` T1 | 관문 호출 전수가 `resumeTiming` 을 넘기거나, 멈춘 여정을 켜지 않는 자리(초안 · 켜진 원본만)임을 같은 호출 글자에서 증명 | backend `src` 의 `activateJourneyGuarded(` 호출 전수(시험 파일 제외) · 면제 = 호출 인자에 `draftOnly` · `requireActiveSource` 가 있는 줄만(낡은 면제 = 실패) | `resumeLineageSiblings` 에서 값 빼기 |
| T2 | 화면에서 `/activate` · `/journeys-activate-batch` 로 보내는 몸 전수에 `resumeTiming` · 화면 글자 `'now'` · `'scheduled'` 는 `ResumeTimingChoice` 의 두 단추 처리에만(그 밖 = `'ask'`) | frontend `src` 의 그 두 주소 요청 전수 · `resumeTiming` 값 글자 전수 | 확인 창 몸에서 빼기 · [다시 켜기]에 `'now'` |
| T3 | 미리보기 · 정한 시각 지키기가 같은 조건 조각(`RESUME_OVERDUE_COND`) · 같은 식(`RESUME_KEEP_CLOCK_EXPR`)을 · 되살리기와 미리보기가 같은 `RESUME_REVIVABLE_COND` 를 · 날짜 기준 끝냄과 미리보기가 같은 `RESUME_STALE_ANCHOR_COND` 를 쓴다 · 조각의 다음 칸 = `current_step_order + 1` | `journey-resume.ts` 상수 글자 | 미리보기에서 사건 기다리기 제외 빼기 · `+ 1` 빼기 |
| T4 | `parseResumeTiming`: 없음 = now · 세 값 그대로 · 그 밖 = 400 · `mergeResumeOutcomes` + `resumeAnswer`: kept 합 · `msgMin` · `otherMin` 각각 최솟값 · 실패 수 · 본판 메시지 10시 + 옛 판 기다리기 9시 = `firstSendAt` null · 본판 메시지 10시 + 옛 판 기다리기 11시 = 10시 · `firstSendAtOf`: 메시지만 = 그 값 · 메시지가 같거나 이름 = 메시지 값 · 기다리기가 더 이름 = null · 메시지 없음 = null | 순수 함수 | 없음 → scheduled · 최솟값 → 최댓값 · `<=` → 무조건 메시지 값 · 판별 날짜를 합치기 |
| T5 | 보정 기준 시각 = 활성화 문장의 `activated_clock`(`applyResumeAdjustments` 호출 인자 글자) | `journey-builder.ts` 호출 글자 | `approved_at` 으로 되돌리기 |
| `journey-resume-timing-1216.pg` P1 | 실 PG: 첫 칸 대기 실행(`current_step_order = 0` · 1칸 = 메시지 · 어제 10:00) · 2칸 대기 실행(내일 14:00) · `scheduled` = 앞것 → 켠 뒤 첫 10:00 · 뒤것 그대로 · `now` = 둘 다 그대로(결정 ⑧ 시험 그대로 통과) | 실 PG | 앞날 실행까지 밀기 · N 내림 · `+ 1` 빼기 |
| P2 | 다음 칸 `next_business_day` · 새 날짜 토요일 → 월요일 같은 시각 | 실 PG | 주말 건너뛰기 빼기 |
| P3 | 다음 칸이 시간 기다리기 · 조건 = 같이 옮김 · 다음 칸이 사건 기다리기 · 끝 = 손대지 않음 · 사건 기다리기 바로 뒤 메시지 실행(실행기 저장 꼴) = 옮김 · 분기 목적지(`jumpExecutions` 꼴 = 목적지 − 1) = 목적지 칸 기준 | 실 PG | 사건 기다리기 제외 빼기 |
| P4 | 날짜 기준에 `scheduled` = 지금과 같음(지난 날 끝냄 · 오늘 그대로) · 한 번 보내기에 `scheduled` = 지금과 같음(지난 실행 끝내지 않음) · 둘 다 응답 `timing = now` · 미리보기 `staleEnd` = 날짜 기준만 | 실 PG | 단발 판정 빼기 · 한 번 보내기에 끝냄 넓히기 |
| P5 | 같은 시각 기준 `resumeStats` 의 `overdue` = `scheduled` 로 옮긴 행 수 · `firstSendAt` = 켜기 답 값(계보 옛 판만 옮기는 경우 · 되살릴 자동 멈춤 실행이 지난 것 · 앞날 것 섞인 경우 · 다음 칸이 기다리기만인 경우 = null · 기다리기 행이 메시지 행보다 이른 경우 = null · 기다리기 행이 더 늦은 경우 = 메시지 행 값 · 본판 메시지 + 옛 판 기다리기가 더 이른 경우 = 미리보기 · 켜기 답 둘 다 null · 옛 판 기다리기가 더 늦은 경우 = 둘 다 본판 메시지 값) | 실 PG | 미리보기 대상에서 옛 판 빼기 · 되살릴 실행 수를 따로 더하기 · 판별 날짜를 합치기 |
| P6 | 옛 판 하나가 켜기에 실패 = 응답 `kept` 는 켠 판만 · `olderFailed = 1` · 묶음 켜기 항목도 같은 값 | 실 PG | 묶음에서 옛 판 결과 버리기 |
| P7 | `'ask'` — 지난 실행 있음 = `RESUME_TIMING_REQUIRED` · 여정 `paused` 그대로 · 실행 `next_run_at` · 상태 그대로 · 기준선 · 커서 그대로(되돌림) · `resumeChoice.overdue` = 그 시각 `scheduled` 가 옮길 행 수 · 본판 0 이고 옛 판만 있음 = 같은 답 · 지난 실행 0 = 켜짐 · `resume.timing = now` · 단발 = 켜짐(지금 동작) · 묶음 = 그 항목만 같은 코드 · 뒤 항목은 켜짐 | 실 PG | `'ask'` 를 `now` 로 접기 · 옛 판 빼고 세기 · 되돌리지 않고 실패만 답 |
| P8 | `eventWait` = 다음 칸이 사건 기다리기이고 예정 시각이 지난 실행 수(`waiting_event` 기록 있는 것 · 없는 것 모두) · 두 선택 모두 그 실행의 `next_run_at` · 상태 바뀜 0(실행기 동작 그대로) | 실 PG | 기록 있는 것만 세기 · `scheduled` 가 사건 기다리기 실행을 옮기기 |
| 기존 | `journey-pause-resume-1102` · 11-02 「5분 멈춤 → 다시 켜기 = 미래 실행 시각 불변」 | 그대로 통과해야 | — |

## 8. 직원 지시문 (구현 전 · 엑셀 한 장 · 시트 = 「다시 켜기 정한 시각」)

준비: 테스트계정 = 아이디 sgbaek(인비토 시험 회사) · 여정 = 「신규 가입 환영 · 첫 구매 안내」(지금 멈춤) · 결과 알림 받는 휴대폰 = 그 계정 담당자 휴대폰(지금 결과 알림이 오는 번호).

| 순 | 하세요 | 보이면 맞음 | 맞음 / 다름 |
|---|---|---|---|
| 1 | 아이디 sgbaek 으로 로그인한다 | 첫 화면이 열린다 | |
| 2 | 「AI 오퍼레이터」를 누르고 「여정 자동화」를 누른다 | 「신규 가입 환영 · 첫 구매 안내」 카드에 「멈춤」이 보인다 | |
| 3 | 그 카드의 「다시 켜기」를 누른다 | 창 제목 「신규 가입 환영 · 첫 구매 안내 다시 켜기」 · 「멈춘 동안 예정 시각이 지난 고객이 ○명 있어요.」 · 단추 셋 「닫기」 「지금 보내기」 「○월 ○일 오전 ○○:○○부터 정한 시각에 보내기」(첫 문자 시각을 모르면 날짜 없이 「정한 시각에 이어 가기」 · 날짜 = 오늘 또는 내일 · 시각 = 오전 10시대 또는 오후 2시대) · 그 날짜 · 시각을 적어 둔다 | |
| 4 | 「○월 ○일 … 정한 시각에 보내기」를 누른다 | 화면 위 알림 「다시 켰어요. 예정 시각이 지난 고객은 ○월 ○일 …부터 정한 시각에 보내요.」(3번에 적은 날짜 · 시각) · 카드에 「켜짐」 | |
| 5 | 3번에 적은 날짜 · 시각에서 15분 지난 때까지 기다린다(예: 오전 10시 1분이면 오전 10시 16분까지) | 4번을 누른 뒤 그 시각 전에는 휴대폰에 「신규 가입 환영 · 첫 구매 안내」 결과 알림이 오지 않았다 · 그 시각 뒤 15분 안에 그 결과 알림이 온다 | |
| 6 | 카드의 「멈추기」를 누른다 | 알림 「멈췄어요. 같은 자리에서 다시 켤 수 있어요.」 · 카드에 「멈춤」 | |
| 7 | 바로 「다시 켜기」를 누른다 | 「멈춘 동안 예정 시각이 지난 고객」 문장이 없다 · 단추 둘 「닫기」 「다시 켜기」 | |
| 8 | 「다시 켜기」를 누른다 | 알림 「다시 켰어요.」 · 카드에 「켜짐」 | |

## 9. 배포 · 되돌리기

- DDL 0 · 백엔드 + 화면 한 배포. 섞이는 순간: 새 화면 + 옛 서버 = 미리보기 주소가 없어 두 단추를 띄우지 않음 → [다시 켜기] → 옛 서버가 값을 모름 = 지금 동작(약속한 시각이 화면에 없다) · 옛 화면 + 새 서버 = 값을 안 보내 `now`(지금 동작).
- 되돌리기 = 커밋 되돌림 하나(저장 형식 · 원장 변화 0 · 이미 옮긴 `next_run_at` 은 사람이 고른 시각이라 그대로 둔다).
- 배포 뒤 확인 = 운영 읽기 하나(배포 명령 때 드림): 다음 다시 켜기 때 `journey_executions` 옮긴 행 수 = 응답 `kept`.
- ★1216 배포 결과 = 45a1c63f 19:57(C188 ~ C192-H2 한 판 · 원장 C190-H1 결과 · 배포본 parseResumeTiming · 화면 글자 넷 확인) · 직원 시트 = 1216 채팅 전달(화면 소스 대조 · 시각 모를 때 단추 = 「정한 시각에 이어 가기」 journey-credit-copy.ts:61) · 닫힘 = 직원 실행 결과 · 남은 = 위 운영 읽기

## 10. 추가 과제 (기록 · 이번 축 아님)

- T1. Team 다리(`team-act.ts` journey_activate)에서 「정한 시각에 보내기」를 고르는 칸 — 지금은 값 없음 = 지금 보내기(바뀜 0).
- T3. 사건 기다리기에서 넘어간 실행의 다음 칸 지연을 사건 시각(또는 기다림 만료 시각)부터 세기 — 지금은 멈춤과 무관하게 실행기가 확인한 시각부터 센다(평소 15분 안 차이 · 멈춘 동안이면 그 기간만큼). 이번에는 창이 수를 미리 말한다.
- T4. 묶음 켜기의 옛 판 실패 전체 내역(이번에는 수만 · 단건은 지금도 내역).
- T2. 결과 알림 「성공 0 · 실패 19 / 96」 = 이 회사(c7c97996)가 도달 불가 시험 번호를 쓰도록 만든 회사(`docs/2026-10-09-demo-company-design.md` §9-1)라서인지 미검증 · 확인 = 그 발송의 실패 사유 분포(운영 읽기 한 줄).
