# C184 거래내역서 원단위 절사(항목줄 10원 단위) — 설계서

> 접수 = 2026-12-11 서수란(제주한라병원 협조 요청) · 결정 = Harold 「추천안으로 진행」(A안 + 회사 설정)
> 상설 원칙 = [FEATURE-BILLING](FEATURE-BILLING.md) §2-2(절사는 항목줄에서 1회) — 구현 뒤 그 절에 이 설계서 링크 한 줄

## §0 접수

- 한라병원 재무부서는 거래내역서 **항목마다 부가세를 따로 계산(원 미만 버림)해 더한다.** 우리 문서는 공급가액 전체에 부가세를 한 번 계산한다.
  → 11월 합계가 한라 722,887 · 우리 722,888 로 1원 어긋나 정산 대조가 안 맞는다.
- 한라 요청 = 「거래내역서 발행 시 10원 미만(원단위) 절사」. 서수란 제안 = 전체 업체가 아니라 그 업체만.

## §1 재현 (서버 실측 · 1211 13:26 · 발행 코어와 같은 `buildInvoiceLines`)

| 발행분 | 항목줄 금액 | 우리 인쇄 (공급 / 부가세 / 합계) | 줄마다 부가세 버림 합 | 차이 |
|---|---|---|---|---|
| 11월 `e1660da3` (confirmed) | 867 · 224,094 · 432,210 | 657,171 / 65,717 / 722,888 | 86 + 22,409 + 43,221 = 65,716 → 722,887 | 1원 |
| 10월 `216981a9` (paid) | 1,011 · 233,558 · 443,070 | 677,639 / 67,763 / 745,402 | 101 + 23,355 + 44,307 = 67,763 | 0 |

뿌리 = **부가세의 원 미만 버림 횟수**가 두 계산에서 다르다(한 번 대 줄 수만큼). 줄 금액 끝자리에 따라 달마다 나기도 안 나기도 한다.

## §2 처방 = 항목줄을 10원 단위로 버린다 (회사 설정으로 켠 회사만)

**성질(증명)**: 한 문서(장)의 줄 금액 aᵢ 가 **많아야 하나를 빼고** 모두 10의 배수면,
Σ floor(aᵢ × 0.1) = floor((Σ aᵢ) × 0.1). (10의 배수 줄의 부가세는 정수 aᵢ/10 이라 버림이 없고, 남은 한 줄 b 에 대해 floor(정수 + b×0.1) = 정수 + floor(b×0.1).)
→ 「줄마다 부가세」와 「공급가액의 부가세」가 **모든 달에** 같다.

- 11월 적용 값 = 줄 860 · 224,090 · 432,210 → 공급 657,160 / 부가세 65,716 / 합계 722,876(한라 방식으로도 722,876).
- 버리는 자리 = **지금 원 미만을 버리는 그 자리(항목줄 1회 · §2-2)** 를 10원으로 넓힌다. 새 절사 지점을 만들지 않는다.
- 합계만 버리기는 해결이 아니다 — 두 계산이 10원 경계를 사이에 두면(722,890 대 722,889) 그대로 갈린다.
- 부가세를 줄마다 더하기는 세액이 공급가액 10%에서 벗어나 팝빌 · 국세청 검증 통과 여부 미검증이라 버린다.
- 방향 = 버림(고객 유리 · §2-2 와 같은 이유). 우리 손해 = 줄당 10원 미만.

### 2-1. 어디에 켜나 = 회사 정산 설정 한 칸 (발행 버튼 아님)

- 매달 일괄발급(`billing-bulk.ts` → 발행 코어)에는 발행 버튼 자리가 없다 → 버튼이면 빠뜨린 달에 다시 1원이 틀린다.
- `company_billing_settings.line_floor_unit` (1 · 10 · 기본 1). 고객사 상세 「정산」 탭에서 켠다. 켠 회사만 바뀌고 나머지는 지금과 같다.
- **발행 행이 단위를 기억한다**: `billings.line_floor_unit` (기본 1). PDF 재생성 · 메일 재발송 · 상세 화면 · 컨펌 메일은 **행에 적힌 단위**로 줄을 만든다(§2-13-A 「발행 환경은 행에 적는다」).
  → 설정을 나중에 바꿔도 이미 낸 문서 금액은 그대로다. 기존 발행 행 = 기본 1 = 지금 금액 그대로.

