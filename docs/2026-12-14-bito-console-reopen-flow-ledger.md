# 비토 콘솔 재오픈 둘 흐름 표(2026-12-14 · 서수란 접수 재오픈)

> 결함 플레이북 1단계 산출물. 범위 = 두 기능을 직원이 실제로 쓰는 흐름 처음부터 끝까지(접수 증상 자리만 아님).
> 접수 1 = `cmxh5dnao03hmjn15dgejb0ul` 「(발신프로필) 고객사 등록 한번으로 처리」(12-10 등록 · 12-14 14:44 재오픈)
> 접수 2 = `cmximkcyl088rjn15b8j0v98s` 「(한줄로 발송계정 매핑) 매핑 ID 자동 증가」(12-11 등록 · 12-14 14:49 재오픈)
> 앞 처리 = 1213 설계서 `docs/2026-12-13-bito-console-five-tickets-design.md` D5 · D7 · `docs/2026-12-13-bito-console-followups-design.md` C(게이트웨이 커밋 791d1c3 · 한줄로 799175f8)

## 0. 재오픈 실측(12-14 · .65 invito 셸 · Harold 실행)

- `routes/agents.js` · `routes/kakao-sender-profiles.js` sha256 = 로컬 1213 판과 같음(1213 API 운영 중). `services/pay-cust-id.js` · `services/kakao-sender-registry.js` = 권한 없음(파일 있음).
- 베터라이프 발송계정 셋: betterlife 프로필 2 · 템플릿 45 / broadwave 0 · 0 / unielux 0 · 0.
- `COPY_KAKAO_SENDER_REGISTRY` 감사 = 0건(「같은 고객사 계정에 적용」 한 번도 안 눌림).
- 12-13 뒤 V 저장 = 14:45 thewcbulk V0028 · 14:49 thewccertify V0029 · 14:51 thewcsingle V0030 · 14:52 thewcsms V0031(자동 · 손 입력 구분 불가: 화면은 자동일 때 번호를 안 보내지만 감사 기록은 최종 번호로 같은 꼴).

## 1. 뽑은 패턴(손 목록 아님)

| 대상 | 패턴 · 범위 | 적중 |
|---|---|---|
| 등록부 표 | `kakao_sender_profile\|kakao_template_map` · bito-gateway 전 소스(시험 · out · migrations 제외) | 파일 5: 엔진 `kakao_sender_profile.go` · `queue/registry.go`(스키마 확인만) · `routes/kakao-sender-profiles.js` · `services/kakao-sender-registry.js` · `workers/hanjul-template-sync-worker.js` |
| 등록부 입구 | `router\.(get\|post\|put\|patch\|delete)\(` · kakao-sender-profiles.js | 13(읽기 3 · 쓰기 10) |
| 등록부 있음 판정 소비처 | `registryPresentSql\|registryPresentByAgentSql\|assertKeyNotOwnedByOtherCustomer` | onboarding.js 3 · 등록부 쓰기 4 |
| 발송계정 생애 | `INSERT INTO\|UPDATE\|DELETE FROM sender_account` | 9(생성 2 · 끄기 1 · 삭제 1 · 웹훅 · 요금 5) · 고객사 바꾸기(`SET customer_id`) 0 |
| V 번호 | `pay_cust_id\|pay_report_enabled` · bito-gateway | 파일 15 |
| 한줄로 묶음 쓰기 | `(INSERT INTO\|DELETE FROM\|UPDATE) company_agent_ids` · backend/src | 5(companies.ts 3 · admin.ts 1 · pay-mappings.ts 1) |
| 한줄로 묶음 읽기 | `company_agent_ids` · backend/src(시험 제외) | 17파일 59 |
| 게이트웨이의 한줄로 회사 칸 | `hanjul_company\|hanjulCompany\|company_uuid` · bito-gateway | 일꾼 1(템플릿 결과 회신 값) · 저장 칸 0 |

## 2. 접수 1 흐름 — 카카오 발신프로필 등록부

