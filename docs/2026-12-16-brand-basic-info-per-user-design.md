# C190 · 브랜드 학습 기본정보 = 사용자 아이디마다 따로 설계서 (2026-12-16)

> 접수 = cmxh6r7mr03k4jn1586rahw2y 「브랜드학습-기본정」(임은지 · 12-10 15:38 · 기본정보 · P2)
> 흐름 표 확정 = 12-16 Harold 「흐름 표 확정 설계서 써 추천안으로」(추천 = 나) · 뿌리 = R130 · R131(새로) · R127(넓힘) · 서버 지금 = `0aa1f2b0`
> 순서 = `status/DEFECT-PLAYBOOK.md` §1 · 이 문서 = 3단계 산출물

## 0. 접수 대조

**원문**: 「사용자 아이디에서 기본정보를 입력하고 저장을 눌렀는데 오른쪽 상단과 같이 관리자에서만 등록이 된다고 알림이 뜹니다. 예시로 시세이도 업체같은 경우는 브랜드마다 브랜드명 사업자등록증 등등 별개로 운영되기 때문에 사용자 아이디마다 별도로 등록될 수 있는 게 맞을 것 같다고 생각합니다.」
**첨부**: 알림 「상호·사업자등록번호·업태·종목·대표자·주소는 관리자만 바꿀 수 있어요.」 · 입력값 브랜드명 임은지 · 상호 주식회사 인비토 · 사업자 667-86-00578 · 업종 서비스/종합 · 업태 소프트웨어 · 종목 문자.

| 축 | 이 축이 없으면 접수가 닫히는가 |
|---|---|
| ① 사용자 아이디마다 기본정보 탭의 브랜드명 · 업종 · 연락처 · SNS 를 따로 둔다(12-16 승인 추천안 「나」 그대로 · 로고 · 색 · 서체 = 브랜드킷 탭 = 회사 공통 그대로 · 추가 과제 B6) | 안 닫힘(원문 「사용자 아이디마다 별도로 등록」) |
| ② 사업자(상호 · 사업자번호 · 업태 · 종목 · 대표자 · 주소)도 계정마다 다를 수 있다 = 그 계정에 등록된 세금계산서 사업자(정산 계정 단계)를 읽는다 · 등록 = 지금 있는 자리(슈퍼관리자 회사 상세 「정산」 탭 「계정별 담당자·사업자」) · 고객사가 고객센터로 알려 주면 그 자리에 넣는다(고객사 관리자가 직접 넣는 화면 = 추가 과제 B4) | 안 닫힘(원문 「브랜드마다 … 사업자등록증 등등 별개」) |
| ③ 따로 넣은 값이 그 사용자의 발송물 · AI 문안에 실제로 쓰인다(읽는 자리 전부) | 안 닫힘(넣기만 되고 안 쓰이면 기능이 아니다) |
| ④ 사용자 화면이 바꿀 수 없는 칸을 처음부터 잠그고, 막혀도 바꿀 수 있는 칸은 저장된다 | 안 닫힘(접수 알림 · 브랜드명 · 업종까지 저장 안 된 실측) |

빠진 축 0.

## 1. 미가입 · 직접발송 동작 변화 0 증명

| 대상 | 이 변경이 닿는가 | 근거 |
|---|---|---|
| 사용자별 값(①) | 배포 순간 0 | 새 표 `user_brand_profiles` = 빈 표 · 읽기 = 「사용자 값 없음 → 회사 값」 = 지금 값과 같음 |
| 자동 · 요청 경로의 브랜드명 · 업종 · 킷(③) | 같음 | 사용자 값이 없으면 지금과 같은 회사 칸 · 같은 킷 |
| 직접발송 맞춤법 지킴말(`sms-spell-check.ts:87`) | 같음 | 지킴말 = 회사 상호 · 회사 브랜드명 그대로 + 사용자 브랜드명(있을 때만 더함) |
| 사업자 여섯 칸(②) | 계정 단계 사업자가 등록된 계정만 · **실측 게이트 Q-A1** | 지금 = 회사 칸 · 바뀐 뒤 = 그 계정의 정산 계정 단계 사업자가 있으면 그 묶음 · 없으면 회사 칸(지금 그대로). 회사 단계 정산 사업자(`billing_contacts` user_id 없음)는 브랜드 쪽에서 읽지 않는다(지금 그대로 · 회사 칸과 다른 회사의 머리 · 꼬리가 배포로 바뀌지 않게 · 두 진실 정리 = 추가 과제 B5). 계정 단계 사업자 수 · 그중 머리 · 꼬리 꼭 칸(상호 · 대표자 · 사업자번호 · 주소)이 빈 계정 · 그 계정의 템플릿 DM · 메일 수를 구현 전 실측(§9 Q-A1) · 빈 칸 계정이 있으면 배포 전에 정산 탭에서 채운다(채우기 전 배포 0) |

## 2. 흐름 표 (12-16 확정)

| 단계 | 쓰는 쪽 | 읽는 쪽 | 지금 동작 |
|---|---|---|---|
| 열기 | `BrandLearningModal.tsx:84` → `BrandBasicInfoTab.tsx:34` | GET `/api/dm/brand-basic-info` · `/brand-kit` · `/industry-codes` | 회사 한 벌 |
| 입력 | `BrandBasicInfoTab.tsx:92-103` · `:111-126` | 사람 | 상호 · 사업자번호 · 업태 · 종목을 누구나 입력 · 대표자 · 사업자 주소(`companies.address`)는 화면에 없고 불러온 값을 다시 보냄 · 화면의 「주소」(`:115`)는 킷 연락처 주소(`brand_kit.contact.address` · 사업자 주소와 다른 칸) |
| 저장 | `BrandBasicInfoTab.tsx:62`(전체) → `:73` 킷 | `dm.ts:2205` → `findLegalFieldChanges` | 관리자 아님 + 여섯 칸 바뀜 = 403 · 어느 칸인지 말 안 함 |
| 저장 거절 | `dm.ts:2211-2216` | 화면 알림 | 요청 전체 거절 = 브랜드명 · 업종까지 저장 안 됨 |
| 권한 | `login-issue.ts:33` user_type | `dm.ts:2211` | users.role 은 권한에 안 쓰임 |
| 쓰기 | `brand-basic-info.ts:80` · `dm-brand-kit.ts:98`(킷 = 관리자 판정 0 · `dm.ts:2165`) | `companies` 칸 · `companies.brand_kit` | 회사 한 벌 |
| 읽기 | — | 회사 기준 CT 호출 42줄(routes 18 · utils 24) + 회사 칸 직접 SELECT 34곳 · 세금계산서 마지막 단계 `billing-settings.ts:286` | 사용자별로 읽는 곳 없음 |

## 3. 실측 (12-16 Harold 출력)

- 계정 sgbaek(임은지) = 회사 c7c97996 「주식회사 인비토」 · user_type `user` · role `admin`(권한에 안 쓰임).
- 회사 칸: 상호 주식회사 인비토 · 브랜드명 빈 칸 · 사업자 빈 칸 · 업태 기타 · 종목 빈 칸 · 업종 빈 칸 · 대표자 · 주소 없음.
- 보낸 값과 대조: 사업자 빈 칸 → 667-86-00578 · 업태 기타 → 소프트웨어 · 종목 빈 칸 → 문자 = 세 칸 바뀜 → 403. 브랜드명 「임은지」 · 업종 「서비스/종합」 = 저장 안 됨(요청 전체 거절).

