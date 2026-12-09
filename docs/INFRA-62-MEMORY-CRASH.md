# .62 메모리 고장 · 점검 기록 (메모리크래시)

> **호출어** = **메모리크래시** / 메모리 크래시 / 메모리 고장 / 메모리 점검 / 62 메모리 / 불량 메모리 / DIMM / memtest (2026-11-02 Harold 「별도 문서로 정리해놔 · 메모리 점검내용 넣으라구 · 내가 메모리크래시라고 말하면 바로 호출되게」).
> **이 문서가 소유** = .62 메모리 고장의 사건 기록 · 점검 결과 · 불량 칸 찾는 시험 · 메모리 쪽 남은 일. 새 사실은 여기에 적고, 다른 문서에는 이 문서 링크만 둔다.
> **링크만(소유 아님)** = 서버 사양 · 운영 기록 = [SERVERS.md](../status/SERVERS.md) .62 · .57 이전 · 넥스서버 청구 결정 · 새 서버 기준 = [이전 설계서](2026-11-02-server-62-to-57-migration.md) §9 · 개별 결함 = [BUGS.md](../status/BUGS.md) B-1007-1 · B-1008-1 · B-1008-2 · B-1101-4 · B-1101-5.
> **부르면 읽는 순서** = §0 지금 → §8 남은 일 → 새 사건이면 §7 신호표로 확인하고 §2 표에 한 줄 더한다.

## §0 지금 (1102 저녁)

- ★1129 = 하나로호스팅 점검 결과 「이상 없음」(Harold 전달) · 같은 날 .57 에서 돌린 memtester(6 × 9G × 1회전)는 **실패 1**(Bit Flip · 한 칸에서 비트 둘 · §2 1129 줄) → 두 결과가 다르다 · 하나로호스팅 시험 방식 · 시간 = 미기록 · 다음 = 같은 시험을 한 번 더 돌려 다시 나는지(§8 3) → **2차(같은 날 · 6개 × 1회전) = 실패 0 · 6개 모두 `Done.`**(10:43 Harold root 출력 · §2 1129 2차 줄) = 1차의 Bit Flip 1건은 재현되지 않음 · 원인(장 · 칸 · 보드 · 일시 오류) = 미확정.
- ★1116 = 이전 끝(1114 전환 · IP 맞바꿈) → **고장 장비(HPE ProLiant DL20 Gen11 · S/N SGHD38FH9L)는 이제 58.227.193.57**(서비스 · 자동 시작 꺼진 채 보관) · 운영 = 새 장비 58.227.193.62. **1116 11:15:45 메모리 점검(하나로호스팅) 위해 종료**(Harold 실행 · 종료 직전 확인 = 주소 .57 · DMI HPE · DL20 Gen11 · SGHD38FH9L · 저장 netplan 주소 .57/25 하나 · cloud-init 네트워크 끔 = 다시 켜도 .57 · 운영과 충돌 없음 · 실행 기록 = [미러 런북](2026-11-11-server-62-to-57-mirror-runbook.md) §11 1116 11:1x). 시험 방식 · 결과 = 미기록 → 오면 §5 · §6.
- 메모리 고장 = **확정**(1026 memtester 실패 4 · §3). 불량 메모리 4장이 그대로 꽂힌 채 운영 중.
- 어느 장이 불량인지 = **미확정**. 빼 보지 않고 짚을 방법은 확인된 것이 없다(§4).
- 하나로호스팅이 메모리 전체 검사(1102 23:00 점검)를 거절 → 로그인 점검 안내 창 취소(0a780fa3 → 되돌림 daab49e1).
- 순서(Harold 1102): .57 이전을 최대한 빨리(「57번 최대한 빨리 처리할때까지 62번은 버티겠지」) → 이전 뒤 하나로호스팅에 메모리 시험 요청(「8~12시간 소요되어도 반씩만 빼서 … 2일에 나눠서」) → 넥스서버 부품 보증 청구. **시험 방식은 그때 정한다**(「아직 멀었으니 닥치면 얘기하자」 · 안 = §5).

## §1 서버 · 메모리 실물

