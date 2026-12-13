# 비토엔진 콘솔 오류접수 다섯(서수란 · 11-27 ~ 12-11) 설계서

> 저장소 = `bito-gateway`(콘솔 `web/dashboard` · API `web/api`). 판정 · 처방 · 시험 · 직원 지시문을 한 문서에 둔다(DEFECT-PLAYBOOK §1 단계 1 ~ 3).
> Harold 지시(12-13) = 「설계안 → Codex 설계 닫힘 → 구현 → Codex 구현 닫힘 → 보고」를 한 번에. 흐름 표 확인 단계는 이 지시로 갈음한다.
> DDL 없음 · 엔진(Go) 변경 없음 · 새 칸 · 새 표 없음(쓰는 칸은 모두 지금 코드가 이미 읽고 쓰는 칸).

## 0. 접수 대조 · 판정

배포본 기준 = 로컬 HEAD `22089ba`. 콘솔 마지막 커밋 `548d082`(12-09 · 커밋 글에 배포 표기). 아래 결함 자리 파일은 그 뒤 바뀐 것이 없다 = **서버 지금 = 이 문서가 읽은 코드**.

| 접수 | 판정 | 뿌리 | 서버 지금 | 배포 뒤 |
|---|---|---|---|---|
| T1 「매핑 ID 자동 증가」(12-11) | 개선 요청 · 1안 = 원문 그대로(보고를 켤 때 다음 V 번호 자동 발급) | — | 발송ID 손 입력 · 비우고 보고를 켜면 「발송ID를 먼저 입력하세요」 | 비우고 「보고함」으로 저장하면 다음 번호 발급 · 저장 알림에 번호 |
| T1 같은 모양(발견 F1) | 결함 | R1 | 고객사 등록 창 코드 = 화면이 지금 받은 목록에서 계산(검색 중이면 목록이 걸러져 이미 있는 번호가 채워짐 → 저장 409 「이미 존재합니다」) | 서버 번호 CT(`GET /admin/resellers/next-code`)가 채움 |
| T2 「템플릿코드 관리 페이징」(11-27) | 결함 | R73 | 템플릿 연결 155개를 한 표에 전부 | 등록부 표 셋 20줄 쪽 나누기 |
| T3 「하위 ID 리스트 확인요청」(11-27) | 결함 | R124(새 뿌리) | 상세를 받는 동안 「하위 ID가 없습니다.」 | 받는 동안 「하위 ID를 불러오는 중입니다.」 · 실패면 사유 + 「다시 불러오기」 |
| T4 「발신프로필 고객사 등록 한번으로」(12-10) | 개선 요청 · 1안 = 원문 그대로(한 번 등록으로 같은 고객사 발송계정 전부) | — | 발송계정마다 따로 등록 | 등록한 발송계정에서 「같은 고객사 계정에 적용」 한 번 |
| T5 「상세 화면 이상」(12-11) | 결함 셋 + 측정 하나 | R124 · R1 | (a) 받는 동안 고객사 수준 화면 · 「엔진 판정 정보를 불러오지 못했습니다」 · 「식별방식 미지정」 · Agent 0개 (b) 받은 뒤 창 머리 발송계정 - / Agent - (c) 받으면 첫 발송계정(usung)으로 넘어감 = 의도된 동작(받기 전 화면이 사라진 것) | (a) 받는 동안 「불러오는 중」만 (b) 8 / 8 (c) 받은 즉시 첫 발송계정 |
| T5 같은 흐름(발견 F2) | 결함 | — | 고객사를 고를 때마다 고객사 목록 전체를 다시 받는다(`loadCustomers` 의존값에 선택 id) | 목록은 처음 · 검색 · 새로고침 때만 |
| T5 (d) 약 30초 | 미검증 | — | 상세 응답이 늦은 원인은 코드로 정할 수 없다 | 보고에 서버 측정 명령 하나(아래 §6) · 측정 뒤 처방 |

T4 질문(「새로 승인된 한줄로 템플릿이 고객사 엔진 계정 전체에 자동 등록되는가」)에 대한 코드 사실 = `workers/hanjul-template-sync-worker.js` 는 발송계정마다, 그 계정 등록부에 같은 키의 사용 중 프로필이 이미 있고 그 계정의 활성 Agent 가 전부 그 한줄로 회사에 묶인 V 번호를 가질 때만 연결을 넣는다. usung 계정 Agent 는 「한줄로 미발급」이라 지금은 자동 연결이 없다.

## 1. 흐름 표(고객사 화면 → 상세 → 발송계정 → 카카오 등록부 · Agent 수정 → 한줄로 보고)

뽑은 패턴 = `selectedDetail|setDetail\(|detailRequestRef|setLoading\(`(CommercialAccountsPage.jsx) · `DataTable|<tbody>` 전 콘솔 · `pay_cust_id`(web/api 쓰기) · `nextCustomerCode`.

