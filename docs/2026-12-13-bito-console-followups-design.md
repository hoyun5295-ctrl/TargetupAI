# 비토 게이트웨이 콘솔 추가 과제 셋 설계서(2026-12-13)

출처 = `docs/2026-12-13-bito-console-five-tickets-design.md` §5 발견 목록 · 같은 날 Harold 지시 「제안된 작업 여기서 3개 다 하고 마무리해」.
저장소 = bito-gateway(B · A) · targetup(C). 순서 = B → A → C(각각 설계 Codex approve → 구현 → 구현 Codex approve).

## B. 카카오 등록부 편집이 계정 잠금을 쥔 채 최근 키(최대 5초)를 읽는다

### B-1 흐름 표(발송계정 행 `sender_account` 잠금을 잡는 자리 전수 · `FOR (UPDATE|NO KEY UPDATE|SHARE|KEY SHARE)` · `UPDATE sender_account` · `DELETE FROM sender_account` grep · Go 엔진 포함)

| # | 자리 | 잠금 | 쥐는 시간 | 등록부 편집과 |
|---|---|---|---|---|
| 1 | 등록부 쓰기 `routes/kakao-sender-profiles.js:withAccount` → `registry.lockAccount` | `FOR UPDATE` | 트랜잭션 끝까지 | — |
| 2 | 그 안의 K13 `registry.assertRecentKeysAcknowledged` → `recentKeys`(message_request 30일 · 5초 상한) | (1 을 쥔 채) | 최대 5초 | **느린 읽기를 잠금 아래에서** |
| 3 | 2 를 부르는 경로 = 프로필 추가(150) · 최근 키 일괄 등록(183) · 붙여넣기 저장(365) | 등록부가 비어 있고 확인값 없을 때만 | | |
| 4 | 같은 고객사 적용 `copy/apply` | 잠그기 전에 최근 키를 읽음(D7) | ms | 이미 해결 |
| 5 | 붙여넣기 미리보기 `import/preview` | `lockAccount` | ms(최근 키 안 읽음) | 문제 없음 |
| 6 | 엔진 발송 `internal/gateway/engine/sender.go:939` | `FOR SHARE OF aa, sa` | 공급사 호출 끝까지 | 1 과 충돌(기다림) |
| 7 | 엔진 접수 `message_request` INSERT 외래키 | `FOR KEY SHARE` | 문장 하나 | 1 과 충돌 |
| 8 | C168 일꾼 `workers/hanjul-template-sync-worker.js:141` | `FOR KEY SHARE` · lock_timeout → busy | ms | 1 과 충돌 = **설계상 한 줄로 세움**(119 주석) |
| 9 | 한줄로 발신 일꾼 `hanjul-sender-sync-worker.js:90` | `FOR SHARE NOWAIT` | ms | 1 과 충돌 → NOWAIT 실패 = 다음 회차 |
| 10 | 발송계정 수정 · 삭제 `sender-accounts.js` 345 · 487 · 545 · 763 · 상용화 `commercialization.js` 642 · 666 · 796 · 과금 `billing-admin.js` 471 · 520 · 공개 계정 `public-account.js` 346 · 고객사 `resellers.js` 521 | `FOR UPDATE` · `FOR SHARE` · `UPDATE` | 각자 | 1 과 충돌 |

= 등록부가 처음 생기는 저장(확인값 없이 누른 첫 번)마다 그 계정의 **발송(6)과 접수(7)가 최대 5초 멈춘다.**

### B-2 카드의 처방 후보(`FOR NO KEY UPDATE`)를 고르지 않는 근거

- 6(엔진 발송 `FOR SHARE`)은 `FOR NO KEY UPDATE` 와도 충돌한다 → 발송 대기는 그대로 남는다(접수 7 만 풀림).
- 8(C168 일꾼 `FOR KEY SHARE`)은 `FOR NO KEY UPDATE` 와 충돌하지 않는다 → 손 쓰기와 일꾼이 한 줄로 서던 계약(일꾼 119 주석 · 설계 §3-2 ⑦)이 깨진다.
- 뿌리는 잠금 세기가 아니라 **잠금을 쥔 채 느린 읽기**(2)다. 잠금 세기를 바꾸면 소비처 10곳의 충돌 표가 모두 바뀐다.

### B-3 처방(1안)

