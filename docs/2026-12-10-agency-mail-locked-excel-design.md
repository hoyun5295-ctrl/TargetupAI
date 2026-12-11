# 이메일 대행 · 잠긴(암호) 엑셀 자동 풀기 설계서 (2026-12-10 · 시세이도 접수)

> 상태 = 구현(1211 · 카드 C183 · 미커밋) · Codex 설계 리뷰 12R approve(지적 0) · DDL C183-DDL-1 운영 적용 1211 · 코드 리뷰 진행
> 기능 원장 = `docs/FEATURE-AGENCY-SEND.md` (불변 §2 · 파일 소유 §3) · 이 설계는 메일 접수 경로에만 닿는다.

## 0. 접수 원문 대조표 (축 확정)

| # | Harold 원문(요지) | 이 설계에서 닫는 자리 |
|---|---|---|
| H1 | 시세이도는 엑셀을 암호 걸어서만 보낸다 · 자동 대행이 되게 | §3-1 풀기 CT · §3-3 워커 끼움 |
| H2 | 암호 = 「!@ + 브랜드명 + 연월」 · 해당 월 · 월은 메일 받은 시점 | §3-2 후보 · 기준 = 처음 받은 시각(원장 created_at) |
| H3 | 암호를 기억시켜 하나하나 풀어 보고 | §3-2 · §3-7 기억(봉인 · 신원으로 정해진 회사 · 접수된 회사에만) |
| H4 | 다 안 풀리면 시세이도가 아니라 우리 담당자(mobile@invitocorp.com)에게 | §3-4 보류 · §3-5 직원 알림 · 고객 회신 0 |
| H5 | 링크에서 우리 직원이 암호를 넣게 | §3-6 암호 넣기 페이지 |
| H6 | 그 이력은 대행 링크 · 한줄로 로그인 이력에서 빠져야 | §3-8 반려 한 함수 · §3-9 보이는 곳 |
| H7 | 시세이도만 · 나머지는 지금 그대로 | §1 동작 변화 0 · 회사 스위치 없이 「잠긴 첨부일 때만」(추천 A) |
| H8 | (처음 질문) 본문에 암호를 적으면 자동으로 | §3-2 후보 = 본문 「암호: 값」 |

실측 근거(실행 출력 · 12-10): 실제 NARS 11월 파일 = CFB 서명 d0cf11e0 · Agile 4.4(AES-256 · SHA-512 · 10만 회) · `!@Nars202611` 열림(0.15초) · `!@Nars20261` · `!@NARS202611` · `!@Nars202610` 틀림 · 풀린 파일 = 요청서 시트 「11.10」 + 명단 시트 「11.10 발송」 · 명단 번호 자리를 도달 불가 합성 번호로 채우면 `planAgencyWorkbook` = 짝 · `buildIntakeUnits` = 통과(내용으로 가른다 · C162). 지금 코드는 잠긴 엑셀을 「요청서 파일을 읽지 못했습니다」로 고객에게 반려한다(xlsx 0.20.3 = 암호 해독 없음 · 실행 확인).

잠김 판정 비용 실측(12-10 · 본 프로세스 · CFB 목차 읽기): 합성 옛 xls 13.4MB = 첫 회 130ms · 이어서 22 ~ 27ms(같은 파일 전체 읽기 2,783ms) · 잠긴 실파일 1.1MB = 3 ~ 6ms. xlsx · csv(앞 8바이트가 CFB 서명이 아님) = 읽기 0.

## 1. 동작 변화 0 증명 (설계 맨 앞)

| 대상 | 지나는 코드 | 결과 |
|---|---|---|
| 미가입 · 직접발송 · 화면 대행 접수(원스텝 업로드) | 이 설계가 고치는 함수를 부르지 않는다 · `planAgencyWorkbookIsolated` · 판정 자식(`kind: 'plan'`) 글자 그대로 | 변화 0 |
| 메일 접수 · 기능 꺼짐(§3-10) | 잠김 판정 · 새 조회 · 새 틱 단계 0 · 반려 함수(§3-8)는 `heldHistory = false` 고정 | 오늘과 같음(잠긴 파일도 오늘처럼 반려) |
| 메일 접수 · 켜짐 · 잠기지 않은 xlsx · csv | 본 프로세스가 앞 8바이트만 봄(CFB 서명 아님) → 오늘 판정 호출 그대로 | 판정 · 반려 · 접수 결과 같음 · 자식 수 같음 |
| 메일 접수 · 켜짐 · 잠기지 않은 옛 xls | 본 프로세스 CFB 목차 읽기(13.4MB 실측 22 ~ 27ms · 같은 메일의 mailparser 해석과 같은 자리) → `/EncryptionInfo` 없음 → 오늘 판정 호출 그대로 · 목차 읽기 예외 = 잠김 아님으로 오늘 갈래 | 결과 같음 |
| 메일 접수 · 켜짐 · 새 메일 첫 처리 | 반려 함수가 보류 이력을 읽지 않는다(`attempt_count = 0` = 원장 새 줄) | 반려 SQL · 회신 인자 오늘과 같음 |
| 메일 접수 · 켜짐 · 실패 재시도(보류 무관) | 재선점 뒤 보류 표 PK 조회 한 번 → 없음 | 결과 같음(조회 한 줄) |
| Team 대행 원장 · 회사 일일 상한 | `company_id = 회사` 로 읽음 · 보류 · 풀어 준 뒤 · 보류 거친 반려 · 손 처리 · 만료 닫힘은 회사 칸 NULL | 보이는 줄 0 · 셈 0 |
| 고객 회신 상한 · 같은 사유 억제(`replyAllowed`) | from_email ∧ reply_status 'sent' 로 셈 | 직원에게 간 글은 원장 회신이 아님(reply_status 'skipped') · 고객 셈 변화 0 |
| 접수 끝난 메일(accepted) | 접수 트랜잭션 UPDATE 글자 그대로 · 보류 표 정리는 틱 앞 단계가 따로 | 원장에 암호 흔적 0 |
| 통 단위 실패(`markProcessFailure`) · 보류 이력 없는 행 | 기능 켜짐일 때만 실패 기록 UPDATE 에 「held 아님 ∧ 보류 이력이 있으면 claimed · failed 일 때만」 조건 · 보류 이력 없는 행은 같은 줄을 같은 값으로 바꿈 · 꺼짐 = 조건 없음(보류 표가 없을 수 있음) | 결과 같음(반려 회신 기록이 실패한 반려 행을 다시 처리해 회신을 다시 시도하는 오늘 동작 그대로) |

## 2. 흐름 표 (판정 자리 · 값 범위 · 그리는 곳)

