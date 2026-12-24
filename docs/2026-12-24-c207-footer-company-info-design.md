# C207 · DM · 메일 꼬리 회사 정보 = 넣는 자리와 읽는 자리 맞추기 설계서 (2026-12-24 · Harold 승인 1224 「아냐 아예 수정해 지금 어짜피 AI 문안생성 하는업체 거의 없어」 = 업종까지 이번에)

## 0. 접수와 판정

**접수**: 임은지 cmxzhnf5t1970jn15lkmffcu5 · 12-23 11:03 · 「기본정보에 회사내용을 기재하고 모바일디엠을 생성해봤는데 … 꼬리에 대표자 · 주소 이 없어요 … 링크만 받기 & 보내기 자체가 되지 않습니다. 사용자 아이디랑 관리자 아이디 모두 기본정보 캡쳐화면과 같이 적어놨는데 뭐 누락된 부분이 있어서 안되는걸까요?」

**판정** = 결함(직원 누락 아님). 화면대로 다 적어도 막힌다. 접수 때 판 69ee3548 과 지금 93b3a760 사이에 관련 파일 변경 0.

**운영 실측(12-24 08:07 · Harold 실행)**
- 인비토(c7c97996): 대표자 없음 · 사업자 주소 없음 · 기본정보 탭 주소 있음 · 템플릿 DM 8(발행 0) · 템플릿 메일 3.
- 템플릿 DM · 메일을 쓰는 회사 = 둘(둘 다 인비토 계열 · 다른 한 곳은 대표자 · 주소 있음).
- 사업자번호는 있는데 대표자가 빈 회사 1 · 주소가 기본정보 탭에만 있는 회사 1.
- 슈퍼관리자 종목 칸(`business_item`)에만 값이 있는 회사 110 / 152.

## 1. 미가입 · 직접발송 동작 변화 0 증명

| 변경 | 닿는가 | 근거 |
|---|---|---|
| H1 ~ H4(기본정보 탭 · 꼬리 주소 · 안내) | 닿지 않음 | 탭 · 템플릿 DM · 템플릿 메일 = 모바일 DM 요금제 문(`dm.ts:369`) 뒤 · 문자 발송 코드 0줄 |
| H5 종목 한 칸 · H6 업종 | **닿음**(세금계산서 · 거래내역서의 종목 · 업태 칸) | 정산에 사업자를 따로 안 넣은 회사만. 종목 = 빈칸 → 넣어 둔 값(57곳) · 업태 = 업종 영문 코드(29곳) → 빈칸(직원이 등록증 업태를 넣음). 금액 · 번호 · 발행 흐름 · 문자 발송 변화 0 |

## 2. 흐름 표 — 꼬리 칸마다 넣는 자리 · 읽는 자리

읽는 자리는 하나 = `dm-brand-frame.ts:brandFrameOf`(만들기 `dm-template-build.ts:453 · 529` · 발행 · 발송 잠금 `:677` · 맞춤 `:643`). 칸 = `FRAME_FIELDS` 14(소스에서 뽑음).

| 꼬리 칸 | 꼭 | 읽는 칸 | 고객사가 넣는 화면 | 판정 |
|---|---|---|---|---|
| 로고 | 꼭(브랜드명 있으면 면제) | 킷 logo_url | 브랜드킷 탭 | 정상 |
| 브랜드 이름 | | 회사 · 사용자 brand_name | 기본정보 탭 | 정상 |
| 고객센터 번호 | 꼭 | 킷 · 사용자 contact.cs_phone | 기본정보 탭 | 정상 |
| 운영 시간 | | contact.cs_hours | **없음** | D3 |
| 상호 | 꼭 | company_name | 기본정보 탭(관리자) | 정상 |
| 대표자 | 꼭 | ceo_name | **없음**(템플릿 만들기 창을 관리자가 열었을 때만) | **D1** |
| 사업자등록번호 | 꼭 | business_number | 기본정보 탭(관리자) | 정상 |
| 통신판매업 신고번호 | | contact.mail_order_no | **없음** | D3 |
| 주소 | 꼭 | companies.address | **다른 칸에 저장**(탭 「주소」 = contact.address) | **D2** |
| 이메일 · 홈페이지 | | contact | 기본정보 탭 | 정상 |
| 인스타그램 · 유튜브 | | sns | 기본정보 탭 | 정상 |
| 카카오 | | sns.kakao | **없음** | D3 |

막힘 → 고치러 가는 길: 잠금(`templateReleaseBlock`) → 답 `{ code, error, items }` → 화면.

