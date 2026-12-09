# C181 인앱 · 이미지 스튜디오 첫 화면(입구 카드 + 큰 창) · 저장소 카드 고정 설계서

> 지시 = Harold 1208 「라이브러리 고정은 모바일DM, 이메일마케팅에도 고정해주고, 나머지 시안 전부 승인하니까 끝까지 작업 마치고 보고해 설계서 쓰고 코덱스리뷰-구현-코덱스리뷰 하고 보고해」 + 「인앱도 당연히 라이브러리는 고정 이건 전부 통일」
> 스펙 = 목업 둘(승인) · `docs/mockups/inapp-start/index.html` · `docs/mockups/image-studio-start/index.html` · 틀 = C180(`docs/2026-12-08-c180-dm-email-first-screen-design.md`)
> 서버 지금 = 로컬 HEAD a903943f 소스. 같은 작업 트리에 다른 세션 미커밋 변경 있음(`DmBuilderPage.tsx` 등) → 이 작업은 그 파일을 건드리지 않는다.
> 성격 = 새 화면 설계(결함 수정 아님). 발송 · 차감 · DB · 발송 보호 파일 다섯(campaigns · spam-filter · messageUtils · results · billing) 0줄 · 백엔드 0줄.

## 0. 축 대조표(Harold 원문 → 축)

| # | 원문 | 축 | 이 축이 없으면 닫히나 |
|---|---|---|---|
| 1 | 「라이브러리 고정은 모바일DM, 이메일마케팅에도 고정」 · 「인앱도 당연히 라이브러리는 고정 이건 전부 통일」 · 「내 라이브러리까지 움직일 필요는 없을듯 … 템플릿부분들만 모션」 | A 네 메뉴 오른쪽 저장소 카드(만든 DM 띠 · 만든 이메일 받은편지함 · 만든 인앱 줄 · 이미지 라이브러리 격자) 움직임 0 · 템플릿 카드만 움직임 | 아니오 |
| 2 | 「이미지스튜디오는 … 템플릿들이 이미 있잖아 … 나눠서 브리핑식으로 모션그래픽으로」 · 「우리 템플릿이 이렇게 3개야」 | B 이미지 스튜디오 첫 화면 = 입구 둘(템플릿 · 내 라이브러리) · 템플릿 창 첫 판 = 종류 셋(제품 포스터 · 행사 포스터 · 할인 포스터 · 실제 이름 · 순서) 브리핑 → 고르면 그 종류 템플릿 목록 | 아니오 |
| 3 | 「예시 포스터 이미지는 있어야 고르기가 쉽지」 | B 카드 · 브리핑 · 목록 그림 = 실제 템플릿 예시 그림(`exampleUrl`) | 아니오 |
| 4 | (메모리 1208) 「인앱도 몇 가지 형태를 아예 템플릿화」 · 개수 묻기 「슬라이드에 들어갈 이벤트가 몇 가지인가요?」 | C 인앱 첫 화면 = 입구 둘(템플릿으로 시작 · 만든 인앱) · 유형 창(유형 여덟) · 마법사(빈칸만 묻기 · 개수만큼 펼침) → 지금 편집 화면 | 아니오 |
| 5 | 「핸드폰창 배젤좀 얇고 깔끔하게 … 아이폰 프로맥스급으로 … 안테나랑 배터리 표시도」 | C 휴대폰 그림 = 430 × 932 비율 · 얇은 테 · 상태줄(시각 · 안테나 · 와이파이 · 배터리) | 아니오 |
| 6 | 「나머지 시안 전부 승인」 | B · C 목업 두 장이 스펙(제품에 없는 것은 §3 에서 빼고 알림) | 아니오 |
| 7 | (메모리 1208) 첫 화면 = C180 꼴(좌 = 템플릿 · 우 = 만든 것 저장소 · 누르면 큰 창) | B · C 같은 부품(`HubModal` · `MinePagerModal` · `make-hub.css`) 재사용 | 아니오 |

빠진 축 0.

### 0-1 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0

| 바뀌는 자리 | 그 회사가 지나가나 | 근거 |
|---|---|---|
| DM · 이메일 첫 화면 저장소 카드 | 아니오 | C180 그대로 요금제 문(`DmBuilderPage.tsx:1018` · `EmailCampaignsPage.tsx:831`) 뒤 |
| 이미지 스튜디오 첫 화면 | 아니오 | `App.tsx:658 <PlanGate featureId="image-studio">` 뒤(무료체험 회사는 지나가나 생성 · 체험 차감 경로 0줄) |
| 인앱 첫 화면 | 아니오 | `App.tsx:603 <PlanGate featureId="inapp-message">` 뒤 |
| 직접발송 · 타겟 발송 · 예약 · 결과 · 차감 · 백엔드 | 아니오 | 0줄 변경 |

## 1. 지금 코드(소스에서 읽은 사실)