| # | 판정 | 소유 = 파일:함수 | 값 범위 | 갈래 |
|---|---|---|---|---|
| D1 | 잠긴 첨부인가 | `utils/office-decrypt.ts:officeEncryptionInfo`(본 프로세스) | 앞 8바이트 ≠ d0cf11e0a1b11ae1 → null(읽기 0) · CFB 인데 `/EncryptionInfo` 없음 · 목차 읽기 예외 → null · 있음 → 머리 바이트 | null = 오늘 갈래 |
| D2 | 풀 수 있는 방식인가 | `office-decrypt.ts:readAgileInfo` | 판 4.4 · keyData · encryptedKey · dataIntegrity · 해시 SHA-1/256/384/512 · AES 128/192/256 CBC · spinCount ≤ 1,000,000 · 그 밖 = 못 푸는 방식 | 못 푸는 방식 = 손 처리 보류 |
| D3 | 후보 암호 | `utils/agency-send-unlock.ts:buildPasswordCandidates` | 직원 확인 값(상한 밖 · 맨 앞) · 본문 라벨 값 · (신원으로 회사 하나가 정해진 메일만) 그 회사 기억 · 중복 제거 · 일반 40 상한 · 글자 1 ~ 255 · 0개여도 풀기 자식을 부른다 | 각 후보 = { 값 · 출처(staff · body · memory) · 기억 줄 id } |
| D4 | 맞는 암호 · 패키지 온전한가 | `office-decrypt.ts:unlockOffice` | 검증 해시 일치 · 패키지 HMAC 일치 · 풀린 길이 ≤ 패키지 | 검증 일치 + HMAC 틀림 = 못 푸는 방식 |
| D5 | 자식 결과 | `utils/agency-send-parse-isolated.ts:unlockAgencyWorkbookIsolated` | open · nomatch · unsupported · error(기동 실패 · 시간 초과 · 죽음 · 엉뚱한 답) | 같은 프로세스 대체 실행 없음 |
| D6 | 보류할까 · 종류 | `agency-send-unlock.ts:holdLockedMail` | 잠긴 첨부마다 nomatch / unsupported / error · 풀린 뒤 판정 실패(PLAN_FAILED) = error | 전부 nomatch = 링크 보류(암호 칸) · 그 밖 하나라도 = 손 처리 보류(같은 링크 · 암호 칸 없음) |
| D7 | 직원에게 갈 글 | `agency-send-unlock.ts:sendHoldNotices`(직원 메일을 보내는 유일한 함수) | 알림 표 한 줄 = (원장 id · 세대 · 종류) 하나(unlock · manual · rejected · failed · expired) · status pending · sent · alerting · gave_up · void · 시도 0 ~ 6 | 배달 계약 = 적어도 한 번 · 두 길(직원 메일 6번 → 안 되면 운영 경보 문자 + 메일) · 겹침 · 늦게 도착은 허용 · 링크는 늘 지금 상태를 보여 줌 · 시도는 메일 보내기 **전에** 기록(최대 6번) · sent = 끝 · 6번 뒤 = 메일 멈춤 · 경보 원장(`persistPassFailures` · 키 = 알림 줄 id) 넣기만 따로 재시도 · 넣힘 확인 뒤 gave_up |
| D8 | 링크가 살아 있나 | `agency-send-unlock.ts:openHoldByToken` | 서명 · 용도 · 만료 7일 · 세대 id(무작위 uuid) 일치 · 보류 표 state(held · released · closed) | 쓰기(submit · close) = state held ∧ 원장 held 일 때만 · 보기 = released 면 「이미 이어갔습니다」 · 그 밖 「이 주소는 더 쓸 수 없습니다」 |
| D9 | 시도 남았나 | `agency-send-unlock.ts:submitUnlockPassword`(행 잠금 안) | 시도 0 ~ 10 | 10 = 암호 칸 닫힘 · 「직접 처리했습니다」만 |
| D10 | 다 풀렸나 · 풀어 주기 | `agency-send-unlock.ts:submitUnlockPassword` | 잠긴 파일마다 확인 값 유무 | 전부 = 원장 재시도 상태 · 일부 = 남은 파일 안내 |
| D11 | 보류 이력 | `agency-send-unlock.ts:readHoldHistory` | 재선점(`attempt_count > 0`) ∧ 보류 표에 줄 있음 | 있음 = 반려를 직원 글로 · 확인 값 제공 |
| D12 | 반려를 누구에게 · 회사 칸 | `agency-send-mail-worker.ts:rejectMail`(processMessage 안 · 반려 자리 전부가 부름) | 보류 이력 유무 | 있음 = `closeHold`(알림 rejected · 원장 회사 NULL · reply_status skipped) · 고객 회신 0 · 없음 = 오늘 그대로 |
| D13 | 어느 회사에 기억할까 | `agency-send-unlock.ts:rememberForMail`(접수 트랜잭션 커밋 뒤 한 곳) | 접수된 회사 하나 · 후보 출처 | staff · body = 그 회사에 적음 · memory = 그 줄 last_matched 만(신원으로 정해진 같은 회사) · 반려 · 실패 = 적지 않음 |
| D14 | 기준 월 | `agency-send-unlock.ts:mailBaseAt` | 원장 created_at(처음 받은 시각 · KST) | 같은 메일 = 같은 기준 |
| D15 | 열린 보류 닫기 · 기한 | `agency-send-unlock.ts:closeFinishedHolds`(틱 앞 단계 · 보류 state held · released 만 고름) | 원장 accepted · released 인데 원장 끝남(rejected · 소진 failed) · held 7일 넘음 · released 6시간 넘음 ∧ 원장 쉼(failed 시도 < 4 · 또는 claimed 인데 선점 10분 넘음) | 모두 `closeHold` 로 · accepted = 알림 없음 · released 인데 끝남 = 알림 failed · held 기한 = 원장 rejected(unlock_expired) + 알림 expired · released 기한 = 원장 rejected(unlock_lost) + 알림 failed |
| D16 | 기능 켜짐 | `agency-send-unlock.ts:unlockFeatureReady` | 보류 표 · 알림 표 존재(`hasAgencyColumn('gen','agency_send_mail_holds')` ∧ `hasAgencyColumn('kind','agency_send_hold_notices')`) ∧ `secretBoxReady()` | 꺼짐 = §1 둘째 줄 |

그리는 곳: 직원 메일(글) · 암호 넣기 페이지(폰 우선 한 칸) · 슈퍼관리자 메일 원장 패널(「암호 대기」 말) · Team 대행 원장 · 한줄로 대행 화면 · 링크 승인 페이지(안 그림) · 접수 완료 회신 · 담당자 문자(오늘 그대로).

## 3. 설계

### 3-1. 풀기 CT `utils/office-decrypt.ts` (신규 · 순수 · DB 0 · 의존 추가 0)

쓰는 것 = 이미 깔린 `xlsx` 의 `CFB.read` · `CFB.find` + Node `crypto`. MS-OFFCRYPTO Agile(2.3.4.10 ~ 2.3.4.15) 그대로:

- 머리 = `/EncryptionInfo` 앞 8바이트(판 4.4 · flags 0x40) 뒤 XML. 읽는 칸 = keyData(saltValue · blockSize · keyBits · hashAlgorithm · cipherChaining = ChainingModeCBC) · dataIntegrity(encryptedHmacKey · encryptedHmacValue) · p:encryptedKey(spinCount · saltValue · blockSize · keyBits · hashAlgorithm · encryptedVerifierHashInput · encryptedVerifierHashValue · encryptedKeyValue). 숫자는 파일 값(spinCount 상한 1,000,000 · keyBits 128/192/256 · blockSize 16).
- 키 유도: H0 = H(encryptedKey.salt + UTF-16LE 암호) → i = 0 .. spinCount-1 동안 H = H(LE32(i) + H) → 블록 키마다 Hfinal = H(H + 블록 키) → keyBits/8 바이트로 자르거나 0x36 으로 채움. 블록 키 셋 = 검증 입력 fea7d2763b4b9e79 · 검증 해시 d7aa0f6d3061344e · 키 값 146e0be7abacd0d6.
- 검증: 세 값을 AES-CBC(IV = encryptedKey.salt · 채움 없음) 로 푼다 → H(검증 입력 앞 saltSize) == 검증 해시 값 앞 hashSize 이면 맞는 암호. 비밀 키 = 키 값 앞 keyBits/8.
- 패키지: `/EncryptedPackage` 앞 8바이트 = 원래 길이(LE64) · 나머지를 4096 조각으로 · 조각 IV = H(keyData.salt + LE32(조각 번호 0부터)) 앞 blockSize · AES-CBC 채움 없음 · 이어 붙여 원래 길이로 자름.
- 온전함: HMAC 키 = encryptedHmacKey 를 비밀 키 + IV = H(keyData.salt + 5fb2ad010cb9e1f6) 앞 blockSize 로 푼 앞 hashSize · HMAC 값 = encryptedHmacValue 를 IV = H(keyData.salt + a0677f02b22c8433) 앞 blockSize 로 푼 앞 hashSize · HMAC(해시, HMAC 키, `/EncryptedPackage` 흐름 전체(길이 8바이트 포함)) 과 같아야 성공. dataIntegrity 가 없으면 못 푸는 방식.
- 내보내기: `officeEncryptionInfo(buf): Buffer | null`(본 프로세스 · 앞 8바이트가 CFB 서명일 때만 목차 읽기 · 예외 = null) · `unlockOffice(buf, candidates) → { kind:'open', index, plain } | { kind:'nomatch' } | { kind:'unsupported' }` · `verifyOfficePassword(info, password): boolean | 'unsupported'`(링크용 · 머리만).

### 3-2. 후보 `agency-send-unlock.ts:buildPasswordCandidates`

- 기준 = `mailBaseAt`(원장 created_at = 그 UIDL 을 처음 본 시각 · KST · 잠긴 첨부가 있을 때만 PK 조회). 월 = 기준 월 + 전 월(1월이면 전 해 12월) · 표기 = 두 자리 · 10월 앞은 한 자리도.
- 차례(같은 값은 한 번 · 먼저 나온 출처 유지):
  0. 보류 이력의 직원 확인 값(출처 staff · 상한 밖 · 맨 앞).
  1. 본문 라벨 값(출처 body): `(암호|비밀번호|비번|패스워드|password|pw)` 뒤 `:` `：` `=` 또는 띄어쓰기 다음의 공백 없는 글자 묶음.
  2 ~ 4. 기억(출처 memory) = **신원 판정에서 회사가 하나로 정해진 메일(`auth`)만** 그 회사 줄: 규칙 × 기준 월 → 그대로 값(최근 맞음 → 최근 저장) → 규칙 × 전 월. 보낸 주소가 여러 회사에 걸린 메일(청구 계정을 요청서에서 고르는 메일)은 기억을 쓰지 않는다(회사를 섞지 않는다 · 본문 · 직원 값만).
  1 ~ 4 합쳐 40 상한.

### 3-3. 워커 끼움 `agency-send-mail-worker.ts:processMessage` (1003행 판정 루프 · 켜짐일 때만)

```
for (const a of sheets) {
  const info = unlockOn ? officeEncryptionInfo(a.content) : null;            // 본 프로세스 · CFB 서명일 때만 목차
  if (!info) { sheetPlans.push(await planAgencyWorkbookIsolated(a.content)); continue; }   // 오늘 그대로
  lockedSeen = true;
  cands ??= await buildPasswordCandidates(...);                               // 메일당 한 번 · 0개여도 진행
  const u = await unlockAgencyWorkbookIsolated(a.content, cands.values);     // 자식 · 대체 실행 없음
  if (u.kind !== 'open') { locked.push({ name: a.filename, info, kind: u.kind }); continue; }
  const p = await planAgencyWorkbookIsolated(u.plain);                        // 푼 바이트로 오늘 판정
  if (p.failed) { locked.push({ name: a.filename, info, kind: 'error' }); continue; }   // 풀린 뒤 판정 자식 장애 = 직원
  a.content = u.plain; opened.push(cands.at(u.index)); sheetPlans.push(p);
}
if (locked.length > 0) { await holdLockedMail(...); return; }                // 보류 커밋 뒤 바로 끝(알림은 틱 단계)
```

