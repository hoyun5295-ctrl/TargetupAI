# C191 · 대행발송 같은 날 겹치는 접수 승인 확인 설계서 (2026-12-16)

> 뿌리 = R132(아래 §4) · 흐름 표 = §2(12-16 채팅 제시 · Harold 「여기서 하고 아예 같이 배포를해」로 착수) · C188 · C189 · C190 과 한 판 배포.
> 개정 = Codex 설계 1R 6건 수용(§11).

## 0. 접수 대조

**접수(Harold 1216 · 화면 캡처 + 대화)**
- 금강제화 순천점 대행 두 건이 같은 시각(13:00)에 모두 나갔다. 직원은 파일 이름이 달라 그냥 두었다.
- 「이거 어떻게 처리해서 담당자 확인을 시킬 수 있나?」
- 「두 건은 사실 뒤에 수정이라고 된거 그것만 나가야하는거였지」 · 「담당자가 실수로 취소를 안한거야」
- 판정 = 결함(직원 실측 차이 아님): 같은 받는 사람에게 같은 날 나갈 두 결정을 시스템이 한 번도 나란히 보이지 않는다.

**축 대조표(이 축이 없으면 접수가 닫히는가)**

| 축 | 내용 | 없으면 |
|---|---|---|
| A1 승인 관문 | 승인(발송 결정) 두 자리가 같은 날 · 같은 범위(§5-1) · 받는 사람이 크게 겹치는 다른 접수를 보이고, 고르기 전에는 승인하지 않는다 | 닫히지 않음(이번 사고 그대로) |
| A2 앞 접수 정리 | 로그인 = 「앞 접수 N건 취소하고 승인하기」 한 단추(먼저 접수한 건만 · 취소 CT 재사용) / 링크 = 다른 접수는 취소하지 않고 할 길을 문장으로 · 이 건 취소 단추 | 닫히지 않음(앞 건을 따로 찾아 취소하는 일 = 이번에 잊은 그 일 · 관문이 그 일을 잊지 못하게 막고 로그인은 한 단추로 끝낸다) |
| A3 승인 요청 문자 한 줄 | 승인을 묻는 문자 4곳에 겹침 사실 한 줄 | 담당자가 문자만 보고 판단할 재료가 없음(「담당자 확인」 접수의 첫 접점) |
| A4 직원 대행 내역 표시 | 운영 화면 줄에 「같은 날 겹침 N건」 | 직원이 파일 이름으로 판단(접수 원문 그대로) |
| A5 승인 이력 | 고른 것(둘 다 · 앞 접수 취소)을 승인 사건에 남김 | 「누가 둘 다 보내기로 했나」를 못 가림 |

빠진 축 0. 접수(받을 때) 막기는 넣지 않는다: 고친 본을 다시 접수하는 것은 정상이고, 막으면 이번에 나가야 했던 「(수정)」본이 못 들어온다.

## 1. 미가입 · 직접발송 동작 변화 0 증명

| 경로 | 바뀌는가 | 근거 |
|---|---|---|
| 직접발송 · 예약 · AI 캠페인 · 자동 마케팅 · 여정 | 0 | 바뀌는 파일 = 대행발송 전용(§5-3 목록) · 공용 CT 수정 0 |
| 대행발송 · 겹치는 접수 없음 | 0 | 관문 = 찾은 것 0 → 그대로 통과(확인값 요구 0) · 문자 줄 = '' · 운영 표시 없음 · 화면 상자 없음 |
| 대행발송 · 겹치는 접수 있음 | 승인 때 한 번 고름 | 이 설계의 처방 |

## 2. 흐름 표 (소스에서 뽑음 · 빈칸 0)

| # | 이음매 | 소스 | 지금 겹침 판정 | 처방 |
|---|---|---|---|---|
| 1 | 접수(화면 · 원스텝 · 메일) | `utils/agency-send-intake.ts:367 createRequestCore` | 없음(메일만 완전히 같은 요청서 반려 `agency-send-mail-worker.ts:661`) | 그대로(§0) |
| 2 | 1차 통과 승인 요청 문자 | `agency-send-worker.ts:1316-1322` | 없음 | A3 |
| 3 | 고친 문안 재승인 요청 문자 | `agency-send-worker.ts:1480-1486` | 없음 | A3 |
| 4 | 글 그대로 재승인 요청 문자 | `agency-send-worker.ts:1836-1842` | 없음 | A3 |
| 5 | 시각 변경 뒤 승인 요청 문자 | `agency-send-worker.ts:2848-2854 sendAgencyApprovalRequest` | 없음 | A3 |
| 6 | 링크 화면 읽기 | `routes/agency-approve.ts:113 /info · loadLinkExtras` | 없음 | A1 상자 |
| 7 | 링크 승인 | `agency-approve.ts:133 /approve → approveAgencyRequestTx` | 없음 | A1 · A5 |
| 8 | 링크 처음 문안 그대로 승인 | `agency-approve.ts:194 /spam-override → overrideSpamBlockTx` | 없음 | A1 · A5 |
| 9 | 로그인 상세 읽기 | `routes/agency-send.ts:612 GET /:id` | 없음 | A1 상자 |
| 10 | 로그인 승인 | `agency-send.ts:732 → approveAgencyRequestTx` | 없음 | A1 · A2 · A5 |
| 11 | 로그인 처음 문안 그대로 승인 | `agency-send.ts:812 → overrideSpamBlockTx` | 없음 | A1 · A2 · A5 |
| 12 | 취소 효과 | `utils/agency-send-cancel.ts:27 cancelAgencyRequestTx`(revision 대조 · cancelling → cancelled · 미확정 = pending) | 해당 없음 | 재사용(A2 · 로그인만) |
| 13 | 취소 미확정 마무리 | 워커 F `agency-send-worker.ts:2393-2463`(cancelled 확정 또는 이미 나감 = queued 로 되돌림) | 해당 없음 | 그대로 · 관문이 cancelling 을 기다림(§5-1) |
| 14 | 만료 건 다시 진행 | `agency-send-change.ts:240 findBlockingTwinRequest`(완전히 같은 건) | 완전히 같은 건만 | 그대로 · 되살린 뒤 승인은 7 · 10 을 지남 |
| 15 | 승인 뒤 적재 | `agency-send-worker.ts:1350`(approved → 적재) | 없음 | 그대로(승인이 관문) |
| 16 | 직원 대행 내역 | `routes/admin.ts:6823 GET /agency-send` · `AgencySendLedgerPanel.tsx:318` | 없음 | A4 |
| 17 | 승인 이력 | `agency_send_events` 'approved'(승인 CT 두 곳) | 고른 것 없음 | A5 |

