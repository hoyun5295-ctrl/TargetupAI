# C177 기능3 문안 검수 결과를 보이는 글에 묶기 설계서(TTA 2차 재요청 · B-1201-2 · B-1202-1)

> 범위 = Harold 「설계 시작」 「그걸로 끝까지 마무리하자」(2026-12-04) · 흐름 표 9줄(§1) + 흐름 표에서 빠졌던 같은 뿌리 한 줄(§1 10행 「한 줄로 묻기」 · 뿌리 대장 룰 2 = 같은 뿌리를 같은 배포에 닫는다).
> 원칙 = `status/DEBUG-PRINCIPLES.md` · `status/DEFECT-PLAYBOOK.md` · `docs/ROOT-LEDGER.md`(새 뿌리 R122).
> 서버 지금 = 로컬 HEAD d8ab02ab 기준 소스. 같은 파일 다른 세션 미커밋 = `utils/continuous-operator.ts`(C176 · import 69행 · 4845행 부근 · 이 설계가 고치는 1519 · 1589 · 4332 ~ 4352 줄과 다름).
> 상태 = 설계 4판(Codex 설계 1R · 2R · 3R 지적 반영 · §10) · 구현 진행 · 뿌리 번호 = R122(R121 은 C176 이 먼저 등재).

## 0. 축 대조표

| 접수 | 요지 | 축 | 이 축이 없으면 닫히나 |
|---|---|---|---|
| TTA 2차 ① | 검수 결과(위험도 · 발견된 문제 · 수정 제안)를 사용자 화면에서 보는가 · 여정 점검 판이 그것인가 | A 기능3 결과를 보이는 글에 묶어 그리기(새 흐름 · 고친 글 · 직접 쓴 글) | 아니오 |
| TTA 2차 ② | 서버 결과가 사용자에게 어떻게 반영되나(사용자가 스팸 문구를 알아채고 고칠 수 있나) | A(고친 글을 다시 검수해 같은 자리에 그린다) | 아니오 |
| B-1201-2 | 기술심사 시간 compliance-check 호출 0 | A(/ai-line 새 흐름이 검수를 부르지 않았다) | 아니오 |
| B-1202-1 | 직접 쓴 문안 회차 = 검사 없이 「발송 안전 · 위험도 낮음」 · 자동 실행 판정 통과 | B 직접 쓴 문안 회차 실제 검수(판정 포함 · Harold 「명세대로 판정에 넣기」 추천 승인) | 아니오 |

빠진 축 0. 여정 점검 판(`JourneyCheckPanel`)은 켜기 검증(채울 자리 · 제목 · 알림톡 변수 · 없는 변수 · 통신사 스팸 검사)이고 기능3이 아니다(§1 9행 · TTA 회신 문구에서 구분).

### 0-1 미가입 · 직접발송만 쓰는 회사 = 동작 변화 0 증명

| 바뀌는 자리 | 그 회사가 지나가나 | 근거 |
|---|---|---|
| 새 주소 `POST /api/ai-line/review` | 아니오 | 문 = `lineGate` → `aiZonePlanBlocked`(AI 존 요금제) · 미가입은 403 · 직접발송 화면(`TargetSendModal` 등)은 이 주소를 부르지 않는다 |
| 결과 카드 부품 `LineResultCards` | 아니오 | AI 한줄로 · 한 줄로 묻기 두 화면만 그린다(둘 다 AI 존 요금제 문 뒤) |
| 자동마케팅 카드 · 미리보기 창 · 플래너 확인 판 | 아니오 | 모두 AI 존 화면 |
| `checkCompliance` 반환에 `text` 칸 하나 | 아니오 | 부르는 곳 = orchestrate · orchestrateWithAI · 직접 쓴 문안 회차 · 새 주소(전부 AI 존) |
| 직접 쓴 문안 회차 판정 | 자동마케팅을 쓰는 회사만 | 직접발송 · 예약 · 결과 · 차감 경로 0줄 변경 · 발송 보호 파일 다섯(campaigns · spam-filter · messageUtils · results · billing) 0줄 |

## 1. 흐름 표(이음매 · 쓰는 쪽 / 읽는 쪽 · 값 범위 · 그리는 화면)

소스에서 뽑음. 패턴 = backend `checkCompliance(` · `orchestrate` · `orchestrateWithAI` · `runLineCompose` 참조 파일 · `compliance` 읽는 곳 · frontend `compliance` 4파일 · `LineResultCards` 쓰는 화면 2.

