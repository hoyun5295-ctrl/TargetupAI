# 자사몰 연동 (CDP Integrations) — SoT

> **소유 문서.** 자사몰 커넥터·CDP 파이프라인의 인증 방식·엔드포인트·코드 위치·연동 흐름·실측 상태를 한 곳에 모은다.
> provider별 인증이 제각각(OAuth / client_credentials+bcrypt / Basic / 폴링키 / webhook)이라, 이 문서 없으면 매번 코드를 다시 뜯어야 한다.
> 코드가 진실 — 이 문서와 코드가 다르면 코드가 맞다. 변경 시 이 문서 갱신.
> 최종 갱신 2026-07-06 (네이버·메이크샵 신규 구현 + 전 provider 실측 확정) · 카페24 카드 2026-12-05(C178 · 운영 상세 피더 = [docs/FEATURE-CAFE24.md](../docs/FEATURE-CAFE24.md)).

---

## 1) 한눈에 — provider 매트릭스

| Provider | 인증 방식 | connectMethod | 토큰 수명 | IP 등록 | 데이터 수신 | 실측 상태(2026-07-06) |
|----------|-----------|---------------|-----------|---------|-------------|----------------------|
| 카페24 | OAuth authorization_code | oauth | 2h / refresh 14d | 불요 | webhook + admin API | 연동 행 active 1 · 몰 데이터 없음(1205) · 상세 = [FEATURE-CAFE24.md](../docs/FEATURE-CAFE24.md) |
| 네이버 스마트스토어 | client_credentials + **bcrypt 서명** | polling | 3h / refresh 없음 | **필수(화이트리스트)** | 주문 조회(polling) | ★ active (한줄로AI, 토큰 실측) |
| 메이크샵 | client_credentials + **Basic 헤더** | polling | **5분** / refresh 없음 | 불요(실측) | 회원·주문 조회(polling) | ★ active (gyunoo83, 토큰+회원 실측) |
| 고도몰 | 폴링 키 (partner_key + 몰별 key) | polling | 없음(키) | 불요 | 주문 조회(**30분 주기 수집** — 0810 신설) | ★ active (godo, 키 검증 — 연동 테스트용, 실주문 없음) |
| 아임웹 | OAuth authorization_code | oauth | 2h / refresh 90d | 불요 | webhook + admin API | 코드완료 · **앱 승인(0719)** · 스토어 등록·실측 잔여 |
| 자체 호스팅(custom) | webhook (HMAC-SHA256) | webhook | 없음 | 불요 | webhook 수신 | ★ active (self, 2개 회사) |
| **우커머스(워드프레스)** | **앱 인증(`/wc-auth/v1/authorize` · 관리자 승인 1클릭 → 키 자동 전달 · 웹훅 여섯(주문 셋 · 회원 셋) REST 자동 생성)** · 직접 입력(REST 키 Basic 헤더) 병행 · 기본 웹훅(HMAC-SHA256 · secret 은 우리 발급) · 플러그인 zip(선택 · 스크립트·회원 식별·수신동의 노출) | polling | 없음(키) | 불요 | **30분 주기 수집(modified_after) + 웹훅 수신** · Store API 상품(공개) | W1~W7 배포완료 0914 · **① 1클릭·② 플러그인 배포완료 0914(2)**(plugin.zip 200 · restart 690) · 실측 = 운영 첫 승인 1건(일본이모 4몰 · 몰 관리자 승인 필요) |
| ~~가비아(퍼스트몰)~~ | — | — | — | — | — | **2026-07-06 제거 — 자체호스팅 흡수(§5)** |

> **인증 3계열**: ① OAuth 리다이렉트(카페24·아임웹) ② client_credentials 자격입력·polling(네이버·메이크샵·고도몰) ③ webhook 수신(custom). 같은 client_credentials여도 서명 방식(bcrypt vs Basic)·토큰 수명(3h vs 5분)·IP 정책이 provider마다 다르다 — 추측 금지, 이 표가 실측 확정값.

