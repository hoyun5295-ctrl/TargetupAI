# C188 비토 콘솔 재오픈 둘 설계서(2026-12-14 · 서수란 재오픈 · 흐름 표 = docs/2026-12-14-bito-console-reopen-flow-ledger.md)

> 접수 1 = `cmxh5dnao03hmjn15dgejb0ul` 「(발신프로필) 고객사 등록 한번으로 처리」 · 요청 = 고객사 상세에서 한 번 등록하면 그 고객사의 모든 발송계정에 적용 · 한줄로 새 승인 템플릿도 모든 계정에.
> 접수 2 = `cmximkcyl088rjn15b8j0v98s` 「(한줄로 발송계정 매핑) 매핑 ID 자동 증가」 · 요청 = V 번호 자동 증가 · 보고 켜기 끄기만 · 한줄로에서 같은 번호를 다시 넣지 않게.
> 앞 처리(1213 D5 · D7 · C) = 기능은 만들었지만 요청 모양(한 번에 · 추가 단계 없이)으로 닫지 않았다.
> 2판(Codex 설계 1R 지적 5 수용) = 자동 묶기에서 단가 복사를 없앰 · 손 해제 기록 · 최근 키 = 엔진과 같은 키 식 · 배포 순서 = 엔진 먼저 · 첫 등록 확인을 커밋 직전 한 곳으로.
> 3판(2R 지적 3 수용) = 108 이 옛 표 넣기 · 고치기를 얼림 · 자동 묶기 = 넣은 뒤 해제 기록 다시 읽기 · 배포 전 안 묶인 V = Q7. 2R #1 · #3 = 1R #2 와 같은 부류(자동이 사람의 해제 결정을 덮는다) · 반복 이유 = 해제가 「행 없음」으로만 남아 안 묶인 적 없는 V 와 같아 보였다 · 구조 = 결정 있는 V(행 · 해제 기록)는 자동 대상 아님 · 기록 없던 과거분 = Q7 · 동시분 = 넣은 뒤 다시 읽기.
> 4판(3R 지적 2 수용) = 얼리기를 지우기까지(연쇄만 통과 · Q6 없앰) · Q7 = 묶지 않을 V 는 해제 기록 한 줄만. 3R #1 = 2R #2 와 같은 부류(108 뒤 옛 표 쓰기가 새 표와 갈라진다) · 반복 이유 = 실패를 본 쓰기만 막았다 · 구조 = 「복사 뒤 옛 표 불변」 성질 하나를 트리거가 통째로 지킨다(예외 = 계정이 사라지는 연쇄).

## 0. 결함 장부

