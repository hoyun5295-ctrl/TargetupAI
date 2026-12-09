# 에이전트 MsgType F(이미지 없는 친구톡 코드) = 브랜드메시지(친구) 편입 설계서

> 접수 = 2026-12-03 서수란 팀장 · 여미지 2026년 11월 정산 생성이 막힘
> 「이 상태로는 발행이 막힙니다 · 청구 단가가 정의되지 않은 유형: F · 에이전트 발송ID 단가 미설정: B0227 F」
> Harold 「브랜드메세지인데 친구톡을 활용해서 쓰고있던거야」(메모리 1102 기록 = 여미지 .54 · .58 친구톡을 활용한 브랜드메시지) · 「이번달은 그냥 수동정산」 · 「설계안쓰고 코덱스리뷰닫힐때까지 · 구현까지 · 그것도 코덱스리뷰 닫힐때까지」
> 뿌리 = R118(새 줄 · `docs/ROOT-LEDGER.md`) · 순서 = `status/DEFECT-PLAYBOOK.md` · 원칙 = `status/DEBUG-PRINCIPLES.md`

## §0 서버 대조 · 실측

| 항목 | 값 | 근거 |
|---|---|---|
| 서버 배포본 | `deployed_head` fe6308e3 · 이 설계가 고칠 파일(`billing-types.ts` · `pay-stats.ts` · `send-usage-aggregation.ts` · `routes/billing.ts`)은 fe6308e3..HEAD 변경 0 · 미커밋 0 | `git log --oneline fe6308e3..HEAD -- <파일>` · `git status` |
| F 실적(전 기간 · 정의된 코드 밖) | B0227 여미지 F 2024-03-22 ~ 2026-11-27 성공 4,281 · B0228 F ~ 2026-05-27 성공 37 · D0023 F ~ 2026-03-31 성공 16,463 · D0032 F 2025-11 성공 2 · D0119 · D0121 · D0122 · D0123 · D0124 F 성공 0 · D0106 `#` · `V` 2024-09 성공 0 · D0121 `0` 2026-02 성공 0 | Harold 실행 pay-ingest-db `RSRM_SalesStts` MsgType NOT IN (S L M K KS KL G GN X) 집계(12-03) |
| 발행 막힘 기준 | 단가 없는 유형 = **성공 > 0 인 행만** 막는다(`send-usage-aggregation.ts:1615` `findUnbillableBillingRows(items.filter(success > 0))`) · 발송ID 단가 미설정도 성공 > 0 만(같은 파일 단가 갈래) | 소스 |

→ 11월에 F 로 막히는 회사 = 여미지(B0227) 하나. 성공 0 인 F · 잡코드 행은 지금도 발행을 막지 않는다.

**F 를 발송ID 가리지 않고 G 와 같은 유형으로 읽는 근거** — ① 유형 표 규칙 = 원본 코드 하나 → 청구 유형 하나 · 날짜 축 · 발송ID 축 없음(`billing-types.ts` `BILLING_TYPES` → `send-usage-aggregation.ts` `AGENT_MSG_TYPE_TO_USAGE_KEY`). 같은 친구톡 계열 G(이미지 있는 친구톡 코드)는 2026-07-29 부터 달 · 발송ID 를 가리지 않고 BRAND 로 매겨진다. F(이미지 없는 친구톡 코드)를 같은 유형에 두는 것은 그 규칙을 그대로 따른다. 발송ID 마다 다른 값이 필요하면 유형이 아니라 그 발송ID 의 단가 칸(`company_agent_ids.cost_per_brand`)이 정한다. ② 여미지 = 「브랜드메세지인데 친구톡을 활용해서」(Harold 1203 · 1102) · 중계가 친구톡 코드를 받아 브랜드메시지로 바꿔 보낸다(서수란 0815 · `docs/bito-gateway/FEATURE-GW-BRAND-MESSAGE.md` 229줄). ③ **바뀌는 범위(위 표 실측)** = 성공 F 가운데 에이전트 발송을 청구 집계에 넣기 시작한 2026-07-26 정산 재구성(`routes/billing.ts` 16 ~ 18줄 주석) 뒤 날짜에 있는 것은 B0227 하나다. 다른 발송ID 의 성공 F(D0023 마지막 2026-03-31 · B0228 마지막 2026-05-27 · D0032 2025-11)는 그 전 날짜에만 있다. 그 달을 정산 생성하면 그 F 성공 행은 같은 달 G 성공 행과 같은 규칙(브랜드(친구) · 그 발송ID 의 cost_per_brand)으로 매겨진다(§2 N4).

