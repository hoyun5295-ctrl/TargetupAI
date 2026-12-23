# 맞춤 제안 주소(제안 페이지) — 기능 상설 문서

> 호출어 = **제안 페이지 / 맞춤 제안 주소 / 업종 제안 페이지 / 상세이력 / pitch**
> 이 문서 = 구조 · 불변 원칙 · 파일 소유 · 시험 · 이력 색인. **상태 · 남은 일은 쓰지 않는다**(소유 = `status/STATUS-FEED.md` C174 카드 · 배포 기록 = `status/DEPLOY-LEDGER.md` C174).
> 시점 근거(무엇을 왜 그렇게 정했나)는 아래 설계서가 소유한다. 이 문서와 설계서가 다르면 **지금 코드가 진실**이다.

| 시점 | 문서 | 담은 것 |
|---|---|---|
| 1202 | [기능 유출 차단 원장 §7](2026-10-07-feature-leak-lockdown.md) | 임시 공개 페이지(긴 주소 하나 · 48시간 · 열릴 때 문자 · 감사) · 열람 보호 |
| 1203 | [업종 제안 페이지 설계서](2026-12-03-pitch-template-design.md) §0 ~ §9 | 업종 틀 다섯 · 업체 이미지만 교체 · 발급 화면 · 파일 CT · 결정 D1 ~ D5 · 구현 중 바뀐 것 14 |
| 1203 | 같은 설계서 §10 | 정제 넷(전담마케터 문안 · 포스터 색감 맞춤 · 열람 상세이력 · 진짜 메일함) |

## §0 30초 요약

- 영업 자료를 파일로 건네지 않고 **서버의 긴 주소 하나**로만 연다. 주소 = `https://hanjul.ai/api/pitch/<소문자 16진수 32자>` · 무인증 · 48시간 · 닫기 · 다시 열기 가능.
- 열릴 때마다 대표 번호로 문자 + `audit_logs` `pitch_open`. 발급본에는 열람 신호가 들어 있어 **누가(IP · 기기) 얼마나 머물렀고 몇 쪽까지 봤는지**를 대표가 「상세이력」 창에서 본다.
- 페이지는 **업종 틀 다섯**(화장품 · 의류 · 요식업 · 커머스 · 피부과) 중 하나다. 업체마다 바뀌는 것은 **업체 이름 · 칸 이미지 · 칸 아래 제품명 · 고른 예시 영상(★1219 C196 · 후보가 둘 이상인 틀만)뿐**이고 글 · 쪽 · 움직임은 틀이 고정한다.
- 칸 이미지 = 직원이 올린 **제품 상세 화면 스샷** → AI 판독(제품명 · 사진 자리) → 자르기 → 누끼 또는 사진 카드 → 카드 칸(코드 합성 · AI 0) / 포스터 칸(이미지 스튜디오 한 장 · 제품 색감에 맞는 틀).
- 만드는 곳 = 슈퍼관리자 대시보드 메뉴 「맞춤 제안 주소」(`/admin/pitch`) · AI 영업과 같은 허용 계정만.
- AI 영업 아웃리치([FEATURE-SALES-OUTREACH.md](FEATURE-SALES-OUTREACH.md))의 산출물을 **대신하는** 영업 결과물이다(설계서 §8 D5). AI 영업의 DM · 이메일 · 문안은 쓰지 않는다.

## §1 두 갈래

| 갈래 | 만드는 법 | 공개 · 감시 |
|---|---|---|
| (가) 손으로 만든 발표 파일(1202 신사에그의원) | 원본 HTML(`marketing/proposals/2026-11-hanjul-proposal/proposal-sinsa-egg.html`)에 글꼴 · 그림을 넣어 파일 하나로 묶고 서버 폴더에 직접 둔다 | 같은 공개 문 · 같은 문자 · 감사 · **열람 신호 없음**(신호 스크립트는 (나) 렌더만 넣는다) |
| (나) 업종 틀 맞춤 제안 주소(1203 ~ ) | 「맞춤 제안 주소」 화면에서 틀 · 업체 이름 · 스샷 → 이미지 만들기 → 미리보기 → 주소 만들기 | 같은 공개 문 · 문자 · 감사 + 열람 상세이력 |

두 갈래 모두 공개 문은 하나다(`routes/pitch-public.ts` → `watch-alert.ts` 피치 절).

## §2 불변 원칙(필독)

