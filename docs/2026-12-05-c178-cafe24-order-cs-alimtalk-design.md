# C178 카페24 주문 안내 · CS 후속 알림톡 설계서 (첫 고객사 = 이스트엔드)

> 접수 = 2026-12-04 박성용 과장 대화(이스트엔드 · 카페24 몰) · 2026-12-05 Harold 「개발 설계서부터 완벽하게 쓰고 작업 들어가야 · 주말 안에」 「완벽하게 닫아야 해」
> 상태 = 구현 · Codex approve(재입고 9R · D6 3R) · **배포 끝 2026-12-05 21:04(커밋 1129828c · 원장 C178-DDL-2 → H1 → DDL-1)** · 웹훅 구독 10 · 개인정보 권한 문의 등록 · 운영 상태 · 남은 일 = [FEATURE-CAFE24.md](FEATURE-CAFE24.md) §8 · 호출어 C178 / 이스트엔드 / 카페24 주문 알림 / 주문 안내 알림톡 / 관심 고객 재입고
> 범위 = 카페24 몰의 알림 여섯을 한줄로 여정으로 보낸다. 알림톡 넷(가입 확인 · 입금 안내 · 주문·결제 완료 · 반품 신청 → 교환 절차 안내) + 광고 문자 둘(환불 완료 고객 재구매 · 관심 고객 재입고). 재입고 신청자 알림은 카페24 기본 기능 그대로(D1). 카페24 몰이면 어느 회사든 같은 길을 쓴다.

---

## 0. 접수 원문

박성용 과장이 받은 이스트엔드 요청(대화 캡처 · Harold 전달):

> 한줄로 주문 안내와 CS 후속 CRM — 가입 확인 · 입금 안내 · 주문 및 결제 완료 알림톡부터 이관. 이후 반품 신청 시 교환 절차 안내, 품절 후 재입고 안내, 환불 완료 고객 대상 맞춤 재구매 캠페인 추가.

박성용 과장 메모: 반품 · 품절 정보는 받을 수 있는지 불확실.

Harold 결정(1205): D1 「카페24 그대로 가는 게 맞는 거 아냐?」 → 재입고 신청자 알림 = 카페24 기본 그대로 + 「관심 고객 문자 추가」 · D3 즉시 보낸다 · D4 빠른 시작 세트 넣는다.

---

## 1. 실측

### 1-1. Harold 서버 출력(2026-12-05)

| 항목 | 값 |
|---|---|
| 이스트엔드 회사 행 | `2ad07147-65ce-42c0-86e0-fec83e0ad8e5` 「주식회사 이스트엔드」 |
| 이스트엔드 카페24 연동 | 0행 |
| 이스트엔드 카카오 발신 프로필 · 알림톡 템플릿 | 0 · 0 |
| 카페24 연동 전체 | active 1 · revoked 1 · 둘 다 `last_synced_at` 비어 있음 |
| 카페24 웹훅 수신 전체(기간 무관) | 2026-07-03 시험 5건뿐(cart.added · order.created · order.updated · order.cancelled · order.refunded 각 1) · 원문(payload) 남은 행 0 |
| 카페24 출처 `cdp_events` | `order_placed`(status cancelled 1 · refunded 1) · `custom_order_cancelled` 2 · `cart_add` 1 · **`purchase` 0행** |

→ 카페24 경로에서 결제 완료가 구매(`purchase`)로 잡힌 적이 한 번도 없다.

### 1-2. 카페24 공식 문서(2026-12-05 열람)

**웹훅 목록과 권한** — 개발자센터 「WebHook 안내」:

| 번호 | 이벤트 | 필요 권한 |
|---|---|---|
| 90023 | 주문 접수 | 주문 묶음 읽기 |
| 90024 / 90071 | 배송상태 변경 / 일괄 | 같음 |
| 90025 | 입금상태 변경 | 같음 |
| 90026 / 90072 | 취소상태 변경 / 일괄 | 같음 |
| 90027 / 90074 | **반품상태 변경 / 일괄** | 같음 |
| 90029 / 90073 | 환불상태 변경 / 일괄 | 같음 |
| 90084 | 장바구니 담기 | 같음 |
| 90075 | **품목 재고 품절 · 품절 해제**(재고 1→0 또는 0→1) | 상품 묶음 읽기 |
| 90150 | **상품 품절상태 변경** | 상품 묶음 읽기 |
| 90032 | 신규 회원 가입 | 회원 + 개인화 정보(Personal) + **개인정보(Privacy)** 읽기 |

권한 이름: `mall.read_privacy` · `mall.read_personal`. 0703 기록: Privacy 는 개발사가 고를 수 없고 카페24 개발사 고객지원 문의로 받는다(미해결).

**웹훅 샘플 원문의 칸**(카페24: 샘플은 실제 전송과 다를 수 있음):

- 주문 계열(90023 · 90025 · 90026 · 90027 · 90029) 공통: `order_id` · `event_code` · `paid`(T · F · M) · `payment_method` · `bank_code` · `bank_account_no` · `billing_name` · `actual_payment_amount` · `order_price_amount` · `ordering_product_name`(쉼표 묶음) · `ordering_product_code` · `member_id` · `buyer_name` · `buyer_cellphone` · `order_date` · `payment_date` · **`first_order`(최초 주문 T/F)** · `withdraw`(클레임 철회)
- 90027 반품에만: `claim_reason_type` · `claim_reason` · `claim_reason_type_text`
- `order_status` 칸 · 수신동의 칸은 주문 원문에 없다.
- 일괄(90071 · 90072 · 90073 · 90074): `order_id` 가 쉼표 묶음이고 **다른 칸이 없다**(`event_code` 도 없음).
- 90075: `product_no` · `variant_code` · `product_name` · `status_text` · `use_soldout` / 90150: `product_no` · `sold_out_by_current_shop`(T/F) · `sold_out` — 둘 다 발생 시각 칸 없음
- 90032: `member_id` · `name` · `cellphone` · **`sms`(T/F)** · `email` · `created_date` · `group_no`

**`event_code`**: `create_order` · `unpaid`(입금전) · `paid_order`(입금확인) · `product_ready` · `shipping_*` · `purchase_confirm` · `cancel_order` · `cancel_order_request` · `cancel_unpaid_order` · `cancellation_complete` · `auto_order_cancel` · `return_order` · `return_order_request`(반품 신청) · `return_order_process` · `return_complete_refunded` · `return_hold` · `exchange_*` · `refund_order`(환불 완료 처리) · `unrefund_order` …

**주문 조회 API**(`GET /api/v2/admin/orders` · `/orders/{order_id}` · scope `read_order` = 있음):
- 결제수단 `payment_method`(배열): `cash` 무통장 · `card` · `tcash` 계좌이체 · **`icash` 가상계좌** · `cell` · `deferpay` · `cvs` · `point` · `mileage` · `deposit` · `giftcard` · `pointcard` · `etc`
- 주문 칸: `paid` · `canceled` · `first_order` · `bank_code` · **`bank_code_name`(은행 이름)** · `bank_account_no` · **`bank_account_owner_name`(예금주)** · `billing_name` · `payment_amount` · `order_date` · `payment_date` · `member_id`
- 주문 단위 상태 칸은 없고 **품목(`embed=items`)마다 `order_status`**. 코드 중 환불이 끝난 것 = `C35`(취소처리중-환불완료) · `C40`(취소완료) · `R40`(반품완료-환불완료) · `E35`(교환처리중-환불완료). 환불 전 · 요청중 · 보류 = `C34` · `C36` · `C41` ~ `C43` · `R34` · `R36` · `R41` ~ `R43` · `E34` · `E36`. 입금전 취소 = `C47` ~ `C49`(환불 없음).

**환불정보 목록 API**(`GET /api/v2/admin/refunds` · scope `read_order` = 있음 · 요청제한 100건 · `limit` ≤ 500): 조건 `order_id`(배열) · `refund_status`(F 환불전 · T 환불완료 · M 환불보류) · `date_type`(`refund_date` 환불완료일 · `accepted_refund_date` 환불접수일) · `start_date` · `end_date`(필수). 응답 = 환불 한 건마다 `refund_code` · `order_id` · `order_item_code[]` · `refund_date` · `accepted_refund_date` · `actual_refund_amount` · `status`.

**웹훅 이용 주의**: 일부 웹훅이 빠질 수 있어 「웹훅 로그 조회」 API 로 보완할 것. 한 주에 실패 100건 초과 + 성공률 10% 미만이면 그 웹훅을 자동 미수신 처리.

**웹훅 로그 조회 API**(`GET /api/v2/admin/webhooks/logs` · scope `read_application` = 있음): 조건 `since_log_id` · `requested_start_date` · `requested_end_date` · `success` · `log_type` · `event_no` · `limit`(≤ 10000) · 응답 `logs[]` = `log_id`(불투명 글자) · `log_type`(G · R · T) · `event_no` · `mall_id` · `requested_time` · **`request_body`(보낸 원문 전체 · JSON 글자)** · `success`(T · F).

**재입고 API**: 설정(`restocknotification/setting`)뿐 · 신청자 명단 API 없음 → D1.

**회원 개인정보 목록**(`GET /api/v2/admin/customersprivacy` · `READ_PRIVACY`): 조건 `search_type`(`member_id` = 회원아이디 순 · 커서와 함께) · `sms`(T/F) · `since_member_id`(커서) · `limit`(≤ 1000) · `shop_no`(기본 1). 응답 예시에 `sms` 칸이 없다 → `sms=T` · `sms=F` 두 번 나눠 읽는다. 응답 `customersprivacy[]` = `member_id` · `name` · `cellphone` · `phone` · `email` · `created_date` · `group_no` · `birthday` · `gender` · `address1` · `address2` …

**관심상품별 회원**(`GET /api/v2/admin/products/{product_no}/wishlist/customers` · `READ_PRIVACY`): `customers[{ shop_no, member_id }]` · 「요청제한 100건」.

### 1-3. 코드(지금)