승인(status → 'approved')을 쓰는 자리는 `agency-send-approve.ts:186` · `agency-send-change.ts:440` 둘뿐(backend 전수 grep · 그 밖 'approved' = 다른 표 · 읽기).

**값 범위 축**
- 겹침 비율 = 겹친 번호 수 ÷ 두 명단 중 작은 쪽 인원(0 ~ 1) · 기준 0.5 이상(§3 분포).
- 상태 12종 → 셈 = received · testing · awaiting_approval · test_failed · approved · final_testing · reapproval · queued · cancelling · sent / 셈에서 뺌 = expired · cancelled.
- cancelling = 「취소 처리 중」(큐 정리가 안 끝남 · 워커 F 가 cancelled 로 확정하거나 이미 나갔으면 되돌린다) → 셈에 넣고, 하나라도 있으면 승인을 기다리게 한다(§5-1 판정 3).
- 「이미 나감」 = sent · 보낼 시각이 지난 queued(`isDeliveredByTime` · 메일 중복 판정과 같은 축).
- 날짜 = 보낼 시각의 서울 날짜(`AT TIME ZONE 'Asia/Seoul'`) · 접수 시각 무관.
- 범위(누구의 접수를 세는가) = 로그인 관리자(회사 전체를 보는 계정) = 회사 전체 / 그 밖 전부(로그인 일반 사용자 · 링크 · 승인 요청 문자) = 이 접수와 같은 계정(created_by)이 낸 접수만 / 운영(슈퍼관리자) = 회사 전체.
- 순서 = 접수 시각(created_at) · 같으면 id → 「먼저 접수」 · 「나중에 접수」가 늘 갈린다.
- 취소 대상 = 먼저 접수 · 아직 안 나감 · 취소 중 아님 · 로그인만 · `agencyActions('user', o).cancel`(검사 중 · 15분 전 잠금 = 불가).
- 겹치는 접수 여러 건 = 전부 나열 · 전부 확인(건마다 그 건 revision 까지).

**그리는 화면 축** = 링크 화면 상자 · 확인 창 / 로그인 상세 상자 · 확인 창 / 승인 요청 문자 4곳 / 직원 대행 내역 줄 / 승인 이력(사건 payload).

## 3. 실측 (12-16 Harold 출력)

- 금강제화 12-16: 87bf5a30(11:03 접수 · 3,091명 · 문안 cfd04121) · bf2d241e(11:17 접수 · 3,091명 · 문안 3d572177) · 둘 다 13:00 sent · 서로 겹친 번호 3,091 = 100%.
- 지난 90일 · 같은 회사 · 같은 날 접수 쌍: 0% 616쌍 · 1~9% 462 · 10~49% 97 · 50~89% 16 · 90~100% 955 → 50% 아래와 90% 위로 갈린다 · 기준 50%.
- 송지오옴므 12-17: 836d50d1(그림 2장 · 승인 대기 · 18:04 접수) · 41733dcb(그림 3장 · 승인됨 · 18:06 접수) · 문안 · 제목 · 회신번호 · 받는 사람 지문 같음 · 그림 바이트 지문 다름 → 메일 중복 장치는 설계대로(그림이 다르면 다른 요청서) · Harold 「저건 승인을 안해놨어」. C191 뒤에는 836d50d1 승인 때 관문이 41733dcb(나중에 접수 · 승인됨)를 보인다.

## 4. 결함 장부

| # | 결함 | 뿌리 | 소유 |
|---|---|---|---|
| D1 | 승인 두 CT 가 같은 날 같은 분들께 나갈 다른 접수를 보지 않는다 → 앞 건 취소를 잊으면 두 번 나간다 | R132 | `utils/agency-send-overlap.ts:decideAgencyOverlap`(새 CT · 판정 한 곳) |
| D2 | 승인 요청 문자에 겹침 사실이 없다 | R132 | 같은 CT `agencyOverlapNoticeLine` |
| D3 | 직원 대행 내역이 겹침을 보이지 않는다(파일 이름으로 판단) | R132 | 같은 CT `loadAgencyOverlapCounts` |

**R132 뿌리 한 줄** = 「발송을 결정하는 자리가 같은 받는 사람에게 같은 날 나갈 다른 결정을 보지 않는다」 · 같은 배포 전수 = 대행 승인 두 자리(§2 7 · 8 · 10 · 11) · 직접발송 · 예약은 보내는 사람 = 결정하는 사람이라 승인 단계가 없어 이번 축 아님(§10 추가 과제).

## 5. 처방 (추천안 = 아래 하나)

### 5-1. 새 CT `utils/agency-send-overlap.ts` (겹침 판정 소유 · 한 파일)