| 화면 | 지금 보이는 것 | 고치러 가는 길 | 판정 |
|---|---|---|---|
| 보내기 창 DM · 메일(`MakeSendModal.tsx:424 · 651`) | 글 한 줄 | 없음 | D4 |
| DM 만들기 발행(`DmBuilderPage.tsx:1520`) | 알림 한 줄 | 없음 | D4 |
| 템플릿 만들기 창(`DmTemplateWizard.tsx:482`) | 「관리 화면 열기」 | `/manage` = 회사 정보 칸 0 | D4 |
| 만든 뒤 알림(`DmBuilderPage.tsx:1289` · `EmailCampaignsPage.tsx:999`) | 「○○ 은 관리자 계정에서 넣어 주세요」 | 어디인지 없음 | D4 |

같은 모양(넣는 칸 ≠ 읽는 칸) 전수 = 회사 사업자 칸 여섯:

| 칸 | 슈퍼관리자 저장 | 읽는 자리 | 판정 |
|---|---|---|---|
| 상호 · 사업자번호 · 대표자 · 주소 | 같은 칸 | 같은 칸 | 정상 |
| 종목 | `business_item`(`admin.ts:1792`) | `business_category`(세금계산서 `taxbill-popbill.ts:802` · 거래내역서 `billing-pdf.ts:46 · 639` · 기본정보 탭 · 행사 기획 소재) | **D6** |
| 업태 | `business_type` | 같은 칸 · 다만 회사 설정 「업종」도 같은 칸에 `cosmetics` 같은 코드를 씀(`Settings.tsx:299`) | **D7** |

## 3. 결함 장부 · 처방

뿌리 = 새 뿌리(R137 예정) 「꼭 있어야 한다고 막는 칸을 넣는 화면이 없거나, 넣는 화면이 다른 칸에 쓴다」.