| 자리 | 지금 동작 |
|---|---|
| `cafe24-client.ts` `CAFE24_EVENT_NO_MAP` | 회원 90032 · 90080 · 90144 / 주문 90023 · 90024 · 90071 · 90025 · 90026 · 90072 · 90029 · 90073 / 장바구니 90084. 90027 · 90074 · 90075 · 90150 없음 |
| `cafe24OrderStatusOf` | `resource.order_status` 하나(N10~N50 paid · C40~C49 cancelled · R40~R43 refunded · 없으면 pending known false) · 호출부 = `processWebhookEvent` 1곳 + 시험 2파일 |
| `processWebhookEvent` customer.* | `identifyCustomer` — `sms` 를 싣지 않는다(우커머스 · 자체 몰은 `parseConsentValue` 로 싣는다) |
| `processWebhookEvent` order.cancelled/refunded | `syncOrder` 차감(상태 = 이벤트 이름) + `custom_order_cancelled` — 취소 · 환불이 같은 이름. 이 이름을 **읽는 곳 0**(grep 1205: 쓰기 = 카페24 · 아임웹 · 자체 몰 어댑터 3곳뿐) |
| `processWebhookEvent` cart.added | 회원이면 `cart_add`(속성 `product_no` · `product_name` · `quantity`) · 미식별 회원 = 익명 연결 |
| 회원 열쇠 | `integration-row.ts` `mallScopedIds` = 연동 행 접두 + 회원 아이디 · **옛 카페24 연동은 접두가 빈 값**(재연결에도 유지) |
| 웹훅 수신 CT | `cdp-webhook-delivery.ts` `deliverWebhookToCompanies` = 행 `created_at = NOW()` · 멱등키 충돌 = 새 행 0 · `processClaimedDelivery` 가 `observedAt = created_at` 로 어댑터에 넘김 · 재처리 = `failed` 이고 재시도 3회 미만만 |
| 여정 사건 커서 | `journey-trigger-watcher.ts` `processCdpCursorJourney` — 창 끝 = `NOW() - 1분`(안전 지연) · `selectCdpEventRowsForCursor` 가 3일 창(`PURCHASE_TRIGGER_MAX_AGE_HOURS`) · 소유자 범위 · 동의 · **이미 그 사건으로 들어온 행 빼기**를 건다 · `planCdpCursorBatch` = 한 배치에서 **고객당 첫 사건만** 넣고 마지막 행까지 커서 전진 |
| 진입 넣기 | `finishCursorBatch` — 계보 잠금(`lockLineageEntry`) 안에서 넣기 + 커서 전진 한 트랜잭션 · 재진입 가드(`checkCooldown`) = 재진입 불가 여정은 실행이 하나라도 있으면 안 넣음 · 재진입 허용 여정은 **대기일만** 본다(같은 여정의 열린 실행은 막지 않는다 · 다른 판 계보의 열린 실행만 막음) — 1205 실 PG C12 실측으로 바로잡음(설계 때 「끝나지 않은 실행이 있으면 안 넣음」으로 적었다) |
| 실행기 · 감시기 | 둘 다 5분 주기 · 돌고 있으면 그 호출은 그냥 돌아감(`workerRunning`) |
| 첫 구매 판정 | `qualifyPurchaseTransition` — `selectLastPriorPurchase`(두 문 합산 이전 구매)가 없으면 첫 구매 |
| 여정 문자 발송 | `journey-executor.ts` — 광고 칸이면 발송 시점에 몰 동의(`readOwnerConsentForCustomers`) · 수신거부 번호를 거른다 |
| 트리거 계약 | `journey-trigger-capability.ts` 레지스트리 — `reentryRequired` · `cooldownMinDays` · `sendTiming` |
| 기존 회원 가져오기 | 카페24 없음(고도몰 · 우커머스 있음 · 공용 CT `mall-import.ts`) |

### 1-4. 미검증(확인 방법)

| # | 미검증 | 확인 방법 |
|---|---|---|
| U1 | 실제 웹훅 원문에 `paid` · `event_code` · `payment_method`(문자열인가 배열인가) · `first_order` 가 샘플대로 오는가 · `order_status` 가 실리는가 | 이스트엔드 연결 뒤 첫 주문 웹훅 원문 칸 이름 · 웹훅 로그 API `request_body` |
| U3 | 90075 에서 품절(1→0)과 품절 해제(0→1)를 가르는 칸 값(`status_text`) | 첫 품절 해제 원문 |
| U4 | 개인정보(Privacy) 권한 승인 절차 · 소요 | 카페24 개발사 고객지원 회신 |
| U5 | 알림톡 템플릿 검수 소요 · 이스트엔드 채널의 우리 쪽 발신 프로필 등록 | 등록 시도 결과 |
| U6 | 기존 자사몰 구매 여정 알림톡 변수 `order_no` · `product_name` 이 구매 속성(`order_id` · `items`)과 이름이 달라 빈 칸인가 | 계약 시험 C8 |
| U7 | 90080(회원정보 변경) 원문에 `sms` 가 실리는가 | 권한 승인 뒤 첫 원문 |
| U8 | `customersprivacy` 의 `sms` 조건 + `since_member_id` 커서 동시 사용 · 관심상품 회원 100명 초과 때 응답 · 열람한 문서 판은 2026-09-01 이고 앱이 부르는 API 판은 2026-03-01(칸 이름이 같은가) | 권한 승인 뒤 시험 몰 호출 |
| U11 | 웹훅 로그가 `log_id` 순으로 오는가 · `since_log_id` 만 보낼 때 기간 기본값(오래된 로그가 빠지는가) | 배포 뒤 첫 보완 회차의 받은 로그 수 · 첫 · 끝 `requested_time` 대조 |
| U9 | `https://{mall_id}.cafe24.com/product/detail.html?product_no=N` 이 대표 도메인 상품 화면으로 열리는가 | 이스트엔드 상품 1개 |
| U13 | 품목 조회(`GET /products/{no}/variants/{variant_code}`) 응답 꼴 `{ variant }` · 칸 `display` · `selling` · `use_inventory` · `quantity` | 배포 뒤 첫 90075 처리 때 조회 원문 대조 |
| U12 | 몰 재조회 CT(`GET /products?product_no=N`)의 `product_no` 검색 인자 = AI 자동제작과 같은 미검증 인자(그 설계서 T0 ③) · 상품 칸 `selling` · `display` · `sold_out` = 실측 확정(`mall-product-normalize.ts`) | 배포 뒤 첫 재고 웹훅 처리 때 조회 원문(그 상품 한 건) 대조 |
| U10 | 90073 일괄 환불 웹훅이 올 때 그 환불이 환불정보 API 에 `status` T · `refund_date` 로 이미 보이는가(웹훅이 환불 완료 뒤에 나가는가) | 첫 일괄 환불 웹훅의 받은 시각과 같은 주문의 `refund_date` 대조 |

---

## 2. 축 대조표(접수 전부 · 축이 없으면 닫히는가)

| 접수 | 필요한 축 | 이 축 없이 닫히나 |
|---|---|---|
| ① 가입 확인 | A 개인정보 권한 + 90032 구독 · B 신규 가입 여정(있음) | A 없으면 회원 정보가 안 온다 |
| ② 입금 안내 | C 주문 신호 판정 · D 입금 대기 트리거 · E 계좌 변수(주문 조회로 은행 이름 · 예금주) · T 주문마다 진입 | T 없으면 같은 고객 두 번째 주문 안내가 빠진다 |
| ③ 주문 · 결제 완료 | C · 결제 완료 트리거 · T | C 없으면 결제가 안 잡힌다 |
| ④ 반품 신청 → 교환 절차 안내 | G 90027 매핑 + 구독 · H 반품 신청 트리거 · T | 둘 다 필요 |
| ⑤ 품절 후 재입고 안내 | J 신청자 = 카페24 기본(D1) · K 재고 웹훅 · L 관심 고객 산출(몰 구분) · M 관심 재입고 트리거 · R 회원 수신동의 | 광고 문자라 R 없으면 0명 |
| ⑥ 환불 완료 재구매 | N 환불 신호 분리 · I 일괄 환불 펼치기(90073) · O 환불 완료 트리거 · R | N 없으면 취소가 섞인다 · I 없으면 일괄 환불 고객이 빠진다 |
| 공통 | P 빠진 웹훅 보완(원래 시각 보존) · Q 즉시 진입(사건 단위) · V 첫 구매 판정(옛 회원) · S 이스트엔드 연결 · 발신 프로필 · 템플릿 | V 없으면 결제 완료가 잡히는 순간 옛 회원에게 첫 구매 여정이 나간다 |

R = 회원 웹훅 `sms` 기록(F6) + 연결 때 기존 회원 가져오기(§5-9). V 는 이 설계가 카페24 결제를 처음으로 구매로 잡기(F1) 때문에 함께 닫아야 한다.

빠진 축 0.

---

## 3. 흐름 표(소스에서 뽑은 이음매)

| 단계 | 판정 자리(파일:함수) | 지금 | 바뀐 뒤 |
|---|---|---|---|
| 1 수신 | `routes/cafe24.ts` `POST /webhook` → `deliverWebhookToCompanies` | 모르는 번호 = 무시 200 | 같음 |
| 2 이벤트 이름 | `cafe24-client.ts` `mapCafe24EventNo` | 12번호 | + 90027 → `order.returned` · 90075 · 90150 → `product.stock` |
| 3 받은 시각 | `cdp-webhook-delivery.ts` `processClaimedDelivery` | `created_at` | 원문의 `_observed_at`(보완 워커만 씀 · 수신 CT 가 받은 원문의 같은 이름 칸은 지움) → 없으면 `created_at` |
| 4 일괄 펼치기 | (없음) | 쉼표 묶음을 주문 하나로 → 400 | 새 CT `cafe24-order-fetch.ts` — 주문 조회(`embed=items`) → 주문마다 단건과 같은 처리 |
| 5 주문 판정 | `cafe24OrderStatusOf` | `order_status` 하나 | 새 CT `cafe24-order-signal.ts` `cafe24OrderSignalOf` = 적재 상태 + 신호 목록(§5-1) |
| 6 주문 적재 | `cdp-orders.ts` `syncOrder` | 그대로 | 그대로(상태만 5 가 정함 · 카페24 구매 속성에 `first_order` 동봉) |
| 7 신호 기록 | `trackEvent` | 취소 · 환불 = 한 이름 | 새 CT `recordOrderSignal` — 한 주문 · 한 신호 · 한 번 |
| 8 회원 동의 | customer.* → `identifyCustomer` | `sms` 버림 | `smsOptIn` · `consentAt` = 받은 시각(3) → 기존 동의 CT |
| 9 기존 회원 | (없음) | 없음 | 새 CT `cafe24-member-import.ts`(§5-9) |
| 10 재고 → 관심 고객 | (없음) | 무시 | 새 CT `cafe24-restock-interest.ts`(§5-8) |
| 11 여정 진입(커서) | `processCdpCursorJourney` · `planCdpCursorBatch` | 고객당 첫 사건 · 나머지 버림 | 「주문마다」 트리거만 같은 고객의 다음 사건 · 열린 실행이 있는 고객의 사건을 보류(커서가 첫 보류 앞에서 멈춤 · 다른 고객은 그대로 진입 · §5-6-2) |
| 12 즉시 진입 | (없음) | 다음 5분 회차 · 창 1분 지연 | 커밋한 사건 id 를 그대로 넣기(창 지연 없음) + 실행기 한 회차(§5-6-1) |
| 13 첫 구매 판정 | `qualifyPurchaseTransition` | 이전 구매 없음 = 첫 구매 | + 사건 속성 `first_order` F = 이전 구매 있음으로 본다(§5-11) |
| 14 발송 | `journey-executor.ts` | 그대로 | 그대로(알림톡 = 정보성 · 문자 = 광고 규칙 · 발송 시점 동의) + 발송 전 진입 무효 관문에 `supersededBy` 갈래(관문 조회 시점까지 입금 대기 진입 주문이 결제 · 취소됐으면 발송 0) |
| 15 보완 | (없음) | 빠진 웹훅 = 영영 없음 | 새 워커 `cafe24-webhook-reconcile-worker.ts`(§5-10) |

### 값 범위 축

