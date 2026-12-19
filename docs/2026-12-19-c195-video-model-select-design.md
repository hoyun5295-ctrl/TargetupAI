# C195 영상 모델 고르기 설계서(모델 17명 · 고른 모델로 CF · Team 한빛이 캠페인에 맞게 고름)

- 작성 2026-12-19 · 범위 = 한줄로(TargetUp) + Team 한줄로(Harold 「범위는 한줄로 및 팀한줄로까지야」)
- 선행 = C182 영상 스튜디오(`docs/2026-12-08-c182-video-studio-design.md`) · 모델 사진 = 다운로드 「영상 스튜디오 모델」 16폴더 `완성\` (1219 점검 끝)
- 진행 = 회의 기록 → 설계서 → 설계 Codex 리뷰 닫힘 → 구현 → 구현 Codex 리뷰 닫힘 → 보고(Harold 「구현까지 마무리하고 보고해」)

## 0. 접수 원문 · 축 대조표

| # | Harold 원문 | 축 | 이 축이 없으면 닫히는가 |
|---|---|---|---|
| 1 | 「영상스튜디오에 모델을 선택하고 그 모델을 참고자료로 해서 제품이나 이런거 영상을 만들려는거야」 | A 모델 표 · B 고른 모델로 제작(시트 · 엔진 글 · 검사) | A 없으면 고를 것이 없음 · B 없으면 골라도 Ms.한줄로 나옴 = 안 닫힘 |
| 2 | 「영상스튜디오에서 모델을 클릭하고 이 모델로 생성을 누른다음에 하면 그 모델을 기준으로 제작되어야하는거야」 | C 한줄로 화면(모델 창 → 이 모델로 만들기 → 시안 · 완성까지 그 모델) | C 없으면 고르는 자리가 없음 = 안 닫힘 |
| 3 | 「그 모델들에 대한 내용을 영상에이전트 담당 팀한줄로 Agent 가 꿰고있고 고객사에서 원하는 캠페인에 맞는 모델을 골라서 해야한다는거라구」 | D Team 한빛(모델 표를 자료로 받음 · 의뢰서에 모델과 까닭 · 서랍에서 바꿈) | D 없으면 Team 은 늘 Ms.한줄 = 안 닫힘 |
| 4 | 「각각 … 모델 생성해올테니 … 완성폴더를 만들어 거기에 제작해서 넣으라고」(1219 앞 대화) | E 자산(완성 폴더 16장 → 엔진 시트 · 카드 · 보기 그림) | E 없으면 A 가 빈 표 = 안 닫힘 |

빠진 축 0. 축 A ~ E 가 모두 이 설계 안에 있다.

### 0-1 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0

| 길 | 바뀌는가 | 근거 |
|---|---|---|
| 발송 · 정산 · 결과 · 스팸 · 변수 치환 | 0 | 바뀌는 파일에 campaigns.ts · spam-filter.ts · messageUtils.ts · results.ts · billing.ts 없음(§4 영향표) |
| 영상 스튜디오 문 | 0 | `/video-studio` · `/image-studio/shorts-cf` = 요금제 문 video-studio 그대로(App.tsx PlanGate) · 미가입 회사는 지금처럼 문 안내 |
| 단가 | 0 | 시안 50 · 완성 150 그대로(CF_PRICE_KEY 안 건드림) |
| DB | 0 | DDL 0 · 모델 id 는 이미 있는 `ai_video_jobs.brief jsonb` 안 키 하나(배포 원장 C179-DDL-3) |

### 0-2 기본 모델(Ms.한줄) = 엔진에 가는 글자 그대로

모델을 고르지 않았거나 Ms.한줄을 고른 일은 지금과 같은 글이 엔진에 간다. 기계 증거 = 지금 고정 시험 셋이 그대로 통과한다.

- `c182-video-studio-1208.test.ts:176` 대본 시스템 글 해시 `e7fcc06f…`
- 같은 파일 `:207` 프롬프트 시스템 글 해시 `9a188b7f…` · `:208` 목소리 글 해시 `0271fbb1…`
- `video-cf-1207.test.ts:190` 오디오 절 머리 글자

## 1. 역할 회의 기록(COLLAB §1 · 주재자가 역할마다 직접 순차)

에이전트 소환은 harold-guard 훅이 막았다(「에이전트·워크플로는 Harold님이 「발동」으로 시작한 요청의 턴에만 허용됩니다」 · 발동 말이 든 메시지 뒤에 새 메시지가 옴). 그래서 주재자가 §1-2 역할 정의와 §1-4 정독 대상을 그대로 지키며 역할마다 따로 썼다. 리드 = 디자이너(소환표 「시각 · 고객 산출물(영상)」) · 엔진 배선이 커서 백엔드 개발자를 더했다.

### 1-1 디자이너(리드)

1. **제안** = 영상 스튜디오 첫 화면에 「모델」 큰 카드 하나를 가운데 칸에 둔다(얼굴 여섯 장이 천천히 바뀜). 누르면 모델 창 = 나이대 칸(전체 · 20 ~ 30대 · 10대 학생 · 어린이 · 40 ~ 50대 · 60대 이상) + 얼굴 카드 여러 열. 카드를 누르면 기준 시트 전체(전신 · 가슴 위)와 이름 · 한 줄 소개 · 어울리는 업종. 큰 단추 하나 「이 모델로 만들기」. 만들기 단계 맨 위에는 고른 모델 얼굴과 「바꾸기」.
   검토한 대안 = (가) 만들기 마법사 안에 모델 칸만 두기 = Harold 원문 「모델을 클릭하고」와 다름(모델이 먼저) · 버림 (나) 모델마다 예시 영상 = 모델 16명 × 예시 5편 = 유료 생성 80번 · 지금 버림(§9 추가 과제).
2. **위험** = 예시 영상은 모두 Ms.한줄이다. 세라를 고른 뒤 Ms.한줄 예시를 보면 「세라로 안 나오나」 오해. 막은 형태 = 모델이 Ms.한줄이 아니면 예시 재생 자리에 「예시 영상은 Ms.한줄이에요 · 만들 영상은 세라로 나와요」 한 줄. 또 세라 ↔ 지안 · 도윤 ↔ 지호가 닮음 = 카드에 나이 · 분위기 이름표를 늘 보인다.
3. **근거** = `VideoStudioPage.tsx` 허브 `mh mh-video mh-hub mh-two`(두 칸) · `make-hub.css:17` 세 칸 틀(`tpl mid mine`)이 이미 있음 · `make-hub.css:662` 카드 여러 열 `.mh-grid6`.
4. **토론** = 프론트 의견(공용 부품 하나)에 동의. PM 의 「모델 → 예시 고르기 → 만들기」 순서에 동의(예시가 콘셉트 · 컷 틀이라 빼면 마법사가 못 돎).
5. **Harold님께 여쭐 것** = 없음.

### 1-2 프론트엔드 개발자

1. **제안** = 모델 얼굴 격자 부품 하나(`components/make/hub/CfModelGrid.tsx`)를 영상 스튜디오 모델 창 · 숏츠 CF 직접 쓰기 화면이 같이 쓴다. 모델 목록은 서버 견적 `form.models` 하나만 읽는다(화면에 모델 표 0). 고른 모델은 `brief.model` 로 대본 짜기 · 시안 요청에 그대로 실린다. 「다시 만들기」(`again`)는 그 일의 `brief.model` 을 이어받는다.
2. **위험** = 그림 17장 × 큰 원본 = 느림. 막은 형태 = 카드 그림은 가슴 위 칸만 잘라 작게 만든 파일(폭 480)을 따로 두고, 원본 시트는 상세 창에서만(폭 1400 보기 그림). 주소에 해시 앞 8자 `?v=` 를 붙여 오래 캐시.
3. **근거** = `lib/video-cf.ts:9 · :18 · :30`(CfBrief · CfQuote) · `VideoStudioPage.tsx:297`(makePlan 이 brief 를 짬) · `ShortsCfPage.tsx:85`(같은 견적을 읽음).
4. **토론** = 디자이너 안에 동의. 백엔드의 「모르는 모델 id = 거절」에 동의(화면은 표에 있는 id 만 보냄).
5. **여쭐 것** = 없음.

### 1-3 백엔드 개발자

1. **제안** = 모델 표 CT 새 파일 `utils/video-cf-models.ts`(순수 자료 + 자산 해시 검사). 엔진 글 다섯 자리(대본 시스템 글의 진행자 줄 · 프롬프트 시스템 글의 진행자 · 대명사 · 조립의 참조 문장 · 말투 · 목소리 · 손 · 입은 상품 문장)가 모두 이 표의 그 모델 칸을 읽는다. 기본 모델 칸 = 지금 상수 글자 그대로. 시안 걸음은 그 모델 시트를 올리고, 화면 검사(C-5)는 같은 시트와 대조한다. 모델은 시안 일의 brief 에 남아 완성 일도 같은 모델(완성 = 부모 brief · `video-cf-jobs.ts:460`).
2. **위험** = (가) 남자 · 아이 모델에 「she · her」가 남으면 엔진이 여자로 그린다. 막은 형태 = 대명사 묶음(she/he · her/his · her/him)을 모델 칸에 두고 영어 글 자리마다 끼움 + 시험 = 남자 모델 프롬프트에 she · her 0. (나) 레시피 옷이 「금 귀걸이」 = 남자 · 아이에 맞지 않음. 막은 형태 = 레시피마다 사람 갈래(여자 · 남자 · 여자아이 · 남자아이) 옷 줄. (다) 미성년 모델 × 피부과. 막은 형태 = 의뢰 읽기에서 거절(서버가 진실 · 화면 · Team 공통).
3. **근거** = `video-cf.ts:94`(readCfBrief 가 아는 칸만 새로 짬 = model 을 넣지 않으면 조용히 버려짐) · `:458 · :471 · :549 · :551 · :554 · :556 · :558 · :573 · :633 · :634` · `video-cf-jobs.ts:374 · :484` · `video-cf-tools.ts:241`.
4. **토론** = 디자이너의 카드 · 보기 그림 분리에 동의(서버가 파일 셋을 둠). 프론트의 견적 하나에 동의.
5. **여쭐 것** = 없음.

### 1-4 PM

1. **실행 계획** = ① 자산(완성 16장 → 시트 · 카드 · 보기 그림 · 해시) ② 모델 표 CT ③ 엔진 배선 + 시험(기본 글자 그대로 · 모델마다 대명사 · 시트) ④ 그림 길 · 견적 form ⑤ 한줄로 화면 ⑥ Team 한빛 · 서랍 · 그림 길 ⑦ 배포 = 한줄로 먼저 → Team(거꾸로 와도 안전 · §8).
2. **위험** = 새 모델의 실제 영상(목소리 · 아이 얼굴 · 세라 시트 검열)은 돈을 써야 안다. 막은 형태 = 엔진을 켤 때 갈래마다 가장 싼 시안 한 편씩(§7) · 첫 실패에서 멈춤.
3. **근거** = 메모리 「유료 생성 = 가장 싼 단계로 방법 실측 먼저」.
4. **토론** = 세 전문가 안을 위 순서 하나로 묶음.
5. **Harold님께 여쭐 것**(답 없이 기본값으로 진행 · 보고에 밝힘) = ① 10대 · 어린이 모델을 뷰티 CF 에 써도 되는가 → 기본 = 됨(피부과만 막음) ② 모델 이름(세라 · 도윤 …)을 화면에 그대로 보이는가 → 기본 = 그대로.

### 1-5 부사장 조율 보고서

1. **한 줄 결론** = 모델 17명을 서버 표 하나로 두고, 한줄로 화면과 Team 한빛이 같은 표에서 고르며, 고른 모델의 사진과 말투가 시안부터 완성까지 그대로 엔진에 간다.
2. **합의된 것** = 모델 표 = 서버 한 곳 · 기본 = Ms.한줄 글자 그대로 · 화면 순서 = 모델 → 예시 → 만들기 · 피부과 = 미성년 모델 막음 · DB 변경 0 · 단가 그대로.
3. **갈린 것** = 모델마다 예시 영상을 만들지(디자이너 처음 안) → 접음. 까닭 = 유료 생성 80번 · 새 모델 실측 전에 만들면 크레딧을 날릴 수 있음.
4. **깨지는 곳 + 막은 형태** = (가) 엔진이 세라 시트(깊은 목선)를 검열로 막을 수 있음 → 막히면 시안이 0크레딧으로 끝나고(CF_ENGINE_BLOCKED · 지금 동작) 안내 글이 나옴 · 사진만 바꾸면 됨(코드 0) (나) 아이 · 어르신 목소리가 엔진에서 안 나올 수 있음 → 실측 전까지 미검증 표기 (다) 닮은 쌍 → 이름표.
5. **Harold님이 정하실 것** = 없음(PM 질문 둘은 기본값으로 진행하고 보고에 적음).

## 2. 지금 코드(흐름 표 · 소스에서 읽은 이음매)

### 2-1 한줄로 화면 · 엔진

| # | 자리 | 파일:줄 | 지금 | 모델이 닿는 값 |
|---|---|---|---|---|
| 1 | 견적 form | `utils/video-cf.ts:85` cfFormOf | 업종 · 칸 상한 · 컷 꼴 | `models` · `modelGroups` 더함 |
| 2 | 의뢰 읽기 | `utils/video-cf.ts:94` readCfBrief | 아는 칸만 새 객체로 짬 | `model` 칸(모르는 id = 거절 · 미성년 × 피부과 = 거절) |
| 3 | 대본 짜기 | `utils/video-cf.ts:505` planCf · 시스템 글 `:458` · 레시피 `:471` | 「진행자는 늘 Ms.한줄 한 사람이다」 | 진행자 줄 = 그 모델 |
| 4 | 레시피 조립 | `utils/video-cf.ts:494` assembleRecipePlan · 재료 `:513` | 옷 = recipe.frame.outfit(여자 옷 · 금 귀걸이) | 사람 갈래 옷 줄 |
| 5 | 프롬프트 시스템 글 | `utils/video-cf.ts:573` cfPromptSystem | 20대 여성 · she · her 예시 | 그 모델 사람 · 대명사 |
| 6 | 조립 | `utils/video-cf.ts:624` buildCfPrompt · `:549 · :551 · :554 · :556 · :558 · :633 · :634` | 참조 문장 · 손 · 말투 · 입은 상품 · 목소리 · 「her lips · her smile」 | 모두 그 모델 칸 |
| 7 | 레시피 장소 | `utils/video-cf-recipes.ts:107` food-ohudam pins.static | 「around her」 | 자리표로 바꿔 조립 때 끼움 |
| 8 | 시안 판정 | `utils/video-cf.ts:437` judgeCfDraft | readCfBrief → readCfPlan | 2번 그대로 탐 |
| 9 | 접수 | `utils/video-cf-jobs.ts:154` admitVideoJob · INSERT `:195-198` | brief jsonb 저장 | 시트 자산 확인 · model 은 brief 안에 저장 |
| 10 | 시안 걸음 | `utils/video-cf-jobs.ts:372 · :374` | Ms.한줄 시트 올림 | 그 모델 시트 · mime |
| 11 | 검사 | `utils/video-cf-jobs.ts:467` runCfGates · `:484` · `utils/video-cf-tools.ts:240-247` | 화면 판정 = Ms.한줄 시트와 대조 | 그 모델 시트 |
| 12 | 완성 | `utils/video-cf-jobs.ts:460` briefOf | 부모 brief | 모델 = 시안 그대로(고칠 것 0) |
| 13 | 준비 | `utils/video-cf-jobs.ts:84` | 시트 · 표시 해시 | 그대로(기본 모델 시트) |
| 14 | 견적 길 | `routes/video-cf.ts:47-65` | 인증 뒤 | 그대로(form 이 모델을 실음) |
| 15 | 그림 길 | 없음 | | 새 공개 길(§3-6) |
| 16 | 화면 | `lib/video-cf.ts` · `pages/VideoStudioPage.tsx` · `pages/ShortsCfPage.tsx` | 모델 0 | 모델 창 · 고르기 · 표시 |
| 17 | 숏츠 CF 고치기 | `pages/ShortsCfPage.tsx:190-192` loadIntoEditor · `:375` 업종 칸 | 저장된 brief(recipeId 포함) · plan 을 그대로 편집 칸에 · 업종을 바꿔도 recipeId 가 남음(예시 틀 그대로 쓰임) | 지금 그대로 · 모델을 바꾼 뒤 옛 plan = 잠금 깃발(§3-2b) · 미성년 × 피부과 장면 = 의뢰 · 예시 업종 둘 다 봄(Codex 설계 1R #1 · #2 · 3R) |
| 18 | 판정 깃발 | `utils/video-cf.ts:434` cfFlagsOf(plan · check · draft 공통) | 대본 · 컷 규칙 | plan 을 짠 모델 ≠ 의뢰 모델 = 잠금 깃발(§3-2b) |

### 2-2 Team 한줄로

| # | 자리 | 파일:줄 | 지금 | 모델이 닿는 값 |
|---|---|---|---|---|
| T1 | 다리 견적 | 한줄로 `utils/team-produce.ts:704` `form: cfFormOf()` | 업종 · 상한 | 1번 그대로 실림(코드 0) |
| T2 | 칸 꼴 읽기 | Team `server/src/ct/video.ts:82 · :92` CfForm · cfFormOf | 업종 · 상한 · 컷 | `models` 읽기 |
| T3 | 한빛 자료 | `ct/video.ts:220` videoBundle | 업종 표 · 단가 · 사진 · 만들기 | 「모델 표」 |
| T4 | 한빛 꼴 줄 | `ct/video.ts:37` VIDEO_SHAPES.cf_brief | 모델 칸 0 | `model` 칸 + 뜻 줄 |
| T5 | 한빛 답 거르기 | `ct/video.ts:262` normalizeVideo cf_brief | | 표에 있는 id 만 · 미성년 × 피부과 = 비움 |
| T6 | 한빛 마스터 글 | `ct/ai.ts:167 · :176` | 「진행자는 늘 Ms.한줄」 · 「진행자 바꾸기」 금지 | [모델] 규칙 |
| T7 | 서랍 | `web/src/ops/VideoPanel.tsx:22 · :43 · :58 · :358-379` | 모델 0 | 모델 고르기 · 한빛 추천 까닭 |
| T8 | 짜기 · 판정 · 준비 | `ct/video.ts:355 · :366 · :393` briefOf(`:377` = 객체 그대로 · 키 거르기 0) | brief 그대로 다리로 | 코드 0(model 이 그대로 감) |
| T9 | 시안 접수 | 한줄로 `utils/team-produce.ts:409` judgeCfDraft → admitVideoJob | | 2 · 9번 그대로 탐 |
| T10 | 다시 열기 | `ct/video.ts:342` lastDraftOf | 그 시도의 brief | model 이 이어짐(코드 0) |
| T11 | 그림 길 | Team `app.ts:589` 템플릿 예시 프록시 · `ct/bridge.ts:214` | | 같은 꼴 모델 그림 프록시 |
| T12 | 한빛 고치기 자료 | `ct/video.ts:167-190` videoDraftSpec cf_revise(재료 = 화면이 보낸 brief · plan · `VideoPanel.tsx:326 · :455`) | 한빛에게 plan · 걸린 칸만 | 고른 모델 줄을 자료에 더함(Codex 설계 1R #4) |

### 2-3 값 범위 · 그리는 화면(두 축)

- **값 범위(brief.model)** = 없음 · 빈 글 · null(= 기본) / 표의 17개 id / 표에 없는 글 · 숫자 · 객체(= 거절 · 칸 `model`) / 미성년 id × 업종 clinic(= 거절) / 예전 일(brief 에 model 키 없음 = 기본).
- **그리는 화면** = 영상 스튜디오 허브 · 모델 창 · 모델 상세 · 예시 목록 · 예시 보기 · 만들기 · 대본 확인 · 일 보기 · 내 영상 목록 · 숏츠 CF 직접 쓰기 · Team 서랍 · Team 한빛 의뢰서 판.

## 3. 설계

### 3-1 모델 표 CT `utils/video-cf-models.ts`(새 파일 · 순수 자료 + 자산 검사)

```ts
export type CfModelBand = 'young' | 'teen' | 'kid' | 'middle' | 'senior';
export const CF_MODEL_BANDS: Record<CfModelBand, string> = { young: '20 ~ 30대', teen: '10대 학생', kid: '어린이', middle: '40 ~ 50대', senior: '60대 이상' };
export interface CfAsset { file: string; sha256: string; mime: 'image/png' | 'image/jpeg' }
export interface CfModel {
  id: string; name: string; tag: string; band: CfModelBand; minor: boolean;
  noun: 'woman' | 'man' | 'girl' | 'boy';          // 영어 글의 사람 낱말 · 레시피 옷 갈래
  fits: CfIndustry[]; note: string;                  // 어울리는 업종(권장 · 막지 않음) · 한빛 · 카드 한 줄
  planPerson: string;                                // 대본 시스템 글 「진행자는 늘 ○ 한 사람이다」의 ○
  promptPerson: string;                              // 'one Korean woman in her twenties'
  sheetSentence: string;                             // 조립 References 문장(얼굴 · 머리 · 체형 · 옷 · 배경 무시)
  voice: string;                                     // 목소리 앞 두 문장(한국어)
  tone: string;                                      // Narrative 뒤 말투(영어)
  sheet: CfAsset; card: CfAsset; view: CfAsset;
}
export const CF_DEFAULT_MODEL_ID = 'ms-hanjul';
export const CF_MODELS: readonly CfModel[];          // 17개 · 첫째 = ms-hanjul
export function cfModelOf(id: unknown): CfModel;     // 표에 없음 · 빈칸 = 기본
export function findCfModel(id: unknown): CfModel | null;
export const cfPronouns = (m) => ({ sub, Sub, obj, pos, Pos });   // she/he · her/him · her/his
export function cfAssetOk(asset): boolean;           // video-cf-tools.ts 에서 옮겨 옴(그대로 · tools 는 다시 내보냄)
```

- 의존 = `fs · path · crypto` + `CfIndustry` 타입만(video-cf.ts · tools 를 import 하지 않음 · 순환 0).
- **기본 모델 칸 = 지금 상수 글자 그대로**: planPerson `Ms.한줄` · promptPerson `one Korean woman in her twenties` · sheetSentence = 지금 `CF_SHEET_SENTENCE` · tone = 지금 `CF_TONE` · voice = 지금 cfVoice 앞 두 문장 · sheet = 지금 `ms-hanjul-sheet-v1.png`(해시 그대로).
- `video-cf.ts` 의 `CF_SHEET_SENTENCE · CF_TONE · CF_VOICE` 와 tools 의 `CF_SHEET` = 기본 모델 칸을 가리키는 이름으로 남긴다(지금 import 하는 곳 · 시험 그대로).

모델 17명(사람 = 영어 낱말 · 업종 = 권장):

| id | 이름 | 띠 | 미성년 | 사람 | 어울리는 업종 | 카드 한 줄 |
|---|---|---|---|---|---|---|
| ms-hanjul | Ms.한줄 | 20 ~ 30대 | | woman | 전부 | 한줄로 대표 진행자 · 단발 · 다정한 20대 |
| sera | 세라 | 20 ~ 30대 | | woman | 뷰티 · 의류 | 도도하고 세련된 20대 후반 · 175cm 모델 |
| doyun | 도윤 | 20 ~ 30대 | | man | 뷰티 · 의류 · 커머스 · 피부과 | 부드럽고 순한 20대 후반 남성 |
| taehyun | 태현 | 20 ~ 30대 | | man | 의류 · 뷰티 · 커머스 | 탄탄한 186cm 30대 초반 모델 |
| jian | 지안 | 20 ~ 30대 | | woman | 뷰티 · 의류 | 단정하고 세련된 20대 후반 |
| yujin | 유진 | 20 ~ 30대 | | woman | 뷰티 · 의류 · 요식업 | 밝은 22살 대학생 |
| junseo | 준서 | 20 ~ 30대 | | man | 의류 · 요식업 · 커머스 | 스트릿 캐주얼 22살 |
| boram | 보람 | 20 ~ 30대 | | woman | 의류 · 뷰티 · 커머스 | 33살 · 플러스 사이즈 77 |
| jiho | 지호 | 10대 학생 | 예 | boy | 의류 · 요식업 · 커머스 | 17살 고등학생 남학생 |
| seoyeon | 서연 | 10대 학생 | 예 | girl | 뷰티 · 의류 · 요식업 · 커머스 | 17살 고등학생 여학생 |
| siwoo | 시우 | 어린이 | 예 | boy | 요식업 · 커머스 · 의류 | 10살 남자아이 |
| haeun | 하은 | 어린이 | 예 | girl | 요식업 · 커머스 · 의류 | 10살 여자아이 |
| hyungjun | 형준 | 40 ~ 50대 | | man | 요식업 | 45살 셰프 · 사장님 |
| mikyung | 미경 | 40 ~ 50대 | | woman | 요식업 · 커머스 · 뷰티 · 피부과 | 48살 어머니 |
| junghoon | 정훈 | 40 ~ 50대 | | man | 요식업 · 커머스 · 의류 · 피부과 | 52살 아버지 |
| youngsook | 영숙 | 60대 이상 | | woman | 요식업 · 커머스 · 피부과 | 68살 할머니 |
| gilsu | 길수 | 60대 이상 | | man | 요식업 · 커머스 | 72살 할아버지 |

- 새 모델 sheetSentence 꼴 = 「the {noun} is exactly the person in the two-view reference sheet, with the same face, the same facial features, {머리} and {체형}. Use that sheet only for {pos} face, hair and build; ignore its outfit and its background.」 머리 · 체형 = 그 폴더 `프롬프트.md` 의 머리 · 체형 줄을 영어로(큰따옴표 · 숫자 0).
- 새 모델 voice = 「{그녀는|그는} {나이 · 결} 한국 {여성|남성|여자아이|남자아이} 목소리로 말한다. 서울 표준어를 쓰는 한국 사람의 자연스러운 억양과 또렷한 발음, {말투}, 서두르지 않는 자연스러운 속도로 말한다.」
- 목소리 끝 문장 = 「소리는 {그녀|그}의 목소리와 {공간음}뿐이고 음악과 효과음은 없다.」(기본 = 지금 글자 그대로)

### 3-2 의뢰 칸 `brief.model`

- `CfBrief.model?: string` 하나 더함.
- 업종 읽기(video-cf.ts:105) = 문자열이고 CF_INDUSTRIES 키일 때만(Codex 설계 4R #1 · 지금 hasOwnProperty 는 배열 `["clinic"]` 을 키 글로 바꿔 통과시킨다 · 고친 뒤 = 업종 칸 거절 「업종을 골라 주세요.」). 그래서 brief.industry 는 늘 키 문자열이고 아래 미성년 판정의 `=== 'clinic'` 이 그 값을 그대로 본다. 정상 화면 · Team 은 늘 문자열을 보낸다(영향 0).
- `readCfBrief`(video-cf.ts:94) 끝, recipeId 다음:
  - 값 없음 · null · 빈 글 = 칸을 두지 않음(= 기본 · 지금 일 · 옛 화면 · 옛 Team 그대로).
  - 표에 없는 값 = `{ field: 'model', message: '모델을 다시 골라 주세요.' }`.
  - 미성년 모델 × 피부과 장면 = `{ field: 'model', message: '피부과 영상에는 10대 · 어린이 모델을 쓸 수 없어요.' }`. 피부과 장면 = `brief.industry === 'clinic'` 이거나 `recipeOf(recipeId)?.industry === 'clinic'`(Codex 설계 1R #1 · 3R 구조 수정 · 판정 자리 = readCfBrief 한 곳).
  - 그 밖 = `brief.model = id`.
- recipeId 처리 = 지금 그대로(표에 있으면 그대로 · 없으면 거절). 예시 업종과 의뢰 업종이 어긋나도 지금처럼 그 예시 틀을 쓴다(숏츠 CF 「고치기」로 생길 수 있는 쌍 · 지금 동작 그대로 · 화면 고침 0).
  - 왜 이렇게 닫았나(3R) = 1R 은 어긋난 쌍을 거절, 2R 은 예시를 떼는 처방이었다. 둘 다 화면이 든 의뢰와 서버가 읽는 의뢰를 다른 순간에 어긋나게 해 같은 부류가 세 번 나왔다. 지킬 것은 「미성년 모델이 피부과 장면에 나오지 않는다」 하나라, 그 판정이 장면을 정하는 두 값(의뢰 업종 · 예시 업종)을 모두 보게 하고 어긋남 처리는 둘 다 지웠다.
- 화면 · Team · 직접 호출이 모두 이 함수 하나를 지난다(plan · check · draft 길 · Team 다리 `team-produce.ts:409`).

### 3-2b 대본은 짠 모델에 묶임(Codex 설계 1R #2)

- 대본 · 컷(plan)의 의상 · 동작은 짤 때의 모델에 맞춰 쓰인다(레시피 옷 갈래 · 대본 AI 진행자 줄). 모델만 바꾸고 옛 plan 을 다시 판정 · 접수하면 옛 모델의 옷(예: 금 귀걸이)이 새 모델 영상으로 간다.
- `CfPlan.model?: string` = 그 plan 을 짠 모델 id. planCf 가 짠 plan 에 넣는다(기본 모델이면 넣지 않음 = 지금 plan 글자 그대로). readCfPlan 은 표에 있는 id 만 그대로 둔다(없거나 모르는 값 = 칸 없음).
- `cfFlagsOf`(video-cf.ts:434 · plan · check · draft 가 같이 부름)에 깃발 하나: `cfModelOf(plan.model).id !== cfModelOf(brief.model).id` = `{ field: 'plan', code: 'PLAN_MODEL', message: '모델을 바꿨어요. 대본 · 컷을 다시 짜 주세요.', lock: true }`. 잠금이라 judgeCfDraft 가 CF_PLAN_LOCKED 로 막는다(화면 · Team 다리 같은 판정).
- 모델이 같으면 깃발 0(기본 모델 일 = 지금 깃발 그대로).
- 예전 plan(model 칸 없음) = 기본 모델로 짠 것(배포 전에는 Ms.한줄뿐) → 기본 모델 의뢰와 맞음.
- 화면 = 숏츠 CF · Team 서랍은 지금 깃발 그리기 그대로(잠금 깃발 = 다시 짜기 안내). 영상 스튜디오는 모델을 「만들기」 단계에서만 바꾸고 그 단계는 plan 을 비운다(`openMake` · `again` 지금 동작).

### 3-3 엔진 글(모델 하나를 받아 짜는 함수 · 기본 = 지금 상수)

| 자리 | 바꾸는 꼴 | 기본 결과 |
|---|---|---|
| 대본 시스템 글 | `cfPlanSystem(m)` = 지금 글의 「Ms.한줄」 자리에 `m.planPerson` · `CF_PLAN_SYSTEM = cfPlanSystem(기본)` | 해시 `e7fcc06f…` 그대로 |
| 레시피 대본 글 | `cfPlanRecipeSystem(m)` 같은 꼴 · `CF_PLAN_RECIPE_SYSTEM = cfPlanRecipeSystem(기본)` | 글자 그대로 |
| planCf | `basePrompt = recipe ? cfPlanRecipeSystem(m) : cfPlanSystem(m)` · m = `cfModelOf(brief.model)` | 기본 = 지금 상수와 같은 글 |
| 프롬프트 시스템 글 | `cfPromptSystem(pinned, m)` · 첫 줄 사람 = `m.promptPerson` · 대명사 = cfPronouns(m) · narrative 예시 대명사 | `CF_PROMPT_SYSTEM` 해시 `9a188b7f…` 그대로 |
| writeCfPrompt | `input.model?`(CfModel) 받음 · 시스템 글 · 조립에 넘김 · 없으면 기본 모델(지금 직접 부르는 시험 `c182 :196 · :212` · `1207 :244 · :247` 그대로) | 기본 = 지금 글 |
| buildCfPrompt | opts.model · refs = `m.sheetSentence` · Narrative 뒤 = `m.tone` · 손 = `cfHandsRule(noun, surface, p)` · 입은 상품 = `cfWornRule(noun, p)` · 마지막 컷 · 말 없는 컷의 lips · smile 대명사 · 오디오 = `cfVoice(ambience, m)` | 기본 = 지금 글자 |
| cfVoice | `cfVoice(ambience?, m = 기본)` = `${m.voice} 소리는 ${그녀|그}의 목소리와 ${ambience}뿐이고 음악과 효과음은 없다.` | `CF_VOICE` 해시 `0271fbb1…` 그대로 |
| 레시피 static 자리표 | food-ohudam 「around her」 → 「around {obj}」 · `cfRecipePins(recipe, m?)`(video-cf-recipes.ts · 자리표를 모델 대명사로 채운 pins) · writeCfPrompt 가 pins 대신 이 함수 결과를 씀 | 기본 = 「around her」 그대로 |

- 기계 판정(`checkCfPromptParts` · `PERSON_RE` · `cfLineCheck`)은 그대로. 모델 문장 · 목소리 · 말투에 큰따옴표 · 숫자 0(대사 대조가 따옴표 수를 센다 · 시험으로 막음).
- 화면 판정 글 `CF_FRAME_SYSTEM`(video-cf.ts:834)은 이미 성별 낱말이 없다(「진행자 얼굴이 시트의 사람과 다른 사람」) = 그대로.

### 3-4 레시피 × 모델(옷 줄)

- `CfRecipe.frame.outfitBy: { man: string; girl: string; boy: string }` 를 레시피 다섯에 더함(여자 = 지금 `frame.outfit` 그대로).
- `cfRecipeOutfit(recipe, m)` = woman → `frame.outfit` · 그 밖 → `frame.outfitBy[m.noun]`(video-cf-recipes.ts · 소유 함수 하나).
- planCf 재료 `틀.의상`(video-cf.ts:513)과 assembleRecipePlan 의 outfit(`:498`)이 이 함수 하나를 부른다.
- 갈래 옷 줄 = 지금 옷의 색 · 결을 그대로 두고 귀걸이를 뺀 꼴(예 결온 남자 = 「크림색 얇은 니트 크루넥 스웨터 · 베이지 면바지」). 소요웨어(입는 상품) = 「상품 사진의 옷 · …」 머리를 그대로 둠(§3-4 C182 계약 · 입는 상품 판정).

### 3-5 시트 · 접수 · 검사

- `admitVideoJob`(video-cf-jobs.ts:154) 시안 갈래 = 잔액 문 앞에서 `cfAssetOk(cfModelOf(input.brief?.model).sheet)` 아님 = `VideoCfError(403, 'VIDEO_NOT_READY', VIDEO_MSG.NOT_READY)`(차감 0 · 화면 · Team 같은 문).
- `stepVideoJob`(:374) = `const m = cfModelOf(brief.model)` → `engineUpload(cfg, readFile(CF_ASSET_DIR/m.sheet.file), m.sheet.mime)` · writeCfPrompt 에 `model: m`.
- `runCfGates`(:484) = `judgeFramesAI(frames, companyId, { worn, sheet: cfModelOf(brief.model).sheet })`.
- `judgeFramesAI`(tools:240) = `opts.sheet` 필수(기본값 두지 않음 · 부르는 곳 하나) · 그 시트 파일 · mime 으로 첫 그림.
- 완성 일 = 부모 brief(briefOf) → 같은 모델 시트로 검사(once 완성은 검사 결과를 부모에서 이어받음 · 지금 동작).

### 3-6 공개 그림 길 · 견적 form

- `GET /api/video-cf/models/:id/:kind`(kind = card · view) · `videoCfRouter.use(authenticate)`(routes/video-cf.ts:40) **앞**에 둔다(템플릿 예시 길 `routes/image-studio.ts:66` 과 같은 꼴 · `<img src>` 는 인증 머리가 없음).
  - id = `findCfModel` 으로만(경로 조립 = 표의 파일 이름 · 임의 경로 0) · kind 둘 밖 = 404 · 자산 해시 아님 = 404.
  - `Content-Type: image/jpeg` · `?v=` 있으면 `public, max-age=31536000, immutable` · 없으면 `public, max-age=3600`.
  - 숨길 것 없음 = 우리 모델 그림뿐(엔진 문장 · 목소리 글은 길에 없음).
- `cfFormOf()` 에 더함: `models: [{ id, name, tag, band, minor, fits, note, isDefault, v }]`(v = card 해시 앞 8자) · `modelBands: CF_MODEL_BANDS`. 자산 해시가 맞는 모델만 싣는다(cfAssetOk · 캐시).
  - 엔진 문장(planPerson · promptPerson · sheetSentence · voice · tone) · 파일 이름은 싣지 않는다(시험).

### 3-7 한줄로 화면

- `lib/video-cf.ts` = `CfBrief.model?` · `CfModelCard` 형 · `CfQuote.form.models · modelBands` · `cfModelImg(m, kind)` = `/api/video-cf/models/${id}/${kind}?v=${v}`.
- 공용 부품 `components/make/hub/CfModelGrid.tsx` = 얼굴 카드 격자(여러 열 · 카드 = 가슴 위 그림 3:4 · 이름 · 띠 · 한 줄) · 고른 카드 표시 · 키보드 · 포커스 테두리.
- `VideoStudioPage.tsx`
  - 허브 = 세 칸(`mh-hub` 기본 틀 tpl · mid · mine) · 가운데 = 모델 큰 카드(얼굴 여섯 · 5초마다 하나씩 바뀜 · 줄임 움직임 = 멈춤 · 「모델 17명」 칩 · 「얼굴을 보고 골라 그 모델로 CF를 만들어요」).
  - 단계 둘 더함 = `models`(모델 창: 띠 칸 ZoneSegmented 전체 · 다섯 띠 + CfModelGrid) · `model`(상세: 보기 그림 전체 · 이름 · 한 줄 · 어울리는 업종 칩 · 「이 모델로 만들기」 · 「다른 모델 보기」).
  - 「이 모델로 만들기」 = 모델 고정 → `list`(예시 목록 · 그 모델에 어울리는 업종 예시를 앞으로 · 머리에 「세라로 만들어요 · 바꾸기」).
  - 만들기 단계 맨 위 = 고른 모델 얼굴 · 이름 · 「바꾸기」(누르면 모델 창 · 고르면 만들기로 돌아옴 · 적은 칸 그대로).
  - 예시 보기 · 만들기의 예시 영상 자리 = 모델이 기본이 아니면 「예시 영상은 Ms.한줄이에요 · 만들 영상은 ○○로 나와요」.
  - makePlan · 시안 요청 brief 에 `model` · `again(j)` = `j.brief.model` 이어받음 · 대본 확인 · 초안 일 보기 = 모델 이름 칩.
  - 완성 일은 지금도 brief 가 없다(완성 접수 = 부모 id 만 · `video-cf-jobs.ts:198` · 화면 제목도 지금 「숏츠 CF」) → 완성 일 보기에는 모델 칩을 그리지 않는다(지금 동작 그대로 · Codex 설계 1R #3). 완성 영상의 모델은 그 초안과 같다(검사 = 부모 brief).
  - 미성년 모델을 고른 채 피부과 예시를 누르면 = 그 자리에서 「피부과 영상에는 10대 · 어린이 모델을 쓸 수 없어요」(서버 글과 같은 뜻 · 서버가 진실 · 화면은 미리 알림).
- `ShortsCfPage.tsx` = 업종 칸 다음에 「모델」 칸(CfModelGrid · 기본 = Ms.한줄). 예시 · 업종 처리는 지금 그대로(§3-2). 대본이 있는데 모델을 바꾸면 서버 잠금 깃발(§3-2b)이 대본 칸에 뜨고 「대본 · 컷 다시 짜기」로 닫힌다(지금 깃발 그리기 그대로).
- 디자인 하한(LESSONS_FRONTEND 디자인 최소 기준) = ZoneFrame 틀 안 · native dialog 0 · break-keep · 폭 320 ~ 1920 실측 · 모델 이름 = 화면 글에 AI 모델 이름 0(시험 MODEL 정규식).

### 3-8 Team 한줄로

- `ct/video.ts`
  - `CfForm.models?: Array<{ id; name; tag; band; minor; fits: string[]; note }>` · `cfFormOf` 가 꼴을 거른다(id = `^[a-z0-9-]{1,30}$` · 글 길이 상한 · 꼴 밖 줄 버림 · 없으면 빈 배열).
  - `videoBundle` = 업종 표 다음 `## 모델 표(id | 이름 | 사람 | 어울리는 업종 | 쓰임)` · 업종 = 업종 표 이름으로 · form 없음 = 「불러오지 못함」.
  - `VIDEO_SHAPES.cf_brief` = `"model":{"value":"","basis":""}` 더함 + 뜻 줄 「model.value = 자료 「모델 표」의 id 하나 · 캠페인 · 업종 · 대상 고객에 맞는 모델 · basis = 고른 까닭 · 피부과에는 10대 · 어린이 모델을 고르지 않는다 · 표가 없으면 빈칸」.
  - `normalizeVideo` cf_brief = `model: field(r.model, pick)` · pick = form.models 에 있는 id 이고 (미성년 아님 또는 고른 업종이 clinic 아님)일 때만.
  - `videoDraftSpec` cf_revise(`:173-190`) = 재료 plan 의 model(고침이 고치는 대본의 모델 · id 꼴만 · 칸 없음 = 기본)을 「# 이 대본의 모델」 한 줄로 자료에 더함(한빛이 같은 일 자료의 「모델 표」에서 그 줄을 읽음 · 처음 설계 = 의뢰서 brief.model → 구현 2R 에서 대본으로 바꿈) · VIDEO_SHAPES.cf_revise 뜻 줄에 「outfit · 동작 = 자료 「이 대본의 모델」에 맞게」(Codex 설계 1R #4). 한빛이 고친 plan 은 화면이 같은 plan 객체에 바꾼 칸만 얹으므로 plan.model 이 그대로 남는다(§3-2b).