| 항목 | 값 | 근거 |
|---|---|---|
| 서버 | HPE ProLiant DL20 Gen11 · SKU P65391-B21 · S/N SGHD38FH9L · Xeon 6325P 4코어/8스레드(Raptor Lake 계열) | 0922 DMI · 1026 |
| 메모리 | DDR5 16GB UDIMM 4장 · 칸 = PROC 1 DIMM 1~4 · 1랭크 · 정격 5600 · 동작 4000 MT/s | 1102 dmidecode(Harold root) |
| ECC | **모듈 폭 64비트 = ECC 비트 없는 일반 메모리** · 메모리 컨트롤러는 Multi-bit ECC 지원 → ECC 미동작 원인 = 비 ECC 메모리가 꽂혀 옴 | 1102 dmidecode |
| 제조사 · 부품 번호 | UNKNOWN · 없음 | 1102 dmidecode |
| 일련번호 | 00007839 · 00007930 · 00008295 · 00008417 (어느 칸 짝인지는 기록 없음 · dmidecode 원문의 Locator 줄로 확인) · ★1129 칸 = DIMM1 00008295 · DIMM2 00008417 · DIMM3 00007839 · DIMM4 00007930(1112 = DIMM1 00007839 · DIMM2 00007930 · DIMM3 00008295 · DIMM4 00008417 → 1·2 와 3·4 짝이 자리를 맞바꿈 · 하나로호스팅 점검 사이) | 1102 · 1112 · 1129 dmidecode |
| 구매 | 넥스서버 2/3 견적 435만 6천원(본체 + 16GB 2장 추가) · 정품 한 장 약 180만원이라 4장 모두 서드파티인 줄 알고 삼 | 이전 설계서 §9 |
| 디스크 · DB | TAMMUZ SATA SSD 1.9T 1장(미러 없음) · PG `data_checksums` off(페이지 손상을 DB 가 스스로 못 잡음) | SERVERS .62 · 크레딧 설계서 §2-2 |
| 시험 도구 | memtest86+ 7.00 · memtester 설치(1026 · GRUB 항목) · GRUB 메뉴 보이게 바꿈(1102 · `TIMEOUT_STYLE=menu` · `TIMEOUT=10` · 백업 `/etc/default/grub.bak-20261102`) · 기본 부팅 커널 = 6.8.0-147(지금은 142 로 도는 중 · 다음 부팅이 147 첫 부팅 · 문제 시 고급 옵션에서 142) | memory hanjul03 1026 · 1102 |

## §2 사건 기록 (날짜순)

1026 전 사건은 그때 「원인 미확정」으로 적혔다. 1026 확정 뒤 같은 계열로 본다(한 건 한 건을 메모리 탓으로 증명한 것은 아니다).