| # | 단계 | 쓰는 쪽 | 읽는 쪽 | 지금 동작 | 요청과 다른 자리 |
|---|---|---|---|---|---|
| 1 | 발송계정 만들기 | `commercialization.js:resolveSender`(INSERT 712) · `sender-accounts.js POST`(258) | — | 고객사(customer_id)는 만들 때 정해지고 바꾸는 API 0 · 등록부 빈 채로 시작 | 같은 고객사에 나중 생긴 계정은 빈 등록부 |
| 2 | 등록부 보기 | — | `kakao-sender-profiles.js GET /`(106) → `KakaoSenderProfilesSection.jsx` | 고객사 상세 창 안 발송계정마다 따로 | 고객사 단위 화면 없음 |
| 3 | 손으로 쓰기 | 프로필 추가(146) · 일괄(175) · 수정(209 이름 · 상태 · 기본) · 삭제(242) · 템플릿 연결 추가(273) · 수정(295) · 삭제(319) · 붙여넣기 저장(363) | 엔진 6 · 일꾼 5 · 온보딩 7 | 그 발송계정 하나에만 | 한 번 등록이 계정 하나에만 들어감(접수 증상) |
| 4 | 같은 고객사로 넘기기(1213) | `copy/apply`(580 · `planRegistryCopy` 394) | — | 누를 때 그 순간 것을 넣기만 · 지우기 · 중지 · 기본 바꾸기는 안 넘어감 | 단추를 따로 눌러야 · 나중 등록 · 나중 계정 안 따라감 |
| 5 | 한줄로 승인 템플릿 자동 연결(C168) | `hanjul-template-sync-worker.js` INSERT(91 · 160) | 등록부(83) · Agent V(73 · 79) | 60초마다 · V → Agent → 발송계정 · 그 계정에 같은 키 프로필(사용 중)이 있을 때만 연결 한 줄 | 프로필이 없는 계정(broadwave · unielux)은 no_registry 로 새 템플릿도 안 감 |
| 6 | 발송 접수 판정 | — | 엔진 `loadKakaoSenderRegistry`(57 · Agent 의 발송계정) → `decideKakaoSenderKey`(90) | 등록부 있음(프로필 한 줄이라도) = 행 키는 사용 중 키여야 · 없으면 템플릿 연결 → 기본 → 거절 / 등록부 없음 = 행 키 그대로 · 없으면 거절 | 계정마다 등록부가 다르면 같은 고객사 같은 문자가 계정 따라 다르게 판정 |
| 7 | 연동 설정 검사 | — | `onboarding.js:validateMappingContract`(722 · 780) · 있음 판정(1035 · 1411 · 1442) | 등록부가 있으면 Agent 설정에 카카오 키 칸이 없어도 됨 | 계정 단위 판정 |
| 8 | 다른 고객사 키 막기 | — | `assertKeyNotOwnedByOtherCustomer`(202 · 쓰기 4곳) | 키 = 고객사 하나(이미 고객사 단위) | — |
| 9 | 끄기 · 지우기 · 옮기기 | 계정 끄기 `sender-accounts.js toggle`(545) · 계정 삭제(763 → CASCADE) · Agent 계정 옮기기 `agents.js PUT isReparenting`(506) | 엔진(aa.is_active 만 봄) | 계정을 꺼도 등록부 남음 · 지우면 같이 사라짐 · Agent 를 옮기면 옮긴 계정 등록부로 판정 | 고객사 단위가 되면 옮기기 · 지우기 판정이 바뀜(설계에서 정함) |

값 범위(가):
- 고객사 발송계정 수 = 1 / 여럿(베터라이프 3 · 유에스소프트 8)
- 계정 등록부 = 빔 / 서로 같음 / 서로 다름(키 · 기본 · 중지 · 템플릿 연결이 계정마다 다름) · **고객사별 분포 = 설계 전 실측(§4)**
- 고객사 없는 발송계정(customer_id NULL) · 꺼진 발송계정 · 꺼진 Agent
- 프로필 상태 = 사용 중 / 중지 · 기본 = 있음 / 없음
- 처음 등록부가 생기는 계정의 최근 30일 사용 키(K13 · 등록부에 없는 키는 그 순간부터 접수 거절로 바뀜)
- 나중에 생기는 발송계정 · 나중에 넣는 프로필 · 연결 · 지우는 프로필 · 연결
- C168: 계정 Agent V 가 한줄로에 안 묶임(unmapped) · 다른 회사 V 섞임(mapping_conflict)