- `ct/ai.ts` VIDEO_CF_MASTER
  - `[진행자]` 줄 → `[모델] 진행자는 자료 「모델 표」에서 한 사람을 고른다. 캠페인 · 업종 · 대상 고객에 맞는 모델을 고르고 까닭을 근거 칸에 쓴다. 고른 모델의 얼굴과 목소리는 바꾸지 않는다. 의상과 장소는 업종과 장면에 맞게 고른다. 피부과에서는 의료인 옷을 입히지 않고 10대 · 어린이 모델을 고르지 않는다. 모르면 Ms.한줄.`
  - `[하지 않는 것]` 의 「진행자 바꾸기」 → 「모델 표에 없는 진행자 지어내기」.
- `ct/bridge.ts` = `modelImageViaBridge(id, kind)`(templateSampleViaBridge 와 같은 꼴 · id · kind 꼴 검사 · 404 = null).
- `app.ts` = `GET /api/office/produce/model-image/:mid/:kind`(actorOf 로 직원만 · `private, max-age=3600` · nosniff).
- `web/src/ops/VideoPanel.tsx` = `Brief.model?` · EMPTY `model: ''` · briefOfAgent 가 `model.value` 를 읽음 · 업종 칸 다음 「모델」 칸(얼굴 격자 · 고름 표시 · 기본 = Ms.한줄) · 한빛 의뢰서가 모델을 골랐으면 「한빛 추천: ○○ · 까닭」 한 줄.
- `docs/design.md` §26 진행자 절 = 모델 표 · 한빛 고르기로 고쳐 씀.