- 자식: `agency-parse-child.ts` 에 `kind: 'unlock'`(후보 시도 · 푼 바이트 · advanced 직렬화) · `kind: 'verify'`(링크 확인) 추가. `kind: 'plan'` 은 글자 그대로.
- `planAgencyWorkbookIsolated` 의 실패 값(PLAN_FAILED)에 `failed: true` 표식 하나(기존 소비처는 plan · imageNames 만 읽음 · 동작 변화 0).
- 푼 바이트로 `a.content` 를 바꿔 끼우므로 뒤 단계(buildIntakeUnits · 요청서 · 명단 해석 자식 · 접수 코어)는 손대지 않는다.

### 3-4. 보류 `agency-send-unlock.ts:holdLockedMail` (한 트랜잭션 · 그 뒤 할 일 0)

1. 원장: `UPDATE agency_send_email_intake SET status = 'held', reason = 'locked_attachment', company_id = NULL, user_id = NULL, decided_at = NOW(), updated_at = NOW() WHERE id = $1 AND status = 'claimed'`.
2. 보류 표 INSERT … ON CONFLICT (intake_id) DO UPDATE(다시 보류 = 새 세대): gen = 새 uuid · base_at · 보낸 주소 · 제목 = NULL(고객 글 0 · 구현 6R) · files = [{ name = 「첨부 N.확장자」(`lockedFileLabel` · N = 메일 안 엑셀 첨부 차례), info(base64), kind, verified: null }] · linkable(전부 nomatch) · tries 0 · state 'held' · released_at NULL. 같은 트랜잭션에서 그 원장의 pending unlock · manual 알림 = void(옛 세대) · 새 알림 INSERT (원장 id · 새 세대 · linkable ? 'unlock' : 'manual') ON CONFLICT DO NOTHING.
3. 커밋하고 `processMessage` 는 바로 끝난다(알림 · 기록을 이 호출 안에서 하지 않는다). 커밋 응답이 끊겨 예외가 나도(커밋은 됐을 수 있음) 통 단위 실패 처리 `markProcessFailure` 의 실패 기록 UPDATE 는 보류 이력이 있는 원장을 claimed · failed 일 때만 바꾼다(§5 markProcessFailure 줄) · held 를 덮지 않는다.
4. 보류 행은 워커가 다시 잡지 않는다: `pickIntakeTodo` · `claimIntake` 는 failed · claimed 만 · `alertPendingKind` 는 claimed 만(코드 확인 · 고칠 것 0).
5. 틱 단계: `closeFinishedHolds` = `runAgencyMailTick` 맨 앞(`closeAlertPendingForMailbox` 옆 · catch) · `sendHoldNotices` = 따로 도는 `runHoldNoticeTick`(자기 advisory lock `agency-hold-notice-worker` · 메일 틱 밖 · 구현 1R). 새 보류의 첫 알림 = 다음 알림 주기(1분 안).
6. 보류를 닫는 함수는 `closeHold(client, intakeId, { intake?: { reason, from: 'held' | 'claimed' | 'idle' }, notice?: { kind, text } })` 하나 · 한 트랜잭션(전부 되거나 전부 안 됨):
   - 보류 표 `UPDATE … SET state = 'closed', files = NULL, updated_at = NOW() WHERE intake_id = $1 AND state <> 'closed' RETURNING gen` · 0줄 = 이미 닫힘 → 알림 예약 없음(닫기를 다시 불러도 알림이 다시 서거나 시도 수가 초기화되지 않는다).
   - 그 원장의 pending unlock · manual 알림 = void.
   - notice 있으면 알림 표 INSERT (원장 id · 그 gen · 종류 · 글) ON CONFLICT (intake_id, gen, kind) DO NOTHING(같은 세대 같은 종류는 한 줄).
   - intake 있으면 원장 `SET status = 'rejected', reason = $reason, reply_status = 'skipped', company_id = NULL, user_id = NULL, decided_at = NOW(), updated_at = NOW() WHERE id = $1 AND <from 조건>` · from 조건 = held · claimed 는 `status = $from` · idle 은 `(status = 'failed' AND attempt_count < 4) OR (status = 'claimed' AND claimed_at < NOW() - interval '10 minutes')`(살아 있는 선점은 안 닫음 · 선점 만료 10분 = 워커 CLAIM_STALE_MS) · 0줄 = 되돌림(그 사이 워커가 잡았거나 끝냄).
   - 부르는 곳 = `closeFinishedHolds`(accepted = intake · notice 없이 · released 인데 원장 끝남 = notice failed · held 기한 = intake held unlock_expired + notice expired · released 기한 = intake idle unlock_lost + notice failed) · 링크 `POST /close`(intake held manual_handled) · `rejectMail` 의 보류 이력 갈래(intake claimed 원래 사유 코드 + notice rejected).
7. released 기한 = 풀어 준 뒤 6시간(재시도 계단 1 · 5 · 30 · 120분 합 156분 + 틱 대기보다 김). 원본이 메일함에서 지워졌거나(선점 전이든 선점 뒤 워커가 죽은 뒤든) 메일함이 멈춰 그 UIDL 이 다시 잡히지 않아도 직원에게 「끝까지 처리하지 못했습니다」가 간다. 워커가 그 사이 잡고 있으면(선점 10분 안) idle 조건 0줄이라 닫기가 되돌아간다.
   - released 인데 원장이 끝남(rejected · failed 시도 ≥ 4)도 같은 알림 failed: 기존 선점 소진 닫기(`closeAlertPendingIntakes`)나 실패 계단 소진으로 끝난 메일도 직원이 안다. `rejectMail` 로 반려된 메일은 그 자리에서 보류가 닫혀(알림 rejected) 여기 후보가 아니다.

### 3-5. 직원 알림 `agency-send-unlock.ts:sendHoldNotices` (직원 메일을 보내는 유일한 함수)

- 배달 계약 = **적어도 한 번 · 두 길**. 직원 알림은 빠지면 안 된다(고객 회신이 없는 갈래라 직원이 유일한 받는 사람). 첫 길 = 직원 메일(최대 6번 시도) · 둘째 길 = 운영 경보(`persistPassFailures` 로 경보 원장에 넣고 `flushPassAlerts` 가 문자 + 메일로 · 못 보내면 원장에 남아 10분마다 다시 · system-alert 기존 계약). 메일 6번이 끝나면 그 알림은 둘째 길로 넘어가고, 경보 원장에 넣힌 것이 확인된 뒤에만 그 알림 줄을 닫는다(gave_up). 경보는 길잡이고, 빠짐없는 목록은 슈퍼관리자 화면에 있다: 경보 문자는 한 통에 상세를 세 건까지만 싣고(system-alert 묶음 규칙 · 그대로 둠) 경보 메일도 늦을 수 있어, 원본을 찾는 근거를 경보 글에 기대지 않는다. 경보 제목 = 「잠긴 첨부 메일의 직원 알림을 보내지 못했습니다」 · 할 일 = 「슈퍼관리자 > 대행발송 접수 > 반려 · 오류 목록에서 받은 날짜로 찾아 주세요. 「직원 알림 못 감」 표시가 붙은 줄이 직원 처리가 필요한 메일입니다. 원본은 대행 접수 메일함에 그대로 있습니다」(사유 이름을 나열하지 않는다 · 원장 사유는 claim_exhausted 처럼 기존 갈래가 정할 수 있어서, 표시는 사유가 아니라 알림 표에서 읽는다) · 상세 줄 = 보낸 분 · 받은 시각 · 알림 종류(암호 글자 0 · 세 건을 넘으면 「다음 통에」 · 원장 그대로). 그 목록은 경보 상태와 무관하게 원장에서 바로 읽어 모든 건이 보인다(§3-9 · §5 readRecentRejectedIntakes 줄) · 여섯째 시도 기록 뒤 워커가 죽어 실제 메일이 다섯 번만 나갔어도 둘째 길이 같다.
  같은 알림이 두 번 오거나 풀어 준 뒤 늦게 오는 것은 허용한다. SMTP 는 보낸 뒤 취소할 수 없고 「받았는지 모름(unknown)」이 있어 「정확히 한 번」 · 「void 뒤 절대 안 옴」은 만들 수 없다. 대신 모든 알림의 링크 · 글은 지금 상태로 풀린다: 링크 페이지는 늘 원장 · 보류의 지금 상태(이어감 · 끝남)를 보여 주고 암호 칸은 held 일 때만 그린다(§3-6 · D8). 늦게 온 unlock 메일을 눌러도 「이미 이어갔습니다」가 보일 뿐 접수 · 고객에게 닿는 것은 없다.