## §0-1 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0

| 바뀌는 곳 | 그 회사가 닿는가 | 근거 |
|---|---|---|
| `canonicalAgentMsgType`(새 CT) | 닿지 않음 | 부르는 자리 = 발송통계 원장(`RSRM_SalesStts`) 행을 읽는 다섯 곳 + `agentUsageKey` 뿐 · 웹 발송(SMSQ)은 `billingMsgTypeSql` 이 따로 분류한다 |
| `agentUsageKey` | 닿지 않음 | 호출 = 에이전트 청구 행 말기(`rollupAgentRowsForBilling`) · 발송ID 단가 공백 목록(`routes/billing.ts:2298`) — 둘 다 발송ID(`company_agent_ids`)가 있는 회사만 |
| 결과 | F · G 외 모든 코드(S L M K KS KL GN X 잡코드 빈 값)는 바뀌기 전과 같은 글자 | 별칭 표에 F 하나만 |

## §1 흐름 표(에이전트 발송 → 정산 · 통계)

뽑은 패턴 = `grep -rn "\.MsgType\b" packages/backend/src`(테스트 밖 5곳 · 전부 `pay-stats.ts`) · `grep -rn "agentUsageKey\|AGENT_MSG_TYPE_TO_USAGE_KEY\|agentTypeLabel\|AGENT_MSG_TYPE_LABEL\|\.agentCode" packages/backend/src packages/frontend/src`(테스트 밖) · 화면 쪽 유형 코드 표 grep(`'KS'` · `msg_type === 'G'`) 0.

