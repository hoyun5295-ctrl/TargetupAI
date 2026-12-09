# C180 모바일 DM · 이메일 첫 화면(입구 카드 + 큰 창) 설계서

> 지시 = Harold 1207 「좋아 둘 다 이걸로 픽스 설계안쓰고 코덱스리뷰 닫힐때까지 돌려 그리고 구현하고 구현끝나고코덱스리뷰닫힐때까지돌리고 보고해」
> 스펙 = 목업 둘 · `docs/mockups/dm-start-4buttons/index.html`(DM v3) · `docs/mockups/email-start/index.html`(이메일 v1)
> 서버 지금 = 로컬 HEAD a785565b 소스. 같은 파일에 다른 세션 미커밋 변경 있음(`DmBuilderPage.tsx` · `dmBuilderStore.ts` · `components/dm/modals/*` · `FormControls.tsx` · `ResultsModal.tsx`) → 이 작업 수정과 한 작업 트리에서 섞인다.
> 성격 = 새 화면 설계(결함 수정 아님). 발송 · 차감 · DB · 발송 보호 파일 다섯(campaigns · spam-filter · messageUtils · results · billing) 0줄.

## 0. 축 대조표(Harold 원문 → 축)

| # | 원문 | 축 | 이 축이 없으면 닫히나 |
|---|---|---|---|
| 1 | 「템플릿들이 쭉~ 한번에 보이고 밑에 바로 내 DM 이 어지럽게 보여서」 | A 첫 화면에서 인라인 템플릿 절 · 「내 DM」 목록 절을 걷고 큰 카드로 바꿈 | 아니오 |
| 2 | 「좌측엔 템플릿으로 시작 · 가운데 위 카탈로그DM · 밑 단축URL 만들기 · 우측 만들었던 DM 들 · 총 4개」 | A 카드 넷 배치(왼 · 가운데 위아래 · 오른) | 아니오 |
| 3 | 「버튼 사이즈는 현재 재료로 만들기 보다 크게 해서 모션그래픽으로」 | B 카드마다 움직이는 그림(부채 · 책 · 주소 줄 · 띠) · 줄임 움직임 설정이면 정지 | 아니오 |
| 4 | 「클릭하면 상세 모달을 크게 띄워서 템플릿 보여주고」 | C 템플릿 큰 창(왼 카드 · 오른 큰 미리보기 → 기존 마법사) | 아니오 |
| 5 | 「다른버튼은 내가 만들었던 DM들 5개씩 페이징뷰로」 | D 만든 것 큰 창(다섯 장씩 넘김 · 거름 · 찾기 · 정렬) | 아니오 |
| 6 | 「같은 방식으로 이메일마케팅도」 + 「이메일은 버튼 3개가 필요없겠는데」 | A ~ D 이메일 판(카드 둘 = 템플릿 · 만든 이메일) | 아니오 |
| 7 | 후속 결정: 재료로 만들기 카드 삭제(한 줄 입력은 그대로) · 블록으로 직접 → 「그 밖에」 · 카탈로그 · 단축 URL = 카드로만 · 「완성 이미지로」 템플릿 탭 삭제 | A | 아니오 |
| 8 | 후속 결정: 카탈로그 없으면 사진 없는 쪽 모양 · 만든 DM 0 = 빈 상태 · 누르면 템플릿 창 | B · D | 아니오 |
| 9 | 「비어있으니 … 이미지를 생성해서라도 예시로 보여주는게」 | E 템플릿 미리보기 = 예시 브랜드 글 · 사진으로 채움(유료 생성 0 · 목업 사진 재사용) | 아니오 |

빠진 축 0.

### 0-1 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0

| 바뀌는 자리 | 그 회사가 지나가나 | 근거 |
|---|---|---|
| `DmBuilderPage` 첫 화면 | 아니오 | 요금제 문 `DmBuilderPage.tsx:1018 if (planLocked)` 뒤 · 목록 403 `PLAN_FEATURE_LOCKED`(`:280`) |
| `EmailCampaignsPage` 첫 화면 | 아니오 | `EmailCampaignsPage.tsx:831 if (planLocked)` 뒤 · 목록 403(`:231`) |
| 템플릿 미리보기 예시 채움(백엔드) | 아니오 | 부르는 곳 = 미리보기 주소 둘(`routes/dm.ts` 템플릿 미리보기 · `routes/email.ts` 같은 것)뿐 · 만들기 · 발송 경로 0줄 |
| 직접발송 · 타겟 발송 · 예약 · 결과 · 차감 | 아니오 | 0줄 변경 |

## 1. 지금 코드(소스에서 읽은 사실)

