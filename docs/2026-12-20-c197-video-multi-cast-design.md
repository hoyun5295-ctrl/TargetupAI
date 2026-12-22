# C197 영상 여러 모델 × 여러 제품 짝 맞추기 설계서(출연 · 상품 판 · 사진 읽기 · 서버 짝 · 사람 수별 컷 틀)

- 작성 2026-12-20 · 범위 = 한줄로(TargetUp) 영상 스튜디오 · 숏츠 CF + Team 한줄로 한빛 영상(C195 와 같은 범위)
- 선행 = C182 영상 스튜디오(`docs/2026-12-08-c182-video-studio-design.md`) · C195 모델 고르기(`docs/2026-12-19-c195-video-model-select-design.md`) · C196 세라 숨김
- 진행 = 회의(COLLAB §1 · 1220 · 다섯 역할 · 교차 토론 1라운드 · 부사장 조율 보고서) → 이 설계서 → 설계 Codex 리뷰 닫힘 → Harold 승인 → 구현 → 구현 Codex 리뷰 닫힘 → 실측 다섯 → 예시 → 배포
- 실측 근거 = 1220 손 글 시안(480p · 일 4a69b3d1) · 같은 글 완성(1080p · 일 0727b808) · 파일 = 다운로드 `가족아우터_모델4_제품4_시안_1220.mp4` · `가족아우터_모델4_제품4_완성1080_1220.mp4`

## 0. 접수 원문 · 축 대조표

Harold 원문(1220): 「지금 모델이 많이 늘어났잖아? 근데 한줄로AI 에선 모델 예를들어 3~4명을 넣고 제품을 4개넣고 가족들이 입는 아우터 홍보를 하고싶으면 매칭을 어떻게 시킬건데? 프롬프트로? 이런것들을 좀 편리하게 할 수 있어야한다는거야 이해해? 모델 최대선택숫자와 제품 최대선택가능 숫자를 체계화하고 매칭에 대한 부분을 사람은 그냥 마우스로 고르기만 하면 되도록말야 그걸 알고보면 뒤에서 프롬프트로 최적화해서 제대로된 영상이 나오게 만들어야 제대로된 영상스튜디오 아냐?」

| # | 원문 조각 | 축 | 이 축이 없으면 닫히는가 |
|---|---|---|---|
| 1 | 「모델 최대선택숫자와 제품 최대선택가능 숫자를 체계화」 | A 한도 표 하나(서버 · 화면 · Team 이 같은 값) | 없으면 숫자가 화면마다 다름 = 안 닫힘 |
| 2 | 「매칭에 대한 부분을 사람은 그냥 마우스로 고르기만」 | B 출연 · 상품 판(클릭 짝) + C 사진 읽기 · 서버 짝 먼저 채움 | 없으면 글로 짝을 적어야 함 = 안 닫힘 |
| 3 | 「뒤에서 프롬프트로 최적화해서 제대로된 영상」 | D 사람 수별 컷 틀 · 대본 배분 + E 엔진 글 조립(짝 고정 줄) + F 검사(사람 수 · 얼굴 · 짝 바뀜) | 없으면 짝이 바뀐 영상이 나옴 = 안 닫힘 |
| 4 | 「3~4명 · 제품 4개 · 가족 아우터」 | G 가족 예시(영상 스튜디오 입구) | 없으면 영상 스튜디오에서 여러 명을 시작할 곳이 없음(예시 필수 · VideoStudioPage.tsx:324) = 안 닫힘 |
| 5 | 「한줄로AI 에선」(범위 = 한줄로 · Team) | H Team 한빛 = 같은 함수를 다리로 | 없으면 Team 은 한 명 · 사진 한 장 = 안 닫힘 |

회의에서 Harold 님이 정한 것(원문 그대로 · 이 설계의 전제 · 다시 묻지 않음):

| # | 질문 | Harold 원문 | 설계에 들어가는 꼴 |
|---|---|---|---|
| R1 | 요금 | 「같은 값으로」 | 시안 50 · 완성 150 그대로(CF_PRICE_KEY 안 건드림) |
| R2 | 미성년 | 「넣어, 안전장치 네 개 다 걸고」 | 1차부터 미성년 포함 · ① 피부과 × 미성년 0 ② 미성년 × 수영복 · 속옷 = 엔진 전 거절 ③ 미성년 영상 = 연애 · 신체 접촉 · 술 장면 0 ④ 할인 · 기간 · 구매 권유 대사 = 성인만 · 성인 없으면 그 줄 잠금 |
| R3 | 한도 | 「추천대로 입는 거 1벌 + 드는 거 1개로 가」 | 모델 1 ~ 4 · 제품 0 ~ 4 · 한 사람 = 입기 1 + 들기 1 · 짝 없는 제품 = 단체 컷에 함께 보여 줌 |
| R4 | 길이 | 「15초 고정」 | CF_SECONDS 15 그대로 |
| R5 | 모델 창 | 「바꿔」 | 얼굴 누름 = 넣기 · 빼기 · 주황 번호 1 ~ 4 = 단체 컷 서는 순서 · 상세 = 「크게 보기」 |
| R6 | 착용 사진 | 「추천대로 판정해」 | 사진마다 얼굴 판정 · 보이면 0크레딧 멈춤 · **한 명 영상에도** |
| R7 | 실측 | 「추천대로 네 편 재」 | 서버 조립 글로 480p 넷(4명 들기 포함 · 3명 가족 · 2명 부부 · 비슷한 제품 둘) · 첫 실패에서 멈춤 |
| R8 | 예시 화질 | 「보고 정하자」 | 마지막 컷 = 말 없음(C-3 그대로) · 가족 예시 = 실측 4명 통과 시안 · 480p 그대로(0) 또는 1080p 완성(240)은 Harold 님이 보고 정함 |
| R9 | 한 명 × 제품 둘 | 「승인」 | 실측 다섯째(45) · 통과하면 1차에 같이 엶 · 실패면 한도 표 「한 명 = 제품 1」 |
| R10 | 다시 만들기 되살리기 | 「둘 다 적용」 | 사진 · 짝 되살리기 = 한 명 · 여러 명 모두(함수 하나) |
| R11 | 여러 명 입구 | 「한 곳만 열어」 | 영상 스튜디오 여러 명 = 가족 예시 한 곳 · 한 사람 예시 카드는 흐리게 + 「한 사람 예시예요」 · 다른 업종 = 숏츠 CF 직접 쓰기 · Team |

빠진 축 0. 축 A ~ H 와 결정 R1 ~ R11 이 모두 아래 §3 에 자리가 있다(§3 각 절 머리에 축 · 결정 번호).

### 0-1 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0

| 길 | 바뀌는가 | 근거 |
|---|---|---|
| 발송 · 정산 · 결과 · 스팸 · 변수 치환 | 0 | 바뀌는 파일에 campaigns.ts · spam-filter.ts · messageUtils.ts · results.ts · billing.ts 없음(§4 영향표) |
| 영상 스튜디오 문 | 0 | `/video-studio` · `/image-studio/shorts-cf` = 요금제 문 그대로(videoCfGate) |
| 단가 | 0 | R1 |
| DB | 0 | DDL 0 · 출연은 이미 있는 `ai_video_jobs.brief jsonb` · `plan jsonb` 안 키(배포 원장 C179-DDL-3) |
| ENV | 0 | 새 ENV 이름 0 |

### 0-2 한 명 영상 = 승인된 세 자리 말고는 동작 · 엔진 글 그대로

한 명 영상(사람 1 · 제품 0 ~ 1 · `brief.cast` 없음)에서 바뀌는 것은 Harold 님이 승인한 셋뿐이다.

| 자리 | 승인 | 바뀌는 것 | 그대로인 것 |
|---|---|---|---|
| 모델 창 누름 | R5 | 얼굴 누름 = 넣기 · 빼기 · 상세 = 「크게 보기」 | 한 명을 고르는 클릭 수(카드 → 얼굴 → 다음 = 셋) · 고른 뒤 예시 목록 · 만들기 흐름 |
| 사진 얼굴 판정 | R6 · R2② | 사진을 올리면 그 자리에서 판정 · 얼굴 보임 = 그 사진을 쓸 수 없음 · 미성년 모델 × 수영복 · 속옷 사진 = 쓸 수 없음 · 시안 접수 때 다시 판정 | 사진 없는 한 명 영상 = 판정 0 · 엔진 글 · 시트 · 제품 문장 |
| 다시 만들기 | R10 | 그 일의 사진을 되살려 사진 칸에 다시 넣음 | 모델 · 글 칸 되살리기(지금 그대로) |

엔진에 가는 글(buildCfPrompt) · 대본 판정(checkCfScript · checkCfCuts) · 대본 시스템 글 · 프롬프트 시스템 글 · 화면 판정 시스템 글 · 검사 C-1 ~ C-5 = 한 명 영상에서 글자 하나 바뀌지 않는다. 기계 증거 = §5(고치기 전에 기록한 금 기준 지문 시험).

## 1. 회의 기록(COLLAB §1 · 1220)

- 리드 = 갈래 A(한도 · 짝 판 · 동선) 프론트엔드 · 갈래 B(대본 · 컷 · 엔진 글 · 검사 · Team 다리) 백엔드 · 그 밖 = 부사장(회의론자) · PM · 디자이너.
- 1차 의견 → Harold 님 질문 일곱(역할 이름으로 하나씩) → 교차 토론 1라운드 → 부사장 조율 보고서 → 주재자 근거 확인(파일 · 행 아홉 곳 · 한 곳 「1220 1인 컷이 모두 허리 위」는 4번 컷이 가슴 위라 「확인 안 됨」) → 주재자 0크레딧 측정 → Harold 님 질문 넷.
- 합의(다섯 역할 전부):
  1. 한 명 영상은 엔진 글이 지금과 같다(지문 시험).
  2. 여러 명 갈래는 사람 2명 이상 또는 제품 2개 이상일 때만.
  3. 사진은 올리는 순간 AI 가 한 번 읽는다(얼굴 · 종류 · 누구 옷 · 길이) · 그 한 번으로 R6 · R2② · 짝 채우기 · 비슷한 제품 경고가 함께 닫힌다(호출 수 늘지 않음).
  4. 판정 결과는 서버가 그 사진에 붙여 두고 접수 때 다시 읽는다(화면 값을 믿지 않음) · AI 가 답을 못 하면 그 사진은 쓰지 않는다.
  5. 짝 문장 · 컷 틀 · 누가 몇째 줄을 말하는지 = 서버 · AI 는 동작 · 장소 같은 빈칸만.
  6. 새 단계 0 · 만들기 오른쪽 칸 판 하나 · 사람마다 「입기」 「들기」 칸 둘 · 짝 바꾸기 = 클릭 둘.
  7. 돈 나가기 전 짝을 두 번 보여 줌(대본 확인 · 크레딧 확인 창) · 귀 확인 글에 「누가 무슨 말 · 짝」 한 줄.
  8. 여러 명일 때만 검사 셋 더함(사람 수 · 사람마다 자기 얼굴 · 짝 바뀜) · FEATURE-VIDEO-STUDIO.md:126 「입었는지 검사 안 함」을 여러 명일 때만 뒤집는다.
  9. 받쳐 입는 옷 = 무채색 한 문장 · 후기형 대사 금지.
  10. Team 한빛 = 사람 · 부르는 말 · 까닭만 제안 · 짝은 같은 사진 판정 · 같은 함수 · 사진 하나라도 빠지면 거절(Team office.ts:775~784 번호 밀림).
- 주재자 0크레딧 측정(1220 완성 1080p · 브라우저 근사): 끝 무음 0초(−40dB · 0.12초 무음 구간이 영상 전체에 없음 · 바깥 공간음) → 「말하는 단체 컷」안 탈락 → 마지막 컷 = 말 없음 · 장면 바뀜 넷(3.31 · 6.19 · 8.73 · 11.69초 · 같은 대문 허리 위 1인 컷 사이 0.49 · 0.43) → 「크기 번갈아 두기」 불필요.

## 2. 지금 코드(흐름 표 · 소스에서 읽은 이음매)

### 2-1 한줄로 엔진 · 일