| # | 이음매 | 쓰는 쪽 | 읽는 쪽 | 값 범위 판정(MsgType) | 그리는 화면 |
|---|---|---|---|---|---|
| 1 | 원천 적재 | 중계 54 · 57 · 58(QTmsg · 외부) · 비토 게이트웨이 65(`paystats payMsgType`) → pay-ingest-db `sales.RSRM_SalesStts.MsgType` | 아래 2 | S L M K KS KL G GN = 정의 · **F = 중계가 이미지 없는 친구톡을 브랜드로 바꿔 보낸 건(여미지)** · X = 팩스(이름만) · `#` `V` `0` 빈 값 = 잡코드 | — |
| 2-a | 발송ID × 유형 실적 | — | `pay-stats.ts:314` `queryAgentUsedTypes` | 원본 글자 그대로 키 · F 는 G 와 따로 | 발송ID 단가 공백 목록(`routes/billing.ts:2298` → 「정산 관리」 단가 공백) |
| 2-b | 부달 재전송(중계 계정) 행 | — | `pay-stats.ts:372` | 원본 그대로 | 아래 3 · 4 · 5 가 이어 받음 |
| 2-c | 회사 엔진 발송 통계 | — | `pay-stats.ts:564` `queryPayAgentStats` ← `routes/manage-stats.ts:114` · `queryPayAgentByType`(`pay-stats.ts:651`) ← `routes/results.ts:195` | 원본 그대로 · 유형 줄 키 = 원본 | 고객사 관리 메뉴 발송 통계(`manage/StatsTab.tsx` `type_label`) · 발송 결과 에이전트 유형 표(`ResultsModal.tsx` `type_label`) |
| 2-d | 전 회사 발송 통계 | — | `pay-stats.ts:747` `queryPayAgentStatsAllCompanies` ← `routes/admin.ts:3333` | 원본 그대로 | 슈퍼관리자 「발송 통계」 → 「에이전트 발송」 유형 칸(`SendStatsTab.tsx:192` `type_label || msg_type`) |
| 2-e | 대상ID 분해 | — | `pay-stats.ts:858` `groupStoreRows`(`queryPayAgentStoreBreakdown`) ← 정산 집계 `send-usage-aggregation.ts:1984` · 슈퍼 CSV `routes/admin.ts:6610` · 고객사 CSV `routes/manage-stats.ts:438` | 원본 그대로 | 대상ID 엑셀 두 종 · 아래 3 의 입력 |
| 3 | 청구 유형 판정 | — | `send-usage-aggregation.ts:1007` `agentUsageKey` ← `rollupAgentRowsForBilling`(1080) · `routes/billing.ts:2298` | 표(`BILLING_TYPES.agentCode`)에 없는 코드 = 원본 글자를 유형키로(F → 'F') | — |
| 4 | 이름 · 순서 | — | `pay-stats.ts:131` `agentTypeLabel` · `:136` `TYPE_ORDER` | 표에 없는 코드 = 원본 글자가 이름(F → 「F」) | 2-c · 2-d 유형 칸 |
| 5 | 단가 | — | `send-usage-aggregation.ts:1542` `priceBillingRows`(유형키 → `AGENT_PRICE_COLUMN`) | 'F' = 단가 칸 없음 → 단가 미정 · 성공 > 0 이면 막힘 목록 | — |
| 6 | 발행 막힘 | — | 미리보기 `routes/billing.ts:3047` · `:3049` · 발행 `billing-issue.ts:579` · `:1281` | 'F' 성공 > 0 = 「청구 단가가 정의되지 않은 유형: F」 + 「에이전트 발송ID 단가 미설정: B0227 F」 | 「정산 관리」 → 「정산 생성」 확인 창 「이 상태로는 발행이 막힙니다」(`AdminDashboard.tsx:4445`) |
| 7 | 발행 저장 · 표시 | `billing-issue.ts` → `billing_items.message_type` = 유형키 | 정산서 PDF · 정산 상세(`type_label` = `BILLING_TYPES.label`) | 'BRAND' = 「브랜드메시지(친구)」 | 정산서 · 「정산 관리」 상세 |

## §2 결함 장부

| # | 칸 | 판정 | 고객이 겪는 일 |
|---|---|---|---|
| D1 | 2-a ~ 2-e · 3 · 4 | **결함** · 원천 코드의 같은 뜻 다른 글자(F = G 와 같은 브랜드메시지)를 접는 자리가 없고, 원본 코드를 읽는 다섯 곳이 각자 `String(r.MsgType || '').trim().toUpperCase()` 로 글자만 다듬는다 | 여미지 11월 정산 발행이 막힘(성공 F 행) · 고객사 · 슈퍼관리자 「발송 통계」 유형 칸에 「F」라는 모르는 이름의 줄이 「브랜드메시지(친구)」와 따로 선다 |
| N1 | 5 · 6 | 정상 · 관문은 맞게 막았다(모르는 유형을 0원으로 흘리지 않음 · 성공 0 은 막지 않음 `:1615`) | — |
| N2 | 1 X(팩스) | 이번 접수와 다른 축 · 청구 유형이 아니라 이름만 있다(`pay-stats.ts:129`) · 성공 > 0 인 후불 발송ID가 생기면 같은 자리에서 막힌다 · 팩스 단가는 상품 결정이라 코드로 정하지 않는다 · 실적은 미검증 → 보고에 확인 명령 | — |
| N3 | 1 잡코드(`#` `V` `0`) | 정상 · 성공 0 이라 발행을 막지 않고, 통계에는 원본 글자로 보인다(모르는 값을 숨기지 않는다 · 총계 보존) | — |
| N4 | 과거 F · G | 정상 · 친구톡이 브랜드로 바뀌기 전 달의 F · G 도 통계에 「브랜드메시지(친구)」로 보인다 = 2026-07-29 G 등재 때 정한 G 처리와 같다 · 청구 = §0 ③ · 그 달을 생성하면 같은 달 G 와 같은 규칙 | — |