1. **공개 = 파일 하나 · 상태 = 그 파일의 수정 시각 하나.** `pitchDir()/<32자>.html` 이 있고 수정 시각이 48시간 안이면 열림 · 수정 시각이 `PITCH_CLOSED_MTIME`(2000-01-01)이면 닫힘 · ★1211 `PITCH_NO_EXPIRY_MTIME`(2100-01-01)이면 기한 없음(같은 48시간 식에서 열림 · 화면 · 발급은 안 씀 · 서버에서 손으로만 찍는다 · §10) · 그 밖은 만료 · 없으면 발급 실패. 이름 바꾸기 · 보관본 · 내용 복사로 상태를 만들지 않는다. 판정 = `pitchPageState` 한 함수(목록 · 닫기 · 다시 열기 응답이 모두 이 값).
2. **꼴이 다른 주소 · 없는 파일 · 시한 지남 · 닫힘 = 같은 404.** 공개 읽기 `readPitchPage` 는 `[a-f0-9]{32}` + `.html` 만 연다 → 곁 파일(`.meta.json`) · 임시 파일 · 초안 폴더(`drafts/`)는 공개 0.
3. **주소 32자는 발급 응답에서 한 번만 보인다.** 목록 · 문자 · 감사 · 열람 기록 · 화면에는 앞 8자만 남는다. 채팅 · 문서 · 기록에 32자를 붙이지 않는다.
4. **열람 = 본문을 내준 GET 만.** HEAD 는 문자 · 기록 0. 메신저 미리보기 로봇이 먼저 열면 기기 줄에 「로봇(…)」으로 찍힌다 = 주소가 바깥에 붙었다는 신호.
5. **페이지는 밖으로 통신하지 못한다.** 응답 정책(`PITCH_RESPONSE_HEADERS`) = 저장 안 함 · 검색 로봇 금지 · 다른 사이트에 끼워 넣기 금지 · `img-src data:` · `font-src data:` · `media-src data:`(파일 안에 넣은 예시 CF 영상 · ★1209) · `connect-src 'self'`(같은 주소의 열람 신호만 · ★1203). 그림 · 글꼴은 HTML 안에 data 주소로 묶는다(바깥 주소 0).
6. **업체마다 바뀌는 것 = 업체 이름 · 칸 이미지 · 제품명 · 고른 예시 영상뿐.** 같은 틀 · 다른 업체 둘의 렌더에서 그 셋을 빼면 글자가 같다(시험 · 영상 쪽 글 = 「가상 브랜드 {브랜드}, {종류}」 하나 · 예시 영상 후보 = `utils/pitch-cf.ts` 하나 · ★1219 C196). 업체마다 글을 AI 가 새로 쓰지 않는다 · 업체 사실(매출 · 고객 수 · 행사 · 가격)을 쓰지 않는다.
7. **필수 네 묶음은 틀이 끌 수 없다.** 1 데이터 받는 길(싱크 에이전트 · 직접 Excel 전달) / 2 특화 서비스(대행발송 · 대행캠페인 · 캠페인제안 · 모바일컨텐츠제작(영상 · DM · 이메일) · 바이럴) / 3 한줄로AI = 직접 만들어 보는 도구 / 4 Team 한줄로 = 전담마케터가 케어. 쪽 목록 `PITCH_PAGE_KINDS` 는 다섯 틀이 같고 끄는 칸이 없다.
8. **이름 자리 · 제품명 자리는 한 함수씩.** 업체 이름 = `pitchCompanyText`(앞뒤 공백 정리 · 1 ~ 20자 · 줄바꿈 · 제어 문자 = 거절 · HTML 이스케이프) / 제품명 = `pitchProductName`(1 ~ 80자 · 제어 문자 · 줄 구분 = 거절 · 가격 · 혜택 꼴 = 거절 = 공용 `hasBenefitPattern`). 판독한 이름이 걸리면 비우고 직원이 적는다.
9. **보이는 글자 금지** = 가운뎃점 · 줄표 · 모델명 · 가격 꼴 · 로드맵 낱말 · 효능 단정 · 지어낸 혜택 · 바이럴을 맡기는 곳 이야기(시험이 지킨다). 쪽에 쓰는 개수는 목록 길이로 렌더 때 만든다(틀 글에 개수 숫자 글자 0).
10. **발급 = 미리보기 판 그대로.** 판(`pitchDraftVersion`) = 틀 · 업체 이름 · 제품명 · 칸마다 고른 파일 이름(내용 해시 포함)의 해시. 발급 요청이 싣는 판이 지금 판과 다르면 409 · 칸 하나라도 지금 입력 열쇠 파일이 없으면 발급 거절.
11. **칸 결과 파일은 불변.** 칸 파일 = `slot-<칸>-<입력 열쇠 16자>-<내용 해시 16자>.jpg` · 한 번 쓴 파일은 덮어쓰지 않는다 · 칸의 지금 결과 = `currentSlotFiles` 한 함수(지금 입력 열쇠 파일 중 가장 늦게 생긴 것). 입력이 바뀐 뒤 늦게 끝난 옛 생성은 옛 열쇠라 골리지 않는다.
12. **서버는 네이버 · 업체 사이트에 요청하지 않는다**(AI 영업 불변 50 그대로). 스샷은 직원이 자기 화면에서 찍는다. 스샷 속 제품 사진은 그 업체에 보내는 그 페이지에만 쓴다(검색 노출 0 · 48시간).
13. **열람 신호는 발급본에만.** 미리보기 렌더(`preview: true`)에는 신호 스크립트가 없다 · 발급본도 주소 꼴(`/api/pitch/<32자>`)이 아니면(파일로 연 사본 등) 아무것도 보내지 않는다 · 실패는 전부 삼킨다(신호가 페이지를 막지 않는다).
14. **「본 쪽」 칸은 제안 페이지 신호에만.** `max_slide` 는 페이지 이름이 `pitch-<8자>` 이고 값이 정수일 때만 SQL SET 에 들어간다 · JBN 신호의 SQL 은 옛 글자 그대로(칸 추가 DDL 과 배포 순서가 어긋나도 JBN 기록은 그대로) · 값은 `GREATEST` 로만 올라간다.
15. **본 쪽 · 지금 쪽 = 그 쪽이 화면의 60% 이상 보일 때만.** 다음 쪽을 조금 엿본 것은 「본 쪽」이 아니다(`PITCH_SCRIPT` 관찰 콜백 · `intersectionRatio >= 0.6`).
16. **상세이력은 대표만.** 서버 문 = AI 영업 허용 계정(문 전체) + 감시 기록 권한 `isWatchLogViewer`(ENV `WATCH_VIEWER_IDS` · 기본 ceo) · 아니면 403. 화면 버튼은 목록 응답 `visitsAllowed` 로 그리지만 막는 것은 서버다.
17. **열람 보호의 한계를 보호로 말하지 않는다.** 우클릭 · 선택 · 복사 · F12 · 단축키 막기 · 개발자 도구가 열린 동안 가림막 = 손쉬운 빼가기만 막는다. 화면 캡처 · 녹화 · 브라우저 메뉴로 여는 개발자 도구 · 소스 보기 주소 · 저장은 막지 못한다. 실제 보호 = 주소 비밀 · 48시간 · 열람 문자 · 상세이력.
18. **미가입 · 직접발송만 쓰는 회사 = 동작 변화 0.** 이 기능은 슈퍼관리자 화면 · 공개 제안 주소 · 공용 방문 기록 화면만 쓴다(고객사 화면 · 발송 · 과금 경로 0).