- 두 줄씩 따로 고른다(한 틱 · 메일 틱의 advisory lock 안 = 워커 1595 ~ 1597 · 프로세스 안 `running` 가드 · 두 틱이 겹치지 않음): ① 메일 차례 = status 'pending' ∧ attempts < 6 ∧ next_at ≤ NOW() · 20줄 ② 경보 차례 = (status 'pending' ∧ attempts ≥ 6 ∧ next_at ≤ NOW()) 또는 status 'alerting' · 20줄. 경보 원장 장애로 ②가 쌓여도 ①은 막히지 않는다.
- 메일 차례 한 줄 = ⓐ 시도 먼저 기록: `UPDATE … SET attempts = attempts + 1, next_at = NOW() + 계단(attempts), updated_at = NOW() WHERE id = $1 AND status = 'pending' AND attempts = $고른_attempts AND next_at <= NOW() RETURNING attempts`(0줄 = 그 사이 void · sent · 이미 시도함 = 보내지 않음) ⓑ 메일 보내기(총 상한 30초) ⓒ sent 면 `status = 'sent'`. unknown · rejected · 결과 쓰기 실패 = 손대지 않음(ⓐ 가 이미 다음 시각을 잡음 → 계단대로 다시 · unknown 재발송은 겹침 허용 계약). 메일 보내기 호출은 ⓐ 의 기록 수만큼만이라 결과 쓰기가 거듭 실패해도 6번을 넘지 않는다. 계단(n) = n 이 0 · 1 · 2 · 3 · 4 · 5 일 때 1 · 5 · 30 · 120 · 360 · 2분(여섯째 시도 뒤 2분 = 메일 총 상한 30초가 지난 뒤 경보 차례가 그 줄을 고름 · 그 사이 sent 가 적히면 경보 없음).
- 보류 줄 잠금은 알림 발송에 쓰지 않는다(4R 에서 넣었던 잠금 삭제 · 위 계약으로 대체). void 는 「아직 보내기 전인 알림을 다음 시도에서 고르지 않게」 하는 것이고, ⓐ 의 `status = 'pending'` 조건이 그 경계다.
- 받는 곳 = `INVITO_INFO.email`(기본 mobile@invitocorp.com · 메일 내용에서 주소를 뽑지 않는다) · 보내는 계정 = 대행 접수 메일함(`agency-mailer.ts` 에 `sendAgencyStaffMail` 하나 추가 · 몸 = `sendAccountMail`) · 첨부 0(원본 메일을 붙이지 않는다 · 본문 암호가 직원 메일에 복제되지 않게).
- 글(알림 kind · 공통 = 보낸 분 · 처음 확인한 시각(원장 created_at) · 잠긴 파일(「첨부 N.확장자」) · 「원본은 대행 접수 메일함에 그대로 있습니다(보낸 분 주소로 찾기)」 · 고객 글(제목 · 파일 이름) 0 = 구현 2R · 6R):
  - unlock: `[한줄로 대행] 잠긴 첨부를 열 암호가 필요합니다` + 링크 + 「맞는 암호를 넣으면 평소 대행 접수로 이어지고, 접수가 되면 그 고객사 메일에 다음부터 자동으로 씁니다」 · 「고객사에는 아무 메일도 보내지 않았습니다」.
  - manual: `[한줄로 대행] 잠긴 첨부를 자동으로 열지 못했습니다` + 링크(정보 · 「직접 처리했습니다」만) + 「자동으로 열 수 없는 잠금이라 원본으로 직접 처리해 주세요」.
  - rejected: `[한줄로 대행] 암호를 넣어 이어간 메일이 반려되었습니다` + 「고객사에는 이 반려 안내를 보내지 않았습니다. 아래는 보내지 않은 안내 원문입니다(참고용).」 + 「[고객사에 보내지 않은 안내 원문]」 + 알림 body(★1211 직원 접수 = 「받았을」이 받은 것으로 읽힘 · 문구만 바꿈).
  - failed: `[한줄로 대행] 암호를 넣어 이어간 메일을 끝까지 처리하지 못했습니다` + 「원본으로 직접 처리해 주세요」.
  - expired: `[한줄로 대행] 7일 동안 암호가 들어오지 않아 닫았습니다` + 「직접 처리했는지 확인해 주세요」.
- 링크 토큰 = 보낼 때마다 같은 세대(gen)로 서명(재발송도 같은 보류를 연다).
- 경보 차례 한 줄 = ⓐ pending 이면 먼저 `UPDATE … SET status = 'alerting', updated_at = NOW() WHERE id = $1 AND status = 'pending' AND attempts >= 6 AND next_at <= NOW()` 커밋(여섯째 메일 결과를 2분 기다린 뒤 · 「메일 길 끝남」이 확정된 상태 · 0줄 = 그 사이 sent) ⓑ `persistPassFailures({ pass: 'agency-unlock-notice', … key: 'notice:' + 알림 줄 id })` · 참일 때만 `UPDATE … SET status = 'gave_up' WHERE id = $1 AND status = 'alerting'` + `flushPassAlerts` · 거짓 = alerting 그대로(다음 틱 ⓑ 만 다시 · 메일은 안 보냄). 경보 원장에 넣기 전에 alerting 이 커밋되므로, 경보가 나가는 때는 늘 목록 표시가 서 있다. 키가 알림 한 줄마다 달라 다른 알림의 경보와 합쳐지지 않는다 · 기존 `closeAlertPendingIntakes` 와 같은 닫기 계약. 여섯 번째 메일이 실제로 나갔는데 결과 쓰기만 실패한 줄은 이 차례에서 경보가 한 번 더 난다(빠짐보다 낫다).

### 3-6. 암호 넣기 페이지 · API (신규)

- 토큰 = `agency-send-link.ts` 에 `signAgencyUnlockToken(intakeId, gen)` · `verifyAgencyUnlockToken` · `buildAgencyUnlockUrl` 추가. 열쇠 = JWT_SECRET 에서 이 용도로 파생(`agency-unlock:`) · HS256 · exp 7일 · 실은 값 = 원장 id + 세대 uuid(시각 아님) · 운반 = 머리 `x-agency-unlock-token` · 주소는 `#t=` 조각만(`useApproveToken` 재사용).
- 라우트 `routes/agency-unlock.ts` · `app.ts` 에 승인류와 같은 분 30 제한(버킷 따로) + 장착. 모든 쓰기 = 보류 줄 `FOR UPDATE` 한 트랜잭션(시도 수 · 확인 값 · 풀어 주기를 차례로).
  - `GET /info` = 보낸 분 · 처음 확인한 시각 · 파일(「첨부 N.확장자」 · 확인됨 · 종류) · 암호 칸을 보일지(linkable ∧ 시도 < 10) · 남은 시도 · 상태(held / 이어감 / 끝남 / 없음).
  - `POST /submit { password }`(1 ~ 255자 · linkable 아니면 409 · 시도 10 이면 409) = D8 → tries +1 → 확인 안 된 파일마다 `verifyOfficePasswordsIsolated`(자식 · error = ROLLBACK · 503 「잠시 뒤 다시 넣어 주세요」 · 시도 소모 0) → 열린 파일 verified = `sealSecretAlways(암호)` → 전부 확인됐으면 풀어 주기: 보류 표 state 'released' · released_at NOW() · 그 원장의 pending unlock 알림 = void(재발송 멈춤) · 원장 `UPDATE … SET status = 'failed', reason = 'unlock_released', attempt_count = 0, next_attempt_at = NOW(), decided_at = NOW(), updated_at = NOW() WHERE id = $1 AND status = 'held'` → COMMIT. 워커의 다음 처리 차례(틱마다 10통 · 보통 1분 안)가 오늘 재시도 갈래로 그 UIDL 을 다시 받는다(메일은 서버에 남음 · DELE 없음 · 불변 12).
  - `POST /close` = 「직접 처리했습니다」: D8 → `closeHold(… intake: { reason: 'manual_handled', from: 'held' } )`(새 알림 없음 · 남은 unlock · manual 알림은 closeHold 가 void).
  - catch: `does not exist` 와 `column` · `relation` → 503 `DB_MIGRATION_PENDING`(「DB 마이그레이션 필요 · agency_send_mail_holds · agency_send_file_passwords 확인 요청」).
- 페이지 `pages/AgencyUnlockPage.tsx` · 경로 `/agency-unlock`: 폰 우선 한 칸 카드(AgencyApprovePage 와 같은 틀 · native dialog 0 · 모델명 0 · 문구 줄표 0). 받은 메일 정보 → 잠긴 파일 목록(자물쇠 · 확인됨) → (암호 칸일 때) 암호 칸(보기 단추) + 주 단추 「암호 넣고 접수 이어가기」(돌림 표시 · 두 번 누름 막음) → 보조 단추 「직접 처리했습니다」(확인 시트 = 커스텀 · `LinkConfirmSheet`). 결과: 이어감 = 「접수를 이어갑니다. 다음 처리 차례(보통 1분 안)에 평소 대행 접수로 들어갑니다」 · 일부 = 남은 파일 · 틀림 = 「암호가 맞지 않습니다 · 남은 시도 N번」 · 손 처리 = 「자동으로 열 수 없는 잠금입니다. 원본으로 직접 처리한 뒤 아래 단추를 눌러 주세요」 · 열었을 때 이미 풀려 있음(released) = 「이미 암호가 들어가 접수를 이어갔습니다」(암호 칸 없음) · 끝남 · 만료 · 세대 다름 = 「이 주소는 더 쓸 수 없습니다」.

### 3-7. 기억 `agency-send-unlock.ts:rememberForMail` · `learnSecret`

- 부르는 자리 = 접수 트랜잭션 COMMIT 직후 한 곳 · 회사 = 접수된 회사 하나(`plans[0].acct.companyId` · 한 메일 여러 회사는 이미 반려). 반려 · 실패 · 보류 = 적지 않음.
- 넘기는 값 = 이번 처리에서 파일을 연 후보(값 · 출처 · 기억 줄 id):
  - staff · body = 그 회사에 적는다(`learnSecret` 으로 규칙 또는 그대로 값 · 같은 꼴이 있으면 last_matched_at 만).
  - memory = 그 줄의 last_matched_at 만(§3-2 대로 그 줄은 신원으로 정해진 같은 회사 줄 · 다른 회사 줄은 후보에 없음).
- `learnSecret(pw, baseAt)`: 기준 월 · 전 월의 6자리 → (10월 앞이면) 5자리 차례로, 앞뒤가 숫자가 아닌 자리에 있으면 첫 자리를 `{YYYYMM}` 으로 바꾼 규칙 · 없으면 그대로 값. 예: 11월 메일 `!@Nars202611` → `!@Nars{YYYYMM}` → 12월 메일은 `!@Nars202612` · 전 월 `!@Nars202611` 시도.
- 적기 = `sealSecretAlways`. 기억 실패(예외)는 로그만(접수는 이미 커밋 · 다음 메일이 다시 링크로 온다).
- `secret-box.ts` 에 `sealSecretAlways(v: string): string` 추가(CT) · 열쇠 없으면 던짐 · 접두사와 무관하게 늘 새로 봉인. 읽기 = 기존 `openSecret`. export 추가만이라 기존 몰 연동 동작 변화 0.