그리는 화면(나):
- 콘솔 고객사 상세 → 발송계정 → 「카카오 발신프로필」: 안내 띠(「사용 안 함 …」 · 「프로필 N개, 템플릿 M개 …」 · 「기본 프로필이 없습니다 …」 155) · 빈 표 「등록한 발신프로필이 없습니다. 지금은 메시지가 가져온 키로 보냅니다.」(166) · 단추 「프로필 추가 · 템플릿 연결 · 엑셀 붙여넣기 · 최근 보낸 키 · 같은 고객사 계정에 적용」(163)
- 창: 같은 고객사 적용(405) · 최근 키 · 붙여넣기 미리보기
- 연동 설정 매핑 검사 문구(onboarding 780)
- 발송 이력 접수 거절 사유(엔진 문구 셋 99 · 103 · 116)
- 한줄로: C168 결과 경보(`bito-template-sync.ts` 경보 여섯)

## 3. 접수 2 흐름 — V 발송ID 발급 → 한줄로 회사 묶기

| # | 단계 | 쓰는 쪽 | 읽는 쪽 | 지금 동작 | 요청과 다른 자리 |
|---|---|---|---|---|---|
| 1 | Agent 만들기 | 연결 마법사 `commercialization.js wizard/connect`(1272) · `connect-bulk`(1574) · INSERT(1043) | — | V 없음 · 보고 꺼짐(기본 FALSE)으로 만들어짐 | 대량 발급 넷이면 Agent 수정 창을 넷 번 따로 열어야 |
| 2 | Agent 수정 창 | `CommercialAccountsPage.jsx` 폼(3433 · 3754 · 3758) · payload(198 · 바뀐 때만 번호 보냄) | — | 「한줄로 발송ID」 손 입력 칸 + 안내 한 줄 · 「한줄로 통계 보고」 | 손 입력 칸이 앞에 있고 다음 번호를 미리 안 보여 줌 |
| 3 | 저장 · 발급 | `agents.js PUT`(395 · 자동 616 · 손 입력 검사 591 ~ 608) → `pay-cust-id.js:reservePayCustId`(56 · 최대 + 1) · 감사(760) | 응답 `issued_pay_cust_id`(781) → 알림(235) | 보고함 + 빈 칸 = 자동 발급 · 번호 넣으면 그 번호 | — |
| 4 | Agent 지우기 | `agents.js` HARD_DELETE(1391 · 1518) | `pay-cust-id.js` 감사 최대 | 지운 번호는 다시 안 줌 | — |
| 5 | 발급명 원장 올리기 | 게이트웨이 `reporter.go` 발급명(520 · 보고함 + 번호) → MySQL `RSRM_SalesMst`(574) | 한줄로 `pay-stats.ts:getAgentCustNameMap`(461 · 60초 캐시) | 주기(기본 1분)마다 | — |
| 6 | 한줄로 묶기 후보 | — | `companies.ts GET /:id/agent-ids/bito-candidates`(2243) ← `bito-sender-sync.ts:bitoBindCandidates`(52) → `CompanyBasicTab.tsx`(67) | 어느 회사에도 안 묶인 V 전부 · 모든 고객사 것이 섞여 번호 큰 순 · 칩을 누르면 칸만 채움 | 한줄로에서 다시 골라야 · 이름으로 가려야 |
| 7 | 한줄로 묶기 | `companies.ts POST /:id/agent-ids`(2255 · INSERT 2280) · 수정(2391) · 삭제(2332) · `pay-mappings.ts`(231) · `admin.ts`(744) | — | 슈퍼관리자가 회사 상세 「에이전트 발송ID 매핑」에서 V 마다 「추가」(선 · 후불 · 단가 선택 · 미지정 = 후불 + 단가 없음) | V 마다 손으로 한 번 더(접수 둘째 문장) |
| 8 | 묶음을 쓰는 곳 | — | 정산 · 사용량(`pay-stats.ts` · `send-usage-aggregation.ts` · `billing-ledger.ts`) · 충전(`agent-charge-core.ts` · `agent-fill-balance.ts`) · 발신번호 거울(게이트웨이 `hanjul-sender-sync-worker.js`) · 템플릿 자동 연결(C168) · 회사 병합 | 묶이기 전 V 의 발송 = 어느 한줄로 회사에도 안 잡힘 | 묶기가 늦으면 정산 · 발신번호 · 템플릿 연결이 다 빠짐 |