| 값 | 범위 | 처리 |
|---|---|---|
| `paid` | T · F · M · 없음 | §5-1 표 |
| `payment_method` | 문자열 · 배열 · 없음 | 둘 다 받아 목록으로 · 입금 대기 = `cash` 또는 `icash` 가 들어 있음 |
| `event_code` | 1-2 표 + 모르는 값 · 없음(일괄) | 모르는 값 = 신호 0 · 상태는 지금 규칙(이벤트 이름) |
| `order_id` | 단건 · 쉼표 묶음 | 묶음 = 4 펼치기 |
| 환불 기록(조회) | `status` T · F · M · 기록 없음 · 한 주문에 여러 건 · `refund_date` 가 시작 바닥(max(`connected_at`, 받은 시각-72시간)) 안 · 밖 | T 이고 바닥 안 = 기록 한 건마다 환불 신호 한 건(`refund_code` 로 한 번) · 그 밖 = 신호 0(품목 `order_status` 는 신호 판정에 쓰지 않는다) |
| 주문 상세(입금 대기 · 조회) | `paid` T · F · M · `canceled` T · F | `paid` F · `canceled` ≠ T 만 입금 대기 · `paid` T = 결제 신호 |
| `withdraw` | T · F | T = 반품 신호 0 |
| `first_order` | T · F · 없음 | F = 첫 구매 아님 · T · 없음 = 지금 판정 그대로 |
| `sms`(회원) | T · F · 없음 · 모르는 글자 | true · false · undefined(기존 값 유지 · 신규 = 모름) |
| 재고(90075) | 품절 · 품절 해제(U3) | 품절 해제만 산출 |
| 재고(90150) | `sold_out_by_current_shop` T · F | F 만 산출 |
| 관심 고객 | 관심상품 회원 · 장바구니 30일 안 + 그 뒤 주문 없음 | 합 · 이 몰 고객만 · 같은 고객 · 같은 몰 · 같은 상품 7일 안 1번 · 한 회차에 같은 고객 여러 상품이면 먼저 들어온 상품 한 통 |
| 받은 시각 | 실시간 · 보완(원래 시각) | 3일 창 · 동의 시계 · 재고 나이 판정 = 원래 시각 |
| 같은 고객 주문 둘(주문마다 트리거) | 같은 배치 · 앞 실행이 진행 중 | 그 고객 사건만 보류 · 커서 = 첫 보류 앞 · 다른 고객은 그대로 진입 · 앞 실행이 들어온 지 10분이 지나도 안 끝났으면 지금 규칙대로 넘김(기록) |
| 가입 시각(가져오기) | 옛 날짜 | 신규 가입 여정 72시간 상한(`SIGNUP_MAX_AGE_HOURS`) 밖 = 진입 0 |
| 금액 | "27580" · "24680.00" · "0.00" | 기존 `firstPositiveAmount` |

### 그리는 화면 축

| 화면 | 바뀌는 것 |
|---|---|
| 여정 트리거 카드 | 새 트리거 다섯(결제 완료 · 입금 대기 · 반품 신청 · 환불 완료 · 관심 상품 재입고) · 카페24 미연동 = 잠금 사유 · 「주문마다」 셋은 「발생 즉시」만(대기 고르기 숨김) |
| 변수 고르기 | 트리거별 `eventFields`(§5-5) |
| 자사몰 연동 카페24 카드 | 개인정보 권한 상태 한 줄 · 기존 회원 가져오기 진행 |
| 정보 알림 여정 화면 | 「카페24 주문 알림 세트」 카드(§5-12) |

---

## 4. 결함 대장(이 접수를 막는 지금 코드의 결함)

| # | 결함 | 근거 | 뿌리 |
|---|---|---|---|
| F1 | 카페24 결제 판정이 원문에 없는 칸(`order_status`)만 본다 → 결제 완료가 구매가 안 된다 | 1-1 `purchase` 0행 · 1-2 · M18 | 판정이 원문 칸 하나에 묶임 |
| F2 | 일괄 웹훅(90071 · 90072 · 90073)이 매핑돼 있으나 원문은 주문번호 묶음뿐 → 400 · 지금은 구독 안 해서 잠복 | 1-2 · `processWebhookEvent` | 일괄 원문을 받는 자리가 없음 |
| F3 | 환불과 취소가 같은 신호 이름 | `processWebhookEvent` | 신호 이름을 상태에서 나누지 않음 |
| F4 | 빠진 웹훅 보완이 없다 | 1-2 웹훅 주의 | 대조 워커 없음(6원칙 ③) |
| F5 | (U6) 자사몰 구매 여정 알림톡 변수 이름 ≠ 구매 속성 이름 | 카탈로그 ↔ `purchaseEventProperties` | 변수 이름 소유가 두 곳 |
| F6 | 카페24 회원 웹훅의 `sms` 를 버린다 → 카페24 고객 동의 영영 모름 → 광고 문자 0명 | 1-3 | 카페24 어댑터만 동의 연결이 빠짐 |

---

## 5. 설계

### 5-1. 카페24 주문 판정 CT — `utils/cafe24-order-signal.ts` `cafe24OrderSignalOf(event, resource)`