### 3-8. 반려 한 함수 `agency-send-mail-worker.ts:rejectMail` (processMessage 안)

- 지금 반려 자리 여섯(owner_inactive 857 · 일일 보낸 주소 887 · 회사 관문 923 · 크기 ~940 · 첨부 이후 `reject` 도우미 · 같은 요청서 1309)이 각자 `finalizeIntake` + `sendRejectReply` 를 부른다. 이것을 `rejectMail({ reasonCode, companyId, userId, subject, text, onceADayReason })` 하나로 모은다(`reject` 도우미는 이 함수를 부르는 얇은 꼴 · 반려 문구 · 사유 코드 · 상한 인자는 글자 그대로 옮김).
- `heldHistory = unlockOn && claimed.attempt_count > 0 && await readHoldHistory(claimed.id)`(재선점 직후 한 번 · 새 메일 = 조회 0).
- 보류 이력 없음 = 오늘과 같은 SQL · 같은 회신 인자(`finalizeIntake` + `sendRejectReply`).
- 보류 이력 있음 = `closeHold(… intake: { reason: reasonCode, from: 'claimed' }, notice: { kind: 'rejected', text: 고객이 받았을 글(제목 + 본문) })` 한 트랜잭션(`finalizeIntake` · `sendRejectReply` 를 부르지 않음). 고객 회신 0 · 원장 회신 기록 0(reply_status skipped · 고객 회신 셈에 안 섞임). 트랜잭션이 실패하면 원장은 claimed 그대로 · 보류 표 files 도 그대로라 오늘 통 단위 실패 계단으로 다시 처리된다.
- 미등록 판정(`closeAlertPendingIntakes` · 경보 원장 있음) · 자동 발신은 회신이 없는 갈래라 그대로(회사 칸도 원래 NULL) · 그 보류는 `closeFinishedHolds` 가 닫는다.

### 3-9. 보이는 곳 (H6)

| 자리 | 읽는 것 | 보류 · 풀어 줌 · 보류 거친 반려 · 손 처리 · 만료 |
|---|---|---|
| 한줄로 대행 상세 · 진행 기록(`routes/agency-send.ts:627`) | `agency_send_events` | 사건을 쓰지 않는다(요청 없음) · 안 보임 |
| 링크 승인 페이지(`routes/agency-approve.ts`) | 요청 행 | 요청 없음 · 안 보임 |
| Team 대행 원장(`team-msg-reads.ts:agencyList`) | 원장 `company_id = 회사` | 회사 칸 NULL · 안 보임 |
| 슈퍼관리자 메일 원장(`routes/admin.ts`) | 원장 전체 | 상태별 수에 「암호 대기」 · 반려 · 오류 목록에 held 도 넣음(기능 켜짐일 때 · 「암호 대기」 사유) · 줄마다 표시 둘(기능 켜짐일 때): 「잠긴 첨부」 = 보류 표에 그 원장 줄이 있음 · 「직원 알림 못 감」 = 그 원장의 알림 중 status 가 alerting · gave_up 인 줄이 있음(메일 길이 끝났다고 확정된 상태 · 여섯째 메일이 나가는 중에는 pending 이라 표시 없음 · alerting 은 경보 원장에 넣기 전에 커밋되므로 경보가 나가는 때는 늘 표시가 있음 · 사유와 무관 · claim_exhausted 로 끝난 줄도 같은 표시) · 받은 날짜 거르기 · 최대 200건(기존 거르기 그대로) |
| 접수가 끝난 뒤 | 접수 행 · 사건 · 회신 | 평소 메일 접수와 같은 기록만 · 접수 시각이 메일보다 늦다는 것만 남음 |

### 3-10. 기능 관문 `unlockFeatureReady`

- 켜짐 = 보류 표 gen 칸 ∧ 알림 표 kind 칸 있음(DDL 끝 줄) ∧ `secretBoxReady()`(봉인 열쇠 `CDP_SECRET_BOX_KEY`). 꺼짐 = 잠김 판정 · 조회 · 틱 단계 전부 안 탄다(§1).

## 4. DDL (Harold 실행 · 코드 배포 앞)

```sql
CREATE TABLE IF NOT EXISTS agency_send_file_passwords (
  id bigserial PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  secret text NOT NULL,                  -- sealSecretAlways 값 · 꼴 = 그대로 값 또는 {YYYYMM} 자리표 한 개
  is_rule boolean NOT NULL DEFAULT false,
  source varchar(10) NOT NULL,           -- staff | body
  created_at timestamptz NOT NULL DEFAULT NOW(),
  last_matched_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_agency_file_passwords_company ON agency_send_file_passwords (company_id);
CREATE TABLE IF NOT EXISTS agency_send_mail_holds (
  intake_id bigint PRIMARY KEY REFERENCES agency_send_email_intake(id) ON DELETE CASCADE,
  gen uuid NOT NULL,
  base_at timestamptz NOT NULL,
  from_email varchar(320),
  subject varchar(200),
  files jsonb,                           -- [{ name, info, kind, verified }] · 닫히면 NULL
  linkable boolean NOT NULL,
  tries int NOT NULL DEFAULT 0,
  state varchar(10) NOT NULL DEFAULT 'held',               -- held | released | closed
  released_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS agency_send_hold_notices (
  id bigserial PRIMARY KEY,
  intake_id bigint NOT NULL REFERENCES agency_send_email_intake(id) ON DELETE CASCADE,
  gen uuid NOT NULL,
  kind varchar(10) NOT NULL,                               -- unlock | manual | rejected | failed | expired
  body text,                                               -- rejected = 고객이 받았을 글
  status varchar(10) NOT NULL DEFAULT 'pending',           -- pending | sent | alerting | gave_up | void
  attempts int NOT NULL DEFAULT 0,
  next_at timestamptz NOT NULL DEFAULT NOW(),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (intake_id, gen, kind)
);
CREATE INDEX IF NOT EXISTS idx_agency_hold_notices_pending ON agency_send_hold_notices (next_at) WHERE status = 'pending';
```
DDL 순서 = 위에서 아래(기능 관문은 보류 표의 gen 칸 · 알림 표가 있어야 켜짐 · D16).

원장(`agency_send_email_intake`)은 ALTER 하지 않는다(status 'held' 는 CHECK 없는 varchar · SCHEMA 확인). 코드 쓰기 전 확인:

```
clear; docker exec -i targetup-postgres psql -U targetup targetup -P pager=off -c "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE (table_name='companies' AND column_name='id') OR (table_name='agency_send_email_intake' AND column_name IN ('id','status','company_id','attempt_count','created_at','reply_status')) OR table_name IN ('agency_send_file_passwords','agency_send_mail_holds') ORDER BY 1,2;"
```

## 5. 영향표 (소비처 전수 · grep 근거)

`agency_send_email_intake` 읽기 · 쓰기 전수(`grep -rn agency_send_email_intake packages/backend/src` 34줄):