| 날짜 | 무엇 | 잡은 것 | 원문 |
|---|---|---|---|
| 08-16 | 프론트 빌드 네이티브 크래시 3번(Segfault 2 · V8 Sweeper Check failed 1) · 서비스 영향 0 | 빌드 출력 | SERVERS .62 「frontend 빌드 간헐 네이티브 크래시」 |
| 08-31 | QTmsg 6번 에이전트 JVM SIGSEGV · 721건 미발송 | `hs_err` 로그 | OPS 「실사고 기록(2026-08-31)」 |
| 09-24 | QTmsg 6번 JVM 크래시 두 번째(충돌 지점 · JVM 판 · 스레드가 첫 번째와 다름) · 2주 꺼진 채 알림 0 | 1007 재부팅 점검 | B-1007-1 · B-1008-1 ★1016 |
| 10-05~06 | PG TOAST 색인 손상(`cdp_webhook_deliveries`) → 03:00 백업 실패 · REINDEX · 손실 0 | 백업 실패 | SERVERS ★10-06 |
| 10-06~07 | PG 고객 표 본체 id 1비트 변형(0x97 → 0xd7) · 기본키 색인은 원값 → 이에스 분석 매일 실패(1101 발견 · 되돌림) | 외래키 오류 → 색인 조회 vs 순차 읽기 대조 | B-1101-5 |
| 10-07 | 재부팅 때 MySQL 이 종료 중 죽음(`free(): invalid size` · signal 6) | MySQL 로그 | SERVERS ★1007 |
| 10-08 | SMSQ_SEND_14 게스 캠페인 행 상태값 100 → 67108964(2^26 · 비트 하나) | 이상 상태값 | SERVERS ★1008 · B-1008-2 |
| 10-08 15:16 | 커널 `Bad page state`(프론트 빌드 node) → CPU#7 멈춤 → 새 로그인 · 새 프로세스 정지 → 업체 재부팅 · 유실 0 | 커널 로그 | B-1008-1 |
| 10-14 | SMSQ_SEND_15 캠페인 두 개에서 각 1행 본체 값 1비트 변형(인덱스는 원값 · 돈 영향 0 · 1101 발견) | 본체 vs 인덱스 대조 | B-1101-4 「피해 범위」 · 읽기 하한 설계서 §1 |
| 10-18 | SMSQ_SEND_14 캠페인(95,584행) 3행 저장 바이트 비트 변형(0x40 꺼짐 · 0x0C 꺼짐 · 0x01 켜짐 · 한 행은 글자 하나 바뀐 채 발송 · 1021 발견) | 오류 접수(hpio) → 같은 값을 쓴 행끼리 바이트 대조 | B-1008-1 ★1021 오후 |
| 10-20 발송분 | SMSQ_SEND_15 보조 인덱스가 본체와 어긋남(742행 중 274행만 읽힘 · 어긋난 때는 모름) → 잘못된 환불 12,097.8원 대기 → 막음(1101) | 환불 불변식 경보 | B-1101-4 |
| 10-24~25 | PG `cdp_webhook_deliveries` 1행 압축 데이터 손상(10-24 백업은 읽음 = 저장 뒤 깨짐) → 10-25 백업 실패 · 행 삭제(원본은 10-24 백업) | 백업 실패 | memory hanjul03 「1025 저녁」 |
| 10-25 | 비토 에이전트 05:18 SIGSEGV(재시작) · hanjul03 10:10 SIGSEGV 뒤 58분 멈춤 · 8,949건 적체 | 고객 접수 · 로그 | [감시 설계서](2026-10-25-agent-watchdog-design.md) |
| 10-26 | **memtester 로 메모리 고장 확정**(§3) | memtester | memory hanjul03 「1026」 |
| 11-02 11:01 | 비토 에이전트 hanjul02 SIGSEGV → 감시가 재시작 | 감시 | 감시 설계서 · memory hanjul03 「1102」 |
| 11-02 12:02 | 백엔드(Node) SIGSEGV → 같은 초 자동 재기동 · 걸린 캠페인 0 | pm2.log | SERVERS ★1102 |
| 11-02 | 서버 저장소 `.git` 객체 손상(손상 낱개 2 · 묶음 파일 3) → 같은 날 새 사본으로 교체 | `git pull` 의 gc 경고 → fsck | SERVERS ★1102 · LESSONS_DEPLOY 2026-11-02 |
| 11-10 22:46 | 백엔드 빌드 산출물 한 파일 손상 — `dist/routes/billing.js` 에 소스 원문 120줄(billing.ts 3619행 주석 ~ 파일 끝)이 끼어듦 · 같은 서버 · 같은 커밋 · tsc 5.9.3 재빌드는 정상 → 운영이 dist 를 직접 실행(1110~)해 22:47 재시작부터 부팅 실패 · 1111 08:38 까지 정지 | 부팅 SyntaxError → 깨진 판과 새 판 `diff -rq`(billing.js · billing.js.map 만 다름) | STATUS-FEED C124 · ROOT-LEDGER R88 |
| 11-11 09:05~09:23 | PG `customers_pkey` 2428번 페이지 16번 줄 길이 24 → 536(비트 하나 · 512) → 싱크 접수 `INSERT INTO customers` 가 건드릴 때마다 `PANIC: corrupted line pointer: offset = 7912, size = 536` 13번(마지막 09:29:37) · DB 자동 복구 반복 · 백엔드 재시작 14번(restarts 30 → 44) → 09:29:52 `REINDEX INDEX customers_pkey`(75MB → 51MB · amcheck 통과 · 고객 행 무변경 · 언제 깨졌는지는 모름) · 이후 PANIC 0. 같은 날 전체 점검(amcheck `bt_index_check` btree 1,100개 · `verify_heapam` 본체 전부)에서 더 나온 것 = 인덱스 4(`cdp_identity_links_company_id_source_external_id_key` · `cdp_webhook_deliveries_company_id_source_idempotency_key_key` · `idx_cdp_predictions_company_purchase` 항목 순서 어긋남 · `send_fatigue_daily_pkey` 상한 키 어긋남 · 정렬 규칙 버전은 2.41 = 2.41 로 같음) + 본체 2행 xmin 비트 하나(`purchases` (28090,40) 이웃 3,870,281 + 2^28 · `send_fatigue_daily` (20620,116) 이웃 47,673,505 + 2^30 · 삭제 표시 없는 정상 행인데 어떤 조회에도 안 보이던 상태) → 두 페이지 원본 저장(`~/pg-page-*-before.hex`) 뒤 `heap_force_freeze` 로 두 행 되살림 · 세 유일 키 중복 0 확인 · `REINDEX INDEX CONCURRENTLY` 4 → 재점검 btree bad 0 · 본체(시스템 · TOAST 포함) 0행 · 무효 인덱스 0. 값 안쪽(칸 내용)의 비트 변형은 이 점검이 잡지 못한다. | PG 기록 → pageinspect 로 인덱스 13개 줄 포인터 대조 | STATUS-FEED C124 |
| 11-09 03:19 ~ 11-10 21:33 | MySQL `[MY-011906] Database page corruption on disk or a failed file read` 6번 · **매번 다른 페이지**(space 129 = 87731 · 327951 · 297979 / space 130 = 59058 · 149926 · 106630 · 시각 KST 11-09 03:19 · 11-09 23:59 · 11-10 08:56 · 17:56 · 21:25 · 21:33) · 11-10 17:56 · 21:33 = signal 6(21:33 = assertion `buf0lru.cc:2091`) → 도커 재시작 정책이 되살림(RestartCount 9) · 그 뒤 1112 08:5x 까지 없음 · space 129 = `smsdb/SMSQ_SEND_14.ibd` · 130 = `smsdb/SMSQ_SEND_15.ibd` · **1112 .57 사본(07:04 ~ 07:26 복사) `innochecksum` 8.0.46 = 143 파일 모든 페이지 정상**(1바이트 바꾼 대조본은 `Fail: page 3 invalid` 로 잡음) → 디스크에 남은 손상 페이지 없음 = 읽는 순간 틀린 것과 같은 꼴 | `docker logs targetup-mysql` · .57 `innochecksum` (1112) | 이 표 1112 줄 |
| 11-12 00:23(발견 09:3x) | PG `idx_customers_phone`(phone 하나 · 109MB) 손상 = `bt_index_check(…, true)` → `posting list contains misplaced TID` · 같은 점검에서 `customers_company_id_phone_key` 정상 · 증상 = 메트로시티 싱크 고객 전체 동기화 묶음 241/274 에서 1건(뒷자리 7593) 매장 연결 실패 `null value in column "customer_id" of relation "customer_stores"`(그 행 묶음 되돌림) · 그 고객 = 색인으로 찾으면 0 · 행 직접 읽으면 1 · 「회사 + 번호」 조회도 플래너가 이 색인을 탄다(EXPLAIN) · 11-11 전체 amcheck(재점검 bad 0) 뒤에 새로 생긴 손상 · customers btree 13개 전체 점검(22.6초) = 이 색인만 BAD(두 번 같은 결과) · 처방 = `REINDEX INDEX CONCURRENTLY idx_customers_phone`(1112 09:4x · 3.4초 · valid t · 109MB → 70MB) → 재점검 ok · 7593 색인 조회 0 → 1 · 그 고객의 00:23 변경분은 다음 전체 동기화(매일 00:00)가 다시 보냄 · **이어 DB 전체 점검(1112 09:5x · 2분 34초 · btree 1,105 · heap 533)** = 진짜 손상 9 + 판정 불가 5(`messages` 쪽 색인 5 = 「only B-Tree indexes are supported」 · 분할 표 색인으로 보임 · 손상 아님) · ① `customer_stores` 행 (14283,29) · (14283,30) 이 색인 넷(유일 `customer_stores_customer_id_store_code_key` · `customer_stores_pkey` · `idx_cs_company_store` · `idx_cs_customer`)에 모두 없음 ② `purchases` 행 (25011,28) 이 색인 셋(`idx_purchases_company_date` · `idx_purchases_customer` · `idx_purchases_date`)에 없음 + 유일 `ux_purchases_company_source_row_key` = `item order invariant violated`(구매 싱크 `ON CONFLICT (company_id, source_row_key)` 가 쓰는 색인 · `sync-ingest.ts` 167) ③ `cdp_identity_links` 행 (11913,3) 이 `idx_cdp_identity_links_customer` 에 없음 + heap 1행 `xmin 124416153 equals or exceeds next valid transaction ID 0:60859870`(11-11 과 같은 xmin 비트 꼴) → 처방 전 확인 = 행 머리(xmin · infomask · 커밋 상태) · 유일 키 중복 수 · **확인(1112 10:0x)** = customer_stores (14283,29) · (14283,30) = xmin 51024713 committed · xmax 잠금만(infomask 10690 = UPDATED · XMAX_INVALID · XMIN_COMMITTED · 잠금 비트) = 살아 있는 행 · 색인별 첫 오류 위치로 보면 29 = (company_id, store_code) 색인만 · 30 = id · customer_id 색인 → 행 값(칸)이 색인과 다름(미검증 · 값 대조 대기) · purchases (25011,28) = xmin 3869788 committed · 빠진 색인 셋의 공통 칸 = purchase_date → 그 칸 값 변형 의심(미검증) · cdp_identity_links 미래 xmin 행 = (8975,85) · 비트 26 되돌린 값 57307289 = committed · 중복 = customer_stores (customer_id, store_code) 0 · id 0 · **purchases (company_id, source_row_key) 2묶음**(유일 색인 순서 깨짐 탓으로 들어간 것으로 보임 · 미검증) → **지금 REINDEX 금지**(틀린 칸 값이 색인에 굳고 · 구매 유일 색인은 중복 때문에 실패) · 원래 값 되찾기(비트 분석 · 색인 원값) → 행 고침 → 중복 정리 → REINDEX 순 · **수리 끝(1112 09:4x 전 · Harold 실행 · 고치기 전 페이지 원본 = .62 `~/pg-page-*-before*.hex` · 지운 구매 2행 원본 = `~/purchases-dup-deleted-1112.json` · 둘 다 600)** = ① 구매 (25011,28) purchase_date `2020-05-25 23:59:43.222784` → `2020-05-26 00:00:00`(차이 2^24 µs) ② 구매 중복 2행 삭제(회사 70abccd0 · 2013-10-30 · 117,000 · 319,000 · 나중 것 = 11-11 15:32 UTC 적재분) → `REINDEX CONCURRENTLY ux_purchases_company_source_row_key` ③ cdp_identity_links (8975,85) `heap_force_freeze`(원래 xmin 57307289 = xmin 비트 26) → 중복 0 · `REINDEX CONCURRENTLY idx_cdp_identity_links_customer` ④ customer_stores 한 페이지(14283 · 매장 「렌즈고고」 · 회사 19c59d0c…7e49)에 손상 행 6 = 29(회사) · 30(id 비트 1 · 고객 비트 2 · 회사) · 66(고객 비트 1) · 87(회사) · 88(고객 비트 1 · 회사) · 89(회사) → 색인에 남은 원래 값으로 칸 고침(지금 값이 틀린 값일 때만 · 원래 고객 존재 확인) · 뒤집힌 비트 = 대부분 한 바이트 안 0x08 · 0x10 → 재점검 = 구매 · cdp 색인 전부 ok · heap 문제 0 · customer_stores 색인 4 ok · 그 페이지 58행 불일치 0. 한 번 점검에 색인마다 첫 오류만 나오므로 같은 페이지의 손상이 회차마다 하나씩 드러났다(재점검을 0 이 될 때까지 되풀이). 남은 확인 = 회사 70abccd0 의 그 구매 고객 요약(구매 횟수 · 누계)에 중복이 들어갔는지(미검증) · .62 를 떠나기 전까지 손상은 계속 생긴다 → 전환 전 DB 전체 점검 한 번 더 · 전환 뒤 .57 에서 전체 점검 | 싱크 실패 기록 → 색인 · 행 대조 → EXPLAIN → amcheck | 이 표 1112 줄 |
| 11-12 07:3x ~ 08:35 | **읽은 파일 내용이 메모리에서 틀림(디스크는 맞음)** · .57 미러 복사 · 대조 중 발견 · ① numpy csv(68,922 B) = .62 메모리 사본 sha256 `570d4683…74fe2f` · 그 사본 비우고 디스크에서 다시 = `34e043fa…a2a860` = 패키지 원래 해시(RECORD)와 같음 ② 06:50 ~ 07:28 에 .62 가 읽어 보낸 사본 중 바뀔 리 없는 파일 44개(2.8GB)가 .62 디스크 내용과 다름 · .62 디스크 두 번 읽기 = 44개 모두 같은 값 · 원래 값 있는 파일 = npm 캐시 3(파일 이름 = sha512) 일치 · gz 3 `gzip -t` 정상 → .62 디스크는 맞고 읽는 순간 메모리에서 틀린 것 | sha256 · `dd iflag=nocache` · RECORD · `gzip -t` | [미러 원장 §11](2026-11-11-server-62-to-57-mirror-runbook.md) 1112 |
| 11-13 07:30 ~ 11-14 20:24 | **PG 손상 셋이 하루 반 동안 남아 있었다**(감시 `/root/pg-amcheck.log` · 11-13 02:53 = bad 0 → 07:30 색인 1 → 13:30 색인 1 + 표 1 → 19:30 색인 2 + 표 1 → 11-14 네 번 같은 셋 · 실행마다 ops-alert) · ① `idx_balance_tx_company_created` = `high key invariant violated`(색인 내부 순서) ② `agency_send_recipients` 행 (12858,8) = `xmin 329367743`(이웃 여섯 줄 = 60932287 · 28번 비트 하나 · 되돌린 값 committed · xmax 0 · infomask 2306 = 살아 있는 행) ③ `customers_pkey` = 행 (122369,1 → 4번 줄 · id `c525956c-9612-4335-…` · 회사 70abccd0)이 색인에 없음 = **색인에 적힌 id 가 `…-4337-…`(비트 57 하나)** · 행의 id 가 원래 값(구매 · 매장 연결 자식 행 11-11 생성 · 외래 키 13 · 표를 통째로 읽어 4337 행 0 · 같은 회사 같은 번호 1행) · 그 고객은 11-14 새벽 동기화에서 갱신이 빠짐(이웃 행은 갱신 · 미검증) → **수리(1114 20:2x · Harold 실행 · C133 세션 안내)** = 고치기 전 페이지 원본 `/root/pg-page-agency_send_recipients-12858-before-1114.hex`(16385 B · 600) → `heap_force_freeze('agency_send_recipients', '(12858,8)')` → 그 표 재점검 0 → `REINDEX INDEX CONCURRENTLY idx_balance_tx_company_created` → `bt_index_check(…, true)` 통과 → `REINDEX INDEX CONCURRENTLY customers_pkey` → 통과 · 그 고객 id 조회 1행 · 만들다 만 색인 0 → **전체 점검 11-14 20:24:21 = btree 1106 bad 0 / heap 537 bad 0** · 미검증 = 잔액 거래 색인이 틀려 있던 동안 그 색인을 탄 조회가 행을 놓쳤는지 · 백업 cron.log 에서 11-14 실행 바로 앞에 있는 「한줄로 백업 실패」 경보 한 번(날짜 · 원인 미확인 · 11-14 03:00 백업은 성공 · PG 파일은 11-12 · 11-13 · 11-14 다 있음) | `bt_index_check` · `verify_heapam` · `heap_page_items` · 비트 변형 128가지 색인 조회 · 자식 행 생성 시각 | 이 줄(1114 서버 출력) |
| 11-29 06:21 ~ 09:18 | **.57(옛 장비 · 서비스 밖) memtester 6 × 9G × 1회전 = 실패 1** · 1 ~ 5 = 18 항목 모두 통과 · 6 = Bit Flip 에서 `FAILURE: 0xfffffbffffffffff != 0xfefffbfffeffffff at offset 0x000000007c395720`(두 값의 XOR = `0x0100000001000000` = 한 64비트 칸에서 비트 24 · 56 두 개가 1 → 0 · 두 버퍼 중 어느 쪽이 틀렸는지는 memtester 가 가르지 않는다) · 종료 코드 4 · 같은 장비의 하나로호스팅 점검(1116 종료 뒤) 결과 = 「이상 없음」(Harold 1129 전달 · 요청한 방식 = 한 장씩 같은 칸에 꽂고 memtest86+ Pass 1 · 장마다 결과 화면 사진 · 끝나면 원래 칸에 다시 = §5 「한 장씩」 안 · 받은 사진 · 시간은 이 문서에 없음 · 원래 칸으로는 돌아오지 않았다 = §1 ★1129) · 점검 전후 칸 ↔ 일련번호가 바뀜(§1) · 어느 장인지 = 미확정(비 ECC · 오프셋은 가상 주소) | memtester 로그 6개(`/root/memtester-1129-*.log` · Harold root 출력) · `dmidecode -t memory`(1129 06:20) | 이 줄(1129 서버 출력) |
| 11-29 2차(10:43 확인 때 끝나 있음 · 시작 시각 미기록) | **.57 memtester 2차 6개 × 1회전 = 실패 0** · 6개 모두 `Done.`(끝까지 돎) · 1차 6번의 Bit Flip 은 다시 나지 않음 · 하나로호스팅 장마다 memtest86+ Pass 1 = 이상 없음과 같은 쪽 · 1차 1건의 원인(장 · 칸 · 보드 · 일시 오류) = 미확정 | `/root/memtester-1129b-*.log` FAILURE 0 × 6 · `Done.` 1 × 6 · memtester 프로세스 없음(Harold root 출력 11-29 10:43) | 이 줄(1129 서버 출력) |
| 11-14 21:50 ~ 22:28 | 전환 밤(.62 → 새 장비) = ① MySQL 이 종료 신호 0.5초 뒤 `InnoDB Assertion failure: buf0buf.cc:1203` · signal 6 으로 죽음(exit 2 · 로그 「하드웨어 이상으로도」) ② 서비스를 멈춘 뒤 해시 대조에서 **크기 · 시각 같고 내용만 다른 사본 4**(PG `base/16384/16991` 167MB · `binlog.000231` · `233` · `235` 각 1.07GB) | ① 새 장비 첫 기동 = 복구 줄 없음 · 오류 0 · `innochecksum` 143 파일 bad 0 ② 고치기 전 사본 해시가 .62 디스크를 따로 두 번 읽은 값과 다름 = 복사 때 .62 가 메모리에서 잘못 읽어 보낸 것 → 다시 보내 일치 · 새 장비 PG amcheck btree 1106 bad 0 / heap 537 bad 0 · 이 밤부터 운영은 새 장비(옛 장비 = 58.227.193.57 보관) | [미러 런북 §11](2026-11-11-server-62-to-57-mirror-runbook.md) 1114 줄 |