## 4. 결함 장부

| # | 결함 | 소유 = 파일:함수 | 뿌리 |
|---|---|---|---|
| D1 | 사용자 화면에서 사업자 네 칸(상호 · 사업자번호 · 업태 · 종목)이 열려 있다(바꾸면 늘 막힐 입력을 받음) | 새 CT `brand-scope.ts:brandEditableFields`(서버가 정하고 화면은 받은 목록만) | R131 |
| D2 | 막힐 때 어느 칸 때문인지 말하지 않는다 | 같은 CT(거른 칸 목록 `skipped` 를 답에) | R131 |
| D3 | 거절이 요청 전체를 버려 바꿀 수 있는 칸(브랜드명 · 업종)까지 잃는다 · 같은 꼴 = DM 머리 · 꼬리 저장(`dm-brand-frame.ts:87-89`) | 같은 CT(그 칸만 빼고 나머지 저장) | R131 |
| D4 | 관리자 칸 목록이 두 벌이다(`brand-basic-info.ts:65` 여섯 칸 · `dm-brand-frame.ts:14` 다섯 칸 · 통신판매업 신고번호는 뒤에만) · 브랜드 킷 저장은 관리자 칸(통신판매업 신고번호 = 킷 연락처 안)을 보지 않는다(`dm.ts:2165`) | 같은 CT(관리자 칸 한 목록) | R131 |
| D5 | (개선 요청) 브랜드 사실의 주인이 회사 하나로 고정 — 쓰는 자리 · 읽는 자리 전부 회사 키 | 새 CT `brand-scope.ts`(읽기 · 쓰기 한 곳 · 범위 = 회사 + 사용자) | R130 |
| D6 | 계정마다 다른 사업자가 세금계산서(정산 계정 단계)에만 있다 — 브랜드 학습 · DM 꼬리는 회사 칸만 본다 · 그 계정의 사업자를 두 곳에 손으로 넣어야 한다 | `billing-settings.ts:265 pickTaxbillParty`(계정 단계 판정 그대로 · `brand-scope.ts:brandLegalOf` 가 부른다) | R127 넓힘 |
| D7 | 회사 설정이 업태(`business_type` · 관리자 칸)를 누구나 바꾼다(`companies.ts:300` · 화면 `Settings.tsx:253` 도 열림) | `brand-scope.ts:saveBrand`(회사 설정의 브랜드 두 칸이 같은 쓰기로) | R131 |
| D8 | 머리 · 꼬리 저장의 빈 칸 판정이 쓰기 트랜잭션 밖이다(`dm-brand-frame.ts` 읽기 → `withTransaction`) · 동시 저장 둘이 같은 빈 칸을 둘 다 채운다 | `brand-scope.ts:saveBrand`(회사 줄 잠금 뒤 읽기 · 판정 · 쓰기 한 트랜잭션) | 뿌리 아님(동시 저장 · 같은 쓰기 함수로 옮기며 닫힘) |

같은 부류 판정: D1 ~ D4 · D7 = 한 뿌리(R131 · 바꿀 수 있는 칸을 서버만 알고 화면 · 다른 저장 자리는 모른다) · D5 = R130 · D6 = R127(같은 사실 두 곳 손 입력). 덧대기 0 — 옛 `BRAND_LEGAL_FIELDS` · `FRAME_FIELDS.admin` · `findLegalFieldChanges` 403 분기 · `dm-brand-frame` 403 분기는 CT 한 목록 · 한 거르기로 바뀌며 지워진다.

## 5. 처방 (추천안 = 나)

### 5-1. 저장 자리 (새 표 하나)

```sql
CREATE TABLE IF NOT EXISTS user_brand_profiles (
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id    uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  brand_name    varchar(100),
  industry_code varchar(30),   -- Q-A0 덤프 실측 = companies.industry_code varchar(30)
  contact       jsonb,
  sns           jsonb,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, company_id)
);
```

- 칸 = 기본정보 탭에서 사용자가 바꿀 수 있는 것만(브랜드명 · 업종 · 연락처 키들 · SNS 키들). 값이 없는 칸 = 회사 값을 쓴다(물려받음).
- 회사 경계 = 열쇠에 회사를 넣는다. 읽기는 `p.user_id = u.id AND p.company_id = u.company_id`(u = 그 회사의 그 계정 줄) · 쓰기는 그 계정 줄에서 `u.company_id` 를 가져와 넣고 충돌 열쇠도 `(user_id, company_id)` = 다른 회사의 줄을 읽지도 만들지도 못한다(계정이 다른 회사로 옮겨도 옛 회사 줄은 읽히지 않는다).
- users 에 칸을 더하지 않는 까닭 = `users` · `companies` 를 묶는 문장에서 `brand_name` 이 모호 칸(42702)이 될 수 있다.
- 칸 길이 = 구현 전 `information_schema` 로 `companies.brand_name` · `industry_code` 와 맞춘다(§9 Q-A0).
- 사업자 여섯 칸 · 통신판매업 신고번호는 이 표에 두지 않는다 — 계정 사업자는 이미 `billing_contacts(user_id)` 가 소유(D6).

### 5-2. CT `utils/brand-scope.ts` (브랜드 읽기 · 쓰기 한 곳)

- `type BrandScope = { companyId: string; userId: string | null }` — userId = 그 일의 주인(§5-3) · 관리자 id 여도 된다.
- **사용자 범위 판정 한 곳**: 읽기 한 문장(`loadBrand(scope)`)이 `companies` 에 `users u ON u.id = scope.userId AND u.company_id = scope.companyId AND u.user_type = 'user'` 와 `user_brand_profiles p ON p.user_id = u.id AND p.company_id = u.company_id` 를 LEFT JOIN 한다. 그 줄이 있으면 사용자 범위(`scope: 'user'`) · 없으면(관리자 · 다른 회사 · 없는 id · null) 회사 범위. 따로 묻는 함수 0(읽기마다 같은 문장).
- **읽기**:
  - `brandIdentityOf(scope)` → `{ brand_name, industry_code, display_name, scope }` — 사용자 값이 비지 않았으면 그것 · 아니면 회사 칸. `display_name = brand_name || companies.company_name`(지금 `brand_name || company_name` 꼴 그대로).
  - `brandLegalOf(scope)` → 여섯 칸 + `mail_order_no` + `source`(`account` · `companies`). `pickTaxbillParty` 에 계정 단계 칸(`billing_contacts` user_id = scope.userId 줄 · billing-pdf 와 같은 SELECT)과 회사 칸만 넘긴다 = 계정 단계 사업자번호가 있으면 그 묶음 통째 · 없으면 회사 칸 통째(단계를 섞지 않는다 · 회사 단계 정산은 넘기지 않는다 = 지금 그대로 · §1). 통신판매업 신고번호 = `companies` 면 회사 킷 연락처 값(지금 그대로) · `account` 면 빈 값(다른 사업자의 번호를 붙이지 않는다 · 계정 칸 = 추가 과제 B4 · 꼭 칸 아님 `dm-brand-frame.ts:22`).
  - `brandKitOf(scope)` · `brandKitRawOf(scope)` → 회사 킷 그대로 + `contact` · `sns` 만 키마다 사용자 값으로 덮음 · `contact.mail_order_no` = `brandLegalOf` 값. 로고 · 색 · 서체 · 말투 · 태그 = 회사 킷 그대로.
  - `brandFrameOf(scope)`(`dm-brand-frame.ts` · 머리 · 꼬리 칸) = 위 셋으로 채운다.