### 2-2. 단위를 적용하지 않는 줄 (증명의 「많아야 하나」)

- **AI 크레딧 줄**(`billings.ai_credit_supply` · 항목줄 밖 · 공통 장에만 1줄): 그대로 둔다. 장마다 많아야 한 줄이라 §2 성질이 그대로 선다. 크레딧 충전 원장과 금액이 갈리지 않는다.
- **최소과금 정액 발행**(`issueMinimumChargeBilling`): 그대로 둔다. 문서 전체가 정액 1줄이라 성질이 저절로 선다. 행의 단위 = 기본 1 → 다시 그려도 저장 금액과 같다. 정액은 관리자가 넣는 설정값이다.

## §3 소유(CT) — 한 곳에서 정하고 전부 그것을 부른다

| 결정 | 소유 = 파일:함수 | 비고 |
|---|---|---|
| 단위 값의 정규화 | `utils/money.ts:normalizeLineFloorUnit` | `Number(v) === 10` 이면 10(숫자 10 · `to_jsonb ->>` 가 돌려주는 문자열 `'10'` 모두), 그 밖(NULL · undefined · 1 · 이상값) = 1. DB CHECK 가 1 · 10 만 받는다. 설정 CT · 행 → 줄 · 미리보기 · 발행이 전부 이 함수로 읽는다 |
| 단위로 버리기 | `utils/money.ts:floorToUnit(value, unit)` | `floorWon` 뒤 단위 버림. unit 1 = `floorWon` 과 같은 값(시험 고정) |
| 항목줄 금액 | `utils/billing-invoice-lines.ts:buildInvoiceLines(items, unit = 1)` | 지금 `floorWon(line.amount)` 자리를 `floorToUnit(line.amount, unit)` 로 |
| 발행 행 → 줄 | `utils/billing-invoice-lines.ts:invoiceLinesOfBilling(bil, items)` (신설) | `buildInvoiceLines(items, normalizeLineFloorUnit(bil?.line_floor_unit))` — **발행 행으로 줄을 다시 만드는 소비처는 전부 이것만 부른다** |
| 발행 · 미리보기 합 | `utils/billing-invoice-lines.ts:sumFlooredInvoiceLines(items, unit = 1)` | 단위를 그대로 넘긴다 |
| 장별 금액(발행 = 미리보기) | `utils/billing-invoice-lines.ts:sheetAmountsOf(sheets, unit, aiCreditSupply)` (신설) | 장마다 공급가 = `sumFlooredInvoiceLines(sh.items, unit)` + 공통 장이면 AI 크레딧 · 부가세 = 장마다 `vatOfSupply` — 발행 코어가 장마다 저장하는 값과 미리보기 합이 **이 한 함수**에서 나온다. 장은 둘 다 `splitBillingSheets`(구현 1R #2 · 미리보기가 부가세를 따로 셈해 갈렸다) |
| 회사 설정 읽기 · 쓰기 | `utils/billing-settings.ts:getCompanyBillingSettings` · `upsertCompanyBillingSettings` | `lineFloorUnit` 추가 · 읽기 = `to_jsonb(s)->>` (ALTER 전 안전 · `require_taxbill_remark` 선례) · 쓰기 = 페이로드에 없으면 보존 · 1 · 10 외 = 400 |
| PDF 안내 문구 | `utils/billing-invoice-lines.ts:lineFloorNote(unit)` | 단위 10 = 「항목 금액은 10원 미만을 절사했습니다.」 · 1 = null |
| 부가세 | `utils/money.ts:vatOfSupply` | **바꾸지 않는다** |

## §4 흐름 표 (grep `buildInvoiceLines|sumFlooredInvoiceLines|vatOfSupply|ai_credit_supply|INSERT INTO billings` 전수)

| # | 자리 | 지금 | 바뀐 뒤 |
|---|---|---|---|
| F1 | 발행 코어 `billing-issue.ts:issueBilling` (단건 `POST /generate` · 일괄 `billing-bulk.ts:385` · `routes/billing.ts:2724` 공통) | 장마다 `sumFlooredInvoiceLines(sh.items)` → 장 공급가 · `vatOfSupply` | **회사 잠금(`lockCompanyForBilling`) 뒤 같은 client 로** `getCompanyBillingSettings(company_id, client).lineFloorUnit` 을 읽는다 → `sheetAmounts = sheetAmountsOf(sheets, unit, aiCreditSupply)` → 장 공급가 · 부가세 · INSERT `billings.line_floor_unit = unit`. 정확값 대조(`checkBillingAmountIdentity` · `checkSheetSumIdentity`)는 그대로 |
| F2 | 최소과금 정액 발행 `issueMinimumChargeBilling` | 정액 1줄 | **변경 없음**(§2-2) |
| F3 | 미리보기 `routes/billing.ts GET /preview` (발행 확인 모달) | 회사 전체를 한 묶음으로 `sumFlooredInvoiceLines(previewItems)` — 계정별 발행(장별 절사)과 줄당 1원 미만 갈림(§2-2 「의도」) | **발행과 같은 장 나누기**: `scope` 쿼리(`combined` 기본 · `by_user`)를 받아 `sheetAmountsOf(splitBillingSheets(previewItems, scope), unit, aiCreditSupply)` 의 공급가 합 · 부가세 합(장마다 버린 값). 합산(`combined`) = 장 하나 = 지금과 같은 값. 계정별 = 발행 공급가 합과 같은 값(단위 1 의 옛 1원 갈림도 함께 사라진다 · 발행 금액은 그대로라 미리보기만 발행에 맞춰진다). 응답에 `line_floor_unit`. 테스트 · 스팸 칩 금액(`test_sms_amount` 등)은 화면 소비처 0 → 변경 없음 |
| F4 | 상세 `GET /:id/items` | `buildInvoiceLines(items.rows)` + 헤더 대조 | `invoiceLinesOfBilling(billing.rows[0], items.rows)` (그 조회는 `b.*`) |
| F5 | PDF 다운로드 `GET /:id/pdf` 정합 검사 | `buildInvoiceLines(items)` | `invoiceLinesOfBilling(bil, items)` (`loadBillingStatementData` = `b.*`) |
| F6 | 메일 발송 `POST /:id/send-email` 정합 검사 | `buildInvoiceLines(emailItems.rows)` | `invoiceLinesOfBilling(pdfData.bil, emailItems.rows)` (`loadBillingStatementData` = `b.*`) |
| F7 | 일괄 컨펌 메일 `invoice-confirm.ts:394` 정합 검사 | `buildInvoiceLines(pdfData.items)` | `invoiceLinesOfBilling(pdfData.bil, pdfData.items)` |
| F8 | PDF 1페이지 항목표 `billing-pdf.ts:369` | `buildInvoiceLines(items)` | `invoiceLinesOfBilling(bil, items)` + 단위 10 이면 공급가 · 부가세 · 합계 표 아래 `lineFloorNote` 한 줄 |
| F9 | PDF 2페이지 합계 행 `billing-pdf.ts:569` | 일자 행 = 정확값(소수 포함) · 합계 = `floorWon(subtotal − AI 크레딧)` · 머리 「합계 (원 미만 절사)」 | 단위 1 = 그대로. **단위 10 = 합계 행 바로 위에 조정 행 「10원 미만 절사」 하나** · 금액 = 합계 − 일자 행 세로합(소수 둘째 자리 반올림 · 음수) → 일자 행 + 조정 행의 세로합 = 합계 = 1페이지 줄 합(§2-2 세로합 계약). 합계 행 머리 = 「합계」 |
| F10 | 수량 조정 `GET /:id/qty-adjustments` (`loadBillingPeriod`) | `FROM billings` · `buildInvoiceLines(itemRows.rows)` (수량 · 단가만 읽음) | `FROM billings b` 로 별칭을 달고 `(to_jsonb(b)->>'line_floor_unit') AS line_floor_unit` 을 더해 `invoiceLinesOfBilling(bil, itemRows.rows)` — 소비처 통일(값 변화 0) |
| F11 | 설정 저장 `PUT /company-billing-settings/:companyId` | 4칸 | `line_floor_unit` 받기 · 미전송 = 보존 · catch 의 기존 503 문구에 칸 이름 추가 |
| F12 | 고객사 상세 정산 탭 `CompanyBillingTab.tsx` · 상태 3곳(`CompanyDetailModal.tsx` 46 · 86 · 172, `AdminDashboard.tsx` 2654) | 비고 필수 체크 | 「원단위 절사」 체크 한 칸 + 설명 한 줄 · 저장 페이로드에 `line_floor_unit` |
| F13 | 발행 확인 모달 `AdminDashboard.tsx:1832 · 4433` | 미리보기 호출에 범위 없음 · 서버 amounts | 미리보기 호출에 발행과 같은 식의 `scope`(`billingScope === 'user' ? 'by_user' : 'combined'`)를 싣는다 · `line_floor_unit === 10` 이면 합계 아래 안내 한 줄 |
| F14 | 상세 모달 항목표 · 합계 | 서버 lines | 변경 없음(서버 lines 가 이미 단위 반영) |
| F15 | 세금계산서 `taxbill-popbill.ts` · 공개 컨펌 `invoice-public.ts` · 메일 본문 `renderBillingMailHtml` | `billings.subtotal · vat · total` | 변경 없음(행 값이 이미 단위 반영) |
| F16 | 옛 `/invoices`(billing_invoices) 생성 · PDF | 1원 버림 | **변경 없음** — 화면 진입점 0(`AdminDashboard.tsx` 4403 주석) |
| F17 | 080 · 최소과금 모달의 「VAT 포함」 표시 | `round(n × 1.1)` | 변경 없음 — 단가 안내이지 청구 금액이 아니다 |
| F18 | 발행 라우트 catch `routes/billing.ts:170` | column 없음 = 503 | 문구에 `billings.line_floor_unit · company_billing_settings.line_floor_unit` 추가 |
| F19 | 발행 응답 `channel_amounts` · `plan.segments` (`billing-issue.ts:1036`) | 채널별 정확값 안내 | 변경 없음 — 화면 소비처 0(grep) · 청구 금액은 행 `subtotal` |

## §5 바뀌지 않는 것 (단위 1 = 지금 그대로)

- `floorToUnit(v, 1) === floorWon(v)` 를 시험으로 고정(소수 · 음수 · 부동소수 오차 표본).
- `buildInvoiceLines(items)` · `sumFlooredInvoiceLines(items)` 기본 단위 = 1 → 설정 없는 회사 · 기존 발행 행의 금액 · 줄은 같은 값.
- 기존 시험 전부 그대로 통과.

## §6 DB (C184-DDL-1 · 코드 배포 앞)

```sql
SET lock_timeout = '3s';
ALTER TABLE company_billing_settings ADD COLUMN IF NOT EXISTS line_floor_unit smallint NOT NULL DEFAULT 1 CHECK (line_floor_unit IN (1, 10));
ALTER TABLE billings ADD COLUMN IF NOT EXISTS line_floor_unit smallint NOT NULL DEFAULT 1 CHECK (line_floor_unit IN (1, 10));
```

- `IF NOT EXISTS` + 칸 안 CHECK = 다시 실행해도 안전. 상수 DEFAULT = 재작성 없음(CHECK 검증은 기존 행 훑기 · 표가 작다). 잠금 3초 못 얻으면 실패 → 다시 실행.
- **읽기**는 ALTER 전에도 안전: 설정 · 수량 조정 = `to_jsonb(...)->>` · 발행 행 = `b.*` 에 칸이 없으면 undefined → 1.
- **쓰기**(발행 INSERT · 설정 UPSERT)는 칸이 있어야 한다 → DDL 을 배포보다 먼저(원장). 칸이 없을 때 = 기존 catch 가 503 `DB_MIGRATION_PENDING`(F11 · F18).
- **되돌리기** = 칸과 새 코드를 두고 정산 탭 체크를 끈 뒤 「정산 설정 저장」을 누른다(저장한 뒤 다음 미리보기 · 발행부터 단위 1). 칸 삭제 · 옛 코드로 되돌리기는 하지 않는다 — 단위 10 행을 단위 1 로 다시 세어 상세 · PDF · 메일 정합 검사가 막힌다(Codex 구현 1R #1 · 2R #1 · 원장 C184-DDL-1 문구).

## §7 시험

| 시험 | 고정하는 것 |
|---|---|
| 미리보기 = 발행 | 같은 CT `sheetAmountsOf` · `combined` / `by_user` 에서 장마다 공급가 · 부가세(Codex 예: 8.5원 × 14 · 88 건 두 계정 → 단위 1 = 119 / 11 · 748 / 74 · 합 867 / 85 · 단위 10 = 850 / 85 · AI 크레딧 = 공통 장 부가세에 포함 · 통합 단위 1 = 종전 미리보기 식과 같은 값) |
| PDF 2페이지 | `lineFloorAdjustment` = 단위 10 일 때만 합계 − 일자 행 합(한라 11월 −11) · 단위 1 = null(조정 행 없음) · 단위 10 · 1 PDF 실제 그리기(`%PDF`) |
| `floorToUnit` 순수 | 단위 1 = `floorWon` 동치 · 단위 10 = 원 미만 버린 뒤 10원 버림 · 음수 0 |
| 성질 | 무작위 장 1,000벌(단위 10 줄 + AI 0 또는 1줄): Σ `floorWon(줄×0.1)` = `vatOfSupply(Σ줄)` |
| 한라 11월 재현 | 항목 3줄(8.5×102 · 26×8,619 · 5×86,442) 단위 10 → 860 · 224,090 · 432,210 · 공급 657,160 · 부가세 65,716 |
| `normalizeLineFloorUnit` · `invoiceLinesOfBilling` | 행 단위 10 · '10' · 1 · NULL · undefined · 5 → 10 · 10 · 1 · 1 · 1 · 1 |
| 설정 CT | 미전송 = 보존 · 1 · 10 저장 · 그 밖 400 |
| 소비처 계약 | 운영 코드의 `buildInvoiceLines(` 직접 호출 = `billing-invoice-lines.ts` 안뿐(전부 `invoiceLinesOfBilling` · `sumFlooredInvoiceLines` 경유) — grep 으로 기계 대조 |
| 실 PG(`billing-line-floor-unit-1211.pg.test.ts` 7건) | 원장 DDL 블록 실행 · 두 번 실행 · CHECK(5 거부) · 설정 CT(문자열 10 · 미전송 보존) · 설정 저장 API(10 저장 · 5 = 400) · 발행 코어 INSERT 31칸 문장 원문 실행(행에 10) · 상세 API(단위 10 행 = 860 · 224,090 · 432,210 · 헤더 대조 통과 · 칸 기본 1 행 = 지금 금액) · 수량 조정 API(별칭 · to_jsonb). 발행 코어 전체(MySQL 집계 포함)는 실 PG 시험 밖 = 장 금액은 순수 CT 시험이 고정 |

## §8 직원 시트 (배포 뒤)

- S1 고객사 상세 → 정산 탭 → 「거래내역서 원단위 절사」 체크 → 「정산 설정 저장」 → 다시 열면 체크돼 있음
- S2 한라병원 다음 달 발행 확인 모달 → 합계 아래 「원단위 절사 적용: 항목 금액마다 10원 미만을 버렸습니다.」 · 공급가액 끝자리 0
- S3 발행 뒤 PDF 1페이지 항목 금액 끝자리 전부 0 · 합계 표 왼쪽 「항목 금액은 10원 미만을 절사했습니다.」 · 부가세 = 공급가액 ÷ 10(원 미만 버림) · 2페이지 합계 위 「10원 미만 절사」 줄
- S4 다른 고객사(설정 끈 곳) 미리보기 · PDF = 지금과 같음

## §9 운영 (코드 아님) — 11월분

11월 `e1660da3` 는 `confirmed`. 다시 발행할지는 세금계산서 상태로 정한다(§2-8): `ready` 미만이면 화면에서 삭제 → 재발행(§2-15) · 이상이면 수정세금계산서. 판정 명령은 배포 뒤 따로 드린다.

**판정(1211 22시 Harold 서버 출력)** = `e1660da3` status confirmed · 공급 657,171 · 부가세 65,717 · 합계 722,888 · line_floor_unit 1 · 컨펌 행 taxbill_status **issued**(12-03 14:11 · 무효 표시 없음) → 세금계산서가 이미 발급돼 재발행 금지(§2-8). 11월분은 발급된 722,888 그대로가 정본 · 원단위 절사는 다음 발행(12월분)부터.

## §10 Codex 리뷰 이력

| 라운드 | 지적 | 판정 · 처리 |
|---|---|---|
| 1R | 4건(high 1 · medium 3) | 전부 수용. #1 문자열 '10' → 정규화가 `Number(v) === 10` (§3) · #2 계정별 미리보기 ≠ 발행 → 미리보기가 발행과 같은 장 나누기(F3 · F13) · #3 PDF 2페이지 세로합 11원 갈림 → 단위 10 조정 행(F9) · #4 F10 별칭 · 반환 키(F10) · 다음 단계 F6 `pdfData.bil` 명시 |
| 2R | 0건 · approve(gpt-6.2-sol · high · 하위 에이전트 0 로그 대조) | 설계 닫힘. 범위 밖 기록 1 = 미리보기의 음수 조정 검사(`routes/billing.ts:2945`)가 장 나누기 전에 돌아 장별로 검사하는 발행보다 차단 사유를 적게 보일 수 있음(추가 과제) |

### 구현 리뷰

| 라운드 | 지적 | 판정 · 처리 |
|---|---|---|
| 1R | 3건(high 1 · medium 2) + 범위 밖 2 | #1 원장 되돌리기(칸 삭제 · 옛 코드)가 단위 10 행을 단위 1 로 다시 셈 → 수용 · 원장 문구 · §6. #2 계정별 미리보기 부가세가 장마다 버리는 발행보다 큼 → 수용 · 설계 1R #2 와 같은 부류 둘째 · 반복 원인 = 미리보기가 장 금액을 따로 셈 → CT `sheetAmountsOf`(장마다 공급가 · 부가세) 하나로 발행 · 미리보기 통일(발행 코어의 장별 크레딧 덧셈 · 장별 vatOfSupply 줄이 CT 안으로 사라짐 · 응답 요약도 장 합). #3 정산 탭이 체크를 안 건드려도 단위를 보내 동시 편집 때 덮어씀 → 불수용(③ 이론 사례 · 다른 네 칸과 같은 「화면 값 전부 저장」 규약 · 2R 재지적 없음). 범위 밖 = 미리보기 정산월 미전달 · 미리보기 음수 검사 장 분할 전(추가 과제) |
| 2R | 1건(high) | 「0건 확인 뒤 칸 삭제」 갈래가 확인 · 삭제 사이 발행 틈을 남김 → 수용 · 1R #1 과 같은 부류 둘째 · 구조 수정 = 그 갈래를 지움(되돌리기 = 칸 · 코드 그대로 · 체크 끄기 하나). #2 닫힘 · 단위 1 무변경 확인 |
| 3R | 1건(medium) | 되돌리기 문구에 「정산 설정 저장」 단계 빠짐 → 수용 · 문구 |
| 4R | 0건 · approve | 닫힘. 라운드마다 로그 대조 = gpt-6.2-sol · high · 하위 에이전트 0(3R 창에 codex-auto-review low 한 줄이 함께 보임 · 하위 에이전트 스레드는 0) |
