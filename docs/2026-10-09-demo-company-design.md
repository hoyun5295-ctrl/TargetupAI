# 시연 회사 설계서 (2026-10-09)

> Harold 지시(1009): 시연용 회사 1개(로그인 `hanjulai` · 첫 로그인 비밀번호 변경) · 매일 합성 고객·구매가 싱크 에이전트와 같은 수집 경로로 들어오고 · 여정 기본 세팅 + 자동마케팅(생일) 세팅 ·
> **발송은 아예 안 나가고 발송 엔진까지도 안 가게** · 돈·통계·학습 오염 0.
> 브레인스토밍(COLLAB §1 · 5역할 · 교차 토론 1회 · 회의론자 최종 검증 12항목) 수렴안.

## 0. 불변식

1. **시연 회사 판정 = `utils/demo-company.ts` 한 곳**(`companies.is_demo`). 계정 이름·ENV 로 판정하지 않는다. 켜는 곳 = 시드 스크립트뿐(화면 수정 0).
2. **시연 회사 발송 0** — 문자 큐(MySQL)·알림톡·이메일·테스트·스팸 테스트 어느 것도 나가지 않는다. 판정은 **효과가 만들어지는 함수 안**에 있다(경로 층 + 최후 방어 층 두 겹).
3. **시연 회사 돈 0** — 선불 차감·AI 크레딧 차감·청구가 생기지 않는다. 환불 경로는 막지 않는다(no-op · 다른 회사 루프를 멈추지 않게).
4. **오염 0** — 회사 간 학습 풀·관리자 전역 집계에 시연 회사가 들어가지 않는다.
5. **목업 0** — 화면에 그려 넣지 않는다. 합성 데이터가 진짜 엔진(여정 실행기·자동마케팅 대상 계산)을 타고, 막힌 발송은 "시연 기록"으로 남아 여정이 다음 단계로 간다. **클릭은 합성하지 않는다**(목표 달성은 구매 원장 판정으로 생긴다 · journey-executor `hasPurchasedSince`).
6. 판정 조회 실패 = fail-closed: 컬럼 부재(42703)만 "시연 아님"(시연 회사는 컬럼 뒤에만 생긴다) · 그 밖의 오류는 throw.

## 1. 표식 · DDL

`ALTER TABLE companies ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;` — **배포 뒤** Harold 실행. 판정 CT 는 컬럼 부재를 견딘다(전역 집계는 SQL 에 컬럼을 쓰지 않고 CT 가 준 id 목록으로 뺀다).

## 2. 경로 층 (진행을 기록하는 층)

| 경로 | 자리 | 처리 |
|------|------|------|
| 여정 | journey-executor processExecution · 발송 직전 상태 재확인 뒤 · 잔액 확인 앞 | step_log `status='sent'` · cost 0 · campaign_id NULL · `error_reason='demo_simulated'` → advanceOrComplete. 라인그룹 검사는 시연이면 건너뛴다(시연 회사는 라인그룹 미배정 = 2차 벽) |
| 자동마케팅(continuous-operator) | dispatchProposalSend · 적재 표식·createDirectSendCampaign 앞(시연 판정은 함수 첫머리 · 실발송 전용 080·등록 발신번호 검사는 시연이면 건너뛴다 · Codex 1R) | 제안 `sent` 마감 + meta `{ demo:{simulated, recipients, at} }` · 크레딧 차감 미도달 |
| 스팸 검사 공용 CT | autoSpamTestWithRegenerate(자동마케팅 · 리마인드 · 화면 재검사 공통) | 시연이면 검사 발송 없이 통과 |
| 여정 스팸 검사(★1010 추가) | runStepSpamTest(발송 2시간 전 스캐너 · 활성화 검증 공용) | 시연이면 검사 발송 없이 통과 · 1010 운영 로그 `[DEMO-LEAK] prepaidDeduct ref=spam:` 1건으로 발견(최후 방어가 막음 · 돈 · 발송 0) |
| 여정 발송 전 담당자 문자 | journey-pretest-notifier notifyManagerForStep | 시연이면 return |
| 담당자 통지 | notifyOperatorAdmins | 시연이면 맨 앞 return |
| 옛 자동발송(auto-campaign-worker · 신규 생성 410) | executeAutoCampaign · 사전알림 · 문안 알림 | 시연이면 return(기록 없음) |