- **관리자 칸 한 목록** `BRAND_ADMIN_FIELDS` = 상호 · 사업자번호 · 업태(`business_type`) · 종목 · 대표자 · 주소 · 통신판매업 신고번호. `dm-brand-frame` 칸 표의 관리자 표시 · 회사 설정 저장 · 기본정보 저장 · 머리 꼬리 저장이 이 목록 하나로 거른다(킷 저장 주소는 연락처를 받지 않는다 = §5-4 · 통신판매업 신고번호가 킷으로 들어오는 길 0).
- **바꿀 수 있는 칸** `brandEditableFields(range, legalSource)`(`range` = `loadBrand` 가 정한 범위):
  - 사용자 범위 = 브랜드명 · 업종 · 연락처 키(통신판매업 신고번호 제외) · SNS 키 → 쓰는 곳 = 자기 `user_brand_profiles`.
  - 회사 범위(관리자) = 브랜드명 · 업종 · 연락처 · SNS → 회사 칸 · 회사 킷(지금 그대로) · 관리자 칸은 `legalSource = companies` 일 때만(그 관리자 계정에 계정 단계 사업자가 있으면 그 칸은 정산에서만 바뀐다 = `billing_owned`).
  - 로고 · 색 · 서체 등 킷의 나머지 키 = 누구나 회사 킷(지금 그대로 · 범위 판정 밖).