```ts
export const AGENCY_OVERLAP_MIN_RATIO = 0.5;

/** (순수) 겹침인가 = 겹친 수 ÷ 작은 쪽 인원 ≥ 0.5 */
export function isAgencyOverlap(overlap: number, a: number, b: number): boolean;

/** 쌍 읽기(SQL 한 벌) · scope = null(회사 전체) 또는 계정 id(그 계정이 낸 접수만) */
async function loadAgencyOverlapPairs(ids: string[], scope: string | null): Promise<Map<string, Array<{ otherId: string; overlap: number }>>>;

export type AgencyOverlapActor =
  | { via: 'screen'; userId: string; ownerUserId: string | null; userType?: string }   // ownerUserId = null = 회사 전체를 보는 계정
  | { via: 'link'; phone: string }   // 이름은 이 번호가 그 접수의 담당자일 때만
  | { via: 'system' };   // 승인 요청 문자(이름 0)

export interface AgencyOverlapItem {
  id: string; revision: number; label: string; status: string;
  gone: boolean; earlier: boolean; createdAt: string; requestedAt: string;
  recipientCount: number; overlap: number;
  target: boolean;                                   // 「앞 접수 취소」가 취소할 건
  cancel: { ok: boolean; reason: string | null };    // 이 주체가 이 건을 취소할 수 있는가
}
export interface AgencyOverlapView {
  items: AgencyOverlapItem[];
  targets: string[];      // 먼저 접수 · 안 나감 · 취소 중 아님
  cancelable: boolean;    // 로그인 · targets ≥ 1 · 전부 cancel.ok
  waiting: boolean;       // 취소 처리 중인 건이 있음
  maxOverlap: number;
}

/** 이 접수와 겹치는 접수(범위 · 순서 · 취소 대상을 여기 한 곳이 정한다) */
export async function findAgencyOverlaps(row: any, actor: AgencyOverlapActor, now?: Date): Promise<AgencyOverlapView>;

/** (순수) 관문 판정 */
export function decideAgencyOverlap(view: AgencyOverlapView, ack: unknown):
  | { ok: true; choice: 'none' | 'both' | 'cancel_others'; toCancel: Array<{ id: string; revision: number }> }
  | { ok: false; status: 409; code: 'OVERLAP_ACK_REQUIRED' | 'OVERLAP_CANCEL_PENDING' | 'OVERLAP_CANCEL_UNAVAILABLE'; error: string };

/** 관문 = 찾기 + 판정(승인 CT 두 곳이 부른다) */
export async function agencyOverlapGate(row: any, actor: AgencyOverlapActor, ack: unknown, now?: Date): Promise<...>;

/** 「앞 접수 취소」 정리 = 이 건 잠금을 쥔 client 로 · cancelAgencyRequestTx 를 건마다 본 revision 으로(새 취소 로직 0 · 로그인만)
 *  → 관문 2 → 실패면 이 건 revision +1(되돌리지 않음 · §5-2) */
export async function settleAgencyOverlapCancel(client: PoolClient, row: any, actor: Extract<AgencyOverlapActor, { via: 'screen' }>, ack: unknown, toCancel: Array<{ id: string; revision: number }>):
  Promise<{ ok: true; cancelled: string[] } | { ok: false; status: 409; code: 'OVERLAP_CANCEL_FAILED' | 'OVERLAP_CANCEL_PENDING' | 'OVERLAP_ACK_REQUIRED'; error: string }>;

/** 다른 행에 손댄 뒤 이 건을 바뀐 채로 남기기(ROLLBACK TO SAVEPOINT agency_overlap_settle → revision +1 · 커밋은 부른 쪽) */
export async function agencyOverlapHoldTx(client: PoolClient, requestId: string): Promise<void>;

/** 승인 요청 문자 한 줄(실패 = '' · 승인 요청을 막지 않는다) */
export async function agencyOverlapNoticeLine(row: any): Promise<string>;

/** 운영 대행 내역 = 안 나간 살아 있는 줄마다 겹친 건수(회사 전체 · 실패 = 빈 표) */
export async function loadAgencyOverlapCounts(rows: any[], now?: Date): Promise<Map<string, number>>;
```

**쌍 SQL(한 벌)**
```sql
WITH a AS (SELECT id, company_id, recipient_count AS an, (requested_at AT TIME ZONE 'Asia/Seoul')::date AS d
             FROM agency_send_requests WHERE id = ANY($1::uuid[])),
     p AS (SELECT a.id AS a_id, o.id AS o_id, a.an, o.recipient_count AS bn
             FROM a JOIN agency_send_requests o
               ON o.company_id = a.company_id AND o.id <> a.id
              AND (o.requested_at AT TIME ZONE 'Asia/Seoul')::date = a.d
              AND o.status NOT IN ('expired','cancelled')
              AND ($2::uuid IS NULL OR o.created_by = $2::uuid))
SELECT p.a_id, p.o_id, p.an, p.bn,
       (SELECT count(*)::int FROM agency_send_recipients x
          JOIN agency_send_recipients y ON y.request_id = p.o_id AND y.phone = x.phone
         WHERE x.request_id = p.a_id) AS overlap
  FROM p
```
- 번호는 접수 때 건마다 한 번만 들어간다(`agency-send-intake.ts:1083` 등) → 겹친 행 수 = 겹친 번호 수.
- 칸 = 모두 기존 칸(`agency_send_requests.id · company_id · recipient_count · requested_at · status · created_by · created_at · revision` · `agency_send_recipients.request_id · phone`) · DDL 0 · 12-16 Harold 가 같은 칸으로 분포 SQL 을 돌림(§3).
- 비율 판정은 JS `isAgencyOverlap`(한 곳) · 겹친 건의 행은 `SELECT * … WHERE id = ANY($1) AND company_id = $2` 로 한 번 더 읽는다(상태 · revision · 접수 시각 · 취소 판정 재료).
- 범위: 로그인 관리자(ownerUserId = null) = scope null · 그 밖 = scope = 이 접수의 created_by(null 이면 겹침 0). 범위 밖 접수는 응답 · 문자 · 판정 어디에도 나오지 않는다(다른 계정의 명단 · 존재가 드러나지 않음 · 일반 사용자 격리 그대로). 접수 세 입구 모두 created_by = 접수한 계정(화면 · 원스텝 = 로그인 계정 · 메일 = 보낸 주소로 찾은 계정 `agency-send-mail-worker.ts:1403 createRequestCore(p.acct …)`).
- 이름(label): 로그인 = 그 접수의 표시 이름 · 링크 = 이 링크 번호가 그 접수의 담당자 번호(`agencyManagerPhones`)에 있을 때만, 없으면 「같은 계정의 다른 접수」 · 문자 = 이름 0.

**취소 판정(주체별)**

| 주체 | 취소 가능 |
|---|---|
| 로그인(관리자 · 일반 사용자) | 먼저 접수 · 안 나감 · 취소 중 아님 · `agencyActions('user', o).cancel.ok` |
| 링크 | 없음 · 사유 = 「앞 접수는 그 접수 안내 문자의 주소나 한줄로 대행발송 화면에서 취소해 주세요」(링크 권한 = 그 접수 · 그 문안 버전 · 다른 접수로 넓히지 않는다) |
| 문자 · 운영 | 없음 |