---

## 2) CDP 공통 파이프라인 (모든 provider 공유)

provider 어댑터는 수신·조회한 데이터를 아래 3개 CT 함수로만 CDP에 적재한다. provider별 필드명을 이 3함수 입력 스펙에 맞춰 매핑하는 게 연동의 핵심.

### identifyCustomer (`utils/cdp-identity.ts`)
- 입력: source, externalId, email, phone, name, birthDate, gender, grade, address, customFields, smsOptIn
- 매칭 우선순위: ① (company_id, source, external_id) 기존 link → ② (company_id, email) → ③ (company_id, phone 정규화) → ④ 모두 미매칭이면 신규 INSERT
- 쓰는 테이블: `customers` + `cdp_identity_links`(company_id, source, external_id, customer_id, last_seen_at)

### syncOrder (`utils/cdp-orders.ts`)
- 입력: source, orderId, externalId(+email/phone/name), status, totalAmount, itemCount, items[], orderedAt, currency
- 동작: identifyCustomer 위임(고객·link 보장) → customers.recent_purchase_date/total_purchase_amount/purchase_count 갱신 → cdp_events 'purchase' 기록
- 매출 멱등(CT-86): status completed/paid는 `revenue_applied` 마커로 1회만 RFM 반영 / cancelled/refunded는 `revenue_reversed`로 1회만 차감 (이중 반영 차단)
- 쓰는 테이블: `customers`, `cdp_identity_links`, `cdp_events`

### trackEvent (`utils/cdp-events.ts`)
- 입력: source, eventName(표준 or 'custom_*'), externalId/anonymousId, properties(max 10KB), occurredAt
- 표준 이벤트: page_view · cart_add/remove/view · checkout_start/complete · purchase · wishlist_add/remove · product_view · search · message_click
- 쓰는 테이블: `cdp_events`(customer_id 자동 연결, 비회원은 anonymous link)

### Webhook 멱등 (`utils/cdp-idempotency.ts`)
- 저장소 `cdp_webhook_deliveries`(company_id, source, idempotency_key UNIQUE). received → processed/failed/duplicate.
- INSERT CONFLICT DO NOTHING로 중복 수신 차단. (updated_at 컬럼 없음 — 포함 시 500, 2026-06-10 교훈)

### IProviderAdapter 인터페이스 (`utils/provider-registry.ts`)
필수 8 메서드: `buildAuthorizeUrl` · `exchangeCode` · `refreshToken` · `verifyWebhookSignature` · `processWebhookEvent`(identify/order/event 호출 지점) · `extractMallIdFromWebhook` · `extractEventFromWebhook` · `buildIdempotencyKey`.
polling/webhook 전용 provider는 OAuth 메서드를 throw, webhook 없는 provider는 verify/process를 no-op으로 구현.
등록: `register-providers.ts` registerAllProviders() → registry Map → listProvidersForUI().

---

## 3) Provider별 상세

### 카페24 (OAuth)
- **코드**: `utils/cafe24-client.ts`, `routes/cafe24.ts`(+ callbackRouter), `utils/cafe24-install-state.ts`
- **인증**: authorization_code. authorize `https://{mall_id}.cafe24api.com/api/v2/oauth/authorize` · token `.../oauth/token` · API base `.../api/v2/admin/...`. 토큰 2h / refresh 14d.
- **엔드포인트**: GET `/api/cafe24/oauth/authorize?mall_id=` → callback → status → disconnect / POST `/api/cafe24/webhook`
- **연동 흐름**: mall_id 입력 → 한줄로 공식 앱 OAuth(또는 BYO 자격) → 동의 → 토큰. 카페24 앱스토어 설치 랜딩 `hanjul.ai/cafe24/launch`.
- **CDP 매핑**(processWebhookEvent): customer.created/updated→identify(+ 90032 가입 = custom_member_joined) / 주문 다섯 갈래(created · updated · cancelled · refunded · returned)→handleCafe24Order(원장 + 신호 사건 custom_order_*) / product.stock→관심 재입고 / cart.added→trackEvent(cart_add · mall_id) — ★1205 C178 이후 상세는 피더로
- **운영 상세(피더)**: 개발자센터 화면 경로 · 웹훅 구독 10 · 받은 뒤 처리 소유 함수 · 워커 · 개인정보 권한 · [test] 시험 절차 · 남은 일 = [docs/FEATURE-CAFE24.md](../docs/FEATURE-CAFE24.md)
- **webhook 인증**: X-API-Key 헤더(실측) 또는 HMAC-SHA256(구형). 멱등 = event_no + 본문 해시.