### 3-9 자산 만들기(한 번 · 저장소에 넣음)

- 스크립트(작업 폴더 · 저장소 밖) = 다운로드 「영상 스튜디오 모델」 `NN_이름_…\완성\이름_기준시트.(png|webp)` 16장을 읽어 `packages/backend/assets/video-cf/models/` 에 셋씩 쓴다(sharp · 이미 설치됨).
  - `<id>-sheet.jpg` = 원본 크기 그대로 · JPEG 95(mozjpeg) · 엔진 시트 · 화면 검사 첫 그림.
  - `<id>-view.jpg` = 폭 1400 · JPEG 88 · 상세 창.
  - `<id>-card.jpg` = 오른쪽 반(가슴 위 칸)만 잘라 폭 480 · JPEG 85 · 카드.
  - Ms.한줄 = 시트는 지금 png 그대로 · view · card 만 새로.
- 해시 = 스크립트가 출력 · 모델 표에 상수로 · 시험이 파일 해시와 대조.
- 카드 자름 = 17장을 눈으로 확인한 뒤 넣음(가슴 위 칸이 반에서 벗어나는 장은 자를 자리를 그 장만 고침).

## 4. 영향표(바뀌는 함수 · 값의 소비처 · 1219 grep)

| 바뀌는 것 | 소비처 | 영향 |
|---|---|---|
| `CfBrief.model` | readCfBrief · judgeCfDraft · planCf · admitVideoJob(brief 저장) · stepVideoJob · runCfGates · videoJobView(brief 그대로 냄) · team-produce runVideo | 값 없음 = 기본 · 새 칸 하나 |
| readCfBrief 미성년 × 피부과 장면 | plan · check · draft 길 · Team 다리 | 미성년 모델일 때만 판정(모델 칸 없음 · 성인 모델 = 지금 그대로) · recipeId 처리 · 예시 틀 쓰임 = 지금 그대로 |
| `CfPlan.model` · cfFlagsOf PLAN_MODEL | readCfPlan · planCf · cfFlagsOf(plan · check · draft) · 화면 깃발 그리기 · Team 서랍 깃발 | 기본 모델 plan = 칸 없음 · 깃발 0 = 지금 그대로 |
| Team videoDraftSpec cf_revise 자료 | 한빛 고치기 | 한 줄 더함 |
| `cfFormOf()` 더한 칸 | routes/video-cf.ts:54 · team-produce.ts:704 → Team cfFormOf · VideoStudioPage · ShortsCfPage | 더한 칸만 · 지금 칸 그대로 |
| `CF_PLAN_SYSTEM · CF_PLAN_RECIPE_SYSTEM` | planCf · c182 시험 :139 · :176 | 상수 = 기본 모델 결과(같은 글) |
| `cfPromptSystem · CF_PROMPT_SYSTEM` | writeCfPrompt · c182 시험 :207 | 같음 |
| `buildCfPrompt` opts.model | writeCfPrompt 한 곳 · 시험(직접 부름) | 없으면 기본 |
| `cfVoice(ambience, m?)` · `CF_VOICE` | buildCfPrompt · c182 :201 · :208 · video-cf-1207 :190 | 둘째 인자 없음 = 지금 글 |
| `cfHandsRule · cfWornRule` 대명사 인자 | buildCfPrompt · 시험 | 없음 = she |
| `CF_SHEET_SENTENCE · CF_TONE` | buildCfPrompt · 시험 | 이름 유지(기본 모델 칸) |
| `assembleRecipePlan(…, m?)` · `cfRecipeOutfit` | planCf · 시험 | 없음 = 여자 옷 |
| 레시피 pins.static 자리표 | buildCfPrompt 한 곳(pins 는 서버에만 · quote 에 안 실림 `routes/video-cf.ts:56-60`) | 기본 결과 글자 그대로 |
| `cfAssetOk` 자리 옮김 | video-cf-jobs.ts:84 · tools | tools 가 다시 내보냄 = import 그대로 |
| `judgeFramesAI` opts.sheet | runCfGates 한 곳 · 시험 mock | 필수 인자 |
| `CF_SHEET` | jobs:84 · :374(→ 모델 시트) · tools:241(→ opts.sheet) | 이름 유지 |
| 새 공개 길 | 없음(새 길) | 인증 앞 · 표 id 만 |
| Team CfForm.models · videoBundle · VIDEO_SHAPES · normalizeVideo · VIDEO_CF_MASTER · VideoPanel | 한빛 일 · 서랍 | 모델 칸 더함 |