| # | 자리 | 지금 |
|---|---|---|
| 1 | 만든 DM 띠 `components/make/hub/HubCards.tsx:238 Belt` | 3장 이상이면 `useTick(2400)` 으로 한 칸씩 흘러감 · 되감기 |
| 2 | 만든 이메일 줄 `HubCards.tsx:312 Inbox` | 5통 이상이면 2.6초마다 위에서 한 줄씩 들어옴(`setInterval` · `fresh`) |
| 3 | 큰 창 `HubModal.tsx` | `tone: 'dm' \| 'email'` · `if (!open) return null`(닫으면 언마운트) · 포털 0 · z 1000 · ESC = 맨 위 창만 |
| 4 | 만든 것 창 `HomeParts.tsx:29 MinePagerModal` | `tone: 'dm' \| 'email'` · 다섯 장씩 · 거름 · 찾기 · 정렬 · ← → |
| 5 | 이미지 스튜디오 고르기 `ImageStudioPage.tsx:566 ~ 575` | 만드는 방법 탭(템플릿 · 의뢰서) · `<div hidden={mode !== 'template'}><div hidden={stage !== 'gallery'}><TemplatePicker … rootExtra={libraryStrip} …/>` · 숨김 = 보던 쪽 유지(시험 `image-studio-picker-channel-1016.test.ts:144`) |
| 6 | 라이브러리 띠 `ImageStudioPage.tsx:471 libraryStrip` | 소재 14장 가로 띠 · 누르면 발사대(`assetAction` · 채널 버튼) · 「전체 보기 · 관리」 = `AssetLibraryPickerModal`(`:799` · 찾기 · 지우기 · 옛 2xl 창) |
| 7 | 템플릿 부품 `components/studio/TemplatePicker.tsx` | 소비처 넷(스튜디오 · `StudioInsertModal` · `StudioDesign` · `LineHeadlineStep`) · 첫 판 = 트랙 카드 셋(`TRACK_CARDS:41` 제품 · 행사 · 할인) + 카테고리 카드 → 카테고리 → 10장씩 · 카드 칩 `:289` = 할인 템플릿도 「제품」(결함) |
| 8 | 소재 자료 `GET /api/assets` | `kind`(uploaded · generated · nukki · variant · `utils/assets.ts:37`) · `channel_spec` · `bytes` · `created_at` · `usage`(used · limit) |
| 9 | 인앱 첫 화면 `InAppMessagesPage.tsx:980 ~ 1215` | 한 줄 입력 · 빠른 시작 카드 다섯(AI 생성 · 채널 고르기 창) · 「직접 만들기」 웹 · 앱 카드 둘(`:1040` · 빈 채널 화면으로) · 「최근 인앱 메시지」 6장(`:1078` · 누르면 폰 미리보기 창 → 수정) |
| 10 | 첫 화면 자료 `:556 ~ 567` | `GET /api/cdp/inapp`(채널 무관) → `.slice(0, 6)` |
| 11 | 편집 화면 시작 | 입구 갤러리 `onPick(seed)` → `setEditing({ ...EMPTY_FORM, ...seed, channel, status: 'paused' })`(`:1541`) · 편집기(`EditModal`)는 채널 화면에서만 그림 → 첫 화면에서 열 때는 `setChannel(ch)` 와 함께(`:1191` 선례) |
| 12 | 시작 상태 부품 `components/inapp/inappStarters.ts` · `inappSlides.ts` | `BENEFIT_SLOT`(혜택 = 직접 작성 자리 · 게시 전 서버가 막음) · 사진은 비운 채 시작(가짜 사진 게시 0) · `layoutStyle` · `newSlideKey` · `designForKey` · `posterLayoutOfKey` · `MAX_SLIDES 5` · 앱 허용 모양 `APP_LAYOUT_KEYS` = 통짜 시트 · 사진 위 글 · 가운데 팝업 · 하단 시트 |
| 13 | 모양별 실렌더(SDK `sdk-js/src/inapp.ts`) | 위쪽 한 줄(toast) = 제목 · 본문만 · 버튼 · 링크 0(`:1797`) · 떠 있는 버튼 = 첫 버튼 글 · 주소(`:1851`) · 오른쪽 아래 카드 · 가운데 팝업 = 버튼 있음 |
| 14 | 트리거 칸 `:3557 ~ 3640` | `trigger_event` + `trigger_conditions`(`scroll_percent` · `time_on_page_seconds`) · 앱 = 실행 시 고정 · 빈도 `display_frequency` |
| 15 | 블록 `components/inapp/BlockPreview.tsx:60` | 가운데 팝업 = 모든 블록 · 상품 블록 칸 = `name` · `image` · `price` · `discount_price` · `link_url` · 포스터(`full_image`) = 블록 0 |
| 16 | 고르기 부품 | `MallProductPickerModal`(상품 · `max`) · `AssetLibraryPickerModal`(소재 · 하나) · `InAppDmLinkPicker`(내 DM 주소) · 업로드 `/api/cdp/inapp/upload-image`(페이지 `uploadImageReturnUrl:925`) |
| 17 | AI 문안 | `/api/cdp/inapp/ai-generate` = 크레딧 경로 · 「쓴 문안만 다듬기」 무료 경로 없음 |
| 18 | 게시 점검 `inappSlides.ts:163 publishDefectOf` | 제목 필수 · 장 있는 포스터 밖은 본문 필수 · 채울 자리 글자 · 포스터 장마다 사진 · 점검 대상 = 편집기 `buildPayload`(`:2033` · 장 = `messagePatchFromSlides` 첫 장 제목이 제목 · 블록 메시지 = headline 블록이 제목 · body 블록 없으면 headline 이 본문 · 앱 = 블록 저장 0) |
| 19 | 카운트다운 | 웹 블록 `{ type: 'countdown', ends_at, label }`(`BlockPreview.tsx:210` · 편집기 `:4896`) · 앱 기본형 = 블록 0(`:1856`) → 앱은 남은 시간 그림 0 · 게시 종료 칸 = `endAt` · `end_at` 함께(`:3433`) |
| 20 | 재방문 판별 | 세그먼트(`inapp-segment-matcher.ts` = 등급 · 지역 · 나이 · 구매액 · 최근 활동 · 담기 · 구매 · 본 페이지) · SDK 저장 키(익명 id · 하루 보지 않기)에 「다시 온 방문」 조건 0 |
| 21 | 창 층 판정 `HubModal.tsx:14 isTopDialog` | 문서 순서로 뒤에 보이는 `[role="dialog"]` 가 있으면 ESC · Tab 을 넘김 · 소재 고르기(`AssetLibraryPickerModal` 포털) · 상품 고르기(`MallProductPickerModal`) · 웹 표시 막힘 안내(`InAppDisplayBlockModal`) = role 없음(판정에 안 잡힘) · `ModalBase` = role 있음 |
| 22 | 빈 저장소 그림 `HubCards.tsx:299 · :359` | 고스트 둘(`mh-ghostL/R`) · 떠오름(`mh-floaty`) · 더하기 링(`mh-ring`) 이 계속 움직임(`make-hub.css:155 ~ 177`) |
| 23 | 그 밖 대조(2R) | 사진 점검 = `template === 'full_image'`(사진 위 글 · 통짜)만(`inappSlides.ts:180`) · 시작본 빈 주소 = `action_url: ''`(`inappStarters.ts:60 · 74`) · 편집기 끝나는 때 = `datetime-local` 값 → `new Date(v).toISOString()` 을 `endAt` · `end_at` 둘에(`:3441`) · 같은 변환 CT = `components/DateTimeField.tsx:29 localInputToIso`(브라우저 시계 · 이메일 · 인앱 · 캘린더 · DM 예약 공용 `DateTimeField` 와 같은 뜻) · 끝나는 때 글자 CT = `components/inapp/legacy-app-view.ts:7 inAppDeadlineText`(한국 시각 「11월 30일 23:59」 · 서버 `inapp-message.ts:1548` 과 같은 값 = `c114-inapp-serve-1108.test.ts:168`) · Tab 가둠 = `HubModal` 키 effect 하나(grep `useFocusTrap` 등 0 · 초점이 창 밖이면 다음 Tab 이 창 첫 · 끝 칸으로 `:49`) · 첫 화면 폰 미리보기 창(`:1139`) = role 0 · 키 처리 0 · 두 고르기 창 = 초점 · 키 처리 0 · 지금 관리 창 지우기 = 목록에서 빼고 사용량을 그 바이트만큼 뺌(`AssetLibraryPickerModal.tsx:92 ~ 95`) |

## 2. 바뀌는 화면

### 2-1 저장소 카드 고정(넷 · 축 A)