- 뿌리 한 줄 = 등록부 쓰기가 계정 잠금을 쥔 채 최근 키(최대 5초)를 읽는다.
- 소유 = `routes/kakao-sender-profiles.js:withAccount`(잠금 시작 한 곳) · `services/kakao-sender-registry.js:assertRecentKeysAcknowledged`(K13 판정 한 곳).
- 최근 키 읽기를 **시각으로 나눈 두 구간**으로 쪼갠다. 30일 중 긴 앞 구간(`created_at >= NOW() - 30일 AND created_at < cut`)은 잠그기 전에, 짧은 끝 구간(`created_at >= cut` · **위 끝 없음** = 잠근 뒤 문장에서 보이는 행 전부 · 트랜잭션 `NOW()` 를 위 끝으로 쓰지 않는다 · Codex 설계 2R #1)은 잠근 뒤에 읽는다. 끝 구간은 인덱스 `message_request (sender_account_id, created_at)`(015) 의 짧은 범위다(진행 중인 가장 오래된 트랜잭션 시작부터).
- `withAccount(req, fn, { acknowledged })`:
  1. `BEGIN`
  2. `acknowledged !== true` 이고 잠금 없이 센 등록부 프로필 수가 0 이면 `pre = registry.readRecentKeysBeforeLock(client, id)` = `cut = LEAST(NOW(), 이 DB 의 다른 클라이언트 트랜잭션 가장 이른 xact_start)`(접수 `created_at` = 접수 트랜잭션 시작 · 먼저 읽기가 못 본 행은 그때 진행 중이거나 그 뒤 시작한 트랜잭션 것이라 `created_at ≥ cut` · 정책 잠금에서 오래 기다린 접수 포함 · Codex 구현 1R #1) · 권한이 없어 가려진 세션(`<insufficient privilege>`)이 있으면 경계를 알 수 없어 `null` = 먼저 읽기 없이 지금 동작 · `recentKeys(client, id, { before: cut })`(같은 연결 savepoint · 5초 상한 · 행 잠금 없음).
  3. `lockAccount` → `fn(client, account, pre)`.
- `assertRecentKeysAcknowledged(client, id, newKeys, acknowledged, pre)`:
  - 확인값 = 지금처럼 읽지 않는다.
  - `pre` 있음 = 잠근 뒤 `recentKeys(client, id, { since: pre.cut })`(끝 구간 · 같은 5초 상한 · 넘치면 「확인 못 함」 409 = 지금과 같은 안전 쪽) → 두 구간을 합친다(구간이 겹치지 않아 건수 합 · 마지막 시각 큰 값 = 지금 한 번 읽기와 같은 값).
  - `pre` 없음(잠금 밖에서는 등록부가 있었는데 잠금 아래에서 비어 있음 = 그 사이 마지막 프로필이 지워진 드문 경합) = 지금처럼 잠금 아래에서 30일 전부 읽는다.
- 호출부 셋(프로필 추가 · 일괄 등록 · 붙여넣기 저장)이 `withAccount(..., { acknowledged: body.acknowledge_recent_keys })` 로 열고 `pre` 를 넘긴다. 같은 고객사 적용(4)은 변경 0.
- 잠금 세기 · 엔진 · 일꾼 · 마이그레이션 변경 0.
- 판정 경계(Codex 설계 1R #1): 먼저 읽기 뒤 · 잠그기 전에 커밋된 접수는 `created_at`(= 접수 문장 시작 시각 · `DEFAULT NOW()` · 접수 = 문장 하나 `internal/gateway/queue/writer.go` · `registry.go` INSERT)이 `cut` 뒤라 끝 구간이 잡는다 = 지금(잠근 뒤 30일 읽기)과 같은 409 · 같은 detail. 잠근 뒤에는 새 접수가 외래키에서 기다리므로 지금과 같다.
- 등록부가 이미 있는 계정의 저장 = 잠금 없는 세기 한 번(ms)만 더해지고 최근 키는 읽지 않는다(지금과 같음).

### B-4 시험

- `web/api/test/kakao-sender-profiles-postgres-test.js`(추가 · pg 사슬): 다른 연결이 `message_request` 에 `ACCESS EXCLUSIVE` 잠금을 쥐어 최근 키 읽기를 붙잡은 동안, 등록부가 빈 계정에 확인값 없이 ① 프로필 추가 ② 일괄 등록 ③ 붙여넣기 저장을 보내고, 셋째 연결이 그 계정 행 `FOR SHARE NOWAIT`(엔진 발송) · `FOR KEY SHARE NOWAIT`(접수 외래키)를 **곧바로** 얻는다(고치기 전 = 55P03). 잠금을 풀면 요청은 409 `RECENT_KEYS_UNREGISTERED` · 행 0.
- 확인값을 넣은 저장 = 최근 키를 읽지 않는다(지금 동작 · 같은 시험에서 붙잡힌 채로도 바로 끝남).
- 먼저 읽기 뒤 · 잠그기 전 접수(Codex 설계 1R #1 · 2R #1): 요청 전에 그 계정에 방금 시각(`cut` 뒤) 행 하나를 미리 넣어 둔다(두 구간 경계 확인용). 다른 연결이 계정 행 `FOR SHARE`(엔진 발송)를 쥐어 요청의 잠금을 붙잡은 동안(먼저 읽기는 끝난 뒤) 또 다른 연결이 새 키로 `message_request` 를 넣고 커밋 → 잠금을 풀면 409 detail 에 그 새 키가 있고, 키마다 건수 · 마지막 시각이 같은 순간 따로 센 30일 한 번 읽기(`GET /recent-keys`)와 같다.
- 변이: `withAccount` 의 먼저 읽기를 빼면 빨간불 · 끝 구간 읽기를 빼면 빨간불(새 키 빠짐) · 앞 구간 `before` 를 빼면 빨간불(미리 넣은 방금 행을 두 번 셈).

### B-5 직원 지시문 · 배포

- 화면 변화 0(같은 409 · 같은 문구) = 직원 확인 칸 없음. 배포 = API 재시작(DDL 없음).
- 6원칙 ⑤ 실측(배포 뒤 Harold): 등록부가 빈 발송계정 하나에 확인값 없이 첫 프로필을 넣는 동안 그 계정의 발송이 멈추지 않았는지 = 그 시각 전후 그 계정 접수 · 발송 시각 대조 서버 한 줄(보고 때 드림).

## A. 콘솔 표가 끝없이 늘어도 쪽이 없다(R73 · 전 화면)

### A-1 흐름 표(App 에서 닿는 화면의 `<DataTable` · `<tbody` 전수 · 닿지 않는 옛 화면 ResellersPage · RoutesPage · SettingsPage 제외)

이미 쪽을 나눈 표(`pageRows` = usePagedRows · 서버 쪽 = 쪽 번호를 서버에 보냄: 알림 이력 · 과금 원장 · 수신거부 · 감사 로그 · 발송 이력 둘 · 차단 이력 · 통계 · 자체 쪽: FleetRolloutPanel · RemoteDeployHistoryPanel `pagination.items` · RoutingPage 회선 `bindPageView` · 정산 고객사 `CustomerTable`)는 그대로 두고 시험 목록에 올린다. 나머지:

| # | 표 | 소유(파일:함수) | 행 출처 · 상한 | 처방 |
|---|---|---|---|---|
| 1 | 선택 고객사 하위 ID | CommercialAccountsPage.jsx:SelectedHierarchyPanel | 고객사 발송계정 + Agent · 상한 없음(대량 발급 50씩 반복) | usePagedRows |
| 2 | 상세 Agent | CommercialAccountsPage.jsx:AgentPanel | 발송계정 Agent · 상한 없음 | usePagedRows |
| 3 | 과금잔액 | CommercialAccountsPage.jsx:BillingPanel | 고객사 지갑 · 상한 없음 | usePagedRows |
| 4 | 과금 원장 | CommercialAccountsPage.jsx:BillingPanel | 지갑마다 80 · 지갑 수만큼 | usePagedRows |
| 5~8 | 라우팅 그룹 상세 회선 · 발송계정 · 고객사 · Agent | RoutingPage.jsx:RoutingPage | 그룹 상세 · 상한 없음 | usePagedRows 넷(컴포넌트 맨 위) |
| 9 | 라우팅 그룹 목록 | RoutingPage.jsx:RoutingPage | 그룹 전부 | usePagedRows |
| 10 | 운영 대시보드 Agent 준비(두 화면) | OperationsDashboardPage.jsx | readiness.agents 전부 | usePagedRows 하나를 두 표가 같이 |
| 11 | 운영 Agent 동작(두 화면) | OperationsDashboardPage.jsx | agent-operational 전부 | usePagedRows 하나 |
| 12 | Agent 업그레이드 | OperationsDashboardPage.jsx | 상한 200 | usePagedRows |
| 13 | 결과 미전달 | OperationsDashboardPage.jsx | 상한 500 | usePagedRows(「전부 다시 보내기」 = 쪽과 무관하게 전부 · 지금 그대로) |
| 14 | 과금 대조 | BillingPage.jsx | 상한 300 | usePagedRows |
| 15 | 월 청구서 | BillingPage.jsx | 고객사 · 발송계정 · Agent 조합 · 상한 없음 | usePagedRows |
| 16 | 정산 하위 사용자 ID | BillingReportPage.jsx:UserTable | 고객사 Agent · 상한 없음 | usePagedRows |
| 17 | 정산 일별 사용 | BillingReportPage.jsx:DailyTable | 날짜 × 발송계정 × Agent | usePagedRows |
| 18 | AI 이상 징후 | AIOpsPage.jsx | Agent × 회선 이상 · 상한 없음 | usePagedRows |
| 19 | 대사 증명(하루) | ReconciliationPage.jsx | 고객사 · Agent 줄 · 상한 없음 | usePagedRows |
| 20 | 접속 이력 창 | AccessHistoryModal.jsx | 서버 1쪽 100 고정 · 101번째부터 **보이지 않음**(서버는 total 을 줌) | 서버 쪽(page · 20 · total) + 늦게 온 응답 버림(요청 번호) |
| 21 | 과금 요약 사업자 표의 펼친 지갑 줄(Codex 설계 1R #1) | BillingPage.jsx:BillingPage | 사업자 줄은 20씩 나뉘지만 펼친 지갑 줄(선불 = 기본 펼침)은 사업자마다 전부 | 표시 줄(사업자 줄 + 펼친 지갑 줄)을 한 목록(`billingDisplayRows`)으로 20줄씩 · 쪽 첫 줄이 지갑이면 **줄을 더하지 않고** 그 지갑 줄 이름 칸에 그 사업자의 접기 버튼(사업자 줄과 같은 `toggleExpanded`) + 「사업자 코드 · 이름 이어서」 표시(한 쪽 = 그려지는 줄 20 이하 · 이어지는 쪽에서도 그 사업자를 접음 · 이어서 칸에서 접으면 그 사업자 줄이 있는 쪽으로 옮기고 그 줄 접기 · 펼치기 버튼에 포커스(사업자 줄 위치는 자기 지갑을 접어도 그대로 = 접기 전 표시 목록의 위치로 쪽 계산) · Codex 설계 2R #1 · 3R #1 · 4R #1) · 쪽 넘김 문구 = 「사업자 N곳 · 줄 M개 · 페이지당 20줄」(`OpsPagination` 선택 칸 `summary` · 다른 곳 문구 그대로) · 펼침 · 모두 펼치기 · 거르기 그대로 · 펼치고 접어도 보던 쪽 유지(`resetOn` = 거르기 칩 + 검색어) |

이유 붙은 예외(쪽 없음 · 시험에 이유와 지키는 조건을 함께 적는다):

| 표 | 이유 | 시험이 지키는 조건 |
|---|---|---|
| FleetRolloutPanel 단계 설정 `stagePlan` | 배포 단계(고정 몇 줄) | — |
| JourneyReceipt `data.attempts` | 메시지 한 건의 전송 시도 | — |
| KakaoSenderProfilesSection 최근 키 둘 | 키 종류별 한 줄(1213 시험과 같은 이유) | — |
| OperationsDashboard `phaseRows` 둘 | 파이프라인 단계(고정) | — |
| ReconciliationPage `MonthSheet` `d.days` | 한 달 날짜(31 이하) | — |
| SenderNumberPage 붙여넣기 미리보기 | 8줄만 자름 | `.slice(0, 8)` |
| BillingReportPage `UnitPriceTable` | 메시지 종류별 단가(고정) | — |
| CommercialAccountsPage 대량 발급 결과 · 설치 묶음 표 | 한 번 발급 최대 50 · 토큰은 지금 한 번만 보임(한 화면에서 다 봐야 함) | `BULK_MAX_COUNT = 50` |
| SpecAccountsPage 인증서 창 | 계정 하나의 인증서 | — |
| DispatchControlPage 켜진 보류 | 운영자가 켠 보류만(풀면 빠짐) | — |
| AlertSettingsPage 알림 규칙 | 운영자가 만든 규칙 | — |
| PipelinePage `CompactTable` | 부품 · 부르는 쪽이 서버 쪽 | PipelinePage `<Pagination` |
| App.jsx `DashboardPage` · `QueuePage` | 렌더되지 않는 옛 함수 | `<DashboardPage` · `<QueuePage` 0곳 |

### A-2 처방

- 뿌리 한 줄 = 화면 표가 받은 목록을 그대로 다 그린다(쪽 CT 를 거치지 않는 표가 남아 있다).
- CT = `components/usePagedRows.js:usePagedRows`(20줄) + `components/ops-ui.jsx:OpsPagination`(R73 · 새 CT 0). 표마다 `const xPage = usePagedRows(list)` 를 그 컴포넌트 맨 위(조건 · 반복 밖 = 훅 규칙)에 두고 표는 `xPage.pageRows`, 표 아래 `{xPage.total > 0 && <OpsPagination page={xPage.page} total={xPage.total} limit={xPage.limit} onChange={xPage.setPage} />}`.
- 합계 · 건수 · 「전부」 동작은 쪽이 아니라 원래 목록을 그대로 쓴다(합계 줄 · 요약 카드 · 전부 다시 보내기 = 변경 0).
- 접속 이력 창 = `buildAccessQuery` 에 `page` 를 싣고 `limit` 20 · 응답 `pagination.total` 로 `OpsPagination` · 기간을 바꾸면 1쪽 · 요청 번호로 늦게 온 응답을 버린다 · 빈 쪽이 오면(2쪽 이상) 「total 로 계산한 마지막 쪽」과 「한 쪽 앞」 중 작은 쪽으로 다시 부른다(기간 경계를 넘어 줄어든 경우 · 건수와 목록 사이에 한 줄이 빠진 경우 모두 앞으로만 가므로 끝난다 · Codex 설계 1R #3 · 2R #3) · 「기록이 없습니다」 = 1쪽이 비었을 때만.
- 주기 새로고침 표가 보던 쪽을 잃지 않게(Codex 설계 1R #2) = CT `usePagedRows(rows, limit, resetOn)` 셋째 인자: 첫 쪽으로 돌아가는 때 = `resetOn` 이 바뀔 때(주지 않으면 지금처럼 목록 길이 = 지금 쓰는 곳 동작 0 변경) · 쪽 수가 줄면 마지막 쪽으로 보정한 값을 상태에도 저장(`setPage(p => Math.min(p, pages))` 함수형 갱신 · 목록이 다시 늘어도 보던 쪽에 머묾 · Codex 설계 2R #2). 1쪽 되돌림 효과를 먼저 선언해 같은 그리기에서 둘 다 돌면 함수형 갱신이 1 을 받아 1쪽 그대로 — `resetOn` 을 주지 않은 호출은 지금처럼 길이가 바뀌면 1쪽. 이번에 나누는 표는 모두 조회 대상 · 거르기 값을 `resetOn` 으로 준다(운영 대시보드 · AI 이상 징후처럼 주기로 다시 받는 목록이 늘거나 줄어도 보던 쪽 유지). 이미 쓰는 주기 표 셋(LineMonitorPage 회선 = 검색어 · ConsolePage 회선 · DispatchControlPage Agent)도 같은 뿌리라 함께 `resetOn` 을 준다.
- 구현 1R(Codex) 뿌리 한 줄 = 쪽 · 1쪽 되돌림이 「고른 조건」에 묶이고 「받아 온 결과」에 묶이지 않았다(응답 전 옛 줄에서 넘긴 쪽이 새 결과에 남음 · 접속 이력 창은 옛 줄 · 옛 건수가 새 쪽 번호 아래 보임). 처방 = `resetOn` = 받아 온 결과의 조건(대사 = 응답 `day` · AI 이상 = 결과와 함께 저장한 `anomalyKey` · 과금 대조 · 월청구 = 결과와 함께 저장한 `reconcileKey` · `invoiceKey`) · 접속 이력 창 = 결과를 조건 키와 한 벌로 저장하고 지금 조건의 결과만 그림(아니면 「불러오는 중」 · 쪽 넘김 숨김). 그 밖 `resetOn` 은 이미 결과에 묶임(하위 ID = 고른 고객사의 상세만 보임 `selectedDetail` · 라우팅 상세 = `routeDetail.id` · 정산 리포트 = `statement` · 발송계정 고르기 · 찾기 · 정렬 = 같은 그리기 안 거르기). CT 보정은 목록이 비었을 때 하지 않고 다시 들어올 때 한다(다시 읽는 동안 비우는 하위 ID 표가 수정 · 삭제 뒤 보던 쪽을 잃지 않게 · 0건 뒤 1쪽 분량이면 그때 1쪽 저장 · 구현 2R #1).
- 계약 시험 `web/dashboard/scripts/test-console-table-paging-1213.mjs`(1213 등록부 시험 1 의 전 화면판): `src/App.jsx` 에서 정적 · 동적 import 를 따라 닿는 `.jsx` 를 모두 모으고, 파일마다 `<DataTable data={…}>` 식과 `<tbody>` 안의 **행 map 전부**(map 괄호 안 첫 JSX 태그가 `<tr` 인 것 · 첫 map 만이 아니라 안쪽 행 map 까지 · Codex 설계 1R #1) 앞 식을 뽑아 `파일:함수:식` 으로 판정한다 — `이름.pageRows` 면 그 파일에 `const 이름 = usePagedRows(` 와 `<OpsPagination page={이름.page} total={이름.total} limit={이름.limit} onChange={이름.setPage}` 가 있어야 하고, 아니면 서버 쪽 · 자체 쪽 목록(그 파일에 쪽 넘김이 있어야 함) 또는 이유 붙은 예외 목록에 있어야 한다. 목록에 있는데 표가 없는 줄(낡은 예외)도 실패.
- 변이: 표 하나를 `xPage.pageRows` → 원래 목록으로 되돌리면 빨간불 · 예외 하나의 조건(`.slice(0, 8)` · `<DashboardPage` 0곳)을 깨면 빨간불.

### A-3 직원 지시문 · 배포

- 화면 배포(콘솔 빌드)만 · API 변경 0 · DDL 0. 직원 지시문 = 보고 때 채팅으로(표 넷 이상 대표 화면: 하위 ID 표 · 라우팅 그룹 목록 · 운영 대시보드 결과 미전달 · 접속 이력 창).

## C. 게이트웨이에서 V 발송ID 를 발급한 뒤 한줄로에 같은 번호를 다시 손으로 넣는다(T1 둘째 문장)

접수 원문(서수란 12-11 15:48 「(한줄로 발송계정 매핑) 매핑 ID 자동 증가」) 둘째 문장 = 게이트웨이에서 넣은 V 번호를 한줄로 회사 「에이전트 발송ID 매핑」에 다시 쳐 넣어야 한다 · 입력 구간이 너무 많다. 첫 문장(번호 자동 증가)은 1213 다섯 접수 D5 로 닫힘.

### C-1 흐름 표(V 번호가 게이트웨이에서 한줄로 회사 묶음까지 가는 이음매)

| # | 자리(파일:함수) | 지금 하는 일 | 이번 |
|---|---|---|---|
| 1 | bito-gateway `web/api/services/pay-cust-id.js:reservePayCustId`(agents.js PUT) | 「보고함」 저장 때 V 번호 발급 · `agent_account.pay_cust_id` | 변경 0 |
| 2 | bito-gateway `internal/gateway/paystats/reporter.go:reportNames`(`nameCollectQuery` = `pay_report_enabled = TRUE AND pay_cust_id IS NOT NULL`) | 주기마다(설정 `Interval` · 기본 1분 · 운영 값 미검증) PAY 원장 `RSRM_SalesMst`(CustId · CustNm) 대표 행을 넣기 · 고치기(지우기 0) | 변경 0 |
| 3 | targetup `utils/pay-stats.ts:getAgentCustNameMap` | 원장 `CustNm <> ''` 전량 → 발송ID → 발급명 맵(60초 캐시 · 3초 데드라인 · 실패 = 직전 캐시 또는 빈 맵 · throw 0) | 변경 0 · 그대로 읽음 |
| 4 | targetup `utils/bito-sender-sync.ts:loadBitoAgentIds` | `company_agent_ids` 전체에서 V 만 회사별로 | 변경 0 · 그대로 읽음 |
| 5 | 새 `utils/bito-sender-sync.ts:bitoBindCandidates`(순수) | — | 3 의 V 중 4 에 없는 것 = 묶기 후보 · 번호 큰 것(최근 발급) 먼저 |
| 6 | 새 `routes/companies.ts` `GET /:id/agent-ids/bito-candidates`(requireUuidId · requireSuperAdmin) | — | 3 · 4 를 읽어 5 를 돌려줌 · 컬럼 · 테이블 없음 오류 = 503 `DB_MIGRATION_PENDING`(같은 파일 형식) |
| 7 | `frontend/.../tabs/CompanyBasicTab.tsx` 「에이전트 발송ID 매핑」(사용구분 agent · both 일 때만) | 발송ID 손 입력 + 메모 + 「추가」(POST) | 입력 줄 아래 후보 칩 「V0024 / 발급명」 · 누르면 발송ID 칸에 채움 · 묶기는 지금 「추가」 그대로 |
| 8 | `routes/companies.ts` `POST /:id/agent-ids` | 대문자 정규화 · 전역 UNIQUE(이미 다른 회사 = 400 「"회사"에 매핑된 발송ID」) | 변경 0 |
| 9 | 묶은 뒤 소비처(발송량 조회 · 정산 합산 · 비토 발신번호 거울 목록 · 템플릿 자동 연결 일꾼) | `company_agent_ids` 를 읽음 | 손 입력과 같은 행이 들어가므로 변경 0 |

값 범위 축: 3 의 키 = 원장 CustId(varchar(5) · 중계 B · C · D 와 게이트웨이 V 가 섞임) → V 판정은 지금 CT `isBitoAgentSendId` 하나. 4 는 저장 때 대문자 정규화된 값. 원장 행은 지우지 않으므로 지운 Agent · 보고를 끈 Agent 의 V 도 후보에 남는다 = 묶어도 새 발송이 없다(D5 = 지운 번호 재발급 0) · 이름이 보이므로 직원이 가린다.
그리는 화면 축: 후보를 그리는 곳 = 7 하나. 후보 0 · PAY 설정 없음(빈 맵) = 안내 줄 + 「아직 묶이지 않은 게이트웨이 발송ID가 없습니다.」 + 「후보 다시 읽기」 · 읽기 실패 = 「후보를 불러오지 못했습니다.」 + 「후보 다시 읽기」(손 입력은 언제나 그대로).

### C-2 처방(1안)

- 뿌리 한 줄 = 한줄로 매핑 칸이 게이트웨이가 이미 PAY 원장에 올린 V 번호를 모르고 사람 입력만 받는다.
- 판정 소유 = `utils/bito-sender-sync.ts:bitoBindCandidates(nameMap, bound)` → `{ agentSendId, custName }[]`(V 판정 = `isBitoAgentSendId` · 묶인 집합 = `loadBitoAgentIds` 값 전부 · 정렬 = 번호 숫자 내림차순). 라우트는 부르기만.
- 칩을 누르면 바로 묶지 않고 칸을 채운다: 묶는 회사 = 그 번호 발송이 청구되는 회사(돈 갈림길 · `marketing_user_ux_priority` 허용 한 단계) → 칩 줄 위 한 줄 안내 「게이트웨이에서 발급해 아직 어느 회사에도 묶이지 않은 발송ID입니다. 누르면 위 칸에 들어가며, 이 회사 것이 맞는지 이름을 확인하고 「추가」를 누르세요. 방금 발급한 번호는 잠시 뒤 「후보 다시 읽기」를 누르면 보입니다.」 타자 0 · 누름 2.
- 다시 읽는 때 = 칸이 열릴 때 · 회사가 바뀔 때 · 사용구분이 바뀔 때 · 묶음 목록(agentIds)이 바뀔 때(추가 · 해제 뒤) · 「후보 다시 읽기」 단추(설계 1R #1 · 화면을 연 채 게이트웨이 원장 반영 · 발급명 캐시 60초를 기다린 직원이 탭을 다시 열지 않게). 단추와 안내 줄은 후보가 0개여도 보인다(0개면 「아직 묶이지 않은 게이트웨이 발송ID가 없습니다.」). 읽는 중에는 단추가 「읽는 중」으로 잠김. 탭 안 상태(탭을 다시 열면 다시 읽음 · 후보는 서버가 진실). 늦게 온 응답은 요청 번호로 버린다(효과 · 단추가 같은 읽기 함수).
- 「묶였는가」의 판정 = 서버(후보 응답) 하나(구현 1R #2 · 2R #1 · 3R #1 · 4R #1 · 5R #1 같은 부류 다섯 번 · 뿌리 = 화면 쪽에서 가리는 장치는 탭 다시 마운트 · 목록 읽기 실패 · 효과가 돌기 전 첫 그림 같은 갈래마다 어긋남). 후보 응답은 부른 때의 회사 목록 배열(forIds)과 한 벌로 저장(콘솔 표 쪽 나누기 A 와 같은 「받은 결과 = 부른 조건과 한 벌」) · 회사 목록(agentIds)이 바뀌면 읽기 함수가 새 함수가 되어 다시 읽고, 칩은 등록 중(agentIdSaving)이거나 forIds ≠ 지금 agentIds 면 첫 그림부터 잠근다. 화면 쪽 거르기 없음 · 등록 처리 함수(handleAddAgentId)는 손대지 않음.
- 새 SQL · 컬럼 · DDL 0(3 · 4 는 지금 쿼리 그대로).

### C-3 시험

- backend vitest `utils/__tests__/bito-bind-candidates-1213.test.ts`: ① 순수 — 손으로 쓴 맵(V0024 · V0100 · V0003 · V0025(묶임) · B0015 · C0006)과 묶음 → 결과 = V0100 · V0024 · V0003(묶인 것 · 중계 번호 빠짐 · 숫자 내림차순) · 빈 맵 = 빈 목록 ② 소스 계약 — 라우트가 requireUuidId · requireSuperAdmin 뒤에서 `bitoBindCandidates(` 를 `getAgentCustNameMap()` · `loadBitoAgentIds()` 로 부르고 503 분기가 있음 · 화면이 `/agent-ids/bito-candidates` 를 읽고 칩(`type="button"`)이 `setNewAgentSendId(` 로 칸을 채움 · 칩이 POST 를 직접 부르지 않음 · 「후보 다시 읽기」 단추가 효과와 같은 읽기 함수를 부르고 후보 0개 · 실패 때도 그려짐(첫 읽기 = 빈 목록 → 원장 반영 뒤 같은 화면에서 단추 = 칩이 뜨는 시나리오는 직원 지시문 C-4 에 그대로).
- 변이: 묶인 것 거르기 뺌 · V 판정 뺌 · 정렬 뺌 · 화면 칩이 칸 대신 바로 POST → 각각 빨간불.
- backend vitest 전체 · backend · frontend tsc.

### C-4 직원 지시문 · 배포

- 한줄로 배포(backend + frontend) · DDL 0 · 게이트웨이 변경 0. 직원 지시문 = 보고 때 채팅으로(게이트웨이에서 「보고함」 저장 → 한줄로 슈퍼관리자 회사 상세 「에이전트 발송ID 매핑」 → 칩이 없으면 잠시 뒤 「후보 다시 읽기」 → 칩 → 「추가」).

---

# 2차 — 위 셋을 하며 나온 카드 셋(같은 날 Harold 「제안된거 3개 마저 실행해 … 여기서 마무리하고 보고해」)

순서 = D → E(bito-gateway 콘솔) → F(targetup) · 구현 뒤 Codex 한 번에(세 과제 · 두 저장소).

## D. 콘솔 다섯 화면이 키가 없으면 고정 키 'admin-secret' 을 보낸다

- 흐름 표: 헤더를 만드는 자리 = AIOpsPage:98 · AISettingsPage:82 · LogsPage:191 · OnboardingPage:310 · ResellersPage:55(`apiKey || 'admin-secret'`). 넷은 App 이 `apiKey` 가 있을 때만 그린다(App.jsx:1959 미인증 → 로그인) · ResellersPage 는 App 이 그리지 않는 옛 파일. 서버(middleware/auth.js) = 세션 쿠키 먼저 · 없으면 `admin_user.api_key` 로 찾음 · 시드(migrations/005)에 그 값 없음. 곧 지금 흐름에서 그 값이 나가는 갈래는 없고, 맞힐 수 있는 고정 키 글자가 배포 번들(dist 4 파일)에 실려 나간다.
- 뿌리 한 줄 = 화면이 키가 없을 때 쓸 「기본 키」를 소스에 둔다. 처방 = 다섯 자리 `'X-API-Key': apiKey`(RoutesPage · RoutingPage · SettingsPage 와 같은 꼴) · 동작 변화 0.
- 시험 = `scripts/test-no-default-admin-key-1213.mjs`: src 전체에 `apiKey ||` 뒤 글자 상수 · `admin-secret` 0건. 변이 = 한 자리 되살림 → 빨간불.

## E. 콘솔 AI 운영 센터 · 무손실 증명서가 늦게 온 앞 요청 응답으로 덮인다

- 흐름 표: AIOpsPage `fetchData` = 숫자 칸 두 개(분 · 최소 건수) 바꿀 때마다 새로 불림 + 30초 갱신 + 인사이트 상태 저장 뒤 · 세 응답을 받아 overview · anomalies · anomalyKey · insights · loading 을 씀. ReconciliationPage `load` = 날짜 칸 바꿀 때 · 첫 읽기(빈 날 → 응답의 날로 칸을 채움) · 새로고침 · 정정 재확인 뒤 · 응답으로 state 를 씀. 둘 다 요청 순서를 안 봐서 앞 요청(바꾸기 전 조건 · 첫 읽기)이 늦게 오면 새 조건 결과를 덮는다(증명서는 첫 읽기가 늦으면 직원이 고른 날을 기본 날로 되돌림).
- 뿌리 한 줄 = 받은 결과가 지금 조건의 것인지 보지 않고 쓴다(A · C 와 같은 「받은 결과 = 부른 조건과 한 벌」). 처방 = 이 콘솔에 이미 있는 꼴(RemoteDeployPage · OnboardingPage · CommercialAccountsPage 의 요청 번호 ref) 그대로 — 부를 때 번호를 올리고, 응답 뒤 · 실패 뒤 모두 번호가 다르면 아무것도 쓰지 않는다(읽는 중 해제도 마지막 요청만).
- 시험 = `scripts/test-late-response-guard-1213.mjs`(두 함수 소스 계약: 첫 await 앞 번호 올림 · 마지막 await 와 첫 상태 쓰기 사이 · catch 첫 줄에 번호 비교). 변이 = 비교 하나씩 뺌 → 빨간불.

## F. 한줄로 회사 상세 발송ID 목록을 못 읽으면 「등록된 발송ID가 없습니다」로 보인다

- 흐름 표: 부르는 곳 = 회사 상세 열기(CompaniesTab:234) · 추가 · 해제 · 원장 저장 뒤(CompanyBasicTab:108 · 129 · 187). `AdminDashboard.loadAgentIds` 는 실패(응답 실패 · 예외) 때 `setAgentIds([])` → CompanyBasicTab 이 빈 목록과 같은 「등록된 발송ID가 없습니다.」를 그림 → 직원이 없다고 보고 다시 넣으면 전역 UNIQUE 로 「이미 등록」. 요청 순서도 안 봐서 회사 A 를 열고 곧 B 를 열면 A 의 늦은 응답(목록 · 실패)이 B 화면에 앉는다.
- 뿌리 한 줄 = 목록 읽기 결과에 「못 읽음」 칸이 없고, 결과가 어느 요청 것인지 안 본다. 처방 = `loadAgentIds` 가 요청 번호를 올리고 응답 뒤 번호가 다르면 버림 · 결과를 `agentIds`(못 읽으면 빈 목록 그대로)와 `agentIdsLoadFailed` 둘로 씀 → 모달 → 기본정보 탭으로 넘김 → 탭이 못 읽음이면 「발송ID 목록을 불러오지 못했습니다.」 + 「다시 읽기」(같은 `loadAgentIds(editCompany.id)`) · 그 밖은 지금 그대로. 요청 순서 비교는 못 읽음 표시가 맞는 회사에 앉으려면 함께 있어야 한다(없으면 A 의 실패가 B 에 「못 읽음」으로 뜬다).
- 시험 = backend vitest `utils/__tests__/agent-ids-load-failed-1213.test.ts`(소스 계약: 번호 비교 · 실패 표시 쓰기 · 모달 두 곳 넘김 · 탭이 빈 목록 문구보다 실패 문구를 먼저 봄 · 다시 읽기 단추). 변이 = 비교 뺌 · 실패 표시 false 고정 · 탭 순서 뒤집음 → 빨간불. backend vitest 전체 · backend · frontend tsc.

## D ~ F 구현 리뷰에서 고친 것

- 구현 1R #1 · #2 · #3 = 한 뿌리: 저장 뒤 다시 읽기(F 추가 · 해제 · 원장 / E 인사이트 저장 / E 정정 재확인)가 누를 때의 조건(회사 · 분 · 날)을 들고 늦게 불려, 그 사이 시작된 지금 조건 읽기의 번호를 올려 무효로 만들고 앞 조건 결과를 앉힘. 요청 번호만으로는 「마지막에 부른 것」이 이길 뿐 「지금 조건의 것」이 이기지 않는다.
- 처방(자리마다 소유 하나): F = `AdminDashboard.loadAgentIds` 가 연 회사를 쥔다(열 때 `loadAgentIds(c.id, true)` 로만 바뀜 · 다른 회사의 다시 읽기는 번호를 올리기 전에 돌아감) · E 인사이트 = `updateInsightStatus` 가 지금 조건의 읽기 함수(ref)를 부름 · E 재확인 = `submitRecheck` 가 지금 칸의 날(ref)과 같을 때만 다시 읽음.
- 구현 2R(approve)의 범위 밖 두 줄 판정: ① 증명서 재확인 창을 닫은 뒤 늦게 끝난 재확인이 창을 앞 날 결과로 다시 열고 지금 날 부제목을 닮 = 결함(같은 뿌리) → 재확인 창 상태에 연 날을 담고(`setRecheck({ day, … })`) 끝났을 때 그 창일 때만 결과 · 오류를 씀(`submitRecheck`). ② 다른 회사를 막 연 동안 응답 전까지 앞 회사 목록 · 못 읽음이 잠깐 보임 = 결함 아님: 응답이 오면 그 회사 결과로 바뀌고, 그 사이 눌러도 해제(DELETE) · 원장 저장(UPDATE)이 `company_id` 로 묶여 다른 회사 행은 안 바뀜(companies.ts 2332 · 2393 = 404).
- 구현 3R #1(연 날을 입력 칸의 날로 담아, 칸을 비운 채 기본 날을 읽는 동안 열면 빈 날로 제출 = 이번 수정의 회귀) → 연 날 = 화면에 보이는 증명서의 날(`state.data.day` · 단추가 그 증명서의 확정 여부로 켜짐) · 창 부제목 = 연 날. 3R 범위 밖 줄(처리 중 창을 닫고 같은 날 창을 다시 열면 앞 요청 결과 · 오류가 새 창에 뜸) = 결함 아님: 같은 날을 서버가 실제로 다시 센 결과라 그 날 창에 보여도 사실.
- 같은 꼴이 A(받은 결과의 조건으로 쪽 되돌림) · C(후보 = 부른 때 목록과 한 벌)에서도 나왔다 = 콘솔 · 한줄로 화면이 요청과 조건의 짝을 화면마다 손으로 맞춘다. 공용 장치(요청 조건 · 번호를 함께 쥐는 훅)로 모으는 것은 이번 셋 밖의 화면까지 바꾸는 일이라 추가 과제로 둔다.

## D ~ F 배포 · 직원 지시문

- 게이트웨이 = 콘솔 빌드(D · E) · 한줄로 = frontend(F) · 서버 · DDL 변경 0.
- 직원: 무손실 증명서에서 날짜를 빠르게 두세 번 바꾼 뒤 표 위 날짜와 칸의 날짜가 같은지 · AI 운영 센터에서 분 칸을 빠르게 고친 뒤 표가 마지막 값 기준인지 · 한줄로 회사 상세 발송ID 칸은 평소처럼 목록이 뜨는지(못 읽는 상황은 직원이 만들 수 없음 · 소스 계약 시험으로 닫음).