### 네이버 스마트스토어 (client_credentials + bcrypt) — ★ 2026-07-06 신규
- **코드**: `utils/naver-commerce-client.ts`, `utils/naver-commerce-signature-core.ts`(서명 순수 CT + vitest), `routes/naver-commerce.ts`
- **인증**: client_credentials. token `POST https://api.commerce.naver.com/external/v1/oauth2/token` (form) — client_id·timestamp(ms,5분)·grant_type=client_credentials·`client_secret_sign=Base64(bcrypt(client_id+"_"+ts, client_secret))`·type=SELF. 응답 `{data:{access_token,expires_in:10800}}`. **refresh 없음** — 만료 30분 전 재발급(저장 자격). **IP 화이트리스트 필수**(서버 egress IP를 API센터 앱에 등록 — IP는 코드/화면 비노출, 담당자 개별 안내).
- **엔드포인트**: POST `/api/makeshop`... 아니라 → POST `/api/naver-commerce/connect`(자격+store_id 검증형) · GET status · GET `/orders/preview` · DELETE disconnect. **OAuth authorize/callback 없음(2026-07-06 폐기)**.
- **주문 조회**: `/pay-order/seller/product-orders/last-changed-statuses`(증분) → `/product-orders/query`(구매자 성명·휴대폰). API 그룹 "주문 판매자" 필요.
- **CDP 매핑**: preview는 raw 반환(스키마 실측 후 매핑 확정 — ⛔ 추측 금지). 컴플라이언스: 정보성 즉시/광고성 별도 수신동의.

### 메이크샵 (client_credentials + Basic) — ★ 2026-07-06 신규
- **코드**: `utils/makeshop-client.ts`, `routes/makeshop.ts`
- **인증**: client_credentials + Basic. token `POST https://connect.makeshop.co.kr/oauth/token` — `Authorization: Basic base64(client_id:client_secret)` + form `grant_type=client_credentials&shop_uid={상점ID}`. 응답 `{data:{access_token,expires_in:300}}`. **토큰 5분** — 재발급 마진 1분(저장 자격). **IP 화이트리스트 아님**(실측). 제한 shop_uid+IP 1분 5회.
- **엔드포인트**: POST `/api/makeshop/connect`(자격+shop_uid 검증형) · GET status · GET `/preview?days=` · DELETE disconnect. webhook 없음(polling).
- **데이터 API**(Bearer, base `connect.makeshop.co.kr/api/v1/:shopId`): 회원 `GET /user`(hname·mobile·**sms_receive**·grade·birth_day·email·order_count) · 주문 `GET /order/2`(sender·mobile·pay_price·product[]). 조회 30일·limit 5000.
- **강점**: 회원 조회에 sms_receive(SMS 수신동의)가 있어 광고 발송 대상을 원천에서 가려냄(네이버엔 없음).
- **CDP 매핑**: preview raw 반환 → 실데이터 스키마 확정 후 identify/syncOrder 후속(테스트몰 회원 0건이라 미확정).
- **레거시 주의**: openapi.makeshop.co.kr(Shopkey/Licensekey 헤더 방식)은 별개 구식 — 우리는 신규 파트너센터(connect.makeshop.co.kr) 방식.