| 단계 | 함수 · 자리 | 지금 꼴 | 여러 명에서 막히는 곳 |
|---|---|---|---|
| 의뢰 | `readCfBrief` video-cf.ts:102 | 모델 하나(`model` :135~140) · 제품 이름 하나 | 사람 · 짝 칸이 없음 |
| 대본 판정 | `checkCfScript` :360 | 줄 = 3 고정(:362) · 합 56음절(:364) · 줄 k = speaks k 컷(:370) | 4명 = 4줄 |
| 컷 판정 | `checkCfCuts` :413 | 컷 4 ~ 5(:416) · 마지막 컷 말 = 잠금(:432) · 2.0초 이상(:433) | 그대로 씀(4명 = 컷 5) |
| 대본 짜기 | `planCf` :531 · 시스템 글 `cfPlanSystem` :482 · `cfPlanRecipeSystem` :496 | 「진행자는 늘 ○ 한 사람이다」 · 세 줄 · 레시피 = 틀 + 빈칸(`assembleRecipePlan` :520) | 사람이 한 명으로 박힘 |
| 잠금 묶음 | `cfFlagsOf` :455 · `judgeCfDraft` :461 | PLAN_MODEL = 짠 모델 ≠ 의뢰 모델(:457) | 출연이 바뀌었는지 모름 |
| 엔진 글 쓰기 | `writeCfPrompt` :709 · `cfPromptSystem` :602 | 그림 AI 한 번(제품 사진 한 장 · :726) · 「the only person in every frame」(:603) | 사람 · 제품 하나 |
| 쓴 부분 판정 | `checkCfPromptParts` :621 · `PERSON_RE` :618 | 사람 둘 낱말 = 거절(:632) | 여러 명 글이 전부 거절됨 |
| 조립 | `buildCfPrompt` :652 | References 한 문장(:676~678) · 금지 줄 `CF_FORBID` 「no second person」(:592) | 짝 줄 없음 |
| 대본 대조 | `cfLineCheck` :697 | `^컷 (\d+): "…"$` | 말하는 사람이 붙은 줄을 못 읽음 |
| 접수 | `admitVideoJob` video-cf-jobs.ts:155 | 모델 시트 하나 해시(:188) · 사진 하나 → `product.ext`(:190~197) | 사진 여럿 · 시트 여럿 |
| 제출 | `stepVideoJob` :354 | 참조 = 시트 1 + 제품 1(:378~379) · `cfDraftBody` video-cf-tools.ts:260 `image_urls` 배열 | 배열이라 늘리기만 하면 됨 |
| 검사 | `runCfGates` :471 · `judgeFramesAI` video-cf-tools.ts:231 · `CF_FRAME_SYSTEM` video-cf.ts:865 | 시트 하나 · `people_2` · `hands_3` · `face_mismatch`(시트 하나) | 여러 명은 늘 탈락 |
| 쓸기 | `sweepVideoCf` :557 | 시안 = 기한 + 1일 · 실패 = 2일 뒤 일 폴더 지움 | 되살릴 사진의 수명 |
| 사진 받기 | `/api/image-studio/upload-product` routes/image-studio.ts:670 → `addStudioSource` utils/image-studio.ts:898 | 임시 원본(kind source) + 사이드카 JSON(`TempMeta` :837 · `writeTempMeta` :937 · `readTempMeta` :971) | 판정 결과를 둘 칸 없음 |
| 여러 사진 본보기 | `readProductTempIds` image-studio.ts:386 | 옛 칸 하나 · 새 칸 배열 · 상한 · 중복 · id 꼴 | 상한 3 · 칸 이름이 이미지 스튜디오 것 |
| 견적 form | `cfFormOf` video-cf.ts:91 | 업종 · 칸 길이 · 컷 꼴 · 모델 카드 | 한도 · 부르는 말 표 없음 |
| 라우트 | routes/video-cf.ts `/plan` :80 · `/check` :94 · `/draft` :102 | `hasProduct` 참거짓 · `productTempId` 하나 | 사진 여럿 · 판정 |
| 레시피 | video-cf-recipes.ts `CfRecipe` :14 | 컷 틀 고정 · 세 줄 예시(`sample.lines` 세 칸) | 여러 명 예시 없음 |
| 모델 표 | video-cf-models.ts `CfModel` :25 | 시트 문장 · 목소리 = 한 사람 글 통째 | 여러 명 글에 쓸 생김새 · 목소리 조각 없음 |

### 2-2 한줄로 화면

| 자리 | 지금 꼴 | 여러 명에서 막히는 곳 |
|---|---|---|
| 모델 창 VideoStudioPage.tsx:430~439 · `peekModel` :252 · `pickModel` :253 | 얼굴 → 상세 → 「이 모델로 만들기」 | 한 명만 |
| 만들기 오른쪽 칸 :503~524 | 진행자 한 줄(`mh-mrow`) + 사진 한 장(`mh-vphoto`) | 판이 없음 |
| 자사몰 고르기 :742 | `max={1}` · 단추 글 = 「슬라이드에 추가」(MallProductPickerModal.tsx:233 · DM 글자) | 여럿 · 단추 글 |
| 대본 확인 :552~611 | 「모델이 말할 세 줄」(:570) | 말하는 사람 · 짝이 안 보임 |
| 다시 만들기 `again` :282~291 | 모델 · 글 칸만 · 사진 없음 | R10 |
| 숏츠 CF ShortsCfPage.tsx 모델 격자 :391 · 사진 :143 · :410 · 보내기 :172 · 컷 제품 자리 `SPOTS` :27 | 한 명 · 사진 하나 | 판 · 사진 여럿 |
| 화면 꼴 lib/video-cf.ts `CfBrief` :9 · `CfPlan` :16 · `CfRecipe.sample.lines` 세 칸 :29 | 한 명 | 출연 · 네 줄 예시 |

### 2-3 Team 한줄로

| 자리 | 지금 꼴 | 막히는 곳 |
|---|---|---|
| server/src/ct/video.ts `VIDEO_SHAPES.cf_brief` :37 | `model` 하나 | 출연 |
| `normalizeVideo` cf_revise :318 · :323 · :331 | 대본 세 줄 · 컷 4 ~ 5 · speaks ≤ 3 고정 | 4명 = 4줄 |
| `videoPrepare` :442~443 | 사진 → `keys[0]` 하나 | 여럿 |
| `assertVideoPrepared` :466 | 사진 ≤ 1 | 여럿 |
| office.ts `PHOTOS_MAX.video` :730 | 1 | 4 |
| office.ts :775~784 | 못 올린 사진 = 건너뜀(번호 밀림) | 출연이면 짝 어긋남 |
| `cfFormOf` :109 | 아는 칸만 읽음 | 한도 · 부르는 말 표 |
| web VideoPanel.tsx `SHOT_LABEL` :47(full 없음) · `SPOT_LABEL` :49(worn 없음) · 사진 한 장 :87 · :115 · :193 | 날것 키가 보임 · 한 장 | 판 |
| 한줄로 다리 team-produce.ts `runVideo` :394~427 · `produceAsset` video :768~771 | `productKey` 하나 · 사진 원본 임시 키 | 여럿 |

### 2-4 값 범위 · 그리는 화면(두 축)

| 값 | 범위 | 그리는 화면 |
|---|---|---|
| 사람 수 | 1 ~ 4(R3) · 5번째 = 화면 흐림 · 서버 거절 | 모델 창 · 판 · 대본 확인 · 확인 창 · Team 서랍 |
| 제품 수 | 0 ~ 4(R3) | 판 상품 줄 · 자사몰 고르기 · 여러 장 올리기 |
| 한 사람 짝 | 입기 ≤ 1 · 들기 ≤ 1 | 판 사람 줄 두 칸 |
| 부르는 말 | 닫힌 표(§3-2) | 판 사람 카드 아래 칩 · 엔진 글 · 대본 확인 |
| 대사 줄 | 1 ~ 3명 = 3줄 · 4명 = 4줄 | 대본 확인 · 숏츠 CF 대사 칸 · Team cf_revise |
| 화면 폭 | 320 ~ 1920 | 판(320 = 사람 줄 두 칸이 아랫줄로 · 상품 줄 가로 밀기) |

## 3. 설계

### 3-1 CT `utils/video-cf-cast.ts`(새 파일 · 축 A · D · E · F)

여러 명 갈래의 규칙은 이 파일 하나에 둔다. video-cf.ts 의 값은 import 하지 않는다(video-cf-models.ts · video-cf-recipes.ts 와 같은 방식 · 타입만 import · 순환 0). video-cf.ts 가 이 파일의 함수를 부른다.

| 이름 | 꼴 | 하는 일 |
|---|---|---|
| `CF_CAST_LIMITS` | `{ people: { min: 1, max: 4 }, products: 4, perPerson: { wear: 1, hold: 1 }, soloProducts: 1 \| 2 }` | 한도 하나(R3) · `soloProducts` = 한 명일 때 제품 수 상한(R9 · 실측 다섯째 통과 = 2 · 그 전 = 1) |
| `CF_CAST_CALLS` | `{ father: { ko: '아버지', en: 'father', adult: true, couple: false }, … }` | 부르는 말 닫힌 표(§3-2) |
| `CF_PHOTO_KINDS` | `{ outer · top · bottom · dress · sleep · swim · under · shoes · hat · bag · cosmetic · food · other }` | 사진 판정 종류(입는 것 = outer ~ hat · 드는 것 = 그 밖) |
| `readCfCast(raw, ctx)` | → `Read<CfCast>` | 출연 꼴 판정(§3-2) |
| `cfCastKey(cast)` | → 16자 | 출연 · 짝 지문(사람 · 부르는 말 · 짝 주인 · 짝 종류 · 순서) |
| `suggestCfPairs(people, reads, fixed)` | → 짝 목록 | 짝 먼저 채우기 순수 함수(§3-4) |
| `castFrame(n, opts)` | → 컷 틀 | 사람 수별 컷 틀 표(§3-5) |
| `checkCfCastScript(plan, brief)` | → `CfFlag[]` | 여러 명 대본 판정 더하기(§3-6) |
| `cfPlanCastSystem` · `assembleCastPlan` | 글 · 조립 | 여러 명 대본 짜기(§3-5) |
| `cfCastPromptSystem` · `checkCfCastPromptParts` · `buildCfCastPrompt` · `cfCastLineCheck` | 글 · 판정 · 조립 · 대조 | 여러 명 엔진 글(§3-7) |
| `CF_FRAME_CAST_SYSTEM` · `judgeCfCastFrames` | 글 · 판정 | 여러 명 화면 검사(§3-8) |
| `cfMinorWearBlocked(people · 한 명 모델, reads)` | → 걸린 사진 번호 | 미성년 × 수영복 · 속옷 판정 하나(사진 읽기 답 · 짝 채우기 · 접수 문이 같이 부름 · §3-3 · §3-4) |
| `judgeCfMinorContent(plan, brief, opts)` | 글 AI 한 번 → 걸린 줄 · 컷 | 미성년 출연의 뜻 판정(행사 · 권유 · 연애 · 접촉 · 술 · §3-6) |

이 파일 밖에 새로 두는 함수: `readCfPhoto` · `cfPhotoGate`(utils/video-cf-photo.ts · 그림 AI 와 사이드카) · `admitCfDraft` · `videoJobByAttempt` · `reuseVideoJob`(utils/video-cf-jobs.ts · 일 · DB) · `patchTempMeta`(utils/image-studio.ts).

### 3-2 의뢰 칸 `brief.cast`(축 A · B · R2 · R3)

```
brief.cast = {
  people: [{ model: '모델 id', call: '부르는 말 키' }],        // 1 ~ 4명 · 배열 순서 = 주황 번호 = 단체 컷 왼쪽부터 서는 순서(R5)
  products: [{ owner: 1 ~ 4 | null, kind: 'wear' | 'hold' }],  // 0 ~ 4개 · 순서 = 사진 순서 · owner null = 단체 컷에 함께 보여 줌
}
```

- `products[i].read`(사진 읽기 답) = 서버만 붙인다. 화면 · Team 이 보낸 read 칸은 `readCfCast` 가 버리고, 접수 입구 `admitCfDraft`(§3-8)가 판정을 마친 brief 에 서버 값을 붙인다.
- 여러 명 갈래 = `cast` 가 있을 때만. 사람 2명 이상 또는 제품 2개 이상일 때만 받는다. 사람 1 · 제품 ≤ 1 을 `cast` 로 보내면 거절(같은 일을 두 꼴로 적지 않게 · 한 명 = 지금 칸 `model` · `productTempId`).
- 한 명 × 제품 둘 = `CF_CAST_LIMITS.soloProducts === 2` 일 때만(R9).
- `cast` 가 있으면 `model` 칸은 받지 않는다(사람마다 `people[].model`). `recipeId` 는 여러 명 예시(§3-10)일 때만.
- 판정 자리 = `readCfBrief`(video-cf.ts:102) 한 곳 → `readCfCast` 를 부름. 거절 꼴 = 지금과 같은 `{ ok: false, field, message }`.

| 판정 | 거절 글 |
|---|---|
| 사람 수 밖 · 같은 모델 둘 | 「모델은 1명부터 4명까지 서로 다르게 골라 주세요.」 |
| 고를 수 없는 모델(`pickableCfModel` · 숨김 포함) | 「모델을 다시 골라 주세요.」(지금 글) |
| 미성년 × 피부과(의뢰 업종 · 예시 업종) | 「피부과 영상에는 10대 · 어린이 모델을 쓸 수 없어요.」(지금 글 · R2①) |
| 부르는 말이 표 밖 · 같은 부르는 말 둘 | 「부르는 말을 다시 골라 주세요.」 |
| 미성년이 있는데 커플류 부르는 말(남편 · 아내) | 「아이가 나오는 영상에는 고를 수 없는 부르는 말이에요.」(R2③) |
| 제품 수 밖 · 짝 주인이 사람 번호 밖 · 한 사람 입기 둘 · 들기 둘 | 「한 사람은 입는 상품 하나와 드는 상품 하나까지예요.」 |
| 성인이 없는데 혜택 · 기간 칸이 있음 | 「어른 모델이 없으면 혜택 · 기간을 말할 수 없어요.」(R2④) |

부르는 말 표(닫힘 · 영어 낱말은 엔진 글 · 한국어는 오디오 · 대본 확인):

| 키 | 한국어 | 영어 | 어른 | 커플 |
|---|---|---|---|---|
| father · mother | 아버지 · 어머니 | father · mother | 예 | 아니오 |
| grandfather · grandmother | 할아버지 · 할머니 | grandfather · grandmother | 예 | 아니오 |
| son · daughter | 아들 · 딸 | son · daughter | 아니오 | 아니오 |
| husband · wife | 남편 · 아내 | husband · wife | 예 | 예 |
| man · woman | 남자 · 여자 | man · woman | 예 | 아니오 |
| boy · girl | 남자아이 · 여자아이 | boy · girl | 아니오 | 아니오 |

