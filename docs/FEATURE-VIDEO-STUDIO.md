# 영상 스튜디오 — 기능 상설 SoT

> **호출어 = "영상 스튜디오"** (또는 "숏츠 CF" · "C182"). 이 문서가 이 기능의 **구조 · 불변 원칙 · 지금 상태 · 남은 것 · 이력 색인**을 소유한다. **음원 스튜디오**(호출어 「음원 스튜디오」 · C214)도 이 문서가 소유한다(영상에 넣는 음악을 만드는 짝).
> 설계 근거 · 영향표 · 시험 목록 · 배포 기록 원문 = [C182 설계서](2026-12-08-c182-video-studio-design.md)(§12 = 배포 기록). 여기에 다시 쓰지 않는다(doc_ownership).
> 등재 = [SOT-INDEX.md §0](../status/SOT-INDEX.md) · 카드 = [STATUS-FEED C182](../status/STATUS-FEED.md#c182). 엔진 원천 = C179 숏츠 CF(Team 다리 · Team 저장소 docs/design.md §26-8).

---

## §0 30초 요약

- AI 허브 제작 도구 줄의 둘째 카드 「영상 스튜디오」 → `/video-studio`.
- 업종 예시 CF 다섯 편(가상 브랜드)을 보고 고르면, 마법사가 **모르는 칸만** 묻고 숨은 레시피가 대본 틀 · 화면 문장을 채운다.
- 순서 = 대본 확인(무료) → 시안 50 크레딧 → 귀 확인 → 완성(1080×1920) 150 크레딧.
- 대본 · 컷을 직접 쓰는 길 = `/image-studio/shorts-cf`(영상 스튜디오 소속 · 이미지 스튜디오 탭에서는 빠짐).
- 엔진 = 해피완(1220 결정 · 1080p 로 한 번 만들고 시안은 그 원본을 줄여 보여 줌 · 완성 때 엔진을 다시 부르지 않음) · 영상 ENV 는 1223 배포 때 서버에 넣음 · 서비스 안에서 저장까지 간 시안은 아직 0건(1223 두 건 = 엔진 실패 1 · 우리 검사의 로고 탈락 1 → C212 · §6).
- 모델 = 17명 가운데 고름(C195 · 기본 Ms.한줄 · 세라는 숨김) · 여러 모델 × 여러 상품 = 숏츠 CF · Team 한빛(C197).
- ★ C210(배포 끝 1226 · 94cc4ff2) = 영상 스튜디오도 모델 4명까지(2명 이상 = 예시 없이 바로 만들기) · 모델마다 상품 칸 하나 · 상품 말고 함께 입을 옷은 AI 가 사람마다 정하고 서버가 선을 잡는다.
- ★ C214(배포 끝 1230 · 75ec66ff) = 입구를 「모델이 말하는 CF」 · 「상품만 나오는 CF」 두 묶음 + 내 영상 띠로 · 사람 없는 상품 CF(나레이션 · 음악 · 자막 · 브랜드 화면은 우리가 얹음) · 음원 스튜디오 `/audio-studio`(쓰임새별 예시 열둘을 듣고 고름 → 빈칸 → AI 가 쓴 가사 · 읽을 글 확인 → 듣고 고르기 · 배경음악 · 브랜드 노래 · 나레이션) · 저장된 초안의 음악만 바꾸기(크레딧 0) · 로고 자리 · 방향 지키기와 완성 원본 대조(관문 C-6) · 쇼핑몰 캡처에서 상품만 남기기. 설계 = [C214 설계서](2026-12-28-c214-video-studio-2-audio-studio-design.md).
- ★ C224(구현 끝 1230 · 배포 전) = 예시를 한줄 브랜드 새 영상으로(업종 다섯 + 세 명 하나 + 상품 CF 여섯) · 예시의 모델이 골라진 채 열림 · 상품 CF 연출 둘(「재료가 움직이는 CF」가 처음 값 · 「차분한 CF」) · 이름 글씨 색은 마지막 장면 밝기로 · 옛 가상 브랜드 정리. 설계 = [C224 설계서](2026-12-30-c224-example-video-renewal-design.md).

---

## §1 착수 전 필독 순서

1. **§2 불변 원칙** — 돈(차감) · 고객이 들은 영상 = 받는 영상 · 지어낸 혜택 0이 여기 걸려 있다.
2. 엔진을 켜거나 바꾸는 작업 = §6 남은 것 → 설계서 §2(엔진 · 원가) · §9(검증 시나리오). 유료 생성은 가장 싼 단계부터 실측한다(메모리 `feedback_paid_generation_verify_cheapest_first`).
3. 예시(레시피)를 늘리는 작업 = §4 · 설계서 §3-2 ~ §3-4.
4. 화면 · 창 키 처리 = §3 프론트 줄 · 겹친 창 ESC 는 `lib/dialog-keys.ts` 한 곳(이 기능 밖 공용 · LESSONS_FRONTEND 「겹친 창 맨 위 판정」).

---

## §2 불변 원칙 (어길 수 없는 것)

1. **레시피 = AI 에게 주는 입력 계약.** AI 결과를 뒤에서 덮어쓰지 않는다. 대본 틀 = `video-cf.ts:planCf` 한 곳 · 화면 문장 = `video-cf.ts:writeCfPrompt` 한 곳. 레시피가 없으면(직접 쓰기 · Team 다리) 지금 동작 · 지금 시스템 글 그대로.
2. **혜택 · 기간은 적은 그대로만 대사에 들어간다.** 없는 혜택 · 숫자 · 효능을 만들지 않는다(`checkCfScript` 판정 · 잠금 깃발).
3. **유료 접수 판정 = `video-cf.ts:judgeCfDraft` 하나.** 마법사 · 직접 쓰기 · Team 다리가 같은 판정을 지난다. 잠금 깃발이 있으면 초안 단추가 닫힌다.
4. **제품 모양 판정 = `video-cf.ts:cfProductMode` 하나**(worn · held · none · mixed). 「입음」은 영상 전체의 성질이라 섞이면 잠금(`CUT_PRODUCT_MIX`). 입는 상품 레시피(`needsPhoto`)는 사진 없이 유료 접수가 안 된다.
5. **엔진 갈래는 초안 일에 고정된다.** 갈래 = `video-cf-jobs.ts:draftEngineOf`(초안 제출 때 `submit_check.engine` 저장) · 완성 기한 = `draftDeadlineOf` · 원본 경로 = `engineFileOf` · 파일을 지우는 곳 = `sweepVideoCf` 하나. ENV 를 그 사이에 바꿔도 완성은 부모 갈래로 간다.
6. **차감 = 저장 + 차감 한 트랜잭션**(`finishCf` · 키 = 일 id). 검사 탈락 · 엔진 검열(`CF_ENGINE_BLOCKED`) · 기한 지남(`VIDEO_DRAFT_EXPIRED`) = 차감 0.
7. **완성 = 고객이 귀로 들은 그 테이크.** 「완성 때 1080 으로 새로 만들기」는 쓰지 않는다(새 테이크 = 귀 확인 · 해상도 보장이 끊김 · 설계서 §2-3).
8. **화면 글에 엔진 · 모델 이름 0**(CLAUDE.md `no_model_name_ui_exposure` · 시험 c182 §8).
9. **예시는 가상 브랜드로 보이게 한다.** 카드 큰 글씨 = 무슨 CF(`labels.kind`) · 작은 글씨 = 「가상 브랜드 {brand} · {item}」(1209 H2 · 실제 입점 브랜드로 읽히지 않게).
10. **미가입 · 직접발송만 쓰는 회사 = 동작 변화 0.** 화면은 `PlanGate featureId="video-studio"` 뒤 · 서버 문 = `videoCfGate`(AI 존 요금제 문 + 엔진 준비).
11. **모델은 모델 표 `video-cf-models.ts` 에 있는 사람만.** 실존 인물 닮음 · 과한 노출 · 피부과 × 10대 · 어린이 모델은 막는다. 모델을 안 고른 일 = Ms.한줄(옛 글자 그대로).
12. **대본은 짠 모델 · 출연에 묶인다.** 모델이나 출연을 바꾸면 대본을 다시 짠다(옛 대본으로 시안을 만들지 않는다).
13. **여러 명 의뢰의 판정 = `video-cf-cast.ts:readCfCast` 하나** · 짝 = `suggestCfPairs` · 한도 = `CF_CAST_LIMITS`(사람 1 ~ 4 · 상품 0 ~ 4 · 한 사람 입기 1 + 들기 1 · 한 명이면 상품 둘까지).
14. **접수 전 사진 문 = `video-cf-photo.ts:cfPhotoGate`**(0 크레딧). ★ C211 읽기 답의 이름 · 생김새는 설명일 뿐이라 다듬어 받고 그것 때문에 사진을 버리지 않는다(얼굴 · 노출 · 종류 · 누구 것 · 길이만 엄격) · 한 명 영상도 올리는 즉시 `useCfSolo` 가 같은 읽기로 알린다. 얼굴이 보이는 착용 사진 · 노출 사진 · 미성년 × 수영복 · 속옷 · 술을 여기서 멈춘다. ⛔ 정상 상품 사진(수영복 · 속옷 · 민소매 착용 · 마네킹 · 펼친 사진)은 막지 않는다. 애매하면 통과(1221 Harold 「정상적인 영상제작요청까지 블록이되는 경우는 생기면 안돼」).
15. **입기 · 들기는 사진 종류가 정한다(C210).** 화면은 사람 칸에 사진만 받고 「입고 나와요 / 들고 나와요」를 보여 준다 · 다를 때만 누른다. 사람이 놓은 칸은 서버가 옮기지 않는다(한 칸에 같은 종류 둘 = `CAST_PERSON_FULL` 로 알림).
16. **함께 입을 옷 = `plan.outfits` 하나(C210).** 정하는 곳 = `planCfCast` · 기계 판정 = `cfOutfitFlags` · 뜻 판정(로고 · 노출 · 의료복 · 나이 등) = `judgeCfOutfits`(짜기 · 접수 때만 부른다). 대본에 `outfits` 가 없으면(옛 초안 · Team 다리) 전과 같은 무채색 고정 옷이다.
17. **고객 상품의 로고 · 라벨은 그대로 나온다(C212 · 1228 Harold).** 엔진 글은 상품을 무지라고 적지 않는다(라벨 = 사진 그대로 · 지어내지 않음) · 화면 검사는 상품 사진을 함께 보고 그 상품의 표시를 세지 않는다. 막는 것 = 자막 · 간판 · 상품이 아닌 곳의 글자와 로고.
18. **「만드는 중」은 반드시 끝난다(C213).** 엔진이 맡긴 지 40분 넘게 안 끝나거나 어느 걸음이든 30분 넘게 계속 실패하면 차감 없이 「못 만듦」. 주인 = `stepVideoJob` 의 submitted(엔진 답 없음) · `videoCfTick` 의 catch(계속 실패). 걸음마다 따로 기한을 달지 않는다. 원본 받기 상한 = `CF_DOWNLOAD_MAX_BYTES` 200MB(1080p 15초 실측 46.8 · 68.2MB).
19. **로고 = 읽기 → 글 → 확대 사진 → 대조가 한 CT**(`video-cf-mark.ts` · C214). 상품 사진에서 읽은 로고 자리(marks)가 있으면 엔진 글에 어느 쪽인지 적고 · 로고 확대 사진을 한 장 더 보내고 · 완성 원본(1080p)의 로고를 사진과 견주어 다르면 차감 없이 떨어뜨린다(C-6). marks 가 없으면 글자 하나 안 바뀐다.
20. **완성되는 파일 = 고객이 확인한 그 파일**(C214). 화면이 확인한 초안의 지문(`draftSha`)과 지금 초안의 지문이 같을 때만 완성을 받는다. 음악을 바꾸면 지문이 바뀌어 확인이 풀린다.
21. **화면과 소리는 따로**(상품 CF). 엔진은 소리 없는 화면만 만들고 나레이션 · 음악 · 자막 · 브랜드 화면은 저장 직전에 우리가 얹는다(`video-cf-dress.ts:dressCf` · 소리 셈 `cf-sound.ts` · 글자 그림 `cf-overlay.ts`). 부르는 순서 = 싼 것(나레이션 · 음악)부터.
22. **음원 차감 = 원하는 수가 모두 저장됐을 때 한 번**(`audio-studio.ts:stepAudioJob`). 덜 나오면 나온 곡은 주고 0 크레딧. 회사마다 살아 있는 일 하나.
23. **음원 예시 = 표 하나**(`content/audio-examples.ts` · C214 §14). 고른 예시의 악기 글이 고객 곡 세 곡에 그대로 들어간다(`musicPromptOf` · 느낌을 바꾸면 느낌 표로). 길이 · 파형은 실제 소리에서 잰 `audio-example-sounds.json` · 소리가 없는 예시는 내려 주지 않는다. 파일 = `public/hub/audio/`(화면 주소 `/audio-studio` 와 같은 이름의 폴더를 만들지 않는다). 예시 소리를 바꾸는 길 = `scripts/import-audio-examples.ts` 하나.
24. **소리 내는 글의 판정 = `audioTextFlaws` 하나**(C214 §14-3). 말로 쓴 값을 숫자로 옮긴 뒤(`cfWritten`) 공용 판정 셋 + 원칙 셋(근거에 없는 혜택 낱말 금지 · 혜택 값은 무슨 혜택인지와 같은 줄에 · 한 줄에 혜택이 둘이면 저마다 제 값). 낱말 목록이나 줄 잇기를 더하지 않는다(설계 3R ~ 9R 에서 되풀이된 까닭).
25. **움직이는 재료 = 상품 종류 표 하나**(`video-cf-product.ts:cfMoversFor` · C224). 사진 읽기가 낸 종류(kind)로 고를 수 있는 재료를 먼저 추리고 대본 AI 에게도 그것만 보인다(없는 리본 · 방울을 지어내지 않음). 고객 글의 낱말로 재료를 짐작하지 않는다.
26. **컷 세기(C-4) = `video-cf.ts:pickSceneCuts` 하나**(C224). 뚜렷한 바뀜(0.25)은 어디든 · 약한 바뀜(0.12)은 대본이 컷을 둔 시각 앞뒤 0.4초 안에서만. 값을 바꿀 때는 가진 영상 전부로 다시 잰다(깨끗한 열여섯 편 · 컷 48곳 · 컷이 아닌 움직임 최댓값 0.134).
27. **사람 낱말 판정(`showsPeople`)에 예외를 더하지 않는다**(C224). 빼는 말은 둘뿐(물건의 면 · 상품 낱말 두 개가 이어진 말). 막힌 까닭은 서버 기록 `[VideoCF] 지시문 버림 ·` 에 남는다.
28. **상품이 사진 그대로인가 = 컷마다 따로 견준다**(`video-cf-mark.ts:judgeProductShape` · C224 §4-8 · 상품 CF 두 연출). 서른 장을 한꺼번에 보이고 「걸린 장만」 묻지 않는다(못 본 것과 이상 없음이 같은 빈 답이 된다). 장마다 네 칸에 모두 답 · 한 컷의 두 장이 다 걸릴 때만 탈락 · 색감은 보지 않음. 물음을 바꾸면 정답을 먼저 적은 열세 편(`scratch` 밖 · 노트북 `Downloads/c224-judge` · `c224-shape`)으로 다시 잰다.

---

## §3 구조 — 파일별 소유

| 파일 | 소유 |
|---|---|
| `backend/src/utils/video-cf-recipes.ts` | 레시피 CT `CF_RECIPES` 다섯 · `recipeOf(id)` · 이름표 `labels`(brand · kind · item · product · say · benefit · period) · 예시 파일 sha256 |
| `backend/src/utils/video-cf.ts` | 의뢰 · 대본 꼴(`readCfBrief` · `readCfPlan`) · `planCf` · `writeCfPrompt` · 판정(`checkCfScript` · `checkCfCuts` · `cfFlagsOf` · `judgeCfDraft` · `cfProductMode`) · `buildCfPrompt` · `cfVoice(ambience)` · 검사(`checkCfFile` · `judgeCfSpeech` · 화면 판정 글) |
| `backend/src/utils/video-cf-models.ts` | 모델 표 CT(17명 · 시트 · 말투 · 목소리 · 자산 해시 · 숨김) · 자산 = `backend/assets/video-cf/models` |
| `backend/src/utils/video-cf-cast.ts` | 출연 CT(한도 · 부르는 말 · 짝 먼저 채우기 · 사람 수별 컷 틀 · 대본 · 화면 판정 · ★ C210 정할 옷 표 `cfOutfitScope` · 옷 판정 `cfOutfitFlags` · `cfOutfitVerdict`) |
| `backend/src/utils/video-cf-photo.ts` | 상품 사진 읽기 · 접수 전 사진 문 · ★ C210 의뢰에 읽기 답 붙이기 `cfCastReads`(요청에 `productTempIds` 가 있을 때만 = 옷을 정하는 길) |
| `backend/src/utils/video-cf-tools.ts` | 엔진 꼴 표 `CF_ENGINE_PROFILES`(해피완 = `once` · 표에 없는 모델 = `finalize`) · `cfEngineProfile` · `cfSubmitPath(model, stage)` · 엔진 제출 · 정규화 인자 `cfNormalizeArgs` · 화면 판정 `judgeFramesAI` · ENV 읽기 |
| `backend/src/utils/video-cf-jobs.ts` | 일 원장(`ai_video_jobs`) · 문 `videoCfGate` · 준비 `isVideoCfReady` · 갈래 · 기한 · 원본 · 완성 안내(`cfFinalNote`) · 접수 입구 `admitCfDraft`(같은 시도 = 한 번만) → `admitVideoJob` · 다시 만들기 되살리기 `reuseVideoJob` · 일꾼 `stepVideoJob` · 검사 `runCfGates` · 쓸기 `sweepVideoCf` · 글 `VIDEO_MSG` |
| `backend/src/utils/video-cf-mark.ts` | ★ C214 로고 CT(상품 자리 · 로고 읽기 `readCfPlace` · 엔진 글 `markSentences` · 관문 C-6 `judgeMarks` · 받은 로고 사진의 문 `givenLogo` · 상품만 남기기 `prepareCfPhoto`) · ★ C224 상품이 사진 그대로인가 `judgeProductShape`(C-5) |
| `backend/src/utils/video-cf-product.ts` | ★ C214 상품 CF 의 컷 틀 `CF_PRODUCT_CUTS` · 화면 판정 표 · 음악 칸 읽기 · ★ C224 움직이는 재료 `CF_MOVERS` · 고를 수 있는 재료 `cfMoversFor` |
| `backend/src/utils/video-cf-shows.ts` | ★ C224 보여 주기 예시 `CF_SHOWS`(세 명 하나 · 상품 CF 여섯 · 파일 sha256 과 시험이 대조) |
| `backend/src/utils/video-cf-dress.ts` · `cf-sound.ts` · `cf-overlay.ts` | ★ C214 저장 직전에 얹기 `dressCf`(나레이션 · 음악 · 자막 · 브랜드 화면 `brand.png`) · 소리 셈과 섞기 · 글자 그림(서버 크롬) |
| `backend/src/utils/audio-studio.ts` · `audio-engine.ts` · `routes/audio-studio.ts` | ★ C214 음원 스튜디오 일(`ai_audio_jobs`) · 음악 · 목소리 엔진 꼴 · `/api/audio-studio`(quote · write = 가사와 읽을 글 · jobs · take) · 예시 표 = `content/audio-examples.ts` · 예시 소리 넣기 = `scripts/import-audio-examples.ts`(노트북) |
| `frontend/src/pages/AudioStudioPage.tsx` · `lib/audio-studio.ts` · `components/make/hub/CfProductParts.tsx` | ★ C214 음원 스튜디오 화면 · 재생기 하나 · 상품 CF 의 목소리 · 음악 고르기와 로고 나란히 보기 |
| `backend/src/routes/video-cf.ts` | `GET /quote`(준비 · 단가 · 칸 꼴 · 레시피 목록) · `POST /plan` · `/check` · `/draft` · `/final` · `GET /jobs` · `/jobs/:id` · `/jobs/:id/file` · `POST /photos/read` · `/jobs/:id/reuse` · 모델 그림 공개 길 |
| `backend/src/utils/ai-credit-calc.ts` | 단가 `video-cf-draft` 50 · `video-cf-final` 150(프론트 `constants/credit.generated.ts` 같은 값 · 생성 스크립트) |
| `frontend/src/pages/VideoStudioPage.tsx` | 첫 화면(입구 카드) · 예시 창(목록 · 보기 · 만들기 = 한 명은 예시 · ★ C210 2명 이상은 업종 + 출연 판 · 대본 확인 = 사람마다 옷 줄 · 진행 · 결과) · 내 영상 창 · 한 영상 값 = byId 하나 + listIds · openId |
| `frontend/src/lib/video-cf.ts` | 영상 주소 부르기 · 응답 꼴 |
| `frontend/src/pages/ShortsCfPage.tsx` | 대본 · 컷 직접 쓰기 화면 · 「영상 스튜디오로」 뒤로 단추 · 완성 확인 글 = `finalNote` |
| `frontend/src/components/make/hub/CfModelGrid.tsx` · `CfCastBoard.tsx` | 모델 고르는 판 · 출연 판(★ C210 사람 카드마다 상품 칸 하나 · 서는 순서 줄 `CfLineup` · 사진 상태 `useCfPhotos` · 짝과 보내는 값 `useCfCast`) |
| `frontend/src/constants/ai-operator-modules.ts` | 허브 카드 `video-studio` · 제작 도구 줄(이미지 스튜디오 · 영상 스튜디오 · SNS 채널) · `zoneModuleIdForPath`(`/image-studio/shorts-cf → video-studio`) |
| `frontend/src/components/make/hub/HubCards.tsx` · `HubModal.tsx` · `styles/make-hub.css` | 입구 카드 · 큰 창 틀(C180 공용) · `.mh-video` · `.mh-vc` · `.mh-vc.ex` |
| `frontend/public/hub/video/hj-*.mp4` | 예시 영상 열둘(480p · 소리 · 레시피 · 보여 주기 표의 sha256 과 시험이 대조) · 옛 다섯은 다음 배포에서 지움(C224 설계서 §10 ⑥) |
| `backend/src/content/feature-catalog.ts` | 안내 목록 `video-studio` · `shorts-cf` 입구 글 |

ENV(이름만 · 값은 서버) = `VIDEO_CF_ENGINE_MODEL` · `VIDEO_CF_ENGINE_KEY_ID` · `VIDEO_CF_ENGINE_KEY_SECRET` · `VIDEO_CF_ENGINE_FILE_HOSTS` · `VIDEO_CF_STT_MODELS` · `VIDEO_CF_FFMPEG` · `VIDEO_CF_FFPROBE`. 준비 조건 = `isVideoCfReady`(엔진 설정 · 받아쓰기 모델 · 단가 둘 > 0 · 시트 · 표식 그림 · 도구).

★ C214 음원 ENV 둘 = `AUDIO_STUDIO_MUSIC_MODEL` · `AUDIO_STUDIO_TTS_MODEL`(열쇠 = 이미지 스튜디오와 같은 것) · 하나라도 없으면 음원 스튜디오와 상품 CF 만 「준비 중」이고 모델 CF 는 그대로.

⛔ ENV 를 바꾼 뒤에는 `pm2 restart targetup-backend --update-env` 로 다시 켠다(reload 는 ENV 를 다시 읽지 않는다).

시험 = `backend/src/utils/__tests__/c182-video-studio-1208.test.ts`(설계서 §8 여덟 갈래) · `video-cf-1207.test.ts`(C179 엔진) · `c195-video-models-1219.test.ts`(모델 표) · `c197-video-multi-cast-1220.test.ts` · `c197-video-cast-1220.pg.test.ts`(출연 · 실 PG) · `c210-video-cast-outfit-1226.test.ts`(사람마다 옷 · 상품 칸) · `c210-cast-golden-1226.test.ts`(옛 의뢰 · Team 요청의 글이 그대로인지 = 금 기준 지문) · 겹친 창 = `credit-confirm-dialog-1209.test.ts`.

---

## §4 예시 · 레시피

| id | 업종 | 무슨 CF(kind) | 가상 브랜드 · 예시 상품 | 사진 |
|---|---|---|---|---|
| `beauty-kyeolon` | 뷰티 | 신상 세럼 소개 | 한줄뷰티 · 앰버 세럼(지안) | 선택 |
| `clinic-thermage` | 피부과 | 피부 상담 예약 | 한줄의원 · 피부 상담(Ms.한줄) | 선택 |
| `fashion-soyo` | 의류 | 신상 니트 소개 | 한줄웨어 · 케이블 니트(Ms.한줄) | **필수**(입는 상품) |
| `food-ohudam` | 요식업 | 시즌 메뉴 소개 | 한줄카페 · 딸기 라떼(도윤) | 선택 |
| `commerce-haru` | 커머스 | 새해 선물 세트 | 한줄뷰티 · 선물 세트(Ms.한줄) | 선택 |

- ★ C224 id 는 그대로 두고 내용만 한줄 브랜드로 바꿨다(저장된 일 · 맞춤 제안이 이어짐). 세 명 예시와 상품 CF 예시 여섯 = 레시피가 아니라 `video-cf-shows.ts`.
- 레시피 하나 = 1208 Harold 귀 확인을 통과한 그 영상을 만든 값 전부(컷 틀 · 옷 · 장소 · 콘셉트 · 영어 화면 문장 · 소리 공간). 원천 파일 위치 = 설계서 §3-2.
- 새 예시 = 레시피 한 줄 + 예시 mp4 + sha256 · 엔진 검열 · 귀 확인 실측 뒤에만 넣는다.
- **뺀 것** = 비키니(윤슬) 예시(Harold 1208 「계절감에 너무 안 어울리고 수영복 업체에만 별도로」) · 보관 = `docs/mockups/video-studio-start/reserve-swimwear/`(결과 + 프롬프트).

---

## §5 크레딧 · 원가

| 단계 | 크레딧 | 비고 |
|---|---|---|
| 대본 짜기(`/plan`) · 다시 판정(`/check`) · 프롬프트 쓰기 · 화면 판정 | 0 | 시안 단가에 포함 |
| 시안(`video-cf-draft`) | 50 | 1208 Harold 「깔끔하네」 |
| 완성(`video-cf-final`) | 150 | 귀 확인 체크 뒤에만 열림 |
| ★ C214 상품 CF(사람 없음) | 50 · 150 | 사람 CF 와 같은 값 · 음악 바꾸기 = 0 |
| ★ C214 음원 세 곡(`audio-studio-tracks`) | 10 | 배경음악 · 브랜드 노래 · 세 곡이 모두 나왔을 때만(덜 나오면 나온 곡은 주고 0) · 값 = Harold 1228 |
| ★ C214 나레이션(`audio-studio-voice`) | 2 | 값 = Harold 1228 · 가사 · 읽을 글 쓰기 · 예시 듣기 = 0 |

- 원가 목표 = 판매가의 약 27%(1크레딧 500원 → 상한 시안 6,750원 · 완성 20,250원).
- 1208 견적(생성 0) = 해피완 1080p 한 번 78.75 플랫폼 크레딧 · 시드댄스 흐름 285 의 28%. 원화 환산(U-2) = 미검증. 계산 근거 = 설계서 §2-1.

---

## §6 남은 것 (착수 원장)

엔진을 켜는 길(순서대로 · 첫 실패에서 멈춤 · 설계서 §9) · 1 ~ 3 과 ENV = 닫힘 · **남은 것 = 4 의 1건 실측**.
1. **U-1** 닫힘(1220 · 공식 문서 docs.higgsfield.ai/docs/models/happy-wan/reference-to-video) — 경로 `alibaba/happy-wan/reference-to-video` · 칸 = prompt · image_urls(1 ~ 50) · duration(2 ~ 45) · resolution(기본 1080p) · aspect_ratio · generate_audio · 칸 밖 이름 거절 · 1080p = 0.20달러/초(15초 = 3달러 · 플랫폼 60 크레딧). **U-2**(플랫폼 크레딧 원화 값) = 미검증.
2. **실측 ③** 닫힘(1220 C197 U1 = 해피완 480p 로 4명 · 3명 가족 · 부부 · 한 명 × 상품 둘 등 다섯 가지 통과 · 엔진 비교 때 1080p 한 편 = 컷 경계가 계획과 ±0.1초 · 마지막 컷 잡음 0 · 원본 46.8MB). 받기 상한 `CF_DOWNLOAD_MAX_BYTES` = 60MB 라 여유가 크지 않다.
3. **D-1 엔진 결정** 닫힘(1220 Harold 「해피완으로 바꿔」) → `CF_ENGINE_PROFILES` 에 해피완 줄(`once` · 문서 칸 그대로 · Codex 1R approve).
4. **ENV 넣기** 닫힘(1223 배포 · `VIDEO_CF_` 일곱 줄 · ffmpeg · ffprobe = `/home/administrator/tools/ffmpeg` · API 크레딧은 웹 구독과 따로 충전) → **남은 = 서비스에서 1건 실측**(Harold 회사 · 시안 50 → 완성 150 · 1080×1920 · 15초 · 로그에 `CF_DOWNLOAD_URL` 이 나오면 그 호스트를 `VIDEO_CF_ENGINE_FILE_HOSTS` 에 더한다) ★1228 첫 실제 초안 = 호스트는 맞았고 원본 크기(68.2MB)가 받기 상한 60MB 에 걸려 멈춤 → C213.
5. 노출 관문 확인 둘(영상 크레딧 0) = 「상의 탈의」 글 의뢰가 엔진 앞에서 멈추는지 · 정상 수영복 · 속옷 · 민소매 사진이 막히지 않는지. 노출 사진 실판정은 표본이 없어 미검증이다.
6. 가족 예시 등재 = C210 부터 여러 명은 예시 없이 만들므로 입구 조건이 아니다(보여 줄 예시로 올릴지는 Harold 결정).
7. **C210 첫 확인**(배포 끝 1226 · 원장 C210-H1) = 영상 스튜디오에서 모델 4명 · 드는 상품만 · 시안 1편(50 크레딧). 서로 다른 옷이 컷마다 그대로인지 · 옷 판정이 멀쩡한 옷을 막지 않는지를 함께 본다(4 의 1건 실측을 겸함). 순서 = 「모델 보고 CF 만들기」 → 얼굴 넷 → 「4명으로 상품 넣기」 → 모델마다 「사진 올리기」(「들고 나와요」가 저절로 나와야 함) → 업종 · 브랜드 이름 · 상품 이름 · 꼭 할 말 → 「초안 만들기」(대본 · 0 크레딧) → 「입을 옷」 네 줄 확인 → 「이대로 초안 만들기 · 50 크레딧」. 자사몰에서 고르는 창은 시험 서버에 몰 자료가 없어 못 봤으니 여기서 같이 본다.

8. **C214 켜기**(코드 끝 1228 · 배포 전 · 원장 C214-DDL-1 → C214-H1) = 표 만들기(끝) → 음원 엔진 소리 확인(끝) → **예시 소리 만들기(서버) → 고르기 → 노트북에서 넣기** → ENV 두 줄 → 커밋 → 배포(재시작 한 번). 첫 확인 = 배경음악 한 번 → 상품 CF 초안 한 편 → 음악 바꾸기 · 셔츠 모델 CF 초안 한 편의 로고 방향.
9. C214 미검증 = 예시로 만든 고객 곡이 예시와 얼마나 비슷한지 · 글 AI 가 쓴 가사와 읽을 글의 실제 품질 · 구글 음악 · 목소리의 한국어 품질 · 서버 크롬으로 찍은 글자 그림(노트북에서만 확인) · 로고 처방의 되풀이 · C-6 이 멀쩡한 영상을 떨어뜨리는 비율.

기록만(착수 = Harold).
- 어려운 낱말 `CF_RISKY_WORDS` 에 1208 받아쓰기 엇갈린 낱말(울 · 소요웨어 · 꼬인)을 넣을지(넣으면 대사 표현이 바뀜).
- 업종 추가(수영복 · 속옷) = 레시피 하나 더 · 엔진 검열 실측 뒤.
- 수영복 업체 전용 제안 페이지 = §4 보관 영상 사용.

---

## §7 이력 색인

| 시점 | 내용 | 근거 |
|---|---|---|
| 1203 ~ 1207 | C179 숏츠 CF 엔진(Team 다리 · `ai_video_jobs` · 검사 C-2 ~ C-5 · 이미지 스튜디오 탭) · a785565b · 영상 ENV 는 넣지 않음 | 원장 C179-H1 · Team 저장소 docs/design.md §26-8 |
| 1208 | 예시 다섯 편 생성 · Harold 귀 확인 통과 · 허브 판 제작 도구 줄 결정(만들기 카드 빠짐) · 크레딧 50 / 150 | 목업 `docs/mockups/video-studio-start/` |
| 1208 ~ 1209 | **C182 영상 스튜디오 독립 메뉴** — 레시피 CT · 빈칸만 묻는 마법사 · 대본 확인 · 엔진 갈래 CT · 입음 판정 · 검열 안내 · Codex 설계 6R · 구현 11R approve · d2354863 배포 1209 09:5x(겹친 창 판정 한 곳과 함께) | 설계서 §0 ~ §12 |
| 1209 | **C182-H2** 예시 카드 = 무슨 CF 큰 글씨 · 「가상 브랜드」 작게 · 입구 카드 세 칸 이름 칸 안 두 줄 · 제작 도구 줄 이미지 · 영상 · SNS(공개 /intro 도 같은 셋) · a1f05b29 · 4ce23f7d 배포 1209 12:02 · Harold 화면 확인 → 닫힘 | 설계서 §12 |
| 1219 | **C195 모델 고르기** — 모델 표 CT 17명 · 고른 모델의 시트 · 말투 · 목소리 · 얼굴 검사 · Team 한빛 모델 표 · Codex 설계 5R · 구현 3R approve · 1a7a8c38 배포(Team 6e89f91) | [C195 설계서](2026-12-19-c195-video-model-select-design.md) |
| 1220 | **엔진 = 해피완** — 같은 대본 비교(1080p 까지) = 해피완 60 크레딧 · 시드댄스 285 · 컷 · 대사 자리도 해피완이 계획에 더 맞음 → 유지 | C197 설계서 §10 |
| 1220 ~ 1223 | **C197 여러 모델 × 여러 상품** — 출연 CT · 사진 읽기 · 짝 · 사람 수별 컷 틀 · 미성년 안전장치 · 사진 노출 칸(1221) · 69ee3548 배포(Team 68fae77) | [C197 설계서](2026-12-20-c197-video-multi-cast-design.md) |
| 1226 | **C210 여러 모델 입구 + 모델마다 상품 칸 + 옷은 AI** — 모델 창 언제나 4명까지 · 2명 이상 = 예시 없이 바로 만들기 · 사람마다 옷(`plan.outfits`) · 옷 뜻 판정 · Codex 설계 4R · 구현 2R approve · 배포 끝(94cc4ff2) | [C210 설계서](2026-12-26-c210-video-cast-outfit-design.md) |
| 1228 | **C211 ~ C213** 사진 읽기 · 고객 상품 로고 그대로 · 원본 받기 200MB 와 기한 — 배포 끝(5f06da0b · 3696bfd3 · 6b114f77) | STATUS-FEED C211 ~ C213 |
| 1228 | **C214 영상 스튜디오 2 + 음원 스튜디오** — 입구 두 묶음 · 상품만 나오는 CF · 로고 읽기 → 글 → 대조(C-6) · 음악 바꾸기 · 음원 스튜디오 · Codex 설계 6R · 구현 백엔드 5R · 화면 3R approve · 배포 끝 1230(75ec66ff) | [C214 설계서](2026-12-28-c214-video-studio-2-audio-studio-design.md) |
| 1230 | **C224 예시 교체 + 움직이는 상품 CF** — 새 예시 열둘 · 연출 둘 · 이름 글씨 색 · 옛 가상 브랜드 정리 · 지시문을 버리던 것 · 컷을 못 세던 것 · 상품 모양 흠을 놓치던 것 고침 · Codex 설계 4R · 구현 approve · 배포 전 | [C224 설계서](2026-12-30-c224-example-video-renewal-design.md) |

---

## §8 뒤집힌 판단 (다시 꺼내지 않기)

- **완성 때 1080 으로 새로 만들기** → 뺌. 새 테이크라 귀 확인 · 해상도 보장 · 참고 그림 주소 수명이 끊긴다(설계서 §2-3 · Codex 설계 1R).
- **레시피로 AI 결과를 덮어쓰기** → 뺌. AI 동작과 덮어쓴 틀이 어긋났다(2R) → 입력 계약으로(§2-1).
- **화면 판정(C-5)에 「입었는지」 더하기** → 받지 않음. 지금 손 · 받침 지시도 판정하지 않는다 · 지시를 따랐는지는 50 크레딧 시안을 보고 고객이 정한다(설계서 §3-4 끝).
- **예시 카드 큰 글씨 = 브랜드 이름** → 1209 무슨 CF 로(실제 입점 브랜드로 보임 · H2).
- **영상 스튜디오 여러 명 = 가족 예시 한 곳에서만(C197 R11)** → 1226 예시 없이 바로 만들기(등재된 가족 예시가 없어 늘 한 명만 골라졌다).
- **출연 의상 = 전원 무채색 고정** → 1226 AI 가 사람마다 정하고 서버가 선을 잡음(Harold 「분위기에 맞게 설정이 되는게 아니라?」).
- **옷을 낱말 표로 거르기 · 두 사람 상품 맞바꿈 단추** → 뺌. 멀쩡한 옷을 막고 문제 옷을 놓쳤고, 맞바꿈은 다른 상품까지 밀어냈다(C210 설계 1R).
- **흐린 로고와 견줄 때는 뒤집힘도 봐주기** → 1228 구현 1R 에서 뺌. 접수된 그 결함(셔츠 통째 뒤집힘)이 바로 흐린 로고 사진이었다. 모양만 봐준다.
- **들었는지를 기계로 재기(재생 시간 · 음소거)** → 뺌(C214 설계 4R · 5R). 잴수록 예외가 늘었다. 지키는 것 = 확인한 파일과 완성되는 파일이 같음.
- **영상 스튜디오 = 이미지 스튜디오 탭** → 1208 독립 카드(Harold 「영상 스튜디오 = 숏츠 CF 를 독립 카드로」).

---

## §9 관련 문서

- 설계서 = [C182](2026-12-08-c182-video-studio-design.md) · [C195 모델 고르기](2026-12-19-c195-video-model-select-design.md) · [C197 여러 모델 × 여러 상품](2026-12-20-c197-video-multi-cast-design.md) · [C210 모델마다 상품 칸 · 옷](2026-12-26-c210-video-cast-outfit-design.md) · 틀 원천 = [C180 DM · 이메일 첫 화면](2026-12-08-c180-dm-email-first-screen-design.md) · [C181 이미지 · 인앱 첫 화면](2026-12-08-c181-inapp-studio-first-screen-design.md)
- 이미지 스튜디오 = [FEATURE-IMAGE-STUDIO.md](FEATURE-IMAGE-STUDIO.md) · 겹친 창 판정 = `status/lessons/LESSONS_FRONTEND.md`
- 의논 · 결정 경위 = 메모리 `project_2026_1208_ai_operator_menu_restructure`