발송 파이프라인 보호 영역(campaigns.ts · spam-filter.ts · messageUtils.ts · results.ts · billing.ts) = 0곳.

## 5. 동작 변화 0 증명

| 경우 | 지금 | 배포 뒤 | 증거 |
|---|---|---|---|
| 모델 안 고름 · 옛 화면 · 옛 Team | Ms.한줄 | Ms.한줄 · 같은 글 | readCfBrief 값 없음 = 칸 없음 → cfModelOf = 기본 · 고정 해시 시험 |
| 예전 일(brief 에 model 없음) 다시 걸음 · 완성 | Ms.한줄 시트 · 검사 | 같음 | briefOf → cfModelOf(undefined) = 기본 |
| Ms.한줄을 직접 고름 | | 위와 같은 글 · 같은 시트 | 시험(id 있음 · 없음 프롬프트 같음) |
| 레시피 다섯 × 기본 모델 | 여자 옷 · around her | 같음 | 시험(레시피마다 기본 결과 = 지금 결과) |

## 6. 시험(계약 · 기계 추출)

한줄로 `utils/__tests__/c195-video-models-1219.test.ts`(새) + 지금 c182 · 1207 시험 그대로 통과(바꾸는 한 줄 = c182 `:200` 의 「Static Description: r.pins.static」 대조를 자리표를 채운 글 `cfRecipePins(r).static` 과 대조로 · 기본 모델로 채운 글 = 지금 글자 그대로라 이 시험의 뜻은 같음):