나중에 접수한 건 = 어느 주체도 여기서 취소하지 않는다(사유 = 「나중에 접수한 건이에요. 이 건만 보내려면 나중 건을, 나중 건만 보내려면 이 건을 취소해 주세요」) → 서로가 서로를 취소하는 길 0 · 맨 나중 접수는 늘 남는다.

**판정 `decideAgencyOverlap`** · 확인값 = `{ choice: 'both' | 'cancel_others', items: Array<{ id, revision }> }`
1. 겹침 0 → 통과(choice 'none' · 확인값 요구 0 = 오늘 동작).
2. 취소 처리 중(waiting) → 409 `OVERLAP_CANCEL_PENDING`(「앞 접수 취소를 처리하고 있어요. 끝난 뒤 다시 승인해 주세요.」) · 상태 변경 0 · 확인값 · 고른 것과 무관(취소 CT 는 잡는 순간 revision 을 올리므로 revision 대조보다 먼저 본다).
3. 확인값이 없거나 · 겹침마다 같은 id · 같은 revision 이 확인값에 없으면 → 409 `OVERLAP_ACK_REQUIRED`(「같은 날 같은 분들께 나갈 다른 접수가 있어요. 내용을 확인한 뒤 다시 승인해 주세요.」 · 창을 연 뒤 상대가 바뀐 경우 포함) · 상태 변경 0.
4. 'both' → 통과(취소 0).
5. 'cancel_others' + `cancelable` 거짓 → 409 `OVERLAP_CANCEL_UNAVAILABLE`(첫 사유) · 상태 변경 0. 참 → 통과 · toCancel = targets(확인값의 revision).

**동시 승인**: 셈에 승인 대기 · 승인됨 · 취소 중을 넣었으므로 한 쌍의 두 건은 각자 승인 때 서로를 본다. 취소는 먼저 접수한 건만 → 두 승인이 동시에 「앞 접수 취소」를 골라도 맨 나중 건은 누구도 취소하지 않는다. 같은 건을 두 승인이 동시에 취소하려 하면 둘째는 revision 이 어긋나 409 → 승인 0(다시 열면 남은 것만 보인다).

### 5-2. 승인 CT 두 곳에 넣는 자리 (순서 = 안전)

**`approveAgencyRequestTx`(`agency-send-approve.ts`)**
- 새 입력: `ownerUserId?: string | null`(로그인 경로 · 라우트가 `ownerParam(auth)`) · `userType?: string` · `overlapAck?: unknown`.
- ① 사전 읽기 → ② 링크 확인 → ③ 승인 판정 → 빈 자리 확인 → **관문 1(새 · 409)** → ④ 발신 인증(403) → BEGIN · 이 건 잠금(FOR UPDATE · :156) · 링크 · 승인 판정 · 빈 자리 재판정(기존 :163-182) → **앞 접수 정리 `settleAgencyOverlapCancel`(새 · 'cancel_others' 일 때만 · 이 건 잠금을 쥔 채 · 취소 + 관문 2 한 함수)** → UPDATE → 'approved' 사건 payload 에 `overlap: { choice, items, cancelled }`(겹침 있을 때만) → COMMIT.
- 앞 접수 취소가 이 건 잠금 아래 = 그 사이 이 건을 취소 · 변경 · 승인하는 다른 요청(링크 취소 · 로그인 취소 · 시각 변경 · 다른 담당자 승인)은 이 건 잠금(취소 CT :52-57 의 FOR UPDATE 등)에서 기다렸다가 바뀐 revision 으로 409 → 「이 건은 취소되고 앞 접수도 취소됨」 0. 이 건 재판정이 실패하면 취소 전에 ROLLBACK = 아무것도 취소하지 않는다.
- 잠금 순서 = 승인은 자기 행을 쥐고 **먼저 접수한 행만** 기다린다(취소 대상 = 먼저 접수) · 먼저 접수 → 나중 접수로 기다리는 길 0 → 순환 대기 0. 취소 CT 는 풀의 다른 연결로 돈다(자기 커밋 · campaign-lifecycle 은 agency_send_requests 를 쓰지 않음 · grep 0). ponytail: 풀 연결 = 승인 하나당 둘(잠금 + 취소) · 겹침 취소 승인이 풀 크기만큼 동시에 몰리면 막힌다 · 그때 취소 CT 에 client 를 넘긴다.
- 관문 1 이 발신 인증 앞 = 고르지 않은 승인에 인증번호 문자 0. 취소가 발신 인증 뒤 = 인증 창에서 그만두면 아무것도 취소되지 않는다.
- **앞 접수 정리 `settleAgencyOverlapCancel(client, row, actor, ack, toCancel)`** = 아래 셋을 한 함수가 소유한다(승인 CT 두 곳은 부르기만).
  1. 건마다 `cancelAgencyRequestTx`(확인값의 revision · 하나라도 실패하면 거기서 멈춤 · 실패 = revision 어긋남 · 15분 잠금 · 이미 나감 등 → `OVERLAP_CANCEL_FAILED` · 「앞 접수({이름} · {접수 시각})를 취소하지 못해 승인하지 않았어요. {사유}」).
  2. 다 취소했으면 관문 2 = 같은 확인값을 'both' 로 다시 판정(취소가 확정된 건은 셈에서 빠짐 · 큐 정리가 안 끝난 건 = 취소 CT pending = cancelling → 판정 2 로 409 `OVERLAP_CANCEL_PENDING`).
  0. 시작에 `SAVEPOINT agency_overlap_settle`(잡고 있는 client).
  3. **취소 CT 를 한 번이라도 부른 뒤의 실패는 이 건을 바뀐 채로 커밋한다** = `agencyOverlapHoldTx(client, requestId)` 하나(`ROLLBACK TO SAVEPOINT agency_overlap_settle` → 이 건 `revision = revision + 1, updated_at = NOW()` · 상태 · 문안 · 승인 마감 그대로)를 하고 실패를 돌려준다 → 승인 CT 는 COMMIT 뒤 409.
  4. **정리가 성공한 뒤 승인 CT 의 나머지가 실패해도 같다**(승인 CT 의 UPDATE 0행 = override 의 `stale`(:451 · 15분 잠금 · 시도 잠금 조건이 UPDATE 에서 걸림) · 사건 INSERT 예외 등): 승인 CT 는 정리를 불렀으면 ROLLBACK 대신 `agencyOverlapHoldTx` → COMMIT 뒤 원래 실패(409 · 예외는 다시 던짐). 이미 오류로 멈춘 트랜잭션도 ROLLBACK TO SAVEPOINT 로 살아난다(PG). 연결 자체가 끊기면 아무것도 커밋하지 못한다(되돌릴 수 없는 유일한 갈래 · DB 장애). 이 건 잠금에서 기다리던 다른 요청(자기 취소 · 시각 변경 · 다른 담당자 승인)은 바뀐 revision 으로 409(링크 취소 = revision 필수 `agency-approve.ts:281` · 화면 취소 = 두 화면 모두 revision 을 싣는다 `AgencySendDetail.tsx:240` · `AgencySendPage.tsx:196`).