| # | 이음매 | 쓰는 쪽 | 읽는 쪽 | 값 범위 | 그리는 화면 · 문구 |
|---|---|---|---|---|---|
| 1 | 고객사 고름 | `CustomerListTable onSelect / onOpenDetail`(1084 · 1085) → `selectedCustomerId` | `useEffect loadDetail`(626) · `loadCustomers` 의존값(590) | 같은 고객사 다시 고름 · 다른 고객사 · 첫 자동 선택(582) | — |
| 2 | 상세 받기 | `loadDetail`(592 ~ 623) `setDetail(null)` → `GET /customers/:id` → `setDetail` · `setSelectedSenderId(첫 계정)` | `selectedDetail`(639) | 받는 중(null) · 실패(null + 알림 띠) · 빈 고객사(senders []) · 받음 | — |
| 3 | 하위 ID 표 | `SelectedHierarchyPanel detail={selectedDetail}`(1120) | `rows.length`(1760) | 위 넷 | 받는 중 · 실패에도 「하위 ID가 없습니다.」(T3) |
| 4 | 머리 요약 | `CustomerSummary detail={selectedDetail}`(1052) | `detail?.senders?.length ?? customer.sender_count` | 받는 중 = 목록 행 수(맞음) | 「발송계정 8 · Agent 8」 |
| 5 | 상세 창 머리 요약 | `CommercialDetailModal` → `CustomerSummary detail={{ wallets, ledger }}`(1808) | 같은 식 | 받은 뒤 = senders 없음 → `detail.customer.sender_count`(상세 응답 행에 없음) | 「-」(T5 b) · 과금잔액도 Agent 없이 계산 |
| 6 | 상세 창 본문 | `SenderDetailPanel selectedSender=null`(받는 중) | 「고객사 상세」 판 · `RouteReadOnlyPanel effectiveRoutes=null`(1995) · `AgentPanel rows=unassigned` | 받는 중 | 「발송계정을 선택하면…」 · 「식별방식 미지정」 · 「엔진 판정 정보를 불러오지 못했습니다.」 · 「미배정 Agent가 없습니다.」(T5 a) |
| 7 | API 운영 보드 | `APIOperationPanel detail={selectedDetail}`(1020) | `detail?.senders || []` | 받는 중 | 「API 발송계정 0」 · 「Route -」 |
| 8 | 카카오 등록부 | `KakaoSenderProfilesSection key={selectedSender.id}` | `GET …/kakao-senders` | 프로필 · 템플릿 0 ~ 수백 | 표 셋 쪽 없음(T2) |
| 9 | Agent 수정 · 보고 | `AgentModal` → `buildAgentEditPayload`(118 ~ 209) → `PUT /agents/:id` → `agents.js PUT`(604 ~ 652 · 760 · 772) | paystats 워커 · 한줄로 템플릿 · 발신 일꾼(`pay_cust_id`) | 미발급 + 보고 켬 · 발급됨 · 겹친 저장 · 지운 Agent 의 옛 번호 | 「한줄로 보고를 켜려면 발송ID를 먼저 입력하세요.」 |
| 10 | 고객사 등록 | `CustomerForm customer={{ code: nextCustomerCode(customers) }}`(1227) | `POST /admin/resellers`(코드 필수 · 중복 409) | 검색어로 걸러진 목록 · 비활성 포함 목록 | 저장 실패 「코드 'R00xx'이(가) 이미 존재합니다.」 |

## 2. 처방

### D1 · R124(새 뿌리) — 상세를 받는 동안의 빈 값을 진짜 값으로 그린다(T3 · T5 a)