## §3 파일별 소유

| 파일 | 소유하는 결정 |
|---|---|
| `backend/src/utils/pitch-template.ts` | 틀 다섯(`PITCH_TEMPLATES` · `PITCH_TEMPLATE_KEYS`) · 칸 정의(`slotsOf`) · 쪽 종류 · 순서(`PITCH_PAGE_KINDS` 14) · 이름 자리(`pitchCompanyText`) · 제품명 자리(`pitchProductName`) · 렌더(`renderPitchHtml` = 미리보기 · 발급 · 측정 · PDF 같은 결과) · 보이는 글자 뽑기(`pitchVisibleText` · 요소 경계 = 문단 경계) · 발표 스크립트(`PITCH_SCRIPT` = 열람 보호 + 한 번 내리면 한 쪽 + 60% 판정) · 열람 신호(`PITCH_VISIT_SCRIPT` · 발급본만) · 순수 · DB 0 |
| `backend/src/utils/pitch-cf.ts` | ★1219 C196 영상 쪽 예시 CF 후보(`pitchCfChoices` · 첫 줄 = 기본 = 지금 레시피 예시 · 새 후보 파일 = `backend/assets/pitch-cf`(공개 정적 길 0) · `pitchCfOf`(없음 = 기본 · 틀 밖 = null) · `pitchCfBytes` · `pitchCfSrc`(해시 틀림 = 던짐)) · 화장품 = 결온 Ms.한줄 / 세라 · 의류 = 울 니트 Ms.한줄 / 비키니 세라 · 공통 Team 제안 · 영상 스튜디오 예시는 이 표를 읽지 않는다 |
| `backend/src/utils/pitch-images.ts` | 초안(`createPitchDraft` · `readPitchDraft` · 7일 지난 초안 정리) · 스샷 받기(`addPitchShot` · 회전 바로잡기 · 판독) · 다시 자르기 · 제품명 고치기 · 순서 · 지우기 · 누끼 / 사진 카드 판정(`cutoutOrPhoto`) · 칸 입력 열쇠(`slotInputKey`) · 칸의 지금 파일(`currentSlotFiles`) · 판(`pitchDraftVersion`) · 칸 이미지 만들기(`makePitchSlot`) · 미리보기(`previewPitchDraft`) · 발급(`publishPitchDraft`) · ★ C196 예시 영상 고르기(`choosePitchCf` · 기본 = 칸 지움 · 판 = 고른 후보 id + 파일 해시) |
| `backend/src/utils/watch-alert.ts` 피치 절 | 공개 폴더(`pitchDir` · ENV `PITCH_DIR` · 없으면 홈 폴더 `pitch-pages`) · 공개 읽기(`readPitchPage` · 48시간 `PITCH_TTL_MS`) · 열릴 때 문자 · 감사(`handlePitchOpen` · `describeDevice`) · 응답 정책(`PITCH_RESPONSE_HEADERS`) · 호출 상한(`PITCH_RATE` = IP당 10분 30번) · 발급 파일 쓰기(`publishPitchPage`) · 상태(`pitchPageState`) · 닫기 · 다시 열기(`setPitchPageOpen`) · 목록(`listPitchPages`) · 8자 → 주소(`pitchTokenOf`) · 열람 수(`countPitchOpens`) |
| `backend/src/routes/pitch-public.ts` | `GET /api/pitch/:token`(무인증 · 배선만 · `app.ts` 에서 helmet 앞 마운트) |
| `backend/src/routes/admin-pitch.ts` | `/api/admin/pitch/*`(배선만 · 문 = `authenticate` + `requireSuperAdmin` + `isSalesOutreachOperator` 한 곳 `router.use`) · 감사 `pitch_issue` · `pitch_close` · `pitch_reopen` · 상세이력 문(`isWatchLogViewer` 한 번 더) |
| `backend/src/utils/public-visits.ts` | 방문 기록 CT(JBN 과 공용) · 제안 페이지 이름(`PITCH_VISIT_PAGE_RE` · `pitchVisitPage`) · 신호 거름(`parseVisitStart` · `parseVisitBeat`) · 저장(`recordVisitStart` · `recordVisitBeat`) · 읽기(`loadPublicVisits`) · 90일 보관 워커 |
| `backend/src/routes/public-visits.ts` | `POST /api/public/visits/start` · `/beat`(무인증 · 늘 204 · 표 없음 = 503) |
| `backend/src/utils/event-image-extract.ts` | 제품 스샷 판독 `extractProductShot`(「보이는 것만 전사」 · `{ name, box }`) · 좌표 판정 `productShotBox`(0 ~ 1 로 자름 · 5% 미만 = null) |
| `backend/src/utils/sales-outreach-media.ts` | 제품 색감 `productToneFromPng`(몸통 중 채도색 30% 미만 = 무채) · 틀 대표색 `accentTone` · 거리 `toneDistance` |
| `backend/src/utils/sales-outreach-produce.ts` | 포스터 틀 고르기 `pickTemplateByTone`(색감 없음 = `pickTemplate`) · 누끼 판정 `cutoutOpaqueRatio` · `cutoutAlphaOk` · 사진 카드 `normalizePhotoForCard` · `framePhotoCard` · 카드 배경 `codeBackdrop` · 내부 회사 `getOutreachContext` · 공개 주소 앞머리 `PUBLIC_BASE` |
| `frontend/src/pages/PitchPage.tsx` | 「맞춤 제안 주소」 화면(틀 카드 · 업체 이름 · 스샷 칸 · 제품 카드 · 칸 격자 · 미리보기 · 주소 만들기 · 만든 주소 목록 · 상세이력 창) · 요청 잠금 `guard` 한 곳 · 응답 판정 `readJson` 한 곳 |
| `frontend/src/components/admin/PublicVisitsSection.tsx` | 방문 기록 표(JBN 회원 탭과 공용) · 응답에 `slideCount` 가 있으면 「본 쪽」 칸 · 「가장 멀리 본 쪽」 숫자 |
| `frontend/src/App.tsx` · `pages/AdminDashboard.tsx` | 라우트 `/admin/pitch`(super_admin) · 메뉴 「맞춤 제안 주소」(AI 영업 허용 계정에만) |
| `frontend/src/constants/audit-action-labels.ts` | 감사 이름(발급 · 닫기 · 다시 열기) |