판정 한 곳. `cafe24OrderStatusOf` 는 이 함수 안의 `order_status` 갈래로 들어간다(호출부 1곳 · 시험 2파일 기대값 그대로).
반환 = `{ status, known, ledger, signals: Array<{ kind: 'paid'|'deposit_pending'|'return_requested'|'refunded'|'cancelled', key, occurredAt, props }> }` · `event` = 매핑 이름 · 신호마다 전이 열쇠(`key` = 환불은 `refund_code` · 그 밖은 `order_id`) · 발생 시각(`occurredAt` = 환불은 `refund_date` · 그 밖은 받은 시각)을 이 함수가 정하고 §5-3 은 받은 값을 그대로 쓴다. `ledger` = 주문 원장(`syncOrder`)을 쓰는가(★1205 Codex 구현 1R #1 · #2 — 반품 갈래 · 취소 신청 = false).

| 이벤트(번호) | status | signals |
|---|---|---|
| `order.created`(90023) | `order_status` 가 있으면 지금 표 · 없으면 `paid` T = paid · 그 밖 = pending | `paid` T → `paid` / `paid` F · `canceled` ≠ T 이고 결제수단에 `cash` · `icash` → `deposit_pending`(`paid` · `canceled` = 주문 상세 조회 값 · §5-2) |
| `order.updated`(90024 · 90025 · 90071) | `order_status` → 지금 표 · 없으면 `paid` T 또는 `event_code` `paid_order` = paid · 그 밖 = pending | `event_code` `paid_order` → `paid`(배송 웹훅의 `paid` T 로는 만들지 않는다 = 늦은 결제 완료 0) |
| `order.cancelled`(90026 · 90072) | 단건: `event_code` `cancel_order_request`(신청) = 원장 · 신호 0 · 그 밖 취소 코드(`cancel_order` · `cancel_unpaid_order` · `cancellation_complete` · `auto_order_cancel`) = cancelled / 일괄(조회 원문): 주문 `canceled` T 만 cancelled · 그 밖 = 원장 · 신호 0(★Codex 구현 1R #2 · 신청만으로 매출을 빼거나 입금 안내를 무효로 하지 않는다) | cancelled 일 때만 `cancelled` |
| `order.refunded`(90029 · 90073) | refunded(지금 그대로) | 단건 · 일괄 같음: 그 주문의 환불 기록(§5-2 `fetchCafe24Refunds`) **한 건마다** `refunded` — 기록 단위가 신호 단위(부분 환불 둘 = 신호 둘 · 각자 금액) · `event_code` · 품목 상태로 정하지 않는다 |
| `order.returned`(90027) | 원장 안 씀(`ledger` false · ★Codex 구현 1R #1 — 반품 원문의 `paid` T 스냅숏으로 구매 · 매출을 만들지 않는다 · 매출 차감 = 90029 환불 갈래) · 신호가 있으면 고객 연결만(`cdp-orders.ts` `identifyOrderCustomer` = 주문 적재 1단계를 옮긴 함수 · 같은 규칙) | `event_code` `return_order_request` 이고 `withdraw` ≠ T → `return_requested` · `return_complete_refunded` → 환불 기록 조회 → 기록 한 건마다 `refunded`(위와 같은 갈래) |

- 신호는 전이 기록으로만 만든다 — 결제 · 반품 신청 · 취소 = 원문 `event_code`(그 변화가 일어난 순간의 기록) · 환불 = 카페24 환불 기록 한 건(`refund_code` · 그 환불이 끝난 순간 `refund_date`) · 입금 대기 = 지금 주문 상세(이미 입금 · 취소된 주문 제외). 그 시점 상태 스냅숏(품목 코드 · 늦게 처리된 원문의 `paid`)이나 주문 단위 묶음으로 전이를 정하지 않는다.
- 상태 · 신호가 같은 함수에서 나오므로 「신호는 결제 · 적재는 미결제」 같은 두 진실이 없다. U1 이 다르게 나오면 이 표 한 곳만 고친다.
- 90074(반품 일괄)는 매핑하지 않는다 — 반품 신청은 고객이 한 건씩 하며 단건 90027 로 온다(일괄은 관리자 처리 단계).

### 5-2. 이벤트 매핑 + 일괄 펼치기

- `CAFE24_EVENT_NO_MAP` + 90027 → `order.returned` · 90075 · 90150 → `product.stock`.
- 주문 갈래 다섯(created · updated · cancelled · refunded · returned)은 한 함수 `handleCafe24Order(companyId, event, resource, ctx)` 를 부른다: `cafe24OrderSignalOf` → `syncOrder`(지금 두 갈래로 나뉜 호출을 한 곳으로 · `ledger` false = 부르지 않고 신호가 있으면 고객 연결만) → `recordOrderSignal`.
- 일괄 = `event_code` 없는 원문(쉼표 묶음 · **주문 한 건이어도** · ★Codex 구현 1R #3 — 1-2 「일괄은 다른 칸이 없다」 · 한 건짜리 90073 이 회원 열쇠 없이 적재 오류로 빠지지 않게): `utils/cafe24-order-fetch.ts` `fetchCafe24Orders(integration, orderIds)` — `GET /orders?order_id=…&embed=items`(요청 제한 안에서 나눔) → 주문마다 조회 결과를 원문 모양으로 바꿔(`payment_method` · `paid` · `first_order` · 금액 · 회원 · 휴대폰 · 품목) `handleCafe24Order` 에 넣는다. 조회 실패 = 그 전달 실패(재처리 워커가 다시).
- 환불 기록: `order.refunded`(단건 · 일괄) · `order.returned` 의 `return_complete_refunded` 는 같은 파일 `fetchCafe24Refunds(integration, orderIds, observedAt)` — `GET /refunds?order_id=…&refund_status=T&date_type=refund_date&start_date=max(연동 행 connected_at, 받은 시각-72시간)&end_date=받은 시각+10분&limit=500` — 주문 번호는 요청제한대로 100개씩 나누고, 나눈 묶음마다 `offset` 을 500씩 올려 받은 기록이 500건보다 적은 쪽까지 끝까지 읽는다(한 페이지라도 실패 = 그 전달 실패 · 재처리 때 처음부터 다시 · 이미 쓴 `refund_code` 는 §5-3 이 거른다) → 기록마다 `refund_code` · `order_id` · `refund_date` · `actual_refund_amount` 를 원문 모양의 `_refunds` 로 싣는다. 연동 전에 끝난 환불 = 시작 바닥 밖 = 신호 0. 조회 실패 = 그 전달 실패.
- 주문 상세 먼저 읽기: `order.created` 이고 원문 `paid` ≠ T 이면 판정 전에 `GET /orders/{order_id}` 한 번 → `paid` · `canceled` · `bank_code_name` · `bank_account_owner_name` 을 원문에 덮어쓰고 그 원문으로 한 번 판정한다(늦게 처리된 접수 원문의 `paid` F 로 이미 입금된 주문에 입금 안내가 나가지 않게). 조회 실패 = 그 전달 실패.
- 웹훅 구독 추가(Harold · §10): 90027 · 90072 · 90073 · 90075 · 90150.

### 5-3. 신호 기록 CT — `recordOrderSignal(companyId, { orderId, signal, externalId, properties, occurredAt })`

- 이름: `paid` → `custom_order_paid` · `deposit_pending` → `custom_order_deposit_pending` · `return_requested` → `custom_order_return_requested` · `refunded` → `custom_order_refunded` · `cancelled` → `custom_order_cancelled`(지금 이름 · 이제 취소에만 · 읽는 곳 0 = 1-3).
- 한 전이 · 한 번: `syncOrder` 와 같은 주문 잠금(`withKeyedLock('cdp-order', …)`) 안에서 같은 회사 · 출처 · 이름 · 전이 열쇠가 있으면 쓰지 않는다. 전이 열쇠(속성 `signal_key`) = 몰 범위 주문 번호(`order_key` · `syncOrder` 주문 번호와 같은 값 · 연동 행 접두 포함) · 환불은 거기에 `:refund_code` 를 붙인다(어제 끝난 부분 환불이 오늘 환불을 막지도 대신하지도 않는다). 속성 `order_key` = 같은 주문의 다른 신호를 찾는 열쇠(§5-4 진입 무효 관문).
- 일괄 조회에서 요청한 주문 중 하나라도 응답에 없으면 그 전달 실패(던짐 · 재처리 워커가 처음부터) · 환불 기록 조회 상한 15,000건(넘으면 던짐).
- 결제수단 변수 = 고객 글자(`cash` 무통장 · `tcash` 계좌이체 · `icash` 가상계좌 · `card` 신용카드 … · 표에 없는 코드 = 기타 · 영문 코드를 그대로 내보내지 않는다 · 관리자 표기 대조 = 첫 실주문 · 미검증).
- 고객 열쇠 = `syncOrder` 에 넘긴 것과 같은 `cafe24OrderIds(ctx, resource).externalId`(같은 연결 행) — `syncOrder` 가 먼저 고객을 잇기 때문에 신호가 익명으로 떨어지지 않는다.
- 발생 시각 = 그 전이의 순간: 환불 = 그 환불 기록의 `refund_date` · 그 밖 신호 = 받은 시각(§3 단계 3 = 카페24가 그 변화를 알린 때 · 보완 워커분 = 로그 `requested_time`). `order_date` · `payment_date` 를 쓰지 않는다 — 진입 SQL 이 발생 시각이 도착보다 3일 넘게 앞선 사건을 빼므로(`journey-target-extractor.ts:830` `occurred_at >= created_at - 72h`) 주문 3일 뒤의 반품 신청 · 환불이 빠진다. 같은 규칙으로, 웹훅을 놓친 환불이 나중 조회에서 기록돼도 끝난 지 72시간 안이면 진입 후보 · 넘으면 0(다른 신호의 늦은 보완과 같은 기준).
- 한 조회에서 나온 환불 기록은 `refund_date` 오름차순으로 한 건씩 쓴다(문장마다 도착 시각이 커짐 = 커서 순서 = 끝난 순서). 같은 고객 환불 둘이 한 배치면 플래너의 고객당 첫 사건 = 먼저 끝난 환불로 진입하고 뒤 환불은 들어가지 않는다 · 따로 들어온 배치면 진행 중 실행(7일 대기) 규칙이 뒤 환불을 뺀다 → 한 환불 묶음에 광고 한 통 · 금액 = 진입한 그 환불의 금액.
- 속성(개인정보 칸 0): `order_id` · `order_amount` · `product_name`(첫 상품 + 「외 N건」) · `payment_method` · `bank_name` · `bank_account_no` · `account_holder` · `depositor` · `claim_reason` · `refund_code` · `refund_amount`(= 그 환불 기록의 `actual_refund_amount`).
- 입금 대기의 `bank_name` · `account_holder` = §5-2 주문 상세 먼저 읽기의 `bank_code_name` · `bank_account_owner_name`(웹훅에는 은행 코드뿐 · 같은 조회 한 번).

### 5-4. 여정 트리거 다섯 + 계약

| 화면 key | trigger_event | 계약(capability 레지스트리) | 보내는 칸 | 이벤트 변수 |
|---|---|---|---|---|
| `paid` | `custom_order_paid` | event · `reentryRequired` · 대기 0 · 즉시 · **주문마다** | 알림톡 | 주문번호 · 상품명 · 결제금액 · 결제수단 |
| `deposit` | `custom_order_deposit_pending` | 같음 · 주문마다 | 알림톡 | 주문번호 · 상품명 · 결제금액 · 은행 · 계좌번호 · 예금주 · 입금자명 |
| `return_request` | `custom_order_return_requested` | 같음 · 주문마다 | 알림톡 | 주문번호 · 상품명 · 반품 사유 |
| `refunded` | `custom_order_refunded` | event · `reentryRequired` · 즉시 · **재진입 최솟값 7일**(§5-4 「7일 안 광고 한 통」 · 1205 구현 때 실 PG C12 로 바로잡음) | 문자(광고) | 주문번호 · 상품명 · 환불금액 |
| `restock_interest` | `custom_restock_interest` | event · `reentryRequired` · 대기 0 · 즉시 | 문자(광고) | 상품명 · 상품 주소 |
| `member_joined` | `custom_member_joined` | event · `reentryRequired` · 대기 0 · 즉시 · **사건마다**(★Codex D6 1R #1) · 칸 `moment`(D6 · 1205 구현 때 추가) | 알림톡 | 없음(고객명 = 고객 값) |

- 결제 완료 알림은 기존 「주문 완료」(`cdp.purchase`) 트리거를 쓰지 않는다 — 그 트리거의 커서 규칙 · 재구매 겹침 판정은 마케팅 여정용이라 그대로 두고, 거래 알림은 주문마다 트리거로 가른다(기존 구매 여정 동작 0 변화).
- 붙는 자리 = 배송 트리거(`custom_order_shipped`)가 지나는 파일 전부: backend `journey-cdp-cursor.ts` · `journey-trigger-capability.ts` · `company-data-profile.ts` · `journey-target-extractor.ts` · `journey-selfcheck-set.ts` · `journey-step-format.ts` · `journey-intake-grace.ts` · `journey-trigger-suggest.ts` · `journey-trigger-watcher.ts` / frontend `journey-trigger-catalog.ts` · `InfoAlertJourneyBuilder.tsx`. 대조 시험 `journey-trigger-catalog-parity.test.ts`.
- 잠금 사유 = 「카페24 몰을 연결하면 열려요」(카페24 연동 행 없음).
- 입금 대기 계약에 `supersededBy: ['custom_order_paid', 'custom_order_cancelled']` — 실행기의 발송 전 「진입 무효」 관문(`journey-executor.ts` 칸 처리 머리 · 지금 구매 진입의 취소 · 환불 관문 `ENTRY_PURCHASE_VOIDED_SQL` 이 도는 자리)이 계약을 읽어, 진입 사건(진입 표식 `__entry.key`)과 같은 회사 · 출처 · `order_id` 에 그 이름의 사건이 있으면 그 실행을 발송 없이 끝낸다(`ended` · 칸 로그 `skipped` · 사유 `order_superseded`). 판정 SQL = `journey-goal-purchase.ts` `ENTRY_EVENT_SUPERSEDED_SQL`(구매 무효 SQL 옆 · 같은 진입 표식 읽기 · 판정 실패 = 던짐 = 다음 회차 · 보내지 않는 쪽). 경계 = **관문 조회 시점까지 저장된 결제 · 취소 신호**면 발송 0(보류 뒤 결제 · 넣은 뒤 실행기 차례를 기다리는 동안의 결제가 여기 든다). 관문 조회 뒤 발송까지(같은 칸 처리 안의 문안 판 · 고객 · 동의 · 알림톡 템플릿 · 비용 조회와 발송 호출)와 발송 뒤에 들어온 결제는 막지 않는다 — 고객 쪽에서는 「발송 직후 입금」과 같은 꼴이라 어떤 확인을 더 넣어도 창이 뒤로 옮겨 갈 뿐 닫히지 않는다. 지금 구매 진입의 취소 · 환불 관문(설계서 2026-11-02 3-4 ②)과 같은 경계다. 사건 선택 SQL(`selectCdpEventRowsForCursor`)은 바꾸지 않는다.
- 환불 재구매 = `refunded` + 대기(기본 7일) + 광고 문자. 종료 = `purchase`(대기 중 다시 사면 재구매 문자 0). **7일 안 광고 한 통 = 계약 재진입 최솟값 7일**(`cooldownMinDays: 7` · 저장 때 `reentryFloorDays` 로 올림 · 켜기 · 감시가 같은 값) — 설계 때 「진행 중 실행 규칙이 뺀다」고 적었으나 재진입 허용 여정의 넣기 관문(`checkCooldown`)은 같은 여정의 열린 실행을 보지 않고 대기일만 본다(실 PG C12 실측 1205 · 대기 0 이면 열린 실행이 있어도 들어감). 그래서 대기 중(들어온 지 7일 안) · 보낸 뒤 7일 안의 같은 고객 다른 환불을 이 최솟값이 뺀다.
- 관심 재입고 = `restock_interest` + 광고 문자.
- **가입 즉시(D6 · Harold 「카페24 가입만 즉시」 1205)**: 구현 중 실측 = 기존 신규 가입(`customer.created`)은 계약 `sendTiming: 'daily'` 라 첫 칸이 다음 날 08:00(`NIGHT_ARRIVE_HOUR`)이었다 → 세트의 가입 확인이 즉시가 아니었다. 처방 = 새 사건 트리거 `custom_member_joined`: 90032 가입 원문 하나 = 회원(몰 범위 회원 키 `memberExternalId`)마다 사건 한 번(`cafe24-client.ts` `recordCafe24MemberJoined` · 같은 회원 키 사건이 있으면 쓰지 않음 = 재전송 · 보완 사본 0 · 고객 행이 새로 생겼는지와 무관 = 비회원 주문 · 명단으로 같은 번호가 먼저 있던 고객의 가입도 한 번 · 발생 시각 = 원문 `created_date` · 없으면 받은 시각 → 보완으로 늦게 온 옛 가입은 사건 커서 3일 창이 뺀다) → 즉시 진입(`enterSignalsNow`). `customer.updated` · 회원 가져오기 = 사건 0. 세트의 가입 확인만 이 트리거를 쓰고, 기존 신규 가입(하루 묶음) 여정 · 그 즉시 감시(`enterSignupNow` · 고객이 새로 생긴 가입만)는 모든 회사 그대로. 칸 = `moment`(생애 지도 · 인터뷰가 칸으로 고르는 신규 가입 자리는 그대로). 사건 이름은 몰 종류와 무관 — 다른 몰 어댑터가 가입 사건을 보내게 되면 같은 이름으로 쓴다(관문은 지금 보내는 몰이 카페24뿐이라 `hasCafe24Mall`).
- **문자 칸 사건 값**: 지금 문자 렌더(`renderJourneySmsMessage`)는 고객 값만 받는다 → 진입 사건 속성을 장바구니 값(`{{ cart.* }}`)과 같은 Liquid 문맥 `{{ event.* }}` 로 싣는다(`journey-executor.ts` 문자 갈래가 이미 구한 진입 속성을 넘김 · `messageUtils.ts` 0줄). 사건 커서로 들어오지 않는 여정(`resolveCdpCursorEventName` = null · 진입 사건 값 없음)에 `{{ event.` 가 있으면 켜기 전 판정 `journeyCopyIssue` 가 `EVENT_VARIABLE` 로 막는다(빈 값 발송 0 · 판정 문맥 = `journeyCopyContext` 의 `eventJourney` · 호출부 전부 같은 문맥).

### 5-5. 변수

- 카탈로그 `eventFields` key = 5-3 · 5-8 속성 이름과 같은 글자(대조 시험으로 고정).
- 사건에만 있는 값(`journey-attach.ts` `EVENT_ONLY_FIELD_KEYS`)에 `order_id` · `order_amount` · `payment_method` · `bank_name` · `bank_account_no` · `account_holder` · `depositor` · `claim_reason` · `refund_amount` · `product_url` 추가(앞 여정 뒤에 붙인 여정은 진입 사건 값이 없어 그 변수를 막는 지금 규칙 그대로).
- F5(U6): 계약 시험 C8 이 빈 칸을 확인하면 구매 이벤트 속성에 `order_no` · `product_name` 을 함께 싣는다(카탈로그 글자는 저장 여정이 쓰고 있어 바꾸지 않는다).

### 5-6. 진입

#### 5-6-1. 즉시 진입(D3) — `journey-trigger-watcher.ts` `enterJourneyEventsNow(companyId, triggerEvent, eventIds)`

- 신호 · 관심 기록이 커밋된 뒤 그 사건 id 로 부른다. 그 회사의 켜진 그 트리거 여정마다: `selectCdpEventRowsForCursor` 를 **창 대신 사건 id 목록**으로 불러(3일 창 · 소유자 범위 · 동의 · 「이미 그 사건으로 들어온 행 빼기」 그대로) → `planCdpCursorBatch` → 첫 구매 판정 → `finishCursorBatch` 의 넣기(계보 잠금 · 재진입 가드 · 진입 표식 = 사건 id) — **커서는 건드리지 않는다**.
- 정기 회차가 나중에 같은 사건을 읽으면 진입 표식으로 빠진다 · 동시에 돌면 계보 잠금이 한 줄로 세운다 → 한 사건 한 진입.
- 넣은 뒤 `runJourneyExecutorSoon()` — 실행기가 돌고 있으면 끝난 직후 한 번 더(표시 하나 · 쌓이지 않음) · 아니면 바로. 실행기 회차 함수 그대로(동시 실행 0).
- 가입(90032 로 고객이 새로 생김) = 그 회사 신규 가입 여정의 감시 한 회차(`runJourneyTriggerRound` · 상태형이라 창 지연 없음) + 같은 실행기 호출. 단 신규 가입 계약은 하루 묶음이라 첫 칸은 다음 날 08:00 — 즉시 보내는 가입 확인 = 가입 즉시 사건(§5-4 D6) · 사건 id 로 위와 같은 즉시 진입.
- 웹훅 응답은 기다리지 않는다. 즉시 진입이 실패하면 정기 회차가 그대로 줍는다(커서를 안 건드렸으므로).
- 광고 문자는 광고 시간 규칙이 그대로 이긴다.

#### 5-6-2. 주문마다 진입 — `journey-cdp-cursor.ts` `planCdpCursorBatch(rows, chunk, windowEnd, axis, opts)`

- 계약에 「주문마다」(`perEvent` · 사건마다)가 있는 트리거(결제 완료 · 입금 대기 · 반품 신청 · 가입 즉시 = ★Codex D6 1R #1 · 같은 고객의 두 몰 가입을 정기 회차가 함께 읽어도 둘째가 0통이 되지 않게)만: `finishCursorBatch` 가 계보 잠금(`lockLineageEntry`) 뒤 배치 고객 중 그 여정 계보에 **들어온 지 10분 안의 끝나지 않은 실행**이 있는 고객 집합을 읽고, 그 자리에서 `planCdpCursorBatch(rows, chunk, windowEnd, axis, { perEvent: true, held })` 를 다시 불러 넣을 사건과 커서를 정한다(커서 쓰기 값도 이 결과로).
- 판정(보류는 그 고객에만): 행을 순서대로 보며 고객마다 첫 사건을 넣는다. 그 고객이 `held` 에 있거나 이 배치에서 이미 사건을 넣었으면 그 사건은 **보류**이고, 그 고객의 뒤 사건도 모두 보류다. **다른 고객의 사건은 계속 넣는다.**
- 커서 = 첫 보류 사건 바로 앞 행(첫 보류가 배치 첫 행이면 커서 그대로) · 보류가 없으면 지금처럼 마지막 행.
- 다음 회차는 첫 보류 사건부터 다시 읽는다. 그 사이 넣은 사건은 `selectCdpEventRowsForCursor` 의 「이미 그 사건으로 들어온 행 빼기」로 빠지므로 보류 사건만 다시 판정된다.
- 열린 실행이 들어온 지 10분이 지났으면(발송 재시도 등) `held` 에 넣지 않는다 — 한 고객 때문에 커서가 오래 서지 않게. 그 사건은 따로 들어간다(재진입 허용 · 대기 0 = 같은 여정의 열린 실행과 나란히 · 주문마다 한 통 · 빠짐 0 · 실 PG C12 실측 1205 · 설계 때 「재진입 가드가 뺀다」고 적은 것을 바로잡음).
- 「주문마다」 트리거 여정은 첫 칸이 「발생 즉시」 알림 하나 + 대체 발송뿐이다(대기 칸 · 지연 고르기 = 활성화 관문이 막음) — 실행이 실행기 한 회차에 끝나므로 보류가 다음 회차에 풀린다.
- 그 밖 트리거 = `opts` 없음 = 지금과 한 글자도 같은 동작.
- 첫 켜기 커서(★Codex 구현 1R #5): 사건 커서 여정(`journey-cdp-cursor.ts` `EVENT_CURSOR_TRIGGERS` = 분류 `classifyJourneyTrigger` 와 한 목록)의 `last_event_cursor` = 상태를 active 로 바꾸는 켜기 문장의 실제 시각(그 문장 `RETURNING clock_timestamp()::text` = `activated_clock` · 켜기 트랜잭션 안 · 진입 잠금을 잡은 뒤 · 마이크로초 그대로 · ★Codex 구현 2R #2 — `approved_at` = 트랜잭션 시작 `NOW()` 라 잠금을 기다리는 동안 도착한 켜기 전 사건이 첫 창에 들었다 · ★3R #3 — 커서 문장에서 새로 찍으면 켜는 문장 ~ 커서 문장 사이(보정 · 이어받기 동안) 도착한 켠 뒤 사건이 첫 창 밖으로 빠졌다). 옛 = 커밋 뒤 `NOW()` 를 손 목록 다섯에만 → 목록 밖(배송 · 이 다섯)은 커서 NULL = 첫 정기 회차가 빈 창이라 켠 뒤 ~ 첫 회차 사이 보류된 주문을 영구히 지나쳤다(목록 안도 커밋 ~ `NOW()` 사이 도착분이 빠졌다).

### 5-7. 회원 수신동의(F6)

- customer.created · customer.updated 에 `smsOptIn: parseConsentValue(resource.sms)` · `consentAt: ctx.observedAt`. 그 뒤(분류코드 갈래 · 철회 내림 · 원천 시각 비교)는 `cdp-identity.ts` 가 소유 — 새 판정 0.
- 보완 워커가 넣은 옛 원문은 원래 시각(§3 단계 3)이라, 이미 저장된 더 늦은 철회를 덮지 못한다(기존 시계 비교).
- 90080 에 `sms` 가 없으면(U7) 동의를 건드리지 않는다.

### 5-8. 관심 고객 재입고(D1) — `utils/cafe24-restock-interest.ts` `recordRestockInterest(companyId, integration, stock, observedAt)`

- 신청자 알림 = 카페24 기본 그대로. 한줄로가 더하는 것 = 신청은 안 했지만 관심을 보인 고객에게 광고 문자.
- 들어오는 것: 90075 품절 해제(U3) · 90150 `sold_out_by_current_shop` F. 그 밖 = 아무것도 안 함. 받은 시각(원래 시각)이 3일보다 오래면 아무것도 안 함(재고가 이미 바뀌었을 수 있다).
- 장바구니 기록에 몰을 싣는다: 카페24 cart.added 의 `cart_add` 속성에 `mall_id`(`ctx.idScope.mallId`) 추가.
- 관심 고객 = 합(같은 고객 한 번):
  - (가) 관심상품 회원 — 개인정보 권한이 있을 때 `GET /products/{product_no}/wishlist/customers` → `member_id` → 그 연동의 `mallScopedIds` 회원 열쇠 → `cdp_identity_links` 의 고객.
  - (나) 장바구니 회원 — `cart_add` 중 `product_no` 가 그 상품 · 최근 30일(재입고를 본 때 기준) ~ 장바구니 상한(재입고 뒤에 담은 장바구니 = 관심 아님 · ★Codex 구현 1R #7 · 6R · 7R · 상한 = 아래 「재입고 한 번」의 시각 · 상품 단위 = 장바구니 원문(90084)에 품목 없음) · **속성 `mall_id` = 이 연동 몰**(속성에 `mall_id` 가 없는 옛 행은 그 회사의 카페24 연동 행이 이 하나뿐일 때만) · 고객 = 그 사건의 연결 행(`identity_link_id`)이 지금 가리키는 고객 · 그 뒤 주문 시도(`orderAttemptSql`) · 원장 구매(`LEDGER_PURCHASES_SQL`) 없음 — 장바구니 이탈과 같은 두 조각을 가져다 쓴다.
- 기록: 고객마다 `custom_restock_interest`(속성 `mall_id` · `product_no` · `variant_code` · `product_name` · `product_url`) · **같은 고객 · 같은 몰 · 같은 상품 7일 안에 있으면 쓰지 않는다** · 발생 시각 = 재입고를 본 때(지금 · ★Codex 구현 6R). 상품명 = 원문(90075) → **이 몰** 그 상품 최근 `cart_add`(장바구니 후보와 같은 몰 조건 · ★Codex 구현 1R #8 · 같은 번호 다른 몰 이름 0) → 이 연동 Admin API 상품 조회(`read_product`).
- 상품 주소 = `https://{mall_id}.cafe24.com/product/detail.html?product_no=N`(U9).
- 동의 · 080 · 광고 시간 = 여정 문자 규칙(발송 시점 · 1-3)이 거른다.
- 재입고 한 번(★Codex 구현 2R #3 · 3R #1 #2 · 4R #1 #2 · 5R #1 #2 · 6R #1 #2 · 7R #1 #2 · 8R #1): 재고 원문엔 전이 식별이 없고(§5-10) 재전송 · 보완 사본(수신 라우트가 받은 원문을 보완 워커가 한 번 더 넣는다) · 순서가 뒤섞여 오므로 **원문은 깨우는 신호로만 쓴다.** 판정 = 지금 재고(이 연동 몰 재조회 CT `cafe24-client.ts` `fetchCafe24ProductsByNoRaw` · 분류 `mall-product-normalize.ts` `cafe24ProductAvailability` = AI 자동제작과 같은 조회 · 같은 분류 · 판매 · 전시 중이고 품절 아님 = 재고 있음) ↔ 지난번에 우리가 본 재고(새 표 `cafe24_stock_states` 회사 · 몰 · 상품 · 품목 한 행 · C178-DDL-2). **단위(★5R #2)** = 90150 상품(`variant_code` 빈 글자 · 상품 가용성) · 90075 품목(재고 1→0 · 0→1 이 품목 단위 · 지금 재고 = 품목 조회 CT `cafe24-client.ts` `fetchCafe24VariantRaw` · 분류 `cafe24VariantAvailability` = 상품 가용성 ok 이고 품목 판매 · 전시 중 · 재고 사용이면 수량 1 이상 · U13) — 상품이 계속 판매 가능해도 한 품목의 품절 → 해제를 본다. 고객별 7일 창은 회사 · 몰 · 상품 그대로. **시각도 원문에서 가져오지 않는다(★6R #1 #2 · 5R #1 의 받은 시각 비교를 지움)** = 장바구니 상한 = 그 단위를 재고 없음으로 마지막 본 때(`seen_at` · ★7R = 재고 없음을 볼 때마다 이미 품절 상태여도 그 판정을 정한 조회의 직전 시각으로 갱신(★8R 상품 판매 불가 = 상품 조회 직전 · 상품 판매 가능 + 품목 단위 = 품목 조회 직전 · 이때 품목 조회는 상품이 판매 가능할 때만) · 저장한 때가 아님 = 그때 재고 없음 = 재입고 전임이 보장되는 가장 늦은 때 · 옛 사본 · 새 시각이 붙은 재전송 · 원본 · 90075 와 90150 중 어느 쪽이 깨웠든 같은 값 = 재입고 뒤에 담은 고객이 들어갈 길이 없다) · 상태 행이 없는 첫 관측(배포 뒤 처음 보는 단위)만 원문 받은 시각 · 장바구니 최근 30일 · 7일 창 기준 · 발생 시각 = 재입고를 본 때(지금). 관심 고객(장바구니) = 상품 단위(장바구니 원문 90084 = `product_no` · `product_name` · `quantity` · `mall_id` · 품목 없음) · 그 단위를 재고 없음으로 마지막 본 때까지 같은 상품을 담고 사지 않은 고객(품목 재입고면 그 품목이 품절인 동안 같은 상품의 다른 품목을 담은 고객도 그 전이면 들어간다 = 상품 단위 관심). 같은 재입고에 90075 · 90150 이 둘 다 깨우면 두 번 고르지만 둘 다 상한이 재입고 전이고 같은 고객은 7일 창이 거른다 = 고객마다 한 번. 재고 원문(품절 · 해제)마다 잠금 안에서: 지금 재고 없음 = 상태 = 재고 없음 · 문자 0 / 지금 재고 있음 + 품절 해제 원문 + 지난번 재고 없음이거나 처음 봄 = 재입고 → 관심 고객 기록 뒤 상태 = 재고 있음 / 그 밖 = 아무것도 안 함(다시 온 해제 · 보완 사본 · 품절 원문은 상태를 재고 있음으로 바꾸지 않는다 = 늦게 온 품절 사본이 아직 처리 안 한 해제를 지우지 않게). 기록 도중 실패 = 상태 그대로(재처리가 다시 재입고로 읽음 · 이미 쓴 고객은 7일 창). 판정 = `cafe24-restock-interest.ts` `recordRestockInterest`. 옛(2R ~ 3R) = 처리 끝난 전달 행의 순서(받은 시각 → 적재 시각)로 마지막 관측을 읽었다 → 보완 사본 · 재처리 순서에 따라 같은 재입고를 다시 알리거나(4R #2) 실제 재입고를 버렸다(4R #1). 그때 덧댄 `restockAlreadyHandled` · 처리 결과 `stale` · `deliveryMallId` 는 지움.
- 남는 한계(ponytail 주석): 품절 웹훅이 수신 · 보완 둘 다에서 품절 동안 처리되지 못하면(서버가 멈춘 사이 품절 → 재입고) 그 재입고를 못 본다. 상태 행이 없는 첫 관측(배포 직후 처음 보는 단위의 해제)은 장바구니 상한 = 원문 받은 시각. 상품 조회 실패 = 그 전달 실패 · 재처리(상태 그대로).

### 5-9. 개인정보 권한 관문 + 기존 회원 가져오기

- 권한: 승인되면 ENV `CAFE24_PRIVACY_SCOPE=1` 일 때만 `mall.read_privacy` · `mall.read_personal` 을 연결 권한에 더한다. 기존 연결 몰은 다시 동의.
- 판정 한 곳 `cafe24HasPrivacy(integration)` = 연동 행 권한 범위에 `read_privacy` — 가입 알림 · 가져오기 · 관심상품 API 가 같은 함수.
- 가져오기 `utils/cafe24-member-import.ts`: 권한이 있고 `meta.cafe24_member_import.finished_at` 이 없는 연동을 보완 워커(§5-10)가 회차마다 이어서 진행. `customersprivacy?sms=T&limit=1000&since_member_id=…` 끝까지 → `sms=F` 끝까지(커서 = `meta.cafe24_member_import`). 회원마다 `identifyCustomer`(source `cafe24` · 회원 열쇠 · 휴대폰 · 이름 · `joinedAt` = `created_date` · `smsOptIn` = 그 줄 · `consentAt` = 읽은 시각 · 분류코드 = 연동 행). 적재 = `mall-import.ts` `processImportItems` · 진행 표시 = `meta.first_import_started_at`(공용 키 · `isFirstImportRunning` 이 읽음).
- 옛 회원 = 가입 72시간 상한 밖이라 가입 여정 0(C14).
- 연동 카드 한 줄(`GET /api/cafe24/status` 의 `privacy` · `member_import` · 읽는 곳 = `cafe24MemberImportView`): 권한 없음 = 「가입 알림 · 광고 문자 동의는 카페24 개인정보 권한 승인 뒤 열려요」 / 시작 전 = 「기존 회원 가져오기를 곧 시작해요」 / 도는 중 = 「기존 회원을 가져오는 중이에요 · N명」 / 끝 = 「기존 회원 N명을 가져왔어요」.
- 가져오기 한 회차 = 최대 3쪽(3,000명) · 쪽마다 상태 저장 · 실패 0 으로 끝날 때만 `first_import_started_at` 을 지운다.
- **①가입 확인 · ⑤관심 재입고 · ⑥환불 재구매 셋이 이 권한에 달려 있다** — 승인 전에는 ② · ③ · ④ 셋만 나간다. Harold 일 = 개발사 고객지원 문의(문안 = 설계 승인 뒤 채팅).

### 5-10. 빠진 웹훅 보완 워커 — `utils/cafe24-webhook-reconcile-worker.ts` `reconcileCafe24WebhookLogs(integration)`

- 10분마다 카페24 active 연동마다 웹훅 로그 API(`since_log_id` = 연동 행 `meta.webhook_log_cursor`)로 새 로그를 읽는다.
- 로그마다 `request_body` 에 수신 라우트와 같은 키 함수(`cafe24-client.ts` `cafe24WebhookIdempotencyKey` = CT-85 · 전이 식별이 없는 원문(재고 · 일괄 주문 = `cafe24-order-signal.ts` `isCafe24BulkOrderBody` · 처리와 같은 판정)은 받은 시각 밀리초를 붙여 전달마다 다른 키 · 로그는 `requested_time` · ★Codex 구현 1R #6 · 2R #1 #3 — 같은 글자가 다른 전이일 수 있다(품절 → 해제가 다시 옴 · 같은 묶음의 취소 접수 → 취소 완료) · 같은 전이 한 번 = 처리 쪽(일괄 주문 = 지금 주문 조회 원문 · 신호 열쇠 · 원장 같은 상태 / 재고 = §5-8 재입고 한 번) · 수신 라우트가 받은 원문을 보완 워커가 한 번 더 넣는다(키가 받은 시각 ↔ 로그 시각으로 갈림 · 처리 쪽 판정이 거른다))를 적용해 `cdp_webhook_deliveries` 에 **행이 없으면** 수신 CT `deliverWebhookToCompanies` 에 넣는다 — 새 선택 칸 `observedAt` = 로그의 `requested_time` → 원문 `_observed_at`(§3 단계 3). 행이 있으면(받음 · 처리 중 · 실패) 건드리지 않는다 — 실패 행은 지금 재처리 워커 · 소진 경보 그대로.
- 직렬화가 달라 키가 어긋나 이미 처리한 원문을 한 번 더 넣어도 주문 적재 · 신호 · 동의 · 관심 기록이 모두 멱등이라 결과가 같다.
- 카페24 쪽 실패(`success` F)가 쌓이면 `sendSystemAlert`(자동 미수신 전에 안다).
- 같은 워커 회차가 §5-9 가져오기를 이어 간다(워커 하나).

### 5-11. 첫 구매 판정(옛 회원) — `journey-trigger-watcher.ts` `qualifyPurchaseTransition`

- F1 을 닫으면 카페24 결제가 처음으로 구매로 잡힌다. 연결 전 구매 이력은 한줄로에 없으므로 옛 회원의 다음 주문이 「이전 구매 없음 = 첫 구매」가 된다.
- 카페24 구매 속성에 `first_order`(원문 · 조회 값)를 싣는다. 판정 함수는 지금 고객마다 배치 행 중 **가장 이른 발생 시각 행**을 판정 기준으로 고른다(`enteredAt`) — 그 지도에 시각 대신 그 행을 담고, **그 행의** `first_order` 가 F 일 때만 「이전 구매 있음」으로 본다. 같은 배치의 다른 행(뒤 주문)의 F 는 보지 않는다(첫 주문 T · 둘째 주문 F 가 한 배치에 들어와도 첫 구매).
- **진입 행 = 판정 기준 행**: 이 함수가 고른 그 행의 사건 id · 속성 · 날짜를 배치의 진입 값(`eventIdByCustomer` · `propertiesByCustomer` · `dayByCustomer`)으로 덮어쓴다. 지금은 진입 값 = 플래너의 첫 등장 행 · 자격 = 가장 이른 발생 행으로 두 곳이 따로 정해, 도착이 뒤집힌 배치에서 첫 구매 실행이 둘째 주문 번호를 싣는다. 구매 전이 판정(첫 구매 · 휴면 복귀 · 주문 완료의 첫 구매 빼기 · 휴면 복귀 빼기)이 도는 여정만 · 그 밖 여정 = 플래너 값 그대로.
- 그 결과 F 고객은 첫 구매 여정에서 빠지고 「첫 구매 빼기」 주문 완료 여정에는 남는다 · 휴면 복귀는 직전 구매 날짜가 없으니 지금처럼 복귀 아님.
- `first_order` 를 싣는 몰은 카페24 뿐이라 다른 몰 · 매장 판정은 그대로.

### 5-12. 빠른 시작 세트(D4)

- 정보 알림 여정 화면 「카페24 주문 알림 세트」 카드: 여섯 여정을 꺼진 채로 만든다 — 가입 확인(가입 즉시 `custom_member_joined` · D6 · 알림톡) · 입금 안내(입금 대기 · 알림톡) · 결제 완료(결제 완료 · 알림톡) · 교환 절차 안내(반품 신청 · 알림톡) · 환불 재구매(환불 완료 · 7일 대기 · 문자) · 관심 고객 재입고(관심 재입고 · 문자).
- 알림톡 넷 = 템플릿 문안 초안을 등록 화면에 채움 · 문자 둘 = 문안 초안. 카페24 미연동 = 카드 잠금 사유.
- 서버 = `utils/journey-cafe24-set.ts` `createCafe24OrderSet` · `POST /api/ai/operator/journeys-cafe24-set`(AI 0 · 차감 0) · 저장 = 여정 행 CT `createJourneyFromTemplate` 하나(회신번호 기본값 · 트리거 판정 그대로). DB 시작 사건 목록이 새 트리거를 받기 전 = 503 `DB_MIGRATION_PENDING` · 같은 이름 · 같은 시작 사건의 보관 안 된 여정이 있으면 그 하나는 건너뜀(두 번 눌러도 여섯).
- 알림톡 칸 = 템플릿 코드 없음(카카오 승인 전) → 켜기 관문이 템플릿을 고를 때까지 막는다. 환불 재구매 문안 = `[혜택을 직접 적어 주세요]` · `[쇼핑몰 URL 입력]` 자리(켜기 전 판정 `PLACEHOLDER_UNEDITED` 가 고칠 때까지 막음) · 관심 재입고 문안 = `{{ event.product_name }}` · `{{ event.product_url }}`.
- 화면 = `Cafe24OrderSetCard.tsx`(정보 알림 여정 화면 · **몰 연동 행이 있는 회사에만 보임** = 몰 없는 회사 화면 변화 0) · 만든 알림톡 칸마다 [템플릿 등록] = 기존 등록 창(`AlimtalkTemplateFormV2`)에 이름 · 문안 · 발신 프로필을 채워 연다.

---

## 6. 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0

| 바뀌는 자리 | 닿나 | 근거 |
|---|---|---|
| 카페24 매핑 · 판정 · 펼치기 · 회원 동의 · 장바구니 `mall_id` | 아니오 | 카페24 연동 행이 있는 회사의 웹훅만 |
| 신호 기록 · 새 트리거 다섯 · 즉시 진입 | 아니오 | 그 트리거 여정을 켠 회사만 |
| `planCdpCursorBatch` 옵션 | 아니오 | 「주문마다」 계약 트리거만 · 그 밖 = 같은 동작 |
| 수신 CT `observedAt` · `_observed_at` | 아니오 | 보완 워커만 넘김 · 그 밖 호출부 = 지금 그대로(`created_at`) |
| 첫 구매 판정 `first_order` | 아니오 | 카페24 구매 행만 그 칸이 있다 |
| 구매 전이 여정의 진입 행 = 판정 기준 행 | 아니오 | 구매 전이 여정(자사몰 · 매장 구매)을 켠 회사만 · 한 배치에 같은 고객 구매가 둘 이상일 때만 값이 달라짐 |
| 실행기 진입 무효 관문의 `supersededBy` 갈래 | 아니오 | 계약에 `supersededBy` 가 있는 입금 대기 트리거 실행만 · 구매 진입 관문 = 지금 그대로 |
| 보완 워커 · 가져오기 · 관심 재입고 | 아니오 | 카페24 active 연동만 |
| 문자 렌더 `{{ event.* }}` 문맥 | 아니오 | 진입 사건 속성이 있는 실행만 문맥이 늘고, 그 변수를 쓰지 않는 문안의 결과 글자는 같다 |
| 켜기 전 판정 `EVENT_VARIABLE` | 아니오 | 문안에 `{{ event.` 가 있는 여정만(지금 저장 여정에 그 글자가 있으면 그 여정만 켜기 막힘) |
| 빠른 시작 카드 · 세트 주소 | 아니오 | 몰 연동 행이 있는 회사 화면에만 · 서버 = 카페24 연동 없으면 잠금 |
| 연동 카드 한 줄 · `/status` 두 칸 | 아니오 | 카페24 연결 카드에만 |
| 발송 보호 파일 다섯 | 0줄 | `campaigns.ts` · `spam-filter.ts` · `messageUtils.ts` · `results.ts` · `billing.ts` 를 고치지 않는다 |

---

## 7. 영향표(grep 1205 · 구현 첫 단계에 줄 번호로 다시 확인)

| 고치는 것 | 소비처 | 영향 |
|---|---|---|
| `cafe24OrderStatusOf` → 판정 CT 안으로 | `cafe24-client.ts:750` 1곳 · 시험 `mall-hardening-1027` · `mall-receivers-1004` | 코드표 기대값 그대로 |
| `custom_order_cancelled` 를 취소에만 | 읽는 곳 0(쓰기 = 카페24 · 아임웹 · 자체 몰) | 없음 |
| `processWebhookEvent` | `cdp-webhook-delivery.ts:215` · 어댑터 시그니처 그대로(새 인자 0) | 없음 |
| `deliverWebhookToCompanies` 선택 칸 `observedAt` | `routes/cafe24.ts` · `cdp.ts` · `imweb.ts` · `woocommerce.ts` 호출부 = 안 넘김 | 원문의 `_observed_at` 은 수신 CT 가 지움 · 그 밖 그대로 |
| `processClaimedDelivery` 받은 시각 | 수신 줄 · 재처리 워커 공용 | `_observed_at` 없는 행 = 지금 그대로 |
| `planCdpCursorBatch` `opts` | 감시기 두 문(`processPurchaseLedgerJourney` · `processCdpCursorJourney`) | 「주문마다」 트리거만 |
| `qualifyPurchaseTransition` | 감시기 두 문 · 즉시 진입 | `first_order` = 카페24 구매 행만 · 진입 값 덮어쓰기 = 구매 전이 판정 여정에서 같은 고객 구매가 한 배치에 둘 이상일 때(지금 = 첫 등장 행 · 바뀐 뒤 = 가장 이른 발생 행 = 자격과 같은 행) |
| `journey-executor.ts` 진입 무효 관문 | 모든 여정 실행의 칸 처리 머리 | `purchaseStream` 갈래 = 지금 그대로 · `supersededBy` 갈래 = 그 계약 트리거 실행만(다른 트리거 = 계약에 칸 없음 = 그 SQL 을 부르지 않음) |
| `runJourneyExecutorSoon` | 새 · 기존 5분 타이머 그대로 | 없음 |
| 회원 웹훅 동의 | `identifyCustomer` 동의 갈래(CT 그대로) | 카페24 고객의 동의가 「모름」 → 실제 값 |
| cart.added `mall_id` 속성 | `cart_add` 읽는 곳(장바구니 이탈 대상 · 진입 속성 · 퍼널) | 칸 하나 추가 · 읽는 쪽은 모르는 칸 무시 |
| 구매 속성 `first_order` · (F5) `order_no` · `product_name` | `purchaseEventProperties` · `validateProperties` | 크기 검사 안 |
| 트리거 다섯 | §5-4 파일 목록 | parity 시험 |
| `DEFAULT_SCOPE`(ENV) | `buildCafe24AuthorizeUrl` | ENV 없으면 지금 그대로 |

---

## 8. 계약 시험(구현 전에 쓴다 · 빨간불 확인 뒤 구현)

> 파일(1205 구현) = 단위 `packages/backend/src/utils/__tests__/c178-*.test.ts` · 실 PG `c178-cafe24-1205.pg.test.ts`(C7 · C10 · C11 · C12 · C13 · C16 · C17 = 덤프 스키마 사본에서 SQL 그대로 · `npm run test:pg`).
> Codex 구현 1R 회귀(1205) = 단위 #1 · #2(판정 `ledger` · 취소 신청 · 일괄 취소) · #3(event_code 없는 한 건 = 조회) · #6(재고 키 받은 분 · 보완 워커 같은 함수) / 실 PG #4(입금 전 → 결제 승격 `first_order` F · 뒤 원문에 없으면 유지) · #5(실제 `activateJourney` = 커서 = `approved_at`) · #7(재입고 뒤 장바구니 0) · #8(같은 번호 다른 몰 이름 0). Codex 구현 2R 회귀 = 단위 #1 #3(재고 · 일괄 주문 키 = 같은 글자 · 다른 시각 = 다른 키 · 같은 시각 = 같은 키) / 실 PG #1 #3(전달 표 UNIQUE = 같은 묶음 두 번 · 같은 분 재입고 두 번 = 행 둘 · 같은 시각 = 중복) · #3(처리 끝난 해제 뒤 다시 온 해제 = 0 · 품절이 끼면 새 재입고) · #2(진입 잠금 대기 중 도착한 사건 = 커서 뒤). Codex 구현 3R 회귀 = 단위(재고 확인 조회 한 번 · 반환 `{ stale, recorded }`) / 실 PG #1(늦게 보완된 품절 = 적재 순서로 판정 · 그 뒤 해제 = 새 재입고) · #2(품절 뒤 다시 온 옛 해제 = 지금 품절이면 문자 0 · 어댑터 `stale` · 그 뒤 실제 해제 = 새 재입고) · #3(켜는 문장 뒤 · 커서 문장 앞 도착 사건 = 첫 창 안). Codex 구현 4R 회귀 = 단위(지난번 재고 있음 + 해제 = 0 · 지금 품절 = 상태 품절 · 지난번 품절 + 지금 있음 = 재입고 뒤 상태 · 품절 사본은 재고 있음으로 바꾸지 않음 · 미전시 · 판매 중지 · 조회에 없음 = 재고 없음 · 기록 도중 실패 = 상태 그대로) / 실 PG #1(품절 중 옛 해제 · 품절 재처리가 재입고 뒤 · 실제 해제 = 한 번) · #2(정상 처리한 품절 · 해제의 보완 사본 = 0). Codex 구현 5R 회귀 = 단위(옛 사본이 깨움 = 재입고 시각 지금 · 지난번 재고 없음 뒤 받은 원문 = 받은 시각 · 품목 단위 상태 · 품목 미전시 · 판매 중지 · 조회에 없음 = 없음 · 재고 미사용 = 있음) / 실 PG #1(옛 해제 사본이 실제 해제보다 먼저 = 그 사이 담은 고객 포함 · 뒤따른 해제 0) · #2(상품은 판매 가능 · 한 품목 품절 → 해제 = 재입고 한 번 · 품목 속성). Codex 구현 6R 회귀 = 단위(장바구니 상한 = 재고 없음을 처음 본 때 · 받은 시각 15분 전 · 9분 전 · 지금 모두 같은 값 · 발생 시각 · 7일 창 · 30일 기준 = 지금 · 상태 행 없음 = 받은 시각) / 실 PG #1(품목 품절 뒤 다른 품목을 담은 고객 · 새 시각 재전송이 먼저든 원본이 먼저든 같은 고객 한 번) · #2(같은 재입고의 90075 · 90150 어느 쪽이 먼저든 재입고 뒤 담은 고객 0) · 30일(20일 전 품절을 봄 · 45일 전 장바구니 0 · 25일 전 장바구니 = 재입고). Codex 구현 7R 회귀 = 단위(재고 없음을 볼 때마다 이미 품절이어도 seen_at 갱신 · 그 값 = 조회 직전 시각) / 실 PG #1(품절 → 못 본 짧은 재입고 사이 담음 → 다시 품절을 봄 → 재입고 = 그 고객). Codex 구현 8R 회귀 = 단위(품목 = seen_at 은 상품 조회 뒤 · 품목 조회 직전 · 상품 판매 불가 = 상품 조회 직전 · 품목 조회 0). 7R #3(다른 품목을 담은 고객) = 장바구니 원문에 품목이 없어 상품 단위가 설계(6R 에 적은 「다른 품목 제외」 문장이 실제와 달라 고침). #9(세트 만들기 도중 DB 연결 끊김 = 칸 없는 초안) = 요청 중 연결 끊김이 있어야 생기는 경우 · 칸 0 여정은 켜기 관문이 막음(`journey-builder.ts` 「step이 없는 여정은 활성화할 수 없습니다」) → 고치지 않음.

| # | 시험 | 기대(독립 출처 = 1-2 카페24 샘플 · 코드표) |
|---|---|---|
| C1 | 90023 `event_code` create_order · `paid` T · card | status paid · [paid] · `purchase` 1 · `custom_order_paid` 1 |
| C2 | 90023 `paid` F · cash / icash / card / cash 인데 상세 조회 `paid` T / cash 인데 상세 조회 `canceled` T | [deposit_pending] / [deposit_pending] / [] / [paid] / [] |
| C3 | 90025 `paid_order` · 90024 배송 `paid` T(앞서 결제 신호 없음) | [paid] · [] |
| C4 | 90027 `return_order_request` · `withdraw` F / T | [return_requested] / [] |
| C5 | 90029 `refund_order`(환불 기록 1건) / `unrefund_order`(앞서 신호를 남긴 기록뿐) / 90026 `cancel_order` | refunded 1 · cancelled 0 / 신호 0 / cancelled 1 · refunded 0 |
| C6 | 90073 쉼표 둘: 주문1 = 환불 기록 T(환불완료일 = 받은 시각 1시간 전) / 주문2 = 품목 R40(연동 전 환불 · 환불완료일 30일 전) + 품목 R41(환불 기록 없음) / 환불 기록 501건(두 페이지 · 경계에 같은 주문 기록) / 둘째 페이지 실패 | 주문 조회 1번 · 환불 조회 1번 · 주문1 refunded 1(`refund_amount` = 기록 금액) · 주문2 0 / 신호 501 · 같은 `refund_code` 2행 0 / 전달 실패(재처리 대상) · 재처리 뒤 신호 합 = 기록 수 |
| C7 | 같은 주문 같은 신호 두 번 | 신호 1행 |
| C8 | 기존 자사몰 구매 여정 알림톡 `#{주문번호}` ← `@@order_no@@` | 빈 칸 아님(F5) |
| C9 | 트리거 다섯 = 카탈로그 · 커서 · 계약 1:1 | parity 통과 |
| C10 | 신호 커밋 직후 즉시 진입 | 그 호출 안에서 진입 1(1분 지연 없음) · 같은 사건을 정기 회차가 동시에 읽어도 진입 1 |
| C11 | 한 배치 순서 A1 · A2 · B1(A 입금 대기 주문 둘 · B 하나) / A 결제 완료 둘 / A2 보류 중 A2 주문의 결제 신호가 들어옴 | 이번 회차 A1 · B1 진입 · 커서 = A1 뒤 · A1 실행이 끝난 다음 회차 A2 진입 = 합 3 / 2 / A2 진입하되 발송 0(실행 `ended` · `order_superseded`) · 열린 실행이 있는 고객 C 의 사건 뒤 D 의 사건 = D 이번 회차 진입 |
| C12 | 막힌 실행이 들어온 지 10분 지남 / 환불 재구매 7일 대기 중 같은 고객 다른 환불 · 다른 고객 환불 | 보류 안 함 · 그 주문 안내 따로 진입 · 커서 지나감 / 진입 0 · 다른 고객 진입 1(계약 최솟값 7일) |
| C13 | 보완: 행 있는 원문 / 행 없는 원문 / 3일 지난 `requested_time` | 0 / 1 / 진입 0 |
| C14 | 보완으로 들어온 옛 `sms` T(그 뒤 철회가 저장됨) | 동의 그대로 false |
| C15 | 90032 `sms` T / F / 칸 없음 | true / false / 모름 |
| C16 | 회원 가져오기: 옛 가입일 · 같은 회원 두 번 | 가입 여정 0 · 고객 1행 · 동의 = 그 줄 |
| C17 | 관심 재입고: 이 몰 장바구니 30일 · 그 뒤 주문 / 다른 몰 같은 상품번호 / `mall_id` 없는 옛 행(연동 1개 · 2개) / 7일 안 두 번째 | 1 / 0 / 0 / 1 · 0 / 0 |
| C18 | 90075 품절 · 90150 `sold_out_by_current_shop` T · 3일 지난 받은 시각 | 0 · 0 · 0 |
| C19 | 관심 재입고 · 광고 동의 없는 고객 | 문자 0 |
| C20 | 카페24 구매 `first_order` F · 이전 구매 없음 / 같은 고객 T(먼저 발생) · F(나중 발생)가 한 배치 · 도착은 F 먼저 | 첫 구매 여정 진입 0 / 1 · 그 실행의 진입 표식 사건 id · 진입 속성 `order_id` = T 의 값 |
| C21 | 카페24 연동 없는 회사의 새 트리거 · 빠른 시작 카드 | 잠금 · 진입 0 |
| C22 | 「주문마다」 트리거 여정에 대기 칸 | 활성화 거절 |
| C23 | `order_date` 10일 전 주문의 90027 반품 신청 · 90029 환불(받은 시각 = 지금 · 환불 기록 `refund_date` = 지금) | 반품 신청 발생 시각 = 받은 시각 · 환불 발생 시각 = 그 기록의 `refund_date` · 즉시 진입 1 · 1 |
| C25 | 입금 대기 실행이 들어간 뒤 관문 조회 전에 같은 주문의 결제 신호 · 취소 신호가 저장됨 / 다른 주문의 결제 신호 / 구매 트리거 여정 실행 | 발송 0 · `order_superseded` / 발송 1 / 진입 무효 관문 = 지금 구매 갈래만 |
| C26 | 90032 새 회원 · 같은 원문 다시 · 비회원으로 먼저 있던 번호의 가입 · 같은 회원 90080 / 켜진 가입 즉시 여정(알림톡 칸) / 같은 고객의 두 몰 가입 사건을 정기 회차가 함께 읽음 | 가입 사건 1 · 0 · 1 · 0 / 둘 다 진입 · 첫 칸 시각 = 지금(다음 날 아침 아님) / 첫 사건 진입 · 둘째 보류 → 첫 실행이 끝난 다음 회차에 둘째 진입 |
| C24 | 같은 주문 부분 환불: 어제 기록 X(신호 남김) · 오늘 기록 Y / X 미기록(웹훅 놓침 · 끝난 지 24시간) · 오늘 Y / 연동(`connected_at`) 전에 끝난 기록 Z + 연동 뒤 기록 W / 같은 고객 환불 둘이 다른 배치 | 오늘 신호 1(`refund_code` Y · Y 금액) / 신호 2 · X 발생 시각 = X `refund_date` · 진입 1(X 속성) / W 만 신호 1 / 진입 1 |

실 PG 시험: C7 · C10 · C11 · C12 · C13 · C16 · C17 · C26.

---

## 9. DDL · ENV · 배포

- **DDL 1 = C178-DDL-1 시작 사건 CHECK 교체**(설계 때 「DDL 0」 이라 적었으나 새 트리거 다섯은 `journeys_trigger_event_registered` 가 받아야 저장된다 · 레지스트리와 CHECK 는 같은 집합 = SCHEMA §journeys). 18값 → 24값(`custom_order_paid` · `custom_order_deposit_pending` · `custom_order_return_requested` · `custom_order_refunded` · `custom_restock_interest` · `custom_member_joined`(D6) 추가 · 이름 그대로). 방식 = 1020 과 같음(배포 · reload 뒤 · 한 트랜잭션 DROP → ADD · `lock_timeout` 1s). 실행 전에 서버의 지금 `pg_get_constraintdef` 를 받아 18값과 같은지 대조한다. 그 전 = 세트 만들기 · 새 트리거 여정 저장 503(`dbAcceptsTriggerEvent` · 고객 화면 = 준비 중 문장 · 기존 여정 · 웹훅 신호 기록 영향 0).
  - 값: 'customer.created','purchase.first','cdp.purchase','purchase.product','customer.dormant','customer.dormant_return','customer.cycle_lapsed','customer.grade_changed','customer.birthday_approaching','customer.points_expiring','cdp.cart_abandon','custom_order_shipped','cdp.browse_no_purchase','custom_order_paid','custom_order_deposit_pending','custom_order_return_requested','custom_order_refunded','custom_restock_interest','custom_member_joined','cdp.reservation_created','reservation.visit_dn','reservation.visit_done','custom','journey.after'
- **DDL 2 = C178-DDL-2 표 `cafe24_stock_states` 신설**(★Codex 구현 4R · 5R · 회사 · 몰 · 상품 · 품목 = 지난번에 본 재고와 그때 · 배포 앞 · 옛 코드는 읽지 않음 · 원장 C178-DDL-2).
- 그 밖 컬럼 · 테이블 추가 0. 코드가 읽는 기존 칸 `company_integrations.connected_at` · `meta` · `scope` · `status` = Harold `information_schema` 실측 1205(§1-1). 연동 meta 키 `webhook_log_cursor` · `cafe24_member_import` = `status/SCHEMA.md` company_integrations.meta 절 등재(`first_import_started_at` = 공용 키).
- ENV `CAFE24_PRIVACY_SCOPE`(승인 뒤 1 · 없으면 연결 권한 지금 그대로).
- 배포 = 원장 C178-DDL-2(배포 앞) → C178-H1(백엔드 · 프론트) → C178-DDL-1(배포 뒤).

---

## 10. 바깥 일(코드 밖 · 누가)

| 일 | 누가 | 언제 |
|---|---|---|
| 카페24 개인정보 권한 문의(① · ⑤ · ⑥ 의 관문) | Harold(문안 = 채팅) | 설계 승인 뒤 바로 |
| 카페24 앱 웹훅 구독 추가 90027 · 90072 · 90073 · 90075 · 90150(권한 승인 뒤 90032 · 90080) | Harold | 배포 뒤 |
| 이스트엔드 카페24 앱 설치 · 권한 승인 뒤 다시 동의 | 이스트엔드 | 배포 뒤 |
| 발신 프로필 · 알림톡 템플릿 넷 → 카카오 검수 | 이스트엔드 · 우리 직원 | 배포와 함께(U5) |
| 080 수신거부 번호(광고 문자 둘) | 이스트엔드 · 우리 직원 | 광고 문자 여정 켜기 전 |
| 첫 실주문 · 첫 품절 해제 원문 칸 확인(U1 · U3) | Harold 서버 명령 1 | 첫 주문 · 첫 재입고 |
| 넘겨받는 날 카페24 기본 알림 중 가입 · 입금 · 주문 · 결제 · 반품 안내 끄기(재입고 알림은 켠 채) | 이스트엔드 | 우리 여정을 켜는 같은 시각 |

---

## 11. 직원 시트(동작 · 볼 결과만)

| # | 동작 | 볼 결과 |
|---|---|---|
| S1 | 시험 몰 카드 주문 1건 | 1분 안팎 「주문 · 결제 완료」 알림톡 1통 · 주문번호 · 상품명 · 금액 |
| S2 | 무통장 주문 1건 · 가상계좌 주문 1건 | 각각 「입금 안내」 · 은행 이름 · 계좌 · 예금주 · 입금자명 · 금액 |
| S3 | S2 무통장 주문 입금 확인 처리 | 「결제 완료」 1통 |
| S4 | 같은 회원으로 1분 안에 무통장 주문 2건 | 「입금 안내」 2통(주문번호 각각) |
| S5 | 배송 뒤 반품 신청 | 「교환 절차 안내」 |
| S6 | 수신동의 회원 주문 → 환불 완료 / 다른 주문 취소만 / 관리자 화면에서 환불 여러 건 한꺼번에 | 대기 뒤 재구매 문자 / 안 옴 / 각 고객 재구매 문자 |
| S7 | 수신동의 회원으로 품절 상품 장바구니 → 재고 1 | 관심 재입고 문자 1통 · 다시 0 → 1 해도 7일 안 안 옴 |
| S8 | 수신거부 회원으로 S7 | 0 |
| S9 | 신규 회원 가입 | 1분 안팎 「가입 확인」 알림톡 1통(다음 날 아침 아님) |
| S12 | 비회원으로 주문한 적 있는 번호로 회원 가입 | 「가입 확인」 알림톡 1통 |
| S10 | 같은 주문 웹훅 재발송 | 추가 0 |
| S11 | 연결 전부터 구매하던 회원으로 주문 | 첫 구매 여정 문자 0 · 결제 완료 알림톡 1 |

---

## 12. Harold 결정

| # | 결정 | 상태 |
|---|---|---|
| D1 | 재입고 = 카페24 기본 신청 알림 그대로 + 한줄로 관심 고객 재입고 문자 | 결정 1205 |
| D2 | (재입고 신청 번호 확인 문자) | D1 로 없어짐 |
| D3 | 즉시 진입 | 결정 1205 |
| D4 | 카페24 주문 알림 빠른 시작 세트 | 결정 1205 |
| D5 | 카페24 연결 때 기존 회원 가져오기(동의 포함 · 개인정보 권한이 있을 때) | 결정 1205(가져온다) |
| D6 | 가입 확인 = 카페24 가입만 즉시(새 사건 트리거 · 기존 신규 가입 하루 묶음은 그대로) | 결정 1205(「구현 시작」) |

추가 과제(기록만): 몰 어댑터 능력표(`provider-registry.ts` `ProviderCapabilities`)에 보내는 사건 목록 칸 → 여정 트리거 관문 = 「연결된 몰 중 이 사건을 보내는 어댑터가 있는가」 하나(지금 C178 은 `hasCafe24Mall` 직접 · 1205 Harold 질문 「통합 자사몰 CT」). 카페24 과거 주문 가져오기(구매 횟수 · 금액 이력 · 고도몰 · 우커머스는 있음) — 없으면 카페24 고객의 구매 횟수는 연결 뒤부터 센다(첫 구매 여정 오발은 §5-11 이 막는다).