## §3 처방(D1 하나)

**소유 = `packages/backend/src/utils/billing-types.ts:canonicalAgentMsgType`(새 CT · 유형 축 CT 안)**

1. `BillingTypeDef` 에 `agentAliasCodes?: readonly string[]` — 같은 유형으로 읽는 게이트웨이 원본 코드. `BRAND` 줄에 `agentAliasCodes: ['F']`.
2. `canonicalAgentMsgType(raw)` = `String(raw || '').trim().toUpperCase()` 뒤 별칭이면 그 유형의 `agentCode` 로 바꿔 돌려준다(F → G). 빈 값 = ''. 별칭 표는 `BILLING_TYPES` 에서 펼친다(두 벌 0).
3. `pay-stats.ts` 원본 코드를 읽는 다섯 곳(314 · 372 · 564 · 747 · 858)을 이 함수 하나로 바꾼다 → 그 뒤의 모든 키 · 이름 · 순서 · 청구 판정이 G 하나만 본다(같은 키의 맵에서 F · G 가 합쳐진다).
4. `agentUsageKey` 도 이 함수를 지난다(원본 코드를 넘기는 호출부가 생겨도 같은 판정).
5. 단가 = 그 발송ID 의 `cost_per_brand`(G 와 같음 · 새 칸 0 · DDL 0). 친구 · 비친구 = 친구톡 길은 친구에게만 가므로 G 와 같이 친구.

옛 0904 「별칭 흡수」 폐기(KS · KL)와의 관계: 그때는 흡수가 **고객에게 뜻이 다른 것**(알림톡 실패 대체)을 지웠다. F 와 G 는 고객에게 같은 상품(브랜드메시지 친구)이고 갈리는 것은 중계 입구 코드(이미지 유무)뿐이라 접는 것이 맞다.

**같은 접수가 다시 올 길 = 0** — 원본 코드를 읽는 자리가 모두 이 CT 를 지나는지 계약 시험이 소스에서 뽑아 지킨다(새 자리가 인라인으로 읽으면 빨간불).

## §4 영향표(바뀌는 함수의 소비처 전수)

| 소비처 | 바뀌기 전 | 뒤 | 의존하는 동작 |
|---|---|---|---|
| `queryAgentUsedTypes`(2-a) → 단가 공백 목록 | B0227 실적 {F, G, …} → 유형키 {F, BRAND} | {BRAND} | 목록이 F 를 따로 올리지 않는다 · 브랜드 단가가 비면 BRAND 로 올라옴(같은 칸) |
| 부달 재전송 행(2-b) → 2-c · 2-d · 2-e 소비 | 원본 F 줄 | G 줄에 합산 | 없음 |
| `queryPayAgentStats`(2-c) · `queryPayAgentStatsAllCompanies`(2-d) | 유형 요약(`byType`) F · G 두 줄 · 기간 × 발송ID 상세 · 전사 행도 F · G 따로 | 유형 요약 = G 한 줄 「브랜드메시지(친구)」 · 상세 · 전사 행 = 기본분 G 한 줄 + 부달 재전송분 G 한 줄(키 끝 `relay` 표식 · 지금과 같은 나눔) · F 는 각자 자기 쪽 G 에 더해진다 | 화면 합계는 그대로(같은 행 합산 · `pay-stats.ts` 573 ~ 601 · 755 ~ 784) |
| `groupStoreRows`(2-e) → 대상ID 엑셀 · 청구 행 | F · G 다른 키 | 같은 키에 합산 | 엑셀 「유형」 열에 F 가 사라지고 G 로 |
| `rollupAgentRowsForBilling` → `priceBillingRows` → 막힘 · 발행 | 'F' 유형키 · 단가 미정 | 'BRAND' · `cost_per_brand` | 여미지 11월 막힘 해소 |
| 수동 정산완료 기간 | — | 그대로 | 여미지 11월을 수동 정산완료로 표시하면 같은 기간 발행은 기간 충돌로 막힌다(`describeBillingPeriodConflict`) = 이중 청구 길 없음 |