| 결함 | 처방 | 소유 |
|---|---|---|
| D1 대표자 칸 없음 | 기본정보 탭 회사 · 사업자 묶음에 「대표자」(서버는 이미 읽기 · 저장 · 권한 판정을 함 = 화면만) | `BrandBasicInfoTab` |
| D2 주소 엇갈림 | ① 같은 묶음에 「사업장 주소(DM · 이메일 꼬리에 들어가요)」 ② 연락처 묶음 「주소」 = 「매장 주소」 ③ 이름은 「매장 주소(사업장 주소가 비어 있으면 꼬리에 들어가요)」까지만 말한다(「매장 방문」 템플릿은 따로 묻는 매장 주소를 쓴다) ④ 사업장 주소가 비면 이미 적어 둔 매장 주소를 꼬리에 씀(다시 입력 0 · 계정 정산 사업자를 쓰는 계정은 섞지 않음) | `dm-brand-frame.ts:brandFrameOf` |
| D3 선택 칸 셋 | 기본정보 탭에 운영 시간 · 통신판매업 신고번호 · 카카오톡 채널. 신고번호의 바꿀 수 있는 칸 이름은 `mail_order_no`(연락처 묶음 접두 없음)라 화면이 그 이름으로 판정 | `BrandBasicInfoTab:canContact` |
| D4 막다른 안내 | 서버 글이 빠진 칸과 누가 어디서 넣는지를 함께 말한다(글 하나 = `templateReleaseBlock`). 화면은 그 코드를 받으면 **그 자리에서 기본정보 창을 바로 연다**(전역 창 하나 `BrandInfoGate` · 부르는 말 `askBrandInfo(답)` 한 줄 · z 2600 = 미수신자 재발송 창 2000 위 · 글을 창 위에 그대로 보임). 못 바꾸는 칸은 탭이 이미 잠그고 까닭을 적는다. 만들기 창의 `/manage` 링크 · 만든 뒤 알림 두 곳 = 문장 하나(마법사가 지음): 회사 사업자 = 「관리자 계정의 AI 메모리 → 브랜드 학습 → 기본정보」 · 정산 등록 사업자 = 고객센터(읽기 답에 `legal_source` 를 더함) | `utils/brand-info-gate.ts` · `BrandInfoGate.tsx` |
| D5 글 | 「꼬리에 대표자 · 주소가 비어 있어요. 회사 정보를 한 번 넣으면 모든 DM에 들어가요. 대표자는 회사 관리자 계정에서 넣을 수 있어요.」(조사 맞춤 · 정산 등록 사업자 = 고객센터) | `templateReleaseBlock` |
| D6 종목 두 칸 | 슈퍼관리자 저장 · 불러오기를 `business_category` 로(보내는 이름 = `businessCategory`) · **사업자 · 업종 칸은 그 창에서 바꾼 것만 보냄**(080 과 같은 방식 · 열어 둔 창이 옮긴 값을 옛 값으로 되돌리지 않게) · 옛 화면이 보낸 `businessItem` = 409 새로 고침(회사 정보 칸 쓰기 0 · 같은 단추가 함께 보내는 필드 · 카드 요청은 지금처럼 따로 저장됨 = 담당자가 고른 값 그대로) · 옛 값 110곳은 빈칸일 때만 옮김 · 두 칸이 다른 회사 0(실측) | `admin.ts` · `CompanyDetailModal:handleUpdateCompany` · 원장 DML 1 |
| D7 업종이 업태 칸에 | ① 회사 설정 「업종」 = `industry_code`(기본정보 탭과 같은 칸 · 고르는 목록 = `INDUSTRY_CODES` 를 서버가 함께 줌) · 옛 화면이 보낸 `business_type` = 409 새로 고침 ② AI 재료의 「업종」 줄 = `withScopedBrandName` 이 얹는 `industry_text` 하나(업종 칸 이름 · 비었으면 지금처럼 업태 글 = 나빠지는 회사 0) · 읽는 파일 전부 바꿈 ③ 옛 값 29곳 = 업종 칸이 비었을 때만 옮기고 업태에서 뺌(cosmetics→beauty · food→food · fashion→fashion · education→edu · healthcare→health · other→etc) | `brand-scope.ts:identityOf` · `companies.ts` · `Settings.tsx` · 원장 DML 2 |
| D8 「보내기」로 바로 보내면 꼬리 검사 · 맞춤을 건너뜀(설계 리뷰 1R) | 첫 발행 판정 = `/publish` 와 같은 함수 하나(`dmPublishBlockOf` = 중지 · 검수 · 꼬리 · 지정 명단 · 꼬리 맞춤). 옛: `dmPublishBlocker` 만 불러 꼬리가 빈 DM 이 그대로 나갔다. 이미 발행된 DM 의 재발송 = 지금 그대로 | `dm-publish-core.ts:dmPublishBlockOf` · `dm.ts` send-to-target |
| D9 회사 정보를 넣은 뒤에도 「받아 보기」 · HTML 저장 · 편집 미리보기에 옛 꼬리(설계 리뷰 1R) | 템플릿 메일 = 보낼 때와 같은 맞춤(`syncTemplateFrame`)으로 HTML 과 평문을 같은 섹션에서 다시 만듦(`templateEmailNow` 하나 · 테스트 발송 · HTML 저장) · 편집 미리보기도 같은 맞춤(범위 = 저장된 캠페인이면 그 작성자 · 새로 쓰는 중이면 요청 계정) · DM = 발행할 때 맞춰 저장(지금 그대로) · 템플릿이 아니면 지금 그대로 | `dm-template-build.ts:templateEmailNow` |
| D10 편집기에서 한 번이라도 저장한 DM 은 발행본에 옛 꼬리(구현 리뷰 1R) | 첫 발행의 꼬리 맞춤이 고객 화면이 읽는 자리(`pages`)와 `sections` 사본을 함께 쓴다(옛: `sections` 만) · 읽은 판 그대로일 때만 쓰고 그사이 다른 창이 저장했으면 덮지 않고 멈춤(다시 누르면 새 본문이 모든 검사를 처음부터 받음 · 구현 3R) | `templateReleaseBlock` |
| D11 열려 있는 화면이 바뀐 회사 정보를 모름(구현 리뷰 1R) | DM 편집 = 보내기 창 · 자세히 설정 창이 닫히거나 발행을 누른 뒤 서버 값을 다시 읽음(내용 = 서버가 바꾼 때만 · 보던 쪽 그대로 · 안 읽으면 다음 저장이 409 / 발행 여부 = 모든 DM · 늘 · 안 읽으면 첫 발송 뒤 나간 DM 에 자동 저장이 걸림 = 원래 있던 결함도 닫음) · 메일 미리보기 = 저장 알림(`useBrandInfoTick`)으로 다시 그림 | `dmBuilderStore.syncAfterRelease` · `brand-info-gate.ts` |
| D12 지운 종목이 옛 칸 값으로 되살아남(설계 리뷰 6R) | 새 종목 칸에 쓰는 두 문장이 같은 문장에서 옛 칸(`business_item`)을 비움 | `updateBrandBasicInfo` · `admin.ts` 회사 수정 |

같은 접수가 다시 올 길 = 0 의 근거: 계약 시험 T1 이 `FRAME_FIELDS` 를 소스에서 읽어 칸마다 넣는 화면을 요구 → 꼭 칸을 더하고 화면을 빠뜨리면 빨간불.