| # | 접수 | 결함 | 뿌리 |
|---|---|---|---|
| D1 | 1 | 등록부 주인이 발송계정이라 한 번 등록이 계정 하나에만 들어간다(베터라이프 betterlife 2 · 45 / broadwave · unielux 0 · 0). 1213 「같은 고객사 계정에 적용」 단추 = 누를 때 한 번 복사 · 나중 등록 · 나중 계정 · 지우기 · 중지는 안 따라감 | R126 |
| D2 | 1 | C168 한줄로 승인 템플릿 자동 연결이 계정 단위 · 프로필 없는 계정은 no_registry 로 새 템플릿이 안 감 | R126 |
| D3 | 1 | C168 주인 판정 = 「그 발송계정의 활성 Agent 전부가 V 를 갖고 전부 이 회사 V」 · 고객사 단위로 옮기면 V 없는 Agent 하나(베터라이프 api-unielux)로 고객사 전체가 mapping_conflict | R126 |
| D4 | 2 | Agent 수정 창에 「한줄로 발송ID」 손 입력 칸이 그대로 · 요청 = 보고 켜기 끄기만 | R127 |
| D5 | 2 | 한줄로 묶기가 V 마다 손(후보 칩 + 「추가」) · 게이트웨이 고객사 ↔ 한줄로 회사는 실측 전부 하나 대 하나인데 같은 사실을 V 마다 다시 고른다 | R127 |
| D6 | 1(배포 안전) | 등록부 첫 등록 확인(K13 · 최근 30일 키)이 표준 칸 kakao_sender_key 만 센다 · 엔진은 payload 별칭 · 브랜드 본문의 키도 그 행 키로 판정(RowKakaoKeys)하고 표준 칸에 찍지 않는다 → 그 키로 보내던 계정이 경고 없이 거절로 바뀔 수 있다(Codex 설계 1R #3 · 1031 부터 있던 것) | R128 |
| F1 | 발견 | 켜진 Agent 인데 V 없음(api-unielux) · V 있는데 보고 꺼짐(callbiseo-1 · callbiseo-2) = 보내면 한줄로 청구 원장에 안 올라감 · 실제로 보내는지 미검증 → §7 Q5 로 판정(결함이면 운영 조치) | — |

- R126 = 업무 단위(고객사)와 저장 단위(발송계정)가 달라, 고객사 단위 요청을 계정 단위 저장 위에 복사 단추로 덧댔다.
- R127 = V 발급(게이트웨이)과 V 묶기(한줄로)가 같은 사실(어느 고객사의 V 인가)을 두 곳에서 사람이 따로 넣는다.
- R128 = 엔진이 정한 카카오 키 식(Go RowKakaoKeys)이 SQL 쪽에 없어, SQL 로 키를 세는 자리가 다른 식(표준 칸만)을 쓴다.

## 1. 접수 1 처방 — 등록부를 고객사 단위로 옮긴다

### A1. DDL `migrations/108_customer_kakao_sender_registry.sql`(새 표 둘 · 새 함수 하나 · 옛 표는 그대로)

- `customer_kakao_sender_profile`(id · customer_id INTEGER NOT NULL → reseller ON DELETE CASCADE · sender_key · label · is_default · status · created_by · updated_by · created_at · updated_at)
  - CHECK 셋(099 와 같음: 상태 · 기본 = 사용 중만 · 키 앞뒤 공백 없음)
  - UNIQUE (sender_key) = K14(키 하나 = 고객사 하나)를 DB 가 지킨다 · UNIQUE (id, customer_id) · 부분 UNIQUE (customer_id) WHERE is_default · INDEX (customer_id)
- `customer_kakao_template_map`(id · customer_id → reseller ON DELETE CASCADE · template_code · profile_id · memo · 누가 · 언제)
  - FK (profile_id, customer_id) → 프로필 (id, customer_id)(099 와 같은 NO ACTION · 고객사 삭제 연쇄는 같은 문장이라 통과) · UNIQUE (customer_id, template_code) · INDEX (profile_id)
- `kakao_row_sender_key(kakao_sender_key, kakao_payload, msg_type, message)`(R128 · 아래 얼리기와 함께 「새 표 둘 · 새 함수 하나 · 트리거 하나」) = 엔진 `humuson_imc.RowKakaoKeys` 키 쪽과 같은 식: 표준 칸(앞뒤 공백 뺌) → 합친 payload 의 별칭 SENDER_KEY · sender_key · senderKey · senderkey 순(정확히 같은 이름 먼저 · 없으면 대소문자 무시 · 값이 비면 다음 별칭). 합친 payload = payload(객체가 아니면 빈 것) · 브랜드(kakao_brand_basic · kakao_brand_free)이고 본문이 표식(CHAT_BUBBLE_TYPE · TYPE_DEF · 대소문자 무시 · null 아님) 있는 JSON 객체면 본문 위에 payload 를 덮은 것 · 본문 JSON 풀기 실패 = 본문 없음(엔진 parsePayload). 본문 판정 = `pg_input_is_valid`(PG 16 · 예외 블록 없이 행마다 싸다 · 16 미만이면 함수 만들기에서 108 전체가 되돌아간다).
- 옮겨 담기(같은 트랜잭션 · 새 표가 비어 있을 때만 = 다시 돌려도 0):
  1. 고객사 없는 발송계정(customer_id NULL)에 프로필이 있으면 RAISE(붙일 고객사가 없다)
  2. 계정마다 등록부 꼴 = (키 · 상태 · 기본) 목록 + (템플릿 코드 → 키) 목록(jsonb). 한 고객사 안에서 **프로필이 있는 계정끼리** 꼴이 둘 이상이면 RAISE(어느 쪽을 남길지 고를 수 없다 · 꺼진 계정 포함)
  3. 키 하나가 두 고객사에 있으면 RAISE
  4. 프로필 = (고객사 · 키)마다 가장 작은 id 행의 이름 · 상태 · 기본 · 누가 · 언제 / 연결 = (고객사 · 코드)마다 가장 작은 id 행의 메모 · 누가 · 언제 + 새 프로필 id
- 옛 표 얼리기(같은 108 · Codex 설계 2R #2 · 3R #1) = 「복사 뒤 옛 표는 바뀌지 않는다」를 DB 가 지킨다: 옛 두 표에 BEFORE INSERT OR UPDATE OR DELETE 문장 트리거 `kakao_registry_account_tables_frozen` · 직접 쓰는 문장(pg_trigger_depth() = 1)은 RAISE 「카카오 등록부가 고객사 단위로 옮겨졌습니다(108) · 새 판 배포 뒤 고객사 화면에서 고쳐 주세요」 · 다른 트리거가 낸 문장(발송계정 · 고객사 삭제 연쇄 = 외래키 트리거 안 = 깊이 2 이상)은 통과. 옛 API 의 C168 넣기 = 그 계정 sync_error(경고 로그 · 한줄로 보고 · 다음 회차 재시도 · 한줄로는 승인 템플릿 전부를 회차마다 준다) · 옛 화면 추가 · 고치기 · 지우기 = 그 몇 분 동안 실패 응답(감사도 같은 트랜잭션이라 남지 않음). 새 연결은 새 API 첫 회차까지 늦어진다(일꾼 재시작과 같은 꼴). 연쇄로 지워진 계정 줄 = 그 계정이 없어진 것이라 고객사 등록부와 갈라질 것 0.
- 실측(1214 실측 1): 프로필 있는 계정끼리 꼴이 다른 고객사 0(활성 계정 기준 · 꺼진 계정은 108 이 직접 본다). 등록부가 비어 있던 같은 고객사 계정(베터라이프 broadwave · unielux)은 엔진 새 판부터 고객사 등록부를 따른다 = 접수 요청 그대로 · 그 계정들이 최근 30일 보낸 키(새 함수) 중 고객사 등록부 사용 중 키에 없는 것 = §7 Q4(있으면 엔진 새 판 전에 멈춘다).

### A2. 엔진 `internal/gateway/engine/kakao_sender_profile.go:loadKakaoSenderRegistrySQL`

- Agent → 발송계정 → customer_id → 고객사 등록부(프로필 줄 · 템플릿 줄 한 문장 그대로). 발송계정 활성 여부는 지금처럼 보지 않는다(옛 SQL 도 안 봄).
- 고객사 없는 발송계정 = 등록부 없음(A1 ① 로 지금 데이터에 그런 등록부 0).
- 판정 함수 `decideKakaoSenderKey` · 묶음 캐시 · 재전송 길 = 그대로. 거절 문구 셋의 「발송계정」 → 「고객사」(문구를 대조하는 소비처 0 · grep).
- `internal/gateway/queue/registry.go:CheckKakaoSenderSchema` = 새 표 둘 + 새 함수 + mr_key_registry 칸(옛 표 확인 대신 · 108 없으면 새 바이너리가 안 뜬다 = 배포 순서를 기계가 지킨다).

### A3. CT `web/api/services/kakao-sender-registry.js`(판정 단일 소유 그대로)

| 함수 | 바뀜 |
|---|---|
| `registryPresentSql(customerExpr)` | 고객사 등록부 있음 |
| `registryPresentByAgentSql` | Agent → 발송계정 → 고객사 |
| `lockCustomer(client, id)`(새 · `lockAccount` 대신) | 고객사 행 확인(없음 404) + `pg_advisory_xact_lock(hashtext('kakao_registry_customer:' \|\| id))` = 등록부 쓰기끼리 한 줄 · 발송 접수는 이 잠금을 안 봐 막히지 않는다 |
| `lockCustomerAccounts(client, id)`(새) | 그 고객사 발송계정 전부 id 순 FOR UPDATE(첫 등록 확인 끝 구간 전용 · 아래 withCustomer 가 커밋 직전에만 부름) |
| `clearDefault` · `profileCount` | 고객사 |
| `recentKeys` · `readRecentKeysBeforeLock` | 그 고객사 발송계정 전부(꺼진 계정 포함)의 최근 30일 · 키 = `kakao_row_sender_key`(R128) · 5초 상한 · 두 구간 합치기 그대로 |
| `assertRecentKeysAcknowledged`(K13) | 판정 그대로 · 부르는 곳 = 라우트 withCustomer 한 곳 · 대조 키 = 커밋 직전 고객사 등록부의 사용 중 키 전부 |
| `assertKeyNotOwnedByOtherCustomer`(K14) | 새 표의 다른 고객사 키 · 키 잠금 그대로 |
| `judgeImport(client, customer, text)` | 고객사 등록부와 대조(첫 등록 확인은 미리보기도 같은 끝 구간 · 되돌림) |
| `ROLLBACK_HOLD_ACCOUNTS_SQL` | 지금 등록부가 있는 고객사의 계정 ∪ 비운 적 있는 고객사의 계정 ∪ 옛 감사(계정 id) |
| `loadRegistry` · `planRegistryCopy` | **지운다**(1213 복사 = 덧댄 장치) |

### A4. 라우트 `web/api/routes/kakao-sender-profiles.js`

- 주소 = `/api/admin/customers/:customerId/kakao-senders`(server.js 한 줄 · 옛 발송계정 주소 없앰).
- `withCustomer(req, fn)` = BEGIN → 등록부가 비고 확인값 없으면 잠그기 전에 최근 키 앞 구간 → `lockCustomer` → 처음 비었는가 기억 → fn(쓰기 · K14 · 감사) → **처음 비었고 지금 있고 확인값 없음 = `lockCustomerAccounts` → 끝 구간 → K13(실패 = 409 · 전부 되돌림)** → COMMIT. 계정 잠금은 커밋 직전 끝 구간 동안만(Codex 1R #5) · 라우트 셋(프로필 추가 · 일괄 · 붙여넣기)마다 따로 있던 K13 부름이 이 한 곳으로 모인다.
- 읽기 응답에 `accounts`(그 고객사 발송계정 코드 · 이름 · 사용 여부)를 붙인다.
- copy/preview · copy/apply 지움.

### A5. C168 일꾼 `web/api/workers/hanjul-template-sync-worker.js`

- V → Agent → 발송계정(사용 중) → customer_id. 고객사 없음 = no_registry.
- 주인 판정 `ownedBy` = 그 고객사 활성 Agent 중 V 가 한줄로 목록(목록 = V 회사 전부 · 템플릿 0 회사도)에 있는 것은 전부 이 회사 V · **다른 회사 V 가 하나라도 있으면 mapping_conflict**. V 없는 Agent · 목록에 없는 V(아직 안 묶임)는 판정에서 뺀다(D3).
- 넣기 = 고객사마다 트랜잭션 하나 · `pg_try_advisory_xact_lock`(손 쓰기와 같은 열쇠) 못 잡음 = busy(다음 회차) · 주인 다시 확인 · INSERT ON CONFLICT (customer_id, template_code) DO NOTHING · 감사.
- 한줄로는 승인 템플릿 전부를 회차마다 준다(`bito-template-sync.ts:listBitoTemplateCompanies`) → 새 판 첫 회차가 빠진 것을 새 표에 넣는다.
- 한줄로로 돌려주는 결과 꼴(accounts · templates · outcome 값) = 그대로.

### A6. 연동 설정 검사 `web/api/routes/onboarding.js`

- 1035 · 1442 = `registryPresentSql('sa.customer_id')` · 1411 = `registryPresentByAgentSql`(안이 고객사로 바뀜). 문구 「그 Agent 발송계정에」 → 「그 Agent 고객사에」.

### A7. 화면 `web/dashboard`

- `KakaoSenderProfilesSection({ customerId })` · 주소 = 고객사.
- 자리 = `CommercialDetailModal` 의 고객사 요약 바로 아래 고객사 칸 하나(접이식 「카카오 발신프로필」 · 요약 「이 고객사 발송계정 전부에 함께 적용」). `SenderDetailPanel` 의 발송계정별 칸은 지운다.
- 칸 맨 위 안내 「함께 적용되는 발송계정 N개: betterlife, broadwave, unielux」(응답 accounts · 꺼진 계정은 「(꺼짐)」).
- 「같은 고객사 계정에 적용」 단추 · `CopyModal` · 확인 창의 발송계정 열 지움.

## 2. 접수 2 처방 — 보고 켜기 = 발급 · 묶기 = 같은 고객사 따라 자동

### B1. 콘솔 Agent 수정 창(`CommercialAccountsPage.jsx`)

- 「한줄로 발송ID」 = 입력 칸 없음 · 발급됨이면 번호(읽기 전용 · 「발급 후 바꿀 수 없음」) · 없으면 「「보고함」으로 저장하면 다음 번호를 자동으로 발급합니다」.
- `buildAgentEditPayload` = pay_cust_id 를 보내지 않는다(보고 켜기 끄기만).
- 저장 알림 = 「한줄로 발송ID V00xx 를 발급했습니다. 같은 고객사의 다른 발송ID 가 한줄로 회사 하나에 묶여 있으면 2분 안에 그 회사로 자동으로 묶입니다(선불 · 후불과 단가는 한줄로에서 정해 주세요).」
- 서버 `agents.js` 자동 발급(1213 D5) = 그대로 · 손 번호 검사도 그대로(화면이 안 보낼 뿐 · API 호출자 동작 0 변화).

### B2. 게이트웨이 발신번호 거울 일꾼 `web/api/workers/hanjul-sender-sync-worker.js` 회차 끝 한 단계(새 일꾼 · 새 켜기 0)

- 켜기 · 주기 = 그 일꾼 그대로(URL + 토큰 둘 다 · 60초 · 한 회차 하나).
- 7단계(결과 돌려주기 뒤) = 묶음 사실 = V 가 둘 이상인 게이트웨이 고객사마다 `{ customer: 고객사 코드, agentSendIds: [V…] }` · 고객사 = 같은 파일 RESOLVE 와 같은 식(COALESCE(사용 중 발송계정의 customer_id, Agent reseller_id)) · Agent 활성 무관(지운 Agent 는 행이 없음).
- `POST {한줄로}/api/bito-sync/agent-groups` · 실패 · 404(한줄로가 먼저 안 올라감) = 기록만(번호 거울 결과 · 다음 회차 그대로) · 묶임 = 기록.

### B3. 한줄로 입구 `routes/bito-sync.ts` `POST /api/bito-sync/agent-groups`

- 입구 판정 = `checkBitoSyncCaller` 그대로(토큰 + 출발지 · ENV 없으면 503) · 몸통 꼴 틀림 = 400 · 판정 · 쓰기 = CT 하나.

### B4. 한줄로 CT `utils/bito-sender-sync.ts`

- `parseBitoAgentGroups(body)`(순수) = groups 배열 · 고객사 코드 1 ~ 32자 · V 2 ~ 1000개(대문자 · isBitoAgentSendId · 그룹 안 중복 0 · 두 그룹에 같은 V = 꼴 틀림).
- `planBitoAutoBind(groupVs, boundRows, unboundByStaff)`(순수 · 묶을지 정하는 곳 하나):
  - 후보 = 안 묶인 V 전부
  - 후보 없음 → 할 일 0
  - 후보에 사람이 푼 V(해제 기록 있음)가 하나라도 있으면 → 그룹 전체 건너뜀 `unbound_by_staff`(손으로 푼 V 는 다시 자동으로 묶지 않는다 · 사람이 다시 「추가」하는 것은 그대로 · Codex 1R #2) · ★구현 1R #1 고침: 그 V 만 빼고 묶으면 사람이 그 V 를 다른 회사에 다시 넣는 순간을 자동 트랜잭션이 못 봐 회사 둘인 그룹의 새 V 가 한 회사로 감 → 자동은 그룹의 묶인 V(FOR UPDATE) · 안 묶인 V(전부 넣기 · 유일 키)를 다 쥘 때만 넣는다
  - 묶인 V 의 회사 0 → 건너뜀 `first_v_manual`(그 고객사 첫 V 는 사람이 한 번 고른다 · 후보 칩 그대로)
  - 회사 둘 이상 → 건너뜀 `companies_differ`
  - 그 밖 = 후보 전부를 그 회사에 · **선 · 후불 · 단가 = 손 「추가」에서 아무것도 안 고른 것과 같은 값(`parseAgentLedgerFields` 빈 입력 결과 · 단가 미설정)** · 메모 「비토엔진 자동 묶음(같은 고객사 R9026) · 선불/후불 · 단가 확인 필요」. 단가를 다른 V 에서 옮기지 않는다(발송ID 단가는 V 마다 계약 · `admin.ts` 「상속시키지 않는다」 규칙 · 비면 청구서 발행이 `send-usage-aggregation.ts` missingAgentPrices → AGENT_UNIT_PRICE_MISSING 으로 막혀 틀린 청구가 조용히 나가지 않는다 · 지금(안 묶임)은 그 V 발송이 어느 청구에도 안 잡힌다). 단가를 고르지 않으니 1R #1 의 단가 경합이 함께 없어진다.
- `autoBindBitoAgentGroups(groups)` = 그룹마다 트랜잭션 하나: 그룹 V 의 묶인 행 FOR UPDATE · 후보가 있으면 손 해제 기록 읽기 → plan → INSERT … ON CONFLICT (agent_send_id) DO NOTHING RETURNING → **하나라도 못 넣었으면 그 그룹 전부 되돌림**(그 사이 사람이 묶음 · 다음 회차에 새로 판정 · Codex 1R #1) → **넣은 V 의 해제 기록을 새 문장으로 다시 읽어 하나라도 있으면 그 그룹 전부 되돌림**(읽은 뒤 사람이 추가하고 푼 경우 · Codex 2R #3 · 사람의 추가는 넣기 전이면 위 충돌로 · 넣은 뒤면 고유 색인에서 기다렸다 23505 로 끝나 그 사이가 없다) → COMMIT. 결과 = V 마다 bound / skipped(사유).
- 결정이 있는 V(행 있음 · 해제 기록 있음)는 자동 대상이 아니다 = 자동은 아무도 결정하지 않은 V 만 넣는다. 기록이 없던 배포 전 해제 = §7 Q7 (한줄로 배포 뒤 · 게이트웨이 API 전 · 그룹 안 안 묶인 V = 0 · 1214 실측 0).
- 손 해제 기록 = 기존 `audit_logs`(새 표 · DDL 0 · 감사를 상태 원장으로 읽는 선례 = `billing-type-history.ts`) · action `agent_id_unbind` · target_type `company` · target_id 회사 · details `{ agentSendId }`.
- `unbindCompanyAgentId(companyId, rowId, req)`(새 · `companies.ts DELETE` 가 부름) = 트랜잭션 하나에 지우기(RETURNING agent_send_id) + 기록(`recordAuditLogStrict` 에 client 인자 하나 추가 · 기존 부르는 곳 그대로) · 둘 다 되거나 둘 다 안 된다 · 응답 · 404 · 503 = 지금 그대로.

## 3. 미가입 · 직접발송 회사 동작 변화 0 증명

| 바뀌는 자리 | 닿는 회사 | 미가입 · 직접발송 회사 |
|---|---|---|
| 게이트웨이 등록부 · 엔진 · 일꾼 · 화면 | 게이트웨이 카카오 접수 | 한줄로 직접발송은 게이트웨이를 안 거침(QTmsg · 웹 발송) · 0 |
| 게이트웨이 Agent 수정 창 · 묶음 단계 | 게이트웨이 Agent | 0 |
| 한줄로 `POST /api/bito-sync/agent-groups` | V 가 이미 묶인 회사(넣는 회사 = 묶인 V 의 회사 하나뿐) | V 행이 없는 회사에는 넣을 길 0 |
| 한줄로 발송ID 해제(DELETE) | 해제하는 그 행 | 지우는 행 · 응답 그대로 + 감사 한 줄 · 해제 안 하는 회사 0 |

## 4. 영향표(소비처 전수 · grep 근거 = 흐름 표 §1)

| 대상 | 소비처 | 처리 |
|---|---|---|
| 등록부 표 | 엔진 SQL 1 · 스키마 확인 1 · 라우트 · CT · C168 · 온보딩 3 | 전부 새 표(A2 ~ A6) · 옛 표를 읽고 쓰는 코드 0(구현 뒤 grep 0 확인) |
| 등록부 주소 | 대시보드 구역 1 · server.js 1 · 시험 | 고객사 주소 |
| `registryPresent*` | 온보딩 3 | 고객사 |
| 등록부 판정 문구 | 엔진 셋 · 대시보드 안내 | 고객사 |
| 최근 키 식 | CT recentKeys 1 · 배포 전 실측 | `kakao_row_sender_key` |
| pay_cust_id 화면 | 수정 창 · payload · 알림 | B1 · 하위 ID 표 · 지갑 · 청구 표시 = 그대로 |
| company_agent_ids 쓰기 | companies.ts 3 · admin.ts 1 · pay-mappings.ts 1 · **새 CT 1** | 자동 = 넣기만 · 해제 = 같은 지우기 + 기록 · UPDATE(2391) = 발송ID 칸을 안 바꿈(메모 · 돈 칸만) · 읽는 17파일 = 묶인 V 가 하나 늘 뿐(사람이 아무것도 안 고르고 묶은 것과 같은 꼴) |
| `recordAuditLogStrict` | admin.ts 2592 · audit-log.ts 45 | 인자 하나 추가(없으면 지금 그대로) |

## 5. 계약 시험 · 변이

| 시험 | 고정하는 것 | 변이(빨간불이어야) |
|---|---|---|
| Go PG `engine/kakao_sender_profile_postgres_test.go` | 같은 고객사 다른 발송계정 Agent 둘 = 같은 판정 · 나중 만든 발송계정 Agent 도 같음 · 다른 고객사 Agent = 등록부 없음 | 엔진 SQL 을 발송계정 조인으로 되돌림 |
| Go PG `engine/kakao_row_sender_key_postgres_test.go`(새) | 같은 입력 표(표준 칸 · payload 별칭 대소문자 · 빈 값 다음 별칭 · 브랜드 본문 표식 있음 / 없음 · payload 가 본문 덮음 · 본문 JSON 아님 · 알림톡 본문 JSON 무시 · payload 배열)에서 `RowKakaoKeys` 키 = SQL 함수 값 | SQL 함수에서 브랜드 본문 줄 뺌 · 별칭 하나 뺌 |
| Go PG `queue/kakao_sender_schema_postgres_test.go` | 새 표 제약(기본 하나 · 중지 기본 불가 · 키 전역 하나 · 다른 고객사 프로필 매핑 불가) · 고객사 삭제 연쇄 · 기동 게이트(새 함수 포함) | 키 UNIQUE 뺌 |
| 관리 API PG `kakao-sender-profiles-postgres-test.js` | 고객사 주소 쓰기 → 엔진 SQL 이 그 고객사 모든 계정에서 봄 · K13 = 고객사 계정 전부 · payload 키 포함 · 확인 대기(앞 구간) 중 계정 접수 잠금 안 막힘 · K14 · 마지막 삭제 확인 · 복사 주소 404 | K13 계정 잠금 뺌 · 최근 키를 계정 하나로 · 표준 칸만 |
| 관리 API PG `migration-108-postgres-test.js`(새 · 자체 스키마) | 옛 표 꼴 셋(같음 · 빔 + 있음 · 다름) → 108 = 합침 · 합침 · RAISE · 고객사 없음 RAISE · 두 고객사 키 RAISE · 다시 돌림 0 | 꼴 비교에서 꺼진 계정 뺌 · 빈 표 확인 뺌 |
| `hanjul-template-sync-test.js` · PG | 고객사 단위 넣기 · V 없는 Agent 무시 · 다른 회사 V = mapping_conflict · 손 쓰기 잠금 중 busy | 주인 판정을 옛 「전부 V」로 |
| `hanjul-sender-sync-test.js`(추가) | 회차 끝 묶음 POST · V 둘 이상 고객사만 · 몸통 꼴 · 묶음 POST 실패여도 번호 결과는 이미 보냄 · 목록 실패 회차 = 묶음 POST 0 | 한 개 그룹 보냄 · 목록 실패에도 보냄 |
| 대시보드 `test-kakao-registry-paging-1213.mjs` · `test-commercial-account-edit.mjs` | 고객사 주소 · 상세 창 고객사 칸 하나 · 복사 단추 0 · 수정 창 입력 칸 0 · payload 에 pay_cust_id 0 | 입력 칸 되살림 |
| 한줄로 `bito-agent-autobind-1214.test.ts`(새 · 순수) | plan 표(할 일 0 · 첫 V · 회사 둘 · 손 해제 V 제외 · 묶음 = 빈 입력 값) · parse 꼴 | 손 해제 제외 뺌 · 회사 둘에 묶음 |
| 한줄로 `bito-agent-autobind-1214.pg.test.ts`(새) | 실 PG 넣기 · 두 번 돌려도 하나 · 그 사이 사람이 하나 묶음 = 그 그룹 0 줄 · 해제 = 지우기 + 기록 한 줄 · 해제 뒤 자동 0 · 다시 손으로 묶기 가능 · 기록 읽은 뒤 사람이 추가 → 해제 커밋 → 자동 넣기 순서 = 그 그룹 0 줄 | ON CONFLICT 뺌 · 전부 되돌림 뺌 · 다시 읽기 뺌 |
| 관리 API PG `migration-108-postgres-test.js`(같은 파일 추가) | 108 뒤 옛 표 직접 INSERT · UPDATE · DELETE = 막힘 · 발송계정 삭제 연쇄 · 고객사 삭제 연쇄 = 됨(옛 줄 사라짐 · 새 표는 고객사가 남으면 그대로) | 트리거 뺌 · 깊이 조건 뺌 |

## 6. 배포 순서(deployOrder) · 되돌리기

엔진과 연동 설정 검사가 서로 다른 등록부를 보는 구간이 「검사가 더 엄격한 쪽」으로만 생기게 엔진을 먼저 올린다(Codex 1R #4).

0. 한줄로 백엔드(입구 · CT · 해제 기록) → §7 Q7(늦으면 게이트웨이 묶음 POST = 404 기록만 · 쓰기 0)
1. 게이트웨이 108 DDL(새 표 · 새 함수 · 옮겨 담기 · 옛 표 얼리기 · 이때 엔진 · API 는 옛 판 = 옛 표만 읽음 · 옛 표 = 108 시점 그대로라 새 표와 같다 · 충돌이면 RAISE 로 전부 되돌아감) · 실행 시각을 적어 둔다
2. §7 Q4 · Q5(0 이 아니면 여기서 멈춤 · 되돌리기 DDL = 얼리기 트리거 지우기 · 새 표는 남김 · 108 을 다시 적용하면 얼리기가 없으니 새 표를 비우고 옛 표에서 다시 옮긴다 = ★구현 1R #2 · 108 은 첫 문장에서 옛 두 표를 잠가 옮기는 사이 옛 판 쓰기가 빠지지 않는다 = ★구현 1R #1)
3. gateway 바이너리(엔진 = 고객사 등록부 · 108 없으면 기동 게이트가 막음). 이 구간 옛 API = 연동 설정 검사가 계정 등록부를 봐 broadwave · unielux 는 「등록부 없음 = 키 필수」(더 엄격) · 옛 표가 얼어 엔진이 보는 새 표와 갈라질 쓰기 0
4. 관리 API(라우트 · CT · 일꾼 둘 · server.js 주소 한 줄) → 대시보드
- 되돌리기 = 얼리기 트리거 지우기(DDL 한 줄) → API 옛 판 → 바이너리 옛 판(같은 구간 꼴) · 옛 판은 옛 표(108 시점 그대로)를 읽는다 · 108 뒤 새 표 편집분은 옛 표에 없음 → 되돌린 뒤 다시 넣는다. 옛 표 지우기 = 다음 배포 별도 DDL.
- ★1216 배포 결과 = 한줄로 45a1c63f(19:57) → Q7 0 → 108 21:03:54(프로필 18 = 18 · 연결 647 = 647 · 얼리기 트리거 2) → 109 21:04:32(아이티앤 · 런소프트 이관 장치 같이 · Harold 「네, 같이 진행」 · 한 커밋 d0e3fa6) → Q4 0(새로 걸리는 계정 80 · 81 · 30일 카카오 0) → 바이너리 21:13(새 PID ERROR 0 · Agent 다시 붙음 15) → 관리 API 9파일 21:26(실패 줄 0 · 받는 문 401 · 재시작 사이 REST 502 1건 = 프로웨어) → 대시보드 21:49 · 결과 원문 = 원장 C188-S0 ~ C188-G2

## 7. 배포 운영 읽기(.65)

- Q4(108 뒤 · 바이너리 전) 등록부가 새로 걸리는 계정(같은 고객사에 등록부가 있는데 그 계정엔 옛 등록부가 없음)의 최근 30일 카카오 키(`kakao_row_sender_key`) 중 고객사 등록부 사용 중 키에 없는 것 · 그 계정들의 키 없는 접수 중 템플릿이 고객사 연결에 없는 건 수
- Q5(F1 · 같은 때) 최근 30일 접수가 있는 켜진 Agent 중 V 없음 · 보고 꺼짐
  - ★1216 실측 = 30일 접수 묶음 집계가 .65 에서 120초 넘어 멈춤 → 접속 이력(account_access_event 의 agent_id · last_seen_at 인덱스) 30일 대용 + 후보만 오늘 접수 수 · 결과 = api-gihoi-api-01 이 V 없이 API 접수(BUGS B-1216-5) · 대용이라 30일 접수 전수는 미검증
- Q7(한줄로 배포 뒤 · 게이트웨이 API 전) .65 = V 가 둘 이상인 게이트웨이 고객사의 V 목록 → .62 = 그중 company_agent_ids 에도 없고 해제 기록(audit_logs agent_id_unbind)도 없는 V = 0(1214 실측 = 게이트웨이 V 29개 전부 묶임). 0 이 아니면 그 V 마다 사람이 정한다: 묶을 회사가 맞으면 손 「추가」 · 묶지 않으면 해제 기록 한 줄만 넣는 서버 명령 하나(매핑 0 · 한 문장 · Codex 3R #2) → Q7 다시 = 0
- (Q1 고객사 없는 계정 등록부 · Q2 꼴 다름 · Q3 두 고객사 키 = 108 이 RAISE 로 직접 막는다)

## 8. 직원 지시문(구현 뒤 · 배포 뒤 그대로 보냄)

- 접수 1: 비토엔진 콘솔 → 왼쪽 「고객사」 → 베터라이프 줄 → 상세 → 「카카오 발신프로필」을 펼쳐 줘. 프로필 2개 · 템플릿 45개가 보이고, 위 안내에 betterlife, broadwave, unielux 셋이 함께 적용된다고 나오면 돼. 그다음 아무 발송계정을 눌러도 발송계정 칸에는 카카오 발신프로필이 따로 안 나오는지 봐 줘
- 접수 2: V 없는 Agent 하나를 수정 창으로 열면 「한줄로 발송ID」에 입력 칸 없이 「「보고함」으로 저장하면 … 자동으로 발급합니다」만 보여. 보고함으로 저장하면 알림에 V 번호가 나오고, 같은 고객사 다른 V 가 한줄로에 묶여 있으면 2분 뒤 한줄로 슈퍼관리자 → 그 회사 → 에이전트 발송ID 매핑 표에 그 번호가 「비토엔진 자동 묶음」 메모로 들어와 있어. 그 줄에서 선불 · 후불이랑 단가를 정해 주면 돼
- 실측 1건(발송 · 돈): 베터라이프 broadwave Agent 로 발신프로필 키 없이 베터라이프 등록부에 연결된 템플릿 코드로 알림톡 1건(받는 번호 = 직원 본인) → 접수되고 결과가 성공인지 · 한줄로 청구 표에 그 V 줄이 생기는지
- ★1216 전달 = 접수 1 만 채팅으로(화면 소스 대조 · 메뉴 이름 「고객사」 = App.jsx · 칸 요약 「이 고객사 발송계정 전부에 함께 적용」 · 안내 「함께 적용되는 발송계정 N개: …」) · 접수 2 · 실측 = 시험만 해도 실제 V 발급 · 청구 보고가 켜져서 다음 실제 발급 때 그 자리에서(유에스소프트 8개 보고함 발급 또는 이관 날 아이티앤 · 런소프트 · broadwave 는 1216 까지 접속 기록 0)