### 고도몰 (폴링 키)
- **코드**: `utils/godo-client.ts`, `utils/godo-parse.ts`(XML 순수 파서), `utils/godo-adapter.ts`, `routes/godo.ts`
- **인증**: partner_key(env `GODO_PARTNER_KEY`, 제휴사=팝폰) + key(몰별 사용자키, 입력값 meta 저장). API `POST https://openhub.godo.co.kr/godomall5/order/Order_Search.php`(form). 토큰 개념 없음.
- **엔드포인트**: POST `/api/godo/credentials`(키 저장) · POST `/api/godo/connect`(1콜 검증 → 90일 백필) · status · disconnect. webhook 없음(polling).
- **CDP 매핑**(backfillGodoOrders): 각 주문 → identify(수신동의 시)+syncOrder. 멱등 = order_id.
- **★2026-08-10 주기 수집 신설**(`utils/godo-sync-worker.ts`, 30분): 연결 뒤에도 새 주문이 들어오게 하는 유일한 경로다 — 그전에는 `/connect` 백필 1회가 전부였고 이후 주문은 재연결 전까지 안 들어왔다. 창은 `last_synced_at`(없으면 `connected_at`) 기준 최소 2일·**최대 90일 = 연결 백필과 같은 깊이**(얕으면 공백이 조용히 잊힌다). 실패는 `status`를 안 바꾸고 `meta.godo_sync_error`에만 남긴다. `/status`가 `lastSyncedAt`·`syncError`를 함께 준다. 경위 = [FEATURE-CDP-INTEGRATION.md](../docs/FEATURE-CDP-INTEGRATION.md) §2-8·§6-3
- **⛔ 소급 적재 가드**: 늦게 들어온 과거 주문이 여정 구매 트리거로 발화하지 않도록 자사몰 이벤트 문에도 발생 시각 창(3일)이 걸려 있다(`journey-target-extractor`). 수집 주기를 바꾸거나 백필 깊이를 늘릴 때 이 창을 함께 본다.

### 아임웹 (OAuth)
- **★2026-07-19 앱 심사 승인 완료** (파트너센터 "한줄로AI" = 승인 됨). **승인 ≠ 앱스토어 출시** — 출시는 콘텐츠를 integration_squad@imweb.me로 제출하는 별도 단계(0719 제출 완료·회신 대기). 몰의 앱 추가 진입점 = **결제·앱스토어 페이지**(동의 시 서비스 URL로 `?siteCode=S...` 리다이렉트). 사이트 관리자 "외부 서비스 연동(API) = Rest API V2"는 사방넷·플레이오토용 **구형 별개 계열** — 우리 앱이 거기 없는 것이 정상.
- **사전 점검 통과(0719)**: env 4키 설정 확인 · redirect 등록값 일치 · authorize 401·callback 400(백엔드 도달 = app.hanjul.ai `/api/*` 라우팅 정상). **실측 미검증 3건(리허설로 확정)**: token 본문 JSON vs form-urlencoded · webhook 인증 토큰 헤더명 · integration-complete의 site-info scope 요구 여부. 제출물·문구 SoT = docs/imweb-appstore/.
- **코드**: `utils/imweb-client.ts`, `routes/imweb.ts`(+ callbackRouter)
- **인증**: authorization_code. authorize `https://openapi.imweb.me/oauth2/authorize`(camelCase 파라미터 + siteCode 필수) · token `.../oauth2/token`(JSON 본문) · API base `https://openapi.imweb.me`. 토큰 2h / refresh 90d. **integration-complete PATCH가 OAuth 직후 필수**(안 하면 다른 API 차단).
- **엔드포인트**: GET `/api/imweb/oauth/authorize?site_code=` → callback(+integration-complete) → status → disconnect(+integration-cancellation) / POST `/api/imweb/webhook`. webhook 인증 = 공유 토큰 헤더(env `IMWEB_WEBHOOK_SECRET`).
- **CDP 매핑**: END_USER_SIGN_UP/UPDATE/GRADE_UPDATE→identify / ORDER_CREATE/DEPOSIT_COMPLETE→syncOrder / CANCEL/RETURN/REFUND→trackEvent / CART_ADD→trackEvent / SHIPPING→trackEvent.