## §4 흐름

### 4-1 발급(화면 「맞춤 제안 주소」)

1. 틀 카드(이름 · 필요한 스샷 수) → 업체 이름 → `POST /drafts` = 초안 폴더 `pitchDir()/drafts/<32자>/` + `draft.json { id, template, company, products[{ id, rev, name, box, cut, readError }] }`(제품 순번 = 배열 순서 · 따로 칸 없음).
2. 스샷 칸 N개에 한 장씩 `POST /drafts/:id/shots`(파일 크기 상한 = 이미지 스튜디오 제품 사진 상한) → 회전 바로잡은 PNG 저장 → 판독 `extractProductShot`(정산 = `runChargedAi` · AI 영업 내부 회사 ENV `OUTREACH_COMPANY_ID` · 성공 = 제품명 있음 그리고 좌표 있음일 때만 차감) → 좌표대로 자르기(둘레 여백 2%) → `cutoutOrPhoto`.
   - `cutoutOrPhoto` = 누끼 서비스 예외 · 출력 디코드 실패 · 알파 범위 밖 = 사진 카드(잘린 사진 그대로) · 정상 = 누끼. 공용 `cutoutAlphaOk(null)` = 통과(AI 영업 동작)는 그대로 두고 이 함수는 null 을 넘기지 않는다.
   - 판독 실패 = 미차감 · 제품 카드에 사유 · 직원이 제품명을 적고 손으로 자른다(`/products/:pid/crop` · `/name`).