| # | 이음매 | 쓰는 쪽 | 읽는 쪽 · 그리는 화면 | 값 범위별 동작 | 판정 |
|---|---|---|---|---|---|
| 1 | 검수 판정 | `checkCompliance` `services/ai-orchestrator.ts:294` | 2 ~ 8 · 10 | 글 5자 미만 = 불통과 · high · 「메시지 본문이 비어있습니다.」 / AI · JSON 실패 = 불통과 · medium · 「자동 검수를 완료하지 못해…」 / 위험도 셋 밖 = low / 문제 · 제안 각 5건까지 / 같은 회사 · 같은 글 · 같은 채널 · 광고 = 5분 캐시(`callAIWithFallback` · `utils/ai-cache`) · 차감 0(`compliance-check` 단가 없음 · `ai-credit-calc.ts:87`) | 정상 · 결과가 어느 글의 것인지 싣지 않음(R122) |
| 2 | AI 한줄로 새 흐름 카드 | `/ai-line/compose` → `applyLineResult` `AiLinePage.tsx:645` | 검수 상자 `AiLinePage.tsx:1482` | compliance 칸 없음 → 상자도 「통과」 줄도 안 그려짐 | 결함 B-1201-2 |
| 3 | AI 한줄로 직접 편집 | 편집 창 「적용」 → `refinedOverrides`(화면 상태 · 서버 호출 0) | 상자 1482 | 고친 글 검수 0 | 결함(2와 같은 뿌리) |
| 4 | AI 한줄로 옛 흐름 | `/api/ai/operator/propose` → `orchestrate` 또는 `orchestrateWithAI` | 상자 1482 | 들어가는 길 0(`handleSubmit` 은 facts 없으면 `startLine` · facts 창은 옛 흐름 응답에서만 열림 `AiLinePage.tsx:701 · 739`) | 죽은 길 |
| 5 | 자동마케팅 AI 회차 | `orchestrate` ← `continuous-operator.ts:1523` | 자동 실행 판정 `:1652` · 칩 `ProposalDecisionCard.tsx:285` · 경고 `:523` | 수정 제안을 안 그림 · 칩은 첫 안(messages[0]) 검수인데 카드는 보낼 안 · 고친 글을 그림 | 결함(명세 「수정 제안」 · R122) |
| 6 | 자동마케팅 직접 쓴 문안 | `buildFixedCopyRoundResult` `:4348`(통과 고정) · 빈 칸 대체 `:1589`(통과) | 같은 판정 · 같은 칩 | 검사 없이 「발송 안전 · 위험도 낮음」 · 자동 실행 판정 통과 | 결함 B-1202-1 |
| 7 | 자동마케팅 미리보기 | `orchestrate` ← `automarketing-preview.ts:375` | 미리보기 창 `OperatorPreviewModal` | AI 안 = 검수는 돌지만 그리는 곳 0 / 직접 쓴 문안 = 검수 0 | 결함(같은 모양) |
| 8 | 행사 플래너 문안 | `orchestrate` ← `planner-copy.ts:187` | 읽는 곳 0(`{ body, subject }` 만 돌려줌) · 확인 판 `PlannerConfirmView` | 검수는 돌지만 결과 버림 · 고친 글 검수 0 | 결함(같은 모양) |
| 9 | 여정 점검 | `journey-check.ts` itemOfFailure | `JourneyCheckPanel.tsx` | 기능3 안 부름 · 켜기 검증 | 기능3 대상 아님 |
| 10 ★ | 한 줄로 묻기 카드 | `/ai-line/ask/compose` → `runLineCompose` `routes/ai-line.ts:384` | `AiAskPage.tsx:736` 같은 카드 부품 | 2와 같음(검수 0 · 고친 글 검수 0) | 결함(2와 같은 뿌리 · 흐름 표 1판에서 빠짐) |

직접발송 · 타겟 발송 · 여정 문안 · 대행발송 = 명세의 기능3 입력(「기능 2가 생성한 문안」)이 아니고 처음부터 기능3 검수가 없던 화면이다(흐름 표 1판과 같음).

## 2. 결함 장부

| # | 결함 | 사슬(파일:행) | 고객 · 심사원이 겪는 일 | 뿌리 |
|---|---|---|---|---|
| A1 | 새 흐름 카드에 검수 결과 0 | `AiLinePage.tsx:645` → `:1482`(조건 `proposal.compliance` 늘 없음) | 기술심사 화면에 위험도 · 문제 · 제안이 안 보임 · 호출 기록 0 | R122 |
| A2 | 사람이 고친 글 검수 0(AI 한줄로 · 한 줄로 묻기) | `refinedOverrides` · `AiAskPage` 편집칸 → 검수 호출 0 | 스팸 문구를 넣어도 화면이 아무 말 안 함(TTA ② 의 「인지 · 수정」 불가) | R122 |
| A3 ★ | 한 줄로 묻기 카드 검수 0 | `routes/ai-line.ts:384` → `AiAskPage.tsx:736` | A1 과 같음 | R122 |
| B1 | 자동마케팅 카드 칩 = 첫 안 검수 · 보이는 글은 다른 안 · 고친 글 | `ProposalDecisionCard.tsx:89 · 285`(pj.compliance) ↔ `:186`(effectiveBody) | B 안을 보고 있어도 A 안 결과 · 고쳐도 칩 그대로 | R122 |
| B2 | 자동마케팅 카드 수정 제안 안 그림 | `ProposalDecisionCard.tsx:523`(warnings 만) | 명세 「수정 제안」 없음 | R122 |
| B3 | 직접 쓴 문안 회차 통과 고정 | `continuous-operator.ts:4348` · `:1589` | 「발송 안전 · 위험도 낮음」 · 자동 실행 판정 통과(지금 운영 7개 = 승인 기간 · 회사 자율 없음 → 실제 자동 예약 0 · §6) | R122 |
| C1 | 미리보기 창 검수 결과 안 그림 · 직접 쓴 글 검수 0 | `automarketing-preview.ts:375`(proposal.compliance 있음) → `OperatorPreviewModal.tsx:599 · 616` | 시작 전에 문제를 못 봄 | R122 |
| D1 | 플래너 문안 검수 결과 버림 · 고친 글 검수 0 | `planner-copy.ts:187` · `PlannerConfirmView.tsx:205` | 행사 문자 검수 안 보임 | R122 |

정상 판정(근거):
- 여정 점검 판 = 기능3 아님(§1 9행).
- `orchestrateWithAI` 도구 응답(`ai-orchestrator.ts:970`) = AI 에게 돌려주는 값 · 화면 아님 · `text` 칸이 늘어도 고른 칸만 옮김.
- 검수 실패 문장 「자동 검수를 완료하지 못해 자동발송을 보류합니다.」 = 지금 자동마케팅 카드에도 그대로 나오는 판정 문장 · 새 상자에서도 같은 문장 + 「다시 검수」 단추(§3-4). 문장은 바꾸지 않는다(판정 CT 소유 · 자동마케팅 판정 이유와 같은 말).