## 4. 영향표

| 바뀌는 것 | 의존하는 곳 | 영향 |
|---|---|---|
| `brandFrameOf` 주소 | 만들기 · 잠금 · 맞춤 · 템플릿 창 · Team 다리 | 사업장 주소가 있는 회사 = 같음 · 빈 회사(실측 1) = 매장 주소가 들어감 |
| 기본정보 탭 저장 몸 | `PUT /brand-basic-info/v2` | 이미 받는 칸 · 서버 변화 0 |
| 막힘 답 새 칸 | 보내기 창 · DM 만들기 · 메일 · Team | 더하기만(옛 화면은 글만 봄) |
| 종목 칸 | 세금계산서 · 거래내역서 · 기본정보 탭 · 행사 기획 DM · 메일 소재(「종목 ○○」 한 줄) | 빈칸 → 넣어 둔 값 |
| 업태 칸 | 위와 같음 | 업종 코드 29곳 = 빈칸(정산 등록 사업자 회사는 그 값을 읽어 변화 0) |
| 업종 칸이 채워짐(최대 29곳) | 문안 재료 · 업종 공식 · 템플릿 추천 차례 · 이미지 스튜디오 갈래 · 인앱 예시 차례 · 업종 평균(`performance-benchmark` 모집단) | 기본정보 탭에서 업종을 고른 것과 같은 동작 · 업종 칸에 값이 있던 회사 = 그대로 |
| AI 「업종」 줄 | `ai.ts` 6 · `cdp.ts` · `ai-orchestrator` · `services/ai` · `citations` · `continuous-operator` · `crm-agency-proposal` · `full-analysis-runner` · `hub-company-context` · `inapp-ai-generator` · `journey-ai-generator` · `journey-builder` · `journey-step-diagnosis` · `planner-copy` · `variant-generator` · `performance-explainer` · `performance-quick-action` · `cdp-fusion-explainer` | 업종 칸이 있으면 그 이름(예 「뷰티/화장품」) · 없으면 지금과 같은 글 |

## 5. 계약 시험 · 직원 지시문

- T1 꼬리 칸 전부 = 넣는 화면이 있음(기계 추출 · 변이 = 탭에서 대표자를 빼면 빨간불).
- T2 주소 = 사업장 → 매장 차례 · 계정 정산 사업자면 매장 주소를 쓰지 않음.
- T3 `TEMPLATE_FRAME_MISSING` 을 보이는 화면 전부가 공용 부품을 씀 · `/manage` 안내 0.
- T4 회사 사업자 칸 = 쓰는 칸과 읽는 칸이 같음(슈퍼관리자 UPDATE 와 `pickTaxbillParty` SELECT 를 소스에서 대조).
- T7 보내기 첫 발행 = `dmPublishBlockOf`(소스 대조) + 실 PG: 꼬리 빈 템플릿 DM 의 보내기 = 막힘 · 채운 뒤 = 발행본 꼬리에 대표자.
- T8 템플릿 메일 받아 보기 · HTML 저장 = 지금 회사 정보(HTML · 평문 둘 다).
- T5 `business_type` 을 읽는 SQL = 사업자 서류 · 브랜드 CT 파일만(AI 재료 SQL 에 0) · 회사 설정 저장 = `business_type` 거절 · `industry_code` 저장.
- T6 `industry_text` = 업종 이름 → 업태 글 → 없음 차례.
- 실 PG: 빈 사업장 주소 + 매장 주소 → 잠금 풀림 / 대표자 빔 → 잠금 유지.

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 관리자 계정으로 AI 메모리 → 「브랜드 학습 수정」 → 「기본정보」를 연다 | 「대표자」 「사업장 주소」 「통신판매업 신고번호」 「고객센터 운영 시간」 「카카오톡 채널」 칸이 보인다 |
| 2 | 대표자를 비워 둔 채, 사용자 계정으로 템플릿 DM 의 보내기 창에서 「링크만 받기」를 누른다 | 「회사 정보 넣기」 창이 저절로 뜬다 · 대표자는 회사 관리자 계정에서 넣을 수 있다고 적혀 있고 그 칸은 잠겨 있다 |
| 3 | 관리자 계정으로 같은 DM 의 「링크만 받기」를 누르고, 뜬 창에서 대표자를 넣고 저장한다 | 창이 닫히고 보내기 창이 그대로 있다 |
| 4 | 다시 「링크만 받기」를 누르고 받은 링크를 연다 | 맨 아래에 대표자와 주소가 있다 |
| 5 | 보내기 창을 닫고 문구를 한 군데 고쳐 저장한다 | 「저장했어요」가 보인다 |
| 6 | 템플릿으로 만든 메일의 보내기 창에서 「받아 보기」로 받아 본다 | 메일 맨 아래에 같은 대표자와 주소가 있다 |
| 7 | 슈퍼관리자 회사 상세에서 인비토의 「업태 · 종목」을 본다 | 업태 = 비어 있거나 등록증 업태(영문 글자 없음) · 종목 = 그대로 |

