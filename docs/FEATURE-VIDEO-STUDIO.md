# 영상 스튜디오 — 기능 상설 SoT

> **호출어 = "영상 스튜디오"** (또는 "숏츠 CF" · "C182"). 이 문서가 이 기능의 **구조 · 불변 원칙 · 지금 상태 · 남은 것 · 이력 색인**을 소유한다.
> 설계 근거 · 영향표 · 시험 목록 · 배포 기록 원문 = [C182 설계서](2026-12-08-c182-video-studio-design.md)(§12 = 배포 기록). 여기에 다시 쓰지 않는다(doc_ownership).
> 등재 = [SOT-INDEX.md §0](../status/SOT-INDEX.md) · 카드 = [STATUS-FEED C182](../status/STATUS-FEED.md#c182). 엔진 원천 = C179 숏츠 CF(Team 다리 · Team 저장소 docs/design.md §26-8).

---

## §0 30초 요약

- AI 허브 제작 도구 줄의 둘째 카드 「영상 스튜디오」 → `/video-studio`.
- 업종 예시 CF 다섯 편(가상 브랜드)을 보고 고르면, 마법사가 **모르는 칸만** 묻고 숨은 레시피가 대본 틀 · 화면 문장을 채운다.
- 순서 = 대본 확인(무료) → 시안 50 크레딧 → 귀 확인 → 완성(1080×1920) 150 크레딧.
- 대본 · 컷을 직접 쓰는 길 = `/image-studio/shorts-cf`(영상 스튜디오 소속 · 이미지 스튜디오 탭에서는 빠짐).
- **지금 = 엔진 꺼짐**(영상 ENV 안 넣음 · 1209 기준). 화면은 「준비 중」이고 차감 0. 켜는 길 = §6.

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

---

## §3 구조 — 파일별 소유

| 파일 | 소유 |
|---|---|
| `backend/src/utils/video-cf-recipes.ts` | 레시피 CT `CF_RECIPES` 다섯 · `recipeOf(id)` · 이름표 `labels`(brand · kind · item · product · say · benefit · period) · 예시 파일 sha256 |
| `backend/src/utils/video-cf.ts` | 의뢰 · 대본 꼴(`readCfBrief` · `readCfPlan`) · `planCf` · `writeCfPrompt` · 판정(`checkCfScript` · `checkCfCuts` · `cfFlagsOf` · `judgeCfDraft` · `cfProductMode`) · `buildCfPrompt` · `cfVoice(ambience)` · 검사(`checkCfFile` · `judgeCfSpeech` · 화면 판정 글) |
| `backend/src/utils/video-cf-tools.ts` | 엔진 꼴 표 `CF_ENGINE_PROFILES`(지금 빈 표 = 지금 엔진 `finalize`) · `cfEngineProfile` · `cfSubmitPath(model, stage)` · 엔진 제출 · 정규화 인자 `cfNormalizeArgs` · 화면 판정 `judgeFramesAI` · ENV 읽기 |
| `backend/src/utils/video-cf-jobs.ts` | 일 원장(`ai_video_jobs`) · 문 `videoCfGate` · 준비 `isVideoCfReady` · 갈래 · 기한 · 원본 · 완성 안내(`cfFinalNote`) · 접수 `admitVideoJob` · 일꾼 `stepVideoJob` · 검사 `runCfGates` · 쓸기 `sweepVideoCf` · 글 `VIDEO_MSG` |
| `backend/src/routes/video-cf.ts` | `GET /quote`(준비 · 단가 · 칸 꼴 · 레시피 목록) · `POST /plan` · `/check` · `/draft` · `/final` · `GET /jobs` · `/jobs/:id` · `/jobs/:id/file` |
| `backend/src/utils/ai-credit-calc.ts` | 단가 `video-cf-draft` 50 · `video-cf-final` 150(프론트 `constants/credit.generated.ts` 같은 값 · 생성 스크립트) |
| `frontend/src/pages/VideoStudioPage.tsx` | 첫 화면(입구 카드 둘) · 예시 창(목록 · 보기 · 만들기 · 대본 확인 · 진행 · 결과) · 내 영상 창 · 한 영상 값 = byId 하나 + listIds · openId |
| `frontend/src/lib/video-cf.ts` | 영상 주소 부르기 · 응답 꼴 |
| `frontend/src/pages/ShortsCfPage.tsx` | 대본 · 컷 직접 쓰기 화면 · 「영상 스튜디오로」 뒤로 단추 · 완성 확인 글 = `finalNote` |
| `frontend/src/constants/ai-operator-modules.ts` | 허브 카드 `video-studio` · 제작 도구 줄(이미지 스튜디오 · 영상 스튜디오 · SNS 채널) · `zoneModuleIdForPath`(`/image-studio/shorts-cf → video-studio`) |
| `frontend/src/components/make/hub/HubCards.tsx` · `HubModal.tsx` · `styles/make-hub.css` | 입구 카드 · 큰 창 틀(C180 공용) · `.mh-video` · `.mh-vc` · `.mh-vc.ex` |
| `frontend/public/hub/video/*.mp4` | 예시 영상 다섯(480p · 소리 · 레시피 sha256 과 시험이 대조) |
| `backend/src/content/feature-catalog.ts` | 안내 목록 `video-studio` · `shorts-cf` 입구 글 |

ENV(이름만 · 값은 서버) = `VIDEO_CF_ENGINE_MODEL` · `VIDEO_CF_ENGINE_KEY_ID` · `VIDEO_CF_ENGINE_KEY_SECRET` · `VIDEO_CF_ENGINE_FILE_HOSTS` · `VIDEO_CF_STT_MODELS` · `VIDEO_CF_FFMPEG` · `VIDEO_CF_FFPROBE`. 준비 조건 = `isVideoCfReady`(엔진 설정 · 받아쓰기 모델 · 단가 둘 > 0 · 시트 · 표식 그림 · 도구).

시험 = `backend/src/utils/__tests__/c182-video-studio-1208.test.ts`(설계서 §8 여덟 갈래) · `video-cf-1207.test.ts`(C179 엔진) · 겹친 창 = `credit-confirm-dialog-1209.test.ts`.

---

## §4 예시 · 레시피

| id | 업종 | 무슨 CF(kind) | 가상 브랜드 · 예시 상품 | 사진 |
|---|---|---|---|---|
| `beauty-kyeolon` | 뷰티 | 신상 세럼 소개 | 결온 · 겨울 보습 | 선택 |
| `clinic-thermage` | 피부과 | 시술 얼리버드 예약 | 한줄피부의원 · 써마지 FLX | 선택 |
| `fashion-soyo` | 의류 | 신상 니트 할인 | 소요웨어 · 울 케이블 니트 | **필수**(입는 상품 · 다섯 컷 모두 worn) |
| `food-ohudam` | 요식업 | 카페 평일 할인 | 오후담 · 메이플 크림 | 선택 |
| `commerce-haru` | 커머스 | 생활용품 무료 배송 | 하루곁 · 호텔 수건 4장 | 선택 |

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

- 원가 목표 = 판매가의 약 27%(1크레딧 500원 → 상한 시안 6,750원 · 완성 20,250원).
- 1208 견적(생성 0) = 해피완 1080p 한 번 78.75 플랫폼 크레딧 · 시드댄스 흐름 285 의 28%. 원화 환산(U-2) = 미검증. 계산 근거 = 설계서 §2-1.

---

## §6 남은 것 (착수 원장)

엔진을 켜는 길(순서대로 · 첫 실패에서 멈춤 · 설계서 §9).
1. **U-1** 닫힘(1220 · 공식 문서 docs.higgsfield.ai/docs/models/happy-wan/reference-to-video) — 경로 `alibaba/happy-wan/reference-to-video` · 칸 = prompt · image_urls(1 ~ 50) · duration(2 ~ 45) · resolution(기본 1080p) · aspect_ratio · generate_audio · 칸 밖 이름 거절 · 1080p = 0.20달러/초(15초 = 3달러 · 플랫폼 60 크레딧). **U-2**(플랫폼 크레딧 원화 값) = 미검증.
2. **실측 ③**(유료 · Harold 「해」 뒤에만 · 1220 C197 U1 에서 해피완 480p 여섯 편으로 대사 · 컷 · 짝 실측 · 1080p 한 번은 배포 뒤 1건으로) — 해피완 1080p 한 번 · 오후담 1편 → 원본 해상도 · 받아쓰기 둘 · 컷 · 화면 판정 · 시간 · Harold 귀 확인 → 통과하면 하루곁 · 소요웨어(모든 컷에서 니트를 입고 있어야 합격).
3. **D-1 엔진 결정** 닫힘(1220 Harold 「해피완으로 바꿔」) → `CF_ENGINE_PROFILES` 에 해피완 줄(`once` · 문서 칸 그대로 · Codex 1R approve).
4. **ENV 넣기(`VIDEO_CF_ENGINE_MODEL=alibaba/happy-wan/reference-to-video` · 결과 파일 호스트는 첫 1건에서 확인) → 배포 뒤 1건 실측**(Harold 회사 · 오후담 예시 시안 50 → 완성 150 · 1080×1920 · 15초).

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

---

## §8 뒤집힌 판단 (다시 꺼내지 않기)

- **완성 때 1080 으로 새로 만들기** → 뺌. 새 테이크라 귀 확인 · 해상도 보장 · 참고 그림 주소 수명이 끊긴다(설계서 §2-3 · Codex 설계 1R).
- **레시피로 AI 결과를 덮어쓰기** → 뺌. AI 동작과 덮어쓴 틀이 어긋났다(2R) → 입력 계약으로(§2-1).
- **화면 판정(C-5)에 「입었는지」 더하기** → 받지 않음. 지금 손 · 받침 지시도 판정하지 않는다 · 지시를 따랐는지는 50 크레딧 시안을 보고 고객이 정한다(설계서 §3-4 끝).
- **예시 카드 큰 글씨 = 브랜드 이름** → 1209 무슨 CF 로(실제 입점 브랜드로 보임 · H2).
- **영상 스튜디오 = 이미지 스튜디오 탭** → 1208 독립 카드(Harold 「영상 스튜디오 = 숏츠 CF 를 독립 카드로」).

---

## §9 관련 문서

- 설계서 = [C182](2026-12-08-c182-video-studio-design.md) · 틀 원천 = [C180 DM · 이메일 첫 화면](2026-12-08-c180-dm-email-first-screen-design.md) · [C181 이미지 · 인앱 첫 화면](2026-12-08-c181-inapp-studio-first-screen-design.md)
- 이미지 스튜디오 = [FEATURE-IMAGE-STUDIO.md](FEATURE-IMAGE-STUDIO.md) · 겹친 창 판정 = `status/lessons/LESSONS_FRONTEND.md`
- 의논 · 결정 경위 = 메모리 `project_2026_1208_ai_operator_menu_restructure`