## 3. 사람 입구 (거절)

사람이 누르는 발송·돈 입구는 맨 앞에서 `assertNotDemoCompany` → 409 `DEMO_BLOCKED` "시연 회사는 실제로 보내거나 결제하지 않습니다". 대상 = 직접 발송(`POST /campaigns/direct-send` · `/direct-send/commit`) · AI 캠페인 발송(`POST /campaigns/:id/send`) · 테스트 발송 · 브랜드 발송 · 스팸 테스트 · createDirectSendCampaign(공통 길목) · 충전 요청 · 발신번호 등록 · 080 등록. 화면은 기존 오류 표시(토스트)로 문구를 보여 준다.

## 4. 최후 방어 층 (도달 = 사고)

sms-queue 적재 CT 4개(bulkInsertSmsQueue · insertAlimtalkQueue · insertBrandQueue · insertTestSmsQueue) = 시연 회사면 throw + `[DEMO-LEAK]` 경보. `prepaidDeduct` = `{ ok:false }`(원장 0 · 발송이 멈춘다) + 경보. `prepaidRefund` = no-op + 경보(정산 스위퍼 회사 루프를 멈추지 않게). AI 크레딧 = `checkCredit` 통과 · `deductCredit` 은 `skipReason:'not_applicable'`(차감 대상 아님). 고객 발송이 MySQL 큐에 닿는 길은 위 CT 4개뿐이다(그 밖의 직접 INSERT = 로그인 인증·계정 알림 시스템 문자 · 1009 전수 grep). 회사를 판정할 수 없는 분기(인자 없는 테스트 적재)는 그대로 둔다(시스템 경로).

## 5. 제외 (회사 간 풀·전역 집계)

training-logger(logTrainingData · logCampaignTraining) 맨 앞 · AI 메모리 적재 워커 회사 루프 · 동종 벤치마크 · 베스트 카피 채굴 · 관리자 AI 학습 개요(operator_proposals 합계). 차감·캠페인이 생기지 않으므로 청구 입력은 0(시드는 요금제를 두지 않는다).

## 6. 화면

- 로그인 응답 `user.company.isDemo`(auth.ts · login-issue.ts 두 SELECT) → 앱 전역 띠 1줄(slate) "시연 회사 · 고객·구매는 매일 만들어지는 가상 데이터이고 문자는 실제로 나가지 않습니다".
- 여정 통계: `demo_simulated_count` 한 열 · 발송 수에서 뺀다 · 화면은 "시연 n".
- 그 밖(자동마케팅 비용·귀속 매출 문구, 슈퍼관리자 "시연" 배지)은 추가 과제.

## 7. 비밀번호

- 시드: 비밀번호는 ENV `DEMO_INIT_PASSWORD`(셸 `read -s` 로 받아 넘긴다 · argv·로그·감사 0) · `must_change_password=true`.
- **서버 강제**: must_change_password 인 일반 사용자는 로그인 시 세션 대신 변경 전용 흐름(지금은 프론트만 강제 · 토큰은 발급됨) → 서버가 비밀번호 변경·로그아웃 외 API 를 403 `PASSWORD_CHANGE_REQUIRED`.
- LoginPage 비밀번호 변경 응답 `res.ok` 를 확인한다(지금은 실패해도 로그인된다).

## 8. 합성 데이터