| 소비처 | 상태 · 칸 | 영향 |
|---|---|---|
| worker `claimIntake`(245 ~ 293) | failed · claimed 만 재선점 | held 안 잡음 · 풀어 준 뒤 failed 로 잡힘 |
| worker `finalizeIntake`(305 ~ 321) | 회사 칸 COALESCE · reply_status | 선택 칸 `guardHoldHistory` 하나(참일 때만 WHERE 에 위 보류 이력 조건) · 보류 이력 반려 · 기한 · 손 처리는 이 함수가 아니라 `closeHold` 가 회사 NULL · skipped 로 |
| worker `readKnownIntakes`(345) | 메일함 UIDL 의 원장 줄 전부(held 포함) | 읽기만 · 변화 0 |
| worker `pickIntakeTodo`(355) | failed · claimed 만 고름 | held 제외 |
| worker `markProcessFailure`(414 ~ 437) | 실패 계단 · 원장을 failed 로 | 기능 켜짐일 때만 실패 기록 UPDATE 에 `AND status <> 'held' AND (status IN ('claimed','failed') OR NOT EXISTS (SELECT 1 FROM agency_send_mail_holds h WHERE h.intake_id = agency_send_email_intake.id))`(앞 조건 = 원장 자기 상태 · 첫 보류 커밋과 겹쳐 하위 조회가 보류 줄을 못 보는 순간에도 held 를 지킴 · PostgreSQL 은 잠금을 기다린 뒤 갱신된 행의 status 를 다시 판정)(`finalizeIntake` 에 이 함수만 쓰는 선택 칸 `guardHoldHistory` · 다른 소비처 SQL 글자 그대로) · 보류 커밋 · 보류 이력 반려 커밋 · 보류 이력 접수 커밋의 응답이 끊겨도 그 결과 유지 · 보류 이력 없는 반려 행은 오늘처럼 failed 로 바꿔 다시 처리(반려 회신 기록 실패 뒤 회신 재시도가 이 동작에 기댐 · `sendReplyAndRecord` 568 ~ 600) · 선점 전 실패 INSERT 갈래 그대로 |
| worker `closeAlertPendingForMailbox`(446) | claimed 만 | 변화 0 |
| worker `replyAllowed`(493 · 502) | from_email · reply_status 'sent' | 보류 이력 반려는 원장 회신이 아님(skipped) · 고객 셈 변화 0 |
| worker 회신 저장(545 ~ 564) | reply_subject · reply_text | 보류 이력 반려는 회신 저장을 타지 않음(직원 글 = 알림 표 body) |
| worker 일일 상한(882 · 906) | claimed_at · company_id | 보류 중 회사 NULL = 회사 셈 0 · 보낸 주소 셈은 오늘과 같음 |
| worker 반려 자리 여섯(857 · 887 · 923 · ~940 · reject · 1309) | 회사 · 회신 | `rejectMail` 하나로 · 보류 이력 없음 = 글자 그대로 |
| worker 접수 트랜잭션(1379) | accepted · reason | 변화 0 · 커밋 뒤 `rememberForMail` 한 줄 |
| worker `retryPendingReplies`(1438) · 스팸 결과 메일(1532) | accepted 만 | 변화 0 |
| worker `runAgencyMailTick`(1577) | 틱 단계 | 맨 앞에 `closeFinishedHolds` · `sendHoldNotices`(켜짐일 때 · 각자 catch) |
| `agency-send-intake.ts:readRecentRejectedIntakes`(271 ~ 300) | rejected · failed | 기능 켜짐일 때만 조건이 `status IN ('rejected', 'failed', 'held')` + 고르는 칸 둘 `EXISTS (SELECT 1 FROM agency_send_mail_holds h WHERE h.intake_id = i.id) AS locked` · `EXISTS (SELECT 1 FROM agency_send_hold_notices n WHERE n.intake_id = i.id AND n.status IN ('alerting', 'gave_up')) AS notice_lost` · 「켜짐」 판정 = 두 표 준비(`hasAgencyColumn('gen','agency_send_mail_holds')` ∧ `hasAgencyColumn('kind','agency_send_hold_notices')` · 캐시 · 봉인 열쇠와 무관 = 이미 생긴 held 줄은 열쇠가 빠져도 보임) · 준비 판정 뒤 표가 사라져 42P01 이면 두 캐시를 지우고 오늘 함수 몸을 그대로 한 번 부른다(꺼짐 갈래 = 오늘 SQL · 오늘 42703 갈래 포함 · 기존 반려 · 오류 줄은 늘 보임 · 함수 몸을 둘로 나눠 켜짐 갈래가 꺼짐 갈래를 부르는 꼴) · 꺼짐 = 글자 그대로(칸 없음 · 화면은 칸이 없으면 표시 안 함) · held 는 회사 칸 NULL 이라 회사명 빈칸 · 보낸 주소 · 받은 시각 · 사유로 찾음 · 손 처리 · 기한 · 보류 거친 반려는 원래 rejected 라 그대로 보임 · 소비처 = `routes/admin.ts` 6805 · 6891(슈퍼관리자만) |
| `routes/admin.ts`(6882 · 6885 · 6888) | 상태별 수 | held 한 줄 → 패널 말 추가 |
| `team-msg-reads.ts:agencyList`(81) | company_id = 회사 | 회사 NULL = 안 보임 |
| 프론트 `AgencyMailIntakePanel.tsx`(72 STATUS_KO · REASON 말) | 상태 · 사유 말 | `held: '암호 대기'` · 사유 말 `locked_attachment` 「암호 대기」 · `unlock_released` 「암호 받아 이어감」 · `manual_handled` 「직원 직접 처리」 · `unlock_expired` 「암호 기한 지남」 · `unlock_lost` 「암호 뒤 처리 못함」 추가 · 목록 제목 「반려·오류」 그대로 · 줄 표시 둘 「잠긴 첨부」(회색) · 「직원 알림 못 감」(주황) = 응답의 locked · notice_lost 칸이 참일 때만 |

`planAgencyWorkbookIsolated` 소비처: 메일 워커 · 원스텝 화면 접수 · 호출 꼴 변화 0(실패 값에 `failed` 표식만 추가). `agency-parse-child.ts` = 새 kind 둘(unlock · verify) · `plan` 글자 그대로. `secret-box.ts` = export 하나 추가.

## 6. 불변 개정 (FEATURE-AGENCY-SEND §2 · 구현 커밋에 같이)

- 18 개정: 회신은 보낸 분 ∧ 허용 주소에게만 · **예외 = 잠긴 첨부 보류 · 보류를 거친 메일의 결과는 직원 메일함(고정 주소 `INVITO_INFO.email`)으로 · 원장 회신으로 기록하지 않는다**.
- 원장 첨부 바이트 저장 금지 예외: 보류 표 `files[].info` = 암호 확인용 머리(EncryptionInfo · 고객 내용 0) · 보류가 끝나면 지운다.
- 신설: 암호는 `sealSecretAlways` 로만 저장 · 로그 · 회신 · 직원 메일 · 화면 · 사건 기록에 암호 글자 0 · 봉인 열쇠 없으면 기능 꺼짐.
- 신설: 보류 · 풀어 줌 · 보류 거친 결과 = 원장 `company_id NULL`(고객 화면 0) · 기억은 신원으로 정해진 회사 · 접수된 회사 하나에만.
- 신설: 직원 메일은 `sendHoldNotices` 한 함수만 보낸다 · 포기는 경보 원장에 넣힌 뒤에만.
- 신설: 풀기 · 확인 연산은 자식 프로세스에서만(같은 프로세스 대체 실행 없음) · 잠김 판정은 본 프로세스의 목차 읽기.

## 7. 시험 (구현과 같은 커밋 · 기계 계약)

1. `office-decrypt`: Excel 이 만든 실제 Agile 표본(회사 자체 문서 · 2017 HTTP 연동 매뉴얼 · 고객 데이터 0 · 암호 9328) 풀림 · 틀린 암호 nomatch · 패키지 한 바이트 바꿈 = HMAC 틀림 → unsupported · PK 파일 null(읽기 0) · 옛 xls(잠김 없음) null · 깨진 CFB = null · spinCount 상한 · 깨진 XML = unsupported.
2. 왕복: 시험용 Agile 암호기(시험 파일 안에만)로 시세이도 꼴 합성 통합문서(요청서 시트 + 명단 시트 · 도달 불가 번호 010-0000-xxxx · 시트 이름 날짜 꼴) 잠금 → `unlockOffice` → `planAgencyWorkbook` = 짝.
3. `buildPasswordCandidates`: 11월 → `202611` · 4월 → `20264` · `202604` · 1월 → 전 해 12월 · 직원 확인 값이 본문 값 60개보다 앞 · 일반 40 상한 · 여러 회사 보낸 주소 = 기억 0 · 출처 보존.
4. `learnSecret` · `rememberForMail`: `!@Nars202611`(11월) → 규칙 · `!@Nars202711`(1월 기준) → 그대로 값 · 연월 없음 → 그대로 값 · memory 출처 = 적지 않고 last_matched 만 · `sealSecretAlways('enc:v1:abc')` = 새 봉인 · `openSecret` 왕복.
5. 워커(기능 켬 · 끔 두 벌): 잠기지 않은 메일 = 자식 호출 수 · 판정 · 반려 · 접수가 오늘과 같다 · 잠긴 메일 + 맞는 규칙 = 접수 + 접수 회사 기억 · 후보 0 · 전부 틀림 = 고객 회신 0 · 원장 held + 회사 NULL · 보류 표 unlock · 섞임(nomatch + unsupported) · 자식 error · 풀린 뒤 판정 실패 = manual · 보류 커밋 뒤 processMessage 안 쓰기 0 · 보류 커밋 뒤 예외(커밋 응답 유실 흉내) → `markProcessFailure` 뒤에도 원장 held · 세대 그대로 · 첫 보류 트랜잭션이 커밋되기 전에 다른 연결이 실패 기록 UPDATE 를 시작(실 PG 두 연결) → 커밋 뒤 원장 held · 보류 이력 반려(closeHold) 커밋 뒤 예외 → 원장 rejected · 보류 closed · 알림 rejected 한 줄 그대로 · 보류 이력 없는 반려 행 + 회신 기록 예외 → 오늘처럼 failed · 풀어 준 뒤 다시 처리 = 직원 확인 값으로 접수 · 풀어 준 뒤 반려(여섯 자리 각각) = 알림 rejected · 회사 NULL · reply_status skipped · 같은 보낸 주소의 다음 일반 반려가 고객 상한에 안 걸림.
6. 틱 단계: `sendHoldNotices` = sent · 실패 계단 · 같은 세대 링크 · 여섯째 메일 뒤 2분 = alerting 커밋 · 경보 원장 넣힘 실패 = alerting 유지(목록 표시 그대로 · 다음 틱 = 메일 호출 0 · 경보 넣기만 다시) · 넣힘 성공 = gave_up · 경보 키가 알림 줄마다 다름(같은 원장의 unlock 경보가 남은 채 expired 가 소진돼도 따로 기록) · `closeFinishedHolds` = accepted · rejected 닫힘(files NULL) · 소진 failed = 알림 failed · held 7일 = 원장 rejected(unlock_expired) + 알림 expired · released 6시간 = 원장 rejected(unlock_lost) + 알림 failed(원장 failed · 첫 재선점 뒤 워커 종료 + UIDL 사라짐 = claimed 선점 만료 둘 다) · released 인데 원장 끝남(선점 소진 닫힘) = 알림 failed · 6번째 실패 뒤 경보 원장 장애가 여러 틱 = 메일 시도 6에서 멈춤 · 경보 차례 20줄이 막혀 있어도 새 알림은 같은 틱에 나감 · 여섯째 시도 기록 직후 워커 종료 = 2분 뒤 경보 차례가 골라 운영 경보(경보 원장 정상) · 같은 경보 이름에 네 건 이상 쌓여 문자가 세 건만 실어도 슈퍼관리자 반려 · 오류 목록(받은 날짜 거르기)에 네 건 모두 「직원 알림 못 감」 표시로 보임 · 풀어 준 뒤 재선점 소진(claim_exhausted)으로 끝나고 알림이 gave_up 인 줄도 같은 표시 · 경보 원장 넣기 뒤 gave_up 쓰기 전에 워커 종료 = 경보가 나가도 그 줄은 alerting 으로 표시됨 · 여섯째 메일이 나가는 중(pending · attempts 6) = 표시 없음 · 그 메일이 sent 면 끝까지 표시 없음 · 두 표 준비 전 = 목록이 오늘 SQL 로 · 준비 뒤 표가 사라지면 42P01 → 오늘 함수 몸(42703 갈래 포함)으로 다시 · 여섯째 메일 실패 뒤 경보 원장 정상 = 그 줄이 실제로 경보 차례에 잡힘 · 같은 줄을 고른 값(attempts)이 달라진 뒤 UPDATE = 0줄 · 메일 0 · 결과 쓰기가 매번 실패해도 메일 보내기 호출 6번 · 풀어 주기가 시도 기록(ⓐ)보다 먼저 커밋 = 그 알림 메일 안 나감 · 늦게 온 unlock 메일의 링크 = 「이미 이어갔습니다」 · 암호 칸 없음 · 같은 틱 두 번 · 다음 틱 다시 = 알림 줄 수 · 시도 수 그대로(닫힌 보류 다시 안 고름 · 알림 INSERT 충돌 무시) · released 기한 직전에 워커가 잡으면 닫기 되돌림.
7. 반려 자리 계약: `processMessage` 안 `finalizeIntake(claimed.id, 'rejected'` 와 `sendRejectReply(` 가 `rejectMail` 정의 안에만 있다(소스에서 뽑음 · 미등록 · 자동 발신 갈래 = 회신 없는 두 줄 허용 목록).
8. 링크 라우트: 토큰 용도 · 만료 · 세대 다름 · 시도 10 · 동시 두 요청(행 잠금) · 일부 확인 · 자식 error = 시도 소모 0 · manual = submit 409 · close = 원장 rejected(manual_handled · skipped · 회사 NULL) · 503 꼴.
9. 실 PG(test:pg): DDL 적용 뒤 보류 · 풀어 주기 · 닫기 · 만료 SQL · `agencyList` 가 보류 · 보류 거친 결과 행을 안 돌려줌.
10. 프론트: 페이지 렌더(모델명 0 · native dialog 0 · 줄표 0 grep) · 패널 말.