값 범위(가):
- Agent = 보고 꺼짐 + 번호 없음(새 Agent 기본) / 보고함 + 번호 / 보고 꺼짐 + 번호(옛 Agent)
- 손 입력 번호 = 형식 틀림 · 남이 쓰는 번호 · 있는 번호 바꾸기 · 지운 Agent 번호 · V9999 넘음
- 한 번에 여러 Agent(대량 발급 · 더화이트 넷)
- 게이트웨이 고객사 ↔ 한줄로 회사 = 하나 대 하나 / 한줄로 회사 하나에 V 여럿(런소프트) / 게이트웨이 고객사 하나가 한줄로 회사 여럿(있는지 실측 · §4) · 게이트웨이에 한줄로 회사 칸 없음(§1)
- 한줄로 묶을 때 선 · 후불 · 단가 = 미지정 기본(후불 · 회사 단가) / 지정
- 원장 V = 지운 Agent 것도 남음(후보에 남음)

그리는 화면(나):
- 콘솔 Agent 수정 창: 「한줄로 발송ID」 칸 · 안내(3754 「비워 두고 「보고함」으로 저장하면 …」 · 발급 뒤 「발급 후에는 바꿀 수 없습니다 …」) · 「한줄로 통계 보고」
- 저장 알림 「… 한줄로 발송ID V00xx 를 발급했습니다.」(235)
- 하위 ID 표 「한줄로 V00xx」 · 「(보고 꺼짐)」(1693) · 지갑 · 청구 「한줄로 V…」(walletMoney 99 · BillingPage 518 · 639)
- 한줄로 슈퍼관리자 회사 상세 「에이전트 발송ID 매핑」 표 · 후보 칩 · 「추가」 · 발급명
- 한줄로 정산 · 사용량 · 충전 화면(V 별 줄)

## 3-1. 실측으로 더한 이음매 · 발견(§4 근거)

- 접수 2 · 4 → 7: 게이트웨이에서 Agent 가 지워져도(Agent 삭제 · 발송계정 삭제 두 길) 한줄로 묶음은 남는다(V0027 → 브이패스). 지울 수 있는 Agent = 이력 0 이라 돈 영향 0 · 자동 발급은 감사로 그 번호를 다시 안 준다.
- 접수 2 · 1: 같은 agent_id 를 다른 고객사에서 다시 만들면 V 없음 · 보고 꺼짐으로 시작한다(api-unielux).
- 발견(접수 밖 · 판정 미검증): 켜진 Agent 인데 V 없음 또는 보고 꺼짐 = 한줄로 발송 원장에 안 올라감 → 한줄로 청구에서 빠짐. 지금 아는 것 = api-unielux(V 없음) · callbiseo-1 · callbiseo-2(V 있음 · 보고 꺼짐). 이 Agent 들이 실제로 보내는지는 실측 전.

## 4. 설계 전 실측(값 범위 칸의 분포)

- 접수 1: 고객사별 활성 발송계정 수 · 등록부 있는 계정 수 · 서로 다른 등록부 꼴 수(.65 · 읽기).
- 접수 2: 게이트웨이 고객사별 V 목록(.65) ↔ 한줄로 `company_agent_ids` 의 V → 회사(.62) — 한 게이트웨이 고객사의 V 가 한줄로 회사 여럿에 묶인 경우가 있는지.

실측 1(12-14 · .65 · Harold 실행) — 활성 발송계정 둘 이상인 고객사 10:

| 고객사 | 계정 | 등록부 있는 계정 | 등록부 꼴 수 |
|---|---|---|---|
| R9025 유에스소프트 | 8 | 8 | 1(전부 같음) |
| R9024 한국고용노동교육원 | 2 | 2 | 1(같음) |
| R9026 베터라이프 | 3 | 1 | 2(있음 1 · 빔 2) |
| R9002 더화이트 · HANJULLO · R0004 · R9005 · R9017 · R9007 · R9006 | 2 ~ 5 | 0 | 1(전부 빔) |

→ 같은 고객사 안에서 비어 있지 않은 등록부끼리 서로 다른 고객사 = 0. 고객사 단위로 모을 때 어느 쪽을 남길지 고를 일이 지금 데이터에는 없다(활성 계정 기준 · 꺼진 계정은 안 셈).

실측 2(12-14 · .65) — V 둘 이상인 게이트웨이 고객사 5: R9002 더화이트 V0005 · V0028 ~ V0031 / R9007 이터널그룹 V0003 · V0004 / R9010 콜비서 V0009 ~ V0011 / R9017 오직 V0017 · V0026 / R9024 한국고용노동교육원 V0024 · V0025. 한줄로 쪽 묶음(.62) = 다음 실측.

