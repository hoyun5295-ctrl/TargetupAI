# 카페24 연동 — provider 피더 문서

> 상위 = [status/INTEGRATIONS.md](../status/INTEGRATIONS.md) §3 「카페24 (OAuth)」 카드(인증 · 엔드포인트 요약) · 자사몰 공통 원칙 = [FEATURE-CDP-INTEGRATION.md](FEATURE-CDP-INTEGRATION.md).
> 이 문서 = 카페24 한 provider 의 **지금 운영 상태**(개발자센터 설정 · 웹훅 구독 · 받은 뒤 처리 · 워커 · 개인정보 권한 · 시험 절차 · 남은 일). 설계 경위 · 판정 근거는 각 설계서가 소유하고 여기는 가리키기만 한다. 코드와 다르면 코드가 진실.
> 최종 갱신 2026-12-07(개인정보 권한 허용 · ENV 반영 §5 · 보완 워커 날짜 형식 422 수정 §4). 그 전 2026-12-05(C178 배포 1129828c · 웹훅 구독 10 · 개인정보 권한 문의 등록).

---

## §1 개발자센터 앱

- 앱 이름 = **한줄로AI** · 키 등록 2026-07-03(값 = [OPS.md](../status/OPS.md) ENV 표 `CAFE24_*`).
- 화면 경로(1205 Harold 저장 화면 실측) = Cafe24 Developers 맨 위 **Apps > App 관리 > 한줄로AI > STEP 01 개발 정보 관리** · 웹훅은 그 화면 맨 아래 **WebHook** 칸(「앱 / 쇼핑몰 이벤트 정보 수신 (권장)」 [등록] · [로그] · 줄마다 [test] · [삭제]).
- Redirect URI = `https://app.hanjul.ai/api/cafe24/oauth/callback`.
- 운영자 권한(1205 화면) = 앱(Application) 읽기+쓰기 · 상품분류 · 상품 · 판매분류 · 공급사 · 개인화정보 · 주문 · 회원 · 프로모션 읽기(9). **개인정보(Privacy)는 권한 목록에 없다** → §5.
- 그 화면에서 누르지 않는 것: [재발급](Client Secret · Service Key · **인증정보** — 인증정보를 재발급하면 서버 `CAFE24_WEBHOOK_API_KEY` 와 어긋나 그 순간부터 웹훅 전부 거절) · [심사요청] · [상품 삭제].
- 문의 창구 = 같은 사이트 「문의 관리 > 파트너 문의/답변 > 문의등록」(문의유형 = 앱 / 이용문의 · 오류신고 · 건의사항(API요청 등) · 기술지원 · 법률상담 · 기타 · 매주 금요일 카페24 휴무).

## §2 웹훅 구독

1205 21:4x Harold 저장 화면 = **10줄 · 모두 사용(T) · 수신 URL 전부 `https://app.hanjul.ai/api/cafe24/webhook`**. 코드 매핑 = `utils/cafe24-client.ts` `CAFE24_EVENT_NO_MAP`.

| 번호 | 카페24 화면 이름 | 코드 이름 | 쓰는 곳 | 구독 |
|---|---|---|---|---|
| 90023 | 쇼핑몰에 주문이 접수된 경우 | order.created | 주문 원장 · 결제 완료 · 입금 안내 신호 | 0703 |
| 90025 | 주문의 입금상태가 변경된 경우 | order.updated | 결제 완료 신호(`event_code` `paid_order`) | 0703 |
| 90026 | 주문의 취소상태가 변경된 경우 | order.cancelled | 취소 신호 · 원장 | 0703 |
| 90029 | 주문의 환불상태가 변경된 경우 | order.refunded | 환불 신호(환불 기록 한 건마다) | 0703 |
| 90084 | 쇼핑몰 상품이 장바구니에 담긴 경우 | cart.added | `cart_add`(속성 `mall_id`) · 관심 재입고 후보 | 0703 |
| 90027 | 주문의 반품상태가 변경된 경우 | order.returned | 교환 반품 접수 신호 | 1205 |
| 90072 | 주문의 취소상태가 변경된 경우 (일괄) | order.cancelled | 일괄 = 주문 조회 뒤 단건과 같은 판정 | 1205 |
| 90073 | 주문의 환불상태가 변경된 경우 (일괄) | order.refunded | 같음 | 1205 |
| 90075 | 쇼핑몰 품목 재고가 변동된 경우 | product.stock | 관심 재입고(품목 단위) | 1205 |
| 90150 | 쇼핑몰 상품 품절 상태가 변경된 경우 | product.stock | 관심 재입고(상품 단위) | 1205 |