| # | 자리 | 지금 |
|---|---|---|
| 1 | DM 시작 카드 `DmBuilderPage.tsx:1162 ~ 1174` | `start.items` = 재료로 만들기(`/quick-campaign?channel=dm`) · 블록으로 직접(`handleStartBlockBuild`) · 카탈로그 DM(`/quick-campaign?channel=catalog`) / `start.more` = 빈 화면에서(`handleCreateNew`) · 완성 이미지로(`uploadModeRef='catalog'` + 파일 고르기) · 저장 소재에서(`setLibPickerOpen`) · 단축 URL 만들기(`setShortLinkOpen`) |
| 2 | DM 템플릿 절 `:1243 ~ 1255` | `DmTemplateGallery`(인라인 절 · 탭 넷 A · B · C · IMG · 카드 27장 iframe) · `onBuilt` = 목록 새로 고침 + 편집 진입 + 알림 |
| 3 | DM 목록 절 `:1258 ~ 1324` | `ListHead`(거름 · 찾기 · 정렬) + `DmChip` 격자 · `listLimit` 24장씩 더 보기 · 초안만 지우기 |
| 4 | DM 목록 자료 | `GET /dm` = `getDmList`(`utils/dm/dm-builder.ts:536`) · 상한 없음(회사 전체 · 사용자 범위) → 상태별 수 = 정확 |
| 5 | 이메일 시작 카드 `EmailCampaignsPage.tsx:909 ~ 916` | 재료로 만들기 · 블록으로 직접(`setVisualEditor`) · 템플릿에서(`setShowGallery` · 옛 크레딧 0 골격) · 라이브러리에서(`setStartLibOpen`) · 전부 `genStep !== null` 이면 잠금 |
| 6 | 이메일 템플릿 절 `:937 ~ 954` | `DmTemplateGallery channel="email"` · `onBuilt` = `loadAll` + 그 캠페인 불러와 `openEditor` + 알림 |
| 7 | 이메일 목록 절 `:957 ~ 1029` | `ListHead` + `EmailChip` · 50개만 불러옴(`loadAll` `limit=50`) · 끝에 「지난 메일 더 불러오기」(`loadMoreCampaigns`) · 머리 수 = 서버 전체(`listTotals` = `emailCampaignTotals` `utils/email-channel.ts:349`) |
| 8 | 편집 화면 | DM = `mode` 가 `edit` · `build` 면 `:851 · :865` 에서 다른 화면을 돌려줌(첫 화면 언마운트) / 이메일 = `EmailEditScreen`(`:1263` · fixed z-[120]) · `visualEditor` = 첫 화면 위에 덮음(첫 화면 남아 있음) |
| 9 | 미리보기 HTML `utils/dm/dm-template-build.ts:622 templatePreviewHtml` | 만들기와 같은 조립(`assembleTemplateSections`) · 글 칸 = 칸 이름(「머리 글」 「특징 1」 …) · 사진 = `/templates/dm-sample.svg` · 꼬리 = ○○ |
| 10 | 공용 부품 | `ZoneStartCards`(공용 CT · 손대지 않음) · `ZoneFrame` `hasStart` = items 또는 more 가 있으면 참 · `ModalBase`(소비처 22 · z 1000 · ESC = window 수신) · `HomeParts`(`ListHead` 소비처 = 두 화면뿐 · `StatusChip` 은 상세 창 둘도 씀) |

## 2. 바뀌는 화면

### 2-1 DM 첫 화면(목업 v3 그대로)

- 명령 카드(한 줄 입력) · 한 줄 묻기 카드 = 그대로.
- `start = { items: [], more: [블록으로 직접 · 빈 화면에서 · 완성 이미지로 · 저장 소재에서] }` → 「그 밖에」 줄만 그려짐(공용 부품 0줄).
  - 재료로 만들기 카드 삭제(만들기 화면 입구는 한 줄 입력 · 상단 메뉴로 남음).
  - 카탈로그 DM · 단축 URL 은 「그 밖에」 에서 빼고 큰 카드로만.
- ZoneFrame children 첫 자리 = 입구 카드 판(`mh` · 격자 「tpl mid mine」):
  - **템플릿으로 시작(왼 · 큰 카드)** = 휴대폰 다섯 장 부채(실제 템플릿 미리보기 iframe · 3.6초마다 앞 판 교체 · 앞 판은 천천히 아래로 훑음) · 앞 판 칩 = 갈래 이름 + 「{이름} · {N}크레딧」. 누르면 템플릿 창(앞 판 갈래 · 앞 판 골라 둔 채).
    - 부채 키 = `tpl:a-food-signature` · `tpl:a-beauty-texture` · `tpl:a-fashion-look` · `tpl:b-grid` · `tpl:c-wheel` · 갤러리에 없는 키는 빼고 갤러리 앞쪽 템플릿으로 다섯 장을 채움.
  - **카탈로그 DM(가운데 위)** = 책 넘김(2.9초) · 가장 최근 카탈로그 DM(`list` 중 `d.catalog`)의 표지 · 제목 다음 사진 없는 쪽 모양 · 카탈로그 0 = 쪽 모양만 · 칩 0. 누르면 `/quick-campaign?channel=catalog`(지금 카드와 같은 주소).
  - **단축 URL 만들기(가운데 아래)** = 긴 주소 → 「/Xk3p9a」 → 「복사했어요」 글자 바뀜. 누르면 `setShortLinkOpen(true)`(지금 동작).
  - **만든 DM(오른 · 큰 카드)** = 표지 띠(최근 12장 · 2.4초마다 한 칸 · 강조) · 칩 = 만든 DM N · 초안 · 예약 · 보냄(0 이면 그 칩 안 그림) · 설명 「초안 이어서 만들기 · 보낸 DM 열람 보기」. 누르면 만든 DM 창. **0개** = 빈 상태(점선 휴대폰 + 더하기 · 「아직 만든 DM이 없어요 / 첫 DM은 템플릿으로 시작해 보세요」) · 누르면 템플릿 창.
  - 불러오는 중 = 뼈대 · 실패 = 「목록을 불러오지 못했어요 · 다시 불러오기」(`refreshList`).