- 왜 3 인가 = 앞 접수 취소는 다른 연결에서 커밋되므로(되돌릴 수 없음) 그 뒤 이 건을 ROLLBACK 하면 이 건의 revision 이 그대로 남아, 기다리던 요청이 「앞 접수 취소」를 모른 채 그 revision 으로 성공한다(1R #2 · 2R #7 · 3R #9 가 모두 이 꼴). 규칙 하나 = 「다른 행에 손댄 뒤에는 이 건도 반드시 바뀐 채로 커밋」 · 소유 = `agencyOverlapHoldTx` 하나(정리 함수 안 실패 · 승인 CT 의 정리 뒤 실패 두 갈래가 같은 함수를 부른다).
- 결과 = 어느 실패든 이 건 승인 0 · 이 건 승인 대기 유지 · 같은 분께 두 번 나가는 쪽 0 · 두 건 다 사라지는 쪽 0(이 건을 지우려던 요청은 409 로 다시 보게 된다) · 다시 열면 남은 것만 보이고 그 상태로 다시 고른다.

**`overrideSpamBlockTx`(`agency-send-change.ts`)**
- 새 입력: `overlapAck?` · `userType?` · 주체는 기존 `AgencyOverrideActor`(screen = userId · ownerUserId / link).
- 빈 자리 확인(:403) 뒤 · 발신 인증(:405) 앞 = 관문 1 · 잠금(:419) · 재판정(:420-433 · alreadyDispatched 까지) 뒤 · UPDATE 앞 = `settleAgencyOverlapCancel`(승인 CT 와 같은 순서 · 같은 이유 · 실패 = COMMIT 뒤 409) · 정리 뒤 `stale`(:451) · 예외 = `agencyOverlapHoldTx` → COMMIT(:464 · :466 의 ROLLBACK 갈래가 정리를 불렀으면 이쪽) · 'approved' 사건 payload 에 overlap.

**취소 인자(로그인만)** = 건마다 `cancelAgencyRequestTx({ requestId, companyId: row.company_id, reason: 「같은 분들께 나갈 다른 접수를 승인하며 취소」, ownerUserId: actor.ownerUserId, cancelledBy: actor.userId, cancelledByType: actor.userType, revision: 확인값의 revision })` · 뒤처리 = 로그인 취소와 같음(취소 CT 가 'cancelled' 사건을 남긴다 · 통보 0).

### 5-3. 입구 · 화면 전수

| 자리 | 바꿈 |
|---|---|
| `routes/agency-approve.ts` `loadLinkExtras(row, phone)` | `overlaps: findAgencyOverlaps(row, { via:'link', phone })`(부르는 곳 전부에 링크 번호 · 실패 = null · 상자 안 그림 · 관문은 승인 CT 가 다시 본다) |
| `agency-approve.ts` /approve · /spam-override | `overlapAck: req.body?.overlapAck` |
| `routes/agency-send.ts` GET /:id | 응답에 `overlaps: findAgencyOverlaps(row, { via:'screen', userId, ownerUserId: ownerParam(auth) })`(실패 = null) |
| `agency-send.ts` POST /:id/approve | `ownerUserId: ownerParam(auth)` · `userType: req.user?.userType` · `overlapAck: req.body?.overlapAck` |
| `agency-send.ts` POST /:id/spam-override | `userType` · `overlapAck: req.body?.overlapAck` |
| `utils/agency-send-notify.ts` | `AgencyNotifyContext.overlapLine` · `buildPassedNotify` 두 갈래 · `buildReapprovalNotify` = `balanceLine` 바로 뒤 |
| `utils/agency-send-worker.ts` 4곳 | `const overlapLine = await agencyOverlapNoticeLine(row)` → 문자 두 벌(링크 · 로그인)에 같은 값 |
| `routes/admin.ts` GET /agency-send | `loadAgencyOverlapCounts(rows)` → 줄마다 `overlap_count`(실패 = 0 · 경고 로그) |
| `frontend pages/AgencyApprovePage.tsx` | 상자 · 확인 창(§5-4) · `approve(choice)` · `approveSubmitted(choice)` 가 `overlapAck` |
| `frontend components/agency/AgencySendDetail.tsx` | 상자 · 확인 창 · `doApprove(blankAck, overlapAck)` · `doSpamOverride(blankAck, overlapAck)` · 발신 인증 다시 보내기도 같은 값 |
| `frontend components/agency/agency-send-api.ts` | `approveAgencyRequest(id, revision, blankAck, overlapAck?)` · `overrideAgencySpamBlock(…, overlapAck?)` · 상세 타입 `overlaps` · 줄 문장 함수(두 화면 공용) |
| `frontend components/admin/AgencySendLedgerPanel.tsx` | 상태 알약 옆 「같은 날 겹침 N건」 알약 |

409 를 받은 화면 = 오늘처럼 다시 읽는다(링크 = `load(error)` · 상세 = 알림 + `refresh()`) → 새 겹침 목록(새 revision)으로 상자 · 확인 창이 다시 그려진다(새 처리 0). 확인값은 그 창이 그린 목록(id · revision)이고, 발신 인증 뒤 다시 보내는 요청도 같은 값을 들고 간다.

### 5-4. 화면 · 문자 문장 (줄표 0 · 모델명 0 · native dialog 0)

**상자(링크 · 상세 · 겹침 있을 때만)**
- 제목: 「같은 날 같은 분들께 나갈 다른 접수가 있어요」
- 줄마다: 「{먼저 접수 · 나중에 접수} {접수 HH:MM} · {이름} · {보낼 HH:MM} · {상태} · {인원}명 중 {겹친 수}명 겹침」 · 이미 나감 = 「이미 나갔어요」 · 취소 중 = 「취소 처리 중」
- 아래: 「둘 다 승인하면 겹친 분들은 같은 날 문자를 두 번 받아요.」 · waiting = 「앞 접수 취소를 처리하고 있어요. 끝난 뒤 승인할 수 있어요.」

**확인 창(승인 · 처음 문안 그대로 승인 둘 다)**
- 제목: 「같은 분들께 두 번 나갈 수 있어요」 · 상자와 같은 목록 · 빈 자리 경고는 그대로 함께.
- cancelable 참(로그인): 주 단추 「앞 접수 {N}건 취소하고 승인하기」(choice 'cancel_others' · 취소될 건 = 목록에서 「취소됨 예정」 표시) · 둘째 단추 「둘 다 보내기」('both') · 닫기.
- cancelable 거짓: 주 단추 「둘 다 보내기」(호박색) · 둘째 단추 「이 건 취소」(기존 취소 확인 창으로) · 사유 한 줄(링크 = 「앞 접수는 그 접수 안내 문자의 주소나 한줄로 대행발송 화면에서 취소해 주세요」 / 이 건이 먼저 접수 = 「나중에 접수한 건만 보내려면 이 건을 취소해 주세요」 / 그 밖 = 첫 cancel.reason) · 닫기.
- 링크 = `LinkConfirmSheet` 의 children 에 목록 · 둘째 단추 / 상세 = `ConfirmModal` 의 altLabel · onAlt(빈 자리와 겹칠 때 둘째 자리는 겹침 쪽 · 「고치기」 는 상세의 고치기 단추로).

**승인 요청 문자 한 줄(같은 계정 범위)**
- 1건: 「같은 날 {HH:MM}에 보낼 다른 접수와 받는 분 {N}명이 겹칩니다. 승인할 때 둘 다 보낼지 고르게 됩니다.」
- 여러 건: 「같은 날 보낼 다른 접수 {k}건과 받는 분이 겹칩니다(가장 많이 겹친 건 {N}명). 승인할 때 둘 다 보낼지 고르게 됩니다.」
- 이름은 싣지 않는다(문자 칸 · 길이).

**직원 대행 내역**: 알약 「같은 날 겹침 {k}건」(호박색 · 안 나간 살아 있는 줄만 · 회사 전체).

## 6. 같은 뿌리 전수 (같은 배포 grep)

- 승인 쓰기 = `agency-send-approve.ts:186` · `agency-send-change.ts:440` 두 곳 → 둘 다 관문(계약 시험 T1 이 기계로 뽑아 대조).
- 승인을 묻는 문자 = `buildPassedNotify` · `buildReapprovalNotify` 를 부르는 워커 4곳 → 전부 overlapLine(T6).
- 확인값 운반 = 링크 두 라우트 · 로그인 두 라우트 · 화면 두 파일(T7).
- 메일 접수의 완전히 같은 요청서 반려 · 만료 다시 진행의 같은 건 막기 = 이번 판정과 다른 판정(완전히 같은 건 = 같은 결정) · 그대로.
- 직접발송 · 예약의 같은 날 같은 명단 = 승인 단계 없음 → §10.

## 7. 계약 시험 (대상은 소스에서 기계로 뽑는다)

| 이름 | 종류 | 무엇 | 변이(빨간불 확인) |
|---|---|---|---|
| T1 `agency-overlap-gate-1216.test.ts` 쓰기 자리 | 소스 계약 | backend 전체에서 `agency_send_requests` 에 `status = 'approved'` 를 쓰는 함수를 뽑아 = {approveAgencyRequestTx, overrideSpamBlockTx} · 각 함수에서 관문 1(`agencyOverlapGate(`) < `agencySenderAuthGate(` < `BEGIN` < 이 건 `FOR UPDATE` < `settleAgencyOverlapCancel(` < `status = 'approved'` UPDATE · 그 실패 갈래 · 정리 뒤의 실패 갈래(UPDATE 0행 · catch · finally) = `agencyOverlapHoldTx(` 뒤 COMMIT | 관문 호출 줄 삭제 · 정리 줄을 BEGIN 앞으로 옮김 · 정리 뒤 실패 갈래에서 hold 삭제 → 빨강 |
| T2 같은 파일 비율 | 단위 | `isAgencyOverlap` 경계(0.5 정확히 = 참 · 바로 아래 = 거짓 · 작은 쪽 기준 · 0 인원 = 거짓) | `>=` → `>` 빨강 |
| T3 같은 파일 판정 | 단위 | `decideAgencyOverlap` 5갈래 · id 같고 revision 다름 = 409 ACK · waiting = 확인값 revision 이 어긋나도 409 PENDING(판정 2 가 3 보다 먼저) · targets 0 인 cancel_others = UNAVAILABLE | 판정 3 revision 조건 삭제 · 판정 2 · 3 순서 바꿈 → 빨강 |
| T4 `agency-overlap-1216.pg.test.ts` 쌍 · 보기 | 실 PG | 같은 회사 · 같은 서울 날짜만(23:30 · 다음날 00:30 경계) · 다른 회사 0 · expired · cancelled 0 · cancelling = waiting · sent = 이미 나감 · 비율 작은 쪽 · scope(다른 계정 접수 = 일반 사용자 · 링크 · 문자 0 / 관리자 = 보임) · 먼저 · 나중 · targets = 먼저 접수만 | 상태 거르기 · scope 조건 삭제 → 빨강 |
| T5 같은 파일 승인 효과 | 실 PG | 확인값 없음 = 409 · 상태 변경 0 / 'both' = 승인 + 사건 overlap / 나중 건 승인 'cancel_others' = 먼저 건 cancelled(다시 읽어 확인) + 이 건 approved / 먼저 건 승인 'cancel_others' = UNAVAILABLE · 둘 다 그대로 / 확인 뒤 상대 revision 바뀜 = 409 · 둘 다 그대로 / 상대가 처음부터 cancelling = 관문 1 409 PENDING / 관문 1 통과 뒤 취소 CT 가 pending(먼저 건 = 캠페인 없이 dispatch_key 만 있음 · 취소 CT :176) = 관문 2 409 PENDING · 이 건 승인 대기 · revision +1 / 먼저 건 취소 CT 가 실패(15분 잠금) = 409 OVERLAP_CANCEL_FAILED · 이 건 승인 대기 · revision +1 / 링크 'cancel_others' = UNAVAILABLE / 동시: 시험 연결이 먼저 건 행을 FOR UPDATE 로 쥔 채 나중 건 'cancel_others' 승인을 띄움(먼저 건 취소에서 멈춤) → 그동안 나중 건 자기 취소(cancelAgencyRequestTx)를 띄움 → 시험 연결을 풂 → 나중 건 approved · 먼저 건 cancelled · 자기 취소 = 409(둘 다 cancelled 0) / 동시 + pending: 먼저 건 = dispatch_key 만 · 같은 방법으로 나중 건 자기 취소를 겹침 → 승인 409 PENDING · 자기 취소 409 · 나중 건 승인 대기 / 정리 뒤 실패: 시험 DB 에 나중 건의 'approved' 사건 INSERT 를 거절하는 트리거 → 승인 CT 예외 · 먼저 건 cancelled · 나중 건 승인 대기 · revision +1(시험 연결 동시 자기 취소 = 409) | 정리 호출 삭제 · 정리를 잠금 앞으로 옮김 · 실패 갈래 revision +1 삭제 → 빨강 |
| T6 `agency-overlap-gate-1216.test.ts` 문자 | 소스 계약 | 워커에서 `buildPassedNotify(` · `buildReapprovalNotify(` 호출 전부(기계 추출)에 `overlapLine` · notify 두 함수가 그 줄을 compose 에 넣음 | 한 곳 삭제 → 빨강 |
| T7 같은 파일 운반 | 소스 계약 | 승인 CT 를 부르는 라우트 전부(기계 추출)가 `overlapAck: req.body?.overlapAck` · 화면 두 파일의 승인 · 처음 문안 그대로 승인 요청이 `overlapAck` | 한 곳 삭제 → 빨강 |

실 PG 시험 = 새 SQL(쌍 SQL · 관문 경유 승인) · 배포 전 실행 · 다른 세션 실행 확인 뒤.

## 8. 직원 지시문 (구현 전 · 엑셀 한 장 · 시트 = 「대행 겹침 확인」)

계정 = 테스트계정(아이디 mobile · 회사 「주식회사 인비토」) · 받는 번호 · 담당자 번호 = 직원 본인 휴대폰 한 개. 단추 · 창 글자 = 구현 뒤 화면 소스와 대조함(pages/AgencySendPage.tsx 「새 접수」 · AgencySendDetail.tsx withOverlap · agency-send-api.ts agencyOverlapText · AgencySendLedgerPanel.tsx).

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 테스트계정(mobile)으로 로그인해 대행발송 화면을 연다 | 대행발송 목록이 보인다 |
| 2 | 「새 접수」를 눌러 받는 사람 = 본인 휴대폰 1명 · 내일 오후 3시 · 문안 「겹침 시험 1」로 「접수하기」 | 목록에 1건이 생긴다 |
| 3 | 같은 방법으로 받는 사람 = 같은 휴대폰 · 같은 시각 · 문안 「겹침 시험 2」로 한 건 더 접수한다 | 목록에 2건 |
| 4 | 두 건의 승인 요청 문자가 올 때까지 기다린다 | 「겹침 시험 2」 승인 요청 문자에 「같은 날 15:00에 보낼 다른 접수와 받는 분 1명이 겹칩니다」 줄이 있다(「겹침 시험 1」 문자는 2번째 접수 전에 왔으면 그 줄이 없어도 맞음) |
| 5 | 「겹침 시험 1」 상세를 열어 「승인하고 예약하기」를 누른다 | 「같은 분들께 두 번 나갈 수 있어요」 창 · 목록에 「나중에 접수」 · 「겹침 시험 2」 · 「1명 중 1명 겹침」 · 단추 「둘 다 보내기」 「이 건 취소」 「닫기」 |
| 6 | 「닫기」를 누르고, 운영 화면(슈퍼관리자) 대행발송 내역을 연다 | 두 줄 모두 「같은 날 겹침 1건」 |
| 7 | 「겹침 시험 2」 상세를 연다 | 「같은 날 같은 분들께 나갈 다른 접수가 있어요」 상자 · 「먼저 접수」 「겹침 시험 1」 |
| 8 | 「승인하고 예약하기」 → 「앞 접수 1건 취소하고 승인하기」를 누른다 | 「겹침 시험 2」 = 승인됨 · 목록의 「겹침 시험 1」 = 취소됨 |
| 9 | 운영 화면 대행발송 내역을 다시 연다 | 「겹침 시험 2」 줄에 「같은 날 겹침」 알약 없음 |
| 10 | 내일 15:05 까지 기다린다 | 휴대폰에 「겹침 시험 2」 문자 1통만 온다(「겹침 시험 1」 0통) |

## 9. 배포 · 되돌리기

- DDL 0 · 새 칸 0 · 새 사건 종류 0(기존 'approved' payload 에 칸 하나).
- 백엔드 · 프론트 한 판(옛 화면은 확인값을 못 보내 겹침 건 승인이 409 → 새로 고치면 새 화면).
- 되돌리기 = 이 커밋 되돌림(저장 값 변화 0 · 취소된 건은 취소 이력 그대로).
- ★1216 배포 결과 = 45a1c63f 19:57(C188 ~ C192-H2 한 판 · 원장 C190-H1 결과 · 배포본 agencyOverlapGate · 「같은 분들께 두 번」 확인) · 직원 시트 = 1216 채팅 전달(화면 소스 대조 · 승인 요청 문자 줄 · 창 제목 · 목록 줄 · 단추 · 운영 알약 글자 그대로) · 닫힘 = 직원 실행 결과

## 10. 추가 과제 (기록)

- 직접발송 · 예약 발송에도 같은 날 같은 명단 두 번을 보이는 판정(보내는 사람 = 결정하는 사람 · 승인 단계 없음).
- 다른 계정끼리 겹침 = 회사 관리자 승인 · 운영 대행 내역에서만 보인다(일반 사용자 · 링크 = 격리 그대로) · 계정 사이도 막을지는 Harold 판단 거리.
- 링크에서 앞 접수까지 한 번에 취소(그 접수의 담당자 번호로 확인 문자를 다시 받아 여는 길 등) · 지금은 할 길을 문장으로.
- 아이디룩 11-11 1,628 · 3,723명 쌍(1,420명 겹침 · 둘 다 sent) = 같은 사고였는지 미검증.
- 메일 접수 「그림만 다른 같은 요청서」를 반려 대신 「앞 접수를 바꿀까요」로 묻기(송지오 꼴 · 지금은 C191 관문이 승인 때 잡는다).

## 12. Codex 구현 리뷰 이력

- 5R approve(지적 0) · 모델 gpt-6.3-astra · high · 하위 0(로그 대조 · 1 ~ 5R 같음).
- 4R needs-attention 2건 → 수용(①): 3R 이 범위 밖으로 남긴 「동작 응답에 겹침 목록이 없다」(AgencySendDetail.tsx:113)를 화면의 다시 읽기로 메운 것이 두 결함(다시 읽기 전 승인 = 확인 창 없음 · 저장 안 한 발송 시각 입력이 지워짐)을 만듦 · 같은 뿌리 = 겹침 목록을 상세 GET 만 실었다 → 다시 읽기를 빼고 단건 응답 함수 하나(routes/agency-send.ts toPublicWithKinds)가 상세 · 동작 응답 일곱 자리 모두에 싣는다(링크 loadLinkExtras 와 같은 꼴).
- 3R approve · [범위 밖] AgencySendDetail.tsx:113 → 결함으로 판정해 4R 에서 고침.
- 2R needs-attention 2건 → 수용(①): #1 늦게 온 다시 읽기 답이 다른 접수 화면 · 취소 확인 대상을 덮음 → refresh 가 지금 열린 접수(shownId)와 대조해 버리고 접수가 바뀌면 취소 확인 창을 닫음 · #2 긴 처음 문안 + 겹침 목록 창에서 단추가 화면 밖 → 공용 ConfirmModal 높이 상한 · 본문만 스크롤 · 머리 · 단추 줄 고정(화면 안에 들어가는 창 = 종전 모양).
- 1R needs-attention 5건 → 수용(①): #1 확인 창 콜백에서 다음 창을 열어 즉시 닫힘 · #4 취소 처리 중 화면이 낡음 · #5 「이 건 취소」가 취소 확인을 건너뜀 → askApprove 한 창 · 다시 읽기 · 취소 확인 창 따로(cancelAsk) / #2 링크 처음 문안 승인이 고르지 않고 둘 다 보냄 → overlapSheetBody 한 벌 · 「둘 다 보내기」 / #3 승인 사건에 다른 계정 접수 id → 건수만.
- 시험 = agency-overlap-gate-1216.test.ts 16건 · agency-overlap-1216.pg.test.ts 14건 · 변이 O1 ~ O20 · C1 ~ C6 · D1 ~ D3 · E1 ~ E3 전부 빨강(원본 복원 같음) · 대행 단위 44파일 703건 · ConfirmModal 을 읽는 시험 13파일 761건 · 실 PG 전체 146파일 1,368건(도장).

## 11. Codex 설계 리뷰 이력

- 5R approve(지적 0) · 모델 gpt-6.3-astra · high · 하위 0(로그 대조).
- 4R needs-attention 1건 → 수용(①): #10 정리 성공 뒤 승인 CT 의 나머지(override UPDATE 0행 = 15분 잠금 · 시도 잠금 조건 = 실제 입력에서 걸림 · 사건 INSERT 예외)가 ROLLBACK 하면 같은 꼴 = 같은 부류(넷째) · 왜 반복 = 3R 규칙을 정리 함수 안에만 세우고 「정리 뒤 승인 CT 의 모든 실패 갈래」에 걸지 않았다 → 구조 = SAVEPOINT 하나 + `agencyOverlapHoldTx` 하나를 정리 안 · 정리 뒤 모든 실패 갈래가 부름(3R 의 정리 함수 안 revision +1 줄은 이 함수로 옮김 · 덧댄 줄 0).
- 3R needs-attention 1건 → 수용(①): #9 관문 2 실패로 ROLLBACK 하면 기다리던 자기 취소가 옛 revision 으로 성공 = 1R #2 · 2R #7 과 같은 부류(셋째) · 왜 반복 = 매 라운드 경쟁 순서 하나씩만 막았고 뿌리(다른 연결에서 커밋된 취소 뒤 이 건을 되돌림)를 규칙으로 세우지 않았다 → 구조 = `settleAgencyOverlapCancel` 한 함수가 취소 · 관문 2 · 실패 시 이 건 revision +1 커밋을 소유(승인 CT 두 곳은 부르기만 · 실패 갈래 = COMMIT).
- 2R needs-attention 2건 → 전부 수용(①): #7 이 건 자기 취소와 앞 접수 취소가 겹쳐 둘 다 취소됨 = #2 와 같은 부류(두 건이 다 사라짐) · 왜 반복 = 앞 접수 취소를 이 건 잠금 밖에서 해 「이 건 상태」와 「앞 접수 취소」가 한 판정 아래 있지 않았다 → 구조 = 취소를 이 건 잠금 · 재판정 뒤로 옮김(덧댄 장치 0 · 기존 잠금 재사용) · #8 관문 2 가 pending 을 ACK 로 답함 → 판정 순서 waiting 먼저.
- 1R needs-attention 6건 → 전부 수용(① 실제 입력에서 틀림): #1 취소 중 건 제외 → 셈에 넣고 기다림 + 관문 2 · #2 서로 취소 · #4 나중 수정본 취소 = 같은 뿌리(취소 대상에 순서가 없음) → 먼저 접수만 · #3 확인값에 상대 revision · #5 링크가 다른 접수 취소 → 링크는 취소 0 · #6 다른 계정 명단 존재 노출 → 같은 계정 범위(관리자만 회사 전체).