- **시드 스크립트** `packages/backend/scripts/setup-demo-company.ts`(Harold 서버 1회 · 멱등 · 끊기면 같은 명령으로 이어 간다): 회사 생성(공용 CT) 직후 `is_demo=true`(서버는 그 회사를 아직 캐시하지 않았다) · 라인그룹 NULL · use_db_sync · 요금제 없음 → 싱크 시크릿(서버엔 해시 · 원문은 **즉시** 권한 600 파일 · 화면 출력 0) → users `hanjulai`(bcrypt · must_change_password) → **고객 3,000명 + 과거 구매 이력**(입력 데이터만 · 결과 소급 0 · 덜 들어갔으면 다시 보낸다) → 여정 3개(신규 가입 환영 · 구매 후 재구매 · 휴면 고객 · LMS · 검증 통과 표식) **고객 적재 뒤에 켠다** → 생일 자동마케팅(segment birthday · 매일 10시 · 직접 쓴 문안).
- **매일 생성 워커**(utils/demo-data.ts): ENV `DEMO_SYNC_API_KEY`·`DEMO_SYNC_SECRET` 이 있을 때만 뜬다 · 키가 시연 회사 것이 아니면 거절 · 07:00 KST 이후 1회 · 루프백 `POST /api/sync/customers`·`/purchases`(사설 IP = 출발지 통제 통과) · 날짜 시드 결정적 · 어제 영업분(새 고객 20~40 · 재구매 30~80 · 주말 1.3배) · 순서 = 새 고객 → 구매(원장 고유 키 멱등) → 재구매 고객 누적값은 **구매 원장에서 다시 계산**(같은 날 다시 돌려도 이중 가산 0 · Codex 1R) · 생일은 3,000명에 고르게(하루 약 8명) · 수신동의 true 일관.
- 번호 = `0100`·`0101` 로 시작하는 11자리(010-0xxx 미할당 국번 · normalizePhone 통과).
- 예열 = 시연 날짜에서 거꾸로 최소 14일 · 권장 4주(지도 숫자가 30일 창).

## 9. 계약 테스트

- 행동: 시연 회사로 최후 방어 CT 호출 → throw · prepaidRefund → no-op · 판정 반전 변이에서 테스트 실패 확인.
- 소스: 사람 입구 라우트 목록에 `assertNotDemoCompany` 가 있다 · 여정 실행기 절단점이 잔액 확인보다 앞이다.

## 9-1. ★1020 시연이 아닌 테스트 회사에도 합성 데이터 (Harold 지시 · 인비토 회사 = suran · gwchae · sgbaek · mobile)

- **목적** = 실발송은 그대로 두고(시연 표식 is_demo 를 켜지 않는다) 도달 불가 번호 고객 · 구매만 매일 쌓아 여정 · 자동마케팅을 실제 발송으로 시험한다.
- **허용** = 시연 회사이거나 ENV `SYNTHETIC_DATA_COMPANY_IDS`(쉼표)에 id 를 적은 회사만(`demo-data.ts syntheticTargetCompanyIdOfKey`). 목록에 없는 실회사 키는 거절.
- **매일 워커** = 키 여러 개(`DEMO_SYNC_API_KEY`·`DEMO_SYNC_SECRET` 한 쌍 + `SYNTHETIC_SYNC_KEYS` 「키:시크릿」 쉼표) · 키마다 하루 1회 · 한 회사 실패가 다른 회사를 막지 않는다.
- **재설정** = `scripts/reset-synthetic-test-company.ts <회사 id>`(점검 → `--apply --expect`): 허용 목록 · 비시연 · 전원 가짜 번호(`SYNTHETIC_PHONE_PATTERN` = 010-0xxx · 010-1xxx) 확인 → 고객 · 구매 + 외래키 자식 백업(권한 600) 뒤 삭제 → 싱크 시크릿 재발급(파일 먼저) → 시드 3,000명. 여정 · 자동마케팅은 만들지 않는다 · 수신거부 보존.
- **삭제 계획기** = `utils/fk-delete-plan.ts`(퇴역 시연 회사 삭제 스크립트와 공용 · DB 카탈로그가 정한다).
- 외래키 없는 customer_id 표(customer_stores 등)는 건드리지 않는다(새 고객은 새 uuid).
- 시험 = `utils/__tests__/synthetic-test-company-1020.test.ts`.
- **★1026 직원 계정 범위** = 합성 고객이 분류코드 DM01~DM03 소속으로 들어가 회사에 분류 체계가 생겼다 → `store-scope.ts` 판정상 미배정 직원(suran · sgbaek) = 차단 0명 · gwchae `{JIHYUN}` = 없는 코드라 0명(관리자만 3,279명). 서버 SQL 로 `companies.allow_user_full_access = true`(이전 false) · gwchae `store_codes = {DM01}`(이전 `{JIHYUN}` · 1,109명)로 바꿨다(Harold 실행 · 값 확인). 재설정 스크립트를 다시 돌려도 이 두 값은 그대로다(고객 · 구매만 다룬다).