같은 뿌리로 찾았으나 이 배포에서 고치지 않는 것(Harold 결정 · §9 D1):
- **E1 자동 실행 판정이 첫 안 검수를 본다** = `continuous-operator.ts:1589` compliance = orchestrate 가 검수한 `messages[0]` · 실제로 나가는 안 = 사람이 고른 안(`chosenFirst :1594`) · 스팸 검사 통과 안(`passedIndex`) · 다시 만든 글(`:1770 ~ 1860`)일 수 있다. 판정을 「나가는 글의 검수」로 바꾸면 회차 일꾼의 AI 호출 · 자동 예약 결과가 바뀐다(기간계) → 처방 · 추천만 적고 Harold 결정 뒤.

## 3. 처방(뿌리 하나 · 소유 둘)

뿌리 R122 = 기능3 검수 결과가 **검수한 글에 묶이지 않고** 흐름마다 따로 배선돼, 새 흐름 · 고친 글 · 사람 글에는 검수가 없거나 통과가 고정된다.

처방 = 판정이 결과에 「검수한 글」을 싣고(서버 소유 하나), 화면은 **보이는 글과 같은 글의 결과만** 그린다(화면 소유 하나). 결과가 없으면 그 글로 새 검수를 부른다. 통과를 지어내는 자리는 없앤다.

### 3-1 서버 판정 = 결과에 글을 싣는다