### 자체 호스팅(custom)
- **코드**: `utils/custom-self-hosted-adapter.ts`, `routes/cdp.ts`(custom webhook receiver)
- **인증**: webhook. secret 발급 POST `/api/cdp/custom/issue-secret`(인증). 수신 POST `/api/cdp/webhook/custom` — 헤더 `X-Hanjullo-Company-Id`·`X-Hanjullo-Event`·`X-Hanjullo-Signature`(HMAC-SHA256 hex/base64). Body `{event, resource}`.
- **CDP 매핑**: customer.created/updated→identify / order.created/updated→syncOrder / order.cancelled/refunded→syncOrder+trackEvent.

---

### 우커머스(워드프레스 · REST 키 + 기본 웹훅) — ★ 2026-09-14 신규
- **설계서·착수 원장**: [2026-09-14-woocommerce-integration-design.md](../docs/2026-09-14-woocommerce-integration-design.md)(불변 9 · 매핑 계약 · W1~W8 · 미검증 · 고객사 후속). 0704 "자체호스팅 웹훅 흡수"를 뒤집음(우커머스 기본 웹훅은 우리 표준 헤더·본문이 아니라 그대로 안 붙는다).
- **코드**: `utils/woocommerce-core.ts`(순수 매핑) · `utils/woocommerce-client.ts`(REST·백필·주기 수집·Store API) · `utils/woocommerce-adapter.ts` · `utils/woocommerce-sync-worker.ts` · `routes/woocommerce.ts`
- **인증**: 몰별 consumer key/secret(고객사가 우커머스 관리자 → 설정 → 고급 → REST API 에서 읽기 권한 발급) → `company_integrations.meta`(woo_consumer_key · woo_consumer_secret · woo_consent_meta_key · woo_site_url). HTTPS Basic 헤더만(쿼리스트링 인증 금지) · 리다이렉트 0 · 기준 주소 = 저장 몰 주소.
- **행 = 몰 1개**(mall_id = 호스트 · www 제거 · UNIQUE(company_id, provider, mall_id)) · externalId·orderId = `{mall}:{id}`(워드프레스 id 는 몰마다 겹친다) · webhook_secret = 우리 발급 64 hex.
- **엔드포인트**: POST `/api/woocommerce/webhook/:mallId`(공개 · rawBody 서명 · 후보 행마다 대조 · 미연동 200 무시 · 서명 실패 401 · 주제 없음 200) · POST `/credentials`(저장 = pending · secret 1회 응답) · POST `/connect`(검증 1콜 → active → 회원·주문 90일 백필) · POST `/rotate-secret` · GET `/status`(몰 목록) · DELETE `/disconnect?mall_id=`
- **CDP 매핑**: 상태 processing → paid · completed → completed · cancelled/refunded 그대로 · 표에 없는 몰 고유 상태 = 결제 완료 시각 있음 + 환불 기록 없음 + 이행 중 이름일 때만 paid · 아니면 pending(★1001 · 설계서 §8 불변 15). 수신동의 = 고객사가 폼에 적은 meta_data 키(회원·주문 어느 쪽이든) → `parseConsentValue`. 회원은 email·phone 둘 다 없으면 적재 안 함.
- **주기 수집**: `woocommerce-sync-worker`(30분 · REST 키 있는 몰만 · modified_after + after 90일 + dates_are_gmt · 상한 50쪽 · 겹침 12시간 · 실패 = `meta.woo_sync_error` 만 · 커서 전진은 성공 1곳). 웹훅 전용 몰은 첫 웹훅 서명 통과가 연결 신호.
- **★1001 전수점검(설계서 §8)**: 몰 식별자는 처음 것 그대로 · 다른 주소는 서명 검증된 웹훅 본문이 증명(`meta.woo_seen_hosts` · 한 회사 안에서 호스트 하나는 한 행에만 · 저장·기록은 회사 단위 잠금) · 인증 호출의 3xx 는 인정된 호스트로만 한 번 따라가 `meta.woo_rest_origin` 으로 굳힘 · 주기 워커가 웹훅 여섯 점검(꺼진 것 다시 켬 · ★1229 C221 = 웹훅이 100개를 넘는 몰은 우리 이름 「한줄로」로 찾아 빠진 주제를 만든다 · 이로이로도쿄 51,325개 실측) · 해석 규칙 판(`woo_backfill.order_rule`)이 낮은 끝난 가져오기는 주문 단계만 한 번 다시 읽음 · 한 회차 상한(5,000건) 닿으면 주문 다시 읽기로 넘김 · 구매이력 화면 = 원장 + 자사몰 주문(`purchase-history-source.ts`).
- **상품**: Store API `/wp-json/wc/store/v1/products`(공개 · 키 불필요 · 실측 200 · search 동작) → `normalizeWooStoreProduct` · 피커 탭 provider = `woocommerce:{mall}` · AI 자동제작 재조회 = include.
- **★0914(2) 1클릭 연결**: POST `/connect-url`(관리자 · 몰 저장 → 서명 state(`woocommerce-auth-state.ts` · JWT 비밀 HMAC · 30분 · 1회용 행 `oauth_state`) → `{몰}/wc-auth/v1/authorize?scope=read_write`) → 관리자 승인 → 우커머스가 POST `/auth-callback`(공개 · state 검증 · 키 저장 · 즉시 200 · 뒤에서 검증 1콜 → `ensureWooWebhooks`(REST 4개 · delivery_url 몰별 · secret 행 값 · 멱등) → 백필) · 브라우저는 GET `/auth-return`(postMessage `hanjullo:woocommerce` · 자동 닫기). 해제 시 `removeWooWebhooks`. 수신동의 메타키 = **`mssms_agreement_label`**(코드엠샵 · 값 `YES`/`NO` · 0921 실측 회원 20/20). ★1001 정정: 가입 폼 필드명 `mssms_agreement` 는 `on`/빈 값이라 안 쓰는 필드인데 플러그인 기본값·연동 화면 예시가 그것을 지정하고 있었다(이에스페이먼트 접수) → 플러그인 1.0.1 기본값·화면 예시 = `_label`. 운영 4몰 서버 키는 이미 `_label`(1001 SQL).
- **★0914(2) 플러그인**: `wp-plugin/hanjullo-woocommerce/`(PHP · 설정 = SDK 공개키·수신동의 메타키 · `wp_head` 스크립트 · `wp_footer` `hjl.identify` · REST 필터 2종) → GET `/api/woocommerce/plugin.zip`(공개 · `zip-store.ts` 저장 zip · 의존성 0). 주문·회원 동기화 자격은 플러그인이 아니라 앱 인증이 준다(플러그인은 비밀 0).
- **⛔ 미검증(게이트 ② 웹훅 1건 실측 전)**: 웹훅 헤더명·서명 인코딩(base64 추정 · hex 도 받음)·ping 본문 · modified_after/dates_are_gmt 지원 · 수신동의 메타키 위치·이름 · 한글 이름 칸 · **앱 인증 콜백 본문 필드·웹훅 REST 생성 응답(운영 첫 승인 1건) · 플러그인 워드프레스 실환경 활성화**.