## §5 시험(계약 · 단위) — `src/utils/__tests__/agent-msgtype-alias-1203.test.ts`

- T1 계약(소스에서 뽑음): `packages/backend/src` 테스트 밖 `.ts` 에서 `.MsgType` 를 읽는 줄(주석 밖)은 전부 `canonicalAgentMsgType(` 를 같은 줄에 갖는다 · 뽑힌 줄 ≥ 5(빈 통과 금지).
- T2 별칭 표: `BILLING_TYPES` 의 별칭은 어떤 `agentCode` 와도 같지 않고 서로 겹치지 않는다 · F → G.
- T3 `canonicalAgentMsgType`: ' f ' → 'G' · 'G' → 'G' · 'GN' → 'GN' · 'X' → 'X' · '#' → '#' · '' · null → ''.
- T4 `agentUsageKey('F')` = 'BRAND' · `agentTypeLabel(canonicalAgentMsgType('F'))` = 「브랜드메시지(친구)」.
- T5 `groupStoreRows`: 같은 날 · 같은 발송ID · 같은 대상ID 의 F 성공 10 · G 성공 5 → 한 줄 msg_type G · 성공 15.
- T6 청구: 그 행을 `rollupAgentRowsForBilling` → `priceBillingRows`(발송ID 단가 cost_per_brand 20 · 부가세 별도 기준) → BRAND 한 줄 15건 × 20원 = 300원(손 계산) · 단가 없는 유형 0 · 발송ID 단가 미설정 0.
- 변이: ① `agentAliasCodes: ['F']` 를 빼면 T2 ~ T6 빨간불 ② `pay-stats.ts` 한 곳을 옛 인라인으로 되돌리면 T1 빨간불.

## §6 직원 지시문(배포 뒤 · 서수란 팀장)

배포 전 실측 — ⓐ(Harold · 서버 명령) B0227 발송ID 의 `company_agent_ids.cost_per_brand` 값 · 그 회사의 단가 입력 기준(부가세 포함 / 별도): 출력 단가가 여미지와 정한 브랜드(친구) 단가와 같아야 배포한다(다르면 배포 전 Harold 결정) ⓑ 11월 F 성공 수 = 배포 전 지시문 0-a 의 통계 화면 값(청구와 같은 집계 · 부달 재전송 귀속분 포함 · `pay-stats.ts` 대상ID 행). 기대 증가분 = ⓑ × 공급가 단가(부가세 포함 입력이면 ÷ 1.1). 확인 창은 유형별 줄 없이 공급가액 · 부가세 · 합계만 보인다(`AdminDashboard.tsx` 4429 ~ 4441) → 배포 전 · 뒤 공급가액 차이로 대조한다.