- **쓰기 하나** `saveBrand(scope, actor, patch: { basic?, contact?, sns?, kit? })` → 바꿀 수 있는 칸만 쓰고 나머지는 `skipped: [{ field, reason: 'admin_only' | 'billing_owned' }]` 로 답(요청 전체 거절 0 · 끝나면 다시 읽어 답). 사업자번호 형식 CT(`normalizeBizNumber` · 400)는 그대로 · 관리자 칸은 지금 값과 다를 때만 쓴다(`sameLegalValue`).
  - **한 동작 = 한 번 · 한 트랜잭션 · 회사 줄 잠금 먼저**: 트랜잭션 첫 문장 = `SELECT 1 FROM companies WHERE id = $1 FOR UPDATE`. 같은 회사의 브랜드 저장(기본정보 · 킷 · 머리 꼬리 · 회사 설정 브랜드 칸 · 사용자 줄)이 이 줄에서 차례가 된다 → 지금 값 읽기 · 범위 · 관리자 칸 판정 · 머리 · 꼬리 「빈 칸 채우기」 판정 · 쓰기가 모두 잠금 뒤 그 안이다(뒤 저장은 앞 저장이 쓴 값을 읽고 판정 · 두 저장이 같은 빈 칸을 둘 다 채우는 일 0 = D8). `ponytail:` 회사 단위 잠금 · 브랜드 저장은 사람이 누르는 빈도라 회사 안 경합이 문제 되면 계정 단위로 나눈다.
  - 정산 계정 사업자 등록(슈퍼관리자 정산 탭)은 이 잠금을 잡지 않는다: `billing_owned` 판정이 등록과 엇갈려 관리자가 회사 칸을 쓰게 되면, 그 관리자가 저장 때 본 것이 회사 칸이었고 쓴 곳도 회사 칸이다(다른 계정이 쓰는 회사 값 · 등록된 계정은 계정 사업자를 읽음 · 잃는 값 0).
  - **보낸 칸 · 키만 다룬다**: 안 보낸 칸 · 연락처 키 · SNS 키 = 손대지 않는다. 화면은 바꾼 칸 · 키만 보낸다(§5-5 · 비운 칸 = 빈 값으로 보냄). 그래서 같은 계정의 다른 화면이 방금 바꾼 칸을 이 화면의 옛 값이 지우지 않는다.
  - **주소 = 계약**(1R #6 · 2R #3 · 3R #1 · #3 · 4R #1 · 5R #1 · 6R #1 같은 뿌리 = 같은 주소의 뜻이 옛 · 새 서버에서 달라 옛 · 새 화면과 섞일 때 값이 다른 범위로 건너감 · 구조로 고침): 뜻이 바뀌는 읽기 · 저장은 새 주소(`/v2`)에만 둔다. 옛 주소는 옛 계약 그대로이고 뜻이 바뀐 칸은 옛 주소로 받지 않는다 — 읽기 = 회사 값(CT 를 사용자 없이 부른다 = 지금 응답과 같은 값) · 불러온 값을 통째로 되돌려 보내는 저장(기본정보 · 회사 설정) · 범위가 바뀌는 빈 칸 채우기(머리 · 꼬리) = 몸과 상관없이 쓰기 0 · 킷 저장(`PUT brand-kit`) = 뜻이 같은 회사 공통 시각 칸(로고 · 색 · 서체 · 말투 등)만 받고 몸에 뜻이 바뀐 `contact` · `sns` 가 있으면 쓰기 0(같은 몸의 시각 칸도 0) · 409 `BRAND_FORM_RELOAD` 「화면이 새로 바뀌었어요. 새로 고침한 뒤 다시 저장해 주세요.」(옛 화면 = 서버 `error` 글을 그대로 띄운다 `BrandBasicInfoTab.tsx:66` · `Settings.tsx:149` · 옛 기본정보 탭은 그 거절에서 멈춰 킷 주소를 부르지 않는다 `:66`). 새 화면은 바뀐 뜻이 필요한 읽기 · 저장을 `/v2` 로만 부른다 · 옛 서버에는 `/v2` 가 없어 404(`app.ts:634`) = 읽기 · 쓰기 0. 그래서 옛 화면은 어느 서버에서든 회사 값만 받고 옛 서버에서만 저장된다(지금 동작) · 새 화면은 새 서버에서만 읽고 저장한다 · 배포 중 · 되돌린 뒤 · 화면을 연 채 어느 쪽이 섞여도 사용자 범위 값이 회사 칸으로 건너가는 길이 없다(몸 꼴 판정 0 · 화면이 서버 판을 가늠하는 판정 0). 주소 표 = §5-4.
  - **물려받음 규칙**(사용자 범위 · 보낸 칸마다): 보낸 값이 비었거나 지금 회사 값과 같으면 사용자 값을 지운다(= 회사 값을 쓴다) · 다르면 그 값을 둔다. 회사 값이 나중에 바뀌면 사용자가 따로 넣지 않은 칸은 따라간다.
  - 사용자 줄 쓰기 = `INSERT … SELECT u.id, u.company_id FROM users u WHERE u.id = $user AND u.company_id = $company AND u.user_type = 'user' ON CONFLICT (user_id, company_id) DO UPDATE` 한 문장(`contact` · `sns` = 기존 값에 보낸 키 합치기 · 지울 키 빼기 · DB 안에서).
- 옛 함수 처리: `getBrandBasicInfo` · `updateBrandBasicInfo` · `getCompanyBrandKit(Raw)` · `updateCompanyBrandKit` · `mergeBrandKitContact` · `setBrandKitLogoIfEmpty` 는 CT 안의 회사 단계 쓰기 · 읽기로만 남고(밖에서 부르는 곳 0 · §7 C2), 밖은 CT 만 부른다. `brandFrameOf` · `saveBrandFrame` · `syncTemplateFrame` · `templateReleaseBlock` · `emailReleaseBlocker` 는 첫 인자가 `BrandScope` 로 바뀐다(tsc 가 부르는 곳 전부를 잡는다).

### 5-3. 누구의 브랜드인가 (사용자 출처 규칙 한 줄)

**그 일의 주인.** 저장된 일감을 다루면 그 일감을 만든 계정(`created_by` · `user_id`) · 저장 전 일(새로 만들기 · 저장 전 초안 고치기)이면 요청한 계정 · 자동 발송이면 그 일감의 주인 칸. 관리자 계정 = 사용자 값이 없어 회사 값.

**전파 = 타입.** 범위를 만드는 자리는 아래 「뿌리」뿐이고, 그 아래 브랜드를 읽는 함수는 모두 `BrandScope` 를 받는다. CT 읽기 · 머리 꼬리 함수의 첫 인자가 `BrandScope` 라 tsc 가 부르는 곳 전부를 잡고, SQL 글자로 직접 읽는 자리는 계약 시험 C1 이 잡는다(손 목록에 기대지 않는다 · 1R 에서 손 목록이 머리 · 꼬리 발행 · 메일 발송 동기화 · 업종 조회를 놓쳤다).

| 뿌리 무리 | 자리(파일:줄 · 지금 소스 기준) | 주인 |
|---|---|---|
| 요청 · 저장 전 | `routes/ai.ts` 235(문안 스타일 예시 업종) · 289 · 415 · 725 · 817 · 1537 · 1580 · 2023 · 2130 · 2816 · 4468(저장 전 여정 패키지 고치기 `journey-ai-editor.ts`) / `routes/cdp.ts` 1323 · 1701 · 1941 · 2420 / `routes/dm.ts` 1048 · 2155 · 2170 · 2195 · 2213 · 2218 · 2937 · 2949 / `routes/email.ts` 560 · 1218 · 1270 · 1342 · 1894 · 1904 / `routes/image-studio.ts` 129 · 243 / `routes/line-templates.ts` 101 · 136 / `routes/sns.ts` 675 · 716 · 761 / `routes/video-cf.ts` 50 / `routes/companies.ts` 155 · 251 · 299(회사 설정의 브랜드명 · 업종 칸) / 템플릿 DM · 메일 만들기 `dm-template-build.ts` 454 · 530 · 537(호출부가 받은 사용자) / `team-produce.ts` 737 · Team 다리 처리 함수(그 처리 함수가 받는 사용자 = 지금 Team 이 넘기는 사용자) / 문안 두뇌 `composeCopyBrain` 호출 셋(`dm-ai.ts:332` · `email-ai.ts:303` · `services/ai.ts:1347` · 호출부의 사용자) | 요청한 계정(`req.user.userId` · 호출부가 받은 사용자) |
| 요청 · 저장된 일감 | `routes/email.ts` 643(메일 캠페인) / 여정 칸 변형 `routes/ai.ts:5164` → `variant-generator.ts:96`(그 칸의 `journeys.created_by` · 조회에 작성자를 더함) / `journey-step-diagnosis.ts` 312(여정) / `planner-confirm.ts` 325 · `planner-recheck.ts` 821 · `planner-copy.ts` 42 · `planner-build.ts` 281(플래너 접점) / DM 발행 잠금 `dm-publish-core.ts:55` → `templateReleaseBlock`(그 DM `dm_pages.created_by`) / 메일 발송 잠금 `emailReleaseBlocker`(그 캠페인 `email_campaigns.created_by` · 부르는 곳이 캠페인 작성자를 함께 넘김) | 그 일감 `created_by` |
| 자동 | `auto-campaign-worker.ts` 210 · 1467 / `journey-message-render.ts` 65 / 메일 발송 엔진 `email-channel.ts` 629(머리 · 꼬리 맞춤 `syncTemplateFrame`) · 633(킷) / `continuous-operator.ts` 1088 / `full-analysis-runner.ts` 32 | `auto_campaigns.user_id` · `journeys.created_by` · `email_campaigns.created_by`(`campaign.createdBy`) · `continuous_operators.created_by` · 그 실행의 `created_by` |
| 회사 단위가 뜻 | `routes/admin.ts` 1727 · 1757(슈퍼관리자 회사 편집) · `performance-benchmark.ts` 42 · 151(회사 업종별 성과 비교 = 회사 단위 통계) · `training-logger.ts` 430(학습 기록의 회사 업종) | 회사(바뀜 0 · C1 면제 · 줄마다 이유) |

- 기억 · 캐시: 브랜드를 읽고 결과를 기억하는 자리는 기억 열쇠에 그 범위의 브랜드를 넣는다. 지금 확인한 자리 = 한 줄 판단 기억 `one-line-ct/index.ts:145`(열쇠 = 회사 · 한 줄 지문 → 회사 · 요청 계정 · 브랜드명 · 업종 · 한 줄 지문 · 같은 회사 두 계정은 브랜드가 같아도 기억을 나누지 않는다 · 같은 계정이 브랜드를 바꾸면 옛 기억이 안 나온다 · 차감 멱등 열쇠는 회사 단위 그대로). AI 응답 캐시(`services/ai.ts:134` 열쇠 = 회사 · 프롬프트 글 = 브랜드가 글에 들어가 저절로 갈림) · 한 줄 문안 기억(`services/ai-line.ts` 열쇠 = 시도 토큰) · 템플릿 예시 기억(`routes/line-templates.ts:66` 브랜드 안 읽음) = 바뀜 0.
- 새 화면 중 사용자 범위 값이 필요한 곳(`BrandBasicInfoTab` 기본정보 · 킷 읽기 · `BrandLearningCard` 기본정보 읽기 · `DmEditScreen` 킷 읽기(「브랜드 기본」 칩이 킷 연락처까지 넣는다) · `DmTemplateWizard` 머리 · 꼬리 · `Settings.tsx`)은 `/v2` 를 부른다. 회사 공통 시각 칸만 쓰는 곳(`BrandKitTab` 읽기 · 저장 · `QuickCampaignPage` 로고 · 색)은 옛 주소 그대로(뜻이 같다 · §5-4).

### 5-4. 라우트

| 주소 | 지금 | 바뀜 |
|---|---|---|
| GET `/api/dm/brand-basic-info` · 새 `/v2` | 회사 칸 | 옛 = 회사 값 `{ basic_info }`(지금 그대로 · `brandIdentityOf` · `brandLegalOf` 를 사용자 없이) · 새 = `{ basic_info, editable: string[], legal_source, scope: 'user' \| 'company' }`(범위 값 · 여섯 칸 = `brandLegalOf`) |
| PUT `/api/dm/brand-basic-info` · 새 `/api/dm/brand-basic-info/v2` | 관리자 칸 바뀜 = 403 전체 거절 · 연락처 · SNS 는 화면이 킷 주소로 따로 보냄(두 요청 · 두 트랜잭션) | 옛 주소 = 409 `BRAND_FORM_RELOAD` · 쓰기 0 · 새 주소 몸 = `{ changes: { 기본 칸 · 선택 contact · sns } }`(바꾼 칸 · 키만) → `saveBrand` 한 번 = 한 트랜잭션 · `{ basic_info, contact, sns, skipped }`(§5-2) |
| GET `/api/dm/brand-kit` · 새 `/v2` | 회사 킷 | 옛 = 회사 킷(지금 그대로) · 새 = 범위 킷(`brandKitOf` · 연락처 · SNS 만 사용자 값) |
| PUT `/api/dm/brand-kit` (옛 주소만 · 새 주소 없음) | 회사 킷 · 누구나 덮어씀 · 통신판매업 신고번호 판정 0 | 몸에 `contact` 또는 `sns` 키가 있으면 = 쓰기 0 · 409 `BRAND_FORM_RELOAD`(뜻이 바뀐 칸 · 이 칸을 보내는 화면 = 옛 기본정보 탭의 두 번째 저장뿐 `BrandBasicInfoTab.tsx:73`) · 그 밖(로고 · 색 · 서체 · 말투 등 회사 공통 시각 칸) = 회사 킷(지금 그대로 · `updateCompanyBrandKit` · 새 화면 `BrandKitTab` 이 보내는 몸 `BrandKitTab.tsx:85 ~ 91`). 연락처 · SNS · 통신판매업 신고번호 저장 = `brand-basic-info/v2` 한 주소(`saveBrand`) |
| GET · PUT `/api/dm/brand-frame` · `/api/email/brand-frame` · 새 `/v2` 둘 (`dm.ts:2933` · `:2944` · `email.ts:1894` · `:1904` · Team 다리 같은 처리 함수) | 관리자 칸 남으면 403 전체 거절 | 옛 GET = 회사 값(지금 그대로) · 옛 PUT = 409 `BRAND_FORM_RELOAD` · 새 = 범위 읽기 · `saveBrand`(빈 칸 채우기 규칙 그대로) · 관리자 칸 = `skipped` · Team 다리 = 처리 함수를 바로 부른다(주소와 무관 · 범위 = Team 이 넘기는 사용자) |
| GET `/api/companies/settings` (`companies.ts:153`) · 새 `/v2` | 회사 `brand_name` · `business_type` | 옛 = 지금 그대로(회사 값 · 다른 칸 소비처 `Dashboard` · `AutoSendFormModal` 등 읽기 = 그대로) · 새 = 같은 답에서 두 칸을 범위 값으로(`brandIdentityOf` · `brandLegalOf`) + `brand_editable`(`brandEditableFields` 그대로) · `brand_legal_source` |
| PUT `/api/companies/settings` (`companies.ts:297`) · 새 `/api/companies/settings/v2` | `brand_name` · `business_type`(업태 · 관리자 칸) = 누구나 회사 칸에 씀(`:299 ~ 300`) | 옛 주소 = 409 `BRAND_FORM_RELOAD` · 설정 칸 전부 쓰기 0 · 새 주소 = 지금 처리에서 두 칸을 UPDATE 에서 빼고 몸의 `brand_changes` 에 온 것만 `saveBrand`(몸 바로 아래 `brand_name` · `business_type` 은 읽지 않는다 · 사용자 = 브랜드명 → 자기 값 · 업태 = `skipped(admin_only)` · 계정 사업자 있는 관리자 = 업태 `skipped(billing_owned)` · 그 밖 관리자 = 회사 칸 지금 그대로) · 나머지 설정 칸 UPDATE 와 `saveBrand` = 한 트랜잭션(`saveBrand` 가 부르는 쪽 연결을 받는다 · 선택 인자 · 없으면 스스로 연다) · 답에 `skipped` · 나머지 설정 칸 처리 = 지금 그대로(같은 함수) |
| 새 표 쓰는 라우트 catch | — | `column` · `does not exist` 또는 `user_brand_profiles` 없음(42P01) = 503 `DB_MIGRATION_PENDING` 「DB 마이그레이션 필요 — user_brand_profiles CREATE 실행 요청」 · 읽기는 표가 없으면 회사 값(지금과 같음) |

- `skipped` 는 보낸 값이 그 범위의 지금 값과 다른 관리자 칸만 담는다(불러온 값을 그대로 다시 보내는 저장 = `skipped` 0).

### 5-5. 화면

- **기본정보 탭** (`BrandBasicInfoTab.tsx`):
  - 사업자 네 칸(상호 · 사업자번호 · 업태 · 종목) = 서버 `editable` 에 없으면 잠금(회색 · 입력 0) · 잠겼을 때 그 묶음 아래 한 줄은 사업자 출처(`legal_source`)로 고른다(전화번호 = `constants/company.ts COMPANY_PHONE`): `companies` 「회사 사업자 정보예요. 이 계정만 다른 사업자를 쓰려면 고객센터(1800-8125)로 알려 주세요.」 · `account`(사용자 · 관리자 같음) 「정산에 등록된 이 계정의 사업자예요. 바꾸려면 고객센터(1800-8125)로 알려 주세요.」
  - 읽기 = GET `brand-basic-info/v2` · `brand-kit/v2` · 저장 = 요청 하나(PUT `brand-basic-info/v2` · 몸 `{ changes }` = 기본 칸 + `contact` · `sns`) · `changes` = 불러온 값에서 바꾼 칸 · 키만(`editable` 안 · 비운 칸 = 빈 값) · 바꾼 것이 없으면 요청 0 · 킷 주소를 따로 부르지 않는다.
  - 답 `skipped` 가 있으면 사유대로 알림: `admin_only` 「저장했어요. ○○ · ○○는 바뀌지 않았어요(관리자만 바꿀 수 있어요).」 · `billing_owned` 「저장했어요. ○○ · ○○는 바뀌지 않았어요(정산에 등록된 이 계정의 사업자예요).」 · 없으면 지금 문장. (새 화면은 잠긴 칸을 보내지 않아 `skipped` 는 화면과 서버 판정이 엇갈린 때만 온다.)
  - 탭 맨 위 한 줄: 사용자 범위 「이 계정의 브랜드예요. 비워 둔 칸은 회사 기본값을 써요. 브랜드킷 · 브랜드보이스는 회사 공통이에요.」 · 관리자 「회사 기본값이에요. 계정마다 따로 넣은 값이 있으면 그 계정은 그 값을 써요.」
- **회사 설정** (`pages/Settings.tsx:253` 「업종」 = `business_type`): 읽기 = GET `/api/companies/settings/v2` · 잠금 = 답의 `brand_editable` 에 `business_type` 이 없을 때(`isAdmin` 로 정하지 않는다 · 계정 사업자 있는 관리자도 잠김) · 잠겼으면 고르기 칸 대신 서버 값을 읽기 전용 글자로 보인다(고르기 목록에 있는 값 = 그 이름 · 없는 값 = 받은 글자 그대로 · 계정 사업자 업태 「소프트웨어」 같은 자유 글이 「선택」으로 보이지 않게) · 아래 한 줄 = 출처로: `companies` 「관리자만 바꿀 수 있어요.」 · `account` 「정산에 등록된 이 계정의 사업자 정보예요. 바꾸려면 고객센터(1800-8125)로 알려 주세요.」 · 저장 = PUT `/api/companies/settings/v2` · 몸 = 브랜드명 · 업종을 몸 바로 아래에서 빼고, 불러온 값에서 바뀌었을 때만 `brand_changes` 에 싣는다(나머지 설정 칸 = 지금 그대로) · 답 `skipped` 가 있으면 기본정보 탭과 같은 사유별 알림(문장 = 아래 공용 함수 한 곳)을 띄우고 설정을 다시 읽는다(잠금 · 표시 값이 서버 값으로 바뀐다 · 화면을 연 뒤 계정 사업자가 등록된 관리자 = `billing_owned`).
- 바꾼 칸 고르기 · 거른 칸 알림 문장 · 읽기 · 저장 실패 문장 = 화면 공용 함수 셋(`frontend/src/utils/brand-form.ts:pickChanged` · `skippedNotice` · `brandFailText`(답 404 = 「화면이 새로 바뀌는 중이에요. 잠시 뒤 새로 고침해 주세요.」 · 그 밖 = 서버 `error` 글 · 없으면 「저장하지 못했어요.」) · 두 화면이 같이 쓴다).
- **브랜드킷 탭 · 창 머리** = 바뀜 0(킷 = 회사 공통 그대로).
- 디자인 = 지금 탭 모양 그대로(새 창 0) · `break-keep` · 폭 320 ~ 1920 · 모델명 0 · native dialog 0.

## 6. 같은 뿌리 전수 (R131 · 관리자 칸 판정 자리 · 같은 배포 grep)

grep = `관리자만 (바꿀|수정|변경|저장)|_ADMIN_ONLY|AdminOnly\w*\(` (routes · utils) + 관리자 칸 이름(`business_type` · `business_category` · `business_number` · `ceo_name` · `mail_order_no`)을 쓰는 UPDATE 전수.

| 자리 | 지금 | 판정 |
|---|---|---|
| `dm.ts:2215` 기본정보 | 전체 거절 | 이 설계(D3) |
| `dm-brand-frame.ts:88` 머리 · 꼬리 | 전체 거절 | 이 설계(D3) |
| `dm.ts:2165` 브랜드 킷 | 관리자 칸(통신판매업 신고번호) 판정 0 | 이 설계(D4) |
| `companies.ts:300` 회사 설정 | 업태(`business_type`)를 누구나 씀 · 화면 `Settings.tsx:253` 도 열려 있음 | 이 설계(D7) |
| `companies.ts:249` 회사 설정 그 밖 | 관리자 칸만 거르고 나머지 저장(C113 · `company-settings-fields.ts`) | 이미 같은 처방 · 바뀜 = 브랜드 두 칸만 CT 로 |
| `routes/admin.ts` 1727 · 1757 슈퍼관리자 회사 편집 | 슈퍼관리자만 | 해당 없음 |
| `marketing-planner.ts:593` 월 대행 취소 · `marketing-diagnosis.ts:60` | 동작 하나를 관리자만 | 칸 거르기 아님 · 해당 없음 |

R130(브랜드 주인 = 회사 고정) 전수 = §5-3 표 + 계약 시험 C1 · C3(기계 추출). 브랜드 문장에 쓰는 `brand_tone` · `brand_slogan` · `brand_description` · 브랜드보이스(`ai_company_memory`) · 킷의 로고 · 색 · 서체 · 말투 · 태그(`sns_tag_set` 등)는 회사 단위로 남는다(추가 과제 B1 · B2 · B6).

## 7. 계약 시험 (대상은 소스에서 기계로 뽑는다)

| 이름 | 무엇을 | 대상 뽑기 | 변이(빨간불이어야) |
|---|---|---|---|
| `brand-scope-1216` C1 | 백엔드 SQL 중 `companies` 의 `brand_name` · `industry_code` 를 읽는 문장(템플릿 · 보통 글자 둘 다) · `brand_kit` 의 `contact` · `sns` 를 읽는 자리 = CT 파일 안에만 · 면제 = §5-3 「회사 단위가 뜻」 줄(줄마다 이유 · 낡은 면제 = 실패) | backend `src` 글자 전수(시험 제외) | 한 자리를 옛 SQL 로 되돌리기 |
| C2 | 옛 회사 키 함수(`getBrandBasicInfo` · `updateBrandBasicInfo` · `getCompanyBrandKit(Raw)` · `updateCompanyBrandKit` · `mergeBrandKitContact` · `setBrandKitLogoIfEmpty` · `resolveCompanyIndustry`)를 부르는 곳 = CT 파일 안만(면제 = C1 과 같은 표) | backend `src` 호출 전수 | 라우트 하나를 옛 함수로 |
| C3 | CT 읽기 · 쓰기 함수와 `brandFrameOf` · `saveBrandFrame` · `syncTemplateFrame` · `templateReleaseBlock` · `emailReleaseBlocker` 의 첫 인자 타입 = `BrandScope` | 내보내기 서명 | 인자를 `companyId: string` 으로 |
| C4 | 관리자 칸 목록 한 벌 — `dm-brand-frame` 칸 표의 관리자 표시 = `BRAND_ADMIN_FIELDS ∩ 칸 표` · 다른 파일에 관리자 칸 배열 0 | 두 파일 글자 | 칸 표에서 통신판매업 신고번호 관리자 표시 빼기 |
| C5 | 화면 계약 — 기본정보 탭의 사업자 네 칸 잠금이 서버 `editable` 에서 온다 · 저장 = 요청 하나 · 몸 = `{ changes: pickChanged 결과 }`(킷 주소 부르기 0) · 회사 설정 업종 잠금 = 서버 `brand_editable`(`isAdmin` 글자 0) · 잠긴 업종 = 읽기 전용 글자(서버 값) · 회사 설정 몸의 브랜드명 · 업종 = `brand_changes` 안에만(몸 바로 아래 0) · 주소 표(§5-4 · 부르는 곳마다 한 줄 · 목록이 소스에서 뽑은 것과 같아야): `brand-basic-info` · `brand-frame` 을 부르는 곳 = 전부 `/v2`(옛 주소 0) · `companies/settings` = `Settings.tsx` 의 GET · PUT 만 `/v2` · 그 밖 일곱 곳(`AutoSendFormModal` · `Dashboard` 셋 · `DmSendAndTrackModal` · `MakeSendModal` · `AiLinePage` = 080 번호 · 회사명 · 동기화 막힘 · 단가만 읽고 브랜드 두 칸을 읽지 않는다) = 옛 GET 그대로 · `brand-kit` 읽기 = `BrandBasicInfoTab` · `BrandLearningCard` · `DmEditScreen` 은 `/v2` · `BrandKitTab` · `QuickCampaignPage` 는 옛 주소 · `brand-kit` PUT = `BrandKitTab` 하나 · 몸에 `contact` · `sns` 0 | frontend `src` 의 그 주소 글자 전수 · `BrandBasicInfoTab.tsx` · `Settings.tsx` 글자 | 한 칸 잠금 빼기 · 업종 잠금을 `isAdmin` 으로 · 통째 몸 · 몸 바로 아래 `brand_name` · 한 곳을 옛 주소로 · 080 읽는 곳을 `/v2` 로 · 킷 PUT 몸에 `contact` |
| C6 | 저장된 일감 · 자동 경로 주인 — §5-3 「요청 · 저장된 일감」 · 「자동」 줄 자리의 범위 사용자 = 그 표의 주인 칸(`created_by` · `user_id` · `createdBy`) | 그 파일들의 CT 호출 인자 글자 | 주인 칸을 요청자로 |
| C7 | 한 줄 판단 기억 열쇠에 요청 계정 · 범위 브랜드명 · 업종이 들어간다 · 차감 멱등 열쇠는 회사 · 지문 그대로 | `one-line-ct/index.ts` 글자 | 열쇠에서 계정 빼기 · 브랜드 빼기 |
| `brand-scope-1216.pg` P1 | 사용자 A 저장(브랜드명 · 업종 · 연락처) → A 읽기 = A 값 · 같은 회사 B · 관리자 읽기 = 회사 값 · 회사 칸 · 회사 킷 바뀜 0 | 실 PG | 쓰기를 회사로 |
| P2 | 사용자 A 가 여섯 칸 바꾼 저장 = 브랜드명 · 업종 저장 + `skipped` 에 바꾼 칸만 · 불러온 값 그대로 = `skipped` 0 · 회사 칸 바뀜 0 | 실 PG | 거르기 대신 전체 거절 |
| P3 | 계정 사업자(`billing_contacts` user_id = A · 사업자번호 있음) → A 의 여섯 칸 = 그 묶음(`pickTaxbillParty` 계정 단계와 같은 값) · 통신판매업 신고번호 = 빈 값 · B = 회사 칸 · 회사 단계 정산 사업자만 있는 회사 = 회사 칸(지금 그대로) | 실 PG | 단계 섞기(상호만 계정) · 회사 단계 정산 읽기 |
| P4 | 관리자 · 그 관리자 계정에 계정 사업자 있음 = 여섯 칸 쓰기 `skipped(billing_owned)` · 없음 = 회사 칸에 씀 | 실 PG | 정산 판정 빼기 |
| P5 | 물려받음 · 보낸 키만 — A 의 두 화면이 각각 대표전화 · 고객센터 번호만 `changes` 로 보냄(겹쳐서) → A 줄에 두 키 모두 · 그 뒤 관리자가 회사 고객센터 번호를 바꿔도 A 읽기 = A 가 넣은 번호(사용자 값 그대로) · A 가 고객센터 번호를 빈 값으로 보냄 = A 줄에서 그 키 지움 · 관리자가 회사 고객센터 번호를 다시 바꾸면 A 읽기 = 새 회사 번호(물려받음) · 안 보낸 키(대표전화) = 그대로 · 옛 주소 PUT(기본정보 · 회사 설정 · 머리 꼬리 둘 · 옛 통째 몸 · `changes` 몸 둘 다) = 409 `BRAND_FORM_RELOAD` · A 줄 · 회사 칸 · 회사 킷 · 다른 설정 칸 전부 그대로(새 화면이 방금 저장한 A 값이 남음) · 옛 킷 PUT 몸에 `contact` 또는 `sns`(시각 칸과 섞인 몸 포함) = 409 · A 줄 · 회사 킷 바뀜 0 · 시각 칸만 = 회사 킷(지금 그대로) · 옛 GET 셋(기본정보 · 킷 · 회사 설정) · 옛 머리 꼬리 GET = A 로 불러도 회사 값(A 값 0 · 옛 화면이 받아 옛 서버로 되돌려 보낼 사용자 값 0) | 실 PG | 같은 값도 저장 · 덮어쓰기 UPDATE · 안 보낸 키 지우기 · 옛 주소 받기 |
| P6 | 회사 설정 — 사용자: 브랜드명 → A 값 · 업태 바꿈 = `skipped(admin_only)` · GET `brand_editable` 에 업태 없음 · 회사 칸 바뀜 0 · 계정 사업자 있는 관리자: 업태 = `skipped(billing_owned)` · GET `brand_editable` 에 업태 없음 · GET `business_type` = 계정 사업자의 자유 글 업태(「소프트웨어」) 그대로 · 화면을 연 뒤(GET `brand_editable` 에 업태 있음) 그 관리자 계정에 계정 사업자가 등록되고 업태를 바꿔 저장 = 답 `skipped(billing_owned)` · 회사 칸 바뀜 0 · 다시 읽은 GET `brand_editable` 에 업태 없음 · 그 밖 관리자: 두 칸 회사 칸에 씀(지금 그대로) | 실 PG | 업태 거르기 빼기 · 관리자면 무조건 열기 |
| P7 | 최종 렌더 — 같은 회사 A(계정 사업자 · 브랜드명 있음) · B(없음)의 템플릿 DM 발행 잠금 · 템플릿 메일 발송 엔진 머리 꼬리 맞춤 결과 = A 는 A 값 · B 는 회사 값 · 관리자가 대신 발행해도 DM 주인(A) 값 · 여정 렌더(`journey-message-render`) `company.brand_name` = 여정 만든 사용자 값 · 자동발송 = `auto_campaigns.user_id` 사용자 값 · 여정 칸 변형 = 여정 만든 사용자 값 | 실 PG | 주인 = 요청자 |
| P8 | 한 줄 판단 — 같은 회사 A · B 가 둘 다 회사 브랜드를 물려받은 채 같은 한 줄 → 둘 다 판단 함수를 탄다(기억 재사용 0) · 같은 A 두 번 = 기억 재사용 · A 가 브랜드명을 바꾼 뒤 = 판단 함수를 다시 탄다 | 실 PG + 판단 대역 | 열쇠에서 계정 빼기 · 브랜드 빼기 |
| P9 | 표가 없을 때 읽기 = 회사 값 · 쓰기 = 503 `DB_MIGRATION_PENDING` | 실 PG(표 없는 DB) | 표 없음 = 500 |
| P10 | 동시 저장 — 같은 회사 머리 · 꼬리 빈 칸에 두 저장을 겹쳐 보냄 → 앞 저장 값이 남고 뒤 저장은 그 칸을 건너뜀 · 같은 사용자 줄 두 저장 = 두 키 모두 남음 | 실 PG(연결 둘) | 회사 줄 잠금 빼기 |
| P11 | 회사 경계 — 다른 회사 `company_id` 로 넣어 둔 A 의 줄 = A 읽기에 안 나옴 · A 저장이 다른 회사 줄을 만들거나 고치지 않음 | 실 PG | JOIN 에서 회사 조건 빼기 · 충돌 열쇠를 user_id 하나로 |
| P12 | 한 동작 한 트랜잭션 — 관리자 기본정보 저장(브랜드명 + 연락처)에서 킷 쓰기를 시험 DB 트리거로 실패시키면 브랜드명도 그대로 · 회사 설정 저장에서 `saveBrand` 를 실패시키면 나머지 설정 칸도 그대로 | 실 PG(시험 트리거) | 기본정보 · 킷을 두 번 저장 · 설정 UPDATE 를 따로 커밋 |
| 기존 | 브랜드 기본정보 · 킷 · 머리 꼬리 · 세금계산서 사업자 · 회사 설정 시험 전체 | 그대로 통과(문장 바뀐 시험은 같은 커밋에서 새 문장으로) | — |

## 8. 직원 지시문 (구현 전 · 엑셀 한 장 · 시트 = 「브랜드 학습 계정마다」)

준비: 사용자 계정 = 아이디 sgbaek(인비토 시험 회사 · 일반 사용자) · 관리자 계정 = 아이디 mobile(Q-A2 1216 · 같은 회사 user_type admin).

| 순 | 하세요 | 보이면 맞음 | 맞음 / 다름 |
|---|---|---|---|
| 1 | 아이디 sgbaek 으로 로그인한다 | 첫 화면이 열린다 | |
| 2 | 「AI 오퍼레이터」 → 「AI 메모리」를 누르고 「브랜드 학습」 칸의 「브랜드 학습하기」(또는 「브랜드 학습 수정」)를 누른다 | 창 제목 「브랜드 학습」 | |
| 3 | 창 위쪽의 「기본정보」 탭을 누른다 | 탭 맨 위 「이 계정의 브랜드예요. 비워 둔 칸은 회사 기본값을 써요. 브랜드킷 · 브랜드보이스는 회사 공통이에요.」 · 상호(법인명) · 사업자등록번호 · 업태 · 종목 칸이 회색이고 눌러도 글자가 안 들어간다 · 그 아래 「회사 사업자 정보예요. 이 계정만 다른 사업자를 쓰려면 고객센터(1800-8125)로 알려 주세요.」 | |
| 4 | 「브랜드명」에 「임은지 시험」을 넣는다 | 칸에 「임은지 시험」 | |
| 5 | 「업종」에서 「서비스/종합」을 고른다 | 칸에 「서비스/종합」 | |
| 6 | 「대표전화」에 「02-0000-0000」을 넣는다 | 칸에 「02-0000-0000」 | |
| 7 | 「기본정보 저장」을 누른다 | 알림 「기본정보가 저장됐어요. DM·이메일·인앱 생성이 이 정보를 참고합니다.」 | |
| 8 | 창을 닫고 「브랜드 학습」 → 「기본정보」 탭을 다시 연다 | 브랜드명 「임은지 시험」 · 업종 「서비스/종합」 · 대표전화 「02-0000-0000」 | |
| 9 | 왼쪽 메뉴 「설정」을 누른다 | 「기본 정보」 칸의 브랜드명 「임은지 시험」 · 「업종」 칸이 회색이고 아래 「관리자만 바꿀 수 있어요.」 | |
| 10 | 로그아웃하고 관리자 아이디로 로그인한다 | 첫 화면이 열린다 | |
| 11 | 「AI 오퍼레이터」 → 「AI 메모리」 → 「브랜드 학습」 → 「기본정보」 탭을 연다 | 탭 맨 위 「회사 기본값이에요. 계정마다 따로 넣은 값이 있으면 그 계정은 그 값을 써요.」 · 브랜드명 칸에 「임은지 시험」이 없다 · 대표전화 칸에 「02-0000-0000」이 없다 | |
| 12 | 로그아웃하고 sgbaek 으로 다시 로그인 → 「AI 오퍼레이터」 → 「AI 메모리」 → 「브랜드 학습」 → 「기본정보」 탭 | 8번과 같은 값 | |

## 9. 구현 전 실측 · 배포 순서 · 되돌리기

- **Q-A0** (`db_column_verify_before_code`): `companies.brand_name` · `industry_code` 타입 · 길이 · `user_brand_profiles` 없음 확인(`information_schema`).
- **Q-A1** (§1 게이트): 계정 단계 정산 사업자(`billing_contacts` user_id 있음 · 사업자번호 있음) 전수 · 그중 상호 · 대표자 · 사업자번호 · 주소가 빈 계정 · 그 계정이 만든 템플릿 DM · 메일 수. 빈 칸 계정이 있으면 배포 전에 슈퍼관리자 정산 탭에서 채운다(채울 때까지 배포 0 · 단계 섞기로 때우지 않는다).
- **Q-A2**: c7c97996 의 관리자 아이디 · sgbaek 계정 단계 정산 사업자 유무(직원 지시문 3번 · 9번 문장 = 사업자 출처에 따라 갈린다 · 계정 사업자가 있으면 두 줄을 「정산에 등록된 이 계정의 사업자 …」 문장으로 바꿔 드린다).
- 배포 = ① DDL(`CREATE TABLE user_brand_profiles`) 실행 · `information_schema` 확인 출력 → ② 런북(`status/OPS.md` §2-2) 순서 그대로(백엔드 build:safe → 화면 build:safe → 적재 중 대량 발송 0건일 때 백엔드 재시작 → online 확인 · 순서는 런북이 소유 · 이 문서는 바꾸지 않는다). 표가 먼저 있어도 옛 코드는 안 읽는다 · 코드가 먼저여도 읽기 = 회사 값 · 쓰기 = 503 안내(§5-4).
- 섞이는 순간(주소가 가른다 · §5-2 주소 = 계약): ① 옛 화면 + 새 서버(배포 뒤 새로 고치지 않은 화면) = 옛 읽기 = 회사 값(지금 응답과 같음) · 옛 저장 = 409 「새로 고침한 뒤 다시 저장해 주세요」 · 아무것도 안 바뀜. ② 새 화면 + 옛 서버(화면 판이 바뀐 뒤 · 백엔드 재시작 전 · 되돌린 뒤 열려 있던 새 화면) = `/v2` 없음 404 · 읽기 · 쓰기 0(회사 설정의 다른 칸도) · 화면 문장 「화면이 새로 바뀌는 중이에요. 잠시 뒤 새로 고침해 주세요.」(`brandFailText`). ③ 옛 화면이 새 서버에서 읽고 → 서버를 되돌린 뒤 → 옛 서버로 저장 = 그 화면이 받은 값은 옛 읽기 = 회사 값뿐이라 되돌려 보내도 지금 동작과 같다(사용자 범위 값 · 계정 사업자 값이 회사 칸으로 건너갈 길 0). ④ 옛 기본정보 탭의 두 저장 사이에 서버가 바뀜(첫 저장 = 옛 서버 성공 · 두 번째 킷 저장 = 새 서버) = 두 번째는 몸에 `contact` · `sns` 가 있어 409 · 쓰기 0 · 옛 탭은 자기 문장 「기본정보는 저장됐지만 연락처·SNS 저장에 실패했어요.」(`BrandBasicInfoTab.tsx:76` · 지금 코드)를 띄운다 = 회사에서 읽은 연락처가 사용자 줄로 가는 길 0.
- 되돌리기 = 커밋 되돌림(새 표는 남겨도 옛 코드가 안 읽는다 · 사용자 값은 표에 남아 다시 배포하면 그대로).
- ★1216 배포 결과 = Q-A1 · Q-A2(관리자 = mobile · sgbaek · mobile 계정 정산 사업자 없음 = 3번 · 9번 문장은 회사 갈래 그대로) → C190-DDL-1(user_brand_profiles 7칸 information_schema 확인) → 45a1c63f 19:57 · 원장 C190-S0 · C190-DDL-1 · C190-H1 결과 · 직원 시트 = 1216 채팅 전달(화면 소스 대조) · 닫힘 = 직원 실행 결과

## 10. 추가 과제 (기록 · 이번 축 아님)

- B1. 브랜드보이스(`ai_company_memory`)를 계정마다 — 지금 회사 공통(기본정보 탭 맨 위에 그렇게 적는다).
- B2. `companies.brand_tone` · `brand_slogan` · `brand_description`(AI 문맥) 계정마다.
- B3. 마케팅 캘린더 = 회사당 1행(`company_marketing_calendars` PK = company_id) — 계정이 만들면 회사 캘린더를 덮는다(사용자 격리 없음).
- B4. 계정 사업자(`billing_contacts` 계정 단계)에 통신판매업 신고번호 칸 · 고객사 관리자가 계정 사업자를 넣는 화면(지금 = 슈퍼관리자 회사 상세 정산 탭만).
- B5. 회사 단계 정산 사업자(`billing_contacts` user_id 없음)와 회사 칸이 다른 회사 = 세금계산서와 DM 꼬리 사업자가 다르다(이번에 바꾸지 않는 까닭 = 배포만으로 그 회사의 꼬리가 바뀌지 않게) · 두 진실 정리.
- B6. 브랜드킷(로고 · 색 · 서체 · 말투)을 계정마다.
- B7. 회사 설정 「업종」 선택(`Settings.tsx:253`)이 업종 코드(화장품 · 식품 …)를 업태 칸(`business_type`)에 쓴다 — 기본정보 탭 「업종」(`industry_code`)과 다른 칸 · 같은 이름.