## §3 점검 결과

| 점검 | 때 | 결과 | 원문 |
|---|---|---|---|
| iLO IML(하나로호스팅 요청) | 1008 요청 · 1016 재접수 | IML 을 받은 기록 없음 → 1021 우리가 IPMI 를 직접 봐서 요청을 닫음 | B-1008-1 |
| EDAC(OS 메모리 오류 카운터) | 1021 | `/sys/devices/system/edac/mc` 비어 있음 = 드라이버 안 올라옴 → 1016 의 「오류 0」은 셀 수단이 없던 것 | B-1008-1 ★1021 |
| IPMI SEL(하드웨어 기록) | 1021 · 1026 | 399건 중 memory · ECC · DIMM · machine check 줄 0 · `sdr type Memory` = ok · 1026 memtester 가 오류를 잡는 동안에도 메모리 이벤트 0 | B-1008-1 ★1021 · memory hanjul03 |
| 커널 로그 | 1016 · 1025 | 1008 재부팅 뒤 8일 메모리 오류 · segfault 0 · 1025 MCE · EDAC · bad page 0 | B-1008-1 ★1016 · memory hanjul03 |
| **memtester 8G(온라인)** | **1026** | **FAILURE 4**(Stuck Address · Block Sequential 1비트 · Checkerboard 1비트 · Bit Flip 여러 비트) · 오프셋 두 군데에 몰림 → 메모리 고장 확정 | memory hanjul03 |
| dmidecode(root) | 1102 | §1 · 모듈 폭 64비트 = 비 ECC | memory hanjul03 |
| 데이터 바이트 대조 | 1006~1102 | 실제 손상을 잡은 것은 전부 이쪽(§2 「잡은 것」) | §2 |