| 순 | 하세요 | 보이면 맞음 | 맞음 / 다름 |
|---|---|---|---|
| 0-a | (배포 전 · **받지 못함** · 2026-12-04 배포 뒤 아래 R-1 로 대신) | | |
| 0-b | (배포 전 · **받지 못함** · 배포 뒤에는 F 가 이미 브랜드로 매겨져 옛 공급가액을 화면에서 다시 볼 수 없음 → 4 를 수량 대조로 바꿈) | | |
| 1 | 슈퍼관리자 메뉴 줄 「요금/정산」 → 「정산 관리」 → 고객사 = 여미지 · 시작일 2026-11-01 · 종료일 2026-11-30 · 「고객사 전체」를 고르고 「정산 생성」을 누른다 | 정산월 칸에 2026년 11월이 보이고 「정산 생성」 확인 창이 열린다 | |
| 2 | 확인 창의 막힘 사유를 읽는다(발행은 하지 않는다 · 「취소」) | 「청구 단가가 정의되지 않은 유형: F」 줄과 「에이전트 발송ID 단가 미설정: B0227 F」 줄이 없다(수동 정산을 이미 표시했다면 기간 관련 사유 한 줄은 남아도 맞음) | |
| 3 | 슈퍼관리자 메뉴 줄 「발송 관리」 → 「발송 통계」 → 「에이전트 발송」 → 「월별」 → 고객사 = 여미지 · 기간 2026-11-01 ~ 2026-11-30 → 「조회」 | 유형 칸에 「F」 줄이 없고 발송ID B0227 의 「브랜드메시지(친구)」 줄이 있다 · 그 줄들(부달 재전송 귀속분 포함)의 「성공」 합 = ( 적기 ) | |
| 4 | (Harold · 배포 뒤 대조) 3 에서 적은 성공 합을 아래 R-1 의 F 성공 + G 성공 합과 비교한다 | 같다(F 가 브랜드(친구)로 함께 셈 · 단가 = ⓐ B0227 cost_per_brand 16.5 · 부가세 별도 · 2026-12-04 Harold 「맞을거야」) | |

**R-1(배포 뒤 · Harold 서버 셸 · 0-a 대신)** — 원장 `RSRM_SalesStts` 11월 B0227 F · G 성공(직접 + 중계 계정 행 중 StoreId 가 B0227 인 부달 재전송분 · CustId 칸으로 어느 쪽인지 보임):
```
read -rsp 'pay-ingest-db root 비밀번호(입력이 화면에 안 보임): ' p; echo; clear; echo "SELECT CustId, UPPER(TRIM(MsgType)) AS t, SUM(OkCnt) AS ok FROM RSRM_SalesStts WHERE DestDt BETWEEN '20261101' AND '20261130' AND UPPER(TRIM(MsgType)) IN ('F', 'G') AND (CustId = 'B0227' OR UPPER(StoreId) REGEXP '^B0227(_|$)') GROUP BY CustId, UPPER(TRIM(MsgType)) ORDER BY 1, 2;" | MYSQL_PWD="$p" docker exec -i -e MYSQL_PWD pay-ingest-db mariadb -uroot -t sales; unset p
```
기대 = CustId B0227 줄 F · G 와(있으면) 중계 계정 줄 F · G. 3 의 성공 합 = 표의 ok 합(중계 계정 줄은 그 계정이 `PAY_RELAY_CUST_IDS` 일 때만 귀속 · 그 밖 CustId 줄이 나오면 합에서 빼고 따로 보고).

**R-1 실측(2026-12-04 07:5x · Harold)** = B0227 F 2,211 · G 224,809 · 중계 계정 줄 0 → 시트 3 · 4 의 기대 = B0227 「브랜드메시지(친구)」 성공 합 **227,020**.

## §7 배포 · 하지 않는 것

- 배포 = 백엔드 `npm run build:safe` → 적재 0 확인 뒤 재시작 · DDL 0 · ENV 0 · 프론트 0 · 새 SQL 0.
- 하지 않음: 팩스(X) 청구 유형 신설(상품 결정) · 잡코드 처리 변경(N3) · 성공 0 행 막힘 기준 변경(지금도 막지 않음).
- 발견(이 설계에서 고치지 않음 · 근거): `findUnbillableUsageKeys`(`send-usage-aggregation.ts:780`)는 성공 0 도 세지만 웹 일자 집계 로그(`logUnbillableUsageKeys`)용이라 발행을 막지 않는다.