- 걷어내는 것 = 인라인 `DmTemplateGallery` 절 · 「내 DM」 목록 절(창으로 옮김) · `listLimit` 상태.
- 잠금 = 템플릿 · 카탈로그 카드는 `generating || uploadingImages` 동안 눌리지 않음(지금 시작 카드와 같은 잠금).

### 2-2 이메일 첫 화면(목업 v1 그대로)

- `start = { items: [], more: [블록으로 직접 · 「기본 골격에서」(크레딧 0 · `setShowGallery`) · 저장 소재에서(`setStartLibOpen`)] }` · 전부 `genStep !== null` 이면 잠금(지금 그대로).
- 입구 카드 둘(같은 높이 · 강조색 파랑 #2563eb):
  - **템플릿으로 시작** = 메일 창 부채(보낸 사람 · 브랜드 · 제목 머리 + 메일 미리보기 iframe · 3.8초) · 키 = `tpl:a-food-signature` · `tpl:a-beauty-texture` · `tpl:a-fashion-look` · `tpl:c-wheel` · `tpl:a-food-visit` · `tpl:a-beauty-steps` · `tpl:a-fashion-pair`(등록부 키 그대로 · 접두 `tpl:` · 같은 채움 규칙 · 시험이 일곱 키가 `templatesFor('email')` 에 다 있음을 고정).
  - **만든 이메일** = 받은편지함 줄(최근 12 · 2.6초 · 상태 알약 보냄 · 예약 · 초안 · 보내지 못함) · 칩 = 만든 이메일 N · 초안 · 예약 · 보냄.
    - N = `listTotals.total`(서버 전체) · 상태 칩 = 불러온 목록으로 센 값이라 **`listMore` 가 있으면(다 안 불러옴) 상태 칩을 그리지 않는다**(화면 숫자 = 저장값 · 일부로 센 수를 전체처럼 보이지 않게).
    - **목록 조회 상태 한 곳**(1 · 2라운드 지적이 같은 뿌리로 되풀이됨 = 목록 · 커서 · 전체 수를 두 비동기 함수가 따로 써서 규칙을 덧대게 됐다 → 쓰는 자리를 하나로 모음):
      - 새 상태 `listPhase`(`'loading' | 'ok' | 'failed'`) · 세대 수 `listGen`(`useRef`) · **소유 = `loadAll` 하나**: 시작 = 세대 올림 · `'loading'` / 자기 세대 성공 응답 = 목록 · 커서 · 전체 수를 함께 넣고 `'ok'` / 자기 세대의 그 밖 끝(503 · 요금제 잠금 · 예외 · success 아님) = `'failed'`(지난 목록 값은 두되 상태는 실패) / 남의 세대 응답 = 아무것도 안 씀.
      - **세대 둘을 가른다**(4라운드: 「가장 최근 요청」과 「화면에 떠 있는 목록 판」을 한 숫자로 써서, 실패한 다시 읽기가 요청 세대만 올리고 화면 목록은 그대로인데 커서가 막힘 → 같은 부류 네 번째의 뿌리): `listGen`(요청 세대 · `loadAll` 끼리 늦은 응답 버리기 전용) · `shownGen`(`useRef` · **화면 목록 판의 세대 · `loadAll` 의 자기 세대 성공 응답만 씀**).
      - **커서 = 그 커서가 이어 붙일 목록 판의 세대를 함께 든다**(`listMore = { before, beforeId, gen }`). `loadAll` 성공 = `shownGen.current = 자기 세대` 와 같은 세대의 커서를 함께 넣고 · `loadMoreCampaigns` 성공 = 같은 세대로 다음 커서를 넣는다. `loadAll` 실패(`'failed'`) = `shownGen` · 커서 둘 다 그대로 → 화면에 남은 목록의 더 불러오기는 지금처럼 동작.
      - `loadMoreCampaigns` = 보내기 직전 `listMore.gen !== shownGen.current` 면 보내지 않음(새 판 성공 직후 렌더 전의 옛 판 커서 = ref 가 이미 바뀌어 막힘) · 돌아왔을 때도 같은 비교로 다르면 버림 → 옛 판 커서가 새 판에 붙는 일 0. 다시 읽기 진행 중에 옛 판을 더 불러오는 것은 옛 판에 붙고, 새 판이 성공하면 판째 바뀐다. 2라운드에 적은 「`'ok'` 일 때만 보냄」은 이 비교가 대신하므로 걷어냄.
      - 카드 상태 = `listPhase` 로만 가름: `'loading'` 이고 지난 값 없음(`listTotals === null`) = 뼈대 · `'loading'` 이고 지난 값 있음 = 지난 값 그대로 · `'failed'` = 「목록을 불러오지 못했어요 · 다시 불러오기」(`loadAll`) · `'ok'` = 조회 성공. **빈 상태는 `'ok'` 이고 `listTotals.total === 0` 일 때만**(빈 배열을 0개로 읽지 않는다).
      - 지금 `loading`(SMTP 상태 · 설정까지 함께 읽는 값)과 그 소비처(머리 「다시 읽기」 · 진입 처리 두 곳)는 0줄 변화.
    - 0 = 빈 상태(점선 봉투 · 「아직 만든 이메일이 없어요 / 첫 이메일은 템플릿으로 시작해 보세요」) · 누르면 템플릿 창.
- 걷어내는 것 = 인라인 템플릿 절 · 목록 절 · `listLimit`.

### 2-3 템플릿 창(기존 `DmTemplateGallery` 를 창으로 바꿈 · 두 화면 공용)

- 큰 창 껍데기(§2-5) 안 = 머리(제목 · 설명) · 도구 줄(갈래 탭 A · B · C · 업종 = A 만 · 연령) · 몸 = 왼 카드 격자 + 오른 큰 미리보기.
- 탭 = DM「신제품 상세 · 상품 모음 · 추첨 이벤트」 / 이메일 「신제품 소개 · 상품 모음 · 이벤트 알림」 · **「완성 이미지로」 탭 삭제**(카탈로그 길은 카탈로그 카드 · 「그 밖에」 완성 이미지로 두 곳에 남음).
- 카드 = `TemplateFrame`(DM 비율 1.6 · 이메일 1.18) · 이름 · 요약 · 연령 · 「N크레딧」 · 이메일 카드엔 「{예시 브랜드} 예시」 표.
- 오른 미리보기 = DM 휴대폰 틀 / 이메일 메일 창(아바타 · 브랜드 · 「받는 사람 · 고객님」 · 제목) · 그 안 `TemplateFrame fill`(스크롤은 부모 문서가 맡음 · §2-6) · 아래 「이 템플릿으로 만들기 · N크레딧」 → 기존 `DmTemplateWizard`(0줄 변화) · 안내 「예시 브랜드예요 · 만들 때 우리 회사 사진과 글로 바뀌어요」.
- 처음 열림 = 업종 기본 = 회사 업종(지금 그대로) · 부채에서 열면 탭 = 앞 판 갈래 · 고른 판 = 앞 판(그 업종이 거름과 다르면 업종 = 모든 업종).
- 고른 판 = 상태로 들고 있지 않고 **거른 목록에서 매번 정한다**: `cur = shown.find(t => t.key === pickKey) ?? shown[0] ?? null`(소유 = `DmTemplateGallery` 한 줄). 갈래 · 업종 · 연령을 바꿔 고른 판이 빠지면 거른 목록 첫 판이 되고 · 거른 목록이 비면 오른 미리보기 · 만들기 단추를 그리지 않는다(빈 조건 문구만). 그래서 탭과 다른 갈래 판으로 마법사가 열리는 일 0.
- 폭 760 미만 = 오른 미리보기 숨김 · 카드 누르면 곧바로 마법사(지금 동작과 같음).
- 마법사 `onBuilt` = 창 닫고 화면의 지금 `onBuilt` 그대로(DM `:1243` · 이메일 `:937` 내용 0줄 변화).
- 불러오기 실패 · 빈 조건 · 뼈대 = 지금 문구 그대로.
- 갤러리 자료 = 화면이 한 번 불러와 부채 · 창이 같이 씀(`tpl-api.ts` 에 `useTplGallery(channel)` 하나).

### 2-4 만든 DM · 만든 이메일 창(`HomeParts` 의 `ListHead` 를 `MinePagerModal` 로 바꿈)

- 도구 줄 = 거름(`ZoneSegmented` · 지금 값 그대로) · 찾기 · 정렬(지금 값 그대로) · 몸 = 다섯 장씩(폭 1100 미만 3열 · 760 미만 2열 · 640 미만도 2열 = 목업 그대로 + 넘김) · 넘김 = 「from–to / N개」 · ← → 키 · 넘길 때 미끄럼.
- 거름 · 찾기 · 정렬 바뀌면 첫 쪽.
- 카드 = `DmChip` · `EmailChip` 을 목업 카드 꼴로 다시 그림(표지 위 상태 표 · 오른 위 지우기 · 제목 두 줄 · 메타 · 아래 동작 단추).
  - 동작 단추 글 = 새 `CHIP_ACTION_LABEL`(`utils/make-flow.ts` · 초안 「이어서 만들기」 · 예약 「예약 보기」 · 보냄 · 멈춤 「결과 보기」 · 실패 「다시 보내기」).
  - 누르면 = DM: 초안 → `handleEdit` · 그 밖 → 상세 창(`setDetail`) / 이메일: 초안 → `openEditor` · 실패 → `setPageSend(c)`(지금 상세 창의 다시 보내기와 같은 창) · 그 밖 → 상세 창.
  - 이메일 보낸 카드 지표 = 「오픈 N%」(클릭률은 상세 창에 그대로).
  - 지우기 = 초안만(지금 계약 그대로 · `onDelete={st === 'draft' ? … : undefined}`).
- 이메일 끝 쪽 = 「최근 N개를 불러왔어요 · 전체 M개 … 지난 메일 더 불러오기」(지금 문구 · 동작 그대로).
- 상세 창(`DmDetailModal` · `EmailDetailModal`) · 지우기 확인(`ConfirmModal`)은 지금 자리 그대로 · 이 창 위로 뜬다(z 1200 · 2000 > 1000).

### 2-5 큰 창 껍데기(`components/make/hub/HubModal.tsx`)

- 제자리 그림(portal 0 · 지금 창들과 같은 층) · z-[1000] · 폭 min(1180, 100vw−32) · 높이 min(860, 100vh−32) · 640 미만 = 화면 가득.
- 열면 닫기 단추로 초점 · 닫으면 누른 카드로 초점 되돌림 · 몸 스크롤 잠금.
- ESC = 이 창 뒤(문서 순서)에 다른 `[role="dialog"]` 가 없을 때만 닫음(마법사 · 상세 창이 위에 있으면 그것만 닫힘).
- 마법사는 창 패널 안이 아니라 창 뒤 형제로 그림(패널의 transform 안에 fixed 가 갇히지 않게).
- 편집 화면이 열리면 두 창 닫음: DM = `mode !== 'list'` 효과 · 이메일 = `editing || visualEditor` 효과.

### 2-6 움직임

- CSS 새 파일 `styles/make-hub.css`(기존 `import '../styles/x.css'` 관례) · 이름 앞 `mh-` · 강조색 = 판 속성(DM 주황 #f97316 · 이메일 파랑 #2563eb).
- 타이머(부채 · 책 · 주소 · 띠)는 `prefers-reduced-motion: reduce` 면 시작하지 않고 CSS 움직임도 끔(`.mh` 안에서만).
- `TemplateFrame` 에 더하는 속성 둘(기존 동작 0줄 변화 · 마법사의 `scroll` 그대로): `autoPan`(앞 판일 때 불러온 뒤 천천히 훑기) · `fill`(큰 미리보기).
  - `fill` = 틀 높이 = 부모 높이 · iframe 은 카드처럼 **문서 전체 높이로 그리고 손이 닿지 않게**(`pointer-events: none` · `tabIndex -1`) · 굴림은 틀(부모 문서의 `overflow-y: auto` 칸 · `tabIndex 0` 으로 키보드 굴림)이 맡는다 → 초점이 iframe 안으로 들어가지 않아 ESC 가 늘 부모 문서에 닿는다.
  - 굴림 칸 안 = **줄인 뒤 크기의 안쪽 틀 하나**(폭 = 틀 폭 `w` · 높이 = `문서 높이 × scale` · `overflow: hidden` · `position: relative`)에 iframe(폭 = 문서 폭 · 높이 = 문서 높이 · `transform: scale` · 왼 위 기준)을 넣는다 → 줄이기 전 iframe 크기가 굴림 범위 · 가로 넘침에 남지 않는다(굴림 끝 = 문서 끝).

## 3. 예시 채움 CT(백엔드 · 새 파일 `utils/dm/dm-template-examples.ts`)

- 소유 = `templateExampleOf(tpl)` 하나 → `{ brand, subject, materials, copy, cuts }`.
- 예시 브랜드 넷(가상) · 업종 → 브랜드:
  - 요식업 = 「오후담」(메이플 크림 라떼) · 뷰티 = 「결온」(앰버 세럼) · 의류 = 「소요웨어」(울 니트) · 커머스 + B 전부 = 「담다마켓」(겨울 선물 모음 여섯: 세럼 · 니트 · 머플러 · 라떼 · 케이크 · 잔).
  - C = 키별(룰렛 · 응모 = 오후담 · 긁기 = 결온 · 선물상자 · 캡슐 = 소요웨어) · 이벤트 제목 · 설명 · 기간 · 경품 셋(쿠폰 경품은 사진 없음) · 이메일 판 이벤트 DM 정지 그림 = 키별 기존 `/templates/event-{kind}.png`.
- 브랜드마다 = 상품 이름 · 사진 · 컷 셋 · 사람 칸(정가 · 판매가 · 혜택 · 기간 · `cta_url: https://example.invalid` · 기획전 이름 · 매장 주소 「○○시 ○○구 ○○로 00 · 1층」 · 수량 · 끝 시각 · 추첨 시각) · 글 칸 전부(`${block}.${id}` · `TPL_BLOCK_FIELDS` 의 글 칸) · 상품 여섯 · 경품 셋 · 메일 제목.
- 키별 작은 덮어쓰기 = 머리 글(작은 글 · 머리 글 · 부제)과 그 키에만 있는 블록 글(순서 · 사진 제목 등) · 그래서 카드마다 다른 판으로 보인다.
- `templatePreviewHtml` = 칸 이름 견본 · `dm-sample.svg` 를 이것으로 바꿈 · 머리 브랜드 = 예시 브랜드 · **꼬리 사업자 칸 = ○○ 그대로**(지어낸 사업자 정보 0) · `posterUrl` = null 그대로 · 같은 `assembleTemplateSections` 를 부름 → **만들기 경로 0줄 변화**.
- `templateGalleryOf` = 카드마다 `example: { brand, subject }` 칸 하나 더함(프론트 `TplCard` 에 같은 칸).
- 사진 = 목업 재료 중 글자 없는 컷만 → `packages/frontend/public/templates/examples/*.jpg`(폭 800 · 품질 80 으로 줄여 넣음 · 유료 생성 0).
- 글 규칙 = 「수신거부」 · 「080-」 0 · 그림마다 alt(블록 `img()` 가 넣음) · 모델명 0 · 도달 가능한 주소 · 번호 0.
- 목업과 다른 점(보고에 한 줄) = 목업의 C 대표 사진 줄은 C 블록 줄에 없는 칸이라 넣지 않음(미리보기 = 만들기와 같은 조립).

## 4. 부품 · 파일

| 파일 | 바뀜 |
|---|---|
| `backend/src/utils/dm/dm-template-examples.ts` | 새 CT(§3) |
| `backend/src/utils/dm/dm-template-build.ts` | `templatePreviewHtml` 견본 → `templateExampleOf` · `templateGalleryOf` 에 `example` 칸 |
| `frontend/public/templates/examples/*.jpg` | 새 사진(목업 재료 줄인 것) |
| `frontend/src/components/dm/tpl-api.ts` | `TplCard.example` · `useTplGallery(channel)` |
| `frontend/src/components/dm/template/DmTemplateGallery.tsx` | 인라인 절 → 템플릿 창(§2-3) · IMG 탭 삭제 · 파일 이름 그대로(소비처 둘) |
| `frontend/src/components/dm/template/TemplateFrame.tsx` | `autoPan` · `fill` 속성 더함 |
| `frontend/src/components/make/hub/HubModal.tsx` | 새 창 껍데기(§2-5) |
| `frontend/src/components/make/hub/HubCards.tsx` | 새 카드 · 움직임 부품(템플릿 부채 · 책 · 주소 · 표지 띠 · 받은편지함 · 빈 상태) |
| `frontend/src/components/make/HomeParts.tsx` | `ListHead` → `MinePagerModal` · `DmChip` · `EmailChip` 카드 꼴 · `onContinue` → `onAction` |
| `frontend/src/utils/make-flow.ts` | `CHIP_ACTION_LABEL` |
| `frontend/src/styles/make-hub.css` | 새 CSS |
| `frontend/src/pages/DmBuilderPage.tsx` | 시작 카드 · 판 · 창 둘 · 목록 절 걷음 |
| `frontend/src/pages/EmailCampaignsPage.tsx` | 같음(이메일 판) · 목록 조회 상태 한 곳(`listPhase` · 요청 세대 · 화면 판 세대 · 소유 = `loadAll` · §2-2) |
| `backend/src/content/feature-catalog.ts` | DM · 이메일 안내 글(§6) |

## 5. 영향표(전 소비처)

| 대상 | 소비처(grep) | 영향 |
|---|---|---|
| `templatePreviewHtml` | `routes/dm.ts` 미리보기 · `routes/email.ts` 미리보기 · 시험 둘 | 글 · 사진만 바뀜 · 블록 줄 · 메일 600 · 스크립트 0 · alt · 080 0 계약 그대로 |
| `assembleTemplateSections` | 만들기(DM · 메일) · 미리보기 | 0줄 |
| `templateGalleryOf` | 갤러리 주소 둘 · 시험 | 칸 하나 더함(기존 칸 그대로) |
| `DmTemplateGallery` | `DmBuilderPage` · `EmailCampaignsPage` 둘뿐 | 둘 다 이번에 고침 |
| `TemplateFrame` | `DmTemplateGallery` · `DmTemplateWizard`(`ratio={2.05} scroll`) | 새 속성 기본값 = 지금 동작 · 마법사 0줄 |
| `ListHead` | 두 화면뿐 | `MinePagerModal` 로 바꿈 |
| `DmChip` · `EmailChip` | 두 화면뿐 | 꼴 · 동작 단추 · 지우기 계약(초안만 · aria-label 「초안 삭제」) 그대로 |
| `StatusChip` | 두 칩 · `DmDetailModal` · `EmailDetailModal` | 0줄 |
| `ZoneStartCards` · `ZoneFrame` | 공용 | 0줄(`items: []` 는 지금 계약 안 · 「그 밖에」 만 그림) |
| `make-entry`(`?other=`) | 만들기 화면 「그 밖에」 → 두 화면 | 0줄 · 받는 쪽 case 그대로 |
| `DmShortLinkModal` · 완성 이미지 고르기 · 저장 소재 창 · `TemplateGallery`(크레딧 0 골격) | 각 화면 | 여는 단추 자리만 바뀜 · 창 0줄 |
| 첫 화면 숫자(`/dm/overview` · `listTotals`) | 각 화면 머리 | 0줄 |
| 이메일 `loadAll` · `loadMoreCampaigns` | 첫 불러오기 · 지우기 · 복제 · 보낸 뒤 다시 불러오기 · 끝 쪽 「지난 메일 더 불러오기」 | 자기 세대 응답만 넣음 · 요청 세대(`listGen`)와 화면 판 세대(`shownGen`)를 가름 · 커서 = 이어 붙일 판의 세대를 듦 · 화면 판과 다른 커서는 안 보내고 응답도 버림 · 다시 읽기 실패 = 화면 판 · 커서 그대로(더 불러오기 지금처럼) · 성공 응답의 값 · 문구 그대로 · `loading` 과 그 소비처 0줄 |

## 6. 안내 글(`feature-catalog.ts` · 지금 글이 바꾸는 입구를 설명하므로 같이 고침)

- 555 → 「맨 위 한 줄 칸에 만들 내용을 쓰거나 아래 "템플릿으로 시작"에서 템플릿을 고르면 완성본이 열립니다. 카탈로그 DM · 단축 URL 은 가운데 카드에, 블록으로 직접 · 빈 화면 · 완성 이미지 · 저장 소재는 "그 밖에"에 있습니다」
- 559 → 「"만든 DM" 카드를 누르면 다섯 장씩 넘겨 보고, 카드를 누르면 상세 창에서 성과 · 보낸 기록 · 받은 사람별 반응을 보고 다시 보낼 수 있습니다」
- 655 → 「맨 위 한 줄 칸에 쓰거나 "템플릿으로 시작"에서 고르거나, 모바일 DM 결과 화면에서 "이메일도 만들기"로 같은 재료를 그대로 씁니다. 블록으로 직접 · 기본 골격 · 저장 소재는 "그 밖에"에 있습니다」
- 659 → 「"만든 이메일" 카드를 누르면 다섯 장씩 넘겨 보고, 카드를 누르면 상세 창에서 오픈 · 클릭 · 많이 누른 링크를 보고 "안 연 사람에게 다시 보내기"로 한 번 더 보낼 수 있습니다」
- 불변식 시험(줄표 0 · 크레딧 숫자 0 · Modal 0 · 모델명 0) 그대로 지킴.

## 7. 시험

### 7-1 지켜야 하는 기존 시험(글자 계약)

- `dm-template-1206` 148 ~ 159(블록 줄 차례 · hero_poster → hero_photo · 모델명 0) · `email-template-1206` 118 ~ 130(600 · 움직임 · 스크립트 0 · alt · 080 · 수신거부 0).
- `zone-surface-invariants` 154 ~ 183(두 화면 `start={` · HomeParts `<ZoneSegmented`) · `make-entry-1020`(case 다섯 · 셋 · `rest.delete('other');`).
- `dm-draft-delete-1003` · `email-draft-delete-1006`(칩 차례 DmChip → EmailChip → Meter · `onDelete?: () => void` · `status === 'draft' && onDelete` · 첫 `</button>` 뒤 `aria-label="초안 삭제"` · `className="group relative rounded-2xl` · `md:opacity-0 md:group-hover:opacity-100` · 화면의 `onDelete={st === 'draft' ? …`).
- `dm-scheduled-send-1003:161`(예약 거름 줄 글자 그대로) · `debug-1001` · `make-preview-guard` · `oneline-ask-1010` · `hanjul-signature-ui-1005` · `channels-structure-1024` · `email-smtp-connect-1003` · `root-ledger` 5372.
- 구현 전 위 파일의 해당 줄을 다시 읽고 글자 계약을 그대로 둔다(옮기는 코드는 글자째 옮김).

### 7-2 새 시험(`utils/dm/__tests__/dm-template-examples-1208.test.ts`)

1. 등록부 전 템플릿 × DM · 메일 판 × 연령 둘 = 미리보기에 칸 이름 0(「브랜드 이름」 「머리 위 작은 글」 「머리 글」 「특징 1」 「순서 제목」 「1단계 설명」 「사진 제목」 「기획전 제목」 「이벤트 제목」 「단추 글」 「상품 이름」) · `dm-sample.svg` 0 · 그 템플릿 예시 브랜드 이름 있음.
2. 판마다 읽는 글 칸이 다 찬다 = `templateBlocksFor(tpl, channel)` 의 tpl 블록마다 `TPL_BLOCK_FIELDS` 글 칸(사람 칸 제외) → `copy` 값 비지 않음 · 사람 칸(가격 · 혜택 · 기간 · 수량 · 끝 시각) 비지 않음.
3. 사진 = 미리보기 `src` 가 `/templates/examples/` · `/templates/event-` 로만 시작하고 그 파일이 `frontend/public` 에 실제 있음.
4. 꼬리 = ○○ 그대로(사업자 번호 「000-00-00000」) · 예시 글에 「080-」 · 「수신거부」 · 도달 가능한 주소(`example.invalid` 밖 http) 0.
5. `templateGalleryOf` 카드마다 `example.brand` · `example.subject` 있음.
6. 부채 키 = 화면 상수의 DM 다섯 · 메일 일곱이 각각 `templatesFor('dm')` · `templatesFor('email')` 키에 다 있음(접두 `tpl:` 빠짐 0).
7. 프론트 배선(글자 계약): 두 화면 `start.items` = `[]` · 「재료로 만들기」 0 · `DmTemplateGallery` 에 `'IMG'` 0 · 두 화면에 인라인 목록 절(`listLimit`) 0 · `HubModal` 에 `role="dialog"` · `aria-modal` · `prefers-reduced-motion` 이 `make-hub.css` 에 있음.

## 8. 검증 시나리오(구현 뒤 · 화면)

- 로컬 미리보기 서버로 두 화면을 열어 폭 320 · 375 · 640 · 760 · 1024 · 1100 · 1280 · 1920 에서 카드 줄 맞춤 · 넘침 0 · 글 줄바꿈(가로 스크롤 0)을 기계 확인(`scrollWidth ≤ clientWidth`).
- 카드 넷(둘) 누름 → 각 창 · 주소 · 단축 URL 창 · 「그 밖에」 단추 넷(셋)이 지금과 같은 동작.
- 템플릿 창 → 미리보기 → 「이 템플릿으로 만들기」 → 마법사 뜸(만들기 실행은 차감이 있어 하지 않음 · 마법사 0줄 변화).
- 만든 것 창 = 다섯 장 · 넘김 · ← → · 거름 · 찾기 · 정렬 → 첫 쪽 · 초안 지우기 확인 창 · 상세 창이 위로 뜸 · ESC 가 위 창만 닫음.
- 줄임 움직임 흉내 = 타이머 0 · 움직임 0.
- 6원칙 ⑤(발송 · 돈 실측 1건) = 해당 없음(발송 · 차감 경로 0줄).

## 9. 알릴 것

- 목업과 다른 점 셋: C 대표 사진 줄 없음(블록 줄에 없는 칸) · 카탈로그 카드 쪽 번호 표시 뺌(저장값 아닌 숫자) · 이메일 카드 지표 = 오픈율만(클릭률은 상세 창).
- 이메일 상태 칩 = 다 불러오기 전에는 안 그림(§2-2).
- 같은 파일 다른 세션 미커밋 변경이 섞임(머리 줄) · 커밋 0 · 배포 0.

## 10. 배포 기록(배포 원장 C180-H1 원문 · 1208 닫힘)

#### C180-H1 · 한줄로 배포(DM · 이메일 첫 화면 입구 카드 · 큰 창 둘 · 템플릿 미리보기 예시 채움 · 백엔드 + 프론트 · DDL 0 · ENV 0)
- 카드: C180
- 단계: 한줄로 배포
- 선행: Codex 설계 5R approve(설계서 docs/2026-12-08-c180-dm-email-first-screen-design.md) · Codex 구현 2R approve(gpt-6.2-sol · high · 하위 0) · backend · frontend tsc 0 · 단위 전체(push 게이트) · 커밋(Harold · 경로 지정 · DmBuilderPage 의 1203 watchProxyRefusals 두 줄은 커밋 동안만 빼고 되돌림) · push
- 의미 바꿈: 예(DM · 이메일 첫 화면 = 인라인 템플릿 목록 · 내 DM · 내 이메일 목록 → 입구 카드 DM 넷 · 이메일 둘 + 템플릿 창 · 만든 것 창(다섯 장씩 넘김) · 템플릿 미리보기 = 가상 예시 브랜드 · 사진(templateExampleOf · DB · AI 0) · 안내 글 mobile-dm · email-campaign steps 네 줄)
- 기대: OPS §2-2 = pull → 백엔드 build:safe → 프론트 build:safe → 적재 0 한 줄 reload(package.json 변경 0 = npm install 없음)
- 확인: 서버 HEAD · [verify-dist] 통과 · pm2 online · dist grep templateExampleOf · 프론트 dist/templates/examples 사진 12 · 화면(hanjul.ai DM · 이메일 첫 화면 입구 카드 · 템플릿 창 미리보기 사진 = 로컬에서 절대 주소라 못 본 것) · 에러 로그 재시작 뒤 새 줄
- 결과: 1208 Harold = 커밋 a903943f(경로 지정 27 파일 · DmBuilderPage 의 1203 watchProxyRefusals 두 줄은 커밋 동안만 빼고 되돌림 · git log -S 로 커밋에 없음 확인 · 목업 · 공용 문서 제외) · 앞서 실 PG 137파일 1,287 통과(스탬프 · 첫 실행 로그인 시험 retryAfterSeconds 61 1건 = 재실행 통과) · push a903943f(pre-push 통과 · a785565b..a903943f) · 서버 pull Fast-forward 27 files(package.json 0) · 백엔드 build:safe 12:30 [verify-dist] 통과(.js 980 · 두 판 3920 일치 · app.js 70777 bytes) · 프론트 build:safe(lazy 청크 62 실존 · 비literal 동적 import 0) · loading=0 → pm2 reload targetup-backend(id 4 ✓) · 12:38 확인 = HEAD a903943f · online · uptime 2m · restarts 7 · unstable 0 · script path dist/app.js · dist templateExampleOf 1 · dist/templates/examples 12 · 에러 로그 재시작 뒤 새 줄 = 12:36:49 [demo-data] 7일 창 밖 안내 1(재시작마다 나는 같은 종류) · 화면 확인 = 1208 Harold 「화면 정상」 = H1 끝

- 닫힘 = 1208 Harold 「화면 정상」(DM · 이메일 첫 화면) · 원장에서 옮김 1209