- **1207 추가 구독 = 90032 신규 가입(customer.created · 가입 즉시) · 90080 회원정보 변경(customer.updated · 수신동의)** — §5 개인정보 권한 저장 뒤 Harold 등록 · 목록 12줄 · [test] 13:41 정상(§7-1).
- 코드는 받지만 구독하지 않은 번호 = 90144 회원 등급 변경 · 90024 · 90071 배송상태 변경.
- 일부러 매핑하지 않는 번호 = 90074 반품 일괄(반품 신청은 고객이 한 건씩 = 90027 · C178 설계서 §5-1).
- [등록] 창의 이벤트 목록 = 앱에 저장된 권한으로 받을 수 있는 이벤트만 뜬다(0703 실측). 목록에 안 보이면 권한 설정을 먼저 본다.
- 발송 서버 = 203.245.45.182 · 203.245.45.183 : 443(HTTPS) · 인증 = `X-API-Key` 헤더(ENV `CAFE24_WEBHOOK_API_KEY`) · 구형 HMAC 하위 호환.
- 인증된 요청인데 미연동 몰이거나 표에 없는 번호 = **200 으로 받고 무시**(`routes/cafe24.ts` · 카페24 정책 = 주간 실패 100건+ · 성공률 10% 미만이면 그 앱 웹훅 수신 전체 자동 차단).
- 90075 화면 이름은 「재고가 **변동**된 경우」인데 C178 설계서 §1-2 에 옮긴 안내문은 품절 · 품절 해제(1→0 · 0→1). 실제 빈도 = 미검증 · 첫 실웹훅 때 대조(웹훅마다 상품 조회 1 + 상품이 판매 가능하면 품목 조회 1 · 재입고 판정은 상태 표라 여러 번 와도 한 번).

## §3 받은 뒤 처리(소유 함수)

| 갈래 | 소유 = 파일 : 함수 | 상세 |
|---|---|---|
| 수신 · 인증 · 회사 찾기 | `routes/cafe24.ts` `POST /webhook` | 위 §2 |
| 전달 행 기록 · 처리 · 재처리 | `cdp-webhook-delivery.ts` `deliverWebhookToCompanies` → 어댑터 `cafe24-client.ts` `processWebhookEvent` · 재처리 `cdp-webhook-retry-worker.ts`(5분) | 자사몰 공통 |
| 주문 다섯 갈래(created · updated · cancelled · refunded · returned) | `cafe24-order-handle.ts` `handleCafe24Order` · 판정 CT `cafe24-order-signal.ts` `cafe24OrderSignalOf` · 일괄 · 환불 기록 조회 `cafe24-order-fetch.ts` · 신호 기록 `cafe24-order-handle.ts` `recordOrderSignal` | C178 설계서 §5-1 ~ §5-3 |
| 가입 즉시(90032) | `cafe24-client.ts` `recordCafe24MemberJoined`(회원 키마다 사건 한 번) | §5-4 D6 |
| 재고(90075 · 90150) | `cafe24-restock-interest.ts` `recordRestockInterest` · 상태 표 `cafe24_stock_states`(C178-DDL-2) | §5-8 |
| 회원 수신동의 | `cdp-identity.ts` `identifyCustomer`(웹훅 `sms` 칸) | §5-7 |
| 기존 회원 가져오기 | `cafe24-member-import.ts`(권한 있을 때 · 보완 워커가 이어 감) | §5-9 |