## 8. 직원 시트 (구현 · 배포 뒤 · 직원 실행 · 결과만 적음)

준비: 시험 고객사 계정의 허용 메일 주소 · 평소 대행 시험 번호 · 시세이도 꼴 엑셀(요청서 시트 + 명단 시트).

| # | 동작 | 볼 결과 |
|---|---|---|
| S1 | 엑셀 파일 > 정보 > 통합 문서 보호 > 암호 설정 = `!@Test` + 이번 달 연월 6자리 · 대행 접수 메일함으로 보냄 | 보낸 주소로는 아무 메일 없음 · 1 ~ 2분 안에 mobile@ 에 「잠긴 첨부를 열 암호가 필요합니다」(첨부 없음 · 링크) |
| S2 | 그 메일의 링크를 열고 틀린 암호 넣기 | 「암호가 맞지 않습니다 · 남은 시도 9번」 |
| S3 | 맞는 암호 넣기 | 「접수를 이어갑니다」 · 몇 분 안에 보낸 주소로 평소 접수 완료 회신 · 담당자 문자 |
| S4 | 같은 규칙 암호로 다른 요청서를 한 번 더 보냄 | mobile@ 메일 없이 바로 접수 완료 회신 |
| S5 | 한줄로 로그인 대행 화면 · 담당자 링크 페이지 | 암호 · 대기 이야기 0 · 평소 메일 접수와 같은 기록 |
| S6 | 요청서 양식이 아닌 엑셀(시트 하나에 「메모」 「아무 내용」 두 칸만) · 새 암호로 잠가 보내고 링크로 풀기(실 PG 시험 ⑦ 과 같은 꼴 · 보낼 시각이 촉박한 것은 반려가 아니라 자동으로 뒤로 미뤄져 이 시험에 쓰지 않는다 · `validateRequestedAt`) | 보낸 주소에는 반려 0 · mobile@ 에 「암호를 넣어 이어간 메일이 반려되었습니다」(아래 「고객사가 받았을 안내」) |
| S7 | 새 암호로 하나 더 보내고 링크에서 「직접 처리했습니다」 | 페이지 「이 주소는 더 쓸 수 없습니다」 · 보낸 주소에 메일 0 |

## 9. 배포 전 확인 · 기록

- 서버 봉인 열쇠 유무(값은 보지 않음): `clear; grep -c "^CDP_SECRET_BOX_KEY=." /home/administrator/targetup-app/packages/backend/.env` (경로 미검증 · 0 이면 기능이 꺼진 채 배포됨).
- 시세이도 브랜드 보낸 주소(예 narscosmetics.co.kr)가 대행 허용 이메일에 하나의 회사로 등록돼 있는지(여러 회사에 걸리면 기억을 쓰지 않는다) · 시세이도가 대행 접수 메일함으로 보내는지(받은 NARS 메일은 mobile@ 로 직접 옴).
- 직원이 대행 접수 메일함(원본 보관 자리)을 열 수 있는지(미검증 · 손 처리 · 만료 때 원본을 찾는 자리).
- 첫 메일은 브랜드마다 한 번 직원 링크를 거친다(접수되면 그 회사에 규칙으로 기억 · 그 뒤 자동). 미리 넣는 화면 · 명령은 이 범위에 없다.
- 추가 과제(기록만): 원스텝 화면 접수의 잠긴 엑셀 · 옛 xls(RC4) 잠금 · Standard(Excel 2007) 잠금 · 슈퍼관리자 반려 · 오류 목록의 200건 넘는 거르기 결과 넘기기(지금도 있는 상한 · 8R) · 기존 통 단위 실패가 접수 · 반려 커밋 응답 유실 뒤 그 행을 failed 로 바꿔 다시 처리하는 동작(보류 이력 없는 메일 · 4R 확인 · 반려 회신 재시도가 이 동작에 기대므로 따로 설계 필요).

## 10. 리뷰 이력