실측 3(12-14 · .62 · Harold 실행) — 한줄로 `company_agent_ids` 의 V 30줄(V0001 ~ V0031 중 V0008 없음):
- 위 다섯 게이트웨이 고객사의 V 는 각각 한줄로 회사 하나에만 묶임(더화이트 다섯 → 더화이트커뮤니케이션 · 이터널 둘 · 콜비서 셋 · 오직 둘 · 한국고용노동교육원 둘). 같은 회사 V 끼리 선 · 후불도 같음(콜비서 셋 = 선불 · 나머지 후불).
- V0028 ~ V0031 = 12-14 에 한줄로 묶음까지 끝남(묶은 날만 기록 · 시각 없음).

실측 4(12-14 · .65) — 게이트웨이 V 전체 29줄(V0001 ~ V0031 중 V0008 · V0027 없음) ↔ 실측 3:
- 게이트웨이 V 29개 전부 한줄로에 묶여 있음(안 묶인 V = 0) · 게이트웨이 고객사 ↔ 한줄로 회사 = 전부 하나 대 하나(R9022 브이패스 = V0022 하나).
- V0008 = 게이트웨이 행 0 · 감사 0 · 한줄로 묶음 0(어디에도 없음 · 그 번호로 보고되는 발송 0).
- V0027 = 한줄로에만 묶임(브이패스 · 12-08) · 게이트웨이 행 0.

실측 5(12-14 · .65) — 감사 기록: V0027 = 12-08 15:06:32 `UPDATE api-unielux`(요청 본문 V0027) 한 줄 · V0008 = 0.
- V0027 = 12-08 Agent api-unielux 에 넣었고 지금 그 번호를 가진 Agent 없음 = 그 뒤 지워짐(번호 바꾸기는 `PAY_CUST_ID_IMMUTABLE` 로 막힘 · 1213 전 HARD_DELETE 감사는 번호를 안 남김). Agent 지우기는 발송 · 정산 이력이 하나라도 있으면 막힘(`agents.js` 1361 ~ 1378) → V0027 로 나간 발송 0.
- 감사에 V0027 이 있으므로 14:45 자동 발급도 V0028 을 냈다 = 오늘 넷이 자동인지 손 입력인지 데이터로 못 가림(남는 근거 = 처리 메모 「아직도 직접 기입」).
- 흐름 이음매 추가(접수 2 · 4 → 7): 게이트웨이에서 Agent 를 지워도 한줄로 묶음은 남는다(V0027 실례 · 발송 0 이라 돈 영향 0).

실측 6(12-14 · .65) — api-unielux 감사: 12-08 15:02 REPLACE_LINE_GROUPS · 12-08 15:06 UPDATE(발송계정 71 · V0027) · 12-11 15:59 UPDATE(발송계정 81) · HARD_DELETE 0. 발송계정 81 = unielux · R9026 베터라이프 · 12-09 생성 · 71 = 지금 없음.
- (실측 7 로 고침) 「71 도 베터라이프였다」는 틀림 — 아래.

실측 7(12-14 · .65) — 발송계정 71 = unielux · **R9022 브이패스** · 12-08 15:56:11 끄기 → 15:56:17 삭제(함께 지운 Agent = api-unielux). 지금 api-unielux = 같은 agent_id 로 다시 만든 Agent(유니룩스API · 발송계정 81 베터라이프 · V 없음 · 보고 꺼짐 · 켜짐).
- V0027 → 브이패스 묶음은 그때 맞았다(71 = 브이패스 계정). 유니룩스가 브이패스 → 베터라이프로 옮겨 가며 옛 Agent 는 발송계정째 지워졌고(이력 0 이라 지워짐 = 발송 0), 새 Agent 는 V 없이 만들어졌다.
- 같은 agent_id 를 다른 고객사에서 다시 만들 수 있다 · V 는 따라가지 않는다(새 Agent = 보고 꺼짐 · 번호 없음).
- Agent 삭제 길 = 둘: `agents.js` HARD_DELETE(감사 target = Agent) · `sender-accounts.js` 발송계정 삭제(746 · 그 계정 Agent 를 함께 지움 · 감사 target = 발송계정 · 번호 안 남김). V0027 은 PUT UPDATE 감사가 번호를 들고 있어 자동 발급이 다시 주지 않는다.
- 흐름 이음매 추가(접수 2 · 1 ~ 3): Agent 를 같은 고객사 안 다른 발송계정으로 옮기면 V 와 한줄로 묶음은 그대로 따라간다.
- 보고 꺼짐인데 묶인 V = V0006(테스트 · Agent 꺼짐) · V0009 · V0010(콜비서 · Agent 켜짐).