신호 → 여정 트리거(계약 = `journey-trigger-capability.ts` · 화면 = 정보 알림 여정 「카페24 주문 알림 세트」 카드 `Cafe24OrderSetCard.tsx` · 몰 연동 회사에만 보임):

| 사건 이름 | 화면 트리거 | 세트 여정 · 보내는 칸 |
|---|---|---|
| `custom_member_joined` | 가입 즉시 | 가입 확인 · 알림톡 |
| `custom_order_deposit_pending` | 입금 대기 | 입금 안내 · 알림톡 |
| `custom_order_paid` | 결제 완료 | 결제 완료 · 알림톡 |
| `custom_order_return_requested` | 반품 신청 | 교환 절차 안내 · 알림톡 |
| `custom_order_refunded` | 환불 완료 | 환불 재구매 · 7일 대기 · 광고 문자 |
| `custom_restock_interest` | 관심 재입고 | 관심 고객 재입고 · 광고 문자 |

- 여정을 켜기 전에는 신호만 저장되고 발송 0. 알림톡 칸은 카카오 승인 템플릿을 고를 때까지 켜기 관문이 막는다.

## §4 워커

- 빠진 웹훅 보완 · 회원 가져오기 = `cafe24-webhook-reconcile-worker.ts`(10분 · 웹훅 로그 API · 기동 로그 「[Cafe24 Reconcile] 워커 시작 (10분 주기)」 · C178 설계서 §5-10).
  - 1207 운영 로그 = 배포(1205 21:04) 뒤 10분마다 「로그 보완 실패 … 422 Invalid date format (parameter.requested_start_date)」 = 첫 조회 시각을 toISOString(밀리초 · Z)으로 보냄. 카페24 API date-time 칸 = KST `YYYY-MM-DDTHH:MM:SS+09:00`(GET API 사용 가이드) → 만드는 곳 한 곳 = `cafe24-client.ts` `cafe24DateTime`(배포 = DEPLOY-LEDGER C178-H2). 카페24 API 에 날짜만 보내는 칸(환불 조회 start_date · end_date)은 `kstDateKey`(YYYY-MM-DD) 그대로.
- 토큰 유지 = `integration-token-worker.ts` `startTokenKeepaliveWorker`(1시간 · 2026-10-28 K6).
- 웹훅 실패 재처리 = `cdp-webhook-retry-worker.ts`(자사몰 공통).

## §5 개인정보(Privacy) 권한