3. 「이미지 만들기」 = 칸마다 `POST /drafts/:id/slots/:slot`(`makePitchSlot`).
   - 카드 칸(DM 대표 · DM 카드 · 이메일 대표 · 이메일 블록) = 코드 배경(흰색 → 연한 베이지 세로 그라데이션) 위에 누끼 합성 · 사진 카드 제품은 사진 카드 합성 · AI 0.
   - 포스터 칸 = 이미지 스튜디오 `generatePoster` 한 장 · 틀 = `pickTemplateByTone`(§6) · 글자 = 틀이 정한 고정 세 줄(라벨 · 제목 · 부제 · 업체 사실 0 · 혜택 꼴 0) · 정산 0(내부 원가). 표지는 포스터 칸을 다시 쓴다.
3-1. ★1219 C196 「영상 쪽 예시 CF」 칸(후보가 둘 이상인 틀만 · 스샷 칸 위) = 후보 영상(`GET /templates/:key/cf/:cf` · 해시 맞을 때만) · 「이 영상으로」 = `POST /drafts/:id/cf { cf }` → `draft.json` 의 `cf`(기본 = 칸 없음). 미리보기 뒤에 바꾸면 판이 달라져 발급 = 409.
4. 「미리보기」 `GET /drafts/:id/preview` = 렌더(`preview: true` · 빈 칸은 빈 자리 · 신호 스크립트 0) + 판(빈 칸이 있으면 null).
5. 「주소 만들기」 `POST /drafts/:id/publish { version }` → 판 대조(다르면 409) → 렌더(발급본 = 신호 스크립트 포함) → `publishPitchPage` → 응답 `{ url, page }` 한 번 · 감사 `pitch_issue { page, template, company, draftId }`.
   - `publishPitchPage` 순서 = ① 곁 파일 `<32자>.meta.json { template, company, draftId, draftVersion, issuedBy, issuedAt }` 임시 → 이름 바꾸기 ② HTML 임시 → 이름 바꾸기 **마지막**(공개 = 이 한 번). 곁 파일만 남은 주소 = 발급 실패(목록 제외 · 다시 열기 대상 아님).
6. 만든 주소 목록 `GET /pages` = 업체 · 틀 · 만든 사람(발급 때 로그인 아이디) · 상태 · 닫히는 시각 · 열람 수(`pitch_open` 감사 수) · `visitsAllowed`.

### 4-2 공개 열람

`GET /api/pitch/:token` → `readPitchPage`(꼴 · 파일 · 48시간) → 본문 + `PITCH_RESPONSE_HEADERS` → `handlePitchOpen` = 대표 번호(ENV `WATCH_ALERT_PHONES`)로만 문자(시각 · IP · 사무실 여부 · IP 주인 · 기기 · 같은 IP 30분에 한 번) + `audit_logs` `pitch_open`(target_type `pitch_page` · user_id NULL · details `{ page, ip, owner, device, office, offHours, smsSent }` · 열릴 때마다).

### 4-3 닫기 · 다시 열기

`POST /pages/:page/close` · `/reopen` → `pitchTokenOf`(8자 → 주소) → `setPitchPageOpen` = `utimes` 한 번(닫기 = 2000-01-01 · 다시 열기 = 지금 = 새 48시간) → 끝난 뒤 `pitchPageState` 가 요청한 상태일 때만 성공 + 감사 · 아니면 409 `PITCH_STATE_UNCHANGED`(감사 0).

### 4-4 열람 상세이력

1. 발급본의 `PITCH_VISIT_SCRIPT` 가 주소에서 앞 8자를 읽어 페이지 이름 `pitch-<8자>` 를 만든다(발급 HTML 에 주소를 넣지 않는다).
2. 열 때 `POST /api/public/visits/start { id, page, browserKey, src: null, referrerHost }`(브라우저 열쇠 = localStorage `hanjul.visitor` · 그 브라우저에 한줄로 로그인 흔적이 있으면 「누구」를 적는다 = JBN 과 같은 길).
3. 화면이 보이는 동안의 시간 + 가장 멀리 간 쪽(`.deck` 의 `data-max`)을 30초마다 · 숨길 때 · 떠날 때 `POST /beat { seconds(≤ 60), maxSlide }`. 서버는 머문 시간을 흐른 시간 + 5초 여유 · 6시간 상한으로 자르고, `max_slide = GREATEST(COALESCE(max_slide, 0), $7)`. ★1223 C205 = `slides`(쪽마다 머문 초의 지금까지 합) → `slide_seconds`(합이 줄지 않고 흐른 시간을 넘지 않을 때만).
4. 「만든 주소」 줄 「상세이력」 → `GET /pages/:page/visits?days=` → `loadPublicVisits(pitch-<8자>)` + `slideCount = PITCH_PAGE_KINDS.length`(14) → 창 = 방문 기록 표(들어온 시각 · 머문 시간 · 본 쪽 n/14 · 누구 · 기기 · IP · 같은 브라우저 방문 · 들어온 곳) + 「가장 멀리 본 쪽」. ★1223 C205 = 시각을 누르면 쪽별 머문 시간 · 회선 주인 칸(`pitchIpOwners`) · 「자동 접속 의심」(2분이 지나도 0초 · 로그인 흔적 없음) · 평균은 0초 방문을 뺀 값(설계서 §11).
5. 칸이 없을 때(DDL 전) = 신호 `/beat` 와 상세이력 문이 503 `DB_MIGRATION_PENDING` · 들어온 기록(`/start`)은 쌓인다 · JBN 기록 · 화면 0 변화.