## 9-2. ★1202 업종 프로필 (Harold 지시 · 업종별 시연 계정을 하나씩 · 첫 업종 = 피부과 · 12-03 신사에그의원 미팅)

- **목적** = 업종마다 그 업종 고객 · 구매 · 여정 · 자동마케팅이 들어 있는 시연 회사를 따로 둔다. 발송 0 · 돈 0 은 §0 그대로(`is_demo = true` 두 층) · 번호는 §8 그대로 도달 불가 대역(`demoPhone` = `0100` + 7자리).
- **축** = `utils/demo-data.ts` `DemoProfile`(회사 코드 · 난수 씨앗 이름공간 · 여성 비율 · 지점 · 상품 · 다시 받는 상품과 주기 · 첫 날 · 가입일 범위 · 등급 규칙 · 다니는 지점 비율 · 맞춤 칸). 목록 = `DEMO_PROFILES`(뷰티 · 피부과).
- **고르는 자리 한 곳** = `demoProfileOfCompany(companyId)` · `companies.company_code` 가 프로필의 회사 코드와 같으면 그 프로필 · 그 밖(모르는 코드 · 빈 값) = 뷰티. 새 칸 0 · DDL 0 · ENV 0.
- **뷰티 = 기본값** = 씨앗 이름공간이 빈 글자라 생성 결과가 축을 넣기 전과 글자 하나 다르지 않다(지문 고정 시험 · 아래).
- **피부과 프로필 값**(`DEMO_DERMA` · 회사 코드 `HANJULDERMADEMO` · 씨앗 `derma-`)
  - 지점 셋 = 본원 · 강남점 · 잠실점(DC01 ~ DC03) · 시술의 90% 는 다니는 지점에서(`homeStoreShare`).
  - 시술 20종(보톡스 · 필러 · 리프팅 · 스킨부스터 · 토닝 · 여드름 · 모공 · 제모 · 재생 관리 · 3만 ~ 149만 원) · 다시 받는 시술 8종과 주기(레이저토닝 14일 · 피코토닝 21일 · 아쿠아필 28일 · 리쥬란 30일 · 제모 35일 · 슈링크 90일 · 주름 보톡스 110일 · 사각턱 보톡스 120일).
  - 등급 = 누적 결제 금액(300만 VIP · 150만 골드 · 50만 실버 · 그 아래 일반 · `gradeBySpend`) · 시드와 매일 워커가 같은 규칙(`gradeFor`)이라 금액이 쌓이면 등급이 오른다.
  - 맞춤 칸 둘 = 관심 시술(custom_1) · 담당 실장(custom_2 · 그 고객 지점의 실장) · 싱크 수집의 `custom_fields` 로 들어간다.
  - 시드 = 3,000명 + 첫 날(2026-12-02)부터 **시드 당일까지** 매일 새 고객 묶음(`seedCohorts`). 당일 묶음까지 넣어야 워커가 다음 날 처음 돌아도(재기동이 자정을 넘김) 빠지는 고객이 없다 · 워커가 당일에 돌면 같은 번호 · 같은 원장 키를 같은 값으로 다시 보낼 뿐이다(Codex 구현 1R).
  - 실측(2026-12-02 시드) = 고객 3,022 · 구매 10,192건 · 구매 고객 2,145 · 합계 약 13.1억 원 · 300만 이상 59명 · 150만 이상 273명(12-03 시드 = 고객 3,044 · 구매 10,223건).