## 6. 실측 결과(12-24 08:11 · Harold 실행)

- 종목: 슈퍼관리자 칸에만 110 · 두 칸이 다른 회사 0 · 문서가 읽는 칸에만 3.
- 110곳 요금제 = 미가입 106 · STARTER 2 · ENTERPRISE 1 · STAFF 1. 그중 정산에 사업자를 따로 등록한 곳 53(문서가 그 값을 읽어 변화 0) · 나머지 57 중 최근 90일 세금계산서가 나간 곳 1.
- 업태 칸에 업종 코드가 든 회사 29(D7).
- 유료 4곳은 행사 기획 DM · 메일 소재에 「종목 ○○」 한 줄이 더해진다(`planner-execution.ts:366`).

## 7. 결정(Harold 1224)

- 미가입 포함 앞으로 나가는 문서의 빈 종목 채움 · 업종 분리까지 이번에 함께.

## 8. 원장 DML · 되돌리기

**화면 · 서류 · AI 재료는 이관이 언제 되는지에 기대지 않는다**(1R ~ 5R 지적의 뿌리 = 옮기는 때와 읽는 때가 맞물림): 슈퍼관리자 종목 = `business_category`, 비었으면 `business_item`(이관이 비우는 옛 칸) · 업종 글 = 업종 칸, 비었으면 업태 글. 창은 바꾼 칸만 보낸다. 그래서 이관 전 · 이관 실패 · 이관 뒤 어느 때도 보이던 값이 사라지지 않는다.

재시작 자리 = **멈춤 → 이관 → 시작**(옮기는 동안 쓰는 사람 0). 이관은 한 트랜잭션 · `lock_timeout 3s` · 멈추기 전에 같은 이관을 `ROLLBACK` 으로 먼저 돌려 통과할 때만 멈춘다. 멈춘 뒤 실패하면 아무것도 안 바뀐 채 시작하고 이관만 다시 한다. 연결이 끊겨도 시작까지 가게 `trap '' HUP`.

1. 백업 표 `companies_biz_bak_1224`(id · 네 칸).
2. 종목: `business_category` 빈칸이고 `business_item` 있음 → 옮김(기대 110) · 옛 칸 `business_item` 은 비운다(값 = 백업 표 · 두 진실 0).
3. 업종: `business_type` 이 여섯 코드 → `industry_code` 빈칸이면 대응 코드 · `business_type` = NULL(기대 29).
4. 끝 조회: 옮길 종목 0 · 업태에 남은 코드 0.

되돌리기 = 회사마다 **지금 값이 옮긴 직후 값과 같은 칸만** 백업 값으로(그 뒤 사람이 고친 값은 건드리지 않음). 칸 길이 = 실행 전 `information_schema`.

되돌리기 SQL(로컬 시험 DB 에서 확인 · `psql -1 -f -`):

```sql
SET LOCAL lock_timeout = '3s';
UPDATE companies c SET business_category = b.business_category FROM companies_biz_bak_1224 b
 WHERE b.id = c.id AND NULLIF(btrim(b.business_item), '') IS NOT NULL AND NULLIF(btrim(b.business_category), '') IS NULL AND c.business_category = btrim(b.business_item);
UPDATE companies c SET industry_code = b.industry_code FROM companies_biz_bak_1224 b
 WHERE b.id = c.id AND NULLIF(btrim(b.industry_code), '') IS NULL AND c.industry_code = CASE b.business_type
   WHEN 'cosmetics' THEN 'beauty' WHEN 'food' THEN 'food' WHEN 'fashion' THEN 'fashion' WHEN 'education' THEN 'edu' WHEN 'healthcare' THEN 'health' WHEN 'other' THEN 'etc' END;
UPDATE companies c SET business_type = b.business_type FROM companies_biz_bak_1224 b
 WHERE b.id = c.id AND b.business_type IN ('cosmetics', 'food', 'fashion', 'education', 'healthcare', 'other') AND c.business_type IS NULL;
UPDATE companies c SET business_item = b.business_item FROM companies_biz_bak_1224 b WHERE b.id = c.id AND b.business_item IS NOT NULL AND c.business_item IS NULL;
```
