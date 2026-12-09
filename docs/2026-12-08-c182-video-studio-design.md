# C182 영상 스튜디오(업종 예시 · 빈칸만 묻는 마법사 · 엔진 원가 갈래) 설계서

> 지시 = Harold 1208 「한줄로에 영상스튜디오에 예시로 각 업종별 보여주고 간편하게 CF 만들 수 있는 기능자체를 업데이트하고싶은거야」 · 「그 영상들엔 소리까지 다 나와야해」 · 「설계서 쓰도록하자 … 마법사를 통해 필요한 정보를 모은뒤 그걸 완벽하게 프롬프트로 넣을 방법만 찾으면 끝」 · 「가격이 그러면 해피완이 우리 원가측면에서도 압도적으로 낫겠는데?」 · 「원가가 그렇게 싸면 만든걸 다시 1080 으로 만들어도 씨댄스보다 쌀거 같은데?」
> 스펙 = 목업 `docs/mockups/video-studio-start/index.html`(예시 다섯 편 = 실제 생성 결과 · 1208 Harold 귀 확인 「다 잘 들린다 이대로 시안으로」) · 틀 = C180 · C181(입구 카드 둘 + 큰 창 · 저장소 카드 고정)
> 서버 지금 = 로컬 HEAD 50683bd7 소스. 영상 엔진 = 꺼짐(원장 C179-H1 「ENV 아직 안 넣음」 · 단가 0 = `ai-credit-calc.ts:215 ~ 216` → `isVideoCfReady` 거짓 → 화면 「준비 중」). 같은 작업 트리에 다른 세션 미커밋 변경 있음(`DmBuilderPage.tsx` 등) → 이 작업은 그 파일을 건드리지 않는다.
> 성격 = 새 메뉴 + C179 숏츠 CF 엔진 재사용. 발송 · 발송 보호 파일 다섯(campaigns · spam-filter · messageUtils · results · billing) 0줄. 돈 = 기존 영상 차감 경로(`finishCf` 저장 + 차감 한 트랜잭션)의 단가 값만.
> 빼는 것 = 비키니(윤슬) 예시(Harold 1208 「이번업데이트에서는 비키니는 빼자 … 전용제안페이지 만들때 사용하자」 · 보관 = `docs/mockups/video-studio-start/reserve-swimwear/`).
> 리뷰 = Codex 설계 1R needs-attention 6건 전부 수용 · 그중 셋(#3 · #4 · #5)은 뿌리 하나(「완성 = 엔진이 새 테이크를 한 번 더 만든다」) → §2-4 꼴을 바꿔 셋을 함께 닫음.
> 2R needs-attention 5건 전부 수용. 같은 부류 둘(대본 틀 · 제품 자리)은 덧대지 않고 구조를 바꿈. 레시피 = AI 에게 주는 입력 계약이고, 덮어쓰기 장치는 없앰(§3-3). 제품 자리 = 판정 함수 하나 `cfProductMode`(§3-4). 엔진 갈래 · 완성 기한 = 함수 둘 `draftEngineOf` · `draftDeadlineOf`(§2-4). once 완성 원본 = 완성 일이 접수 때 자기 폴더로 복사.
> 3R needs-attention 2건. 둘 다 같은 부류의 셋째 · 둘째라 자리를 옮겨 구조로 닫음. ① once 완성 원본 복사를 접수 트랜잭션에서 일꾼 queued 걸음으로 옮김(파일은 DB 트랜잭션이 되감지 못함 · 시안 원본 내려받기가 일꾼에 있는 것과 같은 자리 · 접수의 복사 · 되감기 코드는 없앰). ② 「입음」 = 영상 전체의 성질 · 모든 컷이 입음일 때만 `worn` · 하나라도 다르면 `mixed` 잠금(§3-4). C-5 에 「입었는지」 판정을 더하라는 권고는 받지 않음(근거 §3-4 끝).
> 4R needs-attention 2건 = once 완성 원본 수명이 넷째로 나옴(임대 넘어간 두 복사 · 대기 중 부모 쓸기). 반복 이유 = 부모 폴더가 소유한 파일의 **두 번째 사본**을 만들 때마다(접수 · 일꾼) 그 자리의 실패 면(되감기 · 임대)이 새로 생김. 구조 = 사본을 없앰. 완성 일은 부모 원본을 읽기만 하고, 파일을 지우는 유일한 자리 `sweepVideoCf` 가 「살아 있는 완성 자식이 있는 시안」을 건너뜀(§2-4).
> 5R needs-attention 1건 수용 = 쓸기 예외를 부모 원본을 실제로 읽는 once 시안으로 좁힘(finalize 시안은 지금 8일 그대로).
> 6R approve(지적 0 · 1208) = 설계 닫힘 → 구현.

## 0. 축 대조표(Harold 원문 → 축)

| # | 원문 | 축 | 이 축이 없으면 닫히나 |
|---|---|---|---|
| 1 | 「영상스튜디오에 예시로 각 업종별 보여주고 간편하게 CF 만들 수 있는 기능」 | A 허브 카드 「영상 스튜디오」 · 첫 화면(입구 둘) · 예시 창(업종 거름 · 보기 · 만들기) | 아니오 |
| 2 | 「그 영상들엔 소리까지 다 나와야해」 | A 카드 · 목록 = 소리 끔 자동 재생 · 예시를 누르면 소리 켠 재생 · 말하는 줄이 켜짐 | 아니오 |
| 3 | 「마법사를 통해 필요한 정보를 모은뒤 그걸 완벽하게 프롬프트로」 | B 예시 = 레시피 CT(컷 · 크기 · 시점 · 말하는 컷 · 제품 자리 · 장소 · 옷 · 검증된 영어 화면 문장 고정) · 마법사 = 모르는 칸만 · AI 는 대사 세 줄과 컷 동작 · 상품 모양만 | 아니오 |
| 4 | (메모리 1208) 영상 크레딧 「시안 50 · 마무리 150」 「깔끔하네」 | C 단가 `video-cf-draft` 50 · `video-cf-final` 150 | 아니오 |
| 5 | 「해피완이 우리 원가측면에서도 압도적으로」 · 「만든걸 다시 1080 으로 만들어도 씨댄스보다 쌀거」 | D 엔진 갈래 CT(시드댄스 = 초안 → 같은 영상 마무리 · 해피완 = 1080p 한 번 만들기 · 초안 = 같은 영상 480p 표시본 · 완성 = 엔진 호출 0) · 갈래는 초안 일에 고정 · 켜기 전 실측 | 아니오 |
| 6 | (메모리 1208) 제작 도구 줄 = 이미지 스튜디오 · SNS · 영상 스튜디오 · 「영상 스튜디오 = 숏츠 CF 를 독립 카드로」 | A 허브 판 제작 도구 줄 · 이미지 스튜디오 탭에서 숏츠 CF 빠짐 · 숏츠 CF 화면 = 영상 스튜디오 소속 「대본 · 컷부터 직접 쓰기」 | 아니오 |
| 7 | (메모리 1208) 「전부 방식을 통일하자」 · 「라이브러리는 고정」 | A C180 꼴 재사용(`HubModal` · `make-hub.css`) · 내 영상 카드 움직임 0 | 아니오 |
| 8 | 「이번업데이트에서는 비키니는 빼자」 | A 예시 다섯(결온 · 써마지 · 소요웨어 · 오후담 · 하루곁) | 아니오 |

빠진 축 0.

### 0-1 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0

| 바뀌는 자리 | 그 회사가 지나가나 | 근거 |
|---|---|---|
| 허브 판 제작 도구 줄 · 영상 스튜디오 화면 | 아니오 | 새 주소 `/video-studio` · 숏츠 CF 직접 쓰기 `/image-studio/shorts-cf` = `<PlanGate featureId="video-studio">` 뒤 · 요금제 칸 변경 0 · ★ 구현 때 바뀜(아래) |

★ 구현 때 바뀜(1208) — 입구 id = 안내 원장 id(`plan-feature-modal-contract` 시험 = 허브 카드 주소마다 `<PlanGate featureId="{원장 id}">`)라 `image-studio` 가 아니라 `video-studio` 로 둔다.
판정 함수 `fetchFeatureEntry`(`ai-operator-access.ts:71`) = 요금제 답(`isAiOperatorAllowed`)이 같고, 다른 점은 「요금제로 잠겼지만 이미지 스튜디오 무료체험을 신청한 회사」 하나뿐(`image-studio` 만 체험 갈래).
그 회사는 전에도 숏츠 CF 화면에 들어가도 서버 문 `videoCfGate` → `aiZonePlanBlockedFor` 에서 막혔다 → 이제 화면 대신 영상 스튜디오 안내 창이 뜬다. 미가입 회사 = 전과 같이 잠김(안내 창).
| 영상 엔진 · 차감 | 아니오 | `videoCfGate`(`video-cf-jobs.ts:85`) = AI 존 요금제 문 + 엔진 준비 · 지금 그대로 |
| 직접발송 · 타겟 발송 · 예약 · 결과 · 정산 | 아니오 | 0줄 변경 |

## 1. 지금 코드(소스에서 읽은 사실)

| # | 자리 | 지금 |
|---|---|---|
| 1 | 의뢰 꼴 `utils/video-cf.ts:41 CfBrief` · `:90 readCfBrief` | 브랜드 · 업종(`CF_INDUSTRIES:22` 다섯) · 제품(이름 · 쓰는 법) · 행사(무엇 · 혜택 · 기간) · 말할 것 · 분위기 · 장소 · 필수 = 브랜드 · 업종 · 제품 이름 · 말할 것 |
| 2 | 대본 · 컷 꼴 `:57 CfPlan` · `:126 readCfPlan` | 대본 줄 = 글 + 그 줄을 말하는 컷 번호(`script[].cut`) · 컷 = 시각 · 크기(`CF_SHOTS:34` 가까이 · 가슴 위 · 허리 위 · **전신 없음** `:146`) · 시점 · 동작 · 왼손 · 오른손 · 제품 자리(`CF_PRODUCT_SPOTS:36` 왼손 · 오른손 · 받침 · 없음 · **「입음」 없음** `:148`) · 말하는 줄(`speaks`) |
| 3 | 대본 짜기 `:452 planCf` | 글 AI 한 번(`CF_PLAN_SYSTEM:430` · 회사 목소리 CT `composeVoicePrompt` · 원천 video-cf-plan · 0크레딧)이 **컷 · 장소 · 옷 · 대사 전부**를 짬 · 첫 컷 = 「진행자가 제품을 들고」 고정 문장 |
| 4 | 대본 판정 `:334 checkCfScript` | 세 줄 · 56음절 · 줄의 컷 번호와 그 컷의 `speaks` 가 어긋나면 잠금 `SCRIPT_CUT`(`:343 ~ 344`) · 어려운 낱말 · 숫자 엇갈림 · 지어낸 혜택 · 숫자 · 효능 |
| 5 | 컷 판정 `:387 checkCfCuts` | 4 ~ 5컷 · 0 ~ 15초 이어짐 · **모든 컷 두 손 할 일 필수**(`:396`) · 사진 없으면 제품 자리 전부 「없음」(`:398`) · 든 손 할 일(`:399 ~ 400`) · 말하는 컷 수 = 줄 수 · 마지막 컷 말 없음 · 2초 이상 |
| 6 | 판정 묶음 `:414 cfFlagsOf` · `:417 judgeCfDraft` | 잠금 깃발 = 초안 단추 막힘 · 화면 /draft · Team 다리(`team-produce.ts:409`)가 같은 `judgeCfDraft` |
| 7 | 프롬프트 쓰기 `:606 writeCfPrompt` | 글 AI 가 `CfPromptParts:474`(style · productLook · productNoun · surface · outfit · narrative · 컷 동작 · static) → `checkCfPromptParts:522`(사진 있으면 productLook · productNoun · **surface 필수** `:535` · 컷 시각이 plan 과 다르면 버림 `:538`) → `buildCfPrompt:551`(대사 = 대본 글자 그대로 · 사진 있으면 `cfHandsRule:490` 손 · 받침 문장) → `cfLineCheck:594` |
| 8 | 고정 글 | `CF_VOICE:495` = 소리 「밝은 실내의 은은한 공간음」 고정 · `CF_FORBID:499` · `CF_PROMPT_SYSTEM:506` style · static = 창가 실내 자연광 |
| 9 | 엔진 호출 `video-cf-tools.ts:266 cfDraftBody` · `:270 cfFinalBody` · `:273 cfSubmitPath` | 초안 = `/{모델}` 본문 `draft: true` · 마무리 = `/{모델}/finalize-draft` `{request_id}` · 모델 = ENV `VIDEO_CF_ENGINE_MODEL`(`:57`) · 초안 본문 · 마무리 경로 = 미검증(`:10` 「I 실측 ①」) |
| 10 | 엔진 상태 `:303` · 일꾼 `video-cf-jobs.ts:362` | 도구는 `nsfw` 를 사유로 남김(`reason`) · 일꾼이 실패 하나(`CF_ENGINE_FAILED` · 공통 글)로 냄 |
| 11 | 일 흐름 `video-cf-jobs.ts:312 stepVideoJob` | 초안 = 프롬프트 쓰기 → 그림 올리기 → 본문 만들기(`:333`) · 마무리 = 부모 초안 요청 id 로 본문(`:337 ~ 339`) · **첫 제출 전에** 본문을 `submit_check.body` 로 저장(`:341`) · 결과 받으면 `videoUrl` · `expiresAt` 을 합침(`:364`) |
| 12 | 완성 접수 `:119 admitVideoJob` | 귀 확인 필수(`:138`) · 부모 = 저장된 초안 · 완성 있음 = 거절 · 기한 = 초안 저장 뒤 7일과 엔진 결과 만료 중 이른 쪽(`:147 ~ 148`) · 사진 = 초안 접수 때 일 폴더로 복사(`:153 ~ 159`) |
| 13 | 검사 `:409 runCfGates` | C-2 파일(`video-cf.ts:645 checkCfFile` = 길이 · **화면비만** · 해상도 안 봄) · C-4 컷 · C-3 말(`:721 judgeCfSpeech` = **두 받아쓰기 모두** 같은 낱말을 틀려야 탈락) · C-5 화면(`:758 CF_FRAME_SYSTEM` = 제품이 손에도 받침에도 없으면 「떠 있음」) · 초안 · 마무리 모두 받은 파일에 다시 · 탈락 = 실패 · 차감 0(`:309`) |
| 14 | 정규화 · 저장 `:431 finishCf` · `video-cf-tools.ts:168 cfNormalizeArgs` | 시안 = 엔진 크기 그대로 · 마무리 = 1080×1920 으로 늘리거나 줄임 · 표시 = 마지막 컷부터 · 저장 + 차감 = 한 트랜잭션(키 = 일 id) · 마무리 꼴 확인 = 정규화한 뒤 1080×1920(`:450`) |
| 15 | 쓸기 `:492 sweepVideoCf` | 시안 일 폴더 = 저장 8일 뒤 폴더째 지움(엔진 원본 `engine.mp4` 포함) · 마무리 = 안 지움 |
| 16 | 단가 `ai-credit-calc.ts:212 ~ 216` | 둘 다 0(엔진 꺼짐 표시) · 주석 산식 = 원가 × 1600 × 3 ÷ 500(시안 34 · 마무리 94) · 프론트 `credit.generated.ts:66 ~ 67` 같은 값 · 확인 창 대상 `credit.ts:196 ~ 197` |
| 17 | 주소 `routes/video-cf.ts` | `GET /quote`(준비 · 단가 · 칸 꼴 `cfFormOf:81`) · `POST /plan` · `/check`(Team 다리 `videoCfHandlers:25` 가 같은 함수) · `/draft`(제품 = `/api/image-studio/upload-product` tempId) · `/final` · `GET /jobs` · `/jobs/:id` · `/jobs/:id/file` |
| 18 | 상품 사진 받기 `routes/image-studio.ts:644 /ingest-product {url}` · `:671 /upload-product` | 자사몰 상품 그림 주소 → 가드 받기 → tempId · 이미지 스튜디오 `StudioMake.tsx:139 · 144` 가 둘 다 씀 |
| 19 | 브랜드 정보 CT `utils/dm/dm-brand-frame.ts:51 brandFrameOf` | 읽기 = `brand_name`(:16) · `company_name`(:19 상호) 등 + 빠진 꼭 칸 · 저장은 따로(`:68` 뒤) |
| 20 | 화면 `pages/ShortsCfPage.tsx` | 주소 `/image-studio/shorts-cf`(`App.tsx:663`) · 이미지 스튜디오 탭(`zone-tabs.ts:19 IMAGE_STUDIO_TABS`) · 칸 전부 직접 · 결과 = 내려받기(`:382`) · SNS 게시(`:383`) · 크기 이름표 `:34` · 제품 자리 이름표 `:36` · 완성 확인 창 글 고정(`:525 ~ 527` 「시안과 같은 대본 · 컷으로 1080p 영상을 만들어요. 몇 분 걸리고」) |
| 21 | 허브 판 `constants/ai-operator-modules.ts:115 HUB_CARD_ROWS` · `:143 zoneModuleIdForPath` | 제작 도구 = `make` · `image-studio` · `sns` · 주소 → 메뉴 = **카드 경로 접두어 먼저**(`:144`) → 그다음 `ZONE_CHILD_PATHS`(`:146`) · 시험 `zone-surface-invariants.test.ts:92` |
| 22 | 안내 목록 `backend content/feature-catalog.ts:600` | `shorts-cf` 입구 = 「"이미지 스튜디오" → "숏츠 CF" 탭」(`:616`) |
| 23 | 소재 사용량 `utils/assets.ts` | 영상 grep 0 → 영상 파일은 소재 용량에 안 들어감 |

## 2. 엔진 · 원가(Harold 물음의 답 · 축 D)

### 2-1 잰 값(1208 · 같은 조건 · 15초 · 세로 9:16 · 소리 켬 · 참고 그림 둘 · 생성 0 = 견적만)

플랫폼 크레딧(Higgsfield 견적 도구 출력 그대로).

| 엔진 · 단계 | 480p | 720p | 1080p |
|---|---|---|---|
| 시드댄스 초안(draft) | 45 | — | — |
| 시드댄스 초안 → 같은 영상 마무리(draft_job_id) | — | — | **240**(새로 만들기와 같은 값 · 초안 값이 빠지지 않음) |
| 해피완 새로 만들기 | 22.5 | 41.25 | 78.75 |
| 해피완 초안 → 같은 영상 고쳐 올리기(video_edit) | — | — | 168 |

| 흐름(시안 한 번 → 완성) | 합 | 시드댄스 대비 |
|---|---|---|
| 시드댄스 초안 → 마무리 | 45 + 240 = **285** | 100% |
| 해피완 480p 초안 → 1080p 새로 만들기 | 22.5 + 78.75 = 101.25 | 36% · 설계에서 뺌(§2-3) |
| 해피완 480p 초안 → 720p 새로 만들기 | 22.5 + 41.25 = 63.75 | 22% · 설계에서 뺌(§2-3) |
| **해피완 1080p 한 번(초안 = 같은 영상 표시본 · 완성 = 엔진 호출 0)** | **78.75** | **28%** |
| 해피완 480p 초안 → video_edit 1080p | 22.5 + 168 = 190.5 | 67% |

Harold 님 말씀대로 플랫폼 견적에서는 해피완이 1080p 로 다시 만들어도 시드댄스의 약 3분의 1 이다. 추천 꼴(1080p 한 번)도 28% 다. 초안을 N 번 만들고 완성하면 해피완 78.75N · 시드댄스 45N + 240 이라 7번까지는 해피완이 싸다. 완성 없이 버려진 초안 하나만 보면 해피완 78.75 · 시드댄스 45 라 해피완이 비싸다.

원가 상한(판매가의 27% · 1크레딧 500원)과 맞추면 이렇다. 해피완 초안 78.75 ≤ 6,750원이 되려면 플랫폼 크레딧 하나가 약 85.7원 이하여야 한다. 시드댄스 마무리 240 ≤ 20,250원이 되려면 약 84.4원 이하다. 두 엔진이 같은 문턱에 걸린다. 원화 값은 U-2 로 확인한다.

### 2-2 아직 모르는 것(미검증 · 확인 방법)

| # | 모르는 것 | 확인 방법 |
|---|---|---|
| U-1 | 운영 코드가 부르는 공식 API(`https://api.higgsfield.ai`)에 해피완 모델이 있는지 · 모델 경로 · 본문 칸 이름(해상도 · 소리 · 참고 그림) | Harold 님이 Higgsfield 콘솔 모델 문서에서 확인(I 실측 ②) |
| U-2 | 공식 API 단가(달러) · 플랫폼 크레딧 한 개의 원화 값 | 같은 콘솔 요금 화면 · 위 비율은 플랫폼 견적 기준이라 API 값으로 다시 맞춘다 |
| U-3 | 해피완 1080p 한 번 만들기의 화질 · 말 정확도 · 생성 시간이 다섯 업종에서 시드댄스와 같은 수준인지(지금 비교 = 비키니 480p 한 편) | 실측 ③(§9) |
| U-4 | (2R 뒤 뺌) 화면 판정이 입은 옷을 잡는지 = 입은 상품 일에만 판정 글 한 줄을 늘 붙여 닫음(§3-4) · 다른 일의 판정 글은 그대로라 실측 없이 정함 | — |

### 2-3 「완성 때 새로 만들기」를 뺀 이유(Codex 1R #3 · #4 · #5 · 소스 확인)

해피완에는 초안 → 마무리(draft · finalize) 칸도 seed 칸도 없다(1208 모델 정보 = mode · duration · resolution · generate_audio 넷). 그래서 「480p 초안 → 1080p 다시 만들기」의 완성본은 **새 테이크**다. 지금 코드로는 세 가지가 깨진다.
1. 귀 확인이 이어지지 않는다. 귀 확인은 부모 초안에서만 받는다(`admitVideoJob:138`). 검사 C-3 은 두 받아쓰기가 **모두** 같은 낱말을 틀려야 탈락시킨다(`judgeCfSpeech:733 ~ 735`). 브랜드 발음이 달라진 새 테이크도 통과해 150 이 차감될 수 있다.
2. 해상도를 보장하지 못한다. C-2 는 화면비만 보고(`checkCfFile:648 ~ 649`) 정규화가 1080×1920 으로 늘린다(`cfNormalizeArgs:171 ~ 172`). 작게 돌아온 새 테이크도 「1080p」로 저장된다.
3. 참고 그림 주소 수명을 모른다. 초안 본문의 그림 주소(`:331 ~ 341`)를 7일 뒤 다시 쓸 수 있는지 아무도 모른다.

### 2-4 설계 = 엔진 갈래 CT 하나 · 갈래는 초안 일에 고정

| 꼴 | 초안 | 완성 |
|---|---|---|
| `finalize`(시드댄스 · 지금) | `{…, draft: true}` 480p · 지금 그대로 | `/{모델}/finalize-draft {request_id}` = 같은 영상 · 지금 그대로 |
| `once`(해피완 · 추천) | 엔진에 **1080p 로 한 번** 제출 · 받은 원본 해상도가 1080×1920 이상인지 C-2 에서 봄(정규화 전) · 검사 전부 이 원본에 · 고객에게 주는 시안 = 같은 원본을 **480×854 로 줄이고 표시** | 엔진 호출 0 · 파일 복사 0 · 일꾼 = queued → (부모 검사 결과를 그대로 받아) finishing → 부모 폴더의 `engine.mp4` 를 **읽기만** 해서 → `finishCf` 로 1080×1920 정규화(표시 시작 = 부모 C-4 마지막 시각) → 저장 + 150 차감(한 트랜잭션 그대로) |

- 같은 테이크라 귀 확인 · 기계 검사가 완성본에 그대로 맞는다(§2-3 ① 닫힘). 원본 해상도를 정규화 전에 본다(② 닫힘). 완성에 참고 그림 · 엔진 결과 주소를 쓰지 않는다(③ 닫힘).
- 갈래 소유 = `video-cf-jobs.ts:draftEngineOf(draft)` 한 함수(1R #4 · 2R #1). 초안을 제출할 때(`:341` 같은 쓰기) `submit_check.engine = { model, mode }` 를 남긴다. 완성 접수 · 일꾼 · 일 보기는 모두 이 함수로 부모 갈래를 읽는다. 완성 일도 queued 걸음에서 부모 값을 자기 `submit_check.engine` 에 옮겨 적고, 다시 보내기는 이 값을 쓴다(제출 경로 = `cfSubmitPath(model, stage)` · ENV 를 그 사이에 바꿔도 같은 모델). 값이 없는 초안(이 배포 전에 제출된 초안) = `{ 지금 ENV 모델, finalize }` = 지금 동작 그대로. 영상 엔진은 지금까지 한 번도 켜지지 않았다(원장 C179-H1). 그래서 이런 초안은 0건이어야 한다. 배포 전 SQL 로 확인한다(§9 사전 확인).
- 완성 기한 소유 = `video-cf-jobs.ts:draftDeadlineOf(draft)` 한 함수(2R #3). `finalize` = 지금 그대로(저장 뒤 7일과 엔진 결과 만료 중 이른 쪽). `once` = 저장 뒤 7일만(원본이 우리 폴더에 있음). 접수(`admitVideoJob`)와 일 보기(`videoJobView.draftExpiresAt`)가 같은 함수를 부른다. 엔진 만료 글이 날짜로 안 읽히면 두 자리 모두 그 값을 보지 않는다(지금 접수 `:147` 꼴 · 지금 일 보기 `:226` 은 그 값에서 던짐 → 한 함수로 같아짐).
- once 완성 원본(2R #2 · 3R #1 · 4R #1 · #2): **사본 없음.** 완성 일은 부모 폴더의 `engine.mp4` 를 읽기만 한다(`finishCf` 의 입력 경로만 다름 · 출력 = 지금처럼 자기 폴더에 시도마다 다른 이름 · holder 잠금 트랜잭션 · 진 시도는 자기 파일만 지움 = 지금 임대 안전 그대로). 읽기는 여러 일꾼이 겹쳐도 서로를 깨지 않는다. 원본 경로 소유 = `video-cf-jobs.ts:engineFileOf(job, engine)` 한 함수(once 완성 = 부모 폴더 · 그 밖 = 자기 폴더).
- 부모 원본을 지우는 자리 = `sweepVideoCf` 하나뿐이다. 쓸기 조건에 「그 시안의 갈래가 `once`(시안 `submit_check.engine.mode` · 값 없음 = `finalize` = `draftEngineOf` 와 같은 읽기)이고 그 시안을 부모로 둔 완성 일이 살아 있음(`VIDEO_LIVE_STATES`)이면 건너뜀」을 넣는다(5R #1 · 부모 원본을 읽는 자식만). `finalize` 시안 = 지금 8일 규칙 그대로. 소유 = `video-cf-jobs.ts:sweepVideoCf`. 완성 일이 끝나면(saved · failed) 다음 쓸기에서 지금 규칙(저장 뒤 8일)대로 지운다. 접수 기한(7일) < 쓸기(8일)라 「쓸기가 고른 뒤 접수」 순서는 생기지 않는다.
- 일꾼 once 완성 queued · finishing 걸음에서 부모 원본이 없으면(정상 흐름에서는 없음) `VIDEO_DRAFT_EXPIRED` 로 끝 · 차감 0 · 다시 시도 0. 접수는 파일을 만지지 않는다.
- 직접 쓰기 화면 · Team 다리도 같은 엔진을 쓴다. `once` 에서도 「완성 = 그 시안과 같은 영상의 1080p · 저장 뒤 차감」이라는 뜻은 지금과 같다. 달라지는 것은 「몇 분 걸림 → 바로」뿐이다. 그래서 완성 안내 글 소유 = `video-cf-jobs.ts:cfFinalNote(engine)` 한 함수(`finalize` = 지금 글 그대로 · `once` = 「이 시안과 같은 영상을 1080p 로 저장해요. 바로 끝나요.」). 화면 응답 `videoJobView` 와 Team 결과 `videoAnswerOf`(시안 결과) 둘 다 `finalNote` 로 싣는다. `ShortsCfPage:525 ~ 527` 고정 글을 이 값으로 바꾼다.
- 갈래 = ENV 모델 값으로 정한다. 꼴 표 `video-cf-tools.ts:CF_ENGINE_PROFILES`(모델 경로 → 꼴 · 초안 본문). 표에 없는 모델 = `finalize` · 지금 본문(`cfDraftBody`) = 지금 동작 그대로. 시드댄스 공식 모델 경로도 아직 미검증이라(§1 #9) 표에 없어도 지금처럼 돈다. 해피완 줄은 U-1(공식 API 경로 · 본문 칸 이름) 확인 뒤 한 줄로 넣는다. 확인 전에는 넣지 않는다(지어낸 칸 이름으로 제출 0). 그 전까지 `once` 길은 시험에서 가짜 꼴로만 돈다.

**추천 = `once`(해피완 1080p 한 번).** 이유 = 같은 테이크라 고객이 귀로 들은 그 영상이 완성본이고, 원가는 시드댄스 흐름의 28% 다. 켜는 조건 = U-1(공식 API 에 있음) · 실측 ③(화질 · 말 · 시간) 통과. 안 되면 시드댄스 `finalize` 그대로.

### 2-5 검열 막힘 안내

도구는 이미 `nsfw` 를 사유로 남긴다(§1 #10). 일꾼이 그 사유를 자기 코드로 낸다. 소유 = `video-cf-jobs.ts:stepVideoJob`(`:362` 실패 갈래) · 글 = `VIDEO_MSG` 한 곳.
- 코드 `CF_ENGINE_BLOCKED` · 글 「영상 엔진이 이 장면을 내보내지 않았어요. 크레딧은 빠지지 않았어요. 노출이 적은 옷이나 다른 예시로 다시 만들어 주세요.」
- 차감 = 지금처럼 0(`:309`).

## 3. 「쉽게 만들기」 = 예시가 레시피 · 마법사는 빈칸만(축 B)

### 3-1 왜 지금 숏츠 CF 화면이 어려운가(소스 사실)

지금은 사용자가 브랜드 · 업종 · 말할 것을 적고, AI 가 컷 · 장소 · 옷 · 대사를 **전부** 새로 짠다(§1 #3). 사용자는 결과가 어떤 모양일지 모르고, 검증된 모양(다섯 예시)이 다음 생성에 이어지지 않는다. 장소 · 소리 · 화면 문장은 한 벌로 고정돼 있어(§1 #8) 업종마다 맞춰 쓴 예시 문장을 쓰지 못한다.

### 3-2 레시피 CT(새 파일 `utils/video-cf-recipes.ts`)

예시 한 편 = 레시피 하나. 사용자가 귀로 확인한 그 영상을 만든 값 전부를 고정한다.

| 칸 | 담는 것 | 원천 |
|---|---|---|
| `id` · `industry` · 이름표(브랜드 · 제목 · 상품) | 예시 카드 글 | 목업 `EX` |
| `sample` | 예시 영상 파일 이름 · sha256 · 그 영상이 말하는 세 줄 | 목업 영상 다섯 |
| `needsPhoto` | 상품 사진 필수 여부(입는 상품 = 필수) | §3-4 |
| `frame.cuts` | 컷마다 시각 · 크기 · 시점 · 말하는 줄(`speaks`) · 사진 있을 때 제품 자리 | 예시 프롬프트 `Dynamic Description` |
| `frame.outfit` · `frame.place` · `frame.concept` | 옷(한국어) · 장소(한국어) · 한 줄 콘셉트 | 같은 파일 |
| `pins.style` · `pins.static` · `pins.ambience` | 실측 통과한 영어 화면 문장 · 장소 문장 · 소리 공간(「밝은 실내」 등) | 같은 파일 |

원천 파일(1208 생성 · 귀 확인 통과): 결온 `kyeolon-1206/v3/video.txt` · 써마지 `thermage-1206/video.txt` · 소요웨어 · 오후담 · 하루곁 `examples-1208/{fashion-soyo,food-ohudam,commerce-haru}.txt`(공유 노트 폴더 · 구현 때 레시피 칸으로 옮기고 sha 대조).

### 3-3 프롬프트에 넣는 길(누가 무엇을 쓰나 · Codex 1R #1 · 2R #4)

1R 뒤 설계는 AI 가 컷 전부를 짠 뒤 코드가 틀을 덮어썼다. 그래서 AI 가 쓴 동작이 덮어쓴 틀과 어긋나는 길이 남았다(2R #4 · 같은 부류 둘째). 이유 = 레시피를 **출력 뒤 고침**으로 썼기 때문이다. 구조를 바꾼다. 레시피 = AI 에게 주는 **입력 계약**이다. AI 는 틀 칸을 아예 내지 않고, 빈칸 글만 낸다. 덮어쓰기 장치는 없다.

```
마법사 답(상품 · 할 말 · 혜택 · 기간) + 아는 정보(브랜드 = brandFrameOf) + 레시피
  → planCf(brief, { hasProduct, recipe })
       AI 에게 주는 것 = 자료 + 확정된 컷 틀(컷마다 시각 · 크기 · 시점 · 제품 자리(사진 없으면 none) · 말하는 줄 번호) + 옷 · 장소
       AI 가 내는 것(꼴 CF_PLAN_RECIPE_SYSTEM) = {"script": [줄 세 개], "cuts": [{"action", "left", "right"}] 컷 수 그대로}
       코드가 조립 = 컷 i = 레시피 틀 i + AI 동작 i · script[k] = {AI 줄 k, 레시피에서 speaks = k + 1 인 컷 번호} · 콘셉트 · 옷 · 장소 = 레시피
       AI 답의 줄 수 ≠ 3 · 컷 수 ≠ 레시피 컷 수 = CF_PLAN_FAILED(「다시 눌러 주세요」 · 0크레딧 · 지금 꼴 밖과 같은 갈래)
       → readCfPlan → cfFlagsOf(지금 판정 그대로)
  → writeCfPrompt({ plan, industry, productImage, recipe })
       AI 가 쓰는 것 = 지금과 같음(productLook · productNoun · surface · outfit · narrative · 컷 동작 영어)
       style · static · 소리 공간 = 레시피 pins(AI 몫에서 받지 않음 · AI 에게 그 칸을 묻지도 않음)
       → checkCfPromptParts → buildCfPrompt → cfLineCheck(지금 그대로)
```

- 소유 = 대본 틀은 `video-cf.ts:planCf` 한 곳 · 화면 문장은 `video-cf.ts:writeCfPrompt` 한 곳. 레시피가 없으면(직접 쓰기 화면 · Team 다리) 지금 동작 · 지금 시스템 글 그대로.
- 레시피 시스템 글의 손 · 제품 규칙 = 그 컷의 제품 자리를 따른다(left · right = 그 손에 제품 · counter = 받침 위에 서 있음 · worn = 진행자가 입고 있음 · 손에 들지 않음 · none = 제품이 보이지 않음). 지금 시스템 글의 「첫 컷 = 제품을 들고」는 레시피 글에 넣지 않는다. 대사 규칙 · 효능 규칙은 지금 글과 같은 상수를 함께 쓴다(글 두 벌 0).
- 영어 outfit · narrative 원천 = AI(지금 그대로). AI 에게 주는 한국어 옷 · 장소가 레시피 값이라 결과가 예시 쪽으로 묶인다.
- 소리 공간: `CF_VOICE` 를 `cfVoice(ambience)` 로 바꾸고 기본값 = 지금 글(「밝은 실내의 은은한 공간음」). 지금 시험(`video-cf-1207.test.ts:190`)은 기본값으로 그대로 통과.
- 대사 편집(§3-6)은 줄 글만 고친다. 컷 번호는 레시피가 정하므로 사용자가 만질 칸이 없다.

### 3-4 레시피가 요구하는 꼴 둘(소요웨어 = 입는 상품 · Codex 1R #2)

소요웨어 예시는 지금 꼴로 만들 수 없다(니트를 **입고** 있고 전신이 나옴 · §1 #2). 그래서 둘을 더한다. 입은 상품이 걸리는 판정은 1R 에서 넷(받침 · 손 문장 · 화면 판정 · 두 손), 2R 에서 하나(섞임)가 나왔다. 같은 부류라 판정 자리마다 덧대지 않고, **제품 모양 판정 함수 하나** `video-cf.ts:cfProductMode(plan)` 를 둔다. 「입음」은 컷마다 바뀌는 자리가 아니라 **영상 전체의 성질**이다(옷은 컷 사이에 벗지 않음). 그래서 값 = `worn`(모든 컷이 입음) · `held`(입음 컷 없고 손 · 받침 컷 하나 이상) · `none`(전부 none) · `mixed`(입음 컷과 입음 아닌 컷(손 · 받침 · none)이 함께 · 3R #2). 아래 자리는 모두 이 값만 읽는다. `worn` 이면 모든 컷 지시와 마지막 문장 「in every cut」이 같은 말을 한다.

| 자리 | 바꿈 | 소유 |
|---|---|---|
| 크기 `full` | 「전신」 · `FULL SHOT` | `video-cf.ts:CF_SHOTS` |
| 제품 자리 `worn` | 「입음」 · 사진 없으면 지금 `:398` 대로 잠금(레시피 `needsPhoto` 라 마법사가 사진 없이 못 넘어감) | `video-cf.ts:CF_PRODUCT_SPOTS` |
| 섞임 잠금(2R #5 · 3R #2) | `mixed` = 잠금 `CUT_PRODUCT_MIX` 「입은 상품은 모든 컷에서 입고 있어야 해요. 다른 제품 자리와 섞을 수 없어요.」 · 직접 쓰기 · Team 다리 · 마법사 모두 같은 `cfFlagsOf` → `judgeCfDraft` 를 지나므로 한 곳에서 막힘 | `video-cf.ts:checkCfCuts` |
| 두 손 할 일 `:396` | 바꾸지 않음(입은 컷도 두 손 할 일을 적음 · 예: 소매 끝을 잡음 · 허리에 손) | — |
| 받침 필수 `:535` | 사진 있고 `worn` 이 아닐 때 필수(= 지금 그대로) · `worn` 이면 빈 값 허용 | `video-cf.ts:checkCfPromptParts` |
| 손 · 제품 문장 `cfHandsRule` | 사진 있고 `worn` 이 아닐 때(= 지금 그대로) · `worn` = 「She wears the {noun} from the product photo in every cut, exactly as in the photo; it is never held and never taken off.」 한 문장 | `video-cf.ts:buildCfPrompt` |
| 화면 판정 C-5 `product_floating` | `worn` 일 = 판정 글에 「제품이 진행자가 입은 옷이면 떠 있음이 아니다」 한 줄을 늘 붙임 · 다른 일 = 지금 글 그대로(그래서 실측 ④ 는 뺌) | `video-cf-tools.ts:judgeFramesAI`(값은 `runCfGates` 가 `cfProductMode` 로 넘김) |

- `mixed` 는 잠금이라 프롬프트까지 가지 않는다. 그래서 받침 · 문장 · 판정 자리는 `worn` 과 그 밖 둘만 가른다.
- 소요웨어 레시피 = 다섯 컷 모두 `worn`(얼굴 가까이 컷도 니트를 입고 있음).
- 엔진이 컷 지시를 따랐는지(입음 · 손에 듦 · 받침 위)는 판정하지 않는다(3R #2 권고 안 받음). 근거 = 지금 `held` 일도 「손에 들었는지 · 받침에 섰는지」를 판정하지 않는다. C-5 는 떠 있음 · 얼굴 · 글자 같은 망가짐만 본다(`video-cf.ts:758 ~ 760`). 지시를 따랐는지는 고객이 50크레딧 시안을 보고 완성(150) 여부를 정하는 자리가 맡는다. 그 대신 실측 ③ 합격 조건에 「소요웨어 모든 컷에서 니트를 입고 있음」을 넣는다(§9).
- 직접 쓰기 화면 이름표 `ShortsCfPage.tsx:34 · :36` 에 둘 추가 · Team 다리는 `cfFormOf` 로 같은 표를 받음(§7).

### 3-5 마법사 질문표(묻는 것 = 모르는 것만)

| 칸 | 묻나 | 어디서 오나 |
|---|---|---|
| 업종 · 장소 · 옷 · 컷 · 말투 | 묻지 않음 | 고른 예시(레시피) |
| 브랜드 이름 | 묻지 않음(채워서 보여 줌 · 고칠 수 있음) | `brandFrameOf` 의 `brand_name` → 없으면 `company_name` · 둘 다 없으면 빈칸(그때만 묻기) · 「모델이 소리 내어 읽는 이름이에요」 |
| 상품 사진 | 물음 · 레시피 `needsPhoto` = 필수(의류) · 그 밖 = 선택 | 자사몰 상품 고르기(`MallProductPickerModal` → `/ingest-product`) 또는 올리기(`/upload-product`) · 선택인데 없으면 제품 없는 CF(제품 자리 전부 none) |
| 상품 이름 | 물음 | 자사몰에서 고르면 상품 이름이 채워짐 |
| 꼭 할 말 한 줄 | 물음(필수 · D-3) | 자리 글 = 그 예시의 할 말 |
| 혜택 · 기간 | 물음(있으면) | 적은 그대로만 대사에 들어감(지금 `CF_PLAN_SYSTEM` 규칙 · 없는 혜택을 만들지 않음) |

### 3-6 대본 확인(무료 · 돈 쓰기 전 한 번 · D-2)

「초안 만들기」를 누르면 먼저 `POST /plan`(0크레딧 · 몇 초)으로 세 줄을 보여 준다.
- 깃발 없음 = 세 줄 + 「이대로 초안 만들기 · 50 크레딧」 「다시 쓰기(무료)」.
- 잠금 깃발 = 그 줄 아래 지금 판정 글 그대로 · 줄 글을 직접 고치면 `POST /check` 로 다시 판정(지금 주소 재사용) · 숫자 엇갈림 = 지금 「숫자가 아니에요」 단추 재사용.
- 컷 잠금 깃발(`CUT_*` · 컷 동작 · 손 지시) = 마법사에는 컷을 고칠 칸이 없다 → 줄 고치기 대신 「다시 쓰기(무료)」만 보이고 안내 「컷 지시를 다시 써야 해요. 다시 쓰기를 눌러 주세요.」.
- 이유 = 잠금 깃발(§1 #4 · #5)은 누군가 풀어야 초안 단추가 열린다. 그 자리가 없으면 사용자가 막힌다.

## 4. 바뀌는 화면(목업 그대로 · 축 A)

### 4-1 허브 판

- 제작 도구 줄 = `['image-studio', 'sns', 'video-studio']`(Harold 1208 결정 순서). 새 카드 `video-studio` = 이름 「영상 스튜디오」 · 설명 「예시 고르고 빈칸만 → 15초 CF」 · 주소 `/video-studio`.
- 만들기(`make`) 카드 = 판에서만 빠짐(Harold 1208 「만들기 카드는 판에서 빠짐」) · 주소 `/quick-campaign` · 화면 그대로. 구현 첫 단계 = `SUB_MODULE_CARDS` · `HUB_CARD_ROWS` 소비처 grep → 영향표 보고 뒤 손댐(시험 `zone-surface-invariants.test.ts:92` 「카드 전부 한 줄」 조정 포함).

### 4-2 첫 화면 `/video-studio`(새 페이지 `VideoStudioPage.tsx`)

- 입구 카드 둘(C180 꼴 · `HubCards` 틀): 왼쪽 「예시 보고 CF 만들기」 = 세로 화면 셋 · 소리 끔 · 5초마다 한 칸씩 다음 예시(움직임 줄이기 설정이면 멈춤) · 「누르면 소리와 함께」 · 「5개 업종 · 5편」. 오른쪽 「내 영상」 = 고정 그림(최근 다섯 장 + 새 CF 칸 · 움직임 0) · 만든 영상 0 이면 빈 그림(C181 `MineEmpty`).
- 아래 한 줄 「그 밖에 · 대본 · 컷부터 직접 쓰기」 → `/image-studio/shorts-cf`(지금 화면).

### 4-3 예시 창(큰 창 `HubModal`)

목록 → 보기 → 만들기 → 대본 확인 → 진행 → 결과. 한 창 안에서 바뀜 · 뒤로 단추 · ESC = 맨 위 창만 · 닫으면 소리 끔.
1. 목록 = 업종 거름(전체 · 뷰티 · 피부과 · 의류 · 요식업 · 커머스 · 개수) · 카드 = 소리 끔 정지 그림 · 마우스 올리면 재생.
2. 보기 = 소리 켠 재생 · 「이 예시가 말하는 세 줄」(지금 말하는 줄이 켜짐) · 「내가 채울 칸」 · 「이 예시처럼 만들기」.
3. 만들기 = §3-5 칸 · 예시 영상은 소리 끔 · 「대본 세 줄 · 컷 다섯 · 장소 · 옷차림은 이 예시를 따라 AI가 써요. 혜택 · 기간은 적은 그대로만」.
4. 대본 확인 = §3-6.
5. 진행 = 단계 셋(대본 · 말하는 영상 만들기 · 소리 · 글자 확인) · 「이 창을 닫아도 계속 만들어요」 · 진행 상태 = `GET /jobs/:id` 지금 꼴.
6. 결과 = 소리 켠 재생 · 「모델이 말한 세 줄」 · 귀 확인 칸 「브랜드 이름까지 또렷하게 들렸어요」(체크해야 완성 열림 · 지금 `/final {heard}` 재사용) · 「완성하기 · 150 크레딧」 · 완성 안내 = 일 보기의 `finalNote`(§2-4) · 「다른 초안 다시 만들기 · 50 크레딧」 · 「초안은 7일 뒤 지워져요」(`CF_DRAFT_DAYS`).
7. 검열 막힘 = §2-5 글 그대로 · 「다른 예시 보기」 단추.

### 4-4 내 영상 창

`GET /api/video-cf/jobs` 목록 · 거름(전체 · 완성 · 초안) · 카드 = 재생 · 내려받기 · SNS 게시(지금 `ShortsCfPage` 와 같은 주소) · 초안 = 완성하기.

### 4-5 이미지 스튜디오 탭 · 숏츠 CF 화면

- `IMAGE_STUDIO_TABS` = 포스터 · 바이럴 작업지시서(숏츠 CF 빠짐).
- `ShortsCfPage` = 주소 그대로 · 위 탭 대신 「영상 스튜디오로」 뒤로 단추 · 완성 확인 창 글 = `finalNote`(§2-4).
- 메뉴 소속(Codex 1R #6): `zoneModuleIdForPath` 가 카드 접두어보다 **구체 경로 표를 먼저** 본다. 표에 `/image-studio/shorts-cf → video-studio` 를 넣는다. 지금 표의 네 줄(여정 · 플래너 · 빠른 캠페인 · AI 메모리 하위)이 먼저 봐도 같은 id 로 가는지 구현 첫 단계에서 대조하고 시험으로 묶는다. 소유 = `ai-operator-modules.ts:zoneModuleIdForPath`.
- 안내 목록 `feature-catalog.ts:616` 입구 글 = 「"영상 스튜디오" → "대본 · 컷부터 직접 쓰기"」 · 새 항목 `video-studio`(예시로 만들기).

### 4-6 예시 영상 파일

목업 `src/v/*.mp4` 다섯(480p · 소리 · 1.9 ~ 2.6MB · 합 11.0MB) → `packages/frontend/public/hub/video/`(C181 `public/hub/inapp/` 선례) · 레시피 `sample.sha256` 과 시험이 대조.

## 5. 목업과 다르게 한 것

| # | 목업 | 제품 | 이유 |
|---|---|---|---|
| 1 | 내 영상 카드 · 창 「142MB / 1GB」 용량 막대 | 뺌 | 영상은 소재 용량에 안 들어감(§1 #23) · 없는 한도를 그리지 않는다 |
| 2 | 「인앱 · 이메일 · SNS에 바로 써요」 | 「내려받기 · SNS 게시」 | 지금 있는 길 = 내려받기 · SNS(`ShortsCfPage:382 ~ 383`) · 인앱 · 이메일에 영상 붙이는 길 없음 |
| 3 | 상품 사진 = 올리기 하나 · 늘 선택 | 자사몰 고르기 + 올리기 · 의류 예시 = 필수 | 「다시 입력 금지」 · 입는 상품은 사진 없이 만들 수 없음(§3-4) |
| 4 | 브랜드 이름 칸 = 「한줄상회」 고정 값 | `brandFrameOf` 값 | 아는 정보는 묻지 않음 |
| 5 | 만들기 → 바로 진행 | 만들기 → 대본 확인(무료) → 진행 | §3-6 잠금 깃발을 풀 자리 · D-2 |
| 6 | 결과 「480p 들어보기용 · 완성하면 1080p로 다시 만들어요」 | 갈래 글(`finalize` = 지금 뜻 · `once` = 「이 시안과 같은 영상을 1080p 로 저장해요」) | §2-4 |
| 7 | 「목업 · 쓰던 계정 / 새 사용자」 띠 | 뺌 | 목업 전용 |

## 6. 부품 · 파일

| 파일 | 바뀌는 것 |
|---|---|
| backend `utils/video-cf-recipes.ts`(새) | 레시피 다섯 · `recipeOf(id)` |
| backend `utils/video-cf.ts` | `CF_SHOTS.full` · `CF_PRODUCT_SPOTS` `worn` · `cfProductMode` · `checkCfCuts` 섞임 잠금 · `planCf` 레시피 = 입력 계약(`CF_PLAN_RECIPE_SYSTEM` · 대사 · 효능 규칙 상수 공유) · `writeCfPrompt` 레시피 pins · `cfVoice(ambience)` · `checkCfPromptParts` 받침 조건 · `buildCfPrompt` worn 문장(§3-3 · §3-4) · `checkCfFile` 최소 해상도 인자 |
| backend `utils/video-cf-tools.ts` | 꼴 표 `CF_ENGINE_PROFILES` · `cfEngineProfile(model)` · `cfSubmitPath(model, stage)` · `engineSubmit` 이 모델을 인자로 받음 · `cfNormalizeArgs` once 시안 = 480×854 · `judgeFramesAI` worn 한 줄 |
| backend `utils/video-cf-jobs.ts` | `draftEngineOf` · `draftDeadlineOf` · `cfFinalNote` · 초안 · 완성 제출 때 `submit_check.engine` 저장 · once 완성 = 복사 0 · `engineFileOf` = 부모 원본 읽기 · 제출 · 검사 없이 부모 검사 결과로 `finishCf` · `sweepVideoCf` = once 시안 중 살아 있는 완성 자식이 있는 것만 건너뜀 · 접수는 파일을 만지지 않음 · nsfw = `CF_ENGINE_BLOCKED` · `videoJobView` · `videoAnswerOf` 의 `finalNote` · brief 에 `recipeId` |
| backend `routes/video-cf.ts` | `GET /quote` 에 레시피 목록(카드 글 · 영상 주소 · 칸 · needsPhoto) · `/plan` · `/draft` 가 `recipeId` 받음 |
| backend `utils/ai-credit-calc.ts:215 ~ 216` | 50 · 150 · 주석 = Harold 1208 결정 · 프론트 `credit.generated.ts` 같은 값(생성 스크립트) |
| backend `content/feature-catalog.ts` | 입구 글 · 새 항목 |
| frontend `pages/VideoStudioPage.tsx`(새) · `App.tsx` | 첫 화면 · 예시 창 · 내 영상 창 · 주소 `/video-studio`(`PlanGate video-studio` · §0-1 구현 때 바뀜) |
| frontend `constants/ai-operator-modules.ts` | 새 카드 · 제작 도구 줄 · 구체 경로 표 · `zoneModuleIdForPath` 순서 |
| frontend `components/zone/zone-tabs.ts` · `pages/ShortsCfPage.tsx` | 탭에서 숏츠 CF 뺌 · 크기 · 제품 자리 이름표 둘 · 뒤로 단추 · 완성 확인 글 |
| frontend `public/hub/video/*.mp4` | 예시 다섯 |

DDL 0(레시피 id = 기존 `ai_video_jobs.brief` JSON · 갈래 = 기존 `submit_check` JSON).

## 7. 영향표(바뀌는 함수 · 값의 소비처 · 1208 grep)

| 바뀌는 것 | 소비처 | 영향 |
|---|---|---|
| `CF_SHOTS` · `CF_PRODUCT_SPOTS` 값 추가 | `readCfPlan:146 · 148` · `buildCfPrompt:558` · `cfFormOf:83`(화면 `/quote` · Team 다리 견적) · `ShortsCfPage:34 · 36` | 값만 늘어남 · 옛 값 그대로 통과 · Team 쪽은 같은 표를 받음 |
| `cfProductMode` · `checkCfCuts` 섞임 잠금 | `cfFlagsOf` → `judgeCfDraft`(화면 `/draft` · Team `team-produce.ts:409`) · `/plan` · `/check` | worn 없는 plan = `mixed` 가 될 수 없음 → 지금 판정 그대로 |
| `planCf` 레시피 인자 | `routes/video-cf.ts:62` · Team 다리(`team-bridge.ts:188` → `videoCfHandlers.plan`) · 시험 `video-cf-1207.test.ts:231 · 238` | 인자 없음 = 지금 시스템 글 · 지금 동작 그대로(`CF_PLAN_SYSTEM` 글자 그대로 · 공유 상수로 나눠도 이어 붙인 글이 같음) |
| `writeCfPrompt` 레시피 인자 | `video-cf-jobs.ts:329` · 시험 `:244 · 247` · 뿌리 원장 `root-ledger.test.ts:798` | 인자 없음 = 지금 그대로 |
| `checkCfPromptParts` 받침 조건 | `writeCfPrompt` | worn 아닌 plan = 지금과 같은 판정 |
| `buildCfPrompt` worn 문장 · `CF_VOICE` → `cfVoice()` | `writeCfPrompt` · 시험 `:190` | worn 없음 = 지금 글 · 기본값 = 지금 글 |
| `cfDraftBody` · `cfSubmitPath(model, stage)` · 꼴 표 | `video-cf-jobs.ts:333 · 339` · `engineSubmit:283` | 표에 없는 모델 = `finalize` · 지금 본문 · 경로 글자 그대로 · 모델 = 그 일 `submit_check.engine.model`(없으면 ENV = 지금) |
| `checkCfFile` 최소 해상도 · `cfNormalizeArgs` 시안 크기 | `runCfGates:411` · `normalizeCfMp4:186` · `finishCf:442` | `finalize` 일 = 지금 그대로(갈래 인자 없으면 지금 동작) |
| `draftDeadlineOf` | `admitVideoJob:147 ~ 149` · `videoJobView:226` | `finalize` = 지금 식 그대로 |
| `admitVideoJob` 기한 = `draftDeadlineOf` | 화면 `/final` · Team 완성 | 파일 손대는 줄 0 추가 · `finalize` 부모 = 지금 식 그대로 |
| `stepVideoJob` 완성 갈래(once = 부모 원본 읽기) · `engineFileOf` · nsfw 코드 | 일꾼 | `finalize` 부모 = 지금 흐름 그대로(원본 = 자기 폴더) · nsfw = 코드 · 글만 다름 · 차감 0 그대로 |
| `sweepVideoCf` once 시안 + 살아 있는 완성 자식 = 건너뜀 | 일꾼 돌기(쓸기) | `finalize` 시안(값 없는 시안 포함) = 지금 8일 그대로 · 실패 일 쓸기 그대로 · once 완성은 엔진 기다림이 없어 queued → finishing → 끝 |
| `cfFinalNote` · `videoJobView` · `videoAnswerOf` · `ShortsCfPage` 확인 글 | 화면 · Team 결과 | `finalize` = 지금 글 · 응답에 칸 하나 늘어남 |
| `judgeFramesAI` worn 줄 | `runCfGates:425` | worn 없는 일 = 지금 판정 글 그대로 |
| 단가 0 → 50 · 150 | `isVideoCfReady:74`(ENV 도 있어야 준비) · `/quote` · 확인 창 · Team 다리 견적 | ENV 없는 동안 「준비 중」 그대로 |
| `judgeCfDraft` | 화면 `/draft:85` · `team-produce.ts:409` | 바뀌지 않음 |
| `HUB_CARD_ROWS` · `SUB_MODULE_CARDS` · `zoneModuleIdForPath` | `AiOperatorPage.tsx:88` · `AiLinePage.tsx:59` · 머리 타일 · 시험 `zone-surface-invariants.test.ts:92` | §4-1 · §4-5 구현 첫 단계 영향표 |
| `IMAGE_STUDIO_TABS` | `ImageStudioPage.tsx:523` · `ShortsCfPage.tsx:260` · `ViralOrderPage.tsx:243` | 탭 하나 빠짐 |

## 8. 시험(`utils/__tests__/c182-video-studio-1208.test.ts`)

1. 레시피 다섯 = 틀이 `readCfPlan` 통과 · 컷 0 ~ 15초 이어짐 · 마지막 컷 말 없음 2초 이상 · pins 영어 · 한글 0 · 숫자 0 · 예시 파일 sha256 = `public/hub/video` 파일.
2. `planCf(recipe)` = 가짜 AI 에게 간 글에 확정 컷 틀이 들어 있음 · 결과 plan 의 틀 · `script[].cut` · 콘셉트 · 옷 · 장소 = 레시피 값 · 동작 = AI 값 · 레시피 다섯 각각 정상 AI 답이면 `cfFlagsOf` 잠금 0(`checkCfScript` · `checkCfCuts` 둘 다) · 손 하나에 일 둘인 AI 답 = `CUT_TWO_JOBS` 잠금 · 사진 없음 = 제품 자리 전부 none · AI 컷 수가 다르면 `CF_PLAN_FAILED` · 레시피 없음 = 시스템 글이 지금 `CF_PLAN_SYSTEM` 글자 그대로.
3. `writeCfPrompt(recipe)` = 결과 프롬프트에 레시피 style · static 문장이 그대로 · `cfLineCheck` 통과 · 레시피 없으면 지금 결과와 같은 글.
4. `full` · `worn` = `readCfPlan` 통과 · `cfProductMode` 네 값 · worn 만 있는 plan = 받침 빈 값 통과 · worn 문장 들어감 · 손 · 받침 문장 없음 · worn + 손 섞임 · worn + none 섞임 = `CUT_PRODUCT_MIX` 잠금(`judgeCfDraft` 거절) · 손 제품 자리 plan · 사진 있고 전부 none 인 plan = 지금과 같은 판정 · 같은 글.
5. 엔진 꼴 = 표에 없는 모델 = `finalize` · 본문 · 경로가 지금과 같은 글자 · 가짜 `once` 꼴: 초안 원본 1079 폭 = C-2 탈락 · 시안 정규화 인자 = 480×854 · 완성 접수 = 파일 0 · 완성 = 자기 폴더에 원본 사본 0 · `finishCf` 입력 = 부모 원본(부모 원본 없음 = `VIDEO_DRAFT_EXPIRED` · credits 0) · 저장 8일 지난 once 시안이라도 살아 있는 완성 자식이 있으면 쓸기 0 · 자식이 끝나면 쓸기 · finalize 시안은 살아 있는 자식이 있어도 8일에 쓸기 · 완성 걸음 = 엔진 제출 0 · 표시 시작 = 부모 C-4 마지막 · 1080×1920 · 저장 + 차감 한 번 · 부모 갈래가 ENV 보다 우선(제출 경로 모델 = 부모 값) · 갈래 없는 초안 = `finalize` · `draftDeadlineOf` = once 는 엔진 만료를 안 봄 · 접수와 일 보기가 같은 값 · 엔진 만료 글이 날짜가 아니면 둘 다 던지지 않음.
6. `nsfw` → `CF_ENGINE_BLOCKED` · credits 0.
7. 단가 50 · 150 · 프론트 생성 값 같음.
8. 화면 = 제작 도구 줄 셋 · 이미지 스튜디오 탭에 숏츠 CF 0 · `/video-studio` · `/image-studio/shorts-cf` 가 `PlanGate video-studio` 뒤(§0-1 구현 때 바뀜) · `zoneModuleIdForPath('/image-studio/shorts-cf') = video-studio` · `/image-studio/viral = image-studio` · 지금 구체 경로 넷 = 지금 id · 화면 글에 모델 이름 0(시드댄스 · 해피완 · Higgsfield 등 grep).

## 9. 검증 시나리오(돈 · 실측 · 싼 것부터 · 첫 실패에서 멈춤)

| # | 무엇 | 누가 | 돈 |
|---|---|---|---|
| 배포 전 확인 | 갈래 값 없이 제출된 초안이 0건인지(§2-4 · 엔진이 켜진 적 없음 확인) = `SELECT count(*) FROM ai_video_jobs WHERE submit_check ? 'body' AND NOT (submit_check ? 'engine')` → 0 | Harold 서버 명령 한 줄 | 0 |
| I 실측 ② | 콘솔에서 해피완 공식 API 유무 · 경로 · 본문 칸 · 달러 단가 · 크레딧 원화 값(U-1 · U-2) | Harold | 0 |
| 실측 ③ | 해피완 1080p 한 번 · 오후담 프롬프트 1편 → 원본 해상도 · 받아쓰기 둘 · 컷 · 화면 판정 · 생성 시간 · Harold 귀 확인 → 통과하면 하루곁 · 소요웨어 두 편 더(소요웨어 = 모든 컷에서 니트를 입고 있어야 합격) | 이 세션(Harold 「해」 뒤) | 플랫폼 78.75 → 통과 뒤 + 157.5 |
| 배포 뒤 1건 | ENV 넣은 뒤 Harold 회사로 오후담 예시 초안 1편 → 검사 통과 · 50 차감 · 재생 · 소리 → 완성 → 150 차감 · 1080 × 1920 · 15초 | Harold 화면 · 이 세션이 서버 명령 한 줄씩 | 50 + 150 크레딧 |

엔진 결정(D-1)은 실측 ③ 결과로 Harold 님께 보고한 뒤 정한다. 외부 기법 접목 규칙(품질 · 비용 · 속도 · 기존 동작 전후 대조) 그대로.

## 10. Harold 결정 거리(추천 하나씩)

| # | 거리 | 추천 |
|---|---|---|
| D-1 | 엔진 = 시드댄스 `finalize` 그대로 / 해피완 `once`(1080p 한 번) | 해피완 `once` · 조건 = U-1 공식 API 에 있음 + 실측 ③ 통과 · 아니면 시드댄스 그대로 · 「완성 때 새로 만들기」는 §2-3 세 결함으로 뺌 |
| D-2 | 대본 확인 단계(무료 · 몇 초) | 둠(잠금 깃발을 풀 자리 · 50 크레딧 쓰기 전 세 줄 확인) |
| D-3 | 꼭 할 말 한 줄 필수 | 필수 유지(코드 0 · 자리 글 = 예시 할 말) |

## 11. 기록만(이 설계 밖에서 볼 것)

- 수영복 업체 전용 제안 페이지 = 보관 영상 · 프롬프트 사용(Harold 1208 결정 · 따로 착수).
- 어려운 낱말 목록 `CF_RISKY_WORDS:33` 에 1208 받아쓰기 엇갈린 낱말(울 · 소요웨어 · 꼬인) 넣을지 = Harold 귀 확인은 통과 · 받아쓰기만 엇갈림 · 넣으면 대사 표현이 바뀜.
- 업종 추가(수영복 · 속옷) = 레시피 하나 더 · 엔진 검열 실측 뒤.
- Codex 리뷰 도구 상태에 31시간째 「starting」 잡 하나(`review-mxcsu5jz-1fdtj6` · 이 세션 것 아님 · 손대지 않음).

## 12. 배포 기록(배포 원장 C182-H1 · C182-H2 원문 · 1209 닫힘)

#### C182-H1 · 한줄로 배포(영상 스튜디오 독립 메뉴 + 겹친 창 맨 위 판정 한 곳 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C182
- 단계: 한줄로 배포
- 선행: Codex 설계 6R approve(설계서 docs/2026-12-08-c182-video-studio-design.md) · Codex 구현 11R approve · 겹친 창 판정(공용 크레딧 확인 창 · 판정 셋 → 한 곳 · 세션 만료 경고 · 처리 덮개 · 공용 창 틀 ModalBase · DM 블록 지우기) Codex 8R approve(gpt-6.2-sol · high · 하위 0) · backend · frontend tsc 0 · 단위 전체(push 게이트) · 실 PG 1,288 통과(1209 00:05 뒤 · 스탬프) · 배포 전 확인 SQL(갈래 값 없이 제출된 초안 = submit_check 에 body 있고 engine 없는 줄) = 0(1209 Harold 서버 출력) · 커밋(Harold · 경로 지정) · push
- 의미 바꿈: 예(AI 허브 영상 스튜디오 카드 · /video-studio = 업종 예시 CF 다섯(누르면 소리) · 빈칸만 묻는 마법사 · 레시피 CT · 엔진 갈래 CT(꼴 표 빈 = 지금 엔진 그대로) · 이미지 스튜디오 탭에서 숏츠 CF 빠짐 · 맨 위 창 판정 = lib/dialog-keys 한 곳(화면 가운데 점 · 허브 창 · 여정 창 껍데기 · 관리자 창 껍데기 · 공용 크레딧 확인 창 · 세션 만료 경고가 같은 판정) · 공용 크레딧 확인 창 = 몸 끝 dialog · 열면 초점 · Tab 창 안 · 세션 만료 경고 = 열면 [세션 연장] 초점 · Tab 경고 안 · 단축 URL 창 ESC = 확인 창만 · 맨 위 = 화면 가운데 요소의 층(가장 가까운 고정 조상) · 처리 중 덮개 셋(이미지 스튜디오 · 숏츠 CF · 바이럴) = 초점 · Tab 덮개 안 · ESC 무동작 · 공용 창 틀 ModalBase 17곳 = 같은 키 처리(열면 초점 · 맨 위만 ESC · 블록 창 · 카탈로그 창 closeOnEsc 덧댐 지움) · 진단 닫기 확인 = 몸 끝 dialog · 인앱 입구 화면 ESC = 맨 위일 때만 · DM 블록 지우기 키 · 붙은 블록 창 ESC = 편집 화면이 맨 위 층일 때만 · 함께 실림 = 싱크에이전트 멈춤 · 정체 경보 사건당 한 통(비토엔진-1128 세션 · Codex 3R · system-monitor-worker.ts · 따로 커밋 cc1cb7c0) · DM 편집기 Team 대신 작업 막힘 안내 연결 여섯(1203 Team 세션 · 254bfb21 에 안 실린 것 · C182 커밋에 같이 · Harold 「여섯 같이 실어」))
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload(package.json 변경 0 = npm install 없음 · 영상 엔진 ENV 는 넣지 않음 = 영상 스튜디오 「준비 중」 그대로 · 엔진 켜기 = 실측 ③ 뒤 따로)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep draftEngineOf · 프론트 dist/hub/video mp4 5 · 화면(hanjul.ai 영상 스튜디오 카드 · 예시 재생 · 「준비 중」 · 이미지 스튜디오 탭에 숏츠 CF 없음 · 크레딧 확인 창 Tab) · 에러 로그 재시작 뒤 새 줄 · 배포 순간 멈춰 있는 싱크에이전트마다 경보 한 통(새 키 · 그 뒤 사건당 한 통) · 서버 HEAD → 비토엔진-1128 세션
- 결과: 1209 Harold = 커밋 cc1cb7c0(싱크 경보 · 경로 지정 2 파일) · d2354863(C182 · 경로 지정 60 파일 · 1203 Team 막힘 안내 연결 여섯 포함 · Harold 「여섯 같이 실어」 · 원장 · SCHEMA · 다른 세션 미커밋 제외) · push 50683bd7..d2354863(pre-push 통과) · 서버 pull Fast-forward 62 files(package.json 0) · 백엔드 build:safe 09:47 [verify-dist] 통과(.js 981 · 두 판 3924 일치 · app.js 70777 bytes) · 프론트 build:safe(lazy 청크 63 실존 · 비literal 동적 import 0) · loading=0 → pm2 restart targetup-backend --update-env(원장 restart-env · 새 env 이름 0 · id 4 ✓) · 확인 = HEAD d2354863 · dist video-cf-jobs.js draftEngineOf 7 · system-monitor-worker.js ONCE_PER_INCIDENT_MS 3 · dist/hub/video mp4 5 · online · ↺ 1 두 번 읽기 그대로 · 메모리 243.7mb · 에러 로그 재시작 뒤 = 부팅 때 늘 나오는 [demo-data] 안내 한 줄(00:05 · 06:11 같은 줄)뿐 · 화면 확인 = 남음(Harold)

#### C182-H2 · 한줄로 배포(영상 예시 카드 = 무슨 CF 가 큰 글씨 · 가상 브랜드 작게 + 제작 도구 줄 이미지 · 영상 · SNS · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C182
- 단계: 한줄로 배포
- 선행: C182-H1 · Codex 구현 2R approve(gpt-6.2-sol · high · 하위 0 · 1R 지적 = 320px 예시 카드 글 말줄임 → 예시 카드만 줄바꿈) · backend · frontend tsc 0 · 단위 전체 918 파일 15,232 통과(1209 10:13 · 1R 뒤 · 2R 수정 = CSS 한 줄 · className 하나 · 시험 줄 → c182 45 통과) · 실브라우저 폭 320 ~ 1920 훑기(입구 카드 세 칸 이름 겹침 0 · 예시 목록 카드 글 잘림 0) · 커밋 a1f05b29(Harold · 경로 지정 7 파일) · 소개 페이지 제작 도구 커밋 4ce23f7d(Harold 「넣어줘」 · 경로 지정 2 파일 · Codex 2R approve · 개발 서버 /intro 실화면 확인) · push
- 의미 바꿈: 예(예시 레시피 labels.title 지움 → kind(무슨 CF) · item(예시 상품) · 예시 목록 카드 큰 글씨 = kind · 작은 글씨 = 「가상 브랜드 {brand} · {item}」 · 업종 칩 「{업종} 예시」 · 목록 머리 「업종별 예시 CF」 · 보기 머리 「{업종} 예시 CF · {kind}」 · 보기 「가상 브랜드 {brand}로 만든 예시」 · 만들기 「이 예시처럼」 · 입구 카드 세 칸 이름 = kind(칸 안 두 줄) · AI 허브 제작 도구 줄 = 이미지 스튜디오 · 영상 스튜디오 · SNS 채널 · 공개 소개 페이지 /intro 제작 도구도 같은 셋 · 같은 순서(만들기 빠짐 · 12가지 그대로))
- 기대: OPS §2-2 = pull → 백엔드 build:safe(video-cf-recipes.ts = /api/video-cf/quote 가 labels 를 화면에 줌) → 프론트 build:safe → 적재 0 한 줄 재시작(원장 계산 도구가 내는 꼴 · package.json 변경 0 = npm install 없음)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep 「신상 세럼 소개」(utils/video-cf-recipes.js) · 화면(hanjul.ai AI 허브 제작 도구 줄 순서 · hanjul.ai/intro 제작 도구 · 영상 스튜디오 입구 카드 세 칸 이름 · 예시 목록 카드 「가상 브랜드」 · 보기 · 만들기 머리) · 에러 로그 재시작 뒤 새 줄
- 결과: 1209 Harold = 커밋 a1f05b29 · 4ce23f7d(경로 지정 7 + 2 파일) · push d2354863..4ce23f7d(pre-push 통과) · 서버 pull Fast-forward 9 files(package.json 0) · 백엔드 build:safe 11:43 [verify-dist] 통과(.js 981 · 두 판 3924 일치 · app.js 70777 bytes) · 프론트 build:safe(lazy 청크 63 실존 · 비literal 동적 import 0) · loading=0 → pm2 restart targetup-backend --update-env(원장 restart-env · id 4 ✓) · 확인 = HEAD 4ce23f7d · dist video-cf-recipes.js 「신상 세럼 소개」 1 · 프론트 assets 「업종별 예시 CF」 1 · 「예시 고르고 빈칸만 채우면 15초 CF」 1 · css mh-vc.ex 1 · online · ↺ 2 · unstable 0 · 에러 로그 재시작 뒤 = 부팅 때 늘 나오는 [demo-data] 안내 한 줄(12:02)뿐(12:00 ContinuousOperator 안부 기준선 통지 미발송 줄은 재시작 전 옛 프로세스 · 이 배포와 무관) · 화면 확인 = 남음(Harold)

- 닫힘 = 1209 Harold 「화면 확인했어 닫아줘」(H1 · H2 함께) · 원장에서 옮김 1209