- DM `Belt` = 움직임 0 · 카드 폭에 들어가는 만큼(`floor((폭 + 14) / 132)` 장 · 최소 1) 최근 순으로 가운데 정렬 · 강조 카드 없음. 타이머 · 되감기 코드 삭제.
- 이메일 `Inbox` = 움직임 0 · 최근 4통 고정. 타이머 · `fresh` · 들어오는 애니메이션 삭제(CSS `mh-rowIn` · `mh-rowWash` 함께 삭제).
- 인앱 만든 인앱 카드(§2-5) · 이미지 라이브러리 카드(§2-2) = 처음부터 고정 그림.
- 템플릿 카드(부채 · 책 · 주소 줄 · 종류 셋 · 휴대폰)는 지금처럼 움직임.
- 빈 저장소 그림도 고정(Codex 설계 1R #7) = 빈 상태 그림 한 곳 `MineEmpty({ shape, title, sub })`(`HubCards.tsx` · 네 카드가 같이 씀) · 점선 틀 + 더하기 + 글 · 고스트 둘 삭제 · CSS `mh-floaty` · `mh-ring` · `mh-ghost*` 규칙 · 키프레임 삭제. 불러오는 중 뼈대(`mh-skel` 깜빡임)는 잠깐 보이는 읽는 중 표시라 그대로.

### 2-2 이미지 스튜디오 첫 화면(목업 그대로 · 축 B)

- 만드는 방법 탭(템플릿 · 의뢰서)은 그대로 둔다. 템플릿 탭 · 고르기 단계 = 입구 카드 둘(`mh mh-studio mh-hub mh-two`).
  - 왼 「템플릿으로 만들기」: 종류 셋이 나란히 · 1.5초마다 한 칸씩 차례로 다음 예시 그림으로 넘어감(그 칸 강조) · 칩 「템플릿」 「종류 셋 · N종」(N = 받은 목록 수) · 아래 글 「제품 포스터 · 행사 포스터 · 할인 포스터 중에 고르면 그 종류 템플릿만 보여 드려요」 · 누르면 템플릿 창.
  - 오른 「내 라이브러리」: 최근 소재 12장 4 × 3 고정 격자(종류 글씨 얹음) · 칩 「저장 소재 N」 「만든 그림 a」 「상품 사진 b」 · 저장 공간 막대 · 누르면 라이브러리 창 · 소재 0 = 빈 상태(누르면 템플릿 창) · 불러오기 실패 = 다시 불러오기(C180 `MineCard` 와 같은 세 상태).
- 종류 예시 그림 = 템플릿 목록 답의 `exampleUrl`(있는 것만 · 카테고리마다 하나씩 앞에서) · 목록은 `TemplatePicker` 가 한 번 받고 `onCatalog` 로 넘긴다(두 번 받지 않음).
- 의뢰서 탭 · 2 단계(문구 · 상품) · 3 단계(완성 포스터) · 생성 · 체험 · 저장 · 발사대 = 0줄.

### 2-3 이미지 템플릿 창(축 B · B-3)

- `HubModal tone="studio" keepMounted` · 제목 「어떤 포스터를 만들까요?」.
- 첫 판 = 종류 셋 브리핑 카드(목업 `brief3`): 예시 그림 더미(4장 · 2.1초마다 맨 앞 장이 날아가고 다음 장이 뒤에 붙음) · 「템플릿 N종」 · 이름 · 설명 줄 셋(넘어갈 때마다 하나씩 켜짐) · 넣을 것 칩 · 「OO 템플릿 보기」. 설명 줄 · 넣을 것 = `TRACK_CARDS` 에 칸 추가(이름 · 순서 그대로 · 한 곳).
  - 제품 포스터 = 「내 상품이 주인공이에요 / 제품 사진을 넣으면 원본 그대로 두고 / 배경과 문구를 새로 그려요」 · 넣을 것 = 제품 사진 · 문구
  - 행사 포스터 = 「멤버십 데이, 오픈, 시즌 행사 안내예요 / 제품 없이 / 행사명과 문구만으로 완성돼요」 · 넣을 것 = 행사명 · 문구
  - 할인 포스터 = 「원래 가격과 판매가, 2+1, 세트가를 / 정해진 자리에 크게 넣어요 / 숫자만 넣으면 돼요」 · 넣을 것 = 상품 사진 · 가격 · 기간(선택)
- 종류를 누르면 = 그 종류 목록: 도구줄 [← 종류] · 종류 고르기(이름 + 수) · 찾기 / 카테고리 칩(전체 + 카테고리 · 우리 업종 앞) · 세부 칩(지금 그대로) / 10장씩 카드(예시 그림 · 이름 · 카테고리 · 추천 용도) · 쪽 넘김(지금 그대로).
- 고르면 = 지금 그대로 `onPick` → 2 단계(문구 · 상품). 창은 `open = tplOpen && stage === 'gallery' && !busy`(`busy = !!busyMsg || !!make.busyMsg` · `ImageStudioPage.tsx:463` 지금 값) 라 단계가 바뀌거나 생성 중이면 숨고(언마운트 0 · 보던 쪽 유지) 「템플릿으로」 되돌아오면 같은 쪽으로 다시 보인다. 닫기 = `tplOpen` 끔.
- 구현 = `TemplatePicker` 에 선택 prop `hub?: { track: StudioTrackKind | null; onTrack(k) }` · `onCatalog?(list)`. `hub` 를 주면 첫 판(트랙 카드 + 카테고리 카드) 대신 브리핑(트랙 null) · 종류 목록(트랙 있음)을 그린다. `hub` 없는 소비처 셋 = 지금 화면 그대로.
- 카드 칩 `:289` = `studioTrackOf(t)` 로 「제품 · 행사 · 할인」(할인 템플릿에 「제품」이 붙던 표시 결함 · 소비처 넷 모두 고침).

### 2-4 이미지 라이브러리 창(축 B)

- `HubModal tone="studio"` · 제목 「내 라이브러리」 · 도구줄 = 거름(전체 · 만든 그림 · 상품 사진 · 올린 사진 + 수) · 찾기 · 「N MB / M GB 사용」.
  - 찾기 = 지금 관리 창과 같은 서버 찾기(Codex 설계 1R #4) · `GET /api/assets?q=`(파일 이름 · 프롬프트 · 서버 200건) · 입력 0.25초 멈춤 뒤 · 요청 순번 가드(늦게 온 옛 답 버림 · `AssetLibraryPickerModal:52 ~ 69` 와 같은 방식) · 찾기 비우면 처음 목록. 창이 받은 목록은 창 안에 따로 든다(첫 화면 카드 목록과 분리).
  - 종류 판정 한 곳 `studioLibKindOf(kind)` = generated · variant → 만든 그림 / nukki → 상품 사진 / uploaded · 그 밖 → 올린 사진.
- 격자 5열(1100 이하 4 · 900 이하 3 · 760 이하 2) · 카드 = 그림 · 이름 · 「종류 · 날짜 · 크기」 · 누르면 지금 발사대(`assetAction` · 채널 버튼 · 다른 규격) · 오른 위 지우기(확인 창 `ConfirmModal` → `DELETE /api/assets/:id` → 성공 처리 = 아래 자료 줄 · 실패 = 알림).
- ZoneFrame 동작 「저장 소재 관리」 = 이 창을 연다 → `AssetLibraryPickerModal` 은 이 화면에서 빠진다(부품은 다른 화면이 계속 씀).
- 자료 = 창이 열릴 때 · 찾기마다 `/api/assets` 를 직접 읽고 `kind` · `created_at` · `bytes` · `usage` 를 그대로 든다(지금 `loadLibrary` 는 `kind` · `created_at` 를 버림 → 페이지 `LibAsset` 에도 `kind` · `createdAt` 를 더해 첫 화면 카드의 종류 글씨 · 칩 수를 채움). 창 목록 · 사용량을 쓰는 순서 한 줄(Codex 설계 2R #4 · 3R #3 · 4R #1 = 같은 부류 · 뿌리 = 찾기 답(서버 값)과 지우기 답(그 자리 빼기) 둘이 순서 없이 같은 상태를 씀) = 지우기를 보내기 전에 요청 순번을 올려 나가 있는 찾기 응답을 모두 버리고 · 지우기가 끝날 때까지 찾기를 보내지 않음(찾기 글자는 계속 칠 수 있고 마지막 글자만 기억) · 다른 지우기 단추는 막음 → `DELETE` 답의 뜻 판정 한 곳 = 「그 소재가 이제 서버에 없다」 = 200(지움) · 404(이미 지워짐 · 다른 탭 · 다른 사람 · Codex 설계 5R #1) → 지우기 전 서버 값(그 소재가 들어 있던 목록 · 같은 답의 사용량) 위에 그 자리에서 한 번만 목록에서 빼고 사용량에서 그 `bytes` 를 뺌(지금 관리 창 `AssetLibraryPickerModal.tsx:92 ~ 95` 와 같은 빼기 · 404 는 알림 「이미 지워진 소재예요」 함께) / 그 밖(409 쓰는 곳 있음 · 403 · 503 · 망 오류) = 목록 · 사용량 그대로 + 알림 → 어느 쪽이든 끝나면 마지막 찾기 글자로 `/api/assets` 를 다시 읽어 서버 값으로 맞춤 · 이 다시 읽기가 실패하면 그때 상태(빼 둔 목록 · 사용량)를 그대로 두고 알림만(목록을 비우지 않음) · 「서버에 없다」 답이면 페이지 `loadLibrary` 로 첫 화면 카드도 다시 읽음. 같은 부류가 넷(2R #4 · 3R #3 · 4R #1 · 5R #1) 나온 까닭 = 응답 조합(성공 · 다시 읽기 실패 · 겹친 찾기 · 404)을 갈래마다 따로 적어 왔음 → 이 줄로 「쓰는 순서 하나 + DELETE 답 뜻 판정 하나」 로 묶음.
- 발사대 창(`assetAction` · `:742` · z 2400) = 라이브러리 창(`HubModal`) 위에 뜨므로 겉 틀에 `role="dialog" aria-modal="true"` + ref + `useDialogKeys(ref, !!assetAction, () => setAssetAction(null))`(자체 점검 · 지금 role 0 이라 ESC 를 누르면 뒤 라이브러리 창이 닫히고 발사대만 남음) → ESC = 발사대만 닫힘 · 닫히면 연 자리로 초점(§2-9). 의뢰서 탭 라이브러리 띠에서 연 발사대도 같은 창이라 ESC · Tab 만 새로 생김.
- 그리는 자리(Codex 설계 6R #1) = 맨 위 판정은 `isTopDialog` 한 곳이 문서 순서로 한다(z 를 읽지 않음) → 라이브러리 창(`StudioLibraryModal`)을 페이지 창 무리 맨 앞(발사대 `:742` 앞)에 그린다. 그 위에 뜨는 창 = 발사대 · 페이지 확인 창(`:794` `ConfirmModal` · role 있음) · 다른 규격 창(`:795` `DesignVariantModal` = `ModalBase` · role 있음 · 라이브러리 창이 열린 채 발사대 「이 그림으로 다른 규격」 에서 뜸) · 처리 오버레이가 모두 문서 순서로 뒤 → 규칙을 고치지 않고 그대로 맞음. 라이브러리 창 지우기 확인 창은 창 안(`HubModal` `after` 칸)에 그려 같은 규칙.

### 2-5 인앱 첫 화면(목업 그대로 · 축 C)

- 한 줄 입력 · 빠른 시작 카드 다섯 · 채널 고르기 창 · AI 생성 = 0줄.
- 「직접 만들기」 절 · 「최근 인앱 메시지」 절(`:1040 ~ 1104`) → 입구 카드 둘(`mh mh-inapp mh-hub mh-two`):
  - 왼 「템플릿으로 시작」: 휴대폰(프로맥스 비율 · 얇은 테 · 상태줄) 안 쇼핑몰 화면 위로 유형이 4.2초마다 차례로 뜸 · 좌우에 유형 이름 목록(지금 것 강조) · 칩 「템플릿」 「유형 여덟 가지」 · 「유형을 고르면 몇 가지만 묻고 우리 회사 인앱으로 채워 드려요」 · 누르면 유형 창.
  - 오른 「만든 인앱」: 최근 6줄 고정(유형 이름 · 날짜 · 제목 · 표시 · 클릭률 또는 「편집 중 · 발행 전 과금 없음」 · 상태 칩) · 칩 「만든 인앱 N」 「켜짐 a」 「초안 b」 「멈춤 c」 · 누르면 만든 인앱 창 · 0 = 빈 상태(누르면 유형 창) · 읽기 실패 = 다시 불러오기.
- 그 밖에(작은 줄) = 「빈 편집기에서」(지금 「직접 만들기」 = 웹 · 앱 채널 화면으로) 두 단추를 남긴다(빈 채널 화면 입구를 잃지 않게 · 웹 막힘이면 지금 안내 창).
- 첫 화면 자료 = 같은 `GET /api/cdp/inapp` · `.slice(0, 6)` 를 없애 전체를 들고(창이 다섯 장씩 넘김) 카드는 앞 6줄만 그림 · 거름은 지금처럼 0(A/B 변형도 지금 최근 목록처럼 들어감 · Codex 설계 1R #5) · 읽기 실패 상태를 새로 든다(지금 = 조용히 빈 목록 → 카드 「다시 불러오기」).

### 2-6 인앱 유형 창(축 C)

- `HubModal tone="inapp"` · 「템플릿으로 시작」 · 도구줄 = 묶음(전체 · 알리기 · 혜택 · 상품 · 붙잡기 + 수) · 띄울 곳(웹 자사몰 · 모바일 앱).
- 왼 = 유형 카드(작은 휴대폰 그림이 움직임 · 이름 · 한 줄 · 꼬리표) · 아래 = 고른 유형 이름 · 설명 · 꼬리표 + 「이 유형으로 만들기」 / 오른 = 큰 휴대폰 미리보기(예시 브랜드 그림 · 「예시 브랜드예요 · 만들 때 우리 회사 사진과 글로 바뀌어요」).
- 앱을 고르면 앱에 없는 유형(상품 추천 · 장바구니 · 떠 있는 버튼)은 숨김. 웹이 막힌 회사(`webBlocked`)가 웹 유형으로 만들기를 누르면 유형 창을 닫고 지금 안내 창(`InAppDisplayBlockModal` · 페이지 `:1207` 그대로)을 띄운다(두 창이 겹치지 않음).
- 유형 여덟 = 유형표 CT `components/inapp/inappTypes.ts`(§2-7 표가 원본 · 화면 · 마법사 · 시작 상태가 이 표 하나를 읽음).

### 2-7 인앱 마법사(축 C · 빈칸만 묻기 · 개수 펼침)

- `HubModal tone="inapp"`(유형 창 위에 뜸 · ESC = 맨 위만) · 제목 「OO 만들기」 · 왼 = 단계 막대 · 질문 하나 · [이전] [다음] / 오른 = 큰 휴대폰 미리보기(답할 때마다 바뀜 · 슬라이드는 실제로 넘어감).
- 질문(유형표 `q`) · 「건너뛰면 빈칸으로 두고 편집 화면에서 채워요」. 마지막 = 요약(유형 · 개수 · 혜택 · 띄우는 때 · 띄울 곳) → 「편집 화면 열기」 = `setChannel(ch)` + `setEditing({ ...EMPTY_FORM, ...seedOf(답) , channel: ch, status: 'paused' })` = 지금 편집기 · 저장 · 게시 · 과금 흐름 그대로(마법사는 저장 · 과금 0).

| 질문 | 화면 | 들어가는 값 |
|---|---|---|
| count | 숫자 단추(유형 범위) + 펼쳐지는 카드 더미 | 장 · 상품 수 |
| photos · photos1 · posters | 칸마다 [올리기](업로드 → 주소) [라이브러리](`AssetLibraryPickerModal`) | 장 그림 · 메시지 그림 |
| copy | 칸마다 한 줄(포스터형 = 「목록과 화면 읽기에 쓰는 이름」 안내) | 장 제목(첫 장 = 메시지 제목) |
| link · link1 | 칸마다 주소 칸 + [자사몰 상품](`MallProductPickerModal max 1` → 상품 주소) [내 DM](`InAppDmLinkPicker`) · link1 = 버튼 글 칸 함께 | 버튼 · 그림 이동 주소 |
| benefit | 혜택 한 줄 · 이벤트형 = 끝나는 때(`datetime-local`) 함께 | 혜택 자리 · `end_at` · `endAt` |
| line | 안내 한 줄 + 덧붙일 말 한 줄 | 제목 · 본문 |
| line2 | 버튼 글 + 설명 한 줄(목록에서 알아보는 글) | 버튼 글 = 제목 · 설명 = 본문 |
| products | [자사몰 상품 고르기](`max` = 개수) · 고른 카드 | 상품 블록 |
| when · when2 | 들어오자마자 · 10초 머문 뒤 · 절반 내렸을 때 · 장바구니 볼 때 · 나가려 할 때(when2 = 뒤 둘) · 앱 = 묻지 않음(앱 실행 시) | `trigger_event` · `trigger_conditions` |

유형표(`inappTypes.ts` · 시작 상태 `seedOf` = 이 표대로 · ⛔ 혜택 지어내기 0 · 빈 혜택 = `BENEFIT_SLOT` · 빈 사진 = 포스터 계열(슬라이드형 · 포스터형 = `full_image`)만 빈 칸(게시 점검이 막음) · 그 밖 유형은 그림 자리를 넣지 않음(웹 = `media` 블록 0 · 앱 = `image_url` 빈 값 · 사진 없이 완성 · Codex 설계 2R #2) · 예시 그림은 미리보기에만):

| 유형 | 묶음 | 채널 | 질문 | 시작 상태(편집기) |
|---|---|---|---|---|
| 슬라이드형 | 알리기 | 웹 · 앱 | count(2 ~ 5 · 기본 3) · photos · copy · link · when | 사진 위 글(`overlay`) · 장 n(그림 · 제목 · 버튼 「자세히 보기」 + 주소 · 그림 이동 주소) · 하루 보지 않기 |
| 포스터형 | 알리기 | 웹 · 앱 | count(1 ~ 5 · 기본 2) · posters · copy · link · when | 통짜 포스터(`baked_sheet`) · 장 n(그림 · 이름 = 장 제목 · 그림 이동 주소) |
| 이벤트형 | 혜택 | 웹 · 앱 | benefit(+ 끝나는 때) · photos1 · link1 · when | 웹 = 가운데 팝업 블록(그림 · 라벨 EVENT · 제목 = 혜택 · 본문 = 「{마감}까지」 · 남은 시간 `countdown`(ends_at · 「마감까지」) · 버튼 + 주소) / 앱 = 가운데 팝업 기본형(그림 · 라벨 EVENT · 제목 = 혜택 · 본문 = 「{마감}까지」 · 버튼 + 주소 · 남은 시간 그림 0) · 끝나는 때 = `datetime-local` 칸 · 편집기와 같은 변환 CT `localInputToIso`(§1 #23) 한 값에서 `endAt` · `end_at` · `ends_at` · {마감} = `inAppDeadlineText(그 값)`(예 「12월 24일 19:30」 · 한국 시각 · 서버 · 레거시 앱 그림과 같은 글자 · Codex 설계 2R #3) · 칸의 뜻 = 브라우저 시계(편집기 `:3441` · 공용 `DateTimeField` 와 같음 · 한국 밖 브라우저면 미리보기 본문에 한국 시각으로 바뀐 글자가 바로 보임 · 마법사만 한국 시각으로 읽으면 넘겨받은 편집기가 다른 시각을 보여 줌 · Codex 설계 3R #1 판정) · 끝나는 때 없으면 본문 = 혜택 · 남은 시간 블록 0 · 사진 건너뜀 = 그림 블록 0 |
| 링크형 | 알리기 | 웹 · 앱 | line · link1 · when | 웹 = 오른쪽 아래 카드(`slide_in`) · 앱 = 하단 시트(`bottom_banner`) · 제목 = 안내 한 줄 · 본문 = 덧붙일 말 · 버튼 + 주소 |
| 상품 추천형 | 상품 | 웹 | count(2 ~ 4 · 기본 3) · products · when | 가운데 팝업 블록 = 라벨 PICK · 제목 「이번 주 추천」(= 메시지 제목 · 본문) · 상품 블록 n(이름 · 그림 · 가격 · 할인가 · 상품 주소) |
| 장바구니 붙잡기형 | 붙잡기 | 웹 | benefit · when2 | 오른쪽 아래 카드 · 제목 「장바구니에 담아 두신 상품이 있어요」 · 본문 = 혜택 · 버튼 「장바구니 보기」(`/order/basket.html` · 지금 시작본과 같음) |
| 이름 불러 환영형 | 붙잡기 | 웹 · 앱 | benefit · photos1 · link1 | 가운데 팝업 · 라벨 WELCOME · 제목 「%이름%님, 반가워요」(모르는 방문자 = 「고객님」 · 개인화 CT) · 본문 = 「들러 주셔서 고마워요」 + 혜택 · 그림 · 버튼 · 세션당 1회 |
| 떠 있는 버튼형 | 혜택 | 웹 | line2 · link | 떠 있는 버튼 · 첫 버튼 = 버튼 글 + 주소 · 제목 = 버튼 글 · 본문 = 설명 |

- 게시 점검 계약(Codex 설계 1R #2 · §1 #18) = 질문에 다 답하면(사진 · 주소 · 글 · 혜택 · 끝나는 때) `publishDefectOf(편집기 buildPayload 꼴)` = 결함 0. 건너뛴 칸만 편집기에서 채운다. 이 계약을 시험이 여덟 유형 × 채널로 고정(§6-2).
- 건너뛸 수 있는 답(Codex 설계 2R #2 · 마법사 「나중에」 · 결과는 `publishDefectOf` 가 실제로 보는 칸만 약속):

  | 건너뛴 답 | 시작 상태 | 게시 점검 |
  |---|---|---|
  | 혜택(이벤트 · 장바구니 · 환영) | `BENEFIT_SLOT` | `placeholder` 로 막음 → 편집기에서 채움 |
  | 사진(슬라이드형 · 포스터형) | 그 장 `image_url: ''` | `slide_image` 로 막음 |
  | 사진(이벤트형 · 환영형) | 그림 블록 · `image_url` 0 | 결함 0(사진 없이 완성) |
  | 주소(link · link1) | `action_url: ''`(지금 시작본과 같음 · §1 #23) | 점검 대상 아님 |
  | 끝나는 때(이벤트형) | 본문 = 혜택 · 남은 시간 블록 0 · `endAt` 없음 | 결함 0 |
  | 띄우는 때 | 들어오자마자(`page_load`) | 점검 대상 아님 |
  | 글(copy · line · line2) · 상품 | 건너뛰기 없음(필수 · 빈 값이면 「다음」 잠김) | — |
- 공통 = 하루 1회(`once_per_day` · 환영형 = 세션당 1회) · 초안(`paused`) · 앱 = 트리거 칸을 쓰지 않음(편집기가 앱 = 실행 시로 고정).
- 띄우는 때 → 트리거 = 들어오자마자 `page_load` · 10초 `time_on_page`(10) · 절반 `scroll`(50) · 장바구니 `cart_view` · 나가려 할 때 `exit_intent`.
- 마법사 안 고르기 창(소재 · 상품 · 내 DM) = 마법사 `HubModal` 의 `after` 에 그림 · 소재 · 상품 고르기 창 · 웹 표시 막힘 안내에 `role="dialog" aria-modal="true"` 를 더해 `isTopDialog` 에 잡히게 한다(Codex 설계 1R #6 · §2-9) → 고르기 창이 열려 있으면 ESC · Tab 을 뒤의 마법사 · 유형 창이 받지 않음. 두 고르기 창은 `HubModal` 과 같은 키 훅 `useDialogKeys` 를 써서 열리면 창 안 첫 조작 칸으로 초점 · Tab 창 안 순환 · ESC = 그 창만 닫힘 · 닫히면 연 단추로 초점(Codex 설계 2R #1 · §2-9).

### 2-8 만든 인앱 창

- `MinePagerModal tone="inapp"` · 거름 = 전체 · 켜짐 · 초안 · 멈춤 · 보관함(+ 수) · 찾기(제목) · 정렬 = 최근 순 · 클릭률 높은 순 · 다섯 장씩.
- 상태 판정 한 곳 `inappChipStatus(m)` = active → 켜짐 · paused + 게시 과금 이력 → 멈춤 · paused + 이력 없음 → 초안 · archived → 보관함(채널 목록 `:1483` · 거름 `:1434` 과 같은 규칙).
- 카드 = 표지(메시지 그림 · 없으면 첫 장 그림 · 둘 다 없으면 빈 줄 그림) · 상태 칩 · 「모양 이름 · 날짜」(`LAYOUT_INFO[layoutKeyOf(m)]`) · 제목 · 「표시 N · 클릭률 x%」 또는 「발행 전」.
- 카드 본체를 누르면 = 상태와 관계없이 지금 폰 미리보기 창(`previewMsg` · 그 안 「수정」 = 지금 그대로 · Codex 설계 1R #5 · 지금 최근 목록과 같은 경로). 미리보기 창은 이 창(`HubModal`) 위에 뜨므로 겉 틀에 `role="dialog" aria-modal="true"` + ref + `useDialogKeys(ref, !!previewMsg, () => setPreviewMsg(null))` → ESC = 미리보기만 닫힘 · 뒤 만든 인앱 창 그대로 · 닫히면 연 자리로 초점(§2-9 초점 되돌림 계약 · 자체 점검). 카드 아래 따로 단추 하나 = 초안 · 멈춤 「이어서 만들기」(채널 + 편집기) · 켜짐 「성과 보기」(채널 + `openDrillDown`) · 보관함 = 따로 단추 0.

### 2-9 큰 창 껍데기 · 공용 부품

- `HubModal` · `MinePagerModal` = `tone` 에 `'studio' | 'inapp'` 추가 · `keepMounted?: boolean`(참이면 닫혀도 그대로 두고 덮개에 `hidden` · 초점 · 몸 스크롤 잠금 · 키는 열렸을 때만 · 지금 소비처 = 값 안 줌 = 지금 그대로).
- `make-hub.css` = `.mh-studio`(주황 #ea580c · 목업 그대로) · `.mh-inapp`(장미 #e11d48 · 목업 그대로) 강조색 · `.mh-ov[hidden]{display:none}` · 새 무대(종류 셋 · 라이브러리 격자 · 휴대폰 · 유형 줄 · 브리핑 · 마법사 · 쇼핑몰 그림) · 줄임 움직임 = 지금 `.mh` 규칙이 다 끔 · 타이머도 줄임 움직임이면 시작 안 함.
- 창 층(Codex 설계 1R #6) = 판정 한 곳 `isTopDialog`(지금) · 그 판정에 잡히도록 `AssetLibraryPickerModal` · `MallProductPickerModal` 겉 틀과 `InAppDisplayBlockModal` 에 `role="dialog" aria-modal="true"` 를 더한다(`[role="dialog"]` 를 읽는 코드는 `isTopDialog` 하나(grep)).
- 창 키 처리 한 곳(Codex 설계 2R #1) = `HubModal.tsx` 의 지금 키 effect(열면 초점 · 맨 위일 때만 ESC · Tab 순환 · 닫으면 연 자리로 초점)를 그대로 꺼낸 훅 `useDialogKeys(ref, open, onClose, onKey?)` · `HubModal` 은 이 훅 + 몸 스크롤 잠금(잠금은 `HubModal` 에 남김 · 고르기 창은 잠그지 않음 = 지금 그대로) · 두 고르기 창은 겉 틀 ref 에 이 훅 · 열 때 초점 = 창 안 첫 조작 칸(두 창 다 머리의 닫기 단추 · `HubModal` 도 첫 조작 칸 = 닫기 단추라 동작 같음) · 인앱 첫 화면 폰 미리보기 창(`:1139`)도 같은 훅(§2-8). `InAppDisplayBlockModal` = role 만(유형 창을 닫고 띄워 겹치지 않음). 초점 되돌림 계약(이 줄 한 곳 · 다른 절은 「연 자리로 초점」 이라고만 적고 따로 풀지 않음) = 열릴 때의 `document.activeElement` 로 돌아감(지금 그대로 · HTML `dialog` 의 이전 초점 복원과 같은 규칙) · 키보드로 연 단추 · 카드는 모든 브라우저에서 그것이 초점을 가져 그것으로 돌아감 · 마우스로 눌러 브라우저(Safari)가 초점을 주지 않으면 그 전 초점 자리로 돌아감 = 같은 창 안 다른 카드(예 카드 A 에 초점을 둔 채 카드 B 를 마우스로 열면 A) · 마법사 칸 · 몸 · 몸이면 다음 Tab 이 맨 위 창 첫 칸으로 들어감(`HubModal.tsx:49` 그대로) → 어느 경우든 초점이 맨 위 창 안에 남고 키보드가 창 밖으로 빠지지 않음(Codex 설계 3R #2 · 4R #2 판정 · C180 과 같은 동작).
- 휴대폰 그림 부품 `components/inapp/InAppShot.tsx` = 430 × 932 화면 · 상태줄 · 예시 쇼핑몰 · 유형별 메시지 그림(목업 `msgHtml` 을 React 로) · 칸 크기에 맞춰 줄임 · 장 넘김 · 남은 시간 · 미리보기 전용(저장 · 실렌더와 무관 · 실제 모습은 편집기 미리보기가 그림). 예시 그림 = 목업 사진 8장을 폭 480 으로 줄여 `public/hub/inapp/`.

## 3. 목업과 다르게 하는 것(제품에 없는 것 · Harold 께 알림)

| 목업 | 처리 | 이유 |
|---|---|---|
| 이미지 「사진만 올려 배경 바꾸기」 | 뺌 | 그 기능 없음 |
| 이미지 「그 밖에 의뢰서로 만들기」 줄 | 지금 「만드는 방법」 탭이 같은 일을 함 → 탭 그대로 | 같은 입구 두 개 방지 |
| 인앱 「AI 다듬기 / 쓴 그대로」 | 뺌(쓴 그대로) | 무료로 문안만 다듬는 경로 없음 · 새 차감 경로 = 요금 결정 필요 |
| 인앱 「이미 알고 있어요」 줄 | 뺌 | 마법사가 그 값을 쓰지 않음(보여만 주면 거짓) |
| 인앱 사진 칸 「스튜디오」 단추 | 뺌 | 마법사 안에서 생성하는 길 없음(올리기 · 라이브러리만) |
| 인앱 링크 「자사몰 기획전 목록」 | 주소 칸 + 자사몰 상품 + 내 DM | 기획전 목록 읽는 경로 없음 |
| 인앱 링크형 「위쪽 한 줄 + 버튼」 | 웹 = 오른쪽 아래 카드 · 앱 = 하단 시트 | 위쪽 한 줄(toast) 실렌더에 버튼 · 링크 없음(SDK `:1797`) |
| 인앱 장바구니형 담은 상품 그림 | 뺌(글 · 혜택 · 버튼) | 만들 때 고객 장바구니를 알 수 없음 |
| 인앱 떠 있는 버튼 「열면 보일 혜택」 | 뺌(버튼 글 + 주소) | 떠 있는 버튼 = 누르면 이동만(SDK `:1851`) |
| 인앱 만든 것 「다시 켜기」 · 「같은 걸로 새로」 | 「이어서 만들기」 · 「열어 보기」 | 다시 켜기 = 게시 과금 판정 경로 · 복제 경로 없음 |
| 인앱 만든 것 거름 「끝남」 | 「보관함」 | 같은 자료(archived)를 채널 화면이 「보관함」으로 부름(`:1434`) |
| 인앱 마지막 「✓ 스팸 · 링크 · 모양 확인」 줄 | 뺌 | 마법사가 하지 않는 검사 |
| 인앱 「다시 온 고객 환영형」 · 「다시 오셨네요」 | 「이름 불러 환영형」 · 「%이름%님, 반가워요」 | 웹 · 앱 어디에도 다시 온 방문을 가르는 조건이 없음(§1 #20) → 첫 방문 고객에게 「다시 오셨네요」가 뜨는 것을 막음(Codex 설계 1R #1) |
| 인앱 이벤트형 「남은 시간 자동」(앱) | 웹만 남은 시간 · 앱 = 끝나는 때까지 게시 · 본문 「{마감}까지」(예 「12월 24일 19:30까지」) | 앱 기본형은 블록을 그리지 않음(§1 #19) |
| 인앱 포스터형 질문 | 장마다 이름 한 줄을 더 물음 | 게시 점검이 제목을 요구(§1 #18) · 글이 그림 안에 있어도 목록 · 화면 읽기 이름이 필요 |
| 인앱 예시 혜택 「첫 주문 3,000원 쿠폰」 등 기본 답 | 빈칸(미리보기에만 예시) | AI · 템플릿 임의 혜택 금지 |

## 4. 부품 · 파일

| 파일 | 바뀜 |
|---|---|
| `components/make/hub/HubCards.tsx` | `Belt` · `Inbox` 고정 · 빈 상태 한 곳 `MineEmpty`(고정) · 이미지 카드 둘 · 인앱 카드 둘 추가(`MineCard` · `countChips` · `Cap` 재사용) |
| `components/assets/AssetLibraryPickerModal.tsx` · `components/dm/MallProductPickerModal.tsx` | 겉 틀 `role="dialog" aria-modal="true"` + ref · `useDialogKeys(ref, open, onClose)` |
| `components/make/hub/HubModal.tsx` | `tone` 넷 · `keepMounted` · 키 effect → `useDialogKeys` 로 꺼냄(export) |
| `components/make/HomeParts.tsx` | `MinePagerModal` `tone` 넷 |
| `styles/make-hub.css` | §2-9 |
| `components/studio/TemplatePicker.tsx` | `hub` · `onCatalog` · `TRACK_CARDS` 설명 줄 · 넣을 것 · 카드 칩 |
| `components/studio/StudioKindBrief.tsx`(새) | 템플릿 창 첫 판 브리핑 |
| `components/studio/StudioLibraryModal.tsx`(새) | §2-4 |
| `pages/ImageStudioPage.tsx` | 입구 카드 · 템플릿 창 · 라이브러리 창 배선(발사대 `:742` 앞에 그림) · 발사대 창 겉 틀 role + ref + `useDialogKeys` |
| `components/inapp/inappTypes.ts`(새 · CT) | 유형표 · 묶음 · 띄우는 때 · `seedOf` · `inappChipStatus` |
| `components/inapp/InAppShot.tsx`(새) | 휴대폰 그림 |
| `components/inapp/InAppStartHub.tsx`(새) | 입구 카드 · 유형 창 · 마법사 · 만든 인앱 창 |
| `pages/InAppMessagesPage.tsx` | `:1040 ~ 1104` → `InAppStartHub` · 첫 화면 자료 전체 · 실패 상태 · `InAppDisplayBlockModal` 겉 틀 role · 폰 미리보기 창(`:1139`) 겉 틀 role + ref + `useDialogKeys` |
| `public/hub/inapp/*.jpg`(새 8장) | 예시 그림 |

## 5. 영향표(전 소비처)

| 바꾸는 것 | 소비처 | 영향 |
|---|---|---|
| `Belt` · `Inbox` | `HubMineDmCard`(DmBuilderPage) · `HubMineEmailCard`(EmailCampaignsPage) | 움직임만 0 · 누르기 · 빈 · 실패 · 수 = 그대로 |
| `HubModal` props | `DmTemplateGallery` · `MinePagerModal`(DM · 이메일) · 새 넷 | 새 값은 선택 · 안 주면 지금 그대로 |
| `MinePagerModal` tone | DmBuilderPage · EmailCampaignsPage · 새 인앱 | 타입만 넓힘 |
| `make-hub.css` | C180 화면 둘 · 새 둘 | 새 규칙 = 새 클래스 · `[hidden]` · 지운 규칙 = `Inbox` 들어오기 둘(쓰는 곳 0 확인) |
| `TemplatePicker` | 스튜디오(hub 줌) · `StudioInsertModal` · `StudioDesign` · `LineHeadlineStep`(안 줌 = 그대로) | 카드 칩 글만 넷 모두(할인 = 「할인」) |
| `TRACK_CARDS` | `TemplatePicker` 안 · 새 브리핑 | 이름 · 설명 · 순서 그대로 · 칸 추가 |
| 이미지 스튜디오 고르기 | 2 · 3 단계 · 생성 · 체험 · 저장 · 발사대 · 다른 규격 · 시리즈 · Team 올리기 | 0줄(onPick 문자열 그대로 · 보던 쪽 유지) |
| `AssetLibraryPickerModal` | 이 화면에서 빠짐 · 다른 자리 17곳(grep `<AssetLibraryPickerModal`) | 겉 틀 role + `useDialogKeys` · 화면 · 고르기 · 찾기 · 지우기 · 몸 스크롤 0줄 · 키보드만 바뀜 = 열면 초점이 창 안 닫기 단추 · Tab 창 안 순환 · ESC = 이 창 닫힘(맨 위일 때) · 닫히면 연 단추로 초점 · 뒤에 `HubModal` 이 있는 화면(DmBuilderPage · EmailCampaignsPage)은 ESC 가 뒤 창을 닫지 않음 · 뒤 창이 자기 ESC 를 맨 위 판정 없이 받는 화면(`ModalBase` 등)은 지금처럼 뒤 창도 닫힘(지금도 ESC = 뒤 창 닫힘 · 고르기 창만 더 닫힘) |
| `MallProductPickerModal` | 6곳(grep `<MallProductPickerModal`) | 위와 같음 |
| `HubModal` 키 effect | `DmTemplateGallery` · `MinePagerModal` · 새 창 | 같은 코드를 훅으로 옮김 · 동작 0 |
| `InAppDisplayBlockModal` | 인앱 페이지 두 곳(`:1207` · `:1607`) | 겉 틀 role 만 |
| 빈 저장소 그림 | 만든 DM · 만든 이메일 카드 | 움직임만 0 · 글 · 누르기 그대로 |
| 인앱 첫 화면 | 한 줄 · 빠른 시작 · 채널 고르기 · 한 줄 단계 · 데이터 문 · 표시 막힘 창 | 0줄 |
| 폰 미리보기 창(`:1139`) | 만든 인앱 창 카드 본체 · 지금 쓰는 곳 = 첫 화면 최근 목록 하나(이 목록은 만든 인앱 카드로 바뀜) | 겉 틀 role + `useDialogKeys` · 그림 · 「수정」 · 「닫기」 0줄 · 키보드만 바뀜 = 열면 초점이 닫기 단추 · ESC = 미리보기만 닫힘(지금은 ESC 처리 0) · Tab 창 안 · 닫히면 연 자리로 초점(§2-9 계약) |
| 인앱 편집기 · 저장 · 게시 · 과금 | 마법사가 `setEditing` 으로 시작 상태만 줌 | 0줄 · 게시 전 점검(혜택 자리 · 포스터 계열 빈 사진)이 지금처럼 막음 · 그 밖 유형의 건너뛴 사진은 그림 자리 0(§2-7 건너뛸 수 있는 답) |
| 첫 화면 `recentMessages` | 폰 미리보기 창 | 전체 목록이 됨(거름 0 · 지금과 같은 항목) · 미리보기는 고른 하나만 · 만든 인앱 창 카드 본체 = 같은 미리보기 창 |
| 라이브러리 창 찾기 | `GET /api/assets?q=` | 지금 관리 창과 같은 요청 · 서버 0줄 |
| 발사대 창(`ImageStudioPage.tsx:742`) | 라이브러리 띠(의뢰서 탭) · 라이브러리 창 카드 | 겉 틀 role + `useDialogKeys` · 그림 · 채널 단추 · 다른 규격 0줄 · 키보드만 바뀜 = 열면 초점이 닫기 단추 · ESC = 발사대만 닫힘(지금은 ESC 처리 0) · Tab 창 안 · 닫히면 연 자리로 초점(§2-9 계약) |

## 6. 시험

### 6-1 지켜야 하는 기존 시험(글자 계약)

- `image-studio-picker-channel-1016.test.ts:144 ~ 147 · 180 ~ 182` = `<div hidden={stage !== 'gallery'}>` 바로 뒤 `<TemplatePicker ` · 감싸개 className 0 · `stage === 'gallery' && <TemplatePicker` 0 · 인앱 관리자 전용 · `<ChannelButtons ` 둘.
- `bug-1031-back-studio.test.ts` · `studio-design-1207.test.ts` · `c118-studio-per-use-1108.test.ts` · `c135-v3-popup-trial.test.ts` 등 `ImageStudioPage` · `TemplatePicker` 글자 계약 = 전체 시험으로 확인.
- `dm-template-examples-1208.test.ts` 6 · 7(부채 키 = `HubCards` 첫 `dm: [` · `email: [` · 창 = dialog · 줄임 움직임).
- 인앱 계약 시험(`inapp-*`) = 전체 시험으로 확인.

### 6-2 새 시험(`utils/__tests__/c181-inapp-studio-hub-1208.test.ts`)

1. 저장소 카드 고정 = `HubCards` 의 `Belt` · `Inbox` · `MineEmpty` · 라이브러리 · 만든 인앱 함수 몸에 `setInterval` · `useTick` 0 · `make-hub.css` 에 `mh-ghost` · `mh-floaty` · `mh-ring` 0.
2. 유형표 = 여덟 · 이름 겹침 0 · 질문 모두 마법사가 아는 것 · 개수 범위 ⊂ 1 ~ `MAX_SLIDES` · 앱 유형의 시작 모양 ∈ `APP_LAYOUT_KEYS`(`layoutKeyOf(seedOf(…))`).
3. `seedOf` = 혜택 빈칸 → `BENEFIT_SLOT` · 포스터 계열 사진 빈칸 → `''` · 그 밖 사진 빈칸 → `media` 블록 0 · 개수 n → 장 n · 띄우는 때 → 트리거 표 · 앱 = 트리거 칸 없음 · 상품 → 상품 블록 n · 이벤트 웹 = countdown 블록 ends_at = 끝나는 때 · 앱 = 블록 0 · 둘 다 `endAt` · `end_at` = 같은 ISO 값(`localInputToIso`) · 본문 = `inAppDeadlineText(그 값)` + 「까지」(한국 시각 19시 30분 ISO → 「12월 24일 19:30까지」 · 서버 `inAppDeadlineText` 와 같은 글자).
3-1. 게시 점검 계약 = 여덟 유형 × 그 유형 채널에서 모든 답을 채운 `seedOf` → 편집기 `buildPayload` 와 같은 정리(장 = `messagePatchFromSlides` · 블록 = headline/body) → `publishDefectOf` = null. 건너뛸 수 있는 답 표(§2-7) 줄마다 그 결과(혜택 = `placeholder` · 포스터 계열 사진 = `slide_image` · 그 밖 사진 · 주소 · 끝나는 때 = null).
3-2. 고르기 창 = `AssetLibraryPickerModal` · `MallProductPickerModal` 겉 틀에 `role="dialog"` · `aria-modal="true"` · `useDialogKeys(` 호출 · `InAppDisplayBlockModal` 겉 틀 role · `HubModal` 이 `useDialogKeys(` 를 씀(키 effect 한 곳) · `InAppMessagesPage` 폰 미리보기 창 겉 틀 role + `useDialogKeys(` · `StudioLibraryModal` 지우기 = `DELETE` 보내기 앞에 요청 순번 올림 · 지우는 동안 찾기 보냄 0 · 「서버에 없다」 판정 = 200 · 404 · 목록 빼기 · 사용량 빼기가 다시 읽기 앞에 있음 · `ImageStudioPage` 발사대 겉 틀 role + `useDialogKeys(` · 소스에서 `<StudioLibraryModal` 이 발사대(`assetAction &&`) · `<ConfirmModal` · `<DesignVariantModal` 보다 앞.
4. `inappChipStatus` 네 갈래.
5. `studioLibKindOf` 네 kind.
6. `TemplatePicker` 카드 칩 = `studioTrackOf` 로 셋 · `TRACK_CARDS` 이름 · 순서 = 제품 · 행사 · 할인.
7. 모델명 · native dialog(alert · confirm · prompt) 0 = 새 파일 넷.

## 7. 검증 시나리오(구현 뒤 · 화면)

1. DM · 이메일 첫 화면 = 오른쪽 카드가 멈춰 있음 · 왼쪽 부채는 움직임.
2. 이미지 스튜디오 = 카드 둘 · 종류 셋이 차례로 넘어감 · 템플릿 카드 → 브리핑 → 할인 포스터 → 카테고리 칩 · 찾기 · 카드 → 2 단계 → 「템플릿으로」 = 같은 쪽 · 라이브러리 카드 → 거름 · 카드 → 발사대.
3. 인앱 = 카드 둘 · 유형 창(웹 · 앱 바꾸면 유형 수 바뀜) → 슬라이드형 → 개수 4 → 펼침 · 미리보기 4장 → 편집 화면 = 장 4 · 혜택 칸 · 빈 사진.
4. 만든 인앱 창 = 거름 수 · 다섯 장씩 · 이어서 만들기 = 편집기.
4-1. 키보드 = 마법사 「사진 고르기」 Enter → 초점이 소재 창 닫기 단추 · Tab 이 창 안에서만 돎 · ESC = 소재 창만 닫힘 · 초점 = 「사진 고르기」 단추 · 한 번 더 ESC = 마법사 닫힘. 상품 고르기도 같음. 라이브러리 창에서 지우기 → 목록 · 「N MB 사용」 함께 줄어듦(다시 읽기를 막아도 줄어든 채). 만든 인앱 창 카드를 Tab 으로 가서 Enter → 폰 미리보기 → ESC = 미리보기만 닫힘 · 만든 인앱 창 그대로 · 초점 = 그 카드. 라이브러리 창에서 찾기 글자를 치자마자 지우기 → 지운 소재가 다시 나타나지 않고 「N MB 사용」 이 그 소재 크기만큼 한 번만 줄어듦. 다른 탭에서 먼저 지운 소재를 이 탭에서 지우기(404) + 다시 읽기를 막음 → 그 소재가 목록에서 빠지고 「이미 지워진 소재예요」. 라이브러리 창 카드 → 발사대 → Tab 이 발사대 안에서만 돎 · ESC = 발사대만 닫힘 · 라이브러리 창 그대로. 라이브러리 창 카드 → 발사대 → 「이 그림으로 다른 규격」 → ESC = 다른 규격 창만 닫힘 · 라이브러리 창 그대로.
5. 폭 320 · 375 · 768 · 1024 · 1440 · 1920 에서 줄바꿈 · 넘침 0.
6. 줄임 움직임 설정 = 움직임 0.

## 8. 알릴 것

- 「AI 다듬기」 = 요금 결정(무료 · N크레딧) 뒤 별도.
- §3 표의 뺀 것 · 바꾼 것.
- 배포 = 프론트만(백엔드 · DB 0) · 예시 그림 8장 `public/hub/inapp/`.

## 9. 배포 기록(배포 원장 C181-H1 원문 · 1208 닫힘)

#### C181-H1 · 한줄로 배포(이미지 스튜디오 · 인앱 첫 화면 입구 카드 · 저장소 카드 고정 통일 · 프론트만 · DDL 0 · ENV 0)
- 카드: C181
- 단계: 한줄로 배포
- 선행: Codex 설계 7R approve(설계서 docs/2026-12-08-c181-inapp-studio-first-screen-design.md) · Codex 구현 5R approve(gpt-6.2-sol · high · 하위 0) · frontend tsc 0 · c181-inapp-studio-hub-1208.test.ts 22 통과 · 백엔드 단위 전체 914/915 파일(root-ledger 3건 = 실행 도중 임시 확인 파일을 지운 때 · 단독 재실행 497 통과) · 커밋(Harold · 경로 지정 · status 공용 문서 · 목업 · DmBuilderPage 제외) · push
- 의미 바꿈: 예(DM · 이메일 · 이미지 · 인앱 「만든 것」 카드 = 움직임 0 · 이미지 스튜디오 첫 화면 = 입구 카드 둘 + 템플릿 창(세 종류 브리핑 · 예시 포스터) · 라이브러리 창(서버 찾기 · 지우기) · 인앱 첫 화면 = 템플릿 카드(휴대폰) + 만든 인앱 카드 · 유형 창 여덟 · 빈칸만 묻는 마법사 · 만든 인앱 창 다섯 장씩)
- 기대: OPS §2-2 = pull → 프론트 build:safe 만(백엔드 바뀐 파일 = 시험 하나 · tsconfig exclude 라 dist 무관 = 백엔드 빌드 · 재시작 0 · 97be7612 와 같은 꼴 · package.json 변경 0 = npm install 없음)
- 확인: 서버 HEAD · 프론트 빌드 성공 줄 · frontend dist/hub/inapp 그림 8 · restarts 그대로 · 화면(hanjul.ai 이미지 스튜디오 · 인앱 첫 화면 · DM · 이메일 만든 것 카드 고정)
- 결과: 1208 Harold = 커밋 50683bd7(경로 지정 24 파일 · 다른 세션 미커밋 · 목업 · status 공용 문서 제외) · 첫 push = pre-push 1 실패(이 원장 §0 에 C181 카드 줄 빠짐 → 넣고 재 push) · push a903943f..50683bd7(pre-push 통과 915 파일) · 서버 pull Fast-forward 24 files(package.json 0) · 프론트 build:safe(Harold 「빌드 끝났어」 · 출력 줄은 받지 못함) · 확인 = HEAD 50683bd7 · frontend dist/index.html 12-08 17:04 · dist/hub/inapp 8 · targetup-backend online · restarts 7 그대로 · uptime 5h · unstable 0 · 화면 확인 = 1208 Harold 「화면 정상」(이미지 스튜디오 · 인앱 첫 화면 · DM · 이메일 만든 것 카드 고정) = H1 끝

- 닫힘 = 1208 Harold 「화면 정상」(이미지 스튜디오 · 인앱 첫 화면 · 만든 것 카드 고정) · 원장에서 옮김 1209