- **판정이 뒤집힌 경위**: 1008 · 1021 에는 「DL20 Gen11 은 ECC 라 비트 오류는 하드웨어가 고치고 iLO 에 남는다 → SEL 0 = 메모리 근거 없음 → 커널 쪽」으로 기울었다. 1021 오후 바이트 대조(SMSQ_SEND_14 3행)가 그 판정을 철회시켰고, 1026 memtester 가 고장을 확정했고, 1102 dmidecode 가 하드웨어가 볼 수 없었던 이유(비 ECC 메모리)를 보였다.
- **교훈**: 센서 · 로그 0건은 그 센서가 볼 수 있는지(여기서는 ECC 비트가 있는지)를 확인하기 전에는 무사고 증거가 아니다. 데이터 쪽 실측이 결론을 뒤집는다.

## §4 빼 보지 않고 불량 칸을 짚을 수 있나 = 확인된 길 없음 (1102)

- **서버가 오류를 모른다**: 비 ECC 라 메모리 컨트롤러가 오류를 감지하지 못한다 → iLO · IPMI 에 칸 번호가 남지 않는다. 1026 SEL 메모리 이벤트 0 이 실례.
- **memtester** 는 자기가 잡은 메모리 안 위치(오프셋)만 준다(1026 = 「두 군데 몰림」까지).
- **오류 주소를 칸 번호로 바꿔 주는 도구** = MemTest86(PassMark) 유료판(Pro 이상)의 DIMM 해독. 제조사 지원 목록 = 일반 PC 메인보드(B660 · Z690 · B760 · Z790 · Z890 · AM4 · AM5 등) · CPU 는 Core · Ryzen(EPYC 9005 는 예비 지원) · **HPE 서버 보드와 Xeon 은 없음** → 결과가 나와도 근거로 쓸 수 없다. 출처 = <https://www.memtest86.com/tech_DIMM_Decoding.html>(1102 확인).
- **memtest86+**(.62 에 깔림)는 틀린 물리 주소를 보여 준다. 이 서버에서 칸 번호까지 내는지는 미검증.