- **시드 스크립트** `scripts/setup-demo-company.ts --profile=derma`
  - 로그인 아이디 = ENV `DEMO_LOGIN_ID` · 비밀번호 = ENV `DEMO_INIT_PASSWORD`(둘 다 서버에서 `read` 로 입력 · 인자 · 출력 · 로그 0 · §7 그대로 첫 로그인 때 변경 강제). 입력한 아이디가 다른 회사 것이면 멈춘다 · 뷰티 아이디 `hanjulai` 는 받지 않는다(뷰티는 회사를 아이디로 찾으므로 아이디 하나 = 업종 하나 · Codex 구현 1R).
  - 순서 = 회사(공용 CT · 기본 단가는 CT 가 넣는다) → 시연 표식 → 싱크 시크릿 파일 `~/demo-sync-derma.env`(권한 600) → 관리자 계정 · 회신번호(도달 불가) → 맞춤 칸 이름 → 고객 · 구매 → 등급 순서(일반 < 실버 < 골드 < VIP) · 브랜드 색 · 브랜드 기본 정보(「넣었다」 판정 = 값마다 제 저장값: 색 = 저장된 키트의 대표색 · 기본 정보 = 브랜드 이름 · 색은 쓴 뒤 다시 읽어 비어 있으면 멈춘다 · 하나만 들어간 채 끊겨도 다시 돌리면 덜 들어간 것만 채운다 · Codex 구현 1R · 2R) → 여정 7 → 자동마케팅 3 → 이미지 보관함 예시.
  - 여정 7 = 첫 방문 환영(3칸) · 첫 시술 후 관리 안내(3칸) · 재방문 감사(2칸 · 첫 시술 고객 빼기) · 오랜만에 안부 인사(2칸) · 다시 오신 고객 환영(1칸) · 다시 많이 받는 시술 둘의 「다음 관리 안내」(2칸씩). 간격 = 여정 진단 CT 실측값.
  - 자동마케팅 3 = 생일 축하(매일 10시) · VIP 감사 인사(매월 1일 11시) · 최근 30일 시술 고객 관리 안내(매월 15일 14시). 매일 · 매주 반복은 같은 고객 반복 짝 판정에 걸려 매월로 둔다. 전부 직접 쓴 문안(AI 생성 0) · 등록 = 화면과 같은 `registerOperator`(시연 회사 = 차감 0 · 승인 기간 없이 등록 = 회차마다 담당자 확인).
  - 이미지 보관함 예시(★1202 Harold 「이미지 예시를 그 아이디 저장소에」) = `scripts/demo-assets/derma/` 의 포스터 여섯 장(상담 예약 · 겨울 보습 관리 · VIP 감사 · 생일 · 예약 확인 · 다시 오신 고객)을 그 회사 보관함에 이미지 스튜디오 결과물로 넣는다(`studioSamples`). 그림 = 이미지 스튜디오 실제 템플릿(피부 상담의 날 · 더마 클리닉 · 리넨 라이트 · 버스데이 클럽 · 예약 확인 알림 · 컴백 웰컴) + `buildPosterPrompt` 로 뽑은 프롬프트 · 3:4 · 2K. 한 장마다 영구 자리에 쓰기(`writeStudioPermanent` · 주소 = 회사 id · 파일 이름으로 정해짐) → 이미 있으면 건너뜀(`getAssetByUrl`) → 떠 있는 서버가 그 주소를 내주는지 루프백 확인 → 화면 저장과 같은 등재(`registerAssetConfirmed`). 새 SQL 0줄.
  - 문안 = 안내 · 주의사항 · 예약 권유만(시술 전후 비교 · 효과 단정 · 최상급 · 지어낸 할인 0) · 포스터 글자도 같은 기준.
  - 업종 코드 = `beauty`(15종에 병원 없음 · 가장 가까운 값 · 브랜드 학습 화면에서 바꿀 수 있다).