## §5 틀 · 쪽 · 칸

| 틀 | key | 스샷 수 | 포스터 장면 업종 풀 |
|---|---|---|---|
| 화장품 | `beauty` | 6 | beauty |
| 의류 | `fashion` | 6 | fashion |
| 요식업 | `food` | 4 | food |
| 커머스 | `commerce` | 6 | home |
| 피부과 | `derma` | 4 | health |

- 쪽 14(다섯 틀 같은 순서) = `cover` 표지 · `data` 데이터 받는 길 · `work` 한줄로가 하는 일 · `flow` 업종 고객 흐름 · `journeys` 여정 · 자동 마케팅 · `dm` 모바일 DM 모션 · `email` 이메일 마케팅 모션(메일함 세 칸) · `poster` 포스터 셋 · `services` 특화 서비스 · `check` 보내기 전 확인 · `ways` 두 가지 방식(한줄로AI ↔ Team 한줄로) · `team_room` Team 방 · `team_roles` 역할 표 · `weeks` 첫 4주.
- 칸 = 포스터 셋(`poster1 ~ 3` · 1080×1440) · `dm_hero`(1080×810) · `dm_card1 ~ 2`(800×800) · `mail_hero`(1200×600) · `mail_block1 ~ 3`(800×800). 칸마다 쓰는 제품 순번은 틀이 정한다 · 업체가 바뀌어도 칸 정의는 그대로.
- 여정 시작 조건 이름 = `utils/journey-trigger-capability.ts` 라벨 그대로(구현된 것만).
- 움직임 = CSS(쪽이 보이면 `play`) · 줄인 움직임 설정이면 마지막 장면 정지 · 인쇄 = 움직임 0 · 쪽마다 한 장.
- 넘기기 = 휠 한 번에 한 쪽 · 화살표 · PageUp/Down · Home/End · 점 버튼 · 마우스 끌기 · 화면 크기에 맞춰 키움(`--k` = 1280×720 기준).

## §6 문안 계약

- 특화 서비스 쪽 제목 = 「기획부터 보내는 일까지 한줄로가 맡습니다」 · 다섯 칸 모두 Team 한줄로에서 전담마케터와 진행(쪽 부제).
- 대행발송 = 정해진 요청서 양식 → 발송 담당 → 업체 담당자가 테스트 문자를 확인하고 승인하면 발송(테스트 문자 · 승인 요청 문자 = 따로 오는 두 문자). 내부 = 대행발송 Agent 가 대행발송 메일 접수를 쓰지만 고객 글에는 「발송 담당」.
- 대행캠페인 = 프로모션과 캠페인 설계를 기획부터 결과 정리까지 · 모바일컨텐츠제작 = DM · 이메일 · 쇼츠 · AI CF · 바이럴 = 블로그와 SNS 바이럴.
- Team 한줄로 카드 · Team 방 쪽 · 역할 표에 콘텐츠(쇼츠 · AI CF) · 바이럴 줄. 바이럴을 맡기는 곳 이야기는 고객 글에 0.
- 메일함 쪽 = 폴더 · 목록 · 읽기 세 칸 · 「메일 검색」 · 받은메일함 · 광고 제목 「(광고) …」 · 보낸 사람 동그라미 · 받는 사람 · 시각 · 답장 · 전달 · 지우기 · 본문 아래 수신거부 줄(실제 메일 엔진의 광고 머리 · 꼬리와 같은 꼴). 창 머리 점 셋 장식 0(Team 방 창 머리도 방 이름 · 참여자).
- DM 문자 견본 = 「(광고) {업체}」 · 견본 이름 「김한줄」 · 수신거부 번호는 도달 불가 견본(`080-000-0000`).

## §7 포스터 색감 맞춤