## §5 불량 칸 찾는 시험 (이전 뒤 · 방식은 그때 정함)

- 언제 = .57 이전이 끝나 .62 가 서비스에서 빠진 뒤(시험하는 동안 .62 는 꺼진 것과 같다).
- 누가 = 하나로호스팅(메모리를 빼고 꽂는 일) · 부팅 = GRUB 메뉴에서 memtest86+ 선택(콘솔 = iLO).

| 안 | 하는 일 | 나오는 것 | 한계 |
|---|---|---|---|
| Harold 안 = 반씩 | 2장씩 꽂고 검사 · 이틀 | 「두 장 중 하나」 | 한 장을 짚으려면 시험을 한 번 더 · 두 장이 불량이면(1026 오류가 두 군데) 양쪽 다 실패로 나와 못 가린다 |
| AI 제안 = 한 장씩 | 한 장만 같은 칸에 꽂고 1회전 · 4번(하루 2장) | 장마다 통과 · 실패 | 넷 다 혼자서 통과하면 결과 = 「4장을 같이 꽂을 때만 난다」(지금 = 4장 · 4000 MT/s · 장 수가 바뀌면 동작 속도가 달라질 수 있음 · 미검증) |

- 한 장씩의 한 번 검사는 꽂힌 용량이 4분의 1 이라 전체 검사보다 짧다(몇 시간인지는 미실측).
- 같은 칸에서 그 장만 오류가 나면 칸이 아니라 메모리 탓이라는 근거가 된다.
- 보증 근거로 남길 것 = 오류가 난 장의 검사 화면 사진 + 그 장 일련번호 + 나머지 장의 통과 화면.