- **매일 이어 가기** = 스크립트가 적어 준 파일의 「키:시크릿」을 서버 `.env` `SYNTHETIC_SYNC_KEYS` 줄 끝에 덧붙이고 재기동(§9-1 워커 그대로 · 시연 회사 길 `pushDemoDaily` 가 프로필을 골라 보낸다).
- **기존 동작 변화 0**
  | 대상 | 근거 |
  |------|------|
  | 일반 회사(미가입 · 직접발송만 쓰는 회사 포함) | 고친 파일 = `demo-data.ts`(시연 · 합성 허용 회사만 부르는 워커) · 시드 스크립트 · 시험. 발송 · 과금 · 화면 코드 0줄 |
  | hanjulai 시연 회사 | 회사 코드가 뷰티 프로필 → 생성 결과 지문 동일(시드 · 하루치 · 고객 · 타임라인 · 축 넣기 전 코드로 뽑아 고정) |
  | 인비토 합성 회사(v3 길) | `pushRealismDaily` · `buildRealismBatch` 등은 프로필 인자를 받지 않는다 = 기본값 뷰티 |
  | 재설정 · 퇴역 스크립트 · 성과 벤치마크 제외 | 부르는 함수 서명은 기본 인자만 늘었다(뒤에 붙는 선택 인자) |
- **스크립트 고침 셋**(10-09 뒤 CT 이름이 바뀌어 스크립트가 돌지 않던 것) = `createOperator` → `registerOperator` · `pauseJourney` = `journey-builder` 것(회사 id 인자) · `loadProductCycles(회사, 개수)`(문은 결과가 들고 온다). 서버 실행은 `npx ts-node --transpile-only`(스크립트만 뿌리로 타입을 보면 Express 요청 타입 보강을 못 읽는다 · `oneline-demo-set.ts` 와 같은 사정) · 타입 검사는 로컬에서 src 전체와 함께 본다.
- **시험** = `utils/__tests__/demo-profile-1202.test.ts`(17건: 뷰티 지문 고정 · 프로필 표 짜임 · 피부과 번호 전부 도달 불가 · 화장품 0 · 프로필마다 따로 기억 · 등급 = 누적 금액 · 맞춤 칸 · 다니는 지점 · 시드 당일 워커 = 새 줄 0 · 시드 다음 날 첫 워커 = 그날 시드와 같은 고객 · 구매(빠짐 0) · 회사 코드 → 프로필 · 매일 워커 배선). 스크립트 = src 전체와 함께 타입 검사 0 + DB 없이 끝까지 불러오기(비밀번호 없음에서 멈춤) 확인.
- **남은 일(기록)**
  - 예약 여정(`cdp.reservation_created`)은 시연 회사에 합성 예약 길이 없어 넣지 않았다. 피부과 시연에 예약 확인 · 전날 안내 여정을 보이려면 합성 예약 수집 길이 먼저다.
  - 여정 통계는 켠 날부터 쌓인다(§8 예열 최소 14일). 12-03 미팅에서 숫자가 찬 화면은 hanjulai 로 보인다.
  - 업종 코드에 병원 · 의원이 없다(문안 생성 품질 영향 미검증) · 이미지 스튜디오 템플릿에 병원 갈래가 없다(피부과 한 장).
  - 다음 업종을 더할 때 = `DEMO_PROFILES` 에 프로필 하나 + 스크립트 `SETUPS` 에 문안 한 벌.

## 10. 범위 밖 (기록)

- 이메일 발송 경로는 게이트를 두지 않았다(합성 고객에 이메일 0 · 사람이 누르는 이메일 테스트 발송은 남는다 · 필요하면 email-channel 공용 함수에 같은 가드).

- journey-stats 단계 전환이 cdp_events 'purchase' 만 센다 → 싱크 고객사 전체 전환 0(별건 버그 · 시연과 무관).
- 일반 사용자 비밀번호 최소 길이 8 → 10.
- MySQL 큐에 시연 회사 app_etc2 가 생기면 경보하는 감시 워커.
- 자동마케팅 비용·귀속 매출 카드 문구 · 슈퍼관리자 "시연" 배지 · 상태 배지 "시연 기록".