부르는 말 기본값 = 서버 규칙(화면 · Team 은 견적 form 의 표로 같은 기본값을 그림): 미성년이 있으면 가족 낱말(중년 남 = 아버지 · 중년 여 = 어머니 · 노년 = 할아버지 · 할머니 · 10대 · 어린이 = 아들 · 딸 · 20 ~ 30대 = 남자 · 여자) · 성인만 = 남자 · 여자(남편 · 아내는 사람이 고름). 미성년 여부 = 모델 표 `minor`. 어른 · 아이 낱말은 모델 나이와 맞아야 한다(아이 모델에 「아버지」 = 거절).

### 3-3 사진 읽기(축 C · R6 · R2②)

- 함수 `readCfPhoto(companyId, tempId)`(새 파일 `utils/video-cf-photo.ts` · 그림 AI 한 번 · 원천 `video-cf-photo-read` · 단가표 미등록 = 0크레딧 · 캐시 0).
- 답 = 닫힌 칸만(JSON 하나):

| 칸 | 값 |
|---|---|
| `face` | 참 · 거짓(사람 얼굴이 보이는가 · 마네킹 · 얼굴이 잘린 착용 사진 = 거짓) |
| `kind` | `CF_PHOTO_KINDS` 키 하나 |
| `wearer` | man · woman · kid · any |
| `length` | long · short · none |
| `noun` | 영어 두세 낱말(소문자 · `^[a-z][a-z -]{1,40}$` · 지금 productNoun 꼴) |
| `look` | 영어 한 문장 ≤ 200자(모양 · 재질 · 색 · 글자 · 숫자 · 큰따옴표 0 · 로고 없음) |

- 답 판정 = 꼴 밖 · 표 밖 값 · 한글 · 숫자 · 혜택 말 = 실패(모르는 것을 통과로 접지 않음 · judgeCfFrames 와 같은 원칙) → 「사진을 읽지 못했어요. 다시 올려 주세요.」 · 연속 실패 = `sendSystemAlert`(C193 등급 표에 `video-cf-photo-read` = 아침 묶음 한 줄 더함).
- 저장 = 그 임시 사진의 사이드카(`TempMeta` 새 칸 `cfRead?: { v: 1, sha256: 파일 지문, face, kind, wearer, length, noun, look }`) · 사이드카를 덮을 때 `createdAt` 을 지키는 새 함수 `patchTempMeta`(image-studio.ts · 지금 `writeTempMeta` 는 createdAt 을 새로 씀 = 정리 시계가 늘어남).
- 다시 읽기 0 = `cfRead.sha256` 이 지금 파일 지문과 같으면 그 답을 씀 · 다르면 다시 읽음(파일이 바뀐 사진에 옛 답 붙지 않게).
- 라우트 `POST /api/video-cf/photos/read { productTempIds, people?, fixed? }`(1 ~ 4장 · 회사 임시 폴더만 · 같은 id 둘 = 거절 · people = 모델 id 순서 · fixed = 사람이 고친 짝 `[{ tempId, model, kind }]`) → 장마다 `{ tempId, face, kind, wearer, length, wear: 입는 것인가, block: 쓸 수 없는 까닭 | null }` + `people` 가 오면 `pairs`(§3-4) · `flags`(같은 낱말 · 비슷함). 미성년이 있는 출연에서 수영복 · 속옷 사진 = 그 장 `block`(주인 · 함께 보여 주기 무관).
- 화면 = 사진을 올린 뒤 바로 부름(한 명 · 여러 명 모두 · 그 칸에만 도는 표시 · 5초 안팎) · `block` 이 있으면 그 사진을 빼고 까닭 한 줄.
- 접수 문(진실) = 접수 입구 `admitCfDraft`(§3-8)가 엔진 전에 `cfPhotoGate(companyId, tempIds, brief)` 를 부른다(트랜잭션 밖 · AI 호출은 DB 잠금 안에서 하지 않음) · 답 = 사진마다 읽기 답(reads · brief 에 넣지 않고 따로 돌려줌): 사이드카 답이 없거나 지문이 다르면 그 자리에서 읽음 · `face` = 거절 `PRODUCT_FACE`(0크레딧) · **영상에 미성년이 한 명이라도 있고(출연 people 의 모델 · 한 명 영상의 brief.model) 사진 하나라도 swim · under = 거절 `CAST_MINOR_WEAR`**(R2② · 짝 주인 · 함께 보여 주기 무관 · 한 명 미성년 영상도) · 읽기 실패 = 거절 `PRODUCT_READ_FAILED`.

| 코드 | 글 |
|---|---|
| PRODUCT_EXPOSED(★1221) | 「노출이 심한 사진은 쓸 수 없어요. 상품만 찍은 사진으로 바꿔 주세요.」 · 읽기 답 exposed = 맨가슴 · 성기 · 맨엉덩이 · 성적 장면만 true · 수영복 · 속옷 · 민소매 착용 · 마네킹 · 펼친 사진 = false · 애매하면 false · 얼굴보다 먼저 · 보관본 판 3 |
| PRODUCT_FACE | 「얼굴이 보이는 사진은 쓸 수 없어요. 옷만 찍은 사진으로 바꿔 주세요.」 |
| CAST_MINOR_WEAR | 「아이 모델에게는 수영복 · 속옷을 입힐 수 없어요.」 |
| PRODUCT_READ_FAILED | 「사진을 읽지 못했어요. 다시 올려 주세요.」 |

### 3-4 짝 먼저 채우기 `suggestCfPairs`(축 B · C)

- 순수 함수 · 입력 = 사람(모델 id 순서 · 모델의 성별 낱말 · 나이 띠) · 사진 답(tempId 순서) · 사람이 고친 짝 `fixed`(tempId · 모델 id · 칸 · 화면이 들고 있다가 사진 읽기 요청에 같이 보냄).
- 규칙: ① fixed 를 먼저 예약(그 모델이 지금 출연에 없으면 그 고정은 버림 · 사람 순서가 바뀌어도 모델 id 로 따라감) ② 나머지 사진을 순서대로 · 입는 종류 = wear · 드는 종류 = hold → `wearer` 와 맞는 사람 중 그 칸이 빈 앞 번호 사람(man = 성인 남 · woman = 성인 여 · kid = 10대 · 어린이 · any = 누구나) · 맞는 사람이 없으면 owner null(함께 보여 주기) · 미성년이 있는 출연의 swim · under 사진은 짝을 주지 않고 그 장 block(§3-3 · 접수 거절과 같은 판정 함수 `cfMinorWearBlocked` 하나).
- AI 0 · 사람이 바뀌면 함수만 다시 돈다. 화면은 이 답을 ✦ 표시로 그리고, 사람이 고친 칸은 다시 덮지 않는다. 판정을 기다리는 사진의 짝 칸은 비워 둔다(도는 표시 · 순서로 미리 채우지 않음 · 조율 보고서 마-2).
- 같은 `noun` 둘 = 「같은 상품을 여러 명이 입는 영상은 준비 중이에요.」(엔진이 구별할 낱말이 없음 · 조율 보고서 깨지는 곳) · 서로 다른 낱말인데 종류 · 색이 같은 것 = 경고만(잠그지 않음 · 실측 ④가 이 경우를 잰다).

### 3-5 사람 수별 컷 틀 · 대본 짜기(축 D · R4 · R8)

`castFrame(n)` = 서버 표(15초 · 시점 전부 STATIC · 마지막 컷 = 단체 전신 · 말 없음 · 1220 실측 꼴):

| 사람 | 컷(시각 · 크기 · 나오는 사람 · 말하는 줄) | 줄 | 컷 수 |
|---|---|---|---|
| 1(제품 둘 · R9) | ① 0 – 3.6 가슴 위 · A · 1 / ② 3.6 – 7.8 허리 위 · A · 2 / ③ 7.8 – 12.6 가슴 위 · A · 3 / ④ 12.6 – 15 전신 · A · 말 없음 | 3 | 4 |
| 2 | ① 0 – 3.6 허리 위 · A · 1 / ② 3.6 – 7.2 허리 위 · B · 2 / ③ 7.2 – 12.6 허리 위 · A+B · 3 / ④ 12.6 – 15 전신 · A+B · 말 없음 | 3 | 4 |
| 3 | ① 0 – 3.8 허리 위 · A · 1 / ② 3.8 – 7.6 허리 위 · B · 2 / ③ 7.6 – 11.4 허리 위 · C · 3 / ④ 11.4 – 15 전신 · A+B+C · 말 없음 | 3 | 4 |
| 4 | ① 0 – 3 · A · 1 / ② 3 – 6 · B · 2 / ③ 6 – 9 · C · 3 / ④ 9 – 12 · D · 4(넷 다 허리 위) / ⑤ 12 – 15 전신 · A+B+C+D · 말 없음 | 4 | 5 |

- 아이(10대 · 어린이) 혼자 컷 = 가슴 위(1220 4번 컷 꼴 · 키가 작아 허리 위면 화면이 빔).
- 2명 ③컷의 말하는 사람 = 서버가 정함(행사 줄이 있으면 성인 · R2④ · 둘 다 성인이면 A).
- 행사 말 자리 = 서버가 대본 짜기 자료에 「행사 말은 컷 k {성인 부르는 말} 줄에만」(마지막으로 말하는 성인 · 성인이 없으면 「행사 말 없음」 · §3-2 가 혜택 · 기간 칸을 이미 거절)을 적어 AI 에게 알린다. 판정은 미성년 줄만 본다(§3-6 뜻 판정 judgeCfMinorContent · R2④ 의 대상 = 미성년 줄 · 성인 줄의 행사 말은 막지 않음).
- 컷에 `who: number[]`(나오는 사람 번호) · 대본 줄에 `by: number`(말하는 사람) · 대본에 `castKey` 를 더한다. 셋 다 `cast` 가 있을 때만 생긴다(readCfPlan 의 한 명 출력은 새 키 0).
- 컷의 `product` = 여러 명이면 모두 새 값 `cast`(상수 `CF_CAST_SPOT` · `CF_PRODUCT_SPOTS` 다섯 값에는 넣지 않음 · 견적 form.cut.products 는 다섯 값 그대로 = 한 명 영상 고르기 목록 변화 0 · cast 이름표는 form.cast 안에만 · 「짝은 의뢰의 출연 칸을 따름」 · 짝은 `brief.cast` 한 곳 · 손은 `left` · `right` 글로 · 손 하나에 일 하나 규칙 그대로). readCfPlan = `cast` 는 castKey 가 있는 대본에서만 받고, castKey 가 있는 대본은 모든 컷이 `cast` 여야 받는다. checkCfCuts 의 「사진이 없으면 제품 자리는 없음」(video-cf.ts:424)은 `cast` 자리에 적용하지 않는다(출연 대본의 제품 판정 = CAST_FRAME · 사진 0장 출연도 통과). **이 값이 옛 판의 문(fail closed)**: C197 앞 판의 readCfPlan 은 모르는 제품 자리를 꼴 밖으로 거절하므로(video-cf.ts:172), 출연 요청이 옛 판(한줄로 되돌림 · 옛 Team 재전송 · 열린 화면)에 들어가면 한 명 영상으로 줄지 않고 접수 0 이 된다.
- 대본 짜기 = `planCf` 가 `brief.cast` 가 있으면 `cfPlanCastSystem` + `assembleCastPlan`(레시피 조립과 같은 방식 · 틀은 서버 · AI 는 대사 N 줄 · 컷마다 동작 · 두 손만) · 의상 = 서버 상수 한 문장(무채색 니트 · 어두운 바지) · 장소 · 콘셉트 = 여러 명 예시면 예시 값 · 숏츠 CF 직접 쓰기면 AI.
- `cfPlanCastSystem` 에 넣는 규칙: 사람 표(부르는 말 · 나이 · 성별 · 그 사람의 상품) · 줄 k 는 `by` 사람이 말함 · 행사 줄 자리 · 후기형 금지(「써 봤 · 입어 봤 · 먹어 봤 · 후기」) · 미성년이 있으면 연애 · 신체 접촉 · 술 장면 금지(R2③) · 화면 규칙(글자 · 로고 · 휴대폰 · 거울 0) · 효능 규칙(지금 상수).
- AI 답의 `who` · `by` · `castKey` 는 버리고 서버가 넣는다(지금 `model` 칸과 같은 방식 · video-cf.ts:555~556).

### 3-6 대본 판정 더하기 `checkCfCastScript`(축 D · R2③④)

`cfFlagsOf`(video-cf.ts:455)가 아래를 더한다. CAST_CHANGED 는 늘 보고(양방향), 나머지는 `brief.cast` 가 있을 때만(없으면 지금 그대로 · 한 명 대본에는 castKey 가 없어 CAST_CHANGED 가 서지 않음 = 금 기준 지문 그대로).

| 코드 | 판정 | 잠금 |
|---|---|---|
| CAST_CHANGED | `!!brief.cast !== !!plan.castKey` 또는 `plan.castKey` ≠ `cfCastKey(brief.cast)`(여러 명 → 한 명 · 한 명 → 여러 명 · 출연 바꿈 모두 · 「출연 · 짝을 바꿨어요. 대본을 다시 짜 주세요.」) | 예 |
| SCRIPT_LINES | 줄 수 = 틀의 줄 수(4명 = 4) · `checkCfScript(plan, brief, lines = 3)` 인자 하나(기본값 = 지금 3) | 예 |
| CAST_FRAME | 컷 수 · 시각 · 크기 · `who` · `by` · 제품 자리(`cast`)가 `castFrame(n)` 과 다름 | 예 |
| LINE_LONG | 줄 음절 > 그 컷 초 × 4.4(1206 결온 둘째 줄 22음절 / 5.0초 통과 · video-cf-recipes.ts:38 · :42) · 합 56 은 지금 그대로 | 예 |
| TESTIMONIAL | 후기형 낱말(써 봤 · 입어 봤 · 먹어 봤 · 사용해 봤 · 후기) | 예 |