## 4) 프론트 연동 UI

- `packages/frontend/src/pages/CdpSettingsPage.tsx` — 좌측 대형 "자체 호스팅"(모든 목록 외 몰 흡수) + 우측 그리드(카페24·네이버·고도몰·아임웹·메이크샵).
- 카드 클릭 → 전용 모달(connectProvider). OAuth형=리다이렉트, client_credentials형(네이버·메이크샵·고도몰)=자격 입력 폼 → connect(검증형).
- 연동 상태 = 각 `/status` API의 connected. **네이버·메이크샵은 토큰 만료 시각 미노출("연동 유지 중·자동 갱신")** — 자동 갱신 값이라 불안 유발 차단(2026-07-06 교훈).

---

## 5) 가비아(퍼스트몰) — 2026-07-06 제거·자체호스팅 흡수 (조사 결론)

- **조사 결과**: "가비아 쇼핑몰"의 실체는 **가비아 퍼스트몰**(firstmall.kr, 운영=가비아씨엔에스). 외부 연동 API는 **존재**한다(사방넷·이지어드민·플레이오토가 퍼스트몰 주문을 API로 수집 — 증거). 인증 = 관리자에서 "API ID + 판매자 ID" 발급하는 API 키 방식.
- **문제**: 카페24·네이버·메이크샵과 달리 **공개 개발자센터·오픈API 문서가 없다**(폐쇄형). 서비스 가입자만 관리자 화면에서 API 스펙 확인 가능(공급사 확인). 문서·자격 없이 추측 구현 = 옛 네이버 코드처럼 틀림 → 정식 구현 불가.
- **결정(2026-07-06)**: 무리한 추측 구현 대신 자체호스팅으로 흡수. `gabia-adapter.ts` 삭제 + register-providers 등록 해제 + 프론트 카드/오표시 제거(Shopify·식스샵 2026-07-04 흡수와 동일 결정). 옛 화면 오표시(`가비아=customInfo.hasSecret`) 근원 제거.
- **재추가 조건**: 퍼스트몰 쓰는 실고객사가 생기거나 가비아씨엔에스와 정식 연동 파트너 제휴 → 그 관리자/문서로 API 스펙 확정 → 네이버·메이크샵처럼 실측→구현 후 카드 재추가.