- 이 권한에 달린 것 = ① 가입 확인(90032 원문의 이름 · 휴대폰) · ⑤ 관심 재입고 · ⑥ 환불 재구매(광고 문자 = 기존 회원 수신동의 가져오기 `customersprivacy` · 관심상품 회원 `wishlist customers`). 승인 전에는 입금 안내 · 결제 완료 · 교환 반품 안내 셋만 나간다(C178 설계서 §5-9).
- 판정 한 곳 = `cafe24-client.ts` `cafe24HasPrivacy(integration)`(연동 행 권한 범위에 `read_privacy`). 연결 권한 = `DEFAULT_SCOPE`(모듈 적재 때 ENV 를 읽음).
- 진행 = **2026-12-05 21:3x Harold 개발자센터 파트너 문의 등록**(문의유형 앱 · 이용문의 · 제목 「개인정보 조회 권한(mall.read_privacy, mall.read_personal) 신청 문의」).
- **2026-12-07 카페24 앱스토어 운영팀 답** = 개인정보 API 는 카페24 가 개인정보 취급을 허용해야 쓸 수 있다(자사몰 포함). 「개인정보취급 서약서」를 받아 날인 · 서명해 메일 app_help@cafe24corp.com 으로 보낸다. 서약서 위치 = 개발자센터 로그인 > 파트너 정보관리 > 파트너 정보 > 개인정보 취급. 서명 = 대표자 또는 개인정보 보호책임자(카페24 가 우리 사이트에 공시된 이름과 대조). 우리 사이트 공시 = 로그인 화면 아래 「대표이사 유호윤」(`constants/company.ts` `CEO_NAME`) · 개인정보처리방침 제9조는 「보호 담당부서 담당자 서수란 팀장」이라 「보호책임자」 이름이 없음 → 서명 = 대표이사 유호윤 + 직인. 서식 실물 = 「API 이용에 관한 확인서」(상호 · 주소 · 개발자센터 ID · 사용목적 · 날짜 · 서명). 1207 작성 끝 = 다운로드 폴더 `카페24_API이용확인서_인비토.pdf`(개발자센터 ID `hanjulai` · 법인인감 지름 20mm). 1207 09:21 Harold 메일 → **1207 카페24 허용 답** = 개발자센터 ID hanjulai 에 개인정보 취급 권한 허용 · 「개발자센터에서 한줄로AI 앱의 개인정보(Privacy) 읽기 권한을 선택해 저장 → 쇼핑몰 운영자 권한 동의 · 이미 설치된 앱은 추가 권한 재동의」.
- 승인 뒤 순서 = ⓪ 개발자센터 §1 화면 운영자 권한에서 개인정보(Privacy) 읽기 선택 · 저장(카페24 답) → ① ENV `CAFE24_PRIVACY_SCOPE=1`(OPS.md ENV 표) → ② `pm2 restart targetup-backend --update-env`(적재 0 한 줄 · OPS §2-2) → ③ 웹훅 90032 · 90080 구독(§1 화면) → ④ 이미 연결된 몰 = 다시 동의. **1207 ⓪ ① ② ③ 끝**(Harold 개발자센터 저장 · .env 161행 · 적재 0 restart · 90032 · 90080 구독 · 기록 = DEPLOY-LEDGER C178-ENV-1) · ④ 연결 몰 = hanjulai 하나(우리 몰) = 1207 Harold 「우리껀 괜찮구」 → 다시 동의 안 함 · 다음 = 이스트엔드 연동 때 §7-2(Harold 「그때 같이 확인하자」).

## §6 ENV

값 · 설정 상태 = [OPS.md](../status/OPS.md) ENV 표 — `CAFE24_CLIENT_ID` · `CAFE24_CLIENT_SECRET` · `CAFE24_REDIRECT_URI` · `CAFE24_WEBHOOK_API_KEY` · `CAFE24_PRIVACY_SCOPE`(승인 뒤).

## §7 시험 절차

### 7-1. 연동 몰 없이 = 개발자센터 [test]

- §1 화면 WebHook 줄마다 [test] → 카페24가 **샘플 몰 `cafe24bestshop` + 실제 인증키**로 보낸다(0703 실측). 샘플 몰은 어느 회사에도 연동돼 있지 않아 저장 0 · 발송 0.
- 서버 확인(서버 셸 · 한 줄):
  `clear; grep "Cafe24 Webhook" ~/.pm2/logs/targetup-backend-out.log | tail -n 10; echo "--- error log ---"; grep "Cafe24 Webhook" ~/.pm2/logs/targetup-backend-error.log | tail -n 5`
- 정상 = out log 「[Cafe24 Webhook] 미연동 mall_id — 인증된 요청이라 200 무시: cafe24bestshop event: (코드 이름)」 · error log 에 그 시각 「식별 실패」(번호 모름) · 「인증 실패」(키 어긋남) 0. 서버까지 닿음 · 인증키 · 번호 판별 셋을 확인한다.
- 로그에는 번호가 아니라 코드 이름만 찍힌다 → 단건 · 일괄(90029 · 90073 / 90026 · 90072)은 줄로 가르지 못한다. 요청 자체가 왔는지는 접속 로그(morgan) `grep "POST /api/cafe24/webhook"` 로 본다.
- 1205 21:44 결과 = product.stock 2 · order.refunded · order.cancelled · order.returned 2 · cart.added 모두 정상 · error log 0.
- 1207 13:41 결과 = 90032 customer.created · 90080 customer.updated 정상 · error log 식별 · 인증 실패 0.
- 하지 않는 것 = 샘플 몰을 시험 회사에 임시 연동(토큰이 없어 주문 · 상품 재조회가 실패 → 재처리 반복 → 소진 경보 · 운영 DB 가짜 행).