- 1R(needs-attention · 10건 수용): 여러 회사 기억 복제 · 직원 확인 값 상한 밀림 · 섞인 첨부 링크 · 다시 처리 앞 단계 반려의 고객 · Team 노출 · 알림과 보류 사이 빈틈 · 자식 장애 일반 반려 · 같은 프로세스 대체 · Agile 칸 · 온전함 · Date 머리 기준 · `sealSecret` 접두사 통과 · 접수 뒤 검증 머리 잔존 · 시각 세대.
- 2R(needs-attention · 9건 수용 · 같은 부류 셋 = 구조로 고침):
  - 회사 간 복제 재발(1R #1 과 같은 부류) · 뿌리 = 후보에 출처가 없고 여러 회사 기억을 한 판에 섞음 → 기억은 신원으로 회사 하나가 정해진 메일만 · 후보에 출처 · memory 출처는 적지 않음(§3-2 · §3-7).
  - 직원 알림 내구성 재발(1R #5 와 같은 부류 · 2R 셋: 알림 기록 오류가 held 를 failed 로 · 포기와 경보 사이 빈틈 · 풀어 준 메일의 소진 무통지) · 뿌리 = 직원 메일을 보내는 자리가 여럿이고 메일 처리 호출 안에 있음 → 보류 표 notice 칸 하나 · 보내는 함수 하나(틱 단계) · 포기는 경보 원장 넣힘 뒤(§3-4 · §3-5 · §3-8 · D15).
  - 자식 장애 재발(1R #6 과 같은 부류) · 뿌리 = 잠김 판정이 「실패 = 반려」인 판정 자식 안에 있음 → 잠김 판정은 본 프로세스 목차 읽기(실측 22 ~ 27ms) · 풀린 뒤 판정 실패 = 손 처리 보류(§3-3).
  - 그 밖: 후보 0 단축 경로 삭제 · 원본 첨부 삭제(본문 암호 복제) · 직원 반려 글을 원장 회신에서 분리 · 만료 · 손 처리 닫기(§3-6 · D15).
- 3R(needs-attention · 4건 수용):
  - 보류 커밋 응답 유실 → `markProcessFailure` 가 held 를 failed 로(2R 「알림 기록 오류가 held 를 failed 로」와 같은 부류) · 왜 반복됐나 = 2R 에서 held 를 덮는 호출 하나를 피했을 뿐, 덮는 주인(`markProcessFailure` 의 조건 없는 UPDATE)은 그대로 둠 → 주인 함수에 `status <> 'held'` 조건(§3-4 3 · §5).
  - 닫기 반복이 알림을 초기화 · 다른 알림의 경보 키 합침(2R 직원 알림 내구성과 같은 부류) · 왜 반복됐나 = 알림을 보류 줄의 덮어쓰는 칸 하나로 둬서 전이마다 그 칸을 다시 씀 → 알림 표로 분리 · (원장 · 세대 · 종류) 한 줄 · INSERT 충돌 무시 · 닫기는 열린 보류만 · 경보 키 = 알림 줄 id(§3-4 6 · §3-5 · §4).
  - 풀어 준 원본이 메일함에서 사라지면 영영 남음 → released 6시간 기한(§3-4 7 · D15).
- 4R(needs-attention · 4건 수용):
  - 보류 이력 반려 커밋 응답 유실 → `markProcessFailure` 가 rejected 를 다시 엶(2R · 3R 와 같은 부류 · 셋째) · 왜 반복됐나 = 지적이 짚은 상태(held)만 막고 「보류 이력 있는 원장의 끝난 결과는 덮지 않는다」는 규칙을 세우지 않음. 모든 끝난 상태를 막으면 오늘 반려 회신 재시도(회신 기록 실패 뒤 다시 처리)가 깨져서, 규칙을 보류 이력 있는 원장으로 한정(§5 · §1).
  - 선점 뒤 UIDL 이 사라지면 released 기한이 못 닫음(3R 기한 지적과 같은 부류) · 왜 반복됐나 = 기한 조건을 원장 상태 이름(failed)으로 나열함 → 「끝나지 않았고 살아 있는 선점이 아님」(idle)으로 · released 인데 원장 끝남도 알림(§3-4 6 · 7 · D15).
  - 고른 알림이 void 뒤에도 나감 → unlock · manual 은 보류 줄 잠금 안에서 보냄(§3-5) · 5R 에서 이 잠금은 삭제하고 배달 계약으로 대체.
  - 경보 원장 장애 동안 소진 알림 메일 재시도 → 6번 뒤 메일 멈춤 · 경보 넣기만 재시도(§3-5).
- 5R(needs-attention · 넷 판정):
  - 첫 보류 커밋과 실패 기록이 겹치면 하위 조회가 보류 줄을 못 봄(markProcessFailure 부류 · 넷째) · 왜 반복됐나 = 보호 조건을 다른 표(보류 표)에 기대게 만듦. 원장 자기 상태(held)를 독립 조건으로 함께 둠(§5) · 수용.
  - SMTP 시간 초과 뒤 void 커밋 후 늦게 제출 · unknown 재발송 겹침(직원 알림 부류 · 2R 부터 매 라운드) · 왜 반복됐나 = 배달 계약을 적지 않고 라운드마다 창 하나씩 좁힘. SMTP 는 취소 · 확정이 안 되어 「void 뒤 절대 안 옴」 · 「정확히 한 번」은 만들 수 없다 → 계약 = 적어도 한 번 · 늦게 와도 링크가 지금 상태로 풀림 · 4R 잠금 삭제(§3-5 · D7). 늦게 · 겹쳐 오는 직원 메일 자체는 결함으로 받지 않음(고객 · 접수에 닿는 것 0) · 시도를 보내기 전에 기록해 호출 수 6 상한은 수용.
  - 경보 차례가 메일 차례를 막음 → 두 줄 따로 고름(§3-5) · 수용.
- 6R(needs-attention · 셋 판정 · 직원 알림 부류):
  - 메일 6번이 다 끝나도 직원에게 안 닿을 수 있음 · 왜 반복됐나 = 5R 계약에 「빠짐 0」만 쓰고 메일이 끝난 뒤의 길을 적지 않음 → 두 길 계약(메일 6번 → 운영 경보 · 경보 원장 넣힘 뒤에만 닫음 · 경보 글에 원본 찾는 법)(§3-5 · D7) · 수용.
  - 여섯째 시도 뒤 다음 시각 미정 → 계단 여섯째 = 2분(§3-5) · 수용.
  - 겹친 틱이 같은 줄을 두 번 시도 → 틱은 advisory lock 안이라 겹치지 않음(워커 1595 ~ 1597) · 불수용(이론 사례). 고른 attempts · next_at 을 UPDATE 조건에 넣는 것은 비용 0 이라 함께 둠.
- 7R(needs-attention · 1건 수용): 경보 문자가 세 건만 실어 넷째부터 원본을 못 찾음 → 경보는 길잡이 · 빠짐없는 목록은 슈퍼관리자 반려 · 오류 목록(held 포함 · 원장에서 바로 읽음)(§3-5 · §3-9 · §5).
- 8R(needs-attention · 둘 판정):
  - 경보 안내가 claim_exhausted 로 끝난 줄을 못 짚음(7R 과 같은 부류 · 둘째) · 왜 반복됐나 = 「직원이 볼 줄」을 원장 사유 이름 나열로 정함 · 사유는 기존 갈래도 정한다 → 표시를 알림 표에서 읽음(「직원 알림 못 감」 = gave_up 있음)(§3-5 · §3-9 · §5) · 수용.
  - 같은 날 같은 보낸 주소로 거른 줄이 200건을 넘으면 201번째를 못 찾음 · 불수용(이론 사례): 직원 처리가 필요한 줄은 잠긴 첨부 메일 중 알림이 끝내 못 간 것뿐이고, 200건 넘게 걸러지면 화면이 이미 「200건을 넘어 최근 200건만」을 띄운다(패널 238줄 · 기존 거르기 그대로). 목록 쪽 넘기기는 반려 · 오류 목록 전체의 기존 상한이라 추가 과제로 기록.
- 9R(needs-attention · 2건 수용):
  - 경보가 gave_up 보다 먼저 나가면 표시가 없음(8R 과 같은 부류 · 셋째) · 왜 반복됐나 = 표시를 마지막 상태(gave_up) 하나에 묶음 · 경보보다 먼저 커밋되는 사실(attempts 6)을 표시 조건에 넣음(§3-9 · §5).
  - 켜짐 SQL 이 표 없을 때 기존 목록까지 실패 → 켜짐 판정 = 두 표 준비 · 42P01 이면 꺼짐 SQL 로 다시(§5).
- 10R(needs-attention · 2건 반영):
  - 여섯째 메일이 나가는 중에도 「직원 알림 못 감」(9R 표시 부류 · 넷째) · 왜 반복됐나 = 표시를 중간 사실(attempts 수 · 마지막 상태)에서 끌어냄 → 「메일 길 끝남」을 상태 alerting 으로 따로 커밋하고 표시 = alerting · gave_up(§3-5 경보 차례 · §3-9 · §4 · §5) · 수용.
  - 42P01 다시 조회에서 42703 갈래 빠짐 · 새 표와 기존 회신 칸이 함께 되돌려지는 것은 이론 사례(회신 칸은 C130 부터 배포됨)지만, 다시 조회를 「오늘 함수 몸 그대로」로 정하면 비용 없이 닫혀 그 꼴로 적음(§5).
- 11R(needs-attention · 1건 수용): 시험 6 이 경보 원장 넣힘 실패 뒤 pending 을 기대함(10R 에서 alerting 을 넣고 시험 글을 안 고친 것) → 기대값 = alerting 유지 · 다음 틱은 메일 호출 0 · 경보 넣기만(§7 시험 6).
- 12R(approve · 지적 0): 시험 6 기대값이 §3-5 상태 전이와 맞음.

## 11. 구현 리뷰 이력(Codex 코드 · gpt-6.2-sol · high · 하위 에이전트 0 · 라운드마다 로그 대조)

- 1R(4건 수용): 같은 탭 다른 링크 = 토큰마다 화면 새로(key) · 직원 알림 = 메일 틱 밖 자기 주기(`runHoldNoticeTick`) · 보류 화면 암호 글자 · 경보 안내 찾는 길.
- 2R(4건 수용): 링크 알림 void = `voidLinkNotices` 한 함수(pending · alerting · gave_up) · 「받은 시각」 = 실제로는 처음 확인한 시각 → 이름 바꿈 · 원본 찾기 = 보낸 분 주소 · 가림 두 건.
- 3R(4건 수용 · 1건 불수용 = 경보 겹침 이론 사례): 제목 · 첨부 이름 후보를 되돌림(후보 = 본문만 · 40 상한 밀림 · 접수 이름 평문) · 본문 후보 = 라벨 자리마다(lookahead).
- 4R ~ 6R(가림 부류 · 1R #3 부터 다섯째): 왜 반복됐나 = 「고객 글 가운데 암호처럼 보이는 부분」을 글자 꼴로 짐작해 가림 → 꼴마다 새로 샘. 구조 = 짐작 삭제 · 보류 화면(보류 표 · 직원 메일 · 링크)에 고객 글 0(제목 NULL · 첨부 = 「첨부 N.확장자」).
- 6R ~ 7R: 5R 에 넣은 「연 암호를 접수 이름에서 지우기」가 시트 표기 · 200자 · 겹침 결함을 만듦 → 장치 삭제 · 계약 재정립: ⓐ 우리가 봉인한 값을 우리가 쓰는 글에 넣지 않음 ⓑ 암호를 아직 모르는 단계의 새 자리에 고객 글 0 ⓒ 보류 이력 반려 = 고객이 받았을 안내 그대로 직원에게(접수 원장 · 회신의 파일 이름 = 고객이 붙인 그대로 · 잠기지 않은 메일과 같음).
- 7R(1건 불수용 · 8R 에서 다시 안 나옴): 보류 후 반려 알림의 고객 파일 이름 = ⓒ 의 글 · 직원이 모든 잠긴 첨부를 직접 연 뒤에만 다시 처리(`submitUnlockPassword` allDone).
- 8R(1건 수용): 보류 후 반려 안내 20,000자 자름 삭제(직원 메일이 유일한 안내).
- 9R(approve · 지적 0).
- 10R(approve · 지적 0): 실 PG 도장 대조가 CT import 없는 DDL 칸 시험 파일을 「판정 불가」로 막아, 그 시험을 흐름 시험 파일(`agency-unlock-flow-1210.pg.test.ts`) 첫 describe 로 글자 그대로 옮김 · 운영 코드 변화 0.