---

## 6) 스키마 매핑 현황 (provider 응답 → CDP 입력)

| Provider | 회원/고객 매핑 | 주문 매핑 | 상태 |
|----------|----------------|-----------|------|
| 카페24·아임웹·custom·고도몰 | processWebhookEvent/backfill에서 완료 | 완료 | 운영 중 |
| 우커머스 | `woocommerce-core.mapWooCustomerToCdp`(★1229 가입 시각 `date_created_gmt` → joinedAt) | `mapWooOrderToCdp`(★1229 결제 대기 표식 awaiting_payment = pending · on-hold · failed) · 배송 시작 = `wooShippedSignal`(상태 `shipping` · 송장 `_msex_sheet_no` · 택배사 `_msex_dlv_name` · 1229 운영 실측) | 운영 중(4몰) |
| 네이버 | preview raw만 — 매핑 미확정 | preview raw만 | ⛔ 실데이터 스키마 확정 후 후속 |
| 메이크샵 | 문서 스키마 확인(hname·mobile·sms_receive 등) — preview 매핑 후속 | 문서 스키마 확인 — 후속 | ⛔ 실고객사 데이터로 최종 검증 후 매핑 |

> 네이버·메이크샵은 인증·조회까지 실측 완료. CDP 적재(identify/syncOrder) 매핑은 실고객사 데이터(preview raw)로 스키마 확정 후 붙인다 — 응답 스키마 추측 금지 룰(테스트몰 비어 있으면 list 내부 필드 미확인).
>
> **★2026-08-10 스키마 확인 절차** — 연결은 둘 다 있다(각 1건·검증됨). preview 버튼을 누른 뒤 `pm2 logs targetup-backend --nostream | grep "shape:"`로 **구조 로그**를 본다. 옛 로그는 raw를 그대로 찍어 구매자 성명·휴대폰이 남았는데, 지금은 키·중첩·형식만 남기고 값은 마스킹한다(`utils/json-shape.ts`). 몰이 비어 있으면 `[0×…]`로 나오고 거기서 멈춘다.