- 뿌리 한 줄 = 상세 상태가 「값 하나(null)」뿐이라 받는 중 · 실패 · 진짜 빈 고객사가 같은 모양이다. 소유 = `CommercialAccountsPage.jsx:loadDetail`(상세 상태를 쓰는 유일한 곳) · 그리는 쪽은 상태를 받아 가르기만 한다.
- 처방 1안
  1. `loadDetail` 시작의 `setDetail(null)` 은 그대로 둔다(같은 고객사 재조회 동안 지운 줄 · 그 줄의 수정 · 삭제 단추가 남지 않는다 = 지금 동작 유지 · Codex 설계 1R #4). 「받는 중」 = `selectedDetail === null` 이고 지금 고객사의 실패가 없음.
  2. 실패를 고객사 id 와 함께 둔다: `detailError = { customerId, message }`(시작 때 지움 · catch 에서 그 요청이 최신일 때만 씀). `selectedDetailError` = 지금 고객사 것만.
  3. `loadDetail(customerId)` 는 `customerId` 가 지금 선택(`selectedCustomerIdRef.current`)과 다르면 요청 번호 · 상태를 건드리기 전에 끝낸다(새로고침이 목록을 받는 사이 다른 고객사를 고르면, 옛 고객사 재조회가 새 고객사 요청 번호를 올려 새 고객사가 「받는 중」에 갇혔다 · Codex 설계 1R #3).
  4. 상세를 그리는 넷이 같은 두 값(`detail` · `detailError`)과 `onRetry`(= 지금 고객사 `loadDetail`)를 받고, 받는 중 · 실패 판은 공용 컴포넌트 `DetailPending` 하나가 그린다.
     - 하위 ID 표(`SelectedHierarchyPanel`): 받는 중 = 「하위 ID를 불러오는 중입니다.」 · 실패 = 사유 + 「다시 불러오기」 · 받음 + 0줄 = 「하위 ID가 없습니다.」
     - 상세 창 본문(`CommercialDetailModal`): 받는 중 = 「발송계정 정보를 불러오는 중입니다.」만(고객사 수준 판 · 라우트 · Agent · 과금 칸을 그리지 않는다) · 실패 = 사유 + 「다시 불러오기」.
     - API 운영 보드(`APIOperationPanel`): 고객사를 골랐고 상세가 없으면 보드 본문(숫자 · 단계 · 인계 칸 · 계정 삭제 단추) 대신 「불러오는 중」 / 실패 판 하나(인계 칸 식별방식 「미지정」 포함 · Codex 설계 1R #6). 고객사 미선택 화면은 지금 그대로.
     - 머리 요약(`CustomerSummary`): 지금도 목록 행 수로 맞게 그린다(변경 0 · 시험으로 고정).
- 「같은 접수가 다시 올 길 = 0」 근거 = 상세를 그리는 자리를 소스에서 기계로 뽑아(`detail={selectedDetail}` 를 받는 컴포넌트) 분류 표와 같아야 하고, 넷을 받는 중 · 실패 · 빈 고객사 세 값으로 그려 문구를 대조한다. 새 소비처가 생기면 분류 없이는 시험이 실패한다.

### D2 · R1 — 창 머리 요약이 상세의 일부만 받아 다른 숫자를 그린다(T5 b)

- 소유 = `CommercialAccountsPage.jsx:CommercialDetailModal`.
- 처방 = 창이 `detail`(상세 한 벌)을 받고 `CustomerSummary detail={detail}` 로 넘긴다. `wallets` · `ledger` · `effectiveRoutes` 도 창 안에서 `detail` 에서 꺼낸다(따로 받는 prop 셋을 지운다). 같은 요약이 화면 머리와 창 머리에서 같은 입력 = 같은 숫자(발송계정 · Agent · 과금잔액).

### D3 · 발견 F2 — 고를 때마다 고객사 목록 전체를 다시 받는다

- 소유 = `CommercialAccountsPage.jsx:loadCustomers`.
- 처방 = 첫 자동 선택 판정을 `selectedCustomerIdRef.current` 로 읽고 의존값에서 `selectedCustomerId` 를 뺀다(`[q]`). 목록은 첫 진입 · 검색어 · 새로고침(`refreshAll`)에만 받는다. 공용 `loading` 은 그대로(새로고침 단추 잠금만 쓴다).

### D4 · R73 — 카카오 등록부 표가 끝없이 늘어도 쪽이 없다(T2)

- 소유 = `KakaoSenderProfilesSection.jsx`(표 셋) · CT = `usePagedRows` + `OpsPagination`(R73 의 화면 쪽 CT · 새 코드 0).
- 처방 = 같은 컴포넌트 안 끝없이 느는 표 셋에 붙인다: 템플릿 연결(접수) · 발신프로필 · 엑셀 붙여넣기 미리보기. 검색어를 바꾸면 줄 수가 바뀌어 첫 쪽(CT 규칙). 머리 「템플릿 연결 N개」는 전체 수 그대로.
- 쪽을 붙이지 않는 표 = 최근 보낸 키 · 등록부에 없는 최근 키(줄 = 메시지가 아니라 키 종류 · `recentKeys` 가 키로 묶는다(GROUP BY) · 고르는 확인 창이라 한 눈에 보여야 한다).
- 같은 모양 다른 자리 = §5 발견 목록(콘솔 전체 표를 기계로 뽑은 결과).

### D5 · T1 개선 1안 — 보고를 켤 때 다음 V 번호를 서버가 발급

- 소유 = 새 CT `web/api/services/pay-cust-id.js:issuePayCustId`(번호 규칙 `PAY_CUST_ID_PATTERN` 도 여기로 옮기고 `routes/agents.js` 는 가져다 쓴다).
- 번호 = 지금까지 나간 가장 큰 번호 + 1. V 번호는 이 게이트웨이가 발급 · 소유한다(마이그레이션 050 머리 주석 · QTmsg 중계는 B · C · D). 나간 번호 = `agent_account.pay_cust_id` ∪ 감사 기록(`audit_log` · `target_type='agent_account'` 의 `detail->>'pay_cust_id'` · `detail->'agent'->>'pay_cust_id'` 를 `upper(btrim())` 한 뒤 `^V[0-9]{4}$` 인 것만 숫자로). 지운 Agent 의 번호를 다시 주면 한줄로에서 그 번호에 묶인 회사가 새 Agent 발송을 청구받는다 → 빈 번호를 채우지 않고 최대 + 1 만. 9999 를 넘으면 409 `PAY_CUST_ID_EXHAUSTED`.
- 지운 번호의 근거(Codex 설계 1R #1): 지금 HARD_DELETE 감사의 `detail.agent` 는 잠금 조회(agents.js 1395)에 `pay_cust_id` 가 없어 번호를 남기지 않는다 → 그 조회에 `pay_cust_id` 를 더해 앞으로의 삭제는 번호를 남긴다. 지난 삭제분 번호는 발급될 때 PUT 의 UPDATE 감사(요청 본문 `pay_cust_id`)에 남아 있다(번호를 쓰는 길 = PUT 하나 · grep). 배포 전 확인 = 서버 한 줄로 현재 행 최대 · 감사 최대 · 자동 발급이 낼 다음 번호를 찍어 본다(보고 때 드림).
- 동시성 = 번호를 새로 쓰는 저장(손 입력 · 자동 발급 둘 다)은 Agent 행 잠금(`FOR UPDATE`) 뒤 · UPDATE 바로 앞에서 CT `reservePayCustId(client, 손 입력 번호 | null)` 하나를 부른다 = 같은 번호 잠금(`pg_advisory_xact_lock(hashtext('pay_cust_id'))`) → 손 입력이면 그 번호를 그대로 돌려줌(잠금 아래 다시 확인하지 않는다 · 겹침 판정은 지금처럼 UPDATE 의 낙관적 잠금 409 → UNIQUE 23505 → 400 순서 · Codex 설계 3R #1) · 빈 번호면 잠금 아래 계산 → 같은 트랜잭션 UPDATE · 감사 · COMMIT 까지 잠금 유지(손 입력 V0042 저장이 커밋 전이어도 자동 발급은 그 커밋을 기다렸다가 V0043 · Codex 설계 2R #2). 번호 잠금은 이 트랜잭션의 마지막 잠금이라 쥔 채 다른 행을 기다리지 않는다. 트랜잭션 밖 선조회(지금 619 · 어느 Agent 가 쓰는지 알리는 빠른 오류)는 그대로 둔다. 기존 낙관적 잠금(`pay_cust_id IS NOT DISTINCT FROM 조회값`)과 UNIQUE(`uq_agent_account_pay_cust_id` · 23505 → 400) · UPDATE → 감사 → 응답 조회 → COMMIT 순서는 그대로.
- `agents.js PUT`: 지금 「보고 켬 + 번호 없음 = 400 PAY_REPORT_NEEDS_CUST_ID」 자리를 「번호 자동 발급」으로 바꾼다. 손으로 넣은 번호(형식 검사 · 바꾸기 금지 · 남이 쓰는 번호 검사)는 그대로. 감사 기록 본문에 발급 번호를 넣는다(다음 발급의 「나간 번호」 근거).
- 화면: `buildAgentEditPayload` 가 「보고함 + 빈 번호」를 막지 않고 번호 없이 보고만 보낸다. 칸 안내 = 「비워 두고 「보고함」으로 저장하면 다음 번호를 자동으로 발급합니다.」 · 저장 알림 = 「… 저장되었습니다. 한줄로 발송ID V00xx 를 발급했습니다.」(응답 행의 번호).
- 한줄로에 같은 번호를 다시 넣는 일(접수 둘째 문장)은 한줄로 슈퍼관리자 쪽 묶기라 저장소가 다르다 = §5 추가 과제.

### D6 · 발견 F1 · R1 — 고객사 등록 코드를 화면이 따로 계산

- 소유 = 서버 `services/customer-code.js:nextCustomerCode`(이미 있음 · `GET /admin/resellers/next-code`).
- 처방 = 「고객사 등록」 단추가 서버 다음 코드를 받아 창을 연다(받기 실패 = 빈 칸 + 알림 · 손 입력 가능 · 저장 중복은 서버 409 그대로). 화면 함수 `customer-admin.jsx:nextCustomerCode` 와 그 시험 줄을 지운다(소비처 1곳 = 이 창).

### D7 · T4 개선 1안 — 한 번 등록으로 같은 고객사 발송계정 전부

- 1안 = 원문 그대로의 결과(한 번 등록 → 고객사의 다른 발송계정에도 같은 등록부). 저장 단위는 발송계정 그대로 둔다(엔진 `loadKakaoSenderRegistry` 가 Agent 의 발송계정으로 읽는다 · 계정 단위 계약 K1 · K13 · K14 · I8 · I9 유지) = 엔진 · 발송 경로 변경 0. 고객사 단위 저장 + 엔진 상속은 엔진 · 마이그레이션 · 일꾼을 다 바꿔야 해 고르지 않는다.
- 판정 소유 = `services/kakao-sender-registry.js:planRegistryCopy`(순수 함수) · 쓰기 = `routes/kakao-sender-profiles.js` 새 주소 둘.
- 판정(대상 계정마다 · 넣기만): 원본 프로필 중 대상에 없는 키 = 새 프로필(이름 · 상태 그대로) · 원본 연결 중 대상에 없는 코드 = 새 연결 · 대상에 같은 코드가 다른 키로 연결 = 그대로 두고 「그대로 둔 연결」로 알림 · 대상에 기본이 없고 원본 기본 키의 대상 프로필이 사용 중이면 기본 지정 · 대상 등록부가 비어 있다가 생기면 `becomes_present`(K13) · `active_keys_after` = 복사 뒤 대상에서 사용 중인 키(기존 사용 중 + 새 사용 중 · 원본에서 중지인 키는 중지로 들어가 빠진다).
- K13(처음 생기는 계정): 그 계정 최근 30일 키 중 `active_keys_after` 에 없는 키 = 「등록부에 없는 최근 키」(중지로 복사된 키 포함 · Codex 설계 1R #2). 기존 `assertRecentKeysAcknowledged` 와 같은 판정에 넘기는 키 = `active_keys_after`.
- 잠금(Codex 설계 1R #5 · 아래 §5 발견): `lockAccount` 는 발송계정 행 `FOR UPDATE` 라 그 계정 발송 접수의 외래키 검사(`FOR KEY SHARE`)를 막는다. 그래서 복사는 잠근 채로 최근 키(계정마다 5초 상한)를 읽지 않는다.
- `POST …/kakao-senders/copy/preview` = 잠금 없는 읽기 트랜잭션(`BEGIN READ ONLY`): 원본 계정 + 같은 고객사의 활성 다른 발송계정 전부의 등록부를 읽고 판정 · 계정마다 최근 키를 읽는다. 계정마다 새 프로필 · 새 연결 · 기본 지정 · 그대로 둔 연결 · 처음 생김 · 등록부에 없는 최근 키 수(처음 생기는 계정만 · 5초 안에 못 읽으면 「확인 못 함」).
- `POST …/kakao-senders/copy/apply` `{ target_sender_account_ids, acknowledge_recent_keys }` = 한 트랜잭션: ① 잠그기 전에 대상마다 최근 키를 읽어 둔다(savepoint · 5초 상한 · 잠금 없음) ② 원본 + 대상 계정을 id 오름차순으로 `lockAccount` ③ 대상마다 같은 고객사 · 활성 · 원본 아님 확인(아니면 409 `COPY_TARGET_INVALID`) ④ 잠금 아래 등록부를 다시 읽어 판정 ⑤ 새 키마다 K14(키 정렬 순) ⑥ 처음 생기는 계정은 ①의 최근 키와 `active_keys_after` 로 K13 · 확인값 없으면 409 `RECENT_KEYS_UNREGISTERED`(어느 발송계정인지 문구 · 키 목록) ⑦ 넣기 ⑧ 대상마다 감사 한 줄(`COPY_KAKAO_SENDER_REGISTRY` · 원본 계정 · 넣은 수). 원본 등록부가 비었으면 409 `SOURCE_REGISTRY_EMPTY` · 원본 고객사가 없으면 409 `SENDER_ACCOUNT_NO_CUSTOMER`. 잠금을 쥐는 동안 = ④ ~ ⑧(읽기 · 넣기만). ①과 ② 사이 몇 초 안에 「30일 동안 처음 쓰인 키」가 접수되면 K13 목록에 안 잡힌다 — 그 결과(그 키 카카오 거절)는 지금 단일 계정 경로에서 적용 1초 뒤 처음 쓰인 키와 같다(K13 은 지난 30일 사용을 보호하고 앞으로의 첫 사용은 막지 못한다 · Codex 설계 2R #1 불수용 근거).
- 화면 = 등록부 칸 단추 「같은 고객사 계정에 적용」(프로필이 있을 때) → 창: 위 안내 한 줄 · 계정 표(고름 · 발송계정 · 새 프로필 · 새 템플릿 연결 · 기본 · 그대로 둔 연결 · 최근 키) · 처음 생기는 계정에 등록부에 없는 최근 키가 있으면 경고 한 줄 · 단추 「N개 발송계정에 적용」. 할 일이 있는 계정만 미리 고른다. 적용 뒤 알림 「N개 발송계정에 적용했습니다.」
- 적용한 계정의 다음 한줄로 승인 템플릿은 C168 일꾼이 계정마다 지금 규칙대로 연결한다(프로필 키가 생겼으므로 · Agent V 묶음 조건은 그대로).

## 3. 계약 시험(뿌리마다 소스에서 기계로 뽑는다)

| 처방 | 시험 | 잡는 것 · 변이 |
|---|---|---|
| D1 · D2 · D3 | `web/dashboard/scripts/test-commercial-detail-state-1213.mjs` | ① 페이지 소스에서 `detail={selectedDetail}` 를 받는 컴포넌트를 뽑아 분류 표와 같아야 함 ② 넷을 받는 중 · 실패 · 빈 고객사 · 받음으로 그려 문구 대조(받는 중 · 실패에 「없습니다 · 못했습니다 · 미지정」 0 · 실패에 「다시 불러오기」) ③ `loadDetail` 첫 판정 = 지금 선택과 다른 id 는 요청 번호를 올리기 전에 끝냄 ④ 창 머리 요약 = 상세 한 벌(`detail={{` 0) ⑤ `loadCustomers` 의존값에 선택 id 0 · 변이 = 각 장치를 되돌리면 빨간불 |
| D4 | `web/dashboard/scripts/test-kakao-registry-paging-1213.mjs` | 등록부 파일의 `<DataTable data=` 를 모두 뽑아 `pageRows` 이거나 이유 붙은 예외(최근 키 둘)만 · 표 셋마다 `OpsPagination` · 변이 = 템플릿 표를 전체 목록으로 되돌리면 빨간불 |
| D5 | `web/api/test/agent-pay-identity-route-test.js`(추가) · `web/api/test/pay-cust-id-postgres-test.js`(새 · pg 사슬) · `web/dashboard/scripts/test-commercial-account-edit.mjs`(바꿈) | 보고 켬 + 빈 번호 = Agent 잠금 뒤 번호 잠금 → 최대 + 1 → UPDATE · 감사 본문에 번호 · 손 번호 · 바꾸기 금지 그대로 · HARD_DELETE 감사 `detail.agent` 에 번호 · 실 PG = 현재 행 · UPDATE 감사(소문자 · 공백 값) · HARD_DELETE 감사(지운 번호) 셋 중 최대 + 1 · 형식 밖 감사값 무시 · 9999 초과 · 동시 두 자동 발급 = 다른 번호 · 손 입력 V(최대 + 1)가 번호 잠금을 쥔 동안 자동 발급 = 그 다음 번호로 성공 · 변이 = 감사 갈래를 빼면 지운 번호 재사용으로 빨간불 |
| D6 | `web/dashboard/scripts/test-customer-admin-move.mjs`(바꿈) | 화면 계산 함수 0 · 등록 창이 서버 다음 코드를 부른다 |
| D7 | `web/api/test/kakao-sender-registry-contract-test.js`(추가) · `web/api/test/kakao-sender-profiles-postgres-test.js`(추가) · `web/dashboard/scripts/test-kakao-registry-paging-1213.mjs`(창 단추 · 주소) | 순수 판정 = 새 키 · 새 연결 · 그대로 둔 연결 · 기본(대상 기본 있음 · 대상 키 중지) · 처음 생김 · `active_keys_after`(중지 키 빠짐) · 실 PG = 미리보기 = 행 0 · 대상 계정 잠금 0(미리보기 도중 다른 연결이 대상 계정 `FOR KEY SHARE` 를 즉시 얻음) · 적용 = 넣기 · 기본 · 감사 · K13 409(중지로 복사된 최근 키 포함) · 확인값 · 다른 고객사 대상 409 · 비활성 대상 409 · 원본 빈 등록부 409 · 다시 적용 = 0건 · 변이 = 「그대로 둔 연결」을 덮어쓰면 · K13 키에 중지 키를 넣으면 빨간불 |

전체 = `web/dashboard npm test` · `npm run build` · `web/api npm test` · pg 사슬(일회용 PG 16 · 이 작업이 띄우고 지운다).

## 4. 직원 지시문(구현 전 · 배포 뒤 서수란님 실행)

| 순 | 하세요 | 보이면 맞음 | 맞음 / 다름 |
|---|---|---|---|
| 1 | 콘솔 「상용 계층 관리」에서 고객사 표의 R9014 미래꽃도매 줄을 누른다 | 아래 「선택 고객사 하위 ID」 칸에 「하위 ID를 불러오는 중입니다.」가 보이다가 하위 ID 줄이 나온다. 「하위 ID가 없습니다.」는 한 번도 보이지 않는다 | |
| 2 | 고객사 표의 R9025 유에스소프트 줄 끝 「상세」를 누른다 | 창에 「발송계정 정보를 불러오는 중입니다.」만 보이다가 첫 발송계정(usung) 화면이 나온다. 「엔진 판정 정보를 불러오지 못했습니다」 · 「식별방식 미지정」은 보이지 않는다 | |
| 3 | 2 의 창 위쪽 요약 숫자를 본다 | 발송계정 8 · Agent 8 | |
| 4 | 창을 닫고 R9025 를 다시 눌렀다가 R9014 를 누른다 | 1 · 2 와 같이 「불러오는 중」 뒤 그 고객사 하위 ID 가 나온다 | |
| 5 | 고객사 표 위 검색 칸에 「미래」를 넣은 뒤 「고객사 등록」을 누른다 | 「고객사 코드」 칸에 지금 고객사 중 가장 큰 번호 다음 번호가 들어 있다(R9025 가 가장 크면 R9026) · 창을 닫는다(저장하지 않는다) | |
| 6 | benetton 고객사 → 발신프로필을 등록한 발송계정 상세 → 「카카오 발신프로필」 칸을 연다 | 「템플릿 연결 155개」 아래 표가 20줄이고 그 아래 「총 155건 · 페이지당 20건」과 「이전 · 1 / 8 · 다음」이 보인다 | |
| 7 | 6 에서 「다음」을 두 번 누른다 | 「3 / 8」 이 되고 표 줄이 바뀐다 | |
| 8 | 6 의 검색 칸에 템플릿코드 앞 몇 글자를 넣는다 | 「1 / 」 로 돌아가고 맞는 줄만 보인다 | |
| 9 | R9025 유에스소프트 상세 → usung 발송계정 → 「카카오 발신프로필」 칸의 「같은 고객사 계정에 적용」을 누른다 | 「같은 고객사 발송계정에 적용」 창에 나머지 발송계정 7개 줄이 보인다. 줄마다 새 프로필 · 새 템플릿 연결 수가 적혀 있다 | |
| 10 | 9 의 표 「최근 키」 칸을 본다 | 모든 줄이 「없음」이면 「7개 발송계정에 적용」을 누른다. 「있음」이 한 줄이라도 보이면 누르지 말고 창을 캡처해 붙인다 | |
| 11 | 10 에서 적용했으면 다른 발송계정(usung 아닌 것) 상세의 「카카오 발신프로필」 칸을 연다 | 프로필 1개 · 템플릿 51개(usung 과 같은 수)가 보인다 | |
| 12 | 유에스소프트 Agent 중 「한줄로 미발급」 이고 실제로 한줄로 보고를 켜야 하는 Agent 하나의 「수정」을 누른다 | 「한줄로 발송ID」 칸이 비어 있고 아래에 「비워 두고 「보고함」으로 저장하면 다음 번호를 자동으로 발급합니다.」가 보인다 | |
| 13 | 「한줄로 통계 보고」를 「보고함」으로 바꾸고 저장한다 | 위 알림 띠에 「한줄로 발송ID V0○○○ 를 발급했습니다.」 · 하위 ID 표 그 Agent 줄에 「한줄로 V0○○○」 | |
| 14 | 13 의 Agent 「수정」을 다시 누른다 | 「한줄로 발송ID」 칸에 13 의 번호가 있고 고칠 수 없다 | |

발송 · 돈 실측 1건(6원칙 ⑤ · 배포 뒤 Harold): ① 10 을 적용한 계정 하나로 처음 접수된 카카오 한 건이 발송 이력에서 접수 거절 없이 들어왔는지 ② 13 의 Agent 가 `pay_report_enabled = true` · 발급 번호인지 서버 한 줄(보고 때 드림).

## 5. 발견 목록(같은 모양 · 다른 자리)

- 콘솔 전체 표 = `<DataTable` 16 · `<tbody>` 52(도달 화면만 · 도달 안 되는 옛 화면 ResellersPage · RoutesPage · SettingsPage = App 에서 불러오지 않음). 쪽 나누기 없이 끝없이 늘 수 있는 표(서버 상한 없음 또는 100 초과) = 고객사 화면 하위 ID 표(`SelectedHierarchyPanel` · 대량 발급 50 단위 반복) · 상세 창 Agent 표 · 과금잔액 표 · 라우팅 그룹 상세 4표(`RoutingPage` 1825 · 1860 · 1877 · 1893) · 라우팅 그룹 목록(1994) · 운영 대시보드 결과 미전달(상한 500 · 1380) · Agent 업그레이드(상한 200 · 1297) · 과금 대조(상한 300 · BillingPage 810) · 월 청구서(878). = 추가 과제(콘솔 표 전체를 소스에서 뽑아 쪽 나누기 또는 이유 붙은 예외로 묶는 계약 시험 + 해당 표 쪽 나누기).
- T1 둘째 문장(한줄로에도 같은 V 를 다시 입력) = 한줄로 슈퍼관리자 발송ID 묶기 쪽 · 저장소가 다르다 = 추가 과제.
- T5 (d) 30초 = §6 측정 뒤 처방.
- 등록부 한 계정 편집(프로필 추가 · 붙여넣기 · 미리보기 등 지금 주소 전부)은 `lockAccount`(발송계정 행 `FOR UPDATE`)를 쥔 채 최근 키(5초 상한)를 읽는다 → 그동안 그 계정의 발송 접수 외래키 검사(`FOR KEY SHARE`) · C168 일꾼이 기다린다(최대 약 5초). 처방 후보 = `lockAccount` 를 `FOR NO KEY UPDATE` 로(같은 잠금끼리는 그대로 줄 세움 · 외래키 검사와는 안 부딪힘). 뿌리가 다르다(잠금 세기) = 추가 과제. 이번 D7 은 이 대기를 늘리지 않게 잠근 채로 최근 키를 읽지 않는다.

## 6. 배포 · 측정

- 배포 = 콘솔 빌드 + API 재시작(Harold · DDL 없음). 순서 무관(새 화면 + 옛 API = 「보고함 + 빈 번호」가 옛 400 문구로 막힘 · 등록부 적용 단추 = 옛 API 404 알림 · 둘 다 안전).
- T5 (d) 측정 = R9025 상세를 연 직후 서버에서 30초 동안 5초마다 PG 에서 도는 문장을 찍는 명령 하나(보고 때 드림).

## 7. 구현 기록(1213 · Codex 설계 4R approve 뒤)

- 바뀐 파일(bito-gateway): `web/api/services/pay-cust-id.js`(새) · `routes/agents.js` · `services/kakao-sender-registry.js` · `routes/kakao-sender-profiles.js` · `web/dashboard/src/pages/CommercialAccountsPage.jsx` · `components/KakaoSenderProfilesSection.jsx` · `components/customer-admin.jsx` · `components/api.js` · 시험 = §3 표 파일 + `web/api/test/pg-suite.json`. DDL 없음.
- 원장 = `docs/ROOT-LEDGER.md` R124 신설.
- Codex 구현 1R 지적 6 전부 수용(① 실제 입력에서 틀림) · 소유 함수 한 곳씩:
  - #1 `pay-cust-id.js:ISSUED_MAX_SQL` = 지금 행도 감사와 같은 upper · btrim(DB 칸에 형식 제약 없음).
  - #2 `CommercialAccountsPage.jsx:resolveSelectedCustomer`(새) = 검색으로 빠진 선택 고객사 행을 마지막으로 본 같은 id 행으로 둠(R124 같은 뿌리).
  - #3 `kakao-sender-profiles.js:copyApply` = 원본 + 대상을 한 조회 `ORDER BY id FOR UPDATE` 로 잠금 · 읽기 · 사라진 대상도 무효 대상 · 대상 판정을 원본 등록부 검사보다 먼저(D7 순서).
  - #4 `KakaoSenderProfilesSection.jsx:run` = 한 번에 요청 하나(붙여넣기 저장 등 같은 구역 저장 전부) · 적용 창 단추 · 고름 잠금.
  - #5 `CommercialAccountsPage.jsx:openCreateCustomer` = 다음 코드 실패 사유를 등록 창 부제로(페이지 알림은 창 뒤에 가렸음).
  - #6 `agents.js` PUT = 응답 `issued_pay_cust_id`(이번 저장이 쓴 번호) · 화면 `agentSavedNotice` 는 그 값으로만 알림.
- Codex 구현 2R 지적 2 수용:
  - #1 = 1R #2 와 같은 부류(검색으로 줄어든 `customers` 를 고를 수 있는 고객사 전체로 씀 · 발급 창이 선택지에 없는 선택 고객사 id 를 초기값으로 제출). 소비처 전수 = 선택 판정 · 발급 창 · 고객사 표(검색 결과가 맞음) 셋 → `CommercialAccountsPage.jsx:customerChoices`(새) 하나로 발급 창 선택지에 선택 고객사를 넣음.
  - #2 = 1R #4 고침의 부작용(진행 중 다른 작업 클릭을 조용히 버림) → 구역 뿌리를 네이티브 `fieldset disabled={submitting}` 로 감싸 단추 · 입력 · 창 전부 잠금 + 「처리 중입니다」.
- 불수용 · 기록: 고객사 없는 원본으로 미리보기를 건너뛰고 적용을 직접 보내면 `SENDER_ACCOUNT_NO_CUSTOMER` 대신 `COPY_TARGET_INVALID`(둘 다 409 · 쓰기 0 · 화면 경로는 미리보기가 먼저 막음 · 의도).
- Codex 구현 3R: 2R #1 닫힘 · 구역 잠금(fieldset) 해결 판정 · 지적 2 수용 — 저장 중 Escape 로 창이 닫히고 두 번째 Escape 가 상세 창까지 닫음(#1) · 처리 중 알림이 창 뒤에 가림(#2).
  - 같은 부류 셋째(1R #4 → 2R #2 → 3R): 요청 중 상태(`inFlightRef` · `submitting`)는 한 곳인데 그것을 읽어야 할 길(단추 · 닫기 · 창 안 표시)을 하나씩 덧댄 것이 반복 이유. 구조 = 구역의 모든 작업 길은 `fieldset`, 모든 닫기 길은 `closeModal`(요청 중이면 닫지 않음 · Escape 도 맨 위 창의 onClose 라 같은 길), 모든 창 안 표시는 `busyLabel` · 창별 `busy`/`saving` 이 같은 상태를 읽음. 확인 창 둘은 다시 보내는 동안 열어 둠.
- Codex 구현 4R: 3R #2 닫힘 · 지적 2 수용(같은 부류 넷째) — 최근 키 일괄 등록이 `run` 밖 자체 요청이라 등록 중 Escape 가 닫음(#1) · 붙여넣기 미리보기 응답이 보낼 때 잡아 둔 창 상태로 덮어 저장 뒤 창을 다시 열거나 확인 창을 덮음(#2).
  - 구조 = 이 파일 요청 전수 분류: 쓰기 여덟은 모두 `run` 하나(최근 키 등록 편입 · 창 자체 busy · onDone 삭제) · 구역 창 상태에 쓰는 읽기(붙여넣기 미리보기)는 지금 상태를 보는 `importPreviewUpdate` 갱신 함수 · 나머지 읽기는 창 자체 상태(alive 막음).
  - 불수용: 「저장 단추에 미리보기 busy 포함」 권고 — 같은 내용의 지난 미리보기로 저장하는 것은 맞는 동작(서버가 다시 판정) · 결함은 늦은 응답의 덮어쓰기라 그 자리를 고침.
- Codex 구현 5R: 4R #1 닫힘 · 지적 1 수용 — 미리보기 중 닫은 붙여넣기 창을 다시 열어 같은 글자를 넣으면 지난 응답이 새 창에 붙음. 같은 파일 다른 창(같은 고객사 적용 · 최근 키)의 alive 막음과 같은 꼴로 `ImportModal` 에 `aliveRef`(마운트 수명 = 창 수명) · 같은 창 안 내용 변화는 `importPreviewUpdate` 가 맡음.
  - 함께 닫음(R124 · 5R 이 [범위 밖]으로 남김): 최근 키 목록 실패 알림을 닫으면 「불러오는 중입니다」가 남음 → `RecentKeysModal` 의 `failed` · 실패 표시.
- 변이 31건 전부 빨간불(설계 장치 15 + 1R 고침 7 + 2R 고침 2 + 3R 고침 3 + 4R 고침 2 + 5R 고침 2).
- **Codex 구현 6R = approve**(지적 0 · gpt-6.2-sol · high). 마지막 검사: web/api 시험 107건 중 실패 1(agent-install-config-encoding · Windows bash 경로 · 바뀐 파일 안 읽음) · pg 사슬 최종 모양 29 · 분할 전 모양(093 · 095 뺌) 28 실패 0 · web/dashboard 시험 전부 · 빌드 통과.