### 7-2. 연동 몰 실데이터

- 1205 Harold 「연동된 쇼핑몰에 정보를 넣은게 없어서 카페24 실측은 불가 · 데이터 오는지만 테스트」 → 실데이터 시험 = **이스트엔드 앱 설치 · 연동 뒤 첫 실웹훅**부터. Harold 와 서버 명령 하나씩: ★1207 맨 앞 = 그 회사 연동 행 `scope` 에 `mall.read_privacy`(개인정보 권한 켠 뒤 첫 연결 동의 = 미검증) → 그 회사 `cdp_webhook_deliveries`(출처 cafe24 · 처리 상태) → `cdp_events`(출처 cafe24 · §3 사건 이름) → 상품 · 품목 조회 원문(C178 설계서 §1-4 U12 · U13) · 첫 실주문 원문(U1) · 첫 품절 해제(U3).
- 직원 시트 = C178 설계서 §11 S1 ~ S12 · 실데이터 확인 뒤(S9 · S12 = §5 승인 뒤).

## §8 지금 상태 · 남은 일(2026-12-05)

- 배포 = C178 커밋 1129828c · 2026-12-05 21:04(배포 원장 C178-DDL-2 → C178-H1 → C178-DDL-1 결과 줄).
- 연동 행 = active 1 · revoked 1(C178 설계서 §1-1 · 1205 서버 출력) · 몰 데이터 없음(1205 Harold).
- 남은 = §5 권한 답 → 승인 뒤 순서 · 이스트엔드 앱 설치 · 연동 → §7-2 · 발신 프로필 · 알림톡 템플릿 넷 카카오 검수 · 광고 문자 080 · 직원 시트 · 바깥 일 전체 = C178 설계서 §10.
- 미검증 = C178 의 카페24 API 호출(주문 · 환불 · 상품 · 품목 조회)이 회사별 자체 앱 자격 `getCafe24ByoCredentials` 를 지나지 않음(자체 앱 자격을 쓰는 회사가 있는지 미확인).
- 추가 과제(착수 = Harold) = 어댑터 능력표 `ProviderCapabilities`(`provider-registry.ts`)에 「보내는 사건 목록」 칸을 두고 트리거 관문을 `hasCafe24Mall` 대신 그 칸으로(1205 Harold 질문 「통합 자사몰 CT」).

## §9 이력 색인

| 날짜 | 무엇 | 문서 |
|---|---|---|
| 2026-07-03 | 공식 앱 개통 · 권한 9 · 웹훅 5 · X-API-Key 실측 · 테스트몰 실주문 수신 | [2026-07-03-cafe24-review-readiness-design.md](superpowers/specs/2026-07-03-cafe24-review-readiness-design.md) |
| 2026-10-27 | 자사몰 첫 실고객 대비(미연동 몰 200 무시 · 토큰 유지 · 구조체크) | [2026-10-27-mall-integration-hardening-design.md](2026-10-27-mall-integration-hardening-design.md) |
| 2026-12-05 | C178 주문 · CS 알림(신호 다섯 · 가입 즉시 · 관심 재입고 · 보완 워커 · 빠른 시작 세트) · 배포 1129828c · 구독 10 · 권한 문의 | [2026-12-05-c178-cafe24-order-cs-alimtalk-design.md](2026-12-05-c178-cafe24-order-cs-alimtalk-design.md) |