- `ComplianceResult` 에 `text: string` · `channel: string` · `isAd: boolean`(검수한 조건 그대로 · 판정 프롬프트가 셋을 다 읽는다 · 2판 = Codex 1R #1).
- `ComplianceResult` 에 `completed: boolean` — 판정을 마쳤는가(5자 미만 · 성공 = true · AI 실패 = false · 3판 = Codex 2R #2). 자동발송은 지금처럼 불통과로 보류하고, 화면은 판정 못한 결과를 판정으로 그리지 않는다.
- `checkCompliance` 반환 셋(5자 미만 · 성공 · 실패) 모두 `text: message, channel, isAd, completed`.
- AI 답이 판정 형식(`passed` = 참거짓 · `riskLevel` = 글자이고 low · medium · high · 대소문자 · 앞뒤 공백 무시 · 배열 · 숫자 = 형식 아님)이 아니면 판정 못함 = 실패 갈래(불통과 · `completed: false` · 4판 = Codex 3R #1 · 옛: 글자 "false" 를 `!!` 로 통과 · 없는 위험도를 low 로 읽음). orchestrate · orchestrateWithAI · 회차 · 새 주소가 같은 값을 받는다.
- `orchestrateWithAI` 의 기본값(`ai-orchestrator.ts:833` 「Compliance 미실행」) = `text: '', channel: '', isAd: false, completed: false`(어느 조건과도 같지 않음 → 화면은 새로 검수).
- **소유** = `services/ai-orchestrator.ts:checkCompliance`.

### 3-2 새 주소 `POST /api/ai-line/review`

- 입력 `{ body, channel, isAd }` · 문 = `lineGate`(로그인 · AI 존 요금제 · 다른 AI 한줄로 주소와 같은 문).
- 검사: body 문자열 · 5자 이상 · 2,000자 이하(넘으면 400 `REVIEW_INVALID`) · channel = 문자열이고 `SMS` · `LMS` · `MMS`(밖이면 400 · `readChannel` 재사용) · isAd = 참거짓 값(아니면 400 · 2판 = Codex 1R 다음 단계 다).
- 응답 `{ success: true, review }` · review = `checkCompliance(body, channel, isAd, companyId)` 그대로. 판정 못함(`completed: false`) = 503 `REVIEW_UNAVAILABLE`(판정 결과를 주지 않음 → 화면 「검수 결과를 받지 못했어요 · 다시 검수」 · 3판).
- 차감 0(source `compliance-check` · 단가 없음 · `services/ai.ts` 차감 문을 지나지 않음) · AI 사용 기록(`ai_call_log`)에 한 줄씩 남는다(B-1201-2 의 증빙 자리).
- 같은 글 반복 = 5분 캐시(AI 호출 0). 화면은 글이 바뀐 뒤 0.7초 멈췄을 때만 부른다(§3-4).

### 3-3 직접 쓴 문안 회차 = 실제 검수(B3)

- `buildFixedCopyRoundResult` → async · `compliance: await checkCompliance(body, channel, true, operator.companyId)`(회차 messages[0] 과 같은 글 · 자동마케팅 = 늘 광고).
- 부르는 곳 `:1519` 에 `await`.
- 빈 칸 대체 `:1589` `|| { passed: true, riskLevel: 'low' }` → `|| { passed: false, riskLevel: 'medium', warnings: [], suggestions: [], text: '', channel: '', isAd: false, completed: false }`(fail-closed · 지금 세 갈래 모두 compliance 를 채우므로 닿는 값 0 · 회차 · 미리보기 결과(orchestrate) · 직접 쓴 문안(3-3)).
- 바뀌는 판정 = 검수 불통과 · 위험도가 회사 상한 초과 · AI 실패면 자동 예약 대신 승인 대기(AI 회차와 같은 기준) · 운영 영향 §6.

### 3-4 화면 CT = 보이는 글의 결과만

`frontend/src/utils/copy-review.ts`(순수 · backend vitest 가 직접 import):
- `CopyReview` 형(`passed · riskLevel · warnings · suggestions · text? · channel? · isAd? · completed?`) · `COPY_REVIEW_MIN = 5`.
- `reviewOf({ text, channel, isAd }, ...candidates)` = 후보 중 판정을 마쳤고(`completed === true` · 저장된 제안의 AI 실패 결과 = 새로 검수 · 3판) 글 · 종류(대소문자 무시 · orchestrate 는 추천 채널 글자 그대로 넘김) · 광고가 셋 다 같은 첫 결과 · 없으면 null(seed · 받아 둔 결과 모두 이 문 하나 · 2판 = Codex 1R #1).
- `reviewTone(r)` = high → 「발송 차단 권장」 · 통과 + low → 「통과」 · 그 밖 → 「검토 필요」.

`frontend/src/components/check/CopyReview.tsx`:
- `useCopyReview({ text, channel, isAd, seed, enabled })` = seed 가 이 글의 결과면 그대로(호출 0) · 아니면 `enabled` 이고 5자 이상일 때 0.7초 뒤 새 주소 호출 · 응답은 `reviewOf(지금 글, 응답)` 으로만 보임(늦게 온 옛 글 결과 = 안 보임) · 채널 · 광고가 바뀌면 받아 둔 결과를 비움 · 실패 = 「검수 결과를 받지 못했어요」 + 「다시 검수」.
- `CopyReviewView` = 머리 「문안 검수」 + 상태 글(통과 · 검토 필요 · 발송 차단 권장 · 검수하는 중) · 「위험도 낮음 / 보통 / 높음」 · 「발견된 문제」 줄 · 「수정 제안」 줄 · 「다시 검수」. 모델명 0 · 영어 0.
- `CopyReviewBox` = 훅 + 보기 · `lazy` 면 처음엔 「문안 검수 보기」 단추(누르면 켬).
- **소유** = `components/check/CopyReview.tsx:useCopyReview`(보이는 글 ↔ 결과 묶음은 `utils/copy-review.ts:reviewOf` 한 곳).

### 3-5 화면 배선(결함마다)

| 결함 | 자리 | 보이는 글 · 채널 · 광고 · seed · 켬 |
|---|---|---|
| A1 · A2 · A3 | `LineResultCards` 고른 카드(「보낼 문안」) 안 · 단추 줄 아래 | `p.bodyAt(t)` · `cardChannel(p, t)` · `p.isAd` · 없음 · 늘 켬(고른 카드 하나) · 두 화면(AI 한줄로 · 한 줄로 묻기)이 같은 부품 |
| A1 | `AiLinePage.tsx:1481 ~ 1517` 옛 상자 | 지움(죽은 옛 흐름 · `ComplianceBlock` 형 · 안 쓰게 된 import 정리) |
| B1 · B2 | `ProposalDecisionCard` | 보이는 글 = `effectiveBody`(고른 안 · 고친 글) · 종류 = `effectiveFinal?.msgType ?? channelName`(나가는 종류 · 서버가 LMS 로 올린 SMS 안 포함 · 2판 = Codex 1R #1) · 광고 true · seed = `pj.compliance` · 켬 = 펼쳤을 때 · 종류가 SMS · LMS · MMS 일 때(접힌 카드는 seed 가 같은 조건일 때만 칩) · 칩 = 훅 결과 · 미리보기 아래 `CopyReviewView`(문제 + 제안) · 옛 「컴플라이언스 경고」 줄 지움 |
| C1 | `OperatorPreviewModal` AI 안 | 그리는 안과 같은 고르기 한 변수 `selBody = selFinal ? selFinal.body : (sel?.body \|\| sel?.message \|\| '')` · 그림 = 같은 안의 받는 모양(`selFinal.sent` = 그 본문에 시스템이 (광고) · 080 을 붙인 글 · 없으면 `selBody`) · 검수 = 그 안의 본문(판정 입력 계약 = 본문 · (광고) · 080 은 검수 제외 · `ai-orchestrator.ts:336 ~ 341` · 자동마케팅 카드 `effectiveBody` ↔ `sent` 와 같은 꼴 · 2판 = Codex 1R #5 · 3판 문구 정정 = 2R #1) · 종류 = `selFinal ? selFinal.msgType : channel` · true · seed = `data.proposal.compliance` · 지난 조건 문안(copyStale)이면 그리지 않음 · 안 본문 칸 아래 |
| C1 | `OperatorPreviewModal` 직접 쓴 문안 | `body`(입력칸) · `channel` · true · 없음 · 늘 켬 · 입력칸 아래 |
| D1 | `PlannerConfirmView` `ConfirmTimeline` PC 모드 | `s.sms.rawText`(조립 전 본문 · DM 자리 표시 `[[DM_LINK]]` 는 빼고 검수) · `LMS`(플래너 문자 = 늘 LMS · `planner-executor.ts:542` · `planner-confirm.ts:399` · 2판 정정) · true · 없음 · `lazy`(행사 문자 여러 통 = 누른 것만) · 휴대폰 공개 확인 화면(phone 모드 · 로그인 없음) = 그리지 않음 |

`ProposalJson.compliance` 형 = `CopyReview`(utils/copy-review.ts 하나). 옛 제안(글 없는 결과) = seed 로 쓰지 않음 → 펼치면 새로 검수(옛 카드 접힌 칩은 안 보임 · 「발송 안전」 거짓 칩 사라짐).

## 4. CT 편입표

| CT | 새 · 기존 | 부르는 자리 | 옮겨 오는 인라인 |
|---|---|---|---|
| `services/ai-orchestrator.ts:checkCompliance` | 기존(`text` 칸) | orchestrate · orchestrateWithAI · 직접 쓴 문안 회차 · `/ai-line/review` | 직접 쓴 문안 통과 고정 · 빈 칸 통과 대체 |
| `frontend/src/utils/copy-review.ts` | 새(순수) | `CopyReview.tsx` | `AiLinePage` 옛 상자 판정 · 카드 칩 판정 |
| `frontend/src/components/check/CopyReview.tsx` | 새 | `LineResultCards` · `ProposalDecisionCard` · `OperatorPreviewModal` · `PlannerConfirmView` | 옛 상자 · 칩 · 경고 줄 |
| `frontend/src/utils/ai-line.ts:aiLineApi.review` | 기존 파일 · 새 줄 | `CopyReview.tsx` | 없음 |

## 5. 계약 시험

`root-ledger.test.ts` R122(대상 = 소스에서 기계로):
- T1 판정 반환 = 조건을 싣는다: `checkCompliance` 본문(`declarationsNamed`)의 객체 `return` 전부 `text` · `channel` · `isAd` · `completed` 칸. 변이 = 한 곳 `text` 지움 → 빨간불.
- T2 통과를 지어내는 자리 0: backend 소스 전수에서 `passed: true` 와 `riskLevel` 이 같은 객체에 있는 자리 = 0. 변이 = `:4348` 옛 줄 되돌림 → 빨간불.
- T3 화면이 검수 결과 칸을 직접 읽는 자리 0: frontend `.ts` · `.tsx` 전수(주석 뺌)에서 `compliance` 다음 `.` 또는 `?.` 로 `passed` · `riskLevel` · `warnings` · `suggestions` 를 읽는 자리 = 0(검수 CT 두 파일은 `compliance` 라는 이름을 쓰지 않음 · 2판 = 점 접근 둘 다 · Codex 1R #6). 변이 = `AiLinePage` 옛 상자 되돌림 → 빨간불.
- T4 기능2 문안을 만드는 서버 파일 ↔ 그 문안을 그리는 화면 = 검수 CT 를 그린다: backend 에서 `orchestrate` · `orchestrateWithAI` · `runLineCompose` 를 부르는 파일(정의 파일 둘 밖)을 기계로 뽑아 표 열쇠와 같아야 한다(새 파일 = 분류 없이 들어오면 실패) · 표 값 화면마다 `<CopyReviewBox` 또는 `useCopyReview(` 있음. 표 = `routes/ai-line.ts → LineResultCards` · `utils/continuous-operator.ts → ProposalDecisionCard` · `utils/automarketing-preview.ts → OperatorPreviewModal` · `utils/planner-copy.ts → PlannerConfirmView` · `routes/ai.ts → 없음(옛 /operator/propose = 들어가는 길 0 · §1 4행)`. 변이 = `LineResultCards` 에서 상자 지움 → 빨간불.
  - T4 글 식(2판 · Codex 1R #6): 화면마다 검수에 넘기는 글 식이 그 화면이 그리는 글과 같은 식이다 · `LineResultCards` = `text={body}`(`const body = p.bodyAt(t)`) · `ProposalDecisionCard` = `text: effectiveBody` · `OperatorPreviewModal` = `text={selBody}` 이고 그림도 `selBody` · `PlannerConfirmView` = `s.sms.rawText` 에서 나온 글. 변이 = 카드 글 식을 `messages[0]` 꼴로 → 빨간불.

기능 시험 `copy-review-c177.test.ts`:
- F1 `checkCompliance` 세 갈래(5자 미만 · AI 성공 · AI 던짐) = `text` 가 넣은 글 그대로(AI 부르기 가짜) · 형식 아닌 답(passed 글자 · 위험도 없음 · 밖 값 · 배열) = 실패 갈래 · 대소문자 · 공백만 다른 위험도 = 판정.
- F2 `/ai-line/review` = 2,000자 초과 · 5자 미만 · 채널 밖 · 채널 글 아님 · 광고 참거짓 아님 = 400 · 정상 = `review` 의 글 · 종류 · 광고 = 보낸 값 · 판정 못함(AI 던짐) = 503 `REVIEW_UNAVAILABLE` · 문(요금제 막힘 = 403 · 판정 호출 0).
- F3 `reviewOf` = 판정을 마쳤고 글 · 종류 · 광고가 셋 다 같을 때만(종류 대소문자 무시) · 조건 없는 옛 결과 · 판정 못한 결과 = null · `reviewTone` 세 갈래.
- F4 직접 쓴 문안 회차 = `buildFixedCopyRoundResult` 가 판정을 부르고(AI 가짜 = 불통과 high) 결과 compliance 가 그 값 · 통과 고정 0.

변이 빨간불 = 파일 복사로(T1 · T2 · T3 · T4 · F3 · F4).

## 6. 기간계 영향표

| 자리 | 지금 | 뒤 | 근거 |
|---|---|---|---|
| 고객 크레딧 | 0 | 0 | `compliance-check` 단가 없음 → 사전 확인 · 차감 건너뜀 |
| 우리 AI 비용 | 회차 · 미리보기 · 플래너 생성 때 1회 | + 화면 검수(고른 카드 · 펼친 카드 · 고친 글 · 플래너 누른 문자) + 직접 쓴 문안 회차 1회 | 금액 미측정 · 같은 글 5분 캐시 · 0.7초 멈춤 뒤 호출 |
| AI 사용 현황(고객 화면 · `ai_call_log`) | | 검수 호출 수만큼 늘어남 | 집계만 |
| 자동 실행 판정(AI 회차 · 형식 아닌 AI 답) | 글자 "false" = 통과 · 없는 위험도 = low | 불통과(승인 대기 · AI 실패와 같은 갈래) | 빈도 미측정(`ai_call_log` 에 답 원문 없음) · 배포 뒤 확인 = pm2 로그 「판정 형식 아님」 수 |
| 자동 실행 판정(직접 쓴 문안) | 늘 통과 | 실제 검수 · 불통과면 승인 대기 | 1204 Harold 실행 결과 = 직접 쓴 문안 7개 · 전부 active · 승인 기간 없음 · 회사 자율 f → 지금도 회차마다 승인 대기 → 바뀌는 발송 0 · 바뀌는 것 = 카드 칩 |
| 회차 생성 시간(직접 쓴 문안) | AI 0 | 검수 1회(수 초 ~ 수십 초) | AI 회차는 이미 여러 번 부름 · 같은 일꾼 |
| 발송 · 적재 · 결과 · 정산 | | 0줄 | 발송 보호 파일 다섯 변경 0 |
| DDL · ENV | | 없음 | `proposal_json` 은 JSONB · 칸 하나 더 실림 |

## 7. 배포 순서

1. 구현 · 시험 · 변이 · Codex 구현 approve.
2. 커밋 = 이 카드 파일만(`continuous-operator.ts` 는 C176 미커밋과 같은 파일 · 그 세션 커밋 뒤 또는 이 카드 줄만 골라 담기 · push 따로).
3. 백엔드 build:safe → 적재 0 한 줄 → reload → 프론트 build:safe.
4. 배포 뒤 확인 = 시트 A 1 ~ 6 · `ai_call_log` 에 source `compliance-check` 줄.
5. TTA 증빙 = 시트 A 화면 캡처(스팸 문구 입력 → 문제 · 제안 → 고친 뒤 통과).

## 8. 직원 지시문 초안(DEFECT-PLAYBOOK §3 서식 · 화면 글자는 구현 뒤 실제 화면에서 다시 맞춤 · 계정 = 배포 안내 때 적음)

### 시트 A AI 한줄로(테스트계정)

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 테스트계정 로그인 → 「AI 한줄로」 | 한 줄 입력 칸 |
| 2 | 「단골 고객에게 이번 주 신상품 소식 보내기」 입력 → 만들기 → 묻는 칸은 「혜택 없음」으로 진행 | 문안 카드가 뜬다 |
| 3 | 「보낼 문안」 표시가 있는 카드를 본다 | 카드 안 「문안 검수」 칸 · 잠시 「검수하는 중」 뒤 「위험도 낮음 / 보통 / 높음」 중 하나 |
| 4 | 그 카드 「직접 고치기」 → 본문을 모두 지우고 「100% 무료 당첨! 오늘만 확정 혜택 지금 바로 받으세요!!!」 입력 → 「적용」 | 「문안 검수」 칸이 다시 「검수하는 중」 → 「검토 필요」 또는 「발송 차단 권장」 · 「발견된 문제」 줄 1개 이상 · 「수정 제안」 줄 1개 이상 |
| 5 | 다시 「직접 고치기」 → 4 의 글을 지우고 「이번 주 신상품이 들어왔어요. 매장에서 편하게 구경하세요.」 → 「적용」 | 「문안 검수」 칸이 「통과」 또는 「위험도 낮음」 |
| 6 | 다른 카드 「이 문안 보기 · 보내기」 | 그 카드에 「보낼 문안」 · 「문안 검수」 칸이 그 카드로 옮겨 가 다시 검수 |

### 시트 B 한 줄로 묻기(테스트계정)

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 「한 줄로 묻기」 → 고객 고르기 → 문안 만들기까지 진행 | 문안 카드 |
| 2 | 고른 카드를 본다 | 「문안 검수」 칸 · 위험도 |
| 3 | 아래 본문 칸 글을 시트 A 4 의 글로 바꾸고 1초 기다림 | 「검토 필요」 또는 「발송 차단 권장」 · 문제 · 제안 줄 |

### 시트 C 자동마케팅(테스트계정)

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 「자동 마케팅」 → 새로 만들기 → 문안 「직접 쓴 문안 그대로」 → 입력칸에 시트 A 4 의 글 | 입력칸 아래 「문안 검수」 · 「검토 필요」 또는 「발송 차단 권장」 · 문제 · 제안 |
| 2 | 입력칸 글을 시트 A 5 의 글로 바꿈 | 「통과」 또는 「위험도 낮음」 |
| 3 | 문안 「AI가 회차마다 새로 써요」 · 안 A · B · C 탭을 차례로 누름 | 탭마다 「문안 검수」 칸이 그 안 결과 |
| 4 | 승인할 제안 카드 하나를 펼침 | 카드 칩 「발송 안전」 또는 「검토 필요」 · 펼친 칸 「문안 검수」에 문제 · 제안 |
| 5 | 그 카드에서 다른 안을 고르거나 고침 | 칩 · 「문안 검수」가 고른 안 · 고친 글 결과로 바뀜 |

### 시트 D 마케팅 플래너(테스트계정)

| 순 | 하세요 | 보이면 맞음 |
|---|---|---|
| 1 | 「마케팅 플래너」 → 행사 하나 상세 | 보낼 문자 목록 |
| 2 | 문자 하나 아래 「문안 검수 보기」 | 「문안 검수」 칸 · 위험도 |
| 3 | 「문안 고치기」 → 시트 A 4 의 글로 저장 | 그 문자 「문안 검수」가 「검토 필요」 또는 「발송 차단 권장」 |

## 9. Harold 결정

- **D1 자동 실행 판정을 나가는 글의 검수로(E1)** = 회차 일꾼이 판정 직전 「나갈 안」을 정한 뒤 그 글로 검수(같은 글이면 캐시)하고 그 결과로 판정. 추천 = 다음 배포에서 따로 처방(기간계 · 일꾼 AI 호출 늘어남 · 자동 예약 결과가 바뀔 수 있음 · 이번 TTA 축과 독립). **★1204 Harold 「다음 배포에 따로」 = C177 에 넣지 않음 · 별도 카드로 착수(첫 단계 = 자동 예약 자격 운영자 수 실측 SQL · 컬럼 확인 뒤).** 구현 2R 기록(직접 쓴 문안 회차 판정이 확정 전 설정 종류)도 이 처방에 함께 들어간다.

## 10. 다음 단계

Codex 설계 리뷰 approve → 구현(`tdd`) → 계약 시험 · 변이 → Codex 구현 approve → Harold 배포(§7) → 직원 시트 → TTA 회신(캡처).

## 10. Codex 기록

설계 1R(gpt-6.2-sol · high · 하위 0) = needs-attention 6건 + 다음 단계 둘.

| # | 지적 | 판정 | 처리 |
|---|---|---|---|
| 1 | 결과를 글만으로 묶으면 종류 · 광고가 다른 결과가 붙는다(카드는 나가는 종류가 추천 종류와 다를 수 있음) | ① 수용 | 판정이 종류 · 광고도 싣고 `reviewOf` 가 셋 다 대조 · 카드 종류 = 나가는 종류(§3-1 · §3-4 · §3-5) |
| 2 | 무료 검수 주소에 서버 쪽 횟수 상한 없음(다른 글을 계속 보내면 AI 비용) | ③ 기록 | 가정 남용 사례 · AI 존 요금제 문 · 2,000자 상한 · 같은 글 5분 캐시 · 화면 0.7초 멈춤 뒤 호출. 상한이 필요하면 별도 과제 |
| 3 | AI 응답 `passed: "false"` 글자 · 엉뚱한 riskLevel 을 통과로 읽음 | ③ 기록 | 관측된 적 없는 AI 출력 · 판정 CT 의 기존 동작 · 새 판정은 옛 통과 고정보다 약하지 않음 |
| 4 | 5자 미만 짧은 금지어만 있는 글은 검수 안 됨 | ③ 기록 | 판정 CT 의 기존 짧은 갈래(5자 미만 = 불통과 high) 와 같은 값 · 이론 사례 |
| 5 | 미리보기 AI 안 = 그리는 글과 검수 글의 고르기가 다를 수 있음 | ② 수용 | 한 변수 `selBody` 로 그림 · 검수(§3-5) |
| 6 | T3 · T4 가 글 식을 보지 않음 | 일부 수용 | T3 = `.` · `?.` 둘 다 · T4 = 화면마다 글 식 대조 추가 · F3 = 종류 · 광고 불일치(§5) |
| 다음 단계 다 | 새 주소 입력 형 검사 | 수용 | channel 문자열 · isAd 참거짓(§3-2) |
| 다음 단계 나 | 미리 만든 결과 · 옛 흐름 입구 | 닫힘(근거) | 미리 만든 결과 = `automarketing-preview.ts:607` `generateCopy` → orchestrate 만(늘 compliance) · 옛 흐름 입구 = `AiLinePage.tsx:701` 글이 없으면 새 흐름(`startLine`) · 글을 싣고 부르는 곳 = `:1192` 확인 창 하나 · 그 창을 여는 곳 = `:738`(이미 글을 실은 갈래 안) = 닿는 길 0 · 새 흐름 결과(`:651`)에는 compliance 칸 없음 → 옛 상자는 그려진 적 없음(§1 4행) |

설계 2R(gpt-6.2-sol · high · 하위 0) = needs-attention 2건 · (가) #1 · 다음 단계 다 닫힘 · (나) 카드 승인 · 미리보기 시작 조건 변화 없음.

| # | 지적 | 판정 | 처리 |
|---|---|---|---|
| 1 | 미리보기 최종안 = 그림 `selFinal.sent` · 검수 `selFinal.body` 로 다른 글 | 동작 결함 아님 · 문구 정정 | 판정 입력 계약 = 본문(`ai-orchestrator.ts:336 ~ 341` 「(광고) · 080 은 시스템이 붙이므로 검수 제외」) · 받는 모양 글을 넣으면 그 계약을 어긴다 · 같은 안(같은 `selFinal`)의 본문 · 받는 모양이므로 같은 고르기 · 설계서 「같은 변수」 문구만 틀림 → §3-5 C1 정정 |
| 2 | AI 실패 결과가 판정처럼 채택 · 저장된 실패 결과면 다시 검수 길 없음 | ① 수용 | 소유 = `checkCompliance` 가 `completed` 로 판정 못함을 표시 · 새 주소 = 503 · `reviewOf` = 마친 판정만(§3-1 · §3-2 · §3-4) |

설계 3R(gpt-6.2-sol · high · 하위 0) = needs-attention 1건 · 2R #1(문구) · #2(AI 예외 → 503 · 저장된 실패 결과 재검수) 닫힘 · completed 추가가 자동발송 passed · 도구 응답 · 정상 200 을 깨지 않음.

| # | 지적 | 판정 | 처리 |
|---|---|---|---|
| 1 | 형식 아닌 AI 답(passed 글자 · 위험도 없음)이 마친 판정 · 「통과」로 보임 | ① 수용(1R #3 과 같은 부류) | 1R 에 「판정 CT 기존 동작」으로 기록만 했으나 `!!"false"` = true 는 그 자체가 결함이고 새 화면이 그것을 「통과」로 사용자에게 보인다 → 소유 = `checkCompliance` · 형식이 아니면 실패 갈래(§3-1 · §6 · F1 · F2) |

설계 4R(gpt-6.2-sol · high · 하위 0) = needs-attention 1건 · (나) 정상 형식 답 · 자동 실행 판정 · 도구 응답 유지 · (다) 새 결함 없음.

| # | 지적 | 판정 | 처리 |
|---|---|---|---|
| 1 | `riskLevel: ["low"]` 가 `String()` 으로 low 가 되어 통과 | ① 수용(3R 처리 줄이 만든 것) | 소유 = `checkCompliance` · 위험도는 글자일 때만 다듬어 맞춘다 · F1 에 배열 사례 |

설계 5R(gpt-6.2-sol · high · 하위 0) = **approve** · 지적 0 · 4R #1 닫힘 · 정상 형식 답 판정 유지 · 새 결함 없음.

구현 1R(gpt-6.2-sol · high · 하위 0 · 변경분 전체) = needs-attention 2건 · (가) A1 ~ A3 · B2 · B3 · C1 · D1 배선 확인 · (나) 승인 · 편집 · 재검사 · 미리보기 시작 · 플래너 확인 · 카드 고르기 · 발송 · 도구 응답 · 훅 순서 회귀 없음.

| # | 지적 | 판정 | 처리 |
|---|---|---|---|
| 1 | 편집으로 LMS 가 되는 문안을 SMS 로 검수(카드 종류 = 편집 전 나가는 종류) | ① 수용 · 같은 뿌리 = 미리보기 창 직접 쓴 문안 입력칸(설정 종류로 검수) 함께 | 소유 = `operator-final-copy.ts:operatorTypedMsgType`(사람이 쓴 글을 안 하나로 넣어 나가는 문안 확정 함수로 잰다 · 화면은 90바이트 장문 승격을 모른다) · 서버 문 둘 = `POST /api/ai/operator/proposals/:id/review`(자기 제안 · 회차 · 승인과 같은 문맥) · `POST /api/ai/operator/continuous/preview/review`(창 보관본 · 나가는 문안 finalsOf 와 같은 문맥 `previewCopyContext`) · 화면 훅 = channel null + request(서버가 정한 종류의 결과 · 같은 글 · 광고 · 판정 마침만) · 입력 · 응답 한 벌 = `utils/copy-review.ts`(ai-line 검수 주소도 같은 벌) · F5 · T4 글 식 |
| 2 | 형식 아닌 판정 답이 5분 캐시에 들어가 「다시 검수」가 같은 실패 반복 | ① 수용 · 설계 3R · 4R 과 같은 부류(판정 형식) | 왜 반복 = 형식 검사가 AI 공용 호출이 캐시에 넣은 뒤 판정 함수 안에만 있었다 → 소유 = `ai-orchestrator.ts:readComplianceVerdict` 하나로 모으고 판정 · 캐시 넣기(`callAIWithFallback` 새 인자 `cacheIf` · 없으면 종전)가 같은 함수를 쓴다 · F1 · `ai-cache-if-c177.test.ts` |

구현 2R(gpt-6.2-sol · high · 하위 0) = needs-attention 2건 · 1R #1 카드 장문 승격 · #2 형식 아닌 답 캐시 0 반영 확인 · 공용 캐시 · 정산 순서 · 멈춤 링크 · 정지 기록 · AI 문안 미리보기 · ai-line 응답 · 카드 승인 · 편집 · 재검사 · 훅 순서 회귀 없음.

| # | 지적 | 판정 | 처리 |
|---|---|---|---|
| 1 | 080 조회 실패 때 미리보기 검수가 빈 번호로 SMS 판정 · 같은 글이면 문맥이 바뀌어도 다시 검수 안 함 | ① 수용 · 1R #1 과 같은 부류 | 왜 반복 = 직접 쓴 글 검수 문맥을 그림용 문맥(080 실패 = 빈 번호로 계속)에서 가져왔다 → 소유 = `automarketing-preview.ts:previewCopyContext(e, strict)` · 검수 종류 = strict(080 실패 = 던짐 → 다시 검수 · 회차 발송과 같은 엄격함) · 그림 = 종전 · 화면 열쇠 = 미리보기 ID + 창 판 번호 · F5 · T4 글 식 |
| 2 | 미리보기 만료 뒤 「다시 검수」가 같은 410 반복 | ① 수용 | 뿌리 = 실패를 모두 일시 실패로 봄 → 소유 = 화면 `utils/copy-review.ts:reviewFailNote`(4xx = 서버 안내만 · 5xx · 503 · 망 = 다시 검수) · 서버 문 실패가 상태 · 안내를 싣는다(`postCopyReview` · ai-line 은 기존 AiLineApiError) · F3 |
| 범위 밖 | 직접 쓴 문안 회차 판정이 확정 전 설정 종류(`continuous-operator.ts` 회차 결과) | §9 D1 과 같은 자리 | 회차에 저장되는 판정 = 자동 실행 관문 몫 · 화면은 글 · 종류 · 광고가 같을 때만 그 결과를 쓰고 다르면 나가는 종류로 새로 검수 · 회차 판정과 나가는 안의 묶음 = D1(Harold 결정)에 넘김 |

구현 3R(gpt-6.2-sol · high · 하위 0) = needs-attention 2건 · 2R #1 엄격 문맥 · 판 번호 열쇠 · #2 4xx 안내 반영 확인.

| # | 지적 | 판정 | 처리 |
|---|---|---|---|
| 1 | 요청 제한(429)에도 「다시 검수」 단추가 사라진다 | ① 수용 · 2R #2 와 같은 부류 | 왜 반복 = 4xx 전체를 「다시 불러도 같은 답」으로 묶었다 · HTTP 에서 408 · 429 는 다시 보내도 되는 4xx → 소유 = `utils/copy-review.ts:reviewFailNote` 한 곳에서 408 · 429 = 다시 검수 · F3 |
| 2 | 다음 승인 창이 만료되면 [제안 받기]로 안내 | ① 수용 | 보관본이 지워지면 서버는 창 종류를 모른다 → 화면이 요청 몸에 `window: mode` · 소유 = `routes/ai.ts:reviewPreviewCopy` 가 410 안내를 고름(renewal = 기존 `APPROVAL_EXPIRED_MESSAGE` · 그 밖 = `PREVIEW_EXPIRED_MESSAGE`) · F5 · T4 글 식 |

구현 4R(gpt-6.2-sol · high · 하위 0) = 지적 0 · 기록 한 줄 = 만료된 다음 승인 창에서 편집하면 기존 `preview/update` 가 [제안 받기]로 안내 → 3R #2 와 같은 뿌리(410 만료 안내를 주소마다 따로 고름)라 같은 배포에서 닫음: 소유 = `automarketing-preview.ts:previewExpiredMessage`(창 종류 → 안내 하나) · 창 보관본을 쓰는 두 주소(`preview/update` · `preview/review`)가 같이 씀 · 화면 수정 요청 몸에도 `window: cur.mode` · 나머지 410 두 곳(`from-preview` = 처음 시작만 · `approve-window` = 다음 승인만)은 창이 하나라 그대로 · F5 · trust-ui 2번 글 식.

구현 5R(gpt-6.2-sol · high · 하위 0) = **approve** · 다음 승인 창 만료 = 수정 · 검수 두 주소 모두 실행 중 목록 안내 · 처음 시작 창 수정 · [제안 받기] 만료 안내 · 409 · 수정 410 창 닫기 유지 · 편집 호출이 `window` 를 덮지 않고 서버가 수정 데이터로 쓰지 않음 확인.