## §6 넥스서버 부품 보증 청구

- 결정 · 담당 · 근거 = [이전 설계서 §9](2026-11-02-server-62-to-57-migration.md)(청구 = 넥스서버 부품 보증 · 9개월 만의 고장 · 근거 = 10/26 memtester 실패 4 · SIGSEGV 4번 · 이전 뒤 4장을 빼서 · 담당 박성용).
- 「정품 아님」은 판매처 책임 근거로 내세우지 않는다(서드파티인 줄 알고 산 것 · Harold 1102).
- §5 시험을 하면 그 사진 · 일련번호를 근거에 더한다.
- ★1112 메모리 4장 실측(.62 root `dmidecode -t memory` · Harold 실행) = PROC 1 DIMM 1~4 · 각 16GB · 4000 MT/s · 제조사 UNKNOWN · 부품 번호 NOT AVAILABLE · **일련번호 DIMM1 00007839 · DIMM2 00007930 · DIMM3 00008295 · DIMM4 00008417** · 10-26 검사 기록 = `/root/memtester-20261026.log`(2,189,411 바이트 · 10-26 07:43) · 그 안 `FAILURE` 가 찍힌 줄 6(§3 의 「FAILURE 4」 = 실패한 검사 항목 수 · 줄 수와 다른 까닭은 미확인) · 청구 담당 = 박성용(Harold 1112 「무조건 보증처리」).

## §7 이전 전까지 .62 운영