미성년 줄의 행사 말은 기계 대조를 두지 않는다(1R #3 · 2R #4 · 3R #5 · 4R #1 #2 = 낱말 · 조각 · 값 대조 모두 같은 부류 = 띄어쓰기 · 이음 · 숫자 오인에서 오탐 · 미탐이 끝나지 않음 → 판정 자리 = 아래 뜻 판정 하나). 수량은 지금 checkCfScript(NEW_QUANTITY · NUMBER_LIKE · [숫자가 아니에요] 해제 · video-cf.ts:382 ~ 387)가 모든 줄에 그대로 적용된다(혜택 · 기간 칸에 없는 수량 = 잠금 · 그 칸의 수량이면 누가 말하든 기계는 통과 → 미성년 줄이면 뜻 판정이 거절).

**뜻으로 갈리는 판정의 자리 = 접수 때 AI 의미 판정 한 번(R2③ · ④ · 1R #3 · 2R #4 같은 부류 = 낱말 목록은 표현이 끝없이 빠져나간다 · LESSONS_BACKEND 「문맥은 AI 만 본다」 · 「같은 부류가 두 번이면 판정 자리를 옮긴다」)**
- 함수 `judgeCfMinorContent`(video-cf-cast.ts · 글 AI 한 번 · 원천 `video-cf-minor-judge` · 단가표 미등록 = 0크레딧 · 캐시 0) · 부르는 곳 = 접수 입구 `admitCfDraft`(§3-8 · 미성년이 있는 출연일 때만) · 대본 짜기(`planCf` 출연 갈래 · 짠 직후 한 번 · 걸리면 그 칸을 잠금 깃발로 보여 줌).
- 묻는 것(닫힌 답 JSON 하나): `promo` = 미성년이 말하는 줄 중 사거나 고르라고 권하거나(「사 주세요」 · 「골라 봐」 포함) 할인 · 행사 · 기간을 말하는 줄 번호 · `scene` = 컷 동작 · 손 · 콘셉트 · 장소 중 연애 · 신체 접촉(어깨동무 · 안기 포함) · 술이 드는 컷 번호.
- 답 판정 = 꼴 밖 · 번호 밖 = 실패(모르는 것을 통과로 접지 않음) → 「대본을 확인하지 못했어요. 다시 눌러 주세요.」 · 하나라도 걸림 = 거절 `CAST_MINOR_CONTENT`(0크레딧 · 걸린 줄 · 컷 번호를 그대로 알림).
- 낱말 목록 잠금(MINOR_SCENE · PROMO 낱말)은 두지 않는다(덧댄 목록 삭제) · 접촉의 출력 판정 = 엔진 금지 줄 「nobody touches anyone else」(모든 출연) + C-5 `contact`(§3-8 · 미성년이 있으면 탈락).

`checkCfCuts` 는 그대로 부른다(컷 4 ~ 5 · 마지막 컷 말 없음 · 2.0초 이상 · 손 하나에 일 하나 · 지금 그대로 통과하는 틀).

### 3-7 엔진 글(축 E · 1220 실측 꼴 · prompt-a)

- `writeCfPrompt`(video-cf.ts:709)가 `brief.cast` 가 있으면 `writeCfCastPrompt` 로 간다. 한 명 길은 글자 그대로.
- AI 몫 = 글 AI 한 번(그림 0 · 제품 생김새 · 낱말은 사진 읽기 답 `cfRead.look` · `noun` 을 서버가 씀): style(예시면 pins) · narrative · 컷 동작 · static(예시면 pins).
- 쓴 부분 판정 `checkCfCastPromptParts` = 지금 판정(한글 · 큰따옴표 · 숫자 · 혜택 말 · 길이 900) + 사람 판정 갈래: crowd · customers · strangers · bystanders · another person · other people · extra people · 「숫자 낱말 + people」 금지 · 출연에 없는 부르는 말 금지 · **혼자 컷 동작에 다른 사람의 부르는 말이나 다른 사람의 상품 낱말 금지**(짝 바뀜을 글에서 미리 막는 기계 판정) · 미성년이 있으면 kiss · hug · embrace · date · wine · beer · alcohol · toast 금지(R2③).
- 조립 `buildCfCastPrompt` = 1220 실측 글(prompt-a)의 뼈대 그대로 · 서버 문장:

```
Style & Mood: {style} STATIC POV: locked-off static camera cuts.

References: {N} people, each exactly matching their own two-view reference sheet. The {call} is exactly the {noun} in the {ordinal} reference sheet: {castLook}. … Use each sheet only for that person's face, hair and build; ignore the outfits and backgrounds in the sheets. The {P} product photos, in order, show: {look_1}; {look_2}; …

Products in this clip (fixed pairing, never swapped): the {call} wears the {noun_1}; the {call} holds the {noun_2}; … the {noun_k} stands on {surface} in the last cut. Each product matches its product photo exactly, plain and unprinted with no label, and stays with that same person in every cut. Under the products everyone wears plain dark knitwear and dark trousers.

Narrative Summary: {narrative}, in one continuous 15-second clip of {n} cuts. Warm, cheerful and natural, genuine and human, never shouting, never exaggerated.

[드는 상품이 있으면] Hands: each person has exactly two hands and each hand does one job at a time; a held product is always in one hand of its owner; it never floats and is never passed to anyone else.

Dynamic Description:
[혼자 컷 · who 하나] Cut k (t0-t1s): {SHOT}, STATIC: the {call} alone {action}. {He|She} says the {ordinal} line. Hard cut to.
[함께 말하는 컷 · who 둘 이상 · 마지막 아님] Cut k (t0-t1s): {SHOT}, STATIC: the {calls} together, {action}, each with their own product. Only the {by call} speaks: {he|she} says the {ordinal} line while the others keep their lips closed. Hard cut to.
Cut n (t0-t1s): FULL SHOT, STATIC: all {N} of them {action}, {calls left to right}, each with their own product. This last cut lasts the final {x} seconds. Nobody speaks and everyone's lips stay closed; the clip ends on their smiles, mid-motion.

Static Description: {static}

오디오: {call_ko}는 {castVoice}로, … 말한다. 모두 서울 표준어를 쓰는 한국 사람의 자연스러운 억양과 또렷한 발음으로, 서두르지 않는 자연스러운 속도로 말한다. 소리는 {N} 사람의 목소리와 {ambience}뿐이고 음악과 효과음은 없다.
대사는 아래 한국어 문장만, 적힌 글자 그대로, 이 순서대로, 한 번씩 말한다.
컷 k {call_ko}: "{line}"
…
컷 n 에서는 아무도 말하지 않고 모두 입을 다물고 있다. 영어 단어, 번역, 덧붙인 말, 인사, 군말은 넣지 않는다. 말하는 사람의 입 모양은 목소리와 정확히 맞고, 말하지 않는 사람은 입을 다물고 있다.

{CAST_FORBID}
```

- `CAST_FORBID` = 지금 `CF_FORBID`(video-cf.ts:592)에서 두 구절만 바꾼 서버 상수: 「identical face, hair and outfit in every cut」 → 「each person keeps the same face, hair and product in every cut」 · 「no duplicated person, no second person」 → 「no duplicated person, no {N+1 서수} person, no other people, nobody swaps products, nobody touches anyone else」 · 미성년이 있으면 「no kissing, no hugging, no alcohol」 · 피부과 = 지금 줄(미성년 없음이 보장됨).
- 조립 · 대조는 컷마다 `who` 길이로 혼자 컷과 함께 말하는 컷을 나눈다(2명 셋째 컷 = 함께 말하는 컷 · 「alone」 0).
- 모델 표(video-cf-models.ts `CfModel`)에 새 칸 둘: `castLook`(영어 생김새 한 구절 · 1220 실측 네 명은 prompt-a:3 글 그대로) · `castVoice`(한국어 목소리 한 구절 · 예 「안정되고 따뜻한 톤의 50대 초반 한국 남성 목소리」). 지금 칸(sheetSentence · voice · tone)은 손대지 않는다(한 명 글 = 지문 시험이 지킴).
- 대본 대조 `cfCastLineCheck` = `^컷 (\d+) (부르는 말): "…"$` · 순서 · 개수 · 글자 · 컷 번호 · 말하는 사람(by)이 plan 과 같음 · 따옴표 수 = 줄 수 × 2 · 다르면 던짐(제출 0 · 지금 cfLineCheck 와 같은 꼴).
- 엔진 참조 그림 = 시트 N장(사람 순서) → 상품 사진 P장(사진 순서) · `image_urls` 배열(video-cf-tools.ts:260 · 꼴 그대로) · 1220 실측 = 8장 · 시안 값 같음(45).

### 3-8 접수 · 일꾼 · 검사(축 F)

- 라우트 `/draft`(routes/video-cf.ts:102) 몸 = 지금 칸 + `productTempIds?: string[]`(출연일 때만 · 1 ~ 4 · `cast.products` 길이와 같아야 · 중복 · id 꼴 = 거절) · 한 명 = 지금 `productTempId` 그대로.
  - 읽기 = `readProductTempIds` 를 칸 이름 · 상한을 인자로 받게 넓힌다(기본값 = 지금 `cutoutTempIds` · `cutoutTempId` · 3 = 이미지 스튜디오 동작 그대로) · 영상 = `productTempIds` · `productTempId` · 4.
  - 시안 접수 입구 하나 = 새 함수 `admitCfDraft`(video-cf-jobs.ts) · 라우트 `/draft` 와 Team `runVideo` 가 같은 함수를 부른다. 순서:
    1. 같은 시도 키의 일이 이미 있으면 그 일 id 를 그대로 돌려준다(지금 admitVideoJob :162 ~ 169 의 조회를 앞으로 꺼낸 함수 `videoJobByAttempt` · 임시 사진이 지워진 뒤의 재시도도 같은 일 · 사진 판정 0).
    2. `cfPhotoGate`(§3-3 · AI 는 트랜잭션 밖) → reads(사진마다 읽기 답).
    3. `judgeCfDraft(rawBrief, rawPlan, hasProduct, reads)` → 판정을 마친 brief 에 서버가 reads 의 `noun` · `look` · `kind` · `length` 를 `cast.products[i].read` 로 붙여서 돌려준다(붙이는 자리 = judgeCfDraft 한 곳 · 화면 read 는 readCfCast 가 이미 버림) · 한 명 영상 = reads 를 붙이지 않음(엔진 글이 지금처럼 그림 AI 로 제품을 봄 · 지문 그대로).
    4. 미성년이 있는 출연이면 `judgeCfMinorContent`(§3-6 · AI 는 트랜잭션 밖) · 걸림 = 거절.
    5. `admitVideoJob`(트랜잭션 · 지금처럼 같은 시도 키를 안에서 한 번 더 확인 · Team 시도 줄 닫기 콜백 그대로).
    - **같은 시도 키 = 한 번만 처리(1R #13 · 2R #7 · 3R #4 같은 부류 = 확인을 늘려도 커밋 전 겹침이 남음 → 처리 자체를 하나로)**: admitCfDraft 는 시작할 때 회사 · 시도 키로 「처리 중」 표(프로세스 안 Map · 키 → 그 처리의 Promise)를 본다. 있으면 새로 판정하지 않고 그 Promise 의 결과(접수된 일 id 또는 같은 거절)를 그대로 돌려준다. 없으면 자기 Promise 를 넣고 1 ~ 5 를 돌린 뒤 끝나면(성공 · 거절 모두) 뺀다. 이미 커밋된 일은 1 의 조회가 · 처리 중인 일은 이 표가 같은 결과를 준다. 거절 직전 다시 보기 장치는 두지 않는다(덧댄 확인 삭제). `ponytail: 프로세스 안 표 = 한 프로세스(pm2 fork 하나 · 이미지 스튜디오 생성 잠금 image-studio.ts:1085 와 같은 전제) · 여러 프로세스로 늘리면 시도 키 advisory 잠금으로 옮김`.
  - 일꾼은 저장된 brief 의 read 값으로 여러 명 엔진 글을 쓴다(접수 뒤 사이드카가 지워져도 같은 글).
  - 저장 brief 에 서버 칸 `photoCount`(접수한 사진 수 · 새 일만 · 한 명 = 0 또는 1)를 붙인다(되살리기 §3-9 의 근거 · 엔진 글 · 판정은 읽지 않음).
- `admitVideoJob`(video-cf-jobs.ts:155): 출연 = 사람마다 시트 해시(:188 을 사람 수만큼) · 사진 = `product-1.ext` ~ `product-P.ext` 복사(한 명 = 지금 `product.ext`) · 차감 = 지금 그대로(저장 때 · 키 = 일 id).
- `stepVideoJob`(:354) 시안 queued: 출연 = `writeCfCastPrompt` → 시트 N + 제품 P 올림 → `draftBody` · 한 명 = 지금 그대로.
- `runCfGates`(:471): C-2 · C-3 · C-4 = 지금 함수 그대로(대본 줄 수 · 컷 수가 plan 에서 옴 · 마지막 컷 말 = 탈락 그대로) · C-5 = 출연이면 `judgeCfCastFrames`:
  - 그림 = 시트 N장(이름표 = 부르는 말) + 상품 사진 P장(이름표 = 짝 주인 · 함께 보여 주기) + 0.5초 장들 · 판정 그림 폭 540(출연만 · 4명 단체 컷 얼굴이 작음 · 효과 = 실측에서 확인).
  - 장마다 답 = `who`(보이는 사람이 시트 몇 번인지 · 시트 누구와도 다르면 0) · `items`(보이는 상품 사진 번호와 그 상품이 붙은 사람 번호 · 받침 위 = 0) · `hits` 닫힌 표: `product_floating`(드는 상품이 손에도 받침에도 없음) · `extra_limbs`(한 사람에게 손이 셋 이상) · `contact`(사람끼리 몸이 닿음) · `text` · `logo` · `phone` · `mirror`.
  - 서버 판정(답 꼴 틀림 = 탈락 · 지금 원칙) · 장을 두 종류로 나눈다(1R #5 · 2R #3 같은 부류 = 컷과 상관없는 판정까지 계획 시각으로 잘라 냄 → 판정마다 쓰는 시각을 정한다):
    - **컷과 상관없는 판정 = 모든 장**(경계 제외 0): `contact`(미성년이 있으면 탈락 · 성인만 = 표시만 · 엔진 글이 이미 금지) · `extra_limbs` · `product_floating` · `text` · `logo` · `phone` · `mirror` · 답 꼴.
    - **컷에 기대는 판정 = 실제 컷 구간**: 장이 몇째 컷인지 = C-4 가 뽑은 실제 장면 바뀜 시각(`cfSceneTimes` · runCfGates 가 이미 구함)으로 나눔(계획 시각이 아님 · 장면 바뀜 수 ≠ 계획 컷 수 − 1 이면 C-4 가 이미 탈락이라 이 판정은 건너뜀) · 실제 경계 ± 0.25초 안의 장만 제외 · **경계를 뺀 뒤 볼 장이 0장인 컷이 하나라도 있으면 C-5 탈락**(「컷 k 을 확인하지 못함」 · 모르는 것을 통과로 접지 않음 · 계획 마지막 컷은 2.0초 이상이라 정상 영상에서는 0장이 나오지 않음).
      - 사람 = 그 장의 `who` 집합 ≠ 그 컷 계획의 `who` 집합 = 「사람이 맞지 않음」(A 혼자 컷에 B 만 나와도 걸림 · 0 = 모르는 얼굴 · 같은 번호 둘 = 겹친 얼굴).
      - 짝 = 붙은 사람이 짝 주인과 다른 상품 = `pair_swap` · 보여야 할 상품이 없음 = `product_missing`(보여야 할 것 = 그 컷 who 사람들의 입기 상품 · 드는 상품 + 마지막 단체 컷 = 모든 상품 · 함께 보여 주기 상품 = 마지막 단체 컷에서 받침 위).
  - 한 명 = 지금 `CF_FRAME_SYSTEM` · `judgeCfFrames` 그대로.
- 귀 확인 글(완성 전 heard) = 출연이면 「누가 무슨 말을 하는지 · 짝이 맞는지」 한 줄을 더함(화면 · Team 확인 글 · 서버 문 `heard` 그대로).

### 3-9 다시 만들기 되살리기(R10)

- 라우트 `POST /api/video-cf/jobs/:id/reuse` → 함수 `reuseVideoJob`(video-cf-jobs.ts) → 그 일(완성이면 부모 시안)의 일 폴더 사진을 회사 임시 폴더로 다시 복사(`writeTempBuffer`) → `{ photos: [{ tempId, url }], brief }` · 권한 = `canAccessOwnedRow`(지금 일 열기와 같은 함수 · routes/video-cf.ts:146).
- 되살린 사진에는 읽기 답을 옮기지 않는다(사이드카 답 0) · 화면이 판에 넣으면서 사진 읽기(§3-3)를 다시 부르고, 서버가 그때 다시 읽는다(한 명 · 여러 명 같음 · 새 판정 기준이 옛 사진에도 적용).
- 사진 수의 근거 = 짐작하지 않고 남은 기록만, 이 순서로(1R #12 · 2R #5 같은 부류 = 제품 자리로 사진 유무를 짐작함 → 근거를 기록으로만):
  1. 저장 brief 의 `photoCount`(C197 뒤 접수한 일).
  2. 일 폴더의 사진 파일(`product.*` · `product-N.*` · 폴더가 있을 때 = 그 파일을 되살림).
  3. 엔진에 낸 시안 본문 `submit_check.body.image_urls` 길이 − 시트 수(C197 앞 일 = 시트 1 · 시안 행 · 완성은 부모 시안 행).
  4. 셋 다 없음(제출 전에 끝난 옛 일 · 폴더 지워짐) = 모름.
- 답: 0 = `photos: []` + brief(200 · 지금 다시 만들기와 같은 결과) · 1 이상 + 파일 있음 = 그 사진 · 1 이상 + 파일 없음 = 410 `PRODUCT_EXPIRED` 「사진 보관 기간이 지났어요. 다시 올려 주세요.」 + brief · 모름 = `photos: []` + brief + `photosUnknown: true`(200 · 화면 한 줄 「사진을 썼다면 다시 올려 주세요」). 모델 · 글 칸은 늘 되살리고, 사진만 빈 칸으로 알리며 몰래 넘기지 않는다.
- 화면 `again`(VideoStudioPage.tsx:282) · 숏츠 CF 다시 불러오기 = 이 길을 부르고 사진 · 출연 · 짝을 판에 되살림 · 한 명 = 사진 칸 하나. 임시 상한(200MB · `isStudioTempFull`)에 걸리면 지금 글 그대로.
- Team = 지금 `lastDraftOf`(Team video.ts:380)가 Team 쪽 사진 파일 id 를 되살림(한줄로 일 폴더를 읽지 않음) · 사진 배열을 넷까지 그대로 이어받음.

### 3-10 가족 예시 · 영상 스튜디오 입구(축 G · R8 · R11)

- 레시피 표에 여러 명 예시 한 줄 `fashion-family-outer`(업종 의류 · `needsPhoto: true` · 새 칸 `cast: { min: 2 }`) · 예시 영상 = 실측 ①(4명 들기 포함) 통과 시안(R8 · 480p 그대로 또는 1080p 완성 = Harold 님이 보고 정함) · `sample.lines` = 네 줄(꼴을 `string[]` 로 넓힘 · 한 사람 예시 다섯은 세 줄 그대로).
- 예시의 `frame.cuts` = 4명 틀(예시 영상의 줄 시각 표시용) · 고객 출연이 2 · 3명이면 서버가 `castFrame(n)` 으로 짬 · `pins`(style · static · ambience) = 실측 통과 글 그대로(지금 예시와 같은 원칙 · video-cf-recipes.ts:4).
- 판정: `cast` + 한 사람 예시 = 거절 · 여러 명 예시 + `cast` 없음 = 거절 · 예시는 실측 · 귀 확인을 통과한 영상만(video-cf-recipes.ts:4).
- 화면: 모델 창에서 2명 이상이면 예시 목록에서 한 사람 예시 카드는 흐리게 + 「한 사람 예시예요」(`CfModelGrid` 의 막힌 카드 꼴 재사용) · 여러 명 예시를 1명으로 열면 「사람을 2명 이상 골라 주세요」 + 모델 창 열기.
- 실측 ③(2명 부부)이 통과하면 둘째 여러 명 예시는 따로 과제(R11).

### 3-11 한줄로 화면(축 B · R5)

- 새 부품 하나 `CfCastBoard`(components/make/hub · 영상 스튜디오 · 숏츠 CF 두 곳) · 자리 = 만들기 오른쪽 칸 맨 위(VideoStudioPage.tsx:503~524 의 두 줄 자리) · **출연일 때만 그린다**(한 명 = 지금 두 줄 그대로 · 0-2).
- 출연으로 바뀌는 입구 둘: 모델 창에서 2명 이상 고름 · 한 명 영상의 사진 칸 아래 「상품 하나 더」(form.cast 의 `soloProducts` 가 2 일 때만 보임 · 누르면 둘째 사진을 받고 판으로 바뀜 · 둘째 사진을 빼면 한 명 두 줄로 돌아옴). 출연 여부 = 사람 수 ≥ 2 또는 사진 수 ≥ 2 하나로 화면 · 서버가 같은 규칙.
  - 사람 줄(지금 `mh-mrow` 꼴 · make-hub.css:813~821): 얼굴 + 주황 번호 · 이름 · 부르는 말 칩(누르면 닫힌 목록) · 「입기」「들기」 칸 둘(빈 칸 = 점선 「+」 · 칸이 곧 짝 종류) · 빼기.
  - 상품 줄: 흰 1:1 썸네일 · 번호 · 짝 주인 표시 · 자사몰에서(`max` = 남은 칸) · 사진 올리기(여러 장 · 남은 칸까지만 · 「앞의 n장만 넣었어요」) · 짝 없는 상품 = 「다 함께 컷에 놓여요」.
  - 짝 바꾸기 = 칸 누름 → 작은 판(HubModal `after` · 모바일 = 아래에서 올라오는 판)에 상품 사진 → 누름(다른 사람이 가진 사진 = 서로 바뀜) · 클릭 둘. 끌어 놓기 = 1차에서 만들지 않음(클릭 둘로 충분 · 필요해지면 더함).
  - AI 가 채운 칸 = ✦ · 사람이 고친 칸은 다시 덮지 않음 · 판정 중 = 그 칸만 도는 표시 · 비슷함 = `.mh-flag.warn` 한 줄 + 두 썸네일 아래 「비슷함」(노란 테두리 0 · 주황 = 고른 것과 번호에만).
- 모델 창(R5): 얼굴 누름 = 넣기 · 빼기(번호 1 ~ 4) · 5번째 = 흐림 + 「4명까지 함께 나올 수 있어요」 · 카드 모서리 「크게 보기」 = 지금 상세 화면 · 창 아래 고른 얼굴 띠 + 「예시 고르기 →」(입구에서 연 창) 또는 「만들기로 →」(만들기에서 연 창) · 한 명 클릭 수 = 지금과 같음.
- 대본 확인: 「모델이 말할 세 줄」 → 출연이면 줄마다 말하는 사람 얼굴 + 그 사람 상품 썸네일 · 줄 수 = plan 길이(「세 줄」 고정 글 = VideoStudioPage.tsx :386 · :469 · :473 · :535 · :545 · :563 · :570 · ShortsCfPage.tsx:376 · 구현 때 「세 줄」 전수 grep · `lineSpans` :44 를 plan · 예시 줄 수로).
- 크레딧 확인 창 설명에 짝 한 줄(「아버지 · 네이비 패딩 입기 · …」).
- 자사몰 고르기 창 단추 글 = 새 칸 `confirmLabel`(MallProductPickerModal.tsx:233 · 영상 = 「상품 넣기」 · DM = 지금 글 그대로).
- 숏츠 CF: 의뢰 칸의 모델 격자(ShortsCfPage.tsx:391) · 사진 한 장(:410 · 보내기 :172)을 출연일 때 `CfCastBoard`(촘촘한 꼴)로 · 컷 칸마다 나오는 사람 얼굴 칩(읽기만 · 서버 틀) · 대사 줄 옆 말하는 사람 · 컷의 제품 자리 고르기(`SPOTS` :27)는 출연이면 「출연 짝대로」 한 줄로 바꾸고 고를 수 없게(값 `cast` · 서버 틀).
- 다시 만들기 · 다시 불러오기 = §3-9.
- 모델명 · native dialog 0 · 폭 320 ~ 1920 실측.

### 3-12 Team 한줄로(축 H)

| 자리 | 바꿈 |
|---|---|
| `cfFormOf`(Team video.ts:109) | 견적 form 의 `cast`(한도 · 부르는 말 표 · 종류 이름표 · 컷 이름표)를 거름 · 없으면 출연 칸 숨김(옛 다리) |
| `VIDEO_SHAPES.cf_brief` :37 | `"cast":{"people":[{"model":"","call":"","basis":""}]}` + 규칙 한 줄(가족 · 커플 · 친구 캠페인 = 출연 · 아니면 model 하나 · 피부과 × 미성년 0 · 미성년이 있으면 커플류 부르는 말 0) · 짝은 한빛이 쓰지 않음 |
| `normalizeVideo` cf_brief | 출연 = 모델 표 id · 부르는 말 표 키만 · 사람 수 한도(form) · 미성년 × 피부과 = 빈 값(판정 진실 = 한줄로 readCfBrief) |
| `VIDEO_SHAPES.cf_revise` :45 ~ 46 · `normalizeVideo` cf_revise :318 · :323 · :331 | 고칠 대본이 출연이면(spec 에 지금 대본의 castKey · 줄 수 · 컷 수를 서버가 넣음) 꼴 줄 = 「script = 지금 대본 줄 수 그대로 · 글만 · cuts = 지금 컷 수 그대로 · action · left · right 만」(「세 줄」 고정 글을 spec 값으로) · normalizeVideo 는 출연이면 줄 글 · 컷 글만 받고 시각 · 크기 · 시점 · 제품 자리 · speaks · who · by 는 받지 않음 · 답에 `castKey`(spec 값) · 한 명 = 지금 꼴 그대로 |
| VideoPanel.tsx :218 고친 칸 넣기 · :446 맞는 답 판정 | 맞는 답 판정을 함수 하나 `reviseFits(answer, plan)` 로 = `(answer.castKey ?? '') === (plan.castKey ?? '')` 그리고 모델 같음(양방향 · 출연 답 → 한 명 대본 · 한 명 답 → 출연 대본 둘 다 안 넣음 · 1R #7 · 2R #6 같은 부류 = 한쪽만 비교) · 맞으면 출연 = 줄 · 컷을 번호대로 글 칸만 덮음(통째 교체 0 · 서버 칸 보존) · 한 명 = 지금 통째 교체 그대로 |
| `videoPrepare` :442~443 | 사진 배열 선택 = 의뢰의 `cast` 유무(사람 수가 아님 · 한 명 × 제품 둘 포함) · 출연 = `productKeys` 전부 · 못 올린 사진이 하나라도 있으면 거절(번호 밀림) · 한 명 = 지금 `keys[0]` |
| `assertVideoPrepared` :466 | 사진 ≤ 4 · `productKeys` 꼴 |
| (1R #8 의 「보내기 직전 견적 재확인」은 지움) | 출연 대본의 제품 자리 `cast` 가 옛 판의 문이 된다(§3-5 · 옛 한줄로가 받으면 꼴 밖 거절) · Team 쪽 장치 0 |
| office.ts `PHOTOS_MAX.video` :730 | 1 → 4 |
| 다리 | 한줄로 `runVideo`(team-produce.ts:408) = `productKeys` 를 읽고 `cfPhotoGate` → `judgeCfDraft` → 접수 · `videoCfHandlers` 에 `read`(= `/photos/read` 같은 처리 함수 · callHandler) 더함 |
| web VideoPanel.tsx | 서랍 판 = Team 클래스로 같은 규칙(주황 번호 · 사람마다 칸 둘 · 클릭 둘) · 한빛 추천 = 사람 · 부르는 말 · 까닭 · 짝 = 다리 `read` 답 · 사진 넷 · `SHOT_LABEL` · `SPOT_LABEL` = 견적 form 의 이름표(full · worn 빠짐을 닫음 · form.cut.labels) · 출연 대본의 제품 자리 = 고르기 대신 「출연 짝대로」 읽기만(cast 이름표 = form.cast) |

## 4. 영향표(바뀌는 함수 · 값의 소비처)

| 바뀌는 것 | 소비처 | 영향 |
|---|---|---|
| `readCfBrief` 에 `cast` 갈래 | `/plan` · `/check` · `judgeCfDraft`(`/draft` · Team `runVideo`) | `cast` 없음 = 출력 깊은 비교 같음(§5 시험) |
| `readCfPlan` 에 `who` · `by` · `castKey` | `/check` · `judgeCfDraft` · `planCf` | 칸 없음 = 출력 같음 |
| `judgeCfDraft(…, reads?)` | `admitCfDraft` 한 곳(라우트 `/draft` · Team `runVideo` 는 admitCfDraft 를 부름) | reads 없음 = 지금 결과 |
| 새 상수 `CF_CAST_SPOT`(= cast · `CF_PRODUCT_SPOTS` 밖) | readCfPlan(castKey 대본만 받음) · checkCfCuts(`cast` = 사진 없음 판정 제외) · cfProductMode(한 명 대본에는 cast 가 없음) · cfFormOf(cut.products 는 다섯 값 그대로 · cast 는 form.cast 안) · 화면 SPOTS(ShortsCfPage.tsx:27 · 출연이면 고르기 대신 「출연 짝대로」) · Team SPOT_LABEL(옛 Team 도 다섯 값만 받음) | 한 명 대본 = cast 거절 = 한 명 출력 · 고르기 목록 그대로(금 기준 지문) |
| 시안 접수 = `admitCfDraft` | routes/video-cf.ts `/draft` · team-produce.ts `runVideo` | 같은 시도 키 · 판정 · 접수 순서 하나 · `/final` 은 지금 admitVideoJob 그대로 |
| `checkCfScript(plan, brief, lines = 3)` | `cfFlagsOf` 한 곳 | 기본값 = 지금 |
| `cfFlagsOf` 출연 갈래 | `/plan` · `/check` · `judgeCfDraft` | 출연 없음 = 지금 목록 |
| `planCf` 출연 갈래 | `/plan` · Team 다리 plan | 출연 없음 = 지금 길 |
| `writeCfPrompt` 출연 갈래 | `stepVideoJob` 한 곳 | 출연 없음 = 지금 길 |
| `admitVideoJob` 사진 여럿 · 시트 여럿 | `/draft` · `/final` · Team `runVideo` | 한 명 = 지금 줄 |
| `runCfGates` C-5 갈래 | `stepVideoJob` | 출연 없음 = 지금 판정 |
| `readProductTempIds` 인자 | 이미지 스튜디오 `/generate`(routes/image-studio.ts:194) · 시험 image-studio-multi-product-1102 · c135 | 기본값 = 지금 이름 · 상한 |
| `TempMeta.cfRead` · `patchTempMeta` | 사이드카를 읽는 모든 곳(`readTempMeta` 호출처 · 정리기) | 새 칸 하나 · 옛 사이드카 = 칸 없음 |
| `cfFormOf` 에 `cast` | 화면 `/quote` · Team 견적(team-produce.ts:704) | 새 키 하나 · 옛 Team = 모름(아는 칸만 읽음 · Team video.ts:109) |
| `CfModel` 새 칸 `castLook` · `castVoice` | 모델 표를 읽는 곳(`cfModelCards` 공개 칸에 안 넣음) | 공개 답 · 한 명 글 0 |
| `CfRecipe` 에 `cast` · `sample.lines` 넓힘 | `/quote`(routes/video-cf.ts:69~73) · 화면 예시 보기(`lineSpans`) · 시험 c182 | 한 사람 예시 다섯 = 값 그대로 |
| 화면 `again` · 모델 창 | VideoStudioPage · ShortsCfPage | 승인된 변화(0-2) |
| `MallProductPickerModal` `confirmLabel` | DM · 영상 · 그 밖 사용처 | 없음 = 지금 글 |
| C193 등급 표 한 줄 | `alertLevelOf` 소비처 | 새 키 하나 |

발송 파이프라인 절대 보호 다섯 파일 = 0.

## 5. 동작 변화 0 증명(한 명 영상)

1. **금 기준 지문을 고치기 전에 기록**: 레시피 5 × 모델 17(숨김 포함) × 사진 있음 · 없음 = 170개의 `buildCfPrompt` 출력(고정 parts) sha256 을 시험 자료로 남기고(지금 코드로 생성), 고친 뒤 같은지 본다.
2. 지금 고정 해시 시험 셋 그대로: c182-video-studio-1208 :176(CF_PLAN_SYSTEM) · :207~208(CF_PROMPT_SYSTEM · CF_VOICE) · c195-video-models-1219 :123 부터(기본 모델 시스템 글 = 상수 그대로).
3. `cast` 없는 옛 의뢰 · 대본 → `readCfBrief` · `readCfPlan` · `cfFlagsOf` 출력이 깊은 비교로 같다(새 키 0) · DB 에 남은 옛 일도 같은 길.
4. `CF_FRAME_SYSTEM` · `judgeCfFrames` 지문 그대로 · `checkCfCuts` 는 `cast` 자리 한 갈래만 더함(한 명 대본에는 cast 가 없어 한 명 출력 그대로 · 불변 범위 = 한 명 영상).
5. 승인된 세 자리(0-2)는 시험으로 「바뀐 것」을 못 박는다(모델 창 누름 · 사진 얼굴 거절 · 되살리기).

## 6. 시험(계약 · 기계 추출)

| # | 시험 | 지키는 것 |
|---|---|---|
| T1 | §5-1 금 기준 170 지문 | 한 명 엔진 글 |
| T2 | `readCfCast` 표: 사람 수 · 같은 모델 · 숨김 · 미성년 × 피부과 · 부르는 말 표 밖 · 미성년 × 커플 · 짝 한도 · 성인 없음 × 혜택 | R2 · R3 |
| T3 | `suggestCfPairs` 표: 1220 넷 = 1220 짝 · 미성년 × 수영복 = 짝 없음 + block · fixed 먼저 예약(둘이 바꾼 외투 뒤 셋째 사람 · 사진 더함 = 고정 그대로) · 고정 주인이 빠짐 = 그 고정 버림 · 순서 바꿈 = 모델 id 로 따라감 · 같은 낱말 | 축 B · C |
| T4 | `castFrame(1 ~ 4)` = 15.0초 · 빈틈 0 · 마지막 컷 말 없음 · 2.0초 이상 · `checkCfCuts` 통과 | R4 · R8 |
| T5 | `buildCfCastPrompt`(1220 네 사람 · 고정 parts) = prompt-a 뼈대 문장 순서 · 짝 줄 · 오디오 네 목소리 · 마지막 컷 말 없음 · CAST_FORBID | 축 E |
| T6 | `checkCfCastPromptParts`: 혼자 컷 동작에 다른 사람 부르는 말 · 다른 사람 상품 낱말 = 거절 · crowd · other people = 거절 · 미성년 × kiss = 거절 | 짝 바뀜 미리 막기 · R2③ |
| T7 | `cfCastLineCheck` 대조 · 말하는 사람 다름 = 던짐 | 대본 글자 |
| T8 | `checkCfCastScript` · `cfFlagsOf`: 사람 둘 · 사진 0장 출연 대본 = plan · check · draft 판정 모두 통과(CUT_PRODUCT 0) · 미성년 줄 기계 행사 판정 0(기간 「주말」 + 아이 줄 「아주 말랑해요」 · 「이번엔 무슨 색이야」 · 「결온 세럼이에요」 = 기계 깃발 0) · 「페이스 오일로 발라요」 NUMBER_LIKE = 아이 줄이어도 [숫자가 아니에요]로 해제(video-cf-1207.test.ts:118 ~ 123 과 같은 결과) · TESTIMONIAL · LINE_LONG · CAST_FRAME(제품 자리 cast 아님 = 잠금) · CAST_CHANGED 양방향(다른 모델로 짠 2인 대본에서 한 명을 빼 기본 모델 한 명이 됨 = 잠금 · 한 명 대본에 출연을 더함 = 잠금 · 한 명 대본 + 한 명 의뢰 = 서지 않음) · readCfPlan(castKey 없는 대본의 cast 자리 = 거절 · castKey 대본의 none 자리 = 거절) | R2④ · 회의 9 · 1R #3 #4 · 2R #4 |
| T8b | `judgeCfMinorContent`(AI 대역 = 꼴 고정 답): 아이 줄 「엄마, 이거 사 주세요」 · 「이번 주말까지예요」 → promo [그 줄] = 거절 · 성인 없음 + 혜택 칸 값을 말함 → promo = 거절 · 자료에 혜택 · 기간 · 행사 이름 칸 값과 미성년 줄 번호를 서버가 넣음 · 「어깨동무한다」 컷 → scene [그 컷] = 거절 · 꼴 밖 답 · 번호 밖 = 실패 · 성인만 출연 = 부르지 않음 · 접수 차감 0 | 2R #4 |
| T9 | `judgeCfCastFrames`: A 혼자 컷에 B 만 나옴 = 걸림 · 모르는 얼굴 · 겹친 얼굴 · pair_swap · product_missing(입기 · 마지막 단체 컷 전부) · 실제 경계 12.5초 장에만 미성년 contact = 탈락(경계 제외 0) · 성인 contact = 표시 · 실제 장면 바뀜이 계획보다 0.6초 늦음 = 정상 얼굴이 걸리지 않음(실제 구간으로 나눔) · 장면 바뀜 수가 틀림 = C-4 탈락 · 이 판정 건너뜀 · 마지막 장면 바뀜 14.4초(경계를 빼면 마지막 컷 0장) = 탈락 · 꼴 틀림 = 탈락 | 축 F · 1R #5 · 2R #3 · 3R #3 |
| T10 | 사진 읽기 답 판정(표 밖 값 · 한글 · 숫자 = 실패) · 지문 다름 = 다시 읽기 · `patchTempMeta` createdAt 유지 | 축 C |
| T11 | `cfPhotoGate`: face = PRODUCT_FACE · 미성년 있는 출연 × swim(주인 없음 · 함께 보여 주기 포함) = CAST_MINOR_WEAR · 한 명 미성년 × under = CAST_MINOR_WEAR · 읽기 실패 = PRODUCT_READ_FAILED · 차감 0 | R6 · R2② · 1R #2 |
| T12 | 되살리기: 한 명 · 출연 · 완성 = 부모 사진 · photoCount 0 = photos [] 200 · 옛 일 폴더 없음 + 시안 본문 image_urls 2 개(사진 없이 짠 대본에 사진을 더해 낸 일 · 제품 자리 모두 none) = 410 + brief · 옛 일 폴더 없음 + 본문 없음 = photosUnknown 200 · 남의 일 = 404 | R10 · 1R #12 · 2R #5 |
| T16 | `admitCfDraft`: 같은 시도 키 = 임시 사진이 지워져도 같은 일 id(사진 판정 0) · 앞 요청이 판정 · 접수 중(커밋 전)일 때 같은 키 뒤 요청 = 판정 0 · AI 호출 0 · 앞 요청 결과(같은 일 id · 또는 같은 거절)를 받음 · 처리 끝난 뒤 표에서 빠짐 · reads 가 저장 brief.cast.products[i].read 에 남음(화면이 보낸 read 는 버림) · 한 명 = reads 안 붙음 · photoCount | 1R #1 #13 · 2R #7 |
| T18 | 옛 판 문: C197 앞 readCfPlan(옛 CF_PRODUCT_SPOTS 다섯 값으로 판정)이 출연 대본을 거절 · 견적 form.cut.products = 다섯 값 그대로(옛 Team 이 cast 를 고를 수 없음) · 되돌리기 확인 SQL(실 PG) = saved 출연 시안 + checking 완성 자식 = 1건으로 셈 · 한 명 일 = 0 | 2R #1 #2 · 3R #1 #6 |
| T17 | 1220 2명 틀 조립: 셋째 컷 = 함께 말하는 컷 문장(「alone」 0 · by 사람만 말함) · 대조 함수 통과 | 1R #6 |
| T13 | 실 PG: 접수 출연 일 1건(사진 넷 복사 · brief jsonb 에 cast · read) · 한 명 일 1건(지금 꼴) | DB |
| T14 | 화면 계약: 한도 숫자를 화면에 적지 않음(form.cast) · 모델명 0 · native dialog 0 · `CfCastBoard` 는 출연일 때만 | 화면 |
| T15 | Team: `cfFormOf` cast 거름 · cf_revise 출연 = 줄 · 컷 수 = 지금 대본 · 글 칸만 · `reviseFits` 양방향(출연 답 + 기본 모델 한 명 대본 = 안 넣음 · 한 명 답 + 출연 대본 = 안 넣음 · 둘 다 한 명 + 모델 같음 = 지금처럼 넣음) · 넣어도 who · by · 제품 자리 그대로(CAST_FRAME 안 걸림) · 사진 배열 = cast 유무 · 사진 넷 · 빠진 사진 = 거절 · 옛 다리(form 에 cast 없음) = 출연 칸 숨김 | 축 H · 1R #7 #10 · 2R #6 |

## 7. 미검증 · 확인 방법(돈 · 싼 것부터 · 첫 실패에서 멈춤)

| # | 모르는 것 | 확인 방법 | 비용 |
|---|---|---|---|
| U1 | 서버가 조립한 글(마지막 컷 말 없음 · 생김새 · 목소리 = 모델 표 칸)로도 1220 처럼 짝 · 얼굴 · 목소리가 서는가 | 구현 뒤 · 배포 전 · 실제 CT 함수(`buildCfCastPrompt` · 판정 함수 통과)로 조립한 글을 같은 엔진(seedance_2_5 · 480p)에 직접 제출(1206 · 1208 예시를 만든 방법과 같음) · 순서 = ① 4명 들기 포함(1220 네 사람 · 입기 셋 + 들기 하나 = 제품 넷 · 참조 = 시트 4 + 사진 4 = 8 · 실제 admitCfDraft 판정을 통과한 입력 · 예시 후보) ② 3명 가족 ③ 2명 부부 ④ 비슷한 제품 둘 ⑤ 한 명 × 제품 둘(R9) · 편마다 Harold 님 눈 · 귀 + 주재자 장면 · 무음 측정 | 45 × 5 = 225(R7 · R9) |
| U2 | 서비스 엔진(ENV `VIDEO_CF_ENGINE_MODEL`)이 U1 과 같은 엔진인가 · 참조 8장을 받는가 | Harold 님 서버 명령 한 줄(그 ENV 이름 줄만 · 비밀값 아님) · 다르면 U1 을 그 엔진으로 | 0 |
| U3 | AI 손 글 부분(style · 동작 · static)이 실제 서비스 AI 로 판정을 통과하는가 | U1 의 글을 쓸 때 서비스 시스템 글과 판정 함수를 그대로 씀 · 배포 뒤 첫 고객 일의 판정 기록 | 0 |
| U4 | C-5 가 4명 단체 컷에서 얼굴 · 짝을 바로 보는가(판정 그림 폭 540) | U1 ① 영상으로 judgeCfCastFrames 를 한 번 돌림(그림 AI 값만) | 그림 AI 한 번 |
| U5 | 장면 바뀜(0.25) · 끝 무음이 서버 ffmpeg 로도 1220 근사와 같은가 | U1 영상들로 서버에서 C-3 · C-4 · 무음을 한 번(배포 뒤 · 엔진 값 0) | 0 |
| U6 | 아이 얼굴이 480p 시안에서 흐린가(1220 지호 눈) | U1 편마다 미성년 얼굴 따로 기록 · 「완성에서 또렷해져요」 약속 글은 1편 근거로 쓰지 않음 | U1 에 포함 |

첫 실패 = 그 자리에서 멈추고 원인 · 고칠 글을 Harold 님께 보고 · 고친 새 글로 다시 재는 것은 Harold 님 「해」를 다시 받는다(R7 · 같은 글 재실행 0).

## 8. 배포 순서(DDL 0 · ENV 0)

1. 실측 U1 다섯 → 예시 영상 · 레시피 한 줄(R8 · Harold 님 눈 확인 뒤) → 한 커밋.
2. 한줄로 = push → 서버 pull → 백엔드 safe-build → 프론트 safe-build → pm2 재시작 → 배포 뒤 확인(견적 form.cast · 예시 여섯 · 한 명 시안 흐름 그대로 · U5).
3. Team = 그 뒤 release.sh deploy.
4. 섞인 판(1R #8 · 2R #1 · #2 같은 부류 = 새 판에 장치를 더해도 되돌린 옛 판의 행동은 바꿀 수 없다 → 데이터 꼴이 옛 판에서 스스로 막히게):
   - 새 접수: 출연 대본의 모든 컷 제품 자리 = `cast`(§3-5) → C197 앞 한줄로의 readCfPlan · judgeCfDraft · /check 는 꼴 밖으로 거절 = 옛 한줄로가 출연 요청을 한 명 영상으로 접수하는 길 0(새 Team · 옛 Team · 열린 화면 · Team 재전송 모두 같은 문).
   - 옛 Team + 새 한줄로 = Team 이 form.cast 를 모름 = 출연 칸 없이 지금대로 · 새 Team + 옛 한줄로 = form.cast 없음 = 출연 칸 숨김.
   - 이미 접수된 출연 일 = 옛 일꾼은 출연을 모른다(시트 하나 · 사람 하나) → **되돌리기 순서 = ① 한줄로 백엔드를 먼저 멈춘다(pm2 stop · 새 접수 0 · 일꾼 0 · 조회와 판 바꾸기 사이에 새 일이 생기지 않음) ② 진행 중(queued · submitting · submitted · checking · finishing) 출연 일 수를 센다 = 자기 brief 또는 부모 시안 brief 에 cast 가 있는 일(`LEFT JOIN ai_video_jobs p ON p.id = j.parent_id AND p.company_id = j.company_id` · `COALESCE(j.brief, p.brief) ? 'cast'` · 완성 일은 brief 가 NULL 이라 부모로 봄 · video-cf-jobs.ts:199 ~ 201 · :464 ~ 467) ③ 0 이면 옛 판으로 바꾸고 켠다 · 0 이 아니면 새 판을 다시 켜 끝나길 기다린다(되돌리지 않음).** 원장 확인 칸에 이 순서와 SQL 한 줄을 적는다. 저장된 출연 시안의 완성을 옛 판에서 누르면: once = 부모 검사 그대로 같은 영상 저장 · finalize = 엔진 마무리 뒤 옛 C-5 가 사람 둘로 탈락(차감 0 · 차감은 저장 때만 · video-cf-jobs.ts:494 ~) · 잘못된 영상이 저장 · 차감되는 길 0.
5. DDL 0 · ENV 0 이라 되돌리기 자체는 판 폴더 바꾸기뿐(위 조건만 원장 확인 칸).

## 9. 기록만 · 추가 과제

- 둘째 여러 명 예시(실측 ③ 2명 부부 통과 시 · R11).
- 같은 옷을 여러 명이 입는 패밀리룩 · 커플룩(1차 = 준비 중 안내 · 열 때 실측 한 편 먼저).
- 30초 · 5명 이상(R4 · 엔진 비용 실측 뒤 따로).
- 같은 사진 다시 판정 줄이기(지문으로 결과 다시 쓰기) = 판정 원가가 커질 때.
- 끌어 놓기 짝(데스크톱 보조) = 필요해질 때.

## 10. 이력

- 1220 작성(회의 결정 R1 ~ R11 · 0크레딧 측정 반영).
- 1220 설계 Codex 1R(needs-attention · 13건 전부 수용): 접수 입구 하나 admitCfDraft(같은 시도 키 먼저 · 사진 판정 · 판정 뒤 서버가 read 붙임) · 미성년 × 수영복 · 속옷 = 영상 단위 거절(한 명 포함) · PROMO_LINE(서버가 정한 행사 줄 밖의 행사 말 잠금) · 접촉 = 출력 판정 contact · CAST_CHANGED 양방향 · C-5 = 장마다 사람 번호 · 상품 번호 · 함께 말하는 컷 문장 · Team 고침 = 글 칸만 · 보내기 직전 견적 재확인 · 첫 실측 = 제품 넷 · 「상품 하나 더」 입구 · fixed 짝 · 사진 없던 옛 일 되살리기.
- 1220 설계 Codex 2R(needs-attention · 7건 · **전부 1R 과 같은 부류 = 개별 수정 대신 구조 수정 · Harold 보고 뒤 3R**): ① 섞인 판 = 출연 대본의 제품 자리 `cast` 가 옛 판의 문(fail closed) · Team 견적 재확인 삭제 · 되돌리기 조건 = 진행 중 출연 일 0 ② 미성년 뜻 판정 = 접수 때 AI 판정 하나(judgeCfMinorContent) · 낱말 목록 잠금 삭제 · PROMO_MINOR = 사람이 적은 값만(브랜드 · 제품 이름 구간 뺌) · promoLine 칸 삭제 ③ C-5 = 컷과 상관없는 판정은 모든 장 · 컷에 기대는 판정은 실제 장면 바뀜 구간 ④ Team 고침 = reviseFits 하나(양방향) ⑤ 같은 시도 키 = 거절로 끝나는 모든 길에서 다시 확인 ⑥ 되살리기 사진 수 = 기록 넷(photoCount · 폴더 · 시안 본문 · 모름).
- 1220 설계 Codex 3R(needs-attention · 6건 · Harold 「끝날때까지 돌리고」): 되돌리기 = 백엔드 먼저 멈춤 → 부모까지 이은 조회 → 0 일 때만 · cast 자리 = checkCfCuts 사진 판정 제외 · 볼 장 0장 컷 = 탈락 · 같은 시도 키 = 프로세스 안 처리 표 하나(거절 직전 다시 보기 삭제) · PROMO_MINOR = 행사 값 전체 + 수량만(부분 = 뜻 판정) · CF_CAST_SPOT 를 form.cut.products 밖으로.
- 1220 설계 Codex 4R(needs-attention · 2건 · 둘 다 PROMO_MINOR): 미성년 줄 기계 행사 판정 삭제 · 뜻 판정 judgeCfMinorContent 하나 · 수량 = 지금 checkCfScript 그대로(해제 포함).
- 1220 설계 Codex 5R = approve → 구현(Harold 「설계서 코덱스리뷰 닫히면 바로 구현까지 들어가」).

### 10-1 구현 결정(설계서에 없던 자리 · 구현하며 정함)

| # | 자리 | 결정 | 까닭 |
|---|---|---|---|
| a | 사진 읽기 답 보관 | 임시 사진 곁 `<tempId>.cfread.json`(sha256 같을 때만 재사용 · 사이드카 `<tempId>.json` 안 건드림 · 7일 스윕이 같이 지움) | 화면이 짝을 고칠 때마다 그림 AI 를 다시 부르지 않음 |
| b | 사진 읽기 실패 알림 | 경보 키 `pass:video-cf-photo`(alert-level.ts 표에 한 줄 · 아침 묶음 등급) | C193 경보 정리 규칙(등급 표에 없는 키 = 즉시 문자)을 따름 |
| c | AI 호출 자리 | 그림 · 글 AI = video-cf.ts · video-cf-tools.ts · video-cf-photo.ts · 규칙 CT video-cf-cast.ts = 순수 함수(AI 0 · 값 import = 모델 표뿐) | 순환 import 0 · 시험이 AI 없이 돎 |
| d | 사진 읽기 붙이기 | `withCfReads` 한 곳(판정을 마친 brief 에 서버만 read 를 붙임) | 화면 · Team 이 보낸 read 를 믿지 않음 |
| e | 부르는 말 빈 칸 | 기본값(cfDefaultCalls · 모델 나이 · 성별 · 미성년 유무) | 마케터가 안 골라도 만들어짐 |
| f | 가족 예시 레시피 등재 | U1 실측 뒤로 미룸(R8 「보고 정하자」) | 통과한 시안이 없으면 예시가 없음 |
| g | product_missing | 컷 단위 판정(그 컷에 보여야 할 상품만) | 단체 컷 · 한 사람 컷이 섞임 |
| h | 출연 지시문 예시 | 「no other people」 빼고 · 출연 판정 전에 부정 구절(`CAST_NO_PERSON_RE`)을 지움 | 사람 수 판정이 부정문을 사람으로 세지 않게 |
| i | cfCastForbid 첫 바꿈 | product → outfit | 입는 상품 = 옷 자리 |
| j | 화면 부르는 말 | `cfResolveCalls`(사람이 고른 낱말 먼저 · 나머지 = 서버 차례에서 안 쓴 첫 낱말 · Team = VideoCast resolveCalls 같은 규칙) | 화면 기본값과 서버 기본값이 같음 |
| k | 한 명 영상 얼굴 판정 | 화면은 출연일 때만 `/photos/read` · 한 명 영상은 접수 때 서버 문(cfPhotoGate)에서 판정 | 한 명 흐름 클릭 수 그대로(R6 승인 = 판정 더함 · 단계 더함 아님) |
| l | 영상 스튜디오 모델 창 여러 명 | 여러 명 예시가 있을 때만 4명(gridMax) · 없으면 1명이고 누르면 바꿔 끼움 · 한 명 = 얼굴 + 「계속」 두 번 누름 | R11 「한 곳만 열어」 |
| m | Team 사진 읽기 열쇠 | Team 파일 id ↔ 한줄로 임시 열쇠를 6시간 기억(회사 · 파일 단위) · 열쇠가 사라지면(PRODUCT_GONE · 다리 거절) 지우고 다음 읽기에서 다시 올림 · 시안 준비는 늘 새로 올림(진실) | 짝을 고칠 때마다 사진 넷을 다시 올리지 않음 |
| n | Team 시안 준비 사진 | 출연 = 전부 productKeys(하나라도 못 올리면 PHOTO_DROPPED 거절 · 번호 밀림) · 한 사람 = 1장(2장 이상 = 거절) · 준비물 꼴 = productKeys 수 = Team 사진 수 | 짝 번호 = 사진 순서 |
| o | Team 화면 이름표 | SHOT_LABEL full(전신) · SPOT_LABEL worn(입음) 더함(한줄로 ShortsCfPage 와 같은 낱말) · 출연 컷 제품 자리 = form.cast.spotLabel 읽기만 | 날것 키가 보이던 자리(§2-3) |

### 10-2 구현 이력

- ★1221 사진 판정 노출 칸(Harold 「넣어」 · 「정상적인 영상제작요청까지 블록이되는 경우는 생기면 안돼」) · 시험 T21(노출 = 사진 문 · 화면 답 · 한 명 · 여럿 · 정상 착용 사진 통과 · 옛 판 2 답 다시 읽음) · Codex 1R · 2R approve · 단위 935파일 15,571건 · 실 PG 148파일 1,374건 · 노출 사진 실판정 = 표본 없음 미검증.
- 1220 한줄로 서버(CT 두 파일 새로 · 접수 입구 · 사진 문 · 되살리기 · 다리 /v1/video/read) · 화면(CfCastBoard · 모델 격자 넣기 · 빼기 · 숏츠 CF · 영상 스튜디오) · Team(서버 ct/video.ts · 화면 VideoCast · VideoPanel) 구현.
- 시험: 한줄로 c197-video-multi-cast-1220(54) · c197-one-person-golden-1220(한 명 금 기준 지문) · c197-video-cast-1220.pg(T13 · T18) · root-ledger 넷 등재 · Team c197-video-cast(T15 · 13) · hanbit(사진 상한 4) · contract(api.long 자리 VideoCast · 글자 · 모서리 단계).
- Codex 구현 1R = 8건(전부 ① · ② 판정 · 수용): #1 미성년 영상 사진 속 술 = 사진 종류 liquor + 미성년 금지 종류(한 명 미성년 모델 포함 · 답 보관본 판 2) · #2 고치기 중 옛 사진 = 되살리기 시작에 비우고 끝날 때까지 잠금 · #3 허리 위 컷 신발 = 하의 · 신발은 전신 컷에서만 셈 · #4 셋 이상 짝 바꿈 = 맞바꿈(한줄로 · Team) · #5 Team 고침 상한 = 지금 사진 고침만 남긴 뒤 상한 · #6 사진만 바꿀 때 시도 키 = 사진 목록 훅 key 를 의존성으로 · #7 같은 성별 어른 넷 = 넷째 기본 부르는 말 친구(남) · 친구(여) · #8 출연 시안 확인 글 = 판정 isCastDraft 하나(화면 줄 · 다리 답 cast).
- Codex 구현 2R = 1건(되살리는 동안 「다시 짜기」로 사진 없는 대본) = 1R #2 와 같은 부류 → 단추 하나 더 막지 않고 보내는 함수 둘 · 단추 셋을 「사진 확정」 값 하나로 잠금(영상 스튜디오 같은 뿌리) · 범위 밖 기록(Team 옛 고침 20개 넘음) = 상한 없애고 사진마다 마지막 고침 하나 · 3R approve(로그 대조 high · 하위 에이전트 0 · 세 라운드 모두).
- U1 실측(1220 Harold 「실측 돌려」 · 실제 CT 함수 조립 글 · seedance_2_5 480p · 첫 실패에서 멈춤 · 들기 상품 사진 1장 0.75 + 시안 45 × 2 = 90.75 크레딧):
  - ① 4명 · 입기 셋 + 들기 하나(어머니 = 카멜 코트 + 캔버스 가방) = 통과(f6cdf430 · 다운로드 가족아우터_U1_1_4명들기_시안_1220.mp4) · 짝 넷 · 가방 하나 · 혼자 컷 · 단체 컷 바뀜 0 · 컷 경계 3초 그대로 · 단체 컷 순서 왼쪽부터 그대로 · 딸(상품 없음)이 바탕 옷 대신 어두운 패딩을 입음 · 마지막 컷 말소리 여부 = 발소리 크기와 구분 못 함(Harold 귀 확인).
  - ② 3명 가족(아버지 · 어머니 · 딸 · 입기 셋) = 실패(6d4b86a0 · 가족아우터_U1_2_3명가족_시안_1220.mp4) · 짝 셋은 맞음 · 마지막 단체 컷 = 아버지가 어머니 어깨에 팔 · 어머니가 딸 손을 잡음 → 아이 있는 영상 C-5 「몸이 닿음」 탈락 꼴 · 컷 경계가 계획(3.8 · 7.6 · 11.4)보다 늦음(마지막 컷 약 13.0초 시작 · 12.2초에 딸 대사 중).
  - ③ · ④ · ⑤ = 첫 실패에서 멈춰 안 냄(엔진 글은 판정 통과 · scratchpad c197/u1-c3 ~ c5-prompt.txt).
  - 실측 중 고친 것 = 둘일 때 엔진 글 「all two of them」 → 「both of them」 · 함께 컷 「the others」 → 「the other」(buildCfCastPrompt · T17 기대 갱신) · Codex 4R approve(스레드 로그 대조 high · 하위 0).
  - 처방(1220 Harold 「고치고 다시 돌려」) = 둘 이상 나오는 컷 문장마다 서버가 떨어져 서기 줄(「Each person keeps a small gap … nobody holds hands, links arms or puts an arm around anyone.」) · Codex 5R approve(스레드 로그 high · 하위 0).
  - ② 재실측 = 몸 닿음 0 · 짝 셋 · 순서 그대로(0186c7ec · 가족아우터_U1_2_3명가족_재실측_시안_1220.mp4) · 컷 경계는 두 번 다 늦음(마지막 컷 계획 11.4초 → 실제 약 13.5초 시작 · 약 1.5초) · C-4 는 장면 바뀜 수만 봐 탈락 아님 · lastCutSec 로 드러남.
  - 여기까지 쓴 크레딧 = 45 × 3 + 0.75 = 135.75 · 엔진 = seedance_2_5(설계서 U1 대로 · 서비스 엔진 이름은 U2 미검증).
  - 1220 Harold 「해피완으로 하자 이제 · 그게 더 싸고 잘나오더라」 → 엔진 happy_wan(480p 15초 15크레딧 · mode generate · 참조 그림 최대 50) 으로 처음부터 다시:
    - 해피완 ① 4명 들기 포함 = 통과(3f2ca2f5 · 가족아우터_U1_해피완_1_4명들기_시안_1220.mp4) · 짝 넷 · 가방 하나 · 컷 3초 그대로 · 딸 = 지시대로 검은 니트(seedance 는 패딩).
    - 해피완 ② 3명 가족 = 실패(1c8d5b59 · 가족아우터_U1_해피완_2_3명가족_시안_1220.mp4) · 짝 셋 · 컷 시각 계획대로(seedance 보다 나음) · 마지막 단체 컷 아버지 · 어머니 손잡고 걸음(떨어져 서기 줄이 있는데도) → 아이 있는 영상 C-5 탈락 꼴 → 멈춤.
    - 처방 2(1220 Harold 「고치고 다시 돌려」) = 떨어져 서기 줄을 손이 할 일로 바꿈(「They stay a small step apart; any hand not busy with the action stays in their own pocket or holds only their own product, and nobody holds hands, links arms or puts an arm around anyone.」) · 시험 60건 · tsc 0.
    - 해피완 ② 재실측 = 통과(bc872440 · 가족아우터_U1_해피완_2_3명가족_재실측_시안_1220.mp4) · 부모 손 = 주머니 · 셋 떨어짐 · 짝 셋 · 컷 시각 계획대로 · 마지막 컷 소리 0(-30dB 넘는 구간 없음).
    - 해피완 ③ 부부 = 통과(af37a534 · 가족아우터_U1_해피완_3_부부_시안_1220.mp4) · 짝 둘 · 함께 컷 · 마지막 컷 손 주머니 · 마지막 컷 -30dB 넘는 짧은 소리 셋(0.6 ~ 0.8초 간격 · 걸음 소리로 보임 · 귀 확인 필요).
    - 해피완 ④ 남매 상품 둘 = 통과(561d4fff · 가족아우터_U1_해피완_4_남매상품둘_시안_1220.mp4) · 짝 둘 · 손 주머니 · 함께 서 있는 컷에서 어깨가 화면상 겹쳐 보임(앞뒤 거리 · 손잡기 0) · 그림 AI 판정(U4)은 미검증 · 마지막 컷 짧은 소리 0.6초 간격(걸음 소리로 보임 · 귀 확인).
    - 해피완 ⑤ 한 명 × 상품 둘 = 통과(dc4c33c8 · 가족아우터_U1_해피완_5_한명상품둘_시안_1220.mp4) · 코트 입기 + 가방 한 손 · 가방 하나 · 마지막 컷 소리 0.
    - Codex 6R approve(처방 2 · 스레드 01a29288 · 로그 high · 하위 0).
    - 실측 다섯 편 끝 · 쓴 크레딧 = seedance 135.75 + 해피완 15 × 6 = 225.75.
    - R9(한 명 × 상품 둘) 열기(1220 Harold 「지금 만들어」): 서버 CF_CAST_LIMITS.soloProducts = 2 · 숏츠 CF 한 장 칸 「상품 하나 더」(사진 둘 = 출연 판 · 둘째를 빼면 한 장 칸) · 「바꾸기」 = 그 자리 교체(useCfPhotos swapId) · 고른 모델 없음 = 출연 사람 = 기본 모델 한 명(castPeople) · 판 글 한 사람(「나오는 사람 1명」 · 「마지막 컷에 놓아 둠」) · Team 영상 칸 같은 흐름(「+ 상품 하나 더」 · 라벨 「2장까지」) · 영상 스튜디오 = 입구 없음(R11 · 한 명 칸 photoMax 1 그대로) · Team 한빛 의뢰서 글(ct/video.ts 「한 사람 CF = 제품 사진 1장」)은 손대지 않음(한빛 의뢰서는 묶인 시안 사진 한 장으로 시작).
    - R9 검증 = 한줄로 backend · frontend tsc 0 · 단위 935파일 15,567건 · 실 PG 148파일 1,374건(도장 새로) · Team web tsc 0 · 146건 · Team server c197 14건 · 실제 readCfBrief = 화면이 보낸 한 명 출연(기본 모델 · 입기 + 들기) 통과 · 셋째 상품 = 「상품은 2개까지예요.」 · 모의 서버 화면(숏츠 CF · Team 영상 칸) = 바꾸기 그 자리 교체 · 상품 하나 더 = 판 · 빼면 한 장 칸.
    - Codex R9 1R needs-attention 1건(한 사람 예시 시안 고치기 중 「상품 하나 더」 → 서버가 한 사람 예시 × 출연 거절 · 실제 입력) → 단추 조건에 한 사람 예시면 안 보임(서버 판정과 같은 조건) → 2R approve(스레드 01a292a3 · 01a292a9 · 로그 high · 하위 0) · [범위 밖 기록] 한 사람 예시 고치기 중 모델 2명 이상 = 서버 거절 문구 안내(R11 규칙 그대로) · 견적에 없는 recipeId = 서버 거절(지금 그대로).
    - (중간 기록) 쓴 크레딧 = seedance 135.75 + 해피완 30 = 165.75 · 서비스 엔진을 해피완으로 바꾸는 일(ENV · 시안 → 완성 흐름이 해피완에서도 되는지) = 이 실측과 따로.
  - 기록만 = 장소가 바깥이어도 오디오 줄이 「밝은 실내의 은은한 공간음」(ambience 를 주지 않는 출연 접수의 기본값). · 영상 스튜디오(세 명 · 가족 예시 · 다시 만들기 되살리기 · 한 명 흐름) · Team 한빛 서랍(두 명 · 사진 셋 · 짝 바꾸기 = fixed 실림 · 대본 요청 cast · 줄 머리 부르는 말 · 컷 나오는 사람 · 제품 자리 「출연 짝대로」 · 4명 한도 흐림 · 한 사람 + 사진 셋 = 잠금 문구).

    - 1220 엔진 비교(Harold 「비교 만들어」 · U1 ⑤ 대본 · 참조 셋 그대로 · 웹 크레딧 345 = 해피완 1080p 60 + 시드댄스 시안 45 + 1080p 올리기 240): 컷 경계 = 해피완 3.7 · 7.9 · 12.7(계획 3.6 · 7.8 · 12.6 · ±0.1초) / 시드댄스 5.8 · 8.9 · 12.1(첫 컷 +2.2초 · 첫 대사 3.4초에야 시작) · 마지막 컷 소리 = 해피완 -30dB 넘는 구간 0 / 시드댄스 14.2 · 14.8초 두 번 · 화질 = 둘 다 1080×1920 · 눈으로 비슷(코트 묶는 띠 · 가방 둘 다 맞음) · 생성 시간 = 해피완 약 12분 / 시드댄스 시안 약 5분 + 올리기 약 4분 · 파일 크기 = 해피완 46.8MB(받기 상한 CF_DOWNLOAD_MAX_BYTES 60MB 에 가까움 · 기록) / 시드댄스 8.5MB · 결론 = 해피완 유지(컷 · 대사 자리 · 값 285 → 60). 파일 = Downloads\엔진비교_{해피완 · 시드댄스}_1080p_1220.mp4 · 한국어 대사 정확도 = Harold 귀 확인.