- 칸 사진(누끼 · 자른 사진)의 색감 = `productToneFromPng`(몸통 중 채도색 30% 미만 = 무채).
- 업종 풀(`outreachTemplatePool` · 이번 달 · 업종 제외 규칙 = `pickTemplate` 과 같다)에서 대표색(`accent`)과의 거리(`toneDistance`)가 가장 가까운 셋(`TONE_PICK_TOP`) 중 씨앗(`hashSeed`)으로 하나 · 같은 거리는 id 순. 무채 제품 = 무채 틀 먼저 · 색 있는 제품 = 색상 각도 차 + 밝기 차.
- 색을 못 읽으면(null) · 풀이 비면 옛 `pickTemplate` 그대로.
- 측정(1203) = 업종 풀 다섯 모두 무채 틀 셋 이상(beauty 20 · fashion 24 · food 3 · home 6 · health 6).

## §8 권한 · 설정 · 저장 · DB

| 무엇 | 값 |
|---|---|
| 만들기 · 목록 · 닫기 · 다시 열기 | 슈퍼관리자 + `isSalesOutreachOperator`(ENV `SALES_OUTREACH_ALLOWED_USERS` · 코드 기본 ceo · suran · 운영 `.env` 에 키가 따로 있으면 그 값) |
| 상세이력 | 위 + `isWatchLogViewer`(ENV `WATCH_VIEWER_IDS` · 코드 기본 ceo) |
| 판독 정산 · 준비 여부 | AI 영업 내부 회사(ENV `OUTREACH_COMPANY_ID` · 없으면 틀 목록 `ready: false` = 「준비 안 됨」) |
| 열람 문자 받는 번호 | ENV `WATCH_ALERT_PHONES`(대표 번호) |
| 공개 폴더 | ENV `PITCH_DIR` · 없으면 서버 홈 `~/pitch-pages/`(저장소 밖) · 초안 = 그 안 `drafts/` · 손으로 닫아 둔 (가) 파일 보관 = `~/pitch-closed/`(서버 운영 관례 · 코드 0) |
| 열람 감사 | `audit_logs` action `pitch_open` · `pitch_issue` · `pitch_close` · `pitch_reopen` · target_type `pitch_page` · 주소 = `details.page`(앞 8자 · `target_id` 는 uuid 칸이라 비움) |
| 방문 기록 | `public_page_visits`(C145 표 · `page` = `pitch-<8자>` · ★1203 `max_slide smallint` = 원장 C174-DDL-1 · ★1223 `slide_seconds integer[]` = 원장 C205-DDL-1) · 90일 보관 · 표 정의 = `status/SCHEMA.md` |

## §9 시험

| 시험 | 지키는 것 |
|---|---|
| `utils/__tests__/pitch-page-1202.test.ts` | 공개 읽기 꼴 · 48시간 · 404 · 문자 · 감사 · HEAD 0 · 응답 정책(`connect-src 'self'` 포함) |
| `utils/__tests__/pitch-template-1203.test.ts` | 필수 네 묶음 · 업체만 바뀜 · 쪽 틀 · 이름 자리 · 금지 글자 · 바깥 주소 0 · 정제 묶음(전담마케터 문안 · 메일함 · 바이럴 맡기는 곳 0) |
| `utils/__tests__/pitch-images-1203.test.ts` | 초안 만들기 · 읽기 · 스샷 올리기 · 판독 · 자르기 · `cutoutOrPhoto` · 제품 고치기 · 칸 이미지 만들기 · 미리보기 판 그대로 발급 · ★ C196 예시 영상 고르기 · 판 · 발급본 영상 |
| `utils/__tests__/c196-pitch-cf-1219.test.ts` | ★ C196 후보표(첫 줄 = 레시피 예시 · 해시) · 새 후보 = 공개 폴더 밖 · 렌더 = 고른 영상 · 틀 밖 = 거절 · 공통 Team 제안 · 영상 스튜디오 예시 변경 0 |
| `utils/__tests__/pitch-issue-1203.test.ts` | 발급 = 곁 파일 먼저 · HTML 마지막 · 닫기 · 다시 열기 = 수정 시각 하나 · 앞 8자 → 주소 · 열람 수 |
| `utils/__tests__/admin-pitch-route-1203.test.ts` | 문(로그인 · 슈퍼관리자 · 허용 계정) · 상세이력 문(감시 기록 권한 · 403 · 503) |
| `utils/__tests__/pitch-visits-tone-1203.test.ts` | 신호 거름(제안 페이지만 `maxSlide`) · SQL 갈래(JBN SQL 글자 그대로) · 색감 · 틀 고르기 |
| `utils/__tests__/c145-session-visits.test.ts` K7 | 방문 기록 배선 = 공용 부품 `PublicVisitsSection` |
| `utils/__tests__/pitch-visits-1203.pg.test.ts`(실 PG) | 원장 블록 C145-DDL-2 · C174-DDL-1 글자 그대로 · DDL 전(사본에서 칸을 지우고 시작) · 뒤 · GREATEST |
| `utils/__tests__/c113-cleanup-1107.test.ts` K25 | 발행 소스 문자열(스크립트 주석 포함)에 리뷰 표지 0 |