1. 모델 표 = 17개 · id 겹침 0 · 기본 = 첫째 · 모든 모델 sheet · view · card 파일 해시 = 상수(cfAssetOk) · sheet mime = 파일 꼴.
2. 기본 모델 글 = 지금 상수(CF_PLAN_SYSTEM · CF_PLAN_RECIPE_SYSTEM · CF_PROMPT_SYSTEM · CF_VOICE 고정 해시 · CF_SHEET_SENTENCE · CF_TONE).
3. 모델마다 buildCfPrompt 결과 = 그 모델 sheetSentence · tone · voice 가 들어 있고 · 다른 모델 sheetSentence 0 · 남자 · 남자아이 모델 결과의 영어 절에 `\b(she|her|hers|herself)\b` 0 · 여자 모델에 `\b(he|his|him|himself)\b` 0 · 큰따옴표 수 = 대사 줄 × 2(cfLineCheck 통과).
4. 모델마다 cfPlanSystem · cfPlanRecipeSystem 진행자 줄 = 그 모델 planPerson · cfPromptSystem 첫 줄 = promptPerson.
5. readCfBrief = 값 없음 · null · 빈 글 → model 칸 없음 · 표 id → 그대로 · 모르는 id · 숫자 · 객체 → field model 거절 · 미성년 × clinic → 거절 · 미성년 × beauty → 통과.
6. 레시피 다섯 × 사람 갈래 넷 = outfitBy 빈칸 0 · 남자 · 아이 옷에 「귀걸이」 0 · 소요웨어 갈래 옷 머리 = 「상품 사진의 옷」 · 기본 결과 = 지금 결과.
7. stepVideoJob(시안) = 고른 모델 시트 파일 바이트 · mime 으로 engineUpload · runCfGates = judgeFramesAI 에 그 모델 시트 · 모델 없는 일 = 지금 시트.
8. admitVideoJob(시안) = 시트 해시가 틀린 모델 = VIDEO_NOT_READY · 잔액 문 · INSERT 0.
9. 견적 form.models = 공개 칸만(엔진 문장 · 파일 이름 키 0) · modelBands = CF_MODEL_BANDS.
10. 그림 길 = routes/video-cf.ts 소스에서 `/models/:id/:kind` 등록이 `use(authenticate)` 보다 앞 · 모르는 id · kind = 404.
11. 화면 소스 = VideoStudioPage · ShortsCfPage · CfModelGrid · lib/video-cf.ts 에 AI 모델 · 엔진 이름 0(c182 :470 정규식).
16. readCfBrief 미성년 × 피부과 장면 = 피부과 예시 + 업종 뷰티 + 미성년 → field model 거절(1R #1 재현 닫힘) · 업종 피부과 + 예시 없음 + 미성년 → 거절 · 뷰티 예시 + 업종 피부과 + 미성년 → 거절 · 뷰티 예시 + 업종 뷰티 + 미성년 → 통과 · 피부과 예시 + 업종 뷰티 + 성인 모델 · 모델 없음 → 통과 · recipeId 그대로(지금 동작) · 업종 `["clinic"]`(배열) · 숫자 · 객체 → field industry 거절(모델 칸 유무 무관 · 4R #1).
17. cfFlagsOf = plan.model(없음 = 기본) ≠ brief.model → PLAN_MODEL 잠금 · judgeCfDraft = CF_PLAN_LOCKED · 결온 기본 plan(금 귀걸이) + 도윤 의뢰 → 잠금(1R #2 재현) · 같으면 깃발 0 · planCf 가 기본 아닌 모델 plan 에만 model 을 넣음.
18. judgeCfDraft = 업종이 어긋난 옛 저장 의뢰(예시 피부과 + 업종 뷰티 · 모델 칸 없음) + 그 plan → 지금과 같은 결과(ok · brief.recipeId 그대로 · 2R #1 · 3R #1 재현 닫힘).
19. Team videoDraftSpec cf_revise 자료 = 「이 대본의 모델」 줄(재료 plan.model · 없으면 기본 · id 꼴 밖 = 기본 · 의뢰서 model 은 보지 않음).

Team `server/src/__tests__/hanbit.test.ts` 더함:

12. cfFormOf = models 꼴 거름(꼴 밖 줄 버림 · 없음 = 빈 배열).
13. normalizeVideo cf_brief = 표 id 그대로 · 모르는 id = 빈 값 · 미성년 × clinic = 빈 값 · 근거 없음 = 빈 값.
14. videoBundle 글 = 「모델 표」 머리 · 줄 수 = 모델 수.
15. VIDEO_CF_PROMPT = 「[모델]」 · 「모델 표」 들어 있음 · 모델 이름 정규식(MODEL) 0.

## 7. 미검증 · 확인 방법(돈 · 싼 것부터 · 첫 실패에서 멈춤)

| # | 모르는 것 | 확인 방법 | 비용 |
|---|---|---|---|
| U1 | 엔진이 세라 시트(깊은 목선)를 검열로 막는가 | 엔진을 켠 날 세라 · 결온 예시 · 사진 없음 시안 한 편 | 시안 50 |
| U2 | 남자 목소리 · 아이 목소리 · 어르신 목소리가 그 결로 나오는가 | 도윤 · 시우 · 영숙 시안 한 편씩(U1 통과 뒤) · 받아쓰기 대조 = 지금 C-3 | 시안 50 × 3 |
| U3 | 화면 검사(C-5) 얼굴 대조가 아이 · 어르신에도 맞게 서는가 | U2 결과의 C-5 걸림 수 · Harold 눈 확인 | U2 에 포함 |
| U4 | 엔진이 미성년 참조 사진을 받는가 | U2 시우 시안 | U2 에 포함 |
| U5 | 지금 서버에서 영상 엔진이 켜져 있는가 | 배포 뒤 `/api/video-cf/quote` 의 ready | 0 |

막히면 = 그 모델 사진만 바꾸거나(검열 · 얼굴) 그 모델을 표에서 빼는 한 줄(코드 구조 변경 0).

## 8. 배포 순서(DDL 0 · ENV 0)

1. 한줄로 = 커밋 · push → 서버 pull → 백엔드 safe-build → 프론트 safe-build → pm2 재시작 → 배포 뒤 확인(견적 form.models 17 · 그림 길 200 · 기본 시안 흐름 그대로).
2. Team = 그 뒤 release.sh deploy.
3. 거꾸로 와도 안전: 옛 Team + 새 한줄로 = Team 이 models 를 모름 = 모델 칸 없이 지금대로(기본) · 새 Team + 옛 한줄로 = form.models 없음 = 모델 칸 숨김 · 모델 표 「불러오지 못함」 · brief.model 을 보내도 옛 readCfBrief 가 버림(= 기본).

## 9. 기록만 · 추가 과제

- 모델마다 예시 영상(유료 · U1 ~ U4 뒤).
- 모델 이름 · 소개 문구 Harold 확인(PM 질문 ② 기본값).
- 지안 원본이 webp 1344×756(다른 모델 png 1672×941) = 원본 png 가 오면 바꿔 넣음.

## 10. 이력

- 1219 작성(회의 기록 · 설계).
- 1219 Codex 설계 1R(needs-attention · 지적 4 · 하위 에이전트 0 · high) → 4건 모두 수용(①):
  - #1 예시 업종과 의뢰 업종이 어긋나면 미성년 × 피부과가 빠짐 → §3-2 예시 · 업종 일치(소유 = video-cf.ts:readCfBrief) · 숏츠 CF 업종 바꿈 = recipeId 뺌.
  - #2 모델만 바꾸면 옛 plan 의 옷이 새 모델 영상으로 감 → §3-2b plan.model + PLAN_MODEL 잠금(소유 = video-cf.ts:cfFlagsOf).
  - #3 완성 일 brief 없음 = 모델 칩 못 그림 → 초안만 그림 · 완성은 지금 동작(소유 = VideoStudioPage.tsx:VideoStudioPage).
  - #4 Team 고치기 자료에 고른 모델 없음 → 「고른 모델」 줄(소유 = Team ct/video.ts:videoDraftSpec).
  - 다음 단계 (나) writeCfPrompt input.model 생략 = 기본 → §3-3 표에 적음.
- 1219 Codex 설계 2R(needs-attention · 지적 1 · 1R 넷은 닫힘 · (나) 새 거절 · 새 깃발 0 확인) → 수용(② 기존 동작을 깸):
  - #1 1R #1 처방(어긋난 쌍 거절)이 배포 전에 저장된 어긋난 숏츠 CF 초안의 다시 열기를 막음 → 거절 대신 서버가 예시를 떼고 직접 쓰기로 읽음(소유 = video-cf.ts:readCfBrief 그대로 · 화면 고침 0 · 1R 의 ShortsCfPage 업종 바꿈 처리는 지움).
- 1219 Codex 설계 3R(needs-attention · 지적 1 · 1R #1 · 2R #1 과 같은 부류 = 세 번째) → 같은 부류 규칙대로 개별 처방을 멈추고 구조 수정:
  - #1 예시를 떼는 2R 처방 = 화면이 든 recipeId 가 남아 업종을 되돌리면 직접 쓰기 대본에 예시 틀이 다시 붙음 → 반복 까닭 = 어긋남을 거절 · 떼기로 처리해 화면 의뢰와 서버 의뢰가 갈라짐. 지킬 것은 미성년 × 피부과 하나 → 그 판정이 의뢰 업종 · 예시 업종 둘을 봄 · 거절 · 떼기 둘 다 지움 · recipeId 처리 = 지금 그대로(소유 = video-cf.ts:readCfBrief).
  - 3R 다음 단계 질문(어긋난 입는 상품 예시의 사진 필수 판정 생략) = 예시를 떼지 않으므로 생기지 않음(needsPhoto = 지금 그대로).
- 1219 Codex 설계 4R(needs-attention · 지적 1 · (가) 1R · 2R · 3R 재현 닫힘 · (나) 회귀 0) → 수용(① 실제 입력에서 틀림 · 앞 부류와 다른 뿌리 = 업종 칸 꼴):
  - #1 업종 `["clinic"]` 이 지금 업종 검사(hasOwnProperty 의 키 글 변환)를 통과해 미성년 판정의 `=== 'clinic'` 을 비켜 감 → 업종 읽기를 문자열 키만으로(소유 = video-cf.ts:readCfBrief 의 업종 줄 · 미성년 판정은 그대로).
- 1219 Codex 설계 5R = **approve · 지적 0**(모델 gpt-6.3-astra · high · 하위 에이전트 스레드 0 · 로그 대조). 설계 닫힘 → 구현.
- 1219 구현(설계 §3 그대로 · DDL 0 · ENV 0):
  - 한줄로 = 모델 표 CT `utils/video-cf-models.ts`(17명 · 기본 Ms.한줄 = 옛 상수와 같은 글자) · 자산 `assets/video-cf/models/`(시트 · 보기 · 카드 각 17 = 50 · 해시 상수) · `video-cf.ts` · `video-cf-tools.ts` · `video-cf-recipes.ts` · `video-cf-jobs.ts` · `routes/video-cf.ts`(공개 그림 길 = 인증 앞) · 화면 `lib/video-cf.ts` · `components/make/hub/CfModelGrid.tsx`(새) · `VideoStudioPage.tsx` · `ShortsCfPage.tsx` · `make-hub.css`.
  - Team = `ct/video.ts`(CfForm.models · 모델 표 · cf_brief model · cf_revise 「고른 모델」) · `ct/ai.ts`(한빛 [모델] 문단) · `ct/bridge.ts` · `app.ts`(그림 대리 길) · `web/src/ops/VideoPanel.tsx`(모델 칸) · `web/src/shared/app.css` · `docs/design.md` §26.
  - 화면 실측 중 고친 것 둘: ① 새 카드 이름 `.mh-mc` 가 옛 「내 영상」 카드(make-hub.css 126 · HubCards.tsx 267 · 118×210 고정)와 겹쳐 새 카드가 118px 로 눌림 → 새 카드만 `.mh-mcard` 로 바꿈(옛 규칙 그대로). ② 900px 이하에서 영상 칸 줄이 0 ~ 17px 로 눌려 글 칸을 덮음(C182 부터 있던 것 · 모델 줄이 영상 밑에 숨어 같이 고침) → `.mh-vview` 한 줄 배치에 `grid-auto-rows:max-content`. 640px 이하 숏츠 CF 모델 칸 = 가로 한 줄 넘김(17명이 9줄 되던 것).
  - 화면 실측(모의 응답) = 폭 320 · 375 · 768 · 1024 · 1440 · 1920 × 여섯 걸음(모음 · 모델 창 · 세라 · 세라로 만들기 · 목록 · 만들기) 페이지 넘침 0 · 말줄임 0 · 겹침 0 · 보낸 brief 에 `"model":"sera"` · 지호 + 피부과 = 시안 단추 잠금 · Team 사무실 영상 칸 17 카드 · 피부과 = 넷 잠금.
- 1219 Codex 구현 1R(needs-attention · 지적 3 · gpt-6.3-astra · high · 하위 0 · 로그 18:27 ~ 18:31) → 셋 모두 수용(①):
  - #1 다시 만들기에서 자산 검사로 빠진 모델이 기본 카드로 바뀌어 조용히 Ms.한줄로 만듦 → 목록에 없는 id = null · 「고른 모델을 지금 쓸 수 없어요」로 만들기 잠금(소유 = lib/video-cf.ts:cfModelCardOf) · 시험 ⑳(원문을 떼어 실행).
  - #2 Team 대본을 짜는 동안 모델을 바꾸면 옛 판정이 남음 → 응답이 요청 때 칸과 짝일 때만 재판정을 건너뜀(소유 = VideoPanel.tsx:makePlan) · 한줄로 화면은 짜는 동안 바꾸기 · 사진 단추가 이미 잠겨 같은 꼴 없음.
  - #3 Team 옛 모델용 한빛 고침을 새 모델 대본에 넣을 수 있음 → 맡길 때 서버가 의뢰 모델을 판에 적음 · 지금 대본 모델과 같을 때만 「고친 칸 넣기」(소유 = Team ct/video.ts:normalizeVideo) · 시험 ㉑.
  - 같이 = Team 모델 카드 바탕 `#fff` → `var(--paper)`(화면 계약 시험 「hex 색 = :root 안에만」).
- 1219 Codex 구현 2R(needs-attention · 지적 2 · gpt-6.3-astra · high · 하위 0 · 로그 대조 · 1R #1 #2 닫힘) → 둘 다 1R #3 과 같은 부류(고침이 어느 모델 몫인지) = 개별 처방 멈춤 · Harold 보고 뒤 구조 수정(Harold 「그렇게 진행해」):
  - #1 모델만 바꾸고 다시 짜기 전에 고침을 맡기면 옛 세라 대본의 고침이 도윤 몫으로 적힘 · #2 의뢰서에 기본 이름(ms-hanjul)을 적으면 기본 대본(칸 없음)과 어긋나 고침을 못 넣음.
  - 반복 까닭 = 1R 처방이 고침 판에 의뢰서 모델을 적고 화면은 대본 모델과 비교 = 출처 둘(어긋나는 때 · 기본을 적는 꼴이 다름).
  - 구조 수정 = 고침 판의 모델 = 고침을 맡긴 대본의 plan.model(소유 = Team ct/video.ts:videoDraftSpec) · 자료 줄 「이 대본의 모델」 · 의뢰서 model 을 읽는 줄 지움 · 화면 비교 그대로 · Codex 권고(서버 거절 + 단추 잠금)는 덧대기라 넣지 않음(옛 대본 시안 = PLAN_MODEL 잠금이 이미 막음) · 시험 ⑲ · ㉑ 를 세 경우로.
- 1219 Codex 구현 3R = **approve · 지적 0**(gpt-6.3-astra · high · 하위 에이전트 스레드 0 · 로그 20:37 ~ 20:39 대조 · (가) 2R 둘 닫힘 · (나) 모델 안 고른 일 · 기본 대본 · 옛 한줄로 회귀 0 · (다) 새 결함 0). 구현 닫힘.
- 1219 최종 검증 = 한줄로 backend tsc 0 · frontend tsc 0 · c195 64건 · 단위 전체 932파일 15,498건 중 15,497(걸린 1 = 도장 → 아래 실 PG 뒤 도장 시험 160건 통과) · 실 PG 전체 147파일 1,373건 통과(도장 기록 · 20:31 ~ 20:36) · Team server tsc 0 · web tsc 0 · server 413건 중 412(걸린 1 = vault.test.ts 「40MB 왕복」 5초 제한 · Codex 와 함께 돌 때 6.6초 · 혼자 15건 통과 · 이번 변경 없는 파일) · web 146건 · c195 + hanbit 27건.