- 크래시 자동 복구 = 비토 에이전트 감시([감시 설계서](2026-10-25-agent-watchdog-design.md) · 1102 강제 종료 판정 고침 943fd803) · 백엔드 = pm2 자동 재기동.
- 백업 = 매일 03:00 PG · MySQL → .59. 백업 실패가 손상을 먼저 알린 적이 두 번 있다(10-06 · 10-25).
- 큰 메모리 작업(프론트 빌드)은 줄인다(1008 부터 · SERVERS ★1008).
- 손상이 의심될 때 확인 길(지난 실례):

| 신호 | 확인 | 실례 |
|---|---|---|
| 백업 pg_dump 실패 | 실패한 표 · 행을 색인 없이 읽어 대조 → 색인 재생성 또는 깨진 행 정리 | 10-06 TOAST · 10-25 압축 데이터 |
| 외래키 · id 조회 실패(행은 있는데 못 찾음) | 기본키 색인 조회 vs 순차 읽기 대조 · 남은 id 와 비트 차이 | B-1101-5 |
| 결과 수가 줄어 읽힘 · 환불 불변식 경보 | `FORCE INDEX (PRIMARY)` 전체 훑기 vs 보조 인덱스로 세기 | B-1101-4 |
| 문안 글자 깨짐 · 상태값 이상 | 같은 값을 쓴 행끼리 바이트 대조 | 1021 SMSQ_SEND_14 |
| `git pull` 의 gc 경고 | `git fsck` → 깨졌으면 새 사본으로 `.git` 교체 | LESSONS_DEPLOY 2026-11-02 |
| SIGSEGV · 커널 `Bad page state` | pm2.log · journal · 커널 로그 | §2 |

## §8 남은 일 (메모리 쪽)

| # | 일 | 누가 | 원문 |
|---|---|---|---|
| 1 | .57 이전(선행 = 콜비서 이관 · 11-05 설치) · **1114 전환 끝** | Harold(이전 작업) | 이전 설계서 §8 · 미러 런북 §11 |
| 2 | [범위 밖 · 기록] 이전 복사 확인이 「크기 대조」뿐이고 2차 복사는 바뀐 파일만이다 → 복사가 .62 메모리를 거치며 바뀐 비트는 크기가 같아 못 잡고, 그 파일은 다시 복사되지 않는다(해시 대조 grep 0 · 1102). 바이트 복사라 .62 에 이미 있는 어긋남도 그대로 간다 | 착수 판단 = Harold | 이전 설계서 §2 · §4 S5 · §5-3 |
| 3 | 이전 뒤 불량 칸 시험(방식 결정 → 시험) · 1116 11:15:45 옛 장비(이제 .57) 종료 = 하나로호스팅 시험 대기 | Harold · 하나로호스팅 | §5 · §0 ★1116 |
| 4 | 넥스서버 부품 보증 청구 | 박성용 | §6 |
| 5 | PG 전체 색인 점검(amcheck) · `smartctl` · `pg_checksums` = 10-06 후속으로 잡았으나 실시 기록 없음(pg_checksums 는 1007 「이번에 안 함」) | 착수 판단 = Harold | SERVERS ★10-06 후속 · ★1007 남은 과제 ⑤ |
| 6 | MySQL 보조 인덱스 재생성(SMSQ_SEND_15) | 착수 판단 = Harold | B-1101-4 |
| 7 | 옛 `.git` 지우기 `/home/administrator/targetup-git-corrupt-1102`(며칠 문제없으면) | Harold | SERVERS ★1102 |

## §9 관련 문서

- [SERVERS.md](../status/SERVERS.md) .62 = ★10-06 · ★1007 · ★1008 · ★1016 · ★1021 · 맨 위 ★1026 · ★1102 줄
- [BUGS.md](../status/BUGS.md) = B-1007-1 · B-1008-1 · B-1008-2 · B-1101-4 · B-1101-5
- [이전 설계서](2026-11-02-server-62-to-57-migration.md) = §0 결정 · §2 복사 방식 · §6 되돌리기(.62 1주 보관) · §9 메모리 · 새 서버 기준
- [감시 설계서](2026-10-25-agent-watchdog-design.md) · [크레딧 설계서](2026-11-01-credit-control-tower-design.md) §2-2(B-1101-5 진단) · [읽기 하한 설계서](2026-11-01-result-read-shrink-guard-design.md) §1(B-1101-4)
- [LESSONS_DEPLOY](../status/lessons/LESSONS_DEPLOY.md) 2026-11-02(gc 경고 · `.git` 수리)
- [FEATURE-INFRA-CAPACITY](FEATURE-INFRA-CAPACITY.md) 0922 사양표 = 이 문서 전 판(「DIMM 구성 미확인」 · ECC UDIMM 증설 안) · 지금 사실 = §1 · ECC 결정 = 이전 설계서 §9
- memory = `project_2026_1025_hanjul03_sigsegv_stall`(1025~1102 일지) · `project_2026_1011_preflight_server_check`(1016 · 1021) · `project_2026_1102_server_migration_callbiseo`(이전 · 청구)