품질 관문(설계서 §4) = 쪽 측정(`tools/measure_slides.js` · 업체 이름 20자 · 1자 · 넘침 · 잘림 0) · 계약 시험 · Codex 문안 리뷰 · 실제 업체 실측.

## §10 운영 명령(읽기만 · 서버 셸)

- 열람(문자) 기록: `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT created_at AT TIME ZONE 'Asia/Seoul' AS at, details->>'page' AS page, host(ip_address) AS ip, details->>'device' AS device, details->>'smsSent' AS sms FROM audit_logs WHERE action = 'pitch_open' ORDER BY created_at DESC LIMIT 50"`
- 상세이력 집계: `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT page, count(*), max(max_slide), round(avg(visible_seconds)) FROM public_page_visits WHERE page LIKE 'pitch-%' GROUP BY 1;"`
- 발급 · 닫기 기록: `docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT created_at AT TIME ZONE 'Asia/Seoul' AS at, action, details->>'page' AS page, details->>'company' AS company FROM audit_logs WHERE action IN ('pitch_issue','pitch_close','pitch_reopen') ORDER BY created_at DESC LIMIT 50"`
- ★1211 손 파일((가) 갈래) 기한 없이 열기 = 파일을 `~/pitch-pages/<32자>.html` 로 두고 `touch -m -d "2100-01-01 00:00:00 UTC" ~/pitch-pages/<32자>.html` 로 수정 시각을 `PITCH_NO_EXPIRY_MTIME` 에 맞춘다(첫 쓰임 = 한줄로 서비스 소개 · 신용보증기금 전달). 닫기는 아래 줄과 같다.
- 손 파일((가) 갈래) 닫기 = 화면의 닫기와 같은 효과를 원하면 파일을 `~/pitch-closed/` 로 옮긴다(되돌리면 같은 주소 · 48시간이 지났으면 시각을 새로 찍는다). 명령은 Harold 「배포 시작하자」 뒤 그때 낸다.

## §11 이력

| 커밋 | 날짜 | 내용 |
|---|---|---|
| `40e51fa1` | 1202 | 임시 공개 페이지(공개 문 · 48시간 · 열릴 때 문자 · `pitch_open` 감사 · 응답 정책) · 신사에그 발표 파일 |
| `985fc263` | 1203 | 발표 파일 열람 보호(우클릭 · 단축키 · 개발자 도구 가림막) · 원장 §7 한 줄 |
| `0e3ae340` | 1203 | 업종 제안 페이지(틀 다섯 · 스샷 → 칸 이미지 · 발급 화면 · 파일 CT · 닫기 · 다시 열기) · 설계 Codex 8R · 구현 7R approve |
| `ef50a1f7` | 1203 | 공통 문안 = 특화 서비스 다섯 모두 전담마케터와 · 대행발송 = 요청서 양식 → 발송 담당 → 담당자 승인(설계서 §8 D3) |
| `82419526` | 1203 | 정제 C174 = 전담마케터 문안 · 포스터 색감 맞춤 · 열람 상세이력(대표만 · DDL `max_slide`) · 진짜 메일함 · Codex 3R approve · 배포 1203 밤(원장 C174-H1) |

| (미커밋) | 1223 | ★ C205 상세이력 = 쪽별 머문 시간 · 회선 주인(해외 이름) · 자동 접속 의심 · 설계서 §11 |
| `5b2fd69e` | 1219 | ★ C196 영상 쪽 예시 CF 고르기(화장품 = 결온 세라 · 의류 = 비키니 세라 · 맞춤 제안에서만) · 설계서 `docs/2026-12-19-c196-pitch-cf-choice-design.md` |

- 1203 신사에그 미팅 취소 → (가) 발표 파일은 서버에서 `~/pitch-closed/` 로 옮겨 닫음(지우지 않음).
- 이 배포(82419526) 전에 발급한 주소에는 신호 스크립트가 없다 → 상세이력은 그 뒤 새로 만든 주소부터 · 포스터 색감 맞춤도 다시 발급해야 적용.

## §12 설계와 다른 자리 · 뒤집힌 판단

- 구현 중 바뀐 것 14건(제품명 = 이미지에 굽지 않고 페이지 글자 · 카드 칸 = 코드 배경 · 견본 이미지 보류 · 포스터 글자 고정 · 표지 = 포스터 칸 재사용 · 14쪽 · 순번 = 배열 순서 · 미리보기 빈 칸 허용 · 제품명 판정 한 함수 · 보이는 글자 문단 경계 · 만든 사람 = 곁 파일 · 초안 쓰기 차례 · 화면 잠금 한 곳 · 감사 target_id 비움) = [설계서 §9](2026-12-03-pitch-template-design.md).
- 정제 리뷰에서 불수용한 지적과 이유(앞 8자로 꾸민 신호 = JBN 과 같은 무인증 신호 설계 · 점 이동 직후 반대 키 = 연속 입력 누적 설계) = `status/DEPLOY-LEDGER.md` C174 · 커밋 `82419526` 메시지.
